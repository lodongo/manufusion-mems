import { AlertTriangle, Info, ShieldAlert } from 'lucide-react';
import { Panel, fmtDate, money } from '../astPlanning/common';
import { ClassChip } from '../astPlanning/common';
import { Bars, Lines, Tile } from '../prj/Dashboards';
import { gradeLabel, type CareView } from './types';
import type { Section } from './AssetCare';
import AssetIdentity from '../assetControl/AssetIdentity';

// The asset dashboard: lifecycle, criticality, condition, custody, value, maintenance and reliability at a glance, with
// the alerts that need action. Every tile opens its section.

const ALERT_ICON = { warn: AlertTriangle, danger: ShieldAlert, info: Info } as const;
const ALERT_TONE = { warn: 'text-amber-700', danger: 'text-danger', info: 'text-soft' } as const;

/** Each valuation holds until the next one, so it shows as a step line beside the carrying amount. */
export function withValuations(schedule: Array<{ year: number; closing: number; additions: number }>, valuations: Array<{ date: string; concluded: number }>, cost0?: number) {
    let fair: number | null = null, gross = cost0 ?? 0;
    return schedule.map((y) => {
        const v = [...valuations].filter((x) => Number(x.date.slice(0, 4)) === y.year).pop();
        if (v) fair = v.concluded;
        gross += y.additions;
        return { date: String(y.year), carrying: y.closing, fair, cost: gross };
    });
}

