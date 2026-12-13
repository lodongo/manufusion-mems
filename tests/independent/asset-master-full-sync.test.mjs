import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('V3 synchronization covers every catalogue population and verifies source and output checksums',()=>{
 const s=read('backend/assetCatalogueV3.ts');
 assert.match(s,/new Set\(\['assetClasses','assemblyTypes','assetClassAssemblies','maintenanceActivities','riskScenarioProfiles'\]\)/);
 for(const field of ['assetClassesReviewed','assemblyTypesReviewed','assetAssemblyMappingsReviewed','activitiesReviewed','riskProfilesReviewed'])assert.match(s,new RegExp('totals\\.'+field+'===COUNTS\\.'));
 assert.match(s,/verifyV3Part\(p,str\(source\?\.data\.json\)\)/);
 assert.match(s,/hash\(str\(data\.json\)\)!==data\.sha256/);
 assert.match(s,/verifiedProjection\(data\)/);
 assert.match(s,/contentSha256:hash\(rawJson\)/);
 assert.match(s,/process\.env\.MEMS_DEPLOY_SHA/);
 assert.match(s,/enrichAssetActivity\(row,/);
});
test('development deploy verification requires database master readback for the exact commit',()=>{
 const server=read('backend/platform/server.ts'),workflow=read('.github/workflows/deploy-development.yml');
 assert.match(server,/syncControlledSafetyMetadata\(true\)\.then\(async s=>/);
 assert.match(server,/await syncAllAssetMetadata\(\)/);
 assert.match(workflow,/masterSync=1/);
 assert.match(workflow,/m\?\.asset\?\.verified!==true/);
 assert.match(workflow,/endsWith\("-"\+process\.env\.GITHUB_SHA\)/);
});

test('development sync resumes failed transient seeds without bypassing verification',()=>{
 const s=read('backend/assetCatalogueV3.ts'),w=read('.github/workflows/deploy-development.yml');
 assert.match(s,/Promise.allSettled\(batch.map\(retryAssetPart\)\)/);
 assert.match(s,/attempt>=2\|\|!retryableSync\(e\)/);
 assert.match(s,/Date.now\(\)-lastAlignmentAttempt>=15000/);
 assert.match(s,/d.retryable===true/);
 assert.match(s,/void syncAllAssetMetadata\(\).catch/);
 assert.match(s,/failureKind:assetSyncFailureKind\(e\),failureStage:stage,failedPart/);
 assert.match(w,/m\?\.failureDiagnostics\?\.verified!==true/);
 assert.match(w,/m\?\.asset\?\.verified!==true/);
});
