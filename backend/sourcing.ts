import { HttpError, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc, type RequestMeta } from './core';
import { orgRoute, publicRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { isTest, solo } from './testRecords';
import { can, requireProcurement } from './procurementSetup';
import { bankVerified, vendorsPath } from './vendors';
import { nameOfUser } from './prjIdeas';
import { casesPath, change, closingPassed, latestRates } from './quotations';
import { messagesPath, passedOf, tell } from './rfp';
import { lockCase, log, session, type Open } from './supplierQuote';
import { ordersPath } from './purchaseOrders';
import { codify } from '../src/shared/rfpCodes';
import { PAST, scoreAnswers, type Answers, type AskLine, type Brief, type Score } from '../src/shared/scopeRfp';
import { agreed, agreementRows, goesOnSite, onboardSteps, quoteTotal, replyGaps, type Agreement, type Ask, type Reply, type Step } from '../src/shared/sourcing';
import { readPlan, itemMoney } from '../src/shared/projectPlan';
import { chargesTotal, rescaleCharges, type Charge } from '../src/shared/procurementCharges';

// ---------------------------------------------------------------------------
// Buying one project scope, from the request to the supplier who may start: the parts between the closing of a request
// for proposal and the work. All of it lives on the quotation case, so there is one record and one history.
//
//   procurement_quotations/{QTN}.engage       intention to bid, site visit and briefing, with who came
//   procurement_quotations/{QTN}.few          an approved reason to score fewer offers than the project asked for
//   procurement_quotations/{QTN}.nego         rounds with the best offer; the supplier answers on its own page
//   procurement_quotations/{QTN}.agreement    the scope line by line, accepted by both; no requisition without it
//   procurement_quotations/{QTN}.onboard      kick-off, insurance and safety induction
//
// Scores are worked out by MEMS from the answers. Nobody types one.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {}), objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []), r2 = (n: number) => Math.round(n * 100) / 100, fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const text = (v: unknown, n: number) => str(v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n), said = (b: Obj, what: string, min = 10) => { const r = text(b.note ?? b.reason, 1000); if (r.length < min) throw new HttpError(400, `${what}, in at least ${min} characters.`); return r; };
export const briefOf = (d: Obj): Brief | null => (isObj(o(d.rfp).brief) ? codify(o(d.rfp).brief as unknown as Brief, objs(o(d.rfp).asks) as unknown as AskLine[]) : null);
const DAY = 86_400_000;

// ----- Scoring -----

/** The past results of a supplier, 0 to 100. Nothing on record means it is not scored on it. */
export const pastOf = (v: Obj | undefined) => (typeof v?.srmScore === 'number' ? Math.max(0, Math.min(100, v.srmScore)) : null);
/** Scores the opened offers. The same answers always give the same result. */
export function scoreOffers(d: Obj, offers: Obj[], vendors: Map<string, Doc>): Obj[] {
    const b = briefOf(d)!; return offers.map((x) => { const past = pastOf(vendors.get(str(x.vendorId))?.data), s: Score = scoreAnswers(b, o(x.answers) as unknown as Answers, past); return { vendorId: str(x.vendorId), vendorName: str(x.vendorName), score: s.score, passed: s.passed, technical: s.technical, supplier: s.supplier, out: s.out, marks: s.marks, past, deviations: s.deviations }; });
}
/** Why the technical envelopes stay closed: fewer offers than the project asked for, without an approved reason. */
export function fewGate(d: Obj, received: number): string { const b = briefOf(d); return b && received < b.minOffers && str(o(d.few).status) !== 'approved' ? `${received} of ${b.minOffers} offers came in. Give suppliers more time, or have a reason approved to go on.` : ''; }

// ----- Gates on the way to the order -----

/** The cost the plan in force carries for this scope, in its own currency. */
async function scopeCost(orgId: string, d: Obj): Promise<{ cost: number; currency: string; name: string } | null> {
    const inv = o(objs(d.lines)[0]?.investment), p = str(inv.id) ? await getDoc(`organizations/${orgId}/prj_projects/${str(inv.id)}`) : null, i = p && isObj(p.data.plan) ? readPlan(p.data.plan).items.find((x) => x.id === str(inv.scope)) : undefined;
    return i ? { cost: itemMoney(i), currency: str(p!.data.currency), name: i.name } : null;
}
export interface Money { award: number; cost: number; currency: string; over: number }
export async function awardAgainst(orgId: string, own: string, d: Obj): Promise<Money | null> {
    const q = objs(d.quotes).find((x) => str(x.id) === str(o(d.recommendation).quoteId)), c = q ? await scopeCost(orgId, d) : null; if (!q || !c) return null;
    const fx = await latestRates(own), total = quoteTotal(q) + chargesTotal(objs(q.charges) as unknown as Charge[]), a = fx.rate(str(q.currency)), b = fx.rate(c.currency), award = str(q.currency) === c.currency ? r2(total) : a && b ? r2((total * a) / b) : NaN;
    return { award, cost: r2(c.cost), currency: c.currency, over: Number.isFinite(award) ? Math.max(0, r2(award - c.cost)) : NaN };
}
/** Refuses a requisition of a scope before both agreed on it, before its cost is approved and before the supplier is ready. */
export async function needAgreed(ctx: OrgContext, d: Obj): Promise<void> {
    if (!briefOf(d)) return; if (!agreed(d.agreement as unknown as Agreement)) throw new HttpError(409, 'The project and the supplier sign the scope agreement first.');
    const m = await awardAgainst(ctx.orgId, str(ctx.org.data.currencyCode), d); if (!m || !Number.isFinite(m.award)) throw new HttpError(409, 'The offer cannot be compared with the approved cost of the scope: its exchange rate or its scope is missing.');
    // Rounding of a currency never stops an order.
    if (m.over > Math.max(1, m.cost * 0.0005)) throw new HttpError(409, `The offer is ${m.currency} ${fmt(m.award)} and the approved cost of the scope is ${fmt(m.cost)}. Raise the cost of the scope in the phase plan by ${fmt(m.over)} and have it approved first.`);
}
export const agreementNote = (d: Obj) => { const a = d.agreement as unknown as Agreement | undefined; return a && agreed(a) ? { ref: `${str(d.number)}-SA`, rows: a.rows.length, buyer: a.buyer, supplier: a.supplier, advancePct: a.advancePct, caseId: str(d.number) } : null; };

// ----- One view for the project, the buyer and the supplier -----

export interface SourcingView {
    id: string; status: string; brief: Brief; closingAt: string; closed: boolean; stage: number; invites: Array<{ id: string; name: string; status: string; prospect: boolean; intent: string; visit: number; came: number }>; engage: Obj; few: Obj | null; received: number; canFew: boolean; decideFew: boolean;
    offers: Array<{ vendorId: string; name: string; score: number; technical: number; supplier: number; passed: boolean; out: string[]; deviations: number; answers: Answers; marks: Score['marks']; past: number | null; files: Obj[]; total: number | null; currency: string; price: number | null; final: number | null }>;
    best: string; nego: Obj | null; agreement: Agreement | null; onboard: Step[]; money: Money | null; order: { id: string; status: string } | null; can: { engage: boolean; negotiate: boolean; agree: boolean; onboard: boolean }; test: boolean;
}
async function orderOf(orgId: string, caseId: string): Promise<Doc | null> { return (await listDocs(ordersPath(orgId))).filter((p) => !['cancelled', 'rejected', 'discarded', 'superseded'].includes(str(p.data.status)) && objs(p.data.lines).some((l) => str(l.quotationId) === caseId)).sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }))[0] ?? null; }
/** Who signs and onboards for the buyer: the project manager, or the owner of the scope. */
async function sidesWith(ctx: OrgContext, d: Obj): Promise<boolean> { const inv = o(objs(d.lines)[0]?.investment), p = str(inv.id) ? await getDoc(`organizations/${ctx.orgId}/prj_projects/${str(inv.id)}`) : null; return !!p && (str(o(p.data.manager).uid) === ctx.uid || (isObj(p.data.plan) && readPlan(p.data.plan).items.some((i) => i.id === str(inv.scope) && i.owner?.uid === ctx.uid)) || solo(ctx, d)); }
export async function viewOf(ctx: OrgContext, k: Doc, mine: boolean): Promise<SourcingView | null> {
    const d = k.data, brief = briefOf(d); if (!brief) return null;
    const own = str(ctx.org.data.currencyCode), [vendors, tech, order, fx, side, money] = await Promise.all([Promise.all(objs(d.invites).map((i) => getDoc(`${vendorsPath(ctx.orgId)}/${str(i.vendorId)}`))), listDocs(`${casesPath(ctx.orgId)}/${k.id}/technical`), orderOf(ctx.orgId, k.id), latestRates(own), mine ? sidesWith(ctx, d) : Promise.resolve(false), awardAgainst(ctx.orgId, own, d)]), by = new Map(vendors.filter((v): v is Doc => !!v).map((v) => [v.id, v])), rfp = o(d.rfp), opened = !!str(o(d.opening).openedAt), quotes = objs(d.quotes), base = (q: Obj) => { const r = fx.rate(str(q.currency)); return r ? (quoteTotal(q) + chargesTotal(objs(q.charges) as unknown as Charge[])) * r : NaN; }, prices = quotes.map(base).filter((n) => n > 0), low = prices.length ? Math.min(...prices) : 0, w = brief.weights;
    const offers = objs(rfp.results).map((x) => { const q = opened ? quotes.find((y) => str(y.vendorId) === str(x.vendorId)) : undefined, b = q ? base(q) : NaN, price = b > 0 ? Math.round((low / b) * 1000) / 10 : null, off = objs(rfp.offers).find((y) => str(y.vendorId) === str(x.vendorId)) ?? {}; return { vendorId: str(x.vendorId), name: str(x.vendorName), score: Number(x.score) || 0, technical: Number(x.technical) || 0, supplier: Number(x.supplier) || 0, passed: x.passed === true, out: (Array.isArray(x.out) ? x.out : []).map(str), deviations: Number(x.deviations) || 0, answers: o(off.answers) as unknown as Answers, marks: objs(x.marks) as unknown as Score['marks'], past: typeof x.past === 'number' ? x.past : null, files: objs(off.files), total: q ? r2(quoteTotal(q) + chargesTotal(objs(q.charges) as unknown as Charge[])) : null, currency: q ? str(q.currency) : '', price, final: price === null || x.passed !== true ? null : Math.round((((Number(x.score) || 0) * (w.technical + w.supplier) + price * w.price) / 100) * 10) / 10 }; }).sort((a, b) => (b.final ?? -1) - (a.final ?? -1) || Number(b.passed) - Number(a.passed) || b.score - a.score);
    const s = str(d.status), closed = closingPassed(d), chosen = str(o(d.recommendation).vendorId), v = chosen ? by.get(chosen) : undefined, a = (d.agreement as unknown as Agreement | undefined) ?? null, steps = onboardSteps(d, v?.data ?? null, !!v && bankVerified(v.data), order?.data ?? null, goesOnSite(d)), few = isObj(d.few) ? d.few : null, live = s === 'sourcing';
    const stage = steps.every((x) => x.done) ? 12 : order && str(order.data.approvedAt) ? 11 : agreed(a) ? 10 : s === 'recommended' ? 9 : opened ? 8 : closed || str(rfp.techOpenedAt) ? 7 : objs(d.invites).length ? 6 : 5;
    return {
        id: k.id, status: s, brief, closingAt: str(o(d.review).closingAt), closed, stage, invites: objs(d.invites).map((i) => { const e = o(o(o(d.engage).answers)[str(i.vendorId)]); return { id: str(i.vendorId), name: str(i.vendorName), status: str(i.status), prospect: str(by.get(str(i.vendorId))?.data.status) !== 'approved', intent: str(e.intent), visit: Array.isArray(e.visitors) ? e.visitors.length : 0, came: Number(e.came) || 0 }; }),
        engage: Object.fromEntries(['intentBy', 'visitAt', 'briefingAt', 'briefingPlace', 'briefingNotes', 'notesAt', 'visitDone'].map((x) => [x, str(o(d.engage)[x])])), few, received: tech.length, canFew: live && closed && !str(rfp.techOpenedAt) && tech.length > 0 && tech.length < brief.minOffers && str(few?.status) !== 'approved' && str(few?.status) !== 'asked' && can(ctx, 'PRC.quotes.manage'), decideFew: live && str(few?.status) === 'asked' && can(ctx, 'PRC.quotes.waiver') && (str(few?.by) !== ctx.uid || solo(ctx, d)),
        offers, best: offers.find((x) => x.final !== null)?.vendorId ?? '', nego: isObj(d.nego) ? d.nego : null, agreement: a, onboard: s === 'recommended' ? steps : [], money, order: order ? { id: order.id, status: str(order.data.status) } : null,
        can: { engage: live && !closed && can(ctx, 'PRC.quotes.manage'), negotiate: live && opened && can(ctx, 'PRC.quotes.manage'), agree: side && s === 'recommended' && !agreed(a), onboard: side && s === 'recommended' && agreed(a) }, test: isTest(d),
    };
}
/** For the page of the scope: the case that came from its requirement. */
export async function sourcingFor(ctx: OrgContext, requirementId: string, mine: boolean): Promise<{ requirement: { id: string; status: string }; view: SourcingView | null } | null> {
    const r = await getDoc(`organizations/${ctx.orgId}/procurement_requirements/${requirementId}`); if (!r) return null;
    const k = (await listDocs(casesPath(ctx.orgId))).filter((c) => str(c.data.requirementId) === requirementId && str(c.data.status) !== 'cancelled').sort((a, b) => b.id.localeCompare(a.id))[0];
    return { requirement: { id: r.id, status: str(r.data.status) }, view: k ? await viewOf(ctx, k, mine) : null };
}
async function caseFor(ctx: OrgContext, raw: unknown): Promise<Doc> { const id = str(raw), k = /^QTN\d{9}$/.test(id) ? await getDoc(`${casesPath(ctx.orgId)}/${id}`) : null; if (!k || !briefOf(k.data) || !(await sidesWith(ctx, k.data))) throw new HttpError(404, 'This request was not found.'); return k; }
/** A change by the project on the case, under the same lock and history as every other change. */
async function onCase(ctx: OrgContext, k: Doc, action: string, run: (d: Obj) => { patch: Obj; event: string; note: string }): Promise<{ ok: true }> {
    const { onRecord } = await import('./recordLock'), { record } = await import('./org');
    return onRecord(`organizations/${ctx.orgId}/procurement_quotation_locks/${k.id}`, ctx.uid, 'This quotation', async () => { const now = (await getDoc(`${casesPath(ctx.orgId)}/${k.id}`))!, x = run(now.data), at = nowIso(); await writeDoc(`${casesPath(ctx.orgId)}/${k.id}`, { ...now.data, ...x.patch, updatedAt: at, version: (Number(now.data.version) || 1) + 1, history: [...objs(now.data.history), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action: x.event, note: x.note.slice(0, 380), from: str(now.data.status), to: str(now.data.status) }] }); await record(ctx, `org.prj.rfp.${action}`, k.id, `${x.event}. ${x.note}`.slice(0, 400)); return { ok: true as const }; });
}
/** The agreement opens with the recommendation and starts again when another offer is recommended. */
export function startAgreement(d: Obj, quote: Obj): Obj {
    const b = briefOf(d); if (!b) return {}; const off = objs(o(d.rfp).offers).find((x) => str(x.vendorId) === str(quote.vendorId)) ?? {}, answers = o(off.answers) as unknown as Answers, asked = Number(answers['T-PAY']?.value) || 0, n = o(d.nego), adv = str(n.vendorId) === str(quote.vendorId) && typeof n.advancePct === 'number' ? n.advancePct : Math.min(asked, b.advancePct);
    return { agreement: { rows: agreementRows(d, quote, b, answers, adv), buyer: null, supplier: null, advancePct: adv, startedAt: nowIso() } as unknown as Obj };
}
const advanceNow = (d: Obj, vendorId: string) => { const n = o(d.nego); if (str(n.vendorId) === vendorId && typeof n.advancePct === 'number') return n.advancePct; const off = objs(o(d.rfp).offers).find((x) => str(x.vendorId) === vendorId) ?? {}; return Math.min(Number(o(o(off.answers)['T-PAY']).value) || 0, briefOf(d)?.advancePct ?? 0); };
const when = (v: unknown, label: string): string => { if (!str(v)) return ''; const t = Date.parse(str(v)); if (!Number.isFinite(t)) throw new HttpError(400, `${label}: choose a date.`); return new Date(t).toISOString(); };

