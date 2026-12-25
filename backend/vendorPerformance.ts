import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { can } from './procurementSetup';
import { lensOf } from './currencyView';
import { PO_STATUS, baseOf, verOf } from './purchaseOrders';
import { dayDiff, isoDay, lineDelivery, orderDateOf, periodOf } from './vendorPerformanceModel';
import { jobsPath, planOf, sheetsPath, JOB_STATUS, SHEET_STATUS } from './serviceOrders';
import { termsPath } from './serviceTerms';
import { settingsPath } from './vendorOnboarding';
import { vendorsPath } from './vendors';
import { closingPassed } from './quotations';
import { KPI_KEYS, addMeasure, readRules, ruleProblems, scoreOf, type KpiKey, type Measure, type ScoreRules } from '../src/shared/supplierScore';

// ---------------------------------------------------------------------------
// One view of a supplier: how well it performs, and everything done with it, open and finished.
//
//   vendors/performance          the measures of one supplier in a period, against the period before
//   vendors/performance/all      every supplier side by side
//   vendors/engagement           quotations, orders, jobs, hours, invoices, payments, returns, agreements ... in one list
//   vendors/performance/rules    targets, weights and bands (procurement_setup/vendor_performance)
//
// Only reads the records the other modules keep. The score informs people; no purchase is awarded or refused by it.
// Test records never count. What a person may not open elsewhere is left out here too.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const today = () => nowIso().slice(0, 10);
const PLACED = ['open', 'sent', 'partial', 'full'];
const need = (ctx: OrgContext) => { if (!can(ctx, 'PRC.vendors.view') && !can(ctx, 'PRC.vendors.manage') && !can(ctx, 'PRC.vendors.approve')) throw new HttpError(403, 'You do not have permission to view vendors.'); };
export async function rulesOf(orgId: string): Promise<ScoreRules> { return readRules((await getDoc(settingsPath(orgId)))?.data); }

