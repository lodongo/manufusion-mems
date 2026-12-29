/**
 * Opportunity analysis: what is lost today and what a project can bring, line by line. No database access: shared by server and screens.
 *
 * Each line takes figures of the last or the next periods, one by one or as one total, in money or in a unit of the
 * organization, and turns them into a year. The organization keeps the kinds of lines, the usual period and the days of a year.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Obj[]) : []);
const txt = (v: unknown, n = 400) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pos = (v: unknown, max = 1e13) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0; };
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const fail = (m: string): never => { throw new Error(m); };

export const EFFECT = { loses: 'We lose money', extra: 'It costs us more', saves: 'It will save money', earns: 'It will earn more', none: 'No money effect' } as const;
export type Effect = keyof typeof EFFECT;
export type MoneyEffect = Exclude<Effect, 'none'>;
export type Side = 'loss' | 'gain';
export const sideOf = (e: string): Side => (e === 'saves' || e === 'earns' ? 'gain' : 'loss');
export const SIDE: Record<Side, string> = { loss: 'Loss today', gain: 'Expected gain' };
/** How the figures become money. */
export const CALC = { amount: 'Money', qty: 'Quantity × value', margin: 'Quantity × margin' } as const;
export type Calc = keyof typeof CALC;
export const EVERY = { day: { one: 'Day', many: 'days', year: 365 }, week: { one: 'Week', many: 'weeks', year: 52 }, month: { one: 'Month', many: 'months', year: 12 }, quarter: { one: 'Quarter', many: 'quarters', year: 4 }, half: { one: 'Half year', many: 'half years', year: 2 }, year: { one: 'Year', many: 'years', year: 1 } } as const;
export type Every = keyof typeof EVERY;
export const MAX_PERIODS = 60;
/** Where the figures come from, and how far they can be trusted. */
export const SOURCE = { measured: 'Measured', records: 'From records', quoted: 'From an offer or contract', estimate: 'Estimate' } as const;
export type Source = keyof typeof SOURCE;

/** Who added a row, and who changed it last. Written by the server only. */
export interface Mark { by: string; byName: string; at: string; edBy?: string; edName?: string; edAt?: string }
export function readMark(raw: unknown): Mark | undefined {
    const o = obj(raw), by = txt(o.by, 128); if (!by && !txt(o.edBy)) return undefined;
    return { by, byName: txt(o.byName, 120), at: txt(o.at, 30), ...(txt(o.edBy) ? { edBy: txt(o.edBy, 128), edName: txt(o.edName, 120), edAt: txt(o.edAt, 30) } : {}) };
}

// ----- What the organization configures -----

