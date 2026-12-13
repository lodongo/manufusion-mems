import {useEffect,useState} from 'react';
import MntPmCommonPlan from './MntPmCommonPlan';
import {ClipboardList,ChevronRight,ArrowLeft,SlidersHorizontal,X,CalendarClock,RefreshCw,Wrench,Smartphone,FileText,CalendarRange} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {workspaceNavigate} from '../lib/route';
import {Button,Card,Spinner,useLoad} from '../admin/kit';
import {Alert,SelectField} from '../components/ui';
import {PmSegments,PmStatusPill} from './mntPmUi';
import type {PmTone} from '../shared/pmWorkspace';
type Metrics=Record<string,number>;
type Group={id:string;name:string;metrics:Metrics};
type Row={pendingCount?:number;overdueCount?:number;orderIds?:string[];pastUnassigned?:boolean;id:string;scheduleId:string;windowId?:string;occurrenceCount?:number;taskName:string;equipmentName:string;groupName:string;dueLabel:string;workOrderId:string;taskId:string;state:string;workflow:string;source:string;reason:string;deadline:number|null;frequencyUnit:string;planned:boolean;issued:boolean;mobile:boolean;returned:boolean;completed:boolean;closed?:boolean;paperIssued?:boolean;paperReturned?:boolean};
type Data={week:string;weekEnd:string;last:string;lastEnd:string;timeZone:string;asOf:string;metrics:Metrics;groups:Group[];equipment:Group[];rows:Row[];total:number;page:number};
export type PmBoardStage='scheduling'|'execution'|'closing';
/** Each lifecycle stage shows only its own statuses. Keys are the backend dashboard metrics (read-only drill-downs). */
const STAGE_METRICS:Record<PmBoardStage,readonly {key:string;label:string;tone:PmTone}[]>={
 scheduling:[{key:'calledSchedules',label:'Called schedules',tone:'info'},{key:'awaitingPlanning',label:'Awaiting planning',tone:'warn'},{key:'planned',label:'In a window',tone:'info'},{key:'workOrders',label:'Work Orders',tone:'neutral'},{key:'overdueCurrent',label:'Overdue',tone:'danger'}],
 execution:[{key:'issued',label:'Issued',tone:'progress'},{key:'mobile',label:'On mobile',tone:'progress'},{key:'paperIssued',label:'On paper',tone:'progress'},{key:'overdueCurrent',label:'Overdue this week',tone:'danger'},{key:'overdueHour',label:'Hourly overdue',tone:'danger'},{key:'overdueShift',label:'Shift overdue',tone:'danger'},{key:'overdueDay',label:'Daily overdue',tone:'danger'},{key:'overdueLast',label:'Last week overdue',tone:'danger'}],
 closing:[{key:'awaitingClosure',label:'Returned, not closed',tone:'warn'},{key:'paperReturned',label:'Paper returned',tone:'info'},{key:'returned',label:'All returned',tone:'info'},{key:'completed',label:'Fully completed',tone:'success'},{key:'closed',label:'Closed',tone:'neutral'},{key:'unverifiedDeadline',label:'Unverified deadlines',tone:'warn'}],
};
/** One visible status per occurrence, derived from the same facts as the counts; colour is always paired with text. */
export function occurrenceStatus(r:Row,now=Date.now()):{tone:PmTone;label:string}{
 const overdue=!r.completed&&r.deadline!==null&&r.deadline<=now;
 if(r.closed)return {tone:'neutral',label:r.completed?'Closed · completed':'Closed'};
 if(r.completed)return {tone:'success',label:'Completed'};
 if(r.returned)return {tone:'info',label:'Returned'};
 if(r.issued)return {tone:overdue?'danger':'progress',label:(r.paperIssued?'On paper':'On mobile')+(overdue?' · overdue':'')};
 if(r.planned)return {tone:overdue?'danger':'info',label:'In a window'+(overdue?' · overdue':'')};
 if(r.pastUnassigned||overdue)return {tone:'danger',label:'Overdue · not planned'};
 return {tone:'warn',label:'Awaiting planning'};
}
export default function MntPmDashboard({stage,initialMetric='',scheduleId:initialSchedule='',groupId=''}:{stage:PmBoardStage;initialMetric?:string;scheduleId?:string;groupId?:string}){
 const choices=STAGE_METRICS[stage],first=choices.some(c=>c.key===initialMetric)?initialMetric:choices[0].key;
 const [equipmentId,setEquipment]=useState(''),[metric,setMetric]=useState(first),[page,setPage]=useState(0),[filtersOpen,setFiltersOpen]=useState(false),[scheduleId,setScheduleId]=useState(initialSchedule),[planning,setPlanning]=useState<{id:string;title:string;week:string}|null>(null);
 useEffect(()=>{setEquipment('');setPage(0);},[groupId]);
 const {data,error,loading,reload}=useLoad(()=>callBackend<Data>('/api/org/mnt/pm/dashboard',{groupId,equipmentId,metric,page,scheduleId}),[groupId,equipmentId,metric,page,scheduleId]);
 const label=choices.find(t=>t.key===metric)?.label||(metric==='called'?'Called occurrences':'Occurrences');
 useEffect(()=>{window.scrollTo(0,0);},[metric,scheduleId,page]);
 function chooseMetric(id:string){setMetric(id);setPage(0);setScheduleId('');setFiltersOpen(false);}
 const equipmentName=data?.equipment.find(g=>g.id===equipmentId)?.name||'All equipment';
 const iconClass='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-panel hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand';
 if(planning)return <div className='space-y-2'><button type='button' className='flex min-h-11 items-center gap-2 text-sm font-medium text-brand' onClick={()=>{setPlanning(null);reload();}}><ArrowLeft size={17}/> Back to called schedules</button><MntPmCommonPlan week={planning.week} scheduleId={planning.id} onDone={()=>{setPlanning(null);reload();}}/></div>;
 const open=(path:string)=>workspaceNavigate('organization_admin/'+path);
 return <div className='space-y-2'>
 <div className='flex items-center gap-2'><div className='min-w-0 flex-1'><p className='text-xs text-soft tabular-nums'>{metric==='overdueLast'?(data?.last||'—')+' – '+(data?.lastEnd||'—'):(data?.week||'—')+' – '+(data?.weekEnd||'—')} · {data?.timeZone||''}</p><p className='truncate text-sm font-medium'>{equipmentName}{scheduleId?' · one schedule':''}</p></div><button type='button' aria-label='Filter equipment' title='Filters' aria-expanded={filtersOpen} className={iconClass+(equipmentId?' border-brand text-brand':'')} onClick={()=>setFiltersOpen(v=>!v)}><SlidersHorizontal size={18}/></button><button type='button' aria-label='Refresh' title='Refresh' className={iconClass} onClick={reload}><RefreshCw size={18} className={loading?'animate-spin':''}/></button></div>
 <PmSegments label={'Statuses in '+stage} value={metric} onChange={chooseMetric} items={choices.map(c=>({key:c.key,label:c.label,tone:c.tone,count:data?.metrics[c.key]??null}))}/>
 {filtersOpen&&<Card className='space-y-2'><div className='flex items-center justify-between'><p className='font-semibold text-sm'>Equipment filter</p><button type='button' className={iconClass} aria-label='Close filters' onClick={()=>setFiltersOpen(false)}><X size={18}/></button></div><SelectField label='Equipment' value={equipmentId} onChange={e=>{setEquipment(e.target.value);setPage(0);}}><option value=''>All equipment</option>{data?.equipment.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</SelectField>{scheduleId&&<Button variant='secondary' onClick={()=>{setScheduleId('');setPage(0);}}>Show all schedules</Button>}<Button className='w-full' onClick={()=>setFiltersOpen(false)}>Done</Button></Card>}
 {error?<Alert tone='error'>{error}</Alert>:loading&&!data?<Spinner/>:data&&<section aria-label={label} className='space-y-2'><div className='flex items-center justify-between gap-2'><h3 className='font-semibold text-sm'>{label} <span className='font-normal text-soft'>· {data.total}</span></h3>{scheduleId&&metric!=='calledSchedules'&&<Button variant='secondary' onClick={()=>chooseMetric('calledSchedules')}>All called schedules</Button>}</div>
 {data.rows.map(r=>{const st=occurrenceStatus(r);return <article key={r.id} className='rounded-xl border border-line bg-panel p-3 space-y-1.5'>
  <div className='flex items-start justify-between gap-2'><p className='min-w-0 break-words text-sm font-semibold'>{r.taskName}</p>{metric==='calledSchedules'?<PmStatusPill compact tone={(r.pendingCount??0)>0?'warn':'success'} label={(r.pendingCount??0)>0?(r.pendingCount??0)+' to plan':'Planned'}/>:<PmStatusPill compact tone={st.tone} label={st.label}/>}</div>
  <p className='flex flex-wrap items-center gap-x-2 text-xs text-soft'><Wrench aria-hidden size={12}/>{r.equipmentName}<span>· {r.groupName}</span><span>· every {r.frequencyUnit.replaceAll('_',' ')}</span></p>
  {metric==='calledSchedules'?<div className='flex flex-wrap items-center justify-between gap-2'><button type='button' className='flex min-h-11 items-center gap-2 text-brand text-sm font-medium' onClick={()=>{setScheduleId(r.scheduleId);setMetric('called');setPage(0);}}>{r.occurrenceCount||0} called occurrences <ChevronRight size={16}/></button>{(r.pendingCount??0)>0?<Button onClick={()=>setPlanning({id:r.scheduleId,title:r.taskName,week:data.week})}><CalendarClock size={16}/> Plan</Button>:!!r.orderIds?.length&&<Button variant='secondary' onClick={()=>{if(r.orderIds?.length===1)workspaceNavigate('organization_home/work_orders/'+r.orderIds[0]);else{setScheduleId(r.scheduleId);setMetric('workOrders');setPage(0);}}}><ClipboardList size={16}/> {r.orderIds.length===1?'Work Order':'Work Orders ('+r.orderIds.length+')'}</Button>}{!!r.overdueCount&&<p className='w-full text-xs text-amber-600'>{r.overdueCount} overdue · retained for follow-up</p>}</div>
  :<><p className='text-xs'>{r.dueLabel} · {r.workflow||r.state} · {r.source}{r.issued&&<span className='ml-1 inline-flex items-center gap-1 text-soft'>{r.paperIssued?<FileText aria-hidden size={12}/>:<Smartphone aria-hidden size={12}/>}{r.paperIssued?'paper':'mobile'}</span>}</p>{r.reason&&<p className='text-xs text-amber-600'>{r.reason}</p>}<div className='flex flex-wrap items-center gap-x-4'>{r.workOrderId&&<button type='button' className='flex min-h-11 items-center gap-1 text-brand text-sm font-medium' onClick={()=>open('work_orders/'+r.workOrderId+(r.issued||r.returned?'/task-'+r.taskId:''))}>{r.workOrderId}<ChevronRight size={15}/></button>}{r.windowId&&<button type='button' className='flex min-h-11 items-center gap-1 text-brand text-sm font-medium' onClick={()=>open('maintenance_windows/'+r.windowId)}><CalendarRange aria-hidden size={14}/>Maintenance Window<ChevronRight size={15}/></button>}</div></>}
 </article>;})}
 {!data.rows.length&&<p className='rounded-xl border border-dashed border-line p-4 text-center text-sm text-soft'>Nothing in “{label}”.</p>}
 {data.total>50&&<div className='flex justify-between gap-2'><Button variant='secondary' disabled={!page} onClick={()=>setPage(p=>p-1)}>Previous</Button><p className='text-xs text-soft self-center'>{data.page*50+1}–{Math.min(data.total,data.page*50+50)} of {data.total}</p><Button variant='secondary' disabled={(page+1)*50>=data.total} onClick={()=>setPage(p=>p+1)}>Next</Button></div>}
 </section>}</div>;
}
