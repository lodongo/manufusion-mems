// Standard assembly types of the Asset Engineering Library (ASM-T-nnnn).
//
// Standard types carry broad activities and tasks. At read time they pass through the shared enrichment
// (assetPmMasterDefaults: disciplines, skills, durations, recurrence, energy and SAF decision proposals) and are
// aligned with the live MNT, HRM and SAF reference lists. The source is the active
// verified library release in the database; there is no other copy. Nothing here authorizes execution.
import {normalizeDisciplineRequirements,primaryDiscipline} from '../src/shared/disciplineRequirements';
import {assetEnergyDefaults,enrichAssetActivity,skillRequirementsOf,mergeSkillRequirements,statutoryActivitiesForAssembly,canonicalRiskReferences,reconcileLiveSkills,ASSET_PM_SCHEMA_VERSION} from './assetPmMasterDefaults';
import {catalogueSafetySummary} from './catalogueSafety';
import {TASK_QUESTIONS} from './safTaskDecision';
import {DEFAULT_MODULE_METADATA} from './moduleDefaults';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {validDuration,durationText} from '../src/shared/maintenanceDuration';
import {MAINTENANCE_PROGRAM_V2} from '../src/shared/maintenanceProgramClassification';
import {getDoc,HttpError,isObj,str,type Obj} from './core';
import {activeEngineeringRelease,readReleaseCandidate,readReleasePart,readReleaseHeader} from './assetEngineeringLibrary';
import {PART} from './assetEngineeringExtension';
import {deepenStandardType,depthRiskScenarios} from './standardTypeDepth';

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
  return {...t,skillRequirements:skillRequirementsOf(mapped.codes,technical.codes),durationDetermination:duration||t.durationDetermination||null,durationUnit:duration?.unit||str(t.durationUnit),...(tree?{decisionTree:tree}:{}),disciplineRequirements:taskRequirements,primaryDisciplineCode:primaryDiscipline(taskRequirements,str(t.primaryDisciplineCode)),requiredSkills:mapped.codes,technicalSkillCodes:technical.codes,methodSkillCodes:method.codes,specificMethodSkillCodes:specific.codes,unmappedSkillReferences:[...new Set([...strings(t.unmappedSkillReferences),...mapped.unmapped])],unmappedEnergyReferences:unresolvedEnergy};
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
 const determination={...(isObj(a.determination)?a.determination:{}),skills:{activity:skills.codes.length,tasksWithSkills:taskRows.filter(t=>t.requiredSkills.length).length,tasks:taskRows.length},durationComplete:!!activityDuration&&taskRows.every(t=>validDuration(t.durationDetermination)),tasksEnergyAligned:energyAligned,complete:issues.length===0};
 const skillRequirements=mergeSkillRequirements([...taskRows.flatMap(t=>t.skillRequirements),...skills.codes.map(code=>({code,requirement:'D' as const}))]);
 return {...a,skillRequirements,tasks:taskRows as Obj[],...(activityTree?{decisionTree:activityTree}:{}),durationDetermination:activityDuration||a.durationDetermination||null,durationUnit:activityDuration?.unit||str(a.durationUnit),determination,disciplineRequirements,primaryDisciplineCode:primaryDiscipline(disciplineRequirements,str(a.primaryDisciplineCode)),requiredSkills:skills.codes,unmappedSkillReferences:[...new Set([...strings(a.unmappedSkillReferences),...skills.unmapped])],unmappedEnergyReferences:missingEnergy,metadataIssues:issues,referenceReviewRequired:issues.length>0||a.defaultsReviewRequired===true,executionAuthorized:false};
}

export function taskEnergyAligned(t:Obj){return isObj(t.energyAlignment)&&t.energyAlignment.aligned===true;}

const labels=new Map<string,string>(MAINTENANCE_PROGRAM_V2.flatMap(g=>[[g.code,g.name] as [string,string],...g.subcategories.map(s=>[s.code,s.name] as [string,string])]));

/** Risk and hazard profiles of a release (shared by all standard assembly types). */
function prepareCatalogue(c:Obj){
 const hazards=Array.isArray(c.hazardProfiles)?c.hazardProfiles.filter(isObj):[];
 const byProfile=new Map(hazards.map(h=>[str(h.profileCode),h]));
 const risks=withSafetyReferences(Array.isArray(c.riskProfiles)?c.riskProfiles.filter(isObj):[],byProfile);
 return {hazards,byProfile,risks,raw:c};
}
// Reuse only the invariant references of the same checksum-verified catalogue object.
// Live skills, site overrides and task decisions are resolved separately.
const preparedCatalogues=new WeakMap<Obj,ReturnType<typeof prepareCatalogue>>();
async function catalogueOf(releaseId:string){
 const raw=await readReleasePart(releaseId,PART.catalogue);
 const hit=preparedCatalogues.get(raw);
 if(hit)return hit;
 const catalogue=prepareCatalogue(raw);
 preparedCatalogues.set(raw,catalogue);
 return catalogue;
}
let liveCache:{at:number;value:Promise<LiveReferences>}|null=null;
export async function liveCatalogueSkills(){return (await live()).skills;}
function live(){if(!liveCache||Date.now()-liveCache.at>60000)liveCache={at:Date.now(),value:liveAlignmentReferences().catch(e=>{liveCache=null;throw e;})};return liveCache.value;}

