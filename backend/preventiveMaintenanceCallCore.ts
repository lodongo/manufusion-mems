import {createHash} from 'node:crypto';
import type {Occurrence} from './preventiveMaintenanceGeneration';
export const pmWindowId=(equipmentId:string,week:string)=>createHash('sha256').update(JSON.stringify([equipmentId,week])).digest('hex');
export function orderGroups(occurrences:Occurrence[]){
 const seen=new Set<string>(),groups=new Map<string,Occurrence[]>();
 for(const o of occurrences){if(!o.id||seen.has(o.id)||!o.scheduledStart||!o.scheduledEnd||o.scheduledStart>o.scheduledEnd||o.dueDate<o.scheduledStart||o.dueDate>o.scheduledEnd)throw Error('Invalid or duplicate PM occurrence');seen.add(o.id);const key=o.scheduledStart+'|'+o.scheduledEnd;groups.set(key,[...(groups.get(key)||[]),o]);}
 return [...groups.values()];
}
export function validatePmTaskScope(expected:{id:string;taskCode:string;releaseId:string;version:number}[],tasks:{id:string;catalogueReference?:{taskCode:string;releaseId:string;version:number}}[]){
 if(expected.some(e=>{const t=tasks.find(t=>t.id===e.id);return !t||t.catalogueReference?.taskCode!==e.taskCode||t.catalogueReference?.releaseId!==e.releaseId||t.catalogueReference?.version!==e.version;}))throw Error('Every called PM occurrence and its catalogue revision must remain in the assessment. Raise a separate sub-order for additional scope.');
}

export type Consolidation='separate'|'compatible'|'activity'|'frequency';
export function groupingKey(b:Record<string,unknown>,mode:Consolidation,id:string){
 if(mode==='separate')return JSON.stringify([id]);
 return JSON.stringify([b.path,b.nodeId,b.equipmentId,b.discipline,b.machineState,mode==='activity'?b.activity:'',mode==='frequency'?[b.frequencyUnit,b.frequency]:null]);
}
export function dedupKey(p:Record<string,unknown>,o:Occurrence){
 // Never substitute a different task, assembly, required state, expected result, date or revision.
 // Retry lineage remains independent of ordinary recurrence.
 return JSON.stringify([p.path,p.nodeId,p.discipline,p.activity,p.taskCode,p.releaseId,p.taskVersion,p.durationMinutes,p.machineState,p.endState,p.timeZone,o.dueDate,o.dueAt,o.scheduledStart,o.scheduledEnd,o.meterThreshold??null]);
}
export function chunk<T>(items:T[],size:number):T[][]{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;}
