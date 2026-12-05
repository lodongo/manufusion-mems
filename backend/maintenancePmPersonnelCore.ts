export type PmPersonnelPolicy={version:number;roleFilter:boolean;roleCodes:string[];skillMatching:boolean;skillTarget:number};
export const defaultPmPersonnelPolicy:PmPersonnelPolicy={version:0,roleFilter:false,roleCodes:[],skillMatching:true,skillTarget:100};
export function skillMatch(required:string[],actual:string[]){const need=[...new Set(required)],have=new Set(actual),missing=need.filter(x=>!have.has(x));return {required:need.length,covered:need.length-missing.length,missing,match:need.length?100*(need.length-missing.length)/need.length:100};}
export function roleEligible(p:PmPersonnelPolicy,positions:string[]){return !p.roleFilter||positions.some(x=>p.roleCodes.includes(x));}
export function validatePolicy(raw:unknown,allowed:string[],version:number):PmPersonnelPolicy{
 const p=raw as PmPersonnelPolicy;if(!p||typeof p.roleFilter!=='boolean'||typeof p.skillMatching!=='boolean'||!Array.isArray(p.roleCodes)||p.roleCodes.some(x=>typeof x!=='string'||!allowed.includes(x))||!Number.isInteger(p.skillTarget)||p.skillTarget<0||p.skillTarget>100||p.roleFilter&&!p.roleCodes.length)throw Error('Select eligible active execution roles and a skills target from 0 to 100%.');
 return {version,roleFilter:p.roleFilter,roleCodes:[...new Set(p.roleCodes)],skillMatching:p.skillMatching,skillTarget:p.skillTarget};
}
export function selectionWarnings(ids:string[],people:{id:string;roleEligible:boolean;available:boolean|null;conflict:boolean;remainingTargetHours:number|null;name:string}[],hours:number){
 const warnings:string[]=[],blockers:string[]=[];
 for(const id of [...new Set(ids)]){const p=people.find(x=>x.id===id);if(!p){blockers.push(id+': not in the eligible personnel pool');continue;}
 if(!p.roleEligible)blockers.push(p.name+': role not eligible for PM execution');
 if(p.available!==true)blockers.push(p.name+': '+(p.available===false?'unavailable in proposed interval':'working hours not verified'));
 if(p.conflict)blockers.push(p.name+': overlapping scheduled work');
 if(p.remainingTargetHours!==null&&p.remainingTargetHours+1e-6<hours)warnings.push(p.name+': exceeds configured loading target');
 }
 return {warnings,blockers};
}

export type PersonBooking={uid:string;start:number;end:number;woCode:string;taskId:string;final:boolean;windowId:string};
export function unwindowedPmBookings(orders:{id:string;data:Record<string,unknown>}[],bookings:PersonBooking[]):PersonBooking[]{
 const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
 const out:PersonBooking[]=[];
 for(const order of orders){if(order.data.source!=='preventive_maintenance'||!['planning','plan_ready','released','scheduled','in_progress'].includes(String(order.data.status)))continue;
 for(const [taskId,plan] of Object.entries(object(order.data.taskPlanning))){
  const allocation=object(object(plan).allocation),v=object(allocation.pmVerification),start=Date.parse(String(v.start||'')),end=Date.parse(String(v.end||''));
  if(!v.verifiedAt||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||!Array.isArray(allocation.personnel)||!Array.isArray(v.personnel)||JSON.stringify([...allocation.personnel].sort())!==JSON.stringify([...v.personnel].sort()))continue;
  for(const uid of new Set(allocation.personnel.filter((u):u is string=>typeof u==='string'))){if(bookings.some(b=>b.woCode===order.id&&b.taskId===taskId&&b.uid===uid))continue;out.push({uid,start,end,woCode:order.id,taskId,final:false,windowId:''});}
 }
 }return out;
}
