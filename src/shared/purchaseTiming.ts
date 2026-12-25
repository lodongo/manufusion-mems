// How long an order's prices hold, how fast its approvals must move because of it, and which version the supplier has.
// Pure rules shared by the server and the screens.

type Obj = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const n = (v: unknown) => Number(v) || 0;
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object') : []);
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const DAY = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A line of an amended order whose price did not rise and whose quantity did not grow is already agreed with the
 * supplier in the version before, so the validity of the first quotation no longer matters for it.
 */
export const agreedLine = (l: Obj) => l.agreedPrice !== undefined && n(l.netUnitPrice) <= n(l.agreedPrice) + 1e-9 && n(l.quantity) <= n(l.agreedQty) + 1e-9;
/** The day the first price on the order ends, or '' when no price has an end. */
export function pricesEnd(order: Obj): string {
    return list(order.lines).filter((l) => !agreedLine(l)).map((l) => s(l.quoteValidUntil)).filter((d) => DATE.test(d)).sort()[0] ?? '';
}
export const daysUntil = (day: string, today: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY);
/** Prices matter until the order reaches the supplier; from then on the order itself fixes them. */
export function pricesExpired(order: Obj, today: string): boolean {
    const end = pricesEnd(order);
    return !!end && end < today && !s(order.sentAt) && ['draft', 'validated', 'pending_approval', 'open', 'partial'].includes(s(order.status));
}
/** Days the approvals may take when every level uses the full time before it escalates. */
export const approvalDays = (levels: number, escalateAfterHours: number) => Math.ceil((Math.max(0, levels) * escalateAfterHours) / 24);

/**
 * Hours a step may wait before the next level may act too: the configured time, or less when the prices end sooner.
 * What is left until then is shared over the levels still to decide, plus one share to send the order.
 */
export function escalateHours(configured: number, stepSince: string, end: string, pendingLevels: number): number {
    if (!DATE.test(end)) return configured;
    const left = (Date.parse(`${end}T23:59:59Z`) - Date.parse(stepSince)) / 3_600_000;
    if (!Number.isFinite(left)) return configured;
    return Math.min(configured, Math.max(2, left / (Math.max(1, pendingLevels) + 1)));
}

// ----- Versions -----

export interface LineChange { no: number; item: string; what: 'added' | 'removed' | 'changed'; changes: Array<{ label: string; from: string; to: string }> }
/** What changed for the supplier between two versions of an order. */
export function versionDiff(before: Obj, after: Obj, currency = ''): LineChange[] {
    const money = (v: unknown) => `${currency ? `${currency} ` : ''}${n(v).toLocaleString('en', { maximumFractionDigits: 4 })}`;
    const name = (l: Obj) => s(l.itemName) || s(l.requirement);
    const out: LineChange[] = [];
    const a = list(before.lines), b = list(after.lines);
    for (const l of b) {
        const p = a.find((x) => n(x.no) === n(l.no));
        if (!p) { out.push({ no: n(l.no), item: name(l), what: 'added', changes: [{ label: 'Quantity', from: '', to: `${n(l.quantity)} ${s(l.unit)}` }, { label: 'Price', from: '', to: money(l.netUnitPrice) }] }); continue; }
        const changes: LineChange['changes'] = [];
        if (name(p) !== name(l)) changes.push({ label: 'Item', from: name(p), to: name(l) });
        if (n(p.quantity) !== n(l.quantity) || s(p.unit) !== s(l.unit)) changes.push({ label: 'Quantity', from: `${n(p.quantity)} ${s(p.unit)}`, to: `${n(l.quantity)} ${s(l.unit)}` });
        if (Math.abs(n(p.netUnitPrice) - n(l.netUnitPrice)) > 1e-9) changes.push({ label: 'Price', from: money(p.netUnitPrice), to: money(l.netUnitPrice) });
        if (s(p.dateRequired) !== s(l.dateRequired)) changes.push({ label: 'Needed by', from: s(p.dateRequired) || '-', to: s(l.dateRequired) || '-' });
        if (changes.length) out.push({ no: n(l.no), item: name(l), what: 'changed', changes });
    }
    const pa = obj(before.servicePlan), pb = obj(after.servicePlan), plan: LineChange['changes'] = [];
    if (s(pa.termsId) !== s(pb.termsId)) plan.push({ label: 'Rate card', from: s(pa.termsId) || '-', to: s(pb.termsId) || '-' });
    if (s(pa.end) !== s(pb.end)) plan.push({ label: 'Ends on', from: s(pa.end) || '-', to: s(pb.end) || '-' });
    if (plan.length) out.push({ no: 0, item: 'Rates and period', what: 'changed', changes: plan });
    for (const p of a) if (!b.some((x) => n(x.no) === n(p.no))) out.push({ no: n(p.no), item: name(p), what: 'removed', changes: [] });
    return out.sort((x, y) => x.no - y.no);
}

export type SyncState = 'none' | 'not_sent' | 'behind' | 'waiting' | 'question' | 'confirmed';
/** Which version the supplier works with. `supplierHas` is the last version it received before this one. */
export function supplierSync(order: Obj, ver: number): { state: SyncState; label: string } {
    const status = s(order.status), had = n(order.supplierHas);
    if (!['open', 'sent', 'partial', 'full'].includes(status)) return { state: 'none', label: '' };
    if (s(obj(order.supplierQuery).at) && !s(obj(order.ack).at)) return { state: 'question', label: `Supplier asks for a change to V${ver}` };
    if (s(obj(order.ack).at)) return { state: 'confirmed', label: `Supplier confirmed V${ver}` };
    if (s(order.sentAt)) return { state: 'waiting', label: had ? `Supplier has not confirmed V${ver}, it replaced V${had}` : `Waiting for the supplier to confirm V${ver}` };
    return had ? { state: 'behind', label: `Supplier still works with V${had}. Send V${ver}.` } : { state: 'not_sent', label: 'Not sent to the supplier yet' };
}
/** Goods arrive on a version that replaced another one and that the supplier never confirmed. */
export const versionUnconfirmed = (order: Obj) => n(order.supplierHas) > 0 && !s(obj(order.ack).at) && ['open', 'sent', 'partial'].includes(s(order.status));
