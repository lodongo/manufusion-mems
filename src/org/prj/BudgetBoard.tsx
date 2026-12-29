import { useState } from 'react';
import { ChevronDown, Minus, Plus, RotateCcw } from 'lucide-react';
import { Alert, Field } from '../../components/ui';
import { Badge } from '../../admin/kit';
import { REF_FILL, REF_INK, scoreFill, scoreInk } from '../../shared/score';
import { scaleTo, totalOf, usageOf, fillScore, type Amounts, type Board, type BoardProject, type PeriodUse } from '../../shared/budgetReview';
import { r2 } from '../../shared/projectBudget';
import { Section, money } from '../PoExtras';

// A budget while it is decided: sliders for the project and its phases, and the full budget of each year moving with them.

export type Said = Record<string, Amounts>;
const pct = (v: number, of: number) => (of > 0 ? Math.round((v / of) * 1000) / 10 : 0), signed = (v: number) => `${v > 0 ? '+' : ''}${v}%`;
export const askedIn = (b: Board): Said => Object.fromEntries(b.projects.map((p) => [p.id, Object.fromEntries(p.phases.map((f) => [f.id, f.asked]))]));
const PHASE = ['hsl(214 85% 52%)', 'hsl(262 60% 58%)', 'hsl(188 75% 40%)', 'hsl(322 60% 52%)', 'hsl(232 55% 66%)', 'hsl(170 55% 38%)', 'hsl(285 45% 48%)', 'hsl(202 65% 62%)'];
const fine = (cap: number) => { const s = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, cap))) - 2); return s; };

/** Slider with buttons for a small step, and the amount to type. It stops at what is ordered and at the limit. */
function Slide({ label, value, was, min, max, top, currency, colour, onChange }: { label: string; value: number; was: number; min: number; max: number; /** End of the scale. */ top: number; currency: string; colour?: string; onChange: (v: number) => void }) {
    const [text, setText] = useState<string | null>(null), step = fine(top), set = (v: number) => { let x = r2(Math.max(min, Math.min(max, v))); if (Math.abs(x - was) < step / 2) x = r2(Math.max(min, Math.min(max, was))); onChange(x); }, diff = was > 0 ? pct(value - was, was) : 0, small = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-ink active:bg-line disabled:opacity-40';
    return <div className='space-y-1'>
        <div className='relative pt-2'>{was > 0 && <span aria-hidden className='absolute top-0 h-2 w-0.5 rounded' style={{ left: `calc(${Math.min(100, (was / top) * 100)}% * 0.96 + 2%)`, background: REF_FILL }} />}<input type='range' aria-label={label} aria-valuetext={`${money(value, currency)}, ${pct(value, was)}% of what was asked`} min={0} max={top} step={step} value={value} onChange={(e) => { setText(null); set(Number(e.target.value)); }} className='h-9 w-full cursor-pointer' style={{ accentColor: colour }} /></div>
        <div className='flex items-end gap-2'><button type='button' aria-label={`Less for ${label}`} disabled={value <= min + 0.005} className={small} onClick={() => { setText(null); set(value - top / 100); }}><Minus aria-hidden className='h-4 w-4' /></button><Field className='min-w-0 flex-1' label={`${label} (${currency})`} hideLabel inputMode='decimal' value={text ?? (value ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '0')} onFocus={() => setText(value ? String(value) : '')} onBlur={() => { if (text !== null) onChange(r2(Math.max(min, Math.min(max, Number(text) || 0)))); setText(null); }} onChange={(e) => { const t = e.target.value.replace(/[^\d.]/g, ''); setText(t); const v = Number(t) || 0; if (v >= min && v <= max) onChange(r2(v)); }} /><button type='button' aria-label={`More for ${label}`} disabled={value >= max - 0.005} className={small} onClick={() => { setText(null); set(value + top / 100); }}><Plus aria-hidden className='h-4 w-4' /></button></div>
        <p className='flex justify-between gap-3 text-xs text-soft'><span>{was > 0 ? `${pct(value, was)}% of ${money(was, currency)}` : 'Nothing was asked'}</span>{Math.abs(value - was) >= 0.005 && <span className='font-semibold' style={{ color: REF_INK }}>{was > 0 ? signed(diff) : `+${money(value, currency)}`}</span>}</p>
    </div>;
}

