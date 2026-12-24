import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, LayoutList, Siren, Table2, Wallet } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, SearchField } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Badge, Button, Empty, Spinner, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { Screen, Segmented } from '../components/screen';
import { Section } from './PoExtras';

// Purchases: one place to see where every purchase stands, who has it, how long it has waited and what to do next.
// The step screens stay the place where work is done; this screen only leads there.

const API = '/api/org/procurement/purchases';
const BASE = 'organization_home/purchases';
const go = (link: string) => navigate(`organization_home/${link}`);

interface Row {
    id: string; title: string; requester: string; mineAsRequester: boolean; emergency: boolean; items: number; stage: number; stageName: string; state: string; who: string;
    ageHours: number; done: boolean; stopped: boolean; orderId: string; vendor: string; link: string; action: { label: string; link: string; since: string } | null; updatedAt: string;
}
interface Task { ref: string; refId: string; title: string; label: string; kind: string; link: string; ageHours: number }
interface Out { stages: string[]; rows: Row[]; actions: Task[]; can: { declare: boolean; petty: boolean } }
interface Full extends Row {
    stages: string[];
    records: Array<{ step: string; id: string; link: string; status: string }>;
    timeline: Array<{ at: string; step: string; ref: string; action: string; by: string; note: string }>;
    rules: { standard: string; entities: Array<{ profile: string; version: number }> } | null;
    lines: Array<{ no: number; item: string; quantity: number; unit: string; dateRequired: string }>;
}
export const ageOf = (h: number) => (h < 1 ? 'just now' : h < 48 ? `${h} h` : `${Math.round(h / 24)} days`);
/** Opens the record itself: the action knows the screen, the record adds its own number. */
const taskLink = (t: { link: string; refId?: string }) => (t.refId && !t.link.includes('/') ? `${t.link}/${t.refId}` : t.link);

function Steps({ stages, at, done, stopped, compact }: { stages: string[]; at: number; done: boolean; stopped: boolean; compact?: boolean }) {
    return (
        <div role='img' aria-label={done ? 'Complete' : `Step ${at + 1} of ${stages.length}: ${stages[at]}`} className='flex gap-1'>
            {stages.map((s, i) => (
                <div key={s} className='min-w-0 flex-1'>
                    <div className={`h-1.5 rounded-full ${stopped ? 'bg-line' : done || i < at ? 'bg-emerald-500' : i === at ? 'bg-sky-500' : 'bg-line'}`} />
                    {!compact && <p className={`mt-1 hidden truncate text-center text-xs sm:block ${i === at && !done ? 'font-semibold text-ink' : 'text-muted'}`}>{s}</p>}
                </div>
            ))}
        </div>
    );
}

function Card({ r, stages }: { r: Row; stages: string[] }) {
    return (
        <li className='rounded-2xl border border-line bg-panel'>
            <button type='button' onClick={() => navigate(`${BASE}/${r.id}`)} className='block w-full space-y-2 p-3 text-left active:bg-page'>
                <span className='flex items-start justify-between gap-2'>
                    <span className='min-w-0 flex-1'>
                        <span className='block truncate text-sm font-semibold text-ink'>{r.title}</span>
                        <span className='block truncate text-xs text-muted'>{r.id}{r.vendor ? ` · ${r.vendor}` : ''} · {r.requester}</span>
                    </span>
                    {r.emergency && <Badge tone='danger'>Emergency</Badge>}
                    <ChevronRight className='mt-0.5 h-5 w-5 shrink-0 text-muted' />
                </span>
                <Steps stages={stages} at={r.stage} done={r.done} stopped={r.stopped} compact />
                <span className='flex items-center justify-between gap-2 text-xs'>
                    <span className='min-w-0 truncate text-soft'>{r.state}{r.who ? ` · ${r.who}` : ''}</span>
                    {!r.done && !r.stopped && <span className={`shrink-0 ${r.ageHours >= 48 ? 'text-amber-400' : 'text-muted'}`}>{ageOf(r.ageHours)}</span>}
                </span>
            </button>
            {r.action && <div className='border-t border-line p-2'><Button className='w-full' onClick={() => go(r.link)}>{r.action.label}</Button></div>}
        </li>
    );
}

/** Shows the list in portions as the person scrolls, inside the content area only. */
function useMore(total: number, key: string) {
    const [n, setN] = useState(25);
    const end = useRef<HTMLDivElement>(null);
    useEffect(() => setN(25), [key]);
    useEffect(() => {
        const el = end.current;
        if (!el || n >= total) return;
        const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setN((v) => v + 25); }, { rootMargin: '300px' });
        io.observe(el);
        return () => io.disconnect();
    }, [n, total]);
    return { n, end };
}

