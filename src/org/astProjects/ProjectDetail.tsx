import { useState } from 'react';
import { Check, Circle } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, Spinner, useLoad } from '../../admin/kit';
import { Decision, History, Panel, StatusBadge, fmtDate, money, type DecisionAction } from '../astPlanning/common';
import IdeaForm from './IdeaForm';
import ReviewForm from './ReviewForm';
import { Gantt, ScheduleEditor, scheduleBars } from './Schedule';
import { loadProject, type Deliverable, type Detail, type Reference } from './types';

// One project: where it is in the lifecycle, the idea, the technical review, the current stage's deliverables,
// budget, schedule (Gantt) and the gate decision waiting for the right person.

type Mode = 'view' | 'idea' | 'review' | 'schedule';

export default function ProjectDetail({ id, refData, onClose }: { id: string; refData: Reference; onClose: () => void }) {
    const { data, error, loading, reload } = useLoad(() => loadProject(id), [id]);
    const [mode, setMode] = useState<Mode>('view');
    const [budgetFit, setBudgetFit] = useState('');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Project not found.'}</Alert>;
    const back = () => { setMode('view'); reload(); };
    if (mode === 'idea') return <IdeaForm refData={refData} project={data.project} onDone={back} onCancel={() => setMode('view')} />;
    if (mode === 'review') return <ReviewForm refData={refData} project={data.project} onDone={back} onCancel={() => setMode('view')} />;
    if (mode === 'schedule') return <ScheduleEditor refData={refData} project={data.project} onDone={back} onCancel={() => setMode('view')} />;
    return <View data={data} refData={refData} reload={reload} setMode={setMode} budgetFit={budgetFit} setBudgetFit={setBudgetFit} onClose={onClose} />;
}

