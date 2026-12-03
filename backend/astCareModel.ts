// ---------------------------------------------------------------------------
// Asset care and value: pure rules (no database). Record validation, the management carrying amount (book value),
// valuation approaches (IVS 105: cost, market and income), IAS 36 impairment test, revenue contribution by criticality
// and the maintenance and reliability view of one asset.
// ---------------------------------------------------------------------------
import { SPEC, isReactive, type CareListKey, type CareSettings, type FieldSpec, type RecordSpec } from './astCareSpec';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as Obj[] : []);
const s = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const num = (v: unknown) => (v === '' || v === null || v === undefined ? NaN : Number(v));
export const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (d: string) => DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
/** Years between two ISO dates (fractional). */
export const yearsBetween = (a: string, b: string) => (Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / (365.25 * 86_400_000);

export interface ListItem { code: string; label: string; category: string; description: string; color: string; selectable: boolean }
export type CareLists = Record<CareListKey, ListItem[]>;
export interface Lookups { lists: CareLists; users: Map<string, string>; today: string }

// ----- Field and record validation -----

export function cleanField(f: FieldSpec, v: unknown, lk: Lookups): unknown {
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
    if (empty) {
        if (f.required) throw new Error(`${f.label} is required.`);
        return f.kind === 'bool' ? false : f.kind === 'multi' ? [] : '';
    }
    switch (f.kind) {
        case 'text': case 'long': {
            const t = s(v).trim();
            if (f.required && t.length < (f.min ?? 1)) throw new Error(`${f.label}: at least ${f.min ?? 1} characters.`);
            if (t.length > (f.max ?? (f.kind === 'long' ? 4000 : 200))) throw new Error(`${f.label}: at most ${f.max ?? 200} characters.`);
            return t;
        }
        case 'money': case 'num': case 'pct': {
            const n = num(v);
            if (!Number.isFinite(n)) throw new Error(`${f.label}: enter a number.`);
            if (!f.signed && n < 0) throw new Error(`${f.label} cannot be negative.`);
            if (f.min !== undefined && n < f.min) throw new Error(`${f.label}: at least ${f.min}.`);
            if (f.max !== undefined && n > f.max) throw new Error(`${f.label}: at most ${f.max}.`);
            if (f.kind === 'money' && n > 1e13) throw new Error(`${f.label} is too large.`);
            return f.kind === 'money' ? r2(n) : Math.round(n * 1000) / 1000;
        }
        case 'date': {
            const d = s(v).slice(0, 10);
            if (!validDate(d)) throw new Error(`${f.label}: choose a date.`);
            return d;
        }
        case 'list': {
            const code = s(v);
            const item = (lk.lists[f.list!] ?? []).find((x) => x.code === code);
            if (!item || !item.selectable) throw new Error(`${f.label}: choose from the list.`);
            return code;
        }
        case 'multi': {
            const arr = Array.isArray(v) ? [...new Set(v.map(s))] : [s(v)];
            const ok = new Set((lk.lists[f.list!] ?? []).filter((x) => x.selectable).map((x) => x.code));
            if (arr.length > 20 || arr.some((c) => !ok.has(c))) throw new Error(`${f.label}: choose from the list.`);
            return arr;
        }
        case 'choice': {
            const c = s(v);
            if (!(f.choices ?? []).some(([k]) => k === c)) throw new Error(`${f.label}: choose an option.`);
            return c;
        }
        case 'bool': {
            if (typeof v !== 'boolean') throw new Error(`${f.label}: answer yes or no.`);
            if (f.mustBeTrue && v !== true) throw new Error(`Confirm: ${f.label}.`);
            return v;
        }
        case 'user': {
            const id = s(v);
            if (!lk.users.has(id)) throw new Error(`${f.label}: choose an active user of the organization.`);
            return id;
        }
        default: return s(v);
    }
}

const TEMPORARY_CUSTODY = ['ACT-002', 'ACT-003', 'ACT-005'];
const POOR_GRADES = ['ACG-004', 'ACG-005'];
export const gradeOf = (code: string) => { const m = /^ACG-00([1-5])$/.exec(code); return m ? Number(m[1]) : null; };

/** Cleans the form fields of a record and applies the rules that tie fields together. */
export function cleanRecord(spec: RecordSpec, raw: unknown, lk: Lookups): Obj {
    const r = o(raw);
    const out: Obj = {};
    for (const f of spec.fields) out[f.key] = cleanField(f, r[f.key], lk);
    const future = (k: string) => s(out[k]) && s(out[k]) > lk.today;
    if (spec.type === 'custody') {
        if (TEMPORARY_CUSTODY.includes(s(out.custodyType)) && !s(out.until)) throw new Error('A temporary assignment, loan or third-party custody needs an expected return date.');
        if (s(out.until) && s(out.until) < s(out.from)) throw new Error('The return date cannot be before the start of custody.');
    }
    if (spec.type === 'condition') {
        if (future('date')) throw new Error('The inspection date cannot be in the future.');
        if (POOR_GRADES.includes(s(out.grade)) && s(out.evidence).length < 3) throw new Error('Grades 4 and 5 need evidence: a report, photo set or document number.');
    }
    if (spec.type === 'modification') {
        const tests = ['increasesCapacity', 'improvesQuality', 'extendsLife', 'reducesCost', 'replacesComponent'].filter((k) => out[k] === true);
        if (out.treatment === 'capitalise' && !tests.length) throw new Error('Capitalise only when the work meets at least one test: more capacity, better quality, longer life, lower operating cost or a significant component replaced (IAS 16.7, 16.13). Otherwise expense it.');
        if (out.extendsLife === true && !(Number(out.lifeAdded) > 0)) throw new Error('Give the years of useful life added.');
        if (s(out.plannedStart) && s(out.plannedEnd) && s(out.plannedEnd) < s(out.plannedStart)) throw new Error('Planned completion cannot be before the start.');
    }
    if (spec.type === 'basis' && future('inService')) throw new Error('The in-service date cannot be in the future.');
    if (spec.type === 'valuation') {
        if (future('valuationDate')) throw new Error('The valuation date cannot be in the future.');
        if (s(out.inspectionDate) && s(out.inspectionDate) > s(out.valuationDate)) throw new Error('The inspection cannot be after the valuation date.');
        if (s(out.inspection) !== 'AIT-003' && !s(out.inspectionDate)) throw new Error('Give the inspection date.');
    }
    if (spec.type === 'impairment' && future('assessmentDate')) throw new Error('The assessment date cannot be in the future.');
    if (spec.type === 'decommission') {
        const h = out.hazards as string[];
        if (h.includes('AHZ-009') && h.length > 1) throw new Error('"None identified" cannot be combined with other hazards.');
        if (s(out.successor) && !/^AST-\d{6}$/.test(s(out.successor))) throw new Error('The replacement asset tag looks like AST-000123.');
    }
    if (spec.type === 'held_for_sale') {
        if (future('classificationDate')) throw new Error('The classification date cannot be in the future.');
        const limit = new Date(`${s(out.classificationDate)}T00:00:00Z`); limit.setUTCFullYear(limit.getUTCFullYear() + 1);
        if (s(out.expectedSaleDate) < s(out.classificationDate) || s(out.expectedSaleDate) > limit.toISOString().slice(0, 10)) throw new Error('The sale must be expected within one year of classification (IFRS 5.8).');
        if (Number(out.costsToSell) > Number(out.fairValue)) throw new Error('Costs to sell cannot exceed the fair value.');
    }
    if (spec.type === 'disposal' && Number(out.costsOfDisposal) > 0 && Number(out.costsOfDisposal) > Number(out.estimatedProceeds) * 10 + 1e6) throw new Error('Check the costs of disposal.');
    return out;
}

// ----- Book value (management carrying amount, IAS 16 cost or revaluation model) -----

export interface Basis { cost: number; inService: string; life: number; residualPct: number; method: 'straight_line' | 'reducing_balance'; source: string; code?: string }
export type ValueEvent =
    | { kind: 'addition'; date: string; amount: number; lifeAdded: number; ref: string }
    | { kind: 'impairment'; date: string; amount: number; ref: string }
    | { kind: 'reversal'; date: string; amount: number; ref: string }
    | { kind: 'revaluation'; date: string; amount: number; ref: string }
    | { kind: 'life'; date: string; remaining: number; ref: string }
    | { kind: 'extend'; date: string; years: number; ref: string }
    /** IFRS 5: classified as held for sale (no more depreciation), written down to fair value less costs to sell. */
    | { kind: 'hfs'; date: string; amount: number; ref: string }
    /** IFRS 5.19–5.21: later fair value less costs to sell; gains only up to earlier losses. */
    | { kind: 'hfs_remeasure'; date: string; amount: number; ref: string }
    /** IFRS 5.27: no longer held for sale; the lower of the depreciated pre-classification amount and the recoverable amount. */
    | { kind: 'hfs_end'; date: string; amount: number; ref: string }
    /** Not seen at a posted count: the whole carrying amount is provided for (no count, no verification: treated as not existing). */
    | { kind: 'missing'; date: string; ref: string }
    /** Seen again at a later posted count: the provision is released to what the carrying amount would have been. */
    | { kind: 'found'; date: string; ref: string };
export interface YearRow { year: number; opening: number; additions: number; depreciation: number; impairment: number; revaluation: number; closing: number }
export interface BookValue {
    cost: number; additions: number; grossCost: number; accumulatedDepreciation: number; accumulatedImpairment: number; revaluation: number; carrying: number;
    /** Carrying amount had no impairment been recognised (cap on reversals, IAS 36.117). */
    carryingNoImpairment: number; residual: number; usefulLife: number; remainingLife: number; age: number; annualDepreciation: number; consumedPct: number;
    schedule: YearRow[]; additionsList: Array<{ date: string; amount: number; lifeAtAddition: number; ref: string }>;
    /** Held for sale since this date (IFRS 5): not depreciated. */
    heldForSaleSince: string;
    /** Provision for an asset not seen at a count (net of it, the carrying amount is nil) and since when. */
    provision: number; provisionSince: string;
}

/** Runs depreciation from the in-service date to `asOf`, applying additions, impairments, reversals, revaluations and
 *  changes in remaining life prospectively (IAS 8 change in estimate). */
export function bookValue(b: Basis, events: ValueEvent[], asOf: string): BookValue {
    const start = b.inService.slice(0, 10), end = asOf.slice(0, 10);
    let ca = b.cost, shadow = b.cost, remaining = b.life, residual = (b.cost * b.residualPct) / 100;
    let accDep = 0, accImp = 0, reval = 0, additions = 0, usefulLife = b.life;
    let hfs: null | { since: string; ca: number; remaining: number } = null;
    let prov: null | { since: string; ca: number; remaining: number } = null;
    const ddbRate = b.method === 'reducing_balance' ? Math.min(1, 2 / Math.max(0.5, b.life)) : 0;
    const rows = new Map<number, YearRow>();
    const row = (y: number) => { let r = rows.get(y); if (!r) { r = { year: y, opening: 0, additions: 0, depreciation: 0, impairment: 0, revaluation: 0, closing: 0 }; rows.set(y, r); } return r; };
    const list: BookValue['additionsList'] = [];
    let t = start;
    const run = (to: string) => {
        // Depreciate year slice by year slice so the schedule is split by calendar year.
        while (t < to) {
            const yEnd = `${Number(t.slice(0, 4)) + 1}-01-01`;
            const stop = yEnd < to ? yEnd : to;
            const dt = Math.max(0, yearsBetween(t, stop));
            if (dt > 0 && remaining > 0 && !hfs && !prov) {
                const dep = (x: number) => ddbRate ? Math.max(0, Math.min(x - residual, x * (1 - (1 - ddbRate) ** dt))) : Math.max(0, Math.min(x - residual, ((x - residual) * dt) / remaining));
                const d = dep(ca), ds = dep(shadow);
                ca -= d; shadow -= ds; accDep += d;
                row(Number(t.slice(0, 4))).depreciation += d;
                remaining = Math.max(0, remaining - dt);
            }
            t = stop;
        }
    };
    const evs = [...events].filter((e) => e.date >= start && e.date <= end).sort((a, b2) => a.date.localeCompare(b2.date));
    for (const e of evs) {
        run(e.date);
        const r = row(Number(e.date.slice(0, 4)));
        if (e.kind === 'addition') {
            ca += e.amount; shadow += e.amount; additions += e.amount; remaining += e.lifeAdded; usefulLife += e.lifeAdded; r.additions += e.amount;
            list.push({ date: e.date, amount: e.amount, lifeAtAddition: remaining, ref: e.ref });
        } else if (e.kind === 'impairment') {
            const a = Math.min(e.amount, ca); ca -= a; accImp += a; r.impairment += a;
        } else if (e.kind === 'reversal') {
            const a = Math.max(0, Math.min(e.amount, shadow - ca, accImp)); ca += a; accImp -= a; r.impairment -= a;
        } else if (e.kind === 'revaluation') {
            const delta = e.amount - ca; reval += delta; r.revaluation += delta; ca = e.amount; shadow = e.amount + accImp; residual = (e.amount * b.residualPct) / 100;
        } else if (e.kind === 'life') {
            usefulLife = r2(usefulLife - remaining + e.remaining); remaining = e.remaining;
        } else if (e.kind === 'extend') {
            remaining += e.years; usefulLife += e.years;
        } else if (e.kind === 'hfs' && !hfs) {
            hfs = { since: e.date, ca, remaining };
            const loss = Math.max(0, ca - e.amount); ca -= loss; accImp += loss; r.impairment += loss;
        } else if (e.kind === 'hfs_remeasure' && hfs) {
            if (e.amount < ca) { const loss = ca - e.amount; ca -= loss; accImp += loss; r.impairment += loss; }
            else { const gain = Math.min(e.amount - ca, accImp); ca += gain; accImp -= gain; r.impairment -= gain; }
        } else if (e.kind === 'hfs_end' && hfs) {
            const dt = Math.max(0, yearsBetween(hfs.since, e.date));
            const wouldBe = hfs.remaining > 0 ? Math.max(residual, hfs.ca - ((hfs.ca - residual) * Math.min(dt, hfs.remaining)) / hfs.remaining) : hfs.ca;
            // Catch-up depreciation for the time held, then the difference to the new amount as impairment or its reversal.
            const next = Math.min(wouldBe, e.amount), dep = Math.max(0, hfs.ca - wouldBe), adj = ca - dep - next;
            accDep += dep; r.depreciation += dep;
            if (adj >= 0) { accImp += adj; r.impairment += adj; } else { const back = Math.min(-adj, accImp); accImp -= back; r.impairment += adj; }
            ca = next; remaining = Math.max(0, hfs.remaining - dt); hfs = null;
        } else if (e.kind === 'missing' && !prov && !hfs && ca > 0) {
            prov = { since: e.date, ca, remaining };
            r.impairment += ca; ca = 0;
        } else if (e.kind === 'found' && prov) {
            const dt = Math.max(0, yearsBetween(prov.since, e.date));
            const wouldBe = prov.remaining > 0 ? Math.max(Math.min(residual, prov.ca), prov.ca - ((prov.ca - Math.min(residual, prov.ca)) * Math.min(dt, prov.remaining)) / prov.remaining) : prov.ca;
            // Depreciation for the time it was provided for, then the provision released.
            const dep = Math.max(0, prov.ca - wouldBe);
            accDep += dep; shadow -= dep; r.depreciation += dep; r.impairment -= prov.ca;
            ca = wouldBe; remaining = Math.max(0, prov.remaining - dt); prov = null;
        }
    }
    if (start <= end) run(end);
    // Opening and closing per year.
    const years = [...rows.keys()].concat(start <= end ? [Number(start.slice(0, 4)), Number(end.slice(0, 4))] : []);
    const first = Math.min(...years), last = Math.max(...years);
    let open = b.cost;
    const schedule: YearRow[] = [];
    for (let y = first; Number.isFinite(y) && y <= last; y++) {
        const r = rows.get(y) ?? { year: y, opening: 0, additions: 0, depreciation: 0, impairment: 0, revaluation: 0, closing: 0 };
        r.opening = r2(open);
        r.closing = r2(open + r.additions - r.depreciation - r.impairment + r.revaluation);
        open = r.closing;
        schedule.push({ ...r, additions: r2(r.additions), depreciation: r2(r.depreciation), impairment: r2(r.impairment), revaluation: r2(r.revaluation) });
    }
    const age = Math.max(0, yearsBetween(start, end));
    const gross = b.cost + additions;
    const annual = remaining > 0 && !hfs && !prov ? (ddbRate ? ca * ddbRate : (ca - residual) / remaining) : 0;
    return {
        cost: r2(b.cost), additions: r2(additions), grossCost: r2(gross), accumulatedDepreciation: r2(accDep), accumulatedImpairment: r2(accImp), revaluation: r2(reval), carrying: r2(Math.max(0, ca)),
        carryingNoImpairment: r2(Math.max(0, shadow)), residual: r2(residual), usefulLife: r2(usefulLife), remainingLife: r2(remaining), age: r2(age), annualDepreciation: r2(Math.max(0, annual)),
        consumedPct: gross > 0 ? r2(100 - (Math.max(0, ca) / gross) * 100) : 0, schedule, additionsList: list.map((x) => ({ ...x, amount: r2(x.amount), lifeAtAddition: r2(x.lifeAtAddition) })),
        heldForSaleSince: hfs ? (hfs as { since: string }).since : '',
        provision: prov ? r2((prov as { ca: number }).ca) : 0, provisionSince: prov ? (prov as { since: string }).since : '',
    };
}

// ----- Valuation (IVS 105) -----

export interface Comparable { description: string; source: string; date: string; price: number; ageAdjPct: number; conditionAdjPct: number; capacityAdjPct: number; marketAdjPct: number }
export interface ValuationInputs {
    cost: { use: boolean; rcnMethod: 'index' | 'quote' | 'unit'; originalCost: number | null; baseIndex: number | null; currentIndex: number | null; quote: number | null; unitCost: number | null; units: number | null; onCostPct: number;
        physicalMethod: 'age_life' | 'condition' | 'observed'; effectiveAge: number | null; totalLife: number | null; observedPct: number | null;
        functionalMethod: 'pct' | 'excess_opex'; functionalPct: number; excessOpex: number; economicMethod: 'pct' | 'utilisation'; economicPct: number; utilisationPct: number | null; includeAdditions: boolean; note: string };
    market: { use: boolean; comps: Comparable[] };
    income: { use: boolean; revenueSource: 'ledger' | 'entered'; annualRevenue: number | null; marginPct: number; annualMaintenance: number | null; otherCosts: number; growthPct: number; discountRatePct: number | null; years: number | null; terminalValue: number };
    weights: { cost: number; market: number; income: number };
    costsToSellPct: number | null;
}
export interface ValuationContext {
    valuationDate: string; originalCost: number; grossCost: number; carrying: number; age: number; usefulLife: number; remainingLife: number; conditionGrade: number | null;
    additions: Array<{ date: string; amount: number; lifeAtAddition: number }>; revenueContribution: number | null; avgMaintenance: number | null; settings: CareSettings;
    previous: { code: string; concluded: number; date: string } | null;
}

const n0 = (v: unknown) => { const x = num(v); return Number.isFinite(x) ? x : 0; };
const nOrNull = (v: unknown) => { const x = num(v); return Number.isFinite(x) ? x : null; };
const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(s(v) as T) ? (s(v) as T) : d);

