import { PurchaseStrip } from './PurchaseSteps';
import { LineMaterialFix } from './MaterialMaster';
import { ChangeBuyType } from './BuyTypes';
import type { BuyClass } from '../shared/purchaseKinds';
import {RefreshCw} from 'lucide-react';
import {WorkspaceViewPicker} from '../components/WorkspaceViewPicker';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalLifecycle } from '../components/useModalLifecycle';
import { CheckCircle2, Paperclip, Info, Plus, Send, Settings, ShieldAlert, XCircle, AlertTriangle, BarChart3, BookOpen } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import TestPurchase from './TestPurchase';
import { SignedCopyButton } from './SignedCopy';
import PriceValidity, { leftText } from './PriceValidity';
import { Alert, Field, SelectField } from '../components/ui';
import { PlanPanel, ServiceWork, type PlanLite } from './ServiceJobs';
import { API, PO_BASE, RQ_BASE, money, todayIso, Facts, Section, AckPanel, ServicePanel, ReassignPanel, LinesEditor, QuotesView, VisibilitySettings, FinanceSettings, FilePick, type Receipt , VersionCheck } from './PoExtras';
import { type Upload } from './fileTools';
import { DeliveriesTab, DeliveryDashboard, type DPo, type DReceipt } from './PoDeliveries';
import type { Charge } from '../shared/procurementCharges';
import RichTable, { type Column } from '../components/RichTable';
import { ConsolidationView, SpecOrderForm, TraceBreakdown, WindowSetting } from './PoConsolidation';
import { restoredTableTab } from '../lib/tableTabs';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import { RESPONSIBILITY_ACKNOWLEDGEMENT, RESPONSIBILITY_VERSION, responsibilityNotice } from '../shared/postingVerification';
import { PostingCheck, ReceiptPostingCheck, VERIFY_ACK, poKey, postingOf, receiptPostingOf, rqKey, type ReceiptPostingLine } from './PostingCheck';

// Purchase requisitions (PRQ + 9 digits) and purchase orders (PO + 9 digits).
//   Requisition: made from a recommended quotation; the person who raised the requirement confirms it (or returns it).
//   Order: a confirmed requisition becomes a new order or is consolidated into a matching draft order. The order is
//   validated (supplier, documents, cost, budget, currency, SLA, open deliveries of the same material from any vendor),
//   confirmed, approved level by level as the chart of authority asks, then sent to the supplier and delivered against.
// The server decides who may do what and checks everything again; this screen shows what it is told is allowed.

import { PartField, partProblem, type LineRule } from './ProcurementUnits';
import { UnitAtReceipt, AdvanceForm, ReturnForm, type OtherUnit } from './PurchaseControls';
const RQ_ID = /^PRQ\d{9}$/;
const PO_ID = /^PO(\d{8}|\d{9})(-V\d{1,3})?$/;

type Tone = 'brand' | 'muted' | 'danger' | 'warn';

const span = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h * 10) / 10} h` : `${Math.round((h / 24) * 10) / 10} days`);

const rqTone = (s: string): Tone => (s === 'confirmed' || s === 'converted' ? 'brand' : s === 'returned' || s === 'suspended' ? 'warn' : s === 'cancelled' ? 'danger' : 'muted');
const poTone = (s: string): Tone => (['open', 'sent', 'partial', 'full'].includes(s) ? 'brand' : ['rejected', 'cancelled'].includes(s) ? 'danger' : ['pending_approval', 'returned'].includes(s) ? 'warn' : 'muted');

// ----- Shapes returned by the server -----

interface RqRow {
    id: string;
    number: string;
    status: string;
    statusLabel: string;
    quotationNumber: string;
    requirementId: string;
    requirementTitle: string;
    requesterName: string;
    vendorName: string;
    currency: string;
    total: number;
    items: number;
    groups: string;
    orderNumber: string;
    poType: string;
    poTypeLabel: string;
    test?: boolean;
    testSwitch?: boolean;
    buy: BuyClass;
    rqRev: number;
    validUntil: string;
    expired: boolean;
    createdAt: string;
    updatedAt: string;
}
interface Waiting {
    id: string;
    number: string;
    requirementTitle: string;
    vendorName: string;
    total: number;
    items: number;
    kinds: string[];
    recommendedAt: string;
}
interface RqList {
    rows: RqRow[];
    counts: Record<string, number>;
    waiting: Waiting[];
    can: { manage: boolean; convert: boolean };
}
interface Line {
    no: number;
    itemName?: string;
    requirement?: string;
    itemCode?: string;
    categoryCode?: string;
    subcategoryCode?: string;
    /** The purchase agreement the line was bought under (supplier, material, warehouse and date), and whether it was priced above the agreed price. */
    agreementId?: string;
    agreementNumber?: string;
    agreedPrice?: number | null;
    agreedCurrency?: string;
    aboveAgreed?: boolean;
    quantity: number;
    unit: string;
    unitPrice: number;
    discountPct: number;
    netUnitPrice: number;
    total: number;
    leadTimeDays: number;
    warrantyMonths: number;
    dateRequired: string;
    budget: number | null;
    costCenterId?: string;
    costCenterCode?: string;
    costCenterName?: string;
    glCode?: string;
    glName?: string;
    warehouseName?: string;
    categoryName?: string;
    subcategoryName?: string;
    requisitionId?: string;
    receivedQty?: number;
    outstanding?: number;
    reqQuantity?: number;
    quoteValidUntil?: string;
    priceRevised?: boolean;
}
interface Hist {
    at: string;
    byName: string;
    action: string;
    note: string;
}
interface RqFull extends RqRow {
    quotationId: string;
    quoteRef: string;
    vendorId: string;
    paymentTermsLabel: string;
    leadTimeDays: number;
    validUntil: string;
    categoryName: string;
    charges: Charge[];
    chargesTotal: number;
    grandTotal: number;
    quoteFxRate: number | null;
    latestRate: number | null;
    latestBase: number | null;
    quoteBase: number | null;
    ratesAsOf: string;
    orgCurrency: string;
    orderId: string;
    returnReason: string;
    suspendReason: string;
    lines: Line[];
    history: Hist[];
    can: { confirm: boolean; cancel: boolean; reopen: boolean; convert: boolean; suspend: boolean; revise: boolean };
    mine: boolean;
}
interface PoRow {
    id: string;
    number: string;
    status: string;
    statusLabel: string;
    vendorName: string;
    currency: string;
    total: number | null;
    baseTotal: number | null;
    lineCount?: number;
    categories?: string;
    subcategories?: string;
    totalCost?: number | null;
    validationResult?: string;
    baseNumber: string;
    ver: number;
    poType: string;
    poTypeLabel: string;
    test?: boolean;
    testSwitch?: boolean;
    buy: BuyClass;
    ownerName: string;
    acknowledged: boolean;
    acknowledgedAt: string;
    expired: boolean;
    ageDays: number;
    leadQuotedDays: number;
    dueOn: string;
    overdue: boolean;
    groups: string;
    waitingFor: string;
    maintenanceCancellationRequest?: {at?:string;woCode?:string;reason?:string};
    mine: boolean;
    canApprove: boolean;
    createdByName: string;
    createdAt: string;
    approvedAt: string;
    sentAt: string;
    updatedAt: string;
    pricesEnd: string;
    supplier: { state: string; label: string };
}
interface PoList {
    rows: PoRow[];
    counts: Record<string, number>;
}
interface Check {
    code: string;
    group: string;
    label: string;
    result: 'pass' | 'warn' | 'fail' | 'info';
    detail: string;
}
interface Step {
    level: string;
    title: string;
    positionTitle: string;
    viaReportingLine: boolean;
    status: 'pending' | 'approved';
    byName: string;
    at: string;
    note: string;
    interestDeclaration?: { value: 'none'; uid: string; name: string; at: string; rev: number };
}
interface PoFull extends Omit<PoRow, never> {
    vendorId: string;
    vendorEmail: string;
    paymentTermsLabel: string;
    contractRef: string;
    notes: string;
    fxRate: number | null;
    fxAsOf: string;
    latestRate: number | null;
    latestBase: number | null;
    ratesAsOf: string;
    orgCurrency: string;
    rev: number;
    lines: Line[];
    requisitions: string[];
    validation: { at: string; byName: string; rev: number; current: boolean; fails: number; warns: number; checks: Check[]; ackReason: string };
    approval: { amount: number; steps: Step[]; declarations?: Array<{ uid: string; name: string; at: string; orderId: string; level: string; value: string; note: string }>; startedAt: string; authorityVersion: number };
    approveWhy: string;
    deliveries: DReceipt[];
    invoiceStatus: string;
    ap: DPo['ap'];
    charges: Charge[];
    chargesTotal: number | null;
    grandTotal: number | null;
    grossGoods: number | null;
    history: Hist[];
    returnReason: string;
    rejectReason: string;
    sendError: string;
    sentMethod: string;
    sentByName: string;
    autoSend: boolean;
    emailReady: boolean;
    ownerUid: string;
    amendOf: string;
    amendReason: string;
    prevId: string;
    payableReady: boolean;
    receipts: Receipt[];
    ack: { at: string; byName: string; ref: string; date: string; note: string; fileName: string; fileId: string };
    versions: Array<{ id: string; ver: number; status: string; statusLabel: string; createdAt: string; approvedAt: string; reason: string; current: boolean }>;
    seesQuotes: boolean;
    seesPrices: boolean;
    spec: { scopes: Array<{ kind: string; categoryName: string; subcategoryName: string }>; byName: string; at: string } | null;
    ownsCostCenter: boolean;
    can: { edit: boolean; validate: boolean; confirm: boolean; servicePlan?: boolean; reopen: boolean; approve: boolean; send: boolean; receive: boolean; cancel: boolean; amend: boolean; reassign: boolean; acknowledge: boolean; renderService: boolean; acceptService: boolean; budget?: boolean; advance?: boolean; returnGoods?: boolean; milestones?: boolean };
    emergencyId?: string; servicePlan?: PlanLite | null;
    changes: Array<{ no: number; item: string; what: string; changes: Array<{ label: string; from: string; to: string }> }>;
    supplierQuery: { at: string; byName: string; note: string } | null;
    versionUnconfirmed: boolean;
    supplierHas: number;
}
interface Trace {
    chain: { requirements: Array<{ id: string; title: string }>; quotations: Array<{ id: string; number: string }>; requisitions: Array<{ id: string; number: string }> };
    timeline: Array<{ at: string; stage: string; ref: string; title: string; byName: string; note: string; hoursSincePrevious: number; hoursSinceStart: number }>;
    milestones: Array<{ key: string; label: string; at: string; hoursFromPrevious: number }>;
    totalHours: number;
    steps: Array<{ from: string; to: string; key: string; party: string; hours: number; days: number; pct: number }>;
    byParty: Array<{ party: string; hours: number; pct: number }>;
    leadTime: { quotedDays: number; actualDays: number | null; elapsedDays: number | null; onTime: boolean | null; since: string };
}
interface Options {
    currency: string;
    autoSend: boolean;
    consolidationWindowDays: number;
    quoteValidityDays: number;
    askPriceDays: number;
    emailReady: boolean;
    payableGlCode: string;
    can: { manage: boolean; approve: boolean; receive: boolean; settings: boolean; reassign: boolean; journals: boolean };
}

// ----- Small pieces -----

const daysTo = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${todayIso()}T00:00:00Z`)) / 86_400_000);

function HistoryList({ items }: { items: Hist[] }) {
    if (!items.length) return <p className='text-sm text-muted'>Nothing recorded yet.</p>;
    return (
        <ul className='divide-y divide-line text-sm'>
            {[...items].reverse().map((h, i) => (
                <li key={`${h.at}-${i}`} className='py-2'>
                    <p className='text-ink'>{h.action}</p>
                    <p className='text-xs text-muted'>
                        {fmtDate(h.at)} · {h.byName || 'System'}
                    </p>
                    {h.note && <p className='text-xs text-soft'>{h.note}</p>}
                </li>
            ))}
        </ul>
    );
}

