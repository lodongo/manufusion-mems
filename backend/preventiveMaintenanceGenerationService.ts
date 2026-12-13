import {nextRelativeDue,evaluateTrigger,combineTriggers,type TriggerRule,type Measurement} from './maintenancePmAdvancedCore';
import {nextMeterThreshold} from './maintenancePmMeterCore';
import {occurrenceId} from './preventiveMaintenanceGeneration';
import {pmBundlePolicy} from './preventiveMaintenanceIssueCore';
import type {Consolidation} from './preventiveMaintenanceCallCore';
import {carryBatchId,retryId,latestCarrySource,sameDefinition} from './preventiveMaintenanceCarryCore';
import {getDoc,listDocs,writeDoc,str,isObj,nowIso,HttpError,type Obj} from './core';
import {withLock} from './finCore';
import {localDate,validZone} from './maintenanceCycle';
import {weeklyWindow,addDays,manualPmWeekAllowed} from './preventiveMaintenanceCore';
import {effectiveSchedule,type Schedule,type Policy} from './preventiveMaintenanceLifecycle';
import {forecast,batchId} from './preventiveMaintenanceGeneration';
import {definitionAtWeek} from './preventiveMaintenanceRevision';
const root=(id:string)=>'organizations/'+id;
export async function pmGenerationContext(orgId:string,at=new Date()){
 const org=await getDoc(root(orgId));if(!org||!isObj(org.data.modules)||org.data.modules.MNT!==true||['suspended','pending_approval','rejected'].includes(str(org.data.status)))throw new HttpError(403,'Maintenance not enabled');
 const [settings,cycle,policies,schedules,nodes,meters,batches,orders,metrics]=await Promise.all([getDoc(root(orgId)+'/maintenance_pm_settings/default'),getDoc(root(orgId)+'/maintenance_work_group_settings/cycle'),listDocs(root(orgId)+'/maintenance_pm_scope_policies'),listDocs(root(orgId)+'/maintenance_pm_schedules'),listDocs(root(orgId)+'/structure'),listDocs(root(orgId)+'/maintenance_pm_meters'),listDocs(root(orgId)+'/maintenance_pm_batches'),listDocs(root(orgId)+'/work_orders'),listDocs(root(orgId)+'/maintenance_pm_metrics')]);
 const candidate=str(cycle?.data.timeZone)||str(org.data.timeZone)||str(org.data.timezone)||'UTC',zone=validZone(candidate)?candidate:'UTC';
 const today=localDate(at,zone),firstDay=Number(settings?.data.firstDay??cycle?.data.startDay??1),maturityDays=Number(settings?.data.maturityDays??2),calling=str(settings?.data.calling)||'manual';
 const current=weeklyWindow(today,firstDay,maturityDays,''),next=addDays(current.start,7),nodeMap=new Map(nodes.map(n=>[n.id,n.data]));
 const raw=str(settings?.data.consolidation)||'compatible',consolidation:Consolidation=raw==='compatible'||raw==='activity'||raw==='frequency'?raw:'separate';
 return {today,firstDay,maturityDays,calling,zone,current:current.start,next,consolidation,bundlePeriods:pmBundlePolicy(settings?.data.bundlePeriods),deduplicate:settings?.data.deduplicate===true,sharedExecutionPriority:str(settings?.data.sharedExecutionPriority)||'stable',policies:policies.map(p=>p.data as unknown as Policy),schedules,nodeMap,meters:new Map(meters.map(m=>[m.id,m.data])),batches,orders,metrics:new Map(metrics.map(m=>[m.id,m.data])),at:at.getTime()};
}
type Context=Awaited<ReturnType<typeof pmGenerationContext>>;
function mapped(d:{id:string;data:Obj}):Schedule{return {id:d.id,nodeId:str(d.data.nodeId),path:Array.isArray(d.data.path)?d.data.path.map(str):[],discipline:str(d.data.discipline),activity:str(d.data.activity),createdAt:str(d.data.createdAt),anchor:str(d.data.anchor),frequencyUnit:str(d.data.frequencyUnit)};}
export function pmCandidate(c:Context,d:Context['schedules'][number],week:string){
 d={...d,data:definitionAtWeek(d.data,week)};
 const s=mapped(d),e=effectiveSchedule(s,c.policies,c.today),w=weeklyWindow(week,c.firstDay,c.maturityDays,str(d.data.equipmentNumber)),id=batchId(d.id,week);
 const base={id,scheduleId:d.id,definitionVersion:Number(d.data.version)||0,effectiveFrom:str(d.data.effectiveFrom),shiftStarts:Array.isArray(d.data.shiftStarts)?d.data.shiftStarts.map(str):[],maintenanceTypeCode:str(d.data.maintenanceTypeCode)||'MAI-001',riskLevelCode:str(d.data.riskLevelCode),activityCategory:str(d.data.activityCategory),nodeId:s.nodeId,path:s.path,equipmentId:str(d.data.equipmentId),equipmentNumber:str(d.data.equipmentNumber),taskName:str(d.data.taskName),discipline:s.discipline,disciplineRequirements:Array.isArray(d.data.disciplineRequirements)?d.data.disciplineRequirements:[],activity:s.activity,taskCode:str(d.data.taskCode),taskVersion:Number(d.data.taskVersion),releaseId:str(d.data.releaseId),durationMinutes:Number(d.data.durationMinutes),machineState:str(d.data.machineState),pmActivityMode:str(d.data.pmActivityMode),endState:str(d.data.endState),frequencyUnit:s.frequencyUnit,frequency:Number(d.data.frequency),allowSharedExecution:d.data.allowSharedExecution===true,anchor:e.anchor,earlyDays:typeof d.data.earlyDays==='number'?d.data.earlyDays:null,lateDays:typeof d.data.lateDays==='number'?d.data.lateDays:null,anchorMode:str(d.data.anchorMode)||'calendar',triggerMode:str(d.data.triggerMode)||'calendar',triggerRules:Array.isArray(d.data.triggerRules)?d.data.triggerRules:[],weekStart:w.start,weekEnd:w.end,windowName:w.name,windowKey:w.key,timeZone:c.zone,maturesOn:w.maturesOn};
 const active=e.status==='active'&&s.path.length>0&&s.path.every((n,i)=>c.nodeMap.has(n)&&c.nodeMap.get(n)?.status!=='inactive'&&(i===0||str(c.nodeMap.get(n)?.parentId)===s.path[i-1]));
 if(!active)return {...base,occurrences:[],blocker:'Schedule or equipment hierarchy not active',eligible:false};
 const advanced=base.anchorMode!=='calendar'||base.triggerMode!=='calendar';
 if(advanced){
  if(e.anchor>w.end)return {...base,occurrences:[],blocker:'',eligible:false};
  if(week!==c.next&&week!==c.current)return {...base,occurrences:[],blocker:'Advanced recurrence is evaluated for current or next maintenance week only',eligible:false};
  if(week===c.current&&c.batches.some(b=>b.data.scheduleId===d.id&&str(b.data.weekStart)>week&&b.data.status!=='withdrawn'))return {...base,occurrences:[],blocker:'A later batch already exists for this advanced schedule; reconcile it before current-week catch-up',eligible:false};
  const prior=c.batches.filter(b=>b.data.scheduleId===d.id&&str(b.data.weekStart)<week&&b.data.status!=='withdrawn').sort((a,b)=>str(b.data.weekStart).localeCompare(str(a.data.weekStart)));
  const latest=prior[0],last=Array.isArray(latest?.data.occurrences)?latest.data.occurrences.filter(isObj)[0]:undefined;
  let due=e.anchor;
  if(latest){
   const ids=Array.isArray(latest.data.workOrderIds)?latest.data.workOrderIds.map(str):[],orders=c.orders.filter(o=>ids.includes(o.id));
   if(latest.data.status!=='called'||!ids.length||orders.length!==ids.length||orders.some(o=>!['closed','cancelled'].includes(str(o.data.status))))return {...base,occurrences:[],blocker:'Previous advanced occurrence must be closed before another call',eligible:false};
   if(base.anchorMode!=='calendar'&&str(latest.data.anchor)===e.anchor){
    let reference=str(latest.data.calledAt);
    if(base.anchorMode==='completion'){
     const evidence=orders.flatMap(o=>{const occurrences=Array.isArray(o.data.pmOccurrences)?o.data.pmOccurrences.filter(isObj):[],execution=isObj(o.data.taskExecution)?o.data.taskExecution:{};return occurrences.filter(x=>x.scheduleId===d.id).map(x=>{const v=execution[str(x.taskId)];return isObj(v)&&v.status==='completed'?str(v.completedAt):'';});});
     reference=evidence.sort().at(-1)||'';
     if(!reference)return {...base,occurrences:[],blocker:'Previous occurrence has no completed execution; reset or recover explicitly',eligible:false};
    }
    if(!Number.isFinite(Date.parse(reference)))return {...base,occurrences:[],blocker:'Previous recurrence reference missing',eligible:false};
    due=nextRelativeDue(localDate(new Date(reference),c.zone),s.frequencyUnit,base.frequency);
   }
  }
  const calendarDue=base.anchorMode==='calendar'?forecast({id:d.id,anchor:e.anchor,frequencyUnit:s.frequencyUnit,frequency:base.frequency},week,c.firstDay,c.maturityDays,c.zone).occurrences[0]?.dueDate||'':due<=w.end?due:'';
  const previous=last&&Array.isArray(last.metricEvidence)?last.metricEvidence.filter(isObj):[];
  const values=base.triggerRules.filter(isObj).map(rule=>{const r=rule as unknown as TriggerRule,p=previous.find(x=>x.metricId===r.metricId),m=c.metrics.get(r.metricId);return {metricId:r.metricId,...evaluateTrigger(r,m as unknown as Measurement|undefined,c.at,Number(p?.version)||0,r.operator==='delta'&&typeof p?.value==='number'?p.value:null)};});
  if(base.triggerMode!=='calendar'&&(!values.length||values.some(v=>!v.known)))return {...base,occurrences:[],blocker:'Missing or stale configured measurement; record a current reading',eligible:false};
  if(!combineTriggers(!!calendarDue,values,base.triggerMode))return {...base,occurrences:[],blocker:'',eligible:false};
  const date=calendarDue&&calendarDue>=w.start?calendarDue:w.start;
  const key=base.anchorMode!=='calendar'?'relative:'+due:'advanced:'+week;
  return {...base,occurrences:[{id:occurrenceId(d.id,key),dueDate:date,dueAt:null,localTime:null,scheduledStart:w.start,scheduledEnd:w.end,originalDueDate:calendarDue||date,metricEvidence:values}],blocker:'',eligible:c.today>=w.maturesOn};
 }
 if(s.frequencyUnit==='operating_hour'){
  if(week!==c.next&&week!==c.current)return {...base,occurrences:[],blocker:'Counter thresholds are evaluated for current or next maintenance week only',eligible:false};
  if(week===c.current&&c.batches.some(b=>b.data.scheduleId===d.id&&str(b.data.weekStart)>week&&b.data.status!=='withdrawn'))return {...base,occurrences:[],blocker:'A later meter batch already exists; reconcile it before current-week catch-up',eligible:false};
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
 try{const result=forecast({id:d.id,anchor:e.anchor,frequencyUnit:s.frequencyUnit,frequency:Number(d.data.frequency),shiftStarts:Array.isArray(d.data.shiftStarts)?d.data.shiftStarts.map(str):undefined,earlyDays:typeof d.data.earlyDays==='number'?d.data.earlyDays:undefined,lateDays:typeof d.data.lateDays==='number'?d.data.lateDays:undefined},week,c.firstDay,c.maturityDays,c.zone);return {...base,...result,eligible:!result.blocker&&result.occurrences.length>0&&(week===c.current||week===c.next&&c.today>=w.maturesOn)};}
 catch(e){return {...base,occurrences:[],blocker:e instanceof Error?e.message:'Invalid recurrence',eligible:false};}
}
export function pmCarryCandidate(c:Context,d:Context['schedules'][number],week:string,batches:Awaited<ReturnType<typeof listDocs>>,orders:Awaited<ReturnType<typeof listDocs>>){
 const p=pmCandidate(c,d,week);
 if(p.blocker||p.occurrences.length||week!==c.next||c.today<p.maturesOn)return null;
 const source=latestCarrySource(d.id,batches,orders,week,c.today,c.zone);
 if(!source||!sameDefinition(source.batch.data,p))return null;
 return {...p,id:carryBatchId(d.id,week),kind:'carry_forward',sourceBatchId:source.batch.id,sourceWorkOrderId:source.workOrderId,eligible:true,occurrences:[{id:retryId(source.originalId,week),dueDate:week,dueAt:null,localTime:null,scheduledStart:week,scheduledEnd:p.weekEnd,originalOccurrenceId:source.originalId,originalDueDate:source.originalDueDate,attempt:source.attempt}]};
}
export async function stagePmWeek(orgId:string,week:string,mode:'manual'|'automatic'|'observe',actor:string,deadline=Date.now()+40000,authorize?:()=>Promise<void>){
 return withLock(orgId,'maintenance_pm_lifecycle',async()=>{
 const c=await pmGenerationContext(orgId),w=weeklyWindow(week,c.firstDay,c.maturityDays,'');
 if(!(mode==='manual'&&week===c.current)&&(mode==='observe'?c.calling!=='manual':c.calling!==mode))throw new HttpError(409,'PM setup is configured for '+c.calling+' staging');
 if(!manualPmWeekAllowed(c.today,week,c.firstDay,c.maturityDays,mode,c.calling))throw new HttpError(409,'Choose the current maintenance week for manual staging, or the matured next maintenance week.');
 if(authorize)await authorize();
 const batches=c.batches,orders=c.orders,expectations=await listDocs(root(orgId)+'/maintenance_pm_expectations'),expectedIds=new Set(expectations.map(d=>d.id));
 const existing=new Set(batches.filter(d=>d.data.weekStart===week&&d.data.status!=='withdrawn').map(d=>d.id)),existingSchedules=new Set(batches.filter(d=>d.data.weekStart===week&&d.data.status!=='withdrawn').map(d=>str(d.data.scheduleId)));
 // Durable scan cursor for manual/automatic staging and observation. A crash before checkpointing
 // replays idempotent writes; a completed pass resets for new or changed schedules.
 const cursorPath=root(orgId)+'/maintenance_pm_generation_progress/'+week+'_'+mode;
 const prior=await getDoc(cursorPath);
 let last=str(prior?.data.cursor),created=0,skipped=0,blocked=0,carried=0,expected=0,complete=true;
 const candidates=[...c.schedules].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).filter(d=>d.id>last);
 for(const d of candidates){
  if(Date.now()>deadline-2000){complete=false;break;}
  last=d.id;
  const regular=pmCandidate(c,d,week);if(existingSchedules.has(d.id)){skipped++;continue;}
  const p=regular.occurrences.length||mode==='observe'?regular:pmCarryCandidate(c,d,week,batches,orders)||regular;if(existing.has(p.id)){skipped++;continue;}
  if(p.blocker){if(p.blocker!=='Schedule or equipment hierarchy not active')blocked++;continue;}if(!p.eligible)continue;
  // Keep first observed eligible definition for this schedule/week. Later configuration does not rewrite the evidence.
  if(!expectedIds.has(p.id)){
    const saved=await writeDoc(root(orgId)+'/maintenance_pm_expectations/'+p.id,{...p,observedAt:nowIso(),observedBy:actor,observationMode:mode},{exists:false});
    if(saved){expectedIds.add(p.id);expected++;}else if(!await getDoc(root(orgId)+'/maintenance_pm_expectations/'+p.id))throw new Error('Could not preserve matured PM expectation');
  }
  if(mode==='observe')continue;
  const old=batches.find(b=>b.id===p.id&&b.data.status==='withdrawn');
  if(await writeDoc(root(orgId)+'/maintenance_pm_batches/'+p.id,{...p,status:'staged',stagedAt:nowIso(),stagedBy:actor,stagingMode:mode,...(old?{revision:Number(old.data.revision)||0}:{})},old?{updateTime:old.updateTime}:{exists:false})){created++;if('kind' in p&&p.kind==='carry_forward')carried++;}else skipped++;
 }
 if(!await writeDoc(cursorPath,{cursor:complete?'':last,week,mode,complete,updatedAt:nowIso()}))throw Error('Could not checkpoint PM generation progress; retry safely');
 return {created,skipped,blocked,carried,expected,complete,week};
 });
}
export async function sweepPmGeneration(deadline:number){
 const result={organizations:0,created:0,called:0,orders:0,blocked:0,failed:0,complete:true};
 const statePath='system/maintenance_pm_generation_state',prior=await getDoc(statePath),cursor=str(prior?.data.cursor);let resume='';
 const orgs=(await listDocs('organizations')).filter(o=>isObj(o.data.modules)&&o.data.modules.MNT===true&&!['suspended','pending_approval','rejected'].includes(str(o.data.status))).map(o=>o.id).sort();
 for(const id of orgs.filter(id=>!cursor||id>=cursor)){
  if(Date.now()>deadline-5000){result.complete=false;resume=id;break;}
  try{
   const setup=await getDoc(root(id)+'/maintenance_pm_settings/default');if(!setup||!['automatic','manual'].includes(str(setup.data.calling)))continue;
   const c=await pmGenerationContext(id),w=weeklyWindow(c.next,c.firstDay,c.maturityDays,'');if(c.today<w.maturesOn)continue;
   const phasePath=root(id)+'/maintenance_pm_generation_progress/'+c.next+'_automatic_phase';
   const phase=c.calling==='automatic'?await getDoc(phasePath):null;
   if(c.calling!=='automatic'||phase?.data.phase!=='call'){
    const r=await stagePmWeek(id,c.next,c.calling==='automatic'?'automatic':'observe','system:maintenance-pm',deadline);
    result.created+=r.created;result.blocked+=r.blocked;
    if(!r.complete){result.complete=false;resume=id;break;}
    if(c.calling==='automatic'&&!await writeDoc(phasePath,{week:c.next,phase:'call',updatedAt:nowIso()}))throw Error('Could not preserve PM call phase');
   }
   if(c.calling==='automatic'){
    if(Date.now()>=deadline-5000){result.complete=false;resume=id;break;}
    const {callPmWeek}=await import('./preventiveMaintenanceCall');
    const called=await callPmWeek(id,c.next,'automatic','system:maintenance-pm',deadline);
    result.called+=called.called;result.orders+=called.orders;result.blocked+=called.blocked;
    if(!called.complete){result.complete=false;resume=id;break;}
    if(!await writeDoc(phasePath,{week:c.next,phase:'stage',updatedAt:nowIso()}))throw Error('Could not reset PM call phase');
   }
   result.organizations++;
  }catch(e){result.failed++;console.warn('PM generation staging failed',id,e);}
 }
 await writeDoc(statePath,{cursor:resume,lastCompletedAt:nowIso(),lastResult:result});
 return result;
}
