import { fieldEq, getDoc, isObj, runQuery, str } from './core';
import { isTest } from './testRecords';

// ---------------------------------------------------------------------------
// Was this need approved already where it came from?
//
//   work order       the cost of the work order is approved for the scope as it stands, the quantity is not above the
//                    assessment, and everything bought for the work order stays within the approved purchases
//   replenishment    the quantity is what the stock rules of the material planned
//   planning         every quantity is what the chart of authority approved for the production plan
//
// When it was, and nothing changed, no manager decides a second time. Anything else goes the normal way. The stores still
// release stock, and Procurement, its quotations and the order approval are not touched by this.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export interface SourceApproval { ok: boolean; by: string; byName: string; at: string; ref: string; /** Why a manager decides. */ why: string; cost?: number }
const no = (why: string): SourceApproval => ({ ok: false, by: '', byName: '', at: '', ref: '', why });
const near = 0.01;

export async function sourceApproval(orgId: string, d: Obj): Promise<SourceApproval> {
    const lines = objs(d.lines), source = str(d.source);
    if (!lines.length) return no('');
    if (source === 'replenishment') {
        const planned = n(d.plannedQuantity);
        return planned > 0 && Math.abs(n(lines[0].quantity) - planned) < 1e-6 ? { ok: true, by: '', byName: '', at: '', ref: 'Stock rules of the material', why: '' } : no('The quantity differs from the plan, so the manager decides');
    }
    if (source === 'planning') {
        const a = o(d.planApproval), changed = lines.filter((l) => Math.abs(n(l.quantity) - n(o(l.planningSource).firmedQuantity)) > 1e-6);
        if (!str(a.by)) return no('The plan has no approval yet, so the manager decides');
        return changed.length ? no('A quantity differs from the approved plan, so the manager decides') : { ok: true, by: str(a.by), byName: str(a.byName), at: str(a.at), ref: `Production plan ${str(o(d.planningSource).setId)}`, why: '' };
    }
    if (source !== 'maintenance') return no('');
    const src = o(d.maintenanceSource), code = str(src.woCode), wo = /^WO[0-9_]+$/.test(code) ? await getDoc(`organizations/${orgId}/work_orders/${code}`) : null, ca = o(wo?.data.costApproval);
    if (!wo || str(ca.status) !== 'approved' || n(ca.version) !== n(wo.data.assessmentTasksVersion)) return no('The cost of the work order is not approved yet, so this waits for it or for the manager');
    const req = str(ca.requestId) ? await getDoc(`organizations/${orgId}/fin_requests/${str(ca.requestId)}`) : null, est = o(o(req?.data.payload).estimate), allowed = n(est.spares) + n(est.services) + n(est.allowance);
    const task = objs(wo.data.assessmentTasks).find((t) => str(t.id) === str(src.taskId)), spare = objs(task?.spares).find((s) => str(s.id) === str(src.resourceId)), service = objs(task?.services).find((s) => str(s.id) === str(src.resourceId));
    const costOf = (l: Obj, sp?: Obj, sv?: Obj): number | null => { if (typeof l.budget === 'number') return l.budget; const unit = n(sp?.unitCost) || n(sp?.estimateUnitPrice); return unit > 0 ? unit * n(l.quantity) : n(sv?.expectedCost) || null; };
    if (spare && n(lines[0].quantity) > n(spare.qty) + 1e-6) return no('The quantity is above the assessment, so the manager decides');
    const cost = costOf(lines[0], spare, service);
    if (cost === null) return no('The cost is not known yet, so the manager decides');
    // Everything of this work order together stays within what was approved for it.
    const all = await runQuery({ from: [{ collectionId: 'procurement_requirements' }], where: fieldEq('source', 'maintenance') }, `organizations/${orgId}`);
    const before = all.filter((x) => str(o(x.data.maintenanceSource).woCode) === code && str(x.data.approvalMode) === 'source' && !['cancelled', 'rejected'].includes(str(x.data.status)) && isTest(x.data) === isTest(d) && str(o(x.data.maintenanceSource).key) !== str(src.key)).reduce((s, x) => s + n(x.data.sourceCost), 0);
    if (before + cost > allowed + near) return no('This goes over the approved purchases of the work order, so the manager decides');
    return { ok: true, by: str(ca.approvedBy), byName: str(ca.approvedByName), at: str(ca.approvedAt), ref: `Work order ${code}`, why: '', cost };
}
