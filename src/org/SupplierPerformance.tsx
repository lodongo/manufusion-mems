import { useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { useViewCurrency, type CurrencyInfo } from '../lib/viewCurrency';
import CurrencyView from '../components/CurrencyView';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { Screen, Segmented, messageOf } from '../components/screen';
import { Section, money, todayIso } from './PoExtras';
import { bandColor } from './AgreementScorecard';
import { KPI, KPI_KEYS, ruleProblems, type Band, type KpiKey, type Score, type ScoreRules } from '../shared/supplierScore';

// How suppliers perform, read from the records of every purchase, and everything done with one supplier.

const API = '/api/org/procurement/vendors';
const PERIODS = [['30d', 'Last month'], ['90d', 'Last 3 months'], ['180d', 'Last 6 months'], ['365d', 'Last year'], ['ytd', 'This year so far'], ['all', 'All time'], ['custom', 'Choose dates']] as const;
const WORD: Record<Band, string> = { good: 'Good', watch: 'Watch', poor: 'Poor', none: 'Nothing to measure' };
interface P { period: string; from: string; to: string }
const usePeriod = () => { const [p, setP] = useState<P>({ period: '365d', from: '', to: '' }); return { p, setP, ready: p.period !== 'custom' || (!!p.from && !!p.to && p.from <= p.to) }; };
function PeriodPick({ p, setP }: { p: P; setP: (p: P) => void }) {
    return <div className='flex min-w-0 flex-1 flex-wrap items-end gap-2'><div className='min-w-[10rem] flex-1'><SelectField label='Period' value={p.period} onChange={(e) => setP({ ...p, period: e.target.value })}>{PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</SelectField></div>{p.period === 'custom' && <div className='grid min-w-[14rem] flex-1 grid-cols-2 gap-2'><Field label='From' type='date' max={todayIso()} value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} /><Field label='Until' type='date' min={p.from} max={todayIso()} value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} /></div>}</div>;
}
const Change = ({ now, before }: { now: number | null; before: number | null | undefined }) => { if (now === null || before === null || before === undefined) return null; const d = Math.round((now - before) * 10) / 10; return <span className={d > 0 ? 'text-emerald-500' : d < 0 ? 'text-red-400' : 'text-muted'}>{d > 0 ? '+' : ''}{d === 0 ? 'no change' : d}</span>; };

/** One supplier: the score, what it is made of, and its direction. */
export function VendorPerformance({ vendorId }: { vendorId: string }) {
    const { p, setP, ready } = usePeriod(), { data, error, loading } = useLoad(async () => (ready ? callBackend<{ score: Score; before: { score: number | null; kpis: Record<string, number | null> } | null; trend: Array<{ month: string; score: number | null }> }>(`${API}/performance`, { id: vendorId, ...p }) : null), [vendorId, p.period, p.from, p.to]);
    const s = data?.score;
    return (
        <div className='space-y-3'>
            <PeriodPick p={p} setP={setP} />
            {error && <Alert tone='error'>{error}</Alert>}
            {loading && !data ? <Spinner /> : s && <>
                <section className='rounded-2xl border border-line bg-panel p-4'>
                    <div className='flex items-end justify-between gap-3'><div><p className='text-xs text-muted'>Performance score</p><p className='text-4xl font-bold' style={{ color: bandColor(s.band) }}>{s.score ?? '–'}</p></div><div className='text-right text-xs text-muted'><p className='text-sm font-semibold' style={{ color: bandColor(s.band) }}>{WORD[s.band]}</p><p>{s.measured} of {s.kpis.length} measures</p>{data!.before?.score != null && s.score !== null && <p><Change now={s.score} before={data!.before.score} /> against the period before</p>}</div></div>
                    <div className='mt-4 flex h-20 items-end gap-2' role='img' aria-label={`Score by month: ${data!.trend.map((t) => `${t.month} ${t.score ?? 'none'}`).join(', ')}`}>{data!.trend.map((t) => <div key={t.month} className='flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1'><span className='text-[11px] tabular-nums text-soft'>{t.score === null ? '–' : Math.round(t.score)}</span><div className='w-full max-w-10 rounded-t bg-brand' style={{ height: `${t.score === null ? 2 : Math.max(4, t.score * 0.45)}%`, opacity: t.score === null ? 0.25 : 1 }} /><span className='text-[11px] text-muted'>{new Date(`${t.month}-15`).toLocaleDateString(undefined, { month: 'short' })}</span></div>)}</div>
                </section>
                <Section title='What the score is made of'>
                    <ul className='divide-y divide-line'>{s.kpis.map((k) => (
                        <li key={k.key} className='space-y-1 py-3'>
                            <div className='flex items-baseline justify-between gap-3'><span className='text-sm font-medium text-ink'>{k.label}</span><span className='shrink-0 text-sm font-semibold tabular-nums' style={{ color: bandColor(k.band) }}>{k.pct === null ? 'Nothing yet' : `${k.pct}%`}</span></div>
                            <div className='relative h-2 rounded-full bg-line' role='img' aria-label={`${k.label}: ${k.pct ?? 'no'} percent, target ${k.target}`}>{k.pct !== null && <div className='h-full rounded-full' style={{ width: `${k.pct}%`, background: bandColor(k.band) }} />}<span className='absolute -top-1 h-4 w-0.5 bg-ink' style={{ left: `${k.target}%` }} /></div>
                            <p className='text-xs text-muted'>{k.about} Target {k.target}%, weight {k.weight}{k.count ? `, ${k.count} record(s)` : ''}. {data!.before && <Change now={k.pct} before={data!.before.kpis[k.key]} />}</p>
                        </li>
                    ))}</ul>
                    <p className='text-xs text-muted'>The score informs people. It never awards or refuses a purchase.</p>
                </Section>
            </>}
        </div>
    );
}

