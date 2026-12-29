/**
 * The yearly project budget: divided down the organization, then allocated to projects.
 * Pure arithmetic, no database: the server applies a request with it and the screens preview the same result.
 *
 * Money of a level is in the budget currency. Money of a project is in the project's currency, at the fixed rate of the year.
 */
type Obj = Record<string, unknown>;
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const fail = (m: string): never => { throw new Error(m); };
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
// Amounts are rounded to cents before comparing them. A full cent must never be treated as rounding noise.
const near = 0.005;

export const ROOT = 'org';
export interface Level { id: string; code: string; name: string; parentId: string; leaf: boolean; depth: number; inactive?: boolean }
export interface Share { amount: number; reserve: number }
/** Budget of one project (or of an idea on its way) in one year. Amounts in the project's currency. */
export interface Alloc { nodeId: string; ideaId: string; projectId: string; name: string; currency: string; quarters: number[]; /** Assigned to project phases, in the project currency. Older allocations may be unclassified. */ phases?: Record<string, number>; /** Taken from next year (+) or given to this year (-). */ ahead: number; /** Brought in from the year before. */ carriedIn: number; /** Moved on to the next year, or given back, when the year closed. */ carriedOut: number; returned: number; refs: string[] }
/** Money kept for something approved that is not a project yet. Budget currency. */
export interface Hold { nodeId: string; ideaId: string; name: string; amount: number }
export interface Budget { fy: number; currency: string; startMonth: number; rates: Record<string, number>; nodes: Record<string, Share>; allocs: Record<string, Alloc>; holds: Record<string, Hold>; closed: boolean }

export type YearEnd = 'ordered' | 'all' | 'return';
export const YEAR_END: Record<YearEnd, [string, string]> = {
    ordered: ['Ordered money moves on, the rest is requested', 'Money on open orders goes to the next year. More moves only when it is asked for and approved.'],
    all: ['Everything moves on', 'All money not spent stays with the project.'],
    return: ['Everything returns', 'Money not spent goes back. The project asks again, open orders first.'],
};
export interface BudgetRules { startMonth: number; yearEnd: YearEnd; reservePct: number }
export const DEFAULT_BUDGET_RULES: BudgetRules = { startMonth: 1, yearEnd: 'ordered', reservePct: 5 };
export function readBudgetRules(raw: unknown): BudgetRules {
    const o = (raw ?? {}) as Obj, startMonth = Number(o.startMonth), reservePct = Number(o.reservePct), yearEnd = String(o.yearEnd) as YearEnd;
    if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) fail('Choose the first month of the budget year.');
    if (!(yearEnd in YEAR_END)) fail('Choose what happens at year end.');
    if (!Number.isFinite(reservePct) || reservePct < 0 || reservePct > 50) fail('Suggested reserve: 0 to 50%.');
    return { startMonth, yearEnd, reservePct: r2(reservePct) };
}

// ----- Time -----

/** The budget year of a date, named by the calendar year it starts in. */
export const yearOf = (date: string, startMonth: number) => (Number(date.slice(5, 7)) >= startMonth ? Number(date.slice(0, 4)) : Number(date.slice(0, 4)) - 1);
/** Quarter 1 to 4 of a date in its budget year. */
export const quarterOf = (date: string, startMonth: number) => Math.floor(((Number(date.slice(5, 7)) - startMonth + 12) % 12) / 3) + 1;
export const yearLabel = (fy: number, startMonth: number) => (startMonth === 1 ? String(fy) : `${fy}/${String(fy + 1).slice(-2)}`);
/** An amount spread evenly over the quarters a project runs through. */
export function spread(total: number, start: string, finish: string, startMonth: number, today: string): Array<{ fy: number; quarters: number[] }> {
    const from = start && start > today ? start : today, to = finish && finish > from ? finish : from, keys: Array<[number, number]> = [];
    let y = yearOf(from, startMonth), q = quarterOf(from, startMonth); const ey = yearOf(to, startMonth), eq = quarterOf(to, startMonth);
    while ((y < ey || (y === ey && q <= eq)) && keys.length < 80) { keys.push([y, q]); if (++q > 4) { q = 1; y++; } }
    const part = Math.floor((total / keys.length) * 100) / 100, out = new Map<number, number[]>();
    keys.forEach(([fy, k], i) => { const row = out.get(fy) ?? [0, 0, 0, 0]; row[k - 1] = i === keys.length - 1 ? r2(total - part * (keys.length - 1)) : part; out.set(fy, row); });
    return Array.from(out, ([fy, quarters]) => ({ fy, quarters }));
}

