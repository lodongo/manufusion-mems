import { useState, type ReactNode } from 'react';
import { callBackend } from '../../lib/backend';
import { navigate } from '../../lib/route';
import { Alert } from '../../components/ui';
import { Badge, Button, Spinner, useLoad } from '../../admin/kit';
import { useConfirm } from '../../components/screen';
import { Facts, Section } from '../PoExtras';
import { money } from './moneyView';
import { EXITS, modelOf, type Cost, type FinanceRules } from '../../shared/projectFinance';
import type { Case } from '../../shared/projectIdeas';
import { MoneyResult } from './MoneyPlan';

// The money of an active project: what it costs, what the budget gives, what others lend, and the asset it replaces.

interface Contract { id: string; label: string; status: string; provider: string; amount: number; currency: string; paid: number; owed: number; nextDate: string; nextAmount: number; overdue: number }
interface Money { currency: string; case: Case | null; cost: Cost; rules: FinanceRules; kitty: { cost: number; approved: number; allocated: number; released: number; ordered: number; spent: number; outside: number }; contracts: Contract[]; sources: Array<{ code: string; label: string; pct: number; amount: number }>; can: { accept: boolean; release: boolean; funding: boolean };
    replacement: { plan: { proceeds: number; costs: number; gain: number; toProject: number }; states: Record<string, { code: string; status: string; proceeds: number | null }>; inUse: { total: number; inUse: number; ready: boolean } | null; accepted: { byName?: string; at?: string }; released: boolean; received: number; mayUse: boolean } | null }
