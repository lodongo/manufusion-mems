import {HttpError,str,type Obj} from './core';
export const isBreakdown=(d:Obj)=>str(d.maintenanceTypeCode)==='MAI-006'||str(d.maintenanceTypeLabel).trim().toLowerCase()==='breakdown maintenance';
export function closureThreshold(value:unknown):number|null{if(value===null||value===undefined||value==='')return null;const n=Number(value);if(!Number.isInteger(n)||n<1||n>525600)throw new HttpError(400,'Enter an RCA threshold from 1 to 525600 minutes, or disable the threshold.');return n;}
const timestamp=(v:unknown,label:string)=>{const s=str(v);if(!s)return '';const n=Date.parse(s);if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/.test(s)||!Number.isFinite(n))throw new HttpError(400,'Enter a valid date and time for '+label+'.');return new Date(n).toISOString();};
function pair(a:unknown,b:unknown,label:string,required:boolean){const start=timestamp(a,label+' start'),end=timestamp(b,label+' end');if((!!start!==!!end)||required&&!start)throw new HttpError(400,'Enter both '+label+' start and end date/time.');if(start&&end<start)throw new HttpError(400,label+' end cannot precede start.');return {start,end};}
export function validateClosureFeedback(wo:Obj,input:Obj,threshold:number|null,started:boolean,now:string){
 const reason=str(input.reason).trim().slice(0,2000);if(reason.length<10)throw new HttpError(400,'Enter a closure reason of at least 10 characters.');
 const scheduled=pair(wo.windowStart||input.scheduledStartAt,wo.windowEnd||input.scheduledEndAt,'Scheduled',false);
 const actual=pair(input.actualStartAt,input.actualEndAt,'Actual work',started);
 if(!started&&(actual.start||actual.end))throw new HttpError(400,'No work started; leave actual work dates blank.');
 const machine=pair(input.machineStopAt,input.machineStartAt,'Machine downtime',isBreakdown(wo));
 if((actual.end&&actual.end>now)||(machine.end&&machine.end>now))throw new HttpError(400,'Actual work end and machine restart cannot be in the future.');
 const downtimeMinutes=machine.start?(Date.parse(machine.end)-Date.parse(machine.start))/60000:null;
 return {reason,scheduledStartAt:scheduled.start,scheduledEndAt:scheduled.end,scheduledStartDate:str(wo.scheduledStart),scheduledEndDate:str(wo.scheduledEnd),actualStartAt:actual.start,actualEndAt:actual.end,machineStopAt:machine.start,machineStartAt:machine.end,downtimeMinutes,rcaThresholdMinutes:threshold,rcaRequired:threshold!==null&&downtimeMinutes!==null&&downtimeMinutes>threshold,workStarted:started};
}
export function publishedClosureRca(d:Obj,woCode:string){const trigger=d.trigger&&typeof d.trigger==='object'&&!Array.isArray(d.trigger)?d.trigger as Obj:{};return d.subtypeCode==='RCA'&&d.status==='published'&&trigger.verification==='linked'&&trigger.typeCode==='MNT_BREAKDOWN'&&trigger.recordId===woCode;}
