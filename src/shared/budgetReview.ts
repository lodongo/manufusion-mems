/**
 * A project asks for its whole budget, phase by phase. Whoever decides moves the amounts of the phases, and the years follow
 * from the dates of the phases. No database access: the server applies the same sums that the screens show live.
 */
import { r2, spread, sum, yearOf } from './projectBudget';

export interface PhaseSpan { id: string; name: string; start: string; finish: string }
export type Amounts = Record<string, number>;
export interface PhaseYear { fy: number; quarters: number[]; phases: Amounts }
export const totalOf = (a: Amounts) => sum(Object.values(a));

/** Shares a total over the phases by weight. The parts always add up to it. */
export function byWeight(total: number, rows: Array<{ id: string; weight: number }>): Amounts {
    const all = rows.reduce((s, x) => s + Math.max(0, x.weight), 0), use = all > 0 ? rows.filter((x) => x.weight > 0) : rows, out: Amounts = {}; let left = r2(total);
    use.forEach((x, i) => { const v = i === use.length - 1 ? left : Math.min(left, Math.floor(((total * (all > 0 ? x.weight / all : 1 / use.length)) + 1e-9) * 100) / 100); out[x.id] = r2(v); left = r2(left - v); });
    return out;
}
/** Everything a project still needs: what each phase was approved for, less what it has. The reserve is shared with it. */
export const wholeBudget = (need: number, phases: Array<{ id: string; amount: number; allocated: number }>): Amounts => { const left = phases.map((p) => ({ id: p.id, weight: r2(p.amount - p.allocated) })); return byWeight(need, left.some((x) => x.weight > 0) ? left : phases.map((p) => ({ id: p.id, weight: p.amount }))); };
/** The years and quarters of phase amounts. A closed year passes its part to the first quarter of the next one. */
export function phaseYears(phases: PhaseSpan[], amounts: Amounts, startMonth: number, today: string, closed: number[] = []): PhaseYear[] {
    const out = new Map<number, PhaseYear>();
    for (const p of phases) {
        const v = r2(amounts[p.id] ?? 0); if (!(v > 0)) continue;
        for (const y of spread(v, p.start, p.finish, startMonth, today)) {
            let fy = y.fy, q = y.quarters; while (closed.includes(fy)) { fy++; q = [sum(q), 0, 0, 0]; }
            const row = out.get(fy) ?? { fy, quarters: [0, 0, 0, 0], phases: {} }; row.quarters = row.quarters.map((x, i) => r2(x + q[i])); row.phases[p.id] = r2((row.phases[p.id] ?? 0) + sum(q)); out.set(fy, row);
        }
    }
    return [...out.values()].filter((y) => sum(y.quarters) > 0).sort((a, b) => a.fy - b.fy);
}
/** Moves the total and keeps the shape of the phases. No phase goes below what is ordered in it. */
export function scaleTo(total: number, now: Amounts, base: Amounts, floor: Amounts = {}): Amounts {
    const ids = Object.keys(base), least = totalOf(Object.fromEntries(ids.map((k) => [k, floor[k] ?? 0]))), want = Math.max(r2(total), least), shape = totalOf(now) > 0 ? now : base, extra = r2(want - least);
    const more = byWeight(extra, ids.map((id) => ({ id, weight: Math.max(0, (shape[id] ?? 0) - (floor[id] ?? 0)) })));
    return Object.fromEntries(ids.map((id) => [id, r2((floor[id] ?? 0) + (more[id] ?? 0))]));
}
/** Reads the amounts a person sent. Unknown phases and negative amounts are refused. */
export function readAmounts(raw: unknown, phases: Array<{ id: string }>): Amounts {
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}, out: Amounts = {};
    for (const k of Object.keys(o)) if (!phases.some((p) => p.id === k)) throw new Error('Choose the phases of this project.');
    for (const p of phases) { const v = Number(o[p.id] ?? 0); if (!Number.isFinite(v) || v < 0 || v > 1e14) throw new Error('Enter an amount of 0 or more for each phase.'); out[p.id] = r2(v); }
    return out;
}
export const sameAmounts = (a: Amounts, b: Amounts) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 0.005);
/** Colour of how much of a budget is given out: green with room, yellow when it fills, red when it is too much. */
export const fillScore = (pct: number) => (pct > 100.005 ? 0 : pct <= 70 ? 100 : 100 - ((pct - 70) / 30) * 60);

// ----- What the screens show while people decide -----

export interface BoardPhase extends PhaseSpan { /** Approved with the business case or the plan. */ approved: number; /** Given before, all years. */ allocated: number; /** What is asked, or what the phase has now when a given budget is reviewed. */ asked: number; /** On orders already. It cannot be taken away. */ floor: number }
export interface BoardProject { id: string; name: string; unit: string; currency: string; full: number; allocated: number; /** Most that it can have in this request or year. */ cap: number; floor: number; phases: BoardPhase[]; /** The level that pays, and its rate, by year. */ homes: Record<string, { node: string; rate: number | null }> }
export interface BoardPeriod { fy: number; label: string; node: string; level: string; currency: string; amount: number; reserve: number; divided: number; /** Given to projects, those on this page left out. */ projects: number; held: number; free: number; others: Array<{ name: string; amount: number }> }
export interface Board { startMonth: number; today: string; closed: number[]; /** The only year, when a given budget is reviewed. */ year: number | null; projects: BoardProject[]; periods: BoardPeriod[] }
export interface PeriodUse extends BoardPeriod { /** This page takes this much. */ here: number; left: number; pct: number }
/** The budget of each year with the amounts as they are on the screen now. Years without a budget are listed apart. */
export function usageOf(b: Board, amounts: Record<string, Amounts>): { periods: PeriodUse[]; planned: Array<{ fy: number; name: string; currency: string; amount: number }>; noRate: string[] } {
    const here = new Map<string, number>(), planned: Array<{ fy: number; name: string; currency: string; amount: number }> = [], noRate: string[] = [];
    for (const p of b.projects) {
        const a = amounts[p.id] ?? {}, years = b.year === null ? phaseYears(p.phases, a, b.startMonth, b.today, b.closed).map((y) => ({ fy: y.fy, amount: sum(y.quarters) })) : [{ fy: b.year, amount: totalOf(a) }];
        for (const y of years) { const h = p.homes[y.fy]; if (!h) planned.push({ fy: y.fy, name: p.name, currency: p.currency, amount: y.amount }); else if (!h.rate) noRate.push(`${p.currency} ${y.fy}`); else { const k = `${y.fy}|${h.node}`; here.set(k, r2((here.get(k) ?? 0) + y.amount / h.rate)); } }
    }
    return { periods: b.periods.filter((x) => b.year !== null || here.has(`${x.fy}|${x.node}`)).map((x) => { const v = here.get(`${x.fy}|${x.node}`) ?? 0, left = r2(x.free - v); return { ...x, here: v, left, pct: x.amount > 0 ? Math.round(((x.amount - left) / x.amount) * 1000) / 10 : 0 }; }), planned, noRate };
}
export const currentYear = (b: Board) => yearOf(b.today, b.startMonth);
