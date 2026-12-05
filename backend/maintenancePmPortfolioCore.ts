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
