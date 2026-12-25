import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { useViewCurrency, type CurrencyInfo } from '../lib/viewCurrency';
import CurrencyView, { CurrencyNote } from '../components/CurrencyView';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { Screen, messageOf } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import { Facts, Section, money, todayIso } from './PoExtras';
import { Check, JournalLink, LimitsButton, StepSheet, Steps, Tile, cleanQty, qtyText, when, type Limits, type StepRow } from './movementUi';

// Stock from one warehouse to another: ask, approve, send, count on arrival. What is missing is decided by a third person.

const API = '/api/org/inv/transfers', BASE = 'organization_home/stock_transfers';
interface Line { no: number; materialId: string; number: string; name: string; uom: string; asked: number; sent: number; got: number; lost: number; back: number; left: number; value: number | null }
interface Transfer {
    id: string; status: string; statusLabel: string; version: number; test: boolean; fromId: string; fromName: string; toId: string; toName: string; reason: string; neededOn: string; currency: string; value: number | null; onTheWay: number | null; createdByName: string; createdAt: string; updatedAt: string; returnReason: string;
    lines: Line[]; steps: StepRow[]; dispatch: { byName: string; at: string; ref: string; journalId: string } | null; receipts: Array<{ no: number; byName: string; at: string; note: string; journalId: string }>; shortage: { note: string; value: number | null; outcome: string; journalId: string } | null; waitingFor: string;
    can: { edit: boolean; decide: boolean; dispatch: boolean; receive: boolean; cancel: boolean; why: string };
}
interface Row extends Transfer { late: boolean; items: number }
interface ListData { rows: Row[]; totals: { open: number; late: number; onTheWay: number; money: boolean }; view: CurrencyInfo; limits: Limits; can: { request: boolean } }
const tone = (s: string) => (s === 'received' ? 'brand' : s === 'short' ? 'danger' : ['cancelled'].includes(s) ? 'muted' : 'warn') as 'brand' | 'danger' | 'warn' | 'muted';
const COLS: Array<Column<Row>> = [
    { key: 'id', label: 'Transfer', value: (r) => r.id, render: (r) => <span className='font-semibold text-ink'>{r.id}{r.test ? ' (test)' : ''}</span> },
    { key: 'status', label: 'Status', value: (r) => r.statusLabel, render: (r) => <Badge tone={r.late ? 'danger' : tone(r.status)}>{r.statusLabel}{r.late ? ', late' : ''}</Badge> },
    { key: 'from', label: 'From', value: (r) => r.fromName }, { key: 'to', label: 'To', value: (r) => r.toName }, { key: 'need', label: 'Needed on', type: 'date', value: (r) => r.neededOn }, { key: 'items', label: 'Materials', type: 'number', value: (r) => r.items },
    { key: 'value', label: 'Value', type: 'number', value: (r) => r.value }, { key: 'cur', label: 'Currency', value: (r) => (r.value === null ? '' : r.currency) }, { key: 'reason', label: 'Reason', value: (r) => r.reason }, { key: 'by', label: 'Asked by', value: (r) => r.createdByName }, { key: 'at', label: 'Asked on', type: 'date', value: (r) => r.createdAt.slice(0, 10), hidden: true },
];

