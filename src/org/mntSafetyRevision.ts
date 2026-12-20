// Never infer the equipment from a display name, a task, or the assembly.
// Both identifiers are server readings of the same work order's unitId.
export function assessmentEquipment(orderUnit:string|undefined,options:{loading:boolean;error:string;data:{equipmentId:string}|null},code:string){
 const unit=orderUnit?.trim()||'',confirmed=options.data?.equipmentId?.trim()||'';
 if(unit&&confirmed&&unit!==confirmed)return {id:'',error:'Equipment changed on '+code+'. Save your draft and reopen the work order to check the equipment.'};
 if(unit||confirmed)return {id:unit||confirmed,error:''};
 if(options.loading)return {id:'',error:''};
 if(options.error)return {id:'',error:'Could not load equipment for '+code+'. '+options.error};
 return {id:'',error:'No equipment is linked to '+code+'. Ask Maintenance to check the equipment on the work order, then retry.'};
}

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

// Keep the menu stable so an assessor can still inspect or change a saved
// decision. Only sequential navigation skips the already completed sections.
export function assessmentSectionStep(sections:readonly string[],step:number,direction:1|-1,reuseSafety:boolean){
 const within=(i:number)=>i>=0&&i<sections.length;
 let next=step+direction;
 if(reuseSafety){
  while(within(next)&&(sections[next]==='Safety'||sections[next]==='Safety Review'))next+=direction;
 }
 return within(next)?next:step;
}
