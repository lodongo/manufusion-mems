import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {maintenancePath,STAGE_LABELS} from '../../src/shared/maintenancePath.ts';
import {postingDifferences,changedAccounts} from '../../src/shared/issuePosting.ts';
import {labourSettlementLines} from '../../src/shared/maintenanceSettlementCore.ts';
import {ROLES,TXNS} from '../../backend/finCore.ts';
import {POSTING_EVENTS} from '../../backend/finPostingCatalogue.ts';

const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const facts=(over={})=>({
 status:'planning',request:{code:'WR00000001',status:'converted',at:'2027-01-04T06:00:00Z',by:'Ann'},created:{at:'2027-01-04T07:00:00Z',by:'Ben'},
 assessment:{tasks:0,review:'',at:'',by:''},cost:{status:'',current:false,requestId:'',at:'',by:''},
 planning:{allocated:0,tasks:0,riskReviewed:false,readinessAt:'',readinessBy:''},windows:[],
 spares:{lines:0,vouchersOpen:0,vouchersIssued:0,reservedLeft:0,goodsIssues:0,journals:0,notPosted:0},
 execution:{tasks:0,started:0,finished:0,reconciled:0},safety:{signedAt:'',signedBy:'',incidentsOpen:0},
 technical:{required:true,pendingAt:'',at:'',by:''},settlement:{status:'',at:'',journalId:'',reason:'',amount:0,currency:''},...over});
const state=(p,k)=>p.stages.find(s=>s.key===k).state;

test('maintenance path: twelve distinct stages from request to financial settlement',()=>{
 const p=maintenancePath(facts());
 assert.deepEqual(p.stages.map(s=>s.key),Object.keys(STAGE_LABELS));
 assert.equal(p.stages.length,12);
 assert.equal(state(p,'request'),'done');assert.equal(state(p,'conversion'),'done');assert.equal(state(p,'assessment'),'current');
 assert.equal(p.next.stage,'assessment');assert.equal(p.next.action,'assessment');
 assert.equal(state(maintenancePath(facts({request:null})),'request'),'skipped','a work order raised directly skips the request');
});

test('maintenance path: plan confirmed leads to scheduling, then the stores issue voucher',()=>{
 const base={status:'released',assessment:{tasks:2,review:'approved',at:'',by:''},cost:{status:'approved',current:true,requestId:'FR1',at:'',by:''},planning:{allocated:2,tasks:2,riskReviewed:true,readinessAt:'2027-01-05T08:00:00Z',readinessBy:'Planner'},spares:{lines:3,vouchersOpen:0,vouchersIssued:0,reservedLeft:3,goodsIssues:0,journals:0,notPosted:0},execution:{tasks:2,started:0,finished:0,reconciled:0}};
 const released=maintenancePath(facts(base));
 assert.equal(state(released,'planning'),'done');assert.equal(state(released,'scheduling'),'current');
 assert.equal(released.next.action,'schedule','once the plan is confirmed the next step is to create or attach a window');
 const scheduled=maintenancePath(facts({...base,status:'scheduled',windows:[{id:'MW_1',status:'approved',start:'2027-01-06T06:00:00Z',end:'2027-01-06T14:00:00Z'}]}));
 assert.equal(state(scheduled,'scheduling'),'done');assert.equal(state(scheduled,'spares'),'current');assert.equal(scheduled.next.action,'siv');
 const issued=maintenancePath(facts({...base,status:'in_progress',windows:[{id:'MW_1',status:'in_progress',start:'',end:''}],spares:{lines:3,vouchersOpen:0,vouchersIssued:1,reservedLeft:0,goodsIssues:2,journals:2,notPosted:0},execution:{tasks:2,started:1,finished:0,reconciled:0}}));
 assert.equal(state(issued,'spares'),'done');assert.equal(state(issued,'execution'),'current');
 const unposted=maintenancePath(facts({...base,status:'in_progress',windows:[{id:'MW_1',status:'in_progress',start:'',end:''}],spares:{lines:3,vouchersOpen:0,vouchersIssued:1,reservedLeft:0,goodsIssues:2,journals:0,notPosted:2},execution:{tasks:2,started:1,finished:0,reconciled:0}}));
 assert.equal(state(unposted,'spares'),'warning','an issue without a journal is flagged');assert.equal(unposted.next.stage,'execution','open work comes before warnings');
 assert.equal(state(maintenancePath(facts({...base,cost:{status:'rejected',current:true,requestId:'',at:'',by:''}})),'cost'),'blocked');
 assert.equal(state(maintenancePath(facts({...base,spares:{lines:0,vouchersOpen:0,vouchersIssued:0,reservedLeft:0,goodsIssues:0,journals:0,notPosted:0}})),'spares'),'skipped');
});

