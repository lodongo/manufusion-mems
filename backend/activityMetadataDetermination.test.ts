import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MAINTENANCE_DURATION_UNITS,durationFromMinutes,durationText,minutesFromQuantity,unitMinutes,validDuration} from '../src/shared/maintenanceDuration';
import {ENERGY_FAMILIES,energyFamilies,energyFamiliesOfCode,energyQuestionRequirements} from './energyFamilies';
import {assetEnergyDefaults,alignedTaskDecision,determineDurations,enrichAssetActivity,enrichPmActivity,riskEnergyCodes,statutoryActivitiesForAssembly} from './assetPmMasterDefaults';
import {alignActivityReferences,taskEnergyAligned,type LiveReferences} from './libraryStandardTypes';
// The reference activities are kept in the library as a reference part.
const REFERENCE_ACTIVITIES=(JSON.parse(readFileSync(new URL('./assetEngineeringData/reference-activities.json',import.meta.url),'utf8')) as {activities:Array<{code:string;asset:string;assembly:string;technology:string;tasks:Array<Record<string,unknown>>}&Record<string,unknown>>}).activities;
import {DEFAULT_MODULE_METADATA} from './moduleDefaults';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {HR_SKILL_DEFAULTS} from './hrSkillsDefaults';
import {HR_SKILL_EXPANDED} from './hrSkillsExpanded';
import {TASK_QUESTIONS,taskDecisionPath} from './safTaskDecision';
import {isObj,type Obj} from './core';

const saf=(key:string)=>(SAF_DEFAULT_LISTS.find(l=>l.key===key)?.items||[]) as unknown as Obj[];
const mnt=(key:string)=>(DEFAULT_MODULE_METADATA.MNT.find(l=>l.key===key)?.items||[]) as unknown as Obj[];
const draft=(t:Obj)=>(t.decisionTree as Obj).draftReview as Obj;
const referenceAssembly=(a:Obj)=>({name:String(a.assembly),description:[a.asset,a.technology].join(' '),technology:String(a.technology)});

test('duration units follow the GitHub MNT maintenanceDurations list and are synchronized to the database',()=>{
 const live=mnt('maintenanceDurations');
 assert.deepEqual(live.map(x=>[x.code,x.label]),MAINTENANCE_DURATION_UNITS.map(u=>[u.code,u.label]));
 assert.match(readFileSync(new URL('./moduleDefaults.ts',import.meta.url),'utf8'),/'maintenanceFrequencies','maintenanceDurations'\]\.includes\(l\.key\)/);
 assert.equal(unitMinutes('DUR-002'),60);assert.equal(unitMinutes('Days'),1440);assert.equal(unitMinutes('bogus'),0);
 assert.equal(minutesFromQuantity(1.5,'DUR-002'),90);assert.equal(minutesFromQuantity(0,'DUR-001'),0);
});

test('duration quantity and unit always convert back to exact minutes',()=>{
 assert.deepEqual([durationFromMinutes(45,'source').unitCode,durationFromMinutes(45,'source').quantity],['DUR-001',45]);
 assert.deepEqual([durationFromMinutes(90,'source').unitCode,durationFromMinutes(90,'source').quantity],['DUR-001',90]);
 assert.deepEqual([durationFromMinutes(135,'source').unitCode,durationFromMinutes(135,'source').quantity],['DUR-002',2.25]);
 assert.deepEqual([durationFromMinutes(125,'source').unitCode,durationFromMinutes(125,'source').quantity],['DUR-001',125]);
 assert.deepEqual([durationFromMinutes(4320,'source').unitCode,durationFromMinutes(4320,'source').quantity],['DUR-003',3]);
 for(const m of [1,5,59,60,119,120,121,480,1440,2879,2880,3000,10080]){const d=durationFromMinutes(m,'apportioned');assert.ok(validDuration(d),String(m));assert.equal(Math.round(d.quantity*unitMinutes(d.unitCode)),m);}
 assert.equal(durationFromMinutes(30,'source').reviewRequired,false);
 assert.equal(durationFromMinutes(30,'standard_estimate').reviewRequired,true);
 assert.equal(validDuration({unitCode:'DUR-002',quantity:1,minutes:61}),false);
 assert.equal(durationText(durationFromMinutes(150,'source')),'2.5 Hours');
 assert.equal(durationText(null,20),'20 min');
});

