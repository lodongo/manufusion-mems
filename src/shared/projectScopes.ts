/** A project's purchasing scopes and their estimates. Shared by the screen and server. */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {};
const text = (v: unknown, max = 160) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
const num = (v: unknown, max = 1e13) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0; };
const money = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const attrs = (v: unknown) => Object.fromEntries(Object.entries(obj(v)).slice(0, 80).filter(([k]) => /^[a-zA-Z0-9_.-]{1,80}$/.test(k)).map(([k, a]) => [k, Array.isArray(a) ? a.slice(0, 40).map((x) => text(x, 300)) : typeof a === 'boolean' || typeof a === 'number' ? a : text(a, 1000)]));

export type ScopeKind = 'material' | 'asset' | 'labor' | 'service';
export type ScopeCostMode = 'fixed' | 'included' | 'percentage' | 'hours';
export interface ScopeLine {
    id: string; kind: ScopeKind; name: string; note: string;
    category: string; categoryName: string; subcategory: string; subcategoryName: string;
    familyCode: string; itemCode: string; materialId: string; materialName: string; attributes: Record<string, unknown>; entryGaps: string[]; extraAttributes: Array<{ name: string; value: string; unit: string }>;
    quantity: number; unit: string; unitName: string; mode: ScopeCostMode; unitPrice: number;
    percentage: number; percentageBase: 'scope' | 'amount'; baseAmount: number;
    specialization: string; baseRate: number; overtimeFactor: number; doubleFactor: number;
    normalHours: number; overtimeHours: number; doubleHours: number;
}
export interface ScopeDetails { estimate: 'original' | 'detailed'; lines: ScopeLine[] }
export interface ProjectWorkSetup { start: string; end: string; workStart: string; workEnd: string; workingDays: number[]; weeklyHours: number; overtimeBasis: 'daily' | 'weekly' }

export const blankScopeLine = (kind: ScopeKind, id: string): ScopeLine => ({ id, kind, name: '', note: '', category: '', categoryName: '', subcategory: '', subcategoryName: '', familyCode: '', itemCode: '', materialId: '', materialName: '', attributes: {}, entryGaps: [], extraAttributes: [], quantity: 1, unit: '', unitName: '', mode: kind === 'labor' ? 'hours' : 'fixed', unitPrice: 0, percentage: 0, percentageBase: 'scope', baseAmount: 0, specialization: '', baseRate: 0, overtimeFactor: 1.5, doubleFactor: 2, normalHours: 0, overtimeHours: 0, doubleHours: 0 });
export function readScope(v: unknown): ScopeDetails | undefined {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
    const s = obj(v), seen = new Set<string>();
    const lines = (Array.isArray(s.lines) ? s.lines : []).slice(0, 100).map((raw): ScopeLine => {
        const l = obj(raw), kind: ScopeKind = l.kind === 'material' || l.kind === 'asset' || l.kind === 'labor' ? l.kind : 'service', b = blankScopeLine(kind, text(l.id, 12));
        return { ...b, name: text(l.name), note: text(l.note, 2000), category: text(l.category, 40), categoryName: text(l.categoryName, 120), subcategory: text(l.subcategory, 40), subcategoryName: text(l.subcategoryName, 120), familyCode: text(l.familyCode, 80), itemCode: text(l.itemCode, 80), materialId: text(l.materialId, 80), materialName: text(l.materialName, 160), attributes: attrs(l.attributes), entryGaps: (Array.isArray(l.entryGaps) ? l.entryGaps : []).slice(0, 80).map((x) => text(x, 120)), extraAttributes: (Array.isArray(l.extraAttributes) ? l.extraAttributes : []).slice(0, 40).map((v) => { const a = obj(v); return { name: text(a.name, 120), value: text(a.value, 300), unit: text(a.unit, 40) }; }).filter((a) => a.name || a.value), quantity: num(l.quantity, 1e12), unit: text(l.unit, 20), unitName: text(l.unitName, 40), mode: l.mode === 'included' || l.mode === 'percentage' || l.mode === 'hours' ? l.mode : 'fixed', unitPrice: num(l.unitPrice), percentage: num(l.percentage, 10000), percentageBase: l.percentageBase === 'amount' ? 'amount' : 'scope', baseAmount: num(l.baseAmount), specialization: text(l.specialization), baseRate: num(l.baseRate), overtimeFactor: num(l.overtimeFactor, 100), doubleFactor: num(l.doubleFactor, 100), normalHours: num(l.normalHours, 1e8), overtimeHours: num(l.overtimeHours, 1e8), doubleHours: num(l.doubleHours, 1e8) };
    }).filter((l) => /^L\d{1,4}$/.test(l.id) && !seen.has(l.id) && !!seen.add(l.id));
    return { estimate: s.estimate === 'detailed' ? 'detailed' : 'original', lines };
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
    if (line.mode === 'included') return 0;
    if (line.mode === 'fixed') return money(line.quantity * line.unitPrice);
    if (line.mode === 'hours') return money(line.baseRate * (line.normalHours + line.overtimeHours * line.overtimeFactor + line.doubleHours * line.doubleFactor));
    const base = line.percentageBase === 'amount' ? line.baseAmount : lines.filter((l) => l.mode !== 'percentage').reduce((s, l) => s + scopeLineMoney(l, []), 0);
    return money(base * line.percentage / 100);
}
export const scopeTotal = (s: ScopeDetails) => money(s.lines.reduce((sum, l) => sum + scopeLineMoney(l, s.lines), 0));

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
