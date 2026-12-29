import { useState } from 'react';
import { GitFork, Pencil } from 'lucide-react';
import { Alert, Field, SelectField } from '../../components/ui';
import { Button, Toggle } from '../../admin/kit';
import { Segmented, messageOf } from '../../components/screen';
import Sheet from '../../components/Sheet';
import { itemMoney, marksOf, rollUp, scheduled, shareRow, type Control, type Phase, type Plan, type PlanItem } from '../../shared/projectPlan';
import { BUY_KEYS, groupOf, payingMark, phaseSplit, phasesOf, ratioGap, sameSplit, spreadMark, spreadScope } from '../../shared/scopePhases';
import { suggestedMark, workToPlace } from '../../shared/scopeControl';
import { scoreInk } from '../../shared/score';
import { colourOf, IconBtn, type Ctx } from './PhasePlan';
import { money } from './moneyView';

// In which phases a scope and its milestones are, what part of the money each phase carries, and where the work goes.

const two = (n: number) => Math.round(n * 100) / 100;
export type Typed = Record<string, string>;
export const typedOf = (r: Record<string, number>): Typed => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(two(v))]));
/** One phase takes everything; several need a percentage each. */
export const ratioOf = (t: Typed): Record<string, number> => { const l = Object.keys(t); return l.length === 1 ? { [l[0]]: 100 } : Object.fromEntries(l.map((k) => [k, t[k].trim() === '' ? NaN : Number(t[k])])); };
export function PhaseRatio({ p, phases, value, onChange, amount, currency, fixed, plain }: { p: Plan; phases: Phase[]; value: Typed; onChange: (v: Typed) => void; amount?: number; currency?: string; /** Why a phase cannot be left. */ fixed?: (id: string) => string; /** No money to share here. */ plain?: boolean }) {
    const many = Object.keys(value).length > 1 && !plain, sum = two(Object.values(value).reduce((s, v) => s + (Number(v) || 0), 0));
    return <div className='space-y-1'>
        <ul className='divide-y divide-line rounded-xl border border-line px-3'>{phases.map((f) => { const on = f.id in value, stop = on ? fixed?.(f.id) ?? '' : ''; return <li key={f.id} className='space-y-1 py-2'><div className='flex min-h-11 items-center gap-3'><span aria-hidden className='h-3 w-3 shrink-0 rounded-full' style={{ background: colourOf(p, f.id) }} /><span className='min-w-0 flex-1 break-words text-sm text-ink'>{f.name}{on && many && !!amount && <span className='block text-xs tabular-nums text-soft'>{money(Math.round((amount * (Number(value[f.id]) || 0)) / 100), currency)}</span>}</span>
            {on && many && <Field className='w-20 shrink-0' label='%' inputMode='decimal' aria-label={`Percentage of ${f.name}`} value={value[f.id]} onChange={(e) => onChange({ ...value, [f.id]: e.target.value.replace(/[^\d.]/g, '') })} />}
            <Toggle label={f.name} checked={on} disabled={!!stop} onChange={(v) => { const next = { ...value }; if (v) { if (Object.keys(next).length === 1) next[Object.keys(next)[0]] = ''; next[f.id] = ''; } else delete next[f.id]; onChange(next); }} /></div>{stop && <p className='text-xs text-soft'>{stop}</p>}</li>; })}</ul>
        {many && <p className='text-sm font-semibold tabular-nums' style={{ color: scoreInk(sum > 100 ? 0 : sum) }}>{sum}% of 100%{sum < 100 ? `, ${two(100 - sum)}% left` : sum > 100 ? `, ${two(sum - 100)}% too much` : ''}</p>}
    </div>;
}
const openPhases = (c: Ctx, p: Plan, own: string[]) => p.phases.filter((f) => own.includes(f.id) || (f.status !== 'closed' && !c.fixed('phase', f.id)));