const LINE_COLUMNS = (cur: string, withReceipt: boolean): Array<Column<Line>> => [
    { key: 'no', label: 'No', type: 'number', value: (l) => l.no },
    { key: 'item', label: 'Item', value: (l) => l.itemName || l.requirement || '' },
    {
        key: 'pa',
        label: 'Purchase agreement',
        value: (l) => l.agreementNumber ?? '',
        render: (l) =>
            l.agreementNumber ? (
                <button type='button' className='min-h-11 font-mono text-xs font-semibold text-blue-300 underline' onClick={(e) => { e.stopPropagation(); navigate(`organization_home/procurement_agreements/${l.agreementId}`); }}>
                    {l.agreementNumber}{l.aboveAgreed ? ' · above agreed price' : ''}
                </button>
            ) : '',
    },
    { key: 'code', label: 'Item code', value: (l) => l.itemCode ?? '', hidden: true },
    { key: 'qty', label: 'Quantity', type: 'number', value: (l) => l.quantity, render: (l) => `${l.quantity} ${l.unit}` },
    { key: 'price', label: `Unit price (${cur})`, type: 'number', value: (l) => l.unitPrice },
    { key: 'disc', label: 'Discount %', type: 'number', value: (l) => l.discountPct, hidden: true },
    { key: 'net', label: 'Net price', type: 'number', value: (l) => l.netUnitPrice },
    { key: 'total', label: `Total (${cur})`, type: 'number', value: (l) => l.total, render: (l) => money(l.total) },
    { key: 'lead', label: 'Lead time (days)', type: 'number', value: (l) => l.leadTimeDays },
    { key: 'war', label: 'Warranty (months)', type: 'number', value: (l) => l.warrantyMonths, hidden: true },
    { key: 'need', label: 'Needed by', type: 'date', value: (l) => l.dateRequired },
    { key: 'qv', label: 'Quote valid until', type: 'date', value: (l) => l.quoteValidUntil ?? '', render: (l) => (l.quoteValidUntil && l.quoteValidUntil < todayIso() ? <span className='font-semibold text-red-400'>{l.quoteValidUntil} (expired)</span> : l.quoteValidUntil ?? '') },
    { key: 'cc', label: 'Cost center', value: (l) => l.costCenterName ?? '', hidden: true },
    { key: 'gl', label: 'GL', value: (l) => l.glCode ?? '', hidden: true },
    { key: 'wh', label: 'Deliver to', value: (l) => l.warehouseName ?? '', hidden: true },
    { key: 'cat', label: 'Category', value: (l) => `${l.categoryName ?? ''} / ${l.subcategoryName ?? ''}`, hidden: true },
    ...(withReceipt
        ? [
              { key: 'rec', label: 'Received', type: 'number' as const, value: (l: Line) => l.receivedQty ?? 0 },
              { key: 'out', label: 'Outstanding', type: 'number' as const, value: (l: Line) => l.outstanding ?? 0 },
          ]
        : []),
];

// ===========================================================================
// Requisitions
// ===========================================================================

const RQ_COLUMNS: Array<Column<RqRow>> = [
    { key: 'number', label: 'Requisition', value: (r) => r.number, render: (r) => <span className='font-mono text-xs'>{r.number}</span> },
    { key: 'status', label: 'Status', value: (r) => r.statusLabel, render: (r) => <Badge tone={rqTone(r.status)}>{r.statusLabel}</Badge> },
    { key: 'req', label: 'Requirement', value: (r) => r.requirementTitle },
    { key: 'who', label: 'Requester', value: (r) => r.requesterName },
    { key: 'vendor', label: 'Vendor', value: (r) => r.vendorName },
    { key: 'kind', label: 'Kind', value: (r) => r.poTypeLabel },
    { key: 'total', label: 'Value', type: 'number', value: (r) => r.total, render: (r) => money(r.total, r.currency) },
    { key: 'valid', label: 'Quote valid until', type: 'date', value: (r) => r.validUntil, render: (r) => (r.expired ? <span className='font-semibold text-red-400'>{r.validUntil} (expired)</span> : r.validUntil) },
    { key: 'rev', label: 'Revision', type: 'number', value: (r) => r.rqRev, hidden: true },
    { key: 'items', label: 'Items', type: 'number', value: (r) => r.items },
    { key: 'qtn', label: 'Quotation', value: (r) => r.quotationNumber, hidden: true },
    { key: 'group', label: 'Buyer group', value: (r) => r.groups, hidden: true },
    { key: 'order', label: 'Order', value: (r) => r.orderNumber, hidden: true },
    { key: 'at', label: 'Created', type: 'date', value: (r) => r.createdAt, render: (r) => fmtDate(r.createdAt), hidden: true },
];

function RequisitionList() {
    const [view, setView] = useState('confirm');
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    const { data, error, loading, reload } = useLoad(() => callBackend<RqList>(`${API}/requisitions/list`, { view: view === 'waiting' ? 'all' : view }), [view]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load requisitions.'}</Alert>;

    const create = (w: Waiting) =>
        confirm.ask(
            {
                title: `Create a requisition from ${w.number}`,
                message: `${w.requirementTitle}: ${w.items} item(s) from ${w.vendorName}, ${money(w.total)}. One requisition is made for each kind of purchase (${w.kinds.join(', ')}), because an order is entirely materials, entirely services or entirely assets. The items, vendor, price and lead time come from the recommended quote, and the person who raised the requirement must then confirm each one.`,
                confirmLabel: 'Create requisition',
            },
            async () => {
                const out = await callBackend<{ id: string; ids: string[] }>(`${API}/requisitions/create`, { quotationId: w.id });
                setNotice(`${out.ids.join(', ')} created. Each waits for the requester to confirm.`);
                reload();
            }
        );

    const views = [
        { value: 'confirm', label: 'For me to confirm', count: data.counts.confirm },
        { value: 'draft', label: 'Draft', count: data.counts.draft },
        { value: 'ready', label: 'Ready for order', count: data.counts.ready },
        { value: 'all', label: 'All', count: data.counts.all },
        ...(data.can.manage ? [{ value: 'waiting', label: 'To requisition', count: data.waiting.length }] : []),
    ];

    return (
        <Screen title='Purchase requisitions' onBack={() => navigate('organization_home')} bodyClassName={view==='waiting'?'':'flex flex-col'} toolbar={<WorkspaceViewPicker label='Requisition views' value={view} options={views} onChange={setView}/>}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {view === 'waiting' ? (
                data.waiting.length === 0 ? (
                    <p className='text-sm text-muted'>No recommended quotations are waiting for a requisition.</p>
                ) : (
                    data.waiting.map((w) => (
                        <section key={w.id} className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                            <p className='text-sm font-semibold text-ink'>
                                {w.number} · {w.requirementTitle}
                            </p>
                            <p className='text-xs text-muted'>
                                {w.items} item(s) · {w.kinds.join(', ')} · {w.vendorName} · {money(w.total)} · recommended {fmtDate(w.recommendedAt)}
                            </p>
                            <Button onClick={() => create(w)}>
                                <Plus className='mr-1 h-4 w-4' /> Create requisition
                            </Button>
                        </section>
                    ))
                )
            ) : (
                <RichTable id='prc.requisitions' title={views.find(v=>v.value===view)?.label??'Requisitions'} mobileRecordFields={['number','req','status','vendor','total','valid']} columns={RQ_COLUMNS} rows={data.rows} rowKey={(r) => r.id} onRowClick={(r) => navigate(`${RQ_BASE}/${r.id}`)} empty='No requisitions here.' fileName='purchase-requisitions' height='flex-1 min-h-[16rem]' rowClassName={(r) => (r.expired ? 'bg-red-500/10' : '')} />
            )}
            {confirm.sheet}
        </Screen>
    );
}

function RequisitionDetail({ id }: { id: string }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<RqFull>(`${API}/requisitions/get`, { id }), [id]);
    const [notice, setNotice] = useState('');
    const [picking, setPicking] = useState(false);
    const [revising, setRevising] = useState(false);
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Requisition not found.'}</Alert>;
    const r = data;
    const done = (m: string) => {
        setNotice(m);
        reload();
    };

    const confirmIt = () =>
        confirm.ask(
            { title: `Confirm ${r.number}`, message: <div className='space-y-2'><p>{`You raised the requirement. Confirm that the items, quantities, vendor (${r.vendorName}) and price are what you asked for. It can then become a purchase order.`}</p><PostingCheck lines={r.lines} keyOf={rqKey} /></div>, confirmLabel: 'Confirm', acknowledge: 'The items, quantities, vendor and price are what I asked for.' + ' ' + VERIFY_ACK },
            async () => {
                await callBackend(`${API}/requisitions/confirm`, { id, acknowledge: true, ...postingOf(r.lines, rqKey) });
                done('Requisition confirmed.');
            }
        );
    const act = (title: string, path: string, label: string, message: string, ok: string, danger = false) =>
        confirm.ask({ title, message, confirmLabel: label, tone: danger ? 'danger' : 'primary', reason: { label: 'Reason', minLength: 10, placeholder: 'Say why' } }, async (reason) => {
            await callBackend(`${API}/requisitions/${path}`, { id, reason });
            done(ok);
        });
    // Aim to consolidate: when draft orders already fit, a separate order needs a reason.
    const newOrder = async () => {
        let fits: Array<{ number: string }> = [];
        try {
            fits = (await callBackend<{ items: Array<{ number: string }> }>(`${API}/requisitions/targets`, { id })).items;
        } catch {
            fits = [];
        }
        confirm.ask(
            fits.length
                ? { title: 'A matching order exists', message: <div className='space-y-2'><p>{`${fits.map((f) => f.number).join(', ')} already fit${fits.length === 1 ? 's' : ''} this requisition (see Matching draft orders below). Orders should be consolidated; a separate order needs a reason.`}</p><PostingCheck lines={r.lines} keyOf={rqKey} /></div>, confirmLabel: 'Create separate order', acknowledge: VERIFY_ACK, reason: { label: 'Why a separate order', minLength: 20 } }
                : { title: 'Create a purchase order', message: <div className='space-y-2'><p>{`A new draft order will be made from the ${r.items} item(s) of ${r.number}.`}</p><PostingCheck lines={r.lines} keyOf={rqKey} /></div>, confirmLabel: 'Create order', acknowledge: VERIFY_ACK },
            async (reason) => {
                const out = await callBackend<{ id: string }>(`${API}/orders/create`, { requisitionId: id, mode: 'new', separateReason: reason, ...postingOf(r.lines, rqKey) });
                navigate(`${PO_BASE}/${out.id}`);
            }
        );
    };

    const primary = r.can.confirm ? (
        <Button onClick={confirmIt}>Confirm</Button>
    ) : r.can.convert ? (
        <Button onClick={() => void newOrder()}>
            <Plus className='mr-1 h-4 w-4' /> New order
        </Button>
    ) : undefined;

    return (
        <Screen title={r.number} subtitle={r.requirementTitle} onBack={() => navigate(RQ_BASE)} actions={<>{primary}<SignedCopyButton kind='requisition' id={r.id} compact /></>}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <PurchaseStrip step={3} refId={r.id} />
            <div className='flex flex-wrap items-center gap-2'>
                <Badge tone={rqTone(r.status)}>{r.statusLabel}</Badge>
                <TestPurchase id={r.id} test={r.test} offer={r.testSwitch} onDone={reload} />
                {r.orderId && (
                    <button type='button' className='min-h-11 text-sm text-brand' onClick={() => navigate(`${PO_BASE}/${r.orderId}`)}>
                        Open {r.orderId}
                    </button>
                )}
            </div>
            {r.returnReason && <Alert tone='warn'>Returned: {r.returnReason}</Alert>}
            {r.suspendReason && r.status === 'suspended' && <Alert tone='warn'>Suspended: {r.suspendReason}. Revise it with the supplier’s current price and validity; the requester then confirms it again and the order approval starts afresh.</Alert>}
            {['draft', 'confirmed'].includes(r.status) && <PriceValidity key={r.updatedAt} requisitionId={r.id} onDone={done} />}
            {r.can.confirm && <Alert tone='info'>You raised this requirement. Check the items, quantities, vendor and price, then confirm or return it with a reason.</Alert>}
            <Section title='Requisition'>
                <Facts
                    rows={[
                        ['Quotation', r.quotationNumber],
                        ['Requirement', r.requirementTitle],
                        ['Requester', r.requesterName],
                        ['Vendor', r.vendorName],
                        ['Quote reference', r.quoteRef],
                        ['Payment terms', r.paymentTermsLabel],
                        ['Lead time', r.leadTimeDays ? `${r.leadTimeDays} days` : ''],
                        ['Kind of purchase', r.poTypeLabel],
                        ['Revision', String(r.rqRev)],
                        ['Quote valid until', r.validUntil],
                        ['Buyer group', r.groups],
                    ]}
                />
            </Section>
            <Section title='Value and currency'>
                <Facts
                    rows={[
                        ['Goods or services (after discount)', money(r.total, r.currency)],
                        ...chargeRows(r.charges, r.currency),
                        ['Total with taxes and charges', money(r.grandTotal, r.currency)],
                        ...(r.currency !== r.orgCurrency
                            ? ([
                                  ['At the quote rate', r.quoteBase !== null ? money(r.quoteBase, r.orgCurrency) : ''],
                                  ['At the latest rate', r.latestBase !== null ? `${money(r.latestBase, r.orgCurrency)} (1 ${r.currency} = ${r.latestRate} ${r.orgCurrency}${r.ratesAsOf ? `, ${fmtDate(r.ratesAsOf)}` : ''})` : 'No latest rate on the currency list'],
                              ] as Array<[string, ReactNode]>)
                            : []),
                    ]}
                />
            </Section>
            <Section title={`Items (${r.lines.length})`}>
                <RichTable id='prc.requisition.lines' columns={LINE_COLUMNS(r.currency, false)} rows={r.lines} rowKey={(l) => String(l.no)} empty='No items.' fileName={`${r.number}-items`} height='h-80' />
            </Section>
            <div className='flex flex-wrap gap-2'>
                {r.can.confirm && (
                    <Button variant='secondary' onClick={() => act(`Return ${r.number}`, 'return', 'Return', 'The requisition goes back to procurement with your reason.', 'Requisition returned.')}>
                        Return with a reason
                    </Button>
                )}
                {r.can.convert && (
                    <Button variant='secondary' onClick={() => setPicking(!picking)}>
                        Add to an existing order
                    </Button>
                )}
                {r.can.suspend && (
                    <Button variant='secondary' onClick={() => act(`Suspend ${r.number}`, 'suspend', 'Suspend', r.orderId ? 'It leaves its draft order and waits to be revised. Nothing already submitted can be pulled back this way.' : 'It waits to be revised before it can be used.', 'Requisition suspended.')}>
                        Suspend to revise
                    </Button>
                )}
                {r.can.revise && (
                    <Button onClick={() => setRevising(!revising)}>{revising ? 'Close revision' : 'Revise price and validity'}</Button>
                )}
                {r.can.reopen && (
                    <Button variant='secondary' onClick={() => act(`Send ${r.number} back`, 'reopen', 'Send back', 'The requester is asked to confirm it again.', 'Sent back to the requester.')}>
                        Send back to requester
                    </Button>
                )}
                {r.can.cancel && (
                    <Button variant='danger' onClick={() => act(`Cancel ${r.number}`, 'cancel', 'Cancel requisition', 'The quotation can be made into a new requisition afterwards.', 'Requisition cancelled.', true)}>
                        Cancel
                    </Button>
                )}
            </div>
            {picking && <Consolidate id={id} lines={r.lines} onDone={(poId) => navigate(`${PO_BASE}/${poId}`)} />}
            {revising && r.can.revise && <ReviseForm r={r} onDone={(m) => { setRevising(false); done(m); }} />}
            <Section title='History'>
                <HistoryList items={r.history} />
            </Section>
            {confirm.sheet}
        </Screen>
    );
}