/** All activities of a standard assembly type, enriched, aligned and completed to full depth (FMEA, steps, task risk
 *  assessments with controls, SAF decision and permits; statutory activities generated by rule). */
// Completed standard types are cached briefly per release and type (the content is deterministic).
const deepCache=new Map<string,{at:number;value:Promise<Awaited<ReturnType<typeof readCandidateActivities>>>}>();
export async function candidateActivities(releaseId:string,code:string){
 const key=releaseId+'|'+code;
 const hit=deepCache.get(key);
 if(hit&&Date.now()-hit.at<60000)return hit.value;
 const value=readCandidateActivities(releaseId,code).catch(e=>{deepCache.delete(key);throw e;});
 if(deepCache.size>=64)deepCache.delete(deepCache.keys().next().value as string);
 deepCache.set(key,{at:Date.now(),value});
 return value;
}
async function readCandidateActivities(releaseId:string,code:string){
 const [type,cat,refs]=await Promise.all([readReleaseCandidate(releaseId,code),catalogueOf(releaseId),live()]);
 const {activities:source,...assembly}=type;
 const rows=(Array.isArray(source)?source.filter(isObj):[]) as Obj[];
 const typeWithEnergy:Obj={...assembly,energyDefaults:assetEnergyDefaults(assembly)};
 const statutory=statutoryActivitiesForAssembly(assembly).filter(a=>!rows.some(x=>x.code===a.code));
 const aligned=[...rows.map(a=>enrichAssetActivity(a,typeWithEnergy,cat.risks)),...statutory].map(a=>alignActivityReferences(a,refs));
 const deep=deepenStandardType(typeWithEnergy,aligned,cat.raw);
 const shaped=depthRiskScenarios(deep.activities);
 return {assembly:deep.type,activities:shaped.activities,cat:{...cat,risks:shaped.risks,hazards:shaped.hazards}};
}

