import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {taskClassificationVerdict} from '../../backend/safTaskDecision.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('routine decision tree distinguishes no intervention, short intervention, full LOTO and incomplete screening',()=>{
 const routine={routine:'yes',stop:'no',body:'no',door:'no',moving:'no',otherExposure:'no',inching:'no',nonEnergy:'no'};
 assert.equal(taskClassificationVerdict(routine).code,'AC01');
 assert.equal(taskClassificationVerdict({...routine,stop:'yes',body:'yes',minorProtected:'yes'}).code,'AC02');
 assert.equal(taskClassificationVerdict({...routine,stop:'yes',body:'yes',minorProtected:'no',loss:'yes',infeasible:'no'}).code,'AC03');
 assert.equal(taskClassificationVerdict({}).complete,false);
});
test('PM reference planning reuses exact version and retains equipment safety checks',()=>{
 const api=read('backend/maintenanceOperations.ts'),ui=read('src/org/MntPmPlanningDashboard.tsx');
 assert.match(api,/taskClassificationVerdict\(answers/);
 assert.match(api,/Number\(doc.data.version\)===Number\(ref.version\)/);
 assert.match(api,/pm_reference_safety_confirm/);
 assert.match(api,/if\(!reference.snapshot\)throw/);
 assert.match(api,/await pmRegistrySafety\(ctx,wo,task\)/);
 assert.match(ui,/Decision-tree outcome/);
 assert.doesNotMatch(ui,/Add hazard|label='Hazard'/);
});
test('common planning explains completion blockers and uses role and rota-aware suggestions',()=>{
 const ui=read('src/org/MntPmCommonPlan.tsx'),api=read('backend/maintenanceOperations.ts');
 assert.match(ui,/Completion readiness/);
 assert.doesNotMatch(ui,/Occurrence dates still schedulable/);
 assert.match(ui,/remain open and overdue/);
 assert.match(ui,/Suggest missing personnel/);
 assert.match(ui,/common.operatorRoleCodes/);
 assert.match(api,/pmRotaAllows\(capacity.adjustments/);
 assert.match(api,/match:skillMatch\(texts\(task.skillCodes\)/);
});
