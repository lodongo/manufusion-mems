import { estimate, readLabor, type LaborModel } from './laborModel';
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
    /** Labor is estimated for a material, asset or service in this scope. */ parentId: string; /** Several of them, with the part of the labor cost each one takes. Missing: `parentId` takes all of it. */ serves?: LaborShare[]; /** People of this specialization. Missing: one. Hours are for each of them. */ people?: number; specialization: string; baseRate: number; overtimeFactor: number; doubleFactor: number;
    normalHours: number; overtimeHours: number; doubleHours: number;
    /** The lines of a labor entry, each a specialization with its own cost. Missing: an entry from before, which is one line itself. */ parts?: LaborPart[];
    /** The labor plan of this entry: calendar, shifts, rates and crews. Its cost is the cost of the entry. */ labor?: LaborModel;
    /** Taxes of Finance that apply. Missing: not answered yet. Empty: none applies. */ taxes?: LineTax[];
    /** Prices are typed in this currency and carried at this rate to the currency of the project. Missing: the currency of the project. */ currency?: string; fx?: number; fxAt?: string;
}
export interface LaborShare { id: string; pct: number }
/** What one line of labor is and costs. */
export type LaborPart = Pick<ScopeLine, 'id' | 'note' | 'specialization' | 'mode' | 'quantity' | 'unitPrice' | 'percentage' | 'percentageBase' | 'baseAmount' | 'baseRate' | 'overtimeFactor' | 'doubleFactor' | 'normalHours' | 'overtimeHours' | 'doubleHours' | 'taxes' | 'currency' | 'fx' | 'fxAt' | 'people'>;
export const partOf = (l: ScopeLine, id: string): LaborPart => ({ id, note: l.note, specialization: l.specialization, mode: l.mode, quantity: 1, unitPrice: l.mode === 'fixed' ? l.quantity * l.unitPrice : l.unitPrice, percentage: l.percentage, percentageBase: l.percentageBase, baseAmount: l.baseAmount, baseRate: l.baseRate, overtimeFactor: l.overtimeFactor, doubleFactor: l.doubleFactor, normalHours: l.normalHours, overtimeHours: l.overtimeHours, doubleHours: l.doubleHours, ...(l.people && l.people > 1 ? { people: l.people } : {}), ...(l.taxes ? { taxes: l.taxes } : {}), ...(l.currency ? { currency: l.currency, fx: l.fx, fxAt: l.fxAt } : {}) });
/** The lines that carry the cost: those of a labor entry, or the line itself. */
export const costLines = (l: ScopeLine): ScopeLine[] => (l.parts ? l.parts.map((x) => ({ ...blankScopeLine('labor', l.id), name: `${l.name}, ${x.specialization}`, parentId: l.parentId, ...(l.serves ? { serves: l.serves } : {}), ...x, id: l.id })) : [l]);
/** A tax of the Finance configuration, with the rate it had when it was chosen. */
export interface LineTax { /** Tax and rate: VAT.STD */ code: string; name: string; rate: number; /** Worked out on the cost, or on the cost and the taxes before it. */ on: 'cost' | 'running'; /** Kept back from the supplier, so no extra cost. */ held: boolean }
export interface ScopeTax { id: string; name: string; basis: 'amount' | 'percent'; value: number }
export interface ScopeDetails { estimate: 'original' | 'detailed'; lines: ScopeLine[]; taxes?: ScopeTax[] }
export interface ProjectWorkSetup { start: string; end: string; workStart: string; workEnd: string; workingDays: number[]; weeklyHours: number; overtimeBasis: 'daily' | 'weekly' }

