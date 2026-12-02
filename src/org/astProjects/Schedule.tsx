import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button } from '../../admin/kit';
import { Panel } from '../astPlanning/common';
import type { Project, Reference, StagePlan, Task } from './types';

// Schedule: planned dates per stage and tasks (work breakdown), drawn as a Gantt chart with the actual stage dates
// recorded at each gate. This is the base for full project management (baseline, progress, critical path) later.

const DAY = 86_400_000;
const t = (d: string) => Date.parse(d + 'T00:00:00Z');

interface Bar { key: string; label: string; sub?: string; plan?: [string, string]; actual?: [string, string]; progress?: number; heading?: boolean }

export function Gantt({ bars }: { bars: Bar[] }) {
    const dates = bars.flatMap((b) => [...(b.plan ?? []), ...(b.actual ?? [])]).filter(Boolean);
    if (!dates.length) return <p className='text-sm text-muted'>No dates planned yet.</p>;
    const todayIso = new Date().toISOString().slice(0, 10);
    const min = Math.min(...dates.map(t), t(todayIso)) - 7 * DAY;
    const max = Math.max(...dates.map(t), t(todayIso)) + 14 * DAY;
    const days = Math.ceil((max - min) / DAY);
    const pxDay = Math.max(1.2, Math.min(6, 640 / days));
    const width = Math.ceil(days * pxDay);
    const x = (d: string) => ((t(d) - min) / DAY) * pxDay;
    const months: Array<{ x: number; label: string }> = [];
    const cur = new Date(min); cur.setUTCDate(1); cur.setUTCMonth(cur.getUTCMonth() + 1);
    while (cur.getTime() < max) { months.push({ x: ((cur.getTime() - min) / DAY) * pxDay, label: cur.toLocaleDateString(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' }) }); cur.setUTCMonth(cur.getUTCMonth() + 1); }
    const todayX = x(todayIso);
    return <figure className='space-y-1'>
        <div className='overflow-x-auto overscroll-x-contain rounded-lg border border-line' role='img' aria-label='Gantt chart of the project schedule'>
            <div className='flex min-w-max'>
                <div className='sticky left-0 z-10 w-36 shrink-0 border-r border-line bg-panel'>
                    <div className='h-6 border-b border-line' />
                    {bars.map((b) => <div key={b.key} className={`flex h-9 flex-col justify-center border-b border-line px-2 ${b.heading ? 'bg-page' : ''}`}>
                        <span className={`truncate text-xs ${b.heading ? 'font-semibold text-ink' : 'text-ink'}`} title={b.label}>{b.label}</span>
                        {b.sub && <span className='truncate text-[10px] text-muted'>{b.sub}</span>}
                    </div>)}
                </div>
                <div className='relative' style={{ width }}>
                    <div className='relative h-6 border-b border-line'>
                        {months.map((m) => <span key={m.x} className='absolute top-1 text-[10px] text-muted' style={{ left: m.x + 2 }}>{m.label}</span>)}
                    </div>
                    {months.map((m) => <div key={'g' + m.x} aria-hidden className='absolute bottom-0 top-6 border-l border-line/60' style={{ left: m.x }} />)}
                    <div aria-hidden className='absolute bottom-0 top-0 z-[1] border-l-2 border-danger' style={{ left: todayX }} title='Today' />
                    {bars.map((b) => <div key={b.key} className={`relative h-9 border-b border-line ${b.heading ? 'bg-page/60' : ''}`}>
                        {b.plan && <div className='absolute top-1.5 h-3 rounded-sm bg-brand/35' style={{ left: x(b.plan[0]), width: Math.max(3, x(b.plan[1]) - x(b.plan[0]) + pxDay) }} title={`Planned ${b.plan[0]} to ${b.plan[1]}`}>
                            {b.progress !== undefined && <div className='h-full rounded-sm bg-brand' style={{ width: `${b.progress}%` }} />}
                        </div>}
                        {b.actual && <div className='absolute top-5 h-2 rounded-sm bg-ink/70' style={{ left: x(b.actual[0]), width: Math.max(3, x(b.actual[1]) - x(b.actual[0]) + pxDay) }} title={`Actual ${b.actual[0]} to ${b.actual[1]}`} />}
                    </div>)}
                </div>
            </div>
        </div>
        <figcaption className='flex flex-wrap gap-3 text-[11px] text-muted'>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-2.5 w-4 rounded-sm bg-brand/35' />Planned</span>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-2.5 w-4 rounded-sm bg-brand' />Progress</span>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-2 w-4 rounded-sm bg-ink/70' />Actual</span>
            <span className='flex items-center gap-1'><span aria-hidden className='inline-block h-3 border-l-2 border-danger' />Today</span>
        </figcaption>
    </figure>;
}

export function scheduleBars(project: Project, refData: Reference): Bar[] {
    const plan = new Map((project.schedule?.stages ?? []).map((s) => [s.stage, s]));
    const tasks = project.schedule?.tasks ?? [];
    const today = new Date().toISOString().slice(0, 10);
    const out: Bar[] = [];
    for (const st of refData.stages) {
        const p = plan.get(st.code);
        const a = project.stageDates?.[st.code];
        const stTasks = tasks.filter((x) => x.stage === st.code);
        if (!p && !a?.start && !stTasks.length) continue;
        out.push({ key: st.code, label: `${st.n}. ${st.label}`, heading: true, plan: p ? [p.start, p.end] : undefined, actual: a?.start ? [a.start, a.end || today] : undefined });
        for (const k of stTasks) out.push({ key: k.id, label: k.name, sub: `${k.progress}%${k.owner ? ` · ${k.owner}` : ''}`, plan: [k.start, k.end], progress: k.progress });
    }
    return out;
}

export function ScheduleEditor({ refData, project, onDone, onCancel }: { refData: Reference; project: Project; onDone: () => void; onCancel: () => void }) {
    const [stages, setStages] = useState<StagePlan[]>(refData.stages.map((s) => project.schedule?.stages.find((x) => x.stage === s.code) ?? { stage: s.code, start: '', end: '' }));
    const [tasks, setTasks] = useState<Task[]>(project.schedule?.tasks ?? []);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const setS = (i: number, k: 'start' | 'end', v: string) => setStages((x) => x.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
    const setT = (i: number, k: keyof Task, v: string | number) => setTasks((x) => x.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
    const nextId = () => `T-${String(tasks.reduce((m, x) => Math.max(m, Number(x.id.slice(2)) || 0), 0) + 1).padStart(3, '0')}`;
    const save = async () => {
        setError('');
        const half = stages.find((s) => (s.start && !s.end) || (!s.start && s.end) || (s.start && s.end && s.end < s.start));
        if (half) return setError(`${refData.stages.find((x) => x.code === half.stage)?.label}: give both dates, the end on or after the start.`);
        const badTask = tasks.find((k) => k.name.trim().length < 3 || !k.start || !k.end || k.end < k.start);
        if (badTask) return setError(`Task "${badTask.name || badTask.id}": give a name and dates, the end on or after the start.`);
        setBusy(true);
        try { await callBackend('/api/org/ast/projects/save-schedule', { id: project.id, schedule: { stages: stages.filter((s) => s.start && s.end), tasks: tasks.map((k) => ({ ...k, name: k.name.trim() })) } }); onDone(); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title='Stage plan' note='Planned start and end of each stage. Leave a stage empty if not planned yet.'>
            {stages.map((s, i) => { const st = refData.stages[i]; return <div key={s.stage} className='space-y-1'>
                <p className='text-sm font-semibold text-ink'>{st.n}. {st.label}</p>
                <div className='grid grid-cols-2 gap-2'>
                    <Field id={`sch-${s.stage}-s`} label='Start' type='date' value={s.start} onChange={(e) => setS(i, 'start', e.target.value)} />
                    <Field id={`sch-${s.stage}-e`} label='End' type='date' min={s.start || undefined} value={s.end} onChange={(e) => setS(i, 'end', e.target.value)} />
                </div>
            </div>; })}
        </Panel>
        <Panel title='Tasks' note='Main activities with dates, owner, progress and the task each one waits for.'>
            {tasks.map((k, i) => <div key={k.id} className='space-y-2 rounded-lg border border-line p-2'>
                <div className='flex items-center justify-between'><span className='font-mono text-xs text-muted'>{k.id}</span>
                    <button type='button' aria-label={`Remove ${k.name || k.id}`} onClick={() => setTasks((x) => x.filter((_, j) => j !== i).map((y) => (y.dependsOn === k.id ? { ...y, dependsOn: '' } : y)))} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button></div>
                <Field id={`task-name-${i}`} label='Task' maxLength={120} value={k.name} onChange={(e) => setT(i, 'name', e.target.value)} />
                <SelectField id={`task-stage-${i}`} label='Stage' value={k.stage} onChange={(e) => setT(i, 'stage', e.target.value)}>
                    {refData.stages.map((st) => <option key={st.code} value={st.code}>{st.n}. {st.label}</option>)}
                </SelectField>
                <div className='grid grid-cols-2 gap-2'>
                    <Field id={`task-s-${i}`} label='Start' type='date' value={k.start} onChange={(e) => setT(i, 'start', e.target.value)} />
                    <Field id={`task-e-${i}`} label='End' type='date' min={k.start || undefined} value={k.end} onChange={(e) => setT(i, 'end', e.target.value)} />
                    <Field id={`task-p-${i}`} label='Progress %' type='number' inputMode='numeric' min={0} max={100} value={String(k.progress)} onChange={(e) => setT(i, 'progress', Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))))} />
                    <Field id={`task-o-${i}`} label='Owner' maxLength={80} value={k.owner} onChange={(e) => setT(i, 'owner', e.target.value)} />
                </div>
                <SelectField id={`task-d-${i}`} label='Waits for (optional)' value={k.dependsOn} onChange={(e) => setT(i, 'dependsOn', e.target.value)}>
                    <option value=''>Nothing</option>{tasks.filter((x) => x.id !== k.id).map((x) => <option key={x.id} value={x.id}>{x.id} · {x.name}</option>)}
                </SelectField>
            </div>)}
            {tasks.length < 300 && <Button variant='secondary' onClick={() => setTasks((x) => [...x, { id: nextId(), name: '', stage: project.stage, start: '', end: '', progress: 0, owner: '', dependsOn: '' }])}><Plus className='h-4 w-4' />Add task</Button>}
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save schedule</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}
