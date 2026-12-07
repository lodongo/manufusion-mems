import {str,isObj,type Obj} from './core';
import {midnight} from './maintenanceAnalyticsCalendar';
import {addDays} from './preventiveMaintenanceCore';
const obj=(x:unknown):Obj=>isObj(x)?x:{};
const rows=(x:unknown):Obj[]=>Array.isArray(x)?x.filter(isObj):[];
/** Only an unstarted, unassigned call whose original planning interval is no longer
 * available may be omitted from NEW planning. It remains open and overdue, not executed
 * or closed. Existing windows, execution and paper custody are never ignored. */
export function pmPastUnassigned(d:Obj,taskId:string,zone:string,now=Date.now()){
 if(d.source!=='preventive_maintenance'||obj(d.pmPaper).issuedAt)return false;
 const e=obj(obj(d.taskExecution)[taskId]);
 if(e.startedAt||e.status||e.windowId||obj(d.taskWindows)[taskId]||d.windowId)return false;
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
 const omitted=new Set(rows(d.assessmentTasks).filter(t=>pmPastUnassigned(d,str(t.id),zone,now)).map(t=>str(t.id)));
 return {...d,assessmentTasks:rows(d.assessmentTasks).filter(t=>!omitted.has(str(t.id))),pmOccurrences:rows(d.pmOccurrences).filter(o=>!omitted.has(str(o.taskId)||str(o.id)))};
}
