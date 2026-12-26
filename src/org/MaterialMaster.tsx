import { useEffect, useRef, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner } from '../admin/kit';
import { messageOf, useConfirm } from '../components/screen';
import { StepSection } from './materialCreateUi';

// The material behind a purchase: the same specification is the same material, and a new one is approved before it is bought.

interface Hit { id: string; number: string; name: string; state: 'registered' | 'waiting'; score: number; stocked: boolean; differ: Array<{ name: string; theirs: string }> }
interface Choices { warehouses: Array<{ id: string; name: string }>; conditions: Array<{ code: string; label: string }>; proposed: string }
interface Match { ready: boolean; forced: number; warehouse: boolean; hits: Hit[]; choices: Choices | null }
export interface MasterWait { kind: 'creation' | 'extension'; id: string; number: string }
const API = '/api/org/procurement/req';

/** Finds a registered material by number or name. */
export function MaterialFind({ label = 'Find the material by number or name', categoryCode, subcategoryCode = '', onPick }: { label?: string; categoryCode: string; subcategoryCode?: string; onPick: (m: { code: string; name: string; subcategoryCode: string; uomCode?: string }) => void }) {
    const [q, setQ] = useState(''), [items, setItems] = useState<Array<{ code: string; name: string; subcategoryCode: string }> | null>(null), [error, setError] = useState(''), seq = useRef(0);
    useEffect(() => {
        const text = q.trim(), mine = ++seq.current;
        if (text.length < 2) { setItems(null); setError(''); return; }
        const timer = setTimeout(() => void callBackend<{ items: Array<{ code: string; name: string; subcategoryCode: string; uomCode?: string }> }>(`${API}/materials/find`, { q: text, categoryCode, subcategoryCode })
            .then((r) => { if (mine === seq.current) { setItems(r.items); setError(''); } }).catch((e) => { if (mine === seq.current) setError(messageOf(e)); }), 300);
        return () => clearTimeout(timer);
    }, [q, categoryCode, subcategoryCode]);
    return (
        <div className='space-y-1'>
            <Field label={label} value={q} onChange={(e) => setQ(e.target.value)} placeholder='Type at least 2 characters' />
            {error && <p className='text-xs text-red-500'>{error}</p>}
            {items && !items.length && <p className='text-xs text-muted'>No registered material found.</p>}
            {!!items?.length && <ul className='max-h-56 divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line bg-page'>{items.map((m) => (
                <li key={m.code}><button type='button' onClick={() => { onPick(m); setQ(''); setItems(null); }} className='flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink active:bg-panel'><Search className='h-4 w-4 shrink-0 text-muted' /><span className='min-w-0 flex-1 break-words'>{m.name}</span></button></li>
            ))}</ul>}
        </div>
    );
}

