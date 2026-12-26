import { useState, type ReactNode } from 'react';
import { FileText, Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, Field, SelectField, TextArea } from '../../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { Segmented, messageOf, useConfirm } from '../../components/screen';
import Sheet from '../../components/Sheet';
import { FilePick, Section, money, todayIso } from '../PoExtras';
import type { Upload } from '../fileTools';
import { ItemsPlanner, blankLine, lineGaps, lineOf, linesOut, type PlanLine } from '../InvestmentBuying';
import { GROUPS, PACKAGE_STATUS, lotGaps, readLot, scopeElsewhere, scopeLeft, type Lot, type PackageStatus, type ScopeItem, type SpecRow } from '../../shared/projectIdeas';

// The complete scope of the project: planned assets, lots with their specification and proposal draft, then technical review,
// the sponsor, and one requirement in Procurement for each lot.

const call = <T,>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/org/prj/${path}`, body);
export interface Asset { id: string; code: string; projectId: string; projectName: string; name: string; quantity: number; purpose: string; categoryCode: string; categoryName: string; nodeName: string; neededBy: string; status: 'requested' | 'returned' | 'planned' | 'cancelled'; returnReason: string; tags: string[]; added: SpecRow[]; notes: string; byName: string; plannedByName: string; spec: SpecRow[]; test: boolean }
interface FileMeta { id: string; lot: number; name: string; size: number }
interface Pack { id: string; title: string; status: PackageStatus; statusLabel: string; lots: Lot[]; gaps: Record<string, string[]>; notNeeded: Record<string, string>; left: string[]; files: FileMeta[]; total: number; returnReason: string; technical: { byName: string; note: string } | null; released: { byName: string; contingency: number } | null; history: Array<{ at: string; byName: string; action: string; note: string }>; turn: 'technical' | 'sponsor' | null; why: string; override: boolean; edit: boolean }
interface Data { packages: Pack[]; requests: Asset[]; scope: ScopeItem[]; available: number; contingencyLeft: number; currency: string; nodeId: string; wbs: Array<{ code: string; name: string; budget: number; scope: string }>; phases: Array<{ id: string; name: string; status: string; start: string; end: string; milestones: Array<{ wbs: string; name: string; left: number }> }>; planItems: Array<{ id: string; phase: string; wbs: string; kind: 'asset' | 'material' | 'service'; category: string; subcategory: string; name: string; note: string; qty: number; uom: string; budget: number; needed: string }>; planNeeded: boolean; forms: Array<{ code: string; label: string }>; methods: Array<{ code: string; label: string }>; can: { write: boolean; plan: boolean }; astOn: boolean; test: boolean }

export function download(f: { name: string; data: string }) { const a = document.createElement('a'); a.href = f.data; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); }
const lotCount = (n: number) => `${n} lot${n === 1 ? '' : 's'}`;
export const SpecTable = ({ rows }: { rows: SpecRow[] }) => <dl className='divide-y divide-line text-sm'>{rows.map((x, i) => <div key={i} className='flex justify-between gap-3 py-1.5'><dt className='text-soft'>{x.name}</dt><dd className='text-right font-semibold text-ink'>{x.value}{x.unit ? ` ${x.unit}` : ''}</dd></div>)}</dl>;
export function SpecEditor({ rows, onChange }: { rows: SpecRow[]; onChange: (r: SpecRow[]) => void }) {
    const put = (i: number, p: Partial<SpecRow>) => onChange(rows.map((x, k) => (k === i ? { ...x, ...p } : x)));
    return <div className='space-y-2'>
        {rows.map((x, i) => <div key={i} className='space-y-2 rounded-xl border border-line p-2'><div className='flex items-end gap-2'><Field className='min-w-0 flex-1' label='What' placeholder='Capacity' value={x.name} maxLength={120} onChange={(e) => put(i, { name: e.target.value })} /><button type='button' aria-label={`Remove row ${i + 1}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => onChange(rows.filter((_, k) => k !== i))}><Trash2 className='h-4 w-4' /></button></div><div className='grid grid-cols-[1fr_7rem] gap-2'><Field label='Must be' placeholder='at least 1,000' value={x.value} maxLength={300} onChange={(e) => put(i, { value: e.target.value })} /><Field label='Unit' value={x.unit} maxLength={30} onChange={(e) => put(i, { unit: e.target.value })} /></div></div>)}
        {rows.length < 80 && <Button variant='secondary' onClick={() => onChange([...rows, { name: '', value: '', unit: '' }])}><Plus className='h-4 w-4' /> Specification</Button>}
    </div>;
}

