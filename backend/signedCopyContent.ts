import { classOf } from '../src/shared/purchaseKinds';
import { CLASS_LABEL, UNIT_LABEL, WEEK_DAYS, type Terms } from '../src/shared/serviceRates';
import { HttpError, getDoc, isObj, listDocs, str as textOf, type Doc } from './core';
import { runAs, type OrgContext } from './guards';
import type { Paper, PaperApproval, PaperSection } from './paperPdf';

// What a signed copy says, per kind of document. Every record is read through its own screen's route, so its access
// rules and hidden prices apply to the copy too. "Final" means the last approval the document needs was given and it
// still stands; anything else is marked across the page.

type Obj = Record<string, unknown>;
/** Numbers are printed too: line numbers, days and scores are not text in the records. */
const str = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : textOf(v));
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean).join(', ') : '');
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const n = (v: unknown) => Number(v) || 0;
const num = (v: unknown, d = 4) => n(v).toLocaleString('en', { maximumFractionDigits: d });
const money = (v: unknown, cur = '') => (v === null || v === undefined || v === '' ? '' : `${cur ? `${cur} ` : ''}${n(v).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const when = (v: unknown) => str(v).slice(0, 16).replace('T', ' ');
const steps = (v: unknown): PaperApproval[] => objs(v).map((s) => ({ level: str(s.level), role: str(s.positionTitle) || str(s.title), name: str(s.status) === 'approved' ? str(s.byName) : '', at: str(s.status) === 'approved' ? str(s.at) : '' }));
const last = (list: PaperApproval[]) => { const done = list.filter((a) => a.at).sort((a, b) => a.at.localeCompare(b.at)); const x = done[done.length - 1]; return x ? { name: x.name, role: x.role, at: x.at } : null; };
type State = { state: Paper['state']; mark: string };
const FINAL: State = { state: 'final', mark: '' };
const judge = (status: string, final: string[], dead: Record<string, string>, waiting = 'Not approved'): State => (final.includes(status) ? FINAL : status in dead ? { state: 'void', mark: dead[status] } : { state: 'pending', mark: waiting });

interface KindDef { label: string; path: (orgId: string, id: string) => string; judge: (d: Obj, id: string) => State; read: (ctx: OrgContext, id: string) => Promise<Omit<Paper, 'state' | 'mark' | 'kindLabel'>>; status: (d: Obj) => Promise<string>; /** For records whose state is spread over several documents. */ live?: (orgId: string, id: string) => Promise<State & { statusLabel: string }> }
const root = (orgId: string) => `organizations/${orgId}`;

const orderJudge = (d: Obj): State => (str(d.status) === 'superseded' ? { state: 'void', mark: `Replaced by ${str(d.supersededBy).match(/V\d+$/)?.[0] ?? 'a newer version'}` } : judge(str(d.status), ['open', 'sent', 'partial', 'full'], { cancelled: 'Cancelled', rejected: 'Rejected', returned: 'Returned, not valid' }));
/** Rates, overtime rules and service levels in words, the same on the terms and on the order that froze them. */
function termSections(raw: unknown): PaperSection[] {
    const t = o(raw) as unknown as Terms;
    if (!Array.isArray(t.rates)) return [];
    const w = t.work, h = (x: number) => (x ? `${x} h` : '-');
    return [
        { heading: `Rates in ${t.currency}`, table: { head: ['Paid for', 'Counted by', 'Normal', 'Overtime', 'Double overtime', 'Least hours'], widths: [170, 80, 65, 65, 80, 60], right: [2, 3, 4], body: t.rates.map((r) => [r.name, UNIT_LABEL[r.unit], money(r.normal), r.unit === 'hour' ? money(r.overtime) : '', r.unit === 'hour' ? money(r.double) : '', r.minHours ? `${r.minHours} h` : '']) } },
        { heading: 'Working time', facts: [['Normal day', `${w.from} to ${w.to}, up to ${w.dayHours} h`], ['Overtime', `The next ${w.overtimeHours} h a day${w.weekHours ? `, and above ${w.weekHours} h a week` : ''}${w.outsideIsOvertime ? ', and all work outside the normal day' : ''}`], ['Double overtime', 'All further hours of the day'], ['Rest days', w.restDays.length ? `${w.restDays.map((d) => WEEK_DAYS[d]).join(', ')}: ${CLASS_LABEL[w.restClass].toLowerCase()} rate` : 'None'], ['Public holidays', w.holidays.length ? `${CLASS_LABEL[w.holidayClass]} rate on ${w.holidays.join(', ')}` : 'None listed'], ['Time is rounded to', `${w.roundMin} min`], ['Added on materials', `${t.materialPct}%`]] },
        { heading: 'Service levels', table: { head: ['Level', 'Respond within', 'Arrive within', 'Finish within'], widths: [200, 100, 100, 100], body: t.levels.map((l) => [l.name, h(l.respond), h(l.arrive), h(l.finish)]) } },
        { heading: 'How it is measured', text: `${t.clock === 'working' ? 'Only normal working time counts.' : 'Every hour counts, day and night.'} The supplier keeps at least ${t.targetPct}% of the agreed times. A missed time counts in the supplier's performance; it changes no price.` },
    ];
}
function orderSections(p: Obj, prices: boolean, orgCurrency: string): PaperSection[] {
    const cur = str(p.currency), ack = o(p.ack);
    return [
        { heading: 'Order', facts: [['Supplier', str(p.vendorName)], ['Procurement type', str(o(p.buy).typeLabel) || classOf(p).typeLabel], ['Source of the need', str(o(p.buy).sourceLabel) || classOf(p).sourceLabel], ['Bought by', str(o(p.buy).method) || classOf(p).method], ['Order version', `V${/-V(\d+)$/.exec(str(p.number))?.[1] ?? 1}${str(p.amendOf) ? `, replaces ${str(p.amendOf)}: ${str(p.amendReason)}` : ''}`], ['Payment terms', str(p.paymentTermsLabel)], ['Contract reference', str(p.contractRef)], ['Approved on', when(p.approvedAt)], ['Sent to the supplier', when(p.sentAt)], ['Confirmed by the supplier', str(ack.at) ? `${str(ack.byName)}, ${when(ack.at)}${str(ack.ref) ? `, reference ${str(ack.ref)}` : ''}` : 'Not yet']] },
        { heading: 'Lines', table: prices
            ? { head: ['No', 'Item', 'Quantity', 'Unit price', 'Total', 'Needed by'], widths: [28, 210, 75, 75, 80, 62], right: [3, 4], body: objs(p.lines).map((l) => [str(l.no), `${str(l.itemName) || str(l.requirement)}${str(l.partRule) === 'none' ? ' (deliver in full)' : ''}`, `${num(l.quantity)} ${str(l.unit)}`, money(l.netUnitPrice), money(l.total), str(l.dateRequired)]) }
            : { head: ['No', 'Item', 'Quantity', 'Needed by'], widths: [28, 300, 90, 80], body: objs(p.lines).map((l) => [str(l.no), `${str(l.itemName) || str(l.requirement)}${str(l.partRule) === 'none' ? ' (deliver in full)' : ''}`, `${num(l.quantity)} ${str(l.unit)}`, str(l.dateRequired)]) } },
        ...(prices ? [{ heading: 'Value', facts: [['Goods or services', money(p.total, cur)], ...objs(p.charges).map((c): [string, string] => [str(c.label) || str(c.code), money(c.amount, cur)]), ['Order total', money(p.grandTotal ?? p.total, cur)], ...(cur !== orgCurrency && n(p.baseTotal) ? [[`Value in ${orgCurrency}`, money(p.baseTotal, orgCurrency)] as [string, string]] : [])] as Array<[string, string]> }] : []),
        ...(str(o(p.servicePlan).termsId) ? [{ heading: str(o(p.servicePlan).kind) === 'framework' ? 'Framework order' : 'Paid by rate card', facts: [['Period', `${str(o(p.servicePlan).start)} to ${str(o(p.servicePlan).end)}`], ['Service terms', `${str(o(p.servicePlan).termsId)}, ${str(o(p.servicePlan).termsTitle)}`], ['Value', 'The order value is the most that can be spent. Work starts only when a job is released, and only confirmed work is paid.']] as Array<[string, string]> }, ...(prices ? termSections(o(p.servicePlan).terms) : [])] : []),
        ...(str(p.notes) ? [{ heading: 'Notes', text: str(p.notes) }] : []),
    ];
}
const orderStatus = async (d: Obj) => { const { PO_STATUS } = await import('./purchaseOrders'); return PO_STATUS[str(d.status)] ?? str(d.status); };

