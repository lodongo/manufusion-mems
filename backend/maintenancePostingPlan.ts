import { HttpError, getDoc, nowIso, str, type Doc, type Obj } from './core';
import type { OrgContext } from './guards';
import { ccFinOf, leOf, unitsOf } from './finCore';
import { goodsIssuePostingPreview } from './finOps';
import { isDefaultSplit, normalizeSplit, splitProblems, type SplitShare } from '../src/shared/costSplit';

const object = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const rows = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)) : []);

/** Cost centers a work order posting may be split to: active, open for posting, in the work order's legal entity. */
export async function splitCostCenters(orgId: string, woCcId: string) {
    const units = await unitsOf(orgId), le = leOf(units, woCcId);
    if (!le) return [];
    const out: Array<{ id: string; code: string; name: string }> = [];
    for (const u of units.values()) {
        if (u.level !== 'cost_center' || u.status === 'inactive' || leOf(units, u.id)?.id !== le.id) continue;
        if ((await ccFinOf(orgId, u.id)).status !== 'open') continue;
        out.push({ id: u.id, code: u.code, name: u.name });
    }
    return out.sort((a, b) => a.code.localeCompare(b.code)).slice(0, 300);
}

/** Validated split for a work order posting (throws on a bad split). Missing = 100% to the work order cost center. */
export async function checkedSplit(orgId: string, woCcId: string, raw: unknown): Promise<SplitShare[]> {
    const allowed = new Set((await splitCostCenters(orgId, woCcId)).map((c) => c.id));
    const problems = splitProblems(raw, (id) => allowed.has(id));
    if (problems.length) throw new HttpError(400, problems.join(' '));
    return normalizeSplit(raw, woCcId);
}

/**
 * Default posting of a work order's planned spares and services: the work order cost center (optionally split by
 * percentage) and, for spares, the expense GL account the goods issue will use. Services take their GL account from
 * the purchase requirement the planner raises (verified there).
 */
export async function postingPlanView(ctx: OrgContext, wo: Doc) {
    const tasks = rows(wo.data.assessmentTasks);
    const spares = tasks.flatMap((t) => rows(t.spares).filter((s) => str(s.materialId) && str(s.warehouseId)).map((s, i) => ({
        key: `${str(t.id)}:${str(s.id) || i}`, taskId: str(t.id), taskTitle: str(t.title), warehouseId: str(s.warehouseId), materialId: str(s.materialId),
        qty: Number(s.qty) || 0, description: str(s.description),
    })));
    const preview = spares.length ? await goodsIssuePostingPreview(ctx, wo, spares.map((s) => ({ key: s.key, warehouseId: s.warehouseId, materialId: s.materialId, taskId: s.taskId, qty: s.qty }))) : null;
    const ccId = str(wo.data.costCenterId), units = await unitsOf(ctx.orgId), cc = units.get(ccId);
    const plan = object(wo.data.postingPlan);
    return {
        costCenter: { id: ccId, code: cc?.code ?? '', name: cc?.name ?? '' },
        costCenters: await splitCostCenters(ctx.orgId, ccId),
        finance: preview?.finance ?? 'not_live', currency: preview?.currency ?? '', problems: preview?.problems ?? [],
        spares: spares.map((s) => { const p = preview?.lines.find((l) => l.key === s.key); return { ...s, glCode: p?.expenseGlCode ?? '', glName: p?.expenseGlName ?? '', value: p?.value ?? 0 }; }),
        services: tasks.flatMap((t) => rows(t.services).map((v) => ({ key: `${str(t.id)}:${str(v.id)}`, taskId: str(t.id), taskTitle: str(t.title), description: str(v.description) }))),
        plan: plan.verifiedAt ? plan : null,
        current: !!plan.verifiedAt && Number(plan.version) === (Number(wo.data.assessmentTasksVersion) || 0),
    };
}

/** The planner verifies the posting: the split (or 100% default) and every spare GL account, as recomputed now. */
export async function verifiedPostingPlan(ctx: OrgContext, wo: Doc, body: Obj, who: string): Promise<Obj> {
    if (body.verified !== true) throw new HttpError(400, 'Confirm that you verified the cost center split and the GL accounts.');
    const view = await postingPlanView(ctx, wo);
    if (view.finance === 'live' && view.problems.length) throw new HttpError(409, view.problems.slice(0, 3).join(' '));
    const split = await checkedSplit(ctx.orgId, view.costCenter.id, body.split);
    const confirmed = rows(body.spares);
    for (const s of view.spares) {
        const c = confirmed.find((x) => str(x.key) === s.key);
        if (!c || str(c.glCode) !== s.glCode) throw new HttpError(409, `The GL account of ${s.description || s.materialId} is now ${s.glCode || 'not mapped'}. Review the posting again.`);
    }
    const names = new Map(view.costCenters.map((c) => [c.id, c]));
    return {
        version: Number(wo.data.assessmentTasksVersion) || 0,
        split: split.map((x) => ({ ...x, code: names.get(x.ccId)?.code ?? '', name: names.get(x.ccId)?.name ?? '' })),
        defaultSplit: isDefaultSplit(split, view.costCenter.id),
        spares: view.spares.map((s) => ({ key: s.key, materialId: s.materialId, glCode: s.glCode })),
        services: view.services.length, finance: view.finance,
        verifiedAt: nowIso(), verifiedBy: ctx.uid, verifiedByName: who,
    };
}

/** The verified split of a work order (for stores issue and service acceptance), when current; otherwise null. */
export async function workOrderSplit(orgId: string, woId: string): Promise<SplitShare[] | null> {
    const wo = woId ? await getDoc(`organizations/${orgId}/work_orders/${woId}`) : null;
    const plan = object(wo?.data.postingPlan);
    if (!wo || !plan.verifiedAt || plan.defaultSplit === true) return null;
    const split = rows(plan.split).map((x) => ({ ccId: str(x.ccId), pct: Number(x.pct) }));
    return splitProblems(split).length ? null : split;
}
