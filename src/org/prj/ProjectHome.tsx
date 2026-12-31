import PersonPick from './PersonPick';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronRight, CircleDollarSign, Clock, HardHat, ShieldCheck, Target } from 'lucide-react';
import { navigate } from '../../lib/route';
import { Field, SelectField, TextArea } from '../../components/ui';
import { Badge, Button } from '../../admin/kit';
import { Segmented, messageOf, useConfirm } from '../../components/screen';
import { Alert } from '../../components/ui';
import Sheet from '../../components/Sheet';
import { Section, todayIso } from '../PoExtras';
import { money } from './moneyView';
import { ITEM_STATUS, METHODS, POINTS, sprintView, type Agile, type ItemStatus, type Method, type Sprint, type WorkItem } from '../../shared/projectMethod';
import { Lines, Ring } from './Dashboards';
import { prjCall, type Detail } from './types';

// The first page of a project: what to do next, its health, its money and its alerts, and the way from idea to close.

const TONE = { good: 'text-brand', warn: 'text-amber-400', bad: 'text-danger', na: 'text-muted' } as const, BAR = { good: 'bg-brand', warn: 'bg-amber-500', bad: 'bg-danger', na: 'bg-line' } as const;
const WORD = { good: 'Good', warn: 'Watch', bad: 'Act now', na: 'No data' } as const, ICON = { time: Clock, cost: CircleDollarSign, scope: Target, quality: ShieldCheck, safety: HardHat } as const;
const TAB_OF: Record<string, string> = { time: 'progress', cost: 'cost', scope: 'wbs', quality: 'quality', safety: 'hse' };
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString() : '');

