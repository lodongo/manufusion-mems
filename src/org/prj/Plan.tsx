import { useState } from 'react';
import { CheckCircle2, Circle, Plus, Trash2 } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, TextArea } from '../../admin/kit';
import { Decision, Panel, fmtDate } from '../astPlanning/common';
import { moneyShort as money } from './moneyView';
import { Gantt } from '../astProjects/Schedule';
import { labelOf, phaseName, prjCall, type Detail, type Reference } from './types';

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

export function SchedulePanel({ refData, d, reload, baseline, setBaseline }: { refData: Reference; d: Detail; reload: () => void; baseline: string; setBaseline: (b: string) => void }) {
    const p = d.project;
    const [name, setName] = useState('');
    const active = p.baselines.find((b) => b.code === (d.schedule?.baseline || baseline));
    const crit = new Map((d.schedule?.cpm.rows ?? []).map((r) => [r.id, r]));
    const base = new Map((active?.tasks ?? []).map((t) => [t.id, t]));
    const bars = p.wbs.flatMap((w) => {
        const ts = p.schedule.tasks.filter((t) => t.wbs === w.code);
        if (!ts.length) return [];
        return [{ key: 'w' + w.code, label: `${w.code} ${w.name}`, heading: true }, ...ts.map((t) => { const c = crit.get(t.id), b = base.get(t.id); return { key: t.id, label: `${t.id} ${t.name}`, sub: `${t.progress}%${c && c.float > 0 ? ` · float ${c.float}d` : ''}`, plan: (c ? [c.es, c.ef] : [t.start, t.end]) as [string, string], base: b ? [b.start, b.end] as [string, string] : undefined, progress: t.progress, critical: c?.critical, milestone: t.milestone }; })];
    });
    return <div className='space-y-3'>
        <div className='flex flex-wrap items-end gap-2'>
            {p.baselines.length > 0 && <div className='min-w-[12rem] flex-1'><SelectField id='pj-bl' label='Compare with baseline' value={baseline || active?.code || ''} onChange={(e) => setBaseline(e.target.value)}>{p.baselines.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name} · {fmtDate(b.at)}</option>)}</SelectField></div>}
        </div>
        <p className='text-sm text-soft'>Dates follow the phase plan. Change them there.</p>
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
    const ticks = p.checklist?.[p.planPhase ? `${p.phase}@${p.planPhase}` : p.phase] ?? {};
    return <Panel title={`${phaseName(refData, p.phase)}: checks and proof`}>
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
