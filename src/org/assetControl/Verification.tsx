import { useMemo, useState } from 'react';
import { Plus, Printer } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Screen, Segmented } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import MultiSelectField from '../../components/MultiSelectField';
import { Badge, Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { Decision, Panel, fmtDate, money, type DecisionAction } from '../astPlanning/common';
import { Tile } from '../prj/Dashboards';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { NoLabelStep, ScanStep, type ScanPayload } from './Scanner';
import LabelSheet from './LabelSheet';

// Asset Verification & Audit: count plans (ISO 19011 objective, scope, criteria, team and window), independent
// approval, frozen samples (ISA 530), restricted scanning by named counters, exception resolution by supervisors,
// the report and its approval (chart of authority when assets are missing), and the signed labels.

type Base = 'organization_home' | 'organization_admin';
type Tone = 'brand' | 'warn' | 'danger' | 'muted';
interface Ref { lists: Record<string, Array<{ code: string; label: string; description: string }>> & { loaded: boolean }; nodes: Array<{ id: string; parentId: string; level: string; code: string; name: string }>;
    users: Array<{ id: string; name: string }>; rights: { view: boolean; manage: boolean; approve: boolean; scan: boolean; label: boolean }; myUid: string; testMode: boolean; currency: string }
interface Row { code: string; title: string; type: string; status: string; start: string; end: string; counters: number; mine: string; summary: Record<string, number | null> }
interface Item { tag: string; name: string; className: string; location: string; custodian: string; status: string; expected: boolean; carrying: number | null; scan: Record<string, unknown>; resolution: null | { action: string; note: string; ref: string; byName: string; at: string } }
interface Detail {
    code: string; status: string; plan: Record<string, unknown> & { title: string; type: string; scopeNodes: string[]; counters: string[]; supervisors: string[]; start: string; end: string; blind: boolean; photo: string; geo: boolean; sampling: string; samplePct: number; objective: string };
    createdByName: string; report: Record<string, string>; closeApproval: { steps?: Array<Record<string, string>>; amount?: number }; items: Item[]; summary: Record<string, number | null>;
    events: Array<Record<string, unknown>>; role: { supervisor: boolean; counter: boolean; view: boolean; manage: boolean; approve: boolean; scan: boolean }; actions: Array<{ key: string; label: string; override: boolean }>;
    statuses: Record<string, [string, Tone]>; itemStatuses: Record<string, [string, Tone]>; blindForMe: boolean; financial: boolean; history: Array<Record<string, string>>;
}
const call = <T,>(p: string, b: Record<string, unknown> = {}) => callBackend<T>(`/api/org/ast/verify/${p}`, b);
type View = 'counts' | 'scan' | 'labels';

export default function AssetVerification({ base, selected }: { base: Base; selected?: string }) {
    const [view, setView] = useState<View>('counts');
    const ref = useLoad(() => call<Ref>('reference'), []);
    const list = useLoad(() => call<{ campaigns: Row[] }>('list'), []);
    const r = ref.data;
    const mine = (list.data?.campaigns ?? []).filter((c) => c.mine === 'counter' && c.status === 'in_progress');
    const tabs = <Segmented<View> label='Verification views' value={view} onChange={setView} options={[{ value: 'counts', label: 'Counts & audits', count: list.data?.campaigns.length }, { value: 'scan', label: 'Scan', count: mine.length }, { value: 'labels', label: 'Labels' }]} />;
    return <Screen title='Asset Verification & Audit' subtitle='ISO 55001 9.2 · ISO 19011 · ISA 530 sampling · signed QR and Code 128 labels' toolbar={tabs} bodyFlush={view !== 'scan'}>
        {ref.loading && !r ? <Spinner /> : ref.error || !r ? <Alert tone='error'>{ref.error || 'Could not load.'}</Alert>
            : view === 'counts' ? <Counts r={r} rows={list.data?.campaigns ?? []} reload={list.reload} selected={selected} base={base} />
            : view === 'scan' ? <ScanView r={r} counts={mine} />
            : <Labels />}
    </Screen>;
}

function StatusBadge({ s, map }: { s: string; map: Record<string, [string, Tone]> }) { const x = map[s] ?? [s, 'muted']; return <Badge tone={x[1]}>{x[0]}</Badge>; }

function Counts({ r, rows, reload, selected, base }: { r: Ref; rows: Row[]; reload: () => void; selected?: string; base: Base }) {
    const [mode, setMode] = useState<'list' | 'new' | string>(selected && /^VER_/.test(selected) ? selected : 'list');
    const cols = useMemo<Array<Column<Row>>>(() => [
        { key: 'code', label: 'Count', value: (x) => x.code, className: 'font-mono whitespace-nowrap' }, { key: 'title', label: 'Title', value: (x) => x.title },
        { key: 'status', label: 'Status', value: (x) => x.status.replace(/_/g, ' ') }, { key: 'type', label: 'Type', value: (x) => r.lists.astVerificationTypes?.find((t) => t.code === x.type)?.label ?? x.type },
        { key: 'start', label: 'From', type: 'date', value: (x) => x.start }, { key: 'end', label: 'To', type: 'date', value: (x) => x.end },
        { key: 'mine', label: 'My role', value: (x) => x.mine }, { key: 'existence', label: 'Existence %', type: 'number', value: (x) => x.summary?.existencePct ?? null },
        { key: 'missing', label: 'Missing', type: 'number', value: (x) => x.summary?.missing ?? null },
    ], [r]);
    if (mode === 'new') return <div className='h-full overflow-y-auto overscroll-contain p-3'><PlanForm r={r} onDone={(code) => { reload(); setMode(code); }} onCancel={() => setMode('list')} /></div>;
    if (mode !== 'list') return <div className='h-full overflow-y-auto overscroll-contain p-3'><CountDetail r={r} code={mode} onBack={() => { reload(); setMode('list'); navigate(`${base}/asset_verification`); }} /></div>;
    return <div className='flex h-full min-h-0 flex-col'>
        <RichTable id='ast.verify.counts' title='Counts and audits' fileName='MEMS_asset_counts' columns={cols} rows={rows} rowKey={(x) => x.code} height='h-full' onRowClick={(x) => setMode(x.code)}
            mobileRecordFields={['code', 'title', 'status', 'end']} empty='No counts yet.' actions={r.rights.manage || r.testMode ? <Button testOverride={!r.rights.manage} onClick={() => setMode('new')}><Plus className='h-4 w-4' />New count</Button> : null} />
    </div>;
}

function PlanForm({ r, onDone, onCancel }: { r: Ref; onDone: (code: string) => void; onCancel: () => void }) {
    const [p, setP] = useState<Record<string, unknown>>({ title: '', type: '', objective: '', scopeNodes: [], classes: [], criticality: [], sampling: 'all', samplePct: 20, blind: true, photo: 'every_scan', geo: true, start: new Date().toISOString().slice(0, 10), end: '', counters: [], supervisors: [] });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = (k: string, v: unknown) => setP((x) => ({ ...x, [k]: v }));
    const users = r.users.map((u) => ({ value: u.id, label: u.name, disabled: false }));
    const save = async () => {
        setError('');
        const miss = [!String(p.title).trim() && 'title', !p.type && 'type', String(p.objective).trim().length < 20 && 'objective (20+ characters)', !(p.scopeNodes as string[]).length && 'locations', !p.end && 'end date', !(p.counters as string[]).length && 'counters', !(p.supervisors as string[]).length && 'supervisors'].filter(Boolean);
        if (miss.length) return setError(`Still needed: ${miss.join(', ')}.`);
        if ((p.counters as string[]).some((u) => (p.supervisors as string[]).includes(u))) return setError('A supervisor cannot also count.');
        setBusy(true);
        try { const x = await call<{ code: string }>('save', { plan: { ...p, samplePct: Number(p.samplePct) } }); onDone(x.code); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        <Panel title='New count or audit' note='ISO 19011: objective, scope, criteria, team and timing. Approved independently before it starts.'>
            <Field id='vp-title' label='Title' value={String(p.title)} maxLength={120} onChange={(e) => set('title', e.target.value)} />
            <SelectField id='vp-type' label='Type' value={String(p.type)} onChange={(e) => set('type', e.target.value)}><option value=''>Choose…</option>{r.lists.astVerificationTypes?.map((t) => <option key={t.code} value={t.code}>{t.code} · {t.label}</option>)}</SelectField>
            <TextArea id='vp-obj' label='Objective and criteria' rows={3} maxLength={2000} value={String(p.objective)} onChange={(e) => set('objective', e.target.value)} />
            <MultiSelectField label='Locations in scope' required value={p.scopeNodes as string[]} onChange={(v) => set('scopeNodes', v)} options={r.nodes.map((n) => ({ value: n.id, label: `${n.code} · ${n.name} (${n.level.replace(/_/g, ' ')})`, disabled: false }))} />
            <MultiSelectField label='Criticality classes (optional, all when empty)' value={p.criticality as string[]} onChange={(v) => set('criticality', v)} options={['A', 'B', 'C', 'D', 'unrated'].map((c) => ({ value: c, label: c === 'unrated' ? 'Not rated' : `Class ${c}`, disabled: false }))} />
            <SelectField id='vp-sample' label='Which assets' value={String(p.sampling)} onChange={(e) => set('sampling', e.target.value)}>
                <option value='all'>Every asset in scope</option><option value='random'>Random sample (ISA 530)</option><option value='criticality'>Every class A and B asset, plus a sample of the rest</option></SelectField>
            {p.sampling !== 'all' && <Field id='vp-pct' label='Sample %' type='number' inputMode='decimal' value={String(p.samplePct)} onChange={(e) => set('samplePct', e.target.value)} />}
            <div className='grid grid-cols-2 gap-2'>
                <Field id='vp-start' label='Counting from' type='date' value={String(p.start)} onChange={(e) => set('start', e.target.value)} />
                <Field id='vp-end' label='Counting to' type='date' value={String(p.end)} onChange={(e) => set('end', e.target.value)} />
            </div>
            <MultiSelectField label='Counters (scan)' required value={p.counters as string[]} onChange={(v) => set('counters', v)} options={users} hint='They need AST.verify.scan. They never verify assets in their own custody.' />
            <MultiSelectField label='Supervisors (resolve and report)' required value={p.supervisors as string[]} onChange={(v) => set('supervisors', v)} options={users} />
            <SelectField id='vp-photo' label='Photo' value={String(p.photo)} onChange={(e) => set('photo', e.target.value)}><option value='every_scan'>Every scan</option><option value='exceptions'>Exceptions only</option></SelectField>
            <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={p.blind === true} onChange={(e) => set('blind', e.target.checked)} />Blind count: counters do not see the expected list</label>
            <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={p.geo === true} onChange={(e) => set('geo', e.target.checked)} />Record the location of every scan</label>
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save plan</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

function CountDetail({ r, code, onBack }: { r: Ref; code: string; onBack: () => void }) {
    const { data, error, loading, reload } = useLoad(() => call<Detail>('get', { code }), [code]);
    const [item, setItem] = useState<Item | null>(null);
    const [report, setReport] = useState({ findings: '', conclusion: '' });
    const cols = useMemo<Array<Column<Item>>>(() => [
        { key: 'tag', label: 'Asset', value: (x) => x.tag, className: 'font-mono whitespace-nowrap' }, { key: 'name', label: 'Name', value: (x) => x.name },
        { key: 'status', label: 'Result', value: (x) => data?.itemStatuses[x.status]?.[0] ?? x.status }, { key: 'location', label: 'Register location', value: (x) => x.location },
        { key: 'at', label: 'Scanned at', value: (x) => String(x.scan.atNode ?? '') }, { key: 'by', label: 'By', value: (x) => String(x.scan.byName ?? '') },
        { key: 'when', label: 'When', type: 'date', value: (x) => String(x.scan.at ?? '').slice(0, 10) }, { key: 'resolution', label: 'Resolution', value: (x) => x.resolution ? `${x.resolution.action} ${x.resolution.note}` : '' },
        { key: 'carrying', label: 'Carrying amount', type: 'number', value: (x) => x.carrying, render: (x) => (x.carrying === null ? '—' : money(x.carrying, r.currency)), hidden: true },
        { key: 'className', label: 'Class', value: (x) => x.className, hidden: true },
    ], [data, r.currency]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the count.'}</Alert>;
    const d = data, s = d.summary;
    const actions: DecisionAction[] = d.actions.map((a) => ({ key: a.key, label: a.label, override: a.override, variant: ['return', 'return_report', 'cancel'].includes(a.key) ? (a.key === 'cancel' ? 'danger' : 'secondary') : undefined,
        reason: ['return', 'return_report', 'cancel'].includes(a.key) ? 'required' : undefined, confirm: ['return', 'return_report', 'cancel'].includes(a.key) ? undefined : a.key === 'start' ? 'The sample is frozen now and counting opens for the named counters.' : 'I confirm this step.',
        valid: a.key === 'report' ? () => (report.findings.trim().length < 30 || report.conclusion.trim().length < 20 ? 'Write the findings (30+) and the conclusion (20+).' : '') : undefined,
        extraValue: a.key === 'report' ? () => report : undefined }));
    return <div className='space-y-3'>
        <button type='button' onClick={onBack} className='min-h-11 text-sm text-soft'>← Counts and audits</button>
        <Panel title={`${d.code} · ${d.plan.title}`} note={`${d.plan.start} to ${d.plan.end} · ${d.plan.counters.length} counters · ${d.plan.blind ? 'blind' : 'open'} count · planned by ${d.createdByName}`} action={<StatusBadge s={d.status} map={d.statuses} />}>
            <p className='whitespace-pre-line text-sm text-soft'>{String(d.plan.objective)}</p>
        </Panel>
        {d.blindForMe ? <Alert tone='info'>Blind count: you see only the assets you scanned.</Alert> : <div className='grid grid-cols-2 gap-2 md:grid-cols-4'>
            <Tile label='Existence' value={s.existencePct === null ? '—' : `${s.existencePct}%`} sub={`${s.located} of ${s.expected} seen`} rating={s.existencePct === null ? 'na' : (s.existencePct ?? 0) >= 98 ? 'good' : (s.existencePct ?? 0) >= 90 ? 'warn' : 'bad'} />
            <Tile label='Found as recorded' value={s.accuracyPct === null ? '—' : `${s.accuracyPct}%`} sub={`${s.found} assets`} rating={s.accuracyPct === null ? 'na' : (s.accuracyPct ?? 0) >= 95 ? 'good' : 'warn'} />
            <Tile label='Exceptions' value={String(s.exceptions)} sub={`${s.unresolved} unresolved · ${s.elsewhere} elsewhere · ${s.noLabel} no label · ${s.unexpected} unexpected`} rating={s.unresolved ? 'warn' : 'good'} />
            <Tile label='Missing' value={String(s.missing)} sub={d.financial ? money(s.missingValue ?? 0, r.currency) : `${s.pending} not yet found`} rating={s.missing ? 'bad' : 'good'} />
        </div>}
        {d.status === 'counted' && (d.role.supervisor || d.role.manage) && <Panel title='Report' note='Every exception must be resolved first.'>
            <TextArea id='vr-f' label='Findings' rows={4} maxLength={5000} value={report.findings} onChange={(e) => setReport((x) => ({ ...x, findings: e.target.value }))} />
            <TextArea id='vr-c' label='Conclusion and actions' rows={3} maxLength={2000} value={report.conclusion} onChange={(e) => setReport((x) => ({ ...x, conclusion: e.target.value }))} />
        </Panel>}
        {d.report.findings && <Panel title='Report' note={`${d.report.byName} · ${fmtDate(d.report.at)}`}><p className='whitespace-pre-line text-sm text-ink'>{d.report.findings}</p><p className='whitespace-pre-line text-sm font-semibold text-ink'>{d.report.conclusion}</p></Panel>}
        {d.closeApproval?.steps?.length ? <Panel title='Chart of authority' note={`Missing assets ${money(d.closeApproval.amount ?? 0, r.currency)}`}>
            <ul className='space-y-1 text-xs'>{d.closeApproval.steps.map((x) => <li key={x.level} className='text-ink'>{x.level} · {x.positionTitle}: {x.status === 'approved' ? `approved by ${x.byName}` : 'waiting'}</li>)}</ul></Panel> : null}
        {actions.length > 0 && <Decision actions={actions} run={async (key, body) => { await call('act', { code, action: key, ...body }); reload(); }} />}
        {item && <ItemPanel r={r} d={d} item={item} onClose={() => setItem(null)} onDone={() => { setItem(null); reload(); }} />}
        <div className='h-[60dvh]'><RichTable id='ast.verify.items' title='Assets on this count' fileName={`MEMS_${code}_items`} columns={cols} rows={d.items} rowKey={(x) => x.tag} height='h-full' onRowClick={setItem} mobileRecordFields={['tag', 'name', 'status', 'by']} empty='Nothing yet.' /></div>
        {d.events.length > 0 && <Panel title='Scan log (security)' note='Every scan attempt, accepted or refused'>
            <ul className='max-h-64 space-y-1 overflow-y-auto overscroll-contain text-xs'>{d.events.map((e, i) => <li key={i} className={e.result === 'accepted' ? 'text-soft' : 'text-danger'}>{fmtDate(String(e.at))} · {String(e.byName)} · {String(e.tag)} · {String(e.result).replace(/_/g, ' ')}{e.result !== 'accepted' ? ` · ${String(e.detail)}` : ''}</li>)}</ul></Panel>}
    </div>;
}

function ItemPanel({ r, d, item, onClose, onDone }: { r: Ref; d: Detail; item: Item; onClose: () => void; onDone: () => void }) {
    const [res, setRes] = useState({ resolution: '', reason: '', ref: '' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const photos = useLoad(() => (d.role.supervisor || d.role.manage || d.role.approve ? call<{ photos: Array<{ id: string; url: string; kind: string; at: string }> }>('photos', { code: d.code, tag: item.tag }) : Promise.resolve({ photos: [] })), [item.tag]);
    const canResolve = (d.role.supervisor || d.role.manage) && ['in_progress', 'counted'].includes(d.status) && ['found_elsewhere', 'found_no_label', 'condition', 'unexpected', 'missing'].includes(item.status) && !item.resolution;
    const save = async () => {
        setError('');
        if (!res.resolution || res.reason.trim().length < 10) return setError('Choose the resolution and explain it (10+ characters).');
        setBusy(true);
        try { await call('resolve', { code: d.code, tag: item.tag, ...res }); onDone(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return <Panel title={`${item.tag} · ${item.name}`} note={d.itemStatuses[item.status]?.[0]} action={<Button variant='secondary' onClick={onClose}>Close</Button>}>
        <dl className='grid grid-cols-2 gap-2 text-xs'>
            <div><dt className='text-muted'>Register location</dt><dd className='text-ink'>{item.location}</dd></div>
            <div><dt className='text-muted'>Scanned at</dt><dd className='text-ink'>{String(item.scan.atNode ?? '—')}</dd></div>
            <div><dt className='text-muted'>By</dt><dd className={`text-ink ${item.scan.override ? 'rounded ring-2 ring-blue-500' : ''}`}>{String(item.scan.byName ?? '—')} · {fmtDate(String(item.scan.at ?? ''))}</dd></div>
            <div><dt className='text-muted'>Label</dt><dd className='text-ink'>{item.scan.labelVersion ? `v${String(item.scan.labelVersion)}${item.scan.labelStale ? ' (to replace)' : ''}` : String(item.scan.method ?? '—')}</dd></div>
            {item.scan.geo ? <div className='col-span-2'><dt className='text-muted'>Position</dt><dd className='text-ink'>{(item.scan.geo as { lat: number }).lat.toFixed(5)}, {(item.scan.geo as { lng: number }).lng.toFixed(5)} (±{Math.round((item.scan.geo as { acc: number }).acc)} m)</dd></div> : null}
            {item.scan.note ? <div className='col-span-2'><dt className='text-muted'>Note</dt><dd className='text-ink'>{String(item.scan.note)}</dd></div> : null}
        </dl>
        {photos.data?.photos.length ? <div className='flex gap-2 overflow-x-auto pb-1'>{photos.data.photos.map((p) => <img key={p.id} src={p.url} alt={`${item.tag} ${p.kind} photo`} className='h-32 w-32 shrink-0 rounded-lg border border-line object-cover' />)}</div> : null}
        {item.resolution && <p className='text-sm text-ink'>Resolved {item.resolution.action}: {item.resolution.note}{item.resolution.ref ? ` (${item.resolution.ref})` : ''} · {item.resolution.byName}</p>}
        {canResolve && <div className='space-y-2'>
            <SelectField id='vi-res' label='Resolution' value={res.resolution} onChange={(e) => setRes((x) => ({ ...x, resolution: e.target.value }))}><option value=''>Choose…</option>{r.lists.astVarianceResolutions?.map((t) => <option key={t.code} value={t.code}>{t.code} · {t.label}</option>)}</SelectField>
            <TextArea id='vi-note' label='Explanation and evidence' rows={2} maxLength={1000} value={res.reason} onChange={(e) => setRes((x) => ({ ...x, reason: e.target.value }))} />
            {['AVX-003', 'AVX-007'].includes(res.resolution) && <Field id='vi-ref' label='Transfer, disposal or impairment record number' value={res.ref} onChange={(e) => setRes((x) => ({ ...x, ref: e.target.value }))} />}
            {error && <Alert tone='error'>{error}</Alert>}
            <Button busy={busy} onClick={save}>Resolve</Button>
        </div>}
        <Button variant='secondary' onClick={() => navigate(`organization_home/assets/${item.tag}/dashboard`)}>Open the asset</Button>
    </Panel>;
}

function ScanView({ r, counts }: { r: Ref; counts: Row[] }) {
    const [code, setCode] = useState(counts[0]?.code ?? '');
    const [atNodeId, setAt] = useState('');
    const [session, setSession] = useState<{ sessionId: string; expiresAt: string; photo: string; geo: boolean } | null>(null);
    const [log, setLog] = useState<string[]>([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    if (!counts.length) return <Alert tone='info'>{r.rights.scan ? 'You are not a counter on a count that is open now.' : 'Scanning needs AST.verify.scan and a place as a counter on an open count.'}</Alert>;
    const open = async () => {
        setError(''); setBusy(true);
        try { setSession(await call('scan-session', { code, atNodeId })); setLog([]); } catch (e) { setError(e instanceof Error ? e.message : 'Could not open the scanner.'); } finally { setBusy(false); }
    };
    const expired = session && session.expiresAt < new Date().toISOString();
    return <div className='space-y-3'>
        {!session || expired ? <Panel title='Start scanning' note='Choose the count and where you are. The session lasts 20 minutes.'>
            <SelectField id='sv-count' label='Count' value={code} onChange={(e) => setCode(e.target.value)}>{counts.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.title}</option>)}</SelectField>
            <SelectField id='sv-at' label='Where you are counting' value={atNodeId} onChange={(e) => setAt(e.target.value)}><option value=''>Choose…</option>{r.nodes.map((n) => <option key={n.id} value={n.id}>{n.code} · {n.name}</option>)}</SelectField>
            {expired && <Alert tone='warn'>The session expired. Open a new one.</Alert>}
            {error && <Alert tone='error'>{error}</Alert>}
            <Button busy={busy} disabled={!code || !atNodeId} onClick={open}>Open the scanner</Button>
        </Panel> : <>
            <ScanStep title={`Scanning for ${code}`} geoRequired={session.geo} onSubmit={async (p: ScanPayload) => {
                const x = await call<{ tag: string; name: string; label: string; relabel: boolean; location: string }>('scan', { sessionId: session.sessionId, raw: p.raw, format: p.format, method: p.method, photo: p.photo, geo: p.geo, grade: p.grade, note: p.note });
                const msg = `${x.tag} · ${x.name}: ${x.label}${x.relabel ? ' · label to replace' : ''}`;
                setLog((l) => [msg, ...l].slice(0, 50));
                return msg;
            }} />
            <NoLabelStep onSubmit={async (tag, note, photo) => { await call('no-label', { sessionId: session.sessionId, tag, reason: note, photo }); setLog((l) => [`${tag}: found without a readable label`, ...l]); }} />
            <Button variant='secondary' onClick={() => setSession(null)}>End the session</Button>
            {log.length > 0 && <Panel title='This session'><ul className='space-y-1 text-xs text-ink'>{log.map((x, i) => <li key={i}>{x}</li>)}</ul></Panel>}
        </>}
    </div>;
}

interface LabelRow { tag: string; name: string; className: string; location: string; version: number; issuedAt: string; issuedByName: string; state: 'none' | 'current' | 'replace'; staleReason: string; printed: number }
function Labels() {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ rows: LabelRow[]; canIssue: boolean; lists: Array<{ code: string; label: string }> }>('/api/org/ast/labels/status'), []);
    const [picked, setPicked] = useState<string[]>([]);
    const [form, setForm] = useState({ reason: '', symbology: 'both', note: '', ok: false });
    const [sheet, setSheet] = useState<Array<{ tag: string; version: number; svg: string }> | null>(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const cols = useMemo<Array<Column<LabelRow>>>(() => [
        { key: 'pick', label: 'Select', value: (x) => (picked.includes(x.tag) ? 'yes' : ''), render: (x) => <input type='checkbox' aria-label={`Select ${x.tag}`} className='h-5 w-5' checked={picked.includes(x.tag)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, x.tag].slice(0, 60) : p.filter((t) => t !== x.tag)))} /> },
        { key: 'tag', label: 'Asset', value: (x) => x.tag, className: 'font-mono whitespace-nowrap' }, { key: 'name', label: 'Name', value: (x) => x.name },
        { key: 'state', label: 'Label', value: (x) => (x.state === 'none' ? 'None' : x.state === 'replace' ? 'Replace' : 'Current'), render: (x) => <Badge tone={x.state === 'current' ? 'brand' : x.state === 'replace' ? 'warn' : 'muted'}>{x.state === 'none' ? 'None' : x.state === 'replace' ? 'Replace' : `v${x.version}`}</Badge> },
        { key: 'location', label: 'Location', value: (x) => x.location }, { key: 'issuedAt', label: 'Issued', type: 'date', value: (x) => x.issuedAt.slice(0, 10) },
        { key: 'issuedByName', label: 'Issued by', value: (x) => x.issuedByName, hidden: true }, { key: 'printed', label: 'Printed', type: 'number', value: (x) => x.printed, hidden: true },
        { key: 'staleReason', label: 'Why replace', value: (x) => x.staleReason, hidden: true },
    ], [picked]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the labels.'}</Alert>;
    const run = async (reprint: boolean) => {
        setErr('');
        if (!picked.length) return setErr('Select the assets.');
        if (!reprint && !form.reason) return setErr('Choose why the labels are issued.');
        if (!form.ok) return setErr(reprint ? 'Tick the confirmation.' : 'Tick the confirmation: the old labels stop scanning.');
        setBusy(true);
        try { const x = await callBackend<{ labels: Array<{ tag: string; version: number; svg: string }> }>('/api/org/ast/labels/issue', { tags: picked, reason: form.reason, note: form.note, symbology: form.symbology, reprint, confirmed: true }); setSheet(x.labels); setPicked([]); setForm((f) => ({ ...f, ok: false })); reload(); }
        catch (e) { setErr(e instanceof Error ? e.message : 'Could not issue.'); } finally { setBusy(false); }
    };
    if (sheet) return <LabelSheet labels={sheet} onClose={() => setSheet(null)} />;
    return <div className='flex h-full min-h-0 flex-col gap-2 p-2'>
        {data.canIssue && <details className='shrink-0 rounded-xl border border-line bg-panel p-3'>
            <summary className='min-h-11 cursor-pointer text-sm font-semibold text-ink'><Printer aria-hidden className='mr-1 inline h-4 w-4' />Issue or reprint labels ({picked.length} selected)</summary>
            <div className='mt-2 space-y-2'>
                <SelectField id='lb-reason' label='Why (new labels)' value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}><option value=''>Choose…</option>{data.lists.map((l) => <option key={l.code} value={l.code}>{l.code} · {l.label}</option>)}</SelectField>
                <SelectField id='lb-sym' label='Symbols' value={form.symbology} onChange={(e) => setForm((f) => ({ ...f, symbology: e.target.value }))}><option value='both'>QR code and barcode</option><option value='qr'>QR code only</option><option value='code128'>Barcode (Code 128) only</option></SelectField>
                <Field id='lb-note' label='Note (optional)' value={form.note} maxLength={300} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
                <label className='flex items-start gap-2 text-sm text-ink'><input type='checkbox' className='mt-1' checked={form.ok} onChange={(e) => setForm((f) => ({ ...f, ok: e.target.checked }))} />A new label replaces the old one, which stops scanning. A reprint copies the current label of an asset that has not moved.</label>
                {err && <Alert tone='error'>{err}</Alert>}
                <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={() => run(false)}>Issue new labels</Button><Button variant='secondary' busy={busy} onClick={() => run(true)}>Reprint</Button></div>
            </div>
        </details>}
        {!data.canIssue && <p className='shrink-0 text-xs text-muted'>Labels are issued and printed by holders of AST.label.issue.</p>}
        <div className='min-h-0 flex-1'><RichTable id='ast.labels' title='Asset labels' fileName='MEMS_asset_labels' columns={cols} rows={data.rows} rowKey={(x) => x.tag} height='h-full' mobileRecordFields={['tag', 'name', 'state', 'pick']} empty='No assets in scope.' /></div>
    </div>;
}
