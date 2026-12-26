import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Building2, Check, Factory, Leaf, MonitorSmartphone, Package, Plus, ShieldCheck, Trash2, TrendingUp, Wrench } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, Field, SelectField, TextArea } from '../../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { Screen, Segmented, messageOf, useConfirm } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import { Facts, Section, money, todayIso } from '../PoExtras';
import { CostCenterPicker } from '../astProjects/Pickers';
import type { HNode } from '../astProjects/types';
import { METHODS, PROJECT_KINDS, kindOf, suggestMethod, type Method } from '../../shared/projectMethod';
import { MethodPick } from './ProjectHome';
import { ItemsPlanner, PurchasesView, blankLine, lineGaps, linesOut, type Bought, type PlanLine } from '../InvestmentBuying';
import { FULL_RISKS, GROUPS, IDEA_STATUS, RISKS, SIZE_LABEL, SIZE_NOTE, STEPS, TECH_FIELDS, caseBudget, caseGaps, ideaGaps, sizeOf, weigh, type Case, type CaseBudget, type Criterion, type IdeaRules, type IdeaStatus, type Option, type Size } from '../../shared/projectIdeas';

// A project from idea to approved budget. One page shows where it stands, what waits, and only the step that is yours.

const API = '/api/org/prj/ideas', BASE = 'organization_home/prj_ideas';
const call = <T,>(path: string, body: Record<string, unknown> = {}) => callBackend<T>(`${API}/${path}`, body);
export interface Ref { rules: IdeaRules; version: number; byName: string; at: string; currency: string; thisYear: number; myUid: string; testMode: boolean; discountRatePct: number; can: { setup: boolean; committee: boolean }; nodes: HNode[]; users: Array<{ id: string; name: string }> }
interface Row { id: string; title: string; status: IdeaStatus; statusLabel: string; size: Size; unit: string; estimate: number; currency: string; year: number; score: number | null; scores: number; byName: string; createdAt: string; updatedAt: string; owner: string; projectId: string; assets: boolean; risks: string[]; test: boolean; mine: boolean; turn: boolean }
type Turn = 'head' | 'score' | 'chair' | 'case' | 'technical' | 'finance' | 'approve' | null;
interface Step { level: string; positionTitle: string; status: string; byName: string; at: string }
interface Detail {
    idea: { id: string; title: string; status: IdeaStatus; nodeId: string; nodeCode: string; nodeName: string; problem: string; proposal: string; benefit: string; estimate: number; year: number; risks: string[]; assets: boolean; kind?: string; early?: { status: string; amount: number; ref: string; why: string; requirementId?: string; problem?: string } | null; createdByName: string; returnReason?: string; projectId?: string; quorum?: number; scoreCount: number; scores: Array<{ name: string; at: string; marks: Record<string, number>; note: string; pct: number }>;
        head?: { title: string; byName?: string; note?: string }; owner?: { uid: string; name: string }; chair?: { byName: string; score: number; note: string }; technicalReview?: { byName: string; note: string } | null; approval?: { amount: number; steps: Step[]; finance: { byName: string; note: string; line: string; inBudget: boolean } } | null;
        study?: { status: string; amount: number; why: string; requirementId?: string; problem?: string; returnReason?: string; steps: Step[]; lines: Array<{ requirement: string; budget: number }> }; history: Array<{ at: string; byName: string; action: string; note: string; override?: boolean }> };
    score: number | null; criteria: Criterion[]; case: Case | null; budget: CaseBudget | null; gaps: string[]; size: Size; options: Array<{ cost: number; npv: number; payback: number | null }>; turn: Turn; override: boolean; why: string; studyTurn: boolean; bought: Bought | null; can: { edit: boolean; withdraw: boolean; cancel: boolean; study: boolean }; currency: string; test: boolean;
}
const Status = ({ s }: { s: IdeaStatus }) => <Badge tone={IDEA_STATUS[s]?.[1] ?? 'muted'}>{IDEA_STATUS[s]?.[0] ?? s}</Badge>;
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString() : '');
const num = (v: string) => v.replace(/[^\d.]/g, '');

export default function Ideas({ id }: { id?: string }) {
    const ref = useLoad(() => call<Ref>('reference'), []);
    if (ref.error) return <Screen title='Project ideas'><Alert tone='error'>{ref.error}</Alert></Screen>;
    if (!ref.data) return <Spinner />;
    if (id === 'new') return <IdeaForm r={ref.data} />;
    return id ? <IdeaPage key={id} id={id} r={ref.data} /> : <List r={ref.data} />;
}

// ----- The list -----

const COLS: Array<Column<Row>> = [
    { key: 'title', label: 'Idea', value: (r) => r.title, render: (r) => <span className='font-semibold text-ink'>{r.title}</span> },
    { key: 'status', label: 'Stands at', value: (r) => r.statusLabel, render: (r) => <span className='flex items-center gap-1'><Status s={r.status} />{r.test && <Badge>Test</Badge>}</span> },
    { key: 'score', label: 'Score %', type: 'number', value: (r) => r.score }, { key: 'estimate', label: 'Cost', type: 'number', value: (r) => r.estimate, render: (r) => money(r.estimate, r.currency) },
    { key: 'size', label: 'Size', value: (r) => SIZE_LABEL[r.size] ?? '' }, { key: 'unit', label: 'Cost center', value: (r) => r.unit }, { key: 'year', label: 'Year', value: (r) => String(r.year) }, { key: 'by', label: 'Raised by', value: (r) => r.byName }, { key: 'owner', label: 'Case owner', value: (r) => r.owner },
    { key: 'risks', label: 'Risks', value: (r) => r.risks.map((x) => RISKS[x as keyof typeof RISKS] ?? x).join(', '), hidden: true }, { key: 'created', label: 'Raised on', type: 'date', value: (r) => r.createdAt.slice(0, 10), hidden: true }, { key: 'id', label: 'Number', value: (r) => r.id }, { key: 'project', label: 'Project', value: (r) => r.projectId, hidden: true },
];
type View = 'turn' | 'open' | 'done' | 'mine';
function List({ r }: { r: Ref }) {
    const { data, error, loading } = useLoad(() => call<{ ideas: Row[] }>('list'), []), [view, setView] = useState<View | ''>('');
    const all = data?.ideas ?? [], done = ['approved', 'rejected', 'cancelled'], by: Record<View, Row[]> = { turn: all.filter((x) => x.turn), open: all.filter((x) => !done.includes(x.status) && x.status !== 'draft').sort((a, b) => (b.score ?? -1) - (a.score ?? -1)), done: all.filter((x) => done.includes(x.status)), mine: all.filter((x) => x.mine) };
    const shown = view || (by.turn.length ? 'turn' : 'open');
    return (
        <Screen title='Project ideas' bodyFlush actions={<Button onClick={() => navigate(`${BASE}/new`)}><Plus className='h-4 w-4' /> New idea</Button>}
            toolbar={<Segmented label='Ideas shown' value={shown} onChange={setView} options={[{ value: 'turn', label: 'Waits for me', count: by.turn.length }, { value: 'open', label: 'In progress', count: by.open.length }, { value: 'mine', label: 'Mine', count: by.mine.length }, { value: 'done', label: 'Decided', count: by.done.length }]} />}>
            {error ? <Alert tone='error'>{error}</Alert> : loading && !data ? <Spinner /> : <RichTable id='prj-ideas' tabKey={shown} title='Project ideas' fileName='project-ideas' columns={COLS} rows={by[shown]} rowKey={(x) => x.id} height='h-full' onRowClick={(x) => navigate(`${BASE}/${x.id}`)} empty={shown === 'turn' ? 'Nothing waits for you.' : 'No idea here yet.'} />}
        </Screen>
    );
}

