// ---------------------------------------------------------------------------
// Project Management (PRJ): dashboards, trackers and KPIs computed from the records themselves (pure, no database).
//
// KPI structure (project health): schedule, cost, scope, risk, team, quality, safety, stakeholders and communication,
// actions, delivery. Every KPI has a definition, a formula over the project's data, a target and an amber band; the
// rating is green, amber or red, or "no data" when the records needed do not exist yet (never guessed).
// Closure trackers: for every register with an open/closed life, total, open, closed, overdue, closure rate, on-time
// closure rate and average days to close. Targets for turnaround follow FIDIC 2017 where it sets one (engineer's
// determination of a claim 42 days, interim payment certificate 28 days).
// ---------------------------------------------------------------------------
import { dnum, dstr, earnedValue, type Baseline, type SchedTask } from './astProjectsModel';
import { budgetView, contractView, hseStats, qualityStats, r2, type Entry, type Item, type PrjLists } from './prjModel';
import { SPEC_BY_TYPE } from './prjSpec';

type Obj = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Obj[] : []);
const pct = (a: number, b: number) => (b > 0 ? r2(a / b * 100) : null);
const day = (iso: string) => (iso ? dnum(iso.slice(0, 10)) : 0);

// ----- Closure trackers -----

export interface ClosureRule { closed: string[]; due?: string; targetDays?: number }
export const CLOSURE: Record<string, ClosureRule> = {
    action: { closed: ['verified', 'cancelled'], due: 'due' },
    incident: { closed: ['closed'], targetDays: 14 },
    hseInspection: { closed: ['closed'], targetDays: 14 },
    ncr: { closed: ['closed'], targetDays: 30 },
    punch: { closed: ['closed'], due: 'due', targetDays: 30 },
    itp: { closed: ['passed'], due: 'planned' },
    submittal: { closed: ['approved', 'approved_comments', 'rejected'], due: 'due', targetDays: 14 },
    raid: { closed: ['closed'], due: 'due' },
    change: { closed: ['approved', 'rejected'], targetDays: 14 },
    variation: { closed: ['approved', 'rejected'], targetDays: 14 },
    claim: { closed: ['agreed', 'declined'], targetDays: 42 },
    ipc: { closed: ['certified', 'paid'], targetDays: 28 },
    certificate: { closed: ['issued', 'withdrawn'], targetDays: 14 },
    permit: { closed: ['granted', 'refused', 'expired'], targetDays: 60 },
    dispute: { closed: ['resolved'], targetDays: 90 },
    lesson: { closed: ['endorsed'], targetDays: 30 },
};
/** When an entry reached a closed status (from its own history). */
export function closedAt(e: Entry, rule: ClosureRule) {
    const h = (e.history ?? []).filter((x) => rule.closed.includes(s(x.status))).map((x) => s(x.at)).sort();
    return h[0] ?? (rule.closed.includes(e.status) ? e.updatedAt : '');
}
export function dueOf(e: Entry, rule: ClosureRule) {
    if (rule.due && s(e.data[rule.due])) return s(e.data[rule.due]);
    if (rule.targetDays) return dstr(day(e.createdAt) + rule.targetDays);
    return '';
}
export interface ClosureRow { type: string; label: string; total: number; open: number; closed: number; overdue: number; closureRate: number | null; onTimeRate: number | null; avgDaysToClose: number | null; oldestOpenDays: number | null }
export function closureStats(all: Entry[], today: string): ClosureRow[] {
    const t = dnum(today);
    return Object.entries(CLOSURE).map(([type, rule]) => {
        const items = all.filter((e) => e.type === type && !['draft', 'rejected'].includes(e.status) || (e.type === type && rule.closed.includes(e.status)));
        const closed = items.filter((e) => rule.closed.includes(e.status));
        const open = items.filter((e) => !rule.closed.includes(e.status));
        const overdue = open.filter((e) => dueOf(e, rule) && dnum(dueOf(e, rule)) < t);
        const closedDays = closed.map((e) => ({ e, at: closedAt(e, rule) })).filter((x) => x.at);
        const onTime = closedDays.filter((x) => !dueOf(x.e, rule) || x.at.slice(0, 10) <= dueOf(x.e, rule));
        const ages = open.map((e) => t - day(e.createdAt));
        return {
            type, label: SPEC_BY_TYPE[type]?.plural ?? type, total: items.length, open: open.length, closed: closed.length, overdue: overdue.length,
            closureRate: pct(closed.length, items.length), onTimeRate: pct(onTime.length, closedDays.length),
            avgDaysToClose: closedDays.length ? r2(closedDays.reduce((a, x) => a + (day(x.at) - day(x.e.createdAt)), 0) / closedDays.length) : null,
            oldestOpenDays: ages.length ? Math.max(...ages) : null,
        };
    }).filter((r) => r.total > 0 || ['action', 'incident', 'ncr', 'raid'].includes(r.type));
}

