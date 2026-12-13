import {HttpError,str,isObj,type Obj} from './core';
import {validateExpectedWindow} from './maintenanceExpectedDates';
type Group={code:string;label:string;items:{code:string;label:string}[]};
export function validateSolutionPlan(raw:unknown,groups:Group[],type:string,cycle:{today:string;nextStart:string}){
 if(!Array.isArray(raw)||raw.length<1||raw.length>10||raw.some(x=>!isObj(x)))throw new HttpError(400,'Propose one to ten distinct solution actions.');
 const lookup=new Map(groups.flatMap(g=>g.items.map(i=>[i.code,{code:i.code,label:i.label,group:g.label,categoryCode:g.code}] as const)));
 const seen=new Set<string>();
 const plan=raw.map((x:Obj)=>{
  const code=str(x.code),scope=str(x.scope).trim(),durability=str(x.durability),start=str(x.expectedStart),end=str(x.expectedEnd),choice=lookup.get(code);
  if(!choice||seen.has(code))throw new HttpError(400,'Choose distinct active solution subcategories.');seen.add(code);
  if(!['temporary','permanent'].includes(durability))throw new HttpError(400,'Classify each solution as temporary or permanent.');
  if(scope.length<10||scope.length>1000)throw new HttpError(400,'Describe each proposed intervention (10–1000 characters).');
  if((['SOL-006','SOL-007','SOL-016'].includes(choice.categoryCode)||['SOL-015-02','SOL-015-52','SOL-015-53'].includes(choice.code))&&durability==='permanent')throw new HttpError(400,'Inspection, testing, specialist support or no intervention alone cannot be the permanent rectification. Choose a durable corrective intervention.');
  if(choice.code==='SOL-013-02'&&durability!=='temporary')throw new HttpError(400,'Temporary repair must be marked temporary.');
  validateExpectedWindow(type,start,end,cycle);
  return {...choice,scope,durability,expectedStart:start,expectedEnd:end};
 });
 if(plan.some(x=>x.durability==='temporary')&&!plan.some(x=>x.durability==='permanent'))throw new HttpError(400,'Temporary solutions require at least one separate permanent solution Work Order.');
 return plan;
}
export type SolutionPlan=ReturnType<typeof validateSolutionPlan>;
