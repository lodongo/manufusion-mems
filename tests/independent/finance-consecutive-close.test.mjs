import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chainAdjustments,sameAdjustment,carryForwardIssues,consecutiveCloseProblem,closeThrough} from '../../backend/periodCloseChain.ts';
const read=p=>readFileSync(p,'utf8');

test('a difference that carries forward is adjusted once, in the first period',()=>{
 const a=chainAdjustments([{no:3,lines:[{ccId:'W1',glCode:'1400',diffC:5000}]},{no:2,lines:[{ccId:'W1',glCode:'1400',diffC:5000}]},{no:4,lines:[{ccId:'W1',glCode:'1400',diffC:5000}]}]);
 assert.deepEqual(a.map(x=>[x.no,x.totalC]),[[2,5000],[3,0],[4,0]]);
 assert.deepEqual(a[0].lines,[{ccId:'W1',glCode:'1400',diffC:5000}]);
});
test('later periods get only their new difference; a cleared difference is reversed',()=>{
 const a=chainAdjustments([{no:2,lines:[{ccId:'W1',glCode:'1400',diffC:5000}]},{no:3,lines:[{ccId:'W1',glCode:'1400',diffC:7000},{ccId:'W2',glCode:'1400',diffC:-300}]},{no:4,lines:[{ccId:'W2',glCode:'1400',diffC:-300}]}]);
 assert.deepEqual(a[1].lines,[{ccId:'W1',glCode:'1400',diffC:2000},{ccId:'W2',glCode:'1400',diffC:-300}]);
 assert.deepEqual(a[2].lines,[{ccId:'W1',glCode:'1400',diffC:-7000}]);
 assert.equal(a[2].totalC,7000);
});
test('chain refuses fractional cents and duplicate lines',()=>{
 assert.throws(()=>chainAdjustments([{no:1,lines:[{ccId:'W',glCode:'1',diffC:1.5}]}]));
 assert.throws(()=>chainAdjustments([{no:1,lines:[{ccId:'W',glCode:'1',diffC:1},{ccId:'W',glCode:'1',diffC:2}]}]));
});
test('approval posts only the exact residual that was approved',()=>{
 assert.equal(sameAdjustment([{ccId:'W',glCode:'1',diffC:100}],[{ccId:'W',glCode:'1',diffC:100}]),true);
 assert.equal(sameAdjustment([{ccId:'W',glCode:'1',diffC:101}],[{ccId:'W',glCode:'1',diffC:100}]),false);
 assert.equal(sameAdjustment([],[{ccId:'W',glCode:'1',diffC:100}]),false);
});
test('starting balances must equal the previous closing balances',()=>{
 const prev=[{glCode:'1400',ccId:'W',statement:'BS',open:0,close:500},{glCode:'3000',ccId:'',statement:'BS',open:0,close:-200},{glCode:'5000',ccId:'C',statement:'PL',open:0,close:-300}];
 const ok=[{glCode:'1400',ccId:'W',statement:'BS',open:500,close:500},{glCode:'3000',ccId:'',statement:'BS',open:-200,close:-200},{glCode:'5000',ccId:'C',statement:'PL',open:-300,close:-300}];
 assert.deepEqual(carryForwardIssues(prev,ok,true),[]);
 const bad=[{...ok[0],open:400},{...ok[1],open:-100},ok[2]];
 assert.ok(carryForwardIssues(prev,bad,true).some(x=>/1400 \/ W differs .* -1\.00/.test(x)));
 // Across a year end profit or loss moves to the earlier-years line.
 const nextYear=[ok[0],ok[1],{glCode:'(earlier years)',ccId:'',statement:'BS',open:-300,close:-300}];
 assert.deepEqual(carryForwardIssues(prev,nextYear,false),[]);
 assert.ok(carryForwardIssues(prev,[ok[0],ok[1]],false).length>0);
 assert.deepEqual(carryForwardIssues(null,[],true),[]);
});
test('periods close consecutively from the first one not yet closed',()=>{
 const ps=[{no:1,status:'closed'},{no:2,status:'closing'},{no:3,status:'closing'},{no:4,status:'open'},{no:5,status:'future'}];
 assert.equal(consecutiveCloseProblem(ps,[2,3]),'');
 assert.match(consecutiveCloseProblem(ps,[3]),/include P02/);
 assert.match(consecutiveCloseProblem(ps,[2,4]),/include P03/);
 assert.deepEqual(closeThrough(ps,4),[2,3,4]);
});
test('close request bundles adjustments under the chart of authority and approval posts then closes',()=>{
 const routes=read('backend/finRoutes.ts'),ledger=read('backend/finLedger.ts'),ui=read('src/org/FinCalendar.tsx');
 assert.match(routes,/type:'period\.closerun'/);assert.match(routes,/consecutiveCloseProblem\(y\.periods,nos\)/);
 const h=ledger.slice(ledger.indexOf("registerHandler('period.closerun'"));
 assert.match(h,/valued: true/);assert.match(h,/need\(ctx,e,'FIN\.post\.approve'/);assert.match(h,/sameAdjustment\(found,adj\.lines\)/);
 assert.ok(h.indexOf('post(ctx')<h.indexOf('preparePeriodCloseRoutines')&&h.indexOf('preparePeriodCloseRoutines')<h.indexOf('applyPeriods('));
 assert.match(ledger,/recordCarryForward/);assert.match(ledger,/'org\.fin\.close\.carryforward'/);
 assert.match(ui,/Close consecutively through/);assert.match(ui,/autoResolve/);
});
