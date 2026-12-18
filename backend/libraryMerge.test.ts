import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {engineeringSource} from './assetEngineeringLibrary';
import {CANDIDATE_CODE,PART} from './assetEngineeringExtension';
import {isCandidateReference,isLibraryReference,libraryReference} from './assetEngineeringCatalogue';
import {assemblyPlan,MATCH_THRESHOLD} from './libraryMigration';
import {classAssemblyMappings,classMaintenanceDefaults,type LibraryDictionary} from './libraryDictionary';
import {statutoryActivitiesForAssembly} from './assetPmMasterDefaults';

const p=engineeringSource();
const part=(code:string)=>JSON.parse(p.parts.find(x=>x.code===code)!.json);

test('the merged library keeps every V3 population: classes, mappings, candidate assemblies, activities and tasks',()=>{
 assert.deepEqual(p.errors,[]);
 const s=p.statistics as Record<string,number>;
 assert.equal(s.classes,2066);assert.equal(s.classAssemblyMappings,21008);
 assert.equal(s.candidates,998);assert.equal(s.candidateActivities,16906);assert.equal(s.candidateTasks,62728);
 assert.ok(s.assemblies>=102&&s.riskProfiles===161&&s.hazardProfiles===29);
 const tax=part(PART.taxonomy);
 assert.equal(tax.groups.length,18);assert.equal(tax.categories.length,123);assert.equal(tax.subcategories.length,383);assert.equal(tax.attributes.length,879);
 assert.equal(p.classCategories.length,123);
 assert.ok(p.parts.every(x=>gzipSync(Buffer.from(x.json,'utf8'),{level:9}).toString('base64').length<=800_000),'each packed part fits one database document');
});

test('every candidate assembly covers all 19 maintenance subcategories by activities, statutory rule or a justified exclusion',()=>{
 for(const c of p.candidates){
  assert.ok(CANDIDATE_CODE.test(String(c.code)));
  const cov=(c.statistics as {coverage:{complete:boolean}}).coverage;
  assert.equal(cov.complete,true,String(c.code));
 }
 const one=part(PART.candidate('ASM-T-0001'));
 assert.equal(one.status,'CANDIDATE');
 assert.equal(one.statutoryActivitiesGenerated,statutoryActivitiesForAssembly(one).length>0);
 for(const a of one.activities)for(const t of a.tasks)assert.notEqual(t.executionAuthorized,true);
});

test('class assemblies map to candidate assembly types and the asset defaults never authorize execution',()=>{
 const classes=p.classCategories.flatMap(c=>part(PART.classes(c))) as Array<Record<string,any>>;
 const byCode=new Map(classes.map(c=>[c.code,c]));
 const dict={vid:'r',version:'v',releaseId:'r',header:{},attributes:new Map(),domains:[],profiles:new Map(),groups:[],categories:[],subcategories:[],classes:byCode} as unknown as LibraryDictionary;
 const code='PM-BEV-FIL-003';
 const maps=classAssemblyMappings(dict,code);
 assert.ok(maps.length>0);
 assert.ok(maps.every(m=>CANDIDATE_CODE.test(String(m.assemblyCode))&&m.assemblyTypeCode===m.assemblyCode&&m.classCode===code));
 assert.deepEqual(maps.map(m=>Number(m.sequence)),[...maps.map(m=>Number(m.sequence))].sort((a,b)=>a-b));
 const d=classMaintenanceDefaults(dict,code);
 assert.equal(d.source,'ael');assert.equal(d.executionAuthorized,false);assert.equal(d.reviewRequired,true);
 assert.deepEqual(classMaintenanceDefaults(dict,'XX-XXX-XXX-999'),{});
});

test('candidate references are library references that keep the class mapping',()=>{
 const ref=libraryReference('','ASM-T-0489','Primary sensing element',1,'uid','rel','2026-12-18T00:00:00Z',{classCode:'AC-CMS-CMS-001',mappingCode:'AC-CMS-CMS-001-ASM-001'});
 assert.equal(isLibraryReference(ref),true);assert.equal(isCandidateReference(ref),true);
 assert.equal(ref.mappingCode,'AC-CMS-CMS-001-ASM-001');assert.equal((ref as Record<string,unknown>).classCode,'AC-CMS-CMS-001');assert.equal(ref.executionAuthorized,false);
 assert.equal(isCandidateReference(libraryReference('AEL-AST-0001','AEL-PMP-01','Pump',1,'uid','rel','t')),false);
});

test('migration relinks V3 assemblies exactly, matches unlinked ones at 50 or above and leaves weaker ones unlinked',()=>{
 assert.equal(MATCH_THRESHOLD,50);
 const candidates=new Set(['ASM-T-0001','ASM-T-0489']);
 const library=[{code:'AEL-PMP-01',name:'Centrifugal pump'},{code:'AEL-MOT-01',name:'Electric motor'},{code:'ASM-T-0001',name:'Drive train'}];
 assert.deepEqual(assemblyPlan(libraryReference('','ASM-T-0001','x',1,'u','r','t'),'Drive',candidates,library,new Set()),{action:'keep'});
 const v3={version:'3.0.0-candidate.1',manifestSha256:'e993',classCode:'AC-CMS-CMS-001',mappingCode:'AC-CMS-CMS-001-ASM-001',assemblyTypeCode:'ASM-T-0489'};
 assert.deepEqual(assemblyPlan(v3,'Sensor',candidates,library,new Set()),{action:'relink',assemblyCode:'ASM-T-0489',classCode:'AC-CMS-CMS-001',mappingCode:'AC-CMS-CMS-001-ASM-001'});
 const matched=assemblyPlan(null,'Centrifugal pump',candidates,library,new Set());
 assert.equal(matched.action,'match');assert.ok('score' in matched&&matched.score>=50);
 assert.equal(assemblyPlan(null,'Qwerty zzz',candidates,library,new Set()).action,'unlinked');
 // A V3 link to an unknown type falls back to matching by name.
 assert.equal(assemblyPlan({...v3,assemblyTypeCode:'ASM-T-9999'},'Electric motor',candidates,library,new Set()).action,'match');
});
