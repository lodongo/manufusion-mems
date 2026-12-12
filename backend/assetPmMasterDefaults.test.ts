import test from 'node:test';
import assert from 'node:assert/strict';
import {assetEnergyDefaults,enrichPmActivity,statutoryActivitiesForAssembly,canonicalRiskReferences,reconcileLiveSkills,riskBandCode,alignedTaskDecision} from './assetPmMasterDefaults';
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
