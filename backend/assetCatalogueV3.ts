import {createHash} from 'node:crypto';
import {getDoc,writeDoc,commitChecked,nowIso,HttpError,isObj,str,type Obj} from './core';
import {staff} from './guards';
import {audit} from './audit';

const ROOT='module_workspaces/AST';
const POINTER=ROOT+'/settings/dictionary';
const VERSIONS=ROOT+'/dictionary_versions';
const VID='v3_0_0';
const BASE=VERSIONS+'/'+VID;
export const V3_VERSION='3.0.0-candidate.1';
export const V3_MANIFEST_SHA='b790c4682cb7013f3c03719617ba03a6d14acd9f03bf40e0b2a52da4ec05570c';
const SOURCE_SHA='e993a32828d8f6fa83189537f3d335b9af384658dffaf17d06ce52c85ddba5df';
const BASE_SECTIONS=['attributeDomains','attributes','profiles','groups','categories','subcategories','assetClasses'] as const;
const COUNTS:Record<string,number>={attributeDomains:35,attributes:879,profiles:247,groups:18,categories:123,subcategories:383,assetClasses:2066,maintenanceClassification:3,assemblyTechnicalFamilies:49,assemblyTemplates:114,assemblyTypes:998,assetClassAssemblies:21008,maintenanceActivities:16906,maintenanceCoverage:2066,hazardProfiles:29,riskScenarioProfiles:161};
type Part={section:string;index:number;count:number;sha256:string};
type Manifest={format:string;sourceSha256:string;version:string;header:Obj;sections:Record<string,number>;parts:Part[]};
const hash=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const partId=(p:Part)=>p.section+'_'+p.index;
const canonical=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const gate=()=>{
 if(process.env.MEMS_ENVIRONMENT!=='development'||!process.env.MEMS_FIREBASE_PROJECT_ID||process.env.MEMS_FIREBASE_PROJECT_ID==='mems2026'||process.env.MEMS_ALLOW_LIVE_DATA==='I_ACKNOWLEDGE_THE_RISK')throw new HttpError(403,'V3 candidate publication is restricted to isolated development.');
};
export function parseV3Manifest(json:string):Manifest{
 if(hash(json)!==V3_MANIFEST_SHA)throw new HttpError(400,'Choose the exact reviewed V3 PRC seed package; manifest checksum mismatch.');
 const m=JSON.parse(json) as Manifest;
 if(m.format!=='MEMS_ASSET_V3_PARTS_1'||m.version!==V3_VERSION||m.sourceSha256!==SOURCE_SHA||m.parts.length!==177)throw new HttpError(400,'Invalid V3 manifest.');
 const ids=new Set<string>();
 for(const p of m.parts){
  if(!Object.prototype.hasOwnProperty.call(COUNTS,p.section)||!Number.isInteger(p.index)||p.index<0||p.index>=m.sections[p.section]||!Number.isInteger(p.count)||p.count<1||!/^([a-f0-9]{64})$/.test(p.sha256)||ids.has(partId(p)))throw new HttpError(400,'Invalid V3 part manifest.');
  ids.add(partId(p));
 }
 for(const [s,n] of Object.entries(COUNTS)){
  const parts=m.parts.filter(p=>p.section===s);
  if(parts.length!==m.sections[s]||parts.reduce((a,b)=>a+b.count,0)!==n)throw new HttpError(400,'Invalid V3 section coverage: '+s);
 }
 return m;
}
export function verifyV3Part(p:Part,json:string){
 if(Buffer.byteLength(json,'utf8')>550000||hash(json)!==p.sha256)throw new HttpError(400,'V3 part checksum mismatch: '+partId(p));
 const rows=JSON.parse(json);
 if(!Array.isArray(rows)||rows.length!==p.count||rows.some(x=>!isObj(x)))throw new HttpError(400,'Invalid V3 part records: '+partId(p));
 // Draft tasks and associated safety scenarios can never be execution-authorized by this import.
 if(['assetClassAssemblies','maintenanceActivities','riskScenarioProfiles'].includes(p.section)&&rows.some(x=>x.executionAuthorized!==false||(p.section==='maintenanceActivities'&&(!Array.isArray(x.tasks)||x.tasks.some((t:Obj)=>t.executionAuthorized!==false)))))throw new HttpError(400,'Execution authorization is forbidden in the candidate release.');
 return rows as Obj[];
}
async function storedManifest(){
 const v=await getDoc(BASE);
 if(!v||str(v.data.manifestSha256)!==V3_MANIFEST_SHA)throw new HttpError(409,'Start the reviewed V3 seed package first.');
 return {v,m:parseV3Manifest(str(v.data.manifestJson))};
}
type Validate=(raw:unknown)=>{errors:string[];warnings:string[];stats:Record<string,number>};
type ReadCurrent=()=>Promise<{header:Obj;classes:Map<string,Obj>;attributes:Map<string,Obj>;profiles:Map<string,Obj>;domains:Obj[];groups:Obj[];categories:Obj[];subcategories:Obj[]}>;
export function assetCatalogueV3Routes(validate:Validate,readCurrent:ReadCurrent){
 return {
 'POST /api/admin/assets/catalog/v3/begin':[staff('admin.assets.catalog.v3.begin','write',async ctx=>{
  gate();const json=str(ctx.body.manifestJson),m=parseV3Manifest(json);
  const old=await getDoc(BASE);
  if(old&&str(old.data.manifestSha256)!==V3_MANIFEST_SHA)throw new HttpError(409,'V3 storage version already exists with different content.');
  if(!old){
   const created=await writeDoc(BASE,{status:'importing',version:V3_VERSION,manifestJson:json,manifestSha256:V3_MANIFEST_SHA,sha256:m.sourceSha256,createdAt:nowIso(),createdBy:ctx.actor.email},{exists:false});
   if(!created)await storedManifest();
  }
  const pointer=await getDoc(POINTER);
  return {ok:true,alreadyActive:str(pointer?.data.activeVid)===VID&&str(pointer?.data.activeVersion)===V3_VERSION,totalParts:m.parts.length};
 })],
 'POST /api/admin/assets/catalog/v3/part':[staff('admin.assets.catalog.v3.part','write',async ctx=>{
  gate();const {v,m}=await storedManifest();
  const p=m.parts.find(p=>p.section===str(ctx.body.section)&&p.index===Number(ctx.body.index));
  if(!p)throw new HttpError(400,'Unknown V3 part.');
  const json=str(ctx.body.json);verifyV3Part(p,json);
  const path=BASE+'/parts/'+partId(p),existing=await getDoc(path);
  if(existing){if(str(existing.data.sha256)!==p.sha256||hash(str(existing.data.json))!==p.sha256)throw new HttpError(409,'Existing immutable part is different: '+partId(p));return {ok:true};}
  if(v.data.status!=='importing')throw new HttpError(409,'The release is not open for import.');
  const ok=await writeDoc(path,{section:p.section,index:p.index,json,sha256:p.sha256,count:p.count},{exists:false});
  if(!ok){const d=await getDoc(path);if(!d||hash(str(d.data.json))!==p.sha256)throw new HttpError(409,'V3 part write conflict. Retry.');}
  return {ok:true};
 })],
 'POST /api/admin/assets/catalog/v3/finish':[staff('admin.assets.catalog.v3.finish','write',async ctx=>{
  gate();const {v,m}=await storedManifest();const pointer=await getDoc(POINTER);
  if(str(pointer?.data.activeVid)===VID&&v.data.status==='active')return {ok:true,stats:v.data.stats,errors:[],warnings:[]};
  if(v.data.status!=='importing'||!v.updateTime||pointer&&!pointer.updateTime)throw new HttpError(409,'Cannot verify current publication state.');
  const raw:Obj={...m.header},baseSections=new Set<string>(BASE_SECTIONS);
  for(const s of BASE_SECTIONS)raw[s]=[];
  const missing:Part[]=[];
  for(let i=0;i<m.parts.length;i+=8){
   await Promise.all(m.parts.slice(i,i+8).map(async p=>{
    const d=await getDoc(BASE+'/parts/'+partId(p));
    if(!d){missing.push(p);return;}
    const rows=verifyV3Part(p,str(d.data.json));
    if(baseSections.has(p.section))(raw[p.section] as Obj[]).push(...rows);
   }));
  }
  if(missing.length)return {ok:false,errors:['Missing '+missing.length+' verified parts. Re-upload the same package to resume.'],warnings:[],stats:{}};
  const check=validate(raw);if(check.errors.length)return {ok:false,...check};
  // Do not silently remove or replace approved financial mappings or any existing asset definition.
  if(pointer&&str(pointer.data.activeVid)){
   const current=await readCurrent();
   if(isObj(current.header.financialIntegration))throw new HttpError(409,'Current asset master contains an integrated Finance release. Reconcile and approve Finance mappings before replacing it with this candidate.');
   const nextRows:Record<string,Obj[]>={assetClasses:raw.assetClasses as Obj[],attributes:raw.attributes as Obj[],profiles:raw.profiles as Obj[],attributeDomains:raw.attributeDomains as Obj[],groups:raw.groups as Obj[],categories:raw.categories as Obj[],subcategories:raw.subcategories as Obj[]};
   const oldRows:Record<string,Obj[]>={assetClasses:[...current.classes.values()],attributes:[...current.attributes.values()],profiles:[...current.profiles.values()],attributeDomains:current.domains,groups:current.groups,categories:current.categories,subcategories:current.subcategories};
   for(const [s,rows] of Object.entries(oldRows)){
    const next=new Map(nextRows[s].map(x=>[str(x.code),x]));
    for(const old of rows){
     const candidate=next.get(str(old.code));
     if(!candidate)throw new HttpError(409,'Existing '+s+' code missing: '+str(old.code));
     for(const [key,value] of Object.entries(old)){
      if(['classCount','categoryCount','subcategoryCount'].includes(key)&&['groups','categories','subcategories'].includes(s))continue;
      if(canonical(candidate[key])!==canonical(value))throw new HttpError(409,'Existing '+s+' definition differs: '+str(old.code)+' / '+key+'. Reconciliation required.');
     }
    }
   }
  }
  const stats={...check.stats,...Object.fromEntries(Object.entries(COUNTS).filter(([k])=>!baseSections.has(k))),maintenanceTasks:62728};
  const at=nowIso(),previous=str(pointer?.data.activeVid);
  const writes:Parameters<typeof commitChecked>[0]=[
   {path:BASE,data:{...v.data,status:'active',stats,sections:m.sections,headerJson:JSON.stringify(m.header),fileName:'MEMS_Asset_Catalogue_V3_PRC_Seed.json.gz',loadedAt:at,loadedBy:ctx.actor.email,executionAuthorized:false},precondition:{updateTime:v.updateTime}},
   {path:POINTER,data:{activeVid:VID,activeVersion:V3_VERSION,activatedAt:at,activatedBy:ctx.actor.email,stats,previousVid:previous,previousLoadedAt:str(pointer?.data.activatedAt)},precondition:pointer?{updateTime:pointer.updateTime}:{exists:false}}
  ];
  if(previous&&previous!==VID){
   const old=await getDoc(VERSIONS+'/'+previous);
   if(!old||!old.updateTime)throw new HttpError(409,'Previous version could not be verified.');
   writes.push({path:VERSIONS+'/'+previous,data:{...old.data,status:'superseded',supersededAt:at},precondition:{updateTime:old.updateTime}});
  }
  if(!await commitChecked(writes))throw new HttpError(409,'Publication conflict. Verify current catalog and retry.');
  await audit([{category:'admin',action:'assets.catalog.v3.loaded',actor:ctx.actor,meta:ctx.meta,target:{label:V3_VERSION},details:'Verified 177 immutable parts; candidate tasks and safety scenarios not authorized for execution; previous release retained.'}]);
  return {ok:true,errors:[],warnings:check.warnings,stats};
 })],
 'POST /api/admin/assets/catalog/v3/status':[staff('admin.assets.catalog.v3.manifest','read',async()=>{
  const pointer=await getDoc(POINTER),v=await getDoc(BASE);
  const active=str(pointer?.data.activeVid)===VID&&str(pointer?.data.activeVersion)===V3_VERSION;
  const available=process.env.MEMS_ENVIRONMENT==='development'&&!!process.env.MEMS_FIREBASE_PROJECT_ID&&process.env.MEMS_FIREBASE_PROJECT_ID!=='mems2026'&&process.env.MEMS_ALLOW_LIVE_DATA!=='I_ACKNOWLEDGE_THE_RISK';
  if(!v)return {active,available,state:'not_started',verifiedParts:0,totalParts:177};
  const {m}=await storedManifest();
  if(active)return {active,available,state:'active',verifiedParts:m.parts.length,totalParts:m.parts.length};
  let verifiedParts=0;
  for(let i=0;i<m.parts.length;i+=8)await Promise.all(m.parts.slice(i,i+8).map(async p=>{
    const d=await getDoc(BASE+'/parts/'+partId(p));
    if(d&&str(d.data.sha256)===p.sha256&&hash(str(d.data.json))===p.sha256)verifiedParts++;
  }));
  return {active,available,state:str(v.data.status),verifiedParts,totalParts:m.parts.length};
 })],
 'POST /api/admin/assets/catalog/v3/manifest':[staff('admin.assets.catalog.v3.manifest','read',async()=>{
  const p=await getDoc(POINTER);if(str(p?.data.activeVid)!==VID)throw new HttpError(404,'V3 is not active.');
  const {v,m}=await storedManifest();return {manifestJson:str(v.data.manifestJson),parts:m.parts};
 })],
 'POST /api/admin/assets/catalog/v3/read-part':[staff('admin.assets.catalog.v3.read_part','read',async ctx=>{
  const pointer=await getDoc(POINTER);if(str(pointer?.data.activeVid)!==VID)throw new HttpError(404,'V3 is not active.');
  const {m}=await storedManifest();
  const p=m.parts.find(p=>p.section===str(ctx.body.section)&&p.index===Number(ctx.body.index));
  if(!p)throw new HttpError(400,'Unknown V3 part.');
  const d=await getDoc(BASE+'/parts/'+partId(p));const json=str(d?.data.json);verifyV3Part(p,json);return {...p,json};
 })]
 };
}
