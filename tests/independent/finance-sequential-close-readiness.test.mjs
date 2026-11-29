import test from 'node:test';
import assert from 'node:assert/strict';
import {sequentialCloseReadiness} from '../../backend/calendarPeriodSelection.ts';
test('bulk closing stops after first unresolved period and defers later ones',async()=>{
 const calls=[];
 const r=await sequentialCloseReadiness([4,2,3],async(no,prefix)=>{calls.push([no,prefix]);return no===2?['Inventory difference']:[]});
 assert.equal(r.ready,false);
 assert.deepEqual(calls,[[2,[2]]]);
 assert.deepEqual(r.periods,[{no:2,problems:['Inventory difference']},{no:3,problems:[],deferred:true},{no:4,problems:[],deferred:true}]);
});
test('once root cause is resolved one selection prepares all periods sequentially',async()=>{
 const calls=[];
 const r=await sequentialCloseReadiness([4,2,3],async(no,prefix)=>{calls.push([no,prefix]);return []});
 assert.equal(r.ready,true);
 assert.deepEqual(calls,[[2,[2]],[3,[2,3]],[4,[2,3,4]]]);
});
