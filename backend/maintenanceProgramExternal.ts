import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {getDoc,listDocs,commitChecked,nowIso,HttpError} from './core';
import {staff} from './guards';
import {audit} from './audit';
import {MAINTENANCE_PROGRAM_V2} from './maintenanceProgramV2';
import {loadSafetyHazardMaster} from './safHazardMaster';
import {hazardControlProfile,MITIGATION_MEASURE_MASTER,INJURY_NATURE_MASTER} from './safHazardControlLibrary';
import {testModeEnvironmentAllowed} from './testModeCore';

type Row=Record<string,any>;
const ROOT='module_workspaces/MNT/metadata/maintenanceProgramV2';
export const EXTERNAL_VERSION='2026.12.10-draft.1';
export const EXTERNAL_SHA256='4c70ad4ae043fd5170db1bc318ab628f4c64341e5d7ca975a7ed125e64e3db9e';
const path=ROOT+'/external_releases/'+EXTERNAL_VERSION;
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
const ids=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const arr=(v:unknown):Row[]=>Array.isArray(v)?v:[];
const nonempty=(v:unknown)=>typeof v==='string'&&v.trim().length>0;
const fail=(s:string):never=>{throw new HttpError(400,s);};
const natures=['CHECK','DO','CHECK_AND_DO'];
const expected=MAINTENANCE_PROGRAM_V2.flatMap(g=>g.subcategories.map(s=>({category:g.code,code:s.code,name:s.name})));
// Counts are derived from the submitted manifest and independently checked against
// the pinned release totals and every stored receipt at completion.
function headerCheck(h:Row){
 if(h.schemaVersion!=='2.0.0'||h.catalogueVersion!==EXTERNAL_VERSION||h.publicationStatus!=='DRAFT_REVIEW')fail('Choose the approved V2 draft JSON release.');
 if(arr(h.maintenanceTypes).length!==3||new Set(arr(h.maintenanceTypes).map(g=>g.code)).size!==3||arr(h.activityTypes).length!==15)fail('Invalid category or activity type master.');
 const types=arr(h.activityTypes);if(types.some(t=>!ids(t.id)||!nonempty(t.name))||new Set(types.map(t=>t.id)).size!==15)fail('Invalid activity types.');
 const subs:Row[]=arr(h.maintenanceTypes).flatMap(g=>arr(g.subcategories).map(s=>({...s,category:g.code})));
 if(subs.length!==19||new Set(subs.map(s=>s.code)).size!==19||expected.some(e=>!subs.some(s=>s.code===e.code&&s.category===e.category&&s.name===e.name)))fail('Invalid maintenance hierarchy.');
 const totals={activities:0,tasks:0,steps:0};
 for(const s of subs){const st=s.statistics;if(!st||['activities','tasks','steps'].some(k=>!Number.isInteger(st[k])||st[k]<1)||natures.some(n=>!Number.isInteger(st.tasksByNature?.[n])||st.tasksByNature[n]<1))fail('Missing coverage '+s.code);
  totals.activities+=st.activities;totals.tasks+=st.tasks;totals.steps+=st.steps;
  if(Object.values(st.tasksByNature).reduce<number>((a,b)=>a+Number(b),0)!==st.tasks)fail('Invalid nature totals '+s.code);
  if('activities' in s)fail('Header must not include activity payloads.');
 }
 if(totals.activities!==941||totals.tasks!==1019||totals.steps!==7258)fail('Expected the approved 941-activity, 1,019-task, 7,258-step release.');
 if(Buffer.byteLength(JSON.stringify(h))>150000)fail('Header too large.');
 return subs;
}
type SafetyIndex=Map<string,{mitigations:Set<string>;injuries:Set<string>}>;
function buildIndex(hazards:Row[],controls:Set<string>,injuries:Set<string>):SafetyIndex{
 return new Map(hazards.filter(h=>h.active!==false&&h.selectable!==false).map(h=>{
   const p=hazardControlProfile(h);
   return [String(h.code),{mitigations:new Set(p.layers.flatMap(l=>l.measures.filter(m=>!m.guidance&&controls.has(m.code)).map(m=>m.code))),injuries:new Set(p.injuries.filter(i=>injuries.has(i.code)).map(i=>i.code))}];
 }));
}
async function safetyIndex():Promise<SafetyIndex>{
 const [master,md,id]=await Promise.all([loadSafetyHazardMaster(),getDoc('module_workspaces/SAF/metadata/hazardMitigations'),getDoc('module_workspaces/SAF/metadata/injuryNatures')]);
 const effective=(defaults:Row[],doc:Awaited<ReturnType<typeof getDoc>>)=>{
   const m=new Map(defaults.map(x=>[x.code,x]));for(const x of arr(doc?.data.items))m.set(x.code,x);
   return new Set([...m.values()].filter(x=>x.active!==false&&x.selectable!==false).map(x=>String(x.code)));
 };
 const controls=effective(MITIGATION_MEASURE_MASTER,md),injuries=effective(INJURY_NATURE_MASTER,id);
 return buildIndex(master.hazards,controls,injuries);
}
export function validateExternalActivity(a:Row,code:string,types:Map<string,string>,safety:SafetyIndex){
 if(!ids(a.id)||a.maintenanceSubcategoryCode!==code||a.maintenanceCategoryCode!==code.slice(0,4)||a.status!=='DRAFT_REVIEW'||!nonempty(a.name)||types.get(a.activityTypeId)!==a.activityType||!natures.includes(a.nature)||!arr(a.tasks).length)fail('Invalid activity '+String(a.id));
 const seen=new Set<string>(),taskIds:string[]=[],stepIds:string[]=[],byNature:Record<string,number>={CHECK:0,DO:0,CHECK_AND_DO:0};let steps=0;
 const unique=(id:string)=>{if(!ids(id)||seen.has(id))fail('Duplicate/invalid identifier '+id);seen.add(id);};unique(a.id);
 for(const t of arr(a.tasks)){
  unique(t.id);taskIds.push(t.id);
  if(t.activityId!==a.id||t.maintenanceSubcategoryCode!==code||t.maintenanceCategoryCode!==code.slice(0,4)||!natures.includes(t.nature)||!nonempty(t.name)||!nonempty(t.objective)||!nonempty(t.expectedEndState)||!arr(t.acceptanceCriteria).length||!arr(t.disciplines).length)fail('Incomplete task '+t.id);
  if(t.safety?.status!=='CANDIDATE_ONLY'||t.safety.executionAuthorized!==false||t.safety.siteRiskReviewRequired!==true||t.safety.additionalHazardReviewRequired!==true||t.governance?.status!=='DRAFT_REVIEW'||t.governance.executionAuthorized!==false||t.governance.siteApprovalRequired!==true||t.governance.noPlannerDurationOverride!==true||t.executionRequirements?.duration?.plannerEditable!==false)fail('Task must remain a non-executable draft '+t.id);
  const pairs=new Set<string>();
  const validateHazard=(h:Row,step:boolean)=>{
   const p=safety.get(h.hazardCode);if(!p||!arr(h.mitigations).length)fail('Missing/disabled SAF hazard or controls '+h.hazardCode+' for '+t.id);
   if(arr(h.candidateInjuryCodes).some(i=>!p!.injuries.has(String(i))))fail('Invalid SAF injury reference '+h.hazardCode);
   for(const c of arr(h.mitigations)){
    if(!p!.mitigations.has(c.mitigationCode)||c.hierarchyCode!==String(c.mitigationCode).split('-')[2]||!nonempty(c.activitySpecificInstruction)||typeof c.criticalControl!=='boolean'||(c.criticalControl&&(c.verificationRequired!==true||c.mandatoryWhenApplicable!==true)))fail('Invalid or disabled SAF mitigation '+c.mitigationCode+' for '+h.hazardCode);
    const key=h.hazardCode+'|'+c.mitigationCode;
    if(step&&!pairs.has(key))fail('Step mitigation not in task hazard list');if(!step)pairs.add(key);
   }
  };
  const hazards=arr(t.safety.hazards);if(!hazards.length)fail('Missing hazards');
  for(const h of hazards){if(h.risk?.status!=='SITE_ASSESSMENT_REQUIRED'||h.risk.initialScore!==null||h.risk.residualScore!==null||h.risk.initialRatings!==null||h.risk.residualRatings!==null)fail('Preapproved risk not allowed');validateHazard(h,false);}
  const st=arr(t.executionSteps);if(!st.length||st.length>100)fail('Missing or excessive steps');
  let duration=0;
  st.forEach((s,i)=>{unique(s.stepId);stepIds.push(s.stepId);if(s.sequence!==i+1||!Number.isInteger(s.estimatedMinutes)||s.estimatedMinutes<1||!nonempty(s.instruction)||!nonempty(s.expectedResult)||!nonempty(s.safetyBrief)||!arr(s.hazards).length||(s.unforgivable&&s.mandatory!==true))fail('Invalid step '+t.id+' #'+(i+1));duration+=s.estimatedMinutes;arr(s.hazards).forEach(h=>validateHazard(h,true));});
  if(duration!==t.executionRequirements.duration.standardDurationMinutes)fail('Duration must equal execution step sum '+t.id);
  steps+=st.length;byNature[t.nature]++;
 }
 const json=JSON.stringify(a);if(Buffer.byteLength(json)>650000)fail('Activity exceeds safe document size');
 return {json,sha256:hash(json),id:a.id,code,name:a.name,activityType:a.activityType,nature:a.nature,tasks:taskIds.length,steps,byNature,taskIds,stepIds};
}
const gate=()=>{if(!testModeEnvironmentAllowed()||!process.env.MEMS_FIREBASE_PROJECT_ID||process.env.MEMS_FIREBASE_PROJECT_ID==='mems2026'||process.env.MEMS_ALLOW_LIVE_DATA==='I_ACKNOWLEDGE_THE_RISK')throw new HttpError(403,'External maintenance draft import is isolated development-only.');};
type Chunk={code:string;index:number;key:string;activities:Row[]};
type Bundled={header:Row;chunks:Chunk[]};
let bundleCache:Bundled|undefined;
export function loadBundledExternalSource():Bundled{
 if(bundleCache)return bundleCache;
 const encoded=Array.from({length:13},(_,i)=>readFileSync(new URL('./maintenanceProgramData/external-release/part-'+String(i+1).padStart(2,'0')+'.b64',import.meta.url),'utf8').trim()).join('');
 if(encoded.length!==6411352)throw Error('Incomplete compressed maintenance catalogue');
 const bytes=gunzipSync(Buffer.from(encoded,'base64'),{maxOutputLength:66000000});
 if(bytes.length!==65086525||createHash('sha256').update(bytes).digest('hex')!==EXTERNAL_SHA256)throw Error('Bundled maintenance catalogue checksum mismatch');
 const source=JSON.parse(bytes.toString('utf8')) as Row;
 const header={...source,maintenanceTypes:arr(source.maintenanceTypes).map(g=>({...g,subcategories:arr(g.subcategories).map(({activities,...s})=>s)}))};
 headerCheck(header);
 const chunks:Chunk[]=arr(source.maintenanceTypes).flatMap(g=>arr(g.subcategories).flatMap(s=>{
  const activities=arr(s.activities);return Array.from({length:Math.ceil(activities.length/12)},(_,index)=>({code:String(s.code),index,key:String(s.code)+'_'+String(index).padStart(3,'0'),activities:activities.slice(index*12,index*12+12)}));
 }));
 if(chunks.length!==87)throw Error('Unexpected bundled chunk count');
 return bundleCache={header,chunks};
}
const typeIndex=(header:Row)=>new Map<string,string>(arr(header.activityTypes).map(t=>[t.id,t.name]));
const expectedTotals={activities:941,tasks:1019,steps:7258};
export function verifyBundledExternalSource(){
 const bundle=loadBundledExternalSource();
 const selectable=(items:Row[])=>new Set(items.filter(x=>x.active!==false&&x.selectable!==false).map(x=>String(x.code)));
 const si=buildIndex((SAF_DEFAULT_LISTS.find(x=>x.key==='hazards')?.items||[]) as Row[],selectable(MITIGATION_MEASURE_MASTER),selectable(INJURY_NATURE_MASTER));
 const types=typeIndex(bundle.header),ids=new Set<string>(),totals={activities:0,tasks:0,steps:0};
 for(const c of bundle.chunks)for(const a of c.activities){
  const r=validateExternalActivity(a,c.code,types,si);
  for(const id of [r.id,...r.taskIds,...r.stepIds]){if(ids.has(id))throw Error('Duplicate bundled identifier '+id);ids.add(id);}
  totals.activities++;totals.tasks+=r.tasks;totals.steps+=r.steps;
 }
 if(totals.activities!==941||totals.tasks!==1019||totals.steps!==7258||ids.size!==9218)throw Error('Bundled catalogue totals mismatch');
 return {...totals,identifiers:ids.size,batches:bundle.chunks.length,sourceSha256:EXTERNAL_SHA256};
}
async function release(){return getDoc(path);}
async function receipts(){return listDocs(path+'/receipts');}
const verified=(d:Awaited<ReturnType<typeof release>>)=>d?.data.status==='DRAFT_REVIEW'&&d.data.sourceSha256===EXTERNAL_SHA256&&d.data.verifiedSource===true&&d.data.executionAuthorized===false&&d.data.verifiedActivities===941&&d.data.verifiedTasks===1019&&d.data.verifiedSteps===7258&&d.data.verifiedBatches===87;
async function status(){
 const d=await release();
 if(!d)return {status:'NOT_IMPORTED',version:EXTERNAL_VERSION,sourceSha256:EXTERNAL_SHA256,receipts:[],totals:{activities:0,tasks:0,steps:0},batchCount:87};
 const rr=await receipts(),totals=rr.reduce((n,r)=>({activities:n.activities+Number(r.data.activities),tasks:n.tasks+Number(r.data.tasks),steps:n.steps+Number(r.data.steps)}),{activities:0,tasks:0,steps:0});
 const complete=verified(d)&&rr.length===87&&totals.activities===941&&totals.tasks===1019&&totals.steps===7258;
 return {status:complete?'DRAFT_REVIEW':'IMPORTING',version:EXTERNAL_VERSION,sourceSha256:EXTERNAL_SHA256,receipts:rr.map(r=>r.id),totals,header:JSON.parse(String(d.data.headerJson)),batchCount:87};
}
async function beginBundled(actor:string,bundle:Bundled){
 gate();if(!await getDoc('module_workspaces/MNT'))throw new HttpError(409,'Initialize Maintenance Management first.');
 const headerJson=JSON.stringify(bundle.header),d=await release();
 if(d){if(d.data.headerJson!==headerJson||d.data.sourceSha256!==EXTERNAL_SHA256)throw new HttpError(409,'Different import header exists; no overwrite.');return;}
 if(!await commitChecked([{path,data:{headerJson,sourceSha256:EXTERNAL_SHA256,status:'IMPORTING',executionAuthorized:false,createdAt:nowIso(),createdBy:actor},precondition:{exists:false}}])){
  const again=await release();if(again?.data.headerJson!==headerJson||again?.data.sourceSha256!==EXTERNAL_SHA256)throw new HttpError(409,'Concurrent import conflict; retry.');
 }
}
async function seedChunk(chunk:Chunk,bundle:Bundled,si:SafetyIndex,actor:string){
 const {code,key,activities}=chunk,rp=path+'/receipts/'+key,digest=hash(JSON.stringify(activities)),old=await getDoc(rp);
 if(old){if(old.data.sha256!==digest)throw new HttpError(409,'Stored chunk differs from approved source '+key);return {key,verified:true};}
 const d=await release();if(d?.data.status!=='IMPORTING')throw new HttpError(409,'Draft is not open for import.');
 if(!activities.length||activities.length>12||Buffer.byteLength(JSON.stringify(activities))>3500000)fail('Invalid bundled import chunk '+key);
 const types=typeIndex(bundle.header),rows=activities.map(a=>validateExternalActivity(a,code,types,si));
 const allIds=rows.flatMap(r=>[r.id,...r.taskIds,...r.stepIds]);if(new Set(allIds).size!==allIds.length)fail('Duplicate activity/task/step identifiers in chunk '+key);
 const summary=rows.map(({json,sha256,taskIds,stepIds,...r})=>r);
 const receipt={code,sha256:digest,activities:rows.length,tasks:rows.reduce((n,r)=>n+r.tasks,0),steps:rows.reduce((n,r)=>n+r.steps,0),index:summary,allIds,loadedAt:nowIso(),loadedBy:actor};
 const writes=rows.map(r=>({path:path+'/activities/'+r.id,data:{...r,loadedAt:nowIso()},precondition:{exists:false}}));
 if(!await commitChecked([...writes,{path:rp,data:receipt,precondition:{exists:false}}])){const again=await getDoc(rp);if(again?.data.sha256!==digest)throw new HttpError(409,'Import conflict or duplicate activity at '+key);}
 return {key,verified:true};
}
async function finishBundled(actor:string,bundle:Bundled){
 gate();const d=await release();if(!d)throw new HttpError(409,'No import started.');
 const subs=headerCheck(bundle.header),rr=await receipts(),seen=new Set<string>(),byId=new Map(rr.map(r=>[r.id,r]));
 if(rr.length!==bundle.chunks.length)throw new HttpError(409,'Finish all 87 import chunks before verification.');
 for(const chunk of bundle.chunks){const receipt=byId.get(chunk.key);if(!receipt||receipt.data.sha256!==hash(JSON.stringify(chunk.activities)))throw new HttpError(409,'Stored chunk checksum differs from approved source: '+chunk.key);}
 for(const r of rr)for(const id of (Array.isArray(r.data.allIds)?r.data.allIds:[])){if(typeof id!=='string'||seen.has(id))throw new HttpError(400,'Duplicate or invalid identifier across batches');seen.add(id);}
 if(seen.size!==9218)fail('Identifier count differs from approved release');
 for(const s of subs){const rows=rr.filter(r=>r.data.code===s.code);for(const k of ['activities','tasks','steps'])if(rows.reduce((n,r)=>n+Number(r.data[k]),0)!==s.statistics[k])fail('Incomplete or excessive coverage '+s.code+' '+k);
  for(const n of natures)if(rows.flatMap(r=>arr(r.data.index)).reduce((a,r)=>a+Number(r.byNature[n]),0)!==s.statistics.tasksByNature[n])fail('Nature coverage mismatch '+s.code);
 }
 const root=await getDoc(ROOT);
 if(verified(d)&&root?.data.externalDraftVersion===EXTERNAL_VERSION&&root.data.externalDraftSha256===EXTERNAL_SHA256)return status();
 if(root?.data.externalDraftVersion&&root.data.externalDraftVersion!==EXTERNAL_VERSION)throw new HttpError(409,'Another controlled external draft is registered.');
 if(!d.updateTime||root&&!root.updateTime)throw new HttpError(409,'Cannot verify version preconditions.');
 const now=nowIso(),summary=subs.map(s=>({code:s.code,label:s.name,category:s.category,active:true,selectable:false,activityCount:s.statistics.activities,taskCount:s.statistics.tasks}));
 const rootData={...(root?.data||{key:'maintenanceProgramV2',title:'Universal Maintenance Program v2',description:'Controlled maintenance metadata; site review required.',controlled:true,version:2,items:summary}),externalDraftVersion:EXTERNAL_VERSION,externalDraftSha256:EXTERNAL_SHA256,externalDraftStatus:'DRAFT_REVIEW',externalDraftStatistics:expectedTotals,externalDraftVerifiedAt:now,updatedAt:now};
 const marker={...d.data,status:'DRAFT_REVIEW',verifiedSource:true,verifiedActivities:941,verifiedTasks:1019,verifiedSteps:7258,verifiedBatches:87,verifiedAt:now,verifiedBy:actor,executionAuthorized:false};
 if(!await commitChecked([{path,data:marker,precondition:{updateTime:d.updateTime}},{path:ROOT,data:rootData,precondition:root?{updateTime:root.updateTime}:{exists:false}}])){
  const again=await release(),r=await getDoc(ROOT);if(!verified(again)||r?.data.externalDraftSha256!==EXTERNAL_SHA256)throw new HttpError(409,'Release changed; retry.');
 }
 return status();
}
let autoSeed:Promise<Awaited<ReturnType<typeof status>>>|undefined;
export async function ensureExternalMaintenanceProgramMaster(actor='SYSTEM_DEVELOPMENT_SEED'){
 gate();
 if(autoSeed)return autoSeed;
 autoSeed=(async()=>{
  const existing=await release(),root=await getDoc(ROOT);
  if(verified(existing)&&root?.data.externalDraftSha256===EXTERNAL_SHA256){const s=await status();if(s.status==='DRAFT_REVIEW')return s;}
  const bundle=loadBundledExternalSource();await beginBundled(actor,bundle);
  const done=new Set((await receipts()).map(r=>r.id)),si=await safetyIndex(),pending=bundle.chunks.filter(c=>!done.has(c.key));
  for(let i=0;i<pending.length;i+=4)await Promise.all(pending.slice(i,i+4).map(c=>seedChunk(c,bundle,si,actor)));
  return finishBundled(actor,bundle);
 })();
 try{return await autoSeed;}finally{autoSeed=undefined;bundleCache=undefined;}
}
// Only aggregate global draft readiness, no tenant, task, or identity data.
export async function externalMaintenanceSeedHealth(){
 gate();const [d,root]=await Promise.all([release(),getDoc(ROOT)]);
 const ready=verified(d)&&root?.data.externalDraftVersion===EXTERNAL_VERSION&&root.data.externalDraftSha256===EXTERNAL_SHA256;
 return {status:ready?'DRAFT_REVIEW':d?.data.status||'NOT_IMPORTED',version:EXTERNAL_VERSION,sourceSha256:EXTERNAL_SHA256,activities:ready?941:0,tasks:ready?1019:0,steps:ready?7258:0,batches:ready?87:0,executionAuthorized:false,verified:ready};
}
async function storedActivity(id:string){
 const d=await release();if(!verified(d))throw new HttpError(409,'Complete the comprehensive draft import first.');
 if(!ids(id))fail('Invalid activity identifier.');
 const a=await getDoc(path+'/activities/'+id);if(!a||typeof a.data.json!=='string'||hash(a.data.json)!==a.data.sha256)throw new HttpError(409,'Missing or invalid activity.');
 return JSON.parse(a.data.json) as Row;
}
const draftPath=(activityId:string,taskId:string)=>path+'/activities/'+activityId+'/task_drafts/'+taskId;
async function activityDetail(id:string){
 const activity=await storedActivity(id),drafts=await listDocs(path+'/activities/'+id+'/task_drafts');
 const tasks=arr(activity.tasks).map(t=>{const d=drafts.find(x=>x.id===t.id);if(!d)return {...t,draftRevision:0};if(typeof d.data.json!=='string'||hash(d.data.json)!==d.data.sha256)throw new HttpError(409,'Task draft integrity check failed');return {...JSON.parse(d.data.json),draftRevision:Number(d.data.revision)};});
 return {activity:{...activity,tasks}};
}
export const maintenanceProgramExternalRoutes={
 'POST /api/admin/mnt/program-v2/external/status':[staff('admin.mnt.program_v2.external.status','read',async()=>status())],
 'POST /api/admin/mnt/program-v2/external/plan':[staff('admin.mnt.program_v2.external.plan','read',async()=>({chunks:loadBundledExternalSource().chunks.map(({code,key,index})=>({code,key,index}))}))],
 'POST /api/admin/mnt/program-v2/external/begin':[staff('admin.mnt.program_v2.external.begin','write',async ctx=>{await beginBundled(ctx.uid,loadBundledExternalSource());return status();})],
 'POST /api/admin/mnt/program-v2/external/batch':[staff('admin.mnt.program_v2.external.batch','write',async ctx=>{
  gate();const bundle=loadBundledExternalSource(),chunk=bundle.chunks.find(c=>c.code===ctx.body.code&&c.index===ctx.body.index);if(!chunk)fail('Unknown approved import chunk.');
  return seedChunk(chunk!,bundle,await safetyIndex(),ctx.uid);
 })],
 'POST /api/admin/mnt/program-v2/external/finish':[staff('admin.mnt.program_v2.external.finish','write',async ctx=>{
  const r=await finishBundled(ctx.uid,loadBundledExternalSource());await audit([{category:'maintenance',action:'program_v2.external_draft_seed',actor:ctx.actor,meta:ctx.meta,target:{label:EXTERNAL_VERSION},details:'External 1,019-task draft verified; no execution authorization.'}]);return r;
 })],
 'POST /api/admin/mnt/program-v2/external/list':[staff('admin.mnt.program_v2.external.list','read',async ctx=>{
  const d=await release();if(!verified(d))throw new HttpError(409,'Complete the import first.');
  const code=String(ctx.body.code);if(!expected.some(s=>s.code===code))fail('Choose a subcategory.');
  return {items:(await receipts()).filter(r=>r.data.code===code).flatMap(r=>arr(r.data.index))};
 })],
 'POST /api/admin/mnt/program-v2/external/activity':[staff('admin.mnt.program_v2.external.activity','read',async ctx=>activityDetail(String(ctx.body.id)))],
 'POST /api/admin/mnt/program-v2/external/save-task-draft':[staff('admin.mnt.program_v2.external.save_task_draft','write',async ctx=>{
  gate();const aid=String(ctx.body.activityId),tid=String(ctx.body.taskId),activity=await storedActivity(aid),base=arr(activity.tasks).find(t=>t.id===tid);if(!base)throw new HttpError(404,'Task not found.');
  const dp=draftPath(aid,tid),old=await getDoc(dp),revision=Number(old?.data.revision)||0;
  if(ctx.body.expectedRevision!==revision||old&&!old.updateTime)throw new HttpError(409,'Task draft changed; reload.');
  const json=String(ctx.body.json||'');if(!json||Buffer.byteLength(json)>150000)fail('Task draft JSON must be under 150 KB.');
  let task:Row;try{task=JSON.parse(json);}catch{throw new HttpError(400,'Invalid task JSON.');}
  if(task.id!==tid||task.activityId!==aid||task.version!==base.version||task.nature!==base.nature||task.patternId!==base.patternId)fail('Do not change task identity, nature or source version.');
  delete task.draftRevision;
  const candidate={...activity,tasks:arr(activity.tasks).map(t=>t.id===tid?task:t)},d=await release();
  validateExternalActivity(candidate,activity.maintenanceSubcategoryCode,typeIndex(JSON.parse(String(d?.data.headerJson))),await safetyIndex());
  const saved=JSON.stringify(task),data={json:saved,sha256:hash(saved),revision:revision+1,updatedAt:nowIso(),updatedBy:ctx.uid,executionAuthorized:false};
  if(!await commitChecked([{path:dp,data,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:dp+'/revisions/'+(revision+1),data,precondition:{exists:false}}]))throw new HttpError(409,'Concurrent task draft update; reload.');
  await audit([{category:'maintenance',action:'program_v2.external_task_draft_revision',actor:ctx.actor,meta:ctx.meta,target:{label:tid},details:'Draft revision '+(revision+1)+'; no execution authorization.'}]);
  return activityDetail(aid);
 })]
};