/** The phases of a scope, and what part of its money each one carries. */
export function ScopePhasesSheet({ c, item, onClose }: { c: Ctx; item: PlanItem; onClose: () => void }) {
    const { d, p } = c, own = phasesOf(p, item), marks = marksOf(p, item.id), locked = marks.some((k) => k.done || k.sent), total = itemMoney(item), bare = !marks.length, plain = bare || locked, now = phaseSplit(p, item), [value, setValue] = useState<Typed>(() => typedOf(Object.fromEntries(own.map((f) => [f, now[f] ?? 0])))), [tried, setTried] = useState(false), lone = Object.keys(item.shares ?? {}).some((l) => l !== '*');
    const ratio = ratioOf(value), gap = plain ? (Object.keys(value).length ? '' : 'Choose at least one phase.') : ratioGap(ratio), fixed = (f: string) => (marks.some((k) => k.phase === f) ? 'Its milestones here move or go first.' : '');
    const save = () => { if (gap) return setTried(true); c.arrange(plain ? { ...p, items: p.items.map((i) => (i.id === item.id ? { ...i, phases: Object.keys(value) } : i)) } : spreadScope(p, item.id, ratio)); onClose(); };
    return <Sheet title={`Phases of ${item.name}`} onClose={onClose} footer={<div className='w-full space-y-2'>{tried && gap && <p role='alert' className='text-sm text-danger'>{gap}</p>}<Button className='w-full' onClick={save}>Save</Button></div>}>
        <PhaseRatio p={p} phases={openPhases(c, p, own)} value={value} onChange={setValue} amount={total} currency={d.currency} fixed={fixed} plain={plain} />
        {locked ? <p className='text-sm text-soft'>A milestone is reported or accepted, so the money is shared on each open milestone.</p> : !plain && Object.keys(value).length > 1 && <p className='text-sm text-soft'>A phase without a milestone of this scope takes a copy of {payingMark(p, item)?.split ?? payingMark(p, item)?.name ?? 'the paying one'}, with the phase behind its name.{lone ? ' Lines with their own percentages keep them.' : ''}</p>}
    </Sheet>;
}

/** Puts one milestone in several phases, or back in one. */
export function SplitSheet({ c, p, mark, onClose, onSet }: { c: Ctx; p: Plan; mark: Control; onClose: () => void; onSet: (p: Plan) => void }) {
    const { d } = c, item = p.items.find((i) => i.id === mark.scope)!, group = groupOf(p, mark), cost = (k: Control) => p.costs.find((x) => x.mark === k.id)?.total ?? 0, total = group.reduce((s, k) => s + cost(k), 0), part = (k: Control) => (total > 0 ? cost(k) / total : (shareRow(item, '*')[k.id] ?? 0) / Math.max(1e-9, group.reduce((s, x) => s + (shareRow(item, '*')[x.id] ?? 0), 0))) * 100, base = mark.split ?? mark.name;
    const [value, setValue] = useState<Typed>(() => typedOf(Object.fromEntries(group.map((k) => [k.phase, part(k)])))), [tried, setTried] = useState(false), ratio = ratioOf(value), free = !(total > 0) && !group.some((k) => (shareRow(item, '*')[k.id] ?? 0) > 0), used = group.length > 1 && free ? Object.fromEntries(Object.keys(value).map((f) => [f, 100 / Object.keys(value).length])) : ratio, want = free ? Object.fromEntries(Object.keys(value).map((f) => [f, 100 / Object.keys(value).length])) : used, gap = !Object.keys(value).length ? 'Choose at least one phase.' : free ? '' : ratioGap(ratio), stop = group.some((k) => k.done || k.sent) ? 'It is reported or accepted in a phase already, so it stays as it is.' : '';
    return <Sheet title={`Phases of ${base}`} onClose={onClose} footer={<div className='w-full space-y-2'>{((tried && gap) || stop) && <p role='alert' className='text-sm text-danger'>{stop || gap}</p>}<Button className='w-full' disabled={!!stop} onClick={() => (gap ? setTried(true) : onSet(spreadMark(p, mark.id, want)))}>Save</Button></div>}>
        <p className='text-sm text-soft'>A milestone belongs to one phase. In several phases it is there once for each, with its activities.</p>
        <PhaseRatio p={p} phases={openPhases(c, p, group.map((k) => k.phase))} value={value} onChange={setValue} amount={total} currency={d.currency} plain={free} fixed={(f) => { const k = group.find((x) => x.phase === f); return k ? c.fixed('mark', k.id) : ''; }} />
        {Object.keys(value).length > 1 && <ul className='list-disc pl-5 text-sm text-ink'>{p.phases.filter((f) => f.id in value).map((f) => <li key={f.id} className='break-words'>{base}_{f.name}</li>)}</ul>}
    </Sheet>;
}

