import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { audit } from './audit';
import { nextOrgCounter } from './positions';
import { onRecord } from './recordLock';
import { requireProcurement } from './procurementSetup';
import { testMark } from './testRecords';
import { allMeta, currencyList, duplicateOf, readVendor, vendorsPath, type AllMeta } from './vendors';
import { publicBase } from './supplierAccess';

// ---------------------------------------------------------------------------
// New suppliers join by invitation, and approved suppliers renew their documents, on the supplier's own secure page.
//
//   vendors/{VND}.onboarding   { status: invited > sent | withdrawn, email, linkId, expiresAt, ... }
//   vendors/{VND}.renewals     [{ id, documentId, typeCode, status: asked > received > accepted | returned, ... }]
//
// The supplier enters what only it can vouch for: company, address, owners, bank account, documents, conflict of
// interest, and it signs the code of conduct. It never sees or sets its class, risk rating, terms or categories, and it is
// never told whether another supplier carries the same details. Our people check and complete the record; bank
// verification, screening and approval follow exactly as for a supplier entered by hand.
// The one-time code always goes to the address that was invited, whatever contact the supplier types in.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const line = (v: unknown, max: number) => str(v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const today = () => nowIso().slice(0, 10);
const nameOfUser = (u: Doc) => [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email);
const key = (v: unknown) => str(v).toUpperCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const DAYS_OPEN = 30, MAX_FILE_CHARS = 620_000;
type By = { uid: string; name: string };
export const settingsPath = (orgId: string) => `organizations/${orgId}/procurement_setup/vendor_performance`;

/** One change to a supplier made on its own page or by a schedule, under the same lock our people use. */
async function vendorWrite(orgId: string, id: string, by: By, fn: (d: Obj) => Promise<{ patch: Obj; event: string; note?: string }>) {
    return onRecord(`organizations/${orgId}/procurement_vendor_locks/${id}`, by.uid, 'This supplier', async () => {
        const doc = await getDoc(`${vendorsPath(orgId)}/${id}`);
        if (!doc) throw new HttpError(404, 'Supplier not found.');
        const c = await fn(doc.data), at = nowIso();
        if (!(await writeDoc(`${vendorsPath(orgId)}/${id}`, { ...doc.data, ...c.patch, updatedAt: at, version: (Number(doc.data.version) || 1) + 1, history: [...objs(doc.data.history), { at, by: by.uid, byName: by.name, action: c.event, note: (c.note ?? '').slice(0, 380), from: str(doc.data.status), to: str(c.patch.status) || str(doc.data.status) }] }, { updateTime: doc.updateTime }))) throw new HttpError(409, 'Someone else just changed this supplier. Load it again.');
        return doc;
    });
}
const me = (ctx: OrgContext): By => ({ uid: ctx.uid, name: nameOfUser(ctx.me) });
const reasonOf = (b: Obj, min = 10) => { const r = line(b.reason, 400); if (r.length < min) throw new HttpError(400, `Say what is needed (at least ${min} characters).`); return r; };

// ----- What the supplier fills in -----

