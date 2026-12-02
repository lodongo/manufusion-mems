import { useMemo, useState } from 'react';
import { AlertTriangle, Boxes, RefreshCw, ShieldCheck } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Screen, Segmented } from '../components/screen';
import { Alert, SelectField } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Spinner, useLoad } from '../admin/kit';
import type { LifecycleStatusRef } from './AssetLifecycleControl';

// Asset Lifecycle Dashboard (AST). Quantity and recorded value of the asset base, in the organization's local
// currency and a reporting currency, by broad asset category and by lifecycle stage. Stages and phases come from
// the universal MEMS lifecycle list (MEMS admin) aligned to ISO 55000/55001/55002. Read-only: changes to an asset's
// lifecycle status are proposed and approved in the asset register.

interface Totals { key: string; count: number; valued: number; unconverted: number; local: number; reporting: number }
interface Row { tag: string; name: string; group: string; category: string; status: string; pending: string; inAssetBase: boolean; amount: number | null; currency: string; local: number | null; reporting: number | null }
interface Dash {
    currency: { local: string; reporting: string; asOf: string; localName: string; reportingName: string; options: Array<{ code: string; name: string }> };
    scope: 'all' | 'assigned';
    lifecycleListLoaded: boolean;
    valueBasis: { attributes: string[]; configured: boolean };
    base: Omit<Totals, 'key'>;
    byGroup: Array<Totals & { name: string }>;
    byStatus: Array<Totals & { code: string }>;
    byPhase: Totals[];
    quality: { awaitingRegistration: number; lifecyclePending: number; withoutValue: number; unconverted: number; defaultStatus: number };
    assets: Row[];
    truncated: boolean;
    phases: Array<{ code: string; label: string; iso: string; hint: string }>;
    statuses: LifecycleStatusRef[];
    principles: Array<{ code: string; label: string; group: string; description: string; iso: string }>;
}
type View = 'overview' | 'categories' | 'stages' | 'assets' | 'iso';

const PREF = 'mems.ast.dashboard.reportingCurrency';
const readPref = () => { try { return localStorage.getItem(PREF) || ''; } catch { return ''; } };
const writePref = (v: string) => { try { localStorage.setItem(PREF, v); } catch { /* storage unavailable */ } };

const money = (n: number, cur: string, compact = false) => {
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, notation: compact ? 'compact' : 'standard', maximumFractionDigits: compact ? 1 : 0 }).format(n); }
    catch { return `${cur} ${Math.round(n).toLocaleString()}`; }
};
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

function Tile({ label, value, sub, title }: { label: string; value: string; sub?: string; title?: string }) {
    return <div className='min-w-0 rounded-xl border border-line bg-panel p-3' title={title}>
        <p className='text-xs text-muted'>{label}</p>
        <p className='mt-1 break-words text-xl font-bold tabular-nums text-ink'>{value}</p>
        {sub && <p className='mt-0.5 text-xs text-soft'>{sub}</p>}
    </div>;
}

/** One labelled horizontal bar. Identity is in the text; the dot (if any) only repeats it. */
function BarRow({ label, dot, value, share, detail, onClick }: { label: string; dot?: string; value: string; share: number; detail?: string; onClick?: () => void }) {
    const body = <>
        <div className='flex items-baseline justify-between gap-2 text-sm'>
            <span className='flex min-w-0 items-center gap-1.5 text-ink'>
                {dot && <span aria-hidden className='h-2.5 w-2.5 shrink-0 rounded-full' style={{ background: dot }} />}
                <span className='min-w-0 break-words'>{label}</span>
            </span>
            <span className='shrink-0 tabular-nums text-ink'>{value}</span>
        </div>
        <div className='mt-1 h-2 overflow-hidden rounded-full bg-page' aria-hidden>
            <div className='h-full rounded-full bg-brand' style={{ width: `${Math.max(share > 0 ? 2 : 0, Math.min(100, share))}%` }} />
        </div>
        {detail && <p className='mt-0.5 text-xs text-muted'>{detail}</p>}
    </>;
    return onClick
        ? <button type='button' onClick={onClick} title={detail} className='block w-full rounded-lg px-1 py-1.5 text-left hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>{body}</button>
        : <div className='px-1 py-1.5' title={detail}>{body}</div>;
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
    return <section className='rounded-xl border border-line bg-panel p-3'>
        <h2 className='text-sm font-semibold text-ink'>{title}</h2>
        {note && <p className='mb-2 text-xs text-muted'>{note}</p>}
        <div className='space-y-0.5'>{children}</div>
    </section>;
}

