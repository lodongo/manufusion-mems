import { days, type Control, type Plan } from './projectPlan';

// Figures of the projects page. Completion follows the core milestones: those the organization marked as a must, or every
// milestone of a plan that has none marked.

export interface Core { total: number; done: number; /** Average of the core milestones, 0 to 100. */ percent: number; /** Dated in the year, and how many of those are done. */ dueYear: number; doneYear: number; late: number; next: { name: string; date: string } | null }
/** `bought`: the milestone follows purchases, and all of them passed its step. */
export function coreOf(p: Plan, bought: (k: Control) => boolean, today: string): Core {
    const must = p.controls.filter((k) => k.must || (k.scope && p.costs.some((c) => c.mark === k.id && c.total > 0))), list = must.length ? must : p.controls, year = today.slice(0, 4);
    const rows = list.map((k) => {
        const parts = p.activities.filter((a) => a.milestone === k.id).flatMap((a) => a.parts), span = (q: { start: string; end: string }) => Math.max(1, days(q.start, q.end)), whole = parts.reduce((s, q) => s + span(q), 0);
        const done = !!k.done || (!!k.step && bought(k)), work = whole > 0 ? parts.reduce((s, q) => s + Math.max(0, Math.min(100, q.progress)) * span(q), 0) / whole : 0;
        // Work that is all done still waits for the decision of a check, so only a milestone without one closes by its work.
        const over = done || (!k.scope && !k.check && !k.step && parts.length > 0 && work >= 100); return { k, over, percent: over ? 100 : Math.min(99, work) };
    });
    const due = rows.filter((r) => r.k.date.startsWith(year)), open = rows.filter((r) => !r.over && r.k.date).sort((a, b) => a.k.date.localeCompare(b.k.date));
    return { total: rows.length, done: rows.filter((r) => r.over).length, percent: rows.length ? Math.floor(rows.reduce((s, r) => s + r.percent, 0) / rows.length) : 0, dueYear: due.length, doneYear: due.filter((r) => r.over).length, late: open.filter((r) => r.k.date < today).length, next: open[0] ? { name: open[0].k.name, date: open[0].k.date } : null };
}

export const STAGES = ['0% to 24%', '25% to 49%', '50% to 74%', '75% to 100%'] as const;
export const stageOf = (percent: number) => Math.max(0, Math.min(3, Math.floor(percent / 25)));

export interface ProjectFacts { id: string; name: string; status: string; test: boolean; nodeName: string; manager: string; currency: string; start: string; finish: string; closedAt: string; working: number; committed: number; actual: number; pendingApprovals: number; core: Core; scopes: { count: number; toConfirm: number; initial: number; current: number; proposed: number; rejected: number } }
export const LIVE_PROJECT = ['active', 'gate_review', 'on_hold', 'restore_pending'];
export const isLive = (x: Pick<ProjectFacts, 'status'>) => LIVE_PROJECT.includes(x.status);
/** A closed project is complete, whatever its last milestone said. */
export const percentOf = (x: Pick<ProjectFacts, 'status' | 'core'>) => (x.status === 'closed' ? 100 : x.core.percent);
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100, share = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
export function statsOf(all: ProjectFacts[], today: string) {
    const year = today.slice(0, 4), counted = all.filter((x) => !['cancelled', 'rejected'].includes(x.status)), live = counted.filter(isLive), sum = (f: (x: ProjectFacts) => number, l = counted) => r2(l.reduce((s, x) => s + f(x), 0));
    const finishing = counted.filter((x) => x.finish.startsWith(year) || (x.status === 'closed' && x.closedAt.startsWith(year))), closedYear = counted.filter((x) => x.status === 'closed' && x.closedAt.startsWith(year)), due = sum((x) => x.core.dueYear), done = sum((x) => x.core.doneYear), working = sum((x) => x.working), committed = sum((x) => x.committed), actual = sum((x) => x.actual);
    return {
        year, projects: counted.length, live, counted, closed: counted.filter((x) => x.status === 'closed'), started: counted.filter((x) => x.start.startsWith(year)), finishing, closedYear,
        stages: STAGES.map((label, n) => ({ label, list: counted.filter((x) => stageOf(percentOf(x)) === n) })),
        average: counted.length ? Math.round(counted.reduce((s, x) => s + percentOf(x), 0) / counted.length) : null,
        milestones: { due, done, rate: share(done, due), total: sum((x) => x.core.total), allDone: sum((x) => x.core.done), late: sum((x) => x.core.late, live) },
        late: live.filter((x) => (x.finish && x.finish < today) || x.core.late > 0), over: live.filter((x) => x.committed > x.working + 0.005), toConfirm: live.filter((x) => x.scopes.toConfirm > 0), approvals: live.filter((x) => x.pendingApprovals > 0),
        cost: { working, committed, actual, left: r2(working - committed), used: share(committed, working), initial: sum((x) => x.scopes.initial), current: sum((x) => x.scopes.current), proposed: sum((x) => x.scopes.proposed), rejected: sum((x) => x.scopes.rejected), average: counted.length ? r2(working / counted.length) : 0 },
    };
}
