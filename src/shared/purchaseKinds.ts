/**
 * Why something is bought (the source, set by MEMS from where the need began and never edited), what kind of purchase
 * that makes it (the procurement type, a list each organization configures) and how it was bought (the method).
 * No database access: shared by the server and the screens.
 */
export const BUY_SOURCES = [
    { key: 'mrp', label: 'Material planning (MRP)' },
    { key: 'planning', label: 'Production plan' },
    { key: 'replenishment', label: 'Stock replenishment' },
    { key: 'maintenance', label: 'Maintenance' },
    { key: 'asset', label: 'Asset investment' },
    { key: 'project', label: 'Project' },
    { key: 'emergency', label: 'Declared emergency' },
    { key: 'demand', label: 'Raised on demand' },
] as const;
export type BuySource = (typeof BUY_SOURCES)[number]['key'];
export const sourceLabel = (k: string) => BUY_SOURCES.find((s) => s.key === k)?.label ?? '';

export interface BuyType { code: string; label: string; note: string; sources: BuySource[]; active: boolean }
export const DEFAULT_BUY_TYPES: BuyType[] = [
    { code: 'PLANNED', label: 'Planned production', note: 'Materials the production plan or MRP asked for.', sources: ['mrp', 'planning'], active: true },
    { code: 'STOCK', label: 'Stock replenishment', note: 'Refills a stocked item at its reorder level.', sources: ['replenishment'], active: true },
    { code: 'MAINT', label: 'Maintenance and repair', note: 'Spares and services for work orders.', sources: ['maintenance'], active: true },
    { code: 'CAPEX', label: 'Capital asset', note: 'An asset with an approved investment.', sources: ['asset'], active: true },
    { code: 'PROJECT', label: 'Project package', note: 'Works, goods or services of a managed project.', sources: ['project'], active: true },
    { code: 'EMERG', label: 'Emergency', note: 'Bought first under a declared emergency.', sources: ['emergency'], active: true },
    { code: 'DEMAND', label: 'On demand', note: 'A need raised by a person, outside any plan.', sources: ['demand'], active: true },
];
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Where a requirement began. */
export function sourceOf(req: Record<string, unknown> | null | undefined): BuySource {
    const s = String(req?.source ?? '');
    return s === 'mrp' || s === 'planning' || s === 'replenishment' || s === 'maintenance' || s === 'asset' || s === 'project' || s === 'emergency' ? s : obj(req?.maintenanceSource).key ? 'maintenance' : 'demand';
}
export const typeFor = (types: BuyType[], source: string): BuyType | null => types.find((t) => t.active && (t.sources as string[]).includes(source)) ?? null;

/** Checks a list of types. Every source needs exactly one active type, so no purchase is ever left unclassified. */
export function readBuyTypes(raw: unknown): BuyType[] {
    if (!Array.isArray(raw) || !raw.length || raw.length > 40) throw new Error('Keep 1 to 40 procurement types.');
    const codes = new Set<string>(), names = new Set<string>();
    const out = raw.map((x, i): BuyType => {
        const v = obj(x), code = text(v.code, 12).toUpperCase(), label = text(v.label, 60), at = `Type ${i + 1}`;
        if (!/^[A-Z][A-Z0-9_]{1,11}$/.test(code)) throw new Error(`${at}: the code is 2 to 12 letters, digits or _ and starts with a letter.`);
        if (label.length < 3) throw new Error(`${at}: enter a name of at least 3 characters.`);
        if (codes.has(code) || names.has(label.toLowerCase())) throw new Error(`${at}: this code or name is used twice.`);
        codes.add(code); names.add(label.toLowerCase());
        return { code, label, note: text(v.note, 200), sources: BUY_SOURCES.map((s) => s.key).filter((k) => Array.isArray(v.sources) && v.sources.includes(k)), active: v.active !== false };
    });
    for (const s of BUY_SOURCES) {
        const n = out.filter((t) => t.active && t.sources.includes(s.key)).length;
        if (n !== 1) throw new Error(`${s.label} must belong to exactly one active type. It belongs to ${n}.`);
    }
    return out;
}

export interface BuyClass { typeCode: string; typeLabel: string; source: string; sourceLabel: string; method: string; mixed: boolean }
/** What an order is, from its lines. A type chosen by the buyer wins over the suggested one; the source never changes. */
export function classOf(order: Record<string, unknown>): BuyClass {
    const lines = (Array.isArray(order.lines) ? order.lines : []).map(obj), chosen = obj(order.buyType), uniq = (k: string) => Array.from(new Set(lines.map((l) => String(l[k] ?? '')).filter(Boolean)));
    const emergency = !!obj(order.emergency).id, src = emergency ? ['emergency'] : uniq('buySource'), types = uniq('buyTypeLabel'), codes = uniq('buyTypeCode'), methods = emergency ? ['Declared emergency'] : uniq('buyMethod');
    return {
        typeCode: String(chosen.code ?? '') || (codes.length === 1 ? codes[0] : codes.length ? 'MIXED' : ''), typeLabel: String(chosen.label ?? '') || (types.length === 1 ? types[0] : types.length ? 'Mixed' : ''),
        source: src.length === 1 ? src[0] : src.length ? 'mixed' : '', sourceLabel: src.map(sourceLabel).join(', '), method: methods.join(', '), mixed: !chosen.code && codes.length > 1,
    };
}
