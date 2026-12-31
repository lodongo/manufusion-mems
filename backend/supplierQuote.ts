import { laborAsk, laborQuote } from './prjWork';
import { takeLock } from './recordLock';
import { portalLinkLives } from './supplierPortal';
import { briefOf, fewGate, scoreOffers, supplierSide, supplierTask } from './sourcing';
import { PAST, readAnswers } from '../src/shared/scopeRfp';
import { itemRef } from '../src/shared/rfpCodes';
import { isTest, mailSubject, mailTo, solo } from './testRecords';
import { CONDUCT } from '../src/shared/supplierConduct';
import { conductPath, signCode, signedNow } from './supplierConduct';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc, type RequestMeta } from './core';
import { orgRoute, publicRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { audit } from './audit';
import { can } from './procurementSetup';
import { metaList, vendorsPath } from './vendors';
import { CHARGE_TYPES } from '../src/shared/procurementCharges';
import { getAuthority } from './procurementPolicy';
import { entityOfLines } from './procurementRules';
import { caseLimits, casesPath, change, closingPassed, entryRule, gapsOf, isSealed, latestRates, prospectFor, readQuote } from './quotations';
import { esc, secret } from './purchaseOrders';
import { ask, envelopeOf, forSupplier, messagesOf, passedOf, questionsOpen, reply, technicalPath, waitingFor } from './rfp';

// ---------------------------------------------------------------------------
// Suppliers enter their own quotations through a secure link; no MEMS account is needed.
//
//   supplier_quote_links/{sha256 of the token}                        one supplier, one quotation, until closing
//   organizations/{org}/procurement_quotations/{QTN}/sealed/{vendor}  a sealed quotation (AES-256-GCM)
//   organizations/{org}/procurement_quotations/{QTN}/sealed_files/…   its documents, encrypted the same way
//   organizations/{org}/procurement_seal_keys/{QTN}                   the key of one case, never sent to any screen
//
// The link alone opens nothing: a one-time code goes to the supplier's email on record. Tokens, codes and sessions are
// stored as hashes. Suppliers never learn who else was invited. Where prices are sealed, not even the buyer can see
// them until closing, when the required number of authorized people open them together.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const line = (v: unknown, n: number) => str(v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const same = (a: string, b: string) => a.length === b.length && a.length > 0 && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const nameOf = (u: Doc) => [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email);
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const CODE_MINUTES = 10, CODE_TRIES = 5, SESSION_MINUTES = 60, MAX_FILES = 5, MAX_FILE_CHARS = 620_000;
const MAGIC: Record<string, string> = { 'application/pdf': 'JVBERi', 'image/jpeg': '/9j/', 'image/png': 'iVBORw0KGgo' };
const linkPath = (id: string) => `supplier_quote_links/${id}`;
const DEAD = 'This link is not valid any more. Ask the buyer for a new one.';

// ----- Email -----

export async function sendSupplierEmail(to: string, subject: string, html: string, replyTo = ''): Promise<void> {
    const [key, from] = await Promise.all([secret('RESEND_API_KEY'), secret('PO_FROM_EMAIL')]);
    if (!key || !from) throw new HttpError(409, 'The email service is not set up, so secure links cannot be sent. Ask the administrator to set RESEND_API_KEY and PO_FROM_EMAIL on the server.');
    const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [to], subject, html, reply_to: replyTo || undefined }) });
    if (!res.ok) throw new HttpError(502, `The email service refused the message (${res.status}). Try again in a moment.`);
}
const maskEmail = (e: string) => e.replace(/^(.).*(@.*)$/, (_m, a: string, b: string) => `${a}•••${b}`);
const page = (body: string) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px">${body}</div>`;

// ----- Sealing -----

/** The key of a case. When the server holds MEMS_SEAL_KEY the stored half is useless without it. */
async function sealKey(orgId: string, caseId: string, create: boolean): Promise<Buffer> {
    const path = `organizations/${orgId}/procurement_seal_keys/${caseId}`;
    let doc = await getDoc(path);
    if (!doc && create) {
        await writeDoc(path, { half: randomBytes(32).toString('base64'), wrapped: (process.env.MEMS_SEAL_KEY ?? '').length >= 32, createdAt: nowIso() }, { exists: false });
        doc = await getDoc(path);
    }
    const half = Buffer.from(str(doc?.data.half), 'base64');
    if (half.length !== 32) throw new HttpError(500, 'The sealed prices cannot be opened: their key is missing.');
    if (doc!.data.wrapped !== true) return half;
    const server = process.env.MEMS_SEAL_KEY ?? '';
    if (server.length < 32) throw new HttpError(500, 'The sealed prices cannot be opened: the server key MEMS_SEAL_KEY is missing.');
    return createHmac('sha256', server).update(half).digest();
}
/** The case and supplier are bound to the cipher text, so a sealed quotation cannot be moved to another one. */
export function seal(key: Buffer, plain: string, bound: string): Obj {
    const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(bound));
    const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]).toString('base64');
    return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data };
}
export function unseal(key: Buffer, box: Obj, bound: string): string {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(str(box.iv), 'base64'));
    d.setAAD(Buffer.from(bound));
    d.setAuthTag(Buffer.from(str(box.tag), 'base64'));
    return Buffer.concat([d.update(Buffer.from(str(box.data), 'base64')), d.final()]).toString('utf8');
}

