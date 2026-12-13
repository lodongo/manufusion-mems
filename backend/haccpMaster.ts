import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {getDoc,listDocs,commitChecked,updateFields,nowIso,HttpError} from './core';
import {staff} from './guards';
import {audit} from './audit';

export const HACCP_KEY='haccpMaturity';
const ROOT='module_workspaces/QLT/metadata/'+HACCP_KEY;
const VERSION='1.0.0', VERSION_PATH=ROOT+'/versions/'+VERSION;
const SHA='94e48b8a6a21464b133b1e9ab00de001419ce3027840a756f1c177fa78b5d7bf';
const hash=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
type Row=Record<string,any>;
const raw=()=>Array.from({length:8},(_,i)=>readFileSync(new URL('./haccpMaster/part-'+String(i+1).padStart(2,'0')+'.txt',import.meta.url),'utf8')).join('');
const ids:Record<string,string>={classifications:'classification_id',items:'item_id',sub_items:'sub_item_id',criteria:'criterion_id',reference_register:'source_id',process_packs:'pack_id'};
export function validateHaccpMaster(json:string){
 if(hash(json)!==SHA)throw Error('HACCP source checksum mismatch');
 const lib=JSON.parse(json) as Row;
 const counts:Record<string,number>={classifications:16,items:208,sub_items:896,criteria:896,reference_register:34,process_packs:11,source_coverage_matrix:352};
 for(const [k,n] of Object.entries(counts))if(!Array.isArray(lib[k])||lib[k].length!==n)throw Error('HACCP count mismatch: '+k);
 if(lib.metadata.version!==VERSION||lib.metadata.library_code!=='HACCP-MATURITY')throw Error('HACCP version mismatch');
 const sets:Record<string,Set<string>>={};
 for(const [k,key] of Object.entries(ids)){const rows=lib[k] as Row[];sets[k]=new Set(rows.map(x=>x[key]));if(sets[k].size!==rows.length||rows.some(x=>typeof x[key]!=='string'||!x[key]||x[key].includes('/')))throw Error('Invalid identifiers: '+k);}
 if(lib.classifications.reduce((s:number,x:Row)=>s+x.weight_percent,0)!==100)throw Error('Classification weights must total 100');
 const itemMap=new Map<string,Row>(lib.items.map((x:Row)=>[x.item_id,x]));
 const subMap=new Map<string,Row>(lib.sub_items.map((x:Row)=>[x.sub_item_id,x]));
 for(const x of lib.items)if(!sets.classifications.has(x.classification_id)||x.pack_id&&!sets.process_packs.has(x.pack_id))throw Error('Invalid item parent');
 for(const x of lib.sub_items)if(!sets.items.has(x.item_id))throw Error('Invalid sub-item parent');
 for(const x of lib.criteria){
  if(itemMap.get(x.item_id)?.classification_id!==x.classification_id||subMap.get(x.sub_item_id)?.item_id!==x.item_id||x.pack_id&&!sets.process_packs.has(x.pack_id))throw Error('Invalid criterion parent '+x.criterion_id);
  if(!Array.isArray(x.scoring_rubric)||x.scoring_rubric.length!==6||x.scoring_rubric.some((r:Row,i:number)=>r.score!==i||!r.definition))throw Error('Invalid rubric '+x.criterion_id);
  if(!Array.isArray(x.reference_mappings)||x.reference_mappings.some((r:Row)=>!sets.reference_register.has(r.source_id)))throw Error('Invalid source reference '+x.criterion_id);
 }
 return lib;
}
function rows(lib:Row){
 return Object.entries(lib).map(([section,value])=>({section,records:(Array.isArray(value)?value:[value]).map((v:unknown,i:number)=>{
  const row=v as Row, id=ids[section]?String(row[ids[section]]):String(i).padStart(5,'0');
  const json=JSON.stringify(v);
  if(Buffer.byteLength(json,'utf8')>750000)throw Error('HACCP record exceeds safe document size '+section+'/'+id);
  return {id,data:{json,sha256:hash(json),ordinal:i,...(section==='criteria'?{classificationId:row.classification_id,itemId:row.item_id,subItemId:row.sub_item_id,criticality:row.default_criticality,title:row.title}: {})}};
 })}));
}
async function ensureWorkspace(actor:string){
 const module=await getDoc('modules/QLT');
 if(!module)throw new HttpError(409,'Quality Management module (QLT) has not been created.');
 if(!await getDoc('module_workspaces/QLT')){
  const now=nowIso(), folder='modules/QLT', name=String(module.data.name||'Quality Management');
  const writes=[{path:'module_workspaces/QLT',data:{code:'QLT',name,folder,files:['QLT_admin','QLT_user'],initializedAt:now,initializedBy:actor},precondition:{exists:false}},...(['admin','user'] as const).map(kind=>({path:'module_workspaces/QLT/files/QLT_'+kind,data:{name:'QLT_'+kind,kind,module:'QLT',path:folder+'/QLT_'+kind,title:kind==='admin'?name+' administration':name,description:'Quality Management workspace',audience:kind==='admin'?'organization_admin':'organization_home',version:1,sections:[],createdAt:now,updatedAt:now},precondition:{exists:false}}))];
  if(!await commitChecked(writes)&&!await getDoc('module_workspaces/QLT'))throw Error('QLT workspace initialization conflict');
  await updateFields('modules/QLT',{initialized:true,initializedAt:now});
 }
}
async function status(){
 const doc=await getDoc(ROOT);
 if(!doc)return {loaded:false,version:VERSION,sha256:SHA,status:'not_loaded'};
 const marker=await getDoc(VERSION_PATH);
 if(doc.data.libraryVersion!==VERSION||doc.data.sha256!==SHA||marker?.data.sha256!==SHA||marker.data.verified!==true)throw new HttpError(409,'HACCP metadata exists but the published version is not verified.');
 return {loaded:true,version:VERSION,sha256:SHA,status:'draft_for_site_and_source_validation',loadedAt:marker.data.loadedAt,statistics:marker.data.statistics,classificationSummaries:doc.data.items};
}
let publishing:Promise<Awaited<ReturnType<typeof status>>>|null=null;
export function ensureHaccpMaster(actor='SYSTEM_DEVELOPMENT_SEED'){
 if(publishing)return publishing;
 publishing=publish(actor).finally(()=>{publishing=null});
 return publishing;
}
async function publish(actor:string){
 const lib=validateHaccpMaster(raw());
 await ensureWorkspace(actor);
 if(await getDoc(ROOT))return status();
 const sections=rows(lib);
 // Deterministic immutable rows. Resume an interrupted seed without overwriting anything.
 for(const {section,records} of sections){
  const path=VERSION_PATH+'/'+section;
  const expected=new Map(records.map(r=>[r.id,r.data]));
  const existing=await listDocs(path);
  for(const d of existing){const e=expected.get(d.id);if(!e||d.data.json!==e.json||d.data.sha256!==e.sha256||d.data.ordinal!==e.ordinal)throw Error('HACCP conflicting stored record '+section+'/'+d.id);}
  const have=new Set(existing.map(d=>d.id));
  const missing=records.filter(r=>!have.has(r.id));
  for(let i=0;i<missing.length;i+=50){
   const batch=missing.slice(i,i+50);
   if(!await commitChecked(batch.map(r=>({path:path+'/'+r.id,data:r.data,precondition:{exists:false}})))){
    // A concurrent publisher may have written the same records; verify before proceeding.
    const actual=await Promise.all(batch.map(r=>getDoc(path+'/'+r.id)));
    if(actual.some((d,j)=>d?.data.json!==batch[j].data.json||d.data.sha256!==batch[j].data.sha256||d.data.ordinal!==batch[j].data.ordinal))throw Error('HACCP seed conflict; retry publication');
   }
  }
  const verified=await listDocs(path);
  if(verified.length!==records.length||verified.some(d=>{const e=expected.get(d.id);return !e||d.data.json!==e.json||d.data.sha256!==e.sha256||d.data.ordinal!==e.ordinal;}))throw Error('HACCP verification failed: '+section);
 }
 const loadedAt=nowIso();
 const items=lib.classifications.map((c:Row)=>({code:c.classification_id,label:c.title,active:true,selectable:false,weight:c.weight_percent,criterionCount:lib.criteria.filter((x:Row)=>x.classification_id===c.classification_id).length}));
 const marker={libraryVersion:VERSION,sha256:SHA,verified:true,loadedAt,loadedBy:actor,statistics:lib.metadata.statistics,sectionCounts:Object.fromEntries(sections.map(s=>[s.section,s.records.length]))};
 const meta={key:HACCP_KEY,title:'HACCP & food safety maturity master',description:'Versioned assessment library — 896 criteria, source reconciliation pending.',items,version:1,libraryVersion:VERSION,sha256:SHA,updatedAt:loadedAt,controlled:true};
 if(!await commitChecked([{path:VERSION_PATH,data:marker,precondition:{exists:false}},{path:ROOT,data:meta,precondition:{exists:false}}])&&!(await status()).loaded)throw Error('HACCP publication marker conflict');
 return status();
}
async function readRecord(section:string,id:string){
 if(!(await status()).loaded)throw new HttpError(404,'Publish the HACCP master first.');
 const d=await getDoc(VERSION_PATH+'/'+section+'/'+id);
 if(!d||typeof d.data.json!=='string'||hash(d.data.json)!==d.data.sha256)throw new HttpError(404,'HACCP record unavailable or failed integrity check.');
 return JSON.parse(d.data.json);
}
let publishedMaster:Row|null=null;
/** Tenant assessments may only consume the published and verified immutable master. */
export async function getPublishedHaccpMaster(){
 if(!(await status()).loaded)throw new HttpError(409,'HACCP master has not been published in MEMS Admin > Quality > Metadata.');
 return publishedMaster??=validateHaccpMaster(raw());
}
export const haccpMasterRoutes={
 'POST /api/admin/quality/haccp/status':[staff('admin.quality.haccp.status','read',async()=>status())],
 'POST /api/admin/quality/haccp/publish':[staff('admin.quality.haccp.publish','write',async ctx=>{
  const result=await ensureHaccpMaster(ctx.uid);
  await audit([{category:'quality',action:'haccp_master.publish',actor:ctx.actor,meta:ctx.meta,target:{label:VERSION},details:'896 criteria; SHA-256 '+SHA}]);
  return result;
 })],
 'POST /api/admin/quality/haccp/classification':[staff('admin.quality.haccp.classification','read',async ctx=>{
  const id=String(ctx.body.id||'');if(!/^(0[1-9]|1[0-6])$/.test(id))throw new HttpError(400,'Invalid classification');
  const classification=await readRecord('classifications',id);
  // Read the immutable source index, then retrieve full criteria individually from Firestore.
  const lib=validateHaccpMaster(raw());
  return {classification,items:lib.items.filter((x:Row)=>x.classification_id===id),criteria:lib.criteria.filter((x:Row)=>x.classification_id===id).map((x:Row)=>({criterion_id:x.criterion_id,item_id:x.item_id,title:x.title,default_criticality:x.default_criticality,pack_id:x.pack_id,assessment_question:x.assessment_question}))};
 })],
 'POST /api/admin/quality/haccp/criterion':[staff('admin.quality.haccp.criterion','read',async ctx=>{
  const id=String(ctx.body.id||'');if(!/^\d{2}\.(?:P[A-Z0-9]+\.)?\d{2}\.\d{2}\.\d{3}$/.test(id))throw new HttpError(400,'Invalid criterion ID');
  return readRecord('criteria',id);
 })],
 'POST /api/admin/quality/haccp/sources':[staff('admin.quality.haccp.sources','read',async()=>{
  if(!(await status()).loaded)throw new HttpError(404,'Publish the HACCP master first.');
  const docs=await listDocs(VERSION_PATH+'/reference_register');return {sources:docs.map(d=>{if(typeof d.data.json!=='string'||hash(d.data.json)!==d.data.sha256)throw Error('Source integrity check failed');return JSON.parse(d.data.json);})};
 })],
 'POST /api/admin/quality/haccp/export':[staff('admin.quality.haccp.export','read',async()=>{
  if(!(await status()).loaded)throw new HttpError(404,'Publish the HACCP master first.');
  const json=raw();validateHaccpMaster(json);return {json};
 })]
};