interface Books { orders: Doc[]; cases: Doc[]; invoices: Doc[]; returns: Doc[]; evals: Doc[]; jobs: Doc[]; sheets: Doc[] }
export async function booksOf(orgId: string): Promise<Books> {
    const at = (c: string) => listDocs(`organizations/${orgId}/${c}`), real = (l: Doc[]) => l.filter((d) => d.data.testRecord !== true);
    const [orders, cases, invoices, returns, evals, jobs, sheets] = await Promise.all([at('procurement_orders'), at('procurement_quotations'), at('ap_invoices'), at('supplier_returns'), at('srm_evaluations'), listDocs(jobsPath(orgId)), listDocs(sheetsPath(orgId))]);
    return { orders: real(orders), cases: real(cases), invoices: real(invoices), returns: real(returns), evals, jobs: real(jobs), sheets: real(sheets) };
}
/** The measures of every supplier in a period. A record counts on the day it happened. */
export function measuresOf(b: Books, from: string, to: string, r: ScoreRules, day: string): Map<string, Record<KpiKey, Measure>> {
    const out = new Map<string, Record<KpiKey, Measure>>(), inside = (d: string) => !!d && (!from || d >= from) && (!to || d <= to);
    const of = (id: string) => { let m = out.get(id); if (!m) out.set(id, m = Object.fromEntries(KPI_KEYS.map((k) => [k, { good: 0, of: 0, count: 0 }])) as Record<KpiKey, Measure>); return m; };
    for (const p of b.orders) {
        const d = p.data, id = str(d.vendorId);
        if (!id || !PLACED.includes(str(d.status))) continue;
        for (const l of objs(d.lines)) {
            if (planOf(d)) continue; // work on a rate card is judged by its service levels
            const x = lineDelivery(d, l, day), due = x.verdict === 'overdue' ? (x.promiseOn < day ? x.promiseOn : '') : x.promiseOn;
            if (['on_time', 'late', 'overdue'].includes(x.verdict) && inside(due)) addMeasure(of(id).delivery, x.verdict === 'on_time' ? 1 : 0, 1);
        }
        for (const dv of objs(d.deliveries)) {
            if (!inside(isoDay(dv.date) || isoDay(dv.at)) || str(dv.kind) === 'service') continue;
            const refused = objs(o(dv.inspection).rejected);
            for (const l of objs(dv.lines)) { const q = num(l.qty), bad = Math.min(q, num(refused.find((y) => num(y.no) === num(l.no))?.qty) + b.returns.filter((x) => str(x.data.poId) === p.id && str(x.data.status) !== 'rejected' && str(x.data.status) !== 'cancelled' && str(x.data.deliveryId) === str(dv.id) && !objs(o(dv.inspection).rejected).length).flatMap((x) => objs(x.data.lines)).filter((y) => num(y.no) === num(l.no)).reduce((s, y) => s + num(y.qty), 0)); if (q > 0) addMeasure(of(id).quality, 1 - bad / q, 1); }
        }
        for (const x of objs(d.receipts)) if (inside(isoDay(x.decidedAt)) && ['accepted', 'rejected'].includes(str(x.status))) addMeasure(of(id).invoices, str(x.status) === 'accepted' ? 1 : 0, 1);
        const sent = isoDay(d.sentAt);
        if (sent && inside(sent)) { const ack = isoDay(o(d.ack).at), waited = dayDiff(sent, ack || day); if (ack || waited > r.confirmDays) addMeasure(of(id).confirm, ack && waited <= r.confirmDays ? 1 : 0, 1); }
    }
    for (const c of b.cases) for (const i of objs(c.data.invites)) {
        const at = isoDay(i.invitedAt) || isoDay(i.at), id = str(i.vendorId), quoted = objs(c.data.quotes).some((q) => str(q.vendorId) === id), over = quoted || str(i.status) === 'declined' || str(c.data.status) === 'recommended' || closingPassed(c.data);
        if (id && at && inside(at) && over && str(c.data.status) !== 'cancelled') addMeasure(of(id).quotes, quoted || str(i.status) === 'declined' ? 1 : 0, 1);
    }
    for (const i of b.invoices) { const id = str(i.data.vendorId), at = isoDay(i.data.createdAt), s = str(i.data.status); if (id && inside(at) && !['draft', 'cancelled'].includes(s)) addMeasure(of(id).invoices, s === 'rejected' ? 0 : 1, 1); }
    for (const j of b.jobs) {
        const d = j.data, id = str(d.vendorId);
        if (str(d.status) !== 'closed' || !inside(isoDay(d.closedAt))) continue;
        const agreed = num(d.levelsAgreed), missed = Array.isArray(d.missed) ? d.missed.length : 0;
        if (agreed) addMeasure(of(id).levels, d.excused === true ? agreed : agreed - missed, agreed);
        if (num(d.quality)) addMeasure(of(id).quality, num(d.quality) / 5, 1);
    }
    for (const t of b.sheets) { const claimed = num(o(t.data.claimed).total); if (claimed > 0 && ['confirmed', 'returned'].includes(str(t.data.status)) && inside(isoDay(t.data.decidedAt))) addMeasure(of(str(t.data.vendorId)).hours, str(t.data.status) === 'confirmed' ? num(o(t.data.priced).total) : 0, claimed); }
    const last = new Map<string, Doc>();
    for (const e of b.evals) if (typeof e.data.finalScore === 'number' && inside(isoDay(e.data.approvedAt) || isoDay(e.data.windowEnd))) { const id = str(e.data.vendorId), old = last.get(id); if (!old || str(old.data.windowEnd) < str(e.data.windowEnd)) last.set(id, e); }
    for (const [id, e] of last) addMeasure(of(id).evaluation, num(e.data.finalScore), 100);
    return out;
}
export const noMeasures = () => Object.fromEntries(KPI_KEYS.map((k) => [k, { good: 0, of: 0, count: 0 }])) as Record<KpiKey, Measure>;
function periodIn(ctx: OrgContext) { const p = periodOf(str(ctx.body.period) || '365d', str(ctx.body.from), str(ctx.body.to), today()); if ('error' in p) throw new HttpError(400, p.error); return p; }
async function vendorAt(ctx: OrgContext) { need(ctx); const v = /^VND\d{6}$/.test(str(ctx.body.id)) ? await getDoc(`${vendorsPath(ctx.orgId)}/${str(ctx.body.id)}`) : null; if (!v || ['draft', 'cancelled'].includes(str(v.data.status))) throw new HttpError(404, 'Supplier not found.'); return v; }

