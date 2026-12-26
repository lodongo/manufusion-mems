/**
 * Project finance: funding models, their cost, the yearly effect on profit and cash, and what happens to a replaced asset.
 * Pure arithmetic, shared by the server and the screens. Year 0 is the project period; years 1 to n are years of use.
 *
 * Methods: NPV, IRR, MIRR, profitability index, simple and discounted payback, whole-life cost (ISO 15686-5) and equivalent
 * annual cost; WACC after tax; financing compared after tax at the borrowing rate (lease or buy); effective interest (IFRS 9);
 * lease liability and right-of-use asset (IFRS 16); depreciation (IAS 16); grants (IAS 20); gain or loss on disposal (IAS 16.71).
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Obj[]) : []);
const txt = (v: unknown, n = 400) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const lim = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return v === '' || v === null || v === undefined || !Number.isFinite(n) ? d : Math.max(lo, Math.min(hi, n)); };
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);

// ----- Funding models -----

export type Family = 'own' | 'sale' | 'debt' | 'hire' | 'lease' | 'service' | 'ppp' | 'equity' | 'grant';
export interface Model { code: string; label: string; family: Family; text: string; good: string; care: string; terms: Partial<Terms>; /** Only up to the amount that is really available, so it is never proposed for everything. */ limited?: boolean }
export interface Terms {
    ratePct: number; years: number; perYear: 1 | 2 | 4 | 12; way: 'annuity' | 'principal' | 'bullet' | 'flat'; graceMonths: number; depositPct: number; balloonPct: number; feePct: number;
    /** Payments at the start of each period, as most leases ask. */ advance: boolean; /** Yearly rise of the payments. */ risePct: number; /** What the provider charges a year for running it. */ servicePerYear: number; /** A price offered, a year, instead of one worked out from the rate. */ yearly: number;
}
export const TERM_LABEL: Record<Terms['way'], string> = { annuity: 'Equal payments', principal: 'Equal parts of the loan, interest falls', bullet: 'Interest first, loan at the end', flat: 'Fixed charge on the full amount' };
export const PER_YEAR: Record<number, string> = { 12: 'Every month', 4: 'Every quarter', 2: 'Twice a year', 1: 'Once a year' };
const BASE: Terms = { ratePct: 14, years: 5, perYear: 12, way: 'annuity', graceMonths: 0, depositPct: 0, balloonPct: 0, feePct: 0, advance: false, risePct: 0, servicePerYear: 0, yearly: 0 };
export const MODELS: Model[] = [
    { code: 'cash', label: 'Own cash', family: 'own', text: 'Pay from the project budget', good: 'No interest and nothing owed', care: 'Uses cash that other work may need', terms: { ratePct: 0 } },
    { code: 'sale', label: 'Sale of the replaced asset', family: 'sale', text: 'Money received for the old asset', good: 'Lowers what must be paid', care: 'Counts only once approved and received', terms: { ratePct: 0 }, limited: true },
    { code: 'loan', label: 'Bank loan', family: 'debt', text: 'Borrow and repay with interest', good: 'You own it at once, interest lowers tax', care: 'Needs security and steady cash', terms: { ratePct: 14, years: 5, feePct: 1 } },
    { code: 'hire', label: 'Hire purchase', family: 'hire', text: 'Deposit, then instalments; yours at the end', good: 'The equipment itself is the security', care: 'Often dearer than a loan', terms: { ratePct: 16, years: 4, depositPct: 20, feePct: 1 } },
    { code: 'lease', label: 'Lease', family: 'lease', text: 'Rent it for a fixed time', good: 'Little cash at the start, easy to renew', care: 'Not yours unless you buy it at the end', terms: { ratePct: 15, years: 5, advance: true } },
    { code: 'leaseback', label: 'Sale and leaseback', family: 'debt', text: 'Sell an asset you own, then rent it back', good: 'Frees cash that is tied up in another asset', care: 'You pay rent for what was yours', terms: { ratePct: 15, years: 7, advance: true } },
    { code: 'supplier', label: 'Supplier credit', family: 'debt', text: 'The supplier lets you pay over time', good: 'Quick, few papers', care: 'The price may hide the interest', terms: { ratePct: 10, years: 2, perYear: 4, depositPct: 30 } },
    { code: 'use', label: 'Pay per use', family: 'service', text: 'The supplier owns it, you pay for what it produces', good: 'The supplier carries the technical risk', care: 'Dear when you use it a lot', terms: { ratePct: 18, years: 5, risePct: 5 } },
    { code: 'ppp', label: 'PPP', family: 'ppp', text: 'A partner builds and runs it, then hands it over', good: 'Fits large works, the partner brings the money', care: 'Long contract, needs legal and board review', terms: { ratePct: 17, years: 15, perYear: 4, risePct: 4 } },
    { code: 'group', label: 'Shareholder or group loan', family: 'debt', text: 'Borrow from the owners or a sister company', good: 'Flexible terms', care: 'Needs a fair market interest for tax', terms: { ratePct: 11, years: 5, perYear: 2, way: 'principal' } },
    { code: 'equity', label: 'New shares', family: 'equity', text: 'Owners put in more money', good: 'Nothing to repay on fixed dates', care: 'Dearest money, and it shares ownership', terms: { ratePct: 18, years: 10, perYear: 1, way: 'bullet' } },
    { code: 'grant', label: 'Grant or subsidy', family: 'grant', text: 'Money given for a purpose', good: 'Nothing to repay', care: 'Conditions and reports; paid back if broken', terms: { ratePct: 0 }, limited: true },
    { code: 'dfi', label: 'Development bank or export credit', family: 'debt', text: 'Long loan for equipment or public benefit', good: 'Low rate and a start without repayments', care: 'Slow, with environment and social checks', terms: { ratePct: 8, years: 8, perYear: 2, way: 'principal', graceMonths: 12, feePct: 2 } },
    { code: 'islamic', label: 'Interest-free finance', family: 'hire', text: 'The financier buys it and resells it to you at an agreed profit', good: 'Fixed price, no interest', care: 'The profit is owed even if you pay early', terms: { ratePct: 9, years: 5, way: 'flat' } },
];
export const modelOf = (code: string) => MODELS.find((m) => m.code === code) ?? null;
/** Who owns it while it is paid: what is ours is depreciated. */
export const OWNED: Family[] = ['own', 'sale', 'debt', 'hire', 'equity', 'grant'];