export function cleanValuationInputs(raw: unknown): ValuationInputs {
    const r = o(raw), c = o(r.cost), m = o(r.market), i = o(r.income), w = o(r.weights);
    const pct = (v: unknown, label: string, lo = 0, hi = 100) => { const x = n0(v); if (x < lo || x > hi) throw new Error(`${label} must be between ${lo}% and ${hi}%.`); return x; };
    const pos = (v: unknown, label: string) => { const x = nOrNull(v); if (x !== null && (x < 0 || x > 1e13)) throw new Error(`${label} must be zero or more.`); return x; };
    const comps = objs(m.comps).slice(0, 8).map((x, k) => {
        const price = n0(x.price);
        if (!(price > 0)) throw new Error(`Comparable ${k + 1}: enter the price.`);
        if (s(x.description).trim().length < 5) throw new Error(`Comparable ${k + 1}: describe the asset (make, model, year, condition).`);
        if (s(x.source).trim().length < 3) throw new Error(`Comparable ${k + 1}: give the source (dealer quote, auction result, listing).`);
        const adj = (v: unknown, l: string) => pct(v, `Comparable ${k + 1} ${l} adjustment`, -75, 75);
        return { description: s(x.description).trim().slice(0, 160), source: s(x.source).trim().slice(0, 160), date: validDate(s(x.date)) ? s(x.date) : '', price: r2(price),
            ageAdjPct: adj(x.ageAdjPct, 'age'), conditionAdjPct: adj(x.conditionAdjPct, 'condition'), capacityAdjPct: adj(x.capacityAdjPct, 'capacity'), marketAdjPct: adj(x.marketAdjPct, 'market or time') };
    });
    const out: ValuationInputs = {
        cost: { use: c.use === true, rcnMethod: pick(c.rcnMethod, ['index', 'quote', 'unit'] as const, 'index'), originalCost: pos(c.originalCost, 'Original cost'), baseIndex: pos(c.baseIndex, 'Base index'), currentIndex: pos(c.currentIndex, 'Current index'),
            quote: pos(c.quote, 'Replacement quotation'), unitCost: pos(c.unitCost, 'Unit cost'), units: pos(c.units, 'Units of capacity'), onCostPct: pct(c.onCostPct, 'Installation and on-costs', 0, 200),
            physicalMethod: pick(c.physicalMethod, ['age_life', 'condition', 'observed'] as const, 'age_life'), effectiveAge: pos(c.effectiveAge, 'Effective age'), totalLife: pos(c.totalLife, 'Total economic life'), observedPct: c.observedPct === '' || c.observedPct === undefined || c.observedPct === null ? null : pct(c.observedPct, 'Observed physical deterioration'),
            functionalMethod: pick(c.functionalMethod, ['pct', 'excess_opex'] as const, 'pct'), functionalPct: pct(c.functionalPct, 'Functional obsolescence'), excessOpex: n0(pos(c.excessOpex, 'Excess operating cost')),
            economicMethod: pick(c.economicMethod, ['pct', 'utilisation'] as const, 'pct'), economicPct: pct(c.economicPct, 'Economic obsolescence'), utilisationPct: c.utilisationPct === '' || c.utilisationPct === undefined || c.utilisationPct === null ? null : pct(c.utilisationPct, 'Utilisation', 0, 100),
            includeAdditions: c.includeAdditions !== false, note: s(c.note).trim().slice(0, 2000) },
        market: { use: m.use === true, comps },
        income: { use: i.use === true, revenueSource: pick(i.revenueSource, ['ledger', 'entered'] as const, 'ledger'), annualRevenue: pos(i.annualRevenue, 'Annual revenue'), marginPct: pct(i.marginPct, 'Margin', -100, 100), annualMaintenance: pos(i.annualMaintenance, 'Annual maintenance cost'),
            otherCosts: n0(pos(i.otherCosts, 'Other annual costs')), growthPct: pct(i.growthPct, 'Growth', -20, 10), discountRatePct: i.discountRatePct === '' || i.discountRatePct === undefined || i.discountRatePct === null ? null : pct(i.discountRatePct, 'Discount rate', 1, 50),
            years: i.years === '' || i.years === undefined || i.years === null ? null : clamp(Math.round(n0(i.years)), 1, 40), terminalValue: n0(pos(i.terminalValue, 'Terminal value')) },
        weights: { cost: pct(w.cost, 'Cost approach weight'), market: pct(w.market, 'Market approach weight'), income: pct(w.income, 'Income approach weight') },
        costsToSellPct: r.costsToSellPct === '' || r.costsToSellPct === undefined || r.costsToSellPct === null ? null : pct(r.costsToSellPct, 'Costs to sell', 0, 50),
    };
    return out;
}