test('maintenance path: closure and settlement',()=>{
 const closed={status:'closed',assessment:{tasks:1,review:'approved',at:'',by:''},cost:{status:'approved',current:true,requestId:'',at:'',by:''},planning:{allocated:1,tasks:1,riskReviewed:true,readinessAt:'x',readinessBy:''},
  windows:[{id:'MW_1',status:'completed',start:'',end:''}],execution:{tasks:1,started:1,finished:1,reconciled:1},safety:{signedAt:'2027-01-07',signedBy:'S',incidentsOpen:0}};
 const posted=maintenancePath(facts({...closed,technical:{required:true,pendingAt:'',at:'2027-01-08',by:'T'},settlement:{status:'posted',at:'',journalId:'JE00000009',reason:'',amount:1200,currency:'KES'}}));
 assert.equal(state(posted,'technical'),'done');assert.equal(state(posted,'settlement'),'done');assert.equal(posted.next,null);assert.equal(posted.progress,100);
 assert.match(posted.stages.find(s=>s.key==='settlement').detail,/KES 1200\.00 · JE00000009/);
 const noTech=maintenancePath(facts({...closed,technical:{required:false,pendingAt:'',at:'',by:''},settlement:{status:'not_posted',at:'',journalId:'',reason:'Finance is not live for LE1.',amount:0,currency:''}}));
 assert.equal(state(noTech,'technical'),'skipped');assert.equal(state(noTech,'settlement'),'warning');assert.equal(noTech.next.action,'finance');
 assert.equal(state(maintenancePath(facts({...closed,status:'completed',safety:{signedAt:'',signedBy:'',incidentsOpen:2}})),'safety'),'blocked','open incidents block the safety sign-off');
 const cancelled=maintenancePath(facts({status:'cancelled'}));
 assert.equal(cancelled.next,null);assert.ok(cancelled.stages.every(s=>['done','skipped'].includes(s.state)));
});

test('voucher posting confirmation: cost center, GL account and amount must match the server',()=>{
 const computed={finance:'live',currency:'KES',costCenter:{id:'CC1',code:'MNT-01'},total:1500,lines:[{key:'R1',expenseGlCode:'612',value:1000},{key:'R2',expenseGlCode:'613',value:500}]};
 const ok={costCenterId:'CC1',total:1500,lines:[{key:'R1',expenseGlCode:'612'},{key:'R2',expenseGlCode:'613'}]};
 assert.deepEqual(postingDifferences(ok,computed),[]);
 assert.match(postingDifferences(undefined,computed)[0],/Confirm the cost center, GL account and amount/);
 assert.match(postingDifferences({...ok,costCenterId:'CC2'},computed)[0],/cost center is now MNT-01/);
 assert.match(postingDifferences({...ok,lines:[{key:'R1',expenseGlCode:'699'},{key:'R2',expenseGlCode:'613'}]},computed)[0],/GL account is now 612/);
 assert.match(postingDifferences({...ok,lines:[{key:'R1',expenseGlCode:'612'}]},computed)[0],/every line/);
 assert.match(postingDifferences({...ok,total:1499},computed)[0],/amount is now KES 1500\.00/);
 assert.deepEqual(changedAccounts([{key:'10',expenseGlCode:'612'},{key:'20',expenseGlCode:'613'}],[{key:'10',expenseGlCode:'612'},{key:'20',expenseGlCode:'650'}]),['613 → 650']);
});

test('labour settlement: actual hours × approved rate per finished task',()=>{
 const tasks=[{id:'a',rate:1500},{id:'b',rate:0},{id:'c',rate:1000},{id:'d',rate:900}];
 const exec={a:{status:'completed',feedback:{actualHours:2}},b:{status:'completed',feedback:{actualHours:1}},c:{status:'in_progress',feedback:{actualHours:3}},d:{status:'not_executed',feedback:{actualHours:1}}};
 const r=labourSettlementLines(tasks,exec,'preventive_maintenance');
 assert.deepEqual(r.lines,[{taskId:'a',hours:2,rate:1500,amount:3000}]);assert.deepEqual(r.missingRate,['b']);assert.equal(r.amount,3000);assert.equal(r.hours,2);
 assert.equal(labourSettlementLines([{id:'p',rate:1200}],{p:{status:'partial',feedback:{actualHours:1.5}}}).amount,1800);
});