export default function ProjectHome({ d, onTab }: { d: Detail; onTab: (t: string) => void }) {
    const h = d.home, f = d.funding, b = d.budget, cur = d.project.currency, used = b.committed + b.otherActual, open = (tab: string) => (tab === 'funding' && !f.funded ? navigate(`organization_home/prj_budget/ask-allocation-${d.project.id}`) : onTab(tab));
    const total = Math.max(1, f.allocated, used), parts: Array<[string, number, string]> = [['Spent', b.actual, 'bg-brand'], ['Ordered, not spent', Math.max(0, used - b.actual), 'bg-brand/50'], ['Left', Math.max(0, f.allocated - used), 'bg-line']];
    return <div className='space-y-3'>
        <section className='space-y-1 rounded-2xl border-2 border-brand bg-panel p-3'><h2 className='text-sm font-semibold text-ink'>Do next</h2>
            {!h.next.length && <p className='text-sm text-soft'>Nothing is open.</p>}
            <ul className='divide-y divide-line'>{h.next.map((x, i) => <li key={i}><button type='button' onClick={() => open(x.tab)} className='flex min-h-12 w-full items-center gap-3 py-2 text-left'><span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${x.mine ? 'bg-brand' : 'bg-line'}`} /><span className='min-w-0 flex-1'><span className={`block break-words text-sm text-ink ${x.mine ? 'font-semibold' : ''}`}>{x.text}</span><span className='block text-xs text-muted'>{x.mine ? 'You' : `Waits for ${x.who || 'the team'}`}</span></span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button></li>)}</ul></section>
        {h.alerts.length > 0 && <Section title={`Alerts (${h.alerts.length})`}><ul className='divide-y divide-line'>{h.alerts.map((a, i) => <li key={i}><button type='button' onClick={() => open(a.tab)} className='flex min-h-11 w-full items-center gap-3 py-2 text-left text-sm text-ink'><AlertTriangle aria-hidden className={`h-4 w-4 shrink-0 ${a.tone === 'bad' ? 'text-danger' : 'text-amber-400'}`} /><span className='min-w-0 flex-1 break-words'>{a.text}</span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button></li>)}</ul></Section>}
        <div className='grid gap-3 lg:grid-cols-2'>
            <Section title='Health'><div className='flex items-center gap-4'><Ring value={h.percent} label='Complete' /><ul className='min-w-0 flex-1'>{h.signals.map((s) => { const Icon = ICON[s.key]; return <li key={s.key}><button type='button' onClick={() => onTab(TAB_OF[s.key])} className='flex min-h-11 w-full items-center gap-2 text-left'><Icon aria-hidden className={`h-4 w-4 shrink-0 ${TONE[s.rating]}`} /><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{s.label}</span><span className='block text-xs text-soft'>{s.text}</span></span><span className='flex shrink-0 items-center gap-1 text-xs text-soft'><span aria-hidden className={`h-2 w-2 rounded-full ${BAR[s.rating]}`} />{WORD[s.rating]}</span></button></li>; })}</ul></div></Section>
            <Section title='Budget' right={<Button variant='secondary' onClick={() => onTab('funding')}>Details</Button>}>
                <p className='break-words text-2xl font-bold tabular-nums text-ink'>{money(Math.round(f.allocated), cur)}</p><p className='text-xs text-muted'>{f.funded ? 'Allocated' : `No budget allocated. Approved: ${money(b.base + b.added, cur)}`}</p>
                <div className='flex h-4 gap-0.5 overflow-hidden rounded-full bg-page' role='img' aria-label={parts.map(([l, v]) => `${l} ${Math.round((v / total) * 100)}%`).join(', ')}>{parts.map(([l, v, c]) => (v > 0 ? <div key={l} className={c} style={{ width: `${(v / total) * 100}%` }} /> : null))}</div>
                <ul>{parts.map(([l, v, c]) => <li key={l} className='flex items-center justify-between gap-2 py-1 text-sm'><span className='flex items-center gap-2 text-soft'><span aria-hidden className={`h-2.5 w-2.5 rounded-full ${c}`} />{l}</span><span className='tabular-nums text-ink'>{money(Math.round(v))}</span></li>)}</ul>
            </Section>
        </div>
        <Section title='From idea to close'><LifeLine d={d} /></Section>
    </div>;
}
function LifeLine({ d }: { d: Detail }) {
    const list = useRef<HTMLOListElement>(null), l = d.home.life;
    useEffect(() => { const el = list.current?.querySelector<HTMLElement>('[aria-current="step"]'); if (el && list.current) list.current.scrollLeft = el.offsetLeft - 60; }, [d.project.phase]);
    return <ol ref={list} className='relative flex overflow-x-auto overscroll-x-contain pb-2'>{l.map((x, i) => <li key={x.key} aria-current={x.state === 'now' ? 'step' : undefined} className='w-28 shrink-0'><div className='flex items-center'><span aria-hidden className={`h-0.5 flex-1 ${i === 0 ? 'bg-transparent' : x.state === 'next' ? 'bg-line' : 'bg-brand'}`} /><span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold ${x.state === 'done' ? 'border-brand bg-brand text-onbrand' : x.state === 'now' ? 'border-brand text-brand' : 'border-line text-muted'}`}>{x.state === 'done' ? <Check className='h-4 w-4' /> : i + 1}</span><span aria-hidden className={`h-0.5 flex-1 ${i === l.length - 1 ? 'bg-transparent' : x.state === 'done' ? 'bg-brand' : 'bg-line'}`} /></div><p className={`mt-1 px-1 text-center text-xs ${x.state === 'now' ? 'font-semibold text-ink' : x.state === 'done' ? 'text-ink' : 'text-muted'}`}>{x.label}</p><p className='px-1 text-center text-[11px] text-muted'>{x.state === 'now' ? `Since ${day(x.at)}` : day(x.at)}</p>{x.by && <p className='break-words px-1 text-center text-[11px] text-muted'>{x.by}</p>}</li>)}</ol>;
}

// ----- The money by year -----

