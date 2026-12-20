// Asset Engineering Library as the maintenance catalogue.
//
// Structure assemblies link to the library with a reference {source:'ael', assetCode, assemblyCode, ...}. Every consumer
// (maintenance assessment, preventive maintenance, assembly activities, site activity safety, equipment safety
// energy defaults, the inherited-defaults panel) reads the same active, checksum-verified library release from the
// database through this adapter, in the activity/task/risk shape those consumers already validate.
//
// Rules:
//  - Reads only the active verified release (activeEngineeringRelease + readReleaseAssembly). There is no bundled
//    fallback at runtime; an unsynchronized library fails closed with 503.
//  - The reference never pins a release: the approved active release is the single reference. Each adoption records
//    the release id it used, so history stays traceable after a later release.
//  - Nothing here authorizes execution (executionAuthorized:false everywhere).
import {HttpError,isObj,str,type Obj} from './core';
import {activeEngineeringRelease,readReleaseAssembly,readReleaseHeader} from './assetEngineeringLibrary';
import {isolationReview} from './catalogueIsolationReview';
import {catalogueSafetySummary,holdIsolation} from './catalogueSafety';
import {alignedTaskDecision,authoredTaskSkills,nonPeriodicRecurrence,mergeSkillRequirements,ASSET_PM_SCHEMA_VERSION} from './assetPmMasterDefaults';
import {HR_SKILL_EXPANDED} from './hrSkillsExpanded';
import {MAINTENANCE_PROGRAM_V2} from '../src/shared/maintenanceProgramClassification';
import {CANDIDATE_CODE} from './assetEngineeringExtension';
import {liveCatalogueSkills,candidateActivityIndex,candidateActivityDetail,candidateAssemblyDefaults,candidateEnergyDefaults} from './libraryStandardTypes';

export const AEL_SOURCE='ael';
export const isLibraryReference=(r:unknown):boolean=>isObj(r)&&r.source===AEL_SOURCE;
const CODE=/^AEL-[A-Z0-9-]{2,40}$/;
/** Fully written assemblies (AEL-…) or standard assembly types (ASM-T-nnnn). */
export const isCandidateReference=(r:unknown)=>isObj(r)&&r.source===AEL_SOURCE&&CANDIDATE_CODE.test(str(r.assemblyCode));
const arr=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const strs=(v:unknown):string[]=>Array.isArray(v)?v.map(x=>str(x)).filter(Boolean):[];
const uniq=<T,>(a:T[])=>[...new Set(a)];

// Reference frequencies (MNT maintenanceFrequencies) to the PM recurrence units (MNT pmFrequencyUnits).
const FREQ:Record<string,[string,number]>={'FRQ-001':['shift',1],'FRQ-002':['day',1],'FRQ-003':['week',1],'FRQ-004':['week',2],'FRQ-005':['month',1],'FRQ-006':['month',3],'FRQ-007':['month',6],'FRQ-008':['year',1],'FRQ-009':['year',2],'FRQ-010':['year',3],'FRQ-011':['year',5],
 'FRQ-016':['operating_hour',100],'FRQ-017':['operating_hour',250],'FRQ-018':['operating_hour',500],'FRQ-019':['operating_hour',1000],'FRQ-020':['operating_hour',2000]};
const MODE:Record<string,string>={CHECK:'check',DO:'do',CHECK_AND_DO:'check_do'};
const RUN_STATES=new Set(['RUNNING','NO_INTERVENTION']);
/** MNT riskLevels from the library's highest initial score (default matrix bands). */
export function riskLevelOf(score:number){return score>100?'RIS-001':score>50?'RIS-002':score>20?'RIS-003':score>0?'RIS-004':'RIS-005';}
export function frequencyOf(code:string,label:string){
 const f=FREQ[code];
 return f?{unit:f[0],cycleLength:f[1],label,source:'engineering_library',planningOnly:false}:null;
}
const ratings=(r:unknown)=>isObj(r)?{P:Number(r.P),S:Number(r.S),E:Number(r.E),A:Number(r.A)}:null;

