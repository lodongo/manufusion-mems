import {test} from 'node:test';
import assert from 'node:assert/strict';
import {orderGroups,pmWindowId,validatePmTaskScope,fairCallGroups} from './preventiveMaintenanceCallCore';
import {forecast} from './preventiveMaintenanceGeneration';
test('subweekly work orders keep exact dates, long frequency uses full week',()=>{const c=forecast({id:'x',anchor:'2026-12-14',frequency:4,frequencyUnit:'hour'},'2026-12-14',1,2,'Africa/Nairobi').occurrences;assert.equal(orderGroups(c).length,7);assert.equal(orderGroups(c)[0].length,6);const w=forecast({id:'y',anchor:'2026-12-14',frequency:1,frequencyUnit:'week'},'2026-12-14',1,2,'Africa/Nairobi').occurrences;assert.equal(orderGroups(w)[0][0].scheduledEnd,'2026-12-20');assert.throws(()=>orderGroups([...c,c[0]]));});
test('one parent per equipment and actual week, unique across years',()=>{assert.equal(pmWindowId('eq','2026-12-14'),pmWindowId('eq','2026-12-14'));assert.notEqual(pmWindowId('eq','2026-12-14'),pmWindowId('eq','2027-12-13'));});
test('called catalogue occurrence scope cannot disappear or silently change revision',()=>{const e=[{id:'x',taskCode:'T',releaseId:'R',version:1}];assert.doesNotThrow(()=>validatePmTaskScope(e,[{id:'x',catalogueReference:{taskCode:'T',releaseId:'R',version:1}}]));assert.throws(()=>validatePmTaskScope(e,[]));assert.throws(()=>validatePmTaskScope(e,[{id:'x',catalogueReference:{taskCode:'T',releaseId:'R',version:2}}]));});

test('unattempted call groups precede repeatedly blocked groups without reordering members',()=>{const older={id:'older',data:{callLastBlockedAt:'2026-12-01T00:00:00Z'}},newer={id:'newer',data:{callLastBlockedAt:'2026-12-02T00:00:00Z'}},fresh={id:'fresh',data:{}},fresh2={id:'fresh2',data:{}};assert.deepEqual(fairCallGroups([[newer],[older],[fresh2,fresh]]).map(g=>g.map(x=>x.id)),[['fresh2','fresh'],['older'],['newer']]);});


import {groupingKey} from './preventiveMaintenanceCallCore';
test('PM and AM cannot consolidate',()=>{const b={path:['site','eq'],nodeId:'eq',equipmentId:'eq',discipline:'DIS-002',machineState:'non_run',pmActivityMode:'check',maintenanceTypeCode:'MAI-001'};assert.notEqual(groupingKey(b,'compatible','a'),groupingKey({...b,maintenanceTypeCode:'MAI-005'},'compatible','b'));});
