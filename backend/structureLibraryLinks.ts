// Links the organization structure to the Asset Engineering Library, the single reference for assets, assemblies,
// activities, tasks and task safety.
//  - Equipment (work centre) gets a library asset type; its library assemblies are loaded as assembly records.
//  - An assembly record links to one library assembly; re-linking keeps the earlier link in history.
//  - Equipment without an asset type loads the assemblies mapped to its asset class (library candidate assemblies).
//  - Earlier V3 links were migrated automatically (libraryMigration.ts). Re-linking an assembly afterwards marks its
//    earlier site activity configurations and PM preferences superseded; generated orders keep their definitions.
// All writes use optimistic preconditions and are audited. Nothing here authorizes maintenance execution.
import {commitChecked,fieldEq,getDoc,HttpError,isObj,listDocs,nowIso,runQuery,str,writeDoc,type Doc,type Obj} from './core';
import {hasPerm,orgRoute,type OrgContext} from './guards';
import {audit} from './audit';
import {allowedAt} from './scopeGuard';
import {activeLibrary,isLibraryReference,libraryAssets,libraryReference,rankMatches} from './assetEngineeringCatalogue';
import {libraryDictionary,classAssemblyMappings} from './libraryDictionary';

const col=(org:string)=>`organizations/${org}/structure`;
const ID=/^[A-Za-z0-9_-]{1,120}$/;
const ASSET=/^AEL-AST-\d{4}$/;
const ASM=/^(?:AEL-[A-Z0-9]{2,6}-\d{2}|ASM-T-\d{4})$/;
const norm=(v:unknown)=>str(v).trim().toLowerCase().replace(/\s+/g,' ');
const reasonOf=(v:unknown,min=10)=>{const r=str(v).trim();if(r.length<min||r.length>500)throw new HttpError(400,'Enter a reason of '+min+' to 500 characters.');return r;};
function record(ctx:OrgContext,action:string,target:string,details:string|Obj){
 return audit([{category:'data',action,actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:target},details:typeof details==='string'?details:JSON.stringify(details).slice(0,1800)}]);
}
async function nodeOf(ctx:OrgContext,id:string,level:string){
 if(!ID.test(id))throw new HttpError(400,'Invalid record.');
 const d=await getDoc(col(ctx.orgId)+'/'+id);
 if(!d||str(d.data.level)!==level)throw new HttpError(404,level==='assembly'?'Assembly not found.':'Equipment not found.');
 if(str(d.data.status)==='inactive')throw new HttpError(409,'Inactive records cannot be linked.');
 return d;
}
async function requireDesignWrite(ctx:OrgContext,id:string){
 if(!hasPerm(ctx.permissions,'ADM.structure')||!await allowedAt(ctx,['ADM.structure'],id,'write'))throw new HttpError(403,'Organization design write rights are required at this record.');
}
const history=(d:Obj,key:string,entry:Obj)=>[entry,...(Array.isArray(d[key])?(d[key] as Obj[]):[])].slice(0,20);

