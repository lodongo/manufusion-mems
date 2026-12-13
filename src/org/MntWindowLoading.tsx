import { useMemo, useState } from 'react';
import { Star, TriangleAlert, Users, Wrench, X } from 'lucide-react';
import RichTable, { type Column } from '../components/RichTable';
import { addDays, busyHours, hoursInDay, loadTone, loadingPercent, personDayLoad, zonedEpoch, type LoadTone } from '../shared/maintenanceWindowPlan';
import { PmSegments } from './mntPmUi';
import { clock, dayLabel, fmtH, monthDay, type Scenario, type WindowInsight } from './mntWindowTypes';

const TONE_CELL: Record<LoadTone, string> = {
    neutral: 'border-line bg-page text-soft',
    success: 'border-emerald-600/40 bg-emerald-600/10 text-ink',
    warn: 'border-amber-500/50 bg-amber-500/15 text-ink',
    danger: 'border-red-500/60 bg-red-500/15 text-red-700',
};
const TONE_BAR: Record<LoadTone, string> = { neutral: 'bg-line', success: 'bg-emerald-600', warn: 'bg-amber-500', danger: 'bg-red-500' };
const pctText = (p: number | null) => (p === null ? '—' : Math.round(p) + '%');
const HATCH = 'bg-[repeating-linear-gradient(45deg,transparent,transparent_3px,rgb(var(--c-muted)/0.45)_3px,rgb(var(--c-muted)/0.45)_5px)]';

/** Hour labels aligned with DayStrip (label column of the given width on the left). */
function StripAxis({ labelWidth }: { labelWidth: string }) {
    return (
        <div aria-hidden className='flex items-center gap-2 text-xs tabular-nums text-soft'>
            <span className={labelWidth + ' shrink-0'} />
            <div className='relative h-4 min-w-0 flex-1'>{[0, 6, 12, 18, 24].map(h => <span key={h} className={'absolute ' + (h === 0 ? '' : h === 24 ? '-translate-x-full' : '-translate-x-1/2')} style={{ left: (100 * h) / 24 + '%' }}>{String(h).padStart(2, '0')}</span>)}</div>
        </div>
    );
}

function Tile({ label, value, tone = 'neutral' }: { label: string; value: string | number; tone?: LoadTone }) {
    return <div className={'rounded-xl border p-2 ' + TONE_CELL[tone]}><p className='text-xs text-soft'>{label}</p><p className='text-lg font-semibold tabular-nums'>{value}</p></div>;
}

/** A 24-hour strip of one local day: shift (green band), this window (brand, red when overlapping), other bookings (hatched). */
function DayStrip({ day, zone, shift, ours, other }: { day: string; zone: string; shift: { start: number; end: number }[]; ours: { start: number; end: number; hot?: boolean; title?: string }[]; other: { start: number; end: number; title?: string }[] }) {
    const from = zonedEpoch(day, 0, zone), to = zonedEpoch(addDays(day, 1), 0, zone), span = to - from;
    const pos = (s: { start: number; end: number }) => ({ left: (100 * (Math.max(s.start, from) - from)) / span + '%', width: (100 * (Math.min(s.end, to) - Math.max(s.start, from))) / span + '%' });
    const inDay = (s: { start: number; end: number }) => s.end > from && s.start < to;
    return (
        <div className='relative h-8 overflow-hidden rounded-md border border-line bg-page'>
            {[6, 12, 18].map(h => <span key={h} aria-hidden className='absolute inset-y-0 border-l border-line/70' style={{ left: (100 * h) / 24 + '%' }} />)}
            {shift.filter(inDay).map((s, i) => <span key={'s' + i} aria-hidden className='absolute inset-y-0 bg-emerald-500/20' style={pos(s)} />)}
            {other.filter(inDay).map((s, i) => <span key={'x' + i} title={s.title} className={'absolute top-1 h-6 rounded border border-line ' + HATCH} style={pos(s)} />)}
            {ours.filter(inDay).map((s, i) => <span key={'o' + i} title={s.title} className={'absolute top-1.5 h-5 rounded ' + (s.hot ? 'bg-red-600' : 'bg-brand')} style={pos(s)} />)}
        </div>
    );
}

