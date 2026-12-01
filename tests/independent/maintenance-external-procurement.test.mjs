import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {externalPlanKey,externalResourceId,externalCostNature,externalTechnical,externalOrderProblem,externalSecured,externalClosureProblem} from '../../backend/maintenanceExternalProcurement.ts';
const read=p=>readFileSync(p,'utf8');

test('specialists and hires have their own planning keys, requirement ids and cost natures',()=>{
 assert.equal(externalPlanKey('specialist'),'externalSpecialist');assert.equal(externalPlanKey('hire','r1'),'hire_r1');
 assert.equal(externalResourceId('specialist'),'specialist');assert.equal(externalResourceId('hire','r1'),'hire_r1');
 assert.equal(externalCostNature('specialist'),'EXTERNAL_SPECIALIST');assert.equal(externalCostNature('hire'),'EQUIPMENT_HIRE');assert.equal(externalCostNature(''),'EXTERNAL_SERVICE');
});
test('technical notes come from the assessment',()=>{
 const t=externalTechnical('specialist',{description:'Align pump',externalResource:{type:'Vibration analyst',persons:2,hours:6,skillRequirements:[{skillLabel:'Laser alignment',level:'expert'}],notes:'Certified'}},{},{id:'WO00000001'});
 assert.match(t,/Vibration analyst/);assert.match(t,/Persons 2, 6 hours/);assert.match(t,/Laser alignment \(expert\)/);assert.match(t,/WO00000001/);
 const h=externalTechnical('hire',{title:'Lift motor'},{kind:'Equipment',name:'Mobile crane',quantity:1,category:'Lifting'},{id:'WO00000002',window:{start:'2026-12-05',end:'2026-12-06'}});
 assert.match(h,/Hire of Equipment: Mobile crane × 1/);assert.match(h,/2026-12-05 to 2026-12-06/);
});
test('only an approved service order raised from this requirement can be linked',()=>{
 const po={id:'PO1',data:{status:'open',requirementId:'REQ1',lines:[{no:1,type:'service'},{no:2,type:'material'}]}};
 assert.equal(externalOrderProblem(po,1,'REQ1'),'');
 assert.match(externalOrderProblem(po,2,'REQ1'),/service line/);
 assert.match(externalOrderProblem(po,1,'REQ2'),/originate/);
 assert.match(externalOrderProblem({...po,data:{...po.data,status:'draft'}},1,'REQ1'),/approved/);
 assert.match(externalOrderProblem(po,1,''),/Raise the purchase requirement/);
 assert.equal(externalSecured({status:'secured',poId:'PO1'},true),true);assert.equal(externalSecured({status:'secured',poId:'PO1'},false),false);
});
test('closure needs the bought service accepted; legacy confirmations are not blocked',()=>{
 assert.match(externalClosureProblem('hire of crane',{requirementId:'REQ1',poId:'PO1'},{data:{receipts:[]}}),/acceptance/);
 assert.equal(externalClosureProblem('hire of crane',{requirementId:'REQ1',poId:'PO1'},{data:{receipts:[{status:'accepted'}]}}),'');
 assert.equal(externalClosureProblem('specialist',{at:'2026-11-01'},null),'');
});
test('planning wires the purchase into confirmation, booking, closure and cost',()=>{
 const ops=read('backend/maintenanceOperations.ts'),fin=read('backend/finOps.ts'),cost=read('backend/maintenanceCost.ts');
 assert.match(ops,/action==='procure_external'\|\|action==='secure_external'/);
 assert.match(ops,/createMaintenanceRequirement\(ctx,\{\s*type:'service',source:'catalogue'/);
 assert.match(ops,/Raise the purchase requirement for the specialist and link its approved purchase order before confirming availability/);
 assert.match(ops,/Raise the hire purchase requirement and link its approved purchase order before booking external supply/);
 assert.match(ops,/externalClosureProblem\(label,entry/);
 assert.match(fin,/costNatureCode:externalCostNature\(str\(reference\.resourceKind\)\)/);
 assert.match(cost,/'EQUIPMENT_HIRE'\?'tools'/);
 assert.doesNotMatch(cost,/Tool hire: no separately verified charge unless posted/);
});
