import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, Spinner, SubTabs, useLoad } from '../../admin/kit';
import { Decision, History, Panel, StatusBadge, fmtDate, money, type DecisionAction } from '../astPlanning/common';
import IdeaForm from './IdeaForm';
import ReviewForm from './ReviewForm';
import { Gantt, ScheduleEditor, scheduleBars } from './Schedule';
import { BenefitsTab, CostTab, RaidTab, Rag, ResourcesTab, StatusTab } from './ProjectTabs';
import Versions from './Versions';
import { labelOf, loadProject, projectCall, stageName, stageNo, type Detail, type Reference } from './types';

// One project from idea to handover: overview and gates, benefits, technical review, plan (Gantt, CPM, baselines),
// cost and earned value, resources, RAID, status reports, version control and history.

type Tab = 'overview' | 'benefits' | 'review' | 'plan' | 'cost' | 'resources' | 'raid' | 'status' | 'versions' | 'history';

export default function ProjectDetail({ id, refData, onClose }: { id: string; refData: Reference; onClose: () => void }) {
    const [baseline, setBaseline] = useState('');
    const { data, error, loading, reload } = useLoad(() => loadProject(id, baseline), [id, baseline]);
    const [tab, setTab] = useState<Tab>('overview');
    const [edit, setEdit] = useState<'' | 'idea' | 'review' | 'schedule'>('');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the project.'}</Alert>;
    const d = data, p = d.project, can = d.can;
    const done = () => { setEdit(''); reload(); };
    if (edit === 'idea') return <IdeaForm refData={refData} project={p} override={!!can.override.editIdea} onDone={done} onCancel={() => setEdit('')} />;
    if (edit === 'review') return <ReviewForm refData={refData} project={p} onDone={done} onCancel={() => setEdit('')} />;
    if (edit === 'schedule') return <ScheduleEditor refData={refData} project={p} onDone={done} onCancel={() => setEdit('')} />;
    const tabs: Array<{ key: Tab; label: string }> = [
        { key: 'overview', label: 'Overview' }, { key: 'benefits', label: `Benefits (${p.benefits.length})` },
        ...(p.review || can.editReview ? [{ key: 'review' as Tab, label: 'Technical review' }] : []),
        { key: 'plan', label: 'Plan & Gantt' }, { key: 'cost', label: 'Cost & earned value' }, { key: 'resources', label: 'Resources' },
        { key: 'raid', label: `RAID (${(p.raid ?? []).filter((x) => x.status === 'open').length})` }, { key: 'status', label: 'Status reports' },
        { key: 'versions', label: `Versions (v${p.version})` }, { key: 'history', label: 'History' },
    ];
    return <div className='space-y-3'>
        <div className='rounded-xl border border-line bg-panel p-3'>
            <p className='font-mono text-xs text-brandsoft'>{p.id}{p.projectNumber ? ` · ${p.projectNumber}` : ''} · v{p.version}</p>
            <p className='text-base font-semibold text-ink'>{p.name}</p>
            <div className='mt-1 flex flex-wrap items-center gap-2 text-xs text-soft'>
                <StatusBadge status={p.status} /><span>{stageNo(refData, p.stage)}. {stageName(refData, p.stage)}</span><span>{p.nodePath || `${p.nodeCode} · ${p.nodeName}`}</span>
                {p.statusReports?.length ? <Rag refData={refData} code={p.statusReports[p.statusReports.length - 1].overall} /> : null}
            </div>
        </div>
        <Pipeline refData={refData} stage={p.stage} status={p.status} />
        <SubTabs value={tab} tabs={tabs} onChange={setTab} />
        {tab === 'overview' && <Overview d={d} refData={refData} reload={reload} onEdit={setEdit} />}
        {tab === 'benefits' && <BenefitsTab d={d} refData={refData} reload={reload} />}
        {tab === 'review' && <ReviewView d={d} refData={refData} onEdit={() => setEdit('review')} />}
        {tab === 'plan' && <PlanView d={d} refData={refData} reload={reload} baseline={baseline} setBaseline={setBaseline} onEdit={() => setEdit('schedule')} />}
        {tab === 'cost' && <CostTab d={d} refData={refData} reload={reload} />}
        {tab === 'resources' && <ResourcesTab d={d} refData={refData} />}
        {tab === 'raid' && <RaidTab d={d} refData={refData} reload={reload} />}
        {tab === 'status' && <StatusTab d={d} refData={refData} reload={reload} />}
        {tab === 'versions' && <Versions d={d} refData={refData} reload={reload} />}
        {tab === 'history' && <Panel title='History'><History rows={p.history.map((h) => ({ ...h, action: `${h.version ? `v${h.version} · ` : ''}${h.override ? '[override] ' : ''}${h.action}` })).slice().reverse()} /></Panel>}
        <Button variant='secondary' onClick={onClose}>Back to projects</Button>
    </div>;
}