/** Active release header (index + assembly summaries), cached per release id. */
export async function activeLibrary(){
 const releaseId=await activeEngineeringRelease();
 const h=await readReleaseHeader(releaseId);
 return {releaseId,libraryVersion:str(h.libraryVersion),index:h.index as Obj,assemblies:arr(h.assemblies),candidates:arr(h.candidates)};
}
export async function libraryAssets(){
 const lib=await activeLibrary(),names=new Map(lib.assemblies.map(a=>[str(a.code),a]));
 return {releaseId:lib.releaseId,libraryVersion:lib.libraryVersion,sectors:arr(lib.index.sectors).map(s=>({code:str(s.code),name:str(s.name)})),
  assets:arr(lib.index.assets).map(a=>({code:str(a.code),name:str(a.name),assetGroup:str(a.assetGroup),sectors:strs(a.sectors),aliases:strs(a.aliases),description:str(a.description),
   assemblies:arr(a.assemblies).map((x,i)=>({sequence:i+1,assemblyCode:str(x.assemblyCode),role:str(x.role),quantity:str(x.quantity),name:str(names.get(str(x.assemblyCode))?.name),family:str(names.get(str(x.assemblyCode))?.family)}))})),
  assemblies:[...lib.assemblies.map(a=>({code:str(a.code),name:str(a.name),family:str(a.family),status:str(a.status),sectors:strs(a.sectors),statistics:isObj(a.statistics)?a.statistics:{}})),
   ...lib.candidates.map(a=>({code:str(a.code),name:str(a.name),family:str(a.family),status:'CANDIDATE',sectors:[] as string[],statistics:isObj(a.statistics)?a.statistics:{}}))]};
}

// ---------------------------------------------------------------------------------------------------------------
// Matching: suggest a library asset or assembly for free text (equipment class name, node name). Advisory only.
// ---------------------------------------------------------------------------------------------------------------
const STOP=new Set(['and','the','for','with','set','unit','system','assembly','equipment','of','type','general','other','industrial','plant']);
const words=(s:string)=>uniq(s.toLowerCase().replace(/[^a-z0-9 ]+/g,' ').split(/\s+/).map(w=>w.replace(/(ies)$/,'y').replace(/([^s])s$/,'$1')).filter(w=>w.length>2&&!STOP.has(w)));
export function matchScore(query:string,candidate:string){
 const q=words(query),c=new Set(words(candidate));
 if(!q.length||!c.size)return 0;
 const hit=q.filter(w=>c.has(w)||[...c].some(x=>x.length>4&&w.length>4&&(x.startsWith(w)||w.startsWith(x)))).length;
 return Math.round(100*hit/Math.max(q.length,Math.min(c.size,q.length+1)));
}
export function rankMatches<T extends {name:string;aliases?:string[];family?:string;assetGroup?:string}>(query:string,items:T[],limit=5){
 return items.map(i=>({item:i,score:Math.max(matchScore(query,i.name),...(i.aliases||[]).map(a=>matchScore(query,a)),Math.round(0.7*matchScore(query,[i.family||i.assetGroup||'',i.name].join(' '))))}))
  .filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.item.name.localeCompare(b.item.name)).slice(0,limit);
}

