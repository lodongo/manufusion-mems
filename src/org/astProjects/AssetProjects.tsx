import { useMemo, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { Screen, Segmented } from '../../components/screen';
import { Alert } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Spinner, useLoad } from '../../admin/kit';
import { Panel, StatusBadge, money } from '../astPlanning/common';
import IdeaForm from './IdeaForm';
import ProjectDetail from './ProjectDetail';
import { loadProjects, loadReference, stageName, type Reference, type Row } from './types';

// Asset Acquisition & Projects: the project lifecycle from idea (IDEA_YYYY_NNNNNN) to handover, with benefits,
// schedule (CPM, baselines), cost and earned value, resources, RAID, status reports and full version control.

type Tab = 'pipeline' | 'bucket' | 'technical_review' | 'rfp' | 'delivery' | 'closed';
const DELIVERY = ['evaluation', 'execution_planning', 'execution', 'commissioning', 'handover'];
const ENDED = ['closed', 'rejected', 'cancelled'];

export default function AssetProjects() {
    const refQ = useLoad(loadReference, []);
    const [tab, setTab] = useState<Tab>('pipeline');
    const [open, setOpen] = useState<string | 'new' | null>(null);
    const [listKey, setListKey] = useState(0);
    const list = useLoad(loadProjects, [listKey]);
    const rows = list.data?.projects ?? [];
    const inTab = (t: Tab, r: Row) => t === 'closed' ? ENDED.includes(r.status) : !ENDED.includes(r.status) && (t === 'delivery' ? DELIVERY.includes(r.stage) : r.stage === t);
    const count = (t: Tab) => rows.filter((r) => inTab(t, r)).length;
    const close = () => { setOpen(null); setListKey((k) => k + 1); };
    const ref = refQ.data;
    const tabs = <Segmented<Tab> label='Projects' value={tab} onChange={(t) => { setTab(t); setOpen(null); }} options={[
        { value: 'pipeline', label: 'Pipeline' },
        { value: 'bucket', label: 'Bucket list', count: count('bucket') },
        { value: 'technical_review', label: 'Technical review', count: count('technical_review') },
        { value: 'rfp', label: 'Under RFP', count: count('rfp') },
        { value: 'delivery', label: 'In delivery', count: count('delivery') },
        { value: 'closed', label: 'Closed', count: count('closed') },
    ]} />;
    const actions = <button type='button' aria-label='Refresh' onClick={() => { refQ.reload(); setListKey((k) => k + 1); }} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft active:bg-panel'><RefreshCw className={`h-5 w-5 ${list.loading ? 'animate-spin' : ''}`} /></button>;
    const flush = !open && tab !== 'pipeline' && !!ref && !!list.data;
    let body = null;
    if (ref) {
        if (open === 'new') body = <IdeaForm refData={ref} onDone={(id) => setOpen(id)} onCancel={close} />;
        else if (open) body = <ProjectDetail id={open} refData={ref} onClose={close} />;
        else if (tab === 'pipeline') body = <Pipeline refData={ref} rows={rows} go={setTab} onNew={ref.can.propose ? () => setOpen('new') : undefined} />;
        else body = <ProjectTable refData={ref} rows={rows.filter((r) => inTab(tab, r))} tab={tab} onOpen={setOpen} onNew={ref.can.propose && tab === 'bucket' ? () => setOpen('new') : undefined} />;
    }
    return <Screen title='Asset Acquisition & Projects' subtitle='From idea to handover' actions={actions} toolbar={tabs} bodyFlush={flush} onBack={open ? close : undefined}>
        {(refQ.loading && !ref) || (list.loading && !list.data) ? <Spinner /> : refQ.error || !ref ? <Alert tone='error'>{refQ.error || 'Could not load projects.'}</Alert> : list.error ? <Alert tone='error'>{list.error}</Alert> : body}
    </Screen>;
}

