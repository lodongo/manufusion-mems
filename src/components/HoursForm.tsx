import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField } from './ui';
import { Badge, Button } from '../admin/kit';
import { CLASS_LABEL, UNIT_LABEL, type HourClass, type Priced, type Terms } from '../shared/serviceRates';

// Hours, other costs and materials of a service job. Used by the supplier on its secure page and by our supervisors,
// with the same check of the value before anything is sent. The server works everything out again.

export interface Entry { time: Array<{ date: string; person: string; rate: string; start: string; end: string; breakMin: string }>; other: Array<{ rate: string; date: string; quantity: string }>; materials: Array<{ name: string; cost: string }> }
export const emptyEntry = (t: Terms): Entry => ({ time: t.rates.some((r) => r.unit === 'hour') ? [{ date: '', person: '', rate: t.rates.find((r) => r.unit === 'hour')!.code, start: '', end: '', breakMin: '0' }] : [], other: [], materials: [] });
export const entryFrom = (raw: Record<string, unknown>): Entry => { const l = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as Array<Record<string, unknown>>) : []).map((x) => Object.fromEntries(Object.entries(x).map(([a, b]) => [a, String(b ?? '')]))); return { time: l('time'), other: l('other'), materials: l('materials') } as unknown as Entry; };
export const entryGaps = (e: Entry): string[] => [
    !e.time.length && !e.other.length && !e.materials.length ? 'Hours or costs' : '',
    e.time.some((t) => !t.date || t.person.trim().length < 3 || !t.start || !t.end || !t.rate) ? 'Person, date, start and end of every row' : '',
    e.other.some((t) => !t.date || !(Number(t.quantity) > 0) || !t.rate) ? 'Date and quantity of every other cost' : '',
    e.materials.some((t) => t.name.trim().length < 2 || !(Number(t.cost) > 0)) ? 'Name and cost of every material' : '',
].filter(Boolean);
const num = (v: string) => v.replace(/[^\d.]/g, '');
export const hoursText = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })} h`;

const box = 'space-y-2 rounded-xl border border-line p-3';
export default function HoursForm({ terms, value, onChange, today, first = '' }: { terms: Terms; value: Entry; onChange: (e: Entry) => void; today: string; first?: string }) {
    const hourly = terms.rates.filter((r) => r.unit === 'hour'), others = terms.rates.filter((r) => r.unit !== 'hour');
    const put = <K extends keyof Entry>(k: K, i: number, p: Partial<Entry[K][number]>) => onChange({ ...value, [k]: value[k].map((x, n) => (n === i ? { ...x, ...p } : x)) });
    const drop = (k: keyof Entry, i: number) => onChange({ ...value, [k]: value[k].filter((_x, n) => n !== i) });
    const bin = (k: keyof Entry, i: number, what: string) => <button type='button' aria-label={`Remove ${what} ${i + 1}`} onClick={() => drop(k, i)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft active:bg-page'><Trash2 className='h-4 w-4' /></button>;
    const last = value.time.at(-1);
    return (
        <div className='space-y-3'>
            {value.time.map((t, i) => (
                <div key={i} className={box}>
                    <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><Field label='Person *' value={t.person} maxLength={80} autoComplete='off' onChange={(e) => put('time', i, { person: e.target.value })} /></div>{bin('time', i, 'hours')}</div>
                    <div className='grid grid-cols-2 gap-2'>
                        <Field label='Date *' type='date' min={first || undefined} max={today} value={t.date} onChange={(e) => put('time', i, { date: e.target.value })} />
                        <SelectField label='Paid as *' value={t.rate} onChange={(e) => put('time', i, { rate: e.target.value })}>{hourly.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</SelectField>
                    </div>
                    <div className='grid grid-cols-2 gap-2 sm:grid-cols-3'>
                        <Field label='Start *' type='time' value={t.start} onChange={(e) => put('time', i, { start: e.target.value })} />
                        <Field label='End *' type='time' value={t.end} onChange={(e) => put('time', i, { end: e.target.value })} />
                        <Field label='Break, min' inputMode='numeric' value={t.breakMin} onChange={(e) => put('time', i, { breakMin: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
                    </div>
                    {t.start && t.end && t.end < t.start && <p className='text-xs text-muted'>Ends the next day.</p>}
                </div>
            ))}
            {value.other.map((t, i) => { const r = others.find((x) => x.code === t.rate); return (
                <div key={i} className={box}>
                    <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><SelectField label='Other cost *' value={t.rate} onChange={(e) => put('other', i, { rate: e.target.value })}>{others.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</SelectField></div>{bin('other', i, 'cost')}</div>
                    <div className='grid grid-cols-2 gap-2'><Field label='Date *' type='date' min={first || undefined} max={today} value={t.date} onChange={(e) => put('other', i, { date: e.target.value })} /><Field label={`${r ? UNIT_LABEL[r.unit] : 'Quantity'} *`} inputMode='decimal' value={t.quantity} onChange={(e) => put('other', i, { quantity: num(e.target.value) })} /></div>
                </div>
            ); })}
            {value.materials.map((t, i) => (
                <div key={i} className={box}>
                    <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><Field label='Material *' value={t.name} maxLength={120} onChange={(e) => put('materials', i, { name: e.target.value })} /></div>{bin('materials', i, 'material')}</div>
                    <Field label={`Cost in ${terms.currency} *`} hint={terms.materialPct ? `${terms.materialPct}% is added as agreed` : undefined} inputMode='decimal' value={t.cost} onChange={(e) => put('materials', i, { cost: num(e.target.value) })} />
                </div>
            ))}
            <div className='flex flex-wrap gap-2'>
                {hourly.length > 0 && <Button variant='secondary' disabled={value.time.length >= 60} onClick={() => onChange({ ...value, time: [...value.time, { date: last?.date ?? '', person: '', rate: last?.rate ?? hourly[0].code, start: last?.start ?? '', end: last?.end ?? '', breakMin: last?.breakMin ?? '0' }] })}><Plus className='h-4 w-4' /> Person</Button>}
                {others.length > 0 && <Button variant='secondary' disabled={value.other.length >= 40} onClick={() => onChange({ ...value, other: [...value.other, { rate: others[0].code, date: last?.date ?? '', quantity: '1' }] })}><Plus className='h-4 w-4' /> Other cost</Button>}
                <Button variant='secondary' disabled={value.materials.length >= 40} onClick={() => onChange({ ...value, materials: [...value.materials, { name: '', cost: '' }] })}><Plus className='h-4 w-4' /> Material</Button>
            </div>
        </div>
    );
}

/** How the value came about: every person with the split of normal, overtime and double overtime. */
export function PricedView({ p, terms, claimed }: { p: Priced; terms: Terms | null; claimed?: number }) {
    const cur = terms?.currency ?? '', name = (code: string) => terms?.rates.find((r) => r.code === code)?.name ?? '', m = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const Row = ({ a, b, v }: { a: string; b: string; v: number }) => <li className='flex items-start justify-between gap-3 py-2 text-sm'><span className='min-w-0'><span className='block break-words text-ink'>{a}</span><span className='block text-xs text-muted'>{b}</span></span><span className='shrink-0 tabular-nums'>{m(v)}</span></li>;
    return (
        <div className='rounded-xl border border-line px-3'>
            <ul className='divide-y divide-line'>
                {p.time.map((t, i) => <Row key={`t${i}`} a={`${t.person}, ${name(t.rate)}`} b={`${t.date} ${t.start} to ${t.end}${t.breakMin ? `, ${t.breakMin} min break` : ''} · ${(Object.keys(CLASS_LABEL) as HourClass[]).filter((c) => t.minutes[c]).map((c) => `${CLASS_LABEL[c]} ${hoursText(t.minutes[c] / 60)}`).join(', ')}${t.paid > t.minutes.normal + t.minutes.overtime + t.minutes.double ? `, least ${hoursText(t.paid / 60)} paid` : ''}`} v={t.amount} />)}
                {p.other.map((t, i) => <Row key={`o${i}`} a={name(t.rate)} b={`${t.date}, ${t.quantity}`} v={t.amount} />)}
                {p.materials.map((t, i) => <Row key={`m${i}`} a={t.name} b={`Cost ${m(t.cost)}`} v={t.amount} />)}
            </ul>
            <div className='flex justify-between border-t border-line py-2 text-sm font-semibold'><span>Total {cur}{p.totalHours > 0 && <span className='font-normal text-muted'> · {hoursText(p.totalHours)}</span>}</span><span className='tabular-nums'>{m(p.total)}</span></div>
            {claimed !== undefined && claimed > p.total + 0.005 && <p className='pb-2 text-xs text-muted'>Claimed {m(claimed)}</p>}
        </div>
    );
}

export interface LevelView { key: string; target: number; actual: number; state: 'met' | 'missed' | 'running' }
const LV: Record<string, string> = { respond: 'Respond', arrive: 'Arrive', finish: 'Finish' };
export const LevelChips = ({ levels, excused = false }: { levels: LevelView[]; excused?: boolean }) => <div className='flex flex-wrap gap-1'>{levels.map((l) => <Badge key={l.key} tone={l.state === 'met' ? 'brand' : l.state === 'running' ? 'muted' : excused ? 'warn' : 'danger'}>{LV[l.key]} {Math.round(l.actual * 10) / 10} of {l.target} h{l.state === 'missed' ? (excused ? ', excused' : ', missed') : ''}</Badge>)}</div>;

/** Entry, check of the value, then sending. `preview` and `send` differ between the supplier page and our own screens. */
export function HoursSheet({ terms, today, first, preview, send, busy, extra, extraGaps = [], start, sendLabel = 'Send for confirmation' }: { terms: Terms; today: string; first?: string; preview: (e: Entry) => Promise<Priced>; send: (e: Entry) => Promise<void>; busy: boolean; extra?: React.ReactNode; extraGaps?: string[]; start?: Entry; sendLabel?: string }) {
    const [entry, setEntry] = useState<Entry>(start ?? emptyEntry(terms)), [priced, setPriced] = useState<Priced | null>(null), [problem, setProblem] = useState(''), [working, setWorking] = useState(false);
    const gaps = [...entryGaps(entry), ...extraGaps], run = async (fn: () => Promise<void>) => { setWorking(true); setProblem(''); try { await fn(); } catch (e) { setProblem(e instanceof Error ? e.message : 'Try again.'); } finally { setWorking(false); } };
    return (
        <div className='space-y-3'>
            {priced ? <PricedView p={priced} terms={terms} /> : <HoursForm terms={terms} value={entry} onChange={setEntry} today={today} first={first} />}
            {extra}
            {problem && <Alert tone='error'>{problem}</Alert>}
            {gaps.length > 0 && <p className='text-xs text-soft'>Still needed: {gaps.join('; ')}</p>}
            <div className='flex gap-2'>
                {priced ? <><Button className='flex-1' busy={working || busy} disabled={!!gaps.length} onClick={() => void run(() => send(entry))}>{sendLabel}</Button><Button variant='secondary' disabled={working} onClick={() => setPriced(null)}>Change</Button></> : <Button className='flex-1' busy={working} disabled={entryGaps(entry).length > 0} onClick={() => void run(async () => setPriced(await preview(entry)))}>Check the value</Button>}
            </div>
        </div>
    );
}
