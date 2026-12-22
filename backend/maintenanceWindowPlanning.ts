/**
 * Maintenance window planning workspace: loading insight (read), Gantt settings (write) and governed
 * rescheduling (write). Rescheduling never bypasses the window save: the existing save_window path
 * re-validates readiness, PM verified intervals, equipment overlap, capacity and safety, and writes
 * the window audit. PM interval changes are rolled back if the window save is refused.
 */
import {getDoc,listDocs,str,HttpError,nowIso,type Doc,type Obj} from './core';
import type {OrgContext} from './guards';
import {canAt,scopeOf} from './access';
import {commit} from './finCore';
import {WindowStaffingError,capacityContext,personnelRecommendations} from './maintenanceCapacity';
import {availability,ruleAt,inZoneDay} from './maintenanceCapacityCore';
import {getMaintenanceCycle,localDate} from './maintenanceCycle';
import {pmAllocationFindings} from './maintenancePmPersonnelCore';
import {identifier,object,rows,texts} from './maintenanceDomain';
import {normalizeGanttSettings,taskOrderViolations} from '../src/shared/maintenanceWindowPlan';
import {weeklyWindow,civilDate} from './preventiveMaintenanceCore';
import {pmWindowId} from './preventiveMaintenanceCallCore';
import {stepProgress,taskSteps} from '../src/shared/taskSteps';

type Deps={
 windowSave:(ctx:OrgContext)=>Promise<unknown>;
 order:(ctx:OrgContext,code:unknown)=>Promise<Doc>;
 internalOrder:(ctx:OrgContext,code:unknown)=>Promise<Doc>;
 currentWindow:(ctx:OrgContext,id:unknown)=>Promise<Doc>;
 authority:(ctx:OrgContext,wo:Doc,permission:string,gate?:string)=>Promise<void>;
 scheduleGate:(ctx:OrgContext,wo:Doc)=>string;
 event:(ctx:OrgContext,action:string,id:string,details?:string)=>Promise<void>;
 history:(ctx:OrgContext,d:Obj,action:string,note?:string)=>Obj[];
 syncOrderAfter:(ctx:OrgContext,id:string,action:string)=>Promise<unknown>;
};
const root=(ctx:OrgContext)=>'organizations/'+ctx.orgId;
const HOUR=3600000,QUARTER=900000;
const tasksOf=(wo:Doc)=>rows(wo.data.assessmentTasks);
const addDay=(d:string,n:number)=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
const weekOf=(day:string,startDay:number)=>{const dow=new Date(day+'T00:00:00Z').getUTCDay();return addDay(day,-((dow-startDay+7)%7));};
const ACTIVE_WINDOW=['scheduled','authorized','in_progress','completed','draft'];
const userName=async(id:string)=>{const u=await getDoc('users/'+id);return [str(u?.data.firstName),str(u?.data.lastName)].filter(Boolean).join(' ')||id;};