/** The stored supplier in the shape of the registration form, so the same checks read it again. */
const formOf = (d: Obj): Obj => ({ ...d, contactName: o(d.contact).name, contactTitle: o(d.contact).title, contactEmail: o(d.contact).email, contactPhone: o(d.contact).phone, country: o(d.address).country, city: o(d.address).city, street: o(d.address).street });
const SUPPLIER_FIELDS = ['legalName', 'tradeName', 'legalTypeCode', 'registrationNumber', 'taxPin', 'vatNumber', 'yearEstablished', 'website', 'contactName', 'contactTitle', 'contactEmail', 'contactPhone', 'country', 'city', 'street', 'currencyCode', 'bank', 'conflict', 'conflictNotes', 'owners', 'ownersComplete'];
const forClass = (t: Obj, cls: string) => { const f = Array.isArray(t.forClasses) ? t.forClasses.map(str) : []; return !f.length || f.includes(cls); };
const docTypes = (m: AllMeta, cls: string) => m.documents.filter((t) => forClass(t, cls)).map((t) => ({ code: t.code, label: t.label, required: t.required === true, expires: t.expires === true }));
/** What the supplier still has to give. Only its own part; class, risk and terms are ours. */
export function supplierGaps(d: Obj, m: AllMeta): string[] {
    const out: string[] = [], c = o(d.contact), a = o(d.address), b = o(d.bank), need = (ok: unknown, what: string) => { if (!ok) out.push(what); };
    need(str(d.legalTypeCode), 'Legal type'); need(str(d.registrationNumber), 'Registration number'); need(str(d.taxPin), 'Tax number');
    need(str(c.name) && str(c.email) && str(c.phone), 'Contact person, email and phone'); need(str(a.country) && str(a.city), 'Country and city'); need(str(d.currencyCode), 'Trading currency');
    need(str(b.bankName) && str(b.accountName) && str(b.accountNumber), 'Bank name, account name and account number');
    need(objs(d.owners).length && d.ownersComplete === true, 'Owners and directors');
    need(['none', 'declared'].includes(str(d.conflict)) && (str(d.conflict) !== 'declared' || str(d.conflictNotes).length >= 10), 'Conflict of interest');
    for (const t of docTypes(m, str(d.classCode))) { const have = objs(d.documents).filter((x) => str(x.typeCode) === t.code); if (t.required && !have.length) out.push(`Document: ${t.label}`); if (have.length && have.every((x) => x.expires === true && str(x.expiry) < today())) out.push(`Current document: ${t.label}`); }
    return out;
}
export async function onboardView(orgId: string, vendor: Doc) {
    const d = vendor.data, m = await allMeta(), on = o(d.onboarding), f = formOf(d), { conductPath, signedNow } = await import('./supplierConduct'), { CONDUCT } = await import('../src/shared/supplierConduct'), code = await getDoc(`${conductPath(orgId)}/${vendor.id}`);
    return {
        status: str(on.status), note: str(on.askNote), sentAt: str(on.sentAt), expiresAt: str(on.expiresAt).slice(0, 10), form: Object.fromEntries(SUPPLIER_FIELDS.map((k) => [k, f[k] ?? ''])),
        documents: objs(d.documents).map((x) => ({ id: str(x.id), typeCode: str(x.typeCode), typeName: str(x.typeName), name: str(x.name), expiry: str(x.expiry) })), types: docTypes(m, str(d.classCode)), legalTypes: m.legalTypes.map((x) => ({ code: x.code, label: x.label })), currencies: await currencyList(),
        gaps: supplierGaps(d, m), codeSigned: signedNow(code?.data), clauses: CONDUCT,
    };
}
/** Checks a file as our own upload does. */
async function fileOf(b: Obj, m: AllMeta, cls: string) {
    const f = o(b.file), type = str(f.type), data = str(f.data), t = m.documents.find((x) => x.code === str(b.typeCode) && forClass(x, cls));
    if (!t) throw new HttpError(400, 'Choose the kind of document.');
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(type) || !data.startsWith(`data:${type};base64,`) || !/^data:[a-z/]+;base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > MAX_FILE_CHARS) throw new HttpError(400, 'Documents must be PDF, JPEG or PNG files of up to 450 KB each.');
    if (!data.slice(data.indexOf(',') + 1).startsWith(type === 'application/pdf' ? 'JVBER' : type === 'image/jpeg' ? '/9j/' : 'iVBORw0KGgo')) throw new HttpError(400, 'The content of this file does not match its type.');
    const expires = t.expires === true, expiry = expires ? str(b.expiry) : '';
    if (expires && (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) || Number.isNaN(Date.parse(expiry)))) throw new HttpError(400, 'Enter the date the document ends.');
    if (expires && expiry < today()) throw new HttpError(400, 'This document has already ended. Attach a current one.');
    return { data, meta: { typeCode: t.code, typeName: t.label, number: line(b.number, 40), expiry, expires, name: line(f.name, 120) || 'document', type, size: Math.round((data.length * 3) / 4) } };
}
/** An answer from the invited supplier. The caller has checked the link, the code and the name. */
export async function onboardAnswer(org: Doc, vendor: Doc, action: string, body: Obj, by: By, title: string): Promise<string> {
    const orgId = org.id, m = await allMeta(), open = (d: Obj) => { if (str(o(d.onboarding).status) !== 'invited' || !['draft', 'returned'].includes(str(d.status))) throw new HttpError(409, 'You already sent your details. The buyer asks you here if something must change.'); };
    if (action === 'save' || action === 'send') {
        await vendorWrite(orgId, vendor.id, by, async (d) => {
            open(d);
            const given = o(body.form), next = await readVendor({ orgId } as OrgContext, { ...formOf(d), ...Object.fromEntries(SUPPLIER_FIELDS.filter((k) => k in given).map((k) => [k, given[k]])) }, m), all = { ...d, ...next };
            if (action === 'save') return { patch: next, event: 'supplier saved its details' };
            const gaps = supplierGaps(all, m);
            if (gaps.length) throw new HttpError(400, `Still needed: ${gaps.slice(0, 5).join('; ')}${gaps.length > 5 ? ` and ${gaps.length - 5} more` : ''}.`);
            const { conductPath, signedNow } = await import('./supplierConduct');
            if (!signedNow((await getDoc(`${conductPath(orgId)}/${vendor.id}`))?.data)) throw new HttpError(409, 'Read and accept the code of conduct first.');
            // Our people learn of a double; the supplier does not, because that would reveal who else we buy from.
            const double = await duplicateOf({ orgId } as OrgContext, vendor.id, all);
            return { patch: { ...next, onboarding: { ...o(d.onboarding), status: 'sent', sentAt: nowIso(), sentByName: by.name, double, askNote: '' } }, event: 'supplier sent its details', note: `By ${by.name}` };
        });
        return action === 'save' ? 'Details saved' : 'Details sent';
    }
    if (action === 'sign') { open(vendor.data); const { signCode } = await import('./supplierConduct'); await signCode(orgId, vendor, by.name.split(',')[0], title, 'secure page'); return 'Code of conduct signed'; }
    if (action === 'document') {
        const f = await fileOf(body, m, str(vendor.data.classCode));
        await vendorWrite(orgId, vendor.id, by, async (d) => {
            open(d);
            if (objs(d.documents).length >= 30) throw new HttpError(400, 'Attach up to 30 documents.');
            const seq = (Number(d.documentSeq) || 0) + 1, id = `${vendor.id}_${seq}`;
            await writeDoc(`${vendorsPath(orgId)}/${vendor.id}/documents/${id}`, { name: f.meta.name, type: f.meta.type, data: f.data, uploadedBy: by.uid, uploadedAt: nowIso() }, { exists: false });
            return { patch: { documents: [...objs(d.documents), { id, ...f.meta, uploadedAt: nowIso(), uploadedBy: by.name }], documentSeq: seq }, event: 'supplier attached a document', note: `${f.meta.typeName}: ${f.meta.name}` };
        });
        return `Document ${f.meta.typeName}`;
    }
    if (action === 'remove') {
        const id = str(body.documentId);
        await vendorWrite(orgId, vendor.id, by, async (d) => { open(d); const x = objs(d.documents).find((y) => str(y.id) === id); if (!x) throw new HttpError(404, 'Document not found.'); await deleteDoc(`${vendorsPath(orgId)}/${vendor.id}/documents/${id}`); return { patch: { documents: objs(d.documents).filter((y) => str(y.id) !== id) }, event: 'supplier removed a document', note: str(x.typeName) }; });
        return 'Document removed';
    }
    throw new HttpError(400, 'Choose an answer.');
}

