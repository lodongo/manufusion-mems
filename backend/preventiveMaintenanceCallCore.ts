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