export default function AssetLifecycleDashboard({ base = 'organization_home' }: { base?: 'organization_home' | 'organization_admin' }) {
    const [reporting, setReporting] = useState(readPref);
    const [view, setView] = useState<View>('overview');
    const [stageFilter, setStageFilter] = useState('');
    const { data, error, loading, reload } = useLoad(() => callBackend<Dash>('/api/org/assets/lifecycle/dashboard', reporting ? { reportingCurrency: reporting } : {}), [reporting]);

    const statusOf = useMemo(() => new Map((data?.statuses ?? []).map((s) => [s.code, s])), [data]);
    const phaseOf = useMemo(() => new Map((data?.phases ?? []).map((p) => [p.code, p])), [data]);
    const L = data?.currency.local ?? '', R = data?.currency.reporting ?? '';

    const groupCols = useMemo<Array<Column<Totals & { name: string }>>>(() => [
        { key: 'name', label: 'Broad asset category', value: (r) => r.name },
        { key: 'count', label: 'Quantity', type: 'number', value: (r) => r.count },
        { key: 'countShare', label: '% of quantity', type: 'number', value: (r) => pct(r.count, data?.base.count ?? 0) },
        { key: 'local', label: `Value (${L})`, type: 'number', value: (r) => r.local, render: (r) => money(r.local, L) },
        { key: 'reporting', label: `Value (${R})`, type: 'number', value: (r) => r.reporting, render: (r) => money(r.reporting, R) },
        { key: 'valueShare', label: '% of value', type: 'number', value: (r) => pct(r.local, data?.base.local ?? 0) },
        { key: 'unvalued', label: 'Without value', type: 'number', value: (r) => r.count - r.valued },
        { key: 'code', label: 'Group code', value: (r) => r.key, hidden: true },
    ], [data, L, R]);

    const stageCols = useMemo<Array<Column<Totals & { code: string }>>>(() => [
        { key: 'status', label: 'Lifecycle status', value: (r) => statusOf.get(r.code)?.label ?? r.code, render: (r) => <span className='flex items-center gap-1.5'><span aria-hidden className='h-2.5 w-2.5 rounded-full' style={{ background: statusOf.get(r.code)?.color }} />{statusOf.get(r.code)?.label ?? r.code}</span> },
        { key: 'phase', label: 'ISO lifecycle phase', value: (r) => phaseOf.get(statusOf.get(r.code)?.phase ?? '')?.label ?? '' },
        { key: 'base', label: 'In asset base', value: (r) => (statusOf.get(r.code)?.inAssetBase ? 'Yes' : 'No') },
        { key: 'count', label: 'Quantity', type: 'number', value: (r) => r.count },
        { key: 'local', label: `Value (${L})`, type: 'number', value: (r) => r.local, render: (r) => money(r.local, L) },
        { key: 'reporting', label: `Value (${R})`, type: 'number', value: (r) => r.reporting, render: (r) => money(r.reporting, R) },
        { key: 'unvalued', label: 'Without value', type: 'number', value: (r) => r.count - r.valued },
        { key: 'iso', label: 'ISO reference', value: (r) => statusOf.get(r.code)?.iso ?? '', hidden: true },
        { key: 'code', label: 'Code', value: (r) => r.code, hidden: true },
    ], [statusOf, phaseOf, L, R]);

    const assetCols = useMemo<Array<Column<Row>>>(() => [
        { key: 'tag', label: 'Asset tag', value: (r) => r.tag, className: 'font-mono whitespace-nowrap' },
        { key: 'name', label: 'Name', value: (r) => r.name },
        { key: 'status', label: 'Lifecycle status', value: (r) => statusOf.get(r.status)?.label ?? r.status },
        { key: 'pending', label: 'Change awaiting approval', value: (r) => (r.pending ? statusOf.get(r.pending)?.label ?? r.pending : '') },
        { key: 'group', label: 'Broad category', value: (r) => r.group },
        { key: 'category', label: 'Category', value: (r) => r.category, hidden: true },
        { key: 'local', label: `Value (${L})`, type: 'number', value: (r) => r.local, render: (r) => (r.local === null ? '—' : money(r.local, L)) },
        { key: 'reporting', label: `Value (${R})`, type: 'number', value: (r) => r.reporting, render: (r) => (r.reporting === null ? '—' : money(r.reporting, R)) },
        { key: 'amount', label: 'Recorded value', type: 'number', value: (r) => r.amount, hidden: true },
        { key: 'currency', label: 'Recorded currency', value: (r) => r.currency, hidden: true },
        { key: 'base', label: 'In asset base', value: (r) => (r.inAssetBase ? 'Yes' : 'No'), hidden: true },
    ], [statusOf, L, R]);

    const currencyPicker = data && <SelectField id='ast-dash-reporting' label='Reporting currency' hideLabel aria-label={`Reporting currency: ${R}`} value={R} className='w-24'
        onChange={(e) => { setReporting(e.target.value); writePref(e.target.value); }}>
        {data.currency.options.filter((o) => o.code !== L).map((o) => <option key={o.code} value={o.code}>{o.code}</option>)}
    </SelectField>;

    const actions = <>
        {currencyPicker}
        <button type='button' aria-label='Refresh' onClick={reload} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft active:bg-panel'><RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} /></button>
    </>;

    const tabs = <Segmented<View> label='Dashboard view' value={view} onChange={setView} options={[
        { value: 'overview', label: 'Overview' },
        { value: 'categories', label: 'By category', count: data?.byGroup.length },
        { value: 'stages', label: 'By stage' },
        { value: 'assets', label: 'Assets', count: data?.assets.length },
        { value: 'iso', label: 'ISO 55000' },
    ]} />;

    const subtitle = data ? `${data.scope === 'all' ? 'Whole organization' : 'Your assigned scope'} · ${L} and ${R}${data.currency.asOf ? ` · rates ${new Date(data.currency.asOf).toLocaleDateString()}` : ''}` : undefined;
    const tableView = view === 'categories' || view === 'stages' || view === 'assets';

    return <Screen title='Asset Lifecycle Dashboard' subtitle={subtitle} actions={actions} toolbar={tabs} bodyFlush={tableView && !!data}>
        {loading && !data ? <Spinner /> : error || !data ? <Alert tone='error'>{error || 'Could not load the dashboard.'}</Alert> : <>
            {view === 'overview' && <Overview data={data} statusOf={statusOf} phaseOf={phaseOf} onStage={(code) => { setStageFilter(code); setView('assets'); }} onCategories={() => setView('categories')} />}
            {view === 'categories' && <RichTable id='ast.dashboard.categories' title='Asset base by broad category' fileName='MEMS_asset_base_by_category' columns={groupCols} rows={data.byGroup} rowKey={(r) => r.key}
                mobileRecordFields={['name', 'count', 'local', 'reporting']} empty='No assets in the asset base yet.' height='h-full' />}
            {view === 'stages' && <RichTable id='ast.dashboard.stages' title='Assets by lifecycle stage' fileName='MEMS_assets_by_lifecycle_stage' columns={stageCols} rows={data.byStatus} rowKey={(r) => r.code}
                onRowClick={(r) => { setStageFilter(r.code); setView('assets'); }} mobileRecordFields={['status', 'phase', 'count', 'local']} height='h-full' />}
            {view === 'assets' && <div className='flex h-full min-h-0 flex-col'>
                {stageFilter && <div className='flex shrink-0 items-center justify-between gap-2 py-2 text-sm text-ink'>
                    <span>Showing {statusOf.get(stageFilter)?.label ?? stageFilter}</span>
                    <button type='button' onClick={() => setStageFilter('')} className='min-h-11 px-2 text-sm font-semibold text-brand'>Show all</button>
                </div>}
                <div className='min-h-0 flex-1'>
                    <RichTable id='ast.dashboard.assets' title='Assets' fileName='MEMS_asset_lifecycle_assets' columns={assetCols}
                        rows={stageFilter ? data.assets.filter((a) => a.status === stageFilter) : data.assets} rowKey={(r) => r.tag}
                        onRowClick={(r) => navigate(`${base}/assets/${r.tag}`)} mobileRecordFields={['tag', 'name', 'status', 'local']} empty='No registered assets.' height='h-full' />
                </div>
                {data.truncated && <p className='shrink-0 py-1 text-xs text-muted'>Showing the first 5,000 assets. Totals include all assets.</p>}
            </div>}
            {view === 'iso' && <IsoFramework data={data} />}
        </>}
    </Screen>;
}

