import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { HttpError, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc } from './core';
import { orgRoute, publicRoute, type OrgContext } from './guards';
import { audit } from './audit';
import { record } from './org';
import { logoDataUrl } from './branding';
import { storage } from './platform/sdk';
import { can } from './procurementSetup';
import { cleanText, nameOfUser } from './purchaseOrders';
import { cleanCode, linkOf, needSession, newToken, openSession, publicBase, readable, sha } from './supplierAccess';
import { paperPdf, type Paper, type Stamp } from './paperPdf';
import { COPY_KINDS, liveState, readPaper, supplierPaper } from './signedCopyContent';

// ---------------------------------------------------------------------------
// Signed copies of legal documents, current or past.
//
//   organizations/{org}/signed_copies/{MC-…}     one print: what was printed, its final approval, by whom and when
//   organizations/{org}/signing_keys/copies      the organization's Ed25519 key pair; it never leaves the server
//   signed_copy_links/{sha256 of the token}      what the QR code opens, with an access code
//
// MEMS builds every copy on the server from the record itself, read with the rights of the person printing. The file
// is stored once and never overwritten. Its QR code opens a page that needs the access code of that print, then says
// whether the copy is genuine and whether the document still stands today.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const LINKS = 'signed_copy_links';
const DEAD = 'This copy is not known to MEMS, or it was withdrawn. Do not rely on it.';
const copyPath = (orgId: string, id: string) => `organizations/${orgId}/signed_copies/${id}`;
const filePath = (orgId: string, id: string) => `organizations/${orgId}/signed_copies/${id}.pdf`;
const PRINT = /^MC-[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/;
const orgName = (org: Doc) => str(o(org.data.branding).displayName) || str(org.data.name) || str(org.data.legalName) || 'Organization';
const codeOf = (linkId: string) => { const code = readable(8); return { code: `${code.slice(0, 4)}-${code.slice(4)}`, stored: { hash: sha(`${linkId}|${code}`), tries: 0, lockedUntil: '' } }; };

async function signingKey(orgId: string): Promise<Obj> {
    const path = `organizations/${orgId}/signing_keys/copies`;
    let doc = await getDoc(path);
    if (!doc) {
        const k = generateKeyPairSync('ed25519');
        await writeDoc(path, { algorithm: 'ed25519', privateKey: k.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), publicKey: k.publicKey.export({ type: 'spki', format: 'pem' }).toString(), createdAt: nowIso() }, { exists: false });
        doc = await getDoc(path);
    }
    if (!doc) throw new HttpError(500, 'The signing key could not be prepared. Try again.');
    return doc.data;
}
/** What the signature covers. Any change to one of these fields breaks it. */
const statement = (d: Obj) => JSON.stringify(['mems-signed-copy-1', d.printId, d.orgId, d.kind, d.recordId, d.number, d.state, d.statusLabel, d.finalBy, d.finalAt, d.printedByUid, d.printedBy, d.printedAt, d.contentHash]);

export interface Printer { orgId: string; org: Doc; uid: string; name: string; timeZone?: string }
/** The print time in the printer's own time zone and in UTC. */
function localTime(at: string, zone = ''): string {
    const utc = `${at.slice(0, 19).replace('T', ' ')} UTC`;
    if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2}$/.test(zone)) return utc;
    try { return `${new Date(at).toLocaleString('sv-SE', { timeZone: zone })} (${zone}), ${utc}`; } catch { return utc; }
}
export interface Issued { printId: string; code: string; name: string; data: string; state: string; mark: string }
/** Signs, stores and registers one copy. Nothing is handed out unless the file and its register entry are both stored. */
export async function issueCopy(who: Printer, kind: string, recordId: string, paper: Paper, /** A document with its own pages. Its content is what the signature covers. */ own?: { content: unknown; draw: (st: Stamp) => Promise<Buffer> }): Promise<Issued> {
    const base = publicBase();
    if (!base) throw new HttpError(409, 'The public address of MEMS is not configured on the server, so a copy cannot carry its check link.');
    const key = await signingKey(who.orgId), raw = readable(12), printId = `MC-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
    const link = newToken(), access = codeOf(link.id), printedAt = nowIso(), contentHash = sha(JSON.stringify(own ? [paper, own.content] : paper)), stamp = async (signature: string): Promise<Stamp> => ({ orgName: orgName(who.org), logo: await logoDataUrl(who.org), printId, printedBy: who.name, printedAt, printedLocal: localTime(printedAt, who.timeZone), fingerprint: contentHash, signature, url: `${base}#/copy/${link.token}` });
    const entry: Obj = {
        printId, orgId: who.orgId, kind, recordId, number: paper.number, kindLabel: paper.kindLabel, title: paper.title, party: paper.party, state: paper.state, mark: paper.mark, statusLabel: paper.statusLabel,
        finalBy: paper.finalApproval?.name ?? '', finalRole: paper.finalApproval?.role ?? '', finalAt: paper.finalApproval?.at ?? '', printedByUid: who.uid, printedBy: who.name, printedAt, contentHash, linkId: link.id, status: 'valid',
    };
    entry.signature = sign(null, Buffer.from(statement(entry)), createPrivateKey(str(key.privateKey))).toString('base64');
    const st = await stamp(str(entry.signature)), pdf = own ? await own.draw(st) : await paperPdf(paper, st);
    entry.fileHash = sha(pdf); entry.bytes = pdf.length;
    const [stored] = await storage.writeImmutable([{ path: filePath(who.orgId, printId), content: pdf.toString('base64'), contentType: 'application/pdf' }]);
    if (!stored) throw new HttpError(503, 'The signed copy could not be stored, so nothing was issued. Try again in a moment.');
    if (!(await writeDoc(copyPath(who.orgId, printId), entry, { exists: false })) || !(await writeDoc(`${LINKS}/${link.id}`, { orgId: who.orgId, printId, status: 'active', code: access.stored, createdAt: printedAt }, { exists: false }))) throw new HttpError(409, 'The signed copy could not be registered, so nothing was issued. Try again.');
    return { printId, code: access.code, name: `${paper.number}_${printId}.pdf`.replace(/[^A-Za-z0-9._-]+/g, '_'), data: `data:application/pdf;base64,${pdf.toString('base64')}`, state: paper.state, mark: paper.mark };
}
/** A supplier's own copy of its order, taken from the secure order page. */
export async function issueSupplierCopy(who: Printer, order: Doc): Promise<Issued> {
    return issueCopy(who, 'order', order.id, supplierPaper(order, str(who.org.data.currencyCode)));
}