const TOPICS: Record<string, string> = { quotation: 'Quotation', order: 'Purchase order', job: 'Service job', hours: 'Hours', invoice: 'Invoice', payment: 'Payment', return: 'Return', agreement: 'Purchase agreement', terms: 'Service terms', evaluation: 'Evaluation', document: 'Document', status: 'Registration' };

export const vendorPerformanceRoutes = {
    'POST /api/org/procurement/vendors/performance': [
        orgRoute('org.procurement.vendors.performance', 'PRC.vendors.view', async (ctx) => {
            const v = await vendorAt(ctx), p = periodIn(ctx), r = await rulesOf(ctx.orgId), b = await booksOf(ctx.orgId), day = today();
            const now = scoreOf(measuresOf(b, p.from, p.to, r, day).get(v.id) ?? noMeasures(), r), before = p.prevFrom ? scoreOf(measuresOf(b, p.prevFrom, p.prevTo, r, p.prevTo).get(v.id) ?? noMeasures(), r) : null;
            // Six steps back, each as long as a month, to show the direction.
            const trend = Array.from({ length: 6 }, (_, i) => { const at = new Date(`${day.slice(0, 7)}-01T00:00:00Z`); at.setUTCMonth(at.getUTCMonth() - (5 - i)); const from = at.toISOString().slice(0, 10), end = new Date(at); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0); const to = end.toISOString().slice(0, 10) > day ? day : end.toISOString().slice(0, 10); return { month: from.slice(0, 7), score: scoreOf(measuresOf(b, from, to, r, to).get(v.id) ?? noMeasures(), r).score }; });
            await record(ctx, 'org.procurement.vendor.performance.view', v.id, p.label);
            return { period: p, score: now, before: before ? { score: before.score, kpis: Object.fromEntries(before.kpis.map((k) => [k.key, k.pct])) } : null, trend, bands: { good: r.good, watch: r.watch }, confirmDays: r.confirmDays };
        }),
    ],
    'POST /api/org/procurement/vendors/performance/all': [
        orgRoute('org.procurement.vendors.performance.all', 'PRC.vendors.view', async (ctx) => {
            need(ctx);
            const p = periodIn(ctx), r = await rulesOf(ctx.orgId), [b, vendors, lens] = await Promise.all([booksOf(ctx.orgId), listDocs(vendorsPath(ctx.orgId)), lensOf(ctx)]), day = today(), own = str(ctx.org.data.currencyCode), m = measuresOf(b, p.from, p.to, r, day), prev = p.prevFrom ? measuresOf(b, p.prevFrom, p.prevTo, r, p.prevTo) : null;
            const money = can(ctx, 'PRC.po.view') || can(ctx, 'PRC.po.manage') || can(ctx, 'PRC.po.approve');
            const items = vendors.filter((v) => ['approved', 'suspended'].includes(str(v.data.status)) && v.data.testRecord !== true).map((v) => {
                const s = scoreOf(m.get(v.id) ?? noMeasures(), r), was = prev ? scoreOf(prev.get(v.id) ?? noMeasures(), r).score : null, mine = b.orders.filter((x) => str(x.data.vendorId) === v.id && PLACED.includes(str(x.data.status)) && (!p.from || orderDateOf(x.data) >= p.from) && (!p.to || orderDateOf(x.data) <= p.to));
                return { id: v.id, name: str(v.data.legalName), status: str(v.data.status), classLabel: str(v.data.classLabel), riskLabel: str(v.data.riskLabel), score: s.score, band: s.band, measured: s.measured, before: was, change: s.score !== null && was !== null ? Math.round((s.score - was) * 10) / 10 : null, ...Object.fromEntries(s.kpis.map((k) => [k.key, k.pct])), orders: mine.length, value: money ? Math.round(mine.reduce((t, x) => t + (lens.to(num(x.data.grandTotal) || num(x.data.total), str(x.data.currency) || own, orderDateOf(x.data)) ?? 0), 0)) : null };
            }).sort((a, x) => (x.score ?? -1) - (a.score ?? -1));
            await record(ctx, 'org.procurement.vendor.performance.list', '', `${items.length} supplier(s), ${p.label}`);
            return { period: p, items, rules: r, currency: lens.currency, can: { rules: can(ctx, 'PRC.setup.manage') } };
        }),
    ],
    'POST /api/org/procurement/vendors/performance/rules': [
        orgRoute('org.procurement.vendors.performance.rules', 'PRC.setup.manage', async (ctx) => {
            const b = ctx.body, bad = ruleProblems(b), reason = str(b.reason).trim().slice(0, 300);
            if (bad.length) throw new HttpError(400, `Check: ${bad.join('; ')}.`);
            if (reason.length < 10) throw new HttpError(400, 'Say why the rules change (at least 10 characters).');
            const path = settingsPath(ctx.orgId), old = await getDoc(path), next = readRules(b), at = nowIso();
            if (!(await writeDoc(path, { ...(old?.data ?? {}), ...next, updatedBy: ctx.uid, updatedAt: at, history: [...objs(old?.data.history), { at, by: ctx.uid, reason, from: old ? readRules(old.data) : null }].slice(-40) } as unknown as Doc['data'], old ? { updateTime: old.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else just changed these rules. Load them again.');
            await record(ctx, 'org.procurement.vendor.performance.rules', '', reason);
            return { ok: true };
        }),
    ],
    // Everything done with one supplier, newest first. `open` tells what still needs something from somebody.
    'POST /api/org/procurement/vendors/engagement': [
        orgRoute('org.procurement.vendors.engagement', 'PRC.vendors.view', async (ctx) => {
            const v = await vendorAt(ctx), at = (c: string) => listDocs(`organizations/${ctx.orgId}/${c}`), mine = (l: Doc[]) => l.filter((d) => str(d.data.vendorId) === v.id), day = today();
            const money = can(ctx, 'PRC.po.view') || can(ctx, 'PRC.po.manage') || can(ctx, 'PRC.po.approve'), ap = can(ctx, 'FIN.ap.view'), rows: Obj[] = [];
            const add = (topic: string, id: string, d: Obj, date: string, title: string, status: string, open: boolean, x: { waits?: string; amount?: number; currency?: string; due?: string; link?: string } = {}) => rows.push({ key: `${topic}|${id}`, topic, topicLabel: TOPICS[topic], id, date: isoDay(date), title, status, open, waits: open ? x.waits ?? '' : '', amount: x.amount ?? null, currency: x.currency ?? '', due: isoDay(x.due), late: open && !!isoDay(x.due) && isoDay(x.due) < day, link: x.link ?? '', test: d.testRecord === true });
            const [cases, orders, jobs, sheets, invoices, payments, returns, agreements, terms, evals] = await Promise.all([can(ctx, 'PRC.quotes.view') ? at('procurement_quotations') : [], money ? at('procurement_orders') : [], money ? listDocs(jobsPath(ctx.orgId)) : [], money ? listDocs(sheetsPath(ctx.orgId)) : [], ap ? at('ap_invoices') : [], ap ? at('ap_payments') : [], money ? at('supplier_returns') : [], can(ctx, 'PRC.agreements.view') ? at('purchase_agreements') : [], money || can(ctx, 'PRC.vendors.sla') ? listDocs(termsPath(ctx.orgId)) : [], can(ctx, 'PRC.srm.view') ? at('srm_evaluations') : []]);
            for (const c of cases) { const i = objs(c.data.invites).find((x) => str(x.vendorId) === v.id); if (!i) continue; const q = objs(c.data.quotes).find((x) => str(x.vendorId) === v.id), won = str(o(c.data.recommendation).quoteId) === str(q?.id) && !!q, over = ['recommended', 'cancelled', 'closed'].includes(str(c.data.status)); add('quotation', c.id, c.data, str(i.invitedAt) || str(i.at) || str(c.data.createdAt), str(c.data.title) || str(c.data.number) || c.id, str(c.data.status) === 'cancelled' ? 'Cancelled' : over ? (won ? 'Chosen' : q ? 'Not chosen' : 'No quotation') : q ? 'Quoted' : str(i.status) === 'declined' ? 'Declined' : 'Invited', !over && str(i.status) !== 'declined', { waits: q ? 'Our decision' : 'The supplier', due: q ? '' : str(o(c.data.review).closingAt), link: `procurement_quotations/${c.id}` }); }
            // One row for each order: the version in force, or the newest when none is.
            const byBase = new Map<string, Doc[]>();
            for (const p of mine(orders)) if (!['draft', 'validated'].includes(str(p.data.status))) byBase.set(baseOf(p.id), [...(byBase.get(baseOf(p.id)) ?? []), p]);
            for (const list of byBase.values()) { list.sort((a, b) => verOf(b.id) - verOf(a.id)); const p = list.find((x) => PLACED.includes(str(x.data.status))) ?? list[0], d = p.data, s = str(d.status), pl = planOf(d), due = objs(d.lines).map((l) => lineDelivery(d, l, day)).filter((l) => !l.complete).map((l) => l.promiseOn).filter(Boolean).sort()[0] ?? '', value = num(d.grandTotal) || num(d.total), unpaid = s === 'full' && num(d.baseTotal) > 0 && num(d.paid) < num(d.baseTotal) - 0.01; add('order', p.id, d, orderDateOf(d), pl ? `${pl.kind === 'framework' ? 'Framework order' : 'Service order'}: ${pl.termsTitle}` : objs(d.lines).map((l) => str(l.itemName) || str(l.requirement)).slice(0, 2).join(', '), unpaid ? 'Delivered, not fully paid' : PO_STATUS[s] ?? s, ['pending_approval', 'open', 'sent', 'partial'].includes(s) || unpaid, { waits: s === 'pending_approval' ? 'Approval' : s === 'open' ? 'Sending' : unpaid ? 'Payment' : 'The supplier', amount: value, currency: str(d.currency), due, link: `procurement_orders/${p.id}` }); }
            for (const j of mine(jobs)) { const d = j.data, s = str(d.status), n = Array.isArray(d.missed) ? d.missed.length : 0; add('job', j.id, d, str(d.createdAt), str(d.title), s === 'closed' ? (d.excused === true ? 'Closed, miss excused' : n ? `Closed, ${n} level(s) missed` : 'Closed, levels met') : JOB_STATUS[s] ?? s, ['released', 'finished'].includes(s), { waits: s === 'finished' ? str(d.supervisorName) : 'The supplier', amount: num(d.limitValue), currency: str(d.currency), due: str(d.neededBy), link: `service_jobs/${j.id}` }); }
            for (const t of mine(sheets)) add('hours', t.id, t.data, str(t.data.createdAt), str(t.data.jobTitle), SHEET_STATUS[str(t.data.status)] ?? str(t.data.status), str(t.data.status) === 'submitted', { waits: 'Our confirmation', amount: num(o(t.data.priced).total), currency: str(t.data.currency), link: `service_jobs/${str(t.data.jobId)}` });
            for (const i of mine(invoices)) { const s = str(i.data.status); add('invoice', i.id, i.data, str(i.data.supplierInvoiceDate) || str(i.data.date) || str(i.data.createdAt), str(i.data.supplierInvoiceNo) || i.id, num(i.data.outstanding) > 0 && s === 'posted' ? 'Waits for payment' : s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), !['paid', 'cancelled', 'rejected'].includes(s) && !(s === 'posted' && num(i.data.outstanding) <= 0), { waits: s === 'posted' ? 'Payment' : 'Approval', amount: num(i.data.amount), currency: str(i.data.currency), due: str(i.data.dueDate) }); }
            for (const x of mine(payments)) { const s = str(x.data.status); add('payment', x.id, x.data, str(x.data.paidOn) || str(x.data.date) || str(x.data.createdAt), x.id, s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), ['draft', 'pending_approval', 'approved'].includes(s), { waits: 'Approval', amount: num(x.data.amount), currency: str(x.data.currency) }); }
            for (const x of mine(returns)) { const s = str(x.data.status); add('return', x.id, x.data, str(x.data.createdAt), str(x.data.reason).slice(0, 120) || x.id, s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), ['draft', 'pending_approval', 'approved'].includes(s), { waits: s === 'approved' ? 'Dispatch' : 'Approval', amount: num(x.data.amount), currency: str(x.data.currency) }); }
            for (const x of mine(agreements)) { const s = str(x.data.status); add('agreement', x.id, x.data, str(x.data.startDate) || str(x.data.createdAt), str(x.data.title) || str(x.data.number) || x.id, s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), !['expired', 'terminated', 'cancelled', 'rejected', 'active', 'scheduled'].includes(s), { waits: 'Our decision', due: str(x.data.endDate), link: `procurement_agreements/${x.id}` }); }
            for (const x of mine(terms)) { const s = str(x.data.status); add('terms', x.id, x.data, str(x.data.validFrom) || str(x.data.createdAt), str(x.data.title), s === 'approved' ? (str(x.data.validTo) < day ? 'Ended' : `In force until ${str(x.data.validTo)}`) : s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), ['draft', 'pending_approval', 'returned'].includes(s), { waits: s === 'pending_approval' ? 'Approval' : 'Preparation' }); }
            for (const x of mine(evals)) { const s = str(x.data.status); add('evaluation', x.id, x.data, str(x.data.windowEnd) || str(x.data.createdAt), `${str(x.data.number) || x.id}, ${str(x.data.legalEntityName)}`, typeof x.data.finalScore === 'number' ? `Score ${num(x.data.finalScore)}` : s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), typeof x.data.finalScore !== 'number', { waits: 'Our evaluators' }); }
            for (const x of objs(v.data.renewals)) { const s = str(x.status); add('document', str(x.id), {}, str(x.askedAt), str(x.typeName), { asked: 'Asked', received: 'To be checked', returned: 'Sent back', accepted: 'Accepted' }[s] ?? s, s !== 'accepted', { waits: s === 'received' ? 'Our check' : 'The supplier', due: str(x.oldExpiry) }); }
            for (const [i, h] of objs(v.data.history).entries()) if (['approved', 'suspended', 'reinstated', 'reopened', 'rejected', 'submitted', 'bank details verified', 'invited'].includes(str(h.action))) add('status', `${i + 1}`, {}, str(h.at), str(h.note) || str(h.byName), str(h.action).replace(/^./, (c) => c.toUpperCase()), false);
            rows.sort((a, b) => str(b.date).localeCompare(str(a.date)));
            await record(ctx, 'org.procurement.vendor.engagement.view', v.id, `${rows.length} record(s)`);
            return { items: rows.slice(0, 3000), truncated: rows.length > 3000, sees: { orders: money, payables: ap }, counts: { open: rows.filter((x) => x.open).length, late: rows.filter((x) => x.late).length, done: rows.filter((x) => !x.open).length } };
        }),
    ],
};