test('activity minutes are split across tasks by working method; missing data becomes a flagged estimate',()=>{
 const tasks=[{decisionTree:{draftReview:{method:'isolated'}}},{decisionTree:{draftReview:{method:'non_contact'}}},{decisionTree:{draftReview:{method:'non_contact'}}}];
 const split=determineDurations({estimatedDurationMinutes:60},tasks);
 assert.deepEqual(split.tasks.map(t=>t.minutes),[30,15,15]);
 assert.ok(split.tasks.every(t=>t.basis==='apportioned'));
 assert.equal(split.activity.basis,'source');
 const odd=determineDurations({estimatedDurationMinutes:17},tasks);
 assert.equal(odd.tasks.reduce((n,t)=>n+t.minutes,0),17);
 const summed=determineDurations({},[{estimatedDurationMinutes:20},{durationQuantity:1,durationUnitCode:'DUR-002'}]);
 assert.equal(summed.activity.minutes,80);assert.equal(summed.activity.basis,'task_sum');
 const estimated=determineDurations({},tasks);
 assert.equal(estimated.activity.basis,'standard_estimate');assert.equal(estimated.activity.reviewRequired,true);
 const tight=determineDurations({estimatedDurationMinutes:2},tasks);
 assert.ok(tight.issues.some(i=>i.startsWith('duration:')));
 const over=determineDurations({estimatedDurationMinutes:30},[{estimatedDurationMinutes:25},{estimatedDurationMinutes:25}]);
 assert.ok(over.issues.some(i=>/exceeds the activity/.test(i)));
});

test('energy families come from the SAF hazardous-energy families and utility categories',()=>{
 assert.deepEqual(ENERGY_FAMILIES.map(f=>f.internal),['SAF_03_01','SAF_03_02','SAF_03_03','SAF_03_04','SAF_03_05','SAF_03_06','SAF_03_07','SAF_03_08','SAF_03_09','SAF_03_10']);
 for(const item of saf('hazardousEnergy'))assert.equal(energyFamiliesOfCode(String(item.code)).length,1,String(item.code));
 const services=new Set(['21','25','31']);
 for(const item of saf('externalEnergySources')){const code=String(item.code),cat=code.slice(4,6);assert.equal(energyFamiliesOfCode(code).length>0,!services.has(cat),code);}
 assert.deepEqual(energyQuestionRequirements(['electrical']),{moving:false,otherExposure:true});
 assert.deepEqual(energyQuestionRequirements(['mechanical']),{moving:true,otherExposure:false});
 assert.deepEqual(energyQuestionRequirements(['hydraulic']),{moving:true,otherExposure:true});
});

test('every recommended energy code exists in the GitHub SAF and utility masters',()=>{
 const master=new Set([...saf('hazardousEnergy'),...saf('externalEnergySources')].map(x=>String(x.code)));
 const src=readFileSync(new URL('./assetPmMasterDefaults.ts',import.meta.url),'utf8');
 const used=[...new Set((src.match(/'(SAF_03_\d\d_\d{3}|UTL-\d\d-\d{3})'/g)||[]).map(x=>x.slice(1,-1)))];
 assert.ok(used.length>100);
 assert.deepEqual(used.filter(c=>!master.has(c)),[]);
 assert.deepEqual(assetEnergyDefaults({name:'Static support frame'}).energySourceCodes,[]);
 const motor=assetEnergyDefaults({name:'AC induction motor'});
 assert.ok(motor.energySourceCodes.includes('SAF_03_01_001')&&!motor.energySourceCodes.includes('SAF_03_09_006'));
 for(const name of ['Centrifugal pump','Belt conveyor','Hydraulic power unit','Steam boiler','Ammonia receiver','Server rack','Wind turbine pitch drive','Jaw crusher','Reverse osmosis unit','Storage tank']){
  assert.ok(assetEnergyDefaults({name}).energySourceCodes.length>0,name);
 }
});

