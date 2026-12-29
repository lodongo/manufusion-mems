import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Building2, Check, ChevronRight, Download, Factory, Leaf, MonitorSmartphone, Package, Plus, ShieldCheck, Trash2, TrendingUp, Wrench } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, Field, SearchField, SelectField, TextArea } from '../../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { Screen, Segmented, messageOf, useConfirm } from '../../components/screen';
import { buildXlsx, downloadBlob, type Cell } from '../../lib/xlsx';
import { scoreInk } from '../../shared/score';
import { Facts, Section, todayIso } from '../PoExtras';
import { money, useProjectMoney } from './moneyView';
import { money as exact } from '../PoExtras';
import { CostCenterPicker } from '../astProjects/Pickers';
import type { HNode } from '../astProjects/types';
import { METHODS, PROJECT_KINDS, kindOf, suggestMethod } from '../../shared/projectMethod';
import type { Cost, FinanceRules } from '../../shared/projectFinance';
import { callBackend as post } from '../../lib/backend';
import { AssetPick, CoreForm, PeopleTurn, PeopleView, TeamPick, TeamPlan, type People } from './PeopleSteps';
import { CaseForm, CaseView } from './CaseEditor';
import { Needs, Proposals, useLists } from './Items';
import { RequestFiles } from './Files';
import SetupHub from './SetupHub';
import Opportunity from './Opportunity';
import { changeText, readNeedItems, roughOf, type ItemChange, type NeedRow, type ProposalRow, type QuoteRule } from '../../shared/projectItems';
import type { Room } from './MoneyPlan';
import { useProjectHistory, type HistoryItem } from './ProjectHistory';
import { ItemsPlanner, PurchasesView, blankLine, lineGaps, linesOut, type Bought, type PlanLine } from '../InvestmentBuying';
import { FULL_RISKS, GROUPS, IDEA_STATUS, RISKS, SIZE_LABEL, SIZE_NOTE, STEPS, TECH_FIELDS, caseBudget, caseGaps, ideaGaps, sizeOf, weigh, type Case, type CaseBudget, type Criterion, type IdeaRules, type IdeaStatus, type Option, type Size } from '../../shared/projectIdeas';

// A project from idea to approved budget. One page shows where it stands, what waits, and only the step that is yours.

const API = '/api/org/prj/ideas', BASE = 'organization_home/prj_ideas';
const call = <T,>(path: string, body: Record<string, unknown> = {}) => callBackend<T>(`${API}/${path}`, body);
export interface Ref { rules: IdeaRules; version: number; byName: string; at: string; settingsHistory?: HistoryItem[]; currency: string; thisYear: number; myUid: string; testMode: boolean; discountRatePct: number; can: { setup: boolean; committee: boolean; lead?: boolean }; nodes: HNode[]; users: Array<{ id: string; name: string }>; finance: FinanceRules; units: Array<{ code: string; name: string; units: Array<{ code: string; label: string; symbol: string }> }>; levels: Array<{ id: string; name: string; level: string }>; positions: Array<{ code: string; title: string }> }
interface Row { id: string; title: string; status: IdeaStatus; statusLabel: string; size: Size; unit: string; estimate: number; currency: string; year: number; score: number | null; scores: number; byName: string; createdAt: string; updatedAt: string; owner: string; projectId: string; assets: boolean; risks: string[]; test: boolean; mine: boolean; turn: boolean; /** Who or what it waits for. */ waits: string }
type Turn = 'head' | 'score' | 'chair' | 'lead' | 'core' | 'certify' | 'plan' | 'pick' | 'answer' | 'judge' | 'case' | 'technical' | 'finance' | 'approve' | null;
interface Step { level: string; positionTitle: string; status: string; byName: string; at: string }
interface Approval { amount: number; steps: Step[]; finance: { byName: string; note: string; /** Older reviews named a budget line. */ line?: string; at?: string } }
export interface Detail {
    idea: { id: string; title: string; status: IdeaStatus; nodeId: string; nodeCode: string; nodeName: string; problem: string; proposal: string; benefit: string; estimate: number; year: number; risks: string[]; assets: boolean; kind?: string; replaces?: string[]; needItems?: NeedRow[]; proposals?: ProposalRow[]; changed?: { from: number; to: number; after: string[] } | null; returned?: { byName: string } | null; sponsor?: { uid: string; name: string }; early?: { status: string; amount: number; ref: string; why: string; requirementId?: string; problem?: string } | null; createdBy?: string; itemLog?: Array<ItemChange & { at: string; byName: string }>; createdByName: string; returnReason?: string; projectId?: string; quorum?: number; scoreCount: number; scores: Array<{ name: string; at: string; marks: Record<string, number>; note: string; pct: number }>;
        head?: { title: string; byName?: string; note?: string }; owner?: { uid: string; name: string }; chair?: { byName: string; score: number; note: string }; technicalReview?: { byName: string; note: string } | null; approval?: Approval | null; pastApprovals?: Array<Approval & { archivedAt: string; archivedByName: string; reason: string }>; revision?: { target: string; reason: string; caseNeedsSave: boolean } | null;
        study?: { status: string; amount: number; why: string; requirementId?: string; problem?: string; returnReason?: string; steps: Step[]; lines: Array<{ requirement: string; budget: number }> }; history: Array<{ at: string; byName: string; action: string; note: string; override?: boolean }> };
    fund: { mine: boolean; why: string; ask: string }; score: number | null; criteria: Criterion[]; myScore: Record<string, number>; case: Case | null; people: People | null; quotes: Array<{ id: string; status: string }>; cost: Cost | null; room: Room | null; budget: CaseBudget | null; gaps: string[]; size: Size; options: Array<{ cost: number; npv: number; payback: number | null }>; turn: Turn; override: boolean; why: string; studyTurn: boolean; bought: Bought | null; can: { edit: boolean; withdraw: boolean; cancel: boolean; study: boolean; reappoint: boolean; sponsor: boolean; revisit: { committee: boolean; people: boolean; settings: boolean }; reviseScore: boolean }; currency: string; test: boolean; quoteRule: QuoteRule | null;
}
const Status = ({ s }: { s: IdeaStatus }) => <Badge tone={IDEA_STATUS[s]?.[1] ?? 'muted'}>{IDEA_STATUS[s]?.[0] ?? s}</Badge>;
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString() : '');
const num = (v: string) => v.replace(/[^\d.]/g, '');

