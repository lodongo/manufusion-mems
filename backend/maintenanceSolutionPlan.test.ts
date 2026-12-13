import test from 'node:test';import assert from 'node:assert/strict';import {validateSolutionPlan} from './maintenanceSolutionPlan';
const groups=[{code:'SOL-001',label:'Repair',items:[{code:'A',label:'Repair'}]},{code:'SOL-002',label:'Replacement',items:[{code:'B',label:'Replace'}]},{code:'SOL-006',label:'Inspection',items:[{code:'C',label:'Inspect'}]}];
const cycle={today:'2026-12-13',nextStart:'2026-12-14'};
const row=(code:string,durability:string)=>({code,durability,scope:'Detailed action scope',expectedStart:'2026-12-13',expectedEnd:'2027-01-01'});
test('temporary actions require distinct permanent rectification and independently dated scope',()=>{
 const validate=(x:unknown)=>validateSolutionPlan(x,groups,'MAI-002',cycle);
 assert.throws(()=>validate([row('A','temporary')]),/permanent/);
 assert.throws(()=>validate([row('A','temporary'),row('C','permanent')]),/alone cannot/);
 assert.throws(()=>validate([row('A','temporary'),row('A','permanent')]),/distinct/);
 assert.throws(()=>validate([{...row('B','permanent'),expectedEnd:'2026-12-12'}]),/End date/);
 assert.equal(validate([row('B','permanent')]).length,1);
 const p=validate([row('A','temporary'),row('B','permanent')]);assert.equal(p.length,2);assert.equal(p[1].durability,'permanent');assert.equal(p[0].expectedStart,cycle.today);
});
