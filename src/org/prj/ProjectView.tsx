import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Badge, Button, Spinner, SubTabs, useLoad } from '../../admin/kit';
import { Decision, History, Panel, fmtDate, money, type DecisionAction } from '../astPlanning/common';
import { GROUPS, PROJECT_STATUSES, SCORECARD_STATUSES, SCORE_KINDS } from '../../../backend/prjSpec';
import { GROUP_TYPES, RegisterGroup } from './Registers';
import Tenders from './Tender';
import { Charter, PhaseChecklist, SchedulePanel, WbsEditor } from './Plan';
import { loadProject, phaseName, prjCall, type Detail, type Entry, type Reference } from './types';

// One project: overview and gates, charter and team, WBS, schedule, cost control, tenders, then the registers for
// contracts, HSE, quality, legal, control and close-out, performance scorecards, versions and history.

type Tab = 'overview' | 'charter' | 'wbs' | 'schedule' | 'cost' | 'tenders' | 'commercial' | 'hse' | 'quality' | 'legal' | 'control' | 'closeout' | 'performance' | 'versions' | 'history';
const TONE = { brand: 'brand', warn: 'warn', danger: 'danger', muted: 'muted' } as const;
export const ProjectStatus = ({ status }: { status: string }) => { const s = PROJECT_STATUSES[status] ?? [status, 'muted']; return <Badge tone={TONE[s[1]]}>{s[0]}</Badge>; };

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'danger' | 'warn' }) {
    return <div className='min-w-0 rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>{label}</p><p className={`mt-1 text-lg font-bold tabular-nums ${tone === 'danger' ? 'text-danger' : tone === 'warn' ? 'text-warn' : 'text-ink'}`}>{value}</p>{sub && <p className='text-[11px] text-soft'>{sub}</p>}</div>;
}

export default function ProjectView({ id, refData, onClose }: { id: string; refData: Reference; onClose: () => void }) {
    const [baseline, setBaseline] = useState('');
    const { data, error, loading, reload } = useLoad(() => loadProject(id, baseline), [id, baseline]);
    const [tab, setTab] = useState<Tab>('overview');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the project.'}</Alert>;
    const d = data, p = d.project;
    const count = (types: string[]) => d.entries.filter((e) => types.includes(e.type)).length;
    const tabs: Array<{ key: Tab; label: string }> = [
        { key: 'overview', label: 'Overview & gates' }, { key: 'charter', label: 'Charter & team' }, { key: 'wbs', label: `WBS & sub-projects (${p.wbs.length})` }, { key: 'schedule', label: 'Schedule & Gantt' },
        { key: 'cost', label: 'Cost control' }, { key: 'tenders', label: `Tenders (${count(['tender'])})` },
        ...(['commercial', 'hse', 'quality', 'legal', 'control', 'closeout'] as const).map((g) => ({ key: g as Tab, label: `${GROUPS[g]} (${count(GROUP_TYPES(g))})` })),
        { key: 'performance', label: 'Performance & scorecards' }, { key: 'versions', label: `Versions (v${p.version})` }, { key: 'history', label: 'History' },
    ];
    return <div className='space-y-3'>
        <div className='rounded-xl border border-line bg-panel p-3'>
            <p className='font-mono text-xs text-brandsoft'>{p.id} · v{p.version}{p.source.kind === 'ast' ? ` · acquisition ${p.source.id}` : ''}</p>
            <p className='text-base font-semibold text-ink'>{p.name}</p>
            <div className='mt-1 flex flex-wrap items-center gap-2 text-xs text-soft'><ProjectStatus status={p.status} /><span>{phaseName(refData, p.phase)}</span><span>{p.nodePath || `${p.nodeCode} ${p.nodeName}`}</span>{p.lastScore && <span>Score {p.lastScore.total}% ({p.lastScore.rating})</span>}</div>
        </div>
        <Phases refData={refData} phase={p.phase} status={p.status} />
        <SubTabs value={tab} tabs={tabs} onChange={setTab} />
        {tab === 'overview' && <Overview refData={refData} d={d} reload={reload} />}
        {tab === 'charter' && <Charter refData={refData} d={d} reload={reload} />}
        {tab === 'wbs' && <WbsEditor refData={refData} d={d} reload={reload} />}
        {tab === 'schedule' && <SchedulePanel refData={refData} d={d} reload={reload} baseline={baseline} setBaseline={setBaseline} />}
        {tab === 'cost' && <CostControl d={d} />}
        {tab === 'tenders' && <Tenders refData={refData} d={d} reload={reload} />}
        {(['commercial', 'hse', 'quality', 'legal', 'control', 'closeout'] as const).includes(tab as 'hse') && <RegisterGroup key={tab} types={GROUP_TYPES(tab)} refData={refData} d={d} reload={reload} intro={tab === 'hse' ? <HseStrip d={d} /> : tab === 'quality' ? <QualityStrip d={d} /> : undefined} />}
        {tab === 'performance' && <Performance refData={refData} d={d} reload={reload} />}
        {tab === 'versions' && <Versions refData={refData} d={d} reload={reload} />}
        {tab === 'history' && <Panel title='History'><History rows={[...p.history].reverse().map((h) => ({ ...h, action: `${h.version ? `v${h.version} · ` : ''}${h.override ? '[override] ' : ''}${h.action}` }))} /></Panel>}
        <Button variant='secondary' onClick={onClose}>Back to projects</Button>
    </div>;
}

