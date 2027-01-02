import { useState } from 'react';
import { ChevronRight, Download, RefreshCw, Upload } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { downloadBlob } from '../lib/xlsx';
import { Alert, Field, SearchField, SelectField } from '../components/ui';
import { messageOf } from '../components/screen';
import Sheet from '../components/Sheet';
import { FileButton } from '../org/maturityUi';
import { Button, Spinner, useLoad } from './kit';
import { EntrySheet } from './RoleLibraryEntry';
import type { Entry } from '../shared/roleGuide';
import type { SkillReader } from '../org/RoleSkills';

type Master = { version: number; sha: string; json: string; sample: string; pending: string[]; carried: string[] };
type Mode = 'update' | 'replace' | 'clear' | 'sync';
type KpiRow = Entry & { edited: boolean; offer: Entry | null };
type Rows = { version: number; rows: KpiRow[] };
const noSkills: SkillReader = async () => [];
const call = <T,>(path: string, body: Record<string, unknown> = {}) => callBackend<T>(`/api/admin/hr/roles/${path}`, body);
const download = (json: string, name: string) => downloadBlob(new Blob([json], { type: 'application/json' }), name);

export default function KpiMasterAdmin({ canWrite, onClose, onChanged }: { canWrite: boolean; onClose: () => void; onChanged: () => void }) {
    const { data, error, reload } = useLoad(() => call<Master>('kpi-master'), []);
    const { data: library, error: libraryError, reload: reloadLibrary } = useLoad(() => call<Rows>('library', { kind: 'kpis' }), []);
    const [mode, setMode] = useState<Mode>('update'), [candidate, setCandidate] = useState<{ json: string; added: string[]; updated: string[]; removed: string[] } | null>(null), [confirm, setConfirm] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [notice, setNotice] = useState(''), [query, setQuery] = useState(''), [editing, setEditing] = useState<KpiRow | null>(null);
    const rows = (library?.rows ?? []).filter((row) => `${row.key} ${row.title}`.toLowerCase().includes(query.trim().toLowerCase()));
    const prepare = async (file?: File) => {
        setCandidate(null); setProblem(''); setNotice(''); if (!file || !data) return;
        try {
            if (file.size > 1_000_000) throw new Error('Choose a KPI JSON file under 1 MB.');
            const json = await file.text(), incoming = JSON.parse(json), current = JSON.parse(data.json);
            if (incoming.formatVersion !== 1 || !Array.isArray(incoming.kpis) || !incoming.kpis.length) throw new Error('Use a KPI file with format version 1 and at least one KPI.');
            const old = new Set<string>(current.kpis.map((e: { key: string }) => e.key)), next = new Set<string>(incoming.kpis.map((e: { key: string }) => e.key));
            setCandidate({ json, added: [...next].filter((key) => !old.has(key)), updated: [...next].filter((key) => old.has(key)), removed: mode === 'replace' ? [...old].filter((key) => !next.has(key)) : [] });
        } catch (e) { setProblem(messageOf(e)); }
    };
    const save = async (how: Mode) => {
        if (!data) return; setBusy(true); setProblem(''); setNotice('');
        try {
            const result = await call<{ count: number; pending: string[] }>('kpi-master-save', { mode: how, version: data.version, sha: data.sha, json: candidate?.json ?? '', confirm });
            setCandidate(null); setConfirm(''); setNotice(`KPI master synchronized: ${result.count} KPIs.${result.pending.length ? ` ${result.pending.length} older Admin edits need a decision in the library.` : ''}`); onChanged(); reload(); reloadLibrary();
        } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); }
    };
    const getFile = async (purpose: 'export' | 'sample') => {
        setProblem('');
        try { const latest = await call<Master>('kpi-master', { purpose }); download(purpose === 'sample' ? latest.sample : latest.json, purpose === 'sample' ? 'MEMS_KPI_Sample.json' : 'MEMS_KPI_Master.json'); }
        catch (e) { setProblem(messageOf(e)); }
    };
    return <Sheet title='KPI master' onClose={onClose} toolbar={data && <div className='flex flex-wrap gap-2'>
        <Button variant='secondary' onClick={() => void getFile('export')}><Download className='h-4 w-4' />Master</Button>
        <Button variant='secondary' onClick={() => void getFile('sample')}><Download className='h-4 w-4' />Sample</Button>
        {canWrite && <Button variant='secondary' busy={busy} onClick={() => void save('sync')}><RefreshCw className='h-4 w-4' />Sync</Button>}
    </div>} footer={data && canWrite ? <Button className='flex-1' variant={mode === 'update' ? 'primary' : 'danger'} busy={busy} disabled={(mode !== 'clear' && !candidate) || (mode === 'replace' && confirm !== 'REPLACE KPIS') || (mode === 'clear' && confirm !== 'CLEAR KPIS')} onClick={() => void save(mode)}><Upload className='h-4 w-4' />{mode === 'clear' ? 'Clear master' : 'Save and synchronize'}</Button> : undefined}>
        {error && <Alert tone='error'>{error}</Alert>}{libraryError && <Alert tone='error'>{libraryError}</Alert>}{problem && <Alert tone='error'>{problem}</Alert>}{notice && <Alert tone='success'>{notice}</Alert>}{!data && !error && <Spinner />}
        {data && <>
            <p className='text-sm text-soft'>GitHub holds the master. Changes are saved there first and then synchronized to the database.</p>
            {data.pending.length > 0 && <Alert tone='warn'>{data.pending.length} older Admin edits or removed entries need a decision: {data.pending.join(', ')}. Tap Sync, then open each KPI to review it.</Alert>}
            {data.carried.length > 0 && <Alert tone='info'>{data.carried.length} earlier Admin edits can be carried to GitHub without a conflict: {data.carried.join(', ')}.</Alert>}
            <p className='text-xs text-soft'>Sync also carries older Admin edits to GitHub when their original GitHub version has not changed.</p>
            {canWrite && <div className='space-y-3 border-t border-line pt-4'>
                <SelectField label='Action' value={mode} onChange={(e) => { setMode(e.target.value as Mode); setCandidate(null); setConfirm(''); setProblem(''); }}>
                    <option value='update'>Upload to update</option><option value='replace'>Upload to replace</option><option value='clear'>Clear the master</option>
                </SelectField>
                {mode !== 'clear' && <><p className='text-xs text-soft'>{mode === 'update' ? 'Matching codes are updated and new codes are added.' : 'Only the KPIs in the file will remain. Existing links are checked before removal.'}</p><FileButton label='Choose KPI JSON' accept='.json,application/json' disabled={busy} onFile={(file) => void prepare(file)} />
                    {candidate && <div className='rounded-xl border border-line bg-page p-3 text-sm'><p>New: <strong>{candidate.added.length}</strong> · Matching: <strong>{candidate.updated.length}</strong> · Removed: <strong>{candidate.removed.length}</strong></p><details className='mt-2'><summary className='cursor-pointer font-semibold'>See codes</summary><p className='break-words text-soft'>New: {candidate.added.join(', ') || 'None'}<br />Matching: {candidate.updated.join(', ') || 'None'}<br />Removed: {candidate.removed.join(', ') || 'None'}</p></details></div>}</>}
                {mode === 'clear' && <p className='text-sm text-soft'>Clearing is blocked while KPIs are linked to maturity criteria, personal duties or another KPI.</p>}
                {(mode === 'replace' || mode === 'clear') && <Field label={`Type ${mode === 'replace' ? 'REPLACE KPIS' : 'CLEAR KPIS'} to confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
            </div>}
            {library && <div className='space-y-2 border-t border-line pt-4'><p className='text-sm font-semibold text-ink'>KPIs ({library.rows.length})</p><SearchField label='Search KPIs' placeholder='Search KPI name or code' value={query} onChange={(e) => setQuery(e.target.value)} />
                <ul className='divide-y divide-line'>{rows.slice(0, 120).map((row) => <li key={row.key}><button type='button' onClick={() => setEditing(row)} className='flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left text-sm'><span><span className='block font-semibold text-ink'>{row.title}</span><span className='text-xs text-soft'>{row.key}{row.offer ? ' · Needs a decision' : row.edited ? ' · Changed in Admin' : ''}</span></span><ChevronRight className='h-4 w-4 text-muted' /></button></li>)}</ul>
                {rows.length > 120 && <p className='text-xs text-soft'>{rows.length - 120} more. Search to find them.</p>}{!rows.length && <p className='text-sm text-soft'>No KPIs match this search.</p>}
            </div>}
        </>}
        {editing && library && <EntrySheet skills={noSkills} kind='kpis' e={editing} version={library.version} canWrite={canWrite} onClose={() => setEditing(null)} onDone={(message) => { setEditing(null); setNotice(message); reload(); reloadLibrary(); onChanged(); }} />}
    </Sheet>;
}