export interface FinanceRules { on: string[]; terms: Record<string, Terms>; taxPct: number; borrowPct: number; equityPct: number; debtSharePct: number; inflationPct: number; minCover: number; maxPayback: number; taxLosses: 'offset' | 'forward'; confirmed: boolean }
export const DEFAULT_FINANCE: FinanceRules = { on: MODELS.map((m) => m.code), terms: Object.fromEntries(MODELS.map((m) => [m.code, { ...BASE, ...m.terms }])), taxPct: 30, borrowPct: 14, equityPct: 18, debtSharePct: 50, inflationPct: 6, minCover: 1.25, maxPayback: 7, taxLosses: 'offset', confirmed: false };
export function readTerms(raw: unknown, d: Terms): Terms {
    const o = obj(raw), per = Number(o.perYear);
    return {
        ratePct: lim(o.ratePct, 0, 100, d.ratePct), years: Math.round(lim(o.years, 1, 40, d.years)), perYear: ([1, 2, 4, 12].includes(per) ? per : d.perYear) as Terms['perYear'], way: ['annuity', 'principal', 'bullet', 'flat'].includes(txt(o.way)) ? (txt(o.way) as Terms['way']) : d.way,
        graceMonths: Math.round(lim(o.graceMonths, 0, 120, d.graceMonths)), depositPct: lim(o.depositPct, 0, 95, d.depositPct), balloonPct: lim(o.balloonPct, 0, 90, d.balloonPct), feePct: lim(o.feePct, 0, 20, d.feePct), advance: typeof o.advance === 'boolean' ? o.advance : d.advance, risePct: lim(o.risePct, 0, 50, d.risePct), servicePerYear: lim(o.servicePerYear, 0, 1e13, d.servicePerYear), yearly: lim(o.yearly, 0, 1e13, d.yearly),
    };
}
export function readFinanceRules(raw: unknown): FinanceRules {
    const o = obj(raw), D = DEFAULT_FINANCE, t = obj(o.terms), on = Array.isArray(o.on) ? MODELS.map((m) => m.code).filter((c) => (o.on as unknown[]).includes(c)) : D.on;
    return {
        on: on.includes('cash') ? on : ['cash', ...on], terms: Object.fromEntries(MODELS.map((m) => [m.code, readTerms(t[m.code], D.terms[m.code])])), taxPct: lim(o.taxPct, 0, 70, D.taxPct), borrowPct: lim(o.borrowPct, 0, 100, D.borrowPct), equityPct: lim(o.equityPct, 0, 100, D.equityPct), debtSharePct: lim(o.debtSharePct, 0, 100, D.debtSharePct), inflationPct: lim(o.inflationPct, 0, 100, D.inflationPct),
        minCover: lim(o.minCover, 0, 10, D.minCover), maxPayback: lim(o.maxPayback, 0.5, 40, D.maxPayback), taxLosses: o.taxLosses === 'forward' ? 'forward' : 'offset', confirmed: o.confirmed === true,
    };
}
/** Weighted average cost of capital, after tax. */
export const wacc = (r: Pick<FinanceRules, 'equityPct' | 'debtSharePct' | 'borrowPct' | 'taxPct'>) => r2((r.equityPct * (100 - r.debtSharePct)) / 100 + (r.borrowPct * (1 - r.taxPct / 100) * r.debtSharePct) / 100);

// ----- Standard formulas -----

