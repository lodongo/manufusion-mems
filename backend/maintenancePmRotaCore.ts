import {dateAdd} from './maintenanceAnalyticsCore';
import {validDay,type CalendarAdjustment} from './maintenanceCapacityCore';
export type ShiftDefinition={start:string;hours:number};
export const shiftCodes=['A','B','C','D'] as const;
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
 for(const [i,code] of codes.entries()){const date=dateAdd(week,i),s=shifts[code];if(!s&&!['OFF','LV','TR'].includes(code))throw Error('Configure every assigned shift and fill all seven days');
 out.push({scope:'employee:'+uid,kind:'rota',start:date,end:date,status:'approved',shiftStart:s?.start||'00:00',shiftHours:s?.hours||0,rotaUnavailable:code==='LV'||code==='TR'});}
 }return out;
}

/** Repeat a published pattern; absences/training do not recur automatically. */
export function repeatRota(rows:Record<string,string[]>,members:string[],rotation:boolean){
 const order=['A','B','C','D'],out:Record<string,string[]>={};
 for(const uid of members){const r=rows[uid]||[];out[uid]=Array.from({length:7},(_,i)=>{const c=r[i]||'';return order.includes(c)?rotation?order[(order.indexOf(c)+1)%4]:c:c==='OFF'?'OFF':'';});}
 return out;
}
