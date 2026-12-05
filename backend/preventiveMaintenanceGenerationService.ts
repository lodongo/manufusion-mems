import {nextMeterThreshold} from './maintenancePmMeterCore';
import {occurrenceId} from './preventiveMaintenanceGeneration';
import type {Consolidation} from './preventiveMaintenanceCallCore';
import {carryBatchId,retryId,latestCarrySource,sameDefinition} from './preventiveMaintenanceCarryCore';
import {getDoc,listDocs,writeDoc,str,isObj,nowIso,HttpError,type Obj} from './core';
import {withLock} from './finCore';
import {localDate,validZone} from './maintenanceCycle';
import {weeklyWindow,addDays} from './preventiveMaintenanceCore';
import {effectiveSchedule,type Schedule,type Policy} from './preventiveMaintenanceLifecycle';
import {forecast,batchId} from './preventiveMaintenanceGeneration';
const root=(id:string)=>'organizations/'+id;
export async function pmGenerationContext(orgId:string,at=new Date()){
 const org=await getDoc(root(orgId));if(!org||!isObj(org.data.modules)||org.data.modules.MNT!==true||['suspended','pending_approval','rejected'].includes(str(org.data.status)))throw new HttpError(403,'Maintenance not enabled');
 const [settings,cycle,policies,schedules,nodes,meters,batches,orders]=await Promise.all([getDoc(root(orgId)+'/maintenance_pm_settings/default'),getDoc(root(orgId)+'/maintenance_work_group_settings/cycle'),listDocs(root(orgId)+'/maintenance_pm_scope_policies'),listDocs(root(orgId)+'/maintenance_pm_schedules'),listDocs(root(orgId)+'/structure'),listDocs(root(orgId)+'/maintenance_pm_meters'),listDocs(root(orgId)+'/maintenance_pm_batches'),listDocs(root(orgId)+'/work_orders')]);
 const candidate=str(cycle?.data.timeZone)||str(org.data.timeZone)||str(org.data.timezone)||'UTC',zone=validZone(candidate)?candidate:'UTC';
 const today=localDate(at,zone),firstDay=Number(settings?.data.firstDay??cycle?.data.startDay??1),maturityDays=Number(settings?.data.maturityDays??2),calling=str(settings?.data.calling)||'manual';
 const current=weeklyWindow(today,firstDay,maturityDays,''),next=addDays(current.start,7),nodeMap=new Map(nodes.map(n=>[n.id,n.data]));
 const raw=str(settings?.data.consolidation),consolidation:Consolidation=raw==='compatible'||raw==='activity'||raw==='frequency'?raw:'separate';
 return {today,firstDay,maturityDays,calling,zone,next,consolidation,deduplicate:settings?.data.deduplicate===true,policies:policies.map(p=>p.data as unknown as Policy),schedules,nodeMap,meters:new Map(meters.map(m=>[m.id,m.data])),batches,orders};
}
type Context=Awaited<ReturnType<typeof pmGenerationContext>>;
function mapped(d:{id:string;data:Obj}):Schedule{return {id:d.id,nodeId:str(d.data.nodeId),path:Array.isArray(d.data.path)?d.data.path.map(str):[],discipline:str(d.data.discipline),activity:str(d.data.activity),createdAt:str(d.data.createdAt),anchor:str(d.data.anchor),frequencyUnit:str(d.data.frequencyUnit)};}
export function pmCandidate(c:Context,d:Context['schedules'][number],week:string){
 const s=mapped(d),e=effectiveSchedule(s,c.policies,c.today),w=weeklyWindow(week,c.firstDay,c.maturityDays,str(d.data.equipmentNumber)),id=batchId(d.id,week);
 const base={id,scheduleId:d.id,nodeId:s.nodeId,path:s.path,equipmentId:str(d.data.equipmentId),equipmentNumber:str(d.data.equipmentNumber),taskName:str(d.data.taskName),discipline:s.discipline,activity:s.activity,taskCode:str(d.data.taskCode),taskVersion:Number(d.data.taskVersion),releaseId:str(d.data.releaseId),durationMinutes:Number(d.data.durationMinutes),machineState:str(d.data.machineState),endState:str(d.data.endState),frequencyUnit:s.frequencyUnit,frequency:Number(d.data.frequency),allowSharedExecution:d.data.allowSharedExecution===true,anchor:e.anchor,weekStart:w.start,weekEnd:w.end,windowName:w.name,windowKey:w.key,timeZone:c.zone,maturesOn:w.maturesOn};
 const active=e.status==='active'&&s.path.length>0&&s.path.every((n,i)=>c.nodeMap.has(n)&&c.nodeMap.get(n)?.status!=='inactive'&&(i===0||str(c.nodeMap.get(n)?.parentId)===s.path[i-1]));
 if(!active)return {...base,occurrences:[],blocker:'Schedule or equipment hierarchy not active',eligible:false};
 if(s.frequencyUnit==='operating_hour'){
  if(week!==c.next)return {...base,occurrences:[],blocker:'Counter thresholds are evaluated for the next weekly cycle only',eligible:false};
  const meter=c.meters.get(base.equipmentId),baseline=e.resetCounter??d.data.meterBaseline;
  if(typeof baseline!=='number'||!meter||typeof meter.total!=='number'||!str(meter.readAt))return {...base,occurrences:[],blocker:'Configure an operating-hour meter and explicit baseline',eligible:false};
  const prior=c.batches.filter(b=>b.data.scheduleId===d.id&&str(b.data.weekStart)<week&&b.data.status!=='withdrawn').sort((a,b)=>str(b.data.weekStart).localeCompare(str(a.data.weekStart)));
  const latest=prior[0],priorOccurrences=Array.isArray(latest?.data.occurrences)?latest.data.occurrences.filter(isObj):[];
  if(latest){
   const ids=Array.isArray(latest.data.workOrderIds)?latest.data.workOrderIds.map(str):[];
   if(latest.data.status!=='called'||!ids.length||ids.some(id=>!c.orders.some(o=>o.id===id&&['closed','cancelled'].includes(str(o.data.status)))))return {...base,occurrences:[],blocker:'Previous counter batch is not fully closed; reconcile before another call',eligible:false};
  }
  const old=priorOccurrences.map(o=>Number(o.meterThreshold)).filter(Number.isFinite),previous=latest&&str(latest.data.anchor)===e.anchor&&old.length?Math.max(...old):null;
  let threshold:number;try{threshold=nextMeterThreshold(baseline,Number(d.data.frequency),previous);}catch(err){return {...base,occurrences:[],blocker:err instanceof Error?err.message:'Invalid meter rule',eligible:false};}
  const extra={meterBaseline:baseline,meterThreshold:threshold,meterTotal:Number(meter.total),meterReadAt:str(meter.readAt)};
  if(Number(meter.total)<threshold)return {...base,...extra,occurrences:[],blocker:'',eligible:false};
  const occurrence={id:occurrenceId(d.id,'meter:'+e.anchor+':'+baseline+':'+threshold),dueDate:w.start,dueAt:null,localTime:null,scheduledStart:w.start,scheduledEnd:w.end,meterThreshold:threshold};
  return {...base,...extra,occurrences:[occurrence],blocker:'',eligible:c.today>=w.maturesOn};
 }
 try{const result=forecast({id:d.id,anchor:e.anchor,frequencyUnit:s.frequencyUnit,frequency:Number(d.data.frequency),shiftStarts:Array.isArray(d.data.shiftStarts)?d.data.shiftStarts.map(str):undefined},week,c.firstDay,c.maturityDays,c.zone);return {...base,...result,eligible:!result.blocker&&result.occurrences.length>0&&week===c.next&&c.today>=w.maturesOn};}
 catch(e){return {...base,occurrences:[],blocker:e instanceof Error?e.message:'Invalid recurrence',eligible:false};}
}
export function pmCarryCandidate(c:Context,d:Context['schedules'][number],week:string,batches:Awaited<ReturnType<typeof listDocs>>,orders:Awaited<ReturnType<typeof listDocs>>){
 const p=pmCandidate(c,d,week);
 if(p.blocker||p.occurrences.length||week!==c.next||c.today<p.maturesOn)return null;
 const source=latestCarrySource(d.id,batches,orders,week,c.today,c.zone);
 if(!source||!sameDefinition(source.batch.data,p))return null;
 return {...p,id:carryBatchId(d.id,week),kind:'carry_forward',sourceBatchId:source.batch.id,sourceWorkOrderId:source.workOrderId,eligible:true,occurrences:[{id:retryId(source.originalId,week),dueDate:week,dueAt:null,localTime:null,scheduledStart:week,scheduledEnd:p.weekEnd,originalOccurrenceId:source.originalId,originalDueDate:source.originalDueDate,attempt:source.attempt}]};
}
export async function stagePmWeek(orgId:string,week:string,mode:'manual'|'automatic',actor:string,deadline=Date.now()+40000){
 return withLock(orgId,'maintenance_pm_lifecycle',async()=>{
 const c=await pmGenerationContext(orgId),w=weeklyWindow(week,c.firstDay,c.maturityDays,'');
 if(w.start!==week||week!==c.next||c.today<w.maturesOn)throw new HttpError(409,'Only the matured next maintenance week can be staged');
 if(c.calling!==mode)throw new HttpError(409,'PM setup is configured for '+c.calling+' staging');
 const [batches,orders]=await Promise.all([listDocs(root(orgId)+'/maintenance_pm_batches'),listDocs(root(orgId)+'/work_orders')]);
 const existing=new Set(batches.filter(d=>d.data.weekStart===week).map(d=>d.id)),existingSchedules=new Set(batches.filter(d=>d.data.weekStart===week).map(d=>str(d.data.scheduleId)));
 let created=0,skipped=0,blocked=0,carried=0,complete=true;
 for(const d of c.schedules){
  if(Date.now()>deadline-2000){complete=false;break;}
  const regular=pmCandidate(c,d,week);if(existingSchedules.has(d.id)){skipped++;continue;}
  const p=regular.occurrences.length?regular:pmCarryCandidate(c,d,week,batches,orders)||regular;if(existing.has(p.id)){skipped++;continue;}
  if(p.blocker){if(p.blocker!=='Schedule or equipment hierarchy not active')blocked++;continue;}if(!p.eligible)continue;
  if(await writeDoc(root(orgId)+'/maintenance_pm_batches/'+p.id,{...p,status:'staged',stagedAt:nowIso(),stagedBy:actor,stagingMode:mode},{exists:false})){created++;if('kind' in p&&p.kind==='carry_forward')carried++;}else skipped++;
 }
 return {created,skipped,blocked,carried,complete,week};
 });
}
export async function sweepPmGeneration(deadline:number){
 const result={organizations:0,created:0,called:0,orders:0,blocked:0,failed:0,complete:true};
 const statePath='system/maintenance_pm_generation_state',prior=await getDoc(statePath),cursor=str(prior?.data.cursor);let resume='';
 const orgs=(await listDocs('organizations')).filter(o=>isObj(o.data.modules)&&o.data.modules.MNT===true&&!['suspended','pending_approval','rejected'].includes(str(o.data.status))).map(o=>o.id).sort();
 for(const id of orgs.filter(id=>!cursor||id>=cursor)){
  if(Date.now()>deadline-5000){result.complete=false;resume=id;break;}
  try{
   const setup=await getDoc(root(id)+'/maintenance_pm_settings/default');if(setup?.data.calling!=='automatic')continue;
   const c=await pmGenerationContext(id),w=weeklyWindow(c.next,c.firstDay,c.maturityDays,'');if(c.today<w.maturesOn)continue;
   const r=await stagePmWeek(id,c.next,'automatic','system:maintenance-pm',deadline);if(r.complete&&Date.now()<deadline-5000){const {callPmWeek}=await import('./preventiveMaintenanceCall');const called=await callPmWeek(id,c.next,'automatic','system:maintenance-pm',deadline);result.called+=called.called;result.orders+=called.orders;result.blocked+=called.blocked;if(!called.complete){result.complete=false;resume=id;break;}}result.organizations++;result.created+=r.created;result.blocked+=r.blocked;if(!r.complete){result.complete=false;resume=id;break;}
  }catch(e){result.failed++;console.warn('PM generation staging failed',id,e);}
 }
 await writeDoc(statePath,{cursor:resume,lastCompletedAt:nowIso(),lastResult:result});
 return result;
}
