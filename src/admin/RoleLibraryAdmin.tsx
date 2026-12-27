import { useEffect, useState } from 'react';
import { ChevronRight, GitBranch } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SearchField, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from './kit';
import { messageOf } from '../components/screen';
import Sheet from '../components/Sheet';
import { SkillField, SkillGroups, type SkillReader } from '../org/RoleSkills';
import { packSkills, unpackSkills } from '../shared/roleSkills';
import { GUIDE, SECTIONS, type Guide } from '../shared/roleProfile';
import { TIERS } from '../shared/roleCascade';
import { FUNCTION_SLOTS, SHAPE, SLOTS, TEXTS, type Entry } from '../shared/roleGuide';

// MEMS Admin: the library that the guides of all roles are put together from. A change here shows in every role at once.

type Row = Entry & { edited: boolean; offer: Entry | null };
interface Data { version: number; kinds: Array<{ key: string; name: string; total: number; waiting: number }>; rows: Row[] }
const call = <T,>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/admin/hr/roles/${path}`, body);
const nameOf = (kind: string, k: string) => (kind === 'fields' || (kind === 'functions' && k.length === 1) ? SECTIONS[k] : kind === 'industries' && FUNCTION_SLOTS[k] ? FUNCTION_SLOTS[k] : TEXTS[k] ?? SLOTS[k] ?? GUIDE[k as keyof Guide]?.name) ?? k;
export const sayEntry = (e: Entry) => [e.title, ...Object.values(e.f).flat()].join('. ').slice(0, 900);

export default function RoleLibraryAdmin({ skills, canWrite, onClose }: { skills: SkillReader; canWrite: boolean; onClose: () => void }) {
    const [kind, setKind] = useState('actions'), [q, setQ] = useState(''), [open, setOpen] = useState<Row | null>(null), [notice, setNotice] = useState(''), { data, error, reload } = useLoad(() => call<Data>('library', { kind }), [kind]);
    const t = q.trim().toLowerCase(), rows = (data?.rows ?? []).filter((r) => !t || `${r.key} ${r.title} ${Object.values(r.f).flat().join(' ')}`.toLowerCase().includes(t));
    return <Sheet title='Library' onClose={onClose}>
        {notice && <Alert tone='success'>{notice}</Alert>}{error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}
        {data && <><SelectField label='Kind' value={kind} onChange={(e) => { setKind(e.target.value); setQ(''); setNotice(''); }}>{data.kinds.map((k) => <option key={k.key} value={k.key}>{k.name} ({k.total}){k.waiting ? `, ${k.waiting} newer in GitHub` : ''}</option>)}</SelectField>
            <SearchField label='Search the library' placeholder='Search any word' value={q} onChange={(e) => setQ(e.target.value)} />
            <ul className='divide-y divide-line'>{rows.slice(0, 120).map((r) => <li key={r.key}><button type='button' onClick={() => { setNotice(''); setOpen(r); }} className='flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left text-sm'><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{r.title}</span><span className='block text-xs text-soft'>{r.key}</span></span><span className='flex shrink-0 items-center gap-2'>{r.offer && <GitBranch className='h-4 w-4 text-warn' />}{r.edited && <Badge>Changed here</Badge>}<ChevronRight className='h-4 w-4 text-muted' /></span></button></li>)}</ul>
            {rows.length > 120 && <p className='text-xs text-muted'>{rows.length - 120} more. Search to find them.</p>}{!rows.length && <p className='text-sm text-soft'>Nothing found.</p>}</>}
        {open && data && <EntrySheet skills={skills} key={open.key} kind={kind} e={open} version={data.version} canWrite={canWrite} onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); setNotice(m); reload(); }} />}
    </Sheet>;
}
function EntrySheet({ skills, kind, e, version, canWrite, onClose, onDone }: { skills: SkillReader; kind: string; e: Row; version: number; canWrite: boolean; onClose: () => void; onDone: (m: string) => void }) {
    const keys = Array.from(new Set([...Object.keys(SHAPE[kind]), ...(kind === 'actions' ? ['w'] : []), ...(kind === 'functions' ? Object.keys(e.f) : [])])), [title, setTitle] = useState(e.title), [f, setF] = useState<Record<string, string>>({}), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    useEffect(() => setF(Object.fromEntries(keys.map((k) => [k, (e.f[k] ?? []).join('\n')]))), [e]); // eslint-disable-line react-hooks/exhaustive-deps
    const lines = (k: string) => (f[k] ?? '').split('\n').map((x) => x.trim()).filter(Boolean), short = keys.find((k) => lines(k).length < (SHAPE[kind][k] ?? 0)), missing = title.trim().length < 3 ? 'Give a title' : short ? `${nameOf(kind, short)}: at least ${SHAPE[kind][short]}` : '';
    const send = async (action: string, m: string) => { setBusy(true); setProblem(''); try { await call('library-save', { action, kind, key: e.key, version, note, entry: { title, f: Object.fromEntries(keys.map((k) => [k, lines(k)])) } }); onDone(m); } catch (x) { setProblem(messageOf(x)); setBusy(false); } };
    return <Sheet title={e.title} onClose={onClose} footer={canWrite ? <Button className='flex-1' busy={busy} disabled={!!missing} onClick={() => void send('save', 'Saved. Every role uses it now.')}>Save</Button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {e.offer && <div className='space-y-2 rounded-xl border border-line bg-page p-3 text-sm'><p className='flex items-center gap-2 font-semibold text-ink'><GitBranch className='h-4 w-4 text-warn' /> In GitHub now</p><p className='break-words text-soft'>{sayEntry(e.offer)}</p>{canWrite && <div className='flex gap-2'><Button className='flex-1' busy={busy} onClick={() => void send('accept', 'The GitHub version is in use.')}>Use it</Button><Button variant='secondary' busy={busy} onClick={() => void send('keep', 'Your version stays.')}>Keep ours</Button></div>}</div>}
        {kind === 'functions' && <p className='text-xs text-soft'>One duty on each line: title, the sign |, the explanation, the sign | and the key of its kind of duty, such as SAF. Put a new line last. Words in brackets take the text of each industry: {Object.entries(FUNCTION_SLOTS).map(([k, v]) => `{${k}} ${v.toLowerCase()}`).join(', ')}.</p>}
        {!['work', 'fields', 'levels', 'industries', 'functions'].includes(kind) && <p className='text-xs text-soft'>Words in brackets take the text of each role: {Object.entries(SLOTS).map(([k, v]) => `{${k}} ${v.toLowerCase()}`).join(', ')}.</p>}
        {kind === 'fields' && <p className='text-xs text-soft'>Title, the sign |, then the explanation.</p>}
        <Field label='Title *' disabled={!canWrite} maxLength={120} value={title} onChange={(x) => setTitle(x.target.value)} />
        {kind === 'industries' && <SkillEntry read={skills} canWrite={canWrite} value={f.sk ?? ''} onChange={(sk) => setF({ ...f, sk })} />}
        {keys.filter((k) => k !== 'sk').map((k) => <TextArea key={k} disabled={!canWrite} label={`${nameOf(kind, k)}${SHAPE[kind][k] ? ' *' : ''}`} hint={TIERS[k] && kind !== 'ladders' ? 'Title | explanation' : (SHAPE[kind][k] ?? 0) > 1 ? `One on each line, at least ${SHAPE[kind][k]}.` : undefined} rows={Math.min(9, Math.max(2, lines(k).length + 1))} maxLength={6000} value={f[k] ?? ''} onChange={(x) => setF({ ...f, [k]: x.target.value })} />)}
        {canWrite && <TextArea label='Note about the change' rows={2} maxLength={300} value={note} onChange={(x) => setNote(x.target.value)} />}{canWrite && missing && <p className='text-sm text-warn'>{missing}.</p>}
    </Sheet>;
}
/** The core skills of an industry, stored in their short form. */
function SkillEntry({ value, read, canWrite, onChange }: { value: string; read: SkillReader; canWrite: boolean; onChange: (v: string) => void }) {
    const { data, error } = useLoad(read, []), codes = unpackSkills(value); if (error) return <Alert tone='error'>{error}</Alert>; if (!data) return <Spinner />;
    const mine = data.filter((s) => codes.includes(s.code)), rest = codes.filter((c) => !data.some((s) => s.code === c));
    return canWrite ? <SkillField value={mine} read={async () => data} onChange={(v) => onChange(packSkills([...v.map((s) => s.code), ...rest]))} /> : <SkillGroups skills={mine} />;
}
