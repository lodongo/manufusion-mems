import { useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, TextArea } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { Screen, Segmented, messageOf } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { fmtDate } from '../admin/format';
import { Facts, Section, money } from './PoExtras';

// Suppliers, owners and directors against the official sanctions and exclusion lists: who is clear, what waits, and why.

const API = '/api/org/procurement/screening';
export const SCREEN_BASE = 'organization_home/supplier_screening';
export type ScreenState = 'clear' | 'review' | 'blocked' | 'unchecked';
export const STATE_LABEL: Record<ScreenState, string> = { clear: 'Clear', review: 'Possible match', blocked: 'Blocked', unchecked: 'Not compared yet' };
export const stateTone = (s: string) => (s === 'clear' ? 'brand' : s === 'blocked' ? 'danger' : 'warn') as 'brand' | 'danger' | 'warn';
interface Row { id: string; name: string; country: string; state: ScreenState; waiting: number; topScore: number; owners: number; checkedAt: string; vendorStatus: string }
interface ListRow { key: string; name: string; publisher: string; page: string; credit: string; count: number; loadedAt: string; error: string; stale: boolean }
interface ListData { rows: Row[]; lists: ListRow[]; can: { decide: boolean; senior: boolean; run: boolean } }
interface Hit { key: string; source: string; page: string; ref: string; kind: string; listed: string; note: string; subject: string; role: string; score: number; status: string; statusLabel: string; offList: boolean; wasSame: boolean; second: boolean; first: { byName: string; at: string; reason: string }; decided: { byName: string; at: string; reason: string; compared: string[] }; why: string }
interface Order { id: string; base: string; status: string; total: number; currency: string; received: boolean; decision: string; byName: string; at: string; reason: string }
interface Detail { id: string; name: string; state: ScreenState; checkedAt: string; subjects: Array<{ name: string; role: string }>; ownersMissing: boolean; hits: Hit[]; orders: Order[]; senior: boolean; compared: string[]; history: Array<{ at: string; byName: string; action: string; note: string }> }
const COLS: Array<Column<Row>> = [
    { key: 'name', label: 'Supplier', value: (r) => r.name, render: (r) => <span className='font-semibold text-ink'>{r.name}</span> },
    { key: 'state', label: 'Result', value: (r) => STATE_LABEL[r.state], render: (r) => <Badge tone={stateTone(r.state)}>{STATE_LABEL[r.state]}</Badge> },
    { key: 'waiting', label: 'To decide', type: 'number', value: (r) => r.waiting },
    { key: 'score', label: 'Closest match %', type: 'number', value: (r) => r.topScore || null },
    { key: 'owners', label: 'Owners and directors', type: 'number', value: (r) => r.owners },
    { key: 'country', label: 'Country', value: (r) => r.country },
    { key: 'at', label: 'Compared', type: 'date', value: (r) => r.checkedAt, render: (r) => (r.checkedAt ? fmtDate(r.checkedAt) : '') },
    { key: 'id', label: 'Number', value: (r) => r.id, hidden: true },
];

