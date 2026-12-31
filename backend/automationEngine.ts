import { SEAL_STATE, executeAuditSeals } from './auditSeal';
import { CONNECTION_STATE, executeConnections } from './connections';
import {sweepPmGeneration} from './preventiveMaintenanceGenerationService';
import { OAuth2Client } from 'google-auth-library';
import { PROJECT_ID, HttpError, getDoc, googleRequest, listDocs, nowIso, orderDesc, randomId, runQuery, str, writeDoc } from './core';
import { sweepOrganization } from './replenishment';
import { stockTakeAutomationDue, stockTakeAutomationForOrg } from './stockTake';
import { json, error, type RouterContext } from './platform/sdk';
import { audit } from './audit';
import { staff } from './guards';
import { refreshCurrencyCatalogue } from './fxRates';
import { settingsOf, type FxSettings } from './fxSettings';

const PROJECT = 'manufusion-mems-development';
// Cloud Scheduler is not available in africa-south1 (Cloud Run remains there).
// The trigger contains only schedule metadata; it invokes MEMS in Johannesburg.
const REGION = 'me-central1';
const SCHEDULER = 'mems-automation-heartbeat';
const SCHEDULER_SA = `mems-fx-scheduler@${PROJECT}.iam.gserviceaccount.com`;
const SCHEDULER_PATH = `projects/${PROJECT}/locations/${REGION}/jobs/${SCHEDULER}`;
const SCHEDULER_API = `https://cloudscheduler.googleapis.com/v1/${SCHEDULER_PATH}`;
const JOB_ID = 'fx.world-rates';
const RUNS_COL = 'automation_runs';
const STATE = 'system/fx_schedule_state';
const client = new OAuth2Client();

export function automationDue(c: FxSettings, last: string, at: Date): boolean {
    const previous = Date.parse(last) || 0;
    const now = at.getTime();
    if (!c.enabled) return false;
    if (c.frequency === 'hourly') return now - previous >= 3600000;
    if (c.frequency === 'three_hourly') return now - previous >= 3 * 3600000;
    if (c.frequency === 'six_hourly') return now - previous >= 6 * 3600000;
    const [h, m] = c.timeUtc.split(':').map(Number);
    const today = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), h, m);
    if (c.frequency === 'daily') return now >= today && previous < today;
    const weekdayDelta = (at.getUTCDay() + 7 - c.weekday) % 7;
    const thisWeek = today - weekdayDelta * 86400000;
    return now >= thisWeek && previous < thisWeek;
}

function developmentOnly() {
    if (PROJECT_ID !== PROJECT) throw new HttpError(403, 'Automation management is available only in the isolated development project.');
}

function configuredAudience() {
    const url = str(process.env.MEMS_PUBLIC_URL);
    if (!/^https:\/\/mems-dev-[a-z0-9-]+\.a\.run\.app\/$/.test(url)) throw new Error('Canonical MEMS_PUBLIC_URL is not configured.');
    return url;
}

