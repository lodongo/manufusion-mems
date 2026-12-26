import { useState, type ReactNode } from 'react';
import { ArrowLeftRight, CalendarCheck, ChevronRight, Clock, Flame, FolderKanban, Landmark, Plus, Recycle, Split as SplitIcon, Target } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, Field, SelectField, TextArea } from '../../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { Screen, Segmented, messageOf } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import { Facts, Section, money } from '../PoExtras';
import { PROJECT_STATUSES } from '../../../backend/prjSpec';
import { ROOT, nodeView, type Budget as BudgetDoc, type BudgetRules, type Kind, type Level, type NodeView } from '../../shared/projectBudget';
import { Bars, Tile } from './Dashboards';
import BudgetAsk from './BudgetAsk';
import BudgetRequest from './BudgetRequest';

// Projects › Budget: the budget of a year from the organization down, the projects it pays for, and every request about it.

export const BUDGET = 'organization_home/prj_budget';
export const budgetCall = <T,>(path: string, body: Record<string, unknown> = {}) => callBackend<T>(`/api/org/prj/budget/${path}`, body);
export interface ProjectRow { id: string; name: string; phase: string; status: string; manager: string; nodeId: string; unit: string; currency: string; local: number; allocated: number; allYears: number; quarters: number[]; released: number; committed: number; spent: number; invoiced: number; paid: number; left: number; thisYearSpent: number; forecast: number; over: boolean; budget: number }
export interface RequestRow { id: string; kind: Kind; kindLabel: string; title: string; status: string; waits: string; amount: number; currency: string; fy: number; byName: string; createdAt: string; mine: boolean; turn: boolean; test: boolean }
export interface ToFund { id: string; name: string; unit: string; nodeId: string; currency: string; need: number; why: string; start: string; finish: string; asked: boolean }
export interface Home {
    fy: number; thisYear: number; quarter: number; label: string; years: Array<{ fy: number; label: string; set: boolean; closed: boolean }>; rules: BudgetRules; version: number; test: boolean; testMode: boolean; orgCurrency: string;
    budget: { currency: string; rates: Record<string, number>; closed: boolean; nodes: BudgetDoc['nodes'] } | null; levels: Level[]; level: string; view: Record<string, NodeView>; projects: ProjectRow[]; requests: RequestRow[]; toFund: ToFund[]; finance: Array<{ id: string; name: string; amount: number | null }>; rates: Array<{ currency: string; fixed: number; today: number }>;
    can: { manage: boolean; see: boolean; setup: boolean; assets: boolean }; open: Array<{ id: string; name: string; currency: string; funded: boolean; later: number; next: number }>; cases: Array<{ id: string; name: string; currency: string; nodeId: string; early: boolean }>;
}
export const KIND_ICON: Record<Kind, typeof Plus> = { total: Landmark, division: SplitIcon, allocation: Target, shift: ArrowLeftRight, early: Clock, unbudgeted: Flame, acquisition: FolderKanban, disposal: Recycle, close: CalendarCheck };
export const REQ_STATUS: Record<string, [string, 'brand' | 'warn' | 'danger' | 'muted']> = { open: ['Waits', 'warn'], returned: ['Returned', 'danger'], approved: ['Approved', 'brand'], rejected: ['Rejected', 'danger'], cancelled: ['Withdrawn', 'muted'] };
const short = (n: number) => (Math.abs(n) >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : Math.abs(n) >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n.toLocaleString(undefined, { maximumFractionDigits: 0 }));
const add = (l: number[]) => Math.round(l.reduce((s, x) => s + x, 0) * 100) / 100;

