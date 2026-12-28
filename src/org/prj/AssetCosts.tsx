import { useState } from 'react';
import { callBackend } from '../../lib/backend';
import { Alert, SelectField } from '../../components/ui';
import { Badge, Button, Spinner, useLoad } from '../../admin/kit';
import { useConfirm } from '../../components/screen';
import RichTable, { type Column } from '../../components/RichTable';
import Sheet from '../../components/Sheet';
import { Facts, Section } from '../PoExtras';
import { money } from './moneyView';
import { money as exact } from '../PoExtras';
import { COST_WAY, shareCosts, type CostWay } from '../../shared/projectIdeas';
import { Steps } from './Ideas';

// Shipping, installation and the other costs of the project: finance shares them over its assets, or keeps them as expense.

const call = <T,>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/org/prj/costs/${path}`, body);
interface Cost { key: string; poId: string; ref: string; date: string; item: string; vendor: string; lot: string; amount: number; glCode: string; glName: string; suggested: CostWay; done: boolean; way: CostWay; tag: string }
interface Data { added: Record<string, number>; costs: Cost[]; assets: Array<{ tag: string; name: string; price: number }>; status: string; note: string; returnReason: string; preparedByName: string; amount: number; posted: Array<{ at: string; amount: number; expensed: number; journalId: string; byName: string }>; steps: Array<{ level: string; positionTitle: string; status: string; byName: string; at: string }>; canPrepare: boolean; canDecide: boolean; why: string; currency: string }

export default function AssetCosts({ projectId }: { projectId: string }) {
    const { data: d, error, reload } = useLoad(() => call<Data>('get', { id: projectId }), [projectId]), [ways, setWays] = useState<Record<string, { way: CostWay; tag: string }>>({}), [open, setOpen] = useState<Cost | null>(null), [notice, setNotice] = useState(''), confirm = useConfirm();
    if (error) return <Alert tone='info'>{error}</Alert>;
    if (!d) return <Spinner />;
    const of = (c: Cost) => ways[c.key] ?? { way: c.way, tag: c.tag }, todo = d.costs.filter((c) => !c.done), waiting = d.status === 'approval';
    let result: ReturnType<typeof shareCosts> | null = null, problem = '';
    try { result = shareCosts(todo.map((c) => ({ key: c.key, amount: c.amount, ...of(c) })), d.assets); } catch (e) { problem = (e as Error).message; }
    const joins = result ? result.perCost.reduce((s, x) => s + x.amount, 0) : 0, done = (m: string) => { setNotice(m); reload(); };
    const cols: Array<Column<Cost>> = [
        { key: 'item', label: 'Cost', value: (c) => c.item, render: (c) => <span className='font-semibold text-ink'>{c.item}</span> }, { key: 'amount', label: 'Amount', type: 'number', value: (c) => c.amount, render: (c) => money(c.amount) },
        { key: 'way', label: 'Treatment', value: (c) => (c.done ? 'Done' : COST_WAY[of(c).way]), render: (c) => (c.done ? <Badge tone='brand'>Done</Badge> : <span className='text-ink'>{COST_WAY[of(c).way]}{of(c).tag ? `, ${of(c).tag}` : ''}</span>) },
        { key: 'lot', label: 'Item', value: (c) => c.lot }, { key: 'vendor', label: 'Supplier', value: (c) => c.vendor }, { key: 'date', label: 'Date', type: 'date', value: (c) => c.date }, { key: 'ref', label: 'Receipt', value: (c) => c.ref }, { key: 'po', label: 'Order', value: (c) => c.poId }, { key: 'gl', label: 'Account', value: (c) => `${c.glCode} ${c.glName}`.trim() },
    ];
    return (
        <div className='space-y-3'>
            {notice && <Alert tone='success'>{notice}</Alert>}{d.returnReason && !waiting && <Alert tone='warn'>Returned: {d.returnReason}</Alert>}
            {d.costs.length > 0 ? <RichTable id='prj-asset-costs' title='Project costs' fileName={`${projectId}-asset-costs`} columns={cols} rows={d.costs} rowKey={(c) => c.key} height='h-[24rem]' onRowClick={(c) => d.canPrepare && !c.done && setOpen(c)} empty='No cost matches.' /> : <p className='rounded-2xl border border-line bg-panel p-3 text-sm text-soft'>No project cost was received yet, other than the assets themselves.</p>}
            <Section title='Value of the assets'>
                {!d.assets.length && <p className='text-sm text-soft'>No asset of this project is capitalized yet. That is done in Assets Received.</p>}
                <ul className='divide-y divide-line'>{(result?.byAsset ?? d.assets.map((a) => ({ ...a, shared: 0, direct: 0, total: a.price }))).map((a) => <li key={a.tag} className='py-2 text-sm'><p className='flex justify-between gap-3 text-ink'><span>{d.assets.find((x) => x.tag === a.tag)?.name}</span><b className='tabular-nums'>{money(a.total + (d.added[a.tag] ?? 0), d.currency)}</b></p><p className='text-xs text-muted'>{a.tag}. Price {money(a.price)}{d.added[a.tag] ? `, project costs ${money(d.added[a.tag])}` : ''}{a.shared + a.direct > 0 ? `, to add ${money(a.shared + a.direct)}` : ''}</p></li>)}</ul>
                {result && result.expensed > 0 && <p className='text-sm text-soft'>{money(result.expensed, d.currency)} stays an expense.</p>}
            </Section>
            {waiting ? <Section title={`${money(d.amount, d.currency)} waits for approval`}><p className='text-sm text-soft'>{d.preparedByName}: {d.note}</p><Steps list={d.steps} />
                {d.canDecide ? <div className='flex gap-2'><Button className='flex-1' onClick={() => confirm.ask({ title: 'Approve', message: `${exact(d.amount, d.currency)} joins the value of the assets.`, confirmLabel: 'Approve', acknowledge: 'I checked the costs, the shares and the accounting treatment.' }, async () => { await call('decide', { id: projectId, action: 'approve', confirm: true }); done('Approved.'); })}>Approve</Button><Button variant='secondary' onClick={() => confirm.ask({ title: 'Return', message: 'Finance corrects it.', confirmLabel: 'Return', reason: { label: 'What must change?', minLength: 10, placeholder: '' } }, async (note) => { await call('decide', { id: projectId, action: 'return', note }); done('Returned.'); })}>Return</Button></div> : <p className='text-xs text-muted'>{d.why}</p>}</Section>
                : d.canPrepare && todo.length > 0 && <div className='space-y-2'>{problem && <Alert tone='warn'>{problem}</Alert>}<Button className='w-full' disabled={!result || !(joins > 0)} onClick={() => confirm.ask({ title: 'Send for approval', message: `${exact(joins, d.currency)} joins the assets${result && result.expensed ? `, ${exact(result.expensed, d.currency)} stays an expense` : ''}.`, confirmLabel: 'Send', acknowledge: 'I checked each cost against its accounting treatment.', reason: { label: 'Explain the treatment', minLength: 10, placeholder: '' } }, async (note) => { await call('prepare', { id: projectId, note, confirm: true, rows: todo.map((c) => ({ key: c.key, ...of(c) })) }); done('Sent for approval.'); })}>Send {money(joins, d.currency)} for approval</Button></div>}
            {d.posted.length > 0 && <Section title='Posted'><Facts rows={d.posted.map((x) => [new Date(x.at).toLocaleDateString(), `${money(x.amount, d.currency)}${x.journalId ? `, journal ${x.journalId}` : ''}, ${x.byName}`])} /></Section>}
            {open && <Sheet title={open.item} onClose={() => setOpen(null)} footer={<Button className='flex-1' disabled={of(open).way === 'direct' && !of(open).tag} onClick={() => setOpen(null)}>Done</Button>}>
                <p className='text-sm text-soft'>{open.vendor}, {money(open.amount, d.currency)}</p>
                <SelectField label='Treatment' value={of(open).way} onChange={(e) => setWays({ ...ways, [open.key]: { way: e.target.value as CostWay, tag: '' } })}>{(['share', 'direct', 'expense'] as CostWay[]).map((w) => <option key={w} value={w}>{COST_WAY[w]}</option>)}</SelectField>
                {of(open).way === 'direct' && <SelectField label='Which asset? *' value={of(open).tag} onChange={(e) => setWays({ ...ways, [open.key]: { way: 'direct', tag: e.target.value } })}><option value=''>Choose</option>{d.assets.map((a) => <option key={a.tag} value={a.tag}>{a.name} ({a.tag})</option>)}</SelectField>}
            </Sheet>}
            {confirm.sheet}
        </div>
    );
}
