import test from 'node:test';
import assert from 'node:assert/strict';
import {assetEnergyDefaults,enrichPmActivity,statutoryActivitiesForAssembly,canonicalRiskReferences,reconcileLiveSkills,riskBandCode,alignedTaskDecision,enrichAssetActivity,taskDisciplines,draftDecisionReview,relevantTaskSkills,frequency} from './assetPmMasterDefaults';
import {isObj,type Obj} from './core';
import {SAF_DEFAULT_LISTS} from './safDefaults';
test('asset energy candidates use exact SAF master codes, not fabricated physical points',()=>{
 const e=assetEnergyDefaults({code:'ASM-T-1',name:'AC induction motor'});
 assert.ok(e.energySourceCodes.includes('SAF_03_01_001'));
 assert.equal(e.verificationRequired,true);
 assert.equal(e.complete,false);
 assert.deepEqual(assetEnergyDefaults({code:'A',name:'Static support frame'}).energySourceCodes,[]);
 assert.ok(assetEnergyDefaults({code:'A',name:'Electric motor'}).energySourceCodes.includes('SAF_03_01_013'));
});
test('asset PM enrichment preserves explicit recurrence and distinct check/do fields',()=>{
 const a=enrichPmActivity({name:'Check and adjust belt tension',nature:'Check & Do',frequency:{unit:'week',cycleLength:2},requiredSkills:['HR_SK_001_002'],tasks:[]},{name:'Drive belt'});
 assert.equal(a.activityModeCode,'check_do');
 assert.equal(a.pmActivityMode,'execute');
 assert.equal(a.machineState,'non_run');
 assert.ok(isObj(a.frequency)&&a.frequency.unit==='week'&&a.frequency.cycleLength===2);
 assert.ok(Array.isArray(a.requiredSkills)&&a.requiredSkills.length>=2);
 assert.equal(a.executionAuthorized,false);
 assert.equal(a.riskLevelCode,'RIS-006');
});
test('legal candidates are assembly specific and never assume a legal interval',()=>{
 const a=statutoryActivitiesForAssembly({code:'ASM-T-001',name:'Boiler shell'});
 assert.ok(a.some(x=>x.statutoryInspectionCode==='SI-PR-02'));
 assert.ok(a.some(x=>x.statutoryInspectionCode==='SI-PR-09'));
 assert.ok(a.every(x=>x.maintenanceSubcategoryCode==='MT02.05'&&x.frequency===null&&x.executionAuthorized===false));
 const f=statutoryActivitiesForAssembly({code:'ASM-T-002',name:'Flue gas exhaust stack'});
 assert.ok(f.some(x=>x.statutoryInspectionCode==='SI-EN-03'));
 assert.equal(statutoryActivitiesForAssembly({code:'ASM-T-003',name:'Label magazine'}).length,0);
});
test('unanswered safety screening stays incomplete; only explicit answers are retained',()=>{
 const d=alignedTaskDecision({name:'Inspect shaft'});
 assert.equal(d.recommendedClassCode,'');
 assert.equal(d.executionAuthorized,false);
 assert.equal(d.questions.length,12);
 assert.ok(d.questions.every(q=>q.answer===null));
 const a=enrichPmActivity({name:'Inspection',tasks:[{name:'Inspect',answers:{routine:'yes',stop:'yes'}},{name:'Check',answers:{routine:'yes',stop:'no'}}]});
 assert.ok(isObj(a.decisionTree)&&isObj(a.decisionTree.answers)&&a.decisionTree.answers.routine==='yes'&&!a.decisionTree.answers.stop);
});
test('canonical safety and live skill lookup does not invent identifiers',()=>{
 const r=canonicalRiskReferences({hazardCode:'SAF_01_02_001'},{injuryCodes:['does-not-exist'],mitigationCodes:[]});
 assert.ok(r.unmappedReferences.includes('does-not-exist'));
 const s=reconcileLiveSkills(['HR_SK_001_002'],[{code:'HR_NSK_001_001',label:'Shaft alignment — evaluation and diagnosis',category:'Engineering',subcategory:'Mechanical',active:true},{code:'HR_NSK_001_002',label:'Shaft alignment — application and improvement',category:'Engineering',subcategory:'Mechanical',active:true}]);
 assert.equal(s.codes.length,2);
 assert.deepEqual(s.unmapped,[]);
 assert.equal(riskBandCode('Critical'),'RIS-001');
 assert.equal(riskBandCode('Unknown'),'');
});
test('source SAF metadata contains controlled schedule and risk references',()=>{
 for(const key of ['pmMachineStates','taskDecisionQuestions','riskFactors','riskBands','hazardousEnergy','statutoryInspections'])assert.ok(SAF_DEFAULT_LISTS.some(x=>x.key===key));
});

