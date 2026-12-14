import {FILLER_BOWL_FMEA_ACTIVITIES} from './assetFmeaFillerBowl';
import {FMEA_BOWL_TYPE,exactBowlMapping,stageFmeaMapping,activateFmeaMapping,pauseFmeaMapping,readActiveFmeaMapping,readPublishedFmeaActivity} from './assetFmeaTransition';
import {gzipSync,gunzipSync} from 'node:zlib';
import {normalizeDisciplineRequirements,primaryDiscipline} from '../src/shared/disciplineRequirements';
import {assetEnergyDefaults,enrichAssetActivity,statutoryActivitiesForAssembly,canonicalRiskReferences,reconcileLiveSkills,ASSET_PM_SCHEMA_VERSION} from './assetPmMasterDefaults';
import {TASK_QUESTIONS,taskDecisionPath} from './safTaskDecision';
import {DEFAULT_MODULE_METADATA} from './moduleDefaults';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {validDuration,durationText} from '../src/shared/maintenanceDuration';
import {V4_CANDIDATE_ACTIVITIES,V4_CANDIDATE_COUNTS} from './assetCatalogueV4Candidates';
import {createHash} from 'node:crypto';
import {getDoc,listDocs,writeDoc,commitChecked,nowIso,HttpError,isObj,str,type Obj} from './core';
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
  gate();
  if(ctx.body.fmeaTransition){
   const action=str(ctx.body.fmeaTransition),classCode=str(ctx.body.classCode),mappingCode=str(ctx.body.mappingCode),digest=str(ctx.body.digest);
   if(!['stage','activate','pause'].includes(action))throw new HttpError(400,'Choose stage, activate or pause.');
   const pointer=await getDoc(POINTER);if(str(pointer?.data.activeVid)!==VID||str(pointer?.data.activeVersion)!==V3_VERSION)throw new HttpError(409,'The verified V3 base must remain active for this mapping transition.');
   const [assets,types,mappings,live]=await Promise.all([verifiedRows('assetClasses',r=>str(r.code)===classCode),verifiedRows('assemblyTypes',r=>str(r.code)===FMEA_BOWL_TYPE),verifiedRows('assetClassAssemblies',r=>str(r.code)===mappingCode&&str(r.assetClassCode)===classCode,MAPPING_PARTS[classCode.split('-')[0]]),liveAlignmentReferences()]);
   if(!assets[0]||!types[0]||!mappings[0]||!exactBowlMapping(assets[0],types[0],mappings[0],classCode,mappingCode))throw new HttpError(409,'The exact filler bowl asset and assembly mapping could not be verified.');
   const assembly={...types[0],energyDefaults:assetEnergyDefaults(types[0])};
   if(action==='stage'){
    const rows=FILLER_BOWL_FMEA_ACTIVITIES.map(a=>alignActivityReferences(enrichAssetActivity({...a,assemblyTypeCode:FMEA_BOWL_TYPE},assembly),live));
    const result=await stageFmeaMapping(classCode,mappingCode,FMEA_BOWL_TYPE,rows);
    await audit([{category:'admin',action:'assets.catalog.fmea.staged',actor:ctx.actor,meta:ctx.meta,target:{label:mappingCode},details:'Immutable engineering mapping release staged: '+result.digest}]);return result;
   }
   if(action==='pause'){
    const result=await pauseFmeaMapping(classCode,mappingCode,digest,ctx.actor.email);
    await audit([{category:'admin',action:'assets.catalog.fmea.paused',actor:ctx.actor,meta:ctx.meta,target:{label:mappingCode},details:'New selections paused; published identities retained: '+digest}]);return result;
   }
   if(ctx.body.applicabilityConfirmed!==true)throw new HttpError(400,'Confirm the installed technology and applicable activity scope before publication.');
   const ids=Array.isArray(ctx.body.activityCodes)?ctx.body.activityCodes.map(str):[];
   const safetyDocs=await Promise.all(['hazards','injuryNatures','hazardMitigations','controlMeasures'].map(k=>getDoc('module_workspaces/SAF/metadata/'+k)));
   const active=(v:unknown)=>new Set(Array.isArray(v)?v.filter(isObj).filter(x=>x.active!==false&&x.selectable!==false).map(x=>str(x.code)):[]);
   const hazards=active(safetyDocs[0]?.data.items),injuries=active(safetyDocs[1]?.data.items),controls=new Set([...active(safetyDocs[2]?.data.items),...active(safetyDocs[3]?.data.items)]);
   const valid=(v:unknown,allowed:Set<string>)=>Array.isArray(v)&&v.length>0&&v.every(x=>allowed.has(str(x)));
   const result=await activateFmeaMapping(classCode,mappingCode,FMEA_BOWL_TYPE,digest,ids,ctx.actor.email,a=>{
    const tasks=Array.isArray(a.tasks)?a.tasks.filter(isObj):[];
    if(Array.isArray(a.metadataIssues)&&a.metadataIssues.length||!tasks.length||tasks.some(t=>!taskProposalComplete(t)||!taskRelevantSkillComplete(t)||!taskEnergyAligned(t)||!Array.isArray(t.risks)||!t.risks.length||t.risks.some(r=>!isObj(r)||!valid(r.hazardCodes,hazards)||!valid(r.injuryCodes,injuries)||!valid(r.mitigationCodes,controls)||Array.isArray(r.unresolvedProfileReferences)&&r.unresolvedProfileReferences.length)))throw new HttpError(409,'Resolve live metadata and task safety proposal gaps before publishing '+str(a.code));
    const aligned=alignActivityReferences(a,live);if(Array.isArray(aligned.metadataIssues)&&aligned.metadataIssues.length)throw new HttpError(409,'Live metadata changed: '+str(a.code));
   });
   await audit([{category:'admin',action:'assets.catalog.fmea.activated',actor:ctx.actor,meta:ctx.meta,target:{label:mappingCode},details:'Additive mapping publication with readback: '+digest}]);return result;
  }
  if(ctx.body.v4Stage===true){
   const [disciplineDoc,skillDoc,frequencyDoc]=await Promise.all([getDoc('module_workspaces/MNT/metadata/disciplines'),getDoc('module_workspaces/HRM/metadata/skillsMaster'),getDoc('module_workspaces/MNT/metadata/maintenanceFrequencies')]);
   const activeCodes=(v:unknown)=>new Set(Array.isArray(v)?v.filter(isObj).filter(x=>x.active!==false&&x.selectable!==false).map(x=>str(x.code)):[]);
   const disciplines=activeCodes(disciplineDoc?.data.items),skills=activeCodes(skillDoc?.data.items),frequencies=activeCodes(frequencyDoc?.data.items);
   const issues=V4_CANDIDATE_ACTIVITIES.flatMap(a=>[...(!disciplines.has(a.primaryDisciplineCode)?[a.code+': discipline '+a.primaryDisciplineCode]:[]),...a.requiredSkills.filter(k=>!skills.has(k)).map(k=>a.code+': skill '+k),...(a.frequency&&!frequencies.has(a.frequency.referenceCode)?[a.code+': frequency '+a.frequency.referenceCode]:[])]);
   if(issues.length)throw new HttpError(409,'Active metadata must be reconciled before staging: '+issues.slice(0,15).join('; '));
   const digest=hash(canonical(V4_CANDIDATE_ACTIVITIES)),releasePath=ROOT+'/v4_candidate_releases/'+digest;
   const existing=await getDoc(releasePath);
   if(!existing){
    const at=nowIso(),writes=V4_CANDIDATE_ACTIVITIES.map(a=>({path:releasePath+'/activities/'+a.code,data:{json:canonical(a),sha256:hash(canonical(a)),executionAuthorized:false},precondition:{exists:false}}));
    const ok=await commitChecked([...writes,{path:releasePath,data:{status:'staged_candidate',source:'github_bundled_engineering_preview',sha256:digest,counts:V4_CANDIDATE_COUNTS,createdAt:at,createdBy:ctx.actor.email,executionAuthorized:false,active:false},precondition:{exists:false}}]);
    if(!ok&&!await getDoc(releasePath))throw new HttpError(409,'V4 candidate staging conflict; retry.');
   }
   for(let i=0;i<V4_CANDIDATE_ACTIVITIES.length;i+=10)await Promise.all(V4_CANDIDATE_ACTIVITIES.slice(i,i+10).map(async a=>{
    const row=await getDoc(releasePath+'/activities/'+a.code);
    if(!row||str(row.data.sha256)!==hash(canonical(a))||hash(str(row.data.json))!==str(row.data.sha256))throw new HttpError(409,'Candidate verification failed: '+a.code);
   }));
   if(!existing)await audit([{category:'admin',action:'assets.catalog.v4.preview.staged',actor:ctx.actor,meta:ctx.meta,target:{label:digest},details:'GitHub bundled V4 engineering candidate records staged and verified; active PRC pointer unchanged.'}]);
   return {ok:true,active:false,sha256:digest,counts:V4_CANDIDATE_COUNTS,status:'staged_candidate'};
  }
  const json=str(ctx.body.manifestJson),m=parseV3Manifest(json);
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
 'POST /api/admin/assets/catalog/v3/status':[staff('admin.assets.catalog.v3.manifest','read',async(ctx)=>{
  if(ctx.body.v4Preview===true){
   const [disciplineDoc,skillDoc,frequencyDoc]=await Promise.all([getDoc('module_workspaces/MNT/metadata/disciplines'),getDoc('module_workspaces/HRM/metadata/skillsMaster'),getDoc('module_workspaces/MNT/metadata/maintenanceFrequencies')]);
   const activeCodes=(v:unknown)=>new Set(Array.isArray(v)?v.filter(isObj).filter(x=>x.active!==false&&x.selectable!==false).map(x=>str(x.code)):[]);
   const disciplines=activeCodes(disciplineDoc?.data.items),skills=activeCodes(skillDoc?.data.items),frequencies=activeCodes(frequencyDoc?.data.items);
   const q=str(ctx.body.query).toLowerCase().trim().slice(0,150);
   const filtered=V4_CANDIDATE_ACTIVITIES.filter(a=>!q||[a.sector,a.asset,a.technology,a.assembly,a.category,a.subcategory,a.name].join(' ').toLowerCase().includes(q));
   const page=Math.max(0,Math.min(10000,Math.floor(Number(ctx.body.page)||0)));
   const digest=hash(canonical(V4_CANDIDATE_ACTIVITIES)),staged=await getDoc(ROOT+'/v4_candidate_releases/'+digest);
   return {state:'engineering_preview',active:false,staged:str(staged?.data.status)==='staged_candidate',sha256:digest,counts:V4_CANDIDATE_COUNTS,total:filtered.length,page,pageSize:10,items:filtered.slice(page*10,page*10+10).map(a=>{const d=v4Determination(a);return {...a,metadataIssues:[...(!disciplines.has(a.primaryDisciplineCode)?['Discipline not active: '+a.primaryDisciplineCode]:[]),...a.requiredSkills.filter(s=>!skills.has(s)).map(s=>'Skill not active: '+s),...(a.frequency&&!frequencies.has(a.frequency.referenceCode)?['Frequency not active: '+a.frequency.referenceCode]:[]),...d.issues],determination:d};})};
  }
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
 'POST /api/admin/assets/catalog/v3/pm-alignment-status':[staff('admin.assets.catalog.v3.read_part','read',async ctx=>{
  if(ctx.body.gapPart!==undefined)return pmAlignmentGapPart(Number(ctx.body.gapPart));
  return pmAlignmentStatus();
 })],
 'POST /api/admin/assets/catalog/v3/pm-alignment-sync':[staff('admin.assets.catalog.v3.begin','write',async ctx=>{
  gate();const {m}=await storedManifest();const selected=Array.isArray(ctx.body.parts)?ctx.body.parts.filter(isObj):[];
  if(!selected.length||selected.length>4)throw new HttpError(400,'Choose one to four catalogue parts per sync request.');
  const expected=m.parts.filter(p=>PM_ALIGNMENT_SECTIONS.has(p.section)&&selected.some(s=>s.section===p.section&&Number(s.index)===p.index));
  if(expected.length!==selected.length)throw new HttpError(400,'Invalid or duplicate alignment part.');
  const results=[];for(const p of expected)results.push(await materializePmAlignmentPart(p));
  await audit([{category:'admin',action:'assets.catalog.pm_alignment.sync',actor:ctx.actor,meta:ctx.meta,target:{label:ASSET_PM_SCHEMA_VERSION},details:'Versioned GitHub PM/SAF projection synchronized for '+expected.map(partId).join(', ')+'; immutable source unchanged.'}]);
  return {ok:true,results,executionAuthorized:false};
 })],
 'POST /api/admin/assets/catalog/v3/aligned-assembly':[staff('admin.assets.catalog.v3.read_part','read',async ctx=>{
  const pointer=await getDoc(POINTER);if(str(pointer?.data.activeVid)!==VID)throw new HttpError(404,'V3 is not active.');
  return readAssetMaintenanceDefaults(str(ctx.body.classCode),V3_VERSION,str(ctx.body.mappingCode));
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

// Immutable V3 release references for organization assets. The class and assembly
// are validated server-side; these are candidates, never work authorizations.
const ACTIVITY_RANGES:ReadonlyArray<readonly [number,number]>=[[1,11],[11,20],[20,30],[30,38],[38,47],[47,56],[56,65],[65,74],[74,82],[82,90],[90,98],[98,106],[106,114],[114,122],[122,129],[129,137],[137,144],[145,152],[152,160],[160,167],[167,175],[175,183],[183,191],[191,199],[199,206],[206,214],[214,222],[222,230],[230,237],[237,245],[245,253],[253,261],[261,269],[269,277],[277,285],[285,293],[293,301],[301,310],[310,318],[319,326],[326,334],[334,342],[342,351],[351,359],[359,367],[367,375],[375,383],[383,391],[391,400],[400,408],[408,416],[416,424],[424,433],[433,440],[440,448],[448,456],[456,463],[463,471],[471,479],[479,487],[487,495],[495,504],[504,511],[511,520],[520,528],[528,536],[536,544],[544,554],[554,564],[564,572],[572,579],[579,587],[587,596],[596,604],[604,612],[612,619],[620,628],[628,636],[636,643],[643,651],[651,659],[659,667],[667,676],[676,684],[684,693],[693,701],[701,710],[710,718],[718,726],[726,735],[735,744],[744,754],[754,764],[764,773],[773,781],[781,790],[790,799],[799,808],[808,816],[816,825],[825,834],[834,843],[843,852],[852,860],[861,869],[869,878],[878,886],[886,896],[896,906],[906,916],[916,926],[927,937],[937,947],[947,957],[957,967],[967,977],[977,987],[987,997],[3,998],[103,181],[182,256],[257,355],[356,460],[460,574],[575,676],[676,801],[801,883]];
const MAPPING_PARTS:Record<string,number[]>={"AC":[11,17],"AG":[15,17],"CI":[0,1],"CO":[15],"EH":[13],"EL":[9,10,17],"IT":[14,17],"LB":[12,13],"LP":[0],"MD":[14,15],"ME":[9,17],"MH":[11,12,17],"PM":[1,2,3,4,5,6,7,8,9,15,16,17],"TR":[13,14],"TW":[12,15],"UT":[10,11,17]};
async function verifiedRows(section:string,match:(r:Obj)=>boolean,indices?:number[]){
 const {m}=await storedManifest();
 const parts=m.parts.filter(p=>p.section===section&&(!indices||indices.includes(p.index))).sort((a,b)=>a.index-b.index);
 const rows:Obj[]=[];
 for(let i=0;i<parts.length;i+=4){const batch=await Promise.all(parts.slice(i,i+4).map(async p=>{const d=await getDoc(BASE+'/parts/'+partId(p));return verifyV3Part(p,str(d?.data.json));}));for(const b of batch)rows.push(...b.filter(match));}
 return rows;
}
export function assetMaintenanceDefaults(version:string,classCode:string):Obj{
 return version===V3_VERSION?{version,manifestSha256:V3_MANIFEST_SHA,classCode,mode:'inherited_candidate',executionAuthorized:false,reviewRequired:true}:{};
}
// V4 candidates are bundled from GitHub; the preview shows the same deterministic duration,
// asset energy and energy-aligned SAF proposals used for the inherited catalogue.
function v4Determination(a:Obj){
 const e=enrichAssetActivity(a,{name:str(a.assembly),description:[str(a.asset),str(a.technology)].join(' '),technology:str(a.technology)});
 const tasks=Array.isArray(e.tasks)?e.tasks.filter(isObj):[];
 const draft=(t:Obj)=>isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)?t.decisionTree.draftReview:{};
 return {duration:e.durationDetermination||null,energySourceCodes:Array.isArray(e.energySourceCodes)?e.energySourceCodes.map(str):[],energyFamilies:Array.isArray(e.energyFamilies)?e.energyFamilies.map(str):[],complete:isObj(e.determination)&&e.determination.complete===true,issues:Array.isArray(e.determinationIssues)?e.determinationIssues.map(str):[],
  tasks:tasks.map(t=>({code:str(t.code),duration:t.durationDetermination||null,requiredSkills:Array.isArray(t.requiredSkills)?t.requiredSkills.map(str):[],method:str(draft(t).method),proposedClassCode:str(draft(t).proposedClassCode),proposedAnswers:isObj(draft(t).proposedAnswers)?draft(t).proposedAnswers:{},energyAligned:taskEnergyAligned(t),energyBasis:isObj(t.energyAlignment)?str(t.energyAlignment.basis):'',isolationEnergySourceCodes:Array.isArray(t.isolationEnergySourceCodes)?t.isolationEnergySourceCodes.map(str):[]})),executionAuthorized:false};
}
const alignmentReferencePaths={
 skills:'HRM/metadata/skillsMaster',disciplines:'MNT/metadata/disciplines',riskLevels:'MNT/metadata/riskLevels',frequencyUnits:'MNT/metadata/pmFrequencyUnits',activityModes:'MNT/metadata/pmActivityModes',machineStates:'SAF/metadata/pmMachineStates',internalEnergy:'SAF/metadata/hazardousEnergy',externalEnergy:'AST/metadata/utilitySupplies',
 durationUnits:'MNT/metadata/maintenanceDurations',activityClasses:'SAF/metadata/activityClasses',decisionQuestions:'SAF/metadata/taskDecisionQuestions'
} as const;
// Linked SAF hazard references let each task's risk scenarios evidence the asset's hazardous energy.
function withSafetyReferences(risks:Obj[],hazards:Map<string,Obj>):Obj[]{
 return risks.map(r=>{const h=hazards.get(str(r.hazardProfileRef))||{};return {...r,safetyReferences:canonicalRiskReferences(h,r),hazardText:[str(h.name),str(h.label),str(h.title),str(h.description)].join(' ')};});
}
// GitHub-controlled lists added for activity determination; an unseeded database falls back to the bundled source.
const bundledReference=(key:string):Obj[]=>{
 if(key==='durationUnits')return (DEFAULT_MODULE_METADATA.MNT.find(l=>l.key==='maintenanceDurations')?.items||[]) as unknown as Obj[];
 if(key==='activityClasses')return (SAF_DEFAULT_LISTS.find(l=>l.key==='activityClasses')?.items||[]) as unknown as Obj[];
 if(key==='decisionQuestions')return (SAF_DEFAULT_LISTS.find(l=>l.key==='taskDecisionQuestions')?.items||[]) as unknown as Obj[];
 return [];
};
export type LiveReferences=Record<keyof typeof alignmentReferencePaths,Obj[]>;
const skillResolutionCache=new WeakMap<Obj[],Map<string,ReturnType<typeof reconcileLiveSkills>>>();
function resolvedSkills(codes:string[],items:Obj[]){let cache=skillResolutionCache.get(items);if(!cache){cache=new Map();skillResolutionCache.set(items,cache);}const key=JSON.stringify([...new Set(codes)].sort());let value=cache.get(key);if(!value){value=reconcileLiveSkills(codes,items);cache.set(key,value);}return value;}
async function liveAlignmentReferences():Promise<LiveReferences>{
 const entries=await Promise.all(Object.entries(alignmentReferencePaths).map(async ([key,path])=>{const doc=await getDoc('module_workspaces/'+path);return [key,(Array.isArray(doc?.data.items)?doc.data.items.filter(isObj):doc?[]:bundledReference(key)).filter(x=>x.active!==false&&x.selectable!==false)];}));
 return Object.fromEntries(entries) as LiveReferences;
}
// Duration units are verified against the live MNT list; the live label is shown (GitHub-editable).
function liveDuration(d:unknown,units:Obj[]){
 if(!validDuration(d))return null;
 const unit=units.find(u=>str(u.code)===d.unitCode);
 return unit?{...d,unit:str(unit.label)||d.unit}:null;
}
// SAF decision trees use the live question wording and only active SAF activity classes.
function liveDecision(tree:unknown,live:LiveReferences,where:string,issues:string[]):Obj|null{
 if(!isObj(tree))return null;
 const questions=new Map(live.decisionQuestions.map(q=>[str(q.code),str(q.label)]));
 const missing=TASK_QUESTIONS.filter(([key])=>!questions.has(key)).map(([key])=>key);
 if(missing.length)issues.push(where+': SAF decision questions inactive or missing ('+missing.join(', ')+')');
 const classes=new Set(live.activityClasses.map(c=>str(c.code)));
 const draft=isObj(tree.draftReview)?tree.draftReview:null;
 for(const code of [str(tree.recommendedClassCode),draft?str(draft.proposedClassCode):'',draft?str(draft.routingClassCode):''])if(code&&!classes.has(code))issues.push(where+': SAF activity class '+code+' inactive or missing');
 const relabel=(rows:unknown)=>Array.isArray(rows)?rows.map(q=>isObj(q)&&questions.get(str(q.key))?{...q,question:questions.get(str(q.key))}:q):rows;
 return {...tree,questions:relabel(tree.questions),...(draft?{draftReview:{...draft,questions:relabel(draft.questions)}}:{})} as Obj;
}
export function alignActivityReferences(a:Obj,live:LiveReferences):Obj{
 const issues:string[]=[];
 const strings=(v:unknown)=>Array.isArray(v)?v.map(str).filter(Boolean):[];
 const has=(items:Obj[],code:string)=>items.some(x=>str(x.code)===code);
 const verify=(field:string,items:Obj[],code:string)=>{if(!code||!has(items,code))issues.push(field+': '+(code||'missing'));};
 const energy=[...live.internalEnergy,...live.externalEnergy];
 const skills=resolvedSkills(strings(a.requiredSkills),live.skills);
 const validatedDisciplines=(v:unknown,where:string)=>{const rows=normalizeDisciplineRequirements(v);const active=rows.filter(r=>has(live.disciplines,r.code));if(active.length!==rows.length||!active.some(r=>r.requirement==='M'))issues.push(where+': missing or inactive mandatory discipline');return active;};
 const disciplineRequirements=validatedDisciplines(a.disciplineRequirements,'activity disciplines');
 const taskRows=(Array.isArray(a.tasks)?a.tasks.filter(isObj):[]).map(t=>{
  const mapped=resolvedSkills(strings(t.requiredSkills),live.skills);
  const technical=resolvedSkills(strings(t.technicalSkillCodes),live.skills),method=resolvedSkills(strings(t.methodSkillCodes),live.skills),specific=resolvedSkills(strings(t.specificMethodSkillCodes),live.skills);
  const unresolvedEnergy=strings(t.energySourceCodes).filter(code=>!has(energy,code));
  if(!mapped.codes.length||mapped.unmapped.length||unresolvedEnergy.length)issues.push('task '+(str(t.code)||str(t.name))+': unresolved references');
  const taskRequirements=validatedDisciplines(t.disciplineRequirements,'task '+(str(t.code)||str(t.name))+' disciplines');
  const where='task '+(str(t.code)||str(t.name));
  const duration=liveDuration(t.durationDetermination,live.durationUnits);if(!duration)issues.push(where+': duration unit or quantity not determined');
  const tree=liveDecision(t.decisionTree,live,where,issues);
  return {...t,durationDetermination:duration||t.durationDetermination||null,durationUnit:duration?.unit||str(t.durationUnit),...(tree?{decisionTree:tree}:{}),disciplineRequirements:taskRequirements,primaryDisciplineCode:primaryDiscipline(taskRequirements,str(t.primaryDisciplineCode)),requiredSkills:mapped.codes,technicalSkillCodes:technical.codes,methodSkillCodes:method.codes,specificMethodSkillCodes:specific.codes,unmappedSkillReferences:[...new Set([...strings(t.unmappedSkillReferences),...mapped.unmapped])],unmappedEnergyReferences:unresolvedEnergy};
 });
 if(!skills.codes.length||skills.unmapped.length)issues.push('skills: missing or unresolved');
 const activityDuration=liveDuration(a.durationDetermination,live.durationUnits);if(!activityDuration)issues.push('duration: unit or quantity not determined');
 issues.push(...strings(a.determinationIssues));
 const activityTree=liveDecision(a.decisionTree,live,'activity',issues);
 verify('risk level',live.riskLevels,str(a.riskLevelCode));
 verify('machine state',live.machineStates,str(a.machineState));verify('activity mode',live.activityModes,str(a.activityModeCode));
 if(str(a.maintenanceCategoryCode)==='MT02'&&isObj(a.frequency))verify('frequency unit',live.frequencyUnits,str(a.frequency.unit));
 const missingEnergy=strings(a.energySourceCodes).filter(code=>!has(energy,code));
 if(missingEnergy.length)issues.push('energy: '+missingEnergy.join(', '));
 const energyAligned=taskRows.filter(t=>{const e=(t as Obj).energyAlignment;return isObj(e)&&e.aligned===true;}).length;
 const determination={...(isObj(a.determination)?a.determination:{}),durationComplete:!!activityDuration&&taskRows.every(t=>validDuration(t.durationDetermination)),tasksEnergyAligned:energyAligned,complete:issues.length===0};
 return {...a,tasks:taskRows as Obj[],...(activityTree?{decisionTree:activityTree}:{}),durationDetermination:activityDuration||a.durationDetermination||null,durationUnit:activityDuration?.unit||str(a.durationUnit),determination,disciplineRequirements,primaryDisciplineCode:primaryDiscipline(disciplineRequirements,str(a.primaryDisciplineCode)),requiredSkills:skills.codes,unmappedSkillReferences:[...new Set([...strings(a.unmappedSkillReferences),...skills.unmapped])],unmappedEnergyReferences:missingEnergy,metadataIssues:issues,referenceReviewRequired:issues.length>0||a.defaultsReviewRequired===true,executionAuthorized:false};
}
export async function readAssetMaintenanceDefaults(classCode:string,version:string,mappingCode:string){
 const pointer=await getDoc(POINTER);
 const release=await getDoc(BASE);
 const pinned=version===V3_VERSION;
 if(!release||(!pinned&&str(pointer?.data.activeVid)!==VID)||!['active','superseded'].includes(str(release.data.status)))return {available:false,version:'',pinned:false,assemblies:[],coverage:null,executionAuthorized:false};
 const assemblies=await verifiedRows('assetClassAssemblies',r=>str(r.assetClassCode)===classCode,MAPPING_PARTS[classCode.split('-')[0]]);
 const coverage=(await verifiedRows('maintenanceCoverage',r=>str(r.assetClassCode)===classCode))[0]??null;
 const assetClass=(await verifiedRows('assetClasses',r=>str(r.code)===classCode))[0];
 const base={energyDefaults:assetClass?assetEnergyDefaults(assetClass):null,available:true,version:V3_VERSION,pinned,assemblies:assemblies.sort((a,b)=>Number(a.sequence??0)-Number(b.sequence??0)),coverage,executionAuthorized:false};
 if(!mappingCode)return base;
 const selected=assemblies.find(a=>str(a.code)===mappingCode);
 if(!selected)throw new HttpError(400,'Choose an assembly mapped to this asset class.');
 const assemblyCode=str(selected.assemblyTypeCode),n=Number(assemblyCode.split('-').pop());
 const indices=ACTIVITY_RANGES.flatMap(([lo,hi],i)=>lo<=n&&n<=hi?[i]:[]);
 const [types,classification,sourceActivities,live]=await Promise.all([
 verifiedRows('assemblyTypes',r=>str(r.code)===assemblyCode),verifiedRows('maintenanceClassification',()=>true),verifiedRows('maintenanceActivities',r=>str(r.assemblyTypeCode)===assemblyCode,indices.length?indices:undefined),liveAlignmentReferences()]);
 if(!types[0])throw new HttpError(409,'The inherited assembly definition is missing.');
 const assembly={...types[0],energyDefaults:assetEnergyDefaults(types[0])};
 const activities=[...sourceActivities,...statutoryActivitiesForAssembly(assembly).filter(a=>!sourceActivities.some(x=>x.code===a.code))];
 const refs=new Set<string>();for(const a of activities){for(const t of Array.isArray(a.tasks)?a.tasks:[])if(isObj(t))for(const r of Array.isArray(t.riskProfileRefs)?t.riskProfileRefs:[])if(typeof r==='string')refs.add(r);}
 const risks=await verifiedRows('riskScenarioProfiles',r=>refs.has(str(r.code)));
 if(risks.length!==refs.size)throw new HttpError(409,'Inherited task risk references are incomplete.');
 const hazardRefs=new Set(risks.map(r=>str(r.hazardProfileRef)));
 const hazards=await verifiedRows('hazardProfiles',r=>hazardRefs.has(str(r.profileCode)));
 const referencedRisks=withSafetyReferences(risks,new Map(hazards.map(h=>[str(h.profileCode),h])));
 return {...base,pmSchemaVersion:ASSET_PM_SCHEMA_VERSION,assembly,classification,activities:[...activities.map(a=>alignActivityReferences(enrichAssetActivity(a,assembly,referencedRisks),live)),...await readActiveFmeaMapping(classCode,mappingCode,assemblyCode)],risks:referencedRisks.map(({hazardText:_h,...r}):Obj=>r),hazards};
}


// Compact activity index for the existing MNT and SAF registers. Read each relevant
// verified part once, even when several equipment assemblies use the same type.
export async function readCandidateActivityIndex(refs:Array<{assemblyId:string;assemblyName:string;reference:Obj}>,includeTaskPreview=false){
 const eligible=refs.filter(r=>str(r.reference.version)===V3_VERSION&&str(r.reference.manifestSha256)===V3_MANIFEST_SHA);
 if(!eligible.length)return [];
 const release=await getDoc(BASE);
 if(!release||!['active','superseded'].includes(str(release.data.status)))throw new HttpError(409,'The inherited V3 catalogue is unavailable.');
 const types=new Set(eligible.map(r=>str(r.reference.assemblyTypeCode)));
 const numbers=[...types].map(c=>Number(c.split('-').pop()));
 const indices=ACTIVITY_RANGES.flatMap(([lo,hi],i)=>numbers.some(n=>lo<=n&&n<=hi)?[i]:[]);
 const [sourceActivities,classification,assemblyTypes,rawRiskProfiles,live,hazardProfiles]=await Promise.all([
  verifiedRows('maintenanceActivities',r=>types.has(str(r.assemblyTypeCode)),indices.length?indices:undefined),
  verifiedRows('maintenanceClassification',()=>true),verifiedRows('assemblyTypes',r=>types.has(str(r.code))),verifiedRows('riskScenarioProfiles',()=>true),liveAlignmentReferences(),verifiedRows('hazardProfiles',()=>true)
 ]);
 const riskProfiles=withSafetyReferences(rawRiskProfiles,new Map(hazardProfiles.map(h=>[str(h.profileCode),h])));
 const assemblyByCode=new Map(assemblyTypes.map(a=>[str(a.code),a]));
 const activities=[...sourceActivities.map(a=>enrichAssetActivity(a,assemblyByCode.get(str(a.assemblyTypeCode))||{},riskProfiles)),...assemblyTypes.flatMap(statutoryActivitiesForAssembly).filter(a=>!sourceActivities.some(x=>x.code===a.code))].map(a=>alignActivityReferences(a,live));
 const labels=new Map<string,string>();
 for(const c of classification){labels.set(str(c.code),str(c.name)||str(c.label)||str(c.code));for(const sub of Array.isArray(c.subcategories)?c.subcategories.filter(isObj):[])labels.set(str(sub.code),str(sub.name)||str(sub.label)||str(sub.code));}
 const overlayCache=new Map<string,Promise<Obj[]>>();
 const overlays=await Promise.all(eligible.map(ref=>{
  const classCode=str(ref.reference.classCode),mappingCode=str(ref.reference.mappingCode),typeCode=str(ref.reference.assemblyTypeCode),key=classCode+'|'+mappingCode+'|'+typeCode;
  let pending=overlayCache.get(key);if(!pending){pending=readActiveFmeaMapping(classCode,mappingCode,typeCode);overlayCache.set(key,pending);}return pending;
 }));
 return eligible.flatMap((ref,i)=>[...activities.filter(a=>str(a.assemblyTypeCode)===str(ref.reference.assemblyTypeCode)),...overlays[i]].map(a=>{
  const tasks=Array.isArray(a.tasks)?a.tasks.filter(isObj):[];
  const risks=new Set(tasks.flatMap(t=>Array.isArray(t.riskProfileRefs)?t.riskProfileRefs.map(str):[]));
  const activityCode=str(a.code),categoryCode=str(a.maintenanceCategoryCode),subcategoryCode=str(a.maintenanceSubcategoryCode);
  return {id:ref.assemblyId+'|'+activityCode,assemblyId:ref.assemblyId,assemblyName:ref.assemblyName,activityCode,name:str(a.name)||str(a.title)||activityCode,categoryCode,subcategoryCode,category:labels.get(categoryCode)||(categoryCode==='MT02'?'Preventive Maintenance':categoryCode),subcategory:labels.get(subcategoryCode)||(subcategoryCode==='MT02.05'?'Statutory & Regulatory Maintenance':subcategoryCode),disciplineCode:primaryDiscipline(normalizeDisciplineRequirements(a.disciplineRequirements),str(a.primaryDisciplineCode)),disciplineRequirements:normalizeDisciplineRequirements(a.disciplineRequirements),skillCodes:[...new Set([...(Array.isArray(a.requiredSkills)?a.requiredSkills.map(str):[]),...(Array.isArray(a.skillCodes)?a.skillCodes.map(str):[]),...tasks.flatMap(t=>[...(Array.isArray(t.requiredSkills)?t.requiredSkills.map(str):[]),...(Array.isArray(t.skillCodes)?t.skillCodes.map(str):[])])].filter(Boolean))],frequency:isObj(a.frequency)?a.frequency:isObj(a.recommendedFrequency)?a.recommendedFrequency:null,frequencyReview:isObj(a.frequencyReview)?a.frequencyReview:null,machineState:str(a.machineState)||str(a.requiredMachineState),pmActivityMode:str(a.pmActivityMode),expectedEndState:str(a.expectedEndState),riskLevelCode:str(a.riskLevelCode),riskLevelBasis:str(a.riskLevelBasis),decisionTree:isObj(a.decisionTree)?a.decisionTree:null,activityModeCode:str(a.activityModeCode),energySourceCodes:Array.isArray(a.energySourceCodes)?a.energySourceCodes.map(str):[],statutoryInspectionCode:str(a.statutoryInspectionCode),legalReference:str(a.legalReference),defaultsReviewRequired:a.defaultsReviewRequired===true,pmSchemaVersion:str(a.pmSchemaVersion),metadataIssues:Array.isArray(a.metadataIssues)?a.metadataIssues.map(str):[],nature:str(a.nature),duration:Number(a.estimatedDurationMinutes)||0,durationUnitCode:isObj(a.durationDetermination)?str(a.durationDetermination.unitCode):'',durationQuantity:isObj(a.durationDetermination)?Number(a.durationDetermination.quantity)||0:0,durationText:durationText(a.durationDetermination,a.estimatedDurationMinutes),durationBasis:isObj(a.durationDetermination)?str(a.durationDetermination.basis):'',energyFamilies:Array.isArray(a.energyFamilies)?a.energyFamilies.map(str):[],determinationComplete:isObj(a.determination)&&a.determination.complete===true,taskCount:tasks.length,...(includeTaskPreview?{taskPreview:tasks.map((t,i)=>({sequence:i+1,name:str(t.name)||str(t.title)||str(t.label)||str(t.action)||str(t.taskName)||str(t.code),durationMinutes:Number(t.estimatedDurationMinutes)||0}))}:{}),riskCount:risks.size+tasks.reduce((n,t)=>n+(Array.isArray(t.risks)?t.risks.length:0),0),executionAuthorized:false as const};
 }));
}
export async function readCandidateActivityDetail(reference:Obj,activityCode:string){
 if(str(reference.version)!==V3_VERSION||str(reference.manifestSha256)!==V3_MANIFEST_SHA)throw new HttpError(409,'Unsupported inherited catalogue reference.');
 const d=await readAssetMaintenanceDefaults(str(reference.classCode),str(reference.version),str(reference.mappingCode));
 if(!d.available||!('activities' in d)||!d.activities)throw new HttpError(409,'Inherited activities unavailable.');
 const activity=d.activities.find(a=>str(a.code)===activityCode)||await readPublishedFmeaActivity(str(reference.classCode),str(reference.mappingCode),activityCode);
 if(!activity)throw new HttpError(404,'Activity is not defined for this assembly.');
 const refs=new Set((Array.isArray(activity.tasks)?activity.tasks.filter(isObj):[]).flatMap(t=>Array.isArray(t.riskProfileRefs)?t.riskProfileRefs.map(str):[]));
 const risks=(d.risks||[]).filter(r=>refs.has(str(r.code)));
 const hazards=(d.hazards||[]).filter(h=>risks.some(r=>r.hazardProfileRef===h.profileCode));
 return {activity,risks,hazards,version:V3_VERSION,executionAuthorized:false};
}

/** Defaults from immutable registered assembly types; never a complete physical energy register. */
export async function registeredAssemblyEnergyDefaults(refs:Obj[]){
 const types=new Set(refs.filter(r=>r.version===V3_VERSION&&r.manifestSha256===V3_MANIFEST_SHA).map(r=>str(r.assemblyTypeCode)).filter(Boolean));
 if(!types.size)return [];
 const classes=new Set(refs.filter(r=>r.version===V3_VERSION&&r.manifestSha256===V3_MANIFEST_SHA).map(r=>str(r.classCode)).filter(Boolean));
 const [rows,assetClasses]=await Promise.all([verifiedRows('assemblyTypes',r=>types.has(str(r.code))),verifiedRows('assetClasses',r=>classes.has(str(r.code)))]);
 return [...new Set([...rows,...assetClasses].flatMap(r=>assetEnergyDefaults(r).energySourceCodes))];
}

const PM_ALIGNMENT_SECTIONS=new Set(['assetClasses','assemblyTypes','assetClassAssemblies','maintenanceActivities','riskScenarioProfiles']);
const alignmentRevision=()=>ASSET_PM_SCHEMA_VERSION+'-'+(process.env.MEMS_DEPLOY_SHA||'local');
const pmAlignmentPath=()=>BASE+'/pm_alignment_versions/'+alignmentRevision();
let alignmentContext:Promise<{types:Map<string,Obj>;risks:Obj[];hazards:Map<string,Obj>;live:LiveReferences}>|undefined;
function pmAlignmentContext(){
 if(!alignmentContext)alignmentContext=Promise.all([verifiedRows('assemblyTypes',()=>true),verifiedRows('riskScenarioProfiles',()=>true),verifiedRows('hazardProfiles',()=>true),liveAlignmentReferences()]).then(([types,risks,hazards,live])=>{const byProfile=new Map(hazards.map(h=>[str(h.profileCode),h]));return {types:new Map(types.map(t=>[str(t.code),t])),risks:withSafetyReferences(risks,byProfile),hazards:byProfile,live};}).catch(e=>{alignmentContext=undefined;throw e;});
 return alignmentContext;
}
function verifiedProjection(data:Obj|undefined){
 if(!data||hash(str(data.json))!==data.sha256)return false;
 if(data.encoding!=='gzip-base64')return !data.contentSha256||data.contentSha256===data.sha256;
 try{return hash(gunzipSync(Buffer.from(str(data.json),'base64'),{maxOutputLength:16000000}).toString('utf8'))===data.contentSha256;}catch{return false;}
}
// Acceptance is distinct from a successful transport/database write. Recompute the
// reachable path and check each question; AC20 routing-only is never counted.
export function taskProposalComplete(t:Obj){
 const tree=isObj(t.decisionTree)?t.decisionTree:{},d=isObj(tree.draftReview)?tree.draftReview:{};
 const answer=isObj(d.proposedAnswers)?d.proposedAnswers:{};
 const path=taskDecisionPath(answer as Record<string,string>);
 const qs=Array.isArray(d.questions)?d.questions.filter(isObj):[];
 const reached=new Set(path.path.map(([key])=>key));
 return !!path.decision.code&&path.decision.code===d.proposedClassCode&&path.next===null&&qs.length===TASK_QUESTIONS.length&&TASK_QUESTIONS.every(([key])=>{
  const q=qs.find(x=>x.key===key);
  return !!q&&(reached.has(key)?q.proposedAnswer===path.answers[key]&&['yes','no'].includes(str(q.proposedAnswer))&&!!str(q.basis):q.status==='not_applicable_to_branch'&&q.proposedAnswer===null);
 });
}
export function taskRelevantSkillComplete(t:Obj){
 const technical=Array.isArray(t.technicalSkillCodes)?t.technicalSkillCodes.filter(x=>typeof x==='string'&&x.length):[];
 const method=Array.isArray(t.specificMethodSkillCodes)?t.specificMethodSkillCodes.filter(x=>typeof x==='string'&&x.length):[];
 const skills=Array.isArray(t.requiredSkills)?t.requiredSkills:[];
 const tree=isObj(t.decisionTree)?t.decisionTree:{},d=isObj(tree.draftReview)?tree.draftReview:{};
 // Physical/energy-related work must carry technical competency, not just documentation or generic safety skills.
 return skills.length>0&&(technical.length>0||(['non_contact','normal_interface'].includes(str(d.method))&&method.length>0));
}
/** Asset energy is determined and the task's SAF answers reflect it (moving/other exposure for isolated work). */
export function taskEnergyAligned(t:Obj){return isObj(t.energyAlignment)&&t.energyAlignment.aligned===true;}
export function catalogueAcceptance(totals:Record<string,number>,transportVerified:boolean){
 const tasks=totals.tasksReviewed||0,activities=totals.activitiesReviewed||0;
 const pathComplete=totals.tasksWithCompleteProposedPath||0,skills=totals.tasksWithRelevantSkills||0,activitySkills=totals.activitiesWithRelevantSkills||0;
 const durations=totals.activitiesWithDuration||0,taskDurations=totals.tasksWithDuration||0,energy=totals.activitiesWithAssetEnergy||0,aligned=totals.tasksEnergyAligned||0;
 return {accepted:transportVerified&&tasks>0&&activities===COUNTS.maintenanceActivities&&pathComplete===tasks&&skills===tasks&&activitySkills===activities&&durations===activities&&taskDurations===tasks&&energy===activities&&aligned===tasks,tasks,activities,pathComplete,skills,activitySkills,durations,taskDurations,energy,aligned,missingPaths:Math.max(0,tasks-pathComplete),missingTaskSkills:Math.max(0,tasks-skills),missingActivitySkills:Math.max(0,activities-activitySkills),missingDurations:Math.max(0,activities-durations)+Math.max(0,tasks-taskDurations),missingAssetEnergy:Math.max(0,activities-energy),tasksNotEnergyAligned:Math.max(0,tasks-aligned),estimatedDurations:totals.activitiesDurationEstimated||0,executionAuthorized:false};
}
async function pmAlignmentGapPart(index:number){
 const {m}=await storedManifest(),p=m.parts.find(x=>x.section==='maintenanceActivities'&&x.index===index);
 if(!p||!Number.isSafeInteger(index))throw new HttpError(400,'Choose a valid maintenance activity part.');
 const source=await getDoc(BASE+'/parts/'+partId(p)),rows=verifyV3Part(p,str(source?.data.json));
 const ctx=await pmAlignmentContext();
 const items=rows.flatMap(row=>{
  const a=alignActivityReferences(enrichAssetActivity(row,ctx.types.get(str(row.assemblyTypeCode))||{},ctx.risks),ctx.live);
  const tasks=Array.isArray(a.tasks)?a.tasks.filter(isObj):[];
  const gaps=tasks.flatMap((t,i)=>{
   const pathComplete=taskProposalComplete(t),skillComplete=taskRelevantSkillComplete(t),energyAligned=taskEnergyAligned(t),durationComplete=validDuration(t.durationDetermination);
   if(pathComplete&&skillComplete&&energyAligned&&durationComplete)return [];
   const tree=isObj(t.decisionTree)?t.decisionTree:{},draft=isObj(tree.draftReview)?tree.draftReview:{};
   return [{index:i,code:str(t.code)||str(t.id),name:str(t.name)||str(t.action)||str(t.label)||str(t.taskName)||str(t.title),instructions:str(t.instructions)||str(t.description)||str(t.method)||str(t.action)||str(t.taskDescription),method:str(draft.method),pathComplete,skillComplete,energyAligned,durationComplete,duration:t.durationDetermination||null,energyFamilies:t.energyFamilies||[],energyBasis:isObj(t.energyAlignment)?str(t.energyAlignment.basis):'',proposedClassCode:str(draft.proposedClassCode),skillCodes:t.requiredSkills||[],technicalSkillCodes:t.technicalSkillCodes||[],questions:draft.questions||[],riskProfileRefs:t.riskProfileRefs||[]}];
  });
  const skillComplete=Array.isArray(a.requiredSkills)&&a.requiredSkills.length>0&&tasks.length>0&&tasks.every(taskRelevantSkillComplete);
  const metadataIssues=Array.isArray(a.metadataIssues)?a.metadataIssues.map(str):[];
  return gaps.length||!skillComplete||metadataIssues.length?[{code:str(a.code),name:str(a.name)||str(a.label)||str(a.activityName),assemblyTypeCode:str(a.assemblyTypeCode),skillComplete,duration:a.durationDetermination||null,energyFamilies:a.energyFamilies||[],metadataIssues,gaps}]:[];
 });
 return {index,items,executionAuthorized:false};
}
async function materializePmAlignmentPart(p:Part){
 const path=pmAlignmentPath()+'/parts/'+partId(p),old=await getDoc(path);
 if(old?.data.schemaVersion===ASSET_PM_SCHEMA_VERSION&&old.data.sourceSha256===p.sha256&&verifiedProjection(old.data))return {section:p.section,index:p.index,stats:old.data.stats,reused:true};
 const source=await getDoc(BASE+'/parts/'+partId(p)),rows=verifyV3Part(p,str(source?.data.json));
 const ctx=await pmAlignmentContext();
 const stats:Record<string,number>={};
 const add=(key:string,count=1)=>{stats[key]=(stats[key]||0)+count;};
 const projection:Obj[]=rows.flatMap<Obj>(row=>{
  if(p.section==='assetClasses'||p.section==='assemblyTypes'){
   const energy=assetEnergyDefaults(row);add(p.section==='assetClasses'?'assetClassesReviewed':'assemblyTypesReviewed');if(energy.energySourceCodes.length)add('equipmentTypesWithEnergyCandidates');else add('equipmentTypesWithoutEnergyCandidates');if(energy.unmappedEnergyReferences.length)add('unmappedEnergyReferences',energy.unmappedEnergyReferences.length);
   const statutory=p.section==='assemblyTypes'?statutoryActivitiesForAssembly(row):[];
   add('statutoryCandidates',statutory.length);add('statutoryTasksNeedingReview',statutory.reduce((n,a)=>n+(Array.isArray(a.tasks)?a.tasks.length:0),0));
   return [{code:row.code,energyDefaults:energy,statutoryActivities:statutory.map(a=>({code:a.code,statutoryInspectionCode:a.statutoryInspectionCode,maintenanceSubcategoryCode:a.maintenanceSubcategoryCode,legalApplicabilityRequired:true}))}];
  }
  if(p.section==='assetClassAssemblies'){
   add('assetAssemblyMappingsReviewed');const type=ctx.types.get(str(row.assemblyTypeCode));if(!type)add('missingAssemblyTypeReferences');
   return [{code:row.code,assetClassCode:row.assetClassCode,assemblyTypeCode:row.assemblyTypeCode,energySourceCodes:type?assetEnergyDefaults(type).energySourceCodes:[],executionAuthorized:false}];
  }
  if(p.section==='riskScenarioProfiles'){
   const safety=canonicalRiskReferences(ctx.hazards.get(str(row.hazardProfileRef))||{},row);
   add('riskProfilesReviewed');if(safety.unmappedReferences.length)add('riskProfilesWithUnmappedReferences');
   return [{code:row.code,safetyReferences:safety}];
  }
  const preventive=str(row.maintenanceCategoryCode)==='MT02';
  const a=alignActivityReferences(enrichAssetActivity(row,ctx.types.get(str(row.assemblyTypeCode))||{},ctx.risks),ctx.live),tree=isObj(a.decisionTree)?a.decisionTree:{},tasks=Array.isArray(a.tasks)?a.tasks.filter(isObj):[];
  add('activitiesReviewed');if(Array.isArray(a.metadataIssues)&&a.metadataIssues.length)add('activitiesWithReferenceIssues');if(preventive)add('pmActivitiesReviewed');if(!str(a.primaryDisciplineCode))add('missingDiscipline');if(!Array.isArray(a.requiredSkills)||!a.requiredSkills.length)add('missingSkills');
  if(preventive){if(!isObj(a.frequency))add('frequencyNeedsConfirmation');if(isObj(a.frequency)&&Number(a.frequency.cycleLength)>0&&str(a.frequency.unit))add('pmWithRecurrenceProposal');if(isObj(a.frequency)&&a.frequency.planningOnly===true)add('pmPlanningCadenceOnly');if(isObj(a.frequencyReview))add('pmStatutoryFollowUpCadence');if(isObj(a.frequency)||isObj(a.frequencyReview))add('pmWithFrequencyOrFollowUp');}if(!str(a.machineState))add('machineStateNeedsConfirmation');if(!str(a.pmActivityMode))add('activityModeNeedsConfirmation');if(a.riskLevelCode==='RIS-006')add('riskNeedsConfirmation');
  if(!str(tree.recommendedClassCode))add('activityDecisionNeedsConfirmation');if(isObj(tree.draftReview)&&str(tree.draftReview.proposedClassCode))add('activitiesWithProposedDecision');
  add('activitiesWithResolvedSkills',Array.isArray(a.requiredSkills)&&a.requiredSkills.length>0?1:0);add('tasksWithTechnicalSkills',tasks.filter(t=>Array.isArray(t.technicalSkillCodes)&&t.technicalSkillCodes.length>0).length);add('tasksWithMethodSkills',tasks.filter(t=>Array.isArray(t.methodSkillCodes)&&t.methodSkillCodes.length>0).length);add('tasksWithMethodOnlySkills',tasks.filter(t=>Array.isArray(t.methodSkillCodes)&&t.methodSkillCodes.length>0&&(!Array.isArray(t.technicalSkillCodes)||!t.technicalSkillCodes.length)).length);add('tasksWithCompleteProposedPath',tasks.filter(taskProposalComplete).length);add('tasksWithRelevantSkills',tasks.filter(taskRelevantSkillComplete).length);add('activitiesWithRelevantSkills',Array.isArray(a.requiredSkills)&&a.requiredSkills.length>0&&tasks.length>0&&tasks.every(taskRelevantSkillComplete)?1:0);add('tasksReviewed',tasks.length);add('tasksWithResolvedSkills',tasks.filter(t=>Array.isArray(t.requiredSkills)&&t.requiredSkills.length>0).length);add('tasksWithProposedDecision',tasks.filter(t=>isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)&&!!str(t.decisionTree.draftReview.proposedClassCode)).length);add('tasksDecisionNeedsConfirmation',tasks.filter(t=>!isObj(t.decisionTree)||!str(t.decisionTree.recommendedClassCode)).length);add('tasksWithCatalogueDisposition',tasks.filter(t=>isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)&&!!str(t.decisionTree.draftReview.routingClassCode)).length);add('activitiesWithDuration',validDuration(a.durationDetermination)?1:0);add('activitiesDurationEstimated',isObj(a.durationDetermination)&&a.durationDetermination.reviewRequired===true?1:0);add('tasksWithDuration',tasks.filter(t=>validDuration(t.durationDetermination)).length);add('activitiesWithAssetEnergy',isObj(a.determination)&&isObj(a.determination.energy)&&a.determination.energy.determined===true?1:0);add('tasksEnergyAligned',tasks.filter(taskEnergyAligned).length);add('tasksWithIsolationEnergy',tasks.filter(t=>Array.isArray(t.isolationEnergySourceCodes)&&t.isolationEnergySourceCodes.length>0).length);add('activitiesWithCompleteDetermination',isObj(a.determination)&&a.determination.complete===true?1:0);add('tasksWithIncompleteSafPath',tasks.filter(t=>!isObj(t.decisionTree)||!isObj(t.decisionTree.draftReview)||!str(t.decisionTree.draftReview.proposedClassCode)).length);
  return [{code:a.code,assemblyTypeCode:a.assemblyTypeCode,maintenanceCategoryCode:a.maintenanceCategoryCode,maintenanceSubcategoryCode:a.maintenanceSubcategoryCode,expectedEndState:a.expectedEndState||'',estimatedDurationMinutes:a.estimatedDurationMinutes||0,durationDetermination:a.durationDetermination||null,energyFamilies:a.energyFamilies||[],determinationComplete:isObj(a.determination)&&a.determination.complete===true,primaryDisciplineCode:a.primaryDisciplineCode,disciplineRequirements:a.disciplineRequirements||[],requiredSkills:a.requiredSkills,unmappedSkillReferences:a.unmappedSkillReferences||[],metadataIssues:a.metadataIssues||[],frequency:a.frequency,frequencyReview:a.frequencyReview,machineState:a.machineState,activityModeCode:a.activityModeCode,pmActivityMode:a.pmActivityMode,riskLevelCode:a.riskLevelCode,riskLevelBasis:a.riskLevelBasis,energySourceCodes:a.energySourceCodes,decisionAnswers:tree.answers||{},decisionDraft:isObj(tree.draftReview)?tree.draftReview.proposedAnswers||{}:{},decisionClassCode:str(tree.recommendedClassCode),proposedClassCode:isObj(tree.draftReview)?str(tree.draftReview.proposedClassCode):'',decisionConclusion:isObj(tree.draftReview)?str(tree.draftReview.proposedConclusion):'',routingClassCode:isObj(tree.draftReview)?str(tree.draftReview.routingClassCode):'',taskDecisions:tasks.map(t=>({code:str(t.code)||str(t.id),durationDetermination:t.durationDetermination||null,energyFamilies:t.energyFamilies||[],isolationEnergyCount:Array.isArray(t.isolationEnergySourceCodes)?t.isolationEnergySourceCodes.length:0,energyAligned:taskEnergyAligned(t),disciplineRequirements:t.disciplineRequirements||[],requiredSkills:t.requiredSkills||[],technicalSkillCodes:t.technicalSkillCodes||[],methodSkillCodes:t.methodSkillCodes||[],specificMethodSkillCodes:t.specificMethodSkillCodes||[],componentInspectionFocus:str(t.componentInspectionFocus),componentCompetencyBasis:str(t.componentCompetencyBasis),proposedWorkMethod:isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)?str(t.decisionTree.draftReview.scenario):'',energySourceCodes:t.energySourceCodes||[],answers:isObj(t.decisionTree)?t.decisionTree.answers||{}:{},decisionDraft:isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)?t.decisionTree.draftReview.proposedAnswers||{}:{},proposedClassCode:isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)?str(t.decisionTree.draftReview.proposedClassCode):'',routingClassCode:isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)?str(t.decisionTree.draftReview.routingClassCode):'',additionalClassCodes:isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)&&Array.isArray(t.decisionTree.draftReview.additionalClassCodes)?t.decisionTree.draftReview.additionalClassCodes:[],method:isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)?str(t.decisionTree.draftReview.method):'',questionStates:isObj(t.decisionTree)&&isObj(t.decisionTree.draftReview)&&Array.isArray(t.decisionTree.draftReview.questions)?Object.fromEntries(t.decisionTree.draftReview.questions.filter(isObj).map(q=>[str(q.key),q.status==='not_applicable_to_branch'?'na':q.proposedAnswer??null])):{},suggestedAnswers:isObj(t.decisionTree)&&isObj(t.decisionTree.suggestions)?Object.fromEntries(Object.entries(t.decisionTree.suggestions).map(([k,v])=>[k,isObj(v)?str(v.answer):''])):{}})),executionAuthorized:false}];
 });
 const rawJson=canonical(projection),compressed=Buffer.byteLength(rawJson,'utf8')>650000;
 const json=compressed?gzipSync(rawJson).toString('base64'):rawJson;
 if(Buffer.byteLength(json,'utf8')>650000)throw new HttpError(413,'Alignment projection exceeds safe document size: '+partId(p));
 const data={schemaVersion:ASSET_PM_SCHEMA_VERSION,sourceSha256:p.sha256,baseManifestSha256:V3_MANIFEST_SHA,section:p.section,index:p.index,json,encoding:compressed?'gzip-base64':'json',contentSha256:hash(rawJson),sha256:hash(json),stats,createdAt:nowIso(),executionAuthorized:false};
 if(!await writeDoc(path,data,old?{updateTime:old.updateTime}:{exists:false})){const current=await getDoc(path);if(current?.data.sourceSha256!==p.sha256||current.data.sha256!==data.sha256||!verifiedProjection(current.data))throw new HttpError(409,'Alignment part changed; retry '+partId(p));}
 return {section:p.section,index:p.index,stats,reused:false};
}

