import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { useViewCurrency, type CurrencyInfo } from '../lib/viewCurrency';
import CurrencyView, { CurrencyNote } from '../components/CurrencyView';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { Screen, Segmented, messageOf } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import { Facts, Section, money, todayIso } from './PoExtras';
import { Check, JournalLink, LimitsButton, StepSheet, Steps, Tile, cleanQty, qtyText, when, type Limits, type StepRow } from './movementUi';

// A production order from the released recipe to finished stock: prepare, release, issue the material, record what was made,
// close. The cost of the order is always the balance of work in progress.

const API = '/api/org/pln/orders';
interface Part { no: number; number: string; name: string; uom: string; warehouseId: string; warehouseName: string; planned: number; issued: number; reserved: number; left: number; mine: boolean; issuedValue: number | null; plannedValue: number | null }
interface Out { no: number; at: string; byName: string; qty: number; scrap: number; batch: string; expiry: string; value: number | null; note: string; journalId: string; takenBack: number }
interface Order {
    id: string; status: string; statusLabel: string; version: number; test: boolean; skuId: string; skuName: string; uom: string; stockUom: string; qty: number; done: number; scrap: number; siteName: string; centreId: string; centreName: string; outputId: string; outputName: string; storeId: string; start: string; end: string; bomName: string; note: string; planId: string; currency: string;
    createdByName: string; createdAt: string; updatedAt: string; returnReason: string; planCost: number | null; wip: number | null; difference: { issued: number; output: number; total: number; price: number; use: number; pct: number } | null; components: Part[]; utilities: Array<{ code: string; uom: string; qty: number }>;
    issues: Array<{ no: number; kind: string; at: string; byName: string; receiverName: string; items: number; value: number | null; note: string; journalId: string }>; outputs: Out[]; steps: StepRow[]; closing: { note: string; byName: string; at: string; difference: number | null; journalId: string } | null; waitingFor: string;
    can: { edit: boolean; decide: boolean; issue: boolean; output: boolean; takeBack: boolean; close: boolean; cancel: boolean; why: string };
}
interface Row extends Order { late: boolean }
interface ListData { rows: Row[]; totals: { open: number; late: number; wip: number; difference: number; money: boolean }; view: CurrencyInfo; limits: Limits; can: { plan: boolean } }
interface One { order: Order; staff: Array<{ uid: string; name: string }>; overUsePct: number; overOutputPct: number }
const tone = (s: string) => (s === 'closed' ? 'brand' : s === 'cancelled' ? 'muted' : 'warn') as 'brand' | 'warn' | 'muted';
const COLS: Array<Column<Row>> = [
    { key: 'id', label: 'Order', value: (r) => r.id, render: (r) => <span className='font-semibold text-ink'>{r.id}{r.test ? ' (test)' : ''}</span> }, { key: 'sku', label: 'Product', value: (r) => r.skuName }, { key: 'status', label: 'Status', value: (r) => r.statusLabel, render: (r) => <Badge tone={r.late ? 'danger' : tone(r.status)}>{r.statusLabel}{r.late ? ', late' : ''}</Badge> },
    { key: 'qty', label: 'To make', type: 'number', value: (r) => r.qty }, { key: 'done', label: 'Made', type: 'number', value: (r) => r.done }, { key: 'scrap', label: 'Rejected', type: 'number', value: (r) => r.scrap }, { key: 'uom', label: 'Unit', value: (r) => r.uom }, { key: 'end', label: 'Finish', type: 'date', value: (r) => r.end }, { key: 'cc', label: 'Cost center', value: (r) => r.centreName },
    { key: 'cost', label: 'Planned cost', type: 'number', value: (r) => r.planCost }, { key: 'wip', label: 'Work in progress', type: 'number', value: (r) => r.wip }, { key: 'diff', label: 'Cost difference', type: 'number', value: (r) => (r.status === 'closed' ? r.difference?.total ?? null : null) }, { key: 'cur', label: 'Currency', value: (r) => (r.planCost === null ? '' : r.currency) }, { key: 'plan', label: 'Plan', value: (r) => r.planId, hidden: true }, { key: 'start', label: 'Start', type: 'date', value: (r) => r.start, hidden: true },
];