// ----- What is free -----

export const sum = (list: number[]) => r2(list.reduce((s, x) => s + x, 0));
export const planned = (a: Alloc) => sum(a.quarters);
/** What a project has in a year after everything that moved in or out. */
export const netOf = (a: Alloc) => r2(planned(a) + a.ahead + a.carriedIn - a.carriedOut - a.returned);
export const rateOf = (b: Budget, currency: string) => (currency === b.currency ? 1 : b.rates[currency] > 0 ? b.rates[currency] : fail(`The budget has no rate for ${currency}. Add it to the budget of the year first.`));
/** Project money in the budget currency. */
export const inBudget = (b: Budget, local: number, currency: string) => r2(local / rateOf(b, currency));
/** What an allocation takes from its level: brought-in money was paid for by the year before, and money taken ahead by the year after. */
const drawn = (b: Budget, a: Alloc) => inBudget(b, planned(a) - a.returned, a.currency);
export interface NodeView { amount: number; reserve: number; divided: number; projects: number; held: number; free: number }
export function nodeView(b: Budget, levels: Level[], id: string): NodeView {
    const s = b.nodes[id] ?? { amount: 0, reserve: 0 }, divided = sum(levels.filter((l) => l.parentId === id && l.id !== id).map((l) => b.nodes[l.id]?.amount ?? 0)), projects = sum(Object.values(b.allocs).filter((a) => a.nodeId === id).map((a) => drawn(b, a))), held = sum(Object.values(b.holds).filter((h) => h.nodeId === id).map((h) => h.amount));
    return { amount: s.amount, reserve: s.reserve, divided, projects, held, free: r2(s.amount - s.reserve - divided - projects - held) };
}
export const under = (levels: Level[], id: string): Set<string> => { const out = new Set([id]); let n = 0; while (n !== out.size) { n = out.size; for (const l of levels) if (out.has(l.parentId)) out.add(l.id); } return out; };
/** From a level up to the organization. */
export const upward = (levels: Level[], id: string): string[] => { const out: string[] = []; for (let c = levels.find((l) => l.id === id), i = 0; c && i < 20; i++) { out.push(c.id); if (c.id === ROOT) break; c = levels.find((l) => l.id === c!.parentId); } return out; };
/** Money a project may commit by a date: earlier years in full, this year up to its current quarter. */
export function releasedTo(budgets: Budget[], key: string, today: string): number {
    let out = 0;
    for (const b of budgets) { const a = b.allocs[key]; if (!a) continue; const now = yearOf(today, b.startMonth); if (b.fy < now) out += netOf(a); else if (b.fy === now) out += Math.max(0, sum(a.quarters.slice(0, quarterOf(today, b.startMonth))) + a.ahead + a.carriedIn - a.carriedOut - a.returned); }
    return r2(out);
}
export const allocatedTo = (budgets: Budget[], key: string) => sum(budgets.map((b) => (b.allocs[key] ? netOf(b.allocs[key]) : 0)));

// ----- Changes. Each returns a new budget, or says why it cannot be done -----

const copy = (b: Budget): Budget => JSON.parse(JSON.stringify(b)) as Budget;
const money = (v: unknown, what: string, min = 0) => { const n = Number(v); return v !== '' && v !== null && v !== undefined && Number.isFinite(n) && n >= min && n <= 1e14 ? r2(n) : fail(`${what}: enter an amount${min > 0 ? ' above 0' : ' of 0 or more'}.`); };
function check(b: Budget, levels: Level[]): Budget {
    const known = new Set(levels.map((l) => l.id));
    for (const [id, s] of Object.entries(b.nodes)) if (!known.has(id) && (s.amount > near || s.reserve > near)) fail(`Budget level ${id} is missing from the organization. Restore or reconcile it before changing this budget.`);
    for (const a of Object.values(b.allocs)) if (!known.has(a.nodeId) && planned(a) - a.returned > near) fail(`The budget level of ${a.name} is missing from the organization. Reconcile it before changing this budget.`);
    for (const h of Object.values(b.holds)) if (!known.has(h.nodeId) && h.amount > near) fail(`The budget level of ${h.name} is missing from the organization. Reconcile it before changing this budget.`);
    for (const l of levels) { const v = nodeView(b, levels, l.id); if (v.free < -near) fail(`${l.name} is short of ${b.currency} ${fmt(-v.free)}.`); if (v.reserve < -near || v.amount < -near) fail(`${l.name} cannot go below zero.`); }
    for (const a of Object.values(b.allocs)) if (a.quarters.some((q) => q < -near)) fail(`${a.name} cannot go below zero.`);
    return b;
}
export const emptyBudget = (fy: number, currency: string, startMonth: number): Budget => ({ fy, currency, startMonth, rates: {}, nodes: { [ROOT]: { amount: 0, reserve: 0 } }, allocs: {}, holds: {}, closed: false });