export async function candidateActivityIndex(refs:Array<{assemblyId:string;assemblyName:string;reference:Obj}>,includeTaskPreview=false){
 if(!refs.length)return [];
 const releaseId=await activeEngineeringRelease();
 const byCode=new Map<string,Awaited<ReturnType<typeof candidateActivities>>>();
 for(const code of new Set(refs.map(r=>str(r.reference.assemblyCode))))byCode.set(code,await candidateActivities(releaseId,code));
 return refs.flatMap(ref=>(byCode.get(str(ref.reference.assemblyCode))?.activities||[]).map(a=>{
  const tasks=Array.isArray(a.tasks)?a.tasks.filter(isObj):[];
  const risks=new Set(tasks.flatMap(t=>Array.isArray(t.riskProfileRefs)?t.riskProfileRefs.map(str):[]));
  const activityCode=str(a.code),categoryCode=str(a.maintenanceCategoryCode),subcategoryCode=str(a.maintenanceSubcategoryCode);
  return {id:ref.assemblyId+'|'+activityCode,assemblyId:ref.assemblyId,assemblyName:ref.assemblyName,activityCode,frequencyLabel:str(a.frequencyLabel),frequencyCode:str(a.frequencyCode),trigger:str(a.trigger),recurrence:isObj(a.recurrence)?a.recurrence:null,unmappedSkillReferences:Array.isArray(a.unmappedSkillReferences)?a.unmappedSkillReferences.map(str):[],name:str(a.name)||str(a.title)||activityCode,categoryCode,subcategoryCode,category:labels.get(categoryCode)||(categoryCode==='MT02'?'Preventive Maintenance':categoryCode),subcategory:labels.get(subcategoryCode)||(subcategoryCode==='MT02.05'?'Statutory & Regulatory Maintenance':subcategoryCode),disciplineCode:primaryDiscipline(normalizeDisciplineRequirements(a.disciplineRequirements),str(a.primaryDisciplineCode)),disciplineRequirements:normalizeDisciplineRequirements(a.disciplineRequirements),skillCodes:[...new Set([...(Array.isArray(a.requiredSkills)?a.requiredSkills.map(str):[]),...(Array.isArray(a.skillCodes)?a.skillCodes.map(str):[]),...tasks.flatMap(t=>[...(Array.isArray(t.requiredSkills)?t.requiredSkills.map(str):[]),...(Array.isArray(t.skillCodes)?t.skillCodes.map(str):[])])].filter(Boolean))],frequency:isObj(a.frequency)?a.frequency:isObj(a.recommendedFrequency)?a.recommendedFrequency:null,frequencyReview:isObj(a.frequencyReview)?a.frequencyReview:null,machineState:str(a.machineState)||str(a.requiredMachineState),pmActivityMode:str(a.pmActivityMode),expectedEndState:str(a.expectedEndState),riskLevelCode:str(a.riskLevelCode),riskLevelBasis:str(a.riskLevelBasis),decisionTree:isObj(a.decisionTree)?a.decisionTree:null,activityModeCode:str(a.activityModeCode),energySourceCodes:Array.isArray(a.energySourceCodes)?a.energySourceCodes.map(str):[],statutoryInspectionCode:str(a.statutoryInspectionCode),legalReference:str(a.legalReference),defaultsReviewRequired:a.defaultsReviewRequired===true,pmSchemaVersion:str(a.pmSchemaVersion),...catalogueSafetySummary(a),nature:str(a.nature),duration:Number(a.estimatedDurationMinutes)||0,durationUnitCode:isObj(a.durationDetermination)?str(a.durationDetermination.unitCode):'',durationQuantity:isObj(a.durationDetermination)?Number(a.durationDetermination.quantity)||0:0,durationText:durationText(a.durationDetermination,a.estimatedDurationMinutes),durationBasis:isObj(a.durationDetermination)?str(a.durationDetermination.basis):'',energyFamilies:Array.isArray(a.energyFamilies)?a.energyFamilies.map(str):[],determinationComplete:isObj(a.determination)&&a.determination.complete===true,taskCount:tasks.length,...(includeTaskPreview?{taskPreview:tasks.map((t,i)=>({sequence:i+1,name:str(t.name)||str(t.title)||str(t.label)||str(t.action)||str(t.taskName)||str(t.code),durationMinutes:Number(t.estimatedDurationMinutes)||0}))}:{}),riskCount:risks.size,source:'ael',candidate:true,libraryReleaseId:releaseId,executionAuthorized:false as const};
 }));
}
export async function candidateActivityDetail(reference:Obj,activityCode:string){
 const releaseId=await activeEngineeringRelease();
 const {activities,cat}=await candidateActivities(releaseId,str(reference.assemblyCode));
 const activity=activities.find(a=>str(a.code)===activityCode);
 if(!activity)throw new HttpError(404,'Activity is not defined for this assembly.');
 const refs=new Set((Array.isArray(activity.tasks)?activity.tasks.filter(isObj):[]).flatMap(t=>Array.isArray(t.riskProfileRefs)?t.riskProfileRefs.map(str):[]));
 const risks=cat.risks.filter(r=>refs.has(str(r.code))).map(({hazardText:_h,...r}):Obj=>r);
 const hazards=cat.hazards.filter(h=>risks.some(r=>r.hazardProfileRef===h.profileCode));
 const header=await readReleaseHeader(releaseId);
 return {activity,risks,hazards,version:releaseId,libraryVersion:str(header.libraryVersion),releaseId,assemblyCode:str(reference.assemblyCode),executionAuthorized:false as const};
}
/** The inherited-defaults panel for a candidate-linked assembly. */
export async function candidateAssemblyDefaults(reference:Obj){
 const releaseId=await activeEngineeringRelease();
 const [{assembly,activities,cat},header]=await Promise.all([candidateActivities(releaseId,str(reference.assemblyCode)),readReleaseHeader(releaseId)]);
 const refs=new Set(activities.flatMap(a=>(Array.isArray(a.tasks)?a.tasks.filter(isObj):[]).flatMap(t=>Array.isArray(t.riskProfileRefs)?t.riskProfileRefs.map(str):[])));
 const risks=cat.risks.filter(r=>refs.has(str(r.code))).map(({hazardText:_h,...r}):Obj=>r);
 const mappingCode=str(reference.mappingCode)||str(reference.assemblyCode);
 return {available:true,source:'ael',candidate:true,version:'Engineering library '+str(header.libraryVersion),libraryVersion:str(header.libraryVersion),releaseId,pinned:false,pmSchemaVersion:ASSET_PM_SCHEMA_VERSION,selectedMappingCode:mappingCode,
  assemblies:[{code:mappingCode,name:str(assembly.name),assemblyTypeCode:str(assembly.code)}],coverage:{subcategoryExclusions:assembly.subcategoryExclusions||[]},assembly,
  classification:MAINTENANCE_PROGRAM_V2.map(g=>({code:g.code,name:g.name,subcategories:g.subcategories.map(s=>({code:s.code,name:s.name}))})),
  activities,risks,hazards:cat.hazards.filter(h=>risks.some(r=>r.hazardProfileRef===h.profileCode)),energyDefaults:assembly.energyDefaults,executionAuthorized:false as const};
}
export async function candidateEnergyDefaults(codes:string[]){
 if(!codes.length)return [] as string[];
 const releaseId=await activeEngineeringRelease();
 const out=new Set<string>();
 for(const code of new Set(codes)){const t=await readReleaseCandidate(releaseId,code);for(const e of assetEnergyDefaults(t).energySourceCodes)out.add(e);}
 return [...out];
}