const COLS: Array<Column<Row>> = [
    { key: 'title', label: 'Purchase', value: (r) => r.title, render: (r) => <span className='font-semibold text-ink'>{r.title}</span> },
    { key: 'id', label: 'Number', value: (r) => r.id },
    { key: 'stageName', label: 'Step', value: (r) => r.stageName },
    { key: 'state', label: 'State', value: (r) => r.state },
    { key: 'who', label: 'With', value: (r) => r.who },
    { key: 'ageHours', label: 'Waiting (hours)', type: 'number', value: (r) => r.ageHours },
    { key: 'vendor', label: 'Supplier', value: (r) => r.vendor },
    { key: 'orderId', label: 'Order', value: (r) => r.orderId },
    { key: 'requester', label: 'Requester', value: (r) => r.requester },
    { key: 'items', label: 'Items', type: 'number', value: (r) => r.items, hidden: true },
    { key: 'emergency', label: 'Emergency', value: (r) => (r.emergency ? 'Yes' : 'No'), hidden: true },
    { key: 'updatedAt', label: 'Changed', type: 'date', value: (r) => r.updatedAt.slice(0, 10), hidden: true },
];

function View({ id }: { id: string }) {
    const { data: d, error, loading } = useLoad(() => callBackend<Full>(`${API}/get`, { id }), [id]);
    if (loading && !d) return <Spinner />;
    if (error || !d) return <Alert tone='error'>{error || 'Purchase not found.'}</Alert>;
    return (
        <Screen title={d.title} eyebrow={d.id} subtitle={`${d.requester}${d.vendor ? ` · ${d.vendor}` : ''}`} onBack={() => navigate(BASE)} actions={!d.stopped && !d.done ? <Button onClick={() => go(d.link)}>{d.action ? 'Do my step' : 'Open'}</Button> : undefined}>
            <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                <Steps stages={d.stages} at={d.stage} done={d.done} stopped={d.stopped} />
                <p className='text-sm font-semibold text-ink'>{d.stages[d.stage]}: {d.state}</p>
                {!d.done && !d.stopped && <p className='text-xs text-muted'>{d.who ? `With ${d.who}` : 'Waiting'}{d.ageHours < 1 ? '' : ` for ${ageOf(d.ageHours)}`}</p>}
                {d.action && <Alert tone='info'>Your step: {d.action.label}</Alert>}
            </section>
            <Section title='Items'>
                <ul className='divide-y divide-line text-sm'>
                    {d.lines.map((l) => <li key={l.no} className='flex justify-between gap-3 py-2'><span className='min-w-0 flex-1 text-ink'>{l.item}</span><span className='shrink-0 text-muted'>{l.quantity} {l.unit}</span></li>)}
                </ul>
            </Section>
            <Section title='Records'>
                <ul className='divide-y divide-line text-sm'>
                    {d.records.map((x) => (
                        <li key={x.id}>
                            <button type='button' disabled={!x.link} onClick={() => go(x.link)} className='flex min-h-11 w-full items-center gap-2 py-1 text-left active:bg-page'>
                                <span className='min-w-0 flex-1'><span className='text-ink'>{x.step}</span> <span className='block truncate font-mono text-xs text-muted'>{x.id}</span></span>
                                <span className='text-xs capitalize text-soft'>{x.status}</span>
                                {x.link && <ChevronRight className='h-4 w-4 shrink-0 text-muted' />}
                            </button>
                        </li>
                    ))}
                </ul>
            </Section>
            <Section title='What happened'>
                <ol className='space-y-3 border-l border-line pl-3'>
                    {d.timeline.map((h, i) => (
                        <li key={`${h.at}-${i}`} className='text-sm'>
                            <p className='text-ink'><span className='font-medium'>{h.step}</span>: {h.action}</p>
                            <p className='text-xs text-muted'>{fmtDate(h.at)} · {h.by} · {h.ref}</p>
                            {h.note && <p className='break-words text-xs text-soft'>{h.note}</p>}
                        </li>
                    ))}
                </ol>
            </Section>
            {d.rules && <p className='text-xs text-muted'>Bought under the MEMS procurement standard {d.rules.standard}{d.rules.entities.some((e) => e.version) ? ` with legal additions version ${d.rules.entities.map((e) => e.version).join(', ')}` : ''}.</p>}
        </Screen>
    );
}