// ----- The idea -----

const KIND_ICON: Record<string, typeof Check> = { equipment: Factory, replace: Wrench, building: Building2, safety: ShieldCheck, digital: MonitorSmartphone, product: Package, energy: Leaf, improve: TrendingUp };
type Step4 = 0 | 1 | 2 | 3;
const STEP_TITLES = ['What kind of project is it?', 'Tell it in your own words', 'Where, when, how much', 'Look it over'];
/** Four short steps. Choosing a kind fills in what is usual, and the last step shows the way ahead. */
function IdeaForm({ r, d, onClose }: { r: Ref; d?: Detail['idea']; onClose?: (done?: string) => void }) {
    const [f, setF] = useState({ kind: d?.kind ?? '', title: d?.title ?? '', nodeId: d?.nodeId ?? '', problem: d?.problem ?? '', proposal: d?.proposal ?? '', benefit: d?.benefit ?? '', estimate: d ? String(d.estimate) : '', year: String(d?.year ?? r.thisYear), risks: d?.risks ?? [], assets: d?.assets ?? false }), [step, setStep] = useState<Step4>(d ? 1 : 0);
    const [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [tried, setTried] = useState(false), all = ideaGaps(f, r.thisYear), size = f.estimate ? sizeOf(Number(f.estimate), f.risks, r.rules) : null, kind = kindOf(f.kind), only = (re: RegExp) => all.filter((g) => re.test(g)), gaps = [[], only(/name of|problem or need|propose|brings/), only(/cost center|rough cost|year/), all][step], body = useRef<HTMLDivElement>(null);
    const go = (n: Step4) => { setTried(false); setStep(n); body.current?.scrollIntoView({ block: 'start' }); }, next = () => { setTried(true); if (!gaps.length) go(Math.min(3, step + 1) as Step4); }, put = (p: Partial<typeof f>) => setF({ ...f, ...p });
    const save = async () => {
        setTried(true); if (all.length) return;
        setBusy(true); setProblem('');
        try { const x = await call<{ id: string }>('save', { id: d?.id ?? '', idea: { ...f, estimate: Number(f.estimate), year: Number(f.year) } }); if (onClose) onClose('Saved.'); else navigate(`${BASE}/${x.id}`); } catch (e) { setProblem(messageOf(e)); setBusy(false); }
    };
    const words = (v: string, min: number) => { const n = v.trim().length; return n < min ? `${min - n} more characters` : n < 120 ? 'Good. A number or an example makes it stronger.' : 'Clear and complete.'; };
    return (
        <Screen title={d ? 'Change the idea' : 'New idea'} subtitle={STEP_TITLES[step]} onBack={() => (step > (d ? 1 : 0) ? go((step - 1) as Step4) : onClose ? onClose() : navigate(BASE))} actions={step === 3 ? <Button busy={busy} onClick={() => void save()}>Save</Button> : step > 0 ? <Button onClick={next}>Next</Button> : undefined}
            toolbar={<div className='flex gap-1' role='img' aria-label={`Step ${step + 1} of 4`}>{[0, 1, 2, 3].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-brand' : 'bg-line'}`} />)}</div>}>
            <div ref={body} />
            {problem && <Alert tone='error'>{problem}</Alert>}
            {tried && gaps.length > 0 && <Alert tone='warn'><ul className='list-disc pl-4'>{gaps.map((g) => <li key={g}>{g}</li>)}</ul></Alert>}
            {step === 0 && <div role='radiogroup' aria-label='Kind of project' className='grid grid-cols-2 gap-2 sm:grid-cols-4'>{PROJECT_KINDS.map((k) => { const Icon = KIND_ICON[k.code] ?? Factory; return <button key={k.code} type='button' role='radio' aria-checked={f.kind === k.code} onClick={() => { setF({ ...f, kind: k.code, assets: k.assets, risks: Array.from(new Set([...f.risks.filter((x) => !(kind?.risks ?? []).includes(x)), ...k.risks])) }); go(1); }} className={`flex min-h-32 flex-col items-start gap-2 rounded-2xl border bg-panel p-3 text-left active:border-brand ${f.kind === k.code ? 'border-brand' : 'border-line'}`}><span className='flex h-11 w-11 items-center justify-center rounded-xl bg-brand/10 text-brand'><Icon className='h-5 w-5' /></span><span><span className='block text-sm font-semibold text-ink'>{k.label}</span><span className='block text-xs text-soft'>{k.text}</span></span></button>; })}</div>}
            {step === 1 && <Section title={kind?.label ?? 'The idea'} right={<Button variant='secondary' onClick={() => go(0)}>Kind</Button>}>
                <Field label='Name *' value={f.title} maxLength={120} onChange={(e) => put({ title: e.target.value })} />
                <TextArea label='What is the problem or need? *' placeholder={kind?.problem} hint={f.problem ? words(f.problem, 20) : undefined} value={f.problem} maxLength={2000} onChange={(e) => put({ problem: e.target.value })} />
                <TextArea label='What do you propose? *' placeholder={kind?.proposal} hint={f.proposal ? words(f.proposal, 20) : undefined} value={f.proposal} maxLength={3000} onChange={(e) => put({ proposal: e.target.value })} />
                <TextArea label='What does it bring? *' placeholder={kind?.benefit} rows={2} hint={f.benefit ? words(f.benefit, 10) : undefined} value={f.benefit} maxLength={2000} onChange={(e) => put({ benefit: e.target.value })} />
            </Section>}
            {step === 2 && <>
                <Section title='Where, when, how much'>
                    <CostCenterPicker nodes={r.nodes} value={f.nodeId} onChange={(nodeId) => put({ nodeId })} label='Cost center *' />
                    <div className='grid grid-cols-2 gap-3'>
                        <Field label={`Rough cost (${r.currency}) *`} inputMode='decimal' value={f.estimate} hint={Number(f.estimate) > 0 ? money(Number(f.estimate), r.currency) : undefined} onChange={(e) => put({ estimate: num(e.target.value) })} />
                        <SelectField label='Year *' value={f.year} onChange={(e) => put({ year: e.target.value })}>{Array.from({ length: 8 }, (_, i) => r.thisYear + i).map((y) => <option key={y}>{y}</option>)}</SelectField>
                    </div>
                    <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>It needs new assets, such as equipment</span><Toggle label='It needs new assets' checked={f.assets} onChange={(assets) => put({ assets })} /></div>
                </Section>
                <Section title='What is at stake?'><div className='flex flex-wrap gap-2'>{Object.entries(RISKS).map(([k, label]) => { const on = f.risks.includes(k); return <button key={k} type='button' role='checkbox' aria-checked={on} onClick={() => put({ risks: on ? f.risks.filter((x) => x !== k) : [...f.risks, k] })} className={`flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm ${on ? 'border-brand bg-brand/10 font-semibold text-ink' : 'border-line text-soft'}`}>{on && <Check className='h-4 w-4 text-brand' />}{label}</button>; })}</div></Section>
            </>}
            {step === 3 && <>
                <Section title={f.title || 'No name yet'} right={<Button variant='secondary' onClick={() => go(1)}>Change</Button>}><Text label='Problem or need'>{f.problem}</Text><Text label='Proposal'>{f.proposal}</Text><Text label='What it brings'>{f.benefit}</Text>
                    <Facts rows={[['Cost center', (() => { const n = r.nodes.find((x) => x.id === f.nodeId); return n ? `${n.code} ${n.name}` : ''; })()], ['Rough cost', money(Number(f.estimate) || 0, r.currency)], ['Year', f.year], ['At stake', f.risks.map((k) => RISKS[k as keyof typeof RISKS]).join(', ') || 'Nothing named']]} /></Section>
                {size && <Section title='The way ahead' right={<Badge tone='brand'>{SIZE_LABEL[size]} project</Badge>}><ol className='space-y-2'>{[['Department head', 'Confirms that it is needed'], ['Committee', `${r.rules.quorum} members score it`], ['Business case', SIZE_NOTE[size]], ['Budget', 'Money is allocated from the yearly budget'], ['Active project', `Runs in ${METHODS[suggestMethod(f.kind, size)].label.toLowerCase()}`]].map(([t, x], i) => <li key={t} className='flex items-start gap-3'><span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-semibold text-ink'>{i + 1}</span><span className='text-sm'><span className='block font-semibold text-ink'>{t}</span><span className='block text-xs text-soft'>{x}</span></span></li>)}</ol>{f.risks.some((x) => FULL_RISKS.includes(x)) && <p className='text-xs text-soft'>Safety and legal matters always take the full path.</p>}</Section>}
            </>}
        </Screen>
    );
}

// ----- One idea -----

function Path({ status }: { status: IdeaStatus }) {
    const now = STEPS.findIndex((s) => s.at.includes(status)), over = ['rejected', 'cancelled'].includes(status), list = useRef<HTMLOListElement>(null);
    useEffect(() => { const el = list.current?.querySelector<HTMLElement>('[aria-current="step"]'); if (el && list.current) list.current.scrollLeft = el.offsetLeft - 48; }, [status]);
    if (over) return null;
    return <ol ref={list} className='relative flex gap-1 overflow-x-auto pb-1' aria-label='Steps'>{STEPS.map((s, i) => <li key={s.label} aria-current={i === now ? 'step' : undefined} className={`flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs ${i === now ? 'border-brand bg-brand/10 font-semibold text-ink' : i < now ? 'border-line text-soft' : 'border-dashed border-line text-muted'}`}>{i < now && <Check className='h-3 w-3 text-brand' />}{s.label}</li>)}</ol>;
}
const Text = ({ label, children }: { label: string; children?: ReactNode }) => (children ? <div><p className='text-xs text-muted'>{label}</p><p className='whitespace-pre-line break-words text-sm text-ink'>{children}</p></div> : null);

function IdeaPage({ id, r }: { id: string; r: Ref }) {
    const { data: d, error, loading, reload } = useLoad(() => call<Detail>('get', { id }), [id]), confirm = useConfirm(), [mode, setMode] = useState<'' | 'edit' | 'case' | 'study'>(''), [notice, setNotice] = useState('');
    if (loading && !d) return <Spinner />;
    if (error || !d) return <Screen title='Project idea' onBack={() => navigate(BASE)}><Alert tone='error'>{error || 'Not found.'}</Alert></Screen>;
    const x = d.idea, done = (m: string) => { setMode(''); setNotice(m); reload(); };
    if (mode === 'edit') return <IdeaForm r={r} d={x} onClose={(m) => (m ? done(m) : setMode(''))} />;
    if (mode === 'case' && d.case) return <CaseForm r={r} d={d} onClose={(m) => (m ? done(m) : setMode(''))} />;
    if (mode === 'study') return <StudyForm r={r} d={d} onClose={(m) => (m ? done(m) : setMode(''))} />;
    const act = (action: string, body: Record<string, unknown> = {}) => call<{ funding?: boolean }>('act', { id, action, ...body });
    /** One decision: a reason where it is a refusal, a confirmation where it goes on. */
    const ask = (title: string, action: string, o: { reason?: string; confirm?: string; body?: Record<string, unknown>; done: string; message?: string; danger?: boolean; needed?: boolean }) => confirm.ask({ title, message: o.message ?? x.title, confirmLabel: title, acknowledge: o.confirm, ...(o.danger ? { tone: 'danger' as const } : {}), ...(o.reason ? { reason: { label: o.reason, minLength: o.needed === false ? 0 : 10, placeholder: '' } } : {}) }, async (note) => { await act(action, { ...o.body, note, confirm: true }); done(o.done); });
    const back = (action: string, who: string) => <Button variant='secondary' onClick={() => ask('Return', action, { reason: 'What must change?', done: `Returned to ${who}.` })}>Return</Button>, no = <Button variant='danger' onClick={() => ask('Reject', x.status === 'head_review' ? 'head_reject' : 'reject', { reason: 'Reason', done: 'Rejected.', danger: true })}>Reject</Button>;
    return (
        <Screen title={x.title} eyebrow={x.id} subtitle={`${x.nodeCode} ${x.nodeName}`} onBack={() => navigate(BASE)}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {x.returnReason && <Alert tone={['rejected', 'cancelled'].includes(x.status) ? 'error' : 'warn'}>{x.status === 'parked' ? 'Parked' : x.status === 'rejected' ? 'Rejected' : x.status === 'cancelled' ? 'Cancelled' : 'Returned'}: {x.returnReason}</Alert>}
            <Path status={x.status} />
            <div className='flex flex-wrap items-center gap-2'><Status s={x.status} /><Badge>{SIZE_LABEL[d.size] ?? ''} project</Badge>{d.score !== null && <Badge>Score {d.score}%</Badge>}{d.test && <Badge tone='warn'>Test</Badge>}{d.why && <span className='text-xs text-soft'>{d.why}</span>}</div>
            {d.override && <p className='text-xs text-soft'>You take this step alone because this is a test. It is recorded.</p>}

            {x.status === 'draft' && d.can.edit && <div className='flex flex-wrap gap-2'><Button className='flex-1' onClick={() => ask('Send', 'submit', { confirm: 'The idea is described as well as I can now.', message: 'It goes to the head of your department.', done: 'Sent to the department head.' })}>Send to department head</Button><Button variant='secondary' onClick={() => setMode('edit')}>Change</Button></div>}
            {d.turn === 'head' && <Turnbox title='Does your department need this?'><Button className='flex-1' onClick={() => ask('Confirm the need', 'head_confirm', { confirm: 'My department needs this.', reason: 'Note, optional', needed: false, done: 'The committee scores it next.' })}>Confirm the need</Button>{back('head_return', x.createdByName)}{no}</Turnbox>}
            {d.turn === 'score' && <Score d={d} onDone={() => done('Your score is saved.')} />}
            {d.turn === 'chair' && (x.status === 'parked' ? <Turnbox title='This idea is parked'><Button className='flex-1' onClick={() => ask('Back to the committee', 'reopen', { reason: 'Note, optional', needed: false, done: 'The committee scores it again.' })}>Back to the committee</Button>{no}</Turnbox> : <Chair r={r} d={d} onPark={() => ask('Park', 'park', { reason: 'Why does it wait?', done: 'Parked.' })} onPromote={(body, below) => ask('Promote', 'promote', { body, confirm: 'The committee promotes this idea to a business case.', reason: below ? 'The score is below the pass mark. Why does it go on?' : 'Note, optional', needed: below, done: 'The business case can be written.' })} no={no} />)}
            {d.turn === 'case' && <Turnbox title='Your business case'>
                {d.gaps.length > 0 ? <div className='w-full text-sm text-soft'><p>Still needed:</p><ul className='list-disc pl-5'>{d.gaps.map((g) => <li key={g}>{g}</li>)}</ul></div> : <p className='w-full text-sm text-soft'>Complete. Next: {d.size === 'large' ? 'technical review, then finance' : 'finance review'}, then approval.</p>}
                <Button className='flex-1' variant={d.gaps.length ? 'primary' : 'secondary'} onClick={() => setMode('case')}>Write the case</Button>
                {!d.gaps.length && <Button className='flex-1' onClick={() => ask('Send for review', 'submit_case', { confirm: 'The figures are complete and come from evidence I can show.', message: `${money(d.budget?.total, d.currency)} in total.`, done: 'Sent for review.' })}>Send for review</Button>}
                {d.can.study && r.rules.studyCap > 0 && <Button variant='secondary' onClick={() => setMode('study')}>Ask for a study budget</Button>}
                {!x.early && <Button variant='secondary' onClick={() => navigate(`organization_home/prj_budget/ask-early-${id}`)}>Ask for early work</Button>}
            </Turnbox>}
            {d.turn === 'technical' && <Turnbox title='Is it technically sound?'><Button className='flex-1' onClick={() => ask('Pass the review', 'technical_ok', { reason: 'Your conclusion', confirm: 'I checked the technical assessment.', done: 'Finance reviews it next.' })}>Pass</Button>{back('technical_return', x.owner?.name ?? '')}</Turnbox>}
            {d.turn === 'finance' && <Finance onPass={(body) => ask('Pass the review', 'finance_ok', { body, reason: 'Your review: funding, capital or expense', confirm: 'I checked the costs, the funding and the accounting treatment.', done: 'It goes to the approvers.' })} back={back('finance_return', x.owner?.name ?? '')} />}
            {d.turn === 'approve' && <Turnbox title={`Approve ${money(x.approval?.amount, d.currency)}?`}><Button className='flex-1' onClick={() => confirm.ask({ title: 'Approve the budget', message: `${x.title}, ${money(x.approval?.amount, d.currency)}. Its budget is allocated next.`, confirmLabel: 'Approve', acknowledge: 'I reviewed the business case and its budget.' }, async () => { const y = await act('approve', { confirm: true }); done(y.funding ? 'Approved. It opens once its budget is allocated.' : 'Approved at your level.'); })}>Approve</Button>{back('return', x.owner?.name ?? '')}{no}</Turnbox>}
            {x.status === 'funding' && <Turnbox title='Approved. Next is its budget'><Button className='flex-1' onClick={() => navigate(`organization_home/prj_budget/ask-allocation-${id}`)}>Ask for the budget</Button></Turnbox>}
            {x.status === 'approved' && x.projectId && <Turnbox title='This idea is an active project'><Button className='flex-1' onClick={() => void call('open-project', { id }).then(() => navigate(`organization_home/prj_projects/${x.projectId}`)).catch((e) => setNotice(messageOf(e)))}>Open {x.projectId}</Button></Turnbox>}

            {x.study && <Study d={d} id={id} onDone={done} />}
            {x.early && <Section title={`Early work, ${money(x.early.amount, d.currency)}`} right={<Badge tone='brand'>Approved</Badge>}><p className='text-sm text-soft'>{x.early.why}</p><Facts rows={[['Request', x.early.ref], ['Requirement', x.early.requirementId || x.early.problem || '']]} /></Section>}
            {x.approval?.steps && <Section title='Approval'><Text label={`Finance, ${x.approval.finance.byName}, budget line ${x.approval.finance.line}`}>{x.approval.finance.note}</Text><Steps list={x.approval.steps} /></Section>}
            {d.case && d.budget && !['committee', 'parked'].includes(x.status) && d.budget.works > 0 && <CaseView r={r} d={d} />}
            <Section title='The idea'><Text label='Problem or need'>{x.problem}</Text><Text label='Proposal'>{x.proposal}</Text><Text label='What it brings'>{x.benefit}</Text>
                <Facts rows={[['Rough cost', money(x.estimate, d.currency)], ['Year', String(x.year)], ['New assets', x.assets ? 'Yes' : 'No'], ['At stake', x.risks.map((k) => RISKS[k as keyof typeof RISKS]).join(', ') || 'Nothing named'], ['Raised by', x.createdByName], ['Department head', x.head?.byName || x.head?.title || '']]} /></Section>
            {x.scores.length > 0 && <Section title={`Committee, ${d.score}%`}><ul className='divide-y divide-line'>{x.scores.map((s) => <li key={s.name + s.at} className='py-2 text-sm'><p className='flex justify-between gap-3 text-ink'><span>{s.name}</span><span className='font-semibold'>{s.pct}%</span></p><p className='text-soft'>{s.note}</p></li>)}</ul>{x.chair && <Text label={`Promoted by ${x.chair.byName}`}>{x.chair.note || `Case written by ${x.owner?.name}`}</Text>}</Section>}
            <Section title='History'><ul className='divide-y divide-line'>{x.history.map((h, i) => <li key={i} className='py-2 text-sm'><p className='text-ink'>{h.action[0].toUpperCase() + h.action.slice(1)}{h.override ? ' (test)' : ''}</p><p className='text-xs text-muted'>{h.byName}, {new Date(h.at).toLocaleString()}</p>{h.note && <p className='break-words text-soft'>{h.note}</p>}</li>)}</ul></Section>
            <div className='flex flex-wrap gap-2'>{d.can.withdraw && <Button variant='secondary' onClick={() => ask(x.status === 'draft' ? 'Cancel this draft' : 'Take it back', 'withdraw', { done: x.status === 'draft' ? 'Cancelled.' : 'It is a draft again.' })}>{x.status === 'draft' ? 'Cancel this draft' : 'Take it back'}</Button>}
                {['case_technical', 'case_finance'].includes(x.status) && x.owner?.uid === r.myUid && <Button variant='secondary' onClick={() => ask('Take it back', 'take_back', { done: 'You can change the case again.' })}>Take it back</Button>}
                {d.can.cancel && <Button variant='danger' onClick={() => ask('Cancel the idea', 'cancel', { reason: 'Reason', done: 'Cancelled.', danger: true })}>Cancel the idea</Button>}</div>
            {confirm.sheet}
        </Screen>
    );
}
const Turnbox = ({ title, children }: { title: string; children: ReactNode }) => <section className='space-y-3 rounded-2xl border-2 border-brand bg-panel p-3'><h2 className='text-sm font-semibold text-ink'>{title}</h2><div className='flex flex-wrap gap-2'>{children}</div></section>;
export const Steps = ({ list }: { list: Step[] }) => <ol className='divide-y divide-line'>{list.map((s) => <li key={s.level} className='flex items-center justify-between gap-3 py-2 text-sm'><span className='text-ink'>{s.positionTitle}</span><span className='text-right text-xs text-soft'>{s.status === 'approved' ? `${s.byName}, ${day(s.at)}` : 'Waiting'}</span></li>)}</ol>;

function Score({ d, onDone }: { d: Detail; onDone: () => void }) {
    const [m, setM] = useState<Record<string, number>>({}), [note, setNote] = useState(''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const pct = Math.round(d.criteria.reduce((s, c) => s + ((m[c.code] ?? 0) / 5) * c.weight, 0)), ready = d.criteria.every((c) => m[c.code]) && note.trim().length >= 10 && sure;
    const save = async () => { setBusy(true); setProblem(''); try { await call('act', { id: d.idea.id, action: 'score', marks: m, note, confirm: sure }); onDone(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Turnbox title={`Score this idea (${d.idea.scoreCount} of ${d.idea.quorum ?? 2} given)`}>
            <div className='w-full space-y-3'>
                {problem && <Alert tone='error'>{problem}</Alert>}
                {d.criteria.map((c) => <div key={c.code} className='space-y-1'><p className='flex justify-between text-sm text-ink'><span>{c.label}</span><span className='text-muted'>{c.weight}%</span></p><div role='radiogroup' aria-label={c.label} className='grid grid-cols-5 gap-1'>{[1, 2, 3, 4, 5].map((n) => <button key={n} type='button' role='radio' aria-checked={m[c.code] === n} aria-label={`${c.label}: ${n}`} onClick={() => setM({ ...m, [c.code]: n })} className={`h-11 rounded-lg border text-sm font-semibold ${m[c.code] === n ? 'border-brand bg-brand text-onbrand' : 'border-line text-ink'}`}>{n}</button>)}</div></div>)}
                <p className='text-xs text-muted'>1 is weak, 5 is strong.</p>
                <TextArea label='Why these scores? *' rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='No personal interest' checked={sure} onChange={setSure} /><span>I have no personal interest in this idea.</span></div>
                <Button className='w-full' busy={busy} disabled={!ready} onClick={() => void save()}>Save my score, {pct}%</Button>
            </div>
        </Turnbox>
    );
}
function Chair({ r, d, onPromote, onPark, no }: { r: Ref; d: Detail; onPromote: (body: Record<string, unknown>, below: boolean) => void; onPark: () => void; no: ReactNode }) {
    const [ownerUid, setOwner] = useState(''), below = (d.score ?? 0) < r.rules.passMark;
    return <Turnbox title={`The committee gave ${d.score}% (pass mark ${r.rules.passMark}%)`}><div className='w-full'><SelectField label='Who writes the business case? *' value={ownerUid} onChange={(e) => setOwner(e.target.value)}><option value=''>Choose</option>{r.users.filter((u) => u.id !== r.myUid || d.test).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField></div><Button className='flex-1' disabled={!ownerUid} onClick={() => onPromote({ ownerUid }, below)}>Promote</Button><Button variant='secondary' onClick={onPark}>Park</Button>{no}</Turnbox>;
}
function Finance({ onPass, back }: { onPass: (body: Record<string, unknown>) => void; back: ReactNode }) {
    const [line, setLine] = useState(''), [inBudget, setIn] = useState('');
    return <Turnbox title='Finance review'><div className='grid w-full gap-3 sm:grid-cols-2'><Field label='Budget line *' value={line} maxLength={80} onChange={(e) => setLine(e.target.value)} /><SelectField label='Is it in the budget? *' value={inBudget} onChange={(e) => setIn(e.target.value)}><option value=''>Choose</option><option value='yes'>Yes</option><option value='no'>No, new money is needed</option></SelectField></div><Button className='flex-1' disabled={line.trim().length < 3 || !inBudget} onClick={() => onPass({ line, inBudget })}>Pass</Button>{back}</Turnbox>;
}

// ----- The business case -----

function CaseView({ r, d }: { r: Ref; d: Detail }) {
    const c = d.case!, b = d.budget!, label = (code: string) => r.rules.scope.find((s) => s.code === code)?.label ?? code, name = (u: string) => r.users.find((x) => x.id === u)?.name ?? '';
    return (
        <Section title={`Business case, ${money(b.total, d.currency)}`}>
            <ul className='divide-y divide-line text-sm'>{c.costs.map((x) => <li key={x.code} className='flex justify-between gap-3 py-1.5'><span className='text-ink'>{label(x.code)}</span><span className='shrink-0 tabular-nums text-soft'>{money(x.amount)}</span></li>)}
                {b.study > 0 && <li className='flex justify-between gap-3 py-1.5'><span className='text-ink'>Spent before approval</span><span className='tabular-nums text-soft'>{money(b.study)}</span></li>}
                <li className='flex justify-between gap-3 py-1.5'><span className='text-ink'>Contingency, {c.contingencyPct}%</span><span className='tabular-nums text-soft'>{money(b.contingency)}</span></li></ul>
            <Text label='Need'>{c.need}</Text><Text label='Solution'>{c.solution}</Text><Text label='Not included'>{c.outOfScope}</Text>
            <Text label='Benefits'>{c.benefits.map((x) => `${x.description}${x.target !== null ? ` (${x.target.toLocaleString()} ${x.unit})` : ''}`).join('\n')}</Text><Text label='Risks'>{c.risks}</Text><Text label='Afterwards'>{c.afterwards}</Text>
            {c.options.length > 0 && <div className='space-y-2'><p className='text-xs text-muted'>Options</p>{c.options.map((o, i) => <div key={i} className={`rounded-xl border p-3 text-sm ${i === c.chosen ? 'border-brand' : 'border-line'}`}><p className='flex justify-between gap-2 font-semibold text-ink'><span>{o.name}</span>{i === c.chosen && <Badge tone='brand'>Recommended</Badge>}</p><p className='text-soft'>Investment {money(o.capex)}. Cost over {o.lifeYears} years {money(d.options[i]?.cost)}. Net value {money(d.options[i]?.npv)}{d.options[i]?.payback ? `. Paid back in ${d.options[i].payback} years` : ''}.</p></div>)}<Text label='Why this option'>{c.optionReason}</Text></div>}
            {d.size === 'large' && TECH_FIELDS.map(([k, l]) => <Text key={k} label={l}>{c.technical[k]}</Text>)}
            {c.technical.conditions && <Text label='Conditions'>{c.technical.conditions}</Text>}{d.idea.technicalReview && <Text label={`Technical review, ${d.idea.technicalReview.byName}`}>{d.idea.technicalReview.note}</Text>}
            <Facts rows={[['Sponsor', name(c.sponsorUid)], ['Project manager', name(c.managerUid)], ['From', c.start], ['To', c.finish], ['Money from', c.funding], ['Runs in', METHODS[(c.method || suggestMethod(d.idea.kind, d.size)) as Method].label]]} />
        </Section>
    );
}
type Tab = 'why' | 'cost' | 'people' | 'options' | 'technical';
function CaseForm({ r, d, onClose }: { r: Ref; d: Detail; onClose: (done?: string) => void }) {
    const [c, setC] = useState<Case>(d.case!), [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(d.case!.costs.map((x) => [x.code, String(x.amount)]))), [tab, setTab] = useState<Tab>('why'), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const put = (p: Partial<Case>) => setC({ ...c, ...p }), study = d.budget?.study ?? 0, costs = r.rules.scope.filter((s) => s.active && Number(amounts[s.code]) > 0).map((s) => ({ code: s.code, amount: Number(amounts[s.code]), note: '' })), works = costs.reduce((s, x) => s + x.amount, 0);
    // The recommended option costs what the scope costs, so nobody types it twice.
    const now: Case = { ...c, costs, options: c.options.map((o, i) => (i === c.chosen ? { ...o, capex: works } : o)) }, b = caseBudget(now, study), size = sizeOf(b.total || d.idea.estimate, d.idea.risks, r.rules), gaps = caseGaps(now, size);
    const save = async () => { setBusy(true); setProblem(''); try { await call('case', { id: d.idea.id, case: now }); onClose('Business case saved.'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    const opt = (i: number, p: Partial<Option>) => put({ options: c.options.map((o, k) => (k === i ? { ...o, ...p } : o)) }), money2 = (v: number) => (v ? String(v) : '');
    const tabs = [{ value: 'why' as Tab, label: 'Need' }, { value: 'cost' as Tab, label: 'Scope and cost' }, ...(size !== 'small' ? [{ value: 'options' as Tab, label: 'Options' }] : []), ...(size === 'large' ? [{ value: 'technical' as Tab, label: 'Technical' }] : []), { value: 'people' as Tab, label: 'People and time' }];
    const people = (label: string, key: 'sponsorUid' | 'managerUid') => <SelectField label={label} value={c[key]} onChange={(e) => put({ [key]: e.target.value })}><option value=''>Choose</option>{r.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</SelectField>;
    return (
        <Screen title='Business case' eyebrow={d.idea.id} subtitle={`${SIZE_LABEL[size]} project, ${money(b.total, d.currency)}`} onBack={() => onClose()} actions={<Button busy={busy} onClick={() => void save()}>Save</Button>} toolbar={<Segmented label='Parts of the case' value={tab} onChange={setTab} options={tabs} />}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            {tab === 'why' && <Section title='Why'>
                <TextArea label='The need *' rows={3} value={c.need} maxLength={4000} onChange={(e) => put({ need: e.target.value })} /><TextArea label='The solution *' rows={3} value={c.solution} maxLength={4000} onChange={(e) => put({ solution: e.target.value })} />
                <TextArea label='Not included' rows={2} value={c.outOfScope} maxLength={2000} onChange={(e) => put({ outOfScope: e.target.value })} /><TextArea label='Main risks and what we do about them *' rows={3} value={c.risks} maxLength={4000} onChange={(e) => put({ risks: e.target.value })} />
                <p className='pt-2 text-sm font-semibold text-ink'>Benefits</p>
                {c.benefits.map((x, i) => <div key={i} className='space-y-2 rounded-xl border border-line p-3'><div className='flex items-end gap-2'><Field className='flex-1' label='What improves *' value={x.description} maxLength={400} onChange={(e) => put({ benefits: c.benefits.map((y, k) => (k === i ? { ...y, description: e.target.value } : y)) })} /><button type='button' aria-label={`Remove benefit ${i + 1}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => put({ benefits: c.benefits.filter((_, k) => k !== i) })}><Trash2 className='h-4 w-4' /></button></div>
                    <div className='grid grid-cols-2 gap-2 sm:grid-cols-3'><Field label='Target' inputMode='decimal' value={x.target === null ? '' : String(x.target)} onChange={(e) => put({ benefits: c.benefits.map((y, k) => (k === i ? { ...y, target: num(e.target.value) as unknown as number } : y)) })} /><Field label='Unit' value={x.unit} maxLength={20} onChange={(e) => put({ benefits: c.benefits.map((y, k) => (k === i ? { ...y, unit: e.target.value } : y)) })} /><Field className='col-span-2 sm:col-span-1' label='By' type='date' value={x.dueDate} onChange={(e) => put({ benefits: c.benefits.map((y, k) => (k === i ? { ...y, dueDate: e.target.value } : y)) })} /></div></div>)}
                {c.benefits.length < 20 && <Button variant='secondary' onClick={() => put({ benefits: [...c.benefits, { code: '', description: '', measure: '', target: null, unit: '', dueDate: '' }] })}><Plus className='h-4 w-4' /> Benefit</Button>}
            </Section>}
            {tab === 'cost' && <>
                {GROUPS.map((g) => <Section key={g} title={g}>{r.rules.scope.filter((s) => s.active && s.group === g).map((s) => <div key={s.code} className='grid grid-cols-[1fr_9rem] items-center gap-3'><label htmlFor={`c-${s.code}`} className='text-sm text-ink'>{s.label}</label><Field id={`c-${s.code}`} label={s.label} hideLabel inputMode='decimal' placeholder='0' value={amounts[s.code] ?? ''} onChange={(e) => setAmounts({ ...amounts, [s.code]: num(e.target.value) })} /></div>)}</Section>)}
                <Section title='Total'><Field label='Contingency, % *' inputMode='decimal' value={String(c.contingencyPct)} onChange={(e) => put({ contingencyPct: Math.min(50, Number(num(e.target.value)) || 0) })} /><Facts rows={[['Scope', money(b.works, d.currency)], ...(study ? [['Spent before approval', money(study, d.currency)] as [string, ReactNode]] : []), ['Contingency', money(b.contingency, d.currency)], ['Budget to approve', <b key='t'>{money(b.total, d.currency)}</b>]]} /></Section>
            </>}
            {tab === 'options' && <Section title='Options'>
                {c.options.map((o, i) => { const w = weigh(i === c.chosen ? { ...o, capex: works } : o, r.discountRatePct); return <div key={i} className={`space-y-2 rounded-xl border p-3 ${i === c.chosen ? 'border-brand' : 'border-line'}`}>
                    <div className='flex items-end gap-2'><Field className='flex-1' label={`Option ${i + 1} *`} value={o.name} maxLength={80} onChange={(e) => opt(i, { name: e.target.value })} /><button type='button' aria-label={`Remove option ${i + 1}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => put({ options: c.options.filter((_, k) => k !== i), chosen: c.chosen === i ? -1 : c.chosen > i ? c.chosen - 1 : c.chosen })}><Trash2 className='h-4 w-4' /></button></div>
                    <div className='grid grid-cols-2 gap-2'><Field label='Investment' inputMode='decimal' disabled={i === c.chosen} value={i === c.chosen ? String(works) : money2(o.capex)} placeholder='0' onChange={(e) => opt(i, { capex: Number(num(e.target.value)) || 0 })} /><Field label='Years of use *' inputMode='numeric' value={money2(o.lifeYears)} onChange={(e) => opt(i, { lifeYears: Number(num(e.target.value)) || 0 })} /><Field label='Cost a year' inputMode='decimal' value={money2(o.annualCost)} placeholder='0' onChange={(e) => opt(i, { annualCost: Number(num(e.target.value)) || 0 })} /><Field label='Benefit a year' inputMode='decimal' value={money2(o.annualBenefit)} placeholder='0' onChange={(e) => opt(i, { annualBenefit: Number(num(e.target.value)) || 0 })} /></div>
                    {o.lifeYears > 0 && <p className='text-xs text-soft'>Whole-life cost {money(w.cost)}. Net value {money(w.npv)}{w.payback ? `. Paid back in ${w.payback} years` : ''}. Discounted at {r.discountRatePct}% a year.</p>}
                    <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>Recommended</span><Toggle label={`Recommend option ${i + 1}`} checked={i === c.chosen} onChange={(on) => put({ chosen: on ? i : -1 })} /></div></div>; })}
                {c.options.length < 6 && <Button variant='secondary' onClick={() => put({ options: [...c.options, { name: c.options.length ? '' : 'Continue as today', capex: 0, annualCost: 0, annualBenefit: 0, lifeYears: c.options[0]?.lifeYears ?? 10, note: '' }] })}><Plus className='h-4 w-4' /> Option</Button>}
                <TextArea label='Why the recommended option? *' rows={3} value={c.optionReason} maxLength={2000} onChange={(e) => put({ optionReason: e.target.value })} />
            </Section>}
            {tab === 'technical' && <Section title='Technical assessment'>
                {TECH_FIELDS.map(([k, l]) => <TextArea key={k} label={`${l} *`} rows={2} value={c.technical[k]} maxLength={2000} onChange={(e) => put({ technical: { ...c.technical, [k]: e.target.value } })} />)}
                <SelectField label='Is it feasible? *' value={c.technical.feasible} onChange={(e) => put({ technical: { ...c.technical, feasible: e.target.value as Case['technical']['feasible'] } })}><option value=''>Choose</option><option value='yes'>Yes</option><option value='conditions'>Yes, on conditions</option></SelectField>
                {c.technical.feasible === 'conditions' && <TextArea label='The conditions *' rows={2} value={c.technical.conditions} maxLength={1000} onChange={(e) => put({ technical: { ...c.technical, conditions: e.target.value } })} />}
            </Section>}
            {tab === 'people' && <Section title='People and time'>
                <div className='grid gap-3 sm:grid-cols-2'>{people('Sponsor *', 'sponsorUid')}{people('Project manager *', 'managerUid')}</div>
                <div className='grid grid-cols-2 gap-3'><Field label='Start *' type='date' min={todayIso()} value={c.start} onChange={(e) => put({ start: e.target.value })} /><Field label='Finish *' type='date' min={c.start || todayIso()} value={c.finish} onChange={(e) => put({ finish: e.target.value })} /></div>
                <Field label='Where does the money come from? *' value={c.funding} maxLength={200} onChange={(e) => put({ funding: e.target.value })} />
                <TextArea label={`Who runs and maintains it afterwards?${size === 'small' ? '' : ' *'}`} rows={2} value={c.afterwards} maxLength={2000} onChange={(e) => put({ afterwards: e.target.value })} />
            </Section>}
            {tab === 'people' && <Section title='How it is run'><MethodPick value={(c.method || suggestMethod(d.idea.kind, size)) as Method} suggested={suggestMethod(d.idea.kind, size)} onChange={(method) => put({ method })} /></Section>}
            {gaps.length > 0 && <Section title='Still needed'><ul className='list-disc pl-5 text-sm text-soft'>{gaps.map((g) => <li key={g}>{g}</li>)}</ul></Section>}
        </Screen>
    );
}

// ----- The study before approval -----

function StudyForm({ r, d, onClose }: { r: Ref; d: Detail; onClose: (done?: string) => void }) {
    const [lines, setLines] = useState<PlanLine[]>([blankLine('service')]), [note, setNote] = useState(''), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), sum = lines.reduce((s, l) => s + (Number(l.budget) || 0), 0);
    const save = async () => { setBusy(true); setProblem(''); try { await call('study', { id: d.idea.id, action: 'request', lines: linesOut(lines), note, confirm: sure }); onClose('The study budget waits for approval.'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    return (
        <Screen title='Study budget' eyebrow={d.idea.id} onBack={() => onClose()} actions={<Button busy={busy} disabled={!sure || note.trim().length < 10 || !lines.length || sum > r.rules.studyCap || lines.some((l) => lineGaps(l).length > 0)} onClick={() => void save()}>Send for approval</Button>}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Section title='Why'><TextArea label='What must the study answer? *' rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} /></Section>
            <ItemsPlanner nodeId={d.idea.nodeId} lines={lines} onChange={setLines} kinds={['service']} limit={r.rules.studyCap} />
            <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='The study is needed' checked={sure} onChange={setSure} /><span>We need this study to decide on the project.</span></div>
        </Screen>
    );
}
function Study({ d, id, onDone }: { d: Detail; id: string; onDone: (m: string) => void }) {
    const s = d.idea.study!, confirm = useConfirm();
    return (
        <Section title={`Study budget, ${money(s.amount, d.currency)}`} right={<Badge tone={s.status === 'approved' ? 'brand' : s.status === 'returned' ? 'danger' : 'warn'}>{s.status === 'approved' ? 'Approved' : s.status === 'returned' ? 'Returned' : 'Waits for approval'}</Badge>}>
            <p className='text-sm text-soft'>{s.status === 'returned' ? s.returnReason : s.why}</p>
            <ul className='text-sm text-ink'>{s.lines.map((l, i) => <li key={i} className='flex justify-between gap-3 py-1'><span>{l.requirement}</span><span className='text-soft'>{money(l.budget)}</span></li>)}</ul>
            {s.status === 'approval' && <Steps list={s.steps} />}
            {d.studyTurn && <div className='flex gap-2'><Button className='flex-1' onClick={() => confirm.ask({ title: 'Approve the study budget', message: s.why, confirmLabel: 'Approve', acknowledge: 'I checked the study and its budget.' }, async () => { await call('study', { id, action: 'approve', confirm: true }); onDone('Approved.'); })}>Approve</Button><Button variant='secondary' onClick={() => confirm.ask({ title: 'Return', message: s.why, confirmLabel: 'Return', reason: { label: 'What must change?', minLength: 10, placeholder: '' } }, async (note) => { await call('study', { id, action: 'return', note }); onDone('Returned.'); })}>Return</Button></div>}
            {s.problem && <><Alert tone='warn'>{s.problem}</Alert><Button variant='secondary' onClick={() => void call<{ problem: string }>('study/raise', { id }).then((x) => onDone(x.problem || 'Sent to Procurement.')).catch((e) => onDone(messageOf(e)))}>Send to Procurement again</Button></>}
            {d.bought && d.bought.requirements.length > 0 && <PurchasesView b={d.bought} currency={d.currency} />}
            {confirm.sheet}
        </Section>
    );
}
