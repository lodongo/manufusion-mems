import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('development release retains exact revision validation without mandatory browser acceptance',()=>{
 const dispatch=read('.github/workflows/check.yml'),deploy=read('.github/workflows/deploy-development.yml'),browser=read('.github/workflows/browser-interface-acceptance.yml'),maintenance=read('.github/workflows/maintenance-phase2-validation.yml');
 assert.match(dispatch,/for gate in mems\/maintenance-phase2-validation; do/);
 assert.doesNotMatch(deploy,/mems\/browser-interface-acceptance/);
 assert.match(deploy,/workflow_id: 387057317, head_sha: context.sha/);
 assert.match(deploy,/health.revision !== process.env.GITHUB_SHA/);
 assert.doesNotMatch(browser,/^  push:/m);
 assert.match(browser,/workflow_dispatch:/);
 assert.doesNotMatch(maintenance,/run: npm run (check|build)/);
 assert.match(maintenance,/Maintenance governance and access regression tests/);
});
test('default resources are preserved and saved on final planning confirmation',()=>{
 const api=read('backend/maintenanceOperations.ts'),ui=read('src/org/MntPmCommonPlan.tsx');
 assert.match(api,/defaultResourceShape/);
 assert.match(api,/defaultsConsistent/);
 assert.match(ui,/Job resources · inherited defaults/);
 assert.match(ui,/await ops\('pm_common_plan_save',\{week,scheduleId,resources\}\)/);
 assert.match(ui,/p.match\?\?0\)>=Math.max\(common.skillTarget/);
 assert.match(api,/pmRotaAllows\(capacity.adjustments/);
});
test('intervention selection is restricted to matching documented equipment references and checked again before execution',()=>{
 const api=read('backend/maintenanceOperations.ts'),ui=read('src/org/MntPmCommonPlan.tsx');
 assert.match(api,/r.complete&&r.primary===expectedClass/);
 assert.match(api,/equipmentTaskSafetySnapshot/);
 assert.match(api,/if\(!reference.snapshot\)throw/);
 assert.match(ui,/Select applicable program/);
 assert.match(ui,/live.referenceHash!==shown.referenceHash/);
 assert.match(api,/await pmRegistrySafety\(ctx,wo,task\)/);
 assert.match(read('src/org/MntWorkOrder.tsx'),/Advanced readiness \/ exceptional resource or approval issues/);
});
