import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {actualsReBudget,consolidateCostCenterGl,validateBudgetPhasing,type ExpectedPeriod,type PeriodBudgetSource} from './budgetPreparation';
const expectedPeriods:ExpectedPeriod[]=Array.from({length:12},(_,i)=>({periodId:'R'+(i+1),kind:i<7?'actual':i===7?'approved_estimate':'re'}));
const sources:PeriodBudgetSource[]=expectedPeriods.map(p=>({...p,sourceId:'approved-'+p.periodId,amountMinor:100000000}));
const input={expectedPeriods,sources,nonRecurring:[{reference:'remove',amountMinor:50000000}],recurringAdjustments:[{reference:'inflation',amountMinor:57500000},{reference:'activity',amountMinor:30000000}],newOnceOff:[{reference:'new',amountMinor:20000000}]};
test('actuals + RE includes each fiscal period once and applies explicit adjustments',()=>{
 assert.deepEqual(actualsReBudget(input),{baseMinor:1200000000,normalizedMinor:1150000000,proposedMinor:1257500000});
 assert.throws(()=>actualsReBudget({...input,sources:sources.filter((_,i)=>i!==7)}),/Missing/);
 assert.throws(()=>actualsReBudget({...input,sources:[...sources,sources[0]]}),/Duplicate/);
 assert.throws(()=>actualsReBudget({...input,sources:sources.map((s,i)=>i===7?{...s,kind:'actual'}:s)}),/mismatched/);
 assert.throws(()=>actualsReBudget({...input,newOnceOff:input.nonRecurring}),/distinct/);
});
test('signed and exact amounts and phasing are supported',()=>{
 assert.equal(actualsReBudget({...input,sources:sources.map(s=>({...s,amountMinor:-100})),nonRecurring:[],recurringAdjustments:[],newOnceOff:[]}).proposedMinor,-1200);
 validateBudgetPhasing(100,['P1','P2'],[{periodId:'P1',amountMinor:40},{periodId:'P2',amountMinor:60}]);
 assert.throws(()=>validateBudgetPhasing(100,['P1','P2'],[{periodId:'P1',amountMinor:100}]),/reconcile/);
});
test('consolidates GL by distinct cost center and keeps currencies separate',()=>{
 const a={costCenterId:'CC1',glAccountId:'GL1',currency:'KES',amountMinor:100};
 assert.deepEqual(consolidateCostCenterGl([a,{...a,costCenterId:'CC2',amountMinor:200},{...a,costCenterId:'CC3',currency:'USD',amountMinor:3}]),[{glAccountId:'GL1',currency:'KES',amountMinor:300},{glAccountId:'GL1',currency:'USD',amountMinor:3}]);
 assert.throws(()=>consolidateCostCenterGl([a,a]),/Duplicate/);
});