interface Preview { problems: string[]; planCost: number; currency: string; live: boolean; bomName: string; skuUom: string; components: Array<{ no: number; number: string; name: string; uom: string; warehouseName: string; planned: number; available: number; short: number; unitCost: number }>; utilities: Array<{ code: string; uom: string; qty: number }> }
interface Options { products: Array<{ id: string; name: string; uom: string }>; centres: Array<{ id: string; name: string; le: string }>; warehouses: Array<{ id: string; name: string; le: string }>; plans: Array<{ setId: string; title: string; skuId: string; qty: number; end: string }> }
function Prepare({ old, onBack, onDone }: { old?: Order; onBack: () => void; onDone: (id: string) => void }) {
    const { data, error } = useLoad(() => callBackend<Options>(`${API}/options`), []);
    const [f, setF] = useState({ plan: '', planId: old?.planId ?? '', skuId: old?.skuId ?? '', qty: old ? String(old.qty) : '', centreId: old?.centreId ?? '', storeId: old?.storeId ?? '', outputId: old?.outputId ?? '', start: old && old.start >= todayIso() ? old.start : todayIso(), end: old && old.end >= todayIso() ? old.end : todayIso(), note: old?.note ?? '' });
    const [pre, setPre] = useState<Preview | null>(null), [busy, setBusy] = useState(''), [problem, setProblem] = useState('');
    const set = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setPre(null); }, body = { ...f, qty: Number(f.qty), ...(old ? { id: old.id, version: old.version } : {}) };
    const product = data?.products.find((p) => p.id === f.skuId), le = data?.centres.find((c) => c.id === f.centreId)?.le, whs = (data?.warehouses ?? []).filter((w) => !le || w.le === le), full = !!f.skuId && Number(f.qty) > 0 && !!f.centreId && !!f.outputId && f.end >= f.start && f.end >= todayIso();
    const go = async (what: 'preview' | 'save') => { setBusy(what); setProblem(''); try { if (what === 'preview') setPre(await callBackend<Preview>(`${API}/preview`, body)); else { onDone((await callBackend<{ id: string }>(`${API}/save`, body)).id); return; } } catch (e) { setProblem(messageOf(e)); } setBusy(''); };
    return (
        <Screen title={old ? 'Correct the order' : 'New production order'} eyebrow='Production orders' onBack={onBack} actions={pre && !pre.problems.length ? <Button busy={busy === 'save'} onClick={() => void go('save')}>Send for release</Button> : <Button busy={busy === 'preview'} disabled={!full} onClick={() => void go('preview')}>Check the material</Button>}>
            {(problem || error) && <Alert tone='error'>{problem || error}</Alert>}
            {!data ? !error && <Spinner /> : <>
                {pre?.problems.map((x) => <Alert key={x} tone='warn'>{x}</Alert>)}
                {pre && !pre.problems.length && <Section title='Material of this order'>
                    <p className='text-sm text-soft'>{pre.bomName}. Planned cost {pre.live ? money(pre.planCost, pre.currency) : 'is not posted, because Finance is not live'}.</p>
                    <ul className='divide-y divide-line'>{pre.components.map((c) => <li key={c.no} className='flex items-start justify-between gap-3 py-2 text-sm'><span className='min-w-0 text-ink'>{c.number} {c.name}<span className='block text-xs text-muted'>{c.warehouseName}</span></span><span className='shrink-0 text-right text-ink'>{qtyText(c.planned, c.uom)}{c.short > 0 && <span className='block text-xs text-amber-400'>{qtyText(c.short)} short</span>}</span></li>)}</ul>
                    {pre.components.some((c) => c.short > 0) && <p className='text-xs text-muted'>You can send the order now. The missing material must arrive before it can be issued.</p>}
                    {pre.utilities.length > 0 && <p className='text-xs text-muted'>Utilities, not posted here: {pre.utilities.map((u) => `${u.code} ${qtyText(u.qty, u.uom)}`).join(', ')}.</p>}
                </Section>}
                <Section title='What to make'>
                    {!old && data.plans.length > 0 && <SelectField label='For a plan' value={f.plan} onChange={(e) => { const p = data.plans[Number(e.target.value)]; set(e.target.value === '' || !p ? { plan: '', planId: '' } : { plan: e.target.value, planId: p.setId, skuId: p.skuId, qty: String(p.qty), end: p.end >= todayIso() ? p.end : f.end }); }}><option value=''>No plan</option>{data.plans.map((p, i) => <option key={i} value={String(i)}>{p.title}: {data.products.find((x) => x.id === p.skuId)?.name ?? p.skuId}, {qtyText(p.qty)} by {p.end}</option>)}</SelectField>}
                    <SelectField label='Product *' value={f.skuId} onChange={(e) => set({ skuId: e.target.value, plan: '', planId: old ? f.planId : '' })}><option value=''>Choose</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</SelectField>
                    <Field label={`Quantity${product ? `, ${product.uom}` : ''} *`} inputMode='decimal' value={f.qty} onChange={(e) => set({ qty: cleanQty(e.target.value) })} />
                    <div className='grid grid-cols-2 gap-3'><Field label='Start *' type='date' value={f.start} onChange={(e) => set({ start: e.target.value })} /><Field label='Finish *' type='date' min={f.start} value={f.end} error={f.end < f.start ? 'Not before the start' : undefined} onChange={(e) => set({ end: e.target.value })} /></div>
                </Section>
                <Section title='Where'>
                    <SelectField label='Production cost center *' value={f.centreId} onChange={(e) => set({ centreId: e.target.value })}><option value=''>Choose</option>{data.centres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</SelectField>
                    <SelectField label='Store that supplies the material' value={f.storeId} hint='Used when the recipe names no warehouse' onChange={(e) => set({ storeId: e.target.value })}><option value=''>As in the recipe</option>{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</SelectField>
                    <SelectField label='Warehouse that receives the product *' value={f.outputId} onChange={(e) => set({ outputId: e.target.value })}><option value=''>Choose</option>{whs.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</SelectField>
                    <Field label='Note' value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} />
                </Section>
            </>}
        </Screen>
    );
}

function Material({ x, onClose, onDone }: { x: One; onClose: () => void; onDone: (m: string) => void }) {
    const d = x.order, [back, setBack] = useState(false), rows = d.components.filter((c) => c.mine && (!back || c.issued > 0)), start = (b: boolean) => Object.fromEntries(d.components.map((c) => [c.no, b || !c.left ? '' : String(c.left)]));
    const [q, setQ] = useState<Record<number, string>>(start(false)), [who, setWho] = useState(''), [note, setNote] = useState(''), [sure, setSure] = useState(false);
    const over = !back && rows.some((c) => c.issued + Number(q[c.no] || 0) > c.planned * (1 + x.overUsePct / 100) + 1e-9), bad = back && rows.some((c) => Number(q[c.no] || 0) > c.issued), some = rows.some((c) => Number(q[c.no] || 0) > 0), need = back || over;
    return (
        <StepSheet title={back ? 'Take material back' : 'Issue material'} action={back ? 'Take back' : 'Issue'} ready={some && !bad && !!who && sure && (!need || note.trim().length >= 10)} onClose={onClose} onDone={onDone}
            run={async () => { await callBackend(`${API}/issue`, { id: d.id, version: d.version, kind: back ? 'return' : 'issue', confirm: sure, receivedBy: who, note, lines: rows.filter((c) => Number(q[c.no] || 0) > 0).map((c) => ({ no: c.no, qty: Number(q[c.no]) })) }); return back ? 'Material is back in stock.' : 'Material issued.'; }}>
            {d.components.some((c) => c.issued > 0) && <Segmented label='Direction' value={back ? 'back' : 'out'} onChange={(v) => { setBack(v === 'back'); setQ(start(v === 'back')); }} options={[{ value: 'out', label: 'To production' }, { value: 'back', label: 'Back to store' }]} />}
            {rows.map((c) => <Field key={c.no} label={`${c.number} ${c.name}, ${c.uom}`} inputMode='decimal' value={q[c.no] ?? ''} hint={back ? `${qtyText(c.issued)} issued` : `${qtyText(c.planned)} in the recipe, ${qtyText(c.issued)} issued. ${c.warehouseName}`} error={back && Number(q[c.no] || 0) > c.issued ? `At most ${qtyText(c.issued)}` : undefined} onChange={(e) => setQ({ ...q, [c.no]: cleanQty(e.target.value) })} />)}
            <SelectField label={back ? 'Brought back by *' : 'Received by *'} value={who} onChange={(e) => setWho(e.target.value)}><option value=''>Choose</option>{x.staff.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}</SelectField>
            {(need || note) && <TextArea label={back ? 'Why does it come back? *' : `Why more than ${x.overUsePct}% over the recipe? *`} rows={2} maxLength={300} value={note} hint='At least 10 characters' onChange={(e) => setNote(e.target.value)} />}
            <Check checked={sure} onChange={setSure}>The quantities were handed over</Check>
        </StepSheet>
    );
}
function Output({ x, onClose, onDone }: { x: One; onClose: () => void; onDone: (m: string) => void }) {
    const d = x.order, rest = Math.max(0, d.qty - d.done), top = Math.max(0, Math.round((d.qty * (1 + x.overOutputPct / 100) - d.done) * 10000) / 10000), [f, setF] = useState({ qty: String(Math.round(rest * 10000) / 10000), scrap: '', batch: '', expiry: '', note: '' }), [sure, setSure] = useState(false);
    const q = Number(f.qty || 0), s = Number(f.scrap || 0);
    return (
        <StepSheet title='Record what was made' action='Record' ready={sure && q + s > 0 && q <= top && (!s || f.note.trim().length >= 10)} onClose={onClose} onDone={onDone} run={async () => `Recorded with batch ${(await callBackend<{ batch: string }>(`${API}/output`, { id: d.id, version: d.version, confirm: sure, ...f, qty: q, scrap: s })).batch}.`}>
            <div className='grid grid-cols-2 gap-3'><Field label={`Good, ${d.uom} *`} inputMode='decimal' value={f.qty} hint={`${qtyText(rest)} left to make`} error={q > top ? `At most ${qtyText(top)}` : undefined} onChange={(e) => setF({ ...f, qty: cleanQty(e.target.value) })} /><Field label={`Rejected, ${d.uom}`} inputMode='decimal' value={f.scrap} onChange={(e) => setF({ ...f, scrap: cleanQty(e.target.value) })} /></div>
            <Field label='Batch number' value={f.batch} maxLength={40} hint='Leave empty to get one automatically' onChange={(e) => setF({ ...f, batch: e.target.value.toUpperCase() })} />
            <Field label='Use before' type='date' min={todayIso()} value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })} />
            <TextArea label={s > 0 ? 'Why were units rejected? *' : 'Note'} rows={2} maxLength={300} value={f.note} hint={s > 0 ? 'At least 10 characters' : undefined} onChange={(e) => setF({ ...f, note: e.target.value })} />
            <Check checked={sure} onChange={setSure}>I counted the output</Check>
        </StepSheet>
    );
}
function TakeBack({ d, out, onClose, onDone }: { d: Order; out: Out; onClose: () => void; onDone: (m: string) => void }) {
    const left = out.qty - out.takenBack, [qty, setQty] = useState(String(left)), [note, setNote] = useState('');
    return (
        <StepSheet title={`Correct batch ${out.batch}`} action='Take back' ready={Number(qty) > 0 && Number(qty) <= left && note.trim().length >= 20} onClose={onClose} onDone={onDone} run={async () => { await callBackend(`${API}/output/take-back`, { id: d.id, version: d.version, no: out.no, qty: Number(qty), note }); return 'Corrected.'; }}>
            <Field label={`Quantity recorded too much, ${d.uom} *`} inputMode='decimal' value={qty} hint={`${qtyText(left)} recorded`} error={Number(qty) > left ? `At most ${qtyText(left)}` : undefined} onChange={(e) => setQty(cleanQty(e.target.value))} />
            <TextArea label='Reason *' rows={3} maxLength={300} value={note} hint='At least 20 characters' onChange={(e) => setNote(e.target.value)} />
        </StepSheet>
    );
}
function Difference({ d }: { d: Order }) {
    const x = d.difference;
    if (!x) return null;
    const more = (n: number) => (n > 0 ? `${money(n, d.currency)} more` : n < 0 ? `${money(-n, d.currency)} less` : 'None');
    return <Facts rows={[['Material issued', money(x.issued, d.currency)], ['Output at planned cost', money(x.output, d.currency)], ['Difference', `${more(x.total)}${x.pct ? `, ${Math.abs(x.pct)}%` : ''}`], ['From prices', more(x.price)], ['From use and rejects', more(x.use)]]} />;
}
function Detail({ id, base, notice, onNotice }: { id: string; base: string; notice: string; onNotice: (m: string) => void }) {
    const { data, error, reload } = useLoad(() => callBackend<One>(`${API}/get`, { id }), [id]);
    const [sheet, setSheet] = useState<'' | 'decide' | 'issue' | 'output' | 'close' | 'cancel' | 'edit'>(''), [fix, setFix] = useState<Out | null>(null), [note, setNote] = useState(''), [sure, setSure] = useState(false);
    const d = data?.order, done = (m: string) => { setSheet(''); setFix(null); setNote(''); setSure(false); onNotice(m); reload(); }, shut = () => { setSheet(''); setNote(''); setSure(false); }, n = note.trim().length;
    const cols = useMemo<Array<Column<Part>>>(() => [
        { key: 'name', label: 'Material', value: (c) => `${c.number} ${c.name}`, render: (c) => <span className='text-ink'>{c.number} {c.name}</span> }, { key: 'uom', label: 'Unit', value: (c) => c.uom }, { key: 'planned', label: 'Recipe', type: 'number', value: (c) => c.planned }, { key: 'issued', label: 'Issued', type: 'number', value: (c) => c.issued }, { key: 'reserved', label: 'Kept for this order', type: 'number', value: (c) => c.reserved }, { key: 'wh', label: 'Warehouse', value: (c) => c.warehouseName },
        { key: 'pv', label: 'Planned value', type: 'number', value: (c) => c.plannedValue }, { key: 'iv', label: 'Issued value', type: 'number', value: (c) => c.issuedValue },
    ], []);
    if (!data || !d) return <Screen title={id} eyebrow='Production orders' onBack={() => navigate(base)}>{error ? <Alert tone='error'>{error}</Alert> : <Spinner />}</Screen>;
    if (sheet === 'edit') return <Prepare old={d} onBack={shut} onDone={() => done('Sent for release.')} />;
    const review = d.status === 'cost_review', explain = d.done < d.qty || Math.abs(d.difference?.pct ?? 0) > data.overUsePct || !d.done;
    const decide = async (action: string) => { const r = await callBackend<{ status: string }>(`${API}/decide`, { id: d.id, version: d.version, action, note }); return r.status === 'released' ? 'Released. The available material is kept for this order.' : r.status === 'closed' ? 'Closed.' : action === 'return' ? 'Returned.' : 'Approved. The next level decides now.'; };
    return (
        <Screen title={d.skuName} eyebrow='Production orders' subtitle={`${d.id}, ${qtyText(d.qty, d.uom)}`} onBack={() => { onNotice(''); navigate(base); }}
            actions={<>{d.can.decide && <Button onClick={() => setSheet('decide')}>{review ? 'Decide' : 'Release'}</Button>}{d.can.edit && <Button onClick={() => setSheet('edit')}>Correct</Button>}{d.can.issue && <Button onClick={() => setSheet('issue')}>Material</Button>}{d.can.output && <Button onClick={() => setSheet('output')}>Output</Button>}{d.can.close && <Button variant={d.done >= d.qty ? 'primary' : 'secondary'} onClick={() => setSheet('close')}>Close</Button>}{d.can.cancel && <Button variant='secondary' onClick={() => setSheet('cancel')}>Cancel</Button>}</>}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {d.test && <Alert tone='warn'>Test order: no stock moves and nothing is posted.</Alert>}
            {d.returnReason && ['returned', 'in_progress'].includes(d.status) && <Alert tone='warn'>Returned: {d.returnReason}</Alert>}
            {d.can.why && <Alert tone='info'>{d.can.why}</Alert>}
            <Section title='Order' right={<Badge tone={tone(d.status)}>{d.statusLabel}</Badge>}>
                <div role='img' aria-label={`${qtyText(d.done)} of ${qtyText(d.qty)} made`} className='h-2 overflow-hidden rounded-full bg-line'><div className='h-full bg-brand' style={{ width: `${Math.min(100, (d.done / d.qty) * 100)}%` }} /></div>
                <Facts rows={[['Number', d.id], ['Made', `${qtyText(d.done)} of ${qtyText(d.qty, d.uom)}`], ['Rejected', d.scrap ? qtyText(d.scrap, d.uom) : ''], ['Start and finish', `${d.start} to ${d.end}`], ['Cost center', d.centreName], ['Product goes to', d.outputName], ['Recipe', d.bomName], ['Plan', d.planId], ['Prepared by', `${d.createdByName}, ${when(d.createdAt)}`], ['Note', d.note], ['Waiting for', d.waitingFor], ...(d.planCost === null ? [] : [['Planned cost', money(d.planCost, d.currency)], ['Work in progress', money(d.wip, d.currency)]] as Array<[string, string]>)].filter((r) => r[1]) as Array<[string, string]>} />
            </Section>
            <RichTable id='pln.order.parts' title='Material' fileName={`${d.id}-material`} columns={cols} rows={d.components} rowKey={(c) => String(c.no)} mobileRecordFields={['name', 'uom', 'planned', 'issued']} height='h-80' />
            {d.outputs.length > 0 && <Section title='Output'><ul className='divide-y divide-line'>{d.outputs.map((x) => <li key={x.no} className='flex items-start justify-between gap-3 py-2 text-sm'><span className='min-w-0 text-ink'>{qtyText(x.qty - x.takenBack, d.uom)}, batch {x.batch}<span className='block text-xs text-muted'>{x.byName}, {when(x.at)}{x.scrap ? `, ${qtyText(x.scrap)} rejected` : ''}{x.takenBack ? `, ${qtyText(x.takenBack)} taken back` : ''}{x.expiry ? `, use before ${x.expiry}` : ''}</span>{x.note && <span className='block text-xs text-muted'>{x.note}</span>}<JournalLink id={x.journalId} /></span>{d.can.takeBack && x.qty > x.takenBack && <Button variant='secondary' onClick={() => setFix(x)}>Correct</Button>}</li>)}</ul></Section>}
            {d.issues.length > 0 && <Section title='Material handed over'><ul className='divide-y divide-line'>{d.issues.map((x) => <li key={x.no} className='py-2 text-sm text-ink'>{x.kind === 'return' ? 'Back to store' : 'To production'}: {x.items} material{x.items === 1 ? '' : 's'}{x.value !== null && `, ${money(Math.abs(x.value), d.currency)}`}<span className='block text-xs text-muted'>{x.byName} with {x.receiverName}, {when(x.at)}{x.note ? `. ${x.note}` : ''}</span><JournalLink id={x.journalId} /></li>)}</ul></Section>}
            {d.difference && d.issues.length > 0 && <Section title='Cost so far'><Difference d={d} />{d.closing && <p className='text-sm text-soft'>{d.closing.note}</p>}{d.closing && <JournalLink id={d.closing.journalId} />}</Section>}
            {d.steps.length > 0 && <Section title={review ? 'Approval of the cost difference' : 'Approval'}><Steps steps={d.steps} /></Section>}
            {d.utilities.length > 0 && <Section title='Utilities in the recipe'><Facts rows={d.utilities.map((u) => [u.code, qtyText(u.qty, u.uom)])} /><p className='text-xs text-muted'>Their cost arrives with the supplier invoice.</p></Section>}
            {sheet === 'issue' && <Material x={data} onClose={shut} onDone={done} />}
            {sheet === 'output' && <Output x={data} onClose={shut} onDone={done} />}
            {fix && <TakeBack d={d} out={fix} onClose={() => setFix(null)} onDone={done} />}
            {sheet === 'decide' && <StepSheet title={review ? 'Approve the cost difference' : 'Release the order'} action={review ? 'Approve' : 'Release'} ready run={() => decide('approve')} second={{ label: 'Return', ready: n >= 10, run: () => decide('return') }} onClose={shut} onDone={done}>
                {review ? <><Difference d={d} /><p className='text-sm text-soft'>{d.closing?.byName}: {d.closing?.note}</p></> : <Facts rows={[['Product', d.skuName], ['Quantity', qtyText(d.qty, d.uom)], ['Planned cost', money(d.planCost, d.currency)], ['Finish', d.end]]} />}
                <TextArea label='Note' rows={2} maxLength={400} value={note} hint='To return it, give a reason of 10 characters or more.' onChange={(e) => setNote(e.target.value)} />
            </StepSheet>}
            {sheet === 'close' && <StepSheet title='Close the order' action='Close' ready={sure && (!explain || n >= 20)} onClose={shut} onDone={done} run={async () => ((await callBackend<{ status: string }>(`${API}/close`, { id: d.id, version: d.version, confirm: sure, note })).status === 'closed' ? 'Closed.' : 'The cost difference was sent for approval.')}>
                <Difference d={d} />
                <TextArea label={explain ? 'Explain the difference to the plan *' : 'Note'} rows={3} maxLength={400} value={note} hint={explain ? 'At least 20 characters' : undefined} onChange={(e) => setNote(e.target.value)} />
                <Check checked={sure} onChange={setSure}>Unused material went back to the store</Check>
            </StepSheet>}
            {sheet === 'cancel' && <StepSheet title='Cancel the order' action='Cancel order' ready={n >= 10} onClose={shut} onDone={done} run={async () => { await callBackend(`${API}/cancel`, { id: d.id, version: d.version, note }); return 'Cancelled. The reserved material is free again.'; }}><TextArea label='Reason *' rows={2} maxLength={300} value={note} hint='At least 10 characters' onChange={(e) => setNote(e.target.value)} /></StepSheet>}
        </Screen>
    );
}
/** `store` is the view of the warehouse: the same orders, opened from Inventory. */
export default function ProductionOrders({ id, store }: { id?: string; store?: boolean }) {
    const [notice, setNotice] = useState(''), base = `organization_home/${store ? 'production_issue' : 'production_orders'}`;
    if (id === 'new') return <Prepare onBack={() => navigate(base)} onDone={(x) => { setNotice('Sent for release.'); navigate(`${base}/${x}`); }} />;
    return id ? <Detail key={id} id={id} base={base} notice={notice} onNotice={setNotice} /> : <List base={base} store={store} notice={notice} onNotice={setNotice} />;
}
function List({ base, store, notice, onNotice }: { base: string; store?: boolean; notice: string; onNotice: (m: string) => void }) {
    const choice = useViewCurrency(), { data, error, loading, reload } = useLoad(() => callBackend<ListData>(`${API}/list`, { ...choice }), [choice.viewCurrency, choice.rateBasis]);
    return (
        <Screen title={store ? 'Issue to production' : 'Production orders'} subtitle={store ? 'Material for released orders' : 'From the recipe to finished stock'} onBack={() => navigate('organization_home')} actions={data && !store && <>{data.can.plan && <Button onClick={() => navigate(`${base}/new`)}><Plus className='h-4 w-4' /> New order</Button>}<LimitsButton limits={data.limits} api={`${API}/limits`} onDone={(m) => { onNotice(m); reload(); }} /></>}>
            {error && <Alert tone='error'>{error}</Alert>}{notice && <Alert tone='success'>{notice}</Alert>}
            {!data ? loading && <Spinner /> : <>
                {!store && data.totals.money && <div className='flex justify-end'><CurrencyView info={data.view} /></div>}
                {!store && <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'><Tile label='Open' value={String(data.totals.open)} /><Tile label='Late' value={String(data.totals.late)} tone={data.totals.late ? 'text-red-400' : ''} />{data.totals.money && <><Tile label='Work in progress' value={money(data.totals.wip, data.view.currency)} /><Tile label='Cost difference, closed orders' value={money(data.totals.difference, data.view.currency)} /></>}</div>}
                <CurrencyNote info={data.view} />
                <RichTable id={store ? 'pln.orders.store' : 'pln.orders'} title='Production orders' fileName='production-orders' columns={COLS} rows={store ? data.rows.filter((r) => ['released', 'in_progress'].includes(r.status)) : data.rows} rowKey={(r) => r.id} onRowClick={(r) => { onNotice(''); navigate(`${base}/${r.id}`); }} mobileRecordFields={['id', 'sku', 'status', 'done']} empty={store ? 'No released order waits for material.' : 'No production order yet. Prepare one from a released recipe.'} />
            </>}
        </Screen>
    );
}
