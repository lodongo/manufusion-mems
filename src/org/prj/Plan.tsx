import { useState } from 'react';
import { CheckCircle2, Circle, Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, TextArea } from '../../admin/kit';
import { Decision, Panel, fmtDate, money } from '../astPlanning/common';
import { Gantt } from '../astProjects/Schedule';
import { labelOf, phaseName, prjCall, usable, type Detail, type PTask, type Reference, type Wbs } from './types';

// Charter and team, work breakdown structure (sub-projects such as civil, mechanical, electrical), schedule with
// critical path and baselines, and the phase checklist.

const save = (id: string, what: string, body: Record<string, unknown>) => prjCall('save', { id, what, ...body });

export function Charter({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const p = d.project, c = p.charter ?? {};
    const [edit, setEdit] = useState(false);
    const [f, setF] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [team, setTeam] = useState({ sponsor: p.sponsor?.uid ?? '', manager: p.manager?.uid ?? '', members: p.team.map((t) => ({ uid: t.uid, role: t.role })) });
    const FIELDS: Array<[string, string, number]> = [['objectives', 'Objectives (SMART)', 20], ['scope', 'Scope', 20], ['outOfScope', 'Out of scope', 0], ['deliverables', 'Deliverables', 10], ['successCriteria', 'Success criteria and KPIs', 10], ['constraints', 'Constraints', 0], ['assumptions', 'Assumptions', 0], ['governance', 'Governance (steering committee, reporting)', 10]];
    const submit = async () => {
        setError(''); setBusy(true);
        try { await save(p.id, 'charter', { charter: f }); setEdit(false); reload(); } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    if (edit) return <div className='space-y-3'>
        <Panel title='Project charter' note='ISO 21502: the authority to proceed, objectives, scope, success criteria and governance.'>
            {FIELDS.map(([k, l]) => <TextArea key={k} id={`ch-${k}`} label={l} rows={3} maxLength={4000} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} />)}
            <div className='grid grid-cols-2 gap-2'><Field id='ch-s' label='Planned start' type='date' value={f.start ?? ''} onChange={(e) => setF({ ...f, start: e.target.value })} /><Field id='ch-f' label='Planned finish' type='date' value={f.finish ?? ''} onChange={(e) => setF({ ...f, finish: e.target.value })} /></div>
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={d.can.editCharter.override} onClick={submit}>Save charter</Button><Button variant='secondary' onClick={() => setEdit(false)}>Cancel</Button></div>
    </div>;
    return <div className='space-y-3'>
        <Panel title='Project charter' action={d.can.editCharter.ok ? <Button variant='secondary' testOverride={d.can.editCharter.override} onClick={() => { setF({ ...c }); setEdit(true); }}>Edit</Button> : undefined}>
            <p className='text-xs text-soft'>Budget {money(p.budget.base, p.currency)} incl. contingency {money(p.budget.contingency, p.currency)}{p.budget.line ? ` · budget line ${p.budget.line}` : ''} · {p.source.kind === 'ast' ? `from acquisition ${p.source.id}` : 'chartered in Project Management'}</p>
            {FIELDS.filter(([k]) => c[k]).map(([k, l]) => <div key={k}><p className='text-xs font-semibold text-ink'>{l}</p><p className='whitespace-pre-line text-sm text-soft'>{c[k]}</p></div>)}
            {(c.start || c.finish) && <p className='text-xs text-soft'>Planned {c.start || '—'} to {c.finish || '—'}</p>}
            {!Object.keys(c).length && <p className='text-sm text-muted'>No charter yet.</p>}
        </Panel>
        <Panel title='Sponsor and team' note='Appointed by a Project Sponsor. The sponsor and the manager must be different people.'>
            <p className='text-sm text-ink'>Sponsor: <b>{p.sponsor?.name ?? 'not appointed'}</b> · Project manager: <b>{p.manager?.name ?? 'not appointed'}</b></p>
            {p.team.length > 0 && <ul className='text-xs text-soft'>{p.team.map((t) => <li key={t.uid}>{t.name} · {t.role}</li>)}</ul>}
            {d.can.assign.ok && <div className='space-y-2 rounded-lg border border-line p-2'>
                <SelectField id='tm-s' label='Sponsor' value={team.sponsor} onChange={(e) => setTeam({ ...team, sponsor: e.target.value })}><option value=''>Choose…</option>{d.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>
                <SelectField id='tm-m' label='Project manager' value={team.manager} onChange={(e) => setTeam({ ...team, manager: e.target.value })}><option value=''>Choose…</option>{d.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>
                {team.members.map((m, i) => <div key={i} className='grid grid-cols-[1fr_7rem_auto] items-end gap-2'>
                    <SelectField id={`tm-u-${i}`} label='Member' value={m.uid} onChange={(e) => setTeam({ ...team, members: team.members.map((x, j) => (j === i ? { ...x, uid: e.target.value } : x)) })}><option value=''>Choose…</option>{d.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>
                    <Field id={`tm-r-${i}`} label='Role' maxLength={60} value={m.role} onChange={(e) => setTeam({ ...team, members: team.members.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)) })} />
                    <button type='button' aria-label='Remove member' onClick={() => setTeam({ ...team, members: team.members.filter((_, j) => j !== i) })} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button>
                </div>)}
                <Button variant='secondary' onClick={() => setTeam({ ...team, members: [...team.members, { uid: '', role: 'Site engineer' }] })}><Plus className='h-4 w-4' />Team member</Button>
                <Decision actions={[{ key: 'assign', label: 'Appoint', reason: 'required', override: d.can.assign.override }]} run={async (_k, body) => { await prjCall('assign', { id: p.id, sponsor: team.sponsor, manager: team.manager, team: team.members.filter((m) => m.uid), ...body }); reload(); }} />
            </div>}
        </Panel>
    </div>;
}

export function WbsEditor({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const p = d.project;
    const [rows, setRows] = useState<Wbs[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const list = rows ?? p.wbs;
    const top = list.filter((w) => !w.code.includes('.')).reduce((a, w) => a + (Number(w.budget) || 0), 0);
    const spent = (code: string) => d.contracts.filter((c) => d.entries.find((e) => e.code === c.code)?.data.wbs === code && !['rejected'].includes(c.status)).reduce((a, c) => a + c.revisedSum, 0);
    if (!rows) return <Panel title={`Work breakdown structure (${p.wbs.length})`} note={`ISO 21511. Sub-projects by discipline. Top level ${money(top, p.currency)} of working budget ${money(d.budget.working, p.currency)}.`}
        action={d.can.editPlan.ok ? <Button variant='secondary' testOverride={d.can.editPlan.override} onClick={() => setRows(p.wbs.length ? p.wbs : [{ code: '1', name: p.name, discipline: '', parent: '', budget: d.budget.working, owner: '' }])}>Edit</Button> : undefined}>
        <ul className='space-y-1'>{p.wbs.map((w) => <li key={w.code} className='flex items-start justify-between gap-2 text-sm' style={{ paddingLeft: `${(w.code.split('.').length - 1) * 12}px` }}>
            <span className='min-w-0'><b className='font-mono text-xs'>{w.code}</b> {w.name}<span className='block text-[11px] text-muted'>{labelOf(refData.lists.prjDisciplines, w.discipline)}{w.owner ? ` · ${w.owner}` : ''} · committed {money(spent(w.code), p.currency)}</span></span>
            <span className='shrink-0 tabular-nums text-ink'>{money(w.budget, p.currency)}</span></li>)}</ul>
        {!p.wbs.length && <p className='text-sm text-muted'>No WBS yet.</p>}
    </Panel>;
    const set = (i: number, k: keyof Wbs, v: string) => setRows(list.map((w, j) => (j === i ? { ...w, [k]: k === 'budget' ? Number(v) || 0 : v } : w)));
    return <div className='space-y-3'>
        <Panel title='Edit WBS' note='Codes 1, 1.1, 1.1.1… Children budgets cannot exceed their parent; the top level cannot exceed the working budget.'>
            {list.map((w, i) => <div key={i} className='space-y-1 rounded-lg border border-line p-2'>
                <div className='grid grid-cols-[5rem_1fr_auto] items-end gap-2'>
                    <Field id={`w-c-${i}`} label='Code' maxLength={11} value={w.code} onChange={(e) => set(i, 'code', e.target.value)} />
                    <Field id={`w-n-${i}`} label='Element' maxLength={120} value={w.name} onChange={(e) => set(i, 'name', e.target.value)} />
                    <button type='button' aria-label='Remove element' onClick={() => setRows(list.filter((_, j) => j !== i))} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button>
                </div>
                <SelectField id={`w-d-${i}`} label='Discipline' value={w.discipline} onChange={(e) => set(i, 'discipline', e.target.value)}><option value=''>Choose…</option>{usable(refData.lists.prjDisciplines).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
                <div className='grid grid-cols-2 gap-2'><Field id={`w-b-${i}`} label='Budget' type='number' inputMode='decimal' value={String(w.budget)} onChange={(e) => set(i, 'budget', e.target.value)} /><Field id={`w-o-${i}`} label='Owner' maxLength={80} value={w.owner} onChange={(e) => set(i, 'owner', e.target.value)} /></div>
            </div>)}
            <Button variant='secondary' onClick={() => setRows([...list, { code: String(list.filter((w) => !w.code.includes('.')).length + 1), name: '', discipline: '', parent: '', budget: 0, owner: '' }])}><Plus className='h-4 w-4' />Element</Button>
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={d.can.editPlan.override} onClick={async () => { setError(''); setBusy(true); try { await save(p.id, 'wbs', { wbs: list }); setRows(null); reload(); } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); } }}>Save WBS</Button><Button variant='secondary' onClick={() => setRows(null)}>Cancel</Button></div>
    </div>;
}

const newTask = (id: string, wbs: string): PTask => ({ id, name: '', wbs, start: '', end: '', progress: 0, owner: '', milestone: false, budget: 0, predecessors: [], resources: [] });
export function SchedulePanel({ refData, d, reload, baseline, setBaseline }: { refData: Reference; d: Detail; reload: () => void; baseline: string; setBaseline: (b: string) => void }) {
    const p = d.project;
    const [tasks, setTasks] = useState<PTask[] | null>(null);
    const [open, setOpen] = useState('');
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const active = p.baselines.find((b) => b.code === (d.schedule?.baseline || baseline));
    const crit = new Map((d.schedule?.cpm.rows ?? []).map((r) => [r.id, r]));
    const base = new Map((active?.tasks ?? []).map((t) => [t.id, t]));
    const bars = p.wbs.flatMap((w) => {
        const ts = p.schedule.tasks.filter((t) => t.wbs === w.code);
        if (!ts.length) return [];
        return [{ key: 'w' + w.code, label: `${w.code} ${w.name}`, heading: true }, ...ts.map((t) => { const c = crit.get(t.id), b = base.get(t.id); return { key: t.id, label: `${t.id} ${t.name}`, sub: `${t.progress}%${c && c.float > 0 ? ` · float ${c.float}d` : ''}`, plan: (c ? [c.es, c.ef] : [t.start, t.end]) as [string, string], base: b ? [b.start, b.end] as [string, string] : undefined, progress: t.progress, critical: c?.critical, milestone: t.milestone }; })];
    });
    if (tasks) {
        const setT = (id: string, patch: Partial<PTask>) => setTasks(tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)));
        const nextId = () => `T-${String(tasks.reduce((m, t) => Math.max(m, Number(t.id.slice(2)) || 0), 0) + 1).padStart(3, '0')}`;
        return <div className='space-y-3'>
            <Panel title={`Tasks (${tasks.length})`} note='Finish-to-start predecessors with lag; budgets drive earned value; resource hours drive the resource load.'>
                {tasks.map((t) => <div key={t.id} className='rounded-lg border border-line'>
                    <button type='button' onClick={() => setOpen(open === t.id ? '' : t.id)} className='flex min-h-11 w-full items-center gap-2 px-2 text-left text-sm text-ink'><span className='font-mono text-xs text-muted'>{t.id}</span><span className='min-w-0 flex-1 truncate'>{t.name || 'New task'}</span><span className='text-xs text-muted'>{t.wbs} · {t.progress}%</span></button>
                    {open === t.id && <div className='space-y-2 border-t border-line p-2'>
                        <Field id={`t-n-${t.id}`} label='Task' maxLength={120} value={t.name} onChange={(e) => setT(t.id, { name: e.target.value })} />
                        <SelectField id={`t-w-${t.id}`} label='WBS element' value={t.wbs} onChange={(e) => setT(t.id, { wbs: e.target.value })}>{p.wbs.map((w) => <option key={w.code} value={w.code}>{w.code} {w.name}</option>)}</SelectField>
                        <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={t.milestone} onChange={(e) => setT(t.id, { milestone: e.target.checked })} />Milestone</label>
                        <div className='grid grid-cols-2 gap-2'>
                            <Field id={`t-s-${t.id}`} label='Start' type='date' value={t.start} onChange={(e) => setT(t.id, { start: e.target.value })} />
                            {!t.milestone && <Field id={`t-e-${t.id}`} label='End' type='date' value={t.end} onChange={(e) => setT(t.id, { end: e.target.value })} />}
                            <Field id={`t-p-${t.id}`} label='Progress %' type='number' inputMode='numeric' value={String(t.progress)} onChange={(e) => setT(t.id, { progress: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
                            <Field id={`t-b-${t.id}`} label='Budget' type='number' inputMode='decimal' value={String(t.budget)} onChange={(e) => setT(t.id, { budget: Math.max(0, Number(e.target.value) || 0) })} />
                            <Field id={`t-o-${t.id}`} label='Owner' maxLength={80} value={t.owner} onChange={(e) => setT(t.id, { owner: e.target.value })} />
                        </div>
                        {t.predecessors.map((q, i) => <div key={i} className='grid grid-cols-[1fr_5rem_auto] items-end gap-2'>
                            <SelectField id={`t-pr-${t.id}-${i}`} label='Waits for' value={q.id} onChange={(e) => setT(t.id, { predecessors: t.predecessors.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)) })}><option value=''>Choose…</option>{tasks.filter((x) => x.id !== t.id).map((x) => <option key={x.id} value={x.id}>{x.id} {x.name}</option>)}</SelectField>
                            <Field id={`t-lag-${t.id}-${i}`} label='Lag (d)' type='number' inputMode='numeric' value={String(q.lag)} onChange={(e) => setT(t.id, { predecessors: t.predecessors.map((x, j) => (j === i ? { ...x, lag: Math.round(Number(e.target.value) || 0) } : x)) })} />
                            <button type='button' aria-label='Remove predecessor' onClick={() => setT(t.id, { predecessors: t.predecessors.filter((_, j) => j !== i) })} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button>
                        </div>)}
                        {t.resources.map((r, i) => <div key={i} className='grid grid-cols-2 gap-2 rounded-md bg-page p-2'>
                            <SelectField id={`t-rt-${t.id}-${i}`} label='Resource type' value={r.type} onChange={(e) => setT(t.id, { resources: t.resources.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)) })}><option value=''>Choose…</option>{usable(refData.lists.prjResourceTypes).map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField>
                            <Field id={`t-rn-${t.id}-${i}`} label='Name' maxLength={80} value={r.name} onChange={(e) => setT(t.id, { resources: t.resources.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                            <Field id={`t-rh-${t.id}-${i}`} label='Hours' type='number' inputMode='decimal' value={String(r.hours)} onChange={(e) => setT(t.id, { resources: t.resources.map((x, j) => (j === i ? { ...x, hours: Number(e.target.value) || 0 } : x)) })} />
                            <Button variant='secondary' onClick={() => setT(t.id, { resources: t.resources.filter((_, j) => j !== i) })}>Remove</Button>
                        </div>)}
                        <div className='flex flex-wrap gap-2'>
                            {tasks.length > 1 && <Button variant='secondary' onClick={() => setT(t.id, { predecessors: [...t.predecessors, { id: '', lag: 0 }] })}><Plus className='h-4 w-4' />Predecessor</Button>}
                            <Button variant='secondary' onClick={() => setT(t.id, { resources: [...t.resources, { type: '', name: '', hours: 8 }] })}><Plus className='h-4 w-4' />Resource</Button>
                            <Button variant='danger' onClick={() => setTasks(tasks.filter((x) => x.id !== t.id).map((x) => ({ ...x, predecessors: x.predecessors.filter((q) => q.id !== t.id) })))}>Delete task</Button>
                        </div>
                    </div>}
                </div>)}
                {p.wbs.length > 0 && <Button variant='secondary' onClick={() => { const id = nextId(); setTasks([...tasks, newTask(id, p.wbs[0].code)]); setOpen(id); }}><Plus className='h-4 w-4' />Add task</Button>}
            </Panel>
            {error && <Alert tone='error'>{error}</Alert>}
            <div className='flex gap-2'><Button className='flex-1' busy={busy} testOverride={d.can.editPlan.override} onClick={async () => { setError(''); setBusy(true); try { await save(p.id, 'schedule', { tasks: tasks.map((t) => ({ ...t, end: t.milestone ? t.start : t.end })) }); setTasks(null); reload(); } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); } }}>Save schedule</Button><Button variant='secondary' onClick={() => setTasks(null)}>Cancel</Button></div>
        </div>;
    }
    return <div className='space-y-3'>
        <div className='flex flex-wrap items-end gap-2'>
            {d.can.editPlan.ok && <Button testOverride={d.can.editPlan.override} onClick={() => setTasks(p.schedule.tasks)} disabled={!p.wbs.length}>Edit schedule</Button>}
            {p.baselines.length > 0 && <div className='min-w-[12rem] flex-1'><SelectField id='pj-bl' label='Compare with baseline' value={baseline || active?.code || ''} onChange={(e) => setBaseline(e.target.value)}>{p.baselines.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name} · {fmtDate(b.at)}</option>)}</SelectField></div>}
        </div>
        {!p.wbs.length && <Alert tone='info'>Set up the WBS before planning tasks.</Alert>}
        {d.schedule && <p className='text-xs text-soft'>Forecast finish {d.schedule.cpm.finish || '—'}{active ? ` · baseline finish ${active.finish}` : ''} · {d.schedule.cpm.criticalIds.length} critical tasks</p>}
        <Gantt bars={bars} />
        {d.resources.length > 0 && <Panel title='Resource load' note='Weeks over 40 hours are over-allocated.'>
            <ul className='space-y-1 text-xs'>{d.resources.map((r) => <li key={r.type + r.name} className={r.overWeeks ? 'text-danger' : 'text-ink'}>{r.name} · {labelOf(refData.lists.prjResourceTypes, r.type)} · {r.total} h · peak {r.peak} h/week{r.overWeeks ? ` · over capacity ${r.overWeeks} weeks` : ''}</li>)}</ul>
        </Panel>}
        {d.can.editPlan.ok && p.schedule.tasks.length > 0 && <Panel title='Set a baseline' note='Freezes dates and budgets for earned value and slippage. Up to 20.'>
            <Field id='bl-n' label='Baseline name' maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            <Decision actions={[{ key: 'baseline', label: 'Set baseline', reason: 'required', override: d.can.editPlan.override, valid: () => (name.trim().length < 3 ? 'Name the baseline.' : '') }]} run={async (_k, body) => { await save(p.id, 'baseline', { name: name.trim(), ...body }); setName(''); reload(); }} />
        </Panel>}
    </div>;
}

