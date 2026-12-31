import { useState, type ReactNode } from 'react';
import { FileText, Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, Field, SelectField, TextArea } from '../../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { Segmented, messageOf, useConfirm } from '../../components/screen';
import Sheet from '../../components/Sheet';
import { FilePick, Section, todayIso } from '../PoExtras';
import { money } from './moneyView';
import { money as exact } from '../PoExtras';
import type { Upload } from '../fileTools';
import { ItemsPlanner, blankLine, lineGaps, lineOf, linesOut, type PlanLine } from '../InvestmentBuying';
import { DEFAULT_RFP } from '../../shared/rfp';
import { GROUPS, PACKAGE_STATUS, byPhase, lotGaps, readLot, scopeElsewhere, scopeLeft, sharesOf, type Share, type Lot, type PackageStatus, type ScopeItem, type SpecRow } from '../../shared/projectIdeas';
import { useProjectHistory } from './ProjectHistory';

// The complete scope of the project: planned assets, lots with their specification and proposal draft, then technical review,
// the sponsor, and one requirement in Procurement for each lot.

const call = <T,>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/org/prj/${path}`, body);
export interface Asset { id: string; code: string; projectId: string; projectName: string; name: string; quantity: number; purpose: string; categoryCode: string; categoryName: string; nodeName: string; neededBy: string; status: 'requested' | 'returned' | 'planned' | 'cancelled'; returnReason: string; tags: string[]; added: SpecRow[]; notes: string; byName: string; plannedByName: string; spec: SpecRow[]; test: boolean }
interface FileMeta { id: string; lot: number; name: string; size: number }
interface Pack { method: string; rfp: Lot['rfp'] | null; id: string; title: string; status: PackageStatus; statusLabel: string; lots: Lot[]; gaps: Record<string, string[]>; notNeeded: Record<string, string>; left: string[]; files: FileMeta[]; total: number; returnReason: string; technical: { byName: string; note: string } | null; released: { byName: string; contingency: number } | null; history: Array<{ at: string; byName: string; action: string; note: string }>; turn: 'technical' | 'sponsor' | null; why: string; override: boolean; edit: boolean }
interface Data { packages: Pack[]; requests: Asset[]; scope: ScopeItem[]; available: number; contingencyLeft: number; currency: string; nodeId: string; wbs: Array<{ code: string; name: string; budget: number; scope: string }>; phases: Array<{ id: string; name: string; status: string; start: string; end: string; milestones: Array<{ wbs: string; name: string; left: number }> }>; planItems: Array<{ id: string; line: string; scopeName: string; scopeCode: string; code: string; phase: string; wbs: string; shares: Share[]; planPhase?: string; kind: 'asset' | 'material' | 'service'; category: string; subcategory: string; name: string; note: string; qty: number; uom: string; budget: number; needed: string; familyCode: string; itemCode: string; materialId: string; materialName: string; attributes: Record<string, unknown>; relevant?: string[]; entryGaps: string[] }>; planNeeded: boolean; forms: Array<{ code: string; label: string }>; methods: Array<{ code: string; label: string }>; can: { write: boolean; plan: boolean }; astOn: boolean; test: boolean }

export function download(f: { name: string; data: string }) { const a = document.createElement('a'); a.href = f.data; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); }
const lotCount = (n: number) => `${n} item${n === 1 ? '' : 's'}`;
/** The phases and milestones that pay an item or a line, in words. */
const phaseText = (d: Data, list: Share[]) => list.map((s) => { const f = d.phases.find((x) => x.id === s.phase), m = f?.milestones.find((x) => x.wbs === s.wbs); return `${f?.name ?? 'No phase'}${m ? ` · ${m.name}` : ''}${s.pct < 100 ? ` ${Math.round(s.pct * 100) / 100}%` : ''}`; }).join(', ');
/** What each milestone pays of an item, over all its lines. */
const payers = (l: Lot): Share[] => { const list = byPhase(l.lines, (x) => Number(x.budget) || 0), all = list.reduce((s, q) => s + q.amount, 0); return list.map((q) => ({ wbs: q.wbs, phase: q.phase, pct: all > 0 ? Math.round((q.amount / all) * 10000) / 100 : 0 })); };
/** One choice of a phase and one of its milestones. */
function PhasePick({ d, label, value, onChange }: { d: Data; label: string; value: { wbs: string; phase: string }; onChange: (v: { wbs: string; phase: string }) => void }) {
    return <SelectField label={label} value={value.wbs ? `${value.phase}|${value.wbs}` : ''} onChange={(e) => { const [phase, wbs] = e.target.value.split('|'); onChange({ phase: wbs ? phase : '', wbs: wbs ?? '' }); }}><option value=''>Choose</option>
        {d.phases.length ? d.phases.map((f) => <optgroup key={f.id} label={`${f.name}${f.status === 'closed' ? ' (closed)' : ''}`}>{f.milestones.map((m) => <option key={m.wbs} value={`${f.id}|${m.wbs}`}>{m.name} ({money(m.left, d.currency)} left)</option>)}</optgroup>) : d.wbs.map((w) => <option key={w.code} value={`|${w.code}`}>{w.name}</option>)}</SelectField>;
}
export const SpecTable = ({ rows }: { rows: SpecRow[] }) => <dl className='divide-y divide-line text-sm'>{rows.map((x, i) => <div key={i} className='flex justify-between gap-3 py-1.5'><dt className='text-soft'>{x.name}</dt><dd className='text-right font-semibold text-ink'>{x.value}{x.unit ? ` ${x.unit}` : ''}</dd></div>)}</dl>;
export function SpecEditor({ rows, onChange }: { rows: SpecRow[]; onChange: (r: SpecRow[]) => void }) {
    const put = (i: number, p: Partial<SpecRow>) => onChange(rows.map((x, k) => (k === i ? { ...x, ...p } : x)));
    return <div className='space-y-2'>
        {rows.map((x, i) => <div key={i} className='space-y-2 rounded-xl border border-line p-2'><div className='flex items-end gap-2'><Field className='min-w-0 flex-1' label='What' placeholder='Capacity' value={x.name} maxLength={120} onChange={(e) => put(i, { name: e.target.value })} /><button type='button' aria-label={`Remove row ${i + 1}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => onChange(rows.filter((_, k) => k !== i))}><Trash2 className='h-4 w-4' /></button></div><div className='grid grid-cols-[1fr_7rem] gap-2'><Field label='Must be' placeholder='at least 1,000' value={x.value} maxLength={300} onChange={(e) => put(i, { value: e.target.value })} /><Field label='Unit' value={x.unit} maxLength={30} onChange={(e) => put(i, { unit: e.target.value })} /></div></div>)}
        {rows.length < 80 && <Button variant='secondary' onClick={() => onChange([...rows, { name: '', value: '', unit: '' }])}><Plus className='h-4 w-4' /> Specification</Button>}
    </div>;
}

