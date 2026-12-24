/**
 * The MEMS procurement standard: the locked minimum every organization buys under, the legal additions a legal entity
 * must follow on top of it, and the pure arithmetic of receipts. No database access, shared by the server and the screens.
 *
 * Three layers decide a purchase and the strictest wins:
 *   1. the locked standard below (never configurable),
 *   2. the legal additions of the buying legal entity (verified by an appointed expert, they can only tighten),
 *   3. the organization's own limits, which may tighten and never loosen the first two.
 */

export type Profile = 'private' | 'public';
export const STANDARD_VERSION = '2026.12';

export interface Limits {
    minQuotes: number;
    openers: number;
    independentOpener: boolean;
    evaluationDays: number;
    standstillDays: number;
    /** How long an open tender stays open after it is published. */
    tenderDays: number;
    maxAdvancePct: number;
    recordsYears: number;
    maxTolerancePct: number;
    maxRatifyDays: number;
    minCommittee: number;
    maxLineIncreasePct: number;
    maxTotalIncreasePct: number;
    /** An electronic tax invoice is needed before a supplier invoice can be approved. */
    taxInvoice: boolean;
    taxInvoiceLabel: string;
}
const BASE: Limits = {
    minQuotes: 3, openers: 2, independentOpener: false, evaluationDays: 0, standstillDays: 0, tenderDays: 14, maxAdvancePct: 20, recordsYears: 6,
    maxTolerancePct: 5, maxRatifyDays: 7, minCommittee: 3, maxLineIncreasePct: 15, maxTotalIncreasePct: 25, taxInvoice: false, taxInvoiceLabel: '',
};
export const STANDARD: Record<Profile, Limits> = {
    private: BASE,
    public: { ...BASE, openers: 3, independentOpener: true, evaluationDays: 30, standstillDays: 14, tenderDays: 30 },
};
export const MIN_SPLIT_DAYS = 7;
/** Days a published tender waits between the award notice and the contract, so that companies can complain. */
export const TENDER_STANDSTILL = 10;

// ----- Legal additions -----

export type AdditionKind = 'tax_invoice' | 'min_quotes' | 'openers' | 'evaluation_days' | 'standstill_days' | 'tender_days' | 'max_advance_pct' | 'records_years' | 'note';
export const ADDITION_KINDS: Array<{ kind: AdditionKind; label: string; unit: string; min: number; max: number; enforced: boolean; hint: string }> = [
    { kind: 'tax_invoice', label: 'Electronic tax invoice required', unit: '', min: 0, max: 0, enforced: true, hint: 'A supplier invoice is held until its electronic tax invoice number or an exemption reason is recorded.' },
    { kind: 'min_quotes', label: 'Minimum quotations', unit: 'quotations', min: 3, max: 20, enforced: true, hint: 'More quotations than the standard asks for.' },
    { kind: 'openers', label: 'People opening sealed prices', unit: 'people', min: 2, max: 7, enforced: true, hint: 'Sealed prices open only when this many authorized people confirm.' },
    { kind: 'evaluation_days', label: 'Longest evaluation period', unit: 'days', min: 1, max: 180, enforced: true, hint: 'A recommendation is refused after this many days from closing.' },
    { kind: 'standstill_days', label: 'Wait between award notice and contract', unit: 'days', min: 1, max: 90, enforced: true, hint: 'A requisition cannot be made before the wait has passed.' },
    { kind: 'tender_days', label: 'Open tender: shortest time to answer', unit: 'days', min: 14, max: 120, enforced: true, hint: 'A tender is not published with a closing time earlier than this.' },
    { kind: 'max_advance_pct', label: 'Highest supplier advance', unit: '% of the order', min: 0, max: 20, enforced: true, hint: 'A lower ceiling than the standard 20%.' },
    { kind: 'records_years', label: 'Keep purchasing records', unit: 'years', min: 6, max: 50, enforced: false, hint: 'Shown on records. MEMS never deletes purchasing records by itself.' },
    { kind: 'note', label: 'Other legal requirement', unit: '', min: 0, max: 0, enforced: false, hint: 'Shown to buyers and approvers. It is checked by people, not by MEMS.' },
];
export interface Addition { kind: AdditionKind; value: number; title: string; source: string; startsOn: string }
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Validates legal additions; throws an Error with the message to show. */
export function readAdditions(raw: unknown): Addition[] {
    if (!Array.isArray(raw)) return [];
    if (raw.length > 40) throw new Error('At most 40 legal additions.');
    const seen = new Set<string>();
    return raw.map((x, i) => {
        const v = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
        const def = ADDITION_KINDS.find((k) => k.kind === v.kind);
        const at = `Legal addition ${i + 1}`;
        if (!def) throw new Error(`${at}: choose what it requires.`);
        const title = text(v.title, 160) || def.label;
        const source = text(v.source, 240);
        const startsOn = String(v.startsOn ?? '');
        if (source.length < 5) throw new Error(`${at}: name the law or regulation it comes from.`);
        if (!DATE.test(startsOn) || Number.isNaN(Date.parse(startsOn))) throw new Error(`${at}: enter the date it applies from.`);
        if (def.kind === 'note' && text(v.title, 160).length < 10) throw new Error(`${at}: describe the requirement.`);
        const value = def.unit ? Number(v.value) : 0;
        if (def.unit && (!Number.isInteger(value) || value < def.min || value > def.max)) throw new Error(`${at}: enter a whole number from ${def.min} to ${def.max}.`);
        const key = def.kind === 'note' ? `note|${title}` : def.kind;
        if (seen.has(`${key}|${startsOn}`)) throw new Error(`${at}: listed twice for the same date.`);
        seen.add(`${key}|${startsOn}`);
        return { kind: def.kind, value, title, source, startsOn };
    });
}

