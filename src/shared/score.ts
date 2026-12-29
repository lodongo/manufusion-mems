// One colour rule for every statistic: red is off, yellow is in between, green is fine, and blue marks the reference.

const clamp = (n: number) => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));
/** 0 is red, 50 yellow and 100 green, with every shade between. */
export const scoreHue = (score: number) => { const s = clamp(score); return Math.round(s <= 50 ? s : 50 + ((s - 50) / 50) * 90); };
export const scoreFill = (score: number) => `hsl(${scoreHue(score)} 80% 45%)`;
/** Mixed with the ink of the theme, so that yellow stays readable on a light and on a dark page. */
export const scoreInk = (score: number) => `color-mix(in oklab, hsl(${scoreHue(score)} 85% 42%) 62%, rgb(var(--c-ink)))`;
export const REF_FILL = 'hsl(214 85% 52%)', REF_INK = 'color-mix(in oklab, hsl(214 90% 50%) 72%, rgb(var(--c-ink)))';
/** 12.5% of a whole; null when there is no whole. */
export const pctOf = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);
export const pctText = (n: number | null) => (n === null ? '' : `${n}%`);
/** A cost against its reference: at or below is green, a tenth above is yellow, a fifth above and more is red. */
export const costScore = (now: number, reference: number) => (reference > 0 ? clamp(100 - ((now - reference) / reference) * 500) : 50);
/** More of it is worse: none is green, half and more is red. */
export const badShare = (part: number, whole: number) => (whole > 0 ? clamp(100 - (part / whole) * 200) : 100);

export interface Gate { reference: number; now: number; difference: number; /** Percentage above (+) or below (−) the reference. */ pct: number | null; score: number; within: boolean }
/** The first gate: what was approved first, against what it costs now. */
export function gateOf(reference: number, now: number): Gate | null {
    if (!(reference > 0)) return null;
    const difference = Math.round((now - reference) * 100) / 100;
    return { reference, now, difference, pct: Math.round((difference / reference) * 1000) / 10, score: costScore(now, reference), within: difference <= 0.005 };
}