const seesAll = (ctx: OrgContext) => ctx.role === 'org_super_admin' || can(ctx, 'PRC.copies.manage');
async function mine(ctx: OrgContext, id: string): Promise<Doc> {
    const doc = PRINT.test(id) ? await getDoc(copyPath(ctx.orgId, id)) : null;
    if (!doc || (str(doc.data.printedByUid) !== ctx.uid && !seesAll(ctx))) throw new HttpError(404, 'Signed copy not found.');
    return doc;
}

/** Is the stored file still the one MEMS signed, and does the signature still hold? */
async function genuine(d: Obj): Promise<{ ok: boolean; file: Buffer | null }> {
    try {
        const key = await getDoc(`organizations/${str(d.orgId)}/signing_keys/copies`);
        const holds = !!key && verify(null, Buffer.from(statement(d)), createPublicKey(str(key.data.publicKey)), Buffer.from(str(d.signature), 'base64'));
        const file = await storage.read(filePath(str(d.orgId), str(d.printId)));
        return { ok: holds && sha(file) === str(d.fileHash), file };
    } catch { return { ok: false, file: null }; }
}

export const signedCopyRoutes = {
    // The person must be allowed to open the record itself; the copy never shows more than their own screen does.
    'POST /api/org/procurement/copies/print': [
        orgRoute('org.procurement.copies.print', 'PRC.case.view', async (ctx) => {
            const kind = str(ctx.body.kind), id = str(ctx.body.id).slice(0, 60);
            if (!Object.prototype.hasOwnProperty.call(COPY_KINDS, kind) || !id) throw new HttpError(400, 'Choose the document to print.');
            await rateLimit('signed-copy', ctx.uid, 60, 3600);
            const paper = await readPaper(ctx, kind, id);
            const out = await issueCopy({ orgId: ctx.orgId, org: ctx.org, uid: ctx.uid, name: nameOfUser(ctx.me), timeZone: str(ctx.body.timeZone) }, kind, kind === 'order' ? paper.number : id, paper);
            await record(ctx, 'org.procurement.copy.print', out.printId, `${paper.kindLabel} ${paper.number}, ${paper.statusLabel}`.slice(0, 300));
            return out;
        }),
    ],
    'POST /api/org/procurement/copies/list': [
        orgRoute('org.procurement.copies.list', 'PRC.case.view', async (ctx) => {
            const all = seesAll(ctx), number = str(ctx.body.number);
            const rows = (await listDocs(`organizations/${ctx.orgId}/signed_copies`)).map((d) => d.data).filter((d) => (all || str(d.printedByUid) === ctx.uid) && (!number || str(d.number) === number));
            return {
                all,
                rows: rows.sort((a, b) => str(b.printedAt).localeCompare(str(a.printedAt))).slice(0, 5000).map((d) => ({
                    printId: str(d.printId), kindLabel: str(d.kindLabel), number: str(d.number), title: str(d.title), party: str(d.party), statusLabel: str(d.statusLabel), state: str(d.state), finalBy: str(d.finalBy), finalAt: str(d.finalAt),
                    printedBy: str(d.printedBy), printedAt: str(d.printedAt), status: str(d.status), checks: Number(d.checks) || 0, lastCheckAt: str(d.lastCheckAt), withdrawnReason: str(d.withdrawnReason), canAct: str(d.status) === 'valid' && (all || str(d.printedByUid) === ctx.uid),
                })),
            };
        }),
    ],
    // The code is stored as a hash only, so a lost one is replaced, never shown again.
    'POST /api/org/procurement/copies/code': [
        orgRoute('org.procurement.copies.code', 'PRC.case.view', async (ctx) => {
            const doc = await mine(ctx, str(ctx.body.printId));
            if (str(doc.data.status) !== 'valid') throw new HttpError(409, 'This copy was withdrawn.');
            const linkId = str(doc.data.linkId), link = await getDoc(`${LINKS}/${linkId}`);
            if (!link) throw new HttpError(404, 'Signed copy not found.');
            const access = codeOf(linkId);
            await writeDoc(`${LINKS}/${linkId}`, { ...link.data, code: access.stored, session: null, updatedAt: nowIso() });
            await record(ctx, 'org.procurement.copy.code', doc.id, `New access code for ${str(doc.data.number)}`);
            return { code: access.code };
        }),
    ],
    'POST /api/org/procurement/copies/withdraw': [
        orgRoute('org.procurement.copies.withdraw', 'PRC.case.view', async (ctx) => {
            const doc = await mine(ctx, str(ctx.body.printId));
            const reason = cleanText(ctx.body.reason).slice(0, 300);
            if (reason.length < 10) throw new HttpError(400, 'Give the reason (at least 10 characters).');
            if (str(doc.data.status) !== 'valid') throw new HttpError(409, 'This copy was already withdrawn.');
            await writeDoc(copyPath(ctx.orgId, doc.id), { ...doc.data, status: 'withdrawn', withdrawnBy: nameOfUser(ctx.me), withdrawnAt: nowIso(), withdrawnReason: reason });
            await record(ctx, 'org.procurement.copy.withdraw', doc.id, `${str(doc.data.number)}: ${reason}`);
            return { ok: true };
        }),
    ],

    // ----- What the QR code opens. Before the code is entered it says nothing about the document. -----
    'POST /api/copy/open': [
        publicRoute(async (body, meta) => {
            const link = await linkOf(LINKS, body.token, meta, DEAD);
            return { printId: str(link.data.printId) };
        }),
    ],
    'POST /api/copy/check': [
        publicRoute(async (body, meta) => {
            const link = await linkOf(LINKS, body.token, meta, DEAD);
            const orgId = str(link.data.orgId), printId = str(link.data.printId);
            const log = (action: string, outcome: 'success' | 'denied', details: string) => audit([{ category: 'procurement', action: `signed_copy.${action}`, outcome, orgId, meta, actor: { uid: 'copy-reader', email: '' }, target: { type: 'signed_copy', id: printId }, details }]);
            const session = await openSession(LINKS, link, `${cleanCode(body.code)}`, { lasting: true, minutes: 15, wrong: (n) => log('code_wrong', 'denied', `Wrong access code, attempt ${n}`) });
            const [org, doc] = await Promise.all([getDoc(`organizations/${orgId}`), getDoc(copyPath(orgId, printId))]);
            if (!org || !doc) throw new HttpError(404, DEAD);
            const d = doc.data, real = await genuine(d), now = await liveState(orgId, str(d.kind), str(d.recordId));
            const at = nowIso();
            await writeDoc(copyPath(orgId, printId), { ...d, checks: (Number(d.checks) || 0) + 1, lastCheckAt: at });
            await log('check', real.ok ? 'success' : 'denied', real.ok ? 'Genuine' : 'The stored copy or its signature does not match');
            return {
                session, genuine: real.ok, withdrawn: str(d.status) === 'withdrawn' ? { at: str(d.withdrawnAt), reason: str(d.withdrawnReason) } : null, issuer: orgName(org), kindLabel: str(d.kindLabel), number: str(d.number), title: str(d.title), party: str(d.party),
                printed: { statusLabel: str(d.statusLabel), state: str(d.state) }, now, changed: now.statusLabel !== str(d.statusLabel), finalApproval: str(d.finalAt) ? { name: str(d.finalBy), role: str(d.finalRole), at: str(d.finalAt) } : null,
                printId, printedBy: str(d.printedBy), printedAt: str(d.printedAt), fileHash: str(d.fileHash), checkedAt: at,
            };
        }),
    ],
    'POST /api/copy/file': [
        publicRoute(async (body, meta) => {
            const link = await linkOf(LINKS, body.token, meta, DEAD);
            needSession(link, body.session);
            const orgId = str(link.data.orgId), doc = await getDoc(copyPath(orgId, str(link.data.printId)));
            const real = doc ? await genuine(doc.data) : { ok: false, file: null };
            if (!doc || !real.ok || !real.file) throw new HttpError(409, 'The stored copy does not match its signature, so it is not shown.');
            if (str(doc.data.status) !== 'valid') throw new HttpError(409, 'This copy was withdrawn.');
            await audit([{ category: 'procurement', action: 'signed_copy.download', orgId, meta, actor: { uid: 'copy-reader', email: '' }, target: { type: 'signed_copy', id: doc.id, label: str(doc.data.number) }, details: 'Original copy opened with the access code' }]);
            return { name: `${str(doc.data.number)}_${doc.id}.pdf`.replace(/[^A-Za-z0-9._-]+/g, '_'), data: `data:application/pdf;base64,${real.file.toString('base64')}` };
        }),
    ],
};
