import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {engineeringSource,readEngineeringAssemblies} from '../../backend/assetEngineeringLibrary.ts';
import {loadMasters,normalizeAssembly,normalizeIndex,applyMitigations,assignCodes,fmeaRpn,Issues,AEL_METADATA_KEY,AEL_SCHEMA_VERSION} from '../../backend/assetEngineeringModel.ts';
import {ENGINEERING_LIBRARY_SCHEMA} from '../../backend/assetEngineeringSchema.ts';
import {MAINTENANCE_PROGRAM_V2} from '../../src/shared/maintenanceProgramClassification.ts';

const read=(p)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const fmItems=JSON.parse(read('backend/assetFailureData/failure-modes.json')).categories.flatMap(c=>c.subcategories.flatMap(s=>s.items));
const masters=loadMasters(fmItems);
const source=engineeringSource();
const SUBS=MAINTENANCE_PROGRAM_V2.flatMap(g=>g.subcategories.map(s=>s.code));
const all=readEngineeringAssemblies(new URL('../../backend/assetEngineeringData/',import.meta.url));
const asm=(code)=>all.find(a=>a.code===code);
const authored=all.filter(a=>a.status==='AUTHORED');
const CORE=['AEL-MOT-01','AEL-PMP-01','AEL-GBX-01','AEL-CPL-01','AEL-BLT-01','AEL-CNV-01','AEL-CMP-01','AEL-FAN-01','AEL-VFD-01','AEL-MCC-01','AEL-TRF-01','AEL-BLR-01','AEL-PSV-01','AEL-CVL-01','AEL-PLC-01','AEL-INS-01','AEL-SFG-01','AEL-HPU-01','AEL-CRN-01'];

test('the GitHub source validates against every controlled master with no errors',()=>{
 assert.deepEqual(source.errors,[],source.errors.slice(0,10).join('\n'));
 assert.ok(source.statistics.authored>=19,'cross-sector core batch authored');
 assert.ok(source.statistics.activities>=390&&source.statistics.tasks>=420&&source.statistics.risks>=790);
 assert.equal(source.statistics.intolerableResidual,0);
 assert.ok(source.statistics.sectors>=20&&source.statistics.assets>=70,'assets across sectors');
});

test('every core assembly covers all 19 subcategories; every authored assembly is FMEA-traceable',()=>{
 for(const c of CORE)for(const s of SUBS)assert.ok(asm(c).activities.some(x=>x.subcategoryCode===s),c+' has no activity in '+s);
 for(const a of authored){
  assert.ok(a.failureModes.length>=4,a.code+' FMEA rows');
  for(const f of a.failureModes)assert.ok(f.recommendedActions.length,a.code+' '+f.code+' failure mode has an activity');
  for(const f of a.failureModes){assert.equal(f.rpn,f.severity*f.occurrence*f.detection);assert.ok(f.failureMasterCode,a.code+' '+f.code+' linked to the failure mode master');}
  for(const act of a.activities){assert.ok(act.addressesFailureModes.length,act.code+' addresses a failure mode');assert.ok(act.tasks.length,act.code+' has tasks');}
  for(const f of a.failureModes.filter(f=>f.criticality!=='Low'))assert.ok(f.recommendedActions.length,a.code+' '+f.code+' critical failure mode has an activity');
 }
});

test('every task has a complete SAF decision-tree verdict, permits from its class and energy sources',()=>{
 for(const a of authored)for(const act of a.activities)for(const t of act.tasks){
  assert.ok(t.decision.verdict.complete&&/^AC\d\d$/.test(t.decision.verdict.code),t.code+' verdict');
  assert.ok(t.decision.path.length>=3,t.code+' decision path recorded');
  const required=masters.classes.get(t.decision.verdict.code).requiredPermits;
  for(const p of required)assert.ok(t.decision.permits.includes(p),t.code+' carries the class permit '+p);
  if(t.machineState==='STOPPED_ISOLATED'){assert.ok(t.decision.verdict.code==='AC03'||(t.decision.verdict.exception&&['AC05','AC06'].includes(t.decision.verdict.code)),t.code+' isolated work is Full LOTO unless energy is deliberately kept live for testing');assert.ok(t.energySourceCodes.length,t.code+' lists the energy to isolate');}
  if(t.decision.verdict.code!=='AC01')assert.ok(t.risks.length,t.code+' risk-bearing task has a risk assessment');
  else assert.equal(t.risks.length,0,t.code+' no-risk task carries no assessed hazard');
  assert.ok(t.steps.length>=3&&t.steps.every(s=>s.instruction.length>=6));
 }
});

