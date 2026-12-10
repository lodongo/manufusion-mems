import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {getDoc,listDocs,commitChecked,nowIso,HttpError,str} from './core';
import {staff} from './guards';
import {audit} from './audit';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {hazardControlProfile,INJURY_NATURE_MASTER} from './safHazardControlLibrary';
import {MAINTENANCE_PROGRAM_V2,validateProgramClassification} from './maintenanceProgramV2';

type Row=Record<string,any>;
const hash=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const version='2026.12.10-draft.1';
const ROOT='module_workspaces/MNT/metadata/maintenanceProgramV2/fullImports/'+version;
const HEADER='039ba713d0d599e09d3107dcd983de79ff60a87b431ad2e3cd484ec0ef85719f';
const CONTENT='ed4b7ff2b26957119c94514fc90f7136ae22f8ada4d55c3684cfcaccc7408034';
export const FULL_PROGRAM_BATCHES:readonly (readonly [string,string,number,number,number])[]=[["MT01.01-01","5d81b0ad24b6e4bd3d040f151f4f21858de41d21a640973514a7d5dc9b2d713a",39,41,309],["MT01.02-01","245d32b69deaac7e25bf048f423b61f98ea87053fcbfca130ab023822ab7d18a",49,50,343],["MT01.02-02","ebc25ac7f6fb9440113522b9d2116fdc2187da44e88f9f4257630dbc091957c6",14,15,113],["MT01.03-01","6fdb2e28a0f5d2bc0969c21d3539fc97f58ba516f7719857a2d876ced4a90d61",48,50,339],["MT01.03-02","a818c6c083ea5afbb072f14debaaf6ff6472b567fe6f9be7cd073dfc4f1c8032",10,10,75],["MT02.01-01","c75b4f4a8179eb2bbbaacd3b69a0ba7bd3b187484d51229a7ae5ed2dec10b0c5",45,50,322],["MT02.01-02","19a5870cba4b7d9d3f32d2230ee2195f3f00e3d9bd4d16759cfec7f4d8622f2f",32,33,249],["MT02.02-01","f7b9aec289706a6783b1074f58adc1f990479f719e31ee1827402f48602a10cb",24,26,166],["MT02.03-01","5cdb9264dcddf0a7d29b0ef624c601e447c340c9efc3d964f37bfbe3a2b5b624",45,50,320],["MT02.03-02","f81ae3c1ada1358ecaa67467e0754692046f5a420c71d1389e933ce112244dee",42,42,324],["MT02.04-01","0e7ee0b0e5f5dc71e2c82a16681c420563fb9e77f533a158060cc7380896fa43",45,50,345],["MT02.04-02","8f3c97eea648c675ebebb1d3a165a7fb346499e8874edbea803a926b4de73acf",2,2,13],["MT02.05-01","5a33fc4c0e212fc3fd6e4a18f42da8ee1c13aca2d6da72a8f2e2bfe83b1cb78c",30,36,251],["MT02.06-01","9d3177528708b91d7d3401a8e2c9d7620eee6c0357ce675eca8dab4f92fb6289",48,50,387],["MT02.06-02","b55171684ee8b076522da76cf3bf0ed9345d06914ddd34b38e3ac57301ef685c",15,15,117],["MT02.07-01","796371382f53d5c49856411a696892cd28c47fb95946cc2d06cb578b326ec31d",20,23,155],["MT02.08-01","cfe019be22d859aaf94bd7e29f6f1dfadcd0a81398a7ed3eae5dd28e9a0466c1",9,15,101],["MT03.01-01","a05d1ac75461b706fef0f664f386eaa7dabc05e59b8e96d064b2323ae747e31b",43,50,335],["MT03.01-02","7df6ec4b49c1558986a6bafae73b4754c2e00aa9979bc97337771b0d07fec205",47,50,368],["MT03.01-03","cf649193d65f510018775601d34d12893eb9a420fb96d6eebfd95ad81a48c277",24,24,181],["MT03.02-01","083265c0479c02984f43cd588845664cf2129acea5d4c737c4ba96512404cde9",43,47,358],["MT03.03-01","a568ef0db94284fa5490ec675f8c99783f5c7f34e8a3c7aee3869490fa73a3b5",43,50,354],["MT03.03-02","2f3c01de6797bb54c3ed3639e51adf99a02e8dd2793f1fb8b0a187ba768888f9",4,4,30],["MT03.04-01","91c5635af7694c1715dd80ce034d366421353dd9d38c3895f86bb07babfab84c",25,28,200],["MT03.05-01","a401477cb0e57786b6f1b2ae40784bacae450eb9b96773b8dd122b84a3554c43",36,42,298],["MT03.06-01","3578ef830613a8371c717fbaf6f36c18c58aee8a2bb25f4bf5af7d5bd3227412",32,33,238],["MT03.07-01","c894c8e663a0d47e90828fa1da9db54e4f537799c19c58538cbc850cb6962476",45,50,330],["MT03.07-02","225ab56c3a497a5adb2a4a41d3771909213b2cd0f4ddfd0cde315639fbce5745",16,16,119],["MT03.08-01","9a9d7182ae236742db23c4ce13bdf9419ec023a3445b2b9a3a606378fdc03043",49,50,386],["MT03.08-02","bccf8336804b1121efde3c53b35df0c016788706c380d12fb94b8eea3f41a591",17,17,132]];
const plan=FULL_PROGRAM_BATCHES.map(([id,sha256,activities,tasks,steps])=>({id,sha256,activities,tasks,steps,code:id.slice(0,7)}));
const bad=(message:string):never=>{throw new HttpError(400,message);};
const development=()=>{if(process.env.MEMS_ENVIRONMENT!=='development'||process.env.MEMS_FIREBASE_PROJECT_ID==='mems2026')throw new HttpError(403,'Comprehensive draft import is development-only.');};
const uuid=(s:unknown)=>{if(typeof s!=='string'||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)))return bad('Invalid internal identity.');return s;};
const hazardMaster=new Map((SAF_DEFAULT_LISTS.find(x=>x.key==='hazards')?.items||[]).map(x=>[x.code,x]));
const injuryMaster=new Set(INJURY_NATURE_MASTER.map(x=>x.code));
const profileCache=new Map<string,Set<string>>();
const nature=(x:unknown)=>['CHECK','DO','CHECK_AND_DO'].includes(String(x));
const arr=(x:unknown):Row[]=>Array.isArray(x)?x:[];
const nonempty=(x:unknown)=>typeof x==='string'&&x.trim().length>0;
function checkHazard(h:Row,main:boolean){
 const source=hazardMaster.get(h.hazardCode);
 if(!source||!arr(h.mitigations).length)bad('Unknown hazard or missing controls: '+h.hazardCode);
 if(!profileCache.has(h.hazardCode))profileCache.set(h.hazardCode,new Set(hazardControlProfile(source!).layers.flatMap(l=>l.measures.filter(m=>!m.guidance).map(m=>m.code))));
 if(!Array.isArray(h.candidateInjuryCodes)||h.candidateInjuryCodes.some((c:string)=>!injuryMaster.has(c)))bad('Unknown injury code');
 if(main&&(h.risk?.status!=='SITE_ASSESSMENT_REQUIRED'||h.risk?.initialScore!==null||h.risk?.residualScore!==null||h.risk?.initialRatings!==null||h.risk?.residualRatings!==null))bad('Global draft cannot preapprove risk scores');
 const pairs=new Set<string>();
 for(const m of arr(h.mitigations)){
   if(!profileCache.get(h.hazardCode)?.has(m.mitigationCode)||m.hierarchyCode!==String(m.mitigationCode).split('-')[2]||!nonempty(m.activitySpecificInstruction)||typeof m.criticalControl!=='boolean'||m.criticalControl&&m.verificationRequired!==true)bad('Invalid candidate control '+m.mitigationCode+' for '+h.hazardCode);
   pairs.add(h.hazardCode+'|'+m.mitigationCode);
 }
 return pairs;
}
export function validateFullTask(t:Row,a:Row){
 uuid(t.id);if(t.activityId!==a.id||t.maintenanceCategoryCode!==a.maintenanceCategoryCode||t.maintenanceSubcategoryCode!==a.maintenanceSubcategoryCode||!nature(t.nature)||t.nature!==a.nature||!nonempty(t.name)||!nonempty(t.expectedEndState)||!Number.isInteger(t.version)||t.version<1||!arr(t.acceptanceCriteria).length)bad('Invalid task identity, classification or end state');
 if(t.safety?.status!=='CANDIDATE_ONLY'||t.safety.executionAuthorized!==false||t.safety.siteRiskReviewRequired!==true||t.safety.additionalHazardReviewRequired!==true||t.governance?.status!=='DRAFT_REVIEW'||t.governance.executionAuthorized!==false||t.governance.siteApprovalRequired!==true||t.governance.noPlannerDurationOverride!==true)bad('Only non-authorized draft tasks can be imported');
 const pairs=new Set<string>();for(const h of arr(t.safety.hazards))for(const k of checkHazard(h,true))pairs.add(k);
 if(!pairs.size||!arr(t.executionSteps).length)bad('Task hazards and steps required');
 const ids=new Set<string>();let duration=0;
 arr(t.executionSteps).forEach((s,i)=>{
   const id=uuid(s.stepId);if(ids.has(id)||s.sequence!==i+1||!nonempty(s.title)||!nonempty(s.instruction)||!nonempty(s.expectedResult)||!Number.isInteger(s.estimatedMinutes)||s.estimatedMinutes<1||!nature(s.nature)||s.unforgivable&&!s.mandatory)bad('Invalid execution step');
   ids.add(id);duration+=s.estimatedMinutes;
   for(const h of arr(s.hazards))for(const k of checkHazard(h,false))if(!pairs.has(k))bad('Step control not in task hazard list');
 });
 if(t.executionRequirements?.duration?.standardDurationMinutes!==duration||t.executionRequirements?.duration?.plannerEditable!==false)bad('Duration must be derived from steps');
 return {duration,steps:t.executionSteps.length};
}
export function validateFullBatch(id:string,activities:unknown){
 const p=plan.find(x=>x.id===id);if(!p||!Array.isArray(activities)||activities.length!==p.activities||hash(JSON.stringify(activities))!==p.sha256)return bad('Batch does not match the reviewed comprehensive JSON: '+id);
 const ids=new Set<string>();let tasks=0,steps=0;
 const summaries=activities.map((a:Row)=>{
   const key=uuid(a.id);if(ids.has(key)||a.maintenanceSubcategoryCode!==p.code||a.status!=='DRAFT_REVIEW'||!nature(a.nature)||!nonempty(a.name)||!nonempty(a.activityType)||!arr(a.tasks).length)bad('Invalid activity: '+key);ids.add(key);
   try{validateProgramClassification(a.maintenanceCategoryCode,a.maintenanceSubcategoryCode,'internal');}catch{bad('Invalid maintenance classification');}
   const ts=arr(a.tasks).map(t=>{const r=validateFullTask(t,a);tasks++;steps+=r.steps;return {id:t.id,name:t.name,nature:t.nature,disciplines:t.disciplines,duration:r.duration,steps:r.steps};});
   const json=JSON.stringify(a);if(Buffer.byteLength(json)>700000)bad('Activity exceeds safe document size');
   return {id:key,name:a.name,activityType:a.activityType,nature:a.nature,sha256:hash(json),tasks:ts};
 });
 if(tasks!==p.tasks||steps!==p.steps)bad('Batch count mismatch');
 return {plan:p,summaries};
}
async function receipts(){
 const docs=await listDocs(ROOT+'/batches');
 return docs.filter(d=>plan.some(p=>p.id===d.id&&p.sha256===d.data.sha256&&p.activities===d.data.activities&&p.tasks===d.data.tasks&&p.steps===d.data.steps&&d.data.verified===true));
}
async function status(){
 const doc=await getDoc(ROOT),done=await receipts();
 const counts=done.reduce((r,d)=>({activities:r.activities+Number(d.data.activities),tasks:r.tasks+Number(d.data.tasks),steps:r.steps+Number(d.data.steps)}),{activities:0,tasks:0,steps:0});
 return {version,loaded:doc?.data.complete===true&&doc.data.contentHash===CONTENT&&done.length===plan.length,started:!!doc,completeBatches:done.map(d=>d.id),counts,expected:{categories:3,subcategories:19,activities:941,tasks:1019,steps:7258},plan,subcategories:MAINTENANCE_PROGRAM_V2.flatMap(g=>g.subcategories.map(s=>({...s,category:g.code,color:g.color})))};
}
async function begin(header:Row,actor:string){
 development();if(!await getDoc('module_workspaces/MNT'))throw new HttpError(409,'Initialize Maintenance Management first.');
 const json=JSON.stringify(header);if(hash(json)!==HEADER)return bad('Use the exact comprehensive master JSON, not the earlier bundled catalogue.');
 const existing=await getDoc(ROOT);
 if(existing){if(existing.data.headerHash!==HEADER||existing.data.header!==json)throw new HttpError(409,'Existing version differs; do not overwrite.');return status();}
 if(!await commitChecked([{path:ROOT,data:{version,header:json,headerHash:HEADER,complete:false,status:'DRAFT_REVIEW',executionAuthorized:false,createdBy:actor,createdAt:nowIso()},precondition:{exists:false}}]))throw new HttpError(409,'Import started concurrently; retry.');
 return status();
}
async function batch(id:string,activities:unknown,actor:string){
 development();const root=await getDoc(ROOT);if(!root||root.data.headerHash!==HEADER)throw new HttpError(409,'Begin import first.');
 const {plan:p,summaries}=validateFullBatch(id,activities),path=ROOT+'/batches/'+id;
 const prior=await getDoc(path);if(prior){if(prior.data.sha256!==p.sha256||prior.data.verified!==true)throw new HttpError(409,'Batch receipt conflicts.');return {id,verified:true};}
 if(root.data.complete===true)throw new HttpError(409,'Completed import is immutable.');
 const writes=(activities as Row[]).map((a,i)=>({path:ROOT+'/activities/'+a.id,data:{json:JSON.stringify(a),sha256:summaries[i].sha256,subcategoryCode:p.code,version,executionAuthorized:false},precondition:{exists:false}}));
 writes.push({path,data:{...p,summaries,verified:true,loadedAt:nowIso(),loadedBy:actor} as any,precondition:{exists:false}});
 if(!await commitChecked(writes)){const d=await getDoc(path);if(d?.data.sha256!==p.sha256||d.data.verified!==true)throw new HttpError(409,'Batch conflict; reload and resume.');}
 return {id,verified:true};
}
async function finish(actor:string){
 development();const root=await getDoc(ROOT),done=await receipts();if(!root||root.data.headerHash!==HEADER||!root.updateTime||done.length!==plan.length)throw new HttpError(409,'All 30 verified batches are required.');
 const records=done.flatMap(d=>arr(d.data.summaries).map(a=>[a.id,a.sha256])).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
 if(records.length!==941||new Set(records.map(x=>x[0])).size!==941||hash(JSON.stringify(records))!==CONTENT)throw new HttpError(409,'Full catalogue integrity check failed.');
 if(!root.data.complete&& !await commitChecked([{path:ROOT,data:{...root.data,complete:true,contentHash:CONTENT,verifiedAt:nowIso(),verifiedBy:actor},precondition:{updateTime:root.updateTime}}]))throw new HttpError(409,'Completion changed; retry.');
 return status();
}
async function requireComplete(){const d=await getDoc(ROOT);if(d?.data.complete!==true||d.data.contentHash!==CONTENT)throw new HttpError(409,'Complete and verify full import first.');}
async function section(code:string){
 await requireComplete();if(!plan.some(x=>x.code===code))return bad('Choose a valid subcategory.');
 return {code,activities:(await receipts()).filter(d=>d.data.code===code).flatMap(d=>arr(d.data.summaries))};
}
async function original(activityId:string,taskId:string){
 await requireComplete();const doc=await getDoc(ROOT+'/activities/'+uuid(activityId));
 if(!doc||typeof doc.data.json!=='string'||hash(doc.data.json)!==doc.data.sha256)throw new HttpError(404,'Verified activity not found.');
 const a=JSON.parse(doc.data.json) as Row,t=arr(a.tasks).find(t=>t.id===uuid(taskId));if(!t)throw new HttpError(404,'Task not found.');
 return {a,t};
}
const draftPath=(a:string,t:string)=>ROOT+'/activities/'+uuid(a)+'/drafts/'+uuid(t);
async function taskDetail(a:string,t:string){
 const o=await original(a,t),d=await getDoc(draftPath(a,t));return {activity:o.a.name,task:d?JSON.parse(str(d.data.json)):o.t,revision:Number(d?.data.revision)||0};
}

