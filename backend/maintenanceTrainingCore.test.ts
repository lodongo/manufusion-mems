import test from 'node:test';
import assert from 'node:assert/strict';
import {trainingCoverage,coachingAssignments,plannedCoaching} from './maintenanceTrainingCore';
test('skill mismatch is a training record even when the whole team covers the task',()=>{
 const result=trainingCoverage(['S1'],[{uid:'trainee',skills:new Set<string>()},{uid:'qualified',skills:new Set(['S1'])}],new Map([['S1','Bearings']]));
 assert.equal(result.missing.length,0);
 assert.deepEqual(result.trainees,[{uid:'trainee',skillCode:'S1',label:'Bearings',supervisorUids:['qualified']}]);
});
test('unmatched team remains a proposed training requirement without invented supervisor',()=>{
 const result=trainingCoverage(['S1','S1'],[{uid:'trainee',skills:new Set<string>()}],new Map());
 assert.equal(result.missing.length,1);assert.equal(result.trainees.length,1);assert.deepEqual(result.trainees[0].supervisorUids,[]);
});
test('fully matched team has no training requirement',()=>{
 assert.equal(trainingCoverage(['S1'],[{uid:'qualified',skills:new Set(['S1'])}],new Map()).trainees.length,0);
});

const mixed=trainingCoverage(['S1','S2','S3','S4','S5'],[{uid:'learner',skills:new Set<string>()},{uid:'coach',skills:new Set(['S1','S2','S3','S4'])}],new Map());
test('only the skills chosen for coaching become assignments',()=>{
 assert.deepEqual(coachingAssignments(mixed,undefined),{codes:[],requirements:[]});
 const chosen=coachingAssignments(mixed,['S2','S2']);
 assert.deepEqual(chosen.codes,['S2']);
 assert.deepEqual(chosen.requirements.map(r=>[r.uid,r.skillCode,r.supervisorUids]),[['learner','S2',['coach']]]);
});
test('coaching is limited to three skills with a coach on the team',()=>{
 assert.throws(()=>coachingAssignments(mixed,['S1','S2','S3','S4']),/up to 3/);
 assert.throws(()=>coachingAssignments(mixed,['S5']),/needs a qualified team member/);
 assert.throws(()=>coachingAssignments(mixed,['UNKNOWN']),/Review the coaching selection/);
 assert.throws(()=>coachingAssignments(mixed,'S1'),/valid coaching skills/);
});
test('gaps without a coaching choice are not assignments unless the task had started',()=>{
 const requirement={uid:'learner',skillCode:'S5',supervisorUids:[]};
 assert.deepEqual(plannedCoaching({trainingRequirements:[requirement]}),[]);
 assert.deepEqual(plannedCoaching({trainingRequirements:[requirement]},true),[requirement]);
 assert.deepEqual(plannedCoaching({trainingRequirements:[requirement],coachingSkillCodes:['S5']}),[requirement]);
});
