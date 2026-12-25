import { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import StepNav from '../components/StepNav';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { Screen, messageOf, useConfirm } from '../components/screen';
import { SignedCopyButton } from './SignedCopy';
import { Facts, FilePick, Section, todayIso } from './PoExtras';
import { openStored, type Upload } from './fileTools';
import { CLASS_LABEL, LEVELS_DEFAULT, UNIT_LABEL, WEEK_DAYS, WORK_DEFAULT, readTerms, type HourClass, type RateUnit, type Terms } from '../shared/serviceRates';

// Service terms (STM_########): the rate card with overtime and double overtime, the rules of working time and the
// service levels agreed with one supplier. One person prepares them, another compares them with the signed agreement.

const BASE = 'organization_home/service_terms', API = '/api/org/procurement/terms';
interface Row { id: string; title: string; vendorId: string; vendorName: string; ref: string; state: string; stateLabel: string; validFrom: string; validTo: string; currency: string; rates: number; levels: number }
interface Full extends Row {
    terms: Terms; categoryKeys: string[]; paymentTermsCode: string; paymentTermsLabel: string; notes: string; files: Array<{ id: string; name: string }>; replaces: string; moves: Array<{ name: string; was: number | null; now: number; pct: number | null }>;
    returnReason: string; endReason: string; preparedBy: string; approvedByName: string; approvedAt: string; history: Array<{ at: string; byName: string; action: string; note: string }>; can: { edit: boolean; submit: boolean; decide: boolean; why: string; end: boolean };
}
interface Options { currency: string; currencies: string[]; paymentTerms: Array<{ code: string; label: string }>; vendors: Array<{ id: string; name: string; currency: string; paymentTermsCode: string; categories: Array<{ key: string; label: string }> }> }
const tone = (s: string): 'brand' | 'muted' | 'danger' | 'warn' => (['approved', 'active'].includes(s) ? 'brand' : ['pending_approval', 'returned'].includes(s) ? 'warn' : 'muted');
const m = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const COLUMNS: Array<Column<Row>> = [
    { key: 'title', label: 'Terms', value: (r) => r.title }, { key: 'vendor', label: 'Supplier', value: (r) => r.vendorName }, { key: 'state', label: 'Status', value: (r) => r.stateLabel, render: (r) => <Badge tone={tone(r.state)}>{r.stateLabel}</Badge> },
    { key: 'from', label: 'From', type: 'date', value: (r) => r.validFrom }, { key: 'to', label: 'Until', type: 'date', value: (r) => r.validTo }, { key: 'currency', label: 'Currency', value: (r) => r.currency }, { key: 'id', label: 'Number', value: (r) => r.id }, { key: 'ref', label: 'Reference', value: (r) => r.ref, hidden: true },
];
/** The list, on its own page or inside one supplier. */
export function TermsList({ vendorId, height }: { vendorId?: string; height?: string }) {
    const { data, error, loading } = useLoad(() => callBackend<{ rows: Row[]; allowed: boolean; can: { create: boolean } }>(`${API}/list`, { vendorId }), [vendorId]);
    if (loading && !data) return <Spinner />;
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!data?.allowed) return <Alert tone='info'>You need the right to see service terms or purchase orders.</Alert>;
    return <RichTable<Row> id={vendorId ? 'prc.vendor.terms' : 'prc.terms.list'} title='Service terms' columns={vendorId ? COLUMNS.filter((c) => c.key !== 'vendor') : COLUMNS} rows={data.rows} rowKey={(r) => r.id} onRowClick={(r) => navigate(`${BASE}/${r.id}`)} empty={data.can.create ? 'No service terms yet. Add the rate card of a supplier.' : 'No service terms yet.'} fileName='service-terms' height={height ?? 'h-full'} mobileRecordFields={['title', 'state']}
        actions={vendorId && data.can.create ? <Button onClick={() => navigate(`${BASE}/new/${vendorId}`)}><Plus className='h-4 w-4' /> Rate card</Button> : undefined} />;
}
export default function ServiceTerms({ id, sub }: { id?: string; sub?: string }) {
    if (id === 'new') return <Editor key={`new${sub ?? ''}`} vendorId={/^VND/.test(sub ?? '') ? sub : ''} replaces={/^STM_/.test(sub ?? '') ? sub : ''} />;
    if (id && sub === 'edit') return <Editor key={id} id={id} />;
    if (id) return <Detail key={id} id={id} />;
    return <Screen title='Service terms' subtitle='Rate cards, overtime and service levels' onBack={() => navigate('organization_home')} actions={<NewButton />} bodyFlush><TermsList /></Screen>;
}
function NewButton() { const { data } = useLoad(() => callBackend<{ can: { create: boolean } }>(`${API}/list`, {})); return data?.can.create ? <Button onClick={() => navigate(`${BASE}/new`)}><Plus className='h-4 w-4' /> New</Button> : null; }

