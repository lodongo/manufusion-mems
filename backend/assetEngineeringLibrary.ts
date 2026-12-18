// Asset Engineering Library: GitHub source → verified database release → runtime reads from the database.
//
// Source of truth in GitHub: backend/assetEngineeringData (library.json, then one folder per assembly holding
// assembly.json and one JSON file per activity).
// On start-up in development the bundled source is validated, every derived value is recomputed (assetEngineeringModel)
// and it is published as an immutable, checksum-verified release. Runtime reads come only from the database.
//
// MEMS Admin keeps review and control in the database:
//  - browse any release or draft at every level, download a release or draft as JSON, download the JSON schema;
//  - create a draft from a release (or empty) and create, edit and delete at every level: library header, sectors,
//    assets, assemblies, failure modes, activities, tasks, steps, hazards and mitigations;
//  - upload a complete library JSON as a new draft;
//  - submit for review; a super administrator who did not edit or submit the draft approves (segregation of duties),
//    which publishes an immutable admin release and activates it; or returns it with a reason;
//  - activate any verified earlier release (rollback) or a GitHub release waiting for review, with a recorded reason.
// When an administrator release is active, a newer GitHub release does not replace it silently: it waits for review.
// Every write is audited. Nothing in the library authorizes maintenance execution.

import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {getDoc as rawGet,listDocs as rawList,writeDoc,commitChecked,deleteDoc,nowIso,HttpError} from './core';
import {staff} from './guards';
import {audit} from './audit';
import {loadMasters,normalizeAssembly,normalizeIndex,assemblySummary,AEL_SCHEMA_VERSION,AEL_METADATA_KEY,ACTIVITY_TYPES,MACHINE_STATES,MACHINE_STATE_LABELS,STEP_PHASES,MEASUREMENT_TYPES,FOLLOW_UP_TRIGGERS,FOLLOW_UP_ACTIONS,type Obj,type Masters} from './assetEngineeringModel';
import {ENGINEERING_LIBRARY_SCHEMA} from './assetEngineeringSchema';
import {readExtensionSource,normalizeExtension,PART,CANDIDATE_CODE} from './assetEngineeringExtension';

const ROOT='module_workspaces/AST/engineering_library/pointer';
const RELEASES='module_workspaces/AST/engineering_library/pointer/releases';
const DRAFTS='module_workspaces/AST/engineering_library/pointer/drafts';
const relPath=(id:string)=>RELEASES+'/'+id;
const draftPath=(id:string)=>DRAFTS+'/'+id;
const CODE=/^[A-Z0-9][A-Z0-9._-]{1,63}$/;
const ID=/^[a-z0-9][a-z0-9-]{5,80}$/;
const MAX_OPEN_DRAFTS=8;

type Rec={id:string;data:Obj;updateTime?:string};
const getDoc=async(path:string)=>(await rawGet(path)) as unknown as Rec|null;
const listDocs=async(path:string)=>(await rawList(path)) as unknown as Rec[];
const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const canon=(v:unknown)=>JSON.stringify(canonical(v));
const pack=(json:string)=>gzipSync(Buffer.from(json,'utf8'),{level:9}).toString('base64');
const unpack=(b64:string)=>gunzipSync(Buffer.from(b64,'base64')).toString('utf8');
const str=(v:unknown,n=200)=>typeof v==='string'?v.trim().slice(0,n):'';

let mastersCache:Masters|null=null;
function masters(){
 if(mastersCache)return mastersCache;
 const fm=JSON.parse(readFileSync(new URL('./assetFailureData/failure-modes.json',import.meta.url),'utf8'));
 mastersCache=loadMasters(fm.categories.flatMap((c:Obj)=>c.subcategories.flatMap((s:Obj)=>s.items)));
 return mastersCache;
}

// ---------------------------------------------------------------------------------------------------------------
// Source (GitHub bundle) and release projection
// ---------------------------------------------------------------------------------------------------------------
// A part carries its JSON, or (from the pre-built release) only its compressed form.
type Part={code:string;json:string;sha256:string;summary:Obj;gz?:string};
type Ext={parts:Part[];candidates:Obj[];classCategories:string[];statistics:Obj};
type Projection={index:Obj;indexJson:string;indexSha:string;parts:Part[];checksum:string;statistics:Obj;candidates:Obj[];classCategories:string[]};

function project(rawIndex:Obj,rawAssemblies:Obj[],extension:Ext|((authored:Set<string>,assets:Set<string>)=>Ext&{errors:string[];warnings:string[]})|null=null):Projection&{errors:string[];warnings:string[]}{
 const m=masters(),errors:string[]=[],warnings:string[]=[];
 const parts:Part[]=[];const codes=new Set<string>();
 for(const raw of rawAssemblies){
  const r=normalizeAssembly(m,raw);
  errors.push(...r.errors);warnings.push(...r.warnings.slice(0,20));
  if(!r.assembly.code)continue;
  if(codes.has(r.assembly.code)){errors.push(r.assembly.code+': duplicate assembly');continue;}
  codes.add(r.assembly.code);
  const json=canon(r.assembly);
  if(Buffer.byteLength(pack(json))>800000)errors.push(r.assembly.code+': assembly too large for one database part; split it');
  parts.push({code:r.assembly.code,json,sha256:sha(json),summary:assemblySummary(r.assembly)});
 }
 parts.sort((a,b)=>a.code.localeCompare(b.code));
 const idx=normalizeIndex(rawIndex,codes);
 errors.push(...idx.errors);warnings.push(...idx.warnings);
 // The merged dictionary and candidate content (2.0) are validated against the authored codes and asset types.
 const ext=typeof extension==='function'?extension(codes,new Set(idx.index.assets.map((a:Obj)=>String(a.code)))):extension;
 if(ext&&'errors' in ext){const e=ext as unknown as {errors:string[];warnings:string[]};errors.push(...e.errors);warnings.push(...e.warnings);}
 const statistics={assemblies:parts.length,authored:parts.filter(p=>p.summary.status==='AUTHORED').length,
  ...['failureModes','activities','tasks','steps','risks','mitigations','intolerableResidual'].reduce((o:Obj,k)=>{o[k]=parts.reduce((n,p)=>n+(Number(p.summary.statistics?.[k])||0),0);return o;},{}),
  sectors:idx.index.sectors.length,assets:idx.index.assets.length,...(ext?ext.statistics:{})};
 const all=[...parts,...(ext?ext.parts:[])].sort((a,b)=>a.code.localeCompare(b.code));
 const indexJson=canon(idx.index),indexSha=sha(indexJson);
 const checksum=sha(indexSha+'|'+all.map(p=>p.code+':'+p.sha256).join('|'));
 return {index:idx.index,indexJson,indexSha,parts:all,checksum,statistics,candidates:ext?ext.candidates:[],classCategories:ext?ext.classCategories:[],errors,warnings};
}
const assemblyParts=(p:{parts:Part[]})=>p.parts.filter(x=>x.summary&&x.summary.code);