export function ProjectFunding({ d }: { d: Detail }) {
    const f = d.funding, cur = d.project.currency, b = d.budget, used = b.committed + b.otherActual, ask = (k: string) => navigate(`organization_home/prj_budget/ask-${k}-${d.project.id}`);
    return <div className='space-y-3'>
        <div className='grid grid-cols-2 gap-2'>{([['Allocated', f.allocated], ['Released by today', f.released], ['Ordered', used], ['Can be ordered now', Math.max(0, Math.min(f.released - used, b.working - used))]] as const).map(([l, v]) => <div key={l} className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>{l}</p><p className='break-words text-sm font-semibold tabular-nums text-ink'>{money(Math.round(v), cur)}</p></div>)}</div>
        {!f.funded && <Alert tone='warn'>No budget is allocated yet, so no purchase order can be approved.</Alert>}
        <div className='flex flex-wrap gap-2'>{(!f.funded || f.plan.length > 0 || f.allocated + 0.01 < b.base + b.added) && <Button onClick={() => ask('allocation')}>Ask for budget</Button>}{(f.laterThisYear > 0 || f.nextYear > 0) && <Button variant='secondary' onClick={() => ask('early')}>Early release</Button>}{f.funded && <Button variant='secondary' onClick={() => ask('unbudgeted')}>Not budgeted</Button>}{f.funded && <Button variant='secondary' onClick={() => navigate('organization_home/prj_budget/ask-shift')}>Shift</Button>}</div>
        {f.years.map((y) => <Section key={y.fy} title={`${y.label}, ${money(y.net, cur)}`}><div className='grid grid-cols-4 gap-2 text-center text-xs'>{y.quarters.map((q, i) => { const on = y.fy < f.fy || (y.fy === f.fy && i + 1 <= f.quarter); return <div key={i} className={`rounded-lg border p-2 ${on ? 'border-brand bg-brand/10' : 'border-line'}`}><p className='text-muted'>Q{i + 1}</p><p className='break-all font-semibold tabular-nums text-ink'>{q.toLocaleString()}</p><p className='text-muted'>{on ? 'Released' : 'Later'}</p></div>; })}</div>{y.phaseMoved && <p className='text-xs text-soft'>Budget has moved since allocation. The phase amounts below are the original assignments.</p>}{Object.entries(y.phases ?? {}).map(([id, amount]) => <p key={id} className='text-xs text-soft'>{f.phaseNames[id] || id}: {money(amount, cur)}</p>)}{y.ahead !== 0 && <p className='text-xs text-soft'>{y.ahead > 0 ? `${money(y.ahead, cur)} came early from the next year` : `${money(-y.ahead, cur)} was used the year before`}</p>}{y.carriedIn > 0 && <p className='text-xs text-soft'>{money(y.carriedIn, cur)} moved on from the year before</p>}</Section>)}
        {f.plan.map((y) => <Section key={y.fy} title={`${y.fy}, ${money(y.quarters.reduce((s, x) => s + x, 0), cur)}`} right={<Badge>Planned</Badge>}><p className='text-sm text-soft'>Request allocation when the budget of this year is approved.</p>{Object.entries(y.phases ?? {}).map(([id, amount]) => <p key={id} className='text-xs text-soft'>{f.phaseNames[id] || id}: {money(amount, cur)}</p>)}</Section>)}
    </div>;
}

// ----- Sprints -----

