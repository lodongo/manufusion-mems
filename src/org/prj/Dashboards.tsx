import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Alert, SelectField } from '../../components/ui';
import { STEPS } from '../../shared/projectIdeas';
import RichTable, { type Column } from '../../components/RichTable';
import { Spinner, useLoad } from '../../admin/kit';
import { Panel, money } from '../astPlanning/common';
import { phaseName, prjCall, type ClosureRow, type Detail, type Kpi, type Portfolio, type Rating, type Reference } from './types';

// Dashboards: the portfolio of projects; for each project its overall KPI dashboard, progress dashboard, cost dashboard
// and closure trackers (actions, near misses, risk breakdown and every register). All figures come from the records.

const RATE: Record<Rating, { dot: string; text: string; label: string }> = {
    good: { dot: 'bg-brand', text: 'text-ink', label: 'On target' }, warn: { dot: 'bg-amber-500', text: 'text-amber-700', label: 'Watch' },
    bad: { dot: 'bg-danger', text: 'text-danger', label: 'Off target' }, na: { dot: 'bg-line', text: 'text-muted', label: 'No data yet' },
};
const fmtKpi = (k: Kpi, cur: string) => k.value === null ? '—' : k.unit === '%' ? `${k.value}%` : k.unit === 'money' ? money(k.value, cur, true) : k.unit === 'days' ? `${k.value} d` : String(k.value);

// ----- Small charts (single axis, thin marks, labelled; status colours always with a label) -----

