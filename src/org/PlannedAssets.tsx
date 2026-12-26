import { useState } from 'react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, SelectField, TextArea } from '../components/ui';
import { Button, Spinner, useLoad } from '../admin/kit';
import { Screen, Segmented, messageOf, useConfirm } from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import { Facts, Section } from './PoExtras';
import { AssetStatus, SpecEditor, SpecTable, type Asset } from './prj/ScopePackages';
import type { SpecRow } from '../shared/projectIdeas';

// What projects ask the asset team for. Each planned asset gets its number and its technical specification here, before it is
// bought, and keeps both when it arrives.

const API = '/api/org/prj/assets', BASE = 'organization_home/asset_planned';
const LABEL: Record<Asset['status'], string> = { requested: 'With the asset team', returned: 'Returned', planned: 'Planned', cancelled: 'Cancelled' };
const COLS: Array<Column<Asset>> = [
    { key: 'name', label: 'Asset', value: (a) => a.name, render: (a) => <span className='font-semibold text-ink'>{a.name}</span> }, { key: 'status', label: 'Status', value: (a) => LABEL[a.status], render: (a) => <AssetStatus s={a.status} /> }, { key: 'qty', label: 'How many', type: 'number', value: (a) => a.quantity },
    { key: 'project', label: 'Project', value: (a) => a.projectName }, { key: 'needed', label: 'Needed by', type: 'date', value: (a) => a.neededBy }, { key: 'kind', label: 'Kind', value: (a) => a.categoryName }, { key: 'cc', label: 'Cost center', value: (a) => a.nodeName }, { key: 'tags', label: 'Asset numbers', value: (a) => a.tags.join(', ') }, { key: 'by', label: 'Asked by', value: (a) => a.byName }, { key: 'pid', label: 'Project number', value: (a) => a.projectId, hidden: true },
];
export default function PlannedAssets({ selected }: { selected?: string }) {
    const { data, error, reload } = useLoad(() => callBackend<{ rows: Asset[]; canPlan: boolean }>(`${API}/list`), []), [view, setView] = useState<'open' | 'all' | ''>(''), [notice, setNotice] = useState('');
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!data) return <Spinner />;
    const one = data.rows.find((a) => a.id === selected), open = data.rows.filter((a) => a.status === 'requested'), shown = view || (open.length ? 'open' : 'all');
    if (one) return <Plan key={one.id + one.status} a={one} can={data.canPlan} notice={notice} onDone={(m) => { setNotice(m); reload(); }} />;
    return (
        <Screen title='Planned Assets' bodyFlush toolbar={<Segmented label='Requests shown' value={shown} onChange={setView} options={[{ value: 'open', label: 'To plan', count: open.length }, { value: 'all', label: 'All', count: data.rows.length }]} />}>
            <RichTable id='ast-planned' tabKey={shown} title='Assets for projects' fileName='planned-assets' columns={COLS} rows={shown === 'open' ? open : data.rows} rowKey={(a) => a.id} height='h-full' onRowClick={(a) => { setNotice(''); navigate(`${BASE}/${a.id}`); }} empty={shown === 'open' ? 'No project waits for an asset.' : 'No project asked for an asset yet.'} />
        </Screen>
    );
}
function Plan({ a, can, notice, onDone }: { a: Asset; can: boolean; notice: string; onDone: (m: string) => void }) {
    const classes = useLoad(() => (can ? callBackend<{ classes: Array<{ code: string; name: string }> }>(`${API}/classes`, { categoryCode: a.categoryCode }) : Promise.resolve({ classes: [] })), [a.id]), confirm = useConfirm();
    const [classCode, setClass] = useState(''), [spec, setSpec] = useState<SpecRow[]>(a.added.length ? a.added : [{ name: '', value: '', unit: '' }]), [notes, setNotes] = useState(a.notes), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
    const rows = spec.filter((x) => x.name.trim() && x.value.trim()), first = a.status === 'requested', edit = can && (first || a.status === 'planned');
    const save = async () => { setBusy(true); setProblem(''); try { const x = await callBackend<{ tags: string[] }>(`${API}/plan`, { id: a.id, classCode, spec: rows, notes }); onDone(first ? `${x.tags.join(', ')} planned. The project team can use the specification now.` : 'Specification saved.'); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return (
        <Screen title={a.name} eyebrow={a.projectId} subtitle={a.projectName} onBack={() => navigate(BASE)} actions={edit ? <Button busy={busy} disabled={(first && !classCode) || (!rows.length && notes.trim().length < 20)} onClick={() => void save()}>{first ? 'Plan' : 'Save'}</Button> : undefined}>
            {notice && <Alert tone='success'>{notice}</Alert>}{problem && <Alert tone='error'>{problem}</Alert>}{a.returnReason && <Alert tone='warn'>{LABEL[a.status]}: {a.returnReason}</Alert>}
            <Section title='What the project needs' right={<AssetStatus s={a.status} />}><p className='text-sm text-ink'>{a.purpose}</p><Facts rows={[['How many', String(a.quantity)], ['Kind', a.categoryName], ['Cost center', a.nodeName], ['Needed by', a.neededBy], ['Asked by', a.byName]]} /></Section>
            {a.tags.length > 0 && <Section title='Planned assets'><ul className='divide-y divide-line'>{a.tags.map((t) => <li key={t}><button type='button' className='min-h-11 font-mono text-sm text-brand' onClick={() => navigate(`organization_home/assets/${t}`)}>{t}</button></li>)}</ul><p className='text-xs text-muted'>Attributes filled in on the first asset join the specification.</p></Section>}
            {first && can && <Section title='Asset class'><SelectField label='Class *' value={classCode} onChange={(e) => setClass(e.target.value)}><option value=''>Choose</option>{(classes.data?.classes ?? []).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</SelectField>{classes.error && <Alert tone='error'>{classes.error}</Alert>}</Section>}
            {edit ? <Section title='Technical specification'><SpecEditor rows={spec} onChange={setSpec} /><TextArea label='More requirements' rows={3} maxLength={3000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Section> : a.spec.length > 0 && <Section title='Technical specification'><SpecTable rows={a.spec} /><p className='whitespace-pre-line text-sm text-ink'>{a.notes}</p></Section>}
            {first && can && <Button variant='secondary' onClick={() => confirm.ask({ title: 'Return to the project', message: a.name, confirmLabel: 'Return', reason: { label: 'What must change?', minLength: 10, placeholder: '' } }, async (note) => { await callBackend(`${API}/plan`, { id: a.id, action: 'return', note }); onDone('Returned.'); })}>Return to the project</Button>}
            {confirm.sheet}
        </Screen>
    );
}
