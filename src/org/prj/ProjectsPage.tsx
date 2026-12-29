import { useMemo, useState } from 'react';
import { ChevronRight, Download } from 'lucide-react';
import { Alert, SearchField } from '../../components/ui';
import { Badge, Spinner, useLoad } from '../../admin/kit';
import { Segmented } from '../../components/screen';
import CurrencyView, { CurrencyNote } from '../../components/CurrencyView';
import { useViewCurrency } from '../../lib/viewCurrency';
import { buildXlsx, downloadBlob, type Cell } from '../../lib/xlsx';
import { PROJECT_STATUSES } from '../../../backend/prjSpec';
import { STAGES, isLive, percentOf, stageOf, statsOf, type ProjectFacts } from '../../shared/projectStats';
import { Section } from '../PoExtras';
import { money } from '../astPlanning/common';
import { Tile } from './Dashboards';
import { OpenBars } from './ProjectDashboards';
import { ProjectStatus } from './ProjectView';
import { loadProjects, type Row } from './types';

// The projects page: key statistics first, then every project as a list.

type View = 'stats' | 'list';
type Show = 'all' | 'live' | 'late' | 'closed' | '0' | '1' | '2' | '3';
let lastView: View = 'stats';
const dayOf = (iso: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const statusName = (s: string) => PROJECT_STATUSES[s]?.[0] ?? s;
const signed = (v: number, cur: string, short = false) => `${v > 0 ? '+' : ''}${money(v, cur, short)}`;

export default function ProjectsPage({ onOpen }: { onOpen: (id: string) => void }) {
    const seen = useViewCurrency(), q = useLoad(() => loadProjects(seen), [seen.viewCurrency, seen.rateBasis]), [view, setView] = useState<View>(lastView);
    if (q.error && !q.data) return <Alert tone='error'>{q.error}</Alert>;
    if (!q.data) return <Spinner />;
    const { projects, view: info, today, testMode } = q.data;
    return <div className='space-y-3'>
        <div className='sticky top-0 z-10 flex items-center gap-2 bg-page pb-2'><div className='min-w-0 flex-1'><Segmented label='Projects' value={view} onChange={(v) => { lastView = v; setView(v); }} options={[{ value: 'stats', label: 'Key statistics' }, { value: 'list', label: 'Projects', count: projects.length }]} /></div><CurrencyView info={info} /></div>
        <CurrencyNote info={info} />
        {view === 'stats' ? <Statistics all={projects} cur={info.currency} today={today} testMode={testMode} onOpen={onOpen} /> : <List all={projects} cur={info.currency} today={today} onOpen={onOpen} />}
    </div>;
}

function Statistics({ all, cur, today, testMode, onOpen }: { all: Row[]; cur: string; today: string; testMode: boolean; onOpen: (id: string) => void }) {
    // Test records never count as real projects. In test mode they are what the person is looking at.
    const used = useMemo(() => all.filter((x) => testMode || !x.test), [all, testMode]), s = useMemo(() => statsOf(used, today), [used, today]), left = all.length - used.length;
    if (!s.projects) return <p className='rounded-xl border border-line p-4 text-sm text-soft'>{left ? `Only test projects so far (${left}). They do not count here.` : 'No project yet. A project opens when the budget of an idea is approved.'}</p>;
    const rows = (l: ProjectFacts[], right: (x: ProjectFacts) => string, sub?: (x: ProjectFacts) => string) => l.map((x) => ({ id: x.id, title: x.name, sub: sub?.(x) ?? `${x.id}, ${statusName(x.status)}`, right: right(x), onOpen: () => onOpen(x.id) }));
    const total = (l: ProjectFacts[]) => l.reduce((t, x) => t + x.working, 0), pct = (x: ProjectFacts) => `${percentOf(x)}%`, budget = (x: ProjectFacts) => money(x.working, '', true);
    const group = (key: (x: ProjectFacts) => string) => { const m = new Map<string, ProjectFacts[]>(); for (const x of s.counted) m.set(key(x), [...(m.get(key(x)) ?? []), x]); return [...m].sort((a, b) => b[1].length - a[1].length); };
    const bars = (l: Array<[string, ProjectFacts[]]>) => l.map(([label, x]) => ({ label, value: x.length, sub: x.length ? `Budget ${money(total(x), cur, true)}` : undefined, behind: { title: label, rows: rows(x, budget) } }));
    const cost = (label: string, value: number, of: (x: ProjectFacts) => number, plus = false) => ({ label, value, tone: plus && value > 0 ? 'bg-danger' : undefined, behind: { title: label, rows: rows(s.counted.filter((x) => of(x)), (x) => (plus ? signed(of(x), '') : money(of(x), ''))) } });
    const c = s.cost, m = s.milestones, rate = (n: number | null) => (n === null ? '—' : `${n}%`);
    return <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-2 lg:grid-cols-4'>
            <Tile label='Projects' value={String(s.projects)} sub={`${s.live.length} open, ${s.closed.length} closed`} />
            <Tile label='Budget' value={money(c.working, cur, true)} sub={`${money(c.average, cur, true)} a project`} />
            <Tile label='Average completion' value={rate(s.average)} sub={`${m.allDone} of ${m.total} core milestones`} />
            <Tile label={`Completion rate ${s.year}`} value={rate(m.rate)} sub={m.due ? `${m.done} of ${m.due} milestones due` : 'no milestone due'} rating={m.rate === null ? undefined : m.rate >= 80 ? 'good' : m.rate >= 50 ? 'warn' : 'bad'} />
        </div>
        <Section title='Completion by core milestones'><OpenBars rows={s.stages.map((x) => ({ label: x.label, value: x.list.length, sub: x.list.length ? `Budget ${money(total(x.list), cur, true)}` : undefined, behind: { title: x.label, rows: rows(x.list, pct, (y) => `${y.core.done} of ${y.core.total} core milestones done`) } }))} /></Section>
        <Section title='Costs'><OpenBars fmt={(v) => money(v, cur)} rows={[cost('Budget', c.working, (x) => x.working), cost('Initial approved cost', c.initial, (x) => x.scopes.initial), cost('Current cost', c.current, (x) => x.scopes.current), cost('Proposed adjustments', c.proposed, (x) => x.scopes.proposed, true), cost('Rejected reviews (highest)', c.rejected, (x) => x.scopes.rejected), cost('Ordered', c.committed, (x) => x.committed), cost('Spent', c.actual, (x) => x.actual), cost('Budget left to order', c.left, (x) => x.working - x.committed)]} />{c.used !== null && <p className='text-xs text-soft'>{c.used}% of the budget is ordered.</p>}</Section>
        <div className='grid gap-3 lg:grid-cols-2'>
            <Section title={`This year, ${s.year}`}><OpenBars rows={[
                { label: 'Projects started', value: s.started.length, behind: { title: 'Projects started', rows: rows(s.started, (x) => dayOf(x.start)) } },
                { label: 'Projects due to finish', value: s.finishing.length, behind: { title: 'Projects due to finish', rows: rows(s.finishing, (x) => dayOf(x.finish)) } },
                { label: 'Projects closed', value: s.closedYear.length, behind: { title: 'Projects closed', rows: rows(s.closedYear, (x) => dayOf(x.closedAt)) } },
                { label: 'Core milestones due', value: m.due, behind: { title: 'Core milestones due', rows: rows(s.counted.filter((x) => x.core.dueYear), (x) => `${x.core.doneYear} of ${x.core.dueYear}`) } },
                { label: 'Core milestones done', value: m.done, behind: { title: 'Core milestones done', rows: rows(s.counted.filter((x) => x.core.doneYear), (x) => String(x.core.doneYear)) } }]} /></Section>
            <Section title='Needs attention'><OpenBars rows={[
                { label: 'Projects running late', value: s.late.length, tone: 'bg-danger', behind: { title: 'Projects running late', rows: rows(s.late, (x) => (x.core.late ? `${x.core.late} late` : dayOf(x.finish)), (x) => (x.core.next ? `Next: ${x.core.next.name}, ${dayOf(x.core.next.date)}` : statusName(x.status))) } },
                { label: 'Ordered above the budget', value: s.over.length, tone: 'bg-danger', behind: { title: 'Ordered above the budget', rows: rows(s.over, (x) => signed(x.committed - x.working, '', true)) } },
                { label: 'Projects with scopes to confirm', value: s.toConfirm.length, tone: 'bg-amber-500', behind: { title: 'Scopes to confirm', rows: rows(s.toConfirm, (x) => `${x.scopes.toConfirm} of ${x.scopes.count}`) } },
                { label: 'Projects awaiting approvals', value: s.approvals.length, tone: 'bg-amber-500', behind: { title: 'Awaiting approvals', rows: rows(s.approvals, (x) => String(x.pendingApprovals)) } }]} /></Section>
            <Section title='By status'><OpenBars rows={bars(group((x) => statusName(x.status)))} /></Section>
            <Section title='By department'><OpenBars rows={bars(group((x) => x.nodeName || 'No department'))} /></Section>
        </div>
        {left > 0 && <p className='text-xs text-soft'>{left} test {left === 1 ? 'project is' : 'projects are'} not counted.</p>}
    </div>;
}

function List({ all, cur, today, onOpen }: { all: Row[]; cur: string; today: string; onOpen: (id: string) => void }) {
    const [find, setFind] = useState(''), [show, setShow] = useState<Show>('all'), [more, setMore] = useState(50), late = (x: Row) => isLive(x) && ((!!x.finish && x.finish < today) || x.core.late > 0);
    const fits = (x: Row, k: Show) => (k === 'all' ? true : k === 'live' ? isLive(x) : k === 'late' ? late(x) : k === 'closed' ? x.status === 'closed' : stageOf(percentOf(x)) === Number(k)), word = find.trim().toLowerCase();
    const list = all.filter((x) => fits(x, show) && (!word || [x.id, x.name, x.manager, x.sponsor, x.nodeCode, x.nodeName, statusName(x.status)].join(' ').toLowerCase().includes(word)));
    const options: Array<{ value: Show; label: string }> = [{ value: 'all', label: 'All' }, { value: 'live', label: 'Open' }, { value: 'late', label: 'Late' }, ...STAGES.map((label, n) => ({ value: String(n) as Show, label })), { value: 'closed', label: 'Closed' }];
    const excel = () => { const head = ['Project', 'Name', 'Status', 'Department', 'Project manager', 'Sponsor', 'Start', 'Finish', 'Completion, %', 'Core milestones done', 'Core milestones', ...['Budget', 'Initial approved cost', 'Current cost', 'Proposed adjustments', 'Rejected reviews (highest)', 'Ordered', 'Spent'].map((x) => `${x} (${cur})`)]; downloadBlob(buildXlsx('Projects', head, list.map((x): Cell[] => [x.id, x.name, statusName(x.status), `${x.nodeCode} ${x.nodeName}`, x.manager, x.sponsor, x.start, x.finish, percentOf(x), x.core.done, x.core.total, x.working, x.scopes.initial, x.scopes.current, x.scopes.proposed, x.scopes.rejected, x.committed, x.actual])), 'MEMS_projects.xlsx'); };
    return <div className='space-y-2'>
        <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><SearchField label='Search a project' placeholder='Name, code, person or department' value={find} onChange={(e) => setFind(e.target.value)} /></div><button type='button' aria-label='Download Excel' disabled={!list.length} onClick={excel} className='flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line text-soft active:bg-panel disabled:opacity-50'><Download aria-hidden className='h-5 w-5' /></button></div>
        <Segmented label='Show' value={show} onChange={(v) => { setShow(v); setMore(50); }} options={options.map((x) => ({ ...x, count: all.filter((y) => fits(y, x.value)).length }))} />
        {list.length ? <ul className='divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel'>{list.slice(0, more).map((x) => { const p = percentOf(x); return <li key={x.id}><button type='button' onClick={() => onOpen(x.id)} className='flex w-full items-center gap-3 px-3 py-3 text-left active:bg-page'><span className='min-w-0 flex-1 space-y-1.5'>
            <span className='flex flex-wrap items-center gap-x-2 gap-y-1'><span className='min-w-0 break-words text-sm font-semibold text-ink'>{x.name}</span><ProjectStatus status={x.status} />{x.test && <Badge tone='muted'>Test</Badge>}{late(x) && <Badge tone='danger'>Late</Badge>}</span>
            <span className='block break-words text-xs text-soft'>{[x.id, x.manager].filter(Boolean).join(', ')}</span>
            <span className='flex items-center gap-2'><span className='grid h-2 flex-1 grid-cols-4 gap-0.5' role='img' aria-label={`${p}% complete`}>{STAGES.map((s, n) => <span key={s} className='overflow-hidden rounded-full bg-line'><span className='block h-full bg-brand' style={{ width: `${Math.max(0, Math.min(100, (p - n * 25) * 4))}%` }} /></span>)}</span><span className='shrink-0 text-xs font-semibold tabular-nums text-ink'>{p}%</span></span>
            <span className='flex flex-wrap justify-between gap-x-3 text-xs text-soft'><span className='tabular-nums'>{x.core.done} of {x.core.total} core milestones</span><span className='tabular-nums text-ink'>{money(x.working, cur, true)}</span></span></span><ChevronRight aria-hidden className='h-5 w-5 shrink-0 text-muted' /></button></li>; })}</ul> : <p className='rounded-xl border border-line p-4 text-sm text-soft'>{all.length ? 'Nothing found.' : 'No project yet. A project opens when the budget of an idea is approved.'}</p>}
        {list.length > more && <button type='button' onClick={() => setMore(more + 50)} className='min-h-11 w-full rounded-xl border border-line text-sm font-semibold text-ink'>Show more ({list.length - more})</button>}
    </div>;
}
