import {MAINTENANCE_PROGRAM_V2} from '../shared/maintenanceProgramClassification';
import { useEffect, useMemo, useState } from 'react';
import { CircleCheck, CirclePause, ClipboardList, Hammer, Minus, Package, Plus, Search, TriangleAlert, Trash2, Wrench } from 'lucide-react';
import { Alert, Field, TextArea } from '../components/ui';
import { Button, Card, Spinner, useLoad } from '../admin/kit';
import { workspaceNavigate as navigate } from '../lib/route';
import { callBackend } from '../lib/backend';
import { ChoicePicker, GroupPicker, type MntSetup } from './mntShared';
import MntSelect from './MntSelect';

type Data = Record<string, any>;
type Outcome = 'completed' | 'all_well' | 'issue_observed' | 'partial';
type SpareHit = { materialId: string; materialNumber: string; name: string; warehouseId: string; warehouseName: string; uom: string; available: number | null };
type SpareLine = SpareHit & { qty: string };

const OUTCOMES: Record<Outcome, { label: string; hint: string; Icon: typeof CircleCheck; tone: string }> = {
    completed: { label: 'Executed successfully', hint: 'All steps done as required.', Icon: CircleCheck, tone: 'border-emerald-600 bg-emerald-600/10 text-emerald-700' },
    all_well: { label: 'All is well', hint: 'Checked: nothing needs attention.', Icon: CircleCheck, tone: 'border-emerald-600 bg-emerald-600/10 text-emerald-700' },
    issue_observed: { label: 'Issue observed', hint: 'A work request is raised now.', Icon: TriangleAlert, tone: 'border-amber-500 bg-amber-500/10 text-amber-700' },
    partial: { label: 'Stopped before completion', hint: 'Safely stopped; outstanding work remains.', Icon: CirclePause, tone: 'border-red-500 bg-red-500/10 text-red-700' },
};
/** CHECK → all is well / issue observed; EXECUTE → executed successfully. Stopping early is the exception for both. */
export function pmOutcomesFor(mode: string): Outcome[] {
    if (mode === 'check') return ['all_well', 'issue_observed'];
    if (mode === 'execute') return ['completed'];
    return ['completed', 'issue_observed'];
}

/**
 * PM task feedback. The routine PM records only its outcome and actual time. An issue observed on a check raises a work
 * request immediately (its confirmation creates a sub-order of this PM order). A break-in job done on the spot is booked
 * immediately as an executed sub-order with its failure classification, people and extra resources, including spares.
 */
