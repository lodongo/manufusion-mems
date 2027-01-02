import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {audit} from './audit';
import {github} from './adminOperations';
import {commitChecked,getDoc,HttpError,isObj,listDocs,nowIso,str} from './core';
import {staff} from './guards';
import {gunzipSync,gzipSync} from 'node:zlib';
import {INDUSTRY_CATEGORIES,INDUSTRY_SUBCATEGORIES} from './industryCatalog';
import {checkCatalog,mergeCatalog,parseMaturityCatalog,type MaturityCatalog} from './maturityCore';
import {entryStamp,kpiLibrary,type StoredEntry} from './hrRoleLibrary';

const CURRENT='maturity_catalogs/current';
const ROOT='maturity_catalog_releases';
const PATH='backend/maturityCatalog.json';
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
function parse(raw:unknown){try{return parseMaturityCatalog(raw);}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,'The catalog is not valid JSON or does not match the maturity format.');}}
const shipped=()=>parse(readFileSync(new URL('./maturityCatalog.json',import.meta.url),'utf8'));
export async function publishedMaturityCatalog():Promise<{catalog:MaturityCatalog;revision:string;updatedAt:string}> {
 const marker=await getDoc(CURRENT);if(!marker)throw new HttpError(409,'The maturity master has not been synchronized in MEMS Admin.');
 const revision=str(marker.data.revision);if(!/^[a-f0-9]{64}$/.test(revision))throw new HttpError(409,'Maturity catalog revision is invalid.');
 const rows=await listDocs(`${ROOT}/${revision}/programs`);
 if(rows.length!==Number(marker.data.programCount))throw new HttpError(503,'Maturity catalog is being synchronized. Try again.');
 const programs=rows.sort((a,b)=>Number(a.data.ordinal)-Number(b.data.ordinal)).map(d=>{const json=d.data.zip?gunzipSync(Buffer.from(str(d.data.zip),'base64')).toString('utf8'):str(d.data.json);if(digest(json)!==d.data.hash)throw new HttpError(503,'Maturity catalog integrity check failed.');return JSON.parse(json);});
 let metadata:Record<string,unknown>={};try{metadata=JSON.parse(str(marker.data.metadataJson)||'{}');}catch{throw new HttpError(503,'Maturity catalog metadata is invalid.');}
 return {catalog:parse({formatVersion:1,...metadata,version:marker.data.version,status:marker.data.status,description:marker.data.description,programs}),revision,updatedAt:str(marker.data.updatedAt)};
}
/** Public development health reports only master metadata, never organization data. */
export async function maturityMasterHealth(){
 const [current,mirror,source]=await Promise.all([publishedMaturityCatalog(),getDoc('hr_role_library/kpis'),import('./hrKpiMaster').then(x=>x.githubKpis())]);
 const actual=current.catalog.programs.find(p=>p.code==='MAT-PRG-TEA'),expected=shipped().programs.find(p=>p.code==='MAT-PRG-TEA');
 let entries:Record<string,unknown>={};try{const raw=JSON.parse(str(mirror?.data.entries)||'{}');if(isObj(raw))entries=raw;}catch{return {verified:false};}
 const codes=['MOR11','MOR12','MOR13','MOR14','MOR15'],present=codes.filter(k=>{const item=entries[k];if(!isObj(item)||!source.entries[k])return false;try{return entryStamp(item as unknown as StoredEntry)===entryStamp(source.entries[k]);}catch{return false;}}).length;
 const kpiMasterMatch=mirror?.data.githubMaster===true&&mirror.data.githubSha===source.sha;
 return {verified:!!actual&&!!expected&&digest(JSON.stringify(actual))===digest(JSON.stringify(expected))&&kpiMasterMatch&&present===codes.length,version:current.catalog.version,teamwork:{themes:actual?.themes.length??0,criteria:actual?.criteria.length??0},kpis:{present,expected:codes.length,githubMatch:kpiMasterMatch}};
}
export async function publishMaturityCatalog(catalog:MaturityCatalog,source:string,actor:string){
 const data=parse(catalog),encoded=JSON.stringify(data),revision=digest(encoded),release=`${ROOT}/${revision}`;
 if(data.programs.some(p=>p.code.startsWith('MAT-OWN-')))throw new HttpError(400,'MAT-OWN- codes are reserved for organization programs.');
 for(let i=0;i<data.programs.length;i+=40){
  const batch=data.programs.slice(i,i+40);const writes=[];
  for(let j=0;j<batch.length;j++){
   const p=batch[j],path=`${release}/programs/${p.code}`,json=JSON.stringify(p);
   // A long program is kept compressed, because one record holds at most 1 MB.
   const zip=Buffer.byteLength(json)>400_000?gzipSync(json).toString('base64'):'';if(zip.length>900_000)throw new HttpError(400,'Program '+p.code+' is too large; split it into two programs.');
   const old=await getDoc(path);if(old){if(old.data.hash!==digest(json))throw new HttpError(409,'Stored catalog version conflicts.');continue;}
   writes.push({path,data:{...(zip?{zip}:{json}),hash:digest(json),ordinal:i+j},precondition:{exists:false}});
  }
  if(writes.length&&!await commitChecked(writes))throw new HttpError(409,'Catalog synchronization conflicted. Retry.');
 }
 const rows=await listDocs(`${release}/programs`);if(rows.length!==data.programs.length)throw new HttpError(503,'Catalog synchronization is incomplete. Retry.');
 const old=await getDoc(CURRENT);if(str(old?.data.revision)===revision)return {revision,version:data.version,unchanged:true};
 const {programs:_programs,...metadata}=data;const metadataJson=JSON.stringify(metadata);if(Buffer.byteLength(metadataJson)>400_000)throw new HttpError(400,'Catalog metadata is too large.');
 const marker={revision,version:data.version,status:data.status,description:data.description,metadataJson,programCount:data.programs.length,source,updatedAt:nowIso(),updatedBy:actor};
 if(!await commitChecked([{path:CURRENT,data:marker,precondition:old?{updateTime:old.updateTime}:{exists:false}}]))throw new HttpError(409,'Another catalog update was published. Reload.');
 return {revision,version:data.version,unchanged:false};
}
/** First start, and later when this release says that it replaces the version in the database. A newer upload is never undone. */
export async function ensureMaturityMaster(){const now=await getDoc(CURRENT),next=shipped(),replaces=(next as unknown as {replaces?:unknown}).replaces;if(now&&!(Array.isArray(replaces)&&replaces.includes(now.data.version)))return;await publishMaturityCatalog(next,'bundled GitHub release','SYSTEM');}
async function githubCatalog(){
 const response=await fetch('https://api.github.com/repos/lodongo/manufusion-mems/contents/'+PATH+'?ref=develop',{headers:{Accept:'application/vnd.github+json','User-Agent':'MEMS-Maturity'}});
 if(!response.ok)throw new HttpError(503,'GitHub catalog could not be read. The database catalog remains available.');
 const body=await response.json() as {content?:string;sha?:string};if(!body.sha)throw new HttpError(503,'GitHub returned no maturity catalog.');
 let content=body.content;
 if(!content){const blob=await fetch('https://api.github.com/repos/lodongo/manufusion-mems/git/blobs/'+body.sha,{headers:{Accept:'application/vnd.github+json','User-Agent':'MEMS-Maturity'}});if(!blob.ok)throw new HttpError(503,'The GitHub maturity catalog could not be read.');content=((await blob.json()) as {content?:string}).content;}
 if(!content||content.length>42_000_000)throw new HttpError(400,'The GitHub maturity catalog exceeds the 30 MB limit.');
 return {catalog:parse(Buffer.from(content.replace(/\s/g,''),'base64').toString('utf8')),sha:body.sha};
}
const asJson=(c:MaturityCatalog)=>JSON.stringify(c,null,1)+'\n';
export const industryCodes=()=>new Set([...INDUSTRY_CATEGORIES,...INDUSTRY_SUBCATEGORIES].map(i=>i.code));
/** Names of the KPIs in the library, by code. */
// The offline content checker reads the checked-out GitHub file; the running app reads the synchronized library.
export const KPI_NAMES:ReadonlyMap<string,string>=new Map([...readFileSync(new URL('./roleCatalog/library/kpis.txt',import.meta.url),'utf8').matchAll(/^=([A-Z]{3}\d{2})\|(.+)$/gm)].map(m=>[m[1],m[2].trim()]));
export const kpiNameMap=async()=>new Map(Object.entries((await kpiLibrary()).kpis??{}).map(([key,entry])=>[key,entry.title]));
export const kpiNames=async(criteria:Array<{kpis?:string[]}>)=>{const names=await kpiNameMap();return Object.fromEntries([...new Set(criteria.flatMap(x=>x.kpis??[]))].map(k=>[k,names.get(k)??k]));};
const promptText=()=>readFileSync(new URL('./documentation/maturityContentPrompt.md',import.meta.url),'utf8');
type Admin={uid:string;actor:Parameters<typeof audit>[0][0]['actor'];meta:Parameters<typeof audit>[0][0]['meta'];body:Record<string,unknown>};
/** Saves a changed master in GitHub first and then in the database, and only when nobody changed it meanwhile. */
async function store(c:Admin,revision:string,next:MaturityCatalog,message:string,action:string,details:string){
 const {errors}=checkCatalog(next,industryCodes(),await kpiNameMap());if(errors.length)throw new HttpError(400,`${errors.length} points to correct first. ${errors.slice(0,8).join(' ')}`);
 const old=await githubCatalog();if(digest(JSON.stringify(old.catalog))!==revision)throw new HttpError(409,'GitHub and the database differ. Sync from GitHub before you change the master.');
 const written=await github<{content?:{sha?:string}}>(`/contents/${PATH}`,'PUT',{message,branch:'develop',sha:old.sha,content:Buffer.from(asJson(next)).toString('base64')});
 try{const result=await publishMaturityCatalog(next,'GitHub develop · '+str(written.content?.sha),c.uid);await audit([{category:'admin',action,actor:c.actor,meta:c.meta,details:[next.version,details].filter(Boolean).join(' · ')}]);return result;}
 catch{throw new HttpError(503,'The master was saved to GitHub, but database synchronization failed. Use Sync from GitHub to retry.');}
}
const currentFor=async(c:Admin)=>{const now=await publishedMaturityCatalog();if(str(c.body.revision)!==now.revision)throw new HttpError(409,'The master changed. Open this page again and repeat the change.');return now;};
/** The departments of a criterion after a change. None means every department, so adding to it changes nothing and removing leaves all others. */
export function departmentsAfter(now:readonly string[],how:string,chosen:readonly string[],all:readonly string[]):string[]{
 const next=how==='set'?[...chosen]:how==='add'?(now.length?[...new Set([...now,...chosen])]:[]):(now.length?now:all).filter(x=>!chosen.includes(x));
 if(how==='remove'&&!next.length)throw new HttpError(400,'A criterion would be left without a department, and then count for all. Set its departments instead.');return next.length===all.length?[]:all.filter(x=>next.includes(x));
}
export const maturityMasterRoutes={
 'POST /api/admin/maturity/status':[staff('admin.maturity.status','read',async()=>{const d=await getDoc(CURRENT);return {loaded:!!d,...(d?.data??{})};})],
 'POST /api/admin/maturity/sample':[staff('admin.maturity.sample','read',async()=>{const c=shipped();return {json:asJson({...c,version:'example',description:'Example structure; replace sample content before publication.',programs:c.programs.slice(0,1)})};})],
 'POST /api/admin/maturity/export':[staff('admin.maturity.export','read',async()=>{const x=await publishedMaturityCatalog();return {json:asJson(x.catalog),revision:x.revision};})],
 // What MEMS sees and organizations do not: every criterion with its references, the standards, and what is still missing.
 'POST /api/admin/maturity/content':[staff('admin.maturity.content','read',async c=>{
  const {catalog,revision}=await publishedMaturityCatalog(),kpis=await kpiNameMap(),check=checkCatalog(catalog,industryCodes(),kpis),names=new Map((catalog.standards??[]).map(s=>[s.code,s.name]));
  await audit([{category:'admin',action:'maturity.content.read',actor:c.actor,meta:c.meta,details:catalog.version}]);
  return {revision,version:catalog.version,standards:(catalog.standards??[]).map(s=>({...s,criteria:catalog.programs.reduce((n,p)=>n+p.criteria.filter(x=>x.references.some(r=>r.standard===s.code)).length,0)})),workTypes:(catalog.workTypes??[]).map(t=>({...t,criteria:catalog.programs.reduce((n,p)=>n+p.criteria.filter(x=>x.sectionTypes?.includes(t.code)).length,0)})),systems:catalog.systems??[],check:{errors:check.errors.slice(0,300),notes:check.notes.slice(0,300),errorCount:check.errors.length,noteCount:check.notes.length},
   programs:catalog.programs.map(p=>({code:p.code,name:p.name,contentStatus:p.contentStatus,themes:p.themes.length,objectives:p.objectives?.length??0,criteria:p.criteria.length})),
   criteria:catalog.programs.flatMap(p=>p.criteria.map(x=>({code:x.code,program:p.name,theme:p.themes.find(t=>t.code===x.themeCode)?.name??'',objective:p.objectives?.find(o=>o.code===x.objectiveCode)?.title??'',stage:p.stages.find(s=>s.code===x.stage)?.name??'',title:x.title,question:x.question,levels:x.levels,checklist:x.checklist??[],test:x.test??'',kpis:(x.kpis??[]).map(k=>`${k} ${kpis.get(k)??''}`.trim()),guide:x.guide??null,links:x.links??[],workTypes:x.sectionTypes??[],systems:x.systems??[],industries:x.industries??[],references:x.references.map(r=>({...r,name:names.get(r.standard)??r.standard}))})))};
 })],
 'POST /api/admin/maturity/prompt':[staff('admin.maturity.prompt','read',async()=>({text:promptText()}))],
 'POST /api/admin/maturity/sync':[staff('admin.maturity.sync','write',async c=>{const src=await githubCatalog(),result=await publishMaturityCatalog(src.catalog,'GitHub develop · '+src.sha,c.uid);await audit([{category:'admin',action:'maturity.catalog.sync',actor:c.actor,meta:c.meta,details:result.version+' · '+src.sha}]);return result;})],
 'POST /api/admin/maturity/upload':[staff('admin.maturity.upload','write',async c=>{
  const json=str(c.body.json);if(!json||Buffer.byteLength(json)>20_000_000)throw new HttpError(400,'Choose a maturity catalog JSON under 20 MB.');
  const incoming=parse(json),replace=c.body.replace===true;if(replace&&c.body.confirm!=='REPLACE MASTER')throw new HttpError(400,'Type REPLACE MASTER to confirm replacing the catalog.');
  const current=await publishedMaturityCatalog();
  if(str(c.body.revision)!==current.revision)throw new HttpError(409,'The catalog changed. Download the current master and try again.');
  // Standards and types of work in the file are added to the master, or replace those with the same code.
  const next=replace?incoming:mergeCatalog(current.catalog,incoming);
  return store(c,current.revision,next,'Update organization maturity master catalog','maturity.catalog.upload','');
 })], // The list of departments, and for which of them each criterion is. Organizations can only read both.
 'POST /api/admin/maturity/departments':[staff('admin.maturity.departments','write',async c=>{
  const {catalog,revision}=await currentFor(c),given=Array.isArray(c.body.departments)?c.body.departments:[],next=parse({...catalog,workTypes:given}),gone=(catalog.workTypes??[]).find(t=>!next.workTypes?.some(x=>x.code===t.code));
  if(!given.length)throw new HttpError(400,'Keep at least one department.');if(gone)throw new HttpError(409,`${gone.name} may be in use at an organization. Retire it instead of removing it.`);
  const was=new Map((catalog.workTypes??[]).map(t=>[t.code,JSON.stringify(t)])),changed=next.workTypes!.filter(t=>was.get(t.code)!==JSON.stringify(t)).map(t=>t.code+(t.retired?' retired':''));if(!changed.length)throw new HttpError(400,'Nothing changed.');
  return store(c,revision,{...mergeCatalog(catalog,{...catalog,programs:[]}),workTypes:next.workTypes},'Update the departments of the maturity master','maturity.catalog.departments',changed.join(', '));
 })],
 'POST /api/admin/maturity/relevance':[staff('admin.maturity.relevance','write',async c=>{
  const {catalog,revision}=await currentFor(c),codes=new Set(Array.isArray(c.body.codes)?c.body.codes.map(str):[]),how=str(c.body.how),all=(catalog.workTypes??[]).filter(t=>!t.retired).map(t=>t.code),chosen=[...new Set(Array.isArray(c.body.departments)?c.body.departments.map(str):[])];
  if(!codes.size||codes.size>2000)throw new HttpError(400,'Choose 1 to 2,000 criteria.');if(!['set','add','remove'].includes(how))throw new HttpError(400,'Choose what to do with the departments.');if(chosen.some(d=>!all.includes(d)))throw new HttpError(400,'Choose departments from the list.');if(how!=='set'&&!chosen.length)throw new HttpError(400,'Choose at least one department.');
  let found=0,changed=0;const programs=catalog.programs.map(p=>p.criteria.some(x=>codes.has(x.code))?{...p,criteria:p.criteria.map(x=>{if(!codes.has(x.code))return x;found++;const now=x.sectionTypes??[],after=departmentsAfter(now,how,chosen,all);if(now.length===after.length&&now.every(d=>after.includes(d)))return x;changed++;return {...x,sectionTypes:after};})}:p);
  if(found!==codes.size)throw new HttpError(409,'Some of these criteria do not exist any more. Open this page again.');if(!changed)throw new HttpError(400,'Nothing changed.');
  const result=await store(c,revision,mergeCatalog(catalog,{...catalog,programs}),'Update for which departments maturity criteria are','maturity.catalog.relevance',`${how} ${chosen.join(', ')||'all departments'} for ${changed} criteria: ${[...codes].slice(0,40).join(', ')}${codes.size>40?' and more':''}`);return {...result,changed};
 })],
};