async function verifyHeartbeat(ctx: RouterContext) {
    developmentOnly();
    const headers = ctx.event.headers ?? {};
    const auth = Object.entries(headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
    const bearer = typeof auth === 'string' ? auth : '';
    if (!bearer.startsWith('Bearer ') || bearer.length > 10000) throw new Error('No Google identity token.');
    const ticket = await client.verifyIdToken({ idToken: bearer.slice(7), audience: configuredAudience() });
    const claims = ticket.getPayload();
    if (!claims || claims.email !== SCHEDULER_SA || claims.email_verified !== true ||
        !['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)) {
        throw new Error('Caller is not the MEMS automation scheduler.');
    }
}

async function cloudSchedulerStatus() {
    const response = await googleRequest(SCHEDULER_API, 'GET');
    if (response.status === 404) return { provisioned: false, reason: 'One shared scheduler trigger has not been created yet.', job: SCHEDULER };
    if (response.status === 403) return { provisioned: false, reason: 'Cloud Scheduler API may be disabled, or the runtime account lacks Cloud Scheduler Viewer. Check the API and IAM permissions.', job: SCHEDULER };
    if (response.status === 400) return { provisioned: false, reason: `Cloud Scheduler rejected location ${REGION} (HTTP 400). Check the supported Cloud Scheduler locations and API.`, job: SCHEDULER };
    if (!response.ok) return { provisioned: false, reason: `Cloud Scheduler HTTP ${response.status}`, job: SCHEDULER };
    const data = await response.json() as Record<string, unknown>;
    return { provisioned: true, job: SCHEDULER, state: str(data.state), schedule: str(data.schedule),
        lastAttemptTime: str(data.lastAttemptTime), timeZone: str(data.timeZone), audience: configuredAudience() };
}

async function status() {
    const [cfg, state, runs, scheduler] = await Promise.all([
        getDoc('system/fx_config'), getDoc(STATE),
        runQuery({ from: [{ collectionId: RUNS_COL }], orderBy: orderDesc('startedAt'), limit: 60 }),
        cloudSchedulerStatus().catch(() => ({ provisioned: false, reason: 'Cloud Scheduler could not be reached.', job: SCHEDULER })),
    ]);
    const settings = settingsOf(cfg);
    // Only an OIDC-authenticated shared heartbeat counts as scheduler connectivity.
    // Older versions stored manual-refresh timestamps in lastReceivedAt too.
    const lastSeen = str(state?.data.lastVerifiedHeartbeatAt);
    const connected = !!lastSeen && Date.now() - Date.parse(lastSeen) < 20 * 60 * 1000;
    const mrp = await mrpSweepConfig();
    const mrpState = await sweepState();
    const stState = await getDoc(ST_STATE);
    const fcState = await getDoc(FC_STATE);
    const wfState = await getDoc(WF_STATE);
    const calendarState=await getDoc(CALENDAR_STATE);
    const pmState=await getDoc('system/maintenance_pm_generation_state');
    return {
        engine: { name: 'MEMS shared automation engine', version: '2.0', registered: JOBS.map((j) => j.id),
            tickMinutes: 5, lastHeartbeat: lastSeen, connected, sharedTrigger: scheduler },
        jobs: [
            {id:'mnt.pm-generation',label:'Preventive maintenance occurrence staging',category:'Maintenance',enabled:true,schedule:{minutes:5},scheduleText:'Every heartbeat for automatic PM setup; matured next week only',configurable:'none',lastCompletedAt:str(pmState?.data.lastCompletedAt),lastResult:pmState?.data.lastResult??null},
            {id:CALENDAR_JOB_ID,label:'Financial period transition',category:'Finance',enabled:true,schedule:{minutes:5},scheduleText:'Every heartbeat; local midnight with posting-path catch-up',configurable:'none',lastStartedAt:str(calendarState?.data.lastStartedAt),lastCompletedAt:str(calendarState?.data.lastCompletedAt),lastError:str(calendarState?.data.lastError),lastErrorAt:str(calendarState?.data.lastErrorAt),lastResult:calendarState?.data.lastResult??null},
            { id: JOB_ID, label: 'World currency rates (USD base)', category: 'Finance',
                enabled: settings.enabled, schedule: settings,
                scheduleText: settings.enabled ? `${settings.frequency.replace(/_/g, ' ')}${['daily', 'weekly'].includes(settings.frequency) ? ` at ${settings.timeUtc} UTC` : ''} · ${settings.provider}` : 'Disabled',
                configurable: 'fx_monitor',
                lastStartedAt: str(state?.data.lastStartedAt), lastCompletedAt: str(state?.data.lastCompletedAt),
                lastError: str(state?.data.lastError), lastErrorAt: str(state?.data.lastErrorAt),
                lastResult: state?.data.lastResult || null },
            { id: MRP_JOB_ID, label: 'Replenishment safety sweep (automated strategies RP01-RP04 and RP06)', category: 'Inventory',
                enabled: mrp.enabled, schedule: mrp,
                scheduleText: mrp.enabled ? `Every ${mrp.intervalHours} hour${mrp.intervalHours === 1 ? '' : 's'}${str(mrpState?.data.cursor) ? ' · resuming an unfinished sweep' : ''}` : 'Disabled (replenishment still runs on every material change)',
                configurable: 'inline',
                lastStartedAt: str(mrpState?.data.lastStartedAt), lastCompletedAt: str(mrpState?.data.lastCompletedAt),
                lastError: str(mrpState?.data.lastError), lastErrorAt: str(mrpState?.data.lastErrorAt),
                lastResult: mrpState?.data.lastResult || null },
            { id: FC_JOB_ID, label: 'Weekly forecasting (recommendations for activated materials)', category: 'Inventory',
                enabled: true, schedule: { weekly: 'every 7 days' },
                scheduleText: `Weekly; also after every issue (organizations can switch either off in Forecasting setup)${str(fcState?.data.cursor) ? ' · resuming an unfinished run' : ''}`,
                configurable: 'none',
                lastStartedAt: str(fcState?.data.lastStartedAt), lastCompletedAt: str(fcState?.data.lastCompletedAt),
                lastError: str(fcState?.data.lastError), lastErrorAt: str(fcState?.data.lastErrorAt),
                lastResult: fcState?.data.lastResult || null },
            { id: ST_JOB_ID, label: 'Stock take sessions (automatic creation and closing)', category: 'Inventory',
                enabled: true, schedule: { daily: '00:00 Africa/Nairobi' },
                scheduleText: `Daily at midnight (Nairobi)${str(stState?.data.cursor) ? ' · resuming an unfinished run' : ''}`,
                configurable: 'none',
                lastStartedAt: str(stState?.data.lastStartedAt), lastCompletedAt: str(stState?.data.lastCompletedAt),
                lastError: str(stState?.data.lastError), lastErrorAt: str(stState?.data.lastErrorAt),
                lastResult: stState?.data.lastResult || null },
            { id: WF_JOB_ID, label: 'Workflow actions (email, To-do and chat for every step waiting on a person)', category: 'Workflow',
                enabled: true, schedule: { minutes: 15 },
                scheduleText: `Every 15 minutes; also after every workflow change${str(wfState?.data.cursor) ? ' · resuming an unfinished sweep' : ''}`,
                configurable: 'none',
                lastStartedAt: str(wfState?.data.lastStartedAt), lastCompletedAt: str(wfState?.data.lastCompletedAt),
                lastError: str(wfState?.data.lastError), lastErrorAt: str(wfState?.data.lastErrorAt),
                lastResult: wfState?.data.lastResult || null },
        ],
        history: runs.map((r) => ({ id: r.id, ...r.data })),
    };
}

async function executeFx(mode: 'scheduled' | 'manual') {
    const c = settingsOf(await getDoc('system/fx_config'));
    const startedAt = nowIso();
    const eventId = `${startedAt.replace(/[^0-9]/g, '')}_${randomId(4)}`;
    const snapshot = await getDoc(STATE);
    await writeDoc(STATE, { ...(snapshot?.data || {}), lastStartedAt: startedAt });
    try {
        const result = await refreshCurrencyCatalogue(c.provider, mode);
        const completedAt = nowIso();
        await writeDoc(STATE, {
            ...(snapshot?.data || {}), lastStartedAt: startedAt, lastCompletedAt: completedAt,
            lastResult: { matched: result.matched, changed: result.changed, total: result.total, unavailable: result.unavailable.length,
                publishedAt: result.providerPublishedAt, historyRecorded: result.historyRecorded },
            lastProvider: c.provider, lastError: '', lastErrorAt: '',
        });
        await writeDoc(`${RUNS_COL}/${eventId}`, {
            jobId: JOB_ID, mode, status: 'success', startedAt, completedAt, provider: c.provider,
            matched: result.matched, changed: result.changed, total: result.total, missing: result.unavailable.length,
            publishedAt: result.providerPublishedAt,
        }, { exists: false });
        await audit([{ category: 'automation', action: 'fx.world_rates.success', details: `${mode}: ${result.matched}/${result.total} currencies, ${result.changed} changed` }]);
        return result;
    } catch (e) {
        const completedAt = nowIso();
        const message = e instanceof Error ? e.message : 'Unknown provider error';
        await writeDoc(STATE, {
            ...(snapshot?.data || {}), lastStartedAt: startedAt, lastErrorAt: completedAt,
            lastError: message.slice(0, 250), lastFailedAt: completedAt,
        });
        await writeDoc(`${RUNS_COL}/${eventId}`, {
            jobId: JOB_ID, mode, status: 'failed', startedAt, completedAt, provider: c.provider,
            error: message.slice(0, 250),
        }, { exists: false });
        await audit([{ category: 'automation', action: 'fx.world_rates.failure', outcome: 'failure', details: message.slice(0, 400) }]);
        throw e;
    }
}

export async function runFxNow() {
    developmentOnly();
    return executeFx('manual');
}

// ===== Replenishment safety sweep =====
// Replenishment runs on every material change (see replenishment.ts). The sweep is the safety net: it re-plans every
// material whose Stock Control strategy is automated (RP01 Min-Max, RP02 Reorder Point, RP03 EOQ, RP04 JIT, RP06 MRP)
// in every active organization and closes requests left open under any other strategy. It catches changes that did not
// pass through an organization request (for example stock posted by another automation) and usage-based levels drifting
// with consumption. Long sweeps resume on the next tick from where they stopped.

const MRP_JOB_ID = 'inv.replenishment-sweep';
const MRP_CONFIG = 'system/replenishment_sweep_config';
const MRP_STATE = 'system/replenishment_sweep_state';
const LEGACY_CONFIG = 'system/mrp_sweep_config';
const MRP_INTERVALS = [1, 3, 6, 12, 24];

async function sweepState() {
    return getDoc(MRP_STATE);
}

async function mrpSweepConfig(): Promise<{ enabled: boolean; intervalHours: number }> {
    const d = (await getDoc(MRP_CONFIG)) ?? (await getDoc(LEGACY_CONFIG));
    const hours = Number(d?.data.intervalHours);
    return { enabled: d ? d.data.enabled !== false : true, intervalHours: MRP_INTERVALS.includes(hours) ? hours : 6 };
}

export function mrpSweepDue(c: { enabled: boolean; intervalHours: number }, state: { lastCompletedAt?: string; cursor?: string }, at: Date): boolean {
    if (!c.enabled) return false;
    if (state.cursor) return true;
    const last = Date.parse(state.lastCompletedAt || '') || 0;
    return at.getTime() - last >= c.intervalHours * 3_600_000;
}

async function executeMrpSweep(mode: 'scheduled' | 'manual', deadline: number) {
    const startedAt = nowIso();
    const t0 = Date.now();
    const eventId = `${startedAt.replace(/[^0-9]/g, '')}_${randomId(4)}`;
    const prior = (await getDoc(MRP_STATE))?.data ?? {};
    await writeDoc(MRP_STATE, { ...prior, lastStartedAt: startedAt });
    try {
        const orgs = (await listDocs('organizations')).filter((o) => !['suspended', 'pending_approval', 'rejected'].includes(str(o.data.status))).map((o) => o.id).sort();
        const cursor = str(prior.cursor);
        const todo = cursor ? orgs.filter((id) => id >= cursor) : orgs;
        const total = { organizations: 0, planned: 0, created: 0, replanned: 0, signalled: 0, cancelled: 0, failed: 0 };
        let next = '';
        for (const orgId of todo) {
            if (Date.now() > deadline) { next = orgId; break; }
            const r = await sweepOrganization(orgId, deadline);
            total.organizations++;
            total.planned += r.planned; total.created += r.created; total.replanned += r.replanned; total.signalled += r.signalled; total.cancelled += r.cancelled; total.failed += r.failed;
            if (!r.complete) { next = orgId; break; }
        }
        const completedAt = nowIso();
        const result = { ...total, complete: !next, resumeFrom: next };
        await writeDoc(MRP_STATE, { ...prior, lastStartedAt: startedAt, cursor: next, ...(next ? {} : { lastCompletedAt: completedAt }), lastResult: result, lastError: '', lastErrorAt: '' });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: MRP_JOB_ID, mode, status: 'success', startedAt, completedAt, durationMs: Date.now() - t0, ...result,
            summary: `${total.planned} material(s) planned in ${total.organizations} organization(s): ${total.created} purchase request(s), ${total.signalled} signal(s), ${total.replanned} re-planned, ${total.cancelled} closed, ${total.failed} failed${next ? '; continues next tick' : ''}` }, { exists: false });
        await audit([{ category: 'automation', action: 'inv.replenishment_sweep.success', details: `${mode}: ${total.planned} planned, ${total.created} requests, ${total.signalled} signals, ${total.replanned} re-planned, ${total.cancelled} closed, ${total.failed} failed${next ? ' (partial)' : ''}` }]);
        return result;
    } catch (e) {
        const message = e instanceof Error ? e.message : 'Replenishment sweep failed';
        const completedAt = nowIso();
        await writeDoc(MRP_STATE, { ...prior, lastStartedAt: startedAt, lastError: message.slice(0, 250), lastErrorAt: completedAt });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: MRP_JOB_ID, mode, status: 'failed', startedAt, completedAt, durationMs: Date.now() - t0, error: message.slice(0, 250) }, { exists: false });
        await audit([{ category: 'automation', action: 'inv.replenishment_sweep.failure', outcome: 'failure', details: message.slice(0, 400) }]);
        throw e;
    }
}

