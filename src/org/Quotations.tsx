import type { LaborModel } from '../shared/laborModel';
import { PurchaseStrip } from './PurchaseSteps';
import { BuyerSourcing } from './Sourcing';
import { CriteriaEditor, OffersPanel, QuestionsPanel, type RfpView } from './RfpPanel';
import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Download, Paperclip, Pencil, Plus, Trash2, X, Lock } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { downloadDataUrl } from '../lib/xlsx';
import { SignedCopyButton } from './SignedCopy';
import TestPurchase from './TestPurchase';
import { holdSession } from '../lib/supplierSession';
import Sheet from '../components/Sheet';
import { CodeBig, CopyLine } from './SupplierAccess';
import PriceValidity from './PriceValidity';
import { Alert, Field, SelectField, TextArea, SearchField } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Toggle, Badge, Button, Spinner, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import { CHARGE_TYPES, type Charge } from '../shared/procurementCharges';

// Quotations (QTN + 9 digits). Procurement picks up an acknowledged purchase requirement and works it to a recommendation:
//   1. Review: decide the mode of procurement (or record that the best method is still being researched or consulted on).
//   2. Vendors: invite approved vendors. The case shows how many quotes were asked for and received.
//   3. Quotes: record each vendor's quote by item (mandatory and optional fields) and attach the vendor's document.
//   4. Analysis: the quotes are scored with the configured metrics, evaluators sign off, and procurement recommends one.
// The server decides who may do what and checks every field again; this screen only shows what it is told is allowed.

const BASE = 'organization_home/procurement_quotations';
const API = '/api/org/procurement/quotes';
const MAX_BYTES = 450 * 1024;
const CASE_ID = /^QTN\d{9}$/;

interface Method {
    code: string;
    label: string;
    note: string;
}
interface Meta {
    code: string;
    label: string;
}
interface Criterion {
    code: string;
    label: string;
    note: string;
    enabled: boolean;
    weight: number;
    whenMissing: 'skip' | 'zero';
}
interface Options {
    methods: Method[];
    currency: string;
    currencies: Array<{ code: string; name: string }>;
    rates: Record<string, number>;
    ratesAsOf: string;
    terms: Meta[];
    incoterms: Meta[];
    evaluation: { criteria: Criterion[]; classOrder: string[]; version: number };
    fieldsNote: string;
    scope: { enabled: boolean; all: boolean };
    can: { manage: boolean; evaluate: boolean; srm: boolean; metrics: boolean };
}
interface Row {
    id: string;
    number: string;
    requirementId: string;
    requirementTitle: string;
    requester: string;
    status: string;
    statusLabel: string;
    mode: string;
    modeLabel: string;
    groups: string;
    items: number;
    invited: number;
    received: number;
    estimate: number | null;
    recommended: string;
    createdByName: string;
    createdAt: string;
    updatedAt: string;
}
interface ReadyItem {
    no: number;
    type: string;
    requirement: string;
    quantity: number;
    unit: string;
    subcategoryName: string;
    budget: number | null;
    dateRequired: string;
    urgency: string;
}
interface Ready {
    id: string;
    title: string;
    requester: string;
    acknowledgedAt: string;
    items: ReadyItem[];
}
interface ListOut {
    rows: Row[];
    ready: Ready[];
    counts: { cases: number; open: number; ready: number };
}
interface CaseLine {
    no: number;
    type: string;
    requirement: string;
    technical: string;
    quantity: number;
    unit: string;
    subcategoryName: string;
    categoryName: string;
    budget: number | null;
    dateRequired: string;
    urgency: string;
    costCenterName: string;
    glCode: string;
    warehouseName: string;
    attributeView: Array<{ name: string; value: string; unit: string }>;
    lastPrice?: LastPrice | null;
}
interface LastPrice {
    unitPrice: number;
    currency: string;
    fxRate: number | null;
    vendorName: string;
    date: string;
    ref: string;
    source: string;
}
interface Invite {
    vendorId: string;
    vendorNumber: string;
    vendorName: string;
    invitedAt: string;
    invitedBy: string;
    status: string;
    note: string;
    classLabel: string;
    sourcingLabel: string;
    riskLabel: string;
    srmScore: number | null;
    vendorStatus: string;
    contactName: string;
    contactEmail: string;
    contactPhone: string;
    scopeMatch: string;
    linkSentAt?: string;
    linkSentTo?: string;
}
interface QuoteLine {
    no: number;
    bid: boolean;
    unitPrice?: number;
    quantity?: number;
    discountPct?: number | null;
    leadTimeDays?: number | null;
    warrantyMonths?: number | null;
    brand?: string;
    origin?: string;
    compliance?: string;
    note?: string;
}
interface FileMeta {
    id: string;
    name: string;
    type: string;
    size: number;
    uploadedAt: string;
    uploadedBy: string;
}
interface Quote {
    id: string;
    /** What the supplier asked for the labor inside its price. */
    labor?: Array<{ key: string; name: string; total: number; note: string; model: LaborModel }>;
    source?: string;
    entryReason?: string;
    enteredByName?: string;
    verified?: { at: string; byName: string } | null;
    submission?: number;
    vendorId: string;
    vendorName: string;
    classLabel: string;
    ref: string;
    date: string;
    validUntil: string;
    currency: string;
    fxRate: number | null;
    latestRate: number | null;
    latestBase: number | null;
    paymentTermsCode: string;
    paymentTermsLabel: string;
    incotermCode: string;
    incotermLabel: string;
    leadTimeDays: number | null;
    warrantyMonths: number | null;
    discountPct: number | null;
    deliveryTerms: string;
    vatIncluded: boolean | null;
    notes: string;
    lines: QuoteLine[];
    tech: { preference?: string; note?: string; byName?: string };
    attachments: FileMeta[];
    rule?: { document: boolean; secondCheck: boolean };
    mayVerify?: boolean;
    total: number;
    base: number | null;
    gross?: number;
    goods?: number;
    discount?: number;
    overheads?: number;
    charges?: Charge[];
    gaps: string[];
}
interface Ranked {
    quoteId: string;
    vendorId: string;
    vendorName: string;
    total: number;
    base: number | null;
    scores: Record<string, number | null>;
    used: string[];
    skipped: string[];
    score: number;
    rank: number | null;
    eligible: boolean;
    flags: string[];
}
interface Approver {
    code: string;
    title: string;
    positionCode: string;
    positionTitle: string;
    holders: number;
    viaReportingLine: boolean;
}
interface Authority {
    estimate: number | null;
    suggested: { sourcing: { method: string; methodLabel: string; minQuotes: number; minEvaluators: number; justification: boolean }; approval: { approvers: number } } | null;
    minQuotes: number;
    minEvaluators: number;
    /** Bought recently for the same cost center and category, and where this quotation falls short of the chart. */
    related: number;
    relatedIds: string[];
    gaps: string[];
    gapsByQuote: Record<string, string[]>;
    validSigns: number;
    award: number | null;
    approvers: Approver[];
}
interface Sign {
    uid: string;
    name: string;
    at: string;
    conflict: string;
    note: string;
    stale: boolean;
    counts: boolean;
}
interface CaseOut extends Row {
    test?: boolean;
    testSwitch?: boolean;
    rfp: RfpView | null;
    lines: CaseLine[];
    review: { mode?: string; note?: string; estimateTotal?: number | null; suggestedMethod?: string; minQuotes?: number; deviationReason?: string; closingDate?: string; byName?: string; at?: string };
    invites: Invite[];
    quotes: Quote[];
    ranking: Ranked[];
    signs: Sign[];
    recommendation: { quoteId: string; vendorName: string; total: number; base?: number; score: number; rank: number | null; reason: string; shortfallReason: string; byName: string; at: string; waiver?: Waiver | null } | null;
    lastWaiver?: (Waiver & { rejectedByName?: string; rejectedAt?: string; rejectReason?: string }) | null;
    authority: Authority;
    evaluation: { criteria: Criterion[] };
    history: Array<{ at: string; byName: string; action: string; note: string; from: string; to: string }>;
    currency: string;
    ratesAsOf: string;
    sealed: { on: boolean; open: boolean; closingAt: string; closed: boolean; received: number; needed: number; independent: boolean; confirmations: Array<{ name: string; at: string }>; openedAt: string };
    rules: { locked: string; notes: Array<{ title: string; source: string; kind: string }>; standstillDays: number; evaluationDays: number };
    awardNotice: { at?: string; byName?: string };
    emailReady: boolean;
    actions: { links: boolean; buyerEntry: boolean; open: boolean; verify: boolean; notify: boolean; closeNow?: boolean; asSupplier?: boolean };
    can: { review: boolean; invite: boolean; record: boolean; technical: boolean; sign: boolean; judgeWhy?: string; recommend: boolean; reopen: boolean; cancel: boolean; waiverRequest: boolean; waiverDecide: boolean; waiverWhy: string; requisition: boolean };
}
interface Waiver {
    status: 'pending' | 'approved' | 'rejected';
    reason: string;
    received: number;
    required: number;
    gaps?: string[];
    related?: number;
    value: number;
    steps: Array<{ level: string; title: string; positionTitle: string; status: string; byName: string; at: string; note: string }>;
    requestedByName: string;
    requestedAt: string;
    approvedAt?: string;
    approvedByName?: string;
}
interface VendorHit {
    id: string;
    number: string;
    name: string;
    classLabel: string;
    sourcingLabel: string;
    srmScore: number | null;
    scopeMatch: string;
}

const money = (n: number | null | undefined, cur = '') => (n === null || n === undefined ? '-' : `${cur ? `${cur} ` : ''}${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`);
const tone = (s: string): 'brand' | 'muted' | 'danger' | 'warn' => (s === 'recommended' ? 'brand' : s === 'cancelled' ? 'danger' : s === 'sourcing' ? 'brand' : 'warn');
const fileSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const TECH_LABEL: Record<string, string> = { preferred: 'Preferred', acceptable: 'Acceptable', not_acceptable: 'Not acceptable' };

function readFile(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error('Could not read that file.'));
        r.readAsDataURL(file);
    });
}

// ----- List -----

const COLUMNS: Array<Column<Row>> = [
    { key: 'number', label: 'Number', value: (r) => r.number, render: (r) => <span className='font-mono text-xs'>{r.number}</span> },
    { key: 'req', label: 'Requirement', value: (r) => r.requirementTitle },
    { key: 'requirementId', label: 'Requirement no.', value: (r) => r.requirementId, hidden: true },
    { key: 'status', label: 'Status', value: (r) => r.statusLabel, render: (r) => <Badge tone={tone(r.status)}>{r.statusLabel}</Badge> },
    { key: 'mode', label: 'Mode of procurement', value: (r) => r.modeLabel || 'Not decided' },
    { key: 'items', type: 'number', label: 'Items', value: (r) => r.items },
    { key: 'invited', type: 'number', label: 'Quotes asked', value: (r) => r.invited },
    { key: 'received', type: 'number', label: 'Quotes received', value: (r) => r.received },
    { key: 'estimate', type: 'number', label: 'Estimate', value: (r) => r.estimate ?? '' },
    { key: 'recommended', label: 'Recommended vendor', value: (r) => r.recommended },
    { key: 'groups', label: 'Buyer group', value: (r) => r.groups, hidden: true },
    { key: 'requester', label: 'Requester', value: (r) => r.requester, hidden: true },
    { key: 'updated', type: 'date', label: 'Updated', value: (r) => r.updatedAt, render: (r) => fmtDate(r.updatedAt), hidden: true },
];

// The last price paid or agreed for the same item, and how a quoted price compares with it.
function LastPriceNote({ lp, now, nowCurrency }: { lp: LastPrice; now?: number; nowCurrency?: string }) {
    const same = now !== undefined && nowCurrency === lp.currency && lp.unitPrice > 0;
    const pct = same ? Math.round(((now! - lp.unitPrice) / lp.unitPrice) * 1000) / 10 : null;
    return (
        <p className='text-xs text-soft'>
            Last price {money(lp.unitPrice, lp.currency)} from {lp.vendorName || 'a vendor'}, {lp.date} ({lp.source.toLowerCase()} {lp.ref})
            {pct !== null && (
                <span className={pct > 0 ? 'text-amber-300' : pct < 0 ? 'text-emerald-300' : 'text-muted'}>
                    {' '}· {pct > 0 ? `${pct}% higher` : pct < 0 ? `${Math.abs(pct)}% lower` : 'unchanged'}
                </span>
            )}
        </p>
    );
}