/** Where a new material is kept and how. A single answer is already filled in. */
function NewMaterialFields({ choices, value, onChange }: { choices: Choices; value: { warehouseId: string; condition: string }; onChange: (v: { warehouseId: string; condition: string }) => void }) {
    return (
        <div className='grid gap-3 sm:grid-cols-2'>
            {!choices.warehouses.length && <Alert tone='warn'>No warehouse holds this category. Ask the warehouse administrator to add it.</Alert>}
            {choices.warehouses.length > 1 && <SelectField id='new-mat-wh' label='Kept in warehouse' required value={value.warehouseId} onChange={(e) => onChange({ ...value, warehouseId: e.target.value })}><option value=''>Choose</option>{choices.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</SelectField>}
            <SelectField id='new-mat-cond' label='Storage condition' required value={value.condition} onChange={(e) => onChange({ ...value, condition: e.target.value })}><option value=''>Choose</option>{choices.conditions.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</SelectField>
        </div>
    );
}
const start = (c: Choices | null) => ({ warehouseId: c?.warehouses.length === 1 ? c.warehouses[0].id : '', condition: c?.proposed ?? '' });
const SURE = 'The specification is complete and correct, and no registered material fits.';

/** In the technical step: compares while the attributes are typed, and says what will be bought. */
export function MasterMatch({ itemCode, attributes, costCenterId, wait, busy, onAct }: { itemCode: string; attributes: Record<string, unknown>; costCenterId: string; wait?: MasterWait | null; busy: boolean; onAct: (action: 'use' | 'create' | 'extend', body?: Record<string, unknown>) => Promise<void> }) {
    const [match, setMatch] = useState<Match | null>(null), [error, setError] = useState(''), [form, setForm] = useState(start(null)), seq = useRef(0), key = JSON.stringify(attributes), confirm = useConfirm();
    useEffect(() => {
        const mine = ++seq.current;
        const timer = setTimeout(() => void callBackend<Match>(`${API}/materials/match`, { itemCode, attributes, costCenterId })
            .then((r) => { if (mine !== seq.current) return; setMatch(r); setError(''); setForm((f) => (f.condition || f.warehouseId ? f : start(r.choices))); }).catch((e) => { if (mine === seq.current) setError(messageOf(e)); }), 500);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [itemCode, key, costCenterId, wait?.id]);
    const top = match?.hits[0], same = match && top && top.score > match.forced ? top : null, near = match?.hits.filter((h) => h.state === 'registered' && h.score >= 50 && h.score <= match.forced) ?? [];
    return (
        <StepSection title='Material in the master data'>
            {error ? <Alert tone='error'>{error}</Alert> : !match ? <Spinner /> : !match.ready ? <p className='text-sm text-muted'>Fill in the mandatory attributes to find the material.</p> : same?.state === 'registered' ? (
                <div className='space-y-3'>
                    <p className='flex items-start gap-2 text-sm text-ink'><Check className='mt-0.5 h-5 w-5 shrink-0 text-emerald-600' /><span><b>{same.number}</b> {same.name}. {same.score}% the same, so this material is bought.</span></p>
                    {match.warehouse && !same.stocked && <ExtensionAsk wait={wait} number={same.number} busy={busy} onAct={() => onAct('extend')} />}
                </div>
            ) : same ? <Alert tone='info'>Requested as {same.id}. It waits for approval in the Materials Master, and this item can be submitted afterwards.</Alert> : (
                <div className='space-y-3'>
                    {near.length > 0 && <div className='space-y-2'><p className='text-sm text-soft'>Closest registered materials</p>{near.map((h) => (
                        <div key={h.id} className='flex items-start justify-between gap-2 rounded-xl border border-line bg-page p-3'>
                            <div className='min-w-0 text-sm text-ink'><p className='break-words'><b>{h.number}</b> {h.name}</p><p className='break-words text-xs text-muted'>{h.score}% the same{h.differ.length ? `. Differs: ${h.differ.map((x) => `${x.name} ${x.theirs || 'empty'}`).join(', ')}` : ''}</p></div>
                            <Button variant='secondary' disabled={busy} onClick={() => confirm.ask({ title: `Use ${h.number}`, message: `The item becomes ${h.name}. The attributes you typed are replaced by that material.`, confirmLabel: 'Use this material' }, () => onAct('use', { materialId: h.id, name: h.name }))}>Use</Button>
                        </div>
                    ))}</div>}
                    <p className='text-sm text-ink'>{near.length ? 'None fits? Request a new material.' : 'This material is not registered yet.'}</p>
                    {match.choices && <NewMaterialFields choices={match.choices} value={form} onChange={setForm} />}
                    <Button className='w-full sm:w-auto' disabled={busy || !form.condition || !form.warehouseId} onClick={() => confirm.ask({ title: 'Request a new material', message: 'The Materials Master approvers decide. You submit this requirement after the approval.', confirmLabel: 'Request material', acknowledge: SURE }, () => onAct('create', { ...form, confirm: true }))}>Request new material</Button>
                </div>
            )}
            {confirm.sheet}
        </StepSection>
    );
}
export function ExtensionAsk({ wait, number, busy, onAct }: { wait?: MasterWait | null; number: string; busy: boolean; onAct: () => Promise<void> }) {
    if (wait?.id) return <Alert tone='info'>{number} waits for approval in the delivery warehouse ({wait.id}).</Alert>;
    return <div className='space-y-2'><p className='text-sm text-ink'>{number} is not set up in the delivery warehouse yet.</p><Button disabled={busy} onClick={() => void onAct()}>Ask for it in this warehouse</Button></div>;
}

// ----- At receipt: a line that still has no material -----

export interface LineGap { materialWhy?: string; materialFix?: string; materialWaiting?: string }
export function LineMaterialFix({ poId, no, gap, categoryCode, subcategoryCode, onDone }: { poId: string; no: number; gap: LineGap; categoryCode: string; subcategoryCode: string; onDone: () => void }) {
    const [choices, setChoices] = useState<Choices | null>(null), [form, setForm] = useState(start(null)), [pick, setPick] = useState<{ code: string; name: string } | null>(null), [reason, setReason] = useState(''), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
    const call = <T,>(body: Record<string, unknown>) => callBackend<T>('/api/org/procurement/orders/line/material', { id: poId, no, ...body });
    const run = async (fn: () => Promise<unknown>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } };
    const begin = () => run(async () => { if (gap.materialFix === 'create') { const r = await call<{ choices: Choices | null }>({ action: '' }); setChoices(r.choices); setForm(start(r.choices)); } setOpen(true); });
    const send = (body: Record<string, unknown>) => run(async () => { await call({ action: gap.materialFix, confirm: true, ...body }); setOpen(false); onDone(); });
    const LABEL: Record<string, string> = { create: 'Request the material', extend: 'Ask for it in this warehouse', identify: 'Name the material' };
    return (
        <div className='space-y-3 rounded-xl border border-amber-500 bg-page p-3'>
            <p className='break-words text-sm text-ink'>{gap.materialWhy}</p>
            {error && <Alert tone='error'>{error}</Alert>}
            {gap.materialWaiting ? <Badge tone='warn'>Waiting for approval</Badge> : gap.materialFix && !open ? <Button variant='secondary' busy={busy} onClick={() => void (gap.materialFix === 'extend' ? send({}) : begin())}>{LABEL[gap.materialFix]}</Button> : null}
            {open && gap.materialFix === 'create' && choices && <><NewMaterialFields choices={choices} value={form} onChange={setForm} /><Button busy={busy} disabled={!form.condition} onClick={() => void send(form)}>Send for approval</Button></>}
            {open && gap.materialFix === 'identify' && <>
                {pick ? <p className='text-sm font-semibold text-ink'>{pick.name}</p> : <MaterialFind categoryCode={categoryCode} subcategoryCode={subcategoryCode} onPick={setPick} />}
                <TextArea label='How do you know it is this material?' rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
                <Button busy={busy} disabled={!pick || reason.trim().length < 10} onClick={() => void send({ materialId: pick!.code, reason })}>Save the material</Button>
            </>}
        </div>
    );
}
