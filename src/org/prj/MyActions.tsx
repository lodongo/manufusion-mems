import { useLive } from './Follow';
import { useState } from 'react';
import { CalendarClock, CheckCircle2, ChevronRight, Clock3, ShoppingCart } from 'lucide-react';
import { Alert } from '../../components/ui';
import { Spinner, useLoad } from '../../admin/kit';
import { Segmented } from '../../components/screen';
import { navigate } from '../../lib/route';
import { badShare, pctOf, scoreInk } from '../../shared/score';
import { moneyShort as money } from './moneyView';
import { prjCall } from './types';

// Everything in this project that waits for the person who is signed in. Each action opens where it is answered.

interface Action { id: string; kind: 'scope' | 'step' | 'work'; title: string; step: string; since: string; hours: number; late: boolean; due: string; days: number; amount: number | null; code: string; link: string }
interface Data { today: string; targetDays: number; currency: string; actions: Action[]; others: number }
type Show = 'all' | 'late' | 'scope' | 'step' | 'work';
export const waited = (h: number) => (h < 1 ? 'under 1 hour' : h < 48 ? `${Math.round(h)} hours` : `${Math.round(h / 24)} days`);
const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? '' : 's'}`, ICON = { scope: ShoppingCart, step: CheckCircle2, work: CalendarClock } as const;

export default function MyActions({ projectId, onPlan }: { projectId: string; onPlan: (scope?: string) => void }) {
    const { data: d, error, reload } = useLoad(() => prjCall<Data>('my-actions/list', { id: projectId }), [projectId]), [show, setShow] = useState<Show>('all'), [more, setMore] = useState(40);
    useLive(reload, 30);
    if (error && !d) return <Alert tone='error'>{error}</Alert>;
    if (!d) return <Spinner />;
    const all = d.actions, late = all.filter((x) => x.late), fits = (x: Action, k: Show) => k === 'all' || (k === 'late' ? x.late : x.kind === k), list = all.filter((x) => fits(x, show)), share = pctOf(late.length, all.length) ?? 0;
    const labels: Array<[Show, string]> = [['all', 'All'], ['late', 'Late'], ['scope', 'Scopes'], ['step', 'Approvals and steps'], ['work', 'My dated work']];
    const open = (x: Action) => (x.kind === 'scope' ? onPlan(x.link.slice(6)) : x.kind === 'work' || x.link === `prj_ideas/${projectId}` ? onPlan() : navigate(`organization_home/${x.link || 'my_workflow'}`));
    return <div className='space-y-3'>
        <div className='rounded-xl border border-line bg-panel p-3'><p className='text-lg font-bold tabular-nums text-ink'>{all.length ? plural(all.length, 'action') : 'Nothing waits for you'}</p>{all.length > 0 && <p className='text-sm font-semibold tabular-nums' style={{ color: scoreInk(badShare(late.length, all.length)) }}>{late.length} late ({share}%)</p>}<p className='text-xs text-soft'>An answer is late after {plural(d.targetDays, 'day')}. {d.others > 0 ? `${plural(d.others, 'action')} with other people.` : ''}</p></div>
        {all.length > 0 && <div className='sticky top-0 z-10 bg-page py-1'><Segmented label='Show' value={show} onChange={(v) => { setShow(v); setMore(40); }} options={labels.map(([value, label]) => ({ value, label, count: all.filter((x) => fits(x, value)).length })).filter((x) => x.count > 0 || x.value === 'all')} /></div>}
        {list.length > 0 && <ul className='divide-y divide-line overflow-hidden rounded-xl border border-line bg-panel'>{list.slice(0, more).map((x) => { const Icon = ICON[x.kind], tone = scoreInk(x.late ? 0 : x.kind === 'work' ? (x.days > -4 ? 50 : 100) : 100 - (x.hours / Math.max(1, d.targetDays * 24)) * 60); return <li key={x.id}><button type='button' onClick={() => open(x)} className='flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left active:bg-page'><Icon aria-hidden className='h-5 w-5 shrink-0' style={{ color: tone }} /><span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{x.title}</span><span className='block break-words text-xs text-soft'>{x.step}</span><span className='flex flex-wrap items-center gap-x-2 text-xs font-semibold' style={{ color: tone }}><Clock3 aria-hidden className='h-3.5 w-3.5' />{x.kind === 'work' ? (x.days > 0 ? `${plural(x.days, 'day')} late` : x.days === 0 ? 'Due today' : `Due in ${plural(-x.days, 'day')}`) : `Waits ${waited(x.hours)}`}</span></span>{x.amount !== null && <span className='shrink-0 text-sm font-semibold tabular-nums text-ink'>{money(x.amount, d.currency, true)}</span>}<ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-muted' /></button></li>; })}</ul>}
        {list.length > more && <button type='button' onClick={() => setMore(more + 40)} className='min-h-11 w-full rounded-xl border border-line text-sm font-semibold text-ink'>Show more ({list.length - more})</button>}
    </div>;
}
