import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {parseV3Manifest,verifyV3Part,assetMaintenanceDefaults,V3_VERSION,V3_MANIFEST_SHA} from './assetCatalogueV3';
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