export function isCorrective(wo:Doc){
 const code=str(wo.data.maintenanceCategoryCode);
 return wo.data.source!=='preventive_maintenance'&&(code==='MT03'||(!code&&(str(wo.data.maintenanceSubcategoryCode).startsWith('MT03.')||wo.data.maintenanceTypeCode==='MAI-002')));
}
// A completed checklist is only a preview. Release records the planner's explicit confirmation.
export function confirmedForWindow(wo:Doc){
 return !!str(object(wo.data.readiness).at)&&['released','scheduled','in_progress','completed','verified','closed'].includes(str(wo.data.status));
}
export function correctiveDates(wo:Doc,window:Doc){
 if(!isCorrective(wo)||!confirmedForWindow(wo)||wo.data.unitId!==window.data.equipmentId)return [];
 const start=str(wo.data.scheduledStart),end=str(wo.data.scheduledEnd);
 return Array.from({length:7},(_,i)=>addDay(str(window.data.weekStart),i)).filter(d=>d>=start&&d<=end);
}
export function correctiveWeeks(wo:Doc,firstDay:number){
 const start=str(wo.data.scheduledStart),end=str(wo.data.scheduledEnd),equipmentId=str(wo.data.unitId);
 if(!isCorrective(wo)||!equipmentId)throw new HttpError(409,'Choose a corrective work order with equipment.');
 try{civilDate(start);civilDate(end);if(end<start)throw Error();}catch{throw new HttpError(409,'Set the scheduled start and end dates in Planning first.');}
 const equipmentNumber=str(wo.data.assetTag)||str(wo.data.unitCode)||equipmentId;
 const weeks=[];
 for(let d=start;d<=end;){
  if(weeks.length>=480)throw new HttpError(400,'The schedule exceeds 480 weeks. Check the scheduled dates.');
  const w=weeklyWindow(d,firstDay,0,equipmentNumber),prefix=String(w.week).padStart(2,'0')+'_CM_';
  weeks.push({id:prefix+w.year+'_'+pmWindowId(equipmentId,w.start),title:prefix+equipmentNumber,
   equipmentId,equipmentNumber,equipmentName:str(wo.data.unitName),weekStart:w.start,weekEnd:w.end});
  d=addDay(w.end,1);
 }
 return weeks;
}
// Daily scope is derived from the scheduled range. A weekly parent never
// issues stock, creates task executions or reserves personnel by itself.
export async function openCorrectiveWeeks(ctx:OrgContext,wo:Doc,deps:Deps){
 if(!confirmedForWindow(wo))throw new HttpError(409,'Confirm readiness on the work order before opening its maintenance window.');
 const cycle=await getMaintenanceCycle(ctx),scope=await scopeOf(ctx);
 const weeks=correctiveWeeks(wo,cycle.startDay),path=texts(wo.data.path);
 if(!canAt(ctx,'MNT.view',path,scope))throw new HttpError(403,'Work order access required.');
 const writes=[];
 for(const week of weeks){
  const docPath=root(ctx)+'/maintenance_cm_windows/'+week.id,old=await getDoc(docPath);
  if(old&&(!canAt(ctx,'MNT.view',texts(old.data.path),scope)||old.data.equipmentId!==week.equipmentId))throw new HttpError(403,'Window access required.');
  const ids=texts(old?.data.workOrderIds);
  if(ids.includes(wo.id))continue;
  if(['closed','cancelled'].includes(str(wo.data.status))||object(wo.data.earlyClosureRequest).at)throw new HttpError(409,'This work order is closed to planning.');
  if(!writes.length){
   if(canAt(ctx,'MNT.WO.plan',path,scope))await deps.authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
   else await deps.authority(ctx,wo,'MNT.WO.schedule',deps.scheduleGate(ctx,wo));
  }
  const link={workOrderIds:[...ids,wo.id],updatedAt:nowIso(),updatedBy:ctx.uid};
  writes.push(old?{path:docPath,fields:link,mask:Object.keys(link),updateTime:old.updateTime}:
    {path:docPath,fields:{...week,...link,model:'cm_weekly_planning',path,status:'planning',timeZone:cycle.timeZone,createdBy:ctx.uid,createdAt:link.updatedAt},exists:false});
 }
 if(writes.length){
  await commit(writes);
  await deps.event(ctx,'window.cm_planned',wo.id,weeks.map(w=>w.title+' '+w.weekStart).join(', ').slice(0,900));
 }
 return {windowId:weeks[0].id,windowIds:weeks.map(w=>w.id)};
}
async function weeklyDoc(ctx:OrgContext,id:unknown){
 const key=identifier(id),collection=/^[0-9]{2}_CM_/.test(key)?'maintenance_cm_windows':'maintenance_pm_windows';
 const d=await getDoc(root(ctx)+'/'+collection+'/'+key);
 if(!d||!canAt(ctx,'MNT.view',texts(d.data.path),await scopeOf(ctx)))throw new HttpError(404,'Weekly maintenance window not found.');
 return d;
}

