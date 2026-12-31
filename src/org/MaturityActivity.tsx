import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Flame, Minus, Plus, LifeBuoy, TrendingUp, Zap } from 'lucide-react';
import { Button, Spinner } from '../admin/kit';
import Sheet from '../components/Sheet';
import { Segmented, messageOf } from '../components/screen';
import { Alert, Field, SelectField, TextArea } from '../components/ui';
import { NO_EFFECT, RANGES, effectOf, podium, startOf, together, type Area, type Effect, type Range, type Ranked } from '../shared/maturityActivity';
import { cellsIn, readInsight, type Cell } from '../shared/maturityInsight';
import { REF_INK, scoreInk } from '../shared/score';
import { EmptyState, PEOPLE_MARK, SITE_MARK, Section as Panel, Tile, day, post, programMark, today, typeMark, type Dashboard, type Mark } from './maturityUi';

// What was really done, and what it changed: a line on the dashboard and in the assessment, with the details behind a tap,
// and the page for management with the most and least active places and people.

export interface Activity { now: string; management: boolean; areas: Area[]; names: Record<string, string>; people: Array<{ uid: string; name: string }> }
/** Read beside the page, and again whenever its data changed. */
export function useActivity(data: unknown, people = false) {
    const [value, setValue] = useState<Activity | null>(null), [error, setError] = useState('');
    useEffect(() => { let on = true; void post<Activity>('activity', { people }).then((v) => { if (on) { setValue(v); setError(''); } }).catch((e) => { if (on) setError(messageOf(e)); }); return () => { on = false; }; }, [data, people]);
    return { value, error };
}
const areaOf = (a: Activity, c: Pick<Cell, 'sectionId' | 'code'>) => a.areas.find((x) => x.sectionId === c.sectionId && x.programCode === c.code);
const closedOn = (c: Cell) => c.history.at(-1)?.day ?? '';
export const effectIn = (a: Activity, cells: Cell[], range: Range, only?: (u: string) => boolean): Effect => together(cells.map((c) => { const x = areaOf(a, c); return x ? effectOf(x, startOf(range, a.now, closedOn(c)), only) : NO_EFFECT; }));

