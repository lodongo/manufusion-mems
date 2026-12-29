/** Scope purchasing totals derived from approved orders, never from manually entered estimates. */
type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj => x && typeof x === 'object' && !Array.isArray(x) ? x as Obj : {};
const list = (x: unknown): Obj[] => Array.isArray(x) ? x.map(obj) : [];
const str = (x: unknown) => String(x ?? '');
const round = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const inForce = new Set(['open', 'sent', 'partial', 'full', 'completed', 'closed']);
const base = (id: string) => id.replace(/-V\d+$/, '');
export interface OrderForScope { id: string; data: Obj; visible: boolean }
export interface ScopePurchasingStats { committed: number | null; delivered: number | null; lines: Record<string, { committed: number; delivered: number }>; unavailable: string }

/** An order can have several scopes. Only its linked lines are included, and amendments are counted once. */
export function scopeOrderStats(orders: OrderForScope[], project: string, scope: string, orgToProject: number): ScopePurchasingStats {
    const newest = new Map<string, OrderForScope>();
    for (const order of orders) {
        if (!inForce.has(str(order.data.status))) continue;
        const key = base(order.id), old = newest.get(key);
        if (!old || order.id.localeCompare(old.id, undefined, { numeric: true }) > 0) newest.set(key, order);
    }
    let committed = 0, delivered = 0; const lines: Record<string, { committed: number; delivered: number }> = {};
    for (const order of newest.values()) {
        const all = list(order.data.lines), own = all.filter((l) => { const inv = obj(l.investment); return str(inv.kind) === 'project' && str(inv.id) === project && (str(inv.scope) || str(l.planItem)) === scope; });
        if (!own.length) continue;
        if (!order.visible) return { committed: null, delivered: null, lines: {}, unavailable: 'Some linked orders are outside your price access.' };
        const goods = all.reduce((sum, l) => sum + (Number(l.total) || 0), 0), baseTotal = Number(order.data.baseTotal);
        if (!(orgToProject > 0) || !Number.isFinite(baseTotal) || !(baseTotal > 0) || !(goods > 0)) return { committed: null, delivered: null, lines: {}, unavailable: 'A linked order has no usable total or currency rate.' };
        const factor = baseTotal * orgToProject / goods;
        for (const line of own) {
            const amount = (Number(line.total) || 0) * factor, quantity = Number(line.quantity) || 0, received = Math.max(0, Number(line.receivedQty) || 0), proportion = quantity > 0 ? Math.min(1, received / quantity) : 0;
            const part = amount * proportion, key = str(obj(line.investment).scopeLine) || str(line.planLine);
            committed += amount; delivered += part;
            if (key) { const row = lines[key] ?? { committed: 0, delivered: 0 }; row.committed += amount; row.delivered += part; lines[key] = row; }
        }
    }
    for (const row of Object.values(lines)) { row.committed = round(row.committed); row.delivered = round(row.delivered); }
    return { committed: round(committed), delivered: round(delivered), lines, unavailable: '' };
}
