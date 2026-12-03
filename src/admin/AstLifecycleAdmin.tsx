import { useEffect, useState } from 'react';
import { Plus, RotateCcw } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SelectField } from '../components/ui';
import MultiSelectField from '../components/MultiSelectField';
import { Badge, Button, Card, Spinner, SubTabs, TextArea, useLoad } from './kit';

// MEMS admin · Modules › AST › Lifecycle & ISO 55000.
// Universal lifecycle statuses, ISO 55000 principles and the catalog attributes that hold an asset's value.
// Every save needs a reason and a confirmation, is versioned and audited. Codes are never removed, only disabled.

interface Status { code: string; label: string; phase: string; description: string; color: string; active: boolean; inAssetBase: boolean; systemOnly: boolean; registerDefaults: string[]; allowedNext: string[]; iso: string; sort: number }
interface Principle { code: string; label: string; group: string; description: string; iso: string; active: boolean; sort: number }
interface Meta { loaded: boolean; version: number; updatedAt: string; updatedBy: string; history: Array<{ version: number; at: string; by: string; reason: string }> }
interface Data {
    phases: Array<{ code: string; label: string; iso: string; hint: string }>;
    registerStatuses: string[];
    statuses: Status[];
    principles: Principle[];
    valuation: { value: string[]; currency: string[]; configured: boolean; detected: { value: string[]; currency: string[] } };
    candidates: { value: Array<{ code: string; name: string; domain: string }>; currency: Array<{ code: string; name: string; domain: string }> };
    catalogLoaded: boolean;
    meta: { statuses: Meta; principles: Meta; valuation: Meta };
}
type Tab = 'statuses' | 'principles' | 'valuation';

const REGISTER_LABEL: Record<string, string> = { active: 'Active', change_pending: 'Change awaiting approval', disposal_pending: 'Disposal awaiting approval', lifecycle_pending: 'Lifecycle change awaiting approval', validation_pending: 'Approved, awaiting label validation', disposed: 'Disposed' };
const opt = (value: string, label: string) => ({ value, label, disabled: false });
const nextCode = (prefix: string, codes: string[]) => prefix + String(codes.reduce((m, c) => Math.max(m, Number(c.slice(prefix.length)) || 0), 0) + 1).padStart(3, '0');

function SaveBar({ busy, onSave, error, done }: { busy: boolean; onSave: (reason: string, confirmed: boolean) => void; error: string; done: string }) {
    const [reason, setReason] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const ok = reason.trim().length >= 10;
    return <Card className='space-y-3'>
        <TextArea id='ast-lifecycle-reason' label='Reason for the change (required)' rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} error={reason && !ok ? 'At least 10 characters.' : undefined} />
        <label className='flex items-start gap-2 text-sm text-slate-200'>
            <input type='checkbox' className='mt-1' checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            I understand this applies to every organization using Asset Management.
        </label>
        {error && <Alert tone='error'>{error}</Alert>}
        {done && <Alert tone='success'>{done}</Alert>}
        <Button className='w-full' busy={busy} disabled={!ok || !confirmed} onClick={() => onSave(reason.trim(), confirmed)}>Save new version</Button>
    </Card>;
}

function History({ meta }: { meta: Meta }) {
    if (!meta.loaded) return null;
    return <details className='rounded-xl border border-slate-800 p-3 text-sm text-slate-300'>
        <summary className='cursor-pointer'>Version {meta.version} · {meta.updatedAt ? new Date(meta.updatedAt).toLocaleString() : ''} {meta.updatedBy && `· ${meta.updatedBy}`}</summary>
        <ul className='mt-2 space-y-1'>{meta.history.map((h) => <li key={h.version} className='text-xs'>v{h.version} · {new Date(h.at).toLocaleString()} · {h.by} · {h.reason}</li>)}</ul>
    </details>;
}

