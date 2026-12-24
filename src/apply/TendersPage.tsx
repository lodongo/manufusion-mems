import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { publicPost } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SearchField, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner } from '../admin/kit';
import { messageOf } from '../components/screen';
import { FilePick } from '../org/PoExtras';
import type { Upload } from '../org/fileTools';
import { SecureFrame } from './SecureGate';

// Public page of an organization: its tenders and their results. Anyone can read. Taking part or complaining needs a
// one-time code sent to the visitor's email.

const API = '/api/tenders';
interface Award { supplier: string; total: number; currency: string; at: string; until: string; offers: number }
interface Row { id: string; number: string; title: string; status: string; publishedAt: string; closingAt: string; items: number; award: Award | null }
interface Full extends Row { buyer: string; scope: string; eligibility: string; terms: string; cancelReason: string; lines: Array<{ no: number; item: string; quantity: number; unit: string }>; criteria: Array<{ label: string; weight: number }>; changes: Array<{ at: string; text: string }>; decisions: Array<{ id: string; at: string; upheld: boolean; summary: string }> }
const STATUS: Record<string, [string, 'brand' | 'warn' | 'muted' | 'danger']> = { open: ['Open', 'brand'], evaluation: ['Closed, being evaluated', 'muted'], awarded: ['Awarded', 'brand'], cancelled: ['Cancelled', 'danger'] };
const day = (v: string) => new Date(v).toLocaleDateString();
const box = 'space-y-2 rounded-2xl border border-line bg-panel p-4';

function List({ portal }: { portal: string }) {
    const [d, setD] = useState<{ buyer: string; rows: Row[] } | null>(null);
    const [error, setError] = useState('');
    const [q, setQ] = useState('');
    const [all, setAll] = useState(false);
    useEffect(() => { publicPost<{ buyer: string; rows: Row[] }>(`${API}/list`, { portal }).then(setD).catch((e) => setError(messageOf(e))); }, [portal]);
    const rows = (d?.rows ?? []).filter((r) => (all || r.status === 'open') && `${r.number} ${r.title} ${r.award?.supplier ?? ''}`.toLowerCase().includes(q.toLowerCase()));
    return (
        <SecureFrame issuer={d?.buyer ?? 'MEMS'} title='Tenders'>
            {error && <Alert tone='error'>{error}</Alert>}
            {!d ? !error && <Spinner /> : <>
                <SearchField label='Search tenders' placeholder='Search' value={q} onChange={(e) => setQ(e.target.value)} />
                <div className='flex gap-2'>{[false, true].map((v) => <button key={String(v)} type='button' aria-pressed={all === v} onClick={() => setAll(v)} className={`min-h-11 flex-1 rounded-xl border px-3 text-sm ${all === v ? 'border-brand bg-brand/10 text-ink' : 'border-line text-soft'}`}>{v ? 'All, with results' : 'Open now'}</button>)}</div>
                <ul className='space-y-3'>{rows.map((r) => <li key={r.id}><button type='button' onClick={() => navigate(`tenders/${portal}/${r.id}`)} className='flex w-full items-center gap-3 rounded-2xl border border-line bg-panel p-4 text-left'><div className='min-w-0 flex-1 space-y-1'><Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge><p className='break-words text-sm font-semibold text-ink'>{r.title}</p><p className='text-xs text-muted'>{r.number}. {r.award ? `Awarded to ${r.award.supplier} on ${day(r.award.at)}` : `${r.status === 'open' ? 'Closes' : 'Closed'} ${new Date(r.closingAt).toLocaleString()}`}</p></div><ChevronRight className='h-5 w-5 shrink-0 text-muted' /></button></li>)}</ul>
                {!rows.length && <p className='text-sm text-soft'>{d.rows.length ? 'No tender matches.' : 'No tender is published yet.'}</p>}
            </>}
        </SecureFrame>
    );
}