test('finance: maintenance labour roles and the MNT_LABOUR posting event',()=>{
 for(const code of ['MAINT_LABOUR','MAINT_LABOUR_APPLIED'])assert.ok(ROLES.some(r=>r.code===code&&r.required===false),code);
 assert.ok(TXNS.some(t=>t.code==='MNT_LABOUR'&&t.debit==='MAINT_LABOUR'&&t.credit==='MAINT_LABOUR_APPLIED'));
 const e=POSTING_EVENTS.find(x=>x.event==='MNT_LABOUR');
 assert.equal(e.state,'live');assert.deepEqual(e.codes,['MNT-WOR-CL']);assert.deepEqual(e.via,['/api/org/mnt/operations']);
 const settle=read('backend/maintenanceSettlement.ts');
 assert.match(settle,/type: 'MNT_LABOUR'/);assert.match(settle,/sourceKey: `MNT_LABOUR_\$\{wo\.id\}`/,'one labour journal per work order');
 assert.match(settle,/maintenanceCostCategory: 'labour', expenseGlCode: debit/,'the cost report counts the posted labour');
 assert.match(settle,/Finance is not live for/);assert.match(settle,/not \$\{currency\}/,'never posts labour rates of another currency');
 const ops=read('backend/maintenanceOperations.ts');
 assert.match(ops,/const settlement = await settleWorkOrder\(ctx, wo\.id\);/,'closure settles the work order');
 assert.match(ops,/if\(!cancel\)await settleWorkOrder\(ctx,wo\.id\);/,'early closure settles too, cancellation does not');
});

test('stores issue voucher: posting confirmed on raise, re-checked at issue, journal at issue',()=>{
 const siv=read('backend/storesIssueVouchers.ts'),fin=read('backend/finOps.ts');
 assert.match(fin,/export async function goodsIssuePostingPreview/);assert.match(fin,/roleAccount\(map, 'MAINT_CONSUMPTION', str\(m\.data\.categoryCode\), context\)/,'same account determination as the goods issue');
 assert.match(siv,/const diff = postingDifferences\(input\.posting/);assert.match(siv,/systemConfirm: false/,'the route never accepts a system confirmation');
 assert.match(siv,/The GL account changed since the posting was confirmed/);assert.match(siv,/'POST \/api\/org\/mnt\/siv\/reconfirm'/);
 assert.match(siv,/historyOf\(doc\.data, ctx, 'Posting re-confirmed'/);assert.match(siv,/org\.mnt\.siv\.reconfirm/);
 assert.match(read('backend/maintenanceBreakIn.ts'),/systemConfirm:true/);
 const ui=read('src/org/StoresIssueVouchers.tsx');
 assert.match(ui,/Posting to confirm/);assert.match(ui,/posting: postingBody\(preview!\)/);assert.match(ui,/Re-confirm posting/);
});

test('work order: maintenance path card, create-or-attach window after plan confirmation',()=>{
 const wo=read('src/org/MntWorkOrder.tsx'),path=read('src/org/MntWoPath.tsx'),win=read('src/org/MntWindows.tsx'),ops=read('backend/maintenanceOperations.ts'),rd=read('src/org/MntReadiness.tsx');
 assert.match(ops,/maintenancePath:wo\.data\.source==='preventive_maintenance'\?null:await workOrderPath\(ctx,wo\)/,'corrective work only');
 assert.match(wo,/<MntWoPath code=\{code\} path=\{data\.maintenancePath\}/);
 assert.match(wo,/onReadinessConfirmed=\{can\.schedule&&wo\.source!=='preventive_maintenance'\?\(\)=>navigate\('organization_admin\/maintenance_windows\/schedule-'\+code\)/);
 assert.match(rd,/if \(action === 'confirm_readiness'\) onReadinessConfirmed\?\.\(\);/);
 assert.match(path,/Create or attach a window/);assert.match(path,/People, leave and rota/);assert.match(path,/<WorkOrderVouchers code=\{code\} \/>/);
 assert.match(win,/Attach to an open window/);assert.match(win,/workOrderIds: \[\.\.\.\(w\.workOrderIds \|\| \[\]\), scheduleCode\] \}\)/,'attaching needs no typed reason');
 assert.match(win,/navigate\('organization_admin\/work_orders\/' \+ scheduleCode\)/);
 const gather=read('backend/maintenancePath.ts');
 assert.match(gather,/hr_leave_requests/);assert.match(gather,/l\.data\.status === 'approved'/);assert.match(gather,/orgUsers\(ctx\.orgId\)/,'only users of the organization');
});
