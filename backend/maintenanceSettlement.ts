import { getDoc, listDocs, nowIso, str, updateFields, type Doc, type Obj } from './core';
import type { OrgContext } from './guards';
import { entityOf, financeState, leOf, mappingOf, post, roleAccount, round2, unitsOf } from './finCore';
import { record } from './org';
import { labourSettlementLines } from '../src/shared/maintenanceSettlementCore';

const object = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const rows = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)) : []);

/**
 * Financial settlement of a closed work order. Materials are journalled when stores issue them (GI_WO) and services
 * when the cost center owner accepts them (SVC_ACCEPT); at closure the internal labour is journalled to the work
 * order cost center: actual hours × the approved costing rate, debit maintenance labour, credit labour applied
 * (MNT_LABOUR). Idempotent per work order. Closure never waits for finance: when the labour cannot be posted the reason
 * is recorded on the work order for Finance to act on.
 */
export async function settleWorkOrder(ctx: OrgContext, woId: string): Promise<Obj> {
    const path = `organizations/${ctx.orgId}/work_orders/${woId}`;
    const wo = await getDoc(path);
    if (!wo || str(wo.data.status) !== 'closed') return { status: 'skipped' };
    const done = object(wo.data.financialSettlement);
    if (done.status === 'posted' || done.status === 'nothing') return done;
    const result = await labourJournal(ctx, wo);
    const [issues, journals] = await Promise.all([listDocs(`organizations/${ctx.orgId}/goods_issues`), listDocs(`organizations/${ctx.orgId}/fin_journal`).catch(() => [] as Doc[])]);
    const gis = issues.filter((g) => str(g.data.workOrderId) === wo.id);
    const services = journals.filter((j) => j.data.type === 'SVC_ACCEPT' && rows(object(j.data.trace).maintenanceServiceLines).some((l) => l.workOrderId === wo.id));
    const settlement: Obj = {
        at: nowIso(), by: ctx.uid, status: result.status, currency: result.currency,
        labour: { amount: result.amount, hours: result.hours, journalId: result.journalId, reason: result.reason, lines: result.lines, missingRate: result.missingRate },
        materials: { goodsIssues: gis.length, journals: gis.map((g) => str(g.data.journalId)).filter(Boolean), amount: round2(gis.reduce((n, g) => n + (Number(g.data.total) || 0), 0)), notPosted: gis.filter((g) => !str(g.data.journalId) && Number(g.data.total) > 0).map((g) => g.id) },
        services: { journals: services.map((j) => j.id) },
    };
    await updateFields(path, { financialSettlement: settlement });
    await record(ctx, 'org.mnt.wo.settlement', wo.id, `${result.status === 'posted' ? `Labour ${result.currency} ${result.amount} posted, journal ${result.journalId}` : result.status === 'nothing' ? 'No internal labour to settle' : 'Labour not posted: ' + result.reason} · materials ${settlement.materials ? (settlement.materials as Obj).amount : 0} in ${gis.length} goods issue(s)`.slice(0, 400));
    return settlement;
}

async function labourJournal(ctx: OrgContext, wo: Doc) {
    const d = wo.data, ccId = str(d.costCenterId);
    const { lines, hours, amount, missingRate } = labourSettlementLines(rows(d.assessmentTasks), object(d.taskExecution), str(d.source));
    const base = { lines, hours, amount, missingRate, journalId: '', currency: '' };
    if (!(amount > 0)) return { ...base, status: 'nothing', reason: missingRate.length ? `No approved costing rate for ${missingRate.length} task(s) with hours` : '' };
    try {
        const units = await unitsOf(ctx.orgId), cc = units.get(ccId), le = leOf(units, ccId);
        if (!cc || cc.level !== 'cost_center' || !le) return { ...base, status: 'not_posted', reason: 'The work order cost center is not under a legal entity.' };
        if (await financeState(ctx.orgId, le.id) !== 'live') return { ...base, status: 'not_posted', reason: `Finance is not live for ${le.code}.` };
        const entity = await entityOf(ctx.orgId, le.id), currency = entity.functionalCurrency || '';
        const req = str(object(d.costApproval).requestId) ? await getDoc(`organizations/${ctx.orgId}/fin_requests/${str(object(d.costApproval).requestId)}`) : null;
        const rateCurrency = str(object(req?.data.payload).currency) || currency;
        if (rateCurrency !== currency) return { ...base, currency, status: 'not_posted', reason: `The approved labour rates are in ${rateCurrency}, not ${currency}.` };
        const map = await mappingOf(ctx.orgId, le.id);
        const debit = roleAccount(map, 'MAINT_LABOUR', '', { event: 'MNT_LABOUR', costCenterId: ccId }), credit = roleAccount(map, 'MAINT_LABOUR_APPLIED', '', { event: 'MNT_LABOUR', costCenterId: ccId });
        const narrative = `Labour settlement ${wo.id}: ${round2(hours)} h`;
        const p = await post(ctx, {
            leId: le.id, type: 'MNT_LABOUR', docCurrency: currency, fxRate: 1,
            lines: [{ side: 'D', glCode: debit, ccId, amount, description: narrative }, { side: 'C', glCode: credit, ccId, amount, description: narrative }],
            narrative, source: { kind: 'work_order_settlement', id: wo.id, ref: wo.id, route: 'POST /api/org/mnt/operations' },
            trace: { workOrderId: wo.id, maintenanceCostCategory: 'labour', expenseGlCode: debit, hours: round2(hours), lines: lines as unknown as Obj[] },
            sourceKey: `MNT_LABOUR_${wo.id}`,
        });
        return { ...base, currency, status: 'posted', journalId: p.id, reason: '' };
    } catch (e) {
        return { ...base, status: 'not_posted', reason: (e instanceof Error ? e.message : 'The labour journal could not be posted.').slice(0, 300) };
    }
}