test('SAF decision questions and classes in the GitHub safety metadata match the decision engine',()=>{
 assert.deepEqual(saf('taskDecisionQuestions').map(q=>[q.code,q.label]),TASK_QUESTIONS.map(([k,q])=>[k,q]));
 const classes=new Set(saf('activityClasses').map(c=>String(c.code)));
 for(const code of ['AC01','AC02','AC03','AC05','AC06','AC20','AC22'])assert.ok(classes.has(code),code);
});

test('stopped physical work answers the energy questions from the asset energy families',()=>{
 const electrical=alignedTaskDecision({name:'Tighten busbar terminations',screeningEnergySourceCodes:['SAF_03_01_102']}).draftReview;
 assert.equal(electrical.method,'isolated');
 assert.equal(electrical.proposedAnswers.moving,'no');
 assert.equal(electrical.proposedAnswers.otherExposure,'yes');
 assert.equal(electrical.proposedClassCode,'AC03');
 assert.deepEqual(electrical.isolationEnergySourceCodes,['SAF_03_01_102']);
 assert.equal(electrical.energyAlignment.aligned,true);
 const filler=assetEnergyDefaults({name:'Rotary beverage filler'}).energySourceCodes;
 const physical=alignedTaskDecision({name:'Replace filling valve seals',screeningEnergySourceCodes:filler}).draftReview;
 assert.equal(physical.proposedAnswers.moving,'yes');assert.equal(physical.proposedAnswers.otherExposure,'yes');
 assert.ok(physical.isolationEnergySourceCodes.length>5&&physical.isolationEnergySourceCodes.every((c:string)=>filler.includes(c)));
 assert.match(physical.questions.find((q:Obj)=>q.key==='otherExposure').basis,/Electrical/);
 const desk=alignedTaskDecision({name:'Review vibration trend records',screeningEnergySourceCodes:filler}).draftReview;
 assert.equal(desk.proposedClassCode,'AC01');assert.deepEqual(desk.isolationEnergySourceCodes,[]);assert.equal(desk.energyAlignment.aligned,true);
 const handoff=alignedTaskDecision({name:'Escalate repeatable deviation for specialist isolated inspection',screeningEnergySourceCodes:filler}).draftReview;
 assert.equal(handoff.method,'non_contact');
 const deEnergized=alignedTaskDecision({name:'Review connector and cable condition under approved de-energized inspection',screeningEnergySourceCodes:['SAF_03_01_013']}).draftReview;
 assert.equal(deEnergized.method,'isolated');assert.equal(deEnergized.proposedClassCode,'AC03');
 const unknown=alignedTaskDecision({name:'Replace bearing'}).draftReview;
 assert.equal(unknown.energyAlignment.aligned,false);assert.match(unknown.energyAlignment.basis,/not determined/);
});

