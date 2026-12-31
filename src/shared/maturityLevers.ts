// What would change a maturity result most. Every open point is measured in the same unit: the points of 100 that it would
// add to the result of the places and programs that are looked at. The order is a rule that anyone can check, not an opinion.
import { CRITICAL_LEVEL } from './maturity';

export type LeverKind = 'critical' | 'action' | 'figure' | 'criterion' | 'submit' | 'engage' | 'idea' | 'owner';
export const LEVER_KINDS: Record<LeverKind, string> = { critical: 'Critical', action: 'Close an action', figure: 'Move a figure', criterion: 'Next level', submit: 'Finish an assessment', engage: 'Start again', idea: 'Decide on ideas', owner: 'Name an owner' };
export interface LeverCriterion { code: string; title: string; themeCode: string; critical?: boolean; level: number | null; /** Points of the checklist that are left for the next level, and what to do first. */ left: number | null; todo: string }
export interface LeverArea { sectionId: string; siteId: string; place: string; siteName: string; code: string; program: string; runId: string; score: number | null; target: number | null; criteria: LeverCriterion[]; /** The theme that holds the next stage back, and the name of that stage. */ lockedTheme: string; nextStage: string; due: string; submitted: boolean; owner: boolean; /** Changes in the last 30 days. */ moves: number }
export interface LeverAction { id: string; sectionId: string; code: string; criterionCode: string; title: string; person: string; dueDate: string; planLevel: number; waits: boolean }
export interface LeverFigure { sectionId: string; code: string; criterionCode: string; name: string; now: string; next: string; level: number; to: number; link: string }
export interface Lever { id: string; criterionCode: string; kind: LeverKind; title: string; detail: string; place: string; program: string; person: string; dueDate: string; late: boolean; /** Points of 100 that it adds to the result here. */ gain: number; /** No direct effect: the gain is what is at stake. */ stake: boolean; from: number | null; to: number | null; left: number | null; link: string; rank: number }

