import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessmentEquipment,adoptLatestSafetyRevision} from '../../src/org/mntSafetyRevision.ts';
const old={registryTaskId:'A',registryVersion:7,registrySafety:{version:7},title:'Repair',risk:[{registryInherited:true,hazard:'old inherited'},{hazard:'work-specific'}]};
const latest={taskId:'A',version:8,name:'Repair',status:'task_assessment_pending'};
const same=(t,r)=>t.title===r.name;
test('editable drafts adopt latest even when incomplete, preserving work-specific risks',()=>{
 const result=adoptLatestSafetyRevision([old],[latest],true,same);
 assert.equal(result[0].registryVersion,8);
 assert.equal(result[0].registrySafety,undefined);
 assert.deepEqual(result[0].risk,[{hazard:'work-specific'}]);
 assert.equal(old.registryVersion,7);
 assert.equal(old.risk.length,2);
 assert.equal(latest.status,'task_assessment_pending');
 assert.strictEqual(adoptLatestSafetyRevision(result,[latest],true,same),result);
});
test('historical, missing and mismatched tasks are not rewritten',()=>{
 const tasks=[old];
 assert.strictEqual(adoptLatestSafetyRevision(tasks,[latest],false,same),tasks);
 assert.strictEqual(adoptLatestSafetyRevision(tasks,[],true,same),tasks);
 assert.strictEqual(adoptLatestSafetyRevision(tasks,[{...latest,name:'Different'}],true,same),tasks);
});
test('automatic adoption invalidates commitment and never removes authoritative safety gates',()=>{
 const ui=readFileSync('src/org/MntTaskAssessment.tsx','utf8'),api=readFileSync('backend/safEquipment.ts','utf8'),ops=readFileSync('backend/maintenanceOperations.ts','utf8');
 assert.match(ui,/editable&&recordType==='wo',matchRegistry/);
 assert.match(ui,/setTasks\(next\);setDirty\(true\);setAck\(false\);setCommitSignature\(''\);setCommittedAt\(''\)/);
 assert.match(ui,/assessmentOutstanding/);
 assert.match(api,/Number\(d.version\)!==Number\(task.registryVersion\)/);
 assert.match(api,/safeguardReviewGap/);
 assert.match(ops,/equipmentTaskSafetySnapshot\(ctx,str\(wo.data.unitId\),task\)/);
 assert.match(ops,/Completed task history is immutable/);
});

test('a slow options request cannot strand an order that already has an equipment ID',()=>{
 const loading={data:null,error:'',loading:true};
 const failed={...loading,loading:false,error:'Connection interrupted'};
 const missing={...loading,loading:false,data:{equipmentId:''}};
 const confirmed={...missing,data:{equipmentId:'B'}};
 assert.deepEqual(assessmentEquipment('A',loading,'WO1'),{id:'A',error:''});
 assert.deepEqual(assessmentEquipment('A',failed,'WO1'),{id:'A',error:''});
 assert.deepEqual(assessmentEquipment(undefined,confirmed,'WO1'),{id:'B',error:''});
 assert.deepEqual(assessmentEquipment(undefined,loading,'WO1'),{id:'',error:''});
 assert.match(assessmentEquipment(undefined,failed,'WO1').error,/Connection interrupted/);
 assert.match(assessmentEquipment(undefined,missing,'WO1').error,/No equipment is linked to WO1/);
 const conflict=assessmentEquipment('A',confirmed,'WO1');
 assert.equal(conflict.id,'');
 assert.match(conflict.error,/Equipment changed/);
});
