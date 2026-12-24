import { testMark } from './testRecords';
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { nextOrgCounter } from './positions';
import { can, requireProcurement } from './procurementSetup';
import { decider, leAllowed, routeApproval } from './accountsPayable';
import { cleanText, nameOfUser, steps as stepsOf } from './purchaseOrders';

// ---------------------------------------------------------------------------
// The controlled documents around a purchase, one record type each, with one way to number, approve, list and open them:
//
//   emergency_purchases/EMG_…        an emergency declared before buying, ratified under the chart of authority
//   purchase_budget_requests/PBR_…   budget asked for an order that is over or without budget
//   goods_inspections/QIN_…          goods in quarantine until a quality inspector accepts them
//   unit_conversions/UCN_…           a unit conversion a second person approved for one item
//   supplier_returns/RTV_…           goods going back to the supplier
//   supplier_credits/SCN_…           the supplier's credit note for returned goods
//   supplier_advances/ADV_…          a secured advance, set against later invoices
//   petty_cash_vouchers/PCV_…        small non-stock spending without an order; petty_cash_topups/PCT_… refills the fund
//
// A person sees a document when they made it, must act on it, or hold a right that reads that kind.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
export const o = (v: unknown): Obj => (isObj(v) ? v : {});
export const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
export const day = () => new Date().toISOString().slice(0, 10);
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const fmt = (n: number) => n.toLocaleString('en', { maximumFractionDigits: 2 });

export type KindKey = 'emergency' | 'budget' | 'inspection' | 'unit' | 'return' | 'credit' | 'advance' | 'voucher' | 'topup';
interface Kind { col: string; prefix: string; name: string; approve: string; view: string[]; status: Record<string, string>; good: string[]; bad: string[] }
export const KINDS: Record<KindKey, Kind> = {
    emergency: { col: 'emergency_purchases', prefix: 'EMG', name: 'Emergency purchase', approve: 'PRC.emergency.ratify', view: ['PRC.emergency.ratify', 'PRC.po.view', 'FIN.ap.view'], status: { pending_approval: 'Waiting for ratification', ratified: 'Ratified', rejected: 'Not ratified' }, good: ['ratified'], bad: ['rejected'] },
    budget: { col: 'purchase_budget_requests', prefix: 'PBR', name: 'Budget request', approve: 'PRC.budget.approve', view: ['PRC.budget.approve', 'PRC.po.manage'], status: { pending_approval: 'In approval', approved: 'Budget approved', rejected: 'Rejected', withdrawn: 'Withdrawn' }, good: ['approved'], bad: ['rejected'] },
    inspection: { col: 'goods_inspections', prefix: 'QIN', name: 'Goods inspection', approve: '', view: ['PRC.inspect', 'PRC.po.view', 'PRC.return.request'], status: { waiting: 'Waiting for inspection', done: 'Inspected' }, good: ['done'], bad: [] },
    unit: { col: 'unit_conversions', prefix: 'UCN', name: 'Unit conversion', approve: '', view: ['PRC.unit.approve', 'PRC.po.receive', 'INV.receive'], status: { waiting: 'Waiting for a second person', approved: 'Approved', rejected: 'Rejected' }, good: ['approved'], bad: ['rejected'] },
    return: { col: 'supplier_returns', prefix: 'RTV', name: 'Return to supplier', approve: 'PRC.return.approve', view: ['PRC.return.request', 'PRC.return.approve', 'PRC.po.view', 'FIN.ap.view'], status: { pending_approval: 'In approval', returned: 'Returned', rejected: 'Rejected', withdrawn: 'Withdrawn' }, good: ['returned'], bad: ['rejected'] },
    credit: { col: 'supplier_credits', prefix: 'SCN', name: 'Supplier credit note', approve: 'FIN.ap.approve', view: ['FIN.ap.view'], status: { pending_approval: 'In approval', posted: 'Posted', rejected: 'Rejected' }, good: ['posted'], bad: ['rejected'] },
    advance: { col: 'supplier_advances', prefix: 'ADV', name: 'Supplier advance', approve: 'FIN.advance.approve', view: ['FIN.ap.view', 'FIN.advance.approve', 'PRC.advance.request'], status: { pending_approval: 'In approval', approved: 'Approved, to be paid', paid: 'Paid', rejected: 'Rejected', withdrawn: 'Withdrawn' }, good: ['paid', 'approved'], bad: ['rejected'] },
    voucher: { col: 'petty_cash_vouchers', prefix: 'PCV', name: 'Petty cash request', approve: 'PRC.petty.approve', view: ['PRC.petty.custody', 'PRC.petty.check', 'PRC.petty.setup'], status: { pending_approval: 'In approval', approved: 'Approved, collect the cash', paid_out: 'Cash given, receipts due', receipts: 'Receipts to check', closed: 'Closed', rejected: 'Rejected', withdrawn: 'Withdrawn' }, good: ['closed'], bad: ['rejected'] },
    topup: { col: 'petty_cash_topups', prefix: 'PCT', name: 'Petty cash top-up', approve: 'PRC.petty.approve', view: ['PRC.petty.custody', 'PRC.petty.setup', 'PRC.petty.approve'], status: { pending_approval: 'In approval', posted: 'Topped up', rejected: 'Rejected' }, good: ['posted'], bad: ['rejected'] },
};
export const kindPath = (orgId: string, k: KindKey, id = '') => `organizations/${orgId}/${KINDS[k].col}${id ? `/${id}` : ''}`;
export const validId = (k: KindKey, id: string) => new RegExp(`^${KINDS[k].prefix}_\\d{8}$`).test(id);