export function Bars({ rows, max, fmt = (v) => String(v), tone = 'bg-brand' }: { rows: Array<{ label: string; value: number; sub?: string; tone?: string }>; max?: number; fmt?: (v: number) => string; tone?: string }) {
    const m = max ?? Math.max(1, ...rows.map((r) => Math.abs(r.value)));
    return <ul className='space-y-1.5'>{rows.map((r, i) => <li key={i} className='text-xs'>
        <div className='flex justify-between gap-2'><span className='min-w-0 truncate text-ink'>{r.label}</span><span className='shrink-0 tabular-nums text-ink'>{fmt(r.value)}</span></div>
        <div className='h-2 overflow-hidden rounded-full bg-page' aria-hidden><div className={`h-full rounded-full ${r.tone ?? tone}`} style={{ width: `${Math.min(100, Math.abs(r.value) / m * 100)}%` }} /></div>
        {r.sub && <p className='text-[10px] text-muted'>{r.sub}</p>}
    </li>)}</ul>;
}
export function Split({ parts }: { parts: Array<{ label: string; value: number; tone: string }> }) {
    const total = parts.reduce((a, p) => a + p.value, 0);
    return <div className='space-y-1'>
        <div className='flex h-3 gap-0.5 overflow-hidden rounded-full bg-page' role='img' aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>{parts.filter((p) => p.value > 0).map((p) => <div key={p.label} className={p.tone} style={{ width: `${p.value / Math.max(1, total) * 100}%` }} />)}</div>
        <div className='flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-soft'>{parts.map((p) => <span key={p.label} className='flex items-center gap-1'><span aria-hidden className={`inline-block h-2 w-2 rounded-full ${p.tone}`} />{p.label} {p.value}</span>)}</div>
    </div>;
}
export function Ring({ value, label }: { value: number; label: string }) {
    const r = 34, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, value));
    return <figure className='flex flex-col items-center'>
        <svg viewBox='0 0 80 80' className='h-24 w-24' role='img' aria-label={`${label} ${v}%`}><circle cx='40' cy='40' r={r} fill='none' strokeWidth='8' className='stroke-line' /><circle cx='40' cy='40' r={r} fill='none' strokeWidth='8' strokeLinecap={v ? 'round' : 'butt'} className='stroke-brand' strokeDasharray={`${c * v / 100} ${c}`} transform='rotate(-90 40 40)' />
            <text x='40' y='45' textAnchor='middle' className='fill-ink text-[15px] font-bold'>{Math.round(v)}%</text></svg>
        <figcaption className='text-[11px] text-soft'>{label}</figcaption>
    </figure>;
}
/** Lines over months on one money axis (PV, EV, AC; or cumulative certified and paid). */
export function Lines({ points, series, cur }: { points: Array<Record<string, number | string | null>>; series: Array<{ key: string; label: string; cls: string; dash?: boolean }>; cur: string }) {
    if (points.length < 2) return <p className='text-xs text-muted'>Not enough history yet: the trend builds as progress and costs are recorded.</p>;
    const W = 340, H = 150, P = 8;
    const vals = points.flatMap((p) => series.map((s) => Number(p[s.key]))).filter((v) => Number.isFinite(v));
    const max = Math.max(1, ...vals);
    const x = (i: number) => P + i * (W - 2 * P) / (points.length - 1), y = (v: number) => H - P - v / max * (H - 2 * P);
    return <figure className='space-y-1'>
        <svg viewBox={`0 0 ${W} ${H}`} className='w-full' role='img' aria-label={series.map((s) => s.label).join(', ')}>
            {[0.25, 0.5, 0.75, 1].map((g) => <line key={g} x1={P} x2={W - P} y1={y(max * g)} y2={y(max * g)} className='stroke-line' strokeWidth='0.5' />)}
            {series.map((s) => { const pts = points.map((p, i) => [i, p[s.key]] as const).filter(([, v]) => v !== null && Number.isFinite(Number(v))); if (pts.length < 2) return null;
                return <polyline key={s.key} fill='none' strokeWidth='2' strokeDasharray={s.dash ? '4 3' : undefined} className={s.cls} points={pts.map(([i, v]) => `${x(i)},${y(Number(v))}`).join(' ')} />; })}
        </svg>
        <figcaption className='flex flex-wrap justify-between gap-2 text-[10px] text-muted'><span>{String(points[0].month ?? points[0].date)}</span><span>max {money(max, cur, true)}</span><span>{String(points[points.length - 1].month ?? points[points.length - 1].date)}</span></figcaption>
        <div className='flex flex-wrap gap-3 text-[11px] text-soft'>{series.map((s) => <span key={s.key} className='flex items-center gap-1'><svg width='16' height='6' aria-hidden><line x1='0' x2='16' y1='3' y2='3' strokeWidth='2' strokeDasharray={s.dash ? '4 3' : undefined} className={s.cls} /></svg>{s.label}</span>)}</div>
    </figure>;
}
function Heat({ grid, title }: { grid: number[][]; title: string }) {
    const tone = (r: number, c: number) => { const sc = (5 - r) * (c + 1); return sc >= 15 ? 'bg-danger/80 text-white' : sc >= 8 ? 'bg-amber-400 text-ink' : 'bg-brand/30 text-ink'; };
    return <figure className='space-y-1'>
        <figcaption className='text-xs font-semibold text-ink'>{title}</figcaption>
        <div className='grid grid-cols-[1.2rem_repeat(5,1fr)] gap-0.5 text-[11px]' role='table' aria-label={title}>
            {grid.map((row, r) => [<span key={`l${r}`} className='flex items-center justify-center text-muted'>{5 - r}</span>, ...row.map((v, c) => <span key={`${r}-${c}`} role='cell' aria-label={`probability ${5 - r}, impact ${c + 1}: ${v}`} className={`flex h-8 items-center justify-center rounded font-semibold ${tone(r, c)}`}>{v || ''}</span>)])}
            <span />{[1, 2, 3, 4, 5].map((c) => <span key={c} className='text-center text-muted'>{c}</span>)}
        </div>
        <p className='text-[10px] text-muted'>Rows: probability 5 to 1 · columns: impact 1 to 5 · red ≥ 15, amber ≥ 8</p>
    </figure>;
}
export function Tile({ label, value, sub, rating }: { label: string; value: string; sub?: string; rating?: Rating }) {
    return <div className='min-w-0 rounded-xl border border-line bg-panel p-3'>
        <p className='flex items-center gap-1 text-xs text-muted'>{rating && <span aria-hidden className={`inline-block h-2 w-2 rounded-full ${RATE[rating].dot}`} />}{label}</p>
        <p className={`mt-1 text-lg font-bold tabular-nums ${rating ? RATE[rating].text : 'text-ink'}`}>{value}</p>{sub && <p className='text-[11px] text-soft'>{sub}</p>}
    </div>;
}

// ----- Project: overall KPI dashboard -----