/** Marks earlier site activity configurations and PM preferences of an assembly as superseded (kept as history). */
async function supersedeEarlierConfiguration(ctx:OrgContext,assemblyId:string,keepAssemblyCode:string,reason:string,at:string){
 const base='organizations/'+ctx.orgId;
 const [site,prefs]=await Promise.all([runQuery({from:[{collectionId:'site_catalogue_activities'}],where:fieldEq('assemblyId',assemblyId)},base),runQuery({from:[{collectionId:'maintenance_pm_asset_preferences'}],where:fieldEq('assemblyId',assemblyId)},base)]);
 let marked=0;
 for(const [d,path] of [...site.map(d=>[d,base+'/site_catalogue_activities/'+d.id] as const),...prefs.map(d=>[d,base+'/maintenance_pm_asset_preferences/'+d.id] as const)]){
  const ref=isObj(d.data.sourceReference)?d.data.sourceReference:null;
  const activity=str(d.data.activityCode);
  if(d.data.catalogueSuperseded||(ref&&isLibraryReference(ref)&&str(ref.assemblyCode)===keepAssemblyCode)||activity.startsWith(keepAssemblyCode+'-'))continue;
  if(await writeDoc(path,{...d.data,catalogueSuperseded:{at,by:ctx.uid,reason,replacedBy:keepAssemblyCode}},{updateTime:d.updateTime}))marked++;
 }
 return marked;
}
async function linkAssemblyDoc(ctx:OrgContext,d:Doc&{path:string},assetCode:string,assemblyCode:string,role:string,sequence:number,releaseId:string,reason:string,at:string,event:string,classMapping?:{classCode:string;mappingCode:string}){
 const before=isObj(d.data.catalogueAssembly)?d.data.catalogueAssembly:null;
 if(before&&isLibraryReference(before)&&str(before.assemblyCode)===assemblyCode&&str(before.assetCode)===assetCode)return {changed:false,superseded:0};
 const ref=libraryReference(assetCode,assemblyCode,role,sequence,ctx.uid,releaseId,at,classMapping);
 const data={...d.data,catalogueAssembly:ref,catalogueAssemblyHistory:history(d.data,'catalogueAssemblyHistory',{at,by:ctx.uid,event,reason,previous:before}),updatedAt:at,updatedBy:ctx.uid};
 if(!await writeDoc(d.path,data,{updateTime:d.updateTime}))throw new HttpError(409,'The assembly changed while linking. Reload and retry.');
 const superseded=before?await supersedeEarlierConfiguration(ctx,d.id,assemblyCode,reason||event,at):0;
 await record(ctx,'org.structure.library_link',str(d.data.code)+' '+str(d.data.name),{assemblyId:d.id,assetCode,assemblyCode,previousSource:before?(isLibraryReference(before)?'ael':'v3'):'',previous:before?str(before.assemblyCode)||str(before.assemblyTypeCode):'',superseded,reason,event,executionAuthorized:false});
 return {changed:true,superseded};
}

/** Loads (creates or links) the library assemblies of the equipment's library asset type. Idempotent. */
export async function loadLibraryAssemblies(ctx:OrgContext,equipmentId:string){
 const equipment=await nodeOf(ctx,equipmentId,'work_center');
 await requireDesignWrite(ctx,equipmentId);
 const ea=isObj(equipment.data.engineeringAsset)?equipment.data.engineeringAsset:null;
 if(!ea||!ASSET.test(str(ea.code)))return loadClassAssemblies(ctx,equipment);
 const lib=await libraryAssets();
 const asset=lib.assets.find(a=>a.code===str(ea.code));
 if(!asset)throw new HttpError(409,'The equipment asset type is not in the active library release. Choose it again.');
 const children=(await runQuery({from:[{collectionId:'structure'}],where:fieldEq('parentId',equipmentId)},'organizations/'+ctx.orgId)).filter(n=>str(n.data.level)==='assembly');
 const used=new Set(children.map(n=>n.id));
 let next=1,created=0,linked=0,already=0;const at=nowIso();
 for(const a of asset.assemblies){
  const linkedNode=children.find(n=>isObj(n.data.catalogueAssembly)&&isLibraryReference(n.data.catalogueAssembly)&&str((n.data.catalogueAssembly as Obj).assemblyCode)===a.assemblyCode);
  if(linkedNode){already++;continue;}
  const sameName=children.find(n=>str(n.data.status)!=='inactive'&&!(isObj(n.data.catalogueAssembly)&&isLibraryReference(n.data.catalogueAssembly))&&[norm(a.name),norm(a.role)].includes(norm(n.data.name)));
  if(sameName){const fresh=await getDoc(col(ctx.orgId)+'/'+sameName.id);if(fresh){await linkAssemblyDoc(ctx,{...fresh,path:col(ctx.orgId)+'/'+fresh.id},asset.code,a.assemblyCode,a.role,a.sequence,lib.releaseId,'Loaded from library asset type '+asset.code,at,'load_asset_assemblies');linked++;}continue;}
  while(next<=99&&used.has(str(equipment.data.code)+'-'+String(next).padStart(2,'0')))next++;
  if(next>99)throw new HttpError(409,'Assembly numbering capacity is exhausted. Review existing assemblies.');
  const segment=String(next++).padStart(2,'0'),id=str(equipment.data.code)+'-'+segment;used.add(id);
  const ok=await commitChecked([{path:col(ctx.orgId)+'/'+id,precondition:{exists:false},data:{level:'assembly',tier:0,parentId:equipmentId,segment,code:id,name:a.name||a.role,description:'Engineering library assembly '+a.assemblyCode+' ('+a.role+(a.quantity&&a.quantity!=='1'?', quantity '+a.quantity:'')+'). Confirm the installed configuration.',status:'active',managerUid:'',managerName:'',managerRoleCode:'',managerRoleTitle:'',attributes:{},roleCodes:[],createdAt:at,createdBy:ctx.uid,updatedAt:at,catalogueAssembly:libraryReference(asset.code,a.assemblyCode,a.role,a.sequence,ctx.uid,lib.releaseId,at),catalogueAssemblyHistory:[{at,by:ctx.uid,event:'created_from_library',reason:'',previous:null}]}}]);
  if(!ok)throw new HttpError(409,'Assembly records changed during loading. Reload; created records are kept.');
  created++;
 }
 const latest=await getDoc(col(ctx.orgId)+'/'+equipmentId);
 if(!latest)throw new HttpError(409,'Equipment changed. Reload.');
 await writeDoc(col(ctx.orgId)+'/'+equipmentId,{...latest.data,defaultAssemblyImport:{source:'ael',assetCode:asset.code,releaseId:lib.releaseId,state:'loaded',total:asset.assemblies.length,created,linked,manualMatches:[],updatedAt:at},updatedAt:at},{updateTime:latest.updateTime});
 await record(ctx,'org.structure.create','Library assemblies for '+str(equipment.data.code),{equipmentId,assetCode:asset.code,created,linked,alreadyLoaded:already,releaseId:lib.releaseId});
 return {available:true,created,linked,total:asset.assemblies.length,alreadyLoaded:already,manualMatches:[] as string[],message:created||linked?'Library assemblies loaded: '+created+' created, '+linked+' existing records linked.':'All library assemblies of this asset type are already linked.'};
}

