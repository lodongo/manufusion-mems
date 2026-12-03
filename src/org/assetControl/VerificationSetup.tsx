import { useMemo, useState } from 'react';
import { BadgeCheck, Plus, Printer, ShieldAlert } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Segmented } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import MultiSelectField from '../../components/MultiSelectField';
import { Badge, Button, Spinner, TextArea, useLoad } from '../../admin/kit';
import { Panel, money } from '../astPlanning/common';
import { Tile } from '../prj/Dashboards';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { ScanStep, type ScanPayload } from './Scanner';
import LabelSheet from './LabelSheet';
import { SessionForm, call, type Ref } from './Verification';

// Labels (issue, install and scan back: asset validation), statistics and KPIs, and the count configurations.
const OVERRIDE = 'rounded-xl ring-2 ring-blue-500';

// ----- Labels -----

interface LabelRow {
    tag: string; name: string; className: string; nodeId: string; location: string; version: number; issuedAt: string; issuedByName: string; state: 'none' | 'install' | 'current' | 'replace'; staleReason: string; printed: number;
    installedAt: string; installedByName: string; installOverride: boolean; assetStatus: string; validated: '' | 'scan' | 'override'; validatedAt: string;
}
const STATE: Record<LabelRow['state'], [string, 'brand' | 'warn' | 'danger' | 'muted']> = { none: ['No label', 'muted'], install: ['Install & scan back', 'warn'], current: ['Installed', 'brand'], replace: ['Replace', 'warn'] };