interface Item { key: string; topic: string; topicLabel: string; id: string; date: string; title: string; status: string; open: boolean; waits: string; amount: number | null; currency: string; due: string; late: boolean; link: string; test: boolean }
/** Everything done with one supplier: what is pending, what is late, and what is resolved. */
export function VendorHistory({ vendorId }: { vendorId: string }) {
    const { data, error, loading } = useLoad(() => callBackend<{ items: Item[]; truncated: boolean; sees: { orders: boolean; payables: boolean }; counts: { open: number; late: number; done: number } }>(`${API}/engagement`, { id: vendorId }), [vendorId]), [view, setView] = useState<'open' | 'late' | 'done' | 'all'>('open');
    const rows = useMemo(() => (data?.items ?? []).filter((x) => (view === 'open' ? x.open : view === 'late' ? x.late : view === 'done' ? !x.open : true)), [data, view]);
    const cols: Array<Column<Item>> = [
        { key: 'topic', label: 'Kind', value: (x) => x.topicLabel }, { key: 'title', label: 'What', value: (x) => x.title || x.id }, { key: 'status', label: 'Status', value: (x) => x.status, render: (x) => <Badge tone={x.late ? 'danger' : x.open ? 'warn' : 'muted'}>{x.status}{x.late ? ', late' : ''}</Badge> }, { key: 'waits', label: 'Waits for', value: (x) => x.waits },
        { key: 'date', label: 'Date', type: 'date', value: (x) => x.date }, { key: 'due', label: 'Due', type: 'date', value: (x) => x.due }, { key: 'amount', label: 'Amount', type: 'number', value: (x) => x.amount, render: (x) => (x.amount === null ? '' : money(x.amount, x.currency)) }, { key: 'id', label: 'Number', value: (x) => (x.topic === 'status' ? '' : x.id) }, { key: 'test', label: 'Test record', value: (x) => (x.test ? 'Yes' : ''), hidden: true },
    ];
    if (loading && !data) return <Spinner />;
    if (error) return <Alert tone='error'>{error}</Alert>;
    const c = data!.counts;
    return (
        <div className='space-y-3'>
            <Segmented label='Engagement' value={view} onChange={setView} options={[{ value: 'open', label: 'Pending', count: c.open }, { value: 'late', label: 'Late', count: c.late }, { value: 'done', label: 'Resolved', count: c.done }, { value: 'all', label: 'All', count: c.open + c.done }]} />
            {(!data!.sees.orders || !data!.sees.payables) && <p className='text-xs text-muted'>{!data!.sees.orders ? 'Orders and values are shown to people who may see purchase orders.' : 'Invoices and payments are shown to people who may see accounts payable.'}</p>}
            <RichTable<Item> id='prc.vendor.history' tabKey={view} title='Engagement history' columns={cols} rows={rows} rowKey={(x) => x.key} onRowClick={(x) => { if (x.link) navigate(`organization_home/${x.link}`); }} empty={view === 'open' ? 'Nothing is pending with this supplier.' : 'Nothing here.'} fileName={`supplier-history-${vendorId}`} height='h-[calc(100dvh-20rem)] min-h-[320px]' mobileRecordFields={['title', 'status', 'topic']} />
        </div>
    );
}

