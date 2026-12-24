import { useState } from 'react';
import { ExternalLink, Paperclip } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { Screen, Segmented, messageOf } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { fmtDate } from '../admin/format';
import { Facts, Section } from './PoExtras';
import { openStored } from './fileTools';
import { CopyText } from './SignedCopy';

// Open tenders on the public page, the companies that ask to take part, and complaints that hold a contract.

const API = '/api/org/procurement/tenders';
const BASE = 'organization_home/tenders';
const STATUS: Record<string, [string, 'brand' | 'warn' | 'muted' | 'danger']> = { to_publish: ['To publish', 'warn'], open: ['Open', 'brand'], evaluation: ['Closed, being evaluated', 'muted'], awarded: ['Awarded', 'brand'], cancelled: ['Cancelled', 'danger'] };
const ASKED: Record<string, [string, 'brand' | 'warn' | 'muted']> = { asked: ['Waiting for your answer', 'warn'], invited: ['Invited', 'brand'], refused: ['Refused', 'muted'] };
const COMPLAINT: Record<string, [string, 'brand' | 'warn' | 'muted' | 'danger']> = { open: ['To decide', 'warn'], dismissed: ['Not accepted', 'muted'], upheld: ['Found right', 'danger'] };
export const ABOUT: Record<string, string> = { terms: 'The tender terms', refusal: 'Refusal to take part', evaluation: 'The evaluation', award: 'The award', conduct: 'Conduct of a person' };
interface Notice { id: string; caseId: string; number: string; title: string; status: string; publishedAt: string; closingAt: string; interested: number; complaints: number; link: string; days: number; canPublish: boolean }
interface Interest { id: string; number: string; caseId: string; company: string; name: string; country: string; registration: string; email: string; phone: string; about: string; vendorId: string; status: string; askedAt: string; reason: string }
interface Complaint { id: string; number: string; caseId: string; company: string; about: string; status: string; receivedAt: string; dueAt: string; holds: boolean }
interface Data { page: string; notices: Notice[]; interests: Interest[]; complaints: Complaint[]; can: { answer: boolean; decide: boolean } }
interface ComplaintDetail extends Complaint { title: string; name: string; email: string; grounds: string; remedy: string; decidedAt: string; decidedByName: string; decision: string; publicSummary: string; entitled: boolean; late: boolean; files: Array<{ id: string; name: string }>; history: Array<{ at: string; byName: string; action: string; note: string }>; can: { decide: boolean }; why: string }
const bold = (v: string) => <span className='font-semibold text-ink'>{v}</span>;
const NCOLS: Array<Column<Notice>> = [
    { key: 'no', label: 'Tender', value: (r) => r.number, render: (r) => bold(r.number) }, { key: 'title', label: 'Title', value: (r) => r.title },
    { key: 'status', label: 'Status', value: (r) => STATUS[r.status][0], render: (r) => <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge> },
    { key: 'close', label: 'Closes', type: 'date', value: (r) => r.closingAt, render: (r) => (r.closingAt ? new Date(r.closingAt).toLocaleString() : '') }, { key: 'pub', label: 'Published', type: 'date', value: (r) => r.publishedAt, render: (r) => (r.publishedAt ? fmtDate(r.publishedAt) : '') },
    { key: 'int', label: 'Companies interested', type: 'number', value: (r) => r.interested }, { key: 'cmp', label: 'Complaints', type: 'number', value: (r) => r.complaints },
];
const ICOLS: Array<Column<Interest>> = [
    { key: 'company', label: 'Company', value: (r) => r.company, render: (r) => bold(r.company) }, { key: 'no', label: 'Tender', value: (r) => r.number },
    { key: 'status', label: 'Status', value: (r) => ASKED[r.status][0], render: (r) => <Badge tone={ASKED[r.status][1]}>{ASKED[r.status][0]}</Badge> },
    { key: 'country', label: 'Country', value: (r) => r.country }, { key: 'at', label: 'Asked', type: 'date', value: (r) => r.askedAt, render: (r) => fmtDate(r.askedAt) }, { key: 'email', label: 'Email', value: (r) => r.email },
];
const CCOLS: Array<Column<Complaint>> = [
    { key: 'id', label: 'Complaint', value: (r) => r.id, render: (r) => bold(r.id) }, { key: 'no', label: 'Tender', value: (r) => r.number }, { key: 'about', label: 'About', value: (r) => ABOUT[r.about] ?? r.about },
    { key: 'status', label: 'Status', value: (r) => COMPLAINT[r.status][0], render: (r) => <Badge tone={COMPLAINT[r.status][1]}>{COMPLAINT[r.status][0]}</Badge> },
    { key: 'hold', label: 'Contract', value: (r) => (r.holds ? 'On hold' : 'Free'), render: (r) => <Badge tone={r.holds ? 'danger' : 'muted'}>{r.holds ? 'On hold' : 'Free'}</Badge> },
    { key: 'due', label: 'Answer before', type: 'date', value: (r) => r.dueAt, render: (r) => fmtDate(r.dueAt) }, { key: 'company', label: 'Company', value: (r) => r.company },
];