export default function Ideas({ id }: { id?: string }) {
    const ref = useLoad(() => call<Ref>('reference'), []);
    if (ref.error) return <Screen title='Project ideas'><Alert tone='error'>{ref.error}</Alert></Screen>;
    if (!ref.data) return <Spinner />;
    if (id === 'quotes') return <SetupHub part='quotes' onBack={() => navigate(BASE)} />;
    if (id === 'new') return <IdeaForm r={ref.data} />;
    return id ? <IdeaPage key={id} id={id} r={ref.data} /> : <List r={ref.data} />;
}

// ----- The list -----

type View = 'turn' | 'open' | 'done' | 'mine';
function List({ r }: { r: Ref }) {
    const { data, error, loading } = useLoad(() => call<{ ideas: Row[] }>('list'), []), [view, setView] = useState<View | ''>(''), seen = useProjectMoney(data?.ideas[0]?.currency ?? '');
    const all = data?.ideas ?? [], done = ['approved', 'rejected', 'cancelled'], by: Record<View, Row[]> = { turn: all.filter((x) => x.turn), open: all.filter((x) => !done.includes(x.status) && x.status !== 'draft').sort((a, b) => (b.score ?? -1) - (a.score ?? -1)), done: all.filter((x) => done.includes(x.status)), mine: all.filter((x) => x.mine) };
    const shown = view || (by.turn.length ? 'turn' : 'open');
    return (
        <Screen title='Project ideas' actions={<div className='flex gap-2'>{seen.button}{r.can.lead && <Button variant='secondary' onClick={() => navigate(`${BASE}/quotes`)}>Quote rules</Button>}<Button onClick={() => navigate(`${BASE}/new`)}><Plus className='h-4 w-4' /> New idea</Button></div>}
            toolbar={<Segmented label='Ideas shown' value={shown} onChange={setView} options={[{ value: 'turn', label: 'Waits for me', count: by.turn.length }, { value: 'open', label: 'In progress', count: by.open.length }, { value: 'mine', label: 'Mine', count: by.mine.length }, { value: 'done', label: 'Decided', count: by.done.length }]} />}>
            {error ? <Alert tone='error'>{error}</Alert> : loading && !data ? <Spinner /> : <IdeaRows key={shown} rows={by[shown]} pass={r.rules.passMark} empty={shown === 'turn' ? 'Nothing waits for you.' : 'No idea here yet.'} />}
        </Screen>
    );
}

