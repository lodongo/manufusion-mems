import { onRecord } from './recordLock';
import { isTest, mailSubject, mailTo, needRealSupplier, solo, testMark } from './testRecords';
import { testSwitch } from './testPurchase';
import { COMPETITION, competitionFor, orderedValue, relatedSpend } from './competition';
import { buyersOf, conflictedIn, judgesOf } from './purchaseHands';
import { needClear, standing } from './supplierScreening';
import { envelopeOf, planRfp, techScoreOf } from './rfp';
import { startAgreement } from './sourcing';
import type { Brief } from '../src/shared/scopeRfp';
import { combinedScore } from '../src/shared/rfp';
import { conductScores } from './supplierConduct';
import { rebook, settle } from './purchaseBudget';
import { earliestClosing, noteClosing, tenderGaps } from './publicTenders';
import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { record } from './org';
import { nextOrgCounter } from './positions';
import { KIND_LABEL, LINE_KINDS, can, requireProcurement, requirementsPath, type LineKind } from './procurementSetup';
import { METHODS, describeApproval, getAuthority, resolveAuthority, type Authority } from './procurementPolicy';
import { covers, deskScope, inScope, lineKeyOf, ownersOf, type DeskScope } from './buyerGroups';
import { metaList, vendorsPath } from './vendors';
import { chargesTotal, readCharges } from '../src/shared/procurementCharges';
import { approvalRoute, holdsStep, lastPricesFor, myPositions, reqsPath, type Step } from './purchaseOrders';
import { entityOfLines, rulesForLines } from './procurementRules';
import { STANDARD, TENDER_STANDSTILL, type Limits } from '../src/shared/procurementStandard';

// ---------------------------------------------------------------------------
// Quotations (QTN + 9 digits): procurement works an acknowledged purchase requirement towards an award.
//
//   organizations/{org}/procurement_quotations/{QTN000000001}              the case: items, review, invited vendors, quotes, sign-offs
//   organizations/{org}/procurement_quotations/{id}/files/{fileId}         one quote document each (PDF, JPEG, PNG, 450 KB)
//   organizations/{org}/procurement_setup/evaluation                       the evaluation metrics (weights, class order), versioned
//
// 1. Review: procurement reviews the items and decides the mode of procurement (direct, single source, RFQ, RFP, RFT,
//    open tender), or records that it is still being researched or consulted on. The chart of authority suggests the
//    method, the quotes needed and the evaluators from the estimated value. Choosing less competition than the chart
//    asks for needs a written reason.
// 2. Invite vendors (approved vendors), record each quote by item, attach the vendor's document.
// 3. Evaluate: the technical team gives its preference, evaluators sign off, and the quotes are scored with the
//    configured metrics. A metric with no data for a quote is skipped or counted as zero, as configured (SRM: skipped).
// 4. Recommend the winning quote. The chart of authority then shows who must approve the spend.
//
// Buyer groups decide who sees and works a case. Everything is audited.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const ID = /^QTN\d{9}$/;
const MAX_INVITES = 15;
const MAX_FILES_PER_QUOTE = 5;
const MAX_FILE_CHARS = 620_000;
const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const OPEN = ['reviewing', 'researching', 'consulting', 'sourcing', 'recommended'];

const STATUS_LABEL: Record<string, string> = {
    reviewing: 'Under review',
    researching: 'Researching the best method',
    consulting: 'Consulting on the best method',
    sourcing: 'Sourcing: quotes being collected',
    recommended: 'Recommended',
    cancelled: 'Cancelled',
};
/** How competitive a method is. Choosing a lower number than the chart of authority asks for needs a reason. */

export const casesPath = (orgId: string) => `organizations/${orgId}/procurement_quotations`;
const evalPath = (orgId: string) => `organizations/${orgId}/procurement_setup/evaluation`;
/** Sealed quotations whose prices nobody may see yet. */
export const isSealed = (d: Obj) => o(d.review).sealed === true && !str(o(d.opening).openedAt);
export const closingPassed = (d: Obj, now = Date.now()) => { const t = Date.parse(str(o(d.review).closingAt)); return Number.isFinite(t) && now > t; };
/** The limits this purchase started under (the locked standard for older cases). */
/** The wait between the award notice and the contract: the law, and at least ten days for a published tender. */
export const standstillOf = (d: Obj) => Math.max(caseLimits(d).standstillDays, str(o(d.tender).noticeId) ? TENDER_STANDSTILL : 0);
export const caseLimits = (d: Obj): Limits => ({ ...STANDARD.private, ...(o(o(d.rules).limits) as unknown as Partial<Limits>) });
const conflicted = conflictedIn;
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const today = () => new Date().toISOString().slice(0, 10);
const nameOfUser = (u: Doc | null | undefined) => (u ? [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email) : '');
const cleanText = (v: unknown) => str(v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
const oneLine = (v: unknown, max: number) => cleanText(v).replace(/\s+/g, ' ').slice(0, max);
const num = (v: unknown): number | null => {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : NaN;
};
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const reasonOf = (b: Obj, min = 10) => {
    const r = cleanText(b.reason);
    if (r.length < min || r.length > 400) throw new HttpError(400, `Give a reason of ${min} to 400 characters.`);
    return r;
};

// ----- Evaluation metrics -----

interface Criterion {
    code: string;
    label: string;
    note: string;
    enabled: boolean;
    weight: number;
    /** What happens when a quote has no data for the metric: leave it out of that quote's score, or count it as zero. */
    whenMissing: 'skip' | 'zero';
}
export interface EvalConfig {
    criteria: Criterion[];
    classOrder: string[];
    version: number;
    updatedAt: string;
    updatedBy: string;
}
const DEFAULT_CRITERIA: Criterion[] = [
    { code: 'price', label: 'Price', note: 'Net total of the quote after discounts. The lowest price scores 100.', enabled: true, weight: 35, whenMissing: 'zero' },
    { code: 'technical', label: 'Technical team preference', note: 'The technical team marks a quote preferred (100), acceptable (60) or not acceptable (excluded).', enabled: true, weight: 20, whenMissing: 'skip' },
    { code: 'vendorClass', label: 'Vendor class', note: 'Higher in the class order scores higher: OEM first, then OCM, then the rest. Not used when every item is a service.', enabled: true, weight: 10, whenMissing: 'zero' },
    { code: 'warranty', label: 'Warranty', note: 'Months of warranty offered. The longest scores 100.', enabled: true, weight: 10, whenMissing: 'zero' },
    { code: 'leadTime', label: 'Lead time', note: 'Days to deliver. The shortest scores 100.', enabled: true, weight: 10, whenMissing: 'zero' },
    { code: 'discount', label: 'Discount rate', note: 'Overall discount offered. The highest scores 100.', enabled: true, weight: 5, whenMissing: 'zero' },
    { code: 'sustainability', label: 'Responsible sourcing', note: 'The reviewed score of a high-risk supplier on ethics, labour, safety and environment. A high-risk supplier without a valid review scores zero; others are not scored on this.', enabled: true, weight: 5, whenMissing: 'skip' },
    { code: 'srm', label: 'Last SRM score', note: 'The vendor\'s last supplier relationship score (0 to 100). A vendor with no score is not scored on this.', enabled: true, weight: 5, whenMissing: 'skip' },
];
/** OEM, OCM, authorised distributor, manufacturer, importer, stockist, general supplier, then the service classes. */
const DEFAULT_CLASS_ORDER = ['VCL-001', 'VCL-002', 'VCL-003', 'VCL-004', 'VCL-009', 'VCL-006', 'VCL-005', 'VCL-007', 'VCL-008'];

export async function evaluationConfig(orgId: string): Promise<EvalConfig> {
    const doc = await getDoc(evalPath(orgId));
    if (!doc) return { criteria: DEFAULT_CRITERIA, classOrder: DEFAULT_CLASS_ORDER, version: 0, updatedAt: '', updatedBy: '' };
    const saved = new Map(objs(doc.data.criteria).map((c): [string, Obj] => [str(c.code), c]));
    const criteria = DEFAULT_CRITERIA.map((d): Criterion => {
        const s = saved.get(d.code);
        return s ? { ...d, enabled: s.enabled !== false, weight: Number(s.weight) || 0, whenMissing: str(s.whenMissing) === 'zero' ? 'zero' : 'skip' } : d;
    });
    const order = Array.isArray(doc.data.classOrder) ? (doc.data.classOrder as unknown[]).map(str) : DEFAULT_CLASS_ORDER;
    return { criteria, classOrder: order, version: Number(doc.data.version) || 1, updatedAt: str(doc.data.updatedAt), updatedBy: str(doc.data.updatedBy) };
}

// ----- A quote -----

const BID_FIELDS_NOTE = 'Mandatory: reference, date, validity, currency, payment terms, lead time, and unit price and quantity for each item quoted. Optional: discount, warranty, incoterm, delivery terms, brand, origin, compliance, notes.';

/** A vendor scope covers a case line when kind and category match and the scope is the whole category or the same subcategory. */
function scopeCovers(scopes: Obj[], key: string): boolean {
    const [k, c, s] = key.split('|');
    return scopes.some((x) => str(x.kind) === k && str(x.categoryCode) === c && (str(x.subcategoryCode) === '' || str(x.subcategoryCode) === s));
}

/** Latest conversion of each currency to the organization currency, from the platform currency list. */
export async function latestRates(orgCurrency: string) {
    const doc = await getDoc('reference/currencies');
    const per = new Map<string, number>([['USD', 1]]);
    const list: Array<{ code: string; name: string }> = [];
    for (const c of objs(doc?.data.items)) {
        if (c.enabled === false || !/^[A-Z]{3}$/.test(str(c.code))) continue;
        list.push({ code: str(c.code), name: str(c.name) });
        const u = Number(c.unitsPerUsd);
        if (u > 0) per.set(str(c.code), u);
    }
    const rate = (code: string): number | null => {
        if (!code) return null;
        if (code === orgCurrency) return 1;
        const q = per.get(code);
        const b = per.get(orgCurrency);
        return q && b ? Math.round((b / q) * 1e6) / 1e6 : null;
    };
    return { list, rate, asOf: str(doc?.data.ratesUpdatedAt) || str(doc?.data.loadedAt) };
}
type Rates = Awaited<ReturnType<typeof latestRates>>;

function totalsWithLatest(q: Obj, orgCurrency: string, fxl: Rates) {
    const t = totalsOf(q, orgCurrency);
    const latestRate = fxl.rate(str(q.currency));
    return { ...t, latestRate, latestBase: latestRate ? money2(t.total * latestRate) : (null as number | null) };
}

function money2(n: number) {
    return round(n, 2);
}

/** Totals of a quote in its own currency and in the organization currency. */
/**
 * Totals of a quote in its own currency and in the organization currency. `total` (and `base`, which the chart of
 * authority uses) is the discounted goods plus taxes and charges; `gross` is the goods before any discount.
 */
function totalsOf(q: Obj, orgCurrency: string) {
    const lines = objs(q.lines).filter((l) => l.bid !== false);
    const gross = money2(lines.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0));
    const sub = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) * (1 - (Number(l.discountPct) || 0) / 100), 0);
    const goods = money2(sub * (1 - (Number(q.discountPct) || 0) / 100));
    const overheads = chargesTotal(objs(q.charges));
    const total = money2(goods + overheads);
    const fx = str(q.currency) === orgCurrency ? 1 : Number(q.fxRate) || 0;
    return { total, base: fx > 0 ? money2(total * fx) : null as number | null, gross, goods, discount: money2(gross - goods), overheads, grossBase: fx > 0 ? money2((gross + overheads) * fx) : null as number | null };
}

