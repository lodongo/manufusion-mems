import { useState } from 'react';
import { Paperclip, Send } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, TextArea } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { Screen, messageOf, useConfirm } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { fmtDate } from '../admin/format';
import { FilePick, Section } from './PoExtras';
import { openStored, type Upload } from './fileTools';
import type { Answer, Question } from '../shared/supplierConduct';

// The code of conduct every supplier signs, and the reviewed answers of high-risk suppliers.

const API = '/api/org/procurement/conduct';
const BASE = 'organization_home/supplier_conduct';
const CODE: Record<string, string> = { none: 'Not sent', sent: 'Waiting for the supplier', paper: 'Paper copy to accept', signed: 'Signed' };
const ANSWERS: Record<string, string> = { not_needed: 'Not needed', needed: 'Not asked yet', asked: 'Waiting for the supplier', answered: 'To review', returned: 'Sent back', reviewed: 'Reviewed', ended: 'Ended, ask again' };
const good = (s: string) => (['signed', 'reviewed'].includes(s) ? 'brand' : s === 'not_needed' ? 'muted' : 'warn') as 'brand' | 'muted' | 'warn';
interface Row { id: string; name: string; risk: string; email: boolean; code: string; answers: string; high: boolean; score: number | null; until: string; signedAt: string; sentAt: string }
interface ListData { rows: Row[]; can: { send: boolean; review: boolean } }
interface Detail extends Omit<Row, 'email' | 'signedAt' | 'sentAt'> {
    version: number; clauses: Array<{ title: string; text: string }>; questions: Question[]; codeBy: { name: string; title: string; at: string; how: string }; paper: { byName: string; at: string; signer: string; fileId: string } | null;
    answersGiven: Array<{ id: string; answer: Answer; note: string; fileId: string }>; files: Array<{ id: string; name: string }>; answeredBy: string; answeredAt: string; refused: string[]; missed: string[]; reviewNote: string; returnReason: string; history: Array<{ at: string; byName: string; action: string; note: string }>;
    ownersDeclared: Array<{ name: string; role: string; kind: string; country: string; share: number | null }>; ownersBy: string;
    can: { send: boolean; paper: boolean; acceptPaper: boolean; review: boolean }; why: string;
}
const COLS: Array<Column<Row>> = [
    { key: 'name', label: 'Supplier', value: (r) => r.name, render: (r) => <span className='font-semibold text-ink'>{r.name}</span> },
    { key: 'code', label: 'Code of conduct', value: (r) => CODE[r.code], render: (r) => <Badge tone={good(r.code)}>{CODE[r.code]}</Badge> },
    { key: 'risk', label: 'Risk', value: (r) => r.risk },
    { key: 'answers', label: 'Questions', value: (r) => ANSWERS[r.answers], render: (r) => <Badge tone={good(r.answers)}>{ANSWERS[r.answers]}</Badge> },
    { key: 'score', label: 'Score', type: 'number', value: (r) => r.score },
    { key: 'until', label: 'Valid until', type: 'date', value: (r) => r.until, render: (r) => (r.until ? fmtDate(r.until) : '') },
    { key: 'signed', label: 'Signed on', type: 'date', value: (r) => r.signedAt, render: (r) => (r.signedAt ? fmtDate(r.signedAt) : '') },
    { key: 'sent', label: 'Last sent', type: 'date', value: (r) => r.sentAt, render: (r) => (r.sentAt ? fmtDate(r.sentAt) : ''), hidden: true },
    { key: 'id', label: 'Number', value: (r) => r.id, hidden: true },
];
const SAY: Record<Answer, string> = { yes: 'Yes', partly: 'Partly', no: 'No', na: 'Does not apply' };

