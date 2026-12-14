import test from 'node:test';
import assert from 'node:assert/strict';
import {FILLER_BOWL_FMEA_ACTIVITIES as activities} from './assetFmeaFillerBowl';
import {MAINTENANCE_PROGRAM_V2} from '../src/shared/maintenanceProgramClassification';
import {INJURY_NATURE_MASTER,MITIGATION_MEASURE_MASTER} from './safHazardControlLibrary';
import {V4_CANDIDATE_ACTIVITIES} from './assetCatalogueV4Candidates';
test('bowl FMEA authored content covers every existing maintenance subcategory and retains distinct stable activity identifiers',()=>{
 assert.equal(activities.length,35);
 assert.deepEqual(new Set(activities.map(a=>a.maintenanceSubcategoryCode)),new Set(MAINTENANCE_PROGRAM_V2.flatMap(c=>c.subcategories.map(s=>s.code))));
 assert.equal(new Set(activities.map(a=>a.code)).size,activities.length);
 assert.equal(new Set(activities.map(a=>a.name)).size,activities.length);
 assert.equal(activities.reduce((n,a)=>n+a.tasks.length,0),105);
 for(const a of activities){
  assert.ok(a.fmea.function&&a.fmea.failureMode&&a.fmea.potentialCause&&a.fmea.localAndSystemEffect&&a.fmea.trigger&&a.expectedEndState);
  assert.ok(a.requiredSkills.length&&a.primaryDisciplineCode);
  assert.equal(a.executionAuthorized,false);
  assert.equal(a.fmea.rpn,null);
  assert.ok(V4_CANDIDATE_ACTIVITIES.some(c=>c.code===a.code));
  assert.equal(a.estimatedDurationMinutes,a.tasks.reduce((n,t)=>n+t.estimatedDurationMinutes,0));
  for(const [i,t] of a.tasks.entries()){
   assert.equal(t.sequence,i+1);assert.ok(t.action.length>20&&t.requiredSkills.length&&t.risks.length);
   assert.equal(t.executionAuthorized,false);
   for(const r of t.risks){
    assert.ok(r.hazardCodes.length&&r.injuryCodes.length&&r.mitigationCodes.length);
    assert.ok(r.injuryCodes.every(c=>INJURY_NATURE_MASTER.some(x=>x.code===c)));
    assert.ok(r.mitigationCodes.every(c=>MITIGATION_MEASURE_MASTER.some(x=>x.code===c)));
    assert.equal(r.initialRatings,null);assert.equal(r.residualRatings,null);assert.equal(r.unverifiedControlsReduceRisk,false);
   }
  }
 }
});