function ReadyCard({ r, onStart }: { r: Ready; onStart: (r: Ready, nos: number[]) => void }) {
    const [open, setOpen] = useState(false);
    const [picked, setPicked] = useState<Set<number>>(new Set(r.items.map((i) => i.no)));
    return (
        <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
            <button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='flex min-h-11 w-full items-center gap-2 text-left'>
                {open ? <ChevronDown className='h-4 w-4 shrink-0' /> : <ChevronRight className='h-4 w-4 shrink-0' />}
                <span className='min-w-0 flex-1'>
                    <span className='block font-mono text-xs text-brandsoft'>{r.id}</span>
                    <span className='block truncate text-sm font-semibold text-ink'>{r.title}</span>
                    <span className='block text-xs text-muted'>{r.requester} · {r.items.length} item{r.items.length === 1 ? '' : 's'} to source</span>
                </span>
            </button>
            {open && (
                <>
                    <ul className='divide-y divide-line rounded-xl border border-line'>
                        {r.items.map((i) => (
                            <li key={i.no}>
                                <label className='flex min-h-11 items-start gap-3 px-3 py-2 text-sm text-ink'>
                                    <input
                                        type='checkbox'
                                        checked={picked.has(i.no)}
                                        onChange={(e) => {
                                            const next = new Set(picked);
                                            if (e.target.checked) next.add(i.no);
                                            else next.delete(i.no);
                                            setPicked(next);
                                        }}
                                        className='mt-0.5 h-5 w-5 shrink-0 accent-emerald-500'
                                    />
                                    <span className='min-w-0 flex-1'>
                                        <span className='block'>{i.no} · {i.requirement}</span>
                                        <span className='block text-xs text-muted'>{i.quantity} {i.unit} · {i.subcategoryName}{i.budget ? ` · budget ${money(i.budget)}` : ''}</span>
                                    </span>
                                </label>
                            </li>
                        ))}
                    </ul>
                    <Button disabled={picked.size === 0} onClick={() => onStart(r, [...picked].sort((a, b) => a - b))}>
                        <Plus className='mr-1 h-4 w-4' /> Start quotation ({picked.size})
                    </Button>
                </>
            )}
        </section>
    );
}

function List() {
    const options = useLoad(() => callBackend<Options>(`${API}/options`));
    const { data, error, loading } = useLoad(() => callBackend<ListOut>(`${API}/list`, {}));
    const [view, setView] = useState<'cases' | 'ready'>('cases');
    const confirm = useConfirm();

    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'You do not have permission to view quotations.'}</Alert>;

    const start = (r: Ready, nos: number[]) =>
        confirm.ask(
            {
                title: `Start a quotation for ${r.id}`,
                message: `${nos.length} item${nos.length === 1 ? '' : 's'} of ${r.title} will be taken into a new quotation. You then review them and decide the mode of procurement.`,
                confirmLabel: 'Start',
            },
            async () => {
                const out = await callBackend<{ id: string }>(`${API}/create`, { requirementId: r.id, lineNos: nos });
                navigate(`${BASE}/${out.id}`);
            }
        );

    return (
        <Screen
            title='Quotations'
            subtitle={options.data?.scope.enabled && !options.data.scope.all ? 'Your buyer groups only' : 'Sourcing and comparing quotes'}
            onBack={() => navigate('organization_home')}
            toolbar={
                <Segmented
                    label='Quotation views'
                    value={view}
                    options={[
                        { value: 'cases', label: 'Quotations', count: data.counts.cases },
                        ...(options.data?.can.manage ? [{ value: 'ready' as const, label: 'Ready to source', count: data.counts.ready }] : []),
                    ]}
                    onChange={setView}
                />
            }
        >
            {view === 'cases' ? (
                <RichTable id='prc.quotations' title='Quotations' columns={COLUMNS} rows={data.rows} rowKey={(r) => r.id} onRowClick={(r) => navigate(`${BASE}/${r.id}`)} empty='No quotations yet.' fileName='quotations' height='h-[calc(100dvh-18rem)]' />
            ) : data.ready.length === 0 ? (
                <p className='text-sm text-muted'>No acknowledged requirements are waiting for quotations{options.data?.scope.enabled && !options.data.scope.all ? ' in your buyer groups' : ''}.</p>
            ) : (
                data.ready.map((r) => <ReadyCard key={r.id} r={r} onStart={start} />)
            )}
            {confirm.sheet}
        </Screen>
    );
}

// ----- A quote form -----

interface Draft {
    ref: string;
    date: string;
    validUntil: string;
    currency: string;
    fxRate: string;
    paymentTermsCode: string;
    leadTimeDays: string;
    warrantyMonths: string;
    discountPct: string;
    incotermCode: string;
    deliveryTerms: string;
    vatIncluded: '' | 'yes' | 'no';
    notes: string;
    lines: Array<{ no: number; bid: boolean; unitPrice: string; quantity: string; discountPct: string; leadTimeDays: string; warrantyMonths: string; brand: string; origin: string; compliance: string; note: string }>;
    charges: ChargeDraft[];
}
type ChargeDraft = { code: string; basis: 'amount' | 'percent'; value: string; note: string };

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

function draftOf(c: CaseOut, vendorId: string, orgCurrency: string): Draft {
    const q = c.quotes.find((x) => x.vendorId === vendorId);
    return {
        ref: q?.ref ?? '',
        date: q?.date ?? '',
        validUntil: q?.validUntil ?? '',
        currency: q?.currency ?? orgCurrency,
        fxRate: s(q?.fxRate),
        paymentTermsCode: q?.paymentTermsCode ?? '',
        leadTimeDays: s(q?.leadTimeDays),
        warrantyMonths: s(q?.warrantyMonths),
        discountPct: s(q?.discountPct),
        incotermCode: q?.incotermCode ?? '',
        deliveryTerms: q?.deliveryTerms ?? '',
        vatIncluded: q?.vatIncluded === true ? 'yes' : q?.vatIncluded === false ? 'no' : '',
        notes: q?.notes ?? '',
        charges: (q?.charges ?? []).map((x) => ({ code: x.code, basis: x.basis, value: String(x.value), note: x.note ?? '' })),
        lines: c.lines.map((l) => {
            const x = q?.lines.find((y) => y.no === l.no);
            return {
                no: l.no,
                bid: x ? x.bid !== false : true,
                unitPrice: x?.bid !== false && x?.unitPrice ? s(x.unitPrice) : '',
                quantity: x?.bid !== false && x?.quantity ? s(x.quantity) : s(l.quantity),
                discountPct: s(x?.discountPct),
                leadTimeDays: s(x?.leadTimeDays),
                warrantyMonths: s(x?.warrantyMonths),
                brand: x?.brand ?? '',
                origin: x?.origin ?? '',
                compliance: x?.compliance ?? '',
                note: x?.note ?? '',
            };
        }),
    };
}

const required = (label: string) => <span>{label} <span className='text-red-400' aria-hidden>*</span><span className='sr-only'> (required)</span></span>;