/** The share of an area in the result: programs count equally, then sites, then cost centers. The same rule as on the dashboard. */
export function shareOf(areas: Array<Pick<LeverArea, 'code' | 'siteId'>>, a: Pick<LeverArea, 'code' | 'siteId'>): number {
    const same = areas.filter((x) => x.code === a.code); return 1 / (new Set(areas.map((x) => x.code)).size * new Set(same.map((x) => x.siteId)).size * same.filter((x) => x.siteId === a.siteId).length);
}
/** Points of 100 for the area when one criterion rises by some levels. Themes count equally, and criteria equally in a theme. */
export function gainIn(criteria: LeverCriterion[], code: string, by: number): number {
    const rated = criteria.filter((c) => c.level !== null || c.code === code), one = rated.find((c) => c.code === code); if (!one) return 0;
    return (by * 25) / (new Set(rated.map((c) => c.themeCode)).size * rated.filter((c) => c.themeCode === one.themeCode).length);
}
const round = (n: number) => Math.round(n * 100) / 100;
/** Without a direct effect, a quarter of what is at stake counts. */
const STAKE = 0.25, URGENT = 1.5, UNLOCKS = 1.25, READY = 1.2;
const first = (l: Lever) => (l.kind === 'critical' ? 0 : 1);
export function leversOf(x: { areas: LeverArea[]; actions: LeverAction[]; figures: LeverFigure[]; ideas: Array<{ sectionId: string; code: string }>; today: string }): Lever[] {
    const out: Lever[] = [], soon = new Date(Date.parse(`${x.today}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
    for (const a of x.areas) {
        const share = shareOf(x.areas, a), mine = <T extends { sectionId: string; code: string }>(l: T[]) => l.filter((y) => y.sectionId === a.sectionId && y.code === a.code), taken = new Set<string>(), at = { criterionCode: '', place: a.place, program: a.program, person: '', dueDate: '', late: false, stake: false, from: null, to: null, left: null }, open = a.runId ? `maturity/assessment/${a.runId}` : 'maturity/assessments';
        const add = (l: Partial<Omit<Lever, 'rank'>> & Pick<Lever, 'id' | 'kind' | 'title' | 'detail' | 'gain' | 'link'>, weight: number) => out.push({ ...at, ...l, gain: round(l.gain), rank: l.gain * weight });
        const unlocks = (theme: string) => (a.lockedTheme && theme === a.lockedTheme ? UNLOCKS : 1), stage = (theme: string) => (a.lockedTheme && theme === a.lockedTheme ? ` Weakest theme before ${a.nextStage}.` : '');
        for (const c of a.criteria) {
            if (!c.critical || c.level === null || c.level >= CRITICAL_LEVEL) continue; taken.add(c.code); const act = mine(x.actions).find((y) => y.criterionCode === c.code);
            add({ id: `critical|${a.sectionId}|${c.code}`, criterionCode: c.code, kind: 'critical', title: c.title, detail: `Critical, and below level ${CRITICAL_LEVEL}. It keeps the next stage closed.${c.todo ? ` First: ${c.todo}.` : ''}`, from: c.level, to: CRITICAL_LEVEL, left: c.left, gain: gainIn(a.criteria, c.code, CRITICAL_LEVEL - c.level) * share, person: act?.person ?? '', dueDate: act?.dueDate ?? '', late: !!act && act.dueDate < x.today, link: act ? `maturity/actions/${act.id}` : open }, 1);
        }
        for (const y of mine(x.actions)) {
            const c = a.criteria.find((k) => k.code === y.criterionCode); if (!c || taken.has(c.code)) continue; const from = c.level ?? 1, to = Math.min(5, Math.max(y.planLevel, from + 1)), late = y.dueDate < x.today; if (to <= from) continue; taken.add(c.code);
            add({ id: `action|${y.id}`, kind: 'action', title: y.title, detail: `${y.waits ? 'Done, and waits for verification.' : late ? 'Overdue.' : 'Open.'} ${c.title}.${stage(c.themeCode)}`, person: y.person, dueDate: y.dueDate, late, from: c.level, to, gain: gainIn(a.criteria, c.code, to - from) * share, link: `maturity/actions/${y.id}` }, (late ? URGENT : 1) * (y.waits ? READY : 1) * unlocks(c.themeCode));
        }
        for (const f of mine(x.figures)) {
            const c = a.criteria.find((k) => k.code === f.criterionCode); if (!c || taken.has(c.code) || f.to <= (c.level ?? 1)) continue; taken.add(c.code);
            add({ id: `figure|${a.sectionId}|${c.code}`, kind: 'figure', title: `${f.name}: ${f.now} to ${f.next}`, detail: `${c.title}.${stage(c.themeCode)}`, from: c.level, to: f.to, gain: gainIn(a.criteria, c.code, f.to - (c.level ?? 1)) * share, link: f.link }, unlocks(c.themeCode));
        }
        for (const c of a.criteria) {
            if (taken.has(c.code) || c.level === null || c.level >= 5) continue;
            add({ id: `criterion|${a.sectionId}|${c.code}`, criterionCode: c.code, kind: 'criterion', title: c.title, detail: `${c.todo ? `${c.todo}.` : 'No checklist yet.'}${stage(c.themeCode)}`, from: c.level, to: c.level + 1, left: c.left, gain: gainIn(a.criteria, c.code, 1) * share, link: open }, unlocks(c.themeCode) * (c.left !== null && c.left <= 1 ? READY : 1));
        }
        const gap = Math.max(0, ((a.target ?? 5) - (a.score ?? 1)) * 25) * share, late = !!a.due && a.due < x.today;
        if (a.runId && !a.submitted && a.due && a.due <= soon) add({ id: `submit|${a.runId}`, kind: 'submit', title: `Submit ${a.program}`, detail: late ? 'The due date has passed.' : 'Due within a week.', dueDate: a.due, late, stake: true, gain: gap, link: open }, STAKE * (late ? URGENT * 2 : URGENT));
        if (!a.moves && gap > 0) add({ id: `engage|${a.sectionId}|${a.code}`, kind: 'engage', title: `Restart ${a.program}`, detail: 'Nothing changed for 30 days, and the target is not reached.', stake: true, gain: gap, link: open }, STAKE);
        if (!a.owner) add({ id: `owner|${a.sectionId}|${a.code}`, kind: 'owner', title: `Name a program owner for ${a.program}`, detail: 'Somebody else stands in for now.', stake: true, gain: gap, link: `maturity/section_people/${a.sectionId}` }, STAKE * URGENT);
        const ideas = mine(x.ideas).length; if (ideas) add({ id: `idea|${a.sectionId}|${a.code}`, kind: 'idea', title: `${ideas} ${ideas === 1 ? 'suggestion waits' : 'suggestions wait'} for a decision`, detail: 'Each one becomes an action, or gets an answer.', stake: true, gain: gap, link: open }, STAKE / 2);
    }
    return out.sort((p, q) => first(p) - first(q) || q.rank - p.rank || q.gain - p.gain || p.id.localeCompare(q.id));
}
/** The first ones, mixed: one kind takes at most half, work without a direct effect at most eight, and one place at most a quarter as long as there are others. */
export function topOf(list: Lever[], most = 20): Lever[] {
    const kinds = new Map<string, number>(), places = new Map<string, number>(), many = new Set(list.map((l) => l.place)).size > 4, taken: Lever[] = [], rest: Lever[] = []; let stake = 0;
    for (const l of list) { const at = `${l.place}|${l.program}`, k = kinds.get(l.kind) ?? 0, p = places.get(at) ?? 0; if (taken.length < most && k < most / 2 && (!l.stake || stake < most * 0.4) && (!many || p < most / 4)) { taken.push(l); if (l.stake) stake++; kinds.set(l.kind, k + 1); places.set(at, p + 1); } else rest.push(l); }
    return [...taken, ...rest.slice(0, most - taken.length)].sort((p, q) => first(p) - first(q) || q.rank - p.rank);
}
/** What the direct ones add together. What is only at stake is not counted. */
export const togetherOf = (list: Lever[]) => Math.round(list.filter((l) => !l.stake).reduce((n, l) => n + l.gain, 0) * 10) / 10;