const points = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}`;
export function Impact({ n }: { n: number }) { const Icon = n > 0 ? ArrowUpRight : n < 0 ? ArrowDownRight : Minus; return <span className='inline-flex items-center gap-0.5 whitespace-nowrap font-semibold tabular-nums' style={{ color: n ? scoreInk(n > 0 ? 100 : 0) : undefined }}><Icon aria-hidden className='h-3.5 w-3.5' />{points(n)}</span>; }
/** One line: the last 24 hours, and a tap for the rest. */
export function ActivityLine({ effect, onClick }: { effect: Effect; onClick: () => void }) {
    return <button type='button' onClick={onClick} className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line bg-panel px-3 text-left text-xs text-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><Zap aria-hidden className='h-4 w-4 shrink-0' style={{ color: REF_INK }} /><span className='min-w-0 flex-1 truncate'><strong className='text-ink'>24 h</strong> {effect.count ? `${effect.count} ${effect.count === 1 ? 'change' : 'changes'}, ${effect.people} ${effect.people === 1 ? 'person' : 'people'}` : 'No change'}</span><Impact n={effect.impact} /></button>;
}
export function EffectFigures({ e }: { e: Effect }) {
    const list: Array<[string, number]> = [['Raised', e.raised], ['Lowered', e.lowered], ['Proof', e.proof], ['Plans', e.plans], ['Actions done', e.done], ['Suggestions', e.ideas]];
    return <><div className='flex items-center justify-between rounded-xl bg-page p-3'><span className='text-sm text-soft'>Effect on the score</span><span className='text-lg'><Impact n={e.impact} /> <span className='text-xs text-muted'>of 5 · {e.impact > 0 ? '+' : ''}{(e.impact * 25).toFixed(1)}%</span></span></div><dl className='grid grid-cols-3 gap-2 text-center'>{list.map(([label, n]) => <div key={label} className='rounded-xl bg-page p-2'><dd className='text-lg font-bold tabular-nums text-ink'>{n}</dd><dt className='text-xs text-muted'>{label}</dt></div>)}</dl></>;
}
export function ActivitySheet({ title, of, rows, onClose }: { title: string; of: (r: Range) => Effect; rows?: (r: Range) => Array<{ key: string; name: string; mark: Mark; e: Effect; run?: () => void }>; onClose: () => void }) {
    const [range, setRange] = useState<Range>('day'), e = of(range), list = (rows?.(range) ?? []).filter((r) => r.e.count).sort((a, b) => b.e.count - a.e.count);
    return <Sheet title={title} onClose={onClose}><Segmented<Range> label='Time' value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map((r) => ({ value: r, label: r === 'since' ? 'Since last' : RANGES[r] }))} />
        <p className='text-xs text-muted'>{range === 'day' ? 'The last 24 hours.' : range === 'month' ? 'The last 30 days, but not before the last closed assessment.' : 'Since the last closed assessment, for five weeks at most.'} Taps back and forth do not count.</p><EffectFigures e={e} />
        {list.length > 0 && <ul className='divide-y divide-line'>{list.map((r) => <li key={r.key}><button type='button' disabled={!r.run} onClick={r.run} className='flex min-h-12 w-full items-center gap-3 py-2 text-left text-sm'><Tile mark={r.mark} small /><span className='min-w-0 flex-1 break-words text-ink'>{r.name}</span><span className='tabular-nums text-muted'>{r.e.count}</span><Impact n={r.e.impact} /></button></li>)}</ul>}
    </Sheet>;
}

// ----- Management -----

type By = 'cost_center' | 'program' | 'site' | 'person';
export function ManagementPage({ data }: { data: Dashboard }) {
    const { value: a, error } = useActivity(data, true), x = useMemo(() => readInsight(data), [data]), [by, setBy] = useState<By>('cost_center'), [range, setRange] = useState<Range>('month'), [code, setCode] = useState(''), [open, setOpen] = useState<{ item: Ranked; cells: Cell[] } | null>(null), [notice, setNotice] = useState('');
    if (error) return <Alert tone='error'>{error}</Alert>; if (!a) return <Spinner />; if (!a.management) return <EmptyState title='For management'>Managers and coordinators see this page.</EmptyState>;
    const cells = cellsIn(x, [x.root], code ? [code] : []), group = (key: (c: Cell) => string, name: (c: Cell) => string) => [...new Map(cells.map((c) => [key(c), name(c)])).entries()].map(([id, n]) => { const mine = cells.filter((c) => key(c) === id); return { id, name: n, cells: mine, effect: effectIn(a, mine, range) }; });
    // People are those who hold a role here, so that somebody without any activity shows as well.
    const teams = (c: Cell): string[] => { const s = data.sites.flatMap((y) => y.sections).find((y) => y.id === c.sectionId), t = s?.programs[c.code]?.teams ?? {}; return [...(t.assessee?.keys ?? []), ...(t.champion?.keys ?? [])]; };
    const persons = () => [...new Set([...cells.flatMap(teams), ...a.areas.filter((y) => cells.some((c) => c.sectionId === y.sectionId && c.code === y.programCode)).flatMap((y) => y.events.map((e) => e.u))])].map((u) => { const mine = cells.filter((c) => teams(c).includes(u) || areaOf(a, c)?.events.some((e) => e.u === u)); return { id: u, name: a.names[u] ?? data.names[u] ?? 'Someone in your organization', cells: mine, effect: effectIn(a, mine, range, (y) => y === u) }; });
    const list = by === 'person' ? persons() : by === 'program' ? group((c) => c.code, (c) => data.programs.find((p) => p.code === c.code)?.name ?? c.code) : by === 'site' ? group((c) => c.siteId, (c) => c.siteName) : group((c) => c.sectionId, (c) => c.name), p = podium(list), total = effectIn(a, cells, range);
    const markOf = (id: string): Mark => (by === 'program' ? programMark(id) : by === 'site' ? SITE_MARK : by === 'person' ? PEOPLE_MARK : typeMark(data.sites.flatMap((s) => s.sections).find((s) => s.id === id)?.type ?? ''));
    const panel = (title: string, Icon: typeof Flame, hue: number, note: string, rows: Ranked[], figure: (r: Ranked) => string) => <Panel title={title} mark={[hue, Icon]} note={note}>{rows.length ? <ol className='divide-y divide-line'>{rows.map((r, i) => <li key={r.id} className='flex items-center gap-3 py-2.5'><span className='w-4 text-sm font-bold tabular-nums text-muted'>{i + 1}</span><Tile mark={markOf(r.id)} small /><span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{r.name}</span><span className='flex flex-wrap gap-x-2 text-xs text-muted'>{figure(r)}<Impact n={r.effect.impact} /></span></span><Button variant='secondary' onClick={() => setOpen({ item: r, cells: list.find((y) => y.id === r.id)!.cells })}><Plus aria-hidden className='h-4 w-4' />Action</Button></li>)}</ol> : <p className='text-sm text-muted'>Nobody yet.</p>}</Panel>, count = (r: Ranked) => `${r.effect.count} ${r.effect.count === 1 ? 'change' : 'changes'}`;
    return <>
        <div className='sticky top-0 z-10 space-y-2 bg-page pb-2'><Segmented<By> label='Rank' value={by} onChange={setBy} options={[{ value: 'cost_center', label: 'Cost centers' }, { value: 'program', label: 'Programs' }, { value: 'site', label: 'Sites' }, { value: 'person', label: 'People' }]} /><Segmented<Range> label='Time' value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map((r) => ({ value: r, label: r === 'since' ? 'Since last' : RANGES[r] }))} /></div>
        {notice && <Alert tone='success'>{notice}</Alert>}
        <div className='grid items-start gap-3 lg:grid-cols-3'>{panel('Most active', Flame, 28, 'Most real changes, proof, plans and closed actions.', p.active, count)}{panel('Most progress', TrendingUp, 150, 'Highest gain in score.', p.progress, count)}{panel('Least active', LifeBuoy, 214, 'Lowest number of changes. Ask first what holds them back.', p.quiet, count)}</div>
        <Panel title='All together' note={`${cells.length} ${cells.length === 1 ? 'area' : 'areas'}: one program in one cost center.`}><SelectField label='Program' value={code} onChange={(e) => setCode(e.target.value)}><option value=''>All programs</option>{data.programs.filter((y) => y.enabled).map((y) => <option key={y.code} value={y.code}>{y.name}</option>)}</SelectField><EffectFigures e={total} /></Panel>
        {open && <DirectSheet data={data} people={a.people} person={by === 'person' ? open.item.id : ''} title={open.item.name} cells={open.cells} onClose={() => setOpen(null)} onDone={() => { setOpen(null); setNotice('The action is sent.'); }} />}
    </>;
}
/** An action that management gives. It belongs to one program in one cost center, so that its champion can verify it. */
function DirectSheet({ data, people, person, title: about, cells, onClose, onDone }: { data: Dashboard; people: Activity['people']; person: string; title: string; cells: Cell[]; onClose: () => void; onDone: () => void }) {
    const weakest = [...cells].sort((p, q) => (p.history.at(-1)?.score ?? 0) - (q.history.at(-1)?.score ?? 0)), [at, setAt] = useState(weakest[0] ? `${weakest[0].sectionId}|${weakest[0].code}` : ''), cell = cells.find((c) => `${c.sectionId}|${c.code}` === at), owners = data.sites.flatMap((s) => s.sections).find((s) => s.id === cell?.sectionId)?.programs[cell?.code ?? '']?.teams?.assessee?.keys ?? [], [chosen, setOwner] = useState(person), owner = chosen || owners[0] || '', [title, setTitle] = useState(''), [due, setDue] = useState(''), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const errors = { title: title.trim() ? undefined : 'Say what is done.', owner: owner ? undefined : 'Choose a person.', due: !due ? 'Choose the last day.' : due < today() ? 'Today or later.' : undefined, at: at ? undefined : 'Choose an area.' };
    async function save() { setChecked(true); if (Object.values(errors).some(Boolean) || !cell) return; setBusy(true); setProblem(''); try { await post('action/direct', { sectionId: cell.sectionId, programCode: cell.code, title: title.trim(), owner, dueDate: due }); onDone(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title={`Action for ${about}`} onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} onClick={() => void save()}>Send</Button></>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <SelectField label='Area' required value={at} error={checked ? errors.at : undefined} hint='The lowest score comes first.' onChange={(e) => setAt(e.target.value)}>{weakest.map((c) => <option key={c.sectionId + c.code} value={`${c.sectionId}|${c.code}`}>{`${c.name}, ${data.programs.find((p) => p.code === c.code)?.name ?? c.code}`}</option>)}</SelectField>
        <TextArea label='What must be done' required rows={2} maxLength={300} value={title} error={checked ? errors.title : undefined} onChange={(e) => setTitle(e.target.value)} />
        <SelectField label='Person' required value={owner} error={checked ? errors.owner : undefined} hint='It reaches them in To-do, email, chat and calendar.' onChange={(e) => setOwner(e.target.value)}><option value=''>Choose a person</option>{people.map((p) => <option key={p.uid} value={p.uid}>{p.name}</option>)}</SelectField>
        <Field label='Done by' type='date' required min={today()} value={due} error={checked ? errors.due : undefined} hint={cell?.due && cell.due > today() ? `The next assessment is due on ${day(cell.due)}.` : undefined} onChange={(e) => setDue(e.target.value)} />
    </Sheet>;
}
