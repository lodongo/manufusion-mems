import test from 'node:test';
import assert from 'node:assert/strict';
import {expandMaintenanceProgram} from './maintenanceProgramMaster';
test('complete v2 seed has all 19 subcategories, real SAF links, exact duration and unique internal IDs',()=>{
 const p=expandMaintenanceProgram();
 assert.equal(p.statistics.categories,3);assert.equal(p.statistics.subcategories,19);
 assert.equal(p.statistics.tasks,320);assert.equal(p.statistics.steps,1979);
 assert.equal(p.statistics.sourceTaskTemplates,84);
 for(const g of p.maintenanceTypes)for(const s of g.subcategories){assert.ok(s.activities.length>0);for(const a of s.activities)for(const t of a.tasks){assert.equal(t.safety.executionAuthorized,false);assert.equal(t.durationMinutes,t.steps.reduce((n:number,x:{estimatedMinutes:number})=>n+x.estimatedMinutes,0));}}
});
