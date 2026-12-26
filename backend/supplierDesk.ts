import { isTest, mailTo } from './testRecords';
import { randomBytes } from 'node:crypto';
import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc, type RequestMeta } from './core';
import { orgRoute, publicRoute, runAs, type OrgContext } from './guards';
import { audit } from './audit';
import { record } from './org';
import { can } from './procurementSetup';
import { bypass } from './testModeCore';
import { daysUntil, pricesEnd, versionDiff } from '../src/shared/purchaseTiming';
import { baseOf, casesPath, cleanText, esc, loadPo, mailerReady, mutate, nameOfUser, oneLine, ordersPath, purchaseOrderRoutes, recallForPrice, reqsPath, versionsOf, verOf } from './purchaseOrders';
import { vendorsPath } from './vendors';
import { sendSupplierEmail } from './supplierQuote';
import { conductPath, saveAnswers, signCode, signedNow } from './supplierConduct';
import { CONDUCT, QUESTIONS } from '../src/shared/supplierConduct';
import { portalLinkLives } from './supplierPortal';
import { issueCode, linkOf, maskEmail, needSession, newToken, openSession, publicBase } from './supplierAccess';

// ---------------------------------------------------------------------------
// The supplier's own page, opened by a secure link and a one-time code. No MEMS account.
//
//   supplier_desk_links/{sha256 of the token}   kind 'order': one order, whatever its version; kind 'price': one quotation
//
// Order: the page always shows the version in force, what changed since the version before, and earlier versions marked
// as replaced. The supplier confirms the version it read; a confirmation of a replaced version is refused.
// Price: before prices end the supplier keeps them to a later date in one step, so approvals already given stand. A new
// price never enters an order by itself: the requisition is revised, confirmed by the requester and approved again.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const LINKS = 'supplier_desk_links';
const DEAD = 'This link is not valid any more. Ask the buyer for a new one.';
const today = () => new Date().toISOString().slice(0, 10);
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const orgName = (org: Doc) => str(o(org.data.branding).displayName) || str(org.data.name) || str(org.data.legalName) || 'The buyer';
const page = (body: string) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:600px">${body}</div>`;
const button = (url: string, label: string) => `<p><a href="${esc(url)}" style="display:inline-block;background:#0f766e;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">${esc(label)}</a></p><p style="color:#555;font-size:13px">The link is for your company only. We send a one-time code to this address when you open it.</p>`;
const LIVE = ['open', 'sent', 'partial', 'full'];

// ----- Links -----