/** The limits in force on a day: the standard for the profile, tightened by the verified additions. Never looser. */
export function effectiveLimits(profile: Profile, additions: Addition[], day: string): Limits {
    const out: Limits = { ...STANDARD[profile] };
    for (const a of additions) {
        if (a.startsOn > day) continue;
        if (a.kind === 'min_quotes') out.minQuotes = Math.max(out.minQuotes, a.value);
        else if (a.kind === 'openers') out.openers = Math.max(out.openers, a.value);
        else if (a.kind === 'evaluation_days') out.evaluationDays = out.evaluationDays ? Math.min(out.evaluationDays, a.value) : a.value;
        else if (a.kind === 'standstill_days') out.standstillDays = Math.max(out.standstillDays, a.value);
        else if (a.kind === 'tender_days') out.tenderDays = Math.max(out.tenderDays, a.value);
        else if (a.kind === 'max_advance_pct') out.maxAdvancePct = Math.min(out.maxAdvancePct, a.value);
        else if (a.kind === 'records_years') out.recordsYears = Math.max(out.recordsYears, a.value);
        else if (a.kind === 'tax_invoice') { out.taxInvoice = true; out.taxInvoiceLabel = a.title; }
    }
    return out;
}
/** Several legal entities in one purchase: the strictest limit of each. */
export function strictest(list: Limits[]): Limits {
    if (!list.length) return { ...BASE };
    return list.reduce((a, b) => ({
        minQuotes: Math.max(a.minQuotes, b.minQuotes), openers: Math.max(a.openers, b.openers), independentOpener: a.independentOpener || b.independentOpener,
        evaluationDays: a.evaluationDays && b.evaluationDays ? Math.min(a.evaluationDays, b.evaluationDays) : a.evaluationDays || b.evaluationDays,
        standstillDays: Math.max(a.standstillDays, b.standstillDays), tenderDays: Math.max(a.tenderDays, b.tenderDays), maxAdvancePct: Math.min(a.maxAdvancePct, b.maxAdvancePct), recordsYears: Math.max(a.recordsYears, b.recordsYears),
        maxTolerancePct: Math.min(a.maxTolerancePct, b.maxTolerancePct), maxRatifyDays: Math.min(a.maxRatifyDays, b.maxRatifyDays), minCommittee: Math.max(a.minCommittee, b.minCommittee),
        maxLineIncreasePct: Math.min(a.maxLineIncreasePct, b.maxLineIncreasePct), maxTotalIncreasePct: Math.min(a.maxTotalIncreasePct, b.maxTotalIncreasePct),
        taxInvoice: a.taxInvoice || b.taxInvoice, taxInvoiceLabel: a.taxInvoiceLabel || b.taxInvoiceLabel,
    }));
}