test('every hazard risk uses SAF hazard, injury and control codes, mitigations in hierarchy order, residual after closure',()=>{
 const order=['HC01','HC02','HC03','HC04','HC05'];
 for(const a of authored)for(const act of a.activities)for(const t of act.tasks)for(const r of t.risks){
  assert.ok(masters.hazards.has(r.hazardCode)&&r.injuryCodes.every(c=>masters.injuries.has(c)));
  if(r.energySourceCode)assert.ok(t.energySourceCodes.includes(r.energySourceCode),r.code+' energy belongs to the task');
  const hcs=r.mitigations.map(m=>m.hierarchyCode);
  assert.deepEqual(hcs,[...hcs].sort((x,y)=>order.indexOf(x)-order.indexOf(y)),r.code+' hierarchy order');
  for(const m of r.mitigations)assert.equal(masters.mitigations.get(m.controlCode).hierarchyCode,m.hierarchyCode);
  assert.ok(r.residual.score<=r.initial.score,r.code+' residual not above initial');
  assert.equal(r.residual.score,r.mitigations.at(-1).scoreAfterClosure);
  assert.equal(r.residual.basis,'ALL_MITIGATIONS_CLOSED');
  assert.equal(r.initial.score,r.initial.P*r.initial.S*r.initial.E*r.initial.A);
 }
});

test('derived values are recomputed and cannot be forged in GitHub, upload or Admin edits',()=>{
 const a=structuredClone(asm('AEL-PMP-01'));
 const t=a.activities[0].tasks[1],r=t.risks[0];
 r.residual={P:1,S:1,E:1,A:1,score:1,band:'Low'};r.initial.score=999;t.decision.verdict={code:'AC01',reason:'forged'};a.failureModes[0].rpn=1;a.failureModes[0].criticality='Low';
 const {assembly,errors}=normalizeAssembly(masters,a);
 assert.deepEqual(errors,[]);
 const n=assembly.activities[0].tasks[1];
 assert.equal(n.decision.verdict.code,'AC03');
 assert.equal(n.risks[0].initial.score,n.risks[0].initial.P*n.risks[0].initial.S*n.risks[0].initial.E*n.risks[0].initial.A);
 assert.notEqual(n.risks[0].residual.score,1);
 assert.equal(assembly.failureModes[0].rpn,7*6*3);
});

test('invalid references, incomplete decision trees and missing FMEA links are rejected',()=>{
 const a=structuredClone(asm('AEL-MOT-01'));
 a.activities[1].tasks[0].risks[0].hazardCode='SAF_01_99_999';
 a.activities[1].tasks[0].risks[0].mitigations[0].controlCode='CTL-NOPE-HC01-01';
 a.activities[2].tasks[0].decision.answers={routine:'no'};
 a.activities[3].addressesFailureModes=['AEL-MOT-01-FM99'];
 a.activities[4].subcategoryCode='MT09.09';
 const {errors}=normalizeAssembly(masters,a);
 const text=errors.join('\n');
 assert.match(text,/unknown SAF hazard/);assert.match(text,/unknown SAF mitigation/);assert.match(text,/decision tree is incomplete/);
 assert.match(text,/unknown failure mode AEL-MOT-01-FM99/);assert.match(text,/unknown maintenance subcategory/);
});

test('record codes are stable: existing codes are kept and new records get the next free number',()=>{
 const is=new Issues();
 assert.deepEqual(assignCodes(is,'x',[{code:'A-T02'},{},{code:'A-T07'},{code:'bad'}],'A-T',2),['A-T02','A-T08','A-T07','A-T09']);
 assert.deepEqual(is.errors,[]);
});

