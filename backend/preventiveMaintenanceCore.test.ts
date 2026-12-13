import {test} from 'node:test';
import assert from 'node:assert/strict';
import {weeklyWindow,canCall,validateFrequency,rescheduleMissed} from './preventiveMaintenanceCore';
test('weekly windows include seven dates and mature before preceding week ends',()=>{const w=weeklyWindow('2026-12-15',1,2,'EQ123');assert.equal(w.start,'2026-12-14');assert.equal(w.end,'2026-12-20');assert.equal(w.maturesOn,'2026-12-11');assert.equal(w.name,'51_PM_EQ123');assert.equal(canCall('2026-12-10',w.start,1,2),false);assert.equal(canCall('2026-12-11',w.start,1,2),true);});
test('week year and configured start',()=>{const a=weeklyWindow('2027-01-01',1,2,'EQ');assert.equal(a.year,2026);assert.equal(a.week,53);assert.equal(weeklyWindow('2026-12-12',6,2,'EQ').start,'2026-12-12');});
test('hierarchical calendar frequency validation and reschedule boundary',()=>{assert.throws(()=>validateFrequency('hour',48));assert.throws(()=>validateFrequency('day',7));assert.throws(()=>validateFrequency('month',12));assert.doesNotThrow(()=>validateFrequency('operating_hour',500));assert.equal(rescheduleMissed('week',1),false);assert.equal(rescheduleMissed('week',2),true);});

import {manualPmWeekAllowed} from './preventiveMaintenanceCore';
test('manual current-week catch-up is allowed but past weeks and early automatic staging are not',()=>{assert.equal(manualPmWeekAllowed('2026-12-05','2026-11-30',1,2,'manual','manual'),true);assert.equal(manualPmWeekAllowed('2026-12-05','2026-11-30',1,2,'manual','automatic'),true);assert.equal(manualPmWeekAllowed('2026-12-05','2026-11-23',1,2,'manual','manual'),false);assert.equal(manualPmWeekAllowed('2026-12-01','2026-12-07',1,2,'automatic','automatic'),false);assert.equal(manualPmWeekAllowed('2026-12-05','2026-12-07',1,2,'automatic','automatic'),true);});
