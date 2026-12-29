import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Field } from '../../components/ui';
import { Button } from '../../admin/kit';
import Sheet from '../../components/Sheet';
import { Section } from '../PoExtras';
import { money } from './moneyView';
import { scoreInk } from '../../shared/score';
import { addDays, days, shareOut, type RoughPhase } from '../../shared/projectPlan';

// The rough phases of a business case: name, dates and share of the money. The project manager completes them later.

const dec = (v: string) => Number(v.replace(/[^\d.]/g, '')) || 0;
export const phaseDay = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
export default function RoughPhases({ value, start, finish, total, currency, onChange }: { value: RoughPhase[]; start: string; finish: string; total: number; currency: string; onChange?: (v: RoughPhase[]) => void }) {
    const [at, setAt] = useState<number | null>(null), sum = Math.round(value.reduce((s, x) => s + x.pct, 0) * 100) / 100;
    const last = value[value.length - 1], [fresh, setFresh] = useState<RoughPhase | null>(null), next = last?.finish ? addDays(last.finish, 1) : start, add = () => setFresh({ name: `Phase ${value.length + 1}`, start: next > finish ? '' : next, finish, pct: value.length ? 0 : 100 });
    if (!onChange) return value.length ? <Section title={`Phases (${value.length})`}><ul className='divide-y divide-line'>{value.map((x, i) => <li key={i} className='flex justify-between gap-3 py-2 text-sm'><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{x.name}</span><span className='block text-xs text-soft'>{phaseDay(x.start)} to {phaseDay(x.finish)}</span></span><span className='shrink-0 text-right tabular-nums text-ink'>{money(Math.round((total * x.pct) / 100), currency)}<span className='block text-xs text-soft'>{x.pct}%</span></span></li>)}</ul></Section> : null;
    return <Section title='Phases' right={value.length ? <span className={`text-sm font-semibold ${sum === 100 ? 'text-brand' : 'text-danger'}`}>{sum}%</span> : undefined}>
        {!value.length && <p className='text-sm text-soft'>The whole project is one phase until you add more.</p>}
        <ul className='divide-y divide-line'>{value.map((x, i) => <li key={i}><button type='button' onClick={() => setAt(i)} className='flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left text-sm'><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{x.name || 'New phase'}</span><span className='block text-xs text-soft'>{x.start && x.finish ? `${phaseDay(x.start)} to ${phaseDay(x.finish)}` : 'No dates yet'}</span></span><span className='shrink-0 text-right tabular-nums text-ink'>{money(Math.round((total * x.pct) / 100), currency)}<span className='block text-xs text-soft'>{x.pct}%</span></span></button></li>)}</ul>
        {value.length > 0 && sum !== 100 && <div className='space-y-2 rounded-xl border border-line p-3'><p className='text-sm text-ink'>The phases share {money(total, currency)}. Now they take {sum}% of it.</p><Button className='w-full' variant='secondary' onClick={() => onChange(repair(value))}>Make it 100%</Button></div>}
        <div className='flex flex-wrap gap-2'>{value.length < 12 && <Button className='flex-1' variant='secondary' disabled={!start || !finish} onClick={add}><Plus className='h-4 w-4' /> Phase</Button>}</div>
        {at !== null && value[at] && <PhaseSheet list={value} at={at} start={start} finish={finish} total={total} currency={currency} onClose={() => setAt(null)} onDone={(l) => { onChange(l); setAt(null); }} />}
        {fresh && <PhaseSheet list={[...value, fresh]} at={value.length} start={start} finish={finish} total={total} currency={currency} onClose={() => setFresh(null)} onDone={(l) => { onChange(l); setFresh(null); }} />}
    </Section>;
}
/** The later phases keep their share and the biggest takes the rest. When nothing is left for it, all shrink in proportion. */
const repair = (l: RoughPhase[]): RoughPhase[] => { const big = l.reduce((b, x, i) => (x.pct > l[b].pct ? i : b), 0), rest = Math.round((100 - l.reduce((s, x, i) => s + (i === big ? 0 : x.pct), 0)) * 100) / 100; return rest > 0 ? l.map((x, i) => (i === big ? { ...x, pct: rest } : x)) : shareOut(l); };
/** One phase. Its share comes out of the same total, so the others are shown beside it and always make 100% together. */
function PhaseSheet({ list, at, start, finish, total, currency, onClose, onDone }: { list: RoughPhase[]; at: number; start: string; finish: string; total: number; currency: string; onClose: () => void; onDone: (l: RoughPhase[]) => void }) {
    const x = list[at], many = list.length > 1, [f, setF] = useState(x), [tried, setTried] = useState(false), [pct, setPct] = useState<string[]>(() => list.map((y) => (y.pct ? String(y.pct) : ''))), [own, setOwn] = useState(false), put = (y: Partial<RoughPhase>) => setF({ ...f, ...y });
    const sum = Math.round(pct.reduce((s, v) => s + dec(v), 0) * 100) / 100, amount = (v: string) => money(Math.round((total * dec(v)) / 100), currency), clean = (v: string) => v.replace(/[^\d.]/g, '');
    // Until someone types a share of the others, they follow this one.
    const share = (v: string) => { const mine = Math.min(100, dec(v)); setPct(own ? pct.map((y, i) => (i === at ? v : y)) : shareOut(list, at, mine).map((y, i) => (i === at ? v : String(y.pct)))); };
    const gap = f.name.trim().length < 3 ? 'Enter a name.' : !f.start || !f.finish || f.finish < f.start || f.start < start || f.finish > finish ? 'Keep the dates inside the project.' : !many ? '' : pct.some((v) => !(dec(v) > 0)) ? 'Every phase needs a share of the money.' : sum !== 100 ? `The phases must make 100%, now ${sum}%.` : '';
    return <Sheet title={x.name || 'New phase'} onClose={onClose} footer={<div className='w-full space-y-2'>{tried && gap && <p role='alert' className='text-sm text-danger'>{gap}</p>}<div className='flex gap-2'><Button variant='danger' aria-label='Remove this phase' onClick={() => { const rest = list.filter((_, i) => i !== at); onDone(rest.length ? shareOut(rest) : []); }}><Trash2 className='h-4 w-4' /></Button><Button className='flex-1' onClick={() => (gap ? setTried(true) : onDone(list.map((y, i) => ({ ...(i === at ? f : y), pct: many ? dec(pct[i]) : 100 }))))}>Apply</Button></div></div>}>
        <Field label='Name *' value={f.name} maxLength={90} onChange={(e) => put({ name: e.target.value })} />
        <div className='grid grid-cols-2 gap-3'><Field label='Start *' type='date' min={start} max={finish} value={f.start} onChange={(e) => put({ start: e.target.value })} /><Field label='Days' inputMode='numeric' disabled={!f.start} value={f.start && f.finish ? String(days(f.start, f.finish)) : ''} onChange={(e) => { const v = Math.min(7300, Math.round(dec(e.target.value))); put({ finish: v ? addDays(f.start, v - 1) : '' }); }} /></div><Field label='End *' type='date' min={f.start || start} max={finish} value={f.finish} onChange={(e) => put({ finish: e.target.value })} />
        {many ? <div className='space-y-3 rounded-xl border border-line p-3'><p className='text-sm font-semibold text-ink'>Split of {money(total, currency)}</p>
            <Field label={`${f.name || 'This phase'}, % *`} inputMode='decimal' value={pct[at]} hint={amount(pct[at])} onChange={(e) => share(clean(e.target.value))} />
            {list.map((y, i) => (i === at ? null : <Field key={i} label={`${y.name}, %`} inputMode='decimal' value={pct[i]} hint={amount(pct[i])} onChange={(e) => { setOwn(true); setPct(pct.map((v, k) => (k === i ? clean(e.target.value) : v))); }} />))}
            <p className='text-sm font-semibold tabular-nums' style={{ color: scoreInk(sum > 100 ? 0 : sum) }}>{sum}% of 100%, {money(Math.round((total * sum) / 100), currency)}</p></div> : <p className='text-sm text-soft'>One phase carries all of {money(total, currency)}.</p>}
    </Sheet>;
}