// ===== Stock take sessions (daily at Nairobi midnight) =====
// Creates the sessions of periodic configurations set to automatic and closes sessions whose posting is complete.
// A long run resumes on the next tick from the organization where it stopped.

const ST_JOB_ID = 'inv.stocktake-sessions';
const ST_STATE = 'system/stocktake_sessions_state';

async function executeStockTakeSessions(mode: 'scheduled' | 'manual', deadline: number) {
    const startedAt = nowIso();
    const t0 = Date.now();
    const eventId = `${startedAt.replace(/[^0-9]/g, '')}_${randomId(4)}`;
    const prior = (await getDoc(ST_STATE))?.data ?? {};
    await writeDoc(ST_STATE, { ...prior, lastStartedAt: startedAt });
    try {
        const orgs = (await listDocs('organizations')).filter((o) => !['suspended', 'pending_approval', 'rejected'].includes(str(o.data.status))).map((o) => o.id).sort();
        const cursor = str(prior.cursor);
        const todo = cursor ? orgs.filter((id) => id >= cursor) : orgs;
        const total = { organizations: 0, created: 0, closed: 0, failed: 0 };
        let next = '';
        for (const orgId of todo) {
            if (Date.now() > deadline) { next = orgId; break; }
            const r = await stockTakeAutomationForOrg(orgId, deadline);
            total.organizations++; total.created += r.created; total.closed += r.closed; total.failed += r.failed;
            if (!r.complete) { next = orgId; break; }
        }
        const completedAt = nowIso();
        const result = { ...total, complete: !next, resumeFrom: next };
        await writeDoc(ST_STATE, { ...prior, lastStartedAt: startedAt, cursor: next, ...(next ? {} : { lastCompletedAt: completedAt }), lastResult: result, lastError: '', lastErrorAt: '' });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: ST_JOB_ID, mode, status: 'success', startedAt, completedAt, durationMs: Date.now() - t0, ...result,
            summary: `${total.created} session(s) created and ${total.closed} closed in ${total.organizations} organization(s), ${total.failed} failed${next ? '; continues next tick' : ''}` }, { exists: false });
        await audit([{ category: 'automation', action: 'inv.stocktake_sessions.success', details: `${mode}: ${total.created} created, ${total.closed} closed, ${total.failed} failed${next ? ' (partial)' : ''}` }]);
        return result;
    } catch (e) {
        const message = e instanceof Error ? e.message : 'Stock take session automation failed';
        const completedAt = nowIso();
        await writeDoc(ST_STATE, { ...prior, lastStartedAt: startedAt, lastError: message.slice(0, 250), lastErrorAt: completedAt });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: ST_JOB_ID, mode, status: 'failed', startedAt, completedAt, durationMs: Date.now() - t0, error: message.slice(0, 250) }, { exists: false });
        await audit([{ category: 'automation', action: 'inv.stocktake_sessions.failure', outcome: 'failure', details: message.slice(0, 400) }]);
        throw e;
    }
}