// ----- Money and quantity arithmetic -----

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Splits an amount over weights to the cent; the largest share takes the rounding difference. */
export function allocate(amount: number, weights: number[]): number[] {
    const total = weights.reduce((s, w) => s + Math.max(0, w), 0);
    if (!(total > 0) || !(amount > 0)) return weights.map(() => 0);
    const out = weights.map((w) => r2((amount * Math.max(0, w)) / total));
    const diff = r2(amount - out.reduce((s, x) => s + x, 0));
    if (diff) { const i = weights.indexOf(Math.max(...weights)); out[i] = r2(out[i] + diff); }
    return out;
}

/** Charges that belong in the cost of the goods. Recoverable VAT and unnamed taxes never do. */
const LANDED = new Set(['FREIGHT', 'INSURANCE', 'CLEARING', 'PORT', 'PACKAGING', 'INSTALLATION', 'OTHER_CHARGE', 'IMPORT_DUTY', 'IDF', 'RDL', 'EXCISE']);
export const landedTotal = (charges: Array<{ code?: unknown; amount?: unknown }>) => r2(charges.filter((c) => LANDED.has(String(c.code))).reduce((s, c) => s + (Number(c.amount) || 0), 0));
export const recoverableTax = (charges: Array<{ code?: unknown; amount?: unknown }>) => r2(charges.filter((c) => c.code === 'VAT' || c.code === 'OTHER_TAX').reduce((s, c) => s + (Number(c.amount) || 0), 0));
export type LandedBasis = 'value' | 'quantity' | 'weight';
export interface LandedLine { no: number; quantity: number; total: number; weightKg?: number }
/** The freight, duty and other landed cost of each whole order line, in the order currency. */
export function landedByLine(lines: LandedLine[], charges: Array<{ code?: unknown; amount?: unknown }>, basis: LandedBasis): Map<number, number> {
    const amount = landedTotal(charges);
    const weigh = basis === 'quantity' ? lines.map((l) => l.quantity) : basis === 'weight' ? lines.map((l) => (l.weightKg ?? 0) * l.quantity) : lines.map((l) => l.total);
    const usable = weigh.every((w) => w > 0) ? weigh : lines.map((l) => l.total);
    const parts = allocate(amount, usable);
    return new Map(lines.map((l, i) => [l.no, parts[i]]));
}
/** The landed cost of receiving `qty` when `received` was received before: cumulative, so partial receipts add up exactly. */
export function landedForReceipt(lineLanded: number, ordered: number, received: number, qty: number): number {
    if (!(ordered > 0) || !(lineLanded > 0)) return 0;
    const upTo = (q: number) => r2((lineLanded * Math.min(ordered, q)) / ordered);
    return r2(upTo(received + qty) - upTo(received));
}

// ----- Units at receipt -----

export interface UnitDef { code: string; label: string; symbol: string; baseUnit: string; multiplier: number }
const same = (u: UnitDef, v: string) => [u.code, u.label, u.symbol].some((x) => x === v) || [u.code, u.label].some((x) => x.toLowerCase() === v.toLowerCase());
export const findUnit = (units: UnitDef[], v: string) => units.find((u) => same(u, v)) ?? null;
/** How many ordered units one delivered unit is, from the unit registry; null when the registry cannot say. */
export function registryFactor(units: UnitDef[], delivered: string, ordered: string): number | null {
    if (delivered === ordered) return 1;
    const a = findUnit(units, delivered), b = findUnit(units, ordered);
    if (!a || !b || a.baseUnit !== b.baseUnit || !(a.multiplier > 0) || !(b.multiplier > 0)) return null;
    return a.multiplier / b.multiplier;
}
export const convertQty = (qty: number, factor: number) => Math.round(qty * factor * 1e4) / 1e4;