function Pipeline({ refData, rows, go, onNew }: { refData: Reference; rows: Row[]; go: (t: Tab) => void; onNew?: () => void }) {
    const live = rows.filter((r) => !ENDED.includes(r.status));
    const cur = refData.currency;
    const keys = refData.stageKeys;
    const max = Math.max(1, ...keys.map((k) => live.filter((r) => r.stage === k).length));
    const tabFor = (code: string): Tab => (code === 'bucket' || code === 'technical_review' || code === 'rfp' ? code : 'delivery');
    const waiting = live.filter((r) => r.waitingFor).length;
    const delivery = live.filter((r) => r.spi !== null);
    const behind = delivery.filter((r) => (r.spi ?? 1) < 0.9 || (r.cpi ?? 1) < 0.9).length;
    const red = live.filter((r) => r.health === 'PRG-003').length;
    const ben = live.reduce((a, r) => a + r.benefits, 0), benV = live.reduce((a, r) => a + r.benefitsVerified, 0);
    return <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-2'>
            <div className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>Live projects</p><p className='text-xl font-bold text-ink'>{live.length}</p><p className='text-xs text-soft'>{waiting} waiting for a decision</p></div>
            <div className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>Approved budgets</p><p className='text-xl font-bold text-ink'>{money(live.reduce((a, r) => a + r.approved, 0), cur, true)}</p><p className='text-xs text-soft'>Spent {money(live.reduce((a, r) => a + r.actual, 0), cur, true)} · committed {money(live.reduce((a, r) => a + r.committed, 0), cur, true)}</p></div>
            <div className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>Off track</p><p className={`text-xl font-bold ${behind || red ? 'text-danger' : 'text-ink'}`}>{behind}</p><p className='text-xs text-soft'>SPI or CPI under 0.9 · {red} reported red</p></div>
            <div className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>Benefits verified</p><p className='text-xl font-bold text-ink'>{benV} / {ben}</p><p className='text-xs text-soft'>{live.reduce((a, r) => a + r.criticalRaid, 0)} critical RAID entries open</p></div>
        </div>
        {onNew && <button type='button' onClick={onNew} className='flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-onbrand'><Plus className='h-4 w-4' />Log a project idea</button>}
        <Panel title='Project lifecycle' note='Tap a stage to see its projects. Every move to the next stage is a gate decided by someone else.'>
            {keys.map((k, i) => { const items = live.filter((r) => r.stage === k); const n = items.length; const v = items.reduce((a, r) => a + (r.approved || r.rough), 0);
                return <button key={k} type='button' onClick={() => go(tabFor(k))} className='block w-full rounded-lg px-1 py-1.5 text-left hover:bg-page'>
                    <div className='flex items-baseline justify-between gap-2 text-sm'><span className='text-ink'>{i + 1}. {stageName(refData, k)}</span><span className='tabular-nums text-ink'>{n}</span></div>
                    <div className='mt-1 h-2 overflow-hidden rounded-full bg-page' aria-hidden><div className='h-full rounded-full bg-brand' style={{ width: `${n ? Math.max(3, (n / max) * 100) : 0}%` }} /></div>
                    <p className='mt-0.5 text-xs text-muted'>{n ? money(v, cur) : 'None'}</p>
                </button>; })}
        </Panel>
        {!refData.can.propose && !refData.can.manage && !refData.can.approve && <p className='text-xs text-muted'>You can view projects. Logging ideas needs Project Proposer; running projects needs Project Manager (Assets); gates need Project Gate Approver.</p>}
    </div>;
}