// ===== Workflow actions sweep =====
// Creates missing workflow actions (changes made by automations) and closes those whose step is complete. Resumable.

const WF_JOB_ID = 'wf.actions-sweep';
const WF_STATE = 'system/workflow_actions_state';
export const workflowSweepDue = (lastCompletedAt: string, cursor: string, at: Date) => !!cursor || at.getTime() - (Date.parse(lastCompletedAt || '') || 0) >= 15 * 60_000;

async function executeWorkflowSweep(mode: 'scheduled' | 'manual', deadline: number) {
    const startedAt = nowIso();
    const t0 = Date.now();
    const eventId = `${startedAt.replace(/[^0-9]/g, '')}_${randomId(4)}`;
    const prior = (await getDoc(WF_STATE))?.data ?? {};
    await writeDoc(WF_STATE, { ...prior, lastStartedAt: startedAt });
    try {
        const { sweepAll } = await import('./workflowActions');
        const r = await sweepAll(deadline, str(prior.cursor));
        const completedAt = nowIso();
        const result = { organizations: r.organizations, created: r.created, closed: r.closed, complete: !r.next, resumeFrom: r.next };
        await writeDoc(WF_STATE, { ...prior, lastStartedAt: startedAt, cursor: r.next, ...(r.next ? {} : { lastCompletedAt: completedAt }), lastResult: result, lastError: '', lastErrorAt: '' });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: WF_JOB_ID, mode, status: 'success', startedAt, completedAt, durationMs: Date.now() - t0, ...result,
            summary: `${r.created} workflow action(s) created and ${r.closed} closed in ${r.organizations} organization(s)${r.next ? '; continues next tick' : ''}` }, { exists: false });
        await audit([{ category: 'automation', action: 'wf.actions_sweep.success', details: `${mode}: ${r.created} created, ${r.closed} closed${r.next ? ' (partial)' : ''}` }]);
        return result;
    } catch (e) {
        const message = e instanceof Error ? e.message : 'Workflow actions sweep failed';
        const completedAt = nowIso();
        await writeDoc(WF_STATE, { ...prior, lastStartedAt: startedAt, lastError: message.slice(0, 250), lastErrorAt: completedAt });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: WF_JOB_ID, mode, status: 'failed', startedAt, completedAt, durationMs: Date.now() - t0, error: message.slice(0, 250) }, { exists: false });
        await audit([{ category: 'automation', action: 'wf.actions_sweep.failure', outcome: 'failure', details: message.slice(0, 400) }]);
        throw e;
    }
}

// ===== Your personal reminder =====
// Morning summary, before something is due, when it is late, and when a manager has to know. Resumable by organization.

const RM_JOB_ID = 'wf.reminder';
const RM_STATE = 'system/personal_reminder_state';
async function executeReminders(mode: 'scheduled' | 'manual', deadline: number) {
    const startedAt = nowIso(), prior = (await getDoc(RM_STATE))?.data ?? {}, { remind } = await import('./reminder'), orgs = (await listDocs('organizations')).filter((o) => !['suspended', 'pending_approval', 'rejected'].includes(str(o.data.status))).map((o) => o.id).sort(), cursor = str(prior.cursor);
    const result = { organizations: 0, messages: 0, escalated: 0, failed: 0, resumeFrom: '' };
    for (const org of orgs.filter((x) => !cursor || x >= cursor)) {
        if (Date.now() > deadline - 8000) { result.resumeFrom = org; break; }
        try { const r = await remind(org, deadline - 5000); result.organizations++; result.messages += r.messages; result.escalated += r.escalated; } catch (e) { result.failed++; console.error('Reminder failed', org, e instanceof Error ? e.message : 'unknown'); }
    }
    const completedAt = nowIso();
    await writeDoc(RM_STATE, { ...prior, lastStartedAt: startedAt, cursor: result.resumeFrom, ...(result.resumeFrom ? {} : { lastCompletedAt: completedAt }), lastResult: result, lastError: result.failed ? 'Some organizations failed; retry on the next run.' : '' });
    if (result.messages || result.failed) await writeDoc(`${RUNS_COL}/${startedAt.replace(/[^0-9]/g, '')}_${randomId(4)}`, { jobId: RM_JOB_ID, mode, status: result.failed ? 'failed' : 'success', startedAt, completedAt, ...result, summary: `${result.messages} reminder(s), ${result.escalated} told to a manager` }, { exists: false });
    return result;
}

// ===== Weekly background forecasting =====
// Re-forecasts every material of every organization whose category is activated for forecasting (and whose setup
// keeps the weekly run on). Results are recommendations only, accepted or rejected by people. Resumable per material.

const FC_JOB_ID = 'inv.forecast-weekly';
const FC_STATE = 'system/forecast_weekly_state';

export function weeklyDue(lastCompletedAt: string, cursor: string, at: Date): boolean {
    if (cursor) return true;
    const last = Date.parse(lastCompletedAt || '') || 0;
    return at.getTime() - last >= 7 * 86_400_000;
}

