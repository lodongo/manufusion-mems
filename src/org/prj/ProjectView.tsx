import { useLive } from './Follow';
import { useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Badge, Button, Spinner, SubTabs, useLoad } from '../../admin/kit';
import { Decision, Panel, fmtDate, type DecisionAction } from '../astPlanning/common';
import { moneyShort as money, useProjectMoney } from './moneyView';
import { GROUPS, PROJECT_STATUSES, SCORECARD_STATUSES, SCORE_KINDS } from '../../../backend/prjSpec';
import { GROUP_TYPES, RegisterGroup } from './Registers';
import Packages from './Packages';
import ScopePackages from './ScopePackages';
import ProjectMoney from './ProjectMoney';
import AssetCosts from './AssetCosts';
import { MethodCard, ProjectFunding, Sprints } from './ProjectHome';
import { KpiDashboard } from './Dashboards';
import { OneDashboard } from './ProjectDashboards';
import PhasePlan from './PhasePlan';
import MyActions from './MyActions';
import Labor from './Labor';
import Engagement from './Engagement';
import { Charter, PhaseChecklist, SchedulePanel } from './Plan';
import { loadProject, phaseName, prjCall, type Detail, type Entry, type Reference } from './types';
import { useProjectHistory } from './ProjectHistory';

// One project: overview and gates, charter and team, WBS, schedule, cost control, tenders, then the registers for
// contracts, HSE, quality, legal, control and close-out, performance scorecards, versions and history.

type Tab = 'home' | 'labor' | 'mine' | 'engagement' | 'plan' | 'funding' | 'money' | 'sprints' | 'overview' | 'actions' | 'charter' | 'schedule' | 'scope' | 'tenders' | 'assetcosts' | 'commercial' | 'hse' | 'quality' | 'legal' | 'control' | 'closeout' | 'performance' | 'versions';
const TONE = { brand: 'brand', warn: 'warn', danger: 'danger', muted: 'muted' } as const;
export const ProjectStatus = ({ status }: { status: string }) => { const s = PROJECT_STATUSES[status] ?? [status, 'muted']; return <Badge tone={TONE[s[1]]}>{s[0]}</Badge>; };