export default function Purchases({ id }: { id?: string }) {
    if (id) return <View id={id} />;
    return <Hub />;
}
function Hub() {
    const { data, error, loading, reload } = useLoad(() => callBackend<Out>(`${API}/list`), []);
    const [tab, setTab] = useState<'me' | 'mine' | 'all'>('me');
    const [table, setTable] = useState(false);
    const [q, setQ] = useState('');
    const rows = useMemo(() => {
        const list = (data?.rows ?? []).filter((r) => tab === 'all' || r.mineAsRequester), t = q.trim().toLowerCase();
        return t ? list.filter((r) => `${r.id} ${r.title} ${r.vendor} ${r.requester} ${r.state} ${r.orderId}`.toLowerCase().includes(t)) : list;
    }, [data, tab, q]);
    const more = useMore(rows.length, `${tab}|${q}`);
    const asTable = table && tab !== 'me';
    const mine = (data?.rows ?? []).filter((r) => r.mineAsRequester).length;
    return (
        <Screen
            title='Purchases'
            eyebrow='Procurement'
            actions={<>
                {data?.can.declare && <Button variant='danger' aria-label='Declare an emergency purchase' onClick={() => go('emergency_purchases/new')}><Siren className='h-4 w-4' /><span className='hidden sm:inline'>Emergency</span></Button>}
                {data?.can.petty && <Button variant='secondary' aria-label='Ask for petty cash' onClick={() => go('petty_cash/new')}><Wallet className='h-4 w-4' /><span className='hidden sm:inline'>Petty cash</span></Button>}
                <Button onClick={() => go('purchase_requirements')}>Buy</Button>
            </>}
            toolbar={<div className='space-y-2'>
                <div className='flex items-center gap-2'>
                    <div className='min-w-0 flex-1'><Segmented label='Purchases' value={tab} onChange={setTab} options={[{ value: 'me', label: 'For me', count: data?.actions.length }, { value: 'mine', label: 'Mine', count: data ? mine : undefined }, { value: 'all', label: 'All', count: data?.rows.length }]} /></div>
                    {tab !== 'me' && <button type='button' aria-label={table ? 'Show as cards' : 'Show as a table'} aria-pressed={table} onClick={() => setTable(!table)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft active:bg-panel'>{table ? <LayoutList className='h-5 w-5' /> : <Table2 className='h-5 w-5' />}</button>}
                </div>
                {tab !== 'me' && !table && <SearchField label='Search purchases' value={q} onChange={(e) => setQ(e.target.value)} placeholder='Item, number, supplier or person' />}
            </div>}
            bodyFlush={asTable}
        >
            {loading && !data ? <Spinner /> : error || !data ? <div className='space-y-2'><Alert tone='error'>{error || 'Could not load.'}</Alert><Button variant='secondary' onClick={reload}>Try again</Button></div> : asTable ? (
                <RichTable id='prc.purchases' tabKey={tab} columns={COLS} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => navigate(`${BASE}/${r.id}`)} empty='No purchases here.' fileName='purchases' height='h-full' rowClassName={(r) => (!r.done && !r.stopped && r.ageHours >= 48 ? 'bg-amber-500/10' : '')} />
            ) : tab === 'me' ? (
                data.actions.length ? (
                    <ul className='grid grid-cols-1 gap-2 lg:grid-cols-2'>
                        {data.actions.map((t) => (
                            <li key={`${t.kind}${t.refId}${t.label}`}>
                                <button type='button' onClick={() => go(taskLink(t))} className='flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-left active:bg-page'>
                                    <span className='min-w-0 flex-1'>
                                        <span className='block text-sm font-semibold text-ink'>{t.label}</span>
                                        <span className='block truncate text-xs text-muted'>{t.title}</span>
                                    </span>
                                    <span className={`shrink-0 text-xs ${t.ageHours >= 48 ? 'text-amber-400' : 'text-muted'}`}>{ageOf(t.ageHours)}</span>
                                    <ChevronRight className='h-5 w-5 shrink-0 text-muted' />
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : <Empty>Nothing is waiting for you.</Empty>
            ) : rows.length ? (
                <>
                    <ul className='grid grid-cols-1 gap-2 lg:grid-cols-2'>{rows.slice(0, more.n).map((r) => <Card key={r.id} r={r} stages={data.stages} />)}</ul>
                    <div ref={more.end} />
                </>
            ) : <Empty>{q ? 'Nothing matches your search.' : tab === 'mine' ? 'You have not asked for anything yet.' : 'No purchases yet.'}</Empty>}
        </Screen>
    );
}