export function LabelsView({ r }: { r: Ref }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ rows: LabelRow[]; canIssue: boolean; canInstall: boolean; canOverride: boolean; testMode: boolean; lists: Array<{ code: string; label: string }> }>('/api/org/ast/labels/status'), []);
    const [picked, setPicked] = useState<string[]>([]);
    const [panel, setPanel] = useState<'' | 'issue' | 'install' | 'override'>('');
    const [sheet, setSheet] = useState<Array<{ tag: string; version: number; svg: string }> | null>(null);
    const cols = useMemo<Array<Column<LabelRow>>>(() => [
        { key: 'pick', label: 'Select', value: (x) => (picked.includes(x.tag) ? 'yes' : ''), render: (x) => <input type='checkbox' aria-label={`Select ${x.tag}`} className='h-5 w-5' checked={picked.includes(x.tag)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, x.tag].slice(0, 60) : p.filter((t) => t !== x.tag)))} /> },
        { key: 'tag', label: 'Asset', value: (x) => x.tag, className: 'font-mono whitespace-nowrap' }, { key: 'name', label: 'Name', value: (x) => x.name },
        { key: 'state', label: 'Label', value: (x) => STATE[x.state][0], render: (x) => <Badge tone={STATE[x.state][1]}>{x.state === 'current' || x.state === 'install' ? `v${x.version} · ` : ''}{STATE[x.state][0]}</Badge> },
        { key: 'validated', label: 'Validated', value: (x) => (x.assetStatus === 'validation_pending' ? 'Awaiting (not active)' : x.validated === 'scan' ? 'Yes' : x.validated === 'override' ? 'Override' : 'No'),
            render: (x) => <span className={x.validated === 'override' ? 'rounded px-1 ring-2 ring-blue-500' : ''}>{x.assetStatus === 'validation_pending' ? 'Awaiting (not active)' : x.validated === 'scan' ? 'Yes' : x.validated === 'override' ? 'Override' : 'No'}</span> },
        { key: 'location', label: 'Location', value: (x) => x.location }, { key: 'issuedAt', label: 'Issued', type: 'date', value: (x) => x.issuedAt.slice(0, 10), hidden: true },
        { key: 'installedAt', label: 'Installed', type: 'date', value: (x) => x.installedAt.slice(0, 10) }, { key: 'installedByName', label: 'Installed by', value: (x) => x.installedByName, hidden: true },
        { key: 'issuedByName', label: 'Issued by', value: (x) => x.issuedByName, hidden: true }, { key: 'printed', label: 'Printed', type: 'number', value: (x) => x.printed, hidden: true },
        { key: 'staleReason', label: 'Why replace', value: (x) => x.staleReason, hidden: true },
    ], [picked]);
    if (loading && !data) return <div className='p-3'><Spinner /></div>;
    if (error || !data) return <div className='p-3'><Alert tone='error'>{error || 'Could not load the labels.'}</Alert></div>;
    if (sheet) return <LabelSheet labels={sheet} onClose={() => setSheet(null)} />;
    const waiting = data.rows.filter((x) => x.state === 'install').length, pending = data.rows.filter((x) => x.assetStatus === 'validation_pending').length;
    const done = () => { setPicked([]); reload(); };
    return <div className='flex h-full min-h-0 flex-col gap-2 p-2'>
        <div className='flex shrink-0 flex-wrap gap-2'>
            {data.canIssue && <Button variant={panel === 'issue' ? 'primary' : 'secondary'} onClick={() => setPanel(panel === 'issue' ? '' : 'issue')}><Printer className='h-4 w-4' />Issue or reprint ({picked.length})</Button>}
            {(data.canInstall || data.canOverride) && <Button variant={panel === 'install' ? 'primary' : 'secondary'} testOverride={!data.canInstall} onClick={() => setPanel(panel === 'install' ? '' : 'install')}><BadgeCheck className='h-4 w-4' />Install & validate{waiting ? ` (${waiting})` : ''}</Button>}
            {data.canOverride && <Button variant='secondary' testOverride onClick={() => setPanel(panel === 'override' ? '' : 'override')}><ShieldAlert className='h-4 w-4' />Validate without scan-back</Button>}
        </div>
        {pending > 0 && panel === '' && <p className='shrink-0 text-xs text-soft'>{pending} approved asset{pending === 1 ? '' : 's'} wait for their label to be installed and scanned back before they become active.</p>}
        {panel === 'issue' && <IssuePanel lists={data.lists} picked={picked} onIssued={(labels) => { setSheet(labels); done(); }} />}
        {panel === 'install' && <InstallPanel r={r} override={!data.canInstall} onDone={done} />}
        {panel === 'override' && <OverridePanel picked={picked} testMode={data.testMode} onDone={() => { setPanel(''); done(); }} />}
        {!data.canIssue && !data.canInstall && <p className='shrink-0 text-xs text-muted'>Labels are issued by holders of AST.label.issue and installed by holders of AST.label.install (never the same person).</p>}
        <div className='min-h-0 flex-1'><RichTable id='ast.labels' title='Asset labels and validation' fileName='MEMS_asset_labels' columns={cols} rows={data.rows} rowKey={(x) => x.tag} height='h-full' mobileRecordFields={['tag', 'name', 'state', 'pick']} empty='No assets in scope.' /></div>
    </div>;
}