export function KpiDashboard({ d }: { d: Detail }) {
    const [open, setOpen] = useState('');
    const cur = d.project.currency, k = d.kpi;
    const all = k.groups.flatMap((g) => g.kpis);
    const counts = { good: all.filter((x) => x.rating === 'good').length, warn: all.filter((x) => x.rating === 'warn').length, bad: all.filter((x) => x.rating === 'bad').length, na: all.filter((x) => x.rating === 'na').length };
    return <div className='space-y-3'>
        <div className='grid grid-cols-[auto_1fr] items-center gap-3 rounded-xl border border-line bg-panel p-3'>
            <Ring value={k.health ?? 0} label='Project health' />
            <div className='space-y-2'><Split parts={[{ label: 'On target', value: counts.good, tone: 'bg-brand' }, { label: 'Watch', value: counts.warn, tone: 'bg-amber-500' }, { label: 'Off target', value: counts.bad, tone: 'bg-danger' }, { label: 'No data', value: counts.na, tone: 'bg-line' }]} />
                <p className='text-[11px] text-soft'>{k.health === null ? 'No KPI can be rated yet.' : `Health ${k.health} from ${all.length - counts.na} rated KPIs. Tap a group to see how each KPI is calculated.`}</p></div>
        </div>
        {k.groups.map((g) => <div key={g.group} className='rounded-xl border border-line bg-panel'>
            <button type='button' onClick={() => setOpen(open === g.group ? '' : g.group)} aria-expanded={open === g.group} className='flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left'>
                <span className='text-sm font-semibold text-ink'>{g.group}</span>
                <span className='flex gap-1'>{g.kpis.map((x) => <span key={x.code} aria-label={`${x.label}: ${RATE[x.rating].label}`} className={`inline-block h-2.5 w-2.5 rounded-full ${RATE[x.rating].dot}`} />)}</span>
            </button>
            <ul className='grid grid-cols-2 gap-2 px-3 pb-3'>{g.kpis.map((x) => <li key={x.code} className='rounded-lg border border-line p-2'>
                <p className='text-[11px] text-muted'>{x.label}</p>
                <p className={`text-base font-bold tabular-nums ${RATE[x.rating].text}`}>{fmtKpi(x, cur)}</p>
                <p className='text-[10px] text-soft'>{RATE[x.rating].label} · target {x.target}</p>
                {open === g.group && <p className='mt-1 text-[10px] text-muted'>{x.definition}</p>}
            </li>)}</ul>
        </div>)}
    </div>;
}

// ----- Project: progress dashboard -----

export function ProgressDashboard({ d }: { d: Detail }) {
    const pr = d.kpi.progress, e = d.evm, t = pr.tasks;
    return <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-2'>
            <Tile label='Work complete (earned value)' value={`${e?.percentComplete ?? 0}%`} sub={`SPI ${e?.spi ?? '—'}`} rating={e?.spi == null ? undefined : e.spi >= 0.95 ? 'good' : e.spi >= 0.85 ? 'warn' : 'bad'} />
            <Tile label='Tasks overdue' value={String(t.overdue)} sub={`${t.total} tasks in the plan`} rating={t.total ? (t.overdue ? 'bad' : 'good') : undefined} />
            <Tile label='Milestones' value={`${pr.milestones.done}/${pr.milestones.total}`} sub={`${pr.milestones.overdue} overdue · on-time ${pr.milestoneOnTimeRate ?? '—'}%`} rating={pr.milestones.overdue ? 'bad' : undefined} />
            <Tile label='Task completion rate' value={pr.taskCompletionRate === null ? '—' : `${pr.taskCompletionRate}%`} sub='done by planned date' rating={pr.taskCompletionRate === null ? undefined : pr.taskCompletionRate >= 90 ? 'good' : pr.taskCompletionRate >= 75 ? 'warn' : 'bad'} />
        </div>
        <Panel title='Task status'><Split parts={[{ label: 'Completed', value: t.completed, tone: 'bg-brand' }, { label: 'In progress', value: t.inProgress, tone: 'bg-brand/50' }, { label: 'Not started', value: t.notStarted, tone: 'bg-line' }]} />
            {t.overdue > 0 && <p className='text-xs text-danger'>{t.overdue} of them are past their planned finish.</p>}</Panel>
        <Panel title='Progress by WBS element' note='Budget-weighted % complete of the tasks in each element.'><Bars rows={pr.wbs.map((w) => ({ label: `${w.code} ${w.name}`, value: w.percent, sub: `${w.tasks} tasks` }))} max={100} fmt={(v) => `${v}%`} /></Panel>
        <Panel title='Weekly trend' note='Tasks due and tasks completed in each of the last 8 weeks.'>
            <Lines points={pr.weeks.map((w) => ({ month: w.week, due: w.due, completed: w.completed }))} series={[{ key: 'due', label: 'Due', cls: 'stroke-muted', dash: true }, { key: 'completed', label: 'Completed', cls: 'stroke-brand' }]} cur='' />
        </Panel>
        {pr.log.length > 1 && <Panel title='% complete over time'><Lines points={pr.log.map((x) => ({ date: x.date, percent: x.percent }))} series={[{ key: 'percent', label: '% complete', cls: 'stroke-brand' }]} cur='' /></Panel>}
        <Panel title={`Overdue (${pr.late.length})`}>{pr.late.length ? <ul className='space-y-1 text-xs'>{pr.late.map((x) => <li key={x.id} className='flex justify-between gap-2'><span className='text-ink'>{x.milestone ? '◆ ' : ''}{x.id} {x.name} · {x.progress}%</span><span className='shrink-0 text-danger'>{x.daysLate} d late</span></li>)}</ul> : <p className='text-xs text-muted'>Nothing overdue.</p>}</Panel>
        <Panel title='Next 30 days'>{pr.upcoming.length ? <ul className='space-y-1 text-xs'>{pr.upcoming.map((x) => <li key={x.id} className='flex justify-between gap-2'><span className='text-ink'>{x.milestone ? '◆ ' : ''}{x.id} {x.name} · {x.progress}%</span><span className='shrink-0 text-soft'>{x.end}</span></li>)}</ul> : <p className='text-xs text-muted'>Nothing due in the next 30 days.</p>}</Panel>
    </div>;
}