const control = (kind: string): KindDef => ({
    label: 'Document', path: () => '', judge: () => FINAL, status: async () => '', read: async () => { throw new HttpError(404, `Unknown document ${kind}.`); },
});

const DEFS: Record<string, KindDef> = {
    requirement: {
        label: 'Purchase requirement', path: (org, id) => `${root(org)}/procurement_requirements/${id}`,
        judge: (d) => judge(str(d.status), ['approved', 'acknowledged', 'converted'], { rejected: 'Rejected', cancelled: 'Cancelled', returned_user: 'Returned, not valid' }),
        status: async (d) => ({ unverified: 'Awaiting a planner', draft: 'Draft', pending_approval: 'Pending manager approval', approved: 'Approved, awaiting procurement', acknowledged: 'Acknowledged by procurement', returned_user: 'Returned to requester', rejected: 'Rejected', cancelled: 'Cancelled', converted: 'Converted to requisition' })[str(d.status)] ?? str(d.status),
        read: async (ctx, id) => {
            const { purchaseRequirementRoutes } = await import('./purchaseRequirements');
            const v = await runAs(ctx, purchaseRequirementRoutes['POST /api/org/procurement/req/get'], { id }), cur = str(v.currency);
            const done = objs(v.history).filter((h) => ['approved', 'acknowledged'].includes(str(h.action)));
            const approvals = done.map((h) => ({ level: str(h.action) === 'approved' ? 'Manager' : 'Procurement', role: str(h.action) === 'approved' ? str(v.approverTitle) || 'Immediate manager' : 'Procurement desk', name: str(h.byName), at: str(h.at) }));
            return {
                number: id, title: str(v.title), party: '', statusLabel: str(v.statusLabel), approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Summary', facts: [['Raised by', str(v.requester)], ['Submitted', when(v.submittedAt)], ['Needed by', str(v.neededBy)], ['Total budget', n(v.budget) ? money(v.budget, cur) : '']] },
                    { heading: 'Items', table: { head: ['No', 'Item', 'Quantity', 'Needed by', 'Budget', 'Cost center', 'GL account'], widths: [26, 170, 62, 56, 66, 80, 66], right: [4], body: objs(v.lines).map((l) => [str(l.no), str(l.itemName) || str(l.requirement), `${num(l.quantity)} ${str(l.unit)}`, str(l.dateRequired), l.budget ? money(l.budget) : '', `${str(l.costCenterCode)} ${str(l.costCenterName)}`.trim(), `${str(l.glCode)} ${str(l.glName)}`.trim()]) } },
                    ...objs(v.lines).filter((l) => str(l.technical) || objs(l.attributeView).length).map((l) => ({ heading: `Item ${str(l.no)} specification`, text: [str(l.technical), ...objs(l.attributeView).map((a) => `${str(a.name)}: ${str(a.value)} ${str(a.unit)}`.trim())].filter(Boolean).join('\n') })),
                ],
            };
        },
    },
    quotation: {
        label: 'Quotation record', path: (org, id) => `${root(org)}/procurement_quotations/${id}`,
        judge: (d) => { const w = o(o(d.recommendation).waiver); return str(d.status) === 'recommended' && str(w.status) !== 'pending' ? FINAL : judge(str(d.status), [], { cancelled: 'Cancelled' }, 'Not decided'); },
        status: async (d) => ({ reviewing: 'Under review', researching: 'Researching the best method', consulting: 'Consulting on the best method', sourcing: 'Sourcing: quotes being collected', recommended: 'Recommended', cancelled: 'Cancelled' })[str(d.status)] ?? str(d.status),
        read: async (ctx, id) => {
            const { quotationRoutes } = await import('./quotations');
            const v = await runAs(ctx, quotationRoutes['POST /api/org/procurement/quotes/get'], { id }), rec = o(v.recommendation), cur = str(v.currency);
            const approvals = [...steps(o(rec.waiver).steps), ...(str(v.status) === 'recommended' && str(rec.at) ? [{ level: 'Recommended', role: 'Procurement', name: str(rec.byName), at: str(rec.at) }] : [])];
            const sealed = o(v.sealed);
            return {
                number: str(v.number) || id, title: str(v.requirementTitle), party: str(rec.vendorName), statusLabel: str(v.statusLabel), approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Summary', facts: [['Requirement', str(v.requirementId)], ['How it was bought', str(v.modeLabel)], ['Quotations asked and received', `${str(v.invited)} asked, ${str(sealed.on ? Math.max(n(sealed.received), n(v.received)) : v.received)} received`], ['Closing time', when(sealed.closingAt)], ['Recommended', str(rec.vendorName) ? `${str(rec.vendorName)}, ${money(rec.total, cur)}` : ''], ['Reason', str(rec.reason)]] },
                    { heading: 'Items', table: { head: ['No', 'Item', 'Quantity', 'Needed by'], widths: [28, 300, 90, 80], body: objs(v.lines).map((l) => [str(l.no), str(l.itemName) || str(l.requirement), `${num(l.quantity)} ${str(l.unit)}`, str(l.dateRequired)]) } },
                    { heading: 'Suppliers invited', table: { head: ['Supplier', 'Answer'], widths: [350, 150], body: objs(v.invites).map((i) => [str(i.vendorName), str(i.status).replace(/_/g, ' ')]) } },
                    { heading: 'Quotations', table: { head: ['Supplier', 'Reference', 'Total', 'Valid until', 'Payment terms', 'Days'], widths: [140, 70, 90, 60, 110, 35], right: [2], body: objs(v.quotes).map((q) => [str(q.vendorName), str(q.ref), money(q.total, str(q.currency)), str(q.validUntil), str(q.paymentTermsLabel), str(q.leadTimeDays)]) } },
                    { heading: 'Ranking', table: { head: ['Rank', 'Supplier', 'Score', 'Notes'], widths: [35, 170, 45, 250], body: objs(v.ranking).map((r) => [str(r.rank) || '-', str(r.vendorName), r.eligible ? str(r.score) : '-', Array.isArray(r.flags) ? r.flags.map(str).join('; ') : '']) } },
                ],
            };
        },
    },
    requisition: {
        label: 'Purchase requisition', path: (org, id) => `${root(org)}/procurement_requisitions/${id}`,
        judge: (d) => judge(str(d.status), ['confirmed', 'converted'], { cancelled: 'Cancelled', returned: 'Returned, not valid', suspended: 'Suspended' }, 'Not confirmed'),
        status: async (d) => { const { RQ_STATUS } = await import('./purchaseOrders'); return RQ_STATUS[str(d.status)] ?? str(d.status); },
        read: async (ctx, id) => {
            const { purchaseOrderRoutes } = await import('./purchaseOrders');
            const v = await runAs(ctx, purchaseOrderRoutes['POST /api/org/procurement/requisitions/get'], { id }), cur = str(v.currency);
            const h = objs(v.history).filter((x) => str(x.action) === 'confirmed by the requester').pop();
            const approvals = h && ['confirmed', 'converted'].includes(str(v.status)) ? [{ level: 'Requester', role: 'Raised the requirement', name: str(h.byName), at: str(h.at) }] : [];
            return {
                number: str(v.number) || id, title: str(v.requirementTitle), party: str(v.vendorName), statusLabel: str(v.statusLabel), approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Requisition', facts: [['Supplier', str(v.vendorName)], ['Requirement', str(v.requirementId)], ['Quotation', `${str(v.quotationNumber)}${str(v.quoteRef) ? `, supplier reference ${str(v.quoteRef)}` : ''}`], ['Revision', str(v.rqRev)], ['Requested by', str(v.requesterName)], ['Payment terms', str(v.paymentTermsLabel)], ['Prices valid until', str(v.validUntil)], ['Purchase order', str(v.orderNumber)]] },
                    { heading: 'Lines', table: { head: ['No', 'Item', 'Quantity', 'Unit price', 'Total', 'Cost center'], widths: [28, 190, 75, 75, 80, 82], right: [3, 4], body: objs(v.lines).map((l) => [str(l.no), str(l.itemName) || str(l.requirement), `${num(l.quantity)} ${str(l.unit)}`, money(l.netUnitPrice), money(l.total), str(l.costCenterCode)]) } },
                    { heading: 'Value', facts: [['Goods or services', money(v.total, cur)], ...objs(v.charges).map((c): [string, string] => [str(c.label) || str(c.code), money(c.amount, cur)]), ['Total', money(v.grandTotal, cur)]] },
                ],
            };
        },
    },
    order: {
        label: 'Purchase order', path: (org, id) => `${root(org)}/procurement_orders/${id}`, judge: orderJudge, status: orderStatus,
        read: async (ctx, id) => {
            const { purchaseOrderRoutes } = await import('./purchaseOrders');
            const v = await runAs(ctx, purchaseOrderRoutes['POST /api/org/procurement/orders/get'], { id }), approvals = steps(o(v.approval).steps);
            return { number: str(v.number) || id, title: '', party: str(v.vendorName), statusLabel: str(v.statusLabel), approvals, finalApproval: str(v.approvedAt) ? last(approvals) : null, sections: orderSections(v, v.seesPrices === true, str(v.orgCurrency)) };
        },
    },
    agreement: {
        label: 'Purchase agreement', path: (org, id) => `${root(org)}/purchase_agreements/${id}`,
        judge: (d) => judge(str(d.status), ['approved', 'scheduled', 'active'], { expired: 'Expired', terminated: 'Terminated', rejected: 'Rejected', cancelled: 'Cancelled', returned: 'Returned, not valid' }),
        status: async (d) => { const { PA_STATUS } = await import('./purchaseAgreementModel'); return PA_STATUS[str(d.status)] ?? str(d.status); },
        read: async (ctx, id) => {
            const { purchaseAgreementRoutes } = await import('./purchaseAgreements');
            const v = o((await runAs(ctx, purchaseAgreementRoutes['POST /api/org/procurement/agreements/get'], { id })).agreement), approvals = steps(o(v.approval).steps);
            return {
                number: str(v.number) || id, title: str(v.title), party: str(v.vendorName), statusLabel: str(v.statusLabel), approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Agreement', facts: [['Supplier', `${str(v.vendorNumber)} ${str(v.vendorName)}`.trim()], ['Period', `${str(v.startDate)} to ${str(v.endDate)}`], ['Currency', str(v.currency)], ['Value', money(v.value, str(v.orgCurrency))], ['Quotation', str(v.quoteReference)], ...(str(v.terminateReason) ? [['Terminated because', str(v.terminateReason)] as [string, string]] : [])] },
                    { heading: 'Agreed items', table: { head: ['No', 'Material', 'Description', 'Quantity', 'Unit price', 'Days', 'Payment terms'], widths: [26, 70, 160, 70, 80, 32, 90], right: [4], body: objs(v.items).map((i) => { const q = o(i.quote); return [str(i.no), str(i.materialNumber), str(i.name), `${num(i.expectedQty)} ${str(i.purchaseUomName) || str(i.purchaseUom)}`, n(q.unitPrice) ? money(q.unitPrice, str(q.currency)) : '', str(q.leadTimeDays), str(q.paymentTermsLabel)]; }) } },
                    ...(str(v.notes) ? [{ heading: 'Notes', text: str(v.notes) }] : []),
                ],
            };
        },
    },
    service_terms: {
        label: 'Service terms', path: (org, id) => `${root(org)}/service_terms/${id}`,
        judge: (d) => (str(d.status) === 'approved' && str(d.validTo) < new Date().toISOString().slice(0, 10) ? { state: 'void', mark: 'Expired' } : judge(str(d.status), ['approved'], { ended: 'Ended', returned: 'Returned, not valid' })),
        status: async (d) => str(d.status).replace(/_/g, ' '),
        read: async (ctx, id) => {
            const { serviceTermRoutes } = await import('./serviceTerms');
            const v = o(await runAs(ctx, serviceTermRoutes['POST /api/org/procurement/terms/get'], { id })), approvals: PaperApproval[] = [{ level: '1', role: 'Service terms approver', name: str(v.approvedAt) ? str(v.approvedByName) : '', at: str(v.approvedAt) }];
            return { number: id, title: str(v.title), party: str(v.vendorName), statusLabel: str(v.stateLabel), approvals, finalApproval: last(approvals), sections: [{ heading: 'Agreement', facts: [['Supplier', str(v.vendorName)], ['Reference', str(v.ref)], ['Valid', `${str(v.validFrom)} to ${str(v.validTo)}`], ['Payment terms', str(v.paymentTermsLabel)]] }, ...termSections(v.terms), ...(str(v.notes) ? [{ heading: 'Notes', text: str(v.notes) }] : [])] };
        },
    },
    receipt: {
        label: 'Goods receipt', path: (org, id) => `${root(org)}/goods_receipts/${id}`,
        judge: (d) => judge(str(d.status) || 'posted', ['posted'], { reversed: 'Reversed' }, 'Partly reversed'), status: async (d) => ({ posted: 'Posted', reversed: 'Reversed' })[str(d.status) || 'posted'] ?? str(d.status),
        read: async (ctx, id) => {
            const doc = /^REC_\d{8}$/.test(id) ? await getDoc(`${root(ctx.orgId)}/goods_receipts/${id}`) : null;
            if (!doc) throw new HttpError(404, 'Receipt not found.');
            const d = doc.data, { loadPo, resolvePo } = await import('./purchaseOrders'), { can } = await import('./procurementSetup');
            // Those who may open the order, and the storekeepers and payables staff who work with receipts.
            if (!can(ctx, 'INV.receive') && !can(ctx, 'FIN.ap.view')) await loadPo(ctx, str(d.poId));
            const po = await resolvePo(ctx.orgId, str(d.poId)), dv = objs(po?.data.deliveries).find((x) => str(x.recNo) === id || str(x.id) === str(d.deliveryId)) ?? {};
            const by = { level: 'Received', role: str(d.via) === 'inventory' ? 'Stores' : 'Receiver', name: str(dv.byName), at: str(dv.at) || str(d.at) };
            return {
                number: id, title: `Order ${str(d.poNumber) || str(d.poId)}`, party: str(d.vendorName), statusLabel: await DEFS.receipt.status(d), approvals: [by], finalApproval: by.at ? { name: by.name, role: by.role, at: by.at } : null,
                sections: [
                    { heading: 'Receipt', facts: [['Supplier', str(d.vendorName)], ['Order', str(d.poNumber) || str(d.poId)], ['Delivery note', str(d.ref)], ['Delivered on', str(d.date)], ['Inspection', str(o(dv.inspection).id)], ['Note', str(dv.note)]] },
                    { heading: 'Lines', table: { head: ['Line', 'Item', 'Quantity received', 'Delivered as'], widths: [35, 270, 100, 100], body: (objs(dv.lines).length ? objs(dv.lines) : objs(d.lines)).map((l) => { const x = objs(po?.data.lines).find((y) => n(y.no) === n(l.no)) ?? {}, u = o(l.uom); return [str(l.no), str(x.itemName) || str(x.requirement), `${num(l.qty)} ${str(x.unit)}`, n(u.deliveredQty) ? `${num(u.deliveredQty)} ${str(u.deliveredUnit)}` : '']; }) } },
                ],
            };
        },
    },
    invoice: {
        label: 'Supplier invoice record', path: (org, id) => `${root(org)}/ap_invoices/${id}`,
        judge: (d) => judge(str(d.status), ['posted', 'part_paid', 'paid'], { rejected: 'Rejected', cancelled: 'Cancelled' }), status: async (d) => { const { INVOICE_STATUS } = await import('./apCore'); return INVOICE_STATUS[str(d.status)] ?? str(d.status); },
        read: async (ctx, id) => {
            const { apRoutes } = await import('./accountsPayable');
            const v = await runAs(ctx, apRoutes['POST /api/org/fin/ap/invoices/get'], { id }), cur = str(v.currency), approvals = steps(v.steps);
            return {
                number: id, title: `Supplier invoice ${str(v.supplierInvoiceNo)}`, party: str(v.vendorName), statusLabel: str(v.statusLabel), approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Invoice', facts: [['Supplier invoice number', str(v.supplierInvoiceNo)], ['Tax invoice', str(v.taxInvoiceNo) || str(v.taxExemption)], ['Invoice date', str(v.date)], ['Due date', str(v.dueDate)], ['Order', str(v.poNumber)], ['Receipts', Array.isArray(v.recNos) ? v.recNos.map(str).join(', ') : ''], ['Amount', money(v.amount, cur)], ['Tax included', money(v.taxAmount, cur)], ['Expected from the order', money(v.expected, cur)], ['Paid', money(v.paid, cur)], ['Set against advances and credit notes', money(v.credited, cur)], ['Outstanding', money(v.outstanding, cur)], ['Journal', str(v.journalId)]] },
                    { heading: 'Checks', table: { head: ['Check', 'Result', 'Detail'], widths: [140, 50, 320], body: objs(v.checks).map((c) => [str(c.label), str(c.result), str(c.detail)]) } },
                ],
            };
        },
    },
    payment: {
        label: 'Supplier payment', path: (org, id) => `${root(org)}/ap_payments/${id}`,
        judge: (d) => judge(str(d.status), ['paid'], { rejected: 'Rejected' }), status: async (d) => { const { PAYMENT_STATUS } = await import('./apCore'); return PAYMENT_STATUS[str(d.status)] ?? str(d.status); },
        read: async (ctx, id) => {
            const { leAllowed } = await import('./accountsPayable'), { can } = await import('./procurementSetup'), { PAY_METHODS } = await import('./apCore');
            const doc = /^PAY_\d{8}$/.test(id) && (ctx.role === 'org_super_admin' || can(ctx, 'FIN.ap.view')) ? await getDoc(`${root(ctx.orgId)}/ap_payments/${id}`) : null;
            if (!doc || !(await leAllowed(ctx, 'FIN.ap.view', str(doc.data.legalEntityId)))) throw new HttpError(404, 'Payment not found.');
            const d = doc.data, cur = str(d.currency), approvals = steps(o(d.approval).steps);
            return {
                number: id, title: '', party: str(d.vendorName), statusLabel: await DEFS.payment.status(d), approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Payment', facts: [['Supplier', str(d.vendorName)], ['Payment date', str(d.date)], ['Method', PAY_METHODS[str(d.method)] ?? str(d.method)], ['Reference', str(d.reference)], ['Gross', money(d.gross, cur)], ['Withholding tax', `${money(d.wht, cur)}${str(d.whtNote) ? `, ${str(d.whtNote)}` : ''}`], ['Paid to the supplier', money(d.net, cur)], ['Prepared by', str(d.createdByName)]] },
                    { heading: 'Invoices paid', table: { head: ['Invoice', 'Amount'], widths: [250, 250], right: [1], body: objs(d.invoices).map((i) => [str(i.id), money(i.amount, cur)]) } },
                ],
            };
        },
    },
    journal: {
        label: 'Journal entry', path: (org, id) => `${root(org)}/fin_journal/${id}`, judge: () => FINAL, status: async () => 'Posted',
        read: async (ctx, id) => {
            const { finLedgerRoutes } = await import('./finLedger');
            const v = await runAs(ctx, finLedgerRoutes['POST /api/org/fin/journal/get'], { id }), cur = str(v.currency), by = { level: 'Posted', role: 'Finance', name: str(v.postedByName) || 'MEMS', at: str(v.postedAt) };
            const side = (s: string) => (l: Obj) => (str(l.side) === s ? money(l.amount) : '');
            return {
                number: id, title: str(v.narrative), party: `${str(v.leCode)} ${str(v.leName)}`.trim(), statusLabel: v.partial === true ? 'Posted (your cost centers only)' : 'Posted', approvals: [by], finalApproval: by.at ? { name: by.name, role: by.role, at: by.at } : null,
                sections: [
                    { heading: 'Entry', facts: [['Type', str(v.typeLabel)], ['Posting date', str(v.postingDate)], ['Period', `${str(v.periodName) || str(v.period)}, ${str(v.fy)}`], ['Currency', cur], ['Total', money(v.totalDebit, cur)], ['Source', [str(o(v.source).type), str(o(v.source).id)].filter(Boolean).join(' ')], ['Approval reference', str(v.approvalRef)]] },
                    { heading: 'Lines', table: { head: ['No', 'Account', 'Cost center', 'Description', 'Debit', 'Credit'], widths: [26, 140, 80, 130, 70, 70], right: [4, 5], body: objs(v.lines).map((l) => [str(l.no), `${str(l.glCode)} ${str(l.glName)}`, str(l.ccCode), str(l.description), side('D')(l), side('C')(l)]) } },
                ],
            };
        },
    },
    voucher_siv: {
        label: 'Stores issue voucher', path: (org, id) => `${root(org)}/stores_issue_vouchers/${id}`,
        judge: (d) => judge(str(d.status), ['issued', 'closed'], { cancelled: 'Cancelled' }, 'Not fully issued'), status: async (d) => { const { STATUS_LABEL } = await import('./storesIssueVouchers'); return STATUS_LABEL[str(d.status)] ?? str(d.status); },
        read: async (ctx, id) => {
            const { storesIssueVoucherRoutes } = await import('./storesIssueVouchers'), { can } = await import('./procurementSetup');
            const v = await runAs(ctx, storesIssueVoucherRoutes[can(ctx, 'INV.issue') ? 'POST /api/org/mnt/siv/stores/get' : 'POST /api/org/mnt/siv/get'], { id });
            const approvals = objs(v.issues).map((i) => ({ level: 'Issued', role: `Stores, ${str(i.goodsIssueId)}`, name: str(i.byName), at: str(i.at) }));
            return {
                number: str(v.number) || id, title: `${str(v.workOrderId)} ${str(v.workOrderTitle)}`.trim(), party: `${str(v.warehouseCode)} ${str(v.warehouseName)}`.trim(), statusLabel: str(v.statusLabel), approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Voucher', facts: [['Work order', `${str(v.workOrderId)} ${str(v.workOrderTitle)}`.trim()], ['Needed by', str(v.requiredDate)], ['Raised by', `${str(v.requestedByName)}, ${when(v.createdAt)}`], ['Collected by', str(v.receivedByName)]] },
                    { heading: 'Materials', table: { head: ['Line', 'Task', 'Material', 'Description', 'Requested', 'Issued', 'Unit'], widths: [30, 110, 70, 150, 55, 50, 40], right: [4, 5], body: objs(v.lines).map((l) => [str(l.no), str(l.taskName), str(l.materialNumber), str(l.materialName), num(l.qty), num(l.issuedQty), str(l.uom)]) } },
                ],
            };
        },
    },
};