function IssuePanel({ lists, picked, onIssued }: { lists: Array<{ code: string; label: string }>; picked: string[]; onIssued: (l: Array<{ tag: string; version: number; svg: string }>) => void }) {
    const [form, setForm] = useState({ reason: '', symbology: 'both', note: '', ok: false });
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const run = async (reprint: boolean) => {
        setErr('');
        if (!picked.length) return setErr('Select the assets in the table.');
        if (!reprint && !form.reason) return setErr('Choose why the labels are issued.');
        if (!form.ok) return setErr('Tick the confirmation.');
        setBusy(true);
        try { const x = await callBackend<{ labels: Array<{ tag: string; version: number; svg: string }> }>('/api/org/ast/labels/issue', { tags: picked, reason: form.reason, note: form.note, symbology: form.symbology, reprint, confirmed: true }); setForm((f) => ({ ...f, ok: false })); onIssued(x.labels); }
        catch (e) { setErr(e instanceof Error ? e.message : 'Could not issue.'); } finally { setBusy(false); }
    };
    return <div className='max-h-[55dvh] shrink-0 space-y-2 overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-3'>
        <SelectField id='lb-reason' label='Why (new labels)' value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}><option value=''>Choose…</option>{lists.map((l) => <option key={l.code} value={l.code}>{l.code} · {l.label}</option>)}</SelectField>
        <SelectField id='lb-sym' label='Symbols' value={form.symbology} onChange={(e) => setForm((f) => ({ ...f, symbology: e.target.value }))}><option value='both'>QR code and barcode</option><option value='qr'>QR code only</option><option value='code128'>Barcode (Code 128) only</option></SelectField>
        <Field id='lb-note' label='Note (optional)' value={form.note} maxLength={300} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
        <label className='flex items-start gap-2 text-sm text-ink'><input type='checkbox' className='mt-1' checked={form.ok} onChange={(e) => setForm((f) => ({ ...f, ok: e.target.checked }))} />A new label replaces the old one, which stops scanning, and must be installed and scanned back by someone else before it scans. A reprint copies the current label of an asset that has not moved.</label>
        {err && <Alert tone='error'>{err}</Alert>}
        <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={() => run(false)}>Issue new labels ({picked.length})</Button><Button variant='secondary' busy={busy} onClick={() => run(true)}>Reprint</Button></div>
    </div>;
}