async function makeLink(orgId: string, vendorId: string, what: { kind: 'order'; base: string } | { kind: 'price'; caseId: string } | { kind: 'conduct' | 'onboard' | 'renew' }, by: string, testTo = ''): Promise<{ id: string; url: string }> {
    const base = publicBase();
    if (!base) throw new HttpError(409, 'The public address of MEMS is not configured on the server, so links cannot be sent.');
    const { token, id } = newToken();
    if (!(await writeDoc(`${LINKS}/${id}`, { orgId, vendorId, ...what, status: 'active', ...(testTo ? { testTo } : {}), createdBy: by, createdAt: nowIso() }, { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
    return { id, url: `${base}#/supplier/${token}` };
}
/** The secure order link for an email; the caller deletes it when the email could not be sent. */
export async function orderLink(orgId: string, order: Obj, id: string, by: string) {
    const link = await makeLink(orgId, str(order.vendorId), { kind: 'order', base: baseOf(id) }, by, isTest(order) ? str(order.testTo) : '');
    return { ...link, html: button(link.url, 'Open and confirm the order'), drop: () => deleteDoc(`${LINKS}/${link.id}`) };
}
/** A link of any other kind, emailed at once. `to` fixes the address that gets the one-time code. */
export async function sendDeskLink(org: Doc, vendor: Doc, kind: 'onboard' | 'renew', by: string, m: { to?: string; expiresAt?: string; subject: string; text: string; label: string }): Promise<{ id: string; to: string; expiresAt: string }> {
    const to = m.to || mailTo(vendor.data, str(o(vendor.data.contact).email));
    if (!to) throw new HttpError(409, 'The supplier has no contact email on record.');
    const link = await makeLink(org.id, vendor.id, { kind }, by, to), expiresAt = m.expiresAt ?? new Date(Date.now() + 45 * 86_400_000).toISOString();
    try {
        await writeDoc(`${LINKS}/${link.id}`, { ...(await getDoc(`${LINKS}/${link.id}`))!.data, expiresAt });
        await sendSupplierEmail(to, `${m.subject}, ${orgName(org)}`, page(`<p>Dear ${esc(str(o(vendor.data.contact).name) || str(vendor.data.legalName))},</p><p>${esc(orgName(org))} ${esc(m.text)}</p>${button(link.url, m.label)}`));
    } catch (e) { await deleteDoc(`${LINKS}/${link.id}`); throw e; }
    return { id: link.id, to: maskEmail(to), expiresAt };
}
/** The page where a supplier signs the code of conduct and answers the questions asked for its risk. */
export async function sendConductLink(org: Doc, vendor: Doc, by: string, ask: boolean, old: string): Promise<{ id: string; to: string }> {
    const to = str(o(vendor.data.contact).email);
    if (!to) throw new HttpError(409, 'The supplier has no contact email on record. Record a signed paper copy instead.');
    const link = await makeLink(org.id, vendor.id, { kind: 'conduct' }, by);
    try {
        await sendSupplierEmail(to, `Supplier code of conduct of ${orgName(org)}`, page(`<p>Dear ${esc(str(vendor.data.legalName))},</p><p>${esc(orgName(org))} buys only from suppliers that sign its code of conduct${ask ? ', and asks you to answer a few questions about how you work' : ''}. It takes ${ask ? 'about fifteen' : 'about three'} minutes.</p>${button(link.url, 'Read and sign')}`));
    } catch (e) { await deleteDoc(`${LINKS}/${link.id}`); throw e; }
    if (old) await deleteDoc(`${LINKS}/${old}`);
    return { id: link.id, to: maskEmail(to) };
}
/** Tells a supplier that already has the order that it is cancelled. Never blocks the cancellation itself. */
export async function tellCancelled(org: Doc, order: Obj, id: string): Promise<string> {
    if (!str(order.sentAt) && !(Number(order.supplierHas) > 0)) return '';
    if (!(await mailerReady())) return 'The supplier was not told by email: no email service is connected.';
    const vendor = await getDoc(`${vendorsPath(org.id)}/${str(order.vendorId)}`), to = mailTo(order, str(o(vendor?.data.contact).email));
    if (!to) return 'The supplier was not told: no email address is on record.';
    try {
        await sendSupplierEmail(to, `Purchase order ${baseOf(id)} is cancelled`, page(`<p>Dear ${esc(str(vendor?.data.legalName))},</p><p>${esc(orgName(org))} has cancelled purchase order <strong>${esc(id)}</strong>. Please do not deliver or invoice it.</p>`));
        return '';
    } catch { return 'The cancellation email could not be sent. Tell the supplier.'; }
}

// ----- Prices of one quotation, wherever they are used -----

interface PriceUse { kase: Doc; vendorId: string; vendorName: string; until: string; currency: string; lines: Array<{ no: number; item: string; quantity: number; unit: string; price: number }>; reqs: Doc[]; orders: Doc[]; sent: boolean }
/** The recommended quotation of a case with the requisitions and unsent orders that carry its prices. */
async function priceUse(orgId: string, caseId: string): Promise<PriceUse> {
    const kase = /^QTN\d{9}$/.test(caseId) ? await getDoc(`${casesPath(orgId)}/${caseId}`) : null;
    const rec = o(kase?.data.recommendation), quote = objs(kase?.data.quotes).find((q) => str(q.id) === str(rec.quoteId));
    if (!kase || str(kase.data.status) !== 'recommended' || !quote) throw new HttpError(409, 'Prices are confirmed for a recommended quotation.');
    const [allReqs, allOrders] = await Promise.all([listDocs(reqsPath(orgId)), listDocs(ordersPath(orgId))]);
    const reqs = allReqs.filter((r) => str(r.data.quotationId) === caseId && str(r.data.status) !== 'cancelled');
    const used = allOrders.filter((p) => !['cancelled', 'superseded', 'returned', 'rejected'].includes(str(p.data.status)) && objs(p.data.lines).some((l) => str(l.quotationId) === caseId));
    const orders = used.filter((p) => !str(p.data.sentAt));
    const ql = objs(quote.lines).filter((l) => l.bid !== false), net = (l: Obj) => Math.round((Number(l.unitPrice) || 0) * (1 - (Number(l.discountPct) || 0) / 100) * (1 - (Number(quote.discountPct) || 0) / 100) * 1e4) / 1e4;
    // A requisition may carry a later price or date than the quotation it came from.
    const live = reqs.flatMap((r) => objs(r.data.lines));
    return {
        kase, vendorId: str(quote.vendorId), vendorName: str(quote.vendorName), currency: str(quote.currency), reqs, orders, sent: used.length > 0 && !orders.length,
        until: [str(quote.validUntil), ...reqs.map((r) => str(r.data.validUntil))].filter(isDay).sort().pop() ?? '',
        lines: ql.map((l) => { const c = objs(kase.data.lines).find((x) => Number(x.no) === Number(l.no)) ?? {}, r = live.find((x) => Number(x.requirementLineNo || x.no) === Number(l.no)); return { no: Number(l.no), item: str(c.itemName) || str(c.requirement), quantity: Number(r?.quantity ?? l.quantity) || 0, unit: str(c.unit), price: Number(r?.netUnitPrice ?? net(l)) || 0 }; }),
    };
}
type By = { uid: string; name: string };
const event = (d: Obj, by: By, action: string, note: string) => [...objs(d.history), { at: nowIso(), by: by.uid, byName: by.name, action, note: note.slice(0, 380), from: str(d.status), to: str(d.status) }];
/** One change to a record made by the supplier or a schedule: same lock as people use, re-read, never over a newer change. */
async function quiet(orgId: string, col: 'procurement_quotations' | 'procurement_requisitions' | 'procurement_orders', id: string, fn: (d: Obj) => Obj | null): Promise<void> {
    const lock = `organizations/${orgId}/${col === 'procurement_quotations' ? 'procurement_quotation_locks' : 'procurement_order_locks'}/${id}`, path = `organizations/${orgId}/${col}/${id}`;
    for (let i = 0; i < 8; i++) {
        if (await writeDoc(lock, { by: 'supplier', at: nowIso() }, { exists: false })) {
            try {
                const doc = await getDoc(path), next = doc ? fn(doc.data) : null;
                if (doc && next && !(await writeDoc(path, { ...doc.data, ...next, version: (Number(doc.data.version) || 1) + 1, updatedAt: nowIso() }, doc.updateTime ? { updateTime: doc.updateTime } : undefined))) throw new HttpError(409, 'The record changed. Try again in a moment.');
                return;
            } finally { await deleteDoc(lock); }
        }
        await new Promise((r) => setTimeout(r, 300));
    }
    throw new HttpError(409, 'The buyer is updating this record. Try again in a moment.');
}
/** Same prices, later date: every record that carries them gets the new date. Prices and approvals are untouched. */
async function keepPrices(orgId: string, caseId: string, until: string, by: By, source: 'supplier' | 'buyer', extra: Obj = {}) {
    const use = await priceUse(orgId, caseId);
    if (!isDay(until) || until <= use.until || until < today()) throw new HttpError(400, `Choose a date after ${use.until || today()}.`);
    if (daysUntil(until, today()) > 365) throw new HttpError(400, 'Choose a date within one year.');
    const note = `${use.vendorName} keeps its prices until ${until} (before: ${use.until || 'no date'})`;
    const quoteId = str(o(use.kase.data.recommendation).quoteId);
    for (const r of use.reqs) await quiet(orgId, 'procurement_requisitions', r.id, (d) => ({ validUntil: until, history: event(d, by, 'prices kept', note) }));
    for (const p of use.orders) await quiet(orgId, 'procurement_orders', p.id, (d) => ({ lines: objs(d.lines).map((l) => (str(l.quotationId) === caseId ? { ...l, quoteValidUntil: until } : l)), history: event(d, by, 'prices kept', note) }));
    // The quotation is written last: while it still shows the request, an interrupted answer can simply be given again.
    await quiet(orgId, 'procurement_quotations', caseId, (d) => ({
        quotes: objs(d.quotes).map((q) => (str(q.id) === quoteId ? { ...q, validUntil: until, validityLog: [...objs(q.validityLog), { at: nowIso(), from: str(q.validUntil), to: until, by: by.name, source }].slice(-30) } : q)),
        priceCheck: { ...o(d.priceCheck), ...extra, status: 'kept', until, source, answeredAt: nowIso(), answeredBy: by.name }, history: event(d, by, 'prices kept', note),
    }));
    return note;
}
async function askPrices(org: Doc, caseId: string, until: string, by: By): Promise<{ to: string; until: string }> {
    const orgId = org.id, use = await priceUse(orgId, caseId);
    if (use.sent) throw new HttpError(409, 'The order was already sent, so its prices are fixed.');
    const vendor = await getDoc(`${vendorsPath(orgId)}/${use.vendorId}`), to = mailTo(use.kase.data, str(o(vendor?.data.contact).email));
    if (!vendor || str(vendor.data.status) !== 'approved') throw new HttpError(409, 'The supplier is not approved.');
    if (!to) throw new HttpError(409, 'The supplier has no contact email on record.');
    const wish = isDay(until) ? until : plus(use.until > today() ? use.until : today(), 30);
    if (wish <= use.until || wish < today() || daysUntil(wish, today()) > 365) throw new HttpError(400, `Ask for a date after ${use.until || today()} and within one year.`);
    const old = str(o(use.kase.data.priceCheck).linkId), link = await makeLink(orgId, use.vendorId, { kind: 'price', caseId }, by.uid, isTest(use.kase.data) ? str(use.kase.data.testTo) : '');
    try {
        await sendSupplierEmail(to, `Please confirm your prices for ${str(use.kase.data.number) || caseId}`, page(`<p>Dear ${esc(use.vendorName)},</p><p>${esc(orgName(org))} is completing the approval of your quotation <strong>${esc(str(use.kase.data.number) || caseId)}</strong>. Your prices ${use.until < today() ? 'ended' : 'end'} on <strong>${esc(use.until)}</strong>.</p><p>Can you keep the same prices until <strong>${esc(wish)}</strong>? One step on the secure page is enough.</p>${button(link.url, 'Confirm the prices')}`));
    } catch (e) { await deleteDoc(`${LINKS}/${link.id}`); throw e; }
    await quiet(orgId, 'procurement_quotations', caseId, (d) => ({ priceCheck: { status: 'asked', askedAt: nowIso(), askedBy: by.uid, askedByName: by.name, wish, endedOn: use.until, linkId: link.id, sentTo: maskEmail(to) }, history: event(d, by, 'supplier asked to keep its prices', `Until ${wish} (${maskEmail(to)})`) }));
    if (old) await deleteDoc(`${LINKS}/${old}`);
    return { to: maskEmail(to), until: wish };
}
/** Asks suppliers by itself when prices that are still waiting for approval end within the days set in the order settings. */
export async function askExpiringPrices(orgId: string, deadline: number): Promise<number> {
    const days = Number((await getDoc(`organizations/${orgId}/procurement_setup/orders`))?.data.askPriceDays) || 0;
    if (!(days > 0) || !publicBase() || !(await mailerReady())) return 0;
    const org = await getDoc(`organizations/${orgId}`);
    if (!org) return 0;
    let asked = 0;
    const waiting = new Set<string>();
    for (const p of await listDocs(ordersPath(orgId))) if (['draft', 'validated', 'pending_approval', 'open'].includes(str(p.data.status)) && !str(p.data.sentAt)) { const end = pricesEnd(p.data); if (end && daysUntil(end, today()) <= days) for (const l of objs(p.data.lines)) if (str(l.quotationId) && str(l.quoteValidUntil) && daysUntil(str(l.quoteValidUntil), today()) <= days) waiting.add(str(l.quotationId)); }
    for (const r of await listDocs(reqsPath(orgId))) if (['draft', 'confirmed'].includes(str(r.data.status)) && isDay(str(r.data.validUntil)) && daysUntil(str(r.data.validUntil), today()) <= days) waiting.add(str(r.data.quotationId));
    for (const caseId of waiting) {
        if (Date.now() > deadline) break;
        const kase = await getDoc(`${casesPath(orgId)}/${caseId}`), check = o(kase?.data.priceCheck);
        // One request for each end date; a supplier that answered is not asked again about the same date.
        if (!kase || ['asked', 'to_verify', 'changed', 'declined'].includes(str(check.status))) continue;
        try { await askPrices(org, caseId, '', { uid: 'system', name: 'MEMS schedule' }); asked++; await audit([{ category: 'procurement', action: 'price.asked_automatically', orgId, target: { type: 'quotation', id: caseId }, details: `Prices end within ${days} days` }]); }
        catch (e) { console.warn('Price request not sent', orgId, caseId, e instanceof Error ? e.message : ''); }
    }
    return asked;
}

/** The quotations whose prices an order, a requisition or a quotation carries, for someone who may open that record. */
async function casesFor(ctx: OrgContext, body: Obj): Promise<string[]> {
    if (str(body.orderId)) return Array.from(new Set(objs((await loadPo(ctx, str(body.orderId))).data.lines).map((l) => str(l.quotationId)).filter(Boolean)));
    if (str(body.requisitionId)) return [str((await runAs(ctx, purchaseOrderRoutes['POST /api/org/procurement/requisitions/get'], { id: str(body.requisitionId) })).quotationId)].filter(Boolean);
    const { quotationRoutes } = await import('./quotations');
    await runAs(ctx, quotationRoutes['POST /api/org/procurement/quotes/get'], { id: str(body.caseId) });
    return [str(body.caseId)];
}
const mayAsk = (ctx: OrgContext) => can(ctx, 'PRC.quotes.manage') || can(ctx, 'PRC.prq.manage') || can(ctx, 'PRC.po.manage');
async function oneCase(ctx: OrgContext): Promise<string> {
    const list = await casesFor(ctx, ctx.body), want = str(ctx.body.caseId) || list[0];
    if (!want || !list.includes(want)) throw new HttpError(404, 'Quotation not found.');
    return want;
}

// ----- The supplier's side -----

interface Desk { link: Doc; orgId: string; org: Doc; vendor: Doc; kind: string }
async function desk(token: unknown, meta: RequestMeta): Promise<Desk> {
    const link = await linkOf(LINKS, token, meta, DEAD), orgId = str(link.data.orgId);
    if ((str(link.data.expiresAt) && str(link.data.expiresAt) < nowIso()) || (str(link.data.access) && !(await portalLinkLives(link.data)))) throw new HttpError(404, DEAD);
    const [org, vendor] = await Promise.all([getDoc(`organizations/${orgId}`), getDoc(`${vendorsPath(orgId)}/${str(link.data.vendorId)}`)]);
    if (!org || !vendor || !['active', ''].includes(str(org.data.status) || 'active') || ['blocked', 'rejected', 'cancelled'].includes(str(vendor.data.status))) throw new HttpError(404, DEAD);
    return { link, orgId, org, vendor, kind: str(link.data.kind) };
}
const subject = (x: Desk) => str(x.link.data.base) || str(x.link.data.caseId) || (str(x.link.data.kind) === 'onboard' ? 'your registration' : str(x.link.data.kind) === 'renew' ? 'your documents' : 'the code of conduct');
async function log(x: Desk, meta: RequestMeta, action: string, details: string, outcome: 'success' | 'denied' = 'success') {
    await audit([{ category: 'procurement', action: `supplier.${x.kind}.${action}`, outcome, orgId: x.orgId, meta, actor: { uid: `supplier:${x.vendor.id}`, email: str(o(x.vendor.data.contact).email) }, target: { type: x.kind === 'order' ? 'purchase_order' : ['onboard', 'renew', 'conduct'].includes(x.kind) ? 'vendor' : 'quotation', id: ['onboard', 'renew', 'conduct'].includes(x.kind) ? x.vendor.id : subject(x), label: str(x.vendor.data.legalName) }, details: details.slice(0, 400) }]);
}
async function signedIn(body: Obj, meta: RequestMeta): Promise<Desk> { const x = await desk(body.token, meta); needSession(x.link, body.session); return x; }
/** The versions this supplier received, newest first, and the one in force. */
async function versionsSeen(x: Desk) {
    const all = (await versionsOf(x.orgId, str(x.link.data.base))).filter((p) => str(p.data.vendorId) === x.vendor.id).reverse();
    const seen = all.filter((p) => str(p.data.sentAt));
    const current = seen.find((p) => LIVE.includes(str(p.data.status))) ?? null;
    const newer = all.find((p) => !str(p.data.sentAt) && (!current || verOf(p.id) > verOf(current.id)) && ['draft', 'validated', 'pending_approval', 'open', 'partial'].includes(str(p.data.status)));
    return { all, seen, current, newer };
}

/** Jobs and hours of an order on a rate card, as the supplier sees them. */
async function workView(x: Desk, po: Doc) {
    const { planOf, workOf, jobOut, sheetOut, receiptSheets, zoneOf } = await import('./serviceOrders'), p = planOf(po.data);
    if (!p) return null;
    const w = await workOf(x.orgId, baseOf(po.id)), zone = zoneOf(x.org), paid = receiptSheets(po.data);
    return {
        entry: p.entry, start: p.start, end: p.end, kind: p.kind, terms: p.terms, zone,
        jobs: w.jobs.filter((j) => str(j.data.vendorId) === x.vendor.id).map((j) => { const { limitValue, limitHours, used, usedHours, excuse, ...r } = jobOut(j, p, w.sheets, zone); void excuse; return { ...r, limitValue, limitHours, used, usedHours }; }).sort((a, b) => b.id.localeCompare(a.id)),
        sheets: w.sheets.filter((t) => str(t.data.vendorId) === x.vendor.id).map((t) => { const { files, ...r } = sheetOut(t); return { ...r, files: files.length, invoiced: paid.has(t.id) }; }).sort((a, b) => b.id.localeCompare(a.id)),
    };
}
async function jobAnswer(x: Desk, meta: RequestMeta, po: Doc, action: string, body: Obj, by: By, note: string) {
    const s = await import('./serviceOrders'), job = await s.jobAt(x.orgId, str(body.jobId));
    if (str(job.data.poBase) !== baseOf(po.id) || str(job.data.vendorId) !== x.vendor.id) throw new HttpError(404, 'Job not found.');
    if (action === 'preview') return s.previewSheet(x.orgId, job.id, body);
    if (action !== 'hours') { await s.stampJob(x.org, job.id, action, nowIso(), by, 'supplier', note); await log(x, meta, `job_${action}`, `${job.id}, ${by.name}`); return { ok: true }; }
    const { cleanFile } = await import('./poFinance'), given = objs(body.files).slice(0, 5).map((f) => cleanFile({ ...f, kind: 'timesheet' }, ['timesheet']));
    const out = await s.submitSheet(x.org, job.id, body, by, 'supplier', (d) => (isTest(d) ? { testRecord: d.testRecord, testTo: str(d.testTo) } : {}), async (id) => {
        const list: Obj[] = [];
        for (const [i, f] of given.entries()) { const fid = `${id}_F${i + 1}`; await writeDoc(`organizations/${x.orgId}/procurement_files/${fid}`, { ...f, poId: po.id, ref: id, uploadedBy: by.uid, uploadedByName: by.name, at: nowIso() } as Doc['data'], { exists: false }); list.push({ id: fid, kind: 'timesheet', name: f.name, type: f.type }); }
        return list;
    });
    await log(x, meta, 'hours', `${out.id} on ${job.id}, ${out.total}, ${by.name}`);
    return out;
}

export const supplierDeskRoutes = {
    'POST /api/supplier/desk/open': [
        publicRoute(async (body, meta) => {
            const x = await desk(body.token, meta);
            await log(x, meta, 'open', 'Link opened');
            return { kind: x.kind, buyer: orgName(x.org), supplier: str(x.vendor.data.legalName), number: subject(x), email: maskEmail(str(x.link.data.to) || str(x.link.data.testTo) || str(o(x.vendor.data.contact).email)) };
        }),
    ],
    'POST /api/supplier/desk/code': [
        publicRoute(async (body, meta) => {
            const x = await desk(body.token, meta), to = str(x.link.data.to) || str(x.link.data.testTo) || str(o(x.vendor.data.contact).email);
            if (!to) throw new HttpError(409, 'No email address is on record. Contact the buyer.');
            const code = await issueCode(LINKS, x.link);
            if (x.link.data.showCode === true) { await log(x, meta, 'code', 'Code shown for a test'); return { ok: true, email: maskEmail(to), code }; }
            await sendSupplierEmail(to, `Your code for ${subject(x)}`, page(`<p>Your one-time code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It works for 10 minutes. ${esc(orgName(x.org))} will never ask you for this code by phone or email.</p>`));
            await log(x, meta, 'code', 'One-time code sent');
            return { ok: true, email: maskEmail(to) };
        }),
    ],
    'POST /api/supplier/desk/verify': [
        publicRoute(async (body, meta) => {
            const x = await desk(body.token, meta);
            const session = await openSession(LINKS, x.link, str(body.code).replace(/\D/g, ''), { wrong: (n) => log(x, meta, 'code_wrong', `Wrong code, attempt ${n}`, 'denied') });
            await log(x, meta, 'signin', 'Code accepted');
            return { session };
        }),
    ],
    'POST /api/supplier/desk/load': [
        publicRoute(async (body, meta) => {
            const x = await signedIn(body, meta), head = { kind: x.kind, buyer: orgName(x.org), supplier: str(x.vendor.data.legalName), number: subject(x), today: today() };
            if (x.kind === 'conduct') {
                const d = (await getDoc(`${conductPath(x.orgId)}/${x.vendor.id}`))?.data;
                return { ...head, conduct: { signed: signedNow(d), signedAt: str(o(d?.code).signedAt), clauses: CONDUCT, answers: str(d?.answersStatus), questions: ['asked', 'returned'].includes(str(d?.answersStatus)) ? QUESTIONS : [], needOwners: !(objs(x.vendor.data.owners).length && x.vendor.data.ownersComplete === true) && !str(o(d?.ownersDeclared).at), given: objs(d?.answers), files: objs(d?.files), returnReason: str(d?.returnReason) } };
            }
            if (x.kind === 'onboard') return { ...head, onboard: await (await import('./vendorOnboarding')).onboardView(x.orgId, x.vendor) };
            if (x.kind === 'renew') return { ...head, renew: (await import('./vendorOnboarding')).renewView(x.vendor) };
            if (x.kind === 'price') {
                const use = await priceUse(x.orgId, str(x.link.data.caseId)), check = o(use.kase.data.priceCheck);
                return { ...head, price: { currency: use.currency, until: use.until, wish: str(check.wish), status: str(check.linkId) === x.link.id || str(x.link.data.access) ? str(check.status) : 'closed', lines: use.lines, sent: use.sent, answered: str(check.answeredAt) } };
            }
            const v = await versionsSeen(x), cur = v.current?.data ?? null;
            const before = v.current && str(cur!.amendOf) ? v.all.find((p) => p.id === str(cur!.amendOf)) : null;
            const work = v.current ? await workView(x, v.current) : null;
            return {
                ...head, work,
                order: v.current ? {
                    id: v.current.id, ver: verOf(v.current.id), sentAt: str(cur!.sentAt), currency: str(cur!.currency), total: Number(cur!.total) || 0, charges: objs(cur!.charges).map((c) => ({ label: str(c.label) || str(c.code), amount: Number(c.amount) || 0 })), grandTotal: Number(cur!.grandTotal) || Number(cur!.total) || 0,
                    paymentTerms: str(cur!.paymentTermsLabel), notes: str(cur!.notes), delivered: str(cur!.status) === 'full',
                    lines: objs(cur!.lines).map((l) => ({ no: Number(l.no), item: str(l.itemName) || str(l.requirement), quantity: Number(l.quantity) || 0, unit: str(l.unit), price: Number(l.netUnitPrice) || 0, total: Number(l.total) || 0, dateRequired: str(l.dateRequired), received: Number(l.receivedQty) || 0, full: str(l.partRule) === 'none' })),
                    ack: str(o(cur!.ack).at) ? { at: str(o(cur!.ack).at), byName: str(o(cur!.ack).byName) } : null, query: str(o(cur!.supplierQuery).at) ? { at: str(o(cur!.supplierQuery).at), note: str(o(cur!.supplierQuery).note) } : null,
                    replaces: before ? verOf(before.id) : 0, reason: before ? str(cur!.amendReason) : '', changes: before ? versionDiff(before.data, cur!, str(cur!.currency)) : [],
                } : null,
                // The supplier learns that a change is coming, never its contents before it is approved and sent.
                coming: v.newer ? { ver: verOf(v.newer.id), approved: ['open', 'partial'].includes(str(v.newer.data.status)) } : null,
                versions: v.seen.map((p) => ({ id: p.id, ver: verOf(p.id), sentAt: str(p.data.sentAt), current: p.id === v.current?.id, label: p.id === v.current?.id ? 'In force' : str(p.data.status) === 'superseded' ? `Replaced by V${verOf(str(p.data.supersededBy))}` : str(p.data.status) === 'cancelled' ? 'Cancelled' : 'Not valid' })),
            };
        }),
    ],
    'POST /api/supplier/desk/answer': [
        publicRoute(async (body, meta) => {
            const x = await signedIn(body, meta), action = str(body.action), name = oneLine(body.name, 80), note = cleanText(body.note).slice(0, 600);
            await rateLimit('supplier-desk-answer', x.link.id, 30, 3600);
            if (name.length < 3) throw new HttpError(400, 'Enter your name.');
            if (body.confirm !== true) throw new HttpError(400, 'Confirm that you may answer for your company.');
            const company = str(x.vendor.data.legalName), by: By = { uid: `supplier:${x.vendor.id}`, name: `${name}, ${company}`.slice(0, 160) };
            if (x.kind === 'conduct') {
                const cp = `${conductPath(x.orgId)}/${x.vendor.id}`, declared = action === 'owners' || (action === 'sign' && Array.isArray(body.owners) && body.owners.length > 0) ? (await import('./vendors')).readOwners(body.owners) : null;
                if (declared && (!declared.length || body.ownersComplete !== true)) throw new HttpError(400, 'List every owner of 25% or more and every director, and confirm that the list is complete.');
                if (action === 'sign') await signCode(x.orgId, x.vendor, name, oneLine(body.title, 80), 'secure page');
                else if (action === 'owners') { /* saved below */ }
                else if (action === 'answers') await saveAnswers(x.orgId, x.vendor, name, body.answers);
                else throw new HttpError(400, 'Choose an answer.');
                if (declared) { const cd = await getDoc(cp); await writeDoc(cp, { ...(cd?.data ?? { vendorId: x.vendor.id, vendorName: company }), ownersDeclared: { list: declared, at: nowIso(), name } }); }
                await log(x, meta, action, by.name);
                return { ok: true };
            }
            if (x.kind === 'onboard' || x.kind === 'renew') {
                const on = await import('./vendorOnboarding');
                await log(x, meta, action || x.kind, `${by.name}: ${x.kind === 'onboard' ? await on.onboardAnswer(x.org, x.vendor, action, body, by, oneLine(body.title, 80)) : await on.renewAnswer(x.org, x.vendor, body, by)}`);
                return { ok: true };
            }
            if (x.kind === 'price') {
                const caseId = str(x.link.data.caseId), use = await priceUse(x.orgId, caseId), check = o(use.kase.data.priceCheck);
                if ((str(check.linkId) !== x.link.id && !str(x.link.data.access)) || str(check.status) !== 'asked') throw new HttpError(409, 'This request was already answered or replaced.');
                if (use.sent) throw new HttpError(409, 'The order was already sent. Its prices are fixed.');
                if (action === 'keep') await keepPrices(x.orgId, caseId, str(body.until), by, 'supplier');
                else if (action === 'change') {
                    const until = str(body.until);
                    if (!isDay(until) || until < today()) throw new HttpError(400, 'Enter the date until which the new prices hold.');
                    if (note.length < 10) throw new HttpError(400, 'Say why the price changes (at least 10 characters).');
                    const prices = use.lines.map((l) => { const p = Number(objs(body.lines).find((y) => Number(y.no) === l.no)?.price); if (!(p > 0) || p > 1e12) throw new HttpError(400, `Enter a price above zero for ${l.item}.`); return { no: l.no, item: l.item, from: l.price, to: Math.round(p * 1e4) / 1e4 }; });
                    if (prices.every((p) => Math.abs(p.from - p.to) < 1e-9)) throw new HttpError(400, 'These are the same prices. Choose "Keep the prices" instead.');
                    await quiet(x.orgId, 'procurement_quotations', caseId, (d) => ({ priceCheck: { ...o(d.priceCheck), status: 'changed', until, prices, note, answeredAt: nowIso(), answeredBy: by.name, source: 'supplier' }, history: event(d, by, 'supplier gave new prices', prices.filter((p) => p.from !== p.to).map((p) => `line ${p.no} ${p.from} to ${p.to}`).join('; ')) }));
                } else if (action === 'decline') {
                    if (note.length < 10) throw new HttpError(400, 'Say why (at least 10 characters).');
                    await quiet(x.orgId, 'procurement_quotations', caseId, (d) => ({ priceCheck: { ...o(d.priceCheck), status: 'declined', note, answeredAt: nowIso(), answeredBy: by.name, source: 'supplier' }, history: event(d, by, 'supplier no longer offers these prices', note) }));
                } else throw new HttpError(400, 'Choose an answer.');
                await log(x, meta, action, `${by.name}${note ? `: ${note}` : ''}`);
                return { ok: true };
            }
            const v = await versionsSeen(x);
            if (!v.current) throw new HttpError(409, 'This order is not in force.');
            if (['respond', 'arrive', 'finish', 'hours', 'preview'].includes(action)) return jobAnswer(x, meta, v.current, action, body, by, note);
            if (str(body.version) !== v.current.id) throw new HttpError(409, `V${verOf(v.current.id)} is in force now. Read it before you answer.`);
            if (!['confirm', 'question'].includes(action)) throw new HttpError(400, 'Choose an answer.');
            if (action === 'question' && note.length < 10) throw new HttpError(400, 'Say what must change (at least 10 characters).');
            const at = nowIso();
            await quiet(x.orgId, 'procurement_orders', v.current.id, (d) => {
                if (!['sent', 'partial', 'full'].includes(str(d.status))) throw new HttpError(409, 'This version is not in force any more. Load the page again.');
                if (str(o(d.ack).at)) throw new HttpError(409, 'This version is already confirmed.');
                return action === 'confirm'
                    ? { ack: { at, by: by.uid, byName: by.name, ref: 'Secure link', date: at.slice(0, 10), note, fileId: '', fileName: '', source: 'supplier' }, supplierQuery: null, history: event(d, by, 'confirmed by the supplier', `V${verOf(v.current!.id)} confirmed on the secure page`) }
                    : { supplierQuery: { at, byName: by.name, note }, history: event(d, by, 'supplier asks for a change', note) };
            });
            await log(x, meta, action, `${v.current.id} by ${by.name}${note ? `: ${note}` : ''}`);
            return { ok: true };
        }),
    ],
    // The supplier's own signed copy of a version it received, current or replaced (a replaced one says so on every page).
    'POST /api/supplier/desk/copy': [
        publicRoute(async (body, meta) => {
            const x = await signedIn(body, meta);
            if (x.kind !== 'order') throw new HttpError(404, DEAD);
            await rateLimit('supplier-desk-copy', x.link.id, 20, 3600);
            const order = (await versionsSeen(x)).seen.find((p) => p.id === str(body.version));
            if (!order) throw new HttpError(404, 'That version was not sent to you.');
            const { issueSupplierCopy } = await import('./signedCopies');
            const out = await issueSupplierCopy({ orgId: x.orgId, org: x.org, uid: `supplier:${x.vendor.id}`, name: `${str(x.vendor.data.legalName)} (supplier page)` }, order);
            await log(x, meta, 'copy', `${order.id}, print ${out.printId}`);
            return out;
        }),
    ],

    // ----- The buyer's side -----

    'POST /api/org/procurement/prices/get': [
        orgRoute('org.procurement.prices.get', 'PRC.case.view', async (ctx) => {
            const rows: Obj[] = [];
            for (const id of await casesFor(ctx, ctx.body)) {
                const kase = await getDoc(`${casesPath(ctx.orgId)}/${id}`);
                if (!kase || str(kase.data.status) !== 'recommended' || !str(o(kase.data.recommendation).quoteId)) continue;
                const use = await priceUse(ctx.orgId, id), c = o(kase.data.priceCheck), status = str(c.status);
                const seesPrices = can(ctx, 'PRC.quotes.view') || mayAsk(ctx);
                rows.push({
                    caseId: id, number: str(kase.data.number) || id, vendorName: use.vendorName, until: use.until, daysLeft: use.until ? daysUntil(use.until, today()) : null, fixed: use.sent, currency: use.currency,
                    check: status ? { status, wish: str(c.wish), askedAt: str(c.askedAt), sentTo: str(c.sentTo), until: str(c.until), note: str(c.note), answeredAt: str(c.answeredAt), answeredBy: str(c.answeredBy), recordedBy: str(c.recordedByName), fileId: str(c.fileId), prices: seesPrices ? objs(c.prices) : [] } : null,
                    can: {
                        ask: !use.sent && mayAsk(ctx) && status !== 'to_verify', record: !use.sent && mayAsk(ctx) && status !== 'to_verify',
                        verify: status === 'to_verify' && can(ctx, 'PRC.quotes.verify') && (str(c.recordedBy) !== ctx.uid || ctx.testMode === true), apply: !use.sent && status === 'changed' && can(ctx, 'PRC.prq.manage'),
                    },
                });
            }
            return { rows, emailReady: await mailerReady(), today: today() };
        }),
    ],
    'POST /api/org/procurement/prices/ask': [
        orgRoute('org.procurement.prices.ask', 'PRC.case.view', async (ctx) => {
            if (!mayAsk(ctx)) throw new HttpError(403, 'A buyer asks the supplier.');
            const caseId = await oneCase(ctx);
            await rateLimit('price-ask', `${ctx.orgId}-${caseId}`, 6, 86_400);
            const out = await askPrices(ctx.org, caseId, str(ctx.body.until), { uid: ctx.uid, name: nameOfUser(ctx.me) });
            await record(ctx, 'org.procurement.price.ask', caseId, `Until ${out.until} (${out.to})`);
            return { ok: true, ...out };
        }),
    ],
    // Controlled backup when a supplier answers outside the link: its letter is attached and a second person verifies it.
    'POST /api/org/procurement/prices/record': [
        orgRoute('org.procurement.prices.record', 'PRC.case.view', async (ctx) => {
            if (!mayAsk(ctx)) throw new HttpError(403, 'A buyer records the answer.');
            const caseId = await oneCase(ctx), until = str(ctx.body.until), note = cleanText(ctx.body.note).slice(0, 300), use = await priceUse(ctx.orgId, caseId);
            if (use.sent) throw new HttpError(409, 'The order was already sent, so its prices are fixed.');
            if (!isDay(until) || until <= use.until || until < today() || daysUntil(until, today()) > 365) throw new HttpError(400, `Enter a date after ${use.until || today()} and within one year.`);
            if (note.length < 10) throw new HttpError(400, 'Say why the supplier did not use the link (at least 10 characters).');
            const { cleanFile } = await import('./poFinance'), f = cleanFile({ ...o(ctx.body.file), kind: 'acknowledgement' }, ['acknowledgement']);
            const fileId = `${caseId}_P${randomBytes(6).toString('hex')}`, me: By = { uid: ctx.uid, name: nameOfUser(ctx.me) }, at = nowIso(), quoteId = str(o(use.kase.data.recommendation).quoteId);
            await writeDoc(`${casesPath(ctx.orgId)}/${caseId}/files/${fileId}`, { name: f.name, type: f.type, data: f.data, uploadedBy: ctx.uid, uploadedAt: at }, { exists: false });
            await quiet(ctx.orgId, 'procurement_quotations', caseId, (d) => {
                if (str(o(d.priceCheck).status) === 'to_verify') throw new HttpError(409, 'An answer is already waiting for verification.');
                return {
                    quotes: objs(d.quotes).map((q) => (str(q.id) === quoteId ? { ...q, attachments: [...objs(q.attachments), { id: fileId, name: f.name, type: f.type, size: Math.round((f.data.length * 3) / 4), uploadedAt: at, uploadedBy: me.name }] } : q)),
                    priceCheck: { ...o(d.priceCheck), status: 'to_verify', until, note, recordedBy: ctx.uid, recordedByName: me.name, recordedAt: at, fileId }, history: event(d, me, 'supplier letter about prices recorded', `Until ${until}. ${note}`),
                };
            });
            await record(ctx, 'org.procurement.price.record', caseId, `Until ${until}, waiting for a second person. ${note}`.slice(0, 400));
            return { ok: true };
        }),
    ],
    'POST /api/org/procurement/prices/verify': [
        orgRoute('org.procurement.prices.verify', 'PRC.quotes.verify', async (ctx) => {
            const caseId = await oneCase(ctx), kase = await getDoc(`${casesPath(ctx.orgId)}/${caseId}`), c = o(kase?.data.priceCheck), action = str(ctx.body.action);
            if (str(c.status) !== 'to_verify') throw new HttpError(409, 'Nothing is waiting for verification.');
            if (str(c.recordedBy) === ctx.uid && !bypass(ctx, 'prc.quotes.verifier_independence')) throw new HttpError(403, 'You recorded this answer, so someone else must verify it.');
            const me: By = { uid: ctx.uid, name: nameOfUser(ctx.me) };
            if (action === 'approve') {
                if (str(ctx.body.until) !== str(c.until)) throw new HttpError(400, 'Enter the date from the supplier letter. It does not match the date recorded.');
                await record(ctx, 'org.procurement.price.verify', caseId, await keepPrices(ctx.orgId, caseId, str(c.until), me, 'buyer', { verifiedBy: ctx.uid, verifiedByName: me.name }));
            } else if (action === 'reject') {
                const note = cleanText(ctx.body.note).slice(0, 300);
                if (note.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).');
                await quiet(ctx.orgId, 'procurement_quotations', caseId, (d) => ({ priceCheck: { ...o(d.priceCheck), status: 'refused', refusedNote: note }, history: event(d, me, 'supplier letter about prices refused', note) }));
                await record(ctx, 'org.procurement.price.refuse', caseId, note);
            } else throw new HttpError(400, 'Approve or refuse.');
            return { ok: true };
        }),
    ],
    // New prices from the supplier restart the control chain: order back to draft, requisition revised, requester confirms, approval again.
    'POST /api/org/procurement/prices/apply': [
        orgRoute('org.procurement.prices.apply', 'PRC.prq.manage', async (ctx) => {
            const caseId = await oneCase(ctx), use = await priceUse(ctx.orgId, caseId), c = o(use.kase.data.priceCheck);
            if (str(c.status) !== 'changed') throw new HttpError(409, 'The supplier gave no new prices.');
            if (use.sent) throw new HttpError(409, 'The order was already sent, so its prices are fixed.');
            if (str(c.until) < today()) throw new HttpError(409, 'The new prices ended too. Ask the supplier again.');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that approvals start again.');
            const approved = use.orders.find((p) => ['open', 'partial'].includes(str(p.data.status)));
            if (approved) throw new HttpError(409, `${approved.id} is already approved at the earlier price. Cancel it or start an amendment, then use the new prices.`);
            const reason = `Supplier changed its prices on ${str(c.answeredAt).slice(0, 10)}: ${str(c.note)}`.slice(0, 380), prices = objs(c.prices), done: string[] = [];
            for (const r of use.reqs) {
                const status = str(r.data.status);
                if (status === 'converted') { const p = use.orders.find((q) => baseOf(q.id) === baseOf(str(r.data.orderId))); if (p && str(p.data.status) === 'pending_approval') await recallForPrice(ctx, p.id, reason); }
                if (status !== 'suspended') await runAs(ctx, purchaseOrderRoutes['POST /api/org/procurement/requisitions/suspend'], { id: r.id, reason });
                const lines = objs(r.data.lines).map((l) => { const p = prices.find((q) => Number(q.no) === Number(l.requirementLineNo || l.no)); return { no: Number(l.no), unitPrice: Number(p?.to ?? l.netUnitPrice), discountPct: 0, quantity: Number(l.quantity), leadTimeDays: Number(l.leadTimeDays) || 0 }; });
                await runAs(ctx, purchaseOrderRoutes['POST /api/org/procurement/requisitions/revise'], { id: r.id, reason, validUntil: str(c.until), lines });
                done.push(r.id);
            }
            if (!done.length) throw new HttpError(409, 'No requisition carries these prices. Reopen the quotation to record them.');
            const me: By = { uid: ctx.uid, name: nameOfUser(ctx.me) };
            await quiet(ctx.orgId, 'procurement_quotations', caseId, (d) => ({ priceCheck: { ...o(d.priceCheck), status: 'applied', appliedAt: nowIso(), appliedBy: me.name }, history: event(d, me, 'new prices used', `${done.join(', ')} revised; the requester confirms, then the order is approved again`) }));
            await record(ctx, 'org.procurement.price.apply', caseId, `${done.join(', ')}. ${reason}`.slice(0, 400));
            return { ok: true, requisitions: done };
        }),
    ],
    'POST /api/org/procurement/orders/question/close': [
        orgRoute('org.procurement.orders.question.close', 'PRC.po.manage', async (ctx) => {
            const doc = await loadPo(ctx, str(ctx.body.id)), answer = cleanText(ctx.body.answer).slice(0, 400);
            if (answer.length < 10) throw new HttpError(400, 'Say what was agreed with the supplier (at least 10 characters).');
            return mutate(ctx, 'po', doc.id, 'question', async (d) => {
                if (!doc.acc.owner) throw new HttpError(403, `Only ${str(d.ownerName) || 'the owner'} answers the supplier.`);
                if (!str(o(d.supplierQuery).at)) throw new HttpError(409, 'The supplier has no open question.');
                return { patch: { supplierQuery: null }, event: 'supplier question answered', note: answer, label: 'Supplier question answered' };
            });
        }),
    ],
};