/**
 * Reads the GitHub source layout: assemblies/<CODE>/assembly.json (header, components, FMEA) and
 * assemblies/<CODE>/activities/<ACTIVITY CODE>.json, one small file per activity so each stays editable in GitHub.
 * Folder and file names must equal the record codes; activities are ordered by code.
 */
export function readEngineeringAssemblies(dir:URL){
 const root=new URL('assemblies/',dir);
 const codes=readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name).sort();
 const stray=readdirSync(root,{withFileTypes:true}).filter(d=>!d.isDirectory()).map(d=>d.name);
 if(stray.length)throw Error('Only assembly folders are allowed in assemblies/: '+stray.slice(0,5).join(', '));
 return codes.map(code=>{
  const head=JSON.parse(readFileSync(new URL(code+'/assembly.json',root),'utf8'));
  if(head.code!==code)throw Error('Assembly folder name must match its code: '+code);
  if(Array.isArray(head.activities)&&head.activities.length)throw Error(code+'/assembly.json must not contain activities; use the activities folder');
  let files:string[]=[];
  try{files=readdirSync(new URL(code+'/activities/',root)).filter(f=>f.endsWith('.json')).sort();}catch{files=[];}
  const activities=files.map(f=>{const a=JSON.parse(readFileSync(new URL(code+'/activities/'+f,root),'utf8'));if(a.code+'.json'!==f)throw Error('Activity file name must match its code: '+code+'/'+f);return a;});
  return {...head,activities};
 });
}
export function engineeringSource(){
 const dir=new URL('./assetEngineeringData/',import.meta.url);
 const index=JSON.parse(readFileSync(new URL('library.json',dir),'utf8'));
 const raw=readExtensionSource(dir);
 return project(index,readEngineeringAssemblies(dir),raw?(authored,assets)=>normalizeExtension(raw,authored,assets):null);
}
// Built during the container build (tools/asset-engineering/release.ts) so start-up publishes without re-projecting
// the whole library in memory. The checksums are still verified on every part written and read back.
const PREBUILT=new URL('./assetEngineeringData/release.json',import.meta.url);
export function prebuiltProjection():Projection|null{
 if(!existsSync(PREBUILT))return null;
 const b=JSON.parse(readFileSync(PREBUILT,'utf8'));
 if(b.format!=='AEL_PREBUILT_1')throw Error('Unknown pre-built engineering library format');
 const parts:Part[]=b.parts.map((x:Obj)=>({code:x.code,sha256:x.sha256,json:'',gz:x.gz,summary:x.summary||{}}));
 const indexJson=unpack(b.indexGz);if(sha(indexJson)!==b.indexSha)throw Error('Pre-built engineering library index checksum mismatch');
 const checksum=sha(b.indexSha+'|'+parts.map(p=>p.code+':'+p.sha256).join('|'));
 if(checksum!==b.checksum)throw Error('Pre-built engineering library checksum mismatch');
 return {index:JSON.parse(indexJson),indexJson,indexSha:b.indexSha,parts,checksum,statistics:b.statistics,candidates:b.candidates,classCategories:b.classCategories};
}
export function prebuildRelease(){
 const p=engineeringSource();
 if(p.errors.length)throw Error('Engineering library source invalid ('+p.errors.length+'): '+p.errors.slice(0,10).join(' | '));
 return {format:'AEL_PREBUILT_1',indexGz:pack(p.indexJson),indexSha:p.indexSha,checksum:p.checksum,statistics:p.statistics,candidates:p.candidates,classCategories:p.classCategories,
  parts:p.parts.map(x=>({code:x.code,sha256:x.sha256,gz:pack(x.json),...(x.summary&&x.summary.code?{summary:x.summary}:{})}))};
}

const releaseIdFor=(source:'github'|'admin',p:Projection)=>(source==='github'?'gh-':'adm-')+String(p.index.libraryVersion).toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,40)+'-'+p.checksum.slice(0,16);