/** What a quote still lacks. A quote with gaps is kept but is not ranked. */
export interface EntryRule { document: boolean; secondCheck: boolean }
const STRICT: EntryRule = { document: true, secondCheck: true };
/** What the chart of authority asks for at the value of this quotation. A public entity always has the second person. */
export function entryRule(authority: Authority, c: Obj, q: Obj, orgCurrency: string): EntryRule {
    const base = totalsOf(q, orgCurrency).base;
    if (base === null) return { ...STRICT, document: false };
    const at = resolveAuthority(authority, Math.max(base, estimateOf(c) ?? 0)).sourcing;
    return { document: at.document, secondCheck: at.secondCheck || objs(o(c.rules).entities).some((e) => str(e.profile) === 'public') };
}
export function gapsOf(q: Obj, _caseLines: Obj[], orgCurrency: string, rule: EntryRule): string[] {
    const out: string[] = [];
    if (!str(q.ref)) out.push('Quote reference');
    if (!str(q.date)) out.push('Quote date');
    if (!str(q.validUntil)) out.push('Valid until');
    if (!/^[A-Z]{3}$/.test(str(q.currency))) out.push('Currency');
    else if (str(q.currency) !== orgCurrency && !(Number(q.fxRate) > 0)) out.push(`Exchange rate to ${orgCurrency}`);
    if (!str(q.paymentTermsCode)) out.push('Terms of payment');
    if (!(Number(q.leadTimeDays) >= 0) || q.leadTimeDays === null || q.leadTimeDays === undefined || q.leadTimeDays === '') out.push('Lead time');
    const bids = objs(q.lines).filter((l) => l.bid !== false);
    if (!bids.length) out.push('Price for at least one item');
    for (const l of bids) if (!(Number(l.unitPrice) > 0) || !(Number(l.quantity) > 0)) out.push(`Price and quantity for item ${Number(l.no)}`);
    if (rule.document && !objs(q.attachments).length) out.push('The vendor\'s quotation document');
    // Entered by the buyer from the supplier's document: a second person checks every figure before it is ranked.
    if (rule.secondCheck && str(q.source) === 'buyer' && !str(o(q.verified).at)) out.push('Verification of the entered figures by a second person');
    return out;
}

// ----- Analysis -----

interface Ranked {
    quoteId: string;
    vendorId: string;
    vendorName: string;
    total: number;
    base: number | null;
    scores: Record<string, number | null>;
    used: string[];
    skipped: string[];
    score: number;
    rank: number | null;
    eligible: boolean;
    flags: string[];
}

type Assured = Map<string, { blocked: string; score: number | null }>;
/** What screening and the code of conduct say about the suppliers that quoted. */
async function assure(orgId: string, quotes: Obj[], vendors: Map<string, Doc>, test = false): Promise<Assured> {
    const list = Array.from(new Set(quotes.map((q) => str(q.vendorId)))).map((id) => vendors.get(id)).filter((v): v is Doc => !!v), conduct = await conductScores(orgId, list), out: Assured = new Map();
    for (const v of list) {
        const s = await standing(orgId, v), c = conduct.get(v.id)!;
        out.set(v.id, { blocked: s.state !== 'clear' ? (s.state === 'blocked' ? 'Supplier is on a sanctions or exclusion list' : s.state === 'review' ? 'Supplier screening waits for a decision' : 'Supplier is not screened yet') : c.signed || test ? '' : 'Code of conduct is not signed', score: c.score });
    }
    return out;
}
/** A new supplier may make an offer for a scope proposal with its basic details. Its papers, bank account, screening and approval come before any order. */
export const prospectFor = (d: Obj, v: Doc | null | undefined) => isObj(o(d.rfp).brief) && !!v && ['draft', 'pending', 'pending_approval', 'returned'].includes(str(v.data.status)) && !!str(o(v.data.onboarding).email);
/** Scores the quotes with the configured metrics. Only complete, valid, fully covering quotes are ranked. */
function analyse(c: Obj, quotes: Obj[], vendors: Map<string, Doc>, cfg: EvalConfig, classCount: number, orgCurrency: string, assured: Assured, authority: Authority): Ranked[] {
    const caseLines = objs(c.lines);
    const goods = caseLines.some((l) => str(l.type) !== 'service');
    const t = today();
    const rows = quotes.map((q) => {
        const v = vendors.get(str(q.vendorId));
        const flags: string[] = [];
        const gaps = gapsOf(q, caseLines, orgCurrency, entryRule(authority, c, q, orgCurrency));
        if (gaps.length) flags.push(`Incomplete: ${gaps.join(', ')}`);
        const bidNos = new Set(objs(q.lines).filter((l) => l.bid !== false && Number(l.unitPrice) > 0).map((l) => Number(l.no)));
        const missingItems = caseLines.filter((l) => !bidNos.has(Number(l.no)));
        if (missingItems.length) flags.push(`Covers ${caseLines.length - missingItems.length} of ${caseLines.length} items`);
        if (str(q.validUntil) && str(q.validUntil) < t) flags.push(`Validity ended ${str(q.validUntil)}`);
        if (str(o(q.tech).preference) === 'not_acceptable') flags.push('Technical team does not accept this quote');
        if (!v || (str(v.data.status) !== 'approved' && !prospectFor(c, v))) flags.push('Vendor is not an approved vendor');
        const a = assured.get(str(q.vendorId)), joining = prospectFor(c, v);
        if (a?.blocked && !joining) flags.push(a.blocked);
        const tot = totalsOf(q, orgCurrency);
        return { q, v, tot, flags, eligible: flags.length === 0 && tot.base !== null };
    });
    const elig = rows.filter((r) => r.eligible);

    const warrantyOf = (q: Obj): number | null => {
        const w = num(q.warrantyMonths);
        if (w !== null && !Number.isNaN(w)) return w;
        const ls = objs(q.lines).map((l) => num(l.warrantyMonths)).filter((x): x is number => x !== null && !Number.isNaN(x));
        return ls.length ? Math.min(...ls) : null;
    };
    const leadOf = (q: Obj): number | null => {
        const base = num(q.leadTimeDays);
        const ls = objs(q.lines).map((l) => num(l.leadTimeDays)).filter((x): x is number => x !== null && !Number.isNaN(x));
        const all = [...(base !== null && !Number.isNaN(base) ? [base] : []), ...ls];
        return all.length ? Math.max(...all) : null;
    };
    const minPrice = Math.min(...elig.map((r) => r.tot.base as number));
    const maxWarranty = Math.max(0, ...elig.map((r) => warrantyOf(r.q) ?? 0));
    const leads = elig.map((r) => leadOf(r.q)).filter((x): x is number => x !== null && x > 0);
    const minLead = leads.length ? Math.min(...leads) : 0;
    const maxDiscount = Math.max(0, ...elig.map((r) => Number(r.q.discountPct) || 0));
    const enabled = cfg.criteria.filter((x) => x.enabled && x.weight > 0);

    const scored = rows.map((r): Ranked => {
        const q = r.q;
        const raw: Record<string, number | null> = {};
        if (r.eligible) {
            raw.price = (r.tot.base as number) > 0 ? round((minPrice / (r.tot.base as number)) * 100, 1) : 0;
            const pref = str(o(q.tech).preference);
            raw.technical = pref === 'preferred' ? 100 : pref === 'acceptable' ? 60 : null;
            const idx = cfg.classOrder.indexOf(str(r.v?.data.classCode));
            raw.vendorClass = !goods ? null : idx < 0 ? 0 : round(((cfg.classOrder.length - idx) / Math.max(1, cfg.classOrder.length)) * 100, 1);
            const w = warrantyOf(q);
            raw.warranty = w === null ? null : maxWarranty > 0 ? round((w / maxWarranty) * 100, 1) : null;
            const l = leadOf(q);
            raw.leadTime = l === null ? null : l <= 0 ? 100 : minLead > 0 ? round((minLead / l) * 100, 1) : 100;
            const dsc = num(q.discountPct);
            raw.discount = dsc === null || Number.isNaN(dsc) ? null : maxDiscount > 0 ? round((dsc / maxDiscount) * 100, 1) : 0;
            const srm = num(r.v?.data.srmScore);
            raw.sustainability = assured.get(str(q.vendorId))?.score ?? null;
            raw.srm = srm === null || Number.isNaN(srm) ? null : Math.max(0, Math.min(100, srm));
        }
        // Two envelopes: the technical score fixed before the prices opened, and the price. Nothing else is added afterwards.
        const two = !!str(o(c.rfp).techDoneAt), tech = two ? techScoreOf(c, str(q.vendorId)) : null;
        if (two) raw.technical = tech;
        const used: string[] = [];
        const skipped: string[] = [];
        let sum = 0;
        let weights = 0;
        for (const k of enabled) {
            // The class metric is switched off for the whole case when every item is a service.
            if (k.code === 'vendorClass' && !goods) {
                skipped.push(k.code);
                continue;
            }
            const val = raw[k.code];
            if (val === null || val === undefined) {
                if (k.whenMissing === 'skip' || !r.eligible) {
                    skipped.push(k.code);
                    continue;
                }
                used.push(k.code);
                weights += k.weight;
                continue;
            }
            used.push(k.code);
            weights += k.weight;
            sum += val * k.weight;
        }
        return {
            quoteId: str(q.id),
            vendorId: str(q.vendorId),
            vendorName: str(q.vendorName),
            total: r.tot.total,
            base: r.tot.base,
            scores: raw,
            used: two ? ['price', 'technical'] : used,
            skipped: two ? [] : skipped,
            score: !r.eligible ? 0 : two ? combinedScore(tech ?? 0, raw.price ?? 0, Number(o(c.rfp).techWeight) || 0) : weights > 0 ? round(sum / weights, 1) : 0,
            rank: null,
            eligible: r.eligible,
            flags: r.flags,
        };
    });
    const order = scored.filter((s) => s.eligible).sort((a, b) => b.score - a.score || (a.base ?? 0) - (b.base ?? 0));
    order.forEach((s, i) => {
        s.rank = i + 1;
    });
    void classCount;
    return scored.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || a.vendorName.localeCompare(b.vendorName));
}

// ----- Access -----

const canView = (ctx: OrgContext) => can(ctx, 'PRC.quotes.view') || can(ctx, 'PRC.quotes.manage') || can(ctx, 'PRC.quotes.evaluate') || can(ctx, 'PRC.quotes.waiver') || can(ctx, 'PRC.quotes.open') || can(ctx, 'PRC.quotes.verify');
function requireView(ctx: OrgContext) {
    requireProcurement(ctx);
    if (!canView(ctx)) throw new HttpError(403, 'You do not have permission to view quotations.');
}
function requireManage(ctx: OrgContext) {
    requireProcurement(ctx);
    if (!can(ctx, 'PRC.quotes.manage')) throw new HttpError(403, 'You do not have permission to manage quotations.');
}
const visibleTo = (scope: DeskScope, d: Obj) => covers(scope, objs(d.lines));
/** Buyers see their groups' cases. Evaluators (the technical team) see every case they may be asked to evaluate. */
async function scopeOf(ctx: OrgContext): Promise<DeskScope> {
    const s = await deskScope(ctx);
    return !s.all && (can(ctx, 'PRC.quotes.evaluate') || can(ctx, 'PRC.quotes.waiver') || can(ctx, 'PRC.quotes.open') || can(ctx, 'PRC.quotes.verify')) ? { ...s, all: true } : s;
}

async function lock<T>(ctx: OrgContext, id: string, fn: () => Promise<T>): Promise<T> {
    return onRecord(`organizations/${ctx.orgId}/procurement_quotation_locks/${id}`, ctx.uid, 'This quotation', fn);
}

async function load(ctx: OrgContext, body: Obj, forWrite = false): Promise<{ id: string; doc: Doc; scope: DeskScope }> {
    requireView(ctx);
    if (forWrite) requireManage(ctx);
    const id = str(body.id);
    if (!ID.test(id)) throw new HttpError(404, 'Quotation not found.');
    const [doc, scope] = await Promise.all([getDoc(`${casesPath(ctx.orgId)}/${id}`), scopeOf(ctx)]);
    if (!doc || !visibleTo(scope, doc.data)) throw new HttpError(404, 'Quotation not found.');
    return { id, doc, scope };
}

/** For modules that read a purchase under the same visibility rules. */
export const loadCase = (ctx: OrgContext, body: Obj) => load(ctx, body);

interface Change {
    patch: Obj;
    label: string;
    event?: string;
    note?: string;
    result?: Obj;
}

/** One change to a case under a lock, re-read, checked and added to the history and the audit trail. */
export async function change(ctx: OrgContext, body: Obj, action: string, write: boolean, run: (d: Obj, id: string) => Promise<Change>) {
    const { id } = await load(ctx, body, write);
    return lock(ctx, id, async () => {
        const path = `${casesPath(ctx.orgId)}/${id}`;
        const fresh = await getDoc(path);
        if (!fresh) throw new HttpError(404, 'Quotation not found.');
        const d = fresh.data;
        if (conflicted(d, ctx.uid) && !(solo(ctx, d) && bypass(ctx, 'prc.quotes.conflict'))) throw new HttpError(403, 'You declared a conflict of interest on this purchase, so you no longer take part in it.');
        const c = await run(d, id);
        const at = nowIso();
        const next: Obj = { ...d, ...c.patch, ...testMark(ctx, false, d), updatedAt: at, version: (Number(d.version) || 1) + 1 };
        if (c.event) next.history = [...objs(d.history), { at, by: ctx.uid, byName: nameOfUser(ctx.me), action: c.event, note: c.note ?? '', from: str(d.status), to: str(next.status) }];
        await writeDoc(path, next);
        await record(ctx, `org.procurement.quote.${action}`, id, `${c.label}${c.note ? `. ${c.note}` : ''}`.slice(0, 400));
        return { ok: true, id, status: str(next.status), ...(c.result ?? {}) };
    });
}

