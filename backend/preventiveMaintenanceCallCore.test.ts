import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orderGroups,pmWindowId,validatePmTaskScope} from './preventiveMaintenanceCallCore';
import {forecast} from './preventiveMaintenanceGeneration';
test('subweekly work orders keep exact dates, long frequency uses full week',()=>{const c=forecast({id:'x',anchor:'2026-12-14',frequency:4,frequencyUnit:'hour'},'2026-12-14',1,2,'Africa/Nairobi').occurrences;assert.equal(orderGroups(c).length,7);assert.equal(orderGroups(c)[0].length,6);const w=forecast({id:'y',anchor:'2026-12-14',frequency:1,frequencyUnit:'week'},'2026-12-14',1,2,'Africa/Nairobi').occurrences;assert.equal(orderGroups(w)[0][0].scheduledEnd,'2026-12-20');assert.throws(()=>orderGroups([...c,c[0]]));});
test('one parent per equipment and actual week, unique across years',()=>{assert.equal(pmWindowId('eq','2026-12-14'),pmWindowId('eq','2026-12-14'));assert.notEqual(pmWindowId('eq','2026-12-14'),pmWindowId('eq','2027-12-13'));});
test('called catalogue occurrence scope cannot disappear or silently change revision',()=>{const e=[{id:'x',taskCode:'T',releaseId:'R',version:1}];assert.doesNotThrow(()=>validatePmTaskScope(e,[{id:'x',catalogueReference:{taskCode:'T',releaseId:'R',version:1}}]));assert.throws(()=>validatePmTaskScope(e,[]));assert.throws(()=>validatePmTaskScope(e,[{id:'x',catalogueReference:{taskCode:'T',releaseId:'R',version:2}}]));});
