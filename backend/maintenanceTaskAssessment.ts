import {normalizeToolRequirements,type ToolRequirement} from './maintenanceToolRequirements';
/** Work assessments own every task and its resources, not work order header. */
/**
 * Spare sources follow the mandatory selection hierarchy (maintenance addendum):
 *   warehouse    approved material with stock in a warehouse (reserve; shortage goes to procurement)
 *   material     approved registered material without usable stock (procurement requirement for the full quantity)
 *   catalog      technical catalogue entry not yet registered as a material (material creation and approval first)
 *   description  free text, only after a recorded warehouse + catalogue search found nothing suitable
 */
export type SpareSource='warehouse'|'material'|'catalog'|'description';
export const MACHINE_STATUSES=['total_shutdown','live','full_loto','partial_isolation'] as const;
export type MachineStatus=typeof MACHINE_STATUSES[number];
export const MACHINE_STATUS_LABEL:Record<MachineStatus,string>={total_shutdown:'Total shutdown',live:'Work on live equipment',full_loto:'Full LOTO',partial_isolation:'Partial isolation'};
export interface AssessedSpare {estimateUnitPrice?:number|null;estimateCurrency?:string;estimatePurchaseUom?:string;estimateUomMatches?:boolean;id:string;source:SpareSource;materialId:string;warehouseId:string;catalogCode:string;description:string;qty:number;uom:string;unitCost:number|null;specifications?:string;attributes?:Record<string,string>;photoPath?:string;
 function?:string;categoryCode?:string;subcategoryCode?:string;familyCode?:string;requiredDate?:string;attachments?:string[];searchReceiptId?:string;noMatchConfirmed?:boolean;noMatchReason?:string;}