const history = (d: Obj) => objs(d.history);

// ----- Fewer quotes than the chart of authority asks for -----
// Recommending with fewer quotes needs a written reason and then an approved waiver before the quotation can become a
// requisition (and so a purchase order). The waiver is routed through the chart of authority on the recommended value
// (the requester's reporting line and the job-role levels); approvers hold PRC.quotes.waiver, are never the person who
// recommended, and each level is approved by a different person.
interface Waiver {
    status: 'pending' | 'approved';
    reason: string;
    received: number;
    required: number;
    /** Everything the approver accepts: fewer quotes, less open method, prices not sealed. */
    gaps: string[];
    /** Bought on demand for the same cost center and category shortly before, counted with this purchase. */
    related: number;
    value: number;
    steps: Step[];
    authorityVersion: unknown;
    requestedBy: string;
    requestedByName: string;
    requestedAt: string;
    approvedAt?: string;
}

async function buildWaiver(ctx: OrgContext, d: Obj, value: number, reason: string, need: { minQuotes: number; gaps: string[]; related: number }): Promise<Waiver> {
    const authority = await getAuthority(ctx.orgId, await entityOfLines(ctx.orgId, objs(d.lines)));
    const route = await approvalRoute(ctx.orgId, ctx.me, value + need.related, authority, ctx.testMode === true);
    if (route.problems.length && !bypass(ctx, 'prc.quotes.waiver_route')) throw new HttpError(409, `The exception cannot be routed through the chart of authority: ${route.problems.join(' ')}`);
    return { status: 'pending', reason, received: objs(d.quotes).length, required: need.minQuotes, gaps: need.gaps, related: need.related, value: round(value + need.related), steps: route.steps, authorityVersion: route.authorityVersion ?? authority.version, requestedBy: ctx.uid, requestedByName: nameOfUser(ctx.me), requestedAt: nowIso() };
}

/** The current step of a waiver this person may approve, or why not. */
function waiverTurn(ctx: OrgContext, w: Obj, d: Obj): { ok: boolean; why: string; step: Obj | null } {
    if (str(w.status) !== 'pending') return { ok: false, why: 'Nothing waiting for approval.', step: null };
    if (!can(ctx, 'PRC.quotes.waiver')) return { ok: false, why: 'Approving fewer quotes needs the waiver approval permission.', step: null };
    if (str(w.requestedBy) === ctx.uid && ctx.testMode !== true) return { ok: false, why: 'You recommended this quotation, so someone else must approve the waiver.', step: null };
    if ([...buyersOf(d), ...judgesOf(d)].includes(ctx.uid) && ctx.testMode !== true) return { ok: false, why: 'You took part in this quotation, so someone else must approve the exception.', step: null };
    const steps = objs(w.steps);
    const step = steps.find((x) => str(x.status) === 'pending') ?? null;
    if (!step) return { ok: true, why: '', step: null };
    if (steps.some((x) => str(x.status) === 'approved' && str(x.by) === ctx.uid) && ctx.testMode !== true) return { ok: false, why: 'You approved an earlier level, so a different person must approve this one.', step };
    if (!holdsStep(ctx, step as unknown as Step, Number(w.value) || 0) && ctx.testMode !== true) return { ok: false, why: `Level ${str(step.level)} (${str(step.title)}) is approved by ${str(step.positionTitle)}.`, step };
    return { ok: true, why: '', step };
}
/** The estimate that counts: what the buyer entered or the item budgets, whichever is higher. */
const estimateOf = (d: Obj, typed: number | null = num(o(d.review).estimateTotal)): number | null => {
    const sum = objs(d.lines).reduce((s, l) => s + (Number(l.budget) || 0), 0), best = Math.max(typed !== null && typed > 0 ? typed : 0, sum);
    return best > 0 ? round(best) : null;
};

/** Too few offers came in for a scope proposal and none is opened yet: suppliers may get more time. */
const moreTime = async (orgId: string, d: Obj) => { const b = o(d.rfp).brief as unknown as Brief | undefined; return !!b && !str(o(d.rfp).techOpenedAt) && (await listDocs(`${casesPath(orgId)}/${str(d.number)}/technical`)).length < b.minOffers; };
/** Sign-offs that still count: made on the current quotes, with no conflict of interest declared. */
const validSigns = (d: Obj) => objs(d.signs).filter((s) => Number(s.rev) === (Number(d.rev) || 0) && str(s.conflict) === 'none');

/** Offers are judged by people who do not run the purchase and have no conflict of interest. */
function needJudge(ctx: OrgContext, d: Obj) {
    if (buyersOf(d).includes(ctx.uid) && !bypass(ctx, 'prc.quotes.evaluator_independence')) throw new HttpError(403, 'You run this purchase, so other people evaluate the quotes.');
}
/** A quotation behind a requisition or an order stays as it was decided. */
async function needNoRequisition(orgId: string, id: string) {
    const live = (await listDocs(reqsPath(orgId))).find((r) => str(r.data.quotationId) === id && str(r.data.status) !== 'cancelled');
    if (live) throw new HttpError(409, `${live.id} is based on this quotation. Cancel that requisition first.`);
}

function row(d: Obj, id: string) {
    const lines = objs(d.lines);
    const quotes = objs(d.quotes);
    return {
        id,
        number: str(d.number) || id,
        requirementId: str(d.requirementId),
        requirementTitle: str(d.requirementTitle),
        requester: str(d.requesterName),
        status: str(d.status),
        statusLabel: STATUS_LABEL[str(d.status)] ?? str(d.status),
        mode: str(o(d.review).mode),
        modeLabel: METHODS.find((m) => m.code === str(o(d.review).mode))?.label ?? (str(o(d.review).mode) === 'research' ? 'Research' : str(o(d.review).mode) === 'consult' ? 'Consult' : ''),
        groups: str(d.groupNames),
        items: lines.length,
        test: isTest(d),
        invited: objs(d.invites).length,
        received: quotes.length,
        estimate: estimateOf(d),
        recommended: str(o(d.recommendation).vendorName),
        createdByName: str(d.createdByName),
        createdAt: str(d.createdAt),
        updatedAt: str(d.updatedAt),
    };
}

/** The brief of a scope proposal, as its approvals left it, with the shares the two envelopes need. */
const briefStart = (r: Obj): Obj => { if (!isObj(r.brief)) return {}; const b = r.brief as unknown as Brief; return { brief: r.brief, asks: r.asks, rfpId: str(r.rfpId), techWeight: b.weights.technical + b.weights.supplier, passMark: b.passMark, questionDays: Math.max(1, Math.min(3, Math.floor(b.days / 5))) }; };
/** Snapshot of the items taken from the requirement, so the case still reads the same if the requirement is later changed. */
function snapshotLine(l: Obj): Obj {
    return {
        no: Number(l.no),
        type: str(l.type),
        source: str(l.source),
        categoryCode: str(l.categoryCode),
        categoryName: str(l.categoryName),
        subcategoryCode: str(l.subcategoryCode),
        subcategoryName: str(l.subcategoryName),
        itemCode: str(o(l.master).code),
        itemName: str(l.itemName),
        requirement: str(l.requirement),
        technical: str(l.technical),
        attributeView: objs(l.attributeView).map((a) => ({ name: str(a.name), value: str(a.value), unit: str(a.unit) })),
        quantity: Number(l.quantity) || 0,
        unit: str(l.unit),
        uomCode: str(l.uomCode),
        dateRequired: str(l.dateRequired),
        urgency: str(l.urgency),
        critical: l.critical === true,
        investment: o(l.investment),
        ...(str(l.askKey) ? { askKey: str(l.askKey) } : {}),
        budget: typeof l.budget === 'number' ? l.budget : null,
        costCenterCode: str(l.costCenterCode),
        costCenterName: str(l.costCenterName),
        glCode: str(l.glCode),
        warehouseName: str(l.warehouseName),
        // The registered material, so the order and the receipt are for exactly this one.
        materialId: str(l.materialId),
        materialNumber: str(l.materialNumber),
        warehouseId: str(l.warehouseId),
        warehouseCode: str(l.warehouseCode),
    };
}

// ----- Reading a quote from a request -----

export async function readQuote(ctx: Pick<OrgContext, 'org'>, body: Obj, d: Obj, vendor: Doc, existing?: Obj): Promise<Obj> {
    const [terms, incoterms] = await Promise.all([metaList('vendorPaymentTerms'), metaList('vendorIncoterms')]);
    const orgCurrency = str(ctx.org.data.currencyCode);
    const t = today();
    const date = str(body.date);
    const valid = str(body.validUntil);
    const dateOk = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
    if (date && !dateOk(date)) throw new HttpError(400, 'Enter a valid quote date.');
    if (date && date > t) throw new HttpError(400, 'The quote date cannot be in the future.');
    if (valid && !dateOk(valid)) throw new HttpError(400, 'Enter a valid date for "valid until".');
    if (date && valid && valid < date) throw new HttpError(400, '"Valid until" cannot be before the quote date.');
    const currency = str(body.currency).trim().toUpperCase();
    if (currency && !/^[A-Z]{3}$/.test(currency)) throw new HttpError(400, 'Choose the currency from the list.');
    const known = (await latestRates(orgCurrency)).list;
    if (currency && known.length && !known.some((c) => c.code === currency)) throw new HttpError(400, 'Choose the currency from the list.');
    const fx = num(body.fxRate);
    if (fx !== null && (Number.isNaN(fx) || fx <= 0 || fx > 1e7)) throw new HttpError(400, 'Enter an exchange rate above zero.');
    const payment = str(body.paymentTermsCode);
    if (payment && !terms.some((x) => x.code === payment)) throw new HttpError(400, 'Choose terms of payment from the list.');
    const inco = str(body.incotermCode);
    if (inco && !incoterms.some((x) => x.code === inco)) throw new HttpError(400, 'Choose an incoterm from the list.');
    const days = (v: unknown, what: string, max: number): number | null => {
        const n = num(v);
        if (n === null) return null;
        if (Number.isNaN(n) || n < 0 || n > max || !Number.isInteger(n)) throw new HttpError(400, `${what} must be a whole number from 0 to ${max}.`);
        return n;
    };
    const pct = (v: unknown, what: string): number | null => {
        const n = num(v);
        if (n === null) return null;
        if (Number.isNaN(n) || n < 0 || n > 100) throw new HttpError(400, `${what} must be between 0 and 100.`);
        return round(n, 2);
    };
    const caseNos = new Set(objs(d.lines).map((l) => Number(l.no)));
    const given = objs(body.lines);
    const lines = objs(d.lines).map((cl) => {
        const g = given.find((x) => Number(x.no) === Number(cl.no));
        if (!g || g.bid === false) return { no: Number(cl.no), bid: false };
        const price = num(g.unitPrice);
        const qty = num(g.quantity);
        if (price !== null && (Number.isNaN(price) || price < 0 || price > 1e12)) throw new HttpError(400, `Item ${Number(cl.no)}: enter a unit price of zero or more.`);
        if (qty !== null && (Number.isNaN(qty) || qty < 0 || qty > 1e9)) throw new HttpError(400, `Item ${Number(cl.no)}: enter a quantity of zero or more.`);
        const compliance = str(g.compliance);
        if (compliance && !['full', 'partial', 'none'].includes(compliance)) throw new HttpError(400, `Item ${Number(cl.no)}: choose how the offer complies with the specification.`);
        return {
            no: Number(cl.no),
            bid: true,
            unitPrice: price === null ? 0 : round(price, 4),
            quantity: qty === null ? Number(cl.quantity) || 0 : round(qty, 3),
            discountPct: pct(g.discountPct, `Item ${Number(cl.no)} discount`),
            leadTimeDays: days(g.leadTimeDays, `Item ${Number(cl.no)} lead time`, 3650),
            warrantyMonths: days(g.warrantyMonths, `Item ${Number(cl.no)} warranty`, 600),
            brand: oneLine(g.brand, 80),
            origin: oneLine(g.origin, 60),
            compliance,
            note: oneLine(g.note, 200),
        };
    });
    for (const g of given) if (!caseNos.has(Number(g.no))) throw new HttpError(400, 'A quoted item is not part of this quotation.');
    void orgCurrency;
    const cls = (await metaList('vendorClasses')).find((x) => x.code === str(vendor.data.classCode));
    // Taxes, freight, clearing and other overheads: a fixed amount or a percentage of the goods after discounts.
    const vatIncluded = typeof body.vatIncluded === 'boolean' ? body.vatIncluded : null;
    const goodsNet = lines.filter((l) => l.bid !== false).reduce((sum, l) => sum + (Number((l as Obj).quantity) || 0) * (Number((l as Obj).unitPrice) || 0) * (1 - (Number((l as Obj).discountPct) || 0) / 100), 0) * (1 - (Number(pct(body.discountPct, 'Discount')) || 0) / 100);
    let charges;
    try {
        charges = readCharges(body.charges, goodsNet, vatIncluded);
    } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : 'Check the taxes and charges.');
    }
    return {
        ...(existing ?? {}),
        vendorId: vendor.id,
        vendorName: str(vendor.data.legalName),
        classCode: str(vendor.data.classCode),
        classLabel: cls?.label ?? str(vendor.data.classLabel),
        ref: oneLine(body.ref, 40),
        date,
        validUntil: valid,
        currency,
        fxRate: fx,
        paymentTermsCode: payment,
        paymentTermsLabel: terms.find((x) => x.code === payment)?.label ?? '',
        incotermCode: inco,
        incotermLabel: incoterms.find((x) => x.code === inco)?.label ?? '',
        leadTimeDays: days(body.leadTimeDays, 'Lead time', 3650),
        warrantyMonths: days(body.warrantyMonths, 'Warranty', 600),
        discountPct: pct(body.discountPct, 'Discount'),
        deliveryTerms: oneLine(body.deliveryTerms, 200),
        vatIncluded,
        notes: cleanText(body.notes).slice(0, 600),
        charges,
        lines,
    };
}

