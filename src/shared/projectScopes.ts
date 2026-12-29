/** A project's purchasing scopes and their estimates. Shared by the screen and server. */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {};
const text = (v: unknown, max = 160) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const num = (v: unknown, max = 1e13) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0; };
const money = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
/** The database gives the keys of a map in any order. One order here keeps two readings of a line the same, and an approval valid. */
export const inOrder = (v: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const attrs = (v: unknown) => Object.fromEntries(Object.entries(inOrder(obj(v))).slice(0, 80).filter(([k]) => /^[a-zA-Z0-9_.-]{1,80}$/.test(k)).map(([k, a]) => [k, Array.isArray(a) ? a.slice(0, 40).map((x) => text(x, 300)) : typeof a === 'boolean' || typeof a === 'number' ? a : text(a, 1000)]));

export type ScopeKind = 'material' | 'asset' | 'labor' | 'service';
export type ScopeCostMode = 'fixed' | 'included' | 'percentage' | 'hours';
export interface ScopeLine {
    id: string; kind: ScopeKind; name: string; note: string;
    category: string; categoryName: string; subcategory: string; subcategoryName: string;
    familyCode: string; itemCode: string; materialId: string; materialName: string; attributes: Record<string, unknown>; /** The catalogue attributes chosen as relevant at this stage. Missing: not chosen yet. */ relevant?: string[]; entryGaps: string[]; extraAttributes: Array<{ name: string; value: string; unit: string }>;
    quantity: number; unit: string; unitName: string; mode: ScopeCostMode; unitPrice: number;
    percentage: number; percentageBase: 'scope' | 'amount' | 'parent'; baseAmount: number;
    /** Labor is estimated for one material, asset or service in this scope. */ parentId: string; specialization: string; baseRate: number; overtimeFactor: number; doubleFactor: number;
    normalHours: number; overtimeHours: number; doubleHours: number;
    /** The lines of a labor entry, each a specialization with its own cost. Missing: an entry from before, which is one line itself. */ parts?: LaborPart[];
    /** Taxes of Finance that apply. Missing: not answered yet. Empty: none applies. */ taxes?: LineTax[];
    /** Prices are typed in this currency and carried at this rate to the currency of the project. Missing: the currency of the project. */ currency?: string; fx?: number; fxAt?: string;
}
/** What one line of labor is and costs. */
export type LaborPart = Pick<ScopeLine, 'id' | 'note' | 'specialization' | 'mode' | 'quantity' | 'unitPrice' | 'percentage' | 'percentageBase' | 'baseAmount' | 'baseRate' | 'overtimeFactor' | 'doubleFactor' | 'normalHours' | 'overtimeHours' | 'doubleHours' | 'taxes' | 'currency' | 'fx' | 'fxAt'>;
export const partOf = (l: ScopeLine, id: string): LaborPart => ({ id, note: l.note, specialization: l.specialization, mode: l.mode, quantity: 1, unitPrice: l.mode === 'fixed' ? l.quantity * l.unitPrice : l.unitPrice, percentage: l.percentage, percentageBase: l.percentageBase, baseAmount: l.baseAmount, baseRate: l.baseRate, overtimeFactor: l.overtimeFactor, doubleFactor: l.doubleFactor, normalHours: l.normalHours, overtimeHours: l.overtimeHours, doubleHours: l.doubleHours, ...(l.taxes ? { taxes: l.taxes } : {}), ...(l.currency ? { currency: l.currency, fx: l.fx, fxAt: l.fxAt } : {}) });
/** The lines that carry the cost: those of a labor entry, or the line itself. */
export const costLines = (l: ScopeLine): ScopeLine[] => (l.parts ? l.parts.map((x) => ({ ...blankScopeLine('labor', l.id), name: `${l.name}, ${x.specialization}`, parentId: l.parentId, ...x, id: l.id })) : [l]);
/** A tax of the Finance configuration, with the rate it had when it was chosen. */
export interface LineTax { /** Tax and rate: VAT.STD */ code: string; name: string; rate: number; /** Worked out on the cost, or on the cost and the taxes before it. */ on: 'cost' | 'running'; /** Kept back from the supplier, so no extra cost. */ held: boolean }
export interface ScopeTax { id: string; name: string; basis: 'amount' | 'percent'; value: number }
export interface ScopeDetails { estimate: 'original' | 'detailed'; lines: ScopeLine[]; taxes?: ScopeTax[] }
export interface ProjectWorkSetup { start: string; end: string; workStart: string; workEnd: string; workingDays: number[]; weeklyHours: number; overtimeBasis: 'daily' | 'weekly' }

export const blankScopeLine = (kind: ScopeKind, id: string): ScopeLine => ({ id, kind, name: '', note: '', category: '', categoryName: '', subcategory: '', subcategoryName: '', familyCode: '', itemCode: '', materialId: '', materialName: '', attributes: {}, entryGaps: [], extraAttributes: [], quantity: 1, unit: '', unitName: '', mode: kind === 'labor' ? 'hours' : 'fixed', unitPrice: 0, percentage: 0, percentageBase: 'scope', baseAmount: 0, parentId: '', specialization: '', baseRate: 0, overtimeFactor: 1.5, doubleFactor: 2, normalHours: 0, overtimeHours: 0, doubleHours: 0 });
const readLineTaxes = (v: unknown): LineTax[] => { const seen = new Set<string>(); return (Array.isArray(v) ? v : []).slice(0, 20).map((x): LineTax => { const t = obj(x); return { code: text(t.code, 30), name: text(t.name, 160), rate: num(t.rate, 100), on: t.on === 'running' ? 'running' : 'cost', held: t.held === true }; }).filter((t) => /^[A-Z0-9_]{2,12}\.[A-Z0-9_]{2,16}$/.test(t.code) && !seen.has(t.code) && !!seen.add(t.code)); };
export function readScope(v: unknown): ScopeDetails | undefined {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
    const s = obj(v), seen = new Set<string>();
    const read = (raw: unknown): ScopeLine => {
        const l = obj(raw), kind: ScopeKind = l.kind === 'material' || l.kind === 'asset' || l.kind === 'labor' ? l.kind : 'service', b = blankScopeLine(kind, text(l.id, 12));
        return { ...b, name: text(l.name), note: text(l.note, 2000), category: text(l.category, 40), categoryName: text(l.categoryName, 120), subcategory: text(l.subcategory, 40), subcategoryName: text(l.subcategoryName, 120), familyCode: text(l.familyCode, 80), itemCode: text(l.itemCode, 80), materialId: text(l.materialId, 80), materialName: text(l.materialName, 160), attributes: attrs(l.attributes), ...(Array.isArray(l.relevant) ? { relevant: [...new Set(l.relevant.slice(0, 200).map((x) => text(x, 80)).filter((x) => /^[a-zA-Z0-9_.-]{1,80}$/.test(x)))] } : {}), entryGaps: (Array.isArray(l.entryGaps) ? l.entryGaps : []).slice(0, 80).map((x) => text(x, 120)), extraAttributes: (Array.isArray(l.extraAttributes) ? l.extraAttributes : []).slice(0, 40).map((v) => { const a = obj(v); return { name: text(a.name, 120), value: text(a.value, 300), unit: text(a.unit, 40) }; }).filter((a) => a.name || a.value), quantity: num(l.quantity, 1e12), unit: text(l.unit, 20), unitName: text(l.unitName, 40), mode: l.mode === 'included' || l.mode === 'percentage' || l.mode === 'hours' ? l.mode : 'fixed', unitPrice: num(l.unitPrice), percentage: num(l.percentage, 10000), percentageBase: l.percentageBase === 'amount' ? 'amount' : l.percentageBase === 'parent' && kind === 'labor' ? 'parent' : 'scope', baseAmount: num(l.baseAmount), parentId: /^L\d{1,4}$/.test(text(l.parentId, 12)) ? text(l.parentId, 12) : '', specialization: text(l.specialization), baseRate: num(l.baseRate), overtimeFactor: num(l.overtimeFactor, 100), doubleFactor: num(l.doubleFactor, 100), normalHours: num(l.normalHours, 1e8), overtimeHours: num(l.overtimeHours, 1e8), doubleHours: num(l.doubleHours, 1e8), ...(Array.isArray(l.taxes) ? { taxes: readLineTaxes(l.taxes) } : {}), ...(/^[A-Z]{3}$/.test(text(l.currency, 3)) ? { currency: text(l.currency, 3), fx: num(l.fx, 1e9), fxAt: text(l.fxAt, 30) } : {}) };
    };
    const lines = (Array.isArray(s.lines) ? s.lines : []).slice(0, 100).map((raw): ScopeLine => {
        const l = read(raw), parts = obj(raw).parts; if (l.kind !== 'labor' || !Array.isArray(parts)) return l;
        // The entry itself carries no cost once it has lines.
        const ids = new Set<string>(); return { ...blankScopeLine('labor', l.id), name: l.name, note: l.note, parentId: l.parentId, category: l.category, categoryName: l.categoryName, subcategory: l.subcategory, subcategoryName: l.subcategoryName, parts: parts.slice(0, 30).map((x) => partOf(read({ ...obj(x), kind: 'labor' }), text(obj(x).id, 8))).filter((x) => /^C\d{1,3}$/.test(x.id) && !ids.has(x.id) && !!ids.add(x.id)) };
    }).filter((l) => /^L\d{1,4}$/.test(l.id) && !seen.has(l.id) && !!seen.add(l.id));
    const taxIds = new Set<string>(), taxes = (Array.isArray(s.taxes) ? s.taxes : []).slice(0, 15).map((raw): ScopeTax => { const t = obj(raw); return { id: text(t.id, 12), name: text(t.name, 120), basis: t.basis === 'percent' ? 'percent' : 'amount', value: num(t.value, t.basis === 'percent' ? 100 : 1e13) }; }).filter((t) => /^X\d{1,4}$/.test(t.id) && !taxIds.has(t.id) && !!taxIds.add(t.id));
    return { estimate: s.estimate === 'detailed' ? 'detailed' : 'original', lines, ...(taxes.length ? { taxes } : {}) };
}
const iso = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(text(v, 10)) && !Number.isNaN(Date.parse(text(v, 10))) ? text(v, 10) : '';
const clock = (v: unknown) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text(v, 5)) ? text(v, 5) : '';
export function readWorkSetup(v: unknown): ProjectWorkSetup | undefined {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
    const x = obj(v);
    return { start: iso(x.start), end: iso(x.end), workStart: clock(x.workStart), workEnd: clock(x.workEnd), workingDays: Array.from(new Set((Array.isArray(x.workingDays) ? x.workingDays : []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort(), weeklyHours: num(x.weeklyHours, 168), overtimeBasis: x.overtimeBasis === 'weekly' ? 'weekly' : 'daily' };
}
/** Percentages based on the scope exclude all percentage lines, so there are no circular or compounded estimates. */
export function scopeLineMoney(line: ScopeLine, lines: ScopeLine[]): number {
    if (line.parts) return money(costLines(line).reduce((s, l) => s + scopeLineMoney(l, lines), 0));
    if (line.mode === 'included') return 0;
    const fx = line.currency ? line.fx ?? 0 : 1;
    if (line.mode === 'fixed') return money(fx * line.quantity * line.unitPrice);
    if (line.mode === 'hours') return money(fx * line.baseRate * (line.normalHours + line.overtimeHours * line.overtimeFactor + line.doubleHours * line.doubleFactor));
    const parent = line.kind === 'labor' && line.percentageBase === 'parent' ? lines.find((l) => l.id === line.parentId && l.kind !== 'labor') : undefined;
    const base = line.percentageBase === 'amount' ? fx * line.baseAmount : parent ? scopeLineMoney(parent, lines) : line.percentageBase === 'parent' ? 0 : lines.flatMap(costLines).filter((l) => l.mode !== 'percentage').reduce((s, l) => s + scopeLineMoney(l, []), 0);
    return money(base * line.percentage / 100);
}
export const scopeTaxMoney = (tax: ScopeTax, subtotal: number) => money(tax.basis === 'percent' ? subtotal * tax.value / 100 : tax.value);
/** Each tax of a line in money. Those on the cost come first, then those on the cost and the taxes before them. */
export function lineTaxes(line: ScopeLine, lines: ScopeLine[]): Array<LineTax & { amount: number }> {
    if (line.parts) { const out: Array<LineTax & { amount: number }> = []; for (const t of costLines(line).flatMap((l) => lineTaxes(l, lines))) { const had = out.find((x) => x.code === t.code && x.rate === t.rate); if (had) had.amount = money(had.amount + t.amount); else out.push({ ...t }); } return out; }
    const cost = scopeLineMoney(line, lines); let added = 0;
    return [...(line.taxes ?? [])].sort((a, b) => Number(a.on === 'running') - Number(b.on === 'running')).map((t) => { const amount = money((t.on === 'running' && !t.held ? cost + added : cost) * t.rate / 100); if (!t.held) added = money(added + amount); return { ...t, amount }; });
}
export const lineTaxMoney = (line: ScopeLine, lines: ScopeLine[]) => money(lineTaxes(line, lines).reduce((s, t) => s + (t.held ? 0 : t.amount), 0));
/** The estimated cost of a line with its taxes. */
export const lineTotal = (line: ScopeLine, lines: ScopeLine[]) => money(scopeLineMoney(line, lines) + lineTaxMoney(line, lines));
/** What a scope still needs before anyone confirms it: every cost carries its taxes, or says that none applies. */
export function scopeTaxGap(s: ScopeDetails | undefined): string {
    const l = s?.estimate === 'detailed' ? s.lines.flatMap(costLines).filter((x) => scopeLineMoney(x, s.lines) > 0) : []; if (!s || !l.length) return 'add its lines, each with its cost and taxes';
    if (s.taxes?.length) return s.lines.flatMap(costLines).some((x) => x.taxes?.length) ? 'remove the tax of the whole scope, because its lines carry their own taxes' : '';
    const open = l.filter((x) => !x.taxes); return open.length ? `choose the taxes of ${open.slice(0, 4).map((x) => x.name || 'a line').join(', ')}${open.length > 4 ? ` and ${open.length - 4} more` : ''}, or that none applies` : '';
}
/** The four line subtotals are disjoint; taxes are extra, never counted a second time as labor or goods. */
export function scopeBreakdown(s: ScopeDetails) {
    const sums = { material: 0, asset: 0, service: 0, labor: 0 };
    for (const l of s.lines) sums[l.kind] = money(sums[l.kind] + scopeLineMoney(l, s.lines));
    const subtotal = money(sums.material + sums.asset + sums.service + sums.labor), taxes = money((s.taxes ?? []).reduce((sum, t) => sum + scopeTaxMoney(t, subtotal), 0) + s.lines.reduce((sum, l) => sum + lineTaxMoney(l, s.lines), 0));
    return { ...sums, subtotal, taxes, total: money(subtotal + taxes) };
}
export const scopeTotal = (s: ScopeDetails) => scopeBreakdown(s).total;
export const laborTarget = (line: ScopeLine, lines: ScopeLine[]) => line.kind === 'labor' ? lines.find((x) => x.id === line.parentId && x.kind !== 'labor') : undefined;

/** Project package lines may share an order only when every line belongs to the same project and scope. */
export function samePurchaseScope(a: Array<Record<string, unknown>>, b: Array<Record<string, unknown>>): boolean {
    const key = (lines: Array<Record<string, unknown>>): string | null | false => {
        const project = lines.filter((l) => { const i = obj(l.investment); return i.kind === 'project' && !!text(i.package, 160); });
        if (!project.length) return null;
        if (project.length !== lines.length) return false;
        const keys = project.map((l) => { const i = obj(l.investment), id = text(i.id, 80), scope = text(i.scope, 12); return id && scope ? JSON.stringify([id, scope]) : ''; });
        return keys[0] && keys.every((k) => k === keys[0]) ? keys[0] : false;
    };
    const left = key(a), right = key(b);
    return left !== false && right !== false && left === right;
}
