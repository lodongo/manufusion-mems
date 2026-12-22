import MntSelect from './MntSelect';
import MntPmPaperPrint from './MntPmPaperPrint';
import { windowColumns } from './mntWindowColumns';
import MntWindowWorkspace from './MntWindowWorkspace';
import { useEffect, useRef, useState } from 'react';
import { CalendarClock, Printer, Plus, ArrowLeft, RefreshCw } from 'lucide-react';
import { Alert, Field } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Button, Card, Spinner, useLoad } from '../admin/kit';
import { workspaceNavigate as navigate } from '../lib/route';
import { MntCheck, MntDialog, MntField, MntRiskTable, mntApi, type MntData } from './MntWorkOrder';
import MntGateHint from './MntGateHint';


function RiskReport({ report, onClose }: { report: MntData; onClose: () => void }) {
    const w = report.window,
        snapshot = report.approvedSnapshot,
        approved = snapshot?.fingerprint === report.fingerprint;
    const equipment = approved ? snapshot.equipment : report.equipment,
        orders = approved ? snapshot.workOrders : report.workOrders;
    const lookup = (kind: string, code: string) => report.safetyCatalogue?.[kind]?.find((x: MntData) => x.code === code)?.label || code;
    return (
        <MntDialog title="Consolidated Maintenance Risk Assessment" onClose={onClose}>
            <div className="mb-4 flex gap-2 print:hidden">
                <Button onClick={() => window.print()}>
                    <Printer size={16} />
                    Print consolidated risk assessment
                </Button>
            </div>
            <article className="mnt-print-report space-y-5 bg-white p-3 text-slate-950">
                <header className="border-b-2 border-slate-800 pb-4">
                    <p className="text-xs font-bold uppercase tracking-widest">Manufusion MEMS · Maintenance Management</p>
                    <h1 className="mt-2 text-2xl font-bold">Consolidated Maintenance Risk Assessment</h1>
                    <p className="mt-2 text-sm">
                        {w.id} · Revision {w.revision} · {approved ? 'Approved snapshot' : 'Review copy — current approvals required'}
                    </p>
                </header>
                <section>
                    <h2 className="text-lg font-semibold">{w.title}</h2>
                    <p className="text-sm">
                        Production line: {w.lineName} · Site: {w.siteId}
                    </p>
                    <p className="text-sm">
                        {new Date(w.start).toLocaleString()} → {new Date(w.end).toLocaleString()}
                    </p>
                </section>
                <section className="space-y-4">
                    <h2 className="text-lg font-bold">A. Equipment-level safety and isolation</h2>
                    {equipment.map((e: MntData) => (
                        <section key={e.equipmentId} className="space-y-3 break-inside-avoid">
                            <h3 className="font-semibold">
                                {e.name} · {e.equipmentId}
                            </h3>
                            {!(e.storedEnergy.items || []).length && (
                                <p className="text-sm">
                                    Equipment assessment recorded with no stored-energy sources. Review equipment-specific controls and task
                                    isolation requirements below.
                                </p>
                            )}
                            {(e.storedEnergy.items || []).map((source: MntData, i: number) => (
                                <div key={i} className="space-y-2">
                                    <p className="font-semibold">
                                        Energy: {lookup('hazardousEnergy', source.energyCode)}
                                        {source.utilityCode ? ' · Utility ' + source.utilityCode : ''}
                                    </p>
                                    {source.notes && <p className="text-sm">{source.notes}</p>}
                                    {(source.hazards || []).map((hazard: MntData, j: number) => (
                                        <div key={j} className="text-sm">
                                            <p className="font-semibold">{lookup('hazards', hazard.code)}</p>
                                            {(hazard.impacts || []).map((impact: MntData, k: number) => (
                                                <div key={k} className="mb-2 grid gap-1 rounded border border-slate-300 p-2">
                                                    <p>Consequence: {lookup('impacts', impact.code)}</p>
                                                    <p>
                                                        Initial risk: {impact.initialRisk?.score ?? '—'} · {impact.initialRisk?.band || ''}
                                                    </p>
                                                    <p>
                                                        Controls:{' '}
                                                        {(impact.controls || [])
                                                            .map((c: string) => lookup('controlMeasures', c))
                                                            .join('; ')}
                                                    </p>
                                                    <p>
                                                        Residual risk: {impact.residualRisk?.score ?? '—'} ·{' '}
                                                        {impact.residualRisk?.band || ''}
                                                    </p>
                                                </div>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </section>
                    ))}
                </section>
                <section className="space-y-4">
                    <h2 className="text-lg font-bold">B. Selected maintenance task assessments</h2>
                    {orders.map((wo: MntData) => (
                        <section key={wo.code} className="space-y-4">
                            <h3 className="font-bold">
                                {wo.code} · {wo.title}
                            </h3>
                            {wo.assetTag && (
                                <p className="text-sm">
                                    Asset: {wo.assetTag} · {wo.unitName}
                                </p>
                            )}
                            {(wo.tasks || []).map((t: MntData) => (
                                <section key={t.id} className="space-y-2">
                                    <h4 className="font-semibold">{t.title || t.description}</h4>
                                    <p className="text-sm">
                                        Equipment: {t.equipmentId} · Assembly: {t.assemblyId}
                                    </p>
                                    <p className="text-sm">Isolation / LOTO: {t.isolation || 'See task permits and equipment controls'}</p>
                                    <p className="text-sm">Safety equipment: {t.safetyEquipment || 'See task controls'}</p>
                                    <MntRiskTable risks={t.risk || []} display={report.riskDisplay} />
                                </section>
                            ))}
                        </section>
                    ))}
                </section>
                <section className="space-y-2">
                    <h2 className="text-lg font-bold">C. Mandatory execution prerequisites</h2>
                    {(w.safetySteps || []).map((s: MntData) => (
                        <p key={s.id} className="text-sm">
                            {s.instruction} · {s.completedAt ? 'Verified ' + s.completedAt : 'Verify before physical work'}
                        </p>
                    ))}
                </section>
                <footer className="grid grid-cols-2 gap-4 border-t-2 border-slate-800 pt-3 text-sm">
                    {['engineering', 'safety'].map((g) => (
                        <div key={g}>
                            <p className="font-bold capitalize">{g} approval</p>
                            <p>{w[g]?.name || 'Pending'}</p>
                            <p>{w[g]?.at ? new Date(w[g].at).toLocaleString() : ''}</p>
                            <p>{w[g]?.note}</p>
                        </div>
                    ))}
                </footer>
            </article>
        </MntDialog>
    );
}

interface Blocker { text: string; label?: string; run?: () => void; more?: { label: string; run: () => void } }
/** Everything that keeps the save button inactive, each with what to do about it. */
function WhyInactive({ action, items }: { action: string; items: Blocker[] }) {
    return (
        <section role="status" aria-label={`Why ${action} is inactive`} className="space-y-3 rounded-xl border border-danger/50 bg-danger/10 p-3 text-sm">
            <p className="font-semibold text-ink">Why “{action}” is inactive</p>
            <ol className="space-y-3">
                {items.map((x, i) => (
                    <li key={i} className="space-y-2">
                        <p className="break-words text-ink">{i + 1}. {x.text}</p>
                        {(x.run || x.more) && <div className="grid gap-2 sm:grid-cols-2">
                            {x.run && <Button onClick={x.run}>{x.label}</Button>}
                            {x.more && <Button variant="secondary" onClick={x.more.run}>{x.more.label}</Button>}
                        </div>}
                    </li>
                ))}
            </ol>
        </section>
    );
}

function Gantt({ schedule, start, onMove }: { schedule: MntData; start: string; onMove?: (id: string, offset: number) => void }) {
    const scale = Math.max(1, Number(schedule.duration) || 1),
        groups = [...new Set((schedule.tasks || []).map((t: MntData) => t.woCode))] as string[];
    return (
        <div className="min-w-0 w-full rounded-xl border border-line">
            <div className="min-w-0">
                <div className="grid grid-cols-1 gap-1 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] border-b border-line bg-panel p-3 text-xs text-soft">
                    <p>Work order / task</p>
                    <div className="flex justify-between">
                        {Array.from({ length: 5 }, (_, i) => (
                            <span key={i}>{((scale * i) / 4).toFixed(1)} h</span>
                        ))}
                    </div>
                </div>
                {groups.map((wo) => (
                    <section key={wo}>
                        <h3 className="border-b border-line bg-brand/5 px-3 py-2 text-sm font-semibold">{wo}</h3>
                        {(schedule.tasks || [])
                            .filter((t: MntData) => t.woCode === wo)
                            .map((t: MntData) => (
                                <div key={t.id} className="grid grid-cols-1 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] items-center gap-2 border-b border-line px-3 py-3">
                                    <div>
                                        <p className="break-words text-sm font-medium">{t.description}</p>
                                        <p className="text-xs text-muted">
                                            {t.start.toFixed(1)}–{t.finish.toFixed(1)} h · Float {t.float.toFixed(1)} h
                                        </p>{onMove&&<Field label='Earliest start (h from window)' className='mt-1 w-24 max-w-full' key={t.id+':'+t.offset} type="number" min="0" step="0.25" defaultValue={t.offset} onBlur={e=>{const v=Number(e.target.value);if(Number.isFinite(v)&&v>=0&&v!==t.offset)onMove(t.id,v);}}/>}
                                    </div>
                                    <div
                                        className="relative h-9 rounded bg-panel"
                                        onDragOver={(e) => e.preventDefault()}
                                        onDrop={(e) => {
                                            e.preventDefault();
                                            const id = e.dataTransfer.getData('text/plain');
                                            if (id) {
                                                const rect = e.currentTarget.getBoundingClientRect();
                                                onMove?.(id, Math.max(0, Math.round(((e.clientX - rect.left) / rect.width) * scale * 4) / 4));
                                            }
                                        }}
                                    >
                                        <button
                                            draggable={!!onMove}
                                            onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)}
                                            title={`${t.description}: ${t.critical ? 'Critical path' : 'Parallel / float available'}. Drag to reschedule.`}
                                            className={`absolute top-0 h-11 min-w-0 cursor-grab truncate rounded px-1 text-left text-xs text-white text-onbrand ${t.critical ? 'bg-red-600' : 'bg-emerald-600'}`}
                                            style={{
                                                left: (100 * t.start) / scale + '%',
                                                width: (100 * t.hours) / scale + '%',
                                            }}
                                        >
                                            {t.hours} h
                                        </button>
                                    </div>
                                </div>
                            ))}
                    </section>
                ))}
            </div>
            <div className="flex flex-wrap justify-between gap-2 p-3 text-xs text-soft">
                <span>
                    <span className="mr-1 inline-block h-2 w-2 bg-red-600" />
                    Critical path <span className="ml-3 mr-1 inline-block h-2 w-2 bg-emerald-600" />
                    Parallel / float
                </span>
                <span>
                    Expected duration: {scale.toFixed(2)} h
                    {start ? ' · Finish ' + new Date(Date.parse(start) + scale * 3600000).toLocaleString() : ''}
                </span>
            </div>
        </div>
    );
}

interface Draft {
    windowId?: string;
    title: string;
    equipmentId: string;
    date: string;
    startTime: string;
    durationHours: number;
    workOrderIds: string[];
    reason: string;
    timeZone: string;
    manualOffsets?: Record<string,number>;
    capacityOverrideReason?: string;
    pmConfirmedState?:string;
    pmAvailabilityReason?:string;
}
const ZONE = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
const today = () => new Date().toISOString().slice(0, 10);

// Maintenance windows: one piece of equipment on one date (start date, start time, duration; the end follows). The
// planner fills a window with ready work orders of that equipment (readiness confirmed, cost approved). No separate
// approval. Before physical work starts, the isolation and permit prerequisites are verified by the people doing it.
export default function MntWindows({initialWindowId}:{initialWindowId?:string}={}) {
    const { data, error, loading, reload } = useLoad(() => mntApi({ action: 'workspace' }));
    const [draft, setDraft] = useState<Draft | null>(null),
        [selected, setSelected] = useState<MntData | null>(null),
        [preview, setPreview] = useState<MntData | null>(null),
        [previewError, setPreviewError] = useState(''),
        [slotNote, setSlotNote] = useState<{ tone: 'success' | 'warn'; text: string } | null>(null),
        [failure, setFailure] = useState(''),
        [busy, setBusy] = useState(false),
        [dialog, setDialog] = useState(''),
        [note, setNote] = useState(''),
        [closureForm,setClosureForm]=useState<MntData>({}),
        [report, setReport] = useState<MntData | null>(null);
    const [paperCode,setPaperCode]=useState('');
    const [weeklyId,setWeeklyId]=useState(''),[returnWeekly,setReturnWeekly]=useState('');
    const scheduleCode=initialWindowId?.startsWith('schedule-')?initialWindowId.slice(9):'';
    useEffect(()=>{
        if(!initialWindowId||!data)return;
        if([...(data.cmWeeklyWindows||[]),...(data.pmWeeklyWindows||[])].some(w=>w.id===initialWindowId)){
            if(!returnWeekly)setWeeklyId(initialWindowId);
        }else setSelected(data.windows.find((w:MntData)=>w.id===initialWindowId)||null);
        setDraft(null);setPaperCode('');
    },[initialWindowId,data,returnWeekly]);
    useEffect(()=>{setPaperCode('');},[selected?.id]);
    const request = useRef(0);
    const valid = !!draft && !!draft.equipmentId && !!draft.date && /^\d{2}:\d{2}$/.test(draft.startTime) && draft.durationHours >= 0.25 && draft.workOrderIds.length > 0;
    useEffect(() => {
        const seq = ++request.current;
        if (!draft || !valid) {
            setPreview(null);
            setPreviewError('');
            return;
        }
        const timer = setTimeout(async () => {
            try {
                const r = await mntApi({ action: 'preview_window', ...draft });
                if (seq === request.current) {
                    setPreview(r);
                    setPreviewError('');
                }
            } catch (e) {
                if (seq === request.current) {
                    setPreview(null);
                    setPreviewError(e instanceof Error ? e.message : 'The window is not valid.');
                }
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [draft, valid]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone="error">{error || 'Maintenance windows unavailable.'}</Alert>;
    const orders: MntData[] = data.orders,
        windows: MntData[] = data.windows;
    const weeklyPlans:MntData[]=[...(data.cmWeeklyWindows||[]),...(data.pmWeeklyWindows||[])],weekly=weeklyPlans.find(w=>w.id===weeklyId);
    // Execution windows created for a weekly PM window are shown inside that window, not in the general list.
    const weeklyChildren=new Map<string,string[]>();
    for(const plan of weeklyPlans){const ids=new Set<string>((plan.activities||[]).map((a:MntData)=>String(a.windowId||'')).filter(Boolean));const wos=new Set<string>(plan.workOrderIds||[]);for(const w of windows)if((plan.model!=='cm_weekly_planning'||(w.date>=plan.weekStart&&w.date<=plan.weekEnd))&&(w.workOrderIds||[]).some((id:string)=>wos.has(id)))ids.add(w.id);weeklyChildren.set(plan.id,[...ids].filter(id=>windows.some(w=>w.id===id)));}
    const inWeekly=new Set([...weeklyChildren.values()].flat()),standalone=windows.filter(w=>!inWeekly.has(w.id));
    const patch = (next: Partial<Draft>) => setDraft((old) => (old ? { ...old, ...(['equipmentId','date','startTime','durationHours','timeZone','workOrderIds','manualOffsets'].some(k=>k in next)?{pmConfirmedState:'',pmAvailabilityReason:'',capacityOverrideReason:''}:{}), ...next } : old));
    const available = (d: Draft) => orders.filter((o) => o.windowReady && (o.status === 'released' || (d.windowId && o.windowId === d.windowId && o.status === 'scheduled')));
    const equipmentOptions = (d: Draft) => {
        const seen = new Map<string, string>();
        for (const o of available(d)) if (o.unitId) seen.set(o.unitId, `${o.unitCode} · ${o.unitName}`);
        return [...seen.entries()];
    };
    const action = async (kind: string, body: MntData = {}) => {
        setBusy(true);
        setFailure('');
        try {
            const r = await mntApi({ action: kind, windowId: selected?.id, ...body });
            if (kind === 'window_report') setReport(r);
            else {
                reload();
                if (r.windowId) {
                    setDraft(null);
                    setSelected(null);
                    // Scheduled from the work order path: go back to it (next step: stores issue voucher).
                    if (kind === 'save_window' && scheduleCode && (body.workOrderIds as string[] | undefined)?.includes(scheduleCode)) navigate('organization_admin/work_orders/' + scheduleCode);
                } else if (selected) {
                    const fresh = await mntApi({ action: 'workspace' });
                    setSelected(fresh.windows.find((w: MntData) => w.id === selected.id) || null);
                }
            }
            setDialog('');
            setNote('');
            return true;
        } catch (e) {
            setFailure(e instanceof Error ? e.message : 'Unable to update the maintenance window.');
            return false;
        } finally {
            setBusy(false);
        }
    };
    async function adoptVerifiedTimes(){if(!draft)return;setBusy(true);setFailure('');try{const p=await mntApi({action:'pm_verified_window_proposal',equipmentId:draft.equipmentId,workOrderIds:draft.workOrderIds});patch({date:p.date,startTime:p.startTime,timeZone:p.timeZone,durationHours:p.durationHours,manualOffsets:p.manualOffsets});}catch(e){setFailure(e instanceof Error?e.message:'Verified PM slot unavailable');}finally{setBusy(false);}}
    // The earliest time the whole team is free, inside working hours and clear of leave and other scheduled work.
    const nextSlot = async () => {
        if (!draft) return;
        setBusy(true); setFailure(''); setSlotNote(null);
        try {
            const r = await mntApi({ action: 'window_next_slot', ...draft });
            if (!r.slot) setSlotNote({ tone: 'warn', text: `The team has no common free time in the ${r.searchedDays} days from ${draft.date}. Change the team on the work order, choose a later date, or ask the administrator to review working hours.` });
            else if (r.outsidePlan) setSlotNote({ tone: 'warn', text: `The team is next free on ${r.slot.date} at ${r.slot.startTime}, outside the dates confirmed on the work order. Open the work order, choose Return to planning and change the dates, or change the team.` });
            else {
                patch({ date: r.slot.date, startTime: r.slot.startTime, durationHours: r.slot.durationHours, manualOffsets: {} });
                setSlotNote({ tone: 'success', text: `Moved to ${r.slot.date} at ${r.slot.startTime}, the next time the team is free.` });
            }
        } catch (e) {
            setFailure(e instanceof Error ? e.message : 'No free time could be found.');
        } finally {
            setBusy(false);
        }
    };
    const edit = (w?: MntData) => {
        setSlotNote(null);
        setSelected(null);
        setFailure('');
        setPreviewError('');
        setDraft(
            w
                ? { windowId: w.id, title: w.title, equipmentId: w.equipmentId, date: w.date, startTime: w.startTime, durationHours: Number(w.durationHours) || 1, workOrderIds: w.workOrderIds || [], reason: '', timeZone: w.timeZone || ZONE,manualOffsets:w.manualOffsets||{},capacityOverrideReason:'' }
                : { title: '', equipmentId: '', date: today(), startTime: '07:00', durationHours: 8, workOrderIds: [], reason: '', timeZone: ZONE },
        );
    };
    const needed = Number(preview?.neededHours || 0);
    const editing = draft?.windowId ? windows.find((w) => w.id === draft.windowId) : undefined;
    // Adding ready work needs no reason; moving the time or taking work out of the window does.
    const needsReason = !!draft && !!editing && (draft.date !== editing.date || draft.startTime !== editing.startTime || draft.durationHours !== Number(editing.durationHours) || draft.timeZone !== (editing.timeZone || 'UTC') || (editing.workOrderIds || []).some((id: string) => !draft.workOrderIds.includes(id)) || !draft.workOrderIds.some((id) => !(editing.workOrderIds || []).includes(id)));
    const saveLabel = draft?.windowId ? 'Save changes' : 'Schedule window';
    const people: string[] = preview?.capacityBlockers || [];
    const clashes: string[] = (preview?.schedule?.conflicts || []).filter((x: string) => !people.includes(x) && !(people.length && /no continuous available team slot/.test(x)));
    const warningsOpen = !!preview?.capacityWarnings?.length && !draft?.capacityOverrideReason;
    const openOrder = (code = draft?.workOrderIds[0] || '') => () => navigate('organization_admin/work_orders/' + code);
    const allPm = !!draft && draft.workOrderIds.length > 0 && draft.workOrderIds.every((id) => orders.find((o) => o.code === id)?.source === 'preventive_maintenance');
    const blockers: Blocker[] = [];
    if (draft) {
        if (!draft.equipmentId) blockers.push({ text: 'Choose the equipment.' });
        else if (!draft.workOrderIds.length) blockers.push({ text: 'Tick at least one ready work order.' });
        if (!draft.date || !/^\d{2}:\d{2}$/.test(draft.startTime)) blockers.push({ text: 'Enter the date and start time.' });
        if (!(draft.durationHours >= 0.25)) blockers.push({ text: 'Enter a duration of at least 0.25 hours.' });
        if (previewError) {
            const code = /\bWO\d{8}(?:_\d+)?\b/.exec(previewError)?.[0];
            if (/outside the Work Order start\/end dates/.test(previewError)) blockers.push({ text: previewError.replace('Change and reconfirm the plan before scheduling.', 'Pick a time inside those dates, or open the work order and choose Return to planning to change them.'), label: 'Find the next free time', run: nextSlot, more: { label: 'Open the work order', run: openOrder(code) } });
            else if (/in the past/.test(previewError)) blockers.push({ text: previewError, ...(allPm ? {} : { label: 'Find the next free time', run: nextSlot }) });
            else blockers.push({ text: previewError, ...(code ? { more: { label: 'Open ' + code, run: openOrder(code) } } : {}) });
        }
        if (preview) {
            if (needed > draft.durationHours && needed <= 72) blockers.push({ text: `The work needs ${needed.toFixed(2)} h but the window is ${draft.durationHours} h.`, label: `Set duration to ${Math.ceil(needed * 4) / 4} h`, run: () => patch({ durationHours: Math.ceil(needed * 4) / 4 }) });
            else if (needed > 72) blockers.push({ text: `The work needs ${needed.toFixed(2)} h and a window holds 72 h at most. Untick a work order and schedule it in another window.` });
            const team = [...people, ...clashes.filter((x) => /team slot/.test(x))], other = clashes.filter((x) => !/team slot/.test(x));
            for (const text of other) blockers.push({ text });
            team.forEach((text, i) => blockers.push({ text: text.replace('no continuous available team slot in this window.', 'the allocated team is not free for long enough in this window.'), ...(i === team.length - 1 ? { ...(allPm ? {} : { label: 'Use the next free time', run: nextSlot }), more: { label: 'Change the team', run: openOrder(/\bWO\d{8}(?:_\d+)?\b/.exec(text)?.[0]) } } : {}) }));
            if (warningsOpen) blockers.push({ text: 'Read the capacity warnings and tick the acceptance box.' });
        }
        if (needsReason && draft.reason.trim().length < 10) blockers.push({ text: 'Give the reason for the change (at least 10 characters).' });
    }
    const checking = valid && !preview && !previewError;
    // Opened from a work order whose plan is confirmed: attach it to an open window of its equipment or create one.
    const scheduleOrder = scheduleCode ? orders.find((o) => o.code === scheduleCode && o.windowReady && o.status==='released') : undefined;
    const attachable = scheduleOrder ? windows.filter((w) => w.equipmentId === scheduleOrder.unitId && !['in_progress', 'completed', 'superseded', 'cancelled', 'rejected'].includes(String(w.status)) && Date.parse(w.start) > Date.now() && !(w.workOrderIds || []).includes(scheduleOrder.code)) : [];
    const attach = (w: MntData) => { edit(w); patch({ workOrderIds: [...(w.workOrderIds || []), scheduleCode] }); };
    const createFor = (o: MntData) => {
        const hours = Math.max(0.25, Math.ceil(((o.tasks || []).reduce((n: number, t: MntData) => n + (Number(t.hours) || 0), 0) || 8) * 4) / 4);
        const start = String(o.scheduledStart || ''), date = /^\d{4}-\d{2}-\d{2}$/.test(start) && start >= today() ? start : today();
        edit(); patch({ equipmentId: o.unitId, workOrderIds: [o.code], date, durationHours: Math.min(72, hours), title: `${o.unitCode || ''} ${o.code}`.trim() });
    };
    const dialogs = (
        <>
            {dialog.startsWith('window_close_')&&<MntDialog title="Window safety sign-off & closure" onClose={()=>setDialog('')}>
                <div className="space-y-3">
                    {dialog==='window_close_safety'&&<><div className="block text-sm"><MntSelect label="Incident / near-miss declaration" value={closureForm.declaration||''} onChange={e=>setClosureForm({...closureForm,declaration:e.target.value,noIncidentsConfirmed:false,clearanceConfirmed:false})}><option value="">Choose explicitly</option><option value="none">No incidents or near misses</option><option value="reported">All incidents / near misses reported and cleared</option></MntSelect></div>
                    {closureForm.declaration&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={closureForm.declaration==='none'?!!closureForm.noIncidentsConfirmed:!!closureForm.clearanceConfirmed} onChange={e=>setClosureForm({...closureForm,[closureForm.declaration==='none'?'noIncidentsConfirmed':'clearanceConfirmed']:e.target.checked})}/>I confirm the window incident declaration.</label>}</>}
                    <MntField label="Safety notes (optional)" value={closureForm.note} multiline onChange={v=>setClosureForm({...closureForm,note:v})}/>
                    <Button testOverride={!!data?.testModeOverride} busy={busy} onClick={()=>action(dialog,closureForm)}>Confirm</Button>
                    {failure&&<MntGateHint message={failure}/>}
                </div>
            </MntDialog>}
            {dialog && !dialog.startsWith('window_close_') && (
                <MntDialog title="Record safety verification" onClose={() => setDialog('')}>
                    <div className="space-y-4">
                        <MntField label="Evidence (what was checked, by whom)" value={note} multiline onChange={setNote} />
                        <Button testOverride={!!data?.testModeOverride} busy={busy} disabled={note.trim().length < 5} onClick={() => action('safety_prerequisite', { note, stepId: dialog.split(':')[1] })}>
                            Confirm
                        </Button>
                        {failure && <MntGateHint message={failure} />}
                    </div>
                </MntDialog>
            )}
            {report && <RiskReport report={report} onClose={() => setReport(null)} />}
        </>
    );
    const open = !draft ? weekly || selected : null;
    if (open) return (
        <>
            <MntWindowWorkspace
                key={(weekly ? 'weekly:' : 'window:') + open.id}
                kind={weekly ? 'weekly' : 'execution'}
                record={open}
                windows={windows}
                testModeOverride={!!data?.testModeOverride}
                failure={failure}
                onBack={() => { if (weekly) {setWeeklyId('');if(initialWindowId)navigate('organization_admin/maintenance_windows');} else { setSelected(null); if (returnWeekly) { setWeeklyId(returnWeekly); setReturnWeekly(''); } else if (initialWindowId) navigate('organization_admin/maintenance_windows'); } }}
                onChanged={async () => { reload(); if (selected) { const fresh = await mntApi({ action: 'workspace' }); setSelected(fresh.windows.find((w: MntData) => w.id === selected.id) || null); } }}
                onEditWindow={selected ? () => edit(selected) : undefined}
                onReport={selected ? () => action('window_report') : undefined}
                onSafety={(stepId) => setDialog('safety_prerequisite:' + stepId)}
                onCloseWindow={() => { setClosureForm({}); setDialog('window_close_safety'); }}
                onPaper={setPaperCode}
                onOpenWindow={(id) => { const child = windows.find((w) => w.id === id); if (child) { setReturnWeekly(weekly ? weekly.id : ''); setWeeklyId(''); setSelected(child); } }}
                executionWindows={weekly ? windows.filter((w) => (weeklyChildren.get(weekly.id) || []).includes(w.id)) : undefined}
                paper={selected && paperCode ? <MntPmPaperPrint key={selected.id + ':' + paperCode} code={paperCode} windowId={selected.id} onClose={() => setPaperCode('')} /> : null}
            />
            {dialogs}
        </>
    );
    return (
        <div className="space-y-4 text-ink">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <button className="mb-2 flex min-h-11 items-center gap-2 text-sm text-soft" onClick={() => navigate('organization_admin/mnt')}>
                        <ArrowLeft size={16} />
                        Maintenance workspace
                    </button>
                    <h1 className="flex items-center gap-2 text-2xl font-semibold">
                        <CalendarClock />
                        Maintenance windows
                    </h1>
                    <p className="mt-1 text-sm text-soft">One piece of equipment, one date: start time and duration. Fill it with ready work orders.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" aria-label="Refresh windows" onClick={reload}>
                        <RefreshCw size={16} />
                    </Button>
                    <Button testOverride={!!data?.testModeOverride} onClick={() => edit()}>
                        <Plus size={16} />
                        New window
                    </Button>
                </div>
            </div>
            {failure && !draft && <MntGateHint message={failure} />}
            {scheduleCode && !draft && !selected && (
                <Card className="space-y-3" aria-label="Schedule the work order">
                    <h2 className="font-semibold">Schedule {scheduleCode}</h2>
                    {!scheduleOrder ? <Alert tone="info">{scheduleCode} is not ready to schedule: the planner confirms readiness first, or it is already in a window.</Alert> : <>
                        <p className="text-sm text-soft">{scheduleOrder.title} · {scheduleOrder.unitCode} {scheduleOrder.unitName}. Plan confirmed: attach it to an open window of this equipment or create a new one. The window save re-checks people, leave and working hours, equipment overlap, capacity and safety.</p>
                        {attachable.length > 0 && <div className="space-y-2">
                            <p className="text-sm font-medium">Attach to an open window</p>
                            {attachable.map((w) => (
                                <button key={w.id} type="button" onClick={() => attach(w)} className="flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border border-line p-3 text-left active:bg-page">
                                    <span className="min-w-0"><span className="block font-semibold">{w.title || w.id}</span><span className="block text-xs text-soft">{new Date(w.start).toLocaleString()} → {new Date(w.end).toLocaleTimeString()} · {(w.workOrderIds || []).length} order(s) · {String(w.status).replaceAll('_', ' ')}</span></span>
                                    <span className="shrink-0 text-sm font-medium text-brand">Attach</span>
                                </button>
                            ))}
                        </div>}
                        {!attachable.length && <p className="text-sm text-soft">No open future window exists for this equipment.</p>}
                        <Button testOverride={!!data?.testModeOverride} onClick={() => createFor(scheduleOrder)}><Plus size={16} />Create a new window</Button>
                    </>}
                    <Button variant="secondary" onClick={() => navigate('organization_admin/work_orders/' + scheduleCode)}>Back to {scheduleCode}</Button>
                </Card>
            )}
            {draft ? (
                <Card className="space-y-4">
                    <h2 className="font-semibold">{draft.windowId ? 'Change maintenance window' : 'New maintenance window'}</h2>
                    <div className="block text-sm text-soft"><MntSelect label="Equipment" value={draft.equipmentId} disabled={!!draft.windowId} onChange={(e) => patch({ equipmentId: e.target.value, workOrderIds: [] })}>
                            <option value="">Choose the equipment…</option>
                            {equipmentOptions(draft).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                            {draft.windowId && !equipmentOptions(draft).some(([id]) => id === draft.equipmentId) && <option value={draft.equipmentId}>{draft.equipmentId}</option>}
                        </MntSelect></div>
                    {!equipmentOptions(draft).length && <Alert tone="info">No work order is ready yet. Confirm readiness on a work order (Plan: spares, services, people, dates, risk review and cost approval) first.</Alert>}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:grid-cols-3">
                        <MntField label="Date *" type="date" value={draft.date} onChange={(v) => patch({ date: v })} />
                        <MntField label="Start time *" type="time" value={draft.startTime} onChange={(v) => patch({ startTime: v })} />
                        <MntField label="Duration (hours) *" type="number" value={draft.durationHours} onChange={(v) => patch({ durationHours: Number(v) })} />
                    </div>
                    <p className="text-xs text-soft">
                        {preview?.end ? `Ends ${new Date(preview.end).toLocaleString()}` : 'The end time follows from the start and the duration.'} · Time zone {draft.timeZone}
                    </p>
                    <MntField label="Name (optional)" value={draft.title} onChange={(v) => patch({ title: v })} />
                    {draft.equipmentId && (
                        <section className="space-y-2">
                            <p className="text-sm font-semibold">Ready work orders on this equipment</p>
                            {available(draft).filter((o) => o.unitId === draft.equipmentId).map((o) => {
                                const on = draft.workOrderIds.includes(o.code);
                                const hours = (o.tasks || []).reduce((n: number, t: MntData) => n + (Number(t.hours) || 0), 0);
                                return (
                                    <label key={o.code} className={`flex min-h-14 items-center gap-3 rounded-xl border p-3 ${on ? 'border-brand bg-brand/5' : 'border-line'}`}>
                                        <input type="checkbox" className="h-5 w-5" checked={on} onChange={(e) => patch({ workOrderIds: e.target.checked ? [...draft.workOrderIds, o.code] : draft.workOrderIds.filter((x) => x !== o.code) })} />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-sm font-medium">{o.code} · {o.title}</span>
                                            <span className="block text-xs text-soft">{(o.tasks || []).length} task(s) · {hours} h of work · planned {o.scheduledStart || '—'} to {o.scheduledEnd || '—'}</span>
                                        </span>
                                    </label>
                                );
                            })}
                        </section>
                    )}
                    {draft.workOrderIds.length>0&&!draft.windowId&&draft.workOrderIds.every(id=>orders.find(o=>o.code===id)?.source==='preventive_maintenance')&&<Button variant="secondary" busy={busy} onClick={adoptVerifiedTimes}>Use verified PM personnel times</Button>}
                    {valid && preview && (
                        <div className="space-y-1">
                            <div className="h-3 overflow-hidden rounded-full bg-panel" aria-label="Window filled">
                                <div className={`h-full ${needed > draft.durationHours ? 'bg-red-600' : 'bg-emerald-600'}`} style={{ width: Math.min(100, (100 * needed) / Math.max(draft.durationHours, 0.25)) + '%' }} />
                            </div>
                            <p className={`text-xs ${needed > draft.durationHours ? 'text-danger' : 'text-soft'}`}>
                                The work needs {needed.toFixed(2)} h of the {draft.durationHours} h window{needed > draft.durationHours ? ': lengthen the window or remove a work order.' : '.'}
                            </p>
                            {!!preview.capacityWarnings?.length&&<Alert tone='warn'><div className='space-y-1 text-xs'>{preview.capacityWarnings.map((w:string)=><p key={w}>{w}</p>)}</div></Alert>}
                            {!!preview.capacityWarnings?.length&&<MntCheck label="I have read these capacity warnings and accept them for this window." value={!!draft.capacityOverrideReason} onChange={v=>patch({capacityOverrideReason:v?'Planner read and accepted the capacity warnings shown.':''})}/>}
                            <div className='flex flex-wrap gap-2 text-xs'><span>Automatically levelled plan · move earliest starts as needed.</span><button type='button' className='text-teal-500 underline' onClick={()=>patch({manualOffsets:{}})}>Reset offsets</button></div>
                            <Gantt schedule={preview.schedule} start={preview.start} onMove={(id,offset)=>patch({manualOffsets:{...draft.manualOffsets,[id]:Math.round(offset*4)/4}})} />
                        </div>
                    )}
                    {needsReason && <MntField label="Reason for the change *" value={draft.reason} multiline onChange={(v) => patch({ reason: v })} />}
                    {failure && <MntGateHint message={failure} />}
                    {slotNote && <Alert tone={slotNote.tone}>{slotNote.text}</Alert>}
                    {blockers.length > 0 && <WhyInactive action={saveLabel} items={blockers} />}
                    {checking && !blockers.length && <p role="status" className="text-sm text-soft">Checking people, working hours and equipment…</p>}
                    {!checking && !blockers.length && <p className="text-sm text-soft">Next: {saveLabel.toLowerCase()}. Then stores issue the spares, safety prerequisites are verified, and the team starts work.</p>}
                    <div className="flex gap-2">
                        <Button
                            busy={busy}
                            disabled={!valid || !preview || blockers.length > 0}
                            onClick={() => action('save_window', draft)}
                        >
                            {saveLabel}
                        </Button>
                        <Button variant="secondary" onClick={() => setDraft(null)}>
                            Cancel
                        </Button>
                    </div>
                </Card>
                        ) : (
                <div className='space-y-3'>{weeklyPlans.length>0&&<Card className='space-y-2'><h2 className='font-semibold'>{data.cmWeeklyWindows?.length?'Weekly maintenance windows':'Weekly preventive maintenance windows'}</h2>{[...weeklyPlans].sort((a,b)=>b.weekStart.localeCompare(a.weekStart)).map(w=>{const n=(weeklyChildren.get(w.id)||[]).length;return <button key={w.id} type='button' onClick={()=>setWeeklyId(w.id)} className='block min-h-14 w-full rounded-xl border border-line p-3 text-left'><b>{w.title}</b><p className='text-xs text-soft'>{w.weekStart} – {w.weekEnd} · {w.workOrderIds.length} work orders · {w.activities.length} activities · {w.activities.filter((a:MntData)=>a.windowId).length} booked · {n} execution window{n===1?'':'s'} inside</p></button>;})}</Card>}
                <RichTable
                    id="mnt-windows"
                    title={weeklyPlans.length ? 'Other maintenance windows' : 'Maintenance windows'}
                    fileName="maintenance_windows"
                    columns={windowColumns}
                    rows={standalone}
                    rowKey={(w) => w.id}
                    onRowClick={(w) => setSelected(w)}
                    empty={weeklyPlans.length ? 'No other windows. Open a week above to see its execution windows.' : 'No maintenance windows yet. Confirm readiness on a work order, then schedule a window.'}
                /></div>
            )}
            {dialogs}
        </div>
    );
}