test('mitigation hierarchy scoring rule',()=>{
 const r=applyMitigations(masters,{P:4,S:5,E:3,A:1},[{hierarchyCode:'HC03',pack:'ROT'},{hierarchyCode:'HC04',pack:'ROT'},{hierarchyCode:'HC05',pack:'ROT'}]);
 assert.deepEqual(r.after.map(x=>x.score),[30,10,10],'PPE does not lower severity for entanglement');
 const e=applyMitigations(masters,{P:3,S:5,E:2,A:1},[{hierarchyCode:'HC01',pack:'ELE'}]);
 assert.equal(e.residual.score,5,'elimination removes probability and exposure');
 assert.deepEqual(fmeaRpn(9,2,2),{rpn:36,criticality:'High'});
 assert.deepEqual(fmeaRpn(5,4,4),{rpn:80,criticality:'Low'});
});

test('library index: sectors and assets reference only known sectors and assemblies',()=>{
 const lib=JSON.parse(read('backend/assetEngineeringData/library.json'));
 assert.equal(lib.metadataKey,AEL_METADATA_KEY);assert.equal(lib.schemaVersion,AEL_SCHEMA_VERSION);
 const codes=new Set(readdirSync(new URL('../../backend/assetEngineeringData/assemblies/',import.meta.url)).map(f=>f.replace('.json','')));
 assert.deepEqual(normalizeIndex(lib,codes).errors,[]);
 const broken={...lib,assets:[{...lib.assets[0],assemblies:[{assemblyCode:'AEL-NOPE-01'}],sectors:['SEC-NOPE']}]};
 const errs=normalizeIndex(broken,codes).errors.join(' ');
 assert.match(errs,/unknown assembly AEL-NOPE-01/);assert.match(errs,/unknown sector SEC-NOPE/);
});

test('schema is downloadable and marks derived values read-only',()=>{
 const s=ENGINEERING_LIBRARY_SCHEMA;
 assert.equal(s.$schema,'https://json-schema.org/draft/2020-12/schema');
 const task=s.properties.assemblies.items.properties.activities.items.properties.tasks.items;
 assert.equal(task.properties.risks.items.properties.residual.readOnly,true);
 assert.equal(task.properties.decision.properties.verdict.readOnly,true);
 assert.equal(s.properties.assemblies.items.properties.failureModes.items.properties.rpn.readOnly,true);
});