function Paper({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: (m: string) => void }) {
    const [name, setName] = useState('');
    const [file, setFile] = useState<Upload | null>(null);
    const [sure, setSure] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const save = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/paper`, { vendorId: id, name, file, confirm: sure }); onDone('Recorded. Another person accepts it.'); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title='Signed on paper' onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={name.trim().length < 3 || !file || !sure} onClick={() => void save()}>Record</Button>}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Field label='Who signed for the supplier? *' value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            <FilePick label='Signed document *' value={file} onPick={setFile} onError={setProblem} />
            <label className='flex min-h-11 items-center gap-3 text-sm text-ink'><input type='checkbox' className='h-5 w-5 accent-emerald-500' checked={sure} onChange={(e) => setSure(e.target.checked)} />I saw the signed document</label>
        </Sheet>
    );
}

function DetailView({ id }: { id: string }) {
    const { data: d, error, loading, reload } = useLoad(() => callBackend<Detail>(`${API}/get`, { vendorId: id }), [id]);
    const [refused, setRefused] = useState<string[]>([]);
    const [note, setNote] = useState('');
    const [paper, setPaper] = useState(false);
    const confirm = useConfirm();
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [problem, setProblem] = useState('');
    if (loading && !d) return <Spinner />;
    if (error || !d) return <Alert tone='error'>{error || 'The supplier could not be loaded.'}</Alert>;
    const act = async (path: string, body: Record<string, unknown>, says: string) => { setBusy(true); setProblem(''); setNotice(''); try { await callBackend(`${API}/${path}`, body); setNotice(says); setNote(''); setPaper(false); reload(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    const file = (fileId: string) => void openStored(`${API}/file`, { vendorId: id, fileId }).catch((e) => setProblem(messageOf(e)));
    const ask = d.high && ['needed', 'ended', 'asked', 'returned'].includes(d.answers), send = d.can.send && (d.code !== 'signed' || ask);
    const review = (action: string, says: string) => act('review', { vendorId: id, action, note, refused }, says);
    const reviewing = d.can.review || d.can.acceptPaper, ready = note.trim().length >= 10;
    return (
        <Screen title={d.name} eyebrow='Supplier conduct' subtitle={d.risk ? `${d.risk} risk` : ''} onBack={() => navigate(BASE)} actions={send ? <Button busy={busy} onClick={() => void act('send', { vendorIds: [id] }, 'Sent to the supplier.')}><Send className='mr-1 h-4 w-4' /> {d.code === 'none' ? 'Send' : 'Send again'}</Button> : undefined}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {problem && <Alert tone='error'>{problem}</Alert>}
            {d.why && <Alert tone='info'>{d.why}</Alert>}
            <Section title='Code of conduct' right={<Badge tone={good(d.code)}>{CODE[d.code]}</Badge>}>
                {d.code === 'signed' ? <p className='text-sm text-soft'>{d.codeBy.name}{d.codeBy.title ? `, ${d.codeBy.title}` : ''}, {fmtDate(d.codeBy.at)}, {d.codeBy.how}.</p> : <p className='text-sm text-soft'>This supplier gets no award before it signs.</p>}
                {d.paper && <button type='button' className='flex min-h-11 items-center gap-2 text-sm text-brand' onClick={() => file(d.paper!.fileId)}><Paperclip className='h-4 w-4' /> Signed by {d.paper.signer}, recorded by {d.paper.byName}</button>}
                {d.can.paper && !d.paper && <Button variant='secondary' onClick={() => setPaper(true)}>Signed on paper</Button>}
                <details className='text-sm'><summary className='flex min-h-11 cursor-pointer items-center text-brand'>Read the code</summary><dl className='space-y-2'>{d.clauses.map((c) => <div key={c.title}><dt className='font-semibold text-ink'>{c.title}</dt><dd className='text-soft'>{c.text}</dd></div>)}</dl></details>
            </Section>
            {(d.high || d.answersGiven.length > 0) && <Section title='Questions for high risk' right={<Badge tone={good(d.answers)}>{ANSWERS[d.answers]}</Badge>}>
                {d.score !== null && <p className='text-sm text-soft'>Score {d.score} of 100 until {fmtDate(d.until)}. It counts when quotations are compared.</p>}
                {d.missed.length > 0 && <Alert tone='warn'>Key points not met: {d.missed.join(' ')}</Alert>}
                {d.returnReason && <Alert tone='warn'>Sent back: {d.returnReason}</Alert>}
                {d.reviewNote && <p className='text-sm text-soft'>Review: {d.reviewNote}</p>}
                {d.answersGiven.length > 0 && <ul className='divide-y divide-line'>{d.questions.map((q) => { const a = d.answersGiven.find((x) => x.id === q.id), no = d.can.review ? refused.includes(q.id) : d.refused.includes(q.id); return (
                    <li key={q.id} className='space-y-1 py-3 text-sm'>
                        <p className='text-xs text-muted'>{q.subject}</p><p className='text-ink'>{q.text}</p>
                        <p className={no ? 'text-red-500 line-through' : 'text-soft'}>{a ? SAY[a.answer] : 'No answer'}{a?.note ? `: ${a.note}` : ''}</p>
                        <div className='flex flex-wrap items-center gap-3'>{a?.fileId && <button type='button' className='flex min-h-11 items-center gap-2 text-brand' onClick={() => file(a.fileId)}><Paperclip className='h-4 w-4' /> Proof</button>}{d.can.review && a && a.answer !== 'no' && <label className='flex min-h-11 items-center gap-2 text-ink'><input type='checkbox' className='h-5 w-5 accent-emerald-500' checked={no} onChange={(e) => setRefused(e.target.checked ? [...refused, q.id] : refused.filter((x) => x !== q.id))} />Not accepted</label>}</div>
                    </li>
                ); })}</ul>}
            </Section>}
            {reviewing && <Section title='Your review'>
                <TextArea label='What did you check? (10+ characters) *' value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} />
                <div className='flex flex-wrap gap-2'>
                    {d.can.acceptPaper && <><Button busy={busy} disabled={!ready} onClick={() => void review('paper', 'Signature accepted.')}>Accept the signature</Button><Button variant='secondary' disabled={busy || !ready} onClick={() => void review('paper_refuse', 'Signature refused.')}>Refuse it</Button></>}
                    {d.can.review && <><Button busy={busy} disabled={!ready} onClick={() => void review('accept', 'Review saved.')}>Save the review</Button><Button variant='secondary' disabled={busy || !ready} onClick={() => void review('return', 'Sent back. Send the page again so the supplier can correct it.')}>Send back</Button></>}
                </div>
            </Section>}
            {d.history.length > 0 && <Section title='History'><ul className='space-y-2 text-sm'>{d.history.map((h, i) => <li key={i}><p className='text-ink'>{h.action}, {h.byName}</p><p className='text-xs text-muted'>{new Date(h.at).toLocaleString()}{h.note ? `. ${h.note}` : ''}</p></li>)}</ul></Section>}
            {d.ownersDeclared.length > 0 && <Section title='Owners and directors declared' right={<Badge tone='warn'>To check</Badge>}>
                <p className='text-sm text-soft'>Declared by {d.ownersBy}. Compare them with the company documents. MEMS screens every name once you accept them.</p>
                <ul className='divide-y divide-line text-sm'>{d.ownersDeclared.map((x, i) => <li key={i} className='py-2 text-ink'>{x.name}<span className='block text-xs text-muted'>{x.role === 'director' ? 'Director' : `Owner${x.share ? `, ${x.share}%` : ''}`}{x.kind === 'company' ? ', company' : ''}{x.country ? `, ${x.country}` : ''}</span></li>)}</ul>
                {d.can.send && <Button onClick={() => confirm.ask({ title: 'Accept the owners and directors', message: 'They replace the ones on record.', confirmLabel: 'Accept', acknowledge: 'I compared the names with the company documents.' }, async () => { await callBackend(`${API}/owners`, { vendorId: id, confirm: true }); setNotice('Accepted. MEMS compares the names with the official lists.'); reload(); })}>Accept</Button>}
            </Section>}
            {confirm.sheet}
            {paper && <Paper id={id} onClose={() => setPaper(false)} onDone={(m) => { setNotice(m); setPaper(false); reload(); }} />}
        </Screen>
    );
}

export default function SupplierConduct({ id }: { id?: string }) {
    const { data, error, loading, reload } = useLoad(() => (id ? Promise.resolve(null) : callBackend<ListData>(`${API}/list`)), [id]);
    const [notice, setNotice] = useState('');
    const confirm = useConfirm();
    if (id) return <DetailView key={id} id={id} />;
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Supplier conduct could not be loaded.'}</Alert>;
    const due = data.rows.filter((r) => r.email && (r.code === 'none' || (r.high && ['needed', 'ended'].includes(r.answers)))), unsigned = data.rows.filter((r) => r.code !== 'signed').length;
    return (
        <Screen title='Supplier conduct' eyebrow='Procurement' subtitle={unsigned ? `${unsigned} supplier(s) have not signed` : 'Every supplier has signed'} bodyClassName='flex flex-col'
            actions={data.can.send && due.length > 0 ? <Button onClick={() => confirm.ask({ title: `Send to ${Math.min(50, due.length)} supplier(s)`, message: 'Each one gets an email with its secure page to read and sign the code. High-risk suppliers also get the questions.', confirmLabel: 'Send', acknowledge: 'These suppliers may be contacted now' }, async () => { const r = await callBackend<{ sent: number; failed: Array<{ why: string }> }>(`${API}/send`, { vendorIds: due.slice(0, 50).map((x) => x.id) }); setNotice(`Sent to ${r.sent}.${r.failed.length ? ` Not sent to ${r.failed.length}: ${r.failed[0].why}` : ''}`); reload(); })}><Send className='mr-1 h-4 w-4' /> Send to {Math.min(50, due.length)}</Button> : undefined}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            <RichTable id='prc.conduct' mobileRecordFields={['name', 'code', 'answers', 'score']} columns={COLS} rows={data.rows} rowKey={(r) => r.id} onRowClick={(r) => navigate(`${BASE}/${r.id}`)} empty='No supplier is registered yet.' fileName='supplier-conduct' height='min-h-0 flex-1' />
            {confirm.sheet}
        </Screen>
    );
}
