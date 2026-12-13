import {str,isObj,type Obj} from './core';
import {midnight} from './maintenanceAnalyticsCalendar';
import {addDays} from './preventiveMaintenanceCore';
const obj=(x:unknown):Obj=>isObj(x)?x:{};
const rows=(x:unknown):Obj[]=>Array.isArray(x)?x.filter(isObj):[];
/** Only an unstarted, unassigned call whose original planning interval is no longer
 * available may be omitted from NEW planning. It remains open and overdue, not executed
 * or closed. Existing windows, execution and paper custody are never ignored. */
export function pmPastUnassigned(d:Obj,taskId:string,zone:string,now=Date.now()){
 if(d.source!=='preventive_maintenance')return false;
 const paper=obj(d.pmPaper),issued=Array.isArray(paper.issuedCheckIds)?paper.issuedCheckIds:null;
 if(paper.issuedAt&&(!issued||rows(d.pmOccurrences).some(o=>(str(o.taskId)||str(o.id))===taskId&&issued.includes(o.id))))return false;
 const e=obj(obj(d.taskExecution)[taskId]);
 if(e.startedAt||e.status||e.windowId||obj(d.taskWindows)[taskId]||(d.windowId&&!Object.keys(obj(d.taskWindows)).length))return false;
 const occurrences=rows(d.pmOccurrences).filter(o=>(str(o.taskId)||str(o.id))===taskId);
 return occurrences.length>0&&occurrences.every(o=>{
  const exact=str(o.dueAt);
  if(exact){const start=Date.parse(exact);return Number.isFinite(start)&&start<now;}
  const end=str(o.scheduledEnd);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(end))return false;
  try{return midnight(addDays(end,1),zone)<=now;}catch{return false;}
 });
}
export function pmStoredZone(d:Obj){return str(obj(d.cycleAdmission).timeZone)||'UTC';}
export function pmPaperPlanningScope(d:Obj,zone:string,now=Date.now()):Obj{
 const issued=obj(d.pmPaper).issuedCheckIds;
 if(Array.isArray(issued)&&obj(d.pmPaper).issuedAt){const included=rows(d.pmOccurrences).filter(o=>issued.includes(o.id));const taskIds=new Set(included.map(o=>str(o.taskId)||str(o.id)));return {...d,pmOccurrences:included,assessmentTasks:rows(d.assessmentTasks).filter(t=>taskIds.has(str(t.id)))};}
 const omitted=new Set(rows(d.assessmentTasks).filter(t=>pmPastUnassigned(d,str(t.id),zone,now)).map(t=>str(t.id)));
 return {...d,assessmentTasks:rows(d.assessmentTasks).filter(t=>!omitted.has(str(t.id))),pmOccurrences:rows(d.pmOccurrences).filter(o=>!omitted.has(str(o.taskId)||str(o.id)))};
}

/** The same planning predicate is used by the work-order links, queue, and planner. */
export function pmNeedsPlanning(d:Obj,taskId:string,zone:string,now=Date.now()){
 if(d.source!=='preventive_maintenance'||!['planning','plan_ready','released','scheduled','in_progress'].includes(str(d.status))||obj(d.earlyClosureRequest).at||obj(d.safetySignoff).at||obj(d.closureFeedback).at)return false;
 const e=obj(obj(d.taskExecution)[taskId]),paper=obj(d.pmPaper);
 if(e.status||e.startedAt||e.windowId||obj(d.taskWindows)[taskId]||(d.windowId&&!Object.keys(obj(d.taskWindows)).length)||paper.issuedAt)return false;
 return rows(d.pmOccurrences).some(o=>(str(o.taskId)||str(o.id))===taskId)&&!pmPastUnassigned(d,taskId,zone,now);
}