async function executeForecastWeekly(mode: 'scheduled' | 'manual', deadline: number) {
    const startedAt = nowIso();
    const t0 = Date.now();
    const eventId = `${startedAt.replace(/[^0-9]/g, '')}_${randomId(4)}`;
    const prior = (await getDoc(FC_STATE))?.data ?? {};
    await writeDoc(FC_STATE, { ...prior, lastStartedAt: startedAt });
    try {
        const { weeklyForOrganization } = await import('./forecastRecommendations');
        const orgs = (await listDocs('organizations')).filter((o) => !['suspended', 'pending_approval', 'rejected'].includes(str(o.data.status))).map((o) => o.id).sort();
        const [cursorOrg, cursorMaterial] = str(prior.cursor).split('|');
        const todo = cursorOrg ? orgs.filter((id) => id >= cursorOrg) : orgs;
        const total = { organizations: 0, evaluated: 0, failed: 0 };
        let next = '';
        for (const orgId of todo) {
            if (Date.now() > deadline) { next = orgId; break; }
            const r = await weeklyForOrganization(orgId, deadline, orgId === cursorOrg ? cursorMaterial || '' : '');
            total.organizations++; total.evaluated += r.done; total.failed += r.failed;
            if (!r.complete) { next = `${orgId}|${r.cursor}`; break; }
        }
        const completedAt = nowIso();
        const result = { ...total, complete: !next, resumeFrom: next };
        await writeDoc(FC_STATE, { ...prior, lastStartedAt: startedAt, cursor: next, ...(next ? {} : { lastCompletedAt: completedAt }), lastResult: result, lastError: '', lastErrorAt: '' });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: FC_JOB_ID, mode, status: 'success', startedAt, completedAt, durationMs: Date.now() - t0, ...result,
            summary: `${total.evaluated} material(s) re-forecast in ${total.organizations} organization(s), ${total.failed} failed${next ? '; continues next tick' : ''}. Results are recommendations only.` }, { exists: false });
        await audit([{ category: 'automation', action: 'inv.forecast_weekly.success', details: `${mode}: ${total.evaluated} evaluated, ${total.failed} failed${next ? ' (partial)' : ''}` }]);
        return result;
    } catch (e) {
        const message = e instanceof Error ? e.message : 'Weekly forecasting failed';
        const completedAt = nowIso();
        await writeDoc(FC_STATE, { ...prior, lastStartedAt: startedAt, lastError: message.slice(0, 250), lastErrorAt: completedAt });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: FC_JOB_ID, mode, status: 'failed', startedAt, completedAt, durationMs: Date.now() - t0, error: message.slice(0, 250) }, { exists: false });
        await audit([{ category: 'automation', action: 'inv.forecast_weekly.failure', outcome: 'failure', details: message.slice(0, 400) }]);
        throw e;
    }
}

// ===== Purchase agreement dates =====
// Daily: starts activated agreements whose start date has come and ends those past their end date, putting the
// materials back on their own procurement parameters. Each change is in the agreement history and the audit trail.

const PA_JOB_ID = 'prc.agreements-daily';
const PA_STATE = 'system/purchase_agreements_state';
export const agreementsDue = (lastCompletedAt: string, at: Date) => (lastCompletedAt || '').slice(0, 10) !== at.toISOString().slice(0, 10);

async function executeAgreementDates(mode: 'scheduled' | 'manual', deadline: number) {
    const startedAt = nowIso();
    const t0 = Date.now();
    const eventId = `${startedAt.replace(/[^0-9]/g, '')}_${randomId(4)}`;
    const prior = (await getDoc(PA_STATE))?.data ?? {};
    try {
        const { settleAllOrganizations } = await import('./purchaseAgreements');
        const r = await settleAllOrganizations(deadline);
        const completedAt = nowIso();
        await writeDoc(PA_STATE, { ...prior, lastStartedAt: startedAt, lastCompletedAt: completedAt, lastResult: r, lastError: '', lastErrorAt: '' });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: PA_JOB_ID, mode, status: 'success', startedAt, completedAt, durationMs: Date.now() - t0, ...r,
            summary: `${r.started} purchase agreement(s) started and ${r.expired} ended in ${r.organizations} organization(s)` }, { exists: false });
        await audit([{ category: 'automation', action: 'prc.agreements_daily.success', details: `${mode}: ${r.started} started, ${r.expired} ended` }]);
        return r;
    } catch (e) {
        const message = e instanceof Error ? e.message : 'Purchase agreement dates failed';
        const completedAt = nowIso();
        await writeDoc(PA_STATE, { ...prior, lastStartedAt: startedAt, lastError: message.slice(0, 250), lastErrorAt: completedAt });
        await writeDoc(`${RUNS_COL}/${eventId}`, { jobId: PA_JOB_ID, mode, status: 'failed', startedAt, completedAt, durationMs: Date.now() - t0, error: message.slice(0, 250) }, { exists: false });
        await audit([{ category: 'automation', action: 'prc.agreements_daily.failure', outcome: 'failure', details: message.slice(0, 400) }]);
        throw e;
    }
}

// ===== Procurement approval cover =====
// Puts delegates on waiting approvals and lets the next authority level act after the configured hours. Never approves.

const COVER_JOB_ID = 'prc.approval-cover';
const COVER_STATE = 'system/procurement_cover_state';
async function executeApprovalCover(mode: 'scheduled' | 'manual', deadline: number) {
    const startedAt = nowIso(), prior = (await getDoc(COVER_STATE))?.data ?? {}, { refreshCover } = await import('./approvalCover'), { askExpiringPrices } = await import('./supplierDesk'), { askEndingDocuments } = await import('./vendorOnboarding');
    const orgs = (await listDocs('organizations')).filter((o) => !['suspended', 'pending_approval', 'rejected'].includes(str(o.data.status))).map((o) => o.id).sort();
    const cursor = str(prior.cursor), result = { organizations: 0, checked: 0, escalated: 0, delegated: 0, pricesAsked: 0, documentsAsked: 0, failed: 0, resumeFrom: '' };
    for (const org of orgs.filter((x) => !cursor || x >= cursor)) {
        if (Date.now() > deadline - 5000) { result.resumeFrom = org; break; }
        try { const r = await refreshCover(org, deadline - 3000); result.organizations++; result.checked += r.checked; result.escalated += r.escalated; result.delegated += r.delegated; result.pricesAsked += await askExpiringPrices(org, deadline - 3000); result.documentsAsked += await askEndingDocuments(org, deadline - 3000); } catch (e) { result.failed++; console.warn('Approval cover failed', org, e); }
    }
    const completedAt = nowIso();
    await writeDoc(COVER_STATE, { ...prior, lastStartedAt: startedAt, cursor: result.resumeFrom, ...(result.resumeFrom ? {} : { lastCompletedAt: completedAt }), lastResult: result, lastError: result.failed ? 'Some organizations failed; retry on the next run.' : '', lastErrorAt: result.failed ? completedAt : '' });
    if (result.escalated || result.delegated || result.pricesAsked || result.documentsAsked || result.failed) await writeDoc(`${RUNS_COL}/${startedAt.replace(/[^0-9]/g, '')}_${randomId(4)}`, { jobId: COVER_JOB_ID, mode, status: result.failed ? 'failed' : 'success', startedAt, completedAt, ...result, summary: `${result.escalated} approval(s) escalated, ${result.delegated} delegate change(s), ${result.pricesAsked} supplier(s) asked to keep prices` }, { exists: false });
    return result;
}