function InstallPanel({ r, override, onDone }: { r: Ref; override: boolean; onDone: () => void }) {
    const [atNodeId, setAt] = useState('');
    const [session, setSession] = useState<{ sessionId: string; expiresAt: string } | null>(null);
    const [log, setLog] = useState<string[]>([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const open = async () => { setError(''); setBusy(true); try { setSession(await callBackend('/api/org/ast/labels/install-session', { atNodeId })); } catch (e) { setError(e instanceof Error ? e.message : 'Could not open the scanner.'); } finally { setBusy(false); } };
    const expired = !!session && session.expiresAt < new Date().toISOString();
    return <div className={`max-h-[60dvh] shrink-0 space-y-2 overflow-y-auto overscroll-contain bg-panel p-3 ${override ? OVERRIDE : 'rounded-xl border border-line'}`}>
        <p className='text-sm font-semibold text-ink'>Install the label on the asset, then scan it back once</p>
        <p className='text-xs text-soft'>The scan-back validates the asset (a newly approved asset becomes active) and lets its label scan in counts and transfers. The photo must show the label on the asset. Not by the person who issued the label.</p>
        {!session || expired ? <>
            <SelectField id='li-at' label='Where you are installing' value={atNodeId} onChange={(e) => setAt(e.target.value)}><option value=''>Choose…</option>{r.nodes.map((n) => <option key={n.id} value={n.id}>{n.code} · {n.name}</option>)}</SelectField>
            {expired && <Alert tone='warn'>The session expired. Open a new one.</Alert>}
            {error && <Alert tone='error'>{error}</Alert>}
            <Button busy={busy} disabled={!atNodeId} onClick={open}>Open the scanner</Button>
        </> : <>
            <ScanStep title='Scan back the installed label' onSubmit={async (p: ScanPayload) => {
                const x = await callBackend<{ tag: string; name: string; version: number; activated: boolean }>('/api/org/ast/labels/install-scan', { sessionId: session.sessionId, raw: p.raw, format: p.format, method: p.method, photo: p.photo, geo: p.geo });
                const msg = `${x.tag} · ${x.name}: label v${x.version} installed, asset validated${x.activated ? ' and activated' : ''}`;
                setLog((l) => [msg, ...l].slice(0, 50));
                return msg;
            }} />
            <Button variant='secondary' onClick={() => { setSession(null); onDone(); }}>End</Button>
        </>}
        {log.length > 0 && <ul className='space-y-1 text-xs text-ink'>{log.map((x, i) => <li key={i}>{x}</li>)}</ul>}
    </div>;
}

function OverridePanel({ picked, testMode, onDone }: { picked: string[]; testMode: boolean; onDone: () => void }) {
    const [reason, setReason] = useState('');
    const [ok, setOk] = useState(false);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const run = async () => {
        setErr('');
        if (!picked.length) return setErr('Select the assets in the table.');
        if (reason.trim().length < 10) return setErr('Give the reason (10+ characters).');
        if (!ok) return setErr('Tick the confirmation.');
        setBusy(true);
        try { await callBackend('/api/org/ast/labels/validate-override', { tags: picked, reason, confirmed: true }); onDone(); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not validate.'); } finally { setBusy(false); }
    };
    return <div className={`max-h-[55dvh] shrink-0 space-y-2 overflow-y-auto overscroll-contain bg-panel p-3 ${OVERRIDE}`}>
        <p className='text-sm font-semibold text-ink'>Validate {picked.length} asset{picked.length === 1 ? '' : 's'} without the scan-back</p>
        <p className='text-xs text-soft'>{testMode ? 'Test mode' : 'Super administrator'} override: each asset is validated (and activated if newly approved) without a label scan, and any issued label is treated as installed. Recorded as a security event.</p>
        <TextArea id='lo-reason' label='Reason (required)' rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <label className='flex items-start gap-2 text-sm text-ink'><input type='checkbox' className='mt-1' checked={ok} onChange={(e) => setOk(e.target.checked)} />I take responsibility for validating these assets without the scan-back.</label>
        {err && <Alert tone='error'>{err}</Alert>}
        <Button busy={busy} testOverride onClick={run}>Validate without scan-back</Button>
    </div>;
}

// ----- Statistics and KPIs -----

interface StatRow { code: string; title: string; config: string; status: string; start: string; end: string; expected: number; located: number; found: number; missing: number; missingValue: number | null; existencePct: number | null; accuracyPct: number | null; docs: number; recounts: number; posted: number }
interface ProvRow { code: string; tag: string; name: string; location: string; date: string; status: string; amount: number | null; session: string; doc: string; releasedDate: string; releaseRef: string }
interface Stats { from: string; to: string; currency: string; financial: boolean; rows: StatRow[]; provisions: ProvRow[]; kpis: Record<string, number | null> }

export function StatsView({ r }: { r: Ref }) {
    const year = new Date().toISOString().slice(0, 4);
    const [range, setRange] = useState({ from: `${year}-01-01`, to: new Date().toISOString().slice(0, 10) });
    const [tab, setTab] = useState<'sessions' | 'provisions'>('sessions');
    const { data, error, loading } = useLoad(() => call<Stats>('statistics', range), [range.from, range.to]);
    const cur = data?.currency ?? r.currency;
    const scols = useMemo<Array<Column<StatRow>>>(() => [
        { key: 'code', label: 'Session', value: (x) => x.code, className: 'font-mono whitespace-nowrap' }, { key: 'title', label: 'Title', value: (x) => x.title }, { key: 'status', label: 'Status', value: (x) => r.statuses[x.status]?.[0] ?? x.status },
        { key: 'start', label: 'Start', type: 'date', value: (x) => x.start }, { key: 'expected', label: 'Expected', type: 'number', value: (x) => x.expected }, { key: 'located', label: 'Seen', type: 'number', value: (x) => x.located },
        { key: 'existencePct', label: 'Existence %', type: 'number', value: (x) => x.existencePct }, { key: 'accuracyPct', label: 'As recorded %', type: 'number', value: (x) => x.accuracyPct },
        { key: 'missing', label: 'Provided for', type: 'number', value: (x) => x.missing }, { key: 'missingValue', label: `Value (${cur})`, type: 'number', value: (x) => x.missingValue, render: (x) => (x.missingValue === null ? '—' : money(x.missingValue, cur)), hidden: true },
        { key: 'docs', label: 'Documents', type: 'number', value: (x) => x.docs, hidden: true }, { key: 'recounts', label: 'Recounts', type: 'number', value: (x) => x.recounts, hidden: true }, { key: 'config', label: 'Configuration', value: (x) => x.config, hidden: true },
    ], [cur, r]);
    const pcols = useMemo<Array<Column<ProvRow>>>(() => [
        { key: 'code', label: 'Provision', value: (x) => x.code, className: 'font-mono whitespace-nowrap' }, { key: 'tag', label: 'Asset', value: (x) => x.tag, className: 'font-mono' }, { key: 'name', label: 'Name', value: (x) => x.name },
        { key: 'status', label: 'Status', value: (x) => (x.status === 'active' ? 'Provided for' : 'Released (seen again)') }, { key: 'date', label: 'Date', type: 'date', value: (x) => x.date },
        { key: 'amount', label: `Amount (${cur})`, type: 'number', value: (x) => x.amount, render: (x) => (x.amount === null ? '—' : money(x.amount, cur)) },
        { key: 'doc', label: 'Count document', value: (x) => x.doc, className: 'font-mono' }, { key: 'releasedDate', label: 'Released', type: 'date', value: (x) => x.releasedDate, hidden: true },
        { key: 'location', label: 'Location', value: (x) => x.location, hidden: true }, { key: 'releaseRef', label: 'Released by document', value: (x) => x.releaseRef, hidden: true },
    ], [cur]);
    if (loading && !data) return <div className='p-3'><Spinner /></div>;
    if (error || !data) return <div className='p-3'><Alert tone='error'>{error || 'Could not load.'}</Alert></div>;
    const k = data.kpis;
    return <div className='h-full overflow-y-auto overscroll-contain p-2'>
        <div className='space-y-2'>
            <div className='grid grid-cols-2 gap-2'>
                <Field id='st-from' label='From' type='date' value={range.from} onChange={(e) => setRange((x) => ({ ...x, from: e.target.value }))} />
                <Field id='st-to' label='To' type='date' value={range.to} onChange={(e) => setRange((x) => ({ ...x, to: e.target.value }))} />
            </div>
            <div className='grid grid-cols-2 gap-2 md:grid-cols-4'>
                <Tile label='Existence accuracy' value={k.existencePct === null ? '—' : `${k.existencePct}%`} sub='Assets seen ÷ expected, closed sessions' rating={k.existencePct === null ? 'na' : (k.existencePct ?? 0) >= 98 ? 'good' : (k.existencePct ?? 0) >= 90 ? 'warn' : 'bad'} />
                <Tile label='Register accuracy' value={k.accuracyPct === null ? '—' : `${k.accuracyPct}%`} sub='Seen exactly as recorded' rating={k.accuracyPct === null ? 'na' : (k.accuracyPct ?? 0) >= 95 ? 'good' : 'warn'} />
                <Tile label='Label coverage' value={k.labelCoverage === null ? '—' : `${k.labelCoverage}%`} sub={`${k.validated} of ${k.liveAssets} validated · ${k.awaitingValidation} awaiting`} rating={k.labelCoverage === null ? 'na' : (k.labelCoverage ?? 0) >= 95 ? 'good' : 'warn'} />
                <Tile label='Provided for (not seen)' value={String(k.provisionsActive)} sub={data.financial ? money(k.provisionsValue ?? 0, cur) : `${k.provisionsReleased} released`} rating={k.provisionsActive ? 'bad' : 'good'} />
                <Tile label='Sessions' value={String(k.sessions)} sub={`${k.closed} closed · ${k.open} counting`} />
                <Tile label='Recount rate' value={k.recountRate === null ? '—' : `${k.recountRate}%`} sub='Recount documents ÷ documents' rating={k.recountRate === null ? 'na' : (k.recountRate ?? 0) <= 10 ? 'good' : 'warn'} />
            </div>
            <Segmented<'sessions' | 'provisions'> label='Statistics tables' value={tab} onChange={setTab} options={[{ value: 'sessions', label: 'Sessions', count: data.rows.length }, { value: 'provisions', label: 'Provisions', count: data.provisions.length }]} />
            <div className='h-[65dvh]'>{tab === 'sessions'
                ? <RichTable id='ast.verify.stats' title='Sessions in the period' fileName='MEMS_asset_count_statistics' columns={scols} rows={data.rows} rowKey={(x) => x.code} height='h-full' onRowClick={(x) => navigate(`organization_home/asset_verification/${x.code}`)} mobileRecordFields={['code', 'title', 'existencePct', 'missing']} empty='No sessions in this period.' />
                : <RichTable id='ast.verify.provisions' title='Provisions for assets not seen' fileName='MEMS_asset_provisions' columns={pcols} rows={data.provisions} rowKey={(x) => x.code} height='h-full' onRowClick={(x) => navigate(`organization_home/assets/${x.tag}/dashboard`)} mobileRecordFields={['tag', 'name', 'status', 'amount']} empty='No provisions.' />}</div>
        </div>
    </div>;
}

// ----- Configurations -----

interface Config { code: string; name: string; type: string; scopeNodes: string[]; classes: string[]; criticality: string[]; sampling: string; samplePct: number; blind: boolean; photo: string; geo: boolean; assetsPerDoc: number; sheets: number; docsCreation: string; durationDays: number; frequency: string; objective: string; counters: string[]; supervisors: string[]; active: boolean; lastStart: string; nextDue: string; createdByName: string }
const FREQ: Record<string, string> = { none: 'On demand', monthly: 'Monthly', quarterly: 'Quarterly', semiannual: 'Every six months', annual: 'Yearly' };

export function ConfigView({ r, onSession }: { r: Ref; onSession: (code: string) => void }) {
    const { data, error, loading, reload } = useLoad(() => call<{ configs: Config[]; canManage: boolean; today: string }>('configs'), []);
    const [mode, setMode] = useState<'list' | 'new' | string>('list');
    const [plan, setPlan] = useState('');
    const cols = useMemo<Array<Column<Config>>>(() => [
        { key: 'code', label: 'Configuration', value: (x) => x.code, className: 'font-mono whitespace-nowrap' }, { key: 'name', label: 'Name', value: (x) => x.name },
        { key: 'type', label: 'Type', value: (x) => r.lists.astVerificationTypes?.find((t) => t.code === x.type)?.label ?? x.type }, { key: 'frequency', label: 'Frequency', value: (x) => FREQ[x.frequency] ?? x.frequency },
        { key: 'nextDue', label: 'Next due', type: 'date', value: (x) => x.nextDue }, { key: 'lastStart', label: 'Last session', type: 'date', value: (x) => x.lastStart },
        { key: 'sheets', label: 'Sheets', type: 'number', value: (x) => x.sheets }, { key: 'assetsPerDoc', label: 'Assets per document', type: 'number', value: (x) => x.assetsPerDoc, hidden: true },
        { key: 'docsCreation', label: 'Documents', value: (x) => (x.docsCreation === 'manual' ? 'Manually' : 'Automatically'), hidden: true }, { key: 'durationDays', label: 'Days', type: 'number', value: (x) => x.durationDays, hidden: true },
        { key: 'active', label: 'Active', value: (x) => (x.active === false ? 'No' : 'Yes') },
    ], [r]);
    if (loading && !data) return <div className='p-3'><Spinner /></div>;
    if (error || !data) return <div className='p-3'><Alert tone='error'>{error || 'Could not load.'}</Alert></div>;
    if (plan) return <div className='h-full overflow-y-auto overscroll-contain p-3'><SessionForm r={r} config={plan} onDone={(c) => { setPlan(''); onSession(c); }} onCancel={() => setPlan('')} /></div>;
    if (mode !== 'list') { const c = data.configs.find((x) => x.code === mode);
        return <div className='h-full overflow-y-auto overscroll-contain p-3'><ConfigForm r={r} config={c} canManage={data.canManage} onDone={() => { reload(); setMode('list'); }} onCancel={() => setMode('list')} onPlan={c && data.canManage ? () => setPlan(c.code) : undefined} /></div>; }
    return <div className='flex h-full min-h-0 flex-col'>
        <RichTable id='ast.verify.configs' title='Count configurations' fileName='MEMS_asset_count_configurations' columns={cols} rows={data.configs} rowKey={(x) => x.code} height='h-full' onRowClick={(x) => setMode(x.code)}
            mobileRecordFields={['code', 'name', 'frequency', 'nextDue']} empty='No configurations yet.' actions={data.canManage || r.testMode ? <Button testOverride={!data.canManage} onClick={() => setMode('new')}><Plus className='h-4 w-4' />New configuration</Button> : null} />
    </div>;
}

function ConfigForm({ r, config, canManage, onDone, onCancel, onPlan }: { r: Ref; config?: Config; canManage: boolean; onDone: () => void; onCancel: () => void; onPlan?: () => void }) {
    const [c, setC] = useState<Record<string, unknown>>(config ? { ...config } : { name: '', type: '', objective: '', scopeNodes: [], classes: [], criticality: [], sampling: 'all', samplePct: 20, blind: true, photo: 'every_scan', geo: true, assetsPerDoc: 50, sheets: 1, docsCreation: 'automatic', durationDays: 5, frequency: 'quarterly', counters: [], supervisors: [], active: true });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const set = (k: string, v: unknown) => setC((x) => ({ ...x, [k]: v }));
    const users = r.users.map((u) => ({ value: u.id, label: `${u.name}${u.superAdmin ? ' (super administrator)' : ''}`, disabled: false }));
    const dual = (c.counters as string[]).filter((u) => (c.supervisors as string[]).includes(u));
    const save = async () => {
        setError('');
        const miss = [String(c.name).trim().length < 5 && 'name', !c.type && 'type', String(c.objective).trim().length < 20 && 'objective (20+ characters)', !(c.scopeNodes as string[]).length && 'locations', !(c.counters as string[]).length && 'counters', !(c.supervisors as string[]).length && 'supervisors'].filter(Boolean);
        if (miss.length) return setError(`Still needed: ${miss.join(', ')}.`);
        if (dual.some((u) => !r.users.find((x) => x.id === u)?.superAdmin)) return setError('Only the organization super administrator may be both a counter and a supervisor.');
        if ((c.counters as string[]).length < Number(c.sheets)) return setError(`Each sheet is counted by a different person: name at least ${String(c.sheets)} counters.`);
        setBusy(true);
        try { await call('config-save', { code: config?.code ?? '', config: { ...c, samplePct: Number(c.samplePct), assetsPerDoc: Number(c.assetsPerDoc), sheets: Number(c.sheets), durationDays: Number(c.durationDays) } }); onDone(); }
        catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
    };
    const ro = !canManage;
    return <div className='space-y-3'>
        <button type='button' onClick={onCancel} className='min-h-11 text-sm text-soft'>← Configurations</button>
        <Panel title={config ? `${config.code} · ${config.name}` : 'New configuration'} note='What is counted, how, and how often (ISO 19011 objective, scope and criteria; COSO periodic count).'>
            <fieldset disabled={ro} className='space-y-3'>
                <Field id='vc-name' label='Name' value={String(c.name)} maxLength={120} onChange={(e) => set('name', e.target.value)} />
                <SelectField id='vc-type' label='Type' value={String(c.type)} onChange={(e) => set('type', e.target.value)}><option value=''>Choose…</option>{r.lists.astVerificationTypes?.map((t) => <option key={t.code} value={t.code}>{t.code} · {t.label}</option>)}</SelectField>
                <TextArea id='vc-obj' label='Objective and criteria' rows={3} maxLength={2000} value={String(c.objective)} onChange={(e) => set('objective', e.target.value)} />
                <MultiSelectField label='Locations in scope' required value={c.scopeNodes as string[]} onChange={(v) => set('scopeNodes', v)} options={r.nodes.map((n) => ({ value: n.id, label: `${n.code} · ${n.name} (${n.level.replace(/_/g, ' ')})`, disabled: false }))} disabled={ro} />
                <MultiSelectField label='Criticality classes (all when empty)' value={c.criticality as string[]} onChange={(v) => set('criticality', v)} options={['A', 'B', 'C', 'D', 'unrated'].map((x) => ({ value: x, label: x === 'unrated' ? 'Not rated' : `Class ${x}`, disabled: false }))} disabled={ro} />
                <SelectField id='vc-sample' label='Which assets' value={String(c.sampling)} onChange={(e) => set('sampling', e.target.value)}>
                    <option value='all'>Every asset in scope</option><option value='random'>Random sample (ISA 530)</option><option value='criticality'>Every class A and B asset, plus a sample of the rest</option></SelectField>
                {c.sampling !== 'all' && <Field id='vc-pct' label='Sample %' type='number' inputMode='decimal' value={String(c.samplePct)} onChange={(e) => set('samplePct', e.target.value)} />}
                <div className='grid grid-cols-2 gap-2'>
                    <Field id='vc-per' label='Assets per document' type='number' inputMode='numeric' value={String(c.assetsPerDoc)} onChange={(e) => set('assetsPerDoc', e.target.value)} />
                    <SelectField id='vc-sheets' label='Sheets per document' value={String(c.sheets)} onChange={(e) => set('sheets', e.target.value)}><option value='1'>1</option><option value='2'>2 (independent)</option><option value='3'>3 (independent)</option></SelectField>
                    <Field id='vc-days' label='Duration (days)' type='number' inputMode='numeric' value={String(c.durationDays)} onChange={(e) => set('durationDays', e.target.value)} />
                    <SelectField id='vc-freq' label='Frequency' value={String(c.frequency)} onChange={(e) => set('frequency', e.target.value)}>{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</SelectField>
                </div>
                <SelectField id='vc-docs' label='Count documents are created' value={String(c.docsCreation)} onChange={(e) => set('docsCreation', e.target.value)}><option value='automatic'>Automatically when the session starts</option><option value='manual'>Manually by a supervisor</option></SelectField>
                <MultiSelectField label='Default counters' required value={c.counters as string[]} onChange={(v) => set('counters', v)} options={users} hint='Counters never verify assets in their own custody.' disabled={ro} />
                <MultiSelectField label='Default supervisors' required value={c.supervisors as string[]} onChange={(v) => set('supervisors', v)} options={users} disabled={ro} />
                {dual.length > 0 && <div className={`p-2 text-xs text-ink ${OVERRIDE}`}>The super administrator is counter and supervisor. Allowed for the super administrator only, audited and shown with a blue border.</div>}
                <SelectField id='vc-photo' label='Photo' value={String(c.photo)} onChange={(e) => set('photo', e.target.value)}><option value='every_scan'>Every scan</option><option value='exceptions'>Exceptions only</option></SelectField>
                <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={c.blind === true} onChange={(e) => set('blind', e.target.checked)} />Blind count: counters do not see the expected list</label>
                <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={c.geo === true} onChange={(e) => set('geo', e.target.checked)} />Record the location of every scan</label>
                <label className='flex min-h-11 items-center gap-2 text-sm text-ink'><input type='checkbox' checked={c.active !== false} onChange={(e) => set('active', e.target.checked)} />Active</label>
            </fieldset>
        </Panel>
        {error && <Alert tone='error'>{error}</Alert>}
        {canManage && <div className='flex flex-wrap gap-2'><Button className='flex-1' busy={busy} onClick={save}>Save configuration</Button>{onPlan && <Button variant='secondary' onClick={onPlan}>Plan a session from it</Button>}<Button variant='secondary' onClick={onCancel}>Cancel</Button></div>}
    </div>;
}