// ----- Safety: near misses and the incident pyramid (Heinrich / Bird) -----

export function nearMissTracker(all: Entry[], lists: PrjLists, today: string) {
    const inc = all.filter((e) => e.type === 'incident');
    const byType = lists.prjIncidentTypes.map((x: Item) => ({ code: x.code, label: x.label, category: x.category, count: inc.filter((e) => s(e.data.incidentType) === x.code).length }));
    const near = byType.filter((x) => /near miss|unsafe|dangerous/i.test(x.label)).reduce((a, x) => a + x.count, 0);
    const recordable = byType.filter((x) => x.category === 'recordable').reduce((a, x) => a + x.count, 0);
    const firstAid = byType.filter((x) => /first aid/i.test(x.label)).reduce((a, x) => a + x.count, 0);
    const t = dnum(today);
    const weeks = Array.from({ length: 12 }, (_, i) => { const end = t - (11 - i) * 7; return { week: dstr(end - 6), near: inc.filter((e) => /near|unsafe|dangerous/i.test(lists.prjIncidentTypes.find((x) => x.code === s(e.data.incidentType))?.label ?? '') && day(s(e.data.date)) > end - 7 && day(s(e.data.date)) <= end).length, all: inc.filter((e) => day(s(e.data.date)) > end - 7 && day(s(e.data.date)) <= end).length }; });
    return { byType, nearMisses: near, recordable, firstAid, ratio: recordable ? r2(near / recordable) : null, weeks };
}

// ----- Risk breakdown (ISO 31000) -----

export function riskBreakdown(all: Entry[], lists: PrjLists, today: string) {
    const risks = all.filter((e) => e.type === 'raid');
    const open = risks.filter((e) => e.status === 'open');
    const heat = Array.from({ length: 5 }, () => Array(5).fill(0) as number[]);
    for (const e of open) { const p = n(e.data.probability), i = n(e.data.impact); if (p >= 1 && i >= 1) heat[5 - p][i - 1] += 1; }
    const residual = Array.from({ length: 5 }, () => Array(5).fill(0) as number[]);
    for (const e of open) { const p = n(e.data.residualProbability), i = n(e.data.residualImpact); if (p >= 1 && i >= 1) residual[5 - p][i - 1] += 1; }
    const byCategory = lists.prjRiskCategories.map((c) => ({ code: c.code, label: c.label, open: open.filter((e) => s(e.data.category) === c.code).length, high: open.filter((e) => s(e.data.category) === c.code && n(e.data.probability) * n(e.data.impact) >= 15).length, closed: risks.filter((e) => s(e.data.category) === c.code && e.status === 'closed').length })).filter((x) => x.open + x.closed > 0);
    const byType = lists.prjRaidTypes.map((c) => ({ code: c.code, label: c.label, open: open.filter((e) => s(e.data.raidType) === c.code).length, closed: risks.filter((e) => s(e.data.raidType) === c.code && e.status === 'closed').length })).filter((x) => x.open + x.closed > 0);
    const major = open.filter((e) => n(e.data.probability) * n(e.data.impact) >= 10);
    const t = dnum(today);
    const ready = major.filter((e) => s(e.data.action).length >= 5 && s(e.data.due) && dnum(s(e.data.due)) >= t);
    const top = [...open].sort((a, b) => n(b.data.probability) * n(b.data.impact) - n(a.data.probability) * n(a.data.impact)).slice(0, 8).map((e) => ({ code: e.code, title: s(e.data.title), score: n(e.data.probability) * n(e.data.impact), owner: s(e.data.owner), due: s(e.data.due) }));
    return { heat, residual, byCategory, byType, total: risks.length, open: open.length, high: open.filter((e) => n(e.data.probability) * n(e.data.impact) >= 15).length, exposure: open.reduce((a, e) => a + n(e.data.probability) * n(e.data.impact), 0), responseReadiness: pct(ready.length, major.length), closureRate: pct(risks.length - open.length, risks.length), top };
}