export const npv = (ratePct: number, flows: number[]) => flows.reduce((s, x, t) => s + x / (1 + ratePct / 100) ** t, 0);
/** The rate at which the flows are worth nothing, in % a period. Null when there is none. */
export function irr(flows: number[]): number | null {
    if (!flows.some((x) => x > 0) || !flows.some((x) => x < 0)) return null;
    let lo = -0.95, hi = 0.1; const f = (r: number) => flows.reduce((s, x, t) => s + x / (1 + r) ** t, 0);
    let a = f(lo); for (let i = 0; i < 60 && a * f(hi) > 0; i++) hi = hi * 1.5 + 0.1;
    if (a * f(hi) > 0 || !Number.isFinite(a)) { lo = -0.5; a = f(lo); if (a * f(hi) > 0) return null; }
    for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2, v = f(m); if (a * v <= 0) hi = m; else { lo = m; a = v; } }
    return ((lo + hi) / 2) * 100;
}
/** Money received is reinvested at the project rate, money paid is financed at the borrowing rate. */
export function mirr(flows: number[], financePct: number, reinvestPct: number): number | null {
    const n = flows.length - 1, out = -flows.reduce((s, x, t) => s + Math.min(0, x) / (1 + financePct / 100) ** t, 0), back = flows.reduce((s, x, t) => s + Math.max(0, x) * (1 + reinvestPct / 100) ** (n - t), 0);
    return n > 0 && out > 0 && back > 0 ? ((back / out) ** (1 / n) - 1) * 100 : null;
}
export function payback(flows: number[], ratePct = 0): number | null {
    let left = 0;
    for (let t = 0; t < flows.length; t++) { const x = flows[t] / (1 + ratePct / 100) ** t; if (t > 0 && left < 0 && left + x >= 0) return r2(t - 1 + -left / x); left += x; }
    return null;
}
export const annuity = (ratePct: number, n: number) => (ratePct ? (1 - (1 + ratePct / 100) ** -n) / (ratePct / 100) : n);
export type DepMethod = 'straight_line' | 'reducing_balance' | 'digits';
export const DEP_LABEL: Record<DepMethod, string> = { straight_line: 'Straight line', reducing_balance: 'Reducing balance', digits: 'Sum of the years' };
export function depreciation(cost: number, years: number, residualPct: number, method: DepMethod): number[] {
    const n = Math.max(1, Math.round(years)), floor = (cost * residualPct) / 100, out: number[] = []; let left = cost;
    for (let y = 1; y <= n; y++) {
        const d = method === 'digits' ? ((cost - floor) * (n - y + 1)) / ((n * (n + 1)) / 2) : method === 'reducing_balance' ? Math.max((left * 2) / n, (left - floor) / (n - y + 1)) : (cost - floor) / n, v = y === n ? left - floor : Math.max(0, Math.min(d, left - floor));
        out.push(v); left -= v;
    }
    return out;
}

// ----- One funding model over its time -----

export interface Due { no: number; month: number; payment: number; interest: number; principal: number; fee: number; balance: number }
/** Every payment of a loan, hire purchase or lease of `amount`, in order. Payment 0 falls at the start. */
export function schedule(amount: number, t: Terms): Due[] {
    const n = Math.max(1, Math.round(t.years * t.perYear)), i = t.ratePct / 100 / t.perYear, gap = 12 / t.perYear, deposit = (amount * t.depositPct) / 100, fee = (amount * t.feePct) / 100, P = amount - deposit, B = (P * t.balloonPct) / 100, grace = Math.min(n - 1, Math.round(t.graceMonths / gap)), k = n - grace, rows: Due[] = [];
    let left = P;
    rows.push({ no: 0, month: 0, payment: deposit + fee, interest: 0, principal: deposit, fee, balance: left });
    if (t.way === 'flat') {
        const profit = (P * t.ratePct * t.years) / 100 / n;
        for (let j = 1; j <= n; j++) { const pr = (P - B) / n + (j === n ? B : 0); left -= pr; rows.push({ no: j, month: j * gap, payment: pr + profit, interest: profit, principal: pr, fee: 0, balance: Math.max(0, left) }); }
        return rows.map(round);
    }
    // Equal payments that start at once leave less to pay interest on.
    const level = i ? ((P - B * (1 + i) ** -k) * i) / (1 - (1 + i) ** -k) / (t.advance ? 1 + i : 1) : (P - B) / k;
    for (let j = 1; j <= n; j++) {
        if (t.advance && t.way === 'annuity') {
            // Payment j is made at the start of its period: the first one with the deposit.
            const inter = j <= 1 ? 0 : left * i, pay = j <= grace ? inter : level, pr = pay - inter; left -= pr;
            rows.push({ no: j, month: (j - 1) * gap, payment: pay, interest: inter, principal: pr, fee: 0, balance: Math.max(0, left) });
            continue;
        }
        const inter = left * i, pr = j <= grace ? 0 : t.way === 'bullet' ? (j === n ? left : 0) : t.way === 'principal' ? (P - B) / k + (j === n ? B : 0) : level - inter + (j === n ? B : 0);
        left -= pr; rows.push({ no: j, month: j * gap, payment: pr + inter, interest: inter, principal: pr, fee: 0, balance: Math.max(0, left) });
    }
    if (t.advance && t.way === 'annuity') { const inter = left * i; if (left > 0.005) rows.push({ no: n + 1, month: n * gap, payment: left + inter, interest: inter, principal: left, fee: 0, balance: 0 }); }
    return rows.map(round);
}
const round = (d: Due): Due => ({ ...d, payment: r2(d.payment), interest: r2(d.interest), principal: r2(d.principal), fee: r2(d.fee), balance: r2(d.balance) });

