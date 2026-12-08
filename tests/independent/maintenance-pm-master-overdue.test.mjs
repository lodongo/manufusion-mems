import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('routine master reference is restricted to complete AC01 with no additional safety requirements',()=>{
 const api=read('backend/maintenanceOperations.ts');
 assert.match(api,/!allChoices.length&&verdict.code==='AC01'&&outcome==='No additional intervention'/);
 assert.match(api,/!texts\(task.permitCodes\).length&&!rows\(task.risk\).length/);
 assert.match(api,/task.pmMasterSafetyReference/);
 assert.match(api,/!r.masterOnly\|\|hash/);
});
test('overdue unissued task closure preserves missed history and guards real work evidence',()=>{
 const api=read('backend/maintenanceOperations.ts'),ui=read('src/org/MntPmCommonPlan.tsx');
 const action=api.slice(api.indexOf("if(action==='pm_close_overdue_unissued')"),api.indexOf("if(action==='pm_finalize_plan')"));
 assert.match(action,/actualHours:0,actualMinutes:0/);
 assert.match(action,/status:'not_executed'/);
 assert.match(action,/issueStatus:'not_printed'/);
 assert.match(action,/paperEvents.some/);
 assert.match(action,/check.blocked.length/);
 assert.match(action,/Occurrence interval has not elapsed/);
 assert.doesNotMatch(ui,/Close overdue · Not printed \/ Not executed/);
 assert.match(ui,/remain open and overdue/);
 assert.doesNotMatch(ui,/ops\('pm_close_overdue_unissued'/);
 assert.match(api,/activeTargets=targets\.map\(\(\{wo,tasks\}\)=>\(\{wo,tasks:tasks\.filter\(t=>pmNeedsPlanning\(wo\.data,str\(t\.id\),pmStoredZone\(wo\.data\),planningNow\)\)/);
});