// ----- Renewing documents -----

const askedNow = (d: Obj) => objs(d.renewals).filter((x) => ['asked', 'returned'].includes(str(x.status)));
export const renewView = (vendor: Doc) => objs(vendor.data.renewals).filter((x) => str(x.status) !== 'accepted').slice(-20).map((x) => ({ id: str(x.id), typeCode: str(x.typeCode), typeName: str(x.typeName), oldExpiry: str(x.oldExpiry), status: str(x.status), note: str(x.note), expires: x.expires !== false }));
export async function renewAnswer(org: Doc, vendor: Doc, body: Obj, by: By): Promise<string> {
    const id = str(body.renewalId), want = askedNow(vendor.data).find((x) => str(x.id) === id);
    if (!want) throw new HttpError(409, 'This document was already sent or is not asked any more.');
    const f = await fileOf({ ...body, typeCode: str(want.typeCode) }, await allMeta(), str(vendor.data.classCode)), fileId = `${vendor.id}_${id}_${Date.now().toString(36)}`;
    if (f.meta.expires && f.meta.expiry <= str(want.oldExpiry)) throw new HttpError(400, `The new document must end after ${str(want.oldExpiry)}.`);
    await vendorWrite(org.id, vendor.id, by, async (d) => {
        if (!askedNow(d).some((x) => str(x.id) === id)) throw new HttpError(409, 'This document was already sent.');
        await writeDoc(`${vendorsPath(org.id)}/${vendor.id}/documents/${fileId}`, { name: f.meta.name, type: f.meta.type, data: f.data, uploadedBy: by.uid, uploadedAt: nowIso() }, { exists: false });
        return { patch: { renewals: objs(d.renewals).map((x) => (str(x.id) === id ? { ...x, status: 'received', receivedAt: nowIso(), file: { id: fileId, ...f.meta, uploadedAt: nowIso(), uploadedBy: by.name } } : x)) }, event: 'supplier sent a new document', note: `${f.meta.typeName}: ${f.meta.name}` };
    });
    return `New ${f.meta.typeName}`;
}
/** Asks an approved supplier for current documents in place of the ones that end. */
async function askRenewal(org: Doc, vendorId: string, ids: string[], by: By): Promise<string> {
    const { sendDeskLink } = await import('./supplierDesk'), vendor = await getDoc(`${vendorsPath(org.id)}/${vendorId}`);
    if (!vendor || !['approved', 'suspended'].includes(str(vendor.data.status))) throw new HttpError(409, 'New documents are asked from approved suppliers. Before approval, use the invitation.');
    const want = objs(vendor.data.documents).filter((x) => ids.includes(str(x.id)));
    if (!want.length) throw new HttpError(400, 'Choose the documents.');
    const sent = await sendDeskLink(org, vendor, 'renew', by.uid, { subject: 'New documents needed', text: `needs a current ${want.map((x) => str(x.typeName)).join(', ')} from you. ${want.filter((x) => str(x.expiry)).map((x) => `${str(x.typeName)} ends on ${str(x.expiry)}.`).join(' ')} Upload it on the secure page.`, label: 'Send the documents' });
    await vendorWrite(org.id, vendorId, by, async (d) => {
        const list = objs(d.renewals), keep = list.filter((x) => !(ids.includes(str(x.documentId)) && ['asked', 'returned'].includes(str(x.status)))), seq = Number(d.renewalSeq) || 0;
        return { patch: { renewalSeq: seq + want.length, renewalLink: sent.id, renewals: [...keep, ...want.map((x, i) => ({ id: `RNW${seq + i + 1}`, documentId: str(x.id), typeCode: str(x.typeCode), typeName: str(x.typeName), oldExpiry: str(x.expiry), expires: x.expires === true, status: 'asked', askedAt: nowIso(), askedByName: by.name }))].slice(-60) }, event: 'new documents asked', note: `${want.map((x) => str(x.typeName)).join(', ')} (${sent.to})` };
    });
    if (str(vendor.data.renewalLink)) await deleteDoc(`supplier_desk_links/${str(vendor.data.renewalLink)}`);
    return sent.to;
}
/** Daily: asks once for each document that ends within the days set, so no order stops because a certificate ran out. */
export async function askEndingDocuments(orgId: string, deadline: number): Promise<number> {
    const { mailerReady } = await import('./purchaseOrders'), days = Number((await getDoc(settingsPath(orgId)))?.data.documentDays ?? 30);
    if (!(days > 0) || !publicBase() || !(await mailerReady())) return 0;
    const org = await getDoc(`organizations/${orgId}`), until = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    let n = 0;
    for (const v of org ? await listDocs(vendorsPath(orgId)) : []) {
        if (Date.now() > deadline) break;
        if (str(v.data.status) !== 'approved' || !str(o(v.data.contact).email)) continue;
        const ids = objs(v.data.documents).filter((x) => x.expires === true && str(x.expiry) && str(x.expiry) <= until && !objs(v.data.renewals).some((r) => str(r.documentId) === str(x.id))).map((x) => str(x.id));
        if (!ids.length) continue;
        try { await askRenewal(org!, v.id, ids, { uid: 'system', name: 'MEMS schedule' }); n++; await audit([{ category: 'procurement', action: 'vendor.documents_asked_automatically', orgId, target: { type: 'vendor', id: v.id }, details: `${ids.length} document(s) end within ${days} days` }]); }
        catch (e) { console.warn('Document request not sent', orgId, v.id, e instanceof Error ? e.message : ''); }
    }
    return n;
}

