import { useEffect, useState } from 'react';
import { callBackend } from '../../lib/backend';
import { Button } from '../../admin/kit';
import Sheet from '../../components/Sheet';
import type { Plan } from '../../shared/projectPlan';
import { CREW, crewOf, draftOf, type Draft, type Need, type Past } from '../../shared/planGuess';
import { scopeShort } from '../../shared/scopeControl';
import { REF_INK, pctOf, scoreFill, scoreInk } from '../../shared/score';
import { plural, type Ctx } from './PhasePlan';

// What the project needs, from its activities up and from its end back. Only shown: nothing is saved until the list is accepted.

const learned = new Map<string, Promise<Past>>(), NONE: Past = {};
/** What finished work teaches. Without an answer the usual days count. */
export function usePast(id: string): Past { const [past, setPast] = useState<Past>(NONE); useEffect(() => { let on = true; const x = learned.get(id) ?? callBackend<{ past: Past }>('/api/org/prj/plan/past', { id }).then((y) => y.past ?? NONE).catch(() => { learned.delete(id); return NONE; }); learned.set(id, x); void x.then((y) => { if (on && Object.keys(y).length) setPast(y); }); return () => { on = false; }; }, [id]); return past; }
let last: { key: string; draft: Draft | null } = { key: '', draft: null };
const keyOf = (id: string, p: Plan, past: Past, today: string) => JSON.stringify([id, today, Object.keys(past).length, p.smart, p.workSetup, p.phases, p.controls.map((k) => [k.id, k.phase, k.code, k.stage, k.lap, k.days, k.firm, !!k.done, !!k.sent]), p.activities.map((a) => [a.id, a.milestone, a.code, a.days, a.lap, a.own, a.overlap, a.fixed, a.risk, a.parts[0]?.progress, a.parts[0]?.start, a.parts[0]?.end]), p.items.map((i) => [i.id, i.name, !!i.off, i.adopted, i.phases, i.scope?.lines])]);
/** Worked out once for a plan, a moment after the page is there. */
export function useDraft(c: Ctx, on: boolean): Draft | null {
    const { d, p } = c, past = usePast(d.id), key = on ? keyOf(d.id, p, past, d.today) : '', [, turn] = useState(0);
    useEffect(() => { if (!key || last.key === key) return; const h = window.setTimeout(() => { let draft: Draft | null = null; try { draft = draftOf(p, d.lists, past, { name: d.name, size: d.size, today: d.today }); } catch { draft = null; } last = { key, draft }; turn((n) => n + 1); }, 60); return () => window.clearTimeout(h); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
    return key && last.key === key ? last.draft : null;
}
/** Green inside the time given, yellow when it takes the reserve, red after that. */
export const needScore = (n: Need): number => (!n.given || n.gap <= 0 ? 100 : n.gap <= n.reserve ? 100 - (50 * n.gap) / Math.max(1, n.reserve) : Math.max(0, 50 - ((n.gap - n.reserve) / Math.max(1, n.given)) * 100));
export const gapText = (n: Need) => (!n.given ? 'No dates given yet' : n.gap > 0 ? `${plural(n.gap, 'day')} missing` : n.gap < 0 ? `${plural(-n.gap, 'day')} left` : 'Fits exactly');

const Compare = ({ n, was }: { n: Need; was?: Need }) => { const s = needScore(n); return <section className='space-y-1 border-b border-line py-3 last:border-0'><p className='flex items-baseline justify-between gap-2 text-sm'><span className='min-w-0 break-words font-semibold text-ink'>{n.name}</span><span className='shrink-0 font-semibold tabular-nums' style={{ color: n.given ? scoreInk(s) : REF_INK }}>{gapText(n)}</span></p>
    {n.given > 0 && <div className='h-2 overflow-hidden rounded-full bg-line'><div className='h-full rounded-full' style={{ width: `${Math.min(100, pctOf(n.days, n.given) ?? 0)}%`, background: scoreFill(s) }} /></div>}
    <dl className='grid grid-cols-[1fr_auto] gap-x-3 text-sm tabular-nums'>{([['Needed', `${plural(n.days, 'day')}${n.given ? `, ${pctOf(n.days, n.given)}%` : ''}`], ['Given', n.given ? `${plural(n.given, 'day')}${n.reserve ? ` and ${n.reserve} in reserve` : ''}` : ''], ['Saved by overlaps to fit', was && was.days > n.days ? `${plural(was.days - n.days, 'day')}` : ''], ['Without any overlap', n.row ? plural(n.row, 'working day') : '']] as Array<[string, string]>).filter((x) => x[1]).map(([a, b]) => <div key={a} className='contents'><dt className='text-soft'>{a}</dt><dd className='text-right text-ink'>{b}</dd></div>)}</dl></section>; };
/** Needed against given, for the project and every phase, and the milestones that decide the end. */
export function NeedSheet({ x, onClose, onOpen }: { x: Draft; onClose: () => void; onOpen: (id: string) => void }) {
    const tight = x.plan.controls.filter((k) => k.scope && !k.done && x.slack[k.id] !== undefined && (x.marks[k.id]?.days ?? 0) > 0), least = Math.min(...tight.map((k) => x.slack[k.id])), path = tight.filter((k) => x.slack[k.id] <= least + 1).sort((a, b) => x.marks[b.id].days - x.marks[a.id].days).slice(0, 8);
    return <Sheet title='Time needed and given' onClose={onClose}><div><Compare n={x.project} />{x.phases.map((n) => <Compare key={n.id} n={n} was={x.before.find((y) => y.id === n.id)} />)}</div>
        {path.length > 0 && <section><p className='text-sm font-semibold text-ink'>These decide the end</p><ul className='divide-y divide-line'>{path.map((k) => <li key={k.id}><button type='button' onClick={() => onOpen(k.id)} className='flex min-h-11 w-full items-center justify-between gap-3 py-1 text-left text-sm'><span className='min-w-0 break-words text-ink'>{k.name} <span className='text-soft'>{scopeShort(k.scope ?? '')}</span></span><span className='shrink-0 tabular-nums text-ink'>{plural(x.marks[k.id].days, 'day')}</span></button></li>)}</ul></section>}</Sheet>;
}
const short = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
/** Where the days of one activity or milestone come from, and how far it can move. */
export function GuessSheet({ x, id, onClose, onEdit }: { x: Draft; id: string; onClose: () => void; onEdit?: () => void }) {
    const a = x.plan.activities.find((y) => y.id === id), k = x.plan.controls.find((y) => y.id === (a ? a.milestone : id)), i = x.plan.items.find((y) => y.id === k?.scope), g = a ? x.guess[a.id] : undefined, s = a ? x.laid.work.get(a.id) : x.laid.marks.get(id), late = a ? x.late.work.get(a.id) : x.late.marks.get(id), slack = k ? x.slack[k.id] : undefined, n = !a && k ? x.marks[k.id] : undefined, crew = crewOf(x.plan, i), times = (v: number) => `${v > 1 ? '+' : '−'}${Math.round(Math.abs(v - 1) * 100)}%`, lap = a ? (a.overlap ? 100 : a.lap ?? 0) : k?.lap ?? 0, mine = !!a && (a.own || (!!g && a.days !== g.days));
    const rows = ([...(a ? [['Usual days', g ? String(g.usual) : ''], ['For the quantity', g && g.qty !== 1 ? times(g.qty) : ''], [`For ${crew} people instead of ${CREW}`, g && g.crew !== 1 ? times(g.crew) : ''], [`From ${plural(g?.seen ?? 0, 'finished job')}`, g && g.seen ? (g.past === 1 ? 'no change' : times(g.past)) : ''], [mine ? 'Days in the plan' : 'Estimate', plural(a.days ?? 0, a.every ? 'day' : 'working day')]] : [['Takes', n ? plural(n.days, 'day') : ''], ['Without any overlap', n?.row ? plural(n.row, 'working day') : '']]), [a ? 'Overlap with the activity before it' : 'Overlap with what comes before it', lap >= 100 ? 'complete, side by side' : lap ? `partial, ${lap}%` : 'none'], ['Earliest', s ? `${short(s.start)} to ${short(s.end)}` : ''], ['Latest', late ? `${short(late.start)} to ${short(late.end)}` : ''], ['Can move', slack !== undefined && !k?.done ? (slack >= 0 ? plural(slack, 'day') : `no, ${plural(-slack, 'day')} missing`) : '']] as Array<[string, string]>).filter((r) => r[1]);
    return <Sheet title={a?.name ?? k?.name ?? ''} onClose={onClose} footer={onEdit ? <Button className='w-full' variant='secondary' onClick={onEdit}>Change</Button> : undefined}><p className='text-sm text-soft'>{[a ? k?.name : '', i ? `${scopeShort(i.id)} ${i.name}` : ''].filter(Boolean).join(', ')}</p><dl className='divide-y divide-line text-sm'>{rows.map(([l, v]) => <div key={l} className='flex justify-between gap-3 py-2'><dt className='text-soft'>{l}</dt><dd className='text-right font-medium tabular-nums' style={l === 'Can move' && slack !== undefined ? { color: scoreInk(slack < 0 ? 0 : Math.min(100, slack * 10)) } : l === 'Latest' ? { color: REF_INK } : undefined}>{v}</dd></div>)}</dl></Sheet>;
}
