import { useMemo, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { Screen, Segmented } from '../../components/screen';
import { Alert } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Spinner, useLoad } from '../../admin/kit';
import { Panel, StatusBadge, money } from '../astPlanning/common';
import IdeaForm from './IdeaForm';
import ProjectDetail from './ProjectDetail';
import { loadProjects, loadReference, type Reference, type Row } from './types';

// Asset Acquisition & Projects: the project inception lifecycle from bucket list to handover.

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
    const max = Math.max(1, ...refData.stages.map((s) => live.filter((r) => r.stage === s.code).length));
    const tabFor = (code: string): Tab => (code === 'bucket' || code === 'technical_review' || code === 'rfp' ? code : 'delivery');
    const waiting = live.filter((r) => r.waitingFor).length;
    return <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-2'>
            <div className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>Live projects</p><p className='text-xl font-bold text-ink'>{live.length}</p><p className='text-xs text-soft'>{waiting} at a gate</p></div>
            <div className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>Approved budgets</p><p className='text-xl font-bold text-ink'>{money(live.reduce((a, r) => a + r.approved, 0), cur, true)}</p><p className='text-xs text-soft'>Ideas: {money(live.filter((r) => r.stage === 'bucket').reduce((a, r) => a + r.rough, 0), cur, true)} rough</p></div>
        </div>
        {onNew && <button type='button' onClick={onNew} className='flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-onbrand'><Plus className='h-4 w-4' />Log a project idea</button>}
        <Panel title='Project lifecycle' note='Tap a stage to see its projects. Every move to the next stage is a gate decided by someone else.'>
            {refData.stages.map((s) => { const n = live.filter((r) => r.stage === s.code).length; const v = live.filter((r) => r.stage === s.code).reduce((a, r) => a + (r.approved || r.rough), 0);
                return <button key={s.code} type='button' onClick={() => go(tabFor(s.code))} className='block w-full rounded-lg px-1 py-1.5 text-left hover:bg-page' title={s.purpose}>
                    <div className='flex items-baseline justify-between gap-2 text-sm'><span className='text-ink'>{s.n}. {s.label}</span><span className='tabular-nums text-ink'>{n}</span></div>
                    <div className='mt-1 h-2 overflow-hidden rounded-full bg-page' aria-hidden><div className='h-full rounded-full bg-brand' style={{ width: `${n ? Math.max(3, (n / max) * 100) : 0}%` }} /></div>
                    <p className='mt-0.5 text-xs text-muted'>{n ? money(v, cur) : s.purpose}</p>
                </button>; })}
        </Panel>
        {!refData.can.propose && !refData.can.manage && !refData.can.approve && <p className='text-xs text-muted'>You can view projects. Logging ideas needs Project Proposer; running projects needs Project Manager (Assets); gates need Project Gate Approver.</p>}
    </div>;
}

function ProjectTable({ refData, rows, tab, onOpen, onNew }: { refData: Reference; rows: Row[]; tab: Tab; onOpen: (id: string) => void; onNew?: () => void }) {
    const stageLabel = useMemo(() => new Map(refData.stages.map((s) => [s.code, `${s.n}. ${s.label}`])), [refData]);
    const cur = refData.currency;
    const columns = useMemo<Array<Column<Row>>>(() => [
        { key: 'id', label: 'Project', value: (r) => r.id, className: 'font-mono whitespace-nowrap' },
        { key: 'name', label: 'Name', value: (r) => r.name },
        { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
        { key: 'stage', label: 'Stage', value: (r) => stageLabel.get(r.stage) ?? r.stage, hidden: tab !== 'delivery' && tab !== 'closed' },
        { key: 'waiting', label: 'Waiting for', value: (r) => r.waitingFor },
        { key: 'type', label: 'Project type', value: (r) => r.projectType },
        { key: 'impact', label: 'Impact', value: (r) => r.impact },
        { key: 'cc', label: 'Cost center', value: (r) => `${r.nodeCode} ${r.nodeName}` },
        { key: 'rough', label: `Rough estimate (${cur})`, type: 'number', value: (r) => r.rough, render: (r) => money(r.rough, r.currency || cur) },
        { key: 'approved', label: `Approved budget (${cur})`, type: 'number', value: (r) => r.approved, render: (r) => money(r.approved, r.currency || cur), hidden: tab === 'bucket' },
        { key: 'year', label: 'Desired year', type: 'number', value: (r) => r.desiredYear },
        { key: 'assetType', label: 'Asset type', value: (r) => r.assetType, hidden: true },
        { key: 'proposedBy', label: 'Proposed by', value: (r) => r.proposedBy, hidden: true },
        { key: 'created', label: 'Logged', type: 'date', value: (r) => r.createdAt.slice(0, 10), hidden: true },
    ], [stageLabel, tab, cur]);
    const titles: Record<Tab, string> = { pipeline: '', bucket: 'Bucket list', technical_review: 'Under technical review', rfp: 'Under RFP', delivery: 'In delivery', closed: 'Closed, rejected and cancelled' };
    return <RichTable id={'ast.projects.' + tab} title={titles[tab]} fileName={'MEMS_projects_' + tab} columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => onOpen(r.id)}
        mobileRecordFields={['id', 'name', 'status', 'rough', 'waiting']} empty='No projects here.' height='h-full'
        actions={onNew ? <button type='button' onClick={onNew} className='flex h-11 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-semibold text-onbrand'><Plus className='h-4 w-4' />Log idea</button> : null} />;
}
