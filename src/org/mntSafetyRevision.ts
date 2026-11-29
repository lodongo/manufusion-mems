/** Adopt the latest linked revision in an editable assessment only.
 * Never alter a submitted historical snapshot. Adoption is not safety completion;
 * the caller still checks current risks, safeguards and permissions.
 */
export function adoptLatestSafetyRevision<
 T extends {registryTaskId?:string;registryVersion?:number;registrySafety?:unknown;risk:{registryInherited?:boolean}[]},
 R extends {taskId:string;version:number}
>(tasks:T[],registry:readonly R[],editable:boolean,identityMatches:(task:T,record:R)=>boolean):T[]{
 if(!editable)return tasks;
 let changed=false;
 const next=tasks.map(task=>{
  const current=registry.find(r=>r.taskId===task.registryTaskId);
  if(!current||!Number.isInteger(current.version)||current.version<1||current.version===task.registryVersion||!identityMatches(task,current))return task;
  changed=true;
  return {...task,registryVersion:current.version,registrySafety:undefined,risk:task.risk.filter(r=>!r.registryInherited)};
 });
 return changed?next:tasks;
}
