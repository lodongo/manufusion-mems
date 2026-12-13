import {withinWeekTolerance} from './maintenancePmLifecycleCore';
import {createHash} from 'node:crypto';
import {addDays,civilDate,validateFrequency,weeklyWindow} from './preventiveMaintenanceCore';
import {midnight,localDay} from './maintenanceAnalyticsCalendar';
export type Frequency={id:string;anchor:string;frequencyUnit:string;frequency:number;shiftStarts?:string[];earlyDays?:number;lateDays?:number};
export type Occurrence={id:string;dueDate:string;dueAt:string|null;localTime:string|null;scheduledStart:string;scheduledEnd:string;meterThreshold?:number};
const DAY=86400000,HOUR=3600000;
export const batchId=(id:string,start:string)=>createHash('sha256').update(JSON.stringify([id,start])).digest('hex');
export const occurrenceId=(id:string,key:string)=>createHash('sha256').update(JSON.stringify([id,key])).digest('hex');
export function normalizedShiftStarts(raw:unknown):string[]{
 if(!Array.isArray(raw)||raw.length<1||raw.length>24||raw.some(x=>typeof x!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(x))||new Set(raw).size!==raw.length)throw Error('Configure distinct daily shift start times (HH:mm)');
 return [...raw].sort();
}
function clampMonth(anchor:Date,n:number){const d=new Date(anchor);const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d.toISOString().slice(0,10);}
function wallTime(date:string,time:string,zone:string){
 const target=Date.parse(date+'T'+time+':00Z');const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const observed=(ms:number)=>{const p=fmt.formatToParts(ms),v=(k:string)=>Number(p.find(x=>x.type===k)?.value);return Date.UTC(v('year'),v('month')-1,v('day'),v('hour'),v('minute'));};
 let at=midnight(date,zone)+Number(time.slice(0,2))*HOUR+Number(time.slice(3))*60000;
 for(let i=0;i<4;i++)at+=target-observed(at);
 if(observed(at)!==target)throw Error('Shift start does not exist in local time on '+date+'; review shift calendar');
 // Repeated local times use the earlier occurrence.
 for(const delta of [7200000,3600000,1800000])if(observed(at-delta)===target)return at-delta;
 return at;
}
export function forecast(f:Frequency,start:string,firstDay:number,maturityDays:number,zone:string){
 const window=weeklyWindow(start,firstDay,maturityDays,'');if(window.start!==start)throw Error('Choose first day of the PM week');
 const anchor=civilDate(f.anchor);validateFrequency(f.frequencyUnit,f.frequency);
 const result:Occurrence[]=[];const endExclusive=addDays(window.end,1);
 const push=(date:string,instant?:number)=>{const sub=['hour','day','shift'].includes(f.frequencyUnit),at=instant===undefined?null:new Date(instant).toISOString(),localTime=instant===undefined?null:new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(instant);const bounds=!sub&&f.earlyDays!==undefined&&f.lateDays!==undefined?withinWeekTolerance(date,start,window.end,f.earlyDays,f.lateDays):{scheduledStart:sub?date:start,scheduledEnd:sub?date:window.end};result.push({id:occurrenceId(f.id,at||date),dueDate:date,dueAt:at,localTime,...bounds});};
 if(f.frequencyUnit==='operating_hour')return {occurrences:result,blocker:'Operating-hour counter integration required'};
 if(f.anchor>=endExclusive)return {occurrences:result,blocker:''};
 if(f.frequencyUnit==='hour'){
  const a=midnight(f.anchor,zone),lo=midnight(start,zone),hi=midnight(endExclusive,zone),step=f.frequency*HOUR;
  for(let t=a+Math.max(0,Math.ceil((lo-a)/step))*step;t<hi;t+=step)push(localDay(t,zone),t);
 }else if(f.frequencyUnit==='shift'){
  let shifts:string[];try{shifts=normalizedShiftStarts(f.shiftStarts);}catch{return {occurrences:result,blocker:'Configure equipment shift start times before generation'};}
  for(let date=start;date<endExclusive;date=addDays(date,1)){
   const days=(+civilDate(date)-+anchor)/DAY;if(days<0)continue;
   for(const [i,time] of shifts.entries())if((days*shifts.length+i)%f.frequency===0)push(date,wallTime(date,time,zone));
  }
 }else if(f.frequencyUnit==='day'||f.frequencyUnit==='week'){
  const interval=f.frequency*(f.frequencyUnit==='week'?7:1);
  for(let date=start;date<endExclusive;date=addDays(date,1)){const days=(+civilDate(date)-+anchor)/DAY;if(days>=0&&days%interval===0)push(date);}
 }else{
  const step=f.frequency*(f.frequencyUnit==='year'?12:1),lo=civilDate(start),months=(lo.getUTCFullYear()-anchor.getUTCFullYear())*12+lo.getUTCMonth()-anchor.getUTCMonth();
  for(let n=Math.max(0,Math.floor(months/step))*step;n<=months+2;n+=step){const date=clampMonth(anchor,n);if(date>=start&&date<endExclusive)push(date);}
 }
 return {occurrences:result,blocker:''};
}
