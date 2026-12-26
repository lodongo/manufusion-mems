import { useMemo, useState } from 'react';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { Field, SelectField } from '../../components/ui';
import { Button, TextArea } from '../../admin/kit';
import { BENEFIT, usable, type Benefit, type HNode, type Reference } from './types';

// Cost center picker that starts at the highest organization level the person can view and drills down
// (legal entity › site › department › cost center); and the benefit-points editor.

const LEVEL: Record<string, string> = { legal_entity: 'Legal entity', site: 'Site', department: 'Department', cost_center: 'Cost center' };

export function CostCenterPicker({ nodes, value, onChange, label = 'Cost center' }: { nodes: HNode[]; value: string; onChange: (id: string) => void; label?: string }) {
    const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
    const pathTo = (id: string) => { const out: HNode[] = []; let n = byId.get(id); while (n) { out.unshift(n); n = byId.get(n.parentId); } return out; };
    const [open, setOpen] = useState(!value);
    /** A level with one way down opens by itself, so that people only tap where there is a choice. */
    const down = (path: HNode[]) => { const out = [...path]; for (let i = 0; i < 20; i++) { const next = nodes.filter((n) => n.parentId === (out[out.length - 1]?.id ?? '')); if (next.length !== 1 || !nodes.some((n) => n.parentId === next[0].id)) break; out.push(next[0]); } return out; };
    const [trail, setTrail] = useState<HNode[]>(() => (value ? pathTo(value).slice(0, -1) : down([])));
    const parent = trail[trail.length - 1]?.id ?? '';
    const children = nodes.filter((n) => n.parentId === parent);
    const chosen = value ? byId.get(value) : undefined;
    const hasChildren = (id: string) => nodes.some((n) => n.parentId === id);
    const pick = (id: string) => { onChange(id); setOpen(false); };
    // Closed: one compact line with the chosen cost center and its path; the list is never left hanging open.
    if (!open) return <div className='space-y-1'>
        <p className='text-sm font-medium text-ink'>{label}</p>
        <button type='button' onClick={() => { setTrail(value ? pathTo(value).slice(0, -1) : []); setOpen(true); }} aria-label={`${label}: ${chosen ? `${chosen.code} ${chosen.name}` : 'choose'}. Change`}
            className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-left'>
            <span className='min-w-0 flex-1'>
                {chosen ? <><span className='block truncate text-sm text-ink'><b className='font-mono text-xs'>{chosen.code}</b> · {chosen.name}</span>
                    <span className='block truncate text-[11px] text-muted'>{pathTo(chosen.id).slice(0, -1).map((x) => x.code).join(' › ')}</span></>
                    : <span className='text-sm text-muted'>Choose…</span>}
            </span>
            <span className='shrink-0 text-xs font-semibold text-brand'>Change</span>
        </button>
    </div>;
    return <div className='space-y-2 rounded-xl border border-line p-2'>
        <div className='flex items-center justify-between gap-2'>
            <p className='text-sm font-medium text-ink'>{label}</p>
            {chosen && <button type='button' onClick={() => setOpen(false)} className='min-h-11 rounded-lg px-2 text-xs font-semibold text-brand'>Keep {chosen.code}</button>}
        </div>
        <nav aria-label='Organization level' className='flex items-center gap-1 overflow-x-auto overscroll-x-contain whitespace-nowrap text-xs'>
            <button type='button' onClick={() => setTrail([])} className='min-h-11 shrink-0 rounded-lg px-2 font-semibold text-brand'>Top</button>
            {trail.map((t, i) => <span key={t.id} className='flex shrink-0 items-center gap-1'><ChevronRight aria-hidden className='h-3 w-3 text-muted' />
                <button type='button' onClick={() => setTrail(trail.slice(0, i + 1))} className='min-h-11 rounded-lg px-2 font-semibold text-brand'>{t.code}</button></span>)}
        </nav>
        <ul className='max-h-56 space-y-1 overflow-y-auto overscroll-contain' aria-label='Choose a level'>
            {children.length === 0 && <li className='p-2 text-sm text-muted'>Nothing below this level in your view.</li>}
            {children.map((n) => <li key={n.id}>
                {n.level === 'cost_center'
                    ? <button type='button' disabled={!n.selectable} onClick={() => pick(n.id)} className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm ${value === n.id ? 'bg-brand text-onbrand' : 'text-ink hover:bg-page'} disabled:opacity-50`}>
                        <span className='font-mono text-xs'>{n.code}</span><span className='min-w-0 flex-1 truncate'>{n.name}</span>{!n.selectable && <span className='text-[10px]'>view only</span>}
                    </button>
                    : <button type='button' onClick={() => setTrail(down([...trail, n]))} disabled={!hasChildren(n.id)} className='flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-sm text-ink hover:bg-page disabled:opacity-50'>
                        <span className='text-[10px] uppercase text-muted'>{LEVEL[n.level] ?? n.level.replace(/_/g, ' ')}</span><span className='font-mono text-xs'>{n.code}</span><span className='min-w-0 flex-1 truncate'>{n.name}</span><ChevronRight aria-hidden className='h-4 w-4 text-muted' />
                    </button>}
            </li>)}
        </ul>
    </div>;
}

export type BenefitDraft = { code?: string; type: string; description: string; measure: string; baseline: string; target: string; unit: string; dueDate: string; locked?: boolean; status?: string };
export const toDraft = (b: Benefit): BenefitDraft => ({ code: b.code, type: b.type, description: b.description, measure: b.measure, baseline: b.baseline === null ? '' : String(b.baseline), target: b.target === null ? '' : String(b.target), unit: b.unit, dueDate: b.dueDate, locked: b.status !== BENEFIT.claimed, status: b.status });
export const fromDraft = (b: BenefitDraft) => ({ code: b.code ?? '', type: b.type, description: b.description.trim(), measure: b.measure.trim(), baseline: b.baseline, target: b.target, unit: b.unit.trim(), dueDate: b.dueDate });
export const blankBenefit = (): BenefitDraft => ({ type: '', description: '', measure: '', baseline: '', target: '', unit: '', dueDate: '' });
export const benefitProblems = (list: BenefitDraft[]) => {
    if (!list.length) return ['at least one benefit point'];
    return list.flatMap((b, i) => b.locked ? [] : [!b.type && `benefit ${i + 1} type`, b.description.trim().length < 10 && `benefit ${i + 1} description (10+ characters)`].filter(Boolean) as string[]);
};

export function BenefitsEditor({ refData, value, onChange }: { refData: Reference; value: BenefitDraft[]; onChange: (v: BenefitDraft[]) => void }) {
    const set = (i: number, k: keyof BenefitDraft, v: string) => onChange(value.map((b, j) => (j === i ? { ...b, [k]: v } : b)));
    return <div className='space-y-2'>
        {value.map((b, i) => <div key={b.code ?? 'new' + i} className={`space-y-2 rounded-lg border p-2 ${b.locked ? 'border-brand/50 bg-brand/5' : 'border-line'}`}>
            <div className='flex items-center justify-between'>
                <span className='text-xs font-semibold text-ink'>{b.code ?? `New point ${i + 1}`}{b.locked ? ' · assessed, locked' : ''}</span>
                {!b.locked && <button type='button' aria-label={`Remove benefit point ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button>}
            </div>
            <SelectField id={`ben-type-${i}`} label='Benefit type' value={b.type} disabled={b.locked} onChange={(e) => set(i, 'type', e.target.value)}>
                <option value=''>Choose…</option>{usable(refData.lists.projectBenefits).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
            </SelectField>
            <TextArea id={`ben-desc-${i}`} label='Benefit point' rows={2} maxLength={400} value={b.description} disabled={b.locked} onChange={(e) => set(i, 'description', e.target.value)} />
            <Field id={`ben-measure-${i}`} label='How it will be measured (optional)' maxLength={120} value={b.measure} disabled={b.locked} onChange={(e) => set(i, 'measure', e.target.value)} />
            <div className='grid grid-cols-3 gap-2'>
                <Field id={`ben-base-${i}`} label='Today' type='number' inputMode='decimal' value={b.baseline} disabled={b.locked} onChange={(e) => set(i, 'baseline', e.target.value)} />
                <Field id={`ben-target-${i}`} label='Target' type='number' inputMode='decimal' value={b.target} disabled={b.locked} onChange={(e) => set(i, 'target', e.target.value)} />
                <Field id={`ben-unit-${i}`} label='Unit' maxLength={20} value={b.unit} disabled={b.locked} onChange={(e) => set(i, 'unit', e.target.value)} />
            </div>
            <Field id={`ben-due-${i}`} label='Verify by (optional)' type='date' value={b.dueDate} disabled={b.locked} onChange={(e) => set(i, 'dueDate', e.target.value)} />
        </div>)}
        {value.length < 20 && <Button variant='secondary' onClick={() => onChange([...value, blankBenefit()])}><Plus className='h-4 w-4' />Add benefit point</Button>}
    </div>;
}