async function sendInvite(org: Doc, vendor: Doc, email: string, by: By, message: string) {
    const { sendDeskLink } = await import('./supplierDesk');
    return sendDeskLink(org, vendor, 'onboard', by.uid, { to: email, expiresAt: new Date(Date.now() + DAYS_OPEN * 86_400_000).toISOString(), subject: 'Invitation to register as a supplier', text: `invites you to register as a supplier. You enter your company details, owners, bank account and documents yourself. You can stop and continue later. The invitation is open for ${DAYS_OPEN} days.${message ? ` Message: ${message}` : ''}`, label: 'Start the registration' });
}
const inviteEmail = (v: unknown) => { const e = line(v, 120).toLowerCase(); if (!EMAIL.test(e)) throw new HttpError(400, 'Enter a valid email address.'); return e; };
async function vendorAt(ctx: OrgContext) { const v = /^VND\d{6}$/.test(str(ctx.body.id)) ? await getDoc(`${vendorsPath(ctx.orgId)}/${str(ctx.body.id)}`) : null; if (!v) throw new HttpError(404, 'Supplier not found.'); return v; }

export const vendorOnboardingRoutes = {
    'POST /api/org/procurement/vendors/invite': [
        orgRoute('org.procurement.vendors.invite', 'PRC.vendors.manage', async (ctx) => {
            requireProcurement(ctx);
            const b = ctx.body, legalName = line(b.legalName, 120), contactName = line(b.contactName, 80), email = inviteEmail(b.email), message = line(b.message, 400), m = await allMeta(), cls = m.classes.find((c) => c.code === str(b.classCode));
            if (legalName.length < 3 || contactName.length < 3) throw new HttpError(400, 'Enter the company and the contact person (at least 3 characters each).');
            if (!cls) throw new HttpError(400, 'Choose the vendor class. It decides which documents are asked.');
            if (b.confirm !== true) throw new HttpError(400, 'Confirm that this address belongs to the company.');
            await rateLimit('vendor-invite', ctx.uid, 40, 3600);
            const known = (await listDocs(vendorsPath(ctx.orgId))).find((v) => !['rejected', 'cancelled'].includes(str(v.data.status)) && (key(v.data.legalName) === key(legalName) || str(o(v.data.contact).email) === email || str(o(v.data.onboarding).email) === email));
            if (known) throw new HttpError(409, `${known.id} ${str(known.data.legalName)} has the same name or email address. Use that record.`);
            const id = `VND${String(await nextOrgCounter(ctx.orgId, 'vendorSeq')).padStart(6, '0')}`, at = nowIso(), by = me(ctx);
            const data = { legalName, tradeName: '', classCode: cls.code, classLabel: cls.label, contact: { name: contactName, title: '', email, phone: '' }, address: {}, bank: {}, scopes: [], brands: [], owners: [], ownersComplete: false, number: id, status: 'draft', createdBy: by.uid, createdByName: by.name, editors: [by.uid], documents: [], documentSeq: 0, ...testMark(ctx, true), history: [{ at, by: by.uid, byName: by.name, action: 'invited', note: email, from: '', to: 'draft' }], createdAt: at, updatedAt: at, version: 1, onboarding: { status: 'invited', email, contactName, message, invitedAt: at, invitedByName: by.name, expiresAt: '', linkId: '' } } as Doc['data'];
            if (!(await writeDoc(`${vendorsPath(ctx.orgId)}/${id}`, data, { exists: false }))) throw new HttpError(409, 'Try again in a moment.');
            let sent;
            try { sent = await sendInvite(ctx.org, { id, data } as Doc, email, by, message); }
            catch (e) { await deleteDoc(`${vendorsPath(ctx.orgId)}/${id}`); throw e; }
            await vendorWrite(ctx.orgId, id, by, async (d) => ({ patch: { onboarding: { ...o(d.onboarding), linkId: sent.id, expiresAt: sent.expiresAt } }, event: 'invitation sent', note: sent.to }));
            await record(ctx, 'org.procurement.vendor.invite', id, `${legalName}, ${sent.to}`);
            return { ok: true, id, to: sent.to };
        }),
    ],
    // Send the link again, ask for a correction, or stop and complete the record ourselves.
    'POST /api/org/procurement/vendors/invite/act': [
        orgRoute('org.procurement.vendors.invite.act', 'PRC.vendors.manage', async (ctx) => {
            requireProcurement(ctx);
            const v = await vendorAt(ctx), on = o(v.data.onboarding), action = str(ctx.body.action), by = me(ctx);
            if (str(v.data.createdBy) !== ctx.uid && str(v.data.status) !== 'returned') throw new HttpError(403, `${str(v.data.createdByName)} sent this invitation and follows it.`);
            if (!str(on.email) || !['draft', 'returned'].includes(str(v.data.status))) throw new HttpError(409, 'This supplier has no open invitation.');
            testMark(ctx, false, v.data);
            if (action === 'withdraw') {
                if (str(on.status) !== 'invited') throw new HttpError(409, 'The supplier already sent its details.');
                const reason = reasonOf(ctx.body);
                await vendorWrite(ctx.orgId, v.id, by, async (d) => ({ patch: { onboarding: { ...o(d.onboarding), status: 'withdrawn' } }, event: 'invitation withdrawn', note: reason }));
                if (str(on.linkId)) await deleteDoc(`supplier_desk_links/${str(on.linkId)}`);
            } else if (action === 'resend' || action === 'correct') {
                if (action === 'resend' && str(on.status) === 'sent') throw new HttpError(409, 'The supplier already sent its details. Ask for a correction instead.');
                const note = action === 'correct' ? reasonOf(ctx.body, 15) : '', sent = await sendInvite(ctx.org, v, str(on.email), by, note);
                await vendorWrite(ctx.orgId, v.id, by, async (d) => ({ patch: { onboarding: { ...o(d.onboarding), status: 'invited', askNote: note || str(o(d.onboarding).askNote), linkId: sent.id, expiresAt: sent.expiresAt } }, event: action === 'correct' ? 'supplier asked to correct' : 'invitation sent again', note: note || sent.to }));
                if (str(on.linkId)) await deleteDoc(`supplier_desk_links/${str(on.linkId)}`);
            } else throw new HttpError(400, 'Choose what to do.');
            await record(ctx, `org.procurement.vendor.invite.${action}`, v.id, line(ctx.body.reason, 300));
            return { ok: true, id: v.id };
        }),
    ],
    'POST /api/org/procurement/vendors/renew/ask': [
        orgRoute('org.procurement.vendors.renew.ask', 'PRC.vendors.manage', async (ctx) => {
            const v = await vendorAt(ctx);
            testMark(ctx, false, v.data);
            const to = await askRenewal(ctx.org, v.id, (Array.isArray(ctx.body.documentIds) ? ctx.body.documentIds : []).map(str).slice(0, 10), me(ctx));
            await record(ctx, 'org.procurement.vendor.renew.ask', v.id, to);
            return { ok: true, id: v.id, to };
        }),
    ],
    // The supplier sent it, one of us checks it. The old document stays on file as replaced.
    'POST /api/org/procurement/vendors/renew/decide': [
        orgRoute('org.procurement.vendors.renew.decide', 'PRC.vendors.manage', async (ctx) => {
            const v = await vendorAt(ctx), accept = str(ctx.body.action) === 'accept', id = str(ctx.body.renewalId), reason = accept ? line(ctx.body.reason, 400) : reasonOf(ctx.body);
            if (!accept && str(ctx.body.action) !== 'return') throw new HttpError(400, 'Choose accept or return.');
            if (accept && ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you read the document and it is genuine.');
            testMark(ctx, false, v.data);
            const r0 = objs(v.data.renewals).find((x) => str(x.id) === id);
            if (!r0 || str(r0.status) !== 'received') throw new HttpError(409, 'This document does not wait for a check.');
            let linkId = '', to = '';
            if (!accept) { const { sendDeskLink } = await import('./supplierDesk'), sent = await sendDeskLink(ctx.org, v, 'renew', ctx.uid, { subject: 'Please send the document again', text: `could not accept your ${str(r0.typeName)}: ${reason}`, label: 'Send the document' }); linkId = sent.id; to = sent.to; }
            await vendorWrite(ctx.orgId, v.id, me(ctx), async (d) => {
                const r = objs(d.renewals).find((x) => str(x.id) === id);
                if (!r || str(r.status) !== 'received') throw new HttpError(409, 'This document does not wait for a check.');
                const renewals = objs(d.renewals).map((x) => (x === r ? { ...x, status: accept ? 'accepted' : 'returned', note: reason, decidedAt: nowIso(), decidedBy: ctx.uid, decidedByName: nameOfUser(ctx.me) } : x));
                if (!accept) return { patch: { renewals, renewalLink: linkId }, event: 'new document returned', note: `${str(r.typeName)}: ${reason}` };
                const old = objs(d.documents).find((x) => str(x.id) === str(r.documentId));
                return { patch: { renewals, documents: [...objs(d.documents).filter((x) => x !== old), o(r.file)], ...(old ? { replacedDocuments: [...objs(d.replacedDocuments), { ...old, replacedAt: nowIso(), replacedBy: str(o(r.file).id) }].slice(-60) } : {}) }, event: 'new document accepted', note: `${str(r.typeName)}${str(o(r.file).expiry) ? ` until ${str(o(r.file).expiry)}` : ''}` };
            });
            if (!accept && str(v.data.renewalLink)) await deleteDoc(`supplier_desk_links/${str(v.data.renewalLink)}`);
            await record(ctx, `org.procurement.vendor.renew.${accept ? 'accept' : 'return'}`, v.id, `${str(r0.typeName)}. ${reason}`);
            return { ok: true, id: v.id, to };
        }),
    ],
    'POST /api/org/procurement/vendors/renew/file': [
        orgRoute('org.procurement.vendors.renew.file', 'PRC.vendors.manage', async (ctx) => {
            const v = await vendorAt(ctx), r = objs(v.data.renewals).find((x) => str(x.id) === str(ctx.body.renewalId)), f = str(o(r?.file).id) ? await getDoc(`${vendorsPath(ctx.orgId)}/${v.id}/documents/${str(o(r!.file).id)}`) : null;
            if (!f) throw new HttpError(404, 'Document not found.');
            await record(ctx, 'org.procurement.vendor.renew.file', v.id, str(f.data.name));
            return { name: str(f.data.name), type: str(f.data.type), data: str(f.data.data) };
        }),
    ],
};
