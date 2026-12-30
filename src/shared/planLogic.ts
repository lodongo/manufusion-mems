import type { Activity, Control, Phase, Plan } from './projectPlan';
import type { Stage } from './projectItems';

// The dates of a plan from the logic of the work. No list and no database is needed here.
//
// Every milestone of a scope stands in a stage. A stage waits for the stages it needs: nothing is received before it is ordered,
// and nothing is tested before it is installed. Trades of one stage work side by side. Office and site work count working days;
// making, shipping and waiting for others count every day and are never made shorter. Reserve time follows risky activities,
// and is kept free at the end of each phase and of the project.

export interface Smart { /** Percent of a phase kept free at its end. */ phase: number; /** Percent of the project kept free at its end. */ end: number; /** Risky activities keep their own reserve. */ risk: boolean; /** 1 short, 2 usual, 3 full. */ size: 1 | 2 | 3 }
export const SMART: Smart = { phase: 5, end: 5, risk: true, size: 2 };

const DAY = 86_400_000, num = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY), iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
const RANK: Stage[] = ['decide', 'design', 'source', 'order', 'make', 'ship', 'site', 'build', 'install', 'test', 'handover', 'pay', 'close'];
export const stageRank = (s: Stage) => RANK.indexOf(s);
/** What must be over first. A stage that a scope does not have hands on what it waits for itself. */
const NEEDS: Record<Stage, Stage[]> = { decide: [], design: ['decide'], source: ['design'], order: ['source'], make: ['order'], ship: ['make'], site: ['order'], build: ['site', 'design'], install: ['ship', 'build', 'site'], test: ['install'], handover: ['test'], pay: ['ship', 'install'], close: ['handover', 'pay'] };
/** Between these an overlap would break the logic, such as receiving before buying. */
const HARD = new Set(['source>order', 'order>make', 'make>ship', 'ship>install', 'order>site', 'order>ship', 'order>install', 'source>make', 'source>ship', 'source>site', 'install>test', 'ship>test', 'ship>pay', 'order>pay']);
/** One step after the other. In every other stage each category is a trade of its own, and trades work side by side. */
const SERIAL = new Set<Stage>(['decide', 'source', 'order', 'make', 'ship', 'test', 'pay']);
const AT: Record<string, Stage> = { need: 'source', need_ok: 'source', rfp: 'source', offers: 'source', award: 'source', po: 'order', po_ok: 'order', sent: 'order', accepted: 'order', delivered: 'ship', invoiced: 'pay', invoice_ok: 'pay', paid: 'pay', initiation: 'decide', sourcing: 'source', mobilisation: 'site', execution: 'install', commissioning: 'test', handover: 'handover', closeout: 'close' };
const CAT: Record<string, Stage> = { K02: 'design', K03: 'source', K04: 'order', K05: 'ship', K06: 'pay', K07: 'install', K08: 'test', K09: 'site', K10: 'handover', K11: 'install', K12: 'close' };
export const stageOf = (k: Pick<Control, 'stage' | 'at' | 'step' | 'check' | 'category'>): Stage | '' => k.stage || AT[k.at || k.step || k.check || ''] || CAT[k.category] || '';

// ----- The calendar: the working week of the project, and the days off that its labor plans know -----