test('filler recommendations resolve internal and external codes from the exact shared SAF master',()=>{
 const e=assetEnergyDefaults({name:'Rotary beverage filler'});
 const internal=SAF_DEFAULT_LISTS.find(x=>x.key==='hazardousEnergy')!.items;
 const external=SAF_DEFAULT_LISTS.find(x=>x.key==='externalEnergySources')!.items;
 for(const code of ['SAF_03_01_013','SAF_03_02_001','SAF_03_02_010','SAF_03_05_003'])assert.ok(e.internalEnergySourceCodes.includes(code)&&internal.some(x=>x.code===code),code);
 for(const code of ['UTL-03-002','UTL-03-003','UTL-08-001','UTL-17-001','UTL-17-002','UTL-17-003','UTL-17-004','UTL-18-004','UTL-10-001'])assert.ok(e.externalEnergySourceCodes.includes(code)&&external.some(x=>x.code===code),code);
 assert.equal(e.executionAuthorized,false);
 assert.equal(e.complete,false);
});
test('intrusive task descriptions suggest reviewable answers, never grant a safety verdict',()=>{
 const d=alignedTaskDecision({name:'Dismantle rotating shaft',instructions:'Remove guard. Reach into machine. Assess stored energy and chemical splash.'});
 assert.equal(d.suggestions.routine.answer,'no');
 assert.equal(d.suggestions.door.answer,'yes');
 assert.equal(d.suggestions.body.answer,'yes');
 assert.equal(d.suggestions.moving.answer,'yes');
 assert.equal(d.suggestions.otherExposure.answer,'yes');
 assert.equal(d.suggestions.infeasible,undefined);
 assert.equal(d.questions.find(q=>q.key==='door')?.suggestedAnswer,'yes');
 assert.equal(d.recommendedClassCode,'');
 assert.equal(d.executionAuthorized,false);
});

test('all maintenance categories share the controlled envelope without imposing PM recurrence',()=>{
 const assembly={name:'Rotary beverage filler'};
 for(const maintenanceCategoryCode of ['MT01','MT02','MT03']){
  const a=enrichAssetActivity({code:'test',maintenanceCategoryCode,name:'Inspect filling valve',frequency:{unit:'week',cycleLength:2},tasks:[{code:'T1',name:'Inspect rotating shaft',instructions:'Remove guard. Assess stored energy.'}]},assembly);
  assert.equal(a.maintenanceCategoryCode,maintenanceCategoryCode);
  assert.equal(a.frequencyApplicability,maintenanceCategoryCode==='MT02'?'scheduled':'not_applicable');
  if(maintenanceCategoryCode!=='MT02')assert.equal(a.frequency,null);
  assert.ok(Array.isArray(a.energySourceCodes)&&a.energySourceCodes.includes('UTL-17-001'));
  const task=(a.tasks as Obj[])[0];
  assert.ok(Array.isArray(task.energySourceCodes)&&task.energySourceCodes.includes('SAF_03_02_001'));
  assert.ok(isObj(task.decisionTree)&&task.decisionTree.executionAuthorized===false);
  assert.equal(a.executionAuthorized,false);
 }
});

