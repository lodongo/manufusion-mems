import { entryOf, type Lists, type Stage } from './projectItems';
import { addDays, days, marksOf, rollUp, type Activity, type Plan, type PlanItem } from './projectPlan';
import { calendarOf, lay, linksOf, logicDates, stageOf, stageRank, tryWay, type Laid, type Span } from './planLogic';
import { adopt, readyList, sizeOf, stagePhases, withLogic, type Size } from './planReady';

// The time a project needs, estimated from its activities up, before anybody typed a date.
//
// The usual days of the lists are the start. Work on site grows with the quantity of the scope, shrinks with its crew, and learns
// from the real days of finished work. Office work, making, shipping and waiting keep their usual days. Days that a person typed
// are never touched. From there: activity, milestone, phase, project; and back from the end of each phase, the latest start.

export interface Rules { qty: boolean; crew: boolean; past: boolean }
export const RULES: Rules = { qty: true, crew: true, past: true };
/** Real days against planned days of finished work, by activity of the lists. */
export type Past = Record<string, { ratio: number; n: number }>;
export interface Guess { /** Usual days of the list. */ usual: number; qty: number; crew: number; past: number; /** Finished jobs it learned from. */ seen: number; days: number; /** Percent it overlaps the activity before it. 100: side by side. */ lap: number }
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n)), r2 = (n: number) => Math.round(n * 100) / 100;
/** Stages whose work depends on how much there is and how many do it. */
const FIELD = new Set<Stage | ''>(['build', 'install']);
/** What a usual job is, by unit: how much of it makes one, and how many of them the usual days cover. */
const USUAL: Array<{ is: RegExp; size: number; job: number }> = [
    { is: /^UOM-02-001$|^(m|metres?|meters?)$/i, size: 1, job: 100 }, { is: /^UOM-02-002$|^(km|kilometres?)$/i, size: 1000, job: 100 }, { is: /^UOM-02-009$|^(ft|foot|feet)$/i, size: 0.3048, job: 100 },
    { is: /^UOM-03-001$|^(m2|m²|square metres?)$/i, size: 1, job: 200 }, { is: /^UOM-03-008$|^(ft2|ft²|square (foot|feet))$/i, size: 0.0929, job: 200 }, { is: /^UOM-04-008$|^(m3|m³|cubic metres?)$/i, size: 1, job: 30 },
    { is: /^UOM-01-002$|^(kg|kilograms?)$/i, size: 1, job: 2000 }, { is: /^(t|tonnes?)$/i, size: 1000, job: 2000 }, { is: /^UOM-09-003$|^(kw|kilowatts?)$/i, size: 1, job: 50 },
];
/** The usual crew of a job on site. */
export const CREW = 4;
/** More of the same goes faster each time, so twice as much is less than twice as long. */
export function quantityFactor(i: PlanItem | undefined): number {
    const l = (i?.scope?.lines ?? []).filter((x) => x.kind !== 'labor' && x.quantity > 0), whole = l.reduce((s, x) => s + x.quantity * x.unitPrice, 0); let out = 0;
    for (const x of l) {
        if (whole > 0 && x.quantity * x.unitPrice < whole * 0.1) continue; const u = USUAL.find((y) => y.is.test(x.unit) || y.is.test(x.unitName ?? ''));
        const f = u ? clamp(((x.quantity * u.size) / u.job) ** 0.6, 0.5, 5) : /^UOM-20|^(ea|each|pcs?|pieces?|units?|sets?)$/i.test(x.unit || 'each') ? clamp(x.quantity ** 0.25, 1, 3) : 0; out = Math.max(out, f);
    }
    return out ? r2(out) : 1;
}
/** People of the labor plans of the scope. 0: not planned yet. */
export function crewOf(p: Pick<Plan, 'items'>, i: PlanItem | undefined): number { if (!i) return 0; let n = 0; for (const x of p.items) if (!x.off) for (const l of x.scope?.lines ?? []) { if (l.labor) n += l.labor.crews.filter((c) => (c.scope || x.id) === i.id).reduce((s, c) => s + (c.people || 0), 0); else if (l.kind === 'labor' && x.id === i.id) n += l.parts?.length ? l.parts.reduce((s, q) => s + (q.people || 1), 0) : l.people || 1; } return n; }
export const crewFactor = (people: number) => (people > 0 ? r2(clamp((CREW / people) ** 0.7, 0.4, 2)) : 1);
/** A few finished jobs count a little, many count more. */
const pastFactor = (x: { ratio: number; n: number } | undefined) => (x && x.n > 0 ? r2(1 + (clamp(x.ratio, 0.25, 4) - 1) * (x.n / (x.n + 2))) : 1);