export interface Calendar { on: (n: number) => boolean; /** First working day from here on. */ from: (n: number) => number; /** Last day of so many working days from here. */ add: (n: number, days: number) => number; count: (a: number, b: number) => number }
export function calendarOf(p: Pick<Plan, 'workSetup' | 'items'>): Calendar {
    const models = p.items.flatMap((i) => (i.off ? [] : i.scope?.lines ?? [])).flatMap((l) => (l.labor ? [l.labor] : [])), set = p.workSetup?.workingDays ?? [], own = models[0]?.week.flatMap((d, n) => (d.kind === 'off' ? [] : [n])) ?? [], week = new Set(set.length ? set : own.length ? own : [1, 2, 3, 4, 5]);
    const off = new Set<string>(), yearly = new Set<string>(), extra = new Set<string>();
    for (const m of models) for (const x of m.special) { if (x.kind === 'holiday' || x.kind === 'closed') (x.yearly ? yearly.add(x.date.slice(5)) : off.add(x.date)); else if (x.kind === 'work') extra.add(x.date); }
    const seen = new Map<number, boolean>(), on = (n: number) => { let y = seen.get(n); if (y === undefined) { const d = iso(n); y = extra.has(d) || (week.has(((n + 4) % 7 + 7) % 7) && !off.has(d) && !yearly.has(d.slice(5))); seen.set(n, y); } return y; };
    const from = (n: number) => { for (let k = 0; k < 400; k++) if (on(n + k)) return n + k; return n; };
    return { on, from, add: (n, days) => { let at = from(n); for (let left = Math.max(1, days) - 1, guard = 0; left > 0 && guard < 20_000; guard++) { at++; if (on(at)) left--; } return at; }, count: (a, b) => { let c = 0; for (let n = a; n <= b; n++) if (on(n)) c++; return c; } };
}

// ----- What comes before what -----

interface Before { id: string; hard: boolean; chain: boolean }
/** The phases in the order of their dates. */
const orderOf = (p: Plan) => new Map([...p.phases].map((f, n) => ({ f, n })).sort((a, b) => (a.f.start || '9').localeCompare(b.f.start || '9') || a.n - b.n).map((x, n) => [x.f.id, n]));
export interface Links { stage: Map<string, Stage>; before: Map<string, Before[]>; order: string[] }
/** For every milestone of a scope, those that must be over before it starts. */
export function linksOf(p: Plan): Links {
    const at = orderOf(p), stage = new Map<string, Stage>(), before = new Map<string, Before[]>(), order: string[] = [], by = new Map<string, Control[]>();
    for (const k of p.controls) if (k.scope) by.set(k.scope, [...(by.get(k.scope) ?? []), k]);
    for (const own of by.values()) {
        const l = own.map((k, n) => ({ k, n })).sort((a, b) => (at.get(a.k.phase) ?? 0) - (at.get(b.k.phase) ?? 0) || a.n - b.n).map((x) => x.k); let last: Stage = 'install';
        for (const k of l) { last = stageOf(k) || last; stage.set(k.id, last); }
        const groups = new Map<Stage, Control[]>(); for (const k of l) groups.set(stage.get(k.id)!, [...(groups.get(stage.get(k.id)!) ?? []), k]);
        const reach = (s: Stage, phase: number, out = new Map<string, { k: Control; from: Stage }>()): Map<string, { k: Control; from: Stage }> => { for (const b of NEEDS[s]) { const g = (groups.get(b) ?? []).filter((x) => (at.get(x.phase) ?? 0) <= phase); if (g.length) for (const x of g) out.set(x.id, { k: x, from: b }); else reach(b, phase, out); } return out; };
        for (const s of RANK) for (const k of groups.get(s) ?? []) {
            const mine = at.get(k.phase) ?? 0, prior = (groups.get(s) ?? []).slice(0, groups.get(s)!.indexOf(k)).filter((x) => SERIAL.has(s) || x.category === k.category);
            before.set(k.id, [...prior.map((x, n) => ({ id: x.id, hard: false, chain: n === prior.length - 1 })), ...[...reach(s, mine).values()].map((x) => ({ id: x.k.id, hard: HARD.has(`${x.from}>${s}`), chain: false }))]); order.push(k.id);
        }
    }
    return { stage, before, order };
}

// ----- The dates -----

