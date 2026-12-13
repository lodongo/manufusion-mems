import {pmPastUnassigned,pmNeedsPlanning} from './maintenancePmPlanningScope';
import {listDocs,str,isObj,type Obj} from './core';
import {pmPolicy} from './maintenancePmGovernance';
import {canAt,scopeOf} from './access';
import type {OrgContext} from './guards';
import {activeWorkGroupPath} from './maintenanceWorkGroupPolicy';
import {getDoc} from './core';
import {pmGenerationContext} from './preventiveMaintenanceGenerationService';
import {weeklyWindow,addDays} from './preventiveMaintenanceCore';
import {occurrenceDeadline,dashboardMetrics,metricMatch,type DashboardFact} from './maintenancePmDashboardCore';
const obj=(x:unknown):Obj=>isObj(x)?x:{},arr=(x:unknown):Obj[]=>Array.isArray(x)?x.filter(isObj):[],texts=(x:unknown)=>Array.isArray(x)?x.map(str).filter(Boolean):[];
type Fact=DashboardFact&{needsPlanning?:boolean;pastUnassigned?:boolean;pendingCount?:number;overdueCount?:number;orderIds?:string[];windowId?:string;occurrenceCount?:number;taskId:string;taskName:string;equipmentName:string;groupName:string;state:string;workflow:string;dueLabel:string;windowName:string;reason:string;source:string};
export async function pmDashboard(ctx:OrgContext){
 const policy=await pmPolicy(ctx),c=await pmGenerationContext(ctx.orgId),scope=await scopeOf(ctx),root='organizations/'+ctx.orgId,now=Date.now(),week=weeklyWindow(c.today,c.firstDay,c.maturityDays,'').start,last=addDays(week,-7);
 const [expectations,windows,active]=await Promise.all([listDocs(root+'/maintenance_pm_expectations'),listDocs(root+'/maintenance_windows'),getDoc(activeWorkGroupPath(ctx.orgId))]);
 const groupRows=arr(active?.data.groups),windowMap=new Map(windows.map(w=>[w.id,w.data])),orderMap=new Map(c.orders.map(w=>[w.id,w.data])),seen=new Set<string>(),facts:Fact[]=[];
 const candidates:{id:string;data:Obj}[]=[...c.batches.filter(b=>b.data.status!=='withdrawn'),...expectations.map(e=>({id:e.id,data:{...e.data,status:'expected'} as Obj}))];
 for(const b of candidates){
  const d=b.data,wk=str(d.weekStart),path=texts(d.path);if(![week,last].includes(wk)||!canAt(ctx,'MNT.view',path,scope)||policy.rules.dashboard.restricted&&!canAt(ctx,'MNT.PM.dashboard',path,scope))continue;
  for(const o of arr(d.occurrences)){
   const id=str(o.id);if(!id||seen.has(id))continue;
   const linked=texts(d.workOrderIds).map(id=>({id,data:orderMap.get(id)})).find(w=>arr(w.data?.pmOccurrences).some(x=>x.id===id)),w=linked?.data;
   if(w&&!canAt(ctx,'MNT.view',texts(w.path),scope))continue;
   seen.add(id);
   const ref=arr(w?.pmOccurrences).find(x=>x.id===id),taskId=str(ref?.taskId)||id.slice(0,48),e=obj(obj(w?.taskExecution)[taskId]),allocation=obj(obj(obj(w?.taskPlanning)[taskId]).allocation),windowId=str(e.windowId)||str(obj(w?.taskWindows)[taskId])||str(w?.windowId),window=windowMap.get(windowId),selected=!!window&&arr(window.tasks).some(t=>t.woCode===linked?.id&&t.taskId===taskId),status=str(e.status),closed=['closed','cancelled'].includes(str(w?.status)),paperState=obj(w?.pmPaper),paper=paperState.channel==='paper',paperReturned=paper&&!!str(paperState.returnedAt),paperIssued=paper&&!!str(paperState.issuedAt),returned=['completed','partial','not_executed'].includes(status),mobile=!paper&&!!w&&arr(w.assessmentTasks).some(t=>t.id===taskId)&&!!(texts(allocation.personnel).length||texts(e.performers).length),planned=selected&&['scheduled','authorized','in_progress','completed'].includes(str(window?.status)),issued=paperIssued&&!paperReturned||planned&&mobile&&['scheduled','authorized','in_progress'].includes(str(window?.status))&&['scheduled','in_progress'].includes(str(w?.status));
   const group=groupRows.find(g=>texts(g.costCenterIds).some(cc=>path.includes(cc))),equipmentId=str(d.equipmentId),equipment=c.nodeMap.get(equipmentId),groupId=str(w?.workGroupId)||str(group?.id)||'unassigned',groupName=str(w?.workGroupName)||str(group?.name)||'Unassigned Work Group';
   const dueDate=str(o.dueDate),dueAt=str(o.dueAt),scheduledEnd=str(o.scheduledEnd),frequencyUnit=str(d.frequencyUnit),durationMinutes=Number(d.durationMinutes)||0,deadline=occurrenceDeadline({dueDate,dueAt,scheduledEnd,frequencyUnit,durationMinutes},str(d.timeZone)||c.zone);
   facts.push({needsPlanning:!!w&&pmNeedsPlanning(w,taskId,str(d.timeZone)||c.zone,now)&&canAt(ctx,'MNT.WO.plan',texts(w.path),scope),pastUnassigned:!!w&&pmPastUnassigned(w,taskId,str(d.timeZone)||c.zone,now),id,scheduleId:str(d.scheduleId),week:wk,frequencyUnit,dueDate,dueAt,scheduledEnd,durationMinutes,called:d.status==='called',planned,mobile,issued,returned,paperIssued,paperReturned,completed:status==='completed',closed,workOrderId:linked?.id||'',taskId,taskName:str(d.taskName),groupId,groupName,equipmentId,equipmentName:str(equipment?.name)||str(w?.unitName)||str(d.equipmentNumber)||equipmentId,state:status||str(d.status),workflow:str(w?.workflowLabel),dueLabel:dueDate+(str(o.localTime)?' '+str(o.localTime):''),windowName:str(d.windowName),windowId:selected?windowId:'',reason:str(obj(obj(w?.pmTaskExceptions)[taskId]).reason)||str(e.blockReason),source:d.status==='expected'?'Recorded expectation':'Generated occurrence',deadline});
  }
 }
 const groupId=str(ctx.body.groupId),equipmentId=str(ctx.body.equipmentId),metric=str(ctx.body.metric)||'all',page=Math.max(0,Math.min(10000,Math.floor(Number(ctx.body.page)||0)));
 const cohorts=new Map<string,Fact[]>();for(const r of facts.filter(r=>r.called)){const key=r.scheduleId+'|'+r.week;cohorts.set(key,[...(cohorts.get(key)||[]),r]);}for(const group of cohorts.values())if(group.some(r=>!r.planned&&!r.returned&&!r.pastUnassigned&&!r.closed))for(const r of group)if(!r.returned)r.issued=false;
 const groupFacts=facts.filter(r=>!groupId||r.groupId===groupId),filtered=groupFacts.filter(r=>!equipmentId||r.equipmentId===equipmentId);
 const groupIds=[...new Set(facts.map(r=>r.groupId))],equipmentIds=[...new Set(groupFacts.map(r=>r.equipmentId))];
 const scheduleId=str(ctx.body.scheduleId);
 let matched=filtered.filter(r=>(!scheduleId||r.scheduleId===scheduleId)&&metricMatch(r,metric,week,last,now)).sort((a,b)=>a.dueLabel.localeCompare(b.dueLabel)||a.taskName.localeCompare(b.taskName)||a.id.localeCompare(b.id));
 if(metric==='workOrders'){matched=[...new Map(matched.filter(r=>r.workOrderId).map(r=>[r.workOrderId,r])).values()];}
 if(metric==='calledSchedules'){const grouped=new Map<string,Fact>();for(const row of matched){const old=grouped.get(row.scheduleId);const pending=Number(row.needsPlanning===true),overdue=Number(!row.completed&&row.deadline!==null&&row.deadline<=now);if(old){old.occurrenceCount=(old.occurrenceCount||1)+1;old.pendingCount=(old.pendingCount||0)+pending;old.overdueCount=(old.overdueCount||0)+overdue;if(row.workOrderId&&!old.orderIds?.includes(row.workOrderId))old.orderIds=[...(old.orderIds||[]),row.workOrderId];}else grouped.set(row.scheduleId,{...row,occurrenceCount:1,pendingCount:pending,overdueCount:overdue,orderIds:row.workOrderId?[row.workOrderId]:[]});}matched=[...grouped.values()];}
 return {week,last,weekEnd:addDays(week,6),lastEnd:addDays(last,6),timeZone:c.zone,asOf:new Date(now).toISOString(),metrics:dashboardMetrics(filtered,week,last,now),groups:groupIds.map(id=>({id,name:facts.find(r=>r.groupId===id)!.groupName,metrics:dashboardMetrics(facts.filter(r=>r.groupId===id),week,last,now)})).sort((a,b)=>a.name.localeCompare(b.name)),equipment:equipmentIds.map(id=>({id,name:groupFacts.find(r=>r.equipmentId===id)!.equipmentName,metrics:dashboardMetrics(groupFacts.filter(r=>r.equipmentId===id),week,last,now)})).sort((a,b)=>a.name.localeCompare(b.name)),rows:ctx.body.summaryOnly===true?[]:matched.slice(page*50,page*50+50),total:matched.length,page};
}
