import { Plus, X } from 'lucide-react';
import { Field, SelectField } from '../components/ui';
import { Button } from '../admin/kit';
import { MAX_SPLIT, SPLIT_SCALE, pctUnits, splitProblems } from '../shared/costSplit';

export type SplitRow = { ccId: string; pct: string };
export type CostCenterOption = { id: string; code: string; name: string };

/** Rows of a split as sent to the server (percent numbers), or undefined for the default 100% cost center. */
export const splitBody = (rows: SplitRow[], defaultCcId: string) =>
    rows.length === 1 && rows[0].ccId === defaultCcId && pctUnits(rows[0].pct) === 100 * SPLIT_SCALE ? undefined : rows.map((r) => ({ ccId: r.ccId, pct: Number(r.pct) }));
export const splitRows = (split: Array<{ ccId: string; pct: number }> | undefined | null, defaultCcId: string): SplitRow[] =>
    split && split.length ? split.map((s) => ({ ccId: s.ccId, pct: String(s.pct) })) : [{ ccId: defaultCcId, pct: '100' }];
export const splitRowProblems = (rows: SplitRow[], allowed: CostCenterOption[]) => splitProblems(rows.map((r) => ({ ccId: r.ccId, pct: r.pct.trim() as unknown as number })), (id) => allowed.some((c) => c.id === id));

/**
 * Cost center split of a posting by percentage (up to 5 decimals, exactly 100%). The GL account is not split.
 * The first row starts as the default cost center at 100%.
 */
export default function CostSplitEditor({ rows, onChange, costCenters, defaultCcId, disabled = false }: {
    rows: SplitRow[]; onChange: (rows: SplitRow[]) => void; costCenters: CostCenterOption[]; defaultCcId: string; disabled?: boolean;
}) {
    const problems = splitRowProblems(rows, costCenters);
    const total = rows.reduce((n, r) => n + (Number.isFinite(Number(r.pct)) ? pctUnits(r.pct) : 0), 0) / SPLIT_SCALE;
    const set = (i: number, patch: Partial<SplitRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    const remaining = Math.max(0, Math.round((100 - total) * SPLIT_SCALE) / SPLIT_SCALE);
    return (
        <div className="space-y-2" aria-label="Cost center split">
            {rows.map((r, i) => (
                <div key={i} className="flex items-end gap-2">
                    <div className="min-w-0 flex-1">
                        <SelectField id={'split-cc-' + i} label={rows.length === 1 ? 'Cost center' : 'Cost center ' + (i + 1)} value={r.ccId} disabled={disabled} onChange={(e) => set(i, { ccId: e.target.value })}>
                            <option value="">Choose</option>
                            {costCenters.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}{c.id === defaultCcId ? ' (work order)' : ''}</option>)}
                        </SelectField>
                    </div>
                    <div className="w-28 shrink-0">
                        <Field label="%" inputMode="decimal" value={r.pct} disabled={disabled} onChange={(e) => set(i, { pct: e.target.value.replace(',', '.').slice(0, 9) })} />
                    </div>
                    {rows.length > 1 && !disabled && <button type="button" aria-label={'Remove cost center ' + (i + 1)} onClick={() => onChange(rows.filter((_, j) => j !== i))} className="mb-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line"><X size={16} /></button>}
                </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={'tabular-nums ' + (Math.abs(total - 100) < 1e-9 ? 'text-emerald-700' : 'text-amber-700')}>Total {total.toFixed(5)}%</span>
                {!disabled && rows.length < MAX_SPLIT && <Button variant="secondary" onClick={() => onChange([...rows, { ccId: '', pct: remaining ? String(remaining) : '' }])}><Plus size={14} />Split to another cost center</Button>}
            </div>
            {problems.length > 0 && <p role="alert" className="text-xs text-red-600">{problems.join(' ')}</p>}
        </div>
    );
}
