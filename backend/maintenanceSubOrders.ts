/**
 * Sub-order numbering and inherited fields. A sub-order is numbered from its root order (WO00000042_1, _2 ...):
 * existing children, legacy children and deleted children all count, so no number is ever reused.
 * Used by planned break-in sub-orders, executed break-in jobs booked from task feedback, and work requests raised
 * from a PM finding (their confirmation creates a sub-order of the PM order).
 */
import {HttpError,listDocs,str,type Doc,type Obj} from './core';

export const SUB_ORDER_KEYS=['assemblyId','assemblyCode','assemblyName','unitId','unitCode','unitName','costCenterId','costCenterCode','costCenterName','siteId','siteCode','siteName','assetTag','assetName','assetClass','criticalityCode','criticalityLabel','criticalityColor','priorityCode','priorityLabel','disciplineCode','disciplineLabel','requestedBy','requestedByName','requestedAt'] as const;

/** Fields a sub-order inherits from its parent (place, cost center, asset, criticality, priority, discipline). */
export function subOrderBase(parent:Obj):Obj{return Object.fromEntries(SUB_ORDER_KEYS.map(k=>[k,str(parent[k])]));}

export function rootCodeOf(parent:Doc):string{
 const root=str(parent.data.rootWoCode)||parent.id.split('_')[0];
 if(!/^WO\d{8}$/.test(root))throw new HttpError(409,'Original work order number is invalid.');
 return root;
}

/** Next free sub-order number under the parent's root order. Call inside the maintenance operations lock. */
export async function nextSubOrderCode(orgId:string,parent:Doc):Promise<{code:string;rootCode:string;sequence:number}>{
 const rootCode=rootCodeOf(parent);
 const family=(await listDocs('organizations/'+orgId+'/work_orders')).filter(x=>x.data.rootWoCode===rootCode||x.data.parentWoCode===rootCode||x.id.startsWith(rootCode+'_'));
 // Existing legacy children retain their identifiers and count in the sequence. No number is reused.
 const deleted=(await listDocs('organizations/'+orgId+'/maintenance_deletion_audit')).filter(x=>x.data.kind==='order'&&(x.data.rootWoCode===rootCode||str(x.data.code).startsWith(rootCode+'_')));
 const sequence=Math.max(family.length+deleted.length,0,
  ...family.map(x=>Number(x.data.subOrderSequence)||Number(x.id.startsWith(rootCode+'_')?x.id.slice(rootCode.length+1):0)||0),
  ...deleted.map(x=>Number(x.data.subOrderSequence)||Number(str(x.data.code).startsWith(rootCode+'_')?str(x.data.code).slice(rootCode.length+1):0)||0))+1;
 if(sequence>999999999)throw new HttpError(409,'Sub-order numbering is exhausted.');
 return {code:rootCode+'_'+sequence,rootCode,sequence};
}
