import { HttpError, isObj, str } from './core';

export type MaturityCriterion = { code:string; themeCode:string; stage:string; title:string; question:string; guidance:string; evidenceExamples:string; visualGuidance:string; references:unknown[]; levels:Array<{level:number;description:string}>; /** Section types it is for; none means every section. */ sectionTypes?:string[] };
export type MaturityProgram = { code:string; name:string; contentStatus:string; stages:Array<{code:string;name:string}>; themes:Array<{code:string;name:string;description?:string}>; criteria:MaturityCriterion[] };
export type MaturityCatalog = { formatVersion:number; version:string; status:string; description:string; programs:MaturityProgram[] };
export type MaturityResult = { criterionCode:string; status:'assessed'|'na'; score:number|null; explanation:string; interview:string; finding:string; naReason:string; attachments:Array<{id:string;name:string}>; links:Array<{type:string;id:string}>; assessedBy:string; assessedAt:string; /** The answer of the section itself, before the assessor scores. */ self?:{status:string;score:number|null;naReason:string;by?:string;at?:string}; /** Taken over from an earlier assessment and not confirmed yet. */ copied?:boolean };

const field=(v:unknown,n:number,label:string,required=false)=>{const s=str(v).trim();if((required&&!s)||s.length>n)throw new HttpError(400,`${label} ${required?'is required and ':''}must be at most ${n} characters.`);return s;};
const arr=(v:unknown)=>Array.isArray(v)?v:[];
const code=(v:unknown,label:string)=>{const s=field(v,120,label,true);if(!/^[A-Za-z0-9_.-]+$/.test(s))throw new HttpError(400,`Invalid ${label}.`);return s;};
export function parseMaturityCatalog(raw:unknown):MaturityCatalog {
 const root=typeof raw==='string'?JSON.parse(raw):raw;if(!isObj(root)||root.formatVersion!==1)throw new HttpError(400,'Use maturity catalog format version 1.');
 const version=field(root.version,80,'Catalog version',true),status=field(root.status,40,'Catalog status',true),description=field(root.description,1000,'Catalog description');
 const source=arr(root.programs);if(!source.length||source.length>100)throw new HttpError(400,'Provide 1–100 maturity programs.');
 const seen=new Set<string>(),allCriteria=new Set<string>();
 const programs=source.map((item):MaturityProgram=>{
  if(!isObj(item))throw new HttpError(400,'Invalid maturity program.');const programCode=code(item.code,'program code');if(seen.has(programCode))throw new HttpError(400,'Duplicate program '+programCode);seen.add(programCode);
  const name=field(item.name,180,'Program name',true),contentStatus=field(item.contentStatus,40,'Content status',true);
  const stages=arr(item.stages).map(x=>{if(!isObj(x))throw new HttpError(400,'Invalid program stage.');return {...x,code:code(x.code,'stage code'),name:field(x.name,160,'Stage name',true)};});
  const themes=arr(item.themes).map(x=>{if(!isObj(x))throw new HttpError(400,'Invalid theme.');return {...x,code:code(x.code,'theme code'),name:field(x.name,180,'Theme name',true),...(x.description===undefined?{}:{description:field(x.description,400,'Theme description')})};});
  if(!stages.length||!themes.length||stages.length>30||themes.length>200||new Set(stages.map(x=>x.code)).size!==stages.length||new Set(themes.map(x=>x.code)).size!==themes.length)throw new HttpError(400,'Each program needs uniquely coded stages and themes.');
  const criteria=arr(item.criteria).map((x):MaturityCriterion=>{
   if(!isObj(x))throw new HttpError(400,'Invalid criterion.');const criterionCode=code(x.code,'criterion code');if(allCriteria.has(criterionCode))throw new HttpError(400,'Duplicate criterion '+criterionCode);allCriteria.add(criterionCode);
   const themeCode=code(x.themeCode,'criterion theme'),stage=code(x.stage,'criterion stage');
   if(!themes.some(t=>t.code===themeCode)||!stages.some(s=>s.code===stage))throw new HttpError(400,'Criterion '+criterionCode+' has an unknown theme or stage.');
   const levels=arr(x.levels).map(l=>{if(!isObj(l)||!Number.isInteger(l.level))throw new HttpError(400,'Invalid maturity level.');return {...l,level:Number(l.level),description:field(l.description,3000,'Level description',true)};});
   if(levels.length!==5||levels.some((l,i)=>l.level!==i+1))throw new HttpError(400,'Criterion '+criterionCode+' needs levels 1 through 5 in order.');
   if(arr(x.references).length>40)throw new HttpError(400,'A criterion can have at most 40 references.');
   const types=arr(x.sectionTypes).map(t=>code(t,'section type'));if(types.length>40)throw new HttpError(400,'A criterion can have at most 40 section types.');
   return {...x,...(x.sectionTypes===undefined?{}:{sectionTypes:[...new Set(types)]}),code:criterionCode,themeCode,stage,title:field(x.title,240,'Criterion title',true),question:field(x.question,2000,'Assessment question',true),guidance:field(x.guidance,4000,'Guidance',true),evidenceExamples:field(x.evidenceExamples,2000,'Evidence examples',true),visualGuidance:field(x.visualGuidance,1500,'Visual guidance'),references:arr(x.references),levels};
  });
  if(criteria.length>2000)throw new HttpError(400,'A program can have at most 2,000 criteria per release.');
  return {...item,code:programCode,name,contentStatus,stages,themes,criteria};
 });
 return {...root,formatVersion:1,version,status,description,programs};
}

/** The program as a section of this type is assessed on it: the shared criteria and those for its type. */
export function programForSection(program:MaturityProgram,type:string):MaturityProgram{return {...program,criteria:program.criteria.filter(c=>!c.sectionTypes?.length||c.sectionTypes.includes(type))};}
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
 return {score:score===null?null:Math.round(score*100)/100,index:score===null?null:Math.round(score*20*100)/100,total:program.criteria.length,completed,complete:program.criteria.length>0&&completed===program.criteria.length&&assessed>0,themes};
}
export function validateMaturitySubmission(program:MaturityProgram,results:MaturityResult[],baseline:boolean){
 const known=new Set(program.criteria.map(c=>c.code)),seen=new Set<string>();
 for(const r of results){if(!known.has(r.criterionCode)||seen.has(r.criterionCode)||!['assessed','na'].includes(r.status))throw new HttpError(400,'Assessment contains an invalid or duplicate criterion.');seen.add(r.criterionCode);if(r.status==='assessed'&&(!Number.isInteger(r.score)||Number(r.score)<1||Number(r.score)>5))throw new HttpError(400,'Each assessed criterion needs a level from 1 to 5.');}
 const score=maturityScore(program,results);if(!score.complete)throw new HttpError(400,'Complete each criterion or record why it is not applicable.');
 for(const r of results){if(r.status==='na'&&!r.naReason.trim())throw new HttpError(400,'Give a reason for each not-applicable criterion.');if(!baseline&&r.status==='assessed'&&!maturityEvidencePresent(r))throw new HttpError(400,'Add evidence to each assessed criterion before submitting.');}
 return score;
}