const BUNDLED_PAYLOAD_SHA='d01d098d1455c0ba133dc1a645e806bed1b3a7c6814236c8b869732a2a246712';
type BundledBatch={id:string;activities:Row[]};
let bundledCache:{header:Row;batches:BundledBatch[]}|undefined;
export function loadBundledFullProgram(){
 if(bundledCache)return bundledCache;
 const gz=readFileSync(new URL('./maintenanceProgramData/full-v2-exact.json.gz',import.meta.url));
 if(createHash('sha256').update(gz).digest('hex')!==BUNDLED_PAYLOAD_SHA)throw Error('Bundled maintenance seed checksum mismatch');
 const packed=JSON.parse(gunzipSync(gz).toString('utf8')) as {root:number;nodes:any[]};
 const values:any[]=[];
 for(const node of packed.nodes){
   if(!Array.isArray(node)){values.push(node);continue;}
   if(node[0]===0)values.push(node.slice(1).map(i=>values[i]));
   else if(node[0]===1){const o:Row=Object.create(null);for(let j=1;j<node.length;j+=2)o[values[node[j]]]=values[node[j+1]];values.push(o);}
   else throw Error('Invalid packed maintenance seed node');
 }
 const raw=values[packed.root] as Row;
 const groups=raw.maintenanceTypes as Row[];
 const header={...raw,maintenanceTypes:groups.map(g=>({...g,subcategories:g.subcategories.map((s:Row)=>({...s,activities:[]}))}))};
 if(hash(JSON.stringify(header))!==HEADER)throw Error('Bundled header integrity failure');
 const batches:BundledBatch[]=[];
 for(const g of groups)for(const s of g.subcategories){
   let list:Row[]=[],n=0,i=1;
   const flush=()=>{if(!list.length)return;const id=s.code+'-'+String(i++).padStart(2,'0');validateFullBatch(id,list);batches.push({id,activities:list});list=[];n=0;};
   for(const a of s.activities){if(n+a.tasks.length>50)flush();list.push(a);n+=a.tasks.length;}flush();
 }
 if(batches.length!==plan.length||new Set(batches.map(b=>b.id)).size!==plan.length)throw Error('Bundled batch coverage failure');
 const records=batches.flatMap(b=>b.activities.map(a=>[a.id,hash(JSON.stringify(a))])).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
 if(records.length!==941||hash(JSON.stringify(records))!==CONTENT)throw Error('Bundled full catalogue integrity failure');
 return bundledCache={header,batches};
}
export async function ensureMaintenanceProgramFullMaster(actor='SYSTEM_DEVELOPMENT_SEED'){
 development();
 const current=await status();if(current.loaded)return current;
 const bundled=loadBundledFullProgram();
 const started=await begin(bundled.header,actor),completed=new Set(started.completeBatches);
 for(const b of bundled.batches){if(!completed.has(b.id))await batch(b.id,b.activities,actor);}
 return finish(actor);
}
async function seedBundledBatch(id:string,actor:string){
 development();const bundled=loadBundledFullProgram(),b=bundled.batches.find(b=>b.id===id);if(!b)return bad('Unknown bundled batch');
 if(!await getDoc(ROOT))await begin(bundled.header,actor);
 return batch(id,b.activities,actor);
}

