import {normalizeDisciplineRequirements} from '../src/shared/disciplineRequirements';
import {HttpError,getDoc,isObj,str,writeDoc,nowIso,type Obj} from './core';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {resolveMasterCodes,alignedTaskDecision,taskDisciplines,relevantTaskSkills,reconcileLiveSkills} from './assetPmMasterDefaults';
import {readCandidateActivityDetail} from './assetCatalogueV3';
import {loadSafetyHazardMaster} from './safHazardMaster';
import {allowedAt,audited,PERMS,requireAt,stableJson} from './scopeGuard';
import type {OrgContext} from './guards';
import {scoreMaintenanceRisk,type RiskMatrix} from './maintenanceTaskRisk';
const array=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const codes=(v:unknown):string[]=>Array.isArray(v)?v.map(str).filter(Boolean):[];
const label=(o:Obj)=>str(o.name)||str(o.label)||str(o.title)||str(o.code);
async function riskReferences(){
 const h=await loadSafetyHazardMaster();
 const lists=await Promise.all(['injuryNatures','hazardMitigations','controlMeasures'].map(async key=>{
 const doc=await getDoc('module_workspaces/SAF/metadata/'+key);
 const defaults=array(SAF_DEFAULT_LISTS.find(x=>x.key===key)?.items);
 return Array.isArray(doc?.data.items)?array(doc.data.items):defaults;
 }));
 const compact=(rows:Obj[])=>rows.filter(x=>x.active!==false&&x.selectable!==false).map(x=>({code:str(x.code),label:label(x),category:str(x.category),hierarchyCode:str(x.hierarchyCode)}));
 return {hazards:compact(array(h.hazards)),injuries:compact(lists[0]),mitigations:compact([...lists[1],...lists[2]])};
}
const validId=/^[A-Za-z0-9_-]{1,120}$/;
// Catalogue/assembly identities use the same bounded path-safe alphabet as PM configuration.
// Do not rewrite dots: the exact source key is required for both lookup and site overrides.
export const validCatalogueActivityIdentity=(v:string)=>/^[A-Za-z0-9_.-]{1,128}$/.test(v)&&v!=='.'&&v!=='..';
const path=(org:string,assembly:string,activity:string)=>'organizations/'+org+'/site_catalogue_activities/'+assembly+'~'+activity;
function ratings(v:unknown,matrix:RiskMatrix|null){
 if(!isObj(v)||!matrix)return null;
 const a=isObj(v.ratings)?v.ratings:isObj(v.factorRatings)?v.factorRatings:isObj(v.factors)?v.factors:v;
 const out:Record<string,number>={};
 for(const f of matrix.factors.filter(f=>f.enabled)){const n=Number(a[f.code]);if(!Number.isInteger(n)||n<1||n>f.max)return null;out[f.code]=n;}
 return out;
}
function score(v:unknown,matrix:RiskMatrix|null){const a=ratings(v,matrix);return a&&matrix?scoreMaintenanceRisk(matrix,a):null;}
function text(v:unknown,max:number){const s=str(v).trim();if(s.length>max)throw new HttpError(400,'Activity or risk text exceeds allowed length.');return s;}
function normalizeRisk(v:Obj,matrix:RiskMatrix|null){
 const initial=score(v.initialRatings,matrix),residual=score(v.residualRatings,matrix);
 if(v.initialRatings!=null&&!initial||v.residualRatings!=null&&!residual)throw new HttpError(400,'Complete valid ratings using the current site risk matrix.');
 if(residual&&!initial)throw new HttpError(400,'Initial risk is required before residual risk.');
 const mitigation=text(v.mitigation,4000);
 if(residual&&!mitigation)throw new HttpError(400,'Enter mitigation measures before rating residual risk.');
 return {id:text(v.id,120),hazardCodes:codes(v.hazardCodes),injuryCodes:codes(v.injuryCodes),mitigationCodes:codes(v.mitigationCodes),hazard:text(v.hazard,1000),injury:text(v.injury,2000),mitigation,exposure:text(v.exposure,2000),initialRatings:initial?.ratings??null,residualRatings:residual?.ratings??null,initial,residual,effective:initial,controlsVerified:false,sourceInitialScore:typeof v.sourceInitialScore==='number'?v.sourceInitialScore:null,sourceResidualScore:typeof v.sourceResidualScore==='number'?v.sourceResidualScore:null,sourceRiskCode:text(v.sourceRiskCode,120)};
}
function normalizeTasks(v:unknown,matrix:RiskMatrix|null){
 if(!Array.isArray(v)||v.length>150||v.some(x=>!isObj(x)))throw new HttpError(400,'Invalid tasks (maximum 150).');
 const ids=new Set<string>();
 return array(v).map((t,i)=>{
  const id=text(t.id,120),name=text(t.name,500);if(!validId.test(id)||ids.has(id)||!name)throw new HttpError(400,'Task identity and name required.');ids.add(id);
  if(!Array.isArray(t.risks)||t.risks.length>80||t.risks.some(x=>!isObj(x)))throw new HttpError(400,'Invalid task risk rows.');
  const riskIds=new Set<string>();
  const risks=array(t.risks).map(r=>{const row=normalizeRisk(r,matrix);if(!validId.test(row.id)||riskIds.has(row.id)||!row.hazard||!row.injury)throw new HttpError(400,'Each risk requires a unique ID, hazard and potential injury.');riskIds.add(row.id);return row;});
  const duration=Number(t.duration);if(!Number.isFinite(duration)||duration<0||duration>100000)throw new HttpError(400,'Invalid task duration.');
  return {id,name,sequence:i+1,duration,instructions:text(t.instructions,6000),disciplineRequirements:normalizeDisciplineRequirements(t.disciplineRequirements),requiredSkills:[...new Set(codes(t.requiredSkills))],decisionTree:alignedTaskDecision({...t,screeningHazardContext:risks.map(r=>[r.hazard,r.exposure].join(' ')).join(' ')}),risks,executionAuthorized:false};
 });
}
async function localActivity(ctx:OrgContext,assemblyId:string,activityCode:string){
 const base='organizations/'+ctx.orgId;
 const [doc,risk,hazardMaster,impacts,controls]=await Promise.all([getDoc(base+'/assembly_activities/'+assemblyId),getDoc(base+'/activity_risk_assessments/'+assemblyId+'_'+activityCode),loadSafetyHazardMaster(),getDoc('module_workspaces/SAF/metadata/impacts'),getDoc('module_workspaces/SAF/metadata/controlMeasures')]);
 const activity=array(doc?.data.items).find(a=>str(a.id)===activityCode);
 if(!activity)throw new HttpError(404,'Activity not found in this assembly.');
 const named=(rows:Obj[],code:string)=>{const row=rows.find(r=>str(r.code)===code);return row?label(row):code;};
 const hs=Array.isArray(risk?.data.hazards)?array(risk.data.hazards):array(risk?.data.rows).map(r=>({code:r.hazard,impacts:[{code:r.impact,controls:r.controls,initialRisk:r.before,residualRisk:r.after}]}));
 const riskRows=hs.flatMap(h=>array(h.impacts).map(im=>({hazard:named(array(hazardMaster.hazards),str(h.code)),injury:named(array(impacts?.data.items),str(im.code)),mitigation:codes(im.controls).map(c=>named(array(controls?.data.items),c)).join('; '),initialRisk:im.initialRisk,residualRisk:im.residualRisk})));
 return {activity,riskRows};
}
export async function readSiteCatalogueActivity(ctx:OrgContext,assemblyId:string,reference:Obj|null,activityCode:string){
 if(!validCatalogueActivityIdentity(assemblyId)||!validCatalogueActivityIdentity(activityCode))throw new HttpError(400,'Invalid activity identity.');
 const [d,local,old,matrixDoc,canTasks,canRisk,referenceOptions,disciplineDoc,skillDoc]=await Promise.all([reference?readCandidateActivityDetail(reference,activityCode):null,reference?null:localActivity(ctx,assemblyId,activityCode),getDoc(path(ctx.orgId,assemblyId,activityCode)),getDoc('organizations/'+ctx.orgId+'/saf/risk_matrix'),allowedAt(ctx,PERMS.activitiesEdit,assemblyId,'write'),allowedAt(ctx,PERMS.riskAssess,assemblyId,'write'),riskReferences(),getDoc('module_workspaces/MNT/metadata/disciplines'),getDoc('module_workspaces/HRM/metadata/skillsMaster')]);
 const matrix=(matrixDoc?.data.configuration??null) as unknown as RiskMatrix|null;
 const a=d?.activity??local?.activity??{};
 const disciplineOptions=array(disciplineDoc?.data.items).filter(x=>x.active!==false&&x.selectable!==false&&x.code!=='DIS-066').map(x=>({code:str(x.code),label:label(x)}));
 const liveSkills=array(skillDoc?.data.items).filter(x=>x.active!==false&&x.selectable!==false);
 const skillOptions=liveSkills.map(x=>({code:str(x.code),label:label(x),category:str(x.category),subcategory:str(x.subcategory)}));
 const sourceTasks=d?array(a.tasks).map((t,ti)=>({id:'T'+(ti+1),name:label(t)||str(t.action)||str(t.taskName)||'Task '+(ti+1),sequence:ti+1,duration:Number(t.estimatedDurationMinutes)||0,instructions:str(t.instructions)||str(t.description)||str(t.method)||str(t.taskDescription)||str(t.action)||str(t.procedure),disciplineRequirements:normalizeDisciplineRequirements(t.disciplineRequirements),requiredSkills:codes(t.requiredSkills),decisionTree:isObj(t.decisionTree)?t.decisionTree:alignedTaskDecision({...t,screeningAssemblyContext:label(a)}),executionAuthorized:false,
 risks:[...codes(t.riskProfileRefs).map((id,ri)=>{
 const r=d.risks.find(x=>x.code===id)||{},h=d.hazards.find(x=>x.profileCode===r.hazardProfileRef)||{};
 const initial=isObj(r.initialRisk)?r.initialRisk:{},residual=isObj(r.residualRiskIfControlsVerified)?r.residualRiskIfControlsVerified:{};
 const before=score(initial,matrix),after=score(residual,matrix);
 const refs=isObj(r.safetyReferences)?r.safetyReferences:{};
 return {id:'R'+(ri+1),hazardCodes:codes(refs.hazardCodes),injuryCodes:codes(refs.injuryCodes),mitigationCodes:codes(refs.mitigationCodes),hazard:label(h)||str(r.hazardProfileRef),injury:array(h.candidateInjuries).filter(i=>codes(r.injuryCodes).includes(str(i.injuryCode))).map(label).join('; ')||codes(r.injuryCodes).join('; '),mitigation:array(h.candidateMitigations).filter(c=>codes(r.mitigationCodes).includes(str(c.mitigationCode))).map(label).join('; ')||codes(r.mitigationCodes).join('; '),exposure:str(r.exposureScenario),initialRatings:before?.ratings??null,residualRatings:after?.ratings??null,initial:before,residual:after,effective:before,controlsVerified:false,sourceInitialScore:typeof initial.score==='number'?initial.score:null,sourceResidualScore:typeof residual.score==='number'?residual.score:null,sourceRiskCode:id};
 }),...array(t.risks).map((r,ri)=>({id:'FMEA-R'+(ri+1),hazardCodes:codes(r.hazardCodes),injuryCodes:codes(r.injuryCodes),mitigationCodes:codes(r.mitigationCodes),hazard:str(r.hazard),injury:str(r.potentialInjury)||str(r.injury),mitigation:str(r.mitigation),exposure:str(r.exposure)||str(r.hazard),initialRatings:null,residualRatings:null,initial:null,residual:null,effective:null,controlsVerified:false,sourceInitialScore:null,sourceResidualScore:null,sourceRiskCode:str(t.code)+'-R'+(ri+1),referenceReviewRequired:true}))]})):local?.riskRows.length?[{id:'T1',name:'Activity risk assessment',sequence:1,duration:0,instructions:str(a.instructions),executionAuthorized:false,risks:local.riskRows.map((r,i)=>{const initial=score(r.initialRisk,matrix),residual=score(r.residualRisk,matrix);return {id:'R'+(i+1),hazard:r.hazard,injury:r.injury,mitigation:r.mitigation,exposure:'',initialRatings:initial?.ratings??null,residualRatings:residual?.ratings??null,initial,residual,effective:initial,controlsVerified:false,sourceInitialScore:null,sourceResidualScore:null,sourceRiskCode:''};})}]:[];
 const stored=Array.isArray(old?.data.tasks)?array(old.data.tasks):null;
 const tasks=stored?stored.map(t=>({...t,risks:array(t.risks).map(r=>({...r,initial:score(r.initialRatings,matrix),residual:score(r.residualRatings,matrix),effective:score(r.initialRatings,matrix),controlsVerified:false}))})):sourceTasks;
 const alignedTasks=array(tasks).map(t=>({...t,requiredSkills:(()=>{const existing=reconcileLiveSkills(codes(t.requiredSkills),liveSkills).codes;return stored&&existing.length?existing:reconcileLiveSkills([...existing,...relevantTaskSkills(t,a)],liveSkills).codes;})(),disciplineRequirements:normalizeDisciplineRequirements(Array.isArray(t.disciplineRequirements)&&t.disciplineRequirements.length?t.disciplineRequirements:taskDisciplines(t,a)).filter(r=>disciplineOptions.some(x=>x.code===r.code)),decisionTree:!stored&&isObj(t.decisionTree)?t.decisionTree:alignedTaskDecision({...t,screeningAssemblyContext:label(a),screeningHazardContext:array(t.risks).map(r=>[str(r.hazard),str(r.exposure)].join(' ')).join(' ')}),risks:array(t.risks).map(r=>{const resolve=(key:string,field:string,options:Obj[])=>resolveMasterCodes(codes(r[key]).length?codes(r[key]):[str(r[field])],options).codes;const hazardCodes=resolve('hazardCodes','hazard',referenceOptions.hazards),injuryCodes=resolve('injuryCodes','injury',referenceOptions.injuries),mitigationCodes=resolve('mitigationCodes','mitigation',referenceOptions.mitigations);return {...r,hazardCodes,injuryCodes,mitigationCodes,referenceReviewRequired:!hazardCodes.length||!injuryCodes.length||!mitigationCodes.length};})}));
 return {matrixVersion:Number(matrix?.version)||0,referenceOptions,disciplineOptions,skillOptions,activityCode,assemblyId,name:str(old?.data.name)||label(a),description:old?str(old.data.description):str(a.description),expectedEndState:old?str(old.data.expectedEndState):str(a.expectedEndState),tasks:alignedTasks,matrix,revision:Number(old?.data.revision)||0,canTasks,canRisk,adopted:true,executionAuthorized:false};
}
export async function saveSiteCatalogueActivity(ctx:OrgContext,assemblyId:string,reference:Obj|null,activityCode:string){
 const current=await readSiteCatalogueActivity(ctx,assemblyId,reference,activityCode);
 if(!current.canTasks&&!current.canRisk)throw new HttpError(403,'Site activity or safety assessment edit rights are required.');
 if(Number(ctx.body.revision)!==current.revision)throw new HttpError(409,'Activity changed. Reload before saving.');
 if(Number(ctx.body.matrixVersion??0)!==Number(current.matrix?.version??0))throw new HttpError(409,'Site risk matrix changed. Reload before saving.');
 const tasks=normalizeTasks(ctx.body.tasks,current.matrix).map(t=>({...t,risks:t.risks.map(r=>{const source=array(current.tasks).find(x=>x.id===t.id);const original=array(source?.risks).find(x=>x.id===r.id);const refs=current.referenceOptions;const chosen=(selected:string[],items:{code:string;label:string}[])=>{if(selected.some(code=>!items.some(i=>i.code===code)))throw new HttpError(400,'Choose active SAF reference codes.');return selected.map(code=>items.find(i=>i.code===code)!.label).join('; ');};
 const hazard=chosen(r.hazardCodes,refs.hazards),injury=chosen(r.injuryCodes,refs.injuries),mitigation=chosen(r.mitigationCodes,refs.mitigations);
 if((!hazard||!injury||!mitigation)&&(!original||str(original.hazard)!==r.hazard||str(original.injury)!==r.injury||str(original.mitigation)!==r.mitigation))throw new HttpError(400,'Select hazard, injury and mitigation references from the SAF master. Existing unmapped legacy text is retained for review.');
 return {...r,hazard:original&&stableJson(original.hazardCodes)===stableJson(r.hazardCodes)&&str(original.hazard)===r.hazard?r.hazard:hazard||r.hazard,injury:original&&stableJson(original.injuryCodes)===stableJson(r.injuryCodes)&&str(original.injury)===r.injury?r.injury:injury||r.injury,mitigation:original&&stableJson(original.mitigationCodes)===stableJson(r.mitigationCodes)&&str(original.mitigation)===r.mitigation?r.mitigation:mitigation||r.mitigation,referenceReviewRequired:!hazard||!injury||!mitigation,sourceInitialScore:typeof original?.sourceInitialScore==='number'?original.sourceInitialScore:null,sourceResidualScore:typeof original?.sourceResidualScore==='number'?original.sourceResidualScore:null,sourceRiskCode:str(original?.sourceRiskCode)};})}));
 if(tasks.some(t=>t.requiredSkills.some(code=>!current.skillOptions.some(s=>s.code===code))))throw new HttpError(400,'Choose active HR skill references.');
 if(tasks.some(t=>t.disciplineRequirements.some(r=>!current.disciplineOptions.some(x=>x.code===r.code))))throw new HttpError(400,'Select active individual discipline codes.');
 const name=text(ctx.body.name,500),description=text(ctx.body.description,6000),expectedEndState=text(ctx.body.expectedEndState,6000);
 if(!name)throw new HttpError(400,'Activity name is required.');
 const taskShape=(ts:unknown)=>array(ts).map(t=>({id:t.id,name:t.name,duration:t.duration,instructions:t.instructions,requiredSkills:codes(t.requiredSkills).sort(),disciplineRequirements:normalizeDisciplineRequirements(t.disciplineRequirements)}));
 const riskShape=(ts:unknown)=>array(ts).filter(t=>array(t.risks).length||Object.keys(alignedTaskDecision(t).answers).length).map(t=>({id:t.id,decisionAnswers:alignedTaskDecision(t).answers,risks:array(t.risks).map(r=>({id:r.id,hazard:r.hazard,injury:r.injury,mitigation:r.mitigation,hazardCodes:r.hazardCodes,injuryCodes:r.injuryCodes,mitigationCodes:r.mitigationCodes,exposure:r.exposure,initialRatings:r.initialRatings,residualRatings:r.residualRatings}))}));
 if(!current.canTasks&&(name!==current.name||description!==current.description||expectedEndState!==current.expectedEndState||stableJson(taskShape(tasks))!==stableJson(taskShape(current.tasks))))throw new HttpError(403,'Maintenance activity edit rights are required to change tasks.');
 if(!current.canRisk&&stableJson(riskShape(tasks))!==stableJson(riskShape(current.tasks)))throw new HttpError(403,'Safety assessment edit rights are required to change risk rows.');
 const p=path(ctx.orgId,assemblyId,activityCode),old=await getDoc(p);
 if((Number(old?.data.revision)||0)!==current.revision)throw new HttpError(409,'Activity changed. Reload.');
 const saved=await writeDoc(p,{name,description,expectedEndState,tasks,matrixVersion:current.matrixVersion,revision:current.revision+1,sourceReference:reference,activityCode,assemblyId,adopted:true,executionAuthorized:false,updatedAt:nowIso(),updatedBy:ctx.uid},old?{updateTime:old.updateTime}:{exists:false});
 if(!saved)throw new HttpError(409,'Concurrent activity edit. Reload.');
 await audited(ctx,'saf.site_catalogue_activity.save',assemblyId,{activityCode,revision:current.revision+1,taskCount:tasks.length,executionAuthorized:false});
 return {ok:true,revision:current.revision+1};
}