async function writeParts(base:string,parts:Part[]){
 const have=new Map((await listDocs(base+'/parts')).map(d=>[d.id,d]));
 for(const p of parts){const d=have.get(p.code);if(d&&d.data.sha256!==p.sha256)throw Error('Immutable engineering library part conflict '+p.code);}
 const missing=parts.filter(p=>!have.has(p.code));
 for(let i=0;i<missing.length;i+=12){
  const batch=missing.slice(i,i+12);
  if(!await commitChecked(batch.map(p=>({path:base+'/parts/'+p.code,data:{gz:p.gz||pack(p.json),sha256:p.sha256},precondition:{exists:false}})))){
   const cur=await Promise.all(batch.map(p=>getDoc(base+'/parts/'+p.code)));
   if(cur.some((d,j)=>d?.data.sha256!==batch[j].sha256))throw Error('Concurrent engineering library publication conflict');
  }
 }
}
async function verifyParts(base:string,parts:Part[]){
 const docs=await listDocs(base+'/parts'),byId=new Map(docs.map(d=>[d.id,d]));
 if(docs.length!==parts.length)throw Error('Engineering library readback count mismatch at '+base);
 for(const p of parts){const d=byId.get(p.code);if(!d||d.data.sha256!==p.sha256||sha(unpack(String(d.data.gz)))!==p.sha256)throw Error('Engineering library readback mismatch '+p.code);}
}
async function publishRelease(source:'github'|'admin',p:Projection,meta:Obj){
 const id=releaseIdFor(source,p),base=relPath(id),existing=await getDoc(base);
 if(existing?.data.verified===true&&existing.data.checksum===p.checksum)return id;
 await writeParts(base,p.parts);
 await verifyParts(base,p.parts);
 const data={id,source,checksum:p.checksum,indexGz:pack(p.indexJson),indexSha:p.indexSha,libraryVersion:p.index.libraryVersion,schemaVersion:AEL_SCHEMA_VERSION,
  assemblies:assemblyParts(p).map(x=>({...x.summary,sha256:x.sha256})),candidates:p.candidates,classCategories:p.classCategories,statistics:p.statistics,partCount:p.parts.length,verified:true,executionAuthorized:false,createdAt:nowIso(),...meta};
 if(Buffer.byteLength(JSON.stringify(data))>950000)throw Error('Engineering library release header too large');
 const ok=existing?await writeDoc(base,data,{updateTime:existing.updateTime}):await writeDoc(base,data,{exists:false});
 if(!ok)throw Error('Engineering library release changed concurrently; retry');
 return id;
}

let publishing:Promise<Obj>|null=null;
/** Start-up synchronization of the GitHub source. Idempotent; never replaces an approved administrator release silently. */
export function ensureEngineeringLibrary(){
 if(publishing)return publishing;
 publishing=(async()=>{
  const pre=prebuiltProjection();
  const p=pre??engineeringSource();
  const errs=pre?[]:(p as unknown as {errors:string[]}).errors;
  if(errs.length)throw Error('Engineering library source invalid: '+errs.slice(0,5).join(' | '));
  if(!await getDoc('modules/AST'))throw Error('Asset Management module unavailable');
  const revision=process.env.MEMS_DEPLOY_SHA||'local';
  const id=await publishRelease('github',p,{createdBy:'GITHUB',githubRevision:revision});
  const ptr=await getDoc(ROOT);
  const activeSource=String(ptr?.data.activeSource||'');
  const takeOver=!ptr?.data.activeReleaseId||activeSource==='github';
  const data={...(ptr?.data||{}),githubReleaseId:id,githubRevision:revision,githubVerifiedAt:nowIso(),
   ...(takeOver?{activeReleaseId:id,activeSource:'github',activatedAt:nowIso(),activatedBy:'GITHUB',githubPending:false}:{githubPending:ptr?.data.activeReleaseId!==id})};
  const ok=ptr?await writeDoc(ROOT,data,{updateTime:ptr.updateTime}):await writeDoc(ROOT,data,{exists:false});
  if(!ok)throw Error('Engineering library pointer changed concurrently; retry');
  cache.clear();
  return {verified:true,releaseId:id,active:takeOver?id:ptr?.data.activeReleaseId,githubPending:!takeOver&&ptr?.data.activeReleaseId!==id,revision,statistics:p.statistics};
 })().finally(()=>{publishing=null;});
 return publishing;
}
export async function engineeringLibraryHealth(){
 const ptr=await getDoc(ROOT),revision=process.env.MEMS_DEPLOY_SHA||'local';
 if(!ptr)return {verified:false,revision};
 const rel=await getDoc(relPath(String(ptr.data.githubReleaseId||'')));
 return {verified:ptr.data.githubRevision===revision&&rel?.data.verified===true,revision,githubReleaseId:ptr.data.githubReleaseId,activeReleaseId:ptr.data.activeReleaseId,activeSource:ptr.data.activeSource,githubPending:ptr.data.githubPending===true,statistics:rel?.data.statistics};
}

// ---------------------------------------------------------------------------------------------------------------
// Runtime reads (database only)
// ---------------------------------------------------------------------------------------------------------------
const cache=new Map<string,Obj>();
async function releaseDoc(id:string){
 if(!ID.test(id))throw new HttpError(400,'Invalid release.');
 const d=await getDoc(relPath(id));
 if(!d||d.data.verified!==true)throw new HttpError(404,'Release not found or not verified.');
 return d;
}
function readIndex(d:{data:Obj}){
 const json=unpack(String(d.data.indexGz));
 if(sha(json)!==d.data.indexSha)throw new HttpError(503,'Engineering library index integrity error.');
 return JSON.parse(json);
}
export async function activeEngineeringRelease(){
 const ptr=await getDoc(ROOT),id=String(ptr?.data.activeReleaseId||'');
 if(!id)throw new HttpError(503,'The engineering library is synchronizing. Retry after publication.');
 return id;
}
const headerCache=new Map<string,Obj>();
/** Verified release header: index (sectors, assets) and assembly summaries. Releases are immutable, so cache by id. */
export async function readReleaseHeader(releaseId:string):Promise<Obj>{
 if(headerCache.has(releaseId))return headerCache.get(releaseId)!;
 const d=await releaseDoc(releaseId);
 const v={id:releaseId,libraryVersion:d.data.libraryVersion,index:readIndex(d),assemblies:Array.isArray(d.data.assemblies)?d.data.assemblies:[],candidates:Array.isArray(d.data.candidates)?d.data.candidates:[],classCategories:Array.isArray(d.data.classCategories)?d.data.classCategories:[],statistics:d.data.statistics};
 if(headerCache.size>20)headerCache.clear();headerCache.set(releaseId,v);return v;
}
export async function readReleaseAssembly(releaseId:string,code:string):Promise<Obj>{
 if(!CODE.test(code))throw new HttpError(400,'Invalid assembly code.');
 const key=releaseId+'/'+code;if(cache.has(key))return cache.get(key)!;
 await releaseDoc(releaseId);
 const d=await getDoc(relPath(releaseId)+'/parts/'+code);
 if(!d)throw new HttpError(404,'Assembly not found in this release.');
 const json=unpack(String(d.data.gz));
 if(sha(json)!==d.data.sha256)throw new HttpError(503,'Engineering library part integrity error.');
 const v=JSON.parse(json);if(cache.size>400)cache.clear();cache.set(key,v);return v;
}