export default function ScopePackages({ projectId, onChanged, onScope }: { projectId: string; onChanged: () => void; /** Opens a scope of the plan. */ onScope: (scope: string) => void }) {
    const { data: d, error, reload } = useLoad(() => call<Data>('packages/get', { id: projectId }), [projectId]), [open, setOpen] = useState<string | 'new' | ''>(''), [asking, setAsking] = useState<Asset | 'new' | null>(null), [notice, setNotice] = useState('');
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!d) return <Spinner />;
    const scopes = [...new Map(d.planItems.map((i) => [i.id, i])).values()];
    const done = (m: string) => { setNotice(m); setAsking(null); reload(); onChanged(); };
    if (open === 'new') return <Editor d={d} projectId={projectId} onClose={(id) => { if (id) { setOpen(id); done('Saved.'); } else setOpen(''); }} />;
    const k = d.packages.find((x) => x.id === open);
    if (k) return <PackPage key={k.id} d={d} k={k} projectId={projectId} notice={notice} onBack={() => { setOpen(''); setNotice(''); }} onDone={done} />;
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <div className='grid grid-cols-2 gap-2'>{[['Still free', d.available], ['Contingency left', d.contingencyLeft]].map(([l, v]) => <div key={l} className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>{l}</p><p className='break-words text-sm font-semibold text-ink'>{money(v as number, d.currency)}</p></div>)}</div>
            {d.astOn && <Section title='1. Assets the project needs' right={d.can.write ? <Button variant='secondary' onClick={() => setAsking('new')}><Plus className='h-4 w-4' /> Asset</Button> : undefined}>
                {!d.requests.length && <p className='text-sm text-soft'>None yet. The asset team plans each one with its technical specification.</p>}
                <ul className='divide-y divide-line'>{d.requests.map((a) => <li key={a.id}><button type='button' className='flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left' onClick={() => setAsking(a)}><span className='min-w-0'><span className='block text-sm font-semibold text-ink'>{a.quantity} × {a.name}</span><span className='block text-xs text-muted'>{a.tags.join(', ') || a.categoryName}</span></span><AssetStatus s={a.status} /></button></li>)}</ul>
            </Section>}
            {scopes.length > 0 && <Section title='2. Request for proposal, one for each scope'><ul className='divide-y divide-line'>{scopes.map((i) => <li key={i.id}><button type='button' className='flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left text-sm' onClick={() => onScope(i.id)}><span className='min-w-0 break-words font-semibold text-ink'>{i.scopeName}</span><span className='shrink-0 text-xs text-muted'>{money(d.planItems.filter((x) => x.id === i.id).reduce((t, x) => t + x.budget, 0), d.currency)}</span></button></li>)}</ul></Section>}
            {(d.packages.length > 0 || !d.phases.length) && <Section title={scopes.length ? '3. Earlier requests' : '2. Request for proposal'} right={d.can.write && !d.phases.length ? <Button onClick={() => setOpen('new')}><Plus className='h-4 w-4' /> Request</Button> : undefined}>
                {!d.packages.length && <p className='text-sm text-soft'>None yet. One request holds every item, and goes to Procurement as one process. Each item gets its own order.</p>}
                <ul className='divide-y divide-line'>{d.packages.map((x) => <li key={x.id}><button type='button' className='flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left' onClick={() => { setNotice(''); setOpen(x.id); }}><span className='min-w-0'><span className='block text-sm font-semibold text-ink'>{x.title}</span><span className='block text-xs text-muted'>{lotCount(x.lots.length)}, {money(x.total, d.currency)}</span></span><Badge tone={PACKAGE_STATUS[x.status][1]}>{x.turn ? 'Waits for you' : x.statusLabel}</Badge></button></li>)}</ul>
            </Section>}
            {asking && <AssetSheet a={asking === 'new' ? null : asking} projectId={projectId} write={d.can.write} onClose={() => setAsking(null)} onDone={done} />}
        </div>
    );
}
export const AssetStatus = ({ s }: { s: Asset['status'] }) => <Badge tone={s === 'planned' ? 'brand' : s === 'returned' ? 'danger' : s === 'cancelled' ? 'muted' : 'warn'}>{s === 'planned' ? 'Planned' : s === 'returned' ? 'Returned' : s === 'cancelled' ? 'Cancelled' : 'With the asset team'}</Badge>;