export interface Run { code: string; amount: number; owned: boolean; years: number; upfront: number; pay: number[]; interest: number[]; principal: number[]; service: number[]; dep: number[]; grant: number[]; balance: number[]; ratePct: number | null; total: number; /** Extra paid above the amount received. */ extra: number; yearly: number; peak: number }
const at = (l: number[], y: number, v: number) => { if (y < l.length) l[y] += v; };
/** What one source costs a year, for the amount it brings. `capital` is the part that becomes an asset. */
export function runModel(code: string, amount: number, terms: Terms, x: { horizon: number; capital: number; life: number; residualPct: number; method: DepMethod }): Run {
    const m = modelOf(code)!, H = x.horizon, z = () => Array.from({ length: H + 1 }, () => 0), out: Run = { code, amount, owned: OWNED.includes(m.family), years: terms.years, upfront: 0, pay: z(), interest: z(), principal: z(), service: z(), dep: z(), grant: z(), balance: z(), ratePct: null, total: 0, extra: 0, yearly: 0, peak: 0 };
    const own = (cost: number, life: number, residual: number, from = 0) => depreciation(cost, life, residual, x.method).forEach((d, k) => at(out.dep, k + 1 + from, d)), flows: number[] = [];
    if (!(amount > 0)) return out;
    if (m.family === 'own' || m.family === 'sale' || m.family === 'grant') {
        out.years = x.life; out.ratePct = 0; own(x.capital, x.life, x.residualPct);
        if (m.family === 'own') { out.pay[0] = amount; out.upfront = amount; }
        if (m.family === 'grant') for (let y = 1; y <= Math.min(H, x.life); y++) out.grant[y] = amount / x.life;
        out.total = m.family === 'own' ? amount : 0; out.peak = out.upfront;
        return finish(out);
    }
    if (m.family === 'service' || m.family === 'ppp') {
        // The provider gets its money back with its return, plus what it charges for running it. A price offered replaces the first part.
        const base = terms.yearly || (amount * (terms.ratePct / 100 || 0)) / (1 - (1 + terms.ratePct / 100) ** -terms.years || 1) || amount / terms.years;
        for (let y = 1; y <= terms.years; y++) { const v = (base + terms.servicePerYear) * (1 + terms.risePct / 100) ** (y - 1); at(out.service, y, v); at(out.pay, y, v); out.total += v; }
        const own0 = [amount, ...Array.from({ length: terms.years }, (_, k) => -base * (1 + terms.risePct / 100) ** k)];
        out.ratePct = irr(own0); out.upfront = (amount * terms.feePct) / 100; out.service[0] = out.upfront; out.pay[0] = out.upfront; out.total += out.upfront; out.owned = m.family === 'ppp'; out.years = m.family === 'ppp' ? Math.max(x.life, terms.years) : terms.years;
        return finish(out);
    }
    const t = m.family === 'lease' && terms.yearly ? { ...terms, ratePct: impliedRate(amount, terms) } : terms, rows = schedule(amount, t);
    for (const d of rows) {
        const y = d.month === 0 ? 0 : Math.ceil(d.month / 12);
        at(out.pay, y, d.payment); at(out.interest, y, d.interest + d.fee); at(out.principal, y, d.principal); out.total += d.payment; if (d.month === 0) out.upfront += d.payment;
        flows[Math.round((d.month * t.perYear) / 12)] = (flows[Math.round((d.month * t.perYear) / 12)] ?? 0) - d.payment;
    }
    for (let y = 0; y <= H; y++) out.balance[y] = rows.filter((d) => d.month <= y * 12).slice(-1)[0]?.balance ?? 0;
    const f = Array.from({ length: flows.length }, (_, k) => flows[k] ?? 0); f[0] += amount;
    const per = irr(f); out.ratePct = per === null ? (Math.abs(sum(f)) < 0.05 ? 0 : null) : ((1 + per / 100) ** t.perYear - 1) * 100;
    if (m.family === 'lease' && !(terms.balloonPct > 0)) { out.owned = false; own(amount, terms.years, 0); } else { out.years = Math.max(x.life, terms.years); out.owned = true; own(x.capital, x.life, x.residualPct); }
    if (m.family === 'equity') out.years = x.life;
    return finish(out);
    function finish(r: Run): Run { r.extra = r2(r.total - (m.family === 'own' ? amount : m.family === 'grant' || m.family === 'sale' ? 0 : amount)); const p = r.pay.slice(1); r.peak = Math.max(r.peak, ...p); const n = p.filter((v) => v > 0.005).length; r.yearly = n ? r2(sum(p) / n) : 0; r.total = r2(r.total); r.upfront = r2(r.upfront); r.peak = r2(r.peak); if (r.ratePct !== null) r.ratePct = r2(r.ratePct); return r; }
}
/** The rate hidden in a yearly price that was offered. */
export function impliedRate(amount: number, t: Terms): number {
    let lo = 0, hi = 100; const yearly = (r: number) => { const d = schedule(amount, { ...t, ratePct: r, yearly: 0 }).filter((x) => x.no > 0 && x.no <= t.years * t.perYear); return sum(d.map((x) => x.payment)) / t.years; };
    if (yearly(0) >= t.yearly) return 0;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (yearly(m) < t.yearly) lo = m; else hi = m; }
    return (lo + hi) / 2;
}

// ----- The project's figures -----

