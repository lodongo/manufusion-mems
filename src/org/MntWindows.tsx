import MntSelect from './MntSelect';
import MntPmPaperPrint from './MntPmPaperPrint';
import {MaintenanceResponsibility,workGroupText,responsibleText} from './mntShared';
import { useEffect, useRef, useState } from 'react';
import { CalendarClock, Printer, ShieldCheck, Plus, ArrowLeft, RefreshCw, Download } from 'lucide-react';
import { Alert, Field } from '../components/ui';
import RichTable, { type Column } from '../components/RichTable';
import { Button, Card, Spinner, useLoad } from '../admin/kit';
import { workspaceNavigate as navigate } from '../lib/route';
import { MntDialog, MntField, MntRiskTable, mntApi, type MntData } from './MntWorkOrder';
import MntGateHint from './MntGateHint';

const statusLabel = (w: MntData) => w.finalClosure?.at?'closed':(w.model === 'equipment_v2' ? '' : 'older line window · ') + String(w.status || '').replaceAll('_', ' ');
const windowColumns: Array<Column<MntData>> = [
    {
        key: 'title',
        label: 'Window',
        value: (w) => `${w.title} ${w.id}`,
        render: (w) => (
            <span className="block min-w-[10rem]">
                <span className="block font-semibold text-ink">{w.title}</span>
                <span className="block font-mono text-xs text-muted">{w.id}</span>
            </span>
        ),
    },
    {key:'workGroup',label:'Work group',value:workGroupText},
    {key:'waitingStage',label:'Current action',value:w=>w.responsibility?.stage||''},
    {key:'waitingFor',label:'Waiting for (role & name)',value:responsibleText},
    { key: 'equipment', label: 'Equipment', value: (w) => (w.equipmentCode ? `${w.equipmentCode} ${w.equipmentName}` : w.lineName) },
    { key: 'start', label: 'Start', type: 'date', value: (w) => w.start, render: (w) => new Date(w.start).toLocaleString() },
    { key: 'duration', label: 'Duration (h)', type: 'number', value: (w) => w.durationHours ?? (Date.parse(w.end) - Date.parse(w.start)) / 3600000 },
    { key: 'end', label: 'End', type: 'date', value: (w) => w.end, render: (w) => new Date(w.end).toLocaleString(), hidden: true },
    { key: 'orders', label: 'Work orders', value: (w) => (w.workOrderIds || []).join(', ') },
    { key: 'status', label: 'Status', value: (w) => statusLabel(w) },
    { key: 'progress', label: 'Progress %', type: 'number', value: (w) => w.progress || 0 },
    { key: 'planner', label: 'Planner', value: (w) => w.plannedByName, hidden: true },
];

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
                                    <MntRiskTable risks={t.risk || []} />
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

