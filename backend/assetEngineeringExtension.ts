// Asset Engineering Library: the asset dictionary and the standard maintenance content.
//
// Besides the fully written assemblies (assemblies/<CODE>/...), the library holds:
//   taxonomy.json                         groups, categories, subcategories, attribute domains, attributes, profiles
//   classes/<GROUP>/<CATEGORY>.json       asset classes: attributes, profiles, mapped assemblies, maintenance scope and
//                                         the engineering asset type where linked
//   standard-types/catalogue.json         technical families, templates, hazard profiles, risk scenario profiles
//   standard-types/<ASM-T-nnnn>.json      standard assembly types: activities and tasks, with every one of the 19
//                                         maintenance subcategories covered or recorded as not applicable with a reason
//   reference-activities.json             reference maintenance activities (planning reference; not mapped)
//   class-maintenance-scope.json          how each class without assemblies is maintained (outside engineering
//                                         maintenance with a basis, or a specialist plan per item)
//   class-link-proposals.json             suggested class → engineering asset type links, applied in MEMS Admin
//   standard-depth.json                   totals of the full depth generated for the standard types (standardTypeDepth),
//                                         written by the library build and checked by the release build
// These are validated here and published as release parts beside the fully written assemblies. Library content never
// authorizes execution: sites adopt activities under their own review and safety assessment.
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {MAINTENANCE_PROGRAM_V2} from '../src/shared/maintenanceProgramClassification';
import {statutoryActivitiesForAssembly} from './assetPmMasterDefaults';

type Obj=Record<string,any>;
export type ExtPart={code:string;json:string;sha256:string;summary:Obj};
const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const canon=(v:unknown)=>JSON.stringify(canonical(v));
const arr=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'):[];
const s=(v:unknown)=>typeof v==='string'?v:'';
const SUBS:string[]=MAINTENANCE_PROGRAM_V2.flatMap(g=>g.subcategories.map(x=>x.code as string));
const SUBSET=new Set<string>(SUBS);
export const CANDIDATE_CODE=/^ASM-T-\d{4}$/;
export const CLASS_CODE=/^[A-Z]{2}-[A-Z0-9]{2,4}-[A-Z0-9]{2,4}-\d{3}$/;
export const PART={taxonomy:'TAXONOMY',catalogue:'STANDARD-CATALOGUE',preview:'REFERENCE-ACTIVITIES',proposals:'CLASS-LINK-PROPOSALS',classes:(cat:string)=>'CLASSES-'+cat,candidate:(code:string)=>'STANDARD-'+code};
/** Part layout of a release; a release is activatable only when it was built with this layout. */
export const PART_LAYOUT='standard-reference-1';
const MAX_PART_PACKED=800000;

export type ExtensionRaw={taxonomy:Obj;classFiles:Array<{category:string;classes:Obj[]}>;catalogue:Obj;candidates:Obj[];preview:Obj|null;proposals?:Obj|null;scope?:Obj|null;depth?:Obj|null};
export const SCOPE_MODES=['OUTSIDE_ENGINEERING','SPECIALIST_PLAN'] as const;
export const LINK_CONFIDENCE=['high','medium'] as const;

