export type PmPersonnelPolicy={version:number;roleFilter:boolean;roleCodes:string[];skillMatching:boolean;skillTarget:number;disciplineRoles?:Record<string,string[]>;standardTitles?:string[];disciplineTitles?:Record<string,string[]>;alignmentVersion?:number};
export const defaultPmPersonnelPolicy:PmPersonnelPolicy={version:0,roleFilter:false,roleCodes:[],skillMatching:true,skillTarget:100};
export function skillMatch(required:string[],actual:string[]){const need=[...new Set(required)],have=new Set(actual),missing=need.filter(x=>!have.has(x));return {required:need.length,covered:need.length-missing.length,missing,match:need.length?100*(need.length-missing.length)/need.length:100};}
export function roleEligible(p:PmPersonnelPolicy,positions:string[]){return !p.roleFilter||positions.some(x=>p.roleCodes.includes(x));}
export function validatePolicy(raw:unknown,allowed:string[],version:number):PmPersonnelPolicy{
 const p=raw as PmPersonnelPolicy;if(!p||typeof p.roleFilter!=='boolean'||typeof p.skillMatching!=='boolean'||!Array.isArray(p.roleCodes)||p.roleCodes.some(x=>typeof x!=='string'||!allowed.includes(x))||!Number.isInteger(p.skillTarget)||p.skillTarget<0||p.skillTarget>100||p.roleFilter&&!p.roleCodes.length)throw Error('Select eligible active execution roles and a skills target from 0 to 100%.');
 const disciplineRoles:Record<string,string[]>={};if(p.disciplineRoles!==undefined){if(!p.disciplineRoles||typeof p.disciplineRoles!=='object'||Array.isArray(p.disciplineRoles)||Object.keys(p.disciplineRoles).length>100)throw Error('Invalid discipline role mapping');for(const [code,roles] of Object.entries(p.disciplineRoles)){if(!/^[A-Za-z0-9_-]{1,100}$/.test(code)||!Array.isArray(roles)||roles.some(r=>typeof r!=='string'||!allowed.includes(r)))throw Error('Select active execution roles for each discipline');disciplineRoles[code]=[...new Set(roles)];}}
 return {version,roleFilter:p.roleFilter,roleCodes:[...new Set(p.roleCodes)],skillMatching:p.skillMatching,skillTarget:p.skillTarget,...(p.disciplineRoles!==undefined?{disciplineRoles}:{})};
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

type FindingPerson={id:string;name:string;roleEligible:boolean;available:boolean|null;conflict:boolean;remainingTargetHours:number|null;missing?:string[];positions:string[]};
/**
 * Planner-authoritative PM allocation (product owner decision, 8 Dec 2026): once the planner names the team,
 * availability (working hours, rota, approved leave), overlapping work, loading targets, skills and headcount
 * above the direct requirement are advisory findings, recorded with the allocation and the window.
 * Identity stays strict: every person must be in the work group personnel pool. Role fit is strict unless the
 * team is exactly the saved named assignment, whose role slots were already validated when it was saved.
 */
export function pmAllocationFindings(ids:string[],people:FindingPerson[],o:{hours:number;requiredRoles:RoleCount[];requiredSkills:string[];requiredPeople:number;namedTeam:boolean}){
 const blockers:string[]=[],warnings:string[]=[],team:FindingPerson[]=[];
 if(!ids.length)blockers.push('Name the PM team before planning.');
 if(new Set(ids).size!==ids.length)blockers.push('Each named employee may fill only one slot.');
 for(const id of [...new Set(ids)]){const p=people.find(x=>x.id===id);if(!p){blockers.push(id+': not in the work group personnel pool');continue;}team.push(p);
  if(!p.roleEligible)(o.namedTeam?warnings:blockers).push(p.name+': '+(o.namedTeam?'PM role eligibility not confirmed for this interval':'role not eligible for PM execution'));
  if(p.available!==true)warnings.push(p.name+': '+(p.available===false?'not confirmed available in this interval (working hours, rota or approved leave)':'working hours not verified'));
  if(p.conflict)warnings.push(p.name+': overlapping scheduled work');
  if(p.remainingTargetHours!==null&&p.remainingTargetHours+1e-6<o.hours)warnings.push(p.name+': exceeds configured loading target');
 }
 if(team.length===new Set(ids).size&&!rolesCovered(team,o.requiredRoles))(o.namedTeam?warnings:blockers).push(o.namedTeam?'Required roles not confirmed for every slot':'The selected team does not cover each assessed role with distinct qualified employees.');
 const gaps=o.requiredSkills.filter(k=>!team.some(p=>!(p.missing||[]).includes(k)));if(gaps.length)warnings.push('Required skills not covered: '+gaps.join(', '));
 if(ids.length<o.requiredPeople)warnings.push('Team of '+ids.length+' is below the planned headcount of '+o.requiredPeople);
 return {blockers:[...new Set(blockers)],warnings:[...new Set(warnings)]};
}

export type PersonBooking={uid:string;start:number;end:number;woCode:string;taskId:string;final:boolean;windowId:string};
export function unwindowedPmBookings(orders:{id:string;data:Record<string,unknown>}[],bookings:PersonBooking[]):PersonBooking[]{
 const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
 const out:PersonBooking[]=[];
 for(const order of orders){if(order.data.source!=='preventive_maintenance'||!['planning','plan_ready','released','scheduled','in_progress'].includes(String(order.data.status)))continue;
 for(const [taskId,plan] of Object.entries(object(order.data.taskPlanning))){
  if(['not_executed','partial','completed'].includes(String(object(object(order.data.taskExecution)[taskId]).status)))continue;
  const allocation=object(object(plan).allocation),v=object(allocation.pmVerification),start=Date.parse(String(v.start||'')),end=Date.parse(String(v.end||''));
  if(!v.verifiedAt||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||!Array.isArray(allocation.personnel)||!Array.isArray(v.personnel)||JSON.stringify([...allocation.personnel].sort())!==JSON.stringify([...v.personnel].sort()))continue;
  for(const uid of new Set(allocation.personnel.filter((u):u is string=>typeof u==='string'))){if(bookings.some(b=>b.woCode===order.id&&b.taskId===taskId&&b.uid===uid))continue;out.push({uid,start,end,woCode:order.id,taskId,final:false,windowId:''});}
 }
 }return out;
}

type Candidate={id:string;positions:string[];missing:string[];roleEligible:boolean;available:boolean|null;conflict:boolean;remainingTargetHours:number|null;skillTargetMet:boolean;inWorkGroup:boolean};
export type RoleCount={code:string;count:number};
/** Distinct employees must cover role slots. One multiskilled employee cannot fill two simultaneous roles. */
export function rolesCovered(people:{id:string;positions:string[]}[],roles:RoleCount[]){
 const slots=roles.flatMap(r=>Array.from({length:Math.max(0,Math.min(50,Math.floor(r.count)))},()=>r.code));
 if(slots.length>people.length)return false;
 slots.sort((a,b)=>people.filter(p=>p.positions.includes(a)).length-people.filter(p=>p.positions.includes(b)).length);
 const assigned=new Map<string,number>();
 function place(i:number,seen:Set<string>):boolean{
  for(const p of people){if(!p.positions.includes(slots[i])||seen.has(p.id))continue;seen.add(p.id);const prior=assigned.get(p.id);if(prior===undefined||place(prior,seen)){assigned.set(p.id,i);return true;}}
  return false;
 }
 return slots.every((_,i)=>place(i,new Set()));
}
export function suggestTeam(people:Candidate[],required:string[],headcount:number,roles:RoleCount[],hours:number){
 if(!Number.isInteger(headcount)||headcount<1||headcount>50||roles.some(r=>!Number.isInteger(r.count)||r.count<0)||roles.reduce((n,r)=>n+r.count,0)>headcount)return {ids:[],reason:'Invalid or missing assessed headcount'};
 const eligible=people.filter(p=>p.roleEligible&&p.available===true&&!p.conflict);
 const sort=(a:Candidate,b:Candidate,remaining:Set<string>)=>Number((b.remainingTargetHours||0)>=hours)-Number((a.remainingTargetHours||0)>=hours)||[...remaining].filter(k=>!b.missing.includes(k)).length-[...remaining].filter(k=>!a.missing.includes(k)).length||Number(b.skillTargetMet)-Number(a.skillTargetMet)||Number(b.inWorkGroup)-Number(a.inWorkGroup)||(b.remainingTargetHours||0)-(a.remainingTargetHours||0)||a.id.localeCompare(b.id);
 const picked:Candidate[]=[],remaining=new Set(required),choose=(list:Candidate[])=>list.sort((a,b)=>sort(a,b,remaining))[0];
 const add=(p:Candidate)=>{picked.push(p);for(const k of remaining)if(!p.missing.includes(k))remaining.delete(k);};
 let failed=false;
 for(const r of [...roles].sort((a,b)=>eligible.filter(p=>p.positions.includes(a.code)).length-eligible.filter(p=>p.positions.includes(b.code)).length||a.code.localeCompare(b.code))){
 for(let i=0;i<r.count;i++){const p=choose(eligible.filter(p=>!picked.includes(p)&&p.positions.includes(r.code)));if(!p){failed=true;break;}add(p);}if(failed)break;}
 while(!failed&&picked.length<headcount){const p=choose(eligible.filter(p=>!picked.includes(p)));if(!p){failed=true;break;}add(p);}
 const valid=(team:Candidate[])=>team.length===headcount&&rolesCovered(team,roles)&&required.every(k=>team.some(p=>!p.missing.includes(k)));
 if(!failed&&valid(picked))return {ids:picked.map(p=>p.id),reason:'Suggested team; verify before saving'};
 // Bounded alternate-team search only if the greedy pass failed.
 const pool=[...eligible].sort((a,b)=>sort(a,b,new Set(required))),team:Candidate[]=[];let visits=0,answer:Candidate[]|null=null;
 function search(at:number):boolean{
  if(++visits>1500)return false;
  if(team.length===headcount){if(valid(team)){answer=[...team];return true;}return false;}
  if(pool.length-at<headcount-team.length)return false;
  for(let i=at;i<=pool.length-(headcount-team.length)&&visits<=1500;i++){team.push(pool[i]);if(search(i+1))return true;team.pop();}
  return false;
 }
 search(0);const result=answer as Candidate[]|null;
 return result?{ids:result.map(p=>p.id),reason:'Alternative role- and skill-matched team; verify before saving'}:{ids:[],reason:'No complete team found in bounded search; review manually or try another slot'};
}

/** Resolve standard titles through the current published alignment, never through a stale copied role list. */
export function pmTitleRoles(titles:string[],alignment:Record<string,string[]>,executionTitles:string[],activePositions:string[]){
 const active=new Set(activePositions);return [...new Set(titles.filter(t=>executionTitles.includes(t)).flatMap(t=>alignment[t]||[]).filter(code=>active.has(code)))];
}
export function pmTitlesForDiscipline(p:PmPersonnelPolicy,discipline:string){
 const global=p.standardTitles||[],specific=p.disciplineTitles?.[discipline];return specific?.length?global.filter(t=>specific.includes(t)):global;
}
export function pmPositionAllowed(p:PmPersonnelPolicy,code:string,discipline:string){
 const specific=p.disciplineRoles?.[discipline];return p.roleCodes.includes(code)&&(specific===undefined||specific.includes(code));
}
export function legacyPmTitles(codes:string[],titles:string[],alignment:Record<string,string[]>){
 return titles.filter(t=>(alignment[t]||[]).some(code=>codes.includes(code)));
}

/** Required labour roles come from published alignment, not from the availability of named employees. */
export function pmPlanningRoleCodes(p:PmPersonnelPolicy,alignment:Record<string,string[]>,executionTitles:string[],activePositions:string[],disciplines:string[]){
 const selected=p.standardTitles||[];
 const common=pmTitleRoles(selected,alignment,executionTitles,activePositions).filter(code=>p.roleCodes.includes(code));
 return common.filter(code=>disciplines.every(d=>pmPositionAllowed(p,code,d)&&pmTitleRoles(pmTitlesForDiscipline(p,d),alignment,executionTitles,activePositions).includes(code)));
}
