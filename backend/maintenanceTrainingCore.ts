export type TrainingEmployee={uid:string;skills:ReadonlySet<string>};
export type TrainingRequirement={uid:string;skillCode:string;label:string;supervisorUids:string[]};
export function trainingCoverage(required:readonly string[],employees:readonly TrainingEmployee[],names:ReadonlyMap<string,string>){
 const codes=[...new Set(required.filter(Boolean))],label=(code:string)=>names.get(code)||code;
 const coverage=codes.map(code=>({code,label:label(code),covered:employees.some(e=>e.skills.has(code))}));
 const trainees:TrainingRequirement[]=employees.flatMap(e=>codes.filter(code=>!e.skills.has(code)).map(code=>({uid:e.uid,skillCode:code,label:label(code),supervisorUids:employees.filter(other=>other.uid!==e.uid&&other.skills.has(code)).map(other=>other.uid)})));
 return {required:coverage,missing:coverage.filter(x=>!x.covered).map(({code,label})=>({code,label})),trainees};
}

/** Coaching is a deliberate, small choice per task. Every other skill gap is acknowledged and recorded, never assigned. */
export const MAX_COACHING_SKILLS=3;
export function coachingAssignments(coverage:Pick<ReturnType<typeof trainingCoverage>,'trainees'>,value:unknown):{codes:string[];requirements:TrainingRequirement[]}{
 if(value!==undefined&&(!Array.isArray(value)||value.some(code=>typeof code!=='string'||!code)))throw new Error('Select valid coaching skills.');
 const codes=[...new Set((value as string[]|undefined)||[])];
 if(codes.length>MAX_COACHING_SKILLS)throw new Error('Choose up to '+MAX_COACHING_SKILLS+' coaching skills for a task.');
 const requirements=coverage.trainees.filter(t=>codes.includes(t.skillCode));
 for(const code of codes){
  const assigned=requirements.filter(t=>t.skillCode===code);
  if(!assigned.length)throw new Error('A selected coaching skill is already held by the whole team or is not needed for this task. Review the coaching selection.');
  if(assigned.some(t=>!t.supervisorUids.length))throw new Error('Coaching in '+assigned[0].label+' needs a qualified team member. Add a coach or remove this skill.');
 }
 return {codes,requirements};
}
/** Coaching chosen by the planner. Allocations without a recorded choice hold gaps only, except where the task had already started. */
export function plannedCoaching<T>(allocation:{coachingSkillCodes?:unknown;trainingRequirements?:unknown},started=false):T[]{
 return (Array.isArray(allocation.coachingSkillCodes)||started)&&Array.isArray(allocation.trainingRequirements)?allocation.trainingRequirements as T[]:[];
}
