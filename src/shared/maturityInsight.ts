// What the maturity dashboard shows, worked out from the assessments a person may see: scores, targets and coverage at any
// level of the organization, for one program or all, now or at any earlier day. Every number on a page comes from here.
import { addDays, calendarFor, round2, targetAfter, type Kpi } from './maturityPlan';

type Row = Record<string, any>;
export type Level = 'organization' | 'upper' | 'site' | 'department' | 'cost_center';
export interface Node { id: string; name: string; level: Level; parent: string }
export interface Result { runId: string; day: string; due: string; score: number; target: number | null; themes: Array<{ code: string; score: number | null }>; revision: string }
export type State = 'assessed' | 'open' | 'waiting' | 'overdue';
/** One program in one cost center, the smallest thing that is assessed. */
export interface Cell { sectionId: string; siteId: string; path: string[]; name: string; siteName: string; code: string; kpi: Kpi; since: string; history: Result[]; due: string; runId: string; state: State; /** Critical criteria below level 3 in the last result. */ gaps: Array<{ code: string; title: string }>; live: { score: number | null; answered: number; scored: number; total: number; planned: number; start: number | null; target: number | null; locked: boolean; status: string } | null }
export interface Insight { nodes: Map<string, Node>; cells: Cell[]; root: string; start: string }

const ROOT = 'organization';
export function readInsight(data: { today: string; sites: Row[]; runs: Row[]; programs: Row[]; calendar?: Row | null }): Insight {
    const nodes = new Map<string, Node>([[ROOT, { id: ROOT, name: 'Organization', level: 'organization', parent: '' }]]), cells: Cell[] = [], enabled = new Set(data.programs.filter((p) => p.enabled).map((p) => p.code)), runs = new Map<string, Row[]>();
    for (const r of data.runs) { const k = `${r.sectionId}|${r.programCode}`; runs.set(k, [...(runs.get(k) ?? []), r]); }
    for (const s of data.sites) {
        let parent = ROOT; const path = [ROOT];
        for (const u of (s.upper ?? []) as Row[]) { if (!nodes.has(u.id)) nodes.set(u.id, { id: u.id, name: u.name, level: 'upper', parent }); parent = u.id; path.push(u.id); }
        nodes.set(s.id, { id: s.id, name: s.name, level: 'site', parent }); path.push(s.id);
        for (const x of s.sections as Row[]) {
            if (!x.included) continue; const dep = x.department ? `${s.id}:${x.department}` : '', own = [...path, ...(dep ? [dep] : []), x.id];
            if (dep && !nodes.has(dep)) nodes.set(dep, { id: dep, name: x.department, level: 'department', parent: s.id });
            nodes.set(x.id, { id: x.id, name: x.code ? `${x.name} (${x.code})` : x.name, level: 'cost_center', parent: dep || s.id });
            for (const [code, p] of Object.entries(x.programs as Record<string, Row>)) {
                if (!p.included || !enabled.has(code)) continue; const mine = runs.get(`${x.id}|${code}`) ?? [];
                const history = mine.filter((r) => r.status === 'archived' && typeof r.score?.score === 'number').map((r): Result => ({ runId: r.id, day: String(r.archivedAt ?? '').slice(0, 10), due: r.scheduledDate, score: r.score.score, target: Number(r.target) || null, themes: (r.score.themes ?? []).map((t: Row) => ({ code: t.code, score: t.score ?? null })), revision: String(r.programRevision ?? '') })).sort((a, b) => a.day.localeCompare(b.day));
                const run = mine.find((r) => r.status === 'active' || r.status === 'under_review') ?? mine.find((r) => r.status === 'created'), due = run?.scheduledDate ?? p.nextDate ?? '', late = !!due && (run?.status === 'under_review' ? run.closesOn || due : due) < data.today;
                cells.push({ sectionId: x.id, siteId: s.id, path: own, name: nodes.get(x.id)!.name, siteName: s.name, code, kpi: p.kpi, since: p.since ?? '', history, due, runId: run?.id ?? '', gaps: p.gaps ?? [], live: run && run.status !== 'created' ? { score: run.progress?.score ?? run.startScore ?? null, answered: run.progress?.answered ?? 0, scored: run.progress?.scored ?? 0, total: run.criterionCount ?? 0, planned: run.progress?.planned ?? 0, start: run.startScore ?? null, target: Number(run.target) || null, locked: !!run.lockedAt, status: run.status } : null, state: late ? 'overdue' : run && run.status !== 'created' ? 'open' : history.length ? 'assessed' : 'waiting' });
            }
        }
    }
    // Levels above the sites with only one unit in them say nothing new, so the first real choice comes first.
    return { nodes, cells, root: ROOT, start: String(calendarFor({ calendar: data.calendar }, null).calendar?.startDate ?? '') };
}
export const childrenOf = (x: Insight, id: string): Node[] => {
    const own = [...x.nodes.values()].filter((n) => n.parent === id);
    return own.length === 1 && own[0].level === 'upper' ? childrenOf(x, own[0].id) : own;
};
/** The way down to a level, without the levels that are skipped. */
export const wayTo = (x: Insight, id: string): Node[] => { const out: Node[] = []; for (let n = x.nodes.get(id); n; n = x.nodes.get(n.parent)) out.unshift(n); return out.filter((n) => n.level !== 'upper' || [...x.nodes.values()].filter((o) => o.parent === n.parent).length > 1); };
/** The areas of several levels and programs together. No program means all of them. */
export const cellsIn = (x: Insight, ids: string[], codes: string[]) => x.cells.filter((c) => ids.some((id) => c.path.includes(id)) && (!codes.length || codes.includes(c.code)));
export const cellsOf = (x: Insight, id: string, code = '') => x.cells.filter((c) => c.path.includes(id) && (!code || c.code === code));
/** The latest result on a day. */
export const resultOn = (c: Cell, day: string) => { let out: Result | null = null; for (const h of c.history) if (h.day <= day) out = h; return out; };