function QuoteForm({ c, vendorId, options, onClose, onSaved }: { c: CaseOut; vendorId: string; options: Options; onClose: () => void; onSaved: () => void }) {
    const inv = c.invites.find((i) => i.vendorId === vendorId);
    const existing = c.quotes.find((q) => q.vendorId === vendorId);
    const [d, setD] = useState<Draft>(() => draftOf(c, vendorId, options.currency));
    const [entryReason, setEntryReason] = useState(existing?.entryReason ?? '');
    const [problem, setProblem] = useState('');
    const [busy, setBusy] = useState(false);
    const today = new Date().toISOString().slice(0, 10);
    const set = (p: Partial<Draft>) => setD({ ...d, ...p });
    const setLine = (no: number, p: Partial<Draft['lines'][number]>) => setD({ ...d, lines: d.lines.map((l) => (l.no === no ? { ...l, ...p } : l)) });
    const foreign = d.currency.trim().length === 3 && d.currency.trim().toUpperCase() !== options.currency;

    const total = useMemo(() => {
        const sub = d.lines.filter((l) => l.bid).reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) * (1 - (Number(l.discountPct) || 0) / 100), 0);
        return sub * (1 - (Number(d.discountPct) || 0) / 100);
    }, [d]);
    const gross = useMemo(() => d.lines.filter((l) => l.bid).reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0), [d]);
    const chargeAmt = (x: ChargeDraft) => (x.basis === 'percent' ? (total * (Number(x.value) || 0)) / 100 : Number(x.value) || 0);
    const overheads = d.charges.reduce((sum, x) => sum + chargeAmt(x), 0);
    const setCharge = (i: number, p: Partial<ChargeDraft>) => setD({ ...d, charges: d.charges.map((x, j) => (j === i ? { ...x, ...p } : x)) });

    // Mandatory fields are listed so the person knows what is still missing; the quote can be saved part-filled.
    const missing: string[] = [];
    if (!d.ref.trim()) missing.push('Quote reference');
    if (!d.date) missing.push('Quote date');
    if (!d.validUntil) missing.push('Valid until');
    if (d.currency.trim().length !== 3) missing.push('Currency');
    if (foreign && !(Number(d.fxRate) > 0)) missing.push(`Exchange rate to ${options.currency}`);
    if (!d.paymentTermsCode) missing.push('Terms of payment');
    if (d.leadTimeDays.trim() === '') missing.push('Lead time');
    if (!d.lines.some((l) => l.bid)) missing.push('At least one item quoted');
    for (const l of d.lines) if (l.bid && (!(Number(l.unitPrice) > 0) || !(Number(l.quantity) > 0))) missing.push(`Price and quantity for item ${l.no}`);
    // Taxes and charges are checked before saving; the server checks them again.
    const chargeErrs: string[] = [];
    d.charges.forEach((x, i) => {
        const t = CHARGE_TYPES.find((y) => y.code === x.code);
        if (!t) chargeErrs.push(`Tax or charge ${i + 1}: choose the type`);
        else if (!(Number(x.value) > 0) || (x.basis === 'percent' && Number(x.value) > 100)) chargeErrs.push(`${t.label}: enter an amount above zero${x.basis === 'percent' ? ' and at most 100%' : ''}`);
        else if (x.code.startsWith('OTHER_') && x.note.trim().length < 3) chargeErrs.push(`${t.label}: describe it`);
        if (x.code && x.code !== 'OTHER_TAX' && x.code !== 'OTHER_CHARGE' && d.charges.filter((y) => y.code === x.code).length > 1) chargeErrs.push(`${t?.label ?? x.code} is entered more than once`);
        if (x.code === 'VAT' && d.vatIncluded === 'yes') chargeErrs.push('VAT is already in the prices: remove the VAT line or say prices exclude VAT');
    });

    const dateErr = d.date && d.date > today ? 'The quote date cannot be in the future.' : '';
    const validErr = d.date && d.validUntil && d.validUntil < d.date ? 'Cannot be before the quote date.' : '';
    const blocked = !!dateErr || !!validErr || chargeErrs.length > 0 || entryReason.trim().length < 10;

    const save = async () => {
        setBusy(true);
        setProblem('');
        try {
            await callBackend(`${API}/quote/save`, {
                id: c.id,
                vendorId,
                entryReason,
                ref: d.ref,
                date: d.date,
                validUntil: d.validUntil,
                currency: d.currency.trim().toUpperCase(),
                fxRate: foreign ? d.fxRate : '',
                paymentTermsCode: d.paymentTermsCode,
                leadTimeDays: d.leadTimeDays,
                warrantyMonths: d.warrantyMonths,
                discountPct: d.discountPct,
                incotermCode: d.incotermCode,
                deliveryTerms: d.deliveryTerms,
                vatIncluded: d.vatIncluded === '' ? null : d.vatIncluded === 'yes',
                notes: d.notes,
                charges: d.charges.map((x) => ({ code: x.code, basis: x.basis, value: Number(x.value), note: x.note })),
                lines: d.lines.map((l) => (l.bid ? { ...l } : { no: l.no, bid: false })),
            });
            onSaved();
        } catch (e) {
            setProblem(messageOf(e));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Screen
            title={inv?.vendorName ?? 'Quote'}
            eyebrow={`${c.number} · ${existing ? 'Change quote' : 'Record quote'}`}
            subtitle={missing.length ? `${missing.length} mandatory field${missing.length === 1 ? '' : 's'} still to fill` : 'All mandatory fields filled'}
            onBack={onClose}
            actions={
                <Button disabled={busy || blocked} onClick={() => void save()}>
                    <Check className='mr-1 h-4 w-4' /> {busy ? 'Saving' : 'Save'}
                </Button>
            }
        >
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Alert tone='info'>{options.fieldsNote} You can save a part-filled quote. It is only ranked once every mandatory field is filled.</Alert>
            {existing && <Alert tone='warn'>Saving a change makes earlier evaluator sign-offs lapse. Evaluators sign again on the new figures.</Alert>}
            <Field id='q-why' label='Why do you enter it instead of the supplier? *' maxLength={200} value={entryReason} onChange={(e) => setEntryReason(e.target.value)} hint='The supplier normally uses the secure link. A second person compares what you enter with the document.' />
            <section className='space-y-3 rounded-2xl border border-line bg-panel p-3'>
                <h2 className='text-sm font-semibold text-ink'>Quote details</h2>
                <Field id='q-ref' label='Quote reference *' maxLength={40} value={d.ref} onChange={(e) => set({ ref: e.target.value })} />
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                    <Field id='q-date' label='Quote date *' type='date' max={today} value={d.date} error={dateErr} onChange={(e) => set({ date: e.target.value })} />
                    <Field id='q-valid' label='Valid until *' type='date' value={d.validUntil} error={validErr} onChange={(e) => set({ validUntil: e.target.value })} />
                </div>
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                    <SelectField id='q-cur' label='Currency *' value={d.currency} onChange={(e) => set({ currency: e.target.value, fxRate: e.target.value === options.currency ? '' : String(options.rates[e.target.value] ?? '') })}>
                        <option value=''>Choose</option>
                        {d.currency && !options.currencies.some((x) => x.code === d.currency) && <option value={d.currency}>{d.currency}</option>}
                        {options.currencies.map((x) => (
                            <option key={x.code} value={x.code}>{x.code}{x.name ? ` · ${x.name}` : ''}</option>
                        ))}
                    </SelectField>
                    {foreign ? <Field id='q-fx' label={`Rate to ${options.currency} *`} type='number' inputMode='decimal' min='0' step='any' value={d.fxRate} onChange={(e) => set({ fxRate: e.target.value })} hint={options.rates[d.currency.trim().toUpperCase()] ? `Latest: 1 ${d.currency.trim().toUpperCase()} = ${options.rates[d.currency.trim().toUpperCase()]} ${options.currency}${options.ratesAsOf ? ` (${fmtDate(options.ratesAsOf)})` : ''}. You can change it to the rate on the quote.` : 'No latest rate is available. Enter the rate on the quote.'} /> : <div />}
                </div>
                <SelectField id='q-pay' label='Terms of payment *' value={d.paymentTermsCode} onChange={(e) => set({ paymentTermsCode: e.target.value })}>
                    <option value=''>Choose</option>
                    {options.terms.map((t) => (
                        <option key={t.code} value={t.code}>{t.label}</option>
                    ))}
                </SelectField>
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                    <Field id='q-lead' label='Lead time, days *' type='number' inputMode='numeric' min='0' step='1' value={d.leadTimeDays} onChange={(e) => set({ leadTimeDays: e.target.value })} />
                    <Field id='q-war' label='Warranty, months' type='number' inputMode='numeric' min='0' step='1' value={d.warrantyMonths} onChange={(e) => set({ warrantyMonths: e.target.value })} />
                </div>
                <Field id='q-disc' label='Overall discount, %' type='number' inputMode='decimal' min='0' max='100' step='any' value={d.discountPct} onChange={(e) => set({ discountPct: e.target.value })} hint='Taken off the total after item discounts' />
                <SelectField id='q-inco' label='Incoterm' value={d.incotermCode} onChange={(e) => set({ incotermCode: e.target.value })}>
                    <option value=''>Not stated</option>
                    {options.incoterms.map((t) => (
                        <option key={t.code} value={t.code}>{t.label}</option>
                    ))}
                </SelectField>
                <Field id='q-del' label='Delivery terms' maxLength={200} value={d.deliveryTerms} onChange={(e) => set({ deliveryTerms: e.target.value })} />
                <SelectField id='q-vat' label='Prices include VAT?' value={d.vatIncluded} onChange={(e) => set({ vatIncluded: e.target.value as Draft['vatIncluded'] })}>
                    <option value=''>Not stated</option>
                    <option value='yes'>Yes</option>
                    <option value='no'>No</option>
                </SelectField>
                <TextArea label='Notes' id='q-notes' value={d.notes} maxLength={600} rows={3} onChange={(e) => set({ notes: e.target.value })}/>
            </section>

            <section className='space-y-3 rounded-2xl border border-line bg-panel p-3'>
                <div className='flex items-center justify-between gap-2'>
                    <h2 className='text-sm font-semibold text-ink'>Taxes, freight and other charges</h2>
                    <Button variant='secondary' disabled={d.charges.length >= 15} onClick={() => set({ charges: [...d.charges, { code: '', basis: 'amount', value: '', note: '' }] })}>
                        <Plus className='mr-1 h-4 w-4' /> Add
                    </Button>
                </div>
                <p className='text-xs text-muted'>Enter each tax, duty and charge on the quote separately: VAT, import duty, freight, insurance, clearing, port handling and so on. A percentage is worked out on the discounted price. They are added to the quote total and the chart of authority.</p>
                {d.charges.length === 0 && <p className='text-xs text-soft'>No taxes or charges on this quote.</p>}
                {d.charges.map((x, i) => (
                    <div key={i} className='space-y-2 rounded-xl border border-line p-2'>
                        <SelectField id={`ch-t-${i}`} label='Type *' value={x.code} onChange={(e) => setCharge(i, { code: e.target.value })}>
                            <option value=''>Choose</option>
                            <optgroup label='Taxes and duties'>
                                {CHARGE_TYPES.filter((t) => t.kind === 'tax').map((t) => (
                                    <option key={t.code} value={t.code}>{t.label}</option>
                                ))}
                            </optgroup>
                            <optgroup label='Charges'>
                                {CHARGE_TYPES.filter((t) => t.kind === 'charge').map((t) => (
                                    <option key={t.code} value={t.code}>{t.label}</option>
                                ))}
                            </optgroup>
                        </SelectField>
                        <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                            <SelectField id={`ch-b-${i}`} label='Basis' value={x.basis} onChange={(e) => setCharge(i, { basis: e.target.value as ChargeDraft['basis'] })}>
                                <option value='amount'>Amount ({d.currency || 'currency'})</option>
                                <option value='percent'>% of discounted price</option>
                            </SelectField>
                            <Field id={`ch-v-${i}`} label={x.basis === 'percent' ? 'Rate, % *' : 'Amount *'} type='number' inputMode='decimal' min='0' step='any' value={x.value} onChange={(e) => setCharge(i, { value: e.target.value })} />
                        </div>
                        <Field id={`ch-n-${i}`} label={x.code.startsWith('OTHER_') ? 'Description *' : 'Note'} maxLength={120} value={x.note} onChange={(e) => setCharge(i, { note: e.target.value })} />
                        <div className='flex items-center justify-between'>
                            <p className='text-xs text-muted'>{money(chargeAmt(x), d.currency)}</p>
                            <button type='button' aria-label='Remove this charge' onClick={() => set({ charges: d.charges.filter((_, j) => j !== i) })} className='flex h-11 w-11 items-center justify-center text-red-400'>
                                <Trash2 className='h-4 w-4' />
                            </button>
                        </div>
                    </div>
                ))}
                {chargeErrs.length > 0 && <Alert tone='warn'>{chargeErrs.join('. ')}.</Alert>}
                <dl className='space-y-1 text-sm'>
                    <div className='flex justify-between'><dt className='text-muted'>Before discount</dt><dd className='text-ink'>{money(gross, d.currency)}</dd></div>
                    <div className='flex justify-between'><dt className='text-muted'>After discount</dt><dd className='text-ink'>{money(total, d.currency)}</dd></div>
                    <div className='flex justify-between'><dt className='text-muted'>Taxes and charges</dt><dd className='text-ink'>{money(overheads, d.currency)}</dd></div>
                    <div className='flex justify-between font-semibold'><dt className='text-ink'>Quote total</dt><dd className='text-ink'>{money(total + overheads, d.currency)}</dd></div>
                </dl>
                <p className='text-xs text-muted'>The chart of authority uses the discounted price plus taxes and charges, not the price before discount.</p>
            </section>

            {c.lines.map((l) => {
                const x = d.lines.find((y) => y.no === l.no);
                if (!x) return null;
                return (
                    <section key={l.no} className='space-y-3 rounded-2xl border border-line bg-panel p-3'>
                        <div className='flex items-start gap-2'>
                            <div className='min-w-0 flex-1'>
                                <p className='text-sm font-semibold text-ink'>Item {l.no} · {l.requirement}</p>
                                <p className='text-xs text-muted'>Asked: {l.quantity} {l.unit} · {l.subcategoryName}</p>
                                {l.lastPrice && <LastPriceNote lp={l.lastPrice} now={Number(x.unitPrice) > 0 ? Number(x.unitPrice) : undefined} nowCurrency={d.currency} />}
                            </div>
                            <label className='flex min-h-11 items-center gap-2 text-xs text-soft'>
                                <input type='checkbox' checked={x.bid} onChange={(e) => setLine(l.no, { bid: e.target.checked })} className='h-5 w-5 accent-emerald-500' /> Quoted
                            </label>
                        </div>
                        {!x.bid ? (
                            <p className='text-xs text-muted'>This vendor did not quote this item. A quote that does not cover every item is not ranked.</p>
                        ) : (
                            <>
                                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                                    <Field id={`l-p-${l.no}`} label={`Unit price (${d.currency || '...'}) *`} type='number' inputMode='decimal' min='0' step='any' value={x.unitPrice} onChange={(e) => setLine(l.no, { unitPrice: e.target.value })} />
                                    <Field id={`l-q-${l.no}`} label={`Quantity (${l.unit}) *`} type='number' inputMode='decimal' min='0' step='any' value={x.quantity} onChange={(e) => setLine(l.no, { quantity: e.target.value })} />
                                </div>
                                <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
                                    <Field id={`l-d-${l.no}`} label='Discount %' type='number' inputMode='decimal' min='0' max='100' step='any' value={x.discountPct} onChange={(e) => setLine(l.no, { discountPct: e.target.value })} />
                                    <Field id={`l-t-${l.no}`} label='Lead days' type='number' inputMode='numeric' min='0' step='1' value={x.leadTimeDays} onChange={(e) => setLine(l.no, { leadTimeDays: e.target.value })} />
                                    <Field id={`l-w-${l.no}`} label='Warranty mo.' type='number' inputMode='numeric' min='0' step='1' value={x.warrantyMonths} onChange={(e) => setLine(l.no, { warrantyMonths: e.target.value })} />
                                </div>
                                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                                    <Field id={`l-b-${l.no}`} label='Brand or make' maxLength={80} value={x.brand} onChange={(e) => setLine(l.no, { brand: e.target.value })} />
                                    <Field id={`l-o-${l.no}`} label='Country of origin' maxLength={60} value={x.origin} onChange={(e) => setLine(l.no, { origin: e.target.value })} />
                                </div>
                                <SelectField id={`l-c-${l.no}`} label='Meets the specification' value={x.compliance} onChange={(e) => setLine(l.no, { compliance: e.target.value })}>
                                    <option value=''>Not stated</option>
                                    <option value='full'>Fully</option>
                                    <option value='partial'>Partly</option>
                                    <option value='none'>Does not</option>
                                </SelectField>
                                <Field id={`l-n-${l.no}`} label='Note' maxLength={200} value={x.note} onChange={(e) => setLine(l.no, { note: e.target.value })} />
                                <p className='text-right text-xs text-muted'>Line: {money((Number(x.quantity) || 0) * (Number(x.unitPrice) || 0) * (1 - (Number(x.discountPct) || 0) / 100), d.currency)}</p>
                            </>
                        )}
                    </section>
                );
            })}
            <section className='space-y-1 rounded-2xl border border-line bg-panel p-3'>
                <div className='flex items-center justify-between'>
                    <span className='text-sm text-soft'>Quote total</span>
                    <span className='text-base font-semibold text-ink'>{money(total, d.currency)}</span>
                </div>
                {missing.length > 0 && <p className='text-xs text-amber-400'>Still needed: {missing.join(', ')}.</p>}
                <p className='text-xs text-muted'>Attach the vendor&apos;s document after saving. {required('Mandatory fields')} are marked *.</p>
            </section>
        </Screen>
    );
}