export default function AstLifecycleAdmin({ canWrite, isSuper }: { canWrite: boolean; isSuper: boolean }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<Data>('/api/admin/assets/lifecycle'), []);
    const [tab, setTab] = useState<Tab>('statuses');
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load.'}</Alert>;
    return <div className='space-y-4'>
        <p className='text-sm text-slate-400'>Universal for all organizations. Statuses map each asset to an ISO 55001/55002 lifecycle phase and drive the Asset Lifecycle Dashboard. Asset lifecycle changes in organizations need a reason and a second approver.</p>
        <SubTabs<Tab> value={tab} onChange={setTab} tabs={[{ key: 'statuses', label: 'Lifecycle statuses' }, { key: 'principles', label: 'ISO 55000 principles' }, { key: 'valuation', label: 'Value attributes' }]} />
        {tab === 'statuses' && <StatusEditor key={'s' + data.meta.statuses.version} data={data} canWrite={canWrite} isSuper={isSuper} onSaved={reload} />}
        {tab === 'principles' && <PrincipleEditor key={'p' + data.meta.principles.version} data={data} canWrite={canWrite} isSuper={isSuper} onSaved={reload} />}
        {tab === 'valuation' && <ValuationEditor key={'v' + data.meta.valuation.version} data={data} canWrite={canWrite} onSaved={reload} />}
    </div>;
}

function useSaver(kind: Tab, onSaved: () => void) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [done, setDone] = useState('');
    const save = async (items: unknown, reason: string, confirmed: boolean) => {
        setBusy(true); setError(''); setDone('');
        try {
            const r = await callBackend<{ version: number }>('/api/admin/assets/lifecycle/save', { kind, items, reason, confirmed });
            setDone(`Saved as version ${r.version}.`);
            onSaved();
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save.'); } finally { setBusy(false); }
    };
    return { busy, error, done, save };
}

function Defaults({ kind, meta, isSuper, canWrite, onSaved }: { kind: 'statuses' | 'principles'; meta: Meta; isSuper: boolean; canWrite: boolean; onSaved: () => void }) {
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    if (!canWrite || (meta.loaded && !isSuper)) return null;
    const run = async () => {
        setBusy(true); setError('');
        try { await callBackend('/api/admin/assets/lifecycle/defaults', { kind, confirm }); setConfirm(''); onSaved(); }
        catch (err) { setError(err instanceof Error ? err.message : 'Could not load the defaults.'); } finally { setBusy(false); }
    };
    return <Card tone={meta.loaded ? undefined : 'danger'} className='space-y-2'>
        {meta.loaded ? <>
            <p className='text-sm text-slate-300'>Restore the MEMS default wording. Codes added since stay, disabled.</p>
            <Field id={'ast-restore-' + kind} label='Type RESTORE DEFAULTS to confirm' value={confirm} autoComplete='off' onChange={(e) => setConfirm(e.target.value)} />
            <Button variant='secondary' busy={busy} disabled={confirm !== 'RESTORE DEFAULTS'} onClick={run}><RotateCcw className='h-4 w-4' />Restore defaults</Button>
        </> : <>
            <p className='text-sm text-slate-300'>Not loaded into the database yet. Organizations see the MEMS defaults until you load them.</p>
            <Button busy={busy} onClick={run}>Load MEMS defaults</Button>
        </>}
        {error && <Alert tone='error'>{error}</Alert>}
    </Card>;
}

