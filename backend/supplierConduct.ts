import { randomBytes } from 'node:crypto';
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { can, requireProcurement } from './procurementSetup';
import { CONDUCT, CONDUCT_VERSION, QUESTIONS, QUESTIONNAIRE_MONTHS, QUESTIONS_VERSION, answerGaps, sustainabilityScore, type Answer, type Given } from '../src/shared/supplierConduct';

// ---------------------------------------------------------------------------
// Responsible sourcing by risk.
//
//   organizations/{org}/supplier_conduct/{vendorId}               the signed code of conduct; the answers, proof and score
//   organizations/{org}/supplier_conduct/{vendorId}/files/{id}    proof, one file each
//
// Every supplier signs the code before it gets a first award. A high-risk supplier also answers the questions with proof;
// a person who did not register the supplier reviews them, and the score counts in the comparison of quotations for a
// year. The supplier signs and answers on its secure page. A signature on paper is recorded by one person with the
// document attached and accepted by another.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const line = (v: unknown, n: number) => str(v).replace(/\s+/g, ' ').trim().slice(0, n);
const nameOf = (d: Obj) => [str(d.firstName), str(d.lastName)].filter(Boolean).join(' ') || str(d.email);
export const conductPath = (orgId: string) => `organizations/${orgId}/supplier_conduct`;
const MAGIC: Record<string, string> = { 'application/pdf': 'JVBERi', 'image/jpeg': '/9j/', 'image/png': 'iVBORw' };
export const highRisk = (v: Obj) => /high/i.test(`${str(v.riskCode)} ${str(v.riskLabel)}`);
export const signedNow = (d: Obj | undefined) => str(o(d?.code).signedAt) !== '' && Number(o(d?.code).version) === CONDUCT_VERSION;
const answersLive = (d: Obj | undefined) => str(d?.answersStatus) === 'reviewed' && str(d?.answersUntil) >= nowIso().slice(0, 10);

