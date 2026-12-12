export type DisciplineRequirement={code:string;requirement:'M'|'D'};
export const RETIRED_MULTIDISCIPLINARY='DIS-066';
export function normalizeDisciplineRequirements(value:unknown):DisciplineRequirement[]{
 const map=new Map<string,DisciplineRequirement>();
 for(const item of Array.isArray(value)?value:[]){
  const r=typeof item==='string'?{code:item,requirement:'M'}:item;
  if(!r||typeof r!=='object'||typeof r.code!=='string'||!r.code.trim()||r.code===RETIRED_MULTIDISCIPLINARY||!['M','D'].includes(r.requirement))continue;
  if(!map.has(r.code)||r.requirement==='M')map.set(r.code,{code:r.code,requirement:r.requirement});
 }
 return [...map.values()].sort((a,b)=>Number(b.requirement==='M')-Number(a.requirement==='M')||a.code.localeCompare(b.code));
}
export function primaryDiscipline(rows:DisciplineRequirement[],preferred=''){
 return rows.find(r=>r.code===preferred&&r.requirement==='M')?.code||rows.find(r=>r.requirement==='M')?.code||'';
}