async function vendorMap(orgId: string): Promise<Map<string, Doc>> {
    return new Map((await listDocs(vendorsPath(orgId))).map((v): [string, Doc] => [v.id, v]));
}

/** The two-envelope process as this person may see it: nobody sees another evaluator's marks before the evaluation ends. */
function rfpView(ctx: OrgContext, d: Obj) {
    const r = o(d.rfp);
    if (!objs(r.criteria).length) return null;
    const done = !!str(r.techDoneAt), mine = objs(r.scores).find((x) => str(x.uid) === ctx.uid) ?? null, stage = envelopeOf(d);
    return {
        why: Array.isArray(r.why) ? r.why.map(str) : [], criteria: objs(r.criteria), techWeight: Number(r.techWeight) || 0, passMark: Number(r.passMark) || 0, questionDays: Number(r.questionDays) || 0, stage, byMems: isObj(r.brief), days: Number(o(r.brief).days) || 0, openedAt: str(r.techOpenedAt), doneAt: str(r.techDoneAt),
        offers: objs(r.offers), results: done ? objs(r.results) : [], scoredBy: objs(r.scores).map((x) => ({ name: str(x.name), at: str(x.at) })), mine: mine ? { marks: o(mine.marks), notes: o(mine.notes) } : null, scores: done ? objs(r.scores).map((x) => ({ name: str(x.name), marks: o(x.marks), notes: o(x.notes) })) : [],
        needed: Math.max(2, Number(o(d.review).minEvaluators) || 0), unopened: objs(r.unopened),
        can: { score: !isObj(r.brief) && str(d.status) === 'sourcing' && stage === 'scoring' && can(ctx, 'PRC.quotes.evaluate') && !conflicted(d, ctx.uid) && (ctx.testMode === true || ![str(d.createdBy), str(o(d.review).reviewedBy)].includes(ctx.uid)), finish: str(d.status) === 'sourcing' && stage === 'scoring' && can(ctx, 'PRC.quotes.manage'), clarify: str(d.status) === 'sourcing' && stage === 'scoring' && (can(ctx, 'PRC.quotes.manage') || can(ctx, 'PRC.quotes.evaluate')) },
    };
}