type Routes = Record<string, Array<(ctx: never) => Promise<unknown>>>;
/** Reads through the route of a large module without pulling that module into the web type check. */
const throughRoute = async (ctx: OrgContext, file: string, table: string, route: string, body: Obj) => ((await runAs(ctx, ((await import(file)) as Record<string, Routes>)[table][`POST /api/org/${route}`] as never, body)) as Obj);
const nameIn = async (uid: string) => { const u = uid ? await getDoc(`users/${uid}`) : null; return u ? [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email) : ''; };
const yes = (v: unknown) => (v === true ? 'Yes' : 'No');
Object.assign(DEFS, {
    asset_transfer: {
        label: 'Asset transfer', path: (org, id) => `${root(org)}/ast_transfers/${id}`,
        judge: (d) => judge(str(d.status), ['approved', 'in_transit', 'on_loan', 'returning', 'completed'], { rejected: 'Rejected', cancelled: 'Cancelled' }),
        status: async (d) => { const { TRANSFER_STATUS } = await import('./astControlModel'); return TRANSFER_STATUS[str(d.status)]?.[0] ?? str(d.status); },
        read: async (ctx, id) => {
            const v = await throughRoute(ctx, './astTransfers', 'astTransferRoutes', 'ast/transfers/get', { code: id });
            const given = ([['Released', 'At the source', o(v.release)], ['Accepted', 'At the destination', o(v.acceptance)]] as Array<[string, string, Obj]>).filter(([, , x]) => str(x.at)).map(([level, role, x]) => ({ level, role, name: str(x.byName), at: str(x.at) })), approvals = [...given, ...steps(o(v.approval).steps)];
            return {
                number: id, title: `${str(v.fromLabel)} to ${str(v.toLabel)}`, party: '', statusLabel: await DEFS.asset_transfer.status(v), approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Transfer', facts: [['Kind', ({ move: 'Permanent move', loan: 'Loan', repair: 'Repair' } as Record<string, string>)[str(v.kind)] ?? str(v.kind)], ['From', str(v.fromLabel)], ['To', str(v.toLabel)], ['New custodian', await nameIn(str(v.toCustodian))], ['Planned date', str(v.plannedDate)], ['Return date', str(v.returnDate)], ['Asked by', `${str(v.createdByName)}, ${when(v.createdAt)}`], ['Reason', str(v.note)], ...(n(v.value) ? [['Carrying amount', money(v.value)] as [string, string]] : [])] },
                    { heading: 'Assets', table: { head: ['Asset', 'Name', 'Serial number'], widths: [90, 290, 130], body: objs(v.assets).map((a) => [str(a.tag), str(a.name), str(a.serial) || str(a.serialNumber)]) } },
                    { heading: 'Record', table: { head: ['When (UTC)', 'Who', 'What', 'Note'], widths: [95, 115, 80, 220], body: objs(v.history).map((h) => [when(h.at), str(h.byName), str(h.action), str(h.note)]) } },
                ],
            };
        },
    },
    work_order: {
        label: 'Maintenance work order', path: (org, id) => `${root(org)}/work_orders/${id}`,
        judge: (d) => judge(str(d.status), ['verified', 'closed'], { cancelled: 'Cancelled' }, 'Work not verified'), status: async (d) => ({ planning: 'In planning', plan_ready: 'Plan ready for release', released: 'Ready, waiting for a window', scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed, to be verified', verified: 'Verified', closed: 'Closed', cancelled: 'Cancelled' })[str(d.status)] ?? str(d.status),
        read: async (ctx, id) => {
            const v = await throughRoute(ctx, './maintenance', 'maintenanceRoutes', 'mnt/wo/get', { code: id }), s = o(v.safety), c = o(v.completion), f = o(v.verification);
            const approvals = [{ level: 'Released', role: 'Maintenance', name: str(v.releasedByName), at: str(v.releasedAt) }, { level: 'Completed', role: 'Performed by', name: str(c.completedByName), at: str(c.completedAt) }, { level: 'Verified', role: str(f.typeLabel) || 'Verifier', name: str(f.byName), at: str(f.at) }].filter((a) => a.at);
            const checked = approvals.find((a) => a.level === 'Verified');
            return {
                number: id, title: str(v.title), party: str(v.equipmentName) || str(v.assetName) || str(v.locationName), statusLabel: str(v.statusLabel) || str(v.status), approvals, finalApproval: checked ? { name: checked.name, role: checked.role, at: checked.at } : null,
                sections: [
                    { heading: 'Work', facts: [['Request', str(v.wrCode)], ['Type', str(v.workTypeLabel) || str(v.maintenanceTypeLabel)], ['Priority', str(v.priorityLabel)], ['Planned by', str(v.plannedByName)], ['Supervisor', str(v.supervisorName)], ['Assigned to', objs(v.assignees).map((a) => str(a.name)).join(', ')], ['Started', when(v.startedAt)], ['Description', str(v.description)]] },
                    { heading: 'Safety', facts: [['Risk', str(s.riskLabel)], ['Isolation needed', yes(s.isolation)], ['Hazards', strs(s.hazards)], ['Permits', strs(s.permits)], ['Protective equipment', strs(s.ppe)], ['Controls', str(s.controls)], ['Assessed by', str(s.assessedByName) ? `${str(s.assessedByName)}, ${when(s.assessedAt)}` : '']] },
                    { heading: 'Tasks', table: { head: ['No', 'Task', 'Discipline', 'Hours'], widths: [28, 330, 100, 52], right: [3], body: (objs(v.tasks).length ? objs(v.tasks) : objs(v.assessmentTasks)).map((t, i) => [String(i + 1), str(t.description) || str(t.name), str(t.disciplineLabel), n(t.hours) || n(t.estimatedHours) ? num(t.hours ?? t.estimatedHours, 2) : '']) } },
                    { heading: 'Parts used', table: { head: ['Part', 'Quantity', 'Unit'], widths: [360, 80, 70], right: [1], body: objs(v.sparesUsed).map((x) => [str(x.description) || str(x.name), num(x.qty), str(x.uom)]) } },
                    { heading: 'Result', facts: [['Findings', str(c.findings)], ['Cause', str(c.rootCauseLabel)], ['Solution', str(c.solutionLabel)], ['Outcome', str(c.outcomeLabel)], ['Downtime', n(c.actualDowntimeHours) ? `${num(c.actualDowntimeHours, 2)} h` : ''], ['Verification note', str(f.note)], ['Closing note', str(v.closeNote)]] },
                ],
            };
        },
    },
    safety_plan: {
        label: 'Equipment task safety plan', path: (org, id) => `${root(org)}/structure/${id}`, judge: () => FINAL, status: async () => '',
        live: async (orgId, id) => {
            const t = (await listDocs(`${root(orgId)}/equipment_task_register/${id}/tasks`)).filter((d) => d.data.active !== false), open = t.filter((d) => str(d.data.verificationStatus) !== 'verified' || n(d.data.verifiedRevision) !== n(d.data.version)).length;
            return t.length && !open ? { ...FINAL, statusLabel: `All ${t.length} tasks verified` } : { state: 'pending', mark: 'Not fully verified', statusLabel: t.length ? `${open} of ${t.length} tasks not verified` : 'No task recorded' };
        },
        read: async (ctx, id) => {
            const v = await throughRoute(ctx, './safEquipment', 'safEquipmentRoutes', 'saf/equipment-tasks/read', { workCenterId: id }), tasks = objs(v.tasks), hazards = new Map(objs(v.hazards).map((h) => [str(h.code), str(h.label)]));
            const approvals = (await Promise.all(tasks.filter((t) => str(t.verificationStatus) === 'verified').map(async (t) => ({ level: str(t.displayCode) || str(t.taskId), role: 'Safety verifier', name: await nameIn(str(t.assessmentVerifiedBy)), at: str(t.assessmentVerifiedAt) })))).filter((a) => a.at);
            return {
                number: id, title: str(v.equipmentName), party: '', statusLabel: (await DEFS.safety_plan.live!(ctx.orgId, id)).statusLabel, approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Tasks', table: { head: ['Task', 'Activity class', 'Permits', 'Assessed', 'Verified'], widths: [200, 80, 90, 70, 70], body: tasks.map((t) => [`${str(t.displayCode) || str(t.taskId)} ${str(t.name)}`, strs(t.classCodes), strs(t.permitCodes), when(t.assessmentCompletedAt).slice(0, 10), str(t.verificationStatus) === 'verified' ? when(t.assessmentVerifiedAt).slice(0, 10) : 'No']) } },
                    ...tasks.filter((t) => objs(t.rows).length).map((t) => ({ heading: `${str(t.displayCode) || str(t.taskId)} ${str(t.name)}`, table: { head: ['Hazard', 'Risk before', 'Controls', 'Risk after'], widths: [140, 70, 230, 70], body: objs(t.rows).map((r) => [hazards.get(str(r.hazard)) || str(r.hazard), str(o(r.before).band) || str(o(r.before).tolerability), Array.isArray(r.controls) ? (r.controls as unknown[]).map((x) => (typeof x === 'string' ? x : str(o(x).label) || str(o(x).code))).join(', ') : '', str(o(r.after).band) || str(o(r.after).tolerability)]) } })),
                ],
            };
        },
    },
    lockout: {
        label: 'Lockout program', path: (org, id) => `${root(org)}/structure/${id}`, judge: () => FINAL, status: async () => '',
        // The register is recorded by the assessor and has no separate approval, so a copy never claims one.
        live: async (orgId, id) => { const d = (await getDoc(`${root(orgId)}/equipment_energy_sources/${id}`))?.data; return { state: 'pending', mark: 'Recorded, not separately approved', statusLabel: d ? `Register version ${n(d.version)}, ${when(d.updatedAt)}` : 'Nothing recorded' }; },
        read: async (ctx, id) => {
            const v = await throughRoute(ctx, './safEquipment', 'safEquipmentRoutes', 'saf/equipment-energy/read', { workCenterId: id });
            return {
                number: id, title: str(v.equipmentName), party: '', statusLabel: (await DEFS.lockout.live!(ctx.orgId, id)).statusLabel, approvals: [], finalApproval: null,
                sections: [
                    { heading: 'Energy points', table: { head: ['Tag', 'Energy', 'State', 'Still missing'], widths: [90, 160, 80, 180], body: objs(v.items).map((x) => [str(x.tag) || 'Not tagged', str(x.label), str(x.status), Array.isArray(x.issues) ? x.issues.map(str).join('; ') : '']) } },
                    ...objs(v.items).filter((x) => Array.isArray(x.procedureSteps) && x.procedureSteps.length).map((x) => ({ heading: `${str(x.tag)} ${str(x.label)}`.trim(), text: [...(x.procedureSteps as unknown[]).map((q, i) => `${i + 1}. ${str(q)}`), str(x.verification) ? `Check zero energy: ${str(x.verification)}` : ''].filter(Boolean).join('\n') })),
                ],
            };
        },
    },
    form_record: {
        label: 'Digital form', path: (org, id) => `${root(org)}/drkms_form_records/${id}`, judge: () => FINAL, status: async () => '',
        live: async (orgId, id) => {
            const p = `${root(orgId)}/drkms_form_records/${id}`, d = (await getDoc(p))?.data, s = await listDocs(`${p}/signatures`), left = s.filter((x) => str(x.data.status) !== 'signed').length, reviewed = str(d?.status) === 'technical_reviewed';
            return reviewed && s.length && !left ? { ...FINAL, statusLabel: `Reviewed and signed by ${s.length}` } : { state: 'pending', mark: reviewed ? 'Signatures missing' : 'Not reviewed', statusLabel: reviewed ? `${left || 'No'} signature(s) ${left ? 'missing' : 'asked for'}` : 'Draft or in review' };
        },
        read: async (ctx, id) => {
            const h = await throughRoute(ctx, './drkmsForms', 'drkmsFormRoutes', 'drkms/forms/records/history', { recordId: id }), d = (await getDoc(`${root(ctx.orgId)}/drkms_form_records/${id}`))?.data ?? {}, t = (await getDoc(`${root(ctx.orgId)}/drkms_form_templates/${str(d.templateId)}`))?.data ?? {};
            const values = o(d.values), approvals: PaperApproval[] = [];
            if (str(d.status) === 'technical_reviewed') approvals.push({ level: 'Reviewed', role: 'Technical reviewer', name: await nameIn(str(d.reviewedBy)), at: str(d.reviewedAt) });
            for (const s of objs(h.signatures)) if (str(s.status) === 'signed') approvals.push({ level: 'Signed', role: str(s.label), name: await nameIn(str(s.signerUid)), at: str(s.signedAt) });
            return {
                number: id, title: str(d.templateTitle) || str(t.title), party: '', statusLabel: (await DEFS.form_record.live!(ctx.orgId, id)).statusLabel, approvals, finalApproval: last(approvals),
                sections: [{ heading: 'Form', facts: [['Filled in by', await nameIn(str(d.createdBy))], ['Submitted', when(d.submittedAt)], ...objs(t.fields).filter((f) => { const w = o(f.visibleWhen); return !str(w.fieldCode) || values[str(w.fieldCode)] === w.equals; }).map((f): [string, string] => [str(f.label), values[str(f.code)] === true ? 'Yes' : values[str(f.code)] === false ? 'No' : str(values[str(f.code)]) || '(not completed)'])] }],
            };
        },
    },
} satisfies Record<string, KindDef>);

