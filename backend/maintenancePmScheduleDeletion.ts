/** Narrow development-only PM definition purge. No general maintenance dependency traversal. */
import {createHash,randomUUID} from 'node:crypto';
import {getDoc,listDocs,runQuery,fieldEq,HttpError,nowIso,str,isObj,type Doc,type Obj} from './core';
import {commit,withLock,type Write} from './finCore';
import {hasMaintenanceReference} from './maintenanceTestDeletion';
import {requireCleanupAuthorization,cleanupUseWrite} from './maintenanceCleanupAuthorization';
import type {OrgContext} from './guards';
const rows=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const obj=(v:unknown):Obj=>isObj(v)?v:{};
const texts=(v:unknown):string[]=>Array.isArray(v)?v.map(str).filter(Boolean):[];
const validId=(s:string)=>/^[a-f0-9]{32}$/.test(s);
type Entry={path:string;doc:Doc};
type Patch={path:string;doc:Doc;fields:Obj};
export function pmOrderOwnership(d:Obj,selected:Set<string>,batchIds:Set<string>,linked:boolean){
 const occ=rows(d.pmOccurrences),ids=[...new Set(occ.map(o=>str(o.scheduleId)).filter(Boolean))],bids=[...new Set([str(d.pmBatchId),...texts(d.pmBatchIds),...occ.map(o=>str(o.batchId))].filter(Boolean))];
 const related=linked||ids.some(id=>selected.has(id))||bids.some(id=>batchIds.has(id));
 if(!related)return 'unrelated';
 if(d.source!=='preventive_maintenance'||ids.some(id=>!selected.has(id))||bids.some(id=>!batchIds.has(id)))return 'shared';
 return 'owned';
}
async function plan(ctx:OrgContext){
 await requireCleanupAuthorization(ctx);
 const base='organizations/'+ctx.orgId,id=str(ctx.body.scheduleId),all=ctx.body.allSchedules===true;
 if(all?!!id:!validId(id))throw new HttpError(400,'Choose one PM schedule or all schedules.');
 const schedules=all?await runQuery({from:[{collectionId:'maintenance_pm_schedules'}]},base):[await getDoc(base+'/maintenance_pm_schedules/'+id)].filter((x):x is Doc=>!!x);
 if(!schedules.length)throw new HttpError(404,'No selected PM schedules remain.');
 // Catalogue-backed schedules are retained even during development cleanup.
 if(schedules.some(s=>isObj(s.data.assetActivityReference)||s.data.catalogueBacked===true))throw new HttpError(409,'Preconfigured asset PM schedules cannot be permanently deleted. Disable them instead. For test cleanup, select an independent manual schedule.');
 const ids=new Set(schedules.map(s=>s.id)),read=(c:string,field:string)=>all?runQuery({from:[{collectionId:c}]},base):runQuery({from:[{collectionId:c}],where:fieldEq(field,id)},base);
 const [batches,expectations,policies,orders]=await Promise.all([read('maintenance_pm_batches','scheduleId'),read('maintenance_pm_expectations','scheduleId'),read('maintenance_pm_scope_policies','taskId'),runQuery({from:[{collectionId:'work_orders'}],where:fieldEq('source','preventive_maintenance')},base)]);
 const selectedBatches=batches.filter(b=>ids.has(str(b.data.scheduleId))),batchIds=new Set(selectedBatches.map(b=>b.id)),linked=new Set(selectedBatches.flatMap(b=>texts(b.data.workOrderIds)));
 const byOrder=new Map(orders.map(o=>[o.id,o]));
 // Explicit links also catch stale or malformed source fields without deleting a non-PM order.
 for(const code of linked)if(!byOrder.has(code)){if(!/^[A-Za-z0-9_-]+$/.test(code))throw new HttpError(409,'Invalid linked work order reference.');const doc=await getDoc(base+'/work_orders/'+code);if(doc)byOrder.set(code,doc);}
 const owned:Doc[]=[],blockers:string[]=[];
 for(const o of byOrder.values()){const ownership=pmOrderOwnership(o.data,ids,batchIds,linked.has(o.id));if(ownership==='shared')blockers.push('Shared work order '+o.id+' also belongs to another schedule. Select all related schedules using Delete all, or resolve the shared order first.');else if(ownership==='owned')owned.push(o);}
 const orderIds=new Set(owned.map(o=>o.id)),entries=new Map<string,Entry>(),patches:Patch[]=[];
 const add=(collection:string,doc:Doc)=>{const path=base+'/'+collection+'/'+doc.id;entries.set(path,{path,doc});};
 for(const s of schedules)add('maintenance_pm_schedules',s);
 for(const b of selectedBatches)add('maintenance_pm_batches',b);
 for(const e of expectations.filter(e=>ids.has(str(e.data.scheduleId))))add('maintenance_pm_expectations',e);
 for(const p of policies.filter(p=>ids.has(str(p.data.taskId))))add('maintenance_pm_scope_policies',p);
 for(const o of owned)add('work_orders',o);
 const children:[string,string][]=[...schedules.map(s=>['maintenance_pm_schedules/'+s.id,'versions'] as [string,string]),...selectedBatches.map(b=>['maintenance_pm_batches/'+b.id,'revisions'] as [string,string]),...policies.filter(p=>ids.has(str(p.data.taskId))).map(p=>['maintenance_pm_scope_policies/'+p.id,'versions'] as [string,string]),...owned.flatMap(o=>[['work_orders/'+o.id,'pm_paper_events'],['work_orders/'+o.id,'pm_paper_documents']] as [string,string][])];
 // Bound parallel reads; do not scan unrelated maintenance records.
 for(let i=0;i<children.length;i+=16)await Promise.all(children.slice(i,i+16).map(async ([parent,child])=>{for(const d of await listDocs(base+'/'+parent+'/'+child))add(parent+'/'+child,d);}));
 const pmWindows=new Set([...selectedBatches.map(b=>str(b.data.pmWindowId)),...owned.map(o=>str(o.data.pmWindowId))].filter(Boolean));
 const actualWindows=new Set(owned.flatMap(o=>[str(o.data.windowId),...Object.values(obj(o.data.taskWindows)).map(str),...Object.values(obj(o.data.taskExecution)).map(e=>str(obj(e).windowId))]).filter(Boolean));
 const safeId=(s:string)=>/^[A-Za-z0-9_.-]+$/.test(s)&&s!=='.'&&s!=='..';
 for(const wid of pmWindows){if(!safeId(wid))throw new HttpError(409,'Invalid PM window reference.');const d=await getDoc(base+'/maintenance_pm_windows/'+wid);if(!d)continue;const remaining=texts(d.data.workOrderIds).filter(code=>!orderIds.has(code));if(remaining.length)patches.push({path:base+'/maintenance_pm_windows/'+wid,doc:d,fields:{workOrderIds:remaining,updatedAt:nowIso()}});else add('maintenance_pm_windows',d);}
 for(const wid of actualWindows){if(!safeId(wid))throw new HttpError(409,'Invalid maintenance window reference.');const d=await getDoc(base+'/maintenance_windows/'+wid);if(!d)continue;const tasks=rows(d.data.tasks);if(tasks.some(t=>!orderIds.has(str(t.woCode)))){blockers.push('Shared execution window '+wid+' contains other work. Resolve the shared window first.');continue;}if(tasks.some(t=>orderIds.has(str(t.woCode))))add('maintenance_windows',d);}
 // Only explicitly owned work-order auxiliary records; never purge procurement, inventory, accounting or other maintenance requests.
 for(let i=0;i<owned.length;i+=12)await Promise.all(owned.slice(i,i+12).map(async o=>{
  const d=o.data;
  // Embedded planned resources are not transactions. Inspect actual linked records separately.
  if(rows(d.sparesUsed).some(x=>Number(x.qty??x.quantity??x.issuedQty)>0))blockers.push('Work order '+o.id+' has recorded material consumption.');
  if(str(d.wrCode)||str(d.parentWoCode)||str(d.rootWoCode))blockers.push('Work order '+o.id+' has a separate maintenance lineage.');

  const [bookings,suborders,requests]=await Promise.all([runQuery({from:[{collectionId:'maintenance_time_bookings'}],where:fieldEq('woCode',o.id)},base),runQuery({from:[{collectionId:'work_orders'}],where:fieldEq('parentWoCode',o.id)},base),runQuery({from:[{collectionId:'work_requests'}],where:fieldEq('woCode',o.id)},base)]);
  if(suborders.some(x=>!orderIds.has(x.id))||requests.length)blockers.push('Work order '+o.id+' has a separate maintenance request or sub-order. Resolve it separately.');
  for(const b of bookings)add('maintenance_time_bookings',b);
 }));
 // Never infer a financial transaction merely from an embedded resource row. Check actual downstream documents.
 const protectedCollections=['goods_issues','inventory_reservations','material_journal','mnt_supply_links','procurement_requirements','procurement_requisitions','procurement_quotations','procurement_orders','fin_requests','fin_journal','stores_issue_vouchers','maintenance_material_reconciliations','safety_incidents','drkms_documents'];
 const dependent=(await Promise.all(protectedCollections.map(async collection=>({collection,docs:await listDocs(base+'/'+collection)}))));
 const linkedIds=new Set(orderIds);
 for(const o of owned){const request=str(obj(o.data.costApproval).requestId);if(request)linkedIds.add(request);for(const v of Object.values(obj(o.data.taskPlanning)))for(const p of Object.values(obj(v))){const req=str(obj(p).requirementId);if(req)linkedIds.add(req);}}
 for(const {collection,docs} of dependent)for(const doc of docs){
  const matches=[...orderIds].filter(code=>hasMaintenanceReference(doc.data,code));
  if(!matches.length&&!linkedIds.has(doc.id)&&![...linkedIds].some(code=>hasMaintenanceReference(doc.data,code)))continue;
  // A released supply link is historical; it cannot allocate stock or initiate procurement.
  // Remove only a link whose direct work-order owner is in this purge, never its shared requirement.
  if(collection==='mnt_supply_links'&&orderIds.has(str(doc.data.woCode))&&str(doc.data.status)==='released'){add(collection,doc);continue;}
  // Empty reconciliations are planning artifacts, not actual movements.
  if(collection==='maintenance_material_reconciliations'&&matches.length===1&&!rows(doc.data.consumption).length&&!rows(doc.data.issues).length&&!Number(doc.data.actualCost)){add(collection,doc);continue;}
  blockers.push('Linked '+collection+' / '+doc.id+' — '+(matches.join(', ')||'referenced transaction')+'; reconcile through the owning module.');
 }
 const sorted=[...entries.values()].sort((a,b)=>a.path.localeCompare(b.path));patches.sort((a,b)=>a.path.localeCompare(b.path));blockers.sort();
 if(sorted.length+patches.length+2>470)blockers.push('Too many records for a single safe atomic deletion ('+(sorted.length+patches.length+2)+' writes). Select a smaller schedule scope.');
 const fingerprint=createHash('sha256').update(JSON.stringify({all,id,entries:sorted.map(e=>[e.path,e.doc.updateTime]),patches:patches.map(e=>[e.path,e.doc.updateTime,e.fields.workOrderIds]),blockers})).digest('hex');
 return {entries:sorted,patches,blockers,fingerprint,counts:{schedules:schedules.length,staged:selectedBatches.filter(b=>b.data.status==='staged').length,called:selectedBatches.filter(b=>b.data.status==='called').length,otherBatches:selectedBatches.filter(b=>!['staged','called'].includes(str(b.data.status))).length,workOrders:owned.length},scheduleIds:[...ids].sort(),orderIds:[...orderIds].sort()};
}
function view(p:Awaited<ReturnType<typeof plan>>){return {fingerprint:p.fingerprint,counts:p.counts,blockers:p.blockers,total:p.entries.length,workOrders:p.orderIds};}
export async function previewPmScheduleDeletion(ctx:OrgContext){return view(await plan(ctx));}
export async function purgePmScheduleDeletion(ctx:OrgContext){
 await requireCleanupAuthorization(ctx);
 if(ctx.body.confirm!=='DELETE')throw new HttpError(400,'Type DELETE to confirm permanent PM schedule deletion.');
 return withLock(ctx.orgId,'maintenance_pm_lifecycle',()=>withLock(ctx.orgId,'maintenance_operations',()=>withLock(ctx.orgId,'maintenance_po_commitment',()=>withLock(ctx.orgId,'inventory_movements',async()=>{
  const p=await plan(ctx);if(p.fingerprint!==ctx.body.fingerprint)throw new HttpError(409,'PM records changed. Preview again.');if(p.blockers.length)throw new HttpError(409,p.blockers.slice(0,8).join('; '));
  const receipt='PM_'+randomUUID(),at=nowIso(),base='organizations/'+ctx.orgId;
  const writes:Write[]=p.entries.map(e=>({path:e.path,delete:true,updateTime:e.doc.updateTime}));
  for(const e of p.patches)writes.push({path:e.path,fields:e.fields,mask:Object.keys(e.fields),updateTime:e.doc.updateTime});
  writes.push({path:base+'/maintenance_cleanup_batches/'+receipt,fields:{batchId:receipt,action:'pm_schedule_permanent_delete',orgId:ctx.orgId,testMode:true,environment:'development',deletedAt:at,deletedBy:ctx.uid,deletedByName:[str(ctx.me.data.firstName),str(ctx.me.data.lastName)].filter(Boolean).join(' ')||ctx.actor.email,reason:'PM schedule test cleanup',counts:p.counts,scheduleIds:p.scheduleIds,workOrderIds:p.orderIds,deleted:p.entries.map(e=>e.path.slice(base.length+1)),retained:[]},exists:false},cleanupUseWrite(ctx,await requireCleanupAuthorization(ctx)));
  await commit(writes);return {ok:true,receipt,...view(p)};
 }))));
}