interface Mat { id: string; number: string; name: string; uom: string; available: number }
function Ask({ old, onBack, onDone }: { old?: Transfer; onBack: () => void; onDone: (id: string) => void }) {
    const [f, setF] = useState({ fromId: old?.fromId ?? '', toId: old?.toId ?? '', reason: old?.reason ?? '', neededOn: old && old.neededOn >= todayIso() ? old.neededOn : todayIso() });
    const [lines, setLines] = useState<Array<{ materialId: string; qty: string }>>(old ? old.lines.map((l) => ({ materialId: l.materialId, qty: String(l.asked) })) : [{ materialId: '', qty: '' }]);
    const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const { data, error, loading } = useLoad(() => callBackend<{ warehouses: Array<{ id: string; name: string; le: string; mine: boolean }>; materials: Mat[] }>(`${API}/options`, { fromId: f.fromId, toId: f.toId }), [f.fromId, f.toId]);
    const whs = data?.warehouses ?? [], from = whs.find((w) => w.id === f.fromId), to = whs.find((w) => w.id === f.toId), mats = data?.materials ?? [], ready = !!f.fromId && !!f.toId;
    const set = (i: number, p: Partial<{ materialId: string; qty: string }>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
    const wrong = lines.map((l) => { const m = mats.find((x) => x.id === l.materialId), q = Number(l.qty); return !l.materialId || !l.qty ? '' : !(q > 0) ? 'Enter a quantity above zero' : m && q > m.available ? `Only ${qtyText(m.available, m.uom)} is available` : ''; });
    const ok = ready && f.reason.trim().length >= 5 && f.neededOn >= todayIso() && lines.length > 0 && lines.every((l, i) => l.materialId && Number(l.qty) > 0 && !wrong[i]);
    const save = async () => { setBusy(true); setProblem(''); try { onDone((await callBackend<{ id: string }>(`${API}/save`, { ...f, ...(old ? { id: old.id, version: old.version } : {}), lines: lines.map((l) => ({ materialId: l.materialId, qty: Number(l.qty) })) })).id); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    return (
        <Screen title={old ? 'Correct the transfer' : 'Move stock'} eyebrow='Transfers' onBack={onBack} actions={<Button busy={busy} disabled={!ok} onClick={() => void save()}>Send for approval</Button>}>
            {(problem || error) && <Alert tone='error'>{problem || error}</Alert>}
            {!data && loading ? <Spinner /> : <>
                <Section title='Where'>
                    <SelectField label='From warehouse *' value={f.fromId} disabled={!!old} onChange={(e) => { setF({ ...f, fromId: e.target.value }); setLines([{ materialId: '', qty: '' }]); }}><option value=''>Choose</option>{whs.filter((w) => w.id !== f.toId && (!to || w.le === to.le)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</SelectField>
                    <SelectField label='To warehouse *' value={f.toId} disabled={!!old} onChange={(e) => { setF({ ...f, toId: e.target.value }); setLines([{ materialId: '', qty: '' }]); }}><option value=''>Choose</option>{whs.filter((w) => w.id !== f.fromId && (!from || w.le === from.le)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</SelectField>
                    {from && to && !from.mine && !to.mine && <Alert tone='warn'>You work in neither of these warehouses, so you cannot ask for this transfer.</Alert>}
                </Section>
                {ready && <Section title='What'>
                    {loading ? <Spinner /> : !mats.length ? <Alert tone='info'>No material is set up in both warehouses with stock available. Extend the material to the receiving warehouse first.</Alert> : <div className='space-y-4'>
                        {lines.map((l, i) => { const m = mats.find((x) => x.id === l.materialId); return (
                            <div key={i} className='space-y-2 border-b border-line pb-3 last:border-0'>
                                <SelectField label={`Material ${i + 1} *`} value={l.materialId} onChange={(e) => set(i, { materialId: e.target.value })}><option value=''>Choose</option>{mats.filter((x) => x.id === l.materialId || !lines.some((y) => y.materialId === x.id)).map((x) => <option key={x.id} value={x.id}>{x.number} {x.name}, {qtyText(x.available, x.uom)}</option>)}</SelectField>
                                <div className='flex items-end gap-2'><Field className='flex-1' label={`Quantity${m ? `, ${m.uom}` : ''} *`} inputMode='decimal' value={l.qty} error={wrong[i] || undefined} hint={m ? `${qtyText(m.available, m.uom)} available` : undefined} onChange={(e) => set(i, { qty: cleanQty(e.target.value) })} />
                                    {lines.length > 1 && <button type='button' aria-label={`Remove material ${i + 1}`} className='mb-5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft' onClick={() => setLines(lines.filter((_x, k) => k !== i))}><Trash2 className='h-5 w-5' /></button>}</div>
                            </div>); })}
                        {lines.length < Math.min(40, mats.length) && <Button variant='secondary' onClick={() => setLines([...lines, { materialId: '', qty: '' }])}><Plus className='h-4 w-4' /> Add a material</Button>}
                    </div>}
                </Section>}
                <Section title='Why and when'>
                    <Field label='Needed on *' type='date' min={todayIso()} value={f.neededOn} onChange={(e) => setF({ ...f, neededOn: e.target.value })} />
                    <Field label='Reason *' value={f.reason} maxLength={300} hint='At least 5 characters' onChange={(e) => setF({ ...f, reason: e.target.value })} />
                </Section>
            </>}
        </Screen>
    );
}

/** Quantities to send or to receive, ready filled. */
function Quantities({ t, kind, onClose, onDone }: { t: Transfer; kind: 'dispatch' | 'receive'; onClose: () => void; onDone: (m: string) => void }) {
    const out = kind === 'dispatch', open = t.lines.filter((l) => (out ? l.asked : l.left) > 0), top = (l: Line) => (out ? l.asked : l.left);
    const [q, setQ] = useState<Record<number, string>>(Object.fromEntries(open.map((l) => [l.no, String(top(l))])));
    const [sure, setSure] = useState(false), [ref, setRef] = useState(''), [note, setNote] = useState(''), [last, setLast] = useState(false);
    const bad = open.some((l) => q[l.no] === '' || Number(q[l.no]) > top(l)), less = open.some((l) => Number(q[l.no]) < top(l)), some = open.some((l) => Number(q[l.no]) > 0), missing = !out && less && last;
    return (
        <StepSheet title={out ? 'Send the goods' : 'Count what arrived'} action={out ? 'Send' : 'Receive'} onClose={onClose} onDone={onDone} ready={sure && !bad && (some || missing) && (out ? ref.trim().length >= 3 : !missing || note.trim().length >= 20)}
            run={async () => { await callBackend(`${API}/${kind}`, { id: t.id, version: t.version, confirm: sure, ref, note, last, lines: open.map((l) => ({ no: l.no, qty: Number(q[l.no]) })) }); return out ? 'Sent. The goods are on the way.' : missing ? 'Received. An approver decides on the missing goods.' : 'Received.'; }}>
            {open.map((l) => <Field key={l.no} label={`${l.number} ${l.name}, ${l.uom}`} inputMode='decimal' value={q[l.no]} hint={out ? `${qtyText(l.asked)} approved` : `${qtyText(l.left)} on the way`} error={Number(q[l.no]) > top(l) ? `At most ${qtyText(top(l))}` : undefined} onChange={(e) => setQ({ ...q, [l.no]: cleanQty(e.target.value) })} />)}
            {out && <Field label='Vehicle, driver or delivery note *' value={ref} maxLength={60} onChange={(e) => setRef(e.target.value)} />}
            {!out && less && <Check checked={last} onChange={setLast}>Nothing more will arrive</Check>}
            {!out && <TextArea label={missing ? 'What did you find? *' : 'Note'} rows={2} maxLength={300} value={note} hint={missing ? 'At least 20 characters' : undefined} onChange={(e) => setNote(e.target.value)} />}
            <Check checked={sure} onChange={setSure}>{out ? 'The goods left the warehouse' : 'I counted the goods'}</Check>
        </StepSheet>
    );
}
function Decide({ t, onClose, onDone }: { t: Transfer; onClose: () => void; onDone: (m: string) => void }) {
    const short = t.status === 'short', [what, setWhat] = useState(t.shortage?.outcome || ''), [note, setNote] = useState(''), n = note.trim().length;
    const send = async (action: string) => { const r = await callBackend<{ status: string }>(`${API}/decide`, { id: t.id, version: t.version, action, note }); return r.status === 'approved' ? 'Approved. The store can send the goods.' : r.status === 'returned' ? 'Returned to the requester.' : r.status === 'received' ? 'Decided and recorded.' : r.status === 'in_transit' ? 'The goods are expected again.' : 'Approved. The next level decides now.'; };
    if (!short) return (
        <StepSheet title='Approve the transfer' action='Approve' ready run={() => send('approve')} second={{ label: 'Return', ready: n >= 10, run: () => send('return') }} onClose={onClose} onDone={onDone}>
            <Facts rows={[['From', t.fromName], ['To', t.toName], ['Materials', String(t.lines.length)], ['Value', money(t.value, t.currency)], ['Reason', t.reason]]} />
            <TextArea label='Note' rows={2} maxLength={400} value={note} hint='To return it, give a reason of 10 characters or more.' onChange={(e) => setNote(e.target.value)} />
        </StepSheet>
    );
    return (
        <StepSheet title='Decide on the missing goods' action='Confirm' ready={!!what && n >= (what === 'wait' ? 10 : 20)} run={() => send(what)} onClose={onClose} onDone={onDone}>
            <ul className='space-y-1 text-sm text-ink'>{t.lines.filter((l) => l.left > 0).map((l) => <li key={l.no}>{l.number} {l.name}: {qtyText(l.left, l.uom)}</li>)}</ul>
            {t.shortage && <p className='text-sm text-soft'>{t.shortage.note} {t.shortage.value !== null && `Value: ${money(t.shortage.value, t.currency)}.`}</p>}
            <SelectField label='What happened? *' value={what} onChange={(e) => setWhat(e.target.value)}><option value=''>Choose</option><option value='lost'>They are lost: charge stock differences</option><option value='back'>They are back in the sending warehouse</option><option value='wait'>They are still expected</option></SelectField>
            <TextArea label='Explanation *' rows={3} maxLength={400} value={note} hint={`At least ${what === 'wait' ? 10 : 20} characters`} onChange={(e) => setNote(e.target.value)} />
        </StepSheet>
    );
}
function Detail({ id, notice, onNotice }: { id: string; notice: string; onNotice: (m: string) => void }) {
    const { data, error, reload } = useLoad(() => callBackend<{ transfer: Transfer }>(`${API}/get`, { id }), [id]);
    const [sheet, setSheet] = useState<'' | 'decide' | 'dispatch' | 'receive' | 'cancel' | 'edit'>(''), [note, setNote] = useState('');
    const t = data?.transfer, done = (m: string) => { setSheet(''); setNote(''); onNotice(m); reload(); };
    const cols = useMemo<Array<Column<Line>>>(() => [
        { key: 'name', label: 'Material', value: (l) => `${l.number} ${l.name}`, render: (l) => <span className='text-ink'>{l.number} {l.name}</span> }, { key: 'uom', label: 'Unit', value: (l) => l.uom }, { key: 'asked', label: 'Asked', type: 'number', value: (l) => l.asked }, { key: 'sent', label: 'Sent', type: 'number', value: (l) => l.sent }, { key: 'got', label: 'Received', type: 'number', value: (l) => l.got },
        { key: 'left', label: 'On the way', type: 'number', value: (l) => l.left }, { key: 'lost', label: 'Lost', type: 'number', value: (l) => l.lost }, { key: 'back', label: 'Came back', type: 'number', value: (l) => l.back }, { key: 'value', label: 'Value', type: 'number', value: (l) => l.value },
    ], []);
    if (!t) return <Screen title={id} eyebrow='Transfers' onBack={() => navigate(BASE)}>{error ? <Alert tone='error'>{error}</Alert> : <Spinner />}</Screen>;
    if (sheet === 'edit') return <Ask old={t} onBack={() => setSheet('')} onDone={() => done('Sent for approval.')} />;
    const main = t.can.decide ? <Button onClick={() => setSheet('decide')}>{t.status === 'short' ? 'Decide' : 'Approve'}</Button> : t.can.dispatch ? <Button onClick={() => setSheet('dispatch')}>Send</Button> : t.can.receive ? <Button onClick={() => setSheet('receive')}>Receive</Button> : t.can.edit ? <Button onClick={() => setSheet('edit')}>Correct</Button> : null;
    return (
        <Screen title={t.id} eyebrow='Transfers' subtitle={`${t.fromName} to ${t.toName}`} onBack={() => { onNotice(''); navigate(BASE); }} actions={<>{main}{t.can.cancel && <Button variant='secondary' onClick={() => setSheet('cancel')}>Cancel</Button>}</>}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {t.test && <Alert tone='warn'>Test transfer: no stock moves and nothing is posted.</Alert>}
            {t.status === 'returned' && <Alert tone='warn'>Returned: {t.returnReason}</Alert>}
            {!main && t.can.why && <Alert tone='info'>{t.can.why}</Alert>}
            <Section title='Transfer' right={<Badge tone={tone(t.status)}>{t.statusLabel}</Badge>}>
                <Facts rows={[['Number', t.id], ['From', t.fromName], ['To', t.toName], ['Needed on', t.neededOn], ['Reason', t.reason], ['Asked by', `${t.createdByName}, ${when(t.createdAt)}`], ['Value', money(t.value, t.currency)], ['Still on the way', t.onTheWay ? money(t.onTheWay, t.currency) : ''], ['Waiting for', t.waitingFor]].filter((r) => r[1]) as Array<[string, string]>} />
            </Section>
            <RichTable id='inv.transfer.lines' title='Materials' fileName={`${t.id}-materials`} columns={cols} rows={t.lines} rowKey={(l) => String(l.no)} mobileRecordFields={['name', 'uom', 'asked', 'sent', 'got', 'left']} height='h-80' />
            {t.steps.length > 0 && <Section title={t.status === 'short' ? 'Approval of the missing goods' : 'Approval'}><Steps steps={t.steps} /></Section>}
            {(t.dispatch || t.receipts.length > 0) && <Section title='On the way'>
                <ul className='divide-y divide-line text-sm text-ink'>
                    {t.dispatch && <li className='py-2'>Sent by {t.dispatch.byName}, {when(t.dispatch.at)}<span className='block text-xs text-muted'>{t.dispatch.ref}</span><JournalLink id={t.dispatch.journalId} /></li>}
                    {t.receipts.map((r) => <li key={r.no} className='py-2'>Counted by {r.byName}, {when(r.at)}{r.note && <span className='block text-xs text-muted'>{r.note}</span>}<JournalLink id={r.journalId} /></li>)}
                    {t.shortage && t.shortage.journalId && <li className='py-2'>Missing goods: {t.shortage.outcome === 'lost' ? 'lost' : 'back in stock'}<JournalLink id={t.shortage.journalId} /></li>}
                </ul>
            </Section>}
            {sheet === 'decide' && <Decide t={t} onClose={() => setSheet('')} onDone={done} />}
            {(sheet === 'dispatch' || sheet === 'receive') && <Quantities t={t} kind={sheet} onClose={() => setSheet('')} onDone={done} />}
            {sheet === 'cancel' && <StepSheet title='Cancel the transfer' action='Cancel transfer' ready={note.trim().length >= 10} run={async () => { await callBackend(`${API}/cancel`, { id: t.id, version: t.version, note }); return 'Cancelled.'; }} onClose={() => setSheet('')} onDone={done}><TextArea label='Reason *' rows={2} maxLength={300} value={note} hint='At least 10 characters' onChange={(e) => setNote(e.target.value)} /></StepSheet>}
        </Screen>
    );
}
export default function StockTransfers({ id }: { id?: string }) {
    const [notice, setNotice] = useState('');
    if (id === 'new') return <Ask onBack={() => navigate(BASE)} onDone={(x) => { setNotice('Sent for approval.'); navigate(`${BASE}/${x}`); }} />;
    return id ? <Detail key={id} id={id} notice={notice} onNotice={setNotice} /> : <List notice={notice} onNotice={setNotice} />;
}
function List({ notice, onNotice }: { notice: string; onNotice: (m: string) => void }) {
    const choice = useViewCurrency(), { data, error, loading, reload } = useLoad(() => callBackend<ListData>(`${API}/list`, { ...choice }), [choice.viewCurrency, choice.rateBasis]);
    return (
        <Screen title='Transfers' subtitle='Stock between warehouses' onBack={() => navigate('organization_home')} actions={data && <>{data.can.request && <Button onClick={() => navigate(`${BASE}/new`)}><Plus className='h-4 w-4' /> Move stock</Button>}<LimitsButton limits={data.limits} api={`${API}/limits`} onDone={(m) => { onNotice(m); reload(); }} /></>}>
            {error && <Alert tone='error'>{error}</Alert>}{notice && <Alert tone='success'>{notice}</Alert>}
            {!data ? loading && <Spinner /> : <>
                {data.totals.money && <div className='flex justify-end'><CurrencyView info={data.view} /></div>}
                <div className='grid grid-cols-2 gap-2 sm:grid-cols-3'><Tile label='Open' value={String(data.totals.open)} /><Tile label='Late' value={String(data.totals.late)} tone={data.totals.late ? 'text-red-400' : ''} />{data.totals.money && <Tile label='Value on the way' value={money(data.totals.onTheWay, data.view.currency)} />}</div>
                <CurrencyNote info={data.view} />
                <RichTable id='inv.transfers' title='Transfers' fileName='stock-transfers' columns={COLS} rows={data.rows} rowKey={(r) => r.id} onRowClick={(r) => { onNotice(''); navigate(`${BASE}/${r.id}`); }} mobileRecordFields={['id', 'status', 'from', 'to']} empty='No transfer yet. Move stock when another warehouse needs it.' />
            </>}
        </Screen>
    );
}
