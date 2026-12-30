import { useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronRight, Clock, Paperclip, Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { Screen, Segmented, useConfirm } from '../components/screen';
import { Facts, FilePick, Section, money, todayIso } from './PoExtras';
import { openStored, type Upload } from './fileTools';
import { SignedCopyButton } from './SignedCopy';
import { ACCOUNTS_ACK, AccountsCheck, accountsOf, type PostingAccount } from './PostingCheck';

// The controlled documents around a purchase (emergencies, budget, goods checks, returns, advances, credit notes and
// petty cash) share one list and one record view. The server says what each person may do next; nothing is decided here.

const API = '/api/org/procurement';
const AP = '/api/org/fin/ap';
type Kind = 'emergency' | 'budget' | 'inspection' | 'unit' | 'return' | 'credit' | 'advance' | 'voucher' | 'topup';
type Area = 'emergency_purchases' | 'purchase_budgets' | 'goods_checks' | 'supplier_returns' | 'fin_advances' | 'petty_cash';
const AREAS: Record<Area, { title: string; eyebrow: string; kinds: Array<{ kind: Kind; label: string }>; empty: string }> = {
    emergency_purchases: { title: 'Emergency purchases', eyebrow: 'Procurement', kinds: [{ kind: 'emergency', label: 'Emergencies' }], empty: 'No emergency has been declared.' },
    purchase_budgets: { title: 'Budget requests', eyebrow: 'Procurement', kinds: [{ kind: 'budget', label: 'Budget' }], empty: 'No budget has been asked for.' },
    goods_checks: { title: 'Goods checks', eyebrow: 'Procurement', kinds: [{ kind: 'inspection', label: 'Inspections' }, { kind: 'unit', label: 'Units' }], empty: 'Nothing to check.' },
    supplier_returns: { title: 'Returns to suppliers', eyebrow: 'Procurement', kinds: [{ kind: 'return', label: 'Returns' }], empty: 'Nothing has been returned.' },
    fin_advances: { title: 'Advances and credit notes', eyebrow: 'Accounts payable', kinds: [{ kind: 'advance', label: 'Advances' }, { kind: 'credit', label: 'Credit notes' }], empty: 'No advance or credit note yet.' },
    petty_cash: { title: 'Petty cash', eyebrow: 'Procurement', kinds: [{ kind: 'voucher', label: 'Requests' }, { kind: 'topup', label: 'Top-ups' }], empty: 'No petty cash request yet.' },
};
const KIND_OF: Record<string, Kind> = { EMG: 'emergency', PBR: 'budget', QIN: 'inspection', UCN: 'unit', RTV: 'return', SCN: 'credit', ADV: 'advance', PCV: 'voucher', PCT: 'topup' };
const DECIDE: Partial<Record<Kind, string>> = { emergency: `${API}/emergency/decide`, budget: `${API}/budget/decide`, return: `${API}/returns/decide`, credit: `${AP}/credits/decide`, advance: `${AP}/advances/decide`, voucher: `${API}/petty/vouchers/decide`, topup: `${API}/petty/topups/decide` };

interface Row { id: string; kind: Kind; title: string; party: string; amount: number; currency: string; status: string; statusLabel: string; tone: string; poId: string; createdByName: string; createdAt: string; waitingFor: string; actions: string[]; why: string }
interface Can { declare: boolean; unit: boolean; return: boolean; advance: boolean; petty: boolean; topup: boolean; funds: boolean }
interface Step { level: string; positionTitle: string; status: string; byName: string; at: string; note: string; delegates?: Array<{ name: string }>; escalatedTo?: string }
interface Line { no: number; item: string; unit: string; qty: number; unitPrice?: number; total?: number; accepted?: number | null; rejected?: number | null; note?: string; reason?: string }
interface Full extends Row {
    name: string; facts: Array<{ label: string; value: string }>; reason: string; lines: Line[]; files: Array<{ id: string; name: string }>; steps: Step[]; approvalAmount: number; orgCurrency: string;
    history: Array<{ at: string; byName: string; action: string; note: string }>; rejectReason: string; journals: string[]; balance: number; applied: Array<{ id: string; amount: number; at: string }>; deliveryId: string; invoiceId: string; creditId: string; paidOut: number; spent: number;
}
const toneOf = (t: string) => (t === 'success' ? 'brand' : t === 'danger' ? 'danger' : t === 'warning' ? 'warn' : 'muted') as 'brand' | 'danger' | 'warn' | 'muted';
const num = (s: string) => Number(s) || 0;
const digits = (v: string) => v.replace(/[^\d.]/g, '');
const Missing = ({ items }: { items: string[] }) => (items.length ? <p className='text-xs text-soft'>Still needed: {items.join('; ')}</p> : null);

const COLS: Array<Column<Row>> = [
    { key: 'title', label: 'What', value: (r) => r.title, render: (r) => <span className='font-semibold text-ink'>{r.title}</span> },
    { key: 'statusLabel', label: 'Status', value: (r) => r.statusLabel, render: (r) => <Badge tone={toneOf(r.tone)}>{r.statusLabel}</Badge> },
    { key: 'amount', label: 'Value', type: 'number', value: (r) => r.amount, render: (r) => (r.amount ? money(r.amount, r.currency) : '-') },
    { key: 'party', label: 'Supplier or fund', value: (r) => r.party },
    { key: 'waitingFor', label: 'Waiting for', value: (r) => r.waitingFor },
    { key: 'id', label: 'Number', value: (r) => r.id },
    { key: 'poId', label: 'Order', value: (r) => r.poId },
    { key: 'createdByName', label: 'Asked by', value: (r) => r.createdByName },
    { key: 'createdAt', label: 'Asked on', type: 'date', value: (r) => r.createdAt.slice(0, 10) },
];

function GlSelect({ costCenterId, value, onChange }: { costCenterId: string; value: string; onChange: (v: string) => void }) {
    const { data, error } = useLoad(() => (costCenterId ? callBackend<{ items: Array<{ value: string; label: string }> }>(`${API}/control/gl`, { costCenterId }) : Promise.resolve({ items: [] })), [costCenterId]);
    return <SelectField label='GL account *' value={value} disabled={!costCenterId} error={error} hint={costCenterId ? undefined : 'Choose the cost center first.'} onChange={(e) => onChange(e.target.value)}><option value=''>Choose the account</option>{(data?.items ?? []).map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</SelectField>;
}

// ----- New documents -----

function NewEmergency({ onDone }: { onDone: (id: string, m: string) => void }) {
    type O = { currency: string; ceiling: number; ratifyDays: number; costCenters: Array<{ value: string; label: string }>; vendors: Array<{ value: string; label: string; currency: string }>; units: Array<{ value: string; label: string; materials: boolean; services: boolean }>; kinds: Array<{ kind: 'material' | 'service'; label: string; categories: Array<{ value: string; label: string }> }> };
    const { data: o, error, loading } = useLoad(() => callBackend<O>(`${API}/emergency/options`), []);
    const [f, setF] = useState({ reason: '', danger: '', costCenterId: '', kind: 'material' as 'material' | 'service', categoryCode: '', glCode: '', vendorId: '', taxAmount: '' });
    const [lines, setLines] = useState([{ name: '', quantity: '1', unit: '', unitPrice: '' }]);
    const confirm = useConfirm();
    if (loading && !o) return <Spinner />;
    if (error || !o) return <Alert tone='error'>{error}</Alert>;
    const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
    const cur = o.vendors.find((v) => v.value === f.vendorId)?.currency || o.currency;
    const total = lines.reduce((s, l) => s + num(l.quantity) * num(l.unitPrice), 0) + num(f.taxAmount);
    const missing = [f.reason.trim().length < 30 ? 'What happened (30 characters)' : '', f.danger.trim().length < 20 ? 'What happens if you wait (20 characters)' : '', !f.costCenterId ? 'Cost center' : '', !f.categoryCode ? 'Category' : '', !f.glCode ? 'GL account' : '', !f.vendorId ? 'Supplier' : '', lines.some((l) => l.name.trim().length < 3 || !num(l.quantity) || !l.unit || !num(l.unitPrice)) ? 'Name, quantity, unit and price of every item' : ''].filter(Boolean);
    return (
        <div className='space-y-3'>
            <Alert tone='warn'>Declare it before you buy. Limit {money(o.ceiling, o.currency)}. It must be ratified within {o.ratifyDays} day(s), and nothing is paid before that.</Alert>
            <TextArea label='What happened? *' value={f.reason} maxLength={600} onChange={(e) => set({ reason: e.target.value })} />
            <TextArea label='What happens if you wait for the normal purchase? *' value={f.danger} maxLength={600} onChange={(e) => set({ danger: e.target.value })} />
            <Segmented label='Kind' value={f.kind} onChange={(kind) => { set({ kind, categoryCode: '' }); setLines(lines.map((l) => ({ ...l, unit: '' }))); }} options={[{ value: 'material', label: 'Goods' }, { value: 'service', label: 'Service' }]} />
            <div className='grid gap-3 md:grid-cols-2'>
                <SelectField label='Supplier *' hint='Approved suppliers with verified bank details.' value={f.vendorId} onChange={(e) => set({ vendorId: e.target.value })}><option value=''>Choose the supplier</option>{o.vendors.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}</SelectField>
                <SelectField label='Cost center *' value={f.costCenterId} onChange={(e) => set({ costCenterId: e.target.value, glCode: '' })}><option value=''>Choose the cost center</option>{o.costCenters.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</SelectField>
                <SelectField label='Category *' value={f.categoryCode} onChange={(e) => set({ categoryCode: e.target.value })}><option value=''>Choose the category</option>{o.kinds.find((k) => k.kind === f.kind)?.categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</SelectField>
                <GlSelect costCenterId={f.costCenterId} value={f.glCode} onChange={(glCode) => set({ glCode })} />
            </div>
            {lines.map((l, i) => {
                const put = (p: Partial<typeof l>) => setLines(lines.map((x, k) => (k === i ? { ...x, ...p } : x)));
                return (
                    <Section key={i} title={`Item ${i + 1}`} right={lines.length > 1 ? <button type='button' aria-label={`Remove item ${i + 1}`} onClick={() => setLines(lines.filter((_, k) => k !== i))} className='flex h-11 w-11 items-center justify-center text-muted'><Trash2 className='h-4 w-4' /></button> : undefined}>
                        <Field label='What is it? *' value={l.name} maxLength={160} onChange={(e) => put({ name: e.target.value })} />
                        <div className='grid grid-cols-2 gap-2'>
                            <Field label='Quantity *' inputMode='decimal' value={l.quantity} onChange={(e) => put({ quantity: digits(e.target.value) })} />
                            <Field label={`Unit price (${cur}) *`} inputMode='decimal' value={l.unitPrice} onChange={(e) => put({ unitPrice: digits(e.target.value) })} />
                        </div>
                        <SelectField label='Unit *' value={l.unit} onChange={(e) => put({ unit: e.target.value })}><option value=''>Choose the unit</option>{o.units.filter((u) => (f.kind === 'service' ? u.services : u.materials)).map((u) => <option key={u.label} value={u.value}>{u.label}</option>)}</SelectField>
                    </Section>
                );
            })}
            {lines.length < 20 && <Button variant='secondary' onClick={() => setLines([...lines, { name: '', quantity: '1', unit: '', unitPrice: '' }])}><Plus className='h-4 w-4' /> Add an item</Button>}
            <Field label={`Tax (${cur}), optional`} inputMode='decimal' value={f.taxAmount} onChange={(e) => set({ taxAmount: digits(e.target.value) })} />
            <p className='text-sm font-semibold text-ink'>Total {money(total, cur)}</p>
            <Missing items={missing} />
            <Button className='w-full sm:w-auto' disabled={!!missing.length} onClick={() => confirm.ask({ title: 'Declare the emergency', message: `${money(total, cur)}. An order opens now and the approvers are told at once.`, confirmLabel: 'Declare', tone: 'danger', acknowledge: 'Nothing has been ordered or bought yet, and this cannot wait for the normal purchase.' }, async () => {
                const r = await callBackend<{ id: string; poId: string; ratifyBy: string }>(`${API}/emergency/declare`, { ...f, taxAmount: num(f.taxAmount), confirm: true, lines: lines.map((l) => ({ ...l, quantity: num(l.quantity), unitPrice: num(l.unitPrice) })) });
                onDone(r.id, `Order ${r.poId} is open. Ratification is due by ${r.ratifyBy}.`);
            })}>Declare the emergency</Button>
            {confirm.sheet}
        </div>
    );
}

interface PettyOptions { orgCurrency: string; limit: number; costCenters: Array<{ value: string; label: string }>; custodians: Array<{ value: string; label: string }>; legalEntities: Array<{ value: string; label: string }>; funds: Array<{ id: string; name: string; legalEntityId: string; currency: string; float: number; custodianUid: string; custodianName: string; status: string; mine: boolean; balance?: number }>; can: { request: boolean; setup: boolean; custody: boolean } }
function NewPetty({ onDone }: { onDone: (id: string, m: string) => void }) {
    const { data: o, error, loading } = useLoad(() => callBackend<PettyOptions>(`${API}/petty/options`), []);
    const [f, setF] = useState({ fundId: '', purpose: '', payee: '', amount: '', costCenterId: '', glCode: '' });
    const confirm = useConfirm();
    if (loading && !o) return <Spinner />;
    if (error || !o) return <Alert tone='error'>{error}</Alert>;
    const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
    const funds = o.funds.filter((x) => x.status === 'active'), fund = funds.find((x) => x.id === f.fundId);
    const missing = [!f.fundId ? 'Fund' : '', f.purpose.trim().length < 10 ? 'What it is for (10 characters)' : '', f.payee.trim().length < 2 ? 'Who is paid' : '', !num(f.amount) ? 'Amount' : '', !f.costCenterId ? 'Cost center' : '', !f.glCode ? 'GL account' : ''].filter(Boolean);
    if (!funds.length) return <Alert tone='info'>There is no active petty cash fund yet.</Alert>;
    return (
        <div className='space-y-3'>
            <Alert tone='info'>Up to {money(o.limit, o.orgCurrency)} a day, never for stock. Cash is given after approval; hand in the receipts within 7 days.</Alert>
            <TextArea label='What is it for? *' value={f.purpose} maxLength={300} onChange={(e) => set({ purpose: e.target.value })} />
            <div className='grid gap-3 md:grid-cols-2'>
                <SelectField label='Fund *' value={f.fundId} onChange={(e) => set({ fundId: e.target.value })}><option value=''>Choose the fund</option>{funds.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.custodianName})</option>)}</SelectField>
                <Field label={`Amount${fund ? ` (${fund.currency})` : ''} *`} inputMode='decimal' value={f.amount} onChange={(e) => set({ amount: digits(e.target.value) })} />
                <Field label='Who is paid? *' value={f.payee} maxLength={120} onChange={(e) => set({ payee: e.target.value })} />
                <SelectField label='Cost center *' value={f.costCenterId} onChange={(e) => set({ costCenterId: e.target.value, glCode: '' })}><option value=''>Choose the cost center</option>{o.costCenters.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</SelectField>
                <GlSelect costCenterId={f.costCenterId} value={f.glCode} onChange={(glCode) => set({ glCode })} />
            </div>
            <Missing items={missing} />
            <Button className='w-full sm:w-auto' disabled={!!missing.length} onClick={() => confirm.ask({ title: 'Ask for petty cash', message: `${money(num(f.amount), fund?.currency)} for ${f.payee}.`, confirmLabel: 'Send for approval', acknowledge: 'This is not a stock item and I am not splitting a bigger purchase.' }, async () => {
                const r = await callBackend<{ id: string }>(`${API}/petty/vouchers/request`, { ...f, amount: num(f.amount), nonStock: true });
                onDone(r.id, 'Sent for approval. No cash is given before that.');
            })}>Ask for the cash</Button>
            {confirm.sheet}
        </div>
    );
}

function Funds() {
    const { data: o, error, loading, reload } = useLoad(() => callBackend<PettyOptions>(`${API}/petty/options`), []);
    const [edit, setEdit] = useState<{ id: string; name: string; float: string; legalEntityId: string; custodianUid: string; active: boolean } | null>(null);
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    if (loading && !o) return <Spinner />;
    if (error || !o) return <Alert tone='error'>{error}</Alert>;
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {o.can.setup && !edit && <Button onClick={() => setEdit({ id: '', name: '', float: '', legalEntityId: '', custodianUid: '', active: true })}><Plus className='h-4 w-4' /> New fund</Button>}
            {edit && (
                <Section title={edit.id ? 'Change the fund' : 'New fund'}>
                    <Field label='Name *' value={edit.name} maxLength={80} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                    <Field label='Cash when full *' inputMode='decimal' value={edit.float} onChange={(e) => setEdit({ ...edit, float: digits(e.target.value) })} />
                    {!edit.id && <SelectField label='Legal entity *' value={edit.legalEntityId} onChange={(e) => setEdit({ ...edit, legalEntityId: e.target.value })}><option value=''>Choose the legal entity</option>{o.legalEntities.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</SelectField>}
                    <SelectField label='Custodian *' hint='People who hold the petty cash custody right.' value={edit.custodianUid} onChange={(e) => setEdit({ ...edit, custodianUid: e.target.value })}><option value=''>Choose the custodian</option>{o.custodians.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</SelectField>
                    <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='Fund is active' checked={edit.active} onChange={(active) => setEdit({ ...edit, active })} /> Active</div>
                    <div className='flex gap-2'>
                        <Button disabled={edit.name.trim().length < 3 || !num(edit.float) || !edit.custodianUid || (!edit.id && !edit.legalEntityId)} onClick={() => confirm.ask({ title: 'Save the fund', message: `${edit.name}, ${num(edit.float).toLocaleString()} when full.`, confirmLabel: 'Save', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/petty/funds/save`, { ...edit, float: num(edit.float), reason }); setEdit(null); setNotice('Saved.'); reload(); })}>Save</Button>
                        <Button variant='secondary' onClick={() => setEdit(null)}>Cancel</Button>
                    </div>
                </Section>
            )}
            <ul className='grid grid-cols-1 gap-2 lg:grid-cols-2'>
                {o.funds.map((x) => (
                    <li key={x.id} className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                        <div className='flex justify-between gap-2'><p className='min-w-0 truncate text-sm font-semibold text-ink'>{x.name}</p><Badge tone={x.status === 'active' ? 'brand' : 'muted'}>{x.status === 'active' ? 'Active' : 'Closed'}</Badge></div>
                        <p className='text-xs text-muted'>Held by {x.custodianName} · {money(x.float, x.currency)} when full</p>
                        {x.balance !== undefined && <p className='text-sm text-ink'>In the box: {money(x.balance, x.currency)}</p>}
                        <div className='flex flex-wrap gap-2'>
                            {x.mine && o.can.custody && x.status === 'active' && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Ask for a top-up', message: 'Fills the fund up again. Cash given out counts until its receipts are checked.', confirmLabel: 'Send for approval', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { const r = await callBackend<{ id: string }>(`${API}/petty/topups/request`, { fundId: x.id, reason }); setNotice(`${r.id} sent for approval.`); reload(); })}>Top up</Button>}
                            {o.can.setup && <Button variant='secondary' onClick={() => setEdit({ id: x.id, name: x.name, float: String(x.float), legalEntityId: x.legalEntityId, custodianUid: x.custodianUid, active: x.status === 'active' })}>Change</Button>}
                        </div>
                    </li>
                ))}
            </ul>
            {!o.funds.length && <p className='py-6 text-center text-sm text-muted'>No fund yet.</p>}
            {confirm.sheet}
        </div>
    );
}

export function ReturnForm({ poId, deliveryId, onDone }: { poId: string; deliveryId?: string; onDone: (id: string, m: string) => void }) {
    type R = { id: string; recNo: string; date: string; ref: string; invoiceId: string; lines: Array<{ no: number; item: string; unit: string; left: number; refused: number }> };
    const { data: o, error, loading } = useLoad(() => callBackend<{ vendorName: string; receipts: R[] }>(`${API}/returns/options`, { poId }), [poId]);
    const [rec, setRec] = useState(deliveryId ?? '');
    const [qty, setQty] = useState<Record<number, string>>({});
    const [file, setFile] = useState<Upload | null>(null);
    const [problem, setProblem] = useState('');
    const confirm = useConfirm();
    const r = o?.receipts.find((x) => x.id === rec);
    useEffect(() => { if (r) setQty(Object.fromEntries(r.lines.filter((l) => l.refused > 0).map((l) => [l.no, String(l.refused)]))); }, [r]);
    if (loading && !o) return <Spinner />;
    if (error || !o) return <Alert tone='error'>{error}</Alert>;
    if (!o.receipts.length) return <Alert tone='info'>This order has no goods that can go back.</Alert>;
    const lines = (r?.lines ?? []).map((l) => ({ no: l.no, qty: num(qty[l.no] ?? '') })).filter((l) => l.qty > 0);
    const over = (r?.lines ?? []).filter((l) => num(qty[l.no] ?? '') > l.left);
    return (
        <div className='space-y-3'>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <SelectField label='Receipt *' value={rec} onChange={(e) => setRec(e.target.value)}><option value=''>Choose the receipt</option>{o.receipts.map((x) => <option key={x.id} value={x.id}>{x.recNo}, {x.date}, {x.ref}</option>)}</SelectField>
            {r?.invoiceId && <Alert tone='info'>These goods are on {r.invoiceId}, so accounts payable will ask the supplier for a credit note.</Alert>}
            {r?.lines.map((l) => <Field key={l.no} label={`${l.item} (up to ${l.left} ${l.unit}${l.refused ? `, ${l.refused} refused` : ''})`} inputMode='decimal' value={qty[l.no] ?? ''} error={num(qty[l.no] ?? '') > l.left ? `Only ${l.left} can go back.` : ''} onChange={(e) => setQty({ ...qty, [l.no]: digits(e.target.value) })} />)}
            {r && <FilePick label='Photo or report, optional' value={file} onPick={setFile} onError={setProblem} />}
            <Button className='w-full sm:w-auto' disabled={!lines.length || !!over.length} onClick={() => confirm.ask({ title: 'Return the goods', message: `${lines.length} line(s) go back to ${o.vendorName} after approval.`, confirmLabel: 'Send for approval', reason: { label: 'Why do they go back?', minLength: 20 } }, async (reason) => { const x = await callBackend<{ id: string }>(`${API}/returns/request`, { poId, deliveryId: rec, lines, reason, files: file ? [file] : [] }); onDone(x.id, `${x.id} sent for approval.`); })}>Return to supplier</Button>
            {confirm.sheet}
        </div>
    );
}

export function AdvanceForm({ poId, onDone }: { poId: string; onDone: (id: string, m: string) => void }) {
    const { data: o, error, loading } = useLoad(() => callBackend<{ vendorName: string; currency: string; total: number; maxPct: number; left: number; scope?: boolean; accepted?: boolean; publicEntity: boolean; securities: Array<{ value: string; label: string }> }>(`${AP}/advances/options`, { poId }), [poId]);
    const [f, setF] = useState({ amount: '', securityKind: '', securityRef: '', securityIssuer: '', securityExpiry: '', securityAmount: '', invoiceRef: '', invoiceDate: '' });
    const [file, setFile] = useState<Upload | null>(null), [bill, setBill] = useState<Upload | null>(null);
    const [problem, setProblem] = useState('');
    const confirm = useConfirm();
    if (loading && !o) return <Spinner />;
    if (error || !o) return <Alert tone='error'>{error}</Alert>;
    const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
    const missing = [o.scope && !o.accepted ? 'The supplier accepts the order first' : '', o.scope && (f.invoiceRef.trim().length < 2 || !f.invoiceDate || !bill) ? 'The advance invoice: number, date and file' : '', !num(f.amount) || num(f.amount) > o.left ? `An amount up to ${money(o.left, o.currency)}` : '', !f.securityKind || f.securityRef.trim().length < 3 || f.securityIssuer.trim().length < 3 ? 'Kind, number and issuer of the security' : '', f.securityExpiry <= todayIso() ? 'A security that is still valid' : '', num(f.securityAmount) < num(f.amount) || !num(f.securityAmount) ? 'Security for the whole advance' : '', !file ? 'The security document' : ''].filter(Boolean);
    return (
        <div className='space-y-3'>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Alert tone='info'>Up to {o.maxPct}% of the order, fully secured. {money(o.left, o.currency)} is left.</Alert>
            <div className='grid gap-3 md:grid-cols-2'>
                <Field label={`Advance (${o.currency}) *`} inputMode='decimal' value={f.amount} onChange={(e) => set({ amount: digits(e.target.value) })} />
                <SelectField label='Security *' value={f.securityKind} onChange={(e) => set({ securityKind: e.target.value })}><option value=''>Choose the kind</option>{o.securities.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</SelectField>
                <Field label='Security number *' value={f.securityRef} maxLength={80} onChange={(e) => set({ securityRef: e.target.value })} />
                <Field label='Issued by *' value={f.securityIssuer} maxLength={120} onChange={(e) => set({ securityIssuer: e.target.value })} />
                <Field label='Valid until *' type='date' min={todayIso()} value={f.securityExpiry} onChange={(e) => set({ securityExpiry: e.target.value })} />
                <Field label={`Security covers (${o.currency}) *`} inputMode='decimal' value={f.securityAmount} onChange={(e) => set({ securityAmount: digits(e.target.value) })} />
            </div>
            <FilePick label={o.scope ? 'Bank guarantee *' : 'Security document *'} value={file} onPick={setFile} onError={setProblem} />
            {o.scope && <><div className='grid grid-cols-2 gap-3'><Field label='Advance invoice number *' value={f.invoiceRef} maxLength={60} onChange={(e) => set({ invoiceRef: e.target.value })} /><Field label='Invoice date *' type='date' max={todayIso()} value={f.invoiceDate} onChange={(e) => set({ invoiceDate: e.target.value })} /></div><FilePick label='Advance invoice *' value={bill} onPick={setBill} onError={setProblem} /></>}
            <Missing items={missing} />
            <Button className='w-full sm:w-auto' disabled={!!missing.length} onClick={() => confirm.ask({ title: 'Ask for the advance', message: `${money(num(f.amount), o.currency)} to ${o.vendorName}.`, confirmLabel: 'Send for approval', reason: { label: 'Why does the supplier need it?', minLength: 20 }, ...(o.publicEntity ? { acknowledge: 'This is an exceptional case that the law allows for a public entity.' } : {}) }, async (reason) => { const x = await callBackend<{ id: string }>(`${AP}/advances/request`, { poId, ...f, amount: num(f.amount), securityAmount: num(f.securityAmount), reason, exceptional: o.publicEntity, file, ...(o.scope ? { invoiceFile: bill } : {}) }); onDone(x.id, `${x.id} sent for approval.`); })}>Ask for the advance</Button>
            {confirm.sheet}
        </div>
    );
}

// ----- What a person does next on a record -----

function InspectForm({ d, onDone }: { d: Full; onDone: (m: string) => void }) {
    const [bad, setBad] = useState<Record<number, string>>({});
    const [note, setNote] = useState<Record<number, string>>({});
    const [file, setFile] = useState<Upload | null>(null);
    const [problem, setProblem] = useState('');
    const confirm = useConfirm();
    const refused = d.lines.filter((l) => num(bad[l.no] ?? '') > 0);
    const missing = [d.lines.some((l) => num(bad[l.no] ?? '') > l.qty) ? 'Refused within what was received' : '', refused.some((l) => (note[l.no] ?? '').trim().length < 10) ? 'What is wrong with the refused goods' : '', refused.length && !file ? 'A photo or report of the refused goods' : ''].filter(Boolean);
    return (
        <Section title='Inspect'>
            {problem && <Alert tone='error'>{problem}</Alert>}
            {d.lines.map((l) => (
                <div key={l.no} className='space-y-2 rounded-xl border border-line p-3'>
                    <p className='text-sm text-ink'>{l.item}: {l.qty} {l.unit}</p>
                    <Field label={`How many do you refuse? (${l.unit})`} inputMode='decimal' placeholder='0' value={bad[l.no] ?? ''} onChange={(e) => setBad({ ...bad, [l.no]: digits(e.target.value) })} hint={`${Math.max(0, l.qty - num(bad[l.no] ?? ''))} ${l.unit} accepted`} />
                    {num(bad[l.no] ?? '') > 0 && <Field label='What is wrong? *' value={note[l.no] ?? ''} maxLength={300} onChange={(e) => setNote({ ...note, [l.no]: e.target.value })} />}
                </div>
            ))}
            <FilePick label={refused.length ? 'Photo or report *' : 'Photo or report, optional'} value={file} onPick={setFile} onError={setProblem} />
            <Missing items={missing} />
            <Button disabled={!!missing.length} onClick={() => confirm.ask({ title: refused.length ? 'Refuse part of the goods' : 'Accept the goods', message: refused.length ? 'Refused goods stay in quarantine until they go back to the supplier. The rest can be used.' : 'The goods leave quarantine and can be used.', confirmLabel: 'Record the inspection', acknowledge: 'I inspected these goods myself.' }, async () => { await callBackend(`${API}/inspections/decide`, { id: d.id, confirm: true, files: file ? [file] : [], lines: d.lines.map((l) => ({ no: l.no, rejected: num(bad[l.no] ?? ''), accepted: Math.round((l.qty - num(bad[l.no] ?? '')) * 1e6) / 1e6, note: note[l.no] ?? '' })) }); onDone('Inspection recorded.'); })}>{refused.length ? 'Record the inspection' : 'Accept everything'}</Button>
            {confirm.sheet}
        </Section>
    );
}
function PayAdvance({ d, onDone }: { d: Full; onDone: (m: string) => void }) {
    const { data, error } = useLoad(() => callBackend<{ accounts: PostingAccount[]; methods: Array<{ value: string; label: string }> }>(`${AP}/balances/accounts`, { kind: 'advance', id: d.id }), [d.id]);
    const [method, setMethod] = useState('bank_transfer');
    const [reference, setReference] = useState('');
    const confirm = useConfirm();
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!data) return <Spinner />;
    return (
        <Section title='Pay the advance'>
            <SelectField label='Paid by *' value={method} onChange={(e) => setMethod(e.target.value)}>{data.methods.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</SelectField>
            <Field label='Bank reference *' value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />
            <Button disabled={reference.trim().length < 3} onClick={() => confirm.ask({ title: 'Record the payment', message: <div className='space-y-2'><p>{money(d.amount, d.currency)} to {d.party}. The ledger is posted now.</p><AccountsCheck accounts={data.accounts} /></div>, confirmLabel: 'Record payment', acknowledge: ACCOUNTS_ACK }, async () => { await callBackend(`${AP}/advances/pay`, { id: d.id, method, reference, ...accountsOf(data.accounts) }); onDone('Advance paid and posted.'); })}>Record payment</Button>
            {confirm.sheet}
        </Section>
    );
}
function CreditForm({ d, onDone }: { d: Full; onDone: (m: string) => void }) {
    const { data, error } = useLoad(() => callBackend<{ accounts: PostingAccount[]; expected: { total: number; tax: number; currency: string } }>(`${AP}/balances/accounts`, { kind: 'credit', id: d.id }), [d.id]);
    const [f, setF] = useState({ number: '', date: todayIso(), amount: '', taxAmount: '', varianceReason: '' });
    const [file, setFile] = useState<Upload | null>(null);
    const [problem, setProblem] = useState('');
    const confirm = useConfirm();
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!data) return <Spinner />;
    const set = (p: Partial<typeof f>) => setF({ ...f, ...p }), differs = num(f.amount) > 0 && Math.abs(num(f.amount) - data.expected.total) > 0.01;
    const missing = [f.number.trim().length < 2 ? 'Credit note number' : '', !num(f.amount) ? 'Amount' : '', !file ? 'The credit note' : '', differs && f.varianceReason.trim().length < 20 ? 'Why it differs (20 characters)' : ''].filter(Boolean);
    return (
        <Section title="Record the supplier's credit note">
            {problem && <Alert tone='error'>{problem}</Alert>}
            <p className='text-sm text-soft'>Expected {money(data.expected.total, data.expected.currency)}, of which tax {money(data.expected.tax, data.expected.currency)}.</p>
            <div className='grid gap-3 md:grid-cols-2'>
                <Field label='Credit note number *' value={f.number} maxLength={40} onChange={(e) => set({ number: e.target.value })} />
                <Field label='Date *' type='date' max={todayIso()} value={f.date} onChange={(e) => set({ date: e.target.value })} />
                <Field label='Amount including tax *' inputMode='decimal' value={f.amount} onChange={(e) => set({ amount: digits(e.target.value) })} />
                <Field label='Tax in it' inputMode='decimal' value={f.taxAmount} onChange={(e) => set({ taxAmount: digits(e.target.value) })} />
            </div>
            {differs && <Field label='Why does it differ? *' value={f.varianceReason} maxLength={300} onChange={(e) => set({ varianceReason: e.target.value })} />}
            <FilePick label='Credit note *' value={file} onPick={setFile} onError={setProblem} />
            <Missing items={missing} />
            <Button disabled={!!missing.length} onClick={() => confirm.ask({ title: 'Send the credit note for approval', message: <AccountsCheck accounts={data.accounts} />, confirmLabel: 'Send for approval', acknowledge: ACCOUNTS_ACK }, async () => { await callBackend(`${AP}/credits/create`, { returnId: d.id, ...f, amount: num(f.amount), taxAmount: num(f.taxAmount), file, ...accountsOf(data.accounts) }); onDone('Credit note sent for approval.'); })}>Send for approval</Button>
            {confirm.sheet}
        </Section>
    );
}
function SettleForm({ d, onDone }: { d: Full; onDone: (m: string) => void }) {
    const [spent, setSpent] = useState('');
    const [files, setFiles] = useState<Array<Upload | null>>([null]);
    const [problem, setProblem] = useState('');
    const confirm = useConfirm();
    const given = files.filter((f): f is Upload => !!f), bad = spent === '' || num(spent) > d.paidOut || (num(spent) > 0 && !given.length);
    return (
        <Section title='Hand in the receipts'>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Field label={`What did you spend? (${d.currency}) *`} inputMode='decimal' value={spent} error={num(spent) > d.paidOut ? `You received ${money(d.paidOut, d.currency)}.` : ''} hint={spent !== '' ? `Give back ${money(Math.max(0, d.paidOut - num(spent)), d.currency)}` : undefined} onChange={(e) => setSpent(digits(e.target.value))} />
            {files.map((f, i) => <FilePick key={i} label={`Receipt ${i + 1}`} value={f} onPick={(u) => setFiles(files.map((x, k) => (k === i ? u : x)))} onError={setProblem} />)}
            {files.length < 6 && <Button variant='secondary' onClick={() => setFiles([...files, null])}><Plus className='h-4 w-4' /> Another receipt</Button>}
            <Button disabled={bad} onClick={() => confirm.ask({ title: 'Hand in the receipts', message: `Spent ${money(num(spent), d.currency)}. Another person checks them.`, confirmLabel: 'Hand in', acknowledge: 'The receipts are genuine and the change is back with the custodian.' }, async () => { await callBackend(`${API}/petty/vouchers/settle`, { id: d.id, spent: num(spent), files: given }); onDone('Receipts handed in.'); })}>Hand in</Button>
            {confirm.sheet}
        </Section>
    );
}

function View({ area, id }: { area: Area; id: string }) {
    const kind = KIND_OF[id.slice(0, 3)];
    const { data: d, error, loading, reload } = useLoad(() => callBackend<Full>(`${API}/control/get`, { kind, id }), [id]);
    const [notice, setNotice] = useState('');
    const [returning, setReturning] = useState(false);
    const confirm = useConfirm();
    if (loading && !d) return <Spinner />;
    if (error || !d) return <Alert tone='error'>{error || 'Record not found.'}</Alert>;
    const done = (m: string) => { setNotice(m); setReturning(false); reload(); };
    const may = (a: string) => d.actions.includes(a);
    const decide = async (action: 'approve' | 'reject') => {
        const accounts = kind === 'credit' && action === 'approve' ? (await callBackend<{ accounts: PostingAccount[] }>(`${AP}/balances/accounts`, { kind: 'credit', id })).accounts : null;
        const ratify = kind === 'emergency';
        confirm.ask(action === 'approve'
            ? { title: `${ratify ? 'Ratify' : 'Approve'} ${d.title}`, message: <div className='space-y-2'><p>{money(d.approvalAmount, d.orgCurrency)}, level {d.steps.find((s) => s.status === 'pending')?.level}.</p>{accounts && <AccountsCheck accounts={accounts} />}</div>, confirmLabel: ratify ? 'Ratify' : 'Approve', acknowledge: accounts ? ACCOUNTS_ACK : 'I read the request and its documents.' }
            : { title: `${ratify ? 'Refuse' : 'Reject'} ${d.title}`, message: ratify ? 'Nothing can be paid on it until it is explained again and ratified.' : 'The person who asked is told why.', confirmLabel: ratify ? 'Refuse' : 'Reject', tone: 'danger', reason: { label: 'Reason', minLength: 10 } },
        async (reason) => { await callBackend(DECIDE[kind]!, { id, action, reason, ...(accounts ? accountsOf(accounts) : {}) }); done(action === 'approve' ? 'Approved.' : 'Rejected.'); });
    };
    const ask = (title: string, message: string, confirmLabel: string, path: string, body: Record<string, unknown>, ok: string, extra: Record<string, unknown> = {}) => confirm.ask({ title, message, confirmLabel, ...extra }, async (reason) => { await callBackend(path, { id, ...body, ...(reason ? { reason } : {}) }); done(ok); });
    const buttons: ReactNode[] = [];
    if (may('decide')) buttons.push(<Button key='r' variant='danger' onClick={() => void decide('reject')}>{kind === 'emergency' ? 'Refuse' : 'Reject'}</Button>, <Button key='a' onClick={() => void decide('approve').catch((e) => setNotice(String(e?.message ?? e)))}>{kind === 'emergency' ? 'Ratify' : 'Approve'}</Button>);
    if (may('approveUnit')) buttons.push(<Button key='ur' variant='danger' onClick={() => ask('Reject the conversion', d.title, 'Reject', `${API}/units/decide`, { action: 'reject' }, 'Rejected.', { tone: 'danger', reason: { label: 'Reason', minLength: 10 } })}>Reject</Button>, <Button key='ua' onClick={() => ask('Approve the conversion', d.title, 'Approve', `${API}/units/decide`, { action: 'approve' }, 'Approved. The receipt can be recorded now.', { acknowledge: 'I checked this conversion myself.' })}>Approve</Button>);
    if (may('payCash')) buttons.push(<Button key='pc' onClick={() => ask('Give the cash', `${money(d.amount, d.currency)} to ${d.createdByName}.`, 'Cash given', `${API}/petty/vouchers/pay`, { confirm: true }, 'Cash given. Receipts are due within 7 days.', { acknowledge: 'I counted and gave the cash to the person who asked.' })}>Give the cash</Button>);
    if (may('checkReceipts')) buttons.push(<Button key='cr' variant='danger' onClick={() => ask('Send the receipts back', 'The person who spent the cash corrects them.', 'Send back', `${API}/petty/vouchers/check`, { action: 'reject' }, 'Sent back.', { tone: 'danger', reason: { label: 'What is wrong?', minLength: 10 } })}>Send back</Button>, <Button key='ca' onClick={() => ask('Accept the receipts', `Spent ${money(d.spent, d.currency)}, back ${money(d.paidOut - d.spent, d.currency)}. The expense is posted now.`, 'Accept', `${API}/petty/vouchers/check`, { action: 'approve', confirm: true }, 'Checked and posted.', { acknowledge: 'The receipts match and the change is back in the fund.' })}>Accept</Button>);
    if (may('apply')) buttons.push(<Button key='ap' onClick={() => ask('Set it against open invoices', `${money(d.balance, d.currency)} is open for ${d.party}.`, 'Set against', `${AP}/balances/apply`, {}, 'Set against the open invoices.')}>Set against invoices</Button>);
    if (may('resubmit')) buttons.push(<Button key='rs' onClick={() => ask('Explain it again', 'It goes back to the approvers from the start.', 'Send again', `${API}/emergency/resubmit`, {}, 'Sent again.', { reason: { label: 'What was missing?', minLength: 30 } })}>Explain again</Button>);
    if (may('return') && !returning) buttons.push(<Button key='rt' onClick={() => setReturning(true)}>Return to supplier</Button>);
    if (may('withdraw')) buttons.push(<Button key='w' variant='secondary' onClick={() => ask('Withdraw', 'Nobody has to decide it any more.', 'Withdraw', `${API}/control/withdraw`, { kind }, 'Withdrawn.', { tone: 'danger', reason: { label: 'Reason', minLength: 10 } })}>Withdraw</Button>);
    return (
        <Screen title={d.title} eyebrow={`${d.name} · ${d.id}`} subtitle={d.party} onBack={() => navigate(`organization_home/${area}`)} actions={<>{buttons}<SignedCopyButton kind={d.kind} id={d.id} compact /></>}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                <div className='flex items-center justify-between gap-2'>{d.amount > 0 ? <p className='text-lg font-semibold text-ink'>{money(d.amount, d.currency)}</p> : <span />}<Badge tone={toneOf(d.tone)}>{d.statusLabel}</Badge></div>
                {d.waitingFor && <p className='text-xs text-muted'>Waiting for {d.waitingFor}{d.why ? `. ${d.why}` : ''}</p>}
                {d.rejectReason && <Alert tone='error'>{d.rejectReason}</Alert>}
                {d.reason && <p className='whitespace-pre-wrap break-words text-sm text-soft'>{d.reason}</p>}
                <Facts rows={[...d.facts.map((f): [string, ReactNode] => [f.label, f.value]), ['Asked by', `${d.createdByName}, ${fmtDate(d.createdAt)}`], ...(d.balance > 0 ? [['Still open', money(d.balance, d.currency)] as [string, ReactNode]] : []), ...(d.journals.length ? [['Journal', d.journals.join(', ')] as [string, ReactNode]] : [])]} />
                {d.poId && <Button variant='secondary' onClick={() => navigate(`organization_home/procurement_orders/${d.poId}`)}>Open the order <ChevronRight className='h-4 w-4' /></Button>}
            </section>
            {returning && d.poId && <Section title='Return the refused goods'><ReturnForm poId={d.poId} deliveryId={d.deliveryId} onDone={(x) => navigate(`organization_home/supplier_returns/${x}`)} /></Section>}
            {may('inspect') && <InspectForm d={d} onDone={done} />}
            {may('payAdvance') && <PayAdvance d={d} onDone={done} />}
            {may('credit') && <CreditForm d={d} onDone={done} />}
            {may('settle') && <SettleForm d={d} onDone={done} />}
            {d.lines.length > 0 && !may('inspect') && <Section title='Items'><ul className='divide-y divide-line text-sm'>{d.lines.map((l) => <li key={l.no} className='py-2'><div className='flex justify-between gap-3'><span className='min-w-0 flex-1 text-ink'>{l.item}</span><span className='shrink-0 text-muted'>{l.qty} {l.unit}</span></div>{l.total ? <p className='text-xs text-muted'>{money(l.total, d.currency)}</p> : null}{typeof l.accepted === 'number' && <p className='text-xs text-muted'>{l.accepted} accepted, {l.rejected} refused{l.note ? `: ${l.note}` : ''}</p>}</li>)}</ul></Section>}
            {d.files.length > 0 && <Section title='Documents'><div className='flex flex-wrap gap-2'>{d.files.map((f) => <Button key={f.id} variant='secondary' onClick={() => void openStored(`${API}/control/file`, { kind, id, fileId: f.id }).catch((e) => setNotice(e instanceof Error ? e.message : 'Could not open it.'))}><Paperclip className='h-4 w-4' /> <span className='max-w-48 truncate'>{f.name}</span></Button>)}</div></Section>}
            {d.applied.length > 0 && <Section title='Set against'><ul className='space-y-1 text-sm'>{d.applied.map((a) => <li key={a.id + a.at} className='flex justify-between'><button type='button' className='min-h-11 text-brand' onClick={() => navigate(`organization_home/fin_ap/invoices/${a.id}`)}>{a.id}</button><span className='self-center text-ink'>{money(a.amount, d.currency)}</span></li>)}</ul></Section>}
            {d.steps.length > 0 && <Section title='Approval'><ol className='space-y-2 text-sm'>{d.steps.map((s) => <li key={s.level} className='flex items-start gap-2'>{s.status === 'approved' ? <Check className='mt-0.5 h-4 w-4 shrink-0 text-emerald-400' /> : <Clock className='mt-0.5 h-4 w-4 shrink-0 text-muted' />}<span className='min-w-0'><span className='text-ink'>{s.level} {s.positionTitle}</span><span className='block text-xs text-muted'>{s.status === 'approved' ? `${s.byName}, ${fmtDate(s.at)}` : s.escalatedTo ? 'Waited too long: the next level may decide too' : 'Waiting'}{s.delegates?.length ? ` · delegate ${s.delegates.map((x) => x.name).join(', ')}` : ''}</span></span></li>)}</ol></Section>}
            <Section title='What happened'><ol className='space-y-2 border-l border-line pl-3'>{d.history.map((h, i) => <li key={h.at + i} className='text-sm'><p className='text-ink'>{h.action}</p><p className='text-xs text-muted'>{fmtDate(h.at)} · {h.byName}</p>{h.note && <p className='break-words text-xs text-soft'>{h.note}</p>}</li>)}</ol></Section>
            {confirm.sheet}
        </Screen>
    );
}

function List({ area }: { area: Area }) {
    const a = AREAS[area];
    const [tab, setTab] = useState<string>(a.kinds[0].kind);
    const { data, error, loading } = useLoad(() => callBackend<{ rows: Row[]; can: Can }>(`${API}/control/list`, { kinds: a.kinds.map((k) => k.kind) }), [area]);
    const count = (k: string) => data?.rows.filter((r) => r.kind === k).length;
    const tabs = [...a.kinds.map((k) => ({ value: k.kind as string, label: k.label, count: count(k.kind) })), ...(area === 'petty_cash' ? [{ value: 'funds', label: 'Funds' }] : [])];
    const add = area === 'emergency_purchases' ? data?.can.declare && 'Declare' : area === 'petty_cash' ? data?.can.petty && 'Ask for cash' : '';
    return (
        <Screen title={a.title} eyebrow={a.eyebrow} actions={add ? <Button onClick={() => navigate(`organization_home/${area}/new`)}><Plus className='h-4 w-4' /> {add}</Button> : undefined} toolbar={tabs.length > 1 ? <Segmented label={a.title} value={tab} options={tabs} onChange={setTab} /> : undefined} bodyFlush={tab !== 'funds'}>
            {tab === 'funds' ? <Funds /> : loading && !data ? <Spinner /> : error || !data ? <Alert tone='error'>{error || 'Could not load.'}</Alert> : (
                <RichTable id={`prc.${area}`} tabKey={tab} columns={COLS} rows={data.rows.filter((r) => r.kind === tab)} rowKey={(r) => r.id} onRowClick={(r) => navigate(`organization_home/${area}/${r.id}`)} empty={a.empty} fileName={area} height='h-full' rowClassName={(r) => (r.actions.length ? 'bg-sky-500/10' : '')} />
            )}
        </Screen>
    );
}

export default function PurchaseControls({ area, id }: { area: Area; id?: string }) {
    if (id === 'new' && (area === 'emergency_purchases' || area === 'petty_cash')) {
        const done = (x: string) => navigate(`organization_home/${area}/${x}`);
        return <Screen title={area === 'petty_cash' ? 'Ask for petty cash' : 'Declare an emergency'} eyebrow={AREAS[area].title} onBack={() => navigate(`organization_home/${area}`)}>{area === 'petty_cash' ? <NewPetty onDone={done} /> : <NewEmergency onDone={done} />}</Screen>;
    }
    if (id && KIND_OF[id.slice(0, 3)]) return <View area={area} id={id} />;
    return <List area={area} />;
}

/** Goods delivered in another unit than ordered. MEMS converts a known unit; a new conversion is sent to a second person. */
export interface OtherUnit { unit: string; qty: string }
export function UnitAtReceipt({ poId, no, item, orderedUnit, value, onChange }: { poId: string; no: number; item: string; orderedUnit: string; value: OtherUnit | undefined; onChange: (v: OtherUnit | undefined) => void }) {
    const { data } = useLoad(() => (value ? callBackend<{ units: Array<{ value: string; label: string }> }>(`${API}/units/options`) : Promise.resolve({ units: [] })), [!!value]);
    const [factor, setFactor] = useState('');
    const [why, setWhy] = useState('');
    const [sent, setSent] = useState('');
    const [problem, setProblem] = useState('');
    const [asking, setAsking] = useState(false);
    if (!value) return <button type='button' onClick={() => onChange({ unit: '', qty: '' })} className='min-h-11 text-left text-xs text-brand'>Delivered in another unit than {orderedUnit}?</button>;
    const ask = async () => {
        setProblem('');
        try { const r = await callBackend<{ id: string }>(`${API}/units/request`, { poId, no, fromUnit: value.unit, factor: num(factor), reason: why }); setSent(r.id); setAsking(false); } catch (e) { setProblem(e instanceof Error ? e.message : 'Could not send it.'); }
    };
    return (
        <div className='space-y-2 rounded-xl border border-line p-3'>
            <p className='text-sm text-ink'>Line {no} · {item}</p>
            <div className='grid grid-cols-2 gap-2'>
                <SelectField label='Delivered unit *' value={value.unit} onChange={(e) => onChange({ ...value, unit: e.target.value })}><option value=''>Choose</option>{(data?.units ?? []).map((u) => <option key={u.label} value={u.value}>{u.label}</option>)}</SelectField>
                <Field label='Delivered quantity *' inputMode='decimal' value={value.qty} onChange={(e) => onChange({ ...value, qty: digits(e.target.value) })} />
            </div>
            <p className='text-xs text-muted'>MEMS converts it to {orderedUnit}. The value of the order does not change.</p>
            {problem && <Alert tone='error'>{problem}</Alert>}
            {sent ? <Alert tone='success'>{sent} is with a second person. Record the receipt once it is approved.</Alert> : asking ? (
                <>
                    <Field label={`One ${value.unit} holds how many ${orderedUnit}? *`} inputMode='decimal' value={factor} onChange={(e) => setFactor(digits(e.target.value))} />
                    <Field label='How do you know? *' placeholder='Pack label or delivery note' value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} />
                    <Button variant='secondary' disabled={!num(factor) || why.trim().length < 10} onClick={() => void ask()}>Ask a second person</Button>
                </>
            ) : value.unit && <button type='button' onClick={() => setAsking(true)} className='min-h-11 text-left text-xs text-brand'>MEMS does not know this conversion?</button>}
            <button type='button' onClick={() => onChange(undefined)} className='min-h-11 text-left text-xs text-soft'>Use {orderedUnit} instead</button>
        </div>
    );
}
