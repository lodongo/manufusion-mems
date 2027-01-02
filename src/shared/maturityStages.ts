// Stages of a program open one after the other. The next stage opens once the criteria of the current one reach a share of
// the full score, for the program and for each theme. A stage that is open stays open.

import { CRITICAL_LEVEL, percentOf } from './maturity';

type Row = Record<string, any>;
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
export interface Gate { on: boolean; program: number; theme: number }
export const DEFAULT_GATE: Gate = { on: true, program: 85, theme: 65 };
const share = (v: unknown) => Number.isInteger(v) && (v as number) >= 20 && (v as number) <= 100;
/** The gate as it was saved, or null when it makes no sense. */
export function readGate(v: unknown): Gate | null { const g = obj(v); return share(g.program) && share(g.theme) && g.theme <= g.program ? { on: g.on !== false, program: g.program, theme: g.theme } : null; }
export const gateOf = (settings: unknown): Gate => readGate(obj(settings).gate) ?? DEFAULT_GATE;

export interface StageView { code: string; name: string; open: boolean; total: number; /** Share of the full score, over its themes. */ share: number | null; /** The weakest theme. */ low: number | null; lowTheme: string; /** Critical criteria that are too low. They keep the next stage closed whatever the share is. */ gaps: Array<{ code: string; title: string }> }
type Content = { code?: string; contentStatus?: string; readyStages?: string[]; stages: Array<{ code: string; name: string }>; themes: Array<{ code: string; name: string }>; criteria: Array<{ code: string; themeCode: string; stage: string; title?: string; critical?: boolean }> };
/** Critical criteria with a level that is too low. One without a level is not a gap yet, because it may not apply. */
export const gapsOf = (criteria: Array<{ code: string; title?: string; critical?: boolean }>, level: (code: string) => number | null) => criteria.filter((c) => c.critical && (level(c.code) ?? CRITICAL_LEVEL) < CRITICAL_LEVEL).map((c) => ({ code: c.code, title: c.title ?? c.code }));
/** Programs that keep at least 85 percent overall and 65 in each theme, and where an earlier opened stage does not count. */
export const STRICT: ReadonlySet<string> = new Set(['MAT-PRG-AC', 'MAT-PRG-SUS', 'MAT-PRG-QMS', 'MAT-PRG-OHS', 'MAT-PRG-ENV', 'MAT-PRG-RSK', 'MAT-PRG-TEA']);
/** Where a critical criterion below level 3 is a danger to life or serious pollution: it becomes an urgent action, and the sponsor is told. */
export const DANGER_PROGRAMS: ReadonlySet<string> = new Set(['MAT-PRG-OHS', 'MAT-PRG-ENV']);
/** What such a point is called: a danger to life in Safety, serious pollution in Environment. */
export const dangerName = (program: string): string => program === 'MAT-PRG-ENV' ? 'Serious pollution' : 'Danger to life';
/** Every stage that has criteria here, with how far it is. `level` gives the level of a criterion, null when it has none or does not apply. */
export function stagesOf(p: Content, gate: Gate, opened: string[], level: (code: string) => number | null, unresolvedCritical: ReadonlySet<string> = new Set()): StageView[] {
    let before = true;
    return p.stages.flatMap((s): StageView[] => {
        const mine = p.criteria.filter((c) => c.stage === s.code); if (!mine.length) return [];
        // A missing answer contributes zero to the gate. Omitting it could hide a whole weak theme.
        const hasAnswer = mine.some((c) => level(c.code) !== null);
        const themes = p.themes.flatMap((t) => { const l = mine.filter((c) => c.themeCode === t.code).map((c) => level(c.code) ?? 1); return l.length ? [{ name: t.name, share: percentOf(l.reduce((a, b) => a + b, 0) / l.length) }] : []; });
        const all = hasAnswer && themes.length ? themes.reduce((a, t) => a + t.share, 0) / themes.length : null, low = hasAnswer ? [...themes].sort((a, b) => a.share - b.share)[0] : undefined;
        const gaps = mine.filter((c) => c.critical && ((level(c.code) ?? 1) < CRITICAL_LEVEL || unresolvedCritical.has(c.code))).map((c) => ({ code: c.code, title: `${c.title ?? c.code}${unresolvedCritical.has(c.code) ? ' · action still open' : ''}` }));
        // Existing starter programs without a ready-stage list retain their existing behavior.
        const ready = p.contentStatus !== 'starter' || p.readyStages === undefined || p.readyStages.includes(s.code);
        // These programs have a mandatory minimum gate, even if a site relaxes or disables its general gate.
        const strict = STRICT.has(p.code ?? ''), programTarget = strict ? Math.max(85, gate.program) : gate.program, themeTarget = strict ? Math.max(65, gate.theme) : gate.theme;
        const open = ready && ((!strict && !gate.on) || before || opened.includes(s.code));
        // A stage in which nothing applies or nothing was scored opens nothing.
        before = open && all !== null && low !== undefined && all >= programTarget - 0.001 && low.share >= themeTarget - 0.001 && !gaps.length;
        return [{ code: s.code, name: s.name, open, total: mine.length, share: all === null ? null : Math.round(all), low: low ? Math.round(low.share) : null, lowTheme: low?.name ?? '', gaps }];
    });
}