// Weekly PM window is a planning container, not a seven-day physical isolation authorization.
function PmWeeklyPlan({plan,people,onOpenWindow}:{plan:MntData;people:Record<string,string>;onOpenWindow:(id:string)=>void}){
 const [dayFilter,setDayFilter]=useState(''),[view,setView]=useState<'scope'|'equipment'|'personnel'>('scope');
 const days=Array.from({length:7},(_,i)=>{const d=new Date(plan.weekStart+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10);});
 const zone=plan.timeZone||'UTC',activities:MntData[]=plan.activities||[];
 const local=(value:string)=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)),p=(k:string)=>parts.find(x=>x.type===k)?.value||'';return {day:p('year')+'-'+p('month')+'-'+p('day'),minute:Number(p('hour'))*60+Number(p('minute'))};};
 const segments=(a:MntData,day:string)=>{if(!a.start||!a.end)return null;const from=local(a.start),to=local(a.end);if(day<from.day||day>to.day)return null;const start=day===from.day?from.minute:0,end=day===to.day?to.minute:1440;return end>start?{start,end}:null;};
 const daily=(day:string)=>activities.filter(a=>segments(a,day)||!a.start&&a.dueDate===day);
 const fmt=(m:number)=>Math.floor(m/60)+' h '+Math.round(m%60)+' min';
 const clock=(m:number)=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
 const union=(ranges:{start:number;end:number}[])=>{let end=0,total=0;for(const r of [...ranges].sort((a,b)=>a.start-b.start)){total+=Math.max(0,r.end-Math.max(end,r.start));end=Math.max(end,r.end);}return total;};
 const assigned=[...new Set(activities.flatMap(a=>(a.personnel||[]) as string[]))];
 return <Card className='space-y-3'><div><h2 className='text-lg font-semibold'>{plan.title}</h2><p className='text-sm text-soft'>{plan.equipmentNumber} · {plan.equipmentName} · {plan.weekStart} – {plan.weekEnd} · {zone}</p><p className='text-xs text-soft'>{plan.workOrderIds.length} work orders · {activities.length} activity records · {activities.filter(a=>a.windowId).length} booked</p></div><div className='flex flex-wrap gap-2'>{plan.workOrderIds.map((id:string)=><Button key={id} variant='secondary' onClick={()=>navigate('organization_admin/work_orders/'+id)}>{id}</Button>)}</div><div className='grid grid-cols-3 gap-1'>{(['scope','equipment','personnel'] as const).map(v=><Button key={v} variant={view===v?'primary':'secondary'} onClick={()=>setView(v)}>{v==='scope'?'Daily scope':v==='equipment'?'Equipment loading':'Personnel loading'}</Button>)}</div>
 <div className='grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1'>{days.map(day=><button key={day} type='button' onClick={()=>setDayFilter(old=>old===day?'':day)} className={'min-h-11 rounded-lg border border-line p-2 text-left text-xs '+(dayFilter===day?'bg-brand text-onbrand':'bg-page')}><b>{day.slice(5)}</b><p>{daily(day).length} activities</p><p>{fmt(union(daily(day).flatMap(a=>{const r=segments(a,day);return r?[r]:[]})))}</p></button>)}</div>
 {view==='scope'?(dayFilter?days.filter(d=>d===dayFilter):days).map(day=><section key={day} className='border border-line rounded-xl p-3 space-y-2'><h3 className='font-semibold'>{day}</h3><div className='flex justify-between text-xs text-muted'>{[0,6,12,18,24].map(h=><span key={h}>{h}:00</span>)}</div>{daily(day).map(a=>{const r=segments(a,day);return <div key={a.id} className='border-t border-line pt-2 space-y-1'><div className='flex flex-wrap justify-between gap-1 text-sm'><button className='min-h-11 underline text-left' onClick={()=>navigate('organization_admin/work_orders/'+a.woCode)}>{a.woCode} · {a.activity}</button><span>{fmt(a.durationMinutes)} · {a.status.replaceAll('_',' ')}</span></div><p className='text-xs text-soft'>{a.personnel.map((id:string)=>people[id]||id).join(', ')||'Personnel not allocated'}{a.warnings?.length?' · '+a.warnings.join('; '):''}</p>{r?<button type='button' className='relative block min-h-11 w-full rounded bg-page' title={'Open execution window · '+clock(r.start)+'–'+clock(r.end)} onClick={()=>onOpenWindow(a.windowId)}><span className='absolute top-3 h-5 rounded bg-brand' style={{left:r.start/14.4+'%',width:(r.end-r.start)/14.4+'%'}}/></button>:<p className='text-xs text-amber-600'>Not yet booked · no execution slot assigned</p>}</div>;})}{!daily(day).length&&<p className='text-xs text-muted'>No activities</p>}</section>):<div className='overflow-x-auto'><table className='w-full text-sm'><thead><tr><th className='text-left p-2'>{view==='equipment'?'Equipment':'Employee'}</th>{days.map(d=><th key={d} className='p-2 text-right'>{d.slice(5)}</th>)}<th className='p-2 text-right'>Total</th></tr></thead><tbody>{(view==='equipment'?[plan.equipmentName]:assigned).map(id=>{const loads=days.map(day=>{const list=daily(day).filter(a=>view==='equipment'||a.personnel.includes(id)).flatMap(a=>{const r=segments(a,day);return r?[r]:[]});return view==='equipment'?union(list):list.reduce((n,r)=>n+r.end-r.start,0);});return <tr key={id} className='border-t border-line'><td className='p-2'>{view==='equipment'?id:people[id]||id}</td>{loads.map((m,i)=><td key={i} className='p-2 text-right whitespace-nowrap'>{fmt(m)}</td>)}<td className='p-2 text-right whitespace-nowrap font-semibold'>{fmt(loads.reduce((n,m)=>n+m,0))}</td></tr>;})}</tbody></table><p className='text-xs text-soft'>Booked PM hours in this weekly scope only. Equipment loading counts overlapping intervals once; personnel loading sums assigned activity time. Unbooked work is excluded.</p></div>}
 </Card>;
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
        [failure, setFailure] = useState(''),
        [busy, setBusy] = useState(false),
        [dialog, setDialog] = useState(''),
        [note, setNote] = useState(''),
        [closureForm,setClosureForm]=useState<MntData>({}),
        [report, setReport] = useState<MntData | null>(null);
    const [paperCode,setPaperCode]=useState('');
    const [weeklyId,setWeeklyId]=useState('');
    useEffect(()=>{if(initialWindowId&&data){setSelected(data.windows.find((w:MntData)=>w.id===initialWindowId)||null);setDraft(null);setPaperCode('');}},[initialWindowId,data]);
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
    const weeklyPlans:MntData[]=data.pmWeeklyWindows||[],weekly=weeklyPlans.find(w=>w.id===weeklyId);
    const patch = (next: Partial<Draft>) => setDraft((old) => (old ? { ...old, ...(['equipmentId','date','startTime','durationHours','timeZone','workOrderIds','manualOffsets'].some(k=>k in next)?{pmConfirmedState:'',pmAvailabilityReason:''}:{}), ...next } : old));
    const available = (d: Draft) => orders.filter((o) => o.status === 'released' || (d.windowId && o.windowId === d.windowId && ['scheduled'].includes(o.status)));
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
    const edit = (w?: MntData) => {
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
            {failure && <MntGateHint message={failure} />}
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
                            {!!preview.schedule?.conflicts?.length&&<Alert tone='error'><div className='space-y-1 text-xs'>{preview.schedule.conflicts.map((w:string)=><p key={w}>{w}</p>)}</div></Alert>}
                            
                            {!!preview.capacityWarnings?.length&&<MntField label="Capacity warning acknowledgement *" value={draft.capacityOverrideReason||''} multiline onChange={v=>patch({capacityOverrideReason:v})}/>}
                            <div className='flex flex-wrap gap-2 text-xs'><span>Automatically levelled plan · move earliest starts as needed.</span><button type='button' className='text-teal-500 underline' onClick={()=>patch({manualOffsets:{}})}>Reset offsets</button></div>
                            <Gantt schedule={preview.schedule} start={preview.start} onMove={(id,offset)=>patch({manualOffsets:{...draft.manualOffsets,[id]:Math.round(offset*4)/4}})} />
                        </div>
                    )}
                    {previewError && <Alert tone="error">{previewError}</Alert>}
                    {draft.windowId && <MntField label="Reason for the change *" value={draft.reason} multiline onChange={(v) => patch({ reason: v })} />}
                    <div className="flex gap-2">
                        <Button
                            busy={busy}
                            disabled={!valid || !preview || needed > draft.durationHours || (preview.schedule?.conflicts?.length ?? 0) > 0 || (!!draft.windowId && draft.reason.trim().length < 10)|| (!!preview.capacityWarnings?.length&&(draft.capacityOverrideReason||'').trim().length<10)}
                            onClick={() => action('save_window', draft)}
                        >
                            {draft.windowId ? 'Save changes' : 'Schedule window'}
                        </Button>
                        <Button variant="secondary" onClick={() => setDraft(null)}>
                            Cancel
                        </Button>
                    </div>
                </Card>
            ) : weekly ? (<div className='space-y-3'><Button variant='secondary' onClick={()=>setWeeklyId('')}>Back to Maintenance Windows</Button><PmWeeklyPlan key={weekly.id} plan={weekly} people={data.pmWeeklyPeople||{}} onOpenWindow={id=>{const child=windows.find(w=>w.id===id);if(child){setWeeklyId('');setSelected(child);}}}/></div>) : selected ? (
                <div className="space-y-4">
                    <button className="min-h-11 text-sm underline" onClick={() => {setSelected(null);if(initialWindowId)navigate('organization_admin/maintenance_windows');}}>
                        ← All maintenance windows
                    </button>
                    <Card className="space-y-3">
                        <div>
                            <p className="font-mono text-xs text-muted">
                                {selected.id} · Revision {selected.revision}
                            </p>
                            <h2 className="text-xl font-semibold">{selected.title}</h2>
                            <p className="mt-1 text-sm text-soft">
                                {selected.equipmentCode ? `${selected.equipmentCode} · ${selected.equipmentName}` : selected.lineName} · {new Date(selected.start).toLocaleString()} → {new Date(selected.end).toLocaleString()}
                                {selected.durationHours ? ` · ${selected.durationHours} h` : ''} · {selected.timeZone}
                            </p>
                            <p className="mt-1 text-sm capitalize">
                                {statusLabel(selected)} · {selected.progress || 0}% of tasks completed · planned by {selected.plannedByName}
                            </p>
                        </div>
                        <MaintenanceResponsibility record={selected}/>
                         {selected.model !== 'equipment_v2' && ['draft', 'awaiting_approval'].includes(selected.status) && (
                            <Alert tone="info">This older production-line window was never authorized. Create an equipment window for its work orders; this one is then replaced.</Alert>
                        )}
                        <Gantt schedule={selected.liveSchedule || selected.schedule} start={selected.start} />
                        <div className="flex flex-wrap gap-2">
                            {selected.model === 'equipment_v2' && ['scheduled', 'draft'].includes(selected.status) && (
                                <Button testOverride={!!data?.testModeOverride} variant="secondary" onClick={() => edit(selected)}>
                                    Change window
                                </Button>
                            )}
                            <Button variant="secondary" onClick={() => action('window_report')}>
                                <Printer size={16} />
                                Print consolidated risk assessment
                            </Button>
                        </div>
                    </Card>
                    <Card className="space-y-3">
                        <h2 className="flex items-center gap-2 font-semibold">
                            <ShieldCheck size={18} />
                            Safety prerequisites before work starts
                        </h2>
                        {(selected.safetySteps || []).map((s: MntData) => (
                            <div key={s.id} className="space-y-2 rounded-xl border border-line p-3">
                                <p className="whitespace-pre-wrap text-sm">{s.instruction}</p>
                                <p className="text-xs text-soft">{s.completedAt ? 'Verified ' + new Date(s.completedAt).toLocaleString() : 'To verify'}</p>
                                {!s.completedAt && ['authorized', 'scheduled', 'in_progress'].includes(selected.status) && (
                                    <Button testOverride={!!data?.testModeOverride} variant="secondary" onClick={() => setDialog('safety_prerequisite:' + s.id)}>
                                        Record verification
                                    </Button>
                                )}
                            </div>
                        ))}
                        {!selected.safetySteps?.length && <p className="text-sm text-soft">No isolation or permit prerequisites were identified for this window.</p>}
                    </Card>
                    {selected.closureSummary?.eligible&&<Card className="space-y-3">
                        <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck size={18}/>Maintenance window closure</h2>
                        {selected.finalClosure?.at?<p className="text-sm">Closed by {selected.finalClosure.name} · {new Date(selected.finalClosure.at).toLocaleString()}</p>:<>
                            <p className="text-sm text-soft">Safety sign-off closes the work orders in this window. Report and clear individual incidents on their work orders.</p>
                            { !selected.closureSummary.ready&&<Alert tone="info">Complete and reconcile the tasks of every work order before closing this window.</Alert>}
                            {[
                                ['Safety sign-off','safety','window_close_safety'],
                            ].map(([label,key,kind])=><div key={key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3"><span className="text-sm font-semibold">{label} · {selected.closureSummary[key]}/{selected.closureSummary.total}</span>
                                {(selected.closureSummary.closed<selected.closureSummary.total||!selected.finalClosure?.at)&&<Button variant="secondary" disabled={!selected.closureSummary.ready} onClick={()=>{setClosureForm({});setDialog(kind);}}>Record</Button>}</div>)}
                        </>}
                    </Card>}
                    {selected.status==='completed'&&!selected.closureSummary?.eligible&&<Alert tone="info">This window contains split work orders or older records. Complete their individual sign-offs on the work orders.</Alert>}
                    {selected.workOrderIds?.some((id:string)=>orders.some(o=>o.code===id&&o.source==='preventive_maintenance'))&&<Card className='space-y-2'><h2 className='font-semibold'>PM paper checklists</h2>{selected.workOrderIds.filter((id:string)=>orders.some(o=>o.code===id&&o.source==='preventive_maintenance')).map((id:string)=><div key={id} className='flex items-center justify-between gap-2 border-t border-line pt-2'><div className='min-w-0'><p className='text-sm font-medium'>{id}</p><p className='text-xs text-soft break-words'>{orders.find(o=>o.code===id)?.title}</p></div><button type='button' aria-label={'Open PM checklist download '+id} title='Download PDF / paper register' className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line text-brand' onClick={()=>setPaperCode(id)}><Download size={20}/></button></div>)}{paperCode&&<MntPmPaperPrint key={selected.id+':'+paperCode} code={paperCode} windowId={selected.id} onClose={()=>setPaperCode('')}/>}</Card>}
                    <Card>
                        <h2 className="mb-3 font-semibold">Work orders</h2>
                        <div className="flex flex-wrap gap-2">
                            {selected.workOrderIds.map((id: string) => (
                                <button key={id} className="min-h-11 rounded-xl border border-line px-4 text-sm underline" onClick={() => navigate('organization_admin/work_orders/' + id)}>
                                    {id}
                                </button>
                            ))}
                        </div>
                    </Card>
                </div>
            ) : (
                <div className='space-y-3'>{weeklyPlans.length>0&&<Card className='space-y-2'><h2 className='font-semibold'>Weekly preventive maintenance windows</h2>{[...weeklyPlans].sort((a,b)=>b.weekStart.localeCompare(a.weekStart)).map(w=><button key={w.id} type='button' onClick={()=>setWeeklyId(w.id)} className='block w-full rounded-xl border border-line p-3 text-left'><b>{w.title}</b><p className='text-xs text-soft'>{w.weekStart} – {w.weekEnd} · {w.workOrderIds.length} work orders · {w.activities.length} activities · {w.activities.filter((a:MntData)=>a.windowId).length} booked</p></button>)}</Card>}
                <RichTable
                    id="mnt-windows"
                    title="Maintenance windows"
                    fileName="maintenance_windows"
                    columns={windowColumns}
                    rows={windows}
                    rowKey={(w) => w.id}
                    onRowClick={(w) => setSelected(w)}
                    empty="No maintenance windows yet. Confirm readiness on a work order, then schedule a window."
                /></div>
            )}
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
        </div>
    );
}