/** Reads the GitHub source. Folder and file names must equal the record codes. */
export function readExtensionSource(dir:URL):ExtensionRaw|null{
 const tax=new URL('taxonomy.json',dir);
 if(!existsSync(tax))return null;
 const read=(u:URL)=>JSON.parse(readFileSync(u,'utf8'));
 const classFiles:ExtensionRaw['classFiles']=[];
 const classesDir=new URL('classes/',dir);
 for(const g of readdirSync(classesDir).sort()){
  for(const f of readdirSync(new URL(g+'/',classesDir)).filter(f=>f.endsWith('.json')).sort()){
   const category=f.slice(0,-5);
   if(!category.startsWith(g+'-'))throw Error('Class file '+g+'/'+f+' must be named after a category of group '+g);
   classFiles.push({category,classes:read(new URL(g+'/'+f,classesDir))});
  }
 }
 const candDir=new URL('standard-types/',dir);
 const candidates=readdirSync(candDir).filter(f=>f.endsWith('.json')&&f!=='catalogue.json').sort().map(f=>{
  const c=read(new URL(f,candDir));if(c.code+'.json'!==f)throw Error('Standard type file name must match its code: '+f);return c;
 });
 const pv=new URL('reference-activities.json',dir),pp=new URL('class-link-proposals.json',dir),ps=new URL('class-maintenance-scope.json',dir),pd=new URL('standard-depth.json',dir);
 return {taxonomy:read(tax),classFiles,catalogue:read(new URL('catalogue.json',candDir)),candidates,preview:existsSync(pv)?read(pv):null,proposals:existsSync(pp)?read(pp):null,scope:existsSync(ps)?read(ps):null,depth:existsSync(pd)?read(pd):null};
}

