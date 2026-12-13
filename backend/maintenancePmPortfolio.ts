import {pmPastUnassigned,pmNeedsPlanning} from './maintenancePmPlanningScope';
import {str,isObj,listDocs,getDoc,writeDoc,HttpError,type Doc,type Obj} from './core';
import {createHash,randomUUID} from 'node:crypto';
import {type OrgContext} from './guards';
import {canAt,scopeOf} from './access';
import {capacityContext,personnelRecommendations} from './maintenanceCapacity';
import {pmPersonnelPolicy} from './maintenancePmPersonnelPolicy';
import {unwindowedPmBookings,rolesCovered,suggestTeam,pmAllocationFindings,type PersonBooking} from './maintenancePmPersonnelCore';
import {midnight} from './maintenanceAnalyticsCalendar';
import {availability,ruleAt,inZoneDay} from './maintenanceCapacityCore';
import {planningLeaveConflicts,personnelSlots} from './maintenancePmPortfolioCore';
import {addDays} from './preventiveMaintenanceCore';
import {rankDemands,type Demand} from './maintenancePmPortfolioCore';
const arr=(x:unknown)=>Array.isArray(x)?x.filter(isObj):[];
const obj=(x:unknown)=>isObj(x)?x:{};
const texts=(x:unknown)=>Array.isArray(x)?x.map(str).filter(Boolean):[];
const objectResult=(x:unknown)=>isObj(x)?x:{};
export async function proposePmWeek(ctx:OrgContext,week:string,zone:string,sessionId='',page=0,scheduleId='',personnelPool:string[]=[],namedAssignments:Record<string,string[]>|null=null){
 const root='organizations/'+ctx.orgId,scope=await scopeOf(ctx),start=midnight(week,zone),end=midnight(addDays(week,7),zone),now=Date.now(),deadline=now+18000;
 if(!Number.isInteger(page)||page<0||page>10000||sessionId&&!/^[0-9a-f-]{36}$/.test(sessionId)||!sessionId&&page!==0)throw new HttpError(400,'Invalid planning continuation');
 const id=sessionId||randomUUID(),path=root+'/maintenance_pm_proposal_sessions/'+id;
 let session=sessionId?await getDoc(path):null;
 if(sessionId&&(!session||session.data.owner!==ctx.uid||session.data.week!==week||session.data.zone!==zone||str(session.data.scheduleId)!==scheduleId))throw new HttpError(403,'Planning session unavailable');
 const scopeNow=session?Number(session.data.startedAt):now;
 if(!Number.isFinite(scopeNow)||now-scopeNow>7200000)throw new HttpError(409,'Planning inputs changed or session expired. Generate fresh proposals.');
 const [orders,windows,policy]=await Promise.all([listDocs(root+'/work_orders'),listDocs(root+'/maintenance_windows'),pmPersonnelPolicy(ctx.orgId)]);
 const occupied=windows.filter(w=>!['superseded','cancelled','rejected','draft','completed'].includes(str(w.data.status))).map(w=>({equipmentId:str(w.data.equipmentId),start:Date.parse(str(w.data.start)),end:Date.parse(str(w.data.end))})).filter(w=>w.equipmentId&&Number.isFinite(w.start)&&w.end>w.start);
 const demands:Array<Demand&{wo:Doc;task:Obj;title:string;equipmentName:string;ready:boolean;verified:Obj}>=[];
 for(const wo of orders){
  const w=wo.data;if(w.source!=='preventive_maintenance'||!['planning','plan_ready','released','scheduled','in_progress'].includes(str(w.status))||obj(w.earlyClosureRequest).at||!canAt(ctx,'MNT.view',texts(w.path),scope)||!canAt(ctx,'MNT.WO.plan',texts(w.path),scope))continue;
  for(const task of arr(w.assessmentTasks)){
   const tid=str(task.id),o=arr(w.pmOccurrences).find(o=>(str(o.taskId)||str(o.id))===tid&&(!scheduleId||o.scheduleId===scheduleId)),e=obj(obj(w.taskExecution)[tid]),p=obj(obj(w.taskPlanning)[tid]);
   if(!o||(namedAssignments&&!Object.prototype.hasOwnProperty.call(namedAssignments,wo.id+'_'+tid))||pmPastUnassigned(w,tid,zone,scopeNow)||e.startedAt||e.status||str(obj(w.taskWindows)[tid])||(w.windowId&&!Object.keys(obj(w.taskWindows)).length))continue;
   const a=midnight(str(o.scheduledStart),zone),z=midnight(addDays(str(o.scheduledEnd),1),zone);if(!Number.isFinite(a)||!Number.isFinite(z)||z<=start||a>=end)continue;
   const exact=str(o.dueAt),dueAt=exact?Date.parse(exact):null;
   const priority=task.statutory===true||task.mandatoryIndependent===true?1000:0;
   demands.push({id:wo.id+'_'+tid,equipmentId:str(w.unitId),state:str(o.requiredMachineState),start:Math.max(a,start),end:Math.min(z,end),duration:Number(task.hours)*3600000,dueAt,priority:priority+(w.status==='released'?100:0),wo,task,title:str(task.title)||str(task.description),equipmentName:str(w.unitName),ready:['released','scheduled','in_progress'].includes(str(w.status)),verified:obj(obj(p.allocation).pmVerification)});
  }
 }
 demands.sort((a,b)=>Number(!!b.verified.verifiedAt)-Number(!!a.verified.verifiedAt)||rankDemands(a,b));
 const fingerprint=createHash('sha256').update(JSON.stringify([week,zone,scheduleId,personnelPool,namedAssignments,demands.map(d=>[d.id,d.wo.updateTime]),windows.map(w=>[w.id,w.updateTime]).sort(),policy])).digest('hex');

 if(!sessionId){if(!await writeDoc(path,{owner:ctx.uid,week,zone,scheduleId,fingerprint,startedAt:now},{exists:false}))throw new HttpError(409,'Could not create planning session');session=await getDoc(path);}
 if(!session||session.data.owner!==ctx.uid||session.data.week!==week||session.data.zone!==zone||str(session.data.scheduleId)!==scheduleId)throw new HttpError(403,'Planning session unavailable');
 if(session.data.fingerprint!==fingerprint||now-Number(session.data.startedAt)>7200000)throw new HttpError(409,'Planning inputs changed or session expired. Generate fresh proposals.');
 const planningNow=Number(session.data.startedAt),previous=(await listDocs(path+'/pages')).sort((a,b)=>Number(a.id)-Number(b.id));
 const replay=previous.find(x=>Number(x.id)===page);if(replay)return replay.data.result;
 if(previous.length!==page||previous.some((x,i)=>Number(x.id)!==i))throw new HttpError(409,'Continue the current planning page or generate fresh proposals.');
 const last=previous[page-1]?.data;if(last?.complete===true)throw new HttpError(409,'Planning session complete. Generate fresh proposals if needed.');
 const cache=new Map<string,Awaited<ReturnType<typeof capacityContext>>>(),provisional:PersonBooking[]=[],rows:Obj[]=[];
 for(const old of previous)for(const row of arr(objectResult(old.data.result).rows))if(row.status==='proposed'){
  const demand=demands.find(d=>d.id===row.id),start=Date.parse(str(row.start)),end=Date.parse(str(row.end));if(!demand||!Number.isFinite(start)||!Number.isFinite(end))throw new HttpError(409,'Previous proposal changed. Generate fresh proposals.');
  for(const person of arr(row.personnel))provisional.push({uid:str(person.id),start,end,woCode:demand.wo.id,taskId:str(demand.task.id),final:false,windowId:''});
  occupied.push({equipmentId:demand.equipmentId,start,end});
 }
 let cursor=Number(last?.nextCursor)||0,slotCursor=Number(last?.nextSlot)||0,checked=0;
 for(;cursor<demands.length&&checked<20&&Date.now()<deadline;cursor++,slotCursor=0){
  const d=demands[cursor];
  const base={id:d.id,code:d.wo.id,taskId:str(d.task.id),title:d.title,equipmentName:d.equipmentName,machineState:d.state,ready:d.ready,estimatedHours:Number(d.task.hours)};
  checked++;
  const verifiedIds=texts(d.verified.personnel),named=namedAssignments?.[d.id],verified=!!d.verified.verifiedAt&&(!namedAssignments||JSON.stringify([...verifiedIds].sort())===JSON.stringify([...(named||[])].sort())),verifiedStart=Date.parse(str(d.verified.start));
  const slots=personnelSlots(verified?{...d,dueAt:verifiedStart}:d,planningNow,zone,(day)=>midnight(day,zone),addDays).filter(s=>!occupied.some(x=>x.equipmentId===d.equipmentId&&x.start<s.end&&x.end>s.start));let found=false,fallback:{slot:typeof slots[number];r:Awaited<ReturnType<typeof personnelRecommendations>>;ids:string[];warnings:string[]}|null=null;
  let paused=false;
  for(;slotCursor<slots.length;slotCursor++){
   if(Date.now()>deadline){paused=true;break;}
   const slot=slots[slotCursor];
   const day=inZoneDay(slot.start,zone);let c=cache.get(day);if(!c){c=await capacityContext(ctx,day);cache.set(day,c);}
   const prior=unwindowedPmBookings(orders,c.bookings);
   const r=await personnelRecommendations(ctx,d.wo,d.task,slot.start,slot.end,false,{c,policy,week,strictTarget:false,provisional:[...prior,...provisional]});
   const eligiblePeople=personnelPool.length?r.people.filter(p=>personnelPool.includes(p.id)):r.people;const ids=namedAssignments?(named||[]):verified?verifiedIds:personnelPool.length?suggestTeam(eligiblePeople,r.requiredSkills,r.requiredPeople,r.requiredRoles,d.duration/3600000).ids:r.team?.ids||[];if(!ids.length||ids.length<r.requiredPeople||namedAssignments&&(ids.length!==r.requiredPeople||new Set(ids).size!==ids.length)||!rolesCovered(r.people.filter(p=>ids.includes(p.id)),r.requiredRoles)||r.requiredSkills.some(k=>!r.people.some(p=>ids.includes(p.id)&&!p.missing.includes(k)))||ids.some(id=>{const p=r.people.find(p=>p.id===id);return !p||!p.roleEligible||p.available!==true||p.conflict;})){
    // The planner's named team is authoritative: keep the first interval where the team is a valid work-group team; feasibility gaps become advisory findings.
    if(namedAssignments&&ids.length&&!fallback){const f=pmAllocationFindings(ids,r.people,{hours:Number(d.task.hours),requiredRoles:r.requiredRoles,requiredSkills:r.requiredSkills,requiredPeople:r.requiredPeople,namedTeam:true});if(!f.blockers.length)fallback={slot,r,ids,warnings:f.warnings};}
    continue;
   }
   for(const uid of ids)provisional.push({uid,start:slot.start,end:slot.end,woCode:d.wo.id,taskId:str(d.task.id),final:false,windowId:''});
   occupied.push({equipmentId:d.equipmentId,start:slot.start,end:slot.end});
   rows.push({...base,status:'proposed',start:new Date(slot.start).toISOString(),end:new Date(slot.end).toISOString(),personnel:ids.map(id=>({id,name:r.people.find(p=>p.id===id)?.name||id})),candidates:r.people.filter(p=>p.available===true&&p.roleEligible&&!p.conflict).map(p=>({id:p.id,name:p.name,match:p.match,remainingHours:p.remainingTargetHours})),availabilityId:slot.availabilityId,reference:slot.reference,verified,reason:'Maintenance interval and named personnel checked against capacity.'});found=true;break;
  }
  if(paused)break;
  if(!found&&fallback){const {slot,r,ids,warnings}=fallback;
   for(const uid of ids)provisional.push({uid,start:slot.start,end:slot.end,woCode:d.wo.id,taskId:str(d.task.id),final:false,windowId:''});
   occupied.push({equipmentId:d.equipmentId,start:slot.start,end:slot.end});
   rows.push({...base,status:'proposed',advisory:true,warnings,start:new Date(slot.start).toISOString(),end:new Date(slot.end).toISOString(),personnel:ids.map(id=>({id,name:r.people.find(p=>p.id===id)?.name||id})),candidates:[],availabilityId:slot.availabilityId,reference:slot.reference,verified,reason:'Planner allocation accepted'+(warnings.length?'; advisory: '+warnings.join('; '):'.')});found=true;
  }
  if(!found)rows.push({...base,status:'unresolved',reason:!slots.length?'No remaining eligible interval within the occurrence boundaries':'No available qualified team in this occurrence interval. Check assigned roles, skills, leave, rota or overlapping work; loading targets are advisory.'});
 }
 const complete=cursor>=demands.length,result={week,timeZone:zone,rows,eligible:demands.length,proposed:rows.filter(r=>r.status==='proposed').length,unresolved:rows.filter(r=>r.status==='unresolved').length,checked:cursor,sessionId:id,nextPage:page+1,complete};
 const pagePath=path+'/pages/'+String(page);if(!await writeDoc(pagePath,{result,nextCursor:cursor,nextSlot:slotCursor,complete},{exists:false})){const saved=await getDoc(pagePath);if(saved)return saved.data.result;throw new HttpError(409,'Planning checkpoint could not be saved; retry the same page.');}
 return result;
}

