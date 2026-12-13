/** PM calendar foundation. Civil dates are deliberately distinct from operating-hour counters. */
export type FrequencyUnit='hour'|'day'|'week'|'month'|'year'|'shift'|'operating_hour';
export function civilDate(v:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('Choose a valid date');const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==v)throw Error('Choose a valid date');return d;}
export function addDays(v:string,n:number){const d=civilDate(v);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export function weekStart(date:string,firstDay:number){if(!Number.isInteger(firstDay)||firstDay<0||firstDay>6)throw Error('Choose first day of week');return addDays(date,-((civilDate(date).getUTCDay()-firstDay+7)%7));}
export function weeklyWindow(date:string,firstDay:number,maturityDays:number,equipmentNumber:string){
 if(!Number.isInteger(maturityDays)||maturityDays<0||maturityDays>6)throw Error('Maturity must be 0–6 days');
 const start=weekStart(date,firstDay),end=addDays(start,6),maturesOn=addDays(start,-1-maturityDays);
 // Week one is the configured week containing January 4 (ISO-compatible for Mondays).
 const year=Number(addDays(start,3).slice(0,4)),first=weekStart(year+'-01-04',firstDay);
 const week=1+Math.round((+civilDate(start)-+civilDate(first))/604800000);
 // For non-Monday calendars the fourth day, not January 4, defines the week-year.
 const n=String(week).padStart(2,'0');
 return {start,end,maturesOn,year,week,name:n+'_PM_'+equipmentNumber,key:year+'_'+n+'_PM_'+equipmentNumber};
}
export function validateFrequency(unit:string,count:number){
 if(!Number.isSafeInteger(count)||count<1)throw Error('Frequency must be a positive integer');
 const max:Record<string,number>={hour:23,day:6,week:51,month:11,year:100,shift:100,operating_hour:1000000};
 if(!Object.prototype.hasOwnProperty.call(max,unit))throw Error('Choose a frequency unit');
 if(count>max[unit])throw Error(unit==='hour'?'Use days instead of 24 or more calendar hours':unit==='day'?'Use weeks instead of 7 or more days':unit==='month'?'Use years instead of 12 or more months':'Frequency exceeds the supported range');
}
export function canCall(date:string,start:string,firstDay:number,maturityDays:number){return date>=weeklyWindow(start,firstDay,maturityDays,'').maturesOn;}
export function rescheduleMissed(unit:FrequencyUnit,count:number){return unit==='week'?count>=2:unit==='month'||unit==='year';}

/** Current week is an explicit manual catch-up, regardless of automatic next-week policy. */
export function manualPmWeekAllowed(today:string,week:string,firstDay:number,maturityDays:number,mode:string,calling:string){const current=weeklyWindow(today,firstDay,maturityDays,''),w=weeklyWindow(week,firstDay,maturityDays,'');return w.start===week&&((mode==='manual'&&week===current.start)||(week===addDays(current.start,7)&&today>=w.maturesOn&&(mode==='observe'?calling==='manual':calling===mode)));}