// ----- Progress -----

export interface PTask extends SchedTask { name?: string; wbs?: string; owner?: string; actualFinish?: string }
export function progressView(p: Obj, today: string) {
    const tasks = arr(obj(p.schedule).tasks) as unknown as PTask[];
    const base = new Map((arr(p.baselines).slice(-1)[0]?.tasks as Obj[] | undefined ?? []).map((t) => [s(t.id), s(t.end)]));
    const t = dnum(today);
    const plannedEnd = (k: PTask) => base.get(k.id) || k.end;
    const done = tasks.filter((k) => k.progress >= 100), started = tasks.filter((k) => k.progress > 0 && k.progress < 100);
    const overdue = tasks.filter((k) => k.progress < 100 && dnum(plannedEnd(k)) < t);
    const ms = tasks.filter((k) => k.milestone);
    const msDone = ms.filter((k) => k.progress >= 100);
    const msOnTime = msDone.filter((k) => !k.actualFinish || k.actualFinish <= plannedEnd(k));
    const dueSoFar = tasks.filter((k) => dnum(plannedEnd(k)) <= t);
    const completedOnTime = dueSoFar.filter((k) => k.progress >= 100 && (!k.actualFinish || k.actualFinish <= plannedEnd(k)));
    const wbs = arr(p.wbs).map((w) => {
        const ts = tasks.filter((k) => k.wbs === s(w.code) || s(k.wbs).startsWith(`${s(w.code)}.`));
        const b = ts.reduce((a, k) => a + k.budget, 0);
        return { code: s(w.code), name: s(w.name), tasks: ts.length, percent: b > 0 ? r2(ts.reduce((a, k) => a + k.budget * k.progress / 100, 0) / b * 100) : ts.length ? r2(ts.reduce((a, k) => a + k.progress, 0) / ts.length) : 0 };
    }).filter((w) => w.tasks > 0);
    const weeks = Array.from({ length: 8 }, (_, i) => { const end = t - (7 - i) * 7; return { week: dstr(end - 6), completed: tasks.filter((k) => k.actualFinish && day(k.actualFinish) > end - 7 && day(k.actualFinish) <= end).length, due: tasks.filter((k) => day(plannedEnd(k)) > end - 7 && day(plannedEnd(k)) <= end).length }; });
    const upcoming = tasks.filter((k) => k.progress < 100 && dnum(plannedEnd(k)) >= t && dnum(plannedEnd(k)) <= t + 30).sort((a, b) => plannedEnd(a).localeCompare(plannedEnd(b))).slice(0, 10).map((k) => ({ id: k.id, name: s(k.name), end: plannedEnd(k), milestone: k.milestone, progress: k.progress }));
    const late = overdue.sort((a, b) => plannedEnd(a).localeCompare(plannedEnd(b))).slice(0, 10).map((k) => ({ id: k.id, name: s(k.name), end: plannedEnd(k), milestone: k.milestone, progress: k.progress, daysLate: t - dnum(plannedEnd(k)) }));
    return {
        tasks: { total: tasks.length, notStarted: tasks.length - done.length - started.length, inProgress: started.length, completed: done.length, overdue: overdue.length },
        milestones: { total: ms.length, done: msDone.length, onTime: msOnTime.length, overdue: ms.filter((k) => k.progress < 100 && dnum(plannedEnd(k)) < t).length },
        taskCompletionRate: pct(completedOnTime.length, dueSoFar.length), milestoneOnTimeRate: pct(msOnTime.length, msDone.length), wbs, weeks, upcoming, late,
        log: arr(p.progressLog).slice(-60),
    };
}

// ----- Cost -----