const extCache=new Map<string,Obj>();
/** A merged dictionary or candidate part of a verified release (taxonomy, class category, candidate assembly). */
export async function readReleasePart(releaseId:string,code:string):Promise<Obj>{
 if(!/^[A-Z0-9][A-Z0-9._-]{1,80}$/.test(code))throw new HttpError(400,'Invalid library part.');
 const key=releaseId+'/'+code;if(extCache.has(key))return extCache.get(key)!;
 await releaseDoc(releaseId);
 const d=await getDoc(relPath(releaseId)+'/parts/'+code);
 if(!d)throw new HttpError(404,'Library part '+code+' not found in this release.');
 const json=unpack(String(d.data.gz));
 if(sha(json)!==d.data.sha256)throw new HttpError(503,'Engineering library part integrity error.');
 const v=JSON.parse(json);
 // Class categories and candidates are re-read often; keep a bounded set (the largest part is about 1.6 MB).
 if(extCache.size>300)extCache.clear();extCache.set(key,v);return v;
}
export const readReleaseCandidate=(releaseId:string,code:string)=>{if(!CANDIDATE_CODE.test(code))throw new HttpError(400,'Invalid candidate assembly code.');return readReleasePart(releaseId,PART.candidate(code));};

// ---------------------------------------------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------------------------------------------
type Ctx=Parameters<Parameters<typeof staff>[2]>[0];
async function draftDoc(id:string){
 if(!ID.test(id))throw new HttpError(400,'Invalid draft.');
 const d=await getDoc(draftPath(id));
 if(!d)throw new HttpError(404,'Draft not found.');
 return d;
}
const editable=(d:{data:Obj})=>{if(!['editing','returned'].includes(String(d.data.status)))throw new HttpError(409,'The draft is '+d.data.status+'; withdraw it before editing.');};
async function touchDraft(d:{data:Obj;updateTime?:string},ctx:Ctx,patch:Obj,event:string){
 const editors=[...new Set([...(d.data.editors||[]),ctx.uid])];
 const log=[...(d.data.log||[]).slice(-49),{at:nowIso(),by:ctx.actor.email||ctx.uid,event:event.slice(0,300)}];
 const ok=await writeDoc(draftPath(String(d.data.id)),{...d.data,...patch,editors,log,updatedAt:nowIso(),updatedBy:ctx.actor.email||ctx.uid},{updateTime:d.updateTime});
 if(!ok)throw new HttpError(409,'The draft changed while you were editing. Reload and try again.');
}
/** Assembly codes in the draft: base release parts minus deleted plus changed. */
async function draftCodes(d:{data:Obj}){
 const base=d.data.baseReleaseId?((await releaseDoc(String(d.data.baseReleaseId))).data.assemblies as Obj[]).map(a=>String(a.code)):[];
 const deleted=new Set<string>(d.data.deleted||[]);
 return [...new Set([...base,...(d.data.changed||[])])].filter(c=>!deleted.has(c)).sort();
}
async function readDraftAssembly(d:{data:Obj},code:string){
 if(!CODE.test(code))throw new HttpError(400,'Invalid assembly code.');
 if((d.data.deleted||[]).includes(code))throw new HttpError(404,'Assembly deleted in this draft.');
 const p=await getDoc(draftPath(String(d.data.id))+'/parts/'+code);
 if(p){const json=unpack(String(p.data.gz));if(sha(json)!==p.data.sha256)throw new HttpError(503,'Draft part integrity error.');return JSON.parse(json);}
 if(d.data.baseReleaseId)return readReleaseAssembly(String(d.data.baseReleaseId),code);
 throw new HttpError(404,'Assembly not found in this draft.');
}
async function draftSummary(d:{data:Obj}){
 const index=readIndex(d as {data:Obj});
 const codes=await draftCodes(d);
 return {id:d.data.id,status:d.data.status,title:d.data.title,baseReleaseId:d.data.baseReleaseId||'',createdBy:d.data.createdBy,createdAt:d.data.createdAt,updatedAt:d.data.updatedAt,updatedBy:d.data.updatedBy,
  submittedBy:d.data.submittedBy||'',submittedAt:d.data.submittedAt||'',returnReason:d.data.returnReason||'',changed:d.data.changed||[],deleted:d.data.deleted||[],assemblyCount:codes.length,
  libraryVersion:index.libraryVersion,log:(d.data.log||[]).slice(-20)};
}
async function buildDraftProjection(d:{data:Obj}){
 const codes=await draftCodes(d);
 const assemblies:Obj[]=[];
 for(const c of codes)assemblies.push(await readDraftAssembly(d,c));
 // Drafts edit authored assemblies and the header; the merged dictionary and candidate content are carried over
 // unchanged from the base release (or the active release for an uploaded file). They are edited in GitHub.
 const ext=await releaseExtension(String(d.data.baseReleaseId||'')||await activeEngineeringRelease());
 return project(readIndex(d as {data:Obj}),assemblies,ext);
}
async function releaseExtension(releaseId:string):Promise<Ext|null>{
 const rel=await releaseDoc(releaseId);
 const cands:Obj[]=Array.isArray(rel.data.candidates)?rel.data.candidates:[],cats:string[]=Array.isArray(rel.data.classCategories)?rel.data.classCategories:[];
 if(!cands.length&&!cats.length)return null;
 const codes=[PART.taxonomy,PART.catalogue,...cats.map(PART.classes),...cands.map(c=>PART.candidate(String(c.code)))];
 const pv=await getDoc(relPath(releaseId)+'/parts/'+PART.preview);if(pv)codes.push(PART.preview);
 const parts:Part[]=[];
 for(let i=0;i<codes.length;i+=20)parts.push(...await Promise.all(codes.slice(i,i+20).map(async code=>{
  const x=await getDoc(relPath(releaseId)+'/parts/'+code);
  if(!x||sha(unpack(String(x.data.gz)))!==x.data.sha256)throw new HttpError(503,'Engineering library part integrity error: '+code);
  return {code,json:'',gz:String(x.data.gz),sha256:String(x.data.sha256),summary:{}};
 })));
 const statistics=Object.fromEntries(Object.entries(rel.data.statistics||{}).filter(([k])=>['groups','categories','subcategories','attributeDomains','attributes','profiles','classes','classAssemblyMappings','classesLinkedToEngineeringAssets','classesWithAssemblies','wholeAssetClasses','outsideEngineeringClasses','specialistPlanClasses','unassignedClasses','candidates','candidateActivities','candidateTasks','candidateNotApplicable','riskProfiles','hazardProfiles','technicalFamilies','previewActivities','classLinkProposals'].includes(k)));
 return {parts,candidates:cands,classCategories:cats,statistics};
}