export interface Measure { code: string; label: string; effect: MoneyEffect; calc: Calc; uomCategory: string; uom: string; unit: string; active: boolean }
export interface OppRules { measures: Measure[]; every: Every; count: number; /** Days of a year for daily figures. */ days: number }
const M = (code: string, label: string, effect: MoneyEffect, calc: Calc): Measure => ({ code, label, effect, calc, uomCategory: '', uom: '', unit: '', active: true });
export const DEFAULT_OPP: OppRules = {
    every: 'month', count: 6, days: 365,
    measures: [
        M('STOP', 'Unplanned stops', 'loses', 'qty'), M('SLOW', 'Running below speed', 'loses', 'qty'), M('NOTSERVED', 'Orders not served', 'loses', 'margin'), M('REJECT', 'Rejects and rework', 'loses', 'qty'), M('WASTE', 'Material waste', 'loses', 'qty'), M('STOCK', 'Stock losses and expiry', 'loses', 'amount'), M('CLAIMS', 'Customer claims and returns', 'loses', 'amount'), M('FINES', 'Fines and penalties', 'loses', 'amount'),
        M('ENERGY', 'Energy used above normal', 'extra', 'qty'), M('WATER', 'Water used above normal', 'extra', 'qty'), M('REPAIR', 'Repairs and spare parts', 'extra', 'amount'), M('OVERTIME', 'Overtime and extra labour', 'extra', 'qty'), M('HIRE', 'Hire and outside work', 'extra', 'amount'),
        M('OUTPUT', 'More output sold', 'earns', 'margin'), M('NEWSALES', 'New products or customers', 'earns', 'margin'), M('RENT', 'Rent or service income', 'earns', 'amount'), M('BYPROD', 'By-products and scrap sold', 'earns', 'qty'),
        M('LESSENERGY', 'Less energy', 'saves', 'qty'), M('LESSWATER', 'Less water', 'saves', 'qty'), M('LESSMAT', 'Less material', 'saves', 'qty'), M('LESSTIME', 'Less labour time', 'saves', 'qty'), M('LESSUPKEEP', 'Lower maintenance cost', 'saves', 'amount'), M('LESSHIRE', 'Less hire and outside work', 'saves', 'amount'), M('LESSSTOCK', 'Less stock to hold', 'saves', 'amount'),
    ],
};
export function readOppRules(raw: unknown): OppRules {
    if (raw === undefined || raw === null) return DEFAULT_OPP;
    const o = obj(raw), count = Number(o.count), days = Number(o.days), seen = new Set<string>();
    if (!own(EVERY, txt(o.every))) fail('Opportunity analysis: choose the usual period.');
    if (!Number.isInteger(count) || count < 1 || count > MAX_PERIODS) fail(`Opportunity analysis: use 1 to ${MAX_PERIODS} periods.`);
    if (!Number.isInteger(days) || days < 1 || days > 366) fail('Opportunity analysis: a year has 1 to 366 days.');
    const measures = arr(o.measures).slice(0, 80).map((x, i): Measure => {
        const label = txt(x.label, 80), code = txt(x.code, 12).toUpperCase().replace(/[^A-Z0-9]/g, '') || `M${i + 1}`, effect = txt(x.effect), calc = txt(x.calc);
        if (label.length < 3) fail(`Opportunity ${i + 1}: enter a name.`);
        if (seen.has(code)) fail(`${label}: its code is used twice.`); seen.add(code);
        if (!own(EFFECT, effect) || effect === 'none') fail(`${label}: choose what it does to money.`);
        if (!own(CALC, calc)) fail(`${label}: choose how it is counted.`);
        const uom = calc === 'amount' ? '' : txt(x.uom, 20);
        return { code, label, effect: effect as MoneyEffect, calc: calc as Calc, uomCategory: uom ? txt(x.uomCategory, 20) : '', uom, unit: uom ? txt(x.unit, 40) : '', active: x.active !== false };
    });
    if (!measures.some((x) => x.active && sideOf(x.effect) === 'loss') || !measures.some((x) => x.active && sideOf(x.effect) === 'gain')) fail('Opportunity analysis: keep at least one loss and one gain in use.');
    return { measures, every: txt(o.every) as Every, count, days };
}

// ----- One line -----

