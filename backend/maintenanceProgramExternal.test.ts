import test from 'node:test';
import assert from 'node:assert/strict';
import {validateExternalActivity} from './maintenanceProgramExternal';
test('reject invalid activity and unknown hazard reference',()=>{
 assert.throws(()=>validateExternalActivity({},'MT02.01',new Map(),new Map()));
 const a={id:'00000000-0000-4000-8000-000000000001',maintenanceSubcategoryCode:'MT02.01',maintenanceCategoryCode:'MT02',status:'DRAFT_REVIEW',name:'Test',activityTypeId:'type',activityType:'Inspection',nature:'CHECK',tasks:[{id:'00000000-0000-4000-8000-000000000002',activityId:'00000000-0000-4000-8000-000000000001',maintenanceSubcategoryCode:'MT02.01',maintenanceCategoryCode:'MT02',name:'Test',nature:'CHECK',objective:'Inspect',expectedEndState:'Recorded',acceptanceCriteria:['Recorded'],disciplines:['Mechanical'],safety:{status:'CANDIDATE_ONLY',executionAuthorized:true,siteRiskReviewRequired:true,additionalHazardReviewRequired:true},governance:{status:'DRAFT_REVIEW',executionAuthorized:false,siteApprovalRequired:true,noPlannerDurationOverride:true},executionRequirements:{duration:{plannerEditable:false}}}]};
 assert.throws(()=>validateExternalActivity(a,'MT02.01',new Map([['type','Inspection']]),new Map()),/non-executable draft/);
});
