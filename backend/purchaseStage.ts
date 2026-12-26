import { str, type Doc } from './core';
import { o, objs } from './purchaseDocs';

// ---------------------------------------------------------------------------
// Where a purchase stands, worked out from the records of each step. Nothing here is stored, so it cannot fall behind:
// a requirement is converted while an order holds its items, and goes back when that order is cancelled.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
export const STAGES = ['Requirement', 'Quotation', 'Requisition', 'Order', 'Delivery', 'Invoice', 'Payment'] as const;
export interface Stage { at: number; label: string; who: string; since: string; done: boolean; stopped: boolean; link: string }
const pending = (d: Obj) => objs(o(d.approval).steps).find((s) => str(s.status) === 'pending');
export const latest = (docs: Doc[]) => docs.slice().sort((a, b) => str(b.data.updatedAt || b.data.createdAt).localeCompare(str(a.data.updatedAt || a.data.createdAt)))[0];
export const LIVE_PO = ['open', 'sent', 'partial', 'full'];

/** Where one order stands after approval: delivery, inspection, invoice, payment. */
export function orderStage(p: Doc, invoices: Doc[]): Stage {
    const d = p.data, s = str(d.status), link = `procurement_orders/${p.id}`;
    const base = { since: str(d.updatedAt), done: false, stopped: false, link };
    if (['draft', 'validated', 'rejected', 'returned'].includes(s)) return { ...base, at: 3, label: s === 'rejected' ? 'Order rejected' : s === 'returned' ? 'Order returned to the buyer' : 'Order being prepared', who: str(d.ownerName) || 'Buyer' };
    if (s === 'pending_approval') { const t = pending(d); return { ...base, at: 3, label: 'Order in approval', who: t ? `${str(t.level)} ${str(t.positionTitle)}` : 'Approver', since: str(o(d.approval).startedAt) || base.since }; }
    if (['cancelled', 'superseded'].includes(s)) return { ...base, at: 3, label: 'Order cancelled', who: '', stopped: true };
    const waiting = objs(d.deliveries).find((x) => str(o(x.inspection).status) === 'waiting');
    if (waiting) return { ...base, at: 4, label: 'Goods waiting for inspection', who: 'Quality inspector', since: str(waiting.at), link: `goods_checks/${str(o(waiting.inspection).id)}` };
    const service = objs(d.receipts).find((r) => str(r.status) === 'submitted');
    if (service) return { ...base, at: 4, label: 'Service waiting for acceptance', who: 'Cost center owner', since: str(service.renderedAt) };
    const mine = invoices.filter((i) => str(i.data.poId) === p.id || str(i.data.poBase) === (str(d.baseNumber) || p.id.replace(/-V\d+$/, '')));
    const held = mine.find((i) => str(i.data.status) === 'on_hold'), inApproval = mine.find((i) => str(i.data.status) === 'pending_approval');
    if (held) return { ...base, at: 5, label: 'Invoice on hold', who: 'Accounts payable', since: str(held.data.updatedAt), link: `fin_ap/invoices/${held.id}` };
    if (inApproval) { const t = pending(inApproval.data); return { ...base, at: 5, label: 'Invoice in approval', who: t ? `${str(t.level)} ${str(t.positionTitle)}` : 'Approver', since: str(inApproval.data.createdAt), link: `fin_ap/invoices/${inApproval.id}` }; }
    const toPay = mine.find((i) => ['posted', 'part_paid'].includes(str(i.data.status)));
    if (toPay) return { ...base, at: 6, label: Number(toPay.data.reserved) > 0 ? 'Payment in approval' : 'Invoice to be paid', who: 'Accounts payable', since: str(toPay.data.postedAt) || str(toPay.data.updatedAt), link: `fin_ap/invoices/${toPay.id}` };
    if (s === 'full') {
        const uninvoiced = objs(d.deliveries).some((x) => str(x.status) !== 'reversed' && !str(x.invoiceId));
        return uninvoiced || !mine.length ? { ...base, at: 5, label: "Waiting for the supplier's invoice", who: 'Accounts payable', since: str(d.deliveredAt) || base.since } : { ...base, at: 6, label: 'Complete', who: '', done: true };
    }
    const run = o(d.servicePlan);
    if (str(run.termsId) && ['sent', 'partial'].includes(s)) return { ...base, at: 4, label: str(run.kind) === 'framework' ? `Framework order running until ${str(run.end)}` : 'Work in progress', who: str(d.vendorName) };
    if (s === 'partial') return { ...base, at: 4, label: 'Partly delivered', who: str(d.vendorName) };
    return { ...base, at: 4, label: s === 'open' ? 'Approved, to be sent to the supplier' : 'Waiting for delivery', who: s === 'open' ? str(d.ownerName) || 'Buyer' : str(d.vendorName), since: str(d.sentAt) || str(d.approvedAt) || base.since };
}
export function stageOf(req: Doc | null, cases: Doc[], rqs: Doc[], orders: Doc[], invoices: Doc[]): Stage {
    const live = orders.filter((p) => !['cancelled', 'superseded'].includes(str(p.data.status)));
    if (live.length) {
        // Several orders: the one furthest behind decides what still has to happen.
        const all = live.map((p) => orderStage(p, invoices));
        return all.filter((x) => !x.done).sort((a, b) => a.at - b.at)[0] ?? all[0];
    }
    const rq = latest(rqs.filter((r) => str(r.data.status) !== 'cancelled'));
    if (rq) {
        const s = str(rq.data.status), base = { at: 2, since: str(rq.data.updatedAt), done: false, stopped: false, link: `procurement_requisitions/${rq.id}` };
        return s === 'confirmed' ? { ...base, label: 'Confirmed, to become an order', who: 'Buyer' } : s === 'draft' ? { ...base, label: 'Requester confirms price and supplier', who: str(rq.data.requesterName) || 'Requester' } : { ...base, label: `Requisition ${s.replace(/_/g, ' ')}`, who: str(rq.data.createdByName) || 'Buyer' };
    }
    const c = latest(cases.filter((x) => str(x.data.status) !== 'cancelled'));
    if (c) {
        const s = str(c.data.status), base = { at: 1, since: str(c.data.updatedAt), done: false, stopped: false, link: `procurement_quotations/${c.id}` }, review = o(c.data.review), closing = Date.parse(str(review.closingAt));
        if (s === 'recommended') return str(o(o(c.data.recommendation).waiver).status) === 'pending' ? { ...base, label: 'Exception for less competition in approval', who: str(objs(o(o(c.data.recommendation).waiver).steps).find((x) => str(x.status) === 'pending')?.positionTitle) || 'Approver' } : { ...base, label: 'Quotation chosen', who: 'Buyer' };
        if (s === 'sourcing' && review.sealed === true && !str(o(c.data.opening).openedAt)) return Date.now() > closing ? { ...base, label: 'Sealed prices to be opened', who: 'Bid opening officers' } : { ...base, label: 'Suppliers are quoting, prices sealed', who: 'Suppliers' };
        if (s === 'sourcing') return { ...base, label: Number.isFinite(closing) && Date.now() < closing ? 'Suppliers are quoting' : 'Quotations being compared', who: Number.isFinite(closing) && Date.now() < closing ? 'Suppliers' : 'Buyer' };
        return { ...base, label: 'Quotation being prepared', who: 'Buyer' };
    }
    const d = req?.data ?? {}, s = str(d.status), base = { at: 0, since: str(d.updatedAt) || str(d.submittedAt), done: false, stopped: false, link: `purchase_requirements/${req?.id ?? ''}` };
    if (s === 'draft') return { ...base, label: 'Draft', who: str(d.requesterName) };
    if (s === 'pending_approval') return { ...base, label: 'Requirement in approval', who: str(d.approverTitle) || 'Immediate manager' };
    if (s === 'returned_user') return { ...base, label: 'Returned for changes', who: str(d.requesterName) };
    if (['rejected', 'cancelled'].includes(s)) return { ...base, label: s === 'rejected' ? 'Rejected' : 'Cancelled', who: '', stopped: true };
    return { ...base, label: s === 'acknowledged' ? 'Procurement starts the quotation' : 'Procurement takes it over', who: 'Procurement' };
}

