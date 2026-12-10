/** Date-only fiscal boundaries use the approved local timezone, never browser time. */
export const DEFAULT_FINANCE_TIME_ZONE='Africa/Nairobi';
export function financeTimeZone(value?:string):string{
 const zone=value||DEFAULT_FINANCE_TIME_ZONE;
 try{new Intl.DateTimeFormat('en-GB',{timeZone:zone}).format(new Date(0));}catch{throw Error('Choose a valid IANA time zone, e.g. Africa/Nairobi.');}
 return zone;
}
export function financeLocalDate(at:Date,zone?:string):string{
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:financeTimeZone(zone),year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(at);
 const v=(k:string)=>parts.find(p=>p.type===k)?.value??'';
 return v('year')+'-'+v('month')+'-'+v('day');
}
export function automaticPeriodStatus(p:{start:string;end:string;special:boolean;status:string},date:string):string{
 if(p.special||['closed','locked','closing'].includes(p.status))return p.status;
 if(p.end<date&&['open','future'].includes(p.status))return 'closing';
 if(p.start<=date&&date<=p.end&&p.status==='future')return 'open';
 return p.status;
}
export function postingPermitted(status:string,approvedAdjustment:boolean):boolean{
 return status==='open'||(status==='closing'&&approvedAdjustment);
}
export function requestedPeriodStatus(from:string,to:string):string{return to==='reopen'||(to==='open'&&from==='closed')?'closing':to;}

/** Routine posting may resume only in the normal period containing the legal entity's local date. */
export function canResumeCurrentPeriod(p:{start:string;end:string;special:boolean;status:string},date:string):boolean{
 return !p.special&&p.status==='closing'&&p.start<=date&&date<=p.end;
}
