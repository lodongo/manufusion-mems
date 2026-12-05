/** Pure roster projection; no calendar publication or payroll side effects. */
export type DutyLimits={weekly:number;monthly:number};
export type DutyCycle={anchor:string;days:number;rows:Record<string,string[]>};
export type DutyShift={start:string;hours:number};
export const NON_DUTY_CODES=['LV','SC','OFF','TR'] as const;
export function normalizeDutyLimits(raw:unknown):DutyLimits{
 if(raw==null)return {weekly:0,monthly:0};
 if(typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid duty-hour limits.');
 const v=raw as DutyLimits;
 if(typeof v.weekly!=='number'||typeof v.monthly!=='number'||!Number.isFinite(v.weekly)||!Number.isFinite(v.monthly)||v.weekly<0||v.weekly>168||v.monthly<0||v.monthly>744)throw Error('Weekly maximum must be 0–168 hours; monthly maximum 0–744 hours. Zero disables a warning.');
 return {weekly:v.weekly,monthly:v.monthly};
}
export function nextDutyCode(code:string,shifts:readonly string[]):string{
 const order=['',...shifts,...NON_DUTY_CODES];return order[(order.indexOf(code)+1)%order.length];
}
const dayIndex=(d:string)=>Date.parse(d+'T00:00:00Z')/86400000;
const mod=(x:number,n:number)=>((x%n)+n)%n;
export function projectDutyMonth(uid:string,month:string,week:string,rows:Record<string,string[]>,shifts:Record<string,DutyShift>,cycle?:DutyCycle|null){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return {hours:0,unknownDays:0};
 const start=dayIndex(month+'-01'),next=new Date(start*86400000);next.setUTCMonth(next.getUTCMonth()+1);
 const length=next.getTime()/86400000-start,w=dayIndex(week),anchor=cycle?dayIndex(cycle.anchor):w;
 if(!Number.isFinite(start)||!Number.isFinite(w)||!Number.isFinite(anchor)||cycle&&(!Number.isInteger(cycle.days)||cycle.days<1))return {hours:0,unknownDays:0};
 let hours=0,unknownDays=0;
 for(let i=0;i<length;i++){
  const day=start+i,offset=day-w;
  // The currently applied/edited week overrides the cycle when a cell is assigned.
  const override=offset>=0&&offset<7?rows[uid]?.[offset]:'';
  const code=cycle?(override||cycle.rows[uid]?.[mod(day-anchor,cycle.days)]):rows[uid]?.[mod(offset,7)];
  if(code&&shifts[code]&&Number.isFinite(shifts[code].hours)&&shifts[code].hours>0)hours+=shifts[code].hours;
  else if(!NON_DUTY_CODES.some(c=>c===code))unknownDays++;
 }
 return {hours,unknownDays};
}
