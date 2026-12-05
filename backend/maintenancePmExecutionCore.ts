import {localDay} from './maintenanceAnalyticsCalendar';
import {rescheduleMissed,type FrequencyUnit} from './preventiveMaintenanceCore';
export type MachineState='run'|'non_run'|'unknown';
export function verifyMachineState(required:string,actual:string,exceptionOpen:boolean){
 if(exceptionOpen)throw Error('Resolve the reported equipment-state exception before starting or completing the task.');
 if(!['run','non_run'].includes(required)||actual!==required)throw Error('Equipment is not in its planned state. Do not start; report the exception.');
}
export function validateMachineException(required:string,actual:string,reason:string){
 if(!['run','non_run'].includes(required)||!['run','non_run','unknown'].includes(actual)||actual===required)throw Error('Select the observed state that differs from the required machine state, or unknown.');
 if(reason.trim().length<10||reason.length>1000)throw Error('Enter an explanation of 10–1000 characters.');
}
/** Physical completion is distinct from administrative feedback. The start is immutable.
 * A manual duration represents elapsed minutes anchored to that recorded start. */
export function pmFinishTiming(startedAt:string,mode:unknown,capturedAt:unknown,minutes:unknown,recordedAt:string){
 const start=Date.parse(startedAt), now=Date.parse(recordedAt), click=typeof capturedAt==='string'?Date.parse(capturedAt):NaN;
 if(!Number.isFinite(start)||!Number.isFinite(now)||!Number.isFinite(click)||click<start||click>now+5000||now-click>15*60000)throw Error('End timestamp is invalid or expired. Check the device clock and select End again.');
 if(mode!=='timestamp'&&mode!=='duration')throw Error('Choose timestamp confirmation or duration in minutes.');
 const acceptedClick=Math.min(click,now);
 let end=acceptedClick, actualMinutes=Math.max(1,Math.round((acceptedClick-start)/60000));
 if(mode==='duration'){
  if(typeof minutes!=='number'||!Number.isInteger(minutes)||minutes<1||minutes>525600)throw Error('Enter a positive whole-minute duration.');
  end=start+minutes*60000;
  if(end>acceptedClick)throw Error('Duration cannot exceed the elapsed time since the recorded start.');
  actualMinutes=minutes;
 }
 if(actualMinutes>525600)throw Error('Actual duration exceeds the supported limit.');
 return {actualEndAt:new Date(end).toISOString(),actualMinutes,mode,capturedAt:new Date(click).toISOString(),recordedAt};
}
export type Outcome='not_generated'|'not_called'|'awaiting_execution'|'in_progress'|'exception_open'|'overdue'|'missed_closed'|'partial'|'completed_on_time'|'completed_late'|'completion_unverified'|'link_missing';
export function occurrenceOutcome(v:{called:boolean;linked:boolean;orderStatus:string;taskStatus:string;completedAt:string;exceptionOpen:boolean;scheduledEnd:string;today:string;zone:string}):Outcome{
 if(!v.called)return 'not_called';
 if(!v.linked)return 'link_missing';
 if(v.taskStatus==='completed'){
  const at=Date.parse(v.completedAt);if(!Number.isFinite(at))return 'completion_unverified';
  return localDay(at,v.zone)<=v.scheduledEnd?'completed_on_time':'completed_late';
 }
 if(v.taskStatus==='partial')return 'partial';
 if(v.taskStatus==='not_executed'||['closed','cancelled'].includes(v.orderStatus))return 'missed_closed';
 if(v.exceptionOpen)return 'exception_open';
 if(v.scheduledEnd<v.today)return 'overdue';
 if(['in_progress','awaiting_feedback','blocked'].includes(v.taskStatus))return 'in_progress';
 return 'awaiting_execution';
}
export function carryForwardEligible(outcome:Outcome,unit:string,frequency:number,scheduledEnd:string,today:string){return (outcome==='missed_closed'||outcome==='partial')&&scheduledEnd<today&&Number.isInteger(frequency)&&frequency>0&&rescheduleMissed(unit as FrequencyUnit,frequency);}
export function complianceSummary(rows:{outcome:Outcome;scheduledEnd:string}[],today:string){
 const due=rows.filter(r=>r.scheduledEnd<today&&r.outcome!=='link_missing'&&r.outcome!=='completion_unverified'),onTime=due.filter(r=>r.outcome==='completed_on_time').length,completed=due.filter(r=>r.outcome==='completed_on_time'||r.outcome==='completed_late').length;
 return {total:rows.length,due:due.length,onTime,completed,compliance:due.length?100*onTime/due.length:null,completionRate:due.length?100*completed/due.length:null,unverified:rows.filter(r=>['link_missing','completion_unverified'].includes(r.outcome)).length};
}