type PersonDay = { key: string; id: string; name: string; group: string; critical: boolean; day: string; shift: number | null; fallback: boolean; leave: boolean; planned: number; other: number; total: number; pct: number | null; tone: LoadTone; overlaps: number };

/** Personnel loading against configured shift hours (falls back to the planner's shift hours when no rule applies). */
export function MntWindowResources({ insight, scenario, names, onToggleCritical, canConfigure }: { insight: WindowInsight; scenario: Scenario; names: Record<string, string>; onToggleCritical: (id: string) => void; canConfigure: boolean }) {
    const zone = insight.timeZone, s = scenario.settings;
    const [view, setView] = useState<'heat' | 'table'>('heat'), [person, setPerson] = useState('');
    const grid = useMemo(() => insight.people.map(p => {
        const cells: PersonDay[] = insight.days.map(day => {
            const d = p.days[day], fallback = !d?.configured;
            const shift = d?.leave && d?.shiftHours === 0 ? 0 : d?.shiftHours ?? s.shiftHours;
            const { planned } = personDayLoad(scenario.scheduled, p.id, day, zone);
            const other = p.other.reduce((n, o) => n + hoursInDay({ start: Date.parse(o.start), end: Date.parse(o.end) }, day, zone), 0);
            const total = planned + other, pct = shift > 0 ? loadingPercent(total, shift) : total > 0 ? 999 : null;
            const overlaps = scenario.scheduled.filter(a => a.personnel.includes(p.id) && hoursInDay(a, day, zone) > 0 && (scenario.overlapKeys.get(a.key) || []).some(c => c.person === p.id)).length;
            return { key: p.id + '_' + day, id: p.id, name: names[p.id] || p.name, group: p.group, critical: s.criticalPeople.includes(p.id), day, shift, fallback, leave: !!d?.leave, planned, other, total, pct, tone: overlaps ? 'danger' : loadTone(pct), overlaps };
        });
        return { p, cells, peak: Math.max(0, ...cells.map(c => c.pct ?? 0)) };
    }).sort((a, b) => Number(s.criticalPeople.includes(b.p.id)) - Number(s.criticalPeople.includes(a.p.id)) || b.peak - a.peak), [insight, scenario, names, s, zone]);
    const flat = grid.flatMap(g => g.cells);
    const over = flat.filter(c => c.tone === 'danger').length, overlapPairs = new Set([...scenario.overlapKeys.values()].flat().map(c => c.person)).size;
    const columns: Array<Column<PersonDay>> = [
        { key: 'name', label: 'Person', value: c => c.name },
        { key: 'group', label: 'Work group', value: c => c.group, hidden: true },
        { key: 'critical', label: 'Registered critical', value: c => (c.critical ? 'Yes' : 'No') },
        { key: 'day', label: 'Day', type: 'date', value: c => c.day },
        { key: 'shift', label: 'Shift hours', type: 'number', value: c => c.shift },
        { key: 'basis', label: 'Shift basis', value: c => (c.leave ? 'Approved leave' : c.fallback ? 'Planner default' : 'Workforce shift rule') },
        { key: 'planned', label: 'This window (h)', type: 'number', value: c => Math.round(c.planned * 100) / 100 },
        { key: 'other', label: 'Other windows (h)', type: 'number', value: c => Math.round(c.other * 100) / 100 },
        { key: 'total', label: 'Total (h)', type: 'number', value: c => Math.round(c.total * 100) / 100 },
        { key: 'pct', label: 'Loading %', type: 'number', value: c => c.pct, render: c => <span className={'rounded-full border px-2 py-0.5 text-xs font-semibold ' + TONE_CELL[c.tone]}>{pctText(c.pct)}</span> },
        { key: 'overlaps', label: 'Overlapping activities', type: 'number', value: c => c.overlaps },
    ];
    const sel = grid.find(g => g.p.id === person);
    return (
        <div className='flex h-full min-h-0 flex-col'>
            <div className='shrink-0 space-y-2 border-b border-line p-2'>
                <h2 className='flex items-center gap-2 text-sm font-semibold text-ink'><Users size={16} aria-hidden />Personnel loading against shift hours</h2>
                <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
                    <Tile label='People' value={insight.people.length} />
                    <Tile label='Overloaded person-days' value={over} tone={over ? 'danger' : 'success'} />
                    <Tile label='People double-booked' value={overlapPairs} tone={overlapPairs ? 'danger' : 'success'} />
                    <Tile label='Critical people' value={`${s.criticalPeople.length} · ${scenario.criticalPeople.length} on path`} tone={scenario.criticalPeople.length ? 'warn' : 'neutral'} />
                </div>
                <PmSegments label='Loading view' value={view} onChange={setView} items={[{ key: 'heat', label: 'Week heat map' }, { key: 'table', label: 'Table & Excel' }]} />
            </div>
            {view === 'table' ? (
                <div className='min-h-0 flex-1 p-2'>
                    <RichTable id='mnt-window-resource-loading' title='Resource loading' fileName={'resource_loading_' + insight.id} columns={columns} rows={flat} rowKey={c => c.key} height='h-full' rowClassName={c => (c.tone === 'danger' ? 'bg-red-500/5' : '')} empty='No people are allocated to this window.' />
                </div>
            ) : (
                <div className='min-h-0 flex-1 overflow-auto overscroll-contain'>
                    <table className='min-w-full border-separate border-spacing-0 text-sm'>
                        <caption className='sr-only'>Personnel loading per day</caption>
                        <thead className='sticky top-0 z-20 bg-page'>
                            <tr>
                                <th scope='col' className='sticky left-0 z-30 min-w-[9.5rem] border-b border-r border-line bg-page p-2 text-left text-xs font-semibold text-soft sm:min-w-[14rem]'>Person</th>
                                {insight.days.map(d => <th key={d} scope='col' className='min-w-[5.25rem] border-b border-line p-2 text-center text-xs font-semibold text-ink'>{dayLabel(d)}<span className='block font-normal text-soft'>{monthDay(d)}</span></th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {grid.map(({ p, cells }) => (
                                <tr key={p.id}>
                                    <th scope='row' className={'sticky left-0 z-10 border-b border-r border-line p-1 text-left font-normal ' + (person === p.id ? 'bg-brand/10' : 'bg-page')}>
                                        <div className='flex items-center gap-1'>
                                            <button type='button' aria-pressed={s.criticalPeople.includes(p.id)} disabled={!canConfigure} onClick={() => onToggleCritical(p.id)} aria-label={(s.criticalPeople.includes(p.id) ? 'Unregister ' : 'Register ') + (names[p.id] || p.name) + ' as a critical person'} className='flex h-11 w-9 shrink-0 items-center justify-center rounded-lg disabled:opacity-40'>
                                                <Star size={16} className={s.criticalPeople.includes(p.id) ? 'fill-amber-400 text-amber-500' : 'text-muted'} />
                                            </button>
                                            <button type='button' onClick={() => setPerson(v => (v === p.id ? '' : p.id))} className='min-h-11 min-w-0 flex-1 text-left'>
                                                <span className='block truncate text-sm font-medium text-ink'>{names[p.id] || p.name}</span>
                                                <span className='block truncate text-xs text-soft'>{p.group || 'Work group not set'}{scenario.criticalPeople.includes(p.id) ? ' · on critical path' : ''}</span>
                                            </button>
                                        </div>
                                    </th>
                                    {cells.map(c => (
                                        <td key={c.day} className='border-b border-line p-1'>
                                            <button type='button' onClick={() => setPerson(p.id)} aria-label={`${c.name}, ${dayLabel(c.day, 'long')}: ${fmtH(c.total)} of ${c.shift === null ? 'no' : fmtH(c.shift)} shift, ${pctText(c.pct)}${c.overlaps ? ', overlapping activities' : ''}`} className={'flex min-h-14 w-full flex-col justify-between rounded-lg border p-1.5 text-left text-xs ' + TONE_CELL[c.tone]}>
                                                <span className='flex items-center gap-1 font-semibold tabular-nums'>{c.overlaps > 0 && <TriangleAlert size={12} aria-hidden />}{c.leave ? 'Leave' : pctText(c.pct)}</span>
                                                <span className='block h-1.5 w-full overflow-hidden rounded-full bg-line'><span className={'block h-full ' + TONE_BAR[c.tone]} style={{ width: Math.min(100, c.pct ?? 0) + '%' }} /></span>
                                                <span className='tabular-nums text-soft'>{Math.round(c.total * 10) / 10}/{c.shift ?? '—'}{c.fallback ? '*' : ''} h</span>
                                            </button>
                                        </td>
                                    ))}
                                </tr>
                            ))}
                            {!grid.length && <tr><td colSpan={8} className='p-4 text-sm text-soft'>No people are allocated to this window yet.</td></tr>}
                        </tbody>
                    </table>
                    <p className='p-2 text-xs text-soft'>Loading = this window plus other bookings ÷ net shift hours (holidays and approved leave removed). * no shift rule applies: the planner default of {s.shiftHours} h is used. Over 100% or any overlap is red.</p>
                </div>
            )}
            {sel && view === 'heat' && (
                <section aria-label='Person week' className='max-h-[50%] shrink-0 space-y-2 overflow-y-auto overscroll-contain border-t border-line bg-panel p-3'>
                    <div className='flex items-center gap-2'>
                        <h3 className='min-w-0 flex-1 truncate text-sm font-semibold text-ink'>{names[sel.p.id] || sel.p.name} · week</h3>
                        <button type='button' aria-label='Close person week' onClick={() => setPerson('')} className='flex h-11 w-11 items-center justify-center rounded-lg border border-line'><X size={18} /></button>
                    </div>
                    <StripAxis labelWidth='w-[4.5rem]' />
                    {insight.days.map((day, i) => {
                        const c = sel.cells[i], d = sel.p.days[day];
                        const ours = scenario.scheduled.filter(a => a.personnel.includes(sel.p.id)).map(a => ({ start: a.start, end: a.end, hot: (scenario.overlapKeys.get(a.key) || []).some(o => o.person === sel.p.id), title: `${a.woCode} · ${a.title} · ${clock(a.start, zone)}–${clock(a.end, zone)}` }));
                        return (
                            <div key={day} className='flex items-center gap-2'>
                                <span className='w-[4.5rem] shrink-0 text-xs'><b>{dayLabel(day)}</b><span className={'block tabular-nums ' + (c.tone === 'danger' ? 'text-red-600' : 'text-soft')}>{c.leave ? 'Leave' : pctText(c.pct)}</span></span>
                                <div className='min-w-0 flex-1'><DayStrip day={day} zone={zone} shift={(d?.spans || []).map(sp => ({ start: Date.parse(sp.start), end: Date.parse(sp.end) }))} ours={ours} other={sel.p.other.map(o => ({ start: Date.parse(o.start), end: Date.parse(o.end), title: o.windowId ? o.windowId + ' · ' + o.woCode : 'Other assignment' }))} /></div>
                            </div>
                        );
                    })}
                    <p className='text-xs text-soft'>Green band: shift · solid: this window (red = same-person overlap) · hatched: other windows.</p>
                </section>
            )}
        </div>
    );
}

type EquipmentDay = { day: string; available: number; basis: string; ours: number; other: number; clash: number; pct: number | null; tone: LoadTone };

/** Equipment loading: maintenance occupancy of the equipment per day against its calendar (or the planner's hours). */
export function MntWindowEquipment({ insight, scenario }: { insight: WindowInsight; scenario: Scenario }) {
    const zone = insight.timeZone, s = scenario.settings;
    const [view, setView] = useState<'days' | 'table'>('days');
    const ours = scenario.scheduled.map(a => ({ start: a.start, end: a.end }));
    const other = insight.equipment.other.map(o => ({ start: Date.parse(o.start), end: Date.parse(o.end), title: (o.windowId ? o.windowId + ' · ' : '') + o.title }));
    const rows: EquipmentDay[] = insight.days.map(day => {
        const from = zonedEpoch(day, 0, zone), to = zonedEpoch(addDays(day, 1), 0, zone), cal = insight.equipment.days[day];
        const available = cal?.availableHours ?? s.equipmentHoursPerDay;
        const o = busyHours(ours, from, to), x = busyHours(other, from, to), all = busyHours([...ours, ...other], from, to), clash = Math.max(0, o + x - all);
        const pct = loadingPercent(o + x, available);
        return { day, available, basis: cal?.availableHours != null ? cal.basis : 'Planner setting', ours: o, other: x, clash, pct, tone: clash > 0 ? 'danger' : loadTone(pct) };
    });
    const total = rows.reduce((n, r) => n + r.ours, 0), clashes = rows.filter(r => r.clash > 0).length;
    const columns: Array<Column<EquipmentDay>> = [
        { key: 'day', label: 'Day', type: 'date', value: r => r.day },
        { key: 'available', label: 'Available (h)', type: 'number', value: r => r.available },
        { key: 'basis', label: 'Availability basis', value: r => r.basis },
        { key: 'ours', label: 'This window (h)', type: 'number', value: r => Math.round(r.ours * 100) / 100 },
        { key: 'other', label: 'Other windows (h)', type: 'number', value: r => Math.round(r.other * 100) / 100 },
        { key: 'clash', label: 'Double-booked (h)', type: 'number', value: r => Math.round(r.clash * 100) / 100 },
        { key: 'pct', label: 'Loading %', type: 'number', value: r => r.pct, render: r => <span className={'rounded-full border px-2 py-0.5 text-xs font-semibold ' + TONE_CELL[r.tone]}>{pctText(r.pct)}</span> },
    ];
    return (
        <div className='flex h-full min-h-0 flex-col'>
            <div className='shrink-0 space-y-2 border-b border-line p-2'>
                <h2 className='flex items-center gap-2 text-sm font-semibold text-ink'><Wrench size={16} aria-hidden />Equipment loading · {insight.equipment.code} {insight.equipment.name}</h2>
                <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
                    <Tile label='Maintenance this window' value={fmtH(total)} />
                    <Tile label='Other windows (week)' value={fmtH(rows.reduce((n, r) => n + r.other, 0))} />
                    <Tile label='Double-booked days' value={clashes} tone={clashes ? 'danger' : 'success'} />
                    <Tile label='Peak day' value={pctText(Math.max(0, ...rows.map(r => r.pct ?? 0)))} tone={loadTone(Math.max(0, ...rows.map(r => r.pct ?? 0)))} />
                </div>
                <PmSegments label='Equipment view' value={view} onChange={setView} items={[{ key: 'days', label: 'Day strips' }, { key: 'table', label: 'Table & Excel' }]} />
            </div>
            {view === 'table' ? (
                <div className='min-h-0 flex-1 p-2'><RichTable id='mnt-window-equipment-loading' title='Equipment loading' fileName={'equipment_loading_' + insight.id} columns={columns} rows={rows} rowKey={r => r.day} height='h-full' /></div>
            ) : (
                <div className='min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-2'>
                    <div className='px-2'><StripAxis labelWidth='w-[5.5rem]' /></div>
                    {rows.map(r => (
                        <div key={r.day} className='flex items-center gap-2 rounded-xl border border-line p-2'>
                            <div className='w-[5.5rem] shrink-0 text-xs'>
                                <b className='block'>{dayLabel(r.day)}</b>
                                <span className='block text-soft'>{monthDay(r.day)}</span>
                                <span className={'block font-semibold tabular-nums ' + (r.tone === 'danger' ? 'text-red-600' : r.tone === 'warn' ? 'text-amber-600' : 'text-soft')}>{pctText(r.pct)}</span>
                                <span className='block tabular-nums text-soft'>{Math.round((r.ours + r.other) * 10) / 10}/{r.available} h</span>
                            </div>
                            <div className='min-w-0 flex-1 space-y-1'>
                                <DayStrip day={r.day} zone={zone} shift={[]} ours={scenario.scheduled.map(a => ({ start: a.start, end: a.end, hot: other.some(o => o.start < a.end && a.start < o.end), title: `${a.woCode} · ${a.title}` }))} other={other} />
                                <div className='h-1.5 overflow-hidden rounded-full bg-line'><div className={'h-full ' + TONE_BAR[r.tone]} style={{ width: Math.min(100, r.pct ?? 0) + '%' }} /></div>
                                <p className='truncate text-xs text-soft'>{r.basis}{r.clash > 0 ? ` · ${fmtH(r.clash)} double-booked with another window` : ''}</p>
                            </div>
                        </div>
                    ))}
                    <p className='text-xs text-soft'>Occupancy counts overlapping activities once. Without a work centre or equipment calendar, the planner setting of {s.equipmentHoursPerDay} h per day applies. A maintenance window may not overlap another one on the same equipment: such overlaps are red and the window save refuses them.</p>
                </div>
            )}
        </div>
    );
}