// ----- A case -----

type Tab = 'review' | 'vendors' | 'analysis' | 'history' | 'offers';

function Case({ id }: { id: string }) {
    const options = useLoad(() => callBackend<Options>(`${API}/options`));
    const { data, error, loading, reload } = useLoad(() => callBackend<CaseOut>(`${API}/get`, { id }), [id]);
    const [picked, setTab] = useState<Tab | null>(null);
    const [editing, setEditing] = useState<string | null>(null);
    const [notice, setNotice] = useState('');
    const [problem, setProblem] = useState('');
    const confirm = useConfirm();

    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Quotation not found.'}</Alert>;
    const c = data;
    const o = options.data;
    if (!o) return <Spinner />;

    const run = async (fn: () => Promise<unknown>, done = '') => {
        setProblem('');
        try {
            await fn();
            if (done) setNotice(done);
            reload();
        } catch (e) {
            setProblem(messageOf(e));
        }
    };

    if (editing)
        return (
            <QuoteForm
                c={c}
                vendorId={editing}
                options={o}
                onClose={() => setEditing(null)}
                onSaved={() => {
                    setEditing(null);
                    setNotice('Quote saved.');
                    reload();
                }}
            />
        );

    const guard: Confirm = {
        ask: (opts, fn) =>
            confirm.ask(opts, async (r) => {
                await fn(r);
                reload();
            }),
    };

    // The page opens where the next step is; the person can look elsewhere.
    const next = nextStep(c), tab: Tab = picked ?? next.tab;
    const tabs: Array<{ value: Tab; label: string; count?: number }> = [
        { value: 'review', label: 'Plan' },
        { value: 'vendors', label: 'Suppliers', count: c.invited },
        ...(c.rfp && c.rfp.stage !== 'technical' ? [{ value: 'offers' as Tab, label: c.rfp.byMems ? 'Scores' : 'Technical offers', count: c.rfp.offers.length }] : []),
        { value: 'analysis', label: 'Decide', count: c.received },
        { value: 'history', label: 'History' },
    ];

    return (
        <Screen
            title={c.number}
            eyebrow='Quotation'
            subtitle={c.requirementTitle}
            onBack={() => navigate(BASE)}
            actions={
                <SignedCopyButton kind='quotation' id={c.id} />
            }
            toolbar={<Segmented label='Quotation sections' value={tab} options={tabs} onChange={setTab} />}
        >
            <PurchaseStrip step={2} refId={c.id} />
            {notice && <Alert tone='success'>{notice}</Alert>}
            {problem && <Alert tone='error'>{problem}</Alert>}
            {c.status === 'recommended' && <PriceValidity caseId={c.id} onDone={(m) => { setNotice(m); reload(); }} />}
            <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                <div className='flex flex-wrap items-center gap-2'>
                    <Badge tone={tone(c.status)}>{c.statusLabel}</Badge>
                    {c.modeLabel && <Badge tone='muted'>{c.modeLabel}</Badge>}
                    {c.rfp && <Badge tone='brand'>{c.rfp.byMems ? 'Project scope' : 'Two envelopes'}</Badge>}
                    <TestPurchase id={c.id} test={c.test} offer={c.testSwitch} onDone={reload} />
                </div>
                <div className='grid grid-cols-3 gap-2 text-center'>
                    <div className='rounded-xl border border-line p-2'>
                        <p className='text-lg font-semibold text-ink'>{c.invited}</p>
                        <p className='text-xs text-muted'>Quotes asked</p>
                    </div>
                    <div className='rounded-xl border border-line p-2'>
                        <p className='text-lg font-semibold text-ink'>{c.sealed.on && !c.sealed.open ? c.sealed.received : c.received}</p>
                        <p className='text-xs text-muted'>Received</p>
                    </div>
                    <div className='rounded-xl border border-line p-2'>
                        <p className='text-lg font-semibold text-ink'>{c.authority.minQuotes}</p>
                        <p className='text-xs text-muted'>Needed</p>
                    </div>
                </div>
                <p className='text-xs text-muted'>From {c.requirementId} · requested by {c.requester}{c.groups ? ` · ${c.groups}` : ''}</p>
            </section>

            {next.text && <NextCard text={next.text} go={tab !== next.tab ? () => setTab(next.tab) : undefined} />}
            <SealCard c={c} confirm={guard} />
            {tab === 'review' && <ReviewTab c={c} o={o} confirm={guard} />}
            {tab === 'vendors' && <VendorsTab c={c} confirm={guard} onRecord={(v) => { setTab('vendors'); setEditing(v); }} />}
            {c.rfp?.byMems && ['vendors', 'offers', 'analysis'].includes(tab) && <BuyerSourcing id={c.id} stamp={c.updatedAt} part={tab as 'vendors'} onDone={(m) => { if (m) setNotice(m); reload(); }} />}
            {tab === 'offers' && c.rfp && !c.rfp.byMems && <OffersPanel key={c.updatedAt} id={c.id} rfp={c.rfp} ask={confirm.ask} onDone={(m) => { setNotice(m); reload(); }} />}
            {tab === 'vendors' && c.quotes.length > 0 && <QuotesTab c={c} run={run} confirm={guard} onEdit={(v) => setEditing(v)} setProblem={setProblem} />}
            {tab === 'vendors' && c.invited > 0 && c.status !== 'reviewing' && <QuestionsPanel id={c.id} rfp={c.rfp} open={c.status === 'sourcing' && !c.sealed.closed} />}
            {tab === 'analysis' && <AnalysisTab c={c} o={o} confirm={guard} run={run} setProblem={setProblem} />}
            {tab === 'history' && (
                <section className='rounded-2xl border border-line bg-panel p-3'>
                    <ol className='space-y-3'>
                        {c.history.slice().reverse().map((h, i) => (
                            <li key={i} className='text-sm'>
                                <p className='text-ink'>{h.action}{h.note ? `: ${h.note}` : ''}</p>
                                <p className='text-xs text-muted'>{h.byName} · {fmtDate(h.at)}</p>
                            </li>
                        ))}
                    </ol>
                </section>
            )}

            {(c.can.cancel || c.can.reopen) && (
                <div className='flex flex-wrap gap-2'>
                    {c.can.reopen && (
                        <Button variant='secondary' onClick={() => confirm.ask({ title: `Reopen ${c.number}`, message: 'The recommendation is withdrawn so quotes can be changed. Evaluators sign again.', confirmLabel: 'Reopen', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/reopen`, { id, reason }); reload(); })}>Reopen</Button>
                    )}
                    {c.can.cancel && (
                        <Button variant='danger' onClick={() => confirm.ask({ title: `Cancel ${c.number}`, message: 'The quotation is closed. The items can be taken into a new quotation.', confirmLabel: 'Cancel quotation', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/cancel`, { id, reason }); reload(); })}>Cancel quotation</Button>
                    )}
                </div>
            )}
            {confirm.sheet}
        </Screen>
    );
}

/** The one thing to do now, in the order the process runs. */
function nextStep(c: CaseOut): { tab: Tab; text: string } {
    const s = c.sealed, w = c.recommendation?.waiver, unchecked = c.quotes.filter((q) => q.rule?.secondCheck && q.source === 'buyer' && !q.verified?.at);
    if (c.status === 'cancelled') return { tab: 'history', text: '' };
    if (c.status === 'recommended') return w?.status === 'pending' ? { tab: 'analysis', text: c.can.waiverDecide ? 'Approve or reject the exception.' : 'The exception waits for approval.' } : c.actions.notify ? { tab: 'analysis', text: 'Tell the suppliers the outcome.' } : c.can.requisition ? { tab: 'analysis', text: 'Make the requisition.' } : { tab: 'analysis', text: '' };
    if (c.status !== 'sourcing') return { tab: 'review', text: 'Decide how this is bought.' };
    if (!c.invites.length) return { tab: 'vendors', text: 'Invite suppliers.' };
    if (!s.closingAt && !c.quotes.length) return { tab: 'review', text: 'Set the closing time, so suppliers can quote.' };
    if (s.on && !s.open) return !s.closed ? { tab: 'vendors', text: `Suppliers quote until ${new Date(s.closingAt).toLocaleString()}.` } : c.rfp?.stage === 'scoring' ? { tab: 'offers', text: 'Score the technical offers.' } : { tab: 'analysis', text: c.actions.open ? 'Open the envelopes.' : 'Other authorized people open the envelopes.' };
    if (!c.quotes.length) return { tab: 'vendors', text: s.closed ? 'No quotation came in. Set a later closing time under Plan.' : 'Wait for the quotations, or enter one yourself.' };
    if (unchecked.length) return { tab: 'analysis', text: unchecked.some((q) => q.mayVerify) ? 'Check the figures that were entered.' : 'A second person checks the figures that were entered.' };
    if (!c.ranking.some((r) => r.eligible)) return { tab: 'analysis', text: 'No quotation can be ranked yet.' };
    if (c.authority.validSigns < c.authority.minEvaluators && !(c.test && c.authority.validSigns > 0)) return { tab: 'analysis', text: c.can.sign ? 'Sign off the evaluation.' : 'Evaluators sign off.' };
    return { tab: 'analysis', text: c.can.recommend ? 'Recommend a quotation.' : 'The buyer recommends a quotation.' };
}
const NextCard = ({ text, go }: { text: string; go?: () => void }) => <section className='flex items-center gap-3 rounded-2xl border border-brand bg-panel p-3'><div className='min-w-0 flex-1'><p className='text-xs text-brandsoft'>Next</p><p className='text-sm font-semibold text-ink'>{text}</p></div>{go && <Button onClick={go}>Go</Button>}</section>;

type Run = (fn: () => Promise<unknown>, done?: string) => Promise<void>;
type Confirm = { ask: ReturnType<typeof useConfirm>['ask'] };