// ---------------------------------------------------------------------------------------------------------------
// Conversion to the consumer shape (activity → tasks → risk scenarios → hazard profiles).
// ---------------------------------------------------------------------------------------------------------------
function stepsText(t:Obj){
 return arr(t.steps).map((s,i)=>(i+1)+'. '+(str(s.title)?str(s.title)+': ':'')+str(s.instruction)+(s.holdPoint===true?' [HOLD POINT]':'')+(str(s.expectedResult)?' → '+str(s.expectedResult):'')).join('\n');
}
function disciplines(codes:string[]){return codes.map((code,i)=>({code,requirement:i===0?'M':'D'}));}
function taskTree(t:Obj,assemblyName:string){
 const d=isObj(t.decision)?t.decision:{},answers=isObj(d.answers)?d.answers as Record<string,string>:{},verdict=isObj(d.verdict)?d.verdict:{};
 const base=alignedTaskDecision({name:str(t.name),decisionTree:{answers},energySourceCodes:strs(t.energySourceCodes),screeningAssemblyContext:assemblyName}) as Obj;
 const draft=isObj(base.draftReview)?base.draftReview:{};
 return {...base,source:'engineering_library',verdict,draftReview:{...draft,method:'engineering_library',methodBasis:'authored_library_answers',proposedAnswers:answers,proposedClassCode:str(verdict.code),routingClassCode:str(verdict.code),proposedConclusion:str(verdict.reason),conclusionStatus:verdict.complete===true?'proposed':'review_required',additionalClassCodes:uniq([...strs(d.additionalClasses),...strs(t.additionalClassCodes)])}};
}
export function libraryActivityShape(asm:Obj,act:Obj,releaseId:string,libraryVersion:string,liveSkills:Obj[]=HR_SKILL_EXPANDED as unknown as Obj[]){
 const tasks=arr(act.tasks).sort((a,b)=>Number(a.sequence)-Number(b.sequence));
 const states=uniq(tasks.map(t=>str(t.machineState)));
 const pm=str(act.categoryCode)==='MT02',statutory=str(act.subcategoryCode)==='MT02.05';
 const frequencyCode=str(act.frequencyCode),frequencyLabel=str(act.frequencyLabel);
 const interval=pm?frequencyOf(frequencyCode,frequencyLabel):null;
 const freq=interval&&statutory?{...interval,planningOnly:true,basis:'Reference interval only. Verify applicability and the site register before activation.'}:interval;
 const recurrence=pm?nonPeriodicRecurrence(frequencyCode)||(freq?{kind:freq.unit==='operating_hour'?'operating_hour':'calendar',referenceCode:frequencyCode,reviewRequired:statutory}:{kind:'review',referenceCode:frequencyCode,reviewRequired:true}):null;
 const risks:Obj[]=[],hazards:Obj[]=[];
 const metadataIssues:string[]=[];
 const outTasks=tasks.map(t=>{
  const skills=authoredTaskSkills(t,act,asm,liveSkills);
  if(!skills.requiredSkills.length||skills.unmappedSkillReferences.length)metadataIssues.push(str(t.code)+' has missing or inactive HR skill references.');
  const tree=taskTree(t,str(asm.name));
  const isolation=str(t.machineState)==='STOPPED_ISOLATED'?strs(t.energySourceCodes):[];
  const review=isolationReview(asm,t,str(t.machineState),str(tree.verdict.code),isolation);
  const issue=review?.reason||'';
  // The authored source remains intact. Replace conflicting generic isolation instructions
  // in the maintenance view with a planning hold and preserve all phase durations.
  const steps=arr(t.steps).map(step=>review&&step.phase==='ISOLATE'?{...step,critical:true,holdPoint:true,
   instruction:'Planning hold. '+review.reason,expectedResult:'Independent method review recorded. No authorization to execute.'}:step);
  if(issue)metadataIssues.push(str(t.code)+' '+issue);
  const rows=arr(t.risks);
  for(const r of rows){
   const controls=arr(r.mitigations);
   risks.push({code:str(r.code),hazardProfileRef:str(r.code),exposureScenario:str(r.exposure),consequence:str(r.consequence),energySourceCode:str(r.energySourceCode),impactCode:str(r.impactCode),
    initialRisk:ratings(r.initial),residualRiskIfControlsVerified:ratings(r.residual),effectiveResidualRiskIfNotVerified:ratings(r.initial),injuryCodes:strs(r.injuryCodes),mitigationCodes:controls.map(c=>str(c.controlCode)),
    safetyReferences:{hazardCodes:[str(r.hazardCode)].filter(Boolean),injuryCodes:strs(r.injuryCodes),mitigationCodes:controls.map(c=>str(c.controlCode)),energySourceCodes:[str(r.energySourceCode)].filter(Boolean),impactCodes:[str(r.impactCode)].filter(Boolean)},
    controls:controls.map(c=>({sequence:c.sequence,code:str(c.controlCode),label:str(c.controlLabel),hierarchyCode:str(c.hierarchyCode),instruction:str(c.instruction),verification:str(c.verification),critical:c.critical===true,scoreAfterClosure:c.scoreAfterClosure}))});
   hazards.push({profileCode:str(r.code),code:str(r.hazardCode),name:str(r.hazardLabel),category:str(r.hazardCategory),energySourceCode:str(r.energySourceCode),energySourceLabel:str(r.energySourceLabel),
    injuries:strs(r.injuryCodes).map((c,i)=>({injuryCode:c,code:c,name:strs(r.injuryLabels)[i]||c})),
    mitigations:controls.map(c=>({mitigationCode:str(c.controlCode),code:str(c.controlCode),name:str(c.controlLabel)+(str(c.instruction)?' — '+str(c.instruction):''),hierarchyCode:str(c.hierarchyCode)}))});
  }
  return {code:str(t.code),sequence:Number(t.sequence)||0,name:str(t.name),scope:str(t.objective),instructions:stepsText({steps}),steps,...(review?{isolationReview:review}:{}),completionEvidence:strs(t.acceptanceCriteria).join('; '),acceptanceCriteria:strs(t.acceptanceCriteria),expectedEndState:str(t.expectedEndState),
   machineState:str(t.machineState),estimatedDurationMinutes:Number(t.durationMinutes)||0,durationBasis:str(t.durationBasis),crew:Number(t.crew)||1,disciplineRequirements:disciplines(strs(t.disciplineCodes)),primaryDisciplineCode:strs(t.disciplineCodes)[0]||'',...skills,competencies:strs(t.competencies),
   energySourceCodes:strs(t.energySourceCodes),isolationEnergySourceCodes:isolation,isolationReviewRequired:!!issue,ppeCodes:strs(t.ppeCodes),permitCodes:strs(isObj(t.decision)?(t.decision as Obj).permits:[]),tools:strs(t.tools),spares:arr(t.spares),measurements:arr(t.measurements),followUp:arr(t.followUp),
   decisionTree:holdIsolation(tree,issue),riskProfileRefs:rows.map(r=>str(r.code)),maxInitialScore:Number(t.maxInitialScore)||0,maxResidualScore:Number(t.maxResidualScore)||0,executionAuthorized:false};
 });
 const skillRequirements=mergeSkillRequirements(outTasks.flatMap(t=>t.skillRequirements));
 const maxInitial=Number(act.maxInitialScore)||0;
 const activity={code:str(act.code),name:str(act.name),description:str(act.objective),objective:str(act.objective),nature:str(act.nature),trigger:str(act.trigger),
  maintenanceCategoryCode:str(act.categoryCode),maintenanceSubcategoryCode:str(act.subcategoryCode),categoryName:str(act.categoryName),subcategoryName:str(act.subcategoryName),activityTypeCode:str(act.activityTypeCode),activityTypeName:str(act.activityTypeName),
  frequency:freq,frequencyCode,frequencyLabel,recurrence,machineState:states.length&&states.every(s=>RUN_STATES.has(s))?'run':'non_run',libraryMachineStates:states,
  pmActivityMode:str(act.nature)==='CHECK'?'check':'execute',activityModeCode:MODE[str(act.nature)]||'do',expectedEndState:str(outTasks.at(-1)?.expectedEndState)||str(act.objective),
  riskLevelCode:riskLevelOf(maxInitial),riskLevelBasis:'Highest initial task risk score '+maxInitial+' (engineering library)',maxInitialScore:maxInitial,maxResidualScore:Number(act.maxResidualScore)||0,
  governingClass:str(act.governingClass),taskClasses:strs(act.taskClasses),permits:uniq([...strs(act.permits),...outTasks.flatMap(t=>t.permitCodes)]),addressesFailureModes:strs(act.addressesFailureModes),
  disciplineRequirements:disciplines(strs(act.disciplineCodes)),primaryDisciplineCode:strs(act.disciplineCodes)[0]||'',requiredSkills:skillRequirements.map(r=>r.code),skillRequirements,
  unmappedSkillReferences:uniq(outTasks.flatMap(t=>t.unmappedSkillReferences)),energySourceCodes:strs(act.energySourceCodes),energySourceLabels:strs(act.energySourceLabels),energyFamilies:[],
  estimatedDurationMinutes:Number(act.durationMinutes)||outTasks.reduce((n,t)=>n+t.estimatedDurationMinutes,0),statutoryInspectionCode:str(act.subcategoryCode)==='MT02.05'?str(act.code):'',
  tasks:outTasks,isolationReviewRequired:outTasks.some(t=>t.isolationReviewRequired),determination:{complete:!metadataIssues.length,source:'engineering_library',skills:{activity:skillRequirements.length,tasksWithSkills:outTasks.filter(t=>t.requiredSkills.length).length,tasks:outTasks.length}},metadataIssues,defaultsReviewRequired:metadataIssues.length>0,
  library:{releaseId,libraryVersion,assemblyCode:str(asm.code),activityCode:str(act.code)},executionAuthorized:false as const};
 return {activity,risks,hazards};
}

