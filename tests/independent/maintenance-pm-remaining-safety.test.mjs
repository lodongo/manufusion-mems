import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {missedSiblingAllowsPlanning} from '../../backend/maintenancePmTaskOutcome.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('unissued missed sibling permits remaining planning, but real execution or printed history does not',()=>{
 const missed={status:'not_executed',issueStatus:'not_printed',reconciled:true};
 assert.equal(missedSiblingAllowsPlanning(missed),true);
 for(const row of [{...missed,startedAt:'2026-12-06T09:00:00Z'},{...missed,issueStatus:'printed'},{...missed,reconciled:false},{...missed,status:'completed'},{...missed,status:'partial'},{status:'in_progress'}])assert.equal(missedSiblingAllowsPlanning(row),false);
});
test('scope guard checks current task, preserves terminal siblings and still checks actual execution',()=>{
 const api=read('backend/maintenanceOperations.ts');
 assert.match(api,/current.startedAt\|\|current.status\|\|str\(object\(d.taskWindows\)\[tid\]\)/);
 assert.match(api,/!missedSiblingAllowsPlanning\(e\)/);
 assert.match(api,/await pmRegistrySafety\(ctx,wo,task\)/);
});
test('one final planner confirmation adopts only displayed valid remaining safety references before proposal generation',()=>{
 const ui=read('src/org/MntPmCommonPlan.tsx');
 assert.match(ui,/Safety reference · automatic/);
 assert.match(ui,/live.outcome!==shown.outcome/);
 assert.match(ui,/live.decision.code!==shown.decision.code/);
 assert.match(ui,/safetyConfirmed:true/);
 assert.ok(ui.indexOf("await ops('pm_reference_safety_confirm'")<ui.indexOf("action:'propose'"));
 assert.match(ui,/Additional planning notes \(optional\)/);
});