export interface Chain { cases: Doc[]; rqs: Doc[]; orders: Doc[]; invoices: Doc[] }
const baseOf = (id: string) => id.replace(/-V\d+$/, ''), verOf = (id: string) => Number(/-V(\d+)$/.exec(id)?.[1]) || 1;
/** The records that came from one requirement: only the newest version of an order counts. */
export function chainOf(id: string, all: Chain): Chain {
    const newest = new Map<string, Doc>();
    for (const p of all.orders) { const b = baseOf(p.id), was = newest.get(b); if (!was || verOf(p.id) > verOf(was.id)) newest.set(b, p); }
    const orders = Array.from(newest.values()).filter((p) => objs(p.data.lines).some((l) => str(l.requirementId) === id)), bases = new Set(orders.map((p) => baseOf(p.id)));
    return { cases: all.cases.filter((c) => str(c.data.requirementId) === id), rqs: all.rqs.filter((r) => str(r.data.requirementId) === id), orders, invoices: all.invoices.filter((i) => bases.has(str(i.data.poBase) || baseOf(str(i.data.poId)))) };
}
const DEAD_ORDER = ['cancelled', 'superseded', 'rejected'];
/** The record that already took this requirement further. While it lives, the requirement cannot be sent back. */
export function takenBy(chain: Chain): string {
    const live = [...chain.orders.filter((p) => !DEAD_ORDER.includes(str(p.data.status))), ...chain.rqs.filter((r) => str(r.data.status) !== 'cancelled'), ...chain.cases.filter((c) => str(c.data.status) !== 'cancelled')];
    return live[0]?.id ?? '';
}
export interface OrderNow { id: string; state: string; who: string; done: boolean; link: string; at: string; byName: string }
/** The status people see: the stored one, until every item is on an order. Then it is converted and the order speaks. */
export function requirementNow(id: string, d: Obj, chain: Chain): { status: string; done: boolean; state: string; who: string; link: string; orders: OrderNow[] } {
    const stored = str(d.status), live = chain.orders.filter((p) => !DEAD_ORDER.includes(str(p.data.status)));
    const orders = live.map((p) => { const s = orderStage(p, chain.invoices); return { id: p.id, state: s.label, who: s.who, done: s.done, link: s.link, at: str(p.data.originAt) || str(p.data.createdAt), byName: str(p.data.createdByName) || str(p.data.ownerName) }; });
    if (!['approved', 'acknowledged'].includes(stored)) return { status: stored, done: false, state: '', who: '', link: '', orders };
    const on = new Set(live.flatMap((p) => objs(p.data.lines).filter((l) => str(l.requirementId) === id && str(l.status) !== 'cancelled').map((l) => Number(l.requirementLineNo) || Number(l.no))));
    const lines = objs(d.lines), all = lines.length > 0 && lines.every((l) => on.has(Number(l.no)));
    const s = takenBy(chain) ? stageOf({ id, data: d } as Doc, chain.cases, chain.rqs, live, chain.invoices) : null;
    return { status: all ? 'converted' : stored, done: all && orders.every((x) => x.done), state: s ? `${s.label}${on.size && !all ? ` (${on.size} of ${lines.length} items ordered)` : ''}` : '', who: s?.who ?? '', link: s?.link ?? '', orders };
}