type Order = 'new' | 'score' | 'cost' | 'name';
const ORDER: Record<Order, [string, (a: Row, b: Row) => number]> = { new: ['Latest change', (a, b) => b.updatedAt.localeCompare(a.updatedAt)], score: ['Highest score', (a, b) => (b.score ?? -1) - (a.score ?? -1)], cost: ['Highest cost', (a, b) => b.estimate - a.estimate], name: ['Name', (a, b) => a.title.localeCompare(b.title)] };
/** Each idea with what a decision needs: where it stands, who has it, what it costs and how it scored. */
function IdeaRows({ rows, pass, empty }: { rows: Row[]; pass: number; empty: string }) {
    const [find, setFind] = useState(''), [order, setOrder] = useState<Order>('new'), [more, setMore] = useState(50), word = find.trim().toLowerCase(), risksOf = (x: Row) => x.risks.map((k) => RISKS[k as keyof typeof RISKS] ?? k).join(', ');
    const list = rows.filter((x) => !word || [x.id, x.title, x.statusLabel, x.unit, x.byName, x.owner, x.projectId, String(x.year), SIZE_LABEL[x.size]].join(' ').toLowerCase().includes(word)).sort(ORDER[order][1]), stage = (s: IdeaStatus) => STEPS.findIndex((x) => x.at.includes(s));
    const excel = () => downloadBlob(buildXlsx('Project ideas', ['Number', 'Idea', 'Stands at', 'Waits for', 'Score %', 'Cost', 'Currency', 'Size', 'Cost center', 'Year', 'Raised by', 'Raised on', 'Project manager', 'Risks', 'Project'], list.map((x): Cell[] => [x.id, x.title, x.statusLabel, x.waits, x.score, x.estimate, x.currency, SIZE_LABEL[x.size] ?? '', x.unit, x.year, x.byName, x.createdAt.slice(0, 10), x.owner, risksOf(x), x.projectId])), 'MEMS_project_ideas.xlsx');
    if (!rows.length) return <p className='rounded-xl border border-line p-4 text-sm text-soft'>{empty}</p>;
    return <div className='space-y-2'>
        <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><SearchField label='Search an idea' placeholder='Name, number, person or cost center' value={find} onChange={(e) => { setFind(e.target.value); setMore(50); }} /></div><button type='button' aria-label='Download Excel' disabled={!list.length} onClick={excel} className='flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line text-soft active:bg-panel disabled:opacity-50'><Download aria-hidden className='h-5 w-5' /></button></div>
        {rows.length > 1 && <Segmented label='Order' value={order} onChange={setOrder} options={(Object.keys(ORDER) as Order[]).map((k) => ({ value: k, label: ORDER[k][0] }))} />}
        {list.length ? <ul className='divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel'>{list.slice(0, more).map((x) => { const at = stage(x.status); return <li key={x.id}><button type='button' onClick={() => navigate(`${BASE}/${x.id}`)} className='flex w-full items-center gap-2 px-3 py-3 text-left active:bg-page'><span className='min-w-0 flex-1 space-y-1.5'>
            <span className='flex flex-wrap items-center gap-x-2 gap-y-1'><span className='min-w-0 break-words text-sm font-semibold text-ink'>{x.title}</span><Status s={x.status} />{x.test && <Badge>Test</Badge>}{x.turn && <Badge tone='warn'>Your turn</Badge>}</span>
            <span className='block break-words text-xs text-soft'>{[x.projectId || x.id, x.unit, String(x.year)].filter(Boolean).join(', ')}</span>
            {at >= 0 && <span className='flex gap-0.5' role='img' aria-label={`Step ${at + 1} of ${STEPS.length}: ${STEPS[at].label}`}>{STEPS.map((s, i) => <span key={s.label} className={`h-1.5 flex-1 rounded-full ${i <= at ? 'bg-brand' : 'bg-line'}`} />)}</span>}
            <span className='flex flex-wrap justify-between gap-x-3 text-xs text-soft'><span className='font-semibold tabular-nums text-ink'>{x.estimate ? money(x.estimate, x.currency) : 'Cost not known'}</span><span>{SIZE_LABEL[x.size] ?? ''} project</span>{x.score !== null && <span className='font-semibold tabular-nums' style={{ color: scoreInk(x.score >= pass ? 50 + ((x.score - pass) / Math.max(1, 100 - pass)) * 50 : (x.score / Math.max(1, pass)) * 50) }}>Score {x.score}%</span>}</span>
            <span className='block break-words text-xs text-soft'>{[`Raised by ${x.byName}, ${day(x.createdAt)}`, x.owner ? `project manager ${x.owner}` : ''].filter(Boolean).join('; ')}</span>
            {x.waits && <span className='block break-words text-xs text-ink'>{x.waits}</span>}</span><ChevronRight aria-hidden className='h-5 w-5 shrink-0 text-muted' /></button></li>; })}</ul> : <p className='rounded-xl border border-line p-4 text-sm text-soft'>Nothing found.</p>}
        {list.length > more && <button type='button' onClick={() => setMore(more + 50)} className='min-h-11 w-full rounded-xl border border-line text-sm font-semibold text-ink'>Show more ({list.length - more})</button>}
    </div>;
}

// ----- The idea -----

