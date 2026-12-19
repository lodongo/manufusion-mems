import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineeringSource} from './assetEngineeringLibrary';

test('batch 4 adds fully written assemblies and asset types with complete coverage',()=>{
 const p=engineeringSource();
 assert.deepEqual(p.errors,[]);
 const index=p.index as {assets:Array<{code:string;assemblies:Array<{assemblyCode:string}>}>};
 const authored=new Set(p.parts.filter(x=>/^AEL-/.test(x.code)).map(x=>x.code));
 for(const code of ['AEL-GLU-01','AEL-BWS-01','AEL-COD-01','AEL-FFS-01','AEL-FLM-01','AEL-CLR-01','AEL-TRL-01','AEL-LIN-01']){
  assert.ok(authored.has(code),code);
  const a=JSON.parse(p.parts.find(x=>x.code===code)!.json);
  assert.equal(a.status,'AUTHORED');assert.equal(a.statistics.coverage.complete,true,code+' covers all 19 subcategories');
  assert.ok(a.failureModes.length>=5&&a.activities.length>=12,code+' has FMEA and activities');
 }
 for(const code of ['AEL-AST-0185','AEL-AST-0186','AEL-AST-0187','AEL-AST-0188','AEL-AST-0189','AEL-AST-0190','AEL-AST-0191','AEL-AST-0192','AEL-AST-0193','AEL-AST-0194','AEL-AST-0195','AEL-AST-0196']){
  const a=index.assets.find(x=>x.code===code);assert.ok(a,code);
  assert.ok(a!.assemblies.every(x=>authored.has(x.assemblyCode)),code+' is built only from fully written assemblies');
 }
});

test('standard types are the accepted reference by default: no acceptance step or state remains',()=>{
 const admin=readFileSync(new URL('./libraryAdminRoutes.ts',import.meta.url),'utf8');
 const read=readFileSync(new URL('./libraryStandardTypes.ts',import.meta.url),'utf8');
 assert.doesNotMatch(admin,/standard-types\/set|standard_pending|standard_accepted|review_required/);
 assert.doesNotMatch(read,/reviewStatus|approvedCandidates/);
});