/** Read-only insight for the window workspace: activities, people shifts and loading, equipment loading and settings. */
export async function windowInsight(ctx:OrgContext,deps:Deps){
 const b=ctx.body,kind=str(b.kind)==='weekly'?'weekly':'execution',cycle=await getMaintenanceCycle(ctx),scope=await scopeOf(ctx);
 const allWindows=await listDocs(root(ctx)+'/maintenance_windows');
 let doc:Doc,zone:string,equipmentId:string,weekStart:string,orderIds:string[],path:string[];
 if(kind==='execution'){doc=await deps.currentWindow(ctx,b.windowId);zone=str(doc.data.timeZone)||cycle.timeZone;equipmentId=str(doc.data.equipmentId);path=texts(doc.data.path);orderIds=texts(doc.data.workOrderIds);weekStart=weekOf(str(doc.data.date)||localDate(new Date(str(doc.data.start)),zone),cycle.startDay);}
 else{doc=await weeklyDoc(ctx,b.windowId);zone=str(doc.data.timeZone)||cycle.timeZone;equipmentId=str(doc.data.equipmentId);path=texts(doc.data.path);orderIds=texts(doc.data.workOrderIds);weekStart=str(doc.data.weekStart)||weekOf(cycle.today,cycle.startDay);}
 const days=Array.from({length:7},(_,i)=>addDay(weekStart,i));
 const corrective=doc.data.model==='cm_weekly_planning';
 const wos=(await Promise.all(orderIds.map(id=>deps.internalOrder(ctx,id).catch(()=>null)))).filter((w):w is Doc=>!!w&&canAt(ctx,'MNT.view',texts(w.data.path),scope)&&(!corrective||correctiveDates(w,doc).length>0));
 const children=kind==='execution'?[doc]:allWindows.filter(w=>!['cancelled','superseded','rejected'].includes(str(w.data.status))&&(!corrective||days.includes(str(w.data.date)))&&texts(w.data.workOrderIds).some(id=>wos.some(wo=>wo.id===id)));
 const activities:Obj[]=[];
 for(const wo of wos){const list=tasksOf(wo);list.forEach((t,seq)=>{const tid=str(t.id),exec=object(object(wo.data.taskExecution)[tid]),allocation=object(object(object(wo.data.taskPlanning)[tid]).allocation);
  const child=children.find(w=>rows(object(w.data.schedule).tasks).some(s=>s.woCode===wo.id&&s.taskId===tid&&!s.safety));
  if(kind==='execution'&&!child)return;
  const slot=child?rows(object(child.data.schedule).tasks).find(s=>s.woCode===wo.id&&s.taskId===tid):undefined,base=child?Date.parse(str(child.data.start)):NaN;
  const verified=object(allocation.pmVerification),verifiedAt=Date.parse(str(verified.start));
  const start=slot&&Number.isFinite(base)?base+Number(slot.start)*HOUR:Number.isFinite(verifiedAt)?verifiedAt:null,hours=slot?Math.max(0.25,Number(slot.finish)-Number(slot.start)):Math.max(0.25,Number(t.hours)||0.25);
  const occ=rows(wo.data.pmOccurrences).find(o=>(str(o.taskId)||str(o.id))===tid);
  activities.push({canAllocate:canAt(ctx,'MNT.WO.plan',texts(wo.data.path),scope),...(corrective?{scopeDates:correctiveDates(wo,doc)}:{}),key:wo.id+'_'+tid,woCode:wo.id,taskId:tid,title:str(t.title)||str(t.description)||tid,hours,start,personnel:slot?texts(slot.personnel):texts(allocation.personnel),seq,status:str(exec.status)||(exec.startedAt?'in_progress':slot?'scheduled':start?'verified':'unscheduled'),windowId:child?.id||'',dueDate:str(occ?.dueDate)||str(wo.data.scheduledStart),fixedTime:!!str(occ?.dueAt),pm:wo.data.source==='preventive_maintenance',
   steps:taskSteps(t),stepHours:(Array.isArray(t.subtaskDurations)?t.subtaskDurations:[]).map(Number).slice(0,100),
   stepsDone:Object.values(stepProgress(taskSteps(t),exec.stepChecks).checks).map(c=>({index:c.index,minutes:c.minutes,name:c.name,at:c.at})),stepChecksRequired:exec.stepChecksRequired===true,
   dependsOn:texts(t.dependencies).slice(0,50),performers:texts(exec.performers),actualStart:str(object(exec.pmTiming).actualStartAt)||str(exec.startedAt),actualEnd:str(object(exec.pmTiming).actualEndAt)||str(exec.physicalFinishedAt)||str(exec.completedAt),
   reconciled:exec.reconciled===true,verifiedAt:str(object(object(wo.data.taskVerification)[tid]).at),verifiedBy:str(object(object(wo.data.taskVerification)[tid]).name)});
 });}
 const people=[...new Set(activities.flatMap(a=>texts(a.personnel)))].slice(0,80);
 const c=await capacityContext(ctx,weekStart),from=Date.parse(days[0]+'T00:00:00Z')-14*HOUR,to=Date.parse(days[6]+'T00:00:00Z')+38*HOUR,childIds=new Set(children.map(w=>w.id));
 const wc=path.filter(id=>c.nodes.some(n=>n.id===id&&['work_center','equipment'].includes(str(n.data.level))));
 const windowPaths=new Map(allWindows.map(w=>[w.id,texts(w.data.path)]));
 const peopleOut=await Promise.all(people.map(async uid=>{
  const a=c.artisans.find(x=>x.id===uid)||c.rotaPeople.find(x=>x.id===uid),keys=[...new Set([...(a?.scopeKeys||[]).filter(x=>!x.startsWith('employee:')&&!x.startsWith('group:')),...wc.map(id=>'node:'+id),...(a?.groupId?['group:'+a.groupId]:[]),'employee:'+uid])];
  const leave=c.approvedLeave.filter(l=>l.uid===uid),perDay:Obj={};
  for(const day of days){let shiftHours:number|null=null,loadable:number|null=null,spans:{start:number;end:number}[]=[];
   try{const av=availability(c.rules,keys,day,day,leave,[],c.adjustments);if(!av.missingDays){shiftHours=Math.round(av.netHours*100)/100;loadable=Math.round(av.loadableHours*100)/100;spans=av.net.filter(s=>inZoneDay(s.start,zone)===day||inZoneDay(s.end-1,zone)===day);}}catch{/* no rule */}
   perDay[day]={shiftHours,loadableHours:loadable,spans:spans.map(s=>({start:new Date(s.start).toISOString(),end:new Date(s.end).toISOString()})),leave:leave.some(l=>l.start<=day&&l.end>=day),configured:shiftHours!==null};}
  // Other bookings count for loading; their identity is shown only when the user may view that window.
  const other=c.bookings.filter(x=>x.uid===uid&&!childIds.has(x.windowId)&&x.end>from&&x.start<to).map(x=>{const seen=canAt(ctx,'MNT.view',windowPaths.get(x.windowId)||[],scope);return {start:new Date(x.start).toISOString(),end:new Date(x.end).toISOString(),windowId:seen?x.windowId:'',woCode:seen?x.woCode:''};});
  return {id:uid,name:a?.name||await userName(uid),group:a?.groupName||'',groupId:a?.groupId||'',days:perDay,other};
 }));
 const eqKeys=path.map(id=>'node:'+id),equipmentDays:Obj={};
 for(const day of days){let hours:number|null=null,basis='';const rule=ruleAt(c.rules,eqKeys,day);if(rule&&rule.scope!=='org'){try{const av=availability(c.rules,eqKeys,day,day,[],[],c.adjustments);if(!av.missingDays){hours=Math.round(av.netHours*100)/100;basis='Site / work centre calendar';}}catch{/* no rule */}}equipmentDays[day]={availableHours:hours,basis};}
 const otherEquipment=allWindows.filter(w=>str(w.data.equipmentId)===equipmentId&&!childIds.has(w.id)&&ACTIVE_WINDOW.includes(str(w.data.status))).flatMap(w=>{const s=Date.parse(str(w.data.start)),e=Date.parse(str(w.data.end)),seen=canAt(ctx,'MNT.view',texts(w.data.path),scope);return Number.isFinite(s)&&Number.isFinite(e)&&e>from&&s<to?[{start:new Date(s).toISOString(),end:new Date(e).toISOString(),windowId:seen?w.id:'',title:seen?str(w.data.title):'Other maintenance window'}]:[];});
 const allOrders=await listDocs(root(ctx)+'/work_orders');
 const status=str(doc.data.status),editable=kind==='execution'&&doc.data.model==='equipment_v2'&&!['in_progress','completed','superseded','cancelled','rejected'].includes(status)&&!object(doc.data.finalClosure).at;
 const canPlan=wos.length>0&&wos.every(w=>canAt(ctx,'MNT.WO.schedule',texts(w.data.path),scope)||canAt(ctx,'MNT.WO.plan',texts(w.data.path),scope));
 const canSchedule=wos.length>0&&wos.every(w=>canAt(ctx,'MNT.WO.schedule',texts(w.data.path),scope));
 return {kind,id:doc.id,title:str(doc.data.title),status,timeZone:zone,weekStart,days,start:str(doc.data.start),end:str(doc.data.end),durationHours:Number(doc.data.durationHours)||null,
  equipment:{id:equipmentId,code:str(doc.data.equipmentCode)||str(doc.data.equipmentNumber),name:str(doc.data.equipmentName),days:equipmentDays,other:otherEquipment},
  orders:wos.map(w=>({code:w.id,title:str(w.data.title),status:str(w.data.status),source:str(w.data.source),priority:str(w.data.priority),scheduledStart:str(w.data.scheduledStart),scheduledEnd:str(w.data.scheduledEnd),tasks:tasksOf(w).length,done:tasksOf(w).filter(t=>['completed','partial','not_executed'].includes(str(object(object(w.data.taskExecution)[str(t.id)]).status))).length,
  executed:tasksOf(w).filter(t=>['completed','partial'].includes(str(object(object(w.data.taskExecution)[str(t.id)]).status))).length,reconciled:tasksOf(w).filter(t=>object(object(w.data.taskExecution)[str(t.id)]).reconciled===true).length,verified:tasksOf(w).filter(t=>!!str(object(object(w.data.taskVerification)[str(t.id)]).at)).length,
  safetySigned:!!str(object(w.data.safetySignoff).at),
  breakIns:allOrders.filter(x=>x.data.parentWoCode===w.id&&x.data.breakIn===true).map(x=>({code:x.id,title:str(x.data.title),status:str(x.data.status),workflowLabel:str(x.data.workflowLabel),executed:x.data.executionMode==='executed_break_in',taskId:str(x.data.sourceTaskId)})),windowIds:[...new Set(Object.values(object(w.data.taskWindows)).map(str).filter(Boolean))]})),
  activities,people:peopleOut,childWindows:children.map(w=>({id:w.id,start:str(w.data.start),end:str(w.data.end),status:str(w.data.status)})),
  settings:normalizeGanttSettings(doc.data.ganttSettings,people,Object.fromEntries(wos.map(w=>[w.id,tasksOf(w).map(t=>str(t.id))]))),settingsVersion:Number(doc.data.ganttSettingsVersion)||0,
  canReschedule:editable&&canSchedule,canSchedule,canConfigure:canPlan,
  canVerify:wos.length>0&&wos.some(w=>canAt(ctx,'MNT.WO.technicalApprove',texts(w.data.path),scope)),canBookBreakIn:wos.some(w=>canAt(ctx,'MNT.WO.execute',texts(w.data.path),scope)),
  me:ctx.uid,
  rules:{reschedule:'Applying re-validates readiness, PM verified intervals, equipment overlap, capacity and safety. One person cannot work two activities of the same window at once.'}};
}

