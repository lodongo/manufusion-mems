import { encodeValue, listDocs, runQuery, str, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { requireProcurement } from './procurementSetup';
import { flags } from './purchaseRequirements';
import { accessFlags, ownedCostCenters, poScope, requesterIds } from './purchaseOrders';
import { unitsOf } from './finCore';
import { covers } from './buyerGroups';
import { can } from './procurementSetup';
import { HttpError } from './core';
import { KINDS, o, objs } from './purchaseDocs';

// ---------------------------------------------------------------------------
// One place to follow a purchase: where it stands, who has it now, how long it has waited and what I should do next.
// It reads the records of each step and never changes them. A person sees the same purchases the step screens show them.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
export const STAGES = ['Requirement', 'Quotation', 'Requisition', 'Order', 'Delivery', 'Invoice', 'Payment'] as const;
interface Stage { at: number; label: string; who: string; since: string; done: boolean; stopped: boolean; link: string }
const pending = (d: Obj) => objs(o(d.approval).steps).find((s) => str(s.status) === 'pending');
const latest = (docs: Doc[]) => docs.slice().sort((a, b) => str(b.data.updatedAt || b.data.createdAt).localeCompare(str(a.data.updatedAt || a.data.createdAt)))[0];
const LIVE_PO = ['open', 'sent', 'partial', 'full'];

/** Where one order stands after approval: delivery, inspection, invoice, payment. */
function orderStage(p: Doc, invoices: Doc[]): Stage {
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
function stageOf(req: Doc | null, cases: Doc[], rqs: Doc[], orders: Doc[], invoices: Doc[]): Stage {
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

async function load(ctx: OrgContext) {
    const root = `organizations/${ctx.orgId}`;
    const [reqs, cases, rqs, orders, invoices, scope, units] = await Promise.all([
        listDocs(`${root}/procurement_requirements`), listDocs(`${root}/procurement_quotations`), listDocs(`${root}/procurement_requisitions`), listDocs(`${root}/procurement_orders`), listDocs(`${root}/ap_invoices`), poScope(ctx), unitsOf(ctx.orgId),
    ]);
    return { reqs, cases, rqs, orders: orders.filter((p) => !['superseded'].includes(str(p.data.status))), invoices, scope, owned: ownedCostCenters(units, ctx.me) };
}
type Loaded = Awaited<ReturnType<typeof load>>;
interface Case { id: string; req: Doc | null; cases: Doc[]; rqs: Doc[]; orders: Doc[] }
function casesOf(x: Loaded): Case[] {
    const out: Case[] = x.reqs.map((r) => ({
        id: r.id, req: r, cases: x.cases.filter((c) => str(c.data.requirementId) === r.id), rqs: x.rqs.filter((q) => str(q.data.requirementId) === r.id), orders: x.orders.filter((p) => objs(p.data.lines).some((l) => str(l.requirementId) === r.id)),
    }));
    // Orders that did not start from a requirement: declared emergencies.
    for (const p of x.orders) if (str(o(p.data.emergency).id)) out.push({ id: p.id, req: null, cases: [], rqs: [], orders: [p] });
    return out;
}
function mayOpen(ctx: OrgContext, c: Case, x: Loaded): boolean {
    if (ctx.role === 'org_super_admin') return str(c.req?.data.status) !== 'draft' || str(c.req?.data.requesterUid) === ctx.uid;
    if (c.req) {
        const d = c.req.data;
        if (str(d.requesterUid) === ctx.uid) return true;
        if (str(d.status) === 'draft') return false;
        if (can(ctx, 'PRC.req.viewall') || Object.values(flags(ctx, d)).some(Boolean)) return true;
        if (can(ctx, 'PRC.quotes.view') && c.cases.some((k) => covers(x.scope, objs(k.data.lines)))) return true;
    }
    return c.orders.some((p) => accessFlags({ ...ctx, testMode: false }, p.data, x.scope, x.owned).any);
}
const hours = (since: string) => { const t = Date.parse(since); return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 3_600_000)) : 0; };
function rowOf(ctx: OrgContext, c: Case, x: Loaded, mine: Map<string, Obj>) {
    const st = stageOf(c.req, c.cases, c.rqs, c.orders, x.invoices), d = c.req?.data ?? c.orders[0].data, po = latest(c.orders);
    const refs = [c.id, ...c.cases.map((k) => k.id), ...c.rqs.map((k) => k.id), ...c.orders.map((k) => k.id), ...x.invoices.filter((i) => c.orders.some((p) => p.id === str(i.data.poId))).map((i) => i.id)];
    const act = refs.map((r) => mine.get(r)).find(Boolean);
    return {
        id: c.id, title: str(d.title) || str(objs(d.lines)[0]?.itemName) || str(objs(d.lines)[0]?.requirement) || c.id, requester: str(d.requesterName) || str(d.createdByName), mineAsRequester: str(d.requesterUid) === ctx.uid || (!c.req && requesterIds(d).includes(ctx.uid)),
        emergency: c.orders.some((p) => !!str(o(p.data.emergency).id)), items: objs(d.lines).length, stage: st.at, stageName: STAGES[st.at], state: st.label, who: st.who, ageHours: st.done || st.stopped ? 0 : hours(st.since), done: st.done, stopped: st.stopped,
        orderId: po?.id ?? '', vendor: str(po?.data.vendorName), link: st.link, action: act ? { label: str(act.stageLabel), link: str(act.link), since: str(act.createdAt) } : null, updatedAt: str(po?.data.updatedAt) || str(d.updatedAt),
    };
}
async function myActions(ctx: OrgContext): Promise<{ byRef: Map<string, Obj>; other: Obj[] }> {
    const docs = await runQuery({ from: [{ collectionId: 'workflow_tasks' }], where: { fieldFilter: { field: { fieldPath: 'recipients' }, op: 'ARRAY_CONTAINS', value: encodeValue(ctx.uid) } } }, `organizations/${ctx.orgId}`).catch(() => [] as Doc[]);
    const open = docs.filter((d) => str(d.data.status) === 'open' && /^(prc\.|fin\.(ap|receipt))/.test(str(d.data.adapter)) && !(Array.isArray(d.data.withdrawn) && d.data.withdrawn.map(str).includes(ctx.uid)));
    return { byRef: new Map(open.map((d) => [str(d.data.refId) || str(d.data.ref), d.data])), other: open.map((d) => d.data) };
}

/** Which of the seven steps a record belongs to. Documents around the order sit with the step they concern. */
const STEP_AT: Record<string, number> = { Requirement: 0, Quotation: 1, Requisition: 2, Order: 3, Emergency: 3, Invoice: 5, Payment: 6 };
const stepAt = (name: string) => STEP_AT[name] ?? (/inspect|return/i.test(name) ? 4 : /credit/i.test(name) ? 5 : /advance/i.test(name) ? 6 : 3);
/** The purchase a record belongs to, whatever number is given: requirement, quotation, requisition, order, invoice or payment. */
function caseOf(cases: Case[], x: Loaded, payments: Doc[], ref: string): Case | undefined {
    const direct = cases.find((c) => c.id === ref || [...c.cases, ...c.rqs, ...c.orders].some((d) => d.id === ref));
    if (direct) return direct;
    const invoices = ref.startsWith('PAY_') ? objs(payments.find((p) => p.id === ref)?.data.invoices).map((i) => str(i.id)) : [ref];
    const base = (id: string) => id.replace(/-V\d+$/, ''), po = str(x.invoices.find((i) => invoices.includes(i.id))?.data.poId);
    return po ? cases.find((c) => c.orders.some((p) => base(p.id) === base(po))) : cases.find((c) => c.orders.some((p) => base(p.id) === base(ref)));
}

export const purchaseHubRoutes = {
    // The strip on each record: the step the purchase is at, for people who may follow it. Not a view of its content.
    'POST /api/org/procurement/purchases/where': [
        orgRoute('org.procurement.purchases.where', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const ref = str(ctx.body.ref).slice(0, 80), [x, payments] = await Promise.all([load(ctx), ref.startsWith('PAY_') ? listDocs(`organizations/${ctx.orgId}/ap_payments`) : Promise.resolve([] as Doc[])]);
            const c = ref ? caseOf(casesOf(x), x, payments, ref) : undefined;
            if (!c || !mayOpen(ctx, c, x)) throw new HttpError(404, 'Purchase not found.');
            const st = stageOf(c.req, c.cases, c.rqs, c.orders, x.invoices);
            return { id: c.id, stage: st.at, state: st.label, who: st.who, done: st.done, stopped: st.stopped, emergency: !c.req };
        }),
    ],
    'POST /api/org/procurement/purchases/list': [
        orgRoute('org.procurement.purchases.list', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const [x, actions] = await Promise.all([load(ctx), myActions(ctx)]);
            const rows = casesOf(x).filter((c) => mayOpen(ctx, c, x)).map((c) => rowOf(ctx, c, x, actions.byRef)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3000);
            return {
                stages: STAGES, rows,
                actions: actions.other.map((t) => ({ ref: str(t.ref), title: str(t.title), label: str(t.stageLabel), kind: str(t.label), link: str(t.link), refId: str(t.refId) || str(t.ref), ageHours: hours(str(t.createdAt)) })).sort((a, b) => b.ageHours - a.ageHours),
                can: { declare: can(ctx, 'PRC.emergency.declare'), petty: can(ctx, 'PRC.petty.request') },
            };
        }),
    ],
    // The whole history of one purchase in one list, oldest first.
    'POST /api/org/procurement/purchases/get': [
        orgRoute('org.procurement.purchases.get', 'PRC.case.view', async (ctx) => {
            requireProcurement(ctx);
            const [x, actions, payments] = await Promise.all([load(ctx), myActions(ctx), listDocs(`organizations/${ctx.orgId}/ap_payments`)]);
            const c = caseOf(casesOf(x), x, payments, str(ctx.body.id)), id = c?.id ?? '';
            if (!c || !mayOpen(ctx, c, x)) throw new HttpError(404, 'Purchase not found.');
            const poIds = new Set(c.orders.map((p) => p.id)), invoices = x.invoices.filter((i) => poIds.has(str(i.data.poId)));
            const extra = (await Promise.all(Object.entries(KINDS).filter(([k]) => ['emergency', 'budget', 'inspection', 'return', 'credit', 'advance'].includes(k)).map(async ([k, kind]) => (await listDocs(`organizations/${ctx.orgId}/${kind.col}`)).filter((d) => poIds.has(str(d.data.poId))).map((d) => ({ k, kind, d }))))).flat();
            const groups: Array<{ step: string; id: string; link: string; d: Obj }> = [
                ...(c.req ? [{ step: 'Requirement', id: c.req.id, link: `purchase_requirements/${c.req.id}`, d: c.req.data }] : []),
                ...c.cases.map((k) => ({ step: 'Quotation', id: k.id, link: `procurement_quotations/${k.id}`, d: k.data })), ...c.rqs.map((k) => ({ step: 'Requisition', id: k.id, link: `procurement_requisitions/${k.id}`, d: k.data })),
                ...c.orders.map((k) => ({ step: 'Order', id: k.id, link: `procurement_orders/${k.id}`, d: k.data })), ...extra.map((e) => ({ step: e.kind.name, id: e.d.id, link: '', d: e.d.data })), ...invoices.map((i) => ({ step: 'Invoice', id: i.id, link: can(ctx, 'FIN.ap.view') ? `fin_ap/invoices/${i.id}` : '', d: i.data })),
                ...payments.filter((p) => objs(p.data.invoices).some((i) => invoices.some((k) => k.id === str(i.id)))).map((p) => ({ step: 'Payment', id: p.id, link: can(ctx, 'FIN.ap.view') ? 'fin_ap/payments' : '', d: p.data })),
            ];
            const timeline = groups.flatMap((g) => objs(g.d.history).map((h) => ({ at: str(h.at), step: g.step, ref: g.id, action: str(h.action), by: str(h.byName), note: str(h.note) }))).filter((h) => h.at).sort((a, b) => a.at.localeCompare(b.at));
            const row = rowOf(ctx, c, x, actions.byRef);
            // One entry per step: its records and the last thing that happened. Receipts are part of the order record.
            const receipts = c.orders.flatMap((p) => objs(p.data.deliveries).filter((v) => str(v.status) !== 'reversed').map((v) => ({ id: str(v.recNo) || str(v.id), at: str(v.at) || str(v.date), by: str(v.byName) })));
            const steps = STAGES.map((_, i) => {
                const own = groups.filter((g) => stepAt(g.step) === i), last = timeline.filter((h) => stepAt(h.step) === i && own.some((g) => g.id === h.ref)).at(-1), got = i === 4 ? receipts.at(-1) : undefined;
                return { records: [...own.map((g) => ({ id: g.id, link: g.link, status: str(g.d.status).replace(/_/g, ' ') })), ...(i === 4 ? receipts.map((r) => ({ id: r.id, link: '', status: 'received' })) : [])], last: got && (!last || got.at > last.at) ? { at: got.at, by: got.by, action: 'Received' } : last ? { at: last.at, by: last.by, action: last.action.replace(/^./, (m) => m.toUpperCase()) } : null };
            });
            const reviewed = c.cases.map((k) => o(k.data.rules)).find((r) => str(r.standard));
            const { audit } = await import('./audit');
            await audit([{ category: 'procurement', action: 'org.procurement.purchase.view', actor: ctx.actor, meta: ctx.meta, orgId: ctx.orgId, target: { type: 'purchase', id }, details: '' }]);
            return {
                ...row, steps, stages: STAGES, records: groups.map((g) => ({ step: g.step, id: g.id, link: g.link, status: str(g.d.status).replace(/_/g, ' ') })), timeline,
                rules: reviewed ? { standard: str(reviewed.standard), entities: objs(reviewed.entities).map((e) => ({ profile: str(e.profile), version: Number(e.version) || 0 })) } : null,
                lines: objs(c.req?.data.lines ?? c.orders[0]?.data.lines).map((l) => ({ no: Number(l.no), item: str(l.itemName) || str(l.requirement), quantity: Number(l.quantity) || 0, unit: str(l.unit), dateRequired: str(l.dateRequired) })), orderLive: c.orders.some((p) => LIVE_PO.includes(str(p.data.status))),
            };
        }),
    ],
};