export function costView(p: Obj, all: Entry[], today: string) {
    const bv = budgetView(p, all);
    const contracts = all.filter((e) => e.type === 'contract' && ['active', 'taken_over', 'performance_certified', 'closed'].includes(e.status));
    const views = contracts.map((c) => ({ c, v: contractView(c, all) }));
    const costs = all.filter((e) => e.type === 'cost' && e.status === 'posted');
    const byWbs = arr(p.wbs).filter((w) => !s(w.code).includes('.')).map((w) => {
        const inW = (code: string) => code === s(w.code) || code.startsWith(`${s(w.code)}.`);
        const committed = views.filter((x) => inW(s(x.c.data.wbs))).reduce((a, x) => a + x.v.revisedSum, 0);
        const actual = views.filter((x) => inW(s(x.c.data.wbs))).reduce((a, x) => a + x.v.grossCertified, 0) + costs.filter((e) => inW(s(e.data.wbs))).reduce((a, e) => a + n(e.data.amount), 0);
        const budget = n(w.budget);
        return { code: s(w.code), name: s(w.name), budget, committed: r2(committed), actual: r2(actual), variance: r2(budget - Math.max(committed, actual)) };
    });
    const byContract = views.map(({ c, v }) => ({ code: c.code, title: s(c.data.title), sum: v.sum, revisedSum: v.revisedSum, certified: v.grossCertified, paid: v.paid, retention: v.retentionHeld, variationPct: v.sum ? r2(v.variations / v.sum * 100) : 0 }));
    // Cash flow by month: payments of certificates and retention, and other actual costs.
    const months = new Map<string, { paid: number; certified: number }>();
    const add = (m: string, k: 'paid' | 'certified', v: number) => { if (!m) return; const x = months.get(m) ?? { paid: 0, certified: 0 }; x[k] += v; months.set(m, x); };
    for (const e of all.filter((x) => x.type === 'ipc' && ['certified', 'paid'].includes(x.status))) { add(s(e.data.periodEnd).slice(0, 7), 'certified', n(obj(e.data.calc).netDue)); if (e.status === 'paid') add(s(e.data.paidOn || e.data.periodEnd).slice(0, 7), 'paid', n(obj(e.data.calc).netDue)); }
    for (const e of costs) { add(s(e.data.date).slice(0, 7), 'paid', n(e.data.amount)); add(s(e.data.date).slice(0, 7), 'certified', n(e.data.amount)); }
    let cp = 0, cc = 0;
    const cashflow = [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, x]) => { cp += x.paid; cc += x.certified; return { month, paid: r2(x.paid), certified: r2(x.certified), cumPaid: r2(cp), cumCertified: r2(cc) }; });
    // Planned value curve by month from the active baseline (or the current plan).
    const tasks = arr(obj(p.schedule).tasks) as unknown as SchedTask[];
    const bl = arr(p.baselines).slice(-1)[0] as unknown as Baseline | undefined;
    const planTasks = bl?.tasks ?? tasks.map((t) => ({ id: t.id, start: t.start, end: t.end, budget: t.budget }));
    const starts = planTasks.map((t) => t.start).filter(Boolean).sort(), ends = planTasks.map((t) => t.end).filter(Boolean).sort();
    const curve: Array<{ month: string; pv: number; ev: number | null; ac: number | null }> = [];
    if (starts.length) {
        const log = arr(p.progressLog);
        let m = starts[0].slice(0, 7);
        const last = (ends[ends.length - 1] > today ? ends[ends.length - 1] : today).slice(0, 7);
        for (let i = 0; i < 60 && m <= last; i++) {
            const [y, mo] = m.split('-').map(Number);
            const next = `${mo === 12 ? y + 1 : y}-${String(mo === 12 ? 1 : mo + 1).padStart(2, '0')}`;
            const pv = earnedValue(tasks, bl, 0, dstr(dnum(`${next}-01`) - 1)).pv;
            const snap = log.filter((x) => s(x.date).slice(0, 7) === m).pop();
            curve.push({ month: m, pv, ev: snap ? n(snap.ev) : null, ac: snap ? n(snap.ac) : null });
            m = next;
        }
    }
    return { budget: bv, byWbs, byContract, cashflow, curve, utilization: pct(Math.max(bv.committed, bv.actual), bv.working) };
}

// ----- KPI structure -----