// ---------------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------------
const who=(ctx:Ctx)=>ctx.actor.email||ctx.uid;
const target=(id:string,label:string)=>({type:'asset_engineering_library',id,label});
const reqReason=(v:unknown)=>{const r=str(v,500);if(r.length<10)throw new HttpError(400,'Give a reason of at least 10 characters.');return r;};

export const assetEngineeringRoutes={
 'POST /api/admin/asset/engineering/status':[staff('admin.asset.engineering.status','read',async()=>{
  const ptr=await getDoc(ROOT);
  const releases=(await listDocs(RELEASES)).filter(d=>d.data.verified===true).map(d=>({id:d.id,source:d.data.source,libraryVersion:d.data.libraryVersion,createdAt:d.data.createdAt,createdBy:d.data.createdBy,approvedBy:d.data.approvedBy||'',githubRevision:d.data.githubRevision||'',statistics:d.data.statistics,basedOn:d.data.basedOn||''})).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  const drafts=(await listDocs(DRAFTS)).filter(d=>d.data.status!=='discarded'&&d.data.status!=='approved').map(d=>({id:d.id,title:d.data.title,status:d.data.status,createdBy:d.data.createdBy,updatedAt:d.data.updatedAt,submittedBy:d.data.submittedBy||'',changed:(d.data.changed||[]).length,deleted:(d.data.deleted||[]).length,baseReleaseId:d.data.baseReleaseId||''}));
  return {activeReleaseId:ptr?.data.activeReleaseId||'',activeSource:ptr?.data.activeSource||'',githubReleaseId:ptr?.data.githubReleaseId||'',githubPending:ptr?.data.githubPending===true,githubRevision:ptr?.data.githubRevision||'',activatedAt:ptr?.data.activatedAt||'',activatedBy:ptr?.data.activatedBy||'',releases,drafts,schemaVersion:AEL_SCHEMA_VERSION};
 })],
 'POST /api/admin/asset/engineering/release':[staff('admin.asset.engineering.release','read',async ctx=>{
  const id=str(ctx.body.releaseId,100)||await activeEngineeringRelease();
  const d=await releaseDoc(id);
  return {id,source:d.data.source,libraryVersion:d.data.libraryVersion,index:readIndex(d),assemblies:d.data.assemblies,candidates:Array.isArray(d.data.candidates)?d.data.candidates:[],classCategories:Array.isArray(d.data.classCategories)?d.data.classCategories:[],statistics:d.data.statistics,checksum:d.data.checksum};
 })],
 'POST /api/admin/asset/engineering/assembly':[staff('admin.asset.engineering.assembly','read',async ctx=>{
  const code=str(ctx.body.code,64);
  if(ctx.body.draftId)return {assembly:await readDraftAssembly(await draftDoc(str(ctx.body.draftId,100)),code)};
  return {assembly:await readReleaseAssembly(str(ctx.body.releaseId,100)||await activeEngineeringRelease(),code)};
 })],
 'POST /api/admin/asset/engineering/schema':[staff('admin.asset.engineering.schema','read',async()=>({schema:ENGINEERING_LIBRARY_SCHEMA}))],
 'POST /api/admin/asset/engineering/masters':[staff('admin.asset.engineering.masters','read',async()=>{
  // Pick-lists for the editor: controlled codes only, never free text references.
  const m=masters(),list=(mp:Map<string,Obj>,extra:(x:Obj)=>Obj=()=>({}))=>[...mp.values()].filter(x=>x.active!==false).map(x=>({code:x.code,label:x.label,category:x.category||'',...extra(x)}));
  return {hazards:list(m.hazards),energy:list(m.energy),mitigations:list(m.mitigations,x=>({hierarchyCode:x.hierarchyCode,subcategory:x.subcategory})),injuries:list(m.injuries),impacts:list(m.impacts),permits:list(m.permits),ppe:list(m.ppe),disciplines:list(m.disciplines),frequencies:list(m.frequencies),
   classes:[...m.classes.values()].map(c=>({code:c.code,label:c.label})),subcategories:[...m.subcategories.values()],failureModes:[...m.failureModes.values()].map(x=>({code:x.code,label:x.label})),matrix:m.matrix,
   activityTypes:ACTIVITY_TYPES.map(t=>({code:t.code,label:t.name})),machineStates:MACHINE_STATES.map(c=>({code:c,label:MACHINE_STATE_LABELS[c]})),
   stepPhases:STEP_PHASES.map(c=>({code:c,label:c.charAt(0)+c.slice(1).toLowerCase()})),measurementTypes:MEASUREMENT_TYPES.map(c=>({code:c,label:c})),
   followUpTriggers:FOLLOW_UP_TRIGGERS.map(c=>({code:c,label:c.toLowerCase().replaceAll('_',' ')})),followUpActions:FOLLOW_UP_ACTIONS.map(c=>({code:c,label:c.toLowerCase().replaceAll('_',' ')}))};
 })],
 'POST /api/admin/asset/engineering/draft':[staff('admin.asset.engineering.draft.read','read',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));
  const summary=await draftSummary(d);
  const codes=await draftCodes(d);
  // Summaries of every assembly in the draft for browsing; changed parts carry their own summary.
  const base=d.data.baseReleaseId?((await releaseDoc(String(d.data.baseReleaseId))).data.assemblies as Obj[]):[];
  const changed=await Promise.all((d.data.changed||[]).filter((c:string)=>codes.includes(c)).map(async(c:string)=>{const p=await getDoc(draftPath(String(d.data.id))+'/parts/'+c);return p?.data.summary as Obj;}));
  const byCode=new Map<string,Obj>([...base.map(a=>[String(a.code),a] as [string,Obj]),...changed.filter(Boolean).map(a=>[String(a.code),a] as [string,Obj])]);
  return {...summary,index:readIndex(d),assemblies:codes.map(c=>byCode.get(c)).filter(Boolean)};
 })],
 'POST /api/admin/asset/engineering/draft/create':[staff('admin.asset.engineering.draft.create','write',async ctx=>{
  const open=(await listDocs(DRAFTS)).filter(d=>['editing','returned','submitted'].includes(String(d.data.status)));
  if(open.length>=MAX_OPEN_DRAFTS)throw new HttpError(409,'There are already '+open.length+' open drafts. Finish or discard one first.');
  const title=str(ctx.body.title,120);if(title.length<4)throw new HttpError(400,'Give the draft a title of at least 4 characters.');
  let index:Obj,baseReleaseId='',mode='copy';
  if(ctx.body.upload&&typeof ctx.body.upload==='object'){
   // Upload: the library header, sectors and assets arrive first; assemblies follow one by one through draft/assembly/save.
   mode='upload';
   const up=ctx.body.upload as Obj;
   if(up.metadataKey!==AEL_METADATA_KEY||up.schemaVersion!==AEL_SCHEMA_VERSION)throw new HttpError(400,'The file is not an Asset Engineering Library '+AEL_SCHEMA_VERSION+' export.');
   const {assemblies:_ignored,...header}=up;index=header;
  }else{
   baseReleaseId=str(ctx.body.baseReleaseId,100)||await activeEngineeringRelease();
   index=readIndex(await releaseDoc(baseReleaseId));
  }
  const id='d-'+randomUUID();
  const data={id,title,status:'editing',mode,baseReleaseId,indexGz:pack(canon(index)),indexSha:sha(canon(index)),changed:[],deleted:[],editors:[ctx.uid],createdBy:who(ctx),createdByUid:ctx.uid,createdAt:nowIso(),updatedAt:nowIso(),updatedBy:who(ctx),log:[{at:nowIso(),by:who(ctx),event:mode==='upload'?'Created from uploaded JSON':'Created from release '+baseReleaseId}]};
  if(!await writeDoc(draftPath(id),data,{exists:false}))throw new HttpError(409,'Draft could not be created.');
  await audit([{category:'admin',action:'asset.engineering.draft.create',actor:ctx.actor,meta:ctx.meta,target:target(id,title),details:mode==='upload'?'Draft created from an uploaded library file':'Draft created from release '+baseReleaseId}]);
  return {draftId:id};
 })],
 'POST /api/admin/asset/engineering/draft/index':[staff('admin.asset.engineering.draft.index','write',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));editable(d);
  if(!ctx.body.index||typeof ctx.body.index!=='object')throw new HttpError(400,'Library header, sectors and assets are required.');
  const codes=new Set(await draftCodes(d));
  const r=normalizeIndex({...(ctx.body.index as Obj),metadataKey:AEL_METADATA_KEY,schemaVersion:AEL_SCHEMA_VERSION},codes);
  if(r.errors.length)throw new HttpError(400,'Fix '+r.errors.length+' problem(s): '+r.errors.slice(0,8).join(' · '));
  const raw=ctx.body.index as Obj;
  const kept={...raw,metadataKey:AEL_METADATA_KEY,schemaVersion:AEL_SCHEMA_VERSION,sectors:r.index.sectors,assets:r.index.assets,libraryVersion:r.index.libraryVersion,subcategoryWorkflow:r.index.subcategoryWorkflow,technicalReferences:r.index.technicalReferences};
  await touchDraft(d,ctx,{indexGz:pack(canon(kept)),indexSha:sha(canon(kept))},'Updated library header, sectors, assets and standards ('+r.index.sectors.length+' sectors, '+r.index.assets.length+' assets, '+r.index.technicalReferences.length+' references)');
  await audit([{category:'admin',action:'asset.engineering.draft.index',actor:ctx.actor,meta:ctx.meta,target:target(String(d.data.id),String(d.data.title)),details:'Sectors '+r.index.sectors.length+', assets '+r.index.assets.length}]);
  return {ok:true,warnings:r.warnings.slice(0,50)};
 })],
 'POST /api/admin/asset/engineering/draft/assembly/save':[staff('admin.asset.engineering.draft.assembly.save','write',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));editable(d);
  const r=normalizeAssembly(masters(),ctx.body.assembly as Obj);
  if(r.errors.length)return {ok:false,errors:r.errors.slice(0,100),warnings:r.warnings.slice(0,50)};
  const code=r.assembly.code,json=canon(r.assembly);
  const gz=pack(json);if(Buffer.byteLength(gz)>800000)throw new HttpError(413,'Assembly too large for one database record; split it into smaller assemblies.');
  const original=str(ctx.body.originalCode,64);
  if(original&&original!==code){
   const codes=await draftCodes(d);
   if(codes.includes(code))throw new HttpError(409,'Assembly code '+code+' already exists in this draft.');
  }
  const partPath=draftPath(String(d.data.id))+'/parts/'+code;
  const old=await getDoc(partPath);
  if(!(old?await writeDoc(partPath,{gz,sha256:sha(json),bytes:json.length,summary:assemblySummary(r.assembly),savedAt:nowIso(),savedBy:who(ctx)},{updateTime:old.updateTime}):await writeDoc(partPath,{gz,sha256:sha(json),bytes:json.length,summary:assemblySummary(r.assembly),savedAt:nowIso(),savedBy:who(ctx)},{exists:false})))throw new HttpError(409,'The assembly changed while you were editing. Reload and try again.');
  const changed=[...new Set([...(d.data.changed||[]),code])];
  let deleted=(d.data.deleted||[]).filter((c:string)=>c!==code);
  if(original&&original!==code){deleted=[...new Set([...deleted,original])];await deleteDoc(draftPath(String(d.data.id))+'/parts/'+original);}
  await touchDraft(await draftDoc(String(d.data.id)),ctx,{changed:changed.filter((c:string)=>!deleted.includes(c)),deleted},'Saved assembly '+code+(original&&original!==code?' (renamed from '+original+')':''));
  await audit([{category:'admin',action:'asset.engineering.draft.assembly.save',actor:ctx.actor,meta:ctx.meta,target:target(String(d.data.id),code),details:'Saved '+r.assembly.statistics.activities+' activities, '+r.assembly.statistics.tasks+' tasks'}]);
  return {ok:true,assembly:r.assembly,warnings:r.warnings.slice(0,50)};
 })],
 'POST /api/admin/asset/engineering/draft/assembly/delete':[staff('admin.asset.engineering.draft.assembly.delete','write',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));editable(d);
  const code=str(ctx.body.code,64);if(!CODE.test(code))throw new HttpError(400,'Invalid assembly code.');
  const index=readIndex(d);
  const users=(index.assets||[]).filter((a:Obj)=>(a.assemblies||[]).some((x:Obj)=>x.assemblyCode===code)).map((a:Obj)=>a.code);
  if(users.length)throw new HttpError(409,'Remove the assembly from these assets first: '+users.slice(0,10).join(', '));
  await deleteDoc(draftPath(String(d.data.id))+'/parts/'+code);
  await touchDraft(d,ctx,{changed:(d.data.changed||[]).filter((c:string)=>c!==code),deleted:[...new Set([...(d.data.deleted||[]),code])]},'Deleted assembly '+code);
  await audit([{category:'admin',action:'asset.engineering.draft.assembly.delete',actor:ctx.actor,meta:ctx.meta,target:target(String(d.data.id),code),details:'Assembly deleted in draft'}]);
  return {ok:true};
 })],
 'POST /api/admin/asset/engineering/draft/validate':[staff('admin.asset.engineering.draft.validate','read',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));
  const p=await buildDraftProjection(d);
  return {valid:!p.errors.length,errors:p.errors.slice(0,200),warnings:p.warnings.slice(0,200),statistics:p.statistics,checksum:p.checksum};
 })],
 'POST /api/admin/asset/engineering/draft/submit':[staff('admin.asset.engineering.draft.submit','write',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));editable(d);
  const p=await buildDraftProjection(d);
  if(p.errors.length)throw new HttpError(400,'The draft has '+p.errors.length+' validation error(s). Validate and fix them before submitting.');
  const note=str(ctx.body.note,500);
  await touchDraft(d,ctx,{status:'submitted',submittedBy:who(ctx),submittedByUid:ctx.uid,submittedAt:nowIso(),submittedChecksum:p.checksum,submitNote:note,returnReason:''},'Submitted for review'+(note?': '+note:''));
  await audit([{category:'admin',action:'asset.engineering.draft.submit',actor:ctx.actor,meta:ctx.meta,target:target(String(d.data.id),String(d.data.title)),details:'Submitted for approval; checksum '+p.checksum.slice(0,16)}]);
  return {ok:true,statistics:p.statistics};
 })],
 'POST /api/admin/asset/engineering/draft/withdraw':[staff('admin.asset.engineering.draft.withdraw','write',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));
  if(d.data.status!=='submitted')throw new HttpError(409,'Only a submitted draft can be withdrawn.');
  if(d.data.submittedByUid!==ctx.uid&&ctx.role!=='super_admin')throw new HttpError(403,'Only the submitter or a super administrator can withdraw the draft.');
  await touchDraft(d,ctx,{status:'editing'},'Withdrawn from review');
  await audit([{category:'admin',action:'asset.engineering.draft.withdraw',actor:ctx.actor,meta:ctx.meta,target:target(String(d.data.id),String(d.data.title)),details:'Withdrawn from review'}]);
  return {ok:true};
 })],
 'POST /api/admin/asset/engineering/draft/return':[staff('admin.asset.engineering.draft.return','super',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));
  if(d.data.status!=='submitted')throw new HttpError(409,'Only a submitted draft can be returned.');
  const reason=reqReason(ctx.body.reason);
  const log=[...(d.data.log||[]).slice(-49),{at:nowIso(),by:who(ctx),event:'Returned: '+reason}];
  if(!await writeDoc(draftPath(String(d.data.id)),{...d.data,status:'returned',returnReason:reason,returnedBy:who(ctx),returnedAt:nowIso(),log},{updateTime:d.updateTime}))throw new HttpError(409,'The draft changed; reload.');
  await audit([{category:'admin',action:'asset.engineering.draft.return',actor:ctx.actor,meta:ctx.meta,target:target(String(d.data.id),String(d.data.title)),details:reason}]);
  return {ok:true};
 })],
 'POST /api/admin/asset/engineering/draft/approve':[staff('admin.asset.engineering.draft.approve','super',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));
  if(d.data.status!=='submitted')throw new HttpError(409,'Only a submitted draft can be approved.');
  if((d.data.editors||[]).includes(ctx.uid)||d.data.submittedByUid===ctx.uid||d.data.createdByUid===ctx.uid)throw new HttpError(403,'Segregation of duties: a person who created, edited or submitted the draft cannot approve it.');
  const p=await buildDraftProjection(d);
  if(p.errors.length)throw new HttpError(400,'The draft no longer validates; return it to the editors.');
  if(p.checksum!==d.data.submittedChecksum)throw new HttpError(409,'The draft content differs from what was submitted. Return it for resubmission.');
  const note=str(ctx.body.note,500);
  const id=await publishRelease('admin',p,{createdBy:String(d.data.submittedBy||''),approvedBy:who(ctx),approvedAt:nowIso(),basedOn:d.data.baseReleaseId||'',draftId:d.data.id,approvalNote:note});
  const ptr=await getDoc(ROOT);
  const data={...(ptr?.data||{}),activeReleaseId:id,activeSource:'admin',activatedAt:nowIso(),activatedBy:who(ctx),githubPending:!!ptr?.data.githubReleaseId&&ptr?.data.githubReleaseId!==id};
  if(!(ptr?await writeDoc(ROOT,data,{updateTime:ptr.updateTime}):await writeDoc(ROOT,data,{exists:false})))throw new HttpError(409,'The active release changed; retry.');
  const log=[...(d.data.log||[]).slice(-49),{at:nowIso(),by:who(ctx),event:'Approved and published as '+id}];
  await writeDoc(draftPath(String(d.data.id)),{...d.data,status:'approved',approvedBy:who(ctx),approvedAt:nowIso(),releaseId:id,log},{updateTime:d.updateTime});
  cache.clear();
  await audit([{category:'admin',action:'asset.engineering.release.approve',actor:ctx.actor,meta:ctx.meta,target:target(id,String(d.data.title)),details:'Approved draft '+d.data.id+' and activated release '+id+(note?': '+note:'')}]);
  return {releaseId:id,statistics:p.statistics};
 })],
 'POST /api/admin/asset/engineering/draft/discard':[staff('admin.asset.engineering.draft.discard','write',async ctx=>{
  const d=await draftDoc(str(ctx.body.draftId,100));
  if(!['editing','returned'].includes(String(d.data.status)))throw new HttpError(409,'Withdraw the draft before discarding it.');
  if(d.data.createdByUid!==ctx.uid&&ctx.role!=='super_admin')throw new HttpError(403,'Only the creator or a super administrator can discard the draft.');
  const reason=reqReason(ctx.body.reason);
  const log=[...(d.data.log||[]).slice(-49),{at:nowIso(),by:who(ctx),event:'Discarded: '+reason}];
  if(!await writeDoc(draftPath(String(d.data.id)),{...d.data,status:'discarded',discardedBy:who(ctx),discardedAt:nowIso(),log},{updateTime:d.updateTime}))throw new HttpError(409,'The draft changed; reload.');
  await audit([{category:'admin',action:'asset.engineering.draft.discard',actor:ctx.actor,meta:ctx.meta,target:target(String(d.data.id),String(d.data.title)),details:reason}]);
  return {ok:true};
 })],
 'POST /api/admin/asset/engineering/activate':[staff('admin.asset.engineering.activate','super',async ctx=>{
  const id=str(ctx.body.releaseId,100);
  const rel=await releaseDoc(id);
  const reason=reqReason(ctx.body.reason);
  const ptr=await getDoc(ROOT);
  if(ptr?.data.activeReleaseId===id)throw new HttpError(409,'This release is already active.');
  const data={...(ptr?.data||{}),activeReleaseId:id,activeSource:String(rel.data.source),activatedAt:nowIso(),activatedBy:who(ctx),activationReason:reason,githubPending:!!ptr?.data.githubReleaseId&&ptr?.data.githubReleaseId!==id};
  if(!(ptr?await writeDoc(ROOT,data,{updateTime:ptr.updateTime}):await writeDoc(ROOT,data,{exists:false})))throw new HttpError(409,'The active release changed; retry.');
  cache.clear();
  await audit([{category:'admin',action:'asset.engineering.release.activate',actor:ctx.actor,meta:ctx.meta,target:target(id,String(rel.data.libraryVersion)),details:'Activated '+rel.data.source+' release: '+reason}]);
  return {ok:true};
 })],
};