test('every reference activity has duration unit and quantity, skills, asset energy and energy-aligned SAF answers',()=>{
 let tasks=0;
 for(const source of REFERENCE_ACTIVITIES){
  const a=enrichAssetActivity(source as unknown as Obj,referenceAssembly(source as unknown as Obj));
  assert.ok(validDuration(a.durationDetermination),source.code);
  assert.equal(a.durationUnitCode,(a.durationDetermination as Obj).unitCode);
  assert.ok(Array.isArray(a.requiredSkills)&&a.requiredSkills.length>0,source.code);
  assert.ok(Array.isArray(a.energySourceCodes)&&a.energySourceCodes.length>0,source.code);
  assert.deepEqual(a.determinationIssues,[],source.code);
  assert.equal((a.determination as Obj).complete,true,source.code);
  const rows=(a.tasks as Obj[]);let total=0;
  for(const t of rows){
   tasks++;total+=Number(t.estimatedDurationMinutes);
   assert.ok(validDuration(t.durationDetermination),String(t.code));
   assert.ok(Array.isArray(t.requiredSkills)&&t.requiredSkills.length>0,String(t.code));
   const d=draft(t),answers=d.proposedAnswers as Record<string,string>,path=taskDecisionPath(answers);
   assert.ok(d.proposedClassCode&&path.decision.code===d.proposedClassCode,String(t.code));
   assert.ok(taskEnergyAligned(t),String(t.code));
   const need=energyQuestionRequirements(energyFamilies(t.energySourceCodes as string[]));
   if(['isolated','controlled_motion'].includes(String(d.method))){
    if(need.moving)assert.equal(answers.moving,'yes',String(t.code));
    if(need.otherExposure)assert.equal(answers.otherExposure,'yes',String(t.code));
    assert.ok((t.isolationEnergySourceCodes as string[]).length>0,String(t.code));
   }
  }
  assert.equal(total,(a.durationDetermination as Obj).minutes,source.code);
 }
 assert.equal(tasks,REFERENCE_ACTIVITIES.reduce((n,a)=>n+a.tasks.length,0));
});

test('statutory activities carry the same complete determination',()=>{
 const names=['Boiler shell','Air receiver','Overhead crane hoist','Pressure vessel','Flue gas exhaust stack','Fire pump'];
 let n=0;
 for(const [i,name] of names.entries())for(const a of statutoryActivitiesForAssembly({code:'ASM-T-'+i,name})){
  n++;
  assert.deepEqual(a.determinationIssues,[],name+' '+a.code);
  assert.equal((a.durationDetermination as Obj).minutes,90);
  assert.ok((a.tasks as Obj[]).every(t=>validDuration(t.durationDetermination)&&taskEnergyAligned(t)));
 }
 assert.ok(n>=7);
});

test('catalogue alignment verifies duration units, SAF classes and question wording against live lists',()=>{
 const live:LiveReferences={
  skills:[...HR_SKILL_DEFAULTS,...HR_SKILL_EXPANDED] as unknown as Obj[],disciplines:mnt('disciplines'),riskLevels:mnt('riskLevels'),frequencyUnits:mnt('pmFrequencyUnits'),activityModes:mnt('pmActivityModes'),machineStates:saf('pmMachineStates'),
  internalEnergy:saf('hazardousEnergy'),externalEnergy:(DEFAULT_MODULE_METADATA.AST.find(l=>l.key==='utilitySupplies')?.items||[]) as unknown as Obj[],
  durationUnits:mnt('maintenanceDurations').map(u=>u.code==='DUR-001'?{...u,label:'Mins'}:u),activityClasses:saf('activityClasses'),decisionQuestions:saf('taskDecisionQuestions').map(q=>q.code==='routine'?{...q,label:'Routine production task?'}:q),
 };
 const a=statutoryActivitiesForAssembly({code:'ASM-T-9',name:'Boiler shell'})[0];
 const aligned=alignActivityReferences(a,live);
 assert.equal((aligned.durationDetermination as Obj).unit,'Mins');
 const task=(aligned.tasks as Obj[])[0];
 assert.equal(((task.decisionTree as Obj).questions as Obj[])[0].question,'Routine production task?');
 assert.ok(!(aligned.metadataIssues as string[]).some(i=>/duration|SAF/.test(i)),(aligned.metadataIssues as string[]).join('; '));
 const broken=alignActivityReferences(a,{...live,durationUnits:[],activityClasses:live.activityClasses.filter(c=>c.code!=='AC03')});
 assert.ok((broken.metadataIssues as string[]).some(i=>i==='duration: unit or quantity not determined'));
 assert.ok((broken.metadataIssues as string[]).some(i=>/SAF activity class AC03 inactive or missing/.test(i)));
 assert.equal(isObj(broken.determination)&&broken.determination.complete,false);
});