export function PhaseChecklist({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const p = d.project;
    const [note, setNote] = useState<Record<string, string>>({});
    const [error, setError] = useState('');
    const auto = d.checks.filter((c) => !c.code.startsWith('PPD-'));
    const manual = d.checks.filter((c) => c.code.startsWith('PPD-'));
    const ticks = p.checklist?.[p.phase] ?? {};
    return <Panel title={`${phaseName(refData, p.phase)}: gate readiness`} note='Automatic checks come from the registers; deliverables are ticked with evidence by the project manager.'>
        <ul className='space-y-1'>{auto.map((c) => <li key={c.code} className='flex items-start gap-2 text-sm'>{c.ok ? <CheckCircle2 aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-brand' /> : <Circle aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-danger' />}<span className='text-ink'>{c.label}</span></li>)}</ul>
        <ul className='space-y-2'>{manual.map((c) => <li key={c.code} className='space-y-1 rounded-lg border border-line p-2'>
            <div className='flex items-start gap-2 text-sm'>{c.ok ? <CheckCircle2 aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-brand' /> : <Circle aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-muted' />}<span className='text-ink'>{c.label}</span></div>
            {ticks[c.code]?.note && <p className='text-[11px] text-muted'>{ticks[c.code].byName} · {fmtDate(ticks[c.code].at)} · {ticks[c.code].note}</p>}
            {d.can.editPlan.ok && <div className='flex items-end gap-2'>
                {!c.ok && <div className='flex-1'><Field id={`pc-${c.code}`} label='Evidence' maxLength={300} value={note[c.code] ?? ''} onChange={(e) => setNote({ ...note, [c.code]: e.target.value })} /></div>}
                <Button variant='secondary' testOverride={d.can.editPlan.override} onClick={async () => { setError(''); try { await save(p.id, 'tick', { deliverable: c.code, done: !c.ok, note: note[c.code] ?? '' }); reload(); } catch (err) { setError(err instanceof Error ? err.message : 'Failed.'); } }}>{c.ok ? 'Reopen' : 'Mark done'}</Button>
            </div>}
        </li>)}</ul>
        {error && <Alert tone='error'>{error}</Alert>}
    </Panel>;
}