function AssetSheet({ a, projectId, write, onClose, onDone }: { a: Asset | null; projectId: string; write: boolean; onClose: () => void; onDone: (m: string) => void }) {
    const cats = useLoad(() => call<{ categories: Array<{ code: string; name: string }> }>('assets/categories', {}), []), [f, setF] = useState({ name: a?.name ?? '', quantity: String(a?.quantity ?? 1), categoryCode: a?.categoryCode ?? '', purpose: a?.purpose ?? '', neededBy: a?.neededBy ?? '' }), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const edit = write && (!a || ['requested', 'returned'].includes(a.status)), ok = f.name.trim().length >= 3 && Number(f.quantity) >= 1 && f.categoryCode && f.purpose.trim().length >= 20 && f.neededBy >= todayIso();
    const save = async () => { setBusy(true); setProblem(''); try { await call('assets/request', { projectId, id: a?.id ?? '', ...f, quantity: Number(f.quantity) }); onDone('The asset team plans it now.'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    return (
        <Sheet title={a ? `${a.code} ${a.name}` : 'Asset the project needs'} onClose={onClose} footer={edit ? <Button className='flex-1' busy={busy} disabled={!ok} onClick={() => void save()}>Send to the asset team</Button> : undefined}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            {a?.returnReason && <Alert tone='warn'>Returned: {a.returnReason}</Alert>}
            {edit ? <>
                <Field label='Asset *' value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} />
                <SelectField label='Kind *' value={f.categoryCode} onChange={(e) => setF({ ...f, categoryCode: e.target.value })}><option value=''>Choose</option>{(cats.data?.categories ?? []).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</SelectField>
                <TextArea label='What must it do? *' rows={3} value={f.purpose} maxLength={1000} hint='At least 20 characters' onChange={(e) => setF({ ...f, purpose: e.target.value })} />
                <div className='grid grid-cols-2 gap-3'><Field label='How many? *' inputMode='numeric' value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value.replace(/\D/g, '') })} /><Field label='Needed by *' type='date' min={todayIso()} value={f.neededBy} onChange={(e) => setF({ ...f, neededBy: e.target.value })} /></div>
            </> : a && <>
                <p className='text-sm text-ink'>{a.purpose}</p><p className='text-sm text-soft'>{a.nodeName}. Needed by {a.neededBy}.</p>
                {a.spec.length > 0 && <SpecTable rows={a.spec} />}{a.notes && <p className='whitespace-pre-line text-sm text-ink'>{a.notes}</p>}
                {a.tags.map((t) => <button key={t} type='button' className='block min-h-11 font-mono text-sm text-brand' onClick={() => navigate(`organization_home/assets/${t}`)}>{t}</button>)}
            </>}
        </Sheet>
    );
}

// ----- One package -----

