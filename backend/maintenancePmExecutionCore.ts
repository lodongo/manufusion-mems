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
/**
 * Physical completion is distinct from administrative feedback.
 *  - timestamp / duration: anchored to the recorded start (the start of the task as pressed).
 *  - start_end, start_duration, end_duration: the executor enters the actual times, also in the past, as long as
 *    the whole execution falls inside the schedule window of the occurrence (hourly slot, shift, day or week) and
 *    does not end in the future. A corrected start is kept next to the recorded start for audit.
 */
export type TimingWindow={start:number;end:number;label:string};
export type PmTiming={actualStartAt:string;actualEndAt:string;actualMinutes:number;mode:string;capturedAt:string;recordedAt:string;recordedStartAt:string;startCorrected:boolean;window:{start:string;end:string;label:string}|null};
export function pmFinishTiming(startedAt:string,mode:unknown,capturedAt:unknown,minutes:unknown,recordedAt:string,extra:{startAt?:unknown;endAt?:unknown;window?:TimingWindow|null}={}):PmTiming{
 const recordedStart=Date.parse(startedAt), now=Date.parse(recordedAt);
 if(mode==='start_end'||mode==='start_duration'||mode==='end_duration'){
  if(!Number.isFinite(now))throw Error('Recording time is invalid.');
  const w=extra.window;
  if(!w||!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.end<=w.start)throw Error('The schedule window of this occurrence is unknown; record the end now instead.');
  const at=(v:unknown,label:string)=>{const t=typeof v==='string'?Date.parse(v):NaN;if(!Number.isFinite(t))throw Error('Enter the actual '+label+' date and time.');return Math.floor(t/60000)*60000;};
  const mins=()=>{if(typeof minutes!=='number'||!Number.isInteger(minutes)||minutes<1||minutes>525600)throw Error('Enter a positive whole-minute duration.');return minutes;};
  let start:number,end:number;
  if(mode==='start_end'){start=at(extra.startAt,'start');end=at(extra.endAt,'end');}
  else if(mode==='start_duration'){start=at(extra.startAt,'start');end=start+mins()*60000;}
  else{end=at(extra.endAt,'end');start=end-mins()*60000;}
  if(end<=start)throw Error('The actual end must be after the actual start.');
  if(end>now+5000)throw Error('The actual end cannot be in the future.');
  if(start<w.start||end>w.end)throw Error('The actual times must fall within the '+w.label+' schedule window ('+new Date(w.start).toISOString()+' to '+new Date(w.end).toISOString()+').');
  const actualMinutes=Math.max(1,Math.round((end-start)/60000));
  return {actualStartAt:new Date(start).toISOString(),actualEndAt:new Date(end).toISOString(),actualMinutes,mode:String(mode),capturedAt:recordedAt,recordedAt,recordedStartAt:Number.isFinite(recordedStart)?new Date(recordedStart).toISOString():'',startCorrected:start!==recordedStart,window:{start:new Date(w.start).toISOString(),end:new Date(w.end).toISOString(),label:w.label}};
 }
 const start=recordedStart, click=typeof capturedAt==='string'?Date.parse(capturedAt):NaN;
 if(!Number.isFinite(start)||!Number.isFinite(now)||!Number.isFinite(click)||click<start||click>now+5000||now-click>15*60000)throw Error('End timestamp is invalid or expired. Check the device clock and select End again.');
 if(mode!=='timestamp'&&mode!=='duration')throw Error('Choose how to record the actual time.');
 const acceptedClick=Math.min(click,now);
 let end=acceptedClick, actualMinutes=Math.max(1,Math.round((acceptedClick-start)/60000));
 if(mode==='duration'){
  if(typeof minutes!=='number'||!Number.isInteger(minutes)||minutes<1||minutes>525600)throw Error('Enter a positive whole-minute duration.');
  end=start+minutes*60000;
  if(end>acceptedClick)throw Error('Duration cannot exceed the elapsed time since the recorded start.');
  actualMinutes=minutes;
 }
 if(actualMinutes>525600)throw Error('Actual duration exceeds the supported limit.');
 return {actualStartAt:new Date(start).toISOString(),actualEndAt:new Date(end).toISOString(),actualMinutes,mode:String(mode),capturedAt:new Date(click).toISOString(),recordedAt,recordedStartAt:new Date(start).toISOString(),startCorrected:false,window:null};
}

const HOUR_MS=3600000;
const civilAdd=(day:string,n:number)=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const zoneParts=(ms:number,zone:string)=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms)),g=(k:string)=>p.find(x=>x.type===k)?.value||'00';return {day:g('year')+'-'+g('month')+'-'+g('day'),minute:Number(g('hour'))*60+Number(g('minute'))};};
const zoned=(day:string,minute:number,zone:string)=>{const [y,m,d]=day.split('-').map(Number),guess=Date.UTC(y,m-1,d,0,minute),off=(at:number)=>{const l=zoneParts(at,zone),[ly,lm,ld]=l.day.split('-').map(Number);return Date.UTC(ly,lm-1,ld,0,l.minute)-at;};return guess-off(guess-off(guess));};
/**
 * Schedule window of a PM occurrence: the hourly slot (due time + frequency), the shift (due time to the next shift
 * start), or the whole local days of the occurrence interval (daily, weekly and longer frequencies).
 */
export function pmScheduleWindow(v:{unit:string;frequency:number;shiftStarts:string[];dueAt:string|null;scheduledStart:string;scheduledEnd:string},zone:string):TimingWindow{
 const due=v.dueAt?Date.parse(v.dueAt):NaN;
 if(v.unit==='hour'&&Number.isFinite(due))return {start:due,end:due+Math.max(1,Math.round(v.frequency)||1)*HOUR_MS,label:'hourly'};
 if(v.unit==='shift'&&Number.isFinite(due)){
  const starts=[...new Set(v.shiftStarts.filter(t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t)).map(t=>Number(t.slice(0,2))*60+Number(t.slice(3))))].sort((a,b)=>a-b),day=zoneParts(due,zone).day;
  const next=[...starts.map(m=>zoned(day,m,zone)),...starts.map(m=>zoned(civilAdd(day,1),m,zone))].filter(t=>t>due).sort((a,b)=>a-b)[0];
  return {start:due,end:next??due+8*HOUR_MS,label:'shift'};
 }
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v.scheduledStart)||!/^\d{4}-\d{2}-\d{2}$/.test(v.scheduledEnd))throw Error('The occurrence has no schedule window.');
 return {start:zoned(v.scheduledStart,0,zone),end:zoned(civilAdd(v.scheduledEnd,1),0,zone),label:v.unit==='week'?'weekly':v.unit==='day'||v.scheduledStart===v.scheduledEnd?'daily':'scheduled interval'};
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
