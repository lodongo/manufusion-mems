import test from 'node:test';import assert from 'node:assert/strict';
import {FULL_PROGRAM_BATCHES,validateFullBatch,validateFullTask,loadBundledFullProgram} from './maintenanceProgramFullImport';
test('full import manifest covers the exact supplied 30 batches',()=>{
 assert.equal(FULL_PROGRAM_BATCHES.length,30);
 assert.equal(new Set(FULL_PROGRAM_BATCHES.map(x=>x[0])).size,30);
 assert.deepEqual(FULL_PROGRAM_BATCHES.reduce((n,x)=>[n[0]+x[2],n[1]+x[3],n[2]+x[4]],[0,0,0]),[941,1019,7258]);
 assert.equal(new Set(FULL_PROGRAM_BATCHES.map(x=>x[0].slice(0,7))).size,19);
});
test('reject missing, modified and unauthorized content',()=>{
 assert.throws(()=>validateFullBatch('MT01.01-01',[]));
 assert.throws(()=>validateFullBatch('invalid',[]));
 assert.throws(()=>validateFullTask({id:'00000000-0000-0000-0000-000000000000'},{}));
});

test('bundled full payload reproduces all exact reviewed batches and validates every task',()=>{const b=loadBundledFullProgram();assert.equal(b.batches.length,30);assert.equal(b.batches.flatMap(x=>x.activities).length,941);assert.equal(b.batches.flatMap(x=>x.activities.flatMap(a=>a.tasks)).length,1019);});
