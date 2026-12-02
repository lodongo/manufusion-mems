import { useEffect, useRef } from 'react';

// Gantt chart: planned bars, progress, baseline, actual dates, critical path and a today line (used by Project Management).

const DAY = 86_400_000;
const t = (d: string) => Date.parse(d + 'T00:00:00Z');

export interface Bar { key: string; label: string; sub?: string; plan?: [string, string]; base?: [string, string]; actual?: [string, string]; progress?: number; heading?: boolean; critical?: boolean; milestone?: boolean }

export function Gantt({ bars }: { bars: Bar[] }) {
    const scroller = useRef<HTMLDivElement>(null);
    const focus = useRef(0);
    useEffect(() => { if (scroller.current) scroller.current.scrollLeft = Math.max(0, focus.current - 40); }, [bars.length]);
    const dates = bars.flatMap((b) => [...(b.plan ?? []), ...(b.actual ?? []), ...(b.base ?? [])]).filter(Boolean);
    if (!dates.length) return <p className='text-sm text-muted'>No dates planned yet.</p>;
    const todayIso = new Date().toISOString().slice(0, 10);
    const min = Math.min(...dates.map(t), t(todayIso)) - 7 * DAY, max = Math.max(...dates.map(t), t(todayIso)) + 14 * DAY;
    const days = Math.ceil((max - min) / DAY);
    const px = Math.max(1.2, Math.min(6, 640 / days));
    const x = (d: string) => ((t(d) - min) / DAY) * px;
    const w = (a: string, b: string) => Math.max(3, x(b) - x(a) + px);
    const taskStarts = bars.filter((b) => !b.heading && b.plan).map((b) => t(b.plan![0]));
    focus.current = ((Math.min(t(todayIso), ...(taskStarts.length ? [Math.min(...taskStarts)] : [t(todayIso)])) - min) / DAY) * px;
    const months: Array<{ x: number; label: string }> = [];
    const cur = new Date(min); cur.setUTCDate(1); cur.setUTCMonth(cur.getUTCMonth() + 1);
    while (cur.getTime() < max) { months.push({ x: ((cur.getTime() - min) / DAY) * px, label: cur.toLocaleDateString(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' }) }); cur.setUTCMonth(cur.getUTCMonth() + 1); }
    return <figure className='space-y-1'>
        <div ref={scroller} className='overflow-x-auto overscroll-x-contain rounded-lg border border-line' role='img' aria-label='Gantt chart'>
            <div className='flex min-w-max'>
                <div className='sticky left-0 z-10 w-36 shrink-0 border-r border-line bg-panel'>
                    <div className='h-6 border-b border-line' />
                    {bars.map((b) => <div key={b.key} className={`flex h-10 flex-col justify-center border-b border-line px-2 ${b.heading ? 'bg-page' : ''}`}>
                        <span className={`truncate text-xs ${b.heading ? 'font-semibold' : ''} ${b.critical ? 'text-danger' : 'text-ink'}`} title={b.label}>{b.critical ? '● ' : ''}{b.label}</span>
                        {b.sub && <span className='truncate text-[10px] text-muted'>{b.sub}</span>}
                    </div>)}
                </div>
                <div className='relative' style={{ width: Math.ceil(days * px) }}>
                    <div className='relative h-6 border-b border-line'>{months.map((m) => <span key={m.x} className='absolute top-1 text-[10px] text-muted' style={{ left: m.x + 2 }}>{m.label}</span>)}</div>
                    {months.map((m) => <div key={'g' + m.x} aria-hidden className='absolute bottom-0 top-6 border-l border-line/60' style={{ left: m.x }} />)}
                    <div aria-hidden className='absolute bottom-0 top-0 z-[1] border-l-2 border-danger' style={{ left: x(todayIso) }} />
                    {bars.map((b) => <div key={b.key} className={`relative h-10 border-b border-line ${b.heading ? 'bg-page/60' : ''}`}>
                        {b.base && <div className='absolute top-1 h-1.5 rounded-sm bg-ink/30' style={{ left: x(b.base[0]), width: w(b.base[0], b.base[1]) }} title={`Baseline ${b.base[0]} to ${b.base[1]}`} />}
                        {b.plan && (b.milestone
                            ? <div className={`absolute top-3 h-3.5 w-3.5 rotate-45 ${b.critical ? 'bg-danger' : 'bg-brand'}`} style={{ left: x(b.plan[0]) - 6 }} title={`Milestone ${b.plan[0]}`} />
                            : <div className={`absolute top-3 h-3.5 rounded-sm ${b.critical ? 'bg-danger/35 ring-1 ring-danger' : 'bg-brand/35'}`} style={{ left: x(b.plan[0]), width: w(b.plan[0], b.plan[1]) }} title={`Planned ${b.plan[0]} to ${b.plan[1]}`}>
                                {b.progress !== undefined && <div className={`h-full rounded-sm ${b.critical ? 'bg-danger' : 'bg-brand'}`} style={{ width: `${b.progress}%` }} />}
                            </div>)}
                        {b.actual && <div className='absolute top-7 h-1.5 rounded-sm bg-ink/70' style={{ left: x(b.actual[0]), width: w(b.actual[0], b.actual[1]) }} title={`Actual ${b.actual[0]} to ${b.actual[1]}`} />}
                    </div>)}
                </div>
            </div>
        </div>
        <figcaption className='flex flex-wrap gap-3 text-[11px] text-muted'>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-2.5 w-4 rounded-sm bg-brand/35' />Planned</span>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-2.5 w-4 rounded-sm bg-brand' />Progress</span>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-2.5 w-4 rounded-sm bg-danger/60' />Critical path</span>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-1.5 w-4 rounded-sm bg-ink/30' />Baseline</span>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-1.5 w-4 rounded-sm bg-ink/70' />Actual stage</span>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-3 border-l-2 border-danger' />Today</span>
        </figcaption>
    </figure>;
}
