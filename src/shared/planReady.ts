import { attrsOf, categoriesOf, entriesOf, entryOf, STAGES, type Entry, type Lists, type Stage } from './projectItems';
import { firstShares, MAX, ROOM, sizeOfPlan, mapTo, marksOf, r2, rollUp, scopeMark, type Activity, type Control, type Plan, type PlanItem } from './projectPlan';
import { SMART, logicDates, stageOf, stageRank, type Smart } from './planLogic';
import { SCOPE_WORK, kindsOf, workOf } from './scopeControl';

// The ready list of a scope: the milestones and activities of the master lists that belong to it, in the order of the work.
// The project manager takes out what is not needed and accepts it once.

export type Size = 1 | 2 | 3;
export const SIZE_NAME: Record<Size, string> = { 1: 'Short', 2: 'Usual', 3: 'Full' };
export const sizeOf = (projectSize: string): Size => (projectSize === 'small' ? 1 : projectSize === 'large' ? 3 : 2);
type PickLists = Pick<Lists, 'controls' | 'activities'>;
export interface ReadyWork { code: string; name: string; days: number; every: boolean; fixed: boolean; level: number; /** In the plan already. */ there: boolean; /** Comes with the confirmed scope by itself. */ auto: string }
export interface ReadyMark { code: string; name: string; description: string; category: string; stage: Stage; seq: number; lap: number; level: number; there: boolean; on: boolean; days: number; work: ReadyWork[] }
export interface ReadyGroup { stage: Stage; name: string; marks: ReadyMark[] }

const wordsIn = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter(Boolean));
const said = (words: string, text: Set<string>) => words.split(',').some((w) => text.has(w) || text.has(`${w}s`) || text.has(`${w}es`) || (w.endsWith('y') && text.has(`${w.slice(0, -1)}ies`)));
/** What a scope says about itself. */
export const scopeWords = (i: PlanItem) => wordsIn([i.name, i.note, i.categoryName, i.subcategoryName, ...(i.scope?.lines ?? []).flatMap((l) => [l.name, l.note, l.categoryName, l.subcategoryName, l.specialization])].join(' '));
const level = (a: Record<string, string>) => Number(a.level) || 0;
const workBy = (lists: PickLists) => { const out = new Map<string, Entry[]>(); for (const e of lists.activities) if (e.category && e.active && entryOf(lists.activities, e.category)?.active && e.attrs.mark) for (const m of e.attrs.mark.split(',')) out.set(m, [...(out.get(m) ?? []), e]); for (const [m, l] of out) out.set(m, [...l].sort((a, b) => (Number(a.attrs.seq) || 0) - (Number(b.attrs.seq) || 0))); return out; };
const fits = (fit: string | undefined, kinds: string[]) => !fit || fit.split(',').some((k) => kinds.includes(k));

