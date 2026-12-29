import { useState, type ReactNode } from 'react';
import { readChoice, saveChoice, useViewCurrency } from '../../lib/viewCurrency';
import Sheet from '../../components/Sheet';
import { ArrowDownUp, ArrowLeftRight, ArrowRight, CalendarCheck, ChevronRight, Clock, Flame, FolderKanban, Landmark, Plus, Recycle, SlidersHorizontal, Split as SplitIcon, Target } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, SelectField } from '../../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../../admin/kit';
import { Screen, Segmented, messageOf } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import { Facts, Section, money } from '../PoExtras';
import { PROJECT_STATUSES } from '../../../backend/prjSpec';
import { ROOT, nodeView, type Budget as BudgetDoc, type BudgetRules, type Kind, type Level, type NodeView } from '../../shared/projectBudget';
import { Bars } from './Dashboards';
import BudgetAsk from './BudgetAsk';
import BudgetRequest from './BudgetRequest';
import BudgetReview from './BudgetReview';
import { scoreFill, scoreInk } from '../../shared/score';
import { fillScore } from '../../shared/budgetReview';

// Projects › Budget: the budget of a year from the organization down, the projects it pays for, and every request about it.

export const BUDGET = 'organization_home/prj_budget';
export const budgetCall = <T,>(path: string, body: Record<string, unknown> = {}) => callBackend<T>(`/api/org/prj/budget/${path}`, body);
export interface ProjectRow { id: string; name: string; phase: string; status: string; manager: string; nodeId: string; unit: string; currency: string; local: number; allocated: number; allYears: number; quarters: number[]; released: number; committed: number; spent: number; invoiced: number; paid: number; left: number; thisYearSpent: number; forecast: number; over: boolean; budget: number }
export interface RequestRow { id: string; kind: Kind; kindLabel: string; title: string; status: string; waits: string; amount: number; currency: string; fy: number; byName: string; createdAt: string; mine: boolean; turn: boolean; test: boolean }
export interface ToFund { id: string; name: string; unit: string; nodeId: string; currency: string; need: number; approved: number; allocated: number; planned: number; plan: Array<{ fy: number; quarters: number[]; phases?: Record<string, number> }>; phases: Array<{ id: string; name: string; amount: number; allocated: number; planned: number; start: string; finish: string }>; availability: Array<{ fy: number; nodeId: string; level: string; budgetCurrency: string; rate: number | null; free: number | null; closed: boolean }>; why: string; start: string; finish: string; asked: boolean }
export interface Home {
    fy: number; thisYear: number; quarter: number; label: string; years: Array<{ fy: number; label: string; set: boolean; closed: boolean }>; rules: BudgetRules; version: number; test: boolean; testMode: boolean; orgCurrency: string;
    budget: { currency: string; rates: Record<string, number>; closed: boolean; nodes: BudgetDoc['nodes'] } | null; levels: Level[]; level: string; view: Record<string, NodeView>; projects: ProjectRow[]; requests: RequestRow[]; toFund: ToFund[]; finance: Array<{ id: string; name: string; amount: number | null }>; rates: Array<{ currency: string; fixed: number; today: number }>;
    currencies: Array<{ code: string; name: string; perUsd: number }>; ratesAt: string; entity: { name: string; currency: string };
    can: { manage: boolean; divide: boolean; allocate: boolean; review: boolean; portfolio: boolean; see: boolean; setup: boolean; assets: boolean }; open: Array<{ id: string; name: string; currency: string; funded: boolean; later: number; next: number }>; cases: Array<{ id: string; name: string; currency: string; nodeId: string; early: boolean }>;
}
export const KIND_ICON: Record<Kind, typeof Plus> = { total: Landmark, division: SplitIcon, allocation: Target, review: SlidersHorizontal, shift: ArrowLeftRight, early: Clock, unbudgeted: Flame, acquisition: FolderKanban, disposal: Recycle, close: CalendarCheck };
export const REQ_STATUS: Record<string, [string, 'brand' | 'warn' | 'danger' | 'muted']> = { open: ['Waits', 'warn'], returned: ['Returned', 'danger'], approved: ['Approved', 'brand'], rejected: ['Rejected', 'danger'], cancelled: ['Withdrawn', 'muted'] };
const short = (n: number) => (Math.abs(n) >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : Math.abs(n) >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n.toLocaleString(undefined, { maximumFractionDigits: 0 }));
const add = (l: number[]) => Math.round(l.reduce((s, x) => s + x, 0) * 100) / 100;

