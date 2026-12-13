import type {Occurrence} from './preventiveMaintenanceGeneration';

export type PmBundlePeriod='separate'|'shift'|'day'|'week';
export function defaultPmBundlePeriod(unit:string):PmBundlePeriod {
 if(unit==='hour'||unit==='shift')return 'day';
 if(unit==='day')return 'separate';
 if(['week','month','year'].includes(unit))return 'week';
 return 'separate';
}
export type PmBundlePolicy={hour:PmBundlePeriod;shift:PmBundlePeriod;day:PmBundlePeriod;other:PmBundlePeriod};
export function pmBundlePolicy(raw:unknown):PmBundlePolicy{
 const defaults:PmBundlePolicy={hour:'day',shift:'day',day:'separate',other:'week'};
 if(raw===undefined||raw===null)return defaults;
 if(typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid PM bundle policy');
 const values=raw as Record<string,unknown>;
 for(const key of Object.keys(values))if(!Object.prototype.hasOwnProperty.call(defaults,key))throw Error('Invalid PM bundle frequency');
 for(const key of Object.keys(defaults) as (keyof PmBundlePolicy)[]){
  const value=values[key];if(value===undefined)continue;
  const allowed=key==='shift'?['separate','shift','day','week']:key==='other'?['separate','week']:['separate','day','week'];
  if(typeof value!=='string'||!allowed.includes(value))throw Error('Invalid PM bundle period for '+key);
  defaults[key]=key==='day'?'separate':value as PmBundlePeriod;
 }
 return defaults;
}
export const periodForUnit=(policy:PmBundlePolicy,unit:string):PmBundlePeriod=>unit==='day'?'separate':unit==='hour'||unit==='shift'?policy[unit]:policy.other;
export type PmBundleBounds={start:string;end:string;key:string};
/** Occurrence dates and IDs are deliberately immutable; only the enclosing order bounds change.
 * Advanced/relative and carried occurrences retain their original planning constraints. */
export function pmBundleBounds(o:Occurrence,unit:string,period:PmBundlePeriod,weekStart:string,weekEnd:string,fixedCalendar:boolean):PmBundleBounds {
 if(!o.id||!o.scheduledStart||!o.scheduledEnd||o.scheduledStart>o.dueDate||o.scheduledEnd<o.dueDate||weekStart>o.scheduledStart||weekEnd<o.scheduledEnd)throw Error('PM occurrence outside weekly cycle');
 const original={start:o.scheduledStart,end:o.scheduledEnd,key:o.scheduledStart+'|'+o.scheduledEnd};
 if(!fixedCalendar||!['hour','shift','day','week','month','year'].includes(unit))return {...original,key:original.key+'|'+o.id};
 if(unit==='day'||period==='separate')return {...original,key:original.key+'|'+o.id};
 if(period==='shift'){
  if(unit!=='shift')throw Error('Shift bundling requires a configured shift occurrence');
  return {...original,key:original.key+'|'+(o.dueAt||o.id)};
 }
 if(period==='day')return unit==='hour'||unit==='shift'||unit==='day'?{start:o.dueDate,end:o.dueDate,key:o.dueDate+'|'+o.dueDate}:original;
 if(period==='week')return ['hour','shift','day'].includes(unit)?{start:weekStart,end:weekEnd,key:weekStart+'|'+weekEnd}:original;
 throw Error('Unknown PM consolidation period');
}

const disciplines:Record<string,string>={'DIS-001':'OPS','DIS-002':'MECH','DIS-003':'ELEC','DIS-004':'AUTO','DIS-005':'INST','DIS-006':'ELTR','DIS-007':'MCT','DIS-008':'CIV','DIS-009':'STR','DIS-010':'FAC','DIS-011':'PROC','DIS-012':'CHEM','DIS-013':'IND','DIS-014':'MFG'};
const frequencyLabels:Record<string,string>={hour:'Hourly',shift:'Shift',day:'Daily',week:'Weekly',month:'Monthly',year:'Yearly',operating_hour:'Operating hours'};
const clean=(s:string)=>s.trim().replace(/\s+/g,' ');
const unique=(xs:string[])=>[...new Set(xs.map(clean).filter(Boolean))];
export function pmOrderTitle(input:{disciplineCode:string;disciplineLabel:string;equipment:string;activities:string[];frequencies:{unit:string;interval:number}[];weekStart:string;start:string;end:string}):string {
 const discipline=disciplines[input.disciplineCode]||clean(input.disciplineLabel).toUpperCase().slice(0,12)||input.disciplineCode;
 const activities=unique(input.activities.map(a=>clean(a).slice(0,44)));
 const frequencies=unique(input.frequencies.map(f=>f.interval===1?(frequencyLabels[f.unit]||f.unit):'Every '+f.interval+' '+(f.unit==='operating_hour'?'operating hour':f.unit)+(f.interval===1?'':'s')));
 // The configured cycle start is unambiguous even for non-ISO weeks and year boundaries.
 const period=input.start===input.end?input.start:input.start===input.weekStart?'Week of '+input.weekStart:input.start+' to '+input.end;
 const tail=' – '+(activities.length===1?activities[0]:activities.length?'Mixed activities':'PM')+' – '+(frequencies.length===1?frequencies[0]:'Mixed frequencies')+' – '+period;
 const equipment=clean(input.equipment).slice(0,Math.max(8,150-discipline.length-3-tail.length));
 return discipline+' – '+equipment+tail;
}

export type PaperEvent={type:'generated'|'printed'|'issued'|'returned';revision:string;by:string;at:string;copies?:number;recipient?:string;reason?:string};
export type IssueChannel='paper'|'mobile';
/** Pure transition guard; caller must use authorized, transactional persistence and server timestamps. */
export function validatePaperEvent(events:readonly PaperEvent[],event:PaperEvent,channel:IssueChannel|null,closed:boolean):void {
 if(closed)throw Error('Closed work orders are immutable');
 if(!event.revision.trim()||!event.by.trim()||!Number.isFinite(Date.parse(event.at)))throw Error('Revision, actor and timestamp required');
 if(channel==='mobile')throw Error('Mobile execution already issued');
 if(events.some(e=>Date.parse(e.at)>Date.parse(event.at)))throw Error('Paper event timestamps must be chronological');
 const prior=events.filter(e=>e.revision===event.revision);
 const generated=prior.some(e=>e.type==='generated'),printed=prior.some(e=>e.type==='printed'),issued=prior.some(e=>e.type==='issued'),returned=prior.some(e=>e.type==='returned');
 if(returned)throw Error('Paper revision already returned');
 if(event.type==='generated'){if(generated||events.some(e=>e.type==='issued'&&!events.some(r=>r.revision===e.revision&&r.type==='returned')))throw Error('Active paper revision exists');return;}
 if(!generated)throw Error('Generate the revision before printing or issuance');
 if(event.type==='printed'){if(!Number.isSafeInteger(event.copies)||Number(event.copies)<1)throw Error('Positive copy count required');if(printed&&!event.reason?.trim())throw Error('Reprint reason required');return;}
 if(event.type==='issued'){if(events.some(e=>e.type==='issued'&&!events.some(r=>r.revision===e.revision&&r.type==='returned'))||!printed||issued||!event.recipient?.trim())throw Error('Confirmed print and recipient required; duplicate issue forbidden');return;}
 if(event.type==='returned'&&!issued)throw Error('Only issued documents can be returned');
}

export type PaperCheckResult={id:string;outcome:'completed'|'partial'|'not_executed';artisan:string;actualStart:string;actualEnd:string;minutes:number;reading:string;comments:string;actualMachineState:string;safetyConfirmed:boolean};
export function normalizePaperReturn(expectedIds:string[],raw:unknown,issuedAt:string,receivedAt:string):PaperCheckResult[]{
 if(!Array.isArray(raw)||raw.length!==expectedIds.length||new Set(expectedIds).size!==expectedIds.length)throw Error('Account for every issued check exactly once');
 const lo=Date.parse(issuedAt),hi=Date.parse(receivedAt);
 if(!Number.isFinite(lo)||!Number.isFinite(hi)||hi<lo)throw Error('Invalid paper custody interval');
 const seen=new Set<string>();
 const read=(v:unknown)=>typeof v==='string'?v.trim():'';
 return raw.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid paper check');
  const r=value as Record<string,unknown>,id=read(r.id),outcome=read(r.outcome),artisan=read(r.artisan),actualStart=read(r.actualStart),actualEnd=read(r.actualEnd),minutes=Number(r.minutes),reading=read(r.reading),comments=read(r.comments),actualMachineState=read(r.actualMachineState),safetyConfirmed=r.safetyConfirmed===true;
  if(!expectedIds.includes(id)||seen.has(id)||!artisan||artisan.length>120||reading.length>500||comments.length>2000||!['completed','partial','not_executed'].includes(outcome))throw Error('Invalid or duplicate check feedback');
  seen.add(id);
  if(outcome==='not_executed'){
   if(actualStart||actualEnd||minutes!==0||!comments)throw Error('Unperformed checks need a reason and zero actual time');
  }else{
   const a=Date.parse(actualStart),b=Date.parse(actualEnd);
   if(!/(Z|[+-]\d{2}:\d{2})$/.test(actualStart)||!/(Z|[+-]\d{2}:\d{2})$/.test(actualEnd)||!Number.isFinite(a)||!Number.isFinite(b)||a<lo||b>hi||b<=a||!Number.isInteger(minutes)||minutes<=0||Math.abs(minutes-(b-a)/60000)>1||!reading||!['run','non_run'].includes(actualMachineState)||!safetyConfirmed||outcome==='partial'&&!comments)throw Error('Record valid actual times, results and partial-work comments');
  }
  return {id,outcome:outcome as PaperCheckResult['outcome'],artisan,actualStart,actualEnd,minutes,reading,comments,actualMachineState,safetyConfirmed};
 });
}
