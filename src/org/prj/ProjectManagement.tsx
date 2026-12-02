import { useMemo, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { Screen } from '../../components/screen';
import { Alert, Field } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { Decision, Panel, money } from '../astPlanning/common';
import { CostCenterPicker } from '../astProjects/Pickers';
import { DEFAULT_CONTRACTOR_WEIGHTS, DEFAULT_WEIGHTS, PROJECT_STATUSES } from '../../../backend/prjSpec';
import ProjectView, { ProjectStatus } from './ProjectView';
import { PRJ_SUBMODULES } from './submodules';
import { loadProjects, loadReference, phaseName, prjCall, usable, type Reference, type Row } from './types';

// Project Management (PRJ): the module's submodules. prj_projects = register and projects; prj_performance = project
// manager and contractor performance across projects; prj_setup = scorecard weights.


export default function ProjectManagement({ submodule, selected }: { submodule: string; selected?: string }) {
    const refQ = useLoad(loadReference, []);
    const [key, setKey] = useState(0);
    const [open, setOpen] = useState<string | 'new' | null>(selected && /^PRJ_\d{4}_\d{6}$/.test(selected) ? selected : null);
    const ref = refQ.data;
    const title = PRJ_SUBMODULES.find((s) => s.path === submodule)?.label ?? 'Projects';
    const actions = <button type='button' aria-label='Refresh' onClick={() => { refQ.reload(); setKey((k) => k + 1); }} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft active:bg-panel'><RefreshCw className={`h-5 w-5 ${refQ.loading ? 'animate-spin' : ''}`} /></button>;
    let body = null;
    if (ref) {
        if (submodule === 'prj_performance') body = <PerformanceView refData={ref} />;
        else if (submodule === 'prj_setup') body = <SetupView refData={ref} onSaved={refQ.reload} />;
        else if (open === 'new') body = <NewProject refData={ref} onDone={(id) => setOpen(id)} onCancel={() => setOpen(null)} />;
        else if (open) body = <ProjectView id={open} refData={ref} onClose={() => { setOpen(null); setKey((k) => k + 1); }} />;
        else body = <Register key={key} refData={ref} onOpen={setOpen} />;
    }
    const flush = submodule === 'prj_projects' && !open && !!ref;
    return <Screen title={`Project Management · ${title}`} subtitle='ISO 21502 · FIDIC 2017 · ISO 31000 · ISO 45001 · ISO 9001' actions={actions} bodyFlush={flush} onBack={open ? () => setOpen(null) : undefined}>
        {refQ.loading && !ref ? <Spinner /> : refQ.error || !ref ? <Alert tone='error'>{refQ.error || 'Could not load Project Management.'}</Alert> : <>{!ref.metadataLoaded && !open && submodule !== 'prj_projects' && <Alert tone='info'>Some lists use the MEMS defaults until MEMS admin loads the Project Management metadata.</Alert>}{body}</>}
    </Screen>;
}

function Register({ refData, onOpen }: { refData: Reference; onOpen: (id: string | 'new') => void }) {
    const q = useLoad(loadProjects, []);
    const cur = refData.currency;
    const cols = useMemo<Array<Column<Row>>>(() => [
        { key: 'id', label: 'Project', value: (r) => r.id, className: 'font-mono whitespace-nowrap' },
        { key: 'name', label: 'Name', value: (r) => r.name },
        { key: 'status', label: 'Status', value: (r) => PROJECT_STATUSES[r.status]?.[0] ?? r.status, render: (r) => <ProjectStatus status={r.status} /> },
        { key: 'phase', label: 'Phase', value: (r) => phaseName(refData, r.phase) },
        { key: 'manager', label: 'Project manager', value: (r) => r.manager },
        { key: 'percent', label: '% complete', type: 'number', value: (r) => r.percent },
        { key: 'spi', label: 'SPI', type: 'number', value: (r) => r.spi, render: (r) => (r.spi === null ? '—' : <span className={r.spi < 0.9 ? 'text-danger' : ''}>{r.spi}</span>) },
        { key: 'cpi', label: 'CPI', type: 'number', value: (r) => r.cpi, render: (r) => (r.cpi === null ? '—' : <span className={r.cpi < 0.9 ? 'text-danger' : ''}>{r.cpi}</span>) },
        { key: 'working', label: `Working budget (${cur})`, type: 'number', value: (r) => r.working, render: (r) => money(r.working, r.currency || cur) },
        { key: 'committed', label: `Committed (${cur})`, type: 'number', value: (r) => r.committed, render: (r) => <span className={r.overrun ? 'text-danger' : ''}>{money(r.committed, r.currency || cur)}</span> },
        { key: 'actual', label: `Actual (${cur})`, type: 'number', value: (r) => r.actual, render: (r) => money(r.actual, r.currency || cur), hidden: true },
        { key: 'score', label: 'Score %', type: 'number', value: (r) => r.score, render: (r) => (r.score === null ? '—' : `${r.score} (${r.rating})`) },
        { key: 'health', label: 'Health', value: (r) => refData.lists.prjRag.find((x) => x.code === r.health)?.label ?? '' },
        { key: 'ltifr', label: 'LTIFR', type: 'number', value: (r) => r.ltifr, hidden: true },
        { key: 'ncr', label: 'Open NCR', type: 'number', value: (r) => r.openNcr, hidden: true },
        { key: 'pending', label: 'Awaiting approval', type: 'number', value: (r) => r.pendingApprovals },
        { key: 'cc', label: 'Cost center', value: (r) => `${r.nodeCode} ${r.nodeName}`, hidden: true },
        { key: 'sponsor', label: 'Sponsor', value: (r) => r.sponsor, hidden: true },
        { key: 'source', label: 'Acquisition', value: (r) => r.source, hidden: true },
    ], [refData, cur]);
    if (q.loading && !q.data) return <Spinner />;
    if (q.error) return <Alert tone='error'>{q.error}</Alert>;
    return <RichTable id='prj.register' title='Project register' fileName='MEMS_projects' columns={cols} rows={q.data?.projects ?? []} rowKey={(r) => r.id} height='h-full' onRowClick={(r) => onOpen(r.id)}
        mobileRecordFields={['id', 'name', 'status', 'percent', 'score']} empty='No projects yet. Projects come from approved acquisitions (managed-project route) or are chartered here.'
        actions={refData.can.create ? <Button onClick={() => onOpen('new')}><Plus className='h-4 w-4' />Charter project</Button> : null} />;
}

function NewProject({ refData, onDone, onCancel }: { refData: Reference; onDone: (id: string) => void; onCancel: () => void }) {
    const [f, setF] = useState({ name: '', description: '', nodeId: '', base: '', contingency: '' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const save = async () => {
        setError('');
        if (f.name.trim().length < 5 || f.description.trim().length < 30 || !f.nodeId || !(Number(f.base) > 0)) return setError('Give a name (5+), description (30+), cost center and budget.');
        setBusy(true);
        try { const r = await prjCall<{ id: string }>('create', { ...f, base: Number(f.base), contingency: Number(f.contingency || 0) }); onDone(r.id); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title='Charter a project' note='For projects that do not come from Asset Acquisition. The budget goes through finance review and the chart of authority before work starts.'>
            <Field id='np-n' label='Project name' maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <CostCenterPicker nodes={refData.nodes} value={f.nodeId} onChange={(nodeId) => setF({ ...f, nodeId })} />
            <TextArea id='np-d' label='Description' rows={4} maxLength={3000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
            <div className='grid grid-cols-2 gap-2'>
                <Field id='np-b' label={`Budget (${refData.currency})`} type='number' inputMode='decimal' value={f.base} onChange={(e) => setF({ ...f, base: e.target.value })} />
                <Field id='np-c' label='of which contingency' type='number' inputMode='decimal' value={f.contingency} onChange={(e) => setF({ ...f, contingency: e.target.value })} />
            </div>
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Create charter draft</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

function PerformanceView({ refData }: { refData: Reference }) {
    const q = useLoad(() => prjCall<{ managers: Array<{ uid: string; name: string; reviews: number; projects: number; average: number; rating: string; last: string }>; contractors: Array<{ vendor: string; name: string; reviews: number; projects: number; average: number; rating: string }> }>('performance', {}), []);
    if (!refData.can.performance) return <Alert tone='info'>Performance across projects needs the Project Performance view right.</Alert>;
    if (q.loading && !q.data) return <Spinner />;
    if (q.error) return <Alert tone='error'>{q.error}</Alert>;
    return <div className='space-y-3'>
        <Panel title='Project managers' note='Average of confirmed project scorecards (independently confirmed). Shared with HR performance management.'>
            <ul className='space-y-1'>{q.data!.managers.map((m) => <li key={m.uid} className='flex justify-between gap-2 text-sm'><span className='text-ink'>{m.name}<span className='block text-[11px] text-muted'>{m.projects} projects · {m.reviews} reviews</span></span><b className='text-ink'>{m.average}% · {m.rating}</b></li>)}</ul>
            {!q.data!.managers.length && <p className='text-sm text-muted'>No confirmed scorecards yet.</p>}
        </Panel>
        <Panel title='Contractors' note='Average of confirmed contractor scorecards. Shown to Supplier evaluation for the project profile.'>
            <ul className='space-y-1'>{q.data!.contractors.map((c) => <li key={c.vendor} className='flex justify-between gap-2 text-sm'><span className='text-ink'>{c.name}<span className='block text-[11px] text-muted'>{c.projects} projects · {c.reviews} reviews</span></span><b className='text-ink'>{c.average}% · {c.rating}</b></li>)}</ul>
            {!q.data!.contractors.length && <p className='text-sm text-muted'>No confirmed contractor scorecards yet.</p>}
        </Panel>
    </div>;
}

function SetupView({ refData, onSaved }: { refData: Reference; onSaved: () => void }) {
    const s = refData.settings;
    const [w, setW] = useState<Record<string, string>>(() => Object.fromEntries(usable(refData.lists.prjScoreDimensions).map((d) => [d.code, String(s.weights[d.code] ?? DEFAULT_WEIGHTS[d.code] ?? 0)])));
    const [cw, setCw] = useState<Record<string, string>>(() => Object.fromEntries(usable(refData.lists.prjContractorDimensions).map((d) => [d.code, String(s.contractorWeights[d.code] ?? DEFAULT_CONTRACTOR_WEIGHTS[d.code] ?? 0)])));
    const sum = (x: Record<string, string>) => Object.values(x).reduce((a, v) => a + (Number(v) || 0), 0);
    if (!refData.can.setup) return <Alert tone='info'>Setup needs the Project Management Administrator right.</Alert>;
    return <div className='space-y-3'>
        <Panel title={`Project scorecard weights · ${sum(w)}/100`} note={`Version ${s.version}${s.updatedByName ? ` · ${s.updatedByName}` : ''}`}>
            <div className='grid grid-cols-2 gap-2'>{usable(refData.lists.prjScoreDimensions).map((d) => <Field key={d.code} id={`w-${d.code}`} label={d.label} type='number' inputMode='decimal' value={w[d.code]} onChange={(e) => setW({ ...w, [d.code]: e.target.value })} />)}</div>
        </Panel>
        <Panel title={`Contractor scorecard weights · ${sum(cw)}/100`}>
            <div className='grid grid-cols-2 gap-2'>{usable(refData.lists.prjContractorDimensions).map((d) => <Field key={d.code} id={`cw-${d.code}`} label={d.label} type='number' inputMode='decimal' value={cw[d.code]} onChange={(e) => setCw({ ...cw, [d.code]: e.target.value })} />)}</div>
        </Panel>
        <Decision actions={[{ key: 'save', label: 'Save weights', reason: 'required', valid: () => (Math.abs(sum(w) - 100) > 0.01 || Math.abs(sum(cw) - 100) > 0.01 ? 'Each set of weights must total 100.' : '') }]}
            run={async (_k, body) => { await prjCall('settings', { save: true, weights: Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Number(v)])), contractorWeights: Object.fromEntries(Object.entries(cw).map(([k, v]) => [k, Number(v)])), ...body }); onSaved(); }} />
    </div>;
}
