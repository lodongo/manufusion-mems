import { HttpError, isObj, str } from './core';
import { STANDARD_KINDS, type Reference, type Standard } from '../src/shared/maturityStandards';
import { percentOf } from '../src/shared/maturity';
import type { Point } from '../src/shared/maturityChecklist';

export type MaturityObjective = { code:string; themeCode:string; title:string; description:string };
/** What good looks like: notes, steps, photos from public/maturity, and MEMS screens. */
export type MaturityGuide = { notes:string; steps:string[]; photos:Array<{file:string;caption:string;/** Whose picture it is, under which license, and where it was found. */credit?:string;license?:string;source?:string}>; screens:Array<{path:string;caption:string}>; /** Free reading outside MEMS, shown to everybody. */sources?:Array<{title:string;publisher:string;url:string}> };

export type MaturityCriterion = { code:string; themeCode:string; stage:string; title:string; question:string; guidance:string; evidenceExamples:string; visualGuidance:string; references:Reference[]; objectiveCode?:string; /** Points that show what is done and what is left. */ checklist?:Point[]; guide?:MaturityGuide; /** Where MEMS holds the answer. */ links?:Array<{label:string;path:string}>; /** Industries it is for, as chosen at registration; none means every one. */ industries?:string[]; levels:Array<{level:number;description:string}>; /** How it is tested: what to sample, and what must pass. */ test?:string; /** KPIs of the library that it moves, such as SAF04. */ kpis?:string[]; /** While it is below level 3, the next stage stays closed. */ critical?:boolean; /** Departments it is for; none means every one. Only MEMS decides it for its own criteria. */ sectionTypes?:string[]; /** Equipment it is about, such as HYD; asked only where that equipment is. */ systems?:string[] };
export type MaturityProgram = { code:string; name:string; contentStatus:string; /** Stages whose content is complete, while others are not yet. */ readyStages?:string[]; stages:Array<{code:string;name:string}>; themes:Array<{code:string;name:string;description?:string}>; objectives?:MaturityObjective[]; criteria:MaturityCriterion[] };
export type MaturityCatalog = { formatVersion:number; version:string; status:string; description:string; standards?:Standard[]; /** Departments that a criterion can be for. A retired one is not offered any more. */ workTypes?:Array<{code:string;name:string;description?:string;retired?:boolean}>; /** Kinds of equipment that a cost center may not have. */ systems?:Array<{code:string;name:string;description:string}>; programs:MaturityProgram[] };
export type MaturityResult = { criterionCode:string; status:'assessed'|'na'; score:number|null; explanation:string; interview:string; finding:string; naReason:string; attachments:Array<{id:string;name:string}>; links:Array<{type:string;id:string}>; assessedBy:string; assessedAt:string; /** The answer of the section itself, before the assessor scores. */ self?:{status:string;score:number|null;naReason:string;by?:string;at?:string}; /** Taken over from an earlier assessment and not confirmed yet. */ copied?:boolean };