function ProjectTable({ refData, rows, tab, onOpen, onNew }: { refData: Reference; rows: Row[]; tab: Tab; onOpen: (id: string) => void; onNew?: () => void }) {
    const stageLabel = useMemo(() => new Map(refData.stageKeys.map((k, i) => [k, `${i + 1}. ${stageName(refData, k)}`])), [refData]);
    const cur = refData.currency;
    const columns = useMemo<Array<Column<Row>>>(() => [
        { key: 'id', label: 'Idea', value: (r) => r.id, className: 'font-mono whitespace-nowrap' },
        { key: 'number', label: 'Project no.', value: (r) => r.projectNumber, className: 'font-mono whitespace-nowrap', hidden: tab === 'bucket' },
        { key: 'name', label: 'Name', value: (r) => r.name },
        { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
        { key: 'stage', label: 'Stage', value: (r) => stageLabel.get(r.stage) ?? r.stage, hidden: tab !== 'delivery' && tab !== 'closed' },
        { key: 'waiting', label: 'Waiting for', value: (r) => r.waitingFor },
        { key: 'type', label: 'Project type', value: (r) => r.projectType },
        { key: 'impact', label: 'Impact', value: (r) => r.impact },
        { key: 'cc', label: 'Cost center', value: (r) => `${r.nodeCode} ${r.nodeName}` },
        { key: 'rough', label: `Rough estimate (${cur})`, type: 'number', value: (r) => r.rough, render: (r) => money(r.rough, r.currency || cur) },
        { key: 'approved', label: `Approved budget (${cur})`, type: 'number', value: (r) => r.approved, render: (r) => money(r.approved, r.currency || cur), hidden: tab === 'bucket' },
        { key: 'pct', label: '% complete', type: 'number', value: (r) => r.percentComplete, hidden: tab !== 'delivery' },
        { key: 'spi', label: 'SPI', type: 'number', value: (r) => r.spi, render: (r) => (r.spi === null ? '—' : <span className={r.spi < 0.9 ? 'text-danger' : ''}>{r.spi.toFixed(2)}</span>), hidden: tab !== 'delivery' },
        { key: 'cpi', label: 'CPI', type: 'number', value: (r) => r.cpi, render: (r) => (r.cpi === null ? '—' : <span className={r.cpi < 0.9 ? 'text-danger' : ''}>{r.cpi.toFixed(2)}</span>), hidden: tab !== 'delivery' },
        { key: 'health', label: 'Health', value: (r) => (r.health ? refData.lists.projectRag.find((x) => x.code === r.health)?.label ?? r.health : '') },
        { key: 'raid', label: 'Open RAID', type: 'number', value: (r) => r.openRaid },
        { key: 'benefits', label: 'Benefits verified', value: (r) => `${r.benefitsVerified}/${r.benefits}` },
        { key: 'version', label: 'Version', type: 'number', value: (r) => r.version, hidden: true },
        { key: 'committed', label: `Committed (${cur})`, type: 'number', value: (r) => r.committed, hidden: true },
        { key: 'actual', label: `Actual (${cur})`, type: 'number', value: (r) => r.actual, hidden: true },
        { key: 'year', label: 'Desired year', type: 'number', value: (r) => r.desiredYear },
        { key: 'assetType', label: 'Asset type', value: (r) => r.assetType, hidden: true },
        { key: 'proposedBy', label: 'Proposed by', value: (r) => r.proposedBy, hidden: true },
        { key: 'created', label: 'Logged', type: 'date', value: (r) => r.createdAt.slice(0, 10), hidden: true },
    ], [stageLabel, tab, cur, refData]);
    const titles: Record<Tab, string> = { pipeline: '', bucket: 'Bucket list', technical_review: 'Under technical review', rfp: 'Under RFP', delivery: 'In delivery', closed: 'Closed, rejected and cancelled' };
    return <RichTable id={'ast.projects.' + tab} title={titles[tab]} fileName={'MEMS_projects_' + tab} columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => onOpen(r.id)}
        mobileRecordFields={['id', 'name', 'status', 'rough', 'waiting']} empty='No projects here.' height='h-full'
        actions={onNew ? <button type='button' onClick={onNew} className='flex h-11 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-semibold text-onbrand'><Plus className='h-4 w-4' />Log idea</button> : null} />;
}