export interface Span { start: string; end: string; /** The last day with its reserve: what follows starts after it. */ hold: string }
export interface PhaseFit { id: string; name: string; start: string; end: string; /** The last day of its work. */ last: string; /** The last day work may use, so that the reserve stays free. */ limit: string; /** Days the work ends after that day. */ over: number; /** Days the work ends after the phase itself. */ late: number; /** Percent of the days up to the limit that the work takes. */ used: number; /** Days kept free at its end. */ reserve: number; free: number }
export interface Laid { work: Map<string, Span>; marks: Map<string, Span>; phases: PhaseFit[]; finish: string; /** The first day one milestone leaves free for another that waits for it. */ ties: Array<{ from: string; to: string; at: string }> }
export interface How { /** Only the work of this phase moves. */ only?: string; /** Says where things really stand on this day, against the plan. */ today?: string; /** Without the reserve of risky activities. */ bare?: boolean }

const full = (a: Activity) => a.parts.length > 0 && a.parts.every((q) => q.progress >= 100), begun = (a: Activity) => a.parts.some((q) => q.progress > 0);
export const doneMark = (k: Control) => !!k.done;
const finishOf = (p: Plan) => p.workSetup?.end || p.phases.map((f) => f.end).filter(Boolean).sort().pop() || '';
/** Places every activity and milestone as early as the logic allows. */
export function lay(p: Plan, how: How = {}): Laid {
    const cal = calendarOf(p), rule = p.smart ?? SMART, links = linksOf(p), at = orderOf(p), phase = new Map(p.phases.map((f) => [f.id, f])), today = how.today ? num(how.today) : 0;
    const work = new Map<string, Span>(), marks = new Map<string, Span>(), early = new Set<string>(), ends = new Map<string, { s: number; e: number; h: number }>(), aEnd = new Map<string, { s: number; e: number; h: number }>(), by = new Map<string, Activity[]>(), last = new Map<string, number>();
    for (const a of p.activities) by.set(a.milestone, [...(by.get(a.milestone) ?? []), a]);
    const still = (f: Phase | undefined) => !f?.start || f.status === 'closed' || (!!how.only && how.only !== f.id);
    const put = (a: Activity, from: number, keep: boolean) => {
        const q = a.parts[0], known = !!(q?.start && q.end), planned = known ? { s: num(q.start), e: num(q.end) } : null, len = Math.max(1, a.days || (planned ? planned.e - planned.s + 1 : 1)), end = (s: number, n: number) => (a.every ? s + Math.max(1, n) - 1 : cal.add(s, n));
        let s = a.every ? from : cal.from(from), e = end(s, len);
        if (planned && (keep || full(a))) { s = planned.s; e = today && full(a) ? Math.min(planned.e, Math.max(planned.s, today)) : planned.e; }
        else if (today) { const pr = q?.progress ?? 0; if (pr > 0 && planned) { s = Math.min(planned.s, today); e = Math.max(end(today, Math.ceil((len * (100 - pr)) / 100)), Math.min(planned.e, today)); } else { const first = Math.max(from, today); s = planned && first <= planned.s && !early.has(a.milestone) ? planned.s : first; if (!a.every) s = cal.from(s); e = end(s, len); } }
        else if (planned && begun(a)) { s = planned.s; e = end(s, len); }
        const spare = !rule.risk || how.bare || today || full(a) || !a.risk ? 0 : Math.ceil((len * a.risk) / 100), h = spare ? (a.every ? e + spare : cal.add(e + 1, spare)) : e, x = { s, e, h };
        aEnd.set(a.id, x); work.set(a.id, { start: iso(s), end: iso(e), hold: iso(h) }); return x;
    };
    /** Starts while part of the work before it is still open, and never ends before that work does. */
    const partly = (b: { s: number; e: number; h: number }, a: Activity, floor: number) => { const len = Math.max(1, a.days || 1), waits = Math.max(0, ...a.after.filter((x) => aEnd.get(x) !== b).map((x) => (aEnd.get(x)?.h ?? -1) + 1)); let s = Math.max(b.s + Math.ceil(((b.e - b.s + 1) * (100 - (a.lap ?? 0))) / 100), floor + 1 > b.s ? Math.min(floor + 1, b.h + 1) : 0, waits, 1); for (let n = 0; n < 400 && s <= b.h && (a.every ? s + len - 1 : cal.add(s, len)) < b.e; n++) s++; return s; };
    /** The activities of one milestone, first to last. */
    const chain = (l: Activity[], from: number, keep: boolean): { s: number; e: number; h: number } | null => {
        let prev: { s: number; e: number; h: number } | null = null, high = from - 1, floor = from - 1, out: { s: number; e: number; h: number } | null = null;
        for (const a of l) { const waits = a.overlap ? 0 : Math.max(0, ...a.after.map((x) => (aEnd.get(x)?.h ?? -1) + 1)), part = !a.overlap && prev && a.lap ? partly(prev as { s: number; e: number; h: number }, a, floor) : 0, x: { s: number; e: number; h: number } = put(a, a.overlap && prev ? (prev as { s: number }).s : part || Math.max(high + 1, waits), keep); floor = a.overlap ? floor : high; prev = x; high = Math.max(high, x.h); out = out ? { s: Math.min(out.s, x.s), e: Math.max(out.e, x.e), h: Math.max(out.h, x.h) } : x; }
        return out;
    };
    const byId = new Map(p.controls.map((k) => [k.id, k])), ties: Laid['ties'] = [];
    const mark = (k: Control, x: { s: number; e: number; h: number }, counts: boolean) => { ends.set(k.id, x); marks.set(k.id, { start: iso(x.s), end: iso(x.e), hold: iso(x.h) }); if (counts) last.set(k.phase, Math.max(last.get(k.phase) ?? 0, x.e)); };
    for (const id of links.order) {
        const k = byId.get(id)!, f = phase.get(k.phase); if (!f?.start) continue; const keep = still(f), l = by.get(id) ?? [], lap = Math.max(0, Math.min(100, k.lap ?? 0)); let from = num(f.start), after = false;
        for (const b of links.before.get(id) ?? []) { const x = ends.get(b.id); if (!x) continue; const free = lap > 0 && !b.hard, to = free ? (b.chain || !links.before.get(id)!.some((y) => y.chain) ? x.s + Math.ceil(((x.e - x.s + 1) * (100 - lap)) / 100) : lap >= 100 && links.stage.get(b.id) === links.stage.get(id) ? 0 : x.h + 1) : x.h + 1; if (to > 0) ties.push({ from: b.id, to: id, at: iso(to) }); if (to > from) from = to; if (doneMark(byId.get(b.id)!)) after = true; }
        if (today && after && (links.before.get(id) ?? []).every((b) => doneMark(byId.get(b.id)!))) early.add(id);
        if (k.done && k.date) { const e = today ? num(k.done.at.slice(0, 10)) : num(k.date), x = chain(l, from, true); mark(k, { s: Math.min(x?.s ?? e, e), e, h: e }, true); continue; }
        const x = chain(l, from, keep), len = k.days ?? 0;
        if (keep && !x && k.date) { const e = num(k.date); mark(k, { s: e, e, h: e }, !!k.days); continue; }
        if (x || len) { const e = len ? cal.add(from, len) : 0; mark(k, x ? { s: x.s, e: Math.max(x.e, e), h: Math.max(x.h, e) } : { s: cal.from(from), e, h: e }, true); } else { const e = Math.max(num(f.start), from - 1); mark(k, { s: e, e, h: e }, false); }
    }
    // The checks of a phase: reached when the work up to their stage is.
    for (const f of p.phases) {
        if (!f.start) continue; const keep = still(f); let from = num(f.start), high = from;
        for (const k of p.controls.filter((y) => !y.scope && y.phase === f.id)) {
            const s = stageOf(k), l = by.get(k.id) ?? [], own = p.controls.filter((y) => y.scope && y.phase === f.id && (!s || s === 'close' || stageRank(links.stage.get(y.id) ?? 'install') <= stageRank(s))).map((y) => ends.get(y.id)?.e ?? 0);
            if (keep && k.date) { const e = num(k.date); chain(l, from, true); mark(k, { s: e, e, h: e }, false); continue; }
            const x = chain(l, from, keep), e = Math.max(high, x?.e ?? 0, ...own, k.days ? cal.add(from, k.days) : 0); mark(k, { s: x?.s ?? e, e, h: x?.h ?? e }, !!x || !!k.days); high = e; if (x) from = x.h + 1;
        }
        const loose = p.activities.filter((a) => !byId.has(a.milestone) && a.parts[0]?.phase === f.id); if (loose.length) { const x = chain(loose, from, keep); if (x) last.set(f.id, Math.max(last.get(f.id) ?? 0, x.e)); }
    }
    const stop = finishOf(p), whole = p.phases.map((f) => f.start).filter(Boolean).sort()[0], lastId = [...at].sort((a, b) => b[1] - a[1])[0]?.[0];
    const phases = p.phases.flatMap((f): PhaseFit[] => {
        if (!f.start) return []; const s = num(f.start), e = f.end ? num(f.end) : last.get(f.id) ?? s, spare = Math.floor(((e - s + 1) * rule.phase) / 100) + (f.id === lastId && whole && stop ? Math.max(0, Math.floor(((num(stop) - num(whole) + 1) * rule.end) / 100) - Math.max(0, num(stop) - e)) : 0), limit = Math.max(s, e - spare), l = last.get(f.id) ?? s - 1;
        return [{ id: f.id, name: f.name, start: f.start, end: iso(e), last: iso(Math.max(l, s)), limit: iso(limit), over: Math.max(0, l - limit), late: Math.max(0, l - e), used: Math.max(0, Math.round(((l - s + 1) / Math.max(1, limit - s + 1)) * 100)), reserve: spare, free: Math.max(0, e - Math.max(l, s - 1)) }];
    }).sort((a, b) => a.start.localeCompare(b.start));
    return { work, marks, phases, finish: phases.map((f) => f.last).sort().pop() ?? '', ties };
}
/** The plan with the dates of its logic. Phases keep their start and end; what does not fit is said, never hidden. */
export function logicDates(p: Plan, only = ''): Plan {
    const x = lay(p, { only });
    return { ...p, phases: p.phases.map((f) => { const y = x.phases.find((z) => z.id === f.id); return !f.end && y && y.last > f.start ? { ...f, end: y.last } : f; }),
        controls: p.controls.map((k) => { const y = x.marks.get(k.id); return !k.done && y ? { ...k, date: y.end } : k; }),
        activities: p.activities.map((a) => { const y = x.work.get(a.id); return y && a.parts.length ? { ...a, parts: a.parts.map((q, n) => (n || q.progress >= 100 ? q : { ...q, start: y.start, end: y.end })) } : a; }) };
}
/** What must be accepted before this milestone can be reported. */
export const firstOf = (p: Plan, id: string): Control[] => { const l = linksOf(p).before.get(id) ?? [], k = p.controls.find((x) => x.id === id); return l.filter((b) => b.hard || !(k?.lap)).map((b) => p.controls.find((x) => x.id === b.id)!).filter((x) => x && !x.done && !x.sent); };

