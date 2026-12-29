import { useState, type ReactNode } from 'react';
import CatalogueEntry from './CatalogueEntry';
import { MaterialFind } from './MaterialMaster';
import { Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { messageOf } from '../components/screen';
import { Section, money, todayIso } from './PoExtras';
import { GlPicker } from './PurchaseRequirements';

// What an approved investment buys: the items to plan, and what became of them, from requirement to payment.

type Kind = 'material' | 'service' | 'asset';
interface Cat { code: string; name: string; subcategories: Array<{ code: string; name: string }> }
interface Options { kinds: Array<{ kind: Kind; label: string; categories: Cat[] }>; units: Array<{ code: string; name: string; units: Array<{ code: string; label: string; symbol: string; materials?: boolean }> }>; currency: string }
export interface PlanLine { type: Kind; categoryCode: string; subcategoryCode: string; requirement: string; technical: string; quantity: string; uomCode: string; dateRequired: string; budget: string; glCode: string; glName: string; critical: boolean; materialId: string; materialName: string; /** The planned asset of the project this line buys. */ request: string; /** The scope and its detailed line in the phase plan. */ planItem?: string; planLine?: string; /** Only the part of this phase. */ planPhase?: string; itemCode: string; familyCode: string; attributes: Record<string, unknown>; /** The attributes the scope asks for. */ relevant?: string[]; /** Catalogue details still missing. */ entryGaps: string[]; wbs: string; phase: string }
export const blankLine = (type: Kind = 'asset'): PlanLine => ({ type, categoryCode: '', subcategoryCode: '', requirement: '', technical: '', quantity: '1', uomCode: '', dateRequired: '', budget: '', glCode: '', glName: '', critical: false, materialId: '', materialName: '', request: '', itemCode: '', familyCode: '', attributes: {}, entryGaps: [], wbs: '', phase: '' });
export const lineOf = (l: Record<string, unknown>): PlanLine => ({ ...blankLine(), ...Object.fromEntries(['type', 'categoryCode', 'subcategoryCode', 'requirement', 'technical', 'uomCode', 'dateRequired', 'glCode', 'glName', 'materialId', 'request', 'planItem', 'planLine', 'itemCode', 'familyCode'].map((k) => [k, String(l[k] ?? '')])), quantity: String(l.quantity ?? '1'), budget: String(l.budget ?? ''), materialName: String(l.materialName ?? l.itemName ?? ''), attributes: (l.attributes as Record<string, unknown>) ?? {}, ...(Array.isArray(l.relevant) ? { relevant: l.relevant.map(String) } : {}), entryGaps: Array.isArray(l.entryGaps) ? l.entryGaps.map(String) : [], wbs: String(l.wbs ?? ''), phase: String(l.phase ?? ''), critical: l.critical === true } as PlanLine);
const digits = (v: string) => v.replace(/[^\d.]/g, '');
export const lineGaps = (l: PlanLine) => [!l.categoryCode || !l.subcategoryCode ? 'category' : '', l.type === 'material' && !l.materialId ? 'the registered material' : '', l.requirement.trim().length < 3 ? 'what is needed' : '', l.type !== 'service' && (!(Number(l.quantity) > 0) || !l.uomCode) ? 'quantity and unit' : '', !l.dateRequired || l.dateRequired < todayIso() ? 'date' : '', !(Number(l.budget) > 0) ? 'budget' : '', !l.glCode ? 'GL account' : '', ...(l.request ? [] : l.entryGaps)].filter(Boolean);
/** The unit symbol is what the server keeps, so each line sends its unit code and urgency. */
export const linesOut = (lines: PlanLine[]) => lines.map((l) => ({ ...l, quantity: Number(l.quantity), budget: Number(l.budget), urgency: 'medium', source: l.type === 'material' ? 'master' : l.itemCode ? 'catalogue' : 'description' }));

export interface PlannedAsset { code: string; name: string; quantity: number; neededBy: string; purpose: string }
export function ItemsPlanner({ nodeId, lines, onChange, kinds, limit, planned, fixed, extra }: { nodeId: string; lines: PlanLine[]; onChange: (l: PlanLine[]) => void; kinds: Kind[]; limit?: number; planned?: PlannedAsset[]; /** The kind and category set for the whole item. */ fixed?: { type: Kind; categoryCode: string }; extra?: (l: PlanLine, put: (p: Partial<PlanLine>) => void) => ReactNode }) {
    const { data, error } = useLoad(() => callBackend<Options>('/api/org/procurement/req/options'), []);
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!data) return <Spinner />;
    const word = fixed ? 'Line' : 'Item', noEntry = { itemCode: '', familyCode: '', attributes: {}, relevant: undefined, entryGaps: [] as string[] };
    const put = (i: number, p: Partial<PlanLine>) => onChange(lines.map((l, k) => (k === i ? { ...l, ...p } : l))), total = lines.reduce((s, l) => s + (Number(l.budget) || 0), 0), units = data.units.flatMap((g) => g.units).filter((u) => u.materials !== false);
    return (
        <div className='space-y-3'>
            {lines.map((l, i) => { const cats = data.kinds.find((k) => k.kind === l.type)?.categories ?? [], subs = cats.find((c) => c.code === l.categoryCode)?.subcategories ?? []; return (
                <Section key={i} title={`${word} ${i + 1}`} right={<button type='button' aria-label={`Remove ${word.toLowerCase()} ${i + 1}`} className='flex h-11 w-11 items-center justify-center text-muted' onClick={() => onChange(lines.filter((_, k) => k !== i))}><Trash2 className='h-4 w-4' /></button>}>
                    <div className='grid gap-3 sm:grid-cols-3'>
                        {!fixed && <><SelectField label='Kind *' value={l.type} onChange={(e) => put(i, { type: e.target.value as Kind, categoryCode: '', subcategoryCode: '', materialId: '', materialName: '', ...noEntry })}>{kinds.map((k) => <option key={k} value={k}>{k === 'asset' ? 'Asset' : k === 'service' ? 'Service or works' : 'Material'}</option>)}</SelectField>
                        <SelectField label='Category *' value={l.categoryCode} onChange={(e) => put(i, { categoryCode: e.target.value, subcategoryCode: '', materialId: '', materialName: '', ...noEntry })}><option value=''>Choose</option>{cats.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</SelectField></>}
                        <SelectField label='Subcategory *' value={l.subcategoryCode} disabled={!l.categoryCode} onChange={(e) => put(i, { subcategoryCode: e.target.value, materialId: '', materialName: '', ...noEntry })}><option value=''>Choose</option>{subs.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</SelectField>
                    </div>
                    {!cats.length && <Alert tone='warn'>Your organization has adopted no {l.type} categories yet (Procurement setup).</Alert>}
                    {l.type === 'material' && l.categoryCode && <><MaterialFind categoryCode={l.categoryCode} subcategoryCode={l.subcategoryCode} onPick={(m) => put(i, { materialId: m.code, materialName: m.name, subcategoryCode: m.subcategoryCode || l.subcategoryCode, requirement: l.requirement || m.name, uomCode: m.uomCode || l.uomCode })} />{l.materialId && <p className='text-sm font-semibold text-ink'>{l.materialName || l.materialId}</p>}</>}
                    {l.type === 'asset' && planned && <SelectField label='Planned asset *' value={l.request} hint={planned.length ? undefined : 'Choose the planned assets of this item first.'} onChange={(e) => { const a = planned.find((x) => x.code === e.target.value); put(i, a ? { request: a.code, requirement: a.name, quantity: String(a.quantity), dateRequired: l.dateRequired || a.neededBy, technical: l.technical || a.purpose } : { request: '' }); }}><option value=''>Choose</option>{planned.map((a) => <option key={a.code} value={a.code}>{a.quantity} × {a.name}</option>)}</SelectField>}
                    {l.type !== 'material' && <CatalogueEntry kind={l.type} categoryCode={l.categoryCode} subcategoryCode={l.subcategoryCode} value={{ itemCode: l.itemCode, familyCode: l.familyCode, attributes: l.attributes, relevant: l.relevant, missing: l.entryGaps }} onChange={(v, name) => put(i, { itemCode: v.itemCode, familyCode: v.familyCode, attributes: v.attributes, relevant: v.relevant, entryGaps: v.missing, ...(name && !l.requirement ? { requirement: name } : {}) })} />}
                    {extra?.(l, (p) => put(i, p))}
                    <Field label='What is needed *' value={l.requirement} maxLength={300} onChange={(e) => put(i, { requirement: e.target.value })} />
                    <TextArea label='Technical specification' rows={3} maxLength={2000} value={l.technical} onChange={(e) => put(i, { technical: e.target.value })} />
                    <div className='grid grid-cols-2 gap-3'>
                        {l.type !== 'service' && <><Field label='Quantity *' inputMode='decimal' value={l.quantity} onChange={(e) => put(i, { quantity: digits(e.target.value) })} /><SelectField label='Unit *' value={l.uomCode} onChange={(e) => put(i, { uomCode: e.target.value })}><option value=''>Choose</option>{units.map((u) => <option key={u.code} value={u.code}>{u.label}</option>)}</SelectField></>}
                        <Field label={`Budget (${data.currency}) *`} inputMode='decimal' value={l.budget} onChange={(e) => put(i, { budget: digits(e.target.value) })} />
                        <Field label='Needed by *' type='date' min={todayIso()} value={l.dateRequired} onChange={(e) => put(i, { dateRequired: e.target.value })} />
                    </div>
                    <GlPicker costCenterId={nodeId} categoryCode={l.categoryCode} type={l.type} code={l.glCode} name={l.glName} onChange={(glCode, glName) => put(i, { glCode, glName })} />
                    {l.type === 'asset' && <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='Critical asset' checked={l.critical} onChange={(critical) => put(i, { critical })} /><span>Critical: safety, quality or production stops without it</span></div>}
                    {lineGaps(l).length > 0 && <p className='text-xs text-soft'>Still needed: {lineGaps(l).join(', ')}</p>}
                </Section>
            ); })}
            <div className='flex items-center justify-between gap-3'><Button variant='secondary' disabled={lines.length >= 40} onClick={() => onChange([...lines, fixed ? { ...blankLine(fixed.type), categoryCode: fixed.categoryCode } : blankLine(kinds[0])])}><Plus className='h-4 w-4' /> {word}</Button><p className={`text-sm ${limit && total > limit ? 'font-semibold text-red-400' : 'text-ink'}`}>{money(total, data.currency)}{limit ? ` of ${money(limit, data.currency)}` : ''}</p></div>
        </div>
    );
}

export interface Bought {
    requirements: Array<{ id: string; title: string; status: string; wbs: string; budget: number; ordered: boolean }>; quotations: Array<{ id: string; status: string; suppliers: number; offers: number; recommended: string }>;
    orders: Array<{ id: string; status: string; vendorName: string; committed: number; received: number; invoiced: number; paid: boolean }>; committed: number; received: number; invoiced: number; planned: number; receipts: number; registered: number;
}
const Go = ({ to, children }: { to: string; children: string }) => <button type='button' className='min-h-11 text-left font-mono text-xs text-brand' onClick={() => navigate(to)}>{children}</button>;
/** Read from the purchasing records themselves; nothing here is typed. */
export function PurchasesView({ b, currency }: { b: Bought; currency: string }) {
    const bar: Array<[string, number]> = [['Planned', b.planned], ['Ordered', b.committed], ['Received', b.received], ['Invoiced', b.invoiced]];
    return (
        <div className='space-y-3'>
            <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>{bar.map(([k, n]) => <div key={k} className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>{k}</p><p className='break-words text-sm font-semibold text-ink'>{money(n, currency)}</p></div>)}</div>
            {!b.requirements.length && <p className='text-sm text-muted'>Nothing was sent to Procurement yet.</p>}
            {b.requirements.length > 0 && <Section title='Requirements'><ul className='divide-y divide-line'>{b.requirements.map((r) => <li key={r.id} className='flex flex-wrap items-center justify-between gap-x-3 py-1'><Go to={`organization_home/purchase_requirements/${r.id}`}>{r.id}</Go><span className='min-w-0 flex-1 text-sm text-ink'>{r.title}{r.wbs ? ` (${r.wbs})` : ''}</span><Badge tone={r.ordered ? 'brand' : 'muted'}>{r.ordered ? 'Ordered' : r.status}</Badge></li>)}</ul></Section>}
            {b.quotations.length > 0 && <Section title='Quotations and tenders'><ul className='divide-y divide-line'>{b.quotations.map((q) => <li key={q.id} className='flex flex-wrap items-center justify-between gap-x-3 py-1'><Go to={`organization_home/procurement_quotations/${q.id}`}>{q.id}</Go><span className='min-w-0 flex-1 text-sm text-soft'>{q.offers} offer(s) from {q.suppliers} supplier(s){q.recommended ? `, ${q.recommended} recommended` : ''}</span><Badge tone={q.recommended ? 'brand' : 'muted'}>{q.status}</Badge></li>)}</ul></Section>}
            {b.orders.length > 0 && <Section title='Orders'><ul className='divide-y divide-line'>{b.orders.map((x) => <li key={x.id} className='flex flex-wrap items-center justify-between gap-x-3 py-1'><Go to={`organization_home/procurement_orders/${x.id}`}>{x.id}</Go><span className='min-w-0 flex-1 text-sm text-soft'>{x.vendorName}, {money(x.committed, currency)}</span><Badge tone={x.paid ? 'brand' : 'muted'}>{x.paid ? 'Paid' : x.status}</Badge></li>)}</ul></Section>}
            {b.receipts > 0 && <Section title='Assets received'><p className='text-sm text-ink'>{b.registered} of {b.receipts} have an asset record.</p><Button variant='secondary' onClick={() => navigate('organization_home/asset_received')}>Open assets received</Button></Section>}
        </div>
    );
}
