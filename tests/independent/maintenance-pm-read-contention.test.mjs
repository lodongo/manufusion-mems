import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('PM preview reads do not acquire the mutation lock, but writes do',()=>{
 const api=read('backend/maintenanceOperations.ts');
 assert.match(api,/if\(\['pm_common_plan_read','pm_reference_safety_setup','pm_planning_risk_setup','skill_check'\].includes\(action\)\)return runOperation\(\);/);
 assert.match(api,/return withLock\(ctx.orgId,'maintenance_operations',runOperation\)/);
 assert.match(api,/await authority\(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN'\)/);
});
test('refresh errors keep the editor and stale data cannot finalize planning',()=>{
 const ui=read('src/org/MntPmCommonPlan.tsx');
 assert.match(ui,/refreshing=\{common.loading\|\|!!common.error\}/);
 assert.match(ui,/const blocked=busy\|\|refreshing\|\|checks.some/);
 assert.match(ui,/Retry refresh/);
 assert.match(ui,/readOps<SafetyPreview>/);
});
test('deployment reuses exact revision code-check and retains image smoke and revision checks',()=>{
 const yaml=read('.github/workflows/deploy-development.yml');
 assert.match(yaml,/workflow_id: 387057317, head_sha: context.sha/);
 assert.match(yaml,/j.name === 'code-check'.*j.conclusion === 'success'/);
 assert.doesNotMatch(yaml,/mems\/maintenance-phase2-validation/);
 assert.doesNotMatch(yaml,/mems\/browser-interface-acceptance/);
 assert.match(yaml,/Cloud Run image HTTP boot verified before upload/);
 assert.match(yaml,/health.revision !== process.env.GITHUB_SHA/);
 assert.match(yaml,/docker build/);
 assert.doesNotMatch(yaml,/^\s+npm run (check|build)\s*$/m);
});
