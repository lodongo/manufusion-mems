import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('work order readiness displays compact points with full content available on demand',()=>{const s=read('src/org/MntStatusReview.tsx');assert.match(s,/function MntCompactPoint/);assert.match(s,/block truncate/);assert.match(s,/<MntDialog title=/);assert.match(s,/data.readiness.problems.map/);});
test('submitted assessments and final work orders are locked server side',()=>{const a=read('backend/maintenanceAccess.ts'),o=read('backend/maintenanceOperations.ts');assert.match(a,/str\(d.assessmentTasksAt\).*Submitted assessment is read-only/);assert.match(o,/if\(str\(wo.data.assessmentTasksAt\)\)throw new HttpError/);assert.match(o,/A closed or cancelled work order cannot be modified/);});