test('bearing replacement defaults to quarterly review, not daily replacement',()=>{
 const a=enrichPmActivity({name:'Change bearing unit',maintenanceCategoryCode:'MT02',frequency:{unit:'day',cycleLength:1},tasks:[{name:'Replace bearing unit'}]}, {name:'Filler drive assembly'});
 assert.ok(isObj(a.frequency)&&a.frequency.unit==='month'&&a.frequency.cycleLength===3);
 const task=(a.tasks as Obj[])[0];
 assert.ok(Array.isArray(task.disciplineRequirements)&&task.disciplineRequirements.some(r=>isObj(r)&&r.code==='DIS-002'&&r.requirement==='M'));
 assert.ok(!JSON.stringify(a.disciplineRequirements).includes('DIS-066'));
});
test('tasks distinguish direct mandatory disciplines from related desired disciplines',()=>{
 const rows=taskDisciplines({name:'Calibrate pressure transmitter'}, {name:'Service filler mechanical mounting'}, {name:'Filling carousel'});
 assert.ok(rows.some(r=>r.code==='DIS-005'&&r.requirement==='M'));
 assert.ok(rows.some(r=>r.code==='DIS-002'&&r.requirement==='D'));
 assert.ok(!rows.some(r=>r.code==='DIS-066'));
});
test('draft decision has all exact questions but does not grant authorization',()=>{
 const d=draftDecisionReview({name:'Replace bearing unit'});
 assert.equal(d.questions.length,12);
 assert.equal(d.proposedClassCode,'AC03');
 assert.equal(d.executionAuthorized,false);
 assert.ok(d.questions.some(q=>q.status==='scenario_assumption'));
 const uncertain=draftDecisionReview({name:'Observe instrument display'});
 assert.ok(uncertain.questions.some(q=>q.status==='not_applicable_to_branch'));
 assert.equal(uncertain.proposedClassCode,'AC01');
 const jog=draftDecisionReview({name:'Replace bearing',instructions:'Controlled jogging required'});
 assert.equal(jog.proposedClassCode,'AC22');
});

test('legacy multidisciplinary is an existing identity, never a new selectable discipline',async()=>{
 const {resolveLegacyDisciplineRequirements,legacyDisciplineIdentity,primaryDiscipline}=await import('../src/shared/disciplineRequirements');
 assert.equal(legacyDisciplineIdentity('DIS-066','DIS-066',true),true);
 assert.equal(legacyDisciplineIdentity('','DIS-066',false),false);
 assert.equal(legacyDisciplineIdentity('DIS-002','DIS-066',true),false);
 assert.deepEqual(resolveLegacyDisciplineRequirements(undefined,'DIS-066'),[]);
 const fallback=[{code:'DIS-002',requirement:'M'},{code:'DIS-003',requirement:'D'}];
 assert.deepEqual(resolveLegacyDisciplineRequirements(undefined,'DIS-066',fallback),fallback);
 assert.equal(primaryDiscipline(resolveLegacyDisciplineRequirements(fallback,'DIS-066')),'DIS-002');
 assert.deepEqual(resolveLegacyDisciplineRequirements(undefined,'DIS-003'),[{code:'DIS-003',requirement:'M'}]);
});

test('task skill recommendations select exact HR technical topics and distinguish check from action',()=>{
 const check=relevantTaskSkills({name:'Inspect bearing unit'});
 const action=relevantTaskSkills({name:'Replace bearing unit'});
 assert.ok(check.includes('HR_NSK_063_009'));
 assert.ok(action.includes('HR_NSK_063_010'));
 assert.ok(!action.includes('HR_NSK_063_009'));
 const cip=relevantTaskSkills({name:'Execute CIP cycle'});
 assert.ok(cip.includes('HR_NSK_073_006'));
 assert.ok(!cip.includes('HR_NSK_063_010'));
 assert.ok(relevantTaskSkills({name:'Unspecified task'}).length>0);
});
test('every screening draft includes a conclusion or explicit hold, without execution authorization',()=>{
 const known=draftDecisionReview({name:'Replace bearing unit'});
 assert.equal(known.proposedClassCode,'AC03');
 assert.ok(known.proposedConclusion.includes('LOTO'));
 const unknown=draftDecisionReview({name:'Observe instrument display'});
 assert.equal(unknown.conclusionStatus,'proposed');
 assert.equal(unknown.proposedClassCode,'AC01');
 assert.equal(unknown.executionAuthorized,false);
 assert.equal(unknown.questions.length,12);
});

