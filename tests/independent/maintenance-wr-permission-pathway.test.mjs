import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {reviewAssessmentPrerequisites} from '../../backend/maintenanceAssessmentReview.ts';
test('WR review permits the same authorized actor while WO independent review remains',()=>{
 const record={code:'WR00000001',requestedBy:'a',assessedBy:'a',assessmentTasksBy:'a',assessmentTasks:[{}],assessmentTasksVersion:1,assessmentTasksAt:'now'};
 assert.equal(reviewAssessmentPrerequisites(record,'a'),'');
 assert.match(reviewAssessmentPrerequisites({...record,code:'WO00000001'},'a'),/cannot approve/);
});
test('request processing is role-gated and owner tracking is a scoped read-only projection',()=>{
 const api=readFileSync('backend/maintenance.ts','utf8'),ui=readFileSync('src/org/WorkRequests.tsx','utf8');
 const gate=api.slice(api.indexOf('function wrCan'),api.indexOf('// ----- Work order -----'));
 assert.match(gate,/ownAuthorized=mine&&workflowEligible/);
 assert.match(gate,/view: mine \|\| at\(P.view\)/);
 assert.doesNotMatch(gate,/reviewer_independence/);
 assert.match(api,/str\(candidate.data.wrCode\)===doc.id/);
 assert.match(api,/canOpen:canAt\(ctx,P.view,pathOf\(linked\),scope\)/);
 assert.match(ui,/data-request-progress/);
});
