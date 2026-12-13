import {test} from 'node:test';
import assert from 'node:assert/strict';
import {definitionAtWeek,appendDefinitionHistory,fixedCalendarRevision} from './preventiveMaintenanceRevision';
test('effective week chooses historical definition without modifying generated evidence',()=>{
 const original={version:1,anchor:'2026-12-07',frequencyUnit:'week',frequency:1};
 const next={...original,version:2,frequency:2,effectiveFrom:'2026-12-21',priorDefinitions:appendDefinitionHistory(original)};
 assert.equal(definitionAtWeek(next,'2026-12-14').frequency,1);
 assert.equal(definitionAtWeek(next,'2026-12-21').frequency,2);
 const third={...next,version:3,frequency:3,effectiveFrom:'2027-01-04',priorDefinitions:appendDefinitionHistory(next)};
 assert.equal(definitionAtWeek(third,'2026-12-14').version,1);
 assert.equal(definitionAtWeek(third,'2026-12-28').version,2);
 assert.equal(definitionAtWeek(third,'2027-01-04').version,3);
 assert.equal(original.frequency,1);
 assert.equal(fixedCalendarRevision({...original,triggerMode:'metrics_any'}),false);
 assert.equal(fixedCalendarRevision({...original,frequencyUnit:'operating_hour'}),false);
});
