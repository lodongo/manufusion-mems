import { PurchaseStrip } from './PurchaseSteps';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, Download, FileText, Paperclip, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { fmtDay } from './VendorOrders';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import { downloadDataUrl } from '../lib/xlsx';
import TestPurchase from './TestPurchase';
import { SignedCopyButton } from './SignedCopy';
import BudgetLine from './BudgetReserve';
import { OpenItems, OptionCard, ReviewSection, StepProgress, StepSection, type WizardStep } from './materialCreateUi';
import { startOf, type StartModule, type Starts } from '../shared/purchaseStarts';
import { ScopeFields, ScopeSummary, elsewhere, emptyScope, formOf, scopeGaps, type SavedScope } from './RequirementScope';
import { ExtensionAsk, MasterMatch, MaterialFind, type MasterWait } from './MaterialMaster';
import InventoryAccountSetup, { type InventoryAccountContext } from './InventoryAccountSetup';

// Purchase requirements (REQ + 9 digits). Anyone in the organization raises one. The requirement starts as a private
// draft; items are added one at a time and numbered 10, 20, 30 so they can become purchase order lines later. Each item
// is saved on its own: core details first (what, how many, when, cost center, GL account, urgency, budget), then the
// technical attributes of the chosen catalogue entry (mandatory ones first). When every item is complete the
// requester submits. The immediate manager approves; procurement acknowledges the start of the quotation. No
// quotes are accepted here. The server decides who may do what; this screen only shows the actions it is told are allowed.

const BASE = 'organization_home/purchase_requirements';
const API = '/api/org/procurement/req';
const URGENCY_LABEL: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', normal: 'Medium', critical: 'High' };
const KIND_NAME: Record<string, string> = { material: 'Material', service: 'Service', asset: 'Equipment' };
const MAX_BYTES = 450 * 1024;
const REQ_ID = /^REQ\d{9}$/;

type Kind = 'material' | 'service' | 'asset';

interface Cat {
    code: string;
    name: string;
    subcategories: Array<{ code: string; name: string }>;
}
interface Options {
    kinds: Array<{ kind: Kind; label: string; categories: Cat[] }>;
    approver: { title: string; position: string; holders: number; problem: string };
    can: { approve: boolean; desk: boolean; viewAll: boolean; setup: boolean };
    limits: { lines: number; files: number; fileKb: number };
    units: Array<{ code: string; name: string; units: Array<{ code: string; label: string; symbol: string; materials?: boolean; services?: boolean; receipt?: string; whole?: boolean }> }>;
    costCenterTree: Array<{ id: string; parentId: string; level: string; code: string; name: string; selectable: boolean }>;
    glTree: Cat[];
    last: { costCenterId: string; glCode: string; glName: string } | null;
    currency: string;
    urgencies: string[];
    policy: { directToCostCenters: boolean };
    starts?: Starts;
    startModules?: StartModule[];
}
interface Row {
    id: string;
    title: string;
    status: string;
    statusLabel: string;
    requester: string;
    submittedAt: string;
    updatedAt: string;
    lineCount: number;
    summary: string;
    kinds: string[];
    neededBy: string;
    urgency: string;
    budget: number;
    waitingOn: string;
    attachments: number;
    /** Where the quotation, requisition or order stands now. */
    progress: string;
    progressLink: string;
    orders: Array<{ id: string; state: string; who: string; done: boolean; link: string }>;
    project: string;
}
interface Item {
    maintenanceSource?:{woCode:string;taskId:string;assessedRequirement?:Record<string,any>;proposedVendors?:Array<{id:string;name:string}>};
    no: number;
    type: Kind;
    categoryCode: string;
    categoryName: string;
    subcategoryCode: string;
    subcategoryName: string;
    familyCode?: string;
    familyName?: string;
    itemCode?: string;
    itemName?: string;
    entryName?: string;
    master?: { code: string; name: string } | null;
    requirement: string;
    technical: string;
    attributes?: Record<string, unknown>;
    attributeView?: Array<{ code: string; name: string; value: string; unit: string }>;
    quantity: number;
    unit: string;
    uomCategoryCode?: string;
    uomCode?: string;
    dateRequired: string;
    urgency: string;
    budget?: number | null;
    costCenterId: string;
    costCenterCode: string;
    costCenterName: string;
    glCode: string;
    glName: string;
    source?: string;
    warehouseId?: string;
    warehouseName?: string;
    materialId?: string;
    materialNumber?: string;
    masterWait?: MasterWait | null;
    missing?: string[];
    complete?: boolean;
}
interface Attachment {
    id: string;
    name: string;
    type: string;
    lineNo: number | null;
    size: number;
    uploadedAt: string;
    uploadedBy: string;
}
interface DetailFull extends Omit<Row, 'attachments'> {
    lines: Item[];
    attachments: Attachment[];
    history: Array<{ at: string; byName: string; action: string; note: string; from: string; to: string }>;
    approverTitle: string;
    returnReason: string;
    fundsWarning?: string;
    maintenance?: { woCode: string; taskId: string; description: string; quantity: number; supplierCategory: string; preferredVendor: { id: string; name: string } | null; supplierOnboarding: boolean; executionDate: string; planningGroup: string; raisedBy: string; attachments: Array<{ kind: string; url: string }> } | null;
    currency: string;
    scope?: SavedScope | null;
    version: number;
    mine: boolean;
    trail?: Trail;
    can: { edit: boolean; submit: boolean; discard: boolean; cancel: boolean; approve: boolean; reject: boolean; returnManager: boolean; acknowledge: boolean; returnDesk: boolean };
    storesGate?: string;
    test?: boolean;
    testSwitch?: boolean;
    /** Items procurement can take into a quotation now. */
    toSource?: number[];
    glResolutionRequired?: boolean;
    storesRelease?: { status: string; byName: string; at: string; note: string } | null;
}
interface TrailDoc { id: string; number: string; status: string }
interface Trail {
    quotations: TrailDoc[];
    requisitions: TrailDoc[];
    orders: Array<TrailDoc & { poType: string; received: boolean; servicesAccepted: number; servicesWaiting: number }>;
}
export interface Attr {
    code: string;
    name: string;
    dataType: string;
    unit: string;
    options: Array<{ code: string; label: string }>;
    validation: Record<string, unknown>;
    required: boolean;
    description?: string;
    example?: string;
}
interface Spec {
    code: string;
    name: string;
    categoryCode: string;
    subcategoryCode: string;
    familyCode: string;
    attributes: Attr[];
    adopted: boolean;
    guidance?: { id: string; label: string; guidance: string; providers?: { usual: string[]; usualLabels?: string[]; note: string } } | null;
}
interface Tree {
    families: Array<{ code: string; name: string }>;
    items: Array<{ code: string; name: string; familyCode: string }>;
}
interface Core {
    type: Kind;
    categoryCode: string;
    subcategoryCode: string;
    familyCode: string;
    itemCode: string;
    itemName: string;
    requirement: string;
    quantity: string;
    uomCategoryCode: string;
    uomCode: string;
    dateRequired: string;
    urgency: string;
    budget: string;
    costCenterId: string;
    /** Only Finance can open an account; the item is saved without one. */
    glWaits?: boolean;
    glCode: string;
    glName: string;
    source: 'description' | 'warehouse' | 'catalogue' | 'master';
    warehouseId: string;
    warehouseName: string;
    materialId: string;
}