function Pipeline({ refData, stage, status }: { refData: Reference; stage: string; status: string }) {
    const cur = refData.stageKeys.indexOf(stage), finished = status === 'closed';
    const list = useRef<HTMLOListElement>(null);
    useEffect(() => { const el = list.current?.querySelector<HTMLElement>('[aria-current="step"]'); if (el && list.current) list.current.scrollLeft = el.offsetLeft - 8; }, [stage]);
    return <ol ref={list} className='relative flex gap-1 overflow-x-auto overscroll-x-contain pb-1' aria-label='Project stages'>
        {refData.stageKeys.map((k, i) => { const past = i < cur || finished, now = i === cur && !finished; return <li key={k} aria-current={now ? 'step' : undefined}
            className={`min-w-[7rem] shrink-0 rounded-lg border px-2 py-1 text-[11px] ${now ? 'border-brand bg-brand/10 font-semibold text-ink' : past ? 'border-line bg-page text-soft' : 'border-dashed border-line text-muted'}`}>
            {past ? '✓ ' : ''}{i + 1}. {stageName(refData, k)}</li>; })}
    </ol>;
}

function Overview({ d, refData, reload, onEdit }: { d: Detail; refData: Reference; reload: () => void; onEdit: (e: 'idea' | 'review' | 'schedule') => void }) {
    const p = d.project, can = d.can, ov = can.override, cur = p.currency || refData.currency;
    const [tickNote, setTickNote] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [budgetFit, setBudgetFit] = useState('');
    const act = (key: string, body: Record<string, unknown>) => projectCall('action', { id: p.id, action: key, ...body }).then(reload);
    const tick = async (code: string, isDone: boolean) => {
        setError(''); setBusy(code);
        try { await projectCall('tick', { id: p.id, deliverable: code, done: !isDone, note: tickNote[code] ?? '' }); reload(); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not update.'); } finally { setBusy(''); }
    };
    const actions: DecisionAction[] = [];
    if (can.submitIdea) actions.push({ key: 'submit_idea', label: 'Put on the bucket list', confirm: 'The idea is described as fully as I can at this stage.', override: !!ov.submitIdea });
    if (can.requestGate) actions.push({ key: 'request_gate', label: p.stage === 'handover' ? 'Request close-out' : 'Request next stage', reason: 'optional', confirm: `${stageName(refData, p.stage)} is complete and ready for the gate.`, override: !!ov.requestGate });
    if (can.withdrawGate) actions.push({ key: 'withdraw_gate', label: 'Withdraw gate request', variant: 'secondary' });
    if (can.finance) {
        actions.push({ key: 'finance_confirm', label: 'Confirm finance review', reason: 'required', confirm: 'Estimate, contingency, accounting treatment and funding checked.', override: !!ov.finance,
            extra: <SelectField id='fin-fit' label='Capital plan' value={budgetFit} onChange={(e) => setBudgetFit(e.target.value)}><option value=''>Choose…</option><option value='in_budget'>In the capital plan</option><option value='needs_budget'>Needs budget</option></SelectField>,
            extraValue: () => ({ budgetFit }), valid: () => (budgetFit ? '' : 'Say whether it is in the capital plan.') });
        actions.push({ key: 'finance_return', label: 'Return', variant: 'secondary', reason: 'required', override: !!ov.finance });
    }
    if (can.decideGate) {
        actions.push({ key: 'approve_gate', label: p.status === 'gate_approval' ? 'Approve budget at my level' : 'Approve gate', reason: 'optional', confirm: 'I reviewed the stage deliverables and agree the project moves on.', override: !!ov.decideGate });
        actions.push({ key: 'return_gate', label: 'Return', variant: 'secondary', reason: 'required', override: !!ov.decideGate });
        actions.push({ key: 'reject', label: 'Reject project', variant: 'danger', reason: 'required', override: !!ov.decideGate });
    }
    if (can.hold) actions.push({ key: 'hold', label: 'Put on hold', variant: 'secondary', reason: 'required', override: !!ov.hold });
    if (can.resume) actions.push({ key: 'resume', label: 'Resume', reason: 'required', override: !!ov.resume });
    if (can.cancel) actions.push({ key: 'cancel', label: 'Cancel project', variant: 'danger', reason: 'required', override: !!ov.cancel });
    const g = p.gate;
    return <div className='space-y-3'>
        {p.returnReason && p.status === 'active' && <Alert tone='warn'>Returned: {p.returnReason}</Alert>}
        {g && <Panel title={`Gate: ${stageName(refData, g.from)} → ${g.to === 'closed' ? 'close-out' : stageName(refData, g.to)}`} note={`Requested by ${g.requestedByName} on ${fmtDate(g.requestedAt)}${g.amount ? ` · budget ${money(g.amount, cur)}` : ''}`}>
            {g.note && <p className='text-sm text-ink'>{g.note}</p>}
            {g.finance && <p className={`text-xs text-soft ${g.finance.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>Finance: {g.finance.outcome === 'in_budget' ? 'in the capital plan' : 'needs budget'} · {g.finance.byName} · {g.finance.note}</p>}
            {g.steps?.length ? <ol className='space-y-1'>{g.steps.map((s) => <li key={s.level} className={`flex items-center gap-2 text-xs ${s.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>
                {s.status === 'approved' ? <CheckCircle2 aria-hidden className='h-4 w-4 text-brand' /> : <Circle aria-hidden className='h-4 w-4 text-muted' />}
                <span className='text-ink'>{s.level} · {s.positionTitle}</span>{s.byName && <span className='text-muted'>{s.byName} · {fmtDate(s.at)}</span>}</li>)}</ol> : null}
            {can.decideWhy && !can.decideGate && <p className='text-xs text-muted'>{can.decideWhy}</p>}
        </Panel>}
        <Decision actions={actions} run={act} />
        <Panel title='The idea' action={can.editIdea ? <Button variant='secondary' testOverride={!!ov.editIdea} onClick={() => onEdit('idea')}>Edit</Button> : undefined}>
            <dl className='grid grid-cols-2 gap-2 text-sm'>
                <div><dt className='text-xs text-muted'>Project type</dt><dd className='text-ink'>{p.projectTypeLabel}</dd></div>
                <div><dt className='text-xs text-muted'>Impact</dt><dd className='text-ink'>{p.impactLabel}</dd></div>
                <div><dt className='text-xs text-muted'>Asset type</dt><dd className='text-ink'>{p.assetTypeLabel}</dd></div>
                <div><dt className='text-xs text-muted'>Desired year</dt><dd className='text-ink'>{p.desiredYear}</dd></div>
                <div><dt className='text-xs text-muted'>Rough estimate</dt><dd className='text-ink'>{money(p.estimate, cur)}</dd></div>
                <div><dt className='text-xs text-muted'>Approved budget</dt><dd className='font-semibold text-ink'>{d.budget.approved ? money(d.budget.approved, cur) : '—'}</dd></div>
                <div><dt className='text-xs text-muted'>Proposed by</dt><dd className='text-ink'>{p.createdByName} · {fmtDate(p.createdAt)}</dd></div>
                {p.replacesAsset && <div><dt className='text-xs text-muted'>Replaces</dt><dd className='text-ink'>{p.replacesAsset}</dd></div>}
            </dl>
            <p className='whitespace-pre-line text-sm text-ink'>{p.description}</p>
            {p.notes && <p className='whitespace-pre-line text-xs text-soft'>{p.notes}</p>}
        </Panel>
        <Panel title={`${stageName(refData, p.stage)} checklist`} note='Each deliverable needs evidence before the gate can be requested.'>
            <ul className='space-y-2'>{d.deliverables.map((x) => <li key={x.code} className='space-y-1 rounded-lg border border-line p-2'>
                <div className='flex items-start gap-2'>
                    {x.done ? <CheckCircle2 aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-brand' /> : <Circle aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-muted' />}
                    <div className='min-w-0 flex-1'><p className='text-sm text-ink'>{x.label}</p>
                        <p className='text-[11px] text-muted'>{x.code}{x.auto ? ' · completed automatically' : ''}{x.byName ? ` · ${x.byName} · ${fmtDate(x.at)}` : ''}{x.note ? ` · ${x.note}` : ''}</p></div>
                </div>
                {!x.auto && can.tick && <div className='flex items-end gap-2'>
                    {!x.done && <div className='flex-1'><Field id={`tick-${x.code}`} label='Evidence (document, reference)' maxLength={300} value={tickNote[x.code] ?? ''} onChange={(e) => setTickNote({ ...tickNote, [x.code]: e.target.value })} /></div>}
                    <Button variant='secondary' busy={busy === x.code} testOverride={!!ov.tick} onClick={() => tick(x.code, x.done)}>{x.done ? 'Reopen' : 'Mark done'}</Button>
                </div>}
            </li>)}</ul>
            {error && <Alert tone='error'>{error}</Alert>}
        </Panel>
        {(p.gates ?? []).length > 0 && <Panel title='Gates passed'><ul className='space-y-1'>{(p.gates ?? []).map((x, i) => <li key={i} className={`text-xs text-soft ${x.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>
            {stageName(refData, x.from)} → {x.to === 'closed' ? 'close-out' : stageName(refData, x.to)} · {x.decidedByName} · {fmtDate(x.decidedAt)}{x.note ? ` · ${x.note}` : ''}</li>)}</ul></Panel>}
        {Object.values(ov).some(Boolean) && <p className='text-xs text-muted'>Blue-outlined actions are available only through the test-mode or super-admin override and are logged.</p>}
    </div>;
}

function ReviewView({ d, refData, onEdit }: { d: Detail; refData: Reference; onEdit: () => void }) {
    const r = d.project.review, cur = d.project.currency || refData.currency, L = refData.lists;
    if (!r) return <Panel title='Technical review' note='Not started.' action={d.can.editReview ? <Button onClick={onEdit}>Start technical review</Button> : undefined} />;
    const an = new Map((d.analysis?.analysis ?? []).map((x) => [x.code, x]));
    return <div className='space-y-3'>
        <Panel title='Technical review' note={r.reviewedByName ? `by ${r.reviewedByName} · ${fmtDate(r.reviewedAt ?? '')}` : undefined} action={d.can.editReview ? <Button variant='secondary' onClick={onEdit}>Edit</Button> : undefined}>
            {L.projectReviewSections.filter((x) => r.sections[x.code]).map((x) => <div key={x.code}><p className='text-xs font-semibold text-ink'>{x.label}</p><p className='whitespace-pre-line text-sm text-soft'>{r.sections[x.code]}</p></div>)}
            <p className='text-sm text-ink'>Feasibility: <b>{labelOf(L.projectFeasibility, r.feasibility)}</b>{r.conditions ? ` · ${r.conditions}` : ''}</p>
            <p className='text-sm text-ink'>Estimate class: {labelOf(L.projectEstimateClasses, r.estimateClass)} · contingency {r.contingencyPct}% · {r.durationMonths} months</p>
        </Panel>
        <Panel title='Options'>
            <ul className='space-y-2'>{r.options.map((o, i) => { const code = `OPT-${i + 1}`, a = an.get(code); return <li key={code} className={`rounded-lg border p-2 text-xs ${r.recommended === code ? 'border-brand bg-brand/5' : 'border-line'}`}>
                <p className='text-sm font-semibold text-ink'>{code} · {o.label}{r.recommended === code ? ' (recommended)' : ''}</p>
                <p className='text-soft'>{labelOf(L.projectOptionTypes, o.type)} · capital {money(o.capex, cur)} · running {money(o.annualOpex, cur)}/yr · benefit {money(o.annualBenefit, cur)}/yr · {o.lifeYears} yrs</p>
                {a && <p className='text-ink'>Whole-life {money(a.lcc, cur)} · NPV {money(a.npv, cur)} · per year {money(a.eac, cur)} · payback {a.paybackYears === null ? '—' : `${a.paybackYears.toFixed(1)} yrs`}</p>}
            </li>; })}</ul>
            <p className='whitespace-pre-line text-sm text-ink'>{r.recommendationReason}</p>
            {d.analysis && <p className='text-sm text-ink'>Budget to approve: <b>{money(d.analysis.budget, cur)}</b></p>}
        </Panel>
    </div>;
}

function PlanView({ d, refData, reload, baseline, setBaseline, onEdit }: { d: Detail; refData: Reference; reload: () => void; baseline: string; setBaseline: (b: string) => void; onEdit: () => void }) {
    const p = d.project, bls = p.baselines ?? [];
    const active = bls.find((b) => b.code === (d.schedule?.baseline || baseline));
    const [name, setName] = useState('');
    const crit = d.schedule?.cpm.criticalIds ?? [];
    return <div className='space-y-3'>
        <div className='flex flex-wrap items-end gap-2'>
            {d.can.editPlan && <Button onClick={onEdit}>Edit schedule</Button>}
            {bls.length > 0 && <div className='min-w-[12rem] flex-1'><SelectField id='pl-bl' label='Compare with baseline' value={baseline || active?.code || ''} onChange={(e) => setBaseline(e.target.value)}>
                {bls.map((b) => <option key={b.code} value={b.code}>{b.code} · {b.name} · {fmtDate(b.at)}</option>)}</SelectField></div>}
        </div>
        {d.schedule && <p className='text-xs text-soft'>Forecast finish {d.schedule.cpm.finish || '—'}{active ? ` · baseline finish ${active.finish}` : ''} · {crit.length} task{crit.length === 1 ? '' : 's'} on the critical path</p>}
        <Gantt bars={scheduleBars(p, refData, d.schedule?.cpm.rows ?? [], active)} />
        {d.schedule && d.schedule.variance.some((v) => v.finishVar) && <Panel title='Slippage against baseline'>
            <ul className='space-y-1 text-xs'>{d.schedule.variance.filter((v) => v.finishVar).map((v) => <li key={v.id} className={(v.finishVar ?? 0) > 0 ? 'text-danger' : 'text-ink'}>{v.id}: finish {(v.finishVar ?? 0) > 0 ? '+' : ''}{v.finishVar} days{v.budgetVar ? ` · budget ${v.budgetVar > 0 ? '+' : ''}${v.budgetVar}` : ''}</li>)}</ul>
        </Panel>}
        {d.can.editPlan && (p.schedule?.tasks ?? []).length > 0 && <Panel title='Set a baseline' note='Freezes the current task dates and budgets so progress and slippage are measured against them. Up to 20 baselines.'>
            <Field id='bl-name' label='Baseline name' maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            <Decision actions={[{ key: 'baseline', label: 'Set baseline', reason: 'required', valid: () => (name.trim().length < 3 ? 'Name the baseline.' : '') }]}
                run={async (_k, body) => { await projectCall('baseline', { id: p.id, name: name.trim(), ...body }); setName(''); setBaseline(''); reload(); }} />
        </Panel>}
    </div>;
}
