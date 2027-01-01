import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {audit} from './audit';
import {github} from './adminOperations';
import {commitChecked,getDoc,HttpError,listDocs,nowIso,str} from './core';
import {staff} from './guards';
import {gunzipSync,gzipSync} from 'node:zlib';
import {INDUSTRY_CATEGORIES,INDUSTRY_SUBCATEGORIES} from './industryCatalog';
import {checkCatalog,mergeCatalog,parseMaturityCatalog,type MaturityCatalog} from './maturityCore';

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
export const KPI_NAMES:ReadonlyMap<string,string>=new Map([...readFileSync(new URL('./roleCatalog/library/kpis.txt',import.meta.url),'utf8').matchAll(/^=([A-Z]{3}\d{2})\|(.+)$/gm)].map(m=>[m[1],m[2].trim()]));
export const kpiNames=(criteria:Array<{kpis?:string[]}>)=>Object.fromEntries([...new Set(criteria.flatMap(x=>x.kpis??[]))].map(k=>[k,KPI_NAMES.get(k)??k]));
const promptText=()=>readFileSync(new URL('./documentation/maturityContentPrompt.md',import.meta.url),'utf8');
export const maturityMasterRoutes={
 'POST /api/admin/maturity/status':[staff('admin.maturity.status','read',async()=>{const d=await getDoc(CURRENT);return {loaded:!!d,...(d?.data??{})};})],
 'POST /api/admin/maturity/sample':[staff('admin.maturity.sample','read',async()=>{const c=shipped();return {json:asJson({...c,version:'example',description:'Example structure; replace sample content before publication.',programs:c.programs.slice(0,1)})};})],
 'POST /api/admin/maturity/export':[staff('admin.maturity.export','read',async()=>{const x=await publishedMaturityCatalog();return {json:asJson(x.catalog),revision:x.revision};})],
 // What MEMS sees and organizations do not: every criterion with its references, the standards, and what is still missing.
 'POST /api/admin/maturity/content':[staff('admin.maturity.content','read',async c=>{
  const {catalog,revision}=await publishedMaturityCatalog(),check=checkCatalog(catalog,industryCodes(),KPI_NAMES),names=new Map((catalog.standards??[]).map(s=>[s.code,s.name]));
  await audit([{category:'admin',action:'maturity.content.read',actor:c.actor,meta:c.meta,details:catalog.version}]);
  return {revision,version:catalog.version,standards:(catalog.standards??[]).map(s=>({...s,criteria:catalog.programs.reduce((n,p)=>n+p.criteria.filter(x=>x.references.some(r=>r.standard===s.code)).length,0)})),workTypes:catalog.workTypes??[],check:{errors:check.errors.slice(0,300),notes:check.notes.slice(0,300),errorCount:check.errors.length,noteCount:check.notes.length},
   programs:catalog.programs.map(p=>({code:p.code,name:p.name,contentStatus:p.contentStatus,themes:p.themes.length,objectives:p.objectives?.length??0,criteria:p.criteria.length})),
   criteria:catalog.programs.flatMap(p=>p.criteria.map(x=>({code:x.code,program:p.name,theme:p.themes.find(t=>t.code===x.themeCode)?.name??'',objective:p.objectives?.find(o=>o.code===x.objectiveCode)?.title??'',stage:p.stages.find(s=>s.code===x.stage)?.name??'',title:x.title,question:x.question,levels:x.levels,checklist:x.checklist??[],test:x.test??'',kpis:(x.kpis??[]).map(k=>`${k} ${KPI_NAMES.get(k)??''}`.trim()),guide:x.guide??null,links:x.links??[],workTypes:x.sectionTypes??[],industries:x.industries??[],references:x.references.map(r=>({...r,name:names.get(r.standard)??r.standard}))})))};
 })],
 'POST /api/admin/maturity/prompt':[staff('admin.maturity.prompt','read',async()=>({text:promptText()}))],
 'POST /api/admin/maturity/sync':[staff('admin.maturity.sync','write',async c=>{const src=await githubCatalog(),result=await publishMaturityCatalog(src.catalog,'GitHub develop · '+src.sha,c.uid);await audit([{category:'admin',action:'maturity.catalog.sync',actor:c.actor,meta:c.meta,details:result.version+' · '+src.sha}]);return result;})],
 'POST /api/admin/maturity/upload':[staff('admin.maturity.upload','write',async c=>{
  const json=str(c.body.json);if(!json||Buffer.byteLength(json)>8_000_000)throw new HttpError(400,'Choose a maturity catalog JSON under 8 MB.');
  const incoming=parse(json),replace=c.body.replace===true;if(replace&&c.body.confirm!=='REPLACE MASTER')throw new HttpError(400,'Type REPLACE MASTER to confirm replacing the catalog.');
  const current=await publishedMaturityCatalog();
  if(str(c.body.revision)!==current.revision)throw new HttpError(409,'The catalog changed. Download the current master and try again.');
  // Standards and types of work in the file are added to the master, or replace those with the same code.
  const next=replace?incoming:mergeCatalog(current.catalog,incoming);
  const {errors}=checkCatalog(next,industryCodes(),KPI_NAMES);if(errors.length)throw new HttpError(400,`${errors.length} points to correct first. ${errors.slice(0,8).join(' ')}`);
  const old=await githubCatalog();if(digest(JSON.stringify(old.catalog))!==current.revision)throw new HttpError(409,'GitHub and the database differ. Sync from GitHub before uploading.');
  const written=await github<{content?:{sha?:string}}>(`/contents/${PATH}`,'PUT',{message:'Update organization maturity master catalog',branch:'develop',sha:old.sha,content:Buffer.from(asJson(next)).toString('base64')});
  try{const result=await publishMaturityCatalog(next,'GitHub develop · '+str(written.content?.sha),c.uid);await audit([{category:'admin',action:'maturity.catalog.upload',actor:c.actor,meta:c.meta,details:next.version}]);return result;}
  catch{throw new HttpError(503,'The catalog was saved to GitHub, but database synchronization failed. Use Sync from GitHub to retry.');}
 })],
};
