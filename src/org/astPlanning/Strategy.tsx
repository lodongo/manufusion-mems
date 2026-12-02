import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { Decision, History, Panel, StatusBadge, fmtDate, type HistoryRow, type Overview } from './common';

// Asset management policy and measurable objectives (the organization's strategic asset management plan),
// prepared by a planner and approved by top management. Needs can be linked to an objective.

interface Objective { code?: string; title: string; kpi: string; target: number; unit: string; direction: 'at_least' | 'at_most'; dueYear: number; principle: string }
interface Body { policy: string; scope: string; horizonYears: number; objectives: Objective[] }
interface Doc { status: string; draft?: Body; approved?: Body & { version: number; approvedByName: string; approvedAt: string }; returnReason?: string; submittedBy?: string; preparedBy?: string; history: HistoryRow[] }
interface Data { strategy: Doc | null; thisYear: number; can: { edit: boolean; approve: boolean } }

export default function Strategy({ overview }: { overview: Overview }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<Data>('/api/org/ast/planning/strategy/get'), []);
    const [editing, setEditing] = useState(false);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the strategy.'}</Alert>;
    const d = data.strategy;
    const s = d?.status ?? '';
    if (editing) return <StrategyForm start={d?.status === 'approved' ? d.approved : d?.draft ?? d?.approved} thisYear={data.thisYear} onDone={() => { setEditing(false); reload(); }} onCancel={() => setEditing(false)} />;
    const run = async (action: string, body: Record<string, unknown>) => { await callBackend('/api/org/ast/planning/strategy/action', { action, ...body }); reload(); };
    const actions = [
        ...(overview.can.manage && ['draft', 'returned'].includes(s) ? [{ key: 'submit', label: 'Submit for approval', confirm: 'The policy and objectives are ready for top management approval.' }] : []),
        ...(s === 'pending_approval' && overview.can.manage && d?.submittedBy ? [{ key: 'withdraw', label: 'Withdraw', variant: 'secondary' as const }] : []),
        ...(data.can.approve ? [
            { key: 'approve', label: 'Approve strategy', reason: 'optional' as const, confirm: 'Top management approves this policy and these objectives.' },
            { key: 'return', label: 'Return', variant: 'danger' as const, reason: 'required' as const },
        ] : []),
    ];
    const show = s === 'approved' || !d?.draft ? d?.approved : d.draft;
    return <div className='space-y-3'>
        {!d && <Panel title='No asset management strategy yet' note='Write the policy and a few measurable objectives. Top management approves them; needs and business cases then show which objective they serve.' />}
        {d && <Panel title={d.approved ? `Approved version ${d.approved.version}` : 'Draft strategy'} note={d.approved ? `Approved by ${d.approved.approvedByName} on ${fmtDate(d.approved.approvedAt)}` : undefined} action={<StatusBadge status={s} />}>
            {s !== 'approved' && d.approved && <p className='text-xs text-soft'>A new version is in progress; below is the {s === 'approved' ? 'approved' : 'draft'} text.</p>}
            {s === 'returned' && d.returnReason && <Alert tone='warn'>Returned: {d.returnReason}</Alert>}
        </Panel>}
        {show && <>
            <Panel title='Asset management policy'><p className='whitespace-pre-line text-sm text-ink'>{show.policy}</p></Panel>
            <Panel title='Scope' note={`Plan horizon ${show.horizonYears} years`}><p className='whitespace-pre-line text-sm text-ink'>{show.scope}</p></Panel>
            <Panel title='Objectives'>
                {show.objectives.map((o) => <div key={o.code} className='rounded-lg border border-line p-2 text-sm'>
                    <p className='font-semibold text-ink'>{o.code} · {o.title}</p>
                    <p className='text-xs text-soft'>{o.kpi}: {o.direction === 'at_most' ? 'at most' : 'at least'} {o.target} {o.unit} by {o.dueYear}{o.principle ? ` · ${o.principle}` : ''}</p>
                </div>)}
            </Panel>
        </>}
        {data.can.edit && <Button variant='secondary' onClick={() => setEditing(true)}>{d ? 'Edit (new version)' : 'Write the strategy'}</Button>}
        <Decision actions={actions} run={run} />
        <History rows={d?.history ?? []} />
    </div>;
}

