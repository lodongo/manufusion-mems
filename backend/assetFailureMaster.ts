import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {getDoc,listDocs,commitChecked,nowIso,HttpError} from './core';
import {staff} from './guards';
export const ASSET_FAILURE_KEYS=['failureCharacteristics','failureModes'] as const;
const ROOT='module_workspaces/AST/metadata/';
const RELEASE=ROOT+'failureDiagnosticsRelease';
const VERSION='1.1.0';
type Row=Record<string,any>;
type Key=typeof ASSET_FAILURE_KEYS[number];
const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const checksum=(v:Row)=>sha(JSON.stringify(canonical(v)));
const flat=(d:Row):Row[]=>d.categories.flatMap((c:Row)=>c.subcategories.flatMap((s:Row)=>s.items));
const code=(s:unknown)=>typeof s==='string'&&/^[A-Z0-9-]{3,50}$/.test(s);
export function validateFailureCatalogues(fc:Row,fm:Row){
 for(const [lib,key] of [[fc,'failureCharacteristics'],[fm,'failureModes']] as const){
  if(lib.metadataKey!==key||!Array.isArray(lib.categories)||!lib.schemaVersion)throw Error('Invalid failure master '+key);
  const ids=new Set<string>();
  for(const c of lib.categories){if(!code(c.code)||ids.has(c.code)||!c.label||!Array.isArray(c.subcategories))throw Error('Invalid category');ids.add(c.code);
   for(const s of c.subcategories){if(!code(s.code)||ids.has(s.code)||!s.label||!Array.isArray(s.items))throw Error('Invalid subcategory');ids.add(s.code);
    for(const i of s.items){if(!code(i.code)||ids.has(i.code)||!i.label)throw Error('Invalid item');ids.add(i.code);}
   }
  }
 }
 const a=flat(fc),b=flat(fm),am=new Map(a.map(i=>[i.code,i])),bm=new Map(b.map(i=>[i.code,i]));
 if(!a.length||!b.length)throw Error('Empty failure masters');
 for(const i of a){
  if(!Array.isArray(i.diagnosticMethods)||new Set(i.diagnosticMethods.map((m:Row)=>m.code)).size!==i.diagnosticMethods.length||!i.diagnosticMethods.every((m:Row)=>code(m.code)&&m.label&&m.evidenceGuidance)||!i.diagnosticMethods.some((m:Row)=>m.code==='FD-OTHER'&&m.requiresFreeText)||!i.diagnosticMethods.some((m:Row)=>m.code==='FD-NOT-ESTABLISHED'&&m.exclusive))throw Error('Missing diagnostic options '+i.code);
  if(!Array.isArray(i.suggestedFailureModeCodes)||!i.suggestedFailureModeCodes.length||i.suggestedFailureModeCodes.some((k:string)=>!bm.get(k)?.indicationCodes.includes(i.code))||(i.fallbackFailureModeCodes||[]).some((k:string)=>!bm.has(k)))throw Error('Invalid mode mapping '+i.code);
 }
 for(const i of b)if(!Array.isArray(i.indicationCodes)||i.indicationCodes.some((k:string)=>!am.get(k)||![...am.get(k)!.suggestedFailureModeCodes,...(am.get(k)!.fallbackFailureModeCodes||[])].includes(i.code)))throw Error('Invalid reverse mapping '+i.code);
 const methods=a.flatMap(i=>i.diagnosticMethods);
 return {indications:a.length,modes:b.length,assignments:methods.length,distinctMethods:new Set(methods.map(m=>m.code)).size,sensory:methods.filter(m=>m.sense).length,basicTools:methods.filter(m=>m.kind==='basic_tool').length};
}
export function failureSources(){
 const fc=JSON.parse(readFileSync(new URL('./assetFailureData/failure-characteristics.json',import.meta.url),'utf8')),fm=JSON.parse(readFileSync(new URL('./assetFailureData/failure-modes.json',import.meta.url),'utf8'));
 const statistics=validateFailureCatalogues(fc,fm);
 if(fc.schemaVersion!==fm.schemaVersion||fc.schemaVersion!==VERSION)throw Error('Failure catalogue version mismatch');
 return {fc,fm,statistics};
}
function projection(lib:Row){
 const {categories,...header}=lib;
 const parts:Row[]=categories.flatMap((c:Row)=>c.subcategories.map((s:Row)=>({categoryCode:c.code,subcategory:s})));
 const summaries=categories.map((c:Row)=>({...c,subcategories:c.subcategories.map((s:Row)=>{const {items,...rest}=s;return {...rest,itemCount:items.length};})}));
 return {header,summaries,parts:parts.map(p=>{const json=JSON.stringify(p);if(Buffer.byteLength(json)>700000)throw Error('Failure metadata part too large');return {id:p.subcategory.code,json,sha256:sha(json)};}),checksum:checksum(lib)};
}
const versionPath=(key:Key,release:string)=>ROOT+key+'/versions/'+release;
const releaseId=(fc:Row,fm:Row)=>VERSION+'-'+sha(JSON.stringify([fc,fm])).slice(0,16);
async function verifyParts(key:Key,id:string,p:ReturnType<typeof projection>){
 const docs=await listDocs(versionPath(key,id)+'/parts');
 const expected=new Map(p.parts.map(x=>[x.id,x]));
 if(docs.length!==expected.size||docs.some(d=>!expected.has(d.id)||d.data.json!==expected.get(d.id)!.json||d.data.sha256!==expected.get(d.id)!.sha256))throw Error('Failure metadata database readback mismatch: '+key);
}
let publishing:Promise<unknown>|null=null;
export function ensureAssetFailureMaster(){
 if(publishing)return publishing;
 publishing=publish().finally(()=>{publishing=null});
 return publishing;
}
async function publish(){
 const {fc,fm,statistics}=failureSources(),id=releaseId(fc,fm);
 const manifests=[projection(fc),projection(fm)];
 if(!await getDoc('modules/AST'))throw Error('Asset Management module unavailable');
 for(let k=0;k<ASSET_FAILURE_KEYS.length;k++){
  const key=ASSET_FAILURE_KEYS[k],p=manifests[k],path=versionPath(key,id);
  const docs=await listDocs(path+'/parts'),have=new Map(docs.map(d=>[d.id,d]));
  const expected=new Set(p.parts.map(x=>x.id));
  if(docs.some(d=>!expected.has(d.id)))throw Error('Unexpected immutable failure metadata part');
  for(const part of p.parts){const prior=have.get(part.id);if(prior&&(prior.data.json!==part.json||prior.data.sha256!==part.sha256))throw Error('Immutable part conflict '+part.id);}
  const missing=p.parts.filter(x=>!have.has(x.id));
  for(let i=0;i<missing.length;i+=10){
   const batch=missing.slice(i,i+10);
   if(!await commitChecked(batch.map(x=>({path:path+'/parts/'+x.id,data:{json:x.json,sha256:x.sha256},precondition:{exists:false}})))){
    const current=await Promise.all(batch.map(x=>getDoc(path+'/parts/'+x.id)));
    if(current.some((d,i)=>d?.data.json!==batch[i].json||d?.data.sha256!==batch[i].sha256))throw Error('Concurrent failure metadata seed conflict');
   }
  }
  await verifyParts(key,id,p);
 }
 const paths=[...ASSET_FAILURE_KEYS.map(key=>versionPath(key,id)),...ASSET_FAILURE_KEYS.map(key=>ROOT+key),RELEASE];
 const previous=await Promise.all(paths.map(getDoc));
 const now=nowIso();
 const data:Row[]=[...manifests.map(p=>({releaseId:id,version:VERSION,header:p.header,summaries:p.summaries,checksum:p.checksum,verified:true,partCount:p.parts.length})),...manifests.map((p,i)=>({key:ASSET_FAILURE_KEYS[i],title:i===0?'Failure Characteristics':'Failure Modes',description:'GitHub-controlled universal asset reliability master',controlled:true,libraryVersion:VERSION,releaseId:id,sha256:p.checksum,items:p.summaries.map(c=>({code:c.code,label:c.label,active:true,selectable:false})),updatedAt:now})),{releaseId:id,version:VERSION,verified:true,statistics,checksums:manifests.map(p=>p.checksum),revision:process.env.MEMS_DEPLOY_SHA||'local',updatedAt:now}];
 if(previous[4]?.data.releaseId===id&&previous[4]?.data.revision===data[4].revision&&previous[4]?.data.verified===true&&previous.slice(0,4).every((d,i)=>d?.data.releaseId===id&&(i<2?d.data.checksum===manifests[i].checksum&&d.data.verified===true:d.data.sha256===manifests[i-2].checksum)))return failureMasterHealth();
 if(previous.some(d=>d&&!d.updateTime))throw Error('Missing metadata concurrency token');
 if(!await commitChecked(paths.map((path,i)=>({path,data:data[i],precondition:previous[i]?{updateTime:previous[i]!.updateTime}:{exists:false}}))))throw Error('Failure metadata publication changed concurrently; retry');
 cached=null;
 return failureMasterHealth();
}
export async function failureMasterHealth(){
 const {fc,fm,statistics}=failureSources(),id=releaseId(fc,fm),release=await getDoc(RELEASE);
 const revision=process.env.MEMS_DEPLOY_SHA||'local';
 if(release?.data.releaseId!==id||release.data.revision!==revision||release.data.verified!==true)return {verified:false,version:VERSION,revision,statistics};
 for(const [i,lib] of [fc,fm].entries()){
  const key=ASSET_FAILURE_KEYS[i],p=projection(lib),[pointer,marker]=await Promise.all([getDoc(ROOT+key),getDoc(versionPath(key,id))]);
  if(pointer?.data.releaseId!==id||pointer.data.sha256!==p.checksum||marker?.data.checksum!==p.checksum||marker.data.verified!==true)throw Error('Failure master manifest mismatch');
  await verifyParts(key,id,p);
 }
 return {verified:true,version:VERSION,releaseId:id,revision,statistics};
}
let cached:{id:string;fc:Row;fm:Row;statistics:Row}|null=null;
/** Runtime data are reconstructed from published database rows; no bundled-file fallback. */
export async function getPublishedFailureMaster(){
 const release=await getDoc(RELEASE),id=String(release?.data.releaseId||'');
 if(!release?.data.verified||!/^\d+\.\d+\.\d+-[0-9a-f]{16}$/.test(id))throw new HttpError(503,'Failure metadata is synchronizing. Retry after publication.');
 if(cached?.id===id)return cached;
 const libs:Row[]=[];
 for(const key of ASSET_FAILURE_KEYS){
  const [root,marker,docs]=await Promise.all([getDoc(ROOT+key),getDoc(versionPath(key,id)),listDocs(versionPath(key,id)+'/parts')]);
  if(root?.data.releaseId!==id||marker?.data.verified!==true||root.data.sha256!==marker.data.checksum||docs.length!==marker.data.partCount)throw new HttpError(503,'Failure metadata publication incomplete.');
  const parts=new Map(docs.map(d=>{if(typeof d.data.json!=='string'||sha(d.data.json)!==d.data.sha256)throw Error('Failure metadata integrity error');return [d.id,JSON.parse(d.data.json)];}));
  const header=marker.data.header as Row,summaries=marker.data.summaries as Row[];
  const categories=summaries.map(c=>({...c,subcategories:c.subcategories.map((s:Row)=>{const p=parts.get(s.code);if(!p||p.categoryCode!==c.code)throw Error('Missing failure metadata part');return p.subcategory;})}));
  const lib={...header,categories};
  if(checksum(lib)!==marker.data.checksum)throw new HttpError(503,'Failure metadata checksum mismatch.');
  libs.push(lib);
 }
 const statistics=validateFailureCatalogues(libs[0],libs[1]);
 cached={id,fc:libs[0],fm:libs[1],statistics};return cached;
}
const clean=(v:unknown,n=1500)=>typeof v==='string'?v.trim().slice(0,n):'';
export function validateDiagnosticSelection(master:{id:string;fc:Row;fm:Row},raw:unknown){
 const d=(raw&&typeof raw==='object'?raw:{}) as Row;
 if(d.releaseId!==master.id)throw new HttpError(409,'Failure metadata version changed. Reload the assessment.');
 const indications=flat(master.fc),modes=flat(master.fm);
 if(!Array.isArray(d.indications)||d.indications.length<1||d.indications.length>10||new Set(d.indications.map((i:Row)=>i.code)).size!==d.indications.length)throw new HttpError(400,'Choose one to ten distinct failure indications.');
 let direct=false;
 const selected=d.indications.map((x:Row)=>{
  const i=indications.find(v=>v.code===x.code&&v.active!==false);if(!i)throw new HttpError(400,'Unknown failure indication');
  const otherText=clean(x.otherText);if(i.requiresFreeText&&!otherText)throw new HttpError(400,'Describe the other indication');
  if(!Array.isArray(x.evidence)||!x.evidence.length||x.evidence.length>30||new Set(x.evidence.map((m:Row)=>m.code)).size!==x.evidence.length)throw new HttpError(400,'Select diagnostic evidence for each indication');
  if(x.evidence.some((e:Row)=>e.code==='FD-NOT-ESTABLISHED')&&x.evidence.length!==1)throw new HttpError(400,'Pending diagnosis is exclusive');
  const evidence=x.evidence.map((e:Row)=>{const m=i.diagnosticMethods.find((v:Row)=>v.code===e.code);const result=clean(e.result);if(!m||!result)throw new HttpError(400,'Record the result or next action for each evidence choice');if(!['reference','pending','other'].includes(m.kind)&&m.evidenceStrength!=='indirect'&&m.evidenceStrength!=='supporting_only')direct=true;return {code:m.code,label:m.label,result,measuredValue:clean(e.measuredValue,80),unit:clean(e.unit,40),expectedValue:clean(e.expectedValue,120),instrument:clean(e.instrument,120),location:clean(e.location,120)};});
  return {code:i.code,label:i.label,otherText,evidence};
 });
 const mode=modes.find(v=>v.code===d.modeCode&&v.active!==false);
 if(!mode||!['suspected','confirmed','undetermined'].includes(d.status))throw new HttpError(400,'Choose a valid failure mode and diagnostic status');
 const modeText=clean(d.modeText),reason=clean(d.mappingReason);
 if(mode.requiresFreeText&&!modeText)throw new HttpError(400,'Describe the other or undetermined mode');
 const mapped=selected.some((x:Row)=>{const i=indications.find(v=>v.code===x.code)!;return [...i.suggestedFailureModeCodes,...(i.fallbackFailureModeCodes||[])].includes(mode.code);});
 if(!mapped&&!reason)throw new HttpError(400,'Explain the selection outside suggested failure modes');
 if(/undetermined/i.test(mode.label)&&d.status!=='undetermined')throw new HttpError(400,'Undetermined mode requires undetermined status');
 if(d.status==='confirmed'&&!direct)throw new HttpError(400,'A confirmed mode needs actual diagnostic evidence, not only indirect reports or OEM guidance');
 const classification={releaseId:master.id,indications:selected,modeCode:mode.code,modeLabel:mode.label,modeText,status:d.status,mappingReason:reason};
 if(JSON.stringify(classification).length>75000)throw new HttpError(400,'Diagnostic evidence is too large');
 return {classification,nature:{code:mode.code,label:modeText||mode.label,group:master.fm.categories.find((c:Row)=>c.code===mode.categoryCode)?.label||'Failure Modes'}};
}
export const assetFailureRoutes={
 'POST /api/admin/asset/failure-master':[staff('admin.asset.failure.master','read',async()=>getPublishedFailureMaster())]
};