/** Validates the extension against the authored assemblies and engineering assets; returns release parts. */
export function normalizeExtension(raw:ExtensionRaw,authoredCodes:Set<string>,assetCodes:Set<string>){
 const errors:string[]=[],warnings:string[]=[];
 const err=(m:string)=>{if(errors.length<400)errors.push(m);};
 const t=raw.taxonomy;
 const uniq=(list:Obj[],what:string)=>{const m=new Map<string,Obj>();for(const x of list){const c=s(x.code);if(!c)err(what+': missing code');else if(m.has(c))err(what+' '+c+': duplicate');else m.set(c,x);}return m;};
 const groups=uniq(arr(t.groups),'Group'),categories=uniq(arr(t.categories),'Category'),subcats=uniq(arr(t.subcategories),'Subcategory');
 const domains=uniq(arr(t.attributeDomains),'Attribute domain'),attributes=uniq(arr(t.attributes),'Attribute'),profiles=uniq(arr(t.profiles),'Profile');
 for(const c of categories.values())if(!groups.has(s(c.groupCode)))err('Category '+c.code+': unknown group '+c.groupCode);
 for(const x of subcats.values())if(!categories.has(s(x.categoryCode)))err('Subcategory '+x.code+': unknown category '+x.categoryCode);
 for(const a of attributes.values())if(!domains.has(s(a.domain)))err('Attribute '+a.code+': unknown domain '+a.domain);
 for(const p of profiles.values())for(const a of arr(p.attributes))if(!attributes.has(s(a.code)))err('Profile '+p.code+': unknown attribute '+a.code);
 // Standard type catalogue
 const cat=raw.catalogue;
 const families=new Map(arr(cat.families).map(f=>[s(f.code),f])),hazards=new Map(arr(cat.hazardProfiles).map(h=>[s(h.profileCode),h])),risks=new Map(arr(cat.riskProfiles).map(r=>[s(r.code),r]));
 for(const r of risks.values()){
  if(!hazards.has(s(r.hazardProfileRef)))err('Risk profile '+r.code+': unknown hazard profile '+r.hazardProfileRef);
  for(const k of ['initialRisk','residualRiskIfControlsVerified'])for(const f of ['P','S','E','A'])if(!Number.isInteger(r[k]?.ratings?.[f]))err('Risk profile '+r.code+': '+k+' rating '+f+' missing');
  if(r.executionAuthorized!==false)err('Risk profile '+r.code+' must not authorize execution');
 }
 // Standard assembly types
 const candidateCodes=new Set<string>(),candidateSummaries:Obj[]=[],parts:ExtPart[]=[];
 let cActs=0,cTasks=0,cNa=0;
 for(const c of raw.candidates){
  const code=s(c.code);
  if(!CANDIDATE_CODE.test(code)){err('Standard type '+code+': invalid code');continue;}
  if(candidateCodes.has(code)||authoredCodes.has(code)){err('Standard type '+code+': duplicate');continue;}
  candidateCodes.add(code);
  if(s(c.name).length<3)err(code+': name required');
  if(!families.has(s(c.technicalFamilyCode)))err(code+': unknown technical family '+c.technicalFamilyCode);
  if(c.status!=='STANDARD')err(code+': status must be STANDARD');
  const acts=arr(c.activities),seen=new Set<string>(),covered=new Set<string>();
  for(const a of acts){
   const ac=s(a.code);
   if(!ac||seen.has(ac))err(code+': activity code missing or duplicate '+ac);seen.add(ac);
   if(a.assemblyTypeCode!==code)err(ac+': belongs to '+a.assemblyTypeCode);
   const sub=s(a.maintenanceSubcategoryCode);
   if(!SUBSET.has(sub)||!sub.startsWith(s(a.maintenanceCategoryCode)+'.'))err(ac+': invalid maintenance subcategory '+sub);else covered.add(sub);
   if(a.executionAuthorized!==false)err(ac+': must not authorize execution');
   const tasks=arr(a.tasks);if(!tasks.length)err(ac+': no tasks');
   for(const tk of tasks){
    if(s(tk.name).length<3||!(Number(tk.estimatedDurationMinutes)>0))err(s(tk.code)+': name and duration required');
    if(tk.executionAuthorized!==false)err(s(tk.code)+': must not authorize execution');
    for(const r of Array.isArray(tk.riskProfileRefs)?tk.riskProfileRefs:[])if(!risks.has(r))err(s(tk.code)+': unknown risk profile '+r);
   }
   cTasks+=tasks.length;
  }
  cActs+=acts.length;
  const statutory=statutoryActivitiesForAssembly(c).length>0;
  if(statutory!==(c.statutoryActivitiesGenerated===true))err(code+': statutoryActivitiesGenerated does not match the statutory rules');
  if(statutory)covered.add('MT02.05');
  const na=new Map<string,string>();
  for(const x of arr(c.subcategoryExclusions)){
   const sc=s(x.subcategoryCode),reason=s(x.reason).trim();
   if(!SUBSET.has(sc))err(code+': unknown excluded subcategory '+sc);
   else if(na.has(sc))err(code+': '+sc+' excluded twice');
   else if(covered.has(sc))err(code+': '+sc+' has activities; it cannot also be declared not applicable');
   if(reason.length<30||reason.length>600)err(code+': '+sc+' reason is too short or too long');
   na.set(sc,reason);
  }
  const missing=SUBS.filter(x=>!covered.has(x)&&!na.has(x));
  if(missing.length)err(code+': must cover all 19 subcategories; missing '+missing.join(', '));
  cNa+=na.size;
  const json=canon(c);
  parts.push({code:PART.candidate(code),json,sha256:sha(json),summary:{}});
  candidateSummaries.push({code,name:s(c.name),family:s(c.technicalFamilyCode),status:'STANDARD',statistics:{activities:acts.length,tasks:acts.reduce((n,a)=>n+arr(a.tasks).length,0),coverage:{covered:covered.size,notApplicable:na.size,missing,complete:!missing.length}}});
 }
 // Classes
 const classCodes=new Set<string>(),mappingCodes=new Set<string>();let mappings=0,linkedClasses=0,classesWithAssemblies=0,wholeAssetClasses=0,outsideEngineeringClasses=0,specialistPlanClasses=0,unassignedClasses=0;
 // Maintenance scope of classes without assemblies: a basis per class, merged into the class's maintenanceScope.
 const bases=new Map<string,Obj>(Object.entries((raw.scope?.bases||{}) as Record<string,Obj>));
 const scoped=new Map<string,string>(Object.entries((raw.scope?.classes||{}) as Record<string,string>));
 for(const [k,b] of bases){
  if(!/^[A-Z_]{3,40}$/.test(k))err('Scope basis '+k+': invalid code');
  if(!(SCOPE_MODES as readonly string[]).includes(s(b.mode)))err('Scope basis '+k+': mode must be OUTSIDE_ENGINEERING or SPECIALIST_PLAN');
  if(s(b.name).length<5||s(b.managedBy).length<10||s(b.reason).trim().length<40||s(b.reason).length>800)err('Scope basis '+k+': name, managed-by and a reason of 40 to 800 characters are required');
 }
 const usedScope=new Set<string>();
 for(const f of raw.classFiles){
  f.classes=f.classes.map(c=>{
   const b=scoped.get(s(c.code)),basis=b?bases.get(b):undefined;
   if(!b)return c;
   usedScope.add(s(c.code));
   if(!basis){err(s(c.code)+': unknown scope basis '+b);return c;}
   return {...c,maintenanceScope:{...(c.maintenanceScope||{}),scope:s(basis.mode)==='SPECIALIST_PLAN'?'SPECIALIST_PLAN':'OUTSIDE_ENGINEERING_MAINTENANCE',basisCode:b,basisName:s(basis.name),managedBy:s(basis.managedBy),reason:s(basis.reason)}};
  });
 }
 for(const f of raw.classFiles){
  if(!categories.has(f.category))err('Class file '+f.category+': unknown category');
  for(const c of f.classes){
   const code=s(c.code);
   if(!CLASS_CODE.test(code)||classCodes.has(code)){err('Class '+code+': invalid or duplicate code');continue;}
   classCodes.add(code);
   if(c.categoryCode!==f.category)err(code+': listed in '+f.category+' but belongs to '+c.categoryCode);
   if(!groups.has(s(c.groupCode))||!subcats.has(s(c.subcategoryCode))||s(subcats.get(s(c.subcategoryCode))?.categoryCode)!==c.categoryCode)err(code+': group, category or subcategory does not match');
   if(s(c.name).length<2)err(code+': name required');
   for(const p of Array.isArray(c.profiles)?c.profiles:[])if(!profiles.has(p))err(code+': unknown profile '+p);
   const attrs=new Set(Array.isArray(c.attributes)?c.attributes:[]);
   for(const a of attrs)if(!attributes.has(a as string))err(code+': unknown attribute '+a);
   for(const a of Array.isArray(c.specificAttributes)?c.specificAttributes:[])if(!attrs.has(a))err(code+': specific attribute '+a+' is not in its attributes');
   if(c.engineeringAssetCode!==undefined){if(!assetCodes.has(s(c.engineeringAssetCode)))err(code+': unknown engineering asset '+c.engineeringAssetCode);else linkedClasses++;}
   if(!c.maintenanceScope||typeof c.maintenanceScope!=='object')err(code+': maintenance scope required');
   // Every class is accounted for: mapped assemblies, one whole-asset assembly type, or a recorded scope basis.
   const scope=(c.maintenanceScope||{}) as Obj,whole=s(scope.wholeAssetMaintenanceTypeCode),nAsm=arr(c.assemblies).length;
   if(whole){
    if(!candidateCodes.has(whole))err(code+': unknown whole-asset assembly type '+whole);
    if(nAsm)err(code+': a whole-asset class cannot also map assemblies');
    if(s(scope.scope)!=='WHOLE_ASSET')err(code+': whole-asset type requires the WHOLE_ASSET scope');
    wholeAssetClasses++;
   }else if(nAsm)classesWithAssemblies++;
   else if(s(scope.scope)==='OUTSIDE_ENGINEERING_MAINTENANCE')outsideEngineeringClasses++;
   else if(s(scope.scope)==='SPECIALIST_PLAN')specialistPlanClasses++;
   else{unassignedClasses++;err(code+': no assemblies, whole-asset type or scope basis; add it to class-maintenance-scope.json');}
   if((nAsm||whole)&&scoped.has(code))err(code+': has assemblies or a whole-asset type; remove it from class-maintenance-scope.json');
   for(const m of arr(c.assemblies)){
    mappings++;
    if(!s(m.code)||mappingCodes.has(s(m.code)))err(code+': mapping code missing or duplicate '+m.code);mappingCodes.add(s(m.code));
    if(!candidateCodes.has(s(m.assemblyCode))&&!authoredCodes.has(s(m.assemblyCode)))err(code+': unknown assembly '+m.assemblyCode);
    if(m.executionAuthorized===true)err(s(m.code)+': must not authorize execution');
   }
  }
  const json=canon(f.classes);
  parts.push({code:PART.classes(f.category),json,sha256:sha(json),summary:{}});
 }
 if(raw.classFiles.length!==new Set(raw.classFiles.map(f=>f.category)).size)err('A category has more than one class file');
 for(const c of scoped.keys())if(!usedScope.has(c))err('Scope: unknown class '+c);
 const taxJson=canon(t),catJson=canon(cat);
 parts.push({code:PART.taxonomy,json:taxJson,sha256:sha(taxJson),summary:{}},{code:PART.catalogue,json:catJson,sha256:sha(catJson),summary:{}});
 if(raw.preview){const j=canon(raw.preview);parts.push({code:PART.preview,json:j,sha256:sha(j),summary:{}});}
 // Proposed class links: each class once, to a known asset type, only for a class not already linked in the source.
 let proposals=0;
 if(raw.proposals){
  const linkedInSource=new Map(raw.classFiles.flatMap(f=>f.classes.map(c=>[s(c.code),s(c.engineeringAssetCode)] as const)));
  const seen=new Set<string>();
  for(const p of arr(raw.proposals.proposals)){
   const cc=s(p.classCode),ac=s(p.assetCode),r=s(p.reason).trim();
   if(!classCodes.has(cc))err('Link proposal: unknown class '+cc);
   else if(linkedInSource.get(cc))err('Link proposal: class '+cc+' is already linked');
   if(!assetCodes.has(ac))err('Link proposal '+cc+': unknown asset type '+ac);
   if(!(LINK_CONFIDENCE as readonly string[]).includes(s(p.confidence)))err('Link proposal '+cc+': confidence must be high or medium');
   if(r.length<20||r.length>400)err('Link proposal '+cc+': reason of 20 to 400 characters required');
   if(seen.has(cc))err('Link proposal '+cc+': listed twice');
   seen.add(cc);proposals++;
  }
  const j=canon({note:s(raw.proposals.note),proposals:arr(raw.proposals.proposals)});parts.push({code:PART.proposals,json:j,sha256:sha(j),summary:{}});
 }
 for(const p of parts)if(gzipSync(Buffer.from(p.json,'utf8'),{level:9}).toString('base64').length>MAX_PART_PACKED)err(p.code+': too large for one database part; split it');
 parts.sort((a,b)=>a.code.localeCompare(b.code));
 candidateSummaries.sort((a,b)=>a.code.localeCompare(b.code));
 const statistics={groups:groups.size,categories:categories.size,subcategories:subcats.size,attributeDomains:domains.size,attributes:attributes.size,profiles:profiles.size,classes:classCodes.size,classAssemblyMappings:mappings,classesLinkedToEngineeringAssets:linkedClasses,classesWithAssemblies,wholeAssetClasses,outsideEngineeringClasses,specialistPlanClasses,unassignedClasses,
  standardTypes:candidateCodes.size,standardActivities:cActs,standardTasks:cTasks,standardNotApplicable:cNa,riskProfiles:risks.size,hazardProfiles:hazards.size,technicalFamilies:families.size,referenceActivities:arr(raw.preview?.activities).length,classLinkProposals:proposals,
  ...(raw.depth?{standardDepthRevision:s(raw.depth.revision),standardFailureModes:Number(raw.depth.failureModes)||0,standardSteps:Number(raw.depth.steps)||0,standardRisks:Number(raw.depth.risks)||0,standardMitigations:Number(raw.depth.mitigations)||0,standardIntolerableResidual:Number(raw.depth.intolerableResidual)||0}:{})};
 return {parts,candidates:candidateSummaries,classCategories:raw.classFiles.map(f=>f.category).sort(),statistics,errors,warnings};
}