type PickLists = Pick<Lists, 'controls' | 'activities'>;
/** The estimate of every activity that comes from the lists. */
export function guesses(p: Plan, lists: PickLists, past: Past, rules: Rules = RULES): Record<string, Guess> {
    const out: Record<string, Guess> = {}, marks = new Map(p.controls.map((k) => [k.id, k])), of = new Map<string, { qty: number; crew: number }>(), last = new Map<string, Activity>(), stage = linksOf(p).stage;
    for (const i of p.items) of.set(i.id, { qty: quantityFactor(i), crew: crewFactor(crewOf(p, i)) });
    for (const a of p.activities) {
        const k = marks.get(a.milestone), e = entryOf(lists.activities, a.code), usual = Number(e?.attrs.days) || 0, before = last.get(a.milestone); last.set(a.milestone, a); if (!k?.scope || !e || !usual) continue;
        const field = FIELD.has(stage.get(k.id) ?? stageOf(k)) && !a.fixed && !a.every && !a.overlap, x = of.get(k.scope) ?? { qty: 1, crew: 1 }, g = { usual, qty: field && rules.qty ? x.qty : 1, crew: field && rules.crew ? x.crew : 1, past: rules.past ? pastFactor(past[a.code]) : 1, seen: rules.past ? past[a.code]?.n ?? 0 : 0 }, n = Math.max(1, Math.round(usual * g.qty * g.crew * g.past));
        // The next crew starts when half of the work before it is done, where both are long enough for that.
        const long = !!before && field && n >= 3 && (out[before.id]?.days ?? 0) >= 3 && !before.fixed && !before.every && !before.overlap;
        out[a.id] = { ...g, days: n, lap: a.overlap ? 100 : a.own ? a.lap ?? 0 : long ? 50 : 0 };
    }
    return out;
}
/** Puts the estimate in the plan. Work that has started, that is done, or whose days a person typed keeps its days. */
export function withGuess(p: Plan, lists: PickLists, past: Past, rules: Rules = RULES, /** Only these. */ only?: (a: Activity) => boolean): Plan {
    const g = guesses(p, lists, past, rules), shut = new Set(p.controls.filter((k) => k.done || k.sent || k.firm).map((k) => k.id)), closed = new Set(p.phases.filter((f) => f.status === 'closed').map((f) => f.id));
    return { ...p, activities: p.activities.map((a) => { const x = g[a.id]; if (!x || a.own || shut.has(a.milestone) || closed.has(a.parts[0]?.phase ?? '') || a.parts.some((q) => q.progress > 0) || (only && !only(a))) return a; const { lap: _l, ...rest } = a; void _l; return { ...rest, days: x.days, ...(x.lap > 0 && x.lap < 100 ? { lap: x.lap } : {}) }; }) };
}

/** Fresh work of a list that was just taken gets its estimate; what was in the plan keeps its days. */
export function estimated(was: Plan, now: Plan, lists: PickLists, past: Past): Plan { const had = new Set(was.activities.filter((a) => a.code).map((a) => a.id)); return rollUp(logicDates(withGuess(now, lists, past, RULES, (a) => !had.has(a.id)))); }
/** The estimate of all work that is still open, laid side by side where that is needed to fit. */
export function estimateAll(p: Plan, lists: PickLists, past: Past): Plan { const q = withGuess(withLogic(p, lists), lists, past); return rollUp(lay(q).phases.some((f) => f.over > 0) ? tryWay(q, 'overlap').plan : logicDates(q)); }
/** What a person changed stays when the days are estimated again. */
export const owned = (was: Plan, now: Plan): Plan => { const old = new Map(was.activities.map((a) => [a.id, a])); return { ...now, activities: now.activities.map((a) => { const b = old.get(a.id); return b && (b.days !== a.days || (b.lap ?? 0) !== (a.lap ?? 0) || !!b.overlap !== !!a.overlap) ? { ...a, own: true as const } : a; }) }; };