export interface TotalChange { amount: number; reserve: number; currency: string; rates: Record<string, number> }
export function setTotal(prior: Budget, levels: Level[], c: TotalChange): Budget {
    const b = copy(prior), used = nodeView(b, levels, ROOT), amount = money(c.amount, 'Budget', 0.01), reserve = money(c.reserve, 'Reserve');
    if (!/^[A-Z]{3}$/.test(c.currency)) fail('Choose the currency.');
    if (c.currency !== b.currency && (used.divided || used.projects || used.held)) fail('The currency stays once the budget is divided.');
    if (reserve > amount) fail('The reserve cannot be more than the budget.');
    const rates: Record<string, number> = {};
    for (const [k, v] of Object.entries(c.rates ?? {})) { if (k === c.currency) continue; if (!/^[A-Z]{3}$/.test(k) || !(Number(v) > 0)) fail(`Enter the rate of ${k}.`); rates[k] = Math.round(Number(v) * 1e6) / 1e6; }
    for (const a of Object.values(b.allocs)) if (a.currency !== c.currency && Math.abs((rates[a.currency] ?? 0) - (b.rates[a.currency] ?? 0)) > 1e-9) fail(`The rate of ${a.currency} stays, because projects were allocated at it.`);
    b.currency = c.currency; b.rates = rates; b.nodes[ROOT] = { amount, reserve };
    return check(b, levels);
}
export function divide(prior: Budget, levels: Level[], id: string, rows: Array<{ id: string; amount: number; reserve: number }>): Budget {
    const b = copy(prior), kids = levels.filter((l) => l.parentId === id && l.id !== id);
    if (!kids.length) fail('This is the lowest level. Its budget goes to projects.');
    for (const r of rows) { const k = kids.find((l) => l.id === r.id) ?? fail('Choose levels below this one.'); const amount = money(r.amount, k.name), reserve = money(r.reserve, `Reserve of ${k.name}`); if (reserve > amount) fail(`${k.name}: the reserve cannot be more than its budget.`); if (upward(levels, k.id).some((id) => levels.find((l) => l.id === id)?.inactive) && amount > (b.nodes[k.id]?.amount ?? 0) + near) fail(`${k.name} is in an inactive part of the organization.`); b.nodes[k.id] = { amount, reserve }; }
    return check(b, levels);
}
export interface ProjectRef { key: string; nodeId: string; ideaId: string; projectId: string; name: string; currency: string }
const allocOf = (b: Budget, p: ProjectRef): Alloc => (b.allocs[p.key] ??= { nodeId: p.nodeId, ideaId: p.ideaId, projectId: p.projectId, name: p.name, currency: p.currency, quarters: [0, 0, 0, 0], ahead: 0, carriedIn: 0, carriedOut: 0, returned: 0, refs: [] });
/** Budget for a project in this year. Money held for its idea is used first. */
export function allocate(prior: Budget, levels: Level[], p: ProjectRef, quarters: number[], ref: string, phases?: Record<string, number>, /** A first look: whether the money is there is decided by the approver. */ look = false): Budget {
    const b = copy(prior), level = levels.find((l) => l.id === p.nodeId) ?? fail('Choose a level of the organization.');
    if (upward(levels, p.nodeId).some((id) => levels.find((l) => l.id === id)?.inactive)) fail(`${level.name} is in an inactive part of the organization.`);
    if (quarters.length !== 4) fail('Enter the four quarters.');
    const add = quarters.map((q) => money(q, 'Quarter')), a = allocOf(b, p);
    if (!(sum(add) > 0)) fail('Enter an amount.');
    if (phases && Object.keys(phases).length) {
        const entries = Object.entries(phases).map(([id, value]) => { if (!/^F\d{1,3}$/.test(id)) fail('Choose a project phase.'); return [id, money(value, 'Phase')] as const; });
        if (Math.abs(sum(entries.map(([, v]) => v)) - sum(add)) > near) fail('The phases must add up to the amount for the year.');
        a.phases = { ...(a.phases ?? {}) };
        for (const [id, value] of entries) a.phases[id] = r2((a.phases[id] ?? 0) + value);
    }
    a.quarters = a.quarters.map((q, i) => r2(q + add[i])); a.refs = [...a.refs, ref];
    let need = inBudget(b, sum(add), p.currency);
    for (const [k, h] of Object.entries(b.holds)) if (p.ideaId && h.ideaId === p.ideaId && h.nodeId === p.nodeId && need > 0) { const use = Math.min(need, h.amount); need = r2(need - use); h.amount = r2(h.amount - use); if (h.amount <= near) delete b.holds[k]; }
    return look ? b : check(b, levels);
}
/** A given budget reviewed: the new amount of each phase in this year. Less comes from the latest quarters, more goes to the quarters from now on. */
export function revise(prior: Budget, levels: Level[], key: string, phases: Record<string, number>, quarter: number, ref: string): Budget {
    const b = copy(prior), a = b.allocs[key] ?? fail('This project has no budget in this year.'), clean = Object.fromEntries(Object.entries(phases).map(([id, v]) => { if (!/^F\d{1,3}$/.test(id)) fail('Choose a project phase.'); return [id, money(v, 'Phase')]; })), change = r2(sum(Object.values(clean)) - netOf(a));
    if (change < 0) take(a, -change);
    if (change > 0) { const from = Math.max(1, Math.min(4, quarter)), n = 5 - from, part = Math.floor((change * 100) / n) / 100; for (let i = from; i <= 4; i++) a.quarters[i - 1] = r2(a.quarters[i - 1] + (i === 4 ? r2(change - part * (n - 1)) : part)); }
    a.phases = clean; a.refs = [...a.refs, ref];
    return check(b, levels);
}
/** The number of a project replaces that of its idea once it opens. */
export function rename(prior: Budget, from: string, to: string): Budget { const b = copy(prior); if (b.allocs[from] && !b.allocs[to]) { b.allocs[to] = { ...b.allocs[from], projectId: to }; delete b.allocs[from]; } return b; }
/** Moves budget between two levels through every level in between. */
function carry(b: Budget, levels: Level[], from: string, to: string, amount: number): void {
    if (from === to) return;
    const up = upward(levels, from), down = upward(levels, to), top = up.find((x) => down.includes(x)) ?? fail('These levels are not connected.');
    const add = (id: string, x: number) => { const s = (b.nodes[id] ??= { amount: 0, reserve: 0 }); s.amount = r2(s.amount + x); };
    for (const id of up.slice(0, up.indexOf(top))) add(id, -amount);
    for (const id of down.slice(0, down.indexOf(top))) add(id, amount);
}
/** Takes money of a project, the latest quarter first. */
function take(a: Alloc, local: number): void {
    let left = local;
    for (let i = 3; i >= 0 && left > 0; i--) { const x = Math.min(a.quarters[i], left); a.quarters[i] = r2(a.quarters[i] - x); left = r2(left - x); }
    if (left > near) fail(`${a.name} has only ${a.currency} ${fmt(local - left)} to give in this year.`);
}
export type Side = { level: string } | { project: ProjectRef };
/** A shift from one level or project to another, in the budget currency. A project receives it in the quarter given. */
export function shift(prior: Budget, levels: Level[], from: Side, to: Side, amount: number, quarter: number, ref: string): Budget {
    const b = copy(prior), x = money(amount, 'Amount', 0.01), home = (s: Side) => ('level' in s ? s.level : s.project.nodeId);
    if (home(from) === home(to) && 'level' in from && 'level' in to) fail('Choose two different places.');
    if ('project' in from && 'project' in to && from.project.key === to.project.key) fail('Choose two different projects.');
    if ('project' in from) { const a = b.allocs[from.project.key] ?? fail('This project has no budget in this year.'); take(a, r2(x * rateOf(b, a.currency))); a.refs = [...a.refs, ref]; }
    carry(b, levels, home(from), home(to), x);
    if ('project' in to) { if (!levels.find((l) => l.id === to.project.nodeId)) fail('Choose a level of the organization.'); if (upward(levels, to.project.nodeId).some((id) => levels.find((l) => l.id === id)?.inactive)) fail('The receiving project is in an inactive part of the organization.'); const a = allocOf(b, to.project); a.quarters[quarter - 1] = r2(a.quarters[quarter - 1] + r2(x * rateOf(b, a.currency))); a.refs = [...a.refs, ref]; }
    return check(b, levels);
}
/** Money that was not in the budget: from the reserve of a level on the way up, or new money for the whole organization. */
export function addUnbudgeted(prior: Budget, levels: Level[], p: ProjectRef, local: number, quarter: number, source: string, ref: string, hold: boolean): Budget {
    const b = copy(prior), x = inBudget(b, money(local, 'Amount', 0.01), p.currency), line = upward(levels, p.nodeId);
    if (!line.length || line.some((id) => levels.find((l) => l.id === id)?.inactive)) fail('The project is in an inactive part of the organization.');
    if (source === 'extra') { const s = b.nodes[ROOT]; s.amount = r2(s.amount + x); carry(b, levels, ROOT, p.nodeId, x); }
    else { if (!line.includes(source)) fail('Choose a reserve on the way up from this project.'); const s = b.nodes[source] ?? { amount: 0, reserve: 0 }; if (s.reserve + near < x) fail(`The reserve of ${levels.find((l) => l.id === source)?.name} holds ${b.currency} ${fmt(s.reserve)}.`); s.reserve = r2(s.reserve - x); carry(b, levels, source, p.nodeId, x); }
    if (hold) b.holds[ref] = { nodeId: p.nodeId, ideaId: p.ideaId, name: p.name, amount: x };
    else { const a = allocOf(b, p); a.quarters[quarter - 1] = r2(a.quarters[quarter - 1] + r2(local)); a.refs = [...a.refs, ref]; }
    return check(b, levels);
}
/** The first reserve on the way up that covers the amount, or new money. */
export const bestSource = (b: Budget, levels: Level[], nodeId: string, amount: number) => upward(levels, nodeId).find((id) => (b.nodes[id]?.reserve ?? 0) + near >= amount) ?? 'extra';
export function hold(prior: Budget, levels: Level[], nodeId: string, ideaId: string, name: string, amount: number, ref: string): Budget {
    const b = copy(prior); if (!levels.find((l) => l.id === nodeId)) fail('Choose a level of the organization.'); if (upward(levels, nodeId).some((id) => levels.find((l) => l.id === id)?.inactive)) fail('The project is in an inactive part of the organization.');
    b.holds[ref] = { nodeId, ideaId, name, amount: money(amount, 'Amount', 0.01) };
    return check(b, levels);
}
/** Later quarters of this year become usable now. */
export function earlyQuarter(prior: Budget, levels: Level[], key: string, local: number, quarter: number, ref: string): Budget {
    const b = copy(prior), a = b.allocs[key] ?? fail('This project has no budget in this year.'), x = money(local, 'Amount', 0.01); let left = x;
    for (let i = quarter; i < 4 && left > 0; i++) { const y = Math.min(a.quarters[i], left); a.quarters[i] = r2(a.quarters[i] - y); left = r2(left - y); }
    if (left > near) fail(`Later quarters hold only ${a.currency} ${fmt(x - left)}.`);
    a.quarters[quarter - 1] = r2(a.quarters[quarter - 1] + x); a.refs = [...a.refs, ref];
    return check(b, levels);
}
/** Next year's money of a project becomes usable this year. */
export function earlyYear(now: Budget, next: Budget, levels: Level[], key: string, local: number, ref: string): [Budget, Budget] {
    const a = copy(now), b = copy(next), from = b.allocs[key] ?? fail('This project has no budget in the next year.'), x = money(local, 'Amount', 0.01);
    if (netOf(from) + near < x) fail(`Next year holds only ${from.currency} ${fmt(netOf(from))}.`);
    const to = allocOf(a, { key, nodeId: from.nodeId, ideaId: from.ideaId, projectId: from.projectId, name: from.name, currency: from.currency });
    from.ahead = r2(from.ahead - x); to.ahead = r2(to.ahead + x); from.refs = [...from.refs, ref]; to.refs = [...to.refs, ref];
    return [check(a, levels), check(b, levels)];
}

