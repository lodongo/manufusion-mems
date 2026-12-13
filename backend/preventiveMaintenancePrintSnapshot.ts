import {str,isObj,type Obj} from './core';
import type {PrintSnapshot,PrintCheck} from './preventiveMaintenancePrint';
const obj=(v:unknown):Obj=>isObj(v)?v:{};
const rows=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const texts=(v:unknown):string[]=>Array.isArray(v)?v.map(str).filter(Boolean):[];
const unique=(v:string[])=>[...new Set(v.map(x=>x.trim()).filter(Boolean))];
/** The caller must first revalidate every equipment-specific Safety record against the live register.
 * The immutable PDF is a controlled checklist, not permission to execute. */
export function pmPrintSnapshot(d:Obj,revision:string,timeZone:string):PrintSnapshot{
 if(d.source!=='preventive_maintenance'||!str(d.code)||!str(d.title)||!revision||!timeZone)throw Error('A called PM work order and revision are required');
 const tasks=rows(d.assessmentTasks),occurrences=rows(d.pmOccurrences);
 if(!tasks.length||!occurrences.length||occurrences.length>250)throw Error('Missing or excessive PM scope');
 if(new Set(occurrences.map(o=>str(o.taskId))).size!==occurrences.length)throw Error('Shared execution requires a reconciled paper reference; use mobile execution for this order until supported.');
 const checks:PrintCheck[]=occurrences.map(o=>{
  const t=tasks.find(x=>x.id===o.taskId),state=str(o.requiredMachineState);
  if(!t||!str(t.pmSafetyReviewedAt)||(!str(t.registryTaskId)&&!str(t.pmMasterSafetyReference))||!['run','non_run'].includes(state))throw Error('Complete equipment-specific Safety review for every check');
  const s=obj(t.registrySafety),classification=str(t.pmMasterSafetyReference)?'AC01':texts(s.classCodes)[0],isolation=str(t.isolation),program=obj(s.controlPrograms);
  if(!classification||!isolation||(!str(t.pmMasterSafetyReference)&&Number(s.version)!==Number(t.registryVersion)))throw Error('Current Safety class and safe working method required');
  const classLabel=classification==='AC03'?'Full LOTO':classification==='AC02'?'Short Intervention':classification==='AC01'?'No additional intervention (follow reviewed safeguards)':classification;
  const safety=unique([
   'Required machine state: '+state,
   'Safety classification: '+classLabel,
   str(t.pmMasterSafetyReference)?'Activity-master decision tree: AC01':'Equipment Safety record: '+str(t.registryTaskId)+' rev '+String(t.registryVersion),
   'Safe working method: '+isolation,
   'Permits: '+(texts(t.permitCodes).join(', ')||'None recorded in reviewed assessment'),
   ...rows(t.risk).map(r=>'Hazard: '+str(r.hazard)+' | Controls: '+str(r.controls)),
   ...rows(s.energyPlan).map(p=>'Isolation point: '+str(p.tag)+' | Required state: '+str(p.state)),
   ...rows(s.safetyDevices).map(p=>'Safeguard: '+str(p.tag)+' '+str(p.label)),
   ...rows(program.shortIntervention).map(p=>'Short Intervention: '+str(p.tag)+' '+str(p.procedure)),
   ...(obj(s.classificationVerdict).exception===true?['Independent Safety authorization required before physical work.']:[]),
  ]);
  const instructions=str(t.instructions);const activity=unique([str(t.title),str(t.description),instructions.startsWith('PM occurrence ')?'':instructions]).join('\n');
  const expected=unique([str(o.endState),str(t.completionCriteria),...texts(t.expectedOutcomes)]).join('\n');
  return {id:str(o.id),dueDate:str(o.dueDate),localTime:str(o.localTime)||null,dueAt:str(o.dueAt)||null,activity,expected,estimatedMinutes:Number(t.hours)*60,safety};
 });
 return {code:str(d.code),title:str(d.title),equipment:[str(d.unitCode),str(d.unitName)].filter(Boolean).join(' '),workGroup:str(d.workGroupName),revision,timeZone,checks};
}