// ===== Supplier screening =====
// Loads the official sanctions and exclusion lists once a day, then compares every supplier whose names or lists changed.

const SEAL_JOB_ID = 'sec.audit-seal';
const LINK_JOB_ID = 'prc.connections';
const SCREEN_JOB_ID = 'prc.supplier-screening';
const SCREEN_STATE = 'system/supplier_screening_state';
async function executeScreening(mode: 'scheduled' | 'manual', deadline: number) {
    const startedAt = nowIso(), prior = (await getDoc(SCREEN_STATE))?.data ?? {}, { SOURCES, refreshList, listState } = await import('./screeningLists'), { screenOrg } = await import('./supplierScreening');
    const result = { loaded: 0, failed: 0, organizations: 0, compared: 0, waiting: 0, resumeFrom: '' };
    for (const s of SOURCES) { if (Date.now() > deadline - 30_000) break; const r = await refreshList(s.key); if (r === 'loaded') result.loaded++; if (r === 'failed') result.failed++; }
    const orgs = (await listDocs('organizations')).filter((o) => !['suspended', 'pending_approval', 'rejected'].includes(str(o.data.status))).map((o) => o.id).sort(), cursor = str(prior.cursor);
    for (const org of orgs.filter((x) => !cursor || x >= cursor)) {
        if (Date.now() > deadline - 5000) { result.resumeFrom = org; break; }
        try { const r = await screenOrg(org, deadline - 3000); result.organizations++; result.compared += r.compared; result.waiting += r.waiting; if (!r.done) { result.resumeFrom = org; break; } } catch (e) { result.failed++; console.warn('Supplier screening failed', org, e instanceof Error ? e.message : ''); }
    }
    const completedAt = nowIso(), old = (await listState()).sources.filter((s) => s.stale).map((s) => s.name);
    const error = old.length ? `Out of date: ${old.join(', ')}` : result.failed ? 'Some steps failed; retry on the next run.' : '';
    await writeDoc(SCREEN_STATE, { ...prior, lastStartedAt: startedAt, cursor: result.resumeFrom, ...(result.resumeFrom ? {} : { lastCompletedAt: completedAt }), lastResult: result, lastError: error, lastErrorAt: error ? completedAt : '' });
    if (result.loaded || result.compared || result.failed) await writeDoc(`${RUNS_COL}/${startedAt.replace(/[^0-9]/g, '')}_${randomId(4)}`, { jobId: SCREEN_JOB_ID, mode, status: result.failed ? 'failed' : 'success', startedAt, completedAt, ...result, summary: `${result.loaded} list(s) loaded, ${result.compared} supplier(s) compared, ${result.waiting} waiting for a decision` }, { exists: false });
    return result;
}

// ===== Job registry =====
// One shared, OIDC-verified heartbeat drives every job. Each job decides whether it is due, runs under its own lock for
// the tick, keeps its own state and history, and fails on its own without stopping the others.