// Revise a suspended requisition: the supplier's new price, validity and quantity. The requester must confirm it again.
function ReviseForm({ r, onDone }: { r: RqFull; onDone: (m: string) => void }) {
    const [validUntil, setValidUntil] = useState('');
    const [price, setPrice] = useState<Record<number, string>>({});
    const [disc, setDisc] = useState<Record<number, string>>({});
    const [qty, setQty] = useState<Record<number, string>>({});
    const [lead, setLead] = useState<Record<number, string>>({});
    const confirm = useConfirm();
    const lines = r.lines.map((l) => ({ no: l.no, unitPrice: Number(price[l.no] ?? l.unitPrice), discountPct: Number(disc[l.no] ?? l.discountPct), quantity: Number(qty[l.no] ?? l.quantity), leadTimeDays: Number(lead[l.no] ?? l.leadTimeDays) }));
    const bad = lines.filter((l) => !(l.unitPrice > 0) || l.discountPct < 0 || l.discountPct > 100 || !(l.quantity > 0) || l.quantity > (r.lines.find((x) => x.no === l.no)?.reqQuantity ?? r.lines.find((x) => x.no === l.no)?.quantity ?? 0));
    const missing = [!validUntil || validUntil < todayIso() ? 'The new date the quote is valid until' : '', bad.length ? `Valid price, discount and quantity (line ${bad.map((l) => l.no).join(', ')})` : ''].filter(Boolean);
    return (
        <Section title='Revise the requisition'>
            <p className='text-xs text-muted'>Enter what the supplier now offers. The quantity cannot exceed what was asked for. The requester confirms the revision, and the order is validated and approved again from the start.</p>
            <Field id='rv-valid' label='Quote valid until *' type='date' min={todayIso()} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            {r.lines.map((l) => (
                <div key={l.no} className='space-y-1 rounded-xl border border-line p-2'>
                    <p className='text-sm text-ink'>{l.no} · {l.itemName || l.requirement}</p>
                    <div className='grid grid-cols-1 sm:grid-cols-4 gap-3 sm:grid-cols-2'>
                        <Field id={`rv-p-${l.no}`} label='Unit price' inputMode='decimal' value={price[l.no] ?? String(l.unitPrice)} onChange={(e) => setPrice({ ...price, [l.no]: e.target.value.replace(/[^\d.]/g, '') })} />
                        <Field id={`rv-d-${l.no}`} label='Discount %' inputMode='decimal' value={disc[l.no] ?? String(l.discountPct)} onChange={(e) => setDisc({ ...disc, [l.no]: e.target.value.replace(/[^\d.]/g, '') })} />
                        <Field id={`rv-q-${l.no}`} label={`Quantity (max ${l.reqQuantity ?? l.quantity})`} inputMode='decimal' value={qty[l.no] ?? String(l.quantity)} onChange={(e) => setQty({ ...qty, [l.no]: e.target.value.replace(/[^\d.]/g, '') })} />
                        <Field id={`rv-l-${l.no}`} label='Lead time (days)' inputMode='numeric' value={lead[l.no] ?? String(l.leadTimeDays)} onChange={(e) => setLead({ ...lead, [l.no]: e.target.value.replace(/[^\d]/g, '') })} />
                    </div>
                </div>
            ))}
            {missing.length > 0 && <p className='text-xs text-amber-300'>Still needed: {missing.join('; ')}</p>}
            <Button
                disabled={missing.length > 0}
                onClick={() =>
                    confirm.ask({ title: `Revise ${r.number}`, message: 'The requisition goes back to Draft for the requester to confirm. The change is logged with the old and new prices.', confirmLabel: 'Save revision', reason: { label: 'Reason (for example: supplier re-quoted on 3 March)', minLength: 10 } }, async (reason) => {
                        await callBackend(`${API}/requisitions/revise`, { id: r.id, validUntil, lines, reason });
                        onDone('Requisition revised. The requester must confirm it.');
                    })
                }
            >
                Save revision
            </Button>
            {confirm.sheet}
        </Section>
    );
}

// Draft orders this requisition can join: same vendor, currency, payment terms, buyer group and categories.
function Consolidate({ id, lines, onDone }: { id: string; lines: Line[]; onDone: (poId: string) => void }) {
    const { data, error, loading } = useLoad(() => callBackend<{ items: Array<{ id: string; number: string; lines: number; total: number; currency: string; createdByName: string; status: string }> }>(`${API}/requisitions/targets`, { id }), [id]);
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not look for matching orders.'}</Alert>;
    return (
        <Section title='Matching draft orders'>
            {data.items.length === 0 && <p className='text-sm text-muted'>No draft order matches this requisition. A match needs the same kind of purchase, vendor, currency, payment terms, buyer group and categories. Only your own draft orders are offered.</p>}
            {data.items.map((p) => (
                <button
                    key={p.id}
                    type='button'
                    onClick={() =>
                        confirm.ask({ title: `Add to ${p.number}`, message: <div className='space-y-2'><p>{`The items of this requisition become lines of ${p.number} (${p.lines} line(s), ${money(p.total, p.currency)}). The order must be validated again.`}</p><PostingCheck lines={lines} keyOf={rqKey} /></div>, confirmLabel: 'Add to order', acknowledge: VERIFY_ACK }, async () => {
                            await callBackend(`${API}/orders/create`, { requisitionId: id, mode: 'consolidate', orderId: p.id, ...postingOf(lines, rqKey) });
                            onDone(p.id);
                        })
                    }
                    className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line px-3 text-left text-sm text-ink active:bg-page'
                >
                    <span className='font-mono text-xs'>{p.number}</span>
                    <span className='min-w-0 flex-1 truncate'>
                        {p.lines} line(s) · {money(p.total, p.currency)} · {p.createdByName}
                    </span>
                    <Badge tone='muted'>{p.status}</Badge>
                </button>
            ))}
            {confirm.sheet}
        </Section>
    );
}

// ===========================================================================
// Orders
// ===========================================================================

const PO_COLUMNS: Array<Column<PoRow>> = [
    { key: 'number', label: 'Order', value: (r) => r.number, render: (r) => <span className='font-mono text-xs'>{r.number}</span> },
    { key: 'status', label: 'Status', value: (r) => r.statusLabel, render: (r) => <Badge tone={poTone(r.status)}>{r.statusLabel}</Badge> },
    { key: 'lines', label: 'Lines', type: 'number', value: (r) => r.lineCount ?? 0 },
    { key: 'categories', label: 'Category', value: (r) => r.categories || '' },
    { key: 'subcategories', label: 'Subcategory', value: (r) => r.subcategories || '' },
    { key: 'validation', label: 'Validation', value: (r) => r.validationResult || 'Not checked' },
    { key: 'decision', label: 'Decision', value: (r) => r.canApprove ? 'Approve or reject' : '', render: (r) => r.canApprove ? <div className='flex gap-2'><button type='button' className='min-h-11 text-brand' onClick={(e) => { e.stopPropagation(); navigate(`${PO_BASE}/${r.id}/approve`); }}>Approve</button><button type='button' className='min-h-11 text-danger' onClick={(e) => { e.stopPropagation(); navigate(`${PO_BASE}/${r.id}/reject`); }}>Reject</button></div> : null },
    { key: 'sync', label: 'Supplier has', value: (r) => r.supplier.label, render: (r) => (r.supplier.label ? <Badge tone={r.supplier.state === 'confirmed' ? 'brand' : r.supplier.state === 'behind' ? 'danger' : 'warn'}>{r.supplier.label}</Badge> : '') },
    { key: 'prices', label: 'Prices end', type: 'date', value: (r) => r.pricesEnd, render: (r) => (r.pricesEnd ? <span className={r.expired ? 'font-semibold text-red-400' : ''}>{r.pricesEnd}</span> : '') },
    { key: 'ack', label: 'Supplier acknowledged', value: (r) => (r.acknowledged ? 'Yes' : ['sent', 'partial'].includes(r.status) ? 'Not yet' : ''), render: (r) => (r.acknowledged ? <Badge tone='brand'>Acknowledged</Badge> : ['sent', 'partial'].includes(r.status) ? <Badge tone='warn'>Not yet</Badge> : '') },
    { key: 'kind', label: 'Kind', value: (r) => r.poTypeLabel },
    { key: 'type', label: 'Procurement type', value: (r) => r.buy.typeLabel },
    { key: 'source', label: 'Source of the need', value: (r) => r.buy.sourceLabel },
    { key: 'method', label: 'Bought by', value: (r) => r.buy.method, hidden: true },
    { key: 'test', label: 'Test', value: (r) => (r.test ? 'TEST' : ''), render: (r) => (r.test ? <Badge tone='danger'>TEST</Badge> : ''), hidden: true },
    { key: 'vendor', label: 'Vendor', value: (r) => r.vendorName },
    { key: 'total', label: 'Total cost', type: 'number', value: (r) => r.totalCost ?? null, render: (r) => r.totalCost === null || r.totalCost === undefined ? 'Restricted' : money(r.totalCost, r.currency) },
    { key: 'base', label: 'Value (org currency)', type: 'number', value: (r) => r.baseTotal },
    { key: 'owner', label: 'Owner', value: (r) => r.ownerName },
    { key: 'age', label: 'Age (days)', type: 'number', value: (r) => r.ageDays },
    { key: 'lead', label: 'Quoted lead time (days)', type: 'number', value: (r) => r.leadQuotedDays, hidden: true },
    { key: 'due', label: 'Due', type: 'date', value: (r) => r.dueOn, render: (r) => (r.overdue ? <span className='font-semibold text-red-400'>{r.dueOn} (overdue)</span> : r.dueOn), hidden: true },
    { key: 'ver', label: 'Version', type: 'number', value: (r) => r.ver, hidden: true },
    { key: 'expired', label: 'Quote expired', value: (r) => (r.expired ? 'Yes' : ''), hidden: true },
    { key: 'wait', label: 'Waiting for', value: (r) => r.waitingFor },
    { key: 'group', label: 'Buyer group', value: (r) => r.groups, hidden: true },
    { key: 'by', label: 'Prepared by', value: (r) => r.createdByName, hidden: true },
    { key: 'created', label: 'Created', type: 'date', value: (r) => r.createdAt, render: (r) => fmtDate(r.createdAt), hidden: true },
    { key: 'approved', label: 'Approved', type: 'date', value: (r) => r.approvedAt, render: (r) => (r.approvedAt ? fmtDate(r.approvedAt) : ''), hidden: true },
    { key: 'sent', label: 'Sent', type: 'date', value: (r) => r.sentAt, render: (r) => (r.sentAt ? fmtDate(r.sentAt) : ''), hidden: true },
];

