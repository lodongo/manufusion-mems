import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, X } from 'lucide-react';
import { Alert, SearchField, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { messageOf } from '../components/screen';
import Sheet from '../components/Sheet';
import { CLASSES, LEVELS, MIN_SECTIONS, SECTIONS, TIES, className, levelName, sectionsOf, type ProfileView, type Tie, type TiePlace } from '../shared/roleProfile';

// The profile of a role: read as a card, walked through its reporting line, and written in one form.
// Used for the universal roles, for our own roles, for job roles and in MEMS Admin.

const card = 'rounded-2xl border border-line bg-panel p-3', TIE_KEYS = Object.keys(TIES) as Tie[];

export function ProfileCard({ p, onRole, ours }: { p: ProfileView; onRole?: (code: string) => void; /** How the job role really stands in the organization. */ ours?: Partial<Record<Tie, string[]>> }) {
    const keys = sectionsOf(p), [open, setOpen] = useState<string[]>(['D']), all = open.length === keys.length;
    return <div className='space-y-3 text-sm'>
        <div className='flex flex-wrap gap-1'><Badge tone='brand'>{levelName(p.level)}</Badge><Badge>{className(p.cls)}</Badge></div>
        <div><h3 className='text-xs font-semibold text-muted'>Objective</h3><p className='text-ink'>{p.objective}</p></div>
        <div className={card}>{TIE_KEYS.map((k) => p[k].length > 0 && <div key={k} className='py-1.5'><p className='text-xs font-semibold text-muted'>{TIES[k]}</p>{ours?.[k] && <p className='break-words font-semibold text-ink'>{ours[k]!.length ? ours[k]!.join(', ') : 'Nobody'} <span className='font-normal text-soft'>in our structure</span></p>}<ul className='flex flex-wrap gap-x-3'>{p[k].map((x) => <li key={x.code || x.name} className='min-w-0'>{x.code && onRole ? <button type='button' onClick={() => onRole(x.code)} className='min-h-11 break-words text-left font-semibold text-brand'>{x.name}</button> : <span className='inline-block break-words py-2 text-ink'>{x.name}</span>}</li>)}</ul></div>)}</div>
        <div className='flex items-center justify-between gap-2'><h3 className='font-semibold text-ink'>Responsibilities</h3><button type='button' onClick={() => setOpen(all ? [] : keys)} className='min-h-11 text-sm font-semibold text-brand'>{all ? 'Close all' : 'Open all'}</button></div>
        <div className='space-y-2'>{keys.map((k) => { const on = open.includes(k); return <section key={k} className='rounded-xl border border-line'><button type='button' aria-expanded={on} onClick={() => setOpen(on ? open.filter((x) => x !== k) : [...open, k])} className='flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left'><span className='font-semibold text-ink'>{SECTIONS[k]}</span><span className='flex items-center gap-2 text-xs text-muted'>{p.parts[k].length}<ChevronDown className={`h-4 w-4 transition-transform ${on ? 'rotate-180' : ''}`} /></span></button>{on && <ul className='list-disc space-y-1.5 pb-3 pl-8 pr-3 text-ink'>{p.parts[k].map((x) => <li key={x} className='break-words'>{x}</li>)}</ul>}</section>; })}</div>
    </div>;
}

export type ProfileReader = (code: string) => Promise<{ role: { code: string; name: string; description?: string }; profile: ProfileView | null }>;
/** Loads a role and lets the reader walk from role to role and back. */
export function ProfileWalk({ code, read, ours, top, foot }: { code: string; read: ProfileReader; ours?: Partial<Record<Tie, string[]>>; top?: ReactNode; foot?: ReactNode }) {
    const [path, setPath] = useState([code]), now = path[path.length - 1]; useEffect(() => setPath([code]), [code]);
    const { data, error } = useLoad(() => read(now), [now]), here = data?.role.code === now ? data : null;
    return <div className='space-y-3 text-sm'>
        {path.length > 1 && <button type='button' onClick={() => setPath(path.slice(0, -1))} className='flex min-h-11 items-center gap-2 text-left font-semibold text-brand'><ArrowLeft className='h-4 w-4 shrink-0' /> Back</button>}
        {path.length > 1 && here && <div><p className='text-base font-semibold text-ink'>{here.role.name}</p><p className='text-xs text-soft'>{here.role.code}</p></div>}
        {path.length === 1 && top}{error && <Alert tone='error'>{error}</Alert>}{!here && !error && <Spinner />}
        {here && (here.profile ? <ProfileCard key={now} p={here.profile} ours={path.length === 1 ? ours : undefined} onRole={(c) => setPath([...path, c])} /> : <p className='text-soft'>This role has no profile yet.</p>)}
        {path.length === 1 && here && foot}
    </div>;
}
export function ProfileSheet({ code, title, read, ours, onClose }: { code: string; title: string; read: ProfileReader; ours?: Partial<Record<Tie, string[]>>; onClose: () => void }) {
    return <Sheet title={title} onClose={onClose}><ProfileWalk code={code} read={read} ours={ours} /></Sheet>;
}

// ----- Writing -----

export type ProfileDraft = Omit<ProfileView, 'parts'> & { parts: Record<string, string> };
export const EMPTY_DRAFT: ProfileDraft = { level: '', cls: '', objective: '', parts: {}, up: [], peer: [], down: [] };
export const draftOf = (p: ProfileView | null): ProfileDraft => (p ? { ...p, parts: Object.fromEntries(Object.entries(p.parts).map(([k, l]) => [k, l.join('\n')])) } : EMPTY_DRAFT);
const linesOf = (t: string | undefined) => (t ?? '').split('\n').map((x) => x.replace(/^[\s•*-]+/, '').trim()).filter(Boolean);
export const draftBody = (d: ProfileDraft) => ({ ...d, parts: Object.fromEntries(Object.entries(d.parts).map(([k, t]) => [k, linesOf(t)])) });
const filled = (d: ProfileDraft) => Object.keys(SECTIONS).filter((k) => k !== 'K' && linesOf(d.parts[k]).length).length;
/** What is still missing, in words. Empty when the profile can be saved. */
export const draftMissing = (d: ProfileDraft) => (!d.level ? 'Choose the level' : !d.cls ? 'Choose the technical classification' : d.objective.trim().length < 20 ? 'Describe the objective' : !d.up.length ? 'Give whom this role reports to' : !linesOf(d.parts.D).length ? 'Give the key duties' : filled(d) < MIN_SECTIONS ? `Fill ${MIN_SECTIONS - filled(d)} more sections` : '');
export type RoleFinder = (q: string) => Promise<Array<{ code: string; name: string; level?: string }>>;

export function ProfileFields({ d, put, find }: { d: ProfileDraft; put: (p: Partial<ProfileDraft>) => void; find: RoleFinder }) {
    const [tie, setTie] = useState<Tie | null>(null);
    return <>
        <SelectField label='Level *' hint={d.level ? LEVELS[d.level].about : undefined} value={d.level} onChange={(e) => put({ level: e.target.value })}><option value=''>Choose</option>{Object.entries(LEVELS).map(([k, l]) => <option key={k} value={k}>{l.name}</option>)}</SelectField>
        <SelectField label='Technical classification *' value={d.cls} onChange={(e) => put({ cls: e.target.value })}><option value=''>Choose</option>{Object.entries(CLASSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
        <TextArea label='Objective *' rows={3} maxLength={600} value={d.objective} onChange={(e) => put({ objective: e.target.value })} />
        <div className={card}>{TIE_KEYS.map((k) => <button key={k} type='button' onClick={() => setTie(k)} className='flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left text-sm'><span className='min-w-0'><span className='block text-xs text-soft'>{TIES[k]}{k === 'up' ? ' *' : ''}</span><span className={`block break-words font-semibold ${d[k].length ? 'text-ink' : 'text-muted'}`}>{d[k].map((x) => x.name).join(', ') || 'Choose'}</span></span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button>)}</div>
        <div><h3 className='text-sm font-semibold text-ink'>Responsibilities</h3><p className='text-xs text-soft'>One on each line. At least {MIN_SECTIONS} sections. {filled(d)} filled.</p></div>
        {Object.entries(SECTIONS).map(([k, l]) => <TextArea key={k} label={k === 'D' ? `${l} *` : l} rows={Math.min(8, Math.max(2, linesOf(d.parts[k]).length + 1))} maxLength={4000} value={d.parts[k] ?? ''} onChange={(e) => put({ parts: { ...d.parts, [k]: e.target.value } })} />)}
        {tie && <TiePicker title={TIES[tie]} value={d[tie]} find={find} onClose={() => setTie(null)} onDone={(v) => { put({ [tie]: v }); setTie(null); }} />}
    </>;
}
function TiePicker({ title, value, find, onClose, onDone }: { title: string; value: TiePlace[]; find: RoleFinder; onClose: () => void; onDone: (v: TiePlace[]) => void }) {
    const [mine, setMine] = useState(value), [q, setQ] = useState(''), { rows, problem } = useFind(q, find), typed = q.trim(), id = (x: TiePlace) => x.code || x.name, add = (x: TiePlace) => { if (!mine.some((y) => id(y) === id(x))) setMine([...mine, x]); setQ(''); };
    return <Sheet title={title} onClose={onClose} footer={<Button className='flex-1' onClick={() => onDone(mine)}>Use</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {mine.length > 0 && <ul className='space-y-2'>{mine.map((x) => <li key={id(x)} className='flex items-center gap-1 rounded-xl border border-line pl-3 text-sm'><span className='min-w-0 flex-1 break-words py-2 font-semibold text-ink'>{x.name}</span><button type='button' aria-label={`Remove ${x.name}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => setMine(mine.filter((y) => id(y) !== id(x)))}><X className='h-4 w-4' /></button></li>)}</ul>}
        <SearchField label='Search universal roles' placeholder='Name, other name or code' value={q} onChange={(e) => setQ(e.target.value)} />
        {typed.length > 2 && <Button variant='secondary' className='w-full' onClick={() => add({ code: '', name: typed })}>Use the words “{typed}”</Button>}
        <ul className='divide-y divide-line'>{rows?.map((r) => <li key={r.code}><button type='button' onClick={() => add({ code: r.code, name: r.name })} className='min-h-14 w-full py-2 text-left text-sm'><span className='block break-words font-semibold text-ink'>{r.name}</span><span className='block text-xs text-soft'>{[r.code, levelName(r.level)].filter(Boolean).join('. ')}</span></button></li>)}</ul>
    </Sheet>;
}
function useFind(q: string, find: RoleFinder) {
    const [rows, setRows] = useState<Awaited<ReturnType<RoleFinder>> | null>(null), [problem, setProblem] = useState('');
    useEffect(() => { if (q.trim().length < 2) { setRows(null); return; } let live = true; const t = setTimeout(() => { find(q).then((x) => { if (live) setRows(x.slice(0, 40)); }).catch((e) => { if (live) setProblem(messageOf(e)); }); }, 250); return () => { live = false; clearTimeout(t); }; }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
    return { rows, problem };
}
/** Fills a new profile from a role that is close to it. */
export function StartFrom({ find, read, onDone }: { find: RoleFinder; read: (code: string) => Promise<ProfileView | null>; onDone: (d: ProfileDraft, name: string) => void }) {
    const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [failed, setFailed] = useState(''), { rows, problem } = useFind(q, find);
    const take = async (r: { code: string; name: string }) => { setBusy(true); setFailed(''); try { const p = await read(r.code); if (p) { onDone(draftOf(p), r.name); setQ(''); } else setFailed('That role has no profile yet.'); } catch (e) { setFailed(messageOf(e)); } setBusy(false); };
    return <div className={`${card} space-y-2`}><SearchField label='Start from a similar role' placeholder='Start from a similar role' value={q} onChange={(e) => setQ(e.target.value)} />{(problem || failed) && <Alert tone='error'>{problem || failed}</Alert>}{busy && <Spinner />}{!busy && rows && <ul className='max-h-56 divide-y divide-line overflow-y-auto'>{rows.map((r) => <li key={r.code}><button type='button' onClick={() => void take(r)} className='min-h-12 w-full py-1.5 text-left text-sm'><span className='block break-words font-semibold text-ink'>{r.name}</span><span className='block text-xs text-soft'>{[r.code, levelName(r.level)].filter(Boolean).join('. ')}</span></button></li>)}</ul>}</div>;
}
