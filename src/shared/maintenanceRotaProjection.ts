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

/** Only operational leave state is exposed to maintenance, not HR type, notes or approval identities. */
export type RotaLeaveState='planned'|'pending'|'approved';
export type RotaLeaveMap=Record<string,Record<string,RotaLeaveState>>;
export function rotaLeaveMap(records:readonly {employeeUid:string;kind:string;status:string;start:string;end:string}[],members:readonly string[],start:string,days:number):RotaLeaveMap{
 const out:RotaLeaveMap={},rank={planned:1,pending:2,approved:3};
 for(const r of records){
  if(!members.includes(r.employeeUid)||!['plan','application'].includes(r.kind)||!['pending','approved'].includes(r.status))continue;
  const state:RotaLeaveState=r.kind==='application'&&r.status==='approved'?'approved':r.status==='pending'?'pending':'planned';
  for(let i=0;i<days;i++){const d=new Date((dayIndex(start)+i)*86400000).toISOString().slice(0,10);if(d<r.start||d>r.end)continue;const row=out[r.employeeUid]||(out[r.employeeUid]={});if(!row[d]||rank[state]>rank[row[d]])row[d]=state;}
 }
 return out;
}
export function dutyDay(week:string,i:number){return new Date((dayIndex(week)+i)*86400000).toISOString().slice(0,10);}
export function applyApprovedRotaLeave(rows:Record<string,string[]>,members:readonly string[],week:string,leave:RotaLeaveMap){
 return Object.fromEntries(members.map(uid=>[uid,Array.from({length:7},(_,i)=>leave[uid]?.[dutyDay(week,i)]==='approved'?'LV':rows[uid]?.[i]||'')]));
}
export function outlookCycleWeek(cycle:DutyCycle,week:string,members:readonly string[]){
 const offset=dayIndex(week)-dayIndex(cycle.anchor);
 return Object.fromEntries(members.map(uid=>[uid,Array.from({length:7},(_,i)=>Number.isFinite(offset)?cycle.rows[uid]?.[mod(offset+i,cycle.days)]||'':'')]));
}