function Phases({ refData, phase, status }: { refData: Reference; phase: string; status: string }) {
    const cur = refData.phases.indexOf(phase), done = status === 'closed';
    const list = useRef<HTMLOListElement>(null);
    useEffect(() => { const el = list.current?.querySelector<HTMLElement>('[aria-current="step"]'); if (el && list.current) list.current.scrollLeft = el.offsetLeft - 8; }, [phase]);
    return <ol ref={list} className='relative flex gap-1 overflow-x-auto overscroll-x-contain pb-1' aria-label='Project phases'>
        {refData.phases.map((k, i) => { const past = i < cur || done, now = i === cur && !done; return <li key={k} aria-current={now ? 'step' : undefined}
            className={`min-w-[8rem] shrink-0 rounded-lg border px-2 py-1 text-[11px] ${now ? 'border-brand bg-brand/10 font-semibold text-ink' : past ? 'border-line bg-page text-soft' : 'border-dashed border-line text-muted'}`}>{past ? '✓ ' : ''}{i + 1}. {phaseName(refData, k)}</li>; })}
    </ol>;
}

const HseStrip = ({ d }: { d: Detail }) => <div className='grid shrink-0 grid-cols-4 gap-1 text-center text-[11px]'>
    {[['LTIFR', d.hse.ltifr ?? '—'], ['TRIR', d.hse.trir ?? '—'], ['Days since LTI', d.hse.daysSinceLti ?? '—'], ['Hours', d.hse.hours.toLocaleString()]].map(([l, v]) => <div key={String(l)} className='rounded-lg border border-line p-1'><p className='text-muted'>{l}</p><p className='font-semibold text-ink'>{String(v)}</p></div>)}
</div>;
const QualityStrip = ({ d }: { d: Detail }) => <div className='grid shrink-0 grid-cols-4 gap-1 text-center text-[11px]'>
    {[['Open NCR', d.quality.ncrOpen], ['Major open', d.quality.ncrMajorOpen], ['First-pass ITP', d.quality.itpFirstPassPct === null ? '—' : `${d.quality.itpFirstPassPct}%`], ['Punch A open', d.quality.punchAOpen]].map(([l, v]) => <div key={String(l)} className='rounded-lg border border-line p-1'><p className='text-muted'>{l}</p><p className='font-semibold text-ink'>{String(v)}</p></div>)}
</div>;

