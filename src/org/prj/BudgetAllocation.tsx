import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { SelectField } from '../../components/ui';
import { Facts, Section, money } from '../PoExtras';
import { totalOf, wholeBudget } from '../../shared/budgetReview';
import type { Home, ToFund } from './Budget';

type Obj = Record<string, unknown>;
const pct = (v: number, of: number) => (of > 0 ? Math.round((v / of) * 1000) / 10 : 0);

/** The whole budget of a project is asked for, by phase. Whoever approves gives all of it or a part. */
export default function BudgetAllocation({ h, about, data, onChange }: { h: Home; about: string; data: Obj; onChange: (m: { data: Obj; gaps: string[] }) => void }) {
    const list = h.toFund.filter((x) => !x.asked), start = Array.isArray(data.projects) ? (data.projects as Obj[]).map((x) => String(x.id)) : [String(data.id ?? about)].filter(Boolean), [ids, setIds] = useState(() => start.filter((x) => list.some((y) => y.id === x))), many = h.can.portfolio, picked = ids.flatMap((id) => list.find((x) => x.id === id) ?? []);
    useEffect(() => { onChange({ data: ids.length > 1 ? { projects: ids.map((id) => ({ id })) } : { id: ids[0] ?? '' }, gaps: [ids.length ? '' : 'Choose the project.', ids.length > 30 ? 'Choose 30 projects at most.' : ''].filter(Boolean) }); }, [ids.join()]); // eslint-disable-line react-hooks/exhaustive-deps
    return <>
        {!list.length ? <Section title='Project'><p className='text-sm text-soft'>No approved project waits for budget.</p></Section>
            : many ? <Section title={`Projects (${ids.length})`}><ul className='max-h-80 divide-y divide-line overflow-y-auto overscroll-contain'>{list.map((x) => { const on = ids.includes(x.id); return <li key={x.id}><button type='button' role='checkbox' aria-checked={on} onClick={() => setIds(on ? ids.filter((y) => y !== x.id) : [...ids, x.id])} className='flex min-h-14 w-full items-center gap-3 py-2 text-left text-sm'><span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${on ? 'border-brand bg-brand text-onbrand' : 'border-line'}`}>{on && <Check className='h-4 w-4' />}</span><span className='min-w-0 flex-1'><span className='block break-words font-semibold text-ink'>{x.name}</span><span className='block break-words text-xs text-soft'>{x.unit}</span></span><span className='shrink-0 tabular-nums text-ink'>{money(x.need, x.currency)}</span></button></li>; })}</ul></Section>
                : <Section title='Project'><SelectField label='Which project? *' value={ids[0] ?? ''} onChange={(e) => setIds(e.target.value ? [e.target.value] : [])}><option value=''>Choose</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField></Section>}
        {picked.map((p) => <Whole key={p.id} p={p} />)}
    </>;
}
function Whole({ p }: { p: ToFund }) {
    const a = wholeBudget(p.need, p.phases), all = totalOf(a);
    return <Section title={p.name}>
        <div><p className='text-xs text-muted'>Whole budget</p><p className='break-words text-2xl font-bold tabular-nums text-ink'>{money(p.need, p.currency)}</p></div>
        {p.allocated > 0 && <Facts rows={[['Approved for the project', money(p.approved, p.currency)], ['Given before', `${money(p.allocated, p.currency)}, ${pct(p.allocated, p.approved)}%`]]} />}
        <ul className='space-y-3'>{p.phases.filter((f) => a[f.id] > 0).map((f) => <li key={f.id} className='text-sm'><span className='flex justify-between gap-3'><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{f.name}</span>{f.start && f.finish && <span className='block text-xs text-soft'>{f.start} to {f.finish}</span>}</span><span className='shrink-0 text-right tabular-nums text-ink'>{money(a[f.id])}<span className='block text-xs text-soft'>{pct(a[f.id], all)}%</span></span></span><span className='mt-1 block h-2 overflow-hidden rounded-full bg-line'><span className='block h-full rounded-full bg-brand' style={{ width: `${pct(a[f.id], all)}%` }} /></span></li>)}</ul>
        <p className='text-xs text-soft'>Whoever approves can give all of it or a part, and move money between the phases.</p>
    </Section>;
}
