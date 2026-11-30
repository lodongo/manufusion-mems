/** Shared, backwards-compatible personal table layout preferences. No record data. */
export type TableSort = { col: string; dir: 'asc' | 'desc' };
export const MAX_TABLE_SORTS = 5;
export const MIN_COLUMN_WIDTH = 96;
export const MAX_COLUMN_WIDTH = 640;
export const MAX_PIN_WIDTH = 200;
const IDENT = /^[A-Za-z0-9._-]{1,90}$/;
function object(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function normalizeTableSorts(value: unknown, legacy?: unknown): TableSort[] {
    const entries = Array.isArray(value) ? value : legacy ? [legacy] : [];
    const out: TableSort[] = [];
    for (const entry of entries) {
        if (!object(entry) || typeof entry.col !== 'string' || !IDENT.test(entry.col)
            || (entry.dir !== 'asc' && entry.dir !== 'desc') || out.some(s => s.col === entry.col)) continue;
        out.push({ col: entry.col, dir: entry.dir });
        if (out.length === MAX_TABLE_SORTS) break;
    }
    return out;
}
export function normalizeColumnWidths(value: unknown): Record<string, number> {
    const out: Record<string, number> = Object.create(null);
    if (!object(value)) return out;
    for (const [key, width] of Object.entries(value)) {
        if (!IDENT.test(key) || ['__proto__','constructor','prototype'].includes(key) || typeof width !== 'number' || !Number.isFinite(width)) continue;
        out[key] = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(width)));
        if (Object.keys(out).length >= 100) break;
    }
    return out;
}
export function normalizePinnedColumn(value: unknown): string | null {
    return typeof value === 'string' && IDENT.test(value) ? value : null;
}
export function cycleTableSort(sorts: TableSort[], key: string, append = false): TableSort[] {
    const existing = sorts.find(s => s.col === key);
    if (!append) return !existing ? [{ col:key,dir:'asc' }] : existing.dir === 'asc' ? [{ col:key,dir:'desc' }] : [];
    if (!existing) return [...sorts, { col:key,dir:'asc' as const }].slice(0, MAX_TABLE_SORTS);
    return existing.dir === 'asc' ? sorts.map(s=>s.col===key?{...s,dir:'desc'}:s) : sorts.filter(s=>s.col!==key);
}
export function orderPinnedColumn(order: string[], pinned: string | null): string[] {
    return pinned && order.includes(pinned) ? [pinned, ...order.filter(key=>key!==pinned)] : order;
}

export const MAX_PIN_COLUMNS = 3;
export function normalizePinnedColumns(value:unknown,legacy?:unknown):string[]{
    const input=Array.isArray(value)?value:[legacy];
    const out:string[]=[];
    for(const item of input){const key=normalizePinnedColumn(item);if(key&&!out.includes(key))out.push(key);if(out.length>=MAX_PIN_COLUMNS)break;}
    return out;
}
export function orderPinnedColumns(order:readonly string[],pins:readonly string[]):string[]{
    const selected=pins.filter(key=>order.includes(key));
    return [...selected,...order.filter(key=>!selected.includes(key))];
}
/** Use actual header widths when available; preserve at least half of the workspace for non-frozen columns. */
export function activePinnedOffsets(pins:readonly string[],widths:Readonly<Record<string,number>>,workspace:number,compact:boolean,leadingWidth=0):Record<string,number>{
    const out:Record<string,number>=Object.create(null);
    if(!Number.isFinite(workspace)||!Number.isFinite(leadingWidth)||leadingWidth<0)return out;
    let left=leadingWidth;
    const budget=Math.max(0,workspace/2);
    for(const key of pins.slice(0,compact?1:MAX_PIN_COLUMNS)){
        const w=widths[key];
        if(!Number.isFinite(w)||w<=0||left+w>budget)break;
        out[key]=left;left+=w;
    }
    return out;
}
