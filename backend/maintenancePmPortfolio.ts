import {str,isObj,listDocs,HttpError,type Doc,type Obj} from './core';
import {type OrgContext} from './guards';
import {canAt,scopeOf} from './access';
import {capacityContext,personnelRecommendations} from './maintenanceCapacity';
import {pmPersonnelPolicy} from './maintenancePmPersonnelPolicy';
import {unwindowedPmBookings,rolesCovered,type PersonBooking} from './maintenancePmPersonnelCore';
import {midnight} from './maintenanceAnalyticsCalendar';
import {availability,ruleAt,inZoneDay} from './maintenanceCapacityCore';
import {planningLeaveConflicts,personnelSlots} from './maintenancePmPortfolioCore';
import {addDays} from './preventiveMaintenanceCore';
import {candidateSlots,rankDemands,type Demand,type Availability} from './maintenancePmPortfolioCore';
const arr=(x:unknown)=>Array.isArray(x)?x.filter(isObj):[];
const obj=(x:unknown)=>isObj(x)?x:{};
const texts=(x:unknown)=>Array.isArray(x)?x.map(str).filter(Boolean):[];
export async function proposePmWeek(ctx:OrgContext,week:string,zone:string){
 const root='organizations/'+ctx.orgId,scope=await scopeOf(ctx),start=midnight(week,zone),end=midnight(addDays(week,7),zone),now=Date.now(),deadline=now+18000;
 const [orders,windows,raw,policy]=await Promise.all([listDocs(root+'/work_orders'),listDocs(root+'/maintenance_windows'),listDocs(root+'/maintenance_pm_production_availability'),pmPersonnelPolicy(ctx.orgId)]);
 const intervals:Availability[]=raw.filter(d=>d.data.status==='confirmed'&&d.data.week===week&&canAt(ctx,'MNT.view',texts(d.data.path),scope)).map(d=>({id:d.id,equipmentId:str(d.data.equipmentId),state:str(d.data.machineState),start:Date.parse(str(d.data.start)),end:Date.parse(str(d.data.end)),reference:str(d.data.reference)})).filter(x=>Number.isFinite(x.start)&&x.end>x.start);
 const occupied=windows.filter(w=>!['superseded','cancelled','rejected','draft','completed'].includes(str(w.data.status))).map(w=>({equipmentId:str(w.data.equipmentId),start:Date.parse(str(w.data.start)),end:Date.parse(str(w.data.end))})).filter(w=>w.equipmentId&&Number.isFinite(w.start)&&w.end>w.start);
 const demands:Array<Demand&{wo:Doc;task:Obj;title:string;equipmentName:string;ready:boolean;verified:Obj}>=[];
 for(const wo of orders){
  const w=wo.data;if(w.source!=='preventive_maintenance'||!['planning','plan_ready','released','scheduled','in_progress'].includes(str(w.status))||obj(w.earlyClosureRequest).at||!canAt(ctx,'MNT.view',texts(w.path),scope)||!canAt(ctx,'MNT.WO.plan',texts(w.path),scope))continue;
  for(const task of arr(w.assessmentTasks)){
   const tid=str(task.id),o=arr(w.pmOccurrences).find(o=>(str(o.taskId)||str(o.id))===tid),e=obj(obj(w.taskExecution)[tid]),p=obj(obj(w.taskPlanning)[tid]);
   if(!o||e.startedAt||e.status||str(obj(w.taskWindows)[tid])||(w.windowId&&!Object.keys(obj(w.taskWindows)).length))continue;
   const a=midnight(str(o.scheduledStart),zone),z=midnight(addDays(str(o.scheduledEnd),1),zone);if(!Number.isFinite(a)||!Number.isFinite(z)||z<=start||a>=end)continue;
   const exact=str(o.dueAt),dueAt=exact?Date.parse(exact):null;
   const priority=task.statutory===true||task.mandatoryIndependent===true?1000:0;
   demands.push({id:wo.id+'_'+tid,equipmentId:str(w.unitId),state:str(o.requiredMachineState),start:Math.max(a,start),end:Math.min(z,end),duration:Number(task.hours)*3600000,dueAt,priority:priority+(w.status==='released'?100:0),wo,task,title:str(task.title)||str(task.description),equipmentName:str(w.unitName),ready:['released','scheduled','in_progress'].includes(str(w.status)),verified:obj(obj(p.allocation).pmVerification)});
  }
 }
 demands.sort((a,b)=>Number(!!b.verified.verifiedAt)-Number(!!a.verified.verifiedAt)||rankDemands(a,b));
 const cache=new Map<string,Awaited<ReturnType<typeof capacityContext>>>(),provisional:PersonBooking[]=[],rows:Obj[]=[];let checked=0;
 for(const d of demands){
  const base={id:d.id,code:d.wo.id,taskId:str(d.task.id),title:d.title,equipmentName:d.equipmentName,machineState:d.state,ready:d.ready,estimatedHours:Number(d.task.hours)};
  if(checked>=60||Date.now()>deadline){rows.push({...base,status:'unresolved',reason:'Proposal batch limit reached. Narrow the planning scope or review manually.'});continue;}checked++;
  const verified=!!d.verified.verifiedAt,verifiedStart=Date.parse(str(d.verified.start)),verifiedIds=texts(d.verified.personnel);
  const documented=candidateSlots(verified?{...d,dueAt:verifiedStart}:d,intervals,occupied,now,120),fallback=verified?[]:personnelSlots(d,now,zone,(day)=>midnight(day,zone),addDays).filter(s=>!occupied.some(x=>x.equipmentId===d.equipmentId&&x.start<s.end&&x.end>s.start));const slots=[...documented,...fallback.filter(s=>!documented.some(x=>x.start===s.start))];let found=false;
  for(const slot of slots){
   if(Date.now()>deadline)break;
   const day=new Date(slot.start).toISOString().slice(0,10);let c=cache.get(day);if(!c){c=await capacityContext(ctx,day);cache.set(day,c);}
   const prior=unwindowedPmBookings(orders,c.bookings);
   const r=await personnelRecommendations(ctx,d.wo,d.task,slot.start,slot.end,false,{c,policy,week,strictTarget:true,provisional:[...prior,...provisional]});
   const ids=verified?verifiedIds:r.team?.ids||[];if(!ids.length||ids.length<r.requiredPeople||!rolesCovered(r.people.filter(p=>ids.includes(p.id)),r.requiredRoles)||r.requiredSkills.some(k=>!r.people.some(p=>ids.includes(p.id)&&!p.missing.includes(k)))||ids.some(id=>{const p=r.people.find(p=>p.id===id);return !p||!p.roleEligible||p.available!==true||p.conflict||p.remainingTargetHours===null||p.remainingTargetHours+1e-6<d.duration/3600000;}))continue;
   for(const uid of ids)provisional.push({uid,start:slot.start,end:slot.end,woCode:d.wo.id,taskId:str(d.task.id),final:false,windowId:''});
   occupied.push({equipmentId:d.equipmentId,start:slot.start,end:slot.end});
   rows.push({...base,status:'proposed',start:new Date(slot.start).toISOString(),end:new Date(slot.end).toISOString(),personnel:ids.map(id=>({id,name:r.people.find(p=>p.id===id)?.name||id})),candidates:r.people.filter(p=>p.available===true&&p.roleEligible&&!p.conflict&&p.remainingTargetHours!==null&&p.remainingTargetHours+1e-6>=d.duration/3600000).map(p=>({id:p.id,name:p.name,match:p.match,remainingHours:p.remainingTargetHours})),availabilityId:slot.availabilityId,reference:slot.reference,verified,reason:slot.availabilityId?'Confirm the proposed team and interval. Readiness and booking remain separate.':'Personnel-only proposal. Confirm production availability before booking.'});found=true;break;
  }
  if(!found)rows.push({...base,status:'unresolved',reason:!slots.length?'No remaining eligible interval within the occurrence boundaries':'No qualified available team within capacity target in the bounded slot search.'});
 }
 return {week,timeZone:zone,rows,eligible:demands.length,proposed:rows.filter(r=>r.status==='proposed').length,unresolved:rows.filter(r=>r.status==='unresolved').length,checked};
}