export interface OppLine {
    id: string; /** Empty for a line that people named themselves. */ measure: string; label: string; effect: MoneyEffect; calc: Calc; uomCategory: string; uom: string; unit: string; /** Value or selling price of one. */ price: number; /** Cost to make one, for a margin. */ cost: number;
    every: Every; count: number; /** First day of the first period. */ start: string; mode: 'each' | 'total'; /** Blank is not known, 0 is nothing. */ values: Array<number | null>; total: number; days: number; /** How much of it the project takes away or brings. */ share: number; source: Source; note: string; mark?: Mark;
}
export function readOppLine(raw: unknown, i = 0): OppLine {
    const o = obj(raw), count = Math.max(1, Math.min(MAX_PERIODS, Math.round(Number(o.count)) || 1)), given = Array.isArray(o.values) ? o.values : [], mode = o.mode === 'total' ? 'total' : 'each', calc = (own(CALC, txt(o.calc)) ? txt(o.calc) : 'amount') as Calc, effect = txt(o.effect), share = Number(o.share), mark = readMark(o.mark), kept = calc !== 'amount';
    return {
        id: /^[A-Za-z0-9]{1,16}$/.test(txt(o.id, 20)) ? txt(o.id, 20) : `o${i + 1}`, measure: txt(o.measure, 12), label: txt(o.label, 120), effect: (own(EFFECT, effect) && effect !== 'none' ? effect : 'loses') as MoneyEffect, calc, uomCategory: kept ? txt(o.uomCategory, 20) : '', uom: kept ? txt(o.uom, 20) : '', unit: kept ? txt(o.unit, 40) : '', price: kept ? pos(o.price) : 0, cost: calc === 'margin' ? pos(o.cost) : 0,
        every: (own(EVERY, txt(o.every)) ? txt(o.every) : 'month') as Every, count, start: /^\d{4}-\d{2}-\d{2}$/.test(txt(o.start)) ? txt(o.start) : '', mode, values: mode === 'total' ? [] : Array.from({ length: count }, (_, k) => { const v = given[k]; return v === null || v === undefined || txt(v) === '' || !Number.isFinite(Number(v)) ? null : pos(v); }), total: mode === 'total' ? pos(o.total) : 0,
        days: Math.max(1, Math.min(366, Math.round(Number(o.days)) || 365)), share: o.share === undefined || txt(o.share) === '' || !Number.isFinite(share) ? 100 : r2(Math.max(0, Math.min(100, share))), source: (own(SOURCE, txt(o.source)) ? txt(o.source) : 'estimate') as Source, note: txt(o.note, 600), ...(mark ? { mark } : {}),
    };
}
export const perYearOf = (l: Pick<OppLine, 'every' | 'days'>) => (l.every === 'day' ? l.days : EVERY[l.every].year);
/** What one unit is worth. Counting full sales would overstate a gain, so a margin takes off the cost to make it. */
export const worthOf = (l: Pick<OppLine, 'calc' | 'price' | 'cost'>) => (l.calc === 'amount' ? 1 : l.calc === 'margin' ? Math.max(0, l.price - l.cost) : l.price);
export interface Annual { /** Periods with a figure. */ filled: number; /** Average of one period, in the unit of the line. */ average: number; /** A year in the unit of the line. */ quantity: number; /** A year in money. */ full: number; /** The part that counts for the project. */ yearly: number }
export function annualOf(l: OppLine): Annual {
    const known = l.values.filter((v): v is number => v !== null), filled = l.mode === 'total' ? (l.total > 0 ? l.count : 0) : known.length, sum = l.mode === 'total' ? l.total : known.reduce((a, b) => a + b, 0), average = filled ? sum / filled : 0, quantity = average * perYearOf(l), full = quantity * worthOf(l);
    return { filled, average, quantity: r2(quantity), full: r2(full), yearly: r2((full * l.share) / 100) };
}
const iso = (d: Date) => d.toISOString().slice(0, 10), MONTHS: Partial<Record<Every, number>> = { month: 1, quarter: 3, half: 6, year: 12 };
/** The first day of period n after a start. */
export function periodStart(start: string, every: Every, n: number): string {
    const d = new Date(`${start}T00:00:00Z`), m = MONTHS[every];
    if (m) { const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n * m); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); } else d.setUTCDate(d.getUTCDate() + n * (every === 'week' ? 7 : 1));
    return iso(d);
}
/** The last complete periods for a loss, the coming ones for a gain. */
export function usualStart(side: Side, every: Every, count: number, today: string): string {
    const m = MONTHS[every], first = m ? `${today.slice(0, 7)}-01` : today;
    return side === 'gain' ? (m ? periodStart(first, 'month', 1) : periodStart(today, 'day', 1)) : periodStart(first, every, -count);
}
export function periodName(l: Pick<OppLine, 'start' | 'every'>, n: number): string {
    if (!l.start) return `${EVERY[l.every].one} ${n + 1}`;
    const at = periodStart(l.start, l.every, n), f = (d: string, x: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...x });
    if (l.every === 'day' || l.every === 'week') return `${l.every === 'week' ? 'From ' : ''}${f(at, { day: 'numeric', month: 'short', year: '2-digit' })}`;
    if (l.every === 'month') return f(at, { month: 'short', year: 'numeric' });
    return `${f(at, { month: 'short', year: '2-digit' })} to ${f(periodStart(periodStart(at, l.every, 1), 'day', -1), { month: 'short', year: '2-digit' })}`;
}
/** Change of the second half of the periods against the first. Null where there is too little to say. */
export function trendOf(l: OppLine): number | null {
    const v = l.values.filter((x): x is number => x !== null); if (l.mode === 'total' || v.length < 4) return null;
    const h = Math.floor(v.length / 2), avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length, a = avg(v.slice(0, h)), b = avg(v.slice(-h));
    return a > 0 ? Math.round(((b - a) / a) * 1000) / 10 : null;
}
/** How far the figures carry: a full year of measured or recorded figures is 100. An estimate never passes 40. */
export function evidenceOf(l: OppLine): number { const covered = Math.min(1, annualOf(l).filled / perYearOf(l)); return Math.round(covered * { measured: 100, records: 100, quoted: 80, estimate: 40 }[l.source]); }
export function oppGap(l: OppLine): string {
    const a = annualOf(l), name = l.label || 'Opportunity';
    return l.label.length < 3 ? 'Choose or name what is lost or gained.' : l.calc !== 'amount' && !l.uom ? `${name}: choose the unit.` : l.calc !== 'amount' && !(l.price > 0) ? `${name}: enter what one is worth.` : l.calc === 'margin' && l.price <= l.cost ? `${name}: the selling price must be above the cost to make it.` : !a.filled ? `${name}: enter at least one figure.` : !(l.share > 0) ? `${name}: enter the share that the project changes.` : '';
}
/** What was typed before there was an analysis becomes one line: the total of a year. */
export function fromOld(o: Obj, name: string): OppLine[] {
    const effect = txt(o.effect); if (!own(EFFECT, effect) || effect === 'none') return [];
    const line = (x: Obj) => [readOppLine({ id: 'o1', label: name || EFFECT[effect as Effect], effect, every: 'year', count: 1, mode: 'total', ...x })], qty = pos(o.yearQty), price = pos(o.price), cost = effect === 'earns' ? pos(o.cost) : 0, worth = Math.max(0, price - cost);
    if (o.how === 'qty') return qty > 0 && worth > 0 ? (txt(o.uom) ? line({ calc: effect === 'earns' ? 'margin' : 'qty', uomCategory: o.uomCategory, uom: o.uom, unit: o.unit, price, cost, total: qty }) : line({ calc: 'amount', total: r2(qty * worth) })) : [];
    return pos(o.yearly) > 0 ? line({ calc: 'amount', total: pos(o.yearly) }) : [];
}