/** Closing time, sealed prices and the opening by several people. */
function SealCard({ c, confirm }: { c: CaseOut; confirm: Confirm }) {
    const s = c.sealed;
    if (c.rules.locked) return <Alert tone='error'>{c.rules.locked}</Alert>;
    if (!s.on && !s.closingAt && !c.rules.notes.length) return null;
    const when = s.closingAt ? new Date(s.closingAt).toLocaleString() : '';
    return (
        <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
            <div className='flex items-center justify-between gap-2'><h2 className='flex items-center gap-2 text-sm font-semibold text-ink'>{s.on && <Lock className='h-4 w-4 text-brand' />}{s.on ? (s.open ? 'Sealed prices, opened' : c.rfp?.stage === 'technical' ? 'Both envelopes are sealed' : 'Prices are sealed') : 'Closing'}</h2>{when && <span className='text-xs text-muted'>{s.closed ? 'Closed' : 'Closes'} {when}</span>}</div>
            {s.on && !s.open && <p className='text-sm text-soft'>{s.received} quotation(s) received. Nobody can see a price{s.closed ? ` until ${s.needed} authorized people open them together${s.independent ? ', one of them independent' : ''}.` : ' before closing.'}</p>}
            {s.on && s.confirmations.length > 0 && <p className='text-xs text-muted'>{s.open ? 'Opened by' : 'Confirmed by'} {s.confirmations.map((x) => x.name).join(', ')}{s.openedAt ? `, ${fmtDate(s.openedAt)}` : ` (${s.confirmations.length} of ${s.needed})`}</p>}
            {c.actions.open && <Button onClick={() => confirm.ask({ title: c.rfp?.stage === 'technical' ? 'Open the technical envelopes' : 'Open the sealed prices', message: c.test ? `You open ${c.rfp?.stage === 'technical' ? 'the technical envelopes' : 'the prices'} alone in this test.` : `${s.needed} people confirm before ${c.rfp?.stage === 'technical' ? 'the technical offers show. Prices stay sealed' : 'the prices show'}. The record of the opening is never changed.`, confirmLabel: 'Confirm', acknowledge: 'I attend this opening and have no interest in any of the suppliers.' }, async () => { await callBackend(`${API}/opening/confirm`, { id: c.id, confirm: true }); })}>Confirm the opening</Button>}
            {c.actions.closeNow && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Close quotations now', message: 'Suppliers can no longer quote in this test.', confirmLabel: 'Close now' }, async () => { await callBackend(`${API}/closing/now`, { id: c.id, confirm: true }); })}>Close now</Button>}
            {c.rules.notes.filter((n) => n.kind === 'note').map((n) => <p key={n.title} className='text-xs text-soft'>Legal requirement: {n.title} ({n.source})</p>)}
        </section>
    );
}

function ReviewTab({ c, o, confirm }: { c: CaseOut; o: Options; confirm: Confirm }) {
    const [mode, setMode] = useState(c.review.mode ?? '');
    const [note, setNote] = useState(c.review.note ?? '');
    const [estimate, setEstimate] = useState(s(c.review.estimateTotal ?? ''));
    const [deviation, setDeviation] = useState(c.review.deviationReason ?? '');
    const localOf = (iso: string) => { const t = new Date(iso); return Number.isFinite(t.getTime()) ? new Date(t.getTime() - t.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : ''; };
    const [closing, setClosing] = useState(localOf(c.sealed.closingAt || (c.rfp?.byMems && c.rfp.days ? new Date(Date.now() + c.rfp.days * 86_400_000 + 600_000).toISOString() : '')));
    const [full, setFull] = useState(false);
    const [critical, setCritical] = useState(c.lines.some((l) => (l as { critical?: boolean }).critical === true));
    const [criteria, setCriteria] = useState(c.rfp?.criteria ?? null);
    const sug = c.authority.suggested;
    const budgetSum = c.lines.reduce((sum, l) => sum + (l.budget ?? 0), 0);
    const research = mode === 'research' || mode === 'consult';
    const today = new Date().toISOString().slice(0, 10);
    const hasQuotes = c.quotes.length > 0;
    const noteErr = research && note.trim().length > 0 && note.trim().length < 10 ? 'Use at least 10 characters.' : '';
    const closingIso = closing ? new Date(closing).toISOString() : '';
    const closingErr = closingIso && closingIso !== c.sealed.closingAt && closingIso < new Date().toISOString() ? 'The closing time cannot be in the past.' : '';
    const needEstimate = !research && mode !== '' && budgetSum <= 0 && !(Number(estimate) > 0);
    const ok = mode !== '' && !noteErr && !closingErr && !needEstimate && (!research || note.trim().length >= 10);

    const save = () =>
        confirm.ask(
            {
                title: 'Record the review',
                message: research
                    ? 'The quotation stays open while the best method is researched or consulted on. No vendors can be invited until a mode of procurement is chosen.'
                    : `The mode of procurement is set to ${o.methods.find((m) => m.code === mode)?.label}. Vendors can then be invited and quotes recorded.`,
                confirmLabel: 'Save review',
            },
            async () => {
                await callBackend(`${API}/review`, { id: c.id, mode, note, estimateTotal: estimate, deviationReason: deviation, closingDate: closingIso.slice(0, 10), closingAt: closingIso, fullRfp: full, critical, ...(criteria && !c.rfp?.byMems ? { criteria } : {}) });
            }
        );

    return (
        <div className='space-y-3'>
            {c.lines.map((l) => (
                <section key={l.no} className='space-y-1 rounded-2xl border border-line bg-panel p-3'>
                    <p className='text-sm font-semibold text-ink'>Item {l.no} · {l.requirement}</p>
                    <p className='text-xs text-muted'>{l.quantity} {l.unit} · {l.categoryName} / {l.subcategoryName}{l.budget ? ` · budget ${money(l.budget, c.currency)}` : ''}</p>
                    <p className='text-xs text-muted'>Needed by {l.dateRequired || '-'} · {l.costCenterName}{l.warehouseName ? ` · deliver to ${l.warehouseName}` : ''}</p>
                    {l.technical && <p className='text-xs text-soft'>{l.technical}</p>}
                    {l.lastPrice ? <LastPriceNote lp={l.lastPrice} /> : <p className='text-xs text-muted'>No earlier price on record for this item.</p>}
                    {l.attributeView.length > 0 && <p className='text-xs text-soft'>{l.attributeView.map((a) => `${a.name}: ${a.value}${a.unit ? ` ${a.unit}` : ''}`).join(' · ')}</p>}
                </section>
            ))}

            <section className='space-y-3 rounded-2xl border border-line bg-panel p-3'>
                <h2 className='text-sm font-semibold text-ink'>Review: how will this be bought?</h2>
                {sug && (
                    <Alert tone='info'>
                        For {money(c.authority.estimate, c.currency)}{c.authority.related > 0 ? ` and ${money(c.authority.related, c.currency)} bought recently for the same cost center and category` : ''} the chart of authority suggests <strong>{sug.sourcing.methodLabel}</strong>, with {c.authority.minQuotes} quote(s) and {c.authority.minEvaluators} evaluator(s), and {sug.approval.approvers} approver(s) on the cost.
                    </Alert>
                )}
                {!c.can.review ? (
                    <p className='text-sm text-ink'>{c.modeLabel ? `Mode of procurement: ${c.modeLabel}.` : 'No review has been recorded yet.'}{c.review.note ? ` ${c.review.note}` : ''}</p>
                ) : (
                    <>
                        <SelectField id='rv-mode' label='Mode of procurement *' value={mode} disabled={hasQuotes && !research} onChange={(e) => setMode(e.target.value)} hint={o.methods.find((m) => m.code === mode)?.note}>
                            <option value=''>Choose</option>
                            {o.methods.map((m) => (
                                <option key={m.code} value={m.code}>{m.label}</option>
                            ))}
                            <option value='research'>Not sure yet: research</option>
                            <option value='consult'>Not sure yet: consult</option>
                        </SelectField>
                        {research ? (
                            <TextArea id='rv-note' label={mode === 'research' ? 'What is being researched? *' : 'Who is being consulted, and about what? *'} value={note} maxLength={600} rows={3} onChange={(e) => setNote(e.target.value)} error={noteErr || undefined} />
                        ) : (
                            mode !== '' && (
                                <>
                                    <Field id='rv-est' label={`Estimated value (${c.currency})${budgetSum > 0 ? '' : ' *'}`} type='number' inputMode='decimal' min='0' step='any' value={estimate} onChange={(e) => setEstimate(e.target.value)} hint={budgetSum > 0 ? `Left empty, the budgets on the items are used: ${money(budgetSum, c.currency)}` : 'No budget was given on the items, so enter the estimate.'} />
                                    <Field id='rv-close' label='Quotations close on' type='datetime-local' min={`${today}T00:00`} hint={c.rfp?.byMems ? `The project gives suppliers ${c.rfp.days} days.` : 'Suppliers can send and change their quotation until then. It is required when prices are sealed.'} value={closing} error={closingErr} onChange={(e) => setClosing(e.target.value)} />
                                    {c.rfp ? <Alert tone='info'>{c.rfp.byMems ? `Approved request of the project. MEMS scores the answers before any price opens: pass mark ${c.rfp.passMark}%.` : `Full process: ${c.rfp.why.join('. ')}. Technical offers open and are scored before any price.`}</Alert> : <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='Full proposal process' checked={full} onChange={setFull} /><span>Score technical offers before any price opens. MEMS asks for this by itself when your rules need it.</span></div>}
                                    {!c.rfp && c.lines.some((l) => (l as { type?: string }).type === 'asset') && <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='Critical asset' checked={critical} onChange={setCritical} /><span>A critical asset is bought</span></div>}
                                    {criteria && c.rfp?.stage === 'technical' && !c.rfp.byMems && <CriteriaEditor value={criteria} onChange={setCriteria} />}
                                    <TextArea label='Notes on the review' id='rv-note2' value={note} maxLength={600} rows={2} onChange={(e) => setNote(e.target.value)}/>
                                    <TextArea label='Reason for choosing less competition than the chart asks for, or for single source' id='rv-dev' value={deviation} maxLength={600} rows={2} onChange={(e) => setDeviation(e.target.value)}/>
                                </>
                            )
                        )}
                        <Button disabled={!ok} onClick={save}>Save review</Button>
                    </>
                )}
                {c.review.at && <p className='text-xs text-muted'>Reviewed by {c.review.byName} on {fmtDate(c.review.at)}.</p>}
            </section>
        </div>
    );
}

function VendorsTab({ c, confirm, onRecord }: { c: CaseOut; confirm: Confirm; onRecord: (vendorId: string) => void }) {
    const [acting, setActing] = useState(''), [failed, setFailed] = useState(''), [actError, setActError] = useState('');
    const [shown, setShown] = useState<{ vendorName: string; token: string; code: string; url: string } | null>(null);
    const answerFor = async (vendorId: string, vendorName: string) => {
        setActing(vendorId);
        setActError('');
        try {
            setShown({ vendorName, ...(await callBackend<{ token: string; code: string; url: string }>(`${API}/link/test`, { id: c.id, vendorId })) });
        } catch (e) {
            setActError(messageOf(e));
            setFailed(vendorId);
        } finally {
            setActing('');
        }
    };
    const [q, setQ] = useState('');
    const [hits, setHits] = useState<VendorHit[]>([]);
    const [searching, setSearching] = useState(false);
    const [err, setErr] = useState('');
    const search = async (term: string) => {
        setQ(term);
        setErr('');
        if (term.trim().length < 2) {
            setHits([]);
            return;
        }
        setSearching(true);
        try {
            const out = await callBackend<{ items: VendorHit[] }>(`${API}/vendors`, { id: c.id, q: term });
            setHits(out.items.filter((h) => !c.invites.some((i) => i.vendorId === h.id)));
        } catch (e) {
            setErr(messageOf(e));
        } finally {
            setSearching(false);
        }
    };
    const invite = (h: VendorHit) =>
        confirm.ask(
            {
                title: `Invite ${h.name}`,
                message: h.scopeMatch === 'full' ? 'The vendor is approved for the subcategories of these items.' : h.scopeMatch === 'partial' ? 'The vendor is approved for only some of the subcategories of these items.' : 'The vendor is not approved for the subcategories of these items. Invite only if you are sure.',
                confirmLabel: 'Invite',
                tone: h.scopeMatch === 'none' ? 'danger' : 'primary',
            },
            async () => {
                await callBackend(`${API}/invite`, { id: c.id, vendorId: h.id });
                setHits([]);
                setQ('');
            }
        );
    const status = (i: Invite) => (i.status === 'received' ? 'Quote received' : i.status === 'declined' ? 'Declined' : i.status === 'no_response' ? 'No response' : 'Asked');

    return (
        <div className='space-y-3'>
            {shown && (
                <Sheet title={shown.vendorName} onClose={() => setShown(null)} footer={<Button className='flex-1' onClick={() => { holdSession({ token: shown.token, session: '', code: shown.code, back: `${BASE}/${c.id}`, backLabel: 'Back to the quotation' }); navigate(`supplier-quote/${shown.token}`); }}>Open as the supplier</Button>}>
                    {shown.url && <CopyLine label='Supplier link' value={shown.url} />}
                    <CodeBig code={shown.code} />
                    <p className='text-xs text-muted'>A new link replaces this one. Test purchases only.</p>
                </Sheet>
            )}
            {c.status === 'reviewing' || c.status === 'researching' || c.status === 'consulting' ? <Alert tone='warn'>Decide how this is bought under Plan before inviting suppliers.</Alert> : null}
            {c.can.invite && (
                <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                    <div className='flex items-center justify-between gap-2'><h2 className='text-sm font-semibold text-ink'>{c.rfp?.byMems ? 'Invite a supplier' : 'Invite an approved vendor'}</h2>{c.rfp?.byMems && <Button variant='secondary' onClick={() => navigate('organization_home/procurement_vendors/invite')}><Plus className='h-4 w-4' /> New supplier</Button>}</div>
                    <SearchField label='Search vendors' value={q} onChange={(e) => void search(e.target.value)} placeholder='Vendor name or number' />
                    {err && <Alert tone='error'>{err}</Alert>}
                    {searching && <Spinner />}
                    {q.trim().length >= 2 && !searching && hits.length === 0 && <p className='text-xs text-muted'>No approved vendor matches.</p>}
                    {hits.length > 0 && (
                        <ul className='divide-y divide-line rounded-xl border border-line'>
                            {hits.map((h) => (
                                <li key={h.id}>
                                    <button type='button' onClick={() => invite(h)} className='flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left active:bg-page'>
                                        <span className='min-w-0 flex-1'>
                                            <span className='block truncate text-sm text-ink'>{h.name}</span>
                                            <span className='block truncate text-xs text-muted'>{h.number} · {h.classLabel}{h.srmScore !== null ? ` · SRM ${h.srmScore}` : ''}</span>
                                        </span>
                                        <Badge tone={h.scopeMatch === 'full' ? 'brand' : h.scopeMatch === 'partial' ? 'warn' : 'danger'}>{h.scopeMatch === 'full' ? 'Matches' : h.scopeMatch === 'partial' ? 'Partly' : 'No match'}</Badge>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}
            {c.invites.length > 0 && c.status === 'sourcing' && !c.sealed.closingAt && <Alert tone='info'>Set the closing time under Plan, then send each supplier its secure link.</Alert>}
            {c.actions.links && !c.emailReady && <Alert tone='warn'>Email is not set up on the server, so secure links cannot be sent.</Alert>}
            {c.invites.length === 0 && <p className='text-sm text-muted'>No vendors invited yet.</p>}
            {c.invites.map((i) => (
                <section key={i.vendorId} className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                    <div className='flex items-start gap-2'>
                        <div className='min-w-0 flex-1'>
                            <p className='font-mono text-xs text-brandsoft'>{i.vendorNumber}</p>
                            <p className='truncate text-sm font-semibold text-ink'>{i.vendorName}</p>
                            <p className='text-xs text-muted'>{[i.classLabel, i.sourcingLabel, i.riskLabel].filter(Boolean).join(' · ')}</p>
                        </div>
                        <Badge tone={i.status === 'received' ? 'brand' : i.status === 'invited' ? 'warn' : 'muted'}>{status(i)}</Badge>
                    </div>
                    <p className='text-xs text-soft'>
                        {i.contactName || 'No contact on file'}
                        {i.contactPhone ? ` · ${i.contactPhone}` : ''}
                        {i.contactEmail ? ` · ${i.contactEmail}` : ''}
                    </p>
                    {i.linkSentAt && <p className='text-xs text-brandsoft'>Secure link sent {fmtDate(i.linkSentAt)} to {i.linkSentTo}</p>}
                    {c.actions.asSupplier && <Button busy={acting === i.vendorId} onClick={() => void answerFor(i.vendorId, i.vendorName)}>Supplier link and code</Button>}
                    {actError && acting === '' && failed === i.vendorId && <Alert tone='error'>{actError}</Alert>}
                    {c.actions.links && !c.actions.asSupplier && <Button disabled={!c.emailReady} onClick={() => confirm.ask({ title: `${i.linkSentAt ? 'Send a new link to' : 'Ask'} ${i.vendorName}`, message: `An email goes to ${i.contactEmail || 'the contact on record'} with a secure link. The supplier enters its own quotation until closing.${i.linkSentAt ? ' The earlier link stops working.' : ''}`, confirmLabel: 'Send the link' }, async () => { await callBackend(`${API}/link/send`, { id: c.id, vendorId: i.vendorId }); })}>{i.linkSentAt ? 'Send a new link' : 'Send the secure link'}</Button>}
                    <p className='text-xs text-muted'>SRM score: {i.srmScore === null ? 'none (not scored)' : i.srmScore} · asked {fmtDate(i.invitedAt)} by {i.invitedBy}{i.note ? ` · ${i.note}` : ''}</p>
                    {i.scopeMatch !== 'full' && <p className='text-xs text-amber-400'>{i.scopeMatch === 'none' ? 'Not approved for these subcategories.' : 'Approved for only some of these subcategories.'}</p>}
                    {c.can.record && (
                        <div className='flex flex-wrap gap-2'>
                            {c.actions.buyerEntry && c.quotes.find((x) => x.vendorId === i.vendorId)?.source !== 'supplier' && <Button variant='secondary' onClick={() => onRecord(i.vendorId)}>{i.status === 'received' ? 'Change quote' : 'Enter it myself'}</Button>}
                            {i.status !== 'received' && (
                                <>
                                    <Button variant='secondary' onClick={() => confirm.ask({ title: `${i.vendorName} declined`, message: 'Record that the vendor declined to quote.', confirmLabel: 'Record' }, async () => { await callBackend(`${API}/invite/update`, { id: c.id, vendorId: i.vendorId, action: 'declined' }); })}>Declined</Button>
                                    <Button variant='secondary' onClick={() => confirm.ask({ title: `${i.vendorName}: no response`, message: 'Record that the vendor did not respond by the closing date.', confirmLabel: 'Record' }, async () => { await callBackend(`${API}/invite/update`, { id: c.id, vendorId: i.vendorId, action: 'no_response' }); })}>No response</Button>
                                    <Button variant='danger' onClick={() => confirm.ask({ title: `Remove ${i.vendorName}`, message: 'The vendor is taken off this quotation.', confirmLabel: 'Remove', tone: 'danger' }, async () => { await callBackend(`${API}/invite/update`, { id: c.id, vendorId: i.vendorId, action: 'remove' }); })}>Remove</Button>
                                </>
                            )}
                        </div>
                    )}
                </section>
            ))}
        </div>
    );
}

/** The second person types the total from the supplier's own offer; it must equal what the buyer entered. */
function VerifyQuote({ c, q, confirm }: { c: CaseOut; q: Quote; confirm: Confirm }) {
    const [total, setTotal] = useState(''), [seen, setSeen] = useState(''), paper = q.attachments.length > 0;
    return (
        <div className='space-y-2 rounded-xl border border-brand p-3'>
            <p className='text-sm font-semibold text-ink'>Check the entered figures</p>
            <Field id={`vq-${q.id}`} label={`Total on the supplier's offer (${q.currency}) *`} inputMode='decimal' value={total} onChange={(e) => setTotal(e.target.value.replace(/[^\d.]/g, ''))} />
            {!paper && <Field id={`vs-${q.id}`} label='Where did you see the offer? *' maxLength={200} value={seen} onChange={(e) => setSeen(e.target.value)} placeholder='Email, letter, call with the supplier' />}
            <Button disabled={!(Number(total) > 0) || (!paper && seen.trim().length < 5)} onClick={() => confirm.ask({ title: `Verify ${q.vendorName}`, message: 'The quotation can then be ranked.', confirmLabel: 'Verify', acknowledge: "I compared every figure with the supplier's offer." }, async () => { await callBackend(`${API}/quote/verify`, { id: c.id, quoteId: q.id, total: Number(total), seen, confirm: true }); })}>Verify</Button>
        </div>
    );
}

/** Adds the supplier's own document to a quotation the buyer entered. */
function AttachButton({ c, q, run, setProblem }: { c: CaseOut; q: Quote; run: Run; setProblem: (m: string) => void }) {
    const [busy, setBusy] = useState(false);
    if (!c.can.record || q.source === 'supplier' || q.attachments.length >= 5) return null;
    const upload = async (file: File | undefined) => {
        if (!file) return;
        setProblem('');
        if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) return setProblem('Attach a PDF, JPEG or PNG file.');
        if (file.size > MAX_BYTES) return setProblem('That file is larger than 450 KB.');
        setBusy(true);
        await run(async () => { const data = await readFile(file); await callBackend(`${API}/quote/file/add`, { id: c.id, quoteId: q.id, name: file.name, type: file.type, data }); }, 'Document attached.');
        setBusy(false);
    };
    return (
        <label className='inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-4 text-sm font-semibold text-ink focus-within:ring-2 focus-within:ring-brand active:bg-page'>
            <Paperclip className='h-4 w-4' /> {busy ? 'Attaching' : 'Attach document'}
            <input type='file' accept='application/pdf,image/jpeg,image/png' className='sr-only' disabled={busy} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
    );
}

function QuotesTab({ c, run, confirm, onEdit, setProblem }: { c: CaseOut; run: Run; confirm: Confirm; onEdit: (vendorId: string) => void; setProblem: (m: string) => void }) {
    const [open, setOpen] = useState<Record<string, boolean>>({});
    const view = (f: FileMeta) =>
        void run(async () => {
            const out = await callBackend<{ name: string; data: string }>(`${API}/quote/file`, { id: c.id, fileId: f.id });
            downloadDataUrl(out.data, out.name);
        });
    const technical = (q: Quote, preference: string) =>
        preference === 'not_acceptable'
            ? confirm.ask({ title: `Not acceptable: ${q.vendorName}`, message: 'The quote is left out of the ranking.', confirmLabel: 'Record', tone: 'danger', reason: { label: 'Why is it not acceptable?', minLength: 10 } }, async (reason) => { await callBackend(`${API}/technical`, { id: c.id, quoteId: q.id, preference, note: reason }); })
            : confirm.ask({ title: `${preference ? TECH_LABEL[preference] : 'Clear'}: ${q.vendorName}`, message: 'This is the technical team\'s view. Evaluator sign-offs lapse and are given again.', confirmLabel: 'Record' }, async () => { await callBackend(`${API}/technical`, { id: c.id, quoteId: q.id, preference }); });

    if (c.quotes.length === 0) return <p className='text-sm text-muted'>{c.sealed.on && !c.sealed.open ? `${c.sealed.received} sealed quotation(s). They show here after the opening.` : 'No quotation yet. Send the suppliers their secure link from the Vendors tab.'}</p>;
    return (
        <div className='space-y-3'>
            {c.quotes.map((q) => {
                const isOpen = open[q.id] ?? false;
                return (
                    <section key={q.id} className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                        <div className='flex items-start gap-2'>
                            <div className='min-w-0 flex-1'>
                                <p className='truncate text-sm font-semibold text-ink'>{q.vendorName}</p>
                                <p className='text-xs text-muted'>Ref {q.ref || '-'} · dated {q.date || '-'} · valid until {q.validUntil || '-'}</p>
                            </div>
                            <div className='text-right'>
                                <p className='text-sm font-semibold text-ink'>{money(q.total, q.currency)}</p>
                                {q.currency !== c.currency && q.base !== null && <p className='text-xs text-muted'>{money(q.base, c.currency)} at the quote rate</p>}
                                {q.currency !== c.currency && q.latestBase !== null && <p className='text-xs text-muted'>{money(q.latestBase, c.currency)} at the latest rate{c.ratesAsOf ? ` (${fmtDate(c.ratesAsOf)})` : ''}</p>}
                            </div>
                        </div>
                        {(q.charges?.length || (q.discount ?? 0) > 0) && (
                            <p className='text-xs text-muted'>
                                {(q.discount ?? 0) > 0 ? `Before discount ${money(q.gross ?? 0, q.currency)} · after ${money(q.goods ?? 0, q.currency)}` : `Price ${money(q.goods ?? 0, q.currency)}`}
                                {(q.charges ?? []).map((x) => ` · ${x.label} ${money(x.amount, q.currency)}`).join('')}
                            </p>
                        )}
                        {q.labor?.map((l) => <details key={l.key} className='rounded-xl border border-line px-3 text-sm'><summary className='flex min-h-11 cursor-pointer items-center justify-between gap-3'><span className='text-ink'>Labor: {l.name}</span><span className='text-xs font-semibold text-ink'>{money(l.total, q.currency)}{q.total ? ` (${Math.round((l.total / q.total) * 1000) / 10}%)` : ''}</span></summary><ul className='space-y-1 pb-3 text-xs text-soft'>{l.model.trades.map((t) => <li key={t.id} className='flex justify-between gap-3'><span>{t.name}, {l.model.crews.filter((x) => x.trade === t.id).reduce((n, x) => n + x.people, 0)} people</span><span>{t.rate.toLocaleString()} per {t.by}</span></li>)}{l.model.overtime.map((t) => <li key={t.code} className='flex justify-between gap-3'><span>{t.name}</span><span>{t.how === 'factor' ? `${t.value} times` : `${t.value.toLocaleString()} an hour`}</span></li>)}{l.model.allowances.map((t) => <li key={t.id} className='flex justify-between gap-3'><span>{t.name}</span><span>{t.amount.toLocaleString()} per {t.per}</span></li>)}{l.note && <li>{l.note}</li>}</ul></details>)}
                        <p className='text-xs text-soft'>{q.paymentTermsLabel || 'No payment terms'} · lead time {q.leadTimeDays ?? '-'} days{q.warrantyMonths !== null ? ` · warranty ${q.warrantyMonths} months` : ''}{q.discountPct ? ` · discount ${q.discountPct}%` : ''}</p>
                        {q.gaps.length > 0 ? <Alert tone='warn'>Not ranked yet. Missing: {q.gaps.join(', ')}.</Alert> : <p className='text-xs text-brandsoft'>All mandatory fields filled.</p>}
                        <p className='text-xs text-muted'>{q.source === 'supplier' ? `Sent by the supplier through the secure link, submission ${q.submission ?? 1}` : q.source === 'buyer' ? `Entered by ${q.enteredByName || 'the buyer'}: ${q.entryReason}. ${q.verified?.at ? `Verified by ${q.verified.byName}` : 'Not verified yet'}` : ''}</p>
                        {q.mayVerify && <VerifyQuote c={c} q={q} confirm={confirm} />}
                        {q.tech.preference && <Badge tone={q.tech.preference === 'not_acceptable' ? 'danger' : 'brand'}>Technical: {TECH_LABEL[q.tech.preference]}</Badge>}
                        <button type='button' aria-expanded={isOpen} onClick={() => setOpen({ ...open, [q.id]: !isOpen })} className='flex min-h-11 items-center gap-1 text-xs text-brand'>
                            {isOpen ? <ChevronDown className='h-4 w-4' /> : <ChevronRight className='h-4 w-4' />} Items and terms
                        </button>
                        {isOpen && (
                            <div className='space-y-2'>
                                <ul className='divide-y divide-line rounded-xl border border-line'>
                                    {q.lines.map((l) => {
                                        const cl = c.lines.find((x) => x.no === l.no);
                                        return (
                                            <li key={l.no} className='px-3 py-2 text-xs'>
                                                <p className='text-ink'>Item {l.no} · {cl?.requirement}</p>
                                                {cl?.lastPrice && l.bid !== false && <LastPriceNote lp={cl.lastPrice} now={Number(l.unitPrice) || undefined} nowCurrency={q.currency} />}
                                                {l.bid === false ? <p className='text-muted'>Not quoted</p> : <p className='text-muted'>{l.quantity} × {money(l.unitPrice, q.currency)}{l.discountPct ? ` less ${l.discountPct}%` : ''}{l.leadTimeDays !== null && l.leadTimeDays !== undefined ? ` · ${l.leadTimeDays} days` : ''}{l.brand ? ` · ${l.brand}` : ''}{l.origin ? ` · ${l.origin}` : ''}{l.compliance ? ` · meets spec: ${l.compliance}` : ''}</p>}
                                            </li>
                                        );
                                    })}
                                </ul>
                                <p className='text-xs text-muted'>{[q.incotermLabel, q.deliveryTerms, q.vatIncluded === null ? '' : q.vatIncluded ? 'Prices include VAT' : 'Prices exclude VAT', q.notes].filter(Boolean).join(' · ')}</p>
                            </div>
                        )}
                        <div className='space-y-1'>
                            <p className='text-xs font-medium text-soft'>Vendor document</p>
                            {q.attachments.length === 0 && <p className={`text-xs ${q.rule?.document ? 'text-amber-400' : 'text-muted'}`}>{q.rule?.document ? 'Needed for this value.' : 'None attached. Optional for this value.'}</p>}
                            {q.attachments.map((f) => (
                                <div key={f.id} className='flex items-center gap-1'>
                                    <button type='button' onClick={() => view(f)} className='flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-sm text-brand'>
                                        <Download className='h-4 w-4 shrink-0' /> <span className='truncate'>{f.name}</span> <span className='shrink-0 text-xs text-muted'>{fileSize(f.size)}</span>
                                    </button>
                                    {c.can.record && (
                                        <button type='button' aria-label={`Remove ${f.name}`} onClick={() => confirm.ask({ title: 'Remove the document', message: f.name, confirmLabel: 'Remove', tone: 'danger' }, async () => { await callBackend(`${API}/quote/file/remove`, { id: c.id, fileId: f.id }); })} className='flex h-11 w-11 items-center justify-center text-red-400'>
                                            <X className='h-4 w-4' />
                                        </button>
                                    )}
                                </div>
                            ))}
                            <AttachButton c={c} q={q} run={run} setProblem={setProblem} />
                        </div>
                        <div className='flex flex-wrap gap-2'>
                            {c.can.record && (
                                <>
                                    <Button variant='secondary' onClick={() => onEdit(q.vendorId)}>
                                        <Pencil className='mr-1 h-4 w-4' /> Change
                                    </Button>
                                    <Button variant='danger' onClick={() => confirm.ask({ title: `Remove the quote of ${q.vendorName}`, message: 'The quote and its documents are deleted. Sign-offs lapse.', confirmLabel: 'Remove quote', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/quote/remove`, { id: c.id, quoteId: q.id, reason }); })}>
                                        <Trash2 className='mr-1 h-4 w-4' /> Remove
                                    </Button>
                                </>
                            )}
                        </div>
                        {c.can.technical && (
                            <div className='space-y-1'>
                                <p className='text-xs font-medium text-soft'>Technical team&apos;s view</p>
                                <div className='flex flex-wrap gap-2'>
                                    {(['preferred', 'acceptable', 'not_acceptable'] as const).map((p) => (
                                        <button key={p} type='button' aria-pressed={q.tech.preference === p} onClick={() => technical(q, q.tech.preference === p ? '' : p)} className={`min-h-11 rounded-xl border px-3 text-sm ${q.tech.preference === p ? 'border-brand bg-brand text-onbrand' : 'border-line text-soft'}`}>
                                            {TECH_LABEL[p]}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </section>
                );
            })}
        </div>
    );
}

async function makeRequisition(quotationId: string) {
    const out = await callBackend<{ id?: string; ids?: string[] }>('/api/org/procurement/requisitions/create', { quotationId });
    // One requisition for each kind of purchase: several are shown in the list.
    if (out.id) navigate(`organization_home/procurement_requisitions${(out.ids?.length ?? 1) > 1 ? '' : `/${out.id}`}`);
}

function AnalysisTab({ c, o, confirm, run, setProblem }: { c: CaseOut; o: Options; confirm: Confirm; run: Run; setProblem: (m: string) => void }) {
    const [choice, setChoice] = useState('');
    const [reason, setReason] = useState('');
    const [shortfall, setShortfall] = useState('');
    const [conflict, setConflict] = useState<'none' | 'declared'>('none');
    const [signNote, setSignNote] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const crit = c.evaluation.criteria.filter((k) => k.enabled && k.weight > 0);
    const eligible = c.ranking.filter((r) => r.eligible);
    const top = c.ranking.find((r) => r.rank === 1);
    const pick = choice || top?.quoteId || '';
    const notTop = !!top && pick !== '' && pick !== top.quoteId;
    // The gaps against the chart of authority for the offer about to be chosen, worked out by the server on its price.
    const gaps = c.authority.gapsByQuote[pick] ?? c.authority.gaps, short = gaps.length > 0;
    const label = (code: string) => c.evaluation.criteria.find((k) => k.code === code)?.label ?? code;

    const recommend = () =>
        confirm.ask(
            {
                title: `Recommend ${c.ranking.find((r) => r.quoteId === pick)?.vendorName ?? 'this vendor'}`,
                message: `The quotation moves to Recommended. The chart of authority then shows who approves the spend of ${money(c.ranking.find((r) => r.quoteId === pick)?.base, c.currency)}. Quotes can no longer be changed unless it is reopened.${short ? '' : ' The requisition is made at once.'}${short ? ` ${gaps.join('; ')}: an exception goes to the chart of authority for approval; the quotation becomes a requisition and purchase order only once it is approved.` : ''}`,
                confirmLabel: 'Recommend',
                acknowledge: 'I have checked the analysis and the vendor documents.',
            },
            async () => {
                await callBackend(`${API}/recommend`, { id: c.id, quoteId: pick, reason, shortfallReason: shortfall });
                // Nothing left to decide here: the requisition follows by itself. Otherwise the button stays for later.
                const after = await callBackend<CaseOut>(`${API}/get`, { id: c.id }).catch(() => null);
                if (after?.can.requisition && !after.rules.standstillDays) await makeRequisition(c.id).catch(() => undefined);
            }
        );
    const sign = () =>
        confirm.ask(
            { title: 'Sign off the evaluation', message: conflict === 'declared' ? 'You declare a conflict of interest. Your sign-off will not count towards the evaluators needed.' : 'You confirm you reviewed the quotes and have no conflict of interest.', confirmLabel: 'Sign off' },
            async () => {
                await callBackend(`${API}/sign`, { id: c.id, conflict, note: signNote, confirm: confirmed });
                setConfirmed(false);
                setSignNote('');
            }
        );

    return (
        <div className='space-y-3'>
            {c.rules.standstillDays > 0 && c.status === 'recommended' && (
                <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                    <h2 className='text-sm font-semibold text-ink'>Award notice</h2>
                    {c.awardNotice.at ? <p className='text-sm text-soft'>Suppliers were told on {fmtDate(c.awardNotice.at)}. The contract can follow from {fmtDate(new Date(Date.parse(c.awardNotice.at) + c.rules.standstillDays * 86_400_000).toISOString())}.</p> : <p className='text-sm text-soft'>Tell every supplier that quoted about the outcome. The law asks for {c.rules.standstillDays} days before the contract.</p>}
                    {c.actions.notify && <Button onClick={() => confirm.ask({ title: 'Record the award notice', message: `The ${c.rules.standstillDays} days start now.`, confirmLabel: 'Record', acknowledge: 'Every supplier that quoted was told the outcome in writing.' }, async () => { await callBackend(`${API}/award/notify`, { id: c.id, confirm: true }); })}>Suppliers were told</Button>}
                </section>
            )}
            {c.ranking.length === 0 && <p className='text-sm text-muted'>No quotes to analyse yet.</p>}
            {c.ranking.map((r) => (
                <section key={r.quoteId} className={`space-y-2 rounded-2xl border bg-panel p-3 ${r.rank === 1 ? 'border-brand' : 'border-line'}`}>
                    <div className='flex items-start gap-2'>
                        <div className='flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line text-sm font-semibold text-ink'>{r.rank ?? '-'}</div>
                        <div className='min-w-0 flex-1'>
                            <p className='truncate text-sm font-semibold text-ink'>{r.vendorName}</p>
                            <p className='text-xs text-muted'>{money(r.total, c.currency)}{r.base !== null && r.base !== r.total ? ` · ${money(r.base, c.currency)} in ${c.currency}` : ''}</p>
                        </div>
                        <div className='text-right'>
                            <p className='text-lg font-semibold text-ink'>{r.eligible ? r.score : '-'}</p>
                            <p className='text-xs text-muted'>score</p>
                        </div>
                    </div>
                    {r.flags.map((f) => (
                        <p key={f} className='border-l-4 border-amber-500 pl-2 text-sm text-ink'>{f}</p>
                    ))}
                    {(() => {
                        const q = c.quotes.find((x) => x.id === r.quoteId);
                        if (!q || c.status !== 'sourcing') return null;
                        return <>{q.mayVerify && <VerifyQuote c={c} q={q} confirm={confirm} />}{q.rule?.secondCheck && q.source === 'buyer' && !q.verified?.at && !q.mayVerify && <p className='text-sm text-soft'>{q.enteredByName || 'The buyer'} entered these figures. Another person with the right to verify quotations checks them.</p>}<AttachButton c={c} q={q} run={run} setProblem={setProblem} /></>;
                    })()}
                    {r.eligible && (
                        <ul className='space-y-1'>
                            {crit.map((k) => {
                                const v = r.scores[k.code];
                                const used = r.used.includes(k.code);
                                return (
                                    <li key={k.code} className='text-xs'>
                                        <div className='flex justify-between text-soft'>
                                            <span>{k.label}</span>
                                            <span>{!used ? 'not scored' : v === null || v === undefined ? '0 (no data)' : v}</span>
                                        </div>
                                        <div className='h-1.5 overflow-hidden rounded-full bg-page'>
                                            <div className='h-full bg-brand' style={{ width: `${used && typeof v === 'number' ? Math.min(100, v) : 0}%` }} />
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {r.eligible && r.skipped.length > 0 && <p className='text-xs text-muted'>Left out for this vendor because there is no data: {r.skipped.map(label).join(', ')}.</p>}
                </section>
            ))}

            <details className='rounded-2xl border border-line bg-panel px-3'>
                <summary className='flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink'>How quotes are scored</summary>
                <ul className='space-y-1 text-xs text-soft'>
                    {crit.map((k) => (
                        <li key={k.code} className='flex items-center justify-between gap-2'>
                            <span>{k.label}</span>
                            <span className='text-muted'>{k.weight}% · {k.whenMissing === 'skip' ? 'skipped if no data' : 'zero if no data'}</span>
                        </li>
                    ))}
                </ul>
                <p className='py-2 text-xs text-muted'>Vendor class order (OEM, then OCM, then the rest) and these weights are set under Procurement setup{o.can.metrics ? '' : ' by the chart of authority administrator'}. Only complete quotes that cover every item are ranked.</p>
            </details>

            <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                <h2 className='text-sm font-semibold text-ink'>Chart of authority</h2>
                <p className='text-xs text-soft'>
                    Estimate {money(c.authority.estimate, c.currency)} · {c.authority.minQuotes} quote(s) needed, {c.received} received · {c.authority.minEvaluators} evaluator sign-off(s) needed, {c.authority.validSigns} valid
                </p>
                {c.authority.related > 0 && <p className='text-xs text-amber-300'>{money(c.authority.related, c.currency)} bought recently for the same cost center and category counts with this purchase ({c.authority.relatedIds.join(', ')}).</p>}
                {c.authority.approvers.length > 0 && (
                    <>
                        <p className='text-xs font-medium text-soft'>Approves the spend{c.authority.award !== null ? ` of ${money(c.authority.award, c.currency)}` : ' (on the estimate)'}</p>
                        <ol className='space-y-1'>
                            {c.authority.approvers.map((a) => (
                                <li key={a.code} className='rounded-xl border border-line px-3 py-2 text-xs'>
                                    <span className='font-mono text-brandsoft'>{a.code}</span> <span className='text-ink'>{a.title}</span>
                                    <span className='block text-muted'>{a.viaReportingLine ? 'The requester\'s immediate manager' : a.positionTitle ? `${a.positionTitle} (${a.positionCode}) · ${a.holders} holder${a.holders === 1 ? '' : 's'}` : 'No job role mapped yet. Map it under Setup > Authority limits > Approval levels.'}</span>
                                </li>
                            ))}
                        </ol>
                    </>
                )}
            </section>

            <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                <h2 className='text-sm font-semibold text-ink'>Evaluators</h2>
                {c.signs.length === 0 && <p className='text-xs text-muted'>No one has signed off yet.</p>}
                {c.signs.map((x) => (
                    <p key={x.uid} className='text-xs text-soft'>
                        {x.name} · {fmtDate(x.at)} · {x.conflict === 'declared' ? 'conflict declared, does not count' : x.stale ? 'lapsed: quotes changed since' : 'counts'}
                    </p>
                ))}
                {c.can.judgeWhy && <p className='text-xs text-muted'>{c.can.judgeWhy}</p>}
                {c.can.sign && c.received > 0 && (
                    <div className='space-y-2 border-t border-line pt-2'>
                        <SelectField id='sg-conflict' label='Conflict of interest' value={conflict} onChange={(e) => setConflict(e.target.value as 'none' | 'declared')}>
                            <option value='none'>I have no conflict of interest</option>
                            <option value='declared'>I have a conflict of interest</option>
                        </SelectField>
                        {conflict === 'declared' && <Field id='sg-note' label='Describe the conflict *' maxLength={300} value={signNote} onChange={(e) => setSignNote(e.target.value)} />}
                        <label className='flex min-h-11 items-center gap-3 text-sm text-ink'>
                            <input type='checkbox' checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className='h-5 w-5 accent-emerald-500' /> I reviewed the quotes and the analysis
                        </label>
                        <Button disabled={!confirmed || (conflict === 'declared' && signNote.trim().length < 10)} onClick={sign}>Sign off</Button>
                    </div>
                )}
            </section>

            {!c.recommendation && c.lastWaiver?.status === 'rejected' && (
                <Alert tone='warn'>
                    The exception was rejected by {c.lastWaiver.rejectedByName} on {fmtDate(c.lastWaiver.rejectedAt ?? '')}: {c.lastWaiver.rejectReason}. Get more competition or recommend again with a new reason.
                </Alert>
            )}
            {c.recommendation ? (
                <>
                    <Alert tone='success'>
                        Recommended: {c.recommendation.vendorName}, {money(c.recommendation.total, c.currency)}, score {c.recommendation.score}. By {c.recommendation.byName} on {fmtDate(c.recommendation.at)}.{c.recommendation.reason ? ` ${c.recommendation.reason}` : ''}
                    </Alert>
                    <WaiverCard c={c} confirm={confirm} />
                    {c.can.requisition && (
                        <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                            <h2 className='text-sm font-semibold text-ink'>Proceed to purchase order</h2>
                            <p className='text-xs text-muted'>Makes the requisition(s) from this recommendation. The person who raised the requirement confirms them, then the purchase order is prepared and approved under the chart of authority.</p>
                            <Button
                                onClick={() =>
                                    confirm.ask(
                                        { title: 'Make the requisition(s)?', message: `${c.recommendation!.vendorName}, ${money(c.recommendation!.total, c.currency)}. One requisition is made for each kind of purchase (materials, services, assets).`, confirmLabel: 'Make requisitions' },
                                        async () => {
                                            await makeRequisition(c.id);
                                        }
                                    )
                                }
                            >
                                Make requisitions
                            </Button>
                        </section>
                    )}
                </>
            ) : (
                c.can.recommend && (
                    <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                        <h2 className='text-sm font-semibold text-ink'>Recommend a quote</h2>
                        {eligible.length === 0 ? (
                            <p className='text-xs text-muted'>No quote can be recommended yet. A quote must be complete, cover every item, be within its validity and be accepted by the technical team.</p>
                        ) : (
                            <>
                                <SelectField id='rc-pick' label='Quote' value={pick} onChange={(e) => setChoice(e.target.value)}>
                                    {eligible.map((r) => (
                                        <option key={r.quoteId} value={r.quoteId}>{r.rank}. {r.vendorName} · {money(r.total)} · {r.score}</option>
                                    ))}
                                </SelectField>
                                {notTop && <Field id='rc-reason' label={`Why not ${top?.vendorName}, who ranks first? *`} maxLength={400} value={reason} onChange={(e) => setReason(e.target.value)} hint='At least 20 characters' />}
                                {short && <Field id='rc-short' label='Why is less competition acceptable? *' maxLength={400} value={shortfall} onChange={(e) => setShortfall(e.target.value)} hint={`${gaps.join('; ')}. At least 20 characters; the exception goes for approval.`} />}
                                <Button disabled={!pick || (notTop && reason.trim().length < 20) || (short && shortfall.trim().length < 20)} onClick={recommend}>Recommend</Button>
                            </>
                        )}
                    </section>
                )
            )}
        </div>
    );
}

/** Going ahead with less competition than the chart asks for: the reason, the chart-of-authority levels and the approve / reject actions. */
const gapText = (w: Waiver) => (w.gaps?.length ? w.gaps.join('; ') : `${w.received} of ${w.required} quotes`);
function WaiverCard({ c, confirm }: { c: CaseOut; confirm: Confirm }) {
    const w = c.recommendation?.waiver;
    if (!w && !c.can.waiverRequest) return null;
    if (!w)
        return (
            <section className='space-y-2 rounded-2xl border border-amber-500/50 bg-panel p-3'>
                <h2 className='text-sm font-semibold text-ink'>Less competition than needed</h2>
                <p className='text-xs text-muted'>
                    {c.authority.gaps.join('; ')}. Before this quotation can become a requisition and an order, an exception must be approved through the chart of authority.
                </p>
                <Button
                    onClick={() =>
                        confirm.ask(
                            { title: 'Request the exception?', message: 'It goes to the approvers of the chart of authority for the recommended value. You cannot approve it yourself.', confirmLabel: 'Request approval', reason: { label: 'Why is less competition acceptable?', minLength: 20 } },
                            async (reason) => {
                                await callBackend(`${API}/waiver/request`, { id: c.id, reason });
                            }
                        )
                    }
                >
                    Request approval
                </Button>
            </section>
        );
    const decide = (action: 'approve' | 'reject') =>
        confirm.ask(
            {
                title: action === 'approve' ? 'Approve less competition?' : 'Reject the exception?',
                message: action === 'approve' ? `${gapText(w)} for ${money(w.value, c.currency)}. Reason given: ${w.reason}` : 'The quotation is reopened so more quotes can be collected; evaluators sign again.',
                confirmLabel: action === 'approve' ? 'Approve' : 'Reject',
                tone: action === 'approve' ? 'primary' : 'danger',
                ...(action === 'approve' ? { acknowledge: 'I accept the risk of buying with less competition than the chart of authority asks for.' } : { reason: { label: 'Reason for rejecting', minLength: 20 } }),
            },
            async (reason) => {
                await callBackend(`${API}/waiver/decide`, { id: c.id, action, reason });
            }
        );
    return (
        <section className={`space-y-2 rounded-2xl border bg-panel p-3 ${w.status === 'approved' ? 'border-emerald-500/50' : 'border-amber-500/50'}`}>
            <div className='flex items-center justify-between gap-2'>
                <h2 className='text-sm font-semibold text-ink'>Exception to the chart of authority</h2>
                <Badge tone={w.status === 'approved' ? 'brand' : 'warn'}>{w.status === 'approved' ? 'Approved' : 'Waiting for approval'}</Badge>
            </div>
            <p className='text-xs text-soft'>
                {gapText(w)} · {money(w.value, c.currency)}{w.related ? ', recent purchases included' : ''} · requested by {w.requestedByName} on {fmtDate(w.requestedAt)}
            </p>
            <p className='text-xs text-muted'>Reason: {w.reason}</p>
            {w.steps.length > 0 ? (
                <ol className='space-y-1'>
                    {w.steps.map((x) => (
                        <li key={x.level} className='flex items-center justify-between gap-2 rounded-lg border border-line px-2 py-1.5 text-xs'>
                            <span className='min-w-0 text-soft'>
                                <span className='text-brandsoft'>{x.level}</span> {x.title} · {x.positionTitle}
                                {x.status === 'approved' && <span className='block text-muted'>{x.byName}, {fmtDate(x.at)}</span>}
                            </span>
                            <Badge tone={x.status === 'approved' ? 'brand' : 'muted'}>{x.status === 'approved' ? 'Approved' : 'Pending'}</Badge>
                        </li>
                    ))}
                </ol>
            ) : (
                <p className='text-xs text-muted'>One independent approval.</p>
            )}
            {w.status === 'approved' && <p className='text-xs text-emerald-300'>Approved by {w.approvedByName} on {fmtDate(w.approvedAt ?? '')}. The quotation can go on to a requisition and purchase order.</p>}
            {w.status === 'pending' && c.can.waiverWhy && <p className='text-xs text-amber-300'>{c.can.waiverWhy}</p>}
            {c.can.waiverDecide && (
                <div className='grid grid-cols-2 gap-2'>
                    <Button variant='danger' onClick={() => decide('reject')}>
                        Reject
                    </Button>
                    <Button onClick={() => decide('approve')}>Approve</Button>
                </div>
            )}
        </section>
    );
}

export default function Quotations({ id }: { id?: string }) {
    if (id && CASE_ID.test(id)) return <Case id={id} />;
    return <List />;
}