/** Scoped weekly workload and leave conflicts; no HR notes or leave type are returned. */
export async function pmPlanningDashboard(ctx:OrgContext,week:string,zone:string,scheduleId=''){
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
 const rows:Obj[]=[],scheduleRows=batches.filter(b=>b.data.weekStart===week&&b.data.status!=='withdrawn'&&(!scheduleId||b.data.scheduleId===scheduleId)&&canAt(ctx,'MNT.view',texts(b.data.path),scope));
 const windowMap=new Map(windows.map(w=>[w.id,w.data]));
 for(const w of visible.filter(w=>w.data.source==='preventive_maintenance')){
  const d=w.data,occ=arr(d.pmOccurrences).filter(o=>str(o.scheduledStart)<=through&&str(o.scheduledEnd)>=week&&(!scheduleId||o.scheduleId===scheduleId)),tasks=arr(d.assessmentTasks),draft=arr(obj(d.assessmentDraft).tasks);if(!occ.length)continue;
  for(const taskId of [...new Set(occ.map(o=>str(o.taskId)||str(o.id)))]){const t=tasks.find(t=>t.id===taskId)||draft.find(t=>t.id===taskId)||{},o=occ.find(o=>(str(o.taskId)||str(o.id))===taskId)!,p=obj(obj(d.taskPlanning)[taskId]),a=obj(p.allocation),v=obj(a.pmVerification),e=obj(obj(d.taskExecution)[taskId]),bs=bookings.filter(b=>b.woCode===w.id&&b.taskId===taskId),assigned=[...new Set([...texts(a.personnel),...bs.map(b=>b.uid)])],windowId=str(obj(d.taskWindows)[taskId])||str(d.windowId),window=windowMap.get(windowId);
   const from=bs.length?new Date(Math.min(...bs.map(b=>b.start))).toISOString():str(v.start),to=bs.length?new Date(Math.max(...bs.map(b=>b.end))).toISOString():str(v.end);
   const past=pmPastUnassigned(d,taskId,zone),status=['completed','partial','not_executed'].includes(str(e.status))?'returned':past?'overdue':window&&arr(window.tasks).some(t=>t.woCode===w.id&&t.taskId===taskId)&&['scheduled','authorized','in_progress','completed'].includes(str(window.status))?'scheduled':from&&assigned.length?'planned':'unplanned';
   rows.push({id:w.id+'_'+taskId,code:w.id,taskId,title:str(t.title)||str(t.description)||str(d.title),equipmentName:str(d.unitName),workGroupId:str(d.workGroupId),workGroupName:str(d.workGroupName),discipline:str(t.disciplineCode)||str(d.disciplineCode),scheduleIds:[...new Set(occ.filter(x=>(str(x.taskId)||str(x.id))===taskId).map(x=>str(x.scheduleId)))],dueDate:str(o.dueDate),dueAt:str(o.dueAt),localTime:str(o.localTime),scheduledStart:str(o.scheduledStart),scheduledEnd:str(o.scheduledEnd),pastUnassigned:past,needsPlanning:pmNeedsPlanning(d,taskId,zone)&&canAt(ctx,'MNT.WO.plan',texts(d.path),scope),estimatedHours:Number(t.hours)||0,personnel:assigned.map(uid=>({id:uid,name:names.get(uid)||uid})),draftPersonnel:str(obj(obj(d.pmNamedAssignments)[taskId]).commonPlanHash)===str(obj(t.pmCommonResourcePlan).hash)?texts(obj(obj(d.pmNamedAssignments)[taskId]).personnel):[],status,windowId:window&&arr(window.tasks).some(t=>t.woCode===w.id&&t.taskId===taskId)?windowId:'',verified:!!v.verifiedAt,occurrenceCount:occ.filter(x=>(str(x.taskId)||str(x.id))===taskId).length,start:from,end:to,day:from?inZoneDay(Date.parse(from),zone):'',legacyDraft:!tasks.length&&!!draft.length,canPlan:canAt(ctx,'MNT.WO.plan',texts(d.path),scope),riskPending:!!d.pmPlanningScope&&!['completed','partial','not_executed'].includes(str(e.status))&&(!str(t.pmSafetyReviewedAt)||(!str(t.registryTaskId)&&!str(t.pmMasterSafetyReference)&&!str(t.pmEquipmentProgramReference))),riskEditable:!past&&!!d.pmPlanningScope&&['planning','plan_ready'].includes(str(d.status))&&!windowId&&!e.startedAt&&!e.status,leaveConflict:uniqueConflicts.some(x=>x.woCode===w.id&&x.taskId===taskId)});
  }
 }
 const people=c.artisans.filter(a=>a.paths.some(p=>canAt(ctx,'MNT.WO.plan',p,scope))||ctx.role==='org_super_admin').map(a=>{
  const av=availability(c.rules,a.scopeKeys,week,through,c.approvedLeave.filter(l=>l.uid===a.id),[],c.adjustments),rule=ruleAt(c.rules,a.scopeKeys,week),tz=rule?.values.zone||zone,lo=midnight(week,tz),hi=midnight(addDays(week,7),tz),hours=(b:{start:number;end:number})=>Math.max(0,Math.min(hi,b.end)-Math.max(lo,b.start))/3600000,assigned=bookings.filter(b=>b.uid===a.id),planned=assigned.reduce((n,b)=>n+hours(b),0),pm=assigned.filter(b=>orders.some(w=>w.id===b.woCode&&w.data.source==='preventive_maintenance')).reduce((n,b)=>n+hours(b),0);
  return {id:a.id,name:a.name,groupId:a.groupId,groupName:a.groupName,plannedHours:planned,pmHours:pm,targetHours:av.missingDays?null:av.loadableHours,overplanned:!av.missingDays&&planned>av.loadableHours+1e-6};
 });
 const staged=scheduleRows.filter(b=>b.data.status==='staged'),called=scheduleRows.filter(b=>b.data.status==='called'),unplanned=rows.filter(r=>r.needsPlanning===true);
 return {week,through,timeZone:zone,canTestCleanup:ctx.role==='org_super_admin'&&ctx.testMode===true,metrics:{staged:staged.length,called:called.length,stagedSchedules:new Set(staged.map(b=>str(b.data.scheduleId))).size,calledSchedules:new Set(called.map(b=>str(b.data.scheduleId))).size,awaitingPlanning:unplanned.length,planned:rows.filter(r=>r.status==='planned'||r.status==='scheduled').length,leaveConflicts:uniqueConflicts.length,overplanned:people.filter(p=>p.overplanned).length},batches:scheduleRows.map(b=>({id:b.id,scheduleId:str(b.data.scheduleId),title:str(b.data.taskName),equipmentName:str(b.data.equipmentNumber),status:str(b.data.status),occurrences:arr(b.data.occurrences).length})),rows,people,leaveConflicts:scheduleId?uniqueConflicts.filter(c=>rows.some(r=>r.code===c.woCode&&r.taskId===c.taskId)):uniqueConflicts};
}