/** How long the buyer asks prices to hold after closing (order settings; 30 days unless changed). */
const validityAsked = async (orgId: string) => { const v = (await getDoc(`organizations/${orgId}/procurement_setup/orders`))?.data.quoteValidityDays; return Number.isInteger(v) ? Number(v) : 30; };

// ----- The supplier's side -----

export interface Open { id: string; link: Doc; orgId: string; caseId: string; vendorId: string; org: Doc; kase: Doc; vendor: Doc }
async function openLink(token: unknown, meta: RequestMeta): Promise<Open> {
    await rateLimit('supplier-quote', meta.ip, 120, 600);
    const t = str(token);
    if (!TOKEN.test(t)) throw new HttpError(404, DEAD);
    const id = hash(t), link = await getDoc(linkPath(id));
    if (!link || str(link.data.status) !== 'active') throw new HttpError(404, DEAD);
    const orgId = str(link.data.orgId), caseId = str(link.data.caseId), vendorId = str(link.data.vendorId);
    const [org, kase, vendor] = await Promise.all([getDoc(`organizations/${orgId}`), getDoc(`${casesPath(orgId)}/${caseId}`), getDoc(`${vendorsPath(orgId)}/${vendorId}`)]);
    if (!org || !kase || !vendor || !['active', ''].includes(str(org.data.status) || 'active') || (str(kase.data.status) !== 'sourcing' && !supplierTask(kase.data, vendorId) && !(str(kase.data.status) === 'recommended' && isObj(kase.data.agreement) && str(o(kase.data.recommendation).vendorId) === vendorId)) || (str(vendor.data.status) !== 'approved' && !prospectFor(kase.data, vendor)) || !objs(kase.data.invites).some((i) => str(i.vendorId) === vendorId && (str(i.linkId) === id || str(link.data.access))) || (str(link.data.access) && !(await portalLinkLives(link.data)))) throw new HttpError(404, DEAD);
    return { id, link, orgId, caseId, vendorId, org, kase, vendor };
}
const orgName = (org: Doc) => str(o(org.data.branding).displayName) || str(org.data.name) || str(org.data.legalName) || 'The buyer';
export async function log(x: Open, meta: RequestMeta, action: string, details: string, outcome: 'success' | 'failure' | 'denied' = 'success') {
    await audit([{ category: 'procurement', action: `supplier.quote.${action}`, outcome, orgId: x.orgId, meta, actor: { uid: `supplier:${x.vendorId}`, email: str(o(x.vendor.data.contact).email) }, target: { type: 'quotation', id: x.caseId, label: str(x.vendor.data.legalName) }, details: details.slice(0, 400) }]);
}
export async function session(body: Obj, meta: RequestMeta): Promise<Open> {
    const x = await openLink(body.token, meta);
    const s = o(x.link.data.session);
    if (!same(str(s.hash), hash(str(body.session))) || !(Date.parse(str(s.until)) > Date.now())) throw new HttpError(401, 'Your session has ended. Ask for a new code to continue.');
    return x;
}
async function notClosed(x: Open, meta: RequestMeta) {
    if (!closingPassed(x.kase.data)) return;
    await log(x, meta, 'late', 'A quotation was refused after closing', 'denied');
    throw new HttpError(409, 'Quotations have closed. Late quotations are not accepted.');
}
export async function lockCase<T>(orgId: string, id: string, fn: () => Promise<T>): Promise<T> {
    for (let i = 0; i < 5; i++) {
        const release = await takeLock(`organizations/${orgId}/procurement_quotation_locks/${id}`, 'supplier');
        if (release) try { return await fn(); } finally { await release(); }
        await new Promise((r) => setTimeout(r, 400));
    }
    throw new HttpError(409, 'The buyer is updating this request. Try again in a moment.');
}
/** The supplier's own quotation as last saved, sealed or not. */
async function mine(x: Open): Promise<Obj | null> {
    if (o(x.kase.data.review).sealed !== true) return objs(x.kase.data.quotes).find((q) => str(q.vendorId) === x.vendorId && str(q.source) === 'supplier') ?? null;
    const box = await getDoc(`${casesPath(x.orgId)}/${x.caseId}/sealed/${x.vendorId}`);
    return box ? (JSON.parse(unseal(await sealKey(x.orgId, x.caseId, false), box.data, `${x.caseId}|${x.vendorId}`)) as Obj) : null;
}

/** The supplier's own technical envelope as last saved. */
async function technicalOf(x: Open): Promise<Obj | null> {
    const box = await getDoc(`${technicalPath(x.orgId, x.caseId)}/${x.vendorId}`);
    if (!box || str(o(x.kase.data.rfp).techOpenedAt)) return null;
    const t = JSON.parse(unseal(await sealKey(x.orgId, x.caseId, false), box.data, `${x.caseId}|technical|${x.vendorId}`)) as Obj;
    return { answers: o(t.answers), files: objs(t.files).map((a) => ({ id: str(a.id), name: str(a.name) })) };
}

