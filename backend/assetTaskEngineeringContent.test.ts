import test from 'node:test';
import assert from 'node:assert/strict';
import {authoredScope,componentCompetencies} from './assetTaskEngineeringContent';
import {alignedTaskDecision,taskSkillCoverage,reconcileLiveSkills} from './assetPmMasterDefaults';
import {HR_SKILL_DEFAULTS} from './hrSkillsDefaults';
import {HR_SKILL_EXPANDED} from './hrSkillsExpanded';
import type {Obj} from './core';
test('authored component mapping covers the actual PM examples without inventing HR IDs',()=>{
 const live=[...HR_SKILL_DEFAULTS,...HR_SKILL_EXPANDED] as unknown as Obj[];
 for(const [name,assembly] of [
  ['Operator basic condition check','Base frame and levelling feet'],
  ['Perform scheduled service','Belts and pulleys'],
  ['Inspect spray coverage','CIP spray and washdown system'],
  ['Inspect wear','Filling carousel'],
  ['Review alarms','Servo drive'],
  ['Inspect mounting','Pressure transmitter']
 ]){
  const result=componentCompetencies(name,assembly,'');
  assert.ok(result.focus&&result.codes.length,name);
  assert.equal(reconcileLiveSkills(result.codes,live).unmapped.length,0,name);
  const mapped=taskSkillCoverage({name},{name:'Routine condition inspection'},{name:assembly});
  assert.ok(mapped.technicalCodes.length>0,name);
 }
 assert.deepEqual(componentCompetencies('Unknown task','Unknown assembly','').codes,[]);
});
test('bounded authored scope is used to close the proposed tree for operator checks and isolated servicing',()=>{
 const external=authoredScope('Operator basic condition check','','Base frame','mounting condition and fasteners');
 assert.equal(external?.kind,'external');
 const inspection=alignedTaskDecision({name:'Operator basic condition check',screeningAssemblyContext:'Base frame and levelling feet',screeningComponentFocus:'mounting condition and fasteners'});
 assert.equal(inspection.draftReview.proposedClassCode,'AC01');
 assert.match(inspection.draftReview.scenario,/mounting condition and fasteners/);
 assert.equal(inspection.executionAuthorized,false);
 const service=alignedTaskDecision({name:'Perform scheduled service',screeningAssemblyContext:'Belts and pulleys',screeningComponentFocus:'belt condition and alignment'});
 assert.equal(service.draftReview.proposedClassCode,'AC03');
 assert.match(service.draftReview.scenario,/belt condition and alignment/);
 const evidence=alignedTaskDecision({name:'Record defects',screeningActivityContext:'CIP spray inspection'});
 assert.equal(evidence.draftReview.proposedClassCode,'AC01');
 assert.match(evidence.draftReview.scenario,/safe workstation/);
});
test('authored scope does not reinterpret intrusive, live or mixed work as safe observation',()=>{
 assert.equal(authoredScope('Operator basic condition check','Remove guard to inspect internally','',''),null);
 assert.equal(authoredScope('Visual inspection','Live electrical work','',''),null);
 assert.equal(authoredScope('Perform scheduled service','Replace belt and run the machine','',''),null);
 assert.equal(authoredScope('Functional test','Use approved guarded test station','','')?.kind,'guarded_test');
 const conflict=alignedTaskDecision({name:'Operator basic condition check',instructions:'Remove guard and inspect internally',screeningAssemblyContext:'Drive'});
 assert.notEqual(conflict.draftReview.proposedClassCode,'AC01');
});

test('chronological preparation, isolation, restoration and controlled test are distinct methods',()=>{
 const prepare=alignedTaskDecision({name:'Confirm belts and pulleys identity, scope, approved OEM/site instructions and acceptance limits',screeningComponentFocus:'belt tension and alignment'});
 assert.equal(prepare.draftReview.proposedClassCode,'AC01');
 const isolation=alignedTaskDecision({name:'Establish and verify the approved energy isolation and access boundary before intervention',screeningComponentFocus:'belt drive'});
 assert.equal(isolation.draftReview.proposedClassCode,'AC03');
 const restore=alignedTaskDecision({name:'Account for tools, parts and debris; restore guarding and the approved operating configuration',screeningComponentFocus:'belt drive'});
 assert.equal(restore.draftReview.proposedClassCode,'AC03');
 const test=alignedTaskDecision({name:'Functional test',instructions:'Use approved guarded test station'});
 assert.equal(test.draftReview.proposedClassCode,'AC20');
 for(const row of [prepare,isolation,restore,test])assert.equal(row.executionAuthorized,false);
});