export interface Plan {
    life: number; residualPct: number; method: DepMethod; taxPct: number; discountPct: number; borrowPct: number; growthPct: number; costRisePct: number; rampPct: number; benefit: number; upkeep: number; energy: number; labour: number; other: number; stock: number;
    sources: Array<{ code: string; pct: number; terms: Terms }>; reason: string; taxLosses: 'offset' | 'forward';
}
export const running = (p: Pick<Plan, 'upkeep' | 'energy' | 'labour' | 'other'>) => p.upkeep + p.energy + p.labour + p.other;
export function readPlan(raw: unknown, r: FinanceRules): Plan {
    const o = obj(raw), seen = new Set<string>(), pos = (v: unknown) => lim(v, 0, 1e13, 0);
    return {
        life: Math.round(lim(o.life, 1, 60, 10)), residualPct: lim(o.residualPct, 0, 90, 0), method: ['reducing_balance', 'digits'].includes(txt(o.method)) ? (txt(o.method) as DepMethod) : 'straight_line', taxPct: lim(o.taxPct, 0, 70, r.taxPct), discountPct: lim(o.discountPct, 0, 100, wacc(r)), borrowPct: lim(o.borrowPct, 0, 100, r.borrowPct),
        growthPct: lim(o.growthPct, -20, 50, 0), costRisePct: lim(o.costRisePct, 0, 50, r.inflationPct), rampPct: lim(o.rampPct, 0, 100, 100), benefit: pos(o.benefit), upkeep: pos(o.upkeep), energy: pos(o.energy), labour: pos(o.labour), other: pos(o.other), stock: pos(o.stock),
        sources: arr(o.sources).map((s) => ({ code: txt(s.code, 20), pct: r2(lim(s.pct, 0, 100, 0)), terms: readTerms(s.terms, r.terms[txt(s.code, 20)] ?? BASE) })).filter((s) => modelOf(s.code) && !seen.has(s.code) && !!seen.add(s.code)), reason: txt(o.reason, 2000), taxLosses: o.taxLosses === 'forward' || (o.taxLosses === undefined && r.taxLosses === 'forward') ? 'forward' : 'offset',
    };
}
export interface Cost { total: number; /** The part that becomes an asset; the rest is an expense. */ capital: number; /** What leaving the old asset brings or costs, after its own costs. */ old: number; oldGain: number }
export interface Year { year: number; invested: number; funded: number; benefit: number; running: number; service: number; ebitda: number; depreciation: number; interest: number; oldAsset: number; grant: number; profit: number; tax: number; net: number; principal: number; cash: number; cumulative: number; owed: number; book: number; cover: number | null }
export interface Measures { npv: number; irr: number | null; mirr: number | null; index: number; payback: number | null; discounted: number | null; wholeLife: number; yearly: number; flows: number[] }
const taxer = (pct: number, losses: Plan['taxLosses']) => { let carried = 0; return (profit: number) => { if (losses === 'offset') return (profit * pct) / 100; const left = profit + carried; if (left <= 0) { carried = left; return 0; } carried = 0; return (left * pct) / 100; }; };
const lines = (p: Plan, y: number) => ({ b: p.benefit * (1 + p.growthPct / 100) ** (y - 1) * (y === 1 ? p.rampPct / 100 : 1), c: running(p) * (1 + p.costRisePct / 100) ** (y - 1) });
/** The project on its own, whoever pays for it. */
export function measure(p: Plan, c: Cost): Measures {
    const dep = depreciation(c.capital, p.life, p.residualPct, p.method), tax = taxer(p.taxPct, p.taxLosses), end = (c.capital * p.residualPct) / 100 + p.stock, t0 = tax(-(c.total - c.capital) + c.oldGain), flows = [-c.total - p.stock + c.old - t0]; let whole = c.total - c.old;
    for (let y = 1; y <= p.life; y++) { const { b, c: k } = lines(p, y), t = tax(b - k - (dep[y - 1] ?? 0)); flows.push(b - k - t + (y === p.life ? end : 0)); whole += k / (1 + p.discountPct / 100) ** y; }
    whole -= (c.capital * p.residualPct) / 100 / (1 + p.discountPct / 100) ** p.life;
    const v = npv(p.discountPct, flows), i = irr(flows), m = mirr(flows, p.borrowPct, p.discountPct);
    return { npv: r2(v), irr: i === null ? null : r2(i), mirr: m === null ? null : r2(m), index: flows[0] < 0 ? r2(1 + v / -flows[0]) : 0, payback: payback(flows), discounted: payback(flows, p.discountPct), wholeLife: r2(whole), yearly: r2(whole / annuity(p.discountPct, p.life)), flows: flows.map(r2) };
}
/** Year by year with the chosen funding: profit, tax, cash, what is owed and whether the payments can be carried. */
export function impact(p: Plan, c: Cost): { years: Year[]; runs: Run[]; cover: number | null; worst: number; ownCash: number; total: number } {
    const H = Math.max(p.life, ...p.sources.map((s) => s.terms.years), 1), runs = p.sources.filter((s) => s.pct > 0).map((s) => runModel(s.code, (c.total * s.pct) / 100, s.terms, { horizon: H, capital: (c.capital * s.pct) / 100, life: p.life, residualPct: p.residualPct, method: p.method })), tax = taxer(p.taxPct, p.taxLosses), get = (k: 'pay' | 'interest' | 'principal' | 'service' | 'dep' | 'grant' | 'balance', y: number) => sum(runs.map((r) => r[k][y] ?? 0)), out: Year[] = [];
    const usePct = sum(p.sources.map((s) => s.pct)) / 100 || 1, ownedPct = sum(p.sources.filter((s) => runs.find((r) => r.code === s.code)?.owned && !['ppp'].includes(s.code)).map((s) => s.pct)) / 100; let cum = 0, book = (c.capital * ownedPct) + sum(runs.filter((r) => !r.owned && modelOf(r.code)!.family === 'lease').map((r) => r.amount));
    for (let y = 0; y <= H; y++) {
        const live = y >= 1 && y <= p.life, { b, c: k } = live ? lines(p, y) : { b: 0, c: 0 }, service = get('service', y), dep = get('dep', y), debts = runs.filter((r) => modelOf(r.code)!.family !== 'equity'), interest = sum(debts.map((r) => r.interest[y] ?? 0)), principal = sum(debts.map((r) => r.principal[y] ?? 0)), grant = get('grant', y), expensed = y === 0 ? (c.total - c.capital) * usePct * (1 - sum(p.sources.filter((s) => ['use', 'ppp'].includes(s.code)).map((s) => s.pct)) / 100) : 0, oldAsset = y === 0 ? c.oldGain : 0;
        const ebitda = b - k - service - expensed, profit = ebitda - dep - interest + grant + oldAsset, t = tax(profit), back = y === p.life ? (c.capital * p.residualPct * ownedPct) / 100 + p.stock : 0, pay = get('pay', y) - service, saleUsed = y === 0 ? sum(runs.filter((r) => r.code === 'sale').map((r) => r.amount)) : 0;
        // Money the sale brings is either used for the project or left over.
        const cash = b - k - service - t - pay + back - (y === 0 ? p.stock : 0) + (y === 0 ? c.old - saleUsed : 0);
        cum += cash; book = Math.max(0, book - dep);
        const due = interest + principal + service;
        out.push({ year: y, invested: y === 0 ? r2(c.total) : 0, funded: y === 0 ? r2(sum(runs.filter((r) => modelOf(r.code)!.family !== 'own').map((r) => r.amount))) : 0, benefit: r2(b), running: r2(k), service: r2(service), ebitda: r2(ebitda), depreciation: r2(dep), interest: r2(interest), oldAsset: r2(oldAsset), grant: r2(grant), profit: r2(profit), tax: r2(t), net: r2(profit - t), principal: r2(principal), cash: r2(cash), cumulative: r2(cum), owed: r2(get('balance', y)), book: r2(book), cover: y >= 1 && due > 0.005 ? r2((b - k - t) / due) : null });
    }
    const covers = out.map((y) => y.cover).filter((x): x is number => x !== null);
    return { years: out, runs, cover: covers.length && p.sources.some((s) => s.pct > 0 && s.code !== 'equity') ? Math.min(...covers) : null, worst: Math.min(...out.map((y) => y.cumulative)), ownCash: r2(sum(runs.map((r) => r.upfront))), total: r2(sum(runs.map((r) => r.total))) };
}