const today = () => new Date().toISOString().slice(0, 10);
const tone = (s: string): 'brand' | 'muted' | 'danger' | 'warn' => (['approved', 'acknowledged', 'converted'].includes(s) ? 'brand' : ['rejected', 'cancelled'].includes(s) ? 'danger' : ['returned_user', 'draft'].includes(s) ? 'warn' : 'muted');
const urgencyTone = (u: string): 'brand' | 'muted' | 'danger' | 'warn' => (u === 'high' || u === 'critical' ? 'warn' : 'muted');
const money = (n: number, currency: string) => `${currency ? `${currency} ` : ''}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const isBlank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

function readFile(file: File): Promise<{ name: string; type: string; data: string }> {
    return new Promise((resolve, reject) => {
        if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) return reject(new Error(`${file.name}: only PDF, JPEG or PNG files are accepted.`));
        if (file.size > MAX_BYTES) return reject(new Error(`${file.name}: files can be up to 450 KB.`));
        const reader = new FileReader();
        reader.onload = () => resolve({ name: file.name, type: file.type, data: String(reader.result) });
        reader.onerror = () => reject(new Error(`${file.name}: could not be read.`));
        reader.readAsDataURL(file);
    });
}

async function uploadFiles(id: string, list: FileList | null, lineNo: number | null) {
    if (!list) return;
    const files = await Promise.all(Array.from(list).map(readFile));
    for (const f of files) await callBackend(`${API}/attachment/add`, { id, lineNo, name: f.name, type: f.type, data: f.data });
}

// ----- Lookup box (catalogue entries and GL accounts) -----

function Lookup({ label, path, body, onPick, placeholder }: { label: string; path: string; body?: Record<string, unknown>; onPick: (item: { code: string; name: string }) => void; placeholder: string }) {
    const [q, setQ] = useState('');
    const [items, setItems] = useState<Array<{ code: string; name: string }>>([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const seq = useRef(0);
    useEffect(() => {
        const text = q.trim();
        if (text.length < 2) {
            setItems([]);
            setError('');
            return;
        }
        const mine = ++seq.current;
        const timer = setTimeout(() => {
            setBusy(true);
            callBackend<{ items: Array<{ code: string; name: string }> }>(path, { ...body, q: text })
                .then((r) => mine === seq.current && (setItems(r.items), setError('')))
                .catch((e) => mine === seq.current && setError(messageOf(e)))
                .finally(() => mine === seq.current && setBusy(false));
        }, 300);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [q, path, JSON.stringify(body)]);
    return (
        <div className='space-y-1'>
            <Field label={label} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} hint={busy ? 'Searching' : undefined} />
            {error && <p className='text-xs text-red-400'>{error}</p>}
            {items.length > 0 && (
                <ul className='max-h-56 divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line bg-page'>
                    {items.map((i) => (
                        <li key={i.code}>
                            <button
                                type='button'
                                onClick={() => {
                                    onPick(i);
                                    setQ('');
                                    setItems([]);
                                }}
                                className='flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm active:bg-panel'
                            >
                                <span className='min-w-0 flex-1 truncate text-ink'>{i.name}</span>
                                <span className='font-mono text-xs text-muted'>{i.code}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

// ----- Cost center picker: type to search, or browse the hierarchy -----

type TreeNode = Options['costCenterTree'][number];

function CostCenterPicker({ tree, value, onChange }: { tree: TreeNode[]; value: string; onChange: (id: string) => void }) {
    const [q, setQ] = useState('');
    const [browse, setBrowse] = useState(false);
    const [open, setOpen] = useState<Record<string, boolean>>({});
    const byId = useMemo(() => new Map<string, TreeNode>(tree.map((n): [string, TreeNode] => [n.id, n])), [tree]);
    const kids = useMemo(() => {
        const m = new Map<string, TreeNode[]>();
        for (const n of tree) {
            const key = byId.has(n.parentId) ? n.parentId : '';
            m.set(key, [...(m.get(key) ?? []), n]);
        }
        return m;
    }, [tree, byId]);
    const pathOf = (id: string) => {
        const parts: string[] = [];
        let cur = byId.get(id);
        for (let g = 0; cur && g < 20; g++) {
            parts.unshift(cur.name);
            cur = byId.get(cur.parentId);
        }
        return parts.join(' > ');
    };
    const pick = (id: string) => {
        onChange(id);
        setQ('');
        setBrowse(false);
    };
    const term = q.trim().toLowerCase();
    const found = term.length < 2 ? [] : tree.filter((n) => n.selectable && `${n.code} ${n.name} ${pathOf(n.id)}`.toLowerCase().includes(term)).slice(0, 30);
    const level = (key: string, depth: number): ReactNode[] =>
        (kids.get(key) ?? []).flatMap((n) => {
            const children = kids.get(n.id) ?? [];
            const row = (
                <li key={n.id} className='flex min-h-11 items-center gap-1 pr-2' style={{ paddingLeft: depth * 16 }}>
                    {children.length ? (
                        <button type='button' aria-label={open[n.id] ? `Collapse ${n.name}` : `Expand ${n.name}`} aria-expanded={!!open[n.id]} onClick={() => setOpen((o) => ({ ...o, [n.id]: !o[n.id] }))} className='flex h-11 w-9 shrink-0 items-center justify-center text-muted'>
                            {open[n.id] ? <ChevronDown className='h-4 w-4' /> : <ChevronRight className='h-4 w-4' />}
                        </button>
                    ) : (
                        <span className='w-9 shrink-0' />
                    )}
                    {n.selectable ? (
                        <button type='button' onClick={() => pick(n.id)} className='flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm text-ink active:bg-panel'>
                            <span className='min-w-0 flex-1 truncate'>{n.name}</span>
                            <span className='font-mono text-xs text-muted'>{n.code}</span>
                        </button>
                    ) : (
                        <span className='min-w-0 flex-1 truncate px-2 text-sm text-muted'>{n.name}</span>
                    )}
                </li>
            );
            return [row, ...(open[n.id] ? level(n.id, depth + 1) : [])];
        });
    if (value) {
        return (
            <div className='flex items-end gap-2'>
                <span className='min-w-0 flex-1'>
                    <span className='mb-1 block text-sm text-soft'>Cost center</span>
                    <span className='flex min-h-12 items-center rounded-xl border border-line bg-panel px-3 py-1 text-sm text-ink'>{pathOf(value) || value}</span>
                </span>
                <button type='button' aria-label='Change cost center' onClick={() => onChange('')} className='flex h-12 w-12 items-center justify-center rounded-xl border border-line text-soft'>
                    <X className='h-4 w-4' />
                </button>
            </div>
        );
    }
    return (
        <div className='space-y-1'>
            <label className='block'>
                <span className='mb-1 block text-sm text-soft'>Cost center (type to search)</span>
                <span className='flex h-12 items-center gap-2 rounded-xl border border-line bg-panel px-3'>
                    <Search className='h-4 w-4 shrink-0 text-muted' />
                    <Field label='Code, name or unit' hideLabel className='min-w-0 flex-1' value={q} onChange={(e) => setQ(e.target.value)} placeholder='Code, name or unit'/>
                </span>
            </label>
            {found.length > 0 && (
                <ul className='max-h-56 divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line bg-page'>
                    {found.map((n) => (
                        <li key={n.id}>
                            <button type='button' onClick={() => pick(n.id)} className='flex min-h-11 w-full flex-col justify-center px-3 py-1 text-left active:bg-panel'>
                                <span className='text-sm text-ink'>{n.name} <span className='font-mono text-xs text-muted'>{n.code}</span></span>
                                <span className='truncate text-xs text-muted'>{pathOf(n.id)}</span>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {term.length >= 2 && !found.length && <p className='text-xs text-muted'>No cost center matches. You only see cost centers you have access to.</p>}
            <button type='button' onClick={() => setBrowse((b) => !b)} className='min-h-11 text-sm text-brand'>{browse ? 'Hide hierarchy' : 'Browse the hierarchy'}</button>
            {browse && <ul className='max-h-64 overflow-y-auto overscroll-contain rounded-xl border border-line bg-page py-1'>{level('', 0)}</ul>}
        </div>
    );
}

// ----- GL account picker: type to search, or browse by class and category -----

/** The account of a purchase. With a category it fills in what Finance set, and says so; the person can still look for another. */
interface GlAdvice { code: string; name: string; why: string; finance?: boolean; fixed?: boolean; open?: number; canSet?: boolean; leId?: string; leCode?: string; leName?: string }
export function GlPicker({ costCenterId, code, name, onChange, categoryCode = '', type = '', workOrder, onWait, onOpenInventoryAccount }: { costCenterId: string; code: string; name: string; onChange: (code: string, name: string) => void; categoryCode?: string; type?: string; workOrder?: boolean; /** Tells the form that only Finance can go on: no account is open here yet. */ onWait?: (waits: boolean) => void; onOpenInventoryAccount?: (advice: GlAdvice) => void }) {
    const [advice, setAdvice] = useState<GlAdvice | null>(null), asked = useRef(''), latest = useRef({ code, onChange, onWait }), fixedCode = useRef('');
    latest.current = { code, onChange, onWait };
    useEffect(() => {
        const k = `${costCenterId}|${categoryCode}|${type}`;
        if (asked.current === k) return;
        setAdvice(null);
        latest.current.onWait?.(false);
        if (!costCenterId || !categoryCode) return;
        let alive = true;
        callBackend<GlAdvice>(`${API}/account`, { costCenterId, categoryCode, type, workOrder })
            .then((r) => {
                if (!alive) return;
                asked.current = k;
                setAdvice(r);
                // An account that only receipts use does not stay on a line that is charged to its own account.
                const stale = !r.fixed && !!latest.current.code && latest.current.code === fixedCode.current;
                fixedCode.current = r.fixed ? r.code : '';
                if (stale) { latest.current.onChange(r.code, r.name); if (!r.code && r.open === 0) latest.current.onWait?.(true); return; }
                if (r.code && r.code !== latest.current.code && (r.fixed || !latest.current.code)) latest.current.onChange(r.code, r.name);
                if (!r.code && r.open === 0) { if (latest.current.code) latest.current.onChange('', ''); latest.current.onWait?.(true); }
            })
            .catch(() => undefined);
        return () => { alive = false; };
    }, [costCenterId, categoryCode, type, workOrder]);
    const [browse, setBrowse] = useState(false);
    const [tree, setTree] = useState<Cat[]>([]);
    useEffect(() => {
        setTree([]);
        if (!browse || !costCenterId) return;
        let alive = true;
        callBackend<{ tree: Cat[] }>(`${API}/gl`, { costCenterId, purchaseCategory: categoryCode, tree: true })
            .then((r) => alive && setTree(r.tree ?? []))
            .catch(() => alive && setTree([]));
        return () => {
            alive = false;
        };
    }, [browse, costCenterId, categoryCode]);
    const [cls, setCls] = useState('');
    const [cat, setCat] = useState('');
    const [items, setItems] = useState<Array<{ code: string; name: string }>>([]);
    const [error, setError] = useState('');
    useEffect(() => {
        setItems([]);
        setError('');
        if (!browse || !cls || !cat) return;
        let alive = true;
        callBackend<{ items: Array<{ code: string; name: string }> }>(`${API}/gl`, { costCenterId, purchaseCategory: categoryCode, categoryCode: cls, subcategoryCode: cat })
            .then((r) => alive && setItems(r.items))
            .catch((e) => alive && setError(messageOf(e)));
        return () => {
            alive = false;
        };
    }, [browse, cls, cat, costCenterId, categoryCode]);
    if (code) {
        return (
            <div className='flex flex-wrap items-end gap-2'>
                <span className='min-w-0 flex-1'>
                    <span className='mb-1 block text-sm text-soft'>GL account</span>
                    <span className='flex min-h-12 items-center rounded-xl border border-line bg-panel px-3 py-1 text-sm text-ink'>{name} <span className='ml-1 font-mono text-xs text-muted'>{code}</span></span>
                </span>
                {!advice?.fixed && <button type='button' aria-label='Change GL account' onClick={() => onChange('', '')} className='flex h-12 w-12 items-center justify-center rounded-xl border border-line text-soft'>
                    <X className='h-4 w-4' />
                </button>}
                {advice?.finance && <p className='basis-full text-xs text-muted'>{advice.fixed && type === 'material' ? 'Stock receipt account set by Finance' : advice.code === code ? 'Set by Finance' : `Finance set ${advice.code} ${advice.name}`}</p>}
                {advice?.fixed && type === 'material' && advice.leId && onOpenInventoryAccount && <button type='button' className='min-h-11 basis-full text-left text-sm font-semibold text-brand underline' onClick={() => onOpenInventoryAccount(advice)}>Change inventory account</button>}
            </div>
        );
    }
    if (advice && !advice.code && advice.open === 0)
        return (
            <div className='space-y-2'>
                <Alert tone='warn'>Finance has not opened an account for this yet. Save the item: Finance is told, and you submit once it is open.</Alert>
                {advice.canSet && (
                    <div className='flex flex-wrap gap-2'>
                        <Button variant='secondary' onClick={() => navigate('organization_home/fin_gl/mapping')}>Set the account</Button>
                        <Button variant='secondary' onClick={() => navigate('organization_home/fin_gl/cost_centers')}>Open accounts for the cost center</Button>
                    </div>
                )}
            </div>
        );
    const subs = tree.find((c) => c.code === cls)?.subcategories ?? [];
    return (
        <div className='space-y-1'>
            {!costCenterId && <p className='text-xs text-muted'>Choose the cost center first.</p>}
            <Lookup label='GL account (type to search)' path={`${API}/gl`} body={{ costCenterId, purchaseCategory: categoryCode }} placeholder='Code or name' onPick={(i) => onChange(i.code, i.name)} />
            <button type='button' onClick={() => setBrowse((b) => !b)} className='min-h-11 text-sm text-brand'>{browse ? 'Hide browse' : 'Browse by class and category'}</button>
            {browse && (
                <div className='space-y-2 rounded-xl border border-line bg-page p-3'>
                    <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                        <SelectField id='gl-class' label='Account class' value={cls} onChange={(e) => { setCls(e.target.value); setCat(''); }}>
                            <option value=''>Choose</option>
                            {tree.map((c) => (
                                <option key={c.code} value={c.code}>{c.name}</option>
                            ))}
                        </SelectField>
                        <SelectField id='gl-cat' label='Category' value={cat} disabled={!cls} onChange={(e) => setCat(e.target.value)}>
                            <option value=''>Choose</option>
                            {subs.map((s) => (
                                <option key={s.code} value={s.code}>{s.name}</option>
                            ))}
                        </SelectField>
                    </div>
                    {error && <p className='text-xs text-red-400'>{error}</p>}
                    {cls && cat && !items.length && !error && <p className='text-xs text-muted'>No accounts in this category.</p>}
                    {items.length > 0 && (
                        <ul className='max-h-56 divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line'>
                            {items.map((i) => (
                                <li key={i.code}>
                                    <button type='button' onClick={() => onChange(i.code, i.name)} className='flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm active:bg-panel'>
                                        <span className='min-w-0 flex-1 truncate text-ink'>{i.name}</span>
                                        <span className='font-mono text-xs text-muted'>{i.code}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}

// ----- One technical attribute -----

export function AttrInput({ a, value, onChange }: { a: Attr; value: unknown; onChange: (v: unknown) => void }) {
    const id = `attr-${a.code}`;
    const label = `${a.name}${a.required ? ' * (required)' : ''}${a.unit ? ` (${a.unit})` : ''}`;
    // Plain guidance from the catalogue (where to find the value), so nobody has to guess.
    const hint = [a.description, a.example ? `Example: ${a.example}.` : ''].filter(Boolean).join(' ') || undefined;
    const placeholder = a.example ? `e.g. ${a.example}` : undefined;
    const min = typeof a.validation.minimum === 'number' ? a.validation.minimum : undefined;
    const max = typeof a.validation.maximum === 'number' ? a.validation.maximum : undefined;
    const maxLength = typeof a.validation.maxLength === 'number' ? Math.min(a.validation.maxLength, 2000) : 500;
    if (a.dataType === 'enum') {
        return (
            <SelectField id={id} label={label} hint={hint} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)}>
                <option value=''>Choose</option>
                {a.options.map((o) => (
                    <option key={o.code} value={o.code}>{o.label}</option>
                ))}
            </SelectField>
        );
    }
    if (a.dataType === 'multi_select') {
        const chosen = Array.isArray(value) ? value.map(String) : [];
        return (
            <fieldset className='space-y-0'>
                <legend className='mb-1 text-sm text-soft'>{label}</legend>
                {hint && <p className='mb-1 text-xs text-muted'>{hint}</p>}
                {a.options.map((o) => (
                    <label key={o.code} className='flex min-h-11 items-center gap-3 text-sm text-ink'>
                        <input type='checkbox' checked={chosen.includes(o.code)} onChange={(e) => onChange(e.target.checked ? [...chosen, o.code] : chosen.filter((c) => c !== o.code))} className='h-5 w-5 shrink-0 accent-emerald-500' />
                        {o.label}
                    </label>
                ))}
            </fieldset>
        );
    }
    if (a.dataType === 'boolean') {
        return (
            <SelectField id={id} label={label} hint={hint} value={value === true ? 'true' : value === false ? 'false' : ''} onChange={(e) => onChange(e.target.value === '' ? '' : e.target.value === 'true')}>
                <option value=''>Choose</option>
                <option value='true'>Yes</option>
                <option value='false'>No</option>
            </SelectField>
        );
    }
    if (a.dataType === 'integer' || a.dataType === 'decimal') {
        return <Field id={id} label={label} hint={hint} placeholder={placeholder} type='number' inputMode='decimal' step={a.dataType === 'integer' ? '1' : 'any'} min={min} max={max} value={value === undefined || value === null ? '' : String(value)} onChange={(e) => onChange(e.target.value)} />;
    }
    if (a.dataType === 'date') return <Field id={id} label={label} hint={hint} type='date' value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} />;
    if (a.dataType === 'country' || a.dataType === 'currency') {
        return <Field id={id} label={label} hint={hint} maxLength={a.dataType === 'country' ? 2 : 3} value={typeof value === 'string' ? value : ''} placeholder={a.dataType === 'country' ? 'Two-letter code' : 'Three-letter code'} onChange={(e) => onChange(e.target.value.toUpperCase())} />;
    }
    return <Field id={id} label={label} hint={hint} placeholder={placeholder} maxLength={maxLength} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} />;
}

// ----- Item editor: core details first, then technical details. Each save stores this one item. -----

/** The units this kind is ordered in, in the priority of Procurement setup. */
const unitsFor = (o: Options, type: string) => o.units.map((g) => ({ ...g, units: g.units.filter((u) => (type === 'service' ? u.services : u.materials) !== false) })).filter((g) => g.units.length);
/** A service is one job unless another unit is chosen. */
const jobOf = (o: Options) => unitsFor(o, 'service').find((g) => g.units.some((u) => u.code === 'SRV-01-001'));

/** Verification of the core details, by wizard step (1 what, 2 how many and when, 3 charge to). The server checks again. */
function stepProblems(f: Core, o: Options): Record<1 | 2 | 3, string[]> {
    const cats = o.kinds.find((k) => k.kind === f.type)?.categories ?? [];
    const one: string[] = [];
    const two: string[] = [];
    const three: string[] = [];
    if (!cats.find((c) => c.code === f.categoryCode)?.subcategories.some((s) => s.code === f.subcategoryCode)) one.push('Choose the subcategory.');
    if (f.type === 'material' && f.source !== 'catalogue' && !f.materialId) one.push('Choose the registered material, or identify it from the catalogue.');
    if (f.type === 'material' && f.source === 'catalogue' && !f.itemCode) one.push('Choose the catalogue entry.');
    if (f.requirement.trim().length < 3) one.push('Say what is required (at least 3 characters).');
    if (f.type !== 'service' && !f.uomCode) two.push('Choose the unit of measure.');
    if ((f.type !== 'service' || f.uomCode) && !(Number(f.quantity) > 0)) two.push('Enter a quantity above zero.');
    else if (unitsFor(o, f.type).some((g) => g.units.some((u) => u.code === f.uomCode && u.whole)) && !Number.isInteger(Number(f.quantity))) two.push('Enter a quantity in whole numbers.');
    if (!f.dateRequired) two.push('Enter the date required.');
    else if (f.dateRequired < today()) two.push('The date required cannot be in the past.');
    if (f.budget.trim() !== '' && !(Number(f.budget) >= 0)) two.push('Enter a budget of zero or more, or leave it empty.');
    if (!f.costCenterId) three.push('Choose a cost center.');
    if (!f.glCode && !f.glWaits) three.push('Choose a GL account.');
    return { 1: one, 2: two, 3: three };
}

interface Wh {
    id: string;
    code: string;
    name: string;
    matches: boolean;
}

// Where the material is delivered. When the buying rules prohibit direct purchase for other cost centers, only warehouses
// that hold this material type are listed. The server checks the same rule again.
function DeliverTo({ categoryCode, value, onChange }: { categoryCode: string; value: string; onChange: (id: string) => void }) {
    const [list, setList] = useState<Wh[] | null>(null);
    const [error, setError] = useState('');
    useEffect(() => {
        setList(null);
        setError('');
        if (!categoryCode) return;
        let alive = true;
        callBackend<{ items: Wh[] }>(`${API}/warehouses`, { categoryCode })
            .then((r) => alive && setList(r.items))
            .catch((e) => alive && setError(messageOf(e)));
        return () => {
            alive = false;
        };
    }, [categoryCode]);
    return (
        <div className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
            <p className='text-sm font-semibold text-ink'>Deliver to warehouse</p>
            {error && <Alert tone='error'>{error}</Alert>}
            {!categoryCode ? (
                <Alert tone='info'>Choose the category first. The warehouses that hold it will be listed here.</Alert>
            ) : !list && !error ? (
                <Spinner />
            ) : list && list.length === 0 ? (
                <Alert tone='warn'>No warehouse is set up to hold this material type. Ask the warehouse administrator to add it to a warehouse.</Alert>
            ) : (
                <SelectField id='item-deliver' label='Warehouse' value={value} onChange={(e) => onChange(e.target.value)}>
                    <option value=''>Choose</option>
                    {(list ?? []).map((w) => (
                        <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                    ))}
                </SelectField>
            )}
        </div>
    );
}

function ItemEditor({ id, no, view }: { id: string; no: string; view?: string }) {
    const options = useLoad(() => callBackend<Options>(`${API}/options`));
    const req = useLoad(() => callBackend<DetailFull>(`${API}/get`, { id }), [id]);
    const [f, setF] = useState<Core | null>(null);
    const [technical, setTechnical] = useState('');
    const [attrs, setAttrs] = useState<Record<string, unknown>>({});
    const [savedNo, setSavedNo] = useState(0);
    const [step, setStep] = useState(1);
    const [tried, setTried] = useState<Record<number, boolean>>({});
    const [tree, setTree] = useState<Tree | null>(null);
    const [treeError, setTreeError] = useState('');
    const [spec, setSpec] = useState<Spec | null>(null);
    const [specError, setSpecError] = useState('');
    const [showOptional, setShowOptional] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [scope, setScope] = useState(emptyScope);
    const [wbsNeeded, setWbsNeeded] = useState(false);
    const [inventoryContext, setInventoryContext] = useState<InventoryAccountContext | null>(null);
    const seeded = useRef(false);

    useEffect(() => {
        if (seeded.current || !options.data || !req.data) return;
        seeded.current = true;
        const d = req.data;
        const o = options.data;
        const existing = no === 'new' ? undefined : d.lines.find((l) => String(l.no) === no);
        if (no !== 'new' && !existing) {
            setError('That item does not exist.');
            return;
        }
        if (existing) {
            setF({
                type: existing.type,
                categoryCode: existing.categoryCode,
                subcategoryCode: existing.subcategoryCode,
                familyCode: existing.familyCode ?? '',
                itemCode: existing.itemCode ?? '',
                itemName: existing.source === 'catalogue' ? existing.entryName || existing.itemName || '' : existing.itemName ?? '',
                requirement: existing.requirement,
                quantity: String(existing.quantity),
                uomCategoryCode: existing.uomCategoryCode || (existing.type === 'service' ? jobOf(o)?.code ?? '' : ''),
                uomCode: existing.uomCode || (existing.type === 'service' && jobOf(o) ? 'SRV-01-001' : ''),
                dateRequired: existing.dateRequired,
                urgency: existing.urgency,
                budget: existing.budget === null || existing.budget === undefined ? '' : String(existing.budget),
                costCenterId: existing.costCenterId,
                glCode: existing.glCode,
                glName: existing.glName,
                source: ['warehouse', 'master', 'description', 'catalogue'].includes(existing.source ?? '') ? existing.source as Core['source'] : existing.itemCode ? 'catalogue' : 'description',
                warehouseId: existing.warehouseId ?? '',
                warehouseName: existing.warehouseName ?? '',
                materialId: existing.materialId ?? '',
            });
            setTechnical(existing.technical ?? '');
            setAttrs(existing.attributes ?? {});
            setSavedNo(existing.no);
        } else {
            // The requirement says what kind and category it buys; an item only says which subcategory.
            if (!d.scope) { seeded.current = false; return; }
            const prev = d.lines[d.lines.length - 1], place = d.scope.project?.nodeId ?? '', placed = o.costCenterTree.some((n) => n.id === place && n.selectable) ? place : '';
            setF({
                type: d.scope.type,
                categoryCode: d.scope.categoryCode,
                subcategoryCode: '',
                familyCode: '',
                itemCode: '',
                itemName: '',
                requirement: '',
                quantity: d.scope.type === 'service' ? '1' : '',
                uomCategoryCode: d.scope.type === 'service' ? jobOf(o)?.code ?? '' : '',
                uomCode: d.scope.type === 'service' && jobOf(o) ? 'SRV-01-001' : '',
                dateRequired: '',
                urgency: 'medium',
                budget: '',
                costCenterId: prev?.costCenterId ?? (placed || o.last?.costCenterId || ''),
                // Found for the category and cost center once both are known, never carried over unchecked.
                glCode: '',
                glName: '',
                source: 'catalogue',
                warehouseId: '',
                warehouseName: '',
                materialId: '',
            });
        }
    }, [options.data, req.data, no]);

    const type = f?.type;
    const cat = f?.categoryCode;
    const sub = f?.subcategoryCode;
    const itemCode = f?.itemCode;

    // Families and catalogue entries for the chosen subcategory.
    useEffect(() => {
        setTree(null);
        setTreeError('');
        if (!type || !cat || !sub) return;
        let alive = true;
        callBackend<Tree>(`${API}/tree`, { kind: type, categoryCode: cat, subcategoryCode: sub })
            .then((r) => alive && setTree(r))
            .catch((e) => alive && setTreeError(messageOf(e)));
        return () => {
            alive = false;
        };
    }, [type, cat, sub]);

    // Technical attributes of the chosen catalogue entry.
    useEffect(() => {
        setSpec(null);
        setSpecError('');
        if (!type || !itemCode) return;
        let alive = true;
        callBackend<Spec>(`${API}/spec`, { kind: type, itemCode })
            .then((r) => alive && setSpec(r))
            .catch((e) => alive && setSpecError(messageOf(e)));
        return () => {
            alive = false;
        };
    }, [type, itemCode]);

    if ((options.loading && !options.data) || (req.loading && !req.data)) return <Spinner />;
    if (options.error || !options.data) return <Alert tone='error'>{options.error || 'Could not load the form.'}</Alert>;
    if (req.error || !req.data) return <Alert tone='error'>{req.error || 'Purchase requirement not found.'}</Alert>;
    const o = options.data;
    const d = req.data;
    const back = () => navigate(`${BASE}/${id}`);
    if (!d.can.edit) {
        return (
            <Screen number title={d.id} subtitle={d.title} onBack={back}>
                <Alert tone='warn'>This requirement can no longer be changed.</Alert>
            </Screen>
        );
    }
    if (!f && !d.scope && !error) {
        const gaps = [...scopeGaps(scope, wbsNeeded), ...(elsewhere(scope, o) ? ['Start this purchase in the right module.'] : [])];
        const begin = async () => { setBusy(true); try { await callBackend(`${API}/scope/save`, { id, ...scope }); req.reload(); } catch (e) { setNotice(messageOf(e)); } finally { setBusy(false); } };
        return (
            <Screen number title={d.id} subtitle={d.title} onBack={back} actions={<Button busy={busy} disabled={gaps.length > 0} onClick={() => void begin()}>Next</Button>}>
                {notice && <Alert tone='error'>{notice}</Alert>}
                <ScopeFields id={id} form={scope} options={o} onChange={setScope} onWbsNeeded={setWbsNeeded} />
            </Screen>
        );
    }
    if (!f) {
        return (
            <Screen number title={d.id} subtitle={d.title} onBack={back}>
                {error ? <Alert tone='error'>{error}</Alert> : <Spinner />}
            </Screen>
        );
    }

    if (view === 'inventory-account') {
        const returnToItem = () => navigate(`${BASE}/${id}/item/${no}`);
        const matchesItem = inventoryContext && f.type === 'material' && inventoryContext.categoryCode === f.categoryCode && inventoryContext.costCenterId === f.costCenterId;
        return matchesItem ? <InventoryAccountSetup context={inventoryContext} onBack={returnToItem} /> : (
            <Screen title='Inventory account' onBack={returnToItem}><Alert tone='info'>Return to the item and open its inventory account setting from the GL account field.</Alert></Screen>
        );
    }

    const patch = (p: Partial<Core>) => setF((cur) => (cur ? { ...cur, ...p } : cur));
    const cats = o.kinds.find((k) => k.kind === f.type)?.categories ?? [];
    const allSubs = cats.find((c) => c.code === f.categoryCode)?.subcategories ?? [], startable = allSubs.filter((s) => s.code === f.subcategoryCode || startOf(o.starts ?? {}, f.type, f.categoryCode, s.code).direct), subs = startable.length ? startable : allSubs;
    const items = (tree?.items ?? []).filter((i) => !f.familyCode || i.familyCode === f.familyCode);
    const isService = f.type === 'service';
    const problems = stepProblems(f, o);
    const attrList = spec?.attributes ?? [];
    const mandatory = attrList.filter((a) => a.required);
    const optional = attrList.filter((a) => !a.required);
    const missingAttrs = mandatory.filter((a) => isBlank(attrs[a.code]));
    const savedLine = d.lines.find((l) => l.no === savedNo);
    const itemFiles = d.attachments.filter((a) => a.lineNo === savedNo && savedNo > 0);
    const techOpen = (technical.trim().length < 10 ? 1 : 0) + missingAttrs.length;
    const steps: WizardStep[] = [
        { label: 'What', open: problems[1].length },
        { label: 'How many, when', open: problems[2].length },
        { label: 'Charge to', open: problems[3].length },
        { label: 'Technical', open: techOpen },
        { label: 'Review', open: 0 },
    ];
    const shown = (n: number) => (tried[n] ? problems[n as 1 | 2 | 3] ?? [] : []);
    const fieldError = (n: 1 | 2 | 3, match: string) => (tried[n] ? problems[n].find((p) => p.includes(match)) ?? '' : '');

    const setAttr = (code: string, v: unknown) =>
        setAttrs((cur) => {
            const next = { ...cur };
            if (isBlank(v)) delete next[code];
            else next[code] = v;
            return next;
        });

    const chooseItem = (code: string) => {
        const found = tree?.items.find((i) => i.code === code);
        patch({ itemCode: code, itemName: found?.name ?? '', familyCode: found?.familyCode || f.familyCode, requirement: f.requirement || found?.name || '' });
        setAttrs({});
    };
    const pickFound = async (i: { code: string; name: string }) => {
        setError('');
        try {
            const s = await callBackend<Spec>(`${API}/spec`, { kind: f.type, itemCode: i.code });
            if (!s.adopted) throw new Error('That entry belongs to a category your organization has not adopted. Ask the procurement setup administrator.');
            if (s.categoryCode !== f.categoryCode) throw new Error('That entry is in another category. Raise another requirement for it.');
            patch({ subcategoryCode: s.subcategoryCode, familyCode: s.familyCode, itemCode: s.code, itemName: s.name, requirement: f.requirement || s.name });
            setAttrs({});
        } catch (e) {
            setError(messageOf(e));
        }
    };

    const save = async (next: 'technical' | 'back' | 'stay'): Promise<number> => {
        setBusy(true);
        setError('');
        setNotice('');
        try {
            const r = await callBackend<{ no: number; missing: string[] }>(`${API}/item/save`, {
                id,
                no: savedNo || undefined,
                type: f.type,
                categoryCode: f.categoryCode,
                subcategoryCode: f.subcategoryCode,
                familyCode: f.familyCode,
                source: f.source,
                warehouseId: f.source === 'warehouse' ? f.warehouseId : '',
                materialId: ['warehouse', 'master'].includes(f.source) ? f.materialId : '',
                itemCode: f.source === 'catalogue' ? f.itemCode : '',
                requirement: f.requirement,
                technical,
                attributes: attrs,
                quantity: isService && !f.uomCode ? 1 : Number(f.quantity),
                uomCode: f.uomCode,
                dateRequired: f.dateRequired,
                urgency: f.urgency,
                budget: f.budget.trim() === '' ? null : f.budget.trim(),
                costCenterId: f.costCenterId,
                glCode: f.glCode,
            });
            setSavedNo(r.no);
            req.reload();
            if (next === 'technical') setStep(4);
            else if (next === 'back') back();
            return r.no;
        } catch (e) {
            setError(messageOf(e));
            return 0;
        } finally {
            setBusy(false);
        }
    };
    // The master data decides on what is saved, so the item is stored with its attributes first.
    const onMaterial = async (action: 'use' | 'create' | 'extend', body: Record<string, unknown> = {}) => {
        const saved = await save('stay');
        if (!saved) throw new Error('The item could not be saved. Correct what is shown at the top first.');
        setBusy(true);
        try {
            const { name, ...rest } = body;
            const r = await callBackend<{ masterWait: MasterWait | null; materialNumber: string }>(`${API}/item/material`, { id, no: saved, action, ...rest });
            if (action === 'use') { patch({ source: 'master', materialId: String(rest.materialId), itemName: String(name), itemCode: '', familyCode: '' }); setAttrs({}); }
            setNotice(r.masterWait?.id ? `${r.masterWait.id} is sent for approval.` : `${r.materialNumber} is used.`);
            req.reload();
        } catch (e) {
            if (action === 'extend') setError(messageOf(e)); else throw e;
        } finally {
            setBusy(false);
        }
    };
    const addFiles = async (list: FileList | null) => {
        setError('');
        try {
            if (d.attachments.length + (list?.length ?? 0) > o.limits.files) throw new Error(`Attach up to ${o.limits.files} files in total.`);
            await uploadFiles(id, list, savedNo);
            req.reload();
        } catch (e) {
            setError(messageOf(e));
        }
    };
    const dropFile = async (attId: string) => {
        setError('');
        try {
            await callBackend(`${API}/attachment/remove`, { id, attId });
            req.reload();
        } catch (e) {
            setError(messageOf(e));
        }
    };
    // Each step is checked before moving on; core details are stored as a draft when leaving step 3.
    const next = () => {
        setError('');
        setNotice('');
        if (step <= 3) {
            const n = step as 1 | 2 | 3;
            setTried((t) => ({ ...t, [n]: true }));
            if (problems[n].length) return setError(problems[n][0]);
            if (n === 3) {
                const all = [...problems[1], ...problems[2]];
                if (all.length) return setError(`Complete the earlier steps first: ${all[0]}`);
                return void save('technical');
            }
        }
        setStep((s) => Math.min(5, s + 1));
    };
    const goTo = (n: number) => {
        setError('');
        if (n >= 4 && !savedNo) return setError('Save the core details first (step 3). The item is stored as a draft, then you can add its technical details.');
        setStep(n);
    };

    const actions = (
        <>
            {step > 1 && <Button variant='secondary' disabled={busy} onClick={() => goTo(step - 1)}>Back</Button>}
            {step < 3 && <Button disabled={busy} onClick={next}>Next</Button>}
            {step === 3 && <Button busy={busy} onClick={next}>{savedNo ? 'Save and continue' : 'Save item'}</Button>}
            {step === 4 && <Button disabled={busy} onClick={next}>Review</Button>}
            {step === 5 && <Button busy={busy} onClick={() => void save('back')}>Save item</Button>}
        </>
    );
    const unitGroups = unitsFor(o, f.type);
    const unitLabel = (o.units.find((g) => g.code === f.uomCategoryCode)?.units ?? []).find((u) => u.code === f.uomCode);
    const unitPatch = (code?: string) => { const g = code ? unitGroups.find((x) => x.units.some((u) => u.code === code)) : undefined; return g ? { uomCategoryCode: g.code, uomCode: code! } : {}; };
    const ccName = (() => { const n = o.costCenterTree.find((x) => x.id === f.costCenterId); return n ? `${n.code} ${n.name}` : f.costCenterId; })();

    return (
        <Screen
            number
            title={d.id}
            subtitle={`${savedNo ? `Item ${savedNo}` : 'New item'} · ${steps[step - 1].label}`}
            onBack={back}
            actions={actions}
            toolbar={
                <div className='space-y-2'>
                    <StepProgress steps={steps} stage={step} onStep={goTo} />
                    {error && <p role='alert' className='rounded-lg border border-red-500/50 bg-red-500/10 p-2 text-xs text-red-400'>{error}</p>}
                </div>
            }
        >
            {notice && <Alert tone='success'>{notice}</Alert>}

            {step === 1 && (
                <>
                    <StepSection title='Subcategory' hint={cats.find((c) => c.code === f.categoryCode)?.name}>
                        <SelectField id='item-sub' label='Subcategory' hideLabel required value={f.subcategoryCode} error={fieldError(1, 'subcategory')} onChange={(e) => { patch({ subcategoryCode: e.target.value, familyCode: '', itemCode: '', itemName: '', materialId: '' }); setAttrs({}); }}>
                            <option value=''>{subs.length ? 'Choose' : 'None adopted'}</option>
                            {subs.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
                        </SelectField>
                    </StepSection>
                    <StepSection title='How do you identify it?'>
                        <div role='radiogroup' aria-label='Identify the item' className='grid grid-cols-2 gap-2'>
                            <OptionCard compact selected={f.source === 'catalogue'} title='Catalogue' text='Choose an entry, then fill in its attributes'
                                onSelect={() => { if (f.source === 'catalogue') return; patch({ source: 'catalogue', itemCode: '', itemName: '', familyCode: '', warehouseId: '', warehouseName: '', materialId: '' }); setAttrs({}); }} />
                            {f.type === 'material' && (
                                <OptionCard compact selected={['warehouse', 'master'].includes(f.source)} title='Registered material' text='Find a material by its number or name'
                                    onSelect={() => { if (['warehouse', 'master'].includes(f.source)) return; patch({ source: 'master', itemCode: '', itemName: '', familyCode: '', warehouseId: '', warehouseName: '', materialId: '' }); setAttrs({}); }} />
                            )}
                            {f.type !== 'material' && <OptionCard compact selected={f.source === 'description'} title='Describe it' text='Nothing in the catalogue fits'
                                onSelect={() => { if (f.source === 'description') return; patch({ source: 'description', itemCode: '', itemName: '', familyCode: '', warehouseId: '', warehouseName: '', materialId: '' }); setAttrs({}); }} />}
                        </div>
                        <p className='mt-2 text-xs text-muted'>{f.source === 'catalogue' ? 'Choose an entry from the catalogue.' : f.type === 'material' ? 'Find a material by its number or name.' : 'Describe the item or work you need.'}</p>
                        <div className='mt-3 space-y-3'>
                            {f.type === 'material' && f.source !== 'catalogue' && <>
                                <MaterialFind categoryCode={f.categoryCode} subcategoryCode={f.subcategoryCode} onPick={(m) => patch({ source: 'master', materialId: m.code, itemName: m.name, warehouseId: '', warehouseName: '', subcategoryCode: m.subcategoryCode || f.subcategoryCode, requirement: f.requirement || m.name, ...unitPatch(m.uomCode) })} />
                                {f.materialId && <Alert tone='success'>Selected: {f.itemName || f.materialId}</Alert>}
                            </>}
                            {f.source === 'catalogue' && f.subcategoryCode && (
                                <>
                                    {treeError && <Alert tone='error'>{treeError}</Alert>}
                                    {!tree && !treeError && <Spinner />}
                                    {tree && (
                                        <div className='grid gap-3 sm:grid-cols-2'>
                                            {tree.families.length > 0 && (
                                                <SelectField id='item-family' label='Family' value={f.familyCode} onChange={(e) => { patch({ familyCode: e.target.value, itemCode: '', itemName: '' }); setAttrs({}); }}>
                                                    <option value=''>All families</option>
                                                    {tree.families.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
                                                </SelectField>
                                            )}
                                            <SelectField id='item-entry' label={`${KIND_NAME[f.type]} entry`} value={f.itemCode} onChange={(e) => chooseItem(e.target.value)} hint={items.length ? undefined : f.type === 'material' ? 'Nothing here yet. Ask the Materials Master administrator to add the entry.' : 'Nothing in the catalogue here. Describe the need instead.'}>
                                                <option value=''>{f.type === 'material' ? 'Choose' : 'Not in the catalogue yet'}</option>
                                                {f.itemCode && !items.some((i) => i.code === f.itemCode) && <option value={f.itemCode}>{f.itemName || f.itemCode}</option>}
                                                {items.map((i) => <option key={i.code} value={i.code}>{i.name} ({i.code})</option>)}
                                            </SelectField>
                                        </div>
                                    )}
                                </>
                            )}
                            {f.source === 'catalogue' && (
                                <Lookup label={f.subcategoryCode ? 'Or find an entry by code or name' : 'Know the entry? Find it by code or name'} path={`${API}/masters`} body={{ kind: f.type, categoryCode: f.categoryCode }} placeholder='Search the catalogue' onPick={(i) => void pickFound(i)} />
                            )}
                            {tried[1] && problems[1].some((p) => /catalogue|registered/.test(p)) && <p className='text-xs text-red-500'>{problems[1].find((p) => /catalogue|registered/.test(p))}</p>}
                            <Field id='item-req' label='What is required' required value={f.requirement} maxLength={300} error={fieldError(1, 'required')} onChange={(e) => patch({ requirement: e.target.value })} placeholder='e.g. Drive-end bearing for conveyor C-12' />
                        </div>
                    </StepSection>
                    <OpenItems issues={shown(1)} />
                </>
            )}

            {step === 2 && (
                <>
                    <StepSection title='Quantity'>
                        {isService && !unitGroups.length ? (
                            <p className='rounded-xl border border-line bg-page p-3 text-sm text-muted'>One job. Describe the scope in the technical step.</p>
                        ) : (
                            <div className='grid gap-3 sm:grid-cols-3'>
                                <SelectField id='item-uomcat' label='Unit category' required value={f.uomCategoryCode} onChange={(e) => patch({ uomCategoryCode: e.target.value, uomCode: unitGroups.find((g) => g.code === e.target.value)?.units[0]?.code ?? '' })}>
                                    <option value=''>Choose</option>
                                    {unitGroups.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
                                </SelectField>
                                <SelectField id='item-uom' label='Unit of measure' required value={f.uomCode} disabled={!f.uomCategoryCode} error={fieldError(2, 'unit')} hint={unitLabel?.receipt ? `Delivery: ${unitLabel.receipt.toLowerCase()}` : undefined} onChange={(e) => patch({ uomCode: e.target.value })}>
                                    <option value=''>Choose</option>
                                    {(unitGroups.find((g) => g.code === f.uomCategoryCode)?.units ?? []).map((u) => <option key={u.code} value={u.code}>{u.label} ({u.symbol})</option>)}
                                </SelectField>
                                <Field id='item-qty' label='Quantity' required type='number' inputMode='decimal' min='0' step='any' value={f.quantity} error={fieldError(2, 'quantity')} onChange={(e) => patch({ quantity: e.target.value })} />
                            </div>
                        )}
                    </StepSection>
                    <StepSection title='When'>
                        <Field id='item-date' label='Date required' required type='date' min={today()} value={f.dateRequired} error={fieldError(2, 'date')} onChange={(e) => patch({ dateRequired: e.target.value })} />
                        <p className='mb-2 mt-4 text-sm text-soft'>Urgency</p>
                        <div role='radiogroup' aria-label='Urgency' className='grid grid-cols-3 gap-2'>
                            {o.urgencies.map((u) => (
                                <OptionCard key={u} selected={f.urgency === u} title={URGENCY_LABEL[u] ?? u} text={u === 'high' ? 'Safety, stoppage or legal deadline' : u === 'low' ? 'Can wait' : 'Normal lead time'} onSelect={() => patch({ urgency: u })} />
                            ))}
                        </div>
                    </StepSection>
                    <StepSection title='Budget' hint='Optional'>
                        <Field id='item-budget' label={`Budget${o.currency ? ` (${o.currency})` : ''}`} type='number' inputMode='decimal' min='0' step='any' value={f.budget} error={fieldError(2, 'budget')} onChange={(e) => patch({ budget: e.target.value })} />
                    </StepSection>
                    <OpenItems issues={shown(2)} />
                </>
            )}

            {step === 3 && (
                <>
                    <StepSection title={f.type === 'material' && !o.policy.directToCostCenters ? 'Deliver to' : 'Cost center'}>
                        {f.type === 'material' && !o.policy.directToCostCenters ? (
                            <DeliverTo categoryCode={f.categoryCode} value={f.costCenterId} onChange={(v) => patch({ costCenterId: v, glCode: '', glName: '' })} />
                        ) : (
                            <CostCenterPicker tree={o.costCenterTree} value={f.costCenterId} onChange={(v) => patch({ costCenterId: v, glCode: '', glName: '' })} />
                        )}
                        {fieldError(3, 'cost center') && <p className='mt-2 text-xs text-red-400'>{fieldError(3, 'cost center')}</p>}
                    </StepSection>
                    <StepSection title='GL account'>
                        <GlPicker costCenterId={f.costCenterId} categoryCode={f.categoryCode} type={f.type} onWait={(glWaits) => patch({ glWaits })} code={f.glCode} name={f.glName} onChange={(c, n) => patch({ glCode: c, glName: n })} onOpenInventoryAccount={(advice) => {
                            if (!advice.leId) return;
                            setInventoryContext({ leId: advice.leId, leCode: advice.leCode ?? '', leName: advice.leName ?? '', categoryCode: f.categoryCode, categoryName: cats.find((c) => c.code === f.categoryCode)?.name ?? f.categoryCode, costCenterId: f.costCenterId, costCenterName: o.costCenterTree.find((c) => c.id === f.costCenterId)?.name ?? f.costCenterId });
                            navigate(`${BASE}/${id}/item/${no}/inventory-account`);
                        }} />
                        {fieldError(3, 'GL') && <p className='mt-2 text-xs text-red-400'>{fieldError(3, 'GL')}</p>}
                    </StepSection>
                    <OpenItems issues={shown(3)} />
                </>
            )}

            {step === 4 && (
                <>
                    <p className='text-xs text-muted'>{[f.requirement, f.itemName || f.itemCode].filter(Boolean).join(' · ')}</p>
                    {specError && <Alert tone='error'>{specError}</Alert>}
                    {f.itemCode && !spec && !specError && <Spinner />}
                    {spec?.guidance?.guidance && <Alert tone='info'><strong>{spec.guidance.label}.</strong> {spec.guidance.guidance}{spec.guidance.providers ? ` Usually done by: ${(spec.guidance.providers.usualLabels?.length ? spec.guidance.providers.usualLabels : spec.guidance.providers.usual).join(' · ')}.` : ''}</Alert>}
                    {spec && attrList.length > 0 && (
                        <StepSection title='Technical attributes' hint={mandatory.length ? `${mandatory.length} mandatory, ${missingAttrs.length} still empty.` : 'No mandatory attributes for this entry.'}>
                            <div className='grid gap-3 sm:grid-cols-2'>
                                {mandatory.map((a) => <AttrInput key={a.code} a={a} value={attrs[a.code]} onChange={(v) => setAttr(a.code, v)} />)}
                            </div>
                            {optional.length > 0 && (
                                <>
                                    <button type='button' aria-expanded={showOptional} onClick={() => setShowOptional((s) => !s)} className='mt-2 flex min-h-11 items-center gap-2 text-sm text-brand'>
                                        {showOptional ? <ChevronDown className='h-4 w-4' /> : <ChevronRight className='h-4 w-4' />}
                                        {showOptional ? 'Hide' : 'Show'} {optional.length} optional attribute{optional.length === 1 ? '' : 's'}
                                    </button>
                                    {showOptional && <div className='grid gap-3 sm:grid-cols-2'>{optional.map((a) => <AttrInput key={a.code} a={a} value={attrs[a.code]} onChange={(v) => setAttr(a.code, v)} />)}</div>}
                                </>
                            )}
                        </StepSection>
                    )}
                    {f.type === 'material' && f.source === 'catalogue' && f.itemCode && spec && <MasterMatch itemCode={f.itemCode} attributes={attrs} costCenterId={f.costCenterId} wait={savedLine?.masterWait} busy={busy} onAct={onMaterial} />}
                    {f.type === 'material' && f.source !== 'catalogue' && savedLine?.masterWait?.kind === 'extension' && <StepSection title='Material in the master data'><ExtensionAsk wait={savedLine.masterWait} number={savedLine.masterWait.number} busy={busy} onAct={() => onMaterial('extend')} /></StepSection>}
                    <StepSection title='Technical notes'>
                        <TextArea label='Technical notes' hideLabel value={technical} maxLength={2000} rows={5} onChange={(e) => setTechnical(e.target.value)} placeholder='Specifications, standard, size, grade, scope of work, performance' hint={technical.length+'/2000'} />
                    </StepSection>
                    <StepSection title='Files for this item' hint={`PDF, JPEG or PNG, up to ${o.limits.fileKb} KB each.`}>
                        <label className='flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm text-soft active:bg-page'>
                            <Paperclip className='h-4 w-4' /> Add files
                            <input type='file' multiple accept='application/pdf,image/jpeg,image/png' className='sr-only' onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
                        </label>
                        {itemFiles.map((a) => (
                            <p key={a.id} className='mt-1 flex items-center gap-2 text-xs text-ink'>
                                <FileText className='h-4 w-4 text-muted' /> <span className='min-w-0 flex-1 truncate'>{a.name}</span>
                                <button type='button' aria-label={`Remove ${a.name}`} onClick={() => void dropFile(a.id)} className='flex h-11 w-11 items-center justify-center text-red-400'><X className='h-4 w-4' /></button>
                            </p>
                        ))}
                    </StepSection>
                    <OpenItems issues={[...(technical.trim().length < 10 ? ['Technical notes of at least 10 characters'] : []), ...missingAttrs.map((a) => `${a.name} (mandatory attribute)`)]} />
                </>
            )}

            {step === 5 && (
                <>
                    <ReviewSection title='What' onEdit={() => goTo(1)} items={[
                        ['Type', KIND_NAME[f.type]],
                        ['Category', [cats.find((c) => c.code === f.categoryCode)?.name, subs.find((s) => s.code === f.subcategoryCode)?.name].filter(Boolean).join(' / ')],
                        ['Identified by', f.source === 'catalogue' ? (f.itemCode ? `${f.itemName || f.itemCode} (${f.itemCode})` : 'Catalogue (no entry chosen)') : f.materialId ? f.itemName || f.materialId : 'Description only'],
                        ['Requirement', f.requirement],
                    ]} />
                    <ReviewSection title='How many, when' onEdit={() => goTo(2)} items={[
                        ['Quantity', isService && !f.uomCode ? '1 job' : `${f.quantity} ${unitLabel?.symbol ?? f.uomCode}`],
                        ['Date required', fmtDay(f.dateRequired)],
                        ['Urgency', URGENCY_LABEL[f.urgency] ?? f.urgency],
                        ['Budget', f.budget.trim() ? money(Number(f.budget), o.currency) : 'Not given'],
                    ]} />
                    <ReviewSection title='Charge to' onEdit={() => goTo(3)} items={[['Cost center', ccName], ['GL account', f.glCode ? `${f.glCode} ${f.glName}` : 'Waits for Finance']]} />
                    <ReviewSection title='Technical' onEdit={() => goTo(4)} items={[
                        ...attrList.filter((a) => !isBlank(attrs[a.code])).map((a) => [a.name, `${Array.isArray(attrs[a.code]) ? (attrs[a.code] as unknown[]).join(', ') : String(attrs[a.code])}${a.unit ? ` ${a.unit}` : ''}`] as [string, string]),
                        ['Technical notes', technical.trim()],
                        ['Files', itemFiles.length ? itemFiles.map((x) => x.name).join(', ') : ''],
                    ]} />
                    {techOpen > 0 && <Alert tone='warn'>{techOpen} technical item(s) are still open. You can save now, but the requirement cannot be submitted until every item is complete.</Alert>}
                    {techOpen === 0 && !!savedLine?.missing?.length && <Alert tone='warn'>Still needed: {savedLine.missing.join(', ')}</Alert>}
                </>
            )}
        </Screen>
    );
}

// ----- New requirement: a title, then the draft is created and items are added one by one -----

function NewDraft() {
    const options = useLoad(() => callBackend<Options>(`${API}/options`));
    const [title, setTitle] = useState('');
    const [form, setForm] = useState(emptyScope);
    const [wbsNeeded, setWbsNeeded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const create = async () => {
        setBusy(true);
        setError('');
        try {
            const r = await callBackend<{ id: string }>(`${API}/draft`, { title, ...form });
            navigate(`${BASE}/${r.id}/item/new`);
        } catch (e) {
            setError(messageOf(e));
            setBusy(false);
        }
    };
    const open = title.trim().length < 3 || scopeGaps(form, wbsNeeded).length > 0 || elsewhere(form, options.data);
    return (
        <Screen title='New requirement' onBack={() => navigate(BASE)} actions={<Button busy={busy} disabled={open} onClick={() => void create()}>Next</Button>}>
            {error && <Alert tone='error'>{error}</Alert>}
            {options.error && <Alert tone='error'>{options.error}</Alert>}
            {options.data?.approver.problem ? <Alert tone='error'>{options.data.approver.problem}</Alert> : null}
            <StepSection title='Title'><Field id='req-title' label='Title' hideLabel required value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder='For example: Spares for packing line 2' /></StepSection>
            {options.data ? <ScopeFields id='' form={form} options={options.data} onChange={setForm} onWbsNeeded={setWbsNeeded} /> : !options.error && <Spinner />}
        </Screen>
    );
}

// ----- One item on the detail screen -----

function ItemCard({ l, currency, files, onDownload, onEdit, onRemove }: { l: Item; currency: string; files: Attachment[]; onDownload: (attId: string) => void; onEdit?: () => void; onRemove?: () => void }) {
    const view = l.attributeView ?? [];
    return (
        <section className='space-y-1 rounded-2xl border border-line bg-panel p-3 text-sm'>
            <div className='flex items-start justify-between gap-2'>
                <p className='min-w-0 font-semibold text-ink'><span className='mr-1 font-mono text-xs text-brandsoft'>{l.no}</span>{l.requirement}</p>
                <Badge tone={urgencyTone(l.urgency)}>{URGENCY_LABEL[l.urgency] ?? l.urgency}</Badge>
            </div>
            <p className='text-xs text-muted'>
                {KIND_NAME[l.type]} · {l.categoryName} · {l.subcategoryName}{l.familyName ? ` · ${l.familyName}` : ''}
                {l.materialNumber ? ` · ${l.itemName || ''} (${l.materialNumber})` : l.itemCode ? ` · ${l.itemName || ''} (${l.itemCode})` : l.master ? ` · ${l.master.name} (${l.master.code})` : ''}
            </p>
            <p className='text-xs text-muted'>
                {l.quantity} {l.unit} · needed by {fmtDay(l.dateRequired)}
                {l.budget !== null && l.budget !== undefined ? ` · budget ${money(l.budget, currency)}` : ''}
            </p>
            <p className='text-xs text-muted'>{l.costCenterCode} {l.costCenterName} · GL {l.glCode ? `${l.glCode} ${l.glName}` : 'waits for Finance'}</p>
            {view.length > 0 && (
                <dl className='grid grid-cols-1 gap-x-4 gap-y-0.5 rounded-xl border border-line bg-page p-2 text-xs sm:grid-cols-2'>
                    {view.map((a) => (
                        <div key={a.code} className='flex gap-2'>
                            <dt className='text-muted'>{a.name}</dt>
                            <dd className='min-w-0 flex-1 text-ink'>{a.value}{a.unit ? ` ${a.unit}` : ''}</dd>
                        </div>
                    ))}
                </dl>
            )}
            {l.technical && <p className='whitespace-pre-wrap text-soft'>{l.technical}</p>}
            {l.maintenanceSource&&<details className='rounded-xl border border-line p-3'><summary className='cursor-pointer font-semibold'>Assessed maintenance task scope · {l.maintenanceSource.woCode}</summary><button className='mt-2 text-sm underline' onClick={()=>navigate('organization_admin/work_orders/'+l.maintenanceSource!.woCode)}>Open originating work order</button>{Object.entries(l.maintenanceSource.assessedRequirement||{}).filter(([key,value])=>['scope','deliverables','quantity','qualifications','acceptanceCriteria','specifications'].includes(key)&&value).map(([key,value])=><p key={key} className='mt-2 whitespace-pre-wrap text-sm'><strong>{key.replace(/([A-Z])/g,' $1')}: </strong>{String(value)}</p>)}{l.maintenanceSource.proposedVendors?.length?<p className='mt-2 text-sm'>Proposed suppliers: {l.maintenanceSource.proposedVendors.map(v=>v.name).join(', ')}. Procurement makes the final selection.</p>:null}</details>}
            {l.complete !== undefined && (l.complete ? <Badge tone='brand'>Complete</Badge> : <Badge tone='warn'>Needs: {(l.missing ?? []).join(', ')}</Badge>)}
            {files.map((a) => (
                <button key={a.id} type='button' onClick={() => onDownload(a.id)} className='flex min-h-11 items-center gap-2 text-xs text-brand'>
                    <Download className='h-4 w-4' /> {a.name}
                </button>
            ))}
            {(onEdit || onRemove) && (
                <div className='flex gap-2 pt-1'>
                    {onEdit && (
                        <Button variant='secondary' onClick={onEdit}>
                            <Pencil className='mr-1 h-4 w-4' /> Edit
                        </Button>
                    )}
                    {onRemove && (
                        <Button variant='danger' onClick={onRemove}>
                            <Trash2 className='mr-1 h-4 w-4' /> Remove
                        </Button>
                    )}
                </div>
            )}
        </section>
    );
}


// ----- Detail (read, act, and edit while it is a draft or returned) -----

function Detail({ id }: { id: string }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<DetailFull>(`${API}/get`, { id }), [id]);
    const options = useLoad(() => callBackend<Options>(`${API}/options`));
    const [notice, setNotice] = useState('');
    const [problem, setProblem] = useState('');
    const [title, setTitle] = useState<string | null>(null);
    const [purpose, setPurpose] = useState<typeof emptyScope | null>(null);
    const [wbsNeeded, setWbsNeeded] = useState(false);
    const confirm = useConfirm();
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Not found.'}</Alert>;
    const c = data.can;
    const o = options.data;

    const act = (path: string, extra: Record<string, unknown>, done: string) => async (reason: string) => {
        await callBackend(path, { id, reason, ...extra });
        setNotice(done);
        reload();
    };
    const download = async (attId: string) => {
        setProblem('');
        try {
            const f = await callBackend<{ name: string; data: string }>(`${API}/attachment`, { id, attId });
            downloadDataUrl(f.data, f.name);
        } catch (e) {
            setProblem(messageOf(e));
        }
    };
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
    const blocked = !data.lines.length || data.lines.some((l) => l.complete === false);

    const submit = () =>
        confirm.ask(
            {
                title: data.status === 'draft' ? `Submit ${id}` : `Resubmit ${id}`,
                message: (
                    <div className='space-y-2'>
                        <p>{`${data.lines.length} item${data.lines.length === 1 ? '' : 's'} will go to ${o?.approver.title || 'your manager'} for approval. You cannot change them afterwards unless they are returned to you.`}</p>
                        <p className='text-sm font-semibold'>Verify where each item will be charged</p>
                        <ul className='max-h-56 space-y-1 overflow-y-auto overscroll-contain text-xs'>
                            {data.lines.map((l) => <li key={l.no} className='rounded-lg border border-line px-2 py-1'><b>{l.no}.</b> {l.itemName || l.requirement} · cost center <b>{l.costCenterCode} {l.costCenterName}</b> · GL <b className='font-mono'>{l.glCode || '—'}</b> {l.glName}</li>)}
                        </ul>
                    </div>
                ),
                confirmLabel: 'Submit',
                acknowledge: 'No quotations or prices are included (procurement asks the suppliers for them), and I verified the cost center and GL account of every item.',
            },
            async () => {
                await callBackend(`${API}/submit`, { id, acknowledgeNoQuotes: true, postingVerified: true, posting: data.lines.map((l) => ({ key: String(l.no), costCenterId: l.costCenterId, glCode: l.glCode })) });
                setNotice('Submitted for approval.');
                reload();
            }
        );
    const discard = () =>
        confirm.ask({ title: `Discard draft ${id}`, message: 'The draft and its items are removed. The number stays on record as cancelled.', confirmLabel: 'Discard draft', tone: 'danger' }, async () => {
            await callBackend(`${API}/discard`, { id });
            navigate(BASE);
        });
    const removeItem = (l: Item) =>
        confirm.ask({ title: `Remove item ${l.no}`, message: `${l.requirement} and its files are removed from this requirement. Other items keep their numbers.`, confirmLabel: 'Remove', tone: 'danger' }, async () => {
            await callBackend(`${API}/item/remove`, { id, no: l.no });
            reload();
        });

    const buttons: Array<{ label: string; variant?: 'primary' | 'secondary' | 'danger'; run: () => void; show: boolean }> = [
        {
            label: 'Approve',
            show: c.approve,
            run: () => confirm.ask({ title: `Approve ${id}`, message: 'It goes to procurement, which asks the suppliers for quotations.', confirmLabel: 'Approve' }, act(`${API}/approve`, {}, 'Approved.')),
        },
        {
            label: 'Acknowledge',
            show: c.acknowledge && !data.toSource?.length,
            run: () => confirm.ask({ title: `Acknowledge ${id}`, message: 'You confirm that procurement has taken this requirement over.', confirmLabel: 'Acknowledge' }, act(`${API}/acknowledge`, {}, 'Acknowledged.')),
        },
        {
            label: 'Start quotation',
            show: !!data.toSource?.length,
            run: () => confirm.ask({ title: `Start a quotation for ${id}`, message: `${c.acknowledge ? 'You take it over for procurement. ' : ''}${data.toSource?.length} item(s) go into a new quotation.`, confirmLabel: 'Start quotation' }, async () => {
                if (c.acknowledge) await callBackend(`${API}/acknowledge`, { id, expectedVersion: data.version });
                const out = await callBackend<{ id: string }>('/api/org/procurement/quotes/create', { requirementId: id, lineNos: data.toSource });
                navigate(`organization_home/procurement_quotations/${out.id}`);
            }),
        },
        {
            label: 'Return to requester',
            variant: 'secondary',
            show: c.returnManager || c.returnDesk,
            run: () => confirm.ask({ title: `Return ${id} to the requester`, message: 'The requester corrects it and sends it to the manager again.', confirmLabel: 'Return', reason: { label: 'Reason', minLength: 10 } }, act(`${API}/return`, { to: 'user' }, 'Returned to the requester.')),
        },
        {
            label: 'Return to manager',
            variant: 'secondary',
            show: c.returnDesk,
            run: () => confirm.ask({ title: `Return ${id} to the manager`, message: 'The manager reviews and approves it again.', confirmLabel: 'Return', reason: { label: 'Reason', minLength: 10 } }, act(`${API}/return`, { to: 'manager' }, 'Returned to the manager.')),
        },
        {
            label: 'Reject',
            variant: 'danger',
            show: c.reject,
            run: () => confirm.ask({ title: `Reject ${id}`, message: 'The requirement is closed. The requester sees your reason.', confirmLabel: 'Reject', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, act(`${API}/reject`, {}, 'Rejected.')),
        },
        {
            label: 'Cancel requirement',
            variant: 'danger',
            show: c.cancel,
            run: () => confirm.ask({ title: `Cancel ${id}`, message: 'The requirement is withdrawn and cannot be reopened.', confirmLabel: 'Cancel requirement', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, act(`${API}/cancel`, {}, 'Cancelled.')),
        },
        { label: 'Discard draft', variant: 'danger', show: c.discard, run: discard },
    ].filter((b) => b.show) as typeof buttons;

    const docFiles = data.attachments.filter((a) => a.lineNo === null);
    const total = data.lines.reduce((sum, l) => sum + (l.budget ?? 0), 0);

    return (
        <Screen
            number
            title={data.id}
            corner={<SignedCopyButton kind='requirement' id={data.id} compact />}
            subtitle={data.title}
            onBack={() => navigate(BASE)}
            actions={
                <>
                    {c.edit ? (
                    <>
                        <Button variant='secondary' disabled={data.lines.length >= (o?.limits.lines ?? 50)} onClick={() => navigate(`${BASE}/${id}/item/new`)}>
                            <Plus className='mr-1 h-4 w-4' /> Item
                        </Button>
                        <Button disabled={blocked || !!o?.approver.problem || !!purpose} onClick={submit}>Submit</Button>
                    </>
                    ) : buttons[0] && !buttons[0].variant ? (
                        <Button onClick={buttons[0].run}>{buttons[0].label}</Button>
                    ) : null}
                </>
            }
        >
            {notice && <Alert tone='success'>{notice}</Alert>}
            {problem && <Alert tone='error'>{problem}</Alert>}
            {data.status !== 'draft' && <PurchaseStrip step={1} refId={data.id} />}
            {data.status === 'returned_user' && data.returnReason && <Alert tone='warn'>Returned: {data.returnReason}</Alert>}
            {data.fundsWarning && <Alert tone='warn'>Money at the last check: {data.fundsWarning}</Alert>}
            {data.glResolutionRequired && <Alert tone='warn'>GL assignment deferred under development override. Return to the requester to choose an approved GL account before procurement acknowledgement. No financial posting is permitted without valid GL assignment.</Alert>}
            {['approved', 'acknowledged', 'converted'].includes(data.status) && <BudgetLine id={data.id} />}
            {data.storesGate ? <Alert tone='info'>{data.storesGate}</Alert> : data.storesRelease?.status === 'released' ? <Alert tone='success'>Released by the stores ({data.storesRelease.byName}, {data.storesRelease.at.slice(0, 10)}){data.storesRelease.note ? `: ${data.storesRelease.note}` : ''}</Alert> : null}
            {c.edit && o?.approver.problem && <Alert tone='error'>{o.approver.problem}</Alert>}
            <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
                <div className='flex flex-wrap items-center gap-2'>
                    <Badge tone={tone(data.status)}>{data.statusLabel}</Badge>
                    <TestPurchase id={data.id} test={data.test} offer={data.testSwitch} onDone={reload} />
                    {data.waitingOn && data.status !== 'draft' && !data.orders.length && <span className='text-xs text-muted'>Waiting on {data.waitingOn}</span>}
                </div>
                {data.progress && !data.orders.length && (data.progressLink && data.trail?.quotations.length
                    ? <button type='button' onClick={() => navigate(`organization_home/${data.progressLink}`)} className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line px-3 text-left text-sm text-ink active:bg-page'><span className='min-w-0 flex-1 break-words py-1'><b>{data.progressLink.split('/')[1]}</b> {data.progress}</span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button>
                    : <p className='text-sm text-ink'>{data.progress}</p>)}
                {data.orders.map((p) => (
                    <button key={p.id} type='button' onClick={() => navigate(`organization_home/procurement_orders/${p.id}`)} className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line px-3 text-left active:bg-page'>
                        <span className='min-w-0 flex-1 py-1'><span className='block text-sm font-semibold text-ink'>{p.id}</span><span className='block break-words text-xs text-soft'>{p.state}{p.who ? `, with ${p.who}` : ''}</span></span>
                        <ChevronRight className='h-4 w-4 shrink-0 text-muted' />
                    </button>
                ))}
                {(data.status !== 'draft' || total > 0) && <p className='text-xs text-muted'>
                    {[data.status !== 'draft' && `Raised by ${data.requester}${data.submittedAt ? ` on ${fmtDate(data.submittedAt)}` : ''}`, data.status !== 'draft' && `Approver ${data.approverTitle || 'not set'}`, total > 0 && `Budget ${money(total, data.currency)}`].filter(Boolean).join(' · ')}
                </p>}
                {data.maintenance && (
                    <div className='space-y-1 rounded-xl bg-page p-3 text-xs text-soft'>
                        <p className='text-sm font-semibold text-ink'>
                            Maintenance {data.maintenance.woCode} · task {data.maintenance.taskId}
                        </p>
                        <p className='break-words'>
                            {[
                                data.maintenance.planningGroup && 'Planning group ' + data.maintenance.planningGroup,
                                data.maintenance.supplierCategory && 'Supplier category ' + data.maintenance.supplierCategory,
                                data.maintenance.preferredVendor && 'Preferred vendor ' + data.maintenance.preferredVendor.name + ' (' + data.maintenance.preferredVendor.id + ')',
                                data.maintenance.supplierOnboarding && 'Supplier onboarding requested',
                                data.maintenance.executionDate && 'Execute ' + data.maintenance.executionDate,
                            ]
                                .filter(Boolean)
                                .join(' · ') || data.maintenance.description}
                        </p>
                        {data.maintenance.attachments.length > 0 && (
                            <p className='flex flex-wrap gap-2'>
                                {data.maintenance.attachments.map((a, i) => (
                                    <a key={i} href={a.url} target='_blank' rel='noreferrer noopener' className='text-brandsoft underline'>
                                        {a.kind === 'drawing' ? 'Drawing' : 'Photo'} {i + 1}
                                    </a>
                                ))}
                            </p>
                        )}
                    </div>
                )}
                {c.edit && (
                    <div className='space-y-2 pt-1'>
                        <Field id='req-title' label='Title' value={title ?? data.title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
                        {title !== null && title.trim() !== data.title && (
                            <Button variant='secondary' disabled={title.trim().length < 3} onClick={() => void run(async () => { await callBackend(`${API}/header/save`, { id, title }); setTitle(null); }, 'Title saved.')}>
                                Save title
                            </Button>
                        )}
                    </div>
                )}
                {buttons.length > 0 && (
                    <div className='flex flex-wrap gap-2 pt-1'>
                        {buttons.map((b) => (
                            <Button key={b.label} variant={b.variant} onClick={b.run}>{b.label}</Button>
                        ))}
                    </div>
                )}
            </section>
            {purpose ? <>
                <ScopeFields id={id} form={purpose} options={o ?? { kinds: [], currency: '' }} onChange={setPurpose} onWbsNeeded={setWbsNeeded} locked={data.lines.length > 0} />
                <div className='flex gap-2'><Button disabled={scopeGaps(purpose, wbsNeeded).length > 0 || (!data.lines.length && elsewhere(purpose, o))} onClick={() => void run(async () => { await callBackend(`${API}/scope/save`, { id, ...purpose }); setPurpose(null); })}>Save</Button><Button variant='secondary' onClick={() => setPurpose(null)}>Cancel</Button></div>
            </> : data.scope && <ScopeSummary scope={data.scope} onChange={c.edit && (!data.lines.length || data.scope.type === 'asset' || data.scope.kind === 'project') ? () => setPurpose(formOf(data.scope)) : undefined} />}
            {data.lines.map((l) => (
                <ItemCard
                    key={l.no}
                    l={l}
                    currency={data.currency}
                    files={data.attachments.filter((a) => a.lineNo === l.no)}
                    onDownload={(attId) => void download(attId)}
                    onEdit={c.edit ? () => navigate(`${BASE}/${id}/item/${l.no}`) : undefined}
                    onRemove={c.edit ? () => removeItem(l) : undefined}
                />
            ))}
            {(docFiles.length > 0 || c.edit) && (
                <section className='space-y-1 rounded-2xl border border-line bg-panel p-3'>
                    <h2 className='text-sm font-semibold text-ink'>Attachments for the whole document</h2>
                    {c.edit && (
                        <label className='flex min-h-11 cursor-pointer items-center gap-2 text-sm text-soft'>
                            <Paperclip className='h-4 w-4' /> Add files (PDF, JPEG, PNG, up to {o?.limits.fileKb ?? 450} KB each)
                            <input
                                type='file'
                                multiple
                                accept='application/pdf,image/jpeg,image/png'
                                className='sr-only'
                                onChange={(e) => {
                                    const list = e.target.files;
                                    e.target.value = '';
                                    void run(() => uploadFiles(id, list, null));
                                }}
                            />
                        </label>
                    )}
                    {docFiles.map((a) => (
                        <div key={a.id} className='flex items-center gap-1'>
                            <button type='button' onClick={() => void download(a.id)} className='flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-sm text-brand'>
                                <Download className='h-4 w-4 shrink-0' /> <span className='truncate'>{a.name}</span> <span className='shrink-0 text-xs text-muted'>{Math.round(a.size / 1024)} KB</span>
                            </button>
                            {c.edit && (
                                <button type='button' aria-label={`Remove ${a.name}`} onClick={() => void run(() => callBackend(`${API}/attachment/remove`, { id, attId: a.id }))} className='flex h-11 w-11 shrink-0 items-center justify-center text-red-400'>
                                    <X className='h-4 w-4' />
                                </button>
                            )}
                        </div>
                    ))}
                </section>
            )}
            <section className='rounded-2xl border border-line bg-panel p-3'>
                <h2 className='mb-2 text-sm font-semibold text-ink'>History</h2>
                <ol className='space-y-3'>
                    {data.history.map((h, i) => (
                        <li key={i} className='flex gap-2 text-sm'>
                            <Check className='mt-0.5 h-4 w-4 shrink-0 text-brand' />
                            <span className='min-w-0'>
                                <span className='block text-ink'>{h.action[0].toUpperCase() + h.action.slice(1)} by {h.byName}</span>
                                <span className='block text-xs text-muted'>{fmtDate(h.at)}{h.note ? ` · ${h.note}` : ''}</span>
                            </span>
                        </li>
                    ))}
                </ol>
            </section>
            {confirm.sheet}
        </Screen>
    );
}

// ----- List -----

const COLUMNS: Array<Column<Row>> = [
    { key: 'id', label: 'Number', value: (r) => r.id, render: (r) => <span className='whitespace-nowrap text-sm font-bold tabular-nums text-ink'>{r.id}</span> },
    { key: 'title', label: 'Title', value: (r) => r.title },
    { key: 'status', label: 'Status', value: (r) => r.statusLabel, render: (r) => <Badge tone={tone(r.status)}>{r.statusLabel}</Badge> },
    { key: 'progress', label: 'Now', value: (r) => r.progress },
    { key: 'orders', label: 'Order', value: (r) => r.orders.map((p) => p.id).join(', ') },
    { key: 'waiting', label: 'Waiting on', value: (r) => r.waitingOn },
    { key: 'requester', label: 'Requester', value: (r) => r.requester },
    { key: 'summary', label: 'First item', value: (r) => r.summary },
    { key: 'project', label: 'Project', value: (r) => r.project, hidden: true },
    { key: 'lines', label: 'Items', type: 'number', value: (r) => r.lineCount },
    { key: 'kinds', label: 'Types', value: (r) => r.kinds.join(', ') },
    { key: 'urgency', label: 'Urgency', value: (r) => URGENCY_LABEL[r.urgency] ?? r.urgency, render: (r) => <Badge tone={urgencyTone(r.urgency)}>{URGENCY_LABEL[r.urgency] ?? r.urgency}</Badge> },
    { key: 'budget', label: 'Budget', type: 'number', value: (r) => r.budget },
    { key: 'needed', label: 'Needed by', type: 'date', value: (r) => r.neededBy },
    { key: 'submitted', label: 'Submitted', type: 'date', value: (r) => r.submittedAt.slice(0, 10) },
    { key: 'updated', label: 'Updated', type: 'date', value: (r) => r.updatedAt.slice(0, 10), hidden: true },
    { key: 'files', label: 'Files', type: 'number', value: (r) => r.attachments, hidden: true },
];

function List() {
    const options = useLoad(() => callBackend<Options>(`${API}/options`));
    const [view, setView] = useState('mine');
    const list = useLoad(() => callBackend<{ rows: Row[]; counts: Record<string, number> }>(`${API}/list`, { view }), [view]);
    const can = options.data?.can;
    const tabs = useMemo(() => {
        const counts = list.data?.counts ?? {};
        const all = [
            { value: 'mine', label: 'My requirements', show: true },
            { value: 'approvals', label: 'Approve or review', show: !!can?.approve },
            { value: 'approved', label: 'Approved by me', show: !!can?.approve },
            { value: 'desk', label: 'Procurement desk', show: !!can?.desk },
            { value: 'all', label: 'All my submissions', show: true },
            { value: 'org', label: 'Organization', show: !!can?.viewAll },
        ];
        return all.filter((t) => t.show).map((t) => ({ value: t.value, label: t.label, count: counts[t.value] }));
    }, [can, list.data]);
    return (
        <Screen
            title='Purchase requirements'
            onBack={() => navigate('organization_home')}
            actions={
                <Button onClick={() => navigate(`${BASE}/new`)}>
                    <Plus className='mr-1 h-4 w-4' /> New
                </Button>
            }
            toolbar={<Segmented label='Views' value={view} options={tabs} onChange={setView} />}
        >
            {options.data?.approver.problem && view === 'mine' && <Alert tone='warn'>{options.data.approver.problem}</Alert>}
            {list.error ? (
                <Alert tone='error'>{list.error}</Alert>
            ) : list.loading && !list.data ? (
                <Spinner />
            ) : (
                <RichTable
                    id={`prc.req.${view}`}
                    title='Purchase requirements'
                    columns={COLUMNS}
                    rows={list.data?.rows ?? []}
                    rowKey={(r) => r.id}
                    onRowClick={(r) => navigate(`${BASE}/${r.id}`)}
                    empty={view === 'approvals' ? 'Nothing is waiting for your approval or review.' : 'No purchase requirements here yet.'}
                    fileName={`purchase-requirements-${view}`}
                    height='h-[calc(100dvh-17rem)]'
                />
            )}
        </Screen>
    );
}

export default function PurchaseRequirements({ id, sub, no, view }: { id?: string; sub?: string; no?: string; view?: string }) {
    if (id === 'new') return <NewDraft />;
    if (id && REQ_ID.test(id)) {
        if (sub === 'item' && no && (no === 'new' || /^\d{1,4}$/.test(no))) return <ItemEditor key={`${id}-${no}`} id={id} no={no} view={view} />;
        return <Detail id={id} />;
    }
    return <List />;
}