export function readyList(p: Plan, i: PlanItem, lists: PickLists, size: Size, project = ''): ReadyGroup[] {
    const known = kindsOf(i) as string[], kinds = known.length ? known : [i.kind as string], own = marksOf(p, i.id), by = workBy(lists), groups = new Map<Stage, ReadyMark[]>(); let text = scopeWords(i);
    const special = categoriesOf(lists.controls).filter((c) => c.attrs.words); if (!special.some((c) => said(c.attrs.words, text))) text = new Set([...text, ...wordsIn(project)]);
    const auto = new Set(workOf(i).map((w) => w.key));
    for (const c of categoriesOf(lists.controls)) for (const e of entriesOf(lists.controls, c.code)) {
        const a = { ...c.attrs, ...e.attrs }, k = own.find((x) => x.code === e.code), stage = a.stage as Stage; if (!stage || !(stage in STAGES)) continue;
        const wants = !!e.attrs.level && level(a) <= size && fits(a.fit, kinds) && (!c.attrs.words || said(c.attrs.words, text)) && (!e.attrs.words || said(e.attrs.words, text)); if (!wants && !k) continue;
        const work = (by.get(e.code) ?? []).filter((w) => (Number(w.attrs.level) || 1) <= size && fits(w.attrs.fit, kinds) && (!w.attrs.work || auto.has(w.attrs.work as (typeof SCOPE_WORK)[number]['key']))).map((w): ReadyWork => ({ code: w.code, name: w.name, days: Number(w.attrs.days) || 1, every: w.attrs.every === '1', fixed: w.attrs.fixed === '1', level: Number(w.attrs.level) || 1, there: !!k && p.activities.some((x) => x.milestone === k.id && x.code === w.code), auto: w.attrs.work ?? '' }));
        const days = work.reduce((s, w) => s + (by.get(e.code)!.find((x) => x.code === w.code)!.attrs.side === '1' ? 0 : w.days), 0);
        groups.set(stage, [...(groups.get(stage) ?? []), { code: e.code, name: e.name, description: e.description, category: c.code, stage, seq: Number(a.seq) || 0, lap: Number(a.lap) || 0, level: level(a), there: !!k, on: !!k || !work.some((w) => w.days >= 120), days, work }]);
    }
    return [...groups].sort((a, b) => stageRank(a[0]) - stageRank(b[0])).map(([stage, marks]) => ({ stage, name: STAGES[stage], marks: marks.sort((a, b) => a.seq - b.seq || a.code.localeCompare(b.code)) }));
}
export interface Choice { /** Milestones to take. */ marks: string[]; /** Activities left out. */ without: string[]; /** The phase of each stage. */ phases: Partial<Record<Stage, string>>; size: Size; /** Chosen from the whole list: exactly these activities, in this phase. The ready list keeps waiting. */ exact?: { work: string[]; phase: string }; /** Only to estimate: with the work that a confirmed scope brings later, and without a limit. */ draft?: boolean }

