import test from 'node:test';
import assert from 'node:assert/strict';
import {failureSources,validateDiagnosticSelection,validateFailureCatalogues} from './assetFailureMaster';
test('approved failure masters retain unique codes and reciprocal mappings and safe evidence choices',()=>{
 const {fc,fm,statistics}=failureSources();
 assert.equal(statistics.indications,164);assert.equal(statistics.modes,462);assert.equal(statistics.assignments,1690);
 assert.equal(statistics.sensory,193);assert.equal(statistics.basicTools,252);
 const items=fc.categories.flatMap((c:any)=>c.subcategories.flatMap((s:any)=>s.items));
 const taste=items.flatMap((i:any)=>i.diagnosticMethods.filter((m:any)=>m.sense==='taste'));
 assert.ok(taste.length&&taste.every((m:any)=>m.restrictedTo==='approved safe food sensory quality'));
 assert.throws(()=>validateFailureCatalogues(fc,{...fm,categories:[]}));
});
test('diagnostic selection requires valid mapped evidence and distinguishes pending from confirmation',()=>{
 const {fc,fm}=failureSources(),master={id:'test',fc,fm},i=fc.categories[0].subcategories[0].items[0],modeCode=i.suggestedFailureModeCodes[0];
 const input={releaseId:'test',indications:[{code:i.code,evidence:[{code:i.diagnosticMethods[0].code,result:'Observed reading at specified point'}]}],modeCode,status:'suspected'};
 assert.equal(validateDiagnosticSelection(master,input).nature.code,modeCode);
 assert.throws(()=>validateDiagnosticSelection(master,{...input,releaseId:'stale'}));
 assert.throws(()=>validateDiagnosticSelection(master,{...input,indications:[{code:i.code,evidence:[{code:'FD-NOT-ESTABLISHED',result:'Pending test'}]}],status:'confirmed'}));
 assert.throws(()=>validateDiagnosticSelection(master,{...input,indications:[{code:i.code,evidence:[{code:'FD-OTHER',result:''}]}]}));
});

test('runtime source only permits the published DB master; automatic deployment verifies both catalogues',async()=>{
 const {readFileSync}=await import('node:fs');
 const api=readFileSync(new URL('./assetFailureMaster.ts',import.meta.url),'utf8'),server=readFileSync(new URL('./platform/server.ts',import.meta.url),'utf8'),deploy=readFileSync(new URL('../.github/workflows/deploy-development.yml',import.meta.url),'utf8');
 const runtime=api.slice(api.indexOf('export async function getPublishedFailureMaster'),api.indexOf('const clean='));
 assert.doesNotMatch(runtime,/failureSources\(|readFileSync\(/);assert.match(runtime,/listDocs\(/);assert.match(runtime,/checksum\(lib\)/);assert.match(server,/await ensureAssetFailureMaster\(\)/);assert.match(deploy,/failureDiagnostics\?\.verified!==true/);
});