let kept: { fy: number; level: string; test: boolean } = { fy: 0, level: '', test: false };
type View = 'overview' | 'levels' | 'projects' | 'requests';
export default function Budget({ id }: { id?: string }) {
    const [pick, setPick] = useState(kept), [view, setView] = useState<View>('overview'), { data: h, error, loading, reload } = useLoad(() => budgetCall<Home>('home', pick), [pick.fy, pick.level, pick.test]);
    const go = (p: Partial<typeof kept>) => { kept = { ...pick, ...p }; setPick(kept); };
    if (id && !id.startsWith('ask')) return <BudgetRequest key={id} id={id} />;
    if (error) return <Screen title='Project budget'><Alert tone='error'>{error}</Alert></Screen>;
    if (!h) return <Spinner />;
    if (id) { const [, kind, ...rest] = id.split('-'); return <BudgetAsk key={id} h={h} kind={(kind || '') as Kind | ''} about={rest.join('-')} />; }
    const mine = h.requests.filter((r) => r.turn), cur = h.budget?.currency ?? h.orgCurrency, table = view === 'projects' || view === 'requests';
    const views: Array<{ value: View; label: string; count?: number }> = [{ value: 'overview', label: 'Overview' }, ...(h.can.see ? [{ value: 'levels' as const, label: 'Levels' }] : []), { value: 'projects', label: 'Projects', count: h.projects.length }, { value: 'requests', label: 'Requests', count: mine.length }];
    return (
        <Screen title='Project budget' bodyFlush={table} actions={<Button onClick={() => navigate(`${BUDGET}/ask`)}><Plus className='h-4 w-4' /> Ask</Button>}
            toolbar={<div className='space-y-2'><div className='flex gap-2'><SelectField label='Year' hideLabel className='min-w-0 flex-1' value={String(h.fy)} onChange={(e) => go({ fy: Number(e.target.value) })}>{h.years.map((y) => <option key={y.fy} value={y.fy}>{y.label}{y.closed ? ' closed' : y.set ? '' : ' not set'}</option>)}</SelectField>
                {h.levels.length > 1 && <SelectField label='Section' hideLabel className='min-w-0 flex-[2]' value={h.level} onChange={(e) => go({ level: e.target.value })}>{h.levels.map((l) => <option key={l.id} value={l.id}>{'  '.repeat(l.depth)}{l.name}</option>)}</SelectField>}</div>
                <Segmented label='Budget views' value={view} onChange={setView} options={views} /></div>}>
            {h.testMode && !table && <div className='flex min-h-11 items-center justify-between gap-3 rounded-xl border border-line bg-panel px-3 text-sm text-ink'><span>Test budget, apart from the real one</span><Toggle label='Test budget' checked={pick.test} onChange={(test) => go({ test })} /></div>}
            {view === 'overview' && <Overview h={h} mine={mine} onOpen={setView} />}
            {view === 'levels' && <Levels h={h} />}
            {view === 'projects' && <RichTable id='prj-budget-projects' title={`Projects, ${cur}`} fileName={`project-budget-${h.fy}`} columns={projectCols(cur)} rows={h.projects} rowKey={(r) => r.id} height='h-full' onRowClick={(r) => navigate(`organization_home/prj_projects/${r.id}`)} empty='No project has budget in this year.' />}
            {view === 'requests' && <RichTable id='prj-budget-requests' title='Budget requests' fileName='project-budget-requests' columns={REQ_COLS} rows={h.requests} rowKey={(r) => r.id} height='h-full' onRowClick={(r) => navigate(`${BUDGET}/${r.id}`)} empty='No request yet.' />}
            {loading && !table && <p className='text-xs text-muted'>Loading</p>}
        </Screen>
    );
}
const projectCols = (cur: string): Array<Column<ProjectRow>> => {
    const m = (key: keyof ProjectRow, label: string, hidden = false): Column<ProjectRow> => ({ key: String(key), label: `${label} (${cur})`, type: 'number', value: (r) => r[key] as number, hidden });
    return [{ key: 'name', label: 'Project', value: (r) => r.name, render: (r) => <span className='font-semibold text-ink'>{r.name}</span> }, { key: 'left', label: `Left (${cur})`, type: 'number', value: (r) => r.left, render: (r) => <span className={r.over ? 'font-semibold text-danger' : 'text-ink'}>{money(r.left)}</span> },
        m('allocated', 'This year'), m('allYears', 'All years'), m('released', 'Released'), m('committed', 'Ordered'), m('spent', 'Spent'), m('invoiced', 'Invoiced', true), m('paid', 'Paid', true), m('forecast', 'Forecast'),
        { key: 'status', label: 'Status', value: (r) => PROJECT_STATUSES[r.status]?.[0] ?? r.status }, { key: 'manager', label: 'Project manager', value: (r) => r.manager }, { key: 'unit', label: 'Cost center', value: (r) => r.unit, hidden: true }, { key: 'id', label: 'Number', value: (r) => r.id }];
};
const REQ_COLS: Array<Column<RequestRow>> = [
    { key: 'title', label: 'Request', value: (r) => r.title, render: (r) => <span className='font-semibold text-ink'>{r.title}</span> },
    { key: 'status', label: 'Status', value: (r) => (r.turn ? 'Waits for you' : REQ_STATUS[r.status]?.[0] ?? r.status), render: (r) => <Badge tone={r.turn ? 'warn' : REQ_STATUS[r.status]?.[1] ?? 'muted'}>{r.turn ? 'Waits for you' : REQ_STATUS[r.status]?.[0] ?? r.status}</Badge> },
    { key: 'amount', label: 'Amount', type: 'number', value: (r) => r.amount, render: (r) => money(r.amount, r.currency) }, { key: 'kind', label: 'Kind', value: (r) => r.kindLabel }, { key: 'waits', label: 'Waits for', value: (r) => r.waits }, { key: 'by', label: 'Asked by', value: (r) => r.byName }, { key: 'at', label: 'Asked on', type: 'date', value: (r) => r.createdAt.slice(0, 10) }, { key: 'id', label: 'Number', value: (r) => r.id },
];

