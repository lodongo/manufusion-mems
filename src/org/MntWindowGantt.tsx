import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {GanttFrame} from './MntGanttFrame';
import {chartDelta, defaultChartSort, displayOrder, taskBars, type ChartSort} from '../shared/maintenanceGanttView';
import type {InsightActivity} from './mntWindowTypes';
import { ChevronDown, CalendarDays, ChevronLeft, ChevronRight, Link2, Lock, Route, Star, TriangleAlert, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { Alert, Field } from '../components/ui';
import MntSelect from './MntSelect';
import { Button } from '../admin/kit';
import { hoursInDay, localParts, snap, zonedEpoch, type Scheduled } from '../shared/maintenanceWindowPlan';
import { clock, dayLabel, fmtH, monthDay, type Scenario, type WindowInsight } from './mntWindowTypes';

const HOUR = 3600000, HEAD = 44, EQUIP_ROW = 44, ORDER_ROW = 40, ACT_ROW = 56;
const ZOOMS = [24, 36, 52, 76, 112, 160];

function useWide() {
    const query = '(min-width: 640px)';
    const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
    useEffect(() => {
        const m = window.matchMedia?.(query);
        if (!m) return;
        const f = () => setWide(m.matches);
        m.addEventListener('change', f);
        return () => m.removeEventListener('change', f);
    }, []);
    return wide;
}

type Props = {
    feedback?:ReactNode; tools?:ReactNode; staffingConflict?:boolean;
    onStaff?:(mode:'rota'|'employee',a:Scheduled,start:number,uid?:string)=>void;
    insight: WindowInsight;
    scenario: Scenario;
    names: Record<string, string>;
    day: string;
    onDay: (day: string) => void;
    /** Planner edit of the desired start (null removes the edit). */
    onEdit: (key: string, start: number | null) => void;
    /** Empty when the activity can be moved, otherwise the reason it is locked. */
    lockReason: (a: Scheduled) => string;
    /** Opens the work order drill-down (tasks in sequence, steps, closure verification, break-in jobs). */
    onFocusOrder: (woCode: string) => void;
};

/**
 * Maintenance window Gantt. Week view: orders × the seven dates of the week. Day view: each order with its
 * activities on a time axis, finish-to-start links, same-person overlaps in red, critical path and float.
 */
export default function MntWindowGantt(props: Props) {
    const { insight, scenario, day, onDay } = props;
    const zone = insight.timeZone, today = localParts(Date.now(), zone).day;
    const [sort,setSort]=useState(defaultChartSort);
    const [expanded,setExpanded]=useState<Set<string>>(new Set());
    const toggle=(id:string)=>setExpanded(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});
    const slots=new Map(scenario.scheduled.map(a=>[a.key,a]));
    const activityMap=new Map(insight.activities.map(a=>[a.key,a]));
    const ordered=displayOrder(insight.orders.map((o,seq)=>{
        const acts=insight.activities.filter(a=>a.woCode===o.code).map(a=>slots.get(a.key)??a);
        const start=Math.min(...acts.map(a=>a.start??Infinity));
        return {...o,seq,start:Number.isFinite(start)?start:null,hours:acts.reduce((v,a)=>v+a.hours,0)};
    }),sort.orders);
    const chart={...insight,orders:ordered};
    const dailyScope=ordered.flatMap(o=>displayOrder(insight.activities.filter(a=>a.woCode===o.code&&a.scopeDates?.includes(day)).map(a=>slots.get(a.key)??a),sort.activities));
    const allKeys=[...ordered.map(o=>o.code),...insight.activities.filter(a=>a.steps?.length).map(a=>a.key)];
    const all=allKeys.length>0&&allKeys.every(key=>expanded.has(key));
    const tree={sort,expanded,toggle,activityMap};
    const perDay = useMemo(() => insight.days.map(d => scenario.scheduled.filter(a => hoursInDay(a, d, zone) > 0)), [insight.days, scenario.scheduled, zone]);
    const period=(
            <div role='tablist' aria-label='Gantt period' className='flex min-w-0 flex-1 gap-1 overflow-x-auto overscroll-x-contain bg-page py-1 [scrollbar-width:none]'>
                <button type='button' role='tab' aria-selected={!day} onClick={() => onDay('')} className={'flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm font-medium ' + (!day ? 'border-brand bg-brand text-onbrand' : 'border-line bg-panel text-ink')}>
                    <CalendarDays size={16} aria-hidden />Week
                </button>
                {insight.days.map((d, i) => {
                    const count=new Set([...perDay[i].map(a=>a.key),...insight.activities.filter(a=>a.scopeDates?.includes(d)).map(a=>a.key)]).size;
                    const on = day === d, conflicts = perDay[i].filter(a => scenario.overlapKeys.has(a.key)).length;
                    return (
                        <button key={d} type='button' role='tab' aria-selected={on} onClick={() => onDay(d)} aria-label={dayLabel(d, 'long') + ', ' + count + ' activities' + (conflicts ? ', ' + conflicts + ' overlapping' : '')}
                            className={'flex min-h-11 shrink-0 flex-col items-center justify-center rounded-xl border px-3 text-xs leading-tight ' + (on ? 'border-brand bg-brand text-onbrand' : d === today ? 'border-brand/50 bg-brand/10 text-ink' : 'border-line bg-panel text-ink')}>
                            <span className='font-semibold'>{dayLabel(d)}</span>
                            <span className={on ? '' : 'text-soft'}>{monthDay(d)}{count ? ' · ' + count : ''}{conflicts ? ' ⚠' : ''}</span>
                        </button>
                    );
                })}
            </div>
    );
    return <GanttFrame period={period} sort={sort} onSort={setSort} expanded={all} expand={()=>setExpanded(new Set(all?[]:allKeys))} feedback={props.feedback} tools={props.tools}>
        {(rotated,compact)=><>
            {dailyScope.length>0&&<details className='max-h-[34%] shrink-0 overflow-y-auto border-b border-line bg-panel px-2 text-sm'>
                <summary className='cursor-pointer py-1 font-semibold'>Daily scope · {dayLabel(day,'long')} · {dailyScope.length}</summary>
                {dailyScope.map(a=><button key={a.key} className='block min-h-11 w-full text-left' type='button' onClick={()=>props.onFocusOrder(a.woCode)}>
                    <span className='text-xs text-soft'>{a.woCode}</span> · {a.title}
                </button>)}
            </details>}
            <div className='min-h-0 flex-1'>{day ? <DayGantt key={day} {...props} {...tree} insight={chart} rotated={rotated} compact={compact}/> :
                <WeekGrid {...tree} insight={chart} scenario={scenario} onDay={onDay} perDay={perDay} today={today} onFocusOrder={props.onFocusOrder} />}</div>
        </>}
    </GanttFrame>;
}

