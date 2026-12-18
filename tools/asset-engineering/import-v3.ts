// Merges the MEMS Universal Asset Master Dictionary V3 (3.0.0-candidate.1) into the Asset Engineering Library.
//
//   node --import tsx tools/asset-engineering/import-v3.ts
//
// Source: tools/asset-engineering/sources/v3-seed.json.gz, the exact package exported from MEMS Admin
// (PRC › Asset catalog › Download). Every part is checked against the manifest, and the manifest against the
// reviewed source checksum, before anything is written.
//
// Output (GitHub-editable; the build and the server validate it):
//   backend/assetEngineeringData/taxonomy.json         groups, categories, subcategories, attribute domains,
//                                                      attributes and profiles, plus the dictionary header
//   backend/assetEngineeringData/classes/<GROUP>/<CATEGORY>.json  asset classes with their mapped assemblies, maintenance scope
//                                                      and, where curated, the engineering library asset type
//   backend/assetEngineeringData/candidates/catalogue.json  technical families, hazard profiles, risk scenario profiles
//   backend/assetEngineeringData/candidates/<ASM-T-nnnn>.json  candidate assembly type with all its activities and
//                                                      tasks, and justified not-applicable subcategories
//   backend/assetEngineeringData/previews/v4.json      the V4 engineering preview rows (reference only)
//
// Nothing is dropped except the copy of the 19-subcategory classification, which is identical to the controlled
// classification in src/shared (the single source), and each type's maintenanceCategoryRefs, which only list its
// activity codes by subcategory and are rebuilt exactly from the activities.
import {readFileSync,writeFileSync,mkdirSync,rmSync,existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {statutoryActivitiesForAssembly} from '../../backend/assetPmMasterDefaults';
// The V4 preview is kept as the library's preview part (the earlier source module was removed).
const V4_CANDIDATE_ACTIVITIES=(JSON.parse(readFileSync(new URL('../../backend/assetEngineeringData/previews/v4.json',import.meta.url),'utf8')) as {activities:unknown[]}).activities;
import {MAINTENANCE_PROGRAM_V2} from '../../src/shared/maintenanceProgramClassification';

type Obj=Record<string,any>;
const root=new URL('../../',import.meta.url).pathname;
const out=join(root,'backend/assetEngineeringData');
const SOURCE_SHA='e993a32828d8f6fa83189537f3d335b9af384658dffaf17d06ce52c85ddba5df';
const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');

const pkg=JSON.parse(gunzipSync(readFileSync(join(root,'tools/asset-engineering/sources/v3-seed.json.gz'))).toString('utf8'));
const manifest=JSON.parse(pkg.manifestJson);
if(manifest.format!=='MEMS_ASSET_V3_PARTS_1'||manifest.sourceSha256!==SOURCE_SHA||manifest.version!=='3.0.0-candidate.1')throw Error('Not the reviewed V3 package');
const expected=new Map<string,Obj>(manifest.parts.map((p:Obj)=>[p.section+'_'+p.index,p]));
const rows:Record<string,Obj[]>={};
for(const p of [...pkg.parts].sort((a:Obj,b:Obj)=>a.section.localeCompare(b.section)||a.index-b.index)){
 const m=expected.get(p.section+'_'+p.index);
 if(!m||m.sha256!==p.sha256||sha(p.json)!==p.sha256)throw Error('Part checksum mismatch '+p.section+'_'+p.index);
 const list=JSON.parse(p.json);if(!Array.isArray(list)||list.length!==m.count)throw Error('Part count mismatch '+p.section+'_'+p.index);
 (rows[p.section]??=[]).push(...list);
}
if(pkg.parts.length!==manifest.parts.length)throw Error('Missing parts');
for(const [s,n] of Object.entries({groups:18,categories:123,subcategories:383,attributeDomains:35,attributes:879,profiles:247,assetClasses:2066,assemblyTypes:998,assetClassAssemblies:21008,maintenanceActivities:16906,maintenanceCoverage:2066,hazardProfiles:29,riskScenarioProfiles:161,assemblyTechnicalFamilies:49}))
 if(rows[s]?.length!==n)throw Error('Unexpected count for '+s+': '+rows[s]?.length);

const write=(rel:string,v:unknown)=>{const f=join(out,rel);mkdirSync(join(f,'..'),{recursive:true});writeFileSync(f,JSON.stringify(v,null,1)+'\n');};
for(const d of ['classes','candidates','previews'])if(existsSync(join(out,d)))rmSync(join(out,d),{recursive:true});

// ---- Taxonomy ------------------------------------------------------------------------------------------------
const {codingScheme,...headerRest}=manifest.header;
write('taxonomy.json',{
 source:{name:headerRest.dictionaryName,code:headerRest.dictionaryCode,version:manifest.version,sourceSha256:SOURCE_SHA,generatedDate:headerRest.generatedDate,supersedes:headerRest.supersedes,mergedInto:'Asset Engineering Library 2.0'},
 header:{...headerRest,codingScheme},
 groups:rows.groups,categories:rows.categories,subcategories:rows.subcategories,attributeDomains:rows.attributeDomains,attributes:rows.attributes,profiles:rows.profiles});

// ---- Classes with their assemblies, scope and curated engineering asset type ---------------------------------
const curated:Record<string,string>=JSON.parse(readFileSync(join(root,'tools/asset-engineering/v3/class-engineering-assets.json'),'utf8'));
const mappings=new Map<string,Obj[]>();
for(const m of rows.assetClassAssemblies){
 if(m.executionAuthorized!==false)throw Error('Mapping authorizes execution: '+m.code);
 const {assetClassCode,executionAuthorized:_e,assemblyTypeCode,...rest}=m;
 (mappings.get(assetClassCode)??(mappings.set(assetClassCode,[]),mappings.get(assetClassCode)!)).push({...rest,assemblyCode:assemblyTypeCode});
}
const coverage=new Map(rows.maintenanceCoverage.map(c=>[c.assetClassCode,c]));
const byCategory=new Map<string,Obj[]>();
for(const c of rows.assetClasses){
 const scope=coverage.get(c.code);if(!scope)throw Error('Missing maintenance scope '+c.code);
 const {assetClassCode:_a,...maintenanceScope}=scope;
 const cls={...c,...(curated[c.code]?{engineeringAssetCode:curated[c.code]}:{}),maintenanceScope,assemblies:(mappings.get(c.code)||[]).sort((a,b)=>Number(a.sequence)-Number(b.sequence))};
 (byCategory.get(c.categoryCode)??(byCategory.set(c.categoryCode,[]),byCategory.get(c.categoryCode)!)).push(cls);
}
// One file per category (classes/<GROUP>/<CATEGORY>.json) keeps every file small enough to edit in GitHub.
for(const [c,list] of byCategory)write('classes/'+c.split('-')[0]+'/'+c+'.json',list);
if([...mappings.values()].reduce((n,l)=>n+l.length,0)!==21008)throw Error('Mapping loss');

// ---- Candidate assembly types --------------------------------------------------------------------------------
const SUBS=MAINTENANCE_PROGRAM_V2.flatMap(g=>g.subcategories.map(s=>s.code));
const subName=new Map(MAINTENANCE_PROGRAM_V2.flatMap(g=>g.subcategories.map(s=>[s.code,s.name] as [string,string])));
const families=new Map(rows.assemblyTechnicalFamilies.map(f=>[f.code,f]));
// Reasons follow the catalogue rules that left the subcategory out for the component type.
const REASON:Record<string,(n:string,f:Obj)=>string>={
 'MT01.01':n=>`${n} has no operating function of its own that can stop; a total breakdown is handled on the equipment it belongs to.`,
 'MT01.02':n=>`${n} has no operating function of its own that can partly fail; partial breakdowns are handled on the equipment it belongs to.`,
 'MT01.03':n=>`${n} has no operating function of its own that can fail intermittently; intermittent faults are handled on the equipment it belongs to.`,
 'MT02.02':n=>`${n} cannot be observed or cared for by operators during normal running; its condition is checked in the routine inspection instead.`,
 'MT02.04':(n,f)=>`No economical measurable degradation trend exists for ${n} (${f.function||'its function'}); routine inspection and condition checks detect deterioration.`,
 'MT02.05':n=>`No statutory examination or test regime names ${n}; statutory inspections are planned on the parent equipment where a regulation applies.`,
 'MT02.06':n=>`${n} is restored by replacing the component rather than by a planned overhaul, so a scheduled overhaul does not apply.`,
 'MT02.07':n=>`${n} provides no protective or standby function whose failure stays hidden in normal operation, so there is nothing to proof-test.`,
 'MT02.08':n=>`${n} is not held in standby or long idle periods separately from its equipment, so no idle-period preservation applies.`,
 'MT03.06':n=>`${n} does not contact, measure or condition product, so it cannot cause a product quality deviation to correct.`,
 'MT03.08':n=>`${n} is replaced as a unit when beyond repair, so a corrective overhaul does not apply.`,
};
const acts=new Map<string,Obj[]>();
for(const a of rows.maintenanceActivities){
 if(a.executionAuthorized!==false||a.tasks.some((t:Obj)=>t.executionAuthorized!==false))throw Error('Activity authorizes execution: '+a.code);
 (acts.get(a.assemblyTypeCode)??(acts.set(a.assemblyTypeCode,[]),acts.get(a.assemblyTypeCode)!)).push(a);
}
const summary:Obj[]=[];let activityCount=0,taskCount=0,naCount=0;
for(const t of rows.assemblyTypes){
 const list=(acts.get(t.code)||[]).sort((a,b)=>a.code.localeCompare(b.code));
 const statutory=statutoryActivitiesForAssembly(t).length>0;
 const covered=new Set([...list.map(a=>a.maintenanceSubcategoryCode),...(statutory?['MT02.05']:[])]);
 const fam=families.get(t.technicalFamilyCode)||{};
 const subcategoryExclusions=SUBS.filter(s=>!covered.has(s)).map(s=>{
  const reason=REASON[s];if(!reason)throw Error(t.code+' misses '+s+' ('+subName.get(s)+') with no catalogue rule');
  return {subcategoryCode:s,reason:reason(t.name,fam)};
 });
 const {maintenanceCategoryRefs:_refs,...type}=t;
 write('candidates/'+t.code+'.json',{...type,status:'CANDIDATE',statutoryActivitiesGenerated:statutory,subcategoryExclusions,activities:list});
 activityCount+=list.length;taskCount+=list.reduce((n,a)=>n+a.tasks.length,0);naCount+=subcategoryExclusions.length;
 summary.push(t.code);
}
// maintenanceCategoryRefs on the type only repeat the activity codes by subcategory; the activities hold them.
const refCount=rows.assemblyTypes.reduce((n,t)=>n+(t.maintenanceCategoryRefs||[]).reduce((m:number,c:Obj)=>m+c.subcategories.reduce((k:number,s:Obj)=>k+(s.activityCodes||[]).length,0),0),0);
if(refCount!==16906)console.warn('Type activity references',refCount,'differ from activities 16906; the activities are authoritative');
write('candidates/catalogue.json',{families:rows.assemblyTechnicalFamilies,templates:rows.assemblyTemplates,hazardProfiles:rows.hazardProfiles,riskProfiles:rows.riskScenarioProfiles});
write('previews/v4.json',{note:'V4 engineering preview rows kept for reference; not mapped to classes or assemblies and not used by maintenance.',activities:V4_CANDIDATE_ACTIVITIES});
console.log(`V3 merged: ${rows.assetClasses.length} classes in ${byCategory.size} category files, ${summary.length} candidate assemblies, ${activityCount} activities, ${taskCount} tasks, ${naCount} justified not-applicable subcategories, ${Object.keys(curated).length} classes linked to engineering assets.`);
