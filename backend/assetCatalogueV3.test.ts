import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseV3Manifest,verifyV3Part,assetMaintenanceDefaults,V3_VERSION,V3_MANIFEST_SHA,taskProposalComplete,taskRelevantSkillComplete,catalogueAcceptance} from './assetCatalogueV3';
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
test('V3 refuses an unreviewed or changed manifest',()=>{assert.throws(()=>parseV3Manifest('{}'),/checksum/);});
test('V3 checks exact content and row counts',()=>{
 const j=JSON.stringify([{code:'ASM-T-0001'}]),p={section:'assemblyTypes',index:0,count:1,sha256:sha(j)};
 assert.equal(verifyV3Part(p,j).length,1);
 assert.throws(()=>verifyV3Part(p,j+' '),/checksum/);
 assert.throws(()=>verifyV3Part({...p,count:2},j),/records/);
});
test('V3 refuses execution authorization on imported maintenance task and risk scenario records',()=>{
 for(const [section,row] of [['maintenanceActivities',{executionAuthorized:false,tasks:[{executionAuthorized:true}]}],['riskScenarioProfiles',{executionAuthorized:true}],['assetClassAssemblies',{executionAuthorized:true}]] as const){
  const j=JSON.stringify([row]);assert.throws(()=>verifyV3Part({section,index:0,count:1,sha256:sha(j)},j),/authorization/);
 }
 const j=JSON.stringify([{executionAuthorized:false,tasks:[{executionAuthorized:false}]}]);assert.equal(verifyV3Part({section:'maintenanceActivities',index:0,count:1,sha256:sha(j)},j).length,1);
});

test('asset registration pins exact V3 defaults and does not approve execution',()=>{
 assert.deepEqual(assetMaintenanceDefaults('2.4.0','PM-BEV-FIL-001'),{});
 assert.deepEqual(assetMaintenanceDefaults(V3_VERSION,'PM-BEV-FIL-001'),{version:V3_VERSION,manifestSha256:V3_MANIFEST_SHA,classCode:'PM-BEV-FIL-001',mode:'inherited_candidate',executionAuthorized:false,reviewRequired:true});
});

import {alignedTaskDecision} from './assetPmMasterDefaults';

test('acceptance counts only complete proposed SAF paths with actual terminal decisions',()=>{
 const good={decisionTree:alignedTaskDecision({name:'Review maintenance records'})};
 assert.equal(taskProposalComplete(good),true);
 assert.equal(taskProposalComplete({decisionTree:alignedTaskDecision({name:'Unspecified task'})}),false);
 const altered=structuredClone(good);altered.decisionTree.draftReview.questions[0].basis='';
 assert.equal(taskProposalComplete(altered),false);
});
test('baseline skill references alone cannot pass relevant competency coverage',()=>{
 const task={decisionTree:alignedTaskDecision({name:'Replace bearing unit'}),requiredSkills:['baseline'],technicalSkillCodes:[],specificMethodSkillCodes:['method']};
 assert.equal(taskRelevantSkillComplete(task),false);
 assert.equal(taskRelevantSkillComplete({...task,technicalSkillCodes:['bearing']}),true);
});
test('catalogue acceptance requires every source task and activity; successful synchronization is not completion',()=>{
 const totals={tasksReviewed:62728,activitiesReviewed:16906,tasksWithCompleteProposedPath:62728,tasksWithRelevantSkills:62728,activitiesWithRelevantSkills:16906,activitiesWithDuration:16906,tasksWithDuration:62728,activitiesWithAssetEnergy:16906,tasksEnergyAligned:62728};
 assert.equal(catalogueAcceptance(totals,true).accepted,true);
 assert.equal(catalogueAcceptance({...totals,tasksWithCompleteProposedPath:62727},true).accepted,false);
 assert.equal(catalogueAcceptance({...totals,tasksWithRelevantSkills:62727},true).accepted,false);
 assert.equal(catalogueAcceptance({...totals,activitiesWithRelevantSkills:16905},true).accepted,false);
 assert.equal(catalogueAcceptance(totals,false).accepted,false);
 // Duration unit/quantity, asset hazardous energy and energy-aligned SAF answers are acceptance criteria too.
 assert.equal(catalogueAcceptance({...totals,activitiesWithDuration:16905},true).accepted,false);
 assert.equal(catalogueAcceptance({...totals,tasksWithDuration:62727},true).accepted,false);
 assert.equal(catalogueAcceptance({...totals,activitiesWithAssetEnergy:16905},true).accepted,false);
 const gap=catalogueAcceptance({...totals,tasksEnergyAligned:62700},true);
 assert.equal(gap.accepted,false);assert.equal(gap.tasksNotEnergyAligned,28);
});
