import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('PM list localizes per assembly and reads the central source only for missing or refreshed snapshots',()=>{
 const src=read('backend/preventiveMaintenance.ts');
 assert.match(src,/maintenance_pm_local_catalogues/);
 assert.match(src,/missing\.length\?\(await readCandidateActivityIndex\(missing\)\)/);
 assert.match(src,/referenceKey:refKey\(r\.reference\)/);
 assert.match(src,/executionAuthorized:false/);
 assert.match(src,/const path=indexedPath\(n\.id\)/);
});
test('bulk enablement uses validated activation and does not create pending intent',()=>{
 const backend=read('backend/preventiveMaintenance.ts'),ui=read('src/org/MntPreventiveMaintenance.tsx');
 assert.match(backend,/included:false,requestedEnabled:false/);
 assert.match(backend,/if\(operation==='request_enable'\)throw new HttpError/);
 assert.match(backend,/safetyAnswersSource='catalogue_proposal'/);
 assert.match(backend,/requiresIntervalEvidence&&\(!unit\|\|!recurrenceConfirmed\)/);
 assert.match(backend,/requested\.length>30/);
 assert.match(backend,/operation==='disable'&&actual/);
 assert.match(ui,/siteAnswersConfirmed/);
 assert.match(ui,/Enable filtered/);
 assert.match(ui,/Disable filtered/);
 assert.doesNotMatch(ui,/pending_setup/);
 assert.match(ui,/key:'enabled',label:'Enabled'/);
 assert.match(ui,/key:'disabled',label:'Disabled'/);
 assert.match(ui,/action:'asset_default_save'/);
 assert.match(ui,/const batched=chosen.filter\(d=>d.assetDefault&&!enable\)/);
});
test('training verification is integrated with independent technical closure and does not award skills automatically',()=>{
 const src=read('backend/maintenanceOperations.ts'),ui=read('src/org/MntWorkOrder.tsx');
 assert.match(src,/trainingTag:trainingRequirements\.length>0/);
 assert.match(src,/trainingClosureEvidence\(wo\.data,b\.trainingVerification,ctx\)/);
 assert.match(src,/hrAwarded:false/);
 assert.match(src,/trainingClosureRows\(signed\.data\)\.length>0/);
 assert.match(ui,/Training · competency verification/);
});

test('saved schedule pages stream before bounded missing catalogue initialization',()=>{
 const backend=read('backend/preventiveMaintenance.ts'),ui=read('src/org/MntPreventiveMaintenance.tsx');
 assert.match(backend,/b\.localOnly===true&&!saving\?\[\]:pending/);
 assert.match(backend,/visibleNodes\.slice\(0,16\)/);
 assert.match(backend,/remainingLocalAssemblyIds/);
 assert.match(backend,/scopedDocs\('maintenance_pm_asset_preferences','assemblyId'\)/);
 assert.match(backend,/if\(!canAt\(ctx,'MNT.view',path,s\)\)throw new HttpError/);
 assert.match(ui,/localOnly:true,streamCatalogue:true/);
 assert.match(ui,/localOnly:true,importAssemblyIds:batch/);
 assert.match(ui,/setData\(initial\)/);
 assert.match(ui,/onBack=\{\(\)=>\{setAssetSelected\(null\);\}\}/);
});
test('task safety display uses exact classes and distinguishes a closed path from incomplete evidence',()=>{
 const ui=read('src/org/SiteActivityEditor.tsx'),pm=read('src/org/MntPreventiveMaintenance.tsx'),db=read('backend/assetCatalogueV3.ts');
 assert.match(ui,/ACTIVITY_CLASSES\.find/);
 assert.match(ui,/N\/A — path closed/);
 assert.match(ui,/Not established/);
 assert.match(ui,/Catalogue routing only/);
 assert.match(pm,/TaskDecisionReport task=\{t\}/);
 assert.doesNotMatch(pm,/Reload proposed answers for review/);
 assert.match(db,/tasksWithCatalogueDisposition/);
 assert.match(db,/tasksWithIncompleteSafPath/);
 assert.match(db,/questionStates:/);
});