// ----- Project: cost dashboard -----

export function CostDashboard({ d }: { d: Detail }) {
    const c = d.cost, b = c.budget, cur = d.project.currency, e = d.evm;
    const cols = useMemo<Array<Column<Detail['cost']['byContract'][number]>>>(() => [
        { key: 'code', label: 'Contract', value: (r) => r.code, className: 'font-mono whitespace-nowrap' },
        { key: 'title', label: 'Title', value: (r) => r.title },
        { key: 'sum', label: 'Amount', type: 'number', value: (r) => r.sum, render: (r) => money(r.sum, cur) },
        { key: 'revised', label: 'Revised', type: 'number', value: (r) => r.revisedSum, render: (r) => money(r.revisedSum, cur) },
        { key: 'var', label: 'Variations %', type: 'number', value: (r) => r.variationPct },
        { key: 'cert', label: 'Certified', type: 'number', value: (r) => r.certified, render: (r) => money(r.certified, cur) },
        { key: 'paid', label: 'Paid', type: 'number', value: (r) => r.paid, render: (r) => money(r.paid, cur) },
        { key: 'ret', label: 'Retention held', type: 'number', value: (r) => r.retention, render: (r) => money(r.retention, cur), hidden: true },
    ], [cur]);
    return <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-2'>
            <Tile label='Working budget' value={money(b.working, cur, true)} sub={`contingency left ${money(b.contingencyLeft, cur, true)}`} />
            <Tile label='Budget utilization' value={c.utilization === null ? '—' : `${c.utilization}%`} sub={`committed ${money(b.committed, cur, true)}`} rating={c.utilization === null ? undefined : c.utilization > 100 ? 'bad' : c.utilization > 90 ? 'warn' : 'good'} />
            <Tile label='Forecast final cost' value={money(b.forecast, cur, true)} sub={`${b.overrun ? 'over' : 'under'} by ${money(Math.abs(b.working - b.forecast), cur, true)}`} rating={b.overrun ? 'bad' : 'good'} />
            <Tile label='CPI · CV' value={e?.cpi == null ? '—' : String(e.cpi)} sub={e ? `CV ${money(e.ev - e.ac, cur, true)} · EAC ${money(e.eac, cur, true)}` : 'No schedule'} rating={e?.cpi == null ? undefined : e.cpi >= 0.95 ? 'good' : e.cpi >= 0.85 ? 'warn' : 'bad'} />
        </div>
        <Panel title='S-curve: planned, earned and actual' note='Planned value from the baseline; earned value and actual cost from the daily snapshots.'>
            <Lines points={c.curve} cur={cur} series={[{ key: 'pv', label: 'Planned value', cls: 'stroke-muted', dash: true }, { key: 'ev', label: 'Earned value', cls: 'stroke-brand' }, { key: 'ac', label: 'Actual cost', cls: 'stroke-ink' }]} />
        </Panel>
        <Panel title='Budget against commitment by WBS' note='Top-level sub-projects. Red bars are over their budget.'>
            <Bars rows={c.byWbs.map((w) => ({ label: `${w.code} ${w.name}`, value: Math.max(w.committed, w.actual), sub: `budget ${money(w.budget, cur, true)} · committed ${money(w.committed, cur, true)} · actual ${money(w.actual, cur, true)}`, tone: w.variance < 0 ? 'bg-danger' : 'bg-brand' }))}
                max={Math.max(1, ...c.byWbs.map((w) => Math.max(w.budget, w.committed, w.actual)))} fmt={(v) => money(v, cur, true)} />
        </Panel>
        <Panel title='Budget build-up'>
            <dl className='space-y-1 text-sm'>{([['Base budget', b.base], ['Less contingency held', -b.contingency], ['Contingency drawn', b.drawn], ['Approved budget changes', b.added], ['Working budget', b.working], ['Committed', b.committed], ['Pending variations', b.pendingVariations], ['Claims exposure', b.claimsExposure], ['Forecast final cost', b.forecast], ['Paid', b.paid], ['Retention held', b.retentionHeld]] as const)
                .map(([l, v]) => <div key={l} className='flex justify-between gap-2'><dt className='text-soft'>{l}</dt><dd className='tabular-nums text-ink'>{money(v, cur)}</dd></div>)}</dl>
        </Panel>
        <Panel title='Cash flow' note='Cumulative certified and paid by month.'>
            <Lines points={c.cashflow} cur={cur} series={[{ key: 'cumCertified', label: 'Certified', cls: 'stroke-muted', dash: true }, { key: 'cumPaid', label: 'Paid', cls: 'stroke-brand' }]} />
        </Panel>
        {c.byContract.length > 0 && <div className='h-[55dvh]'><RichTable id='prj.costdash.contracts' title='Contracts' fileName={`MEMS_${d.project.id}_contract_costs`} columns={cols} rows={c.byContract} rowKey={(r) => r.code} height='h-full' mobileRecordFields={['code', 'title', 'revised', 'paid']} /></div>}
    </div>;
}

