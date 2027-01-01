import { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, CircleDot, Eye, Flag, Lock, Pencil, TriangleAlert } from 'lucide-react';
import { percentOf } from '../shared/maturity';
import { REF_FILL, REF_INK, scoreFill, scoreInk } from '../shared/score';
import { TEAM_HUE } from './MaturityTeam';
import { percent } from './maturityUi';

// An opened assessment as four columns, one for each stage. Each column has its own score card that stays in place and its
// own scrolling list of themes. A theme opens the criteria. What cannot be assessed yet is there, but dull.

export interface Work { /** Actions, and how many of them are not closed or late. */ actions: number; pending: number; late: number }
export interface ThemeCard extends Work { code: string; name: string; done: number; total: number; score: number | null; critical: number; waits: number; mine: boolean }
export interface StageColumn extends Work { code: string; name: string; open: boolean; done: number; total: number; score: number | null; themes: ThemeCard[]; /** What opens it. */ rule?: string }
const pct = (n: number | null) => (n === null ? '–' : `${Math.round(percentOf(n))}%`);

function Figures({ x, small }: { x: Work & { done: number; total: number }; small?: boolean }) {
    const share = percent(x.done, x.total), cell = 'min-w-0';
    return <div className={small ? 'space-y-1.5' : 'space-y-2'}><div><p className='flex justify-between gap-2 text-xs'><span className='text-soft'>Criteria done</span><span className='font-semibold tabular-nums text-ink'>{x.done} of {x.total} · {share}%</span></p><span aria-hidden className='mt-1 block h-1.5 overflow-hidden rounded-full bg-line'><span className='block h-full rounded-full transition-all duration-500' style={{ width: `${share}%`, background: scoreFill(share) }} /></span></div>
        <p className='flex flex-wrap justify-between gap-x-3 text-xs text-soft'><span className={cell}>Actions <strong className='tabular-nums text-ink'>{x.actions}</strong></span><span className={cell}>Pending <strong className='tabular-nums' style={{ color: x.pending ? scoreInk(50) : 'rgb(var(--c-ink))' }}>{x.pending}{x.actions > 0 && ` · ${percent(x.pending, x.actions)}%`}</strong></span>{x.late > 0 && <span className='font-semibold' style={{ color: scoreInk(0) }}>{x.late} late</span>}</p></div>;
}
/** The whole assessment on one card, above the four columns. */
export function OverallCard({ name, x, score, start, target, state }: { name: string; x: Work & { done: number; total: number }; score: number | null; start: number | null; target: number | null; state: React.ReactNode }) {
    return <section aria-label='Overall result' className='flex items-center gap-3 rounded-2xl border-2 bg-panel p-3' style={{ borderColor: `color-mix(in oklab, ${score === null ? REF_FILL : scoreFill(percentOf(score))} 55%, rgb(var(--c-line)))` }}>
        <div className='shrink-0 text-center'><p className='text-3xl font-bold leading-none tabular-nums sm:text-4xl' style={{ color: score === null ? undefined : scoreInk(percentOf(score)) }}>{pct(score)}</p><p className='mt-1 text-xs text-muted'>{score === null ? 'No level yet' : `${score.toFixed(1)} of 5`}</p></div>
        <div className='min-w-0 flex-1 space-y-1.5'><div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted'><strong className='text-sm text-ink'>{name}</strong>{state}<span>Start <strong className='tabular-nums text-ink'>{pct(start)}</strong></span><span>Target <strong className='tabular-nums' style={{ color: REF_INK }}>{pct(target)}</strong></span></div><Figures x={x} small /></div>
    </section>;
}
export default function StageBoard({ stages, active, edits, closed, waits, onTheme, onLocked }: { stages: StageColumn[]; active: string; edits: boolean; closed: boolean; /** Not started yet. */ waits?: boolean; onTheme: (stage: string, theme: string) => void; onLocked: (s: StageColumn) => void }) {
    const row = useRef<HTMLDivElement>(null), [near, setNear] = useState(Math.max(0, stages.findIndex((s) => s.code === active)));
    const show = (i: number, smooth = true) => { const r = row.current, c = r?.children[i] as HTMLElement | undefined; if (r && c) r.scrollTo({ left: c.offsetLeft - r.offsetLeft - 4, behavior: smooth ? 'smooth' : 'auto' }); };
    useEffect(() => { show(Math.max(0, stages.findIndex((s) => s.code === active)), false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
    return <div className='flex h-full min-h-0 flex-col gap-2 pt-2'>
        <div role='group' aria-label='Stages' className='grid shrink-0 gap-1 md:hidden' style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}>{stages.map((s, i) => <button key={s.code} type='button' aria-pressed={i === near} aria-label={`Stage ${i + 1}: ${s.name}`} onClick={() => show(i)} className={`flex h-11 items-center justify-center gap-1 rounded-lg border text-xs ${i === near ? 'border-2 font-bold text-ink' : 'border-line text-soft'} ${s.open ? 'bg-panel' : 'bg-line/40'}`} style={i === near ? { borderColor: REF_FILL } : undefined}>{s.open ? <><span>{i + 1}</span><span className='tabular-nums' style={{ color: s.score === null ? undefined : scoreInk(percentOf(s.score)) }}>{pct(s.score)}</span></> : <><Lock aria-hidden className='h-3 w-3' />{i + 1}</>}</button>)}</div>
        <div ref={row} onScroll={(e) => { const r = e.currentTarget; let best = 0, gap = Infinity; [...r.children].forEach((c, i) => { const d = Math.abs((c as HTMLElement).offsetLeft - r.offsetLeft - r.scrollLeft); if (d < gap) { gap = d; best = i; } }); if (r.scrollLeft + r.clientWidth >= r.scrollWidth - 4) best = r.children.length - 1; setNear(best); }} className='flex min-h-0 flex-1 snap-x snap-mandatory gap-2.5 overflow-x-auto overscroll-x-contain pb-2 md:snap-none'>
            {stages.map((s, i) => { const on = s.open && s.code === active && !closed && !waits, full = s.open && s.done === s.total && s.total > 0; return <section key={s.code} aria-label={`Stage ${i + 1}: ${s.name}`} className={`flex min-h-0 w-[84%] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border-2 sm:w-[46%] md:w-auto md:min-w-52 md:flex-1 ${s.open ? 'bg-page' : 'bg-line/30'}`} style={{ borderColor: on ? REF_FILL : 'rgb(var(--c-line))' }}>
                <header className={`shrink-0 space-y-2 border-b border-line p-3 ${s.open ? 'bg-panel' : 'bg-line/40 text-muted'}`}>
                    <div className='flex items-start gap-2'><span className='flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold' style={on ? { background: REF_FILL, color: '#fff' } : { background: 'rgb(var(--c-line))', color: 'rgb(var(--c-ink))' }}>{s.open ? i + 1 : <Lock aria-hidden className='h-4 w-4' />}</span>
                        <div className='min-w-0 flex-1'><h2 className={`break-words text-sm font-bold leading-tight ${s.open ? 'text-ink' : 'text-muted'}`}>{s.name}</h2><p className='mt-0.5 flex items-center gap-1 text-xs' style={{ color: on ? REF_INK : undefined }}>{!s.open ? 'Not open yet' : waits ? 'Starts with the assessment' : closed ? <><Eye aria-hidden className='h-3 w-3' />View only</> : edits ? <><Pencil aria-hidden className='h-3 w-3' />{on ? 'Active, open to you' : 'Open to you'}</> : <><CircleDot aria-hidden className='h-3 w-3' />{on ? 'Active' : 'Open'}</>}</p></div>
                        {s.open && <span className='flex items-center gap-1 text-xl font-bold leading-none tabular-nums' style={{ color: s.score === null ? undefined : scoreInk(percentOf(s.score)) }}>{pct(s.score)}{full && <Check aria-label='Done' className='h-4 w-4' style={{ color: scoreInk(100) }} />}</span>}</div>
                    {s.open ? <Figures x={s} small /> : <p className='text-xs'>{s.total} criteria. {s.rule}</p>}
                </header>
                <ul tabIndex={-1} className='min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-y-contain p-2'>{s.themes.map((t) => <li key={t.code}>{s.open ? <button type='button' onClick={() => onTheme(s.code, t.code)} className='w-full space-y-2 rounded-xl border border-line border-l-[6px] bg-panel p-3 text-left transition-colors hover:border-brand active:scale-[.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand' style={{ borderLeftColor: t.score === null ? 'rgb(var(--c-muted))' : scoreFill(percentOf(t.score)) }}>
                    <span className='flex items-start gap-2'><span className='min-w-0 flex-1 break-words text-sm font-semibold leading-tight text-ink'>{t.name}</span><span className='text-sm font-bold tabular-nums' style={{ color: t.score === null ? undefined : scoreInk(percentOf(t.score)) }}>{pct(t.score)}</span>{t.done === t.total ? <Check aria-label='Done' className='h-4 w-4 shrink-0' style={{ color: scoreInk(100) }} /> : <ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-muted' />}</span>
                    <Figures x={t} small />
                    {(t.critical > 0 || t.waits > 0 || t.mine) && <span className='flex flex-wrap gap-x-3 gap-y-1 text-xs font-semibold'>{t.critical > 0 && <span className='inline-flex items-center gap-1' style={{ color: scoreInk(0) }}><TriangleAlert aria-hidden className='h-3.5 w-3.5' />{t.critical} critical</span>}{t.waits > 0 && <span style={{ color: `color-mix(in oklab, hsl(${TEAM_HUE} 75% 42%) 72%, rgb(var(--c-ink)))` }}>{t.waits} to confirm</span>}{t.mine && <span className='inline-flex items-center gap-1 text-brand'><Flag aria-hidden className='h-3.5 w-3.5' />Yours</span>}</span>}
                </button> : <button type='button' aria-label={`${t.name}, not open yet`} onClick={() => onLocked(s)} className='flex min-h-12 w-full items-center gap-2 rounded-xl border border-dashed border-muted/50 bg-line/30 p-3 text-left text-sm text-muted'><Lock aria-hidden className='h-3.5 w-3.5 shrink-0' /><span className='min-w-0 flex-1 break-words'>{t.name}</span><span className='text-xs tabular-nums'>{t.total}</span></button>}</li>)}
                    {!s.themes.length && <li className='p-3 text-center text-xs text-muted'>No criteria here for this type of work.</li>}</ul>
            </section>; })}
        </div>
    </div>;
}
