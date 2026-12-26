import { useState } from 'react';
import { Plus } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import { HoursSheet, LevelChips, PricedView, entryFrom, hoursText, type LevelView } from '../components/HoursForm';
import { Facts, FilePick, Section, money, todayIso } from './PoExtras';
import { openStored, type Upload } from './fileTools';
import { TermsView } from './ServiceTerms';
import type { Priced, Terms } from '../shared/serviceRates';
import { poFactColumns, usePoListFacts } from './PoListFacts';

// Service orders on a rate card: jobs released within the order, times, hours and what is left. The order is approved once;
// the owner of the cost center releases each job, somebody confirms the hours, and only confirmed hours are paid.

const BASE = 'organization_home/service_jobs', API = '/api/org/procurement', PO = 'organization_home/procurement_orders';
interface Balance { total: number; accepted: number; waiting: number; confirmed: number; reserved: number; free: number; hours: number }
interface Job {
    id: string; title: string; scope: string; site: string; status: string; statusLabel: string; priority: string; priorityName: string; poId: string; poBase: string; lineNo: number; item: string; vendorName: string; currency: string; limitValue: number; limitHours: number;
    neededBy: string; supervisorName: string; releasedByName: string; releasedAt: string; times: Record<string, string>; timesBy: Record<string, { name: string; source: string }>; workDone: string; excused: boolean; excuse: string; used: number; usedHours: number; waiting: number; levels: LevelView[];
    can: { times: boolean; hours: boolean; close: boolean; reopen: boolean; raise: boolean; cancel: boolean };
}
interface HoursDoc { id: string; jobId: string; jobTitle: string; status: string; statusLabel: string; source: string; enteredByName: string; enteredAt: string; periodFrom: string; periodTo: string; currency: string; entry: Record<string, unknown>; priced: Priced; claimed: { total: number }; note: string; files: Array<{ id: string; name: string }>; decidedByName: string; decidedAt: string; decisionNote: string; billed: boolean; can: { confirm: boolean; withdraw: boolean } }
interface Work { plan: { kind: string; termsId: string; termsTitle: string; start: string; end: string; entry: string; terms: Terms } | null; orderId: string; status: string; currency: string; live: boolean; daysLeft: number; finished: { byName?: string; unused?: number; reason?: string }; lines: Array<{ no: number; item: string; balance: Balance; canRelease: boolean }>; jobs: Job[]; sheets: HoursDoc[]; can: { finish: boolean } }
const jobTone = (s: string): 'brand' | 'muted' | 'danger' | 'warn' => (s === 'closed' ? 'brand' : s === 'finished' ? 'warn' : 'muted'), sheetTone = (s: string): 'brand' | 'muted' | 'danger' | 'warn' => (s === 'confirmed' ? 'brand' : s === 'submitted' ? 'warn' : s === 'returned' ? 'danger' : 'muted');
const at = (v?: string) => (v ? new Date(v).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not yet');

// ----- Lists -----

interface ListJob extends Job { mine: boolean; met: number; missed: number }
interface ListOrder { id: string; vendorName: string; title: string; status: string; start: string; end: string; daysLeft: number; currency: string; total: number; spent: number; reserved: number; free: number; hours: number; usedPct: number; openJobs: number }
export default function ServiceJobs({ id }: { id?: string }) { return id && /^SJB_\d{8}$/.test(id) ? <JobPage key={id} id={id} /> : <Lists />; }
function Lists() {
    const { data, error, loading } = useLoad(() => callBackend<{ jobs: ListJob[]; orders: ListOrder[] }>(`${API}/service/jobs/list`, {})), [view, setView] = useState<'open' | 'mine' | 'done' | 'orders'>('open');
    const facts = usePoListFacts(view === 'orders' && !!data?.orders.length);
    const jobs = data?.jobs ?? [], open = jobs.filter((j) => ['released', 'finished'].includes(j.status)), mine = open.filter((j) => j.mine), done = jobs.filter((j) => !['released', 'finished'].includes(j.status));
    const jc: Array<Column<ListJob>> = [
        { key: 'title', label: 'Job', value: (j) => j.title }, { key: 'vendor', label: 'Supplier', value: (j) => j.vendorName }, { key: 'status', label: 'Status', value: (j) => j.statusLabel, render: (j) => <Badge tone={jobTone(j.status)}>{j.statusLabel}</Badge> }, { key: 'level', label: 'Service level', value: (j) => j.priorityName },
        { key: 'missed', label: 'Times missed', type: 'number', value: (j) => j.missed, render: (j) => <span className={j.missed ? 'text-red-400' : ''}>{j.missed}</span> }, { key: 'needed', label: 'Needed by', type: 'date', value: (j) => j.neededBy }, { key: 'used', label: 'Used', type: 'number', value: (j) => j.used, render: (j) => money(j.used, j.currency) }, { key: 'limit', label: 'Limit', type: 'number', value: (j) => j.limitValue, render: (j) => money(j.limitValue, j.currency) },
        { key: 'waiting', label: 'Hours to confirm', type: 'number', value: (j) => j.waiting }, { key: 'site', label: 'Place', value: (j) => j.site }, { key: 'supervisor', label: 'Supervisor', value: (j) => j.supervisorName }, { key: 'order', label: 'Order', value: (j) => j.poBase }, { key: 'id', label: 'Number', value: (j) => j.id }, { key: 'released', label: 'Released', type: 'date', value: (j) => j.releasedAt.slice(0, 10), hidden: true },
    ];
    const oc: Array<Column<ListOrder>> = [
        ...poFactColumns<ListOrder>(r => facts.get(r.id)),
        { key: 'title', label: 'Framework order', value: (r) => r.title }, { key: 'vendor', label: 'Supplier', value: (r) => r.vendorName }, { key: 'used', label: 'Used, %', type: 'number', value: (r) => r.usedPct, render: (r) => <span className={r.usedPct >= 80 ? 'text-amber-500' : ''}>{r.usedPct}%</span> }, { key: 'free', label: 'Free', type: 'number', value: (r) => r.free, render: (r) => money(r.free, r.currency) }, { key: 'reserved', label: 'Released to jobs', type: 'number', value: (r) => r.reserved, render: (r) => money(r.reserved, r.currency) },
        { key: 'spent', label: 'Spent', type: 'number', value: (r) => r.spent, render: (r) => money(r.spent, r.currency) }, { key: 'total', label: 'Order value', type: 'number', value: (r) => r.total, render: (r) => money(r.total, r.currency) }, { key: 'hours', label: 'Hours', type: 'number', value: (r) => r.hours }, { key: 'days', label: 'Days left', type: 'number', value: (r) => r.daysLeft }, { key: 'end', label: 'Ends', type: 'date', value: (r) => r.end }, { key: 'jobs', label: 'Open jobs', type: 'number', value: (r) => r.openJobs }, { key: 'id', label: 'Order', value: (r) => r.id },
    ];
    return (
        <Screen title='Service jobs' subtitle='Jobs, hours and framework orders' onBack={() => navigate('organization_home')} bodyFlush
            toolbar={<Segmented label='View' value={view} onChange={setView} options={[{ value: 'open', label: 'Open', count: open.length }, { value: 'mine', label: 'I supervise', count: mine.length }, { value: 'done', label: 'Closed', count: done.length }, { value: 'orders', label: 'Framework orders', count: data?.orders.length }]} />}>
            {loading && !data ? <Spinner /> : error ? <Alert tone='error'>{error}</Alert> : view === 'orders'
                ? <RichTable<ListOrder> id='prc.framework.list' title='Framework orders' columns={oc} rows={data?.orders ?? []} rowKey={(r) => r.id} onRowClick={(r) => navigate(`${PO}/${r.id}`)} empty='No framework order yet. The buyer sets it on a service order.' fileName='framework-orders' height='h-full' mobileRecordFields={['id','title','vendor','poLines','poCategory','poSubcategory','poCost','poValidation','poWaiting','poDecision','used','free']} />
                : <RichTable<ListJob> id='prc.jobs.list' tabKey={view} title='Service jobs' columns={jc} rows={view === 'open' ? open : view === 'mine' ? mine : done} rowKey={(j) => j.id} onRowClick={(j) => navigate(`${BASE}/${j.id}`)} empty='No jobs here. The owner of the cost center releases them on a service order.' fileName='service-jobs' height='h-full' mobileRecordFields={['title', 'status', 'vendor']} />}
        </Screen>
    );
}

// ----- One job -----

function JobPage({ id }: { id: string }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<Work>(`${API}/orders/service/work`, { jobId: id }), [id]), [notice, setNotice] = useState('');
    const j = data?.jobs.find((x) => x.id === id);
    return (
        <Screen title={j?.title ?? 'Service job'} subtitle={j ? `${id} · ${j.vendorName}` : id} onBack={() => navigate(BASE)}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {loading && !data ? <Spinner /> : error || !data?.plan || !j ? <Alert tone='error'>{error || 'Job not found.'}</Alert> : <JobCard j={j} w={data} onDone={(m) => { setNotice(m); reload(); }} full />}
        </Screen>
    );
}
function StepForm({ j, onClose, onDone }: { j: Job; onClose: () => void; onDone: (m: string) => void }) {
    const next = !j.times.respondedAt ? 'respond' : !j.times.arrivedAt ? 'arrive' : 'finish', [step, setStep] = useState(next), [when, setWhen] = useState(() => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); }), [note, setNote] = useState(''), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const go = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/service/jobs/step`, { id: j.id, step, at: new Date(when).toISOString(), note }); onDone('Time recorded.'); onClose(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title='Record a time' onClose={onClose} footer={<Button className='w-full' busy={busy} disabled={!when || (step === 'finish' && note.trim().length < 10)} onClick={() => void go()}>Record</Button>}>
            <div className='space-y-3'>
                <SelectField label='What happened' value={step} onChange={(e) => setStep(e.target.value)}>{!j.times.respondedAt && <option value='respond'>The supplier accepted the job</option>}{!j.times.arrivedAt && <option value='arrive'>The supplier arrived</option>}{!j.times.finishedAt && <option value='finish'>The work is finished</option>}</SelectField>
                <Field label='When' type='datetime-local' value={when} onChange={(e) => setWhen(e.target.value)} />
                {step === 'finish' && <TextArea label='What was done *' value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} />}
                {problem && <Alert tone='error'>{problem}</Alert>}
            </div>
        </Sheet>
    );
}
function CloseForm({ j, onClose, onDone }: { j: Job; onClose: () => void; onDone: (m: string) => void }) {
    const missed = j.levels.some((l) => l.state === 'missed'), [quality, setQuality] = useState(0), [excused, setExcused] = useState(false), [reason, setReason] = useState(''), [sure, setSure] = useState(false), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const gaps = [!quality ? 'a rating' : '', excused && reason.trim().length < 20 ? 'why the miss was ours (20+ characters)' : quality > 0 && quality <= 2 && reason.trim().length < 10 ? 'what was wrong (10+ characters)' : '', !sure ? 'your confirmation' : ''].filter(Boolean);
    const go = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/service/jobs/act`, { id: j.id, action: 'close', quality, excused, reason, confirm: sure }); onDone('Job closed. What it did not use is free on the order again.'); onClose(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title='Close the job' onClose={onClose} footer={<div className='w-full space-y-2'>{gaps.length > 0 && <p className='text-xs text-soft'>Still needed: {gaps.join('; ')}</p>}<Button className='w-full' busy={busy} disabled={!!gaps.length} onClick={() => void go()}>Close the job</Button></div>}>
            <div className='space-y-3'>
                {j.workDone && <p className='text-sm text-soft'>{j.workDone}</p>}
                <LevelChips levels={j.levels} excused={excused} />
                <p className='text-xs text-muted'>How good was the work? 1 is poor, 5 is excellent.</p>
                <div className='grid grid-cols-5 gap-2'>{[1, 2, 3, 4, 5].map((q) => <button key={q} type='button' aria-pressed={quality === q} onClick={() => setQuality(q)} className={`min-h-11 rounded-xl border text-sm ${quality === q ? 'border-brand bg-brand/10 text-ink' : 'border-line text-soft'}`}>{q}</button>)}</div>
                {missed && <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='We caused the miss' checked={excused} onChange={setExcused} /><span>We caused the miss, so it does not count against the supplier</span></div>}
                <TextArea label={excused ? 'Why it was ours *' : 'Remark'} value={reason} maxLength={400} onChange={(e) => setReason(e.target.value)} />
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='The work is done and the times are right' checked={sure} onChange={setSure} /><span>The work is done and the times are right</span></div>
                {problem && <Alert tone='error'>{problem}</Alert>}
            </div>
        </Sheet>
    );
}
function RaiseForm({ j, free, onClose, onDone }: { j: Job; free: number; onClose: () => void; onDone: (m: string) => void }) {
    const [v, setV] = useState(String(j.limitValue)), [h, setH] = useState(j.limitHours ? String(j.limitHours) : ''), [reason, setReason] = useState(''), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const go = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/service/jobs/act`, { id: j.id, action: 'raise', limitValue: Number(v), limitHours: h ? Number(h) : '', reason }); onDone('Limit changed.'); onClose(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return <Sheet title='Change the limit' onClose={onClose} footer={<Button className='w-full' busy={busy} disabled={!(Number(v) > 0) || reason.trim().length < 20} onClick={() => void go()}>Save</Button>}><div className='space-y-3'><p className='text-sm text-soft'>{money(j.used, j.currency)} is used. {money(free, j.currency)} more is free on the order.</p><div className='grid grid-cols-2 gap-2'><Field label={`Limit in ${j.currency}`} inputMode='decimal' value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ''))} /><Field label='Limit of hours' placeholder='None' inputMode='decimal' value={h} onChange={(e) => setH(e.target.value.replace(/[^\d.]/g, ''))} /></div><TextArea label='Reason * (20+ characters)' value={reason} maxLength={400} onChange={(e) => setReason(e.target.value)} />{problem && <Alert tone='error'>{problem}</Alert>}</div></Sheet>;
}
function EnterForm({ j, terms, onClose, onDone }: { j: Job; terms: Terms; onClose: () => void; onDone: (m: string) => void }) {
    const [file, setFile] = useState<Upload | null>(null), [problem, setProblem] = useState('');
    return <Sheet title='Enter hours' onClose={onClose}>{problem && <Alert tone='error'>{problem}</Alert>}<HoursSheet terms={terms} today={todayIso()} first={j.times.calledAt?.slice(0, 10)} busy={false} extraGaps={file ? [] : ['the timesheet signed by the supplier']} extra={<FilePick label='Timesheet signed by the supplier *' value={file} onPick={setFile} onError={setProblem} />} preview={(e) => callBackend<Priced>(`${API}/service/time/preview`, { jobId: j.id, ...e })} send={async (e) => { await callBackend(`${API}/service/time/enter`, { jobId: j.id, ...e, files: file ? [file] : [] }); onDone('Hours entered. Someone else confirms them.'); onClose(); }} /></Sheet>;
}
function Hours({ t, terms, onDone }: { t: HoursDoc; terms: Terms; onDone: (m: string) => void }) {
    const [open, setOpen] = useState(t.can.confirm), [fix, setFix] = useState(false), [reason, setReason] = useState(''), [problem, setProblem] = useState(''), confirm = useConfirm();
    const act = (action: string, done: string) => async (r: string) => { await callBackend(`${API}/service/time/decide`, { id: t.id, action, reason: r, confirm: true }); onDone(done); };
    return (
        <div className='rounded-xl border border-line p-3'>
            <button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='flex min-h-11 w-full items-start justify-between gap-2 text-left'><span className='min-w-0'><span className='block text-sm font-medium text-ink'>{t.periodFrom}{t.periodTo !== t.periodFrom ? ` to ${t.periodTo}` : ''}, {money(t.priced.total, t.currency)}</span><span className='block text-xs text-muted'>{t.id} · {t.enteredByName}</span></span><Badge tone={sheetTone(t.status)}>{t.billed ? 'Invoiced' : t.statusLabel}</Badge></button>
            {open && <div className='mt-2 space-y-3'>
                <PricedView p={t.priced} terms={terms} claimed={t.claimed.total} />
                {t.note && <p className='text-sm text-soft'>{t.note}</p>}
                {t.decidedByName && <p className='text-xs text-muted'>{t.statusLabel} by {t.decidedByName}, {at(t.decidedAt)}{t.decisionNote ? `: ${t.decisionNote}` : ''}</p>}
                {problem && <Alert tone='error'>{problem}</Alert>}
                <div className='flex flex-wrap gap-2'>
                    {t.files.map((f) => <Button key={f.id} variant='secondary' onClick={() => void openStored(`${API}/service/time/file`, { id: t.id, fileId: f.id }).catch((e) => setProblem(messageOf(e)))}>Open {f.name}</Button>)}
                    {t.can.confirm && <><Button onClick={() => confirm.ask({ title: 'Confirm the hours', message: `${money(t.priced.total, t.currency)} is deducted from the job and the order. It is paid with the supplier's invoice.`, confirmLabel: 'Confirm', acknowledge: 'This work was done, by these people, at these times.' }, act('confirm', 'Hours confirmed.'))}>Confirm</Button><Button variant='secondary' onClick={() => setFix(true)}>Correct</Button><Button variant='secondary' onClick={() => confirm.ask({ title: 'Return the hours', message: 'Nothing is deducted. The supplier can send them again.', confirmLabel: 'Return', reason: { label: 'What is wrong', minLength: 10 } }, act('return', 'Hours returned.'))}>Return</Button></>}
                    {t.can.withdraw && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Withdraw the hours', message: 'You can enter them again.', confirmLabel: 'Withdraw', reason: { label: 'Reason', minLength: 10 } }, act('withdraw', 'Hours withdrawn.'))}>Withdraw</Button>}
                </div>
            </div>}
            {fix && <Sheet title='Correct the hours' onClose={() => setFix(false)}><p className='mb-3 text-sm text-soft'>A correction only lowers what was claimed. The supplier sees it with your reason.</p><HoursSheet terms={terms} today={todayIso()} busy={false} start={entryFrom(t.entry)} sendLabel='Confirm as corrected' extraGaps={reason.trim().length < 10 ? ['the reason (10+ characters)'] : []} extra={<TextArea label='Reason *' value={reason} maxLength={400} onChange={(e) => setReason(e.target.value)} />} preview={(e) => callBackend<Priced>(`${API}/service/time/preview`, { jobId: t.jobId, without: t.id, ...e })} send={async (entry) => { await callBackend(`${API}/service/time/decide`, { id: t.id, action: 'correct', reason, confirm: true, entry }); setFix(false); onDone('Confirmed with corrections.'); }} /></Sheet>}
            {confirm.sheet}
        </div>
    );
}
function JobCard({ j, w, onDone, full = false }: { j: Job; w: Work; onDone: (m: string) => void; full?: boolean }) {
    const [form, setForm] = useState<'' | 'step' | 'close' | 'raise' | 'hours'>(''), confirm = useConfirm(), sheets = w.sheets.filter((t) => t.jobId === j.id), close = () => setForm(''), terms = w.plan!.terms;
    const act = (action: string, done: string) => async (reason: string) => { const r = await callBackend<{ notice?: string }>(`${API}/service/jobs/act`, { id: j.id, action, reason }); onDone(`${done}${r.notice ? ` ${r.notice}` : ''}`); };
    const pct = j.limitValue ? Math.min(100, Math.round((j.used / j.limitValue) * 100)) : 0;
    const actions = <div className='flex flex-wrap gap-2'>
        {j.can.close && <Button onClick={() => setForm('close')}>Check and close</Button>}
        {j.can.hours && <Button variant={j.can.close ? 'secondary' : 'primary'} onClick={() => setForm('hours')}>Enter hours</Button>}
        {j.can.times && <Button variant='secondary' onClick={() => setForm('step')}>Record a time</Button>}
        {j.can.raise && <Button variant='secondary' onClick={() => setForm('raise')}>Change limit</Button>}
        {j.can.reopen && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Not finished', message: 'The supplier is told to continue. The finish time is cleared.', confirmLabel: 'Send back', reason: { label: 'What is missing', minLength: 10 } }, act('reopen', 'Sent back.'))}>Not finished</Button>}
        {j.can.cancel && <Button variant='danger' onClick={() => confirm.ask({ title: 'Cancel the job', message: 'The supplier is told not to start.', confirmLabel: 'Cancel the job', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, act('cancel', 'Job cancelled.'))}>Cancel job</Button>}
    </div>;
    return (
        <>
            <Section title={full ? 'Job' : j.title} right={<Badge tone={jobTone(j.status)}>{j.statusLabel}</Badge>}>
                {actions}
                {j.levels.length > 0 && <LevelChips levels={j.levels} excused={j.excused} />}
                {j.excused && <p className='text-xs text-muted'>Excused: {j.excuse}</p>}
                <div><div className='flex justify-between text-xs text-muted'><span>{money(j.used, j.currency)} used</span><span>limit {money(j.limitValue, j.currency)}{j.limitHours ? `, ${hoursText(j.limitHours)}` : ''}</span></div><div className='mt-1 h-2 overflow-hidden rounded-full bg-line' role='img' aria-label={`${pct}% of the limit used`}><div className={`h-full rounded-full ${pct >= 90 ? 'bg-amber-500' : 'bg-brand'}`} style={{ width: `${pct}%` }} /></div></div>
                {full && <p className='whitespace-pre-line text-sm text-soft'>{j.scope}</p>}
                <Facts rows={[['Service level', j.priorityName], ...(j.site ? [['Place', j.site] as [string, string]] : []), ['Needed by', j.neededBy || 'No date'], ['Supervisor', j.supervisorName], ['Released', `${at(j.releasedAt)}, ${j.releasedByName}`], ['Accepted by supplier', at(j.times.respondedAt)], ['Arrived', at(j.times.arrivedAt)], ['Finished', at(j.times.finishedAt)], ...(full ? [['Order', <button key='o' type='button' className='min-h-11 text-left text-brand' onClick={() => navigate(`${PO}/${w.orderId}`)}>{w.orderId}, line {j.lineNo}</button>] as [string, React.ReactNode]] : [])]} />
                {j.workDone && <p className='text-sm text-soft'>Work done: {j.workDone}</p>}
            </Section>
            {sheets.length > 0 && <Section title={`Hours (${sheets.length})`}>{sheets.map((t) => <Hours key={`${t.id}${t.status}`} t={t} terms={terms} onDone={onDone} />)}</Section>}
            {form === 'step' && <StepForm j={j} onClose={close} onDone={onDone} />}{form === 'close' && <CloseForm j={j} onClose={close} onDone={onDone} />}
            {form === 'raise' && <RaiseForm j={j} free={w.lines.find((l) => l.no === j.lineNo)?.balance.free ?? 0} onClose={close} onDone={onDone} />}{form === 'hours' && <EnterForm j={j} terms={terms} onClose={close} onDone={onDone} />}
            {confirm.sheet}
        </>
    );
}

// ----- On the order -----

function ReleaseForm({ w, line, onClose, onDone }: { w: Work; line: Work['lines'][number]; onClose: () => void; onDone: (m: string) => void }) {
    const sup = useLoad(() => callBackend<{ items: Array<{ uid: string; name: string }> }>(`${API}/service/supervisors`, {})), one = w.plan!.kind !== 'framework', terms = w.plan!.terms;
    const [f, setF] = useState({ title: one ? line.item : '', scope: '', site: '', priority: terms.levels.at(-1)!.code, limitValue: one ? String(line.balance.free) : '', limitHours: '', neededBy: '', supervisorUid: '' }), [sure, setSure] = useState(false), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const set = (p: Partial<typeof f>) => setF({ ...f, ...p }), over = Number(f.limitValue) > line.balance.free, gaps = [f.title.trim().length < 3 ? 'title' : '', f.scope.trim().length < 10 ? 'what must be done (10+ characters)' : '', !(Number(f.limitValue) > 0) || over ? 'a limit within what is free' : '', !f.supervisorUid ? 'supervisor' : '', !sure ? 'your confirmation' : ''].filter(Boolean), lv = terms.levels.find((l) => l.code === f.priority)!;
    const go = async () => { setBusy(true); setProblem(''); try { const r = await callBackend<{ id: string; notice?: string }>(`${API}/service/jobs/release`, { orderId: w.orderId, lineNo: line.no, ...f, limitValue: Number(f.limitValue), limitHours: f.limitHours ? Number(f.limitHours) : '', confirm: sure }); onDone(`Job ${r.id} released.${r.notice ? ` ${r.notice}` : ' The supplier was told by email.'}`); onClose(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Sheet title='Release a job' onClose={onClose} footer={<div className='w-full space-y-2'>{problem && <Alert tone='error'>{problem}</Alert>}{gaps.length > 0 && <p className='text-xs text-soft'>Still needed: {gaps.join('; ')}</p>}<Button className='w-full' busy={busy} disabled={!!gaps.length} onClick={() => void go()}>Release</Button></div>}>
            <div className='space-y-3'>
                <Field label='Job *' value={f.title} maxLength={120} placeholder='Repair chiller 2' onChange={(e) => set({ title: e.target.value })} />
                <TextArea label='What must be done *' value={f.scope} maxLength={1500} onChange={(e) => set({ scope: e.target.value })} />
                <div className='grid grid-cols-2 gap-2'><Field label='Place' value={f.site} maxLength={120} onChange={(e) => set({ site: e.target.value })} /><Field label='Needed by' type='date' min={todayIso()} max={w.plan!.end} value={f.neededBy} onChange={(e) => set({ neededBy: e.target.value })} /></div>
                <SelectField label='Service level *' value={f.priority} onChange={(e) => set({ priority: e.target.value })}>{terms.levels.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</SelectField>
                <p className='text-xs text-muted'>{[lv.respond && `respond in ${lv.respond} h`, lv.arrive && `arrive in ${lv.arrive} h`, lv.finish && `finish in ${lv.finish} h`].filter(Boolean).join(', ')}</p>
                <div className='grid grid-cols-2 gap-2'><Field label={`Most it may cost, ${w.currency} *`} inputMode='decimal' value={f.limitValue} error={over ? `${money(line.balance.free)} is free` : undefined} onChange={(e) => set({ limitValue: e.target.value.replace(/[^\d.]/g, '') })} /><Field label='Limit of hours' placeholder='None' inputMode='decimal' value={f.limitHours} onChange={(e) => set({ limitHours: e.target.value.replace(/[^\d.]/g, '') })} /></div>
                <SelectField label='Who supervises the work *' value={f.supervisorUid} onChange={(e) => set({ supervisorUid: e.target.value })}><option value=''>Choose</option>{(sup.data?.items ?? []).map((u) => <option key={u.uid} value={u.uid}>{u.name}</option>)}</SelectField>
                {sup.error && <Alert tone='error'>{sup.error}</Alert>}{sup.data && !sup.data.items.length && <Alert tone='info'>Nobody has the role Service Job Supervisor yet. Ask the role administrator.</Alert>}
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='My cost center pays for this job' checked={sure} onChange={setSure} /><span>My cost center pays for this job</span></div>
            </div>
        </Sheet>
    );
}
function BalanceView({ b, cur }: { b: Balance; cur: string }) {
    const parts = [['Paid or accepted', b.accepted, 'bg-emerald-500'], ['Invoice waits', b.waiting, 'bg-sky-500'], ['Confirmed, not invoiced', b.confirmed, 'bg-violet-500'], ['Released to open jobs', b.reserved, 'bg-amber-500']] as const;
    return <div className='space-y-2'><div className='flex items-end justify-between'><div><p className='text-xs text-muted'>Free for new jobs</p><p className='text-2xl font-semibold text-ink'>{money(b.free, cur)}</p></div><p className='text-right text-xs text-muted'>of {money(b.total, cur)}<br />{hoursText(b.hours)} confirmed</p></div><div className='flex h-3 overflow-hidden rounded-full bg-line' role='img' aria-label='Use of the order value'>{parts.map(([l, v, c]) => v > 0 && <div key={l} className={c} style={{ width: `${b.total ? (v / b.total) * 100 : 0}%` }} />)}</div><ul className='grid gap-1 text-xs text-soft sm:grid-cols-2'>{parts.map(([l, v, c]) => <li key={l} className='flex items-center gap-2'><span className={`h-2.5 w-2.5 rounded-full ${c}`} /><span className='flex-1'>{l}</span><span className='tabular-nums text-ink'>{money(v)}</span></li>)}</ul></div>;
}
/** Jobs, hours and the balance of one order, with the invoice for confirmed hours. */
export function ServiceWork({ orderId, canRender, onDone }: { orderId: string; canRender: boolean; onDone: (m: string) => void }) {
    const { data: w, error, loading, reload } = useLoad(() => callBackend<Work>(`${API}/orders/service/work`, { id: orderId }), [orderId]), [release, setRelease] = useState(0), [showTerms, setShowTerms] = useState(false), [open, setOpen] = useState(''), confirm = useConfirm();
    if (loading && !w) return <Spinner />;
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!w?.plan) return null;
    const done = (m: string) => { reload(); onDone(m); }, line = w.lines.find((l) => l.no === release), ready = w.sheets.filter((t) => t.status === 'confirmed' && !t.billed);
    return (
        <div className='space-y-3'>
            <Section title={w.plan.kind === 'framework' ? 'Framework order' : 'Work by the hour'} right={w.live ? <Badge tone={w.daysLeft < 30 ? 'warn' : 'brand'}>{w.daysLeft < 0 ? 'Period ended' : `${w.daysLeft} days left`}</Badge> : undefined}>
                <p className='text-sm text-soft'>{w.plan.start} to {w.plan.end}. Hours are entered by {w.plan.entry === 'both' ? 'the supplier or us' : w.plan.entry === 'ours' ? 'us' : 'the supplier'}, and somebody else confirms them.</p>
                {w.finished.reason && <Alert tone='info'>Ended by {w.finished.byName}: {w.finished.reason}. {money(w.finished.unused ?? 0, w.currency)} was not used.</Alert>}
                {!w.live && !w.finished.reason && <Alert tone='info'>Jobs can be released once this order is approved and sent.</Alert>}
                {w.lines.map((l) => <div key={l.no} className='space-y-3 rounded-xl border border-line p-3'>{w.lines.length > 1 && <p className='text-sm font-medium text-ink'>Line {l.no}: {l.item}</p>}<BalanceView b={l.balance} cur={w.currency} />{l.canRelease && l.balance.free > 0 && <Button className='w-full' onClick={() => setRelease(l.no)}><Plus className='h-4 w-4' /> Release a job</Button>}</div>)}
                <div className='flex flex-wrap gap-2'><Button variant='secondary' onClick={() => setShowTerms(!showTerms)}>{showTerms ? 'Hide rates' : 'Rates and service levels'}</Button>{w.can.finish && <Button variant='secondary' onClick={() => confirm.ask({ title: 'End this order', message: 'No more jobs can be released. What was not used goes back to the budget.', confirmLabel: 'End the order', tone: 'danger', reason: { label: 'Reason', minLength: 10 } }, async (reason) => { await callBackend(`${API}/orders/service/finish`, { id: w.orderId, reason }); done('Order ended.'); })}>End the order</Button>}</div>
            </Section>
            {showTerms && <TermsView t={w.plan.terms} />}
            {canRender && w.live && ready.length > 0 && <BillForm key={ready.map((t) => t.id).join()} w={w} ready={ready} onDone={done} />}
            {w.jobs.length > 0 && <Section title={`Jobs (${w.jobs.length})`}><ul className='max-h-[60dvh] divide-y divide-line overflow-y-auto overscroll-contain'>{w.jobs.map((j) => <li key={j.id}><button type='button' aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? '' : j.id)} className='flex min-h-11 w-full items-start justify-between gap-2 py-2 text-left'><span className='min-w-0'><span className='block truncate text-sm text-ink'>{j.title}</span><span className='block text-xs text-muted'>{j.id} · {money(j.used, w.currency)} of {money(j.limitValue)}{j.waiting ? ` · ${j.waiting} to confirm` : ''}</span></span><Badge tone={jobTone(j.status)}>{j.statusLabel}</Badge></button></li>)}</ul></Section>}
            {open && w.jobs.some((j) => j.id === open) && <JobCard key={open} j={w.jobs.find((j) => j.id === open)!} w={w} onDone={done} />}
            {line && <ReleaseForm w={w} line={line} onClose={() => setRelease(0)} onDone={done} />}
            {confirm.sheet}
        </div>
    );
}
function BillForm({ w, ready, onDone }: { w: Work; ready: HoursDoc[]; onDone: (m: string) => void }) {
    const [ids, setIds] = useState(ready.map((t) => t.id)), [no, setNo] = useState(''), [date, setDate] = useState(todayIso()), [amt, setAmt] = useState(''), [file, setFile] = useState<Upload | null>(null), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
    const chosen = ready.filter((t) => ids.includes(t.id)), total = Math.round(chosen.reduce((s, t) => s + t.priced.total, 0) * 100) / 100, gaps = [!chosen.length ? 'hours' : '', no.trim().length < 2 ? 'invoice number' : '', !(Number(amt) > 0) ? 'invoice amount' : '', !file ? 'the invoice' : ''].filter(Boolean);
    const go = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/orders/service/render`, { id: w.orderId, timesheetIds: ids, periodFrom: chosen.map((t) => t.periodFrom).sort()[0], periodTo: chosen.map((t) => t.periodTo).sort().at(-1), invoiceNo: no, invoiceDate: date, invoiceAmount: Number(amt), files: [{ kind: 'invoice', ...file }] }); onDone('Recorded. The cost center owner accepts it before it is paid.'); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Section title='Invoice for confirmed hours'>
            <ul className='divide-y divide-line'>{ready.map((t) => <li key={t.id}><label className='flex min-h-11 items-center gap-3 py-1 text-sm'><input type='checkbox' className='h-5 w-5 accent-current' checked={ids.includes(t.id)} onChange={(e) => setIds(e.target.checked ? [...ids, t.id] : ids.filter((x) => x !== t.id))} /><span className='min-w-0 flex-1'><span className='block truncate text-ink'>{t.jobTitle}</span><span className='text-xs text-muted'>{t.periodFrom} · {hoursText(t.priced.totalHours)}</span></span><span className='tabular-nums'>{money(t.priced.total)}</span></label></li>)}</ul>
            <p className='text-right text-sm font-semibold'>{money(total, w.currency)}</p>
            <div className='grid grid-cols-2 gap-2'><Field label='Invoice number *' value={no} maxLength={40} onChange={(e) => setNo(e.target.value)} /><Field label='Invoice date *' type='date' max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <Field label={`Invoice amount before tax, ${w.currency} *`} inputMode='decimal' value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d.]/g, ''))} />
            {Number(amt) > 0 && Math.abs(Number(amt) - total) > 0.01 && <Alert tone='warn'>The invoice differs from the confirmed hours by {money(Math.abs(Number(amt) - total), w.currency)}.</Alert>}
            <FilePick label='Supplier invoice *' value={file} onPick={setFile} onError={setProblem} />
            {problem && <Alert tone='error'>{problem}</Alert>}{gaps.length > 0 && <p className='text-xs text-soft'>Still needed: {gaps.join('; ')}</p>}
            <Button className='w-full' busy={busy} disabled={!!gaps.length} onClick={() => void go()}>Send to the cost center owner</Button>
        </Section>
    );
}

/** Rate card, period and who enters hours, chosen by the buyer while the order is a draft. */
export interface PlanLite { kind: string; termsId: string; termsTitle: string; start: string; end: string; entry: string; terms: Terms | null }
export function PlanPanel({ poId, plan, can, onDone }: { poId: string; plan: PlanLite | null; can: boolean; onDone: (m: string) => void }) {
    const [edit, setEdit] = useState(false), opts = useLoad(async () => (can ? callBackend<{ terms: Array<{ id: string; title: string; validFrom: string; validTo: string }>; currency: string }>(`${API}/orders/service/plan/options`, { id: poId }) : null), [poId, can]);
    const [f, setF] = useState({ kind: plan?.kind ?? 'job', termsId: plan?.termsId ?? '', start: plan?.start ?? todayIso(), end: plan?.end ?? '', entry: plan?.entry ?? 'both' }), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), confirm = useConfirm(), t = opts.data?.terms.find((x) => x.id === f.termsId), set = (p: Partial<typeof f>) => setF({ ...f, ...p });
    if (!plan && !can) return null;
    const go = async () => { setBusy(true); setProblem(''); try { await callBackend(`${API}/orders/service/plan`, { id: poId, ...f }); setEdit(false); onDone('Rate card set. Validate the order again.'); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    const pick = (k: 'kind' | 'entry', v: string, label: string) => <button type='button' aria-pressed={f[k] === v} onClick={() => set({ [k]: v })} className={`min-h-11 flex-1 rounded-xl border px-3 text-sm ${f[k] === v ? 'border-brand bg-brand/10 text-ink' : 'border-line text-soft'}`}>{label}</button>;
    return (
        <Section title='Pay by rate card' right={plan ? <Badge tone='brand'>{plan.kind === 'framework' ? 'Framework order' : 'One job'}</Badge> : undefined}>
            {plan && !edit && <><Facts rows={[['Service terms', <button key='t' type='button' className='min-h-11 text-left text-brand' onClick={() => navigate(`organization_home/service_terms/${plan.termsId}`)}>{plan.termsTitle}</button>], ['Period', `${plan.start} to ${plan.end}`], ['Hours entered by', plan.entry === 'both' ? 'Supplier or us' : plan.entry === 'ours' ? 'Us' : 'Supplier']]} /><p className='text-xs text-muted'>The order value is the most that can be spent. Only confirmed hours are deducted.</p></>}
            {!plan && !edit && <p className='text-sm text-soft'>For hours, overtime and call-outs, or an order that runs for months. Fixed prices need nothing here.</p>}
            {can && !edit && <div className='flex flex-wrap gap-2'><Button variant='secondary' onClick={() => setEdit(true)}>{plan ? 'Change' : 'Use a rate card'}</Button>{plan && <Button variant='danger' onClick={() => confirm.ask({ title: 'Remove the rate card', message: 'The service is then received by quantity, amount or milestone.', confirmLabel: 'Remove', tone: 'danger' }, async () => { await callBackend(`${API}/orders/service/plan`, { id: poId, clear: true }); onDone('Rate card removed.'); })}>Remove</Button>}</div>}
            {edit && <>
                {opts.error && <Alert tone='error'>{opts.error}</Alert>}
                {opts.data && !opts.data.terms.length ? <Alert tone='info'>No approved service terms in {opts.data.currency} cover this supplier and service. A service terms officer adds them under Service terms.</Alert> : <>
                    <div className='flex gap-2'>{pick('kind', 'job', 'One job')}{pick('kind', 'framework', 'Framework order')}</div>
                    <SelectField label='Service terms *' value={f.termsId} onChange={(e) => { const x = opts.data?.terms.find((y) => y.id === e.target.value); set({ termsId: e.target.value, end: f.end || (f.kind === 'framework' ? x?.validTo ?? '' : '') }); }}><option value=''>Choose</option>{(opts.data?.terms ?? []).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</SelectField>
                    <div className='grid grid-cols-2 gap-2'><Field label='From *' type='date' min={t?.validFrom} max={t?.validTo} value={f.start} onChange={(e) => set({ start: e.target.value })} /><Field label='Until *' type='date' min={f.start} max={t?.validTo} value={f.end} onChange={(e) => set({ end: e.target.value })} /></div>
                    <p className='text-xs text-muted'>Who enters the hours? Someone else always confirms them.</p>
                    <div className='flex gap-2'>{pick('entry', 'supplier', 'Supplier')}{pick('entry', 'ours', 'Us')}{pick('entry', 'both', 'Both')}</div>
                </>}
                {problem && <Alert tone='error'>{problem}</Alert>}
                <div className='flex gap-2'><Button className='flex-1' busy={busy} disabled={!f.termsId || !f.start || !f.end || f.end < f.start} onClick={() => void go()}>Save</Button><Button variant='secondary' onClick={() => setEdit(false)}>Back</Button></div>
            </>}
            {confirm.sheet}
        </Section>
    );
}