/** People who may be registered as critical: allocated to this window's activities (never client-supplied). */
async function windowPeople(ctx:OrgContext,doc:Doc,deps:Deps){
 const out=new Set(rows(object(doc.data.schedule).tasks).flatMap(t=>texts(t.personnel)));
 for(const id of texts(doc.data.workOrderIds).slice(0,120)){const wo=await deps.internalOrder(ctx,id).catch(()=>null);if(!wo)continue;for(const plan of Object.values(object(wo.data.taskPlanning)))for(const p of texts(object(object(plan).allocation).personnel))out.add(p);}
 return [...out];
}

/** Saves the shared Gantt settings of a window (audited). */
export async function windowGanttSettings(ctx:OrgContext,deps:Deps){
 const b=ctx.body,kind=str(b.kind)==='weekly'?'weekly':'execution';
 const doc=kind==='execution'?await deps.currentWindow(ctx,b.windowId):await weeklyDoc(ctx,b.windowId),scope=await scopeOf(ctx),path=texts(doc.data.path);
 if(!canAt(ctx,'MNT.WO.plan',path,scope)&&!canAt(ctx,'MNT.WO.schedule',path,scope))throw new HttpError(403,'Maintenance planning or scheduling authority is required to change the window plan settings.');
 if(Number(b.settingsVersion)!==(Number(doc.data.ganttSettingsVersion)||0))throw new HttpError(409,'Gantt settings changed; reload the window.');
 const allowed=await windowPeople(ctx,doc,deps),allowedTasks:Record<string,string[]>={},dependencies:Record<string,Record<string,string[]>>={};
 for(const id of texts(doc.data.workOrderIds).slice(0,120)){const wo=await deps.internalOrder(ctx,id).catch(()=>null);if(wo){allowedTasks[wo.id]=tasksOf(wo).map(t=>str(t.id));dependencies[wo.id]=Object.fromEntries(tasksOf(wo).map(t=>[str(t.id),texts(t.dependencies)]));}}
 const settings=normalizeGanttSettings(b.settings,allowed,allowedTasks),version=(Number(doc.data.ganttSettingsVersion)||0)+1;
 const violations=taskOrderViolations(settings.taskOrder,dependencies);
 if(violations.length)throw new HttpError(409,'The task sequence breaks technical dependencies: '+violations.slice(0,3).join(' '));
 const collection=kind==='execution'?'maintenance_windows':doc.data.model==='cm_weekly_planning'?'maintenance_cm_windows':'maintenance_pm_windows';
 await commit([{path:root(ctx)+'/'+collection+'/'+doc.id,fields:{ganttSettings:settings,ganttSettingsVersion:version,ganttSettingsAt:nowIso(),ganttSettingsBy:ctx.uid},mask:['ganttSettings','ganttSettingsVersion','ganttSettingsAt','ganttSettingsBy'],updateTime:doc.updateTime}]);
 await deps.event(ctx,'window.gantt_settings',doc.id,JSON.stringify(settings).slice(0,900));
 return {ok:true,settings,settingsVersion:version};
}

