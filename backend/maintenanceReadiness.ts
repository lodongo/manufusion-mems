// ---------------------------------------------------------------------------
// Work order readiness: prioritised report with drill-down, manual and manual follow-up steps.
// Called from the maintenance operations route (org/mnt/operations) with its helpers, so every permission, job-role
// gate, history entry and audit event follows the existing maintenance rules.
//
//   readiness_report          open work orders in scope, in priority sequence, with readiness %, phase, the dimension
//                             waiting, delays, and bottlenecks (open sub-steps across work orders with their ages)
//   readiness_step            add or update a manual sub-step (any order; a preceding step never blocks a later one)
// Scheduling happens in one place: the maintenance window (save_window in the maintenance operations).
// Planning actions need MNT.WO.plan and the MNT.WO.PLAN job role at the work order's location.
// ---------------------------------------------------------------------------
import { HttpError, getDoc, isObj, listDocs, nowIso, randomId, str, type Doc, type Obj as CoreObj } from './core';
import type { OrgContext } from './guards';
import { MANUAL_LIBRARY, DIMENSIONS, bottlenecks, prioritySort, type DimensionKey } from './maintenanceReadinessModel';

type Obj = Record<string, unknown>;
const object = (v: unknown): Obj => (isObj(v) ? v : {});
const rows = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const OPEN = ['planning', 'plan_ready', 'released', 'scheduled'];

export interface ReadinessDeps {
    order: (ctx: OrgContext, code: unknown) => Promise<Doc>;
    authority: (ctx: OrgContext, wo: Doc, permission: string, gate?: string) => Promise<void>;
    saveWo: (ctx: OrgContext, wo: Doc, patch: CoreObj, action: string, note?: string) => Promise<void>;
    visible: (ctx: OrgContext, path: string[]) => Promise<boolean>;
    displayName: (ctx: OrgContext) => string;
    syncOrderAfter: (ctx: OrgContext, id: string, source: string) => Promise<void>;
}

const root = (ctx: OrgContext) => `organizations/${ctx.orgId}`;
const rank = (code: unknown) => { const m = /(\d+)\s*$/.exec(str(code)); return m ? Number(m[1]) : 99; };

