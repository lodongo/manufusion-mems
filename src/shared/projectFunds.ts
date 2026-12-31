import { costScore } from './score';

// The money of a project, and what an order takes from it. Pure rules, shared by the server, the screens and the tests.
// Only the approval of a purchase order stops for money. Every step before it shows the same figures as a warning.

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100, pos = (n: number) => r2(Math.max(0, n));
export type SourceKey = 'quarter' | 'year' | 'allocation' | 'unbudgeted';
export const SOURCES: Record<SourceKey, { label: string; ask: 'early' | 'allocation' | 'unbudgeted' }> = { quarter: { label: 'Early release of a later quarter', ask: 'early' }, year: { label: 'Early release of next year', ask: 'early' }, allocation: { label: 'Budget that is approved and not given yet', ask: 'allocation' }, unbudgeted: { label: 'Money that is not in the budget', ask: 'unbudgeted' } };
export interface Waiting { ref: string; title: string; amount: number; scope: string }
export interface Funds {
    project: string; name: string; currency: string; test: boolean;
    /** Approved for the project, given to it over all years, and usable today. */
    approved: number; allocated: number; released: number; later: number; nextYear: number;
    /** On approved orders, contracts and costs. */
    committed: number; /** Usable today and not committed. */ free: number;
    /** Purchases on their way to an order, and everything the plan still has to buy. */
    waiting: Waiting[]; coming: number; rest: number;
}
/** Where missing money can come from, nearest first. The amounts add up to what is missing. */
export function sourcesFor(f: Pick<Funds, 'later' | 'nextYear' | 'approved' | 'allocated'>, missing: number): Array<{ key: SourceKey; amount: number; room: number }> {
    let left = pos(missing); const out: Array<{ key: SourceKey; amount: number; room: number }> = [];
    for (const [key, room] of [['quarter', pos(f.later)], ['year', pos(f.nextYear)], ['allocation', pos(f.approved - f.allocated)]] as Array<[SourceKey, number]>) { const amount = r2(Math.min(left, room)); if (amount > 0) { out.push({ key, amount, room }); left = r2(left - amount); } }
    if (left > 0.004) out.push({ key: 'unbudgeted', amount: left, room: left }); return out;
}
/** What the purchases on their way still need, and what the whole project still needs, above the money that is usable today. */
export const missingNow = (f: Funds) => pos(f.coming - f.free), missingAll = (f: Funds) => pos(f.rest - f.free);
export interface OrderFunds { amount: number; ok: boolean; missing: number; left: number; /** Money given to the project that is left after the order, also for later. */ balance: number; rest: number; short: number; shortPct: number | null }
/** One order against the money. `rest` is what the project buys after it. */
export function orderAgainst(f: Funds, amount: number, rest: number): OrderFunds {
    const missing = pos(amount - f.free), balance = r2(f.allocated - f.committed - amount), short = pos(rest - Math.max(0, balance));
    return { amount: r2(amount), ok: missing <= 0.005, missing, left: r2(f.free - amount), balance, rest: r2(rest), short, shortPct: rest > 0 ? Math.round((short / rest) * 1000) / 10 : null };
}
export interface Change { from: number; to: number; diff: number; pct: number | null; score: number }
export const changeOf = (from: number, to: number): Change => ({ from: r2(from), to: r2(to), diff: r2(to - from), pct: from > 0 ? Math.round(((to - from) / from) * 1000) / 10 : null, score: from > 0 ? costScore(to, from) : 50 });
