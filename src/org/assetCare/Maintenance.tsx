import { useMemo, useState } from 'react';
import { Alert } from '../../components/ui';
import { Segmented } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import { Panel, money } from '../astPlanning/common';
import { Bars, Tile } from '../prj/Dashboards';
import { workspaceNavigate as navigate } from '../../lib/route';
import type { CareView, MaintView } from './types';

// Maintenance and reliability of the asset, read from Maintenance Management (which owns work execution): cost by
// year and by maintenance type, breakdowns and repairs by type, failure modes, reliability (MTBF, MTTR, availability
// from approved operating observations), open work requests and orders, the bill of materials and the spares used.

type View = 'overview' | 'requests' | 'orders' | 'history' | 'bom' | 'spares';
type Wo = MaintView['orders'][number];
type OpenWo = MaintView['openOrders'][number];
type OpenWr = MaintView['openRequests'][number];
type Bom = MaintView['bom'][number];
type Spare = MaintView['spares'][number];
type SpareSum = MaintView['sparesByMaterial'][number];
const h = (x: number | null | undefined, unit = 'h') => (x === null || x === undefined ? '—' : `${Math.round(x * 10) / 10} ${unit}`);

export default function MaintenanceSection({ v }: { v: CareView }) {
    const [view, setView] = useState<View>('overview');
    const m = v.maintenance, cur = v.currency;
    const woCols = useMemo<Array<Column<Wo>>>(() => [
        { key: 'id', label: 'Work order', value: (r) => r.id, className: 'font-mono whitespace-nowrap' },
        { key: 'date', label: 'Date', type: 'date', value: (r) => r.date },
        { key: 'type', label: 'Maintenance type', value: (r) => r.type },
        { key: 'reactive', label: 'Breakdown or repair', value: (r) => (r.reactive ? 'Yes' : 'No') },
        { key: 'title', label: 'Title', value: (r) => r.title },
        { key: 'stage', label: 'Stage', value: (r) => r.stage },
        { key: 'failureMode', label: 'Failure mode', value: (r) => r.failureMode, hidden: true },
        { key: 'hours', label: 'Hours', type: 'number', value: (r) => r.hours, hidden: true },
        { key: 'labour', label: 'Labour', type: 'number', value: (r) => r.labour, render: (r) => money(r.labour, cur), hidden: true },
        { key: 'spares', label: 'Spares', type: 'number', value: (r) => r.spares, render: (r) => money(r.spares, cur), hidden: true },
        { key: 'services', label: 'Services', type: 'number', value: (r) => r.services, render: (r) => money(r.services, cur), hidden: true },
        { key: 'total', label: 'Cost', type: 'number', value: (r) => r.total, render: (r) => money(r.total, cur) },
    ], [cur]);
    const openWoCols = useMemo<Array<Column<OpenWo>>>(() => [
        { key: 'id', label: 'Work order', value: (r) => r.id, className: 'font-mono whitespace-nowrap' }, { key: 'title', label: 'Title', value: (r) => r.title },
        { key: 'stage', label: 'Stage', value: (r) => r.stage }, { key: 'type', label: 'Type', value: (r) => r.type }, { key: 'priority', label: 'Priority', value: (r) => r.priority },
        { key: 'scheduledStart', label: 'Scheduled start', type: 'date', value: (r) => r.scheduledStart }, { key: 'ageDays', label: 'Age (days)', type: 'number', value: (r) => r.ageDays },
    ], []);
    const wrCols = useMemo<Array<Column<OpenWr>>>(() => [
        { key: 'id', label: 'Work request', value: (r) => r.id, className: 'font-mono whitespace-nowrap' }, { key: 'title', label: 'Title', value: (r) => r.title },
        { key: 'status', label: 'Status', value: (r) => r.status.replace(/_/g, ' ') }, { key: 'priority', label: 'Priority', value: (r) => r.priority },
        { key: 'created', label: 'Raised', type: 'date', value: (r) => r.created }, { key: 'ageDays', label: 'Age (days)', type: 'number', value: (r) => r.ageDays },
    ], []);
    const bomCols = useMemo<Array<Column<Bom>>>(() => [
        { key: 'component', label: 'Component', value: (r) => r.component, className: 'font-mono' }, { key: 'description', label: 'Description', value: (r) => r.description },
        { key: 'quantity', label: 'Quantity', type: 'number', value: (r) => r.quantity }, { key: 'unit', label: 'Unit', value: (r) => r.unit },
        { key: 'owner', label: 'Equipment or assembly', value: (r) => r.owner }, { key: 'bom', label: 'Bill of materials', value: (r) => `${r.bom} v${r.version}` },
        { key: 'status', label: 'BOM status', value: (r) => r.status }, { key: 'installed', label: 'Installations recorded', type: 'number', value: (r) => r.installed, hidden: true },
    ], []);
    const spareCols = useMemo<Array<Column<Spare>>>(() => [
        { key: 'date', label: 'Date', type: 'date', value: (r) => r.date }, { key: 'wo', label: 'Work order', value: (r) => r.wo, className: 'font-mono whitespace-nowrap' },
        { key: 'material', label: 'Material', value: (r) => r.material, className: 'font-mono' }, { key: 'description', label: 'Description', value: (r) => r.description },
        { key: 'qty', label: 'Quantity', type: 'number', value: (r) => r.qty }, { key: 'uom', label: 'Unit', value: (r) => r.uom },
        { key: 'unitCost', label: 'Unit cost', type: 'number', value: (r) => r.unitCost, render: (r) => money(r.unitCost, cur), hidden: true },
        { key: 'value', label: 'Value', type: 'number', value: (r) => r.value, render: (r) => money(r.value, cur) },
    ], [cur]);
    const sumCols = useMemo<Array<Column<SpareSum>>>(() => [
        { key: 'material', label: 'Material', value: (r) => r.material, className: 'font-mono' }, { key: 'description', label: 'Description', value: (r) => r.description },
        { key: 'qty', label: 'Quantity used', type: 'number', value: (r) => r.qty }, { key: 'uom', label: 'Unit', value: (r) => r.uom },
        { key: 'orders', label: 'Work orders', type: 'number', value: (r) => r.orders }, { key: 'value', label: 'Value', type: 'number', value: (r) => r.value, render: (r) => money(r.value, cur) },
    ], [cur]);
    const [sparesBy, setSparesBy] = useState<'material' | 'line'>('material');
    if (!m) return <Alert tone='info'>{v.maintenanceNote || 'Maintenance data is not available.'}</Alert>;
    const k = m.kpis, rel = v.reliability;
    const table = (node: React.ReactNode) => <div className='h-[62dvh]'>{node}</div>;
    return <div className='space-y-3'>
        <Segmented<View> label='Maintenance views' value={view} onChange={setView} options={[
            { value: 'overview', label: 'Dashboard' }, { value: 'requests', label: 'Open requests', count: m.openRequests.length }, { value: 'orders', label: 'Open orders', count: m.openOrders.length },
            { value: 'history', label: 'All work orders', count: m.orders.length }, { value: 'bom', label: 'BOM', count: m.bom.length }, { value: 'spares', label: 'Spares used', count: m.sparesByMaterial.length },
        ]} />
        {v.maintenanceNote && <p className='text-xs text-muted'>{v.maintenanceNote}</p>}
        {view === 'overview' && <>
            <div className='grid grid-cols-2 gap-2 md:grid-cols-4'>
                <Tile label='Maintenance cost, 12 months' value={money(k.cost12, cur, true)} sub={k.avgAnnual !== null ? `Average ${money(k.avgAnnual, cur, true)} a year` : undefined} />
                <Tile label='Cost as % of replacement value' value={k.costToRavPct === null ? '—' : `${k.costToRavPct}%`} sub='Benchmark 2–3% for plant' rating={k.costToRavPct === null ? 'na' : k.costToRavPct <= 3 ? 'good' : k.costToRavPct <= 5 ? 'warn' : 'bad'} />
                <Tile label='Planned work share' value={k.plannedPct === null ? '—' : `${k.plannedPct}%`} sub='Closed orders, 12 months (target ≥ 80%)' rating={k.plannedPct === null ? 'na' : k.plannedPct >= 80 ? 'good' : k.plannedPct >= 60 ? 'warn' : 'bad'} />
                <Tile label='Breakdowns and repairs, 12 months' value={String(k.incidents12)} sub={`${k.orders12} work orders · ${k.repeatModes} repeat failure modes`} rating={k.incidents12 === 0 ? 'good' : k.repeatModes ? 'bad' : 'warn'} />
                <Tile label='MTBF' value={h(rel?.mtbf)} sub='Mean time between failures' rating={rel?.mtbf ? 'good' : 'na'} />
                <Tile label='MTTR' value={h(rel?.mttr)} sub='Mean time to repair' rating={rel?.mttr ? 'good' : 'na'} />
                <Tile label='Availability' value={rel?.availability === null || rel?.availability === undefined ? '—' : `${Math.round(rel.availability * 10) / 10}%`} sub='Operating ÷ planned time' rating={rel?.availability === null || rel?.availability === undefined ? 'na' : rel.availability >= 95 ? 'good' : rel.availability >= 85 ? 'warn' : 'bad'} />
                <Tile label='Open work' value={`${k.openRequests} WR · ${k.openOrders} WO`} sub={`Lifetime cost ${money(k.lifetimeCost, cur, true)}`} />
            </div>
            {!rel?.complete && <p className='text-[11px] text-muted'>MTBF, MTTR and availability need independently approved operating-time observations covering the last twelve months (Maintenance › Reliability).</p>}
            <Panel title='Maintenance cost by year' note={`Labour, spares and services of the asset's work orders (${cur})`}>
                {m.costByYear.length ? <Bars rows={m.costByYear.slice(-10).map((y) => ({ label: String(y.year), value: y.total, sub: `Labour ${money(y.labour, cur, true)} · spares ${money(y.spares, cur, true)} · services ${money(y.services, cur, true)} · orders ${y.orders}, breakdowns or repairs ${y.incidents}` }))} fmt={(x) => money(x, cur, true)} /> : <p className='text-xs text-muted'>No work orders yet.</p>}
            </Panel>
            <Panel title='Cost by maintenance type' note='Lifetime; last 12 months in the note'>
                <Bars rows={m.byType.map((t) => ({ label: t.type, value: t.cost, sub: `Orders ${t.orders} · ${money(t.last12, cur, true)} in 12 months`, tone: t.reactive ? 'bg-danger' : 'bg-brand' }))} fmt={(x) => money(x, cur, true)} />
                <p className='text-[11px] text-muted'>Red: breakdown, corrective, emergency and break-in work.</p>
            </Panel>
            <Panel title='Breakdowns and repair incidents by maintenance type' note='Count of reactive work orders; downtime from approved operating observations'>
                {m.byType.some((t) => t.incidents) ? <Bars rows={m.byType.filter((t) => t.incidents).map((t) => ({ label: t.type, value: t.incidents, sub: t.downtimeHours ? `${h(t.downtimeHours)} downtime` : undefined, tone: 'bg-danger' }))} /> : <p className='text-xs text-muted'>No breakdowns or repairs recorded.</p>}
                {m.incidentsByTypeYear.length > 0 && <div className='overflow-x-auto'><table className='mt-2 w-full text-[11px]'><thead><tr><th className='text-left font-normal text-muted'>Type</th>{m.costByYear.slice(-6).map((y) => <th key={y.year} className='px-1 text-right font-normal text-muted'>{y.year}</th>)}</tr></thead>
                    <tbody>{m.incidentsByTypeYear.map((r) => <tr key={r.type}><td className='pr-2 text-ink'>{r.type}</td>{r.years.slice(-6).map((y) => <td key={y.year} className='px-1 text-right tabular-nums text-ink'>{y.count || ''}</td>)}</tr>)}</tbody></table></div>}
            </Panel>
            <Panel title='Failure modes' note='Most frequent first; repeats point to a root cause to remove'>
                {m.failureModes.length ? <Bars rows={m.failureModes.map((f) => ({ label: f.mode, value: f.count, tone: f.count > 1 ? 'bg-danger' : 'bg-amber-500' }))} /> : <p className='text-xs text-muted'>No failure modes recorded.</p>}
            </Panel>
        </>}
        {view === 'requests' && table(<RichTable id='ast.care.mnt.wr' title='Open work requests' fileName={`MEMS_${v.asset.tag}_open_work_requests`} columns={wrCols} rows={m.openRequests} rowKey={(r) => r.id} height='h-full'
            onRowClick={(r) => navigate(`organization_admin/work_requests/${r.id}`)} mobileRecordFields={['id', 'title', 'status', 'ageDays']} empty='No open work requests.' />)}
        {view === 'orders' && table(<RichTable id='ast.care.mnt.wo' title='Open work orders' fileName={`MEMS_${v.asset.tag}_open_work_orders`} columns={openWoCols} rows={m.openOrders} rowKey={(r) => r.id} height='h-full'
            onRowClick={(r) => navigate(`organization_admin/work_orders/${r.id}`)} mobileRecordFields={['id', 'title', 'stage', 'scheduledStart']} empty='No open work orders.' />)}
        {view === 'history' && table(<RichTable id='ast.care.mnt.history' title='All work orders' fileName={`MEMS_${v.asset.tag}_work_orders`} columns={woCols} rows={m.orders} rowKey={(r) => r.id} height='h-full'
            onRowClick={(r) => navigate(`organization_admin/work_orders/${r.id}`)} mobileRecordFields={['id', 'date', 'type', 'total']} empty='No work orders.' />)}
        {view === 'bom' && table(<RichTable id='ast.care.mnt.bom' title='Bill of materials' fileName={`MEMS_${v.asset.tag}_bom`} columns={bomCols} rows={m.bom} rowKey={(r) => r.key} height='h-full'
            mobileRecordFields={['component', 'description', 'quantity', 'owner']} empty={v.asset.workCenterId ? 'No bill of materials on the equipment or its assemblies.' : 'The asset is not linked to an equipment unit.'} />)}
        {view === 'spares' && <div className='space-y-2'>
            <Segmented<'material' | 'line'> label='Spares view' value={sparesBy} onChange={setSparesBy} options={[{ value: 'material', label: 'By material' }, { value: 'line', label: 'Every issue' }]} />
            {sparesBy === 'material' ? table(<RichTable id='ast.care.mnt.spares.sum' title='Spares used by material' fileName={`MEMS_${v.asset.tag}_spares_by_material`} columns={sumCols} rows={m.sparesByMaterial} rowKey={(r) => r.material + r.description} height='h-full' mobileRecordFields={['material', 'description', 'qty', 'value']} empty='No spares used.' />)
                : table(<RichTable id='ast.care.mnt.spares' title='Spares used' fileName={`MEMS_${v.asset.tag}_spares_used`} columns={spareCols} rows={m.spares} rowKey={(r) => r.key} height='h-full' mobileRecordFields={['date', 'material', 'qty', 'value']} empty='No spares used.' />)}
        </div>}
    </div>;
}
