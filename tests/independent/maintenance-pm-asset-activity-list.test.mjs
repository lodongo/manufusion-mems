import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('asset activity list uses permitted assembly references and includes local PM activities',()=>{
 const source=read('backend/preventiveMaintenance.ts');
 const block=source.slice(source.indexOf("if(b.action==='asset_defaults'"),source.indexOf('const visible=(await listDocs(schedules(ctx)))'));
 assert.match(block,/allowed\.has\(n\.id\)/);
 assert.match(block,/readCandidateActivityIndex\(refs\)/);
 assert.match(block,/site_catalogue_activities/);
 assert.match(block,/assembly_activities/);
 assert.match(block,/a\.type==='PM'/);
 assert.match(block,/skillsMaster/);
 assert.match(block,/!candidateIds\.has\(a\.id\)/);
 assert.doesNotMatch(block,/stagePmWeek\(|callPmWeek\(/);
});
test('programme preferences use scoped authorization, validated frequency and version checks',()=>{
 const source=read('backend/preventiveMaintenance.ts');
 const block=source.slice(source.indexOf("if(b.action==='asset_defaults'"),source.indexOf('const visible=(await listDocs(schedules(ctx)))'));
 assert.match(block,/permitted\(target,'MNT.admin'\)/);
 assert.match(block,/pmAuthorize\(ctx,'schedule',loc.path,true\)/);
 assert.match(block,/validateFrequency\(unit,count\)/);
 assert.match(block,/Number\(b.version\)!==version/);
 assert.match(block,/included:p\?\.included!==false/);
});
test('catalogue activity cards are not represented as active PM schedules',()=>{
 const source=read('src/org/MntPreventiveMaintenance.tsx');
 const block=source.slice(source.indexOf('function AssetPmDefaults'),source.indexOf('function Configuration'));
 assert.match(block,/Not scheduled/);
 assert.match(block,/SiteActivityEditor/);
 assert.match(block,/Required skills/);
 assert.match(block,/a\.hierarchy\.map/);
 assert.match(block,/localActivity:selected\.localActivity/);
 assert.doesNotMatch(block,/Delete|Trash2|operation:'activate'/);
});
test('existing schedules can use the scoped lifecycle rather than deletion',()=>{
 const source=read('src/org/MntPreventiveMaintenance.tsx');
 assert.match(source,/operation:'activate'\|'deactivate'/);
 assert.match(source,/Disable schedule/);
 assert.match(source,/Enable schedule/);
});
test('permanent test-mode cleanup rejects asset-backed definitions before dependency deletion',()=>{
 const source=read('backend/maintenancePmScheduleDeletion.ts');
 assert.match(source,/schedules\.some\(s=>isObj\(s\.data\.assetActivityReference\)\|\|s\.data\.catalogueBacked===true\)/);
 assert.ok(source.indexOf('Preconfigured asset PM schedules cannot be permanently deleted')<source.indexOf('const ids=new Set(schedules.map'));
});