function StatusEditor({ data, canWrite, isSuper, onSaved }: { data: Data; canWrite: boolean; isSuper: boolean; onSaved: () => void }) {
    const [items, setItems] = useState<Status[]>(data.statuses);
    const [filter, setFilter] = useState('');
    const saver = useSaver('statuses', onSaved);
    const ro = !canWrite || !data.meta.statuses.loaded;
    const set = (i: number, patch: Partial<Status>) => setItems((old) => old.map((x, j) => (i === j ? { ...x, ...patch } : x)));
    const codeOptions = (self: string) => items.filter((x) => x.code !== self).map((x) => opt(x.code, `${x.label} (${x.code})`));
    const add = () => {
        const code = nextCode('ALS-', items.map((x) => x.code));
        setItems((old) => [...old, { code, label: '', phase: 'operate', description: '', color: '#64748B', active: true, inAssetBase: true, systemOnly: false, registerDefaults: [], allowedNext: [], iso: '', sort: (old.length + 1) * 10 }]);
        setFilter(code);
    };
    return <div className='space-y-3'>
        <Defaults kind='statuses' meta={data.meta.statuses} isSuper={isSuper} canWrite={canWrite} onSaved={onSaved} />
        <Field id='ast-status-filter' label='Find a status' type='search' value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className='max-h-[60dvh] space-y-2 overflow-y-auto overscroll-contain pr-1'>
            {items.map((x, i) => ({ x, i })).filter(({ x }) => !filter || `${x.code} ${x.label} ${x.phase}`.toLowerCase().includes(filter.toLowerCase())).map(({ x, i }) => <Card key={x.code} className='space-y-3'>
                <div className='flex items-center justify-between gap-2'>
                    <span className='flex items-center gap-2 font-mono text-xs text-emerald-300'><input aria-label={'Colour for ' + x.code} type='color' value={x.color} disabled={ro} onChange={(e) => set(i, { color: e.target.value })} className='h-8 w-9 rounded' />{x.code}</span>
                    <div className='flex items-center gap-2'>{x.systemOnly && <Badge>System only</Badge>}
                        <label className='flex items-center gap-2 text-xs text-slate-300'><input type='checkbox' checked={x.active} disabled={ro} onChange={(e) => set(i, { active: e.target.checked })} />Enabled</label></div>
                </div>
                <Field id={'ast-st-label-' + i} label='Name' maxLength={60} value={x.label} disabled={ro} onChange={(e) => set(i, { label: e.target.value })} />
                <SelectField id={'ast-st-phase-' + i} label='ISO lifecycle phase' value={x.phase} disabled={ro} onChange={(e) => set(i, { phase: e.target.value })}>
                    {data.phases.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}
                </SelectField>
                <TextArea id={'ast-st-desc-' + i} label='Meaning' rows={2} maxLength={300} value={x.description} disabled={ro} onChange={(e) => set(i, { description: e.target.value })} />
                <Field id={'ast-st-iso-' + i} label='ISO reference' maxLength={120} value={x.iso} disabled={ro} onChange={(e) => set(i, { iso: e.target.value })} />
                <MultiSelectField label='Can move to' options={codeOptions(x.code)} value={x.allowedNext} disabled={ro} onChange={(v) => set(i, { allowedNext: v })} hint='Statuses an organization may request from this one.' />
                <MultiSelectField label='Default for register status' options={data.registerStatuses.map((r) => opt(r, REGISTER_LABEL[r] ?? r))} value={x.registerDefaults} disabled={ro} onChange={(v) => set(i, { registerDefaults: v })} hint='Used when an approved asset has no approved lifecycle status yet.' />
                <div className='flex flex-wrap gap-4 text-sm text-slate-200'>
                    <label className='flex items-center gap-2'><input type='checkbox' checked={x.inAssetBase} disabled={ro} onChange={(e) => set(i, { inAssetBase: e.target.checked })} />Counts in asset base</label>
                    <label className='flex items-center gap-2'><input type='checkbox' checked={x.systemOnly} disabled={ro} onChange={(e) => set(i, { systemOnly: e.target.checked })} />Set by system only</label>
                </div>
                <Field id={'ast-st-sort-' + i} label='Order' type='number' inputMode='numeric' value={String(x.sort)} disabled={ro} onChange={(e) => set(i, { sort: Number(e.target.value) || 0 })} />
            </Card>)}
        </div>
        {!ro && <Button variant='secondary' onClick={add}><Plus className='h-4 w-4' />Add status</Button>}
        {!ro && <SaveBar busy={saver.busy} error={saver.error} done={saver.done} onSave={(reason, confirmed) => saver.save(items, reason, confirmed)} />}
        <History meta={data.meta.statuses} />
    </div>;
}