/** Scoped weekly workload and leave conflicts; no HR notes or leave type are returned. */
export async function pmPlanningDashboard(ctx:OrgContext,week:string,zone:string){
 const root='organizations/'+ctx.orgId,scope=await scopeOf(ctx),through=addDays(week,6),start=midnight(week,zone),end=midnight(addDays(week,7),zone);
 const [orders,batches,windows,c]=await Promise.all([listDocs(root+'/work_orders'),listDocs(root+'/maintenance_pm_batches'),listDocs(root+'/maintenance_windows'),capacityContext(ctx,week)]);
 const visible=orders.filter(w=>canAt(ctx,'MNT.view',texts(w.data.path),scope)&&!['closed','cancelled'].includes(str(w.data.status))),byId=new Map(visible.map(w=>[w.id,w]));
 const bookings=[...c.bookings,...unwindowedPmBookings(orders,c.bookings)].filter(b=>!b.final&&b.start<end&&b.end>start);
 const names=new Map([...c.artisans,...c.rotaPeople].map(a=>[a.id,a.name]));
 const conflicts=planningLeaveConflicts(bookings.filter(b=>byId.has(b.woCode)),c.approvedLeave,(ms)=>inZoneDay(ms,zone));
 // For allocations without a verified time, flag a potential conflict over the order date range, never assert an actual overlap.
 for(const w of visible){const from=str(w.data.scheduledStart),to=str(w.data.scheduledEnd);if(!from||!to||from>through||to<week)continue;
  for(const [taskId,p] of Object.entries(obj(w.data.taskPlanning))){const a=obj(obj(p).allocation);for(const uid of texts(a.personnel)){if(bookings.some(b=>b.woCode===w.id&&b.taskId===taskId&&b.uid===uid))continue;for(const l of c.approvedLeave.filter(l=>l.uid===uid&&l.start<=to&&l.end>=from&&l.start<=through&&l.end>=week)){conflicts.push({woCode:w.id,taskId,uid,from:l.start,to:l.end,certainty:'potential'});}}}
 }
 const uniqueConflicts=[...new Map(conflicts.map(x=>[[x.woCode,x.taskId,x.uid,x.from,x.to,x.certainty].join('|'),x])).values()].map(x=>({...x,name:names.get(x.uid)||x.uid,title:str(byId.get(x.woCode)?.data.title),source:str(byId.get(x.woCode)?.data.source)}));
 const rows:Obj[]=[],scheduleRows=batches.filter(b=>b.data.weekStart===week&&b.data.status!=='withdrawn'&&canAt(ctx,'MNT.view',texts(b.data.path),scope));
 const windowMap=new Map(windows.map(w=>[w.id,w.data]));
 for(const w of visible.filter(w=>w.data.source==='preventive_maintenance')){
  const d=w.data,occ=arr(d.pmOccurrences).filter(o=>str(o.scheduledStart)<=through&&str(o.scheduledEnd)>=week),tasks=arr(d.assessmentTasks),draft=arr(obj(d.assessmentDraft).tasks);if(!occ.length)continue;
  for(const taskId of [...new Set(occ.map(o=>str(o.taskId)||str(o.id)))]){const t=tasks.find(t=>t.id===taskId)||draft.find(t=>t.id===taskId)||{},o=occ.find(o=>(str(o.taskId)||str(o.id))===taskId)!,p=obj(obj(d.taskPlanning)[taskId]),a=obj(p.allocation),v=obj(a.pmVerification),e=obj(obj(d.taskExecution)[taskId]),bs=bookings.filter(b=>b.woCode===w.id&&b.taskId===taskId),assigned=[...new Set([...texts(a.personnel),...bs.map(b=>b.uid)])],windowId=str(obj(d.taskWindows)[taskId])||str(d.windowId),window=windowMap.get(windowId);
   const from=bs.length?new Date(Math.min(...bs.map(b=>b.start))).toISOString():str(v.start),to=bs.length?new Date(Math.max(...bs.map(b=>b.end))).toISOString():str(v.end);
   const status=['completed','partial','not_executed'].includes(str(e.status))?'returned':window&&['scheduled','authorized','in_progress','completed'].includes(str(window.status))?'scheduled':from&&assigned.length?'planned':'unplanned';
   rows.push({id:w.id+'_'+taskId,code:w.id,taskId,title:str(t.title)||str(t.description)||str(d.title),equipmentName:str(d.unitName),workGroupId:str(d.workGroupId),workGroupName:str(d.workGroupName),discipline:str(t.disciplineCode)||str(d.disciplineCode),scheduleIds:[...new Set(occ.filter(x=>(str(x.taskId)||str(x.id))===taskId).map(x=>str(x.scheduleId)))],dueDate:str(o.dueDate),scheduledStart:str(o.scheduledStart),scheduledEnd:str(o.scheduledEnd),estimatedHours:Number(t.hours)||0,personnel:assigned.map(uid=>({id:uid,name:names.get(uid)||uid})),status,start:from,end:to,day:from?inZoneDay(Date.parse(from),zone):'',legacyDraft:!tasks.length&&!!draft.length,canPlan:canAt(ctx,'MNT.WO.plan',texts(d.path),scope),riskPending:!!d.pmPlanningScope&&!arr(t.risk).length,riskEditable:!!d.pmPlanningScope&&['planning','plan_ready'].includes(str(d.status))&&!windowId&&!e.startedAt&&!e.status,leaveConflict:uniqueConflicts.some(x=>x.woCode===w.id&&x.taskId===taskId)});
  }
 }
 const people=c.artisans.filter(a=>a.paths.some(p=>canAt(ctx,'MNT.WO.plan',p,scope))||ctx.role==='org_super_admin').map(a=>{
  const av=availability(c.rules,a.scopeKeys,week,through,c.approvedLeave.filter(l=>l.uid===a.id),[],c.adjustments),rule=ruleAt(c.rules,a.scopeKeys,week),tz=rule?.values.zone||zone,lo=midnight(week,tz),hi=midnight(addDays(week,7),tz),hours=(b:{start:number;end:number})=>Math.max(0,Math.min(hi,b.end)-Math.max(lo,b.start))/3600000,assigned=bookings.filter(b=>b.uid===a.id),planned=assigned.reduce((n,b)=>n+hours(b),0),pm=assigned.filter(b=>orders.some(w=>w.id===b.woCode&&w.data.source==='preventive_maintenance')).reduce((n,b)=>n+hours(b),0);
  return {id:a.id,name:a.name,groupId:a.groupId,groupName:a.groupName,plannedHours:planned,pmHours:pm,targetHours:av.missingDays?null:av.loadableHours,overplanned:!av.missingDays&&planned>av.loadableHours+1e-6};
 });
 const staged=scheduleRows.filter(b=>b.data.status==='staged'),called=scheduleRows.filter(b=>b.data.status==='called'),unplanned=rows.filter(r=>r.status==='unplanned');
 return {week,through,timeZone:zone,metrics:{staged:staged.length,called:called.length,stagedSchedules:new Set(staged.map(b=>str(b.data.scheduleId))).size,calledSchedules:new Set(called.map(b=>str(b.data.scheduleId))).size,awaitingPlanning:unplanned.length,planned:rows.filter(r=>r.status==='planned'||r.status==='scheduled').length,leaveConflicts:uniqueConflicts.length,overplanned:people.filter(p=>p.overplanned).length},batches:scheduleRows.map(b=>({id:b.id,scheduleId:str(b.data.scheduleId),title:str(b.data.taskName),equipmentName:str(b.data.equipmentNumber),status:str(b.data.status),occurrences:arr(b.data.occurrences).length})),rows,people,leaveConflicts:uniqueConflicts};
}