// ----- All suppliers side by side -----

type Row = { id: string; name: string; status: string; classLabel: string; riskLabel: string; score: number | null; band: Band; measured: number; before: number | null; change: number | null; orders: number; value: number | null } & Partial<Record<KpiKey, number | null>>;
export default function SupplierPerformance() {
    const { p, setP, ready } = usePeriod(), money_ = useViewCurrency(), [settings, setSettings] = useState(false), [band, setBand] = useState<'all' | Band>('all');
    const { data, error, loading, reload } = useLoad(async () => (ready ? callBackend<{ items: Row[]; rules: ScoreRules; currency: string; can: { rules: boolean } }>(`${API}/performance/all`, { ...p, ...money_ }) : null), [p.period, p.from, p.to, money_.viewCurrency, money_.rateBasis]);
    const cols = useMemo((): Array<Column<Row>> => [
        { key: 'name', label: 'Supplier', value: (r) => r.name }, { key: 'score', label: 'Score', type: 'number', value: (r) => r.score, render: (r) => <span className='font-semibold tabular-nums' style={{ color: bandColor(r.band) }}>{r.score ?? '–'}</span> }, { key: 'band', label: 'Rating', value: (r) => WORD[r.band] }, { key: 'change', label: 'Change', type: 'number', value: (r) => r.change },
        ...KPI_KEYS.filter((k) => data?.rules.kpis[k].on !== false).map((k): Column<Row> => ({ key: k, label: KPI[k].label, type: 'number', value: (r) => r[k] ?? null, render: (r) => (r[k] == null ? '–' : `${r[k]}%`) })),
        { key: 'orders', label: 'Orders', type: 'number', value: (r) => r.orders }, { key: 'value', label: `Value, ${data?.currency ?? ''}`, type: 'number', value: (r) => r.value }, { key: 'class', label: 'Class', value: (r) => r.classLabel }, { key: 'risk', label: 'Risk', value: (r) => r.riskLabel }, { key: 'id', label: 'Number', value: (r) => r.id, hidden: true },
    ], [data]);
    const items = data?.items ?? [], count = (b: Band) => items.filter((r) => r.band === b).length;
    return (
        <Screen title='Supplier performance' subtitle='Measured from the records of every purchase' onBack={() => navigate('organization_home')} actions={data?.can.rules ? <Button variant='secondary' onClick={() => setSettings(true)}><SlidersHorizontal className='h-4 w-4' /> Targets</Button> : undefined} bodyFlush
            toolbar={<div className='space-y-2'><div className='flex flex-wrap items-end gap-2'><PeriodPick p={p} setP={setP} /><CurrencyView info={data ? ({ currency: data.currency, basis: money_.rateBasis, asOf: '', missing: 0, approximate: 0 } as CurrencyInfo) : null} /></div><Segmented label='Rating' value={band} onChange={setBand} options={[{ value: 'all', label: 'All', count: items.length }, { value: 'good', label: 'Good', count: count('good') }, { value: 'watch', label: 'Watch', count: count('watch') }, { value: 'poor', label: 'Poor', count: count('poor') }, { value: 'none', label: 'Not measured', count: count('none') }]} /></div>}>
            {error ? <Alert tone='error'>{error}</Alert> : loading && !data ? <Spinner /> : <RichTable<Row> id='prc.supplier.performance' tabKey={band} title='Supplier performance' columns={cols} rows={items.filter((r) => band === 'all' || r.band === band)} rowKey={(r) => r.id} onRowClick={(r) => navigate(`organization_home/procurement_vendors/${r.id}/performance`)} empty='No approved supplier here.' fileName='supplier-performance' height='h-full' mobileRecordFields={['name', 'score', 'band']} />}
            {settings && data && <Rules start={data.rules} onClose={() => setSettings(false)} onDone={() => { setSettings(false); reload(); }} />}
        </Screen>
    );
}
function Rules({ start, onClose, onDone }: { start: ScoreRules; onClose: () => void; onDone: () => void }) {
    const [r, setR] = useState(() => ({ kpis: Object.fromEntries(KPI_KEYS.map((k) => [k, { on: start.kpis[k].on, target: String(start.kpis[k].target), weight: String(start.kpis[k].weight) }])) as Record<KpiKey, { on: boolean; target: string; weight: string }>, good: String(start.good), watch: String(start.watch), confirmDays: String(start.confirmDays), documentDays: String(start.documentDays) })), [reason, setReason] = useState(''), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const val = (s: string) => (s === '' ? NaN : Number(s)), clean = (s: string) => s.replace(/[^\d.]/g, ''), body = { kpis: Object.fromEntries(KPI_KEYS.map((k) => [k, { on: r.kpis[k].on, target: val(r.kpis[k].target), weight: val(r.kpis[k].weight) }])), good: val(r.good), watch: val(r.watch), confirmDays: val(r.confirmDays), documentDays: val(r.documentDays) }, bad = ruleProblems(body), gaps = [...bad, ...(reason.trim().length < 10 ? ['Reason (10+ characters)'] : [])];
    const put = (k: KpiKey, p: Partial<{ on: boolean; target: string; weight: string }>) => setR({ ...r, kpis: { ...r.kpis, [k]: { ...r.kpis[k], ...p } } });
    const go = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/performance/rules`, { ...body, reason }); onDone(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title='Targets and weights' onClose={onClose} footer={<div className='w-full space-y-2'>{gaps.length > 0 && <p className='text-xs text-soft'>Check: {gaps.slice(0, 3).join('; ')}</p>}<Button className='w-full' busy={busy} disabled={!!gaps.length} onClick={() => void go()}>Save</Button></div>}>
            <div className='space-y-3'>
                {KPI_KEYS.map((k) => <div key={k} className='space-y-2 rounded-xl border border-line p-3'><div className='flex min-h-11 items-center justify-between gap-3'><span className='text-sm font-medium text-ink'>{KPI[k].label}</span><Toggle label={KPI[k].label} checked={r.kpis[k].on} onChange={(on) => put(k, { on })} /></div>{r.kpis[k].on && <><p className='text-xs text-muted'>{KPI[k].about}</p><div className='grid grid-cols-2 gap-2'><Field label='Target, %' inputMode='decimal' value={r.kpis[k].target} onChange={(e) => put(k, { target: clean(e.target.value) })} /><Field label='Weight' inputMode='decimal' value={r.kpis[k].weight} onChange={(e) => put(k, { weight: clean(e.target.value) })} /></div></>}</div>)}
                <div className='grid grid-cols-2 gap-2'><Field label='Good from' inputMode='decimal' value={r.good} onChange={(e) => setR({ ...r, good: clean(e.target.value) })} /><Field label='Watch from' inputMode='decimal' value={r.watch} onChange={(e) => setR({ ...r, watch: clean(e.target.value) })} /></div>
                <Field label='Days to confirm an order' inputMode='numeric' value={r.confirmDays} onChange={(e) => setR({ ...r, confirmDays: clean(e.target.value) })} />
                <Field label='Ask for a new document this many days before it ends' hint='0 switches this off' inputMode='numeric' value={r.documentDays} onChange={(e) => setR({ ...r, documentDays: clean(e.target.value) })} />
                <TextArea label='Reason *' value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
                {problem && <Alert tone='error'>{problem}</Alert>}
            </div>
        </Sheet>
    );
}
