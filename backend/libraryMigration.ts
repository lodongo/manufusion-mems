// One-time automatic migration of every organization to the single Asset Engineering Library, then permanent removal
// of the retired V3 asset catalogue stores.
//
// Order and safeguards
//  1. Gate: nothing changes until the active library release verifies and holds the merged dictionary (all classes,
//     all candidate assemblies). A failed gate leaves everything untouched; the next start retries.
//  2. Per organization (idempotent marker per migration version; one instance at a time through a lease):
//     - equipment gets its engineering asset type from its asset class where the class is curated to one;
//     - assemblies linked to the V3 catalogue are relinked exactly to the same assembly type in the library
//       (candidate code, class and mapping kept), so no activity, task or risk content is lost;
//     - unlinked assemblies are matched to the library when the score is at least 50; weaker matches stay unlinked;
//     - records derived from the V3 catalogue are deleted: catalogue-backed PM schedules (with versions, batches,
//       expectations and scope policies), PM preferences, site activity setups, local PM catalogue snapshots, task
//       snapshots used only by deleted schedules, and PM work orders that never started. A work order with execution
//       evidence (time, materials, linked procurement, finance, inventory or safety records) is kept as a standalone
//       record and flagged, so finance postings and history stay intact. Audit events are never deleted.
//  3. After every organization is done, the V3 stores are deleted: the central catalogue versions, the pointer, the
//     V4 candidate staging and each organization's saved catalogue copy.
//  4. Once the migration is complete, a follow-up cleanup (own version and state) removes the retired catalogue's
//     maintenance-defaults copy stored on asset records. The record's creation stamp (dictionaryVersion) is kept as
//     history; current defaults are always read from the library.
// Every step is audited under the system actor. Nothing here authorizes maintenance execution.
import {FIRESTORE_BASE,deleteDoc,fieldEq,getDoc,googleRequest,isObj,listDocs,nowIso,runQuery,str,writeDoc,type Doc,type Obj} from './core';
import {commit,type Write} from './finCore';
import {audit} from './audit';
import {activeEngineeringRelease,readReleaseHeader} from './assetEngineeringLibrary';
import {CANDIDATE_CODE} from './assetEngineeringExtension';
import {isLibraryReference,libraryAssets,libraryReference,rankMatches} from './assetEngineeringCatalogue';
import {libraryDictionary} from './libraryDictionary';
import {hasMaintenanceReference} from './maintenanceTestDeletion';
import {pmOrderOwnership} from './maintenancePmScheduleDeletion';

export const LIBRARY_MIGRATION_VERSION='2026.12.18-one-library';
export const MATCH_THRESHOLD=50;
const STATE='module_workspaces/AST/settings/library_migration';
const LEASE='module_workspaces/AST/settings/library_migration_lease';
const ORG_MARKER=(org:string)=>'module_workspaces/AST/library_migrations/'+org;
const V3_STORES=['module_workspaces/AST/dictionary_versions','module_workspaces/AST/v4_candidate_releases'];
const V3_POINTER='module_workspaces/AST/settings/dictionary';
export const SNAPSHOT_CLEANUP_VERSION='2026.12.18-retired-snapshots';
const CLEANUP_STATE='module_workspaces/AST/settings/library_snapshot_cleanup';
const ACTOR={uid:'system',email:'system@mems',role:'system'};
const rows=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const texts=(v:unknown):string[]=>Array.isArray(v)?v.map(str).filter(Boolean):[];
const obj=(v:unknown):Obj=>isObj(v)?v:{};

function record(action:string,label:string,details:Obj,orgId=''){
 return audit([{category:'data',action,actor:ACTOR,orgId,target:{label},details:JSON.stringify(details).slice(0,1800),priority:'high',controls:['library_migration']}]);
}