interface Job {
    id: string;
    due: (at: Date) => Promise<boolean>;
    run: (mode: 'scheduled' | 'manual', deadline: number) => Promise<unknown>;
}
const CALENDAR_JOB_ID='fin.period-transition';
const CALENDAR_STATE='system/finance_period_transition_state';
async function executeCalendarTransition(mode:'scheduled'|'manual',deadline:number){
 const startedAt=nowIso(),prior=(await getDoc(CALENDAR_STATE))?.data??{};
 const {advanceFinancePeriods,unitsOf}=await import('./finCore');
 const orgs=(await listDocs('organizations')).filter(o=>!['suspended','pending_approval','rejected'].includes(str(o.data.status))).map(o=>o.id).sort();
 const cursor=str(prior.cursor),result={entities:0,changed:0,missingCurrent:0,failed:0,complete:true,resumeFrom:''};
 for(const org of orgs.filter(o=>!cursor||o>=cursor)){
  if(Date.now()>deadline-5000){result.complete=false;result.resumeFrom=org;break;}
  try{
   for(const le of (await unitsOf(org)).values()){
    if(le.level!=='legal_entity'||le.status!=='active')continue;
    if(Date.now()>deadline-5000){result.complete=false;result.resumeFrom=org;break;}
    try{const r=await advanceFinancePeriods(org,le.id);result.entities++;result.changed+=r.changed;if(r.missingCurrent)result.missingCurrent++;}catch(e){result.failed++;console.warn('Calendar transition failed',org,le.id,e);}
   }
   if(!result.complete)break;
  }catch(e){result.failed++;console.warn('Calendar organization sweep failed',org,e);}
 }
 const completedAt=nowIso();
 await writeDoc(CALENDAR_STATE,{...prior,lastStartedAt:startedAt,cursor:result.resumeFrom,...(result.complete?{lastCompletedAt:completedAt}:{}),lastResult:result,lastError:result.failed?'Some legal entities failed; retry next heartbeat.':'',lastErrorAt:result.failed?completedAt:''});
 if(result.changed||result.failed||result.missingCurrent)await writeDoc(RUNS_COL+'/'+startedAt.replace(/[^0-9]/g,'')+'_'+randomId(4),{jobId:CALENDAR_JOB_ID,mode,status:result.failed?'failed':'success',startedAt,completedAt,...result},{exists:false});
 return result;
}
const JOBS: Job[] = [
    {id:CALENDAR_JOB_ID,due:async()=>true,run:executeCalendarTransition},
    {id:'mnt.pm-generation',due:async()=>true,run:(_mode,deadline)=>sweepPmGeneration(Math.min(deadline,Date.now()+15000))},
    // Codes of the day for people on site, and reminders to sign out.
    { id: 'prj.work-codes', due: async () => true, run: async (_mode, deadline) => (await import('./prjWorkSite')).sweepWork(Math.min(deadline, Date.now() + 25_000)) },
    // Plans of projects take their progress from orders, receipts, invoices and days on site.
    // Maturity assessments create, start and lock themselves by the calendar.
    { id: 'mat.rounds', due: async () => true, run: async (_mode, deadline) => (await import('./maturity')).sweepMaturity(Math.min(deadline, Date.now() + 30_000)) },
    { id: 'prj.follow-records', due: async (at) => (await import('./prjFollow')).followDue(at), run: async (_mode, deadline) => (await import('./prjFollow')).sweepFollow(Math.min(deadline, Date.now() + 40_000)) },
    {
        id: JOB_ID,
        due: async (at) => automationDue(settingsOf(await getDoc('system/fx_config')), str((await getDoc(STATE))?.data.lastCompletedAt), at),
        run: (mode) => executeFx(mode),
    },
    {
        id: MRP_JOB_ID,
        due: async (at) => {
            const s = (await sweepState())?.data ?? {};
            return mrpSweepDue(await mrpSweepConfig(), { lastCompletedAt: str(s.lastCompletedAt), cursor: str(s.cursor) }, at);
        },
        run: (mode, deadline) => executeMrpSweep(mode, deadline),
    },
    {
        id: ST_JOB_ID,
        due: async (at) => {
            const s = (await getDoc(ST_STATE))?.data ?? {};
            return !!str(s.cursor) || stockTakeAutomationDue(str(s.lastCompletedAt), at);
        },
        run: (mode, deadline) => executeStockTakeSessions(mode, deadline),
    },
    {
        id: FC_JOB_ID,
        due: async (at) => {
            const st = (await getDoc(FC_STATE))?.data ?? {};
            return weeklyDue(str(st.lastCompletedAt), str(st.cursor), at);
        },
        run: (mode, deadline) => executeForecastWeekly(mode, deadline),
    },
    {
        id: WF_JOB_ID,
        due: async (at) => {
            const st = (await getDoc(WF_STATE))?.data ?? {};
            return workflowSweepDue(str(st.lastCompletedAt), str(st.cursor), at);
        },
        run: (mode, deadline) => executeWorkflowSweep(mode, deadline),
    },
    {
        id: RM_JOB_ID,
        due: async (at) => { const st = (await getDoc(RM_STATE))?.data ?? {}; return !!str(st.cursor) || at.getTime() - (Date.parse(str(st.lastCompletedAt)) || 0) >= 14 * 60_000; },
        run: (mode, deadline) => executeReminders(mode, deadline),
    },
    {
        id: COVER_JOB_ID,
        due: async (at) => { const st = (await getDoc(COVER_STATE))?.data ?? {}; return !!str(st.cursor) || at.getTime() - (Date.parse(str(st.lastCompletedAt)) || 0) >= 15 * 60_000; },
        run: (mode, deadline) => executeApprovalCover(mode, deadline),
    },
    {
        id: SCREEN_JOB_ID,
        due: async (at) => { const st = (await getDoc(SCREEN_STATE))?.data ?? {}; return !!str(st.cursor) || at.getTime() - (Date.parse(str(st.lastCompletedAt)) || 0) >= 60 * 60_000; },
        run: (mode, deadline) => executeScreening(mode, deadline),
    },
    {
        id: PA_JOB_ID,
        due: async (at) => agreementsDue(str((await getDoc(PA_STATE))?.data.lastCompletedAt), at),
        run: (mode, deadline) => executeAgreementDates(mode, deadline),
    },
    {
        // Two hours after midnight UTC the entries of the day before are complete.
        id: SEAL_JOB_ID,
        due: async (at) => { const st = (await getDoc(SEAL_STATE))?.data ?? {}; return at.getUTCHours() >= 2 && (!!str(st.cursor) || str(st.lastCompletedAt).slice(0, 10) < at.toISOString().slice(0, 10)); },
        run: async (_mode, deadline) => executeAuditSeals(deadline),
    },
    {
        id: LINK_JOB_ID,
        due: async (at) => { const st = (await getDoc(CONNECTION_STATE))?.data ?? {}; return !!str(st.cursor) || at.getTime() - (Date.parse(str(st.lastCompletedAt)) || 0) >= 12 * 3_600_000; },
        run: async (_mode, deadline) => executeConnections(deadline),
    },
];
const TICK_BUDGET_MS = 100_000;

