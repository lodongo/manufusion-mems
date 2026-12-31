import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, GitCommitHorizontal, ShieldAlert, ShoppingCart, ThumbsUp } from 'lucide-react';
import { navigate } from '../../lib/route';
import { Button } from '../../admin/kit';
import { Section, money } from '../PoExtras';
import { scoreInk } from '../../shared/score';
import { SOURCES, type Change, type Funds, type OrderFunds, type SourceKey } from '../../shared/projectFunds';

// The money behind a purchase order of a project: is it there, what is left for the rest of the project, and how the
// amount went from the first ask to this order. Only orders of projects show this.

interface Step { at: string; by: string; what: string; from: number | null; to: number | null; note: string; kind: 'plan' | 'approval' | 'request' | 'order' }
interface Story { id: string; code: string; name: string; first: number; approved: number; requested: number; order: number; change: Change; lines: Array<{ no: number; name: string; first: number; approved: number; requested: number; order: number; change: Change }>; steps: Step[] }
export interface OrderMoneyView extends OrderFunds { funds: Funds; sources: Array<{ key: SourceKey; amount: number; room: number }>; scopes: Story[]; above: number }
export const askPath = (ask: string, project: string) => `organization_home/prj_budget/ask-${ask}-${project}`;
const ICON = { plan: GitCommitHorizontal, approval: ThumbsUp, request: FileText, order: ShoppingCart }, sign = (c: Change, cur: string) => `${c.diff > 0 ? '+' : ''}${money(c.diff, cur)}${c.pct === null ? '' : ` (${c.pct > 0 ? '+' : ''}${c.pct}%)`}`;
const Mark = ({ c, cur }: { c: Change; cur: string }) => (Math.abs(c.diff) < 0.005 ? <span className='text-soft'>No change</span> : <b className='tabular-nums' style={{ color: scoreInk(c.score) }}>{sign(c, cur)}</b>);