/** What waits for this supplier after closing: it opens the link again. */
export function supplierTask(d: Obj, vendorId: string): 'negotiate' | 'agree' | '' { const n = o(d.nego); if (str(d.status) === 'sourcing' && str(n.vendorId) === vendorId && str(n.status) === 'open' && Date.parse(str(n.until)) > Date.now()) return 'negotiate'; const a = d.agreement as unknown as Agreement | undefined; return str(d.status) === 'recommended' && a && !a.supplier && str(o(d.recommendation).vendorId) === vendorId ? 'agree' : ''; }
/** The parts of a scope proposal that its supplier sees. Never another supplier, a budget or a score. */
export function supplierSide(d: Obj, vendorId: string): Obj {
    const b = briefOf(d), e = o(d.engage), mine = o(o(e.answers)[vendorId]), n = o(d.nego), q = objs(d.quotes).find((x) => str(x.vendorId) === vendorId), task = supplierTask(d, vendorId);
    return { engage: b ? { intentOn: b.intent, visitOn: b.visit, visitPlace: b.visitPlace, briefingOn: b.briefing, intentBy: str(e.intentBy), visitAt: str(e.visitAt), briefingAt: str(e.briefingAt), briefingPlace: str(e.briefingPlace), briefingNotes: str(e.briefingNotes), intent: str(mine.intent), visitors: Array.isArray(mine.visitors) ? mine.visitors.map(str) : [] } : null, needBy: b?.needBy ?? '', notes: b?.notes ?? '', advancePct: b?.advancePct ?? 0, days: b?.days ?? 0, task,
        nego: task === 'negotiate' && q ? { until: str(n.until), ask: o(n.ask), round: objs(n.rounds).length + 1, now: { currency: str(q.currency), lines: objs(q.lines).filter((l) => l.bid !== false).map((l) => ({ no: Number(l.no), item: str(objs(d.lines).find((x) => Number(x.no) === Number(l.no))?.itemName) || str(objs(d.lines).find((x) => Number(x.no) === Number(l.no))?.requirement), quantity: Number(l.quantity) || 0, unitPrice: Number(l.unitPrice) || 0 })), leadTimeDays: Number(q.leadTimeDays) || 0, warrantyMonths: Number(q.warrantyMonths) || 0, advancePct: advanceNow(d, vendorId) } } : null, agreement: str(o(d.recommendation).vendorId) === vendorId && d.agreement ? { ...o(d.agreement), buyer: o(o(d.agreement).buyer).at ? { name: str(o(o(d.agreement).buyer).name), at: str(o(o(d.agreement).buyer).at), uid: '' } : null } : null };
}
const bySupplier = async (x: Open, meta: RequestMeta, patch: (d: Obj) => Promise<Obj> | Obj, action: string, note: string) => lockCase(x.orgId, x.caseId, async () => { const path = `${casesPath(x.orgId)}/${x.caseId}`, k = (await getDoc(path))!, at = nowIso(), p = await patch(k.data); await writeDoc(path, { ...k.data, ...p, version: (Number(k.data.version) || 1) + 1, updatedAt: at, history: [...objs(k.data.history), { at, by: `supplier:${x.vendorId}`, byName: str(x.vendor.data.legalName), action, note: note.slice(0, 380), from: str(k.data.status), to: str(k.data.status) }] }); await log(x, meta, action.replace(/[^a-z]+/gi, '_').toLowerCase(), note); return { ok: true }; });