function PackPage({ d, k, projectId, notice, onBack, onDone }: { d: Data; k: Pack; projectId: string; notice: string; onBack: () => void; onDone: (m: string) => void }) {
    const [edit, setEdit] = useState(false), confirm = useConfirm(), [problem, setProblem] = useState(''), [lot, setLot] = useState<number | null>(null);
    useProjectHistory(`${k.id} · ${k.title}`, k.history, 2);
    if (edit) return <Editor d={d} k={k} projectId={projectId} onClose={(id) => { setEdit(false); if (id) onDone('Saved.'); }} />;
    const act = (action: string, body: Record<string, unknown> = {}) => call<{ problems?: string[]; sent?: string[] }>('packages/act', { id: k.id, action, ...body }), over = Math.max(0, Math.round((k.total - d.available) * 100) / 100), missing = [...k.lots.flatMap((l) => (k.gaps[l.no] ?? []).map((g) => `${l.name || `Item ${l.no}`}: ${g}`)), ...(k.left.length ? [`In an item, or not needed: ${k.left.map((c) => d.scope.find((s) => s.code === c)?.label).join(', ')}`] : [])];
    const send = async (body: Record<string, unknown>) => { const x = await act('release', body); onDone(x.problems?.length ? `Not everything was sent. ${x.problems.join(' ')}` : 'The request is with Procurement.'); };
    const back = <Button variant='secondary' onClick={() => confirm.ask({ title: 'Return', message: k.title, confirmLabel: 'Return', reason: { label: 'What must change?', minLength: 10, placeholder: '' } }, async (note) => { await act('return', { note }); onDone('Returned to the project team.'); })}>Return</Button>;
    const show = (l: number) => void call<{ name: string; data: string }>('packages/preview', { id: k.id, lot: l }).then(download).catch((e) => setProblem(messageOf(e)));
    const L = k.lots.find((l) => l.no === lot);
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}{problem && <Alert tone='error'>{problem}</Alert>}
            {k.returnReason && <Alert tone='warn'>{k.status === 'cancelled' ? 'Cancelled' : 'Returned'}: {k.returnReason}</Alert>}
            <Section title={k.title} right={<Badge tone={PACKAGE_STATUS[k.status][1]}>{k.statusLabel}</Badge>}>
                <p className='text-sm text-ink'>{money(k.total, d.currency)} in {lotCount(k.lots.length)}. {k.why && <span className='text-soft'>{k.why}</span>}</p>
                {k.status !== 'released' && over > 0 && <Alert tone='warn'>{over > d.contingencyLeft ? `${money(over - d.contingencyLeft, d.currency)} over the budget and its contingency. It can go on, but the purchase order waits until a change request brings the money.` : `${money(over, d.currency)} over the free budget. The sponsor can release it from contingency.`}</Alert>}
                {k.edit && missing.length > 0 && <div className='text-sm text-soft'><p>Still needed:</p><ul className='list-disc pl-5'>{missing.map((m) => <li key={m}>{m}</li>)}</ul></div>}
                <div className='flex flex-wrap gap-2'>
                    {k.edit && <Button className='flex-1' variant={missing.length ? 'primary' : 'secondary'} onClick={() => setEdit(true)}>Change the items</Button>}
                    {k.edit && !missing.length && <Button className='flex-1' onClick={() => confirm.ask({ title: 'Send for technical review', message: `${lotCount(k.lots.length)}, ${exact(k.total, d.currency)}.`, confirmLabel: 'Send', acknowledge: 'The scope, the specifications and the budgets are complete.' }, async () => { await act('submit', { confirm: true }); onDone('Sent for technical review.'); })}>Send for review</Button>}
                    {k.turn === 'technical' && <><Button className='flex-1' onClick={() => confirm.ask({ title: 'Pass the technical review', message: k.title, confirmLabel: 'Pass', acknowledge: 'I checked the specifications and the proposal drafts.', reason: { label: 'Your conclusion', minLength: 10, placeholder: '' } }, async (note) => { await act('technical_ok', { note, confirm: true }); onDone('The sponsor releases it next.'); })}>Pass the review</Button>{back}</>}
                    {k.turn === 'sponsor' && <><Button className='flex-1' onClick={() => (k.status === 'releasing' ? void send({}).catch((e) => setProblem(messageOf(e))) : confirm.ask({ title: 'Release to Procurement', message: over > 0 ? `This releases ${exact(Math.min(over, d.contingencyLeft), d.currency)} of the approved contingency.${over > d.contingencyLeft ? ` ${exact(over - d.contingencyLeft, d.currency)} is still missing, and the purchase order waits for it.` : ''}` : 'MEMS raises one requirement for one request for proposal. Each item gets its own order. No second money approval is needed.', confirmLabel: 'Release', acknowledge: over > 0 ? 'The scope is complete and I release this contingency.' : 'The scope is complete and Procurement may start.' }, () => send({ confirm: true, contingency: over > 0 })))}>{k.status === 'releasing' ? 'Send again' : 'Release to Procurement'}</Button>{k.status === 'sponsor_review' && back}</>}
                </div>
                {k.override && <p className='text-xs text-soft'>You take this step alone because this is a test. It is recorded.</p>}
            </Section>
            {k.lots.map((l) => <Section key={l.no} title={`Item ${l.no}. ${l.name || 'No name yet'}`} right={<button type='button' aria-label={`Document of item ${l.no}`} className='flex min-h-11 items-center gap-1 text-xs text-brand' onClick={() => show(l.no)}><FileText className='h-4 w-4' /> PDF</button>}>
                <p className='text-sm text-ink'>{l.kind === 'service' ? 'Service' : l.kind === 'material' ? 'Material' : 'Asset'}, {l.lines.length} line(s). {phaseText(d, l.alloc === 'line' || l.alloc === 'scope' ? payers(l) : sharesOf(l, {}))}</p>
                <p className='text-sm text-soft'>{l.covers.map((c) => d.scope.find((s) => s.code === c)?.label).join(', ')}{l.turnkey ? ' (turnkey)' : ''}</p>
                <p className='flex justify-between gap-3 text-sm text-ink'><span>{money(l.lines.reduce((s, x) => s + (Number(x.budget) || 0), 0), d.currency)}</span>{l.requirementId ? <button type='button' className='min-h-11 font-mono text-brand' onClick={() => navigate(`organization_home/purchase_requirements/${l.requirementId}`)}>{l.requirementId}</button> : l.rfp.full ? <Badge>Full proposal</Badge> : null}</p>
                {l.problem && <Alert tone='warn'>{l.problem}</Alert>}
                <Files k={k} lot={l.no} onDone={onDone} onProblem={setProblem} />
                <button type='button' className='min-h-11 text-sm text-brand' onClick={() => setLot(l.no)}>Read the item</button>
            </Section>)}
            {Object.keys(k.notNeeded).length > 0 && <Section title='Not needed'><ul className='divide-y divide-line text-sm'>{Object.entries(k.notNeeded).map(([c, why]) => <li key={c} className='py-1.5'><span className='text-ink'>{d.scope.find((s) => s.code === c)?.label}</span><span className='block text-soft'>{why}</span></li>)}</ul></Section>}
            {k.technical && <Section title={`Technical review, ${k.technical.byName}`}><p className='text-sm text-ink'>{k.technical.note}</p></Section>}
            <div className='flex flex-wrap gap-2'><Button variant='secondary' onClick={onBack}>Back to the scope</Button>
                {['technical_review', 'sponsor_review'].includes(k.status) && d.can.write && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Take it back', message: 'The review starts again after you send it.', confirmLabel: 'Take it back' }, async () => { await act('take_back'); onDone('You can change it again.'); })}>Take it back</Button>}
                {k.edit && <Button variant='danger' onClick={() => confirm.ask({ title: 'Cancel the package', message: k.title, confirmLabel: 'Cancel it', tone: 'danger', reason: { label: 'Reason', minLength: 10, placeholder: '' } }, async (note) => { await act('cancel', { note }); onDone('Cancelled.'); })}>Cancel the package</Button>}</div>
            {L && <Sheet title={`Item ${L.no}. ${L.name}`} onClose={() => setLot(null)}><Read l={L} d={d} /></Sheet>}
            {confirm.sheet}
        </div>
    );
}
const T = ({ label, children }: { label: string; children?: ReactNode }) => (children ? <div><p className='text-xs text-muted'>{label}</p><div className='whitespace-pre-line break-words text-sm text-ink'>{children}</div></div> : null);
function Read({ l, d }: { l: Lot; d: Data }) {
    return <><T label='Scope of work'>{l.scope}</T><T label='Not included'>{l.exclusions}</T>{l.requests.map((c) => { const a = d.requests.find((x) => x.code === c); return a ? <T key={c} label={`${a.quantity} × ${a.name}`}><SpecTable rows={a.spec} />{a.notes}</T> : null; })}{l.spec.length > 0 && <T label='Technical specification'><SpecTable rows={l.spec} /></T>}<T label='Standards and codes'>{l.standards}</T><T label='Tests and acceptance'>{l.tests}</T><T label='Delivery and logistics'>{l.delivery}</T><T label='Documents to hand over'>{l.documents}</T><T label='Training'>{l.training}</T><T label='Warranty and support'>{l.warranty}</T>
        <T label='Contract'>{`${d.forms.find((x) => x.code === l.form)?.label ?? ''}, ${d.methods.find((x) => x.code === l.method)?.label ?? ''}, complete by ${l.completion}`}</T>{l.rfp.full && <><T label='A supplier must prove'>{l.rfp.qualification}</T><T label='The proposal must contain'>{l.rfp.submit}</T><T label='Commercial terms'>{l.rfp.terms}</T><T label='Scoring'>{l.rfp.criteria.map((c) => `${c.label}, ${c.weight}%`).join('\n')}</T></>}
        <T label='Line items'>{l.lines.map((x, i) => <div key={i} className='py-1'><p>{`${String(x.quantity)} ${String(x.unit ?? '')} ${String(x.requirement)}, ${money(Number(x.budget), d.currency)}`}</p><p className='text-soft'>{phaseText(d, sharesOf(l, x))}</p><SpecTable rows={(x.attributeView as SpecRow[] | undefined) ?? []} /></div>)}</T></>;
}
function Files({ k, lot, onDone, onProblem }: { k: Pack; lot: number; onDone: (m: string) => void; onProblem: (m: string) => void }) {
    const files = k.files.filter((f) => f.lot === lot), [busy, setBusy] = useState(false);
    const go = async (body: Record<string, unknown>, m: string) => { setBusy(true); try { await call('packages/file', { id: k.id, ...body }); onDone(m); } catch (e) { onProblem(messageOf(e)); } finally { setBusy(false); } };
    if (!files.length && !k.edit) return null;
    return <div className='space-y-1'>{files.map((f) => <div key={f.id} className='flex items-center justify-between gap-2'><button type='button' className='min-h-11 min-w-0 flex-1 truncate text-left text-sm text-brand' onClick={() => void call<{ name: string; data: string }>('packages/file', { id: k.id, action: 'open', fileId: f.id }).then(download).catch((e) => onProblem(messageOf(e)))}>{f.name}</button>{k.edit && <button type='button' aria-label={`Remove ${f.name}`} disabled={busy} className='flex h-11 w-11 items-center justify-center text-muted' onClick={() => void go({ action: 'remove', fileId: f.id }, 'File removed.')}><Trash2 className='h-4 w-4' /></button>}</div>)}
        {k.edit && files.length < 6 && <FilePick label='Drawings and data sheets' value={null} onPick={(u: Upload | null) => { if (u) void go({ action: 'add', lot, name: u.name, type: u.type, data: u.data }, 'File added.'); }} onError={onProblem} />}</div>;
}