// Null lets the server choose the test budget when test mode applies to this super admin.
let kept: { fy: number; level: string; test: boolean | null } = { fy: 0, level: '', test: null };

// ----- One amount in the currency a person reads, with another below it in small. For looking only -----

type Side = 'budget' | 'mine' | 'entity';
export interface Lens { main: string; second: string; code: Record<Side, string>; sides: [Side, Side]; to: (v: number, code: string) => number | null; set: (s: Side) => void; big: (v: number) => string; small: (v: number) => string }
const SIDE: Record<Side, string> = { budget: 'Budget', mine: 'Mine', entity: 'Entity' };
let looks: [Side, Side] | null = null;
const readSides = (): [Side, Side] => { if (looks) return looks; try { const x = JSON.parse(localStorage.getItem('mems.prj.budget.view.v1') || 'null'); if (Array.isArray(x) && x.length === 2 && x.every((y) => y in SIDE) && x[0] !== x[1]) return x as [Side, Side]; } catch { /* storage is blocked: the choice lasts until the page closes */ } return ['budget', 'entity']; };
function useLens(h: Home | null | undefined): Lens {
    const choice = useViewCurrency(), [sides, setSides] = useState(readSides), base = h?.budget?.currency ?? h?.orgCurrency ?? '', code: Record<Side, string> = { budget: base, mine: choice.viewCurrency || (base === 'USD' ? h?.orgCurrency ?? '' : 'USD'), entity: h?.entity?.currency || h?.orgCurrency || '' };
    const rate = (c: string) => h?.currencies?.find((x) => x.code === c)?.perUsd ?? 0, to = (v: number, c: string) => (c === base ? v : rate(c) > 0 && rate(base) > 0 ? (v * rate(c)) / rate(base) : null);
    const set = (s: Side) => { if (s === sides[0]) return; const n: [Side, Side] = [s, sides[0]]; looks = n; try { localStorage.setItem('mems.prj.budget.view.v1', JSON.stringify(n)); } catch { /* kept in memory */ } setSides(n); };
    // Two sides can have the same currency. Then the small amount shows the first one that differs.
    const main = to(1, code[sides[0]]) === null ? base : code[sides[0]], second = [sides[1], ...(['budget', 'entity', 'mine'] as Side[])].map((s) => code[s]).find((c) => c && c !== main && to(1, c) !== null) ?? '';
    return { main, second, code, sides, to, set, big: (v) => short(to(v, main) ?? v), small: (v) => (second ? `${second} ${short(to(v, second)!)}` : '') };
}
function LensBar({ h, l }: { h: Home; l: Lens }) {
    const [open, setOpen] = useState(false), choice = useViewCurrency();
    return <div className='flex items-center gap-1 rounded-2xl border border-line bg-panel p-1' role='radiogroup' aria-label='Currency shown'>{(['budget', 'entity', 'mine'] as Side[]).map((s) => { const on = l.sides[0] === s, two = !on && l.code[s] === l.second && l.sides[1] === s; return <button key={s} type='button' role='radio' aria-checked={on} onClick={() => (on && s === 'mine' ? setOpen(true) : l.set(s))} className={`min-h-11 min-w-0 flex-1 rounded-xl px-1 text-center ${on ? 'bg-brand text-onbrand' : 'text-soft'}`}><span className='block truncate text-[11px] leading-tight'>{SIDE[s]}{two ? ', small' : ''}</span><span className={`block text-sm font-semibold leading-tight ${on ? '' : 'text-ink'}`}>{l.code[s] || '-'}</span></button>; })}<button type='button' aria-label='Choose my currency' onClick={() => setOpen(true)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-brand'><ArrowDownUp className='h-4 w-4' /></button>
        {open && <Sheet title='Currencies' onClose={() => setOpen(false)}><SelectField label='My currency' value={l.code.mine} onChange={(e) => saveChoice({ ...readChoice(), rateBasis: choice.rateBasis, viewCurrency: e.target.value })}>{h.currencies.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}</SelectField><Facts rows={[['Budget', l.code.budget], [h.entity.name || 'Legal entity', l.code.entity]]} /><p className='text-xs text-soft'>Tap a currency to show it large. The one before it moves to the small line. Amounts are shown at the rate of {h.ratesAt ? new Date(h.ratesAt).toLocaleDateString() : 'today'}; the budget itself keeps its fixed rate.</p></Sheet>}</div>;
}
type View = 'overview' | 'levels' | 'projects';
export default function Budget({ id }: { id?: string }) {
    const [pick, setPick] = useState(kept), [view, setView] = useState<View>('overview'), { data: h, error, loading, reload } = useLoad(() => budgetCall<Home>('home', pick), [pick.fy, pick.level, pick.test]);
    const go = (p: Partial<typeof kept>) => { kept = { ...pick, ...p }; setPick(kept); };
    const l = useLens(h);
    if (id?.startsWith('review-')) return <BudgetReview key={id} id={id.slice(7)} />;
    if (id && !id.startsWith('ask')) return <BudgetRequest key={id} id={id} />;
    if (error) return <Screen title='Project budget'><Alert tone='error'>{error}</Alert></Screen>;
    if (!h) return <Spinner />;
    if (h.testMode && pick.test !== null && pick.test !== h.test) return <Spinner />;
    if (id) { const [, kind, ...rest] = id.split('-'); return <BudgetAsk key={id} onYear={(fy) => go({ fy })} onTest={(test) => go({ test })} h={h} kind={(kind || '') as Kind | ''} about={rest.join('-')} />; }
    const mine = h.requests.filter((r) => r.turn), table = view === 'projects';
    const views: Array<{ value: View; label: string; count?: number }> = [{ value: 'overview', label: 'Overview' }, ...(h.can.see ? [{ value: 'levels' as const, label: 'Levels' }] : []), { value: 'projects', label: 'Projects', count: h.projects.length }];
    return (
        <Screen title='Project budget' bodyFlush={table} actions={<Button onClick={() => navigate(`${BUDGET}/ask`)}><Plus className='h-4 w-4' /> Ask</Button>}
            toolbar={<div className='space-y-2'><div className='flex gap-2'><SelectField label='Year' hideLabel className='w-32 shrink-0' value={String(h.fy)} onChange={(e) => go({ fy: Number(e.target.value) })}>{h.years.map((y) => <option key={y.fy} value={y.fy}>{y.label}{y.closed ? ' closed' : y.set ? '' : ' not set'}</option>)}</SelectField>
                {h.levels.length > 1 && <SelectField label='Section' hideLabel className='min-w-0 flex-1' value={h.level} onChange={(e) => go({ level: e.target.value })}>{h.levels.map((l) => <option key={l.id} value={l.id}>{'  '.repeat(l.depth)}{l.name}</option>)}</SelectField>}</div>
                {h.budget && <LensBar h={h} l={l} />}
                <Segmented label='Budget views' value={view} onChange={setView} options={views} /></div>}>
            {h.testMode && !table && <div className='flex min-h-11 items-center justify-between gap-3 rounded-xl border border-line bg-panel px-3 text-sm text-ink'><span>Test budget, apart from the real one</span><Toggle label='Test budget' checked={h.test} onChange={(test) => go({ test })} /></div>}
            {view === 'overview' && <Overview h={h} l={l} mine={mine} onOpen={setView} />}
            {view === 'levels' && <Levels h={h} l={l} />}
            {view === 'projects' && <RichTable id='prj-budget-projects' title={`Projects, ${l.main}`} fileName={`project-budget-${h.fy}`} columns={projectCols(l)} rows={h.projects} rowKey={(r) => r.id} height='h-full' onRowClick={(r) => navigate(`organization_home/prj_projects/${r.id}`)} empty='No project has budget in this year.' />}
            {loading && !table && <p className='text-xs text-muted'>Loading</p>}
        </Screen>
    );
}
const projectCols = (l: Lens): Array<Column<ProjectRow>> => {
    const cur = l.main, v = (x: number) => Math.round(l.to(x, cur) ?? x);
    const m = (key: keyof ProjectRow, label: string, hidden = false): Column<ProjectRow> => ({ key: String(key), label: `${label} (${cur})`, type: 'number', value: (r) => v(r[key] as number), hidden });
    return [{ key: 'name', label: 'Project', value: (r) => r.name, render: (r) => <span className='font-semibold text-ink'>{r.name}</span> }, { key: 'left', label: `Left (${cur})`, type: 'number', value: (r) => v(r.left), render: (r) => <span className={r.over ? 'font-semibold text-danger' : 'text-ink'}>{money(v(r.left))}<span className='block text-xs font-normal text-muted'>{l.small(r.left)}</span></span> },
        m('allocated', 'This year'), m('allYears', 'All years'), m('released', 'Released'), m('committed', 'Ordered'), m('spent', 'Spent'), m('invoiced', 'Invoiced', true), m('paid', 'Paid', true), m('forecast', 'Forecast'),
        { key: 'status', label: 'Status', value: (r) => PROJECT_STATUSES[r.status]?.[0] ?? r.status }, { key: 'manager', label: 'Project manager', value: (r) => r.manager }, { key: 'unit', label: 'Cost center', value: (r) => r.unit, hidden: true }, { key: 'id', label: 'Number', value: (r) => r.id }];
};
// ----- Overview: the money of this section at a glance -----

const PART: Array<[keyof NodeView, string, string]> = [['divided', 'Given to levels below', 'bg-brand/60'], ['projects', 'Given to projects', 'bg-brand'], ['held', 'Kept for approved needs', 'bg-amber-500'], ['reserve', 'Reserve', 'bg-muted'], ['free', 'Free', 'bg-line']];
function Shares({ v, l }: { v: NodeView; l: Lens }) {
    const all = Math.max(1, v.amount);
    return <div className='space-y-2'>
        <div className='flex h-3 gap-0.5 overflow-hidden rounded-full bg-page' role='img' aria-label={PART.map(([k, t]) => `${t} ${Math.round((v[k] / all) * 100)}%`).join(', ')}>{PART.map(([k, t, c]) => (v[k] > 0 ? <div key={k} title={t} className={c} style={{ width: `${(v[k] / all) * 100}%` }} /> : null))}</div>
        <ul className='grid grid-cols-1 gap-x-6 sm:grid-cols-2'>{PART.filter(([k]) => v[k] > 0 || k === 'free').map(([k, t, c]) => <li key={k} className='flex items-center justify-between gap-2 py-1.5 text-sm'><span className='flex min-w-0 items-center gap-2 text-soft'><span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${c}`} />{t}</span><span className='shrink-0 text-right tabular-nums text-ink'>{l.big(v[k])}<span className='ml-1.5 text-xs text-muted'>{Math.round((v[k] / all) * 100)}%</span></span></li>)}</ul>
    </div>;
}
const Line = ({ onClick, title, sub, right }: { onClick: () => void; title: string; sub?: string; right?: ReactNode }) => <li><button type='button' onClick={onClick} className='flex min-h-12 w-full items-center gap-3 py-2 text-left'><span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{title}</span>{sub && <span className='block break-words text-xs text-muted'>{sub}</span>}</span>{right}<ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button></li>;

const Money = ({ v, l, className = '' }: { v: number; l: Lens; className?: string }) => <span className={`shrink-0 text-right text-sm tabular-nums text-ink ${className}`}>{l.main} {l.big(v)}<span className='block text-xs font-normal text-muted'>{l.small(v)}</span></span>;
const Stat = ({ label, v, l, sub, bad }: { label: string; v: number; l: Lens; sub?: string; bad?: boolean }) => <div className='rounded-2xl border border-line bg-panel p-3'><p className='text-xs text-muted'>{label}</p><p className={`mt-0.5 text-xl font-bold tabular-nums ${bad ? 'text-danger' : 'text-ink'}`}>{l.big(v)}</p><p className='text-xs text-muted'>{l.small(v) || l.main}</p>{sub && <p className={`mt-1 text-xs ${bad ? 'font-semibold text-danger' : 'text-soft'}`}>{sub}</p>}</div>;
function Overview({ h, l, mine, onOpen }: { h: Home; l: Lens; mine: RequestRow[]; onOpen: (v: View) => void }) {
    const b = h.budget, v = h.view[h.level], P = h.projects, cur = b?.currency ?? h.orgCurrency, below = h.levels.filter((x) => x.parentId === h.level && x.id !== h.level), t = { given: add(P.map((p) => p.allYears)), released: add(P.map((p) => p.released)), ordered: add(P.map((p) => p.committed)), spent: add(P.map((p) => p.spent)), left: add(P.map((p) => p.left)), forecast: add(P.map((p) => p.forecast)) };
    const capital = h.finance.filter((f) => f.amount !== null), approved = add(capital.map((f) => f.amount!)), gap = v ? Math.round(v.amount - approved) : 0, over = P.filter((p) => p.over), fx = h.rates.filter((r) => r.fixed > 0 && r.today > 0 && Math.abs(r.today / r.fixed - 1) > 0.005), pc = (x: number) => (t.given ? `${Math.round((x / t.given) * 100)}% of the budget` : undefined), [more, setMore] = useState(false);
    const used = v ? Math.round(((v.amount - v.free) / Math.max(1, v.amount)) * 100) : 0;
    return (
        <>
            {mine.length > 0 && <button type='button' onClick={() => navigate('organization_home/prj_requests')} className='flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 border-brand bg-panel p-3 text-left'><span className='flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-onbrand'>{mine.length}</span><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>Your turn</span><span className='block truncate text-xs text-soft'>{mine.slice(0, 3).map((r) => r.title).join(', ')}</span></span><ArrowRight className='h-4 w-4 shrink-0 text-brand' /></button>}
            {!b && <section className='space-y-3 rounded-2xl border border-line bg-panel p-5 text-center'><span className='mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand/10 text-brand'><Landmark className='h-7 w-7' /></span><h2 className='text-base font-semibold text-ink'>No budget for {h.label} yet</h2>{h.can.manage ? <Button className='w-full' onClick={() => navigate(`${BUDGET}/ask-total`)}>Set the budget</Button> : <p className='text-sm text-soft'>A budget manager sets it. Projects open once their budget is allocated.</p>}</section>}
            {b && v && <section className='space-y-4 rounded-3xl border border-line bg-panel p-4'>
                <div className='flex items-start justify-between gap-3'><div className='min-w-0'><p className='truncate text-xs text-muted'>{h.levels.find((x) => x.id === h.level)?.name}, {h.label}</p><p className='mt-1 break-words text-3xl font-bold tabular-nums text-ink'><span className='mr-1.5 text-base font-semibold text-soft'>{l.main}</span>{l.big(v.amount)}</p><p className='text-sm tabular-nums text-muted'>{l.small(v.amount)}</p></div>
                    <div className='relative h-16 w-16 shrink-0' role='img' aria-label={`${used}% given out`}><svg viewBox='0 0 36 36' className='h-full w-full -rotate-90'><circle cx='18' cy='18' r='15.5' fill='none' strokeWidth='4' className='stroke-page' /><circle cx='18' cy='18' r='15.5' fill='none' strokeWidth='4' strokeLinecap='round' strokeDasharray={`${Math.max(0, Math.min(100, used)) * 0.974} 100`} className='stroke-brand' /></svg><span className='absolute inset-0 flex items-center justify-center text-sm font-bold tabular-nums text-ink'>{b.closed ? 'End' : `${used}%`}</span></div></div>
                <Shares v={v} l={l} />
                {(h.can.manage || h.can.divide) && !b.closed && (h.level === ROOT || below.length > 0) && <div className='grid grid-cols-2 gap-2'>{h.can.manage && h.level === ROOT && <Button variant='secondary' onClick={() => navigate(`${BUDGET}/ask-total`)}>Change</Button>}{h.can.divide && below.length > 0 && <Button variant='secondary' onClick={() => navigate(`${BUDGET}/ask-division-${h.level}`)}>Divide</Button>}</div>}
            </section>}
            {h.toFund.length > 0 && <Section title={`Projects waiting for budget (${h.toFund.length})`} right={h.can.allocate ? <Button variant='secondary' onClick={() => navigate(`${BUDGET}/ask-allocation`)}>Request budget</Button> : undefined}><ul className='divide-y divide-line'>{h.toFund.slice(0, 5).map((x) => <Line key={x.id} onClick={() => navigate(x.asked ? (x.id.startsWith('IDEA') ? `organization_home/prj_ideas/${x.id}` : `organization_home/prj_projects/${x.id}`) : `${BUDGET}/ask-allocation-${x.id}`)} title={x.name} sub={x.why} right={<span className='shrink-0 text-right text-sm tabular-nums text-ink'>{x.currency} {short(x.need)}{x.asked && <span className='block text-xs text-muted'>Asked</span>}</span>} />)}</ul></Section>}
            {P.length > 0 && <>
                <div className='grid grid-cols-2 gap-2 lg:grid-cols-3'><Stat label='Given to projects' v={t.given} l={l} sub={`${P.length} project${P.length === 1 ? '' : 's'}`} /><Stat label='Left to order' v={t.left} l={l} bad={t.left < 0} /><Stat label='Ordered' v={t.ordered} l={l} sub={pc(t.ordered)} bad={t.ordered > t.given} /><Stat label='Forecast' v={t.forecast} l={l} sub={t.forecast > t.given ? `${l.big(t.forecast - t.given)} over` : 'Within budget'} bad={t.forecast > t.given} />{more && <><Stat label='Released by today' v={t.released} l={l} sub={`Quarter ${h.quarter}`} /><Stat label='Spent' v={t.spent} l={l} sub={pc(t.spent)} /></>}</div>
                {h.can.review && !h.budget?.closed && <Given P={P} l={l} />}
                {over.length > 0 && <Section title={`Over budget (${over.length})`}><ul className='divide-y divide-line'>{over.map((p) => <Line key={p.id} onClick={() => navigate(`organization_home/prj_projects/${p.id}`)} title={p.name} sub={p.manager} right={<Money v={Math.min(p.left, p.allYears - p.forecast)} l={l} className='font-semibold !text-danger' />} />)}</ul></Section>}
                {!h.can.review && <Section title='Largest projects' right={<Button variant='secondary' onClick={() => onOpen('projects')}>All</Button>}><Bars rows={[...P].sort((a, z) => z.allYears - a.allYears).slice(0, 5).map((p) => ({ label: p.name, value: p.allYears ? Math.round((p.committed / p.allYears) * 100) : 0, tone: p.over ? 'bg-danger' : 'bg-brand', sub: `Ordered ${l.big(p.committed)} of ${l.big(p.allYears)}` }))} max={100} fmt={(x) => `${x}%`} /></Section>}
            </>}
            {b && <button type='button' aria-expanded={more} onClick={() => setMore(!more)} className='flex min-h-12 w-full items-center justify-between rounded-2xl border border-line bg-panel px-4 text-sm font-semibold text-ink'>{more ? 'Show less' : 'Quarters, levels, Finance and rates'}<ChevronRight className={`h-4 w-4 text-muted ${more ? 'rotate-90' : ''}`} /></button>}
            {more && b && <>
                {P.length > 0 && <Section title='By quarter'><Quarters h={h} l={l} /></Section>}
                {below.length > 0 && <Section title='Levels below'><Bars rows={below.map((x) => { const n = h.view[x.id]; return { label: x.name, value: n?.amount ?? 0, sub: `Free ${l.big(n?.free ?? 0)}, reserve ${l.big(n?.reserve ?? 0)}` }; })} fmt={(x) => l.big(x)} /></Section>}
                {h.finance.length > 0 && <Section title='Capital budget in Finance'>{capital.length > 0 && Math.abs(gap) >= 1 && <Alert tone='warn'>The project budget is {l.main} {l.big(Math.abs(gap))} {gap > 0 ? 'above' : 'below'} what Finance approved.</Alert>}<ul className='divide-y divide-line'>{h.finance.map((f) => <li key={f.id} className='flex justify-between gap-3 py-2 text-sm'><span className='text-ink'>{f.name}</span>{f.amount === null ? <span className='shrink-0 text-soft'>Not approved yet</span> : <Money v={f.amount} l={l} />}</li>)}</ul></Section>}
                {fx.length > 0 && <Section title='Exchange rates'><ul className='divide-y divide-line'>{fx.map((r) => <li key={r.currency} className='py-2 text-sm'><p className='text-ink'>1 {cur} = {r.fixed.toLocaleString()} {r.currency} in the budget, {r.today.toLocaleString()} today</p><p className={r.today > r.fixed ? 'text-soft' : 'text-danger'}>What is left costs {money(Math.abs(Math.round(t.left * (1 - r.fixed / r.today))), cur)} {r.today > r.fixed ? 'less' : 'more'} at the rate of today</p></li>)}</ul></Section>}
            </>}
        </>
    );
}
/** Budgets that are given, with what is on orders. Each opens for review. */
function Given({ P, l }: { P: ProjectRow[]; l: Lens }) {
    const [all, setAll] = useState(false), rows = [...P].sort((a, z) => z.allYears - a.allYears);
    return <Section title={`Review given budgets (${P.length})`}><ul className='divide-y divide-line'>{rows.slice(0, all ? 200 : 5).map((p) => { const used = p.allYears > 0 ? Math.round((p.committed / p.allYears) * 1000) / 10 : 0, s = fillScore(used); return <li key={p.id}><button type='button' onClick={() => navigate(`${BUDGET}/review-${p.id}`)} className='w-full space-y-1.5 py-2.5 text-left active:bg-line'><span className='flex items-start justify-between gap-3 text-sm'><span className='min-w-0 break-words font-semibold text-ink'>{p.name}</span><Money v={p.allYears} l={l} /></span><span className='flex items-center gap-2'><span className='h-2 flex-1 overflow-hidden rounded-full bg-line'><span className='block h-full rounded-full' style={{ width: `${Math.min(100, used)}%`, background: scoreFill(s) }} /></span><span className='shrink-0 text-xs font-semibold tabular-nums' style={{ color: scoreInk(s) }}>{used}% ordered</span></span><span className='block text-xs text-soft'>{l.big(p.left)} not ordered yet</span></button></li>; })}</ul>{P.length > 5 && <Button className='w-full' variant='secondary' onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all (${P.length})`}</Button>}</Section>;
}
function Quarters({ h, l }: { h: Home; l: Lens }) {
    const q = [0, 1, 2, 3].map((i) => add(h.projects.map((p) => p.quarters[i] ?? 0))), max = Math.max(1, ...q), now = h.fy === h.thisYear ? h.quarter : h.fy < h.thisYear ? 5 : 0;
    return <div className='grid grid-cols-4 gap-2' role='img' aria-label={q.map((x, i) => `Quarter ${i + 1}: ${l.big(x)}`).join(', ')}>{q.map((x, i) => <div key={i} className='text-center text-xs'><div className='flex h-24 items-end rounded-lg bg-page'><div className={`w-full rounded-lg ${i + 1 <= now ? 'bg-brand' : 'bg-brand/30'}`} style={{ height: `${Math.max(2, (x / max) * 100)}%` }} /></div><p className='mt-1 font-semibold tabular-nums text-ink'>{l.big(x)}</p><p className='text-muted'>{i + 1 <= now ? `Q${i + 1} released` : `Q${i + 1}`}</p></div>)}</div>;
}

// ----- Levels: who holds how much -----

function Levels({ h, l: lens }: { h: Home; l: Lens }) {
    if (!h.budget) return <p className='rounded-2xl border border-line bg-panel p-3 text-sm text-soft'>There is no budget for {h.label} yet.</p>;
    const top = Math.max(1, h.view[h.levels[0]?.id]?.amount ?? 1);
    return <ul className='space-y-2'>{h.levels.map((l) => { const v = h.view[l.id], kids = h.levels.some((x) => x.parentId === l.id); return <li key={l.id} className='rounded-2xl border border-line bg-panel p-3' style={{ marginLeft: `${Math.min(l.depth, 4) * 0.75}rem` }}>
        <div className='flex items-start justify-between gap-3'><p className='min-w-0 break-words text-sm font-semibold text-ink'>{l.name}</p><p className='shrink-0 text-right text-sm font-semibold tabular-nums text-ink'>{lens.main} {lens.big(v.amount)}<span className='block text-xs font-normal text-muted'>{lens.small(v.amount)}{lens.second ? ', ' : ''}{Math.round((v.amount / top) * 100)}%</span></p></div>
        <div className='mt-2'><Shares v={v} l={lens} /></div>
        {h.can.divide && !h.budget!.closed && kids && v.amount > 0 && <Button className='mt-2' variant='secondary' onClick={() => navigate(`${BUDGET}/ask-division-${l.id}`)}>Divide</Button>}
    </li>; })}</ul>;
}
export { Facts, nodeView };
