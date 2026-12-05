import {addDays,civilDate} from './preventiveMaintenanceCore';
export type TriggerRule={metricId:string;operator:'gte'|'lte'|'delta';threshold:number;baseline:number;maxAgeDays:number};
export type Measurement={value:number;version:number;readAt:string;kind:string;total?:number};
export function nextRelativeDue(date:string,unit:string,n:number){
 const d=civilDate(date);if(!Number.isSafeInteger(n)||n<1)throw Error('Invalid recurrence interval');
 if(unit==='week'||unit==='day')return addDays(date,n*(unit==='week'?7:1));
 if(unit!=='month'&&unit!=='year')throw Error('Relative anchors require day, week, month or year');
 const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n*(unit==='year'?12:1));d.setUTCDate(Math.min(day,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));return d.toISOString().slice(0,10);
}
export function evaluateTrigger(r:TriggerRule,m:Measurement|undefined,now:number,previousVersion:number,previousValue:number|null){
 if(!m||!Number.isFinite(m.value)||!Number.isFinite(Date.parse(m.readAt))||Date.parse(m.readAt)>now+60000||now-Date.parse(m.readAt)>r.maxAgeDays*86400000)return {known:false,due:false,version:0,value:0};
 const value=r.operator==='delta'?m.total:m.value;
 if(typeof value!=='number'||!Number.isFinite(value)||r.operator==='delta'&&m.kind!=='counter')return {known:false,due:false,version:0,value:0};
 const target=(previousValue??r.baseline)+r.threshold;
 return {known:true,due:m.version>previousVersion&&(r.operator==='delta'?value>=target:r.operator==='gte'?value>=r.threshold:value<=r.threshold),version:m.version,value};
}
export function combineTriggers(calendar:boolean,values:{known:boolean;due:boolean}[],mode:string){
 if(mode==='calendar')return calendar;
 if(!values.length||values.some(v=>!v.known))return false;
 if(mode==='metrics_all')return values.every(v=>v.due);
 if(mode==='metrics_any')return values.some(v=>v.due);
 if(mode==='calendar_and')return calendar&&values.every(v=>v.due);
 if(mode==='calendar_or')return calendar||values.some(v=>v.due);
 return false;
}
