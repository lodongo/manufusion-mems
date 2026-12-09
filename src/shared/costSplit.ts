/**
 * Cost center split of a posting: the GL account never splits, the cost center may, by percentage with up to five
 * decimals. Percentages are held as integers of 1/100 000 of a percent so 100% is exact (10 000 000 units).
 */
export type SplitShare = { ccId: string; pct: number };
export const SPLIT_SCALE = 100000;
export const SPLIT_TOTAL = 100 * SPLIT_SCALE;
export const MAX_SPLIT = 10;

const PCT_RE = /^\d{1,3}(?:\.\d{1,5})?$/;
export const pctUnits = (pct: number | string) => Math.round(Number(pct) * SPLIT_SCALE);

/** Problems with a split (empty when valid). A missing split means 100% to the default cost center. */
export function splitProblems(raw: unknown, allowed?: (ccId: string) => boolean): string[] {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw) || !raw.length) return ['Add at least one cost center to the split.'];
    if (raw.length > MAX_SPLIT) return [`Split across at most ${MAX_SPLIT} cost centers.`];
    const out: string[] = [], seen = new Set<string>();
    let total = 0;
    for (const s of raw) {
        const ccId = String((s as SplitShare)?.ccId ?? ''), pct = (s as SplitShare)?.pct;
        if (!ccId) { out.push('Choose the cost center of every share.'); continue; }
        if (seen.has(ccId)) out.push('A cost center is listed twice in the split.');
        seen.add(ccId);
        if (allowed && !allowed(ccId)) out.push('A cost center of the split is not open for posting in this legal entity.');
        if (!PCT_RE.test(String(pct)) || !(Number(pct) > 0) || Number(pct) > 100) { out.push('Enter each share as a percentage above 0 with at most 5 decimals.'); continue; }
        total += pctUnits(pct);
    }
    if (!out.length && total !== SPLIT_TOTAL) out.push(`The split must add up to exactly 100% (now ${(total / SPLIT_SCALE).toFixed(5)}%).`);
    return [...new Set(out)];
}

/** Normalized split (validated by splitProblems first); a missing split is 100% to the default cost center. */
export function normalizeSplit(raw: unknown, defaultCcId: string): SplitShare[] {
    if (!Array.isArray(raw) || !raw.length) return [{ ccId: defaultCcId, pct: 100 }];
    return raw.map((s) => ({ ccId: String((s as SplitShare).ccId), pct: pctUnits((s as SplitShare).pct) / SPLIT_SCALE }));
}

/** Whether a split is just the default cost center at 100%. */
export const isDefaultSplit = (split: SplitShare[], defaultCcId: string) => split.length === 1 && split[0].ccId === defaultCcId && pctUnits(split[0].pct) === SPLIT_TOTAL;

/**
 * Amount per cost center, to the cent, adding up exactly to the amount: shares are rounded down and the remaining
 * cents go to the largest shares first (ties: earlier share first).
 */
export function splitAmount(amount: number, split: SplitShare[]): Array<{ ccId: string; amount: number }> {
    const cents = Math.round(amount * 100), sign = cents < 0 ? -1 : 1, abs = Math.abs(cents);
    const parts = split.map((s, i) => { const exact = (abs * pctUnits(s.pct)) / SPLIT_TOTAL; return { i, ccId: s.ccId, base: Math.floor(exact), frac: exact - Math.floor(exact) }; });
    let left = abs - parts.reduce((n, p) => n + p.base, 0);
    for (const p of [...parts].sort((a, b) => b.frac - a.frac || a.i - b.i)) { if (left <= 0) break; p.base += 1; left -= 1; }
    return parts.map((p) => ({ ccId: p.ccId, amount: (sign * p.base) / 100 }));
}
