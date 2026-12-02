import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button } from '../../admin/kit';
import { Panel } from '../astPlanning/common';
import { projectCall, stageName, stageNo, usable, type Baseline, type CpmRow, type Project, type Reference, type StagePlan, type Task } from './types';

// Schedule: Gantt with planned bars, progress, the active baseline, actual stage dates, critical path (CPM) and a
// today line; and the editor for stage plan and tasks (dependencies with lag, milestones, budgets, resources).

const DAY = 86_400_000;
const t = (d: string) => Date.parse(d + 'T00:00:00Z');

interface Bar { key: string; label: string; sub?: string; plan?: [string, string]; base?: [string, string]; actual?: [string, string]; progress?: number; heading?: boolean; critical?: boolean; milestone?: boolean }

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

export function scheduleBars(p: Project, ref: Reference, cpmRows: CpmRow[], baseline?: Baseline): Bar[] {
    const plan = new Map((p.schedule?.stages ?? []).map((s) => [s.stage, s]));
    const tasks = p.schedule?.tasks ?? [];
    const crit = new Map(cpmRows.map((r) => [r.id, r]));
    const base = new Map((baseline?.tasks ?? []).map((b) => [b.id, b]));
    const today = new Date().toISOString().slice(0, 10);
    const out: Bar[] = [];
    for (const key of ref.stageKeys) {
        const sp = plan.get(key), a = p.stageDates?.[key];
        const st = tasks.filter((x) => x.stage === key);
        if (!sp && !a?.start && !st.length) continue;
        out.push({ key, label: `${stageNo(ref, key)}. ${stageName(ref, key)}`, heading: true, plan: sp ? [sp.start, sp.end] : undefined, actual: a?.start ? [a.start, a.end || today] : undefined });
        for (const k of st) {
            const c = crit.get(k.id), b = base.get(k.id);
            out.push({ key: k.id, label: `${k.id} ${k.name}`, sub: `${k.progress}%${k.owner ? ` · ${k.owner}` : ''}${c && c.float > 0 ? ` · float ${c.float}d` : ''}${c && c.pushedDays > 0 ? ` · pushed ${c.pushedDays}d` : ''}`,
                plan: c ? [c.es, c.ef] : [k.start, k.end], base: b ? [b.start, b.end] : undefined, progress: k.progress, critical: c?.critical, milestone: k.milestone });
        }
    }
    return out;
}

const newTask = (id: string, stage: string): Task => ({ id, name: '', stage, start: '', end: '', progress: 0, owner: '', milestone: false, budget: 0, category: '', predecessors: [], resources: [] });

