import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {engineeringSource} from './assetEngineeringLibrary';
import {CANDIDATE_CODE,PART} from './assetEngineeringExtension';
import {isCandidateReference,isLibraryReference,libraryReference} from './assetEngineeringCatalogue';
import {classAssemblyMappings,classMaintenanceDefaults,classMaintenanceMode,classScopeBasis,wholeAssetMapping,type LibraryDictionary} from './libraryDictionary';
import {statutoryActivitiesForAssembly} from './assetPmMasterDefaults';

const p=engineeringSource();
const part=(code:string)=>JSON.parse(p.parts.find(x=>x.code===code)!.json);

test('the library holds every population: classes, mappings, standard assembly types, activities and tasks',()=>{
 assert.deepEqual(p.errors,[]);
 const s=p.statistics as Record<string,number>;
 assert.equal(s.classes,2066);assert.equal(s.classAssemblyMappings,21018);
 assert.equal(s.standardTypes,998);assert.equal(s.standardActivities,16906);assert.equal(s.standardTasks,62728);
 assert.ok(s.assemblies>=102&&s.riskProfiles===161&&s.hazardProfiles===29);
 const tax=part(PART.taxonomy);
 assert.equal(tax.groups.length,18);assert.equal(tax.categories.length,123);assert.equal(tax.subcategories.length,383);assert.equal(tax.attributes.length,879);
 assert.equal(p.classCategories.length,123);
 assert.ok(p.parts.every(x=>gzipSync(Buffer.from(x.json,'utf8'),{level:9}).toString('base64').length<=800_000),'each packed part fits one database document');
});

test('every standard assembly type covers all 19 maintenance subcategories by activities, statutory rule or a justified exclusion',()=>{
 for(const c of p.candidates){
  assert.ok(CANDIDATE_CODE.test(String(c.code)));
  const cov=(c.statistics as {coverage:{complete:boolean}}).coverage;
  assert.equal(cov.complete,true,String(c.code));
 }
 const one=part(PART.candidate('ASM-T-0001'));
 assert.equal(one.status,'STANDARD');
 assert.equal(one.statutoryActivitiesGenerated,statutoryActivitiesForAssembly(one).length>0);
 for(const a of one.activities)for(const t of a.tasks)assert.notEqual(t.executionAuthorized,true);
});

