import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {lastClosedPeriod,resolveCutoff,validateCutoffSetup} from './budgetCycleSetup';
import {calculateDraft} from './budgetDraft';
const periods=[{no:1,status:'locked'},{no:2,status:'closed'},{no:3,status:'closed'},{no:4,status:'open'},{no:5,status:'closed'},{no:6,status:'future'}];
test('rolling cutoff follows the unbroken run of closed reference periods',()=>{
 assert.equal(lastClosedPeriod(periods),3);
 assert.equal(lastClosedPeriod([{no:1,status:'open'}]),0);
 assert.deepEqual(resolveCutoff(null,periods),{mode:'rolling',cutoff:3,lastClosed:3,configured:false,provisional:false});
 assert.deepEqual(resolveCutoff({mode:'rolling',cutoff:5},periods),{mode:'rolling',cutoff:3,lastClosed:3,configured:true,provisional:false});
});
test('fixed cutoff is a reference period or zero, and flags provisional actuals',()=>{
 assert.deepEqual(validateCutoffSetup({mode:'fixed',cutoff:2},periods),{mode:'fixed',cutoff:2});
 assert.deepEqual(validateCutoffSetup({mode:'fixed',cutoff:0},periods),{mode:'fixed',cutoff:0});
 assert.deepEqual(validateCutoffSetup({mode:'rolling',cutoff:99},periods),{mode:'rolling',cutoff:0});
 assert.throws(()=>validateCutoffSetup({mode:'fixed',cutoff:7},periods),/reference-year period/);
 assert.throws(()=>validateCutoffSetup({mode:'fixed',cutoff:'2'},periods),/reference-year period/);
 assert.throws(()=>validateCutoffSetup({mode:'latest'},periods),/rolling or fixed/);
 assert.equal(resolveCutoff({mode:'fixed',cutoff:5},periods).provisional,true);
 assert.equal(resolveCutoff({mode:'fixed',cutoff:2},periods).cutoff,2);
});
test('period amounts become the budget allocation exactly, blanks as zero',()=>{
 const base=[{no:1,name:'A',status:'closed'},{no:2,name:'B',status:'open'}],target=[{no:1,name:'A',status:'future'},{no:2,name:'B',status:'future'}];
 const raw={cutoff:1,manual:[{no:2,amount:'50',reason:'RE'}],nonRecurring:'0',newOnceOff:'0',adjustmentReason:'',fixedShare:'100',drivers:[],phasing:'amounts',weights:[],amounts:[{no:1,amount:'120.50'},{no:2,amount:''}]};
 const done=calculateDraft(raw,base,target,[{no:1,amountMinor:10000,reference:'b1'}],'KES');
 assert.deepEqual(done.budget,{allocations:[{periodId:'1',amountMinor:12050},{periodId:'2',amountMinor:0}],totalMinor:12050});
 assert.deepEqual(done.result?.allocations,done.budget?.allocations);
 assert.equal(done.result?.proposedMinor,15000);
 const incomplete=calculateDraft({...raw,manual:[]},base,target,[{no:1,amountMinor:10000,reference:'b1'}],'KES');
 assert.equal(incomplete.result,null);assert.equal(incomplete.budget?.totalMinor,12050);
 assert.throws(()=>calculateDraft({...raw,amounts:[{no:3,amount:'1'}]},base,target,[],'KES'),/budget period amount/);
 assert.equal(calculateDraft({...raw,phasing:'equal'},base,target,[{no:1,amountMinor:10000,reference:'b1'}],'KES').budget,null);
});