/** One project: its total, then its phases. Without `onChange` it only shows them. */
export function ProjectAmounts({ p, value, onChange, given }: { p: BoardProject; value: Amounts; onChange?: (a: Amounts) => void; /** The amounts are given already, and are reviewed. */ given?: boolean }) {
    const base = Object.fromEntries(p.phases.map((f) => [f.id, f.asked])), was = totalOf(base), now = totalOf(value), floor = Object.fromEntries(p.phases.map((f) => [f.id, f.floor])), least = Math.max(p.floor, totalOf(floor)), changed = p.phases.some((f) => Math.abs((value[f.id] ?? 0) - f.asked) >= 0.005), cap = Math.max(p.cap, was);
    return <Section title={p.name} right={changed && onChange ? <button type='button' className='flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand' onClick={() => onChange(base)}><RotateCcw aria-hidden className='h-4 w-4' /> Reset</button> : undefined}>
        <div className='flex items-end justify-between gap-3'><div className='min-w-0'><p className='text-xs text-muted'>{given ? 'Given' : 'Whole budget'}</p><p className='break-words text-2xl font-bold tabular-nums text-ink'>{money(now, p.currency)}</p></div><p className='shrink-0 text-right text-xs text-soft'>{pct(p.allocated - (given ? was : 0) + now, p.full)}% of the approved<b className='block text-sm tabular-nums text-ink'>{money(p.full, p.currency)}</b></p></div>
        <div role='img' aria-label={p.phases.map((f) => `${f.name} ${pct(value[f.id] ?? 0, now)}%`).join(', ')} className='flex h-4 gap-0.5 overflow-hidden rounded-full bg-line'>{p.phases.map((f, i) => ((value[f.id] ?? 0) > 0 ? <span key={f.id} style={{ width: `${((value[f.id] ?? 0) / cap) * 100}%`, background: PHASE[i % PHASE.length] }} /> : null))}</div>
        {onChange && p.phases.length > 1 && <Slide label='Whole project' value={now} was={was} min={least} max={cap} top={cap} currency={p.currency} onChange={(v) => onChange(scaleTo(v, value, base, floor))} />}
        {least > 0 && given && <p className='text-xs text-soft'>{money(least, p.currency)} is on orders and stays ({pct(least, was)}%).</p>}
        <ul className='divide-y divide-line'>{p.phases.map((f, i) => { const v = value[f.id] ?? 0; return <li key={f.id} className='space-y-1 py-3'>
            <p className='flex items-start justify-between gap-3 text-sm'><span className='flex min-w-0 items-start gap-2'><span aria-hidden className='mt-1 h-3 w-3 shrink-0 rounded-sm' style={{ background: PHASE[i % PHASE.length] }} /><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{f.name}</span>{f.start && f.finish && <span className='block text-xs text-soft'>{f.start} to {f.finish}</span>}</span></span><span className='shrink-0 text-right tabular-nums text-ink'>{!onChange && money(v)}<span className='block text-xs text-soft'>{pct(v, now)}% of the total</span></span></p>
            {onChange && <Slide label={f.name} value={v} was={f.asked} min={given ? Math.max(f.floor, 0) : 0} max={r2(v + Math.max(0, cap - now))} top={cap} currency={p.currency} colour={PHASE[i % PHASE.length]} onChange={(x) => onChange({ ...value, [f.id]: x })} />}
            {f.floor > 0 && given && <p className='text-xs text-soft'>On orders {money(f.floor, p.currency)}, {pct(f.floor, v)}%</p>}{!onChange && Math.abs(v - f.asked) >= 0.005 && <p className='text-xs' style={{ color: REF_INK }}>It was {money(f.asked, p.currency)}, {signed(pct(v - f.asked, f.asked))}</p>}
        </li>; })}</ul>
    </Section>;
}

