import {createHash} from 'node:crypto';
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
async function safetyIndex():Promise<SafetyIndex>{
 const [master,md,id]=await Promise.all([loadSafetyHazardMaster(),getDoc('module_workspaces/SAF/metadata/hazardMitigations'),getDoc('module_workspaces/SAF/metadata/injuryNatures')]);
 const effective=(defaults:Row[],doc:Awaited<ReturnType<typeof getDoc>>)=>{
   const m=new Map(defaults.map(x=>[x.code,x]));for(const x of arr(doc?.data.items))m.set(x.code,x);
   return new Set([...m.values()].filter(x=>x.active!==false&&x.selectable!==false).map(x=>String(x.code)));
 };
 const controls=effective(MITIGATION_MEASURE_MASTER,md),injuries=effective(INJURY_NATURE_MASTER,id);
 return new Map(master.hazards.filter(h=>h.active!==false&&h.selectable!==false).map(h=>{
   const p=hazardControlProfile(h);
   return [String(h.code),{mitigations:new Set(p.layers.flatMap(l=>l.measures.filter(m=>!m.guidance&&controls.has(m.code)).map(m=>m.code))),injuries:new Set(p.injuries.filter(i=>injuries.has(i.code)).map(i=>i.code))}];
 }));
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
const gate=()=>{if(!testModeEnvironmentAllowed())throw new HttpError(403,'External maintenance draft import is development-only.');};
async function release(){return getDoc(path);}
async function receipts(){return listDocs(path+'/receipts');}
async function status(){
 const d=await release();if(!d)return {status:'NOT_IMPORTED',version:EXTERNAL_VERSION,sourceSha256:EXTERNAL_SHA256,receipts:[],totals:{activities:0,tasks:0,steps:0}};
 const rr=await receipts(),totals=rr.reduce((n,r)=>({activities:n.activities+Number(r.data.activities),tasks:n.tasks+Number(r.data.tasks),steps:n.steps+Number(r.data.steps)}),{activities:0,tasks:0,steps:0});
 return {status:d.data.status,version:EXTERNAL_VERSION,sourceSha256:EXTERNAL_SHA256,receipts:rr.map(r=>r.id),totals,header:JSON.parse(String(d.data.headerJson))};
}
export const maintenanceProgramExternalRoutes={
 'POST /api/admin/mnt/program-v2/external/status':[staff('admin.mnt.program_v2.external.status','read',async()=>status())],
 'POST /api/admin/mnt/program-v2/external/begin':[staff('admin.mnt.program_v2.external.begin','write',async ctx=>{
  gate();if(!await getDoc('module_workspaces/MNT'))throw new HttpError(409,'Initialize Maintenance Management first.');
  if(ctx.body.sourceSha256!==EXTERNAL_SHA256)fail('File checksum does not match the approved consolidated JSON.');
  const header=ctx.body.header as Row;if(!header||typeof header!=='object'||Array.isArray(header))fail('Missing import header.');headerCheck(header);const headerJson=JSON.stringify(header),d=await release();
  if(d){if(d.data.headerJson!==headerJson||d.data.sourceSha256!==EXTERNAL_SHA256)throw new HttpError(409,'Different import header exists; no overwrite.');return status();}
  if(!await commitChecked([{path,data:{headerJson,sourceSha256:EXTERNAL_SHA256,status:'IMPORTING',executionAuthorized:false,createdAt:nowIso(),createdBy:ctx.uid},precondition:{exists:false}}]))throw new HttpError(409,'Concurrent import started; retry.');
  return status();
 })],
 'POST /api/admin/mnt/program-v2/external/batch':[staff('admin.mnt.program_v2.external.batch','write',async ctx=>{
  gate();const d=await release();if(!d||d.data.status!=='IMPORTING')throw new HttpError(409,'Start an incomplete import first.');
  const code=String(ctx.body.code),index=Number(ctx.body.index),activities=arr(ctx.body.activities);
  if(!expected.some(s=>s.code===code)||!Number.isInteger(index)||index<0||index>100||!activities.length||activities.length>12||Buffer.byteLength(JSON.stringify(activities))>3500000)fail('Invalid import chunk.');
  const key=code+'_'+String(index).padStart(3,'0'),rp=path+'/receipts/'+key,digest=hash(JSON.stringify(activities)),old=await getDoc(rp);
  if(old){if(old.data.sha256!==digest)throw new HttpError(409,'Chunk differs from previous import.');return {key,verified:true};}
  const header=JSON.parse(String(d.data.headerJson)),types=new Map<string,string>(arr(header.activityTypes).map(t=>[t.id,t.name])),si=await safetyIndex();
  const rows=activities.map(a=>validateExternalActivity(a,code,types,si));
  const allIds=rows.flatMap(r=>[r.id,...r.taskIds,...r.stepIds]);if(new Set(allIds).size!==allIds.length)fail('Duplicate activity/task/step identifiers in batch.');
  const summary=rows.map(({json,sha256,taskIds,stepIds,...r})=>r);
  const receipt={code,sha256:digest,activities:rows.length,tasks:rows.reduce((n,r)=>n+r.tasks,0),steps:rows.reduce((n,r)=>n+r.steps,0),index:summary,allIds,loadedAt:nowIso(),loadedBy:ctx.uid};
  const writes=rows.map(r=>({path:path+'/activities/'+r.id,data:{...r,loadedAt:nowIso()},precondition:{exists:false}}));
  if(!await commitChecked([...writes,{path:rp,data:receipt,precondition:{exists:false}}])){const again=await getDoc(rp);if(again?.data.sha256!==digest)throw new HttpError(409,'Import conflict or duplicate activity; inspect draft.');}
  return {key,verified:true};
 })],
 'POST /api/admin/mnt/program-v2/external/finish':[staff('admin.mnt.program_v2.external.finish','write',async ctx=>{
  gate();const d=await release();if(!d)throw new HttpError(409,'No import started.');if(d.data.status==='DRAFT_REVIEW')return status();
  const subs=headerCheck(JSON.parse(String(d.data.headerJson))),rr=await receipts(),seen=new Set<string>();
  for(const r of rr)for(const id of (Array.isArray(r.data.allIds)?r.data.allIds:[])){if(typeof id!=='string'||seen.has(id))fail('Duplicate identifier across batches');seen.add(id);}
  for(const s of subs){const rows=rr.filter(r=>r.data.code===s.code);for(const k of ['activities','tasks','steps'])if(rows.reduce((n,r)=>n+Number(r.data[k]),0)!==s.statistics[k])fail('Incomplete or excessive coverage '+s.code+' '+k);
   for(const n of natures)if(rows.flatMap(r=>arr(r.data.index)).reduce((a,r)=>a+Number(r.byNature[n]),0)!==s.statistics.tasksByNature[n])fail('Nature coverage mismatch '+s.code);
  }
  if(!d.updateTime||!await commitChecked([{path,data:{...d.data,status:'DRAFT_REVIEW',verifiedAt:nowIso(),verifiedBy:ctx.uid,executionAuthorized:false},precondition:{updateTime:d.updateTime}}]))throw new HttpError(409,'Release changed; retry.');
  await audit([{category:'maintenance',action:'program_v2.external_draft_seed',actor:ctx.actor,meta:ctx.meta,target:{label:EXTERNAL_VERSION},details:'External 1,019-task draft seeded; no execution authorization.'}]);
  return status();
 })],
 'POST /api/admin/mnt/program-v2/external/list':[staff('admin.mnt.program_v2.external.list','read',async ctx=>{
  const d=await release();if(d?.data.status!=='DRAFT_REVIEW')throw new HttpError(409,'Complete the import first.');
  const code=String(ctx.body.code);if(!expected.some(s=>s.code===code))fail('Choose a subcategory.');
  return {items:(await receipts()).filter(r=>r.data.code===code).flatMap(r=>arr(r.data.index))};
 })],
 'POST /api/admin/mnt/program-v2/external/activity':[staff('admin.mnt.program_v2.external.activity','read',async ctx=>{
  const d=await release();if(d?.data.status!=='DRAFT_REVIEW')throw new HttpError(409,'Complete the import first.');
  const id=String(ctx.body.id);if(!ids(id))fail('Invalid activity identifier.');
  const a=await getDoc(path+'/activities/'+id);if(!a||typeof a.data.json!=='string'||hash(a.data.json)!==a.data.sha256)throw new HttpError(409,'Missing or invalid activity.');
  return {activity:JSON.parse(a.data.json)};
 })]
};