export function ScheduleEditor({ refData, project, onDone, onCancel }: { refData: Reference; project: Project; onDone: () => void; onCancel: () => void }) {
    const L = refData.lists;
    const [stages, setStages] = useState<StagePlan[]>(refData.stageKeys.map((k) => project.schedule?.stages.find((x) => x.stage === k) ?? { stage: k, start: '', end: '' }));
    const [tasks, setTasks] = useState<Task[]>(project.schedule?.tasks ?? []);
    const [open, setOpen] = useState<string>('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const setS = (i: number, k: 'start' | 'end', v: string) => setStages((x) => x.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
    const setT = (id: string, patch: Partial<Task>) => setTasks((x) => x.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    const nextId = () => `T-${String(tasks.reduce((m, x) => Math.max(m, Number(x.id.slice(2)) || 0), 0) + 1).padStart(3, '0')}`;
    const save = async () => {
        setError('');
        const half = stages.find((s) => (s.start && !s.end) || (!s.start && s.end) || (s.start && s.end && s.end < s.start));
        if (half) return setError(`${stageName(refData, half.stage)}: give both dates, the end on or after the start.`);
        const badTask = tasks.find((k) => k.name.trim().length < 3 || !k.start || (!k.milestone && (!k.end || k.end < k.start)));
        if (badTask) { setOpen(badTask.id); return setError(`Task ${badTask.id}: give a name and dates, the end on or after the start.`); }
        setBusy(true);
        try { await projectCall('save-schedule', { id: project.id, schedule: { stages: stages.filter((s) => s.start && s.end), tasks: tasks.map((k) => ({ ...k, name: k.name.trim(), end: k.milestone ? k.start : k.end })) } }); onDone(); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title='Stage plan' note='Planned start and end of each stage. Leave a stage empty if not planned yet.'>
            {stages.map((s, i) => <div key={s.stage} className='space-y-1'>
                <p className='text-sm font-semibold text-ink'>{stageNo(refData, s.stage)}. {stageName(refData, s.stage)}</p>
                <div className='grid grid-cols-2 gap-2'>
                    <Field id={`sch-${s.stage}-s`} label='Start' type='date' value={s.start} onChange={(e) => setS(i, 'start', e.target.value)} />
                    <Field id={`sch-${s.stage}-e`} label='End' type='date' min={s.start || undefined} value={s.end} onChange={(e) => setS(i, 'end', e.target.value)} />
                </div>
            </div>)}
        </Panel>
        <Panel title={`Tasks (${tasks.length})`} note='Predecessors are finish-to-start with an optional lag in days. Budgets drive earned value; resource hours drive the resource load.'>
            {tasks.map((k) => <div key={k.id} className='rounded-lg border border-line'>
                <button type='button' onClick={() => setOpen(open === k.id ? '' : k.id)} className='flex min-h-11 w-full items-center gap-2 px-2 text-left text-sm text-ink'>
                    <span className='font-mono text-xs text-muted'>{k.id}</span><span className='min-w-0 flex-1 truncate'>{k.name || 'New task'}</span><span className='text-xs text-muted'>{k.start}{k.milestone ? ' ◆' : k.end ? ` → ${k.end}` : ''}</span>
                </button>
                {open === k.id && <div className='space-y-2 border-t border-line p-2'>
                    <Field id={`tk-name-${k.id}`} label='Task' maxLength={120} value={k.name} onChange={(e) => setT(k.id, { name: e.target.value })} />
                    <SelectField id={`tk-stage-${k.id}`} label='Stage' value={k.stage} onChange={(e) => setT(k.id, { stage: e.target.value })}>
                        {refData.stageKeys.map((s) => <option key={s} value={s}>{stageNo(refData, s)}. {stageName(refData, s)}</option>)}
                    </SelectField>
                    <label className='flex items-center gap-2 text-sm text-ink'><input type='checkbox' checked={k.milestone} onChange={(e) => setT(k.id, { milestone: e.target.checked })} />Milestone (zero duration)</label>
                    <div className='grid grid-cols-2 gap-2'>
                        <Field id={`tk-s-${k.id}`} label={k.milestone ? 'Date' : 'Start'} type='date' value={k.start} onChange={(e) => setT(k.id, { start: e.target.value })} />
                        {!k.milestone && <Field id={`tk-e-${k.id}`} label='End' type='date' min={k.start || undefined} value={k.end} onChange={(e) => setT(k.id, { end: e.target.value })} />}
                        <Field id={`tk-p-${k.id}`} label='Progress %' type='number' inputMode='numeric' min={0} max={100} value={String(k.progress)} onChange={(e) => setT(k.id, { progress: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
                        <Field id={`tk-o-${k.id}`} label='Owner' maxLength={80} value={k.owner} onChange={(e) => setT(k.id, { owner: e.target.value })} />
                        <Field id={`tk-b-${k.id}`} label={`Budget (${refData.currency})`} type='number' inputMode='decimal' min={0} value={String(k.budget)} onChange={(e) => setT(k.id, { budget: Math.max(0, Number(e.target.value) || 0) })} />
                        <SelectField id={`tk-c-${k.id}`} label='Cost category' value={k.category} onChange={(e) => setT(k.id, { category: e.target.value })}>
                            <option value=''>None</option>{usable(L.projectCostCategories).map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
                        </SelectField>
                    </div>
                    <p className='text-xs font-semibold text-ink'>Predecessors</p>
                    {k.predecessors.map((p, i) => <div key={i} className='grid grid-cols-[1fr_5rem_auto] items-end gap-2'>
                        <SelectField id={`tk-pr-${k.id}-${i}`} label='Waits for' value={p.id} onChange={(e) => setT(k.id, { predecessors: k.predecessors.map((q, j) => (j === i ? { ...q, id: e.target.value } : q)) })}>
                            <option value=''>Choose…</option>{tasks.filter((x) => x.id !== k.id).map((x) => <option key={x.id} value={x.id}>{x.id} · {x.name}</option>)}
                        </SelectField>
                        <Field id={`tk-lag-${k.id}-${i}`} label='Lag (d)' type='number' inputMode='numeric' value={String(p.lag)} onChange={(e) => setT(k.id, { predecessors: k.predecessors.map((q, j) => (j === i ? { ...q, lag: Math.round(Number(e.target.value) || 0) } : q)) })} />
                        <button type='button' aria-label='Remove predecessor' onClick={() => setT(k.id, { predecessors: k.predecessors.filter((_, j) => j !== i) })} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button>
                    </div>)}
                    {tasks.length > 1 && <Button variant='secondary' onClick={() => setT(k.id, { predecessors: [...k.predecessors, { id: '', lag: 0 }] })}><Plus className='h-4 w-4' />Predecessor</Button>}
                    <p className='text-xs font-semibold text-ink'>Resources</p>
                    {k.resources.map((r, i) => <div key={i} className='space-y-1 rounded-md bg-page p-2'>
                        <SelectField id={`tk-rt-${k.id}-${i}`} label='Resource type' value={r.type} onChange={(e) => setT(k.id, { resources: k.resources.map((q, j) => (j === i ? { ...q, type: e.target.value } : q)) })}>
                            <option value=''>Choose…</option>{usable(L.projectResourceTypes).map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
                        </SelectField>
                        <div className='grid grid-cols-[1fr_6rem_auto] items-end gap-2'>
                            <Field id={`tk-rn-${k.id}-${i}`} label='Name' maxLength={80} value={r.name} onChange={(e) => setT(k.id, { resources: k.resources.map((q, j) => (j === i ? { ...q, name: e.target.value } : q)) })} />
                            <Field id={`tk-rh-${k.id}-${i}`} label='Hours' type='number' inputMode='decimal' min={0} value={String(r.hours)} onChange={(e) => setT(k.id, { resources: k.resources.map((q, j) => (j === i ? { ...q, hours: Number(e.target.value) || 0 } : q)) })} />
                            <button type='button' aria-label='Remove resource' onClick={() => setT(k.id, { resources: k.resources.filter((_, j) => j !== i) })} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button>
                        </div>
                    </div>)}
                    <div className='flex gap-2'>
                        <Button variant='secondary' onClick={() => setT(k.id, { resources: [...k.resources, { type: '', name: '', hours: 8 }] })}><Plus className='h-4 w-4' />Resource</Button>
                        <Button variant='danger' onClick={() => setTasks((x) => x.filter((y) => y.id !== k.id).map((y) => ({ ...y, predecessors: y.predecessors.filter((p) => p.id !== k.id) })))}><Trash2 className='h-4 w-4' />Delete task</Button>
                    </div>
                </div>}
            </div>)}
            {tasks.length < 400 && <Button variant='secondary' onClick={() => { const id = nextId(); setTasks((x) => [...x, newTask(id, project.stage)]); setOpen(id); }}><Plus className='h-4 w-4' />Add task</Button>}
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save schedule</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}
