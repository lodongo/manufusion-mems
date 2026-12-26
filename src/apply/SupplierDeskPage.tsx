import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download } from 'lucide-react';
import { publicPost } from '../lib/backend';
import { SelectField, Alert, Field, TextArea } from '../components/ui';
import { Badge, Button, Spinner, Toggle } from '../admin/kit';
import { messageOf } from '../components/screen';
import { AccessCode, savePdf, type Issued } from '../org/SignedCopy';
import { ConductText, GateIntro, OnlyYou, SecureFrame } from './SecureGate';
import { FilePick } from '../org/PoExtras';
import { SupplierWork, type WorkData } from './SupplierWork';
import { OnboardView, RenewView, type OnboardData, type RenewItem } from './SupplierOnboard';
import type { Upload } from '../org/fileTools';
import { heldSession, keepSession } from '../lib/supplierSession';

// Public page of a supplier: its purchase order, always in the version in force, or a request to keep its prices.

const API = '/api/supplier/desk';
interface Intro { kind: string; buyer: string; supplier: string; number: string; email: string }
interface OLine { no: number; item: string; quantity: number; unit: string; price: number; total: number; dateRequired: string; received: number; full?: boolean }
interface Loaded extends Omit<Intro, 'email'> {
    today: string;
    work?: WorkData | null; onboard?: OnboardData; renew?: RenewItem[];
    order?: { id: string; ver: number; sentAt: string; currency: string; total: number; charges: Array<{ label: string; amount: number }>; grandTotal: number; paymentTerms: string; notes: string; delivered: boolean; lines: OLine[]; ack: { at: string; byName: string } | null; query: { at: string; note: string } | null; replaces: number; reason: string; changes: Array<{ no: number; item: string; what: string; changes: Array<{ label: string; from: string; to: string }> }> } | null;
    coming?: { ver: number; approved: boolean } | null;
    versions?: Array<{ id: string; ver: number; sentAt: string; current: boolean; label: string }>;
    conduct?: { needOwners?: boolean; signed: boolean; signedAt: string; clauses: Array<{ title: string; text: string }>; answers: string; questions: Array<{ id: string; subject: string; text: string; proof: boolean }>; given: Array<{ id: string; answer: string; note: string; fileId?: string }>; returnReason: string };
    price?: { currency: string; until: string; wish: string; status: string; sent: boolean; answered: string; lines: Array<{ no: number; item: string; quantity: number; unit: string; price: number }> };
}
const fmt = (n: number, cur = '') => `${cur ? `${cur} ` : ''}${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const day = (v: string) => (v ? new Date(v).toLocaleDateString() : '');
type Send = (body: Record<string, unknown>) => Promise<void>;
/** Sends and gives the answer back; the page is read again only when asked. */
type Post = <T>(body: Record<string, unknown>) => Promise<T>;

function Who({ d, name, setName, sure, setSure, says }: { d: Loaded; name: string; setName: (v: string) => void; sure: boolean; setSure: (v: boolean) => void; says: string }) {
    return <><Field label='Your name *' value={name} maxLength={80} autoComplete='name' onChange={(e) => setName(e.target.value)} /><div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label={says} checked={sure} onChange={setSure} /><span>{says} for {d.supplier}.</span></div></>;
}

function OrderView({ d, send, post, reload, copy, problem, busy }: { d: Loaded; send: Send; post: Post; reload: () => Promise<void>; copy: (version: string) => void; problem: string; busy: boolean }) {
    const [name, setName] = useState('');
    const [sure, setSure] = useState(false);
    const [asking, setAsking] = useState(false);
    const [note, setNote] = useState('');
    const p = d.order, missing = [name.trim().length < 3 ? 'Your name' : '', asking && note.trim().length < 10 ? 'What must change (10+ characters)' : '', !sure ? 'Your confirmation' : ''].filter(Boolean);
    const versions = d.versions ?? [];
    return (
        <SecureFrame issuer={d.buyer} title={p ? `Purchase order ${p.id}` : `Purchase order ${d.number}`} note={p ? `Version V${p.ver}, sent ${day(p.sentAt)}` : undefined}
            footer={p && !p.ack ? <>
                {problem && <Alert tone='error'>{problem}</Alert>}
                {missing.length > 0 && <p className='text-xs text-soft'>Still needed: {missing.join('; ')}</p>}
                <div className='flex gap-2'>
                    <Button className='flex-1' busy={busy} disabled={!!missing.length} onClick={() => void send({ action: asking ? 'question' : 'confirm', version: p.id, name, note, confirm: sure })}>{asking ? 'Send the question' : `Confirm V${p.ver}`}</Button>
                    <Button variant='secondary' onClick={() => setAsking(!asking)}>{asking ? 'Back' : 'Ask for a change'}</Button>
                </div>
            </> : undefined}>
            {d.coming && <Alert tone='warn'>{p ? `${d.buyer} is preparing a change (V${d.coming.ver}). V${p.ver} stays in force until you get the new version here.` : `V${d.coming.ver} replaces the version you have. ${d.coming.approved ? 'It is approved and will be sent to you shortly.' : 'It is being prepared.'} Do not deliver against an earlier version.`}</Alert>}
            {!p && !d.coming && <Alert tone='error'>This order is not in force any more. Do not deliver or invoice it.</Alert>}
            {p && <>
                {p.ack && <Alert tone='success'>Confirmed by {p.ack.byName} on {day(p.ack.at)}.</Alert>}
                {p.query && !p.ack && <Alert tone='info'>You asked for a change on {day(p.query.at)}: {p.query.note} {d.buyer} will answer you.</Alert>}
                {p.replaces > 0 && <section className='space-y-2 rounded-2xl border border-amber-500/50 bg-panel p-4'>
                    <h2 className='text-sm font-semibold text-ink'>V{p.ver} replaces V{p.replaces}</h2>
                    {p.reason && <p className='text-sm text-soft'>{p.reason}</p>}
                    {p.changes.length ? <ul className='space-y-2 text-sm'>{p.changes.map((c) => <li key={c.no}><p className='text-ink'>{c.item}{c.what === 'removed' ? ': removed' : c.what === 'added' ? ': added' : ''}</p>{c.changes.map((x) => <p key={x.label} className='text-xs text-soft'>{x.label}: {x.from && <><s className='text-muted'>{x.from}</s> </>}<b className='text-ink'>{x.to}</b></p>)}</li>)}</ul> : <p className='text-sm text-soft'>Items, quantities, prices and dates did not change.</p>}
                </section>}
                <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                    <h2 className='text-sm font-semibold text-ink'>Lines</h2>
                    <ul className='divide-y divide-line'>{p.lines.map((l) => <li key={l.no} className='flex justify-between gap-3 py-2 text-sm'><div className='min-w-0'><p className='break-words text-ink'>{l.item}</p><p className='text-xs text-muted'>{fmt(l.quantity)} {l.unit} at {fmt(l.price)}{l.dateRequired ? `, by ${l.dateRequired}` : ''}{l.full ? ', delivered in full' : ''}{l.received ? `, ${fmt(l.received)} received` : ''}</p></div><p className='shrink-0 text-ink'>{fmt(l.total)}</p></li>)}</ul>
                    <dl className='space-y-1 border-t border-line pt-2 text-sm'>{p.charges.map((c, i) => <div key={i} className='flex justify-between'><dt className='text-muted'>{c.label}</dt><dd>{fmt(c.amount)}</dd></div>)}<div className='flex justify-between font-semibold'><dt>Total</dt><dd>{fmt(p.grandTotal, p.currency)}</dd></div></dl>
                    {p.paymentTerms && <p className='text-xs text-muted'>Payment terms: {p.paymentTerms}</p>}
                    {p.notes && <p className='whitespace-pre-line text-sm text-soft'>{p.notes}</p>}
                </section>
                {d.work && <SupplierWork w={d.work} today={d.today} post={(b) => post({ version: p.id, ...b })} done={reload} />}
                {!p.ack && <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                    <h2 className='text-sm font-semibold text-ink'>{asking ? 'Ask for a change' : `Confirm V${p.ver}`}</h2>
                    {asking && <TextArea label='What must change? *' value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} />}
                    <Who d={d} name={name} setName={setName} sure={sure} setSure={setSure} says={asking ? 'I may answer' : 'I accept items, quantities, prices and dates'} />
                </section>}
            </>}
            {versions.length > 0 && <section className='space-y-2 rounded-2xl border border-line bg-panel p-4'>
                <h2 className='text-sm font-semibold text-ink'>Versions you received</h2>
                <ul className='divide-y divide-line'>{versions.map((v) => <li key={v.id} className='flex items-center justify-between gap-3 py-2'><div className='min-w-0 text-sm'><p className='text-ink'>V{v.ver} <Badge tone={v.current ? 'brand' : 'muted'}>{v.label}</Badge></p><p className='text-xs text-muted'>Sent {day(v.sentAt)}</p></div><Button variant='secondary' disabled={busy} aria-label={`Signed PDF of V${v.ver}`} onClick={() => copy(v.id)}><Download className='h-4 w-4' /> PDF</Button></li>)}</ul>
            </section>}
        </SecureFrame>
    );
}

function PriceView({ d, send, problem, busy }: { d: Loaded; send: Send; problem: string; busy: boolean }) {
    const p = d.price!, ended = p.until < d.today;
    const [answer, setAnswer] = useState<'keep' | 'change' | 'decline'>('keep');
    const [until, setUntil] = useState(p.wish);
    const [name, setName] = useState('');
    const [note, setNote] = useState('');
    const [sure, setSure] = useState(false);
    const [prices, setPrices] = useState(p.lines.map((l) => String(l.price)));
    if (p.status !== 'asked' || p.sent) return <SecureFrame issuer={d.buyer} title={`Prices for ${d.number}`}>{p.status === 'kept' ? <div className='space-y-2 text-center'><CheckCircle2 className='mx-auto h-12 w-12 text-emerald-400' /><p className='text-base font-semibold'>Your prices hold until {p.until}</p><p className='text-sm text-soft'>Thank you. {d.buyer} can now finish its approval.</p></div> : <Alert tone='info'>{p.status === 'changed' || p.status === 'declined' ? 'Your answer is received. The buyer will contact you.' : 'This request is closed.'}</Alert>}</SecureFrame>;
    const missing = [answer !== 'decline' && (!until || until < d.today || (answer === 'keep' && until <= p.until)) ? 'A later date' : '', answer === 'change' && prices.some((x) => !(Number(x) > 0)) ? 'Every price' : '', answer !== 'keep' && note.trim().length < 10 ? 'The reason (10+ characters)' : '', name.trim().length < 3 ? 'Your name' : '', !sure ? 'Your confirmation' : ''].filter(Boolean);
    const pick = (v: typeof answer, label: string) => <button type='button' aria-pressed={answer === v} onClick={() => setAnswer(v)} className={`min-h-11 flex-1 rounded-xl border px-3 text-sm ${answer === v ? 'border-brand bg-brand/10 text-ink' : 'border-line text-soft'}`}>{label}</button>;
    return (
        <SecureFrame issuer={d.buyer} title={`Prices for ${d.number}`} note={`Your prices ${ended ? 'ended' : 'end'} on ${p.until}`}
            footer={<>{problem && <Alert tone='error'>{problem}</Alert>}{missing.length > 0 && <p className='text-xs text-soft'>Still needed: {missing.join('; ')}</p>}<Button className='w-full' busy={busy} disabled={!!missing.length} onClick={() => void send({ action: answer, until, name, note, confirm: sure, lines: p.lines.map((l, i) => ({ no: l.no, price: Number(prices[i]) })) })}>{answer === 'keep' ? `Keep the prices until ${until || '...'}` : answer === 'change' ? 'Send the new prices' : 'Send'}</Button></>}>
            <div className='flex flex-wrap gap-2'>{pick('keep', 'Keep the prices')}{pick('change', 'New prices')}{pick('decline', 'No longer offered')}</div>
            <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                <ul className='divide-y divide-line'>{p.lines.map((l, i) => <li key={l.no} className='flex items-end justify-between gap-3 py-2 text-sm'><div className='min-w-0'><p className='break-words text-ink'>{l.item}</p><p className='text-xs text-muted'>{fmt(l.quantity)} {l.unit}</p></div>{answer === 'change' ? <Field className='w-36 shrink-0' label={`Price (${p.currency}) *`} inputMode='decimal' value={prices[i]} onChange={(e) => setPrices(prices.map((x, k) => (k === i ? e.target.value.replace(/[^\d.]/g, '') : x)))} /> : <p className='shrink-0 text-ink'>{fmt(l.price, p.currency)}</p>}</li>)}</ul>
                {answer !== 'decline' && <Field label='Valid until *' type='date' min={d.today} value={until} onChange={(e) => setUntil(e.target.value)} />}
                {answer !== 'keep' && <TextArea label='Reason *' value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} />}
                {answer === 'change' && <p className='text-xs text-muted'>New prices need a new approval, which takes longer.</p>}
                <Who d={d} name={name} setName={setName} sure={sure} setSure={setSure} says='I may answer' />
            </section>
        </SecureFrame>
    );
}

type Given = { answer: string; note: string; file: Upload | null; fileId: string };
function ConductView({ d, send, problem, busy, onError }: { d: Loaded; send: Send; problem: string; busy: boolean; onError: (m: string) => void }) {
    const c = d.conduct!;
    const [name, setName] = useState('');
    const [title, setTitle] = useState('');
    const [sure, setSure] = useState(false);
    const [given, setGiven] = useState<Record<string, Given>>(() => Object.fromEntries(c.questions.map((q) => { const g = c.given.find((x) => x.id === q.id); return [q.id, { answer: g?.answer ?? '', note: g?.note ?? '', file: null, fileId: g?.fileId ?? '' }]; })));
    const put = (id: string, p: Partial<Given>) => setGiven({ ...given, [id]: { ...given[id], ...p } });
    const [owners, setOwners] = useState([{ name: '', role: 'owner', kind: 'person', country: '', share: '' }]);
    const [complete, setComplete] = useState(false);
    const listing = !!c.needOwners && (!c.signed || c.questions.length === 0), signing = !c.signed, asking = c.signed && c.questions.length > 0;
    const open = asking ? c.questions.filter((q) => { const g = given[q.id]; return !g.answer || (q.proof && g.answer === 'yes' && !g.file && !g.fileId) || (g.answer !== 'yes' && g.note.trim().length < 5); }).length : 0;
    const missing = [open ? `${open} question(s)` : '', listing && (owners.some((x) => x.name.trim().length < 3) || !complete) ? 'Every owner and director' : '', name.trim().length < 3 ? 'Your name' : '', !sure ? 'Your confirmation' : ''].filter(Boolean);
    const go = () => { const own = listing ? { owners, ownersComplete: complete } : {}; void send(signing ? { action: 'sign', name, title, confirm: sure, ...own } : !asking ? { action: 'owners', name, confirm: sure, ...own } : { action: 'answers', name, confirm: sure, answers: c.questions.map((q) => ({ id: q.id, answer: given[q.id].answer, note: given[q.id].note, fileId: given[q.id].fileId, ...(given[q.id].file ? { file: given[q.id].file } : {}) })) }).then(() => setSure(false)); };
    if (!signing && !asking && !listing) return <SecureFrame issuer={d.buyer} title='Supplier code of conduct'><div className='space-y-2 text-center'><CheckCircle2 className='mx-auto h-12 w-12 text-emerald-500' /><p className='text-base font-semibold'>Thank you. Nothing else is needed.</p><p className='text-sm text-soft'>Signed on {day(c.signedAt)}.{c.answers === 'answered' ? ` ${d.buyer} reviews your answers.` : ''}</p></div><ConductText clauses={c.clauses} /></SecureFrame>;
    return (
        <SecureFrame issuer={d.buyer} title={signing ? 'Supplier code of conduct' : asking ? 'How you work' : 'Owners and directors'} note={d.supplier}
            footer={<>{problem && <Alert tone='error'>{problem}</Alert>}{missing.length > 0 && <p className='text-xs text-soft'>Still needed: {missing.join('; ')}</p>}<Button className='w-full' busy={busy} disabled={!!missing.length} onClick={go}>{signing ? 'Sign' : asking ? 'Send the answers' : 'Send'}</Button></>}>
            {signing ? <section className='rounded-2xl border border-line bg-panel p-4'><ConductText clauses={c.clauses} open /></section> : asking && <>
                {c.returnReason && <Alert tone='warn'>{d.buyer} asks you to correct this: {c.returnReason}</Alert>}
                <p className='text-sm text-soft'>{c.questions.length} questions. Attach proof where asked, up to 450 KB for each file.</p>
                {c.questions.map((q, i) => { const g = given[q.id]; return (
                    <section key={q.id} className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                        <p className='text-xs text-muted'>{i + 1} of {c.questions.length}, {q.subject}</p><h2 className='text-sm font-semibold text-ink'>{q.text}</h2>
                        <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>{([['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No'], ['na', 'Does not apply']] as const).map(([v, l]) => <button key={v} type='button' aria-pressed={g.answer === v} onClick={() => put(q.id, { answer: v })} className={`min-h-11 rounded-xl border px-2 text-sm ${g.answer === v ? 'border-brand bg-brand/10 text-ink' : 'border-line text-soft'}`}>{l}</button>)}</div>
                        {g.answer && g.answer !== 'yes' && <TextArea label='Explain briefly *' value={g.note} maxLength={400} onChange={(e) => put(q.id, { note: e.target.value })} />}
                        {q.proof && g.answer === 'yes' && <FilePick label={g.fileId && !g.file ? 'Proof already sent. Choose a file to replace it.' : 'Proof *'} value={g.file} onPick={(file) => put(q.id, { file })} onError={onError} />}
                    </section>
                ); })}
            </>}
            {listing && <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                <h2 className='text-sm font-semibold text-ink'>Owners and directors *</h2>
                <p className='text-sm text-soft'>List everyone who owns 25% or more, also through other companies, and every director. Write names in Latin letters, as in the passport or company register.</p>
                {owners.map((x, i) => { const put1 = (p: Partial<typeof x>) => setOwners(owners.map((y, k) => (k === i ? { ...y, ...p } : y))); return (
                    <div key={i} className='space-y-2 rounded-xl border border-line p-3'>
                        <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><Field label='Full name *' value={x.name} maxLength={120} onChange={(e) => put1({ name: e.target.value })} /></div>{owners.length > 1 && <Button variant='secondary' onClick={() => setOwners(owners.filter((_, k) => k !== i))}>Remove</Button>}</div>
                        <div className='grid grid-cols-2 gap-2'>
                            <SelectField label='Role' value={x.role} onChange={(e) => put1({ role: e.target.value })}><option value='owner'>Owner</option><option value='director'>Director</option></SelectField>
                            <SelectField label='Is a' value={x.kind} onChange={(e) => put1({ kind: e.target.value })}><option value='person'>Person</option><option value='company'>Company</option></SelectField>
                            <Field label='Country' value={x.country} maxLength={60} onChange={(e) => put1({ country: e.target.value })} />
                            {x.role === 'owner' && <Field label='Share, %' inputMode='decimal' value={x.share} onChange={(e) => put1({ share: e.target.value.replace(/[^\d.]/g, '') })} />}
                        </div>
                    </div>
                ); })}
                <Button variant='secondary' disabled={owners.length >= 40} onClick={() => setOwners([...owners, { name: '', role: 'director', kind: 'person', country: '', share: '' }])}>Add a person or company</Button>
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='The list is complete' checked={complete} onChange={setComplete} /><span>The list is complete.</span></div>
            </section>}
            <section className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                {signing && <Field label='Your job title' value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />}
                <Who d={d} name={name} setName={setName} sure={sure} setSure={setSure} says={signing ? 'We accept this code, and I may sign' : 'The answers are true, and I may answer'} />
            </section>
        </SecureFrame>
    );
}

export default function SupplierDeskPage({ token }: { token: string }) {
    const [intro, setIntro] = useState<Intro | null>(null);
    const [error, setError] = useState('');
    const from = useMemo(() => heldSession(token), [token]);
    const [sent, setSent] = useState(!!from);
    const [code, setCode] = useState(from?.code ?? '');
    const [busy, setBusy] = useState(false);
    // Kept in memory only: closing the page ends the session.
    const [session, setSession] = useState('');
    const [data, setData] = useState<Loaded | null>(null);
    const [copied, setCopied] = useState<Issued | null>(null);
    useEffect(() => { publicPost<Intro>(`${API}/open`, { token }).then(setIntro).catch((e) => setError(messageOf(e))); }, [token]);
    const act = async (fn: () => Promise<void>) => {
        setBusy(true); setError('');
        try { await fn(); } catch (e) { const m = messageOf(e); setError(m); if (/session has ended/i.test(m)) { setSession(''); setData(null); setSent(false); setCode(''); } } finally { setBusy(false); }
    };
    const load = async (s: string) => setData(await publicPost<Loaded>(`${API}/load`, { token, session: s }));
    useEffect(() => { if (from?.session) void act(async () => { await load(from.session); setSession(from.session); }); }, [from]);
    const send: Send = (body) => act(async () => { try { await publicPost(`${API}/answer`, { token, session, ...body }); } finally { await load(session); } });
    const post: Post = (body) => publicPost(`${API}/answer`, { token, session, ...body }), reload = () => load(session);
    const copy = (version: string) => void act(async () => { const c = await publicPost<Issued>(`${API}/copy`, { token, session, version }); setCopied(c); await savePdf(c.data, c.name); });
    if (copied) return <SecureFrame issuer={data?.buyer ?? ''} title={`Signed copy ${copied.printId}`} footer={<Button className='w-full' onClick={() => setCopied(null)}>Back to the order</Button>}>{copied.state !== 'final' && <Alert tone='warn'>Every page is marked: {copied.mark}.</Alert>}<AccessCode code={copied.code} /><p className='text-sm text-soft'>Anyone who scans the QR code on the copy needs this code.</p></SecureFrame>;
    if (data && session && data.onboard) return <OnboardView key={data.onboard.status} d={data.onboard} buyer={data.buyer} supplier={data.supplier} today={data.today} post={post} reload={reload} />;
    if (data && session && data.renew) return <RenewView items={data.renew} buyer={data.buyer} supplier={data.supplier} today={data.today} post={post} reload={reload} />;
    if (data && session) return data.kind === 'conduct' ? <ConductView key={`${data.conduct?.signed}|${data.conduct?.answers}`} d={data} send={send} problem={error} busy={busy} onError={setError} /> : data.kind === 'order' ? <OrderView key={`${data.order?.id}|${data.order?.ack?.at}|${data.order?.query?.at}`} d={data} send={send} post={post} reload={reload} copy={copy} problem={error} busy={busy} /> : <PriceView key={data.price?.status} d={data} send={send} problem={error} busy={busy} />;
    return (
        <SecureFrame issuer={intro?.buyer ?? 'MEMS'} title={!intro ? 'Secure page' : intro.kind === 'conduct' ? 'Supplier code of conduct' : intro.kind === 'onboard' ? 'Register as a supplier' : intro.kind === 'renew' ? 'New documents' : intro.kind === 'order' ? `Purchase order ${intro.number}` : `Prices for ${intro.number}`}>
            {error && <Alert tone='error'>{error}</Alert>}
            {!intro ? !error && <Spinner /> : <>
                <GateIntro heading={intro.supplier}>{intro.kind === 'onboard' ? `${intro.buyer} invites you to register. Have your registration, tax and bank details ready.` : intro.kind === 'renew' ? `${intro.buyer} needs a current document from you.` : intro.kind === 'conduct' ? `${intro.buyer} asks its suppliers to sign its code of conduct.` : intro.kind === 'order' ? 'Here you see the order in the version in force, and confirm it.' : `${intro.buyer} asks if you can keep your prices.`} We send a one-time code to {intro.email} to make sure it is you.</GateIntro>
                {!sent ? <Button className='w-full' busy={busy} onClick={() => void act(async () => { const r = await publicPost<{ code?: string }>(`${API}/code`, { token }); setSent(true); setCode(r.code ?? ''); })}>Send me the code</Button> : <>
                    <Field label='Code from the email' inputMode='numeric' autoComplete='one-time-code' maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                    <Button className='w-full' busy={busy} disabled={code.length !== 6} onClick={() => void act(async () => { const r = await publicPost<{ session: string }>(`${API}/verify`, { token, code }); await load(r.session); keepSession(token, r.session); setSession(r.session); })}>Continue</Button>
                    <Button className='w-full' variant='secondary' disabled={busy} onClick={() => void act(async () => { setCode(''); const r = await publicPost<{ code?: string }>(`${API}/code`, { token }); setCode(r.code ?? ''); })}>Send a new code</Button>
                </>}
                <OnlyYou>This link is for your company only. Do not forward it.</OnlyYou>
            </>}
        </SecureFrame>
    );
}