// ----- Year end -----

export interface CloseRow { key: string; name: string; currency: string; net: number; /** Spent, of the money of this year. */ spent: number; /** On orders, not spent yet. */ ordered: number; carry: number; back: number }
/** What moves on and what returns. `used` holds, over all years, what each project committed and spent. `extra` is asked for on top. */
export function closeRows(all: Budget[], fy: number, used: Record<string, { committed: number; spent: number }>, rule: YearEnd, extra: Record<string, number>): CloseRow[] {
    const b = all.find((x) => x.fy === fy) ?? fail('There is no budget for this year.'), before = all.filter((x) => x.fy < fy);
    return Object.entries(b.allocs).map(([key, a]) => {
        const net = netOf(a), early = allocatedTo(before, key), u = used[key] ?? { committed: 0, spent: 0 }, spent = r2(Math.min(net, Math.max(0, u.spent - early))), ordered = r2(Math.min(net - spent, Math.max(0, u.committed - u.spent))), rest = r2(net - spent);
        const ask = Math.max(0, Math.min(r2(rest - ordered), Number(extra[key]) || 0)), go = rule === 'all' ? rest : rule === 'ordered' ? r2(ordered + ask) : r2(ask);
        return { key, name: a.name, currency: a.currency, net, spent, ordered, carry: go, back: r2(rest - go) };
    }).filter((x) => x.net > 0);
}
export function closeYear(prior: Budget, following: Budget, levels: Level[], rows: CloseRow[], ref: string): [Budget, Budget] {
    const a = copy(prior), b = copy(following);
    if (a.closed) fail('This year is closed already.');
    for (const r of rows) {
        const x = a.allocs[r.key]; x.carriedOut = r2(x.carriedOut + r.carry); x.returned = r2(x.returned + r.back); x.refs = [...x.refs, ref];
        if (r.carry > 0) { const y = allocOf(b, { key: r.key, nodeId: x.nodeId, ideaId: x.ideaId, projectId: x.projectId, name: x.name, currency: x.currency }); y.carriedIn = r2(y.carriedIn + r.carry); y.refs = [...y.refs, ref]; }
    }
    a.closed = true;
    return [a, check(b, levels)];
}