export async function nextNo(orgId: string, k: KindKey): Promise<string> {
    const n = await nextOrgCounter(orgId, `${KINDS[k].prefix.toLowerCase()}DocSeq`);
    if (n > 99_999_999) throw new HttpError(500, 'The number range is exhausted.');
    return `${KINDS[k].prefix}_${String(n).padStart(8, '0')}`;
}
export async function loadKind(ctx: Pick<OrgContext, 'orgId'>, k: KindKey, id: string): Promise<Doc> {
    const doc = validId(k, id) ? await getDoc(kindPath(ctx.orgId, k, id)) : null;
    if (!doc) throw new HttpError(404, `${KINDS[k].name} not found.`);
    return doc;
}
/** Approval under the chart of authority of the legal entity, ready to store on a document. */
export async function startApproval(ctx: OrgContext, amountBase: number, leId: string): Promise<Obj> {
    const route = await routeApproval(ctx, amountBase, leId);
    if (route.problems.length && ctx.testMode !== true) throw new HttpError(409, route.problems.join(' '));
    return { amount: amountBase, steps: route.steps, authorityVersion: route.authorityVersion, problems: route.problems, startedAt: nowIso() };
}
export const born = (ctx: OrgContext, note: string): Obj => {
    const at = nowIso();
    return { createdBy: ctx.uid, createdByName: nameOfUser(ctx.me), createdAt: at, updatedAt: at, history: [{ at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'created', note: note.slice(0, 300) }] };
};
export const step = (ctx: OrgContext, d: Obj, action: string, note = ''): Obj => {
    const at = nowIso();
    return { updatedAt: at, history: [...objs(d.history), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 300) }] };
};
export async function saveNew(ctx: OrgContext, k: KindKey, d: Obj, note: string): Promise<string> {
    const id = await nextNo(ctx.orgId, k);
    // Returns, credit notes and advances belong to an order and share its nature.
    const parent = str(d.poId) ? await getDoc(`organizations/${ctx.orgId}/procurement_orders/${str(d.poId)}`) : null;
    if (!(await writeDoc(kindPath(ctx.orgId, k, id), { id, ...d, ...testMark(ctx, true, parent?.data), ...born(ctx, note) }, { exists: false }))) throw new HttpError(409, 'That number is already in use. Try again.');
    await record(ctx, `org.procurement.${k}.create`, id, note.slice(0, 400));
    return id;
}
export const reasonText = (v: unknown, min: number, what: string) => {
    const t = cleanText(v).slice(0, 600);
    if (t.length < min) throw new HttpError(400, `${what} (at least ${min} characters).`);
    return t;
};