/**
 * Applies a planner scenario to one execution window. PM verified intervals move with their activities
 * (same named team; findings advisory), then the normal window save runs. On refusal, PM intervals are restored.
 */
/**
 * Gantt changes save without a confirmation dialog: the audit reason names the Gantt action and the user is recorded
 * by the audit trail. Every other rule of the governed window save still applies.
 */
export const GANTT_SOURCES:Record<string,string>={
 gantt_edit:'Gantt chart: activity start changed by the planner.',
 gantt_optimize:'Gantt chart: plan optimized (people, sequence and critical path).',
 gantt_sequence:'Gantt chart: work order task sequence changed.',
 gantt_settings:'Gantt chart: plan settings applied to the schedule.',
 gantt_apply:'Gantt chart: pending plan changes saved.',
 gantt_undo:'Gantt chart: previous plan restored (undo).',
};
export async function windowReschedule(ctx:OrgContext,deps:Deps){
 const b=ctx.body,w=await deps.currentWindow(ctx,b.windowId),source=str(b.source),reason=str(b.reason).trim()||GANTT_SOURCES[source]||'';
 if(w.data.model!=='equipment_v2')throw new HttpError(409,'Only equipment maintenance windows can be rescheduled here.');
 if(['in_progress','completed','superseded','cancelled','rejected'].includes(str(w.data.status))||object(w.data.finalClosure).at)throw new HttpError(409,'A started, completed or replaced window cannot be rescheduled.');
 if(reason.length<10||reason.length>500)throw new HttpError(400,'Explain the reason for rescheduling (10–500 characters).');
 const sched=rows(object(w.data.schedule).tasks).filter(t=>!t.safety),moves=rows(b.moves);
 if(!moves.length||moves.length>200)throw new HttpError(400,'Move at least one activity.');
 const base=Date.parse(str(w.data.start)),zone=str(w.data.timeZone)||'UTC',starts=new Map<string,number>();
 for(const t of sched)starts.set(str(t.woCode)+'_'+str(t.taskId),base+Number(t.start)*HOUR);
 for(const m of moves){const key=str(m.woCode)+'_'+str(m.taskId),at=Date.parse(str(m.start));
  if(!starts.has(key))throw new HttpError(400,'Move only activities of this window.');
  if(!Number.isFinite(at)||at%QUARTER!==0)throw new HttpError(400,'Activity starts must align to a quarter hour.');
  if(at<Date.now()-5*60000)throw new HttpError(400,'An activity cannot be moved into the past.');
  starts.set(key,at);}
 const ids=texts(w.data.workOrderIds),wos=new Map<string,Doc>();
 for(const id of ids){const wo=await deps.order(ctx,id);await deps.authority(ctx,wo,'MNT.WO.schedule',deps.scheduleGate(ctx,wo));wos.set(id,wo);}
 const hoursOf=(key:string)=>{const t=sched.find(s=>str(s.woCode)+'_'+str(s.taskId)===key);return t?Number(t.finish)-Number(t.start):0;};
 // 1. Move PM verified intervals (same people; availability findings recorded as advisory).
 const restore:{id:string;taskPlanning:Obj}[]=[],changed=new Set<string>();
 for(const m of moves){const key=str(m.woCode)+'_'+str(m.taskId),wo=wos.get(str(m.woCode));if(!wo||wo.data.source!=='preventive_maintenance')continue;
  const tid=str(m.taskId),task=tasksOf(wo).find(t=>str(t.id)===tid),plan=object(object(wo.data.taskPlanning)[tid]),alloc=object(plan.allocation),v=object(alloc.pmVerification);
  if(!task||!str(v.verifiedAt))throw new HttpError(409,wo.id+': verify the PM personnel before rescheduling this activity.');
  const occ=rows(wo.data.pmOccurrences).find(o=>(str(o.taskId)||str(o.id))===tid),start=starts.get(key)!,end=start+Number(task.hours)*HOUR;
  if(occ&&str(occ.dueAt)&&Date.parse(str(occ.dueAt))!==start)throw new HttpError(409,wo.id+': this occurrence has a fixed due time and cannot move.');
  if(occ&&(localDate(new Date(start),zone)<str(occ.scheduledStart)||localDate(new Date(end-1),zone)>str(occ.scheduledEnd)))throw new HttpError(409,wo.id+': the new time falls outside the occurrence interval '+str(occ.scheduledStart)+' – '+str(occ.scheduledEnd)+'.');
  const personnel=texts(alloc.personnel),rec=await personnelRecommendations(ctx,wo,task,start,end,false);
  const named=texts(object(object(wo.data.pmNamedAssignments)[tid]).personnel),findings=pmAllocationFindings(personnel,rec.people,{hours:Number(task.hours),requiredRoles:rec.requiredRoles,requiredSkills:rec.requiredSkills,requiredPeople:rec.requiredPeople,namedTeam:named.length>0&&JSON.stringify([...named].sort())===JSON.stringify([...personnel].sort())});
  if(findings.blockers.length)throw new HttpError(409,findings.blockers.join('; '));
  const current=wos.get(wo.id)!;
  if(!restore.some(r=>r.id===wo.id))restore.push({id:wo.id,taskPlanning:object(current.data.taskPlanning)});
  const taskPlanning={...object(current.data.taskPlanning),[tid]:{...plan,allocation:{...alloc,pmVerification:{...v,start:new Date(start).toISOString(),end:new Date(end).toISOString(),warnings:findings.warnings,plannerAuthoritative:findings.warnings.length>0,rescheduledAt:nowIso(),rescheduledBy:ctx.uid,rescheduleReason:reason}}}};
  await commit([{path:root(ctx)+'/work_orders/'+wo.id,fields:{taskPlanning,updatedAt:nowIso(),history:deps.history(ctx,current.data,'pm.window.rescheduled',w.id+' · '+tid+' → '+new Date(start).toISOString()+' · '+reason)},mask:['taskPlanning','updatedAt','history'],updateTime:current.updateTime}]);
  wos.set(wo.id,(await getDoc(root(ctx)+'/work_orders/'+wo.id))!);changed.add(wo.id);
 }
 // 2. Re-save the window through the governed path with the new offsets.
 const all=[...starts.entries()],minStart=Math.min(...all.map(([,s])=>s)),maxEnd=Math.max(...all.map(([k,s])=>s+hoursOf(k)*HOUR));
 if(maxEnd-minStart>72*HOUR)throw new HttpError(409,'A maintenance window cannot span more than 72 hours. Split the work into another window.');
 const durationHours=Math.min(72,Math.max(0.25,Math.ceil((maxEnd-minStart)/QUARTER)/4)),local=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(minStart)),part=(k:string)=>local.find(p=>p.type===k)?.value||'';
 const manualOffsets=Object.fromEntries(all.map(([k,s])=>[k,Math.round((s-minStart)/QUARTER)/4]));
 try{
  const body:Obj={action:'save_window',windowId:w.id,title:str(w.data.title),equipmentId:str(w.data.equipmentId),date:part('year')+'-'+part('month')+'-'+part('day'),startTime:part('hour')+':'+part('minute'),timeZone:zone,durationHours,workOrderIds:ids,tasks:sched.map(t=>({woCode:str(t.woCode),taskId:str(t.taskId)})),manualOffsets,reason,capacityOverrideReason:str(b.capacityOverrideReason)||'Planner Gantt reschedule: '+reason};
  // Size the window to the levelled plan (dependencies and shared people may push work past the planner's span).
  const preview=await deps.windowSave({...ctx,body:{...body,action:'preview_window'}}) as Obj,needed=Math.ceil((Number(preview.neededHours)||0)*4)/4;
  if(needed>72)throw new HttpError(409,'The levelled plan needs '+needed+' h; a maintenance window cannot exceed 72 hours. Split the work into another window.');
  const result=await deps.windowSave({...ctx,body:{...body,durationHours:Math.max(durationHours,needed)}});
  await deps.event(ctx,'window.rescheduled',w.id,moves.length+' activities · '+(GANTT_SOURCES[source]?source+' · ':'')+reason);
  for(const id of ids)await deps.syncOrderAfter(ctx,id,'window.rescheduled');
  return result;
 }catch(e){
  for(const r of restore){const current=await getDoc(root(ctx)+'/work_orders/'+r.id);if(!current)continue;
   await commit([{path:root(ctx)+'/work_orders/'+r.id,fields:{taskPlanning:r.taskPlanning,updatedAt:nowIso(),history:deps.history(ctx,current.data,'pm.window.reschedule_reverted',w.id)},mask:['taskPlanning','updatedAt','history'],updateTime:current.updateTime}]).catch(()=>undefined);}
  if(changed.size)await deps.event(ctx,'window.reschedule_reverted',w.id,e instanceof Error?e.message.slice(0,500):'refused');
  // Keep the original error for older clients. Opt-in callers get the exact
  // rejected slot and employee only after the normal save has refused the move.
  if(e instanceof WindowStaffingError&&b.explainCapacity===true)
   return {ok:false,capacityIssues:e.issues.slice(0,20),message:e.message};
  throw e;
 }
}
