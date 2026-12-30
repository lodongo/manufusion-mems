import { mailSubject, mailTo } from './testRecords';
import { randomBytes } from 'node:crypto';
import { HttpError, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record } from './org';
import { bypass } from './testModeCore';
import { solo } from './testRecords';
import { adopted, can, requireProcurement } from './procurementSetup';
import { DEFAULT_RFP, readCriteria, readRfpRules, rfpReasons, technicalScore, type Criterion, type RfpRules } from '../src/shared/rfp';

// ---------------------------------------------------------------------------
// The full request for proposal, for materials, services, assets and project packages alike.
//
//   organizations/{org}/procurement_setup/rfp                            the rules, and the rules of a legal entity that differ
//   organizations/{org}/procurement_quotations/{QTN}/messages/{id}       questions, notices to all, and private clarifications
//   organizations/{org}/procurement_quotations/{QTN}/technical/{vendor}  the sealed technical envelope
//
// Every supplier sees the same questions and answers, without names. After closing the technical envelopes open first and
// are scored; only then do the prices of the offers that reached the pass mark open. The others are never opened.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const DAY = 86_400_000;
const text = (v: unknown, n: number) => str(v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
const nameOf = (ctx: OrgContext) => [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' ') || str(ctx.me.data.email);
const rulesPath = (orgId: string) => `organizations/${orgId}/procurement_setup/rfp`;
const casePath = (orgId: string, id: string) => `organizations/${orgId}/procurement_quotations/${id}`;
export const messagesPath = (orgId: string, id: string) => `${casePath(orgId, id)}/messages`;
export const technicalPath = (orgId: string, id: string) => `${casePath(orgId, id)}/technical`;

// ----- Rules -----

interface Stored { base: RfpRules; entities: Record<string, RfpRules>; version: number }
async function stored(orgId: string): Promise<Stored> {
    const d = (await getDoc(rulesPath(orgId)))?.data;
    const safe = (v: unknown) => { try { return readRfpRules(v); } catch { return null; } };
    return { base: (d && safe(d.base)) || DEFAULT_RFP, entities: Object.fromEntries(Object.entries(o(d?.entities)).map(([k, v]) => [k, safe(v)]).filter((x): x is [string, RfpRules] => !!x[1])), version: Number(d?.version) || 0 };
}
export async function rfpRules(orgId: string, leId: string): Promise<RfpRules> { const s = await stored(orgId); return s.entities[leId] ?? s.base; }

/**
 * Decides at the review whether a purchase runs the full process and with which criteria. The buyer may ask for it on any
 * purchase, and may never switch it off where the rules ask for it.
 */
export async function planRfp(orgId: string, d: Obj, leId: string, estimate: number, mode: string, body: Obj): Promise<Obj | null> {
    const had = o(d.rfp), rules = await rfpRules(orgId, leId), lines = objs(d.lines).map((l) => (body.critical === true && str(l.type) === 'asset' ? { ...l, critical: true } : l)), why = rfpReasons(rules, lines, estimate);
    if (body.fullRfp === true && !why.length) why.push('The buyer asked for it');
    if (!why.length && !objs(had.criteria).length) return null;
    if (!why.length) why.push(...(Array.isArray(had.why) ? had.why.map(str) : []));
    if (['direct', 'rfq'].includes(mode)) throw new HttpError(400, `This purchase needs the full proposal process: ${why.join('; ')}. Choose a request for proposal, a tender or an open tender.`);
    if (str(had.techOpenedAt)) return had;
    // The project fixed the questions and the weights with its approvals, so the buyer changes neither.
    if (isObj(had.brief)) return had;
    let criteria: Criterion[] = objs(had.criteria).length ? (had.criteria as unknown as Criterion[]) : rules.criteria;
    if (Array.isArray(body.criteria)) {
        const sent = objs(d.invites).some((i) => str(i.linkId));
        let next: Criterion[];
        try { next = readCriteria(body.criteria); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the criteria.'); }
        if (sent && JSON.stringify(next) !== JSON.stringify(criteria)) throw new HttpError(409, 'Suppliers already have the request, so its criteria cannot change.');
        criteria = next;
    }
    return { ...had, why, criteria: criteria as unknown as Obj[], techWeight: Number(had.techWeight) || rules.techWeight, passMark: Number(had.passMark) || rules.passMark, questionDays: Number(had.questionDays) || rules.questionDays };
}
/** Which envelope can be opened now. */
export function envelopeOf(d: Obj): 'technical' | 'scoring' | 'price' {
    const r = o(d.rfp);
    return !objs(r.criteria).length || str(r.techDoneAt) ? 'price' : str(r.techOpenedAt) ? 'scoring' : 'technical';
}
export const passedOf = (d: Obj) => new Set(objs(o(d.rfp).results).filter((x) => x.passed === true).map((x) => str(x.vendorId)));
export const techScoreOf = (d: Obj, vendorId: string) => { const r = objs(o(d.rfp).results).find((x) => str(x.vendorId) === vendorId); return r ? Number(r.score) || 0 : null; };

// ----- Messages -----

export interface Message { id: string; kind: 'question' | 'notice' | 'clarification'; text: string; at: string; vendorId: string; answer: string; answeredAt: string; byName: string }
const read = (m: Doc): Message => ({ id: m.id, kind: str(m.data.kind) as Message['kind'], text: str(m.data.text), at: str(m.data.at), vendorId: str(m.data.vendorId), answer: str(m.data.answer), answeredAt: str(m.data.answeredAt), byName: str(m.data.byName) });
export async function messagesOf(orgId: string, id: string): Promise<Message[]> { return (await listDocs(messagesPath(orgId, id))).map(read).sort((a, b) => a.at.localeCompare(b.at)); }
/** What one supplier may read: shared answers and notices, its own questions, and what it was asked privately. */
export const forSupplier = (list: Message[], vendorId: string) => list.filter((m) => m.kind === 'notice' || (m.kind === 'question' && (m.answeredAt || m.vendorId === vendorId)) || (m.kind === 'clarification' && m.vendorId === vendorId))
    .map((m) => ({ id: m.id, kind: m.kind, text: m.text, at: m.at, answer: m.answer, answeredAt: m.answeredAt, mine: m.vendorId === vendorId }));
export const waitingFor = (list: Message[], vendorId: string) => list.some((m) => m.kind === 'clarification' && m.vendorId === vendorId && !m.answeredAt);
const newId = () => `M${Date.now().toString(36).toUpperCase()}${randomBytes(3).toString('hex').toUpperCase()}`;

/** A supplier asks a question. Its name is kept for the audit trail and never shown to the buyer or to other suppliers. */
export async function ask(orgId: string, id: string, d: Obj, vendorId: string, linkId: string, raw: unknown): Promise<void> {
    await rateLimit('supplier-question', linkId, 20, 86_400);
    const q = text(raw, 1000), until = Date.parse(str(o(d.review).closingAt)) - (Number(o(d.rfp).questionDays) || 0) * DAY;
    if (q.length < 10) throw new HttpError(400, 'Write your question in at least 10 characters.');
    if (Date.now() > until) throw new HttpError(409, 'The time for questions has ended.');
    await writeDoc(`${messagesPath(orgId, id)}/${newId()}`, { kind: 'question', text: q, at: nowIso(), vendorId, answer: '', answeredAt: '', byName: '' }, { exists: false });
}
export async function reply(orgId: string, id: string, vendorId: string, messageId: string, raw: unknown): Promise<void> {
    const path = `${messagesPath(orgId, id)}/${/^M[A-Z0-9]{6,30}$/.test(messageId) ? messageId : '_'}`, m = await getDoc(path), answer = text(raw, 2000);
    if (!m || str(m.data.kind) !== 'clarification' || str(m.data.vendorId) !== vendorId) throw new HttpError(404, 'That question is not for you.');
    if (str(m.data.answeredAt)) throw new HttpError(409, 'You already answered this question.');
    if (answer.length < 5) throw new HttpError(400, 'Write your answer.');
    if (!(await writeDoc(path, { ...m.data, answer, answeredAt: nowIso() }, { updateTime: m.updateTime }))) throw new HttpError(409, 'Try again in a moment.');
}
export async function tell(orgId: string, d: Obj, vendorIds: string[], subject: string, body: string): Promise<number> {
    const { sendSupplierEmail } = await import('./supplierQuote');
    let sent = 0;
    for (const v of vendorIds) {
        const to = mailTo(d, str(o((await getDoc(`organizations/${orgId}/vendors/${v}`))?.data.contact).email));
        if (!to) continue;
        try { await sendSupplierEmail(to, mailSubject(d, subject), `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px"><p>${body}</p><p>Open the secure link you received for ${str(d.number)} to read it.</p></div>`); sent++; } catch { /* shown to the buyer as not sent */ }
    }
    return sent;
}
const invited = (d: Obj) => objs(d.invites).filter((i) => str(i.linkId) && str(i.status) !== 'declined').map((i) => str(i.vendorId));
/** An answer or a change close to closing would treat late readers unfairly, so the closing time moves first. */
function needTime(d: Obj) {
    const days = Number(o(d.rfp).questionDays) || 0, closing = Date.parse(str(o(d.review).closingAt));
    if (days && Number.isFinite(closing) && closing > Date.now() && closing < Date.now() + days * DAY) throw new HttpError(409, `Suppliers need at least ${days} day(s) to read this before closing. Move the closing time first (Review).`);
}
/** What stops the first envelope from opening. */
export async function questionsOpen(orgId: string, id: string): Promise<number> { return (await messagesOf(orgId, id)).filter((m) => m.kind === 'question' && !m.answeredAt).length; }

const requireRfp = (d: Obj) => { if (!objs(o(d.rfp).criteria).length) throw new HttpError(409, 'This purchase does not use the two-envelope process.'); };

export const rfpRoutes = {
    'POST /api/org/procurement/rfp/rules/get': [
        orgRoute('org.procurement.rfp.rules.get', 'PRC.setup.view', async (ctx) => {
            requireProcurement(ctx);
            const [s, nodes, assets, services] = await Promise.all([stored(ctx.orgId), listDocs(`organizations/${ctx.orgId}/structure`), adopted(ctx.orgId, 'asset'), adopted(ctx.orgId, 'service')]);
            return { ...s, currency: str(ctx.org.data.currencyCode), canManage: can(ctx, 'PRC.authority.manage'),
                legalEntities: nodes.filter((n) => str(n.data.level) === 'legal_entity' && str(n.data.status) !== 'inactive').map((n) => ({ id: n.id, name: `${str(n.data.code)} ${str(n.data.name)}`.trim() })),
                categories: [...assets.categories.map((c) => ({ key: `asset|${c.code}`, label: `Asset: ${c.name}` })), ...services.categories.map((c) => ({ key: `service|${c.code}`, label: `Service: ${c.name}` }))] };
        }),
    ],
    'POST /api/org/procurement/rfp/rules/save': [
        orgRoute('org.procurement.rfp.rules.save', 'PRC.authority.manage', async (ctx) => {
            requireProcurement(ctx);
            const reason = text(ctx.body.reason, 400), leId = str(ctx.body.legalEntityId), cur = await stored(ctx.orgId), before = await getDoc(rulesPath(ctx.orgId));
            if (reason.length < 10) throw new HttpError(400, 'Give a reason of at least 10 characters.');
            if (Number(ctx.body.expectedVersion) !== cur.version) throw new HttpError(409, 'Someone else changed these rules. Reload and apply your changes again.');
            if (leId) { const le = /^[A-Za-z0-9_-]{1,120}$/.test(leId) ? await getDoc(`organizations/${ctx.orgId}/structure/${leId}`) : null; if (!le || str(le.data.level) !== 'legal_entity') throw new HttpError(404, 'Legal entity not found.'); }
            const entities = { ...cur.entities };
            let base = cur.base;
            if (leId && ctx.body.useBase === true) delete entities[leId];
            else {
                let r: RfpRules;
                try { r = readRfpRules(ctx.body.rules); } catch (e) { throw new HttpError(400, e instanceof Error ? e.message : 'Check the rules.'); }
                if (leId) entities[leId] = r; else base = r;
            }
            const version = cur.version + 1, data = { base, entities, version, updatedAt: nowIso(), updatedBy: ctx.uid } as unknown as Doc['data'];
            if (!(await writeDoc(rulesPath(ctx.orgId), data, before ? { updateTime: before.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed these rules. Reload and apply your changes again.');
            await writeDoc(`${rulesPath(ctx.orgId)}/versions/${version}`, { ...data, reason }, { exists: false });
            await record(ctx, 'org.procurement.rfp.rules.save', leId || 'All legal entities', `Version ${version}. Reason: ${reason}`);
            return { ok: true, version };
        }),
    ],
    'POST /api/org/procurement/quotes/messages': [
        orgRoute('org.procurement.quotes.messages', 'PRC.quotes.view', async (ctx) => {
            const { loadCase } = await import('./quotations'), { id, doc } = await loadCase(ctx, ctx.body), names = new Map(objs(doc.data.invites).map((i) => [str(i.vendorId), str(i.vendorName)]));
            return { messages: (await messagesOf(ctx.orgId, id)).map((m) => ({ id: m.id, kind: m.kind, text: m.text, at: m.at, answer: m.answer, answeredAt: m.answeredAt, byName: m.byName, to: m.kind === 'clarification' ? names.get(m.vendorId) ?? '' : '' })), canWrite: can(ctx, 'PRC.quotes.manage') && str(doc.data.status) === 'sourcing' };
        }),
    ],
    // A notice to all, or a private clarification of one offer after the technical envelopes opened.
    'POST /api/org/procurement/quotes/messages/send': [
        orgRoute('org.procurement.quotes.messages.send', 'PRC.quotes.view', async (ctx) => {
            const { change, closingPassed } = await import('./quotations'), kind = str(ctx.body.kind), body = text(ctx.body.text, 2000), vendorId = str(ctx.body.vendorId);
            if (!can(ctx, 'PRC.quotes.manage') && !(kind === 'clarification' && can(ctx, 'PRC.quotes.evaluate'))) throw new HttpError(403, 'You do not have permission to write to suppliers.');
            if (body.length < 10) throw new HttpError(400, 'Write at least 10 characters.');
            return change(ctx, ctx.body, `messages.${kind === 'notice' ? 'notice' : 'clarification'}`, false, async (d, id) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This purchase is not collecting offers.');
                if (kind === 'notice') { if (closingPassed(d)) throw new HttpError(409, 'Offers have closed, so nothing can change any more.'); needTime(d); }
                else if (kind === 'clarification') {
                    requireRfp(d);
                    if (envelopeOf(d) !== 'scoring' || !objs(o(d.rfp).offers).some((x) => str(x.vendorId) === vendorId)) throw new HttpError(409, 'Clarify an offer while its technical envelope is being scored.');
                } else throw new HttpError(400, 'Choose a notice or a clarification.');
                await writeDoc(`${messagesPath(ctx.orgId, id)}/${newId()}`, { kind, text: body, at: nowIso(), vendorId: kind === 'clarification' ? vendorId : '', answer: '', answeredAt: '', by: ctx.uid, byName: nameOf(ctx) }, { exists: false });
                const to = kind === 'notice' ? invited(d) : [vendorId], sent = await tell(ctx.orgId, d, to, `${kind === 'notice' ? 'Change to' : 'A question about your offer for'} ${str(d.number)}`, kind === 'notice' ? 'The buyer published a change or notice.' : 'The buyer asks you to clarify your technical offer. Prices cannot be changed or mentioned.');
                return { patch: {}, event: kind === 'notice' ? 'notice to all suppliers' : 'clarification asked', note: body.slice(0, 300), label: kind === 'notice' ? 'Notice sent to all suppliers' : `Clarification asked from ${vendorId}`, result: { sent, of: to.length } };
            });
        }),
    ],
    'POST /api/org/procurement/quotes/messages/answer': [
        orgRoute('org.procurement.quotes.messages.answer', 'PRC.quotes.manage', async (ctx) => {
            const { change } = await import('./quotations'), mid = str(ctx.body.messageId), answer = text(ctx.body.answer, 2000);
            if (answer.length < 5) throw new HttpError(400, 'Write the answer.');
            return change(ctx, ctx.body, 'messages.answer', true, async (d, id) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This purchase is not collecting offers.');
                const path = `${messagesPath(ctx.orgId, id)}/${/^M[A-Z0-9]{6,30}$/.test(mid) ? mid : '_'}`, m = await getDoc(path);
                if (!m || str(m.data.kind) !== 'question') throw new HttpError(404, 'Question not found.');
                if (str(m.data.answeredAt)) throw new HttpError(409, 'This question is already answered. Send a notice to correct it.');
                needTime(d);
                if (!(await writeDoc(path, { ...m.data, answer, answeredAt: nowIso(), answeredBy: ctx.uid, byName: nameOf(ctx) }, { updateTime: m.updateTime }))) throw new HttpError(409, 'Try again in a moment.');
                const to = invited(d), sent = await tell(ctx.orgId, d, to, `Question answered on ${str(d.number)}`, 'The buyer answered a question. Every invited supplier sees the same answer.');
                return { patch: { openQuestions: await questionsOpen(ctx.orgId, id) }, event: 'question answered to all', note: answer.slice(0, 300), label: 'Question answered to all suppliers', result: { sent, of: to.length } };
            });
        }),
    ],
    'POST /api/org/procurement/quotes/rfp/score': [
        orgRoute('org.procurement.quotes.rfp.score', 'PRC.quotes.evaluate', async (ctx) => {
            const { change } = await import('./quotations');
            return change(ctx, ctx.body, 'rfp.score', false, async (d) => {
                requireRfp(d);
                if (isObj(o(d.rfp).brief)) throw new HttpError(409, 'MEMS scores these offers from their answers.');
                if (str(d.status) !== 'sourcing' || envelopeOf(d) !== 'scoring') throw new HttpError(409, 'Technical offers are scored after their envelopes open and before the prices do.');
                if (objs(d.conflicts).some((x) => str(x.uid) === ctx.uid) && !(solo(ctx, d) && bypass(ctx, 'prc.quotes.conflict'))) throw new HttpError(403, 'You declared a conflict of interest on this purchase, so you no longer take part in it.');
                if ([str(d.createdBy), str(o(d.review).reviewedBy)].includes(ctx.uid) && !bypass(ctx, 'prc.rfp.scorer_independence')) throw new HttpError(403, 'You run this purchase, so other people score the offers.');
                const rfp = o(d.rfp), at = nowIso(), name = nameOf(ctx);
                if (str(ctx.body.conflict) === 'declared') {
                    const note = text(ctx.body.note, 300);
                    if (note.length < 10) throw new HttpError(400, 'Describe the conflict of interest (at least 10 characters).');
                    return { patch: { conflicts: [...objs(d.conflicts), { uid: ctx.uid, name, at, note }], rfp: { ...rfp, scores: objs(rfp.scores).filter((s) => str(s.uid) !== ctx.uid) } }, event: 'conflict declared', note, label: `Conflict declared by ${name}` };
                }
                if (str(ctx.body.conflict) !== 'none') throw new HttpError(400, 'Declare whether you have a conflict of interest.');
                const criteria = rfp.criteria as unknown as Criterion[], given = o(ctx.body.marks), marks: Obj = {}, notes: Obj = {};
                for (const x of objs(rfp.offers)) {
                    const v = str(x.vendorId), row = o(given[v]), out: Record<string, number> = {};
                    for (const c of criteria) { const n = Number(row[c.code]); if (row[c.code] === '' || row[c.code] === undefined || !Number.isFinite(n) || n < 0 || n > 10) throw new HttpError(400, `${str(x.vendorName)}: mark ${c.label} from 0 to 10.`); out[c.code] = Math.round(n * 10) / 10; }
                    marks[v] = out;
                    const note = text(o(ctx.body.notes)[v], 1000);
                    if (note.length < 10) throw new HttpError(400, `${str(x.vendorName)}: explain your marks in at least 10 characters.`);
                    notes[v] = note;
                }
                return { patch: { rfp: { ...rfp, scores: [...objs(rfp.scores).filter((s) => str(s.uid) !== ctx.uid), { uid: ctx.uid, name, at, marks, notes }] } }, event: 'technical offers scored', note: name, label: `Technical offers scored by ${name}` };
            });
        }),
    ],
    // Ends the technical evaluation. From here the prices of the offers that passed can be opened.
    'POST /api/org/procurement/quotes/rfp/finish': [
        orgRoute('org.procurement.quotes.rfp.finish', 'PRC.quotes.manage', async (ctx) => {
            const { change } = await import('./quotations');
            return change(ctx, ctx.body, 'rfp.finish', true, async (d, id) => {
                requireRfp(d);
                if (str(d.status) !== 'sourcing' || envelopeOf(d) !== 'scoring') throw new HttpError(409, 'The technical offers are not being scored.');
                if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that the technical evaluation is complete.');
                const rfp = o(d.rfp), scores = objs(rfp.scores), need = Math.max(2, Number(o(d.review).minEvaluators) || 0), open = (await messagesOf(ctx.orgId, id)).filter((m) => m.kind === 'clarification' && !m.answeredAt).length;
                if (scores.length < need && !(scores.length && bypass(ctx, 'prc.rfp.min_scorers'))) throw new HttpError(409, `${need} evaluators must score the offers. ${scores.length} did.`);
                if (open && ctx.body.withoutAnswers !== true) throw new HttpError(409, `${open} clarification(s) wait for the supplier's answer.`);
                const criteria = rfp.criteria as unknown as Criterion[], pass = Number(rfp.passMark) || 0;
                const results = objs(rfp.offers).map((x) => { const v = str(x.vendorId), score = technicalScore(criteria, Object.fromEntries(scores.map((s) => [str(s.uid), o(o(s.marks)[v]) as Record<string, number>]))); return { vendorId: v, vendorName: str(x.vendorName), score, passed: score >= pass }; });
                if (!results.some((r) => r.passed)) throw new HttpError(409, `No offer reached the pass mark of ${pass}. Cancel this purchase and source again.`);
                return { patch: { rfp: { ...rfp, results, techDoneAt: nowIso(), techDoneBy: ctx.uid } }, event: 'technical evaluation finished', note: results.map((r) => `${r.vendorName} ${r.score}${r.passed ? '' : ' (below the pass mark)'}`).join('; ').slice(0, 380), label: 'Technical evaluation finished' };
            });
        }),
    ],
};