export default function ScopePackages({ projectId, onChanged }: { projectId: string; onChanged: () => void }) {
    const { data: d, error, reload } = useLoad(() => call<Data>('packages/get', { id: projectId }), [projectId]), [open, setOpen] = useState<string | 'new' | ''>(''), [asking, setAsking] = useState<Asset | 'new' | null>(null), [notice, setNotice] = useState('');
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!d) return <Spinner />;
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
            <Section title='2. Scope packages' right={d.can.write ? <Button onClick={() => setOpen('new')}><Plus className='h-4 w-4' /> Package</Button> : undefined}>
                {!d.packages.length && <p className='text-sm text-soft'>None yet. A package holds the whole scope in lots, and goes to Procurement once.</p>}
                <ul className='divide-y divide-line'>{d.packages.map((x) => <li key={x.id}><button type='button' className='flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left' onClick={() => { setNotice(''); setOpen(x.id); }}><span className='min-w-0'><span className='block text-sm font-semibold text-ink'>{x.title}</span><span className='block text-xs text-muted'>{lotCount(x.lots.length)}, {money(x.total, d.currency)}</span></span><Badge tone={PACKAGE_STATUS[x.status][1]}>{x.turn ? 'Waits for you' : x.statusLabel}</Badge></button></li>)}</ul>
            </Section>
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
    if (edit) return <Editor d={d} k={k} projectId={projectId} onClose={(id) => { setEdit(false); if (id) onDone('Saved.'); }} />;
    const act = (action: string, body: Record<string, unknown> = {}) => call<{ problems?: string[]; sent?: string[] }>('packages/act', { id: k.id, action, ...body }), over = Math.max(0, Math.round((k.total - d.available) * 100) / 100), missing = [...k.lots.flatMap((l) => (k.gaps[l.no] ?? []).map((g) => `${l.name || `Lot ${l.no}`}: ${g}`)), ...(k.left.length ? [`In a lot, or not needed: ${k.left.map((c) => d.scope.find((s) => s.code === c)?.label).join(', ')}`] : [])];
    const send = async (body: Record<string, unknown>) => { const x = await act('release', body); onDone(x.problems?.length ? `Not everything was sent. ${x.problems.join(' ')}` : `${x.sent?.length ?? 0} requirement(s) are with Procurement.`); };
    const back = <Button variant='secondary' onClick={() => confirm.ask({ title: 'Return', message: k.title, confirmLabel: 'Return', reason: { label: 'What must change?', minLength: 10, placeholder: '' } }, async (note) => { await act('return', { note }); onDone('Returned to the project team.'); })}>Return</Button>;
    const show = (l: number) => void call<{ name: string; data: string }>('packages/preview', { id: k.id, lot: l }).then(download).catch((e) => setProblem(messageOf(e)));
    const L = k.lots.find((l) => l.no === lot);
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}{problem && <Alert tone='error'>{problem}</Alert>}
            {k.returnReason && <Alert tone='warn'>{k.status === 'cancelled' ? 'Cancelled' : 'Returned'}: {k.returnReason}</Alert>}
            <Section title={k.title} right={<Badge tone={PACKAGE_STATUS[k.status][1]}>{k.statusLabel}</Badge>}>
                <p className='text-sm text-ink'>{money(k.total, d.currency)} in {lotCount(k.lots.length)}. {k.why && <span className='text-soft'>{k.why}</span>}</p>
                {k.status !== 'released' && over > 0 && <Alert tone={over > d.contingencyLeft ? 'error' : 'warn'}>{over > d.contingencyLeft ? `${money(over - d.contingencyLeft, d.currency)} over the budget and its contingency. A change request must be approved first.` : `${money(over, d.currency)} over the free budget. The sponsor can release it from contingency.`}</Alert>}
                {k.edit && missing.length > 0 && <div className='text-sm text-soft'><p>Still needed:</p><ul className='list-disc pl-5'>{missing.map((m) => <li key={m}>{m}</li>)}</ul></div>}
                <div className='flex flex-wrap gap-2'>
                    {k.edit && <Button className='flex-1' variant={missing.length ? 'primary' : 'secondary'} onClick={() => setEdit(true)}>Change the lots</Button>}
                    {k.edit && !missing.length && <Button className='flex-1' onClick={() => confirm.ask({ title: 'Send for technical review', message: `${lotCount(k.lots.length)}, ${money(k.total, d.currency)}.`, confirmLabel: 'Send', acknowledge: 'The scope, the specifications and the budgets are complete.' }, async () => { await act('submit', { confirm: true }); onDone('Sent for technical review.'); })}>Send for review</Button>}
                    {k.turn === 'technical' && <><Button className='flex-1' onClick={() => confirm.ask({ title: 'Pass the technical review', message: k.title, confirmLabel: 'Pass', acknowledge: 'I checked the specifications and the proposal drafts.', reason: { label: 'Your conclusion', minLength: 10, placeholder: '' } }, async (note) => { await act('technical_ok', { note, confirm: true }); onDone('The sponsor releases it next.'); })}>Pass the review</Button>{back}</>}
                    {k.turn === 'sponsor' && <><Button className='flex-1' disabled={k.status === 'sponsor_review' && over > d.contingencyLeft} onClick={() => (k.status === 'releasing' ? void send({}).catch((e) => setProblem(messageOf(e))) : confirm.ask({ title: 'Release to Procurement', message: over > 0 ? `This releases ${money(over, d.currency)} of the approved contingency.` : 'MEMS raises one requirement for each lot. No second money approval is needed.', confirmLabel: 'Release', acknowledge: over > 0 ? 'The scope is complete and I release this contingency.' : 'The scope is complete and Procurement may start.' }, () => send({ confirm: true, contingency: over > 0 })))}>{k.status === 'releasing' ? 'Send the rest' : 'Release to Procurement'}</Button>{k.status === 'sponsor_review' && back}</>}
                </div>
                {k.override && <p className='text-xs text-soft'>You take this step alone because this is a test. It is recorded.</p>}
            </Section>
            {k.lots.map((l) => <Section key={l.no} title={`Lot ${l.no}. ${l.name || 'No name yet'}`} right={<button type='button' aria-label={`Document of lot ${l.no}`} className='flex min-h-11 items-center gap-1 text-xs text-brand' onClick={() => show(l.no)}><FileText className='h-4 w-4' /> PDF</button>}>
                <p className='text-sm text-soft'>{l.covers.map((c) => d.scope.find((s) => s.code === c)?.label).join(', ')}{l.turnkey ? ' (turnkey)' : ''}</p>
                <p className='flex justify-between gap-3 text-sm text-ink'><span>{money(l.lines.reduce((s, x) => s + (Number(x.budget) || 0), 0), d.currency)}</span>{l.requirementId ? <button type='button' className='min-h-11 font-mono text-brand' onClick={() => navigate(`organization_home/purchase_requirements/${l.requirementId}`)}>{l.requirementId}</button> : l.rfp.full ? <Badge>Full proposal</Badge> : null}</p>
                {l.problem && <Alert tone='warn'>{l.problem}</Alert>}
                <Files k={k} lot={l.no} onDone={onDone} onProblem={setProblem} />
                <button type='button' className='min-h-11 text-sm text-brand' onClick={() => setLot(l.no)}>Read the lot</button>
            </Section>)}
            {Object.keys(k.notNeeded).length > 0 && <Section title='Not needed'><ul className='divide-y divide-line text-sm'>{Object.entries(k.notNeeded).map(([c, why]) => <li key={c} className='py-1.5'><span className='text-ink'>{d.scope.find((s) => s.code === c)?.label}</span><span className='block text-soft'>{why}</span></li>)}</ul></Section>}
            {k.technical && <Section title={`Technical review, ${k.technical.byName}`}><p className='text-sm text-ink'>{k.technical.note}</p></Section>}
            <Section title='History'><ul className='divide-y divide-line'>{k.history.map((h, i) => <li key={i} className='py-1.5 text-sm'><p className='text-ink'>{h.action[0].toUpperCase() + h.action.slice(1)}</p><p className='text-xs text-muted'>{h.byName}, {new Date(h.at).toLocaleString()}{h.note ? `. ${h.note}` : ''}</p></li>)}</ul></Section>
            <div className='flex flex-wrap gap-2'><Button variant='secondary' onClick={onBack}>Back to the scope</Button>
                {['technical_review', 'sponsor_review'].includes(k.status) && d.can.write && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Take it back', message: 'The review starts again after you send it.', confirmLabel: 'Take it back' }, async () => { await act('take_back'); onDone('You can change it again.'); })}>Take it back</Button>}
                {k.edit && <Button variant='danger' onClick={() => confirm.ask({ title: 'Cancel the package', message: k.title, confirmLabel: 'Cancel it', tone: 'danger', reason: { label: 'Reason', minLength: 10, placeholder: '' } }, async (note) => { await act('cancel', { note }); onDone('Cancelled.'); })}>Cancel the package</Button>}</div>
            {L && <Sheet title={`Lot ${L.no}. ${L.name}`} onClose={() => setLot(null)}><Read l={L} d={d} /></Sheet>}
            {confirm.sheet}
        </div>
    );
}
const T = ({ label, children }: { label: string; children?: ReactNode }) => (children ? <div><p className='text-xs text-muted'>{label}</p><div className='whitespace-pre-line break-words text-sm text-ink'>{children}</div></div> : null);
function Read({ l, d }: { l: Lot; d: Data }) {
    return <><T label='Scope of work'>{l.scope}</T><T label='Not included'>{l.exclusions}</T>{l.requests.map((c) => { const a = d.requests.find((x) => x.code === c); return a ? <T key={c} label={`${a.quantity} × ${a.name}`}><SpecTable rows={a.spec} />{a.notes}</T> : null; })}{l.spec.length > 0 && <T label='Technical specification'><SpecTable rows={l.spec} /></T>}<T label='Standards and codes'>{l.standards}</T><T label='Tests and acceptance'>{l.tests}</T><T label='Delivery and logistics'>{l.delivery}</T><T label='Documents to hand over'>{l.documents}</T><T label='Training'>{l.training}</T><T label='Warranty and support'>{l.warranty}</T>
        <T label='Contract'>{`${d.forms.find((x) => x.code === l.form)?.label ?? ''}, ${d.methods.find((x) => x.code === l.method)?.label ?? ''}, complete by ${l.completion}`}</T>{l.rfp.full && <><T label='A supplier must prove'>{l.rfp.qualification}</T><T label='The proposal must contain'>{l.rfp.submit}</T><T label='Commercial terms'>{l.rfp.terms}</T><T label='Scoring'>{l.rfp.criteria.map((c) => `${c.label}, ${c.weight}%`).join('\n')}</T></>}
        <T label='What is bought'>{l.lines.map((x) => `${String(x.quantity)} ${String(x.unit ?? '')} ${String(x.requirement)}, ${money(Number(x.budget), d.currency)}`).join('\n')}</T></>;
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
const blank = (no: number, name = '', covers: string[] = []): LotForm => ({ ...readLot({ name, covers }, no), lines: [] });
function Editor({ d, k, projectId, onClose }: { d: Data; k?: Pack; projectId: string; onClose: (id?: string) => void }) {
    const live = new Set(d.scope.filter((s) => s.active).map((s) => s.code));
    const elsewhere = scopeElsewhere(d.packages, k?.id ?? ''), first = !Object.keys(elsewhere).length;
    const [title, setTitle] = useState(k?.title ?? (first ? 'Complete scope' : '')), [lots, setLots] = useState<LotForm[]>(() => (k ? k.lots.map((l) => ({ ...l, lines: l.lines.map(lineOf) })) : START.map(([n, c]) => [n, c.filter((x) => live.has(x) && !elsewhere[x])] as const).filter(([, c]) => c.length > 0).map(([n, c], i) => blank(i + 1, n, [...c]))));
    const [notNeeded, setNot] = useState<Record<string, string>>(k?.notNeeded ?? {}), [at, setAt] = useState<number | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const left = scopeLeft(lots, { ...elsewhere, ...notNeeded }, d.scope), i = lots.findIndex((l) => l.no === at), unfinished = lots.filter((l) => l.lines.some((x) => lineGaps(x).length > 0 || (x.type === 'asset' && !x.request)));
    const save = async () => { setBusy(true); setProblem(''); try { const x = await call<{ id: string }>('packages/save', { projectId, id: k?.id ?? '', title, lots: lots.map((l) => ({ ...l, lines: linesOut(l.lines) })), notNeeded }); onClose(x.id); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    if (i >= 0) return <LotEditor d={d} l={lots[i]} taken={new Set(lots.filter((_, x) => x !== i).flatMap((x) => x.covers))} usedAssets={new Set([...lots.filter((_, x) => x !== i).flatMap((x) => x.requests), ...d.packages.filter((p) => p.id !== k?.id && p.status !== 'cancelled').flatMap((p) => p.lots.flatMap((x) => x.requests))])} onChange={(l) => setLots(lots.map((x, n) => (n === i ? l : x)))} onClose={() => setAt(null)} />;
    return (
        <div className='space-y-3'>
            <div className='sticky top-0 z-10 flex items-center gap-2 bg-page pb-2'><p className='min-w-0 flex-1 truncate text-sm font-semibold text-ink'>{k ? 'Change the package' : 'New package'}</p><Button variant='secondary' onClick={() => onClose()}>Cancel</Button><Button busy={busy} disabled={title.trim().length < 5 || unfinished.length > 0} onClick={() => void save()}>Save</Button></div>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Section title='Package'><Field label='Name *' value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></Section>
            <Section title='Lots' right={lots.length < 20 ? <Button variant='secondary' onClick={() => { const no = Math.max(0, ...lots.map((l) => l.no)) + 1; setLots([...lots, blank(no)]); setAt(no); }}><Plus className='h-4 w-4' /> Lot</Button> : undefined}>
                <ul className='divide-y divide-line'>{lots.map((l) => { const g = lotGaps(l as unknown as Lot).length; return <li key={l.no} className='flex items-center gap-2'><button type='button' className='flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 py-2 text-left' onClick={() => setAt(l.no)}><span className='min-w-0'><span className='block text-sm font-semibold text-ink'>{l.name || 'No name yet'}</span><span className='block text-xs text-muted'>{money(l.lines.reduce((s, x) => s + (Number(x.budget) || 0), 0), d.currency)}</span></span><Badge tone={g ? 'warn' : 'brand'}>{g ? `${g} to complete` : 'Complete'}</Badge></button><button type='button' aria-label={`Remove lot ${l.name}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => setLots(lots.filter((x) => x.no !== l.no))}><Trash2 className='h-4 w-4' /></button></li>; })}</ul>
            </Section>
            {(left.length > 0 || Object.keys(notNeeded).length > 0) && <Section title='Work in no lot'>
                <p className='text-sm text-soft'>Put each in a lot, or say why the project does not need it.</p>
                {GROUPS.map((g) => { const list = d.scope.filter((s) => s.active && s.group === g && !elsewhere[s.code] && !lots.some((l) => l.covers.includes(s.code))); return list.length ? <div key={g} className='space-y-2'>{list.map((s) => <Field key={s.code} label={s.label} placeholder='Why it is not needed' value={notNeeded[s.code] ?? ''} maxLength={300} onChange={(e) => setNot({ ...notNeeded, [s.code]: e.target.value })} />)}</div> : null; })}
            </Section>}
            {unfinished.length > 0 && <Alert tone='warn'>Complete or remove the unfinished items in: {unfinished.map((l) => l.name || `lot ${l.no}`).join(', ')}.</Alert>}
        </div>
    );
}
type Tab = 'work' | 'spec' | 'offer' | 'items';
function LotEditor({ d, l, taken, usedAssets, onChange, onClose }: { d: Data; l: LotForm; taken: Set<string>; usedAssets: Set<string>; onChange: (l: LotForm) => void; onClose: () => void }) {
    const [tab, setTab] = useState<Tab>('work'), put = (p: Partial<LotForm>) => onChange({ ...l, ...p }), rfp = (p: Partial<Lot['rfp']>) => put({ rfp: { ...l.rfp, ...p } }), flip = (list: string[], c: string, on: boolean) => (on ? [...list, c] : list.filter((x) => x !== c)), gaps = lotGaps(l as unknown as Lot);
    const area = (label: string, key: 'scope' | 'exclusions' | 'standards' | 'tests' | 'documents' | 'training' | 'warranty' | 'delivery', rows = 2, max = 2000) => <TextArea label={label} rows={rows} maxLength={max} value={l[key]} onChange={(e) => put({ [key]: e.target.value })} />;
    const assets = d.requests.filter((a) => a.status === 'planned' && (!usedAssets.has(a.code) || l.requests.includes(a.code))), waiting = d.requests.filter((a) => a.status === 'requested'), phase = d.phases.find((x) => x.id === l.phase), room = phase?.milestones.find((m) => m.wbs === l.wbs), offer = d.planItems.filter((i) => i.phase === l.phase && i.wbs === l.wbs && !l.lines.some((x) => x.planItem === i.id));
    const take = (list: typeof offer) => put({ lines: [...l.lines, ...list.map((i): PlanLine => ({ ...blankLine(i.kind), categoryCode: i.category, subcategoryCode: i.subcategory, requirement: i.name, technical: i.note, quantity: String(i.qty), uomCode: i.uom, budget: String(i.budget), dateRequired: i.needed >= todayIso() ? i.needed : '', planItem: i.id }))] });
    return (
        <div className='space-y-3'>
            <div className='sticky top-0 z-10 space-y-2 bg-page pb-2'><div className='flex items-center justify-between gap-2'><p className='min-w-0 truncate text-sm font-semibold text-ink'>{l.name || 'New lot'}</p><Button onClick={onClose}>Done</Button></div><Segmented label='Parts of the lot' value={tab} onChange={setTab} options={[{ value: 'work', label: 'Work' }, { value: 'spec', label: 'Specification' }, { value: 'offer', label: 'Proposal' }, { value: 'items', label: 'Items and budget' }]} /></div>
            {tab === 'work' && <>
                <Section title='The lot'><Field label='Name *' value={l.name} maxLength={120} onChange={(e) => put({ name: e.target.value })} />{area('Scope of work *', 'scope', 4, 6000)}{area('Not included', 'exclusions')}
                    {d.phases.length > 0 ? <><SelectField label='Phase *' value={l.phase} onChange={(e) => put({ phase: e.target.value, wbs: d.phases.find((x) => x.id === e.target.value)?.milestones.some((m) => m.wbs === l.wbs) ? l.wbs : '' })}><option value=''>Choose</option>{d.phases.filter((x) => x.status !== 'closed' || x.id === l.phase).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</SelectField><SelectField label='Cost milestone *' value={l.wbs} disabled={!l.phase} hint={room ? `${money(Math.round(Math.max(0, room.left)), d.currency)} left` : undefined} onChange={(e) => put({ wbs: e.target.value })}><option value=''>Choose</option>{phase?.milestones.map((m) => <option key={m.wbs} value={m.wbs}>{m.name}</option>)}</SelectField></>
                        : <SelectField label='Cost milestone *' value={l.wbs} onChange={(e) => put({ wbs: e.target.value })}><option value=''>Choose</option>{d.wbs.map((w) => <option key={w.code} value={w.code}>{w.name}, {money(w.budget)}</option>)}</SelectField>}
                    <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>Turnkey: one supplier takes it from supply to handover</span><Toggle label='Turnkey' checked={l.turnkey} onChange={(turnkey) => put({ turnkey })} /></div></Section>
                {GROUPS.map((g) => <Section key={g} title={g}>{d.scope.filter((s) => s.active && s.group === g).map((s) => <div key={s.code} className='flex min-h-11 items-center justify-between gap-3 text-sm'><span className={taken.has(s.code) && !l.covers.includes(s.code) ? 'text-muted' : 'text-ink'}>{s.label}{taken.has(s.code) && !l.covers.includes(s.code) ? ' (in another lot)' : ''}</span><Toggle label={s.label} checked={l.covers.includes(s.code)} onChange={(on) => put({ covers: flip(l.covers, s.code, on) })} /></div>)}</Section>)}
            </>}
            {tab === 'spec' && <>
                {(assets.length > 0 || waiting.length > 0) && <Section title='Planned assets in this lot'>{assets.map((a) => <div key={a.code} className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>{a.quantity} × {a.name}<span className='block text-xs text-muted'>{a.spec.length} specification(s) from the asset team</span></span><Toggle label={a.name} checked={l.requests.includes(a.code)} onChange={(on) => put({ requests: flip(l.requests, a.code, on), lines: on ? l.lines : l.lines.map((x) => (x.request === a.code ? { ...x, request: '' } : x)) })} /></div>)}{waiting.length > 0 && <p className='text-xs text-muted'>Still with the asset team: {waiting.map((a) => a.name).join(', ')}.</p>}</Section>}
                <Section title='Technical specification'><SpecEditor rows={l.spec} onChange={(spec) => put({ spec })} /></Section>
                <Section title='Quality and handover'>{area('Tests and acceptance *', 'tests', 2, 3000)}{area('Standards and codes', 'standards')}{area('Delivery and logistics', 'delivery', 2, 1000)}{area('Documents to hand over', 'documents')}{area('Training', 'training')}{area('Warranty and support', 'warranty', 2, 1000)}</Section>
            </>}
            {tab === 'offer' && <>
                <Section title='Contract'><SelectField label='Contract form *' value={l.form} onChange={(e) => put({ form: e.target.value })}><option value=''>Choose</option>{d.forms.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField><SelectField label='How it is bought *' value={l.method} onChange={(e) => put({ method: e.target.value })}><option value=''>Choose</option>{d.methods.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}</SelectField><Field label='Complete by *' type='date' min={todayIso()} value={l.completion} onChange={(e) => put({ completion: e.target.value })} /></Section>
                <Section title='Request for proposal' right={<Toggle label='Full proposal' checked={l.rfp.full} onChange={(full) => rfp({ full, criteria: l.rfp.criteria.length ? l.rfp.criteria : [{ code: 'SPEC', label: 'Meets the specification', weight: 40 }, { code: 'PLAN', label: 'Method, delivery plan and team', weight: 25 }, { code: 'RECORD', label: 'Experience with similar work', weight: 20 }, { code: 'SUPPORT', label: 'Support, spares and training', weight: 15 }] })} />}>
                    {!l.rfp.full ? <p className='text-sm text-soft'>Switch it on for a full proposal in two envelopes. Procurement may also ask for one by its own rules.</p> : <>
                        <TextArea label='What must a supplier prove? *' rows={2} maxLength={3000} value={l.rfp.qualification} onChange={(e) => rfp({ qualification: e.target.value })} /><TextArea label='What must the proposal contain? *' rows={2} maxLength={3000} value={l.rfp.submit} onChange={(e) => rfp({ submit: e.target.value })} /><TextArea label='Commercial terms' rows={2} maxLength={3000} value={l.rfp.terms} onChange={(e) => rfp({ terms: e.target.value })} />
                        <p className='text-sm font-semibold text-ink'>Scoring, {l.rfp.criteria.reduce((s, c) => s + c.weight, 0)} of 100</p>
                        {l.rfp.criteria.map((c, i) => <div key={i} className='flex items-end gap-2'><Field className='min-w-0 flex-1' label={`Criterion ${i + 1}`} value={c.label} maxLength={80} onChange={(e) => rfp({ criteria: l.rfp.criteria.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} /><Field className='w-20' label='Weight' inputMode='numeric' value={String(c.weight)} onChange={(e) => rfp({ criteria: l.rfp.criteria.map((x, k) => (k === i ? { ...x, weight: Number(e.target.value.replace(/\D/g, '')) || 0 } : x)) })} /><button type='button' aria-label={`Remove ${c.label}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => rfp({ criteria: l.rfp.criteria.filter((_, k) => k !== i) })}><Trash2 className='h-4 w-4' /></button></div>)}
                        {l.rfp.criteria.length < 15 && <Button variant='secondary' onClick={() => rfp({ criteria: [...l.rfp.criteria, { code: `C${Date.now().toString(36).slice(-5).toUpperCase()}`, label: '', weight: 0 }] })}><Plus className='h-4 w-4' /> Criterion</Button>}
                    </>}
                </Section>
            </>}
            {tab === 'items' && offer.length > 0 && <Section title='Planned for this milestone' right={<Button variant='secondary' onClick={() => take(offer)}>Take all</Button>}><ul className='divide-y divide-line'>{offer.map((i) => <li key={i.id} className='flex min-h-12 items-center justify-between gap-3 py-2 text-sm'><span className='min-w-0'><span className='block break-words text-ink'>{i.name}</span><span className='block text-xs text-soft'>{i.qty}, {money(i.budget, d.currency)}</span></span><Button variant='secondary' onClick={() => take([i])}>Take</Button></li>)}</ul></Section>}
            {tab === 'items' && <ItemsPlanner nodeId={d.nodeId} lines={l.lines} onChange={(lines) => put({ lines })} kinds={['service', 'asset', 'material']} planned={d.requests.filter((a) => l.requests.includes(a.code))} />}
            {gaps.length > 0 && <Section title='Still needed'><ul className='list-disc pl-5 text-sm text-soft'>{gaps.map((g) => <li key={g}>{g[0].toUpperCase() + g.slice(1)}</li>)}</ul></Section>}
        </div>
    );
}