// ----- Comparing the models -----

export interface Compared { code: string; label: string; total: number; extra: number; upfront: number; yearly: number; ratePct: number | null; /** After tax, in today's money, and spread over the years of use. */ today: number; yearCost: number; cover: number | null; owned: boolean; years: number; warnings: string[]; fits: boolean }
/** Each model as if it paid for the whole project. Compared after tax at the borrowing rate, per year of use. */
export function compare(p: Plan, c: Cost, r: FinanceRules, money: { available: number | null }, codes = r.on): Compared[] {
    const k = p.borrowPct * (1 - p.taxPct / 100);
    return codes.filter((x) => modelOf(x) && !modelOf(x)!.limited).map((code): Compared => {
        const m = modelOf(code)!, terms = p.sources.find((s) => s.code === code)?.terms ?? r.terms[code], H = Math.max(p.life, terms.years), run = runModel(code, c.total, terms, { horizon: H, capital: c.capital, life: p.life, residualPct: p.residualPct, method: p.method }), saves = (y: number) => ((run.dep[y] + (m.family === 'equity' ? 0 : run.interest[y]) + run.service[y] + (y === 0 && !['service', 'ppp'].includes(m.family) ? c.total - c.capital : 0)) * p.taxPct) / 100;
        const flows = Array.from({ length: H + 1 }, (_, y) => -run.pay[y] + saves(y) + (run.owned && y === Math.max(p.life, m.family === 'ppp' ? terms.years : 0) ? (c.capital * p.residualPct) / 100 : 0)), today = -npv(k, flows), years = run.owned ? Math.max(p.life, m.family === 'ppp' ? terms.years : 0) : terms.years, w = impact({ ...p, sources: [{ code, pct: 100, terms }] }, c), warnings: string[] = [];
        if (money.available !== null && run.upfront > money.available + 0.5) warnings.push('Needs more cash at the start than the budget has');
        if (w.cover !== null && w.cover < r.minCover) warnings.push(`The project earns ${w.cover} times its payments in the hardest year; ${r.minCover} is asked`);
        if (m.family === 'equity') warnings.push('The owners must agree, and their shares change');
        if (terms.years > p.life && run.owned && m.family !== 'ppp') warnings.push('Still being paid after the asset is worn out');
        return { code, label: m.label, total: run.total, extra: run.extra, upfront: run.upfront, yearly: run.yearly, ratePct: run.ratePct, today: r2(today), yearCost: r2(today / annuity(k, years)), cover: w.cover, owned: run.owned, years, warnings, fits: warnings.length === 0 };
    }).sort((a, b) => Number(b.fits) - Number(a.fits) || a.yearCost - b.yearCost);
}
/** Own cash with one other source, in steps of ten: the cheapest mix that passes every check. */
export function bestMix(p: Plan, c: Cost, r: FinanceRules, list: Compared[], money: { available: number | null }): { sources: Plan['sources']; yearCost: number; cover: number | null } | null {
    const cash = list.find((x) => x.code === 'cash'); let best: { sources: Plan['sources']; yearCost: number; cover: number | null } | null = null;
    if (!cash) return null;
    for (const x of list) {
        if (!['debt', 'hire', 'lease'].includes(modelOf(x.code)!.family)) continue;
        const terms = p.sources.find((s) => s.code === x.code)?.terms ?? r.terms[x.code];
        for (let own = 10; own <= 90; own += 10) {
            const sources = [{ code: 'cash', pct: own, terms: r.terms.cash }, { code: x.code, pct: 100 - own, terms }], yearCost = r2((cash.yearCost * own + x.yearCost * (100 - own)) / 100);
            if ((best && yearCost >= best.yearCost) || (money.available !== null && (c.total * own) / 100 + (x.upfront * (100 - own)) / 100 > money.available + 0.5)) continue;
            const w = impact({ ...p, sources }, c); if (w.cover !== null && w.cover < r.minCover) continue;
            best = { sources, yearCost, cover: w.cover };
        }
    }
    return best;
}
export function advise(list: Compared[], fmt: (n: number) => string, mix: ReturnType<typeof bestMix> = null): { code: string; text: string; sources?: Plan['sources'] } | null {
    if (mix && !list[0]?.fits) return { code: mix.sources[1].code, sources: mix.sources, text: `No single way passes every check. ${mix.sources.map((s) => `${modelOf(s.code)!.label} ${s.pct}%`).join(' with ')} does, for ${fmt(mix.yearCost)} a year of use after tax.` };
    const best = list[0], next = list.find((x) => x !== best && x.fits);
    if (!best) return null;
    const why = best.fits ? `${best.label} costs the least for each year of use, ${fmt(best.yearCost)} after tax` : `No model passes every check. ${best.label} is the closest`;
    return { code: best.code, text: `${why}${best.fits && next ? `. Next is ${next.label} at ${fmt(next.yearCost)}` : ''}.${best.warnings.length ? ` ${best.warnings[0]}.` : ''}` };
}
export interface Case { key: string; label: string; npv: number; irr: number | null; payback: number | null }
/** What happens to the value when something goes wrong. */
export function whatIf(p: Plan, c: Cost): Case[] {
    const up = (k: number): Cost => ({ ...c, total: c.total * k, capital: c.capital * k }), run = (key: string, label: string, q: Plan, x: Cost): Case => { const m = measure(q, x); return { key, label, npv: m.npv, irr: m.irr, payback: m.payback }; }, more = (k: number): Plan => ({ ...p, upkeep: p.upkeep * k, energy: p.energy * k, labour: p.labour * k, other: p.other * k });
    return [run('base', 'As planned', p, c), run('cost', 'Project costs 20% more', p, up(1.2)), run('benefit', 'Benefits 20% lower', { ...p, benefit: p.benefit * 0.8 }, c), run('running', 'Running costs 20% higher', more(1.2), c), run('rate', 'Money costs 3 points more', { ...p, discountPct: p.discountPct + 3 }, c), run('ramp', 'Half the benefit in the first year', { ...p, rampPct: p.rampPct / 2 }, c), run('bad', 'Costs 10% up and benefits 10% down', { ...more(1.1), benefit: p.benefit * 0.9 }, up(1.1)), run('good', 'Costs 10% down and benefits 10% up', { ...more(0.9), benefit: p.benefit * 1.1 }, up(0.9))];
}
/** The yearly benefit at which the project is worth exactly what it costs. */
export function breakEven(p: Plan, c: Cost): number | null {
    let lo = 0, hi = Math.max(1, c.total, running(p)) * 4; const v = (b: number) => measure({ ...p, benefit: b }, c).npv;
    if (v(hi) < 0) return null; if (v(0) >= 0) return 0;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (v(m) < 0) lo = m; else hi = m; }
    return r2(hi);
}

