// The first table of the dashboard: for each program or place, how many areas started and finished their latest assessment,
// their average and total score, and the actions that came from it. An area is one program in one cost center.
import { percentOf } from './maturity';
import { summaryOn, type Cell, type Insight, type Level } from './maturityInsight';

type Row = Record<string, any>;
export interface StatusRow {
    areas: number; /** Areas whose latest assessment was started: open now, or closed before. */ started: number; /** Areas whose latest assessment is closed. */ finished: number; open: number; overdue: number;
    /** Average of the last closed results, of 5. */ score: number | null; before: number | null; target: number | null; /** Average so far in the open assessments. */ live: number | null;
    /** Points of 100 that the areas have together. An area without a result has none. */ points: number; possible: number;
    actions: number; closed: number; late: number; gaps: number; due: string;
}
/** The assessments that count for the actions of an area: the open one, and the last that was closed. */
export const latestRuns = (c: Cell): string[] => [c.live ? c.runId : '', c.history.at(-1)?.runId ?? ''].filter(Boolean);
export function statusOf(cells: Cell[], actions: Row[], today: string, start = ''): StatusRow {
    const runs = new Set(cells.flatMap(latestRuns)), mine = actions.filter((a) => runs.has(a.runId)), todo = mine.filter((a) => a.status !== 'closed'), s = summaryOn(cells, today, start), rated = cells.filter((c) => c.history.length), live = cells.flatMap((c) => (typeof c.live?.score === 'number' ? [c.live.score] : []));
    return {
        areas: cells.length, started: cells.filter((c) => c.live || c.history.length).length, finished: cells.filter((c) => !c.live && c.history.length).length, open: cells.filter((c) => c.live).length, overdue: cells.filter((c) => c.state === 'overdue').length,
        score: s.score, before: s.before, target: s.target ?? s.next, live: live.length ? Math.round((live.reduce((a, b) => a + b, 0) / live.length) * 100) / 100 : null,
        points: rated.reduce((n, c) => n + Math.round(percentOf(c.history.at(-1)!.score)), 0), possible: cells.length * 100,
        actions: mine.length, closed: mine.length - todo.length, late: todo.filter((a) => a.dueDate && a.dueDate < today).length, gaps: cells.reduce((n, c) => n + c.gaps.length, 0), due: cells.map((c) => c.due).filter(Boolean).sort()[0] ?? '',
    };
}
export type StatusBy = 'programs' | Exclude<Level, 'organization'>;
/** One row for each program, or for each place of a level where at least one program is enabled. */
export function statusRows(x: Insight, cells: Cell[], by: StatusBy, actions: Row[], today: string): Array<StatusRow & { id: string; site: string }> {
    const groups = new Map<string, Cell[]>(); for (const c of cells) for (const id of by === 'programs' ? [c.code] : c.path.filter((p) => x.nodes.get(p)?.level === by)) groups.set(id, [...(groups.get(id) ?? []), c]);
    return [...groups].map(([id, l]) => ({ id, site: by === 'department' || by === 'cost_center' ? l[0].siteName : '', ...statusOf(l, actions, today, x.start) }));
}
/** The levels that have something to show, from the top down. */
export const statusLevels = (x: Insight, cells: Cell[]): Array<Exclude<Level, 'organization'>> => (['upper', 'site', 'department', 'cost_center'] as const).filter((l) => cells.some((c) => c.path.some((p) => x.nodes.get(p)?.level === l)));