/** Reads one attached file and keeps it beside the supplier. */
export async function keepProof(orgId: string, vendorId: string, raw: unknown, by: string): Promise<{ id: string; name: string }> {
    const f = o(raw), type = str(f.type), data = str(f.data), magic = MAGIC[type];
    if (!magic || data.length > 620_000 || !data.startsWith(`data:${type};base64,${magic}`) || !/^data:[a-z/]+;base64,[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(400, 'Attach a PDF, JPEG or PNG of up to 450 KB.');
    const id = `F${randomBytes(9).toString('hex')}`, name = line(f.name, 120) || 'document';
    await writeDoc(`${conductPath(orgId)}/${vendorId}/files/${id}`, { name, type, data, uploadedBy: by, uploadedAt: nowIso() }, { exists: false });
    return { id, name };
}
export async function change(orgId: string, vendorId: string, by: { uid: string; name: string }, action: string, note: string, run: (d: Obj) => Obj): Promise<Obj> {
    const path = `${conductPath(orgId)}/${vendorId}`;
    for (let i = 0; i < 4; i++) {
        const doc = await getDoc(path), d = doc?.data ?? {}, at = nowIso();
        const next: Obj = { ...d, vendorId, ...run(d), updatedAt: at, history: [...objs(d.history), { at, by: by.uid, byName: by.name, action, note: note.slice(0, 300) }].slice(-100) };
        if (await writeDoc(path, next as Doc['data'], doc ? { updateTime: doc.updateTime } : { exists: false })) return next;
    }
    throw new HttpError(409, 'Someone else just changed this. Try again.');
}
/** The supplier signs on its own page. */
export const signCode = (orgId: string, vendor: Doc, name: string, title: string, how: string) =>
    change(orgId, vendor.id, { uid: `supplier:${vendor.id}`, name: `${name}, ${str(vendor.data.legalName)}`.slice(0, 160) }, 'code signed', `Version ${CONDUCT_VERSION} by ${name}${title ? `, ${title}` : ''} (${how})`, () => ({ vendorName: str(vendor.data.legalName), code: { version: CONDUCT_VERSION, signedAt: nowIso(), name, title, how }, paper: null }));
/** The supplier sends its answers. Files already kept stay when the answer names them. */
export async function saveAnswers(orgId: string, vendor: Doc, name: string, raw: unknown): Promise<void> {
    const old = (await getDoc(`${conductPath(orgId)}/${vendor.id}`))?.data, files = objs(old?.files), given: Given[] = [], added: Array<{ id: string; name: string }> = [];
    if (!['asked', 'returned'].includes(str(old?.answersStatus))) throw new HttpError(409, 'These questions were already answered or are not asked any more.');
    for (const x of objs(raw).slice(0, QUESTIONS.length)) {
        if (!QUESTIONS.some((q) => q.id === str(x.id)) || given.some((g) => g.id === str(x.id))) continue;
        let fileId = files.some((f) => str(f.id) === str(x.fileId)) ? str(x.fileId) : '';
        if (isObj(x.file)) { const f = await keepProof(orgId, vendor.id, x.file, `supplier:${vendor.id}`); added.push(f); fileId = f.id; }
        given.push({ id: str(x.id), answer: str(x.answer) as Answer, note: line(x.note, 400), fileId });
    }
    const gaps = answerGaps(given);
    if (gaps.length) throw new HttpError(400, `Still needed: ${gaps.slice(0, 4).join('; ')}${gaps.length > 4 ? ` and ${gaps.length - 4} more` : ''}.`);
    await change(orgId, vendor.id, { uid: `supplier:${vendor.id}`, name: `${name}, ${str(vendor.data.legalName)}`.slice(0, 160) }, 'questions answered', `By ${name}`, (d) => ({ vendorName: str(vendor.data.legalName), answers: given, files: [...objs(d.files), ...added], answersStatus: 'answered', answersVersion: QUESTIONS_VERSION, answeredAt: nowIso(), answeredBy: name, returnReason: '' }));
}

/** Refuses a new award to a supplier that has not signed the code of conduct. */
export async function needConduct(orgId: string, vendor: Doc): Promise<void> {
    if (!signedNow((await getDoc(`${conductPath(orgId)}/${vendor.id}`))?.data)) throw new HttpError(409, `${str(vendor.data.legalName) || vendor.id} has not signed the supplier code of conduct yet. Send it from Procurement, Supplier conduct.`);
}
/** The score that counts in a comparison: null when the supplier does not need one. A high-risk supplier without a valid review scores zero. */
export async function conductScores(orgId: string, vendors: Doc[]): Promise<Map<string, { signed: boolean; score: number | null }>> {
    const docs = await Promise.all(vendors.map((v) => getDoc(`${conductPath(orgId)}/${v.id}`)));
    return new Map(vendors.map((v, i) => [v.id, { signed: signedNow(docs[i]?.data), score: answersLive(docs[i]?.data) ? Number(docs[i]!.data.score) || 0 : highRisk(v.data) ? 0 : null }]));
}

const tied = (ctx: OrgContext, v: Obj) => str(v.createdBy) === ctx.uid || strs(v.editors).includes(ctx.uid);
function needView(ctx: OrgContext) { requireProcurement(ctx); if (!['PRC.vendors.view', 'PRC.vendors.manage', 'PRC.vendors.approve', 'PRC.conduct.review'].some((p) => can(ctx, p))) throw new HttpError(403, 'You do not have permission to see supplier conduct.'); }
async function load(ctx: OrgContext, id: string) {
    const v = /^[A-Za-z0-9_-]{1,40}$/.test(id) ? await getDoc(`organizations/${ctx.orgId}/vendors/${id}`) : null;
    if (!v) throw new HttpError(404, 'Supplier not found.');
    return { v, d: (await getDoc(`${conductPath(ctx.orgId)}/${id}`))?.data ?? {} };
}
const me = (ctx: OrgContext) => ({ uid: ctx.uid, name: nameOf(ctx.me?.data ?? {}) });
function standing(v: Obj, d: Obj) {
    const code = signedNow(d) ? 'signed' : isObj(d.paper) ? 'paper' : str(d.sentAt) ? 'sent' : 'none', high = highRisk(v);
    const answers = answersLive(d) ? 'reviewed' : str(d.answersStatus) === 'reviewed' ? 'ended' : str(d.answersStatus) || (high ? 'needed' : 'not_needed');
    return { code, answers, high, score: answersLive(d) ? Number(d.score) || 0 : null, until: str(d.answersUntil) };
}

export const supplierConductRoutes = {
    'POST /api/org/procurement/conduct/list': [
        orgRoute('org.procurement.conduct.list', 'PRC.case.view', async (ctx) => {
            needView(ctx);
            const [vendors, kept] = await Promise.all([listDocs(`organizations/${ctx.orgId}/vendors`), listDocs(conductPath(ctx.orgId))]), by = new Map(kept.map((k) => [k.id, k.data]));
            return {
                rows: vendors.filter((v) => ['approved', 'suspended', 'pending_approval'].includes(str(v.data.status))).map((v) => { const d = by.get(v.id) ?? {}; return { id: v.id, name: str(v.data.legalName), risk: str(v.data.riskLabel), email: !!str(o(v.data.contact).email), ...standing(v.data, d), signedAt: str(o(d.code).signedAt), sentAt: str(d.sentAt) }; }).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 5000),
                can: { send: can(ctx, 'PRC.vendors.manage'), review: can(ctx, 'PRC.conduct.review') },
            };
        }),
    ],
    'POST /api/org/procurement/conduct/get': [
        orgRoute('org.procurement.conduct.get', 'PRC.case.view', async (ctx) => {
            needView(ctx);
            const { v, d } = await load(ctx, str(ctx.body.vendorId)), s = standing(v.data, d), paper = o(d.paper), review = can(ctx, 'PRC.conduct.review') && !tied(ctx, v.data);
            await record(ctx, 'org.procurement.conduct.view', v.id, '');
            return {
                id: v.id, name: str(v.data.legalName), risk: str(v.data.riskLabel), ...s, version: CONDUCT_VERSION, clauses: CONDUCT, questions: QUESTIONS, codeBy: { name: str(o(d.code).name), title: str(o(d.code).title), at: str(o(d.code).signedAt), how: str(o(d.code).how) },
                ownersDeclared: objs(o(d.ownersDeclared).list).map((x) => ({ name: str(x.name), role: str(x.role), kind: str(x.kind), country: str(x.country), share: x.share === null ? null : Number(x.share) })), ownersBy: str(o(d.ownersDeclared).name),
                paper: str(paper.at) ? { byName: str(paper.byName), at: str(paper.at), signer: str(paper.name), fileId: str(paper.fileId) } : null, answersGiven: objs(d.answers), files: objs(d.files), answeredBy: str(d.answeredBy), answeredAt: str(d.answeredAt), refused: strs(d.refused), missed: strs(d.missed), reviewNote: str(d.reviewNote), returnReason: str(d.returnReason), history: objs(d.history).slice().reverse(),
                can: { send: can(ctx, 'PRC.vendors.manage'), paper: can(ctx, 'PRC.vendors.manage') && s.code !== 'signed', acceptPaper: review && s.code === 'paper' && str(paper.by) !== ctx.uid, review: review && str(d.answersStatus) === 'answered' },
                why: can(ctx, 'PRC.conduct.review') && tied(ctx, v.data) ? 'You registered or edited this supplier, so someone else reviews it.' : '',
            };
        }),
    ],
    // Sends the supplier its secure page, where it signs the code and, when the risk is high, answers the questions.
    'POST /api/org/procurement/conduct/send': [
        orgRoute('org.procurement.conduct.send', 'PRC.vendors.manage', async (ctx) => {
            requireProcurement(ctx);
            const ids = strs(ctx.body.vendorIds).slice(0, 50), sent: string[] = [], failed: Array<{ id: string; why: string }> = [];
            if (!ids.length) throw new HttpError(400, 'Choose a supplier.');
            const { sendConductLink } = await import('./supplierDesk');
            for (const id of ids) {
                try {
                    const { v, d } = await load(ctx, id), s = standing(v.data, d), ask = s.high && ['needed', 'ended', 'asked', 'returned'].includes(s.answers);
                    if (!['approved', 'pending_approval'].includes(str(v.data.status))) throw new HttpError(409, 'The supplier is not registered.');
                    if (s.code === 'signed' && !ask && !(ctx.body.askOwners === true && !(objs(v.data.owners).length && v.data.ownersComplete === true))) throw new HttpError(409, 'Nothing is waiting for this supplier.');
                    const link = await sendConductLink(ctx.org, v, ctx.uid, ask, str(d.linkId));
                    await change(ctx.orgId, id, me(ctx), 'sent to the supplier', ask ? 'Code of conduct and questions' : 'Code of conduct', (x) => ({ vendorName: str(v.data.legalName), sentAt: nowIso(), linkId: link.id, ...(ask && str(x.answersStatus) !== 'returned' ? { answersStatus: 'asked' } : {}) }));
                    await record(ctx, 'org.procurement.conduct.send', id, link.to); sent.push(id);
                } catch (e) { if (!(e instanceof HttpError)) throw e; failed.push({ id, why: e.message }); }
            }
            if (!sent.length) throw new HttpError(409, failed[0].why);
            return { ok: true, sent: sent.length, failed };
        }),
    ],
    // A code signed on paper: one person records it, another accepts it.
    'POST /api/org/procurement/conduct/paper': [
        orgRoute('org.procurement.conduct.paper', 'PRC.vendors.manage', async (ctx) => {
            requireProcurement(ctx);
            const { v, d } = await load(ctx, str(ctx.body.vendorId)), name = line(ctx.body.name, 80);
            if (signedNow(d)) throw new HttpError(409, 'The code is already signed.');
            if (name.length < 3 || ctx.body.confirm !== true) throw new HttpError(400, 'Enter who signed, and confirm that you saw the signed document.');
            const f = await keepProof(ctx.orgId, v.id, ctx.body.file, ctx.uid);
            await change(ctx.orgId, v.id, me(ctx), 'paper copy recorded', name, (x) => ({ vendorName: str(v.data.legalName), files: [...objs(x.files), f], paper: { by: ctx.uid, byName: me(ctx).name, at: nowIso(), name, fileId: f.id } }));
            await record(ctx, 'org.procurement.conduct.paper', v.id, name);
            return { ok: true };
        }),
    ],
    'POST /api/org/procurement/conduct/review': [
        orgRoute('org.procurement.conduct.review', 'PRC.conduct.review', async (ctx) => {
            requireProcurement(ctx);
            const { v, d } = await load(ctx, str(ctx.body.vendorId)), action = str(ctx.body.action), note = line(ctx.body.note, 600);
            if (tied(ctx, v.data)) throw new HttpError(403, 'You registered or edited this supplier, so someone else reviews it.');
            if (note.length < 10) throw new HttpError(400, 'Say what you checked (at least 10 characters).');
            if (action === 'paper' || action === 'paper_refuse') {
                const p = o(d.paper);
                if (!str(p.at)) throw new HttpError(409, 'No paper copy is waiting.');
                if (str(p.by) === ctx.uid) throw new HttpError(403, 'You recorded this copy, so someone else accepts it.');
                await change(ctx.orgId, v.id, me(ctx), action === 'paper' ? 'paper copy accepted' : 'paper copy refused', note, () => ({ paper: null, ...(action === 'paper' ? { code: { version: CONDUCT_VERSION, signedAt: nowIso(), name: str(p.name), title: '', how: 'paper copy', acceptedBy: ctx.uid } } : {}) }));
            } else if (['accept', 'return'].includes(action)) {
                if (str(d.answersStatus) !== 'answered') throw new HttpError(409, 'No answers are waiting for a review.');
                const refused = strs(ctx.body.refused).filter((id) => QUESTIONS.some((q) => q.id === id)), r = sustainabilityScore(objs(d.answers) as unknown as Given[], refused);
                const until = new Date(); until.setUTCMonth(until.getUTCMonth() + QUESTIONNAIRE_MONTHS);
                await change(ctx.orgId, v.id, me(ctx), action === 'accept' ? 'answers reviewed' : 'answers returned', note, () => (action === 'accept' ? { answersStatus: 'reviewed', score: r.score, missed: r.missed, refused, reviewNote: note, reviewedBy: ctx.uid, reviewedAt: nowIso(), answersUntil: until.toISOString().slice(0, 10) } : { answersStatus: 'returned', returnReason: note }));
            } else throw new HttpError(400, 'Choose a decision.');
            await record(ctx, `org.procurement.conduct.${action}`, v.id, note);
            return { ok: true };
        }),
    ],
    'POST /api/org/procurement/conduct/file': [
        orgRoute('org.procurement.conduct.file', 'PRC.case.view', async (ctx) => {
            needView(ctx);
            const { v, d } = await load(ctx, str(ctx.body.vendorId)), meta = objs(d.files).find((f) => str(f.id) === str(ctx.body.fileId)), f = meta ? await getDoc(`${conductPath(ctx.orgId)}/${v.id}/files/${str(meta.id)}`) : null;
            if (!f) throw new HttpError(404, 'File not found.');
            await record(ctx, 'org.procurement.conduct.file', v.id, str(f.data.name));
            return { name: str(f.data.name), type: str(f.data.type), data: str(f.data.data) };
        }),
    ],
};