export const automationRoutes = {
    'POST /api/admin/automations/status': [staff('automations.status', 'super', async () => {
        developmentOnly(); return status();
    })],
    'POST /api/admin/automations/activate': [staff('automations.activate', 'super', async (ctx) => {
        developmentOnly();
        if (str(ctx.body.confirm) !== 'ACTIVATE AUTOMATIONS') throw new HttpError(400, 'Confirm ACTIVATE AUTOMATIONS.');
        const audience = configuredAudience();
        const destination = audience + 'api/internal/automations/heartbeat';
        const body = {
            name: SCHEDULER_PATH, description: 'Shared MEMS automation heartbeat (jobs configured inside MEMS)',
            schedule: '*/5 * * * *', timeZone: 'Etc/UTC', attemptDeadline: '120s',
            httpTarget: {
                uri: destination, httpMethod: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: Buffer.from('{}').toString('base64'),
                oidcToken: { serviceAccountEmail: SCHEDULER_SA, audience },
            },
            retryConfig: { retryCount: 1, minBackoffDuration: '10s', maxBackoffDuration: '30s' },
        };
        let response = await googleRequest(SCHEDULER_API, 'GET');
        if (response.status === 404) {
            response = await googleRequest(`https://cloudscheduler.googleapis.com/v1/projects/${PROJECT}/locations/${REGION}/jobs`, 'POST', body);
        } else if (response.ok) {
            // A single named job is managed here; never overwrite another job's destination implicitly.
            const prior = await response.json() as { httpTarget?: { uri?: string } };
            if (prior.httpTarget?.uri !== destination) throw new HttpError(409, 'Existing automation heartbeat points elsewhere. Review it in Cloud Scheduler before changing it.');
            response = await googleRequest(SCHEDULER_API + '?updateMask=schedule,timeZone,httpTarget,attemptDeadline,retryConfig', 'PATCH', body);
        }
        if (!response.ok) {
            if ([401, 403].includes(response.status)) {
                // The application must not elevate IAM itself. Return specific instructions
                // while keeping Google API details and credentials out of the browser.
                throw new HttpError(403,
                    'Cloud Scheduler provisioning is not authorized. A Google Cloud project administrator must enable the Cloud Scheduler API, grant Cloud Scheduler Admin to the MEMS development runtime account, and grant Service Account User on the dedicated scheduler identity. These are one-time permissions; retry Activate after they are approved.');
            }
            if (response.status === 404) throw new HttpError(503, 'The Cloud Scheduler API or target job is unavailable in development. Enable Cloud Scheduler API and retry.');
            // HTTP 400 may contain an actionable field/location validation error; surface
            // only a short Google-provided diagnostic to the platform super administrator.
            if (response.status === 400) {
                const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null;
                const detail = str(payload?.error?.message).slice(0, 300).replace(/[\r\n]+/g, ' ');
                throw new HttpError(400, `Cloud Scheduler rejected the ${REGION} job: ${detail || 'invalid request'}.`);
            }
            throw new HttpError(502, `Could not create the shared automation trigger (HTTP ${response.status}).`);
        }
        // Fire once through Cloud Scheduler itself so the OIDC callback can be verified
        // immediately, without waiting for the next five-minute tick.
        const probe = await googleRequest(SCHEDULER_API + ':run', 'POST', {});
        const probeQueued = probe.ok;
        if (!probeQueued) console.warn('Scheduler job created but initial trigger failed', probe.status);
        await audit([{ category: 'admin', action: 'automations.engine.activate', actor: ctx.actor, meta: ctx.meta, details: `Shared ${SCHEDULER} provisioned in ${REGION}; initial callback ${probeQueued ? 'requested' : 'not started'}` }]);
        return { ok: true, region: REGION, verifiedCallbackRequested: probeQueued,
            message: probeQueued
                ? 'Shared scheduler saved in me-central1 (Doha). A signed test callback was requested; tap Check connection to verify.'
                : 'Shared scheduler saved in me-central1 (Doha). Initial test could not be started; wait for its next five-minute tick and check connection.' };
    })],
    'POST /api/admin/automations/job/config': [staff('automations.job.config', 'super', async (ctx) => {
        developmentOnly();
        if (str(ctx.body.jobId) !== MRP_JOB_ID) throw new HttpError(400, 'Only the replenishment sweep is configured here; exchange rates are configured under FX automation.');
        const reason = str(ctx.body.reason).trim();
        if (reason.length < 10 || reason.length > 300) throw new HttpError(400, 'Give the reason for the change (10 to 300 characters).');
        const hours = Number(ctx.body.intervalHours);
        if (!MRP_INTERVALS.includes(hours)) throw new HttpError(400, `Choose an interval of ${MRP_INTERVALS.join(', ')} hours.`);
        const enabled = ctx.body.enabled === true;
        const before = await mrpSweepConfig();
        await writeDoc(MRP_CONFIG, { enabled, intervalHours: hours, updatedBy: ctx.uid, updatedByEmail: ctx.actor.email, updatedAt: nowIso(), reason });
        await audit([{ category: 'admin', action: 'automations.job.config', actor: ctx.actor, meta: ctx.meta, target: { type: 'automation_job', label: MRP_JOB_ID },
            details: `${before.enabled ? 'enabled' : 'disabled'} every ${before.intervalHours}h → ${enabled ? 'enabled' : 'disabled'} every ${hours}h. Reason: ${reason}` }]);
        return { ok: true, enabled, intervalHours: hours };
    })],
    'POST /api/admin/automations/job/run': [staff('automations.job.run', 'super', async (ctx) => {
        developmentOnly();
        const job = JOBS.find((j) => j.id === str(ctx.body.jobId));
        if (!job) throw new HttpError(404, 'Unknown automation job.');
        const at = new Date();
        const lock = await writeDoc(`automation_locks/${job.id.replace(/[^A-Za-z0-9_-]/g, '_')}_${at.toISOString().slice(0, 16).replace(/[^0-9]/g, '')}`,
            { startedAt: at.toISOString(), expiresAt: new Date(at.getTime() + 5 * 60000).toISOString(), jobId: job.id, manual: true }, { exists: false });
        if (!lock) throw new HttpError(409, 'This job is already running this minute. Try again shortly.');
        await audit([{ category: 'admin', action: 'automations.job.run', actor: ctx.actor, meta: ctx.meta, target: { type: 'automation_job', label: job.id }, details: 'Manual run requested' }]);
        const result = await job.run('manual', Date.now() + 50_000);
        return { ok: true, result };
    })],
    'POST /api/internal/automations/heartbeat': [async (ctx: RouterContext) => {
        try { await verifyHeartbeat(ctx); } catch { return error('Unauthorized automation caller.', 401); }
        const at = new Date();
        const deadline = at.getTime() + TICK_BUDGET_MS;
        const previous = await getDoc(STATE);
        await writeDoc(STATE, { ...(previous?.data || {}), lastReceivedAt: at.toISOString(), lastVerifiedHeartbeatAt: at.toISOString() });
        const bucket = at.toISOString().slice(0, 16).replace(/[^0-9]/g, '');
        const results: Record<string, string> = {};
        let failures = 0;
        let ran = 0;
        for (const job of JOBS) {
            if (Date.now() > deadline - 10_000) { results[job.id] = 'deferred: tick budget used'; continue; }
            let due = false;
            try { due = await job.due(at); } catch { results[job.id] = 'skipped: could not read its schedule'; continue; }
            if (!due) { results[job.id] = 'not due'; continue; }
            const lock = await writeDoc(`automation_locks/${job.id.replace(/[^A-Za-z0-9_-]/g, '_')}_${bucket}`,
                { startedAt: at.toISOString(), expiresAt: new Date(at.getTime() + 5 * 60000).toISOString(), jobId: job.id }, { exists: false });
            if (!lock) { results[job.id] = 'skipped: another scheduler attempt holds this tick'; continue; }
            ran++;
            try { await job.run('scheduled', deadline); results[job.id] = 'success'; }
            catch { failures++; results[job.id] = 'failed (see Automation Center history)'; }
        }
        // Retry the tick only when every job that ran failed; successful jobs are never repeated.
        if (ran > 0 && failures === ran) return error('Automation failed; see MEMS Automation Center history.', 503);
        return json({ ok: true, results });
    }],
};