test('component-specific maintenance recommendations resolve into the GitHub HR seed',async()=>{
 const {HR_SKILL_EXPANDED}=await import('./hrSkillsExpanded');
 const live=HR_SKILL_EXPANDED as unknown as Obj[];
 const tasks=[{name:'Inspect mechanical mounting geometry'},{name:'Check drive belt tension'},{name:'Inspect filling valve'},{name:'Inspect CIP circuit'}];
 for(const task of tasks){
  const skills=reconcileLiveSkills(relevantTaskSkills(task),live).codes;
  assert.ok(skills.length>0,task.name);
  assert.ok(skills.every(code=>live.some(s=>s.code===code&&s.category&&s.subcategory)),task.name);
 }
 assert.equal(new Set(live.map(s=>s.code)).size,live.length);
});

test('specific packaging and utility tasks inherit matching new database skill codes',async()=>{
 const {HR_SKILL_EXPANDED}=await import('./hrSkillsExpanded');
 const live=HR_SKILL_EXPANDED as unknown as Obj[];
 for(const [name,code] of [['Inspect steam trap','HR_MSK_106_001'],['Inspect filler carousel','HR_MSK_107_001'],['Inspect bearing clearance','HR_MSK_101_001'],['Verify hazardous energy','HR_MSK_110_001']]){
  const refs=reconcileLiveSkills(relevantTaskSkills({name}),live).codes;
  assert.ok(refs.includes(code),name);
 }
});

test('task method proposals distinguish CIP guarded observation from isolated access and never confirm them',()=>{
 const visual=alignedTaskDecision({name:'Operator visual inspection of CIP spray system',instructions:'Guarded observation from outside the danger zone only.'});
 assert.equal(visual.draftReview.proposedClassCode,'AC01');
 assert.equal(visual.draftReview.proposedAnswers.body,'no');
 assert.equal(visual.recommendedClassCode,'');
 assert.equal(visual.executionAuthorized,false);
 const physical=alignedTaskDecision({name:'Inspect CIP spray nozzles',instructions:'Remove guard. Assess chemical splash.'});
 assert.equal(physical.draftReview.proposedClassCode,'AC03');
 assert.equal(physical.draftReview.proposedAnswers.door,'yes');
 assert.equal(physical.draftReview.proposedAnswers.otherExposure,'yes');
 assert.equal(physical.executionAuthorized,false);
 const record=alignedTaskDecision({action:'Review CIP cycle records'});
 assert.equal(record.draftReview.proposedClassCode,'AC01');
 assert.equal(record.recommendedClassCode,'');
 const short=alignedTaskDecision({name:'Routine short intervention',answers:{routine:'yes',stop:'yes',body:'yes',door:'no',moving:'no',otherExposure:'no',inching:'no',minorProtected:'yes'}});
 assert.equal(short.draftReview.proposedClassCode,'AC02');
 assert.equal(short.executionAuthorized,false);
 // An undefined working method still reaches an SAF class: the conservative Full LOTO default, never a short intervention.
 const unspecified=alignedTaskDecision({name:'Routine short intervention'});
 assert.equal(unspecified.draftReview.proposedClassCode,'AC03');
 assert.equal(unspecified.draftReview.methodBasis,'conservative_default');
});
test('activity summary cannot collapse conflicting task controls into one decision',()=>{
 const a=enrichPmActivity({name:'CIP spray system inspection',tasks:[{name:'Review CIP cycle records'},{name:'Inspect spray nozzles',instructions:'Remove guard. Assess chemical splash.'}]});
 assert.ok(isObj(a.decisionTree)&&isObj(a.decisionTree.draftReview));
 const d=a.decisionTree.draftReview;
 assert.equal(d.proposedClassCode,'');
 assert.match(String(d.proposedConclusion),/Full LOTO/);
 assert.match(String(d.proposedConclusion),/No specific energy intervention/);
 assert.deepEqual(d.proposedAnswers,{});
 assert.equal(a.executionAuthorized,false);
});