export default function MntPmFeedback({ task, execution, wo, occurrence, people, currentUserId, currentUserName, onSubmit }: { task: Data; execution: Data; wo: Data; occurrence: Data; people: Data[]; currentUserId: string; currentUserName: string; onSubmit: (body: Data) => void }) {
    const setup = useLoad(() => callBackend<MntSetup>('/api/org/mnt/setup', {}), []);
    const lists = setup.data?.lists;
    const mode = String(occurrence?.pmActivityMode || task.pmActivityMode || '');
    const timed = Number(execution.pmTiming?.actualMinutes) > 0;
    const options = pmOutcomesFor(mode);
    const [outcome, setOutcome] = useState<Outcome | ''>('');
    const [remarks, setRemarks] = useState('');
    const [minutes, setMinutes] = useState('');
    const [followUp, setFollowUp] = useState(''), [stopped, setStopped] = useState(false);
    const [issue, setIssue] = useState({ title: '', description: '', sourceCode: '', impactCodes: [] as string[],maintenanceCategoryCode:'',maintenanceSubcategoryCode:'' });
    const [breakIn, setBreakIn] = useState(false);
    const [bi, setBi] = useState<BreakInState>(() => emptyBreakIn(currentUserId, timed ? String(execution.pmTiming.actualMinutes) : ''));
    const [services, setServices] = useState<Data[]>((task.services || []).map((s: Data) => ({ id: s.id, accepted: false })));
    const [tried, setTried] = useState(false);
    const [reports, setReports] = useState<Data>(wo.serviceReports?.[task.id] || {}), [uploading, setUploading] = useState(false), [uploadError, setUploadError] = useState('');
    const upload = async (serviceId: string, file: File) => {
        setUploading(true); setUploadError('');
        try {
            if (file.size > 1500000) throw Error('PDF report must be at most 1.5 MB.');
            const data = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = reject; r.readAsDataURL(file); });
            await callBackend('/api/org/mnt/operations', { code: wo.code, action: 'upload_service_report', taskId: task.id, serviceId, data, filename: file.name });
            setReports((old: Data) => ({ ...old, [serviceId]: { filename: file.name } }));
        } catch (e) { setUploadError(e instanceof Error ? e.message : 'Upload failed'); } finally { setUploading(false); }
    };
    useEffect(() => {
        // Default the source of a PM finding to a preventive-maintenance source when the organization has one.
        if (!lists || issue.sourceCode) return;
        const pm = lists.sources.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))).find((i) => /preventive|\bpm\b|inspection|check/i.test(i.label + ' ' + i.group));
        if (pm) setIssue((v) => ({ ...v, sourceCode: pm.code }));
    }, [lists, issue.sourceCode]);
    const team = useMemo(() => {
        const out = new Map<string, string>([[currentUserId, currentUserName || 'Me']]);
        for (const p of people || []) if (p?.id) out.set(p.id, p.name || p.id);
        return [...out.entries()].map(([id, name]) => ({ id, name }));
    }, [people, currentUserId, currentUserName]);

    const problems: string[] = [];
    if (!outcome) problems.push('Choose the outcome.');
    if (!timed && !(Number.isInteger(Number(minutes)) && Number(minutes) > 0)) problems.push('Enter the actual time in whole minutes.');
    if (outcome === 'partial' && (!stopped || followUp.trim().length < 10)) problems.push('Confirm work stopped safely and describe the outstanding work (10+ characters).');
    if (outcome === 'issue_observed') {
        if(!issue.maintenanceCategoryCode||!issue.maintenanceSubcategoryCode)problems.push('Choose maintenance category and subcategory for the finding.');
        if (issue.title.trim().length < 3) problems.push('Give the observed issue a title.');
        if (issue.description.trim().length < 10) problems.push('Describe the observed issue (10+ characters).');
        if (!issue.sourceCode) problems.push('Choose the source of the finding.');
        if (!issue.impactCodes.length) problems.push('Choose at least one impact.');
    }
    if (breakIn) problems.push(...breakInProblems(bi, currentUserId));
    for (const [i, s] of (task.services || []).entries()) {
        if (!services[i]?.accepted || ['provider', 'scopeDelivered', 'results', 'acceptance', 'outstandingIssues', 'completedAt'].some((k) => !String(services[i]?.[k] || '').trim())) problems.push('Complete the service feedback for ' + s.description + '.');
        if (!reports[s.id]) problems.push('Attach the service report for ' + s.description + '.');
    }

    const submit = () => {
        setTried(true);
        if (problems.length) return;
        onSubmit({
            feedback: {
                closureFieldsVersion: 2, pmOutcome: outcome, remarks: remarks.trim(), ...(timed ? {} : { durationMinutes: Number(minutes) }),
                ...(outcome === 'partial' ? { followUp: followUp.trim(), pmStopConfirmed: stopped } : {}),
                ...(outcome === 'issue_observed' ? { issue: { ...issue, classificationVersion:2,title: issue.title.trim(), description: issue.description.trim() } } : {}),
                ...(breakIn ? { breakIn: breakInPayload(bi) } : {}),
                services: services.map((s) => ({ ...s, completedAt: s.completedAt ? new Date(s.completedAt).toISOString() : '' })),
            },
        });
    };

    if (setup.loading && !lists) return <Spinner />;
    if (!lists) return <Alert tone="error">{setup.error || 'Maintenance lists are unavailable.'}</Alert>;
    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-line bg-panel px-2 py-1 text-xs font-semibold">{mode ? mode.toUpperCase() : 'UNCLASSIFIED'}</span>
                <span className="text-xs text-soft">{timed ? `Actual time ${execution.pmTiming.actualMinutes} min (from End task)` : 'Actual time not yet confirmed'}</span>
            </div>
            <fieldset className="space-y-2">
                <legend className="mb-1 text-sm font-semibold text-ink">Outcome *</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                    {[...options, 'partial' as Outcome].map((k) => {
                        const o = OUTCOMES[k], on = outcome === k, secondary = k === 'partial';
                        return (
                            <button key={k} type="button" aria-pressed={on} onClick={() => setOutcome(k)}
                                className={'flex min-h-14 items-start gap-3 rounded-2xl border p-3 text-left ' + (on ? o.tone : 'border-line bg-panel text-ink') + (secondary && !on ? ' opacity-80' : '')}>
                                <o.Icon size={22} aria-hidden className="mt-0.5 shrink-0" />
                                <span className="min-w-0"><span className="block font-semibold">{o.label}</span><span className="block text-xs text-soft">{o.hint}</span></span>
                            </button>
                        );
                    })}
                </div>
            </fieldset>
            {!timed && <Field label="Actual time taken (minutes) *" type="number" min={1} step={1} inputMode="numeric" value={minutes} error={tried && !(Number(minutes) > 0) ? 'Required' : undefined} onChange={(e) => setMinutes(e.target.value)} />}
            <TextArea label={outcome === 'issue_observed' ? 'Check readings and remarks (optional)' : 'Readings and remarks (optional)'} rows={2} maxLength={1000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            {outcome === 'partial' && (
                <section className="space-y-2 rounded-2xl border border-red-500/40 bg-red-500/5 p-3">
                    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={stopped} onChange={(e) => setStopped(e.target.checked)} />Physical work has stopped safely</label>
                    <TextArea label="Outstanding work and reason *" rows={3} maxLength={1000} value={followUp} error={tried && followUp.trim().length < 10 ? 'At least 10 characters' : undefined} onChange={(e) => setFollowUp(e.target.value)} />
                    <p className="text-xs text-soft">No full PM credit is given for partial execution.</p>
                </section>
            )}
            {outcome === 'issue_observed' && (
                <section className="space-y-3 rounded-2xl border border-amber-500/50 bg-amber-500/5 p-3">
                    <h3 className="flex items-center gap-2 text-sm font-semibold"><ClipboardList size={18} aria-hidden />Work request for the observed issue</h3>
                    <p className="text-xs text-soft">Raised as soon as you submit, on {wo.unitCode || wo.unitName} {wo.assemblyName ? '· ' + wo.assemblyName : ''}. When the reviewer confirms it, a sub-order of {wo.code} is created automatically.</p>
                    <div className="grid gap-2 sm:grid-cols-2">{MAINTENANCE_PROGRAM_V2.filter(g=>g.code!=='MT02').map(g=><button type="button" key={g.code} aria-pressed={issue.maintenanceCategoryCode===g.code} className={'min-h-12 rounded-xl border p-3 text-left '+(issue.maintenanceCategoryCode===g.code?'border-brand bg-brand/10':'border-line bg-panel')} onClick={()=>setIssue(v=>({...v,maintenanceCategoryCode:g.code,maintenanceSubcategoryCode:''}))}>{g.name}</button>)}</div>
                    {issue.maintenanceCategoryCode&&<div className="grid gap-2 sm:grid-cols-2">{MAINTENANCE_PROGRAM_V2.find(g=>g.code===issue.maintenanceCategoryCode)?.subcategories.map(s=><button type="button" key={s.code} aria-pressed={issue.maintenanceSubcategoryCode===s.code} className={'min-h-12 rounded-xl border p-3 text-left '+(issue.maintenanceSubcategoryCode===s.code?'border-brand bg-brand/10':'border-line bg-panel')} onClick={()=>setIssue(v=>({...v,maintenanceSubcategoryCode:s.code}))}>{s.name}</button>)}</div>}
                    <Field label="Issue title *" maxLength={120} value={issue.title} error={tried && issue.title.trim().length < 3 ? 'At least 3 characters' : undefined} onChange={(e) => setIssue({ ...issue, title: e.target.value })} />
                    <TextArea label="What did you observe? *" rows={3} maxLength={2000} value={issue.description} error={tried && issue.description.trim().length < 10 ? 'At least 10 characters' : undefined} onChange={(e) => setIssue({ ...issue, description: e.target.value })} />
                    <div><p className="mb-1 text-sm font-semibold">Source of the finding *</p><GroupPicker title="Select the source" groups={lists.sources} selected={issue.sourceCode ? [issue.sourceCode] : []} onToggle={(c) => setIssue({ ...issue, sourceCode: c === issue.sourceCode ? '' : c })} /></div>
                    <ChoicePicker title="Impact" required multi max={5} groups={lists.impacts} selected={issue.impactCodes} onToggle={(c) => setIssue({ ...issue, impactCodes: issue.impactCodes.includes(c) ? issue.impactCodes.filter((x) => x !== c) : issue.impactCodes.length < 5 ? [...issue.impactCodes, c] : issue.impactCodes })} />
                </section>
            )}
            <section className={'space-y-3 rounded-2xl border p-3 ' + (breakIn ? 'border-brand bg-brand/5' : 'border-line bg-panel')}>
                <div className="flex items-start gap-3">
                    <Hammer size={20} aria-hidden className="mt-0.5 shrink-0 text-brand" />
                    <div className="min-w-0 flex-1"><h3 className="text-sm font-semibold">Break-in job done on the spot?</h3><p className="text-xs text-soft">An unplanned repair you already completed during this PM. It is booked immediately as a sub-order of {wo.code}.</p></div>
                </div>
                <div role="group" aria-label="Break-in job" className="grid grid-cols-2 gap-2">
                    <Button variant={breakIn ? 'secondary' : 'primary'} onClick={() => setBreakIn(false)}>No</Button>
                    <Button variant={breakIn ? 'primary' : 'secondary'} onClick={() => setBreakIn(true)}>Yes, book it</Button>
                </div>
                {breakIn && <BreakInFields value={bi} onChange={setBi} lists={lists} team={team} tried={tried} />}
            </section>
            {(task.services || []).map((s: Data, i: number) => (
                <fieldset key={s.id} className="space-y-2 rounded-2xl border border-line p-3">
                    <legend className="px-1 text-sm font-semibold"><Wrench size={14} aria-hidden className="mr-1 inline" />Service execution: {s.description}</legend>
                    {([['provider', 'Service provider'], ['scopeDelivered', 'Actual scope delivered'], ['results', 'Technical results'], ['acceptance', 'Acceptance findings'], ['outstandingIssues', 'Outstanding service issues']] as const).map(([k, label]) => (
                        <Field key={k} label={label} value={services[i]?.[k] || ''} onChange={(e) => setServices((v) => v.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
                    ))}
                    <Field label="Service completed on" type="datetime-local" value={services[i]?.completedAt || ''} onChange={(e) => setServices((v) => v.map((x, j) => (j === i ? { ...x, completedAt: e.target.value } : x)))} />
                    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={!!services[i]?.accepted} onChange={(e) => setServices((v) => v.map((x, j) => (j === i ? { ...x, accepted: e.target.checked } : x)))} />Service delivered and technically accepted</label>
                    <label className="block text-sm font-semibold">Service report (PDF) *<input className="mt-1 block w-full text-sm" type="file" accept="application/pdf,.pdf" disabled={uploading} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(s.id, f); }} /></label>
                    {reports[s.id] && <p className="text-sm text-brand">{reports[s.id].filename} · attached</p>}
                    {uploadError && <Alert tone="error">{uploadError}</Alert>}
                </fieldset>
            ))}
            {tried && problems.length > 0 && <Alert tone="error">{problems.join(' ')}</Alert>}
            <Button className="min-h-12 w-full" disabled={uploading} onClick={submit}>{outcome === 'issue_observed' ? 'Submit and raise work request' : breakIn ? 'Submit and book break-in job' : 'Submit PM feedback'}</Button>
            <p className="text-xs text-soft">Closed by: {currentUserName || 'signed-in employee'} (recorded automatically).</p>
        </div>
    );
}