type Mode = 'interest' | 'complain';
function Act({ d, portal, mode, onBack }: { d: Full; portal: string; mode: Mode; onBack: () => void }) {
    const [f, setF] = useState({ email: '', code: '', company: '', name: '', country: '', phone: '', registration: '', about: mode === 'complain' ? 'terms' : '', grounds: '', remedy: '' });
    const [ticket, setTicket] = useState('');
    // Kept in memory only: leaving the page ends the session.
    const [session, setSession] = useState('');
    const [file, setFile] = useState<Upload | null>(null);
    const [sure, setSure] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [done, setDone] = useState('');
    const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
    const act = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } };
    const missing = (mode === 'interest'
        ? [f.company.trim().length < 3 ? 'Company' : '', f.registration.trim().length < 3 ? 'Registration number' : '', f.country.trim().length < 2 ? 'Country' : '', f.name.trim().length < 3 ? 'Your name' : '', f.about.trim().length < 10 ? 'What you supply (10+ characters)' : '']
        : [f.company.trim().length < 3 ? 'Company' : '', f.name.trim().length < 3 ? 'Your name' : '', f.grounds.trim().length < 30 ? 'What is wrong (30+ characters)' : '', f.remedy.trim().length < 10 ? 'What should happen (10+ characters)' : '']).concat(sure ? '' : 'Your confirmation').filter(Boolean);
    const send = () => act(async () => {
        const r = await publicPost<{ id?: string; holds?: boolean }>(`${API}/${mode}`, { ticket, session, ...f, file, confirm: sure });
        setDone(mode === 'interest' ? 'Your request was sent. The buyer answers by email, with your own secure link or the reason why not.' : `Your complaint has number ${r.id}. ${r.holds ? 'The contract waits until it is decided. ' : ''}You get the decision by email.`);
    });
    const title = mode === 'interest' ? 'Take part' : 'Complain';
    if (done) return <SecureFrame issuer={d.buyer} title={title} footer={<Button className='w-full' onClick={onBack}>Back to the tender</Button>}><div className='space-y-3 text-center'><CheckCircle2 className='mx-auto h-12 w-12 text-emerald-500' /><p className='text-sm text-ink'>{done}</p></div></SecureFrame>;
    const footer = session
        ? <>{error && <Alert tone='error'>{error}</Alert>}{missing.length > 0 && <p className='text-xs text-soft'>Still needed: {missing.join('; ')}</p>}<div className='flex gap-2'><Button className='flex-1' busy={busy} disabled={!!missing.length} onClick={() => void send()}>Send</Button><Button variant='secondary' onClick={onBack}>Back</Button></div></>
        : <>{error && <Alert tone='error'>{error}</Alert>}<div className='flex gap-2'>{ticket ? <Button className='flex-1' busy={busy} disabled={f.code.length !== 6} onClick={() => void act(async () => setSession((await publicPost<{ session: string }>(`${API}/verify`, { ticket, code: f.code })).session))}>Continue</Button> : <Button className='flex-1' busy={busy} disabled={!/^\S+@\S+\.\S{2,}$/.test(f.email)} onClick={() => void act(async () => setTicket((await publicPost<{ ticket: string }>(`${API}/code`, { portal, id: d.id, email: f.email })).ticket))}>Send me a code</Button>}<Button variant='secondary' onClick={ticket ? () => { setTicket(''); set({ code: '' }); } : onBack}>Back</Button></div></>;
    return (
        <SecureFrame issuer={d.buyer} title={title} note={d.title} footer={footer}>
            {!session ? <section className={box}>
                <p className='text-sm text-soft'>{ticket ? `Enter the code we sent to ${f.email}. It works for 10 minutes.` : 'We first check your email address with a one-time code. Use the address of your company.'}</p>
                {ticket ? <Field label='Code from the email' inputMode='numeric' autoComplete='one-time-code' maxLength={6} value={f.code} onChange={(e) => set({ code: e.target.value.replace(/\D/g, '') })} /> : <Field label='Your work email *' type='email' inputMode='email' autoComplete='email' value={f.email} onChange={(e) => set({ email: e.target.value.trim() })} />}
            </section> : <section className={box}>
                <Field label='Company *' autoComplete='organization' value={f.company} maxLength={120} onChange={(e) => set({ company: e.target.value })} />
                <Field label='Your name *' autoComplete='name' value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
                {mode === 'interest' ? <>
                    <Field label='Company registration number *' value={f.registration} maxLength={30} onChange={(e) => set({ registration: e.target.value })} />
                    <Field label='Country *' autoComplete='country-name' value={f.country} maxLength={60} onChange={(e) => set({ country: e.target.value })} />
                    <Field label='Phone' type='tel' autoComplete='tel' value={f.phone} maxLength={25} onChange={(e) => set({ phone: e.target.value })} />
                    <TextArea label='What do you supply? *' value={f.about} maxLength={600} onChange={(e) => set({ about: e.target.value })} />
                </> : <>
                    <SelectField label='What is it about? *' value={f.about} onChange={(e) => set({ about: e.target.value })}><option value='terms'>The tender terms</option><option value='refusal'>Refusal to take part</option><option value='evaluation'>The evaluation</option><option value='award'>The award</option><option value='conduct'>Conduct of a person</option></SelectField>
                    <TextArea label='What is wrong? *' rows={5} value={f.grounds} maxLength={3000} onChange={(e) => set({ grounds: e.target.value })} />
                    <TextArea label='What should happen? *' value={f.remedy} maxLength={600} onChange={(e) => set({ remedy: e.target.value })} />
                    <FilePick label='Document, if you have one' value={file} onPick={setFile} onError={setError} />
                </>}
                <label className='flex min-h-11 items-center gap-3 text-sm text-ink'><input type='checkbox' className='h-5 w-5 shrink-0 accent-emerald-500' checked={sure} onChange={(e) => setSure(e.target.checked)} />{mode === 'interest' ? 'I may act for my company' : 'What I say here is true'}</label>
            </section>}
        </SecureFrame>
    );
}