const field=(v:unknown,n:number,label:string,required=false)=>{const s=str(v).trim();if((required&&!s)||s.length>n)throw new HttpError(400,`${label} ${required?'is required and ':''}must be at most ${n} characters.`);return s;};
const arr=(v:unknown)=>Array.isArray(v)?v:[];
const code=(v:unknown,label:string)=>{const s=field(v,120,label,true);if(!/^[A-Za-z0-9_.-]+$/.test(s))throw new HttpError(400,`Invalid ${label}.`);return s;};
const list=<T,>(v:unknown,max:number,label:string,one:(x:Record<string,unknown>)=>T):T[]=>{const l=arr(v);if(l.length>max||l.some(x=>!isObj(x)))throw new HttpError(400,`${label}: at most ${max} entries, each an object.`);return l.map(x=>one(x as Record<string,unknown>));};
/** A page of MEMS, never an address outside it. */
const page=(v:unknown,label:string)=>{const s=field(v,200,label,true);if(!/^[a-z0-9_]+(\/[A-Za-z0-9_.-]+)*$/.test(s))throw new HttpError(400,`${label} must be a MEMS page, such as maturity/actions.`);return s;};
/** A public page outside MEMS. */
const outside=(v:unknown,label:string,required=true)=>{const s=field(v,300,label,required);if(s&&!/^https:\/\/[^\s"'<>]+$/.test(s))throw new HttpError(400,`${label} starts with https://.`);return s;};
const INDUSTRY=/^IND-[A-V](-\d{3,4})?$/;
const industriesOf=(v:unknown)=>{const l=[...new Set(arr(v).map(str))];if(l.length>450||l.some(x=>!INDUSTRY.test(x)))throw new HttpError(400,'Industries use the MEMS codes, such as IND-C or IND-C-012.');return l;};
const kpisOf=(v:unknown,criterion:string)=>{const l=[...new Set(arr(v).map(str))];if(l.length>8||l.some(k=>!/^[A-Z]{3}\d{2}$/.test(k)))throw new HttpError(400,`KPIs of ${criterion}: at most 8 codes of the KPI library, such as SAF04.`);return l;};
function detailsOf(x:Record<string,unknown>,criterion:string){
 const checklist=list(x.checklist,20,'Checklist of '+criterion,(p):Point=>({code:code(p.code,'checklist code'),text:field(p.text,300,'Checklist point',true),level:Number(p.level),action:field(p.action,300,'Action of a checklist point',true)}));
 if(checklist.some(p=>!Number.isInteger(p.level)||p.level<2||p.level>5)||new Set(checklist.map(p=>p.code)).size!==checklist.length)throw new HttpError(400,`Checklist of ${criterion}: each point has its own code and a level from 2 to 5.`);
 const g=isObj(x.guide)?x.guide:null,guide=g?{notes:field(g.notes,6000,'Guide notes'),steps:arr(g.steps).slice(0,20).map(s=>field(s,600,'Guide step',true)),photos:list(g.photos,12,'Guide photos',p=>{const file=field(p.file,160,'Photo file',true);if(!/^[a-z0-9_-]+(\/[a-z0-9_-]+)*\.(webp|jpg|png)$/.test(file))throw new HttpError(400,'Photos are files in public/maturity, such as 5s/marked-place.webp.');const credit=field(p.credit,120,'Photo credit'),license=field(p.license,120,'Photo license'),source=outside(p.source,'Photo source',false);if((credit||license||source)&&!(credit&&license&&source))throw new HttpError(400,`${file}: give credit, license and source together.`);return {file,caption:field(p.caption,300,'Photo caption',true),...(credit?{credit,license,source}:{})};}),screens:list(g.screens,12,'MEMS screens',p=>({path:page(p.path,'MEMS screen'),caption:field(p.caption,300,'Screen caption',true)})),...(g.sources===undefined?{}:{sources:list(g.sources,6,'Sources',x=>({title:field(x.title,160,'Title of a source',true),publisher:field(x.publisher,120,'Publisher of a source',true),url:outside(x.url,'Address of a source')}))})}:null;
 const links=list(x.links,8,'MEMS links of '+criterion,l=>({label:field(l.label,120,'Link label',true),path:page(l.path,'Link')}));
 return {...(checklist.length?{checklist}:{}),...(guide?{guide}:{}),...(links.length?{links}:{}),...(x.test===undefined?{}:{test:field(x.test,600,'Test of '+criterion)}),...(x.kpis===undefined?{}:{kpis:kpisOf(x.kpis,criterion)}),...(x.industries===undefined?{}:{industries:industriesOf(x.industries)})};
}
const referencesOf=(v:unknown,criterion:string)=>list(v,40,'References of '+criterion,(r):Reference=>{const clause=field(r.clause,30,'Clause');if(clause&&!/^[A-Za-z0-9.-]+$/.test(clause))throw new HttpError(400,`References of ${criterion}: give the clause as a number, such as 8.5.1.`);return {standard:code(r.standard,'standard code'),clause,note:field(r.note,400,'Reference note')};});
const standardsOf=(v:unknown)=>{const l=list(v,600,'Standards',(s):Standard=>{const kind=str(s.kind) as Standard['kind'],url=field(s.url,300,'Address of a standard');if(!Object.prototype.hasOwnProperty.call(STANDARD_KINDS,kind))throw new HttpError(400,'Unknown kind of standard.');if(url&&!/^https:\/\//.test(url))throw new HttpError(400,'The address of a standard starts with https://.');return {code:code(s.code,'standard code'),name:field(s.name,120,'Standard name',true),publisher:field(s.publisher,120,'Publisher',true),kind,topic:field(s.topic,200,'Topic',true),url,clauses:arr(s.clauses).slice(0,60).map(c=>field(c,10,'Clause',true)),...(s.industries===undefined?{}:{industries:industriesOf(s.industries)}),checkedOn:/^\d{4}-\d{2}-\d{2}$/.test(str(s.checkedOn))?str(s.checkedOn):''};});if(new Set(l.map(s=>s.code)).size!==l.length)throw new HttpError(400,'Each standard needs its own code.');return l;};
const namesOf=(v:unknown,max:number,label:string)=>{const l=list(v,max,label+'s',t=>({code:str(t.code),name:field(t.name,60,label,true),description:field(t.description,300,'Description'),...(t.retired===true?{retired:true}:{})}));if(l.some(t=>!/^[A-Z0-9_]{2,20}$/.test(t.code))||new Set(l.map(t=>t.code)).size!==l.length)throw new HttpError(400,`${label}: each one needs its own code, 2 to 20 letters or digits.`);if(new Set(l.map(t=>t.name.toLowerCase())).size!==l.length)throw new HttpError(400,`${label}: each one needs its own name.`);return l;};
export function parseMaturityCatalog(raw:unknown):MaturityCatalog {
 const root=typeof raw==='string'?JSON.parse(raw):raw;if(!isObj(root)||(root.formatVersion!==1&&root.formatVersion!==2))throw new HttpError(400,'Use maturity catalog format version 2.');
 const version=field(root.version,80,'Catalog version',true),status=field(root.status,40,'Catalog status',true),description=field(root.description,1000,'Catalog description');
 const source=arr(root.programs);if(!source.length||source.length>100)throw new HttpError(400,'Provide 1–100 maturity programs.');
 const seen=new Set<string>(),allCriteria=new Set<string>();
 const programs=source.map((item):MaturityProgram=>{
  if(!isObj(item))throw new HttpError(400,'Invalid maturity program.');const programCode=code(item.code,'program code');if(seen.has(programCode))throw new HttpError(400,'Duplicate program '+programCode);seen.add(programCode);
  const name=field(item.name,180,'Program name',true),contentStatus=field(item.contentStatus,40,'Content status',true);
  const stages=arr(item.stages).map(x=>{if(!isObj(x))throw new HttpError(400,'Invalid program stage.');return {...x,code:code(x.code,'stage code'),name:field(x.name,160,'Stage name',true)};});
  const themes=arr(item.themes).map(x=>{if(!isObj(x))throw new HttpError(400,'Invalid theme.');return {...x,code:code(x.code,'theme code'),name:field(x.name,180,'Theme name',true),...(x.description===undefined?{}:{description:field(x.description,400,'Theme description')})};});
  if(!stages.length||!themes.length||stages.length>30||themes.length>200||new Set(stages.map(x=>x.code)).size!==stages.length||new Set(themes.map(x=>x.code)).size!==themes.length)throw new HttpError(400,'Each program needs uniquely coded stages and themes.');
  const readyStages=[...new Set(arr(item.readyStages).map(str))];if(readyStages.some(s=>!stages.some(x=>x.code===s)))throw new HttpError(400,`${programCode}: a complete stage does not exist.`);
  const objectives=list(item.objectives,600,'Objectives',o=>({code:code(o.code,'objective code'),themeCode:code(o.themeCode,'objective theme'),title:field(o.title,240,'Objective title',true),description:field(o.description,600,'Objective description')}));
  if(new Set(objectives.map(o=>o.code)).size!==objectives.length||objectives.some(o=>!themes.some(t=>t.code===o.themeCode)))throw new HttpError(400,`Objectives of ${programCode} need their own codes and a known theme.`);
  const criteria=arr(item.criteria).map((x):MaturityCriterion=>{
   if(!isObj(x))throw new HttpError(400,'Invalid criterion.');const criterionCode=code(x.code,'criterion code');if(allCriteria.has(criterionCode))throw new HttpError(400,'Duplicate criterion '+criterionCode);allCriteria.add(criterionCode);
   const themeCode=code(x.themeCode,'criterion theme'),stage=code(x.stage,'criterion stage');
   if(!themes.some(t=>t.code===themeCode)||!stages.some(s=>s.code===stage))throw new HttpError(400,'Criterion '+criterionCode+' has an unknown theme or stage.');
   const objectiveCode=str(x.objectiveCode);if(objectiveCode&&!objectives.some(o=>o.code===objectiveCode&&o.themeCode===themeCode))throw new HttpError(400,'Criterion '+criterionCode+' has an objective of another theme, or an unknown one.');
   const levels=arr(x.levels).map(l=>{if(!isObj(l)||!Number.isInteger(l.level))throw new HttpError(400,'Invalid maturity level.');return {...l,level:Number(l.level),description:field(l.description,3000,'Level description',true)};});
   if(levels.length!==5||levels.some((l,i)=>l.level!==i+1))throw new HttpError(400,'Criterion '+criterionCode+' needs levels 1 through 5 in order.');
   if(x.critical!==undefined&&typeof x.critical!=='boolean')throw new HttpError(400,'Criterion '+criterionCode+': critical is true or false.');
   const types=arr(x.sectionTypes).map(t=>code(t,'section type'));if(types.length>40)throw new HttpError(400,'A criterion can have at most 40 departments.');const systems=arr(x.systems).map(t=>code(t,'kind of equipment'));if(systems.length>10)throw new HttpError(400,'A criterion can have at most 10 kinds of equipment.');
   return {...x,...(x.sectionTypes===undefined?{}:{sectionTypes:[...new Set(types)]}),...(x.systems===undefined?{}:{systems:[...new Set(systems)]}),code:criterionCode,themeCode,stage,title:field(x.title,240,'Criterion title',true),question:field(x.question,2000,'Assessment question',true),guidance:field(x.guidance,4000,'Guidance',true),evidenceExamples:field(x.evidenceExamples,2000,'Evidence examples',true),visualGuidance:field(x.visualGuidance,1500,'Visual guidance'),references:referencesOf(x.references,criterionCode),...detailsOf(x,criterionCode),...(objectiveCode?{objectiveCode}:{}),levels};
  });
  if(criteria.length>2000)throw new HttpError(400,'A program can have at most 2,000 criteria per release.');
  return {...item,code:programCode,name,contentStatus,stages,themes,...(objectives.length?{objectives}:{}),...(item.readyStages===undefined?{}:{readyStages}),criteria};
 });
 return {...root,formatVersion:root.formatVersion,version,status,description,...(root.standards===undefined?{}:{standards:standardsOf(root.standards)}),...(root.workTypes===undefined?{}:{workTypes:namesOf(root.workTypes,40,'Department')}),...(root.systems===undefined?{}:{systems:namesOf(root.systems,60,'Equipment')}),programs};
}

/** The criteria that count here: the shared ones, those for this type of work, and of these the ones for the industry of the organization. */
/** What counts in one cost center: for its department, its industry and the equipment that it has. */
export function programForSection(program:MaturityProgram,type:string,industry='',without:readonly string[]=[]):MaturityProgram{return {...program,criteria:program.criteria.filter(c=>(!c.systems?.length||c.systems.some(s=>!without.includes(s)))&&(!c.sectionTypes?.length||c.sectionTypes.includes(type))&&(!c.industries?.length||c.industries.some(i=>industry===i||industry.startsWith(i+'-'))))};}
/** What a program holds, in numbers. */
export interface ContentCount { stages:number; themes:number; criteria:number; critical:number }
export const countContent=(p:MaturityProgram):ContentCount=>({stages:new Set(p.criteria.map(c=>c.stage)).size,themes:new Set(p.criteria.map(c=>c.themeCode)).size,criteria:p.criteria.length,critical:p.criteria.filter(c=>c.critical).length});
/** The program without its references, which only MEMS sees. */
export const withoutReferences=(program:MaturityProgram):MaturityProgram=>({...program,criteria:program.criteria.map(c=>({...c,references:[]}))});

export interface CatalogCheck {errors:string[];notes:string[]}
const plain=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
/** What the format alone does not show: repeated texts, unknown codes, and what a finished program still needs. */
export function checkCatalog(catalog:MaturityCatalog,industries?:Set<string>,kpis?:{has(code:string):boolean}):CatalogCheck{
 const errors:string[]=[],notes:string[]=[],standards=new Set((catalog.standards??[]).map(s=>s.code)),types=new Set((catalog.workTypes??[]).map(t=>t.code)),systems=new Set((catalog.systems??[]).map(s=>s.code)),seen=new Map<string,string>(),texts=new Map<string,string>();
 const once=(map:Map<string,string>,value:string,at:string,what:string)=>{const k=plain(value),was=map.get(k);if(was)errors.push(`${at}: the same ${what} as ${was}.`);else map.set(k,at);};
 for(const p of catalog.programs){const done=p.contentStatus!=='starter',ready=new Set(done?p.stages.map(s=>s.code):p.readyStages??[]);for(const s of p.stages)if(ready.has(s.code))for(const t of p.themes)if(!done&&p.criteria.filter(c=>c.stage===s.code&&c.themeCode===t.code).length<3)errors.push(`${p.code}: fewer than 3 criteria for ${t.name} in stage ${s.name}.`);for(const s of p.stages)if(done&&!p.criteria.some(c=>c.stage===s.code))errors.push(`${p.code}: no criterion in stage ${s.name}.`);for(const t of p.themes)if(done&&!p.criteria.some(c=>c.themeCode===t.code))errors.push(`${p.code}: no criterion in theme ${t.name}.`);
  for(const o of p.objectives??[])if(!p.criteria.some(c=>c.objectiveCode===o.code))errors.push(`${o.code}: no criterion for this objective.`);
  for(const c of p.criteria){once(seen,c.title,c.code,'title');once(texts,c.question,c.code,'question');if(new Set(c.levels.map(l=>plain(l.description))).size!==5)errors.push(`${c.code}: two levels say the same.`);
   for(const r of c.references)if(!standards.has(r.standard))errors.push(`${c.code}: standard ${r.standard} is not in the register.`);for(const t of c.sectionTypes??[])if(types.size&&!types.has(t))errors.push(`${c.code}: department ${t} does not exist.`);for(const s of c.systems??[])if(!systems.has(s))errors.push(`${c.code}: equipment ${s} does not exist.`);if(industries)for(const i of c.industries??[])if(!industries.has(i))errors.push(`${c.code}: industry ${i} does not exist.`);
   if((c.references.length&&/["“”]/.test(c.references.map(r=>r.note).join(''))))errors.push(`${c.code}: a reference note quotes. Say it in your own words.`);
   if(kpis)for(const k of c.kpis??[])if(!kpis.has(k))errors.push(`${c.code}: KPI ${k} is not in the library.`);
   if(!ready.has(c.stage))continue;if(!c.test)errors.push(`${c.code}: no test.`);if(!c.kpis?.length)errors.push(`${c.code}: no KPI.`);if(!c.objectiveCode)errors.push(`${c.code}: no objective.`);if(!c.references.length)errors.push(`${c.code}: no reference.`);if((c.checklist?.length??0)<3)errors.push(`${c.code}: fewer than 3 checklist points.`);if(!c.guide?.notes)errors.push(`${c.code}: no guide.`);if(!c.guide?.photos.length)notes.push(`${c.code}: no photo in the guide.`);}}
 for(const s of catalog.standards??[])if(!s.checkedOn)notes.push(`${s.name}: the edition is not confirmed yet.`);return {errors,notes};
}
/** Answers that the assessor has scored. */
export const scoredResults=(results:MaturityResult[])=>results.filter(r=>(r.status==='assessed'||r.status==='na')&&!r.copied);
export const MATURITY_FREQUENCIES=['weekly','monthly','quarterly','half_yearly','yearly'] as const;
export function nextMaturityDate(anchor:string,frequency:string,index:number):string {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(anchor)||!Number.isInteger(index)||index<0||!MATURITY_FREQUENCIES.includes(frequency as any))throw new HttpError(400,'Invalid assessment schedule.');
 const d=new Date(anchor+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==anchor)throw new HttpError(400,'Invalid assessment date.');
 if(frequency==='weekly'){d.setUTCDate(d.getUTCDate()+7*index);return d.toISOString().slice(0,10);}
 const months=frequency==='monthly'?1:frequency==='quarterly'?3:frequency==='half_yearly'?6:12,day=d.getUTCDate();
 d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months*index);d.setUTCDate(Math.min(day,new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()));return d.toISOString().slice(0,10);
}
export function maturityEvidencePresent(r:Pick<MaturityResult,'explanation'|'interview'|'attachments'|'links'>){return !!(r.explanation.trim()||r.interview.trim()||r.attachments.length||r.links.length);}
export function maturityScore(program:MaturityProgram,results:MaturityResult[]){
 const by=new Map(results.map(r=>[r.criterionCode,r])),themes=program.themes.map(t=>{
  const criteria=program.criteria.filter(c=>c.themeCode===t.code),answers=criteria.map(c=>by.get(c.code)).filter((x):x is MaturityResult=>!!x),rated=answers.filter(x=>x.status==='assessed'&&typeof x.score==='number');
  return {...t,total:criteria.length,completed:answers.length,assessed:rated.length,na:answers.filter(x=>x.status==='na').length,score:rated.length?rated.reduce((n,x)=>n+(x.score||0),0)/rated.length:null};
 });
 const included=themes.filter(t=>t.score!==null),score=included.length?included.reduce((n,t)=>n+(t.score||0),0)/included.length:null;
 const completed=themes.reduce((n,t)=>n+t.completed,0),assessed=themes.reduce((n,t)=>n+t.assessed,0);
 return {score:score===null?null:Math.round(score*100)/100,index:score===null?null:Math.round(percentOf(score)*100)/100,total:program.criteria.length,completed,complete:program.criteria.length>0&&completed===program.criteria.length&&assessed>0,themes};
}
export function validateMaturitySubmission(program:MaturityProgram,results:MaturityResult[],baseline:boolean){
 const known=new Set(program.criteria.map(c=>c.code)),seen=new Set<string>();
 for(const r of results){if(!known.has(r.criterionCode)||seen.has(r.criterionCode)||!['assessed','na'].includes(r.status))throw new HttpError(400,'Assessment contains an invalid or duplicate criterion.');seen.add(r.criterionCode);if(r.status==='assessed'&&(!Number.isInteger(r.score)||Number(r.score)<1||Number(r.score)>5))throw new HttpError(400,'Each assessed criterion needs a level from 1 to 5.');}
 const score=maturityScore(program,results);if(!score.complete)throw new HttpError(400,'Complete each criterion or record why it is not applicable.');
 for(const r of results){if(r.status==='na'&&!r.naReason.trim())throw new HttpError(400,'Give a reason for each not-applicable criterion.');if(!baseline&&r.status==='assessed'&&!maturityEvidencePresent(r))throw new HttpError(400,'Add evidence to each assessed criterion before submitting.');}
 return score;
}

/** Puts the programs, standards and types of work of a file into the master, under a new version that replaces the present one. */
export function mergeCatalog(now:MaturityCatalog,add:MaturityCatalog):MaturityCatalog{
 const join=<T extends {code:string}>(a:T[]=[],b:T[]=[])=>[...new Map([...a,...b].map(x=>[x.code,x] as const)).values()],was=new Map(now.programs.flatMap(p=>p.criteria.map(x=>[x.code,x] as const))),
  // A file that says nothing about departments or equipment leaves them as they are.
  kept=add.programs.map(p=>({...p,criteria:p.criteria.map(x=>{const old=was.get(x.code);return old?{...x,...(x.sectionTypes===undefined&&old.sectionTypes?{sectionTypes:old.sectionTypes}:{}),...(x.systems===undefined&&old.systems?{systems:old.systems}:{})}:x;})})),programs=join(now.programs,kept),starter=programs.some(p=>p.contentStatus==='starter'),[major,minor]=now.version.split('.').map(Number),version=Number.isInteger(major)&&Number.isInteger(minor)?`${major}.${minor+1}.0${starter?'-starter':''}`:'1.0.0',earlier=(now as unknown as {replaces?:string[]}).replaces;
 return {...now,formatVersion:2,version,...{replaces:[...(Array.isArray(earlier)?earlier:[]),now.version]},status:starter?'starter':'published',standards:join(now.standards,add.standards),workTypes:join(now.workTypes,add.workTypes),...(now.systems||add.systems?{systems:join(now.systems,add.systems)}:{}),programs} as MaturityCatalog;
}