function OrderSettings({ options, onDone }: { options: Options; onDone: (m: string) => void }) {
    const confirm = useConfirm();
    const [hold, setHold] = useState(String(options.quoteValidityDays));
    const [ask, setAsk] = useState(String(options.askPriceDays));
    const changed = hold !== '' && ask !== '' && Number(hold) <= 365 && Number(ask) <= 30 && (Number(hold) !== options.quoteValidityDays || Number(ask) !== options.askPriceDays);
    const change = (on: boolean) =>
        confirm.ask(
            {
                title: on ? 'Send approved orders automatically' : 'Stop sending automatically',
                message: on ? 'When the last approval is given, the order is emailed to the supplier contact on record. If the email fails, the order stays open and can be printed and sent.' : 'Approved orders will wait to be sent or printed by a purchase order officer.',
                confirmLabel: on ? 'Switch on' : 'Switch off',
                reason: { label: 'Reason for this change', minLength: 10 },
            },
            async (reason) => {
                await callBackend(`${API}/orders/settings`, { autoSend: on, reason });
                onDone(on ? 'Approved orders are now emailed to the supplier automatically.' : 'Automatic sending is off.');
            }
        );
    return (
        <Section title='Sending orders and holding prices'>
            <div className='flex items-center gap-3'>
                <Toggle label='Send approved orders automatically' checked={options.autoSend} disabled={!options.emailReady && !options.autoSend} onChange={change} />
                <p className='text-sm text-ink'>Email approved orders to the supplier automatically</p>
            </div>
            <div className='grid gap-3 border-t border-line pt-3 sm:grid-cols-2'>
                <Field label='Ask suppliers to hold prices for (days)' hint='Shown to suppliers when they quote. 0 switches it off.' inputMode='numeric' value={hold} onChange={(e) => setHold(e.target.value.replace(/\D/g, '').slice(0, 3))} />
                <Field label='Ask to keep prices before they end (days)' hint='MEMS emails the supplier while the order still waits for approval. 0 leaves it to the buyer.' inputMode='numeric' value={ask} onChange={(e) => setAsk(e.target.value.replace(/\D/g, '').slice(0, 2))} />
            </div>
            <Button variant='secondary' disabled={!changed} onClick={() => confirm.ask({ title: 'Save the price settings', message: Number(ask) ? `Suppliers are emailed ${ask} day(s) before their prices end.` : 'Only a buyer asks suppliers to keep prices.', confirmLabel: 'Save', reason: { label: 'Reason for this change', minLength: 10 } }, async (reason) => { await callBackend(`${API}/orders/settings`, { quoteValidityDays: Number(hold), askPriceDays: Number(ask), reason }); onDone('Price settings saved.'); })}>Save price settings</Button>
            {!options.emailReady && <p className='text-xs text-amber-300'>No email service is connected yet, so orders are printed and sent by hand. The MEMS administrator connects one by adding the RESEND_API_KEY and PO_FROM_EMAIL secrets.</p>}
            {confirm.sheet}
        </Section>
    );
}

function OrderList() {
    const [view, setView] = useState('approvals');
    const [notice, setNotice] = useState('');
    const [showSettings, setShowSettings] = useState(false);
    const [showNew, setShowNew] = useState(false);
    const options = useLoad(() => callBackend<Options>(`${API}/orders/options`));
    const { data, error, loading, reload } = useLoad(() => callBackend<PoList>(`${API}/orders/list`, { view }), [view]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'You do not have permission to view purchase orders.'}</Alert>;
    const views = [
        { value: 'approvals', label: 'For my approval', count: data.counts.approvals },
        { value: 'mine', label: 'Mine', count: data.counts.mine },
        { value: 'draft', label: 'Draft', count: data.counts.draft },
        { value: 'inapproval', label: 'In approval', count: data.counts.inapproval },
        { value: 'cancellations', label: 'Cancellation requests', count: data.counts.cancellations },
        { value: 'open', label: 'Open', count: data.counts.open },
        { value: 'unacknowledged', label: 'Awaiting acknowledgement', count: data.counts.unacknowledged },
        { value: 'acknowledged', label: 'Acknowledged', count: data.counts.acknowledged },
        { value: 'expired', label: 'Expired quotes', count: data.counts.expired },
        { value: 'all', label: 'All', count: data.counts.all },
    ];
    return (
        <Screen
            title='Purchase orders'
            bodyClassName={!showNew&&!showSettings?'flex flex-col':''}
            onBack={() => navigate('organization_home')}
            actions={options.data?.can.manage?<Button aria-label='New order with a specification' onClick={()=>setShowNew(!showNew)}><Plus className='h-4 w-4'/> New</Button>:undefined}
            toolbar={<WorkspaceViewPicker label='Order views' value={view} options={views} onChange={setView}/>}
        >
            {notice && <Alert tone='success'>{notice}</Alert>}
            {showNew && <SpecOrderForm onClose={() => setShowNew(false)} />}
            {showSettings && options.data && (
                <>
                    <WindowSetting
                        days={options.data.consolidationWindowDays}
                        onDone={(m) => {
                            setNotice(m);
                            options.reload();
                        }}
                    />
                    <OrderSettings
                        options={options.data}
                        onDone={(m) => {
                            setNotice(m);
                            options.reload();
                        }}
                    />
                    <VisibilitySettings onDone={setNotice} />
                    <FinanceSettings onDone={setNotice} />
                </>
            )}
            <RichTable id='prc.orders' title={views.find(v=>v.value===view)?.label??'Purchase orders'} mobileRecordFields={['number','vendor','status','lines','categories','subcategories','total','validation','wait','decision']} columns={PO_COLUMNS} rows={data.rows} rowKey={(r) => r.id} onRowClick={(r) => navigate(`${PO_BASE}/${r.id}`)} empty='No orders here.' fileName='purchase-orders' height={showNew||showSettings?'h-[calc(100dvh-18rem)]':'flex-1 min-h-[16rem]'} rowClassName={(r) => (r.expired ? 'bg-red-500/10' : r.overdue ? 'bg-amber-500/10' : r.acknowledged ? 'bg-emerald-500/10' : '')} menuTitle='Purchase order tools' menuTop={close=><div className='space-y-1'>
                <p className='px-2 text-xs font-semibold text-muted'>Order workspace</p>
                <button type='button' onClick={()=>{close();navigate('organization_home/procurement_dashboard');}} className='flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-ink hover:bg-page'><BarChart3 className='h-5 w-5 text-brand'/>Procurement dashboard</button>
                {options.data?.can.journals&&<button type='button' onClick={()=>{close();navigate('organization_home/finance_journals');}} className='flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-ink hover:bg-page'><BookOpen className='h-5 w-5 text-brand'/>Journals</button>}
                {options.data?.can.settings&&<button type='button' onClick={()=>{close();setShowSettings(v=>!v);}} className='flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-ink hover:bg-page'><Settings className='h-5 w-5 text-brand'/>{showSettings?'Hide order settings':'Order settings'}</button>}
                <button type='button' onClick={()=>{close();reload();}} className='flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-ink hover:bg-page'><RefreshCw className='h-5 w-5 text-brand'/>Refresh</button>
            </div>} />
        </Screen>
    );
}

// ----- Validation results -----

const GROUPS = ['Procurement', 'Supplier', 'Cost', 'Service level', 'Deliveries', 'Approval'];
function ResultIcon({ r }: { r: Check['result'] }) {
    if (r === 'pass') return <CheckCircle2 className='h-5 w-5 shrink-0 text-green-600' aria-label='Passed' />;
    if (r === 'fail') return <XCircle className='h-5 w-5 shrink-0 text-red-400' aria-label='Failed' />;
    if (r === 'warn') return <AlertTriangle className='h-5 w-5 shrink-0 text-amber-300' aria-label='Warning' />;
    return <Info className='h-5 w-5 shrink-0 text-muted' aria-label='For information' />;
}