export const sourcingRoutes = {
    'POST /api/org/procurement/sourcing/get': [
        orgRoute('org.procurement.sourcing.get', 'PRC.quotes.view', async (ctx) => { const { loadCase } = await import('./quotations'), { doc } = await loadCase(ctx, ctx.body); return { view: await viewOf(ctx, doc, await sidesWith(ctx, doc.data)) }; }),
    ],
    // Dates of the engagement, who came, and the notes of the briefing for every bidder alike.
    'POST /api/org/procurement/sourcing/engage': [
        orgRoute('org.procurement.sourcing.engage', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'engage', true, async (d, id) => {
                const b = briefOf(d); if (!b) throw new HttpError(409, 'This purchase has no scope proposal.'); if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This purchase is not collecting offers.');
                const e = o(d.engage), closing = Date.parse(str(o(d.review).closingAt)), act = str(ctx.body.action), vendorId = str(ctx.body.vendorId), answers = o(e.answers);
                if (act === 'came') { if (!objs(d.invites).some((i) => str(i.vendorId) === vendorId)) throw new HttpError(404, 'Supplier not found.'); const n = Number(ctx.body.people); if (!Number.isInteger(n) || n < 0 || n > 50) throw new HttpError(400, 'Enter how many people came.'); return { patch: { engage: { ...e, visitDone: str(e.visitDone) || nowIso(), answers: { ...answers, [vendorId]: { ...o(answers[vendorId]), came: n } } } }, event: 'site visit recorded', note: `${str(objs(d.invites).find((i) => str(i.vendorId) === vendorId)?.vendorName)}: ${n}`, label: 'Site visit recorded' }; }
                if (closingPassed(d)) throw new HttpError(409, 'Offers have closed.');
                if (act === 'notes') { const notes = said(ctx.body, 'Write what was explained and answered', 20); await writeDoc(`${messagesPath(ctx.orgId, id)}/M${Date.now().toString(36).toUpperCase()}BRIEF`, { kind: 'notice', text: `Notes of the briefing\n${notes}`, at: nowIso(), vendorId: '', answer: '', answeredAt: '', by: ctx.uid, byName: nameOfUser(ctx.me) }, { exists: false }); await tell(ctx.orgId, d, objs(d.invites).filter((i) => str(i.linkId) && str(i.status) !== 'declined').map((i) => str(i.vendorId)), `Briefing notes for ${str(d.number)}`, 'The notes of the briefing are ready. Every bidder reads the same notes.'); return { patch: { engage: { ...e, briefingNotes: notes, notesAt: nowIso() } }, event: 'briefing notes shared with every bidder', note: notes.slice(0, 300), label: 'Briefing notes shared' }; }
                const next = { ...e, intentBy: b.intent ? when(ctx.body.intentBy, 'Intention to bid') : '', visitAt: b.visit ? when(ctx.body.visitAt, 'Site visit') : '', briefingAt: b.briefing ? when(ctx.body.briefingAt, 'Briefing') : '', briefingPlace: text(ctx.body.briefingPlace, 300) };
                for (const [k, label] of [['intentBy', 'The intention to bid'], ['visitAt', 'The site visit'], ['briefingAt', 'The briefing']] as const) { const t = Date.parse(next[k]); if (next[k] && next[k] !== str(e[k]) && (t <= Date.now() || t >= closing)) throw new HttpError(400, `${label} is between now and the closing time.`); }
                if (b.briefing && next.briefingAt && next.briefingPlace.length < 5) throw new HttpError(400, 'Say where the briefing is, or give its link.');
                const sent = objs(d.invites).filter((i) => str(i.linkId) && str(i.status) !== 'declined').map((i) => str(i.vendorId)); if (sent.length) await tell(ctx.orgId, d, sent, `Dates for ${str(d.number)}`, 'The dates of the site visit, the briefing or your intention to bid are set.');
                return { patch: { engage: next }, event: 'engagement dates set', note: ['intentBy', 'visitAt', 'briefingAt'].map((k) => str(o(next)[k]).slice(0, 16).replace('T', ' ')).filter(Boolean).join(', '), label: 'Engagement dates set' };
            })
        ),
    ],
    // Fewer offers than the project asked for: the buyer explains, another person decides.
    'POST /api/org/procurement/sourcing/few': [
        orgRoute('org.procurement.sourcing.few', 'PRC.quotes.manage', async (ctx) => change(ctx, ctx.body, 'few', true, async (d, id) => { const b = briefOf(d), n = (await listDocs(`${casesPath(ctx.orgId)}/${id}/technical`)).length; if (!b || str(d.status) !== 'sourcing' || !closingPassed(d) || str(o(d.rfp).techOpenedAt)) throw new HttpError(409, 'This is asked after closing and before the offers are opened.'); if (!n) throw new HttpError(409, 'No offer was received. Cancel this purchase and source again.'); if (n >= b.minOffers) throw new HttpError(409, 'Enough offers came in.'); const note = said(ctx.body, 'Say why it can go on with fewer offers', 20); return { patch: { few: { status: 'asked', reason: note, received: n, needed: b.minOffers, by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso() } }, event: 'asked to go on with fewer offers', note: `${n} of ${b.minOffers}. ${note}`, label: 'Asked to go on with fewer offers' }; })),
    ],
    'POST /api/org/procurement/sourcing/few/decide': [
        orgRoute('org.procurement.sourcing.few.decide', 'PRC.quotes.waiver', async (ctx) => change(ctx, ctx.body, 'few.decide', false, async (d) => { const f = o(d.few); if (str(f.status) !== 'asked') throw new HttpError(409, 'Nothing waits for a decision.'); if ([str(f.by), str(d.createdBy)].includes(ctx.uid) && !bypass(ctx, 'prc.sourcing.few')) throw new HttpError(403, 'You run this purchase, so someone else decides.'); const ok = str(ctx.body.action) === 'approve', note = ok ? text(ctx.body.note, 400) : said(ctx.body, 'Give the reason'); return { patch: { few: { ...f, status: ok ? 'approved' : 'refused', decidedBy: ctx.uid, decidedByName: nameOfUser(ctx.me), decidedAt: nowIso(), note } }, event: ok ? 'fewer offers approved' : 'fewer offers refused', note, label: ok ? 'Fewer offers approved' : 'Fewer offers refused' }; })),
    ],
    // A round with the best offer only. Up to three; each answer replaces the offer and stays on record.
    'POST /api/org/procurement/sourcing/negotiate': [
        orgRoute('org.procurement.sourcing.negotiate', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'negotiate', true, async (d, id) => {
                const b = briefOf(d); if (!b || str(d.status) !== 'sourcing' || !str(o(d.opening).openedAt)) throw new HttpError(409, 'Negotiate after the prices are open and before the recommendation.');
                const n = o(d.nego), act = str(ctx.body.action), rounds = objs(n.rounds);
                if (act === 'close') { if (str(n.status) !== 'open') throw new HttpError(409, 'No round is open.'); return { patch: { nego: { ...n, status: 'closed' } }, event: 'negotiation round closed', note: 'Without an answer', label: 'Negotiation round closed' }; }
                if (str(n.status) === 'open' && Date.parse(str(n.until)) > Date.now()) throw new HttpError(409, 'The supplier still has time to answer this round.'); if (rounds.length >= 3) throw new HttpError(409, 'Three rounds are the limit.');
                const v = (await viewOf(ctx, { id, data: d, updateTime: '' } as Doc, false))!, best = v.offers.find((x) => x.vendorId === v.best), q = objs(d.quotes).find((x) => str(x.vendorId) === v.best); if (!best || !q || !passedOf(d).has(v.best)) throw new HttpError(409, 'No offer passed, so there is nothing to negotiate.');
                if (str(n.vendorId) && str(n.vendorId) !== v.best && rounds.length) throw new HttpError(409, 'The best offer changed. Negotiation stays with the supplier it started with.');
                const num = (k: string, label: string, max: number) => { const x = str(ctx.body[k]).trim(); if (!x) return null; const y = Number(x); if (!Number.isFinite(y) || y < 0 || y > max) throw new HttpError(400, `${label}: enter a number.`); return y; }, ask: Ask = { total: num('total', 'Total', 1e13) ?? 0, leadDays: num('leadDays', 'Delivery', 3650), advancePct: num('advancePct', 'Down payment', 50), warrantyMonths: num('warrantyMonths', 'Warranty', 600), payment: text(ctx.body.payment, 200), note: text(ctx.body.note, 1000) };
                if (!ask.total && ask.leadDays === null && ask.advancePct === null && ask.warrantyMonths === null && !ask.payment && ask.note.length < 10) throw new HttpError(400, 'Say what you want to improve.'); if (ask.total && ask.total > quoteTotal(q) + 0.005) throw new HttpError(400, 'The total you aim for is above the offer.');
                const days = Number(ctx.body.days) || 5; if (!Number.isInteger(days) || days < 1 || days > 30) throw new HttpError(400, 'Give 1 to 30 days to answer.'); const until = new Date(Date.now() + days * DAY).toISOString(); await tell(ctx.orgId, d, [v.best], `Your offer for ${str(d.number)}`, `The buyer wants to improve your offer with you. Answer before ${until.slice(0, 16).replace('T', ' ')} UTC. Your offer stays valid if you change nothing.`);
                return { patch: { nego: { ...n, vendorId: v.best, vendorName: best.name, status: 'open', ask: ask as unknown as Obj, until, openedBy: ctx.uid, openedByName: nameOfUser(ctx.me), openedAt: nowIso(), rounds } }, event: `negotiation round ${rounds.length + 1} opened`, note: `${best.name}${ask.total ? `, total ${fmt(ask.total)}` : ''}${ask.note ? `. ${ask.note}` : ''}`, label: `Negotiation round ${rounds.length + 1}` };
            })
        ),
    ],
    // The project confirms the scope line by line and signs it. A changed line is confirmed again by both.
    'POST /api/org/prj/rfp/agree': [
        orgRoute('org.prj.rfp.agree', 'PRJ.idea', async (ctx) => {
            const k = await caseFor(ctx, ctx.body.case), b = ctx.body, act = str(b.action), keys = new Set((Array.isArray(b.rows) ? b.rows : []).map(str));
            return onCase(ctx, k, 'agree', (d) => {
                const a = d.agreement as unknown as Agreement | undefined; if (str(d.status) !== 'recommended' || !a) throw new HttpError(409, 'The scope agreement starts with the recommendation.'); if (agreed(a)) throw new HttpError(409, 'Both sides signed this agreement.');
                if (act === 'ok') { const n = a.rows.filter((r) => keys.has(r.key)).length; if (!n) throw new HttpError(400, 'Choose the lines.'); return { patch: { agreement: { ...a, rows: a.rows.map((r) => (keys.has(r.key) ? { ...r, buyer: b.on !== false } : r)), buyer: null } as unknown as Obj }, event: 'scope lines confirmed by the project', note: `${n} line(s)` }; }
                if (act === 'change') { const key = str(b.row), words = text(b.agreed, 600), r = a.rows.find((x) => x.key === key); if (!r) throw new HttpError(404, 'Line not found.'); if (r.group === 'Items' || ['lead', 'warranty', 'payment', 'advance'].includes(key)) throw new HttpError(409, 'Quantities, prices and terms come from the offer. Reopen the recommendation and negotiate them.'); if (words.length < 3) throw new HttpError(400, 'Write what is agreed.'); return { patch: { agreement: { ...a, rows: a.rows.map((x) => (x === r ? { ...x, agreed: words, changed: true, buyer: true, supplier: false } : x)), buyer: null, supplier: null } as unknown as Obj }, event: 'scope line changed by the project', note: `${r.what}: ${words}` }; }
                if (act === 'sign') { const left = a.rows.filter((r) => !r.buyer).length; if (left) throw new HttpError(409, `${left} line(s) are not confirmed yet.`); if (b.confirm !== true) throw new HttpError(400, 'Confirm that you sign for the project.'); return { patch: { agreement: { ...a, buyer: { uid: ctx.uid, name: nameOfUser(ctx.me), at: nowIso() } } as unknown as Obj }, event: 'scope agreement signed by the project', note: `${a.rows.length} line(s)` }; }
                throw new HttpError(400, 'Unknown action.');
            }).then(async (x) => { if (act === 'sign' || act === 'change') await tell(ctx.orgId, k.data, [str(o(k.data.recommendation).vendorId)], `Scope agreement for ${str(k.data.number)}`, 'The scope agreement is ready for you. Check it line by line and sign it on your page.'); return x; });
        }),
    ],
    'POST /api/org/prj/rfp/onboard': [
        orgRoute('org.prj.rfp.onboard', 'PRJ.idea', async (ctx) => {
            const k = await caseFor(ctx, ctx.body.case), b = ctx.body, key = str(b.step), date = str(b.date), DATE = /^\d{4}-\d{2}-\d{2}$/; if (!['kickoff', 'insurance', 'induction'].includes(key)) throw new HttpError(400, 'MEMS closes this step by itself.'); if (!DATE.test(date) || date > nowIso().slice(0, 10)) throw new HttpError(400, 'Enter the day it happened.');
            const people = Number(b.people), e: Obj = { at: date, by: ctx.uid, byName: nameOfUser(ctx.me), enteredAt: nowIso() };
            if (key === 'kickoff') Object.assign(e, { notes: said(b, 'Write the contacts, the reporting and the dates you agreed', 20) }); else if (key === 'induction') { if (!Number.isInteger(people) || people < 1 || people > 5000) throw new HttpError(400, 'Enter how many people were inducted.'); Object.assign(e, { people, notes: text(b.note, 600) }); }
            else { const ref = text(b.ref, 80), issuer = text(b.issuer, 120), expiry = str(b.expiry), amount = Number(b.amount); if (ref.length < 3 || issuer.length < 3 || !DATE.test(expiry) || expiry <= nowIso().slice(0, 10) || !(amount > 0)) throw new HttpError(400, 'Enter the policy number, the insurer, the amount and an expiry in the future.'); Object.assign(e, { ref, issuer, expiry, amount }); }
            return onCase(ctx, k, 'onboard', (d) => { if (!agreed(d.agreement as unknown as Agreement)) throw new HttpError(409, 'The scope agreement is signed first.'); return { patch: { onboard: { ...o(d.onboard), [key]: e } }, event: `onboarding: ${key}`, note: str(e.notes) || str(e.ref) || date }; });
        }),
    ],

    // ----- The supplier -----
    'POST /api/supplier/quote/engage': [
        publicRoute(async (body, meta) => {
            const x = await session(body, meta), d = x.kase.data, b = briefOf(d), e = o(d.engage), yes = body.intent === 'yes', people = (Array.isArray(body.visitors) ? body.visitors : []).map((v) => text(v, 80).replace(/\s+/g, ' ')).filter((v) => v.length > 2).slice(0, 10); if (!b) throw new HttpError(404, 'There is nothing to answer.'); await rateLimit('supplier-quote-save', x.id, 40, 3600);
            if (closingPassed(d)) throw new HttpError(409, 'Offers have closed.');
            if (str(body.what) === 'intent') { if (!['yes', 'no'].includes(str(body.intent))) throw new HttpError(400, 'Choose yes or no.'); if (str(e.intentBy) && Date.parse(str(e.intentBy)) < Date.now() && !str(o(o(e.answers)[x.vendorId]).intent)) await log(x, meta, 'late_intent', 'Answered after the date'); }
            else if (!b.visit || !str(e.visitAt) || Date.parse(str(e.visitAt)) < Date.now()) throw new HttpError(409, 'The site visit cannot be booked now.'); else if (!people.length) throw new HttpError(400, 'Enter the names of the people who come.');
            return bySupplier(x, meta, (k) => { const en = o(k.engage), all = o(en.answers); return { engage: { ...en, answers: { ...all, [x.vendorId]: { ...o(all[x.vendorId]), ...(str(body.what) === 'intent' ? { intent: yes ? 'yes' : 'no', intentAt: nowIso() } : { visitors: people, visitAt: nowIso() }) } } } }; }, str(body.what) === 'intent' ? `intends to bid: ${yes ? 'yes' : 'no'}` : 'site visit booked', str(body.what) === 'intent' ? '' : people.join(', '));
        }),
    ],
    'POST /api/supplier/quote/negotiate': [
        publicRoute(async (body, meta) => {
            const x = await session(body, meta); await rateLimit('supplier-quote-save', x.id, 40, 3600); if (supplierTask(x.kase.data, x.vendorId) !== 'negotiate') throw new HttpError(409, 'This round has ended.'); if (body.confirm !== true) throw new HttpError(400, 'Confirm that you may offer this for your company.');
            const r: Reply = { lines: objs(body.lines).map((l) => ({ no: Number(l.no), unitPrice: Math.round(Number(l.unitPrice) * 1e4) / 1e4 })), leadTimeDays: Number(body.leadTimeDays), warrantyMonths: Number(body.warrantyMonths), advancePct: Number(body.advancePct), note: text(body.note, 1000) };
            return bySupplier(x, meta, (d) => {
                if (supplierTask(d, x.vendorId) !== 'negotiate') throw new HttpError(409, 'This round has ended.'); const q = objs(d.quotes).find((y) => str(y.vendorId) === x.vendorId)!, was = advanceNow(d, x.vendorId), gaps = replyGaps(q, r, was); if (gaps.length) throw new HttpError(400, `${gaps.join('. ')}.`);
                const lines = objs(q.lines).map((l) => { const n = r.lines.find((y) => y.no === Number(l.no)); return l.bid === false || !n ? l : { ...l, unitPrice: n.unitPrice }; }), next: Obj = { ...q, lines, leadTimeDays: r.leadTimeDays, warrantyMonths: r.warrantyMonths, updatedAt: nowIso(), negotiated: true }, old = quoteTotal(q), now = quoteTotal(next);
                // A tax or charge that is a percentage follows the lower price; a fixed amount stays.
                next.charges = objs(q.charges).map((c) => (str(c.basis) === 'percent' ? (rescaleCharges([c as unknown as Charge], now, 1)[0] as unknown as Obj) : c)); const n = o(d.nego);
                return { quotes: objs(d.quotes).map((y) => (y === q ? next : y)), rev: (Number(d.rev) || 0) + 1, nego: { ...n, status: 'answered', advancePct: r.advancePct, rounds: [...objs(n.rounds), { at: nowIso(), ask: n.ask, before: r2(old), after: r2(now), leadBefore: Number(q.leadTimeDays) || 0, lead: r.leadTimeDays, warrantyBefore: Number(q.warrantyMonths) || 0, warranty: r.warrantyMonths, advanceBefore: was, advance: r.advancePct, note: r.note }] } };
            }, 'negotiation answered', r.note);
        }),
    ],
    'POST /api/supplier/quote/agree': [
        publicRoute(async (body, meta) => {
            const x = await session(body, meta), act = str(body.action), keys = new Set((Array.isArray(body.rows) ? body.rows : []).map(str)), signer = text(body.signer, 80); await rateLimit('supplier-quote-save', x.id, 120, 3600); if (supplierTask(x.kase.data, x.vendorId) !== 'agree') throw new HttpError(409, 'There is nothing to sign now.');
            return bySupplier(x, meta, (d) => {
                const a = d.agreement as unknown as Agreement; if (supplierTask(d, x.vendorId) !== 'agree') throw new HttpError(409, 'There is nothing to sign now.');
                if (act === 'ok') return { agreement: { ...a, rows: a.rows.map((r) => (keys.has(r.key) ? { ...r, supplier: body.on !== false } : r)) } as unknown as Obj };
                if (act === 'object') { const r = a.rows.find((y) => y.key === str(body.row)), note = text(body.note, 600); if (!r || note.length < 5) throw new HttpError(400, 'Say what is not right.'); return { agreement: { ...a, rows: a.rows.map((y) => (y === r ? { ...y, supplier: false, buyer: false, note } : y)), buyer: null } as unknown as Obj }; }
                if (act !== 'sign') throw new HttpError(400, 'Unknown action.'); if (signer.length < 3 || body.confirm !== true) throw new HttpError(400, 'Enter your name and confirm that you may sign for your company.'); if (!a.buyer) throw new HttpError(409, 'The buyer signs first.'); const left = a.rows.filter((r) => !r.supplier).length; if (left) throw new HttpError(409, `${left} line(s) are not confirmed yet.`);
                return { agreement: { ...a, supplier: { name: signer, at: nowIso() } } as unknown as Obj };
            }, act === 'sign' ? 'scope agreement signed by the supplier' : act === 'object' ? 'scope line questioned by the supplier' : 'scope lines confirmed by the supplier', act === 'sign' ? signer : act === 'object' ? text(body.note, 300) : `${keys.size} line(s)`);
        }),
    ],
};
void PAST;
