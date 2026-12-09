/**
 * Confirmation of a stores issue voucher posting: the planner confirms the cost center, the GL account of each line
 * and the amount the issue will post; the server recomputes them and refuses a confirmation that no longer matches.
 */
export type PostingLine = { key: string; expenseGlCode: string; value: number };
export type ComputedPosting = { finance: string; currency: string; costCenter: { id: string; code: string }; total: number; lines: PostingLine[] };
export type ConfirmedPosting = { costCenterId: string; total: number; lines: Array<{ key: string; expenseGlCode: string }> };

const num = (v: unknown) => (typeof v === 'number' ? v : Number(v));

export function postingDifferences(confirmed: unknown, computed: ComputedPosting): string[] {
    const c = (confirmed && typeof confirmed === 'object' ? confirmed : null) as Partial<ConfirmedPosting> | null;
    if (!c) return ['Confirm the cost center, GL account and amount of this issue.'];
    const out: string[] = [];
    if (String(c.costCenterId || '') !== computed.costCenter.id) out.push(`The cost center is now ${computed.costCenter.code || computed.costCenter.id}.`);
    const lines = Array.isArray(c.lines) ? c.lines : [];
    for (const l of computed.lines) {
        const mine = lines.find((x) => x && String(x.key) === l.key);
        if (!mine) { out.push('Confirm the GL account of every line.'); break; }
        if (String(mine.expenseGlCode || '') !== l.expenseGlCode) out.push(`A GL account is now ${l.expenseGlCode || 'not mapped'}.`);
    }
    if (!Number.isFinite(num(c.total)) || Math.abs(num(c.total) - computed.total) > 0.005) out.push(`The amount is now ${computed.currency} ${computed.total.toFixed(2)}.`);
    return out;
}

/** GL accounts that changed since confirmation, for the lines being issued (stores re-checks before posting). */
export function changedAccounts(confirmed: Array<{ key: string; expenseGlCode: string }>, current: Array<{ key: string; expenseGlCode: string }>): string[] {
    return current.filter((l) => { const c = confirmed.find((x) => x.key === l.key); return !!c && c.expenseGlCode !== l.expenseGlCode; })
        .map((l) => `${confirmed.find((x) => x.key === l.key)!.expenseGlCode || '—'} → ${l.expenseGlCode || 'not mapped'}`);
}