export default function OrderMoney({ list, waits }: { list: OrderMoneyView[]; waits: boolean }) { return <>{list.map((x) => <One key={x.funds.project} x={x} waits={waits} />)}</>; }
function One({ x, waits }: { x: OrderMoneyView; waits: boolean }) {
    const f = x.funds, cur = f.currency, row = (l: string, v: number, tone = '') => <div className='flex justify-between gap-3 py-1.5 text-sm'><dt className='text-soft'>{l}</dt><dd className={`text-right font-semibold tabular-nums ${tone || 'text-ink'}`}>{money(v, cur)}</dd></div>;
    return <Section title={`Money of ${f.name}`}>
        {waits && (x.ok ? <p className='flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-sm font-semibold text-emerald-600'><CheckCircle2 className='h-5 w-5 shrink-0' /> The money for this order is there.</p>
            : <div role='alert' className='space-y-2 rounded-xl border-2 border-danger bg-danger/10 p-3'><p className='flex items-start gap-2 font-semibold text-danger'><ShieldAlert className='mt-0.5 h-5 w-5 shrink-0' /> {money(x.missing, cur)} is missing. This order cannot be approved until the money is there.</p>
                <ul className='space-y-1.5'>{x.sources.map((s) => <li key={s.key} className='flex items-center justify-between gap-2 text-sm text-ink'><span className='min-w-0'>{SOURCES[s.key].label}<b className='block tabular-nums'>{money(s.amount, cur)}</b></span><Button variant='secondary' onClick={() => navigate(askPath(SOURCES[s.key].ask, f.project))}>Ask</Button></li>)}</ul></div>)}
        {x.short > 0.005 && <div role='alert' className='rounded-xl border-2 border-amber-500 bg-amber-500/15 p-3'><p className='flex items-start gap-2 font-bold text-ink'><AlertTriangle className='mt-0.5 h-6 w-6 shrink-0 text-amber-600' /> The rest of the project is short of {money(x.short, cur)}{x.shortPct !== null ? ` (${x.shortPct}%)` : ''}.</p><p className='mt-1 pl-8 text-sm text-ink'>After this order {money(Math.max(0, x.balance), cur)} is left, and {money(x.rest, cur)} is still to be bought.</p></div>}
        <dl className='divide-y divide-line'>{row('Usable now', f.free)}{row('This order', x.amount)}{row(x.left < 0 ? 'Missing' : 'Usable after it', Math.abs(x.left), x.left < 0 ? 'text-danger' : '')}{row('Budget left after it, also for later', x.balance, x.balance < 0 ? 'text-danger' : '')}{row('Rest of the project still needs', x.rest)}</dl>
        {x.scopes.map((s) => <Scope key={s.id} s={s} cur={cur} />)}
    </Section>;
}
function Scope({ s, cur }: { s: Story; cur: string }) {
    const up = s.change.diff > 0.005 && s.first > 0, [open, setOpen] = useState(up), moves = s.steps.filter((x) => x.kind !== 'approval' && x.from !== null && x.to !== null && Math.abs(x.to - x.from) > 0.005).length, oks = s.steps.filter((x) => x.kind === 'approval').length;
    const stages: Array<[string, number]> = [['First ask', s.first], ['Approved', s.approved], ['Requested', s.requested], ['This order', s.order]], top = Math.max(...stages.map(([, v]) => v), 1);
    return <div className={`rounded-2xl border p-3 ${up ? 'border-amber-500' : 'border-line'}`}>
        <p className='font-semibold text-ink'>{s.code ? `${s.code} ` : ''}{s.name}</p>
        {up ? <p role='alert' className='mt-1 flex items-start gap-2 text-sm text-ink'><AlertTriangle className='mt-0.5 h-4 w-4 shrink-0 text-amber-600' /><span>The order is above the first ask: <Mark c={s.change} cur={cur} /></span></p> : <p className='mt-1 text-sm'><Mark c={s.change} cur={cur} /> <span className='text-soft'>since the first ask</span></p>}
        <ul className='mt-2 space-y-1.5'>{stages.map(([l, v], i) => <li key={l} className='grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-xs'><span className='text-soft'>{l}</span><span className='h-2.5 overflow-hidden rounded-full bg-line/60'><span className='block h-full rounded-full' style={{ width: `${Math.max(2, (v / top) * 100)}%`, background: i === 0 ? 'hsl(214 85% 52%)' : `color-mix(in oklab, ${scoreInk(i === 3 ? s.change.score : 100)} 85%, white)` }} /></span><span className='tabular-nums font-semibold text-ink'>{money(v, cur)}</span></li>)}</ul>
        <button type='button' aria-expanded={open} onClick={() => setOpen(!open)} className='mt-1 flex min-h-11 w-full items-center justify-between text-sm font-semibold text-brand'><span>History: {moves} {moves === 1 ? 'change' : 'changes'}, {oks} {oks === 1 ? 'approval' : 'approvals'}</span><ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} /></button>
        {open && <div className='max-h-[50dvh] space-y-3 overflow-y-auto overscroll-contain'>
            {s.lines.length > 1 && <ul className='divide-y divide-line'>{s.lines.map((l) => <li key={l.no} className='flex items-start justify-between gap-3 py-2 text-sm'><span className='min-w-0 text-ink'>{l.name}<span className='block text-xs text-muted'>{money(l.first, cur)} to {money(l.order, cur)}</span></span><span className='shrink-0 text-right text-xs'><Mark c={l.change} cur={cur} /></span></li>)}</ul>}
            <ol className='ml-3 space-y-3 border-l-2 border-line pl-4'>{s.steps.map((h, i) => { const I = ICON[h.kind], d = h.kind !== 'approval' && h.from !== null && h.to !== null ? h.to - h.from : 0; return <li key={i} className='relative text-sm'><span className='absolute -left-[26px] top-0 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-panel text-brand'><I className='h-3.5 w-3.5' /></span><p className='text-ink'>{h.what[0]?.toUpperCase()}{h.what.slice(1)}</p>{h.to !== null && <p className='tabular-nums text-ink'>{Math.abs(d) > 0.005 && <span className='text-soft'>{money(h.from!, cur)} to </span>}<b>{money(h.to, cur)}</b>{d > 0.005 && h.from! > 0 && <b className='text-amber-600'> +{Math.round((d / h.from!) * 1000) / 10}%</b>}</p>}<p className='text-xs text-muted'>{[h.by, new Date(h.at).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })].filter(Boolean).join(', ')}</p>{h.note && <p className='text-xs text-soft'>{h.note}</p>}</li>; })}</ol>
        </div>}
    </div>;
}