// ----- Project: closure trackers (actions, near misses, risk breakdown, every register) -----

export function NearMissPanel({ d }: { d: Detail }) {
    const nm = d.kpi.nearMiss, h = d.hse;
    const pyramid = [{ label: 'Fatalities and lost time', value: h.lti }, { label: 'Other recordable', value: Math.max(0, h.recordable - h.lti) }, { label: 'First aid', value: nm.firstAid }, { label: 'Near misses and unsafe observations', value: nm.nearMisses }];
    return <Panel title='Near-miss tracker' note={`Near misses per recordable incident: ${nm.ratio ?? (nm.nearMisses ? `${nm.nearMisses} (no recordable)` : '—')}. More near-miss reports with fewer injuries is a healthy reporting culture.`}>
        <Bars rows={pyramid.map((p, i) => ({ label: p.label, value: p.value, tone: i < 2 ? 'bg-danger' : 'bg-brand' }))} />
        <Lines points={nm.weeks.map((w) => ({ month: w.week, near: w.near, all: w.all }))} cur='' series={[{ key: 'all', label: 'All incidents', cls: 'stroke-muted', dash: true }, { key: 'near', label: 'Near misses', cls: 'stroke-brand' }]} />
    </Panel>;
}
export function RiskPanel({ d }: { d: Detail }) {
    const r = d.kpi.risk;
    return <Panel title='Risk breakdown' note={`${r.open} open · ${r.high} high · exposure ${r.exposure} · closure rate ${r.closureRate ?? '—'}% · response readiness ${r.responseReadiness ?? '—'}%`}>
        <div className='grid grid-cols-2 gap-3'><Heat grid={r.heat} title='Inherent' /><Heat grid={r.residual} title='Residual' /></div>
        {r.byCategory.length > 0 && <Bars rows={r.byCategory.map((c) => ({ label: c.label, value: c.open, sub: `${c.high} high · ${c.closed} closed`, tone: c.high ? 'bg-danger' : 'bg-brand' }))} />}
        {r.top.length > 0 && <ul className='space-y-1 text-xs'>{r.top.map((x) => <li key={x.code} className='flex justify-between gap-2'><span className='text-ink'>{x.code} {x.title}</span><span className={`shrink-0 ${x.score >= 15 ? 'text-danger' : 'text-soft'}`}>{x.score} · {x.owner}</span></li>)}</ul>}
    </Panel>;
}
export function ClosureTrackers({ d }: { d: Detail }) {
    const cols = useMemo<Array<Column<ClosureRow>>>(() => [
        { key: 'label', label: 'Tracker', value: (r) => r.label },
        { key: 'summary', label: 'Status', value: (r) => `${r.open} open of ${r.total}${r.avgDaysToClose !== null ? ` · closes in ${r.avgDaysToClose} days on average` : ''}` },
        { key: 'total', label: 'Total', type: 'number', value: (r) => r.total, hidden: true },
        { key: 'open', label: 'Open', type: 'number', value: (r) => r.open },
        { key: 'overdue', label: 'Overdue', type: 'number', value: (r) => r.overdue, render: (r) => <span className={r.overdue ? 'font-semibold text-danger' : ''}>{r.overdue}</span> },
        { key: 'rate', label: 'Closure rate %', type: 'number', value: (r) => r.closureRate },
        { key: 'ontime', label: 'Closed on time %', type: 'number', value: (r) => r.onTimeRate },
        { key: 'avg', label: 'Average days to close', type: 'number', value: (r) => r.avgDaysToClose },
        { key: 'oldest', label: 'Oldest open (days)', type: 'number', value: (r) => r.oldestOpenDays, hidden: true },
    ], []);
    const actions = d.closure.find((x) => x.type === 'action');
    const overdueActions = d.entries.filter((e) => e.type === 'action' && e.status === 'open' && String(e.data.due) < new Date().toISOString().slice(0, 10));
    return <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-2'>
            <Tile label='Action closure rate' value={actions?.closureRate == null ? '—' : `${actions.closureRate}%`} sub={`${actions?.open ?? 0} open · ${actions?.overdue ?? 0} overdue`} rating={actions?.closureRate == null ? undefined : actions.closureRate >= 90 ? 'good' : actions.closureRate >= 70 ? 'warn' : 'bad'} />
            <Tile label='Actions closed on time' value={actions?.onTimeRate == null ? '—' : `${actions.onTimeRate}%`} sub={actions?.avgDaysToClose == null ? 'none closed yet' : `${actions.avgDaysToClose} days on average`} />
        </div>
        <div className='h-[55dvh]'><RichTable id='prj.closure' title='Closure trackers' fileName={`MEMS_${d.project.id}_closure_trackers`} columns={cols} rows={d.closure} rowKey={(r) => r.type} height='h-full' mobileRecordFields={['label', 'summary', 'overdue', 'rate', 'ontime']} /></div>
        {overdueActions.length > 0 && <Panel title={`Overdue actions (${overdueActions.length})`}><ul className='space-y-1 text-xs'>{overdueActions.map((e) => <li key={e.code} className='flex justify-between gap-2'><span className='text-ink'>{e.code} {String(e.data.title)}</span><span className='shrink-0 text-danger'>due {String(e.data.due)}</span></li>)}</ul></Panel>}
        <NearMissPanel d={d} />
        <RiskPanel d={d} />
    </div>;
}

