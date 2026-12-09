import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PM_OUTCOMES,pmModeOf,pmOutcomeFor,readPmIssue,readBreakIn} from '../../backend/maintenancePmFeedback.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');

test('PM outcome follows the CHECK / EXECUTE classification',()=>{
 assert.equal(pmModeOf({pmActivityMode:'check'},{}),'check');
 assert.equal(pmModeOf(undefined,{pmActivityMode:'execute'}),'execute');
 assert.equal(pmModeOf({pmActivityMode:'other'},{}),'');
 assert.deepEqual(pmOutcomeFor('execute','completed'),{outcome:'completed',status:'completed'});
 assert.deepEqual(pmOutcomeFor('check','all_well'),{outcome:'all_well',status:'completed'});
 assert.deepEqual(pmOutcomeFor('check','issue_observed'),{outcome:'issue_observed',status:'completed'});
 assert.deepEqual(pmOutcomeFor('check','partial'),{outcome:'partial',status:'partial'});
 assert.throws(()=>pmOutcomeFor('check','completed'),/CHECK is recorded as all is well or issue observed/);
 assert.throws(()=>pmOutcomeFor('execute','all_well'),/EXECUTE task is recorded as executed successfully/);
 assert.throws(()=>pmOutcomeFor('execute','issue_observed'),/EXECUTE/);
 assert.throws(()=>pmOutcomeFor('execute',''),/Choose the PM outcome/);
 for(const o of ['completed','all_well','issue_observed','partial'])assert.doesNotThrow(()=>pmOutcomeFor('',o),'unclassified schedules accept every outcome');
 assert.equal(PM_OUTCOMES.partial.status,'partial','Stopping early never earns full PM credit');
});

test('an observed issue needs a complete work request finding',()=>{
 const ok=readPmIssue({title:'  Belt fraying ',description:'Belt edge fraying near the tail pulley.',sourceCode:'SRC',impactCodes:['A','A','B']});
 assert.equal(ok.title,'Belt fraying');assert.deepEqual(ok.impactCodes,['A','B']);
 assert.throws(()=>readPmIssue({title:'ab',description:'Long enough text',sourceCode:'S',impactCodes:['A']}),/title/);
 assert.throws(()=>readPmIssue({title:'Belt',description:'short',sourceCode:'S',impactCodes:['A']}),/Describe/);
 assert.throws(()=>readPmIssue({title:'Belt',description:'Long enough text',impactCodes:['A']}),/source/);
 assert.throws(()=>readPmIssue({title:'Belt',description:'Long enough text',sourceCode:'S',impactCodes:[]}),/impacts/);
 assert.throws(()=>readPmIssue({title:'Belt',description:'Long enough text',sourceCode:'S',impactCodes:['1','2','3','4','5','6']}),/impacts/);
});

test('a break-in job records classification, people and extra resources',()=>{
 const base={title:'Replace bracket',workDone:'Replaced the cracked bracket and re-aligned.',failureModeCode:'FM',causeCode:'RC',solutionCodes:['S1','S1'],labour:[{uid:'TECH_1',minutes:30},{uid:'TECH_2',minutes:45}],spares:[{materialId:'MAT1',warehouseId:'WH',qty:2.5}],toolsNote:'Puller',serviceNote:''};
 const b=readBreakIn(base,'TECH_1');
 assert.deepEqual(b.solutionCodes,['S1']);assert.equal(b.labour.length,2);assert.equal(b.spares[0].qty,2.5);assert.equal(b.toolsNote,'Puller');
 assert.throws(()=>readBreakIn(base,'SOMEONE_ELSE'),/your own time/,'only a person who did the job books it');
 assert.throws(()=>readBreakIn({...base,failureModeCode:''},'TECH_1'),/failure mode/);
 assert.throws(()=>readBreakIn({...base,solutionCodes:[]},'TECH_1'),/solution/);
 assert.throws(()=>readBreakIn({...base,labour:[{uid:'TECH_1',minutes:0}]},'TECH_1'),/whole minutes/);
 assert.throws(()=>readBreakIn({...base,labour:[{uid:'TECH_1',minutes:10},{uid:'TECH_1',minutes:10}]},'TECH_1'),/twice/);
 assert.throws(()=>readBreakIn({...base,spares:[{materialId:'MAT1',warehouseId:'WH',qty:0}]},'TECH_1'),/quantity used/);
 assert.throws(()=>readBreakIn({...base,spares:[{materialId:'MAT1',warehouseId:'WH',qty:1},{materialId:'MAT1',warehouseId:'WH',qty:1}]},'TECH_1'),/listed twice/);
 assert.throws(()=>readBreakIn({...base,spares:[{materialId:'bad id!',warehouseId:'WH',qty:1}]},'TECH_1'),/warehouse/);
 assert.throws(()=>readBreakIn({...base,workDone:'short'},'TECH_1'),/break-in work done/);
});

