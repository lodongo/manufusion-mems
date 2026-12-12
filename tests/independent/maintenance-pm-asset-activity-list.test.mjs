import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const route=read('backend/preventiveMaintenance.ts'),ui=read('src/org/MntPreventiveMaintenance.tsx');
const block=route.slice(route.indexOf("if(b.action==='asset_defaults'"),route.indexOf('const visible=(await listDocs(schedules(ctx)))'));
test('asset PM list reads permitted assembly references and local PM activities without creating orders',()=>{
 assert.match(block,/allowed\.has\(n\.id\)/);
 assert.match(block,/missing\.length\?\(await readCandidateActivityIndex\(missing\)\)/);
 assert.match(block,/refs\.filter\(r=>!missingIds\.has\(r\.assemblyId\)\)/);
 assert.match(block,/maintenance_pm_local_catalogues/);
 assert.match(block,/site_catalogue_activities/);
 assert.match(block,/assembly_activities/);
 assert.match(block,/a\.type==='PM'/);
 assert.match(block,/skillsMaster/);
 assert.match(block,/!candidateIds\.has\(a\.id\)/);
 assert.doesNotMatch(block,/stagePmWeek\(|callPmWeek\(/);
});
test('automatic adoption is disabled; explicit enablement materializes only one stable operational definition',()=>{
 assert.match(block,/included:p\?\.included===true&&!!stored/);
 assert.match(block,/if\(b\.included===true\|\|existing\)/);
 assert.match(block,/createHash\('sha256'\)\.update\('asset-pm:'\+source\.id\)\.digest\('hex'\)\.slice\(0,32\)/);
 assert.match(block,/permitted\(target,'MNT.admin'\)/);
 assert.match(block,/pmAuthorize\(ctx,'schedule',loc\.path,true\)/);
 assert.match(block,/pmAuthorize\(ctx,'lifecycle',loc\.path,true\)/);
 assert.match(block,/validateFrequency\(selectedUnit,selectedCount\)/);
 assert.match(block,/Number\(b\.version\)!==version/);
 assert.match(block,/precondition:existing\?\{updateTime:existing\.updateTime\}:\{exists:false\}/);
 assert.match(block,/appendDefinitionHistory\(prev\)/);
});
test('unified list includes disabled asset defaults without duplicating stored schedules',()=>{
 assert.match(ui,/status:'inactive',taskCode:''/);
 assert.match(ui,/data\.drafts\.filter\(d=>!assetIds\.has\(d\.id\)\)/);
 assert.match(ui,/const baseRows=allRows\.filter/);
 assert.match(ui,/SiteActivityEditor/);
 assert.match(ui,/Required skills/);
 assert.match(ui,/a\.hierarchy\.map/);
 assert.match(ui,/localActivity:a\.localActivity/);
 assert.match(ui,/Enable schedule/);
 assert.match(ui,/Disable schedule/);
});
test('asset snapshots remain site and assembly specific and cannot bypass equipment safety review',()=>{
 const task=read('backend/maintenanceTaskCatalogue.ts'),call=read('backend/preventiveMaintenanceCall.ts'),safety=read('backend/maintenanceOperations.ts'),register=read('backend/safEquipment.ts');
 assert.match(task,/t\.data\.siteId!==siteId/);
 assert.match(call,/task\.equipmentId!==p\.equipmentId\|\|task\.assemblyId!==p\.nodeId/);
 assert.match(call,/assetTaskRisks:arr\(task\.assetTaskRisks\)/);
 assert.match(safety,/release!=='asset-pm-v1'&&!allChoices\.length/);
 assert.match(register,/t\.equipmentId!==id/);
 assert.match(block,/executionAuthorized:false/);
});
test('permanent test-mode cleanup rejects protected definitions before dependency deletion',()=>{
 const source=read('backend/maintenancePmScheduleDeletion.ts');
 assert.match(source,/schedules\.some\(s=>isObj\(s\.data\.assetActivityReference\)\|\|s\.data\.catalogueBacked===true\)/);
 assert.ok(source.indexOf('Preconfigured asset PM schedules cannot be permanently deleted')<source.indexOf('const ids=new Set(schedules.map'));
});

test('site activity identity preserves dotted catalogue IDs and rejects path separators',()=>{
 const site=read('backend/siteCatalogueActivity.ts');
 const match=site.match(/validCatalogueActivityIdentity=\(v:string\)=>([^;]+);/);
 assert.ok(match);
 const valid=new Function('v','return '+match[1]);
 for(const id of ['ACT-MT02.03-0001','A.B','A-001','a'.repeat(128)])assert.equal(valid(id),true,id);
 for(const id of ['','..','.','a/b','a~b','a|b','a'.repeat(129)])assert.equal(valid(id),false,id);
 assert.match(site,/!validCatalogueActivityIdentity\(assemblyId\)\|\|!validCatalogueActivityIdentity\(activityCode\)/);
 assert.match(block,/validCatalogueActivityIdentity\(activityCode\)/);
 assert.match(block,/d\.data\.sourceVersion!==ASSET_PM_SCHEMA_VERSION/);
});
