import { useState } from 'react';
import { ChevronRight, GitBranch, History, Plus } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, SearchField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from './kit';
import { Segmented, messageOf } from '../components/screen';
import Sheet from '../components/Sheet';
import { EntryFields } from '../org/prj/EntryFields';
import { ATTRS, LISTS, LIST_NAMES, type Entry, type ListName } from '../shared/projectItems';

// MEMS Admin: the master lists of Projects. They start in GitHub; a change made here stays when a new release arrives.

type Core = Pick<Entry, 'code' | 'category' | 'name' | 'description' | 'attrs' | 'active'>;
interface Item extends Core { edited: boolean; from: 'github' | 'admin'; offer: Core | null }
interface Data { items: Item[]; version: number; updatedAt: string; updatedByName: string }
interface Change { version: number; at: string; byName: string; action: string; note: string; code: string; before: Core | null; after: Core | null }
const call = <T,>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/admin/projects/lists/${path}`, body), blank = (category: string): Item => ({ code: '', category, name: '', description: '', attrs: {}, active: true, edited: false, from: 'admin', offer: null });
const say = (list: ListName, c: Core) => [c.name, c.description, ...ATTRS[list].filter((a) => c.attrs[a.key]).map((a) => `${a.label}: ${c.attrs[a.key].split(',').map((x) => a.values[x] ?? x).join(', ')}`), c.active ? '' : 'Switched off'].filter(Boolean).join('. ');

export default function ProjectListsAdmin({ canWrite }: { canWrite: boolean }) {
    const [list, setList] = useState<ListName>('needs'), { data: d, error, reload } = useLoad(() => call<Data>('get', { list }), [list]), [cat, setCat] = useState(''), [q, setQ] = useState(''), [only, setOnly] = useState(false), [edit, setEdit] = useState<Item | null>(null), [notice, setNotice] = useState(''), [log, setLog] = useState(false);
    const items = d?.items ?? [], find = q.trim().toLowerCase(), cats = items.filter((x) => !x.category), waiting = items.filter((x) => x.offer), rows = only ? waiting : items.filter((x) => x.category && (find ? `${x.code} ${x.name} ${x.description}`.toLowerCase().includes(find) : x.category === cat)), at = items.find((x) => x.code === cat);
    const line = (x: Item, sub: string, onOpen: () => void) => <li key={x.code}><button type='button' onClick={onOpen} className='flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left'><span className='min-w-0'><span className={`block break-words text-sm font-semibold ${x.active ? 'text-ink' : 'text-muted'}`}>{x.name}</span><span className='block break-words text-xs text-soft'>{sub}</span></span><span className='flex shrink-0 items-center gap-1'>{x.offer ? <Badge tone='warn'>New in GitHub</Badge> : x.from === 'admin' ? <Badge tone='brand'>Added here</Badge> : x.edited ? <Badge tone='brand'>Changed here</Badge> : !x.active ? <Badge>Off</Badge> : null}<ChevronRight className='h-4 w-4 text-muted' /></span></button></li>;
    return <div className='space-y-3'>
        <Segmented label='Project lists' value={list} onChange={(v) => { setList(v); setCat(''); setQ(''); setOnly(false); }} options={LIST_NAMES.map((n) => ({ value: n, label: LISTS[n].label }))} />
        {notice && <Alert tone='success'>{notice}</Alert>}{error && <Alert tone='error'>{error}</Alert>}{!d && !error && <Spinner />}
        {d && <>
            <div className='flex items-center gap-2'><SearchField className='min-w-0 flex-1' label='Search the list' placeholder={`Search ${items.filter((x) => x.category).length} entries`} value={q} onChange={(e) => { setQ(e.target.value); setOnly(false); }} /><Button variant='secondary' onClick={() => setLog(true)}><History className='h-4 w-4' /> Changes</Button></div>
            {waiting.length > 0 && !only && <button type='button' onClick={() => setOnly(true)} className='flex min-h-12 w-full items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-left text-sm text-ink'><GitBranch className='h-5 w-5 shrink-0 text-warn' /><span className='flex-1'>{waiting.length === 1 ? 'One entry changed here has' : `${waiting.length} entries changed here have`} a newer version in GitHub</span><ChevronRight className='h-4 w-4 text-muted' /></button>}
            <section className='rounded-2xl border border-line bg-panel p-3'>
                <div className='flex items-center justify-between gap-2'><h2 className='min-w-0 text-sm font-semibold text-ink'>{only ? 'New in GitHub' : find ? `Found ${rows.length}` : at?.name ?? LISTS[list].hint}</h2>{(only || (cat && !find)) && <Button variant='secondary' onClick={() => { setCat(''); setOnly(false); }}>All categories</Button>}</div>
                {at && !find && !only && <button type='button' className='min-h-11 text-left text-sm text-soft' onClick={() => setEdit(at)}>{at.description} <span className='font-semibold text-brand'>Change category</span></button>}
                <ul className='divide-y divide-line'>{!cat && !find && !only ? cats.map((c) => line(c, `${c.code}. ${items.filter((x) => x.category === c.code && x.active).length} entries. ${c.description}`, () => setCat(c.code))) : rows.slice(0, 150).map((x) => line(x, `${x.code}. ${x.description}`, () => setEdit(x)))}</ul>
                {canWrite && !find && !only && <Button variant='secondary' onClick={() => setEdit(blank(cat))}><Plus className='h-4 w-4' /> {cat ? 'Entry' : 'Category'}</Button>}
            </section>
            {d.updatedAt && <p className='text-xs text-muted'>Version {d.version}, {d.updatedByName}, {new Date(d.updatedAt).toLocaleString()}</p>}
        </>}
        {edit && d && <Edit list={list} x={edit} version={d.version} canWrite={canWrite} category={items.find((x) => x.code === edit.category) ?? null} onClose={() => setEdit(null)} onDone={(m) => { setEdit(null); setNotice(m); reload(); }} />}
        {log && d && <Log list={list} code='' onClose={() => setLog(false)} />}
    </div>;
}
function Edit({ list, x, version, canWrite, category, onClose, onDone }: { list: ListName; x: Item; version: number; canWrite: boolean; category: Item | null; onClose: () => void; onDone: (m: string) => void }) {
    const [f, setF] = useState(x), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [log, setLog] = useState(false), changed = !x.code || JSON.stringify([f.name, f.description, f.attrs, f.active]) !== JSON.stringify([x.name, x.description, x.attrs, x.active]);
    const send = async (body: Record<string, unknown>, m: string) => { setBusy(true); setProblem(''); try { await call('save', { list, version, note, entry: f, ...body }); onDone(m); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    return <Sheet title={x.code || (x.category ? 'New entry' : 'New category')} onClose={onClose} footer={canWrite ? <Button className='w-full' busy={busy} disabled={!changed || f.name.trim().length < 3 || f.description.trim().length < 5} onClick={() => void send({ action: 'save' }, 'Saved. Every organization sees it now.')}>Save</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {x.offer && <div className='space-y-2 rounded-xl border border-line bg-page p-3 text-sm'><p className='flex items-center gap-2 font-semibold text-ink'><GitBranch className='h-4 w-4 text-warn' /> In GitHub now</p><p className='text-soft'>{say(list, x.offer)}</p>{canWrite && <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={() => void send({ action: 'accept' }, 'The GitHub version is in use.')}>Use GitHub version</Button><Button className='flex-1' variant='secondary' busy={busy} onClick={() => void send({ action: 'keep' }, 'Your version stays.')}>Keep mine</Button></div>}</div>}
        <EntryFields list={list} value={f} base={!f.category} category={category} onChange={(p) => setF({ ...f, ...p })} />
        <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>In use</span><Toggle label='In use' disabled={!canWrite} checked={f.active} onChange={(active) => setF({ ...f, active })} /></div>
        <TextArea label='Note about the change' rows={2} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        {x.code && <Button variant='secondary' onClick={() => setLog(true)}><History className='h-4 w-4' /> Earlier versions</Button>}
        {log && <Log list={list} code={x.code} onClose={() => setLog(false)} onRestore={canWrite ? (v) => void send({ action: 'restore', change: v }, 'Put back.') : undefined} />}
    </Sheet>;
}
function Log({ list, code, onClose, onRestore }: { list: ListName; code: string; onClose: () => void; onRestore?: (v: number) => void }) {
    const { data, error } = useLoad(() => call<{ changes: Change[] }>('history', { list, code }), [list, code]), what: Record<string, string> = { release: 'GitHub release', added: 'Added', changed: 'Changed', accept: 'GitHub version used', keep: 'Kept as it is', restore: 'Put back' };
    return <Sheet title={code ? `Changes of ${code}` : 'Changes'} onClose={onClose}>{error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}{data && !data.changes.length && <p className='text-sm text-soft'>No change yet.</p>}<ul className='divide-y divide-line'>{(data?.changes ?? []).map((c) => <li key={c.version} className='space-y-1 py-3 text-sm'><p className='flex justify-between gap-3'><span className='font-semibold text-ink'>{what[c.action] ?? c.action} {code ? '' : c.code}</span><span className='shrink-0 text-xs text-muted'>{new Date(c.at).toLocaleString()}</span></p><p className='text-xs text-soft'>{c.byName}{c.note ? `. ${c.note}` : ''}</p>{c.before && <p className='text-soft'>Was: {say(list, c.before)}</p>}{c.after && <p className='text-ink'>Now: {say(list, c.after)}</p>}{onRestore && c.before && <Button variant='secondary' onClick={() => onRestore(c.version)}>Put back what it was</Button>}</li>)}</ul></Sheet>;
}
