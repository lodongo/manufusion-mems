import { useMemo, useState } from 'react';
import { Alert, SelectField } from '../../components/ui';
import RichTable, { type Column } from '../../components/RichTable';
import { Button, Spinner, useLoad } from '../../admin/kit';
import { Decision, Panel, fmtDate } from '../astPlanning/common';
import { projectCall, stageName, stageNo, type Detail, type Reference, type VersionRow } from './types';

// Version control: every change commits a numbered version with a full snapshot. Any version can be viewed and
// compared with another; a Project Manager can ask to go back to an older version and restart at any stage up to the
// current one, and someone else with the gate right approves it. Identity, finance records, verified benefits and the
// history are never rolled back.

type Snap = Record<string, unknown>;
const FIELDS: Array<[string, string]> = [
    ['name', 'Name'], ['stage', 'Stage'], ['status', 'Status'], ['nodeCode', 'Cost center'], ['projectTypeLabel', 'Project type'], ['impactLabel', 'Impact'], ['assetTypeLabel', 'Asset type'],
    ['description', 'Description'], ['estimate', 'Rough estimate'], ['desiredYear', 'Desired year'], ['benefits', 'Benefit points'], ['screening', 'Screening'], ['assessment', 'Technical assessment'],
    ['costEstimate', 'Cost estimate & CBA'], ['businessCase', 'Business case & route'], ['checklist', 'Stage checklist'], ['costEntries', 'Commitments and actuals'], ['budget', 'Budget'],
];
const short = (v: unknown) => {
    if (v === undefined || v === null || v === '') return '—';
    if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? '' : 's'}`;
    if (typeof v === 'object') { const s = JSON.stringify(v); return s.length > 120 ? s.slice(0, 117) + '…' : s; }
    const s = String(v); return s.length > 160 ? s.slice(0, 157) + '…' : s;
};

export default function Versions({ d, refData, reload }: { d: Detail; refData: Reference; reload: () => void }) {
    const p = d.project, can = d.can;
    const list = useLoad(() => projectCall<{ current: number; versions: VersionRow[] }>('versions', { id: p.id }), [p.id, p.version]);
    const [a, setA] = useState('');
    const [b, setB] = useState('');
    const [diff, setDiff] = useState<null | { a: number; b: number; rows: Array<{ label: string; before: string; after: string }> }>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [restoreV, setRestoreV] = useState('');
    const [restoreStage, setRestoreStage] = useState('');
    const cols = useMemo<Array<Column<VersionRow>>>(() => [
        { key: 'version', label: 'Version', type: 'number', value: (r) => r.version, render: (r) => <span className={r.override ? 'rounded px-1 ring-2 ring-blue-500' : ''}>v{r.version}{r.version === p.version ? ' (current)' : ''}</span> },
        { key: 'action', label: 'Change', value: (r) => r.action },
        { key: 'stage', label: 'Stage', value: (r) => (r.stage ? `${stageNo(refData, r.stage)}. ${stageName(refData, r.stage)}` : '') },
        { key: 'status', label: 'Status', value: (r) => r.status },
        { key: 'by', label: 'By', value: (r) => r.byName },
        { key: 'at', label: 'When', type: 'date', value: (r) => r.at, render: (r) => fmtDate(r.at) },
        { key: 'note', label: 'Note', value: (r) => r.note, hidden: true },
        { key: 'override', label: 'Override', value: (r) => (r.override ? 'Yes' : ''), hidden: true },
    ], [refData, p.version]);
    const versions = list.data?.versions ?? [];
    const compare = async () => {
        setError('');
        if (!a || !b || a === b) return setError('Choose two different versions.');
        setBusy(true);
        try {
            const [va, vb] = await Promise.all([a, b].map((v) => projectCall<{ snapshot: Snap }>('version', { id: p.id, version: Number(v) })));
            const rows = FIELDS.filter(([k]) => JSON.stringify(va.snapshot[k] ?? null) !== JSON.stringify(vb.snapshot[k] ?? null))
                .map(([k, label]) => ({ label, before: short(va.snapshot[k]), after: short(vb.snapshot[k]) }));
            setDiff({ a: Number(a), b: Number(b), rows });
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not compare.'); } finally { setBusy(false); }
    };
    const maxStage = refData.stageKeys.indexOf(p.stage);
    const r = p.restore;
    const act = (key: string, body: Record<string, unknown>) => projectCall('action', { id: p.id, action: key, ...body }).then(reload);
    return <div className='space-y-3'>
        {p.status === 'restore_pending' && r && <Panel title={`Restore of v${r.version} pending`} note={`Restart at ${stageName(refData, r.stage)} · asked by ${r.requestedByName} on ${fmtDate(r.requestedAt)}`}>
            <p className='text-sm text-ink'>{r.reason}</p>
            <Decision actions={[
                ...(can.decideRestore ? [{ key: 'approve_restore', label: 'Approve restore', reason: 'optional' as const, confirm: 'The project goes back to this version and restarts at the chosen stage.', override: !!can.override.decideRestore },
                    { key: 'decline_restore', label: 'Decline', variant: 'danger' as const, reason: 'required' as const, override: !!can.override.decideRestore }] : []),
                ...(can.withdrawRestore ? [{ key: 'withdraw_restore', label: 'Withdraw request', variant: 'secondary' as const }] : []),
            ]} run={act} />
            {!can.decideRestore && !can.withdrawRestore && <p className='text-xs text-muted'>Waiting for another Project Gate Approver at this cost center.</p>}
        </Panel>}
        <Panel title='Compare versions' note='Shows which parts of the project changed between two versions.'>
            <div className='grid grid-cols-2 gap-2'>
                <SelectField id='vc-a' label='From' value={a} onChange={(e) => setA(e.target.value)}><option value=''>Choose…</option>{versions.map((v) => <option key={v.version} value={v.version}>v{v.version} · {v.action.slice(0, 40)}</option>)}</SelectField>
                <SelectField id='vc-b' label='To' value={b} onChange={(e) => setB(e.target.value)}><option value=''>Choose…</option>{versions.map((v) => <option key={v.version} value={v.version}>v{v.version} · {v.action.slice(0, 40)}</option>)}</SelectField>
            </div>
            <Button variant='secondary' busy={busy} onClick={compare}>Compare</Button>
            {diff && (diff.rows.length ? <ul className='space-y-2'>{diff.rows.map((x) => <li key={x.label} className='rounded-lg border border-line p-2 text-xs'>
                <p className='font-semibold text-ink'>{x.label}</p><p className='text-danger'>v{diff.a}: {x.before}</p><p className='text-ink'>v{diff.b}: {x.after}</p></li>)}</ul>
                : <p className='text-sm text-muted'>No differences in the tracked parts.</p>)}
        </Panel>
        {can.requestRestore && <Panel title='Go back to an older version' note='Approved by another Project Gate Approver. Later work is replaced; finance entries, verified benefits and history stay. Restarting at or before the business case reopens the investment approval.'>
            <SelectField id='rs-v' label='Version' value={restoreV} onChange={(e) => setRestoreV(e.target.value)}>
                <option value=''>Choose…</option>{versions.filter((v) => v.version < p.version).map((v) => <option key={v.version} value={v.version}>v{v.version} · {fmtDate(v.at)} · {v.action.slice(0, 50)}</option>)}
            </SelectField>
            <SelectField id='rs-stage' label='Restart at stage' value={restoreStage} onChange={(e) => setRestoreStage(e.target.value)}>
                <option value=''>Choose…</option>{refData.stageKeys.filter((k, i) => i <= maxStage && k !== 'idea' && k !== 'approval').map((k) => <option key={k} value={k}>{stageNo(refData, k)}. {stageName(refData, k)}</option>)}
            </SelectField>
            <Decision actions={[{ key: 'request_restore', label: 'Request restore', reason: 'required', confirm: 'Later work will be replaced by the older version once approved.', valid: () => (!restoreV || !restoreStage ? 'Choose the version and the stage.' : ''), extraValue: () => ({ version: Number(restoreV), stage: restoreStage }) }]}
                run={(key, body) => act(key, body)} />
        </Panel>}
        {error && <Alert tone='error'>{error}</Alert>}
        {list.loading && !list.data ? <Spinner /> : list.error ? <Alert tone='error'>{list.error}</Alert>
            : <div className='h-[60dvh]'><RichTable id='ast.project.versions' title={`Versions (${versions.length})`} fileName={`MEMS_${p.id}_versions`} columns={cols} rows={versions} rowKey={(x) => String(x.version)}
                mobileRecordFields={['version', 'action', 'by', 'at']} height='h-full' onRowClick={(x) => { setB(String(x.version)); if (!a) setA(String(Math.max(1, x.version - 1))); }} /></div>}
        <p className='text-xs text-muted'>Blue-ringed versions were made through the test-mode or super-admin override.</p>
    </div>;
}
