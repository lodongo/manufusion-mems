import { percentOf } from '../shared/maturity';
import { useMemo, useState } from 'react';
import { BookOpenText, ChevronRight, History, Pencil } from 'lucide-react';
import { Button, Spinner, useLoad } from '../admin/kit';
import Sheet from '../components/Sheet';
import { Screen, Segmented, messageOf } from '../components/screen';
import { Alert, Field, SearchField, TextArea } from '../components/ui';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { tap, type Choice } from '../shared/maturityAssess';
import { AUDIENCES, GROUPS, plain, type Article, type Audience, type Block, type Demo, type Group, type Release } from '../shared/moduleDocs';
import { REF_FILL, scoreFill } from '../shared/score';
import { Levels, Track } from './MaturityAssessment';
import { Badge, EmptyState, OpenRow, Section as Panel, day } from './maturityUi';

// The documentation of a module, for the kinds of reader that the signed-in person is. The server sends nothing else.

type Note = { text: string; version: number; at: string; by: string };
type Guide = { module: string; name: string; audiences: Audience[]; articles: Article[]; releases: Release[]; canWrite: boolean; notes: Record<string, Note> };
const useGuide = (module: string, api: string) => useLoad(() => callBackend<Guide>(`${api || ORG[module]}/get`, { module }), [module]);
/** Where a module serves its documentation. */
const ORG: Record<string, string> = { MAT: '/api/org/maturity/docs' };

// ----- Live examples -----

function LevelDemo() {
    const [choice, setChoice] = useState<Choice>({ score: null, plan: null }), [before, setBefore] = useState<number | null>(2), text = ['Nothing is agreed yet.', 'Some people do it, now and then.', 'It is agreed, and everyone does it.', 'It is checked, and exceptions are followed up.', 'It gets better from what is learned.'];
    return <div className='space-y-2'><p className='text-xs text-muted'>Try it. Nothing is saved.</p><Levels levels={text.map((description, i) => ({ level: i + 1, description }))} choice={choice} start={2} onTap={(n) => { const next = tap(choice, n, before); if (next.score === n) setBefore(choice.score ?? 2); setChoice(next); }} /></div>;
}
function TrackDemo() {
    const [now, setNow] = useState(3), [plan, setPlan] = useState(4);
    return <div className='space-y-4'><Track start={2.4} now={now} planned={plan} target={2.7} snapshots={[{ name: 'Snapshot 1', score: 2.6 }]} /><div className='grid gap-3 sm:grid-cols-2'><label className='text-sm text-soft'>Now<input type='range' min={1} max={5} step={0.1} value={now} onChange={(e) => setNow(Number(e.target.value))} className='block h-11 w-full' /></label><label className='text-sm text-soft'>With plans<input type='range' min={1} max={5} step={0.1} value={plan} onChange={(e) => setPlan(Number(e.target.value))} className='block h-11 w-full' /></label></div></div>;
}
function ColorDemo() {
    const [score, setScore] = useState(2.8), target = 3, before = 3.6, below = score < target, state = below ? ['Below the target', 0] as const : score < before ? ['At the target, but lower than before', 50] as const : ['At the target or above', 100] as const;
    return <div className='space-y-3'><p className='text-sm text-ink'><strong style={{ color: scoreFill(state[1]) }}>{score.toFixed(1)}/5</strong> · {state[0]}</p><div aria-hidden className='relative h-4 rounded-full bg-line'><span className='absolute inset-y-0 left-0 rounded-full transition-all' style={{ width: percentOf(score) + '%', background: scoreFill(state[1]) }} /><span className='absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full' style={{ left: '50%', background: REF_FILL }} /><span className='absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-panel' style={{ left: '65%' }} /></div><label className='block text-sm text-soft'>Move the score. The target is 3.0, and last time it was 3.6.<input type='range' min={1} max={5} step={0.1} value={score} onChange={(e) => setScore(Number(e.target.value))} className='block h-11 w-full' /></label></div>;
}
const DEMOS: Record<Demo, () => React.ReactElement> = { levels: LevelDemo, track: TrackDemo, colors: ColorDemo };

function BlockView({ block: b }: { block: Block }) {
    if ('p' in b) return <p className='text-sm leading-relaxed text-ink'>{b.p}</p>;
    if ('h' in b) return <h3 className='pt-2 text-sm font-bold text-ink'>{b.h}</h3>;
    if ('steps' in b) return <ol className='space-y-2.5'>{b.steps.map((s, i) => <li key={i} className='flex gap-3 text-sm text-ink'><span aria-hidden className='flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-bold text-brand'>{i + 1}</span><span className='min-w-0 flex-1 pt-1'>{s}</span></li>)}</ol>;
    if ('list' in b) return <ul className='list-disc space-y-1.5 pl-5 text-sm text-ink'>{b.list.map((s, i) => <li key={i}>{s}</li>)}</ul>;
    if ('demo' in b) { const D = DEMOS[b.demo]; return <div className='rounded-2xl border border-line bg-page p-3'><D /></div>; }
    return <div className='overflow-x-auto overscroll-x-contain rounded-xl border border-line' tabIndex={0} role='region' aria-label={b.table.head.join(', ')}><table className='w-full min-w-[22rem] text-left text-sm'><thead className='bg-page text-xs text-muted'><tr>{b.table.head.map((x) => <th key={x} className='px-3 py-2 font-medium'>{x}</th>)}</tr></thead><tbody>{b.table.rows.map((r, i) => <tr key={i} className='border-t border-line align-top'>{r.map((x, n) => <td key={n} className={`break-words px-3 py-2 ${n ? 'text-soft' : 'font-medium text-ink'}`}>{x}</td>)}</tr>)}</tbody></table></div>;
}

