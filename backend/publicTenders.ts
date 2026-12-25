import { createHash } from 'node:crypto';
import { bypass } from './testModeCore';
import { isTest, solo } from './testRecords';
import { HttpError, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc, type RequestMeta } from './core';
import { orgRoute, publicRoute, runAs, type OrgContext } from './guards';
import { audit } from './audit';
import { record } from './org';
import { nextOrgCounter } from './positions';
import { can, requireProcurement } from './procurementSetup';
import { issueCode, linkOf, maskEmail, needSession, newToken, openSession, publicBase } from './supplierAccess';
import { TENDER_STANDSTILL } from '../src/shared/procurementStandard';

// ---------------------------------------------------------------------------
// Open tenders anyone can read, results anyone can read, and complaints that hold the contract.
//
//   tender_portals/{portalId}                                   the public address of one organization
//   organizations/{org}/tender_notices/{TND_…}                  a published notice; date, status and result come from the
//                                                               live quotation, through a fixed list of public fields
//   organizations/{org}/tender_interests/{noticeId_…}           a company that asks to take part
//   organizations/{org}/tender_complaints/{CMP_…}               a complaint and its decision
//   tender_visits/{sha256}                                      a visitor who proved its email address
//
// The buyer prepares a tender, another person publishes it. It stays open for the minimum days of the standard. Every
// company that asked to take part is invited or refused with a reason before a recommendation. A complaint by a company
// that took part stops the contract until a person outside the purchase decides; when it is right, the award is made again.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const text = (v: unknown, n: number) => str(v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
const line = (v: unknown, n: number) => text(v, n * 2).replace(/\s+/g, ' ').slice(0, n);
const nameOf = (d: Obj) => [str(d.firstName), str(d.lastName)].filter(Boolean).join(' ') || str(d.email);
const DAY = 86_400_000;
const VISITS = 'tender_visits';
const DEAD = 'This page is not available any more. Start again from the tender.';
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const casePath = (orgId: string, id: string) => `organizations/${orgId}/procurement_quotations/${id}`;
const noticesPath = (orgId: string) => `organizations/${orgId}/tender_notices`;
const interestsPath = (orgId: string) => `organizations/${orgId}/tender_interests`;
export const complaintsPath = (orgId: string) => `organizations/${orgId}/tender_complaints`;
const orgName = (org: Doc) => str(o(org.data.branding).displayName) || str(org.data.name) || str(org.data.legalName) || 'The buyer';
const esc = (v: string) => v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const mail = (body: string) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:600px">${body}</div>`;
const number = async (orgId: string, prefix: string) => `${prefix}_${String(await nextOrgCounter(orgId, `${prefix.toLowerCase()}DocSeq`)).padStart(8, '0')}`;

/** Everyone who took part in a purchase and so can neither publish it nor decide a complaint about it. */
export function involvedIn(d: Obj): string[] {
    const rec = o(d.recommendation);
    return Array.from(new Set([str(d.createdBy), str(o(d.review).reviewedBy), str(rec.by), str(rec.uid), str(o(d.awardNotice).by), str(o(d.tender).publishedBy), ...objs(d.invites).map((i) => str(i.invitedByUid)), ...objs(d.signs).map((s) => str(s.uid)), ...objs(o(d.opening).confirmations).map((s) => str(s.uid)), ...objs(d.conflicts).map((s) => str(s.uid)), ...objs(o(rec.waiver).steps).map((s) => str(s.by)), ...objs(d.history).filter((h) => h.action === 'recommended').map((h) => str(h.by))].filter(Boolean)));
}

// ----- Holds -----