/** The result before the latest one on a day. */
export const earlierThan = (c: Cell, day: string) => { const l = c.history.filter((h) => h.day <= day); return l.length > 1 ? l[l.length - 2] : null; };

const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
/** Each cost center counts equally in its site, each site equally above, and each program equally in the total. */
function average(list: Cell[], value: (c: Cell) => number | null): number | null {
    const programs = new Map<string, Map<string, number[]>>();
    for (const c of list) { const v = value(c); if (v === null) continue; const p = programs.get(c.code) ?? new Map<string, number[]>(); programs.set(c.code, p); p.set(c.siteId, [...(p.get(c.siteId) ?? []), v]); }
    const n = mean([...programs.values()].map((sites) => mean([...sites.values()].map((l) => mean(l)!))!)); return n === null ? null : round2(n);
}
export interface Summary { score: number | null; target: number | null; next: number | null; goal: number | null; assessed: number; total: number; onTarget: number; mixed: boolean; /** The same areas one assessment earlier. */ before: number | null }
/** Score and target of the areas on a day. `target` is what those assessments aimed at; `next` is what the coming ones must reach. */
export function summaryOn(list: Cell[], day: string, start = ''): Summary {
    const there = list.filter((c) => c.history.some((h) => h.day <= day) || (c.since || start || '0') <= day), at = there.map((c) => ({ c, r: resultOn(c, day) })), rated = at.filter((x) => x.r), by = new Map<string, Set<string>>();
    for (const { c, r } of rated) by.set(c.code, (by.get(c.code) ?? new Set<string>()).add(r!.revision));
    const of = new Map(at.map((x) => [x.c, x.r]));
    return { score: average(there, (c) => of.get(c)?.score ?? null), target: average(there, (c) => of.get(c)?.target ?? null), next: average(there, (c) => targetAfter(c.kpi, of.get(c)?.score)), goal: average(there, (c) => c.kpi.goal), assessed: rated.length, total: there.length, onTarget: rated.filter(({ r }) => r!.target === null || r!.score >= r!.target).length, mixed: [...by.values()].some((s) => s.size > 1), before: rated.some(({ c }) => earlierThan(c, day)) ? average(there, (c) => earlierThan(c, day)?.score ?? of.get(c)?.score ?? null) : null };
}

export type Bucket = 'month' | 'quarter' | 'year';
const bucketOf = (day: string, b: Bucket) => (b === 'year' ? day.slice(0, 4) : b === 'quarter' ? `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}` : day.slice(0, 7));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const bucketName = (key: string) => (key.length === 4 ? key : key.includes('Q') ? `${key.slice(5)} ${key.slice(2, 4)}` : `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(2, 4)}`);
function endOf(key: string): string { const y = Number(key.slice(0, 4)), m = key.length === 4 ? 12 : key.includes('Q') ? Number(key.slice(6)) * 3 : Number(key.slice(5)); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }
export interface Point extends Summary { key: string; label: string; day: string; done: number }
/** The state at the end of each period, from the first result until today. `done` counts the assessments closed in it. */
export function trendOf(list: Cell[], bucket: Bucket, today: string, start = '', max = 24): Point[] {
    const first = list.flatMap((c) => c.history.map((h) => h.day)).sort()[0]; if (!first || first > today) return [];
    const keys: string[] = []; for (let day = first, i = 0; i < 2000; i++) { const key = bucketOf(day, bucket); keys.push(key); if (key === bucketOf(today, bucket)) break; day = addDays(endOf(key), 1); }
    return keys.slice(-max).map((key) => { const end = endOf(key), day = end < today ? end : today; return { key, label: bucketName(key), day, ...summaryOn(list, day, start), done: list.reduce((n, c) => n + c.history.filter((h) => h.day <= today && bucketOf(h.day, bucket) === key).length, 0) }; });
}
export const statesOf = (list: Cell[]) => { const n: Record<State, number> = { assessed: 0, open: 0, waiting: 0, overdue: 0 }; for (const c of list) n[c.state]++; return n; };
/** The first due date from today on, with the areas due that day. */
export function nextOf(list: Cell[], today: string): { day: string; cells: Cell[] } | null { const day = list.map((c) => c.due).filter((d) => d && d >= today).sort()[0]; return day ? { day, cells: list.filter((c) => c.due === day) } : null; }
export function themesOn(list: Cell[], day: string): Map<string, number> { const by = new Map<string, number[]>(); for (const c of list) for (const t of resultOn(c, day)?.themes ?? []) if (typeof t.score === 'number') by.set(t.code, [...(by.get(t.code) ?? []), t.score]); return new Map([...by].map(([k, l]) => [k, round2(mean(l)!)])); }
/** A due date in the calendar: how many of the areas that take part have a result for it. */
export function roundOn(list: Cell[], day: string, next: string): { done: number; total: number; cells: Array<{ cell: Cell; done: Result | null }> } {
    const cells = list.filter((c) => (c.since || '0') <= day || c.history.some((h) => h.due >= day && h.due < next)).map((cell) => ({ cell, done: cell.history.find((h) => h.due >= day && h.due < next) ?? null })); return { done: cells.filter((x) => x.done).length, total: cells.length, cells };
}