/** What a person may do next on a document, worked out from the same rules the action itself enforces. */
function actionsFor(ctx: OrgContext, k: KindKey, d: Obj): { list: string[]; why: string } {
    const s = str(d.status), out: string[] = [];
    let why = '';
    const mine = str(d.createdBy) === ctx.uid;
    const test = ctx.testMode === true;
    if (KINDS[k].approve && s === 'pending_approval') {
        const who = decider(ctx, d, KINDS[k].approve);
        if (who.ok) out.push('decide');
        why = who.why;
        if (mine && ['budget', 'return', 'advance', 'voucher'].includes(k)) out.push('withdraw');
    }
    if (k === 'emergency' && s === 'rejected' && (mine || test)) out.push('resubmit');
    if (k === 'inspection' && s === 'waiting' && can(ctx, 'PRC.inspect') && (test || !strings(d.conflictUids).includes(ctx.uid))) out.push('inspect');
    if (k === 'inspection' && s === 'done' && objs(d.lines).some((l) => Number(l.rejected) > 0) && can(ctx, 'PRC.return.request')) out.push('return');
    if (k === 'unit' && s === 'waiting' && can(ctx, 'PRC.unit.approve') && (test || !mine)) out.push('approveUnit');
    if (k === 'return' && s === 'returned' && str(d.invoiceId) && !str(d.creditId) && can(ctx, 'FIN.ap.capture')) out.push('credit');
    if (k === 'advance' && s === 'approved' && can(ctx, 'FIN.ap.pay') && (test || !(mine || stepsOf(d).some((x) => x.by === ctx.uid)))) out.push('payAdvance');
    if ((k === 'credit' && s === 'posted' || k === 'advance' && s === 'paid') && Number(d.balance) > 0 && can(ctx, 'FIN.ap.pay')) out.push('apply');
    if (k === 'voucher') {
        if (s === 'approved' && (test || str(d.custodianUid) === ctx.uid) && can(ctx, 'PRC.petty.custody')) out.push('payCash');
        if (s === 'paid_out' && (mine || test)) out.push('settle');
        if (s === 'receipts' && can(ctx, 'PRC.petty.check') && (test || (!mine && str(d.custodianUid) !== ctx.uid))) out.push('checkReceipts');
    }
    return { list: out, why };
}
const strings = (v: unknown) => (Array.isArray(v) ? v.map(str) : []);

export { visible as controlVisible };
async function visible(ctx: OrgContext, k: KindKey, d: Obj, acts = actionsFor(ctx, k, d)): Promise<boolean> {
    if (ctx.role === 'org_super_admin' || str(d.createdBy) === ctx.uid || str(d.custodianUid) === ctx.uid || acts.list.length) return true;
    for (const p of KINDS[k].view) if (can(ctx, p) && (!p.startsWith('FIN.') || (await leAllowed(ctx, p, str(d.legalEntityId))))) return true;
    return false;
}
export function summary(ctx: OrgContext, k: KindKey, id: string, d: Obj) {
    const s = str(d.status), kind = KINDS[k], acts = actionsFor(ctx, k, d);
    const turn = stepsOf(d).find((x) => x.status === 'pending');
    return {
        id, kind: k, title: str(d.title), party: str(d.vendorName) || str(d.fundName), amount: Number(d.amount) || 0, currency: str(d.currency), status: s, statusLabel: kind.status[s] ?? s,
        tone: kind.good.includes(s) ? 'success' : kind.bad.includes(s) ? 'danger' : ['withdrawn'].includes(s) ? 'neutral' : 'warning',
        poId: str(d.poId), createdByName: str(d.createdByName), createdAt: str(d.createdAt), waitingFor: s === 'pending_approval' && turn ? `${turn.level} ${turn.positionTitle}` : '', actions: acts.list, why: acts.why,
    };
}

