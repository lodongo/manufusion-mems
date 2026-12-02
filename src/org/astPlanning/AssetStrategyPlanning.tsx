import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Screen, Segmented } from '../../components/screen';
import { Alert, Field } from '../../components/ui';
import { Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { CLASS_TEXT, Panel, loadOverview, money, type Overview, type Settings } from './common';
import { CriticalityAssessment, CriticalityList } from './Criticality';
import { NeedDetail, NeedForm, NeedsList, type Need } from './Needs';
import { PlanEditor, PlansList } from './Plans';
import Forecast from './Forecast';
import { CaseDetail, CaseForm, CasesList } from './Cases';
import Strategy from './Strategy';

// Asset Strategy & Planning (AST): strategy and objectives, needs register, criticality analysis, lifecycle plans,
// renewal forecast, business cases with chart-of-authority approval and the resulting capital plan.

type Tab = 'overview' | 'strategy' | 'needs' | 'criticality' | 'plans' | 'forecast' | 'cases' | 'capital' | 'setup';
type Detail =
    | { kind: 'crit'; id: string } | { kind: 'need'; id: string } | { kind: 'needForm'; need?: Need } | { kind: 'plan'; id: string }
    | { kind: 'case'; id: string } | { kind: 'caseForm'; need?: Need; existing?: Parameters<typeof CaseForm>[0]['existing'] } | null;

const TABLE_TABS: Tab[] = ['needs', 'criticality', 'plans', 'forecast', 'cases', 'capital'];

export default function AssetStrategyPlanning({ base = 'organization_home' }: { base?: 'organization_home' | 'organization_admin' }) {
    const { data, error, loading, reload } = useLoad(loadOverview, []);
    const [tab, setTab] = useState<Tab>('overview');
    const [detail, setDetail] = useState<Detail>(null);
    const [listKey, setListKey] = useState(0);
    const close = () => { setDetail(null); setListKey((k) => k + 1); reload(); };
    const c = data?.counts;
    const tabs = <Segmented<Tab> label='Asset Strategy & Planning' value={tab} onChange={(t) => { setTab(t); setDetail(null); }} options={[
        { value: 'overview', label: 'Overview' },
        { value: 'strategy', label: 'Strategy' },
        { value: 'needs', label: 'Needs', count: c?.needsOpen },
        { value: 'criticality', label: 'Criticality', count: c?.critPending || undefined },
        { value: 'plans', label: 'Lifecycle plans', count: c?.plansPending || undefined },
        { value: 'forecast', label: 'Renewal forecast' },
        { value: 'cases', label: 'Business cases', count: c?.casesPending || undefined },
        { value: 'capital', label: 'Capital plan' },
        { value: 'setup', label: 'Setup' },
    ]} />;
    const flush = !detail && TABLE_TABS.includes(tab) && !!data;
    const actions = <button type='button' aria-label='Refresh' onClick={() => { reload(); setListKey((k) => k + 1); }} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft active:bg-panel'><RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} /></button>;

    let body = null;
    if (data) {
        const o = data;
        if (detail?.kind === 'crit') body = <CriticalityAssessment tag={detail.id} overview={o} onClose={close} />;
        else if (detail?.kind === 'need') body = <NeedDetail id={detail.id} overview={o} onEdit={(n) => setDetail({ kind: 'needForm', need: n })} onCase={(n) => setDetail({ kind: 'caseForm', need: n })} onClose={close} />;
        else if (detail?.kind === 'needForm') body = <NeedForm overview={o} need={detail.need} onDone={(id) => setDetail({ kind: 'need', id })} onCancel={close} />;
        else if (detail?.kind === 'plan') body = <PlanEditor code={detail.id} overview={o} onClose={close} />;
        else if (detail?.kind === 'case') body = <CaseDetail id={detail.id} overview={o} onEdit={(x) => setDetail({ kind: 'caseForm', existing: x })} onClose={close} />;
        else if (detail?.kind === 'caseForm') body = <CaseForm overview={o} need={detail.need} existing={detail.existing} onDone={(id) => { setTab('cases'); setDetail({ kind: 'case', id }); }} onCancel={close} />;
        else if (tab === 'overview') body = <OverviewPanel o={o} go={setTab} />;
        else if (tab === 'strategy') body = <Strategy overview={o} />;
        else if (tab === 'needs') body = <NeedsList key={listKey} overview={o} onOpen={(id) => setDetail({ kind: 'need', id })} onNew={() => setDetail({ kind: 'needForm' })} />;
        else if (tab === 'criticality') body = <CriticalityList key={listKey} onOpen={(id) => setDetail({ kind: 'crit', id })} />;
        else if (tab === 'plans') body = <PlansList key={listKey} overview={o} onOpen={(id) => setDetail({ kind: 'plan', id })} />;
        else if (tab === 'forecast') body = <Forecast key={listKey} base={base} />;
        else if (tab === 'cases' || tab === 'capital') body = <CasesList key={listKey + tab} overview={o} capital={tab === 'capital'} onOpen={(id) => setDetail({ kind: 'case', id })} />;
        else if (tab === 'setup') body = <SetupPanel o={o} onSaved={reload} />;
    }
    return <Screen title='Asset Strategy & Planning' subtitle='Strategy, needs, criticality, lifecycle and capital planning' actions={actions} toolbar={tabs} bodyFlush={flush} onBack={detail ? close : undefined}>
        {loading && !data ? <Spinner /> : error || !data ? <Alert tone='error'>{error || 'Could not load Asset Strategy & Planning.'}</Alert> : body}
    </Screen>;
}

function Tile({ label, value, sub, onClick }: { label: string; value: string; sub?: string; onClick?: () => void }) {
    return <button type='button' onClick={onClick} className='min-w-0 rounded-xl border border-line bg-panel p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>
        <p className='text-xs text-muted'>{label}</p><p className='mt-1 text-xl font-bold tabular-nums text-ink'>{value}</p>{sub && <p className='text-xs text-soft'>{sub}</p>}
    </button>;
}

function OverviewPanel({ o, go }: { o: Overview; go: (t: Tab) => void }) {
    const c = o.counts;
    const pct = c.assets ? Math.round((c.assessed / c.assets) * 100) : 0;
    return <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
            <Tile label='Criticality coverage' value={`${pct}%`} sub={`${c.assessed} of ${c.assets} assets approved`} onClick={() => go('criticality')} />
            <Tile label='Class A (critical)' value={String(c.classA)} sub={c.reviewOverdue ? `${c.reviewOverdue} reviews overdue` : 'No reviews overdue'} onClick={() => go('criticality')} />
            <Tile label='Open needs' value={String(c.needsOpen)} sub={`${c.needsPending} awaiting screening`} onClick={() => go('needs')} />
            <Tile label='Approved capital' value={money(c.capitalApproved, o.currency, true)} sub={`${c.casesPending} cases in approval`} onClick={() => go('capital')} />
        </div>
        <Panel title='How planning works here' note='Each step is prepared by one person and approved by another; every decision is audited and reaches the next person as email, to-do and chat.'>
            <ol className='list-decimal space-y-1 pl-5 text-sm text-ink'>
                <li><b>Strategy:</b> policy and measurable objectives, approved by top management{o.strategy?.approvedVersion ? ` (version ${o.strategy.approvedVersion} approved)` : ' (not approved yet)'}.</li>
                <li><b>Criticality:</b> every asset rated on safety, environment, compliance, quality, production, downtime cost, restoration time, secondary damage, redundancy, condition, age, failure history, duty, supportability and detectability.</li>
                <li><b>Lifecycle plans:</b> useful life, renewal trigger and care strategy per criticality class for each asset class ({c.plans} approved).</li>
                <li><b>Renewal forecast:</b> when each asset is due for renewal and what it will cost then.</li>
                <li><b>Needs:</b> replacement, capacity, safety and compliance needs, prioritized and screened.</li>
                <li><b>Business cases:</b> options compared on whole-life cost and risk, finance review, then approval through the chart of authority. Approved cases form the capital plan.</li>
            </ol>
        </Panel>
        <Panel title='Criticality classes' note={`Risk = consequence × likelihood (1–25). ${o.settings.hseOverride ? 'Safety, environment or legal rated 5 forces class A.' : 'HSE override is off.'}`}>
            <ul className='space-y-1 text-sm text-ink'>
                <li>{CLASS_TEXT.A}: risk {o.settings.thresholds.A} or more · review every {o.settings.reviewMonths.A} months</li>
                <li>{CLASS_TEXT.B}: {o.settings.thresholds.B} to {o.settings.thresholds.A - 1} · every {o.settings.reviewMonths.B} months</li>
                <li>{CLASS_TEXT.C}: {o.settings.thresholds.C} to {o.settings.thresholds.B - 1} · every {o.settings.reviewMonths.C} months</li>
                <li>{CLASS_TEXT.D}: below {o.settings.thresholds.C} · every {o.settings.reviewMonths.D} months</li>
            </ul>
        </Panel>
        {!o.can.manage && !o.can.approve && <p className='text-xs text-muted'>You can view planning. Preparing needs Asset Planner; approving needs Asset Strategy Approver; finance review needs Capital Finance Reviewer.</p>}
    </div>;
}

function SetupPanel({ o, onSaved }: { o: Overview; onSaved: () => void }) {
    const [s, setS] = useState<Settings>(o.settings);
    const [reason, setReason] = useState('');
    const [ok, setOk] = useState(false);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
    const ro = !o.can.setup;
    const num = (v: string) => Number(v);
    const save = async () => {
        setMsg(null);
        if (!(s.thresholds.A > s.thresholds.B && s.thresholds.B > s.thresholds.C)) return setMsg({ tone: 'error', text: 'Thresholds must fall from A to C.' });
        if (reason.trim().length < 10) return setMsg({ tone: 'error', text: 'Give the reason (at least 10 characters).' });
        if (!ok) return setMsg({ tone: 'error', text: 'Tick the confirmation first.' });
        setBusy(true);
        try { await callBackend('/api/org/ast/planning/settings/save', { settings: s, reason: reason.trim(), confirmed: true, expectedVersion: o.settings.version }); setMsg({ tone: 'success', text: 'Settings saved.' }); setReason(''); setOk(false); onSaved(); }
        catch (err) { setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Could not save.' }); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title='Criticality matrix' note='Minimum risk score (consequence × likelihood, 1–25) for each class.'>
            <div className='grid grid-cols-3 gap-2'>
                {(['A', 'B', 'C'] as const).map((k) => <Field key={k} id={'set-th-' + k} label={`Class ${k} from`} type='number' inputMode='numeric' min={2} max={25} disabled={ro} value={String(s.thresholds[k])} onChange={(e) => setS({ ...s, thresholds: { ...s.thresholds, [k]: num(e.target.value) } })} />)}
            </div>
            <label className='flex items-start gap-2 text-sm text-ink'><input type='checkbox' className='mt-1' disabled={ro} checked={s.hseOverride} onChange={(e) => setS({ ...s, hseOverride: e.target.checked })} />HSE override: safety, environment or legal rated 5 makes an asset class A (4 makes it at least B).</label>
        </Panel>
        <Panel title='Review interval (months)' note='How often an approved assessment must be reviewed.'>
            <div className='grid grid-cols-4 gap-2'>
                {(['A', 'B', 'C', 'D'] as const).map((k) => <Field key={k} id={'set-rv-' + k} label={`Class ${k}`} type='number' inputMode='numeric' min={3} max={96} disabled={ro} value={String(s.reviewMonths[k])} onChange={(e) => setS({ ...s, reviewMonths: { ...s.reviewMonths, [k]: num(e.target.value) } })} />)}
            </div>
        </Panel>
        <Panel title='Appraisal and forecast'>
            <div className='grid grid-cols-3 gap-2'>
                <Field id='set-discount' label='Discount rate %' type='number' inputMode='decimal' min={0} max={40} disabled={ro} value={String(s.discountRatePct)} onChange={(e) => setS({ ...s, discountRatePct: num(e.target.value) })} />
                <Field id='set-esc' label='Cost escalation %/yr' type='number' inputMode='decimal' min={0} max={50} disabled={ro} value={String(s.escalationPct)} onChange={(e) => setS({ ...s, escalationPct: num(e.target.value) })} />
                <Field id='set-years' label='Forecast years' type='number' inputMode='numeric' min={3} max={30} disabled={ro} value={String(s.forecastYears)} onChange={(e) => setS({ ...s, forecastYears: num(e.target.value) })} />
            </div>
        </Panel>
        {!ro && <Panel title='Save'>
            <TextArea id='set-reason' label='Reason for the change (required)' rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            <label className='flex items-start gap-2 text-sm text-ink'><input type='checkbox' className='mt-1' checked={ok} onChange={(e) => setOk(e.target.checked)} />I understand this re-ranks criticality and forecasts from now on. Approved assessments keep their class until re-approved.</label>
            {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
            <Button className='w-full' busy={busy} onClick={save}>Save settings</Button>
        </Panel>}
        {ro && <p className='text-xs text-muted'>Only the Asset Planning Administrator changes these settings. Version {s.version || 'default'}.</p>}
    </div>;
}