function PrincipleEditor({ data, canWrite, isSuper, onSaved }: { data: Data; canWrite: boolean; isSuper: boolean; onSaved: () => void }) {
    const [items, setItems] = useState<Principle[]>(data.principles);
    const saver = useSaver('principles', onSaved);
    const ro = !canWrite || !data.meta.principles.loaded;
    const set = (i: number, patch: Partial<Principle>) => setItems((old) => old.map((x, j) => (i === j ? { ...x, ...patch } : x)));
    return <div className='space-y-3'>
        <Defaults kind='principles' meta={data.meta.principles} isSuper={isSuper} canWrite={canWrite} onSaved={onSaved} />
        <div className='max-h-[60dvh] space-y-2 overflow-y-auto overscroll-contain pr-1'>
            {items.map((x, i) => <Card key={x.code} className='space-y-3'>
                <div className='flex items-center justify-between gap-2'><span className='font-mono text-xs text-emerald-300'>{x.code}</span>
                    <label className='flex items-center gap-2 text-xs text-slate-300'><input type='checkbox' checked={x.active} disabled={ro} onChange={(e) => set(i, { active: e.target.checked })} />Enabled</label></div>
                <Field id={'ast-pr-group-' + i} label='Group' maxLength={60} value={x.group} disabled={ro} onChange={(e) => set(i, { group: e.target.value })} />
                <Field id={'ast-pr-label-' + i} label='Principle' maxLength={80} value={x.label} disabled={ro} onChange={(e) => set(i, { label: e.target.value })} />
                <TextArea id={'ast-pr-desc-' + i} label='Description' rows={3} maxLength={400} value={x.description} disabled={ro} onChange={(e) => set(i, { description: e.target.value })} />
                <Field id={'ast-pr-iso-' + i} label='Standard and clause' maxLength={120} value={x.iso} disabled={ro} onChange={(e) => set(i, { iso: e.target.value })} />
            </Card>)}
        </div>
        {!ro && <Button variant='secondary' onClick={() => setItems((old) => [...old, { code: nextCode('AMP-', old.map((x) => x.code)), label: '', group: 'Related standards', description: '', iso: '', active: true, sort: (old.length + 1) * 10 }])}><Plus className='h-4 w-4' />Add principle</Button>}
        {!ro && <SaveBar busy={saver.busy} error={saver.error} done={saver.done} onSave={(reason, confirmed) => saver.save(items, reason, confirmed)} />}
        <History meta={data.meta.principles} />
    </div>;
}

function ValuationEditor({ data, canWrite, onSaved }: { data: Data; canWrite: boolean; onSaved: () => void }) {
    const [value, setValue] = useState<string[]>([...data.valuation.value, '', '', ''].slice(0, 3));
    const [currency, setCurrency] = useState<string[]>(data.valuation.currency);
    const saver = useSaver('valuation', onSaved);
    useEffect(() => { setValue([...data.valuation.value, '', '', ''].slice(0, 3)); setCurrency(data.valuation.currency); }, [data]);
    if (!data.catalogLoaded) return <Card tone='danger'><p className='text-sm text-slate-300'>Load the asset catalog first. The value attributes are chosen from it.</p></Card>;
    const name = (code: string) => data.candidates.value.concat(data.candidates.currency).find((c) => c.code === code)?.name ?? code;
    return <div className='space-y-3'>
        <Card className='space-y-2'>
            <p className='text-sm text-slate-300'>The dashboard reads each asset's recorded value from these catalog attributes, in priority order, and its currency from the currency attributes (else the organization currency).</p>
            <p className='text-xs text-slate-400'>{data.valuation.configured ? 'Confirmed by MEMS admin.' : `Not confirmed. Detected automatically: ${data.valuation.detected.value.map(name).join(', ') || 'none'}.`}</p>
        </Card>
        <Card className='space-y-3'>
            {[0, 1, 2].map((i) => <SelectField key={i} id={'ast-val-' + i} label={`Value attribute, priority ${i + 1}${i ? ' (optional)' : ''}`} value={value[i]} disabled={!canWrite}
                onChange={(e) => setValue((old) => old.map((v, j) => (j === i ? e.target.value : v)))}>
                <option value=''>{i ? 'None' : 'Choose…'}</option>
                {data.candidates.value.map((c) => <option key={c.code} value={c.code}>{c.name} · {c.code}{c.domain ? ` · ${c.domain}` : ''}</option>)}
            </SelectField>)}
            <MultiSelectField label='Currency attributes' options={data.candidates.currency.map((c) => opt(c.code, `${c.name} · ${c.code}`))} value={currency} disabled={!canWrite} onChange={setCurrency} />
        </Card>
        {canWrite && <SaveBar busy={saver.busy} error={saver.error} done={saver.done} onSave={(reason, confirmed) => saver.save({ value: value.filter(Boolean), currency }, reason, confirmed)} />}
        <History meta={data.meta.valuation} />
    </div>;
}
