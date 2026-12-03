import test from 'node:test';
import assert from 'node:assert/strict';
import {commitmentMetrics,commitmentElapsed,proposedEnd} from '../../backend/maintenanceCommitment.ts';
test('commitment separates elapsed hours, overlap, direct person-hours and multi-currency estimates',()=>{const base={persons:2,hours:6,rate:10,subtaskDurations:[2,4],subtaskRoles:[[{roleCode:'A',persons:2,hours:2}],[{roleCode:'B',persons:1,hours:4}]],spares:[{estimateUomMatches:true,estimateCurrency:'USD',estimateUnitPrice:5,qty:2}],services:[{durationHours:4,personnel:3,expectedCost:100}]};const m=commitmentMetrics([base],'KES');assert.equal(m.internalManHours,8);assert.equal(m.externalManHours,12);assert.equal(m.totalManHours,20);assert.equal(m.sequentialHours,10);assert.equal(m.maxOverlapHours,4);assert.deepEqual(commitmentElapsed(m,2,8),{elapsedHours:8,days:1});assert.throws(()=>commitmentElapsed(m,5,8));assert.equal(proposedEnd('2026-11-23',2),'2026-11-24');assert.equal(m.knownCosts.length,2);});

import {readFileSync} from 'node:fs';
test('assessment commitment and technical classification exclude scheduling fields',()=>{
 const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
 const ui=read('src/org/MntTaskAssessment.tsx'),wo=read('src/org/MntWorkOrder.tsx'),api=read('backend/maintenance.ts'),pdf=read('src/org/assessmentSummaryPdf.ts');
 const dialog=ui.slice(ui.indexOf("<h3 className='font-semibold'>Expected dates"),ui.indexOf("<h3 className='font-semibold'>Visible indicative costs"));
 assert.match(dialog,/ASSESSMENT_EXPECTED_DATE_NOTICE/);
 assert.doesNotMatch(dialog,/scheduledStart|scheduledEnd|suggestedEnd|dateChangeReason/);
 const header=wo.slice(wo.indexOf('function OrderAssessmentHeader'),wo.indexOf("import MntApprovalProgress"));
 assert.match(header,/ASSESSMENT_EXPECTED_DATE_NOTICE/);
 assert.doesNotMatch(header,/label=['"]Scheduled|Reason for scheduled date change/);
 const commit=api.slice(api.indexOf("if(action==='commit_task_assessment'){"),api.indexOf("if(action==='submit_committed_assessment'){const current="));
 assert.match(commit,/protectAssessmentSchedule\(d,input\)/);
 assert.match(commit,/expectedDatesLockedAt:str\(d.expectedDatesLockedAt\)\|\|now/);
 assert.doesNotMatch(commit,/scheduledStart:|scheduledEnd:|validateStartDateMove/);
 assert.doesNotMatch(pdf,/Proposed scheduled dates/);
});
