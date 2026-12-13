export type TrainingEmployee={uid:string;skills:ReadonlySet<string>};
export type TrainingRequirement={uid:string;skillCode:string;label:string;supervisorUids:string[]};
export function trainingCoverage(required:readonly string[],employees:readonly TrainingEmployee[],names:ReadonlyMap<string,string>){
 const codes=[...new Set(required.filter(Boolean))],label=(code:string)=>names.get(code)||code;
 const coverage=codes.map(code=>({code,label:label(code),covered:employees.some(e=>e.skills.has(code))}));
 const trainees:TrainingRequirement[]=employees.flatMap(e=>codes.filter(code=>!e.skills.has(code)).map(code=>({uid:e.uid,skillCode:code,label:label(code),supervisorUids:employees.filter(other=>other.uid!==e.uid&&other.skills.has(code)).map(other=>other.uid)})));
 return {required:coverage,missing:coverage.filter(x=>!x.covered).map(({code,label})=>({code,label})),trainees};
}