export const quotationRoutes = {
    // What the screens need: permissions, methods, lists for terms, and the evaluation metrics.
    'POST /api/org/procurement/quotes/options': [
        orgRoute('org.procurement.quotes.options', null, async (ctx) => {
            requireView(ctx);
            const fx = await latestRates(str(ctx.org.data.currencyCode));
            const [terms, incoterms, cfg, scope] = await Promise.all([metaList('vendorPaymentTerms'), metaList('vendorIncoterms'), evaluationConfig(ctx.orgId), scopeOf(ctx)]);
            return {
                methods: METHODS,
                currency: str(ctx.org.data.currencyCode),
                currencies: fx.list,
                rates: Object.fromEntries(fx.list.map((c) => [c.code, fx.rate(c.code)]).filter((e) => e[1] !== null)),
                ratesAsOf: fx.asOf,
                terms: terms.map((x) => ({ code: x.code, label: x.label })),
                incoterms: incoterms.map((x) => ({ code: x.code, label: x.label })),
                evaluation: cfg,
                fieldsNote: BID_FIELDS_NOTE,
                scope: { enabled: scope.enabled, all: scope.all },
                can: { manage: can(ctx, 'PRC.quotes.manage'), evaluate: can(ctx, 'PRC.quotes.evaluate'), srm: can(ctx, 'PRC.vendors.manage'), metrics: can(ctx, 'PRC.authority.manage') },
            };
        }),
    ],

    // Cases in the person's buyer groups, and acknowledged requirements that still have items to source.
    'POST /api/org/procurement/quotes/list': [
        orgRoute('org.procurement.quotes.list', null, async (ctx) => {
            requireView(ctx);
            const scope = await scopeOf(ctx);
            const [cases, reqs] = await Promise.all([listDocs(casesPath(ctx.orgId)), listDocs(requirementsPath(ctx.orgId))]);
            const mine = cases.filter((c) => visibleTo(scope, c.data));
            const taken = new Set<string>();
            for (const c of cases) if (str(c.data.status) !== 'cancelled') for (const l of objs(c.data.lines)) taken.add(`${str(c.data.requirementId)}|${Number(l.no)}`);
            const ready = reqs
                .filter((r) => str(r.data.status) === 'acknowledged')
                .map((r) => {
                    const free = inScope(scope, objs(r.data.lines)).filter((l) => !taken.has(`${r.id}|${Number(l.no)}`));
                    return { r, free };
                })
                .filter((x) => x.free.length > 0)
                .map(({ r, free }) => ({
                    id: r.id,
                    title: str(r.data.title),
                    requester: str(r.data.requesterName),
                    acknowledgedAt: str(r.data.acknowledgedAt),
                    items: free.map((l) => ({ no: Number(l.no), type: str(l.type), requirement: str(l.requirement), quantity: Number(l.quantity) || 0, unit: str(l.unit), subcategoryName: str(l.subcategoryName), budget: typeof l.budget === 'number' ? l.budget : null, dateRequired: str(l.dateRequired), urgency: str(l.urgency) })),
                }));
            const view = str(ctx.body.view) || 'cases';
            return {
                rows: mine.sort((a, b) => b.id.localeCompare(a.id)).slice(0, 1000).map((c) => row(c.data, c.id)).filter((r) => (view === 'open' ? OPEN.includes(r.status) : true)),
                ready: can(ctx, 'PRC.quotes.manage') ? ready : [],
                counts: { cases: mine.length, open: mine.filter((c) => OPEN.includes(str(c.data.status))).length, ready: can(ctx, 'PRC.quotes.manage') ? ready.length : 0 },
            };
        }),
    ],

    'POST /api/org/procurement/quotes/create': [
        orgRoute('org.procurement.quotes.create', 'PRC.quotes.manage', async (ctx) => {
            requireProcurement(ctx);
            const reqId = str(ctx.body.requirementId);
            if (!/^REQ\d{9}$/.test(reqId)) throw new HttpError(404, 'Purchase requirement not found.');
            // The same lock as a return of the requirement, so it can never be sent back while a quotation starts.
            return onRecord(`organizations/${ctx.orgId}/procurement_requirement_locks/${reqId}`, ctx.uid, 'This requirement', async () => {
            const [req, scope, cases] = await Promise.all([getDoc(`${requirementsPath(ctx.orgId)}/${reqId}`), scopeOf(ctx), listDocs(casesPath(ctx.orgId))]);
            if (!req || str(req.data.status) !== 'acknowledged') throw new HttpError(409, 'Only a requirement acknowledged by procurement can be sourced.');
            const want = new Set((Array.isArray(ctx.body.lineNos) ? (ctx.body.lineNos as unknown[]) : []).map(Number));
            if (!want.size) throw new HttpError(400, 'Choose at least one item to source.');
            const taken = new Set<string>();
            for (const c of cases) if (str(c.data.status) !== 'cancelled' && str(c.data.requirementId) === reqId) for (const l of objs(c.data.lines)) taken.add(String(Number(l.no)));
            const lines = inScope(scope, objs(req.data.lines)).filter((l) => want.has(Number(l.no)));
            if (lines.length !== want.size) throw new HttpError(403, 'Some of those items are outside your buyer groups or no longer exist.');
            if (str(req.data.packageLot).endsWith('#all') && want.size !== objs(req.data.lines).length) throw new HttpError(409, 'This project has one request for proposal. Choose every item of the requirement, with a buyer who covers them all.');
            if (lines.some((l) => taken.has(String(Number(l.no))))) throw new HttpError(409, 'Some of those items are already in another quotation.');
            const owners = await ownersOf(ctx.orgId);
            const groupNames = Array.from(new Set(lines.map((l) => owners.get(lineKeyOf(l))?.name).filter((x): x is string => !!x))).join(', ');
            await rebook(ctx.orgId, reqId, str(ctx.org.data.currencyCode));
            const { lineRules } = await import('./unitRules'), ruleOf = await lineRules(ctx.orgId, lines);
            const n = await nextOrgCounter(ctx.orgId, 'quotationSeq');
            if (n > 999_999_999) throw new HttpError(500, 'The quotation number range is exhausted.');
            const id = `QTN${String(n).padStart(9, '0')}`;
            const at = nowIso();
            const data: Obj = {
                number: id,
                requirementId: reqId,
                requirementTitle: str(req.data.title),
                requesterName: str(req.data.requesterName),
                groupNames,
                status: 'reviewing',
                // Suppliers read on the request and the order whether a line must arrive in one delivery.
                lines: lines.map((l) => ({ ...snapshotLine(l), partRule: ruleOf(l).partial })),
                review: {},
                // A project gives its suppliers the same specification and drawings.
                ...(str(req.data.packageLot) ? { documents: objs(req.data.attachments).map((a) => ({ id: str(a.id), name: str(a.name) })) } : {}),
                // The project wrote the criteria of its proposal with the technical specification.
                ...(objs(o(req.data.rfpDraft).criteria).length ? { rfp: { criteria: o(req.data.rfpDraft).criteria, why: ['The project asks for a full proposal'], ...briefStart(o(req.data.rfpDraft)) } } : {}),
                ...(objs(o(req.data.rfpDraft).files).length ? { drawings: o(req.data.rfpDraft).files } : {}),
                invites: [],
                quotes: [],
                signs: [],
                rev: 0,
                fileSeq: 0,
                quoteSeq: 0,
                ...testMark(ctx, true, req.data),
                createdBy: ctx.uid,
                createdByName: nameOfUser(ctx.me),
                createdAt: at,
                updatedAt: at,
                version: 1,
                history: [{ at, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'opened', note: `${lines.length} item(s) from ${reqId}`, from: '', to: 'reviewing' }],
            };
            if (!(await writeDoc(`${casesPath(ctx.orgId)}/${id}`, data, { exists: false }))) throw new HttpError(409, 'That quotation number is already in use. Please try again.');
            await record(ctx, 'org.procurement.quote.create', id, `${lines.length} item(s) of ${reqId}`);
            return { ok: true, id };
            });
        }),
    ],

    'POST /api/org/procurement/quotes/get': [
        orgRoute('org.procurement.quotes.get', null, async (ctx) => {
            const { id, doc } = await load(ctx, ctx.body);
            const d = doc.data;
            const cfg = await evaluationConfig(ctx.orgId);
            const [authority, vendors, classes] = await Promise.all([entityOfLines(ctx.orgId, objs(d.lines)).then((le) => getAuthority(ctx.orgId, le)), vendorMap(ctx.orgId), metaList('vendorClasses')]);
            const orgCurrency = str(ctx.org.data.currencyCode);
            const quotes = objs(d.quotes);
            const estimate = estimateOf(d);
            const comp = await competitionFor(ctx, d, id, estimate, 0), need0 = comp.at(0);
            const suggested = estimate !== null ? resolveAuthority(authority, estimate + need0.related) : null;
            const ranked = analyse(d, quotes, vendors, cfg, classes.length, orgCurrency, await assure(ctx.orgId, quotes, vendors, isTest(d)), authority);
            const rec = o(d.recommendation);
            const recQuote = ranked.find((r) => r.quoteId === str(rec.quoteId));
            const award = recQuote?.base ?? null;
            const live = ranked.find((r) => r.rank === 1)?.base ?? 0, need = comp.at(award ?? live);
            const awardAuthority = award !== null ? resolveAuthority(authority, award) : null;
            const limits = caseLimits(d);
            const minQuotes = need.minQuotes;
            const sealed = isSealed(d);
            const sealedReceived = sealed ? (await listDocs(`${casesPath(ctx.orgId)}/${id}/sealed`)).length : 0;
            const { mailerReady } = await import('./purchaseOrders');
            const reviewReady = o(d.review);
            const minEvaluators = Math.max(1, need.minSigns);
            const status = str(d.status);
            const out = conflicted(d, ctx.uid) && !solo(ctx, d);
            const judge = can(ctx, 'PRC.quotes.evaluate') && status === 'sourcing' && !out && (ctx.testMode === true || !buyersOf(d).includes(ctx.uid));
            const writable = !out && can(ctx, 'PRC.quotes.manage') && ['reviewing', 'researching', 'consulting', 'sourcing'].includes(status);
            const fxl = await latestRates(orgCurrency);
            const last = await lastPricesFor(ctx.orgId, orgCurrency, objs(d.lines), id);
            return {
                ...row(d, id),
                testSwitch: testSwitch(ctx, d),
                lines: objs(d.lines).map((l) => ({ ...l, lastPrice: last.get(Number(l.no)) ?? null })),
                review: d.review ?? {},
                invites: objs(d.invites).map((i) => {
                    const v = vendors.get(str(i.vendorId));
                    const scopes = objs(v?.data.scopes);
                    const caseKeys = objs(d.lines).map(lineKeyOf);
                    const matched = caseKeys.filter((k) => scopeCovers(scopes, k)).length;
                    const contact = o(v?.data.contact);
                    return {
                        ...i,
                        classLabel: str(v?.data.classLabel),
                        sourcingLabel: str(v?.data.sourcingLabel),
                        riskLabel: str(v?.data.riskLabel),
                        srmScore: typeof v?.data.srmScore === 'number' ? v.data.srmScore : null,
                        vendorStatus: str(v?.data.status),
                        contactName: str(contact.name),
                        contactEmail: str(contact.email),
                        contactPhone: str(contact.phone),
                        conflict: str(v?.data.conflict),
                        scopeMatch: caseKeys.length === 0 ? 'full' : matched === caseKeys.length ? 'full' : matched === 0 ? 'none' : 'partial',
                    };
                }),
                quotes: quotes.map((q) => ({ ...q, ...totalsWithLatest(q, orgCurrency, fxl), gaps: gapsOf(q, objs(d.lines), orgCurrency, entryRule(authority, d, q, orgCurrency)), rule: entryRule(authority, d, q, orgCurrency), attachments: objs(q.attachments), mayVerify: status === 'sourcing' && str(q.source) === 'buyer' && !str(o(q.verified).at) && can(ctx, 'PRC.quotes.verify') && (solo(ctx, d) || ![str(q.enteredBy), str(q.createdBy)].includes(ctx.uid)) })),
                ranking: ranked,
                signs: objs(d.signs).map((s) => ({ ...s, stale: Number(s.rev) !== (Number(d.rev) || 0), counts: Number(s.rev) === (Number(d.rev) || 0) && str(s.conflict) === 'none' })),
                recommendation: d.recommendation ?? null,
                authority: {
                    estimate,
                    suggested,
                    minQuotes,
                    minEvaluators,
                    related: need.related,
                    relatedIds: need.relatedIds,
                    gaps: str(o(d.review).mode) && quotes.length ? need.gaps : [],
                    gapsByQuote: Object.fromEntries(ranked.map((r) => [r.quoteId, comp.at(r.base ?? r.total).gaps])),
                    validSigns: validSigns(d).length,
                    award,
                    awardAuthority,
                    approvers: awardAuthority ? await describeApproval(ctx.orgId, authority, awardAuthority) : suggested ? await describeApproval(ctx.orgId, authority, suggested) : [],
                    version: authority.version,
                    controls: authority.controls,
                },
                evaluation: cfg,
                history: history(d).map((h) => ({ at: str(h.at), byName: str(h.byName), action: str(h.action), note: str(h.note), from: str(h.from), to: str(h.to) })),
                currency: orgCurrency,
                ratesAsOf: fxl.asOf,
                can: {
                    review: writable,
                    invite: writable && status === 'sourcing',
                    record: writable && status === 'sourcing',
                    technical: judge,
                    sign: judge,
                    judgeWhy: can(ctx, 'PRC.quotes.evaluate') && status === 'sourcing' && !judge ? (conflicted(d, ctx.uid) ? 'You declared a conflict of interest, so other people evaluate the quotes.' : 'You run this purchase, so other people evaluate the quotes.') : '',
                    recommend: can(ctx, 'PRC.quotes.manage') && status === 'sourcing',
                    reopen: can(ctx, 'PRC.quotes.manage') && status === 'recommended',
                    cancel: can(ctx, 'PRC.quotes.manage') && OPEN.includes(status),
                    waiverRequest: can(ctx, 'PRC.quotes.manage') && status === 'recommended' && !isObj(rec.waiver) && need.gaps.length > 0,
                    waiverDecide: status === 'recommended' && isObj(rec.waiver) && waiverTurn(ctx, o(rec.waiver), d).ok,
                    waiverWhy: status === 'recommended' && isObj(rec.waiver) && str(o(rec.waiver).status) === 'pending' ? waiverTurn(ctx, o(rec.waiver), d).why : '',
                    requisition: can(ctx, 'PRC.prq.manage') && status === 'recommended' && (!need.gaps.length || str(o(rec.waiver).status) === 'approved'),
                },
                lastWaiver: d.lastWaiver ?? null,
                rfp: rfpView(ctx, d),
                sealed: { on: o(d.review).sealed === true, open: !sealed, closingAt: str(o(d.review).closingAt), closed: closingPassed(d), received: sealedReceived, needed: limits.openers, independent: limits.independentOpener, confirmations: objs(o(d.opening).confirmations).map((x) => ({ name: str(x.name), at: str(x.at) })), openedAt: str(o(d.opening).openedAt) },
                rules: { locked: str(o(d.rules).locked), notes: objs(o(d.rules).additions).map((a) => ({ title: str(a.title), source: str(a.source), kind: str(a.kind) })), standstillDays: standstillOf(d), evaluationDays: limits.evaluationDays },
                awardNotice: o(d.awardNotice),
                emailReady: await mailerReady(),
                actions: {
                    links: writable && status === 'sourcing' && !closingPassed(d) && !!str(reviewReady.closingAt),
                    buyerEntry: writable && status === 'sourcing' && reviewReady.sealed !== true && !closingPassed(d),
                    open: status === 'sourcing' && sealed && closingPassed(d) && envelopeOf(d) !== 'scoring' && can(ctx, 'PRC.quotes.open') && !out && (solo(ctx, d) || !objs(o(d.opening).confirmations).some((x) => str(x.uid) === ctx.uid)),
                    closeNow: solo(ctx, d) && status === 'sourcing' && !!str(reviewReady.closingAt) && !closingPassed(d),
                    asSupplier: solo(ctx, d) && status === 'sourcing' && !!str(reviewReady.closingAt),
                    verify: status === 'sourcing' && can(ctx, 'PRC.quotes.verify'),
                    notify: can(ctx, 'PRC.quotes.manage') && status === 'recommended' && standstillOf(d) > 0 && !str(o(d.awardNotice).at),
                },
            };
        }),
    ],

    // Review of the requirement: choose the mode of procurement, or record that it is still being researched or consulted on.
    'POST /api/org/procurement/quotes/review': [
        orgRoute('org.procurement.quotes.review', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'review', true, async (d) => {
                if (!['reviewing', 'researching', 'consulting', 'sourcing'].includes(str(d.status))) throw new HttpError(409, 'This quotation can no longer be reviewed.');
                const mode = str(ctx.body.mode);
                const note = cleanText(ctx.body.note).slice(0, 600);
                const byName = nameOfUser(ctx.me);
                const at = nowIso();
                if (mode === 'research' || mode === 'consult') {
                    if (objs(d.quotes).length) throw new HttpError(409, 'Quotes have already been recorded, so the mode cannot go back to research or consultation.');
                    if (note.length < 10) throw new HttpError(400, `Say ${mode === 'research' ? 'what is being researched' : 'who is being consulted and about what'} (at least 10 characters).`);
                    return {
                        patch: { status: mode === 'research' ? 'researching' : 'consulting', review: { mode, note, reviewedBy: ctx.uid, byName, at } },
                        event: mode === 'research' ? 'researching' : 'consulting',
                        note,
                        label: mode === 'research' ? 'Reviewed: researching the best method' : 'Reviewed: consulting on the best method',
                    };
                }
                if (!METHODS.some((m) => m.code === mode)) throw new HttpError(400, 'Choose a mode of procurement.');
                if (objs(d.quotes).length && mode !== str(o(d.review).mode)) throw new HttpError(409, 'Quotes have already been recorded, so the mode of procurement cannot be changed.');
                const typed = num(ctx.body.estimateTotal);
                if (typed !== null && (Number.isNaN(typed) || typed <= 0 || typed > 1e13)) throw new HttpError(400, 'Enter an estimated value above zero.');
                const estimate = estimateOf(d, typed);
                if (estimate === null) throw new HttpError(400, 'No budget was given on the items. Enter an estimated value so the chart of authority can suggest the method.');
                const rules = await rulesForLines(ctx.orgId, objs(d.lines));
                if (rules.locked) throw new HttpError(409, rules.locked);
                const authority = await getAuthority(ctx.orgId, await entityOfLines(ctx.orgId, objs(d.lines)));
                const near = await relatedSpend(ctx, d, str(ctx.body.id), authority.controls.splitOrderDays);
                const sug = resolveAuthority(authority, estimate + near.total);
                const reason = cleanText(ctx.body.deviationReason).slice(0, 600);
                const rfp = await planRfp(ctx.orgId, d, await entityOfLines(ctx.orgId, objs(d.lines)), estimate, mode, ctx.body);
                // Sealed, scored in two envelopes and opened by several people, a full proposal is as strict as an invited tender.
                if ((rfp && mode === 'rfp' ? 2 : COMPETITION[mode] ?? 0) < (COMPETITION[sug.sourcing.method] ?? 0) && reason.length < 20)
                    throw new HttpError(400, `For ${estimate.toLocaleString()}${near.total ? ` and ${near.total.toLocaleString()} bought shortly before for the same cost center and category` : ''} the chart of authority asks for ${sug.sourcing.methodLabel}. Choosing less competition needs a written reason of at least 20 characters, and an approved exception before the order.`);
                if (mode === 'single_source' && reason.length < 20) throw new HttpError(400, 'Single or sole source buying needs a written justification of at least 20 characters.');
                const closing = str(ctx.body.closingDate);
                if (closing && !/^\d{4}-\d{2}-\d{2}$/.test(closing)) throw new HttpError(400, 'Enter a valid closing date.');
                const given = Date.parse(str(ctx.body.closingAt) || (closing ? `${closing}T23:59:59Z` : ''));
                const closingAt = Number.isFinite(given) ? new Date(given).toISOString() : '';
                const prevClosing = str(o(d.review).closingAt);
                const moved = closingAt !== prevClosing;
                if (closingAt && moved && given <= Date.now()) throw new HttpError(400, 'The closing time cannot be in the past.');
                if (moved && prevClosing && closingPassed(d) && !(await moreTime(ctx.orgId, d)) && (objs(d.quotes).length || (await listDocs(`${casesPath(ctx.orgId)}/${str(d.number)}/sealed`)).length)) throw new HttpError(409, 'Quotations have closed and some were received, so the closing time cannot be moved.');
                const brief = o(rfp).brief as unknown as Brief | undefined, sentAt = objs(d.invites).map((i) => str(i.linkSentAt)).filter(Boolean).sort()[0];
                if (brief && moved) {
                    if (sentAt && prevClosing && given < Date.parse(prevClosing)) throw new HttpError(409, 'Suppliers already have the request, so its closing time can only move later.');
                    if (!prevClosing && !(given >= Date.now() + brief.days * 86_400_000 - 43_200_000) && !(solo(ctx, d) && bypass(ctx, 'prc.sourcing.days'))) throw new HttpError(400, `The project gives suppliers ${brief.days} days to answer. Choose a closing time on or after ${new Date(Date.now() + brief.days * 86_400_000).toISOString().slice(0, 10)}.`);
                }
                // Prices are sealed at the value set in the chart of authority and for every tender. Once sealed, always sealed.
                if (rfp && objs(d.quotes).length && o(d.review).sealed !== true) throw new HttpError(409, 'Quotations were already recorded openly, so the two-envelope process cannot start. Cancel and source again.');
                const sealed = o(d.review).sealed === true || !!rfp || (!objs(d.quotes).length && (sug.requires.sealed || ['rft', 'open_tender'].includes(mode)));
                if (sealed && !closingAt) throw new HttpError(400, 'Prices are sealed for this value, so enter the closing date and time.');
                const notice = str(o(d.tender).noticeId);
                if (notice && mode !== 'open_tender') throw new HttpError(409, 'This tender is published, so its method cannot change. Cancel it to buy another way.');
                if (notice && moved && (!closingAt || given < earliestClosing(d) || given < Date.parse(prevClosing))) throw new HttpError(409, 'The closing time of a published tender can only move later.');
                if (mode === 'open_tender' && !notice && !(given >= Date.now() + rules.limits.tenderDays * 86_400_000 - 3_600_000) && !(solo(ctx, d) && bypass(ctx, 'prc.tender.open_days'))) throw new HttpError(400, `An open tender stays open for at least ${rules.limits.tenderDays} days after it is published. Choose a later closing time.`);
                if (notice && moved) await noteClosing(ctx.orgId, notice, prevClosing, closingAt);
                const minQuotes = Math.max(rules.limits.minQuotes, sug.sourcing.minQuotes);
                return {
                    patch: {
                        status: 'sourcing',
                        rfp,
                        rules: { limits: rules.limits as unknown as Obj, entities: rules.entities, standard: rules.standard, additions: rules.additions as unknown as Obj[], at },
                        review: { sealed, closingAt, mode, note, estimateTotal: typed !== null ? round(typed) : null, suggestedMethod: sug.sourcing.method, minQuotes, minEvaluators: sug.sourcing.minEvaluators, deviationReason: reason, closingDate: closing, authorityVersion: authority.version, reviewedBy: ctx.uid, byName, at },
                    },
                    event: 'method decided',
                    note: `${METHODS.find((m) => m.code === mode)?.label}. Estimate ${estimate.toLocaleString()}; the chart of authority suggests ${sug.sourcing.methodLabel} with ${minQuotes} quote(s).${sealed ? ' Prices are sealed until closing.' : ''}${reason ? ` ${reason}` : ''}`.slice(0, 380),
                    label: `Reviewed: ${METHODS.find((m) => m.code === mode)?.label}`,
                };
            })
        ),
    ],

    // Approved vendors that can be invited, found by name or number.
    'POST /api/org/procurement/quotes/vendors': [
        orgRoute('org.procurement.quotes.vendors', null, async (ctx) => {
            const { doc } = await load(ctx, ctx.body, true);
            const q = str(ctx.body.q).trim().toLowerCase().slice(0, 60);
            if (q.length < 2) return { items: [] };
            const caseKeys = objs(doc.data.lines).map(lineKeyOf);
            const items = (await listDocs(vendorsPath(ctx.orgId)))
                .filter((v) => (str(v.data.status) === 'approved' || prospectFor(doc.data, v)) && `${str(v.data.number)} ${str(v.data.legalName)} ${str(v.data.tradeName)}`.toLowerCase().includes(q))
                .slice(0, 30)
                .map((v) => {
                    const scopes = objs(v.data.scopes);
                    const matched = caseKeys.filter((k) => scopeCovers(scopes, k)).length;
                    return { id: v.id, number: str(v.data.number) || v.id, name: str(v.data.legalName), classLabel: str(v.data.classLabel), sourcingLabel: str(v.data.sourcingLabel), srmScore: typeof v.data.srmScore === 'number' ? v.data.srmScore : null, scopeMatch: matched === caseKeys.length ? 'full' : matched === 0 ? 'none' : 'partial' };
                });
            return { items };
        }),
    ],

    'POST /api/org/procurement/quotes/invite': [
        orgRoute('org.procurement.quotes.invite', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'invite', true, async (d) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'Decide the mode of procurement first.');
                const vendor = await getDoc(`${vendorsPath(ctx.orgId)}/${str(ctx.body.vendorId)}`);
                if (!vendor) throw new HttpError(404, 'Vendor not found.');
                needRealSupplier(d, vendor.data);
                if (closingPassed(d)) throw new HttpError(409, 'Quotations have closed.');
                const joining = prospectFor(d, vendor);
                if (str(vendor.data.status) !== 'approved' && !joining) throw new HttpError(409, 'Only approved vendors can be invited.');
                if (!joining) await needClear(ctx.orgId, vendor);
                const invites = objs(d.invites);
                if (invites.some((i) => str(i.vendorId) === vendor.id)) throw new HttpError(409, 'That vendor is already invited.');
                if (invites.length >= MAX_INVITES) throw new HttpError(400, `Invite up to ${MAX_INVITES} vendors.`);
                const entry = { vendorId: vendor.id, vendorNumber: str(vendor.data.number) || vendor.id, vendorName: str(vendor.data.legalName), invitedAt: nowIso(), invitedBy: nameOfUser(ctx.me), invitedByUid: ctx.uid, status: 'invited', note: oneLine(ctx.body.note, 200) };
                return { patch: { invites: [...invites, entry] }, event: 'vendor invited', note: entry.vendorName, label: `Vendor invited: ${entry.vendorName}` };
            })
        ),
    ],

    'POST /api/org/procurement/quotes/invite/update': [
        orgRoute('org.procurement.quotes.invite.update', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'invite.update', true, async (d) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This quotation is not collecting quotes.');
                const vendorId = str(ctx.body.vendorId);
                const invites = objs(d.invites);
                const inv = invites.find((i) => str(i.vendorId) === vendorId);
                if (!inv) throw new HttpError(404, 'That vendor is not invited.');
                const action = str(ctx.body.action);
                if (action === 'remove') {
                    if (objs(d.quotes).some((q) => str(q.vendorId) === vendorId)) throw new HttpError(409, 'This vendor has a recorded quote. Remove the quote first.');
                    return { patch: { invites: invites.filter((i) => str(i.vendorId) !== vendorId) }, event: 'vendor removed', note: str(inv.vendorName), label: `Vendor removed: ${str(inv.vendorName)}` };
                }
                if (!['declined', 'no_response', 'invited'].includes(action)) throw new HttpError(400, 'Choose declined, no response or invited.');
                if (objs(d.quotes).some((q) => str(q.vendorId) === vendorId)) throw new HttpError(409, 'This vendor has a recorded quote.');
                const note = oneLine(ctx.body.note, 200);
                return { patch: { invites: invites.map((i) => (str(i.vendorId) === vendorId ? { ...i, status: action, note } : i)) }, event: `vendor ${action}`, note: `${str(inv.vendorName)}${note ? `: ${note}` : ''}`, label: `Vendor ${action}: ${str(inv.vendorName)}` };
            })
        ),
    ],

    // Records or changes one vendor's quote. Mandatory fields are listed as gaps until they are given; a quote with gaps is not ranked.
    'POST /api/org/procurement/quotes/quote/save': [
        orgRoute('org.procurement.quotes.quote.save', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'quote.save', true, async (d) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This quotation is not collecting quotes.');
                const vendorId = str(ctx.body.vendorId);
                const inv = objs(d.invites).find((i) => str(i.vendorId) === vendorId);
                if (!inv) throw new HttpError(400, 'Invite the vendor before recording its quote.');
                const vendor = await getDoc(`${vendorsPath(ctx.orgId)}/${vendorId}`);
                if (!vendor) throw new HttpError(404, 'Vendor not found.');
                if (o(d.review).sealed === true) throw new HttpError(409, 'Prices are sealed for this purchase. The supplier enters them through the secure link; nobody can enter them here.');
                if (closingPassed(d)) throw new HttpError(409, 'Quotations have closed. Late quotations are refused.');
                const quotes = objs(d.quotes);
                const existing = quotes.find((q) => str(q.vendorId) === vendorId);
                if (existing && str(existing.source) === 'supplier') throw new HttpError(409, 'The supplier entered this quotation, so only the supplier can change it, through the secure link before closing.');
                const entryReason = oneLine(ctx.body.entryReason, 200) || str(existing?.entryReason);
                if (entryReason.length < 10) throw new HttpError(400, 'Say why you are entering this quotation instead of the supplier (at least 10 characters).');
                const read = await readQuote(ctx, ctx.body, d, vendor, existing);
                const at = nowIso();
                let id = str(existing?.id);
                let seq = Number(d.quoteSeq) || 0;
                if (!existing) {
                    seq += 1;
                    id = `Q${seq}`;
                }
                const quote: Obj = { ...read, source: 'buyer', entryReason, enteredBy: ctx.uid, enteredByName: nameOfUser(ctx.me), verified: null, id, tech: existing?.tech ?? {}, attachments: existing?.attachments ?? [], createdBy: str(existing?.createdBy) || ctx.uid, createdByName: str(existing?.createdByName) || nameOfUser(ctx.me), createdAt: str(existing?.createdAt) || at, updatedAt: at };
                const next = existing ? quotes.map((q) => (str(q.id) === id ? quote : q)) : [...quotes, quote];
                const invites = objs(d.invites).map((i) => (str(i.vendorId) === vendorId ? { ...i, status: 'received', note: '' } : i));
                const cur = str(ctx.org.data.currencyCode), gaps = gapsOf(quote, objs(d.lines), cur, entryRule(await getAuthority(ctx.orgId, await entityOfLines(ctx.orgId, objs(d.lines))), d, quote, cur));
                // A change to the quotes makes earlier sign-offs and a recommendation stale.
                return { patch: { quotes: next, invites, quoteSeq: seq, rev: (Number(d.rev) || 0) + 1 }, event: existing ? 'quote changed' : 'quote received', note: `${str(inv.vendorName)}${str(quote.ref) ? `, ref ${str(quote.ref)}` : ''}`, label: `${existing ? 'Quote changed' : 'Quote recorded'}: ${str(inv.vendorName)}`, result: { quoteId: id, gaps } };
            })
        ),
    ],

    'POST /api/org/procurement/quotes/quote/remove': [
        orgRoute('org.procurement.quotes.quote.remove', 'PRC.quotes.manage', async (ctx) => {
            const reason = reasonOf(ctx.body);
            return change(ctx, ctx.body, 'quote.remove', true, async (d, id) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This quotation is not collecting quotes.');
                const qid = str(ctx.body.quoteId);
                const quotes = objs(d.quotes);
                const q = quotes.find((x) => str(x.id) === qid);
                if (!q) throw new HttpError(404, 'Quote not found.');
                if (str(q.source) === 'supplier') throw new HttpError(409, 'The supplier submitted this quotation, so it stays on the record. Give your reason when you recommend another one.');
                for (const a of objs(q.attachments)) await deleteDoc(`${casesPath(ctx.orgId)}/${id}/files/${str(a.id)}`);
                const invites = objs(d.invites).map((i) => (str(i.vendorId) === str(q.vendorId) ? { ...i, status: 'invited' } : i));
                return { patch: { quotes: quotes.filter((x) => str(x.id) !== qid), invites, rev: (Number(d.rev) || 0) + 1 }, event: 'quote removed', note: `${str(q.vendorName)}: ${reason}`, label: `Quote removed: ${str(q.vendorName)}` };
            });
        }),
    ],

    'POST /api/org/procurement/quotes/quote/file/add': [
        orgRoute('org.procurement.quotes.quote.file.add', 'PRC.quotes.manage', async (ctx) => {
            const type = str(ctx.body.type);
            const data = str(ctx.body.data);
            if (!FILE_TYPES.includes(type) || !/^data:(application\/pdf|image\/jpeg|image\/png);base64,[A-Za-z0-9+/=]+$/.test(data) || !data.startsWith(`data:${type};base64,`) || data.length > MAX_FILE_CHARS)
                throw new HttpError(400, 'Attach a PDF, JPEG or PNG file of up to 450 KB.');
            const name = str(ctx.body.name).replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 120) || 'quotation';
            return change(ctx, ctx.body, 'quote.file.add', true, async (d, id) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This quotation is not collecting quotes.');
                const qid = str(ctx.body.quoteId);
                const quotes = objs(d.quotes);
                const q = quotes.find((x) => str(x.id) === qid);
                if (!q) throw new HttpError(404, 'Record the quote before attaching its document.');
                if (str(q.source) === 'supplier') throw new HttpError(409, 'Only the supplier can add documents to this quotation.');
                if (objs(q.attachments).length >= MAX_FILES_PER_QUOTE) throw new HttpError(400, `Attach up to ${MAX_FILES_PER_QUOTE} files to a quote.`);
                const seq = (Number(d.fileSeq) || 0) + 1;
                const fileId = `${id}_F${seq}`;
                const at = nowIso();
                await writeDoc(`${casesPath(ctx.orgId)}/${id}/files/${fileId}`, { name, type, data, uploadedBy: ctx.uid, uploadedAt: at }, { exists: false });
                const meta = { id: fileId, name, type, size: Math.round((data.length * 3) / 4), uploadedAt: at, uploadedBy: nameOfUser(ctx.me) };
                const next = quotes.map((x) => (str(x.id) === qid ? { ...x, verified: null, attachments: [...objs(x.attachments), meta] } : x));
                return { patch: { quotes: next, fileSeq: seq, rev: (Number(d.rev) || 0) + 1 }, event: 'quote file', note: `${str(q.vendorName)}: ${name}`, label: 'Quote document attached' };
            });
        }),
    ],

    'POST /api/org/procurement/quotes/quote/file/remove': [
        orgRoute('org.procurement.quotes.quote.file.remove', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'quote.file.remove', true, async (d, id) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This quotation is not collecting quotes.');
                const fileId = str(ctx.body.fileId);
                const quotes = objs(d.quotes);
                const q = quotes.find((x) => objs(x.attachments).some((a) => str(a.id) === fileId));
                if (!q) throw new HttpError(404, 'File not found.');
                await deleteDoc(`${casesPath(ctx.orgId)}/${id}/files/${fileId}`);
                const next = quotes.map((x) => (str(x.id) === str(q.id) ? { ...x, attachments: objs(x.attachments).filter((a) => str(a.id) !== fileId) } : x));
                return { patch: { quotes: next, rev: (Number(d.rev) || 0) + 1 }, event: 'quote file removed', note: str(q.vendorName), label: 'Quote document removed' };
            })
        ),
    ],

    'POST /api/org/procurement/quotes/quote/file': [
        orgRoute('org.procurement.quotes.quote.file', null, async (ctx) => {
            const { id, doc } = await load(ctx, ctx.body);
            const fileId = str(ctx.body.fileId);
            if (![...objs(doc.data.quotes).flatMap((q) => objs(q.attachments)), ...objs(o(doc.data.rfp).offers).flatMap((x) => objs(x.files))].some((a) => str(a.id) === fileId)) throw new HttpError(404, 'File not found.');
            const file = await getDoc(`${casesPath(ctx.orgId)}/${id}/files/${fileId}`);
            if (!file) throw new HttpError(404, 'File not found.');
            await record(ctx, 'org.procurement.quote.file.view', id, str(file.data.name));
            return { name: str(file.data.name), type: str(file.data.type), data: str(file.data.data) };
        }),
    ],

    // The technical team's preference for a quote. A quote they do not accept is left out of the ranking.
    'POST /api/org/procurement/quotes/technical': [
        orgRoute('org.procurement.quotes.technical', 'PRC.quotes.evaluate', async (ctx) =>
            change(ctx, ctx.body, 'technical', false, async (d) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This quotation is not collecting quotes.');
                needJudge(ctx, d);
                const qid = str(ctx.body.quoteId);
                const pref = str(ctx.body.preference);
                if (!['preferred', 'acceptable', 'not_acceptable', ''].includes(pref)) throw new HttpError(400, 'Choose preferred, acceptable or not acceptable.');
                const note = oneLine(ctx.body.note, 300);
                if (pref === 'not_acceptable' && note.length < 10) throw new HttpError(400, 'Say why the quote is not acceptable (at least 10 characters).');
                const quotes = objs(d.quotes);
                const q = quotes.find((x) => str(x.id) === qid);
                if (!q) throw new HttpError(404, 'Quote not found.');
                const tech = pref ? { preference: pref, note, by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso() } : {};
                return { patch: { quotes: quotes.map((x) => (str(x.id) === qid ? { ...x, tech } : x)), rev: (Number(d.rev) || 0) + 1 }, event: 'technical view', note: `${str(q.vendorName)}: ${pref || 'cleared'}${note ? `. ${note}` : ''}`, label: `Technical preference: ${str(q.vendorName)} ${pref || 'cleared'}` };
            })
        ),
    ],

    // An evaluator confirms they reviewed the quotes and declares any conflict of interest. A sign-off lapses when the quotes change.
    'POST /api/org/procurement/quotes/sign': [
        orgRoute('org.procurement.quotes.sign', 'PRC.quotes.evaluate', async (ctx) =>
            change(ctx, ctx.body, 'sign', false, async (d) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This quotation is not collecting quotes.');
                if (!objs(d.quotes).length) throw new HttpError(409, 'There are no quotes to evaluate yet.');
                needJudge(ctx, d);
                const conflict = str(ctx.body.conflict);
                if (!['none', 'declared'].includes(conflict)) throw new HttpError(400, 'Declare whether you have a conflict of interest.');
                const note = oneLine(ctx.body.note, 300);
                if (conflict === 'declared' && note.length < 10) throw new HttpError(400, 'Describe the conflict of interest (at least 10 characters).');
                if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that you reviewed the quotes.');
                const signs = objs(d.signs).filter((s) => str(s.uid) !== ctx.uid);
                const entry = { uid: ctx.uid, name: nameOfUser(ctx.me), at: nowIso(), conflict, note, rev: Number(d.rev) || 0 };
                return { patch: { signs: [...signs, entry], ...(conflict === 'declared' ? { conflicts: [...objs(d.conflicts), { uid: ctx.uid, name: entry.name, at: entry.at, note }] } : {}) }, event: 'evaluator signed', note: conflict === 'declared' ? `Conflict declared: ${note}` : '', label: `Evaluator sign-off by ${entry.name}${conflict === 'declared' ? ' (conflict declared; does not count)' : ''}` };
            })
        ),
    ],

    'POST /api/org/procurement/quotes/recommend': [
        orgRoute('org.procurement.quotes.recommend', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'recommend', true, async (d) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'Only a quotation that is collecting quotes can be recommended.');
                if (isSealed(d)) throw new HttpError(409, 'The sealed prices are not open yet.');
                if (validSigns(d).some((s) => str(s.uid) === ctx.uid) && !bypass(ctx, 'prc.quotes.recommender_independence')) throw new HttpError(403, 'You signed the evaluation, so someone else must make the recommendation.');
                const open = await tenderGaps(ctx.orgId, str(ctx.body.id), d);
                if (open) throw new HttpError(409, open);
                const review = o(d.review);
                const limits = caseLimits(d);
                const closedAt = Date.parse(str(review.closingAt));
                if (limits.evaluationDays && Number.isFinite(closedAt) && Date.now() > closedAt + limits.evaluationDays * 86_400_000 && !(solo(ctx, d) && bypass(ctx, 'prc.quotes.evaluation_days'))) throw new HttpError(409, `The evaluation had to finish within ${limits.evaluationDays} days of closing. Cancel this quotation and source again.`);
                const [cfg, vendors, authority, classes] = await Promise.all([evaluationConfig(ctx.orgId), vendorMap(ctx.orgId), entityOfLines(ctx.orgId, objs(d.lines)).then((le) => getAuthority(ctx.orgId, le)), metaList('vendorClasses')]);
                const orgCurrency = str(ctx.org.data.currencyCode);
                const ranked = analyse(d, objs(d.quotes), vendors, cfg, classes.length, orgCurrency, await assure(ctx.orgId, objs(d.quotes), vendors, isTest(d)), authority);
                const chosen = ranked.find((r) => r.quoteId === str(ctx.body.quoteId));
                if (!chosen) throw new HttpError(404, 'Quote not found.');
                if (!chosen.eligible) throw new HttpError(409, `That quote cannot be recommended: ${chosen.flags.join('; ')}.`);
                // What this purchase needs is judged on the price about to be accepted, never only on the estimate.
                const award = chosen.base ?? chosen.total, need = (await competitionFor(ctx, d, str(ctx.body.id), estimateOf(d), award)).at(award);
                const { minSigns, gaps } = need;
                const reason = cleanText(ctx.body.reason).slice(0, 600);
                const shortfall = cleanText(ctx.body.shortfallReason).slice(0, 600);
                const top = ranked.find((r) => r.rank === 1);
                if (top && top.quoteId !== chosen.quoteId && reason.length < 20) throw new HttpError(400, `${top.vendorName} ranks first. Recommending another vendor needs a written reason of at least 20 characters.`);
                if (gaps.length && shortfall.length < 20) throw new HttpError(400, `The chart of authority asks for more competition for ${orgCurrency} ${(need.value + need.related).toLocaleString()}: ${gaps.join('; ')}.${need.related ? ` ${need.relatedIds.length} recent purchase(s) of this category for the same cost center count with it.` : ''} Explain why in at least 20 characters; the exception then goes for approval.`);
                // Platform testing override: one valid sign-off (the super admin's own) stands in for the evaluation panel.
                if (validSigns(d).length < minSigns && !(validSigns(d).length >= 1 && bypass(ctx, 'prc.quotes.min_evaluators'))) throw new HttpError(409, `${minSigns} evaluator sign-off(s) are needed on the current quotes and ${validSigns(d).length} are valid. A sign-off lapses when a quote changes.`);
                const waiver = gaps.length ? await buildWaiver(ctx, d, award, shortfall, need) : null;
                const rec = { quoteId: chosen.quoteId, vendorId: chosen.vendorId, vendorName: chosen.vendorName, total: chosen.total, base: chosen.base, score: chosen.score, rank: chosen.rank, reason, shortfallReason: gaps.length ? shortfall : '', waiver, by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso(), evaluationVersion: cfg.version, authorityVersion: authority.version, ranking: ranked.map((r) => ({ vendorName: r.vendorName, total: r.total, base: r.base, score: r.score, rank: r.rank, flags: r.flags })) };
                if (str(o(d.nego).status) === 'open' && Date.parse(str(o(d.nego).until)) > Date.now()) throw new HttpError(409, 'A negotiation round is open. Wait for the answer or close it.');
                return { patch: { status: 'recommended', recommendation: rec, ...startAgreement(d, objs(d.quotes).find((q) => str(q.id) === chosen.quoteId)!) }, event: 'recommended', note: `${chosen.vendorName}, ${chosen.total.toLocaleString()}, score ${chosen.score}${reason ? `. ${reason}` : ''}${waiver ? `. ${gaps.join('; ')}: exception sent for approval (${waiver.steps.map((x) => x.level).join(', ') || 'one approver'}). ${shortfall}` : ''}`.slice(0, 380), label: `Recommended: ${chosen.vendorName}${waiver ? ' (fewer quotes: waiver pending)' : ''}` };
            })
        ),
    ],

    // A quotation recommended with fewer quotes before waivers existed: ask for the waiver now (the reason is kept).
    'POST /api/org/procurement/quotes/waiver/request': [
        orgRoute('org.procurement.quotes.waiver.request', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'waiver_request', true, async (d) => {
                if (str(d.status) !== 'recommended') throw new HttpError(409, 'Only a recommended quotation can ask for an exception.');
                const rec = o(d.recommendation);
                if (isObj(rec.waiver)) throw new HttpError(409, 'A waiver is already recorded for this recommendation.');
                const award = Math.max(Number(rec.base) || Number(rec.total) || 0, await orderedValue(ctx.orgId, str(ctx.body.id)));
                const need = (await competitionFor(ctx, d, str(ctx.body.id), estimateOf(d), award)).at(award);
                if (!need.gaps.length) throw new HttpError(409, 'This quotation meets the chart of authority; no exception is needed.');
                const reason = cleanText(ctx.body.reason || rec.shortfallReason).slice(0, 600);
                if (reason.length < 20) throw new HttpError(400, 'Explain why less competition is acceptable in at least 20 characters.');
                const waiver = await buildWaiver(ctx, d, award, reason, need);
                return { patch: { recommendation: { ...rec, shortfallReason: reason, waiver } }, event: 'exception requested', note: `${need.gaps.join('; ')}. ${reason}`.slice(0, 380), label: 'Exception to the chart of authority requested' };
            })
        ),
    ],

    // Approve (level by level along the chart of authority) or reject the waiver. Rejecting reopens the quotation.
    'POST /api/org/procurement/quotes/waiver/decide': [
        orgRoute('org.procurement.quotes.waiver.decide', 'PRC.quotes.waiver', async (ctx) => {
            const action = str(ctx.body.action);
            if (!['approve', 'reject'].includes(action)) throw new HttpError(400, 'Approve or reject the waiver.');
            const note = cleanText(ctx.body.reason).slice(0, 400);
            if (action === 'reject' && note.length < 20) throw new HttpError(400, 'Give the reason for rejecting in at least 20 characters.');
            return change(ctx, ctx.body, 'waiver_' + action, false, async (d) => {
                if (str(d.status) !== 'recommended') throw new HttpError(409, 'Only a recommended quotation has a waiver to decide.');
                const rec = o(d.recommendation);
                const w = o(rec.waiver);
                const turn = waiverTurn(ctx, w, d);
                if (!turn.ok) throw new HttpError(403, turn.why);
                if (ctx.testMode === true && (str(w.requestedBy) === ctx.uid || [...buyersOf(d), ...judgesOf(d)].includes(ctx.uid) || (turn.step && !myPositions(ctx.me).includes(str(turn.step.positionCode))))) bypass(ctx, 'prc.quotes.waiver_approver');
                const at = nowIso();
                const byName = nameOfUser(ctx.me);
                if (action === 'reject')
                    return { patch: { status: 'sourcing', recommendation: null, awardNotice: null, rev: (Number(d.rev) || 0) + 1, lastWaiver: { ...w, status: 'rejected', rejectedBy: ctx.uid, rejectedByName: byName, rejectedAt: at, rejectReason: note } }, event: 'exception rejected', note, label: 'Exception rejected: quotation reopened' };
                const steps = objs(w.steps).map((x) => ({ ...x }));
                const step = steps.find((x) => str(x.status) === 'pending');
                if (step) Object.assign(step, { status: 'approved', by: ctx.uid, byName, at, note });
                const done = !steps.some((x) => str(x.status) === 'pending');
                const waiver = { ...w, steps, ...(done ? { status: 'approved', approvedAt: at, approvedBy: ctx.uid, approvedByName: byName } : {}) };
                return { patch: { recommendation: { ...rec, waiver } }, event: done ? 'exception approved' : 'exception approved at one level', note: `${step ? `${str(step.level)} ${str(step.title)}` : 'Approved'}${note ? `. ${note}` : ''}`.slice(0, 380), label: done ? 'Exception approved: the quotation can become a requisition' : `Exception approved at ${str(step?.level)}` };
            });
        }),
    ],

    // A second person compares the figures the buyer entered with the supplier's document.
    'POST /api/org/procurement/quotes/quote/verify': [
        orgRoute('org.procurement.quotes.quote.verify', 'PRC.quotes.verify', async (ctx) =>
            change(ctx, ctx.body, 'quote.verify', false, async (d) => {
                if (str(d.status) !== 'sourcing') throw new HttpError(409, 'This quotation is not collecting quotes.');
                const q = objs(d.quotes).find((x) => str(x.id) === str(ctx.body.quoteId));
                if (!q || str(q.source) !== 'buyer') throw new HttpError(409, 'Only a quotation entered by the buyer is verified.');
                if (str(o(q.verified).at)) throw new HttpError(409, 'This quotation is already verified.');
                if ([str(q.enteredBy), str(q.createdBy)].includes(ctx.uid) && !bypass(ctx, 'prc.quotes.verifier_independence')) throw new HttpError(403, 'You entered this quotation, so someone else must verify it.');
                const seen = oneLine(ctx.body.seen, 200);
                if (!objs(q.attachments).length && seen.length < 5) throw new HttpError(400, "Say where you saw the supplier's offer (at least 5 characters), or attach its document first.");
                if (ctx.body.confirm !== true || Math.abs(Number(ctx.body.total) - totalsOf(q, str(ctx.org.data.currencyCode)).total) > 0.01) throw new HttpError(400, "Enter the total from the supplier's offer. It does not match the figures entered.");
                const at = nowIso();
                return { patch: { quotes: objs(d.quotes).map((x) => (str(x.id) === str(q.id) ? { ...x, verified: { at, by: ctx.uid, byName: nameOfUser(ctx.me), seen } } : x)) }, event: 'quote verified', note: `${str(q.vendorName)}${seen ? `: ${seen}` : ''}`, label: `Entered figures verified: ${str(q.vendorName)}` };
            })
        ),
    ],

    // A test does not wait for the closing time.
    'POST /api/org/procurement/quotes/closing/now': [
        orgRoute('org.procurement.quotes.closing.now', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'closing.now', true, async (d) => {
                if (!solo(ctx, d)) throw new HttpError(403, 'Only a test purchase can close early, by the organization super admin while test mode is on.');
                if (str(d.status) !== 'sourcing' || !str(o(d.review).closingAt)) throw new HttpError(409, 'This quotation has no closing time to end.');
                if (closingPassed(d)) throw new HttpError(409, 'Quotations have closed.');
                if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that quotations close now.');
                bypass(ctx, 'prc.quotes.closing_time');
                const now = new Date(Date.now() - 1000).toISOString();
                return { patch: { review: { ...o(d.review), closingAt: now, closingDate: now.slice(0, 10) } }, event: 'closed early for the test', note: `It would have closed on ${str(o(d.review).closingAt)}`, label: 'Quotations closed early (test)' };
            })
        ),
    ],

    // Tells every supplier that quoted about the outcome. The wait before a contract counts from here.
    'POST /api/org/procurement/quotes/award/notify': [
        orgRoute('org.procurement.quotes.award.notify', 'PRC.quotes.manage', async (ctx) =>
            change(ctx, ctx.body, 'award.notify', true, async (d) => {
                if (str(d.status) !== 'recommended') throw new HttpError(409, 'Recommend a quotation first.');
                if (str(o(d.awardNotice).at)) throw new HttpError(409, 'The suppliers were already told.');
                if (ctx.body.confirm !== true) throw new HttpError(400, 'Confirm that every supplier that quoted was told the outcome in writing.');
                const at = nowIso(), wait = standstillOf(d), emailed: string[] = [], win = str(o(d.recommendation).vendorId), { esc } = await import('./purchaseOrders'), { sendSupplierEmail } = await import('./supplierQuote');
                for (const v of new Map([...objs(d.quotes), ...objs(o(d.rfp).unopened)].map((q) => [str(q.vendorId), str(q.vendorName)]))) {
                    const to = mailTo(d, str(o((await getDoc(`${vendorsPath(ctx.orgId)}/${v[0]}`))?.data.contact).email));
                    if (to) try { await sendSupplierEmail(to, mailSubject(d, `Outcome of ${str(d.number)}`), `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px"><p>Dear ${esc(v[1])},</p><p>${v[0] === win ? 'Your offer is recommended for award. This is not an order yet: wait for the signed purchase order.' : `Thank you for your offer. ${esc(str(o(d.recommendation).vendorName))} is recommended for award.`}</p>${wait ? `<p>No contract is made for ${wait} days, so that you can ask for reasons or complain.</p>` : ''}</div>`); emailed.push(v[1]); } catch { /* the notice still counts as given in writing by the buyer */ }
                }
                return { patch: { awardNotice: { at, by: ctx.uid, byName: nameOfUser(ctx.me), emailed, suppliers: objs(d.quotes).map((q) => str(q.vendorName)) } }, event: 'suppliers told the outcome', note: wait ? `The contract can follow after ${wait} days` : '', label: 'Award notice recorded' };
            })
        ),
    ],

    'POST /api/org/procurement/quotes/reopen': [
        orgRoute('org.procurement.quotes.reopen', 'PRC.quotes.manage', async (ctx) => {
            const reason = reasonOf(ctx.body);
            return change(ctx, ctx.body, 'reopen', true, async (d) => {
                if (str(d.status) !== 'recommended') throw new HttpError(409, 'Only a recommended quotation can be reopened.');
                await needNoRequisition(ctx.orgId, str(ctx.body.id));
                return { patch: { status: 'sourcing', recommendation: null, awardNotice: null, rev: (Number(d.rev) || 0) + 1 }, event: 'reopened', note: reason, label: 'Reopened for changes' };
            });
        }),
    ],

    'POST /api/org/procurement/quotes/cancel': [
        orgRoute('org.procurement.quotes.cancel', 'PRC.quotes.manage', async (ctx) => {
            const reason = reasonOf(ctx.body);
            let requirement = '';
            const out = await change(ctx, ctx.body, 'cancel', true, async (d) => {
                if (!OPEN.includes(str(d.status))) throw new HttpError(409, 'This quotation is already closed.');
                await needNoRequisition(ctx.orgId, str(ctx.body.id));
                requirement = str(d.requirementId);
                return { patch: { status: 'cancelled', cancelReason: reason }, event: 'cancelled', note: reason, label: 'Cancelled' };
            });
            await settle(ctx.orgId, str(ctx.org.data.currencyCode), [requirement]);
            return out;
        }),
    ],

    // Evaluation metrics (weights, what to do when data is missing, and the order of vendor classes).
    'POST /api/org/procurement/evaluation/get': [
        orgRoute('org.procurement.evaluation.get', null, async (ctx) => {
            requireProcurement(ctx);
            if (!(canView(ctx) || can(ctx, 'PRC.setup.view') || can(ctx, 'PRC.authority.manage'))) throw new HttpError(403, 'You do not have permission to view the evaluation metrics.');
            const [cfg, classes] = await Promise.all([evaluationConfig(ctx.orgId), metaList('vendorClasses')]);
            return { config: cfg, classes: classes.map((c) => ({ code: c.code, label: c.label })), canManage: can(ctx, 'PRC.authority.manage') };
        }),
    ],

    'POST /api/org/procurement/evaluation/save': [
        orgRoute('org.procurement.evaluation.save', 'PRC.authority.manage', async (ctx) => {
            requireProcurement(ctx);
            const reason = reasonOf(ctx.body);
            const given = new Map(objs(ctx.body.criteria).map((c): [string, Obj] => [str(c.code), c]));
            const criteria = DEFAULT_CRITERIA.map((d): Criterion => {
                const g = given.get(d.code);
                if (!g) throw new HttpError(400, `The metric ${d.label} is missing.`);
                const weight = Number(g.weight);
                if (!Number.isInteger(weight) || weight < 0 || weight > 100) throw new HttpError(400, `${d.label}: the weight must be a whole number from 0 to 100.`);
                return { ...d, enabled: g.enabled !== false, weight, whenMissing: str(g.whenMissing) === 'zero' ? 'zero' : 'skip' };
            });
            const on = criteria.filter((c) => c.enabled);
            if (!criteria.find((c) => c.code === 'price')?.enabled) throw new HttpError(400, 'Price must stay on.');
            if (on.reduce((s, c) => s + c.weight, 0) !== 100) throw new HttpError(400, `The weights of the metrics that are on must add up to 100. They add up to ${on.reduce((s, c) => s + c.weight, 0)}.`);
            const classes = await metaList('vendorClasses');
            const order = (Array.isArray(ctx.body.classOrder) ? (ctx.body.classOrder as unknown[]).map(str) : []).filter((x, i, a) => a.indexOf(x) === i);
            if (order.some((c) => !classes.some((x) => x.code === c))) throw new HttpError(400, 'A vendor class in the order does not exist.');
            const current = await evaluationConfig(ctx.orgId);
            if (Number(ctx.body.expectedVersion) !== current.version) throw new HttpError(409, 'Someone else changed the evaluation metrics. Reload and apply your changes again.');
            if (JSON.stringify({ c: criteria, o: order }) === JSON.stringify({ c: current.criteria, o: current.classOrder }) && current.version > 0) throw new HttpError(400, 'Nothing has changed.');
            const version = current.version + 1;
            const data = { criteria: criteria.map((c) => ({ code: c.code, enabled: c.enabled, weight: c.weight, whenMissing: c.whenMissing })), classOrder: order, version, updatedAt: nowIso(), updatedBy: ctx.uid };
            await writeDoc(`${evalPath(ctx.orgId)}/versions/${version}`, { ...data, reason }, { exists: false });
            await writeDoc(evalPath(ctx.orgId), data);
            await record(ctx, 'org.procurement.evaluation.save', 'Evaluation metrics', `Version ${version}: ${on.map((c) => `${c.label} ${c.weight}`).join(', ')}. Reason: ${reason}`.slice(0, 400));
            return { ok: true, version };
        }),
    ],

};

void KIND_LABEL;
void LINE_KINDS;
export type { LineKind };
