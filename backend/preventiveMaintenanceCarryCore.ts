import {createHash} from 'node:crypto';
import {str,isObj,type Obj} from './core';
import {carryForwardEligible,occurrenceOutcome} from './maintenancePmExecutionCore';
const arr=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const obj=(v:unknown):Obj=>isObj(v)?v:{};
const texts=(v:unknown)=>Array.isArray(v)?v.map(str).filter(Boolean):[];
type Row={id:string;data:Obj};
export function carryBatchId(scheduleId:string,week:string){return createHash('sha256').update(JSON.stringify(['pm_carry',scheduleId,week])).digest('hex');}
export function retryId(original:string,week:string){return createHash('sha256').update(JSON.stringify(['pm_retry',original,week])).digest('hex');}
export function latestCarrySource(scheduleId:string,batches:Row[],orders:Row[],week:string,today:string,zone:string){
 const relevant=batches.filter(b=>b.data.scheduleId===scheduleId&&str(b.data.weekStart)<week).sort((a,b)=>str(b.data.weekStart).localeCompare(str(a.data.weekStart)));
 // A newer ordinary or retry occurrence supersedes older backlog. Do not create competing attempts.
 if(!relevant.length)return null;
 const latest=relevant.filter(b=>b.data.weekStart===relevant[0].data.weekStart);
 if(latest.length!==1||latest[0].data.status!=='called')return null;
 const b=latest[0],occ=arr(b.data.occurrences);if(occ.length!==1)return null;
 const o=occ[0],linked=orders.filter(w=>texts(b.data.workOrderIds).includes(w.id)&&arr(w.data.pmOccurrences).some(p=>p.id===o.id));
 if(linked.length!==1)return null;
 const wo=linked[0];if(!['closed','cancelled'].includes(str(wo.data.status)))return null;
 const ref=arr(wo.data.pmOccurrences).find(p=>p.id===o.id)!,tid=str(ref.taskId)||str(o.id).slice(0,48),e=obj(obj(wo.data.taskExecution)[tid]),ex=obj(obj(wo.data.pmTaskExceptions)[tid]);
 const outcome=occurrenceOutcome({called:true,linked:true,orderStatus:str(wo.data.status),taskStatus:str(e.status),completedAt:str(e.completedAt),exceptionOpen:ex.status==='open',scheduledEnd:str(o.scheduledEnd),today,zone:str(b.data.timeZone)||zone});
 if(!carryForwardEligible(outcome,str(b.data.frequencyUnit),Number(b.data.frequency),str(o.scheduledEnd),today))return null;
 // Incomplete actuals or ambiguous resource reconciliation must use existing closure controls before retry.
 if(!str(o.id)||!str(o.dueDate))return null;
 return {batch:b,occurrence:o,workOrderId:wo.id,originalId:str(o.originalOccurrenceId)||str(o.id),originalDueDate:str(o.originalDueDate)||str(o.dueDate),attempt:(Number(o.attempt)||0)+1};
}
export function sameDefinition(a:Obj,b:Obj){if((str(b.anchorMode)||'calendar')!=='calendar'||(str(b.triggerMode)||'calendar')!=='calendar')return false;return ['nodeId','equipmentId','taskCode','taskVersion','releaseId','anchor','machineState','endState','frequencyUnit','frequency','durationMinutes','discipline','activity','timeZone'].every(k=>a[k]===b[k])&&str(a.pmActivityMode)===str(b.pmActivityMode)&&JSON.stringify(a.path)===JSON.stringify(b.path);}
