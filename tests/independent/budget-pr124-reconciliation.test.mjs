import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {actualsReBudget,consolidateCostCenterGl,validateBudgetPhasing,weightedBudgetPhasing} from '../../backend/budgetPreparation.ts';
import {calculateDraft} from '../../backend/budgetDraft.ts';
import {resolveCutoff} from '../../backend/budgetCycleSetup.ts';
import {resolveBudgetPolicy,hasBudgetPolicyApproval} from '../../backend/budgetPolicy.ts';
import {resolvePlanningGl} from '../../backend/ccGlSelection.ts';

// PR #124 reconciliation: pure calculations and in-memory post-auth handler checks only.
// No server, external credentials, database writes, deployment or spending activation.
const expectedPeriods=Array.from({length:12},(_,i)=>({periodId:'R'+(i+1),kind:i<7?'actual':i===7?'approved_estimate':'re'}));
const sources=expectedPeriods.map(p=>({...p,sourceId:'synthetic-'+p.periodId,amountMinor:10_000_000}));
const fixture={expectedPeriods,sources,nonRecurring:[{reference:'old-overhaul',amountMinor:10_000_000}],recurringAdjustments:[{reference:'inflation',amountMinor:5_500_000},{reference:'growth',amountMinor:3_300_000}],newOnceOff:[{reference:'new-project',amountMinor:5_000_000}]};
test('PR124 fixture reconciles R07 actuals, R08 bridge and R09–12 RE; rejects missing or overlapping sources',()=>{
 assert.deepEqual(actualsReBudget(fixture),{baseMinor:120_000_000,normalizedMinor:110_000_000,proposedMinor:123_800_000});
 assert.throws(()=>actualsReBudget({...fixture,sources:sources.filter(s=>s.periodId!=='R8')}),/Missing/);
 assert.throws(()=>actualsReBudget({...fixture,sources:[...sources,sources[7]]}),/Duplicate/);
 assert.throws(()=>actualsReBudget({...fixture,sources:sources.map(s=>s.periodId==='R8'?{...s,kind:'actual'}:s)}),/mismatched/);
 assert.throws(()=>actualsReBudget({...fixture,newOnceOff:fixture.nonRecurring}),/distinct/);
 const periods=expectedPeriods.map(p=>p.periodId);
 const allocations=weightedBudgetPhasing(123_800_000,periods.map(periodId=>({periodId,weight:1})));
 validateBudgetPhasing(123_800_000,periods,allocations);
 assert.equal(allocations.reduce((a,b)=>a+b.amountMinor,0),123_800_000);
});
test('rolling cutoff is contiguous; fixed cutoff beyond closed periods is provisional',()=>{
 const periods=[{no:1,status:'closed'},{no:2,status:'locked'},{no:3,status:'open'},{no:4,status:'closed'}];
 assert.equal(resolveCutoff(null,periods).cutoff,2);
 assert.equal(resolveCutoff({mode:'fixed',cutoff:3},periods).provisional,true);
 assert.equal(resolveCutoff({mode:'fixed',cutoff:0},periods).cutoff,0);
});
test('draft preview uses ledger before manual values, preserves missing and distinguishes explicit zero',()=>{
 const base=[{no:1,name:'R1',status:'closed'},{no:2,name:'R2',status:'open'}];
 const target=[{no:1,name:'T1',status:'future'},{no:2,name:'T2',status:'future'}];
 const ledger=[{no:1,amountMinor:10000,reference:'synthetic-ledger'}];
 const input={cutoff:1,manual:[{no:1,amount:'999',reason:'ignored'}],nonRecurring:'0',newOnceOff:'0',adjustmentReason:'',fixedShare:'50',drivers:[],phasing:'equal',weights:[]};
 const missing=calculateDraft(input,base,target,ledger,'KES');
 assert.deepEqual(missing.missing,[2]);assert.equal(missing.result,null);
 const result=calculateDraft({...input,manual:[...input.manual,{no:2,amount:'0',reason:'synthetic zero'}]},base,target,ledger,'KES');
 assert.equal(result.periods[0].source,'ledger');assert.equal(result.periods[1].kind,'draft_estimate');
 assert.equal(result.result.proposedMinor,10000);
 assert.deepEqual(result.result.allocations,[{periodId:'1',amountMinor:5000},{periodId:'2',amountMinor:5000}]);
 assert.throws(()=>actualsReBudget({expectedPeriods:[{periodId:'R2',kind:'draft_estimate'}],sources:[{periodId:'R2',kind:'draft_estimate',sourceId:'manual',amountMinor:0}],nonRecurring:[],recurringAdjustments:[],newOnceOff:[]}),/Invalid/);
});
test('GL consolidation keeps multiple GLs per cost centre and native currencies separate',()=>{
 const a={costCenterId:'A',glAccountId:'GL1',currency:'KES',amountMinor:123800000};
 const b={...a,costCenterId:'B',amountMinor:76200000};
 const c={...a,glAccountId:'GL2',amountMinor:100};
 const d={...a,costCenterId:'C',currency:'USD',amountMinor:500};
 assert.deepEqual(consolidateCostCenterGl([a,b,c,d]),[{glAccountId:'GL1',currency:'KES',amountMinor:200000000},{glAccountId:'GL2',currency:'KES',amountMinor:100},{glAccountId:'GL1',currency:'USD',amountMinor:500}]);
 assert.throws(()=>consolidateCostCenterGl([a,a]),/Duplicate/);
});
test('planning GL scope never bypasses explicit organization or cost-centre exclusions',()=>{
 const input={ccConfigured:true,ccAllowed:['GL1','GL2'],ccBudget:['GL1','GL3'],orgConfigured:true,orgAllowed:['GL1','GL2'],masterDefault:['GL1','GL2','GL3']};
 assert.deepEqual(resolvePlanningGl(input).codes,['GL1']);
 assert.deepEqual(resolvePlanningGl({...input,ccAllowed:[],ccBudget:[]}).codes,[]);
 assert.deepEqual(resolvePlanningGl({...input,orgAllowed:[]}).codes,[]);
});
test('effective policy must have independent approval proof; nearest effective scope takes precedence',()=>{
 const input={legalEntityId:'LE',scopeId:'LE',effectiveFrom:'2026-01-01',direction:'bottom_up',methods:['actuals_re'],defaultMethod:'actuals_re',reCadence:'monthly',controlLevels:['gl_account'],requireException:true,expectedVersion:0};
 const policy={...input,version:1,approvalRef:'FCR00000001',approvedBy:'checker',approvedAt:'2026-01-01'};
 const proof={type:'corp.budget.policy',status:'approved',leId:'LE',makerUid:'maker',decidedBy:'checker',payload:input};
 assert.equal(hasBudgetPolicyApproval(policy,proof),true);
 assert.equal(hasBudgetPolicyApproval(policy,{...proof,status:'pending'}),false);
 assert.equal(hasBudgetPolicyApproval(policy,{...proof,makerUid:'checker'}),false);
 const child={...policy,scopeId:'A',effectiveFrom:'2026-03-01'};
 assert.equal(resolveBudgetPolicy(['A','LE'],[policy,child],'2026-02-01').scopeId,'LE');
 assert.equal(resolveBudgetPolicy(['A','LE'],[policy,child],'2026-04-01').scopeId,'A');
});
test('post-auth budget handlers isolate owner scope and refuse cross-tenant and inactive-centre requests without writes',()=>{
 const script=String.raw`
 import assert from 'node:assert/strict';
 import {seed,dump} from './tests/helpers/maintenance-fixture.ts';
 import {budgetDraftOptions,budgetDraftAccounts} from './backend/budgetDraftRoutes.ts';
 const org='budget_fixture_a', root='organizations/'+org;
 const other='budget_fixture_b', otherRoot='organizations/'+other;
 for(const [id,level,parentId,managerUid,status] of [
  ['LE','legal_entity','root','','active'],['SITE','site','LE','','active'],['DEPT','department','SITE','','active'],
  ['A','cost_center','DEPT','alice','active'],['B','cost_center','DEPT','bob','active'],['INACTIVE','cost_center','DEPT','alice','inactive']
 ])seed(root+'/structure/'+id,{code:id,name:id,level,parentId,managerUid,status});
 seed(otherRoot+'/structure/OTHER_LE',{code:'OTHER_LE',name:'Other legal entity',level:'legal_entity',parentId:'root',status:'active'});
 seed(otherRoot+'/structure/OTHER_CC',{code:'OTHER_CC',name:'Other centre',level:'cost_center',parentId:'OTHER_LE',managerUid:'alice',status:'active'});
 seed(root+'/fin_entities/LE',{functionalCurrency:'KES'});
 const ctx=(uid,scope,permissions=[],body={leId:'LE'})=>({orgId:org,uid,role:'org_user',me:{id:uid,data:{extraScopes:[scope],assignments:[]}},permissions,directPermissions:permissions,grants:[],body});
 const before=dump();
 const a=await budgetDraftOptions(ctx('alice','A'));
 assert.deepEqual(a.centres.map(c=>[c.id,c.canEdit]),[['A',true]]);
 const b=await budgetDraftOptions(ctx('bob','B'));
 assert.deepEqual(b.centres.map(c=>[c.id,c.canEdit]),[['B',true]]);
 const head=await budgetDraftOptions(ctx('head','DEPT',['FIN.view']));
 assert.deepEqual(head.centres.map(c=>[c.id,c.canEdit]).sort(),[['A',false],['B',false]]);
 const ordinary=await budgetDraftOptions(ctx('ordinary','DEPT'));
 assert.deepEqual(ordinary.centres,[]);
 await assert.rejects(()=>budgetDraftAccounts(ctx('alice','A',[],{leId:'LE',ccId:'B',fy:2027})),e=>e.status===403);
 await assert.rejects(()=>budgetDraftAccounts(ctx('alice','A',[],{leId:'LE',ccId:'INACTIVE',fy:2027})),e=>e.status===403);
 await assert.rejects(()=>budgetDraftOptions(ctx('alice','A',[],{leId:'OTHER_LE'})),e=>e.status===404);
 assert.deepEqual(dump(),before,'read-only handler calls must not mutate fixture data');
 console.log('budget scope fixture passed');
 `;
 const result=spawnSync(process.execPath,['--import','tsx','--import','./tests/helpers/maintenance-register.mjs','--input-type=module','--eval',script],{cwd:process.cwd(),encoding:'utf8',timeout:60000});
 assert.equal(result.status,0,(result.stdout??'')+'\n'+(result.stderr??''));
 assert.match(result.stdout,/budget scope fixture passed/);
});