test('class assemblies map to standard assembly types and the asset defaults never authorize execution',()=>{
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

test('every class is accounted for: mapped assemblies, one whole-asset assembly type, or a recorded scope basis',()=>{
 const s=p.statistics as Record<string,number>;
 assert.equal(s.classesWithAssemblies+s.wholeAssetClasses+s.outsideEngineeringClasses+s.specialistPlanClasses,s.classes);
 assert.equal(s.unassignedClasses,0,'no class is unaccounted for');
 assert.equal(s.wholeAssetClasses,124);assert.equal(s.classesWithAssemblies,1837);assert.equal(s.outsideEngineeringClasses,100);assert.equal(s.specialistPlanClasses,5);
 const classes=p.classCategories.flatMap(c=>part(PART.classes(c))) as Array<Record<string,any>>;
 const candidates=new Set(p.candidates.map(c=>String(c.code)));
 const dict={classes:new Map(classes.map(c=>[c.code,c]))} as unknown as LibraryDictionary;
 const whole=classes.filter(c=>classMaintenanceMode(c)==='whole_asset');
 assert.equal(whole.length,124);
 for(const c of whole){
  const maps=classAssemblyMappings(dict,c.code);
  assert.equal(maps.length,1,c.code+' loads one whole-asset assembly');
  assert.ok(candidates.has(String(maps[0].assemblyCode)),c.code+' type exists');
  assert.equal(maps[0].code,c.code+'-WHOLE');assert.equal(maps[0].wholeAsset,true);
  assert.equal(classMaintenanceDefaults(dict,c.code).assemblyCount,1);
  // The whole-asset type has activities for the maintenance program.
  assert.ok(part(PART.candidate(String(maps[0].assemblyCode))).activities.length>0);
 }
 assert.equal(wholeAssetMapping(classes.find(c=>c.assemblies.length)!),null,'classes with assemblies keep their mappings');
 const scoped=classes.filter(c=>['outside_engineering','specialist_plan'].includes(classMaintenanceMode(c)));
 assert.equal(scoped.length,105);
 for(const c of scoped){
  assert.equal(classAssemblyMappings(dict,c.code).length,0);
  const b=classScopeBasis(c)!;assert.ok(b&&b.reason.length>=40&&b.managedBy.length>=10,c.code+' has a recorded basis');
 }
 assert.ok(classes.every(c=>classMaintenanceMode(c)!=='unassigned'));
 assert.equal(classScopeBasis(classes.find(c=>c.code==='IA-SFT-ENT-003'))!.basisCode,'SOFTWARE_IT_SERVICE');
 assert.equal(classScopeBasis(classes.find(c=>c.code==='AG-BIO-LIV-001'))!.basisCode,'BIOLOGICAL_HUSBANDRY');
 assert.equal(classMaintenanceMode(classes.find(c=>c.code==='XX-UNT-UNT-001')),'specialist_plan');
});

test('standard type references are library references that keep the class mapping',()=>{
 const ref=libraryReference('','ASM-T-0489','Primary sensing element',1,'uid','rel','2026-12-18T00:00:00Z',{classCode:'AC-CMS-CMS-001',mappingCode:'AC-CMS-CMS-001-ASM-001'});
 assert.equal(isLibraryReference(ref),true);assert.equal(isCandidateReference(ref),true);
 assert.equal(ref.mappingCode,'AC-CMS-CMS-001-ASM-001');assert.equal((ref as Record<string,unknown>).classCode,'AC-CMS-CMS-001');assert.equal(ref.executionAuthorized,false);
 assert.equal(isCandidateReference(libraryReference('AEL-AST-0001','AEL-PMP-01','Pump',1,'uid','rel','t')),false);
});

test('the library data carries no version history or transition markers',()=>{
 const tax=part(PART.taxonomy);
 assert.equal(tax.source,undefined);
 for(const k of ['supersedes','status','integrationRelease','enrichmentRelease','toolCatalogueReconciliation','maintenanceIntegrationRelease'])assert.equal(tax.header[k],undefined,k);
 assert.ok(p.parts.some(x=>x.code==='STANDARD-CATALOGUE')&&p.parts.some(x=>x.code==='REFERENCE-ACTIVITIES'));
 const text=p.parts.filter(x=>!/^AEL-/.test(x.code)).map(x=>x.json).join('\n');
 for(const re of [/\bV3\b/,/\bV4\b/,/CANDIDATE/,/ASSEMBLY_CANDIDATES/,/DRAFT_REVIEW/,/candidate-\d|-candidate\./i,/\bmerged\b/i,/V3 catalogue|earlier catalogue/i])assert.doesNotMatch(text,re,String(re));
 const ref=part(PART.preview);assert.ok(ref.activities.every((a:{code:string})=>/^REF-ACT-\d{5}$/.test(a.code)));
});

test('published class slots have consistent parents, sequence, count and technical family',()=>{
 const types=new Map(p.candidates.map(t=>[String(t.code),t.family]));
 const classes=p.classCategories.flatMap(c=>part(PART.classes(c)));
 const attrs=new Map(part(PART.taxonomy).attributes.map((a:Record<string,string>)=>[a.code,a.name]));
 for(const c of classes){
  assert.equal(c.maintenanceScope.assemblyCount,c.assemblies.length,c.code);
  assert.equal(c.attributeCount,c.attributes.length,c.code);
  assert.equal(c.requiredAttributeCount,c.requiredAttributes.length,c.code);
  assert.deepEqual(c.setupGuidance.mandatory,c.requiredAttributes.map((k:string)=>attrs.get(k)),c.code);
  const mapped=new Set<string>();
  for(const [i,m] of c.assemblies.entries()){
   assert.ok(m.code.startsWith(c.code+'-ASM-'),m.code);
   assert.equal(m.sequence,i+1,m.code);
   assert.ok(!mapped.has(m.assemblyCode),m.code);
   mapped.add(m.assemblyCode);
   assert.equal(m.technicalFamilyCode,types.get(m.assemblyCode),m.code);
   assert.notEqual(m.executionAuthorized,true,m.code);
  }
 }
});

test('equipment defaults use the reviewed function, including the new-equipment route before any site override',()=>{
 const classes=p.classCategories.flatMap(c=>part(PART.classes(c)));
 const dict={classes:new Map(classes.map(c=>[c.code,c]))} as unknown as LibraryDictionary;
 const codeOf=(n:number)=>'ASM-T-'+String(n).padStart(4,'0');
 const checks:[string,number[],number[],RegExp][]=[
  ['PM-BEV-RCV-003',[380,205,374,274],[126,127,128,129,135],/gripper/i],
  ['PM-BEV-RCV-004',[533,534,717,541],[126,127,128,129,205],/stack support/i],
  ['PM-BEV-RCV-006',[702,706,707,303],[126,127,128,129,533],/reject/i],
  ['PM-BEV-RCV-009',[142,143,135,263,168],[126,127,128,129,533],/rotary/i],
  ['PM-BEV-RCV-010',[131,120,123,124,211],[455,458,460,462,463,466],/label removal/i],
  ['PM-BEV-RCV-011',[67,120,130,136],[126,127,128,135],/recovered caustic/i],
  ['EL-GEN-DSL-005',[422,620,621,622,626],[411,412,413,414,417],/synchronising/i],
  ['ME-PWT-GBX-004',[598,597,599,118,203],[289,290,293],/girth gear ring and pinion/i],
  ['TR-CNP-CMP-002',[110,299,708,308,874,350],[128,289],/screed plate/i],
  ['PM-PKG-LIN-004',[154,777,681,678],[298,299,300,302],/neck support rails/i],
  ['MH-CNV-UNT-013',[777,681,684],[154,298,299,300,302],/air plenum/i],
  ['MH-CNV-BLK-005',[11,120,714,777],[298,299,300,302],/pneumatic transport/i],
  ['PM-PKG-LIN-005',[299,464,84,777],[154],/suction plenum/i],
  ['IT-DCI-INF-004',[841,75,476,662],[835,836,837],/rack power/i],
  ['PM-MTL-FND-003',[35,37,76,409,369],[290,294],/electrode/i],
  ['PM-BEV-FIL-020',[215,224,636,639,640],[216],/servo/i],
  ['PM-BEV-FIL-021',[215,114,122,312],[216,224,640],/tuck-under/i],
 ];
 for(const k of ['PM-BEV-MIX-004','PM-FOD-SUG-006','PM-DRY-PWD-001'])
  checks.push([k,[103,120,332,666,868],[93,94,95,96,289,290],/vapour separation/i]);
 for(const [k,need,omit,label] of checks){
  const defaults=classMaintenanceDefaults(dict,k);
  assert.equal(defaults.engineeringAssetCode,'',k+' must not inherit an unrelated authored type');
  assert.equal(defaults.maintenanceMode,'assemblies',k);
  assert.equal(defaults.executionAuthorized,false);
  const rows=classAssemblyMappings(dict,k),ids=new Set(rows.map(r=>r.assemblyCode));
  for(const id of need)assert.ok(ids.has(codeOf(id)),k+' requires '+id);
  for(const id of omit)assert.ok(!ids.has(codeOf(id)),k+' excludes '+id);
  assert.match(rows.map(m=>String(m.name)).join(' | '),label,k);
  assert.ok(rows.every(m=>m.required===false&&m.quantity===null),k);
 }
 const engine='TR-AVN-ACF-005';
 assert.equal(classMaintenanceDefaults(dict,engine).maintenanceMode,'specialist_plan');
 assert.equal(classMaintenanceDefaults(dict,engine).engineeringAssetCode,'');
 assert.equal(classScopeBasis(dict.classes.get(engine))?.basisCode,'AIRCRAFT_ENGINE');
 assert.deepEqual(classAssemblyMappings(dict,engine),[]);
 for(const [code,forbidden] of [['TR-AVN-ACF-005',/aircraft registration|take-off|airworthiness|flight hours/i],
  ['EL-GEN-DSL-005',/fuel|rated electrical output|rating basis/i],['ME-PWT-GBX-004',/gearbox type/i],
  ['MH-CNV-UNT-013',/belt|chain/i],['MH-CNV-BLK-005',/belt|chain/i],['PM-BEV-RCV-010',/soak tank|washer type/i]] as const){
  const c=classes.find(row=>row.code===code);
  assert.doesNotMatch(c.setupGuidance.mandatory.join(' | '),forbidden,code);
  assert.deepEqual(c.identitySpecification.classSpecificationAttributes,c.requiredAttributes,code);
 }
 // Control examples keep the original technology. Existing linked equipment uses its saved reference.
 assert.equal(classMaintenanceDefaults(dict,'PM-BEV-RCV-001').engineeringAssetCode,'AEL-AST-0188');
 assert.equal(classMaintenanceDefaults(dict,'PM-PKG-LIN-001').engineeringAssetCode,'AEL-AST-0043');
 assert.equal(classMaintenanceDefaults(dict,'PM-BEV-FIL-011').engineeringAssetCode,'AEL-AST-0071');
 assert.ok(classAssemblyMappings(dict,'TR-AVN-ACF-001').some(m=>m.assemblyCode===codeOf(815)));
});