export const blankScopeLine = (kind: ScopeKind, id: string): ScopeLine => ({ id, kind, name: '', note: '', category: '', categoryName: '', subcategory: '', subcategoryName: '', familyCode: '', itemCode: '', materialId: '', materialName: '', attributes: {}, entryGaps: [], extraAttributes: [], quantity: 1, unit: '', unitName: '', mode: kind === 'labor' ? 'hours' : 'fixed', unitPrice: 0, percentage: 0, percentageBase: 'scope', baseAmount: 0, parentId: '', specialization: '', baseRate: 0, overtimeFactor: 1.5, doubleFactor: 2, normalHours: 0, overtimeHours: 0, doubleHours: 0 });
const readLineTaxes = (v: unknown): LineTax[] => { const seen = new Set<string>(); return (Array.isArray(v) ? v : []).slice(0, 20).map((x): LineTax => { const t = obj(x); return { code: text(t.code, 30), name: text(t.name, 160), rate: num(t.rate, 100), on: t.on === 'running' ? 'running' : 'cost', held: t.held === true }; }).filter((t) => /^[A-Z0-9_]{2,12}\.[A-Z0-9_]{2,16}$/.test(t.code) && !seen.has(t.code) && !!seen.add(t.code)); };
/** One entry alone is the same as `parentId`. */
const readServes = (v: unknown): { parentId?: string; serves?: LaborShare[] } => { const seen = new Set<string>(), l = (Array.isArray(v) ? v : []).slice(0, 100).map((x) => ({ id: text(obj(x).id, 12), pct: Math.round(num(obj(x).pct, 100) * 100) / 100 })).filter((x) => /^L\d{1,4}$/.test(x.id) && !seen.has(x.id) && !!seen.add(x.id)); return !l.length ? {} : l.length === 1 ? { parentId: l[0].id } : { parentId: l[0].id, serves: l }; };
export function readScope(v: unknown): ScopeDetails | undefined {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
    const s = obj(v), seen = new Set<string>();
    const read = (raw: unknown): ScopeLine => {
        const l = obj(raw), kind: ScopeKind = l.kind === 'material' || l.kind === 'asset' || l.kind === 'labor' ? l.kind : 'service', b = blankScopeLine(kind, text(l.id, 12));
        return { ...b, name: text(l.name), note: text(l.note, 2000), category: text(l.category, 40), categoryName: text(l.categoryName, 120), subcategory: text(l.subcategory, 40), subcategoryName: text(l.subcategoryName, 120), familyCode: text(l.familyCode, 80), itemCode: text(l.itemCode, 80), materialId: text(l.materialId, 80), materialName: text(l.materialName, 160), attributes: attrs(l.attributes), ...(Array.isArray(l.relevant) ? { relevant: [...new Set(l.relevant.slice(0, 200).map((x) => text(x, 80)).filter((x) => /^[a-zA-Z0-9_.-]{1,80}$/.test(x)))] } : {}), entryGaps: (Array.isArray(l.entryGaps) ? l.entryGaps : []).slice(0, 80).map((x) => text(x, 120)), extraAttributes: (Array.isArray(l.extraAttributes) ? l.extraAttributes : []).slice(0, 40).map((v) => { const a = obj(v); return { name: text(a.name, 120), value: text(a.value, 300), unit: text(a.unit, 40) }; }).filter((a) => a.name || a.value), quantity: num(l.quantity, 1e12), unit: text(l.unit, 20), unitName: text(l.unitName, 40), mode: l.mode === 'included' || l.mode === 'percentage' || l.mode === 'hours' ? l.mode : 'fixed', unitPrice: num(l.unitPrice), percentage: num(l.percentage, 10000), percentageBase: l.percentageBase === 'amount' ? 'amount' : l.percentageBase === 'parent' && kind === 'labor' ? 'parent' : 'scope', baseAmount: num(l.baseAmount), parentId: /^L\d{1,4}$/.test(text(l.parentId, 12)) ? text(l.parentId, 12) : '', ...(kind === 'labor' ? { ...readServes(l.serves), ...(Math.round(num(l.people, 100000)) > 1 ? { people: Math.round(num(l.people, 100000)) } : {}) } : {}), specialization: text(l.specialization), baseRate: num(l.baseRate), overtimeFactor: num(l.overtimeFactor, 100), doubleFactor: num(l.doubleFactor, 100), normalHours: num(l.normalHours, 1e8), overtimeHours: num(l.overtimeHours, 1e8), doubleHours: num(l.doubleHours, 1e8), ...(Array.isArray(l.taxes) ? { taxes: readLineTaxes(l.taxes) } : {}), ...(/^[A-Z]{3}$/.test(text(l.currency, 3)) ? { currency: text(l.currency, 3), fx: num(l.fx, 1e9), fxAt: text(l.fxAt, 30) } : {}) };
    };
    const lines = (Array.isArray(s.lines) ? s.lines : []).slice(0, 100).map((raw): ScopeLine => {
        const l = read(raw), parts = obj(raw).parts; if (l.kind !== 'labor' || !Array.isArray(parts)) return l;
        // The entry itself carries no cost once it has lines.
        const ids = new Set<string>(); return { ...blankScopeLine('labor', l.id), name: l.name, note: l.note, parentId: l.parentId, ...(l.serves ? { serves: l.serves } : {}), category: l.category, categoryName: l.categoryName, subcategory: l.subcategory, subcategoryName: l.subcategoryName, parts: parts.slice(0, 30).map((x) => partOf(read({ ...obj(x), kind: 'labor' }), text(obj(x).id, 8))).filter((x) => /^C\d{1,3}$/.test(x.id) && !ids.has(x.id) && !!ids.add(x.id)), ...(obj(raw).labor ? { labor: readLabor(obj(raw).labor) } : {}) };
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
    if (line.mode === 'hours') return money(fx * (line.people ?? 1) * line.baseRate * (line.normalHours + line.overtimeHours * line.overtimeFactor + line.doubleHours * line.doubleFactor));
    const base = line.percentageBase === 'amount' ? fx * line.baseAmount : line.percentageBase === 'parent' ? laborTargets(line, lines).reduce((s, l) => s + scopeLineMoney(l, lines), 0) : lines.flatMap(costLines).filter((l) => l.mode !== 'percentage').reduce((s, l) => s + scopeLineMoney(l, []), 0);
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
/** Labor of a scope with its taxes. */
export const scopeLabor = (s: ScopeDetails) => money(s.lines.filter((l) => l.kind === 'labor').reduce((n, l) => n + lineTotal(l, s.lines), 0));
export const scopeTotal = (s: ScopeDetails) => scopeBreakdown(s).total;
/** What a labor line is for, with the part of its cost each one takes. */
export const laborShares = (l: ScopeLine): LaborShare[] => (l.kind !== 'labor' ? [] : l.serves ?? (l.parentId ? [{ id: l.parentId, pct: 100 }] : []));
export const laborTargets = (line: ScopeLine, lines: ScopeLine[]) => laborShares(line).flatMap((s) => lines.find((x) => x.id === s.id && x.kind !== 'labor') ?? []);
export const serves = (labor: ScopeLine, id: string) => laborShares(labor).some((s) => s.id === id);
/** Empty when the labor is shared over things that are there, 100% in all. */
export function laborGap(line: ScopeLine, lines: ScopeLine[]): string {
    const l = laborShares(line), all = Math.round(l.reduce((s, x) => s + x.pct, 0) * 100) / 100;
    if (!l.length || laborTargets(line, lines).length < l.length) return 'choose the materials, assets or services it is for'; if (l.some((x) => !(x.pct > 0))) return 'enter the percentage of each item it is for';
    return Math.abs(all - 100) < 0.005 ? '' : `share its cost over the items it is for, 100% in all (now ${all}%)`;
}
/** Percentages by what each item costs, equal when none has a cost yet. They make 100. */
export function suggestShares(ids: string[], lines: ScopeLine[]): LaborShare[] {
    const cost = ids.map((id) => { const l = lines.find((x) => x.id === id); return l ? lineTotal(l, lines) : 0; }), all = cost.reduce((a, b) => a + b, 0), even = cost.some((x) => !(x > 0)) || cost.some((x) => (x / all) * 100 < 0.01); let left = 10000;
    return ids.map((id, n) => { const v = n === ids.length - 1 ? left : Math.round(even ? 10000 / ids.length : (cost[n] / all) * 10000); left -= v; return { id, pct: v / 100 }; });
}
/** Takes one item out of a labor line. The others take its part. Nothing left: undefined. */
export function withoutTarget(l: ScopeLine, id: string): ScopeLine | undefined {
    if (!serves(l, id)) return l; const rest = laborShares(l).filter((x) => x.id !== id), all = rest.reduce((s, x) => s + x.pct, 0), { serves: _s, ...line } = l; void _s; if (!rest.length) return undefined; if (rest.length === 1) return { ...line, parentId: rest[0].id };
    let left = 10000; return { ...line, parentId: rest[0].id, serves: rest.map((x, n) => { const v = n === rest.length - 1 ? left : Math.round(all > 0 ? (x.pct / all) * 10000 : 10000 / rest.length); left -= v; return { id: x.id, pct: v / 100 }; }) };
}
export const laborTarget = (line: ScopeLine, lines: ScopeLine[]) => laborTargets(line, lines)[0] as ScopeLine | undefined;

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
/** The lines that a labor plan makes: one for each specialization that comes, with its part of the cost. Taxes and notes stay. */
export function partsOfPlan(m: LaborModel, had: LaborPart[] = []): LaborPart[] {
    const taxes = had.find((x) => x.taxes)?.taxes;
    return estimate(m).trades.filter((t) => t.sum.total > 0).slice(0, 30).map((t) => { const id = `C${t.id.slice(1)}`, old = had.find((x) => x.id === id); return { ...partOf(blankScopeLine('labor', 'L1'), id), specialization: t.name, mode: 'fixed' as const, quantity: 1, unitPrice: money(t.sum.total), people: Math.max(1, t.people), note: old?.note ?? '', ...(old?.taxes ?? taxes ? { taxes: old?.taxes ?? taxes } : {}) }; });
}