test('linked SAF risk scenarios evidence the asset energy; passive structures need no isolation',()=>{
 assert.deepEqual(riskEnergyCodes({exposureScenario:'Entanglement during unexpected start-up; electric shock from a damaged cable'}).sort(),['SAF_03_01_013','SAF_03_02_010']);
 // SAF hazard master category (Mechanical) is used when the wording names no energy.
 assert.deepEqual(riskEnergyCodes({exposureScenario:'Exposure during task',safetyReferences:{hazardCodes:['SAF_01_01_001']}}),['SAF_03_02_010']);
 const evidenced=enrichPmActivity({name:'Service widget',tasks:[{name:'Replace worn component',riskProfileRefs:['R1']}]},{name:'Widget assembly'},[{code:'R1',exposureScenario:'Crushing by moving parts and hydraulic pressure release'}]);
 assert.equal((evidenced.determination as Obj).energy&&((evidenced.determination as Obj).energy as Obj).basis,'risk_profile');
 const task=(evidenced.tasks as Obj[])[0],answers=draft(task).proposedAnswers as Record<string,string>;
 assert.equal(answers.moving,'yes');assert.equal(answers.otherExposure,'yes');assert.ok(taskEnergyAligned(task));
 const roof=enrichPmActivity({name:'Roof inspection',tasks:[{name:'Visual inspection of roof panels from the walkway'},{name:'Replace damaged roof panel'}]},{name:'Roof structure'});
 assert.equal(((roof.determination as Obj).energy as Obj).basis,'passive_structure');
 assert.deepEqual(roof.determinationIssues,[]);
 assert.ok((roof.tasks as Obj[]).every(taskEnergyAligned));
 const unknown=enrichPmActivity({name:'Service',tasks:[{name:'Replace part'}]},{name:'Widget'});
 assert.ok((unknown.determinationIssues as string[]).some(i=>i.startsWith('energy:')));
});

test('every task reaches an SAF activity class and every task and activity has M/D disciplines and skills',()=>{
 const classes=new Set(saf('activityClasses').map(c=>String(c.code)));
 const a=enrichPmActivity({name:'Drive service',tasks:[{name:'Replace motor wiring terminations'},{name:'Replace drive coupling and check alignment'},{name:'Do the thing'},{name:'Live electrical work'}]},{name:'Widget'});
 const disciplines=a.disciplineRequirements as Obj[];
 assert.ok(disciplines.some(r=>r.code==='DIS-003'&&r.requirement==='M'),JSON.stringify(disciplines));
 assert.ok(disciplines.some(r=>r.code==='DIS-002'&&r.requirement==='M'),JSON.stringify(disciplines));
 for(const t of a.tasks as Obj[]){
  assert.ok((t.disciplineRequirements as Obj[]).some(r=>r.requirement==='M'),String(t.name));
  const skills=t.skillRequirements as Obj[];
  assert.ok(skills.some(r=>r.requirement==='M'),String(t.name));
  assert.ok(skills.every(r=>r.requirement==='M'||r.requirement==='D'));
  assert.ok(classes.has(String(draft(t).proposedClassCode)),String(t.name)+' '+draft(t).proposedClassCode);
  const path=taskDecisionPath(draft(t).proposedAnswers as Record<string,string>);
  assert.equal(path.decision.code,draft(t).proposedClassCode);
 }
 assert.ok((a.skillRequirements as Obj[]).some(r=>r.requirement==='M'));
 const bare=enrichPmActivity({name:'Untitled',tasks:[{name:'Task'}]},{});
 assert.equal(((bare.disciplineRequirements as Obj[])[0] as Obj).requirement,'M');
 assert.equal(bare.primaryDisciplineCode,'DIS-002');
});