/** Who reads it, as a color: everyone in the module color, organization admins yellow, module admins and MEMS light red. */
const levelOf = (a: Article): [string, number] | null => (a.for.includes('org_user') ? null : a.for.includes('org_admin') ? ['Organization admin', 48] : ['Module admin and MEMS', 2]);
const shade = (l: [string, number] | null) => (l ? { background: `color-mix(in oklab, hsl(${l[1]} 90% 55%) 12%, rgb(var(--c-panel)))`, borderColor: `color-mix(in oklab, hsl(${l[1]} 80% 50%) 40%, rgb(var(--c-line)))` } : undefined);

// ----- Pages -----

export function ModuleDocs({ module, base, api = '', onOpen }: { module: string; base: string; api?: string; onOpen?: (id: string) => void }) {
    const { data, error, loading } = useGuide(module, api), [query, setQuery] = useState(''), [view, setView] = useState<'articles' | 'changes'>('articles'), [who, setWho] = useState<Audience | 'all'>('all'), q = query.trim().toLowerCase(), open = onOpen ?? ((id: string) => navigate(`${base}/${id}`));
    const shown = useMemo(() => (data?.articles ?? []).filter((a) => (who === 'all' || a.for.includes(who)) && (!q || q.split(/\s+/).every((w) => (plain(a) + ' ' + (data?.notes[a.id]?.text ?? '')).toLowerCase().includes(w)))), [data, q, who]);
    if (loading && !data) return <Spinner />; if (!data) return <Alert tone='error'>{error || 'The documentation could not be loaded.'}</Alert>;
    return <>
        <div className='sticky top-0 z-10 space-y-2 bg-page pb-2'><SearchField label={`Search the documentation of ${data.name}`} value={query} onChange={(e) => setQuery(e.target.value)} /><Segmented label='Documentation' value={view} onChange={setView} options={[{ value: 'articles', label: 'Articles', count: shown.length }, { value: 'changes', label: 'What changed', count: data.releases.length }]} />
            {data.audiences.length > 1 && view === 'articles' && <p className='flex flex-wrap gap-2 text-xs text-soft'>{([['Everyone', null], ['Organization admin', 48], ['Module admin and MEMS', 2]] as Array<[string, number | null]>).map(([t, h]) => <span key={t} className='rounded-full border border-line px-2 py-0.5' style={shade(h === null ? null : [t, h])}>{t}</span>)}</p>}
            {data.audiences.length > 1 && view === 'articles' && <Segmented<Audience | 'all'> label='For' value={who} onChange={setWho} options={[{ value: 'all', label: 'Everyone' }, ...data.audiences.map((a) => ({ value: a, label: AUDIENCES[a] }))]} />}</div>
        {view === 'changes' ? data.releases.map((r) => <Panel key={r.version} title={`${r.version} · ${r.title}`} note={day(r.date)}><ul className='list-disc space-y-1.5 pl-5 text-sm text-ink'>{r.changes.map((c) => <li key={c}>{c}</li>)}</ul>{r.articles.length > 0 && <div className='flex flex-wrap gap-2'>{r.articles.map((id) => <button key={id} type='button' onClick={() => open(id)} className='min-h-11 rounded-full border border-line bg-page px-3 text-sm text-brand'>{data.articles.find((a) => a.id === id)?.title}</button>)}</div>}</Panel>)
            : shown.length ? (Object.keys(GROUPS) as Group[]).map((g) => { const list = shown.filter((a) => a.group === g); return list.length ? <Panel key={g} title={`${GROUPS[g]} (${list.length})`}><div>{list.map((a) => <ul key={a.id} className='my-1 rounded-xl border border-transparent px-1' style={shade(levelOf(a))}><OpenRow mark={[214, BookOpenText]} title={a.title} detail={a.summary} right={data.notes[a.id]?.text ? <Badge tone='info'>Own note</Badge> : undefined} onClick={() => open(a.id)} /></ul>)}</div></Panel> : null; }) : <EmptyState title='Nothing found'>Try another word.</EmptyState>}
    </>;
}
export function ModuleArticle({ module, id, base, api = '', onBack, onOpen }: { module: string; id: string; base: string; api?: string; onBack?: () => void; onOpen?: (id: string) => void }) {
    const { data, error, loading, reload } = useGuide(module, api), [editing, setEditing] = useState(false), [past, setPast] = useState(false), back = onBack ?? (() => navigate(base)), a = data?.articles.find((x) => x.id === id), note = data?.notes[id];
    if (loading && !data) return <Spinner />;
    if (!data || !a) return <Screen title='Documentation' onBack={back}><Alert tone='error'>{error || 'This article was not found, or it is not for you.'}</Alert></Screen>;
    const near = data.articles.filter((x) => x.group === a.group && x.id !== a.id).slice(0, 5), changed = data.releases.filter((r) => r.articles.includes(a.id));
    const open = onOpen ?? ((next: string) => navigate(`${base}/${next}`)), body = <>
        <section className='space-y-4 rounded-2xl border border-line bg-panel p-4' style={shade(levelOf(a))}>{levelOf(a) && <p><Badge tone={levelOf(a)![1] === 48 ? 'warn' : 'danger'}>{levelOf(a)![0]}</Badge></p>}<p className='text-sm text-soft'>{a.summary}</p>{a.body.map((b, i) => <BlockView key={i} block={b} />)}
            {!!a.links?.length && !onOpen && <div className='flex flex-wrap gap-2 border-t border-line pt-3'>{a.links.map((l) => <Button key={l.path} variant='secondary' onClick={() => navigate(l.path)}>{l.label}<ChevronRight aria-hidden className='h-4 w-4' /></Button>)}</div>}</section>
        {(note?.text || data.canWrite) && <Panel title='Note of your organization' note={note ? `Version ${note.version}, ${note.by || 'someone'}, ${day(note.at)}` : 'Add what is special here, such as local rules or contacts.'} right={<div className='flex gap-2'>{note && <Button variant='secondary' className='!px-3' aria-label='Earlier versions' title='Earlier versions' onClick={() => setPast(true)}><History aria-hidden className='h-4 w-4' /></Button>}{data.canWrite && <Button variant='secondary' onClick={() => setEditing(true)}><Pencil aria-hidden className='h-4 w-4' />{note?.text ? 'Edit' : 'Add'}</Button>}</div>}>{note?.text && <p className='whitespace-pre-wrap break-words text-sm text-ink'>{note.text}</p>}</Panel>}
        {near.length > 0 && <Panel title='Read next'><ul className='divide-y divide-line'>{near.map((x) => <OpenRow key={x.id} mark={[214, BookOpenText]} title={x.title} detail={x.summary} onClick={() => open(x.id)} />)}</ul></Panel>}
        <p className='px-1 text-xs text-muted'>For {a.for.map((f) => AUDIENCES[f].toLowerCase()).join(', ')}.{changed.length > 0 && ` Changed in ${changed.map((r) => `${r.version} (${day(r.date)})`).join(', ')}.`}</p>
        {editing && <NoteSheet module={module} article={a} note={note} onClose={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />}{past && <PastSheet module={module} id={id} onClose={() => setPast(false)} />}
    </>;
    return onOpen ? <div className='space-y-4'><Button variant='secondary' onClick={back}>All articles</Button><h3 className='text-lg font-semibold text-ink'>{a.title}</h3>{body}</div> : <Screen title={a.title} subtitle={`${data.name} · ${GROUPS[a.group]}`} onBack={back}>{body}</Screen>;
}
function NoteSheet({ module, article, note, onClose, onDone }: { module: string; article: Article; note?: Note; onClose: () => void; onDone: () => void }) {
    const [text, setText] = useState(note?.text ?? ''), [reason, setReason] = useState(''), [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    async function save() { setChecked(true); if (!reason.trim() || (!note && !text.trim())) return; setBusy(true); setProblem(''); try { await callBackend(`${ORG[module]}/note-save`, { article: article.id, text, reason: reason.trim(), version: note?.version ?? 0 }); onDone(); } catch (e) { setProblem(messageOf(e)); setBusy(false); } }
    return <Sheet title={article.title} onClose={onClose} footer={<><Button variant='secondary' className='flex-1' disabled={busy} onClick={onClose}>Cancel</Button><Button className='flex-1' busy={busy} onClick={() => void save()}>Save</Button></>}>{problem && <Alert tone='error'>{problem}</Alert>}<TextArea label='Note' required={!note} rows={8} maxLength={4000} value={text} error={checked && !note && !text.trim() ? 'Write the note.' : undefined} onChange={(e) => setText(e.target.value)} /><Field label='What did you change' required maxLength={300} value={reason} error={checked && !reason.trim() ? 'Say what you changed.' : undefined} onChange={(e) => setReason(e.target.value)} /></Sheet>;
}
function PastSheet({ module, id, onClose }: { module: string; id: string; onClose: () => void }) {
    const { data, error } = useLoad(() => callBackend<{ versions: Array<Note & { reason: string }> }>(`${ORG[module]}/history`, { article: id }), [id]);
    return <Sheet title='Earlier versions' onClose={onClose}>{error && <Alert tone='error'>{error}</Alert>}{!data ? <Spinner /> : <ul className='divide-y divide-line'>{data.versions.map((v) => <li key={v.version} className='space-y-1 py-3 text-sm'><p className='font-semibold text-ink'>Version {v.version}, {v.by}, {day(v.at)}</p><p className='text-xs text-muted'>{v.reason}</p><p className='whitespace-pre-wrap break-words text-soft'>{v.text}</p></li>)}</ul>}</Sheet>;
}
