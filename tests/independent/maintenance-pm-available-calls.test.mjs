import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pmPastUnassigned,pmPaperPlanningScope} from '../../backend/maintenancePmPlanningScope.ts';
import {pmBundlePolicy,pmBundleBounds,periodForUnit} from '../../backend/preventiveMaintenanceIssueCore.ts';
import {pmPrintSnapshot} from '../../backend/preventiveMaintenancePrintSnapshot.ts';
import {renderPmPrintPdf} from '../../backend/preventiveMaintenancePrint.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const zone='Africa/Nairobi',now=Date.parse('2026-12-07T08:30:00Z');
const occ=(id,dueAt,scheduledEnd='2026-12-07')=>({id,taskId:id,dueAt,dueDate:'2026-12-07',scheduledStart:'2026-12-07',scheduledEnd,requiredMachineState:'non_run',endState:'Clean'});
const task=id=>({id,title:'Routine check',description:'Observe',hours:0.5,pmSafetyReviewedAt:'2026-12-07T00:00:00Z',pmMasterSafetyReference:'reviewed',isolation:'Follow the confirmed safe working method',pmActivityMode:'check'});
const d={source:'preventive_maintenance',code:'WO00000001',title:'Routine check',assessmentTasks:[task('old'),task('next')],pmOccurrences:[occ('old','2026-12-07T07:00:00Z'),occ('next','2026-12-07T09:00:00Z')],taskWindows:{next:'MW_1'},windowId:'MW_1'};
test('elapsed unassigned task remains open while current and already scheduled work is protected',()=>{
 assert.equal(pmPastUnassigned(d,'old',zone,now),true);
 assert.equal(pmPastUnassigned(d,'next',zone,now),false);
 assert.equal(pmPastUnassigned({...d,taskWindows:{old:'MW_2',next:'MW_1'}},'old',zone,now),false);
 assert.equal(pmPastUnassigned({...d,taskExecution:{old:{startedAt:'2026-12-07T07:00:00Z'}}},'old',zone,now),false);
 assert.equal(pmPastUnassigned({...d,pmPaper:{issuedAt:'2026-12-07T06:00:00Z'}},'old',zone,now),false);
 assert.equal(pmPastUnassigned({...d,pmPaper:{issuedAt:'2026-12-07T06:00:00Z',issuedCheckIds:['next']}},'old',zone,now),true);
 const scoped=pmPaperPlanningScope(d,zone,now);
 assert.deepEqual(scoped.pmOccurrences.map(o=>o.id),['next']);assert.equal(d.pmOccurrences.length,2);
 assert.equal(pmPastUnassigned({...d,taskWindows:{},windowId:'',pmOccurrences:[occ('old','')]},'old',zone,now),false);
});
test('daily calls are separate even with legacy consolidation settings',()=>{
 const p=pmBundlePolicy({day:'week',hour:'week'});assert.equal(periodForUnit(p,'day'),'separate');
 const o=occ('a','');
 assert.notEqual(pmBundleBounds(o,'day','week','2026-12-07','2026-12-13',true).key,pmBundleBounds({...o,id:'b'},'day','week','2026-12-07','2026-12-13',true).key);
 assert.equal(pmBundleBounds(o,'hour','week','2026-12-07','2026-12-13',true).key,pmBundleBounds({...o,id:'b'},'hour','week','2026-12-07','2026-12-13',true).key);
});
test('one PDF snapshot contains a full weekly hourly order and excludes unassigned expired calls without modifying history',()=>{
 const scoped=pmPaperPlanningScope(d,zone,now),snapshot=pmPrintSnapshot(scoped,'r',zone);
 assert.equal(snapshot.checks.length,1);assert.equal(snapshot.checks[0].id,'next');
 const large={...d,assessmentTasks:Array.from({length:168},(_,i)=>task('t'+i)),pmOccurrences:Array.from({length:168},(_,i)=>{const at=new Date(Date.parse('2026-12-07T00:00:00Z')+i*3600000);return {...occ('t'+i,at.toISOString()),dueDate:at.toISOString().slice(0,10),localTime:at.toISOString().slice(11,16)};})};
 const full=pmPrintSnapshot(large,'r',zone);assert.equal(full.checks.length,168);assert.ok(renderPmPrintPdf(full).byteLength>0);
});
test('dashboard and planner use available scope; no closure action is required',()=>{
 const ui=read('src/org/MntPmCommonPlan.tsx'),dashboard=read('src/org/MntPmDashboard.tsx'),api=read('backend/maintenanceOperations.ts');
 assert.match(ui,/!r.pastUnassigned/);assert.doesNotMatch(ui,/ops\('pm_close_overdue_unissued'/);
 assert.match(dashboard,/r.pendingCount\?\?1/);assert.match(dashboard,/Work Orders/);
 assert.match(api,/issuedCheckIds:rows\(paperScope.pmOccurrences\)/);
 assert.match(api,/allFinished\?\{status:'completed'/);
 assert.doesNotMatch(api,/whole-order paper checklist cannot be downloaded for a single window/);
});
