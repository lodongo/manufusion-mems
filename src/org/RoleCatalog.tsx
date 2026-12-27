import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BookOpen, Check, ChevronRight, Download, History, Plus } from 'lucide-react';
import { Alert, Field, SearchField, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, Toggle, useLoad } from '../admin/kit';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import RichTable from '../components/RichTable';
import Sheet from '../components/Sheet';
import { callBackend } from '../lib/backend';
import { AREAS, EDU, catOf, subOf, type StdRole } from '../shared/roleCatalog';
import { CLASSES, LEVELS, SECTIONS, className, levelName } from '../shared/roleProfile';
import { ProfileFields, ProfileWalk, StartFrom, EMPTY_DRAFT, draftBody, draftMissing, draftOf, type AssessmentRow, type GuideReader, type ProfileDraft, type ProfileReader, type RoleFinder } from './RoleProfile';
import type { VersionReader } from './RoleIndustry';
import { HierarchyView, type CascadeReader, type Hierarchy } from './RoleCascade';
import { orgSkills } from './RoleSkills';
import RolePicker, { type Chosen, marks, roleCall, sayRole, type Best, type GroupRow, type Place, type RoleRow } from './RolePicker';
import { flush, track } from '../lib/audit';
import type { DirectoryPage, DirectoryRow } from './RoleDirectoryTypes';

// Universal roles for an organization: what it adopts, where its job roles stand, what each company uses, and all as a table.

interface JobRole { code: string; title: string; places: Place[] }
interface Company { id: string; name: string; off: string[]; version: number; proposal: { off: string[]; byName: string; at: string; note: string; mine: boolean } | null; returned: string }
interface Home { groups: GroupRow[]; version: number; count: number; adopted: number; own: number; jobRoles: JobRole[]; waiting: number; companies: Company[]; can: { adopt: boolean; narrow: boolean; decide: boolean } }
type Tab = 'hierarchy' | 'roles' | 'jobs' | 'companies' | 'table' | 'directory';
const box = 'rounded-2xl border border-line bg-panel p-3', flip = (l: string[], x: string) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x]);
const Row = ({ title, sub, onOpen, right, off }: { title: string; sub?: string; onOpen?: () => void; right?: ReactNode; off?: boolean }) => <li className='flex items-center gap-2'><button type='button' disabled={!onOpen} onClick={onOpen} className='flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 py-2 text-left'><span className='min-w-0'><span className={`block break-words text-sm font-semibold ${off ? 'text-muted' : 'text-ink'}`}>{title}</span>{sub && <span className='block break-words text-xs text-soft'>{sub}</span>}</span>{!right && onOpen && <ChevronRight className='h-4 w-4 shrink-0 text-muted' />}</button>{right}</li>;

/** HR reads through its own right, the administrator through theirs. */
let door = '';
const read = <T,>(path: string, body: Record<string, unknown> = {}) => callBackend<T>(`/api/org/${door}standard-roles/${path}`, body);

const readChain: CascadeReader = (code, item) => read('cascade', { code, item, localOnly: true }), readTree = () => read<Hierarchy>('hierarchy', { localOnly: true });
const readGuide: GuideReader = (code, item) => read('guide', { code, item, localOnly: true }), readTable = (code: string) => read<{ rows: AssessmentRow[] }>('assessment', { code, localOnly: true }), readVersions: VersionReader = (code) => read('versions', { code, localOnly: true }), readProfile: ProfileReader = (code) => read('profile', { code, localOnly: true }), findRole: RoleFinder = async (q) => (await read<{ rows: RoleRow[] }>('list', { q, localOnly: true })).rows;

export default function RoleCatalog({ hr, onBack }: { hr?: boolean; onBack?: () => void }) {
    door = hr ? 'hr/' : '';
    const { data: h, error, reload } = useLoad(() => read<Home>('home'), []), [tab, setTab] = useState<Tab | ''>(''), [notice, setNotice] = useState(''), [log, setLog] = useState(false);
    if (error) return <Screen title='Universal roles' onBack={onBack}><Alert tone='error'>{error}</Alert></Screen>;
    if (!h) return <Spinner />;
    const at = tab || (h.adopted && h.waiting && h.can.adopt ? 'jobs' : 'roles'), done = (m: string) => { setNotice(m); reload(); }, asks = h.companies.filter((c) => c.proposal).length;
    const views = <Segmented label='Universal roles' value={at} onChange={(v) => { setNotice(''); setTab(v as Tab); }} options={[{ value: 'roles', label: 'Roles' }, { value: 'jobs', label: 'Our job roles', count: h.waiting || undefined }, { value: 'hierarchy', label: 'Hierarchy and KPIs' }, { value: 'directory', label: 'Responsibilities' }, ...(h.companies.length ? [{ value: 'companies', label: 'Companies', count: asks || undefined }] : []), { value: 'table', label: 'Table' }]} />, head = { title: 'Universal roles', subtitle: `${h.adopted.toLocaleString()} of ${h.count.toLocaleString()} in use`, onBack, notice, views, onLog: h.can.adopt || h.can.narrow ? () => setLog(true) : undefined };
    return <>{at === 'roles' && <Roles key={h.version} h={h} head={head} done={done} />}{at === 'jobs' && <Jobs key={`${h.version}.${h.waiting}`} h={h} head={head} done={done} />}{at === 'hierarchy' && <Tree head={head} />}{at === 'directory' && <Directory key={h.version} h={h} head={head} done={done} />}{at === 'companies' && <Companies h={h} head={head} done={done} />}{at === 'table' && <Table h={h} head={head} />}{log && <Log onClose={() => setLog(false)} />}</>;
}
interface Head { title: string; subtitle: string; onBack?: () => void; notice: string; views: ReactNode; onLog?: () => void }
type Part = { h: Home; head: Head; done: (m: string) => void };
const Frame = ({ head, actions, children }: { head: Head; actions?: ReactNode; children: ReactNode }) => <Screen title={head.title} subtitle={head.subtitle} onBack={head.onBack} actions={actions} toolbar={head.views}>{head.notice && <Alert tone='success'>{head.notice}</Alert>}{children}</Screen>;
const Changes = ({ head }: { head: Head }) => !head.onLog ? null : <Button variant='secondary' onClick={head.onLog}><History className='h-4 w-4' /> Changes</Button>;