/** Whether a complaint still stops the contract: while it is open, and after it was found right until the award is made again. */
export function holds(c: Obj, kase: Obj): boolean {
    if (c.holds !== true) return false;
    if (str(c.status) === 'open') return true;
    if (str(c.status) !== 'upheld') return false;
    const again = str(o(kase.recommendation).at);
    return !(again && again > str(c.decidedAt));
}
/** Refuses a contract while a complaint about its award stands. */
export async function needNoComplaint(orgId: string, caseIds: string[]): Promise<void> {
    const ids = Array.from(new Set(caseIds.filter(Boolean)));
    if (!ids.length) return;
    for (const c of await listDocs(complaintsPath(orgId))) {
        if (!ids.includes(str(c.data.caseId))) continue;
        const kase = await getDoc(casePath(orgId, str(c.data.caseId)));
        if (holds(c.data, kase?.data ?? {})) throw new HttpError(409, str(c.data.status) === 'open' ? `Complaint ${c.id} about this award waits for a decision, so the contract cannot go on.` : `Complaint ${c.id} was found right. Reopen the quotation and make the award again.`);
    }
}
/** What must be settled before a tender can be recommended. */
export async function tenderGaps(orgId: string, caseId: string, d: Obj): Promise<string> {
    const limits = o(o(d.rules).limits);
    if (str(o(d.review).mode) !== 'open_tender' || !(Number(limits.tenderDays) > 0)) return '';
    if (!str(o(d.tender).noticeId)) return 'An open tender must be published first (Procurement, Tenders).';
    const waiting = (await listDocs(interestsPath(orgId))).filter((x) => str(x.data.caseId) === caseId && str(x.data.status) === 'asked').length;
    return waiting ? `${waiting} company(ies) asked to take part and have no answer yet (Procurement, Tenders).` : '';
}
/** Earliest closing time a published tender may have. */
export const earliestClosing = (d: Obj) => { const at = Date.parse(str(o(d.tender).publishedAt)); return Number.isFinite(at) ? at + (Number(o(o(d.rules).limits).tenderDays) || 0) * DAY : 0; };

// ----- The public side: a fixed list of fields, never the quotation itself -----

function publicView(n: Doc, k: Obj, full: boolean) {
    const review = o(k.review), rec = o(k.recommendation), told = str(o(k.awardNotice).at), closed = !(Date.parse(str(review.closingAt)) > Date.now());
    const status = str(k.status) === 'cancelled' ? 'cancelled' : told && str(k.status) === 'recommended' ? 'awarded' : closed ? 'evaluation' : 'open';
    const wait = Math.max(TENDER_STANDSTILL, Number(o(o(k.rules).limits).standstillDays) || 0), quote = objs(k.quotes).find((q) => str(q.id) === str(rec.quoteId));
    return {
        id: n.id, number: str(n.data.number), title: str(n.data.title), status, publishedAt: str(n.data.publishedAt), closingAt: str(review.closingAt), items: objs(k.lines).length,
        award: status === 'awarded' ? { supplier: str(rec.vendorName), total: Number(rec.total) || 0, currency: str(quote?.currency), at: told, until: new Date(Date.parse(told) + wait * DAY).toISOString(), offers: objs(k.quotes).length } : null,
        ...(full ? {
            scope: str(n.data.scope), eligibility: str(n.data.eligibility), terms: str(n.data.terms), cancelReason: status === 'cancelled' ? str(n.data.cancelNote) || 'The buyer cancelled this tender.' : '',
            lines: objs(k.lines).map((l) => ({ no: Number(l.no), item: str(l.itemName) || str(l.requirement), quantity: Number(l.quantity) || 0, unit: str(l.unit) })),
            criteria: objs(n.data.criteria).map((c) => ({ label: str(c.label), weight: Number(c.weight) || 0 })), changes: objs(n.data.changes).map((c) => ({ at: str(c.at), text: str(c.text) })),
        } : {}),
    };
}
interface Portal { orgId: string; org: Doc }
export async function portalOf(id: unknown, meta: RequestMeta): Promise<Portal> {
    await rateLimit('tender-page', meta.ip, 240, 600);
    const p = /^[a-z0-9]{20}$/.test(str(id)) ? await getDoc(`tender_portals/${str(id)}`) : null, org = p ? await getDoc(`organizations/${str(p.data.orgId)}`) : null;
    if (!p || !org || !['active', ''].includes(str(org.data.status) || 'active')) throw new HttpError(404, 'This page does not exist.');
    return { orgId: org.id, org };
}
async function noticeOf(p: Portal, id: unknown): Promise<{ n: Doc; k: Doc }> {
    const n = /^TND_\d{8}$/.test(str(id)) ? await getDoc(`${noticesPath(p.orgId)}/${str(id)}`) : null, k = n ? await getDoc(casePath(p.orgId, str(n.data.caseId))) : null;
    if (!n || !k) throw new HttpError(404, 'This tender does not exist.');
    return { n, k };
}
async function visitor(body: Obj, meta: RequestMeta) {
    const link = await linkOf(VISITS, body.ticket, meta, DEAD);
    needSession(link, body.session);
    const org = await getDoc(`organizations/${str(link.data.orgId)}`);
    if (!org) throw new HttpError(404, DEAD);
    const { n, k } = await noticeOf({ orgId: org.id, org }, link.data.noticeId);
    return { link, org, n, k, email: str(link.data.email) };
}
const said = (meta: RequestMeta, orgId: string, action: string, target: string, email: string, details: string) => audit([{ category: 'procurement', action: `tender.${action}`, orgId, meta, actor: { uid: 'public', email }, target: { type: 'tender', id: target }, details: details.slice(0, 400) }]);