/** The controlled purchase documents share one shape, so one definition serves all nine. */
async function controlDef(kind: string): Promise<KindDef | null> {
    const { KINDS, kindPath } = await import('./purchaseDocs');
    const k = KINDS[kind as keyof typeof KINDS];
    if (!k) return null;
    return {
        ...control(kind), label: k.name, path: (org, id) => kindPath(org, kind as never, id), status: async (d) => k.status[str(d.status)] ?? str(d.status),
        judge: (d) => { const s = str(d.status), paid = kind === 'advance' && s === 'approved'; return paid ? FINAL : judge(s, k.good, { ...Object.fromEntries(k.bad.map((b) => [b, k.status[b] ?? 'Rejected'])), withdrawn: 'Withdrawn' }, kind === 'inspection' ? 'Not inspected' : 'Not approved'); },
        read: async (ctx, id) => {
            const { purchaseDocRoutes } = await import('./purchaseDocs');
            const v = await runAs(ctx, purchaseDocRoutes['POST /api/org/procurement/control/get'], { kind, id }), cur = str(v.currency), approvals = steps(v.steps);
            const raw = (await getDoc(kindPath(ctx.orgId, kind as never, id)))?.data ?? {};
            if (kind === 'inspection' && str(raw.inspectedByName)) approvals.push({ level: 'Inspected', role: 'Quality inspector', name: str(raw.inspectedByName), at: str(raw.inspectedAt) || str(raw.updatedAt) });
            if (kind === 'unit' && str(raw.decidedByName) && str(raw.status) === 'approved') approvals.push({ level: 'Approved', role: 'Second person', name: str(raw.decidedByName), at: str(raw.decidedAt) || str(raw.updatedAt) });
            return {
                number: id, title: str(v.title), party: str(v.party), statusLabel: str(v.statusLabel), approvals, finalApproval: last(approvals),
                sections: [
                    { heading: 'Request', facts: [['Asked by', `${str(v.createdByName)}, ${when(v.createdAt)}`], ['Order', str(v.poId)], ['Amount', n(v.amount) ? money(v.amount, cur) : ''], ...objs(v.facts).map((f): [string, string] => [str(f.label), str(f.value)]), ['Reason', str(v.reason)], ...(str(v.rejectReason) ? [['Refused because', str(v.rejectReason)] as [string, string]] : []), ...(Array.isArray(v.journals) && v.journals.length ? [['Journals', v.journals.map(str).join(', ')] as [string, string]] : [])] },
                    { heading: 'Lines', table: { head: ['No', 'Item', 'Quantity', 'Detail'], widths: [30, 230, 90, 150], body: objs(v.lines).map((l) => [str(l.no), str(l.itemName) || str(l.item) || str(l.requirement) || str(l.description), n(l.qty) || n(l.quantity) ? `${num(l.qty ?? l.quantity)} ${str(l.unit)}` : '', [n(l.accepted) || n(l.rejected) ? `Accepted ${num(l.accepted)}, refused ${num(l.rejected)}` : '', str(l.note)].filter(Boolean).join('. ')]) } },
                ],
            };
        },
    };
}
/** Kind of document -> the name shown to people. */
// Printed from the project itself (prjPlanPaper.ts), with the rights of the project.
DEFS.project_plan = {
    label: 'Project plan', path: (org, id) => `${root(org)}/prj_projects/${id}`,
    judge: (d) => (d.testRecord === true ? { state: 'pending', mark: 'TEST: not a real project' } : ['cancelled', 'rejected'].includes(str(d.status)) ? { state: 'void', mark: 'Project stopped' } : isObj(d.plan) ? FINAL : { state: 'pending', mark: 'Draft, not approved' }),
    status: async (d) => (['cancelled', 'rejected'].includes(str(d.status)) ? 'Project stopped' : isObj(d.plan) ? `In force, version ${Number(o(d.plan).rev) || 1}` : 'Not in force'),
    read: async () => { throw new HttpError(409, 'Open the phase plan of the project to download it.'); },
};
export const COPY_KINDS: Record<string, string> = {
    ...Object.fromEntries(Object.entries(DEFS).map(([k, d]) => [k, d.label])),
    emergency: 'Emergency purchase', budget: 'Budget request', inspection: 'Goods inspection', unit: 'Unit conversion', return: 'Return to supplier', credit: 'Supplier credit note', advance: 'Supplier advance', voucher: 'Petty cash request', topup: 'Petty cash top-up',
};
const defOf = async (kind: string) => (Object.prototype.hasOwnProperty.call(DEFS, kind) ? DEFS[kind] : await controlDef(kind));