async function pmAlignmentStatus(){
 const {m}=await storedManifest(),expected=m.parts.filter(p=>PM_ALIGNMENT_SECTIONS.has(p.section));
 // Fetch by exact expected document IDs, avoiding unbounded collection payloads.
 const parts:{section:string;index:number;verified:boolean;stats:unknown}[]=[];
 for(let i=0;i<expected.length;i+=8){
  const batch=await Promise.all(expected.slice(i,i+8).map(async p=>{
   const doc=await getDoc(pmAlignmentPath()+'/parts/'+partId(p)),data=doc?.data;
   const verified=!!data&&data.sourceSha256===p.sha256&&data.schemaVersion===ASSET_PM_SCHEMA_VERSION&&verifiedProjection(data);
   return {section:p.section,index:p.index,verified,stats:verified?data.stats:null};
  }));parts.push(...batch);
 }
 const totals:Record<string,number>={};for(const p of parts)if(p.verified&&isObj(p.stats))for(const [key,value] of Object.entries(p.stats))totals[key]=(totals[key]||0)+Number(value||0);
 const verifiedParts=parts.filter(p=>p.verified).length;
 const complete=verifiedParts===parts.length&&parts.length>0&&totals.assetClassesReviewed===COUNTS.assetClasses&&totals.assemblyTypesReviewed===COUNTS.assemblyTypes&&totals.assetAssemblyMappingsReviewed===COUNTS.assetClassAssemblies&&totals.activitiesReviewed===COUNTS.maintenanceActivities&&totals.riskProfilesReviewed===COUNTS.riskScenarioProfiles&&totals.tasksReviewed>0&&totals.tasksWithCatalogueDisposition===totals.tasksReviewed&&totals.pmWithFrequencyOrFollowUp===totals.pmActivitiesReviewed&&totals.tasksWithResolvedSkills===totals.tasksReviewed&&totals.activitiesWithResolvedSkills===totals.activitiesReviewed;
 return {schemaVersion:ASSET_PM_SCHEMA_VERSION,alignmentRevision:alignmentRevision(),baseVersion:V3_VERSION,baseManifestSha256:V3_MANIFEST_SHA,parts,verifiedParts,totalParts:parts.length,totals,complete,acceptance:catalogueAcceptance(totals,complete),executionAuthorized:false};
}
// Completed parts of the same revision can be reused after a transient database error.
export function assetSyncFailureKind(e:unknown){
 if(!(e instanceof HttpError))return 'unexpected';
 if(e.status===409)return 'write_conflict';
 if(e.status===413)return 'projection_size';
 if(e.status!==503)return 'non_retryable';
 if(/quota|usage limit/i.test(e.message))return 'database_quota';
 if(/credentials|refused access|service account/i.test(e.message))return 'database_access';
 if(/network error/i.test(e.message))return 'database_network';
 if(/temporarily unavailable/i.test(e.message))return 'database_unavailable';
 return 'dependency_unavailable';
}
function retryableSync(e:unknown){return ['write_conflict','database_network','database_unavailable','dependency_unavailable'].includes(assetSyncFailureKind(e));}
async function retryAssetPart(p:Part){
 for(let attempt=0;;attempt++){
  try{return await materializePmAlignmentPart(p);}
  catch(e){if(attempt>=2||!retryableSync(e))throw e;await new Promise(r=>setTimeout(r,1000*2**attempt));}
 }
}
let runningAlignment:Promise<unknown>|undefined;
let lastAlignmentAttempt=0;
export function syncAllAssetMetadata(){
 if(runningAlignment)return runningAlignment;
 runningAlignment=(async()=>{
  gate();lastAlignmentAttempt=Date.now();const release=await getDoc(BASE);
  if(!release||!['active','superseded'].includes(str(release.data.status)))return {status:'source_unavailable',verified:false};
  const path=pmAlignmentPath(),previous=await getDoc(path);
  if(previous?.data.status==='verified'&&previous.data.verified===true)return previous.data;
  let stage='start',failedPart='';
  try{
   if(!await writeDoc(path,{status:'running',alignmentRevision:alignmentRevision(),updatedAt:nowIso(),executionAuthorized:false},previous?{updateTime:previous.updateTime}:{exists:false}))throw new HttpError(409,'Asset alignment report changed; retry.');
   stage='manifest';
   const {m}=await storedManifest(),expected=m.parts.filter(p=>PM_ALIGNMENT_SECTIONS.has(p.section));
   stage='materialize';
   for(let i=0;i<expected.length;i+=4){
    const batch=expected.slice(i,i+4),results=await Promise.allSettled(batch.map(retryAssetPart));
    const bad=results.findIndex(v=>v.status==='rejected');
    if(bad>=0){failedPart=partId(batch[bad]);throw (results[bad] as PromiseRejectedResult).reason;}
   }
   stage='readback';
   const status=await pmAlignmentStatus(),current=await getDoc(path);
   stage='publish';
   if(!await writeDoc(path,{status:status.complete?'verified':'incomplete',alignmentRevision:alignmentRevision(),verified:status.complete,verifiedParts:status.verifiedParts,totalParts:status.totalParts,totals:status.totals,acceptance:status.acceptance,baseManifestSha256:V3_MANIFEST_SHA,updatedAt:nowIso(),executionAuthorized:false},current?{updateTime:current.updateTime}:{exists:false}))throw new HttpError(409,'Asset alignment report changed; retry.');
   return status;
  }catch(e){
   const current=await getDoc(path);
   if(current?.data.status!=='verified')await writeDoc(path,{status:'failed',alignmentRevision:alignmentRevision(),verified:false,failureCode:e instanceof HttpError?e.status:500,failureKind:assetSyncFailureKind(e),failureStage:stage,failedPart,retryable:retryableSync(e),failureReason:e instanceof HttpError&&e.message.startsWith('Alignment projection exceeds safe document size:')?e.message:'Catalogue synchronization failed; inspect server diagnostics.',updatedAt:nowIso(),executionAuthorized:false},current?{updateTime:current.updateTime}:{exists:false});
   throw e;
  }
 })().finally(()=>{lastAlignmentAttempt=Date.now();runningAlignment=undefined;});
 return runningAlignment;
}
export async function assetMetadataSyncHealth(wait=false){
 // Only isolated development can resume an interrupted seed. Cooldown and single-flight avoid a retry storm.
 if(wait&&!runningAlignment&&process.env.MEMS_ENVIRONMENT==='development'&&process.env.MEMS_FIREBASE_PROJECT_ID&&process.env.MEMS_FIREBASE_PROJECT_ID!=='mems2026'&&process.env.MEMS_ALLOW_LIVE_DATA!=='I_ACKNOWLEDGE_THE_RISK'&&Date.now()-lastAlignmentAttempt>=15000){
  const report=await getDoc(pmAlignmentPath());
  const d=report?.data;
  if(!d||d.status==='running'&&Date.now()-Date.parse(str(d.updatedAt))>=60000||d.status==='failed'&&(d.retryable===true||d.retryable===undefined&&[409,503].includes(Number(d.failureCode)))){
   void syncAllAssetMetadata().catch(e=>console.error('Asset metadata automatic recovery failed',e));
  }
 }
 if(wait&&runningAlignment){let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([runningAlignment.catch(()=>undefined),new Promise<void>(resolve=>{timer=setTimeout(resolve,20000);})]);}finally{if(timer)clearTimeout(timer);}}
 const release=await getDoc(BASE);
 if(!release||!['active','superseded'].includes(str(release.data.status)))return {status:'source_unavailable',verified:false,executionAuthorized:false};
 const report=await getDoc(pmAlignmentPath());
 return report?.data||{status:'pending',verified:false,executionAuthorized:false};
}