export default function ProjectView({ id, refData, onClose }: { id: string; refData: Reference; onClose: () => void }) {
    const [baseline, setBaseline] = useState('');
    const { data, error, loading, reload } = useLoad(() => loadProject(id, baseline), [id, baseline]);
    const [tab, setTab] = useState<Tab>('home'), [scope, setScope] = useState(''), view = useProjectMoney(data?.project.currency ?? '');
    // The page of the plan looks by itself.
    useLive(reload, 30, !!data && data.project.status === 'active' && tab !== 'plan');
    useProjectHistory(data ? `${data.project.id} · ${data.project.name}` : '', data?.project.history.slice().reverse().map((h) => ({ ...h, action: `${h.version ? `v${h.version} · ` : ''}${h.action}` })));
    if (loading && !data) return <Spinner />;
    if (!data) return <Alert tone='error'>{error || 'Could not load the project.'}</Alert>;
    const d = data, p = d.project;
    const count = (types: string[]) => d.entries.filter((e) => types.includes(e.type)).length;
    const tabs: Array<{ key: Tab; label: string }> = [
        { key: 'home', label: 'Dashboard' }, { key: 'mine', label: 'My actions' }, { key: 'plan', label: 'Phase plan' }, { key: 'labor', label: 'Labor' }, { key: 'engagement', label: 'Engagement' }, { key: 'overview', label: 'Steps and KPIs' }, { key: 'funding', label: 'Budget by year' }, { key: 'money', label: 'Project finance' }, ...(d.method === 'phases' ? [] : [{ key: 'sprints' as const, label: 'Sprints' }]),
        { key: 'actions', label: `Action tracker (${count(['action'])})` },
        { key: 'charter', label: 'Charter & team' }, { key: 'schedule', label: 'Schedule and baselines' }, { key: 'scope', label: 'Request for proposal' }, { key: 'tenders', label: 'Buying & tenders' }, { key: 'assetcosts', label: 'Asset costs' },
        ...(['commercial', 'hse', 'quality', 'legal', 'control', 'closeout'] as const).map((g) => ({ key: g as Tab, label: `${GROUPS[g]} (${count(GROUP_TYPES(g))})` })),
        { key: 'performance', label: 'Performance & scorecards' }, { key: 'versions', label: `Versions (v${p.version})` },
    ];
    return <div className='space-y-3'>
        <div className='rounded-xl border border-line bg-panel p-3'>
            <div className='float-right ml-2'>{view.button}</div><p className='font-mono text-xs text-brandsoft'>{p.id} · v{p.version}{p.source.id ? ` · ${p.source.id}` : ''}</p>
            <p className='text-base font-semibold text-ink'>{p.name}</p>
            <div className='mt-1 flex flex-wrap items-center gap-2 text-xs text-soft'><ProjectStatus status={p.status} /><span>{d.steps.length ? d.steps.map((x) => `${x.phaseName}: ${x.name.replace(/ complete$/, '')}`).slice(0, 2).join(', ') : phaseName(refData, p.phase)}</span><span>{p.nodePath || `${p.nodeCode} ${p.nodeName}`}</span>{p.lastScore && <span>Score {p.lastScore.total}% ({p.lastScore.rating})</span>}</div>
        </div>
        <SubTabs value={tab} tabs={tabs} onChange={(t) => { setScope(''); setTab(t); }} />
        {tab === 'home' && <OneDashboard d={d} onTab={(t) => setTab((t === 'sprints' && d.method === 'phases' ? 'plan' : t === 'wbs' ? 'plan' : t) as Tab)} />}
        {tab === 'mine' && <MyActions projectId={p.id} onPlan={(scope) => { setScope(scope ?? ''); setTab('plan'); }} />}
        {tab === 'labor' && <Labor projectId={p.id} onPlan={(s) => { setScope(s); setTab('plan'); }} />}
        {tab === 'engagement' && <Engagement projectId={p.id} />}
        {tab === 'plan' && <PhasePlan projectId={p.id} startScope={scope} onChanged={reload} onTab={(t) => setTab(t as Tab)} />}
        {tab === 'funding' && <ProjectFunding d={d} />}
        {tab === 'money' && <ProjectMoney projectId={p.id} />}
        {tab === 'sprints' && <Sprints d={d} reload={reload} />}
        {tab === 'overview' && <Overview refData={refData} d={d} reload={reload} />}
        {tab === 'charter' && <><Charter refData={refData} d={d} reload={reload} /><MethodCard key={d.method} d={d} reload={reload} /></>}
        {tab === 'schedule' && <SchedulePanel refData={refData} d={d} reload={reload} baseline={baseline} setBaseline={setBaseline} />}
        {tab === 'actions' && <RegisterGroup key='actions' types={['action']} refData={refData} d={d} reload={reload} />}
        {tab === 'scope' && <ScopePackages projectId={p.id} onChanged={reload} onScope={(s) => { setScope(s); setTab('plan'); }} />}
        {tab === 'assetcosts' && <AssetCosts projectId={p.id} />}
        {tab === 'tenders' && <Packages refData={refData} d={d} reload={reload} />}
        {(['commercial', 'hse', 'quality', 'legal', 'control', 'closeout'] as const).includes(tab as 'hse') && <RegisterGroup key={tab} types={GROUP_TYPES(tab).filter((t) => t !== 'action')} refData={refData} d={d} reload={reload} intro={tab === 'hse' ? <HseStrip d={d} /> : tab === 'quality' ? <QualityStrip d={d} /> : undefined} />}
        {tab === 'performance' && <Performance refData={refData} d={d} reload={reload} />}
        {tab === 'versions' && <Versions refData={refData} d={d} reload={reload} />}
        <Button variant='secondary' onClick={onClose}>Back to projects</Button>
    </div>;
}

const HseStrip = ({ d }: { d: Detail }) => <div className='grid shrink-0 grid-cols-4 gap-1 text-center text-[11px]'>
    {[['LTIFR', d.hse.ltifr ?? '—'], ['TRIR', d.hse.trir ?? '—'], ['Near misses', d.kpi.nearMiss.nearMisses], ['Days since LTI', d.hse.daysSinceLti ?? '—']].map(([l, v]) => <div key={String(l)} className='rounded-lg border border-line p-1'><p className='text-muted'>{l}</p><p className='font-semibold text-ink'>{String(v)}</p></div>)}
</div>;
const QualityStrip = ({ d }: { d: Detail }) => <div className='grid shrink-0 grid-cols-4 gap-1 text-center text-[11px]'>
    {[['Open NCR', d.quality.ncrOpen], ['Major open', d.quality.ncrMajorOpen], ['First-pass ITP', d.quality.itpFirstPassPct === null ? '—' : `${d.quality.itpFirstPassPct}%`], ['Punch A open', d.quality.punchAOpen]].map(([l, v]) => <div key={String(l)} className='rounded-lg border border-line p-1'><p className='text-muted'>{l}</p><p className='font-semibold text-ink'>{String(v)}</p></div>)}
