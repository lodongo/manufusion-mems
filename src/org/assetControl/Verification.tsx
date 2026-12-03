import { useMemo, useState } from 'react';
import { Plus, ScanLine } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Screen, Segmented } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import MultiSelectField from '../../components/MultiSelectField';
import { Badge, Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { Decision, Panel, fmtDate, money, type DecisionAction } from '../astPlanning/common';
import { Tile } from '../prj/Dashboards';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { NoLabelStep, PhotoButton, ScanStep, type ScanPayload } from './Scanner';
import CountSheet, { type SheetData } from './CountSheet';
import { ConfigView, LabelsView, StatsView } from './VerificationSetup';

// Asset Verification & Audit, built like the stock take: configurations → sessions (plan, independent approval, start
// freezes the sample) → count documents per location with 1–3 independent sheets (print, confirm printed, scan, submit
// the signed sheet) → accept by a supervisor who did not count (recount, post, or the chart of authority when assets are
// not seen and are provided for) → the session closes by itself. Labels: issue, install and scan back (asset validation).

type Base = 'organization_home' | 'organization_admin';
type Tone = 'brand' | 'warn' | 'danger' | 'muted';
export interface Ref {
    lists: Record<string, Array<{ code: string; label: string; description: string }>> & { loaded: boolean };
    nodes: Array<{ id: string; parentId: string; level: string; code: string; name: string }>;
    users: Array<{ id: string; name: string; superAdmin: boolean }>;
    rights: { view: boolean; manage: boolean; approve: boolean; scan: boolean; label: boolean; install: boolean; value: boolean };
    myUid: string; superAdmin: boolean; testMode: boolean; currency: string;
    statuses: Record<string, [string, Tone]>; docStatuses: Record<string, [string, Tone]>; itemStatuses: Record<string, [string, Tone]>;
}
interface SessionRow { code: string; title: string; type: string; config: string; configName: string; status: string; start: string; end: string; counters: number; mine: string; docs: number; openDocs: number; summary: Record<string, number | null>; mySheets: Array<{ doc: string; sheet: string; location: string }> }
interface Plan { title: string; type: string; config: string; configName: string; scopeNodes: string[]; counters: string[]; supervisors: string[]; start: string; end: string; blind: boolean; photo: string; geo: boolean; sampling: string; samplePct: number; objective: string; sheets: number; assetsPerDoc: number; docsCreation: string }
interface DocRow { code: string; status: string; location: string; recountOf: string; assets: number; sheets: Array<{ key: string; counterName: string; status: string; mine: boolean }>; missing: number | null; missingValue: number | null; exceptions: number | null; printCount: number }
interface SessionDetail {
    code: string; status: string; plan: Plan; createdByName: string; createdAt: string; history: Array<Record<string, string>>; legacy: boolean; summary: Record<string, number | null> | null; financial: boolean;
    unassigned: number; unvalidated: number; blindForMe: boolean; docs: DocRow[]; role: { supervisor: boolean; counter: boolean; dual: boolean; manage: boolean; approve: boolean }; actions: Array<{ key: string; label: string; override: boolean }>;
}
type Scan = Record<string, unknown>;
interface Item { tag: string; name: string; className: string; location: string; status: string; expected: boolean; onOtherDoc: string; carrying: number | null; scans: Record<string, Scan>; resolution: null | { action: string; note: string; ref: string; byName: string; override?: boolean }; custodian: string }
interface DocDetail {
    code: string; session: string; sessionTitle: string; sessionStatus: string; status: string; location: string; recountOf: string; recountDoc: string;
    sheets: Array<{ key: string; counterName: string; status: string; submittedAt: string; mine: boolean; scanned: number }>; plan: { blind: boolean; photo: string; geo: boolean; start: string; end: string };
    items: Item[]; summary: Record<string, number | null> | null; approval: { steps?: Array<Record<string, string>>; amount?: number }; acceptedByName: string; postResult: Record<string, number>; postError: string;
    events: Array<Record<string, unknown>>; financial: boolean; blindForMe: boolean; role: { supervisor: boolean; counter: boolean; dual: boolean; manage: boolean; approve: boolean };
    actions: Array<{ key: string; label: string; override: boolean; why?: string }>; history: Array<Record<string, string | boolean>>; printCount: number;
}
export const call = <T,>(p: string, b: Record<string, unknown> = {}) => callBackend<T>(`/api/org/ast/verify/${p}`, b);
const isDoc = (c?: string) => !!c && /^VER_\d{4}_\d{6}_D\d{3}(R\d+)?$/.test(c);
const sessionOf = (doc: string) => doc.replace(/_D\d{3}(R\d+)?$/, '');
type View = 'sessions' | 'scan' | 'labels' | 'stats' | 'config';
const OVERRIDE = 'rounded-lg ring-2 ring-blue-500';

export function StatusBadge({ s, map }: { s: string; map: Record<string, [string, Tone]> }) { const x = map[s] ?? [s.replace(/_/g, ' '), 'muted']; return <Badge tone={x[1]}>{x[0]}</Badge>; }

export default function AssetVerification({ base, selected }: { base: Base; selected?: string }) {
    const [view, setView] = useState<View>('sessions');
    const ref = useLoad(() => call<Ref>('reference'), []);
    const list = useLoad(() => call<{ campaigns: SessionRow[] }>('list'), []);
    const r = ref.data;
    const sheets = (list.data?.campaigns ?? []).flatMap((c) => c.mySheets);
    const tabs = <Segmented<View> label='Verification views' value={view} onChange={setView} options={[{ value: 'sessions', label: 'Sessions', count: (list.data?.campaigns ?? []).filter((c) => !['closed', 'cancelled', 'rejected'].includes(c.status)).length },
        { value: 'scan', label: 'Scan', count: sheets.length }, { value: 'labels', label: 'Labels' }, { value: 'stats', label: 'Statistics' }, { value: 'config', label: 'Configuration' }]} />;
    return <Screen title='Asset Verification & Audit' subtitle='Counted like a stock take · ISO 55001 9.2 · ISO 19011 · ISA 530 · signed, installed labels' toolbar={tabs} bodyFlush>
        {ref.loading && !r ? <div className='p-3'><Spinner /></div> : ref.error || !r ? <div className='p-3'><Alert tone='error'>{ref.error || 'Could not load.'}</Alert></div>
            : view === 'sessions' ? <Sessions r={r} rows={list.data?.campaigns ?? []} reload={list.reload} selected={selected} base={base} />
            : view === 'scan' ? <div className='h-full overflow-y-auto overscroll-contain p-3'><ScanView r={r} sheets={sheets} reload={list.reload} /></div>
            : view === 'labels' ? <LabelsView r={r} />
            : view === 'stats' ? <StatsView r={r} />
            : <ConfigView r={r} onSession={(code) => { list.reload(); setView('sessions'); navigate(`${base}/asset_verification/${code}`); }} />}
    </Screen>;
}

function Sessions({ r, rows, reload, selected, base }: { r: Ref; rows: SessionRow[]; reload: () => void; selected?: string; base: Base }) {
    const [mode, setMode] = useState<string>(selected && /^VER_/.test(selected) ? selected : 'list');
    const [showClosed, setShowClosed] = useState(false);
    const go = (m: string) => { setMode(m); navigate(`${base}/asset_verification${m === 'list' || m === 'new' ? '' : `/${m}`}`); };
    const cols = useMemo<Array<Column<SessionRow>>>(() => [
        { key: 'code', label: 'Session', value: (x) => x.code, className: 'font-mono whitespace-nowrap' }, { key: 'title', label: 'Title', value: (x) => x.title },
        { key: 'status', label: 'Status', value: (x) => r.statuses[x.status]?.[0] ?? x.status }, { key: 'configName', label: 'Configuration', value: (x) => x.configName },
        { key: 'start', label: 'From', type: 'date', value: (x) => x.start }, { key: 'end', label: 'To', type: 'date', value: (x) => x.end },
        { key: 'mine', label: 'My role', value: (x) => x.mine }, { key: 'docs', label: 'Documents', type: 'number', value: (x) => x.docs }, { key: 'openDocs', label: 'Open documents', type: 'number', value: (x) => x.openDocs },
        { key: 'existence', label: 'Existence %', type: 'number', value: (x) => x.summary?.existencePct ?? null }, { key: 'missing', label: 'Provided for', type: 'number', value: (x) => x.summary?.missing ?? null, hidden: true },
    ], [r]);
    if (mode === 'new') return <div className='h-full overflow-y-auto overscroll-contain p-3'><SessionForm r={r} onDone={(code) => { reload(); go(code); }} onCancel={() => go('list')} /></div>;
    if (isDoc(mode)) return <div className='h-full overflow-y-auto overscroll-contain p-3'><DocView r={r} code={mode} onBack={() => { reload(); go(sessionOf(mode)); }} onOpen={go} /></div>;
    if (mode !== 'list') return <div className='h-full overflow-y-auto overscroll-contain p-3'><SessionView r={r} code={mode} onBack={() => { reload(); go('list'); }} onOpen={go} /></div>;
    const shown = rows.filter((x) => showClosed || !['closed', 'cancelled', 'rejected'].includes(x.status));
    return <div className='flex h-full min-h-0 flex-col'>
        <RichTable id='ast.verify.sessions' title='Count sessions' fileName='MEMS_asset_count_sessions' columns={cols} rows={shown} rowKey={(x) => x.code} height='h-full' onRowClick={(x) => go(x.code)}
            mobileRecordFields={['code', 'title', 'status', 'end']} empty='No sessions. Set up a configuration, then plan a session from it.'
            actions={<div className='flex items-center gap-2'>
                <label className='flex min-h-11 items-center gap-1 text-xs text-soft'><input type='checkbox' checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />Closed</label>
                {(r.rights.manage || r.testMode) && <Button testOverride={!r.rights.manage} onClick={() => go('new')}><Plus className='h-4 w-4' />New session</Button>}
            </div>} />
    </div>;
}

interface ConfigLite { code: string; name: string; active: boolean; counters: string[]; supervisors: string[]; durationDays: number; nextDue: string; sheets: number }
export function SessionForm({ r, onDone, onCancel, config }: { r: Ref; onDone: (code: string) => void; onCancel: () => void; config?: string }) {
    const cfgs = useLoad(() => call<{ configs: ConfigLite[] }>('configs'), []);
    const [f, setF] = useState({ config: config ?? '', start: new Date().toISOString().slice(0, 10), title: '', counters: [] as string[], supervisors: [] as string[] });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const active = (cfgs.data?.configs ?? []).filter((c) => c.active !== false);
    const pick = (code: string) => { const c = active.find((x) => x.code === code); setF((x) => ({ ...x, config: code, counters: c?.counters ?? [], supervisors: c?.supervisors ?? [], start: c?.nextDue && c.nextDue >= x.start ? c.nextDue : x.start })); };
    const users = r.users.map((u) => ({ value: u.id, label: `${u.name}${u.superAdmin ? ' (super administrator)' : ''}`, disabled: false }));
    const dual = f.counters.filter((u) => f.supervisors.includes(u));
    const save = async () => {
        setError('');
        if (!f.config) return setError('Choose the configuration.');
        if (!f.counters.length || !f.supervisors.length) return setError('Name the counters and the supervisors.');
        if (dual.some((u) => !r.users.find((x) => x.id === u)?.superAdmin)) return setError('Only the organization super administrator may be both a counter and a supervisor.');
        setBusy(true);
        try { const x = await call<{ code: string }>('save', f); onDone(x.code); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
    };
    const chosen = active.find((c) => c.code === f.config);
    return <div className='space-y-3'>
        <Panel title='New count session' note='Planned from a configuration and approved by someone else before it starts.'>
            {cfgs.loading && !cfgs.data ? <Spinner /> : !active.length ? <Alert tone='info'>Set up a configuration first (Configuration tab).</Alert> : null}
            <SelectField id='vs-cfg' label='Configuration' value={f.config} onChange={(e) => pick(e.target.value)}><option value=''>Choose…</option>{active.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.name}{c.nextDue ? ` (due ${c.nextDue})` : ''}</option>)}</SelectField>
            <Field id='vs-start' label={`Start${chosen ? ` (runs ${chosen.durationDays} day${chosen.durationDays === 1 ? '' : 's'})` : ''}`} type='date' value={f.start} onChange={(e) => setF((x) => ({ ...x, start: e.target.value }))} />
            <Field id='vs-title' label='Title (optional: configuration name and date)' value={f.title} maxLength={140} onChange={(e) => setF((x) => ({ ...x, title: e.target.value }))} />
            <MultiSelectField label='Counters' required value={f.counters} onChange={(v) => setF((x) => ({ ...x, counters: v }))} options={users} hint={chosen ? `Each of the ${chosen.sheets} sheets of a document is counted by a different person.` : undefined} />
            <MultiSelectField label='Supervisors' required value={f.supervisors} onChange={(v) => setF((x) => ({ ...x, supervisors: v }))} options={users} />
            {dual.length > 0 && <div className={`p-2 text-xs text-ink ${OVERRIDE}`}>The super administrator is counter and supervisor of this session. Allowed, recorded as a security event and shown with a blue border.</div>}
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save session</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

function SessionView({ r, code, onBack, onOpen }: { r: Ref; code: string; onBack: () => void; onOpen: (m: string) => void }) {
    const { data, error, loading, reload } = useLoad(() => call<SessionDetail>('get', { code }), [code]);
    const [ack, setAck] = useState(false);
    const [closed, setClosed] = useState(false);
    const cols = useMemo<Array<Column<DocRow>>>(() => [
        { key: 'code', label: 'Document', value: (x) => x.code, className: 'font-mono whitespace-nowrap' }, { key: 'status', label: 'Status', value: (x) => r.docStatuses[x.status]?.[0] ?? x.status },
        { key: 'location', label: 'Location', value: (x) => x.location }, { key: 'assets', label: 'Assets', type: 'number', value: (x) => x.assets },
        { key: 'sheets', label: 'Sheets', value: (x) => x.sheets.map((s) => `${s.key} ${s.counterName}${s.status === 'submitted' ? ' ✓' : ''}`).join(' · ') },
        { key: 'exceptions', label: 'Exceptions', type: 'number', value: (x) => x.exceptions }, { key: 'missing', label: 'Not seen', type: 'number', value: (x) => x.missing },
        { key: 'missingValue', label: 'To provide for', type: 'number', value: (x) => x.missingValue, render: (x) => (x.missingValue === null ? '—' : money(x.missingValue, r.currency)), hidden: true },
        { key: 'recountOf', label: 'Recount of', value: (x) => x.recountOf, hidden: true }, { key: 'printCount', label: 'Prints', type: 'number', value: (x) => x.printCount, hidden: true },
    ], [r]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the session.'}</Alert>;
    const d = data, s = d.summary, p = d.plan;
    const name = (u: string) => r.users.find((x) => x.id === u)?.name ?? u;
    const dual = p.counters.filter((u) => p.supervisors.includes(u));
    const actions: DecisionAction[] = d.actions.map((a) => ({ key: a.key, label: a.label, override: a.override, variant: a.key === 'cancel' ? 'danger' : a.key === 'return' ? 'secondary' : undefined,
        reason: ['return', 'cancel'].includes(a.key) ? 'required' : undefined,
        confirm: ['return', 'cancel'].includes(a.key) ? undefined : a.key === 'start' ? 'The sample is frozen now; the count documents are created and counting opens for the named counters.' : 'I confirm this step.',
        extra: a.key === 'start' && d.unvalidated ? <label className='flex items-start gap-2 text-sm text-ink'><input type='checkbox' className='mt-1' checked={ack} onChange={(e) => setAck(e.target.checked)} />{d.unvalidated} assets in scope have no installed, scanned-back label. They cannot be scanned; any not counted are provided for as not existing. Start anyway.</label> : undefined,
        valid: a.key === 'start' && d.unvalidated ? () => (ack ? '' : 'Tick that you start with assets whose labels are not installed.') : undefined,
        extraValue: a.key === 'start' ? () => ({ ackUnvalidated: ack }) : undefined }));
    const docs = d.docs.filter((x) => closed || !['posted', 'recounted', 'cancelled'].includes(x.status));
    return <div className='space-y-3'>
        <button type='button' onClick={onBack} className='min-h-11 text-sm text-soft'>← Sessions</button>
        <Panel title={`${d.code} · ${p.title}`} note={`${p.configName || 'Earlier format'} · ${p.start} to ${p.end} · ${p.sheets ?? 1} sheet${(p.sheets ?? 1) === 1 ? '' : 's'} per document · ${p.blind ? 'blind' : 'open'} count · planned by ${d.createdByName}`} action={<StatusBadge s={d.status} map={r.statuses} />}>
            <p className='whitespace-pre-line text-sm text-soft'>{p.objective}</p>
            <dl className='grid grid-cols-1 gap-2 text-xs sm:grid-cols-2'>
                <div><dt className='text-muted'>Counters</dt><dd className='text-ink'>{p.counters.map((u) => <span key={u} className={`mr-1 inline-block px-1 ${dual.includes(u) ? OVERRIDE : ''}`}>{name(u)}</span>)}</dd></div>
                <div><dt className='text-muted'>Supervisors</dt><dd className='text-ink'>{p.supervisors.map((u) => <span key={u} className={`mr-1 inline-block px-1 ${dual.includes(u) ? OVERRIDE : ''}`}>{name(u)}</span>)}</dd></div>
            </dl>
            {dual.length > 0 && <p className='text-xs text-soft'>Blue: the super administrator is counter and supervisor (allowed, audited).</p>}
        </Panel>
        {d.legacy && <Alert tone='info'>This count was made in the earlier format; it stays readable here.</Alert>}
        {d.status === 'approved' && d.unvalidated > 0 && <Alert tone='warn'>{d.unvalidated} assets in scope have no installed, scanned-back label. Install and validate them (Labels) before counting starts, or they cannot be scanned.</Alert>}
        {d.unassigned > 0 && d.status === 'in_progress' && <Alert tone='info'>{d.unassigned} assets of the sample are not on a document yet.</Alert>}
        {d.blindForMe ? <Alert tone='info'>Blind count: you see your own sheets only.</Alert> : s && <div className='grid grid-cols-2 gap-2 md:grid-cols-4'>
            <Tile label='Existence' value={s.existencePct === null ? '—' : `${s.existencePct}%`} sub={`${s.located} of ${s.expected} seen`} rating={s.existencePct === null ? 'na' : (s.existencePct ?? 0) >= 98 ? 'good' : (s.existencePct ?? 0) >= 90 ? 'warn' : 'bad'} />
            <Tile label='Found as recorded' value={s.accuracyPct === null ? '—' : `${s.accuracyPct}%`} sub={`${s.found} assets`} rating={s.accuracyPct === null ? 'na' : (s.accuracyPct ?? 0) >= 95 ? 'good' : 'warn'} />
            <Tile label='Exceptions' value={String(s.exceptions)} sub={`${s.unresolved} unresolved · ${s.recount} to recount`} rating={s.unresolved ? 'warn' : 'good'} />
            <Tile label='Not seen: provided for' value={String(s.missing)} sub={d.financial ? money(s.missingValue ?? 0, r.currency) : `${s.pending} not counted yet`} rating={s.missing ? 'bad' : 'good'} />
        </div>}
        {actions.length > 0 && <Decision actions={actions} run={async (key, body) => { await call('act', { code, action: key, ...body }); reload(); }} />}
        {d.docs.length > 0 && <div className='h-[60dvh]'><RichTable id='ast.verify.docs' title='Count documents' fileName={`MEMS_${code}_documents`} columns={cols} rows={docs} rowKey={(x) => x.code} height='h-full' onRowClick={(x) => onOpen(x.code)}
            mobileRecordFields={['code', 'location', 'status', 'sheets']} empty='Every document is closed.' actions={<label className='flex min-h-11 items-center gap-1 text-xs text-soft'><input type='checkbox' checked={closed} onChange={(e) => setClosed(e.target.checked)} />Show closed documents</label>} /></div>}
        <Panel title='History'><ol className='max-h-64 space-y-1 overflow-y-auto overscroll-contain'>{[...d.history].reverse().map((h, i) => <li key={i} className={`text-xs text-soft ${String(h.override) === 'true' ? `${OVERRIDE} p-1` : ''}`}>{fmtDate(h.at)} · {h.byName} · {h.action}{h.note ? ` · ${h.note}` : ''}</li>)}</ol></Panel>
    </div>;
}

function DocView({ r, code, onBack, onOpen }: { r: Ref; code: string; onBack: () => void; onOpen: (m: string) => void }) {
    const { data, error, loading, reload } = useLoad(() => call<DocDetail>('doc', { code }), [code]);
    const [item, setItem] = useState<Item | null>(null);
    const [recount, setRecount] = useState<string[]>([]);
    const [sheet, setSheet] = useState<SheetData | null>(null);
    const [scanning, setScanning] = useState('');
    const [submitting, setSubmitting] = useState('');
    const [perr, setPerr] = useState('');
    const canAccept = !!data?.actions.some((a) => a.key === 'accept');
    const cols = useMemo<Array<Column<Item>>>(() => {
        const keys = data?.sheets.map((s) => s.key) ?? [];
        return [
            ...(canAccept ? [{ key: 'pick', label: 'Recount', value: (x: Item) => (recount.includes(x.tag) || x.status === 'recount' ? 'yes' : ''), render: (x: Item) => x.expected ? <input type='checkbox' aria-label={`Recount ${x.tag}`} className='h-5 w-5' disabled={x.status === 'recount'} checked={x.status === 'recount' || recount.includes(x.tag)} onChange={(e) => setRecount((p) => (e.target.checked ? [...p, x.tag] : p.filter((t) => t !== x.tag)))} /> : null } as Column<Item>] : []),
            { key: 'tag', label: 'Asset', value: (x) => x.tag, className: 'font-mono whitespace-nowrap' }, { key: 'name', label: 'Name', value: (x) => x.name },
            { key: 'status', label: 'Result', value: (x) => (x.onOtherDoc ? `Found here, on ${x.onOtherDoc}` : r.itemStatuses[x.status]?.[0] ?? x.status) },
            ...keys.map((k) => ({ key: `sheet${k}`, label: `Sheet ${k}`, value: (x: Item) => { const sc = x.scans[`${code}:${k}`]; return sc ? `${String(sc.result ?? '').replace(/_/g, ' ')} · ${String(sc.byName ?? '')}` : ''; } }) as Column<Item>),
            { key: 'resolution', label: 'Resolution', value: (x) => (x.resolution ? `${x.resolution.action} ${x.resolution.note}` : '') },
            { key: 'location', label: 'Register location', value: (x) => x.location, hidden: true }, { key: 'className', label: 'Class', value: (x) => x.className, hidden: true },
            { key: 'carrying', label: 'Carrying amount', type: 'number', value: (x) => x.carrying, render: (x) => (x.carrying === null ? '—' : money(x.carrying, r.currency)), hidden: true },
        ];
    }, [data, recount, canAccept, code, r]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the document.'}</Alert>;
    const d = data, s = d.summary;
    const mustRecount = d.items.filter((i) => i.status === 'recount').length;
    const print = async () => { setPerr(''); try { const x = await call<{ sheet: SheetData }>('doc-act', { code, action: 'print' }); setSheet(x.sheet); reload(); } catch (e) { setPerr(e instanceof Error ? e.message : 'Could not print.'); } };
    const actions: DecisionAction[] = d.actions.filter((a) => a.key && a.key !== 'print' && !a.key.startsWith('submit_sheet')).map((a) => ({ key: a.key, label: a.label, override: a.override,
        variant: a.key === 'return' ? 'secondary' : a.key === 'full_recount' ? 'secondary' : undefined,
        reason: a.key === 'return' || a.key === 'full_recount' ? 'required' : a.key === 'accept' ? 'optional' : undefined,
        confirm: a.key === 'return' || a.key === 'full_recount' ? undefined : a.key === 'confirm_printed' ? 'The sheets are printed and handed to the counters: counting opens.'
            : a.key === 'accept' ? `Lines to recount go to a recount document; the rest is posted${(s?.missing ?? 0) > 0 ? ': assets not seen are provided for at their carrying amount, through the chart of authority' : ''}.`
            : a.key === 'approve_step' ? 'I approve the provision for the assets not seen.' : 'I confirm this step.',
        extra: a.key === 'accept' ? <p className='text-xs text-soft'>{mustRecount} line{mustRecount === 1 ? '' : 's'} must be recounted (sheets disagree); {recount.length} picked for recount in the table.</p> : undefined,
        extraValue: a.key === 'accept' ? () => ({ recount }) : undefined }));
    const blocked = d.actions.find((a) => !a.key && a.why);
    const mySheet = d.status === 'counting' ? d.sheets.find((x) => x.mine && x.status === 'open') : undefined;
    const submitKeys = d.actions.filter((a) => a.key.startsWith('submit_sheet'));
    if (sheet) return <CountSheet data={sheet} onClose={() => setSheet(null)} />;
    return <div className='space-y-3'>
        <button type='button' onClick={onBack} className='min-h-11 text-sm text-soft'>← {d.session}</button>
        <Panel title={`${d.code} · ${d.location}`} note={`${d.sessionTitle} · ${d.plan.start} to ${d.plan.end}${d.recountOf ? ` · recount of ${d.recountOf}` : ''}${d.acceptedByName ? ` · accepted by ${d.acceptedByName}` : ''}`} action={<StatusBadge s={d.status} map={r.docStatuses} />}>
            <ul className='space-y-1 text-xs'>{d.sheets.map((x) => <li key={x.key} className={`flex flex-wrap items-center gap-2 text-ink ${x.mine ? 'font-semibold' : ''}`}>Sheet {x.key} · {x.counterName}{x.mine ? ' (you)' : ''} · {x.status === 'submitted' ? `submitted ${fmtDate(x.submittedAt)}` : 'open'} · {x.scanned} scanned</li>)}</ul>
            {d.recountDoc && <button type='button' className='min-h-9 text-left text-sm text-brand underline' onClick={() => onOpen(d.recountDoc)}>Recount document {d.recountDoc}</button>}
        </Panel>
        {d.blindForMe ? <Alert tone='info'>Blind count: you see what you scanned on your sheet only.</Alert> : s && <div className='grid grid-cols-2 gap-2 md:grid-cols-4'>
            <Tile label='Seen' value={`${s.located} of ${s.expected}`} sub={s.existencePct === null ? '' : `${s.existencePct}%`} rating={s.existencePct === null ? 'na' : (s.existencePct ?? 0) >= 98 ? 'good' : 'warn'} />
            <Tile label='Exceptions' value={String(s.exceptions)} sub={`${s.unresolved} unresolved`} rating={s.unresolved ? 'warn' : 'good'} />
            <Tile label='Recount' value={String(s.recount)} rating={s.recount ? 'warn' : 'good'} />
            <Tile label='Not seen' value={String(s.missing)} sub={d.financial ? money(s.missingValue ?? 0, r.currency) : ''} rating={s.missing ? 'bad' : 'good'} />
        </div>}
        {d.postError && <Alert tone='error'>Posting did not complete: {d.postError}</Alert>}
        {d.postResult?.verified !== undefined && <p className='text-xs text-soft'>Posted: {d.postResult.verified} verified, {d.postResult.provided} provided for, {d.postResult.released} provisions released.</p>}
        {d.actions.some((a) => a.key === 'print') && <div className='space-y-1'><Button variant='secondary' testOverride={d.actions.find((a) => a.key === 'print')?.override} onClick={print}>Print the count sheets{d.printCount ? ` (printed ${d.printCount}×)` : ''}</Button>{perr && <Alert tone='error'>{perr}</Alert>}</div>}
        {mySheet && (scanning === mySheet.key ? <ScanSession r={r} doc={code} sheet={mySheet.key} onEnd={() => { setScanning(''); reload(); }} />
            : <Button onClick={() => setScanning(mySheet.key)}><ScanLine className='h-4 w-4' />Scan for sheet {mySheet.key}</Button>)}
        {submitKeys.map((a) => { const k = a.key.split(':')[1]; return submitting === k ? <SubmitSheet key={a.key} code={code} sheet={k} override={a.override} onDone={() => { setSubmitting(''); reload(); }} onCancel={() => setSubmitting('')} />
            : <Button key={a.key} variant='secondary' testOverride={a.override} onClick={() => setSubmitting(k)}>{a.label}</Button>; })}
        {blocked && <p className='text-xs text-muted'>{blocked.why}</p>}
        {actions.length > 0 && <Decision actions={actions} overrideNote={r.testMode ? undefined : 'Blue-outlined actions are super administrator overrides (counter and supervisor of this count) and are logged as security events.'} run={async (key, body) => { await call('doc-act', { code, action: key, ...body }); setRecount([]); reload(); }} />}
        {d.approval?.steps?.length ? <Panel title='Chart of authority' note={`Provision for assets not seen ${money(d.approval.amount ?? 0, r.currency)} · the last approval posts`}>
            <ul className='space-y-1 text-xs'>{d.approval.steps.map((x) => <li key={x.level} className={`text-ink ${String(x.override) === 'true' ? `${OVERRIDE} p-1` : ''}`}>{x.level} · {x.positionTitle}: {x.status === 'approved' ? `approved by ${x.byName}` : 'waiting'}</li>)}</ul></Panel> : null}
        {item && <ItemPanel r={r} d={d} item={item} onClose={() => setItem(null)} onDone={() => { setItem(null); reload(); }} />}
        <div className='h-[60dvh]'><RichTable id='ast.verify.docitems' title='Assets on this document' fileName={`MEMS_${code}_items`} columns={cols} rows={d.items} rowKey={(x) => x.tag} height='h-full' onRowClick={setItem} mobileRecordFields={['tag', 'name', 'status', ...(canAccept ? ['pick'] : [])]} empty='Nothing to show yet.' /></div>
        {d.events.length > 0 && <Panel title='Scan log (security)' note='Every scan attempt on this document, accepted or refused'>
            <ul className='max-h-64 space-y-1 overflow-y-auto overscroll-contain text-xs'>{d.events.map((e, i) => <li key={i} className={String(e.result).startsWith('accepted') ? 'text-soft' : 'text-danger'}>{fmtDate(String(e.at))} · {String(e.byName)} · {String(e.leg)} · {String(e.tag)} · {String(e.result).replace(/_/g, ' ')}{String(e.result) !== 'accepted' ? ` · ${String(e.detail)}` : ''}</li>)}</ul></Panel>}
        <Panel title='History'><ol className='max-h-64 space-y-1 overflow-y-auto overscroll-contain'>{[...d.history].reverse().map((h, i) => <li key={i} className={`text-xs text-soft ${h.override ? `${OVERRIDE} p-1` : ''}`}>{fmtDate(String(h.at))} · {String(h.byName)} · {String(h.action).replace(/_/g, ' ')}{h.note ? ` · ${String(h.note)}` : ''}</li>)}</ol></Panel>
    </div>;
}

function SubmitSheet({ code, sheet, override, onDone, onCancel }: { code: string; sheet: string; override: boolean; onDone: () => void; onCancel: () => void }) {
    const [photo, setPhoto] = useState('');
    const [ok, setOk] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const send = async () => {
        setError('');
        if (!photo) return setError('Photograph the signed count sheet.');
        if (!ok) return setError('Tick the confirmation.');
        setBusy(true);
        try { await call('doc-act', { code, action: `submit_sheet:${sheet}`, photo, confirmed: true }); onDone(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not submit.'); } finally { setBusy(false); }
    };
    return <div className={`space-y-2 p-3 ${override ? OVERRIDE : 'rounded-xl border border-line'}`}>
        <p className='text-sm font-semibold text-ink'>Submit sheet {sheet}</p>
        <PhotoButton label={photo ? 'Retake the photo of the signed sheet' : 'Photograph the signed sheet'} onPhoto={async (data) => setPhoto(data)} />
        {photo && <img src={`data:image/jpeg;base64,${photo}`} alt='Signed count sheet' className='max-h-48 rounded border border-line object-contain' />}
        <label className='flex items-start gap-2 text-sm text-ink'><input type='checkbox' className='mt-1' checked={ok} onChange={(e) => setOk(e.target.checked)} />I counted everything on this sheet and signed it. After submitting, my counts cannot be changed; only a recount can.</label>
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={send}>Submit</Button><Button variant='secondary' onClick={onCancel}>Cancel</Button></div>
    </div>;
}

function ItemPanel({ r, d, item, onClose, onDone }: { r: Ref; d: DocDetail; item: Item; onClose: () => void; onDone: () => void }) {
    const [res, setRes] = useState({ resolution: '', reason: '', ref: '' });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const photos = useLoad(() => (d.role.supervisor || d.role.manage || d.role.approve ? call<{ photos: Array<{ id: string; url: string; kind: string; at: string }> }>('photos', { code: d.code, tag: item.tag }) : Promise.resolve({ photos: [] })), [item.tag]);
    const canResolve = (d.role.supervisor || d.role.manage) && ['counting', 'submitted'].includes(d.status) && ['found_elsewhere', 'found_no_label', 'condition', 'unexpected'].includes(item.status) && !item.onOtherDoc && !item.resolution;
    const save = async () => {
        setError('');
        if (!res.resolution || res.reason.trim().length < 10) return setError('Choose the resolution and explain it (10+ characters).');
        setBusy(true);
        try { await call('resolve', { code: d.code, tag: item.tag, ...res }); onDone(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
    };
    const scans = Object.entries(item.scans);
    return <Panel title={`${item.tag} · ${item.name}`} note={item.onOtherDoc ? `Expected on ${item.onOtherDoc}` : r.itemStatuses[item.status]?.[0]} action={<Button variant='secondary' onClick={onClose}>Close</Button>}>
        <p className='text-xs text-soft'>Register location: {item.location}</p>
        {scans.map(([k, sc]) => <dl key={k} className={`grid grid-cols-2 gap-1 rounded-lg border border-line p-2 text-xs ${sc.override ? OVERRIDE : ''}`}>
            <div className='col-span-2 font-semibold text-ink'>{k.replace(/^.*_(D\d{3}(R\d+)?):/, '$1 sheet ')} · {String(sc.result ?? '').replace(/_/g, ' ')}</div>
            <div><dt className='text-muted'>By</dt><dd className='text-ink'>{String(sc.byName ?? '')} · {fmtDate(String(sc.at ?? ''))}</dd></div>
            <div><dt className='text-muted'>Where</dt><dd className='text-ink'>{String(sc.atNode ?? '—')}</dd></div>
            <div><dt className='text-muted'>Label</dt><dd className='text-ink'>{sc.labelVersion ? `v${String(sc.labelVersion)}${sc.labelStale ? ' (to replace)' : ''}` : String(sc.method ?? '—')}</dd></div>
            {sc.geo ? <div><dt className='text-muted'>Position</dt><dd className='text-ink'>{(sc.geo as { lat: number }).lat.toFixed(5)}, {(sc.geo as { lng: number }).lng.toFixed(5)}</dd></div> : null}
            {sc.note ? <div className='col-span-2'><dt className='text-muted'>Note</dt><dd className='text-ink'>{String(sc.note)}</dd></div> : null}
        </dl>)}
        {photos.data?.photos.length ? <div className='flex gap-2 overflow-x-auto pb-1'>{photos.data.photos.map((p) => <img key={p.id} src={p.url} alt={`${item.tag} ${p.kind} photo`} className='h-32 w-32 shrink-0 rounded-lg border border-line object-cover' />)}</div> : null}
        {item.resolution && <p className={`text-sm text-ink ${item.resolution.override ? `${OVERRIDE} p-1` : ''}`}>Resolved {item.resolution.action}: {item.resolution.note}{item.resolution.ref ? ` (${item.resolution.ref})` : ''} · {item.resolution.byName}</p>}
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

/** One scanning session for the counter of an open sheet, at the document's location. */
function ScanSession({ r, doc, sheet, onEnd }: { r: Ref; doc: string; sheet: string; onEnd: () => void }) {
    const [session, setSession] = useState<{ sessionId: string; expiresAt: string; geo: boolean; blind: boolean; location: string } | null>(null);
    const [log, setLog] = useState<string[]>([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const open = async () => { setError(''); setBusy(true); try { setSession(await call('scan-session', { code: doc, sheet })); setLog([]); } catch (e) { setError(e instanceof Error ? e.message : 'Could not open the scanner.'); } finally { setBusy(false); } };
    const expired = !!session && session.expiresAt < new Date().toISOString();
    if (!session || expired) return <Panel title={`Scan for ${doc}, sheet ${sheet}`} note='The scanning session is yours alone and lasts 20 minutes.'>
        {expired && <Alert tone='warn'>The session expired. Open a new one.</Alert>}
        {!r.rights.scan && <Alert tone='info'>Scanning needs AST.verify.scan at this place.</Alert>}
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'><Button busy={busy} onClick={open}>Open the scanner</Button><Button variant='secondary' onClick={onEnd}>Close</Button></div>
    </Panel>;
    return <div className='space-y-3'>
        <ScanStep title={`${doc} · sheet ${sheet} · ${session.location}`} geoRequired={session.geo} onSubmit={async (p: ScanPayload) => {
            const x = await call<{ tag: string; name: string; label: string; relabel: boolean; override: boolean }>('scan', { sessionId: session.sessionId, raw: p.raw, format: p.format, method: p.method, photo: p.photo, geo: p.geo, grade: p.grade, note: p.note });
            const msg = `${x.tag} · ${x.name}: ${x.label}${x.relabel ? ' · label to replace' : ''}${x.override ? ' · override' : ''}`;
            setLog((l) => [msg, ...l].slice(0, 50));
            return msg;
        }} />
        <NoLabelStep onSubmit={async (tag, note, photo) => { await call('no-label', { sessionId: session.sessionId, tag, reason: note, photo }); setLog((l) => [`${tag}: seen without a readable label`, ...l]); }} />
        <Button variant='secondary' onClick={onEnd}>End scanning</Button>
        {log.length > 0 && <Panel title='This session'><ul className='space-y-1 text-xs text-ink'>{log.map((x, i) => <li key={i}>{x}</li>)}</ul></Panel>}
    </div>;
}

function ScanView({ r, sheets, reload }: { r: Ref; sheets: Array<{ doc: string; sheet: string; location: string }>; reload: () => void }) {
    const [pick, setPick] = useState('');
    if (!sheets.length) return <Alert tone='info'>{r.rights.scan ? 'No open sheet is assigned to you. Sheets open once their document is printed and confirmed.' : 'Scanning needs AST.verify.scan and an open sheet assigned to you.'}</Alert>;
    const chosen = sheets.find((x) => `${x.doc}:${x.sheet}` === pick);
    if (chosen) return <ScanSession r={r} doc={chosen.doc} sheet={chosen.sheet} onEnd={() => { setPick(''); reload(); }} />;
    return <Panel title='My open sheets' note='Choose the sheet you are counting now. Submit it with the signed sheet on the document when you are done.'>
        <ul className='space-y-2'>{sheets.map((x) => <li key={`${x.doc}:${x.sheet}`}><button type='button' onClick={() => setPick(`${x.doc}:${x.sheet}`)} className='flex min-h-11 w-full items-center gap-2 rounded-lg border border-line px-3 text-left text-sm text-ink'>
            <ScanLine aria-hidden className='h-4 w-4 text-brand' /><span className='font-mono'>{x.doc}</span> · sheet {x.sheet} · {x.location}</button></li>)}</ul>
    </Panel>;
}
