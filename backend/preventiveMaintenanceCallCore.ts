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
 return JSON.stringify([b.path,b.nodeId,b.equipmentId,b.discipline,b.maintenanceTypeCode||'MAI-001',b.machineState,b.pmActivityMode||'',mode==='activity'?b.activity:'',mode==='frequency'?[b.frequencyUnit,b.frequency]:null]);
}
export function dedupKey(p:Record<string,unknown>,o:Occurrence){
 // Never substitute a different task, assembly, required state, expected result, date or revision.
 // Retry lineage remains independent of ordinary recurrence.
 return JSON.stringify([p.path,p.nodeId,p.discipline,p.maintenanceTypeCode||'MAI-001',p.riskLevelCode||'',p.activity,p.taskCode,p.releaseId,p.taskVersion,p.durationMinutes,p.machineState,p.pmActivityMode||'',p.endState,p.timeZone,o.dueDate,o.dueAt,o.scheduledStart,o.scheduledEnd,o.meterThreshold??null]);
}
export function chunk<T>(items:T[],size:number):T[][]{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;}

/** Approximate interval length is used ONLY to order exact, explicitly shareable evidence. */
export function sharedPriority(a:{id:string;data:Record<string,unknown>},b:{id:string;data:Record<string,unknown>},mode:string){
 const weights:Record<string,number>={hour:1/24,shift:1/3,day:1,week:7,month:365.25/12,year:365.25};
 const n=(v:typeof a)=>(weights[String(v.data.frequencyUnit)]||0)*(Number(v.data.frequency)||0);
 return (mode==='longer_first'?n(b)-n(a):mode==='shorter_first'?n(a)-n(b):0)||a.id.localeCompare(b.id);
}

/** Retry groups with unattempted/oldest batches first; retain original shared-execution ordering inside each group. */
export function fairCallGroups<T extends {data:Record<string,unknown>}>(groups:T[][]):T[][]{
 const last=(group:T[])=>group.reduce((oldest,b)=>Math.min(oldest,Date.parse(String(b.data.callLastBlockedAt||''))||0),Number.POSITIVE_INFINITY);
 return [...groups].sort((a,b)=>last(a)-last(b));
}