function needView(ctx: OrgContext) { requireProcurement(ctx); if (!['PRC.quotes.view', 'PRC.quotes.manage', 'PRC.tender.publish', 'PRC.complaint.decide'].some((p) => can(ctx, p))) throw new HttpError(403, 'You do not have permission to see tenders.'); }
export async function portalId(orgId: string): Promise<string> {
    const path = `organizations/${orgId}/procurement_setup/tender_portal`, d = await getDoc(path);
    if (str(d?.data.id)) return str(d!.data.id);
    const id = createHash('sha256').update(newToken().token).digest('hex').slice(0, 20);
    await writeDoc(`tender_portals/${id}`, { orgId, createdAt: nowIso() }, { exists: false });
    if (!(await writeDoc(path, { id, createdAt: nowIso() }, { exists: false }))) return str((await getDoc(path))?.data.id);
    return id;
}

export const publicTenderRoutes = {
    'POST /api/tenders/list': [
        publicRoute(async (body, meta) => {
            const p = await portalOf(body.portal, meta), notices = (await listDocs(noticesPath(p.orgId))).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 300);
            const cases = await Promise.all(notices.map((n) => getDoc(casePath(p.orgId, str(n.data.caseId)))));
            return { buyer: orgName(p.org), rows: notices.flatMap((n, i) => (cases[i] && !isTest(cases[i]!.data) ? [publicView(n, cases[i]!.data, false)] : [])) };
        }),
    ],
    'POST /api/tenders/get': [
        publicRoute(async (body, meta) => {
            const p = await portalOf(body.portal, meta), { n, k } = await noticeOf(p, body.id);
            const cs = (await listDocs(complaintsPath(p.orgId))).filter((c) => str(c.data.noticeId) === n.id && str(c.data.status) !== 'open');
            // Decisions are public; the name of the company that complained is not.
            return { buyer: orgName(p.org), ...publicView(n, k.data, true), decisions: cs.map((c) => ({ id: c.id, at: str(c.data.decidedAt), upheld: str(c.data.status) === 'upheld', summary: str(c.data.publicSummary) })) };
        }),
    ],
    // Proves the visitor's email address before it asks to take part or complains.
    'POST /api/tenders/code': [
        publicRoute(async (body, meta) => {
            const p = await portalOf(body.portal, meta), { n } = await noticeOf(p, body.id), email = line(body.email, 120).toLowerCase();
            if (!EMAIL.test(email)) throw new HttpError(400, 'Enter a valid email address.');
            await rateLimit('tender-code-ip', meta.ip, 15, 3600);
            await rateLimit('tender-code-email', createHash('sha256').update(email).digest('hex').slice(0, 32), 6, 3600);
            const { token, id } = newToken();
            await writeDoc(`${VISITS}/${id}`, { orgId: p.orgId, noticeId: n.id, email, status: 'active', createdAt: nowIso(), expiresAt: new Date(Date.now() + 7 * DAY).toISOString() }, { exists: false });
            const link = (await getDoc(`${VISITS}/${id}`))!, code = await issueCode(VISITS, link), { sendSupplierEmail } = await import('./supplierQuote');
            await sendSupplierEmail(email, `Your code for tender ${str(n.data.number)}`, mail(`<p>Your one-time code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It works for 10 minutes. If you did not ask for it, ignore this email.</p>`));
            await said(meta, p.orgId, 'code', n.id, email, 'One-time code sent');
            return { ticket: token, email: maskEmail(email) };
        }),
    ],
    'POST /api/tenders/verify': [
        publicRoute(async (body, meta) => {
            const link = await linkOf(VISITS, body.ticket, meta, DEAD);
            return { session: await openSession(VISITS, link, str(body.code).replace(/\D/g, '')) };
        }),
    ],
    'POST /api/tenders/interest': [
        publicRoute(async (body, meta) => {
            const x = await visitor(body, meta), review = o(x.k.data.review);
            if (str(x.k.data.status) !== 'sourcing' || !(Date.parse(str(review.closingAt)) > Date.now())) throw new HttpError(409, 'This tender has closed.');
            const company = line(body.company, 120), name = line(body.name, 80), country = line(body.country, 60), phone = line(body.phone, 25), registration = line(body.registration, 30), about = text(body.about, 600);
            if (company.length < 3 || name.length < 3 || country.length < 2 || registration.length < 3 || about.length < 10) throw new HttpError(400, 'Enter your company, registration number, country, your name, and what you supply.');
            if (body.confirm !== true) throw new HttpError(400, 'Confirm that you may act for your company.');
            const id = `${x.n.id}_${createHash('sha256').update(x.email).digest('hex').slice(0, 16)}`;
            const known = (await listDocs(`organizations/${x.org.id}/vendors`)).find((v) => str(o(v.data.contact).email).toLowerCase() === x.email && str(v.data.status) === 'approved');
            if (!(await writeDoc(`${interestsPath(x.org.id)}/${id}`, { noticeId: x.n.id, number: str(x.n.data.number), caseId: x.k.id, company, name, country, phone, registration, about, email: x.email, vendorId: known?.id ?? '', status: 'asked', askedAt: nowIso(), ownerUid: str(x.k.data.createdBy) }, { exists: false }))) throw new HttpError(409, 'Your company already asked to take part. The buyer answers by email.');
            await said(meta, x.org.id, 'interest', x.n.id, x.email, `${company}, ${country}`);
            return { ok: true };
        }),
    ],
    'POST /api/tenders/complain': [
        publicRoute(async (body, meta) => {
            const x = await visitor(body, meta), company = line(body.company, 120), name = line(body.name, 80), about = str(body.about), grounds = text(body.grounds, 3000), remedy = text(body.remedy, 600);
            await rateLimit('tender-complain', x.link.id, 5, 86_400);
            if (company.length < 3 || name.length < 3 || !['terms', 'refusal', 'evaluation', 'award', 'conduct'].includes(about) || grounds.length < 30 || remedy.length < 10) throw new HttpError(400, 'Enter your company, your name, what is wrong (at least 30 characters) and what should happen.');
            if (body.confirm !== true) throw new HttpError(400, 'Confirm that what you say is true.');
            const [interests, before, vendors] = await Promise.all([listDocs(interestsPath(x.org.id)), listDocs(complaintsPath(x.org.id)), listDocs(`organizations/${x.org.id}/vendors`)]);
            if (before.some((c) => str(c.data.noticeId) === x.n.id && str(c.data.email) === x.email && str(c.data.status) === 'open')) throw new HttpError(409, 'Your earlier complaint is still open.');
            const mine = vendors.filter((v) => str(o(v.data.contact).email).toLowerCase() === x.email).map((v) => v.id);
            const took = interests.some((i) => str(i.data.noticeId) === x.n.id && str(i.data.email) === x.email) || objs(x.k.data.invites).some((i) => mine.includes(str(i.vendorId)));
            const told = Date.parse(str(o(x.k.data.awardNotice).at)), wait = Math.max(TENDER_STANDSTILL, Number(o(o(x.k.data.rules).limits).standstillDays) || 0) * DAY, late = Number.isFinite(told) && Date.now() > told + wait;
            const f = body.file ? await keepFile(x.org.id, body.file, x.email) : null, id = await number(x.org.id, 'CMP'), at = nowIso();
            await writeDoc(`${complaintsPath(x.org.id)}/${id}`, {
                noticeId: x.n.id, number: str(x.n.data.number), title: str(x.n.data.title), caseId: x.k.id, company, name, email: x.email, about, grounds, remedy, files: f ? [f] : [], status: 'open', receivedAt: at, dueAt: new Date(Date.now() + 10 * DAY).toISOString(), entitled: took, late, holds: took && !late,
                history: [{ at, by: 'public', byName: `${name}, ${company}`, action: 'received', note: took ? (late ? 'After the waiting time' : 'Holds the contract') : 'Not known as a participant' }],
            }, { exists: false });
            await said(meta, x.org.id, 'complaint', id, x.email, `${company}: ${about}`);
            return { ok: true, id, holds: took && !late };
        }),
    ],

    // ----- Inside MEMS -----

    'POST /api/org/procurement/tenders/list': [
        orgRoute('org.procurement.tenders.list', 'PRC.case.view', async (ctx) => {
            needView(ctx);
            const [cases, notices, interests, complaints, portal] = await Promise.all([listDocs(`organizations/${ctx.orgId}/procurement_quotations`), listDocs(noticesPath(ctx.orgId)), listDocs(interestsPath(ctx.orgId)), listDocs(complaintsPath(ctx.orgId)), getDoc(`organizations/${ctx.orgId}/procurement_setup/tender_portal`)]);
            const by = new Map(cases.map((c) => [c.id, c.data])), base = publicBase(), page = str(portal?.data.id) && base ? `${base}#/tenders/${str(portal!.data.id)}` : '';
            const ready = cases.filter((c) => str(o(c.data.review).mode) === 'open_tender' && str(c.data.status) === 'sourcing' && !str(o(c.data.tender).noticeId) && Number(o(o(c.data.rules).limits).tenderDays) > 0);
            return {
                page, today: nowIso(),
                notices: [
                    ...ready.map((c) => ({ id: '', caseId: c.id, number: str(c.data.number), title: str(c.data.requirementTitle) || str(objs(c.data.lines)[0]?.itemName), status: 'to_publish', publishedAt: '', closingAt: str(o(c.data.review).closingAt), interested: 0, complaints: 0, link: '', days: Number(o(o(c.data.rules).limits).tenderDays) || 0, canPublish: can(ctx, 'PRC.tender.publish') && !involvedIn(c.data).includes(ctx.uid), criteria: [] as unknown[] })),
                    ...notices.map((n) => { const k = by.get(str(n.data.caseId)) ?? {}, v = publicView(n, k, false); return { id: n.id, caseId: str(n.data.caseId), number: v.number, title: v.title, status: v.status, publishedAt: v.publishedAt, closingAt: v.closingAt, interested: interests.filter((i) => str(i.data.noticeId) === n.id).length, complaints: complaints.filter((c) => str(c.data.noticeId) === n.id).length, link: page ? `${page}/${n.id}` : '', days: 0, canPublish: false, criteria: [] }; }),
                ].sort((a, b) => b.number.localeCompare(a.number)),
                interests: interests.map((i) => ({ id: i.id, number: str(i.data.number), caseId: str(i.data.caseId), company: str(i.data.company), name: str(i.data.name), country: str(i.data.country), registration: str(i.data.registration), email: str(i.data.email), phone: str(i.data.phone), about: str(i.data.about), vendorId: str(i.data.vendorId), status: str(i.data.status), askedAt: str(i.data.askedAt), reason: str(i.data.reason) })).sort((a, b) => b.askedAt.localeCompare(a.askedAt)),
                complaints: complaints.map((c) => ({ id: c.id, number: str(c.data.number), caseId: str(c.data.caseId), company: str(c.data.company), about: str(c.data.about), status: str(c.data.status), receivedAt: str(c.data.receivedAt), dueAt: str(c.data.dueAt), holds: holds(c.data, by.get(str(c.data.caseId)) ?? {}) })).sort((a, b) => b.id.localeCompare(a.id)),
                can: { answer: can(ctx, 'PRC.quotes.manage'), decide: can(ctx, 'PRC.complaint.decide') },
            };
        }),
    ],
    'POST /api/org/procurement/tenders/publish': [
        orgRoute('org.procurement.tenders.publish', 'PRC.tender.publish', async (ctx) => {
            requireProcurement(ctx);
            const { change, evaluationConfig } = await import('./quotations');
            const scope = text(ctx.body.scope, 3000), eligibility = text(ctx.body.eligibility, 2000), terms = text(ctx.body.terms, 2000), title = line(ctx.body.title, 140);
            if (title.length < 5 || scope.length < 20 || eligibility.length < 20) throw new HttpError(400, 'Enter a title, what is bought and who may take part (at least 20 characters each).');
            if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the text names no brand or condition that shuts out suppliers without reason.');
            if (!publicBase()) throw new HttpError(409, 'The public address of MEMS is not configured on the server.');
            const cfg = await evaluationConfig(ctx.orgId), portal = await portalId(ctx.orgId), kase = await getDoc(casePath(ctx.orgId, str(ctx.body.id)));
            if (!kase || !/^QTN\d{9}$/.test(kase.id)) throw new HttpError(404, 'Quotation not found.');
            const id = str(o(kase.data.tender).noticeId) || (await number(ctx.orgId, 'TND')), at = nowIso();
            await change(ctx, { id: kase.id }, 'tender.publish', false, async (d) => {
                if (str(d.status) !== 'sourcing' || str(o(d.review).mode) !== 'open_tender') throw new HttpError(409, 'Only an open tender that collects offers is published.');
                if (str(o(d.tender).noticeId)) throw new HttpError(409, 'This tender is already published.');
                if (involvedIn(d).includes(ctx.uid) && !bypass(ctx, 'prc.tender.publisher_independence')) throw new HttpError(403, 'You prepare or evaluate this tender, so someone else must publish it.');
                const days = Number(o(o(d.rules).limits).tenderDays) || 0, closing = Date.parse(str(o(d.review).closingAt));
                if (!(closing >= Date.now() + days * DAY - 3_600_000) && !(solo(ctx, d) && closing > Date.now() && bypass(ctx, 'prc.tender.open_days'))) throw new HttpError(409, `An open tender stays open for at least ${days} days. The buyer must set a later closing time first.`);
                await writeDoc(`${noticesPath(ctx.orgId)}/${id}`, { caseId: kase.id, number: str(d.number) || kase.id, title, scope, eligibility, terms, criteria: cfg.criteria.filter((c) => c.enabled && c.weight > 0).map((c) => ({ label: c.label, weight: c.weight })), publishedAt: at, publishedBy: ctx.uid, publishedByName: nameOf(ctx.me?.data ?? {}), changes: [] }, { exists: false });
                return { patch: { tender: { noticeId: id, publishedAt: at, publishedBy: ctx.uid } }, event: 'tender published', note: `${id}, open until ${str(o(d.review).closingAt)}`, label: 'Tender published' };
            });
            return { ok: true, id, link: `${publicBase()}#/tenders/${portal}/${id}` };
        }),
    ],
    // Every company that asks to take part gets an answer.
    'POST /api/org/procurement/tenders/interest': [
        orgRoute('org.procurement.tenders.interest', 'PRC.quotes.manage', async (ctx) => {
            requireProcurement(ctx);
            const path = `${interestsPath(ctx.orgId)}/${str(ctx.body.id)}`, doc = /^TND_\d{8}_[a-f0-9]{16}$/.test(str(ctx.body.id)) ? await getDoc(path) : null, action = str(ctx.body.action), reason = text(ctx.body.reason, 600);
            if (!doc) throw new HttpError(404, 'Not found.');
            if (str(doc.data.status) !== 'asked') throw new HttpError(409, 'This company already has an answer.');
            const { quotationRoutes } = await import('./quotations'), { supplierQuoteRoutes, sendSupplierEmail } = await import('./supplierQuote');
            let vendorId = str(doc.data.vendorId);
            if (action === 'invite') {
                vendorId = str(ctx.body.vendorId) || vendorId;
                if (!vendorId) throw new HttpError(400, 'Register the company as a supplier first, then choose it here.');
                const kase = await getDoc(casePath(ctx.orgId, str(doc.data.caseId)));
                if (!objs(kase?.data.invites).some((i) => str(i.vendorId) === vendorId)) await runAs(ctx, quotationRoutes['POST /api/org/procurement/quotes/invite'], { id: str(doc.data.caseId), vendorId, note: `Asked through the public tender page (${str(doc.data.noticeId)})` });
                await runAs(ctx, supplierQuoteRoutes['POST /api/org/procurement/quotes/link/send'], { id: str(doc.data.caseId), vendorId });
            } else if (action === 'refuse') {
                if (reason.length < 20) throw new HttpError(400, 'Give the company the reason (at least 20 characters).');
                await sendSupplierEmail(str(doc.data.email), `Tender ${str(doc.data.number)}`, mail(`<p>Dear ${esc(str(doc.data.company))},</p><p>${esc(orgName(ctx.org))} cannot accept your request to take part in tender <strong>${esc(str(doc.data.number))}</strong>.</p><p>Reason: ${esc(reason)}</p><p>If you disagree, you can complain on the public page of the tender.</p>`));
            } else throw new HttpError(400, 'Choose an answer.');
            if (!(await writeDoc(path, { ...doc.data, status: action === 'invite' ? 'invited' : 'refused', reason, vendorId, answeredBy: ctx.uid, answeredAt: nowIso() }, { updateTime: doc.updateTime }))) throw new HttpError(409, 'Someone else just answered.');
            await record(ctx, `org.procurement.tenders.${action}`, doc.id, `${str(doc.data.company)}${reason ? `: ${reason}` : ''}`);
            return { ok: true };
        }),
    ],
    'POST /api/org/procurement/tenders/complaint': [
        orgRoute('org.procurement.tenders.complaint', 'PRC.case.view', async (ctx) => {
            needView(ctx);
            const c = /^CMP_\d{8}$/.test(str(ctx.body.id)) ? await getDoc(`${complaintsPath(ctx.orgId)}/${str(ctx.body.id)}`) : null, k = c ? await getDoc(casePath(ctx.orgId, str(c.data.caseId))) : null;
            if (!c || !k) throw new HttpError(404, 'Complaint not found.');
            await record(ctx, 'org.procurement.tenders.complaint.view', c.id, '');
            const involved = involvedIn(k.data).includes(ctx.uid) && !solo(ctx, k.data);
            return { id: c.id, ...Object.fromEntries(['number', 'title', 'caseId', 'company', 'name', 'email', 'about', 'grounds', 'remedy', 'status', 'receivedAt', 'dueAt', 'decidedAt', 'decidedByName', 'decision', 'publicSummary'].map((x) => [x, str(c.data[x])])), entitled: c.data.entitled === true, late: c.data.late === true, holds: holds(c.data, k.data), files: objs(c.data.files), history: objs(c.data.history).slice().reverse(), can: { decide: can(ctx, 'PRC.complaint.decide') && !involved && str(c.data.status) === 'open' }, why: can(ctx, 'PRC.complaint.decide') && involved ? 'You took part in this purchase, so someone else must decide.' : '' };
        }),
    ],
    'POST /api/org/procurement/tenders/complaint/decide': [
        orgRoute('org.procurement.tenders.complaint.decide', 'PRC.complaint.decide', async (ctx) => {
            requireProcurement(ctx);
            const path = `${complaintsPath(ctx.orgId)}/${str(ctx.body.id)}`, c = /^CMP_\d{8}$/.test(str(ctx.body.id)) ? await getDoc(path) : null, k = c ? await getDoc(casePath(ctx.orgId, str(c.data.caseId))) : null, action = str(ctx.body.action), decision = text(ctx.body.decision, 3000), summary = text(ctx.body.publicSummary, 600);
            if (!c || !k) throw new HttpError(404, 'Complaint not found.');
            if (str(c.data.status) !== 'open') throw new HttpError(409, 'This complaint is already decided.');
            if (involvedIn(k.data).includes(ctx.uid) && !(solo(ctx, k.data) && bypass(ctx, 'prc.tender.complaint_independence'))) throw new HttpError(403, 'You took part in this purchase, so someone else must decide.');
            const at = nowIso(), byName = nameOf(ctx.me?.data ?? {});
            let next: Obj;
            if (action === 'hold') {
                if (c.data.holds === true) throw new HttpError(409, 'The contract is already on hold.');
                if (decision.length < 10) throw new HttpError(400, 'Say why the contract waits (at least 10 characters).');
                next = { holds: true };
            } else {
                if (!['dismissed', 'upheld'].includes(action)) throw new HttpError(400, 'Choose a decision.');
                if (decision.length < 30 || summary.length < 20) throw new HttpError(400, 'Write the reasons (at least 30 characters) and the summary for the public page (at least 20).');
                if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you read the complaint and the record of the purchase.');
                // A complaint found right always stops the contract, also when the company was not a participant.
                next = { status: action, decision, publicSummary: summary, decidedAt: at, decidedBy: ctx.uid, decidedByName: byName, holds: action === 'upheld' ? true : c.data.holds === true, told: false };
            }
            const saved: Obj = { ...c.data, ...next, history: [...objs(c.data.history), { at, by: ctx.uid, byName, action: action === 'hold' ? 'contract held' : action, note: decision.slice(0, 300) }] };
            if (!(await writeDoc(path, saved as Doc['data'], { updateTime: c.updateTime }))) throw new HttpError(409, 'Someone else just changed this complaint.');
            await record(ctx, `org.procurement.tenders.complaint.${action}`, c.id, decision.slice(0, 400));
            let told = true;
            if (action !== 'hold') {
                const { sendSupplierEmail } = await import('./supplierQuote');
                try {
                    await sendSupplierEmail(str(c.data.email), `Decision on your complaint ${c.id}`, mail(`<p>Dear ${esc(str(c.data.name))},</p><p>${esc(orgName(ctx.org))} has decided your complaint about tender <strong>${esc(str(c.data.number))}</strong>: it was <strong>${action === 'upheld' ? 'found right' : 'not accepted'}</strong>.</p><p style="white-space:pre-line">${esc(decision)}</p><p>This decision does not take away any right you have to go to a public review body or a court.</p>`));
                    const now = await getDoc(path); if (now) await writeDoc(path, { ...now.data, told: true }, { updateTime: now.updateTime });
                } catch { told = false; }
            }
            return { ok: true, told };
        }),
    ],
    'POST /api/org/procurement/tenders/file': [
        orgRoute('org.procurement.tenders.file', 'PRC.case.view', async (ctx) => {
            needView(ctx);
            const c = /^CMP_\d{8}$/.test(str(ctx.body.id)) ? await getDoc(`${complaintsPath(ctx.orgId)}/${str(ctx.body.id)}`) : null, m = objs(c?.data.files).find((f) => str(f.id) === str(ctx.body.fileId)), f = m ? await getDoc(`organizations/${ctx.orgId}/tender_files/${str(m.id)}`) : null;
            if (!f) throw new HttpError(404, 'File not found.');
            await record(ctx, 'org.procurement.tenders.file', c!.id, str(f.data.name));
            return { name: str(f.data.name), type: str(f.data.type), data: str(f.data.data) };
        }),
    ],
};
const MAGIC: Record<string, string> = { 'application/pdf': 'JVBERi', 'image/jpeg': '/9j/', 'image/png': 'iVBORw' };
async function keepFile(orgId: string, raw: unknown, by: string) {
    const f = o(raw), type = str(f.type), data = str(f.data), magic = MAGIC[type];
    if (!magic || data.length > 620_000 || !data.startsWith(`data:${type};base64,${magic}`) || !/^data:[a-z/]+;base64,[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(400, 'Attach a PDF, JPEG or PNG of up to 450 KB.');
    const id = newToken().id.slice(0, 24), name = line(f.name, 120) || 'document';
    await writeDoc(`organizations/${orgId}/tender_files/${id}`, { name, type, data, uploadedBy: by, uploadedAt: nowIso() }, { exists: false });
    return { id, name };
}
/** Tells readers of a published tender that its closing time moved. */
export async function noteClosing(orgId: string, noticeId: string, from: string, to: string): Promise<void> {
    const n = noticeId ? await getDoc(`${noticesPath(orgId)}/${noticeId}`) : null;
    if (n) await writeDoc(`${noticesPath(orgId)}/${noticeId}`, { ...n.data, changes: [...objs(n.data.changes), { at: nowIso(), text: `Closing time moved from ${from.slice(0, 16).replace('T', ' ')} to ${to.slice(0, 16).replace('T', ' ')} UTC` }] }, { updateTime: n.updateTime });
}