export type BreakInState = { title: string; workDone: string; failureModeCode: string; causeCode: string; solutionCodes: string[]; toolsNote: string; serviceNote: string; labour: Array<{ uid: string; minutes: string }>; spares: SpareLine[] };
export const emptyBreakIn = (me: string, minutes = ''): BreakInState => ({ title: '', workDone: '', failureModeCode: '', causeCode: '', solutionCodes: [], toolsNote: '', serviceNote: '', labour: [{ uid: me, minutes }], spares: [] });
/** Client checks mirroring the server rules for a break-in job. */
export function breakInProblems(v: BreakInState, me: string): string[] {
    const out: string[] = [];
    if (v.title.trim().length < 3) out.push('Give the break-in job a title.');
    if (v.workDone.trim().length < 10) out.push('Describe the break-in work done (10+ characters).');
    if (!v.failureModeCode || !v.causeCode || !v.solutionCodes.length) out.push('Classify the break-in job: failure mode, cause and solution types.');
    if (!v.labour.some((l) => l.uid === me)) out.push('Include your own break-in time.');
    if (v.labour.some((l) => !l.uid || !(Number.isInteger(Number(l.minutes)) && Number(l.minutes) >= 1 && Number(l.minutes) <= 1440))) out.push('Enter each person\'s break-in time in whole minutes.');
    if (new Set(v.labour.map((l) => l.uid)).size !== v.labour.length) out.push('A person is listed twice.');
    if (v.spares.some((s) => !(Number(s.qty) > 0) || (s.available !== null && Number(s.qty) > s.available))) out.push('Enter a quantity used for each spare, within the stock available.');
    return out;
}
export const breakInPayload = (v: BreakInState) => ({ done: true, title: v.title.trim(), workDone: v.workDone.trim(), failureModeCode: v.failureModeCode, causeCode: v.causeCode, solutionCodes: v.solutionCodes, toolsNote: v.toolsNote, serviceNote: v.serviceNote, labour: v.labour.map((l) => ({ uid: l.uid, minutes: Number(l.minutes) })), spares: v.spares.map((s) => ({ materialId: s.materialId, warehouseId: s.warehouseId, qty: Number(s.qty) })) });