/** Equipment without an asset type: load the candidate assemblies mapped to its asset class. Idempotent. */
async function loadClassAssemblies(ctx:OrgContext,equipment:Doc){
 const attrs=isObj(equipment.data.attributes)?equipment.data.attributes:{},classCode=str(attrs.equipmentClass);
 const none={available:false,created:0,linked:0,total:0,alreadyLoaded:0,manualMatches:[] as string[],message:'Choose the engineering library asset type for this equipment to load its assemblies.'};
 if(!classCode)return none;
 const dict=await libraryDictionary(),mappings=classAssemblyMappings(dict,classCode);
 if(!dict.classes.has(classCode))return none;
 if(!mappings.length){
  // Specialist-scope class: nothing to load. Record it so the equipment is not shown as pending again.
  const latest=await getDoc(col(ctx.orgId)+'/'+equipment.id);
  if(latest)await writeDoc(col(ctx.orgId)+'/'+equipment.id,{...latest.data,defaultAssemblyImport:{source:'ael',classCode,releaseId:dict.releaseId,state:'loaded',total:0,created:0,linked:0,manualMatches:[],updatedAt:nowIso()}},{updateTime:latest.updateTime});
  return {...none,available:true,message:'This asset class needs a specialist maintenance scope; no library assemblies apply. Choose an engineering library asset type if one fits.'};
 }
 const children=(await runQuery({from:[{collectionId:'structure'}],where:fieldEq('parentId',equipment.id)},'organizations/'+ctx.orgId)).filter(n=>str(n.data.level)==='assembly');
 const used=new Set(children.map(n=>n.id));
 let next=1,created=0,linked=0,already=0;const at=nowIso();
 for(const m of mappings){
  const code=str(m.assemblyCode),mappingCode=str(m.code),name=str(m.name);
  const linkedNode=children.find(n=>{const r=isObj(n.data.catalogueAssembly)?n.data.catalogueAssembly:null;return !!r&&isLibraryReference(r)&&(str(r.mappingCode)===mappingCode||(!str(r.classCode)&&str(r.assemblyCode)===code));});
  if(linkedNode){already++;continue;}
  const sameName=children.find(n=>str(n.data.status)!=='inactive'&&!(isObj(n.data.catalogueAssembly)&&isLibraryReference(n.data.catalogueAssembly))&&norm(name)===norm(n.data.name));
  if(sameName){const fresh=await getDoc(col(ctx.orgId)+'/'+sameName.id);if(fresh){await linkAssemblyDoc(ctx,{...fresh,path:col(ctx.orgId)+'/'+fresh.id},'',code,name,Number(m.sequence)||1,dict.releaseId,'Loaded from asset class '+classCode,at,'load_class_assemblies',{classCode,mappingCode});linked++;}continue;}
  while(next<=99&&used.has(str(equipment.data.code)+'-'+String(next).padStart(2,'0')))next++;
  if(next>99)throw new HttpError(409,'Assembly numbering capacity is exhausted. Review existing assemblies.');
  const segment=String(next++).padStart(2,'0'),id=str(equipment.data.code)+'-'+segment;used.add(id);
  const ok=await commitChecked([{path:col(ctx.orgId)+'/'+id,precondition:{exists:false},data:{level:'assembly',tier:0,parentId:equipment.id,segment,code:id,name,description:'Engineering library assembly '+code+' mapped to asset class '+classCode+'. '+str(m.applicability),status:'active',managerUid:'',managerName:'',managerRoleCode:'',managerRoleTitle:'',attributes:{},roleCodes:[],createdAt:at,createdBy:ctx.uid,updatedAt:at,catalogueAssembly:libraryReference('',code,name,Number(m.sequence)||1,ctx.uid,dict.releaseId,at,{classCode,mappingCode}),catalogueAssemblyHistory:[{at,by:ctx.uid,event:'created_from_class',reason:'',previous:null}]}}]);
  if(!ok)throw new HttpError(409,'Assembly records changed during loading. Reload; created records are kept.');
  created++;
 }
 const latest=await getDoc(col(ctx.orgId)+'/'+equipment.id);
 if(!latest)throw new HttpError(409,'Equipment changed. Reload.');
 await writeDoc(col(ctx.orgId)+'/'+equipment.id,{...latest.data,defaultAssemblyImport:{source:'ael',classCode,releaseId:dict.releaseId,state:'loaded',total:mappings.length,created,linked,manualMatches:[],updatedAt:at},updatedAt:at},{updateTime:latest.updateTime});
 await record(ctx,'org.structure.create','Class assemblies for '+str(equipment.data.code),{equipmentId:equipment.id,classCode,created,linked,alreadyLoaded:already,releaseId:dict.releaseId});
 return {available:true,created,linked,total:mappings.length,alreadyLoaded:already,manualMatches:[] as string[],message:created||linked?'Class assemblies loaded: '+created+' created, '+linked+' existing records linked.':'All assemblies of this asset class are already linked.'};
}