export const FUND_STATUS: Record<string, [string, 'brand' | 'warn' | 'danger' | 'muted']> = { draft: ['Being prepared', 'muted'], returned: ['Returned', 'danger'], pending: ['Waits for approval', 'warn'], active: ['Running', 'brand'], closed: ['Fully paid', 'muted'], cancelled: ['Cancelled', 'muted'] };
export default function ProjectMoney({ projectId }: { projectId: string }) {
    const { data, error, reload } = useLoad(() => callBackend<Money>('/api/org/prj/finance/project', { id: projectId }), [projectId]), confirm = useConfirm(), [notice, setNotice] = useState('');
    if (error) return <Alert tone='error'>{error}</Alert>; if (!data) return <Spinner />; if (!data.case) return <Alert tone='info'>This project has no business case with a money plan.</Alert>;
    const k = { ...data.kitty, ordered: Math.max(data.kitty.ordered, data.kitty.spent) }, cur = data.currency, rep = data.replacement, own = data.sources.filter((s) => ['cash', 'sale'].includes(s.code)).reduce((s, x) => s + x.amount, 0), lent = data.sources.filter((s) => !['cash', 'sale'].includes(s.code)), wide = Math.max(1, k.cost), bar = (v: number, c: string) => (v > 0 ? <div className={c} style={{ width: `${Math.min(100, (v / wide) * 100)}%` }} /> : null), row = (l: string, v: number, c = ''): [string, ReactNode] => [l, <span key={l} className={c}>{money(Math.round(v), cur)}</span>], steps = (tag: string) => { const s = rep?.states[tag]; return !s ? (rep?.released ? 'Handed over' : 'Still in use') : s.status === 'disposed' ? `Gone, received ${money(s.proceeds ?? 0, cur)}` : 'In disposal'; };
    return <div className='space-y-3'>
        {notice && <Alert tone='success'>{notice}</Alert>}
        <Section title='Money of this project'><p className='text-2xl font-bold tabular-nums text-ink'>{money(Math.round(k.cost), cur)}</p><p className='text-xs text-muted'>Total cost in the business case</p>
            <div className='flex h-4 gap-0.5 overflow-hidden rounded-full bg-page' role='img' aria-label='Spent, ordered and left of the cost'>{bar(k.spent, 'bg-brand')}{bar(Math.max(0, k.ordered - k.spent), 'bg-brand/50')}</div>
            <Facts rows={[row('Allocated by the budget', k.allocated), row('Free to order by now', Math.max(0, k.released - k.ordered)), row('Ordered', k.ordered), row('Spent', k.spent), row('Still to allocate', Math.max(0, k.approved - k.allocated), k.approved - k.allocated > 0.5 ? 'text-danger' : '')]} />
            {k.approved - k.allocated > 0.5 && <Button variant='secondary' onClick={() => navigate(`organization_home/prj_budget/ask-allocation-${projectId}`)}>Ask for budget</Button>}</Section>
        <Section title='Who pays for it'><Facts rows={[...(own ? [row('Own money', own)] : []), ...lent.map((s): [string, ReactNode] => [`${s.label}, ${s.pct}%`, money(Math.round(s.amount), cur)])]} />
            {data.contracts.map((c) => <div key={c.id} className='space-y-1 rounded-xl border border-line p-3 text-sm'><p className='flex items-center justify-between gap-2 font-semibold text-ink'><span>{c.label}, {c.provider}</span><Badge tone={c.overdue ? 'danger' : FUND_STATUS[c.status]?.[1]}>{c.overdue ? `${c.overdue} late` : FUND_STATUS[c.status]?.[0]}</Badge></p><Facts rows={[['Received', money(c.amount, c.currency)], ['Paid so far', money(c.paid, c.currency)], ['Still owed', money(c.owed, c.currency)], ...(c.nextDate ? [['Next payment', `${money(c.nextAmount, c.currency)} on ${c.nextDate}`] as [string, ReactNode]] : [])]} /></div>)}
            {lent.some((s) => !data.contracts.some((c) => c.label === s.label && c.status !== 'cancelled')) && <p className='text-sm text-soft'>Finance arranges {lent.filter((s) => !data.contracts.some((c) => c.label === s.label && c.status !== 'cancelled')).map((s) => modelOf(s.code)?.label.toLowerCase()).join(', ')}.</p>}
            {data.can.funding && <Button variant='secondary' onClick={() => navigate('organization_home/fin_funding')}>Open project funding</Button>}</Section>
        {rep && data.case.replacement && <Section title='Replaced asset'>
            {data.case.replacement.assets.map((a) => <Facts key={a.tag} rows={[[a.name || a.tag, steps(a.tag)], ['Plan', a.chosen ? EXITS[a.chosen].label : ''], ['Expected money', money(rep.plan.proceeds, cur)], ['Expected costs', money(rep.plan.costs, cur)]]} />)}
            {!rep.released && (rep.accepted.byName ? <p className='text-sm text-soft'>{rep.accepted.byName} confirmed that the new asset works. Asset Management releases the old one.</p> : <p className='text-sm text-soft'>The old asset is released once the new one is accepted in service{rep.inUse?.total ? ` (${rep.inUse.inUse} of ${rep.inUse.total} in use)` : ''}.</p>)}
            {data.can.accept && !rep.accepted.byName && <Button className='w-full' onClick={() => confirm.ask({ title: 'The new asset works', message: 'Asset Management can then release the old one.', confirmLabel: 'Confirm', acknowledge: 'The new asset is accepted and does its work.', reason: { label: 'Evidence, such as the acceptance test', minLength: 10, placeholder: '' } }, async (note) => { await callBackend('/api/org/prj/finance/in-service', { id: projectId, note, confirm: true }); setNotice('Confirmed.'); reload(); })}>The new asset works</Button>}
            {data.can.release && !rep.released && (rep.accepted.byName || rep.inUse?.ready) && <Button className='w-full' onClick={() => confirm.ask({ title: 'Release the old asset', message: 'A disposal record opens for each asset, with its own approval.', confirmLabel: 'Release', acknowledge: 'The old asset is no longer needed.' }, async () => { await callBackend('/api/org/prj/finance/release-old', { id: projectId, confirm: true }); setNotice('Released to disposal.'); reload(); })}>Release the old asset</Button>}
            {rep.received > 0 && <p className='text-sm text-soft'>{money(rep.received, cur)} came in from the sale. {rep.mayUse ? 'The project may ask to use it.' : 'It belongs to the organization.'}</p>}
            {rep.received > 0 && rep.mayUse && <Button variant='secondary' onClick={() => navigate(`organization_home/prj_budget/ask-unbudgeted-${projectId}`)}>Ask to use the sale money</Button>}</Section>}
        <MoneyResult plan={data.case.plan} cost={data.cost} rules={data.rules} room={null} currency={cur} codes={data.rules.on} />
        {confirm.sheet}
    </div>;
}