// ---------------------------------------------------------------------------------------------------------------
// Firestore helpers: names of documents (including those that only hold subcollections) and recursive delete.
// ---------------------------------------------------------------------------------------------------------------
async function documentIds(collection:string,pageSize=300):Promise<string[]>{
 const res=await googleRequest(`${FIRESTORE_BASE}/${collection}?pageSize=${pageSize}&showMissing=true&mask.fieldPaths=_m`,'GET');
 if(res.status===404)return [];
 if(!res.ok)throw new Error('List failed for '+collection+': '+res.status+' '+(await res.text()).slice(0,200));
 const body=(await res.json()) as {documents?:Array<{name?:string}>};
 return (body.documents||[]).map(d=>str(d.name).split('/').pop()||'').filter(Boolean);
}
async function subcollections(docPath:string):Promise<string[]>{
 const res=await googleRequest(`${FIRESTORE_BASE}/${docPath}:listCollectionIds`,'POST',{pageSize:200});
 if(!res.ok)return [];
 return ((await res.json()) as {collectionIds?:string[]}).collectionIds||[];
}
/** Deletes a document and everything below it. Returns the number of documents removed. */
export async function deleteTree(docPath:string):Promise<number>{
 let n=0;
 for(const c of await subcollections(docPath))n+=await deleteCollection(docPath+'/'+c);
 await deleteDoc(docPath);
 return n+1;
}
async function deleteCollection(collection:string):Promise<number>{
 let n=0,previous='';
 for(let guard=0;guard<100000;guard++){
  const ids=await documentIds(collection);
  if(!ids.length)break;
  const key=ids.join('|');
  if(key===previous)throw new Error('Deletion is not progressing in '+collection);
  previous=key;
  for(let i=0;i<ids.length;i+=8)n+=(await Promise.all(ids.slice(i,i+8).map(id=>deleteTree(collection+'/'+id)))).reduce((a,b)=>a+b,0);
 }
 return n;
}
async function commitAll(writes:Write[]){for(let i=0;i<writes.length;i+=400)await commit(writes.slice(i,i+400));}

// ---------------------------------------------------------------------------------------------------------------
// Gate
// ---------------------------------------------------------------------------------------------------------------
/** The active release must hold the merged dictionary and all candidate assemblies before anything is changed. */
export async function libraryMigrationGate(){
 const releaseId=await activeEngineeringRelease();
 const header=await readReleaseHeader(releaseId);
 const d=await libraryDictionary();
 const candidates=Array.isArray(header.candidates)?header.candidates.length:0;
 const problems:string[]=[];
 if(d.classes.size<2000)problems.push('library dictionary has '+d.classes.size+' classes');
 if(candidates<998)problems.push('library has '+candidates+' candidate assemblies');
 if(!d.categories.length||!d.attributes.size)problems.push('library taxonomy incomplete');
 return {ok:!problems.length,problems,releaseId,libraryVersion:str(header.libraryVersion),classes:d.classes.size,candidates};
}

// ---------------------------------------------------------------------------------------------------------------
// Per-organization migration
// ---------------------------------------------------------------------------------------------------------------
type OrgResult={equipmentAssetSet:number;relinked:number;matched:number;leftUnlinked:number;schedulesDeleted:number;preferencesDeleted:number;siteSetupsDeleted:number;snapshotsDeleted:number;taskSnapshotsDeleted:number;workOrdersDeleted:number;workOrdersKept:number;documentsDeleted:number};

/** Plain decision for one V3-linked or unlinked assembly. Exported for tests. */
export function assemblyPlan(ref:Obj|null,name:string,candidates:Set<string>,library:Array<{code:string;name:string}>,preferred:Set<string>){
 if(ref&&isLibraryReference(ref))return {action:'keep' as const};
 if(ref){
  const code=str(ref.assemblyTypeCode)||str(ref.assemblyCode);
  if(CANDIDATE_CODE.test(code)&&candidates.has(code))return {action:'relink' as const,assemblyCode:code,classCode:str(ref.classCode),mappingCode:str(ref.mappingCode)||code};
 }
 const best=rankMatches(name,library.map(a=>({...a,aliases:[] as string[]})),8).map(x=>({code:x.item.code,score:Math.min(100,x.score+(preferred.has(x.item.code)?30:0))})).sort((a,b)=>b.score-a.score)[0];
 if(best&&best.score>=MATCH_THRESHOLD)return {action:'match' as const,assemblyCode:best.code,score:best.score};
 return {action:'unlinked' as const,score:best?.score||0};
}
const isV3Reference=(r:unknown)=>isObj(r)&&!isLibraryReference(r);

