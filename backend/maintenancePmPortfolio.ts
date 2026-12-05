import {str,isObj,listDocs,HttpError,type Doc,type Obj} from './core';
import {type OrgContext} from './guards';
import {canAt,scopeOf} from './access';
import {capacityContext,personnelRecommendations} from './maintenanceCapacity';
import {pmPersonnelPolicy} from './maintenancePmPersonnelPolicy';
import {unwindowedPmBookings,rolesCovered,type PersonBooking} from './maintenancePmPersonnelCore';
import {midnight} from './maintenanceAnalyticsCalendar';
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
  const slots=candidateSlots(verified?{...d,dueAt:verifiedStart}:d,intervals,occupied,now,24);let found=false;
  for(const slot of slots){
   if(Date.now()>deadline)break;
   const day=new Date(slot.start).toISOString().slice(0,10);let c=cache.get(day);if(!c){c=await capacityContext(ctx,day);cache.set(day,c);}
   const prior=unwindowedPmBookings(orders,c.bookings);
   const r=await personnelRecommendations(ctx,d.wo,d.task,slot.start,slot.end,false,{c,policy,week,strictTarget:true,provisional:[...prior,...provisional]});
   const ids=verified?verifiedIds:r.team?.ids||[];if(!ids.length||ids.length<r.requiredPeople||!rolesCovered(r.people.filter(p=>ids.includes(p.id)),r.requiredRoles)||r.requiredSkills.some(k=>!r.people.some(p=>ids.includes(p.id)&&!p.missing.includes(k)))||ids.some(id=>{const p=r.people.find(p=>p.id===id);return !p||!p.roleEligible||p.available!==true||p.conflict||p.remainingTargetHours===null||p.remainingTargetHours+1e-6<d.duration/3600000;}))continue;
   for(const uid of ids)provisional.push({uid,start:slot.start,end:slot.end,woCode:d.wo.id,taskId:str(d.task.id),final:false,windowId:''});
   occupied.push({equipmentId:d.equipmentId,start:slot.start,end:slot.end});
   rows.push({...base,status:'proposed',start:new Date(slot.start).toISOString(),end:new Date(slot.end).toISOString(),personnel:ids.map(id=>({id,name:r.people.find(p=>p.id===id)?.name||id})),availabilityId:slot.availabilityId,reference:slot.reference,verified,reason:'Review and adopt the team, then confirm readiness and book the verified interval.'});found=true;break;
  }
  if(!found)rows.push({...base,status:'unresolved',reason:!slots.length?'No compatible documented production interval free of equipment conflict':'No qualified team within capacity target in the bounded slot search.'});
 }
 return {week,timeZone:zone,rows,eligible:demands.length,proposed:rows.filter(r=>r.status==='proposed').length,unresolved:rows.filter(r=>r.status==='unresolved').length,checked};
}
