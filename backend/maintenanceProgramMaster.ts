import {maintenanceProgramExternalRoutes} from './maintenanceProgramExternal';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {getDoc,listDocs,commitChecked,nowIso,HttpError,str} from './core';
import {staff} from './guards';
import {audit} from './audit';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {validateMaintenanceProgramDraft} from './maintenanceProgramV2';

export const MNT_PROGRAM_KEY='maintenanceProgramV2';
const ROOT='module_workspaces/MNT/metadata/'+MNT_PROGRAM_KEY;
type Row=Record<string,any>;
const hash=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const uuid=(s:string)=>{const h=hash(s);return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);};
const source=()=>JSON.parse(readFileSync(new URL('./maintenanceProgramData/master.json',import.meta.url),'utf8')) as Row;
const labelMap=new Map((SAF_DEFAULT_LISTS.find(x=>x.key==='hazards')?.items||[]).map(h=>[h.code,h.label]));
function groupName(t:Row){
 const n=String(t.name),family=/bearing/i.test(n)?'Bearing':/gearbox/i.test(n)?'Gearbox':/belt|coupl|shaft/i.test(n)?'Power transmission':/pump/i.test(n)?'Pump':/motor/i.test(n)?'Motor':/drive|vfd|encoder/i.test(n)?'Drive and feedback':/PLC|HMI|software|network/i.test(n)?'Industrial control':/sensor|transmitter|scale/i.test(n)?'Instrumentation':/pneumatic|compressed.air|compressor/i.test(n)?'Compressed air and pneumatics':/hydraulic/i.test(n)?'Hydraulics':/valve|vessel|boiler|steam|exchanger/i.test(n)?'Pressure and thermal systems':/guard|interlock|light curtain|emergency stop/i.test(n)?'Machine safeguarding':/conveyor|palletizer|packaging/i.test(n)?'Material handling':/food|CIP|hygienic|product rejection/i.test(n)?'Hygienic and quality systems':n;
 return family===n?n:family+' — '+t.activityType;
}
// Candidate controls are suggestions, not verified site controls. A guarded observation
// must not be mistaken for permission to open guards or perform energized intervention.
function stepControls(all:Row[],instruction:string):Row[]{
 const physical=/isolat|open|remov|fit|renew|replace|install|drain|refill|disassembl|clean|lubric|tighten|mount|support|adjust|repair|assembl|restore|apply|discharge|connect|pressure|test|measur|inspect|verify|check|observe|capture|read/i.test(instruction);
 return all.filter(c=>physical||c.hazardCode==='SAF_01_19_005').map(c=>({...c,applicabilityCondition:'Apply only in the actual exposure phase described by the approved site method; do not substitute a guarded observation for required isolation.'}));
}
export function expandMaintenanceProgram(raw:Row=source()){
 const lib=JSON.parse(JSON.stringify(raw)) as Row;
 const templates=new Map<string,Row>((lib.taskTemplates as Row[]).map(t=>[t.id,t]));
 const references=new Map<string,Row>((lib.technicalReferenceRegister as Row[]).map(r=>[r.id,r]));
 if(templates.size!==lib.taskTemplates.length)throw Error('Duplicate task template IDs');
 const seen=new Set<string>();
 for(const g of lib.maintenanceTypes as Row[])for(const s of g.subcategories as Row[]){
   const activities=s.activities as Row[];
   for(const id of s.taskTemplateIds as string[]){
     const t=templates.get(id);if(!t||!t.applicableSubcategories.includes(s.code)||seen.has(s.code+'|'+id))throw Error('Invalid or repeated template mapping '+s.code+' '+id);
     seen.add(s.code+'|'+id);
     const hazards=(t.hazardProfileKeys as string[]).map(k=>{const h=lib.hazardControlProfiles[k];if(!h||!labelMap.has(h.hazardCode))throw Error('Unknown hazard profile '+k);return {...h,hazardLabel:labelMap.get(h.hazardCode),exposure:t.name+' — assess actual exposure to '+labelMap.get(h.hazardCode)+' at installed equipment.'};});
     const controls=hazards.flatMap(h=>h.mitigations as Row[]);
     const isCheck=/inspection|diagnosis|monitoring|sampling|analysis|examination|testing|failure.finding/i.test(t.activityType);
     const nature=isCheck?'CHECK':/replacement|cleaning|lubrication|servicing|preservation/i.test(t.activityType)?'DO':'CHECK_AND_DO';
     const prep={instruction:s.context.preparation+' Verify '+t.requiredEquipmentDocument+'.',estimatedMinutes:4,expectedResult:'Correct asset, scope, approved method and parameters confirmed.'};
     const feedback={instruction:s.context.feedback,estimatedMinutes:4,expectedResult:'Actual outcome, evidence and next action recorded.'};
     const steps=[prep,...t.steps,feedback].map((st:Row,i,all:Row[])=>{
       const mapped:Row[]=i===0||i===all.length-1?[]:stepControls(controls,st.instruction);
       const title=i===0?'Confirm scope and specifications':i===all.length-1?'Record outcome and follow-up':st.instruction.split(/[,;.] /)[0].slice(0,95);
       return {sequence:i+1,title,instruction:st.instruction,estimatedMinutes:st.estimatedMinutes,mandatory:true,unforgivable:mapped.some(c=>c.critical)&&/isolat|depressur|guard|safe state|protect|release|discharge|restraint/i.test(st.instruction),controls:mapped,safetyBrief:mapped.map(c=>c.instruction).join(' ')||'Confirm safe work conditions and stop if the approved method or scope is missing.',expectedResult:st.expectedResult,feedback:{type:'STRUCTURED_EVIDENCE',required:true,label:st.expectedResult}};
     });
     const technicalReferences=(t.technicalReferenceIds as string[]).map(key=>{const r=references.get(key);if(!r)throw Error('Unknown reference '+key);return r;});
     technicalReferences.push({title:t.requiredEquipmentDocument,referenceType:'REQUIRED_INSTALLED_EQUIPMENT_DOCUMENT',verificationStatus:'site_document_required',application:'Verify equipment-specific method, limits, part compatibility and acceptance before task approval.'});
     const task={id:uuid(s.code+'|task|'+id),templateId:id,name:t.name,version:1,nature,disciplines:[t.discipline],objective:s.context.objective+': '+t.name,
       applicability:{equipmentClasses:[groupName(t).split(' — ')[0]],configuration:'Installed equipment matching the approved technical document and validated site scope.',exclusions:['Unverified configuration','Unauthorized energized exposure','Unapproved specialist or statutory work']},
       personnel:{minimum:1,competencies:[t.discipline+' competence appropriate to the specific method',t.requiredEquipmentDocument+' interpretation','Applicable site safety authorization'],additionalPersonnelWhenRequired:true},
       executionRequirements:{machineState:s.code==='MT02.02'?'GUARDED_OPERATOR_SCOPE_ONLY':isCheck?'APPROVED_METHOD_AND_SITE_DEPENDENT':'NON_RUN_VERIFIED_ISOLATION_WHERE_EXPOSED',frequency:null,frequencySource:'OEM/site strategy',operatorScopeOnly:s.code==='MT02.02',siteMethodRequired:true},
       safety:{status:'candidate_only',siteRiskReviewRequired:true,executionAuthorized:false,additionalHazardReviewRequired:true,hazards,safetyBrief:hazards.map(h=>h.hazardLabel+': '+h.mitigations.map((c:Row)=>c.instruction).join(' ')).join('\n'),requiredSiteInputs:['Actual exposure and approved energy isolation','Qualified personnel and permits','Approved technical parameters and stop-work conditions']},
       resources:{tools:[t.requiredEquipmentDocument+' — approved tools and instruments must be configured'],materials:/replacement|renewal|overhaul|grease|oil|servicing/i.test(t.name)?['Approved compatible part or consumable; identify part number and quantity from equipment specification']:[],externalServices:s.code==='MT02.05'?['Competent authorized examiner as required by applicable jurisdiction']:[]},
       steps,durationMinutes:steps.reduce((n,x)=>n+x.estimatedMinutes,0),durationBasis:'engineering_estimate_pending_field_validation',
       measurements:(t.steps as Row[]).filter(st=>/reading|measurement|dimension|pressure|temperature|error|trend|data|alignment|torque|output|performance|vibration|current|level|clearance|resistance|leak/i.test(st.expectedResult)).map(st=>({name:st.expectedResult,methodSource:t.requiredEquipmentDocument,unit:null,limits:{source:'APPROVED_OEM_SITE_SPECIFICATION',configurationRequired:true},requiredWhenApplicable:true})),
       acceptanceCriteria:[...(t.steps as Row[]).map(st=>st.expectedResult),'All approved technical limits and critical controls verified.','Authorized release or documented safe hold.'],
       expectedEndState:(t.steps as Row[]).at(-1)?.expectedResult+'; '+s.context.feedback,
       followUp:[{trigger:'Critical defect or failed safeguard',action:'STOP_WORK_AND_SAFE_HOLD'},{trigger:'Noncritical defect or out-of-limit finding',action:'PROPOSE_LINKED_CORRECTIVE_WORK_REQUEST',targetSubcategory:s.code==='MT03.01'?'MT03.03':'MT03.01'},{trigger:'Recurring failure or unsuccessful restoration',action:'PROPOSE_ROOT_CAUSE_ELIMINATION',targetSubcategory:'MT03.03'}],
       technicalReferences,governance:{status:'draft_review',technicalValidation:'pending',safetyValidation:'pending',durationValidation:'pending',fieldTrialCompleted:false,siteApprovalRequired:true,plannerDurationEditable:false}};
     const name=groupName(t);
     let a=activities.find(x=>x.name===name&&x.activityType===t.activityType);
     if(!a){a={id:uuid(s.code+'|activity|'+t.activityType+'|'+name),name,activityType:t.activityType,tasks:[]};activities.push(a);}
     a.tasks.push(task);
   }
   if(!activities.length)throw Error('Missing subcategory coverage '+s.code);
 }
 for(const t of templates.values())for(const code of t.applicableSubcategories)if(!seen.has(code+'|'+t.id))throw Error('Unmapped template '+t.id);
 const counts=validateMaintenanceProgramDraft(lib as Parameters<typeof validateMaintenanceProgramDraft>[0]);
 if(counts.tasks!==raw.statistics.taskAssociations||counts.steps!==raw.statistics.executionSteps)throw Error('Expanded programme count mismatch');
 lib.statistics={...raw.statistics,...counts,coveredSubcategories:19};
 delete lib.taskTemplates;delete lib.hazardControlProfiles;
 for(const g of lib.maintenanceTypes)for(const s of g.subcategories)delete s.taskTemplateIds;
 return lib;
}
let cache:Row|undefined;
const master=()=>cache??=expandMaintenanceProgram();
const sections=()=>master().maintenanceTypes.flatMap((g:Row)=>g.subcategories.map((s:Row)=>({...s,categoryCode:g.code,color:g.color}))) as Row[];
const version=()=>String(master().catalogueVersion);
const V=()=>ROOT+'/versions/'+version();
const validCode=(x:unknown)=>{const c=str(x);if(!sections().some(s=>s.code===c))throw new HttpError(400,'Choose a valid maintenance subcategory.');return c;};
const validId=(x:unknown)=>{const id=str(x);if(!/^[0-9a-f-]{36}$/i.test(id))throw new HttpError(400,'Invalid internal task identifier.');return id;};
const summaries=()=>sections().map(s=>({code:s.code,label:s.name,category:s.categoryCode,color:s.color,active:true,selectable:false,activityCount:s.activities.length,taskCount:s.activities.reduce((n:number,a:Row)=>n+a.tasks.length,0)}));
const checksum=()=>hash(JSON.stringify(master()));
async function status(){
 const doc=await getDoc(ROOT),v=await getDoc(V()),stored=await listDocs(V()+'/subcategories');
 const expected=new Map(sections().map(s=>[s.code,JSON.stringify(s)]));
 const complete=stored.filter(d=>{const json=expected.get(d.id);return json!==undefined&&d.data.verified===true&&d.data.json===json&&d.data.sha256===hash(json);}).map(d=>d.id);
 const loaded=doc?.data.libraryVersion===version()&&doc.data.sha256===checksum()&&v?.data.verified===true&&complete.length===19;
 return {loaded,version:version(),status:'draft_not_authorized_for_execution',statistics:master().statistics,sha256:checksum(),subcategories:summaries(),seededSubcategories:complete};
}
async function seedSubcategory(code:string,actor:string){
 if(!await getDoc('module_workspaces/MNT'))throw new HttpError(409,'Initialize Maintenance Management first.');
 const s=sections().find(s=>s.code===code)!;
 const path=V()+'/subcategories/'+code,existing=await getDoc(path),json=JSON.stringify(s);
 if(existing){if(existing.data.sha256!==hash(json)||existing.data.json!==json||existing.data.verified!==true)throw new HttpError(409,'Stored draft differs from bundled version. Do not overwrite; use a new revision.');return {code,seeded:true};}
 if(Buffer.byteLength(json)>750000)throw new HttpError(400,'Subcategory exceeds safe document size; split the version.');
 const data={json,sha256:hash(json),verified:true,loadedAt:nowIso(),loadedBy:actor,taskCount:s.activities.reduce((n:number,a:Row)=>n+a.tasks.length,0)};
 if(!await commitChecked([{path,data,precondition:{exists:false}}])){const d=await getDoc(path);if(d?.data.json!==json||d.data.sha256!==data.sha256||d.data.verified!==true)throw new HttpError(409,'Seed conflict; retry.');}
 return {code,seeded:true};
}
async function finish(actor:string){
 const state=await status();if(state.loaded)return state;
 if(state.seededSubcategories.length!==19)throw new HttpError(409,'Seed and verify all 19 subcategories before completing the draft.');
 const root=await getDoc(ROOT),marker=await getDoc(V()),sha256=checksum();
 if(root&&root.data.sha256!==sha256||marker&&marker.data.sha256!==sha256)throw new HttpError(409,'A different controlled revision exists. No overwrite is allowed.');
 const writes=[];
 if(!marker)writes.push({path:V(),data:{libraryVersion:version(),sha256,verified:true,statistics:master().statistics,loadedAt:nowIso(),loadedBy:actor},precondition:{exists:false}});
 if(!root)writes.push({path:ROOT,data:{key:MNT_PROGRAM_KEY,title:'Universal Maintenance Program v2',description:'Controlled draft; technical and site safety approval required.',items:summaries(),version:2,libraryVersion:version(),sha256,controlled:true,updatedAt:nowIso()},precondition:{exists:false}});
 if(writes.length&&!await commitChecked(writes)&&!(await status()).loaded)throw new HttpError(409,'Publication marker conflict; retry.');
 return status();
}
export async function ensureMaintenanceProgramMaster(actor='SYSTEM_DEVELOPMENT_SEED'){
 if(!(await getDoc('module_workspaces/MNT')))return null;
 for(const s of sections())await seedSubcategory(s.code,actor);
 return finish(actor);
}
async function storedSection(code:string){
 const state=await status();if(!state.loaded)throw new HttpError(409,'Complete the draft seed first.');
 const d=await getDoc(V()+'/subcategories/'+code);
 if(!d||typeof d.data.json!=='string'||hash(d.data.json)!==d.data.sha256)throw new HttpError(409,'Subcategory integrity verification failed.');
 return JSON.parse(d.data.json) as Row;
}
const draftPath=(code:string,id:string)=>V()+'/subcategories/'+code+'/task_drafts/'+id;
async function taskDetail(code:string,id:string){
 const s=await storedSection(code),a=(s.activities as Row[]).find(a=>a.tasks.some((t:Row)=>t.id===id)),task=a?.tasks.find((t:Row)=>t.id===id);
 if(!task)throw new HttpError(404,'Task not found.');
 const d=await getDoc(draftPath(code,id));
 return {activity:a!.name,task:d?JSON.parse(str(d.data.json)):task,draftRevision:Number(d?.data.revision)||0,bundledVersion:task.version};
}
export const maintenanceProgramMasterRoutes={
 ...maintenanceProgramExternalRoutes,
 'POST /api/admin/mnt/program-v2/status':[staff('admin.mnt.program_v2.status','read',async()=>status())],
 'POST /api/admin/mnt/program-v2/seed-subcategory':[staff('admin.mnt.program_v2.seed_subcategory','write',async ctx=>seedSubcategory(validCode(ctx.body.code),ctx.uid))],
 'POST /api/admin/mnt/program-v2/finish':[staff('admin.mnt.program_v2.finish','write',async ctx=>{const r=await finish(ctx.uid);await audit([{category:'maintenance',action:'program_v2.draft_seed',actor:ctx.actor,meta:ctx.meta,target:{label:version()},details:'Verified 19 draft maintenance subcategories; not authorized for execution.'}]);return r;})],
 'POST /api/admin/mnt/program-v2/subcategory':[staff('admin.mnt.program_v2.subcategory','read',async ctx=>storedSection(validCode(ctx.body.code)))],
 'POST /api/admin/mnt/program-v2/task':[staff('admin.mnt.program_v2.task','read',async ctx=>taskDetail(validCode(ctx.body.code),validId(ctx.body.id)))],
 'POST /api/admin/mnt/program-v2/export':[staff('admin.mnt.program_v2.export','read',async()=>({json:JSON.stringify(master(),null,2),status:'bundled_draft'}))],
 'POST /api/admin/mnt/program-v2/save-task-draft':[staff('admin.mnt.program_v2.save_task_draft','write',async ctx=>{
   const code=validCode(ctx.body.code),id=validId(ctx.body.id),current=await taskDetail(code,id),path=draftPath(code,id);
   if(ctx.body.expectedRevision!==current.draftRevision)throw new HttpError(409,'Draft changed; reload.');
   const json=str(ctx.body.json);if(!json||Buffer.byteLength(json)>150000)throw new HttpError(400,'Task JSON must be 1–150,000 bytes.');
   let t:Row;try{t=JSON.parse(json);}catch{throw new HttpError(400,'Invalid task JSON.');}
   if(t.id!==id||t.version!==current.bundledVersion)throw new HttpError(400,'Do not change task identity or bundled version.');
   const p=master();const candidate={schemaVersion:p.schemaVersion,status:p.status,maintenanceTypes:p.maintenanceTypes.map((g:Row)=>({...g,subcategories:g.subcategories.map((s:Row)=>({...s,activities:s.code===code?[{id:uuid('draft-validation|'+id),name:current.activity,activityType:'Draft revision',tasks:[t]}]:[]}))}))};
   try{validateMaintenanceProgramDraft(candidate as Parameters<typeof validateMaintenanceProgramDraft>[0]);}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid task draft.');}
   const revision=current.draftRevision+1,old=await getDoc(path),data={json:JSON.stringify(t),sha256:hash(JSON.stringify(t)),revision,updatedAt:nowIso(),updatedBy:ctx.uid,executionAuthorized:false};
   if(Number(old?.data.revision||0)!==current.draftRevision||old&&!old.updateTime)throw new HttpError(409,'Draft changed; reload.');
   if(!await commitChecked([{path,data,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:path+'/revisions/'+revision,data,precondition:{exists:false}}]))throw new HttpError(409,'Draft changed; reload.');
   await audit([{category:'maintenance',action:'program_v2.task_draft_revision',actor:ctx.actor,meta:ctx.meta,target:{label:id},details:'Draft revision '+revision+'; no work authorization.'}]);
   return taskDetail(code,id);
 })]
};
