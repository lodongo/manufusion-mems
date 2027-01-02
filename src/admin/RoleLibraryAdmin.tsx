import { useState } from 'react';
import { ChevronRight, GitBranch } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, SearchField, SelectField } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from './kit';
import Sheet from '../components/Sheet';
import type { SkillReader } from '../org/RoleSkills';
import type { Entry } from '../shared/roleGuide';
import { EntrySheet } from './RoleLibraryEntry';
export { sayEntry } from './RoleLibraryEntry';
import KpiMasterAdmin from './KpiMasterAdmin';

// MEMS Admin: the library that the guides of all roles are put together from. A change here shows in every role at once.

type Row = Entry & { edited: boolean; offer: Entry | null };
interface Data { version: number; kinds: Array<{ key: string; name: string; total: number; waiting: number }>; rows: Row[] }
const call = <T,>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/admin/hr/roles/${path}`, body);

export default function RoleLibraryAdmin({ skills, canWrite, onClose }: { skills: SkillReader; canWrite: boolean; onClose: () => void }) {
    const [kind, setKind] = useState('actions'), [q, setQ] = useState(''), [open, setOpen] = useState<Row | null>(null), [master, setMaster] = useState(false), [notice, setNotice] = useState(''), { data, error, reload } = useLoad(() => call<Data>('library', { kind }), [kind]);
    const t = q.trim().toLowerCase(), rows = (data?.rows ?? []).filter((r) => !t || `${r.key} ${r.title} ${Object.values(r.f).flat().join(' ')}`.toLowerCase().includes(t));
    return <Sheet title='Library' onClose={onClose}>
        {notice && <Alert tone='success'>{notice}</Alert>}{error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}
        {data && <><SelectField label='Kind' value={kind} onChange={(e) => { setKind(e.target.value); setQ(''); setNotice(''); }}>{data.kinds.map((k) => <option key={k.key} value={k.key}>{k.name} ({k.total}){k.waiting ? `, ${k.waiting} newer in GitHub` : ''}</option>)}</SelectField>
            {kind === 'kpis' && <Button variant='secondary' onClick={() => setMaster(true)}><GitBranch className='h-4 w-4' /> Manage KPI master</Button>}
            <SearchField label='Search the library' placeholder='Search any word' value={q} onChange={(e) => setQ(e.target.value)} />
            <ul className='divide-y divide-line'>{rows.slice(0, 120).map((r) => <li key={r.key}><button type='button' onClick={() => { setNotice(''); setOpen(r); }} className='flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left text-sm'><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{r.title}</span><span className='block text-xs text-soft'>{r.key}</span></span><span className='flex shrink-0 items-center gap-2'>{r.offer && <GitBranch className='h-4 w-4 text-warn' />}{r.edited && <Badge>Changed here</Badge>}<ChevronRight className='h-4 w-4 text-muted' /></span></button></li>)}</ul>
            {rows.length > 120 && <p className='text-xs text-muted'>{rows.length - 120} more. Search to find them.</p>}{!rows.length && <p className='text-sm text-soft'>Nothing found.</p>}</>}
        {open && data && <EntrySheet skills={skills} key={open.key} kind={kind} e={open} version={data.version} canWrite={canWrite} onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); setNotice(m); reload(); }} />}
        {master && <KpiMasterAdmin canWrite={canWrite} onClose={() => setMaster(false)} onChanged={reload} />}
    </Sheet>;
}
