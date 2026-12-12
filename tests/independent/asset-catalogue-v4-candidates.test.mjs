import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {V4_CANDIDATE_ACTIVITIES,V4_CANDIDATE_COUNTS,V4_OPERATION_SUBCATEGORIES} from '../../backend/assetCatalogueV4Candidates.ts';
import {HR_SKILL_DEFAULTS} from '../../backend/hrSkillsDefaults.ts';
import {TASK_QUESTIONS,taskDecisionPath} from '../../backend/safTaskDecision.ts';
import {equipmentPreShiftScope} from '../../backend/equipmentPreShiftScope.ts';
test('V4 candidates have unique IDs, explicit asset context, active default skill, discipline and frequency references',()=>{
 const md=readFileSync('backend/moduleDefaults.ts','utf8');
 const skills=new Set(HR_SKILL_DEFAULTS.filter(s=>s.active).map(s=>s.code));
 const ids=new Set();
 for(const a of V4_CANDIDATE_ACTIVITIES){
  assert.ok(!ids.has(a.code));ids.add(a.code);
  assert.ok(a.asset&&a.assembly&&a.technology&&a.sector&&a.expectedEndState);
  assert.ok(md.includes('"code":"'+a.primaryDisciplineCode+'"'));
  assert.ok(a.requiredSkills.length>0&&a.requiredSkills.every(s=>skills.has(s)));
  assert.equal(a.executionAuthorized,false);assert.equal(a.reviewRequired,true);
  if(a.category==='Preventive'){assert.ok(a.frequency);assert.ok(md.includes('"code":"'+a.frequency.referenceCode+'"'));assert.ok(a.frequency.oemConfirmationRequired);}
  assert.ok(a.tasks.length>=3);
  for(const [i,t] of a.tasks.entries()){
   assert.ok(!ids.has(t.code));ids.add(t.code);assert.equal(t.sequence,i+1);assert.ok(t.action&&t.component&&t.risk.hazard&&t.risk.potentialInjury&&t.risk.mitigation);
   assert.deepEqual(t.decisionTree.questions.map(q=>q.key),TASK_QUESTIONS.map(q=>q[0]));
   assert.ok(t.decisionTree.questions.every(q=>q.answer===null));
   assert.equal(taskDecisionPath({}).decision.code,'');
   assert.equal(t.risk.initialRatings,null);assert.equal(t.risk.residualRatings,null);
   assert.equal(t.risk.unverifiedControlsReduceRisk,false);assert.equal(t.executionAuthorized,false);
  }
 }
 assert.equal(V4_CANDIDATE_COUNTS.activities,V4_CANDIDATE_ACTIVITIES.length);
 assert.equal(V4_CANDIDATE_COUNTS.tasks,V4_CANDIDATE_ACTIVITIES.reduce((n,a)=>n+a.tasks.length,0));
 for(const sub of V4_OPERATION_SUBCATEGORIES)assert.ok(V4_CANDIDATE_ACTIVITIES.some(a=>a.category==='Operations'&&a.subcategory===sub));
});
test('pre-shift verification uses current device identities, guard subset and register version; no empty-scope pass',()=>{
 const guard={deviceId:'g1',code:'G',label:'Fixed guard',category:'Fixed guards and remote intervention',role:'candidate',tag:'G-01',location:'Infeed',adopted:true};
 const stop={...guard,deviceId:'e1',code:'E',label:'Emergency stop',category:'Emergency stopping',tag:'E-01'};
 const checks=equipmentPreShiftScope('eq1',7,[guard,stop]);
 assert.equal(checks.length,2);assert.ok(checks.every(c=>c.mandatory&&c.registerVersion===7&&c.frequency.unit==='shift'&&!c.executionAuthorized));
 assert.deepEqual(checks[0].items.map(d=>d.deviceId),['g1','e1']);assert.deepEqual(checks[1].items.map(d=>d.deviceId),['g1']);
 assert.ok(checks.flatMap(c=>c.items).every(d=>d.result==='not_verified'));
 assert.ok(equipmentPreShiftScope('eq1',8,[]).every(c=>c.scopeStatus==='configuration_review_required'));
 assert.equal(equipmentPreShiftScope('eq1',9,[{...guard,tag:''}])[1].scopeStatus,'configuration_review_required');
});