export const supplierQuoteRoutes = {
    'POST /api/supplier/quote/open': [
        publicRoute(async (body, meta) => {
            const x = await openLink(body.token, meta);
            const review = o(x.kase.data.review);
            await log(x, meta, 'open', 'Link opened');
            return { buyer: orgName(x.org), supplier: str(x.vendor.data.legalName), number: str(x.kase.data.number), email: maskEmail(str(x.link.data.to) || mailTo(x.kase.data, str(o(x.vendor.data.contact).email))), closingAt: str(review.closingAt), closed: closingPassed(x.kase.data), clarify: waitingFor(await messagesOf(x.orgId, x.caseId), x.vendorId) || !!supplierTask(x.kase.data, x.vendorId) };
        }),
    ],
    'POST /api/supplier/quote/code': [
        publicRoute(async (body, meta) => {
            const x = await openLink(body.token, meta);
            // After closing a supplier signs in only to answer a clarification.
            if (closingPassed(x.kase.data) && !supplierTask(x.kase.data, x.vendorId) && !waitingFor(await messagesOf(x.orgId, x.caseId), x.vendorId)) await notClosed(x, meta);
            await rateLimit('supplier-quote-code', x.id, 6, 3600);
            const to = str(x.link.data.to) || mailTo(x.kase.data, str(o(x.vendor.data.contact).email));
            if (!to) throw new HttpError(409, 'No email address is on record. Contact the buyer.');
            const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
            await writeDoc(linkPath(x.id), { ...x.link.data, code: { hash: hash(`${x.id}|${code}`), until: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(), tries: 0 }, updatedAt: nowIso() });
            // Only a link the super admin made for a test purchase shows its code.
            if (x.link.data.showCode === true && isTest(x.kase.data)) { await log(x, meta, 'code', 'Code shown for a test'); return { ok: true, email: maskEmail(to), minutes: CODE_MINUTES, code }; }
            await sendSupplierEmail(to, mailSubject(x.kase.data, `Your code for quotation ${str(x.kase.data.number)}`), page(`<p>Your one-time code is</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>It works for ${CODE_MINUTES} minutes. ${esc(orgName(x.org))} will never ask you for this code by phone or email.</p>`));
            await log(x, meta, 'code', 'One-time code sent');
            return { ok: true, email: maskEmail(to), minutes: CODE_MINUTES };
        }),
    ],
    'POST /api/supplier/quote/verify': [
        publicRoute(async (body, meta) => {
            const x = await openLink(body.token, meta);
            await rateLimit('supplier-quote-verify', x.id, 20, 3600);
            const c = o(x.link.data.code), tries = Number(c.tries) || 0;
            if (!str(c.hash) || !(Date.parse(str(c.until)) > Date.now()) || tries >= CODE_TRIES) throw new HttpError(401, 'This code has expired. Ask for a new one.');
            // The attempt is counted before the code is compared, so parallel guesses cannot go past the limit.
            if (!(await writeDoc(linkPath(x.id), { ...x.link.data, code: { ...c, tries: tries + 1 } }, x.link.updateTime ? { updateTime: x.link.updateTime } : undefined))) throw new HttpError(409, 'Try again in a moment.');
            if (!same(str(c.hash), hash(`${x.id}|${str(body.code).replace(/\D/g, '')}`))) {
                await log(x, meta, 'code_wrong', `Wrong code, attempt ${tries + 1}`, 'denied');
                throw new HttpError(401, `That code is not right. ${CODE_TRIES - tries - 1} attempt(s) left.`);
            }
            const s = randomBytes(32).toString('base64url');
            await writeDoc(linkPath(x.id), { ...x.link.data, code: null, session: { hash: hash(s), until: new Date(Date.now() + SESSION_MINUTES * 60_000).toISOString() }, updatedAt: nowIso() });
            await log(x, meta, 'signin', 'Code accepted');
            return { session: s, minutes: SESSION_MINUTES };
        }),
    ],
    'POST /api/supplier/quote/load': [
        publicRoute(async (body, meta) => {
            const x = await session(body, meta);
            const d = x.kase.data, review = o(d.review);
            const [terms, incoterms, rates, saved] = await Promise.all([metaList('vendorPaymentTerms'), metaList('vendorIncoterms'), latestRates(str(x.org.data.currencyCode)), mine(x)]);
            return {
                buyer: orgName(x.org), supplier: str(x.vendor.data.legalName), number: str(d.number), closingAt: str(review.closingAt), closed: closingPassed(d), sealed: review.sealed === true,
                currencies: rates.list.length ? rates.list : [{ code: str(x.org.data.currencyCode), name: '' }], currency: str(x.vendor.data.currencyCode) || str(x.org.data.currencyCode), validityDays: await validityAsked(x.orgId),
                paymentTerms: terms.map((t) => ({ code: t.code, label: t.label })), incoterms: incoterms.map((t) => ({ code: t.code, label: t.label })), chargeTypes: CHARGE_TYPES, maxFiles: MAX_FILES,
                documents: [...objs(d.documents), ...objs(d.drawings)].map((x) => ({ id: str(x.id), name: str(x.name) })),
                scope: isObj(o(d.rfp).brief) ? { ...supplierSide(d, x.vendorId), brief: { weights: o(o(d.rfp).brief).weights, passMark: o(o(d.rfp).brief).passMark, questions: briefOf(d)!.questions.filter((q) => q.id !== PAST) }, items: objs(o(d.rfp).asks).map((a) => ({ key: str(a.key), ref: itemRef({ key: str(a.key), type: str(a.type) }), name: str(a.name), attributes: objs(a.attributes) })) } : null,
                messages: forSupplier(await messagesOf(x.orgId, x.caseId), x.vendorId), questionsUntil: new Date((Date.parse(str(review.closingAt)) || 0) - (Number(o(d.rfp).questionDays) || 0) * 86_400_000).toISOString(),
                documentNeeded: (await getAuthority(x.orgId, await entityOfLines(x.orgId, objs(d.lines)))).sourcing[0]?.document === true,
                rfp: objs(o(d.rfp).criteria).length ? { criteria: objs(o(d.rfp).criteria).map((c) => ({ code: str(c.code), label: str(c.label), weight: Number(c.weight) || 0 })), techWeight: Number(o(d.rfp).techWeight) || 0, passMark: Number(o(d.rfp).passMark) || 0, technical: await technicalOf(x) } : null,
                // Only what the supplier needs to price: never budgets, cost centers, last prices or other suppliers.
                conduct: isTest(d) || signedNow((await getDoc(`${conductPath(x.orgId)}/${x.vendorId}`))?.data) ? null : CONDUCT, declined: str(objs(d.invites).find((i) => str(i.vendorId) === x.vendorId)?.status) === 'declined',
                lines: objs(d.lines).map((l) => ({ no: Number(l.no), item: str(l.itemName) || str(l.requirement), description: str(l.requirement), quantity: Number(l.quantity) || 0, unit: str(l.unit), dateRequired: str(l.dateRequired), service: str(l.type) === 'service', full: str(l.partRule) === 'none' })),
                labor: await laborAsk(x.orgId, d),
                quote: saved ? { ...saved, attachments: objs(saved.attachments).map((a) => ({ id: str(a.id), name: str(a.name) })) } : null,
            };
        }),
    ],
    // The specification and drawings that the project gave to every supplier.
    'POST /api/supplier/quote/document': [
        publicRoute(async (body, meta) => {
            const x = await session(body, meta), f = objs(x.kase.data.documents).find((y) => str(y.id) === str(body.documentId));
            await rateLimit('supplier-quote-document', x.id, 120, 3600);
            const drawing = f ? null : objs(x.kase.data.drawings).find((y) => str(y.id) === str(body.documentId));
            if (drawing) { const y = await (await import('./prjFiles')).readFile(x.orgId, str(drawing.id)); if (!y) throw new HttpError(404, 'Document not found.'); await log(x, meta, 'document', `Opened ${y.name}`); return y; }
            const file = f ? await getDoc(`organizations/${x.orgId}/procurement_requirements/${str(x.kase.data.requirementId)}/attachments/${str(f.id)}`) : null;
            if (!file) throw new HttpError(404, 'Document not found.');
            await log(x, meta, 'document', `Opened ${str(file.data.name)}`);
            return { name: str(file.data.name), type: str(file.data.type), data: str(file.data.data) };
        }),
    ],
    'POST /api/supplier/quote/save': [
        publicRoute(async (body, meta) => {
            const first = await session(body, meta);
            await notClosed(first, meta);
            await rateLimit('supplier-quote-save', first.id, 40, 3600);
            if (body.accurate !== true) throw new HttpError(400, 'Confirm that the prices are accurate and that you may submit them for your company.');
            const orgCurrency = str(first.org.data.currencyCode);
            // The code of conduct is signed with the first quotation, so nothing waits for it later.
            // A test signs nothing in the supplier's name.
            if (!isTest(first.kase.data) && !signedNow((await getDoc(`${conductPath(first.orgId)}/${first.vendorId}`))?.data)) {
                const signer = line(body.signer, 80);
                if (body.conduct !== true || signer.length < 3) throw new HttpError(400, 'Read the code of conduct, enter your name and accept it.');
                await signCode(first.orgId, first.vendor, signer, '', 'with a quotation');
                await log(first, meta, 'conduct', `Code of conduct signed by ${signer}`);
            }
            return lockCase(first.orgId, first.caseId, async () => {
                const x = await session(body, meta);
                await notClosed(x, meta);
                const d = x.kase.data, sealed = o(d.review).sealed === true;
                const prior = await mine(x);
                const rates = await latestRates(orgCurrency);
                const cur = str(body.currency).toUpperCase();
                const fx = cur === orgCurrency ? 1 : (rates.list.some((c) => c.code === cur) ? rates.rate(cur) : null);
                const read = await readQuote({ org: x.org }, { ...body, fxRate: fx }, d, x.vendor, prior ?? undefined);
                const labor = await laborQuote(x.orgId, d, body.labor, objs(read.lines)); if (labor.length) read.labor = labor;
                const dir = `${casesPath(x.orgId)}/${x.caseId}`, at = nowIso();
                const key = sealed ? await sealKey(x.orgId, x.caseId, true) : null;
                // Documents: keep the ones still listed, add the new ones.
                const keep = new Set((Array.isArray(body.keepFiles) ? body.keepFiles : []).map(str));
                const store = async (kept: Obj[], fresh: Obj[]) => {
                const attachments = [...kept];
                if (attachments.length + fresh.length > MAX_FILES) throw new HttpError(400, `Attach up to ${MAX_FILES} documents.`);
                for (const f of fresh) {
                    const type = str(f.type), data = str(f.data), magic = MAGIC[type];
                    if (!magic || data.length > MAX_FILE_CHARS || !data.startsWith(`data:${type};base64,${magic}`) || !/^data:[a-z/]+;base64,[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(400, 'Attach PDF, JPEG or PNG documents of up to 450 KB each.');
                    const fileId = `${x.caseId}_S${randomBytes(6).toString('hex')}`, name = line(f.name, 120) || 'quotation';
                    if (key) await writeDoc(`${dir}/sealed_files/${fileId}`, { vendorId: x.vendorId, ...seal(key, JSON.stringify({ name, type, data }), `${x.caseId}|${fileId}`), at }, { exists: false });
                    else await writeDoc(`${dir}/files/${fileId}`, { name, type, data, uploadedBy: `supplier:${x.vendorId}`, uploadedAt: at }, { exists: false });
                    attachments.push({ id: fileId, name, type, size: Math.round((data.length * 3) / 4), uploadedAt: at, uploadedBy: str(x.vendor.data.legalName) });
                }
                return attachments;
                };
                const criteria = objs(o(d.rfp).criteria), boxT = criteria.length ? await getDoc(`${technicalPath(x.orgId, x.caseId)}/${x.vendorId}`) : null;
                let technical: Obj | null = null;
                if (criteria.length) {
                    const t = o(body.technical), old = boxT ? (JSON.parse(unseal(key!, boxT.data, `${x.caseId}|technical|${x.vendorId}`)) as Obj) : {}, answers: Obj = {};
                    if (t.noPrices !== true) throw new HttpError(400, 'Confirm that the technical part mentions no price.');
                    const brief = briefOf(d), kept = new Set((Array.isArray(t.keepFiles) ? t.keepFiles : []).map(str));
                    if (brief) { const r = readAnswers(brief, t.answers, objs(t.files).length > 0 || objs(old.files).some((a) => kept.has(str(a.id)))); if (r.gaps.length) throw new HttpError(400, `Technical part, still needed: ${r.gaps.slice(0, 6).join('; ')}${r.gaps.length > 6 ? ` and ${r.gaps.length - 6} more` : ''}.`); Object.assign(answers, r.answers); }
                    else for (const c of criteria) { const a = str(o(t.answers)[str(c.code)]).replace(/\r\n/g, '\n').trim().slice(0, 4000); if (a.length < 20) throw new HttpError(400, `Technical part, ${str(c.label)}: answer in at least 20 characters.`); answers[str(c.code)] = a; }
                    const keepT = new Set((Array.isArray(t.keepFiles) ? t.keepFiles : []).map(str));
                    technical = { answers, files: await store(objs(old.files).filter((a) => keepT.has(str(a.id))), objs(t.files)) };
                }
                const attachments = await store(objs(prior?.attachments).filter((a) => keep.has(str(a.id))), objs(body.files));
                const quote: Obj = { ...read, source: 'supplier', attachments, tech: {}, createdBy: `supplier:${x.vendorId}`, createdByName: str(x.vendor.data.legalName), createdAt: str(prior?.createdAt) || at, updatedAt: at, submission: (Number(prior?.submission) || 0) + 1 };
                const gaps = gapsOf(quote, objs(d.lines), orgCurrency, entryRule(await getAuthority(x.orgId, await entityOfLines(x.orgId, objs(d.lines))), d, quote, orgCurrency));
                if (gaps.length) throw new HttpError(400, `Still needed: ${gaps.join(', ')}.`);
                const plain = JSON.stringify(quote);
                if (technical) { const tp = JSON.stringify({ ...technical, vendorId: x.vendorId, vendorName: str(x.vendor.data.legalName) }); await writeDoc(`${technicalPath(x.orgId, x.caseId)}/${x.vendorId}`, { ...seal(key!, tp, `${x.caseId}|technical|${x.vendorId}`), vendorId: x.vendorId, digest: hash(tp), at }); }
                if (key) {
                    await writeDoc(`${dir}/sealed/${x.vendorId}`, { ...seal(key, plain, `${x.caseId}|${x.vendorId}`), vendorId: x.vendorId, digest: hash(plain), submission: Number(quote.submission), at });
                } else {
                    const quotes = objs(d.quotes), old = quotes.find((q) => str(q.vendorId) === x.vendorId);
                    const seq = old ? Number(d.quoteSeq) || 0 : (Number(d.quoteSeq) || 0) + 1;
                    const full = { ...quote, id: str(old?.id) || `Q${seq}` };
                    await writeDoc(dir, { ...d, quotes: old ? quotes.map((q) => (q === old ? full : q)) : [...quotes, full], quoteSeq: seq, rev: (Number(d.rev) || 0) + 1, version: (Number(d.version) || 1) + 1, updatedAt: at, invites: objs(d.invites).map((i) => (str(i.vendorId) === x.vendorId ? { ...i, status: 'received', note: '' } : i)), history: [...objs(d.history), { at, by: `supplier:${x.vendorId}`, byName: str(x.vendor.data.legalName), action: old ? 'supplier revised the quotation' : 'quotation received from the supplier', note: `Submission ${quote.submission}`, from: str(d.status), to: str(d.status) }] });
                }
                await log(x, meta, 'submit', `Submission ${quote.submission}${sealed ? ', sealed' : ''}, digest ${hash(plain).slice(0, 16)}`);
                return { ok: true, submission: quote.submission, at, receipt: hash(plain).slice(0, 16).toUpperCase() };
            });
        }),
    ],

    // The supplier says it will not quote. It can still quote until closing.
    'POST /api/supplier/quote/decline': [
        publicRoute(async (body, meta) => {
            const first = await session(body, meta), reason = line(body.reason, 300), name = line(body.name, 80);
            await notClosed(first, meta);
            await rateLimit('supplier-quote-save', first.id, 40, 3600);
            if (name.length < 3 || reason.length < 5) throw new HttpError(400, 'Enter your name and a short reason.');
            return lockCase(first.orgId, first.caseId, async () => {
                const x = await session(body, meta), d = x.kase.data;
                if (await mine(x)) throw new HttpError(409, 'You already sent a quotation. Contact the buyer to withdraw it.');
                const at = nowIso(), company = str(x.vendor.data.legalName);
                await writeDoc(`${casesPath(x.orgId)}/${x.caseId}`, { ...d, invites: objs(d.invites).map((i) => (str(i.vendorId) === x.vendorId ? { ...i, status: 'declined', note: reason, answeredAt: at, answeredBy: name } : i)), version: (Number(d.version) || 1) + 1, updatedAt: at, history: [...objs(d.history), { at, by: `supplier:${x.vendorId}`, byName: `${name}, ${company}`, action: 'supplier declined', note: `${company}: ${reason}`, from: str(d.status), to: str(d.status) }] }, x.kase.updateTime ? { updateTime: x.kase.updateTime } : undefined);
                await log(x, meta, 'decline', `${name}: ${reason}`);
                return { ok: true };
            });
        }),
    ],

    'POST /api/supplier/quote/ask': [
        publicRoute(async (body, meta) => {
            const x = await session(body, meta);
            await notClosed(x, meta);
            await ask(x.orgId, x.caseId, x.kase.data, x.vendorId, x.id, body.text);
            // The buyer gets a to-do for it.
            await lockCase(x.orgId, x.caseId, async () => { const p = `${casesPath(x.orgId)}/${x.caseId}`, k = await getDoc(p); if (k) await writeDoc(p, { ...k.data, openQuestions: await questionsOpen(x.orgId, x.caseId), version: (Number(k.data.version) || 1) + 1, updatedAt: nowIso() }); });
            await log(x, meta, 'ask', 'Asked a question');
            return { ok: true };
        }),
    ],
    'POST /api/supplier/quote/reply': [
        publicRoute(async (body, meta) => {
            const x = await session(body, meta);
            await rateLimit('supplier-quote-save', x.id, 40, 3600);
            if (envelopeOf(x.kase.data) !== 'scoring') throw new HttpError(409, 'The technical evaluation has ended.');
            await reply(x.orgId, x.caseId, x.vendorId, str(body.messageId), body.answer);
            await log(x, meta, 'reply', 'Clarified its technical offer');
            return { ok: true };
        }),
    ],

    // ----- The buyer's side -----

    'POST /api/org/procurement/quotes/link/send': [
        orgRoute('org.procurement.quotes.link.send', 'PRC.quotes.manage', async (ctx) => {
            const vendorId = str(ctx.body.vendorId), token = randomBytes(32).toString('base64url'), id = hash(token);
            const base = (process.env.MEMS_PUBLIC_URL || '').replace(/\/?$/, '/');
            if (!/^https:\/\//.test(base)) throw new HttpError(409, 'The public address of MEMS is not configured on the server, so links cannot be sent.');
            let old = '';
            const out = await change(ctx, ctx.body, 'link.send', true, async (d, caseId) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'Decide the mode of procurement first.');
                const closing = str(o(d.review).closingAt);
                if (!closing) throw new HttpError(409, 'Set the closing date and time first (Review).');
                if (closingPassed(d)) throw new HttpError(409, 'Quotations have closed.');
                const inv = objs(d.invites).find((i) => str(i.vendorId) === vendorId);
                const vendor = inv ? await getDoc(`${vendorsPath(ctx.orgId)}/${vendorId}`) : null;
                if (!inv || !vendor || (str(vendor.data.status) !== 'approved' && !prospectFor(d, vendor))) throw new HttpError(409, 'Invite an approved supplier first.');
                const to = mailTo(d, str(o(vendor.data.contact).email));
                if (!to) throw new HttpError(409, 'The supplier has no contact email on record.');
                const at = nowIso();
                await writeDoc(linkPath(id), { orgId: ctx.orgId, caseId, vendorId, status: 'active', createdBy: ctx.uid, createdAt: at, closingAt: closing }, { exists: false });
                try {
                    await sendSupplierEmail(to, mailSubject(d, `Request for quotation ${str(d.number)} from ${orgName(ctx.org)}`), page(`<p>Dear ${esc(str(vendor.data.legalName))},</p><p>${esc(orgName(ctx.org))} invites you to quote for ${objs(d.lines).length} item(s), reference <strong>${esc(d.number)}</strong>.</p><p><a href="${esc(`${base}#/supplier-quote/${token}`)}" style="display:inline-block;background:#0f766e;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Enter your quotation</a></p><p>Closing: ${esc(closing.replace('T', ' ').slice(0, 16))} UTC. You can change your quotation until then. Late quotations are not accepted.</p><p>The link is for your company only. A one-time code is sent to this address when you open it.</p>`), str(ctx.me.data.email));
                } catch (e) {
                    await deleteDoc(linkPath(id));
                    throw e;
                }
                old = str(inv.linkId);
                return { patch: { invites: objs(d.invites).map((i) => (i === inv ? { ...i, linkId: id, linkSentAt: at, linkSentTo: maskEmail(to) } : i)) }, event: old ? 'new secure link sent' : 'secure link sent', note: `${str(inv.vendorName)} (${maskEmail(to)})`, label: `Secure quotation link sent: ${str(inv.vendorName)}` };
            });
            if (old) await deleteDoc(linkPath(old));
            return out;
        }),
    ],

    // In a test the super admin also plays the supplier. The link and its code show on screen, so no email is needed.
    'POST /api/org/procurement/quotes/link/test': [
        orgRoute('org.procurement.quotes.link.test', 'PRC.quotes.manage', async (ctx) => {
            const vendorId = str(ctx.body.vendorId), token = randomBytes(32).toString('base64url'), code = String(randomInt(0, 1_000_000)).padStart(6, '0'), id = hash(token);
            let old = '';
            await change(ctx, ctx.body, 'link.test', true, async (d, caseId) => {
                if (!solo(ctx, d)) throw new HttpError(403, 'Only a test purchase can be answered for the supplier, by the organization super admin while test mode is on.');
                if (str(d.status) !== 'sourcing' || !str(o(d.review).closingAt)) throw new HttpError(409, 'Set the closing date and time first (Review).');
                const inv = objs(d.invites).find((i) => str(i.vendorId) === vendorId), vendor = inv ? await getDoc(`${vendorsPath(ctx.orgId)}/${vendorId}`) : null;
                if (!inv || (str(vendor?.data.status) !== 'approved' && !prospectFor(d, vendor))) throw new HttpError(409, 'Invite an approved supplier first.');
                bypass(ctx, 'prc.quotes.supplier_side');
                const at = nowIso();
                await writeDoc(linkPath(id), { orgId: ctx.orgId, caseId, vendorId, status: 'active', createdBy: ctx.uid, createdAt: at, closingAt: str(o(d.review).closingAt), showCode: true, code: { hash: hash(`${id}|${code}`), until: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(), tries: 0 } }, { exists: false });
                old = str(inv.linkId);
                return { patch: { invites: objs(d.invites).map((i) => (i === inv ? { ...i, linkId: id } : i)) }, event: 'answered for the supplier (test)', note: str(inv.vendorName), label: `Supplier side opened for the test: ${str(inv.vendorName)}` };
            });
            if (old) await deleteDoc(linkPath(old));
            const base = (process.env.MEMS_PUBLIC_URL || '').replace(/\/?$/, '/');
            return { token, code, minutes: CODE_MINUTES, url: /^https:\/\//.test(base) ? `${base}#/supplier-quote/${token}` : '' };
        }),
    ],

    // Sealed prices open only after closing, when the required people confirmed. The opening record is never edited.
    'POST /api/org/procurement/quotes/opening/confirm': [
        orgRoute('org.procurement.quotes.opening.confirm', 'PRC.quotes.open', async (ctx) =>
            change(ctx, ctx.body, 'opening', false, async (d, caseId) => {
                if (str(d.status) !== 'sourcing' || !isSealed(d)) throw new HttpError(409, 'There are no sealed prices to open.');
                if (!closingPassed(d)) throw new HttpError(409, 'Sealed prices stay sealed until the closing time.');
                const envelope = envelopeOf(d);
                if (envelope === 'scoring') throw new HttpError(409, 'The prices stay sealed until the technical offers are scored.');
                const few = envelope === 'technical' ? fewGate(d, (await listDocs(`${casesPath(ctx.orgId)}/${caseId}/technical`)).length) : '';
                if (few) throw new HttpError(409, few);
                const unanswered = envelope === 'technical' ? await questionsOpen(ctx.orgId, caseId) : 0;
                if (unanswered) throw new HttpError(409, `${unanswered} supplier question(s) have no answer yet (Quotations, Questions).`);
                if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you attend this opening and have no interest in any supplier.');
                const people = objs(o(d.opening).confirmations);
                const test = solo(ctx, d);
                if (people.some((x) => str(x.uid) === ctx.uid) && !test) throw new HttpError(409, 'You already confirmed. Another authorized person must confirm too.');
                const involved = [...objs(o(d.rfp).scores).map((s) => str(s.uid)), str(d.createdBy), str(o(d.review).reviewedBy), ...objs(d.invites).map((i) => str(i.invitedByUid)), ...objs(d.signs).map((s) => str(s.uid)), ...objs(d.conflicts).map((s) => str(s.uid))];
                if (involved.includes(ctx.uid) && !bypass(ctx, 'prc.quotes.opener_independence')) throw new HttpError(403, 'You buy, evaluate or declared a conflict on this purchase, so someone else must open the prices.');
                const limits = caseLimits(d), at = nowIso();
                const independent = !can(ctx, 'PRC.quotes.manage') && !can(ctx, 'PRC.quotes.evaluate') && !can(ctx, 'PRC.po.manage');
                const next = [...people, { uid: ctx.uid, name: nameOf(ctx.me), at, independent }];
                const missing = limits.independentOpener && !next.some((x) => (x as Obj).independent === true) && !test;
                if (next.length < limits.openers || missing) {
                    if (!(test && bypass(ctx, 'prc.quotes.openers'))) return { patch: { opening: { ...o(d.opening), confirmations: next } }, event: 'opening confirmed', note: `${next.length} of ${limits.openers}${missing ? '; an independent person is still needed' : ''}`, label: `Opening confirmed by ${nameOf(ctx.me)}`, result: { opened: false } };
                }
                const dir = `${casesPath(ctx.orgId)}/${caseId}`;
                const openFiles = async (key: Buffer, by: string, files: Obj[]) => {
                    for (const f of files) {
                        const sf = await getDoc(`${dir}/sealed_files/${str(f.id)}`);
                        if (!sf) throw new HttpError(500, 'A sealed document is missing. Nothing was opened.');
                        await writeDoc(`${dir}/files/${str(f.id)}`, { ...(JSON.parse(unseal(key, sf.data, `${caseId}|${str(f.id)}`)) as Obj), uploadedBy: `supplier:${by}`, uploadedAt: str(sf.data.at) });
                    }
                };
                if (envelope === 'technical') {
                    const tech = await listDocs(`${dir}/technical`), offers: Obj[] = [];
                    if (!tech.length) throw new HttpError(409, 'No offer was received. Cancel this purchase and source again.');
                    const key = await sealKey(ctx.orgId, caseId, false);
                    for (const b of tech.sort((a, z) => str(a.data.at).localeCompare(str(z.data.at)))) {
                        const plain = unseal(key, b.data, `${caseId}|technical|${b.id}`);
                        if (hash(plain) !== str(b.data.digest)) throw new HttpError(500, 'A sealed offer does not match its receipt. Nothing was opened.');
                        const t = JSON.parse(plain) as Obj;
                        await openFiles(key, b.id, objs(t.files));
                        offers.push({ vendorId: b.id, vendorName: str(t.vendorName), answers: o(t.answers), files: objs(t.files), receivedAt: str(b.data.at), digest: str(b.data.digest) });
                    }
                    // A scope proposal has only measured answers, so MEMS scores it the moment it opens. Nobody types a mark.
                    if (briefOf(d)) {
                        const found = (await Promise.all(offers.map((x) => getDoc(`${vendorsPath(ctx.orgId)}/${str(x.vendorId)}`)))).filter((v): v is Doc => !!v), results = scoreOffers(d, offers, new Map(found.map((v) => [v.id, v]))), good = results.filter((x) => x.passed === true).length;
                        return { patch: { rfp: { ...o(d.rfp), offers, results, techOpenedAt: at, techOpenedBy: next, ...(good ? { techDoneAt: at, techDoneBy: 'mems' } : {}) }, opening: { confirmations: [] } }, event: 'technical envelopes opened and scored by MEMS', note: results.map((x) => `${str(x.vendorName)} ${Number(x.score)}${x.passed ? '' : ' (not passed)'}`).join('; ').slice(0, 380), label: 'Technical envelopes opened and scored', result: { opened: true, count: offers.length } };
                    }
                    return { patch: { rfp: { ...o(d.rfp), offers, techOpenedAt: at, techOpenedBy: next }, opening: { confirmations: [] } }, event: 'technical envelopes opened', note: `${offers.length} offer(s), opened by ${next.map((x) => str((x as Obj).name)).join(' and ')}. Prices stay sealed`, label: 'Technical envelopes opened', result: { opened: true, count: offers.length } };
                }
                const all = await listDocs(`${dir}/sealed`), pass = objs(o(d.rfp).criteria).length ? passedOf(d) : null, boxes = pass ? all.filter((b) => pass.has(b.id)) : all;
                const unopened = pass ? all.filter((b) => !pass.has(b.id)).map((b) => ({ vendorId: b.id, vendorName: str(objs(d.invites).find((i) => str(i.vendorId) === b.id)?.vendorName), digest: str(b.data.digest) })) : [];
                const quotes: Obj[] = [], record: Obj[] = [];
                let seq = Number(d.quoteSeq) || 0;
                if (boxes.length) {
                    const key = await sealKey(ctx.orgId, caseId, false);
                    for (const b of boxes.sort((a, z) => str(a.data.at).localeCompare(str(z.data.at)))) {
                        const plain = unseal(key, b.data, `${caseId}|${b.id}`);
                        if (hash(plain) !== str(b.data.digest)) throw new HttpError(500, 'A sealed quotation does not match its receipt. Nothing was opened.');
                        const q = JSON.parse(plain) as Obj;
                        await openFiles(key, b.id, objs(q.attachments));
                        seq += 1;
                        quotes.push({ ...q, id: `Q${seq}` });
                        record.push({ vendorId: b.id, vendorName: str(q.vendorName), currency: str(q.currency), digest: str(b.data.digest), submission: Number(b.data.submission) || 1, receivedAt: str(b.data.at) });
                    }
                }
                const got = new Set(quotes.map((q) => str(q.vendorId)));
                return {
                    patch: { ...(pass ? { rfp: { ...o(d.rfp), unopened } } : {}), quotes, quoteSeq: seq, rev: (Number(d.rev) || 0) + 1, invites: objs(d.invites).map((i) => ({ ...i, status: got.has(str(i.vendorId)) ? 'received' : str(i.status) === 'declined' ? 'declined' : 'no_response' })), opening: { confirmations: next, openedAt: at, record } },
                    event: 'sealed prices opened', note: `${quotes.length} quotation(s), opened by ${next.map((x) => str((x as Obj).name)).join(' and ')}`, label: 'Sealed prices opened', result: { opened: true, count: quotes.length },
                };
            })
        ),
    ],
};