function canRead(ctx:OrgContext){return ['ADM.structure','AST.view','MNT.view','SAF.view','MNT.admin'].some(p=>hasPerm(ctx.permissions,p))||ctx.role==='org_super_admin';}

export const structureLibraryRoutes={
 // Library assets and assemblies with suggestions for the selected equipment or assembly.
 'POST /api/org/structure/library/catalogue':[orgRoute('org.structure.library.catalogue','ADM.structure',async ctx=>{
  if(!canRead(ctx))throw new HttpError(403,'Organization design, asset, maintenance or safety view rights are required.');
  const lib=await libraryAssets(),id=str(ctx.body.nodeId);
  let suggestedAssets:Obj[]=[],suggestedAssemblies:Obj[]=[],current:Obj|null=null,parentAsset='';
  if(id){
   if(!ID.test(id))throw new HttpError(400,'Invalid record.');
   const n=await getDoc(col(ctx.orgId)+'/'+id);
   if(!n)throw new HttpError(404,'Record not found.');
   if(!await allowedAt(ctx,['ADM.structure','AST.view','MNT.view','SAF.view'],id,'read'))throw new HttpError(403,'This record is outside your scope.');
   const attrs=isObj(n.data.attributes)?n.data.attributes:{};
   if(str(n.data.level)==='work_center'){
    current=isObj(n.data.engineeringAsset)?n.data.engineeringAsset:null;
    suggestedAssets=rankMatches([str(attrs.equipmentClassName),str(n.data.name)].filter(Boolean).join(' '),lib.assets).map(x=>({code:x.item.code,name:x.item.name,score:x.score}));
   }else if(str(n.data.level)==='assembly'){
    current=isObj(n.data.catalogueAssembly)?n.data.catalogueAssembly:null;
    const parent=await getDoc(col(ctx.orgId)+'/'+str(n.data.parentId));
    parentAsset=isObj(parent?.data.engineeringAsset)?str((parent!.data.engineeringAsset as Obj).code):'';
    const preferred=new Set(lib.assets.find(a=>a.code===parentAsset)?.assemblies.map(a=>a.assemblyCode)||[]);
    suggestedAssemblies=rankMatches(str(n.data.name),lib.assemblies.map(a=>({...a,aliases:[]})),8).map(x=>({code:x.item.code,name:x.item.name,score:Math.min(100,x.score+(preferred.has(x.item.code)?30:0))})).sort((a,b)=>b.score-a.score);
    for(const code of preferred)if(!suggestedAssemblies.some(s=>s.code===code)){const a=lib.assemblies.find(x=>x.code===code);if(a)suggestedAssemblies.push({code,name:a.name,score:30});}
   }
  }
  return {...lib,suggestedAssets,suggestedAssemblies,current,parentAssetCode:parentAsset,canEdit:id?hasPerm(ctx.permissions,'ADM.structure')&&await allowedAt(ctx,['ADM.structure'],id,'write'):false};
 })],
 // Sets the equipment's library asset type (and optionally loads its assemblies).
 'POST /api/org/structure/library/equipment-asset':[orgRoute('org.structure.library.equipment_asset','ADM.structure',async ctx=>{
  const id=str(ctx.body.equipmentId),code=str(ctx.body.assetCode);
  if(!ASSET.test(code))throw new HttpError(400,'Choose a library asset type.');
  const d=await nodeOf(ctx,id,'work_center');await requireDesignWrite(ctx,id);
  const lib=await libraryAssets(),asset=lib.assets.find(a=>a.code===code);
  if(!asset)throw new HttpError(400,'The asset type is not in the active library release.');
  const before=isObj(d.data.engineeringAsset)?d.data.engineeringAsset:null;
  const reason=before&&str(before.code)!==code?reasonOf(ctx.body.reason):str(ctx.body.reason).slice(0,500);
  const at=nowIso();
  if(!before||str(before.code)!==code){
   const data={...d.data,engineeringAsset:{code,name:asset.name,assetGroup:asset.assetGroup,releaseId:lib.releaseId,setAt:at,setBy:ctx.uid},engineeringAssetHistory:history(d.data,'engineeringAssetHistory',{at,by:ctx.uid,reason,previous:before}),updatedAt:at,updatedBy:ctx.uid};
   if(!await writeDoc(col(ctx.orgId)+'/'+id,data,{updateTime:d.updateTime}))throw new HttpError(409,'The equipment changed. Reload and retry.');
   await record(ctx,'org.structure.library_asset',str(d.data.code)+' '+str(d.data.name),{equipmentId:id,assetCode:code,previous:before?str(before.code):'',reason});
  }
  const load=ctx.body.loadAssemblies===true?await loadLibraryAssemblies(ctx,id):null;
  return {ok:true,assetCode:code,load};
 })],
 'POST /api/org/structure/library/load-assemblies':[orgRoute('org.structure.library.load','ADM.structure',ctx=>loadLibraryAssemblies(ctx,str(ctx.body.equipmentId)))],
 // Links one assembly record to a library assembly. Changing an existing library link needs a reason.
 'POST /api/org/structure/library/link-assembly':[orgRoute('org.structure.library.link','ADM.structure',async ctx=>{
  const id=str(ctx.body.assemblyId),code=str(ctx.body.assemblyCode);
  if(!ASM.test(code))throw new HttpError(400,'Choose a library assembly.');
  const d=await nodeOf(ctx,id,'assembly');await requireDesignWrite(ctx,id);
  const lib=await activeLibrary();
  if(!lib.assemblies.some(a=>str(a.code)===code&&str(a.status)==='AUTHORED')&&!lib.candidates.some(a=>str(a.code)===code))throw new HttpError(400,'The assembly is not in the active library release.');
  const before=isObj(d.data.catalogueAssembly)?d.data.catalogueAssembly:null;
  const reason=before?reasonOf(ctx.body.reason):str(ctx.body.reason).slice(0,500);
  const parent=await getDoc(col(ctx.orgId)+'/'+str(d.data.parentId));
  const asset=isObj(parent?.data.engineeringAsset)?str((parent!.data.engineeringAsset as Obj).code):'';
  const assets=(await libraryAssets()).assets,ea=assets.find(a=>a.code===asset),slot=ea?.assemblies.find(a=>a.assemblyCode===code);
  const r=await linkAssemblyDoc(ctx,{...d,path:col(ctx.orgId)+'/'+id},slot?asset:'',code,slot?.role||'',slot?.sequence||1,lib.releaseId,reason,nowIso(),before?'relink':'link');
  return {ok:true,...r};
 })],
};
