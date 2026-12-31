import { useState } from 'react';
import { REF_FILL, scoreFill, scoreInk } from '../../shared/score';

// Small charts for turnaround times. Red is off, yellow in between, green fine, and blue is the target.

const C = 2 * Math.PI * 42;
/** On time as a share of everything finished, with the count, and the target in blue. */
export function Ring({ pct, note, target, size = 132 }: { pct: number | null; note: string; target?: number; size?: number }) {
    const v = pct ?? 0, score = target ? Math.min(100, (v / target) * 100 - (v < target ? 20 : 0)) : v, a = ((target ?? 0) / 100) * 2 * Math.PI - Math.PI / 2;
    return <div className='relative shrink-0' style={{ width: size, height: size }} role='img' aria-label={`${pct === null ? 'No figure yet' : `${pct}%`}. ${note}${target ? `. Target ${target}%` : ''}`}>
        <svg viewBox='0 0 100 100' className='h-full w-full'><circle cx='50' cy='50' r='42' fill='none' stroke='rgb(var(--c-line))' strokeWidth='9' />{pct !== null && v > 0 && <circle cx='50' cy='50' r='42' fill='none' stroke={scoreFill(score)} strokeWidth='9' strokeLinecap='round' strokeDasharray={`${(C * v) / 100} ${C}`} transform='rotate(-90 50 50)' className='ws-grow' />}{target ? <line x1={50 + 36 * Math.cos(a)} y1={50 + 36 * Math.sin(a)} x2={50 + 48 * Math.cos(a)} y2={50 + 48 * Math.sin(a)} stroke={REF_FILL} strokeWidth='3' strokeLinecap='round' /> : null}</svg>
        <span className='absolute inset-0 flex flex-col items-center justify-center text-center'><strong className='text-2xl font-bold tabular-nums text-ink'>{pct === null ? 'New' : `${Math.round(v)}%`}</strong><small className='px-3 text-[11px] leading-tight text-muted'>{note}</small></span>
    </div>;
}
export interface Week { start: string; pct: number; done: number; onTime?: number; median?: number }
/** On time week by week. Tap a week to read it. */
export function Trend({ weeks, target, tall = 120 }: { weeks: Week[]; target?: number; tall?: number }) {
    const [on, setOn] = useState(weeks.length - 1), w = weeks[Math.min(on, weeks.length - 1)], day = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' }); if (!w) return null;
    return <div>
        <div className='relative flex items-end gap-0.5' style={{ height: tall }} role='group' aria-label='On time by week'>
            {target ? <span className='pointer-events-none absolute inset-x-0 border-t-2 border-dashed' style={{ bottom: `${target}%`, borderColor: REF_FILL }} /> : null}
            {weeks.map((x, i) => <button key={x.start} type='button' onClick={() => setOn(i)} onMouseEnter={() => setOn(i)} aria-label={`Week of ${day(x.start)}: ${x.done ? `${x.pct}% of ${x.done} on time` : 'nothing finished'}`} className='flex h-full min-w-0 flex-1 items-end justify-center'><span className='w-full max-w-[22px] rounded-t transition-opacity' style={{ height: x.done ? `${Math.max(4, x.pct)}%` : 3, background: x.done ? scoreFill(target ? Math.min(100, (x.pct / target) * 100 - (x.pct < target ? 20 : 0)) : x.pct) : 'rgb(var(--c-line))', opacity: i === on ? 1 : 0.6 }} /></button>)}
        </div>
        <div className='mt-1 flex justify-between text-[11px] text-muted'><span>{day(weeks[0].start)}</span><span>{day(weeks[weeks.length - 1].start)}</span></div>
        <p className='mt-1 text-sm text-ink'><b className='tabular-nums'>{w.done ? `${w.pct}%` : 'Nothing finished'}</b>{w.done ? ` on time, ${w.onTime ?? Math.round((w.pct * w.done) / 100)} of ${w.done}` : ''} <span className='text-muted'>in the week of {day(w.start)}</span></p>
    </div>;
}
/** One line for each part: share, count, and a bar. */
export function Parts({ rows, target }: { rows: Array<{ name: string; done: number; onTime: number; pct: number; open: number; openLate: number; median: number }>; target: number }) {
    return <ul className='space-y-3'>{rows.map((r) => { const s = r.done ? Math.min(100, (r.pct / target) * 100 - (r.pct < target ? 20 : 0)) : 50; return <li key={r.name}><div className='flex items-baseline justify-between gap-2 text-sm'><span className='min-w-0 truncate font-medium text-ink'>{r.name}</span><span className='shrink-0 tabular-nums text-soft'>{r.done ? <><b style={{ color: scoreInk(s) }}>{r.pct}%</b> · {r.onTime} of {r.done}</> : 'Nothing finished'}</span></div><div className='mt-1 h-2 overflow-hidden rounded-full bg-line/60'><div className='h-full rounded-full' style={{ width: `${r.done ? Math.max(3, r.pct) : 0}%`, background: scoreFill(s) }} /></div>{r.open > 0 && <p className='mt-0.5 text-xs text-muted'>{r.open} waiting{r.openLate ? <span className='font-semibold text-danger'>, {r.openLate} late</span> : ''}</p>}</li>; })}</ul>;
}