const KIND_ICON: Record<string, typeof Check> = { equipment: Factory, replace: Wrench, building: Building2, safety: ShieldCheck, digital: MonitorSmartphone, product: Package, energy: Leaf, improve: TrendingUp };
type Step4 = 0 | 1 | 2 | 3;
const STEP_TITLES = ['What kind of project is it?', 'Needs and proposals', 'Where and when', 'Look it over'];
/** Four short steps. Choosing a kind fills in what is usual, and the last step shows the way ahead. */
function IdeaForm({ r, d, onClose }: { r: Ref; d?: Detail['idea']; onClose?: (done?: string) => void }) {
    const [f, setF] = useState({ kind: d?.kind ?? '', title: d?.title ?? '', nodeId: d?.nodeId ?? '', needItems: readNeedItems(d?.needItems), proposals: d?.proposals ?? [] as ProposalRow[], year: String(d?.year ?? r.thisYear), risks: d?.risks ?? [], assets: d?.assets ?? false, replaces: d?.replaces ?? [] as string[] }), [step, setStep] = useState<Step4>(d ? 1 : 0);
    const [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [tried, setTried] = useState(false), loaded = useLists(), rough = roughOf(f.proposals), all = ideaGaps(f, r.thisYear), size = rough ? sizeOf(rough, f.risks, r.rules) : null, kind = kindOf(f.kind), only = (re: RegExp) => all.filter((g) => re.test(g)), gaps = [[], all.filter((g) => !/cost center|Choose the year|replaced/.test(g)), only(/cost center|Choose the year|replaced/), all][step], body = useRef<HTMLDivElement>(null);
    const go = (n: Step4) => { setTried(false); setStep(n); body.current?.scrollIntoView({ block: 'start' }); }, next = () => { setTried(true); if (!gaps.length) go(Math.min(3, step + 1) as Step4); }, put = (p: Partial<typeof f>) => setF({ ...f, ...p });
    const save = async () => {
        setTried(true); if (all.length) return;
        setBusy(true); setProblem('');
        try { const x = await call<{ id: string }>('save', { id: d?.id ?? '', idea: { ...f, year: Number(f.year) } }); if (onClose) onClose('Saved.'); else navigate(`${BASE}/${x.id}`); } catch (e) { setProblem(messageOf(e)); setBusy(false); }
    };
    const assets = useLoad(() => (f.nodeId && step === 2 && f.kind === 'replace' ? post<{ assets: Array<{ tag: string; name: string; place: string }> }>('/api/org/prj/finance/assets', { nodeId: f.nodeId }) : Promise.resolve({ assets: [] })), [f.nodeId, step, f.kind]);
    // A need about people, law or the environment also marks what is at stake. It can be changed on the next page.
    const STAKE: Record<string, string> = { safety: 'safety', duty: 'legal', environment: 'environment', quality: 'product' }, needs = (needItems: NeedRow[]) => put({ needItems, risks: Array.from(new Set([...f.risks, ...needItems.filter((n) => !f.needItems.some((x) => x.id === n.id)).map((n) => STAKE[n.aspect]).filter(Boolean)])) });
    return (
        <Screen title={d ? 'Change the idea' : 'New idea'} subtitle={STEP_TITLES[step]} onBack={() => (step > (d ? 1 : 0) ? go((step - 1) as Step4) : onClose ? onClose() : navigate(BASE))} actions={step === 3 ? <Button busy={busy} onClick={() => void save()}>Save</Button> : step > 0 ? <Button onClick={next}>Next</Button> : undefined}
            toolbar={<div className='flex gap-1' role='img' aria-label={`Step ${step + 1} of 4`}>{[0, 1, 2, 3].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-brand' : 'bg-line'}`} />)}</div>}>
            <div ref={body} />
            {problem && <Alert tone='error'>{problem}</Alert>}
            {tried && gaps.length > 0 && <Alert tone='warn'><ul className='list-disc pl-4'>{gaps.map((g) => <li key={g}>{g}</li>)}</ul></Alert>}
            {step === 0 && <div role='radiogroup' aria-label='Kind of project' className='grid grid-cols-2 gap-2 sm:grid-cols-4'>{PROJECT_KINDS.map((k) => { const Icon = KIND_ICON[k.code] ?? Factory; return <button key={k.code} type='button' role='radio' aria-checked={f.kind === k.code} onClick={() => { setF({ ...f, kind: k.code, assets: k.assets, risks: Array.from(new Set([...f.risks.filter((x) => !(kind?.risks ?? []).includes(x)), ...k.risks])) }); go(1); }} className={`flex min-h-32 flex-col items-start gap-2 rounded-2xl border bg-panel p-3 text-left active:border-brand ${f.kind === k.code ? 'border-brand' : 'border-line'}`}><span className='flex h-11 w-11 items-center justify-center rounded-xl bg-brand/10 text-brand'><Icon className='h-5 w-5' /></span><span><span className='block text-sm font-semibold text-ink'>{k.label}</span><span className='block text-xs text-soft'>{k.text}</span></span></button>; })}</div>}
            {step === 1 && loaded.error && <Alert tone='error'>{loaded.error}</Alert>}
            {step === 1 && !loaded.data && !loaded.error && <Spinner />}
            {step === 1 && loaded.data && <><Section title={kind?.label ?? 'The idea'} right={<Button variant='secondary' onClick={() => go(0)}>Kind</Button>}>
                <Field label='Name *' value={f.title} maxLength={120} onChange={(e) => put({ title: e.target.value })} />
            </Section>
            <Needs r={r} lists={loaded.data.lists} value={f.needItems} onChange={needs} />{f.needItems.length > 0 && <Opportunity r={r} value={f.needItems} title='Losses and gains' optional onChange={(needItems) => put({ needItems })} />}<Proposals r={r} lists={loaded.data.lists} value={f.proposals} onChange={(proposals) => put({ proposals })} /></>}
            {step === 2 && <>
                <Section title='Where and when'>
                    <CostCenterPicker nodes={r.nodes} value={f.nodeId} onChange={(nodeId) => put({ nodeId })} label='Cost center *' />
                    <div>
                        <SelectField label='Year *' value={f.year} onChange={(e) => put({ year: e.target.value })}>{Array.from({ length: 8 }, (_, i) => r.thisYear + i).map((y) => <option key={y}>{y}</option>)}</SelectField>
                    </div>
                    <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>It needs new assets, such as equipment</span><Toggle label='It needs new assets' checked={f.assets} onChange={(assets) => put({ assets })} /></div>
                </Section>
                {f.nodeId && (f.kind === 'replace' || f.replaces.length > 0) && <Section title='Which asset is replaced? *'>{assets.data ? <AssetPick assets={assets.data.assets} value={f.replaces} onChange={(replaces) => put({ replaces })} /> : <Spinner />}</Section>}
                <Section title='What is at stake?'><div className='flex flex-wrap gap-2'>{Object.entries(RISKS).map(([k, label]) => { const on = f.risks.includes(k); return <button key={k} type='button' role='checkbox' aria-checked={on} onClick={() => put({ risks: on ? f.risks.filter((x) => x !== k) : [...f.risks, k] })} className={`flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm ${on ? 'border-brand bg-brand/10 font-semibold text-ink' : 'border-line text-soft'}`}>{on && <Check className='h-4 w-4 text-brand' />}{label}</button>; })}</div></Section>
            </>}
            {step === 3 && <>
                <Section title={f.title || 'No name yet'} right={<Button variant='secondary' onClick={() => go(1)}>Change</Button>}>                    <Facts rows={[['Cost center', (() => { const n = r.nodes.find((x) => x.id === f.nodeId); return n ? `${n.code} ${n.name}` : ''; })()], ['Rough cost', rough ? `${money(rough, r.currency)}, estimate` : 'Not known yet'], ['Year', f.year], ['At stake', f.risks.map((k) => RISKS[k as keyof typeof RISKS]).join(', ') || 'Nothing named']]} /></Section>
                {loaded.data && <><Needs r={r} lists={loaded.data.lists} value={f.needItems} />{f.needItems.some((n) => n.opp?.length) && <Opportunity r={r} value={f.needItems} />}<Proposals r={r} lists={loaded.data.lists} value={f.proposals} /></>}
                {size && <Section title='The way ahead' right={<Badge tone='brand'>{SIZE_LABEL[size]} project</Badge>}><ol className='space-y-2'>{[['Department head', 'Confirms that it is needed'], ['Committee', `${r.rules.quorum} members score it`], ['People and settings', 'Manager, sponsor and team are named and accept'], ['Business case', SIZE_NOTE[size]], ['Budget', 'The project manager requests it from the yearly budget'], ['Active project', `Runs in ${METHODS[suggestMethod(f.kind, size)].label.toLowerCase()}`]].map(([t, x], i) => <li key={t} className='flex items-start gap-3'><span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-semibold text-ink'>{i + 1}</span><span className='text-sm'><span className='block font-semibold text-ink'>{t}</span><span className='block text-xs text-soft'>{x}</span></span></li>)}</ol>{f.risks.some((x) => FULL_RISKS.includes(x)) && <p className='text-xs text-soft'>Safety and legal matters always take the full path.</p>}</Section>}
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

function approvalHistory(a: Approval | null | undefined, label: string): HistoryItem[] {
    if (!a) return [];
    return [...(a.finance ? [{ action: `${label}: finance${a.finance.line ? `, budget line ${a.finance.line}` : ''}`, byName: a.finance.byName, at: a.finance.at, note: a.finance.note }] : []), ...(a.steps ?? []).map((s) => ({ action: `${label}: ${s.positionTitle} — ${s.status === 'approved' ? 'approved' : 'waiting'}`, byName: s.byName, at: s.at }))];
}

function IdeaPage({ id, r }: { id: string; r: Ref }) {
    const { data: d, error, loading, reload } = useLoad(() => call<Detail>('get', { id }), [id]), loaded = useLists(), confirm = useConfirm(), [mode, setMode] = useState<'' | 'edit' | 'case' | 'study' | 'core' | 'plan' | 'pick'>(''), [notice, setNotice] = useState(''), [editScore, setEditScore] = useState(false), seen = useProjectMoney(mode === 'case' || mode === 'edit' || mode === 'study' ? '' : d?.currency ?? '');
    useProjectHistory(d ? `${d.idea.id} · ${d.idea.title}` : '', d ? [...approvalHistory(d.idea.approval, 'Approval'), ...(d.idea.pastApprovals ?? []).slice().reverse().flatMap((a) => [{ action: 'Earlier approval returned for revision', byName: a.archivedByName, at: a.archivedAt, note: a.reason }, ...approvalHistory(a, 'Earlier approval')]), ...[...d.idea.history, ...(d.idea.itemLog ?? []).map((c) => ({ at: c.at, byName: c.byName, action: changeText(c), note: c.of }))].sort((a, b) => b.at.localeCompare(a.at))] : undefined);
    if (loading && !d) return <Spinner />;
    if (error || !d) return <Screen title='Project idea' onBack={() => navigate(BASE)}><Alert tone='error'>{error || 'Not found.'}</Alert></Screen>;
    const x = { ...d.idea, needItems: d.idea.needItems && readNeedItems(d.idea.needItems) }, done = (m: string) => { setMode(''); setNotice(m); reload(); };
    if (mode === 'edit') return <IdeaForm r={r} d={x} onClose={(m) => (m ? done(m) : setMode(''))} />;
    if (mode === 'case' && d.case) return <CaseForm r={r} d={d} onClose={(m) => (m ? done(m) : setMode(''))} />;
    const back2 = (m?: string) => (m ? done(m) : setMode(''));
    if (mode === 'core' && d.people) return <CoreForm r={r} d={d} onClose={back2} />;
    if (mode === 'plan' && d.people) return <TeamPlan r={r} d={d} onClose={back2} />;
    if (mode === 'pick' && d.people) return <TeamPick r={r} d={d} onClose={back2} />;
    if (mode === 'study') return <StudyForm r={r} d={d} onClose={(m) => (m ? done(m) : setMode(''))} />;
    const act = (action: string, body: Record<string, unknown> = {}) => call<{ funding?: boolean }>('act', { id, action, ...body });
    /** One decision: a reason where it is a refusal, a confirmation where it goes on. */
    const ask = (title: string, action: string, o: { reason?: string; confirm?: string; body?: Record<string, unknown>; done: string; message?: string; danger?: boolean; needed?: boolean }) => confirm.ask({ title, message: o.message ?? x.title, confirmLabel: title, acknowledge: o.confirm, ...(o.danger ? { tone: 'danger' as const } : {}), ...(o.reason ? { reason: { label: o.reason, minLength: o.needed === false ? 0 : 10, placeholder: '' } } : {}) }, async (note) => { await act(action, { ...o.body, note, confirm: true }); done(o.done); });
    const back = (action: string, who: string) => <Button variant='secondary' onClick={() => ask('Return', action, { reason: 'What must change?', done: `Returned to ${who}.` })}>Return</Button>, no = <Button variant='danger' onClick={() => ask('Reject', x.status === 'head_review' ? 'head_reject' : 'reject', { reason: 'Reason', done: 'Rejected.', danger: true })}>Reject</Button>;
    return (
        <Screen title={x.title} eyebrow={x.id} subtitle={`${x.nodeCode} ${x.nodeName}`} actions={seen.button} onBack={() => navigate(BASE)}>
            {notice && <Alert tone='success'>{notice}</Alert>}
            {x.returnReason && <Alert tone={['rejected', 'cancelled'].includes(x.status) ? 'error' : 'warn'}>{x.status === 'parked' ? 'Parked' : x.status === 'rejected' ? 'Rejected' : x.status === 'cancelled' ? 'Cancelled' : 'Returned'}: {x.returnReason}</Alert>}
            {x.changed && <Alert tone='warn'>The amount changed from {money(x.changed.from, d.currency)} to {money(x.changed.to, d.currency)} after {x.changed.after.join(', ')} approved.</Alert>}
            <Path status={x.status} />
            <div className='flex flex-wrap items-center gap-2'><Status s={x.status} /><Badge>{SIZE_LABEL[d.size] ?? ''} project</Badge>{d.score !== null && <Badge>Score {d.score}%</Badge>}{d.test && <Badge tone='warn'>Test</Badge>}{d.why && <span className='text-xs text-soft'>{d.why}</span>}</div>
            {d.override && <p className='text-xs text-soft'>You take this step alone because this is a test. It is recorded.</p>}
            {x.revision && (x.status === 'case' ? x.revision.caseNeedsSave : !['case_team', 'case_technical', 'case_finance', 'approval', 'funding'].includes(x.status)) && <Alert tone='info'>Returned to {x.revision.target}: {x.revision.reason}. {d.case ? 'Review and save the business case before sending it for review again.' : 'Complete the reopened step to continue.'}</Alert>}
            {Object.values(d.can.revisit ?? {}).some(Boolean) && <Section title='Return to edit'><div className='flex flex-wrap gap-2'>{(['committee', 'people', 'settings'] as const).filter((key) => d.can.revisit[key]).map((key) => <Button key={key} variant='secondary' onClick={() => ask(`Return to ${key}`, 'revisit', { body: { target: key }, reason: 'Reason for the change', confirm: 'The earlier step should be reopened.', message: 'The business case is kept. If it was sent or approved, it will need review and approval again. Older budget requests must be withdrawn and made again.', done: `Returned to ${key}.` })}>Edit {key}</Button>)}</div></Section>}

            {x.status === 'draft' && d.can.edit && <div className='flex flex-wrap gap-2'><Button className='flex-1' onClick={() => ask('Send', 'submit', { confirm: 'The idea is described as well as I can now.', message: 'It goes to the head of your department.', done: 'Sent to the department head.' })}>Send to department head</Button><Button variant='secondary' onClick={() => setMode('edit')}>Change</Button></div>}
            {d.turn === 'head' && <Turnbox title='Does your department need this?'><Button className='flex-1' onClick={() => ask('Confirm the need', 'head_confirm', { confirm: 'My department needs this.', reason: 'Note, optional', needed: false, done: 'The committee scores it next.' })}>Confirm the need</Button>{back('head_return', x.createdByName)}{no}</Turnbox>}
            {d.turn === 'score' && <Score d={d} onDone={() => done('Your score is saved.')} />}
            {d.turn === 'chair' && (x.status === 'parked' ? <Turnbox title='This idea is parked'><Button className='flex-1' onClick={() => ask('Back to the committee', 'reopen', { reason: 'Note, optional', needed: false, done: 'The committee scores it again.' })}>Back to the committee</Button>{no}</Turnbox> : <Chair r={r} d={d} onPark={() => ask('Park', 'park', { reason: 'Why does it wait?', done: 'Parked.' })} onPromote={(body, below) => ask('Promote', 'promote', { body, confirm: 'The committee promotes this idea.', reason: below ? 'The score is below the pass mark. Why does it go on?' : 'Note, optional', needed: below, done: x.revision?.target === 'committee' ? 'The committee confirmed the project. Continue with the next step.' : 'Promoted. The all projects manager names its project manager next.' })} no={no} />)}
            {d.can.reviseScore && (editScore ? <Score d={d} revise onDone={() => { setEditScore(false); done('Your score is updated.'); }} /> : <Button variant='secondary' onClick={() => setEditScore(true)}>Edit my committee score</Button>)}
            {d.turn !== 'judge' && <PeopleTurn r={r} d={d} done={done} onOpen={setMode} />}
            {d.turn === 'case' && <Turnbox title='Your business case'>
                {d.gaps.length > 0 ? <div className='w-full text-sm text-soft'><p>Still needed ({d.gaps.length}):</p><ul className='list-disc pl-5'>{d.gaps.slice(0, 5).map((g) => <li key={g}>{g}</li>)}</ul></div> : <p className='w-full text-sm text-soft'>{x.returned?.byName ? `Complete. It goes back to ${x.returned.byName}, who returned it.` : `Complete. Next: the ${d.people?.sponsorReview ? 'sponsor' : 'team'} evaluates it${d.size === 'large' ? ', then the technical review' : ''}, then finance and approval.`}</p>}
                <Button className='flex-1' variant={d.gaps.length ? 'primary' : 'secondary'} onClick={() => setMode('case')}>Write the case</Button>
                {!d.gaps.length && !x.revision?.caseNeedsSave && <Button className='flex-1' onClick={() => ask(x.returned?.byName ? 'Send back' : d.people?.sponsorReview ? 'Send to the sponsor' : 'Send to the team', 'submit_case', { confirm: 'The figures are complete and come from evidence I can show.', message: `${money(d.budget?.total, d.currency)} in total.`, done: x.returned?.byName ? `Sent back to ${x.returned.byName}.` : `The ${d.people?.sponsorReview ? 'sponsor' : 'team'} evaluates it now.` })}>{x.returned?.byName ? 'Send back' : d.people?.sponsorReview ? 'Send to the sponsor' : 'Send to the team'}</Button>}
                {d.can.study && r.rules.studyCap > 0 && <Button variant='secondary' onClick={() => setMode('study')}>Ask for a study budget</Button>}
                {!x.early && <Button variant='secondary' onClick={() => navigate(`organization_home/prj_budget/ask-early-${id}`)}>Ask for early work</Button>}
            </Turnbox>}
            {d.turn === 'technical' && <Turnbox title='Is it technically sound?'><Button className='flex-1' onClick={() => ask('Pass the review', 'technical_ok', { reason: 'Your conclusion', confirm: 'I checked the technical assessment.', done: 'Finance reviews it next.' })}>Pass</Button>{back('technical_return', x.owner?.name ?? '')}</Turnbox>}
            {d.turn === 'finance' && <Turnbox title='Finance review'><Button className='flex-1' onClick={() => ask('Pass the review', 'finance_ok', { reason: 'Your review: funding, capital or expense', confirm: 'I checked the costs, the funding and the accounting treatment.', done: 'It goes to the approvers.' })}>Pass</Button>{back('finance_return', x.owner?.name ?? '')}</Turnbox>}
            {d.turn === 'approve' && <Turnbox title={`Approve ${money(x.approval?.amount, d.currency)}?`}><Button className='flex-1' onClick={() => confirm.ask({ title: 'Approve the budget', message: `${x.title}, ${exact(x.approval?.amount, d.currency)}. The project manager requests its budget next.`, confirmLabel: 'Approve', acknowledge: 'I reviewed the business case and its budget.' }, async () => { const y = await act('approve', { confirm: true }); done(y.funding ? 'Approved. The project manager requests its budget next.' : 'Approved at your level.'); })}>Approve</Button>{back('return', x.owner?.name ?? '')}{no}</Turnbox>}
            {x.status === 'funding' && <Turnbox title='Approved. The budget is the last step'>{d.fund.why && <p className='w-full text-sm text-soft'>{d.fund.why}</p>}{d.fund.ask ? <Button className='flex-1' variant={d.fund.mine ? 'primary' : 'secondary'} onClick={() => navigate(`organization_home/prj_budget/${d.fund.ask}`)}>Open the request</Button> : d.fund.mine && <><p className='w-full text-sm text-soft'>Request all of {money(d.budget?.total, d.currency)}, or a percentage of it. The project opens once the request is approved.</p><Button className='flex-1' onClick={() => navigate(`organization_home/prj_budget/ask-allocation-${id}`)}>Request budget</Button></>}</Turnbox>}
            {x.status === 'approved' && x.projectId && <Turnbox title='This idea is an active project'><Button className='flex-1' onClick={() => void call('open-project', { id }).then(() => navigate(`organization_home/prj_projects/${x.projectId}`)).catch((e) => setNotice(messageOf(e)))}>Open {x.projectId}</Button></Turnbox>}

            {x.study && <Study d={d} id={id} onDone={done} />}
            {x.early && <Section title={`Early work, ${money(x.early.amount, d.currency)}`} right={<Badge tone='brand'>Approved</Badge>}><p className='text-sm text-soft'>{x.early.why}</p><Facts rows={[['Request', x.early.ref], ['Requirement', x.early.requirementId || x.early.problem || '']]} /></Section>}
            {d.case && d.budget && d.budget.works > 0 && <CaseView r={r} d={d} />}
            {d.turn === 'judge' && <PeopleTurn r={r} d={d} done={done} onOpen={setMode} />}
            <PeopleView r={r} d={d} done={done} />
            {x.needItems?.length && !(d.case && d.budget && d.budget.works > 0) && loaded.data ? <><Needs r={r} lists={loaded.data.lists} value={x.needItems} />{x.needItems.some((n) => n.opp?.length) && <Opportunity r={r} value={x.needItems} />}<Proposals r={r} lists={loaded.data.lists} value={x.proposals ?? []} /></> : null}
            <RequestFiles owner={id} />
            <Section title='The idea'>{!x.needItems?.length && <><Text label='Problem or need'>{x.problem}</Text><Text label='Proposal'>{x.proposal}</Text><Text label='What it brings'>{x.benefit}</Text></>}
                <Facts rows={[['Rough cost', money(x.estimate, d.currency)], ['Year', String(x.year)], ['New assets', x.assets ? 'Yes' : 'No'], ['At stake', x.risks.map((k) => RISKS[k as keyof typeof RISKS]).join(', ') || 'Nothing named'], ['Raised by', x.createdByName], ['Department head', x.head?.byName || x.head?.title || '']]} /></Section>
            {x.scores.length > 0 && <Section title={`Committee, ${d.score}%`}><ul className='divide-y divide-line'>{x.scores.map((s) => <li key={s.name + s.at} className='py-2 text-sm'><p className='flex justify-between gap-3 text-ink'><span>{s.name}</span><span className='font-semibold'>{s.pct}%</span></p>{s.note && <p className='text-soft'>{s.note}</p>}</li>)}</ul>{x.chair?.note && <Text label={`Promoted by ${x.chair.byName}`}>{x.chair.note}</Text>}</Section>}
            <div className='flex flex-wrap gap-2'>{d.can.withdraw && <Button variant='secondary' onClick={() => ask(x.status === 'draft' ? 'Cancel this draft' : 'Take it back', 'withdraw', { done: x.status === 'draft' ? 'Cancelled.' : 'It is a draft again.' })}>{x.status === 'draft' ? 'Cancel this draft' : 'Take it back'}</Button>}
                {['case_team', 'case_technical', 'case_finance'].includes(x.status) && x.owner?.uid === r.myUid && <Button variant='secondary' onClick={() => ask('Take it back', 'take_back', { done: 'You can change the case again.' })}>Take it back</Button>}
                {d.can.cancel && <Button variant='danger' onClick={() => ask('Cancel the idea', 'cancel', { reason: 'Reason', done: 'Cancelled.', danger: true })}>Cancel the idea</Button>}</div>
            {confirm.sheet}
        </Screen>
    );
}
const Turnbox = ({ title, children }: { title: string; children: ReactNode }) => <section className='space-y-3 rounded-2xl border-2 border-brand bg-panel p-3'><h2 className='text-sm font-semibold text-ink'>{title}</h2><div className='flex flex-wrap gap-2 [&>button]:min-w-fit [&>button]:whitespace-nowrap'>{children}</div></section>;
export const Steps = ({ list }: { list: Step[] }) => <ol className='divide-y divide-line'>{list.map((s) => <li key={s.level} className='flex items-center justify-between gap-3 py-2 text-sm'><span className='text-ink'>{s.positionTitle}</span><span className='text-right text-xs text-soft'>{s.status === 'approved' ? `${s.byName}, ${day(s.at)}` : 'Waiting'}</span></li>)}</ol>;

function Score({ d, onDone, revise = false }: { d: Detail; onDone: () => void; revise?: boolean }) {
    const [m, setM] = useState<Record<string, number>>(revise ? d.myScore : {}), [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const pct = Math.round(d.criteria.reduce((s, c) => s + ((m[c.code] ?? 0) / 5) * c.weight, 0)), ready = d.criteria.every((c) => m[c.code]) && sure;
    const save = async () => { setBusy(true); setProblem(''); try { await call('act', { id: d.idea.id, action: revise ? 'revise_score' : 'score', marks: m, confirm: sure }); onDone(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Turnbox title={`Score this idea (${d.idea.scoreCount} of ${d.idea.quorum ?? 2} given)`}>
            <div className='w-full space-y-3'>
                {problem && <Alert tone='error'>{problem}</Alert>}
                {d.criteria.map((c) => <div key={c.code} className='space-y-1'><p className='flex justify-between text-sm text-ink'><span>{c.label}</span><span className='text-muted'>{c.weight}%</span></p><div role='radiogroup' aria-label={c.label} className='grid grid-cols-5 gap-1'>{[1, 2, 3, 4, 5].map((n) => <button key={n} type='button' role='radio' aria-checked={m[c.code] === n} aria-label={`${c.label}: ${n}`} onClick={() => setM({ ...m, [c.code]: n })} className={`h-11 rounded-lg border text-sm font-semibold ${m[c.code] === n ? 'border-brand bg-brand text-onbrand' : 'border-line text-ink'}`}>{n}</button>)}</div></div>)}
                <p className='text-xs text-muted'>1 is weak, 5 is strong.</p>
                <div className='flex min-h-11 items-center gap-3 text-sm text-ink'><Toggle label='No personal interest' checked={sure} onChange={setSure} /><span>I have no personal interest in this idea.</span></div>
                <Button className='w-full' busy={busy} disabled={!ready} onClick={() => void save()}>Save my score, {pct}%</Button>
            </div>
        </Turnbox>
    );
}
function Chair({ r, d, onPromote, onPark, no }: { r: Ref; d: Detail; onPromote: (body: Record<string, unknown>, below: boolean) => void; onPark: () => void; no: ReactNode }) {
    const below = (d.score ?? 0) < r.rules.passMark;
    return <Turnbox title={`The committee gave ${d.score}% (pass mark ${r.rules.passMark}%)`}><Button className='flex-1' onClick={() => onPromote({}, below)}>Promote</Button><Button variant='secondary' onClick={onPark}>Park</Button>{no}</Turnbox>;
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