type Tree={sort:ChartSort;expanded:Set<string>;toggle:(id:string)=>void;activityMap:Map<string,InsightActivity>};

function Expand({id,name,tree}:{id:string;name:string;tree:Tree}){
    const open=tree.expanded.has(id);
    return <button type="button" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-brand hover:bg-brand/10"
        aria-expanded={open} aria-label={(open?'Collapse ':'Expand ')+name} onClick={()=>tree.toggle(id)}>
        {open?<ChevronDown size={18}/>:<ChevronRight size={18}/>}
    </button>;
}

function WeekDetails({activities,tree,days,zone,onDay}:{activities:InsightActivity[];tree:Tree;days:string[];zone:string;onDay:Props['onDay']}){
    return <>{displayOrder(activities,tree.sort.activities).map(a=>{
        const tasks=tree.expanded.has(a.key)?taskBars(a,{start:a.start??0,hours:a.hours},tree.sort.tasks):[];
        function cells(start:number|null,hours:number){
            return days.map(day=>{
                const h=start===null?0:hoursInDay({start,end:start+hours*HOUR},day,zone);
                return <td key={day} className="border-b border-line px-1 text-center">
                    {h>0?<button className="min-h-11 w-full rounded-lg bg-brand/10 p-1 text-xs font-semibold" onClick={()=>onDay(day)}>{fmtH(h)}</button>:
                        start===null&&a.scopeDates?.includes(day)?<span className="text-xs text-soft">Unplaced</span>:null}
                </td>;
            });
        }
        return <Fragment key={a.key}>
            <tr><th scope="row" className="sticky left-0 z-10 border-b border-r border-line bg-panel text-left text-xs">
                <div className="flex max-w-64 items-center">{!!a.steps?.length&&<Expand tree={tree} id={a.key} name={a.title}/>}
                    <span className="min-w-0 break-words py-2 pr-2">{a.title} · {a.steps?.length||0} tasks</span>
                </div>
            </th>{cells(a.start,a.hours)}<td className="border-b border-line pr-2 text-right text-xs">{fmtH(a.hours)}</td></tr>
            {tasks.map(s=><tr key={s.index}><th scope="row" className="sticky left-0 z-10 border-b border-r border-line bg-panel text-left text-xs font-normal">
                <span className="block max-w-64 break-words py-2 pl-10 pr-2">{s.done?'✓ ':''}{s.index}. {s.title}</span>
            </th>{cells(a.start===null?null:s.start,s.hours)}<td className="border-b border-line pr-2 text-right text-xs text-soft">{s.estimated?'≈ ':''}{fmtH(s.hours)}</td></tr>)}
        </Fragment>;
    })}</>;
}