export const EXTERNAL_JUSTIFICATION_REASONS=['skills','tools','equipment','time_constraints','proprietary_technology'] as const;
export type CatalogueReference={releaseId:string;taskCode:string;familyCode:string;categoryCode:string;subcategoryCode:string;version:number};
function catalogueReference(raw:unknown):CatalogueReference|undefined{if(raw===undefined)return undefined;if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid generic task reference.');const r=raw as Record<string,unknown>;const id=(x:unknown,empty=false)=>{if(empty&&x==='')return '';if(typeof x!=='string'||!/^[A-Za-z0-9_.-]{1,120}$/.test(x))throw Error('Invalid generic task classification.');return x;};const version=Number(r.version);if(!Number.isInteger(version)||version<0)throw Error('Invalid generic task version.');return {releaseId:id(r.releaseId),taskCode:id(r.taskCode,true),familyCode:id(r.familyCode),categoryCode:id(r.categoryCode),subcategoryCode:id(r.subcategoryCode),version};}
import {requirementItems} from './maintenanceTaskDeliverables';
import { TASK_LIMITS, rangeProblem, type ResourceLimit } from '../src/shared/taskResourceLimits';
export interface AssessedService {deliverableItems?:string[];certificationItems?:string[];catalogueReference?:CatalogueReference;missingToolRequirements?:ToolRequirement[];scopeSteps?:string[];missingSkillCodes?:string[];justificationReasons?:string[];justification?:string;specialistRequired?:boolean;skillRequirements?:ResourceSkill[];id:string;categoryCode:string;subcategoryCode:string;classCode:string;catalogCode:string;description:string;attributes:Record<string,string>;proposedVendorIds:string[];scope?:string;deliverables?:string;quantity?:number;qualifications?:string;expectedCost?:number|null;acceptanceCriteria?:string;
 instructions?:string;certifications?:string;personnel?:number;durationHours?:number;executionDate?:string;supplierCategory?:string;attachments?:string[];}
const DATE=/^\d{4}-\d{2}-\d{2}$/;
export interface AssessedRisk {registryInherited?:boolean;hazard:string;impact:string;controls:string;before:string;after:string;permit:string;beforeRatings?:Record<string,number>;afterRatings?:Record<string,number>;exposedPersonnel?:string;responsiblePerson?:string;precautions?:string;energyCode?:string;}
export type ResourceRole={roleCode:string;roleLabel?:string;persons:number;hours:number};
export type SkillProficiency='basic'|'advanced'|'expert';
export type ResourceSkill={skillCode:string;skillLabel?:string;category?:string;subcategory?:string;level:SkillProficiency};
export type AssetActivityReference={assemblyId:string;activityCode:string;version:string;categoryCode:string;subcategoryCode:string};
export function normalizeAssetActivityReference(raw:unknown):AssetActivityReference|undefined{
 if(raw===undefined)return undefined;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid asset activity reference.');
 const r=raw as Record<string,unknown>;
 const key=(v:unknown)=>{if(typeof v!=='string'||!/^[A-Za-z0-9_.-]{1,128}$/.test(v)||v==='.'||v==='..')throw Error('Invalid asset activity source identity.');return v;};
 return {assemblyId:key(r.assemblyId),activityCode:key(r.activityCode),version:key(r.version),categoryCode:key(r.categoryCode),subcategoryCode:key(r.subcategoryCode)};
}
export interface AssessedTask {assetActivityReference?:AssetActivityReference;registryTaskId?:string;registryVersion?:number;registrySafety?:Record<string,unknown>;expectedOutcomes?:string[];catalogueReference?:CatalogueReference;toolboxSufficient?:boolean;toolRequirements?:ToolRequirement[];subtasks?:string[];subtaskRoles?:ResourceRole[][];subtaskDurations?:number[];overheadRoles?:ResourceRole[];assessmentSetup?:{spares:boolean;services:boolean;tools:boolean;equipment?:boolean};internalRoleRequirements?:ResourceRole[];attachments?:string[];machineStatus?:MachineStatus;id:string;code?:string;description:string;disciplineCode:string;resourceTypeCode:string;persons:number;hours:number;rate:number;tools:string;spares:AssessedSpare[];services:AssessedService[];risk:AssessedRisk[];templateStatus:'pending_validation'|'existing';maintenanceTypeCode?:string;maintenanceTypeLabel?:string;skillCodes?:string[];title?:string;equipmentId?:string;assemblyId?:string;instructions?:string;skills?:string;priority?:string;dependencies?:string[];isolation?:string;completionCriteria?:string;documentation?:string;safetyEquipment?:string;internalRoles?:string[];externalResource?:{type:string;persons:number;notes:string;hours?:number;skillRequirements?:ResourceSkill[]};lotoRequired?:boolean;liveEquipment?:boolean;energySourceCodes?:string[];permitCodes?:string[];}
export function validateAssessmentTasks(raw:unknown,verifiedRegistryIds:ReadonlySet<string>=new Set()):AssessedTask[]{
 if(!Array.isArray(raw)||raw.length<1||raw.length>40)throw Error('Add between 1 and 40 assessed tasks.');
 const text=(v:unknown,max=200)=>typeof v==='string'?v.trim().slice(0,max):'';
 // Every quantity, duration and cost is range-checked against the shared limits; a refusal names the task, the item,
 // the field, the allowed range and what was entered.
 const number=(v:unknown,limit:ResourceLimit,what:string)=>{const problem=rangeProblem(v,limit,what);if(problem)throw Error(problem);return Number(v);};
 const ordered=(raw:unknown,label:string):string[]|undefined=>{if(raw===undefined)return undefined;if(!Array.isArray(raw)||!raw.length||raw.length>100||raw.some(v=>typeof v!=='string'||v.trim().length<3||v.trim().length>500))throw Error(label+': enter 1–100 steps, each 3–500 characters.');return raw.map(v=>v.trim());};
 const ids=new Set<string>();
 const tasks:AssessedTask[]=raw.map((x,i)=>{
  if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Invalid task.');
  const t=x as Record<string,unknown>,id=text(t.id,50)||'task_'+(i+1);
  if(!/^[A-Za-z0-9_-]{1,50}$/.test(id))throw Error('Invalid task identifier.');
  if(ids.has(id))throw Error('Duplicate task identifier.');ids.add(id);
  const subtasks=ordered(t.subtasks,'Subtasks');const desc=subtasks?subtasks.join('\n'):text(t.description,300);if(desc.length<3)throw Error('Task '+(i+1)+': provide a description.');
  const taskName='Task '+(i+1)+(text(t.title,80)?' “'+text(t.title,80)+'”':'');
  const risk=Array.isArray(t.risk)?t.risk:[];
  if((!risk.length&&!verifiedRegistryIds.has(id))||risk.length>50)throw Error('Task '+(i+1)+': complete a risk assessment.');
  const normalizedRisk=risk.map((r,j)=>{
   const a=(r&&typeof r==='object'&&!Array.isArray(r)?r:{}) as Record<string,unknown>;
   const hazard=text(a.hazard),impact=text(a.impact),controls=text(a.controls,1200),before=text(a.before,60),after=text(a.after,60),permit=text(a.permit,120);
   const beforeRatings=a.beforeRatings&&typeof a.beforeRatings==='object'&&!Array.isArray(a.beforeRatings)?a.beforeRatings as Record<string,number>:undefined;
   const afterRatings=a.afterRatings&&typeof a.afterRatings==='object'&&!Array.isArray(a.afterRatings)?a.afterRatings as Record<string,number>:undefined;
   if(!hazard||!impact||controls.length<10||(!before&&!beforeRatings)||(!after&&!afterRatings))
     throw Error('Task '+(i+1)+', risk '+(j+1)+': hazard, impact, initial/residual risk and controls are required.');
   return {hazard,impact,controls,before,after,permit,beforeRatings,afterRatings,exposedPersonnel:text(a.exposedPersonnel),responsiblePerson:text(a.responsiblePerson),precautions:text(a.precautions,1000),energyCode:text(a.energyCode,80)};
  });
  const rawSpares=Array.isArray(t.spares)?t.spares:[];
  if(rawSpares.length>60)throw Error('Maximum 60 spares per task.');
  const spares=rawSpares.map((s,j)=>{
   const a=(s&&typeof s==='object'&&!Array.isArray(s)?s:{}) as Record<string,unknown>;
   const source:SpareSource=a.source==='warehouse'?'warehouse':a.source==='material'?'material':a.source==='catalog'?'catalog':'description';
   const description=text(a.description,200),materialId=text(a.materialId,100),warehouseId=text(a.warehouseId,100),catalogCode=text(a.catalogCode,80);
   if((description.length<2&&!text(a.photoPath,300))||source==='warehouse'&&(!materialId||!warehouseId)||source==='material'&&!materialId||source==='catalog'&&!catalogCode)throw Error('Task '+(i+1)+', spare '+(j+1)+': select a source and item.');
   const requiredDate=text(a.requiredDate,10);
   if(requiredDate&&!DATE.test(requiredDate))throw Error('Task '+(i+1)+', spare '+(j+1)+': enter the required date as YYYY-MM-DD.');
   const attachments=Array.isArray(a.attachments)?[...new Set(a.attachments.map(v=>text(v,300)).filter(Boolean))]:[];
   if(attachments.length>5)throw Error('Task '+(i+1)+', spare '+(j+1)+': attach up to 5 photos or documents.');
   return {id:text(a.id,50)||'spare_'+(j+1),source,description:description||'Spare identified by photo — specification pending',photoPath:text(a.photoPath,300),materialId,warehouseId,familyCode:text(a.familyCode,80),catalogCode,qty:number(a.qty,TASK_LIMITS.spareQty,taskName+', spare '+(j+1)+(description?' “'+description+'”':'')+': quantity'),uom:text(a.uom,12)||'EA',specifications:text(a.specifications,2000),attributes:(a.attributes&&typeof a.attributes==='object'?Object.fromEntries(Object.entries(a.attributes).slice(0,40).map(([k,v])=>[text(k,80),text(v,500)])):{}),unitCost:(source==='warehouse'||source==='material')&&a.unitCost!==null&&a.unitCost!==undefined?number(a.unitCost,TASK_LIMITS.spareUnitCost,taskName+', spare '+(j+1)+(description?' “'+description+'”':'')+': unit cost'):null,
    function:text(a.function,300),categoryCode:text(a.categoryCode,80),subcategoryCode:text(a.subcategoryCode,80),requiredDate,attachments,
    searchReceiptId:source==='description'?text(a.searchReceiptId,64):'',noMatchConfirmed:source==='description'&&a.noMatchConfirmed===true,noMatchReason:source==='description'?text(a.noMatchReason,600):''};
  });
  const rawServices=Array.isArray(t.services)?t.services:[];
  if(rawServices.length>20)throw Error('Maximum 20 services per task.');
  const services=rawServices.map((s,j)=>{
   const a=(s&&typeof s==='object'&&!Array.isArray(s)?s:{}) as Record<string,unknown>;
   const proposedVendorIds=Array.isArray(a.proposedVendorIds)?[...new Set(a.proposedVendorIds.map(v=>text(v,100)).filter(Boolean))]:[];
   if(proposedVendorIds.length>3)throw Error('Task '+(i+1)+': select up to 3 proposed vendors.');
   const description=text(a.description,200),categoryCode=text(a.categoryCode,80),subcategoryCode=text(a.subcategoryCode,80),classCode=text(a.classCode,80);
   if(description.length<3||!categoryCode||!subcategoryCode||!classCode)throw Error('Task '+(i+1)+', service '+(j+1)+': category, subcategory, class and description are required.');
   const attributes:Record<string,string>={};
   if(a.attributes&&typeof a.attributes==='object'&&!Array.isArray(a.attributes))for(const [key,value] of Object.entries(a.attributes as Record<string,unknown>).slice(0,40))attributes[text(key,80)]=text(value,200);
   const executionDate=text(a.executionDate,10);
   if(executionDate&&!DATE.test(executionDate))throw Error('Task '+(i+1)+', service '+(j+1)+': enter the execution date as YYYY-MM-DD.');
   const attachments=Array.isArray(a.attachments)?[...new Set(a.attachments.map(v=>text(v,300)).filter(Boolean))]:[];
   if(attachments.length>5)throw Error('Task '+(i+1)+', service '+(j+1)+': attach up to 5 photos or documents.');
   const optional=(v:unknown,limit:ResourceLimit,field:string)=>v===undefined||v===null||v===''?undefined:number(v,limit,taskName+', service '+(j+1)+' “'+description+'”: '+field);
   // Legacy records without the justification fields remain valid. New assessment forms supply both fields.
   const hasJustification=a.justificationReasons!==undefined||a.justification!==undefined;
   const justificationReasons=Array.isArray(a.justificationReasons)?[...new Set(a.justificationReasons.map(v=>text(v,40)))]:[];
   const justification=text(a.justification,1500);
   if(hasJustification&&(!justificationReasons.length||justificationReasons.some(v=>!EXTERNAL_JUSTIFICATION_REASONS.some(k=>k===v))||justification.length<10))throw Error('Choose external service justification categories and explain the gap (at least 10 characters).');
   const scopeSteps=ordered(a.scopeSteps,'Service scope');
   const serviceSkills=Array.isArray(a.skillRequirements)?a.skillRequirements.map(r=>{const v=(r||{}) as Record<string,unknown>,skillCode=text(v.skillCode,80),level=text(v.level,20);if(!skillCode||!['basic','advanced','expert'].includes(level))throw Error('Choose valid service skill and proficiency.');return {skillCode,level:level as SkillProficiency,skillLabel:text(v.skillLabel,160),category:text(v.category,100),subcategory:text(v.subcategory,100)};}):[];
   if(serviceSkills.length>250||new Set(serviceSkills.map(r=>r.skillCode)).size!==serviceSkills.length)throw Error('Duplicate or excessive service skills.');
   const missingSkillCodes=Array.isArray(a.missingSkillCodes)?[...new Set(a.missingSkillCodes.map(v=>text(v,80)))]:[];
   if(missingSkillCodes.some(code=>!serviceSkills.some(r=>r.skillCode===code)))throw Error('Missing skills must be selected from required service skills.');
   if(scopeSteps&&!serviceSkills.length)throw Error('Choose required service skills from the skills catalogue.');
   if((scopeSteps||a.missingSkillCodes!==undefined)&&justificationReasons.includes('skills')&&!missingSkillCodes.length)throw Error('Select which required service skills are missing internally.');
   if(a.specialistRequired===true&&(!serviceSkills.length||!Number.isInteger(Number(a.personnel))||Number(a.personnel)<1||!(Number(a.durationHours)>=.25)))throw Error('Specify external specialist competencies, headcount and hours.');
   const missingToolRequirements=normalizeToolRequirements(a.missingToolRequirements);
   if(missingToolRequirements!==undefined){for(const kind of ['Tools','Equipment'] as const){const selected=justificationReasons.includes(kind.toLowerCase());if(selected!==missingToolRequirements.some(r=>r.kind===kind))throw Error('Specify the missing '+kind.toLowerCase()+' for each selected service justification.');}if(missingToolRequirements.some(r=>r.availability!=='not_available'||r.requestedAssetTags?.length))throw Error('External service justification must describe missing resources, not reserve assets.');}
   const genericRef=catalogueReference(a.catalogueReference);
   const deliverableItems=a.deliverableItems===undefined?undefined:requirementItems(a.deliverableItems,'Deliverables'),certificationItems=a.certificationItems===undefined?undefined:requirementItems(a.certificationItems,'Certifications');
   return {...(deliverableItems!==undefined?{deliverableItems}:{}),...(certificationItems!==undefined?{certificationItems}:{}),...(genericRef?{catalogueReference:genericRef}:{}),...(missingToolRequirements!==undefined?{missingToolRequirements}:{}),...(scopeSteps?{scopeSteps}:{}),...(a.missingSkillCodes!==undefined||scopeSteps?{missingSkillCodes:justificationReasons.includes('skills')?missingSkillCodes:[]}:{}),...(hasJustification?{justificationReasons,justification}:{}),specialistRequired:a.specialistRequired===true,skillRequirements:serviceSkills,id:text(a.id,50)||'service_'+(j+1),description,categoryCode,subcategoryCode,classCode,catalogCode:text(a.catalogCode,80),attributes,proposedVendorIds,scope:scopeSteps?scopeSteps.join('\n'):text(a.scope,2000),deliverables:deliverableItems!==undefined?deliverableItems.join('\n'):text(a.deliverables,1000),quantity:number(a.quantity??1,TASK_LIMITS.serviceQty,taskName+', service '+(j+1)+' “'+description+'”: quantity'),qualifications:serviceSkills.length?serviceSkills.map(r=>(r.skillLabel||r.skillCode)+' · '+r.level).join('; '):text(a.qualifications,1000),expectedCost:a.expectedCost==null||a.expectedCost===''?null:number(a.expectedCost,TASK_LIMITS.serviceCost,taskName+', service '+(j+1)+' “'+description+'”: expected cost'),acceptanceCriteria:text(a.acceptanceCriteria,1000),
    instructions:scopeSteps?'':text(a.instructions,2000),certifications:certificationItems!==undefined?certificationItems.join('\n'):text(a.certifications,1000),personnel:optional(a.personnel,TASK_LIMITS.servicePersonnel,'specialist headcount'),durationHours:optional(a.durationHours,TASK_LIMITS.serviceHours,'duration'),executionDate,supplierCategory:text(a.supplierCategory,40),attachments};
  });
  const parseRoles=(raw:unknown)=>Array.isArray(raw)?raw.map(r=>{if(!r||typeof r!=='object'||Array.isArray(r))throw Error('Invalid execution role requirement.');const v=r as Record<string,unknown>,roleCode=text(v.roleCode,120),persons=number(v.persons,TASK_LIMITS.rolePersons,taskName+', job role '+roleCode+': people'),hours=number(v.hours,TASK_LIMITS.roleHours,taskName+', job role '+roleCode+': hours');if(!roleCode||!Number.isInteger(persons))throw Error('Choose a job role and whole number of people.');return {roleCode,roleLabel:text(v.roleLabel,160),persons,hours};}):undefined;
  const subtaskDurations=Array.isArray(t.subtaskDurations)?t.subtaskDurations.map((v,k)=>number(v,TASK_LIMITS.subtaskHours,taskName+', subtask '+(k+1)+(subtasks?.[k]?' “'+subtasks[k].slice(0,60)+'”':'')+': duration')):undefined;
  if(subtaskDurations&&subtaskDurations.length!==(subtasks?.length||0))throw Error('Suggested duration must match subtasks.');
  const subtaskRoles=Array.isArray(t.subtaskRoles)?t.subtaskRoles.map((v,j)=>(parseRoles(v)||[]).map(r=>({...r,hours:subtaskDurations?.[j]??r.hours}))):undefined;
  const overheadRoles=parseRoles(t.overheadRoles);
  if(subtaskRoles&&subtaskRoles.length!==(subtasks?.length||0))throw Error('Resource allocations must match subtasks.');
  const grouped=new Map<string,ResourceRole>();
  for(const r of (subtaskRoles?.flat()||[])){const p=grouped.get(r.roleCode);const persons=Math.max(p?.persons||0,r.persons);grouped.set(r.roleCode,{...r,persons,hours:((p?p.persons*p.hours:0)+r.persons*r.hours)/persons});}
  const internalRoleRequirements=subtaskRoles?Array.from(grouped.values()):parseRoles(t.internalRoleRequirements);
  if(internalRoleRequirements&&(internalRoleRequirements.length>30||new Set(internalRoleRequirements.map(r=>r.roleCode)).size!==internalRoleRequirements.length||internalRoleRequirements.reduce((n,r)=>n+r.persons,0)>50))throw Error('Duplicate or excessive execution role requirements.');
  const internalRoles=Array.isArray(t.internalRoles)?[...new Set(t.internalRoles.map(v=>text(v,30)).filter(Boolean))]:['technician'];
  if(internalRoles.some(v=>!['operator','technician','specialist','engineer'].includes(v)))throw Error('Choose a valid internal resource type.');
  const externalRaw=(t.externalResource&&typeof t.externalResource==='object'&&!Array.isArray(t.externalResource)?t.externalResource:{}) as Record<string,unknown>;
  const externalType=text(externalRaw.type,40);
  if(externalType&&!['external_specialist','OEM','OCM','verified_supplier','other'].includes(externalType))throw Error('Choose a valid external resource type.');
  const skillRequirements=Array.isArray(externalRaw.skillRequirements)?externalRaw.skillRequirements.map(r=>{if(!r||typeof r!=='object'||Array.isArray(r))throw Error('Invalid external skill requirement.');const v=r as Record<string,unknown>,skillCode=text(v.skillCode,80),level=text(v.level,20);if(!skillCode||!['basic','advanced','expert'].includes(level))throw Error('Choose a skill and proficiency level.');return {skillCode,level:level as SkillProficiency,skillLabel:text(v.skillLabel,160),category:text(v.category,100),subcategory:text(v.subcategory,100)};}):undefined;
  if(skillRequirements&&(skillRequirements.length>40||new Set(skillRequirements.map(r=>r.skillCode)).size!==skillRequirements.length))throw Error('Duplicate or excessive external skills.');
  const externalResource=externalType?{type:externalType,persons:number(externalRaw.persons??1,TASK_LIMITS.externalPersons,taskName+', external resource: people'),notes:text(externalRaw.notes,1200),...(externalRaw.hours!==undefined?{hours:number(externalRaw.hours,TASK_LIMITS.externalHours,taskName+', external resource: hours')}:{}),...(skillRequirements!==undefined?{skillRequirements}:{})}:undefined;
  if((externalType==='other'||externalType==='external_specialist')&&!externalResource?.notes)throw Error('Describe the other external resource.');
  if(externalType==='external_specialist'&&(!skillRequirements?.length||!externalResource?.hours||!Number.isInteger(externalResource.persons)))throw Error('Enter external specialist skills, headcount and time.');
  if(!(internalRoleRequirements?.length??internalRoles.length)&&!externalResource&&!services.length)throw Error('Choose an internal role or an external resource for this task.');
  // Machine status during execution: total shutdown, live equipment, full LOTO or partial isolation. Isolation
  // statuses require LOTO with the energy sources; live work adds the live-work hazard. Older tasks derive it.
  const declared=MACHINE_STATUSES.includes(t.machineStatus as MachineStatus)?t.machineStatus as MachineStatus:null;
  const machineStatus:MachineStatus=declared??(t.liveEquipment===true?'live':t.lotoRequired===true?'full_loto':'total_shutdown');
  const lotoRequired=machineStatus==='full_loto'||machineStatus==='partial_isolation'||(machineStatus!=='live'&&t.lotoRequired===true);
  const liveEquipment=machineStatus==='live';
  if((machineStatus==='full_loto'||machineStatus==='partial_isolation')&&!(Array.isArray(t.energySourceCodes)&&t.energySourceCodes.length))
   throw Error('Task '+(i+1)+': '+(machineStatus==='full_loto'?'full LOTO':'partial isolation')+' needs the hazardous energy sources to isolate.');
  const energySourceCodes=Array.isArray(t.energySourceCodes)?[...new Set(t.energySourceCodes.map(v=>text(v,80)).filter(Boolean))]:[];
  const permitCodes=Array.isArray(t.permitCodes)?[...new Set(t.permitCodes.map(v=>text(v,80)).filter(Boolean))]:[];
  if(lotoRequired&&!energySourceCodes.length)throw Error('Identify at least one hazardous energy source when LOTO is required.');
  if(!lotoRequired&&energySourceCodes.length)throw Error('Hazardous energy selections require the LOTO flag.');
  if(energySourceCodes.length>120||permitCodes.length>80)throw Error('Too many safety source or permit selections.');
  const attachments=Array.isArray(t.attachments)?[...new Set(t.attachments.map(v=>text(v,300)).filter(Boolean))]:[];if(attachments.length>5)throw Error('Attach up to five task photos or documents.');
  const toolRequirements=normalizeToolRequirements(t.toolRequirements);
  const setup=t.assessmentSetup&&typeof t.assessmentSetup==='object'&&!Array.isArray(t.assessmentSetup)?t.assessmentSetup as Record<string,unknown>:null;
  const assessmentSetup=setup?{spares:setup.spares===true,services:setup.services===true,tools:setup.tools===true,...(typeof setup.equipment==='boolean'?{equipment:setup.equipment}: {})}:undefined;
  if(assessmentSetup&&(assessmentSetup.spares!==!!spares.length||assessmentSetup.services!==!!services.length||externalResource))throw Error('Assessment Setup must match spare and service requirements; specify external specialists inside services.');
  const toolboxSufficient=typeof t.toolboxSufficient==='boolean'?t.toolboxSufficient:undefined;
  if(assessmentSetup&&assessmentSetup.equipment!==undefined){
   const tools=toolRequirements?.filter(r=>r.kind==='Tools')||[],equipment=toolRequirements?.filter(r=>r.kind==='Equipment')||[];
   if(assessmentSetup.tools&&(toolboxSufficient===undefined||(!toolboxSufficient&&!tools.length)))throw Error('Confirm assigned toolbox sufficiency or specify additional tools.');
   if(!assessmentSetup.tools&&tools.length||assessmentSetup.equipment!==!!equipment.length)throw Error('Assessment setup must match selected tools and equipment.');
  }else if(assessmentSetup&&toolRequirements!==undefined&&assessmentSetup.tools!==!!toolRequirements.length)throw Error('Assessment setup must match selected tools and equipment.');
  const genericRef=catalogueReference(t.catalogueReference),assetRef=normalizeAssetActivityReference(t.assetActivityReference);
  const expectedOutcomes=t.expectedOutcomes===undefined?undefined:requirementItems(t.expectedOutcomes,'Expected outcomes');
  return {...(assetRef?{assetActivityReference:assetRef}:{}),...(expectedOutcomes!==undefined?{expectedOutcomes}:{}),...(genericRef?{catalogueReference:genericRef}:{}),...(toolboxSufficient!==undefined?{toolboxSufficient}:{}),...(toolRequirements!==undefined?{toolRequirements}:{}),...(subtasks?{subtasks}:{}),...(subtaskRoles?{subtaskRoles,overheadRoles:overheadRoles||[]}:{}),...(subtaskDurations?{subtaskDurations}:{}),...(assessmentSetup?{assessmentSetup}:{}),attachments,id,code:/^ASSMTASK_\d{1,4}$/.test(text(t.code,20))?text(t.code,20):'',internalRoles,...(internalRoleRequirements!==undefined?{internalRoleRequirements}:{}),externalResource,machineStatus,lotoRequired,liveEquipment,energySourceCodes,permitCodes,skillCodes:Array.isArray(t.skillCodes)?[...new Set(t.skillCodes.map(v=>text(v,80)).filter(Boolean))].slice(0,40):[],title:text(t.title,120)||desc,equipmentId:text(t.equipmentId,120),assemblyId:text(t.assemblyId,120),instructions:text(t.instructions,3000),skills:text(t.skills,1000),priority:text(t.priority,40)||'normal',dependencies:Array.isArray(t.dependencies)?[...new Set(t.dependencies.map(v=>text(v,50)).filter(Boolean))]:[],isolation:text(t.isolation,2000),completionCriteria:text(t.completionCriteria,2000),documentation:text(t.documentation,2000),safetyEquipment:text(t.safetyEquipment,1000),description:desc,disciplineCode:text(t.disciplineCode,80),resourceTypeCode:text(t.resourceTypeCode,80),
   persons:internalRoleRequirements!==undefined?internalRoleRequirements.reduce((n,r)=>n+r.persons,0):internalRoles.length?number(t.persons??1,TASK_LIMITS.taskPersons,taskName+': people'):0,hours:internalRoleRequirements!==undefined?Math.max(0.25,...internalRoleRequirements.map(r=>r.hours),externalResource?.hours||0,...services.map(s=>s.durationHours||0)):number(t.hours??1,TASK_LIMITS.taskHours,taskName+': hours'),rate:number(t.rate??0,TASK_LIMITS.taskRate,taskName+': labour rate'),
   tools:text(t.tools,1000),spares,services,risk:normalizedRisk,templateStatus:t.templateStatus==='existing'?'existing':'pending_validation',
   ...(text(t.maintenanceTypeCode,40)?{maintenanceTypeCode:text(t.maintenanceTypeCode,40)}:{})};
 });
 // Readable task references ASSMTASK_1, ASSMTASK_2 … : kept once given, new tasks take the next free number.
 const seen=new Set<string>();
 for(const t of tasks){if(!t.code||seen.has(t.code))t.code='';else seen.add(t.code);}
 let next=Math.max(0,...[...seen].map(c=>Number(c.slice(9))))+1;
 for(const t of tasks)if(!t.code){t.code='ASSMTASK_'+next++;}
 const visit=(id:string,stack=new Set<string>(),done=new Set<string>())=>{if(stack.has(id))throw Error('Task dependency cycle detected.');if(done.has(id))return;stack.add(id);for(const dep of tasks.find(t=>t.id===id)?.dependencies||[]){if(!ids.has(dep))throw Error('Task dependency must refer to another assessment task.');visit(dep,stack,done);}stack.delete(id);done.add(id);};
 tasks.forEach(t=>{for(const kind of ['spares','services'] as const){const values=t[kind].map(x=>x.id);if(new Set(values).size!==values.length||values.some(x=>!/^[-A-Za-z0-9_]{1,50}$/.test(x)))throw Error('Invalid or duplicate resource identifier.');}visit(t.id);});
 return tasks;
}
export function summarizeAssessmentTasks(tasks:AssessedTask[]){
 return {taskCount:tasks.length,spareCount:tasks.reduce((n,t)=>n+t.spares.length,0),serviceCount:tasks.reduce((n,t)=>n+t.services.length,0),
  riskCount:tasks.reduce((n,t)=>n+t.risk.length,0)};
}


/** Legacy summary fields stay readable; technical resources have one canonical task snapshot. */
export function assessmentTaskSummaries(tasks:AssessedTask[]){return tasks.map(({id,description,disciplineCode,resourceTypeCode,persons,hours,rate})=>({id,description,disciplineCode,resourceTypeCode,persons,hours,rate}));}
