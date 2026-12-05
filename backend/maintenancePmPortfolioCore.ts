export type Span={start:number;end:number};
export type Availability=Span&{equipmentId:string;state:string;id:string;reference:string};
export type Demand={id:string;equipmentId:string;state:string;start:number;end:number;duration:number;dueAt:number|null;priority:number};
export const overlaps=(a:Span,b:Span)=>a.start<b.end&&a.end>b.start;
export function rankDemands(a:Demand,b:Demand){return b.priority-a.priority||a.end-b.end||a.start-b.start||a.id.localeCompare(b.id);}
export function candidateSlots(d:Demand,intervals:Availability[],occupied:(Span&{equipmentId:string})[],now:number,limit=48){
 const out:Array<Span&{availabilityId:string;reference:string}>=[];
 if(!Number.isFinite(d.duration)||d.duration<=0||d.duration>72*3600000||d.end<=d.start)return out;
 for(const i of intervals.filter(i=>i.equipmentId===d.equipmentId&&i.state===d.state).sort((a,b)=>a.start-b.start)){
  const lo=Math.max(d.start,i.start,now),hi=Math.min(d.end,i.end),first=d.dueAt!==null?d.dueAt:Math.ceil(lo/900000)*900000;
  for(let at=first;at+d.duration<=hi&&out.length<limit;at+=1800000){
   if(at>=lo&&!occupied.some(x=>x.equipmentId===d.equipmentId&&overlaps(x,{start:at,end:at+d.duration})))out.push({start:at,end:at+d.duration,availabilityId:i.id,reference:i.reference});
   if(d.dueAt!==null)break;
  }
  if(out.length>=limit)break;
 }return out;
}

export function personnelSlots(d:Demand,now:number,zone:string,midnight:(day:string)=>number,addDays:(day:string,n:number)=>string){
 if(!Number.isFinite(d.duration)||d.duration<=0||d.duration>72*3600000)return [];
 const out:Array<Span&{availabilityId:string;reference:string}>=[],lo=Math.max(d.start,now);
 if(d.dueAt!==null)return d.dueAt>=lo&&d.dueAt+d.duration<=d.end?[{start:d.dueAt,end:d.dueAt+d.duration,availabilityId:'',reference:''}]:[];
 // Interleave days before exploring later hours, so a busy first day cannot exhaust the search.
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(lo)),part=(k:string)=>day.find(p=>p.type===k)?.value||'',first=part('year')+'-'+part('month')+'-'+part('day');
 for(let h=0;h<24;h++)for(let i=0;i<7;i++){const at=midnight(addDays(first,i))+h*3600000;if(at>=lo&&at+d.duration<=d.end)out.push({start:at,end:at+d.duration,availabilityId:'',reference:''});}
 return out;
}
export type PlanningLeaveConflict={woCode:string;taskId:string;uid:string;from:string;to:string;certainty:'confirmed'|'potential'};
export function planningLeaveConflicts(bookings:readonly {woCode:string;taskId:string;uid:string;start:number;end:number}[],leave:readonly {uid:string;start:string;end:string}[],localDay:(ms:number)=>string):PlanningLeaveConflict[]{
 return bookings.filter(b=>Number.isFinite(b.start)&&b.end>b.start).flatMap(b=>leave.filter(l=>l.uid===b.uid&&l.start<=localDay(b.end-1)&&l.end>=localDay(b.start)).map(l=>({woCode:b.woCode,taskId:b.taskId,uid:b.uid,from:l.start,to:l.end,certainty:'confirmed'} as const)));
}