function WeekGrid({ insight, scenario, onDay, perDay, today, onFocusOrder,...tree }: Tree & { insight: WindowInsight; scenario: Scenario; onDay: (d: string) => void; perDay: Scheduled[][]; today: string; onFocusOrder: (code: string) => void }) {
    const zone = insight.timeZone, days = insight.days;
    const scheduledKeys = new Set(scenario.scheduled.map(a => a.key));
    const unscheduled = insight.activities.filter(a => !scheduledKeys.has(a.key));
    const rows = insight.orders.map(o => {
        const items = scenario.scheduled.filter(a => a.woCode === o.code);
        const cells = days.map(d => {
            const list = items.filter(a => hoursInDay(a, d, zone) > 0);
            return {
                d, scope:insight.activities.filter(a=>a.woCode===o.code&&a.scopeDates?.includes(d)),count: list.length, hours: list.reduce((n, a) => n + hoursInDay(a, d, zone), 0),
                conflict: list.some(a => scenario.overlapKeys.has(a.key)), critical: list.some(a => scenario.critical.has(a.key)), changed: list.some(a => a.moved),
            };
        });
        return { o, items, cells, total: cells.reduce((n, c) => n + c.hours, 0) };
    });
    const max = Math.max(1, ...rows.flatMap(r => r.cells.map(c => c.hours)));
    const dayTotals = days.map((_, i) => rows.reduce((n, r) => n + r.cells[i].hours, 0));
    return (
        <div className='h-full overflow-auto overscroll-contain'>
            <table className='min-w-full border-separate border-spacing-0 text-sm'>
                <caption className='sr-only'>Planned hours per work order and day</caption>
                <thead className='sticky top-0 z-20 bg-page'>
                    <tr>
                        <th scope='col' className='sticky left-0 z-30 min-w-[9.5rem] border-b border-r border-line bg-page p-2 text-left text-xs font-semibold text-soft sm:min-w-[16rem]'>Work order</th>
                        {days.map(d => (
                            <th key={d} scope='col' className='min-w-[5.75rem] border-b border-line p-1'>
                                <button type='button' onClick={() => onDay(d)} aria-label={'Open ' + dayLabel(d, 'long')} className={'flex min-h-11 w-full flex-col items-center justify-center rounded-lg px-1 text-xs ' + (d === today ? 'bg-brand/10 text-brand' : 'text-ink hover:bg-panel')}>
                                    <span className='font-semibold'>{dayLabel(d)}</span><span className='text-soft'>{monthDay(d)}</span>
                                </button>
                            </th>
                        ))}
                        <th scope='col' className='min-w-[4.5rem] border-b border-line p-2 text-right text-xs font-semibold text-soft'>Total</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map(r => (
                        <Fragment key={r.o.code}><tr>
                            <th scope='row' className='sticky left-0 z-10 border-b border-r border-line bg-page p-0 text-left align-top font-normal'>
                                <div className="flex items-center"><Expand tree={tree} id={r.o.code} name={r.o.code}/>
                                <button type='button' onClick={() => onFocusOrder(r.o.code)} aria-label={'Open ' + r.o.code + ' tasks, steps and closure'} className='block min-h-14 w-full p-2 text-left hover:bg-panel'>
                                    <span className='block font-mono text-xs text-brandsoft'>{r.o.code} ›</span>
                                    <span className='line-clamp-2 text-sm font-medium text-ink'>{r.o.title}</span>
                                    <span className='text-xs text-soft'>{r.items.length} planned · {r.o.done}/{r.o.tasks} done{r.o.verified ? ` · ${r.o.verified} verified` : ''}</span>
                                </button></div>
                            </th>
                            {r.cells.map(c => (
                                <td key={c.d} className='border-b border-line p-1 align-top'>
                                    {c.scope.length>0&&<button type='button' onClick={()=>onDay(c.d)} className='mb-1 min-h-12 w-full rounded-lg border border-line bg-panel p-1.5 text-left text-xs'>
                                        <span className='font-semibold text-soft'>Daily scope</span>
                                        {c.scope.map(a=><span key={a.key} className='block break-words'>{a.title}</span>)}
                                    </button>}
                                    {c.count ? (
                                        <button type='button' onClick={() => onDay(c.d)} aria-label={`${r.o.code} on ${dayLabel(c.d, 'long')}: ${fmtH(c.hours)}, ${c.count} activities${c.conflict ? ', overlapping people' : ''}`}
                                            className={'flex min-h-14 w-full flex-col justify-between gap-1 rounded-lg border p-1.5 text-left text-xs ' + (c.conflict ? 'border-red-500/60 bg-red-500/10 text-red-700' : c.critical ? 'border-amber-500/60 bg-amber-500/10 text-ink' : 'border-brand/30 bg-brand/5 text-ink')}>
                                            <span className='flex items-center gap-1 font-semibold tabular-nums'>{c.conflict && <TriangleAlert size={12} aria-hidden />}{fmtH(c.hours)}</span>
                                            <span className='block h-1.5 w-full overflow-hidden rounded-full bg-line'><span className={'block h-full rounded-full ' + (c.conflict ? 'bg-red-500' : c.critical ? 'bg-amber-500' : 'bg-brand')} style={{ width: Math.max(6, (100 * c.hours) / max) + '%' }} /></span>
                                            <span className='text-soft'>{c.count} act.{c.changed ? ' · changed' : ''}</span>
                                        </button>
                                    ) : c.scope.length?null:<span aria-hidden className='block min-h-14 rounded-lg border border-dashed border-line/70' />}
                                </td>
                            ))}
                            <td className='border-b border-line p-2 text-right align-top text-sm font-semibold tabular-nums'>{fmtH(r.total)}</td>
                        </tr>
                        {tree.expanded.has(r.o.code)&&<WeekDetails days={days} zone={zone} onDay={onDay} tree={tree}
                            activities={insight.activities.filter(a=>a.woCode===r.o.code).map(a=>({...a,...r.items.find(i=>i.key===a.key)}))}/>}
                        </Fragment>
                    ))}
                    {!rows.length && <tr><td colSpan={days.length + 2} className='p-4 text-sm text-soft'>No work orders are mapped to this window.</td></tr>}
                </tbody>
                <tfoot className='sticky bottom-0 z-20 bg-page'>
                    <tr>
                        <th scope='row' className='sticky left-0 z-30 border-r border-t border-line bg-page p-2 text-left text-xs font-semibold text-soft'>Day total</th>
                        {days.map((d, i) => {
                            const conflicts = perDay[i].filter(a => scenario.overlapKeys.has(a.key)).length;
                            return <td key={d} className='border-t border-line p-2 text-center text-xs'><span className='block font-semibold tabular-nums'>{fmtH(dayTotals[i])}</span>{conflicts > 0 && <span className='text-red-600'>{conflicts} overlap</span>}</td>;
                        })}
                        <td className='border-t border-line p-2 text-right text-xs font-semibold tabular-nums'>{fmtH(dayTotals.reduce((n, h) => n + h, 0))}</td>
                    </tr>
                </tfoot>
            </table>
            {unscheduled.length > 0 && (
                <section className='m-3 space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3'>
                    <h3 className='text-sm font-semibold text-ink'>Not yet placed in time · {unscheduled.length}</h3>
                    <p className='text-xs text-soft'>These activities have neither an execution window nor verified personnel times. Plan them in Scheduling first.</p>
                    <ul className='space-y-1'>
                        {unscheduled.slice(0, 60).map(a => <li key={a.key} className='flex flex-wrap justify-between gap-2 border-t border-line pt-1 text-xs'><span className='min-w-0 break-words'><b className='font-mono'>{a.woCode}</b> · {a.title}</span><span className='text-soft'>{fmtH(a.hours)}{a.dueDate ? ' · due ' + a.dueDate : ''}</span></li>)}
                    </ul>
                </section>
            )}
        </div>
    );
}

type Row =
    | { type: 'equipment'; y: number }
    | { type: 'order'; y: number; code: string; title: string; start: number; end: number; hours: number }
    | { type: 'activity'; y: number; a: Scheduled }
    | { type: 'task'; y:number; a:Scheduled; step:ReturnType<typeof taskBars>[number] };

