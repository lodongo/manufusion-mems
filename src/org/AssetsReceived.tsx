import { useState } from 'react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { Screen, messageOf } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { Facts, Section, money, todayIso } from './PoExtras';

// Every asset received on a purchase order: first an asset record for each unit, then its cost moves to fixed assets.

const API = '/api/org/ast/received';
const BASE = 'organization_home/asset_received';
interface Row {
    id: string; poId: string; recNo: string; lineNo: number; date: string; item: string; itemCode: string; quantity: number; units: number; unit: string; costCenterId: string; costCenterName: string; vendorName: string; currency: string; value: number | null; baseValue: number | null; investment: string;
    tags: Array<{ tag: string; name: string }>; missing: number; planned: string[]; status: string; why: string; can: { register: boolean; capitalize: boolean; decide: boolean };
    capital: { status: string; amount: number | null; waitingFor: string; journalId: string; note: string; returnReason: string; inService: string; life: number } | null;
}
const tone = (s: string) => (s === 'Capitalized' ? 'brand' : s === 'To register' || s === 'Partly registered' ? 'warn' : 'muted') as 'brand' | 'warn' | 'muted';
const COLS: Array<Column<Row>> = [
    { key: 'item', label: 'Asset', value: (r) => r.item, render: (r) => <span className='font-semibold text-ink'>{r.item}</span> },
    { key: 'status', label: 'Next step', value: (r) => r.status, render: (r) => <Badge tone={tone(r.status)}>{r.status}</Badge> },
    { key: 'qty', label: 'Units', type: 'number', value: (r) => r.units }, { key: 'missing', label: 'Without a record', type: 'number', value: (r) => r.missing },
    { key: 'rec', label: 'Receipt', value: (r) => r.recNo }, { key: 'po', label: 'Order', value: (r) => r.poId }, { key: 'date', label: 'Received', type: 'date', value: (r) => r.date }, { key: 'vendor', label: 'Supplier', value: (r) => r.vendorName },
    { key: 'cc', label: 'Cost center', value: (r) => r.costCenterName }, { key: 'value', label: 'Value', type: 'number', value: (r) => r.baseValue }, { key: 'inv', label: 'Investment', value: (r) => r.investment, hidden: true },
];