/** Kinds come from the list of the organization, and daily figures count its days of a year. */
export function settleOpp(needs: Array<{ id: string; name: string; opp: OppLine[] }>, had: Array<{ id: string; opp: OppLine[] }>, rules: OppRules): void {
    for (const n of needs) for (const l of n.opp) {
        const m = l.measure ? rules.measures.find((x) => x.code === l.measure) : null, was = had.find((x) => x.id === n.id)?.opp.some((x) => x.id === l.id && x.measure === l.measure);
        if (l.measure && !m?.active && !was) fail(`${n.name}: choose losses and gains from the list.`);
        l.days = rules.days; const gap = oppGap(l); if (gap) fail(gap);
    }
}

// ----- All lines together -----

export interface OppRow { need: string; needName: string; line: OppLine; annual: Annual; side: Side; /** Of everything that counts for the project. */ pct: number; trend: number | null; evidence: number }
export interface OppView { rows: OppRow[]; total: number; losses: number; gains: number; /** What the losses cost in full, whatever the project takes away. */ lossFull: number; perMonth: number; evidence: number; /** The lines that make 80% of the money. */ few: number }
export function analyse(needs: Array<{ id: string; name: string; opp: OppLine[] }>): OppView {
    const raw = needs.flatMap((n) => n.opp.map((line) => ({ need: n.id, needName: n.name, line, annual: annualOf(line), side: sideOf(line.effect), trend: trendOf(line), evidence: evidenceOf(line) }))), total = r2(raw.reduce((s, x) => s + x.annual.yearly, 0)), of = (s: Side) => r2(raw.filter((x) => x.side === s).reduce((a, x) => a + x.annual.yearly, 0));
    const rows = raw.map((x) => ({ ...x, pct: total > 0 ? Math.round((x.annual.yearly / total) * 1000) / 10 : 0 })).sort((a, b) => b.annual.yearly - a.annual.yearly), lossFull = r2(raw.filter((x) => x.side === 'loss').reduce((a, x) => a + x.annual.full, 0));
    let run = 0, few = 0; for (const x of rows) { if (total > 0 && run >= total * 0.8) break; run += x.annual.yearly; few++; }
    return { rows, total, losses: of('loss'), gains: of('gain'), lossFull, perMonth: r2(total / 12), evidence: total > 0 ? Math.round(rows.reduce((s, x) => s + x.evidence * x.annual.yearly, 0) / total) : 0, few };
}