test('catalogue routing covers every task without falsely closing unresolved SAF paths',()=>{
 const samples=[
  {name:'Observe instrument display'},
  {name:'Replace bearing unit'},
  {name:'Review CIP cycle records'},
  {name:'Operate with controlled inching',instructions:'Controlled jogging required'},
  {name:'Open the pressure vessel'},
  {name:'Confined space entry'},
  {name:'Live electrical work'}
 ];
 for(const task of samples){
  const d=draftDecisionReview(task);
  assert.match(d.routingClassCode,/^AC(?:0[1-9]|1[0-9]|2[0-2])$/);
  assert.equal(d.scopeGate.answer,d.proposedClassCode?'yes':'no');
  assert.equal(d.questions.length,12);
  assert.equal(d.executionAuthorized,false);
 }
 const uncertain=draftDecisionReview(samples[0]);
 assert.equal(uncertain.routingClassCode,'AC01');
 assert.equal(uncertain.proposedClassCode,'AC01');
 assert.ok(uncertain.questions.some(q=>q.status==='not_applicable_to_branch'));
 assert.equal(draftDecisionReview(samples[3]).routingClassCode,'AC22');
 assert.ok(draftDecisionReview(samples[4]).additionalClassCodes.includes('AC15'));
 assert.ok(draftDecisionReview(samples[5]).additionalClassCodes.includes('AC10'));
 assert.equal(draftDecisionReview(samples[6]).routingClassCode,'AC21');
 const noExposure=draftDecisionReview(samples[2]);
 assert.equal(noExposure.proposedClassCode,'AC01');
 assert.ok(noExposure.questions.some(q=>q.status==='not_applicable_to_branch'&&q.proposedAnswer===null));
});
test('task-linked hazard context prevents unsupported no-risk draft',()=>{
 const d=draftDecisionReview({name:'Review CIP cycle records',screeningHazardContext:'Chemical splash and caustic exposure'});
 assert.notEqual(d.proposedClassCode,'AC01');
 assert.equal(d.questions.find(q=>q.key==='otherExposure')?.proposedAnswer,'yes');
 assert.equal(d.executionAuthorized,false);
});

test('PM frequency proposals cover monitoring and condition-based families without inventing replacement or legal intervals',()=>{
 const cases=[
  {name:'Vibration trending',maintenanceSubcategoryCode:'MT02.04'},
  {name:'Operator basic condition check — base frame',maintenanceSubcategoryCode:'MT02.01'},
  {name:'Perform scheduled service — belts and pulleys',maintenanceSubcategoryCode:'MT02.02'},
  {name:'Inspect for signs of wear',maintenanceSubcategoryCode:'MT02.03'},
  {name:'Special assembly task',maintenanceSubcategoryCode:'MT02.02'},
 ];
 for(const a of cases){
  const p=frequency(a);assert.ok(p?.unit&&p.cycleLength>0,a.name);
 }
 assert.equal(frequency(cases[0])?.unit,'month');
 assert.equal(frequency(cases[1])?.unit,'day');
 assert.equal(frequency(cases[4])?.planningOnly,true);
 const bearing=frequency({name:'Replace bearings on condition',maintenanceSubcategoryCode:'MT02.03'});
 assert.equal(bearing?.planningOnly,true);
 const source=frequency({name:'Inspect gearbox',frequency:{unit:'hour',cycleLength:48}});
 assert.equal(source?.unit,'day');assert.equal(source?.cycleLength,2);
 const legal=enrichAssetActivity({name:'Statutory pressure vessel examination',maintenanceCategoryCode:'MT02',maintenanceSubcategoryCode:'MT02.05'});
 assert.equal(legal.frequency,null);
 assert.ok(isObj(legal.frequencyReview)&&legal.frequencyReview.unit==='month'&&legal.frequencyReview.cycleLength===1);
});

