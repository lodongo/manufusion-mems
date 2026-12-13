import {NON_DUTY_CODES} from '../src/shared/maintenanceRotaProjection';
import {dateAdd} from './maintenanceAnalyticsCore';
import {validDay,localInstant,type CalendarAdjustment} from './maintenanceCapacityCore';
export type ShiftDefinition={start:string;hours:number};
export const shiftCodes=['A','B','C','D','E','F','G','H'] as const;
export function validateShiftDefinitions(raw:unknown):Record<string,ShiftDefinition>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Configure shift definitions');
 const out:Record<string,ShiftDefinition>={};
 for(const [key,v] of Object.entries(raw)){const d=v as ShiftDefinition;if(!shiftCodes.some(c=>c===key)||!d||!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.start)||!Number.isFinite(d.hours)||d.hours<=0||d.hours>24||Math.abs(d.hours*4-Math.round(d.hours*4))>1e-6)throw Error('Shift '+key+': specify a valid start and 0.25–24 hours');out[key]={start:d.start,hours:d.hours};}return out;
}
export function rotaAdjustments(week:string,rows:Record<string,string[]>,shifts:Record<string,ShiftDefinition>):CalendarAdjustment[]{
 if(!validDay(week))throw Error('Invalid rota week');
 const out:CalendarAdjustment[]=[];
 for(const [uid,codes] of Object.entries(rows)){
 if(!uid||!Array.isArray(codes)||codes.length!==7)throw Error('Every published rota row must contain seven days');
 for(const [i,code] of codes.entries()){const date=dateAdd(week,i),s=shifts[code];if(!s&&!NON_DUTY_CODES.some(c=>c===code))throw Error('Configure every assigned shift and fill all seven days');
 out.push({scope:'employee:'+uid,kind:'rota',start:date,end:date,status:'approved',shiftStart:s?.start||'00:00',shiftHours:s?.hours||0,rotaUnavailable:code==='LV'||code==='TR'||code==='SC'});}
 }return out;
}

/** Repeat a published pattern; absences/training do not recur automatically. */
export function repeatRota(rows:Record<string,string[]>,members:string[],rotation:boolean,order:string[]=['A','B','C','D']){
 const out:Record<string,string[]>={};
 for(const uid of members){const r=rows[uid]||[];out[uid]=Array.from({length:7},(_,i)=>{const c=r[i]||'';return order.includes(c)?rotation?order[(order.indexOf(c)+1)%order.length]:c:c==='OFF'||c==='SC'?c:'';});}
 return out;
}

export type RotaCycle={anchor:string;days:number;rows:Record<string,string[]>};
export function normalizeRotaCycle(raw:unknown,members:string[],allowed:string[],complete=false):RotaCycle|null{
 if(raw==null)return null;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid cyclic rota');
 const c=raw as RotaCycle;
 if(!validDay(c.anchor)||!Number.isInteger(c.days)||c.days<1||c.days>56||!c.rows||typeof c.rows!=='object'||Array.isArray(c.rows))throw Error('Choose a reference date and cycle duration of 1–56 days.');
 const rows:Record<string,string[]>={};
 for(const [uid,row] of Object.entries(c.rows)){
  if(!members.includes(uid)||!Array.isArray(row)||row.length!==c.days||row.some(v=>typeof v!=='string'||!['',...NON_DUTY_CODES,...allowed].includes(v)))throw Error('Cyclic pattern must contain only configured shifts, leave, shift change, rest or training for every cycle day.');
  if(complete&&row.includes(''))throw Error('Complete the cyclic pattern before publishing.');
  rows[uid]=[...row];
 }
 if(complete&&members.some(uid=>!rows[uid]))throw Error('Complete the cyclic pattern for every shift-based employee.');
 return {anchor:c.anchor,days:c.days,rows};
}
export function cycleWeek(cycle:RotaCycle,week:string,members:string[]):Record<string,string[]>{
 if(!validDay(week)||!validDay(cycle.anchor)||!Number.isInteger(cycle.days)||cycle.days<1||cycle.days>56)throw Error('Invalid cycle reference.');
 const delta=Math.round((Date.parse(week)-Date.parse(cycle.anchor))/86400000);
 return Object.fromEntries(members.map(uid=>[uid,Array.from({length:7},(_,i)=>cycle.rows[uid]?.[((delta+i)%cycle.days+cycle.days)%cycle.days]||'')]));
}
export function weeklyRotaHours(rows:Record<string,string[]>,shifts:Record<string,ShiftDefinition>):Record<string,number>{
 return Object.fromEntries(Object.entries(rows).map(([uid,row])=>[uid,row.reduce((n,code)=>n+(shifts[code]?.hours||0),0)]));
}

/** Rota opt-in is per named assignment; multiple shift roles never duplicate a person. Legacy unclassified members are non-shift until explicitly selected. */
export function shiftBasedMemberIds(value:unknown):string[]{
 if(!value||typeof value!=='object'||Array.isArray(value))return [];
 const ids=new Set<string>();
 for(const entries of Object.values(value))if(Array.isArray(entries))for(const m of entries)if(m&&typeof m==='object'&&m.shiftBased===true&&typeof m.uid==='string'&&m.uid)ids.add(m.uid);
 return [...ids];
}

/** Missing published rota coverage is neutral; explicit OFF, leave and training are not. */
export function pmRotaAllows(adjustments:CalendarAdjustment[],uid:string,from:string,through:string,zone:string,exactStart?:number,durationHours=0):boolean{
 if(!validDay(from)||!validDay(through)||from>through)return false;
 const entries=adjustments.filter(a=>a.kind==='rota'&&a.status==='approved'&&a.scope==='employee:'+uid);
 const on=(day:string)=>entries.filter(a=>a.start<=day&&a.end>=day);
 const duty=(a:CalendarAdjustment)=>!a.rotaUnavailable&&Number(a.shiftHours)>0&&!!a.shiftStart;
 if(exactStart!==undefined){if(!Number.isFinite(exactStart)||!(durationHours>0))return false;const finish=exactStart+durationHours*3600000;
  for(let day=from;day<=through;day=dateAdd(day,1)){const current=on(day);if(current.length>1||current.some(a=>a.rotaUnavailable))return false;if(current.length===0)continue;
   const start=localInstant(day,'00:00',zone),end=localInstant(dateAdd(day,1),'00:00',zone),lo=Math.max(start,exactStart),hi=Math.min(end,finish);if(hi<=lo)continue;
   const spans=[...on(dateAdd(day,-1)),...current].filter(duty).map(a=>{const at=localInstant(a.start,a.shiftStart!,zone);return {start:at,end:at+Number(a.shiftHours)*3600000};}).sort((a,b)=>a.start-b.start);let cursor=lo;for(const span of spans)if(span.start<=cursor&&span.end>cursor)cursor=span.end;if(cursor<hi)return false;
  }return true;
 }
 for(let day=from;day<=through;day=dateAdd(day,1)){const current=on(day);if(!current.length||current.length===1&&duty(current[0]))return true;}return false;
}