// ----- Three ways to fit the work into its phases -----

export type Way = 'overlap' | 'shrink' | 'longer';
export const WAYS: Record<Way, { name: string; what: string }> = { overlap: { name: 'Work side by side', what: 'Milestones start before the one ahead is over, where the logic allows it.' }, shrink: { name: 'Do it faster', what: 'Office and site work gets fewer days. Making, shipping and waiting times stay.' }, longer: { name: 'Take longer', what: 'Phases end when the work and its reserve need it. The sponsor approves new phase dates.' } };
export interface Try { way: Way; plan: Plan; fit: Laid; /** Days still too many. 0: everything fits. */ over: number; /** Milestones or activities that change. */ changed: number; /** Days later than now that the project ends. */ later: number }
const free = (p: Plan, k: Control | undefined) => !!k && !k.firm && !k.done && !k.sent && p.phases.find((f) => f.id === k.phase)?.status !== 'closed';
/** Every activity of these milestones that may take fewer or more days. */
const flexible = (p: Plan, ids: Set<string>) => (a: Activity) => ids.has(a.milestone) && !a.fixed && !begun(a);
const scale = (p: Plan, ids: Set<string>, factor: number, floor = 1): Plan => { const ok = flexible(p, ids); return { ...p, activities: p.activities.map((a) => (ok(a) && a.days ? { ...a, days: Math.max(floor, Math.round(a.days * factor)) } : a)) }; };
const overOf = (p: Plan, id: string) => lay(p).phases.find((f) => f.id === id)?.over ?? 0;
export function tryWay(p: Plan, way: Way): Try {
    let q = p; const ids = lay(p).phases.map((f) => f.id);
    for (const id of ids) {
        const f = q.phases.find((x) => x.id === id)!; if (f.status === 'closed' || !overOf(q, id)) continue;
        const own = new Set(q.controls.filter((k) => k.phase === id && free(q, k)).map((k) => k.id)), links = linksOf(q), may = (k: Control) => own.has(k.id) && !!k.scope && !(SERIAL.has(links.stage.get(k.id)!) && links.before.get(k.id)?.some((b) => b.chain)); let best = q;
        if (way === 'overlap') for (let t = 10; t <= 70; t += 10) { const next: Plan = { ...q, controls: q.controls.map((k) => (may(k) && (k.lap ?? 0) < t ? { ...k, lap: t } : k)) }; if (overOf(next, id) < overOf(best, id)) best = next; if (!overOf(best, id)) break; }
        else if (way === 'shrink') { let lo = 0.3, hi = 1; if (overOf(scale(q, own, lo), id)) best = scale(q, own, lo); else { for (let n = 0; n < 7; n++) { const m = (lo + hi) / 2; if (overOf(scale(q, own, m), id)) hi = m; else lo = m; } best = scale(q, own, lo); } }
        else {
            // The reserve is a part of the phase, so a longer phase keeps a longer one.
            let end = num(f.end || f.start); for (let n = 0; n < 40; n++) { const y = lay(best).phases.find((x) => x.id === id)!; if (!y.over) break; end += y.over; const add = end - num(f.end || f.start), moved = (d: string) => (d && f.end && d > f.end ? iso(num(d) + add) : d); const stop = q.workSetup?.end; best = { ...q, phases: q.phases.map((x) => (x.id === id ? { ...x, end: iso(end) } : x.status !== 'closed' && x.start && f.end && x.start > f.end ? { ...x, start: moved(x.start), end: x.end ? iso(num(x.end) + add) : x.end } : x)), ...(q.workSetup && stop ? { workSetup: { ...q.workSetup, end: iso(num(stop) + add) } } : {}) }; }
        }
        q = best;
    }
    const plan = logicDates(q), fit = lay(plan), was = finishOf(p), now = finishOf(plan);
    return { way, plan, fit, over: fit.phases.reduce((s, f) => s + (plan.phases.find((x) => x.id === f.id)?.status === 'closed' ? 0 : f.over), 0), changed: way === 'overlap' ? plan.controls.filter((k, n) => (k.lap ?? 0) !== (p.controls[n].lap ?? 0)).length : way === 'shrink' ? plan.activities.filter((a, n) => a.days !== p.activities[n].days).length : plan.phases.filter((f, n) => f.end !== p.phases[n].end || f.start !== p.phases[n].start).length, later: was && now ? Math.max(0, num(now) - num(was)) : 0 };
}
/** Shares the project time over its open phases, one after the other, by the days their work needs. */
export function shareTime(p: Plan, start: string, stop: string): Plan {
    if (!start || !stop || stop <= start || p.phases.some((f) => f.status !== 'open')) return p;
    const rule = p.smart ?? SMART, l = [...orderOf(p)].sort((a, b) => a[1] - b[1]).map((x) => x[0]), roomy: Plan = { ...p, phases: p.phases.map((f) => ({ ...f, start: iso(num(start) + (orderOf(p).get(f.id) ?? 0) * 3000), end: iso(num(start) + ((orderOf(p).get(f.id) ?? 0) + 1) * 3000 - 1) })) }, fit = lay(roomy), need = l.map((id) => { const f = fit.phases.find((x) => x.id === id)!; return Math.max(1, num(f.last) - num(f.start) + 1); }), all = need.reduce((a, b) => a + b, 0), days = num(stop) - num(start) + 1, keep = Math.floor((days * rule.end) / 100);
    if (days < l.length) return p; let at = num(start), done = 0; const dates = new Map<string, { start: string; end: string }>();
    l.forEach((id, n) => { done += need[n]; const end = n === l.length - 1 ? num(stop) : Math.max(at, num(start) + Math.round(((days - keep) * done) / all) - 1); dates.set(id, { start: iso(at), end: iso(end) }); at = end + 1; });
    return logicDates({ ...p, phases: p.phases.map((f) => ({ ...f, ...dates.get(f.id)! })) });
}
/** Days from the first to the last of these milestones. */
export const spanDays = (x: Laid, ids: string[]) => { const l = ids.map((i) => x.marks.get(i)).filter((y): y is Span => !!y); return l.length ? num(l.map((y) => y.end).sort().pop()!) - num(l.map((y) => y.start).sort()[0]) + 1 : 0; };
/** Gives a group of milestones about this many days, by more or fewer days for the work that can change. */
export function resize(p: Plan, marks: string[], days: number, all = false): Plan {
    const ids = new Set(marks), base = all ? { ...p, activities: p.activities.map((a) => (ids.has(a.milestone) && !begun(a) ? { ...a, fixed: false } : a)) } : p, back = (x: Plan): Plan => (all ? { ...x, activities: x.activities.map((a, n) => ({ ...a, ...(p.activities[n].fixed ? { fixed: true } : {}) })) } : x);
    let best = base, gap = Math.abs(spanDays(lay(base), marks) - days), lo = 0.05, hi = 8;
    for (let n = 0; n < 14 && gap; n++) { const m = (lo + hi) / 2, next = scale(base, ids, m), got = spanDays(lay(next), marks); if (Math.abs(got - days) < gap) { best = next; gap = Math.abs(got - days); } if (got > days) hi = m; else lo = m; }
    return logicDates(back(best));
}
/** Making and shipping of a scope, from the order to the delivery. */
export const supplyOf = (p: Plan, scope: string): string[] => { const l = linksOf(p); return p.controls.filter((k) => k.scope === scope && !k.done && ['make', 'ship'].includes(l.stage.get(k.id) ?? '')).map((k) => k.id); };
export const supplyDays = (p: Plan, scope: string) => spanDays(lay(p), supplyOf(p, scope));
/** Puts the delivery time that the supplier gave in the plan. */
export const withSupply = (p: Plan, scope: string, days: number): Plan => resize(p, supplyOf(p, scope), days, true);

// ----- Where the plan in force really goes -----

export interface Forecast extends Laid { /** Days later or earlier than approved that each phase ends. */ slip: Record<string, number>; /** The work passes the end of a phase, so its date must change. */ breaks: string[] }
export function forecast(p: Plan, today: string): Forecast {
    const x = lay(p, { today }), slip: Record<string, number> = {}, breaks: string[] = [];
    for (const f of x.phases) { const planned = [...p.controls.filter((k) => k.phase === f.id && k.scope).map((k) => k.date), ...p.activities.flatMap((a) => a.parts.filter((q) => q.phase === f.id).map((q) => q.end))].filter(Boolean).sort().pop(); if (!planned || p.phases.find((y) => y.id === f.id)?.status === 'closed') continue; slip[f.id] = num(f.last) - num(planned); if (f.late > 0) breaks.push(f.id); }
    return { ...x, slip, breaks };
}