test('backend: PM feedback v2, executed break-in sub-orders and PM-finding sub-orders are governed',()=>{
 const ops=read('backend/maintenanceOperations.ts'),bi=read('backend/maintenanceBreakIn.ts'),mnt=read('backend/maintenance.ts'),plan=read('backend/maintenancePlanning.ts'),dom=read('backend/maintenanceDomain.ts'),state=read('backend/maintenanceWorkflowState.ts');
 assert.match(ops,/const pm=pmOccurrence&&submitted\.closureFieldsVersion===2\?await pmOutcomeFeedback/);
 assert.match(ops,/if\(pm\.issue\)feedback\.workRequestCode=await raisePmFinding/);
 assert.match(ops,/const booked=await bookExecutedBreakIn\(ctx,wo,task,pm\.breakIn/);
 assert.match(ops,/This break-in job was booked as executed work/);
 assert.match(ops,/The actual break-in cost needs Chart of Authority approval before safety sign-off/);
 assert.match(ops,/Only the people who did the break-in job confirm the spares used/);
 assert.match(ops,/await authority\(ctx,wo,'MNT\.WO\.plan','MNT\.WO\.PLAN'\);\n    const ca=object\(wo\.data\.costApproval\)/,'cost (re)submission is a planner right');
 assert.match(bi,/nextSubOrderCode\(ctx\.orgId,parent\)/);assert.match(bi,/executionMode:'executed_break_in',breakIn:true/);
 assert.match(bi,/raiseIssueVouchers\(ctx,fresh,\{confirm:true/);assert.match(bi,/submitBreakInCost\(ctx,fresh/);
 assert.match(bi,/only '\+available\+' is available in the warehouse/);
 assert.match(bi,/bookedBreakIn\(ctx,parent,taskId,booking\.key\)/);assert.match(bi,/booking:BreakInBooking=\{key:'pm:'\+str\(task\.id\),origin:'pm_break_in'/);assert.match(bi,/raisedFinding\(ctx,parent,taskId\)/);
 assert.match(bi,/'mnt\.wo\.break_in_executed_booked'/);
 assert.match(mnt,/export async function createWorkRequestRecord/);assert.match(mnt,/'mnt\.wr\.raised_from_task_feedback'/);
 assert.match(mnt,/async function orderNumberFor\(ctx:OrgContext,request:Doc\)/);
 assert.match(mnt,/const \{code,rootCode,sequence\}=await nextSubOrderCode\(ctx\.orgId,doc\)/,'planned break-in uses the shared numbering');
 assert.match(plan,/You booked or performed this break-in job, so someone else must approve its cost\./);
 assert.match(dom,/export function isExecutedBreakIn/);assert.match(dom,/!isWindowFreeOrder\(wo\)&&!wo\.windowId/);
 assert.match(state,/executedBreakIn&&pending\.length\)return make\('WO186'/);
});

test('UI: PM feedback is by outcome; failure classification only for a break-in job',()=>{
 const f=read('src/org/MntPmFeedback.tsx'),wo=read('src/org/MntWorkOrder.tsx'),wr=read('src/org/WorkRequests.tsx');
 assert.match(f,/if \(mode === 'check'\) return \['all_well', 'issue_observed'\];/);
 assert.match(f,/if \(mode === 'execute'\) return \['completed'\];/);
 assert.match(f,/closureFieldsVersion: 2/);
 assert.match(f,/\{breakIn && <BreakInFields value=\{bi\}/);
 const fieldsAt=f.indexOf('export function BreakInFields('),failureAt=f.indexOf('title="Failure mode"');
 assert.ok(fieldsAt>0&&failureAt>fieldsAt,'failure mode is asked only inside the break-in fields');
 assert.match(f,/if \(breakIn\) problems\.push\(\.\.\.breakInProblems\(bi, currentUserId\)\)/);
 assert.match(f,/Spares used/);assert.match(f,/warehouse-spares\/search/);
 assert.match(wo,/<MntPmFeedback task=\{task\}/);assert.match(wo,/'break_in_confirm_usage'/);assert.match(wo,/'break_in_submit_cost'/);
 assert.match(wo,/<BreakInLifecycle/);assert.match(wo,/feedback: pmOccurrence \? 'PM feedback' : 'Completion feedback'/);
 assert.match(wr,/Issue observed on a PM check/);
 for(const s of [f])assert.doesNotMatch(s,/text-\[(9|10|11)px\]/);
});
