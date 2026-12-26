/** Where the purchase of a category starts: directly in Procurement, or in the module that knows the need. Shared by server and screens. */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
export type StartModule = 'MNT' | 'INV' | 'PLN' | 'PRJ';
export type StartKind = 'material' | 'service';
/** Module, what it is called for the person, where its button leads, and what it can ask for. */
export const START_MODULES: Record<StartModule, { label: string; does: string; link: string; kinds: StartKind[] }> = {
    MNT: { label: 'Maintenance', does: 'Work request or work order', link: 'work_requests', kinds: ['material', 'service'] },
    INV: { label: 'Inventory', does: 'Stock levels and replenishment', link: 'inventory_requirements', kinds: ['material'] },
    PLN: { label: 'Production planning', does: 'Production requirements', link: 'pln_planning', kinds: ['material'] },
    PRJ: { label: 'Projects', does: 'Idea, project or scope package', link: 'prj_projects', kinds: ['material', 'service'] },
};
export interface StartRule { direct: boolean; modules: StartModule[] }
export interface CategoryStart extends StartRule { /** Subcategories that differ from their category. */ subs: Record<string, boolean> }
/** By `material|CATEGORY`. A category that is not listed follows the default: not directly. */
export type Starts = Record<string, CategoryStart>;
export const startKey = (kind: string, category: string) => `${kind}|${category}`;
export const modulesFor = (kind: StartKind): StartModule[] => (Object.keys(START_MODULES) as StartModule[]).filter((m) => START_MODULES[m].kinds.includes(kind));
export function readStarts(raw: unknown): Starts {
    const out: Starts = {};
    for (const [k, v] of Object.entries(obj(raw)).slice(0, 1500)) {
        const kind = k.split('|')[0] as StartKind, o = obj(v);
        if (!['material', 'service'].includes(kind)) continue;
        out[k] = { direct: o.direct === true, modules: modulesFor(kind).filter((m) => Array.isArray(o.modules) && o.modules.includes(m)), subs: Object.fromEntries(Object.entries(obj(o.subs)).slice(0, 400).map(([c, d]) => [c, d === true])) };
    }
    return out;
}
export function startOf(starts: Starts, kind: string, category: string, sub = ''): StartRule {
    if (kind !== 'material' && kind !== 'service') return { direct: true, modules: [] };
    const r = starts[startKey(kind, category)], modules = r ? r.modules : modulesFor(kind), direct = sub && r && sub in r.subs ? r.subs[sub] : r?.direct ?? false;
    return { direct, modules };
}
/** Whether anything of this category may start directly, so that the person can go on to choose the subcategory. */
export const anyDirect = (starts: Starts, kind: string, category: string) => startOf(starts, kind, category).direct || Object.values(starts[startKey(kind, category)]?.subs ?? {}).some(Boolean);
export const startText = (name: string, modules: StartModule[]) => (modules.length ? `${name} is not bought directly from Procurement. Start in ${modules.map((m) => START_MODULES[m].label).join(' or ')}, and the need comes here by itself.` : `${name} is not bought directly from Procurement. Ask the procurement setup administrator where it starts.`);