function Overview({ refData, d, reload }: { refData: Reference; d: Detail; reload: () => void }) {
    const p = d.project, c = d.can, b = d.budget, cur = p.currency;
    const [line, setLine] = useState('');
    const act = (key: string, body: Record<string, unknown>) => prjCall('action', { id: p.id, action: key, ...body }).then(reload);
    const actions: DecisionAction[] = [];
    if (c.submitCharter.ok) actions.push({ key: 'submit_charter', label: 'Submit charter and budget', confirm: 'The charter and budget are complete.', override: c.submitCharter.override });
    if (c.finance.ok) actions.push({ key: 'finance_confirm', label: 'Confirm finance review', reason: 'required', confirm: 'Budget, contingency, funding and accounting treatment checked.', override: c.finance.override,
        extra: <Field id='pj-line' label='Budget line' maxLength={80} value={line} onChange={(e) => setLine(e.target.value)} />, extraValue: () => ({ budgetLine: line }), valid: () => (line.trim().length < 3 ? 'Allocate the budget line.' : '') },
        { key: 'finance_return', label: 'Return', variant: 'secondary', reason: 'required', override: c.finance.override });
    if (c.requestGate.ok) actions.push({ key: 'request_gate', label: p.phase === 'closeout' ? 'Request project close' : 'Request next phase', reason: 'optional', confirm: 'The phase is complete and the evidence is in MEMS.', override: c.requestGate.override });
    if (c.withdrawGate.ok) actions.push({ key: 'withdraw_gate', label: 'Withdraw gate request', variant: 'secondary' });
    if (c.decide.ok) actions.push({ key: 'approve_gate', label: p.status === 'charter_approval' ? 'Approve budget at my level' : 'Approve gate', reason: 'optional', confirm: 'I reviewed the evidence.', override: c.decide.override },
        { key: 'return_gate', label: 'Return', variant: 'secondary', reason: 'required', override: c.decide.override }, ...(p.status === 'charter_approval' ? [{ key: 'reject', label: 'Reject', variant: 'danger' as const, reason: 'required' as const, override: c.decide.override }] : []));
    if (c.hold.ok) actions.push({ key: 'hold', label: 'Put on hold', variant: 'secondary', reason: 'required' });
    if (c.resume.ok) actions.push({ key: 'resume', label: 'Resume', reason: 'required' });
    if (c.cancel.ok) actions.push({ key: 'cancel', label: 'Cancel project', variant: 'danger', reason: 'required' });
    const pending = d.entries.filter((e) => e.status === 'pending_approval' || (e.actions.some((a) => a.key && a.key !== 'approve_step')));
    const mine = d.entries.filter((e) => e.actions.some((a) => a.key === 'approve_step'));
    return <div className='space-y-3'>
        {p.returnReason && ['active', 'draft'].includes(p.status) && <Alert tone='warn'>Returned: {p.returnReason}</Alert>}
        <div className='grid grid-cols-2 gap-2'>
            <Tile label='Working budget' value={money(b.working, cur, true)} sub={`base ${money(b.base, cur, true)}; contingency left ${money(b.contingencyLeft, cur, true)}`} />
            <Tile label='Committed' value={money(b.committed, cur, true)} sub={`headroom ${money(b.headroom, cur, true)}`} tone={b.headroom < 0 ? 'danger' : undefined} />
            <Tile label='Forecast final cost' value={money(b.forecast, cur, true)} sub={b.overrun ? 'over the working budget' : 'within budget'} tone={b.overrun ? 'danger' : undefined} />
            <Tile label='Progress' value={`${d.evm?.percentComplete ?? 0}%`} sub={`SPI ${d.evm?.spi ?? '—'} · CPI ${d.evm?.cpi ?? '—'}`} tone={(d.evm?.spi ?? 1) < 0.9 || (d.evm?.cpi ?? 1) < 0.9 ? 'warn' : undefined} />
            <Tile label='Safety' value={`LTIFR ${d.hse.ltifr ?? '—'}`} sub={`${d.hse.lti} LTI · ${d.hse.openIncidents} open incidents`} tone={d.hse.fatalities || d.hse.lti ? 'danger' : undefined} />
            <Tile label='Quality' value={`${d.quality.ncrOpen} open NCR`} sub={`${d.quality.ncrMajorOpen} major · first-pass ${d.quality.itpFirstPassPct ?? '—'}%`} tone={d.quality.ncrMajorOpen ? 'warn' : undefined} />
            <Tile label='Compliance' value={`${d.compliance.expired.length} expired`} sub={`${d.compliance.expiring.length} expiring in 30 days · ${d.compliance.disputesOpen} disputes`} tone={d.compliance.expired.length ? 'danger' : d.compliance.expiring.length ? 'warn' : undefined} />
            <Tile label='Last score' value={p.lastScore ? `${p.lastScore.total}%` : '—'} sub={p.lastScore ? `${p.lastScore.rating} · ${p.lastScore.kind} · ${fmtDate(p.lastScore.at)}` : 'No confirmed scorecard'} />
        </div>
        {p.gate && <Panel title={`Gate: ${phaseName(refData, p.gate.from)} → ${p.gate.to === 'closed' ? 'project close' : phaseName(refData, p.gate.to)}`} note={`Requested by ${p.gate.requestedByName} on ${fmtDate(p.gate.requestedAt)}`}>{p.gate.note && <p className='text-sm text-ink'>{p.gate.note}</p>}</Panel>}
        {p.charterApproval?.steps?.length ? <Panel title='Charter budget approval' note={p.charterApproval.finance ? `Finance: ${p.charterApproval.finance.byName} · ${p.charterApproval.finance.line}` : undefined}>
            <ol className='space-y-1'>{p.charterApproval.steps.map((s) => <li key={s.level} className={`flex items-center gap-2 text-xs ${s.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>{s.status === 'approved' ? <CheckCircle2 aria-hidden className='h-4 w-4 text-brand' /> : <Circle aria-hidden className='h-4 w-4 text-muted' />}<span className='text-ink'>{s.level} · {s.positionTitle}</span>{s.byName && <span className='text-muted'>{s.byName}</span>}</li>)}</ol>
        </Panel> : null}
        {c.decide.why && <p className='text-xs text-muted'>{c.decide.why}</p>}
        <Decision actions={actions} run={act} />
        {p.status === 'active' && <PhaseChecklist refData={refData} d={d} reload={reload} />}
        {mine.length > 0 && <Panel title={`Waiting for your approval (${mine.length})`}><ul className='space-y-1 text-sm'>{mine.map((e) => <li key={e.code} className='text-ink'>{e.code} · {e.type} · {money(e.approval?.amount ?? 0, cur)}</li>)}</ul><p className='text-xs text-muted'>Open them in their register tab.</p></Panel>}
        {pending.length > 0 && <p className='text-xs text-soft'>{pending.length} entries have actions open across the registers.</p>}
        {p.gates.length > 0 && <Panel title='Gates passed'><ul className='space-y-1'>{p.gates.map((g, i) => <li key={i} className={`text-xs text-soft ${g.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>{phaseName(refData, g.from)} → {g.to === 'closed' ? 'closed' : phaseName(refData, g.to)} · {g.decidedByName} · {fmtDate(g.decidedAt)}</li>)}</ul></Panel>}
        {d.testMode && <p className='text-xs text-muted'>Blue-outlined actions are available only through the test-mode override and are logged.</p>}
    </div>;
}

function CostControl({ d }: { d: Detail }) {
    const b = d.budget, cur = d.project.currency, e = d.evm;
    const rows: Array<[string, number, string?]> = [['Base budget (approved)', b.base], ['Contingency held', b.contingency], ['Contingency drawn', b.drawn], ['Budget changes approved', b.added], ['Working budget', b.working, 'b'], ['WBS budgets', b.wbsBudget],
        ['Committed (contracts incl. variations and agreed claims)', b.committed], ['Actual (certified work + other costs)', b.actual], ['Paid', b.paid], ['Retention held', b.retentionHeld], ['Pending contracts', b.pendingContracts], ['Pending variations', b.pendingVariations], ['Claims exposure', b.claimsExposure], ['Forecast final cost', b.forecast, 'b'], ['Headroom', b.headroom, b.headroom < 0 ? 'r' : 'b']];
    return <div className='space-y-3'>
        <Panel title='Budget and commitments' note='New commitments must fit the working budget; more money needs an approved change request.'>
            <dl className='space-y-1 text-sm'>{rows.map(([l, v, s]) => <div key={l} className='flex justify-between gap-2'><dt className='text-soft'>{l}</dt><dd className={`tabular-nums ${s === 'b' ? 'font-semibold text-ink' : s === 'r' ? 'font-semibold text-danger' : 'text-ink'}`}>{money(v, cur)}</dd></div>)}</dl>
        </Panel>
        {e && <Panel title='Earned value (ISO 21508)' note={e.baselined ? 'Against the active baseline.' : 'No baseline yet: measured against the current plan.'}>
            <dl className='grid grid-cols-3 gap-2 text-sm'>{([['% complete', `${e.percentComplete}%`], ['SPI', e.spi ?? '—'], ['CPI', e.cpi ?? '—'], ['PV', money(e.pv, cur, true)], ['EV', money(e.ev, cur, true)], ['AC', money(e.ac, cur, true)], ['BAC', money(e.bac, cur, true)], ['EAC', money(e.eac, cur, true)], ['VAC', money(e.vac, cur, true)]] as const).map(([l, v]) => <div key={l}><dt className='text-xs text-muted'>{l}</dt><dd className='font-semibold text-ink'>{String(v)}</dd></div>)}</dl>
        </Panel>}
        <Panel title={`Contracts (${d.contracts.length})`}>
            <ul className='space-y-2'>{d.contracts.map((c) => <li key={c.code} className='rounded-lg border border-line p-2 text-xs'>
                <p className='font-semibold text-ink'>{c.code} · {c.title}{c.parent ? ` (sub of ${c.parent})` : ''} · {c.status.replace(/_/g, ' ')}</p>
                <p className='text-soft'>Amount {money(c.sum, cur)} → revised {money(c.revisedSum, cur)} · variations {money(c.variations, cur)} · EOT {c.eotDays} days → {c.revisedCompletion}</p>
                <p className='text-soft'>Certified {money(c.grossCertified, cur)} · paid {money(c.paid, cur)} · retention held {money(c.retentionHeld, cur)} · open claims {c.claimsOpen}</p>
            </li>)}</ul>
            {!d.contracts.length && <p className='text-sm text-muted'>No contracts yet.</p>}
        </Panel>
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
        {d.benefits && <Panel title='Benefits (from the acquisition)'><ul className='space-y-1 text-xs'>{d.benefits.map((b) => <li key={b.code} className='text-ink'>{b.code} · {b.description} · {b.status === 'PBS-002' ? 'verified' : b.status === 'PBS-003' ? 'not achieved' : 'claimed'}</li>)}</ul></Panel>}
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
