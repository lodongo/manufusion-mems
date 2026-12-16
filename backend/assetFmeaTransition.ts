import {createHash} from 'node:crypto';
import {HttpError,getDoc,commitChecked,writeDoc,isObj,str,nowIso,type Obj} from './core';
export const FMEA_BOWL_TYPE='ASM-T-0144';
const base='module_workspaces/AST/dictionary_versions/v3_0_0/fmea_transitions';
const valid=(s:string)=>/^[A-Za-z0-9_.-]{1,128}$/.test(s)&&s!=='.'&&s!=='..';
const canonical=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const sha=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
const scope=(classCode:string,mappingCode:string)=>{if(!valid(classCode)||!valid(mappingCode))throw new HttpError(400,'Invalid verified asset mapping identity.');return base+'/'+classCode+'~'+mappingCode;};
const strings=(v:unknown)=>Array.isArray(v)?v.map(str).filter(Boolean):[];
export function exactBowlMapping(asset:Obj,assembly:Obj,mapping:Obj,classCode:string,mappingCode:string){
 const name=(x:Obj)=>str(x.name)||str(x.label)||str(x.title)||str(x.className)||str(x.assemblyName);
 return str(asset.code)===classCode&&/\bfiller\b|\bfilling machine\b/i.test(name(asset))&&str(assembly.code)===FMEA_BOWL_TYPE&&/^central product bowl$/i.test(name(assembly).trim())&&str(mapping.code)===mappingCode&&str(mapping.assetClassCode)===classCode&&str(mapping.assemblyTypeCode)===FMEA_BOWL_TYPE;
}
export function immutableFmeaRows(rows:Obj[],classCode:string,mappingCode:string){
 const seen=new Set<string>();
 return rows.map(a=>{
  if(!str(a.code).startsWith('FMEA-')||!isObj(a.fmea)||!Array.isArray(a.tasks)||!a.tasks.length)throw new HttpError(400,'Only authored FMEA activities can be staged.');
  // Content changes create a different immutable activity identity; old WOs still resolve.
  const revision=sha(canonical(a)).slice(0,16),code=str(a.code)+'-'+revision;
  if(!valid(code)||seen.has(code))throw new HttpError(400,'Duplicate or invalid FMEA activity identity.');
  seen.add(code);
  return {...a,code,engineeringSourceCode:a.code,engineeringRevision:revision,assetClassCode:classCode,assemblyMappingCode:mappingCode,executionAuthorized:false};
 });
}
export async function stageFmeaMapping(classCode:string,mappingCode:string,assemblyTypeCode:string,rows:Obj[]){
 const root=scope(classCode,mappingCode);
 const immutable=immutableFmeaRows(rows,classCode,mappingCode);
 if(!immutable.length||immutable.length>200)throw new HttpError(400,'Stage a bounded nonempty mapping release.');
 const ids=immutable.map(a=>str(a.code)).sort(),digest=sha(canonical(ids)),path=root+'/releases/'+digest;
 // Immutable activity docs and release manifest; no change to legacy or active list.
 const old=await getDoc(path);
 if(!old){
  const at=nowIso(),missing=[] as {path:string;data:Obj;precondition:{exists:boolean}}[];
  for(const a of immutable){
   const p=root+'/activities/'+str(a.code),json=canonical(a),prior=await getDoc(p);
   if(prior){if(prior.data.sha256!==sha(json)||sha(str(prior.data.json))!==prior.data.sha256)throw new HttpError(409,'Immutable FMEA record changed: '+str(a.code));}
   else missing.push({path:p,data:{json,sha256:sha(json),executionAuthorized:false},precondition:{exists:false}});
  }
  if(!await commitChecked([...missing,{path,data:{digest,assemblyTypeCode,classCode,mappingCode,activityCodes:ids,createdAt:at,executionAuthorized:false},precondition:{exists:false}}])&&!await getDoc(path))throw new HttpError(409,'FMEA mapping stage conflicted; retry.');
 }
 const release=await getDoc(path);
 if(!release||release.data.digest!==digest||release.data.classCode!==classCode||release.data.mappingCode!==mappingCode||release.data.assemblyTypeCode!==assemblyTypeCode||canonical(strings(release.data.activityCodes))!==canonical(ids))throw new HttpError(409,'FMEA release manifest verification failed.');
 for(const a of immutable){const stored=await readHistoricalFmeaActivity(classCode,mappingCode,str(a.code));if(!stored||canonical(stored)!==canonical(a))throw new HttpError(409,'FMEA activity readback failed.');}
 return {digest,activityCodes:ids,staged:true,active:false,executionAuthorized:false};
}
export async function readHistoricalFmeaActivity(classCode:string,mappingCode:string,activityCode:string):Promise<Obj|null>{
 if(!activityCode.startsWith('FMEA-')||!valid(activityCode)||!valid(classCode)||!valid(mappingCode))return null;
 const row=await getDoc(scope(classCode,mappingCode)+'/activities/'+activityCode);
 if(!row)return null;
 const json=str(row.data.json);
 if(sha(json)!==row.data.sha256)throw new HttpError(409,'FMEA activity checksum mismatch.');
 const a:unknown=JSON.parse(json);
 if(!isObj(a)||a.code!==activityCode||a.assetClassCode!==classCode||a.assemblyMappingCode!==mappingCode||a.executionAuthorized!==false)throw new HttpError(409,'FMEA activity scope mismatch.');
 return a;
}
export async function readPublishedFmeaActivity(classCode:string,mappingCode:string,activityCode:string){
 if(!activityCode.startsWith('FMEA-')||!valid(activityCode)||!valid(classCode)||!valid(mappingCode))return null;
 const published=await getDoc(scope(classCode,mappingCode)+'/published/'+activityCode);
 return published?readHistoricalFmeaActivity(classCode,mappingCode,activityCode):null;
}
export async function fmeaMappingSelectionRevision(reference:Obj):Promise<string>{
 const classCode=str(reference.classCode),mappingCode=str(reference.mappingCode);
 if(str(reference.assemblyTypeCode)!==FMEA_BOWL_TYPE||!valid(classCode)||!valid(mappingCode))return '';
 const p=await getDoc(scope(classCode,mappingCode));
 return p?.data.status==='active'?sha(canonical({digest:p.data.digest,activityCodes:strings(p.data.activityCodes).sort()})):'';
}
export async function readActiveFmeaMapping(classCode:string,mappingCode:string,assemblyTypeCode:string):Promise<Obj[]>{
 if(assemblyTypeCode!==FMEA_BOWL_TYPE||!valid(classCode)||!valid(mappingCode))return [];
 const root=scope(classCode,mappingCode),p=await getDoc(root);
 if(!p||p.data.status!=='active')return [];
 const digest=str(p.data.digest);
 if(!/^[a-f0-9]{64}$/.test(digest)||p.data.assemblyTypeCode!==assemblyTypeCode)throw new HttpError(409,'FMEA mapping pointer mismatch.');
 const release=await getDoc(root+'/releases/'+digest),ids=strings(p.data.activityCodes);
 if(!release||release.data.digest!==digest||release.data.classCode!==classCode||release.data.mappingCode!==mappingCode||release.data.assemblyTypeCode!==assemblyTypeCode||!ids.length||ids.length>200||new Set(ids).size!==ids.length||ids.some(id=>!strings(release.data.activityCodes).includes(id)))throw new HttpError(409,'FMEA mapping release mismatch.');
 const rows=await Promise.all(ids.map(id=>readHistoricalFmeaActivity(classCode,mappingCode,id)));
 if(rows.some(a=>!a))throw new HttpError(409,'FMEA mapping activity unavailable.');
 return rows.filter((a):a is Obj=>a!==null);
}
// Publication is additive. An explicit applicability set and validated metadata are
// required; no schedule, site override or historical activity is rewritten.
export async function activateFmeaMapping(classCode:string,mappingCode:string,assemblyTypeCode:string,digest:string,ids:string[],actor:string,validate:(a:Obj)=>void){
 if(!/^[a-f0-9]{64}$/.test(digest)||!ids.length||ids.length>200||new Set(ids).size!==ids.length)throw new HttpError(400,'Choose an exact staged release and applicable activity identities.');
 const root=scope(classCode,mappingCode),release=await getDoc(root+'/releases/'+digest);
 if(!release||release.data.digest!==digest||release.data.assemblyTypeCode!==assemblyTypeCode||release.data.classCode!==classCode||release.data.mappingCode!==mappingCode||ids.some(id=>!strings(release.data.activityCodes).includes(id)))throw new HttpError(409,'FMEA release is not staged for this mapping.');
 for(const id of ids){const a=await readHistoricalFmeaActivity(classCode,mappingCode,id);if(!a)throw new HttpError(409,'FMEA activity unavailable.');validate(a);}
 const old=await getDoc(root),at=nowIso();
 const published=[] as {path:string;data:Obj;precondition:{exists:boolean}}[];
 for(const id of ids){const path=root+'/published/'+id;if(!await getDoc(path))published.push({path,data:{activityCode:id,publishedAt:at,executionAuthorized:false},precondition:{exists:false}});}
 if(!await commitChecked([...published,{path:root,data:{status:'active',digest,assemblyTypeCode,activityCodes:[...ids].sort(),activatedAt:at,activatedBy:actor,executionAuthorized:false},precondition:old?{updateTime:old.updateTime}:{exists:false}}]))throw new HttpError(409,'FMEA mapping changed; retry.');
 const actual=await readActiveFmeaMapping(classCode,mappingCode,assemblyTypeCode);
 if(actual.length!==ids.length)throw new HttpError(409,'FMEA activation readback failed.');
 return {active:true,digest,activityCodes:actual.map(a=>a.code),executionAuthorized:false};
}
export async function pauseFmeaMapping(classCode:string,mappingCode:string,digest:string,actor:string){
 const root=scope(classCode,mappingCode),old=await getDoc(root);
 if(!old||old.data.digest!==digest)throw new HttpError(409,'FMEA active release changed.');
 if(!await writeDoc(root,{...old.data,status:'paused',pausedAt:nowIso(),pausedBy:actor}, {updateTime:old.updateTime}))throw new HttpError(409,'FMEA pointer changed; retry.');
 return {active:false,digest,historicalReadbackPreserved:true};
}