</div>;

function Overview({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const p = d.project, c = d.can, b = d.budget, cur = p.currency, [pick, setPick] = useState('');
    const act = (key: string, body: Record<string, unknown>) => prjCall('action', { id: p.id, action: key, ...(key === 'request_gate' && pick ? { control: pick } : {}), ...body }).then(reload);
    const actions: DecisionAction[] = [];
    const step = d.steps.find((x) => x.control === pick) ?? d.steps.find((x) => x.phase === p.planPhase) ?? d.steps[0], checks = step?.checks ?? d.checks;
    if (c.requestGate.ok && (step || (!p.plan && !p.planNeeded))) actions.push({ key: 'request_gate', label: step ? `Ask to close: ${step.name.replace(/ complete$/, '')}` : p.phase === 'closeout' ? 'Ask to close the project' : 'Ask to close this step', reason: 'optional', confirm: 'The work is complete and the evidence is in MEMS.', override: c.requestGate.override });
    if (c.withdrawGate.ok) actions.push({ key: 'withdraw_gate', label: 'Take the request back', variant: 'secondary' });
    if (c.decide.ok) actions.push({ key: 'approve_gate', label: p.status === 'charter_approval' ? 'Approve budget at my level' : 'Approve this step', reason: 'optional', confirm: 'I reviewed the evidence.', override: c.decide.override },
        { key: 'return_gate', label: 'Return', variant: 'secondary', reason: 'required', override: c.decide.override }, ...(p.status === 'charter_approval' ? [{ key: 'reject', label: 'Reject', variant: 'danger' as const, reason: 'required' as const, override: c.decide.override }] : []));
    if (c.hold.ok) actions.push({ key: 'hold', label: 'Put on hold', variant: 'secondary', reason: 'required' });
    if (c.resume.ok) actions.push({ key: 'resume', label: 'Resume', reason: 'required' });
    if (c.cancel.ok) actions.push({ key: 'cancel', label: 'Cancel project', variant: 'danger', reason: 'required' });
    const pending = d.entries.filter((e) => e.status === 'pending_approval' || (e.actions.some((a) => a.key && a.key !== 'approve_step')));
    const mine = d.entries.filter((e) => e.actions.some((a) => a.key === 'approve_step'));
    return <div className='space-y-3'>
        {p.returnReason && ['active', 'draft'].includes(p.status) && <Alert tone='warn'>Returned: {p.returnReason}</Alert>}
        {p.status === 'active' && p.planNeeded && !p.plan && <Alert tone='info'>Complete the phase plan first. The steps open when the sponsor has approved it.</Alert>}
        {p.status === 'active' && d.steps.length > 1 && <SelectField label='Phase' value={step?.control ?? ''} onChange={(e) => setPick(e.target.value)}>{d.steps.map((x) => <option key={x.control} value={x.control}>{x.phaseName}: {x.name}</option>)}</SelectField>}
        {p.status === 'active' && checks.length > 0 && <Panel title={step ? `${step.name}, ${step.phaseName}` : 'What this step needs'}><ul className='space-y-1'>{checks.map((k) => <li key={k.code} className='flex items-start gap-2 text-sm'>{k.ok ? <CheckCircle2 aria-hidden className='mt-0.5 h-4 w-4 shrink-0 text-brand' /> : <Circle aria-hidden className={`mt-0.5 h-4 w-4 shrink-0 ${k.required ? 'text-danger' : 'text-muted'}`} />}<span className='text-ink'>{k.label}{!k.required && <span className='text-xs text-muted'> (helpful)</span>}</span></li>)}</ul></Panel>}
        <KpiDashboard d={d} />
        {p.gate && <Panel title={p.gate.stepName ? `With the sponsor: ${p.gate.stepName}, ${p.gate.phaseName}` : `With the sponsor: ${phaseName(refData, p.gate.from)}`} note={`Requested by ${p.gate.requestedByName} on ${fmtDate(p.gate.requestedAt)}`}>{p.gate.note && <p className='text-sm text-ink'>{p.gate.note}</p>}</Panel>}
        {p.charterApproval?.steps?.length ? <Panel title='Charter budget approval' note={p.charterApproval.finance ? `Finance: ${p.charterApproval.finance.byName} · ${p.charterApproval.finance.line}` : undefined}>
            <ol className='space-y-1'>{p.charterApproval.steps.map((s) => <li key={s.level} className={`flex items-center gap-2 text-xs ${s.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>{s.status === 'approved' ? <CheckCircle2 aria-hidden className='h-4 w-4 text-brand' /> : <Circle aria-hidden className='h-4 w-4 text-muted' />}<span className='text-ink'>{s.level} · {s.positionTitle}</span>{s.byName && <span className='text-muted'>{s.byName}</span>}</li>)}</ol>
        </Panel> : null}
        {c.decide.why && <p className='text-xs text-muted'>{c.decide.why}</p>}
        <Decision actions={actions} run={act} />
        {p.status === 'active' && <PhaseChecklist refData={refData} d={d} reload={reload} />}
        {mine.length > 0 && <Panel title={`Waiting for your approval (${mine.length})`}><ul className='space-y-1 text-sm'>{mine.map((e) => <li key={e.code} className='text-ink'>{e.code} · {e.type} · {money(e.approval?.amount ?? 0, cur)}</li>)}</ul><p className='text-xs text-muted'>Open them in their register tab.</p></Panel>}
        {pending.length > 0 && <p className='text-xs text-soft'>{pending.length} entries have actions open across the registers.</p>}
        {p.gates.length > 0 && <Panel title='Steps closed'><ul className='space-y-1'>{p.gates.map((g, i) => <li key={i} className={`text-xs text-soft ${g.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>{phaseName(refData, g.from)} → {g.to === 'closed' ? 'closed' : phaseName(refData, g.to)} · {g.decidedByName} · {fmtDate(g.decidedAt)}</li>)}</ul></Panel>}
        {d.testMode && <p className='text-xs text-muted'>Blue-outlined actions are available only through the test-mode override and are logged.</p>}
    </div>;
}

function Performance({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const cards = d.entries.filter((e) => e.type === 'scorecard').sort((a, b) => b.code.localeCompare(a.code));
    const [kind, setKind] = useState('monthly');
    const [adj, setAdj] = useState<Record<string, { score: string; reason: string }>>({});
    const [openCode, setOpenCode] = useState('');
    const p = d.project;
    return <div className='space-y-3'>
        {d.can.proposeScore.ok && <Panel title='Propose a scorecard' note='MEMS computes each dimension from the project data; a Performance Reviewer who is not on the team confirms it.'>
            <SelectField id='sc-k' label='Review' value={kind} onChange={(e) => setKind(e.target.value)}>{SCORE_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
            <Decision actions={[{ key: 'propose', label: 'Compute and propose', reason: 'required', override: d.can.proposeScore.override }]} run={async (_k, body) => { await prjCall('scorecard', { id: p.id, action: 'propose', kind, ...body }); reload(); }} />
        </Panel>}
        {d.benefits && <Panel title='Benefits'><ul className='space-y-1 text-xs'>{d.benefits.map((b) => <li key={b.code} className='text-ink'>{b.code} · {b.description} · {b.status === 'PBS-002' ? 'verified' : b.status === 'PBS-003' ? 'not achieved' : 'claimed'}</li>)}</ul></Panel>}
        {cards.map((e: Entry) => { const st = SCORECARD_STATUSES[e.status] ?? [e.status, 'muted']; const dims = (e.data.dims ?? []) as Array<{ code: string; label: string; weight: number; score: number | null; basis: string; adjustReason?: string }>; const fl = d.scoreFlags[e.code];
            return <Panel key={e.code} title={`${e.code} · ${SCORE_KINDS.find(([k]) => k === e.data.kind)?.[1]} · ${String(e.data.total)}% (${String(e.data.rating)})`} note={`${phaseName(refData, String(e.data.phase))} · proposed by ${e.createdByName} · ${fmtDate(e.createdAt)}`} action={<Badge tone={TONE[st[1]]}>{st[0]}</Badge>}>
                <ul className='space-y-1'>{dims.map((dm) => <li key={dm.code} className='text-xs'>
                    <div className='flex justify-between gap-2'><span className='text-ink'>{dm.label} <span className='text-muted'>(weight {dm.weight})</span></span><b className='text-ink'>{dm.score === null ? 'not scored' : `${dm.score}`}</b></div>
                    <div className='h-1.5 overflow-hidden rounded-full bg-page' aria-hidden><div className='h-full rounded-full bg-brand' style={{ width: `${dm.score ?? 0}%` }} /></div>
                    <p className='text-[11px] text-muted'>{dm.basis}{dm.adjustReason ? ` · adjusted: ${dm.adjustReason}` : ''}</p>
                    {fl?.ok && openCode === e.code && <div className='grid grid-cols-[5rem_1fr] gap-2'><Field id={`adj-${dm.code}`} label='Adjust' type='number' inputMode='decimal' value={adj[dm.code]?.score ?? ''} onChange={(x) => setAdj({ ...adj, [dm.code]: { score: x.target.value, reason: adj[dm.code]?.reason ?? '' } })} />
                        <Field id={`adjr-${dm.code}`} label='Reason' maxLength={200} value={adj[dm.code]?.reason ?? ''} onChange={(x) => setAdj({ ...adj, [dm.code]: { score: adj[dm.code]?.score ?? '', reason: x.target.value } })} /></div>}
                </li>)}</ul>
                <p className='whitespace-pre-line text-xs text-soft'>{String(e.data.commentary ?? '')}</p>
                {fl?.ok && (openCode !== e.code ? <Button variant='secondary' testOverride={fl.override} onClick={() => setOpenCode(e.code)}>Review</Button>
                    : <Decision actions={[{ key: 'confirm', label: 'Confirm scorecard', reason: 'optional', override: fl.override }, { key: 'return', label: 'Return', variant: 'secondary', reason: 'required', override: fl.override }]}
                        run={async (k, body) => { await prjCall('scorecard', { id: p.id, code: e.code, action: k, adjustments: Object.fromEntries(Object.entries(adj).filter(([, v]) => v.score !== '')), ...body }); setAdj({}); setOpenCode(''); reload(); }} />)}
            </Panel>; })}
        <RegisterGroup types={['contractorScore']} refData={refData} d={d} reload={reload} />
    </div>;
}

function Versions({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const p = d.project;
    const list = useLoad(() => prjCall<{ current: number; versions: Array<{ version: number; at: string; byName: string; action: string; phase: string; override: boolean }> }>('versions', { id: p.id }), [p.id, p.version]);
    const [v, setV] = useState('');
    const [phase, setPhase] = useState('');
    const act = (key: string, body: Record<string, unknown>) => prjCall('action', { id: p.id, action: key, ...body }).then(reload);
    return <div className='space-y-3'>
        {p.status === 'restore_pending' && p.restore && <Panel title={`Restore of v${p.restore.version} pending`} note={`Restart at ${phaseName(refData, p.restore.phase)} · asked by ${p.restore.requestedByName}`}>
            <p className='text-sm text-ink'>{p.restore.reason}</p>
            <Decision actions={[...(d.can.decideRestore.ok ? [{ key: 'approve_restore', label: 'Approve restore', reason: 'optional' as const, confirm: 'The project goes back to this version.', override: d.can.decideRestore.override }, { key: 'decline_restore', label: 'Decline', variant: 'danger' as const, reason: 'required' as const, override: d.can.decideRestore.override }] : []),
                ...(d.can.withdrawRestore.ok ? [{ key: 'withdraw_restore', label: 'Withdraw', variant: 'secondary' as const }] : [])]} run={act} />
        </Panel>}
        {d.can.requestRestore.ok && <Panel title='Go back to an older version' note='Charter, WBS and schedule return to the older version; register entries (contracts, payments, HSE, quality) are records and stay. A sponsor approves.'>
            <SelectField id='rv-v' label='Version' value={v} onChange={(e) => setV(e.target.value)}><option value=''>Choose…</option>{(list.data?.versions ?? []).filter((x) => x.version < p.version).map((x) => <option key={x.version} value={x.version}>v{x.version} · {fmtDate(x.at)} · {x.action.slice(0, 50)}</option>)}</SelectField>
            <SelectField id='rv-p' label='Restart at phase' value={phase} onChange={(e) => setPhase(e.target.value)}><option value=''>Choose…</option>{refData.phases.filter((_, i) => i <= refData.phases.indexOf(p.phase)).map((k) => <option key={k} value={k}>{phaseName(refData, k)}</option>)}</SelectField>
            <Decision actions={[{ key: 'request_restore', label: 'Request restore', reason: 'required', confirm: 'Later charter, WBS and schedule changes will be replaced once approved.', override: d.can.requestRestore.override, valid: () => (!v || !phase ? 'Choose the version and the phase.' : ''), extraValue: () => ({ version: Number(v), phase }) }]} run={act} />
        </Panel>}
        {list.loading && !list.data ? <Spinner /> : <Panel title={`Versions (${list.data?.versions.length ?? 0})`}><ul className='space-y-1'>{(list.data?.versions ?? []).map((x) => <li key={x.version} className={`text-xs text-soft ${x.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>v{x.version} · {fmtDate(x.at)} · {x.byName} · {x.action}</li>)}</ul></Panel>}
    </div>;
}
