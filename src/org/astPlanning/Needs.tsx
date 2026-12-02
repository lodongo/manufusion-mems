import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert, Field, SelectField } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { ClassChip, Decision, History, Panel, StatusBadge, fmtDate, money, type HistoryRow, type Overview } from './common';

// Asset needs register: every need is raised with its reason, cost estimate and target date, scored for priority,
// screened by someone else, then appraised in a business case.

export interface Need {
    id: string; title: string; type: string; justification: string; assetTag: string; assetName: string; nodeId: string; nodeCode: string; nodeName: string; targetDate: string;
    estimatedCost: number; currency: string; objectiveCode: string; criticalityClass: string; priority: number; priorityBand: string; status: string; createdBy: string; createdByName: string;
    submittedBy?: string; decidedByName?: string; returnReason?: string; caseId?: string; createdAt: string; history: HistoryRow[];
}
interface Data { myUid: string; needs: Need[] }

export const loadNeeds = () => callBackend<Data>('/api/org/ast/planning/needs/list');

export function NeedsList({ overview, onOpen, onNew }: { overview: Overview; onOpen: (id: string) => void; onNew: () => void }) {
    const { data, error, loading } = useLoad(loadNeeds, []);
    const type = useMemo(() => new Map(overview.reference.needTypes.map((t) => [t.code, t.label])), [overview]);
    const columns = useMemo<Array<Column<Need>>>(() => [
        { key: 'id', label: 'Need', value: (r) => r.id, className: 'font-mono whitespace-nowrap' },
        { key: 'title', label: 'Title', value: (r) => r.title },
        { key: 'priority', label: 'Priority', value: (r) => r.priorityBand, render: (r) => <span className='font-semibold'>{r.priorityBand} <span className='font-normal text-muted'>({r.priority})</span></span> },
        { key: 'status', label: 'Status', value: (r) => r.status, render: (r) => <StatusBadge status={r.status} /> },
        { key: 'type', label: 'Type', value: (r) => type.get(r.type) ?? r.type },
        { key: 'cost', label: `Estimate (${overview.currency})`, type: 'number', value: (r) => r.estimatedCost, render: (r) => money(r.estimatedCost, r.currency || overview.currency) },
        { key: 'target', label: 'Target date', type: 'date', value: (r) => r.targetDate },
        { key: 'asset', label: 'Asset', value: (r) => (r.assetTag ? `${r.assetTag} ${r.assetName}` : '') },
        { key: 'cls', label: 'Criticality', value: (r) => r.criticalityClass, render: (r) => <ClassChip cls={r.criticalityClass} /> },
        { key: 'location', label: 'Location', value: (r) => `${r.nodeCode} ${r.nodeName}`, hidden: true },
        { key: 'raisedBy', label: 'Raised by', value: (r) => r.createdByName, hidden: true },
        { key: 'case', label: 'Business case', value: (r) => r.caseId ?? '', hidden: true },
    ], [type, overview]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the needs.'}</Alert>;
    return <RichTable id='ast.planning.needs' title='Asset needs' fileName='MEMS_asset_needs' columns={columns} rows={data.needs} rowKey={(r) => r.id} onRowClick={(r) => onOpen(r.id)}
        mobileRecordFields={['id', 'title', 'priority', 'status', 'cost']} empty='No asset needs raised yet.' height='h-full'
        actions={overview.can.manage ? <button type='button' onClick={onNew} className='flex h-11 items-center gap-1 rounded-lg bg-brand px-3 text-xs font-semibold text-onbrand'><Plus className='h-4 w-4' />New need</button> : null} />;
}

interface AssetOpt { tag: string; name: string; location: string; cls: string }
interface Loc { id: string; code: string; name: string; level: string }

export function NeedForm({ overview, need, onDone, onCancel }: { overview: Overview; need?: Need; onDone: (id: string) => void; onCancel: () => void }) {
    const assets = useLoad(() => callBackend<{ rows: AssetOpt[] }>('/api/org/ast/planning/criticality/list'), []);
    const locs = useLoad(() => callBackend<{ locations: Loc[] }>('/api/org/assets/locations'), []);
    const strategy = useLoad(() => callBackend<{ strategy: { approved?: { objectives?: Array<{ code: string; title: string }> } } | null }>('/api/org/ast/planning/strategy/get'), []);
    const [f, setF] = useState({ title: need?.title ?? '', type: need?.type ?? '', assetTag: need?.assetTag ?? '', nodeId: need?.nodeId ?? '', targetDate: need?.targetDate ?? '', estimatedCost: need ? String(need.estimatedCost) : '', objectiveCode: need?.objectiveCode ?? '', justification: need?.justification ?? '' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
    const today = new Date().toISOString().slice(0, 10);
    const problems = [
        f.title.trim().length < 5 && 'Title of at least 5 characters',
        !f.type && 'Type of need',
        f.type === 'replacement' && !f.assetTag && 'The asset to replace',
        !f.assetTag && !f.nodeId && 'Location',
        (!f.targetDate || f.targetDate < today) && 'Target date from today on',
        (f.estimatedCost === '' || Number(f.estimatedCost) < 0 || !Number.isFinite(Number(f.estimatedCost))) && 'Estimated cost',
        f.justification.trim().length < 30 && 'Justification of at least 30 characters',
    ].filter(Boolean) as string[];
    const submit = async () => {
        setError('');
        if (problems.length) return setError(`Still needed: ${problems.join(', ')}.`);
        setBusy(true);
        try {
            const r = await callBackend<{ id: string }>('/api/org/ast/planning/needs/save', { id: need?.id ?? '', ...f, title: f.title.trim(), justification: f.justification.trim(), estimatedCost: Number(f.estimatedCost) });
            onDone(r.id);
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    const objectives = strategy.data?.strategy?.approved?.objectives ?? [];
    return <div className='space-y-3'>
        <Panel title={need ? `Edit ${need.id}` : 'New asset need'} note={"Priority is worked out from the type, the asset's approved criticality and how soon it is needed."}>
            <Field id='need-title' label='Title' maxLength={120} value={f.title} onChange={(e) => set('title')(e.target.value)} />
            <SelectField id='need-type' label='Type of need' value={f.type} onChange={(e) => set('type')(e.target.value)}>
                <option value=''>Choose…</option>
                {overview.reference.needTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
            </SelectField>
            <SelectField id='need-asset' label={f.type === 'replacement' ? 'Asset to replace' : 'Asset (optional)'} value={f.assetTag} onChange={(e) => set('assetTag')(e.target.value)}
                hint={assets.loading ? 'Loading assets…' : "The need takes the asset's location and approved criticality."}>
                <option value=''>{f.type === 'replacement' ? 'Choose…' : 'No specific asset'}</option>
                {(assets.data?.rows ?? []).map((a) => <option key={a.tag} value={a.tag}>{a.tag} · {a.name}{a.cls ? ` · class ${a.cls}` : ''}</option>)}
            </SelectField>
            {!f.assetTag && <SelectField id='need-node' label='Location' value={f.nodeId} onChange={(e) => set('nodeId')(e.target.value)}>
                <option value=''>Choose…</option>
                {(locs.data?.locations ?? []).map((l) => <option key={l.id} value={l.id}>{l.code} · {l.name}</option>)}
            </SelectField>}
            <Field id='need-date' label='Needed by' type='date' min={today} value={f.targetDate} onChange={(e) => set('targetDate')(e.target.value)} />
            <Field id='need-cost' label={`Estimated cost (${overview.currency})`} type='number' inputMode='decimal' min={0} value={f.estimatedCost} onChange={(e) => set('estimatedCost')(e.target.value)} />
            {objectives.length > 0 && <SelectField id='need-objective' label='Objective it supports (optional)' value={f.objectiveCode} onChange={(e) => set('objectiveCode')(e.target.value)}>
                <option value=''>None</option>
                {objectives.map((o) => <option key={o.code} value={o.code}>{o.code} · {o.title}</option>)}
            </SelectField>}
            <TextArea id='need-why' label='Why it is needed' rows={5} maxLength={2000} value={f.justification} onChange={(e) => set('justification')(e.target.value)}
                hint='The problem, its consequence, evidence (failures, capacity gap, inspection finding) and what happens if nothing is done.' />
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={submit}>Save draft</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

export function NeedDetail({ id, overview, onEdit, onCase, onClose }: { id: string; overview: Overview; onEdit: (n: Need) => void; onCase: (n: Need) => void; onClose: () => void }) {
    const { data, error, loading, reload } = useLoad(loadNeeds, [id]);
    if (loading && !data) return <Spinner />;
    const n = data?.needs.find((x) => x.id === id);
    if (error || !data || !n) return <Alert tone='error'>{error || 'Need not found.'}</Alert>;
    const mine = n.createdBy === data.myUid;
    const s = n.status;
    const run = async (action: string, body: Record<string, unknown>) => { await callBackend('/api/org/ast/planning/needs/action', { id, action, ...body }); reload(); };
    const actions = [
        ...(overview.can.manage && mine && ['draft', 'returned'].includes(s) ? [{ key: 'submit', label: 'Submit for screening', confirm: 'The need, cost estimate and target date are complete and correct.' }] : []),
        ...(s === 'submitted' && n.submittedBy === data.myUid ? [{ key: 'withdraw', label: 'Withdraw', variant: 'secondary' as const }] : []),
        ...(s === 'submitted' && overview.can.approve && !mine ? [
            { key: 'accept', label: 'Accept for appraisal', reason: 'optional' as const, confirm: 'The need is valid and should be appraised in a business case.' },
            { key: 'return', label: 'Return', variant: 'secondary' as const, reason: 'required' as const },
            { key: 'reject', label: 'Reject', variant: 'danger' as const, reason: 'required' as const },
        ] : []),
        ...((['draft', 'returned'].includes(s) && mine) || (s === 'accepted' && (mine || overview.can.approve)) ? [{ key: 'cancel', label: 'Cancel need', variant: 'danger' as const, reason: 'required' as const }] : []),
    ];
    const type = overview.reference.needTypes.find((t) => t.code === n.type)?.label ?? n.type;
    return <div className='space-y-3'>
        <Panel title={`${n.id} · ${n.title}`} note={`${type} · raised by ${n.createdByName} on ${fmtDate(n.createdAt)}`} action={<StatusBadge status={s} />}>
            <dl className='grid grid-cols-2 gap-2 text-sm'>
                <div><dt className='text-xs text-muted'>Priority</dt><dd className='font-semibold text-ink'>{n.priorityBand} ({n.priority}/100)</dd></div>
                <div><dt className='text-xs text-muted'>Estimate</dt><dd className='text-ink'>{money(n.estimatedCost, n.currency)}</dd></div>
                <div><dt className='text-xs text-muted'>Needed by</dt><dd className='text-ink'>{n.targetDate}</dd></div>
                <div><dt className='text-xs text-muted'>Location</dt><dd className='text-ink'>{n.nodeCode} {n.nodeName}</dd></div>
                {n.assetTag && <div className='col-span-2'><dt className='text-xs text-muted'>Asset</dt><dd className='flex items-center gap-2 text-ink'>{n.assetTag} {n.assetName} <ClassChip cls={n.criticalityClass} /></dd></div>}
                {n.caseId && <div><dt className='text-xs text-muted'>Business case</dt><dd className='text-ink'>{n.caseId}</dd></div>}
            </dl>
            <p className='whitespace-pre-line text-sm text-ink'>{n.justification}</p>
            {s === 'returned' && n.returnReason && <Alert tone='warn'>Returned: {n.returnReason}</Alert>}
            {s === 'rejected' && n.returnReason && <Alert tone='error'>Rejected: {n.returnReason}</Alert>}
        </Panel>
        <div className='flex flex-wrap gap-2'>
            {overview.can.manage && mine && ['draft', 'returned'].includes(s) && <Button variant='secondary' onClick={() => onEdit(n)}>Edit</Button>}
            {overview.can.manage && s === 'accepted' && <Button onClick={() => onCase(n)}>Prepare business case</Button>}
        </div>
        <Decision actions={actions} run={run} />
        <History rows={n.history} />
        <Button variant='secondary' onClick={onClose}>Back to the list</Button>
    </div>;
}