// ----- Requests: each kind has its own number and its own path -----

export type Kind = 'total' | 'division' | 'allocation' | 'review' | 'shift' | 'early' | 'unbudgeted' | 'acquisition' | 'disposal' | 'close';
export type StepKey = 'budget' | 'giver' | 'need' | 'head' | 'assets' | 'finance' | 'level';
export const KINDS: Record<Kind, { label: string; prefix: string; steps: StepKey[]; hint: string }> = {
    total: { label: 'Yearly budget', prefix: 'BUD', steps: ['finance', 'level'], hint: 'Set or change the budget of a year' },
    division: { label: 'Division', prefix: 'DIV', steps: ['finance', 'level'], hint: 'Divide a budget over the levels below' },
    allocation: { label: 'Request project budget', prefix: 'ALC', steps: ['budget', 'level'], hint: 'The whole budget of an approved project, by phase' },
    review: { label: 'Budget review', prefix: 'RVB', steps: ['level'], hint: 'Change a budget that is given and not ordered yet' },
    shift: { label: 'Budget shift', prefix: 'SHF', steps: ['giver', 'finance', 'level'], hint: 'Move money between levels or projects' },
    early: { label: 'Early release', prefix: 'ERL', steps: ['finance', 'level'], hint: 'Use money before its quarter, year or project approval' },
    unbudgeted: { label: 'Not budgeted', prefix: 'NBR', steps: ['need', 'finance', 'level'], hint: 'Money that was not planned, such as an emergency' },
    acquisition: { label: 'Acquisition', prefix: 'ACR', steps: ['head', 'finance', 'level'], hint: 'Reserve budget for something to acquire' },
    disposal: { label: 'Disposal', prefix: 'DSR', steps: ['assets', 'finance', 'level'], hint: 'Sell, scrap or give away assets' },
    close: { label: 'Year close', prefix: 'YCL', steps: ['finance', 'level'], hint: 'Close a year and move what continues' },
};
export const STEP_LABEL: Record<StepKey, string> = { budget: 'Budget manager', giver: 'Owner of the money', need: 'Sponsor', head: 'Department head', assets: 'Asset team', finance: 'Finance', level: 'Approval' };
export const REF = /^(BUD|DIV|ALC|RVB|SHF|ERL|NBR|ACR|DSR|YCL)_\d{4}_\d{6}$/;
export const EARLY = { quarter: 'A later quarter of this year', year: 'Money of next year', work: 'Early work before the project is approved' } as const;