test('GitHub to database: immutable verified releases, database-only runtime reads, no silent override of approved edits',()=>{
 const src=read('backend/assetEngineeringLibrary.ts');
 const runtime=src.slice(src.indexOf('// Runtime reads (database only)'));
 assert.doesNotMatch(runtime,/readFileSync|engineeringSource\(/,'runtime reads never fall back to bundled files');
 assert.match(src,/verifyParts\(base,p\.parts\)/,'database readback verified before a release is marked verified');
 assert.match(src,/Immutable engineering library part conflict/);
 assert.match(src,/const takeOver=!ptr\?\.data\.activeReleaseId\|\|activeSource==='github';/,'GitHub replaces only a GitHub-sourced active release');
 assert.match(src,/githubPending:ptr\?\.data\.activeReleaseId!==id/);
 assert.match(read('backend/platform/server.ts'),/ensureEngineeringLibrary\(\)/);
 assert.match(read('backend/index.ts'),/\.\.\.assetEngineeringRoutes,/);
});

test('Admin workflow: staff-only, direct publish with validation, reasons and audit on every write; no approval step',()=>{
 const src=read('backend/assetEngineeringLibrary.ts');
 const routes=src.slice(src.indexOf('export const assetEngineeringRoutes'));
 const names=[...routes.matchAll(/'POST (\/api\/admin\/asset\/engineering\/[^']+)':\[staff\('([^']+)','(read|write|super)'/g)];
 assert.ok(names.length>=14,'every route behind the staff guard');
 const level=Object.fromEntries(names.map(m=>[m[1].split('/engineering/')[1],m[3]]));
 assert.ok(!names.some(m=>m[3]==='super'),'no super-administrator approval step');
 for(const k of ['draft/submit','draft/withdraw','draft/return','draft/approve'])assert.equal(level[k],undefined,k+' removed');
 for(const k of ['draft/create','draft/index','draft/assembly/save','draft/assembly/delete','draft/publish','draft/discard','activate'])assert.equal(level[k],'write');
 assert.match(routes,/if\(p\.errors\.length\)throw new HttpError\(400,'The draft has '\+p\.errors\.length\+' validation error\(s\)\. Validate and fix them before publishing\.'\)/,'publishes only a validated draft');
 for(const k of ['draft.create','draft.index','draft.assembly.save','draft.assembly.delete','release.publish','draft.discard','release.activate'])assert.match(routes,new RegExp("action:'asset\\.engineering\\."+k.replace('.','\\.')+"'"),k+' audited');
 assert.match(routes,/reqReason\(ctx\.body\.reason\)/);
 assert.match(routes,/MAX_OPEN_DRAFTS/);
});

test('Admin browser: mobile drill-down to every level with rich tables, verification, upload, download and schema',()=>{
 const ui=read('src/admin/AssetEngineeringLibraryBrowser.tsx');
 for(const lvl of ['LibraryLevel','AssemblyLevel','ActivityLevel','TaskLevel','RiskLevel'])assert.match(ui,new RegExp('function '+lvl));
 assert.match(ui,/import RichTable/);assert.match(ui,/function verify\(defs:FieldDef\[\],v:Row\):string\[\]/);
 assert.match(ui,/data-ael-action-bar/);assert.match(ui,/min-h-0 flex-1 overflow-y-auto overscroll-contain p-3' data-ael-scroll/);
 assert.match(ui,/'draft\/assembly\/save'/);assert.match(ui,/'draft\/create',\{title,upload:/);assert.match(ui,/call<\{schema:Row\}>\('schema'\)/);
 assert.match(ui,/download\('asset-engineering-library-'/);
 assert.match(read('src/admin/ModulesPage.tsx'),/<AssetEngineeringLibraryBrowser canWrite=\{canWrite\} isSuper=\{isSuper\}\/>/);
});

// ---------------------------------------------------------------- maintenance programme import and schema 1.1
import {gunzipSync} from 'node:zlib';
import {statSync} from 'node:fs';
const programme=JSON.parse(gunzipSync(readFileSync(new URL('../../tools/asset-engineering/sources/maintenance-programme.json.gz',import.meta.url))).toString('utf8'));
const allTasks=authored.flatMap(a=>a.activities.flatMap(act=>act.tasks.map(t=>({a,act,t}))));

test('every maintenance programme task is imported exactly once with its stable identifiers, steps, minutes and measurements',()=>{
 assert.equal(programme.tasks.length,1019);
 const byId=new Map();
 for(const x of allTasks)if(x.t.source){assert.ok(!byId.has(x.t.source.taskId),'duplicate import '+x.t.source.taskId);byId.set(x.t.source.taskId,x);}
 assert.equal(byId.size,programme.tasks.length,'every programme task imported');
 let meas=0;
 for(const s of programme.tasks){
  const {act,t}=byId.get(s.id);
  assert.equal(t.source.activityId,s.activityId);assert.equal(act.source.activityId,s.activityId);
  assert.equal(act.subcategoryCode,s.sub);assert.equal(act.activityTypeName,s.activityType,t.code+' keeps the programme activity type');
  assert.equal(t.steps.length,s.steps.length,t.code+' keeps every programme step');
  assert.equal(t.durationMinutes,s.steps.reduce((n,x)=>n+x.minutes,0),t.code+' duration is the sum of the programme step minutes');
  assert.equal(t.durationBasis,'SUM_OF_STEP_MINUTES');
  assert.deepEqual(t.measurements.map(m=>m.name),s.measurements.map(m=>m.name));meas+=s.measurements.length;
  assert.ok(t.followUp.length>=3&&t.followUp.every(f=>f.requiresHumanReview));
 }
 assert.ok(meas>=1800);
});

test('imported isolated tasks isolate the assembly’s actual energy and give Full LOTO; nothing-to-isolate work is not a lockout',()=>{
 let checked=0;
 for(const {a,t} of allTasks.filter(x=>x.t.source)){
  const iso=t.steps.find(s=>s.phase==='ISOLATE');
  if(t.machineState==='STOPPED_ISOLATED'){
   assert.ok(iso&&iso.holdPoint&&iso.critical!==undefined,t.code+' has a held isolation step');
   assert.match(iso.instruction,/^Isolate and lock out: /);assert.doesNotMatch(iso.instruction,/every energy source/,t.code+' names the energy sources');
   assert.equal(t.decision.verdict.code,'AC03',t.code+' isolated work is Full LOTO');checked++;
  }else assert.ok(!iso,t.code+' only isolated tasks carry an isolation step');
 }
 assert.ok(checked>=600);
 const roof=asm('AEL-ROF-01');
 assert.ok(roof.activities.flatMap(x=>x.tasks).every(t=>t.machineState!=='STOPPED_ISOLATED'),'a roof has no energy to lock out');
});

test('every activity has an activity type; every timed task duration equals the sum of its step minutes',()=>{
 const types=new Set(['AT01','AT02','AT03','AT04','AT05','AT06','AT07','AT08','AT09','AT10','AT11','AT12','AT13','AT14','AT15']);
 for(const a of authored)for(const act of a.activities)assert.ok(types.has(act.activityTypeCode)&&act.activityTypeName,act.code+' activity type');
 for(const {t} of allTasks){
  assert.ok(t.steps.every(s=>Number.isInteger(s.minutes)&&s.minutes>=1),t.code+' every step timed');
  assert.equal(t.durationMinutes,t.steps.reduce((n,s)=>n+s.minutes,0),t.code);
  for(const s of t.steps)for(const h of s.hazardCodes)assert.ok(t.risks.some(r=>r.hazardCode===h),t.code+' step hazard '+h+' is assessed');
 }
});

test('model 1.1 rejects partial timing, unassessed step hazards, bad follow-up targets, bad source ids and missing activity type',()=>{
 const base=structuredClone(asm('AEL-CHN-01'));
 const t=base.activities[0].tasks[0];
 t.steps[0].minutes=null;
 t.steps[1].hazardCodes=['SAF_01_09_010'];
 t.followUp=[{trigger:'UNACCEPTABLE_RESULT_OR_DEFECT',action:'PROPOSE_LINKED_WORK_REQUEST',targetSubcategory:'MT09.99'}];
 t.source={catalogue:'x',taskId:'not-a-uuid'};
 delete base.activities[1].activityTypeCode;
 const {errors}=normalizeAssembly(masters,base);
 const has=(re)=>assert.ok(errors.some(e=>re.test(e)),'expected '+re+' in\n'+errors.slice(0,12).join('\n'));
 has(/time every step or none/);has(/has no risk assessment in this task/);has(/unknown maintenance subcategory MT09\.99/);has(/must be a UUID/);has(/activity type required/);
 const ok=structuredClone(asm('AEL-CHN-01'));ok.activities[0].tasks[0].steps[0].minutes+=7;
 const r=normalizeAssembly(masters,ok);assert.deepEqual(r.errors,[]);
 assert.equal(r.assembly.activities[0].tasks[0].durationMinutes,asm('AEL-CHN-01').activities[0].tasks[0].durationMinutes+7,'duration follows the steps');
});

test('GitHub layout is one folder per assembly with one small file per activity; standards are in the header',()=>{
 const root=new URL('../../backend/assetEngineeringData/assemblies/',import.meta.url);
 for(const code of readdirSync(root)){
  assert.ok(statSync(new URL(code+'/assembly.json',root)).size<1_000_000);
  for(const f of (()=>{try{return readdirSync(new URL(code+'/activities/',root));}catch{return [];}})())assert.ok(statSync(new URL(code+'/activities/'+f,root)).size<1_000_000,code+'/'+f+' stays editable in GitHub');
 }
 const lib=JSON.parse(read('backend/assetEngineeringData/library.json'));
 assert.equal(Object.keys(lib.subcategoryWorkflow).length,19);
 const idx=normalizeIndex(lib,new Set(all.map(a=>a.code)));
 assert.deepEqual(idx.errors,[]);
 assert.ok(Object.values(idx.index.subcategoryWorkflow).every(w=>w.mandatorySafetyControls==='NON_BYPASSABLE'));
 assert.ok(idx.index.technicalReferences.length>=10&&idx.index.technicalReferences.every(r=>!r.url||r.url.startsWith('https://')));
 const bad=normalizeIndex({...lib,subcategoryWorkflow:{'MT01.01':{mandatorySafetyControls:'BYPASSABLE'}}},new Set(all.map(a=>a.code)));
 assert.ok(bad.errors.some(e=>/NON_BYPASSABLE/.test(e)),'safety controls cannot be made bypassable');
 assert.equal(ENGINEERING_LIBRARY_SCHEMA.properties.schemaVersion.const,'1.1.0');
});

test('admin browser shows and edits activity types, timed steps, measurements, follow-up, references and standards',()=>{
 const ui=read('src/admin/AssetEngineeringLibraryBrowser.tsx');
 for(const s of ["key:'activityTypeCode'","key:'measurements'","key:'followUp'","key:'references'","key:'minutes'","key:'critical'","key:'hazardCodes'","function StandardsTab","'standards'","Save library header","stateLabel(","function CoverageSection","subcategoryExclusions","Not-applicable reason"])assert.ok(ui.includes(s),s);
 const be=read('backend/assetEngineeringLibrary.ts');
 assert.ok(be.includes('activityTypes:ACTIVITY_TYPES')&&be.includes('subcategoryWorkflow:r.index.subcategoryWorkflow'));
});

test('one true catalogue: every assembly is authored and covers all 19 subcategories with activities or a justified not-applicable reason',()=>{
 assert.equal(all.filter(a=>a.status==='PLANNED').length,0,'no listed-only assemblies remain');
 assert.equal(authored.length,all.length);
 assert.ok(all.length>=102);
 for(const a of authored){
  const done=new Set(a.activities.map(x=>x.subcategoryCode));
  const na=new Map((a.subcategoryExclusions||[]).map(x=>[x.subcategoryCode,x.reason]));
  for(const s of SUBS){
   assert.ok(done.has(s)!==na.has(s),a.code+' '+s+' must have activities or a not-applicable reason, never both or neither');
   if(na.has(s))assert.ok(na.get(s).length>=30,a.code+' '+s+' reason is specific');
  }
  assert.deepEqual(a.statistics.coverage.missing,[],a.code);
  assert.equal(a.statistics.coverage.complete,true,a.code);
  assert.equal(a.statistics.coverage.covered+a.statistics.coverage.notApplicable,19,a.code);
 }
});

test('coverage is enforced by the model for GitHub, upload and Admin edits; the schema documents exclusions',()=>{
 const raw=JSON.parse(JSON.stringify(asm('AEL-MOT-01')));
 const gap=raw.activities.find(x=>x.subcategoryCode==='MT03.06')?'MT03.06':raw.activities[0].subcategoryCode;
 raw.activities=raw.activities.filter(x=>x.subcategoryCode!==gap);
 raw.subcategoryExclusions=(raw.subcategoryExclusions||[]).filter(x=>x.subcategoryCode!==gap);
 const r=normalizeAssembly(masters,raw);
 assert.ok(r.errors.some(e=>/must cover all 19 subcategories/.test(e)&&e.includes(gap)),r.errors.slice(0,5).join('\n'));
 const both=JSON.parse(JSON.stringify(asm('AEL-MOT-01')));
 both.subcategoryExclusions=[...(both.subcategoryExclusions||[]),{subcategoryCode:both.activities[0].subcategoryCode,reason:'This reason is long enough to pass the minimum length check.'}];
 assert.ok(normalizeAssembly(masters,both).errors.some(e=>/cannot also be declared not applicable/.test(e)));
 const short=JSON.parse(JSON.stringify(raw));short.subcategoryExclusions=[...short.subcategoryExclusions,{subcategoryCode:gap,reason:'n/a'}];
 assert.ok(normalizeAssembly(masters,short).errors.some(e=>/too short/.test(e)),'a bare n/a is not a justification');
 const planned={...raw,status:'PLANNED'};
 assert.ok(!normalizeAssembly(masters,planned).errors.some(e=>/must cover all 19/.test(e)),'drafts in planning may be incomplete');
 const sx=ENGINEERING_LIBRARY_SCHEMA.$defs?.assembly?.properties?.subcategoryExclusions||JSON.stringify(ENGINEERING_LIBRARY_SCHEMA).includes('subcategoryExclusions');
 assert.ok(sx);
});

test('publication rejects a No Risk path contradicted by linked hazard assessments',()=>{
 const a=structuredClone(asm('AEL-NET-01'));
 const t=a.activities.flatMap(x=>x.tasks).find(t=>t.decision.verdict.code==='AC20'&&t.risks.length);
 assert.ok(t);
 t.decision.answers.nonEnergy='no';
 assert.ok(normalizeAssembly(masters,a).errors.some(e=>e.includes('No Risk contradicts')));
});
