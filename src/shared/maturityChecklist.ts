// The checklist of a criterion: what is done, what is left, and the level that follows from it.

export interface Point { code: string; text: string; /** The level that needs it. */ level: number; /** What to do when it is missing. */ action: string }
/** The highest level for which every point, and every point below it, is ticked. Without points there is no suggestion. */
export function suggestedLevel(points: Point[], done: string[]): number | null {
    if (!points.length || !done.length) return points.length ? 1 : null; let level = 1;
    for (let n = 2; n <= 5; n++) { const mine = points.filter((p) => p.level === n); if (mine.some((p) => !done.includes(p.code))) break; if (mine.length) level = n; } return level;
}
export const leftOf = (points: Point[], done: string[]) => points.filter((p) => !done.includes(p.code));