// ----- Overview: the money of this section at a glance -----

const PART: Array<[keyof NodeView, string, string]> = [['divided', 'Given to levels below', 'bg-brand/60'], ['projects', 'Given to projects', 'bg-brand'], ['held', 'Kept for approved needs', 'bg-amber-500'], ['reserve', 'Reserve', 'bg-muted'], ['free', 'Free', 'bg-line']];
function Shares({ v }: { v: NodeView }) {
    const all = Math.max(1, v.amount);
    return <div className='space-y-2'>
        <div className='flex h-4 gap-0.5 overflow-hidden rounded-full bg-page' role='img' aria-label={PART.map(([k, l]) => `${l} ${Math.round((v[k] / all) * 100)}%`).join(', ')}>{PART.map(([k, l, c]) => (v[k] > 0 ? <div key={k} title={l} className={c} style={{ width: `${(v[k] / all) * 100}%` }} /> : null))}</div>
        <ul className='grid grid-cols-1 gap-x-4 sm:grid-cols-2'>{PART.filter(([k]) => v[k] > 0 || k === 'free').map(([k, l, c]) => <li key={k} className='flex items-center justify-between gap-2 py-1 text-sm'><span className='flex min-w-0 items-center gap-2 text-soft'><span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${c}`} />{l}</span><span className='shrink-0 tabular-nums text-ink'>{money(v[k])}</span></li>)}</ul>
    </div>;
}
const Line = ({ onClick, title, sub, right }: { onClick: () => void; title: string; sub?: string; right?: ReactNode }) => <li><button type='button' onClick={onClick} className='flex min-h-12 w-full items-center gap-3 py-2 text-left'><span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{title}</span>{sub && <span className='block break-words text-xs text-muted'>{sub}</span>}</span>{right}<ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button></li>;

function Overview({ h, mine, onOpen }: { h: Home; mine: RequestRow[]; onOpen: (v: View) => void }) {
    const b = h.budget, v = h.view[h.level], P = h.projects, cur = b?.currency ?? h.orgCurrency, below = h.levels.filter((l) => l.parentId === h.level && l.id !== h.level), t = { given: add(P.map((p) => p.allYears)), released: add(P.map((p) => p.released)), ordered: add(P.map((p) => p.committed)), spent: add(P.map((p) => p.spent)), left: add(P.map((p) => p.left)), forecast: add(P.map((p) => p.forecast)) };
    const capital = h.finance.filter((f) => f.amount !== null), approved = add(capital.map((f) => f.amount!)), gap = v ? Math.round(v.amount - approved) : 0, over = P.filter((p) => p.over), fx = h.rates.filter((r) => r.fixed > 0 && r.today > 0 && Math.abs(r.today / r.fixed - 1) > 0.005);
    return (
        <>
            {mine.length > 0 && <Section title={`Waits for you (${mine.length})`}><ul className='divide-y divide-line'>{mine.slice(0, 6).map((r) => <Line key={r.id} onClick={() => navigate(`${BUDGET}/${r.id}`)} title={r.title} sub={`${r.kindLabel}, ${r.byName}`} right={<span className='shrink-0 text-sm tabular-nums text-ink'>{money(r.amount, r.currency)}</span>} />)}</ul></Section>}
            {!b && <Section title={`No budget for ${h.label} yet`}>{h.can.manage ? <Button className='w-full' onClick={() => navigate(`${BUDGET}/ask-total`)}>Set the budget</Button> : <p className='text-sm text-soft'>A budget manager sets it. Projects open once their budget is allocated.</p>}</Section>}
            {b && v && <Section title={h.levels.find((l) => l.id === h.level)?.name ?? ''} right={b.closed ? <Badge>Closed</Badge> : undefined}>
                <div><p className='text-xs text-muted'>Budget {h.label}</p><p className='break-words text-2xl font-bold tabular-nums text-ink'>{money(v.amount, cur)}</p></div><Shares v={v} />
                {h.can.manage && !b.closed && <div className='flex flex-wrap gap-2 pt-1'>{h.level === ROOT && <Button variant='secondary' onClick={() => navigate(`${BUDGET}/ask-total`)}>Change</Button>}{below.length > 0 && <Button variant='secondary' onClick={() => navigate(`${BUDGET}/ask-division-${h.level}`)}>Divide</Button>}</div>}
            </Section>}
            {h.toFund.length > 0 && <Section title={`Projects without budget (${h.toFund.length})`}><ul className='divide-y divide-line'>{h.toFund.map((x) => <Line key={x.id} onClick={() => navigate(x.asked ? (x.id.startsWith('IDEA') ? `organization_home/prj_ideas/${x.id}` : `organization_home/prj_projects/${x.id}`) : `${BUDGET}/ask-allocation-${x.id}`)} title={x.name} sub={x.why} right={<span className='shrink-0 text-right text-sm tabular-nums text-ink'>{money(x.need, x.currency)}{x.asked && <span className='block text-xs text-muted'>Asked</span>}</span>} />)}</ul></Section>}
            {P.length > 0 && <>
                <div className='grid grid-cols-2 gap-2 lg:grid-cols-3'>
                    <Tile label='Given to projects' value={short(t.given)} sub={`${P.length} project${P.length === 1 ? '' : 's'}, ${cur}`} /><Tile label='Released by today' value={short(t.released)} sub={`Quarter ${h.quarter}`} /><Tile label='Ordered' value={short(t.ordered)} sub={t.given ? `${Math.round((t.ordered / t.given) * 100)}% of the budget` : undefined} rating={t.ordered > t.given ? 'bad' : 'good'} />
                    <Tile label='Spent' value={short(t.spent)} sub={t.given ? `${Math.round((t.spent / t.given) * 100)}% of the budget` : undefined} /><Tile label='Left to order' value={short(t.left)} rating={t.left < 0 ? 'bad' : 'good'} /><Tile label='Forecast' value={short(t.forecast)} sub={t.forecast > t.given ? `${short(t.forecast - t.given)} over` : 'Within budget'} rating={t.forecast > t.given ? 'bad' : 'good'} />
                </div>
                <Section title='By quarter'><Quarters h={h} /></Section>
                {over.length > 0 && <Section title={`Over budget (${over.length})`}><ul className='divide-y divide-line'>{over.map((p) => <Line key={p.id} onClick={() => navigate(`organization_home/prj_projects/${p.id}`)} title={p.name} sub={p.manager} right={<span className='shrink-0 text-sm font-semibold tabular-nums text-danger'>{money(Math.min(p.left, p.allYears - p.forecast), cur)}</span>} />)}</ul></Section>}
                <Section title='Largest projects' right={<Button variant='secondary' onClick={() => onOpen('projects')}>All</Button>}><Bars rows={[...P].sort((a, z) => z.allYears - a.allYears).slice(0, 8).map((p) => ({ label: p.name, value: p.allYears ? Math.round((p.committed / p.allYears) * 100) : 0, tone: p.over ? 'bg-danger' : 'bg-brand', sub: `Ordered ${short(p.committed)} of ${short(p.allYears)}, spent ${short(p.spent)}` }))} max={100} fmt={(x) => `${x}%`} /></Section>
            </>}
            {below.length > 0 && b && <Section title='Levels below'><Bars rows={below.map((l) => { const x = h.view[l.id]; return { label: l.name, value: x?.amount ?? 0, sub: `Free ${short(x?.free ?? 0)}, reserve ${short(x?.reserve ?? 0)}` }; })} fmt={short} /></Section>}
            {b && h.finance.length > 0 && <Section title='Capital budget in Finance'>
                {capital.length > 0 && Math.abs(gap) >= 1 && <Alert tone='warn'>The project budget is {money(Math.abs(gap), cur)} {gap > 0 ? 'above' : 'below'} what Finance approved.</Alert>}
                <ul className='divide-y divide-line'>{h.finance.map((f) => <li key={f.id} className='flex justify-between gap-3 py-2 text-sm'><span className='text-ink'>{f.name}</span><span className='shrink-0 tabular-nums text-soft'>{f.amount === null ? 'Not approved yet' : money(f.amount, cur)}</span></li>)}</ul>
            </Section>}
            {fx.length > 0 && <Section title='Exchange rates'><ul className='divide-y divide-line'>{fx.map((r) => <li key={r.currency} className='py-2 text-sm'><p className='text-ink'>1 {cur} = {r.fixed.toLocaleString()} {r.currency} in the budget, {r.today.toLocaleString()} today</p><p className={r.today > r.fixed ? 'text-soft' : 'text-danger'}>What is left costs {money(Math.abs(Math.round(t.left * (1 - r.fixed / r.today))), cur)} {r.today > r.fixed ? 'less' : 'more'} at today’s rate</p></li>)}</ul></Section>}
        </>
    );
}
function Quarters({ h }: { h: Home }) {
    const q = [0, 1, 2, 3].map((i) => add(h.projects.map((p) => p.quarters[i] ?? 0))), max = Math.max(1, ...q), now = h.fy === h.thisYear ? h.quarter : h.fy < h.thisYear ? 5 : 0;
    return <div className='grid grid-cols-4 gap-2' role='img' aria-label={q.map((x, i) => `Quarter ${i + 1}: ${short(x)}`).join(', ')}>{q.map((x, i) => <div key={i} className='text-center text-xs'><div className='flex h-24 items-end rounded-lg bg-page'><div className={`w-full rounded-lg ${i + 1 <= now ? 'bg-brand' : 'bg-brand/30'}`} style={{ height: `${Math.max(2, (x / max) * 100)}%` }} /></div><p className='mt-1 font-semibold tabular-nums text-ink'>{short(x)}</p><p className='text-muted'>{i + 1 <= now ? `Q${i + 1} released` : `Q${i + 1}`}</p></div>)}</div>;
}

// ----- Levels: who holds how much -----

function Levels({ h }: { h: Home }) {
    if (!h.budget) return <p className='rounded-2xl border border-line bg-panel p-3 text-sm text-soft'>There is no budget for {h.label} yet.</p>;
    const cur = h.budget.currency, top = Math.max(1, h.view[h.levels[0]?.id]?.amount ?? 1);
    return <ul className='space-y-2'>{h.levels.map((l) => { const v = h.view[l.id], kids = h.levels.some((x) => x.parentId === l.id); return <li key={l.id} className='rounded-2xl border border-line bg-panel p-3' style={{ marginLeft: `${Math.min(l.depth, 4) * 0.75}rem` }}>
        <div className='flex items-start justify-between gap-3'><p className='min-w-0 break-words text-sm font-semibold text-ink'>{l.name}</p><p className='shrink-0 text-right text-sm font-semibold tabular-nums text-ink'>{money(v.amount, cur)}<span className='block text-xs font-normal text-muted'>{Math.round((v.amount / top) * 100)}%</span></p></div>
        <div className='mt-2'><Shares v={v} /></div>
        {h.can.manage && !h.budget!.closed && kids && v.amount > 0 && <Button className='mt-2' variant='secondary' onClick={() => navigate(`${BUDGET}/ask-division-${l.id}`)}>Divide</Button>}
    </li>; })}</ul>;
}
export { Facts, nodeView };