export async function readinessActions(ctx: OrgContext, action: string, deps: ReadinessDeps): Promise<unknown | undefined> {
    const b = ctx.body;
    if (action === 'readiness_report') {
        const wos = (await listDocs(`${root(ctx)}/work_orders`)).filter((w) => OPEN.includes(str(w.data.status)) && w.data.executionMode !== 'request_closure' && !str(w.data.directCompletion && object(w.data.directCompletion).at));
        const visible: Doc[] = [];
        for (const w of wos) if (await deps.visible(ctx, texts(w.data.path))) visible.push(w);
        // Work orders never evaluated yet are refreshed now (a few at a time), so the report is complete.
        const missing = visible.filter((w) => !isObj(w.data.readinessSnapshot)).slice(0, 25);
        for (const w of missing) await deps.syncOrderAfter(ctx, w.id, 'readiness_report');
        const fresh = missing.length ? new Map((await Promise.all(missing.map((w) => getDoc(`${root(ctx)}/work_orders/${w.id}`)))).filter((x): x is Doc => !!x).map((x) => [x.id, x])) : new Map<string, Doc>();
        const list = visible.map((w0) => {
            const w = fresh.get(w0.id) ?? w0;
            const d = w.data, snap = object(d.readinessSnapshot);
            return {
                code: w.id, title: str(d.title), status: str(d.status), workflowLabel: str(d.workflowLabel), workflowReason: str(d.workflowReason), workflowSince: str(d.workflowSince),
                priorityCode: str(d.priorityCode), priorityLabel: str(d.priorityLabel) || 'Not set', priorityRank: rank(d.priorityCode),
                severityLabel: str(d.criticalityLabel) || str(d.severityLabel), severityRank: rank(d.criticalityCode),
                scheduledStart: str(d.scheduledStart), scheduledEnd: str(d.scheduledEnd), unitName: str(d.unitName), unitCode: str(d.unitCode), siteName: str(d.siteName),
                maintenanceType: str(d.maintenanceTypeLabel), windowId: str(d.windowId), readinessAchievedAt: str(d.readinessAchievedAt),
                phase: str(snap.phase) || 'not_ready', readinessPct: Number(snap.readinessPct) || 0, fullyReady: snap.fullyReady === true,
                dimensions: rows(snap.dimensions), delays: Number(snap.delays) || 0, steps: rows(snap.steps), asOf: str(snap.asOf),
            };
        });
        const ordered = prioritySort(list).map((x, i) => ({ ...x, sequence: i + 1 }));
        const snaps = ordered.map((x) => ({ code: x.code, snapshot: { steps: x.steps } as never }));
        return {
            workOrders: ordered,
            bottlenecks: bottlenecks(snaps),
            summary: {
                total: ordered.length,
                fullyReady: ordered.filter((x) => x.fullyReady).length,
                awaitingOpportunity: ordered.filter((x) => x.phase === 'ready_awaiting_opportunity').length,
                scheduled: ordered.filter((x) => x.phase === 'scheduled').length,
                withDelays: ordered.filter((x) => x.delays > 0).length,
                averagePct: ordered.length ? Math.round(ordered.reduce((n, x) => n + x.readinessPct, 0) / ordered.length) : 0,
            },
            dimensions: DIMENSIONS,
        };
    }

    if (action === 'readiness_step') {
        const wo = await deps.order(ctx, b.code);
        if (!OPEN.includes(str(wo.data.status))) throw new HttpError(409, 'Readiness can be updated only while the work order is being prepared or scheduled.');
        await deps.authority(ctx, wo, 'MNT.WO.plan', 'MNT.WO.PLAN');
        const dimension = str(b.dimension) as DimensionKey;
        if (!DIMENSIONS.some((x) => x.key === dimension)) throw new HttpError(400, 'Choose a readiness area.');
        let key = str(b.step);
        const custom = rows(wo.data.readinessCustomSteps);
        const extra: Obj = {};
        if (key === 'custom') {
            const label = str(b.label).trim();
            if (label.length < 3 || label.length > 80) throw new HttpError(400, 'Name the follow-up step (3 to 80 characters).');
            if (custom.length >= 40) throw new HttpError(409, 'This work order already has 40 custom steps.');
            key = 'c_' + randomId(4);
            extra.readinessCustomSteps = [...custom, { key, dimension, label, at: nowIso(), by: ctx.uid }];
        } else if (!MANUAL_LIBRARY[dimension].some((x) => x.key === key) && !custom.some((c) => str(c.key) === key && str(c.dimension) === dimension)) {
            throw new HttpError(400, 'Choose a follow-up step for this area.');
        }
        const state = str(b.state);
        if (!['waiting', 'in_progress', 'done', 'blocked', 'not_needed', 'remove'].includes(state)) throw new HttpError(400, 'Choose the state of the step.');
        const note = str(b.note).trim().slice(0, 500);
        if (['blocked', 'not_needed', 'remove'].includes(state) && note.length < 10) throw new HttpError(400, 'Say why (at least 10 characters).');
        const expectedDate = str(b.expectedDate);
        if (expectedDate && (!DAY_RE.test(expectedDate) || !Number.isFinite(Date.parse(expectedDate)))) throw new HttpError(400, 'Enter the expected date as YYYY-MM-DD.');
        const all = object(wo.data.readinessSteps);
        const dim = { ...object(all[dimension]) };
        const prev = object(dim[key]);
        const at = nowIso();
        if (state === 'remove') {
            if (!Object.keys(prev).length) throw new HttpError(404, 'That step is not on this work order.');
            delete dim[key];
        } else {
            dim[key] = {
                state, note, expectedDate, at, by: ctx.uid, byName: deps.displayName(ctx),
                addedAt: str(prev.addedAt) || at, doneAt: state === 'done' ? (str(prev.state) === 'done' ? str(prev.doneAt) : at) : '',
                history: [{ at, by: ctx.uid, byName: deps.displayName(ctx), from: str(prev.state) || 'new', to: state, note, expectedDate }, ...rows(prev.history)].slice(0, 20),
            };
        }
        const label = MANUAL_LIBRARY[dimension].find((x) => x.key === key)?.label || str(b.label) || str(custom.find((c) => str(c.key) === key)?.label) || key;
        await deps.saveWo(ctx, wo, { ...extra, readinessSteps: { ...all, [dimension]: dim } } as CoreObj, 'readiness.step', `${DIMENSIONS.find((x) => x.key === dimension)!.label} · ${label}: ${str(prev.state) || 'new'} → ${state}${expectedDate ? ' · expected ' + expectedDate : ''}${note ? ' · ' + note : ''}`);
        return { ok: true, key };
    }

    return undefined;
}