function Publish({ n, onClose, onDone }: { n: Notice; onClose: () => void; onDone: (m: string) => void }) {
    const [f, setF] = useState({ title: n.title, scope: '', eligibility: '', terms: '' });
    const [sure, setSure] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const missing = [f.title.trim().length < 5 ? 'Title' : '', f.scope.trim().length < 20 ? 'What is bought (20+ characters)' : '', f.eligibility.trim().length < 20 ? 'Who may take part (20+ characters)' : '', !sure ? 'Your confirmation' : ''].filter(Boolean);
    const save = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/publish`, { id: n.caseId, ...f, confirm: sure }); onDone(`${n.number} is published.`); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title={`Publish ${n.number}`} onClose={onClose} footer={<div className='w-full space-y-2'>{missing.length > 0 && <p className='text-xs text-soft'>Still needed: {missing.join('; ')}</p>}<Button className='w-full' busy={busy} disabled={!!missing.length} onClick={() => void save()}>Publish</Button></div>}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <p className='text-sm text-soft'>Open until {new Date(n.closingAt).toLocaleString()}. At least {n.days} days from today are needed. The items, quantities and the way offers are scored are added by themselves; budgets and names never are.</p>
            <Field label='Title *' value={f.title} maxLength={140} onChange={(e) => setF({ ...f, title: e.target.value })} />
            <TextArea label='What is bought *' rows={4} value={f.scope} maxLength={3000} onChange={(e) => setF({ ...f, scope: e.target.value })} />
            <TextArea label='Who may take part *' rows={4} value={f.eligibility} maxLength={2000} onChange={(e) => setF({ ...f, eligibility: e.target.value })} />
            <TextArea label='Main terms' rows={3} value={f.terms} maxLength={2000} onChange={(e) => setF({ ...f, terms: e.target.value })} />
            <label className='flex min-h-11 items-center gap-3 text-sm text-ink'><input type='checkbox' className='h-5 w-5 shrink-0 accent-emerald-500' checked={sure} onChange={(e) => setSure(e.target.checked)} />No brand or condition shuts out suppliers without reason</label>
        </Sheet>
    );
}

function Answer({ x, can, onClose, onDone }: { x: Interest; can: boolean; onClose: () => void; onDone: (m: string) => void }) {
    const [find, setFind] = useState(x.company.slice(0, 12));
    const vendors = useLoad(() => (can && x.status === 'asked' ? callBackend<{ items: Array<{ id: string; name: string; number: string }> }>('/api/org/procurement/quotes/vendors', { id: x.caseId, q: find }) : Promise.resolve({ items: [] })), [x.id, find]);
    const [action, setAction] = useState<'invite' | 'refuse'>('invite');
    const [vendorId, setVendorId] = useState(x.vendorId);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const open = can && x.status === 'asked';
    const save = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/interest`, { id: x.id, action, vendorId, reason }); onDone(action === 'invite' ? `${x.company} got its secure link.` : `${x.company} got the reason by email.`); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title={x.company} onClose={onClose} footer={open ? <Button className='flex-1' busy={busy} disabled={action === 'invite' ? !vendorId : reason.trim().length < 20} onClick={() => void save()}>{action === 'invite' ? 'Invite and send the link' : 'Refuse with this reason'}</Button> : undefined}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Facts rows={[['Tender', x.number], ['Contact', x.name], ['Email', x.email], ['Phone', x.phone], ['Country', x.country], ['Registration number', x.registration], ['Supplies', x.about], ...(x.reason ? [['Reason given', x.reason] as [string, string]] : [])]} />
            {open && <>
                <Segmented label='Answer' value={action} onChange={setAction} options={[{ value: 'invite', label: 'Invite' }, { value: 'refuse', label: 'Refuse' }]} />
                {action === 'invite' ? <>
                    <Field label='Find the supplier' value={find} onChange={(e) => setFind(e.target.value)} />
                    <SelectField label='Registered supplier *' value={vendorId} onChange={(e) => setVendorId(e.target.value)}><option value=''>Choose</option>{(vendors.data?.items ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}, {v.number || v.id}</option>)}</SelectField>
                    <p className='text-sm text-soft'>Not in the list? Register and approve the company first, then come back.</p>
                    <Button variant='secondary' onClick={() => navigate('organization_home/procurement_vendors')}>Open Vendors</Button>
                </> : <TextArea label='Reason sent to the company (20+ characters) *' value={reason} maxLength={600} onChange={(e) => setReason(e.target.value)} />}
            </>}
        </Sheet>
    );
}

