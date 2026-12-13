import test from 'node:test';
import assert from 'node:assert/strict';
import {trainingCoverage} from './maintenanceTrainingCore';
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
