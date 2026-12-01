// External specialists and hired tools or equipment assessed on a maintenance task are bought, not booked on trust.
// At planning they become a service purchase requirement (manager approval, chart of authority, purchase order), the
// order is linked back to the task, and only then can the specialist be confirmed or the hire booked. Acceptance of the
// service on the order posts the cost (SVC_ACCEPT) to the work order's cost center, so nothing reaches the work order
// without a journal.

export type ExternalKind='specialist'|'hire';
type Obj=Record<string,unknown>;
const str=(v:unknown)=>typeof v==='string'?v:'';
const obj=(v:unknown):Obj=>v&&typeof v==='object'&&!Array.isArray(v)?v as Obj:{};
const rows=(v:unknown):Obj[]=>Array.isArray(v)?v.map(obj):[];

/** Key of the task planning entry holding the procurement of an external resource. */
export const externalPlanKey=(kind:ExternalKind,resourceId='')=>kind==='specialist'?'externalSpecialist':'hire_'+resourceId;
/** Purchase requirement resource id, distinct from assessed spares and services. */
export const externalResourceId=(kind:ExternalKind,resourceId='')=>kind==='specialist'?'specialist':'hire_'+resourceId;
/** Cost nature recorded on SVC_ACCEPT so work-order costing classifies the posted amount. */
export const externalCostNature=(kind:string)=>kind==='specialist'?'EXTERNAL_SPECIALIST':kind==='hire'?'EQUIPMENT_HIRE':'EXTERNAL_SERVICE';

/** Technical notes for the requirement, built only from the approved assessment and the work order. */
export function externalTechnical(kind:ExternalKind,task:Obj,resource:Obj,wo:{id:string;window?:{start:string;end:string}|null}):string{
 const title=str(task.title)||str(task.description);
 if(kind==='specialist'){
  const ext=obj(task.externalResource);
  return [
   `External specialist: ${str(ext.type)}`,
   `Persons ${Number(ext.persons)||1}, ${Number(ext.hours)||'—'} hours per person`,
   rows(ext.skillRequirements).length?'Skills: '+rows(ext.skillRequirements).map(r=>(str(r.skillLabel)||str(r.skillCode))+' ('+str(r.level)+')').join(', '):'',
   str(ext.notes)&&'Notes: '+str(ext.notes),
   `Work order ${wo.id}, task ${title}`,
  ].filter(Boolean).join('\n');
 }
 return [
  `Hire of ${str(resource.kind)||'tool'}: ${str(resource.name)} × ${Number(resource.quantity)||1}`,
  [str(resource.category),str(resource.family),str(resource.catalogueCode)].filter(Boolean).join(' / '),
  wo.window?`Required from ${wo.window.start} to ${wo.window.end}`:'',
  `Work order ${wo.id}, task ${title}`,
 ].filter(Boolean).join('\n');
}

/** Problems with linking a purchase order line to the requirement raised for this external resource. */
export function externalOrderProblem(po:{id:string;data:Obj}|null,lineNo:unknown,requirementId:string):string{
 if(!requirementId)return 'Raise the purchase requirement for this external resource first.';
 if(!po||!['open','sent','partial','full'].includes(str(po.data.status)))return 'Choose an approved purchase order.';
 const line=rows(po.data.lines).find(l=>Number(l.no)===Number(lineNo));
 if(!line||str(line.type)!=='service')return 'Choose a service line of the purchase order.';
 const linked=str(po.data.requirementId)===requirementId||str(po.data.requirementNumber)===requirementId||(Array.isArray(po.data.requirementIds)&&(po.data.requirementIds as unknown[]).map(String).includes(requirementId))||str(line.requirementId)===requirementId;
 return linked?'':'The purchase order must originate from this task’s purchase requirement.';
}

/** True when a live purchase order is linked to the planning entry. */
export const externalSecured=(entry:Obj,orderLive:boolean)=>str(entry.status)==='secured'&&!!str(entry.poId)&&orderLive;

/** Closure: an external resource bought through procurement must have its service accepted (and so posted). */
export function externalClosureProblem(label:string,entry:Obj,po:{data:Obj}|null):string{
 if(!str(entry.requirementId))return '';
 if(!po||!rows(po.data.receipts).some(r=>str(r.status)==='accepted'))return 'Complete procurement service acceptance for '+label+' before closure.';
 return '';
}
