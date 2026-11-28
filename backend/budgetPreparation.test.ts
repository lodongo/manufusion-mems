import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {calculateActualRe,consolidateApprovedChildren,consolidateBudget,isBudgetableAccount,type ActualReInput} from './budgetPreparation';

const fixture=():ActualReInput=>({
 periods:Array.from({length:12},(_,i)=>i+1),actualThrough:8,
 values:Array.from({length:12},(_,i)=>({period:i+1,source:i<8?'actual':'re',amountMinor:10000000})),
 removeOneOffs:[{label:'Last year overhaul',amountMinor:5000000}],
 recurringChanges:[{label:'Inflation',amountMinor:8000000}],newOneOffs:[{label:'New project',amountMinor:7000000}],
});
test('actuals plus RE includes each period once and shows normalisation and changes',()=>{
 const r=calculateActualRe(fixture());
 assert.equal(r.actualMinor,80000000);assert.equal(r.reMinor,40000000);
 assert.equal(r.estimatedYearMinor,120000000);assert.equal(r.normalisedBaseMinor,115000000);assert.equal(r.proposedMinor,130000000);
});
test('source cutoff, missing period, duplicate period and unsafe amounts are rejected',()=>{
 let x=fixture();x.values[7].source='re';assert.throws(()=>calculateActualRe(x),/cutoff/);
 x=fixture();x.values.pop();assert.throws(()=>calculateActualRe(x),/every fiscal period/);
 x=fixture();x.values[7].period=7;assert.throws(()=>calculateActualRe(x),/duplicated/);
 x=fixture();x.values[0].amountMinor=Number.MAX_SAFE_INTEGER;assert.throws(()=>calculateActualRe(x),/precision/);
});
test('configured non-calendar periods and negative correcting adjustments work',()=>{
 const x=fixture();x.periods=[2,4,8];x.actualThrough=4;x.values=[{period:2,source:'actual',amountMinor:-100},{period:4,source:'actual',amountMinor:500},{period:8,source:'re',amountMinor:700}];x.removeOneOffs=[];x.recurringChanges=[{label:'Savings',amountMinor:-100}];x.newOneOffs=[];
 assert.equal(calculateActualRe(x).proposedMinor,1000);
});
test('only explicitly budgetable approved active and allowed GLs are eligible',()=>{
 const gl={code:'61000',status:'active',postable:true,statement:'PL'};const master=[{code:'61000',usedInBudget:true}];
 assert.equal(isBudgetableAccount(gl,master,null,[]),true);
 assert.equal(isBudgetableAccount(gl,[{code:'61000'}],null,[]),false);
 assert.equal(isBudgetableAccount(gl,[{code:'61000',usedInBudget:true,pendingFinanceApproval:true}],null,[]),false);
 assert.equal(isBudgetableAccount(gl,[...master,...master],null,[]),false);
 assert.equal(isBudgetableAccount(gl,master,[],[]),false);
 assert.equal(isBudgetableAccount(gl,master,null,['62000']),false);
 assert.equal(isBudgetableAccount({...gl,status:'blocked'},master,null,[]),false);
});
test('consolidation prevents double counting and does not add different currencies',()=>{
 assert.deepEqual(consolidateBudget([{costCenterId:'A',currency:'KES',amountMinor:100},{costCenterId:'B',currency:'KES',amountMinor:200},{costCenterId:'C',currency:'USD',amountMinor:50}]),{KES:300,USD:50});
 assert.throws(()=>consolidateBudget([{costCenterId:'A',currency:'KES',amountMinor:100},{costCenterId:'A',currency:'USD',amountMinor:1}]),/exactly once/);
});
test('consolidation requires every child and refuses drafts and repeated cost-centre submissions',()=>{
 const a={nodeId:'CC1',kind:'cost_center' as const,state:'submitted' as const,entries:[{costCenterId:'CC1',currency:'KES',amountMinor:20}]};
 const b={nodeId:'Dept2',kind:'group' as const,state:'approved' as const,entries:[{costCenterId:'CC2',currency:'KES',amountMinor:30}]};
 assert.deepEqual(consolidateApprovedChildren(['CC1','Dept2'],[a,b]),{KES:50});
 assert.throws(()=>consolidateApprovedChildren(['CC1','Dept2'],[a]),/missing/);
 assert.throws(()=>consolidateApprovedChildren(['CC1','Dept2'],[a,{...b,state:'draft'}]),/approved first/);
 assert.throws(()=>consolidateApprovedChildren(['CC1','Dept2'],[a,{...b,state:'submitted'}]),/approved first/);
 assert.throws(()=>consolidateApprovedChildren(['CC1','Dept2'],[a,{...b,entries:a.entries}]),/exactly once/);
 assert.throws(()=>consolidateApprovedChildren(['CC1'],[a,a]),/duplicate/);
});