function Lists({ data, reload }: { data: ListData; reload: () => void }) {
    const [busy, setBusy] = useState('');
    const [problem, setProblem] = useState('');
    const load = async (key: string) => { setBusy(key); setProblem(''); try { const r = await callBackend<{ ok: boolean }>(`${API}/run`, { list: key }); if (!r.ok) setProblem('The list could not be read now. The last good copy stays in use.'); reload(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(''); } };
    return (
        <div className='space-y-3'>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <ul className='grid gap-3 md:grid-cols-2'>{data.lists.map((l) => (
                <li key={l.key} className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                    <div className='flex items-start justify-between gap-2'><h2 className='text-sm font-semibold text-ink'>{l.name}</h2><Badge tone={l.stale ? 'warn' : 'brand'}>{!l.loadedAt ? 'Not loaded' : l.stale ? 'Out of date' : 'Up to date'}</Badge></div>
                    <p className='text-xs text-muted'>{l.publisher}{l.loadedAt ? `. ${l.count.toLocaleString()} names, loaded ${new Date(l.loadedAt).toLocaleString()}` : ''}</p>
                    {l.error && <p className='text-xs text-amber-500'>{l.error}</p>}
                    {l.credit && <p className='text-xs text-muted'>{l.credit}</p>}
                    <div className='flex flex-wrap gap-2'>{data.can.run && <Button variant='secondary' busy={busy === l.key} disabled={!!busy} onClick={() => void load(l.key)}><RefreshCw className='mr-1 h-4 w-4' /> Load now</Button>}<a href={l.page} target='_blank' rel='noreferrer' className='flex min-h-11 items-center gap-1 px-2 text-sm text-brand'>Official page <ExternalLink className='h-4 w-4' /></a></div>
                </li>
            ))}</ul>
        </div>
    );
}

function Decide({ d, hits, onClose, onDone }: { d: Detail; hits: Hit[]; onClose: () => void; onDone: (m: string) => void }) {
    const [verdict, setVerdict] = useState<'different' | 'same'>('different');
    const [ticks, setTicks] = useState<string[]>([]);
    const [reason, setReason] = useState('');
    const [sure, setSure] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const second = hits.some((h) => h.second && h.status !== 'clearing');
    const missing = [!ticks.length ? 'What you compared' : '', reason.trim().length < 20 ? 'Your reason (20+ characters)' : '', !sure ? 'Your confirmation' : ''].filter(Boolean);
    const save = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/decide`, { vendorId: d.id, keys: hits.map((h) => h.key), verdict, compared: ticks, reason, confirm: sure }); onDone(verdict === 'same' ? 'Match confirmed. The supplier is blocked.' : second ? 'Set aside. A second person must agree.' : 'Set aside.'); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title={hits.length === 1 ? hits[0].listed : `${hits.length} possible matches`} onClose={onClose} footer={<div className='w-full space-y-2'>{missing.length > 0 && <p className='text-xs text-soft'>Still needed: {missing.join('; ')}</p>}<Button className='w-full' variant={verdict === 'same' ? 'danger' : 'primary'} busy={busy} disabled={!!missing.length} onClick={() => void save()}>{verdict === 'same' ? 'Confirm and block' : 'Set aside'}</Button></div>}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Segmented label='Decision' value={verdict} onChange={setVerdict} options={[{ value: 'different', label: 'Not the same party' }, { value: 'same', label: 'Same party' }]} />
            {verdict === 'same' ? <Alert tone='warn'>Awards, orders and payments stop at once. A different senior person decides about open orders.</Alert> : second && <Alert tone='info'>This match is very close, so a second person must agree.</Alert>}
            <fieldset className='space-y-1'><legend className='text-sm text-soft'>What did you compare? *</legend>{d.compared.map((c) => <label key={c} className='flex min-h-11 items-center gap-3 text-sm text-ink'><input type='checkbox' className='h-5 w-5 accent-emerald-500' checked={ticks.includes(c)} onChange={(e) => setTicks(e.target.checked ? [...ticks, c] : ticks.filter((x) => x !== c))} />{c}</label>)}</fieldset>
            <TextArea label='Reason *' value={reason} maxLength={600} onChange={(e) => setReason(e.target.value)} />
            <label className='flex min-h-11 items-center gap-3 text-sm text-ink'><input type='checkbox' className='h-5 w-5 accent-emerald-500' checked={sure} onChange={(e) => setSure(e.target.checked)} />I compared these details myself</label>
        </Sheet>
    );
}
function OrderDecision({ d, order, onClose, onDone }: { d: Detail; order: Order; onClose: () => void; onDone: (m: string) => void }) {
    const [decision, setDecision] = useState<'stop' | 'deliver'>('stop');
    const [reason, setReason] = useState('');
    const [sure, setSure] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const save = async () => { setBusy(true); setProblem(''); try { onDone((await callBackend<{ next: string }>(`${API}/order`, { vendorId: d.id, order: order.id, decision, reason, confirm: sure })).next); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title={order.id} onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={reason.trim().length < 20 || !sure} onClick={() => void save()}>Save the decision</Button>}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Segmented label='Decision' value={decision} onChange={setDecision} options={[{ value: 'stop', label: 'Stop the order' }, { value: 'deliver', label: 'Take in shipped goods' }]} />
            <p className='text-sm text-soft'>{decision === 'stop' ? 'The buyer cancels the order.' : 'Only goods already on their way are received. Payment stays blocked.'}</p>
            <TextArea label='Reason (20+ characters) *' value={reason} maxLength={600} onChange={(e) => setReason(e.target.value)} />
            <label className='flex min-h-11 items-center gap-3 text-sm text-ink'><input type='checkbox' className='h-5 w-5 accent-emerald-500' checked={sure} onChange={(e) => setSure(e.target.checked)} />I checked what the law allows</label>
        </Sheet>
    );
}

function DetailView({ id }: { id: string }) {
    const { data: d, error, loading, reload } = useLoad(() => callBackend<Detail>(`${API}/get`, { vendorId: id }), [id]);
    const [pick, setPick] = useState<string[]>([]);
    const [open, setOpen] = useState(false);
    const [order, setOrder] = useState<Order | null>(null);
    const [notice, setNotice] = useState('');
    if (loading && !d) return <Spinner />;
    if (error || !d) return <Alert tone='error'>{error || 'The supplier could not be loaded.'}</Alert>;
    const mine = d.hits.filter((h) => !h.why && h.status !== 'different'), chosen = mine.filter((h) => pick.includes(h.key));
    const done = (m: string) => { setNotice(m); setOpen(false); setOrder(null); setPick([]); reload(); };
    return (
        <Screen title={d.name} eyebrow='Supplier screening' subtitle={d.checkedAt ? `Compared ${new Date(d.checkedAt).toLocaleString()}` : 'Not compared yet'} onBack={() => navigate(SCREEN_BASE)} actions={mine.length > 0 ? <Button disabled={!chosen.length} onClick={() => setOpen(true)}>{chosen.length > 1 ? `Decide ${chosen.length}` : 'Decide'}</Button> : undefined}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <div className='flex flex-wrap items-center gap-2'><Badge tone={stateTone(d.state)}>{STATE_LABEL[d.state]}</Badge>{d.state === 'review' && <span className='text-sm text-soft'>Nothing new is awarded, ordered or paid until this is decided.</span>}{d.state === 'blocked' && <span className='text-sm text-soft'>Awards, orders and payments are blocked.</span>}</div>
            {d.ownersMissing && <Alert tone='warn'>No owner or director is recorded, so only the company names were compared. Add them in Vendors.</Alert>}
            {mine.length > 1 && <button type='button' className='min-h-11 text-sm text-brand' onClick={() => setPick(chosen.length === mine.length ? [] : mine.map((h) => h.key))}>{chosen.length === mine.length ? 'Clear the choice' : `Choose all ${mine.length}`}</button>}
            <ul className='space-y-3'>{d.hits.map((h) => (
                <li key={h.key} className={`rounded-2xl border bg-panel p-3 ${h.status === 'same' ? 'border-red-500/60' : h.status === 'different' ? 'border-line' : 'border-amber-500/50'}`}>
                    <div className='flex items-start gap-3'>
                        {!h.why && h.status !== 'different' && <input type='checkbox' aria-label={`Choose ${h.listed}`} className='mt-1 h-5 w-5 shrink-0 accent-emerald-500' checked={pick.includes(h.key)} onChange={(e) => setPick(e.target.checked ? [...pick, h.key] : pick.filter((x) => x !== h.key))} />}
                        <div className='min-w-0 flex-1 space-y-1'>
                            <div className='flex flex-wrap items-center justify-between gap-2'><h2 className='break-words text-sm font-semibold text-ink'>{h.listed}</h2><Badge tone={h.status === 'different' ? 'muted' : h.status === 'same' ? 'danger' : 'warn'}>{h.statusLabel}</Badge></div>
                            <p className='text-sm text-soft'>{h.score}% like {h.role.toLowerCase()} “{h.subject}”</p>
                            <p className='text-xs text-muted'>{h.source}, reference {h.ref}{h.note ? `. ${h.note}` : ''}{h.offList ? '. No longer on the list' : ''}</p>
                            {h.first.byName && h.status === 'clearing' && <p className='text-xs text-soft'>{h.first.byName} set it aside: {h.first.reason}</p>}
                            {h.decided.byName && ['different', 'same'].includes(h.status) && <p className='text-xs text-soft'>{h.decided.byName}, {fmtDate(h.decided.at)}: {h.decided.reason}</p>}
                            {h.why && h.status !== 'different' && <p className='text-xs text-muted'>{h.why}</p>}
                            <a href={h.page} target='_blank' rel='noreferrer' className='inline-flex min-h-11 items-center gap-1 text-sm text-brand'>Open the official list <ExternalLink className='h-4 w-4' /></a>
                        </div>
                    </div>
                </li>
            ))}</ul>
            {!d.hits.length && d.checkedAt && <Alert tone='success'>Nothing on the lists resembles these names.</Alert>}
            {d.orders.length > 0 && <Section title='Open orders'><ul className='divide-y divide-line'>{d.orders.map((x) => <li key={x.id} className='flex flex-wrap items-center justify-between gap-2 py-2'><div className='min-w-0 text-sm'><p className='text-ink'>{x.id}</p><p className='text-xs text-muted'>{money(x.total, x.currency)}{x.received ? ', partly received' : ''}{x.decision ? `. ${x.byName}: ${x.decision === 'stop' ? 'stop the order' : 'take in shipped goods'}. ${x.reason}` : ''}</p></div>{d.senior ? <Button variant='secondary' onClick={() => setOrder(x)}>{x.decision ? 'Change' : 'Decide'}</Button> : !x.decision && <Badge tone='warn'>Waiting for a senior decision</Badge>}</li>)}</ul></Section>}
            <Section title='Names compared'><Facts rows={d.subjects.map((s): [string, string] => [s.role, s.name])} /></Section>
            {d.history.length > 0 && <Section title='History'><ul className='space-y-2 text-sm'>{d.history.slice(0, 30).map((h, i) => <li key={i}><p className='text-ink'>{h.action}, {h.byName}</p><p className='text-xs text-muted'>{new Date(h.at).toLocaleString()}{h.note ? `. ${h.note}` : ''}</p></li>)}</ul></Section>}
            {open && chosen.length > 0 && <Decide d={d} hits={chosen} onClose={() => setOpen(false)} onDone={done} />}
            {order && <OrderDecision d={d} order={order} onClose={() => setOrder(null)} onDone={done} />}
        </Screen>
    );
}

export default function SupplierScreening({ id }: { id?: string }) {
    const { data, error, loading, reload } = useLoad(() => (id ? Promise.resolve(null) : callBackend<ListData>(`${API}/list`)), [id]);
    const [view, setView] = useState<'suppliers' | 'lists'>('suppliers');
    if (id) return <DetailView id={id} />;
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Supplier screening could not be loaded.'}</Alert>;
    const old = data.lists.filter((l) => l.stale), waiting = data.rows.filter((r) => ['review', 'unchecked'].includes(r.state)).length;
    return (
        <Screen title='Supplier screening' eyebrow='Procurement' subtitle={waiting ? `${waiting} supplier(s) wait for a decision or a first comparison` : 'Every supplier is decided'} bodyClassName='flex flex-col' toolbar={<Segmented label='View' value={view} onChange={setView} options={[{ value: 'suppliers', label: 'Suppliers', count: data.rows.length }, { value: 'lists', label: 'Official lists', count: data.lists.length }]} />}>
            {old.length > 0 && <Alert tone='warn'>Not up to date: {old.map((l) => l.name).join(', ')}. MEMS tries again every hour.</Alert>}
            {view === 'lists' ? <Lists data={data} reload={reload} /> : <RichTable id='prc.screening' mobileRecordFields={['name', 'state', 'waiting', 'at']} columns={COLS} rows={data.rows} rowKey={(r) => r.id} onRowClick={(r) => navigate(`${SCREEN_BASE}/${r.id}`)} empty='No supplier is registered yet.' fileName='supplier-screening' height='min-h-0 flex-1' />}
        </Screen>
    );
}
