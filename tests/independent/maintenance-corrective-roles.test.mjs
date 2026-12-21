import assert from 'node:assert/strict';
import test from 'node:test';
import {workRolePlan,validateRoleTeam} from '../../src/shared/workOrderRoles.ts';

const positions=[{code:'MECH',label:'Artisan Mechanical'},{code:'ELEC',label:'Artisan Electrical'}];
const people=[{id:'m',positions:['MECH']},{id:'e',positions:['ELEC']}];
const role={roleCode:'MECH',roleLabel:'Artisan Mechanical',persons:1,hours:1};
const task={title:'Activity',subtasks:['Inspect','Verify'],subtaskRoles:[[role],[role]]};
const mechanical={key:'direct_MECH',personnel:['m']};
const electrical={key:'direct_ELEC',personnel:['e']};
test('sequential tasks reuse matching personnel and reject an incorrect role even with sufficient headcount',()=>{
 const plan=workRolePlan(task,[],[],positions);
 assert.equal(plan.required,1);
 assert.deepEqual(validateRoleTeam(plan,[mechanical],people,['m']).taskRoles.map(r=>r.personnel),[['m'],['m']]);
 assert.throws(()=>validateRoleTeam(plan,[{...mechanical,personnel:['e']}],people,['e']),/eligible/);
});
test('changing a single task keeps the original assessment and requires an eligible replacement',()=>{
 const plan=workRolePlan(task,[],[{key:'1_0',roleCode:'ELEC'}],positions);
 assert.equal(plan.required,2);
 const saved=validateRoleTeam(plan,[mechanical,electrical],people,['m','e']);
 assert.deepEqual(saved.taskRoles.map(r=>[r.roleCode,r.assessed,r.personnel]),[['MECH','MECH',['m']],['ELEC','MECH',['e']]]);
 assert.equal(task.subtaskRoles[1][0].roleCode,'MECH');
 assert.throws(()=>validateRoleTeam(workRolePlan(task,[],[{key:'1_0',roleCode:'retired'}],positions),[],people,[]),/current execution role/);
});
test('activity roles and extra overhead positions cannot be filled twice by one person',()=>{
 const plan=workRolePlan({internalRoleRequirements:[role]},[role],[],positions);
 assert.equal(plan.required,2);
 assert.throws(()=>validateRoleTeam(plan,[mechanical,{...mechanical,key:'support_MECH'}],people,['m','m']),/different employee/);
 assert.equal(validateRoleTeam(workRolePlan({},[],[],positions),[],people,[]),null);
});
