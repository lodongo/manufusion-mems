import { useState } from 'react';
import { Plus, Split, Trash2 } from 'lucide-react';
import { Field } from '../../components/ui';
import { Button } from '../../admin/kit';
import Sheet from '../../components/Sheet';
import { Section, money } from '../PoExtras';
import { ListPick } from './Items';
import { entryOf, type Lists } from '../../shared/projectItems';
import { addDays, days, phasesByYear, type RoughPhase } from '../../shared/projectPlan';

// The rough phases of a business case: why, when and which share of the money. The project manager completes them later.

const dec = (v: string) => Number(v.replace(/[^\d.]/g, '')) || 0;
export const phaseDay = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
export default function RoughPhases({ lists, value, start, finish, total, currency, startMonth, onChange }: { lists: Lists; value: RoughPhase[]; start: string; finish: string; total: number; currency: string; startMonth: number; onChange?: (v: RoughPhase[]) => void }) {
    const [at, setAt] = useState<number | null>(null), sum = Math.round(value.reduce((s, x) => s + x.pct, 0) * 100) / 100, yearly = lists.reasons.find((e) => e.category && e.active && e.attrs.by === 'year'), years = yearly ? phasesByYear(start, finish, startMonth, yearly.code, (fy) => (startMonth === 1 ? String(fy) : `${fy}/${String(fy + 1).slice(-2)}`)) : [];
    const last = value[value.length - 1], add = () => { onChange!([...value, { reason: '', name: '', start: last?.finish ? addDays(last.finish, 1) : start, finish: finish, pct: Math.max(0, Math.round((100 - sum) * 100) / 100) }]); setAt(value.length); };
    if (!onChange) return value.length ? <Section title={`Phases (${value.length})`}><ul className='divide-y divide-line'>{value.map((x, i) => <li key={i} className='flex justify-between gap-3 py-2 text-sm'><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{x.name}</span><span className='block text-xs text-soft'>{entryOf(lists.reasons, x.reason)?.name}, {phaseDay(x.start)} to {phaseDay(x.finish)}</span></span><span className='shrink-0 text-right tabular-nums text-ink'>{money(Math.round((total * x.pct) / 100), currency)}<span className='block text-xs text-soft'>{x.pct}%</span></span></li>)}</ul></Section> : null;
    return <Section title='Phases' right={value.length ? <span className={`text-sm font-semibold ${sum === 100 ? 'text-brand' : 'text-danger'}`}>{sum}%</span> : undefined}>
        {!value.length && <p className='text-sm text-soft'>One phase for the whole project. Divide it when the money, the place or the work comes in parts.</p>}
        <ul className='divide-y divide-line'>{value.map((x, i) => <li key={i}><button type='button' onClick={() => setAt(i)} className='flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left text-sm'><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{x.name || 'New phase'}</span><span className='block text-xs text-soft'>{x.start && x.finish ? `${phaseDay(x.start)} to ${phaseDay(x.finish)}` : 'No dates yet'}</span></span><span className='shrink-0 text-right tabular-nums text-ink'>{money(Math.round((total * x.pct) / 100), currency)}<span className='block text-xs text-soft'>{x.pct}%</span></span></button></li>)}</ul>
        <div className='flex flex-wrap gap-2'>{value.length < 12 && <Button className='flex-1' variant='secondary' disabled={!start || !finish} onClick={add}><Plus className='h-4 w-4' /> Phase</Button>}{years.length > 1 && !value.length && <Button className='flex-1' variant='secondary' onClick={() => onChange(years)}><Split className='h-4 w-4' /> One for each budget year</Button>}</div>
        {at !== null && value[at] && <PhaseSheet lists={lists} x={value[at]} start={start} finish={finish} total={total} currency={currency} onClose={() => setAt(null)} onDone={(x) => { onChange(x ? value.map((y, i) => (i === at ? x : y)) : value.filter((_, i) => i !== at)); setAt(null); }} />}
    </Section>;
}
function PhaseSheet({ lists, x, start, finish, total, currency, onClose, onDone }: { lists: Lists; x: RoughPhase; start: string; finish: string; total: number; currency: string; onClose: () => void; onDone: (x: RoughPhase | null) => void }) {
    const [f, setF] = useState(x), [cat, setCat] = useState(entryOf(lists.reasons, x.reason)?.category ?? ''), [tried, setTried] = useState(false), [pct, setPct] = useState(String(x.pct || '')), put = (y: Partial<RoughPhase>) => setF({ ...f, ...y }), gap = !f.reason ? 'Choose the reason.' : f.name.trim().length < 3 ? 'Enter a name.' : !f.start || !f.finish || f.finish < f.start || f.start < start || f.finish > finish ? 'Keep the dates inside the project.' : !(f.pct > 0) ? 'Enter its share of the money.' : '';
    return <Sheet title={x.name || 'New phase'} onClose={onClose} footer={<div className='w-full space-y-2'>{tried && gap && <p role='alert' className='text-sm text-danger'>{gap}</p>}<div className='flex gap-2'><Button variant='danger' aria-label='Remove this phase' onClick={() => onDone(null)}><Trash2 className='h-4 w-4' /></Button><Button className='flex-1' onClick={() => (gap ? setTried(true) : onDone(f))}>Apply</Button></div></div>}>
        <ListPick names={['Reason group *', 'Reason *']} list={lists.reasons} category={cat} code={f.reason} onChange={(c, code) => { setCat(c); const was = entryOf(lists.reasons, f.reason)?.name ?? ''; put({ reason: code, name: !f.name || f.name === was ? entryOf(lists.reasons, code)?.name ?? '' : f.name }); }} />
        <Field label='Name *' value={f.name} maxLength={90} onChange={(e) => put({ name: e.target.value })} />
        <div className='grid grid-cols-2 gap-3'><Field label='Start *' type='date' min={start} max={finish} value={f.start} onChange={(e) => put({ start: e.target.value })} /><Field label='Days' inputMode='numeric' disabled={!f.start} value={f.start && f.finish ? String(days(f.start, f.finish)) : ''} onChange={(e) => { const v = Math.min(7300, Math.round(dec(e.target.value))); put({ finish: v ? addDays(f.start, v - 1) : '' }); }} /></div><Field label='End *' type='date' min={f.start || start} max={finish} value={f.finish} onChange={(e) => put({ finish: e.target.value })} />
        <Field label='Share of the money, % *' inputMode='decimal' value={pct} hint={`About ${money(Math.round((total * f.pct) / 100), currency)}`} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ''); setPct(v); put({ pct: Math.min(100, dec(v)) }); }} />
    </Sheet>;
}