function DayGantt({ insight, scenario, names, day, onDay, onEdit, lockReason, onFocusOrder,rotated,compact,onStaff,staffingConflict,...tree }: Props & Tree & {rotated:boolean;compact:boolean}) {
    const wide = useWide(), LEFT = compact?210:wide?264:150;
    const zone = insight.timeZone, s = scenario.settings;
    const [zoom, setZoom] = useState(compact?2:wide ? 3 : 2), pxh = ZOOMS[zoom];
    const [links, setLinks] = useState(true), [criticalOnly, setCriticalOnly] = useState(false), [focus, setFocus] = useState('');
    const [selected, selectActivity] = useState('');
    const [selectedStep,setStep]=useState<number>();
    const setSelected=(key:string,index?:number)=>{selectActivity(key);setStep(index);};
    const [legend,setLegend]=useState(!compact);
    useEffect(()=>{if(staffingConflict){selectActivity('');setStep(undefined);}},[staffingConflict]);
    const [preview, setPreview] = useState<{ key: string; start: number } | null>(null);
    const drag = useRef<{ key: string; pointer:number; origin:number;scroll:number; start0: number; moved: boolean } | null>(null), previewRef = useRef(preview), suppress = useRef(false);
    const scroller = useRef<HTMLDivElement>(null);
    previewRef.current = preview;
    const from = zonedEpoch(day, s.axisStartHour * 60, zone), to = zonedEpoch(day, s.axisEndHour * 60, zone);
    const width = Math.max(120, ((to - from) / HOUR) * pxh);
    const x = (ms: number) => ((Math.min(Math.max(ms, from), to) - from) / HOUR) * pxh;
    const ticks = Array.from({ length: s.axisEndHour - s.axisStartHour + 1 }, (_, i) => s.axisStartHour + i);
    const every = pxh < 32 ? 3 : pxh < 48 ? 2 : 1;
    const items = scenario.scheduled
        .map(a => (preview && preview.key === a.key ? { ...a, start: preview.start, end: preview.start + a.hours * HOUR } : a))
        .filter(a => a.end > from && a.start < to);
    const byOrder = new Map<string, Scheduled[]>();
    for (const a of items) byOrder.set(a.woCode, [...(byOrder.get(a.woCode) || []), a]);
    const rows: Row[] = [];
    let y = 0;
    rows.push({ type: 'equipment', y }); y += EQUIP_ROW;
    for (const o of insight.orders) {
        const code=o.code,list=byOrder.get(code);
        if(!list?.length)continue;
        list.sort((p, q) => p.seq - q.seq || p.start - q.start);
        rows.push({ type: 'order', y, code, title: o?.title || '', start: Math.min(...list.map(a => a.start)), end: Math.max(...list.map(a => a.end)), hours: list.reduce((n, a) => n + a.hours, 0) }); y += ORDER_ROW;
        // Keep byOrder in dependency sequence for the SVG links.
        for (const a of displayOrder(list,tree.sort.activities)) {
            rows.push({ type:'activity', y, a }); y+=ACT_ROW;
            if(tree.expanded.has(a.key))for(const step of taskBars(tree.activityMap.get(a.key)??{},a,tree.sort.tasks)){
                rows.push({type:'task',y,a,step}); y+=44;
            }
        }
    }
    const height = y;
    const rowOf = new Map(rows.flatMap(r => (r.type === 'activity' ? [[r.a.key, r] as const] : [])));
    const nowX = Date.now() > from && Date.now() < to ? x(Date.now()) : null;
    const focusBands = focus ? (insight.people.find(p => p.id === focus)?.days[day]?.spans || []).map(sp => ({ start: x(Date.parse(sp.start)), end: x(Date.parse(sp.end)) })).filter(b => b.end > b.start) : [];
    const ours = items.map(a => ({ start: a.start, end: a.end }));
    const others = insight.equipment.other.map(o => ({ ...o, s: Date.parse(o.start), e: Date.parse(o.end) })).filter(o => o.e > from && o.s < to);
    const people = [...new Set(scenario.scheduled.flatMap(a => a.personnel))].sort((p, q) => (names[p] || p).localeCompare(names[q] || q));

    // Scroll to the first activity of the day on open.
    useEffect(() => {
        const first = Math.min(...scenario.scheduled.filter(a => a.end > from && a.start < to).map(a => a.start));
        if (scroller.current && Number.isFinite(first)) scroller.current.scrollLeft = Math.max(0, x(first) - 24);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [day,zoom]);

    const [moveError,setMoveError]=useState('');
    const shift=(key:string,at:number|null)=>{
        if(at!==null){
            if(at<Date.now()){setMoveError('Choose a future start time.');return;}
            const next=localParts(at,zone).day;
            if(!insight.days.includes(next)){setMoveError('Choose a day in this maintenance week.');return;}
            if(next!==day)onDay(next);
            else if(scroller.current){
                const el=scroller.current;
                if(x(at)<el.scrollLeft||x(at)>el.scrollLeft+el.clientWidth-LEFT-60)el.scrollLeft=Math.max(0,x(at)-40);
            }
        }
        setMoveError('');onEdit(key,at);
    };
    const down = (e: ReactPointerEvent<HTMLButtonElement>, a: Scheduled) => {
        if (e.button !== 0 || !e.isPrimary || lockReason(a)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        suppress.current=false;
        drag.current = { key: a.key, pointer:e.pointerId, origin:chartDelta(e.clientX,e.clientY,rotated),scroll:scroller.current?.scrollLeft||0,start0:a.start,moved:false };
    };
    const move = (e: ReactPointerEvent<HTMLButtonElement>) => {
        const d=drag.current,el=scroller.current;
        if(!d||e.pointerId!==d.pointer||!el)return;
        const position=chartDelta(e.clientX,e.clientY,rotated),dx=position-d.origin;
        if(!d.moved&&Math.abs(dx)<6)return;
        d.moved=true;
        const rect=el.getBoundingClientRect(),offset=position-(rotated?rect.top:rect.left);
        if(offset>el.clientWidth-30)el.scrollLeft+=12;
        if(offset<LEFT+22)el.scrollLeft-=12;
        const at=snap(d.start0+(dx+el.scrollLeft-d.scroll)/pxh*HOUR,s.snapMinutes);
        // Keep the grabbed bar mounted through pointer-up, even at the day boundary.
        const p={key:d.key,start:Math.max(from,Math.min(at,to-s.snapMinutes*60000))};
        previewRef.current=p;setPreview(p);
    };
    const up = (e:ReactPointerEvent<HTMLButtonElement>) => {
        const d=drag.current,p=previewRef.current;
        if(!d||e.pointerId!==d.pointer)return;
        drag.current=null;
        if(d.moved&&p){
            if(d.start0!==p.start)shift(d.key,p.start);
            suppress.current=true;
        }
        previewRef.current=null;setPreview(null);
    };
    const keyMove = (e: KeyboardEvent<HTMLButtonElement>, a: Scheduled) => {
        if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || lockReason(a)) return;
        e.preventDefault();
        shift(a.key, a.start + (e.key === 'ArrowRight' ? 1 : -1) * s.snapMinutes * 60000);
    };
    const sel = scenario.scheduled.find(a => a.key === selected) || null;
    const dayIndex = insight.days.indexOf(day);
    const detail=sel&&selectedStep?taskBars(tree.activityMap.get(sel.key)??{},sel,tree.sort.tasks).find(step=>step.index===selectedStep):undefined;

    return (
        <div className='relative flex h-full min-h-0 flex-col'>
            {moveError&&<button className="min-h-11 bg-panel text-sm text-danger" onClick={()=>setMoveError('')}>{moveError} · Dismiss</button>}
            {preview&&<output className="pointer-events-none absolute right-2 top-1 z-40 rounded-lg bg-brand px-3 py-2 font-semibold text-onbrand">{clock(preview.start,zone)}</output>}
            <div className='relative flex shrink-0 items-center gap-1 overflow-x-auto overscroll-x-contain border-b border-line bg-page px-2 py-0.5 [scrollbar-width:none] [&>*]:shrink-0'>
                <button type='button' aria-label='Previous day' disabled={dayIndex <= 0} onClick={() => onDay(insight.days[dayIndex - 1])} className='flex h-11 w-11 items-center justify-center rounded-lg border border-line disabled:opacity-40'><ChevronLeft size={18} /></button>
                <p className='min-w-[6.5rem] flex-1 whitespace-nowrap px-1 text-sm font-semibold text-ink'>{wide ? dayLabel(day, 'long') : dayLabel(day) + ' ' + monthDay(day)}</p>
                <button type='button' aria-label='Next day' disabled={dayIndex >= insight.days.length - 1} onClick={() => onDay(insight.days[dayIndex + 1])} className='flex h-11 w-11 items-center justify-center rounded-lg border border-line disabled:opacity-40'><ChevronRight size={18} /></button>
                <button type='button' aria-label='Zoom out' disabled={zoom === 0} onClick={() => setZoom(z => Math.max(0, z - 1))} className='flex h-11 w-11 items-center justify-center rounded-lg border border-line disabled:opacity-40'><ZoomOut size={18} /></button>
                <button type='button' aria-label='Zoom in' disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(z => Math.min(ZOOMS.length - 1, z + 1))} className='flex h-11 w-11 items-center justify-center rounded-lg border border-line disabled:opacity-40'><ZoomIn size={18} /></button>
                <button type='button' aria-pressed={links} aria-label='Show finish-to-start links' onClick={() => setLinks(v => !v)} className={'flex h-11 w-11 items-center justify-center rounded-lg border ' + (links ? 'border-brand bg-brand/10 text-brand' : 'border-line text-soft')}><Link2 size={18} /></button>
                <button type='button' aria-pressed={criticalOnly} aria-label='Highlight the critical path' onClick={() => setCriticalOnly(v => !v)} className={'flex h-11 w-11 items-center justify-center rounded-lg border ' + (criticalOnly ? 'border-amber-500 bg-amber-500/10 text-amber-600' : 'border-line text-soft')}><Route size={18} /></button>
                <MntSelect data-native-select label='Focus on a person' hideLabel value={focus} onChange={e => setFocus(e.target.value)} className='w-44'>
                    <option value=''>All people</option>
                    {people.map(p => <option key={p} value={p}>{(s.criticalPeople.includes(p) ? '★ ' : '') + (names[p] || p)}</option>)}
                </MntSelect>
                <button type="button" aria-expanded={legend} onClick={()=>setLegend(v=>!v)} className="min-h-11 rounded-lg border border-line px-2 text-xs font-semibold">Legend</button>
            </div>
            {legend&&<div className="shrink-0 text-xs text-soft">
            <p className="px-2 py-1">Drag an activity or tap to set its start. Approximate task times use an equal share of the activity.</p>
            <div className='flex shrink-0 gap-3 overflow-x-auto border-b border-line px-2 py-1 text-xs text-soft [scrollbar-width:none]' aria-label='Legend'>
                <span className='flex shrink-0 items-center gap-1'><i className='inline-block h-3 w-5 rounded border border-brand/60 bg-brand/25' />Activity</span>
                <span className='flex shrink-0 items-center gap-1'><i className='relative inline-block h-3 w-5 overflow-hidden rounded bg-brand'><i className='absolute inset-y-0 left-0 w-1 bg-amber-400' /></i>Critical path</span>
                <span className='flex shrink-0 items-center gap-1'><i className='inline-block h-3 w-5 rounded bg-red-600' />Same person overlaps</span>
                <span className='flex shrink-0 items-center gap-1'><i className='inline-block h-3 w-5 rounded outline-dashed outline-2 outline-amber-500' />Changed</span>
                <span className='flex shrink-0 items-center gap-1'><i className='inline-block h-3 w-5 rounded bg-emerald-600' />Done</span>
                <span className='flex shrink-0 items-center gap-1'><i className='inline-block h-px w-5 bg-soft' />Float</span>
                {focus && <span className='flex shrink-0 items-center gap-1'><i className='inline-block h-3 w-5 rounded bg-emerald-500/20' />{(names[focus] || focus) + ' on shift'}</span>}
            </div>
            </div>}
            <div ref={scroller} aria-label="Activity timeline"  className='min-h-0 flex-1 overflow-auto overscroll-contain'>
                <div className='relative' style={{ width: LEFT + width }}>
                    <div className='sticky top-0 z-30 flex' style={{ height: compact?28:HEAD }}>
                        <div className='sticky left-0 z-40 flex shrink-0 items-end border-b border-r border-line bg-page px-2 pb-1 text-xs font-semibold text-soft' style={{ width: LEFT }}>Order · activity</div>
                        <div className='relative shrink-0 border-b border-line bg-page' style={{ width }}>
                            {focusBands.map((b, i) => <span key={i} aria-hidden className='absolute inset-y-0 bg-emerald-500/20' style={{ left: b.start, width: b.end - b.start }} />)}
                            {ticks.filter(h => (h - s.axisStartHour) % every === 0).map(h => <span key={h} className={'absolute bottom-1 whitespace-nowrap px-1 text-xs tabular-nums text-soft ' + (h === s.axisStartHour ? '' : h === s.axisEndHour ? '-translate-x-full' : '-translate-x-1/2')} style={{ left: (h - s.axisStartHour) * pxh }}>{String(h % 24).padStart(2, '0')}{pxh >= 64 ? ':00' : ''}</span>)}
                        </div>
                    </div>
                    <div className='relative' style={{ height }}>
                        <div aria-hidden className='pointer-events-none absolute inset-y-0' style={{ left: LEFT, width }}>
                            {focusBands.map((b, i) => <span key={i} className='absolute inset-y-0 bg-emerald-500/10' style={{ left: b.start, width: b.end - b.start }} />)}
                            {ticks.map(h => <span key={h} className='absolute inset-y-0 border-l border-line/60' style={{ left: (h - s.axisStartHour) * pxh }} />)}
                            {nowX !== null && <span className='absolute inset-y-0 w-0.5 bg-danger' style={{ left: nowX }} title='Now' />}
                        </div>
                        {links && s.sequence === 'order' && (
                            <svg aria-hidden className='pointer-events-none absolute top-0 text-soft' style={{ left: LEFT }} width={width} height={height}>
                                <defs><marker id='mw-arrow' viewBox='0 0 8 8' refX='7' refY='4' markerWidth='6' markerHeight='6' orient='auto'><path d='M0,0 L8,4 L0,8 z' fill='currentColor' /></marker></defs>
                                {[...byOrder.values()].flatMap(list => list.slice(1).map((b, i) => {
                                    const a = list[i], ra = rowOf.get(a.key), rb = rowOf.get(b.key);
                                    if (!ra || !rb) return null;
                                    const x1 = x(a.end), y1 = ra.y + ACT_ROW / 2, x2 = x(b.start), y2 = rb.y + ACT_ROW / 2, hot = scenario.critical.has(a.key) && scenario.critical.has(b.key);
                                    const d = x2 >= x1 + 10 ? `M${x1},${y1} H${x1 + 6} V${y2} H${x2 - 1}` : `M${x1},${y1} H${x1 + 6} V${y1 + ACT_ROW / 2} H${x2 - 8} V${y2} H${x2 - 1}`;
                                    return <path key={a.key + '>' + b.key} d={d} fill='none' stroke='currentColor' strokeWidth={hot ? 2 : 1.25} className={hot ? 'text-amber-500' : ''} markerEnd='url(#mw-arrow)' />;
                                }))}
                            </svg>
                        )}
                        {rows.map(r => {
                            if (r.type === 'equipment') return (
                                <div key='equipment' className='absolute left-0 flex' style={{ top: r.y, height: EQUIP_ROW }}>
                                    <div className='sticky left-0 z-20 flex shrink-0 flex-col justify-center border-b border-r border-line bg-panel px-2' style={{ width: LEFT }}>
                                        <span className='truncate text-xs font-semibold text-ink'>{insight.equipment.code || 'Equipment'}</span>
                                        <span className='truncate text-xs text-soft'>{insight.equipment.name}</span>
                                    </div>
                                    <div className='relative shrink-0 border-b border-line bg-panel/60' style={{ width }}>
                                        {ours.map((o, i) => <span key={i} aria-hidden className='absolute top-3 h-4 rounded bg-brand/40' style={{ left: x(o.start), width: Math.max(2, x(o.end) - x(o.start)) }} />)}
                                        {others.map(o => {
                                            const clash = ours.some(q => q.start < o.e && o.s < q.end);
                                            return <span key={o.start + o.end + o.windowId} title={`${o.windowId ? o.windowId + ' · ' : ''}${o.title}${clash ? ' · overlaps this window' : ''}`} className={'absolute top-2 h-6 rounded border text-xs ' + (clash ? 'border-red-600 bg-red-500/30' : 'border-line bg-[repeating-linear-gradient(45deg,transparent,transparent_4px,rgb(var(--c-line))_4px,rgb(var(--c-line))_6px)]')} style={{ left: x(o.s), width: Math.max(4, x(o.e) - x(o.s)) }} />;
                                        })}
                                    </div>
                                </div>
                            );
                            if (r.type === 'order') return (
                                <div key={'o' + r.code} className='absolute left-0 flex' style={{ top: r.y, height: ORDER_ROW }}>
                                    <button type='button' onClick={() => onFocusOrder(r.code)} aria-label={'Open ' + r.code + ' tasks, steps and closure'} className='sticky left-0 z-20 flex shrink-0 items-center gap-2 border-b border-r border-line bg-page px-2 text-left hover:bg-panel' style={{ width: LEFT }}>
                                        <span className='min-w-0'>
                                            <span className='block truncate font-mono text-xs font-semibold text-brandsoft'>{r.code} ›</span>
                                            <span className='block truncate text-xs text-soft'>{r.title} · {fmtH(r.hours)}</span>
                                        </span>
                                    </button>
                                    <div className='relative shrink-0 border-b border-line bg-brand/5' style={{ width }}>
                                        <span aria-hidden className='absolute top-[17px] h-1.5 rounded-full bg-brand/60' style={{ left: x(r.start), width: Math.max(4, x(r.end) - x(r.start)) }} />
                                        <span className='absolute top-1 whitespace-nowrap text-xs tabular-nums text-soft' style={{ left: Math.min(width - 90, x(r.start)) }}>{clock(r.start, zone)}–{clock(r.end, zone)}</span>
                                    </div>
                                </div>
                            );
                            if(r.type==='task'){
                                const {a,step}=r, start=x(step.start), end=x(step.end);
                                const info=step.index+'. '+step.title+' · '+clock(step.start,zone)+'–'+clock(step.end,zone)+' · '+(step.estimated?'estimated ':'')+fmtH(step.hours)+(step.done?' · done':'');
                                return <div key={a.key+'-task-'+step.index} className="absolute left-0 flex" style={{top:r.y,height:44}}>
                                    <button className="sticky left-0 z-20 flex shrink-0 items-center border-b border-r border-line bg-panel pl-5 pr-1 text-left text-xs" style={{width:LEFT}}
                                        aria-label={info} title={info} onClick={()=>setSelected(a.key,step.index)}>
                                        <span className="line-clamp-2 break-words">{step.done?'✓ ':''}{step.index}. {step.title}</span>
                                    </button>
                                    <div className="relative shrink-0 border-b border-line" style={{width}}>
                                        {end>start&&<button type="button" title={info} aria-label={info} className="absolute inset-y-0 min-w-1 py-2" style={{left:start,width:end-start}} onClick={()=>setSelected(a.key,step.index)}>
                                            <span className="block truncate rounded-md border border-brand/60 bg-brand/10 px-1 py-1 text-xs text-ink">{step.done?'✓ ':''}{step.estimated?'≈ ':''}{fmtH(step.hours)}</span>
                                        </button>}
                                    </div>
                                </div>;
                            }
                            const a = r.a, conflicts = scenario.overlapKeys.get(a.key) || [], crit = scenario.critical.has(a.key), lock = lockReason(a);
                            const done = ['completed', 'partial', 'not_executed'].includes(a.status), float = scenario.float[a.key] || 0;
                            const focusHit = !focus || a.personnel.includes(focus), dim = !focusHit || (criticalOnly && !crit);
                            const left = x(a.start), barW = Math.max(6, x(a.end) - left), floatW = !crit && float > 0 ? Math.min(width - left - barW, (float / 60) * pxh) : 0;
                            const tone = done ? 'bg-emerald-600 text-emerald-50' : conflicts.length && focusHit ? 'bg-red-600 text-red-50' : crit ? 'bg-brand text-onbrand' : 'border border-brand/60 bg-brand/25 text-ink';
                            const label = `${a.woCode} ${a.title}, ${clock(a.start, zone)} to ${clock(a.end, zone)}, ${fmtH(a.hours)}${crit ? ', critical path' : ''}${conflicts.length ? ', same person overlap' : ''}${lock ? ', locked' : ', use arrow keys to move'}`;
                            return (
                                <div key={a.key} className='absolute left-0 flex' style={{ top: r.y, height: ACT_ROW }}>
                                    <div className={'sticky left-0 z-20 flex shrink-0 border-b border-r border-line px-2 ' + (selected === a.key ? 'bg-panel' : 'bg-page')} style={{ width: LEFT }}>
                                        {!!tree.activityMap.get(a.key)?.steps?.length&&<Expand id={a.key} tree={tree} name={a.title}/>}
                                        <button type='button' onClick={() => setSelected(a.key)} className='min-w-0 flex-1 text-left'>
                                            <span className='flex items-center gap-1 text-xs text-soft'>
                                                <span className='tabular-nums'>#{a.seq + 1}</span>
                                                {crit && <Route size={12} className='shrink-0 text-amber-600' aria-label='Critical path' />}
                                                {conflicts.length > 0 && <TriangleAlert size={12} className='shrink-0 text-red-600' aria-label='Overlap' />}
                                                {lock && <Lock size={12} className='shrink-0' aria-label='Locked' />}
                                                <span className='truncate tabular-nums'>{clock(a.start, zone)} · {fmtH(a.hours)}</span>
                                            </span>
                                            <span className='block truncate text-sm text-ink'>{a.title}</span>
                                            <span className='block truncate text-xs text-soft'>{a.personnel.map(p => (s.criticalPeople.includes(p) ? '★' : '') + (names[p] || p)).join(', ') || 'No people allocated'}</span>
                                        </button>
                                    </div>
                                    <div className='relative shrink-0 border-b border-line/60' style={{ width }}>
                                        {floatW > 2 && <span aria-hidden className='absolute top-1/2 h-px bg-soft' style={{ left: left + barW, width: floatW }}><i className='absolute -top-1 right-0 h-2 w-px bg-soft' /></span>}
                                        <button
                                            type='button'
                                            aria-label={label}
                                            title={label + (conflicts.length ? ' · ' + conflicts.map(c => `${names[c.person] || c.person} ${c.minutes} min`).join('; ') : '') + (lock ? ' · ' + lock : '')}
                                            onClick={() => { if (suppress.current) { suppress.current = false; return; } setSelected(a.key); }}
                                            onPointerDown={e => down(e, a)}
                                            onPointerMove={move}
                                            onPointerUp={up}
                                            onPointerCancel={() => { drag.current = null;previewRef.current=null;setPreview(null); }}
                                            onKeyDown={e => keyMove(e, a)}
                                            className={'absolute top-2 flex h-10 items-center gap-1 overflow-hidden rounded-lg pl-2 pr-1 text-left text-xs font-medium shadow-sm transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ' + tone
                                                + (a.moved ? ' outline-dashed outline-2 outline-offset-1 outline-amber-500' : '')
                                                + (selected === a.key ? ' ring-2 ring-ink ring-offset-1 ring-offset-page' : '')
                                                + (dim ? ' opacity-30' : '') + (lock ? ' cursor-default' : ' cursor-grab active:cursor-grabbing')}
                                            style={{ left, width: barW,touchAction:lock?'auto':'none',userSelect:'none' }}
                                        >
                                            {crit && !done && <i aria-hidden className='absolute inset-y-0 left-0 w-1.5 bg-amber-400' />}
                                            {a.start < from && <ChevronLeft size={12} className='shrink-0' aria-hidden />}
                                            <span className='truncate'>{barW > 64 ? a.title : fmtH(a.hours)}</span>
                                            {a.end > to && <ChevronRight size={12} className='ml-auto shrink-0' aria-hidden />}
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                        {rows.length <= 1 && <p className='absolute left-2 top-14 text-sm text-soft'>No activities on this day.</p>}
                    </div>
                </div>
            </div>
            {sel && <ActivityEditor key={sel.key} a={sel} detail={detail} insight={insight} scenario={scenario} names={names} lock={lockReason(sel)} onStaff={onStaff} onEdit={shift} onClose={() => setSelected('')} />}
        </div>
    );
}

function ActivityEditor({ a, insight, scenario, names, lock, onEdit, onClose,onStaff,detail }: { detail?:ReturnType<typeof taskBars>[number];onStaff:Props['onStaff'];a: Scheduled; insight: WindowInsight; scenario: Scenario; names: Record<string, string>; lock: string; onEdit: Props['onEdit']; onClose: () => void }) {
    const zone = insight.timeZone, s = scenario.settings, at = localParts(a.start, zone);
    const bookedDay=insight.days.includes(at.day)?at.day:insight.days[0];
    const [day, setDay] = useState(bookedDay);
    const [time, setTime] = useState(clock(a.start, zone));
    const [error, setError] = useState('');
    // Refreshing the same week after inspecting the rota must retain an unsubmitted start.
    useEffect(() => { setDay(bookedDay); setTime(clock(a.start, zone)); }, [a.start, zone, bookedDay]);
    const original = insight.activities.find(x => x.key === a.key)?.start ?? null;
    const conflicts = scenario.overlapKeys.get(a.key) || [];
    const pushedBy = a.pushedBy ? scenario.scheduled.find(x => x.key === a.pushedBy) : undefined;
    const edited = scenario.edits[a.key] !== undefined;
    const commit = (staff?:'employee'|'rota') => {
        const m = /^(\d{2}):(\d{2})$/.exec(time);
        if (!m) return setError('Enter a start time as HH:MM.');
        const minute = Number(m[1]) * 60 + Number(m[2]);
        if (Number(m[1]) > 23 || Number(m[2]) > 59) return setError('Enter a valid time of day.');
        if (minute % s.snapMinutes !== 0) return setError(`Start times snap to ${s.snapMinutes} minutes.`);
        const at = zonedEpoch(day, minute, zone);
        if (at < Date.now()) return setError('Choose a time in the future.');
        setError('');
        if(staff)onStaff?.(staff,a,at);
        else onEdit(a.key, at);
    };
    const nudge = (minutes: number) => { const next = a.start + minutes * 60000; if (next < Date.now()) return setError('That would move the activity into the past.'); setError(''); onEdit(a.key, next); };
    return (
        <section aria-label='Activity details' className='absolute inset-y-0 right-0 z-40 w-full max-w-[21rem] space-y-2 overflow-y-auto overscroll-contain border-l border-line bg-panel p-3 shadow-xl'>
            <div className='flex items-start gap-2'>
                <div className='min-w-0 flex-1'>
                    <p className='font-mono text-xs text-brandsoft'>{a.woCode} · activity {a.seq + 1}{a.windowId ? ' · ' + a.windowId : ''}</p>
                    <h3 className='break-words text-sm font-semibold text-ink'>{a.title}</h3>
                    <p className='text-xs text-soft'>{clock(a.start, zone)}–{clock(a.end, zone)} · {fmtH(a.hours)} · {a.status.replaceAll('_', ' ')}{scenario.critical.has(a.key) ? ' · critical path' : ` · float ${scenario.float[a.key] || 0} min`}</p>
                </div>
                <button type='button' aria-label='Close activity details' onClick={onClose} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line'><X size={18} /></button>
            </div>
            {detail&&<div className="rounded-lg border border-line bg-page p-2 text-sm">
                <p className="break-words font-semibold">Task {detail.index} · {detail.title}</p>
                <p className="text-xs text-soft">{clock(detail.start,zone)}–{clock(detail.end,zone)} · {detail.estimated?'Estimated ':''}{fmtH(detail.hours)}{detail.done?' · Done':''}</p>
                <p className="text-xs">Moving the activity shifts all its tasks together.</p>
            </div>}
            {pushedBy && <p className='text-xs text-amber-600'>Held after {pushedBy.woCode} · {pushedBy.title} ({s.sequence === 'order' ? 'order sequence' : 'person sequence'}).</p>}
            {conflicts.length > 0 && <Alert tone='error'>{conflicts.map(c => `${names[c.person] || c.person} also works on ${scenario.scheduled.find(x => x.key === c.other)?.title || c.other} for ${c.minutes} min at the same time.`).join(' ')}</Alert>}
            <ul className='flex flex-wrap gap-1'>
                {a.personnel.map(p => (
                    <li key={p} className={'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ' + (conflicts.some(c => c.person === p) ? 'border-red-500/50 bg-red-500/10 text-red-700' : 'border-line bg-page text-ink')}>
                        {s.criticalPeople.includes(p) && <Star size={12} className='text-amber-500' aria-label='Registered critical person' />}{names[p] || p}{scenario.criticalPeople.includes(p) ? ' · on critical path' : ''}
                    </li>
                ))}
                {!a.personnel.length && <li className='text-xs text-amber-600'>No people allocated</li>}
            </ul>
            {lock ? <p className='flex items-center gap-1 text-xs text-soft'><Lock size={12} aria-hidden />{lock}</p> : (
                <div className='space-y-2'>
                    <div className='grid grid-cols-2 gap-2'>
                        <MntSelect data-native-select label='Day' value={day} onChange={e => setDay(e.target.value)}>
                            {insight.days.map(d => <option key={d} value={d}>{dayLabel(d, 'long')}</option>)}
                        </MntSelect>
                        <Field label='Start time' type='time' step={s.snapMinutes * 60} value={time} error={error || undefined} onChange={e => setTime(e.target.value)} />
                    </div>
                    <div className='flex flex-wrap gap-1'>
                        <Button onClick={()=>commit()}>Set start</Button>
                        {[...new Set([-60,-s.snapMinutes,s.snapMinutes,60])].map(m => <Button key={m} variant='secondary' onClick={() => nudge(m)} aria-label={(m > 0 ? 'Later by ' : 'Earlier by ') + Math.abs(m) + ' minutes'}>{(m > 0 ? '+' : '−') + (Math.abs(m) === 60 ? '1 h' : Math.abs(m) + ' min')}</Button>)}
                        {edited && <Button variant='secondary' onClick={() => onEdit(a.key, null)}><Undo2 size={16} />Undo</Button>}
                    </div>
                    {onStaff&&<div className="flex flex-wrap gap-1">
                        <Button variant="secondary" onClick={()=>commit('rota')}>Duty rota</Button>
                        {insight.activities.find(i=>i.key===a.key)?.canAllocate&&<Button variant="secondary" onClick={()=>commit('employee')}>Change employee</Button>}
                    </div>}
                    <p className='text-xs text-soft'>Saved start {original !== null ? clock(original, zone) + ' ' + dayLabel(localParts(original, zone).day) : 'none'}. Changes save on their own a moment after you stop adjusting (Undo is offered after each save). Saving rechecks people, intervals, equipment and safety.</p>
                </div>
            )}
        </section>
    );
}
