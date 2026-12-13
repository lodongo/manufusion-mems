import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('direct routine PM LOTO inherits documented equipment program and retains physical safety gates',()=>{
 const api=read('backend/maintenanceOperations.ts'),safety=read('backend/safEquipment.ts');
 assert.match(api,/outcome==='Full LOTO'&&requiredState==='non_run'/);
 assert.match(api,/equipmentPmLotoSnapshot\(ctx,str\(wo.data.unitId\),verdict\)/);
 assert.match(api,/task.pmEquipmentProgramReference/);
 assert.match(api,/hash\(r.snapshot\)!==hash\(task.registrySafety\)/);
 assert.match(safety,/if\(!program.lotoReady\)throw/);
 assert.match(safety,/permitCodes=\[...new Set\(\['SAF_08_01_003'/);
 assert.match(safety,/executionAuthorized:false/);
});
test('allocation reports required and selected headcount; slot durations are human readable',()=>{
 const api=read('backend/maintenanceOperations.ts'),ui=read('src/org/MntWorkOrder.tsx'),recommend=read('src/org/MntResourceRecommendations.tsx');
 assert.match(api,/ids.length<requiredPersons/);
 assert.match(ui,/selectedPeople<requiredPeople/);
 assert.match(ui,/selectedPeople\}\/\{requiredPeople\} selected/);
 assert.doesNotMatch(recommend,/Check \{hours\} h slot/);
});
