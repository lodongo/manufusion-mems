import { useMemo, useState } from 'react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert, SelectField } from '../../components/ui';
import { Segmented } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import { Spinner, useLoad } from '../../admin/kit';
import { ClassChip, Panel, money } from './common';

// Renewal forecast: when each asset in the asset base reaches its planned renewal (in-service year + useful life ×
// renewal %, brought forward by poor condition) and what it will cost then (recorded value escalated each year).

interface Row { tag: string; name: string; group: string; className: string; cls: string; lifecycle: string; age: number | null; lifeYears: number | null; endYear: number | null; remainingYears: number | null; renewalYear: number | null; cost: number | null; escalated: number | null; reporting: number | null; reason: string; priority: number; planSource: string }
interface Data { year: number; horizon: number; escalationPct: number; currency: { local: string; reporting: string; options: string[] }; byYear: Array<{ year: number; count: number; local: number; reporting: number; unvalued: number }>; rows: Row[]; gaps: { noDate: number; noLife: number; noValue: number }; serviceDateAttributes: string[] }

export default function Forecast({ base }: { base: 'organization_home' | 'organization_admin' }) {
    const [reporting, setReporting] = useState('');
    const [view, setView] = useState<'years' | 'assets'>('years');
    const { data, error, loading } = useLoad(() => callBackend<Data>('/api/org/ast/planning/forecast', reporting ? { reportingCurrency: reporting } : {}), [reporting]);
    const L = data?.currency.local ?? '', R = data?.currency.reporting ?? '';
    const columns = useMemo<Array<Column<Row>>>(() => [
        { key: 'tag', label: 'Asset tag', value: (r) => r.tag, className: 'font-mono whitespace-nowrap' },
        { key: 'name', label: 'Asset', value: (r) => r.name },
        { key: 'renewalYear', label: 'Renewal year', type: 'number', value: (r) => r.renewalYear },
        { key: 'cls', label: 'Criticality', value: (r) => r.cls, render: (r) => <ClassChip cls={r.cls} /> },
        { key: 'priority', label: 'Priority (0–100)', type: 'number', value: (r) => r.priority },
        { key: 'escalated', label: `Cost then (${L})`, type: 'number', value: (r) => r.escalated, render: (r) => money(r.escalated, L) },
        { key: 'reporting', label: `Cost then (${R})`, type: 'number', value: (r) => r.reporting, render: (r) => money(r.reporting, R), hidden: true },
        { key: 'age', label: 'Age (years)', type: 'number', value: (r) => r.age },
        { key: 'life', label: 'Useful life (years)', type: 'number', value: (r) => r.lifeYears },
        { key: 'remaining', label: 'Remaining life (years)', type: 'number', value: (r) => r.remainingYears, hidden: true },
        { key: 'reason', label: 'Why', value: (r) => r.reason },
        { key: 'source', label: 'Life from', value: (r) => r.planSource, hidden: true },
        { key: 'group', label: 'Broad category', value: (r) => r.group, hidden: true },
        { key: 'className', label: 'Asset class', value: (r) => r.className, hidden: true },
        { key: 'cost', label: `Value today (${L})`, type: 'number', value: (r) => r.cost, render: (r) => money(r.cost, L), hidden: true },
    ], [L, R]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the forecast.'}</Alert>;
    const max = Math.max(1, ...data.byYear.map((y) => y.local));
    const total = data.byYear.reduce((a, y) => a + y.local, 0);
    const totalR = data.byYear.reduce((a, y) => a + y.reporting, 0);
    return <div className='flex h-full min-h-0 flex-col gap-2'>
        <div className='flex shrink-0 items-center gap-2'>
            <div className='min-w-0 flex-1'><Segmented<'years' | 'assets'> label='Forecast view' value={view} onChange={setView} options={[{ value: 'years', label: 'By year' }, { value: 'assets', label: 'Assets', count: data.rows.length }]} /></div>
            <SelectField id='ast-forecast-rep' label='Reporting currency' hideLabel aria-label={`Reporting currency: ${R}`} value={R} className='w-24' onChange={(e) => setReporting(e.target.value)}>
                {data.currency.options.filter((c) => c !== L).map((c) => <option key={c} value={c}>{c}</option>)}
            </SelectField>
        </div>
        {view === 'years' ? <div className='min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain'>
            <Panel title={`Renewal need, next ${data.horizon} years`} note={`Escalated at ${data.escalationPct}% a year. Overdue renewals fall in ${data.year}.`}>
                <p className='text-sm text-ink'><b>{money(total, L)}</b> · {money(totalR, R)}</p>
                {data.byYear.map((y) => <div key={y.year} className='text-sm' title={`${y.count} assets · ${money(y.local, L)} · ${money(y.reporting, R)}`}>
                    <div className='flex items-baseline justify-between gap-2'><span className='text-ink'>{y.year} · {y.count} asset{y.count === 1 ? '' : 's'}</span><span className='tabular-nums text-ink'>{money(y.local, L, true)}</span></div>
                    <div className='mt-1 h-2 overflow-hidden rounded-full bg-page' aria-hidden><div className='h-full rounded-full bg-brand' style={{ width: `${y.local > 0 ? Math.max(2, (y.local / max) * 100) : 0}%` }} /></div>
                    <p className='text-xs text-muted'>{money(y.reporting, R)}{y.unvalued ? ` · ${y.unvalued} without a value` : ''}</p>
                </div>)}
            </Panel>
            <Panel title='Gaps in asset information' note='These assets are left out of the yearly totals until the data is recorded.'>
                <ul className='list-disc space-y-1 pl-5 text-sm text-ink'>
                    <li>{data.gaps.noDate} without an in-service date{data.serviceDateAttributes.length ? ` (read from ${data.serviceDateAttributes.join(', ')})` : ' (no date attribute found in the catalog)'}</li>
                    <li>{data.gaps.noLife} without a useful life (approve a lifecycle plan for their class)</li>
                    <li>{data.gaps.noValue} without a recorded value</li>
                </ul>
            </Panel>
        </div> : <div className='min-h-0 flex-1'>
            <RichTable id='ast.planning.forecast' title='Renewal forecast' fileName='MEMS_asset_renewal_forecast' columns={columns} rows={data.rows} rowKey={(r) => r.tag}
                onRowClick={(r) => navigate(`${base}/assets/${r.tag}`)} mobileRecordFields={['tag', 'name', 'renewalYear', 'cls', 'escalated']} empty='No assets in the asset base.' height='h-full' />
        </div>}
    </div>;
}