export async function readPaper(ctx: OrgContext, kind: string, id: string): Promise<Paper> {
    const def = Object.prototype.hasOwnProperty.call(COPY_KINDS, kind) && /^[A-Za-z0-9_-]{3,60}$/.test(id) ? await defOf(kind) : null;
    if (!def) throw new HttpError(404, 'Document not found.');
    // The route decides first whether this person may read it; only then is its state taken from the record.
    const view = await def.read(ctx, id);
    let doc = await getDoc(def.path(ctx.orgId, id));
    if (!doc && kind === 'order') { const { resolvePo } = await import('./purchaseOrders'); doc = await resolvePo(ctx.orgId, id); }
    if (!doc) throw new HttpError(404, 'Document not found.');
    const st: State = def.live ? await def.live(ctx.orgId, doc.id) : def.judge(doc.data, doc.id);
    if (doc.data.testRecord === true) return { ...view, kindLabel: def.label, state: 'pending', mark: 'TEST: not a real purchase' };
    return { ...view, kindLabel: def.label, ...(st.state === 'final' && !view.finalApproval ? { state: 'pending', mark: 'No approval on record' } : { state: st.state, mark: st.mark }) };
}
/** The order as its supplier may see it: no internal approver names beyond the final approval, budgets or cost centers. */
export function supplierPaper(order: Doc, orgCurrency: string): Paper {
    const d = order.data, st = orderJudge(d), all = steps(o(d.approval).steps), end = last(all);
    return { kindLabel: 'Purchase order', number: str(d.number) || order.id, title: '', party: str(d.vendorName), statusLabel: st.state === 'final' ? 'Approved, in force' : st.mark, ...st, approvals: end ? [{ level: 'Final', role: end.role, name: end.name, at: end.at }] : [], finalApproval: end, sections: orderSections({ ...d, baseTotal: 0, contractRef: str(d.contractRef) }, true, orgCurrency) };
}
/** Where the document stands today, for someone checking an older print. */
export async function liveState(orgId: string, kind: string, id: string): Promise<{ statusLabel: string; state: string; mark: string; replacedBy: string }> {
    const def = await defOf(kind), doc = def ? await getDoc(def.path(orgId, id)) : null;
    if (!def || !doc) return { statusLabel: 'Not found any more', state: 'void', mark: 'Not found', replacedBy: '' };
    if (def.live) return { replacedBy: '', ...(await def.live(orgId, id)) };
    return { statusLabel: await def.status(doc.data), ...def.judge(doc.data, id), replacedBy: str(doc.data.supersededBy) || str(doc.data.nextVersion) };
}