export const maintenanceProgramFullRoutes={
 'POST /api/admin/mnt/program-v2/full-seed-bundled-batch':[staff('admin.mnt.program_v2.full_seed_bundled_batch','write',async ctx=>seedBundledBatch(str(ctx.body.id),ctx.uid))],
 'POST /api/admin/mnt/program-v2/full-status':[staff('admin.mnt.program_v2.full_status','read',async()=>status())],
 'POST /api/admin/mnt/program-v2/full-begin':[staff('admin.mnt.program_v2.full_begin','write',async ctx=>begin(ctx.body.header as Row,ctx.uid))],
 'POST /api/admin/mnt/program-v2/full-batch':[staff('admin.mnt.program_v2.full_batch','write',async ctx=>batch(str(ctx.body.id),ctx.body.activities,ctx.uid))],
 'POST /api/admin/mnt/program-v2/full-finish':[staff('admin.mnt.program_v2.full_finish','write',async ctx=>{const r=await finish(ctx.uid);await audit([{category:'maintenance',action:'program_v2.full_draft_seed',actor:ctx.actor,meta:ctx.meta,target:{label:version},details:'941 activities, 1019 tasks, 7258 steps verified. No execution authorization.'}]);return r;})],
 'POST /api/admin/mnt/program-v2/full-section':[staff('admin.mnt.program_v2.full_section','read',async ctx=>section(str(ctx.body.code)))],
 'POST /api/admin/mnt/program-v2/full-task':[staff('admin.mnt.program_v2.full_task','read',async ctx=>taskDetail(str(ctx.body.activityId),str(ctx.body.taskId)))],
 'POST /api/admin/mnt/program-v2/full-save-task-draft':[staff('admin.mnt.program_v2.full_save_task_draft','write',async ctx=>{
   development();const a=str(ctx.body.activityId),t=str(ctx.body.taskId),o=await original(a,t),path=draftPath(a,t),prior=await getDoc(path),revision=Number(prior?.data.revision)||0;
   if(ctx.body.expectedRevision!==revision)throw new HttpError(409,'Draft changed; reload.');
   const json=str(ctx.body.json);if(!json||Buffer.byteLength(json)>400000)return bad('Task JSON exceeds the safe limit.');
   let task:Row;try{task=JSON.parse(json);}catch{return bad('Invalid task JSON');}
   if(task.id!==o.t.id||task.version!==o.t.version)return bad('Keep original task identity and base version.');
   validateFullTask(task,o.a);
   const data={json,sha256:hash(json),revision:revision+1,updatedAt:nowIso(),updatedBy:ctx.uid,executionAuthorized:false};
   if(!await commitChecked([{path,data,precondition:prior?{updateTime:prior.updateTime}:{exists:false}},{path:path+'/revisions/'+(revision+1),data,precondition:{exists:false}}]))throw new HttpError(409,'Draft changed; reload.');
   await audit([{category:'maintenance',action:'program_v2.full_task_draft_revision',actor:ctx.actor,meta:ctx.meta,target:{label:t},details:'Controlled draft revision '+(revision+1)}]);return taskDetail(a,t);
 })]
};