// ----- The asset that is replaced -----

export type Exit = 'sell' | 'trade' | 'auction' | 'scrap' | 'reuse' | 'donate' | 'spare';
export const EXITS: Record<Exit, { label: string; text: string; /** Money comes back. */ paid: boolean; method: RegExp }> = {
    sell: { label: 'Sell it', text: 'To one buyer, in working order', paid: true, method: /sale|sell/i }, trade: { label: 'Trade it in', text: 'The supplier takes it and lowers the price', paid: true, method: /trade/i }, auction: { label: 'Auction', text: 'Highest bid, usually fast', paid: true, method: /auction|tender/i }, scrap: { label: 'Scrap it', text: 'Dismantle fully, sell metal and parts', paid: true, method: /scrap|recycl|dismantl/i },
    reuse: { label: 'Use it elsewhere', text: 'Move it to another site or department', paid: false, method: /transfer|redeploy/i }, donate: { label: 'Donate it', text: 'To a school, clinic or partner', paid: false, method: /donat/i }, spare: { label: 'Keep as backup', text: 'Stays with us as a spare', paid: false, method: /retain|spare|standby/i },
};
export interface ExitOption { way: Exit; proceeds: number; removal: number; cleaning: number; transport: number; selling: number }
export interface OldAsset { tag: string; name: string; book: number | null; options: ExitOption[]; chosen: Exit | ''; reason: string }
export interface Replacement { assets: OldAsset[]; /** Who pays for taking it out. */ costs: 'project' | 'department'; /** Whether the project asks to use the money. */ money: 'organization' | 'project'; date: string }
const exitWay = (v: unknown): Exit | '' => (txt(v, 10) in EXITS ? (txt(v, 10) as Exit) : '');
export function readReplacement(raw: unknown): Replacement {
    const o = obj(raw), pos = (v: unknown) => r2(lim(v, 0, 1e13, 0)), seen = new Set<string>();
    return {
        costs: o.costs === 'department' ? 'department' : 'project', money: o.money === 'project' ? 'project' : 'organization', date: /^\d{4}-\d{2}-\d{2}$/.test(txt(o.date)) ? txt(o.date) : '',
        assets: arr(o.assets).slice(0, 20).map((a) => { const ways = new Set<string>(); return { tag: txt(a.tag, 20), name: txt(a.name, 160), book: a.book === null || a.book === undefined || a.book === '' ? null : pos(a.book), chosen: exitWay(a.chosen), reason: txt(a.reason, 600), options: arr(a.options).map((x) => ({ way: exitWay(x.way) as Exit, proceeds: pos(x.proceeds), removal: pos(x.removal), cleaning: pos(x.cleaning), transport: pos(x.transport), selling: pos(x.selling) })).filter((x) => x.way && !ways.has(x.way) && !!ways.add(x.way)) }; }).filter((a) => /^AST-\d{6}$/.test(a.tag) && !seen.has(a.tag) && !!seen.add(a.tag)),
    };
}
export const exitCosts = (x: ExitOption) => r2(x.removal + x.cleaning + x.transport + x.selling);
export function weighExit(x: ExitOption, book: number | null, taxPct: number): { costs: number; net: number; gain: number; tax: number; after: number } {
    const costs = exitCosts(x), net = r2((EXITS[x.way].paid ? x.proceeds : 0) - costs), stays = x.way === 'reuse' || x.way === 'spare', gain = stays ? -costs : r2(net - (book ?? 0)), tax = r2((gain * taxPct) / 100);
    return { costs, net, gain, tax, after: r2(net - tax) };
}
export const bestExit = (a: OldAsset, taxPct: number): Exit | '' => a.options.map((x) => ({ x, v: weighExit(x, a.book, taxPct).after })).sort((p, q) => q.v - p.v)[0]?.x.way ?? '';
/** The effect of the old assets on this project, shown apart from the cost of the new asset. */
export function oldAssets(r: Replacement, taxPct: number): { proceeds: number; costs: number; net: number; gain: number; toProject: number; projectCosts: number; departmentCosts: number } {
    const out = { proceeds: 0, costs: 0, net: 0, gain: 0, toProject: 0, projectCosts: 0, departmentCosts: 0 };
    for (const a of r.assets) { const x = a.options.find((y) => y.way === a.chosen); if (!x) continue; const w = weighExit(x, a.book, taxPct); out.proceeds += EXITS[x.way].paid ? x.proceeds : 0; out.costs += w.costs; out.net += w.net; out.gain += w.gain; }
    out.toProject = r.money === 'project' ? out.proceeds : 0; if (r.costs === 'project') out.projectCosts = out.costs; else out.departmentCosts = out.costs;
    for (const k of Object.keys(out) as Array<keyof typeof out>) out[k] = r2(out[k]);
    return out;
}

/** What the plan still misses before it can be reviewed. */
export function planGaps(p: Plan, rep: Replacement | null, simple: boolean): string[] {
    const out: string[] = [], total = r2(sum(p.sources.map((s) => s.pct)));
    if (!p.sources.some((s) => s.pct > 0)) out.push('Where the money comes from'); else if (Math.abs(total - 100) > 0.01) out.push(`Funding shares that add up to 100% (now ${total}%)`);
    if (!simple && !(p.benefit > 0)) out.push('What it brings in money a year');
    if (!simple && p.sources.some((s) => s.pct > 0 && s.code !== 'cash') && p.reason.length < 20) out.push('Why this funding, in at least 20 characters');
    for (const a of rep?.assets ?? []) { if (!a.chosen) out.push(`What happens to ${a.tag}`); else if (a.reason.length < 10) out.push(`Why that choice for ${a.tag}`); }
    if (rep && !rep.assets.length) out.push('The asset that is replaced');
    return out;
}