// ----- Writing the lots -----

type LotForm = Omit<Lot, 'lines'> & { lines: PlanLine[] };
const START: Array<[string, string[]]> = [['Equipment supply', ['SL1', 'SL3', 'SH4', 'SH5']], ['Shipping and customs', ['SL4', 'SL5', 'SL6', 'SL7']], ['Site works and installation', ['SI1', 'SI2', 'SI3', 'SI4', 'SI6', 'SI7', 'SH1', 'SH2']], ['Design and permits', ['DE1', 'DE2', 'DE3', 'DE4']], ['Training', ['SH3']]];
const blank = (no: number, name = '', covers: string[] = []): LotForm => ({ ...readLot({ alloc: 'scope', name, covers, kind: name && name !== 'Equipment supply' ? 'service' : 'asset' }, no), lines: [] });
const NEW_RFP: Lot['rfp'] = { full: false, criteria: DEFAULT_RFP.criteria.map((c) => ({ ...c })), qualification: '', submit: '', terms: '' };
function Editor({ d, k, projectId, onClose }: { d: Data; k?: Pack; projectId: string; onClose: (id?: string) => void }) {
    const live = new Set(d.scope.filter((s) => s.active).map((s) => s.code));
    const elsewhere = scopeElsewhere(d.packages, k?.id ?? ''), first = !Object.keys(elsewhere).length;
    const [title, setTitle] = useState(k?.title ?? (first ? 'Complete scope' : '')), [lots, setLots] = useState<LotForm[]>(() => (k ? k.lots.map((l) => ({ ...l, lines: l.lines.map(lineOf) })) : START.map(([n, c]) => [n, c.filter((x) => live.has(x) && !elsewhere[x])] as const).filter(([, c]) => c.length > 0).map(([n, c], i) => blank(i + 1, n, [...c]))));
    const [method, setMethod] = useState(k?.method ?? ''), [proposal, setProposal] = useState<Lot['rfp']>(k?.rfp ?? NEW_RFP);
    const [notNeeded, setNot] = useState<Record<string, string>>(k?.notNeeded ?? {}), [at, setAt] = useState<number | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const rfp = (p: Partial<Lot['rfp']>) => setProposal({ ...proposal, ...p });
    const left = scopeLeft(lots, { ...elsewhere, ...notNeeded }, d.scope), i = lots.findIndex((l) => l.no === at), unfinished = lots.filter((l) => (l.lines.length > 0 && !l.categoryCode) || l.lines.some((x) => lineGaps(x).length > 0 || (x.type === 'asset' && !x.request)));
    const save = async () => { setBusy(true); setProblem(''); try { const x = await call<{ id: string }>('packages/save', { projectId, id: k?.id ?? '', title, method, rfp: proposal, lots: lots.map((l) => ({ ...l, lines: linesOut(l.lines) })), notNeeded }); onClose(x.id); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    if (i >= 0) return <LotEditor d={d} l={{ ...lots[i], method, rfp: proposal }} taken={new Set(lots.filter((_, x) => x !== i).flatMap((x) => x.covers))} usedAssets={new Set([...lots.filter((_, x) => x !== i).flatMap((x) => x.requests), ...d.packages.filter((p) => p.id !== k?.id && p.status !== 'cancelled').flatMap((p) => p.lots.flatMap((x) => x.requests))])} onChange={(l) => setLots(lots.map((x, n) => (n === i ? l : x)))} onClose={() => setAt(null)} />;
    return (
        <div className='space-y-3'>
            <div className='sticky top-0 z-10 flex items-center gap-2 bg-page pb-2'><p className='min-w-0 flex-1 truncate text-sm font-semibold text-ink'>{k ? 'Change the package' : 'New package'}</p><Button variant='secondary' onClick={() => onClose()}>Cancel</Button><Button busy={busy} disabled={title.trim().length < 5 || unfinished.length > 0} onClick={() => void save()}>Save</Button></div>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Section title='Request'><Field label='Name *' value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /><SelectField label='How it is bought *' value={method} onChange={(e) => setMethod(e.target.value)}><option value=''>Choose</option>{d.methods.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField></Section>
                <Section title='One request for proposal for all items' right={<Toggle label='Full proposal' checked={proposal.full} onChange={(full) => rfp({ full, criteria: proposal.criteria.length ? proposal.criteria : [{ code: 'SPEC', label: 'Meets the specification', weight: 40 }, { code: 'PLAN', label: 'Method, delivery plan and team', weight: 25 }, { code: 'RECORD', label: 'Experience with similar work', weight: 20 }, { code: 'SUPPORT', label: 'Support, spares and training', weight: 15 }] })} />}>
                    {!proposal.full ? <p className='text-sm text-soft'>Switch it on for a full proposal in two envelopes. Procurement may also ask for one by its own rules.</p> : <>
                        <TextArea label='What must a supplier prove? *' rows={2} maxLength={3000} value={proposal.qualification} onChange={(e) => rfp({ qualification: e.target.value })} /><TextArea label='What must the proposal contain? *' rows={2} maxLength={3000} value={proposal.submit} onChange={(e) => rfp({ submit: e.target.value })} /><TextArea label='Commercial terms' rows={2} maxLength={3000} value={proposal.terms} onChange={(e) => rfp({ terms: e.target.value })} />
                        <p className='text-sm font-semibold text-ink'>Scoring, {proposal.criteria.reduce((s, c) => s + c.weight, 0)} of 100</p>
                        {proposal.criteria.map((c, i) => <div key={i} className='flex items-end gap-2'><Field className='min-w-0 flex-1' label={`Criterion ${i + 1}`} value={c.label} maxLength={80} onChange={(e) => rfp({ criteria: proposal.criteria.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} /><Field className='w-20' label='Weight' inputMode='numeric' value={String(c.weight)} onChange={(e) => rfp({ criteria: proposal.criteria.map((x, k) => (k === i ? { ...x, weight: Number(e.target.value.replace(/\D/g, '')) || 0 } : x)) })} /><button type='button' aria-label={`Remove ${c.label}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => rfp({ criteria: proposal.criteria.filter((_, k) => k !== i) })}><Trash2 className='h-4 w-4' /></button></div>)}
                        {proposal.criteria.length < 15 && <Button variant='secondary' onClick={() => rfp({ criteria: [...proposal.criteria, { code: `C${Date.now().toString(36).slice(-5).toUpperCase()}`, label: '', weight: 0 }] })}><Plus className='h-4 w-4' /> Criterion</Button>}
                    </>}
                </Section>
            <Section title='Items (one order each)' right={lots.length < 20 ? <Button variant='secondary' onClick={() => { const no = Math.max(0, ...lots.map((l) => l.no)) + 1; setLots([...lots, blank(no)]); setAt(no); }}><Plus className='h-4 w-4' /> Item</Button> : undefined}>
                <ul className='divide-y divide-line'>{lots.map((l) => { const g = lotGaps({ ...l, method, rfp: proposal } as unknown as Lot).length; return <li key={l.no} className='flex items-center gap-2'><button type='button' className='flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 py-2 text-left' onClick={() => setAt(l.no)}><span className='min-w-0'><span className='block text-sm font-semibold text-ink'>{l.name || 'No name yet'}</span><span className='block text-xs text-muted'>{money(l.lines.reduce((s, x) => s + (Number(x.budget) || 0), 0), d.currency)}</span></span><Badge tone={g ? 'warn' : 'brand'}>{g ? `${g} to complete` : 'Complete'}</Badge></button><button type='button' aria-label={`Remove item ${l.name}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => setLots(lots.filter((x) => x.no !== l.no))}><Trash2 className='h-4 w-4' /></button></li>; })}</ul>
            </Section>
            {(left.length > 0 || Object.keys(notNeeded).length > 0) && <Section title='Work in no item'>
                <p className='text-sm text-soft'>Put each in an item, or say why the project does not need it.</p>
                {GROUPS.map((g) => { const list = d.scope.filter((s) => s.active && s.group === g && !elsewhere[s.code] && !lots.some((l) => l.covers.includes(s.code))); return list.length ? <div key={g} className='space-y-2'>{list.map((s) => <Field key={s.code} label={s.label} placeholder='Why it is not needed' value={notNeeded[s.code] ?? ''} maxLength={300} onChange={(e) => setNot({ ...notNeeded, [s.code]: e.target.value })} />)}</div> : null; })}
            </Section>}
            {unfinished.length > 0 && <Alert tone='warn'>Complete or remove the unfinished items in: {unfinished.map((l) => l.name || `item ${l.no}`).join(', ')}.</Alert>}
        </div>
    );
}
type Tab = 'work' | 'spec' | 'offer' | 'items';
function LotEditor({ d, l, taken, usedAssets, onChange, onClose }: { d: Data; l: LotForm; taken: Set<string>; usedAssets: Set<string>; onChange: (l: LotForm) => void; onClose: () => void }) {
    const [tab, setTab] = useState<Tab>('work'), put = (p: Partial<LotForm>) => onChange({ ...l, ...p }), flip = (list: string[], c: string, on: boolean) => (on ? [...list, c] : list.filter((x) => x !== c)), gaps = lotGaps(l as unknown as Lot);
    const area = (label: string, key: 'scope' | 'exclusions' | 'standards' | 'tests' | 'documents' | 'training' | 'warranty' | 'delivery', rows = 2, max = 2000) => <TextArea label={label} rows={rows} maxLength={max} value={l[key]} onChange={(e) => put({ [key]: e.target.value })} />;
    const assets = d.requests.filter((a) => a.status === 'planned' && (!usedAssets.has(a.code) || l.requests.includes(a.code))), waiting = d.requests.filter((a) => a.status === 'requested'), byScope = l.alloc === 'scope', paying = (i: { phase: string; wbs: string }) => (byScope ? true : l.alloc === 'line' ? true : l.alloc === 'percent' ? l.shares.some((q) => q.phase === i.phase && q.wbs === i.wbs) : i.phase === l.phase && i.wbs === l.wbs), chosenScope = l.lines.find((x) => x.planItem)?.planItem ?? '', offered = l.categoryCode ? d.planItems.filter((i) => (!chosenScope || chosenScope === i.id) && paying(i) && i.kind === l.kind && i.category === l.categoryCode && !l.lines.some((x) => x.planItem === i.id && (x.planLine ?? '') === i.line && (!x.planPhase || !i.planPhase || x.planPhase === i.planPhase) && (byScope || x.phase === (l.alloc === 'line' ? i.phase : '')))) : [];
    const offer = l.alloc === 'line' || byScope ? offered : Array.from(offered.reduce((m, i) => { const key = `${i.id}|${i.line}`, had = m.get(key); m.set(key, had ? { ...had, qty: Math.round((had.qty + i.qty) * 1000) / 1000, budget: Math.round((had.budget + i.budget) * 100) / 100, needed: had.needed < i.needed ? had.needed : i.needed } : i); return m; }, new Map<string, typeof offered[number]>()).values()), scopeIds = Array.from(new Set(offer.map((i) => i.id)));
    const options = useLoad(() => callBackend<{ kinds: Array<{ kind: string; categories: Array<{ code: string; name: string }> }> }>('/api/org/procurement/req/options', {}), []), categories = options.data?.kinds.find((x) => x.kind === l.kind)?.categories ?? [];
    const share = (i: number, p: Partial<Share>) => put({ shares: l.shares.map((q, k) => (k === i ? { ...q, ...p } : q)) });
    const take = (list: typeof offer) => put({ lines: [...l.lines, ...list.map((i): PlanLine => ({ ...blankLine(i.kind), categoryCode: i.category, subcategoryCode: i.subcategory, requirement: i.name, technical: i.note, quantity: String(i.qty), uomCode: i.uom, budget: String(i.budget), dateRequired: i.needed >= todayIso() ? i.needed : '', planItem: i.id, planLine: i.line, ...(i.planPhase ? { planPhase: i.planPhase } : {}), familyCode: i.familyCode, itemCode: i.itemCode, materialId: i.materialId, materialName: i.materialName, attributes: i.attributes, relevant: i.relevant, entryGaps: i.entryGaps, ...(l.alloc === 'line' ? { phase: i.phase, wbs: i.wbs } : {}) }))] });
    return (
        <div className='space-y-3'>
            <div className='sticky top-0 z-10 space-y-2 bg-page pb-2'><div className='flex items-center justify-between gap-2'><p className='min-w-0 truncate text-sm font-semibold text-ink'>{l.name || 'New item'}</p><Button onClick={onClose}>Done</Button></div><Segmented label='Parts of the item' value={tab} onChange={setTab} options={[{ value: 'work', label: 'Work' }, { value: 'spec', label: 'Specification' }, { value: 'offer', label: 'Contract' }, { value: 'items', label: 'Line items' }]} /></div>
            {tab === 'work' && <>
                <Section title='The item'><Field label='Name *' value={l.name} maxLength={120} onChange={(e) => put({ name: e.target.value })} />{area('Scope of work *', 'scope', 4, 6000)}{area('Not included', 'exclusions')}
                    <SelectField label='Kind of purchase *' value={l.kind} onChange={(e) => put({ kind: e.target.value as Lot['kind'], categoryCode: '', lines: [] })}><option value='asset'>Asset</option><option value='material'>Material</option><option value='service'>Service or works</option></SelectField>
                    <SelectField label='Category *' value={l.categoryCode} hint='One order, one category. Changing it clears the lines.' onChange={(e) => put({ categoryCode: e.target.value, lines: [] })}><option value=''>Choose</option>{categories.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</SelectField>
                    {byScope ? <p className='text-sm text-soft'>Paid by the milestones of its scope, as the plan shares each line.</p> : <Button variant='secondary' onClick={() => put({ alloc: 'scope', wbs: '', phase: '', shares: [], lines: l.lines.filter((x) => x.planItem).map((x) => ({ ...x, wbs: '', phase: '' })) })}>Pay by the milestones of the scope instead</Button>}
                    {l.alloc === 'full' && <PhasePick d={d} label='Phase and milestone *' value={l} onChange={(v) => put(v)} />}
                    {l.alloc === 'line' && <p className='text-sm text-soft'>Choose the phase on each line item.</p>}
                    {l.alloc === 'percent' && <>{l.shares.map((q, i) => <div key={i} className='space-y-2 rounded-xl border border-line p-2'><PhasePick d={d} label={`Phase ${i + 1} *`} value={q} onChange={(v) => share(i, v)} /><div className='flex items-end gap-2'><Field className='min-w-0 flex-1' label='Percentage *' inputMode='decimal' value={q.pct ? String(q.pct) : ''} onChange={(e) => share(i, { pct: Number(e.target.value.replace(/[^\d.]/g, '')) || 0 })} />{l.shares.length > 2 && <button type='button' aria-label={`Remove phase ${i + 1}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => put({ shares: l.shares.filter((_, k) => k !== i) })}><Trash2 className='h-4 w-4' /></button>}</div></div>)}<div className='flex items-center justify-between gap-3'>{l.shares.length < 6 ? <Button variant='secondary' onClick={() => put({ shares: [...l.shares, { wbs: '', phase: '', pct: 0 }] })}><Plus className='h-4 w-4' /> Phase</Button> : <span />}<p className='text-sm text-ink'>{l.shares.reduce((t, q) => t + q.pct, 0)}% of 100%</p></div></>}
                    <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>Turnkey: one supplier takes it from supply to handover</span><Toggle label='Turnkey' checked={l.turnkey} onChange={(turnkey) => put({ turnkey })} /></div></Section>
                {GROUPS.map((g) => <Section key={g} title={g}>{d.scope.filter((s) => s.active && s.group === g).map((s) => <div key={s.code} className='flex min-h-11 items-center justify-between gap-3 text-sm'><span className={taken.has(s.code) && !l.covers.includes(s.code) ? 'text-muted' : 'text-ink'}>{s.label}{taken.has(s.code) && !l.covers.includes(s.code) ? ' (in another item)' : ''}</span><Toggle label={s.label} checked={l.covers.includes(s.code)} onChange={(on) => put({ covers: flip(l.covers, s.code, on) })} /></div>)}</Section>)}
            </>}
            {tab === 'spec' && <>
                {(assets.length > 0 || waiting.length > 0) && <Section title='Planned assets in this item'>{assets.map((a) => <div key={a.code} className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>{a.quantity} × {a.name}<span className='block text-xs text-muted'>{a.spec.length} specification(s) from the asset team</span></span><Toggle label={a.name} checked={l.requests.includes(a.code)} onChange={(on) => put({ requests: flip(l.requests, a.code, on), lines: on ? l.lines : l.lines.map((x) => (x.request === a.code ? { ...x, request: '' } : x)) })} /></div>)}{waiting.length > 0 && <p className='text-xs text-muted'>Still with the asset team: {waiting.map((a) => a.name).join(', ')}.</p>}</Section>}
                <Section title='Technical specification'><SpecEditor rows={l.spec} onChange={(spec) => put({ spec })} /></Section>
                <Section title='Quality and handover'>{area('Tests and acceptance *', 'tests', 2, 3000)}{area('Standards and codes', 'standards')}{area('Delivery and logistics', 'delivery', 2, 1000)}{area('Documents to hand over', 'documents')}{area('Training', 'training')}{area('Warranty and support', 'warranty', 2, 1000)}</Section>
            </>}
            {tab === 'offer' && <>
                <Section title='Contract'><SelectField label='Contract form *' value={l.form} onChange={(e) => put({ form: e.target.value })}><option value=''>Choose</option>{d.forms.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField><Field label='Complete by *' type='date' min={todayIso()} value={l.completion} onChange={(e) => put({ completion: e.target.value })} /></Section>
            </>}
            {tab === 'items' && scopeIds.map((id) => { const group = offer.filter((i) => i.id === id); return <Section key={id} title={`${group[0].scopeCode} ${group[0].scopeName}`} right={<Button variant='secondary' onClick={() => take(group)}>Take all</Button>}><ul className='divide-y divide-line'>{group.map((i) => <li key={`${i.id}-${i.line}-${i.phase}-${i.wbs}`} className='flex min-h-12 items-center justify-between gap-3 py-2 text-sm'><span className='min-w-0'><span className='block break-words text-ink'>{i.name}</span><span className='block text-xs text-soft'>{i.code}, {i.qty}, {money(i.budget, d.currency)}<br />{phaseText(d, i.shares)}</span></span><Button variant='secondary' onClick={() => take([i])}>Take</Button></li>)}</ul></Section>; })}
            {tab === 'items' && !l.categoryCode && <Alert tone='info'>Choose the category of this item first, under Work.</Alert>}
            {tab === 'items' && l.categoryCode && <ItemsPlanner nodeId={d.nodeId} lines={l.lines} onChange={(lines) => put({ lines })} kinds={[l.kind]} fixed={{ type: l.kind, categoryCode: l.categoryCode }} planned={l.kind === 'asset' ? d.requests.filter((a) => l.requests.includes(a.code)) : undefined} extra={l.alloc === 'line' ? (x, set) => <PhasePick d={d} label='Phase and milestone *' value={x} onChange={set} /> : undefined} />}
            {gaps.length > 0 && <Section title='Still needed'><ul className='list-disc pl-5 text-sm text-soft'>{gaps.map((g) => <li key={g}>{g[0].toUpperCase() + g.slice(1)}</li>)}</ul></Section>}
        </div>
    );
}