function ComplaintView({ id }: { id: string }) {
    const { data: d, error, loading, reload } = useLoad(() => callBackend<ComplaintDetail>(`${API}/complaint`, { id }), [id]);
    const [verdict, setVerdict] = useState<'dismissed' | 'upheld'>('dismissed');
    const [decision, setDecision] = useState('');
    const [summary, setSummary] = useState('');
    const [sure, setSure] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState('');
    const [notice, setNotice] = useState('');
    if (loading && !d) return <Spinner />;
    if (error || !d) return <Alert tone='error'>{error || 'The complaint could not be loaded.'}</Alert>;
    const act = async (action: string) => { setBusy(true); setProblem(''); try { const r = await callBackend<{ told: boolean }>(`${API}/complaint/decide`, { id, action, decision, publicSummary: summary, confirm: sure }); setNotice(action === 'hold' ? 'The contract waits.' : r.told ? 'Decided. The company was told by email.' : 'Decided. The email could not be sent, so tell the company yourself.'); reload(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    const ready = decision.trim().length >= 30 && summary.trim().length >= 20 && sure;
    return (
        <Screen title={d.id} eyebrow='Complaint' subtitle={`${d.number}, ${d.title}`} onBack={() => navigate(BASE)}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {problem && <Alert tone='error'>{problem}</Alert>}
            <div className='flex flex-wrap gap-2'><Badge tone={COMPLAINT[d.status][1]}>{COMPLAINT[d.status][0]}</Badge><Badge tone={d.holds ? 'danger' : 'muted'}>{d.holds ? 'Contract on hold' : 'Contract not on hold'}</Badge></div>
            {d.status === 'open' && !d.entitled && <Alert tone='info'>This company did not take part, so the contract was not held by itself. You can hold it.</Alert>}
            {d.status === 'upheld' && d.holds && <Alert tone='warn'>The buyer reopens the quotation and makes the award again. Until then the contract stays on hold.</Alert>}
            {d.why && <Alert tone='info'>{d.why}</Alert>}
            <Section title={ABOUT[d.about] ?? 'Complaint'}><p className='whitespace-pre-line break-words text-sm text-ink'>{d.grounds}</p><p className='text-xs text-muted'>Asks for</p><p className='whitespace-pre-line break-words text-sm text-soft'>{d.remedy}</p>{d.files.map((f) => <button key={f.id} type='button' className='flex min-h-11 items-center gap-2 text-sm text-brand' onClick={() => void openStored(`${API}/file`, { id, fileId: f.id }).catch((e) => setProblem(messageOf(e)))}><Paperclip className='h-4 w-4' /> {f.name}</button>)}</Section>
            <Section title='From'><Facts rows={[['Company', d.company], ['Name', d.name], ['Email', d.email], ['Received', new Date(d.receivedAt).toLocaleString()], ['Answer before', fmtDate(d.dueAt)]]} /></Section>
            {d.decision && <Section title='Decision'><p className='whitespace-pre-line text-sm text-ink'>{d.decision}</p><p className='text-xs text-muted'>{d.decidedByName}, {fmtDate(d.decidedAt)}. On the public page: {d.publicSummary}</p></Section>}
            {d.can.decide && <Section title='Your decision'>
                <Segmented label='Decision' value={verdict} onChange={setVerdict} options={[{ value: 'dismissed', label: 'Not accepted' }, { value: 'upheld', label: 'Found right' }]} />
                <TextArea label='Reasons, sent to the company (30+ characters) *' rows={5} value={decision} maxLength={3000} onChange={(e) => setDecision(e.target.value)} />
                <TextArea label='Summary for the public page, without names (20+ characters) *' value={summary} maxLength={600} onChange={(e) => setSummary(e.target.value)} />
                <label className='flex min-h-11 items-center gap-3 text-sm text-ink'><input type='checkbox' className='h-5 w-5 accent-emerald-500' checked={sure} onChange={(e) => setSure(e.target.checked)} />I read the complaint and the record of the purchase</label>
                <div className='flex flex-wrap gap-2'><Button busy={busy} disabled={!ready} onClick={() => void act(verdict)}>Decide</Button>{!d.holds && <Button variant='secondary' disabled={busy || decision.trim().length < 10} onClick={() => void act('hold')}>Hold the contract meanwhile</Button>}</div>
            </Section>}
            <Section title='History'><ul className='space-y-2 text-sm'>{d.history.map((h, i) => <li key={i}><p className='text-ink'>{h.action}, {h.byName}</p><p className='text-xs text-muted'>{new Date(h.at).toLocaleString()}{h.note ? `. ${h.note}` : ''}</p></li>)}</ul></Section>
        </Screen>
    );
}

export default function Tenders({ id }: { id?: string }) {
    const isComplaint = /^CMP_\d{8}$/.test(id ?? '');
    const { data, error, loading, reload } = useLoad(() => (isComplaint ? Promise.resolve(null) : callBackend<Data>(`${API}/list`)), [id]);
    const [view, setView] = useState<'notices' | 'interests' | 'complaints'>('notices');
    const [notice, setNotice] = useState('');
    const [pub, setPub] = useState<Notice | null>(null);
    const [ask, setAsk] = useState<Interest | null>(null);
    if (isComplaint) return <ComplaintView key={id} id={id!} />;
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Tenders could not be loaded.'}</Alert>;
    const done = (m: string) => { setNotice(m); setPub(null); setAsk(null); reload(); };
    const waiting = data.interests.filter((x) => x.status === 'asked').length, toDecide = data.complaints.filter((x) => x.status === 'open').length;
    const openNotice = (r: Notice) => (r.canPublish ? setPub(r) : navigate(`organization_home/procurement_quotations/${r.caseId}`));
    return (
        <Screen title='Tenders' eyebrow='Procurement' bodyClassName='flex flex-col'
            actions={data.page ? <><CopyText value={data.page} label='Copy the address of the public page' /><a href={data.page} target='_blank' rel='noreferrer' aria-label='Open the public page' className='flex min-h-11 items-center gap-1 rounded-xl border border-line px-3 text-sm text-ink'><ExternalLink className='h-4 w-4' /></a></> : undefined}
            toolbar={<Segmented label='View' value={view} onChange={setView} options={[{ value: 'notices', label: 'Tenders', count: data.notices.length }, { value: 'interests', label: 'Companies', count: waiting }, { value: 'complaints', label: 'Complaints', count: toDecide }]} />}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {view === 'notices' && <RichTable id='prc.tenders' mobileRecordFields={['title', 'no', 'status', 'close']} columns={NCOLS} rows={data.notices} rowKey={(r) => r.id || r.caseId} onRowClick={openNotice} empty='No open tender yet. A buyer chooses Open tender in a quotation review; it then waits here to be published.' fileName='tenders' height='min-h-0 flex-1' />}
            {view === 'interests' && <RichTable id='prc.tender_interests' mobileRecordFields={['company', 'no', 'status', 'at']} columns={ICOLS} rows={data.interests} rowKey={(r) => r.id} onRowClick={setAsk} empty='No company has asked to take part.' fileName='tender-companies' height='min-h-0 flex-1' />}
            {view === 'complaints' && <RichTable id='prc.tender_complaints' mobileRecordFields={['id', 'about', 'status', 'hold', 'due']} columns={CCOLS} rows={data.complaints} rowKey={(r) => r.id} onRowClick={(r) => navigate(`${BASE}/${r.id}`)} empty='No complaint received.' fileName='tender-complaints' height='min-h-0 flex-1' />}
            {pub && <Publish n={pub} onClose={() => setPub(null)} onDone={done} />}
            {ask && <Answer key={ask.id} x={ask} can={data.can.answer} onClose={() => setAsk(null)} onDone={done} />}
        </Screen>
    );
}