function One({ portal, id }: { portal: string; id: string }) {
    const [d, setD] = useState<Full | null>(null);
    const [error, setError] = useState('');
    const [mode, setMode] = useState<Mode | ''>('');
    useEffect(() => { publicPost<Full>(`${API}/get`, { portal, id }).then(setD).catch((e) => setError(messageOf(e))); }, [portal, id]);
    if (d && mode) return <Act d={d} portal={portal} mode={mode} onBack={() => setMode('')} />;
    return (
        <SecureFrame issuer={d?.buyer ?? 'MEMS'} title={d?.title ?? 'Tender'} note={d?.number}
            footer={d ? <div className='flex gap-2'>{d.status === 'open' && <Button className='flex-1' onClick={() => setMode('interest')}>Take part</Button>}<Button className={d.status === 'open' ? '' : 'flex-1'} variant='secondary' onClick={() => setMode('complain')}>Complain</Button><Button variant='secondary' onClick={() => navigate(`tenders/${portal}`)}>All tenders</Button></div> : undefined}>
            {error && <Alert tone='error'>{error}</Alert>}
            {!d ? !error && <Spinner /> : <>
                <div className='flex flex-wrap items-center gap-2'><Badge tone={STATUS[d.status][1]}>{STATUS[d.status][0]}</Badge>{d.status !== 'awarded' && d.status !== 'cancelled' && <span className='text-sm text-soft'>{d.status === 'open' ? 'Closes' : 'Closed'} {new Date(d.closingAt).toLocaleString()}</span>}</div>
                {d.cancelReason && <Alert tone='warn'>{d.cancelReason}</Alert>}
                {d.award && <section className={box}><h2 className='text-sm font-semibold text-ink'>Result</h2><p className='text-sm text-ink'>Awarded to {d.award.supplier} for {d.award.currency} {d.award.total.toLocaleString()}</p><p className='text-xs text-muted'>{d.award.offers} offer(s) received. Told on {day(d.award.at)}. The contract follows on {day(d.award.until)} at the earliest.</p></section>}
                {d.changes.length > 0 && <Alert tone='info'>{d.changes[d.changes.length - 1].text}</Alert>}
                <section className={box}><h2 className='text-sm font-semibold text-ink'>What is bought</h2><p className='whitespace-pre-line break-words text-sm text-soft'>{d.scope}</p><ul className='divide-y divide-line'>{d.lines.map((l) => <li key={l.no} className='flex justify-between gap-3 py-2 text-sm'><span className='min-w-0 break-words text-ink'>{l.item}</span><span className='shrink-0 text-soft'>{l.quantity.toLocaleString()} {l.unit}</span></li>)}</ul></section>
                <section className={box}><h2 className='text-sm font-semibold text-ink'>Who may take part</h2><p className='whitespace-pre-line break-words text-sm text-soft'>{d.eligibility}</p></section>
                {d.criteria.length > 0 && <section className={box}><h2 className='text-sm font-semibold text-ink'>How offers are scored</h2><ul className='space-y-1 text-sm'>{d.criteria.map((c) => <li key={c.label} className='flex justify-between gap-3'><span className='text-soft'>{c.label}</span><span className='text-ink'>{c.weight}%</span></li>)}</ul></section>}
                {d.terms && <section className={box}><h2 className='text-sm font-semibold text-ink'>Main terms</h2><p className='whitespace-pre-line break-words text-sm text-soft'>{d.terms}</p></section>}
                {d.decisions.length > 0 && <section className={box}><h2 className='text-sm font-semibold text-ink'>Complaints decided</h2><ul className='space-y-2 text-sm'>{d.decisions.map((c) => <li key={c.id}><p className='text-ink'>{c.upheld ? 'Found right' : 'Not accepted'}, {day(c.at)}</p><p className='text-soft'>{c.summary}</p></li>)}</ul></section>}
            </>}
        </SecureFrame>
    );
}
export default function TendersPage({ path }: { path: string }) {
    const [portal, id] = path.split('/');
    return id ? <One key={id} portal={portal} id={id} /> : <List portal={portal} />;
}