export const purchaseDocRoutes = {
    'POST /api/org/procurement/control/list': [
        orgRoute('org.procurement.control.list', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const kinds = (Array.isArray(ctx.body.kinds) ? ctx.body.kinds : [ctx.body.kind]).map(str).filter((k): k is KindKey => k in KINDS).slice(0, 9);
            if (!kinds.length) throw new HttpError(400, 'Choose what to list.');
            const rows: Array<ReturnType<typeof summary>> = [];
            for (const k of kinds) for (const doc of await listDocs(kindPath(ctx.orgId, k))) if (await visible(ctx, k, doc.data)) rows.push(summary(ctx, k, doc.id, doc.data));
            const may = (p: string) => can(ctx, p);
            return {
                rows: rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5000),
                can: { declare: may('PRC.emergency.declare'), unit: may('PRC.po.receive') || may('INV.receive'), return: may('PRC.return.request'), advance: may('PRC.advance.request'), petty: may('PRC.petty.request'), topup: may('PRC.petty.custody'), funds: may('PRC.petty.setup') },
            };
        }),
    ],
    'POST /api/org/procurement/control/get': [
        orgRoute('org.procurement.control.get', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const k = str(ctx.body.kind) as KindKey;
            if (!(k in KINDS)) throw new HttpError(404, 'Record not found.');
            const doc = await loadKind(ctx, k, str(ctx.body.id));
            if (!(await visible(ctx, k, doc.data))) throw new HttpError(404, `${KINDS[k].name} not found.`);
            const d = doc.data;
            await record(ctx, `org.procurement.${k}.view`, doc.id, '');
            return {
                ...summary(ctx, k, doc.id, d), name: KINDS[k].name,
                facts: objs(d.facts).map((f) => ({ label: str(f.label), value: str(f.value) })), reason: str(d.reason), lines: objs(d.lines), files: objs(d.files).map((f) => ({ id: str(f.id), name: str(f.name), kind: str(f.kind) })),
                steps: stepsOf(d), approvalAmount: Number(o(d.approval).amount) || 0, orgCurrency: str(ctx.org.data.currencyCode), history: objs(d.history), rejectReason: str(d.rejectReason), journals: strings(d.journals),
                balance: Number(d.balance) || 0, applied: objs(d.applied), deliveryId: str(d.deliveryId), invoiceId: str(d.invoiceId), creditId: str(d.creditId), ratifyBy: str(d.ratifyBy), expected: o(d.expected), paidOut: Number(d.paidOut) || 0, spent: Number(d.spent) || 0,
            };
        }),
    ],
    'POST /api/org/procurement/control/file': [
        orgRoute('org.procurement.control.file', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const k = str(ctx.body.kind) as KindKey;
            if (!(k in KINDS)) throw new HttpError(404, 'File not found.');
            const doc = await loadKind(ctx, k, str(ctx.body.id));
            const meta = objs(doc.data.files).find((f) => str(f.id) === str(ctx.body.fileId));
            if (!meta || !(await visible(ctx, k, doc.data))) throw new HttpError(404, 'File not found.');
            const f = await getDoc(`organizations/${ctx.orgId}/procurement_files/${str(meta.id)}`);
            if (!f) throw new HttpError(404, 'File not found.');
            await record(ctx, `org.procurement.${k}.file`, doc.id, str(meta.name).slice(0, 200));
            return { name: str(f.data.name), type: str(f.data.type), data: str(f.data.data) };
        }),
    ],
    // The person who asked takes the request back while nobody has decided the last level.
    'POST /api/org/procurement/control/withdraw': [
        orgRoute('org.procurement.control.withdraw', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const k = str(ctx.body.kind) as KindKey;
            if (!['budget', 'return', 'advance', 'voucher'].includes(k)) throw new HttpError(409, 'This cannot be withdrawn.');
            const reason = reasonText(ctx.body.reason, 10, 'Give the reason');
            const { withLock } = await import('./finCore');
            const id = str(ctx.body.id);
            return withLock(ctx.orgId, kindPath(ctx.orgId, k, id).replace(/\//g, '_'), async () => {
                const doc = await loadKind(ctx, k, id);
                if (str(doc.data.createdBy) !== ctx.uid || str(doc.data.status) !== 'pending_approval') throw new HttpError(409, 'Only your own request in approval can be withdrawn.');
                await writeDoc(kindPath(ctx.orgId, k, id), { ...doc.data, status: 'withdrawn', ...step(ctx, doc.data, 'withdrawn', reason) });
                await record(ctx, `org.procurement.${k}.withdraw`, id, reason);
                return { ok: true, id, status: 'withdrawn' };
            });
        }),
    ],
};
