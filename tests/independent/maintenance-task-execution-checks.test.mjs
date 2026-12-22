import test from 'node:test';
import assert from 'node:assert/strict';
import {taskChecks,recordCheck} from '../../backend/maintenanceExecutionChecks.ts';
import {riskMitigations} from '../../src/shared/workOrderRisk.ts';

const role={code:'',title:'Any user on the order',allowed:true,override:false};
const policy={required:true,version:1,test:false,plan:role,mitigation:role};
const labels={'CTL-1':'Fixed guard over rotating shaft','CTL-2':'Verify the work boundary'};
function fixture(){
 const task={id:'bearing',risk:[{hazard:'Rotating shaft',controls:'CTL-1; CTL-2',precautions:'Confirm scope, personnel and equipment'}]};
 const wo={id:'WO00000073',data:{taskPlanning:{bearing:{allocation:{personnel:['sam']}}},readiness:{at:'2026-12-22'}}};
 const window={id:'window',data:{revision:5,fingerprint:'window plan'}};
 const read=(access=policy,master=labels)=>taskChecks(wo,task,window,access,master,JSON.stringify,'sam');
 const sign=(action,checked,access=policy)=>{
    const gate=read(access);
    const ctx={uid:'sam',body:{action,signature:gate.signature,confirmed:true,checked}};
    wo.data.preStartChecks=recordCheck(ctx,wo,task.id,gate,access,'Sam');
 };
 return {task,wo,window,read,sign};
}
test('each risk row keeps its own controls and ordinary commas stay in the description',()=>{
 const {task,read}=fixture();
 const items=riskMitigations([...task.risk,...task.risk],labels);
 assert.deepEqual(items.map(i=>i.id),['1.1','1.2','1.3','2.1','2.2','2.3']);
 assert.equal(items[2].description,'Confirm scope, personnel and equipment');
 assert.equal(read(policy,{}).canApprove,false);
 assert.equal(read(policy,{}).items[0].missing,true);
 task.risk[0].controls='';task.risk[0].precautions='';
 assert.equal(read().canStart,false);
 assert.equal(read().canApprove,false);
});
test('task approval and completion of every control are separate decisions bound to current work',()=>{
 const {read,sign,window,wo,task}=fixture();
 const ids=read().items.map(i=>i.id);
 assert.throws(()=>sign('verify_task_mitigations',ids),/approval/);
 sign('approve_task_plan');
 assert.equal(read().canStart,false);
 assert.throws(()=>sign('verify_task_mitigations',ids.slice(1)),/individually/);
 sign('verify_task_mitigations',ids);
 assert.equal(read().canStart,true);
 assert.equal(read().verifiedBy,'Sam');
 assert.equal(read({...policy,version:2}).canStart,false);
 assert.equal(read(policy,{...labels,'CTL-2':'Revised instruction'}).canStart,false);
 window.data.revision++;
 assert.equal(read().canStart,false);
 window.data.revision--;
 wo.data.taskPlanning.bearing.allocation.personnel.push('tom');
 assert.equal(read().canStart,false);
 wo.data.taskPlanning.bearing.allocation.personnel.pop();
 task.risk[0].afterRatings={S:2};
 assert.equal(read().canStart,false);
});
test('turning off additional plan approval still requires an explicit mitigation check',()=>{
 const {read,sign}=fixture();
 const access={...policy,required:false};
 assert.equal(read(access).canApprove,false);
 assert.equal(read(access).canVerify,true);
 assert.equal(read(access).canStart,false);
 sign('verify_task_mitigations',read(access).items.map(i=>i.id),access);
 assert.equal(read(access).canStart,true);
});
