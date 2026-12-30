import LaborTerms, { laborTotal, startLabor, type LaborAsk, type LaborSaid } from './LaborTerms';
import type { LaborModel } from '../shared/laborModel';
import { useEffect, useMemo, useState } from 'react';
import { AgreeForm, Engage, NegotiateForm, ScopeQuestions, openQuestions, type ScopeSide } from './ScopeOffer';
import type { Answers } from '../shared/scopeRfp';
import { CheckCircle2, Lock, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { publicPost } from '../lib/backend';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { Button, Spinner, Toggle } from '../admin/kit';
import { messageOf } from '../components/screen';
import { FilePick } from '../org/PoExtras';
import { ConductText } from './SecureGate';
import type { Upload } from '../org/fileTools';
import { heldSession, keepSession } from '../lib/supplierSession';
import { navigate } from '../lib/route';

// Public page: a supplier enters its own quotation through the secure link in the invitation. No MEMS account.
// The link opens nothing by itself; a one-time code goes to the supplier's email on record.

const API = '/api/supplier/quote';
const today = () => new Date().toISOString().slice(0, 10);
const num = (s: string) => Number(s) || 0;
const digits = (v: string) => v.replace(/[^\d.]/g, '');
const fmt = (n: number, cur: string) => `${cur} ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
interface Intro { buyer: string; supplier: string; number: string; email: string; closingAt: string; closed: boolean; clarify?: boolean }
interface Opt { code: string; label: string }
interface QLine { no: number; bid?: boolean; unitPrice?: number; quantity?: number; leadTimeDays?: number | null; compliance?: string; note?: string }
interface Saved { labor?: Array<{ key: string; model: LaborModel; note: string }>; ref: string; date: string; validUntil: string; currency: string; paymentTermsCode: string; incotermCode: string; leadTimeDays: number | null; warrantyMonths: number | null; vatIncluded: boolean | null; notes: string; charges: Array<{ code: string; basis: string; value: number; note: string }>; lines: QLine[]; attachments: Array<{ id: string; name: string }>; submission: number }
interface Msg { id: string; kind: string; text: string; at: string; answer: string; answeredAt: string; mine: boolean }
interface Loaded { /** A project scope with structured questions. */ scope?: ScopeSide | null; labor?: LaborAsk[]; documents?: Array<{ id: string; name: string }>; documentNeeded?: boolean; messages: Msg[]; questionsUntil: string; rfp: { criteria: Array<{ code: string; label: string; weight: number }>; techWeight: number; passMark: number; technical: { answers: Record<string, unknown>; files: Array<{ id: string; name: string }> } | null } | null; conduct?: Array<{ title: string; text: string }> | null; declined?: boolean; validityDays?: number; buyer: string; supplier: string; number: string; closingAt: string; closed: boolean; sealed: boolean; currencies: Array<{ code: string; name: string }>; currency: string; paymentTerms: Opt[]; incoterms: Opt[]; chargeTypes: Array<{ code: string; label: string; kind: string }>; maxFiles: number; lines: Array<{ no: number; item: string; description: string; quantity: number; unit: string; dateRequired: string; full?: boolean }>; quote: Saved | null }

function Closing({ at }: { at: string }) {
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
    const left = Date.parse(at) - Date.now();
    if (!Number.isFinite(left)) return null;
    const h = Math.floor(left / 3_600_000), m = Math.max(0, Math.floor((left % 3_600_000) / 60_000));
    return <p className={`text-xs ${left < 3_600_000 ? 'text-amber-400' : 'text-muted'}`}>{left <= 0 ? 'Closed' : `Closes ${new Date(at).toLocaleString()} (${h >= 48 ? `${Math.floor(h / 24)} days` : `${h} h ${m} min`} left)`}</p>;
}

/** Shared questions and answers, and what the buyer asks this supplier privately. */
function Questions({ d, token, session }: { d: Loaded; token: string; session: string }) {
    const [list, setList] = useState(d.messages);
    const [text, setText] = useState('');
    const [answer, setAnswer] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState('');
    const open = !d.closed && Date.now() < Date.parse(d.questionsUntil);
    const act = async (path: string, body: Record<string, unknown>, done: string) => { setBusy(true); setNote(''); try { await publicPost(`${API}/${path}`, { token, session, ...body }); setList((await publicPost<Loaded>(`${API}/load`, { token, session })).messages); setText(''); setNote(done); } catch (e) { setNote(messageOf(e)); } finally { setBusy(false); } };
    if (!open && !list.length) return null;
    return (
        <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
            <h2 className='text-sm font-semibold text-ink'>Questions and changes</h2>
            {list.map((m) => <div key={m.id} className='space-y-1 border-b border-line pb-3 text-sm'>
                <p className='text-xs text-muted'>{m.kind === 'notice' ? `Change from ${d.buyer}` : m.kind === 'clarification' ? `${d.buyer} asks you` : m.mine ? 'Your question' : 'A supplier asked'}</p>
                <p className='whitespace-pre-line break-words text-ink'>{m.text}</p>
                {m.answeredAt ? <p className='whitespace-pre-line break-words border-l-2 border-brand pl-3 text-soft'>{m.answer}</p> : m.kind === 'question' ? <p className='text-xs text-muted'>Waiting for an answer</p> : m.kind === 'clarification' && <>
                    <TextArea label='Your answer, without prices' rows={3} maxLength={2000} value={answer[m.id] ?? ''} onChange={(e) => setAnswer({ ...answer, [m.id]: e.target.value })} />
                    <Button busy={busy} disabled={(answer[m.id] ?? '').trim().length < 5} onClick={() => void act('reply', { messageId: m.id, answer: answer[m.id] }, 'Your answer is sent.')}>Send the answer</Button>
                </>}
            </div>)}
            {note && <p className='text-sm text-ink' role='status'>{note}</p>}
            {open && <>
                <TextArea label='Ask a question' rows={2} maxLength={1000} hint={`Until ${new Date(d.questionsUntil).toLocaleString()}. Every supplier sees the answer, nobody sees who asked.`} value={text} onChange={(e) => setText(e.target.value)} />
                <Button variant='secondary' busy={busy} disabled={text.trim().length < 10} onClick={() => void act('ask', { text }, 'Your question is sent.')}>Send the question</Button>
            </>}
        </section>
    );
}

function Form({ d, token, session, reload, onSaved, onExpired }: { reload: () => Promise<void>; d: Loaded; token: string; session: string; onSaved: (r: { submission: number; receipt: string; at: string }) => void; onExpired: () => void }) {
    const q = d.quote;
    // The buyer asks for prices that outlast its approval; a shorter date is accepted but shown.
    const holdUntil = new Date(Math.max(Date.now(), Date.parse(d.closingAt) || 0) + (d.validityDays ?? 0) * 86_400_000).toISOString().slice(0, 10);
    const [f, setF] = useState({ ref: q?.ref ?? '', date: q?.date || today(), validUntil: q?.validUntil || (d.validityDays ? holdUntil : ''), currency: q?.currency || d.currency, paymentTermsCode: q?.paymentTermsCode ?? '', incotermCode: q?.incotermCode ?? '', leadTimeDays: q?.leadTimeDays === null || q?.leadTimeDays === undefined ? '' : String(q.leadTimeDays), warrantyMonths: q?.warrantyMonths ? String(q.warrantyMonths) : '', vat: q?.vatIncluded === true ? 'yes' : q?.vatIncluded === false ? 'no' : '', notes: q?.notes ?? '' });
    const [lines, setLines] = useState(d.lines.map((l) => { const x = q?.lines.find((y) => y.no === l.no); return { no: l.no, bid: x ? x.bid !== false : true, unitPrice: x?.unitPrice ? String(x.unitPrice) : '', quantity: String(x?.quantity ?? l.quantity), compliance: x?.compliance ?? '', note: x?.note ?? '' }; }));
    const [labor, setLabor] = useState<LaborSaid[]>(() => (d.labor ?? []).map((a) => ({ ...startLabor(a, q?.labor?.find((x) => x.key === a.key)?.model), note: q?.labor?.find((x) => x.key === a.key)?.note ?? '' })));
    const [charges, setCharges] = useState((q?.charges ?? []).map((c) => ({ code: c.code, basis: c.basis, value: String(c.value), note: c.note ?? '' })));
    const [keep, setKeep] = useState((q?.attachments ?? []).map((a) => a.id));
    const [files, setFiles] = useState<Array<Upload | null>>([null]);
    const [tech, setTech] = useState<Record<string, string>>(() => (d.scope ? {} : ({ ...(d.rfp?.technical?.answers ?? {}) } as Record<string, string>)));
    const [said, setSaid] = useState<Answers>(() => (d.scope ? ({ ...(d.rfp?.technical?.answers ?? {}) } as unknown as Answers) : {}));
    const [techKeep, setTechKeep] = useState((d.rfp?.technical?.files ?? []).map((a) => a.id));
    const [techFiles, setTechFiles] = useState<Array<Upload | null>>([null]);
    const [noPrices, setNoPrices] = useState(false);
    const [sure, setSure] = useState(false);
    const [agree, setAgree] = useState(false);
    const [signer, setSigner] = useState('');
    const [out, setOut] = useState<'' | 'ask' | 'done'>(d.declined ? 'done' : '');
    const [why, setWhy] = useState('');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
    const goods = useMemo(() => lines.filter((l) => l.bid).reduce((s, l) => s + num(l.quantity) * num(l.unitPrice), 0), [lines]);
    const extra = charges.reduce((s, c) => s + (c.basis === 'percent' ? (goods * num(c.value)) / 100 : num(c.value)), 0);
    const given = files.filter((x): x is Upload => !!x);
    // Labor counts for the items that are quoted, and it is a part of their price.
    const work = (d.labor ?? []).filter((a) => lines.some((l) => l.bid && a.nos.includes(l.no))), laborGap = work.map((a) => { const { total, problem } = laborTotal(a, labor.find((x) => x.key === a.key)!), price = lines.filter((l) => l.bid && a.nos.includes(l.no)).reduce((s, l) => s + num(l.quantity) * num(l.unitPrice), 0); return problem || (total > price + 0.01 ? `${a.name}: the labor is more than the price of its items` : ''); }).filter(Boolean);
    const missing = [
        ...laborGap,
        ...(d.scope ? ((l) => (l.length > 3 ? [`${l.length} answers of the technical part`] : l))(openQuestions(d.scope, said, techKeep.length + techFiles.filter(Boolean).length > 0)) : []), d.scope && lines.some((l) => !l.bid) ? 'A price for every item: the scope has one supplier' : '', d.rfp && !d.scope && d.rfp.criteria.some((c) => (tech[c.code] ?? '').trim().length < 20) ? 'Every technical answer (20 characters or more)' : '', d.rfp && !noPrices ? 'Your confirmation that the technical part has no price' : '',
        !f.ref.trim() ? 'Your quotation number' : '', !f.date || f.date > today() ? 'Quotation date' : '', !f.validUntil || f.validUntil < f.date ? 'Valid until' : '', !f.paymentTermsCode ? 'Payment terms' : '', f.leadTimeDays === '' ? 'Delivery time' : '',
        !lines.some((l) => l.bid) ? 'A price for at least one item' : '', lines.some((l) => l.bid && (!num(l.unitPrice) || !num(l.quantity))) ? 'Price and quantity of every item you quote' : '', charges.some((c) => !c.code || !num(c.value)) ? 'Kind and amount of every tax or charge' : '',
        f.vat === 'yes' && charges.some((c) => c.code === 'VAT') ? 'VAT only once: it is already in your prices' : '', d.documentNeeded && !keep.length && !given.length ? 'Your quotation document' : '',
        d.conduct && (!agree || signer.trim().length < 3) ? 'The code of conduct with your name' : '',
    ].filter(Boolean);
    const decline = async () => { setBusy(true); setProblem(''); try { await publicPost(`${API}/decline`, { token, session, name: signer, reason: why }); setOut('done'); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    const save = async () => {
        setBusy(true); setProblem('');
        try {
            onSaved(await publicPost(`${API}/save`, { token, session, ...f, vatIncluded: f.vat === '' ? null : f.vat === 'yes', leadTimeDays: num(f.leadTimeDays), warrantyMonths: f.warrantyMonths ? num(f.warrantyMonths) : null, accurate: true, conduct: agree, signer, ...(d.rfp ? { technical: { answers: d.scope ? said : tech, keepFiles: techKeep, files: techFiles.filter((x): x is Upload => !!x), noPrices } } : {}), keepFiles: keep, files: given, charges: charges.map((c) => ({ ...c, value: num(c.value) })), labor, lines: lines.map((l) => (l.bid ? { ...l, unitPrice: num(l.unitPrice), quantity: num(l.quantity) } : { no: l.no, bid: false })) }));
        } catch (e) {
            const m = messageOf(e);
            if (/session has ended/i.test(m)) onExpired(); else setProblem(m);
        } finally { setBusy(false); }
    };
    if (out === 'done') return <main className='mx-auto w-full max-w-md flex-1 space-y-3 overflow-y-auto p-6 text-center'><CheckCircle2 className='mx-auto h-12 w-12 text-emerald-500' /><h2 className='text-base font-semibold'>The buyer knows that you will not quote</h2><p className='text-sm text-soft'>You can still quote with this link until closing.</p><Button className='w-full' variant='secondary' onClick={() => setOut('')}>Quote after all</Button></main>;
    if (out === 'ask') return <main className='mx-auto w-full max-w-md flex-1 space-y-4 overflow-y-auto p-6'>{problem && <Alert tone='error'>{problem}</Alert>}<h2 className='text-base font-semibold'>We will not quote</h2><Field label='Your name *' value={signer} maxLength={80} onChange={(e) => setSigner(e.target.value)} /><TextArea label='Why not? *' value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} /><div className='flex gap-2'><Button className='flex-1' busy={busy} disabled={signer.trim().length < 3 || why.trim().length < 5} onClick={() => void decline()}>Tell the buyer</Button><Button variant='secondary' onClick={() => setOut('')}>Back</Button></div></main>;
    return (
        <>
            <main className='relative min-h-0 flex-1 overflow-y-auto overscroll-contain'>
                <div className='mx-auto max-w-3xl space-y-4 p-4'>
                    {d.sealed && <Alert tone='info'>Your prices are locked. Nobody at {d.buyer} can see them until quotations close and authorized people open them together.</Alert>}
                    {q && <Alert tone='success'>Submission {q.submission} is received. You can change it until closing.</Alert>}
                    {!!d.documents?.length && <section className='space-y-1 rounded-2xl border border-line bg-panel p-4'><h2 className='text-sm font-semibold text-ink'>Scope and specification</h2>{d.documents.map((x) => <button key={x.id} type='button' className='block min-h-11 w-full break-words text-left text-sm text-brand' onClick={() => void publicPost<{ name: string; data?: string; url?: string }>(`${API}/document`, { token, session, documentId: x.id }).then((f) => { const a = document.createElement('a'); a.href = f.data ?? f.url ?? ''; if (f.url) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); }).catch((e) => setProblem(messageOf(e)))}>{x.name}</button>)}</section>}
                    {d.scope?.engage && <Engage s={d.scope} token={token} session={session} reload={reload} />}
                    <Questions d={d} token={token} session={session} />
                    {d.rfp && <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                        <h2 className='text-sm font-semibold text-ink'>1. Technical offer</h2>
                        <p className='text-sm text-soft'>{d.buyer} {d.scope ? 'scores your answers by how close they come to what is asked' : 'reads and scores this part first'}. Prices of offers below {d.rfp.passMark} of 100 are never opened. {d.scope ? `Technical ${d.scope.brief.weights.technical}%, your company ${d.scope.brief.weights.supplier}%, price ${d.scope.brief.weights.price}%.` : `Technical ${d.rfp.techWeight}%, price ${100 - d.rfp.techWeight}%.`}</p>
                        {d.scope && <ScopeQuestions s={d.scope} value={said} onChange={setSaid} />}
                        {!d.scope && d.rfp.criteria.map((c) => <TextArea key={c.code} label={`${c.label} (${c.weight}) *`} rows={4} maxLength={4000} value={tech[c.code] ?? ''} onChange={(e) => setTech({ ...tech, [c.code]: e.target.value })} />)}
                        {(d.rfp.technical?.files ?? []).filter((a) => techKeep.includes(a.id)).map((a) => <div key={a.id} className='flex items-center justify-between text-sm text-ink'><span className='min-w-0 truncate'>{a.name}</span><button type='button' aria-label={`Remove ${a.name}`} onClick={() => setTechKeep(techKeep.filter((x) => x !== a.id))} className='flex h-11 w-11 items-center justify-center text-muted'><Trash2 className='h-4 w-4' /></button></div>)}
                        {techFiles.map((x, i) => <FilePick key={i} label={`Technical document ${i + 1}, no prices`} value={x} onPick={(u) => setTechFiles(techFiles.map((y, k) => (k === i ? u : y)))} onError={setProblem} />)}
                        {techFiles.length + techKeep.length < d.maxFiles && <Button variant='secondary' onClick={() => setTechFiles([...techFiles, null])}><Plus className='h-4 w-4' /> Another document</Button>}
                        <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='No prices in the technical part' checked={noPrices} onChange={setNoPrices} /><span>This part and its documents mention no price.</span></div>
                    </section>}
                    {d.rfp && <h2 className='pt-2 text-sm font-semibold text-ink'>2. Price offer</h2>}
                    {d.lines.map((l, i) => {
                        const x = lines[i], put = (p: Partial<typeof x>) => setLines(lines.map((y, k) => (k === i ? { ...y, ...p } : y)));
                        return (
                            <section key={l.no} className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                                <div className='flex items-start justify-between gap-3'>
                                    <div className='min-w-0'><h2 className='break-words text-sm font-semibold text-ink'>{l.item}</h2>{l.description && l.description !== l.item && <p className='break-words text-xs text-soft'>{l.description}</p>}<p className='text-xs text-muted'>{l.quantity} {l.unit}{l.dateRequired ? `, needed by ${l.dateRequired}` : ''}{l.full ? ', delivered in full' : ''}</p></div>
                                    <div className='flex min-h-11 shrink-0 items-center gap-2 text-xs text-soft'>Quote <Toggle label={`Quote for ${l.item}`} checked={x.bid} onChange={(bid) => put({ bid })} /></div>
                                </div>
                                {x.bid && <>
                                    <div className='grid grid-cols-2 gap-3'>
                                        <Field label={`Unit price (${f.currency}) *`} inputMode='decimal' value={x.unitPrice} onChange={(e) => put({ unitPrice: digits(e.target.value) })} />
                                        <Field label={`Quantity (${l.unit}) *`} inputMode='decimal' value={x.quantity} onChange={(e) => put({ quantity: digits(e.target.value) })} />
                                    </div>
                                    <SelectField label='Does it meet the description?' value={x.compliance} onChange={(e) => put({ compliance: e.target.value })}><option value=''>Not stated</option><option value='full'>Fully</option><option value='partial'>Partly</option><option value='none'>No, an alternative</option></SelectField>
                                    <Field label='Note, optional' value={x.note} maxLength={200} onChange={(e) => put({ note: e.target.value })} />
                                    <p className='text-right text-xs text-muted'>{fmt(num(x.unitPrice) * num(x.quantity), f.currency)}</p>
                                </>}
                            </section>
                        );
                    })}
                    {work.map((a) => <LaborTerms key={a.key} a={a} s={labor.find((x) => x.key === a.key)!} currency={f.currency} onChange={(s) => setLabor(labor.map((x) => (x.key === s.key ? s : x)))} />)}
                    <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                        <div className='flex items-center justify-between'><h2 className='text-sm font-semibold text-ink'>Taxes, freight and other charges</h2><Button variant='secondary' disabled={charges.length >= 15} onClick={() => setCharges([...charges, { code: '', basis: 'amount', value: '', note: '' }])}><Plus className='h-4 w-4' /> Add</Button></div>
                        <SelectField label='Do your prices include VAT?' value={f.vat} onChange={(e) => set({ vat: e.target.value })}><option value=''>Not stated</option><option value='yes'>Yes</option><option value='no'>No</option></SelectField>
                        {charges.map((c, i) => { const put = (p: Partial<typeof c>) => setCharges(charges.map((y, k) => (k === i ? { ...y, ...p } : y))); return (
                            <div key={i} className='space-y-2 rounded-xl border border-line p-3'>
                                <div className='flex items-end gap-2'><SelectField className='flex-1' label='Kind *' value={c.code} onChange={(e) => put({ code: e.target.value })}><option value=''>Choose</option>{d.chargeTypes.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</SelectField><button type='button' aria-label='Remove this charge' onClick={() => setCharges(charges.filter((_, k) => k !== i))} className='flex h-12 w-11 items-center justify-center text-muted'><Trash2 className='h-4 w-4' /></button></div>
                                <div className='grid grid-cols-2 gap-2'><SelectField label='As' value={c.basis} onChange={(e) => put({ basis: e.target.value })}><option value='amount'>Amount</option><option value='percent'>% of the goods</option></SelectField><Field label={c.basis === 'percent' ? 'Rate, % *' : 'Amount *'} inputMode='decimal' value={c.value} onChange={(e) => put({ value: digits(e.target.value) })} /></div>
                                {c.code.startsWith('OTHER_') && <Field label='Describe it *' value={c.note} maxLength={120} onChange={(e) => put({ note: e.target.value })} />}
                            </div>
                        ); })}
                    </section>
                    <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                        <h2 className='text-sm font-semibold text-ink'>Terms</h2>
                        <div className='grid gap-3 sm:grid-cols-2'>
                            <Field label='Your quotation number *' value={f.ref} maxLength={40} onChange={(e) => set({ ref: e.target.value })} />
                            <SelectField label='Currency *' value={f.currency} onChange={(e) => set({ currency: e.target.value })}>{d.currencies.map((c) => <option key={c.code} value={c.code}>{c.code}{c.name ? ` ${c.name}` : ''}</option>)}</SelectField>
                            <Field label='Quotation date *' type='date' max={today()} value={f.date} onChange={(e) => set({ date: e.target.value })} />
                            <Field label='Valid until *' type='date' min={f.date} hint={d.validityDays ? (f.validUntil && f.validUntil < holdUntil ? `Shorter than asked: ${d.buyer} asks for ${holdUntil}` : `Asked: at least ${holdUntil}`) : undefined} value={f.validUntil} onChange={(e) => set({ validUntil: e.target.value })} />
                            <Field label='Delivery time in days *' inputMode='numeric' value={f.leadTimeDays} onChange={(e) => set({ leadTimeDays: e.target.value.replace(/\D/g, '') })} />
                            <Field label='Warranty in months' inputMode='numeric' value={f.warrantyMonths} onChange={(e) => set({ warrantyMonths: e.target.value.replace(/\D/g, '') })} />
                            <SelectField label='Payment terms *' value={f.paymentTermsCode} onChange={(e) => set({ paymentTermsCode: e.target.value })}><option value=''>Choose</option>{d.paymentTerms.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</SelectField>
                            <SelectField label='Incoterm' value={f.incotermCode} onChange={(e) => set({ incotermCode: e.target.value })}><option value=''>Not stated</option>{d.incoterms.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</SelectField>
                        </div>
                        <TextArea label='Notes, optional' value={f.notes} maxLength={600} onChange={(e) => set({ notes: e.target.value })} />
                    </section>
                    <section className='space-y-2 rounded-2xl border border-line bg-panel p-4'>
                        <h2 className='text-sm font-semibold text-ink'>{d.documentNeeded ? 'Your quotation document *' : 'Your quotation document, optional'}</h2>
                        {(q?.attachments ?? []).filter((a) => keep.includes(a.id)).map((a) => <div key={a.id} className='flex items-center justify-between text-sm text-ink'><span className='min-w-0 truncate'>{a.name}</span><button type='button' aria-label={`Remove ${a.name}`} onClick={() => setKeep(keep.filter((x) => x !== a.id))} className='flex h-11 w-11 items-center justify-center text-muted'><Trash2 className='h-4 w-4' /></button></div>)}
                        {files.map((x, i) => <FilePick key={i} label={`Document ${i + 1}`} value={x} onPick={(u) => setFiles(files.map((y, k) => (k === i ? u : y)))} onError={setProblem} />)}
                        {files.length + keep.length < d.maxFiles && <Button variant='secondary' onClick={() => setFiles([...files, null])}><Plus className='h-4 w-4' /> Another document</Button>}
                    </section>
                    {d.conduct && <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                        <h2 className='text-sm font-semibold text-ink'>Supplier code of conduct *</h2>
                        <p className='text-sm text-soft'>{d.buyer} buys only from suppliers that sign it. You sign once.</p>
                        <ConductText clauses={d.conduct} />
                        <Field label='Your name *' autoComplete='name' value={signer} maxLength={80} onChange={(e) => setSigner(e.target.value)} />
                        <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='We accept the code of conduct' checked={agree} onChange={setAgree} /><span>We accept it, and I may sign for {d.supplier}.</span></div>
                    </section>}
                    <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='The prices are accurate' checked={sure} onChange={setSure} /><span>The prices are accurate and I may submit them for {d.supplier}.</span></div>
                </div>
            </main>
            <footer className='shrink-0 border-t border-line bg-page p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]'>
                <div className='mx-auto max-w-3xl space-y-2'>
                    {!q && !out && <button type='button' className='min-h-11 text-sm text-brand' onClick={() => setOut('ask')}>We will not quote</button>}
                    {problem && <Alert tone='error'>{problem}</Alert>}
                    {missing.length > 0 && <p className='line-clamp-2 text-xs text-soft'>Still needed: {missing.join('; ')}</p>}
                    <div className='flex items-center justify-between gap-3'><div><p className='text-xs text-muted'>Total</p><p className='text-base font-semibold text-ink'>{fmt(goods + extra, f.currency)}</p></div><Button busy={busy} disabled={!!missing.length || !sure} onClick={() => void save()}>{q ? 'Send the change' : 'Submit quotation'}</Button></div>
                </div>
            </footer>
        </>
    );
}

export default function SupplierQuotePage({ token }: { token: string }) {
    const [intro, setIntro] = useState<Intro | null>(null);
    const [error, setError] = useState('');
    const test = useMemo(() => heldSession(token), [token]);
    const [sent, setSent] = useState(!!test);
    const [code, setCode] = useState(test?.code ?? '');
    const [busy, setBusy] = useState(false);
    // The session lives in memory only: closing the page ends it.
    const [session, setSession] = useState('');
    const [data, setData] = useState<Loaded | null>(null);
    const [receipt, setReceipt] = useState<{ submission: number; receipt: string; at: string } | null>(null);
    useEffect(() => { publicPost<Intro>(`${API}/open`, { token }).then(setIntro).catch((e) => setError(messageOf(e))); }, [token]);
    const act = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } };
    const load = (s: string) => publicPost<Loaded>(`${API}/load`, { token, session: s }).then(setData);
    // Opened from the portal or from a test purchase: the code is on its way or already given, with a way back.
    useEffect(() => { if (test?.session) void act(async () => { await load(test.session); setSession(test.session); }); }, [test]);
    const head = data ?? intro;
    return (
        <div className='relative flex h-[100dvh] flex-col overflow-hidden bg-page text-ink'>
            <header className='shrink-0 border-b border-line p-4'>
                <div className='mx-auto max-w-3xl'>
                    <p className='truncate text-xs text-brandsoft'>{head?.buyer ?? 'Request for quotation'}</p>
                    <h1 className='truncate text-lg font-semibold'>{head ? `Quotation ${head.number}` : 'Request for quotation'}</h1>
                    {head && <Closing at={head.closingAt} />}
                    {test && <Button className='mt-2' variant='secondary' onClick={() => navigate(test.back)}>{test.backLabel}</Button>}
                </div>
            </header>
            {receipt ? (
                <main className='mx-auto w-full max-w-md flex-1 space-y-3 overflow-y-auto p-6 text-center'>
                    <CheckCircle2 className='mx-auto h-12 w-12 text-emerald-400' />
                    <h2 className='text-base font-semibold'>Your quotation is received</h2>
                    <p className='text-sm text-soft'>Submission {receipt.submission}, {new Date(receipt.at).toLocaleString()}</p>
                    <p className='rounded-xl border border-line p-3 font-mono text-sm'>Receipt {receipt.receipt}</p>
                    <p className='text-xs text-muted'>Keep this receipt. You can change your quotation until closing.</p>
                    <Button className='w-full' onClick={() => void act(async () => { await load(session); setReceipt(null); })}>Look at it again</Button>
                </main>
            ) : data && session ? (
                data.scope?.task === 'negotiate' && data.scope.nego ? <NegotiateForm key={data.scope.nego.round} s={data.scope} token={token} session={session} reload={() => load(session)} /> : data.scope?.task === 'agree' && data.scope.agreement ? <AgreeForm s={data.scope} token={token} session={session} reload={() => load(session)} />
                    : data.closed ? <main className='mx-auto w-full max-w-md flex-1 space-y-4 overflow-y-auto p-6'><Questions d={data} token={token} session={session} /><Alert tone='warn'>Quotations have closed.{data.quote ? ` Your submission ${data.quote.submission} was received.` : ''}</Alert>{data.scope?.agreement?.supplier && <Alert tone='success'>The scope agreement is signed by both sides.</Alert>}</main>
                    : <Form key={data.quote?.submission ?? 0} reload={() => load(session)} d={data} token={token} session={session} onSaved={setReceipt} onExpired={() => { setSession(''); setData(null); setSent(false); setCode(''); setError('Your session has ended. Ask for a new code; your last submission is safe.'); }} />
            ) : (
                <main className='mx-auto w-full max-w-md flex-1 space-y-4 overflow-y-auto p-6'>
                    {error && <Alert tone='error'>{error}</Alert>}
                    {!intro ? !error && <Spinner /> : intro.closed && !intro.clarify ? <Alert tone='warn'>Quotations have closed. Late quotations are not accepted.</Alert> : (
                        <>
                            <ShieldCheck className='h-10 w-10 text-brand' />
                            <div><h2 className='text-base font-semibold'>{intro.supplier}</h2><p className='text-sm text-soft'>{intro.clarify ? `${intro.buyer} asks you to clarify your offer.` : `${intro.buyer} invites you to quote.`} {sent ? 'The code went to' : 'We send a one-time code to'} {test?.sentTo ?? intro.email}{sent ? '. It works for 10 minutes.' : ' to make sure it is you.'}</p></div>
                            {!sent ? <Button className='w-full' busy={busy} onClick={() => void act(async () => { const r = await publicPost<{ code?: string }>(`${API}/code`, { token }); setSent(true); setCode(r.code ?? ''); })}>Send me the code</Button> : (
                                <>
                                    <Field label='Code from the email' inputMode='numeric' autoComplete='one-time-code' maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                                    <Button className='w-full' busy={busy} disabled={code.length !== 6} onClick={() => void act(async () => { const r = await publicPost<{ session: string }>(`${API}/verify`, { token, code }); await load(r.session); keepSession(token, r.session); setSession(r.session); })}>Continue</Button>
                                    <Button className='w-full' variant='secondary' disabled={busy} onClick={() => void act(async () => { setCode(''); const r = await publicPost<{ code?: string }>(`${API}/code`, { token }); setCode(r.code ?? ''); })}>Send a new code</Button>
                                </>
                            )}
                            <p className='flex items-center gap-2 text-xs text-muted'><Lock className='h-4 w-4 shrink-0' /> This link is for your company only. Do not forward it.</p>
                        </>
                    )}
                </main>
            )}
        </div>
    );
}
