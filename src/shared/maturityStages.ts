// Stages of a program open one after the other. The next stage opens once the criteria of the current one reach a share of
// the full score, for the program and for each theme. A stage that is open stays open.

type Row = Record<string, any>;
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {});
export interface Gate { on: boolean; program: number; theme: number }
export const DEFAULT_GATE: Gate = { on: true, program: 85, theme: 65 };
const share = (v: unknown) => Number.isInteger(v) && (v as number) >= 20 && (v as number) <= 100;
/** The gate as it was saved, or null when it makes no sense. */
export function readGate(v: unknown): Gate | null { const g = obj(v); return share(g.program) && share(g.theme) && g.theme <= g.program ? { on: g.on !== false, program: g.program, theme: g.theme } : null; }
export const gateOf = (settings: unknown): Gate => readGate(obj(settings).gate) ?? DEFAULT_GATE;

export interface StageView { code: string; name: string; open: boolean; total: number; /** Share of the full score, over its themes. */ share: number | null; /** The weakest theme. */ low: number | null; lowTheme: string }
type Content = { stages: Array<{ code: string; name: string }>; themes: Array<{ code: string; name: string }>; criteria: Array<{ code: string; themeCode: string; stage: string }> };
/** Every stage that has criteria here, with how far it is. `level` gives the level of a criterion, null when it has none or does not apply. */
export function stagesOf(p: Content, gate: Gate, opened: string[], level: (code: string) => number | null): StageView[] {
    let before = true;
    return p.stages.flatMap((s): StageView[] => {
        const mine = p.criteria.filter((c) => c.stage === s.code); if (!mine.length) return [];
        const themes = p.themes.flatMap((t) => { const l = mine.filter((c) => c.themeCode === t.code).map((c) => level(c.code)).filter((n): n is number => n !== null); return l.length ? [{ name: t.name, share: (l.reduce((a, b) => a + b, 0) / l.length) * 20 }] : []; });
        const all = themes.length ? themes.reduce((a, t) => a + t.share, 0) / themes.length : null, low = [...themes].sort((a, b) => a.share - b.share)[0], open = !gate.on || before || opened.includes(s.code);
        // A stage in which nothing applies or nothing was scored opens nothing.
        before = open && all !== null && mine.some((c) => level(c.code) !== null) && all >= gate.program - 0.001 && low.share >= gate.theme - 0.001;
        return [{ code: s.code, name: s.name, open, total: mine.length, share: all === null ? null : Math.round(all), low: low ? Math.round(low.share) : null, lowTheme: low?.name ?? '' }];
    });
}
