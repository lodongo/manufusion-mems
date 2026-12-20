import test from 'node:test';
import assert from 'node:assert/strict';
import {pmSafetyRequirements,withCatalogueTaskSafety} from './catalogueSafety';

test('site task edits retain permits and isolation holds across reorder without replacing local evidence',()=>{
 const source={id:'T2',sourceTaskCode:'A-02',name:'Inspect',machineState:'STOPPED_ISOLATED',isolationReviewRequired:true,
  risks:[{sourceRiskCode:'R-02'}],permitCodes:['SAF_08_01_003'],decisionTree:{draftReview:{proposedConclusion:'Confirm isolation sources.'}}};
 const edited={id:'T2',name:'Local method',duration:37,risks:[{sourceRiskCode:'R-02'}],decisionTree:{answers:{routine:'no'}}};
 const task=withCatalogueTaskSafety(edited,[source]);
 assert.equal(task.name,'Local method');
 assert.equal(task.duration,37);
 assert.deepEqual(task.permitCodes,source.permitCodes);
 assert.deepEqual((task.decisionTree as typeof edited.decisionTree).answers,edited.decisionTree.answers);
 assert.equal(task.isolationReviewRequired,true);
 assert.equal(task.executionAuthorized,false);
 const unrelated={...edited,risks:[]};
 assert.deepEqual(withCatalogueTaskSafety(unrelated,[source]),unrelated);
});

test('manual PM answers cannot bypass task isolation, permit inheritance or activity risk',()=>{
 const a={governingClass:'AC03',permits:['SAF_08_01_003'],tasks:[{machineState:'STOPPED_ISOLATED',permitCodes:['SAF_08_01_001'],
  decisionTree:{draftReview:{proposedClassCode:'AC03',additionalClassCodes:['AC07']}}}]};
 assert.match(pmSafetyRequirements(a,'AC01',[]).issue,/No Risk/);
 assert.match(pmSafetyRequirements(a,'AC02',[]).issue,/isolated task/);
 const pm=pmSafetyRequirements(a,'AC03',[]);
 assert.equal(pm.issue,'');
 assert.deepEqual(pm.classCodes,['AC03','AC07']);
 assert.deepEqual(pm.permitCodes,['SAF_08_01_003','SAF_08_01_001']);
 assert.equal(pmSafetyRequirements({governingClass:'AC01'},'AC01',[]).issue,'');
});

test('a multi-stage activity keeps both its live test and its separate isolated task',()=>{
 const activity={governingClass:'AC05',taskClasses:['AC05','AC03'],tasks:[{machineState:'RUNNING'},{machineState:'STOPPED_ISOLATED'}]};
 const pm=pmSafetyRequirements(activity,'AC05',[]);
 assert.equal(pm.issue,'');
 assert.deepEqual(pm.classCodes,['AC05','AC03']);
 assert.deepEqual(pm.permitCodes,['SAF_08_01_006','SAF_08_01_003']);
});

test('saved site work with different instructions cannot inherit the records-only boundary',()=>{
 const source={id:'T2',sourceTaskCode:'P-T02',name:'Review records',machineState:'NO_INTERVENTION',
  instructions:'Desktop only',decisionTree:{draftReview:{methodBasis:'reviewed_records'}}};
 const site={id:'T2',name:source.name,instructions:'Inspect at the equipment',decisionTree:{answers:{body:'yes'}}};
 const updated=withCatalogueTaskSafety(site,[source]) as Record<string,any>;
 assert.equal(updated.instructions,site.instructions);
 assert.equal(updated.decisionTree.answers.body,'yes');
 assert.equal(updated.decisionTree.draftReview.scopeGate.answer,'no');
 assert.notEqual(updated.machineState,'NO_INTERVENTION');
 assert.match(pmSafetyRequirements({tasks:[source]},'AC03',[updated]).issue,/P-T02.*saved site method/);
});