/** The phase each stage would go to: where the scope already has that stage, or the nearest one before it. */
export function stagePhases(p: Plan, i: PlanItem): Record<Stage, string> {
    const open = p.phases.filter((f) => i.phases?.includes(f.id) && f.status !== 'closed').sort((a, b) => (a.start || '9').localeCompare(b.start || '9')), own = marksOf(p, i.id).filter((k) => open.some((f) => f.id === k.phase)), out = {} as Record<Stage, string>; let near = open[0]?.id ?? '';
    for (const s of Object.keys(STAGES) as Stage[]) { const here = own.filter((k) => stageOf(k) === s).map((k) => k.phase); if (here.length) near = here[0]; else { const later = own.find((k) => { const y = stageOf(k); return y && stageRank(y) < stageRank(s) && open.findIndex((f) => f.id === k.phase) > open.findIndex((f) => f.id === near); }); if (later) near = later.phase; } out[s] = near; }
    return out;
}
/** Milestones and activities from the lists take their stage, days and reserve from there. */
export function withLogic(p: Plan, lists: PickLists, rule: Smart = SMART, /** What was here before keeps what a person set. */ had?: Plan): Plan {
    const old = new Set(had?.smart ? had.activities.map((a) => `${a.id} ${a.code}`) : []);
    return { ...p, sequenced: true, smart: p.smart ?? rule,
        controls: p.controls.map((k) => { if (k.stage || !k.code) return k; const a = attrsOf(lists.controls, k.code), s = a.stage as Stage | undefined; return s && s in STAGES ? { ...k, stage: s, ...(k.lap === undefined && Number(a.lap) ? { lap: Number(a.lap) } : {}) } : k; }),
        activities: p.activities.map((a) => { if (!a.code || a.every || a.fixed || a.risk || old.has(`${a.id} ${a.code}`)) return a; const e = entryOf(lists.activities, a.code)?.attrs ?? {}; return { ...a, ...(e.every === '1' ? { every: true } : {}), ...(e.fixed === '1' ? { fixed: true } : {}), ...(Number(e.risk) ? { risk: Number(e.risk) } : {}) }; }) };
}
/** Puts the accepted ready list in the plan. What is there already stays, and work that a confirmed scope brought joins its milestone. */
export function adopt(plan: Plan, id: string, lists: PickLists, choice: Choice, today: string): Plan {
    let p = withLogic(plan, lists); const i = p.items.find((x) => x.id === id); if (!i) return plan;
    const list = readyList(p, i, lists, choice.size).flatMap((g) => g.marks), all = new Map([...list, ...readyList(p, i, lists, 3, ' ').flatMap((g) => g.marks)].map((m) => [m.code, m])), usual = stagePhases(p, i), by = workBy(lists), own = marksOf(p, id), out: Control[] = [];
    let kn = Math.max(0, ...p.controls.map((k) => Number(k.id.slice(1)) || 0)), tn = Math.max(0, ...p.activities.map((a) => Number(a.id.slice(2)) || 0)); const taken: Control[] = [];
    for (const code of choice.marks) {
        const e = entryOf(lists.controls, code), a = attrsOf(lists.controls, code), stage = (all.get(code)?.stage ?? a.stage) as Stage; if (!e?.category || !e.active || !stage) continue;
        const had = own.find((k) => k.code === code); if (had) { taken.push(had); continue; }
        const phase = choice.exact?.phase || choice.phases[stage] || usual[stage]; if (!phase || !i.phases?.includes(phase)) continue;
        const k: Control = { ...scopeMark(lists as Lists, id, { code }, phase, `K${++kn}`), stage, ...(Number(a.lap) ? { lap: Number(a.lap) } : {}) }; out.push(k); taken.push(k);
    }
    // In the order of the work; an own milestone stays behind the one it followed.
    let at: [number, number] = [0, 0]; const key = new Map<string, [number, number]>(), first = p.controls.findIndex((k) => k.scope === id), phaseAt = new Map(p.phases.map((f, n) => [f.id, n]));
    for (const k of own) { const s = stageOf(k), q = k.code ? Number(attrsOf(lists.controls, k.code).seq) : NaN; at = s ? [stageRank(s), Number.isFinite(q) ? q : at[0] === stageRank(s) ? at[1] + 0.001 : 0] : [at[0], at[1] + 0.001]; key.set(k.id, at); }
    for (const k of out) key.set(k.id, [stageRank(k.stage!), Number(attrsOf(lists.controls, k.code).seq) || 0]);
    const sorted = [...own, ...out].sort((a, b) => (phaseAt.get(a.phase) ?? 0) - (phaseAt.get(b.phase) ?? 0) || key.get(a.id)![0] - key.get(b.id)![0] || key.get(a.id)![1] - key.get(b.id)![1]);
    sorted.forEach((k, n) => { const b = sorted[n - 1]; if (b && out.includes(k) && k.lap === undefined && b.phase === k.phase && key.get(b.id)!.join() === key.get(k.id)!.join() && key.get(k.id)![1]) k.lap = 100; });
    const rest = p.controls.filter((k) => k.scope !== id), n = first < 0 ? rest.length : p.controls.slice(0, first).filter((k) => k.scope !== id).length;
    p = { ...p, controls: [...rest.slice(0, n), ...sorted, ...rest.slice(n)] };
    // The activities, in their order; work that is there by itself moves to its milestone.
    let acts = p.activities; const pos = new Map<string, number>();
    for (const k of taken) for (const e of by.get(k.code) ?? []) {
        if (choice.exact ? !choice.exact.work.includes(e.code) : !all.get(k.code)?.work.some((w) => w.code === e.code) || choice.without.includes(e.code)) continue; const x = e.attrs, extra = { overlap: x.side === '1', ...(x.every === '1' ? { every: true } : {}), ...(x.fixed === '1' ? { fixed: true } : {}), ...(Number(x.risk) ? { risk: Number(x.risk) } : {}) }, seq = Number(x.seq) || 0;
        if (x.work) {
            const old = acts.find((a) => a.auto === `${id}:${x.work}` || (a.auto?.startsWith(`${id}:${x.work}:`) && a.parts[0]?.phase === k.phase)); if (!old && choice.draft && !k.done) { const a: Activity = { id: `T-${String(++tn).padStart(3, '0')}`, milestone: '', code: e.code, name: e.name, note: '', owner: null, after: [], parts: [], days: Number(x.days) || 1, ...extra }; acts = [...acts, mapTo(p, a, k.id)]; pos.set(a.id, seq); continue; }
            if (!old || old.parts.some((q) => q.progress > 0) || p.controls.find((c) => c.id === old.milestone)?.done) continue;
            acts = acts.map((a) => (a === old ? { ...mapTo(p, a, k.id), ...extra, code: e.code, after: [] } : a)); pos.set(old.id, seq); continue;
        }
        const old = acts.find((a) => a.milestone === k.id && a.code === e.code); if (old) { pos.set(old.id, seq); continue; } if (k.done) continue;
        const a: Activity = { id: `T-${String(++tn).padStart(3, '0')}`, milestone: '', code: e.code, name: e.name, note: '', owner: null, after: [], parts: [], days: Number(x.days) || 1, ...extra }; acts = [...acts, mapTo(p, a, k.id)]; pos.set(a.id, seq);
    }
    for (const k of taken) { const at = acts.flatMap((a, n) => (a.milestone === k.id ? [n] : [])), l = at.map((n) => acts[n]).sort((x, y) => (pos.get(x.id) ?? 1e6) - (pos.get(y.id) ?? 1e6)), next = [...acts]; at.forEach((n, j) => { next[n] = l[j]; }); acts = next; }
    if (choice.draft) return { ...p, activities: acts };
    if (acts.length > MAX.activities || p.controls.length > MAX.controls) throw new Error(`The plan would have ${acts.length} activities and ${p.controls.length} milestones. It holds ${MAX.activities} and ${MAX.controls}. Take the short list, or leave some out.`);
    const next = rollUp(logicDates({ ...p, activities: acts, items: p.items.map((x) => (x.id === id ? { ...x, ...(choice.exact ? {} : { adopted: today }), ...(own.length || !out.length ? {} : { shares: firstShares(sorted) }) } : x)) }));
    if (sizeOfPlan(next) > ROOM) throw new Error('With this list the plan becomes too large to keep. Take the short list, or leave some out.');
    return next;
}
/** Scopes whose ready list waits: confirmed, in use, and not accepted yet. */
export const waiting = (p: Plan, confirmed: (id: string) => boolean): PlanItem[] => p.items.filter((i) => !i.off && !i.adopted && !!i.phases?.length && confirmed(i.id));
export const share = (part: number, whole: number) => (whole > 0 ? r2((part / whole) * 100) : 0);

