import {commitChecked,fieldEq,getDoc,HttpError,isObj,nowIso,runQuery,str,type Doc,type Obj} from './core';
import {readAssetMaintenanceDefaults,V3_VERSION,V3_MANIFEST_SHA} from './assetCatalogueV3';
import {allowedAt} from './scopeGuard';
import type {OrgContext} from './guards';

const path=(org:string,id:string)=>`organizations/${org}/structure/${id}`;
const norm=(v:unknown)=>str(v).trim().toLowerCase().replace(/\s+/g,' ');
export function planDefaultAssemblies(mappings:Obj[],existing:Array<{id:string;data:Obj}>,equipmentCode:string){
 const used=new Set(existing.map(n=>n.id));
 const adopted=new Set(existing.filter(n=>str(n.data.level)==='assembly'&&isObj(n.data.catalogueAssembly)).map(n=>str((n.data.catalogueAssembly as Obj).mappingCode)));
 const names=new Set(existing.filter(n=>str(n.data.level)==='assembly').map(n=>norm(n.data.name)));
 const create:Array<{id:string;segment:string;mapping:Obj}>=[],manualMatches:string[]=[];
 let next=1;
 for(const mapping of mappings){
  const mappingCode=str(mapping.code),name=str(mapping.name);
  if(!mappingCode||!name||!str(mapping.assemblyTypeCode))throw new HttpError(409,'Incomplete default assembly mapping.');
  if(adopted.has(mappingCode))continue;
  if(names.has(norm(name))){manualMatches.push(name);continue;}
  while(next<=99&&used.has(equipmentCode+'-'+String(next).padStart(2,'0')))next++;
  if(next>99)throw new HttpError(409,'Assembly numbering capacity is exhausted. Review existing assemblies.');
  const segment=String(next++).padStart(2,'0'),id=equipmentCode+'-'+segment;
  used.add(id);names.add(norm(name));adopted.add(mappingCode);create.push({id,segment,mapping});
 }
 return {create,manualMatches,alreadyLoaded:mappings.length-create.length-manualMatches.length};
}
// A completed class/version import is not repeated on every visit. Preserve subsequent
// user edits and same-name manual assemblies; incomplete imports resume automatically.
export function equipmentDefaultsPending(data:Obj):boolean{
 const attrs=isObj(data.attributes)?data.attributes:{};
 const classCode=str(attrs.equipmentClass);
 if(str(data.level)!=='work_center'||str(data.status)==='inactive'||!classCode)return false;
 const marker=isObj(data.defaultAssemblyImport)?data.defaultAssemblyImport:{};
 return str(marker.version)!==V3_VERSION||str(marker.classCode)!==classCode||!['loaded','review_manual_matches'].includes(str(marker.state));
}
export async function loadEquipmentDefaultAssemblies(ctx:OrgContext,equipmentId:string){
 const equipment=await getDoc(path(ctx.orgId,equipmentId));
 if(!equipment||str(equipment.data.level)!=='work_center')throw new HttpError(404,'Equipment unit not found.');
 if(str(equipment.data.status)==='inactive')throw new HttpError(409,'Inactive equipment cannot receive default assemblies.');
 if(!await allowedAt(ctx,['ADM.structure'],equipmentId,'write'))throw new HttpError(403,'Organization design write rights are required at this equipment.');
 const attrs=isObj(equipment.data.attributes)?equipment.data.attributes:{};
 const classCode=str(attrs.equipmentClass);
 if(!classCode)throw new HttpError(400,'Classify the equipment before loading default assemblies.');
 const marker=isObj(equipment.data.defaultAssemblyImport)?equipment.data.defaultAssemblyImport:{};
 const pinned=str(marker.classCode)===classCode?str(marker.version):'';
 const d=await readAssetMaintenanceDefaults(classCode,pinned,'');
 if(!d.available)return {available:false,created:0,total:0,alreadyLoaded:0,manualMatches:[],message:'V3 catalogue not active. Existing equipment is retained.'};
 const docs=await runQuery({from:[{collectionId:'structure'}],where:fieldEq('parentId',equipmentId)},`organizations/${ctx.orgId}`);
 const p=planDefaultAssemblies(d.assemblies,docs,str(equipment.data.code));
 let created=0;
 // Batches leave any successfully committed records intact; rerun is idempotent.
 for(let i=0;i<p.create.length;i+=40){
  const parent:Doc|null=await getDoc(path(ctx.orgId,equipmentId));
  if(!parent?.updateTime||!isObj(parent.data.attributes)||str(parent.data.attributes.equipmentClass)!==classCode||str(parent.data.status)==='inactive')throw new HttpError(409,'Equipment changed during assembly import. Refresh and retry.');
  const at=nowIso(),batch=p.create.slice(i,i+40);
  const writes:Parameters<typeof commitChecked>[0]=batch.map(({id,segment,mapping})=>({
   path:path(ctx.orgId,id),precondition:{exists:false},data:{level:'assembly',tier:0,parentId:equipmentId,segment,code:id,name:str(mapping.name),description:'Catalogue candidate; installed configuration and quantity require confirmation.',status:'active',managerUid:'',managerName:'',managerRoleCode:'',managerRoleTitle:'',attributes:{},roleCodes:[],createdAt:at,createdBy:ctx.uid,updatedAt:at,catalogueAssembly:{version:V3_VERSION,manifestSha256:V3_MANIFEST_SHA,classCode,mappingCode:str(mapping.code),assemblyTypeCode:str(mapping.assemblyTypeCode),reviewRequired:true,executionAuthorized:false,quantity:null}}
  }));
  writes.push({path:path(ctx.orgId,equipmentId),data:{...parent.data,defaultAssemblyImport:{version:V3_VERSION,classCode,state:'in_progress',updatedAt:at},updatedAt:at},precondition:{updateTime:parent.updateTime}});
  if(!await commitChecked(writes))throw new HttpError(409,'Assembly import conflicted with another update. Refresh and load defaults again; existing assemblies will be preserved.');
  created+=batch.length;
 }
 const latest=await getDoc(path(ctx.orgId,equipmentId));
 if(!latest?.updateTime||!isObj(latest.data.attributes)||str(latest.data.attributes.equipmentClass)!==classCode)throw new HttpError(409,'Equipment changed. Refresh and retry.');
 const at=nowIso();
 const done=await commitChecked([{path:path(ctx.orgId,equipmentId),precondition:{updateTime:latest.updateTime},data:{...latest.data,defaultAssemblyImport:{version:V3_VERSION,classCode,state:p.manualMatches.length?'review_manual_matches':'loaded',total:d.assemblies.length,manualMatches:p.manualMatches,updatedAt:at},updatedAt:at}}]);
 if(!done)throw new HttpError(409,'Assembly records were retained; refresh and retry final verification.');
 return {available:true,created,total:d.assemblies.length,alreadyLoaded:p.alreadyLoaded,manualMatches:p.manualMatches,message:p.manualMatches.length?'Existing same-name assemblies were preserved for manual reconciliation.':'Default candidate assembly records loaded.'};
}