async function libraryAssembly(reference:Obj){
 const code=str(reference.assemblyCode);
 if(!CODE.test(code))throw new HttpError(409,'The assembly is not linked to a valid engineering library assembly.');
 const lib=await activeLibrary();
 if(!lib.assemblies.some(a=>str(a.code)===code))throw new HttpError(409,'The linked library assembly '+code+' is not in the active library release. Re-link the assembly.');
 return {lib,asm:await readReleaseAssembly(lib.releaseId,code)};
}
const classificationLabels=new Map(MAINTENANCE_PROGRAM_V2.flatMap(g=>[[g.code,g.name],...g.subcategories.map(s=>[s.code,s.name])] as Array<[string,string]>));

/** Compact activity index for the MNT, PM and SAF registers (one item shape for every catalogue source). */
export async function libraryActivityIndex(refs:Array<{assemblyId:string;assemblyName:string;reference:Obj}>,includeTaskPreview=false){
 const out:Obj[]=[...await candidateActivityIndex(refs.filter(r=>isCandidateReference(r.reference)),includeTaskPreview)];
 for(const ref of refs.filter(r=>isLibraryReference(r.reference)&&!isCandidateReference(r.reference))){
  const [{lib,asm},skills]=await Promise.all([libraryAssembly(ref.reference),liveCatalogueSkills()]);
  for(const act of arr(asm.activities)){
   const {activity:a,risks}=libraryActivityShape(asm,act,lib.releaseId,lib.libraryVersion,skills);
   out.push({id:ref.assemblyId+'|'+a.code,assemblyId:ref.assemblyId,assemblyName:ref.assemblyName,activityCode:a.code,name:a.name,categoryCode:a.maintenanceCategoryCode,subcategoryCode:a.maintenanceSubcategoryCode,
    category:classificationLabels.get(a.maintenanceCategoryCode)||a.categoryName,subcategory:classificationLabels.get(a.maintenanceSubcategoryCode)||a.subcategoryName,disciplineCode:a.primaryDisciplineCode,disciplineRequirements:a.disciplineRequirements,skillCodes:a.requiredSkills,unmappedSkillReferences:a.unmappedSkillReferences,
    frequency:a.frequency,frequencyReview:null,recurrence:a.recurrence,frequencyCode:a.frequencyCode,trigger:a.trigger,machineState:a.machineState,pmActivityMode:a.pmActivityMode,expectedEndState:a.expectedEndState,riskLevelCode:a.riskLevelCode,riskLevelBasis:a.riskLevelBasis,decisionTree:null,activityModeCode:a.activityModeCode,
    energySourceCodes:a.energySourceCodes,statutoryInspectionCode:a.statutoryInspectionCode,legalReference:'',defaultsReviewRequired:a.defaultsReviewRequired,pmSchemaVersion:ASSET_PM_SCHEMA_VERSION,...catalogueSafetySummary(a),nature:a.nature,duration:a.estimatedDurationMinutes,durationUnitCode:'DUR-001',durationQuantity:a.estimatedDurationMinutes,
    durationText:a.estimatedDurationMinutes+' min',durationBasis:'engineering library',energyFamilies:[],determinationComplete:a.determination.complete,taskCount:a.tasks.length,
    ...(includeTaskPreview?{taskPreview:a.tasks.map((t,i)=>({sequence:i+1,name:t.name,durationMinutes:t.estimatedDurationMinutes}))}:{}),
    riskCount:risks.length,objective:a.objective,activityTypeName:a.activityTypeName,frequencyLabel:a.frequencyLabel,maxInitialScore:a.maxInitialScore,maxResidualScore:a.maxResidualScore,source:AEL_SOURCE,libraryReleaseId:lib.releaseId,executionAuthorized:false as const});
  }
 }
 return out;
}
export async function libraryActivityDetail(reference:Obj,activityCode:string):Promise<Obj&{activity:Obj;risks:Obj[];hazards:Obj[];version:string;executionAuthorized:false}>{
 if(isCandidateReference(reference))return candidateActivityDetail(reference,activityCode);
 const [{lib,asm},skills]=await Promise.all([libraryAssembly(reference),liveCatalogueSkills()]);
 const act=arr(asm.activities).find(a=>str(a.code)===activityCode);
 if(!act)throw new HttpError(404,'Activity is not defined for this library assembly.');
 const shaped=libraryActivityShape(asm,act,lib.releaseId,lib.libraryVersion,skills);
 // version is the verified release id: it is a path-safe identity and pins the adopted source for later verification.
 return {...shaped,version:lib.releaseId,libraryVersion:lib.libraryVersion,releaseId:lib.releaseId,assemblyCode:str(asm.code),executionAuthorized:false as const};
}
/** Inherited-defaults panel: the linked assembly with all activities, tasks, risks and hazards. */
export async function libraryAssemblyDefaults(reference:Obj):Promise<Obj>{
 if(isCandidateReference(reference))return candidateAssemblyDefaults(reference);
 const [{lib,asm},skills]=await Promise.all([libraryAssembly(reference),liveCatalogueSkills()]);
 const shaped=arr(asm.activities).map(a=>libraryActivityShape(asm,a,lib.releaseId,lib.libraryVersion,skills));
 const mappingCode=str(reference.mappingCode)||str(asm.code);
 const {activities:_a,failureModes,...header}=asm;
 return {available:true,source:AEL_SOURCE,version:'Engineering library '+lib.libraryVersion,libraryVersion:lib.libraryVersion,releaseId:lib.releaseId,pinned:false,selectedMappingCode:mappingCode,
  assemblies:[{code:mappingCode,name:str(asm.name),assemblyTypeCode:str(asm.code),family:str(asm.family)}],coverage:isObj(asm.statistics)?(asm.statistics as Obj).coverage??null:null,
  assembly:{...header,failureModes:arr(failureModes).map(f=>({code:f.code,component:f.component,mode:f.mode,mechanism:f.mechanism,rpn:f.rpn,criticality:f.criticality}))},
  classification:MAINTENANCE_PROGRAM_V2.map(g=>({code:g.code,name:g.name,subcategories:g.subcategories.map(s=>({code:s.code,name:s.name}))})),
  activities:shaped.map(s=>s.activity),risks:shaped.flatMap(s=>s.risks),hazards:shaped.flatMap(s=>s.hazards),executionAuthorized:false as const};
}
/** Hazardous energy defaults of linked library assemblies (SAF hazardousEnergy codes). */
export async function libraryEnergyDefaults(refs:Obj[]){
 const lib=refs.filter(isLibraryReference);
 const candidates=lib.filter(isCandidateReference).map(r=>str(r.assemblyCode));
 const codes=new Set(lib.filter(r=>!isCandidateReference(r)).map(r=>str(r.assemblyCode)));
 const authored=codes.size?(await activeLibrary()).assemblies.filter(a=>codes.has(str(a.code))).flatMap(a=>strs(a.energySourceCodes)):[];
 return uniq([...authored,...await candidateEnergyDefaults(candidates)]);
}
/** A new library reference for a structure assembly. */
export function libraryReference(assetCode:string,assemblyCode:string,role:string,sequence:number,uid:string,releaseId:string,at:string,classMapping?:{classCode:string;mappingCode:string}){
 return {source:AEL_SOURCE,assetCode,assemblyCode,role,...(classMapping?{classCode:classMapping.classCode,mappingCode:classMapping.mappingCode}:{mappingCode:(assetCode||'AEL')+'/'+assemblyCode+'/'+String(sequence).padStart(2,'0')}),
  linkedReleaseId:releaseId,linkedAt:at,linkedBy:uid,reviewRequired:true,executionAuthorized:false};
}