// ----- Portfolio dashboard -----

let lastSection = '';
export function PortfolioDashboard({ refData, onOpen }: { refData: Reference; onOpen: (id: string) => void }) {
    const q = useLoad(() => prjCall<Portfolio>('portfolio', {}), []), [section, setSection] = useState(lastSection);
    const cur = refData.currency;
    const cols = useMemo<Array<Column<Portfolio['projects'][number]>>>(() => [
        { key: 'id', label: 'Project', value: (r) => r.id, className: 'font-mono whitespace-nowrap' },
        { key: 'name', label: 'Name', value: (r) => r.name },
        { key: 'phase', label: 'Phase', value: (r) => phaseName(refData, r.phase) },
        { key: 'allocated', label: `Allocated (${cur})`, type: 'number', value: (r) => r.allocated, render: (r) => money(r.allocated, r.currency || cur, true) },
        { key: 'health', label: 'Health', type: 'number', value: (r) => r.health, render: (r) => r.health === null ? '—' : <span className={r.health >= 80 ? '' : r.health >= 60 ? 'text-amber-700' : 'text-danger'}>{r.health}</span> },
        { key: 'percent', label: '% complete', type: 'number', value: (r) => r.percent },
        { key: 'spi', label: 'SPI', type: 'number', value: (r) => r.spi },
        { key: 'cpi', label: 'CPI', type: 'number', value: (r) => r.cpi },
        { key: 'variance', label: `Budget − forecast (${cur})`, type: 'number', value: (r) => r.variance, render: (r) => <span className={r.variance < 0 ? 'text-danger' : ''}>{money(r.variance, r.currency || cur, true)}</span> },
        { key: 'overdue', label: 'Tasks overdue', type: 'number', value: (r) => r.tasks.overdue },
        { key: 'risks', label: 'High risks', type: 'number', value: (r) => r.highRisks },
        { key: 'actions', label: 'Actions overdue', type: 'number', value: (r) => r.actionsOverdue },
        { key: 'manager', label: 'Project manager', value: (r) => r.manager, hidden: true },
        { key: 'red', label: 'Off-target KPIs', value: (r) => r.redKpis.join(', '), hidden: true },
    ], [refData, cur]);
    if (q.loading && !q.data) return <Spinner />;
    if (q.error || !q.data) return <Alert tone='error'>{q.error || 'Could not load the portfolio.'}</Alert>;
    const full = q.data, inside = (id: string) => { if (!section) return true; const by = new Map(full.nodes.map((n) => [n.id, n])); for (let c = by.get(id), i = 0; c && i < 20; c = by.get(c.parentId), i++) if (c.id === section) return true; return false; };
    // Everything below follows the section chosen here.
    const projects = full.projects.filter((x) => inside(x.nodeId) && !x.test), ids = new Set(projects.map((x) => x.id)), live = projects.filter((x) => x.live), add = (f: (x: Portfolio['projects'][number]) => number) => Math.round(live.reduce((s, x) => s + f(x), 0) * 100) / 100, rated = live.filter((x) => x.health !== null);
    const p = { ...full, projects, milestones: full.milestones.filter((m) => ids.has(m.project)), risks: full.risks.filter((r) => ids.has(r.project)), byPhase: full.byPhase.map((x) => ({ phase: x.phase, count: live.filter((y) => y.phase === x.phase).length })) };
    const t = { projects: projects.length, live: live.length, working: add((x) => x.working), allocated: add((x) => x.allocated), committed: add((x) => x.committed), actual: add((x) => x.actual), forecast: add((x) => x.forecast), tasks: add((x) => x.tasks.total), tasksOverdue: add((x) => x.tasks.overdue), tasksDone: add((x) => x.tasks.completed), tasksInProgress: add((x) => x.tasks.inProgress), milestonesOverdue: add((x) => x.milestonesOverdue), highRisks: add((x) => x.highRisks), actionsOpen: add((x) => x.actionsOpen), actionsOverdue: add((x) => x.actionsOverdue), nearMisses: add((x) => x.nearMisses), pendingApprovals: add((x) => x.pendingApprovals), health: rated.length ? Math.round(rated.reduce((s, x) => s + (x.health ?? 0), 0) / rated.length) : null };
    const ideas = full.ideas.filter((x) => inside(x.nodeId)), flow = STEPS.filter((s) => !['Idea', 'Active project'].includes(s.label)).map((s) => { const own = ideas.filter((x) => (s.at as string[]).includes(x.status)); return { label: s.label, value: own.length, sub: own.length ? money(own.reduce((a, x) => a + x.value, 0), cur, true) : undefined }; }), attention = [...live].filter((x) => (x.health !== null && x.health < 60) || x.variance < 0 || x.milestonesOverdue > 0 || !x.allocated).sort((a, b) => (a.health ?? 50) - (b.health ?? 50)).slice(0, 8), depth = (n: Portfolio['nodes'][number]) => { let i = 0; for (let c = full.nodes.find((x) => x.id === n.parentId); c && i < 12; c = full.nodes.find((x) => x.id === c!.parentId)) i++; return i; }, tree: Portfolio['nodes'] = []; const walk = (id: string) => full.nodes.filter((n) => n.parentId === id).sort((a, b) => a.code.localeCompare(b.code)).forEach((n) => { tree.push(n); walk(n.id); }); walk('');
    const ranked = [...live].filter((x) => x.value !== null && x.urgency !== null);
    return <div className='space-y-3'>
        <div className='sticky top-0 z-10 bg-page pb-2'><SelectField label='Section' hideLabel value={section} onChange={(e) => { lastSection = e.target.value; setSection(e.target.value); }}><option value=''>Whole organization</option>{tree.map((n) => <option key={n.id} value={n.id}>{'  '.repeat(depth(n))}{n.code} {n.name}</option>)}</SelectField></div>
        <Panel title='On the way to a project'><Bars rows={flow} /></Panel>
        {attention.length > 0 && <Panel title={`Needs attention (${attention.length})`}><ul className='divide-y divide-line'>{attention.map((x) => <li key={x.id}><button type='button' onClick={() => onOpen(x.id)} className='flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left'><span className='min-w-0'><span className='block break-words text-sm font-semibold text-ink'>{x.name}</span><span className='block text-xs text-muted'>{[!x.allocated && 'No budget allocated', x.variance < 0 && 'Forecast over budget', x.milestonesOverdue > 0 && `${x.milestonesOverdue} milestones late`, ...x.redKpis.slice(0, 2)].filter(Boolean).join(', ')}</span></span><span className={`shrink-0 text-lg font-bold ${x.health === null ? 'text-muted' : x.health >= 60 ? 'text-ink' : 'text-danger'}`}>{x.health ?? '—'}</span></button></li>)}</ul></Panel>}
        <div className='grid grid-cols-2 gap-2 lg:grid-cols-4'>
            <Tile label='Live projects' value={String(t.live)} sub={`${t.projects} in total · ${t.pendingApprovals} awaiting approval`} />
            <Tile label='Portfolio health' value={t.health === null ? '—' : String(t.health)} sub='average of project KPI health' rating={t.health === null ? undefined : t.health >= 80 ? 'good' : t.health >= 60 ? 'warn' : 'bad'} />
            <Tile label='Budget allocated' value={money(t.allocated, cur, true)} sub={`ordered ${money(t.committed, cur, true)}, spent ${money(t.actual, cur, true)}`} />
            <Tile label='Forecast final cost' value={money(t.forecast, cur, true)} sub={t.forecast > t.working ? 'over the working budgets' : 'within the working budgets'} rating={t.forecast > t.working ? 'bad' : 'good'} />
            <Tile label='Tasks overdue' value={String(t.tasksOverdue)} sub={`${t.tasksDone} done · ${t.tasksInProgress} in progress of ${t.tasks}`} rating={t.tasks ? (t.tasksOverdue ? 'bad' : 'good') : undefined} />
            <Tile label='Milestones overdue' value={String(t.milestonesOverdue)} rating={t.milestonesOverdue ? 'bad' : 'good'} />
            <Tile label='High risks open' value={String(t.highRisks)} rating={t.highRisks ? 'warn' : 'good'} />
            <Tile label='Actions overdue' value={String(t.actionsOverdue)} sub={`${t.actionsOpen} open · ${t.nearMisses} near misses reported`} rating={t.actionsOverdue ? 'bad' : 'good'} />
        </div>
        <Panel title='Projects by phase'><Bars rows={p.byPhase.map((x) => ({ label: phaseName(refData, x.phase), value: x.count }))} /></Panel>
        <Panel title='Over and under spending' note='Working budget minus forecast final cost. Red is a forecast overrun.'>
            <Bars rows={live.map((x) => ({ label: `${x.id} ${x.name}`, value: x.variance, tone: x.variance < 0 ? 'bg-danger' : 'bg-brand', sub: `forecast ${money(x.forecast, x.currency || cur, true)} of ${money(x.working, x.currency || cur, true)}` }))} fmt={(v) => money(v, cur, true)} />
        </Panel>
        <Panel title='Prioritization: value against urgency' note='From the idea screening (strategic alignment and value; urgency). High value and high urgency first.'>
            {ranked.length ? <div className='relative h-56 rounded-lg border border-line' role='img' aria-label='Value against urgency'>
                <div className='absolute inset-x-0 top-1/2 border-t border-dashed border-line' /><div className='absolute inset-y-0 left-1/2 border-l border-dashed border-line' />
                <span className='absolute right-1 top-1 text-[10px] text-muted'>Do first</span><span className='absolute bottom-1 left-1 text-[10px] text-muted'>Later</span>
                {ranked.map((x) => <button key={x.id} type='button' onClick={() => onOpen(x.id)} title={x.name} className='absolute flex h-7 min-w-7 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-semibold text-onbrand'
                    style={{ left: `${((x.urgency ?? 1) - 1) / 4 * 88 + 6}%`, bottom: `${((x.value ?? 1) - 1) / 4 * 82 + 6}%` }}>{x.id.slice(-3)}</button>)}
                <span className='absolute bottom-1 right-1 text-[10px] text-muted'>urgency →</span><span className='absolute left-1 top-1 text-[10px] text-muted'>value ↑</span>
            </div> : <p className='text-xs text-muted'>No screened projects yet.</p>}
        </Panel>
        <Panel title='Milestones across projects' note='Overdue first, then the coming year.'>{p.milestones.length ? <ul className='space-y-1 text-xs'>{p.milestones.map((m) => <li key={m.project + m.id} className='flex justify-between gap-2'><button type='button' onClick={() => onOpen(m.project)} className='min-w-0 truncate text-left text-ink'>◆ {m.name} · {m.projectName}</button><span className={`shrink-0 ${m.overdue ? 'text-danger' : 'text-soft'}`}>{m.date}{m.overdue ? ' overdue' : ''}</span></li>)}</ul> : <p className='text-xs text-muted'>No open milestones.</p>}</Panel>
        <Panel title='Workload across projects' note='Remaining planned hours on tasks and open actions per person. Balance before you overload.'>
            {p.workload.length ? <Bars rows={p.workload.map((w) => ({ label: w.name, value: w.hours, sub: `${w.actions} open actions${w.overdue ? ` · ${w.overdue} overdue` : ''}`, tone: w.overdue ? 'bg-danger' : 'bg-brand' }))} fmt={(v) => `${v} h`} /> : <p className='text-xs text-muted'>No resources assigned yet.</p>}
        </Panel>
        <Panel title='Cross-project risks' note='Open risks scoring 12 or more.'>{p.risks.length ? <ul className='space-y-1 text-xs'>{p.risks.map((r) => <li key={r.project + r.code} className='flex justify-between gap-2'><button type='button' onClick={() => onOpen(r.project)} className='min-w-0 truncate text-left text-ink'>{r.code} {r.title} · {r.projectName}</button><span className={`shrink-0 ${r.score >= 15 ? 'text-danger' : 'text-soft'}`}><AlertTriangle aria-hidden className='inline h-3 w-3' /> {r.score}</span></li>)}</ul> : <p className='text-xs text-muted'>No high risks open.</p>}</Panel>
        <div className='h-[60dvh]'><RichTable id='prj.portfolio' title='All projects' fileName='MEMS_project_portfolio' columns={cols} rows={p.projects} rowKey={(r) => r.id} height='h-full' onRowClick={(r) => onOpen(r.id)} mobileRecordFields={['id', 'name', 'health', 'percent', 'variance']} /></div>
    </div>;
}