type Show = 'board' | 'backlog' | 'sprints';
export function Sprints({ d, reload }: { d: Detail; reload: () => void }) {
    const [a, setA] = useState<Agile>(d.agile), [show, setShow] = useState<Show>('board'), [item, setItem] = useState<WorkItem | null>(null), [sprint, setSprint] = useState<Sprint | null>(null), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), confirm = useConfirm();
    const v = sprintView(a, todayIso()), may = (d.rights.onTeam && d.project.status === 'active') || d.can.editPlan.ok, own = v.active ? a.items.filter((x) => x.sprint === v.active!.no) : [], name = (u: string) => d.users.find((x) => x.id === u.replace(/^\+/, ''))?.name ?? '';
    // Each change is saved at once, so that a board on a phone never loses a move.
    const save = async (next: Agile) => { setBusy(true); setProblem(''); try { await prjCall('save', { id: d.project.id, what: 'sprints', agile: next }); setA(next); setItem(null); setSprint(null); reload(); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    const put = (x: WorkItem) => save({ ...a, items: a.items.some((y) => y.id === x.id) ? a.items.map((y) => (y.id === x.id ? x : y)) : [...a.items, x] }), nextId = `W-${Math.max(0, ...a.items.map((x) => Number(x.id.slice(2)) || 0)) + 1}`, blank: WorkItem = { id: nextId, title: '', points: 3, status: 'todo', sprint: show === 'board' ? v.active?.no ?? 0 : 0, owner: '', accept: '', doneAt: '' };
    const card = (x: WorkItem) => <li key={x.id}><button type='button' onClick={() => setItem(x)} className='flex min-h-12 w-full items-center gap-3 py-2 text-left'><span className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-page text-xs font-semibold text-ink'>{x.points}</span><span className='min-w-0 flex-1'><span className='block break-words text-sm text-ink'>{x.title}</span><span className='block text-xs text-muted'>{[x.sprint ? `Sprint ${x.sprint}` : 'Not in a sprint', name(x.owner)].filter(Boolean).join(', ')}</span></span>{show !== 'board' && <Badge tone={x.status === 'done' ? 'brand' : 'muted'}>{ITEM_STATUS[x.status]}</Badge>}</button></li>;
    return <div className='space-y-3'>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <div className='grid grid-cols-3 gap-2 text-center'>{([['Done', `${v.percent}%`], ['Speed', v.velocity === null ? '—' : `${v.velocity}`], ['Sprints left', v.sprintsLeft === null ? '—' : `${v.sprintsLeft}`]] as const).map(([l, x]) => <div key={l} className='rounded-xl border border-line bg-panel p-2'><p className='text-xs text-muted'>{l}</p><p className='text-lg font-bold text-ink'>{x}</p></div>)}</div>
        <div className='flex items-end gap-2'><div className='min-w-0 flex-1'><Segmented label='Sprint views' value={show} onChange={setShow} options={[{ value: 'board', label: 'Board' }, { value: 'backlog', label: 'All work' }, { value: 'sprints', label: 'Sprints' }]} /></div>{may && <Button onClick={() => (show === 'sprints' ? setSprint({ no: a.sprints.length + 1, goal: '', start: '', end: '', status: 'planned', review: '' }) : setItem(blank))}>Add</Button>}</div>
        {show === 'board' && (v.active ? <><Section title={`Sprint ${v.active.no}: ${v.active.goal}`}><p className='text-xs text-muted'>{v.active.start} to {v.active.end}</p>{v.burn.length > 1 && <Lines points={v.burn} cur='' series={[{ key: 'ideal', label: 'Plan', cls: 'stroke-muted', dash: true }, { key: 'left', label: 'Work left', cls: 'stroke-brand' }]} />}</Section><div className='grid gap-3 lg:grid-cols-3'>{(Object.keys(ITEM_STATUS) as ItemStatus[]).map((s) => <Section key={s} title={`${ITEM_STATUS[s]} (${own.filter((x) => x.status === s).length})`}><ul className='divide-y divide-line'>{own.filter((x) => x.status === s).map(card)}</ul></Section>)}</div></> : <Section title='No sprint is running'><p className='text-sm text-soft'>Add the work, plan a sprint and start it.</p></Section>)}
        {show === 'backlog' && <Section title={`All work (${a.items.length})`}><ul className='divide-y divide-line'>{[...a.items].sort((x, y) => Number(x.status === 'done') - Number(y.status === 'done') || (y.sprint || -1) - (x.sprint || -1)).map(card)}</ul>{!a.items.length && <p className='text-sm text-soft'>Nothing yet.</p>}</Section>}
        {show === 'sprints' && <Section title='Sprints'><ul className='divide-y divide-line'>{[...a.sprints].reverse().map((s) => <li key={s.no}><button type='button' onClick={() => setSprint(s)} className='flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left'><span className='min-w-0'><span className='block break-words text-sm font-semibold text-ink'>{s.no}. {s.goal}</span><span className='block text-xs text-muted'>{s.start} to {s.end}</span></span><Badge tone={s.status === 'active' ? 'brand' : 'muted'}>{s.status === 'active' ? 'Running' : s.status === 'closed' ? 'Closed' : 'Planned'}</Badge></button></li>)}</ul>{!a.sprints.length && <p className='text-sm text-soft'>None yet.</p>}</Section>}
        {item && <Sheet title={a.items.some((x) => x.id === item.id) ? item.id : 'New work'} onClose={() => setItem(null)} footer={may ? <Button className='flex-1' busy={busy} disabled={item.title.trim().length < 3} onClick={() => void put(item)}>Save</Button> : undefined}>
            <Field label='What must be done? *' value={item.title} maxLength={160} onChange={(e) => setItem({ ...item, title: e.target.value })} />
            <div><p className='mb-1 text-sm text-soft'>Size</p><div role='radiogroup' aria-label='Size' className='grid grid-cols-6 gap-1'>{POINTS.map((n) => <button key={n} type='button' role='radio' aria-checked={item.points === n} onClick={() => setItem({ ...item, points: n })} className={`h-11 rounded-lg border text-sm font-semibold ${item.points === n ? 'border-brand bg-brand text-onbrand' : 'border-line text-ink'}`}>{n}</button>)}</div></div>
            <Segmented label='Status' value={item.status} onChange={(status) => setItem({ ...item, status })} options={(Object.keys(ITEM_STATUS) as ItemStatus[]).map((s) => ({ value: s, label: ITEM_STATUS[s] }))} />
            <SelectField label='Sprint' value={String(item.sprint)} onChange={(e) => setItem({ ...item, sprint: Number(e.target.value) })}><option value='0'>Later</option>{a.sprints.filter((s) => s.status !== 'closed' || s.no === item.sprint).map((s) => <option key={s.no} value={s.no}>{s.no}. {s.goal}</option>)}</SelectField>
            <PersonPick label='Who?' value={item.owner.replace(/^\+/, '')} users={d.users} members={d.members} empty='Not decided' onPick={(u) => setItem({ ...item, owner: u ? `${u.outside ? '+' : ''}${u.uid}` : '' })} />
            <TextArea label='It is done when' rows={2} value={item.accept} maxLength={600} onChange={(e) => setItem({ ...item, accept: e.target.value })} />
        </Sheet>}
        {sprint && <Sheet title={`Sprint ${sprint.no}`} onClose={() => setSprint(null)} footer={may && a.sprints.find((s) => s.no === sprint.no)?.status !== 'closed' ? <Button className='flex-1' busy={busy} onClick={() => void save({ ...a, sprints: a.sprints.some((s) => s.no === sprint.no) ? a.sprints.map((s) => (s.no === sprint.no ? sprint : s)) : [...a.sprints, sprint] })}>Save</Button> : undefined}>
            {problem && <Alert tone='error'>{problem}</Alert>}
            <Field label='What must it achieve? *' value={sprint.goal} maxLength={300} onChange={(e) => setSprint({ ...sprint, goal: e.target.value })} />
            <div className='grid grid-cols-2 gap-3'><Field label='Start *' type='date' value={sprint.start} onChange={(e) => setSprint({ ...sprint, start: e.target.value, end: sprint.end || (e.target.value ? new Date(Date.parse(e.target.value) + 14 * 86_400_000).toISOString().slice(0, 10) : '') })} /><Field label='End *' type='date' min={sprint.start} value={sprint.end} onChange={(e) => setSprint({ ...sprint, end: e.target.value })} /></div>
            <Segmented label='Status' value={sprint.status} onChange={(status) => setSprint({ ...sprint, status })} options={[{ value: 'planned', label: 'Planned' }, { value: 'active', label: 'Running' }, { value: 'closed', label: 'Closed' }]} />
            {sprint.status === 'closed' && <TextArea label='What was shown, and what did you learn? *' rows={3} value={sprint.review} maxLength={2000} onChange={(e) => setSprint({ ...sprint, review: e.target.value })} />}
        </Sheet>}
        {confirm.sheet}
    </div>;
}
export function MethodCard({ d, reload }: { d: Detail; reload: () => void }) {
    const [m, setM] = useState<Method>(d.method), confirm = useConfirm();
    return <Section title='How it is run'><MethodPick value={m} onChange={setM} disabled={!d.can.editPlan.ok} />{m !== d.method && <Button className='w-full' onClick={() => confirm.ask({ title: 'Change the method', message: METHODS[m].label, confirmLabel: 'Change', reason: { label: 'Reason', minLength: 10, placeholder: '' } }, async (reason) => { await prjCall('save', { id: d.project.id, what: 'method', method: m, reason }); reload(); })}>Change to {METHODS[m].label.toLowerCase()}</Button>}{confirm.sheet}</Section>;
}
export function MethodPick({ value, onChange, suggested, disabled }: { value: Method; onChange: (m: Method) => void; suggested?: Method; disabled?: boolean }) {
    return <div role='radiogroup' aria-label='How it is run' className='space-y-2'>{(Object.keys(METHODS) as Method[]).map((k) => <button key={k} type='button' role='radio' aria-checked={value === k} disabled={disabled} onClick={() => onChange(k)} className={`w-full rounded-xl border p-3 text-left ${value === k ? 'border-brand bg-brand/10' : 'border-line'}`}><span className='flex items-center justify-between gap-2 text-sm font-semibold text-ink'>{METHODS[k].label}{suggested === k && <Badge tone='brand'>Suggested</Badge>}</span><span className='block text-xs text-soft'>{METHODS[k].text}</span></button>)}</div>;
}