// ----- Services received in parts -----

export type ServiceBasis = 'quantity' | 'amount' | 'percent' | 'milestone';
export interface Milestone { id: string; name: string; pct: number }
export function readMilestones(raw: unknown): Milestone[] {
    const list = (Array.isArray(raw) ? raw : []).map((x, i) => ({ id: `M${i + 1}`, name: text((x as Record<string, unknown>)?.name, 100), pct: r2(Number((x as Record<string, unknown>)?.pct)) }));
    if (list.length < 1 || list.length > 20) throw new Error('Enter 1 to 20 milestones.');
    if (list.some((m) => m.name.length < 3 || !(m.pct > 0))) throw new Error('Give every milestone a name and a percentage above zero.');
    if (r2(list.reduce((s, m) => s + m.pct, 0)) !== 100) throw new Error('The milestones must add up to 100%.');
    return list;
}
/**
 * What one part of a service line is worth and the quantity it stands for. `left` is the amount not yet received or
 * waiting for acceptance. Throws an Error with the message to show.
 */
export function servicePart(a: { basis: ServiceBasis; total: number; quantity: number; price: number; left: number; amount?: number; pct?: number; milestones?: Milestone[]; done?: string[]; milestoneIds?: string[] }): { amount: number; qty: number } {
    let amount = 0;
    if (a.basis === 'amount') amount = r2(Number(a.amount));
    else if (a.basis === 'percent') {
        const pct = Number(a.pct);
        if (!(pct > 0) || pct > 100) throw new Error('enter a percentage above 0 and up to 100.');
        amount = r2((a.total * pct) / 100);
    } else if (a.basis === 'milestone') {
        const ids = a.milestoneIds ?? [];
        if (!ids.length) throw new Error('choose the milestone that was reached.');
        const all = a.milestones ?? [];
        for (const id of ids) {
            if (!all.some((m) => m.id === id)) throw new Error('that milestone is not on the order.');
            if ((a.done ?? []).includes(id)) throw new Error(`milestone ${all.find((m) => m.id === id)!.name} is already recorded.`);
        }
        const last = all.every((m) => ids.includes(m.id) || (a.done ?? []).includes(m.id));
        amount = last ? a.left : r2(all.filter((m) => ids.includes(m.id)).reduce((s, m) => s + (a.total * m.pct) / 100, 0));
    }
    if (!(amount > 0)) throw new Error('enter an amount above zero.');
    // Percentages of a rounded total may miss the balance by a cent; that cent belongs to the last part.
    if (amount > a.left && amount - a.left <= 0.011) amount = a.left;
    if (amount > a.left) throw new Error(`only ${a.left} is left on this line (some may be waiting for acceptance).`);
    if (!(a.price > 0)) throw new Error('the line has no price.');
    return { amount, qty: r6(amount / a.price) };
}

/** Exchange difference when a payable booked at one rate is settled at another: above zero is a loss. */
export const fxDifference = (docAmount: number, bookedRate: number, paidRate: number) => r2(r2(docAmount * paidRate) - r2(docAmount * bookedRate));

/** An amendment may raise a line by at most 15% and the order by at most 25% over the first approved version. */
export function amendmentProblems(first: { lines: Array<{ no: number; quantity: number }>; total: number }, now: { lines: Array<{ no: number; quantity: number }>; total: number }, l: Pick<Limits, 'maxLineIncreasePct' | 'maxTotalIncreasePct'>): string[] {
    const out: string[] = [];
    for (const x of now.lines) {
        const was = first.lines.find((y) => y.no === x.no);
        if (was && was.quantity > 0 && x.quantity > was.quantity * (1 + l.maxLineIncreasePct / 100) + 1e-9) out.push(`Line ${x.no} is more than ${l.maxLineIncreasePct}% above the quantity first ordered (${was.quantity}).`);
    }
    if (first.total > 0 && now.total > first.total * (1 + l.maxTotalIncreasePct / 100) + 0.005) out.push(`The order is more than ${l.maxTotalIncreasePct}% above the value first approved.`);
    return out;
}