const PRINCIPLES = ['Value', 'Alignment', 'Leadership', 'Assurance'];

function StrategyForm({ start, thisYear, onDone, onCancel }: { start?: Body; thisYear: number; onDone: () => void; onCancel: () => void }) {
    const [b, setB] = useState<Body>(start ?? { policy: '', scope: '', horizonYears: 5, objectives: [{ title: '', kpi: 'Asset availability', target: 95, unit: '%', direction: 'at_least', dueYear: thisYear + 1, principle: 'Value' }] });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const setO = (i: number, k: keyof Objective, v: string | number) => setB((x) => ({ ...x, objectives: x.objectives.map((o, j) => (j === i ? { ...o, [k]: v } : o)) }));
    const save = async () => {
        setError('');
        if (b.policy.trim().length < 50) return setError('Write the policy in at least 50 characters.');
        if (b.scope.trim().length < 10) return setError('Describe the scope in at least 10 characters.');
        if (b.objectives.some((o) => o.title.trim().length < 5 || o.kpi.trim().length < 3 || !o.unit.trim())) return setError('Every objective needs a title, a measure and a unit.');
        setBusy(true);
        try { await callBackend('/api/org/ast/planning/strategy/save', { strategy: b }); onDone(); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title='Asset management policy' note='Why assets are managed, the principles followed (value, alignment, leadership, assurance) and the commitments made.'>
            <TextArea id='strat-policy' label='Policy' rows={6} maxLength={4000} value={b.policy} onChange={(e) => setB({ ...b, policy: e.target.value })} />
            <TextArea id='strat-scope' label='Scope (sites, asset groups covered)' rows={3} maxLength={1000} value={b.scope} onChange={(e) => setB({ ...b, scope: e.target.value })} />
            <Field id='strat-horizon' label='Plan horizon (years)' type='number' inputMode='numeric' min={1} max={30} value={String(b.horizonYears)} onChange={(e) => setB({ ...b, horizonYears: Math.round(Number(e.target.value) || 1) })} />
        </Panel>
        {b.objectives.map((o, i) => <Panel key={i} title={`Objective ${i + 1}`} action={b.objectives.length > 1 ? <button type='button' aria-label={`Remove objective ${i + 1}`} onClick={() => setB({ ...b, objectives: b.objectives.filter((_, j) => j !== i) })} className='flex h-11 w-11 items-center justify-center text-danger'><Trash2 className='h-4 w-4' /></button> : undefined}>
            <Field id={`obj-title-${i}`} label='Objective' maxLength={120} value={o.title} onChange={(e) => setO(i, 'title', e.target.value)} />
            <Field id={`obj-kpi-${i}`} label='Measure (KPI)' maxLength={80} value={o.kpi} onChange={(e) => setO(i, 'kpi', e.target.value)} />
            <div className='grid grid-cols-2 gap-2'>
                <SelectField id={`obj-dir-${i}`} label='Direction' value={o.direction} onChange={(e) => setO(i, 'direction', e.target.value)}><option value='at_least'>At least</option><option value='at_most'>At most</option></SelectField>
                <Field id={`obj-target-${i}`} label='Target' type='number' inputMode='decimal' value={String(o.target)} onChange={(e) => setO(i, 'target', Number(e.target.value))} />
                <Field id={`obj-unit-${i}`} label='Unit' maxLength={20} value={o.unit} onChange={(e) => setO(i, 'unit', e.target.value)} />
                <Field id={`obj-year-${i}`} label='By year' type='number' inputMode='numeric' min={thisYear} value={String(o.dueYear)} onChange={(e) => setO(i, 'dueYear', Math.round(Number(e.target.value)))} />
            </div>
            <SelectField id={`obj-principle-${i}`} label='Principle it serves' value={o.principle} onChange={(e) => setO(i, 'principle', e.target.value)}>
                <option value=''>None</option>{PRINCIPLES.map((p) => <option key={p} value={p}>{p}</option>)}
            </SelectField>
        </Panel>)}
        {b.objectives.length < 30 && <Button variant='secondary' onClick={() => setB({ ...b, objectives: [...b.objectives, { title: '', kpi: '', target: 0, unit: '', direction: 'at_least', dueYear: thisYear + 1, principle: '' }] })}><Plus className='h-4 w-4' />Add objective</Button>}
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save draft</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}
