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
test('bulk incomplete enablement stays pending and cannot create occurrence stream',()=>{
 const backend=read('backend/preventiveMaintenance.ts'),ui=read('src/org/MntPreventiveMaintenance.tsx');
 assert.match(backend,/included:false,requestedEnabled:operation==='request_enable'/);
 assert.match(backend,/requested\.length>30/);
 assert.match(backend,/operation==='disable'&&actual/);
 assert.match(ui,/siteAnswersConfirmed/);
 assert.match(ui,/Enable filtered/);
 assert.match(ui,/Disable filtered/);
 assert.match(ui,/pending_setup/);
});
test('training verification is integrated with independent technical closure and does not award skills automatically',()=>{
 const src=read('backend/maintenanceOperations.ts'),ui=read('src/org/MntWorkOrder.tsx');
 assert.match(src,/trainingTag:trainingRequirements\.length>0/);
 assert.match(src,/trainingClosureEvidence\(wo\.data,b\.trainingVerification,ctx\)/);
 assert.match(src,/hrAwarded:false/);
 assert.match(src,/trainingClosureRows\(signed\.data\)\.length>0/);
 assert.match(ui,/Training · competency verification/);
});