// ----- What we adopt -----

function Roles({ h, head, done }: Part) {
    const start = useMemo(() => h.groups.filter((g) => g.on).map((g) => g.code), [h]), [on, setOn] = useState(start), [flips, setFlips] = useState<Record<string, { name: string; on: boolean }>>({}), [cat, setCat] = useState(''), [sub, setSub] = useState(''), [q, setQ] = useState(''), [area, setArea] = useState(''), [level, setLevel] = useState(''), [cls, setCls] = useState(''), [rows, setRows] = useState<{ rows: RoleRow[]; more: boolean } | null>(null), [open, setOpen] = useState<RoleRow | null>(null), [own, setOwn] = useState<Partial<StdRole> | null>(null), [problem, setProblem] = useState(''), confirm = useConfirm(), edit = h.can.adopt, find = q.trim().length > 1 || !!area || !!level || !!cls;
    const names = useMemo(() => new Map(h.groups.map((g) => [g.code, g.name])), [h]), subs = h.groups.filter((g) => g.code.length === 4), cats = h.groups.filter((g) => g.code.length === 2);
    useEffect(() => { if (!find && !sub) { setRows(null); return; } let live = true; const t = setTimeout(() => { read<{ rows: RoleRow[]; more: boolean }>('list', { q: q.trim().length > 1 ? q : '', area, level, cls, group: sub || cat }).then((x) => { if (live) setRows(x); }).catch((e) => { if (live) setProblem(messageOf(e)); }); }, 200); return () => { live = false; clearTimeout(t); }; }, [q, area, level, cls, sub, cat, find]);
    const topRef = useRef<HTMLDivElement>(null); useEffect(() => { if (cat) topRef.current?.scrollIntoView({ block: 'start' }); }, [cat, sub]);
    const isOn = (r: RoleRow) => on.includes(subOf(r.code)) && (flips[r.code]?.on ?? (r.on || !start.includes(subOf(r.code)))), add = on.filter((s) => !start.includes(s)), drop = start.filter((s) => !on.includes(s)), offs = Object.entries(flips).filter(([c, x]) => !x.on && on.includes(subOf(c))), ons = Object.entries(flips).filter(([, x]) => x.on), count = add.length + drop.length + offs.length + ons.length;
    const save = () => confirm.ask({ title: 'Save the adopted roles', message: [add.length && `${add.length} subcategories added`, drop.length && `${drop.length} left`, offs.length && `Off: ${offs.map(([, x]) => x.name).slice(0, 5).join(', ')}`, ons.length && `On: ${ons.map(([, x]) => x.name).slice(0, 5).join(', ')}`].filter(Boolean).join('. '), confirmLabel: 'Save', acknowledge: 'I checked these changes.', ...(drop.length + offs.length ? { reason: { label: 'Reason', minLength: 10, placeholder: '' } } : {}) }, async (note) => { await roleCall('adopt', { add, drop, off: offs.map(([c]) => c), on: ons.map(([c]) => c), version: h.version, note }); done('Saved.'); });
    const whole = (code: string) => { const l = subs.filter((s) => s.code.startsWith(code)).map((s) => s.code), all = l.every((s) => on.includes(s)); setOn(all ? on.filter((s) => !l.includes(s)) : Array.from(new Set([...on, ...l]))); }, toggleRole = (r: RoleRow) => { const next = !isOn(r), was = r.on || !start.includes(subOf(r.code)); if (next === was) { const { [r.code]: _gone, ...rest } = flips; setFlips(rest); } else setFlips({ ...flips, [r.code]: { name: r.name, on: next } }); };
    const roleRow = (r: RoleRow) => <Row key={r.code} title={r.name} off={on.includes(subOf(r.code)) && !isOn(r)} sub={`${sayRole(r)}${find ? `. ${names.get(subOf(r.code)) ?? ''}` : ''}${r.own ? '. Our own' : ''}`} onOpen={() => setOpen(r)} right={edit && on.includes(subOf(r.code)) ? <Toggle label={`${r.name} in use`} checked={isOn(r)} onChange={() => toggleRole(r)} /> : undefined} />;
    const inCat = subs.filter((s) => catOf(s.code) === cat), minor = Array.from(new Set(inCat.map((s) => s.code.slice(0, 3)))), major = Array.from(new Set(cats.map((c) => c.code[0])));
    const back = <Button variant='secondary' onClick={() => { if (sub) setSub(''); else setCat(''); setRows(null); }}>Back</Button>;
    return <Frame head={head} actions={edit ? <Button disabled={!count} onClick={save}>Save{count ? ` (${count})` : ''}</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <div ref={topRef} className='grid scroll-mt-4 grid-cols-2 gap-2 lg:grid-cols-5'><SearchField className='col-span-2' label='Search universal roles' placeholder={`Search ${h.count.toLocaleString()} roles`} value={q} onChange={(e) => setQ(e.target.value)} /><SelectField label='Level' hideLabel value={level} onChange={(e) => setLevel(e.target.value)}><option value=''>Every level</option>{Object.entries(LEVELS).map(([k, l]) => <option key={k} value={k}>{l.name}</option>)}</SelectField><SelectField label='Work area' hideLabel value={area} onChange={(e) => setArea(e.target.value)}><option value=''>Every work area</option>{Object.entries(AREAS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField><div className='col-span-2 lg:col-span-1'><SelectField label='Technical classification' hideLabel value={cls} onChange={(e) => setCls(e.target.value)}><option value=''>Every classification</option>{Object.entries(CLASSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField></div></div>
        {find ? <section className={box}>{!rows ? <Spinner /> : rows.rows.length ? <ul className='divide-y divide-line'>{rows.rows.map(roleRow)}</ul> : <p className='text-sm text-soft'>Nothing found.</p>}{rows?.more && <p className='pt-2 text-xs text-muted'>The first {rows.rows.length}. Search to narrow it.</p>}</section>
            : sub ? <section className={box}><div className='flex items-start justify-between gap-2'><div className='min-w-0'><p className='text-xs text-soft'>{sub}, {names.get(cat)}</p><h2 className='break-words text-sm font-semibold text-ink'>{names.get(sub)}</h2></div>{back}</div>{edit && <div className='flex min-h-12 items-center justify-between gap-3 text-sm text-ink'><span>Adopt this subcategory</span><Toggle label='Adopt this subcategory' checked={on.includes(sub)} onChange={() => setOn(flip(on, sub))} /></div>}{!rows ? <Spinner /> : <ul className='divide-y divide-line'>{rows.rows.map(roleRow)}</ul>}{edit && <Button variant='secondary' onClick={() => setOwn({})}><Plus className='h-4 w-4' /> Our own role</Button>}</section>
            : cat ? <section className={box}><div className='flex items-start justify-between gap-2'><h2 className='min-w-0 break-words text-sm font-semibold text-ink'>{cat} {names.get(cat)}</h2>{back}</div>{edit && <div className='flex min-h-12 items-center justify-between gap-3 text-sm text-ink'><span>Adopt the whole category</span><Toggle label='Adopt the whole category' checked={inCat.every((s) => on.includes(s.code))} onChange={() => whole(cat)} /></div>}{minor.map((m) => <div key={m} className='pt-2'><p className='text-xs font-semibold text-muted'>{names.get(m)}</p><ul className='divide-y divide-line'>{inCat.filter((s) => s.code.startsWith(m)).map((s) => <Row key={s.code} title={s.name} sub={`${s.code}. ${s.total} roles${s.placed ? `, ${s.placed} of our job roles` : ''}`} onOpen={() => setSub(s.code)} right={edit ? <Toggle label={`Adopt ${s.name}`} checked={on.includes(s.code)} onChange={() => setOn(flip(on, s.code))} /> : undefined} />)}</ul></div>)}</section>
            : major.map((m) => <section key={m} className={box}><h2 className='text-xs font-semibold text-muted'>{names.get(m)}</h2><ul className='divide-y divide-line'>{cats.filter((c) => c.code[0] === m).map((c) => { const l = subs.filter((s) => catOf(s.code) === c.code), n = l.filter((s) => on.includes(s.code)).length; return <Row key={c.code} title={c.name} sub={`${c.code}. ${l.reduce((a, s) => a + (s.total ?? 0), 0)} roles in ${l.length} ${l.length === 1 ? 'subcategory' : 'subcategories'}`} onOpen={() => setCat(c.code)} right={<button type='button' tabIndex={-1} aria-hidden onClick={() => setCat(c.code)} className='flex min-h-11 items-center gap-2'>{n > 0 && <Badge tone='brand'>{n === l.length ? 'All' : `${n} of ${l.length}`}</Badge>}<ChevronRight className='h-4 w-4 text-muted' /></button>} />; })}</ul></section>)}
        {!find && !cat && <div className='flex flex-wrap items-center justify-between gap-2'>{edit && <Changes head={head} />}<p className='text-xs text-muted'>Groups: ISCO-08, International Labour Organization. This service uses the ESCO classification of the European Commission.</p></div>}
        {open && <Sheet title={open.name} onClose={() => setOpen(null)} footer={open.own && edit ? <Button className='flex-1' onClick={() => { setOwn(open); setOpen(null); }}>Change</Button> : undefined}><ProfileWalk code={open.code} read={readProfile} guide={readGuide} chain={readChain} table={readTable} versions={readVersions} top={<p className='text-ink'>{open.description}</p>} foot={<RoleFacts r={open} names={names} />} /></Sheet>}
        {own && <OwnRole role={own} sub={own.code ? subOf(own.code) : sub} name={names.get(own.code ? subOf(own.code) : sub) ?? ''} version={h.version} onClose={() => setOwn(null)} done={(m) => { setOwn(null); done(m); }} />}
        {confirm.sheet}
    </Frame>;
}
function RoleFacts({ r, names }: { r: StdRole; names: Map<string, string> }) {
    return <div className='space-y-3 border-t border-line pt-3 text-sm'><h3 className='font-semibold text-ink'>About this role</h3><div className='flex flex-wrap gap-1'>{marks(r)}</div><dl className='space-y-2'>{[['Code', r.code], ['Category', `${catOf(r.code)} ${names.get(catOf(r.code)) ?? ''}`], ['Subcategory', `${subOf(r.code)} ${names.get(subOf(r.code)) ?? ''}`], ['Work area', AREAS[r.area]], ['Usual education', EDU[r.edu]], ...(r.licence ? [['Licence', 'Usually needed. The law of the country decides which']] : []), ...(r.hazard ? [['Hazardous work', 'Usually closed to people under 18']] : []), ['Other names', r.alt.join(', ')], ['Source', r.own ? 'Our own role' : r.ref === 'mems' ? 'ISCO-08 group, role added by MEMS' : `ISCO-08 group, ESCO role ${r.ref}`]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className='text-xs text-soft'>{k}</dt><dd className='break-words text-ink'>{v}</dd></div>)}</dl></div>;
}
/** The fields of a role, for our own roles and for MEMS Admin. */
export function RoleFields({ f, put }: { f: Partial<StdRole> & { names?: string }; put: (p: Partial<StdRole> & { names?: string }) => void }) {
    return <><Field label='Name *' maxLength={160} value={f.name ?? ''} onChange={(e) => put({ name: e.target.value })} /><TextArea label='What this role does *' rows={3} maxLength={300} value={f.description ?? ''} onChange={(e) => put({ description: e.target.value })} /><SelectField label='Work area *' value={f.area ?? ''} onChange={(e) => put({ area: e.target.value })}><option value=''>Choose</option>{Object.entries(AREAS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField><SelectField label='Usual education *' value={f.edu ?? ''} onChange={(e) => put({ edu: e.target.value })}><option value=''>Choose</option>{Object.entries(EDU).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField><TextArea label='Other names, separated by commas' rows={2} maxLength={1200} value={f.names ?? (f.alt ?? []).join(', ')} onChange={(e) => put({ names: e.target.value })} />
        <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>A licence is usually needed</span><Toggle label='A licence is usually needed' checked={f.licence === true} onChange={(licence) => put({ licence })} /></div><div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>Hazardous work, adults only</span><Toggle label='Hazardous work, adults only' checked={f.hazard === true} onChange={(hazard) => put({ hazard })} /></div></>;
}
export const roleReady = (f: Partial<StdRole>) => (f.name ?? '').trim().length > 2 && (f.description ?? '').trim().length > 4 && !!f.area && !!f.edu;
export const roleBody = (f: Partial<StdRole> & { names?: string }) => ({ ...f, alt: f.names === undefined ? f.alt ?? [] : f.names.split(/[,;\n]/) });
function OwnRole({ role, sub, name, version, onClose, done }: { role: Partial<StdRole>; sub: string; name: string; version: number; onClose: () => void; done: (m: string) => void }) {
    const [f, setF] = useState<Partial<StdRole> & { names?: string }>(role.code ? role : { edu: '2', active: true }), [d, setD] = useState<ProfileDraft>(EMPTY_DRAFT), [from, setFrom] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), put = (p: typeof f) => setF({ ...f, ...p }), missing = draftMissing(d);
    useEffect(() => { if (role.code) readProfile(role.code).then((x) => setD(draftOf(x.profile))).catch((e) => setProblem(messageOf(e))); }, [role.code]);
    const save = async () => { setBusy(true); setProblem(''); try { const x = await roleCall<{ code: string }>('own', { version, sub, role: roleBody(f), profile: draftBody(d) }); done(`Saved as ${x.code}.`); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    return <Sheet title={role.code ? role.code : 'Our own role'} onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={!roleReady(f) || !!missing} onClick={() => void save()}>Save</Button>}>{problem && <Alert tone='error'>{problem}</Alert>}<p className='text-sm text-soft'>Under {sub} {name}</p><RoleFields f={f} put={put} />{!role.code && <StartFrom find={findRole} read={async (c) => (await readProfile(c)).profile} onDone={(x, n) => { setD(x); setFrom(n); }} />}{from && <p className='text-sm text-soft'>Filled from {from}. Change what differs.</p>}<ProfileFields code={role.code} skills={orgSkills} guide={readGuide} d={d} put={(p) => setD({ ...d, ...p })} find={findRole} />{missing && <p className='text-sm text-warn'>{missing}.</p>}{role.code && <div className='flex min-h-11 items-center justify-between gap-3 text-sm text-ink'><span>In use</span><Toggle label='In use' checked={f.active !== false} onChange={(active) => put({ active })} /></div>}</Sheet>;
}

/** Every function from chief to execution, with the profile of each role one tap away. */
function Tree({ head }: { head: Head }) {
    const [open, setOpen] = useState<{ code: string; name: string } | null>(null);
    return <Frame head={head}><HierarchyView read={readTree} onRole={(code, name) => setOpen({ code, name })} />{open && <Sheet title={open.name} onClose={() => setOpen(null)}><ProfileWalk code={open.code} read={readProfile} guide={readGuide} chain={readChain} table={readTable} versions={readVersions} /></Sheet>}</Frame>;
}

// ----- Where our job roles stand -----

function Jobs({ h, head, done }: Part) {
    const edit = h.can.adopt, best = useLoad(() => (edit && h.waiting ? roleCall<{ rows: Array<{ code: string; title: string; best: Best[] }> }>('suggest') : Promise.resolve({ rows: [] })), []), [pick, setPick] = useState<Record<string, Chosen[]>>({}), [open, setOpen] = useState<JobRole | null>(null), [q, setQ] = useState(''), [all, setAll] = useState(!h.waiting), confirm = useConfirm();
    const idea = (c: string) => best.data?.rows.find((x) => x.code === c)?.best[0], find = q.trim().toLowerCase(), chosen = Object.entries(pick).filter(([, l]) => l.length), rows = h.jobRoles.filter((x) => (all || !x.places.length) && `${x.title} ${x.places.map((y) => y.name).join(' ')}`.toLowerCase().includes(find)), strong = (best.data?.rows ?? []).filter((x) => (x.best[0]?.sure ?? 0) >= 85 && !pick[x.code]);
    const save = () => confirm.ask({ title: 'Place the job roles', message: chosen.map(([c, l]) => `${h.jobRoles.find((x) => x.code === c)?.title}: ${l.map((x) => x.name).join(' + ')}`).join('; ').slice(0, 900), confirmLabel: 'Save', acknowledge: 'I checked each match. Subcategories that are missing are adopted.' }, async () => { await roleCall('place', { items: chosen.map(([code, l]) => ({ code, roles: l.map((x) => x.code) })), version: h.version, sure: true }); done(`${chosen.length} placed.`); });
    return <Frame head={head} actions={edit ? <Button disabled={!chosen.length} onClick={save}>Save{chosen.length ? ` (${chosen.length})` : ''}</Button> : undefined}>
        <SearchField label='Search our job roles' placeholder='Search our job roles' value={q} onChange={(e) => setQ(e.target.value)} />
        <Segmented label='Which job roles' value={all ? 'all' : 'open'} onChange={(v) => setAll(v === 'all')} options={[{ value: 'open', label: 'To place', count: h.waiting }, { value: 'all', label: 'All', count: h.jobRoles.length }]} />
        {edit && strong.length > 0 && <Button variant='secondary' className='w-full' onClick={() => setPick({ ...pick, ...Object.fromEntries(strong.map((x) => [x.code, [{ code: x.best[0].code, name: x.best[0].name, versions: x.best[0].versions }]])) })}><Check className='h-4 w-4' /> Tick {strong.length} close {strong.length === 1 ? 'match' : 'matches'}</Button>}
        {edit && h.waiting > 0 && !best.data && !best.error && <Spinner />}
        <section className={box}>{rows.length ? <ul className='divide-y divide-line'>{rows.map((x) => { const l = pick[x.code] ?? x.places, i = idea(x.code), mine = !!pick[x.code]; return <Row key={x.code} title={x.title} onOpen={edit ? () => setOpen(x) : undefined} sub={l.length ? `${l[0].code} ${l[0].name}${l.length > 1 ? `. Also ${l.slice(1).map((y) => y.name).join(', ')}` : ''}` : i ? `Perhaps ${i.name}, ${i.catName}` : 'Not placed yet'} right={mine ? <Badge tone='brand'>Ticked</Badge> : !x.places.length && i && edit ? <Button variant='secondary' onClick={() => setPick({ ...pick, [x.code]: [{ code: i.code, name: i.name, versions: i.versions }] })}>Yes</Button> : undefined} />; })}</ul> : <p className='text-sm text-soft'>{h.jobRoles.length ? 'Every job role has its universal role.' : 'No job roles yet.'}</p>}</section>
        {open && <RolePicker title={open.title} value={pick[open.code] ?? open.places.map((x) => ({ code: x.code, name: x.name, versions: x.versions }))} groups={h.groups} onClose={() => setOpen(null)} onDone={(v) => { setPick({ ...pick, [open.code]: v }); setOpen(null); }} />}
        {confirm.sheet}
    </Frame>;
}

// ----- What each company uses -----

function Companies({ h, head, done }: Part) {
    const [id, setId] = useState(h.companies.find((c) => c.proposal)?.id ?? h.companies[0]?.id ?? ''), c = h.companies.find((x) => x.id === id);
    if (!c) return <Frame head={head}><p className='text-sm text-soft'>No company yet.</p></Frame>;
    return <CompanyRoles key={`${c.id}.${c.version}`} h={h} c={c} head={head} done={done} pick={h.companies.length > 1 ? <SelectField label='Company' value={id} onChange={(e) => setId(e.target.value)}>{h.companies.map((x) => <option key={x.id} value={x.id}>{x.name}{x.proposal ? ', waits for a decision' : ''}</option>)}</SelectField> : <p className='text-sm font-semibold text-ink'>{c.name}</p>} />;
}
function CompanyRoles({ h, c, head, done, pick }: Part & { c: Company; pick: ReactNode }) {
    const shown = c.proposal?.off ?? c.off, [off, setOff] = useState(shown), [cat, setCat] = useState(''), confirm = useConfirm(), edit = h.can.narrow && (!c.proposal || c.proposal.mine), subs = h.groups.filter((g) => g.on), cats = h.groups.filter((g) => g.code.length === 2 && subs.some((s) => catOf(s.code) === g.code)), changed = JSON.stringify([...off].sort()) !== JSON.stringify([...shown].sort()), name = (x: string) => h.groups.find((g) => g.code === x)?.name ?? x;
    return <Frame head={head} actions={edit ? <Button disabled={!changed} onClick={() => confirm.ask({ title: `Roles of ${c.name}`, message: `${off.length} subcategories not used. An administrator confirms.`, confirmLabel: 'Send', acknowledge: 'I checked this list.', reason: { label: 'Reason', minLength: 10, placeholder: '' } }, async (note) => { await roleCall('narrow', { entity: c.id, off, version: c.version, note }); done('Sent to the administrator.'); })}>Send</Button> : undefined}>
        {pick}{c.returned && !c.proposal && <Alert tone='warn'>Returned: {c.returned}</Alert>}
        {c.proposal && <section className={`${box} space-y-3`}><h2 className='text-sm font-semibold text-ink'>{c.proposal.byName} asks for a change</h2><p className='text-sm text-soft'>{c.proposal.note}</p><p className='text-sm text-ink'>Not used: {c.proposal.off.filter((x) => !c.off.includes(x)).map(name).join(', ') || 'nothing more'}</p>{c.off.some((x) => !c.proposal!.off.includes(x)) && <p className='text-sm text-ink'>Used again: {c.off.filter((x) => !c.proposal!.off.includes(x)).map(name).join(', ')}</p>}{h.can.decide && <div className='flex gap-2'><Button className='flex-1' onClick={() => confirm.ask({ title: 'Confirm', message: c.name, confirmLabel: 'Confirm', acknowledge: 'I checked this change.' }, async () => { await roleCall('decide', { entity: c.id, approve: true, version: c.version }); done('Confirmed.'); })}>Confirm</Button><Button variant='secondary' onClick={() => confirm.ask({ title: 'Return', message: c.name, confirmLabel: 'Return', reason: { label: 'What must change?', minLength: 10, placeholder: '' } }, async (note) => { await roleCall('decide', { entity: c.id, approve: false, version: c.version, note }); done('Returned.'); })}>Return</Button></div>}</section>}
        {!subs.length ? <p className='text-sm text-soft'>Nothing is adopted yet.</p> : <section className={box}><SelectField label='Category' value={cat} onChange={(e) => setCat(e.target.value)}><option value=''>All adopted</option>{cats.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}</SelectField><ul className='divide-y divide-line'>{subs.filter((s) => !cat || catOf(s.code) === cat).map((s) => <Row key={s.code} title={s.name} off={off.includes(s.code)} sub={`${s.code}. ${s.used} roles`} right={<Toggle label={`${s.name} used in ${c.name}`} disabled={!edit} checked={!off.includes(s.code)} onChange={() => setOff(flip(off, s.code))} />} />)}</ul></section>}
        {confirm.sheet}
    </Frame>;
}

// ----- As a table, and the changes -----

type SheetRow = Place & { objective: string; up: string; peer: string; down: string; skills: string; parts: Record<string, string> };
function Duties({ groups }: { groups: GroupRow[] }) {
    const cats = groups.filter((g) => g.code.length === 2), first = cats.find((c) => groups.some((g) => g.on && catOf(g.code) === c.code))?.code ?? cats[0]?.code ?? '', [cat, setCat] = useState(first), { data, error } = useLoad(() => read<{ rows: SheetRow[] }>('profiles', { group: cat }), [cat]);
    return <><SelectField label='Category' value={cat} onChange={(e) => setCat(e.target.value)}>{cats.map((g) => <option key={g.code} value={g.code}>{g.code} {g.name}</option>)}</SelectField>{error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}{data && <div className='h-[60dvh]'><RichTable id='hr.universal.profiles' title='Role profiles' fileName={`MEMS_role_profiles_${cat}`} height='h-full' rows={data.rows} rowKey={(r) => r.code} mobileRecordFields={['name', 'level', 'cls', 'objective']} empty='No roles here.' columns={[{ key: 'code', label: 'Code', value: (r) => r.code }, { key: 'name', label: 'Role', value: (r) => r.name, render: (r) => <span className='font-semibold text-ink'>{r.name}</span> }, { key: 'subName', label: 'Subcategory', value: (r) => `${r.sub} ${r.subName}`, hidden: true }, { key: 'level', label: 'Level', value: (r) => levelName(r.level) }, { key: 'cls', label: 'Technical classification', value: (r) => className(r.cls) }, { key: 'up', label: 'Reports to', value: (r) => r.up }, { key: 'peer', label: 'Works with', value: (r) => r.peer }, { key: 'down', label: 'Oversees', value: (r) => r.down }, { key: 'objective', label: 'Objective', value: (r) => r.objective }, { key: 'skills', label: 'Core skills', value: (r) => r.skills }, ...Object.entries(SECTIONS).map(([k, l]) => ({ key: `s${k}`, label: l, value: (r: SheetRow) => r.parts[k] ?? '' }))]} /></div>}</>;
}
type TableRow = Place & { description: string; alt: string; on: boolean; ref: string };
function Table({ h, head }: { h: Home; head: Head }) {
    const [view, setView] = useState<'mine' | 'all' | 'duties'>('mine'), mine = view === 'mine', { data, error } = useLoad(() => view === 'duties' ? Promise.resolve({ rows: [] }) : read<{ rows: TableRow[] }>('table', { adopted: mine }), [view]);
    return <Frame head={head} actions={<Changes head={head} />}>{error && <Alert tone='error'>{error}</Alert>}<Segmented label='Which roles' value={view} onChange={(v) => setView(v as typeof view)} options={[{ value: 'mine', label: 'In use' }, { value: 'all', label: 'Whole list' }, { value: 'duties', label: 'Profiles' }]} />{view === 'duties' && <Duties groups={h.groups} />}{!data && !error && <Spinner />}
        {data && view !== 'duties' && <div className='h-[65dvh]'><RichTable id='hr.universal.roles' title='Universal roles' fileName='MEMS_universal_roles' height='h-full' rows={data.rows} rowKey={(r) => r.code} mobileRecordFields={['name', 'level', 'cls', 'subName']} empty='Nothing is adopted yet.' columns={[{ key: 'code', label: 'Code', value: (r) => r.code }, { key: 'name', label: 'Role', value: (r) => r.name, render: (r) => <span className='font-semibold text-ink'>{r.name}</span> }, { key: 'catName', label: 'Category', value: (r) => `${r.cat} ${r.catName}` }, { key: 'subName', label: 'Subcategory', value: (r) => `${r.sub} ${r.subName}` }, { key: 'level', label: 'Level', value: (r) => levelName(r.level) }, { key: 'cls', label: 'Technical classification', value: (r) => className(r.cls) }, { key: 'area', label: 'Work area', value: (r) => AREAS[r.area] }, { key: 'edu', label: 'Usual education', value: (r) => EDU[r.edu] }, { key: 'licence', label: 'Licence', value: (r) => (r.licence ? 'Usually needed' : '') }, { key: 'hazard', label: 'Adults only', value: (r) => (r.hazard ? 'Yes' : '') }, { key: 'on', label: 'In use', value: (r) => (r.on ? 'Yes' : 'No') }, { key: 'alt', label: 'Other names', value: (r) => r.alt, hidden: true }, { key: 'description', label: 'Description', value: (r) => r.description, hidden: true }, { key: 'ref', label: 'Source', value: (r) => (r.ref === 'mems' ? 'MEMS' : r.ref === 'own' ? 'Our own' : `ESCO ${r.ref}`), hidden: true }]} /></div>}</Frame>;
}
function Log({ onClose }: { onClose: () => void }) {
    const { data, error } = useLoad(() => read<{ rows: Array<{ id: string; action: string; what: string; note: string; at: string; byName: string }> }>('history'), []);
    return <Sheet title='Changes' onClose={onClose}>{error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}{data && !data.rows.length && <p className='text-sm text-soft'>No change yet.</p>}<ul className='divide-y divide-line'>{data?.rows.map((x) => <li key={x.id} className='space-y-1 py-3 text-sm'><p className='break-words text-ink'>{x.what}</p>{x.note && <p className='break-words text-soft'>{x.note}</p>}<p className='text-xs text-muted'>{x.byName}, {new Date(x.at).toLocaleString()}</p></li>)}</ul></Sheet>;
}

// A consolidated directory uses the organization's adoption and job-role assignments as its source of truth.
function Directory({ h, head, done }: Part) {
    const [scope, setScope] = useState<'selected' | 'adopted'>('selected');
    const [group, setGroup] = useState(''), [q, setQ] = useState(''), [retry, setRetry] = useState(0);
    const [rows, setRows] = useState<DirectoryRow[]>([]), [organization, setOrganization] = useState('Organization');
    const [total, setTotal] = useState(0), [loading, setLoading] = useState(true), [problem, setProblem] = useState('');
    const [opened, setOpened] = useState<DirectoryRow | null>(null), [editing, setEditing] = useState<DirectoryRow | null>(null);
    const [add, setAdd] = useState(false), [newSub, setNewSub] = useState(''), [printing, setPrinting] = useState(false);
    const confirm = useConfirm();
    const categories = h.groups.filter((g) => g.code.length === 2), subcategories = h.groups.filter((g) => g.code.length === 4 && g.on);
    useEffect(() => {
        let live = true;
        setRows([]); setTotal(0); setLoading(true); setProblem('');
        const timer = setTimeout(() => {
            void (async () => {
                let offset: number | null = 0, version: number | undefined, masterVersion: number | undefined, positionVersion: string | undefined;
                const collected: DirectoryRow[] = [];
                try {
                    while (offset !== null) {
                        const page: DirectoryPage = await read('directory', { scope, group, q, offset, limit: 150, ...(version === undefined ? {} : { version, masterVersion, positionVersion }) });
                        if (!live) return;
                        version = page.version; masterVersion = page.masterVersion; positionVersion = page.positionVersion;
                        collected.push(...page.rows); setRows([...collected]); setTotal(page.total); setOrganization(page.organization); offset = page.next;
                    }
                    if (live) setLoading(false);
                } catch (e) { if (live) { setProblem(messageOf(e)); setLoading(false); } }
            })();
        }, 200);
        return () => { live = false; clearTimeout(timer); };
    }, [scope, group, q, retry]);
    const pdf = async () => {
        setPrinting(true); setProblem('');
        try {
            const { downloadRoleDirectoryPdf } = await import('./RoleDirectoryPdf');
            await downloadRoleDirectoryPdf(rows, organization, scope === 'selected' ? 'Selected and adopted roles' : 'All adopted roles');
            track('export', 'roles.pdf', 'universal roles', 'Roles and responsibilities', `rows=${rows.length} scope=${scope}`); void flush();
        } catch (e) { setProblem(messageOf(e)); }
        setPrinting(false);
    };
    const remove = (r: DirectoryRow, action: 'delete' | 'reset') => confirm.ask({
        title: action === 'delete' ? 'Remove our role' : 'Restore the universal version',
        message: action === 'delete' ? `Remove ${r.name} from this organization? Roles used by job roles or other organization profiles cannot be removed.` : `Remove this organization's changes to ${r.name} and show the universal version again?`,
        confirmLabel: action === 'delete' ? 'Remove' : 'Restore',
        ...(action === 'delete' ? { reason: { label: 'Reason', minLength: 10, placeholder: '' } } : {}),
    }, async (note) => { await roleCall('local', { action, code: r.code, version: h.version, note }); setOpened(null); done(action === 'delete' ? 'Our role was removed.' : 'The universal version is shown again.'); });
    return <Frame head={head} actions={<Changes head={head} />}>
        <section className='rounded-2xl border border-line bg-panel p-4'>
            <div className='flex items-start gap-3'><div className='rounded-xl bg-brand/10 p-2.5 text-brand'><BookOpen className='h-5 w-5' /></div><div className='min-w-0'><h2 className='text-base font-semibold text-ink'>Roles &amp; responsibilities</h2><p className='mt-1 text-sm text-soft'>A consolidated directory for {organization}. Open a role for its full responsibilities and reporting relationships.</p></div></div>
            <div className='mt-4 flex flex-wrap gap-2'><Badge tone='brand'>{loading ? `${rows.length.toLocaleString()} loaded` : `${total.toLocaleString()} roles`}</Badge><Badge>{scope === 'selected' ? 'Selected in our job roles' : 'All adopted roles'}</Badge></div>
        </section>
        <Segmented label='Which roles' value={scope} onChange={setScope} options={[{ value: 'selected', label: 'Selected & adopted' }, { value: 'adopted', label: 'All adopted' }]} />
        <div className='grid items-end gap-2 sm:grid-cols-2'><SearchField label='Search roles' placeholder='Name, code or description' value={q} onChange={(e) => setQ(e.target.value)} /><SelectField label='Category' value={group} onChange={(e) => setGroup(e.target.value)}><option value=''>All categories</option>{categories.map((g) => <option key={g.code} value={g.code}>{g.code} {g.name}</option>)}</SelectField></div>
        <div className='flex flex-wrap gap-2'><Button variant='secondary' disabled={loading || !!problem || !rows.length} busy={printing} onClick={() => void pdf()}><Download className='h-4 w-4' /> Download PDF</Button>{h.can.adopt && <Button variant='secondary' onClick={() => setAdd(true)}><Plus className='h-4 w-4' /> Add our role</Button>}</div>
        <p className='text-xs text-soft'>The PDF contains the displayed roles and all available responsibility sections. Organization changes stay in this organization.</p>
        {problem && <Alert tone='error'>{problem} <button type='button' className='font-semibold underline' onClick={() => setRetry((v) => v + 1)}>Try again</button></Alert>}
        {loading && <p className='text-sm text-soft'>Loading {rows.length.toLocaleString()} of {total.toLocaleString()} roles…</p>}
        {!loading && !problem && <div className='h-[65dvh]'><RichTable id='hr.roles.responsibilities' title='Roles and responsibilities' fileName='MEMS_roles_responsibilities' height='h-full' rows={rows} rowKey={(r) => r.code} onRowClick={setOpened} mobileRecordFields={['name', 'subName', 'jobs']} empty={scope === 'selected' ? 'No adopted roles are linked to job roles yet.' : 'No adopted roles match these filters.'} columns={[
            { key: 'code', label: 'Code', value: (r) => r.code },
            { key: 'name', label: 'Role', value: (r) => r.name, render: (r) => <span className='font-semibold text-ink'>{r.name}</span> },
            { key: 'catName', label: 'Category', value: (r) => r.catName },
            { key: 'subName', label: 'Subcategory', value: (r) => r.subName },
            { key: 'level', label: 'Level', value: (r) => levelName(r.level) },
            { key: 'jobs', label: 'Our job roles', value: (r) => r.jobRoles.join('; ') },
            { key: 'objective', label: 'Objective', value: (r) => r.profile?.objective ?? '' },
            { key: 'up', label: 'Reports to', value: (r) => r.profile?.up.map((x) => x.name).join('; ') ?? '' },
            { key: 'peer', label: 'Works with', value: (r) => r.profile?.peer.map((x) => x.name).join('; ') ?? '' },
            { key: 'down', label: 'Oversees', value: (r) => r.profile?.down.map((x) => x.name).join('; ') ?? '' },
            { key: 'skills', label: 'Core skills', value: (r) => r.skillNames },
            ...Object.entries(SECTIONS).map(([key, label]) => ({ key: `part_${key}`, label, value: (r: DirectoryRow) => r.profile?.parts[key]?.map((d) => [d.code, d.title, d.detail].filter(Boolean).join(' — ')).join('\n') ?? '' })),
        ]} /></div>}
        {opened && <Sheet title={opened.name} onClose={() => setOpened(null)} footer={h.can.adopt ? <div className='flex flex-1 flex-wrap gap-2'><Button className='flex-1' onClick={() => { setEditing(opened); setOpened(null); }}>Edit for our organization</Button>{opened.own && <Button variant='secondary' onClick={() => remove(opened, 'delete')}>Remove</Button>}{opened.local && !opened.own && <Button variant='secondary' onClick={() => remove(opened, 'reset')}>Restore universal</Button>}</div> : undefined}>
            <div className='flex flex-wrap gap-1'><Badge>{opened.code}</Badge><Badge>{opened.own ? 'Our role' : opened.local ? 'Our version' : 'Universal version'}</Badge></div>
            <p className='text-sm text-soft'>{opened.catName} · {opened.subName}</p><p className='text-sm text-ink'>{opened.description}</p>
            <div className={box}><p className='text-xs font-semibold text-soft'>Our linked job roles</p><p className='mt-1 text-sm text-ink'>{opened.jobRoles.join(', ') || 'Not linked yet'}</p></div>
            {opened.profile ? <ProfileWalk code={opened.code} read={readProfile} guide={readGuide} chain={readChain} table={readTable} versions={readVersions} /> : <Alert tone='warn'>A responsibility profile has not been provided for this role yet.</Alert>}
        </Sheet>}
        {editing && <LocalRoleForm role={editing} version={h.version} onClose={() => setEditing(null)} done={(m) => { setEditing(null); done(m); }} />}
        {add && <Sheet title='Add our role' onClose={() => { setAdd(false); setNewSub(''); }}><p className='text-sm text-soft'>Create a role in this organization under an adopted subcategory.</p><SelectField label='Adopted subcategory' value={newSub} onChange={(e) => setNewSub(e.target.value)}><option value=''>Choose a subcategory</option>{subcategories.map((g) => <option key={g.code} value={g.code}>{g.code} {g.name}</option>)}</SelectField>{newSub && <Button onClick={() => setAdd(false)}>Continue</Button>}</Sheet>}
        {!add && newSub && <OwnRole role={{}} sub={newSub} name={subcategories.find((g) => g.code === newSub)?.name ?? ''} version={h.version} onClose={() => setNewSub('')} done={(m) => { setNewSub(''); done(m); }} />}
        {confirm.sheet}
    </Frame>;
}

function LocalRoleForm({ role, version, onClose, done }: { role: DirectoryRow; version: number; onClose: () => void; done: (message: string) => void }) {
    const [form, setForm] = useState<Partial<StdRole> & { names?: string }>(role), [profile, setProfile] = useState<ProfileDraft>(draftOf(role.profile));
    const [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), missing = draftMissing(profile);
    // The list carries the names of the skills only; the form needs their codes.
    useEffect(() => { readProfile(role.code).then((x) => setProfile(draftOf(x.profile))).catch((e) => setProblem(messageOf(e))); }, [role.code]);
    const save = async () => { setBusy(true); setProblem(''); try { await roleCall('local', { action: 'save', code: role.code, version, role: roleBody(form), profile: draftBody(profile) }); done('Saved for this organization.'); } catch (e) { setProblem(messageOf(e)); setBusy(false); } };
    return <Sheet title={`Edit ${role.name}`} onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={!roleReady(form) || !!missing} onClick={() => void save()}>Save our version</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}<p className='text-sm text-soft'>Changes apply only to this organization.</p>
        <RoleFields f={form} put={(p) => setForm({ ...form, ...p })} />
        <ProfileFields code={role.code} skills={orgSkills} guide={readGuide} d={profile} put={(p) => setProfile({ ...profile, ...p })} find={findRole} />
        {missing && <p className='text-sm text-warn'>{missing}.</p>}
    </Sheet>;
}