/** Before a scope is confirmed: the milestone of every activity it brings, how it is bought, and the money of each phase. */
export function PlaceSheet({ c, item, onClose, onDone }: { c: Ctx; item: PlanItem; onClose: () => void; onDone: () => void }) {
    const { d } = c, [q, setQ] = useState<Plan>(c.p), i = q.items.find((x) => x.id === item.id)!, work = workToPlace(q, i), marks = marksOf(q, i.id), open = marks.filter((k) => !k.done && q.phases.find((f) => f.id === k.phase)?.status !== 'closed'), [split, setSplit] = useState<Control | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const [place, setPlace] = useState<Record<string, string>>(() => Object.fromEntries(work.map((w) => [w.key, (open.some((k) => k.id === i.place?.[w.key]) ? i.place?.[w.key] : '') || suggestedMark(c.p, item, w)]))), at = (key: string) => (open.some((k) => k.id === place[key]) ? place[key] : ''), phases = phasesOf(q, i), money_ = phaseSplit(q, i), [buy, setBuy] = useState<'once' | 'each' | ''>(i.buy ?? ''), [agreed, setAgreed] = useState(sameSplit(i.agreed, money_)), many = phases.length > 1, name = (f: string) => q.phases.find((x) => x.id === f)?.name ?? '';
    const groups = [...new Map(marks.map((k) => [k.split ?? k.id, k])).values()], gap = !open.length ? 'Add its milestones first.' : work.some((w) => !at(w.key)) ? 'Choose the milestone of every activity.' : many && !buy ? 'Say how it is bought.' : many && ratioGap(money_) ? 'Share the cost over the phases first, 100% in all.' : many && !agreed ? 'Confirm how the money is split over the phases.' : '';
    const save = async () => { if (gap) return setProblem(gap); setBusy(true); setProblem(''); const next = { ...i, place: { ...i.place, ...Object.fromEntries(work.map((w) => [w.key, at(w.key)])) }, ...(many && buy ? { buy } : {}), agreed: money_ }; try { await c.persist({ ...q, items: q.items.map((x) => (x.id === i.id ? next : x)) }); onDone(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    return <><Sheet title={`Place the activities of ${i.name}`} onClose={onClose} footer={<div className='w-full space-y-2'>{problem && <p role='alert' className='text-sm text-danger'>{problem}</p>}<Button className='w-full' busy={busy} onClick={() => void save()}>Save and go on</Button></div>}>
        <section className='space-y-1'><h3 className='text-sm font-semibold text-ink'>Milestones and their phase</h3><ul className='divide-y divide-line rounded-xl border border-line px-3'>{groups.map((k) => { const l = groupOf(q, k); return <li key={k.id} className='flex min-h-12 items-center gap-2 py-1 text-sm'><span className='min-w-0 flex-1'><span className='block break-words text-ink'>{k.split ?? k.name}</span><span className='block text-xs text-soft'>{l.map((x) => name(x.phase)).join(', ')}</span></span>{q.phases.length > 1 && !l.some((x) => x.done || x.sent) && <IconBtn icon={GitFork} label={`Phases of ${k.split ?? k.name}`} onClick={() => setSplit(k)} />}</li>; })}</ul></section>
        {!open.length && <Alert tone='warn'>This scope has no open milestone yet.</Alert>}
        {many && <section className='space-y-2'><h3 className='text-sm font-semibold text-ink'>Requirements, requisition and PO *</h3><Segmented label='How it is bought' value={buy as 'once'} onChange={(v: 'once' | 'each') => setBuy(v)} options={[{ value: 'once', label: 'Bought once' }, { value: 'each', label: 'In every phase' }]} /><p className='text-xs text-soft'>{buy === 'each' ? 'Each phase has its own requisition and PO, for its part of the money.' : buy ? 'One purchase, paid by the milestones of all its phases.' : 'Choose every phase when the scope runs over two budget years and is ordered in each.'}</p>
            <h3 className='text-sm font-semibold text-ink'>Money by phase</h3><dl className='divide-y divide-line rounded-xl border border-line px-3 text-sm'>{phases.map((f) => <div key={f} className='flex justify-between gap-3 py-2'><dt className='min-w-0 break-words text-ink'>{name(f)}</dt><dd className='shrink-0 text-right font-semibold tabular-nums text-ink'>{two(money_[f])}% ({money(Math.round((itemMoney(i) * money_[f]) / 100), d.currency)})</dd></div>)}</dl><label className='flex min-h-11 items-center gap-3 text-sm text-ink'><input type='checkbox' className='h-5 w-5 shrink-0' checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />This split of the money is right.</label></section>}
        {work.length > 0 && <section className='space-y-3'><h3 className='text-sm font-semibold text-ink'>Milestone of each activity *</h3>{work.map((w) => <SelectField key={w.key} label={`${w.name} this scope`} value={at(w.key)} hint={(() => { const k = marks.find((x) => x.id === at(w.key)), l = k ? (BUY_KEYS.includes(w.key) ? (buy === 'each' ? phases.map(name) : []) : groupOf(q, k).map((x) => name(x.phase))) : []; return l.length > 1 ? `Also created in ${l.filter((x) => x !== name(k!.phase)).join(', ')}` : undefined; })()} onChange={(e) => setPlace({ ...place, [w.key]: e.target.value })}><option value=''>Choose</option>{open.map((k) => <option key={k.id} value={k.id}>{k.split ? k.name : `${k.name}, ${name(k.phase)}`}</option>)}</SelectField>)}</section>}
    </Sheet>{split && <SplitSheet c={c} p={q} mark={split} onClose={() => setSplit(null)} onSet={(x) => { setQ(rollUp(scheduled({ ...x, sequenced: true }))); setAgreed(false); setSplit(null); }} />}</>;
}
/** The phases of a scope at the top of its milestones. */
export function PhaseStrip({ c, item }: { c: Ctx; item: PlanItem }) {
    const { p } = c, l = phasesOf(p, item), part = phaseSplit(p, item), edit = c.can && !c.only && !item.off;
    return <div className='flex items-center gap-2'><div className='flex min-w-0 flex-1 flex-wrap gap-1.5'>{l.length ? l.map((f) => <span key={f} className='inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border border-line bg-panel px-2.5 text-xs text-ink'><span aria-hidden className='h-2.5 w-2.5 shrink-0 rounded-full' style={{ background: colourOf(p, f) }} /><span className='min-w-0 truncate'>{p.phases.find((x) => x.id === f)?.name}</span>{l.length > 1 && <span className='shrink-0 font-semibold tabular-nums'>{two(part[f])}%</span>}</span>) : <p className='text-sm text-danger'>Not in a phase yet. Choose at least one before adding milestones.</p>}</div>{edit && <IconBtn icon={Pencil} label='Phases of this scope' onClick={() => c.open({ kind: 'phases', id: item.id })} />}</div>;
}