export interface Need { id: string; name: string; /** Calendar days its work takes. */ days: number; /** Working through it one after the other. */ row: number; /** Percent of that saved by overlaps. */ lap: number; /** Days it was given, without its reserve. 0: no dates yet. */ given: number; reserve: number; /** More than given: days missing. Below 0: days left. */ gap: number }
export interface Draft { plan: Plan; laid: Laid; /** Before milestones were laid side by side to fit. */ before: Need[]; phases: Need[]; project: Need; marks: Record<string, Need>; /** From the end back: the last days each one can take. */ late: { work: Map<string, Span>; marks: Map<string, Span> }; /** Days each milestone can move. Below 0: it should have started earlier. */ slack: Record<string, number>; guess: Record<string, Guess>; /** Scopes whose list is only estimated. */ open: string[] }
const row = (l: Activity[]) => l.reduce((s, a) => s + (a.days || 1), 0);

/** The time every phase needs, each on its own, so that a late one does not lengthen the next. */
function needsOf(p: Plan, fit: Laid): Need[] {
    const order = [...p.phases].sort((a, b) => a.start.localeCompare(b.start)), first = order[0]?.start; if (!first) return [];
    const roomy = lay({ ...p, phases: p.phases.map((f) => { const n = order.indexOf(f), at = addDays(first, n * 3000); return { ...f, status: 'open', start: at, end: addDays(at, 2999) }; }), activities: p.activities.map((a) => ({ ...a, parts: a.parts.map((q) => ({ ...q, start: '', end: '', progress: 0 })) })), controls: p.controls.map((k) => ({ ...k, done: null, sent: null })) }, {}), home = new Map(p.controls.map((k) => [k.id, k.phase]));
    return p.phases.map((f): Need => {
        const r = roomy.phases.find((x) => x.id === f.id), x = fit.phases.find((y) => y.id === f.id), l = p.activities.filter((a) => home.get(a.milestone) === f.id), some = l.length > 0 || p.controls.some((k) => k.phase === f.id && k.days), n = r && some ? days(r.start, r.last) : 0, given = f.start && f.end && x ? days(x.start, x.limit) : 0, all = row(l);
        return { id: f.id, name: f.name, days: n, row: all, lap: all > 0 ? clamp(Math.round((1 - workdays(p, r?.start ?? '', r?.last ?? '') / all) * 100), 0, 99) : 0, given, reserve: x?.reserve ?? 0, gap: given ? n - given : 0 };
    });
}
const workdays = (p: Plan, a: string, b: string) => { if (!a || !b) return 0; const c = calendarOf(p), n = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000); return c.count(n(a), n(b)); };
/** Phases follow each other as far apart as their dates say, but each with the time it needs. */
function projectNeed(p: Plan, l: Need[]): Need {
    const order = p.phases.filter((f) => f.start).sort((a, b) => a.start.localeCompare(b.start)), need = new Map(l.map((x) => [x.id, x])); let at = 0, end = 0;
    order.forEach((f, n) => { const b = order[n - 1]; if (b) { const len = b.end ? days(b.start, b.end) : 1, step = Math.min(1, b.end ? (days(b.start, f.start) - 1) / len : 1); at += Math.round((need.get(b.id)?.days ?? 0) * step); } end = Math.max(end, at + (need.get(f.id)?.days ?? 0)); });
    const start = p.workSetup?.start || order[0]?.start || '', stop = p.workSetup?.end || order.map((f) => f.end).sort().pop() || '', whole = start && stop ? days(start, stop) : 0, keep = Math.floor((whole * (p.smart?.end ?? 5)) / 100), all = l.reduce((s, x) => s + x.row, 0), given = Math.max(0, whole - keep);
    return { id: '', name: 'Project', days: end, row: all, lap: all > 0 ? clamp(Math.round((1 - (end * 5) / 7 / all) * 100), 0, 99) : 0, given, reserve: keep, gap: given ? end - given : 0 };
}
/** From the end of the phases back: how far every milestone can move, and the last days it can take. */
export function backwards(p: Plan, x: Laid): Pick<Draft, 'late' | 'slack'> {
    const slack: Record<string, number> = {}, next = new Map<string, Array<{ to: string; wait: number }>>(), limit = new Map(x.phases.map((f) => [f.id, f.limit])), order = linksOf(p).order, gap = (a: string, b: string) => (b >= a ? days(a, b) - 1 : 1 - days(b, a)), cal = calendarOf(p), n = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);
    // Rest days between two milestones are not free time.
    for (const t of x.ties) { const s = x.marks.get(t.to), first = n(t.at), open = addDays(t.at, cal.from(first) - first); if (s) next.set(t.from, [...(next.get(t.from) ?? []), { to: t.to, wait: Math.max(0, gap(open, s.start)) }]); }
    const at = new Map(p.controls.map((k) => [k.id, k]));
    for (const id of [...order].reverse()) { const k = at.get(id)!, s = x.marks.get(id), end = limit.get(k.phase); if (!s || !end) continue; slack[id] = Math.min(gap(s.end, end), ...(next.get(id) ?? []).map((n) => (slack[n.to] ?? 0) + n.wait)); }
    const work = (d: string, every: boolean) => { let v = n(d); if (!every) for (let i = 0; i < 30 && !cal.on(v); i++) v--; return addDays(d, v - n(d)); }, move = (s: Span, by: number, every: boolean): Span => ({ start: work(addDays(s.start, by), every), end: work(addDays(s.end, by), every), hold: addDays(s.hold, by) });
    const marks = new Map<string, Span>(), acts = new Map<string, Span>(); for (const [id, by] of Object.entries(slack)) if (!at.get(id)?.done) marks.set(id, move(x.marks.get(id)!, by, true));
    for (const a of p.activities) { const s = x.work.get(a.id), by = slack[a.milestone]; if (s && by !== undefined && !at.get(a.milestone)?.done && (a.parts[0]?.progress ?? 0) < 100) acts.set(a.id, move(s, by, !!a.every)); }
    return { slack, late: { work: acts, marks } };
}
/** The phase of each stage. A new scope in several phases does not say it yet, so its stages are shared over them by the time they need. */
export function phasesFor(p: Plan, i: PlanItem, lists: PickLists, size: Size, codes: string[], today: string): Partial<Record<Stage, string>> {
    const open = p.phases.filter((f) => i.phases?.includes(f.id) && f.status !== 'closed').sort((a, b) => (a.start || '9').localeCompare(b.start || '9')), said = new Set(marksOf(p, i.id).filter((k) => stageOf(k)).map((k) => k.phase)), usual = stagePhases(p, i); if (open.length < 2 || said.size > 1) return usual;
    const one = open[0].id, all = Object.fromEntries(Object.keys(usual).map((s) => [s, one])), alone: Plan = { ...p, items: [{ ...i, phases: [one] }], controls: [], activities: [], phases: [{ ...open[0], start: today, end: addDays(today, 3650) }] }, x = adopt(alone, i.id, lists, { marks: codes, without: [], phases: all, size, draft: true }, today), fit = lay(x), ends = new Map<Stage, string>(); if (!fit.finish) return usual;
    for (const k of x.controls) { const s = stageOf(k), e = fit.marks.get(k.id)?.end; if (s && e && e > (ends.get(s) ?? '')) ends.set(s, e); }
    const long = open.map((f) => (f.start && f.end ? days(f.start, f.end) : 0)), some = long.every((n) => n > 0), whole = some ? long.reduce((a, b) => a + b, 0) : open.length, total = days(today, fit.finish), out = { ...usual }; let at = 0;
    for (const s of (Object.keys(usual) as Stage[]).sort((a, b) => stageRank(a) - stageRank(b))) { const e = ends.get(s); if (e) { const part = days(today, e) / total; let sum = 0, n = 0; for (; n < open.length - 1; n++) { sum += (some ? long[n] : 1) / whole; if (part <= sum + 0.05) break; } at = Math.max(at, n); } out[s] = open[at].id; }
    return out;
}
/** The first chart of a project: every scope with the list that belongs to it, the days worked out, laid side by side where that is needed to fit. Nothing is saved. */
export function draftOf(p: Plan, lists: PickLists, past: Past, about: { name: string; size: string; today: string }, rules: Rules = RULES): Draft {
    const size: Size = p.smart?.size ?? sizeOf(about.size), known = new Set(p.activities.filter((a) => a.code || !p.smart).map((a) => a.id)), open: string[] = []; let q = withLogic(p, lists);
    // Phases without dates follow each other, each as long as its work needs.
    const start = p.workSetup?.start || p.phases.map((f) => f.start).filter(Boolean).sort()[0] || about.today; { let at = start; q = { ...q, phases: q.phases.map((f) => { if (f.start) { at = addDays(f.end || f.start, 1); return f; } const s = at; at = addDays(at, 1); return { ...f, start: s, end: '' }; }) }; }
    for (const i of p.items) { if (i.off || i.adopted || !i.phases?.length) continue; const marks = readyList(q, i, lists, size, about.name).flatMap((g) => g.marks).filter((m) => m.on).map((m) => m.code); if (!marks.length) continue; q = adopt(q, i.id, lists, { marks, without: [], phases: phasesFor(q, i, lists, size, marks, about.today), size, draft: true }, about.today); open.push(i.id); }
    q = withGuess(q, lists, past, rules, p.smart ? (a) => !known.has(a.id) : undefined); q = { ...q, activities: q.activities.map((a) => (known.has(a.id) && p.smart ? a : { ...a, parts: a.parts.map((y) => (y.progress > 0 ? y : { ...y, start: '', end: '' })) })) };
    const loose = p.phases.filter((f) => !f.start || !f.end).map((f) => f.id); if (loose.length) { const need = needsOf(q, lay(q)); let at = ''; q = { ...q, phases: q.phases.map((f) => { if (!loose.includes(f.id)) { at = f.end || f.start; return f; } const s = p.phases.find((x) => x.id === f.id)?.start || (at ? addDays(at, 1) : start), e = addDays(s, Math.max(1, need.find((x) => x.id === f.id)?.days ?? 1) - 1); at = e; return { ...f, start: s, end: e }; }) }; }
    const base = lay(q), before = needsOf(q, base), plan = base.phases.some((f) => f.over > 0 && q.phases.find((y) => y.id === f.id)?.status !== 'closed' && !loose.includes(f.id)) ? tryWay(q, 'overlap').plan : q, laid = plan === q ? base : lay(plan), strip = (l: Need[]) => l.map((x) => (loose.includes(x.id) ? { ...x, given: 0, reserve: 0, gap: 0 } : x)), phases = strip(needsOf(plan, laid)), project = projectNeed(plan, phases);
    const by = new Map<string, Activity[]>(); for (const a of plan.activities) by.set(a.milestone, [...(by.get(a.milestone) ?? []), a]); const marks: Record<string, Need> = {};
    for (const k of plan.controls) { const s = laid.marks.get(k.id), l = by.get(k.id) ?? []; if (!s) continue; const n = l.length || k.days ? days(s.start, s.end) : 0, all = row(l); marks[k.id] = { id: k.id, name: k.name, days: n, row: all, lap: all > 0 ? clamp(Math.round((1 - (l.some((a) => a.every) ? n : workdays(plan, s.start, s.end)) / all) * 100), 0, 99) : 0, given: 0, reserve: 0, gap: 0 }; }
    return { plan, laid, before: strip(before), phases, project: loose.length && !p.workSetup?.end ? { ...project, given: 0, reserve: 0, gap: 0 } : project, marks, ...backwards(plan, laid), guess: guesses(plan, lists, past, rules), open };
}