function Overview({ data, statusOf, phaseOf, onStage, onCategories }: { data: Dash; statusOf: Map<string, LifecycleStatusRef>; phaseOf: Map<string, Dash['phases'][number]>; onStage: (code: string) => void; onCategories: () => void }) {
    const L = data.currency.local, R = data.currency.reporting;
    const b = data.base;
    const stages = data.byStatus.filter((s) => s.count > 0);
    const maxStage = Math.max(1, ...stages.map((s) => s.count));
    const maxPhase = Math.max(1, ...data.byPhase.map((p) => p.count));
    const topGroups = data.byGroup.slice(0, 8);
    const maxGroup = Math.max(1, ...topGroups.map((g) => g.local));
    const q = data.quality;
    const issues = [
        q.awaitingRegistration && `${q.awaitingRegistration} asset${q.awaitingRegistration === 1 ? '' : 's'} not yet approved in the register (not counted)`,
        q.lifecyclePending && `${q.lifecyclePending} lifecycle change${q.lifecyclePending === 1 ? '' : 's'} awaiting approval`,
        q.withoutValue && `${q.withoutValue} asset${q.withoutValue === 1 ? '' : 's'} in the asset base without a recorded value`,
        q.unconverted && `${q.unconverted} value${q.unconverted === 1 ? '' : 's'} in a currency without an exchange rate (left out of totals)`,
        q.defaultStatus && `${q.defaultStatus} asset${q.defaultStatus === 1 ? ' has' : 's have'} no confirmed lifecycle status and show${q.defaultStatus === 1 ? 's' : ''} the default`,
    ].filter(Boolean) as string[];

    return <div className='space-y-3'>
        {!data.lifecycleListLoaded && <Alert tone='info'>The MEMS default lifecycle statuses are in use until MEMS admin loads the list.</Alert>}
        <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
            <Tile label='Asset base (quantity)' value={b.count.toLocaleString()} sub={`${b.valued.toLocaleString()} with a recorded value`} />
            <Tile label={`Asset base value (${L})`} value={money(b.local, L, true)} title={money(b.local, L)} sub={data.currency.localName} />
            <Tile label={`Asset base value (${R})`} value={money(b.reporting, R, true)} title={money(b.reporting, R)} sub={data.currency.reportingName} />
            <Tile label='Broad categories' value={String(data.byGroup.length)} sub={`${stages.length} lifecycle stages in use`} />
        </div>

        <Section title='Assets by lifecycle stage' note='Tap a stage to see its assets. Stages outside the asset base (planned, disposed) are listed but not counted in the totals.'>
            {stages.length ? stages.map((s) => {
                const st = statusOf.get(s.code);
                return <BarRow key={s.code} label={st?.label ?? s.code} dot={st?.color} value={s.count.toLocaleString()} share={(s.count / maxStage) * 100}
                    detail={`${money(s.local, L)} · ${money(s.reporting, R)} · ${phaseOf.get(st?.phase ?? '')?.label ?? ''} phase${st?.inAssetBase ? '' : ' · outside asset base'}`} onClick={() => onStage(s.code)} />;
            }) : <p className='text-sm text-muted'>No registered assets yet.</p>}
        </Section>

        <Section title='ISO 55000 lifecycle phases' note='Quantity of assets in each phase of the asset lifecycle.'>
            {data.byPhase.map((p) => <BarRow key={p.key} label={phaseOf.get(p.key)?.label ?? p.key} value={p.count.toLocaleString()} share={(p.count / maxPhase) * 100}
                detail={p.count ? `${money(p.local, L)} · ${money(p.reporting, R)}` : phaseOf.get(p.key)?.hint} />)}
        </Section>

        <Section title='Asset base by broad category' note={`Recorded value in ${L}.`}>
            {topGroups.length ? topGroups.map((g) => <BarRow key={g.key} label={g.name} value={money(g.local, L, true)} share={(g.local / maxGroup) * 100}
                detail={`${g.count.toLocaleString()} asset${g.count === 1 ? '' : 's'} · ${pct(g.local, b.local)}% of value · ${money(g.reporting, R)}`} />) : <p className='text-sm text-muted'>No assets in the asset base yet.</p>}
            {data.byGroup.length > topGroups.length && <button type='button' onClick={onCategories} className='min-h-11 text-sm font-semibold text-brand'>All {data.byGroup.length} categories</button>}
        </Section>

        <section className='rounded-xl border border-line bg-panel p-3'>
            <h2 className='flex items-center gap-2 text-sm font-semibold text-ink'>{issues.length ? <AlertTriangle aria-hidden className='h-4 w-4 text-danger' /> : <ShieldCheck aria-hidden className='h-4 w-4 text-brand' />}Asset information quality (ISO 55001 7.6)</h2>
            {issues.length ? <ul className='mt-2 list-disc space-y-1 pl-5 text-sm text-ink'>{issues.map((i) => <li key={i}>{i}</li>)}</ul> : <p className='mt-1 text-sm text-soft'>All registered assets have a status and a convertible recorded value.</p>}
            <p className='mt-2 text-xs text-muted'>Value basis: recorded value from asset catalog attribute{data.valueBasis.attributes.length === 1 ? '' : 's'} {data.valueBasis.attributes.join(', ') || 'none found'}{data.valueBasis.configured ? '' : ' (detected automatically; MEMS admin can confirm)'}. Converted at the latest MEMS exchange rates. This is not a book value; depreciation belongs to Fixed Asset Accounting.</p>
        </section>
    </div>;
}

