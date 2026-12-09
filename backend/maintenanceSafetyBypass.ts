import { HttpError, getDoc, nowIso, str, writeDoc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { bypass, readTestMode, testModeActiveFor } from './testModeCore';

/**
 * Temporary safety-gate bypass for work order assessment and planning — TEST MODE ONLY.
 *
 * Only the organization super admin can switch it on, and only while the MEMS test mode is in force for the tenant
 * (development environment, never live data). It expires on its own (at most 24 hours and never after test mode
 * ends) and, while on, relaxes the safety gates of assessment and planning for that super admin's own requests only:
 * incomplete equipment task safety, LOTO / live-work risk and permit rules, intolerable residual risk, the
 * every-task-has-a-risk review and the risk-review readiness item. Execution, isolation, window safety prerequisites
 * and safety sign-off are never relaxed. Each relaxed gate is recorded in the high-priority test mode audit.
 */
export const SAFETY_BYPASS_PHRASE = 'BYPASS SAFETY';
export const SAFETY_BYPASS_MAX_HOURS = 24;
const docPath = (orgId: string) => `organizations/${orgId}/maintenance_settings/safety_bypass`;

export type SafetyBypassState = { enabled: boolean; expiresAt: string; reason: string; by: string; name: string; at: string; version: number };

async function stateOf(orgId: string): Promise<SafetyBypassState> {
    const d = (await getDoc(docPath(orgId)))?.data ?? {};
    return { enabled: d.enabled === true, expiresAt: str(d.expiresAt), reason: str(d.reason), by: str(d.by), name: str(d.name), at: str(d.at), version: Number(d.version) || 0 };
}
const inForce = (s: SafetyBypassState, now = Date.now()) => s.enabled && Date.parse(s.expiresAt) > now;
const eligible = (ctx: OrgContext) => ctx.role === 'org_super_admin' && ctx.testMode === true;

/** Whether the safety gates of assessment and planning are relaxed for this request (super admin in test mode). */
export async function safetyBypassActive(ctx: OrgContext): Promise<boolean> {
    if (!eligible(ctx) || !(await testModeActiveFor(ctx.orgId))) return false;
    return inForce(await stateOf(ctx.orgId));
}

/**
 * Whether the bypass is in force for the organization (test mode on, switched on, not expired), whoever asks.
 * Used only to honour what a super admin already bypassed and recorded on a work order; it never relaxes a gate itself.
 */
export async function safetyBypassInForce(orgId: string): Promise<boolean> {
    return (await testModeActiveFor(orgId)) && inForce(await stateOf(orgId));
}

/** Relax one safety gate when the bypass is in force: records the rule in the test mode audit. */
export function relaxSafety(active: boolean, ctx: OrgContext, rule: string): boolean {
    return active && bypass(ctx, 'mnt.safety_bypass.' + rule);
}

export const maintenanceSafetyBypassRoutes = {
    /** State of the bypass: shown on work orders while in force, and in setup to the super admin in test mode. */
    'POST /api/org/mnt/safety-bypass/status': [
        orgRoute('org.mnt.safety_bypass.status', 'MNT.view', async (ctx) => {
            const [s, tm] = await Promise.all([stateOf(ctx.orgId), readTestMode()]);
            const testMode = await testModeActiveFor(ctx.orgId);
            const active = testMode && inForce(s);
            return {
                available: eligible(ctx) && testMode, active, appliesToMe: active && eligible(ctx),
                testModeExpiresAt: testMode ? tm.expiresAt : '', maxHours: SAFETY_BYPASS_MAX_HOURS, phrase: SAFETY_BYPASS_PHRASE,
                state: active || eligible(ctx) ? s : { ...s, reason: '' },
            };
        }),
    ],

    /** Switch the bypass on (reason, duration, typed phrase) or off. Super admin in test mode only; audited. */
    'POST /api/org/mnt/safety-bypass/set': [
        orgRoute('org.mnt.safety_bypass.set', 'ADM.workflows', async (ctx) => {
            if (ctx.role !== 'org_super_admin') throw new HttpError(403, 'Only the organization super admin can change the safety bypass.');
            const on = ctx.body.enabled === true;
            if (on && !(ctx.testMode === true && await testModeActiveFor(ctx.orgId))) throw new HttpError(403, 'The safety bypass is available only while MEMS test mode is in force for this organization.');
            const raw = await getDoc(docPath(ctx.orgId)), cur = await stateOf(ctx.orgId);
            if (Number(ctx.body.expectedVersion) !== cur.version) throw new HttpError(409, 'The safety bypass changed since you opened it. Reload and try again.');
            const reason = str(ctx.body.reason).trim().slice(0, 500);
            if (reason.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).');
            const at = nowIso();
            let expiresAt = '';
            if (on) {
                if (str(ctx.body.phrase).trim() !== SAFETY_BYPASS_PHRASE) throw new HttpError(400, `Type ${SAFETY_BYPASS_PHRASE} to confirm.`);
                const hours = Number(ctx.body.hours);
                if (!Number.isInteger(hours) || hours < 1 || hours > SAFETY_BYPASS_MAX_HOURS) throw new HttpError(400, `Choose 1 to ${SAFETY_BYPASS_MAX_HOURS} hours.`);
                const tm = Date.parse((await readTestMode()).expiresAt);
                expiresAt = new Date(Math.min(Date.now() + hours * 3600000, Number.isFinite(tm) ? tm : 0)).toISOString();
                if (Date.parse(expiresAt) <= Date.now()) throw new HttpError(409, 'Test mode is about to end; the safety bypass cannot outlast it.');
            }
            const ok = await writeDoc(docPath(ctx.orgId), {
                enabled: on, expiresAt, reason, by: ctx.uid, name: `${str(ctx.me?.data.firstName)} ${str(ctx.me?.data.lastName)}`.trim() || str(ctx.me?.data.email), at, version: cur.version + 1,
            }, raw ? { updateTime: raw.updateTime } : { exists: false });
            if (!ok) throw new HttpError(409, 'The safety bypass changed meanwhile. Reload and try again.');
            await record(ctx, on ? 'org.mnt.safety_bypass.enable' : 'org.mnt.safety_bypass.disable', 'safety_bypass', `${on ? `Safety gates of WO assessment and planning bypassed until ${expiresAt}` : 'Safety bypass switched off'} · ${reason}`.slice(0, 400));
            return { ok: true, expiresAt };
        }),
    ],
};
