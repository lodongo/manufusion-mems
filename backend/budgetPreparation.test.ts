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

import {calculateDriverCeiling,weightedBudgetPhasing} from './budgetPreparation';
test('component drivers compound only where mapped, then add once-offs',()=>{
 const x=calculateDriverCeiling({normalizedMinor:100000,components:[{id:'fixed',behavior:'fixed',shareBps:7000},{id:'variable',behavior:'variable',shareBps:3000}],drivers:[
 {id:'wage-fixed',componentId:'fixed',order:1,mode:'additive',rateBps:500,exposureBps:10000},
 {id:'wage-variable',componentId:'variable',order:1,mode:'additive',rateBps:500,exposureBps:10000},
 {id:'volume',componentId:'variable',order:2,mode:'compound',rateBps:1000,exposureBps:10000}],newOnceOff:[{reference:'new',amountMinor:1000}]});
 assert.equal(x.proposedMinor,109150);assert.equal(x.componentResults[0].resultMinor,73500);assert.equal(x.steps[2].adjustmentMinor,3150);
});
test('weighted phasing reconciles to exact signed minor units, including zero and rounding',()=>{
 assert.deepEqual(weightedBudgetPhasing(-10,[{periodId:'A',weight:1},{periodId:'B',weight:1},{periodId:'C',weight:1}]),[{periodId:'A',amountMinor:-4},{periodId:'B',amountMinor:-3},{periodId:'C',amountMinor:-3}]);
 assert.throws(()=>weightedBudgetPhasing(1,[{periodId:'A',weight:0}]),/Positive/);
});
test('driver exclusivity and invalid shares fail closed',()=>{
 const components=[{id:'x',behavior:'variable' as const,shareBps:10000}];
 const driver={id:'a',componentId:'x',order:1,mode:'additive' as const,rateBps:500,exposureBps:10000,exclusiveGroup:'price'};
 assert.throws(()=>calculateDriverCeiling({normalizedMinor:100,components,drivers:[driver,{...driver,id:'b',order:2}],newOnceOff:[]}),/Mutually exclusive/);
 assert.throws(()=>calculateDriverCeiling({normalizedMinor:100,components:[{...components[0],shareBps:9999}],drivers:[],newOnceOff:[]}),/100%/);
});

import {calculateDraft,decimalUnits} from './budgetDraft';
test('draft worksheet resolves posted actual before manual, preserves missing, and calculates when complete',()=>{
 const base=[{no:1,name:'A',status:'closed'},{no:2,name:'B',status:'open'}],target=[{no:1,name:'A',status:'future'},{no:2,name:'B',status:'future'}],ledger=[{no:1,amountMinor:10000,reference:'b1'}];
 const raw={cutoff:1,manual:[{no:1,amount:'999',reason:'ignored'}],nonRecurring:'0',newOnceOff:'0',adjustmentReason:'',fixedShare:'50',drivers:[{name:'Volume',component:'variable',method:'additive',rate:'10',exposure:'100'}],phasing:'equal',weights:[]};
 const incomplete=calculateDraft(raw,base,target,ledger,'KES');assert.deepEqual(incomplete.missing,[2]);assert.equal(incomplete.result,null);assert.equal(incomplete.periods[0].amountMinor,10000);
 const done=calculateDraft({...raw,manual:[...raw.manual,{no:2,amount:'100',reason:'Manual forecast'}]},base,target,ledger,'KES');
 assert.equal(done.result?.proposedMinor,21000);assert.deepEqual(done.result?.allocations,[{periodId:'1',amountMinor:10500},{periodId:'2',amountMinor:10500}]);assert.equal(done.periods[1].source,'manual');assert.equal(done.inputs.manual.length,1);
 assert.equal(decimalUnits('0',2),0);assert.throws(()=>decimalUnits('1.001',2),/decimal/);
});
test('manual draft estimates cannot enter the default approved-source calculator',()=>{
 assert.throws(()=>actualsReBudget({expectedPeriods:[{periodId:'1',kind:'draft_estimate'}],sources:[{periodId:'1',kind:'draft_estimate',sourceId:'x',amountMinor:0}],nonRecurring:[],recurringAdjustments:[],newOnceOff:[]}),/Invalid/);
});