async function migrateOrganization(orgId:string,lib:Awaited<ReturnType<typeof libraryAssets>>,dict:Awaited<ReturnType<typeof libraryDictionary>>):Promise<OrgResult>{
 const base='organizations/'+orgId,col=base+'/structure',at=nowIso();
 const out:OrgResult={equipmentAssetSet:0,relinked:0,matched:0,leftUnlinked:0,schedulesDeleted:0,preferencesDeleted:0,siteSetupsDeleted:0,snapshotsDeleted:0,taskSnapshotsDeleted:0,workOrdersDeleted:0,workOrdersKept:0,documentsDeleted:0};
 const candidates=new Set(lib.assemblies.filter(a=>a.status==='CANDIDATE').map(a=>a.code));
 const assetByCode=new Map(lib.assets.map(a=>[a.code,a]));
 const nodes=await runQuery({from:[{collectionId:'structure'}]},base);
 const byId=new Map(nodes.map(n=>[n.id,n]));
 // 1. Equipment asset type from the curated asset class, only where no assemblies exist yet (so authored assemblies
 //    load without duplicating assemblies already on the equipment; those keep their class assemblies).
 const hasAssemblies=new Set(nodes.filter(n=>str(n.data.level)==='assembly'&&str(n.data.status)!=='inactive').map(n=>str(n.data.parentId)));
 for(const n of nodes.filter(n=>str(n.data.level)==='work_center'&&str(n.data.status)!=='inactive'&&!isObj(n.data.engineeringAsset)&&!hasAssemblies.has(n.id))){
  const cls=dict.classes.get(str(obj(n.data.attributes).equipmentClass));
  const asset=assetByCode.get(str(cls?.engineeringAssetCode));
  if(!asset)continue;
  const data={...n.data,engineeringAsset:{code:asset.code,name:asset.name,assetGroup:asset.assetGroup,releaseId:lib.releaseId,setAt:at,setBy:'system'},engineeringAssetHistory:[{at,by:'system',event:'library_migration',reason:'Set from asset class '+str(cls?.code),previous:null},...rows(n.data.engineeringAssetHistory)].slice(0,20),updatedAt:at};
  if(await writeDoc(col+'/'+n.id,data,{updateTime:n.updateTime})){out.equipmentAssetSet++;n.data=data;}
 }
 // 2. Assemblies: exact relink of V3 links, match of unlinked ones (>= 50), weaker ones stay unlinked.
 const library=lib.assemblies.map(a=>({code:a.code,name:a.name}));
 for(const n of nodes.filter(n=>str(n.data.level)==='assembly'&&str(n.data.status)!=='inactive')){
  const ref=isObj(n.data.catalogueAssembly)?n.data.catalogueAssembly:null;
  const parent=byId.get(str(n.data.parentId));
  const parentAsset=str(obj(parent?.data.engineeringAsset).code);
  const slots=assetByCode.get(parentAsset)?.assemblies||[];
  const plan=assemblyPlan(ref,str(n.data.name),candidates,library,new Set(slots.map(s=>s.assemblyCode)));
  if(plan.action==='keep')continue;
  if(plan.action==='unlinked'){out.leftUnlinked++;continue;}
  const slot=slots.find(s=>s.assemblyCode===plan.assemblyCode);
  const reference=plan.action==='relink'
   ?libraryReference(slot?parentAsset:'',plan.assemblyCode,slot?.role||str(ref?.role),slot?.sequence||1,'system',lib.releaseId,at,{classCode:plan.classCode,mappingCode:plan.mappingCode})
   :{...libraryReference(slot?parentAsset:'',plan.assemblyCode,slot?.role||'',slot?.sequence||1,'system',lib.releaseId,at),matchScore:plan.score};
  const data={...n.data,catalogueAssembly:reference,catalogueAssemblyHistory:[{at,by:'system',event:'library_migration',reason:plan.action==='relink'?'Exact relink of the retired V3 assembly type':'Automatic match, score '+plan.score,previous:ref},...rows(n.data.catalogueAssemblyHistory)].slice(0,20),updatedAt:at};
  if(await writeDoc(col+'/'+n.id,data,{updateTime:n.updateTime}))plan.action==='relink'?out.relinked++:out.matched++;
 }
 // 3. Records derived from the V3 catalogue.
 const [schedules,prefs,site,snapshots]=await Promise.all([runQuery({from:[{collectionId:'maintenance_pm_schedules'}]},base),listDocs(base+'/maintenance_pm_asset_preferences'),listDocs(base+'/site_catalogue_activities'),listDocs(base+'/maintenance_pm_local_catalogues')]);
 const v3Schedules=schedules.filter(s=>{const a=obj(s.data.assetActivityReference);return (s.data.catalogueBacked===true||isObj(s.data.assetActivityReference))&&a.localActivity!==true&&isV3Reference(a.catalogueReference);});
 const scheduleIds=new Set(v3Schedules.map(s=>s.id));
 const deletes:string[]=[];
 for(const p of prefs)if(isV3Reference(p.data.sourceReference)||isV3Reference(p.data.catalogueReference)){deletes.push(base+'/maintenance_pm_asset_preferences/'+p.id);out.preferencesDeleted++;}
 for(const s of site)if(isV3Reference(s.data.sourceReference)){deletes.push(base+'/site_catalogue_activities/'+s.id);out.siteSetupsDeleted++;}
 for(const s of snapshots)if(!str(s.data.referenceKey).startsWith('ael|')){deletes.push(base+'/maintenance_pm_local_catalogues/'+s.id);out.snapshotsDeleted++;}
 if(scheduleIds.size){
  const [batches,expectations,policies,orders]=await Promise.all([runQuery({from:[{collectionId:'maintenance_pm_batches'}]},base),runQuery({from:[{collectionId:'maintenance_pm_expectations'}]},base),runQuery({from:[{collectionId:'maintenance_pm_scope_policies'}]},base),runQuery({from:[{collectionId:'work_orders'}],where:fieldEq('source','preventive_maintenance')},base)]);
  const ownBatches=batches.filter(b=>scheduleIds.has(str(b.data.scheduleId))),batchIds=new Set(ownBatches.map(b=>b.id)),linked=new Set(ownBatches.flatMap(b=>texts(b.data.workOrderIds)));
  const owned=orders.filter(o=>pmOrderOwnership(o.data,scheduleIds,batchIds,linked.has(o.id))==='owned');
  // Work orders with execution evidence are kept as standalone records.
  const protectedCollections=['goods_issues','inventory_reservations','material_journal','mnt_supply_links','procurement_requirements','procurement_requisitions','procurement_quotations','procurement_orders','fin_requests','fin_journal','stores_issue_vouchers','maintenance_material_reconciliations','safety_incidents','drkms_documents','maintenance_time_bookings'];
  const dependent=owned.length?(await Promise.all(protectedCollections.map(c=>listDocs(base+'/'+c)))).flat():[];
  const evidence=(o:Doc)=>rows(o.data.sparesUsed).some(x=>Number(x.qty??x.quantity??x.issuedQty)>0)||!!str(o.data.wrCode)||!!str(o.data.parentWoCode)||['in_progress','completed','closed','executed','started'].includes(str(o.data.status))||dependent.some(d=>hasMaintenanceReference(d.data,o.id));
  const kept=owned.filter(evidence),removed=owned.filter(o=>!evidence(o)),removedIds=new Set(removed.map(o=>o.id));
  for(const o of kept){
   await writeDoc(base+'/work_orders/'+o.id,{...o.data,catalogueRetired:{at,by:'system',reason:'Its PM schedule was built from the retired V3 catalogue and was deleted; this order has execution records and is kept.',scheduleIds:[...new Set(rows(o.data.pmOccurrences).map(x=>str(x.scheduleId)))]}},{updateTime:o.updateTime});
   out.workOrdersKept++;
  }
  // Planning and execution windows: drop deleted orders; delete a window left empty.
  const windowPatches:Write[]=[];
  for(const wid of new Set([...ownBatches.map(b=>str(b.data.pmWindowId)),...removed.map(o=>str(o.data.pmWindowId))].filter(Boolean))){
   const d=await getDoc(base+'/maintenance_pm_windows/'+wid);if(!d)continue;
   const remaining=texts(d.data.workOrderIds).filter(c=>!removedIds.has(c));
   if(remaining.length)windowPatches.push({path:base+'/maintenance_pm_windows/'+wid,fields:{workOrderIds:remaining,updatedAt:at},mask:['workOrderIds','updatedAt'],updateTime:d.updateTime});else deletes.push(base+'/maintenance_pm_windows/'+wid);
  }
  for(const wid of new Set(removed.flatMap(o=>[str(o.data.windowId),...Object.values(obj(o.data.taskWindows)).map(str)]).filter(Boolean))){
   const d=await getDoc(base+'/maintenance_windows/'+wid);if(!d)continue;
   const tasks=rows(d.data.tasks),left=tasks.filter(t=>!removedIds.has(str(t.woCode)));
   if(!left.length)deletes.push(base+'/maintenance_windows/'+wid);
   else if(left.length!==tasks.length)windowPatches.push({path:base+'/maintenance_windows/'+wid,fields:{tasks:left,updatedAt:at},mask:['tasks','updatedAt'],updateTime:d.updateTime});
  }
  await commitAll(windowPatches);
  for(const s of v3Schedules)deletes.push(base+'/maintenance_pm_schedules/'+s.id);
  for(const b of ownBatches)deletes.push(base+'/maintenance_pm_batches/'+b.id);
  for(const e of expectations.filter(e=>scheduleIds.has(str(e.data.scheduleId))))deletes.push(base+'/maintenance_pm_expectations/'+e.id);
  for(const p of policies.filter(p=>scheduleIds.has(str(p.data.taskId))))deletes.push(base+'/maintenance_pm_scope_policies/'+p.id);
  for(const o of removed)deletes.push(base+'/work_orders/'+o.id);
  // Task snapshots used only by deleted schedules.
  const keepTasks=new Set(schedules.filter(s=>!scheduleIds.has(s.id)).map(s=>str(s.data.taskCode)));
  for(const code of new Set(v3Schedules.map(s=>str(s.data.taskCode)).filter(c=>c&&!keepTasks.has(c)))){deletes.push(base+'/maintenance_pm_asset_tasks/'+code);out.taskSnapshotsDeleted++;}
  out.schedulesDeleted=v3Schedules.length;out.workOrdersDeleted=removed.length;
 }
 for(let i=0;i<deletes.length;i+=8)out.documentsDeleted+=(await Promise.all(deletes.slice(i,i+8).map(p=>deleteTree(p)))).reduce((a,b)=>a+b,0);
 // The organization's saved copy of the retired catalogue.
 out.documentsDeleted+=await deleteCollection(base+'/asset_dictionary');
 const org=await getDoc(base);
 // Removes only the assetDictionary field (masked update without the field), guarded by the document version.
 if(org&&'assetDictionary' in org.data)await commit([{path:base,fields:{},mask:['assetDictionary'],updateTime:org.updateTime}]);
 return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------------------------------------------
async function takeLease(owner:string){
 const at=Date.now(),d=await getDoc(LEASE);
 if(!d)return writeDoc(LEASE,{owner,at},{exists:false});
 if(at-Number(d.data.at||0)<15*60000&&str(d.data.owner)!==owner)return false;
 return writeDoc(LEASE,{owner,at},{updateTime:d.updateTime});
}

/** Runs the migration once per version. Safe to call on every start; completed work is skipped. */
export async function runLibraryMigration(){
 const state=await getDoc(STATE);
 if(str(state?.data.version)===LIBRARY_MIGRATION_VERSION&&str(state?.data.state)==='complete')return {state:'complete',skipped:true,snapshots:await cleanupRetiredSnapshots()};
 const gate=await libraryMigrationGate();
 if(!gate.ok){await record('system.library_migration.blocked','Engineering library migration',{problems:gate.problems});return {state:'blocked',problems:gate.problems};}
 const owner=Math.random().toString(36).slice(2);
 if(!await takeLease(owner))return {state:'running_elsewhere'};
 const [lib,dict]=await Promise.all([libraryAssets(),libraryDictionary()]);
 const orgIds=await documentIds('organizations',300);
 const totals:Record<string,number>={};let done=0;const failures:string[]=[];
 for(const orgId of orgIds){
  const marker=await getDoc(ORG_MARKER(orgId));
  if(str(marker?.data.version)===LIBRARY_MIGRATION_VERSION&&str(marker?.data.state)==='complete'){done++;continue;}
  if(!await takeLease(owner))return {state:'lease_lost'};
  try{
   const r=await migrateOrganization(orgId,lib,dict);
   for(const [k,v] of Object.entries(r))totals[k]=(totals[k]||0)+v;
   await writeDoc(ORG_MARKER(orgId),{version:LIBRARY_MIGRATION_VERSION,state:'complete',releaseId:gate.releaseId,result:r,completedAt:nowIso()});
   await record('system.library_migration.organization','Engineering library migration',{releaseId:gate.releaseId,threshold:MATCH_THRESHOLD,...r},orgId);
   done++;
  }catch(e){failures.push(orgId+': '+(e instanceof Error?e.message:String(e)));}
 }
 if(failures.length){
  await writeDoc(STATE,{version:LIBRARY_MIGRATION_VERSION,state:'partial',organizations:orgIds.length,migrated:done,failures:failures.slice(0,20),updatedAt:nowIso()});
  await record('system.library_migration.partial','Engineering library migration',{failures:failures.slice(0,20)});
  return {state:'partial',failures};
 }
 // Every organization is on the library: remove the retired V3 stores permanently.
 let removed=0;
 for(const c of V3_STORES)removed+=await deleteCollection(c);
 await deleteDoc(V3_POINTER);removed++;
 await writeDoc(STATE,{version:LIBRARY_MIGRATION_VERSION,state:'complete',releaseId:gate.releaseId,libraryVersion:gate.libraryVersion,organizations:orgIds.length,totals,v3DocumentsDeleted:removed,threshold:MATCH_THRESHOLD,completedAt:nowIso()});
 await record('system.library_migration.complete','Engineering library migration',{organizations:orgIds.length,totals,v3DocumentsDeleted:removed});
 await deleteDoc(LEASE);
 return {state:'complete',organizations:orgIds.length,totals,v3DocumentsDeleted:removed,snapshots:await cleanupRetiredSnapshots()};
}

/** A maintenance-defaults copy on an asset record that did not come from the engineering library. */
export function retiredSnapshot(data:Obj):boolean{
 return isObj(data.maintenanceDefaults)&&str(data.maintenanceDefaults.source)!=='ael';
}

/** Removes retired catalogue copies from asset records, once per cleanup version, after the migration completes.
 *  Each removal is a masked update guarded by the record's version, so a concurrent edit is never overwritten;
 *  a record that changed meanwhile is retried on the next start. */
export async function cleanupRetiredSnapshots(){
 const done=await getDoc(CLEANUP_STATE);
 if(str(done?.data.version)===SNAPSHOT_CLEANUP_VERSION&&str(done?.data.state)==='complete')return {state:'complete',skipped:true};
 const migration=await getDoc(STATE);
 if(str(migration?.data.version)!==LIBRARY_MIGRATION_VERSION||str(migration?.data.state)!=='complete')return {state:'waiting_for_migration'};
 const orgIds=await documentIds('organizations',300);
 let cleaned=0;const failures:string[]=[];
 for(const orgId of orgIds){
  const assets=(await runQuery({from:[{collectionId:'assets'}]},'organizations/'+orgId)).filter(a=>retiredSnapshot(a.data));
  let orgCleaned=0;
  for(const a of assets){
   try{await commit([{path:'organizations/'+orgId+'/assets/'+a.id,fields:{},mask:['maintenanceDefaults'],updateTime:a.updateTime}]);orgCleaned++;}
   catch(e){failures.push(orgId+'/'+a.id+': '+(e instanceof Error?e.message:String(e)));}
  }
  if(orgCleaned){cleaned+=orgCleaned;await record('system.library_migration.snapshots','Retired catalogue copies removed from asset records',{assetsCleaned:orgCleaned},orgId);}
 }
 const state=failures.length?'partial':'complete';
 await writeDoc(CLEANUP_STATE,{version:SNAPSHOT_CLEANUP_VERSION,state,organizations:orgIds.length,assetsCleaned:cleaned,failures:failures.slice(0,20),completedAt:nowIso()});
 if(!failures.length)await record('system.library_migration.snapshots_complete','Retired catalogue copies removed',{organizations:orgIds.length,assetsCleaned:cleaned});
 return {state,assetsCleaned:cleaned,failures:failures.length};
}

export async function libraryMigrationHealth(){
 const [s,pointer,v3,v4,c]=await Promise.all([getDoc(STATE),getDoc(V3_POINTER),documentIds(V3_STORES[0],5),documentIds(V3_STORES[1],5),getDoc(CLEANUP_STATE)]);
 const removed=!pointer&&!v3.length&&!v4.length;
 const snapshotCleanup={version:str(c?.data.version),state:str(c?.data.state)||'pending',assetsCleaned:Number(c?.data.assetsCleaned||0)};
 return {version:str(s?.data.version),state:str(s?.data.state)||'pending',organizations:s?.data.organizations??null,totals:s?.data.totals??null,v3Removed:removed,snapshotCleanup,completedAt:str(s?.data.completedAt),verified:str(s?.data.version)===LIBRARY_MIGRATION_VERSION&&str(s?.data.state)==='complete'&&removed};
}