export default function AssetOverview({ v, go }: { v: CareView; go: (s: Section) => void }) {
    const cur = v.currency, val = v.value, b = val?.book, m = v.maintenance, rel = v.reliability;
    const pending = v.records.filter((r) => r.actions.some((a) => a.key));
    const tile = (s: Section, node: React.ReactNode) => <button type='button' onClick={() => go(s)} className='min-w-0 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>{node}</button>;
    return <div className='space-y-3'>
        <section className='flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-3 text-xs text-soft'>
            {v.asset.lifecycle && <span className='flex items-center gap-1.5 text-ink'><span aria-hidden className='h-2.5 w-2.5 rounded-full' style={{ background: v.asset.lifecycle.color }} />{v.asset.lifecycle.label}</span>}
            <span className='flex items-center gap-1'>Criticality <ClassChip cls={v.criticality.cls} />{v.criticality.reviewDue ? ` review by ${fmtDate(v.criticality.reviewDue)}` : ''}</span>
            <span>{v.asset.className}</span><span>{v.asset.nodeName}</span>{v.asset.workCenterCode && <span>Equipment {v.asset.workCenterCode}</span>}
        </section>
        <AssetIdentity v={v} />
        {v.alerts.length > 0 && <section aria-label='Alerts' className='space-y-1 rounded-xl border border-line bg-panel p-3'>
            {v.alerts.map((a, i) => { const I = ALERT_ICON[a.tone]; return <button key={i} type='button' onClick={() => go(a.tab as Section)} className={`flex min-h-9 w-full items-start gap-2 text-left text-xs ${ALERT_TONE[a.tone]}`}><I aria-hidden className='mt-0.5 h-4 w-4 shrink-0' />{a.text}</button>; })}
        </section>}
        {pending.length > 0 && <section className='rounded-xl border-2 border-brand bg-panel p-3'>
            <p className='text-sm font-semibold text-ink'>Waiting for you ({pending.length})</p>
            <ul className='mt-1 space-y-1'>{pending.map((r) => <li key={r.code}><button type='button' onClick={() => go((r.type === 'basis' ? 'valuation' : r.type) as Section)} className='min-h-9 text-left text-xs text-brand underline'>{r.code}: {r.actions.filter((a) => a.key).map((a) => a.label).join(', ')}</button></li>)}</ul>
        </section>}
        <div className='grid grid-cols-2 gap-2 md:grid-cols-4'>
            {tile('condition', <Tile label='Condition' value={v.condition ? `${v.condition.grade} · ${gradeLabel(v.condition.grade)}` : '—'} sub={v.condition ? `${fmtDate(v.condition.date)} · ${v.condition.rul} y remaining` : 'Not assessed'} rating={!v.condition ? 'na' : (v.condition.grade ?? 0) >= 4 ? 'bad' : (v.condition.grade ?? 0) === 3 ? 'warn' : 'good'} />)}
            {tile('custody', <Tile label='Custodian' value={v.custody?.custodian || '—'} sub={v.custody ? `${v.custody.status === 'active' ? 'Since' : 'Pending'} ${fmtDate(v.custody.from)} · ${v.custody.location}` : 'Not assigned'} rating={v.custody?.status === 'active' ? 'good' : 'na'} />)}
            {val ? <>
                {tile('valuation', <Tile label='Carrying amount' value={b ? money(b.carrying, cur, true) : '—'} sub={b ? `Cost ${money(b.grossCost, cur, true)} · ${Math.round(b.consumedPct)}% consumed` : 'Basis missing'} />)}
                {tile('valuation', <Tile label='Fair value' value={val.valuation ? money(val.valuation.concluded, cur, true) : '—'} sub={val.valuation ? `${fmtDate(val.valuation.date)}${val.revaluation.due ? ' · revaluation due' : ''}` : 'Not valued'} rating={val.valuation ? (val.revaluation.due ? 'warn' : 'good') : 'na'} />)}
                {tile('impairment', <Tile label='Impairment' value={val.impairment ? val.impairment.verdict.replace(/_/g, ' ') : '—'} sub={val.impairment ? fmtDate(val.impairment.date) : 'Not assessed'} rating={!val.impairment ? 'na' : val.impairment.verdict === 'impaired' ? 'bad' : 'good'} />)}
                {tile('valuation', <Tile label='Revenue contribution' value={val.revenue?.contribution ? money(val.revenue.contribution, cur, true) : '—'} sub={val.revenue ? `${val.revenue.share}% of ${val.revenue.costCenter}` : 'No cost center'} />)}
            </> : null}
            {tile('maintenance', <Tile label='Maintenance, 12 months' value={m ? money(m.kpis.cost12, cur, true) : '—'} sub={m ? `Breakdowns or repairs: ${m.kpis.incidents12}` : v.maintenanceNote} />)}
            {tile('maintenance', <Tile label='Open work' value={m ? `${m.kpis.openRequests} WR · ${m.kpis.openOrders} WO` : '—'} sub={rel?.availability ? `Availability ${Math.round(rel.availability * 10) / 10}%` : 'Availability not measured'} />)}
            {b && tile('valuation', <Tile label='Life' value={`${b.remainingLife.toFixed(1)} y left`} sub={`Age ${b.age.toFixed(1)} of ${b.usefulLife.toFixed(1)} y`} rating={b.usefulLife > 0 && b.remainingLife / b.usefulLife < 0.15 ? 'warn' : 'good'} />)}
        </div>
        {m && m.costByYear.length > 0 && <Panel title='Maintenance cost by year' note={cur}>
            <Bars rows={m.costByYear.slice(-6).map((y) => ({ label: String(y.year), value: y.total, sub: `Orders ${y.orders} · breakdowns or repairs ${y.incidents}` }))} fmt={(x) => money(x, cur, true)} />
        </Panel>}
        {b && val && <Panel title='Value over time' note={cur}>
            <Lines cur={cur} points={withValuations(b.schedule, val.valuations)} series={[{ key: 'carrying', label: 'Carrying amount', cls: 'stroke-brand' }, { key: 'fair', label: 'Valuation', cls: 'stroke-amber-500' }]} />
        </Panel>}
        {v.conditionTrend.length > 1 && <Panel title='Condition over time' note='Grade 1 very good to 5 very poor'>
            <Bars rows={v.conditionTrend.slice(-8).map((c) => ({ label: fmtDate(c.date), value: c.grade ?? 0, sub: `${c.rul} y remaining`, tone: (c.grade ?? 0) >= 4 ? 'bg-danger' : (c.grade ?? 0) === 3 ? 'bg-amber-500' : 'bg-brand' }))} max={5} />
        </Panel>}
    </div>;
}