function IsoFramework({ data }: { data: Dash }) {
    const groups = [...new Set(data.principles.map((p) => p.group))];
    return <div className='space-y-3'>
        <section className='rounded-xl border border-line bg-panel p-3'>
            <h2 className='flex items-center gap-2 text-sm font-semibold text-ink'><Boxes aria-hidden className='h-4 w-4 text-brand' />Lifecycle phases and statuses</h2>
            <p className='mb-2 text-xs text-muted'>Universal MEMS lifecycle, maintained by MEMS admin and aligned to ISO 55001/55002 and IEC 60300-1.</p>
            <ol className='space-y-2'>
                {data.phases.map((p, i) => {
                    const sts = data.statuses.filter((s) => s.phase === p.code && s.active);
                    return <li key={p.code} className='rounded-lg border border-line p-2'>
                        <p className='text-sm font-semibold text-ink'>{i + 1}. {p.label}</p>
                        <p className='text-xs text-soft'>{p.hint}</p>
                        <p className='text-xs text-muted'>{p.iso}</p>
                        {sts.length > 0 && <ul className='mt-1 space-y-0.5'>{sts.map((s) => <li key={s.code} className='flex items-start gap-1.5 text-xs text-ink'>
                            <span aria-hidden className='mt-1 h-2 w-2 shrink-0 rounded-full' style={{ background: s.color }} /><span><span className='font-semibold'>{s.label}</span> · {s.description}</span>
                        </li>)}</ul>}
                    </li>;
                })}
            </ol>
        </section>
        {groups.map((g) => <section key={g} className='rounded-xl border border-line bg-panel p-3'>
            <h2 className='text-sm font-semibold text-ink'>{g}</h2>
            <dl className='mt-2 space-y-2'>{data.principles.filter((p) => p.group === g).map((p) => <div key={p.code}>
                <dt className='text-sm font-semibold text-ink'>{p.label} <span className='font-normal text-muted'>· {p.iso}</span></dt>
                <dd className='text-sm text-soft'>{p.description}</dd>
            </div>)}</dl>
        </section>)}
        <p className='text-xs text-muted'>How MEMS applies these: lifecycle changes need a reason and a second approver (ISO 55001 5.3, 8.2); every change is audited (7.6, 9.2); asset information gaps are shown on the dashboard (7.6, 9.1).</p>
    </div>;
}