const annuity = (ratePct: number, years: number) => { const r = ratePct / 100; return years <= 0 ? 0 : r === 0 ? years : (1 - (1 + r) ** -years) / r; };
const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

export interface ValuationResult {
    cost: null | { rcn: number; onCost: number; rcnTotal: number; physicalPct: number; functionalPct: number; economicPct: number; excessOpexPv: number; additionsDrc: number; drc: number; effectiveAge: number; totalLife: number; method: string };
    market: null | { adjusted: number[]; median: number; mean: number; min: number; max: number; spreadPct: number; indicated: number };
    income: null | { revenue: number; flows: Array<{ year: number; cashFlow: number; pv: number }>; terminalPv: number; indicated: number; rate: number; years: number };
    weights: { cost: number; market: number; income: number }; concluded: number; costsToSellPct: number; fvlcd: number; hierarchy: 'Level 2' | 'Level 3';
    vsOriginal: { amount: number; pct: number | null }; vsCarrying: { amount: number; pct: number | null }; vsPrevious: null | { code: string; amount: number; pct: number | null; date: string };
    revenueContribution: number | null; valueToRevenue: number | null; warnings: string[];
}

/** The three IVS 105 approaches and their reconciliation into a concluded value. Throws on inputs that cannot support a value. */
export function valuationCalc(inp: ValuationInputs, cx: ValuationContext): ValuationResult {
    const st = cx.settings, warnings: string[] = [];
    if (!inp.cost.use && !inp.market.use && !inp.income.use) throw new Error('Use at least one valuation approach (cost, market or income).');
    let cost: ValuationResult['cost'] = null, market: ValuationResult['market'] = null, income: ValuationResult['income'] = null;
    if (inp.cost.use) {
        const c = inp.cost;
        const original = c.originalCost ?? cx.originalCost;
        let rcn = 0;
        if (c.rcnMethod === 'index') {
            if (!(original > 0)) throw new Error('Cost approach: the original cost is needed to index it to today.');
            if (!(Number(c.baseIndex) > 0) || !(Number(c.currentIndex) > 0)) throw new Error('Cost approach: give the cost index at acquisition and today (for example a producer price index for the equipment type).');
            rcn = original * Number(c.currentIndex) / Number(c.baseIndex);
        } else if (c.rcnMethod === 'quote') {
            if (!(Number(c.quote) > 0)) throw new Error('Cost approach: enter the quotation for a modern equivalent asset.');
            rcn = Number(c.quote);
        } else {
            if (!(Number(c.unitCost) > 0) || !(Number(c.units) > 0)) throw new Error('Cost approach: enter the cost per unit of capacity and the capacity.');
            rcn = Number(c.unitCost) * Number(c.units);
        }
        const onCost = (rcn * c.onCostPct) / 100, rcnTotal = rcn + onCost;
        const effectiveAge = c.effectiveAge ?? cx.age, totalLife = c.totalLife ?? cx.usefulLife;
        let phys = 0;
        if (c.physicalMethod === 'age_life') { if (!(totalLife > 0)) throw new Error('Cost approach: the total economic life is needed for the age-life method.'); phys = (100 * effectiveAge) / totalLife; }
        else if (c.physicalMethod === 'condition') { if (!cx.conditionGrade) throw new Error('Cost approach: there is no approved condition assessment; use the age-life or observed method.'); phys = st.conditionCurve[cx.conditionGrade - 1]; }
        else { if (c.observedPct === null) throw new Error('Cost approach: enter the observed physical deterioration.'); phys = c.observedPct; }
        phys = clamp(phys, 0, 100 - st.floorPct);
        const func = c.functionalMethod === 'pct' ? c.functionalPct : 0;
        const remaining = Math.max(0, totalLife - effectiveAge);
        const excessOpexPv = c.functionalMethod === 'excess_opex' ? c.excessOpex * annuity(st.discountRatePct, remaining) : 0;
        const econ = c.economicMethod === 'pct' ? c.economicPct : c.utilisationPct === null ? 0 : clamp(100 * (1 - (c.utilisationPct / 100) ** st.scaleFactor), 0, 100);
        const additionsDrc = c.includeAdditions && c.rcnMethod === 'index' ? cx.additions.reduce((a, x) => a + x.amount * Number(c.currentIndex) / Number(c.baseIndex) * Math.max(0, 1 - yearsBetween(x.date, cx.valuationDate) / Math.max(0.5, x.lifeAtAddition)), 0) : 0;
        const drc = Math.max(0, rcnTotal * (1 - phys / 100) * (1 - func / 100) * (1 - econ / 100) - excessOpexPv + additionsDrc);
        if (c.rcnMethod !== 'index' && cx.additions.length) warnings.push('Capital additions are assumed to be part of the modern equivalent asset quoted; they are not added again.');
        cost = { rcn: r2(rcn), onCost: r2(onCost), rcnTotal: r2(rcnTotal), physicalPct: r2(phys), functionalPct: r2(func), economicPct: r2(econ), excessOpexPv: r2(excessOpexPv), additionsDrc: r2(additionsDrc), drc: r2(drc), effectiveAge: r2(effectiveAge), totalLife: r2(totalLife), method: c.rcnMethod };
    }
    if (inp.market.use) {
        if (inp.market.comps.length < 2) throw new Error('Market approach: give at least two comparable sales or offers (IVS 105.30).');
        const adjusted = inp.market.comps.map((x) => r2(x.price * (1 + (x.ageAdjPct + x.conditionAdjPct + x.capacityAdjPct + x.marketAdjPct) / 100)));
        if (adjusted.some((x) => x <= 0)) throw new Error('Market approach: the adjustments leave a comparable at zero or below.');
        const mean = adjusted.reduce((a, x) => a + x, 0) / adjusted.length, med = median(adjusted), min = Math.min(...adjusted), max = Math.max(...adjusted);
        const spread = med > 0 ? (100 * (max - min)) / med : 0;
        if (spread > 50) warnings.push(`Market approach: comparables spread ${Math.round(spread)}% around the median; check the adjustments or give the approach less weight.`);
        if (inp.market.comps.some((x) => Math.abs(x.ageAdjPct + x.conditionAdjPct + x.capacityAdjPct + x.marketAdjPct) > 40)) warnings.push('Market approach: a comparable is adjusted by more than 40% in total; it may not be comparable.');
        market = { adjusted, median: r2(med), mean: r2(mean), min: r2(min), max: r2(max), spreadPct: r2(spread), indicated: r2(med) };
    }
    if (inp.income.use) {
        const i = inp.income;
        const revenue = i.revenueSource === 'ledger' ? cx.revenueContribution : i.annualRevenue;
        if (!(Number(revenue) > 0)) throw new Error(i.revenueSource === 'ledger' ? 'Income approach: no revenue is posted to the cost center in the last twelve months; enter the revenue attributable to the asset.' : 'Income approach: enter the annual revenue attributable to the asset.');
        const rate = i.discountRatePct ?? st.discountRatePct;
        const years = i.years ?? Math.max(1, Math.round(cx.remainingLife));
        const maint = i.annualMaintenance ?? cx.avgMaintenance ?? 0;
        const flows: Array<{ year: number; cashFlow: number; pv: number }> = [];
        let pv = 0;
        for (let t = 1; t <= years; t++) {
            const cf = Number(revenue) * (1 + i.growthPct / 100) ** (t - 1) * (i.marginPct / 100) - maint - i.otherCosts;
            const p = cf / (1 + rate / 100) ** t;
            pv += p; flows.push({ year: t, cashFlow: r2(cf), pv: r2(p) });
        }
        const terminalPv = i.terminalValue / (1 + rate / 100) ** years;
        const indicated = Math.max(0, pv + terminalPv);
        if (pv < 0) warnings.push('Income approach: the cash flows are negative; the asset does not earn its keep on these assumptions.');
        warnings.push('Income approach: an individual item of plant rarely has its own cash flows (IVS 300); use it as a cross-check unless the asset earns identifiable income.');
        income = { revenue: r2(Number(revenue)), flows, terminalPv: r2(terminalPv), indicated: r2(indicated), rate, years };
    }
    const w = { cost: cost ? inp.weights.cost : 0, market: market ? inp.weights.market : 0, income: income ? inp.weights.income : 0 };
    const total = w.cost + w.market + w.income;
    if (Math.abs(total - 100) > 0.01) throw new Error(`The weights of the approaches used must add up to 100% (now ${r2(total)}%).`);
    const concluded = r2((cost ? cost.drc * w.cost : 0) / 100 + (market ? market.indicated * w.market : 0) / 100 + (income ? income.indicated * w.income : 0) / 100);
    const indications = [cost?.drc, market?.indicated, income?.indicated].filter((x): x is number => typeof x === 'number' && x > 0);
    if (indications.length > 1) { const lo = Math.min(...indications), hi = Math.max(...indications); if (lo > 0 && hi / lo > 1.5) warnings.push('The approaches differ by more than 50%; explain the weighting in the assumptions.'); }
    const cts = inp.costsToSellPct ?? st.costsToSellPct;
    const diff = (a: number, b: number) => ({ amount: r2(a - b), pct: b > 0 ? r2((100 * (a - b)) / b) : null });
    return {
        cost, market, income, weights: w, concluded, costsToSellPct: cts, fvlcd: r2(concluded * (1 - cts / 100)),
        hierarchy: market && w.market >= 50 && inp.market.comps.length >= 3 ? 'Level 2' : 'Level 3',
        vsOriginal: diff(concluded, cx.grossCost || cx.originalCost), vsCarrying: diff(concluded, cx.carrying),
        vsPrevious: cx.previous ? { code: cx.previous.code, date: cx.previous.date, ...diff(concluded, cx.previous.concluded) } : null,
        revenueContribution: cx.revenueContribution, valueToRevenue: cx.revenueContribution && cx.revenueContribution > 0 ? r2(concluded / cx.revenueContribution) : null, warnings,
    };
}

