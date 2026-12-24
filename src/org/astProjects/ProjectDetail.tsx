import { AcquisitionBuying } from '../InvestmentBuying';
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, Spinner, SubTabs, useLoad } from '../../admin/kit';
import { Decision, History, Panel, StatusBadge, fmtDate, money, type DecisionAction } from '../astPlanning/common';
import { navigate } from '../../lib/route';
import IdeaForm from './IdeaForm';
import { AssessmentForm, BusinessCaseForm, EstimateForm, ScreeningForm } from './Appraisal';
import { BenefitsTab, CostTab } from './ProjectTabs';
import Versions from './Versions';
import { labelOf, loadProject, projectCall, stageName, stageNo, type Detail, type Reference } from './types';

// One acquisition from idea to commercial acceptance: overview and gates, benefits, screening, technical assessment,
// cost estimate and cost-benefit analysis, business case and delivery route, budget, versions and history. A managed
// project is run in Project Management; here its stages mirror the project phases.

type Tab = 'overview' | 'benefits' | 'screening' | 'technical' | 'estimate' | 'business' | 'cost' | 'buying' | 'versions' | 'history';
type Edit = '' | 'idea' | 'screening' | 'technical' | 'estimate' | 'business';

export default function ProjectDetail({ id, refData, onClose }: { id: string; refData: Reference; onClose: () => void }) {
    const { data, error, loading, reload } = useLoad(() => loadProject(id), [id]);
    const [tab, setTab] = useState<Tab>('overview');
    const [edit, setEdit] = useState<Edit>('');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the project.'}</Alert>;
    const d = data, p = d.project, can = d.can;
    const done = () => { setEdit(''); reload(); };
    if (edit === 'idea') return <IdeaForm refData={refData} project={p} override={!!can.override.editIdea} onDone={done} onCancel={() => setEdit('')} />;
    const props = { refData, project: p, onDone: done, onCancel: () => setEdit('') };
    if (edit === 'screening') return <ScreeningForm {...props} />;
    if (edit === 'technical') return <AssessmentForm {...props} />;
    if (edit === 'estimate') return <EstimateForm {...props} />;
    if (edit === 'business') return <BusinessCaseForm {...props} />;
    const tabs: Array<{ key: Tab; label: string }> = [
        { key: 'overview', label: 'Overview & gates' }, { key: 'benefits', label: `Benefits (${p.benefits.length})` },
        ...(p.screening || can.editScreening ? [{ key: 'screening' as Tab, label: 'Screening' }] : []),
        ...(p.assessment || can.editAssessment ? [{ key: 'technical' as Tab, label: 'Technical assessment' }] : []),
        ...(p.costEstimate || can.editEstimate ? [{ key: 'estimate' as Tab, label: 'Cost estimate & CBA' }] : []),
        ...(p.businessCase || can.editBusinessCase ? [{ key: 'business' as Tab, label: 'Business case & route' }] : []),
        ...(p.businessCase?.routeKind === 'direct' ? [{ key: 'buying' as Tab, label: 'Purchasing' }] : []), { key: 'cost', label: 'Budget & costs' }, { key: 'versions', label: `Versions (v${p.version})` }, { key: 'history', label: 'History' },
    ];
    return <div className='space-y-3'>
        <div className='rounded-xl border border-line bg-panel p-3'>
            <p className='font-mono text-xs text-brandsoft'>{p.id}{p.prjId ? ` · ${p.prjId}` : ''} · v{p.version}</p>
            <p className='text-base font-semibold text-ink'>{p.name}</p>
            <div className='mt-1 flex flex-wrap items-center gap-2 text-xs text-soft'>
                <StatusBadge status={p.status} /><span>{stageNo(refData, p.stage)}. {stageName(refData, p.stage)}</span><span>{p.nodePath || `${p.nodeCode} · ${p.nodeName}`}</span>
                {p.businessCase && <span>{p.businessCase.routeKind === 'project' ? 'Managed project' : 'Direct acquisition'}</span>}
            </div>
        </div>
        <Pipeline refData={refData} stage={p.stage} status={p.status} />
        <SubTabs value={tab} tabs={tabs} onChange={setTab} />
        {tab === 'overview' && <Overview d={d} refData={refData} reload={reload} onEdit={setEdit} />}
        {tab === 'benefits' && <BenefitsTab d={d} refData={refData} reload={reload} />}
        {tab === 'screening' && <ScreeningView d={d} refData={refData} onEdit={() => setEdit('screening')} />}
        {tab === 'technical' && <AssessmentView d={d} refData={refData} onEdit={() => setEdit('technical')} />}
        {tab === 'estimate' && <EstimateView d={d} refData={refData} onEdit={() => setEdit('estimate')} />}
        {tab === 'business' && <BusinessView d={d} refData={refData} onEdit={() => setEdit('business')} />}
        {tab === 'buying' && <AcquisitionBuying p={p} purchases={d.purchases} can={can} currency={p.currency || refData.currency} limit={d.budget.approved || p.budget?.technical || 0} reload={reload} />}
        {tab === 'cost' && <CostTab d={d} refData={refData} reload={reload} />}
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

function Overview({ d, refData, reload, onEdit }: { d: Detail; refData: Reference; reload: () => void; onEdit: (e: Edit) => void }) {
    const p = d.project, can = d.can, ov = can.override, cur = p.currency || refData.currency;
    const [tickNote, setTickNote] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [budgetFit, setBudgetFit] = useState('');
    const [budgetLine, setBudgetLine] = useState('');
    const act = (key: string, body: Record<string, unknown>) => projectCall('action', { id: p.id, action: key, ...body }).then(reload);
    const tick = async (code: string, isDone: boolean) => {
        setError(''); setBusy(code);
        try { await projectCall('tick', { id: p.id, deliverable: code, done: !isDone, note: tickNote[code] ?? '' }); reload(); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not update.'); } finally { setBusy(''); }
    };
    const actions: DecisionAction[] = [];
    if (can.submitIdea) actions.push({ key: 'submit_idea', label: 'Submit to the bucket list', confirm: 'The idea is described as fully as I can at this stage.', override: !!ov.submitIdea });
    if (can.requestGate) actions.push({ key: 'request_gate', label: p.stage === 'business_case' ? 'Submit for investment approval' : p.stage === 'acceptance' ? 'Request close-out' : 'Request next stage', reason: 'optional', confirm: `${stageName(refData, p.stage)} is complete and ready for the gate.`, override: !!ov.requestGate });
    if (can.withdrawGate) actions.push({ key: 'withdraw_gate', label: 'Withdraw gate request', variant: 'secondary' });
    if (can.finance) {
        actions.push({ key: 'finance_confirm', label: 'Confirm finance review', reason: 'required', confirm: 'Estimate, contingency, accounting treatment and funding checked.', override: !!ov.finance,
            extra: <div className='space-y-2'><SelectField id='fin-fit' label='Capital budget' value={budgetFit} onChange={(e) => setBudgetFit(e.target.value)}><option value=''>Choose…</option><option value='in_budget'>In the capital budget</option><option value='needs_budget'>Needs budget</option></SelectField>
                <Field id='fin-line' label='Budget line allocated' maxLength={80} value={budgetLine} onChange={(e) => setBudgetLine(e.target.value)} hint='Capital budget code, GL or project code' /></div>,
            extraValue: () => ({ budgetFit, budgetLine }), valid: () => (!budgetFit ? 'Say whether it is in the capital budget.' : budgetLine.trim().length < 3 ? 'Allocate the budget line.' : '') });
        actions.push({ key: 'finance_return', label: 'Return', variant: 'secondary', reason: 'required', override: !!ov.finance });
    }
    if (can.decideGate) {
        actions.push({ key: 'approve_gate', label: p.status === 'gate_approval' ? 'Approve investment at my level' : 'Approve gate', reason: 'optional', confirm: 'I reviewed the stage deliverables and agree the project moves on.', override: !!ov.decideGate });
        actions.push({ key: 'return_gate', label: 'Return', variant: 'secondary', reason: 'required', override: !!ov.decideGate });
        actions.push({ key: 'reject', label: 'Reject', variant: 'danger', reason: 'required', override: !!ov.decideGate });
    }
    if (can.hold) actions.push({ key: 'hold', label: 'Put on hold', variant: 'secondary', reason: 'required', override: !!ov.hold });
    if (can.resume) actions.push({ key: 'resume', label: 'Resume', reason: 'required', override: !!ov.resume });
    if (can.cancel) actions.push({ key: 'cancel', label: 'Cancel', variant: 'danger', reason: 'required', override: !!ov.cancel });
    const g = p.gate;
    return <div className='space-y-3'>
        {p.returnReason && p.status === 'active' && <Alert tone='warn'>Returned: {p.returnReason}</Alert>}
        {p.prjId && <Panel title={`Managed project ${p.prjId}`} note='Sourcing, award, delivery, handover and commercial acceptance run in Project Management; this record mirrors the phase.'>
            <p className='text-sm text-ink'>{d.prj ? `Phase ${d.prj.phase} · ${d.prj.status}${d.prj.manager ? ` · manager ${d.prj.manager}` : ''}${d.prj.score ? ` · score ${d.prj.score}%` : ''}` : 'Project not available to you.'}</p>
            <Button variant='secondary' onClick={() => navigate(`organization_home/prj_projects/${p.prjId}`)}>Open in Project Management</Button>
        </Panel>}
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
        {!p.prjId && p.status !== 'draft' && <Panel title={`${stageName(refData, p.stage)} checklist`} note='Each deliverable needs evidence (document number) before the gate can be requested.'>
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
        </Panel>}
        {(p.gates ?? []).length > 0 && <Panel title='Gates passed'><ul className='space-y-1'>{(p.gates ?? []).map((x, i) => <li key={i} className={`text-xs text-soft ${x.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>
            {stageName(refData, x.from)} → {x.to === 'closed' ? 'close-out' : stageName(refData, x.to)} · {x.decidedByName} · {fmtDate(x.decidedAt)}{x.note ? ` · ${x.note}` : ''}</li>)}</ul></Panel>}
        {Object.values(ov).some(Boolean) && <p className='text-xs text-muted'>Blue-outlined actions are available only through the test-mode or super-admin override and are logged.</p>}
    </div>;
}

function ScreeningView({ d, refData, onEdit }: { d: Detail; refData: Reference; onEdit: () => void }) {
    const s = d.project.screening;
    if (!s) return <Panel title='Screening' note='Not done yet.' action={d.can.editScreening ? <Button onClick={onEdit}>Screen the idea</Button> : undefined} />;
    const rec = { proceed: 'Proceed to technical assessment', park: 'Park for a later cycle', reject: 'Reject' }[s.recommendation];
    return <Panel title={`Screening · ${s.totalPct}%`} note={s.byName ? `by ${s.byName} · ${fmtDate(s.at ?? '')}` : undefined} action={d.can.editScreening ? <Button variant='secondary' onClick={onEdit}>Edit</Button> : undefined}>
        <ul className='space-y-1'>{refData.lists.projectScreeningCriteria.filter((c) => s.scores[c.code]).map((c) => <li key={c.code} className='flex justify-between gap-2 text-sm'><span className='text-ink'>{c.label}</span><b className='text-ink'>{s.scores[c.code]} / 5</b></li>)}</ul>
        <p className='text-sm text-ink'>Recommendation: <b>{rec}</b></p>
        <p className='whitespace-pre-line text-sm text-soft'>{s.comments}</p>
    </Panel>;
}

function AssessmentView({ d, refData, onEdit }: { d: Detail; refData: Reference; onEdit: () => void }) {
    const a = d.project.assessment, L = refData.lists;
    if (!a) return <Panel title='Technical assessment' note='Not started.' action={d.can.editAssessment ? <Button onClick={onEdit}>Start the assessment</Button> : undefined} />;
    return <Panel title='Technical assessment' note={a.assessedByName ? `by ${a.assessedByName} · ${fmtDate(a.assessedAt ?? '')}` : undefined} action={d.can.editAssessment ? <Button variant='secondary' onClick={onEdit}>Edit</Button> : undefined}>
        {L.projectReviewSections.filter((x) => a.sections[x.code]).map((x) => <div key={x.code}><p className='text-xs font-semibold text-ink'>{x.label}</p><p className='whitespace-pre-line text-sm text-soft'>{a.sections[x.code]}</p></div>)}
        <p className='text-sm text-ink'>Feasibility: <b>{labelOf(L.projectFeasibility, a.feasibility)}</b>{a.conditions ? ` · ${a.conditions}` : ''}</p>
    </Panel>;
}

function EstimateView({ d, refData, onEdit }: { d: Detail; refData: Reference; onEdit: () => void }) {
    const r = d.project.costEstimate, cur = d.project.currency || refData.currency, L = refData.lists;
    if (!r) return <Panel title='Cost estimate & cost-benefit analysis' note='Not started.' action={d.can.editEstimate ? <Button onClick={onEdit}>Prepare the estimate</Button> : undefined} />;
    const an = new Map((d.analysis?.analysis ?? []).map((x) => [x.code, x]));
    return <div className='space-y-3'>
        <Panel title='Options and cost-benefit analysis' note={r.estimatedByName ? `by ${r.estimatedByName} · ${fmtDate(r.estimatedAt ?? '')}` : undefined} action={d.can.editEstimate ? <Button variant='secondary' onClick={onEdit}>Edit</Button> : undefined}>
            <ul className='space-y-2'>{r.options.map((o, i) => { const code = `OPT-${i + 1}`, a = an.get(code); return <li key={code} className={`rounded-lg border p-2 text-xs ${r.recommended === code ? 'border-brand bg-brand/5' : 'border-line'}`}>
                <p className='text-sm font-semibold text-ink'>{code} · {o.label}{r.recommended === code ? ' (recommended)' : ''}</p>
                <p className='text-soft'>{labelOf(L.projectOptionTypes, o.type)} · capital {money(o.capex, cur)} · running {money(o.annualOpex, cur)}/yr · benefit {money(o.annualBenefit, cur)}/yr · {o.lifeYears} yrs</p>
                {a && <p className='text-ink'>Whole-life {money(a.lcc, cur)} · NPV {money(a.npv, cur)} · per year {money(a.eac, cur)} · payback {a.paybackYears === null ? '—' : `${a.paybackYears.toFixed(1)} yrs`}</p>}
            </li>; })}</ul>
            <p className='whitespace-pre-line text-sm text-ink'>{r.recommendationReason}</p>
            <p className='text-sm text-ink'>Estimate class: {labelOf(L.projectEstimateClasses, r.estimateClass)} · contingency {r.contingencyPct}% · {r.durationMonths} months</p>
            {d.analysis && <p className='text-sm text-ink'>Budget to approve: <b>{money(d.analysis.budget, cur)}</b></p>}
        </Panel>
        {r.breakdown?.length ? <Panel title='Cost breakdown'><ul className='space-y-1 text-sm'>{r.breakdown.map((x) => <li key={x.category} className='flex justify-between gap-2'><span className='text-ink'>{labelOf(L.projectCostCategories, x.category)}</span><span className='tabular-nums text-ink'>{money(x.amount, cur)}</span></li>)}</ul></Panel> : null}
    </div>;
}

function BusinessView({ d, refData, onEdit }: { d: Detail; refData: Reference; onEdit: () => void }) {
    const b = d.project.businessCase, L = refData.lists;
    if (!b) return <Panel title='Business case & delivery route' note='Not written yet.' action={d.can.editBusinessCase ? <Button onClick={onEdit}>Write the business case</Button> : undefined} />;
    return <Panel title='Business case & delivery route' note={b.byName ? `by ${b.byName} · ${fmtDate(b.at ?? '')}` : undefined} action={d.can.editBusinessCase ? <Button variant='secondary' onClick={onEdit}>Edit</Button> : undefined}>
        {L.projectBusinessCaseSections.filter((x) => b.sections[x.code]).map((x) => <div key={x.code}><p className='text-xs font-semibold text-ink'>{x.label}</p><p className='whitespace-pre-line text-sm text-soft'>{b.sections[x.code]}</p></div>)}
        <p className='text-sm text-ink'>Delivery route: <b>{labelOf(L.projectDeliveryRoutes, b.route)}</b></p>
        <p className='whitespace-pre-line text-sm text-soft'>{b.routeReason}</p>
        <p className='text-sm text-ink'>Funding: {b.fundingSource}{b.targetStart ? ` · target start ${b.targetStart}` : ''}</p>
    </Panel>;
}
