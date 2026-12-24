import { SignedCopyButton } from '../SignedCopy';
import { useMemo, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Screen, Segmented } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import MultiSelectField from '../../components/MultiSelectField';
import { Badge, Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { Decision, Panel, fmtDate, money, type DecisionAction } from '../astPlanning/common';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { ScanStep, type ScanPayload } from './Scanner';

// Asset Transfers & Movements: request → release at the source → acceptance at the destination → chart of authority
// when value moves between cost centers, sites or legal entities → scan out and scan in every asset (chain of custody)
// → the register moves the asset, flags its label and hands custody to the named custodian.

type Base = 'organization_home' | 'organization_admin';
type Tone = 'brand' | 'warn' | 'danger' | 'muted';
type Leg = { key: string; label: string; at: 'source' | 'destination'; after: string };
interface Ref {
    lists: Record<string, Array<{ code: string; label: string }>>; destinations: Array<{ id: string; code: string; name: string; level: string; path: string }>;
    users: Array<{ id: string; name: string }>; assets: Array<{ tag: string; name: string; nodeId: string; location: string; installed: boolean }>; types: Record<string, string>; statuses: Record<string, [string, Tone]>;
    legs: Record<string, Leg[]>; rights: { request: boolean; approve: boolean; execute: boolean }; myUid: string; testMode: boolean; currency: string;
}
interface Row { code: string; kind: string; type: string; status: string; from: string; to: string; assets: number; tags: string; plannedDate: string; createdByName: string; createdAt: string }
interface Detail {
    code: string; kind: string; type: string; status: string; fromLabel: string; toLabel: string; toLocationDetail: string; repairer: string; toCustodian: string; reason: string; note: string; plannedDate: string; returnDate: string;
    value: number | null; authority: boolean; interEntity: boolean; transport: string; assets: Array<{ tag: string; name: string; carrying: number | null }>; scans: Record<string, Record<string, Record<string, unknown>>>;
    release?: { byName: string; at: string }; acceptance?: { byName: string; at: string }; approval?: { steps: Array<Record<string, string>>; amount: number }; createdByName: string; createdAt: string;
    history: Array<Record<string, string>>; actions: Array<{ key: string; label: string; override: boolean; why?: string }>; leg: Leg | null;
}
const call = <T,>(p: string, b: Record<string, unknown> = {}) => callBackend<T>(`/api/org/ast/transfers/${p}`, b);

export default function AssetTransfers({ base, selected }: { base: Base; selected?: string }) {
    const ref = useLoad(() => call<Ref>('reference'), []);
    const list = useLoad(() => call<{ transfers: Row[] }>('list'), []);
    const [mode, setMode] = useState<string>(selected && /^TRF_/.test(selected) ? selected : 'list');
    const [filter, setFilter] = useState<'open' | 'all'>('open');
    const r = ref.data;
    const rows = (list.data?.transfers ?? []).filter((x) => filter === 'all' || !['completed', 'rejected', 'cancelled'].includes(x.status));
    const cols = useMemo<Array<Column<Row>>>(() => [
        { key: 'code', label: 'Transfer', value: (x) => x.code, className: 'font-mono whitespace-nowrap' }, { key: 'status', label: 'Status', value: (x) => r?.statuses[x.status]?.[0] ?? x.status },
        { key: 'type', label: 'Type', value: (x) => r?.types[x.type] ?? x.type }, { key: 'from', label: 'From', value: (x) => x.from }, { key: 'to', label: 'To', value: (x) => x.to },
        { key: 'assets', label: 'Assets', type: 'number', value: (x) => x.assets }, { key: 'tags', label: 'Asset tags', value: (x) => x.tags, hidden: true },
        { key: 'plannedDate', label: 'Planned', type: 'date', value: (x) => x.plannedDate }, { key: 'createdByName', label: 'Requested by', value: (x) => x.createdByName, hidden: true },
    ], [r]);
    const back = () => { list.reload(); setMode('list'); navigate(`${base}/asset_transfers`); };
    return <Screen title='Asset Transfers & Movements' subtitle='ISO 55001 8.1 · chain of custody by scanning · IAS 16 at carrying amount' toolbar={mode === 'list' ? <Segmented<'open' | 'all'> label='Show' value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }]} /> : undefined} bodyFlush={mode === 'list'}>
        {ref.loading && !r ? <Spinner /> : ref.error || !r ? <Alert tone='error'>{ref.error || 'Could not load.'}</Alert>
            : mode === 'new' ? <TransferForm r={r} onDone={(c) => { list.reload(); setMode(c); }} onCancel={() => setMode('list')} />
            : mode !== 'list' ? <TransferDetail r={r} code={mode} onBack={back} />
            : <div className='flex h-full min-h-0 flex-col'><RichTable id='ast.transfers' title='Transfers and movements' fileName='MEMS_asset_transfers' columns={cols} rows={rows} rowKey={(x) => x.code} height='h-full' onRowClick={(x) => setMode(x.code)}
                mobileRecordFields={['code', 'status', 'to', 'assets']} empty='No transfers.' actions={r.rights.request || r.testMode ? <Button testOverride={!r.rights.request} onClick={() => setMode('new')}><Plus className='h-4 w-4' />New transfer</Button> : null} /></div>}
    </Screen>;
}

