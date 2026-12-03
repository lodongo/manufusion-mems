import { useMemo, useState } from 'react';
import { Alert } from '../../components/ui';
import { Screen, Segmented } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import { Spinner, useLoad } from '../../admin/kit';
import { Panel, money } from '../astPlanning/common';
import { Tile } from '../prj/Dashboards';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';

// Assets Held for Sale (IFRS 5): every classification in scope, measured at the lower of carrying amount and fair value
// less costs to sell, no longer depreciated, with the one-year test. Classification, remeasurement, extension and
// withdrawal are done on the asset itself (Asset Register › asset › Held for sale).

type Base = 'organization_home' | 'organization_admin';
interface Row { code: string; tag: string; name: string; className: string; status: string; classificationDate: string; expectedSaleDate: string; monthsHeld: number; overdue: boolean; extended: boolean; carrying: number; fvlcs: number; measured: number; writeDown: number; askingPrice: number; channel: string; soldBy: string }
interface Data { currency: string; rows: Row[]; lists: Array<{ code: string; label: string }>; totals: { held: number; pending: number; carrying: number; measured: number; writeDown: number; asking: number; overdue: number; sold: number; withdrawn: number } }
const STATUS: Record<string, string> = { draft: 'Draft', pending_approval: 'At the chart of authority', classified: 'Held for sale', sold: 'Sold', withdrawn: 'Withdrawn, back in use' };

export default function AssetsHeldForSale({ base }: { base: Base }) {
    const { data, error, loading } = useLoad(() => callBackend<Data>('/api/org/ast/care/held-for-sale'), []);
    const [show, setShow] = useState<'held' | 'all'>('held');
    const cur = data?.currency ?? '';
    const cols = useMemo<Array<Column<Row>>>(() => [
        { key: 'tag', label: 'Asset', value: (x) => x.tag, className: 'font-mono whitespace-nowrap' }, { key: 'name', label: 'Name', value: (x) => x.name },
        { key: 'status', label: 'Status', value: (x) => (x.overdue ? 'Past the expected sale date' : STATUS[x.status] ?? x.status) },
        { key: 'classificationDate', label: 'Classified', type: 'date', value: (x) => x.classificationDate }, { key: 'expectedSaleDate', label: 'Expected sale', type: 'date', value: (x) => x.expectedSaleDate },
        { key: 'monthsHeld', label: 'Months held', type: 'number', value: (x) => x.monthsHeld },
        { key: 'measured', label: `Measured at (${cur})`, type: 'number', value: (x) => x.measured, render: (x) => money(x.measured, cur) },
        { key: 'carrying', label: `Carrying at classification (${cur})`, type: 'number', value: (x) => x.carrying, render: (x) => money(x.carrying, cur), hidden: true },
        { key: 'fvlcs', label: `Fair value less costs to sell (${cur})`, type: 'number', value: (x) => x.fvlcs, render: (x) => money(x.fvlcs, cur) },
        { key: 'writeDown', label: `Write-down (${cur})`, type: 'number', value: (x) => x.writeDown, render: (x) => money(x.writeDown, cur) },
        { key: 'askingPrice', label: `Asking price (${cur})`, type: 'number', value: (x) => x.askingPrice, render: (x) => money(x.askingPrice, cur), hidden: true },
        { key: 'channel', label: 'Channel', value: (x) => data?.lists.find((l) => l.code === x.channel)?.label ?? x.channel, hidden: true },
        { key: 'code', label: 'Record', value: (x) => x.code, className: 'font-mono', hidden: true },
    ], [cur, data]);
    const t = data?.totals;
    const rows = (data?.rows ?? []).filter((x) => show === 'all' || ['classified', 'pending_approval', 'draft'].includes(x.status));
    return <Screen title='Assets Held for Sale' subtitle='IFRS 5: lower of carrying amount and fair value less costs to sell · not depreciated · sale within one year'
        toolbar={<Segmented<'held' | 'all'> label='Show' value={show} onChange={setShow} options={[{ value: 'held', label: 'Current' }, { value: 'all', label: 'All, including sold and withdrawn' }]} />} bodyFlush={!!data}>
        {loading && !data ? <Spinner /> : error || !data || !t ? <Alert tone='error'>{error || 'Could not load.'}</Alert> : <div className='flex h-full min-h-0 flex-col gap-2 overflow-y-auto overscroll-contain p-2'>
            <div className='grid shrink-0 grid-cols-2 gap-2 md:grid-cols-4'>
                <Tile label='Held for sale' value={String(t.held)} sub={`${t.pending} awaiting approval`} />
                <Tile label='Measured at' value={money(t.measured, cur, true)} sub={`Carrying at classification ${money(t.carrying, cur, true)}`} />
                <Tile label='Write-downs (IFRS 5.20)' value={money(t.writeDown, cur, true)} rating={t.writeDown ? 'warn' : 'good'} />
                <Tile label='Past the expected sale date' value={String(t.overdue)} sub={`${t.sold} sold · ${t.withdrawn} withdrawn`} rating={t.overdue ? 'bad' : 'good'} />
            </div>
            <Panel title='How assets get here' note='Open the asset in the Asset Register, then Held for sale (IFRS 5): all six criteria, fair value and costs to sell, expected sale within a year; approved through the chart of authority. Classification moves the asset to Held for disposal and stops its depreciation; the disposal, once confirmed, marks it sold.'>{null}</Panel>
            <div className='h-[60dvh] shrink-0'><RichTable id='ast.hfs' title='Assets held for sale' fileName='MEMS_assets_held_for_sale' columns={cols} rows={rows} rowKey={(x) => x.code} height='h-full'
                onRowClick={(x) => navigate(`${base}/assets/${x.tag}/held_for_sale`)} mobileRecordFields={['tag', 'name', 'status', 'measured']} empty='No assets are held for sale.' /></div>
        </div>}
    </Screen>;
}