/** Break-in job details: classification, people and time, spares used and other resources. */
export function BreakInFields({ value, onChange, lists, team, tried }: { value: BreakInState; onChange: (v: BreakInState) => void; lists: NonNullable<MntSetup['lists']>; team: Array<{ id: string; name: string }>; tried: boolean }) {
    return (
            <div className="space-y-3">
                <Field label="Break-in job title *" maxLength={150} value={value.title} error={tried && value.title.trim().length < 3 ? 'At least 3 characters' : undefined} onChange={(e) => onChange({ ...value, title: e.target.value })} />
                <TextArea label="What was done? *" rows={3} maxLength={2000} value={value.workDone} error={tried && value.workDone.trim().length < 10 ? 'At least 10 characters' : undefined} onChange={(e) => onChange({ ...value, workDone: e.target.value })} />
                <ChoicePicker title="Failure mode" required groups={lists.failureModes} selected={value.failureModeCode ? [value.failureModeCode] : []} onToggle={(v) => onChange({ ...value, failureModeCode: value.failureModeCode === v ? '' : v })} />
                <ChoicePicker title="Failure cause" required groups={lists.rootCauses} selected={value.causeCode ? [value.causeCode] : []} onToggle={(v) => onChange({ ...value, causeCode: value.causeCode === v ? '' : v })} />
                <ChoicePicker title="Solution types" required multi max={5} groups={lists.solutions} selected={value.solutionCodes} onToggle={(v) => onChange({ ...value, solutionCodes: value.solutionCodes.includes(v) ? value.solutionCodes.filter((x) => x !== v) : value.solutionCodes.length < 5 ? [...value.solutionCodes, v] : value.solutionCodes })} />
                <fieldset className="space-y-2 rounded-xl border border-line p-3">
                    <legend className="px-1 text-sm font-semibold">People and time *</legend>
                    {value.labour.map((l, i) => (
                        <div key={i} className="grid grid-cols-[1fr_6.5rem_auto] items-end gap-2">
                            <MntSelect label={i ? 'Person' : 'Person (you)'} value={l.uid} disabled={i === 0} onChange={(e) => onChange({ ...value, labour: value.labour.map((x, j) => (j === i ? { ...x, uid: e.target.value } : x)) })}>
                                <option value="">Choose</option>
                                {team.filter((p) => p.id === l.uid || !value.labour.some((x) => x.uid === p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                            </MntSelect>
                            <Field label="Minutes" type="number" min={1} max={1440} step={1} inputMode="numeric" value={l.minutes} onChange={(e) => onChange({ ...value, labour: value.labour.map((x, j) => (j === i ? { ...x, minutes: e.target.value } : x)) })} />
                            <button type="button" aria-label="Remove person" disabled={i === 0} onClick={() => onChange({ ...value, labour: value.labour.filter((_, j) => j !== i) })} className="mb-1 flex h-11 w-11 items-center justify-center rounded-lg border border-line disabled:opacity-30"><Minus size={18} /></button>
                        </div>
                    ))}
                    {value.labour.length < 20 && <Button variant="secondary" onClick={() => onChange({ ...value, labour: [...value.labour, { uid: '', minutes: value.labour[0]?.minutes || '' }] })}><Plus size={16} />Add person</Button>}
                </fieldset>
                <SparesUsed lines={value.spares} onChange={(spares) => onChange({ ...value, spares })} />
                <Field label="Tools or equipment used (optional)" maxLength={500} value={value.toolsNote} onChange={(e) => onChange({ ...value, toolsNote: e.target.value })} />
                <TextArea label="External service used (optional)" hint="Flagged for procurement reconciliation." rows={2} maxLength={1000} value={value.serviceNote} onChange={(e) => onChange({ ...value, serviceNote: e.target.value })} />
                <p className="text-xs text-soft">Spares used go to stores on an issue voucher in your name; you confirm actual usage after stores issues them. The actual cost is approved under the Chart of Authority before safety sign-off.</p>
            </div>
    );
}

/** Spares used on the break-in job, picked from warehouse stock (quantities are validated again on the server). */
function SparesUsed({ lines, onChange }: { lines: SpareLine[]; onChange: (v: SpareLine[]) => void }) {
    const warehouses = useLoad(() => callBackend<{ warehouses: Array<{ id: string; name: string }> }>('/api/org/mnt/warehouse-spares/search', { mode: 'warehouses' }), []);
    const [warehouse, setWarehouse] = useState(''), [q, setQ] = useState(''), [hits, setHits] = useState<SpareHit[]>([]), [searching, setSearching] = useState(false), [error, setError] = useState('');
    useEffect(() => {
        if (!warehouse || q.trim().length < 2) { setHits([]); return; }
        let alive = true;
        const t = window.setTimeout(async () => {
            setSearching(true); setError('');
            try { const r = await callBackend<{ items: SpareHit[] }>('/api/org/mnt/warehouse-spares/search', { warehouseId: warehouse, q: q.trim() }); if (alive) setHits(r.items || []); }
            catch (e) { if (alive) setError(e instanceof Error ? e.message : 'Search failed'); }
            finally { if (alive) setSearching(false); }
        }, 300);
        return () => { alive = false; window.clearTimeout(t); };
    }, [warehouse, q]);
    return (
        <fieldset className="space-y-2 rounded-xl border border-line p-3">
            <legend className="px-1 text-sm font-semibold"><Package size={14} aria-hidden className="mr-1 inline" />Spares used ({lines.length})</legend>
            {lines.map((l, i) => (
                <div key={l.materialId + l.warehouseId} className="grid grid-cols-[1fr_6rem_auto] items-end gap-2 rounded-lg border border-line bg-page p-2">
                    <div className="min-w-0 text-sm"><p className="truncate font-medium">{l.materialNumber} · {l.name}</p><p className="truncate text-xs text-soft">{l.warehouseName}{l.available !== null ? ` · ${l.available} ${l.uom} available` : ''}</p></div>
                    <Field label={'Qty ' + l.uom} type="number" min={0} step="any" inputMode="decimal" value={l.qty} error={l.available !== null && Number(l.qty) > l.available ? 'Above stock' : undefined} onChange={(e) => onChange(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                    <button type="button" aria-label={'Remove ' + l.materialNumber} onClick={() => onChange(lines.filter((_, j) => j !== i))} className="mb-1 flex h-11 w-11 items-center justify-center rounded-lg border border-line"><Trash2 size={18} /></button>
                </div>
            ))}
            {lines.length < 20 && (
                <div className="space-y-2">
                    <MntSelect label="Warehouse" value={warehouse} onChange={(e) => { setWarehouse(e.target.value); setHits([]); }}>
                        <option value="">Choose the warehouse</option>
                        {(warehouses.data?.warehouses || []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </MntSelect>
                    {warehouse && <Field label="Search material number or name" value={q} onChange={(e) => setQ(e.target.value)} hint={searching ? 'Searching…' : 'At least 2 characters'} />}
                    {error && <Alert tone="error">{error}</Alert>}
                    <ul className="max-h-60 space-y-1 overflow-y-auto overscroll-contain">
                        {hits.filter((h) => !lines.some((l) => l.materialId === h.materialId && l.warehouseId === h.warehouseId)).map((h) => (
                            <li key={h.materialId}>
                                <button type="button" disabled={h.available !== null && h.available <= 0} onClick={() => { onChange([...lines, { ...h, qty: '1' }]); setQ(''); setHits([]); }} className="flex min-h-12 w-full items-center gap-2 rounded-lg border border-line bg-panel p-2 text-left text-sm disabled:opacity-40">
                                    <Search size={16} aria-hidden className="shrink-0 text-soft" />
                                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{h.materialNumber} · {h.name}</span><span className="block text-xs text-soft">{h.available === null ? 'Stock not verified' : `${h.available} ${h.uom} available`}</span></span>
                                    <Plus size={16} aria-hidden />
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </fieldset>
    );
}

const stamp = (v: unknown) => (v && Number.isFinite(Date.parse(String(v))) ? new Date(String(v)).toLocaleString() : '');

/** Outcome of a PM task recorded with the CHECK / EXECUTE feedback, with links to its follow-ups. */
export function PmOutcomeSummary({ feedback }: { feedback: Data }) {
    const tone = feedback.pmOutcome === 'issue_observed' ? 'border-amber-500/50 bg-amber-500/5' : feedback.pmOutcome === 'partial' ? 'border-red-500/40 bg-red-500/5' : 'border-emerald-600/40 bg-emerald-600/5';
    return (
        <section className={'space-y-2 rounded-xl border p-3 ' + tone} aria-label="PM outcome">
            <p className="font-semibold">{feedback.pmOutcomeLabel || feedback.pmOutcome} <span className="text-xs font-normal text-soft">· {String(feedback.pmActivityMode || '').toUpperCase()} · {feedback.actualMinutes} min · {feedback.dateClosed}</span></p>
            {feedback.remarks && <p className="whitespace-pre-wrap text-sm">{feedback.remarks}</p>}
            {feedback.followUp && <p className="text-sm"><span className="font-semibold">Outstanding: </span>{feedback.followUp}</p>}
            {feedback.issue && <p className="text-sm"><span className="font-semibold">Observed: </span>{feedback.issue.title}</p>}
            <div className="flex flex-wrap gap-2">
                {feedback.workRequestCode && <Button variant="secondary" onClick={() => navigate('organization_admin/work_requests/' + feedback.workRequestCode)}><ClipboardList size={16} />Work request {feedback.workRequestCode}</Button>}
                {feedback.breakInSubOrder && <Button variant="secondary" onClick={() => navigate('organization_admin/work_orders/' + feedback.breakInSubOrder)}><Hammer size={16} />Break-in {feedback.breakInSubOrder}</Button>}
            </div>
        </section>
    );
}

/** Executed break-in sub-order: what was booked and each remaining control step. */
export function BreakInLifecycle({ wo, info, onConfirmUsage, onSubmitCost }: { wo: Data; info: Data; onConfirmUsage: () => void; onSubmitCost: () => void }) {
    const b = info.booking || {}, e: Data = Object.values(wo.taskExecution || {})[0] || {}, spares: Data[] = b.spares || [], cost = info.cost || {};
    const costText = cost.status === 'approved' ? `Approved by ${cost.approvedByName} · ${cost.currency} ${cost.amount}` : cost.status === 'pending' ? `${cost.requestId} · ${cost.currency} ${cost.amount} waiting for approval` : cost.status === 'not_required' ? 'No valued spares: not required' : cost.status === 'rejected' || cost.status === 'withdrawn' ? `${cost.requestId} ${cost.status}: resubmit` : `Not submitted${cost.error ? ': ' + cost.error : ''}`;
    const steps: Array<[string, boolean, string]> = [
        [`Booked from ${wo.parentWoCode}`, true, `${b.bookedByName || ''} · ${stamp(b.bookedAt)}`],
        ['Stores issue of the spares used', !spares.length || !!info.issue?.complete, !spares.length ? 'No spares used' : info.issue?.openVouchers?.length ? 'Voucher ' + info.issue.openVouchers.join(', ') + ' waiting for stores' : info.issue?.complete ? 'Issued' : 'Reserved'],
        ['Actual usage confirmed', !spares.length || !!e.consumptionProposal || e.reconciled === true, ''],
        ['Stores reconciliation', e.reconciled === true, ''],
        ['Cost approval (Chart of Authority)', ['approved', 'not_required'].includes(cost.status), costText],
        ['Safety sign-off', !!wo.safetySignoff?.at, wo.safetySignoff?.at ? stamp(wo.safetySignoff.at) : ''],
    ];
    return (
        <Card className="space-y-3">
            <div className="flex items-start gap-2"><Hammer size={20} aria-hidden className="mt-0.5 shrink-0 text-brand" /><div><h2 className="font-semibold">Executed break-in job</h2><p className="text-sm text-soft">Done on the spot during {wo.parentWoCode}{wo.sourceTaskTitle ? ' · ' + wo.sourceTaskTitle : ''}. Booked as executed work: no planning or window.</p></div></div>
            <ol className="space-y-1">
                {steps.map(([label, done, note]) => (
                    <li key={label} className="flex items-start gap-2 text-sm">
                        {done ? <CircleCheck size={18} aria-hidden className="mt-0.5 shrink-0 text-emerald-600" /> : <CirclePause size={18} aria-hidden className="mt-0.5 shrink-0 text-amber-600" />}
                        <span className="min-w-0"><span className={done ? '' : 'font-semibold'}>{label}</span>{note && <span className="block text-xs text-soft">{note}</span>}<span className="sr-only">{done ? ' — done' : ' — open'}</span></span>
                    </li>
                ))}
            </ol>
            <div className="grid gap-2 text-sm sm:grid-cols-2">
                <div className="rounded-xl border border-line p-2"><p className="text-xs text-soft">People</p>{(b.labour || []).map((l: Data) => <p key={l.uid}>{l.name} · {l.minutes} min</p>)}</div>
                <div className="rounded-xl border border-line p-2"><p className="text-xs text-soft">Spares used</p>{spares.length ? spares.map((x: Data) => <p key={x.id}>{x.materialNumber} · {x.description} · {x.qty} {x.uom}</p>) : <p>None</p>}{b.toolsNote && <p className="mt-1 text-xs text-soft">Tools: {b.toolsNote}</p>}{b.serviceNote && <p className="text-xs text-amber-600">External service: {b.serviceNote}</p>}</div>
            </div>
            <div className="flex flex-wrap gap-2">
                {info.canConfirmUsage && <Button onClick={onConfirmUsage}><Package size={16} />Confirm spares used</Button>}
                {info.canSubmitCost && <Button variant="secondary" onClick={onSubmitCost}>Submit cost for approval</Button>}
            </div>
        </Card>
    );
}
