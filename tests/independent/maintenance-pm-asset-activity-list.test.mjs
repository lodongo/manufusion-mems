import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('asset activity list uses permitted assembly references and does not create a PM schedule',()=>{
 const source=read('backend/preventiveMaintenance.ts');
 const block=source.slice(source.indexOf("if(b.action==='asset_defaults')"),source.indexOf('const visible=(await listDocs(schedules(ctx)))'));
 assert.match(block,/allowed\.has\(n\.id\)/);
 assert.match(block,/readCandidateActivityIndex\(refs\)/);
 assert.match(block,/site_catalogue_activities/);
 assert.match(block,/skillsMaster/);
 assert.doesNotMatch(block,/writeDoc\(|commitChecked\(|stagePmWeek\(|callPmWeek\(/);
});
test('catalogue activity cards are not represented as active PM schedules',()=>{
 const source=read('src/org/MntPreventiveMaintenance.tsx');
 const block=source.slice(source.indexOf('function AssetPmDefaults'),source.indexOf('function Configuration'));
 assert.match(block,/Not scheduled/);
 assert.match(block,/SiteActivityEditor/);
 assert.match(block,/Required skills/);
 assert.match(block,/a\.hierarchy\.map/);
 assert.doesNotMatch(block,/Delete|Trash2|operation:'activate'/);
});
test('existing schedules can use the scoped lifecycle rather than deletion',()=>{
 const source=read('src/org/MntPreventiveMaintenance.tsx');
 assert.match(source,/operation:'activate'\|'deactivate'/);
 assert.match(source,/Disable schedule/);
 assert.match(source,/Enable schedule/);
});