/** When the next valuation is due and why (IAS 16.34: frequency depends on how much fair values move). */
export function revaluationStatus(last: { date: string; code: string; concluded: number; carryingAtValuation: number } | null, cx: { today: string; settings: CareSettings; carryingNow: number; changesSince: string[] }) {
    const reasons: string[] = [];
    if (!last) return { due: true, monthsSince: null as number | null, nextDue: cx.today, reasons: ['The asset has never been valued.'] };
    const months = Math.floor(yearsBetween(last.date, cx.today) * 12);
    const next = new Date(`${last.date}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + cx.settings.revaluationMonths);
    const nextDue = next.toISOString().slice(0, 10);
    if (nextDue <= cx.today) reasons.push(`${months} months since the last valuation (cycle ${cx.settings.revaluationMonths} months).`);
    if (last.concluded > 0 && Math.abs(cx.carryingNow - last.concluded) / last.concluded * 100 > cx.settings.significantChangePct && cx.settings.measurement === 'revaluation')
        reasons.push(`The carrying amount differs from the last fair value by more than ${cx.settings.significantChangePct}%.`);
    reasons.push(...cx.changesSince);
    return { due: reasons.length > 0, monthsSince: months, nextDue, reasons };
}

// ----- Revenue contribution by criticality -----

/** Weight of an asset in its cost center's revenue: the operational consequence of losing it (production and throughput,
 *  downtime and financial loss), less the credit for a standby. Falls back to the criticality class. */
export function revenueWeight(ratings: Obj | null, cls: string): { weight: number; basis: 'ratings' | 'class' | 'none' } {
    const r = o(ratings);
    if (Number(r.PRD) >= 1 && Number(r.DTC) >= 1) {
        const red = Number(r.RED) || 5, credit = red === 1 ? 2 : red === 2 ? 1 : 0;
        return { weight: clamp((Number(r.PRD) + Number(r.DTC)) / 2 - credit, 1, 5), basis: 'ratings' };
    }
    const byClass: Record<string, number> = { A: 5, B: 4, C: 2.5, D: 1 };
    return byClass[cls] ? { weight: byClass[cls], basis: 'class' } : { weight: 1, basis: 'none' };
}
export function revenueShare(tag: string, peers: Array<{ tag: string; weight: number }>, revenue: number | null) {
    const total = peers.reduce((a, p) => a + p.weight, 0);
    const mine = peers.find((p) => p.tag === tag)?.weight ?? 0;
    const share = total > 0 ? mine / total : 0;
    return { share: r2(share * 100), contribution: revenue !== null && revenue > 0 ? r2(revenue * share) : null, peers: peers.length, totalWeight: r2(total) };
}

// ----- Impairment (IAS 36) -----

export interface ImpairmentInputs {
    indicators: Record<string, { present: boolean; note: string }>;
    fairValue: { source: 'valuation' | 'manual' | 'none'; amount: number | null; costsOfDisposal: number | null; note: string };
    viu: { use: boolean; flows: number[]; growthPct: number; years: number | null; discountRatePct: number | null; terminalValue: number };
    cgu: { carrying: number | null };
}
export function cleanImpairmentInputs(raw: unknown, indicatorCodes: string[]): ImpairmentInputs {
    const r = o(raw), ind = o(r.indicators), fv = o(r.fairValue), v = o(r.viu), c = o(r.cgu);
    const indicators: ImpairmentInputs['indicators'] = {};
    for (const code of indicatorCodes) {
        const x = o(ind[code]);
        if (typeof x.present !== 'boolean') throw new Error('Answer every impairment indicator yes or no (IAS 36.12).');
        const note = s(x.note).trim().slice(0, 600);
        if (x.present && note.length < 10) throw new Error('Describe the evidence for each indicator that is present (10+ characters).');
        indicators[code] = { present: x.present, note };
    }
    const flows = (Array.isArray(v.flows) ? v.flows : []).slice(0, 5).map((x, k) => { const n = num(x); if (!Number.isFinite(n) || Math.abs(n) > 1e13) throw new Error(`Value in use: year ${k + 1} cash flow is not a number.`); return r2(n); });
    const growth = n0(v.growthPct);
    if (growth > 3 || growth < -30) throw new Error('Value in use: the extrapolation growth rate must be steady or declining (at most 3%, IAS 36.33(c)).');
    const rate = v.discountRatePct === '' || v.discountRatePct === undefined || v.discountRatePct === null ? null : n0(v.discountRatePct);
    if (rate !== null && (rate < 1 || rate > 50)) throw new Error('Value in use: the pre-tax discount rate must be between 1% and 50%.');
    const amount = nOrNull(fv.amount), cod = nOrNull(fv.costsOfDisposal);
    if ((amount !== null && amount < 0) || (cod !== null && cod < 0)) throw new Error('Fair value and costs of disposal cannot be negative.');
    return {
        indicators,
        fairValue: { source: pick(fv.source, ['valuation', 'manual', 'none'] as const, 'none'), amount, costsOfDisposal: cod, note: s(fv.note).trim().slice(0, 600) },
        viu: { use: v.use === true, flows, growthPct: growth, years: v.years === '' || v.years === undefined || v.years === null ? null : clamp(Math.round(n0(v.years)), 1, 40), discountRatePct: rate, terminalValue: Math.max(0, n0(v.terminalValue)) },
        cgu: { carrying: nOrNull(c.carrying) },
    };
}

export interface ImpairmentContext {
    trigger: string; unit: 'asset' | 'cgu'; carrying: number; carryingNoImpairment: number; accumulatedImpairment: number; remainingLife: number; settings: CareSettings;
    valuation: null | { code: string; concluded: number; fvlcd: number; date: string }; cguCarrying: number | null; assetShare: number | null;
}
export type Verdict = 'no_indicator' | 'not_impaired' | 'impaired' | 'reversal' | 'insufficient';
export const VERDICT_TEXT: Record<Verdict, string> = {
    no_indicator: 'No indication of impairment: no test is required (IAS 36.8–36.9).',
    not_impaired: 'Not impaired: the recoverable amount is at or above the carrying amount (IAS 36.19).',
    impaired: 'Impaired: the carrying amount exceeds the recoverable amount; recognise the loss (IAS 36.59).',
    reversal: 'Reversal: the recoverable amount has increased; reverse the earlier loss up to the depreciated cost (IAS 36.114–117).',
    insufficient: 'Cannot conclude: neither fair value less costs of disposal nor value in use could be measured.',
};

function viuOf(v: ImpairmentInputs['viu'], rate: number, years: number, cfFactor = 1) {
    const flows: Array<{ year: number; cashFlow: number; pv: number; extrapolated: boolean }> = [];
    let pv = 0, last = 0;
    for (let t = 1; t <= years; t++) {
        const explicit = t <= v.flows.length;
        const cf = (explicit ? v.flows[t - 1] : last * (1 + v.growthPct / 100)) * (explicit ? cfFactor : 1);
        last = explicit ? v.flows[t - 1] * cfFactor : cf;
        const p = cf / (1 + rate / 100) ** t;
        pv += p; flows.push({ year: t, cashFlow: r2(cf), pv: r2(p), extrapolated: !explicit });
    }
    const terminalPv = v.terminalValue / (1 + rate / 100) ** years;
    return { flows, pv: r2(pv + terminalPv), terminalPv: r2(terminalPv) };
}

export function impairmentCalc(inp: ImpairmentInputs, cx: ImpairmentContext) {
    const present = Object.entries(inp.indicators).filter(([, x]) => x.present).map(([k]) => k);
    const testRequired = present.length > 0 || cx.trigger === 'reversal';
    const base = { indicatorsPresent: present, testRequired, carrying: r2(cx.carrying) };
    if (!testRequired) return { ...base, fvlcd: null, viu: null, recoverable: null, basis: '', headroom: null, headroomPct: null, loss: 0, reversal: 0, decisionAmount: 0, sensitivity: null, verdict: 'no_indicator' as Verdict, verdictText: VERDICT_TEXT.no_indicator, cgu: null };
    // Fair value less costs of disposal (IAS 36.28): from the current approved valuation or a supported manual estimate.
    let fvlcd: number | null = null;
    if (inp.fairValue.source === 'valuation') {
        if (!cx.valuation) throw new Error('There is no approved valuation to take the fair value from. Enter it manually with its source, or value the asset first.');
        fvlcd = inp.fairValue.costsOfDisposal !== null ? r2(cx.valuation.concluded - inp.fairValue.costsOfDisposal) : cx.valuation.fvlcd;
    } else if (inp.fairValue.source === 'manual') {
        if (inp.fairValue.amount === null) throw new Error('Enter the fair value, or choose "cannot be measured".');
        if (inp.fairValue.note.length < 10) throw new Error('Give the source of the fair value (bid, quote, market evidence).');
        fvlcd = r2(inp.fairValue.amount - (inp.fairValue.costsOfDisposal ?? (inp.fairValue.amount * cx.settings.costsToSellPct) / 100));
    }
    const rate = inp.viu.discountRatePct ?? cx.settings.discountRatePct;
    const years = Math.max(1, Math.min(inp.viu.years ?? Math.max(1, Math.round(cx.remainingLife)), 40));
    let viu: ReturnType<typeof viuOf> | null = null;
    if (inp.viu.use) {
        if (!inp.viu.flows.length) throw new Error('Value in use: give the net cash flows of at least the first year (at most five explicit years, IAS 36.33(b)).');
        viu = viuOf(inp.viu, rate, years);
    }
    if (fvlcd === null && !viu) return { ...base, fvlcd, viu, recoverable: null, basis: '', headroom: null, headroomPct: null, loss: 0, reversal: 0, decisionAmount: 0, sensitivity: null, verdict: 'insufficient' as Verdict, verdictText: VERDICT_TEXT.insufficient, cgu: null };
    const recoverable = Math.max(fvlcd ?? -Infinity, viu?.pv ?? -Infinity);
    const basis = viu && viu.pv >= (fvlcd ?? -Infinity) ? 'Value in use' : 'Fair value less costs of disposal';
    let loss = 0, reversal = 0, cgu: null | { carrying: number; recoverable: number; loss: number; share: number; allocated: number; floor: number } = null;
    let carryingTested = cx.carrying;
    if (cx.unit === 'cgu') {
        const cguCarrying = inp.cgu.carrying ?? cx.cguCarrying;
        if (!(Number(cguCarrying) > 0) || cx.assetShare === null) throw new Error('The cost center has no carrying amount to test as a cash-generating unit.');
        if (!viu) throw new Error('A cash-generating unit is tested on the value in use of the whole cost center.');
        carryingTested = Number(cguCarrying);
        const unitRa = Math.max(viu.pv, 0);
        const unitLoss = Math.max(0, carryingTested - unitRa);
        // Pro rata to carrying amounts, never below the asset's own fair value less costs of disposal (IAS 36.104–105).
        const floor = Math.max(0, fvlcd ?? 0);
        const allocated = Math.max(0, Math.min((unitLoss * cx.assetShare) / 100, cx.carrying - floor));
        cgu = { carrying: r2(carryingTested), recoverable: r2(unitRa), loss: r2(unitLoss), share: cx.assetShare, allocated: r2(allocated), floor: r2(floor) };
        loss = allocated;
    } else loss = Math.max(0, cx.carrying - recoverable);
    if (loss === 0 && cx.accumulatedImpairment > 0 && cx.unit === 'asset' && recoverable > cx.carrying) reversal = Math.max(0, Math.min(recoverable, cx.carryingNoImpairment) - cx.carrying, 0);
    reversal = Math.min(reversal, cx.accumulatedImpairment);
    const ra = cx.unit === 'cgu' ? cgu!.recoverable : recoverable;
    const headroom = ra - carryingTested;
    // Sensitivity of value in use to the key assumptions (IAS 36.134(f)).
    let sensitivity: null | { ratePlus1: number; cashMinus10: number; both: number; breakevenRate: number | null } = null;
    if (viu) {
        const plus = viuOf(inp.viu, rate + 1, years).pv, minus = viuOf(inp.viu, rate, years, 0.9).pv, both = viuOf(inp.viu, rate + 1, years, 0.9).pv;
        let breakeven: number | null = null;
        const target = carryingTested;
        if (viu.pv >= target) {
            let lo = rate, hi = 200;
            if (viuOf(inp.viu, hi, years).pv < target) { for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (viuOf(inp.viu, mid, years).pv >= target) lo = mid; else hi = mid; } breakeven = r2(lo); }
        }
        sensitivity = { ratePlus1: plus, cashMinus10: minus, both, breakevenRate: breakeven };
    }
    const verdict: Verdict = loss > 0.005 ? 'impaired' : reversal > 0.005 ? 'reversal' : 'not_impaired';
    return {
        ...base, fvlcd, viu: viu ? { ...viu, rate, years } : null, recoverable: r2(recoverable), basis, headroom: r2(headroom), headroomPct: carryingTested > 0 ? r2((100 * headroom) / carryingTested) : null,
        loss: r2(loss), reversal: r2(reversal), decisionAmount: r2(Math.max(loss, reversal)), sensitivity, verdict, verdictText: VERDICT_TEXT[verdict], cgu,
    };
}

/** Evidence from the records that may point to impairment (shown beside the indicators; the preparer decides). */
export function systemEvidence(x: { grade: number | null; lifecycle: string; lifecycleLabel: string; costByYear: Array<{ year: number; total: number }>; carrying: number; fairValue: number | null; openRetirement: boolean; risePct: number; thisYear: number }) {
    const out: Array<{ code: string; text: string }> = [];
    if (x.grade !== null && x.grade >= 4) out.push({ code: 'AII-005', text: `Approved condition grade ${x.grade} (poor or very poor).` });
    if (['ALS-007', 'ALS-010', 'ALS-011', 'ALS-012'].includes(x.lifecycle) || x.openRetirement) out.push({ code: 'AII-006', text: x.openRetirement ? 'A decommissioning or disposal is open for this asset.' : `Lifecycle status: ${x.lifecycleLabel}.` });
    const prev = x.costByYear.find((r) => r.year === x.thisYear - 2), last = x.costByYear.find((r) => r.year === x.thisYear - 1);
    if (prev && last && prev.total > 0 && ((last.total - prev.total) / prev.total) * 100 > x.risePct) out.push({ code: 'AII-008', text: `Maintenance cost rose ${Math.round(((last.total - prev.total) / prev.total) * 100)}% from ${x.thisYear - 2} to ${x.thisYear - 1}.` });
    if (x.fairValue !== null && x.fairValue < x.carrying) out.push({ code: 'AII-001', text: `The current valuation (${x.fairValue}) is below the carrying amount (${x.carrying}).` });
    return out;
}

// ----- Held for sale (IFRS 5) -----

/** Measurement at classification and now: the lower of carrying amount and fair value less costs to sell (IFRS 5.15). */
export function hfsCalc(d: Obj, carryingAtClassification: number, today: string) {
    const fvlcs = r2(Number(d.fairValue) - Number(d.costsToSell));
    const remeasures = objs(d.remeasurements);
    const latest = remeasures.length ? r2(Number(remeasures[remeasures.length - 1].fairValue) - Number(remeasures[remeasures.length - 1].costsToSell)) : fvlcs;
    const writeDown = r2(Math.max(0, carryingAtClassification - fvlcs));
    const expected = s(objs(d.extensions).slice(-1)[0]?.newExpectedDate) || s(d.expectedSaleDate);
    const months = Math.max(0, Math.floor(yearsBetween(s(d.classificationDate) || today, today) * 12));
    return { carrying: r2(carryingAtClassification), fvlcs, latestFvlcs: latest, writeDown, measured: r2(Math.min(carryingAtClassification, fvlcs)), expectedSaleDate: expected,
        monthsHeld: months, overdue: !!expected && expected < today, extended: objs(d.extensions).length > 0 };
}

// ----- Maintenance and reliability view -----

export interface WoCost { labour: number; spares: number; services: number; total: number; hours: number }
/** Operational cost of a work order, the same rules as Maintenance (actual feedback, consumption and service costs). */
export function woCost(d: Obj): WoCost {
    const tasks = objs(d.assessmentTasks);
    if (tasks.length) {
        const ex = o(d.taskExecution), pl = o(d.taskPlanning);
        let hours = 0, labour = 0, spares = 0, services = 0;
        for (const t of tasks) {
            const e = o(ex[s(t.id)]), fb = o(e.feedback), p = o(pl[s(t.id)]);
            const h = Number(fb.actualHours) || 0;
            hours += h; labour += h * (Number(t.rate) || 0);
            spares += objs(e.consumption).reduce((a, c) => a + (Number(c.consumed) || 0) * (Number(c.unitCost) || 0), 0);
            services += objs(t.services).reduce((a, sv) => a + (Number(o(p[s(sv.id)]).cost) || 0), 0);
        }
        return { labour: r2(labour), spares: r2(spares), services: r2(services), total: r2(labour + spares + services), hours: r2(hours) };
    }
    const legacy = objs(d.tasks);
    const estH = legacy.reduce((a, t) => a + (Number(t.persons) || 0) * (Number(t.hours) || 0), 0), estL = legacy.reduce((a, t) => a + (Number(t.persons) || 0) * (Number(t.hours) || 0) * (Number(t.rate) || 0), 0);
    const rate = estH ? estL / estH : 0;
    const hours = objs(d.timeLogs).reduce((a, l) => a + (Number(l.hours) || 0), 0);
    const spares = objs(d.sparesUsed).reduce((a, u) => a + (Number(u.qty) || 0) * (Number(u.unitCost) || 0), 0);
    const services = objs(d.services).reduce((a, x) => a + (Number(x.expectedCost ?? x.cost) || 0), 0);
    return { labour: r2(hours * rate), spares: r2(spares), services: r2(services), total: r2(hours * rate + spares + services), hours: r2(hours) };
}

const WR_CLOSED = ['confirmed', 'converted', 'closed', 'cancelled', 'declined', 'rejected'];
const WO_CLOSED = ['closed', 'cancelled'];
export interface MaintInput {
    orders: Array<{ id: string; data: Obj }>; requests: Array<{ id: string; data: Obj }>;
    failures: Array<{ orderCode: string; startedAt: string; restoredAt: string; mode: string; strategy: string }>;
    boms: Array<{ id: string; data: Obj; owner: string }>; today: string; replacementValue: number | null;
}
export function maintenanceView(x: MaintInput) {
    const thisYear = Number(x.today.slice(0, 4));
    const yearAgo = `${thisYear - 1}${x.today.slice(4)}`;
    const dateOf = (d: Obj) => (s(d.closedAt) || s(d.completedAt) || s(d.createdAt)).slice(0, 10);
    const orders = x.orders.filter((w) => s(w.data.status) !== 'cancelled').map((w) => {
        const d = w.data, c = woCost(d), type = s(d.maintenanceTypeLabel) || 'Unclassified', code = s(d.maintenanceTypeCode);
        return { id: w.id, title: s(d.title), status: s(d.status), stage: s(d.workflowLabel) || s(d.status), type, typeCode: code, reactive: isReactive(code, type) || !!s(d.failureModeLabel),
            failureMode: s(d.failureModeLabel), priority: s(d.priorityLabel), created: s(d.createdAt).slice(0, 10), date: dateOf(d), scheduledStart: s(d.scheduledStart).slice(0, 10), wr: s(d.wrCode), cost: c, open: !WO_CLOSED.includes(s(d.status)) };
    });
    const byYear = new Map<number, { year: number; labour: number; spares: number; services: number; total: number; orders: number; incidents: number }>();
    for (const w of orders) {
        const y = Number(w.date.slice(0, 4)); if (!y) continue;
        const r = byYear.get(y) ?? { year: y, labour: 0, spares: 0, services: 0, total: 0, orders: 0, incidents: 0 };
        r.labour += w.cost.labour; r.spares += w.cost.spares; r.services += w.cost.services; r.total += w.cost.total; r.orders++; if (w.reactive) r.incidents++;
        byYear.set(y, r);
    }
    const costByYear = [...byYear.values()].sort((a, b) => a.year - b.year).map((r) => ({ ...r, labour: r2(r.labour), spares: r2(r.spares), services: r2(r.services), total: r2(r.total) }));
    const downtime = new Map<string, number>();
    for (const f of x.failures) { const h = (Date.parse(f.restoredAt) - Date.parse(f.startedAt)) / 3_600_000; if (Number.isFinite(h) && h > 0) downtime.set(f.strategy || 'Unclassified', (downtime.get(f.strategy || 'Unclassified') ?? 0) + h); }
    const byTypeMap = new Map<string, { type: string; reactive: boolean; orders: number; incidents: number; cost: number; last12: number; downtimeHours: number }>();
    for (const w of orders) {
        const r = byTypeMap.get(w.type) ?? { type: w.type, reactive: isReactive(w.typeCode, w.type), orders: 0, incidents: 0, cost: 0, last12: 0, downtimeHours: 0 };
        r.orders++; if (w.reactive) r.incidents++; r.cost += w.cost.total; if (w.date >= yearAgo) r.last12 += w.cost.total;
        byTypeMap.set(w.type, r);
    }
    for (const [k, h] of downtime) { const r = byTypeMap.get(k); if (r) r.downtimeHours += h; }
    const byType = [...byTypeMap.values()].map((r) => ({ ...r, cost: r2(r.cost), last12: r2(r.last12), downtimeHours: r2(r.downtimeHours) })).sort((a, b) => b.cost - a.cost);
    const incidentsByTypeYear = [...new Set(orders.filter((w) => w.reactive).map((w) => w.type))].map((type) => ({ type, years: costByYear.map((y) => ({ year: y.year, count: orders.filter((w) => w.reactive && w.type === type && Number(w.date.slice(0, 4)) === y.year).length })) }));
    const modes = new Map<string, number>();
    for (const w of orders) if (w.failureMode) modes.set(w.failureMode, (modes.get(w.failureMode) ?? 0) + 1);
    const failureModes = [...modes.entries()].map(([mode, count]) => ({ mode, count })).sort((a, b) => b.count - a.count).slice(0, 15);
    // Spares actually used on the asset's work orders.
    const spares: Array<{ key: string; date: string; wo: string; material: string; description: string; qty: number; uom: string; unitCost: number; value: number }> = [];
    for (const w of x.orders) {
        const d = w.data, date = dateOf(d);
        for (const e of Object.values(o(d.taskExecution))) for (const c of objs(o(e).consumption)) { const q = Number(c.consumed) || 0; if (q > 0) spares.push({ key: `${w.id}-${spares.length}`, date, wo: w.id, material: s(c.materialNumber) || s(c.materialId), description: s(c.description), qty: q, uom: s(c.uom), unitCost: Number(c.unitCost) || 0, value: r2(q * (Number(c.unitCost) || 0)) }); }
        for (const u of objs(d.sparesUsed)) { const q = Number(u.qty) || 0; if (q > 0) spares.push({ key: `${w.id}-${spares.length}`, date, wo: w.id, material: s(u.id), description: s(u.description), qty: q, uom: s(u.uom), unitCost: Number(u.unitCost) || 0, value: r2(q * (Number(u.unitCost) || 0)) }); }
    }
    const sparesByMaterial = [...spares.reduce((m, l) => { const k = l.material || l.description; const r = m.get(k) ?? { material: l.material, description: l.description, qty: 0, uom: l.uom, value: 0, orders: new Set<string>() }; r.qty += l.qty; r.value += l.value; r.orders.add(l.wo); m.set(k, r); return m; }, new Map<string, { material: string; description: string; qty: number; uom: string; value: number; orders: Set<string> }>()).values()]
        .map((r) => ({ material: r.material, description: r.description, qty: r2(r.qty), uom: r.uom, value: r2(r.value), orders: r.orders.size })).sort((a, b) => b.value - a.value);
    const openRequests = x.requests.filter((r) => !WR_CLOSED.includes(s(r.data.status))).map((r) => ({ id: r.id, title: s(r.data.title), status: s(r.data.status), priority: s(r.data.priorityLabel), created: s(r.data.createdAt || r.data.requestedAt).slice(0, 10), ageDays: Math.max(0, Math.floor(yearsBetween(s(r.data.createdAt || r.data.requestedAt).slice(0, 10) || x.today, x.today) * 365.25)) }));
    const openOrders = orders.filter((w) => w.open).map((w) => ({ id: w.id, title: w.title, stage: w.stage, type: w.type, priority: w.priority, created: w.created, scheduledStart: w.scheduledStart, ageDays: Math.max(0, Math.floor(yearsBetween(w.created || x.today, x.today) * 365.25)) }));
    const bomLines = x.boms.flatMap((b) => objs(b.data.lines).map((l, k) => ({ key: `${b.id}-${k}`, bom: s(b.data.name), version: Number(b.data.version) || 1, status: s(b.data.status), owner: b.owner, component: s(l.component), description: s(l.description), quantity: Number(l.quantity) || 0, unit: s(l.unit), installed: objs(l.installations).length })));
    const last12 = orders.filter((w) => w.date >= yearAgo);
    const closed12 = last12.filter((w) => !w.open);
    const lifetime = r2(orders.reduce((a, w) => a + w.cost.total, 0));
    const cost12 = r2(last12.reduce((a, w) => a + w.cost.total, 0));
    const fullYears = costByYear.filter((y) => y.year < thisYear).slice(-3);
    const avgAnnual = fullYears.length ? r2(fullYears.reduce((a, y) => a + y.total, 0) / fullYears.length) : null;
    return {
        kpis: {
            lifetimeCost: lifetime, cost12, avgAnnual, costToRavPct: x.replacementValue && x.replacementValue > 0 ? r2((100 * cost12) / x.replacementValue) : null,
            orders12: last12.length, incidents12: last12.filter((w) => w.reactive).length, plannedPct: closed12.length ? r2((100 * closed12.filter((w) => !w.reactive).length) / closed12.length) : null,
            openRequests: openRequests.length, openOrders: openOrders.length, sparesValue: r2(spares.reduce((a, l) => a + l.value, 0)), failureModes: failureModes.length, repeatModes: failureModes.filter((m) => m.count > 1).length,
        },
        costByYear, byType, incidentsByTypeYear, failureModes, spares: spares.sort((a, b) => b.date.localeCompare(a.date)), sparesByMaterial, openRequests, openOrders,
        orders: orders.map((w) => ({ id: w.id, title: w.title, stage: w.stage, type: w.type, reactive: w.reactive, failureMode: w.failureMode, date: w.date, labour: w.cost.labour, spares: w.cost.spares, services: w.cost.services, total: w.cost.total, hours: w.cost.hours, open: w.open })),
        bom: bomLines,
    };
}

export const specOf = (type: string) => SPEC[type];