function View({ data, refData, reload, setMode, budgetFit, setBudgetFit, onClose }: { data: Detail; refData: Reference; reload: () => void; setMode: (m: Mode) => void; budgetFit: string; setBudgetFit: (v: string) => void; onClose: () => void }) {
    const p = data.project, can = data.can, cur = p.currency || refData.currency;
    const stage = refData.stages.find((s) => s.code === p.stage)!;
    const next = refData.stages[stage.n];
    const run = async (action: string, body: Record<string, unknown>) => { await callBackend('/api/org/ast/projects/action', { id: p.id, action, ...body }); reload(); };
    const gateTo = refData.stages.find((s) => s.code === p.gate?.to);
    const actions: DecisionAction[] = [
        ...(can.submitIdea ? [{ key: 'submit_idea', label: 'Add to the bucket list', confirm: 'The idea is described as fully as I can at this stage.' }] : []),
        ...(can.requestGate ? [{ key: 'request_gate', label: next ? `Request gate to ${next.label}` : 'Request close-out', reason: 'optional' as const, confirm: `${stage.label} is complete and ready for the gate.` }] : []),
        ...(can.withdrawGate ? [{ key: 'withdraw_gate', label: 'Withdraw gate request', variant: 'secondary' as const }] : []),
        ...(can.finance ? [
            { key: 'finance_confirm', label: 'Confirm finance review', reason: 'required' as const, confirm: 'Estimate, contingency, accounting treatment and funding are checked.',
                extra: <SelectField id='prj-budgetfit' label='Capital plan' value={budgetFit} onChange={(e) => setBudgetFit(e.target.value)}><option value=''>Choose…</option><option value='in_budget'>In the approved capital plan</option><option value='needs_budget'>Not yet budgeted: needs provision</option></SelectField>,
                extraValue: () => ({ budgetFit }), valid: () => (budgetFit ? '' : 'Say whether it is in the capital plan.') },
            { key: 'finance_return', label: 'Return to project', variant: 'danger' as const, reason: 'required' as const },
        ] : []),
        ...(can.decideGate ? [
            { key: 'approve_gate', label: p.status === 'gate_approval' ? `Approve budget level ${p.gate?.steps?.find((s) => s.status === 'pending')?.level ?? ''}` : gateTo ? `Pass gate to ${gateTo.label}` : 'Close the project', reason: 'optional' as const, confirm: 'I have reviewed the stage deliverables and agree the project moves on. I did not propose or request it.' },
            { key: 'return_gate', label: 'Return to the stage', variant: 'secondary' as const, reason: 'required' as const },
            { key: 'reject', label: 'Reject the project', variant: 'danger' as const, reason: 'required' as const },
        ] : []),
        ...(can.hold ? [{ key: 'hold', label: 'Put on hold', variant: 'secondary' as const, reason: 'required' as const }] : []),
        ...(can.resume ? [{ key: 'resume', label: 'Resume', reason: 'required' as const }] : []),
        ...(can.cancel ? [{ key: 'cancel', label: 'Cancel project', variant: 'danger' as const, reason: 'required' as const }] : []),
    ];
    const b = data.budget;
    const bars = scheduleBars(p, refData);
    return <div className='space-y-3'>
        <Panel title={`${p.id} · ${p.name}`} note={`${p.nodeCode} ${p.nodeName} · proposed by ${p.createdByName} on ${fmtDate(p.createdAt)}${p.leadByName ? ` · led by ${p.leadByName}` : ''}`} action={<StatusBadge status={p.status} />}>
            <ol className='flex gap-1 overflow-x-auto overscroll-x-contain pb-1' aria-label='Project lifecycle'>
                {refData.stages.map((s) => { const done = s.n < stage.n || p.status === 'closed'; const now = s.n === stage.n && p.status !== 'closed';
                    return <li key={s.code} aria-current={now ? 'step' : undefined} className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 text-xs ${now ? 'border-brand bg-brand text-onbrand' : done ? 'border-brand text-ink' : 'border-line text-muted'}`}>
                        {done ? <Check aria-hidden className='h-3 w-3' /> : <Circle aria-hidden className='h-3 w-3' />}{s.n}. {s.short}
                    </li>; })}
            </ol>
            <p className='text-sm text-ink'><b>{stage.n}. {stage.label}:</b> {stage.purpose}</p>
            {p.returnReason && p.status === 'active' && <Alert tone='warn'>Returned: {p.returnReason}</Alert>}
            {p.status === 'rejected' && p.returnReason && <Alert tone='error'>Rejected: {p.returnReason}</Alert>}
        </Panel>

        {p.gate && <Panel title={`Gate: ${refData.stages.find((s) => s.code === p.gate!.from)?.label} → ${gateTo?.label ?? 'close-out'}`} note={`Requested by ${p.gate.requestedByName} on ${fmtDate(p.gate.requestedAt)}${p.gate.note ? ` · ${p.gate.note}` : ''}`}>
            {p.gate.amount !== undefined && <p className='text-sm text-ink'>Budget asked: <b>{money(p.gate.amount, cur)}</b></p>}
            {p.gate.finance && <p className='text-sm text-ink'>Finance: {p.gate.finance.outcome === 'in_budget' ? 'in the capital plan' : 'needs budget provision'} · {p.gate.finance.byName} · {p.gate.finance.note}</p>}
            {p.gate.steps?.map((s) => <p key={s.level} className='text-sm text-ink'>{s.level} · {s.positionTitle}: {s.status === 'approved' ? `approved by ${s.byName} on ${fmtDate(s.at)}` : 'waiting'}</p>)}
            {can.decideWhy && <p className='text-xs text-muted'>{can.decideWhy}</p>}
        </Panel>}

        <Panel title='Stage deliverables' note={stage.built ? 'Completed from the project data.' : 'Tick each item with where the evidence is. Detailed screens for this stage come in the project-management phase.'}>
            <ul className='space-y-2'>{data.deliverables.map((d) => <DeliverableRow key={d.code} d={d} canTick={can.tick} projectId={p.id} onDone={reload} />)}</ul>
        </Panel>

        <Panel title='Budget' note='Committed and actual will come from purchase orders and invoices once the project reaches execution.'>
            <dl className='grid grid-cols-2 gap-2 text-sm'>
                <div><dt className='text-xs text-muted'>Rough estimate (idea)</dt><dd className='text-ink'>{money(b.rough, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Technical estimate + contingency</dt><dd className='text-ink'>{money(b.technical, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Approved budget</dt><dd className='font-semibold text-ink'>{money(b.approved, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Committed · actual</dt><dd className='text-ink'>{money(b.committed, cur)} · {money(b.actual, cur)}</dd></div>
                {b.approved > 0 && <div className='col-span-2'><dt className='text-xs text-muted'>Remaining</dt><dd className='text-ink'>{money(b.remaining, cur)} ({b.consumedPct}% used)</dd></div>}
            </dl>
        </Panel>

        <Panel title='Schedule' action={can.editSchedule ? <Button variant='secondary' onClick={() => setMode('schedule')}>Plan</Button> : undefined}>
            <Gantt bars={bars} />
        </Panel>

        {p.review && <Panel title='Technical review' note={`${p.review.reviewedByName ?? ''} · ${fmtDate(p.review.reviewedAt ?? '')}`} action={can.editReview ? <Button variant='secondary' onClick={() => setMode('review')}>Edit</Button> : undefined}>
            <p className='text-sm text-ink'>Feasibility: <b>{p.review.feasibility === 'feasible' ? 'Feasible' : p.review.feasibility === 'not_feasible' ? 'Not feasible' : 'Feasible with conditions'}</b>{p.review.conditions ? ` · ${p.review.conditions}` : ''}</p>
            {data.analysis && <p className='text-sm text-ink'>Recommended: {p.review.options.find((o) => o.code === p.review!.recommended)?.label} · capital {money(data.analysis.capex, cur)} + contingency {money(data.analysis.contingency, cur)} = <b>{money(data.analysis.budget, cur)}</b> · {refData.estimateClasses.find((c) => c.code === p.review!.estimateClass)?.label} · {p.review.durationMonths} months</p>}
            {data.analysis && <ul className='space-y-1'>{p.review.options.map((o, i) => { const a = data.analysis!.analysis[i]; return <li key={i} className='text-xs text-soft'>{o.code === p.review!.recommended ? '★ ' : ''}{o.label}: whole-life {money(a?.lcc, cur)} · NPV {money(a?.npv, cur)} · per year {money(a?.eac, cur)} · risk after {o.riskAfter}</li>; })}</ul>}
            <details className='text-sm text-ink'><summary className='min-h-11 cursor-pointer py-2 font-semibold'>Technical considerations</summary>
                <dl className='space-y-2'>{refData.technicalSections.map((s) => <div key={s.code}><dt className='text-xs text-muted'>{s.label}</dt><dd className='whitespace-pre-line'>{p.review!.sections[s.code]}</dd></div>)}</dl>
            </details>
            <p className='whitespace-pre-line text-sm text-ink'><b>Why:</b> {p.review.recommendationReason}</p>
        </Panel>}
        {!p.review && can.editReview && <Button onClick={() => setMode('review')}>Start the technical review</Button>}

        <Panel title='The idea' action={can.editIdea ? <Button variant='secondary' onClick={() => setMode('idea')}>Edit</Button> : undefined}>
            <dl className='grid grid-cols-2 gap-2 text-sm'>
                <div className='col-span-2'><dt className='text-xs text-muted'>Asset type</dt><dd className='text-ink'>{p.assetTypeLabel}</dd></div>
                <div className='col-span-2'><dt className='text-xs text-muted'>Project type</dt><dd className='text-ink'>{p.projectTypeLabel}</dd></div>
                <div><dt className='text-xs text-muted'>Impact</dt><dd className='text-ink'>{p.impactLabel}</dd></div>
                <div><dt className='text-xs text-muted'>Desired year</dt><dd className='text-ink'>{p.desiredYear}</dd></div>
                {p.replacesAsset && <div><dt className='text-xs text-muted'>Replaces</dt><dd className='text-ink'>{p.replacesAsset}</dd></div>}
            </dl>
            <p className='whitespace-pre-line text-sm text-ink'>{p.description}</p>
            <p className='whitespace-pre-line text-sm text-ink'><b>Potential benefits:</b> {p.benefits}</p>
            {p.benefitLabels?.length > 0 && <p className='text-xs text-soft'>{p.benefitLabels.join(' · ')}</p>}
            {p.notes && <p className='whitespace-pre-line text-xs text-soft'>{p.notes}</p>}
        </Panel>

        <Decision actions={actions} run={run} />
        <History rows={p.history} />
        <Button variant='secondary' onClick={onClose}>Back to the list</Button>
    </div>;
}

function DeliverableRow({ d, canTick, projectId, onDone }: { d: Deliverable; canTick: boolean; projectId: string; onDone: () => void }) {
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState(d.note);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const send = async (done: boolean) => {
        setError('');
        if (done && note.trim().length < 5) return setError('Say where the evidence is (at least 5 characters).');
        setBusy(true);
        try { await callBackend('/api/org/ast/projects/tick', { id: projectId, deliverable: d.code, done, note: note.trim() }); setOpen(false); onDone(); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not update.'); } finally { setBusy(false); }
    };
    return <li className='space-y-1'>
        <div className='flex items-start gap-2 text-sm text-ink'>
            <span aria-hidden className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${d.done ? 'border-brand bg-brand text-onbrand' : 'border-line'}`}>{d.done && <Check className='h-3.5 w-3.5' />}</span>
            <span className='min-w-0 flex-1'>{d.label}<span className='sr-only'>{d.done ? ' (done)' : ' (not done)'}</span>
                {d.done && !d.auto && <span className='block text-xs text-muted'>{d.byName} · {fmtDate(d.at)} · {d.note}</span>}</span>
            {canTick && !d.auto && !open && <button type='button' onClick={() => setOpen(true)} className='min-h-11 px-2 text-xs font-semibold text-brand'>{d.done ? 'Reopen' : 'Complete'}</button>}
        </div>
        {open && <div className='space-y-2 pl-7'>
            {!d.done && <Field id={'del-' + d.code} label='Evidence (document, reference)' maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
            {error && <Alert tone='error'>{error}</Alert>}
            <div className='flex gap-2'><Button busy={busy} onClick={() => send(!d.done)}>{d.done ? 'Reopen' : 'Mark complete'}</Button><Button variant='secondary' onClick={() => setOpen(false)}>Cancel</Button></div>
        </div>}
    </li>;
}