function TransferForm({ r, onDone, onCancel }: { r: Ref; onDone: (code: string) => void; onCancel: () => void }) {
    const [f, setF] = useState({ kind: 'move', tags: [] as string[], toNodeId: '', toLocationDetail: '', repairer: '', toCustodian: '', reason: '', note: '', plannedDate: new Date().toISOString().slice(0, 10), returnDate: '', transport: '' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
    const from = f.tags.length ? r.assets.find((a) => a.tag === f.tags[0])?.nodeId : '';
    const choices = r.assets.filter((a) => !from || a.nodeId === from).filter((a) => f.kind !== 'move' || !a.installed);
    const save = async () => {
        setError('');
        const miss = [!f.tags.length && 'assets', f.kind !== 'repair' && !f.toNodeId && 'destination', f.kind === 'repair' && f.repairer.trim().length < 3 && 'repairer', !f.reason && 'reason', f.note.trim().length < 10 && 'description (10+ characters)', f.kind !== 'move' && !f.returnDate && 'return date'].filter(Boolean);
        if (miss.length) return setError(`Still needed: ${miss.join(', ')}.`);
        setBusy(true);
        try { const x = await call<{ code: string }>('save', f); onDone(x.code); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title='New transfer' note='All assets leave from the same place. The type, approvals and chart of authority follow from the destination.'>
            <Segmented<'move' | 'loan' | 'repair'> label='Kind' value={f.kind as 'move'} onChange={(v) => set('kind', v)} options={[{ value: 'move', label: 'Permanent move' }, { value: 'loan', label: 'Loan' }, { value: 'repair', label: 'Out for repair' }]} />
            <MultiSelectField label='Assets (1 to 50, same place)' required value={f.tags} onChange={(v) => set('tags', v.slice(0, 50))} options={choices.map((a) => ({ value: a.tag, label: `${a.tag} · ${a.name} · ${a.location}`, disabled: false }))}
                hint={f.kind === 'move' ? 'Assets installed on an equipment unit are unlinked in the register before a permanent move.' : undefined} />
            {f.kind === 'repair' ? <Field id='tf-rep' label='Repairer and where the assets go' value={f.repairer} maxLength={160} onChange={(e) => set('repairer', e.target.value)} />
                : <SelectField id='tf-to' label='Destination' value={f.toNodeId} onChange={(e) => set('toNodeId', e.target.value)}><option value=''>Choose…</option>{r.destinations.map((d) => <option key={d.id} value={d.id}>{d.code} · {d.name} ({d.level.replace(/_/g, ' ')})</option>)}</SelectField>}
            {f.kind !== 'repair' && <Field id='tf-detail' label='Room, bay or area (optional)' value={f.toLocationDetail} maxLength={120} onChange={(e) => set('toLocationDetail', e.target.value)} />}
            {f.kind === 'move' && <SelectField id='tf-cust' label='New custodian (optional)' value={f.toCustodian} onChange={(e) => set('toCustodian', e.target.value)}><option value=''>Nobody</option>{r.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>}
            <SelectField id='tf-reason' label='Reason' value={f.reason} onChange={(e) => set('reason', e.target.value)}><option value=''>Choose…</option>{r.lists.astTransferReasons?.map((x) => <option key={x.code} value={x.code}>{x.code} · {x.label}</option>)}</SelectField>
            <TextArea id='tf-note' label='Description' rows={3} maxLength={2000} value={f.note} onChange={(e) => set('note', e.target.value)} />
            <div className='grid grid-cols-2 gap-2'>
                <Field id='tf-date' label='Planned date' type='date' value={f.plannedDate} onChange={(e) => set('plannedDate', e.target.value)} />
                {f.kind !== 'move' && <Field id='tf-ret' label='Expected return' type='date' value={f.returnDate} onChange={(e) => set('returnDate', e.target.value)} />}
            </div>
            <Field id='tf-transport' label='Transport and handling (optional)' value={f.transport} maxLength={300} onChange={(e) => set('transport', e.target.value)} />
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save draft</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

function TransferDetail({ r, code, onBack }: { r: Ref; code: string; onBack: () => void }) {
    const { data, error, loading, reload } = useLoad(() => call<Detail>('get', { code }), [code]);
    const [session, setSession] = useState<{ sessionId: string; expiresAt: string; leg: Leg } | null>(null);
    const [serr, setSerr] = useState('');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the transfer.'}</Alert>;
    const d = data, st = r.statuses[d.status] ?? [d.status, 'muted'];
    const legs = r.legs[d.kind] ?? [];
    const why = d.actions.find((a) => a.why)?.why;
    const scan = d.actions.find((a) => a.key === 'scan');
    const actions: DecisionAction[] = d.actions.filter((a) => a.key && a.key !== 'scan').map((a) => ({ key: a.key, label: a.label, override: a.override, variant: a.key === 'reject' || a.key === 'cancel' ? 'danger' : undefined,
        reason: a.key === 'reject' || a.key === 'cancel' ? 'required' : 'optional', confirm: a.key === 'reject' || a.key === 'cancel' ? undefined : a.key === 'release' ? 'The assets can leave this place on the planned date.' : a.key === 'accept' ? 'This place will receive and look after the assets.' : 'I checked the transfer and its value.' }));
    const openScan = async () => {
        setSerr('');
        try { setSession(await call('scan-session', { code })); } catch (e) { setSerr(e instanceof Error ? e.message : 'Could not open the scanner.'); }
    };
    return <div className='space-y-3'>
        <div className='flex items-center justify-between gap-2'><button type='button' onClick={onBack} className='min-h-11 text-sm text-soft'>← Transfers</button><SignedCopyButton kind='asset_transfer' id={d.code} label='Signed copy' /></div>
        <Panel title={`${d.code} · ${r.types[d.type] ?? d.type}`} note={`Requested by ${d.createdByName} · ${fmtDate(d.createdAt)} · planned ${d.plannedDate}${d.returnDate ? ` · back by ${d.returnDate}` : ''}`} action={<Badge tone={st[1]}>{st[0]}</Badge>}>
            <p className='flex flex-wrap items-center gap-2 text-sm text-ink'>{d.fromLabel}<ArrowRight aria-hidden className='h-4 w-4 text-muted' />{d.toLabel}{d.toLocationDetail ? ` (${d.toLocationDetail})` : ''}</p>
            <p className='whitespace-pre-line text-sm text-soft'>{d.note}</p>
            <dl className='grid grid-cols-2 gap-2 text-xs'>
                <div><dt className='text-muted'>Reason</dt><dd className='text-ink'>{r.lists.astTransferReasons?.find((x) => x.code === d.reason)?.label ?? d.reason}</dd></div>
                <div><dt className='text-muted'>Value moved</dt><dd className='text-ink'>{d.value === null ? 'Shown to AST.value.view' : money(d.value, r.currency)}{d.authority ? ' · chart of authority' : ''}</dd></div>
                {d.toCustodian && <div><dt className='text-muted'>New custodian</dt><dd className='text-ink'>{r.users.find((u) => u.id === d.toCustodian)?.name ?? d.toCustodian}</dd></div>}
                {d.transport && <div><dt className='text-muted'>Transport</dt><dd className='text-ink'>{d.transport}</dd></div>}
                {d.interEntity && <div className='col-span-2'><dt className='text-muted'>Between legal entities</dt><dd className='text-ink'>Finance records the inter-company transfer at the carrying amount.</dd></div>}
            </dl>
        </Panel>
        <Panel title='Approvals'>
            <ol className='space-y-1 text-xs text-ink'>
                <li>Release at the source: {d.release ? `${d.release.byName} · ${fmtDate(d.release.at)}` : 'waiting'}</li>
                {d.kind !== 'repair' && <li>Acceptance at the destination: {d.acceptance ? `${d.acceptance.byName} · ${fmtDate(d.acceptance.at)}` : 'waiting'}</li>}
                {d.approval?.steps?.map((x) => <li key={x.level}>{x.level} · {x.positionTitle}: {x.status === 'approved' ? `approved by ${x.byName}` : 'waiting'}</li>)}
            </ol>
        </Panel>
        {why && <p className='text-xs text-muted'>{why}</p>}
        {actions.length > 0 && <Decision actions={actions} run={async (key, body) => { await call('act', { code, action: key, ...body }); reload(); }} />}
        <Panel title='Chain of custody' note='Every asset is scanned at every handover, with its condition and a photo.'>
            <div className='overflow-x-auto'><table className='w-full text-xs'><thead><tr><th className='text-left font-normal text-muted'>Asset</th>{legs.map((l) => <th key={l.key} className='px-1 text-left font-normal text-muted'>{l.label}</th>)}</tr></thead>
                <tbody>{d.assets.map((a) => <tr key={a.tag} className='border-t border-line'><td className='py-1 pr-2 text-ink'><span className='font-mono'>{a.tag}</span> {a.name}{a.carrying !== null ? ` · ${money(a.carrying, r.currency, true)}` : ''}</td>
                    {legs.map((l) => { const s = d.scans?.[l.key]?.[a.tag]; return <td key={l.key} className='px-1 text-soft'>{s ? `${String(s.byName)} · ${String(s.at).slice(0, 10)} · grade ${String(s.grade)}` : '—'}</td>; })}</tr>)}</tbody></table></div>
        </Panel>
        {scan && d.leg && (!session || session.expiresAt < new Date().toISOString() ? <div className='space-y-2'>
            <Button testOverride={scan.override} onClick={openScan}>{d.leg.label}</Button>{serr && <Alert tone='error'>{serr}</Alert>}</div>
            : <ScanStep title={session.leg.label} gradeRequired onSubmit={async (p: ScanPayload) => {
                const x = await call<{ tag: string; done: number; total: number; status: string; relabel: boolean }>('scan', { sessionId: session.sessionId, raw: p.raw, format: p.format, method: p.method, photo: p.photo, geo: p.geo, grade: p.grade, note: p.note });
                if (x.status !== d.status) { setSession(null); reload(); }
                return `${x.tag} scanned (${x.done} of ${x.total})${x.relabel ? ' · label to replace' : ''}${x.status === 'completed' ? ' · transfer completed: the register now shows the new location; issue new labels.' : ''}`;
            }} />)}
        <Panel title='History'><ol className='max-h-64 space-y-1 overflow-y-auto overscroll-contain'>{[...d.history].reverse().map((h, i) => <li key={i} className={`text-xs text-soft ${h.override ? 'rounded p-1 ring-2 ring-blue-500' : ''}`}>{fmtDate(h.at)} · {h.byName} · {h.action}{h.note ? ` · ${h.note}` : ''}</li>)}</ol></Panel>
    </div>;
}
