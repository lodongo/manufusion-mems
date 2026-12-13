import { getDoc, listDocs, str, type Doc, type Obj } from './core';
import type { OrgContext } from './guards';
import { orgUsers } from './org';
import { technicalClosureApprovalRequired } from './maintenanceGovernancePolicy';
import { terminalTask } from './maintenancePmTaskOutcome';
import { maintenancePath, type PathFacts } from '../src/shared/maintenancePath';

const object = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const rows = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)) : []);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const day = (v: string) => v.slice(0, 10);

/**
 * Facts of the maintenance path of a work order and its alignment with procurement, safety, the asset and people
 * (approved leave during its windows). Read only: every figure comes from the records that govern it.
 */
export async function workOrderPath(ctx: OrgContext, wo: Doc) {
    const root = `organizations/${ctx.orgId}`, d = wo.data, id = wo.id;
    const [request, vouchers, issues, reservations, windows, incidents, requirements, orders, leaves, users] = await Promise.all([
        str(d.wrCode) ? getDoc(`${root}/work_requests/${str(d.wrCode)}`) : Promise.resolve(null),
        listDocs(`${root}/stores_issue_vouchers`), listDocs(`${root}/goods_issues`), listDocs(`${root}/inventory_reservations`),
        Promise.all(texts(d.windowIds).slice(0, 20).map((w) => getDoc(`${root}/maintenance_windows/${w}`))),
        listDocs(`${root}/safety_incidents`), listDocs(`${root}/procurement_requirements`), listDocs(`${root}/procurement_orders`),
        listDocs(`${root}/hr_leave_requests`), orgUsers(ctx.orgId),
    ]);
    const tasks = rows(d.assessmentTasks), exec = object(d.taskExecution), plan = object(d.taskPlanning);
    const mine = vouchers.filter((v) => str(v.data.workOrderId) === id);
    const gis = issues.filter((g) => str(g.data.workOrderId) === id);
    const live = windows.filter((w): w is Doc => !!w);
    const personName = (uid: string) => { const u = users.find((x) => x.id === uid); return u ? `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email) : uid; };
    const ca = object(d.costApproval), review = object(d.assessmentReview), tc = object(d.technicalClosure), settlement = object(d.financialSettlement);
    const facts: PathFacts = {
        status: str(d.status),
        request: request ? { code: request.id, status: str(request.data.status), at: str(request.data.createdAt), by: str(request.data.requestedByName) || str(request.data.createdByName) } : null,
        created: { at: str(d.createdAt), by: str(d.createdByName) },
        assessment: { tasks: tasks.length, review: str(review.status), at: str(review.at) || str(review.decidedAt), by: str(review.name) || str(review.byName) },
        cost: {
            status: str(ca.status), current: Number(ca.version) === (Number(d.assessmentTasksVersion) || 0) || str(ca.status) === 'not_required',
            requestId: str(ca.requestId), at: str(ca.approvedAt) || str(ca.submittedAt), by: str(ca.approvedByName) || str(ca.submittedByName),
        },
        planning: {
            allocated: tasks.filter((t) => texts(object(object(plan[str(t.id)]).allocation).personnel).length > 0).length, tasks: tasks.length,
            riskReviewed: !!object(d.riskReview).at, readinessAt: str(object(d.readiness).at), readinessBy: str(object(d.readiness).name),
        },
        windows: live.map((w) => ({ id: w.id, status: str(w.data.status), start: str(w.data.start), end: str(w.data.end) })),
        spares: {
            lines: tasks.reduce((n, t) => n + rows(t.spares).length, 0),
            vouchersOpen: mine.filter((v) => ['open', 'partial'].includes(str(v.data.status))).length,
            vouchersIssued: mine.filter((v) => str(v.data.status) === 'issued').length,
            reservedLeft: reservations.filter((r) => str(r.data.workOrderId) === id && Number(r.data.qty) > 0).length,
            goodsIssues: gis.length, journals: gis.filter((g) => str(g.data.journalId)).length,
            notPosted: gis.filter((g) => !str(g.data.journalId) && Number(g.data.total) > 0).length,
        },
        execution: {
            tasks: tasks.length,
            started: tasks.filter((t) => { const e = object(exec[str(t.id)]); return !!e.startedAt || !!e.status; }).length,
            finished: tasks.filter((t) => terminalTask(d.source, object(exec[str(t.id)]).status) || ['awaiting_feedback'].includes(str(object(exec[str(t.id)]).status))).length,
            reconciled: tasks.filter((t) => object(exec[str(t.id)]).reconciled === true).length,
        },
        safety: { signedAt: str(object(d.safetySignoff).at), signedBy: str(object(d.safetySignoff).name), incidentsOpen: incidents.filter((i) => i.data.woCode === id && i.data.status !== 'cleared').length },
        technical: { required: technicalClosureApprovalRequired(d), pendingAt: str(object(d.technicalClosurePending).at), at: str(tc.at), by: str(tc.name) },
        settlement: {
            status: (['posted', 'not_posted', 'nothing'].includes(str(settlement.status)) ? str(settlement.status) : '') as PathFacts['settlement']['status'],
            at: str(settlement.at), journalId: str(object(settlement.labour).journalId), reason: str(object(settlement.labour).reason),
            amount: Number(object(settlement.labour).amount) || 0, currency: str(settlement.currency),
        },
    };
    // Alignment: procurement for this work order, safety controls, the asset and people availability.
    const reqs = requirements.filter((r) => str(object(r.data.maintenanceSource).woCode) === id || rows(r.data.lines).some((l) => str(object(l.maintenanceSource).woCode) === id));
    const reqIds = new Set(reqs.map((r) => r.id));
    const pos = orders.filter((o) => rows(o.data.lines).some((l) => reqIds.has(str(l.requirementId))));
    const people = [...new Set(Object.values(plan).flatMap((p) => texts(object(object(p).allocation).personnel)))];
    const spans = live.filter((w) => !['cancelled', 'superseded'].includes(str(w.data.status))).map((w) => ({ from: day(str(w.data.start)), to: day(str(w.data.end)) })).filter((x) => x.from && x.to);
    const onLeave = leaves.filter((l) => l.data.kind === 'application' && l.data.status === 'approved' && people.includes(str(l.data.employeeUid))
        && spans.some((s) => str(l.data.start) <= s.to && str(l.data.end) >= s.from))
        .map((l) => ({ uid: str(l.data.employeeUid), name: personName(str(l.data.employeeUid)), from: str(l.data.start), to: str(l.data.end) }));
    const permits = [...new Set(tasks.flatMap((t) => texts(t.permitCodes)))];
    return {
        ...maintenancePath(facts),
        alignment: {
            procurement: {
                requirements: reqs.length,
                open: reqs.filter((r) => !['cancelled', 'rejected', 'closed', 'fulfilled', 'converted'].includes(str(r.data.status))).length,
                orders: pos.map((o) => ({ id: o.id, status: str(o.data.status) })).slice(0, 20),
                awaitingDelivery: pos.filter((o) => ['open', 'sent', 'partial'].includes(str(o.data.status))).length,
            },
            safety: { riskReviewed: !!object(d.riskReview).at, permits, incidentsOpen: facts.safety.incidentsOpen, isolationTasks: tasks.filter((t) => rows(t.risk).length > 0).length },
            asset: { unitId: str(d.unitId), unitCode: str(d.unitCode), unitName: str(d.unitName), assetTag: str(d.assetTag), criticality: str(d.criticality) || str(d.unitCriticality) },
            people: { allocated: people.length, names: people.slice(0, 20).map(personName), onLeave, capacityAcknowledged: live.some((w) => !!str(w.data.capacityOverrideReason)) },
        },
    };
}