/** Rates, working time and service levels, read only. Also shown on an order that uses them. */
export function TermsView({ t }: { t: Terms }) {
    const w = t.work, hourly = t.rates.filter((r) => r.unit === 'hour'), other = t.rates.filter((r) => r.unit !== 'hour');
    return (
        <>
            <Section title={`Rates in ${t.currency}`}>
                <ul className='divide-y divide-line'>
                    {hourly.map((r) => <li key={r.code} className='py-2 text-sm'><p className='font-medium text-ink'>{r.name}</p><dl className='mt-1 grid grid-cols-3 gap-2 text-xs'>{([['Normal', r.normal], ['Overtime', r.overtime], ['Double', r.double]] as const).map(([l, v]) => <div key={l}><dt className='text-muted'>{l}</dt><dd className='tabular-nums text-ink'>{m(v)}</dd></div>)}</dl>{r.minHours > 0 && <p className='mt-1 text-xs text-muted'>At least {r.minHours} h paid for each shift</p>}</li>)}
                    {other.map((r) => <li key={r.code} className='flex justify-between gap-3 py-2 text-sm'><span className='min-w-0'><span className='block text-ink'>{r.name}</span><span className='text-xs text-muted'>{UNIT_LABEL[r.unit]}</span></span><span className='tabular-nums'>{m(r.normal)}</span></li>)}
                </ul>
                {t.materialPct > 0 && <p className='text-xs text-muted'>{t.materialPct}% is added on materials.</p>}
            </Section>
            <Section title='Working time'>
                <Facts rows={[['Normal day', `${w.from} to ${w.to}, up to ${w.dayHours} h`], ['Overtime', `Next ${w.overtimeHours} h a day${w.weekHours ? `, and above ${w.weekHours} h a week` : ''}${w.outsideIsOvertime ? ', and outside the normal day' : ''}`], ['Double overtime', 'All further hours of the day'], ['Rest days', w.restDays.length ? `${w.restDays.map((d) => WEEK_DAYS[d]).join(', ')} (${CLASS_LABEL[w.restClass].toLowerCase()})` : 'None'], ['Public holidays', w.holidays.length ? `${w.holidays.length} listed (${CLASS_LABEL[w.holidayClass].toLowerCase()})` : 'None listed'], ['Rounded to', `${w.roundMin} min`]]} />
            </Section>
            <Section title='Service levels'>
                <ul className='divide-y divide-line'>{t.levels.map((l) => <li key={l.code} className='py-2 text-sm'><p className='font-medium text-ink'>{l.name}</p><dl className='mt-1 grid grid-cols-3 gap-2 text-xs'>{([['Respond', l.respond], ['Arrive', l.arrive], ['Finish', l.finish]] as const).map(([k, v]) => <div key={k}><dt className='text-muted'>{k}</dt><dd className='text-ink'>{v ? `${v} h` : 'Not agreed'}</dd></div>)}</dl></li>)}</ul>
                <p className='text-xs text-muted'>{t.clock === 'working' ? 'Only normal working time counts.' : 'Every hour counts, day and night.'} Target: {t.targetPct}% kept. A missed time counts in the supplier's performance only.</p>
            </Section>
        </>
    );
}