/** Puts milestones, with their activities, in another phase. What cannot move is named and stays. */
export function moveMarks(p: Plan, ids: string[], phase: string, fixed: (kind: 'phase' | 'mark' | 'work', id: string) => string): { plan: Plan; moved: number; stay: string[] } {
    const f = p.phases.find((x) => x.id === phase), stay: string[] = [], go = new Set<string>(); if (!f || f.status === 'closed') return { plan: p, moved: 0, stay: [f ? `${f.name} is closed.` : 'Choose a phase.'] };
    for (const id of ids) { const k = p.controls.find((x) => x.id === id); if (!k?.scope || k.phase === phase) continue; const why = k.done ? `${k.name} is reached.` : k.sent ? `${k.name} is reported.` : fixed('phase', k.phase) || fixed('mark', id) || (k.split && p.controls.some((x) => x !== k && x.scope === k.scope && x.split === k.split && x.phase === phase) ? `${k.split} is in ${f.name} already.` : ''); if (why) stay.push(why); else go.add(id); }
    if (!go.size) return { plan: p, moved: 0, stay };
    const controls = p.controls.map((k) => (go.has(k.id) ? { ...k, phase, date: '' } : k)), touched = new Set(controls.filter((k) => go.has(k.id)).map((k) => k.scope));
    return { plan: { ...p, controls, activities: p.activities.map((a) => (go.has(a.milestone) ? { ...a, parts: a.parts.map((q) => ({ ...q, phase, start: '', end: '' })) } : a)), items: p.items.map((i) => (touched.has(i.id) ? { ...i, phases: p.phases.map((x) => x.id).filter((x) => controls.some((k) => k.scope === i.id && k.phase === x)) } : i)) }, moved: go.size, stay };
}