function ValidationView({ po }: { po: PoFull }) {
    const v = po.validation;
    if (!v.at) return <Alert tone='info'>This order has not been validated yet. Validation checks the supplier, documents, cost, budget, currency, service levels, open deliveries of the same material from any vendor, whether the order is wholly materials, services or assets, whether the quotes have expired, whether the price equals the quotation, and whether the approval route exists.</Alert>;
    const groups = [...GROUPS, ...Array.from(new Set(v.checks.map((c) => c.group))).filter((g) => !GROUPS.includes(g))];
    const failed = v.checks.filter((c) => c.result === 'fail');
    return (
        <div className='space-y-3'>
            {!v.current && <Alert tone='warn'>The order has changed since it was validated. Validate it again before confirming.</Alert>}
            <div className='flex flex-wrap items-center gap-2'>
                <Badge tone={v.fails ? 'danger' : v.warns ? 'warn' : 'brand'}>{v.fails ? `${v.fails} failed` : v.warns ? `${v.warns} warning(s)` : 'All passed'}</Badge>
                <span className='text-xs text-muted'>
                    {fmtDate(v.at)} by {v.byName}
                </span>
            </div>
            {v.ackReason && <Alert tone='info'>Reason given for the warnings: {v.ackReason}</Alert>}
            {failed.length > 0 && <Section title={`Fix ${failed.length} ${failed.length === 1 ? 'check' : 'checks'} before submitting`}>
                <ul className='divide-y divide-line'>
                    {failed.map((c) => <li key={c.code} className='flex gap-2 py-2'>
                        <ResultIcon r='fail' />
                        <div className='min-w-0 flex-1'><p className='text-sm font-semibold text-ink'>{c.label}</p><p className='text-xs text-soft'>{c.group} · {c.detail}</p></div>
                    </li>)}
                </ul>
            </Section>}
            {groups.map((g) => {
                const list = v.checks.filter((c) => c.group === g && c.result !== 'fail');
                if (!list.length) return null;
                return (
                    <Section key={g} title={g}>
                        <ul className='divide-y divide-line'>
                            {list.map((c) => (
                                <li key={c.code} className='flex gap-2 py-2'>
                                    <ResultIcon r={c.result} />
                                    <div className='min-w-0 flex-1'>
                                        <p className='text-sm text-ink'>{c.label} <span className='text-xs text-muted'>· {c.result === 'pass' ? 'Passed' : c.result === 'warn' ? 'Warning' : 'Information'}</span></p>
                                        <p className='text-xs text-soft'>{c.detail}</p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </Section>
                );
            })}
        </div>
    );
}

// ----- Approval -----

function ApprovalView({ po }: { po: PoFull }) {
    const steps = po.approval.steps;
    if (!steps.length) return <Alert tone='info'>The approval levels are worked out when the order is confirmed, from its value and the chart of authority.</Alert>;
    return (
        <Section title={`Approval of ${money(po.approval.amount, po.orgCurrency)}`}>
            <ol className='space-y-2'>
                {steps.map((s) => (
                    <li key={s.level} className='flex gap-3 rounded-xl border border-line p-3'>
                        {s.status === 'approved' ? <CheckCircle2 className='h-5 w-5 shrink-0 text-emerald-400' /> : <ShieldAlert className='h-5 w-5 shrink-0 text-amber-300' />}
                        <div className='min-w-0 flex-1'>
                            <p className='text-sm text-ink'>
                                {s.level} · {s.title}
                            </p>
                            <p className='text-xs text-soft'>
                                {s.positionTitle}
                                {s.viaReportingLine ? ' (preparer’s manager)' : ''}
                            </p>
                            {s.status === 'approved' ? (
                                <div className='text-xs text-muted'><p>
                                    Approved by {s.byName}, {fmtDate(s.at)}
                                    {s.note ? `: ${s.note}` : ''}
                                </p><p>{s.interestDeclaration?.value === 'none' ? 'Declared no interest when approving.' : 'Declaration not recorded on this earlier approval.'}</p></div>
                            ) : (
                                <p className='text-xs text-soft'>Waiting · the approver declares their interest when deciding</p>
                            )}
                        </div>
                    </li>
                ))}
            </ol>
            {(po.approval.declarations ?? []).map((d) => <p key={`${d.uid}-${d.at}`} className='text-sm text-soft'>{d.name} declared an interest on {d.orderId} at {d.level} and stood aside. Another eligible approver is needed.</p>)}
            <p className='text-xs text-muted'>Chart of authority version {po.approval.authorityVersion}. Levels are approved in order by people holding the job role shown.</p>
        </Section>
    );
}

function InterestChoice({ open, vendor, onClose, onNone, onDeclare }: { open: boolean; vendor: string; onClose: () => void; onNone: () => void; onDeclare: () => void }) {
    const titleId = useId();
    const panel = useRef<HTMLDivElement>(null);
    const cancel = useRef<HTMLButtonElement>(null);
    const z = useModalLifecycle(open, panel, onClose, cancel);
    if (!open) return null;
    return createPortal(<div style={{ zIndex: z }} className='fixed inset-0 flex items-end justify-center sm:items-center sm:p-4' role='presentation'>
        <button type='button' aria-label='Cancel' tabIndex={-1} className='absolute inset-0 bg-black/60' onClick={onClose} />
        <div ref={panel} tabIndex={-1} role='dialog' aria-modal='true' aria-labelledby={titleId} className='relative flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-line bg-panel sm:max-w-md sm:rounded-2xl'>
            <div className='space-y-3 overflow-y-auto p-4'>
                <h2 id={titleId} className='text-base font-semibold text-ink'>Declaration of interest</h2>
                <p className='text-sm text-soft'>Do you have a personal, financial or other interest in this order or its supplier, {vendor}?</p>
                <p className='text-sm text-soft'>If yes, record it and another eligible person will decide.</p>
                <div className='grid gap-2'><Button onClick={onNone}>No, I have no interest</Button><Button variant='secondary' onClick={onDeclare}>Yes, I have an interest</Button></div>
            </div>
            <div className='border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]'><button ref={cancel} type='button' onClick={onClose} className='min-h-11 w-full rounded-xl border border-line text-sm font-semibold text-soft'>Cancel</button></div>
        </div>
    </div>, document.body);
}

// ----- Trace -----

function TraceView({ id }: { id: string }) {
    const { data, error, loading } = useLoad(() => callBackend<Trace>(`${API}/orders/trace`, { id }), [id]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the trace.'}</Alert>;
    const lt = data.leadTime;
    return (
        <div className='space-y-3'>
            <Section title='From requirement to order'>
                <Facts
                    rows={[
                        ['Requirement', data.chain.requirements.map((r) => `${r.id} ${r.title}`).join('; ')],
                        ['Quotation', data.chain.quotations.map((q) => q.number).join(', ')],
                        ['Requisition', data.chain.requisitions.map((q) => q.number).join(', ')],
                        ['Total time', data.totalHours ? span(data.totalHours) : ''],
                    ]}
                />
            </Section>
            <Section title='Lead time'>
                <Facts
                    rows={[
                        ['Quoted lead time', lt.quotedDays ? `${lt.quotedDays} days` : 'Not quoted'],
                        ['Counting from', lt.since ? fmtDate(lt.since) : 'Not sent or approved yet'],
                        ['Days elapsed', lt.elapsedDays !== null ? `${lt.elapsedDays}` : ''],
                        ['Delivered in full after', lt.actualDays !== null ? `${lt.actualDays} days` : ''],
                        ['Against the quote', lt.onTime === null ? '' : lt.onTime ? 'On time' : 'Late'],
                    ]}
                />
            </Section>
            <Section title='Where the time went'>
                <TraceBreakdown steps={data.steps ?? []} byParty={data.byParty ?? []} totalHours={data.totalHours} />
            </Section>
            <Section title='Milestones'>
                <ol className='space-y-1'>
                    {data.milestones.map((m) => (
                        <li key={m.key} className='flex items-start gap-2 text-sm'>
                            <span className='mt-2 h-2 w-2 shrink-0 rounded-full bg-brand' />
                            <div className='min-w-0 flex-1'>
                                <p className='text-ink'>{m.label}</p>
                                <p className='text-xs text-muted'>
                                    {fmtDate(m.at)}
                                    {m.hoursFromPrevious ? ` · ${span(m.hoursFromPrevious)} after the step before` : ''}
                                </p>
                            </div>
                        </li>
                    ))}
                </ol>
            </Section>
            <Section title='Every step'>
                <RichTable
                    id='prc.order.trace'
                    columns={[
                        { key: 'at', label: 'When', type: 'date', value: (e) => e.at, render: (e) => fmtDate(e.at) },
                        { key: 'stage', label: 'Stage', value: (e) => e.stage },
                        { key: 'ref', label: 'Reference', value: (e) => e.ref },
                        { key: 'title', label: 'Step', value: (e) => e.title },
                        { key: 'by', label: 'By', value: (e) => e.byName },
                        { key: 'gap', label: 'Hours since previous', type: 'number', value: (e) => e.hoursSincePrevious },
                        { key: 'start', label: 'Hours since start', type: 'number', value: (e) => e.hoursSinceStart, hidden: true },
                        { key: 'note', label: 'Note', value: (e) => e.note, hidden: true },
                    ]}
                    rows={data.timeline}
                    rowKey={(e) => `${e.at}-${e.stage}-${e.title}-${e.ref}`}
                    empty='Nothing recorded.'
                    fileName={`${id}-trace`}
                    height='h-96'
                />
            </Section>
        </div>
    );
}

/** Taxes and charges as fact rows, each on its own line. */
const chargeRows = (charges: Charge[] | undefined, currency: string): Array<[string, ReactNode]> =>
    (charges ?? []).map((c) => [`${c.kind === 'tax' ? 'Tax' : 'Charge'}: ${c.label}${c.basis === 'percent' ? ` ${c.value}%` : ''}`, `${money(c.amount, currency)}${c.note ? ` · ${c.note}` : ''}`]);

// ----- Deliveries -----

type PlanLine = { no: number; type: string; warehouse: boolean; materialId: string; materialNumber: string; materialName: string; materialWhy: string; materialFix: string; materialWaiting: string; finance: string; rule?: LineRule; costCenterId: string; costCenterCode: string; costCenterName: string; glCode: string; glName: string; legalEntityId: string; debitGlCode?: string; debitGlName?: string; creditGlCode?: string; creditGlName?: string; split?: Array<{ code: string; name: string; pct: number }> | null };
type ReceivePlan = { lines: PlanLine[]; costCenters: Record<string, Array<{ id: string; code: string; name: string }>>; canAlign: boolean; invoiceTolerancePct: number; charges: Charge[]; goodsTotal: number };
function GlPick({ id, costCenterId, value, onChange }: { id: string; costCenterId: string; value: string; onChange: (v: string) => void }) {
    const [q, setQ] = useState('');
    const found = useLoad(() => (q.trim().length >= 2 && costCenterId ? callBackend<{ items: Array<{ code: string; name: string }> }>(`${API}/req/gl`, { costCenterId, q }) : Promise.resolve({ items: [] })), [costCenterId, q]);
    return (
        <div className='space-y-1'>
            <Field id={id} label={`GL account${value ? `: ${value}` : ''}`} placeholder='Type 2+ characters to search approved accounts' value={q} onChange={(e) => setQ(e.target.value)} />
            {(found.data?.items ?? []).length > 0 && (
                <div className='max-h-40 overflow-y-auto rounded-xl border border-line'>
                    {found.data!.items.map((a) => (
                        <button key={a.code} type='button' className={`block min-h-11 w-full px-3 text-left text-sm ${a.code === value ? 'bg-brand/20 text-ink' : 'text-ink active:bg-page'}`} onClick={() => { onChange(a.code); setQ(''); }}>
                            {a.code} {a.name}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

function ReceiveForm({ po, onDone }: { po: PoFull; onDone: (m: string) => void }) {
    const plan = useLoad(() => callBackend<ReceivePlan>(`${API}/orders/receive/prepare`, { id: po.id }), [po.id]);
    const [other, setOther] = useState<Record<number, OtherUnit | undefined>>({});
    const moved = (no: number) => { const u = other[no]; return u && u.unit && Number(u.qty) > 0 ? { qty: 0, deliveredUnit: u.unit, deliveredQty: Number(u.qty) } : null; };
    const [ref, setRef] = useState('');
    const [date, setDate] = useState(todayIso());
    const [note, setNote] = useState('');
    const [qty, setQty] = useState<Record<number, string>>({});
    const [pct, setPct] = useState<Record<number, string>>({});
    const [dn, setDn] = useState<Upload | null>(null);
    const [post, setPost] = useState<Record<number, { cc: string; gl: string }>>({});
    const [postReason, setPostReason] = useState('');
    const [problem, setProblem] = useState('');
    const [compared, setCompared] = useState(false);
    const confirm = useConfirm();
    const open = po.lines.filter((l) => (l.outstanding ?? 0) > 0);
    const pl = (no: number) => plan.data?.lines.find((x) => x.no === no);
    const given = open
        .map((l) => {
            const p = pl(l.no);
            const a = post[l.no];
            const changed = !!p && !!a && (a.cc !== p.costCenterId || a.gl !== p.glCode);
            return { no: l.no, qty: other[l.no] ? 0 : Number(qty[l.no]) || 0, ...(!other[l.no] && Number(pct[l.no]) > 0 ? { pct: Number(pct[l.no]) } : {}), ...(moved(l.no) ?? {}), ...(changed ? { costCenterId: a.cc, glCode: a.gl } : {}) };
        })
        .filter((x) => x.qty > 0 || 'deliveredUnit' in x);
    const realigned = given.filter((g) => 'costCenterId' in g);
    const over = open.filter((l) => !other[l.no] && partProblem(pl(l.no)?.rule, l.unit, l.quantity, l.outstanding ?? 0, { qty: qty[l.no] ?? '', pct: pct[l.no] ?? '' }));
    const problems: string[] = [];
    if (ref.trim().length < 2) problems.push('The delivery note number');
    if (!date || date > todayIso()) problems.push('A delivery date that is not in the future');
    if (!dn) problems.push("The supplier's delivery note document");
    if (!given.length) problems.push('A quantity received for at least one line');
    if (over.length) problems.push(`A quantity the unit allows (line ${over.map((l) => l.no).join(', ')})`);
    const needMat = given.filter((g) => { const p = pl(g.no); return !!p && p.warehouse && !p.materialId; });
    if (po.versionUnconfirmed && !compared) problems.push(`That you compared the goods with V${po.ver}`);
    if (needMat.length) problems.push(`The material number of line ${needMat.map((g) => g.no).join(', ')}`);
    if (realigned.some((g) => !g.glCode)) problems.push('A GL account for each line posting elsewhere');
    if (realigned.length && postReason.trim().length < 10) problems.push('The reason for changing the posting (10+ characters)');
    // Where each received line posts, as the server will check it (the receiver verifies it before recording).
    const postingLines: ReceiptPostingLine[] = given.map((g) => {
        const p = pl(g.no), l = open.find((x) => x.no === g.no);
        const moved = 'costCenterId' in g && !!g.costCenterId;
        const cc = moved ? (plan.data?.costCenters[p?.legalEntityId ?? ''] ?? []).find((c) => c.id === g.costCenterId) : null;
        return {
            no: g.no, item: l?.itemName || l?.requirement, warehouse: p?.warehouse, type: p?.type,
            costCenterId: moved ? g.costCenterId : p?.costCenterId, costCenterCode: cc ? cc.code : p?.costCenterCode, costCenterName: cc ? cc.name : p?.costCenterName,
            glCode: moved && g.glCode ? g.glCode : p?.glCode, glName: moved ? '' : p?.glName, debitGlCode: p?.debitGlCode, debitGlName: p?.debitGlName,
            creditGlCode: p?.creditGlCode, creditGlName: p?.creditGlName, split: moved ? null : p?.split,
        };
    });
    const save = () =>
        confirm.ask(
            {
                title: 'Record the delivery',
                message: <div className='space-y-2'><p>{`${given.length} line(s) on delivery note ${ref.trim()}, dated ${date}.${realigned.length ? ` Posting changed on line ${realigned.map((g) => g.no).join(', ')}.` : ''}`}</p><ReceiptPostingCheck lines={postingLines} /></div>,
                confirmLabel: 'Record delivery',
                acknowledge: 'The quantities are what was physically received and counted, and the attached delivery note is the supplier’s. I verified the cost center and GL account each line posts to.',
            },
            async () => {
                const out = await callBackend<{ inspectionId?: string }>(`${API}/orders/receive`, {
                    id: po.id,
                    ref,
                    date,
                    note,
                    lines: given,
                    deliveryNote: { kind: 'delivery_note', ...dn },
                    versionChecked: compared,
                    ...(realigned.length ? { postingReason: postReason } : {}),
                    ...receiptPostingOf(postingLines),
                });
                setRef('');
                setNote('');
                setQty({});
                setPct({});
                setDn(null);
                setPost({});
                setPostReason('');
                setOther({});
                onDone(out.inspectionId ? `Delivery recorded. The goods are in quarantine until ${out.inspectionId} is done.` : 'Delivery recorded. Open it in the history to add the invoice.');
            }
        );
    return (
        <Section title='Record a delivery'>
            {po.versionUnconfirmed && <VersionCheck ver={po.ver} had={po.supplierHas} checked={compared} onChange={setCompared} />}
            <Field id='rc-ref' label='Delivery note number *' value={ref} maxLength={40} onChange={(e) => setRef(e.target.value)} />
            <Field id='rc-date' label='Delivery date *' type='date' max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
            <FilePick label='Delivery note document *' value={dn} onPick={setDn} onError={setProblem} />
            {plan.data && plan.data.lines.some((x) => x.finance === 'blocked') && <Alert tone='error'>Finance is blocked or closed for a legal entity on this order, so the delivery will be refused.</Alert>}
            {open.map((l) => {
                const p = pl(l.no);
                const a = post[l.no];
                const ccs = p ? plan.data?.costCenters[p.legalEntityId] ?? [] : [];
                const alignable = !!p && !p.warehouse && !!plan.data?.canAlign && (Number(qty[l.no]) || 0) > 0;
                return (
                <div key={l.no} className='space-y-1'>
                {!other[l.no] && p && <PartField id={`rc-q-${l.no}`} label={`Line ${l.no} · ${l.itemName || l.requirement} (outstanding ${l.outstanding} ${l.unit})`} unit={l.unit} ordered={l.quantity} outstanding={l.outstanding ?? 0} rule={p.rule} value={{ qty: qty[l.no] ?? '', pct: pct[l.no] ?? '' }} onChange={(v) => { setQty({ ...qty, [l.no]: v.qty }); setPct({ ...pct, [l.no]: v.pct }); }} />}
                <UnitAtReceipt poId={po.id} no={l.no} item={`${l.itemName || l.requirement} (outstanding ${l.outstanding} ${l.unit})`} orderedUnit={l.unit} value={other[l.no]} onChange={(u) => setOther({ ...other, [l.no]: u })} />
                {p?.warehouse && (p.materialId ? (
                    <p className='text-xs text-muted'>Received into stock as {p.materialNumber} {p.materialName}</p>
                ) : (
                    <LineMaterialFix poId={po.id} no={l.no} gap={p} categoryCode={l.categoryCode ?? ''} subcategoryCode={l.subcategoryCode ?? ''} onDone={plan.reload} />
                ))}
                {p && !p.warehouse && (
                    <p className='text-xs text-muted'>
                        Posts to {p.costCenterCode} {p.costCenterName}
                        {p.type !== 'asset' ? ` · GL ${p.glCode} ${p.glName}` : ' · asset clearing'}
                        {a && (a.cc !== p.costCenterId || a.gl !== p.glCode) ? ` → ${ccs.find((c) => c.id === a.cc)?.code ?? a.cc}${p.type !== 'asset' ? ` / ${a.gl || '?'}` : ''}` : ''}
                    </p>
                )}
                {alignable && (
                    <details className='rounded-xl border border-line px-2 py-1'>
                        <summary className='min-h-11 cursor-pointer py-2 text-xs text-brand'>Align the cost center or GL account</summary>
                        <div className='space-y-1 pb-2'>
                            <SelectField id={`rc-cc-${l.no}`} label='Cost center (same legal entity)' value={a?.cc ?? p!.costCenterId} onChange={(e) => setPost({ ...post, [l.no]: { cc: e.target.value, gl: p!.type === 'asset' ? p!.glCode : '' } })}>
                                {ccs.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.code} {c.name}
                                    </option>
                                ))}
                            </SelectField>
                            {p!.type !== 'asset' && <GlPick id={`rc-gl-${l.no}`} costCenterId={a?.cc ?? p!.costCenterId} value={a?.gl ?? p!.glCode} onChange={(gl) => setPost({ ...post, [l.no]: { cc: a?.cc ?? p!.costCenterId, gl } })} />}
                            {a && <Button variant='secondary' onClick={() => { const n = { ...post }; delete n[l.no]; setPost(n); }}>Keep the order posting</Button>}
                        </div>
                    </details>
                )}
                </div>
                );
            })}
            {realigned.length > 0 && <Field id='rc-why' label='Reason for changing the posting *' value={postReason} maxLength={300} onChange={(e) => setPostReason(e.target.value)} />}
            <Field id='rc-note' label='Note, optional' value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            {problem && <Alert tone='error'>{problem}</Alert>}
            {problems.length > 0 && (
                <div className='rounded-xl border border-amber-500 p-3 text-xs text-ink'>
                    <p className='font-semibold'>Still needed:</p>
                    <ul className='list-disc pl-5'>
                        {problems.map((p) => (
                            <li key={p}>{p}</li>
                        ))}
                    </ul>
                </div>
            )}
            <Button disabled={problems.length > 0} onClick={save}>
                Record delivery
            </Button>
            {confirm.sheet}
        </Section>
    );
}

// ----- One order -----

type Tab = 'overview' | 'consolidate' | 'validation' | 'approval' | 'deliveries' | 'deliverydash' | 'quotes' | 'trace' | 'history';

/** Milestones of a service line, agreed before approval. The service is then received milestone by milestone. */
function Milestones({ poId, line, onDone }: { poId: string; line: Line; onDone: (m: string) => void }) {
    const saved = (line as Line & { milestones?: Array<{ name: string; pct: number }> }).milestones ?? [];
    const [rows, setRows] = useState<Array<{ name: string; pct: string }> | null>(null);
    const confirm = useConfirm();
    const sum = (rows ?? []).reduce((s, r) => s + (Number(r.pct) || 0), 0), ok = !!rows?.length && Math.abs(sum - 100) < 0.005 && rows.every((r) => r.name.trim().length >= 3 && Number(r.pct) > 0);
    return (
        <Section title={`Milestones of line ${line.no}`} right={!rows ? <Button variant='secondary' onClick={() => setRows(saved.length ? saved.map((m) => ({ name: m.name, pct: String(m.pct) })) : [{ name: '', pct: '' }])}>{saved.length ? 'Change' : 'Set'}</Button> : undefined}>
            {!rows && <p className='text-sm text-soft'>{saved.length ? saved.map((m) => `${m.name} ${m.pct}%`).join(', ') : 'None. The service can be received by quantity, amount or percentage.'}</p>}
            {rows && <>
                {rows.map((r, i) => <div key={i} className='grid grid-cols-[1fr_6rem] gap-2'><Field label={`Milestone ${i + 1} *`} value={r.name} maxLength={100} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} /><Field label='% *' inputMode='decimal' value={r.pct} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, pct: e.target.value.replace(/[^\d.]/g, '') } : x)))} /></div>)}
                <p className={`text-xs ${Math.abs(sum - 100) < 0.005 ? 'text-muted' : 'text-amber-400'}`}>Together {Math.round(sum * 100) / 100}%, they must make 100%.</p>
                <div className='flex flex-wrap gap-2'>
                    <Button variant='secondary' disabled={rows.length >= 20} onClick={() => setRows([...rows, { name: '', pct: '' }])}>Add</Button>
                    <Button variant='secondary' onClick={() => setRows(null)}>Cancel</Button>
                    {saved.length > 0 && <Button variant='danger' onClick={() => confirm.ask({ title: 'Remove the milestones', message: 'The service is then received by quantity, amount or percentage.', confirmLabel: 'Remove', tone: 'danger' }, async () => { await callBackend(`${API}/orders/service/milestones`, { id: poId, no: line.no, clear: true }); setRows(null); onDone('Milestones removed. Validate the order again.'); })}>Remove</Button>}
                    <Button disabled={!ok} onClick={() => confirm.ask({ title: 'Save the milestones', message: 'They become part of what is approved. The order is validated again.', confirmLabel: 'Save' }, async () => { await callBackend(`${API}/orders/service/milestones`, { id: poId, no: line.no, milestones: rows.map((r) => ({ name: r.name, pct: Number(r.pct) })) }); setRows(null); onDone('Milestones saved. Validate the order again.'); })}>Save</Button>
                </div>
            </>}
            {confirm.sheet}
        </Section>
    );
}

function OrderDetail({ id, initialAction }: { id: string; initialAction?: 'approve' | 'reject' }) {
    const { data, setData, error, loading, reload } = useLoad(() => callBackend<PoFull>(`${API}/orders/get`, { id }), [id]);
    const [tab, setTab] = useState<Tab>(() => initialAction ? 'approval' : restoredTableTab<Tab>(['overview','consolidate','validation','approval','deliveries','deliverydash','quotes','trace','history'], 'overview'));
    const [buyType, setBuyType] = useState(false);
    const [notice, setNotice] = useState('');
    const [noticeTone, setNoticeTone] = useState<'success' | 'warn'>('success');
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);
    const validating = useRef(false);
    const [interestOpen, setInterestOpen] = useState(false);
    const [extra, setExtra] = useState<'' | 'advance' | 'return'>('');
    const [contractRef, setContractRef] = useState<string | null>(null);
    const [notes, setNotes] = useState<string | null>(null);
    const confirm = useConfirm();
    const lines = useMemo(() => data?.lines ?? [], [data]);
    // One tap: the checks run, and when nothing fails the order goes on to confirmation.
    const [submitNext, setSubmitNext] = useState(false), onward = useRef<() => void>(() => undefined);
    const quickStarted = useRef(false), quickAction = useRef<() => void>(() => undefined);
    useEffect(() => { if (submitNext && data?.can.confirm) { setSubmitNext(false); onward.current(); } }, [submitNext, data]);
    useEffect(() => { if (initialAction && data && !quickStarted.current) { quickStarted.current = true; quickAction.current(); } }, [initialAction, data]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Order not found.'}</Alert>;
    const po = data;
    const c = po.can;
    const done = (m: string) => {
        setNoticeTone('success');
        setNotice(m);
        setProblem('');
        reload();
    };
    const call = async (path: string, body: Record<string, unknown>, ok: string) => {
        await callBackend(`${API}/orders/${path}`, { id, ...body });
        done(ok);
    };

    const validate = async () => {
        if (validating.current) return;
        validating.current = true;
        setBusy(true);
        setProblem('');
        setNotice('');
        setTab('validation');
        try {
            const out = await callBackend<{ fails: number; warns: number }>(`${API}/orders/validate`, { id });
            const updated = await callBackend<PoFull>(`${API}/orders/get`, { id });
            setData(updated);
            if (out.fails) setProblem(`${out.fails} ${out.fails === 1 ? 'check needs' : 'checks need'} attention. Fix the items listed first, then check again.`);
            else {
                setNoticeTone(out.warns ? 'warn' : 'success');
                setNotice(out.warns ? `Checks complete: ${out.warns} ${out.warns === 1 ? 'warning needs' : 'warnings need'} review before submission.` : 'Checks complete. Review and confirm to send the order for approval.');
                if (updated.can.confirm) setSubmitNext(true);
            }
        } catch (e) {
            setProblem(messageOf(e));
        } finally {
            validating.current = false;
            setBusy(false);
        }
    };
    const waitCheck = po.validation.checks.find((x) => x.code === 'consolidation.window' && x.result === 'warn');
    const approvalContext = { approvalOrderId: po.id, approvalLevel: po.approval.steps.find((s) => s.status === 'pending')?.level || '', approvalRev: po.rev, approvalStartedAt: po.approval.startedAt || '' };
    const confirmOrder = () =>
        confirm.ask(
            {
                title: waitCheck ? `${po.number} could wait to consolidate` : `Confirm ${po.number}`,
                message: <div className='space-y-2'><p>{`${waitCheck ? `${waitCheck.detail} ` : ''}${po.validation.warns > 0 ? `${po.validation.warns} warning(s) need your written reason. ` : ''}The order goes to approval: ${po.approval.steps.length ? po.approval.steps.map((s) => s.level).join(' then ') : 'the levels the chart of authority sets for its value'}. You will not be able to change it unless an approver returns it.`}</p><PostingCheck lines={po.lines} keyOf={poKey} /></div>,
                confirmLabel: 'Confirm for approval',
                acknowledge: (waitCheck ? 'I have reviewed the lines and the validation results, and release the order now although it could wait to consolidate.' : 'I have reviewed the lines and the validation results.') + ' ' + VERIFY_ACK,
                reason: po.validation.warns > 0 ? { label: waitCheck ? 'Why release now instead of consolidating (and the other warnings)' : 'Why the warnings are acceptable', minLength: 20, placeholder: 'Explain each warning you accept' } : undefined,
            },
            async (reason) => call('confirm', { acknowledge: true, reason, ...postingOf(po.lines, poKey) }, 'Confirmed and sent for approval.')
        );
    onward.current = confirmOrder;
    const approve = () =>
        confirm.ask(
            {
                title: `Approve ${po.number}`,
                message: (
                    <div className='space-y-2'>
                        <p>{`${money(po.total, po.currency)} (${money(po.baseTotal, po.orgCurrency)}) from ${po.vendorName}, at level ${po.waitingFor}.`}</p>
                        <PostingCheck lines={po.lines} keyOf={poKey} />
                        <div role='note' className='rounded-xl border-2 border-amber-500 bg-amber-500/10 p-3 text-sm'>
                            <p className='font-semibold'>Notice of responsibility</p>
                            <p>{responsibilityNotice({ amount: money(po.baseTotal, po.orgCurrency), vendor: po.vendorName, level: po.waitingFor, position: po.approval?.steps?.find((s) => s.status === 'pending')?.positionTitle || '' })}</p>
                        </div>
                    </div>
                ),
                confirmLabel: 'Approve',
                acknowledge: `I have reviewed the lines, the validation results and the amount. ${RESPONSIBILITY_ACKNOWLEDGEMENT}`,
            },
            async () => call('approve', { acknowledge: true, responsibilityAcknowledged: true, responsibilityVersion: RESPONSIBILITY_VERSION, interest: 'none', ...approvalContext }, 'Your approval and declaration are recorded.')
        );
    const declareInterest = () => confirm.ask(
        { title: 'Declare your interest', message: 'Your declaration is recorded and this approval stays pending for another eligible person.', confirmLabel: 'Declare interest', reason: { label: 'Describe your interest', minLength: 10, placeholder: 'Describe the relationship or interest' } },
        async (reason) => { await call('interest', { note: reason, ...approvalContext }, 'Your interest is recorded. Another eligible person must approve this order.'); setTab('approval'); }
    );
    const withReason = (title: string, path: string, label: string, message: string, ok: string, danger = false) =>
        confirm.ask({ title, message, confirmLabel: label, tone: danger ? 'danger' : 'primary', reason: { label: 'Reason', minLength: 10, placeholder: 'Say why' } }, async (reason) => call(path, { reason }, ok));
    quickAction.current = () => { if (!c.approve) return; if (initialAction === 'approve') setInterestOpen(true); else if (initialAction === 'reject') withReason(`Reject ${po.number}`, 'reject', 'Reject', 'The order is closed for good with your reason, and its requisitions become available again.', 'Order rejected.', true); };
    // Return, amend: the server makes a new version and we move to it.
    const toNewVersion = (title: string, path: string, label: string, message: string, minLength: number) =>
        confirm.ask({ title, message, confirmLabel: label, reason: { label: 'Reason', minLength, placeholder: 'Say why' } }, async (reason) => {
            const out = await callBackend<{ id: string }>(`${API}/orders/${path}`, { id, reason });
            navigate(`${PO_BASE}/${out.id}`);
        });
    const sendEmail = () =>
        confirm.ask({ title: `Email ${po.number}`, message: `The order is emailed to the supplier contact on record${po.vendorEmail ? ` (${po.vendorEmail})` : ''}.`, confirmLabel: 'Send email' }, async () => call('send', { method: 'email' }, 'Sent to the supplier by email.'));
    const markPrinted = () =>
        confirm.ask({ title: `Printed and sent`, message: `Record that ${po.number} was printed and sent to ${po.vendorName}.`, confirmLabel: 'Record', acknowledge: 'I have printed the order and sent it to the supplier.' }, async () => call('send', { method: 'print', acknowledge: true }, 'Recorded as printed and sent.'));
    const saveDetails = () =>
        confirm.ask({ title: 'Save order details', message: 'Changing the order means it has to be validated again.', confirmLabel: 'Save' }, async () => {
            await call('update', { contractRef: contractRef ?? po.contractRef, notes: notes ?? po.notes }, 'Details saved. Validate the order again.');
            setContractRef(null);
            setNotes(null);
        });

    const primary = c.validate ? (
        <Button busy={busy} onClick={() => void validate()}>
            {busy ? 'Checking…' : 'Check and submit'}
        </Button>
    ) : c.confirm ? (
        <Button onClick={confirmOrder}>Confirm</Button>
    ) : c.approve ? (
        <Button onClick={() => setInterestOpen(true)}>Approve</Button>
    ) : undefined;
    const secondaryConfirm = c.validate && c.confirm ? (
        <Button disabled={busy} onClick={confirmOrder}>Confirm</Button>
    ) : undefined;

    const isService = po.poType === 'service';
    const agreements = [...new Set(lines.map((l) => l.agreementNumber).filter((n): n is string => !!n))];
    const newest = po.versions.reduce((m, v) => Math.max(m, v.ver), 0);
    const tabs = [
        { value: 'overview' as Tab, label: 'Overview' },
        ...(['draft', 'validated'].includes(po.status) ? [{ value: 'consolidate' as Tab, label: 'Consolidate' }] : []),
        { value: 'validation' as Tab, label: 'Validation', count: po.validation.current ? po.validation.fails || undefined : undefined },
        { value: 'approval' as Tab, label: 'Approval' },
        { value: 'deliveries' as Tab, label: isService ? 'Services' : 'Deliveries', count: (isService ? po.receipts.length : po.deliveries.length) || undefined },
        ...(['open', 'sent', 'partial', 'full', 'closed'].includes(po.status) || po.deliveries.length ? [{ value: 'deliverydash' as Tab, label: 'Delivery dashboard' }] : []),
        ...(po.seesQuotes ? [{ value: 'quotes' as Tab, label: 'Quotes' }] : []),
        { value: 'trace' as Tab, label: 'Trace' },
        { value: 'history' as Tab, label: 'History' },
    ];

    return (
        <Screen
            title={po.number}
            subtitle={`${po.vendorName} · ${money(po.total, po.currency)}`}
            onBack={() => navigate(PO_BASE)}
            actions={
                <>
                    {primary}
                    {secondaryConfirm}
                    <SignedCopyButton kind='order' id={po.id} compact />
                </>
            }
            toolbar={<Segmented label='Order sections' value={tab} options={tabs} onChange={setTab} />}
        >
            {notice && <Alert tone={noticeTone}>{notice}</Alert>}
            {initialAction && !c.approve && <Alert tone='info'>{po.approveWhy || 'This order is no longer waiting for your approval.'}</Alert>}
            {problem && <Alert tone='error'>{problem}</Alert>}
            {busy && <Alert tone='info'>Checking this order. Please wait; it has not been submitted.</Alert>}
            <PurchaseStrip step={['open', 'sent', 'partial', 'full'].includes(po.status) && po.status !== 'open' ? 5 : 4} refId={po.id} />
            {po.versions.length > 1 && (
                <div className='flex flex-wrap items-center gap-2'>
                    <span className='text-xs text-muted'>Versions</span>
                    {po.versions.map((v) => (
                        <button key={v.id} type='button' onClick={() => navigate(`${PO_BASE}/${v.id}`)} className={`min-h-11 rounded-xl border px-3 text-xs ${v.current ? 'border-brand text-brand' : 'border-line text-soft'}`}>
                            V{v.ver} · {v.statusLabel}
                        </button>
                    ))}
                </div>
            )}
            <div className='flex flex-wrap items-center gap-2'>
                <Badge tone={poTone(po.status)}>{po.statusLabel}</Badge>
                <Badge tone='muted'>{po.poTypeLabel}</Badge>
                {po.buy.typeLabel && <Badge tone='brand'>{po.buy.typeLabel}</Badge>}
                <TestPurchase id={po.id} test={po.test} offer={po.testSwitch} onDone={reload} />
                {agreements.length > 0 && <Badge tone='brand'>Purchase agreement {agreements.join(', ')}</Badge>}
                {po.supplier.label && <Badge tone={po.supplier.state === 'confirmed' ? 'brand' : po.supplier.state === 'behind' ? 'danger' : 'warn'}>{po.supplier.label}</Badge>}
                {po.pricesEnd && !po.expired && <Badge tone={daysTo(po.pricesEnd) <= 5 ? 'warn' : 'muted'}>Prices: {leftText(daysTo(po.pricesEnd))}</Badge>}
                {po.expired && <Badge tone='danger'>Prices ended</Badge>}
                {po.overdue && <Badge tone='danger'>Overdue</Badge>}
                {po.waitingFor && <Badge tone='warn'>Waiting for {po.waitingFor}</Badge>}
                {po.validation.at && po.status !== 'pending_approval' && <Badge tone={po.validation.fails ? 'danger' : po.validation.warns ? 'warn' : 'brand'}>{po.validation.fails ? `${po.validation.fails} failed` : po.validation.warns ? `${po.validation.warns} warning(s)` : 'Validated'}</Badge>}
            </div>
            {po.maintenanceCancellationRequest?.at&&<Alert tone='warn'>Maintenance requests cancellation for {po.maintenanceCancellationRequest.woCode}: {po.maintenanceCancellationRequest.reason}. Do not send this order. Verify supplier processing before cancellation. Once the last PO is cancelled, the work order can close automatically, subject to safety and approval checks.</Alert>}
            {po.status === 'returned' && (
                <Alert tone='warn'>
                    This version was returned by an approver: {po.returnReason}. It is closed. The correction is made in version V{newest}.{' '}
                    <button type='button' className='min-h-11 text-brand' onClick={() => navigate(`${PO_BASE}/${po.baseNumber}`)}>Open the newest version</button>
                </Alert>
            )}
            {po.status === 'superseded' && <Alert tone='info'>A newer version has replaced this one. <button type='button' className='min-h-11 text-brand' onClick={() => navigate(`${PO_BASE}/${po.baseNumber}`)}>Open the newest version</button></Alert>}
            {po.returnReason && po.status === 'draft' && <Alert tone='warn'>Returned by an approver: {po.returnReason}</Alert>}
            {po.amendOf && ['draft', 'validated', 'pending_approval'].includes(po.status) && <Alert tone='info'>This is an amendment of {po.amendOf}: {po.amendReason}. The earlier version stays in force until this one is fully approved.</Alert>}
            {po.expired && <Alert tone='error'>The supplier's prices ended on {po.pricesEnd}. The order waits until the supplier keeps them. Approvals already given stay valid when the prices do not change.</Alert>}
            {po.supplierQuery && (
                <Alert tone='warn'>
                    {po.supplierQuery.byName} asks for a change: {po.supplierQuery.note}
                    {po.mine && <button type='button' className='block min-h-11 text-brand' onClick={() => confirm.ask({ title: 'Answer the supplier', message: 'Record what you agreed. If the order must change, start an amendment afterwards.', confirmLabel: 'Record', reason: { label: 'What was agreed', minLength: 10 } }, async (answer) => { await callBackend(`${API}/orders/question/close`, { id, answer }); done('Recorded.'); })}>Record the answer</button>}
                </Alert>
            )}
            {po.changes.length > 0 && (
                <details className='rounded-2xl border border-line bg-panel p-3' open={['pending_approval', 'open'].includes(po.status)}>
                    <summary className='min-h-11 cursor-pointer py-2 text-sm font-semibold text-ink'>What changed from {po.amendOf.replace(/^.*-/, '')} ({po.changes.length})</summary>
                    <ul className='space-y-2 pb-1 text-sm'>{po.changes.map((x) => <li key={x.no}><p className='text-ink'>{x.item}{x.what === 'removed' ? ': removed' : x.what === 'added' ? ': added' : ''}</p>{x.changes.map((y) => <p key={y.label} className='text-xs text-soft'>{y.label}: {y.from && <><s className='text-muted'>{y.from}</s> </>}<b className='text-ink'>{y.to}</b></p>)}</li>)}</ul>
                </details>
            )}
            {!po.mine && ['draft', 'validated', 'open', 'sent', 'partial'].includes(po.status) && !po.ownsCostCenter && <p className='text-xs text-muted'>This order belongs to {po.ownerName}. Only the owner can change, send, acknowledge or amend it.</p>}
            {po.spec && ['draft', 'validated'].includes(po.status) && (
                <Alert tone='info'>
                    Opened with a specification by {po.spec.byName}: {po.spec.scopes.map((x) => `${x.categoryName} › ${x.subcategoryName || 'all'}`).join(', ')}.{' '}
                    {lines.length ? '' : 'Add requisitions that fit on the Consolidate tab.'}{' '}
                    <button type='button' className='min-h-11 text-brand' onClick={() => setTab('consolidate')}>Open Consolidate</button>
                </Alert>
            )}
            {po.rejectReason && <Alert tone='error'>Rejected: {po.rejectReason}</Alert>}
            {po.sendError && <Alert tone='error'>{po.status === 'cancelled' ? po.sendError : `The automatic email failed: ${po.sendError} Try again, or print the order and send it.`}</Alert>}
            {c.approve && <Alert tone='info'>This order is waiting for your approval at {po.waitingFor}. Review the lines and the Validation tab first.</Alert>}
            {!c.approve && po.approveWhy && <p className='text-xs text-muted'>{po.approveWhy}</p>}

            {buyType && <ChangeBuyType orderId={po.id} current={po.buy.typeCode} onClose={() => setBuyType(false)} onDone={(m) => { setBuyType(false); done(m); }} />}
            {tab === 'overview' && (
                <>
                    {po.pricesEnd && <PriceValidity key={po.updatedAt} orderId={po.id} onDone={done} />}
                    <Section title='Order'>
                        <Facts
                            rows={[
                                ['Supplier', po.vendorName],
                                ['Supplier email', po.vendorEmail],
                                ['Currency', po.currency],
                                ['Payment terms', po.paymentTermsLabel],
                                ['Buyer group', po.groups],
                                ['Order number', `${po.baseNumber} · version V${po.ver}`],
                                ['Kind of purchase', po.poTypeLabel],
                                ['Procurement type', <span key='bt' className='inline-flex flex-wrap items-center gap-2'>{po.buy.typeLabel || 'Not set'}{c.edit && <button type='button' className='min-h-11 text-brand' onClick={() => setBuyType(true)}>Change</button>}</span>],
                                ['Source of the need', po.buy.sourceLabel],
                                ['Bought by', po.buy.method],
                                ['Owner', po.ownerName],
                                ['Prepared by', po.createdByName],
                                ['Age', `${po.ageDays} days${po.dueOn ? `; due ${po.dueOn}` : ''}`],
                                ['Contract reference', po.contractRef],
                                ['Requisitions', po.requisitions.join(', ')],
                                ['Sent', po.sentAt ? `${fmtDate(po.sentAt)} by ${po.sentByName} (${po.sentMethod === 'email' ? 'email' : 'printed'})` : ''],
                            ]}
                        />
                        {po.notes && <p className='text-sm text-soft'>{po.notes}</p>}
                    </Section>
                    <Section title='Value and currency'>
                        <Facts
                            rows={[
                                ['Goods or services (after discount)', money(po.total, po.currency)],
                                ...(po.grossGoods && po.total !== null && po.grossGoods > po.total + 0.005 ? ([['Before discount', money(po.grossGoods, po.currency)]] as Array<[string, ReactNode]>) : []),
                                ...chargeRows(po.charges, po.currency),
                                ['Order total with taxes and charges', money(po.grandTotal ?? po.total, po.currency)],
                                ...(po.currency !== po.orgCurrency
                                    ? ([
                                          ['Rate used', po.fxRate ? `1 ${po.currency} = ${po.fxRate} ${po.orgCurrency}${po.fxAsOf ? ` (${fmtDate(po.fxAsOf)})` : ''}` : ''],
                                          ['Latest rate', po.latestRate ? `1 ${po.currency} = ${po.latestRate} ${po.orgCurrency}${po.ratesAsOf ? ` (${fmtDate(po.ratesAsOf)})` : ''}` : 'No latest rate on the currency list'],
                                          ['At the latest rate', po.latestBase !== null ? money(po.latestBase, po.orgCurrency) : ''],
                                      ] as Array<[string, ReactNode]>)
                                    : []),
                                [`Value in ${po.orgCurrency}`, po.baseTotal ? `${money(po.baseTotal, po.orgCurrency)} (chart of authority: discounted amount plus taxes and charges)` : 'Worked out when validated'],
                            ]}
                        />
                    </Section>
                    <Section title={`Lines (${lines.length})`}>
                        <RichTable id='prc.order.lines' tabKey='overview' columns={LINE_COLUMNS(po.currency, ['open', 'sent', 'partial', 'full'].includes(po.status))} rows={lines} rowKey={(l) => String(l.no)} empty='No lines.' fileName={`${po.number}-lines`} height='h-96' rowClassName={(l) => (po.expired && l.quoteValidUntil && l.quoteValidUntil < todayIso() ? 'bg-red-500/10' : l.agreementNumber ? 'bg-blue-500/10' : '')} />
                    </Section>
                    {po.emergencyId && <Alert tone='warn'>Bought under a declared emergency. Nothing is paid until it is ratified. <button type='button' className='min-h-11 text-brand' onClick={() => navigate(`organization_home/emergency_purchases/${po.emergencyId}`)}>Open {po.emergencyId}</button></Alert>}
                    {isService && <PlanPanel key={po.servicePlan?.termsId ?? 'none'} poId={po.id} plan={po.servicePlan ?? null} can={!!c.servicePlan} onDone={done} />}
                    {c.milestones && lines.filter((l) => l.no).map((l) => <Milestones key={l.no} poId={po.id} line={l} onDone={done} />)}
                    {(c.advance || c.returnGoods) && (
                        <Section title='Advance and returns'>
                            <div className='flex flex-wrap gap-2'>
                                {c.advance && <Button variant='secondary' aria-expanded={extra === 'advance'} onClick={() => setExtra(extra === 'advance' ? '' : 'advance')}>Supplier advance</Button>}
                                {c.returnGoods && <Button variant='secondary' aria-expanded={extra === 'return'} onClick={() => setExtra(extra === 'return' ? '' : 'return')}>Return goods</Button>}
                            </div>
                            {extra === 'advance' && <AdvanceForm poId={po.id} onDone={(_x, m) => { setExtra(''); done(m); }} />}
                            {extra === 'return' && <ReturnForm poId={po.id} onDone={(_x, m) => { setExtra(''); done(m); }} />}
                        </Section>
                    )}
                    {c.edit && (
                        <Section title='Details'>
                            <Field id='po-contract' label='Contract reference, optional' value={contractRef ?? po.contractRef} maxLength={60} onChange={(e) => setContractRef(e.target.value)} />
                            <Field id='po-notes' label='Notes to the supplier, optional' value={notes ?? po.notes} maxLength={600} onChange={(e) => setNotes(e.target.value)} />
                            <Button variant='secondary' disabled={contractRef === null && notes === null} onClick={saveDetails}>
                                Save details
                            </Button>
                        </Section>
                    )}
                    {c.send && (
                        <Section title='Send to the supplier'>
                            <p className='text-sm text-soft'>{po.autoSend ? 'Automatic email is on, so this order is normally sent as soon as it is approved.' : 'Send the approved order by email, or print it and send it yourself.'}</p>
                            <div className='flex flex-wrap gap-2'>
                                <Button disabled={!po.emailReady} onClick={sendEmail}>
                                    <Send className='mr-1 h-4 w-4' /> Email to supplier
                                </Button>
                                <SignedCopyButton kind='order' id={po.id} label='Print' />
                                <Button variant='secondary' onClick={markPrinted}>
                                    I printed and sent it
                                </Button>
                            </div>
                            {!po.emailReady && <p className='text-xs text-amber-300'>No email service is connected, so print the order and record that you sent it.</p>}
                        </Section>
                    )}
                    {(po.acknowledged || c.acknowledge) && <AckPanel po={po} onDone={done} />}
                    <LinesEditor po={po} onDone={done} />
                    <ReassignPanel po={po} onDone={done} />
                    <div className='flex flex-wrap gap-2'>
                        {c.reopen && (
                            <Button variant='secondary' onClick={() => withReason(`Reopen ${po.number}`, 'reopen', 'Reopen', 'The validation lapses and the order can be edited again. It has not been submitted.', 'Reopened for editing.')}>
                                Reopen before submission
                            </Button>
                        )}
                        {c.amend && (
                            <Button variant='secondary' onClick={() => toNewVersion(`Amend ${po.number}`, 'amend', 'Start amendment', `A new version V${newest + 1} is made as a draft. It is validated and approved again from the start; ${po.number} stays in force until then. Anything already received is kept.`, 15)}>
                                Amend (new version)
                            </Button>
                        )}
                        {c.approve && (
                            <>
                                <Button variant='secondary' onClick={() => toNewVersion(`Return ${po.number}`, 'return', 'Return', `This version is closed with your reason and a new draft version V${newest + 1} is made for the owner to correct. It is then validated, submitted and approved again.`, 10)}>
                                    Return for correction
                                </Button>
                                <Button variant='danger' onClick={() => withReason(`Reject ${po.number}`, 'reject', 'Reject', 'The order is closed for good with your reason, and its requisitions become available again.', 'Order rejected.', true)}>
                                    Reject
                                </Button>
                            </>
                        )}
                        {c.cancel && (
                            <Button variant='danger' onClick={() => po.maintenanceCancellationRequest?.at?confirm.ask({title:`Cancel ${po.number} for maintenance`,message:'Verify that no goods, services or invoices exist. For a sent PO, obtain supplier confirmation that it has not been processed and cancellation is accepted.',confirmLabel:'Acknowledge and cancel PO',tone:'danger',acknowledge:'I have verified the order has not been processed by the supplier (or was never sent) and can be cancelled.',reason:{label:'Cancellation reason / supplier confirmation reference',minLength:10}},async reason=>call('cancel',{reason,supplierNotProcessedConfirmed:true},'Cancellation acknowledged. Maintenance closure checked.')):withReason(`Cancel ${po.number}`, 'cancel', 'Cancel order', 'The order is closed and its requisitions become available again.', 'Order cancelled.', true)}>
                                Cancel order
                            </Button>
                        )}
                    </div>
                </>
            )}
            {tab === 'validation' && c.budget && (
                <Section title='More budget is needed'>
                    <p className='text-sm text-soft'>This order is over its budget or has none. It waits until the budget is approved under the chart of authority.</p>
                    <Button onClick={() => confirm.ask({ title: 'Ask for budget', message: `${money(po.baseTotal, po.orgCurrency)} for ${po.number}.`, confirmLabel: 'Send for approval', reason: { label: 'Why must the budget cover it?', minLength: 20 } }, async (reason) => { const r = await callBackend<{ id: string }>(`${API}/budget/request`, { poId: po.id, reason }); done(`${r.id} sent for approval. Validate again once it is approved.`); })}>Ask for budget</Button>
                </Section>
            )}
            {tab === 'validation' && !busy && <ValidationView po={po} />}
            {tab === 'approval' && <ApprovalView po={po} />}
            {tab === 'deliveries' && isService && po.servicePlan && <ServiceWork orderId={po.id} canRender={c.renderService} onDone={done} />}
            {tab === 'deliveries' && isService && <ServicePanel po={po} onDone={done} />}
            {tab === 'quotes' && po.seesQuotes && <QuotesView id={po.id} />}
            {tab === 'deliveries' && !isService && <DeliveriesTab po={po as unknown as DPo} canReceive={c.receive} receiveForm={<ReceiveForm po={po} onDone={done} />} onDone={done} />}
            {tab === 'deliveries' && isService && po.deliveries.length > 0 && <DeliveriesTab po={po as unknown as DPo} canReceive={false} receiveForm={null} onDone={done} />}
            {tab === 'deliverydash' && <DeliveryDashboard po={po as unknown as DPo} />}
            {tab === 'trace' && <TraceView id={id} />}
            {tab === 'consolidate' && <ConsolidationView id={id} onAttached={done} />}
            {tab === 'history' && (
                <Section title='History'>
                    <HistoryList items={po.history} />
                </Section>
            )}
            {confirm.sheet}
            <InterestChoice open={interestOpen} vendor={po.vendorName} onClose={() => setInterestOpen(false)} onNone={() => { setInterestOpen(false); approve(); }} onDeclare={() => { setInterestOpen(false); declareInterest(); }} />
        </Screen>
    );
}

export default function PurchaseOrders({ kind, id, initialAction }: { kind: 'requisitions' | 'orders'; id?: string; initialAction?: 'approve' | 'reject' }) {
    if (kind === 'requisitions') return id && RQ_ID.test(id) ? <RequisitionDetail id={id} /> : <RequisitionList />;
    return id && PO_ID.test(id) ? <OrderDetail key={`${id}-${initialAction || ''}`} id={id} initialAction={initialAction} /> : <OrderList />;
}