export type Rating = 'good' | 'warn' | 'bad' | 'na';
export interface Kpi { code: string; label: string; value: number | null; unit: '%' | 'ratio' | 'days' | 'count' | 'money' | 'score' | 'rate'; rating: Rating; target: string; definition: string }
const rate = (v: number | null, good: number, warn: number, up = true): Rating => (v === null ? 'na' : up ? (v >= good ? 'good' : v >= warn ? 'warn' : 'bad') : v <= good ? 'good' : v <= warn ? 'warn' : 'bad');
const K = (code: string, label: string, value: number | null, unit: Kpi['unit'], good: number, warn: number, up: boolean, target: string, definition: string): Kpi => ({ code, label, value: value === null ? null : r2(value), unit, rating: rate(value, good, warn, up), target, definition });

export function projectKpis(p: Obj, all: Entry[], lists: PrjLists, today: string) {
    const tasks = arr(obj(p.schedule).tasks) as unknown as SchedTask[];
    const bl = arr(p.baselines).slice(-1)[0] as unknown as Baseline | undefined;
    const bv = budgetView(p, all);
    let ev: ReturnType<typeof earnedValue> | null = null;
    try { ev = tasks.length ? earnedValue(tasks, bl, bv.actual, today) : null; } catch { ev = null; }
    const pr = progressView(p, today);
    const h = hseStats(all, lists, today), q = qualityStats(all), nm = nearMissTracker(all, lists, today), rk = riskBreakdown(all, lists, today);
    const cl = new Map(closureStats(all, today).map((c) => [c.type, c]));
    const t = dnum(today);
    const vars = all.filter((e) => e.type === 'variation');
    const changes = all.filter((e) => e.type === 'change' && e.status === 'approved');
    const changeValue = Math.abs(changes.reduce((a, e) => a + n(e.data.cost), 0)) + Math.abs(vars.filter((e) => e.status === 'approved').reduce((a, e) => a + n(e.data.cost), 0));
    const creep = vars.filter((e) => ['draft', 'pending_approval'].includes(e.status) && s(e.data.instructed) && dnum(s(e.data.instructed)) < t - 7);
    const phases = Object.values(obj(p.checklist)).flatMap((ph) => Object.values(obj(ph)));
    const issues = all.filter((e) => e.type === 'raid' && /issue/i.test(lists.prjRaidTypes.find((x) => x.code === s(e.data.raidType))?.label ?? ''));
    const issuesOnTime = issues.filter((e) => e.status === 'closed' && (!s(e.data.due) || (closedAt(e, CLOSURE.raid) || '').slice(0, 10) <= s(e.data.due)));
    const approvals = all.filter((e) => obj(e.approval).requestedAt && objsApproved(e));
    const turnaround = approvals.length ? approvals.reduce((a, e) => a + (day(lastApproval(e)) - day(s(obj(e.approval).requestedAt))), 0) / approvals.length : null;
    const start = s(obj(obj(p.phaseDates).initiation).start) || s(p.createdAt).slice(0, 10);
    const monthsActive = start ? Math.max(1, Math.floor((t - dnum(start)) / 30)) : 0;
    const reports = all.filter((e) => e.type === 'report').length;
    const hoursNext = (() => { const end = t + 28; let hrs = 0; const people = new Set<string>(); for (const k of tasks) { const a = dnum(k.start), b = Math.max(a, dnum(k.end)); const ov = Math.max(0, Math.min(b, end) - Math.max(a, t) + 1); for (const r of k.resources) { people.add(`${r.type}|${r.name}`); hrs += r.hours * ov / (b - a + 1); } } return { hrs, people: people.size }; })();
    const ncrRework = all.filter((e) => e.type === 'ncr' && /rework|repair/i.test(lists.prjNcrDispositions.find((x) => x.code === s(e.data.disposition))?.label ?? '')).length;
    const actions = cl.get('action');
    const prodNow = pr.weeks.slice(-4).reduce((a, w) => a + w.completed, 0), prodBefore = pr.weeks.slice(0, 4).reduce((a, w) => a + w.completed, 0);
    const groups: Array<{ group: string; kpis: Kpi[] }> = [
        { group: 'Schedule health', kpis: [
            K('SV', 'Schedule variance', ev ? ev.sv : null, 'money', 0, -0.05 * (ev?.bac || 1), true, '≥ 0', 'Earned value minus planned value (EV − PV).'),
            K('SPI', 'Schedule performance index', ev?.spi ?? null, 'ratio', 0.95, 0.85, true, '≥ 0.95', 'Earned value divided by planned value (EV ÷ PV).'),
            K('MOTR', 'Milestone on-time rate', pr.milestoneOnTimeRate, '%', 90, 75, true, '≥ 90%', '% of completed milestones finished by their baseline date.'),
        ] },
        { group: 'Cost control', kpis: [
            K('CV', 'Cost variance', ev && ev.ac > 0 ? ev.cv : null, 'money', 0, -0.05 * (ev?.bac || 1), true, '≥ 0', 'Earned value minus actual cost (EV − AC).'),
            K('CPI', 'Cost performance index', ev?.cpi ?? null, 'ratio', 0.95, 0.85, true, '≥ 0.95', 'Earned value divided by actual cost (EV ÷ AC).'),
            K('BUR', 'Budget utilization rate', pct(Math.max(bv.committed, bv.actual), bv.working), '%', 90, 100, false, '≤ 90% before handover', '% of the working budget committed or spent.'),
            K('FCV', 'Forecast variance at completion', bv.working ? bv.working - bv.forecast : null, 'money', 0, -0.05 * bv.working, true, '≥ 0', 'Working budget minus forecast final cost (committed or actual, plus pending variations and claims).'),
        ] },
        { group: 'Scope control', kpis: [
            K('SCR', 'Scope change rate', pct(changeValue, bv.base), '%', 5, 10, false, '≤ 5% of budget', 'Approved change requests and variations as % of the base budget.'),
            K('SCF', 'Scope creep frequency', pct(creep.length, vars.length), '%', 0, 10, false, '0%', '% of variations instructed more than 7 days ago and still not approved (work added without approval).'),
            K('RCR', 'Requirements completion rate', pct(phases.filter((x) => obj(x).done === true).length, phases.length), '%', 90, 70, true, '≥ 90%', '% of phase deliverables completed with evidence.'),
        ] },
        { group: 'Risk management', kpis: [
            K('RKC', 'Risk closure rate', rk.closureRate, '%', 50, 25, true, '≥ 50%', '% of risks, issues and actions in the RAID log that are closed.'),
            K('HRE', 'High-risk exposure', rk.total ? rk.high : null, 'count', 0, 2, false, '0', 'Open risks scoring 15 or more (probability × impact).'),
            K('RRR', 'Risk response readiness', rk.responseReadiness, '%', 90, 70, true, '≥ 90%', '% of open major risks (score ≥ 10) with a response action due in the future.'),
        ] },
        { group: 'Team performance', kpis: [
            K('TCR', 'Task completion rate', pr.taskCompletionRate, '%', 90, 75, true, '≥ 90%', '% of tasks due by today that were completed by their planned date.'),
            K('RUT', 'Resource utilization (next 4 weeks)', hoursNext.people ? pct(hoursNext.hrs, hoursNext.people * 160) : null, '%', 85, 100, false, '70–85%', 'Planned hours in the next 4 weeks over capacity (40 hours a week per resource).'),
            K('PTR', 'Productivity trend', prodBefore ? pct(prodNow - prodBefore, prodBefore) : prodNow ? 100 : null, '%', 0, -20, true, '≥ 0%', 'Change in tasks completed in the last 4 weeks against the 4 weeks before.'),
        ] },
        { group: 'Quality health', kpis: [
            K('DR', 'Defect rate', q.itpDone ? r2(q.ncrTotal / q.itpDone * 10) : null, 'rate', 1, 2, false, '≤ 1 per 10 inspections', 'Non-conformances per 10 completed inspections and tests.'),
            K('RWP', 'Rework percentage', pct(ncrRework, q.itpDone), '%', 5, 10, false, '≤ 5%', 'NCRs dispositioned rework or repair as % of completed inspections.'),
            K('QPR', 'Quality pass rate', q.itpFirstPassPct, '%', 95, 85, true, '≥ 95%', '% of inspections and tests passed first time.'),
        ] },
        { group: 'Health and safety', kpis: [
            K('LTIFR', 'Lost time injury frequency rate', h.ltifr, 'rate', 0, 1, false, '0', 'Lost time injuries × 1,000,000 ÷ hours worked.'),
            K('TRIR', 'Total recordable incident rate', h.trir, 'rate', 0.5, 1, false, '≤ 0.5', 'Recordable incidents × 200,000 ÷ hours worked.'),
            K('NMR', 'Near-miss reporting ratio', nm.recordable ? nm.ratio : nm.nearMisses ? nm.nearMisses : null, 'ratio', 10, 3, true, '≥ 10 per recordable', 'Near misses and unsafe observations reported per recordable incident (a healthy reporting culture reports many).'),
            K('HIS', 'HSE inspection score', h.inspectionScore, '%', 90, 80, true, '≥ 90%', 'Average compliance score of HSE inspections.'),
            K('ICR', 'Incident investigation closure rate', cl.get('incident')?.closureRate ?? null, '%', 90, 70, true, '≥ 90%', '% of incidents closed with root cause and corrective action.'),
        ] },
        { group: 'Stakeholders and communication', kpis: [
            K('DTT', 'Decision turnaround time', turnaround, 'days', 5, 10, false, '≤ 5 days', 'Average days from submission to final chart-of-authority approval.'),
            K('IRR', 'Issue resolution rate', pct(issuesOnTime.length, issues.length), '%', 90, 70, true, '≥ 90%', '% of issues closed by their due date.'),
            K('CCR', 'Communication completion rate', monthsActive ? pct(Math.min(reports, monthsActive), monthsActive) : null, '%', 100, 80, true, '100%', 'Monthly progress reports published against months the project has been active.'),
        ] },
        { group: 'Actions', kpis: [
            K('ACR', 'Action closure rate', actions?.closureRate ?? null, '%', 90, 70, true, '≥ 90%', '% of actions verified closed (or cancelled).'),
            K('AOT', 'Actions closed on time', actions?.onTimeRate ?? null, '%', 90, 75, true, '≥ 90%', '% of closed actions verified by their due date.'),
            K('AOD', 'Overdue actions', actions?.total ? actions.overdue : null, 'count', 0, 3, false, '0', 'Open actions past their due date.'),
        ] },
        { group: 'Project delivery', kpis: [
            K('OCR', 'Overall completion rate', ev?.percentComplete ?? null, '%', 100, 0, true, 'Per plan', '% of total planned work completed (earned value ÷ budget at completion).'),
            K('DOT', 'Deliverable on-time rate', pr.taskCompletionRate, '%', 90, 75, true, '≥ 90%', '% of planned deliverables (tasks) completed by their deadline.'),
        ] },
    ];
    const rated = groups.flatMap((g) => g.kpis).filter((k) => k.rating !== 'na');
    const health = rated.length ? r2(rated.reduce((a, k) => a + (k.rating === 'good' ? 100 : k.rating === 'warn' ? 60 : 20), 0) / rated.length) : null;
    groups[groups.length - 1].kpis.push(K('PHS', 'Project health score', health, 'score', 80, 60, true, '≥ 80', 'Combined indicator: every rated KPI counts 100 (green), 60 (amber) or 20 (red).'));
    return { groups, health, evm: ev, progress: pr, risk: rk, nearMiss: nm };
}
function objsApproved(e: Entry) { const steps = arr(obj(e.approval).steps); return steps.length > 0 && steps.every((x) => s(x.status) === 'approved'); }
function lastApproval(e: Entry) { return arr(obj(e.approval).steps).map((x) => s(x.at)).sort().pop() ?? ''; }

/** The snapshot kept each day for the progress and cost trends (S-curve). */
export function progressSnapshot(p: Obj, all: Entry[], today: string) {
    const tasks = arr(obj(p.schedule).tasks) as unknown as SchedTask[];
    const bv = budgetView(p, all);
    let ev: ReturnType<typeof earnedValue> | null = null;
    try { ev = tasks.length ? earnedValue(tasks, arr(p.baselines).slice(-1)[0] as unknown as Baseline | undefined, bv.actual, today) : null; } catch { ev = null; }
    return { date: today, pv: ev?.pv ?? 0, ev: ev?.ev ?? 0, ac: bv.actual, committed: bv.committed, percent: ev?.percentComplete ?? 0, spi: ev?.spi ?? null, cpi: ev?.cpi ?? null };
}
