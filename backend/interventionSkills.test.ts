import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {interventionSkillCodes} from './interventionSkills';
import {HR_SKILL_EXPANDED} from './hrSkillsExpanded';
import {enrichAssetActivity,taskSkillCoverage} from './assetPmMasterDefaults';
import {alignActivityReferences,type LiveReferences} from './libraryStandardTypes';
import {DEFAULT_MODULE_METADATA} from './moduleDefaults';

const master=new Map(HR_SKILL_EXPANDED.map(s=>[s.code,s]));
function source(id:string){
 return JSON.parse(readFileSync(new URL('./assetEngineeringData/standard-types/'+id+'.json',import.meta.url),'utf8'));
}
function fixture(n:string,key='DEFECT'){
 const {activities,...assembly}=source('ASM-T-'+n);
 const activity=activities.find(x=>x.activityKey===key);
 const task=activity.tasks.find(t=>t.stage==='intervene');
 return {assembly,activity,task};
}
function topics(n:string,key='DEFECT'){
 const {assembly,activity,task}=fixture(n,key);
 return taskSkillCoverage(task,activity,assembly).technicalCodes.map(c=>master.get(c)!.label.split(' — ')[0]);
}

test('a common title resolves to the component and operation being worked on',()=>{
 assert.deepEqual(topics('0144'),['Filling bowl maintenance','Hygienic seal inspection']);
 assert.deepEqual(topics('0144','ROUTINE_SERVICE'),['Filling bowl maintenance']);
 assert.deepEqual(topics('0144','PREVENTIVE_OVERHAUL'),['Filling bowl maintenance','Hygienic seal inspection','Precision measurement verification']);
 assert.deepEqual(topics('0215'),['Capper head maintenance','Capping torque verification']);
 assert.deepEqual(topics('0461'),['Labeler cutting unit maintenance']);
 assert.deepEqual(topics('0836'),['Server hardware maintenance']);
 assert.deepEqual(topics('0919'),['Insulated tool inspection and replacement']);
 assert.deepEqual(topics('0183','TECHNICAL_IMPLEMENT_APPROVED_LOGIC_ROOT_CAUSE_CORRECTION'),['Process control','Fill-weight control','Control system change validation']);
});

test('specific intervention rules do not overwrite authored skills or spill into changed work',()=>{
 const {assembly:a,activity:b,task:t}=fixture('0144');
 for(const change of [{stage:'review'},{name:'Inspection'},{scope:'Read records only.'},{code:t.code+'2'}])
  assert.deepEqual(interventionSkillCodes({...t,...change},b,a),[]);
 for(const change of [{technicalFamilyCode:'CTRL'},{sourceTemplateCodes:['capper']},{name:'Other bowl'}])
  assert.deepEqual(interventionSkillCodes(t,b,{...a,...change}),[]);
 assert.deepEqual(interventionSkillCodes(t,{...b,assemblyTypeCode:'ASM-T-0215'},a),[]);
 assert.deepEqual(taskSkillCoverage({...t,requiredSkills:['HR_MSK_108_014']},b,a).technicalCodes,['HR_MSK_108_014']);
});

test('all reviewed tasks have distinct practical HR requirements and retain the work-method skills',()=>{
 const spec=JSON.parse(readFileSync(new URL('./assetEngineeringData/intervention-skills.json',import.meta.url),'utf8'));
 const covered=new Set<string>(),used=new Set<string>();
 for(const id of Object.keys(spec.assemblies)){
  const {activities,...assembly}=source(id);
  let matched=0;
  for(const activity of activities)for(const t of activity.tasks){
   const selected=interventionSkillCodes(t,activity,assembly);
   if(!selected.length)continue;
   assert.equal(t.stage,'intervene');
   assert.equal(covered.has(t.code),false);
   covered.add(t.code);matched++;
   const skills=taskSkillCoverage(t,activity,assembly);
   assert.deepEqual(skills.technicalCodes,selected,t.code);
   assert.ok(skills.methodCodes.length>0&&skills.methodCodes.every(x=>skills.codes.includes(x)));
   for(const code of selected){
    const skill=master.get(code);
    assert.ok(skill?.active&&skill.label.endsWith(' — application and improvement'));
    assert.ok(!skills.methodCodes.includes(code));
    used.add(code);
   }
  }
  assert.ok(matched>0,id);
 }
 assert.equal(Object.keys(spec.assemblies).length,417);
 assert.equal(covered.size,4629);
 assert.equal(used.size,192);
});

test('task and activity inherit mandatory technical skills, with retired codes flagged for review',()=>{
 const {assembly,activity,task}=fixture('0836');
 const [code]=interventionSkillCodes(task,activity,assembly);
 const base=enrichAssetActivity(activity,assembly);
 const refs={skills:'HRM/skillsMaster',disciplines:'MNT/disciplines',riskLevels:'MNT/riskLevels',frequencyUnits:'MNT/pmFrequencyUnits',activityModes:'MNT/pmActivityModes',machineStates:'SAF/pmMachineStates',internalEnergy:'SAF/hazardousEnergy',externalEnergy:'AST/utilitySupplies',durationUnits:'MNT/maintenanceDurations',activityClasses:'SAF/activityClasses',decisionQuestions:'SAF/taskDecisionQuestions'};
 const live=Object.fromEntries(Object.entries(refs).map(([key,ref])=>{
  const [module,name]=ref.split('/');
  return [key,DEFAULT_MODULE_METADATA[module].find(x=>x.key===name)!.items];
 })) as unknown as LiveReferences;
 const projected=alignActivityReferences(base,live);
 const find=(a:any)=>a.tasks.find(t=>t.code===task.code);
 for(const row of [projected,find(projected)]){
  assert.ok(row.requiredSkills.includes(code));
  assert.ok(row.skillRequirements.some(r=>r.code===code&&r.requirement==='M'));
 }
 const retired=alignActivityReferences(base,{...live,skills:live.skills.map(s=>s.code===code?{...s,active:false}:s)});
 assert.ok(!find(retired).technicalSkillCodes.includes(code));
 assert.ok(find(retired).unmappedSkillReferences.includes(code));
 assert.ok(retired.defaultsReviewRequired);
 assert.equal(retired.executionAuthorized,false);
 assert.deepEqual(find(retired).decisionTree,find(projected).decisionTree);
});