const PARTS: Array<[keyof PeriodUse, string, string]> = [['divided', 'Given to levels below', 'hsl(232 30% 55%)'], ['projects', 'Other projects', 'hsl(188 45% 42%)'], ['held', 'Kept for approved needs', 'hsl(285 30% 52%)'], ['reserve', 'Reserve', 'hsl(215 12% 50%)'], ['here', 'This project', REF_FILL]];
/** The full budget of one year. It moves with the sliders. */
function Period({ x, many }: { x: PeriodUse; many: boolean }) {
    const [open, setOpen] = useState(false), score = fillScore(x.pct), whole = Math.max(x.amount, x.amount - Math.min(0, x.left), 1), over = x.left < -0.005, turn = 97.4;
    return <Section title={`Budget ${x.label}${x.level ? `, ${x.level}` : ''}`}>
        <div className='flex items-center gap-4'><div className='relative h-24 w-24 shrink-0' role='img' aria-label={`${x.pct}% of the budget is given out`}><svg viewBox='0 0 36 36' className='h-full w-full -rotate-90'><circle cx='18' cy='18' r='15.5' fill='none' strokeWidth='4.5' className='stroke-line' /><circle cx='18' cy='18' r='15.5' fill='none' strokeWidth='4.5' strokeDasharray={`${(Math.max(0, Math.min(100, x.pct)) / 100) * turn} 100`} stroke={scoreFill(score)} style={{ transition: 'stroke-dasharray 120ms, stroke 120ms' }} /></svg><span className='absolute inset-0 flex flex-col items-center justify-center text-base font-bold tabular-nums' style={{ color: scoreInk(score) }}>{x.pct}%<span className='text-[10px] font-normal text-soft'>given out</span></span></div>
            <div className='min-w-0' aria-live='polite'><p className='text-xs text-muted'>{over ? 'Too much by' : 'Still free after this'}</p><p className='break-words text-xl font-bold tabular-nums' style={{ color: over ? scoreInk(0) : undefined }}>{money(Math.abs(x.left), x.currency)}</p><p className='text-xs text-soft'>{pct(Math.abs(x.left), x.amount)}% of {money(x.amount, x.currency)}</p></div></div>
        <div className='flex h-4 gap-0.5 overflow-hidden rounded-full bg-line' role='img' aria-label={PARTS.map(([k, l]) => `${l} ${pct(Number(x[k]), x.amount)}%`).join(', ')}>{PARTS.map(([k, , c]) => (Number(x[k]) > 0 ? <span key={k} style={{ width: `${(Number(x[k]) / whole) * 100}%`, background: k === 'here' && over ? scoreFill(0) : c, transition: 'width 120ms' }} /> : null))}</div>
        <ul>{[...PARTS.filter(([k]) => Number(x[k]) > 0 || k === 'here').map(([k, l, c]) => [k === 'here' && many ? 'These projects' : l, Number(x[k]), c] as const), ['Free', Math.max(0, x.left), 'transparent'] as const].map(([l, v, c]) => <li key={l} className='flex items-center justify-between gap-3 py-1 text-sm'><span className='flex min-w-0 items-center gap-2 text-soft'><span aria-hidden className={`h-3 w-3 shrink-0 rounded-sm ${c === 'transparent' ? 'border border-line bg-line' : ''}`} style={{ background: c === 'transparent' ? undefined : c }} />{l}</span><span className='shrink-0 tabular-nums text-ink'>{money(v)} <span className='text-xs text-soft'>{pct(v, x.amount)}%</span></span></li>)}</ul>
        {x.others.length > 0 && <><button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='flex min-h-11 w-full items-center justify-between text-sm font-semibold text-ink'>Projects in this budget ({x.others.length})<ChevronDown aria-hidden className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} /></button>{open && <ul className='max-h-72 space-y-2 overflow-y-auto overscroll-contain'>{x.others.map((o, i) => <li key={`${o.name}${i}`} className='text-sm'><span className='flex justify-between gap-3'><span className='min-w-0 break-words text-ink'>{o.name}</span><span className='shrink-0 tabular-nums text-ink'>{money(o.amount)} <span className='text-xs text-soft'>{pct(o.amount, x.amount)}%</span></span></span><span className='mt-1 block h-1.5 overflow-hidden rounded-full bg-line'><span className='block h-full rounded-full' style={{ width: `${Math.min(100, pct(o.amount, x.amount))}%`, background: 'hsl(188 45% 42%)' }} /></span></li>)}</ul>}</>}
    </Section>;
}
/** Every year that the amounts draw on. */
export function Periods({ b, said }: { b: Board; said: Said }) {
    const u = usageOf(b, said);
    return <>{u.periods.map((x) => <Period key={`${x.fy}|${x.node}`} x={x} many={b.projects.length > 1} />)}
        {u.noRate.length > 0 && <Alert tone='warn'>The budget has no exchange rate for {u.noRate.join(', ')}.</Alert>}
        {u.planned.length > 0 && <Section title='Later years' right={<Badge>Planned</Badge>}><ul className='divide-y divide-line'>{u.planned.map((x, i) => <li key={i} className='flex justify-between gap-3 py-2 text-sm'><span className='min-w-0 text-ink'>{x.fy}{b.projects.length > 1 ? `, ${x.name}` : ''}</span><span className='shrink-0 tabular-nums text-ink'>{money(x.amount, x.currency)}</span></li>)}</ul><p className='text-xs text-soft'>These years have no budget yet. The amount is kept as a plan.</p></Section>}</>;
}
/** Stays in sight while the sliders move: how full each year is, and what is left. */
export function LiveUse({ b, said }: { b: Board; said: Said }) {
    const u = usageOf(b, said); if (!u.periods.length) return null;
    return <div className='sticky top-0 z-10 space-y-1.5 rounded-xl border border-line bg-panel p-2.5 shadow-lg'>{u.periods.slice(0, 3).map((x) => { const s = fillScore(x.pct); return <div key={`${x.fy}|${x.node}`} className='space-y-1'><p className='flex justify-between gap-3 text-xs'><span className='min-w-0 truncate text-soft'>{x.label} {x.level}</span><span className='shrink-0 font-semibold tabular-nums' style={{ color: scoreInk(s) }}>{x.pct}%, {x.left < -0.005 ? `${money(-x.left, x.currency)} too much` : `${money(x.left, x.currency)} free`}</span></p><span className='block h-2 overflow-hidden rounded-full bg-line'><span className='block h-full rounded-full' style={{ width: `${Math.max(0, Math.min(100, x.pct))}%`, background: scoreFill(s), transition: 'width 120ms' }} /></span></div>; })}</div>;
}
/** The first year in which the money is not there. */
export const shortIn = (b: Board, said: Said): string => { const u = usageOf(b, said), x = u.periods.find((y) => y.left < -0.005); return x ? `${x.level || 'The budget'} ${x.label} is short of ${money(-x.left, x.currency)}.` : u.noRate.length ? `Add the exchange rate of ${u.noRate[0]} to the budget first.` : ''; };
export { pct as shareOf };