function Detail({ id }: { id: string }) {
    const { data: v, error, loading, reload } = useLoad(() => callBackend<Full>(`${API}/get`, { id }), [id]), [notice, setNotice] = useState(''), [problem, setProblem] = useState(''), confirm = useConfirm();
    if (loading && !v) return <Spinner />;
    if (error || !v) return <Screen title='Service terms' onBack={() => navigate(BASE)}><Alert tone='error'>{error || 'Not found.'}</Alert></Screen>;
    const act = (path: string, body: object, done: string) => async (reason: string) => { await callBackend(`${API}/${path}`, { id, reason, confirm: true, ...body }); setNotice(done); reload(); };
    const primary = v.can.decide ? <Button onClick={() => confirm.ask({ title: 'Approve the terms', message: `${v.vendorName}: ${v.title}, ${v.validFrom} to ${v.validTo}. Orders can use these rates from then on.`, confirmLabel: 'Approve', acknowledge: 'I compared the rates, overtime rules and service levels with the signed agreement.' }, act('decide', { action: 'approve' }, 'Approved.'))}>Approve</Button>
        : v.can.submit ? <Button onClick={() => confirm.ask({ title: 'Send for approval', message: 'Another person compares the terms with the signed agreement.', confirmLabel: 'Send', acknowledge: 'The rates and times equal the signed agreement.' }, act('submit', {}, 'Sent for approval.'))}>Send for approval</Button> : <SignedCopyButton kind='service_terms' id={id} compact />;
    return (
        <Screen title={v.title} subtitle={`${id} · ${v.vendorName}`} onBack={() => navigate(BASE)} actions={primary}>
            {notice && <Alert tone='success'>{notice}</Alert>}{problem && <Alert tone='error'>{problem}</Alert>}
            {v.returnReason && <Alert tone='warn'>Returned: {v.returnReason}</Alert>}{v.endReason && <Alert tone='info'>Ended: {v.endReason}</Alert>}{v.can.why && <Alert tone='info'>{v.can.why}</Alert>}
            <Section title='Agreement' right={<Badge tone={tone(v.state)}>{v.stateLabel}</Badge>}>
                <Facts rows={[['Supplier', <button key='v' type='button' className='min-h-11 text-left text-brand' onClick={() => navigate(`organization_home/procurement_vendors/${v.vendorId}`)}>{v.vendorName}</button>], ['Valid', `${v.validFrom} to ${v.validTo}`], ['Payment terms', v.paymentTermsLabel], ['Reference', v.ref || 'None'], ['Services', v.categoryKeys.length ? `${v.categoryKeys.length} chosen` : 'All it is approved for'], ['Prepared by', v.preparedBy], ['Approved by', v.approvedByName || 'Not yet']]} />
                {v.files.map((f) => <Button key={f.id} variant='secondary' onClick={() => void openStored(`${API}/file`, { id, fileId: f.id }).catch((e) => setProblem(messageOf(e)))}>Open the signed agreement</Button>)}
                {v.notes && <p className='whitespace-pre-line text-sm text-soft'>{v.notes}</p>}
            </Section>
            {v.moves.length > 0 && <Section title={`Change against ${v.replaces}`}><ul className='divide-y divide-line text-sm'>{v.moves.map((x) => <li key={x.name} className='flex justify-between gap-3 py-2'><span className='text-ink'>{x.name}</span><span className='tabular-nums text-soft'>{x.was === null ? 'New' : `${m(x.was)} to ${m(x.now)} (${x.pct! > 0 ? '+' : ''}${x.pct}%)`}</span></li>)}</ul></Section>}
            <TermsView t={v.terms} />
            <div className='flex flex-wrap gap-2'>
                {v.can.edit && <Button variant='secondary' onClick={() => navigate(`${BASE}/${id}/edit`)}><Pencil className='h-4 w-4' /> Edit</Button>}
                {v.can.decide && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Return the terms', message: v.title, confirmLabel: 'Return', reason: { label: 'What must change', minLength: 10 } }, act('decide', { action: 'return' }, 'Returned.'))}>Return</Button>}
                {['active', 'expired'].includes(v.state) ? <Button variant='secondary' onClick={() => navigate(`${BASE}/new/${id}`)}>Prepare new terms</Button> : null}
                {v.can.end && <Button variant='danger' onClick={() => confirm.ask({ title: 'End the terms', message: 'No new order can use them. Running orders keep the rates they were approved with.', confirmLabel: 'End', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, act('end', {}, 'Ended.'))}>End now</Button>}
            </div>
            <Section title='History'><ul className='divide-y divide-line text-sm'>{[...v.history].reverse().map((h, i) => <li key={i} className='py-2'><p className='text-ink'>{h.action}</p><p className='text-xs text-muted'>{new Date(h.at).toLocaleString()} · {h.byName}{h.note ? ` · ${h.note}` : ''}</p></li>)}</ul></Section>
            {confirm.sheet}
        </Screen>
    );
}

// ----- Editor, in four short steps -----

type RateRow = { name: string; unit: RateUnit; normal: string; overtime: string; double: string; minHours: string };
type LevelRow = { name: string; respond: string; arrive: string; finish: string };
interface Form { vendorId: string; title: string; ref: string; validFrom: string; validTo: string; categoryKeys: string[]; paymentTermsCode: string; notes: string; currency: string; rates: RateRow[]; work: Terms['work']; levels: LevelRow[]; clock: Terms['clock']; targetPct: string; materialPct: string }
const n = (v: string) => v.replace(/[^\d.]/g, ''), t0 = (x: number) => (x ? String(x) : '');
const STEPS = [{ key: 'who', label: 'Supplier and period' }, { key: 'rates', label: 'Rates' }, { key: 'work', label: 'Overtime' }, { key: 'levels', label: 'Service levels' }];
const formOf = (v: Full | null, o: Options, vendorId: string, copy: boolean): Form => {
    const t = v?.terms, s = o.vendors.find((x) => x.id === (v?.vendorId ?? vendorId));
    return {
        vendorId: v?.vendorId ?? vendorId, title: v?.title ?? '', ref: copy ? '' : v?.ref ?? '', validFrom: copy ? '' : v?.validFrom ?? todayIso(), validTo: copy ? '' : v?.validTo ?? '', categoryKeys: v?.categoryKeys ?? [], paymentTermsCode: v?.paymentTermsCode ?? s?.paymentTermsCode ?? '', notes: v?.notes ?? '', currency: t?.currency ?? s?.currency ?? o.currency,
        rates: t ? t.rates.map((r) => ({ name: r.name, unit: r.unit, normal: String(r.normal), overtime: t0(r.overtime), double: t0(r.double), minHours: t0(r.minHours) })) : [{ name: '', unit: 'hour', normal: '', overtime: '', double: '', minHours: '' }],
        work: t?.work ?? WORK_DEFAULT, levels: (t?.levels ?? LEVELS_DEFAULT).map((l) => ({ name: l.name, respond: t0(l.respond), arrive: t0(l.arrive), finish: t0(l.finish) })), clock: t?.clock ?? 'always', targetPct: String(t?.targetPct ?? 95), materialPct: String(t?.materialPct ?? 0),
    };
};
function Editor({ id, vendorId = '', replaces = '' }: { id?: string; vendorId?: string; replaces?: string }) {
    const { data, error } = useLoad(async () => { const [o, v] = await Promise.all([callBackend<Options>(`${API}/options`, {}), id || replaces ? callBackend<Full>(`${API}/get`, { id: id || replaces }) : null]); return { o, v }; }, [id, replaces]);
    if (error) return <Screen title='Service terms' onBack={() => navigate(BASE)}><Alert tone='error'>{error}</Alert></Screen>;
    if (!data) return <Spinner />;
    return <EditorForm id={id} replaces={replaces} o={data.o} start={formOf(data.v, data.o, vendorId, !!replaces)} hasFile={!!id && !!data.v?.files.length} />;
}
function EditorForm({ id, replaces, o, start, hasFile }: { id?: string; replaces: string; o: Options; start: Form; hasFile: boolean }) {
    const [f, setF] = useState(start), [step, setStep] = useState('who'), [file, setFile] = useState<Upload | null>(null), [day, setDay] = useState(''), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const set = (p: Partial<Form>) => setF((c) => ({ ...c, ...p })), work = (p: Partial<Terms['work']>) => set({ work: { ...f.work, ...p } }), vendor = o.vendors.find((v) => v.id === f.vendorId);
    const terms = { currency: f.currency, rates: f.rates, work: f.work, levels: f.levels, clock: f.clock, targetPct: f.targetPct, materialPct: f.materialPct };
    const readable = useMemo(() => { try { readTerms(terms as never); return ''; } catch (e) { return e instanceof Error ? e.message : 'Check the terms.'; } }, [f]);
    const rateGap = f.rates.some((r) => r.name.trim().length < 2 || !(Number(r.normal) > 0) || (r.unit === 'hour' && (Number(r.overtime) < Number(r.normal) || Number(r.double) < Number(r.overtime)))), levelGap = f.levels.some((l) => l.name.trim().length < 2 || (!Number(l.respond) && !Number(l.arrive) && !Number(l.finish)));
    const gaps = { who: [!f.vendorId ? 'supplier' : '', f.title.trim().length < 3 ? 'title' : '', !f.validFrom || !f.validTo || f.validTo < f.validFrom ? 'period' : '', !f.paymentTermsCode ? 'payment terms' : ''].filter(Boolean), rates: rateGap ? ['name and rates of every row'] : [], work: [], levels: levelGap ? ['name and one time for every level'] : [] } as Record<string, string[]>;
    const at = STEPS.findIndex((s) => s.key === step), open = STEPS.flatMap((s) => gaps[s.key].map((g) => g)), save = async () => {
        setBusy(true); setProblem('');
        try { const r = await callBackend<{ id: string }>(`${API}/save`, { id, replaces, vendorId: f.vendorId, title: f.title, ref: f.ref, validFrom: f.validFrom, validTo: f.validTo, categoryKeys: f.categoryKeys, paymentTermsCode: f.paymentTermsCode, notes: f.notes, terms, ...(file ? { file: { kind: 'service_terms', ...file } } : {}) }); navigate(`${BASE}/${r.id}`); }
        catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); }
    };
    const top = useRef<HTMLDivElement>(null);
    useEffect(() => { top.current?.scrollIntoView({ block: 'start' }); }, [step]);
    const chip = (on: boolean) => `min-h-11 rounded-xl border px-3 text-sm ${on ? 'border-brand bg-brand/10 text-ink' : 'border-line text-soft'}`;
    const classes = (Object.keys(CLASS_LABEL) as HourClass[]).map((c) => <option key={c} value={c}>{CLASS_LABEL[c]}</option>);
    return (
        <Screen title={id ? 'Edit service terms' : replaces ? 'New terms' : 'Add service terms'} subtitle={vendor?.name ?? (replaces ? `Follow ${replaces}` : undefined)} onBack={() => navigate(id ? `${BASE}/${id}` : BASE)} actions={<Button busy={busy} disabled={open.length > 0 || !!readable} onClick={() => void save()}>Save</Button>}>
            <div ref={top} className='-mb-3' />
            <StepNav label='Service terms' steps={STEPS.map((s) => ({ ...s, state: gaps[s.key].length ? 'open' : 'done' }))} current={step} onChange={setStep} />
            {problem && <Alert tone='error'>{problem}</Alert>}
            {step === 'who' && <Section title='Supplier and period'>
                <SelectField label='Supplier *' value={f.vendorId} disabled={!!id || !!replaces} onChange={(e) => { const v = o.vendors.find((x) => x.id === e.target.value); set({ vendorId: e.target.value, categoryKeys: [], ...(v ? { currency: v.currency || f.currency, paymentTermsCode: v.paymentTermsCode || f.paymentTermsCode } : {}) }); }}><option value=''>Choose</option>{o.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</SelectField>
                {!o.vendors.length && <Alert tone='info'>No approved supplier provides services yet.</Alert>}
                <Field label='Title *' value={f.title} maxLength={120} placeholder='Cooling maintenance' onChange={(e) => set({ title: e.target.value })} />
                <div className='grid grid-cols-2 gap-2'><Field label='From *' type='date' value={f.validFrom} onChange={(e) => set({ validFrom: e.target.value })} /><Field label='Until *' type='date' min={f.validFrom} value={f.validTo} onChange={(e) => set({ validTo: e.target.value })} /></div>
                <div className='grid grid-cols-2 gap-2'><SelectField label='Payment terms *' value={f.paymentTermsCode} onChange={(e) => set({ paymentTermsCode: e.target.value })}><option value=''>Choose</option>{o.paymentTerms.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</SelectField><Field label='Reference' value={f.ref} maxLength={60} onChange={(e) => set({ ref: e.target.value })} /></div>
                {vendor && vendor.categories.length > 1 && <div className='space-y-2'><p className='text-xs text-muted'>Services covered. None chosen means all.</p><div className='flex flex-wrap gap-2'>{vendor.categories.map((c) => { const on = f.categoryKeys.includes(c.key); return <button key={c.key} type='button' aria-pressed={on} className={chip(on)} onClick={() => set({ categoryKeys: on ? f.categoryKeys.filter((k) => k !== c.key) : [...f.categoryKeys, c.key] })}>{c.label}</button>; })}</div></div>}
                <FilePick label={hasFile && !file ? 'The signed agreement is attached. Choose a file to replace it.' : 'Signed agreement, needed before approval'} value={file} onPick={setFile} onError={setProblem} />
                <TextArea label='Notes' value={f.notes} maxLength={600} onChange={(e) => set({ notes: e.target.value })} />
            </Section>}
            {step === 'rates' && <Section title='Rates'>
                <SelectField label='Currency *' value={f.currency} onChange={(e) => set({ currency: e.target.value })}>{Array.from(new Set([f.currency, ...o.currencies])).filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}</SelectField>
                {f.rates.map((r, i) => { const put = (p: Partial<RateRow>) => set({ rates: f.rates.map((x, k) => (k === i ? { ...x, ...p } : x)) }); return (
                    <div key={i} className='space-y-2 rounded-xl border border-line p-3'>
                        <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><Field label='Paid for *' value={r.name} maxLength={80} placeholder='Electrician, call-out, travel' onChange={(e) => put({ name: e.target.value })} /></div>{f.rates.length > 1 && <button type='button' aria-label={`Remove rate ${i + 1}`} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft' onClick={() => set({ rates: f.rates.filter((_x, k) => k !== i) })}><Trash2 className='h-4 w-4' /></button>}</div>
                        <div className='grid grid-cols-2 gap-2'><SelectField label='Counted by' value={r.unit} onChange={(e) => put({ unit: e.target.value as RateUnit })}>{(Object.keys(UNIT_LABEL) as RateUnit[]).map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</SelectField><Field label={r.unit === 'hour' ? 'Normal hour *' : 'Rate *'} inputMode='decimal' value={r.normal} onChange={(e) => put({ normal: n(e.target.value) })} onBlur={() => { const x = Number(r.normal); if (r.unit === 'hour' && x > 0 && !r.overtime && !r.double) put({ overtime: String(Math.round(x * 150) / 100), double: String(Math.round(x * 200) / 100) }); }} /></div>
                        {r.unit === 'hour' && <div className='grid grid-cols-3 gap-2'><Field label='Overtime *' inputMode='decimal' value={r.overtime} onChange={(e) => put({ overtime: n(e.target.value) })} /><Field label='Double *' inputMode='decimal' value={r.double} onChange={(e) => put({ double: n(e.target.value) })} /><Field label='Least hours' inputMode='decimal' value={r.minHours} onChange={(e) => put({ minHours: n(e.target.value) })} /></div>}
                    </div>
                ); })}
                <Button variant='secondary' disabled={f.rates.length >= 60} onClick={() => set({ rates: [...f.rates, { name: '', unit: 'hour', normal: '', overtime: '', double: '', minHours: '' }] })}><Plus className='h-4 w-4' /> Add a rate</Button>
                <Field label='Added on materials, %' inputMode='decimal' value={f.materialPct} onChange={(e) => set({ materialPct: n(e.target.value) })} />
            </Section>}
            {step === 'work' && <Section title='When overtime starts'>
                <div className='grid grid-cols-2 gap-2'><Field label='Normal day from' type='time' value={f.work.from} onChange={(e) => work({ from: e.target.value })} /><Field label='until' type='time' value={f.work.to} onChange={(e) => work({ to: e.target.value })} /></div>
                <div className='grid grid-cols-3 gap-2'><Field label='Normal h a day' inputMode='decimal' value={String(f.work.dayHours)} onChange={(e) => work({ dayHours: Number(n(e.target.value)) || 0 })} /><Field label='Then overtime h' inputMode='decimal' value={String(f.work.overtimeHours)} onChange={(e) => work({ overtimeHours: Number(n(e.target.value)) || 0 })} /><Field label='Normal h a week' inputMode='decimal' value={f.work.weekHours ? String(f.work.weekHours) : ''} placeholder='No limit' onChange={(e) => work({ weekHours: Number(n(e.target.value)) || 0 })} /></div>
                <p className='text-xs text-muted'>After {f.work.dayHours} normal and {f.work.overtimeHours} overtime hours, every further hour of the day is double overtime.</p>
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='Work outside the normal day is overtime' checked={f.work.outsideIsOvertime} onChange={(v) => work({ outsideIsOvertime: v })} /><span>Work outside the normal day is overtime</span></div>
                <p className='text-xs text-muted'>Rest days</p>
                <div className='flex flex-wrap gap-2'>{WEEK_DAYS.map((d, i) => { const on = f.work.restDays.includes(i); return <button key={d} type='button' aria-pressed={on} className={chip(on)} onClick={() => work({ restDays: on ? f.work.restDays.filter((x) => x !== i) : [...f.work.restDays, i].sort() })}>{d.slice(0, 3)}</button>; })}</div>
                <div className='grid grid-cols-2 gap-2'><SelectField label='Rest days paid as' value={f.work.restClass} onChange={(e) => work({ restClass: e.target.value as HourClass })}>{classes}</SelectField><SelectField label='Holidays paid as' value={f.work.holidayClass} onChange={(e) => work({ holidayClass: e.target.value as HourClass })}>{classes}</SelectField></div>
                <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><Field label='Public holiday' type='date' value={day} onChange={(e) => setDay(e.target.value)} /></div><Button variant='secondary' disabled={!day || f.work.holidays.includes(day)} onClick={() => { work({ holidays: [...f.work.holidays, day].sort() }); setDay(''); }}>Add</Button></div>
                {f.work.holidays.length > 0 && <div className='flex flex-wrap gap-2'>{f.work.holidays.map((h) => <button key={h} type='button' className={chip(true)} aria-label={`Remove holiday ${h}`} onClick={() => work({ holidays: f.work.holidays.filter((x) => x !== h) })}>{h} ×</button>)}</div>}
                <SelectField label='Time is rounded to' value={String(f.work.roundMin)} onChange={(e) => work({ roundMin: Number(e.target.value) })}>{[1, 5, 10, 15, 30].map((x) => <option key={x} value={x}>{x} min</option>)}</SelectField>
            </Section>}
            {step === 'levels' && <Section title='Service levels'>
                <SelectField label='Which hours count' value={f.clock} onChange={(e) => set({ clock: e.target.value as Terms['clock'] })}><option value='always'>Every hour, day and night</option><option value='working'>Normal working time only</option></SelectField>
                {f.levels.map((l, i) => { const put = (p: Partial<LevelRow>) => set({ levels: f.levels.map((x, k) => (k === i ? { ...x, ...p } : x)) }); return (
                    <div key={i} className='space-y-2 rounded-xl border border-line p-3'>
                        <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><Field label='Level *' value={l.name} maxLength={40} onChange={(e) => put({ name: e.target.value })} /></div>{f.levels.length > 1 && <button type='button' aria-label={`Remove level ${i + 1}`} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft' onClick={() => set({ levels: f.levels.filter((_x, k) => k !== i) })}><Trash2 className='h-4 w-4' /></button>}</div>
                        <div className='grid grid-cols-3 gap-2'><Field label='Respond, h' inputMode='decimal' value={l.respond} onChange={(e) => put({ respond: n(e.target.value) })} /><Field label='Arrive, h' inputMode='decimal' value={l.arrive} onChange={(e) => put({ arrive: n(e.target.value) })} /><Field label='Finish, h' inputMode='decimal' value={l.finish} onChange={(e) => put({ finish: n(e.target.value) })} /></div>
                    </div>
                ); })}
                <Button variant='secondary' disabled={f.levels.length >= 6} onClick={() => set({ levels: [...f.levels, { name: '', respond: '', arrive: '', finish: '' }] })}><Plus className='h-4 w-4' /> Add a level</Button>
                <Field label='Share of times to keep, %' inputMode='decimal' value={f.targetPct} onChange={(e) => set({ targetPct: n(e.target.value) })} />
            </Section>}
            {(open.length > 0 || readable) && <p className='text-xs text-soft'>{open.length ? `Still needed: ${open.join('; ')}` : readable}</p>}
            <div className='flex gap-2'>{at > 0 && <Button variant='secondary' className='flex-1' onClick={() => setStep(STEPS[at - 1].key)}>Back</Button>}{at < STEPS.length - 1 && <Button className='flex-1' onClick={() => setStep(STEPS[at + 1].key)}>Next</Button>}</div>
        </Screen>
    );
}