test('proposed task paths distinguish read-only observations, intrusive work and explicit motion; no unsupported energized exception',()=>{
 for(const [task,expected] of [
  [{name:'Observe instrument display'},'AC01'],
  [{name:'Inspect base frame',instructions:'Visual only from outside the guarding'},'AC01'],
  [{name:'Torque mounting fasteners',screeningAssemblyContext:'Conveyor drive'},'AC03'],
  [{name:'Controlled jogging required'},'AC22'],
  [{name:'Review records',screeningHazardContext:'Chemical splash'},'AC03']
 ] as const){
  const d=draftDecisionReview(task);
  assert.equal(d.proposedClassCode,expected,task.name);
  assert.equal(d.executionAuthorized,false);
  assert.ok(d.questions.every(q=>q.proposedAnswer==='yes'||q.proposedAnswer==='no'||q.status==='not_applicable_to_branch'));
 }
 for(const task of [{name:'Unspecified task'},{name:'Live electrical work'},{name:'Replace bearing and run the machine for functional test'}]){
  const d=draftDecisionReview(task);
  // Every task reaches an SAF class; undefined methods take the conservative path, explicit live work routes to live-equipment control.
  assert.equal(d.proposedClassCode,task.name==='Live electrical work'?'AC05':'AC03');
  assert.equal(d.methodBasis,'conservative_default');
  assert.equal(d.executionAuthorized,false);
 }
});
test('every task has actual HR work-method skills while technical coverage is not faked',async()=>{
 const {taskSkillCoverage}=await import('./assetPmMasterDefaults');
 const {HR_SKILL_EXPANDED}=await import('./hrSkillsExpanded');
 const live=HR_SKILL_EXPANDED as unknown as Obj[];
 for(const t of [{name:'Record defects'},{name:'Inspect bearing unit'},{name:'Unknown task'}]){
  const mapped=taskSkillCoverage(t);
  assert.ok(reconcileLiveSkills(mapped.codes,live).codes.length>0);
  assert.ok(mapped.methodCodes.length>0);
 }
 assert.ok(taskSkillCoverage({name:'Inspect bearing unit'}).technicalCodes.length>0);
 assert.equal(taskSkillCoverage({name:'Unknown task'}).technicalCodes.length,0);
});

test('PM event and cycle triggers are explicit and cannot become generic calendar estimates',async()=>{
 const {nonPeriodicRecurrence}=await import('./assetPmMasterDefaults');
 for(const [code,event] of [['FRQ-012','condition'],['FRQ-013','demand'],['FRQ-014','batch'],['FRQ-015','changeover']]){
  const r=nonPeriodicRecurrence(code);
  assert.ok(r?.kind==='event'&&r.event===event&&r.reviewRequired);
  assert.equal(frequency({frequencyCode:code,name:'Routine weekly check'}),null);
 }
 for(const code of ['FRQ-021','FRQ-022']){
  const r=nonPeriodicRecurrence(code);
  assert.ok(r?.kind==='cycle'&&r.cycleCount===(code==='FRQ-021'?5000:10000));
  assert.equal(frequency({frequencyCode:code,name:'Condition review'}),null);
 }
 assert.equal(frequency({frequencyCode:'FRQ-020'})?.unit,'operating_hour');
});

test('statutory tasks have stable parent-specific codes, resolve old local IDs and retain completion evidence',()=>{
 const source={code:'ASM-T-0001',name:'Boiler shell'};
 const activities=statutoryActivitiesForAssembly(source);
 assert.ok(activities.length>=2);
 const ids=new Set<string>();
 for(const a of activities){
  for(const [i,t] of (a.tasks as Obj[]).entries()){
   assert.equal(t.code,a.code+'-T0'+(i+1));
   assert.equal(t.legacyTaskCode,'T'+(i+1));
   assert.ok(t.completionEvidence&&Array.isArray(t.acceptanceCriteria)&&t.acceptanceCriteria.length);
   assert.ok(!ids.has(String(t.code)));ids.add(String(t.code));
  }
  assert.equal(a.frequency,null);
  assert.equal(a.legalApplicabilityRequired,true);
 }
});