function Register({ r, onClose, onDone }: { r: Row; onClose: () => void; onDone: (m: string) => void }) {
    const { data, error } = useLoad(() => callBackend<{ classes: Array<{ code: string; name: string }> }>(`${API}/classes`, { id: r.id }), [r.id]);
    const [f, setF] = useState({ classCode: r.itemCode, name: r.item.slice(0, 80), count: String(Math.min(r.missing, 20)) });
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    // Assets planned for the project keep their number, class and specification.
    const n = Number(f.count), all = r.planned.length >= n && n > 0, save = async () => { setBusy(true); setProblem(''); try { const x = await callBackend<{ tags: string[] }>(`${API}/register`, { id: r.id, classCode: f.classCode, name: f.name, count: n }); onDone(`${x.tags.join(', ')} created. Complete the details and send them for approval.`); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title='Create the asset records' onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={(!all && (!f.classCode || f.name.trim().length < 2)) || !(n >= 1 && n <= Math.min(r.missing, 20))} onClick={() => void save()}>{all ? (n > 1 ? `Register ${n} planned assets` : 'Register the planned asset') : n > 1 ? `Create ${n} records` : 'Create the record'}</Button>}>
            <div className='space-y-3'>
                {(problem || error) && <Alert tone='error'>{problem || error}</Alert>}
                {r.planned.length > 0 && <Alert tone='info'>Planned for the project: {r.planned.join(', ')}. They keep their number and specification.</Alert>}
                {!all && (!data ? <Spinner /> : <SelectField label='Asset class *' value={f.classCode} onChange={(e) => setF({ ...f, classCode: e.target.value })}><option value=''>Choose</option>{data.classes.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</SelectField>)}
                {!all && <Field label='Asset name *' value={f.name} maxLength={80} hint={r.units > 1 ? 'Each unit gets a number after the name.' : undefined} onChange={(e) => setF({ ...f, name: e.target.value })} />}
                <Field label='How many now? *' inputMode='numeric' value={f.count} hint={`${r.missing} of ${r.units} have no record yet`} onChange={(e) => setF({ ...f, count: e.target.value.replace(/\D/g, '') })} />
            </div>
        </Sheet>
    );
}
function Capitalize({ r, currency, onClose, onDone }: { r: Row; currency: string; onClose: () => void; onDone: (m: string) => void }) {
    const [f, setF] = useState({ inService: todayIso(), life: r.capital?.life ? String(r.capital.life) : '', residualPct: '0', method: 'straight_line', note: '' });
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const save = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/capitalize`, { id: r.id, ...f, life: Number(f.life), residualPct: Number(f.residualPct || 0) }); onDone('Sent for approval.'); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title='Capitalize' onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={!f.inService || !(Number(f.life) >= 0.5) || f.note.trim().length < 20} onClick={() => void save()}>Send for approval</Button>}>
            <div className='space-y-3'>
                {problem && <Alert tone='error'>{problem}</Alert>}
                <p className='text-sm text-soft'>{money(r.baseValue, currency)} moves from assets received to fixed assets, shared equally over {r.tags.length} asset(s).</p>
                <div className='grid grid-cols-2 gap-3'>
                    <Field label='In service from *' type='date' min={r.date} max={todayIso()} value={f.inService} onChange={(e) => setF({ ...f, inService: e.target.value })} />
                    <Field label='Useful life, years *' inputMode='decimal' value={f.life} onChange={(e) => setF({ ...f, life: e.target.value.replace(/[^\d.]/g, '') })} />
                    <Field label='Residual value, %' inputMode='decimal' value={f.residualPct} onChange={(e) => setF({ ...f, residualPct: e.target.value.replace(/[^\d.]/g, '') })} />
                    <SelectField label='Depreciation' value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}><option value='straight_line'>Straight line</option><option value='reducing_balance'>Reducing balance</option></SelectField>
                </div>
                <TextArea label='Why is this an asset and not an expense? *' rows={3} maxLength={500} value={f.note} hint='At least 20 characters' onChange={(e) => setF({ ...f, note: e.target.value })} />
            </div>
        </Sheet>
    );
}
function Detail({ r, currency, onBack, onDone }: { r: Row; currency: string; onBack: () => void; onDone: (m: string) => void }) {
    const [sheet, setSheet] = useState<'' | 'register' | 'capital'>('');
    const [note, setNote] = useState('');
    const [sure, setSure] = useState(false);
    const [busy, setBusy] = useState('');
    const [problem, setProblem] = useState('');
    const decide = async (action: string) => { setBusy(action); setProblem(''); try { const x = await callBackend<{ status: string; posted?: boolean }>(`${API}/decide`, { id: r.id, action, note, confirm: sure }); onDone(action === 'return' ? 'Returned.' : x.status === 'posted' ? (x.posted ? 'Capitalized and posted.' : 'Capitalized. Finance is not live, so nothing was posted.') : 'Approved at your level.'); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(''); } };
    return (
        <Screen title={r.item} eyebrow='Assets received' subtitle={`${r.recNo}, ${r.poId}`} onBack={onBack}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Section title='Receipt' right={<Badge tone={tone(r.status)}>{r.status}</Badge>}>
                <Facts rows={[['Supplier', r.vendorName], ['Received', r.date], ['Quantity', `${r.quantity} ${r.unit}`], ['Cost center', r.costCenterName], ['Value', money(r.baseValue, currency)], ['Investment', r.investment], ['Order', <button key='po' type='button' className='min-h-11 text-brand' onClick={() => navigate(`organization_home/procurement_orders/${r.poId}`)}>{r.poId}</button>]]} />
            </Section>
            <Section title={`Asset records, ${r.units - r.missing} of ${r.units}`}>
                <ul className='divide-y divide-line'>{r.tags.map((t) => <li key={t.tag}><button type='button' className='flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm' onClick={() => navigate(`organization_home/assets/${t.tag}`)}><span className='text-ink'>{t.name}</span><span className='font-mono text-xs text-brand'>{t.tag}</span></button></li>)}</ul>
                {r.can.register ? <Button onClick={() => setSheet('register')}>Create {r.missing > 1 ? 'the records' : 'the record'}</Button> : r.missing > 0 && <p className='text-xs text-muted'>An asset clerk creates the missing records.</p>}
            </Section>
            {(r.capital || r.can.capitalize) && <Section title='Capitalization'>
                {r.capital?.returnReason && r.capital.status === 'returned' && <Alert tone='warn'>Returned: {r.capital.returnReason}</Alert>}
                {r.capital && <Facts rows={[['Amount', money(r.capital.amount, currency)], ['In service from', r.capital.inService], ['Useful life', `${r.capital.life} years`], ['Reason', r.capital.note], ['Waiting for', r.capital.waitingFor], ['Journal', r.capital.journalId]]} />}
                {r.can.capitalize && <Button onClick={() => setSheet('capital')}>{r.capital ? 'Prepare it again' : 'Capitalize'}</Button>}
                {r.can.decide && <>
                    <Field label='Note' value={note} maxLength={400} hint='A reason of 10 characters or more is needed to return it.' onChange={(e) => setNote(e.target.value)} />
                    <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='I checked it' checked={sure} onChange={setSure} /><span>I checked the cost, the assets and the accounting treatment.</span></div>
                    <div className='flex gap-2'><Button className='flex-1' busy={busy === 'approve'} disabled={!sure} onClick={() => void decide('approve')}>Approve</Button><Button variant='secondary' busy={busy === 'return'} disabled={note.trim().length < 10} onClick={() => void decide('return')}>Return</Button></div>
                </>}
                {!r.can.decide && r.why && <p className='text-xs text-muted'>{r.why}</p>}
            </Section>}
            {sheet === 'register' && <Register r={r} onClose={() => setSheet('')} onDone={(m) => { setSheet(''); onDone(m); }} />}
            {sheet === 'capital' && <Capitalize r={r} currency={currency} onClose={() => setSheet('')} onDone={(m) => { setSheet(''); onDone(m); }} />}
        </Screen>
    );
}
export default function AssetsReceived({ id }: { id?: string }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<{ rows: Row[]; currency: string }>(`${API}/list`), []);
    const [notice, setNotice] = useState('');
    const r = id ? data?.rows.find((x) => x.id === id) : undefined, done = (m: string) => { setNotice(m); reload(); };
    if (id && r) return <>{notice && <div className='px-4 pt-3'><Alert tone='success'>{notice}</Alert></div>}<Detail key={r.id} r={r} currency={data!.currency} onBack={() => { setNotice(''); navigate(BASE); }} onDone={done} /></>;
    return (
        <Screen title='Assets received' subtitle='From purchase orders to the asset register and fixed assets' onBack={() => navigate('organization_home')}>
            {error && <Alert tone='error'>{error}</Alert>}
            {id && data && <Alert tone='warn'>This receipt was not found, or it was reversed.</Alert>}
            {loading && !data ? <Spinner /> : data && <RichTable id='ast.received' title='Assets received' fileName='assets-received' columns={COLS} rows={data.rows} rowKey={(x) => x.id} onRowClick={(x) => navigate(`${BASE}/${x.id}`)} mobileRecordFields={['item', 'status', 'missing', 'rec']} empty='No asset was received on an order yet.' />}
        </Screen>
    );
}
