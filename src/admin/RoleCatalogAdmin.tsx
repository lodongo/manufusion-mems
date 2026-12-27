import { useEffect, useState } from 'react';
import { BookOpen, ChevronRight, ClipboardList, GitBranch, History, Plus } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, SearchField, SelectField, TextArea } from '../components/ui';
import { Button, Spinner, Toggle, useLoad } from './kit';
import { messageOf } from '../components/screen';
import Sheet from '../components/Sheet';
import { AREAS, EDU, type StdRole } from '../shared/roleCatalog';
import { className, levelName, type ProfileView, type RoleProfile } from '../shared/roleProfile';
import { ProfileCard, ProfileFields, StartFrom, draftBody, draftMissing, draftOf, type GuideReader, type RoleFinder } from '../org/RoleProfile';
import { RoleFields, roleBody, roleReady } from '../org/RoleCatalog';
import type { SkillReader } from '../org/RoleSkills';
import type { Entry } from '../shared/roleGuide';
import type { SkillView } from '../shared/roleSkills';
import RoleLibraryAdmin, { sayEntry } from './RoleLibraryAdmin';

// MEMS Admin: the universal roles. They start in GitHub; a change made here stays when a new release arrives.

interface Item extends StdRole { edited: boolean; from: 'github' | 'admin'; offer: StdRole | null }
interface Data { groups: Array<{ code: string; name: string; description: string; total: number }>; rows: Item[]; total: number; waiting: number; noProfile: number; version: number; updatedAt: string; updatedByName: string }
interface Change { version: number; at: string; byName: string; action: string; note: string; code: string; before: StdRole | RoleProfile | Entry | null; after: StdRole | RoleProfile | Entry | null }
const call = <T,>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/admin/hr/roles/${path}`, body), readGuide: GuideReader = (code, item) => call('guide', { code, item }), sayAny = (r: StdRole | RoleProfile | Entry): string => ('f' in r ? sayEntry(r) : 'objective' in r ? [levelName(r.level), className(r.cls), r.objective].join('. ') : say(r)), readSkills: SkillReader = async () => (await call<{ skills: SkillView[] }>('skills', {})).skills, findRole: RoleFinder = async (q) => (await call<Data>('get', { q })).rows,
    say = (r: StdRole): string => [r.name, r.description, AREAS[r.area], EDU[r.edu], r.licence ? 'Licence' : '', r.hazard ? 'Adults only' : '', r.active ? '' : 'Switched off'].filter(Boolean).join('. ');

export default function RoleCatalogAdmin({ canWrite }: { canWrite: boolean }) {
    const [cat, setCat] = useState(''), [sub, setSub] = useState(''), [q, setQ] = useState(''), [term, setTerm] = useState(''), [waiting, setWaiting] = useState(false), [edit, setEdit] = useState<Partial<Item> | null>(null), [notice, setNotice] = useState(''), [log, setLog] = useState(false), [library, setLibrary] = useState(false);
    useEffect(() => { const t = setTimeout(() => setTerm(q.trim().length > 1 ? q : ''), 250); return () => clearTimeout(t); }, [q]);
    const { data: d, error, reload } = useLoad(() => call<Data>('get', { group: sub || (term ? cat : ''), q: term, waiting, fresh: true }), [sub, cat, term, waiting]);
    return <div className='space-y-3'>
        {notice && <Alert tone='success'>{notice}</Alert>}{error && <Alert tone='error'>{error}</Alert>}{!d && !error && <Spinner />}
        {d && <>
            <div className='flex items-center gap-2'><SearchField className='min-w-0 flex-1' label='Search universal roles' placeholder={`Search ${d.total.toLocaleString()} roles`} value={q} onChange={(e) => setQ(e.target.value)} /><Button variant='secondary' onClick={() => setLog(true)}><History className='h-4 w-4' /> Changes</Button></div>
            <Button variant='secondary' className='w-full sm:w-auto' onClick={() => setLibrary(true)}><BookOpen className='h-4 w-4' /> Library of texts and industries</Button>
            {d.waiting > 0 && <button type='button' onClick={() => setWaiting(!waiting)} className='flex min-h-12 w-full items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-left text-sm text-ink'><GitBranch className='h-5 w-5 shrink-0 text-warn' /><span className='flex-1'>{waiting ? 'Show all roles' : `${d.waiting} changed here have a newer version in GitHub`}</span></button>}
            <div className='grid gap-2 sm:grid-cols-2'><SelectField label='Category' value={cat} onChange={(e) => { setCat(e.target.value); setSub(''); }}><option value=''>Choose</option>{d.groups.filter((g) => g.code.length === 2).map((g) => <option key={g.code} value={g.code}>{g.code} {g.name}</option>)}</SelectField>{cat && <SelectField label='Subcategory' value={sub} onChange={(e) => setSub(e.target.value)}><option value=''>Choose</option>{d.groups.filter((g) => g.code.length === 4 && g.code.startsWith(cat)).map((g) => <option key={g.code} value={g.code}>{g.code} {g.name} ({g.total})</option>)}</SelectField>}</div>
            {(d.rows.length > 0 || sub) && <section className='rounded-2xl border border-line bg-panel p-3'>{sub && <p className='text-sm text-soft'>{d.groups.find((g) => g.code === sub)?.description}</p>}<ul className='divide-y divide-line'>{d.rows.map((x) => <li key={x.code}><button type='button' onClick={() => setEdit(x)} className='flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left'><span className='min-w-0'><span className={`block break-words text-sm font-semibold ${x.active ? 'text-ink' : 'text-muted'}`}>{x.name}</span><span className='block break-words text-xs text-soft'>{[x.code, levelName(x.level) || 'No profile yet', className(x.cls) || AREAS[x.area]].join('. ')}. {x.description}</span></span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button></li>)}</ul>{canWrite && sub && !term && <Button variant='secondary' onClick={() => setEdit({ edu: '2', active: true })}><Plus className='h-4 w-4' /> Role</Button>}</section>}
            <p className='text-xs text-muted'>{d.updatedAt ? `Version ${d.version}, ${d.updatedByName}, ${new Date(d.updatedAt).toLocaleString()}. ` : ''}Groups: ISCO-08, International Labour Organization. This service uses the ESCO classification of the European Commission. Includes information from the O*NET 31.1 Database by USDOL/ETA, CC BY 4.0, changed by MEMS.</p>
        </>}
        {edit && d && <Edit x={edit} sub={sub} version={d.version} canWrite={canWrite} onClose={() => setEdit(null)} onDone={(m) => { setEdit(null); setNotice(m); reload(); }} />}
        {log && <Log code='' onClose={() => setLog(false)} />}{library && <RoleLibraryAdmin skills={readSkills} canWrite={canWrite} onClose={() => { setLibrary(false); reload(); }} />}
    </div>;
}
function Edit({ x, sub, version, canWrite, onClose, onDone }: { x: Partial<Item>; sub: string; version: number; canWrite: boolean; onClose: () => void; onDone: (m: string) => void }) {
    const [f, setF] = useState<Partial<Item> & { names?: string }>(x), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [log, setLog] = useState(false), [profile, setProfile] = useState(false);
    const send = async (action: string, m: string) => { setBusy(true); setProblem(''); try { await call('save', { action, version, sub, note, role: roleBody(f) }); onDone(m); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    return <Sheet title={x.code || 'New role'} onClose={onClose} footer={canWrite ? <Button className='w-full' busy={busy} disabled={!roleReady(f)} onClick={() => void send('save', 'Saved. Every organization sees it now.')}>Save</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {x.offer && <div className='space-y-2 rounded-xl border border-line bg-page p-3 text-sm'><p className='flex items-center gap-2 font-semibold text-ink'><GitBranch className='h-4 w-4 text-warn' /> In GitHub now</p><p className='text-soft'>{say(x.offer)}</p>{canWrite && <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={() => void send('accept', 'The GitHub version is in use.')}>Use it</Button><Button variant='secondary' busy={busy} onClick={() => void send('keep', 'Your version stays.')}>Keep ours</Button></div>}</div>}
        {x.code && <Button variant='secondary' className='w-full' onClick={() => setProfile(true)}><ClipboardList className='h-4 w-4' /> Level, objective and responsibilities</Button>}{profile && <Profile code={x.code!} canWrite={canWrite} onClose={() => setProfile(false)} onDone={onDone} />}
        <RoleFields f={f} put={(p) => setF({ ...f, ...p })} />
        <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>In use</span><Toggle label='In use' disabled={!canWrite} checked={f.active !== false} onChange={(active) => setF({ ...f, active })} /></div>
        <TextArea label='Note about the change' rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        {x.code && <Button variant='secondary' onClick={() => setLog(true)}><History className='h-4 w-4' /> Earlier versions</Button>}{log && <Log code={x.code!} onClose={() => setLog(false)} />}
    </Sheet>;
}
function Profile({ code, canWrite, onClose, onDone }: { code: string; canWrite: boolean; onClose: () => void; onDone: (m: string) => void }) {
    const { data, error } = useLoad(() => call<{ name: string; version: number; edited: boolean; profile: ProfileView | null; offer: ProfileView | null }>('profile', { code }), [code]), [d, setD] = useState(draftOf(null)), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [newer, setNewer] = useState(false), missing = draftMissing(d);
    useEffect(() => { if (data) setD(draftOf(data.profile)); }, [data]);
    const send = async (action: string, m: string) => { setBusy(true); setProblem(''); try { await call('profile-save', { action, code, version: data!.version, note, profile: draftBody(d) }); onDone(m); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    return <Sheet title={data?.name ?? code} onClose={onClose} footer={canWrite && data ? <Button className='w-full' busy={busy} disabled={!!missing} onClick={() => void send('save', 'Saved. Every organization sees it now.')}>Save</Button> : undefined}>
        {(error || problem) && <Alert tone='error'>{error || problem}</Alert>}{!data && !error && <Spinner />}
        {data?.offer && <div className='space-y-2 rounded-xl border border-line bg-page p-3 text-sm'><p className='flex items-center gap-2 font-semibold text-ink'><GitBranch className='h-4 w-4 text-warn' /> A newer version is in GitHub</p>{newer ? <ProfileCard p={data.offer} /> : <Button variant='secondary' onClick={() => setNewer(true)}>Read it</Button>}{canWrite && <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={() => void send('accept', 'The GitHub version is in use.')}>Use it</Button><Button variant='secondary' busy={busy} onClick={() => void send('keep', 'Your version stays.')}>Keep ours</Button></div>}</div>}
        {data && <>{data.edited && <p className='text-xs text-muted'>Changed here. A new release does not overwrite it.</p>}{!data.profile && canWrite && <StartFrom find={findRole} read={async (c) => (await call<{ profile: ProfileView | null }>('profile', { code: c })).profile} onDone={(x) => setD(x)} />}{canWrite ? <ProfileFields code={code} skills={readSkills} guide={readGuide} d={d} put={(p) => setD({ ...d, ...p })} find={findRole} /> : data.profile && <ProfileCard p={data.profile} guide={readGuide} />}{canWrite && missing && <p className='text-sm text-warn'>{missing}.</p>}{canWrite && <TextArea label='Note about the change' rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}</>}
    </Sheet>;
}
function Log({ code, onClose }: { code: string; onClose: () => void }) {
    const { data, error } = useLoad(() => call<{ changes: Change[] }>('history', { code }), [code]), what: Record<string, string> = { release: 'GitHub release', added: 'Added', changed: 'Changed', accept: 'GitHub version used', keep: 'Kept as it is', profile_save: 'Profile changed', profile_accept: 'GitHub profile used', profile_keep: 'Profile kept as it is', library_save: 'Library changed', library_accept: 'GitHub library text used', library_keep: 'Library text kept as it is' };
    return <Sheet title={code ? `Changes of ${code}` : 'Changes'} onClose={onClose}>{error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}{data && !data.changes.length && <p className='text-sm text-soft'>No change yet.</p>}<ul className='divide-y divide-line'>{data?.changes.map((c) => <li key={c.version} className='space-y-1 py-3 text-sm'><p className='font-semibold text-ink'>{what[c.action] ?? c.action} {c.code}</p>{c.before && <p className='break-words text-soft'>Before: {sayAny(c.before)}</p>}{c.after && <p className='break-words text-ink'>{sayAny(c.after)}</p>}{c.note && <p className='break-words text-soft'>{c.note}</p>}<p className='text-xs text-muted'>{c.byName}, {new Date(c.at).toLocaleString()}</p></li>)}</ul></Sheet>;
}
