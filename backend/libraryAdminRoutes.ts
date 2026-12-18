// MEMS Admin, read-only views of the merged parts of the Asset Engineering Library: the asset dictionary (classes with
// their attributes and mapped assemblies), the candidate assemblies with their activities and tasks, and the status of
// the one-time migration to the library. Reads the active verified release only; nothing here changes data.
import {HttpError,getDoc,isObj,listDocs,nowIso,str,writeDoc,type Obj} from './core';
import {staff,type StaffContext} from './guards';
import {audit} from './audit';
import {libraryDictionary,releaseDictionary,classAssemblyMappings,classMaintenanceMode,classScopeBasis} from './libraryDictionary';
import {activeLibrary} from './assetEngineeringCatalogue';
import {CLASS_LINKS,CLASS_LINKS_VERSION,resetClassLinkMemo} from './classAssetLinkStore';
import {CANDIDATE_REVIEWS,CANDIDATE_REVIEWS_VERSION,approvedCandidates,resetCandidateReviewMemo} from './candidateReviewStore';
import {candidateActivities} from './libraryCandidateCatalogue';
import {activeEngineeringRelease,readReleaseHeader,readReleasePart} from './assetEngineeringLibrary';
import {CANDIDATE_CODE,CLASS_CODE,PART} from './assetEngineeringExtension';
import {libraryMigrationHealth} from './libraryMigration';

const rows=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const names=(list:Obj[])=>new Map(list.map(x=>[str(x.code),str(x.name)]));

// ---------------------------------------------------------------------------------------------------------------
// Class → asset type links: proposals from the release, submitted by a MEMS administrator, approved or returned by a
// super administrator who did not submit them. Only approved links take effect (classAssetLinkStore overlay).
// ---------------------------------------------------------------------------------------------------------------
const ASSET=/^AEL-AST-\d{4}$/;
const who=(ctx:StaffContext)=>[str(ctx.me.data.firstName),str(ctx.me.data.lastName)].filter(Boolean).join(' ')||ctx.actor.email;
const reasonOf=(v:unknown)=>{const r=str(v).trim();if(r.length<10||r.length>500)throw new HttpError(400,'Enter a reason of 10 to 500 characters.');return r;};
const codesOf=(v:unknown,max=250)=>{const a=Array.isArray(v)?[...new Set(v.map(str))]:[];if(!a.length)throw new HttpError(400,'Select at least one class.');if(a.length>max)throw new HttpError(400,'Select at most '+max+' classes per batch.');if(a.some(c=>!CLASS_CODE.test(c)))throw new HttpError(400,'Invalid class code.');return a;};
async function proposalsOf(releaseId:string):Promise<Obj[]>{
 try{const p=await readReleasePart(releaseId,PART.proposals);return rows((p as Obj).proposals);}catch{return [];}
}
const logged=(d:Obj,entry:Obj)=>[entry,...rows(d.log)].slice(0,30);
async function bumpVersion(){
 const v=await getDoc(CLASS_LINKS_VERSION);
 const data={version:String((Number(v?.data.version)||0)+1),updatedAt:nowIso()};
 if(!(v?await writeDoc(CLASS_LINKS_VERSION,data,{updateTime:v.updateTime}):await writeDoc(CLASS_LINKS_VERSION,data,{exists:false})))throw new HttpError(409,'Class links changed at the same time. Retry.');
 resetClassLinkMemo();
}
function record(ctx:StaffContext,action:string,label:string,details:Obj){
 return audit([{category:'admin',action,actor:ctx.actor,meta:ctx.meta,priority:'high',controls:['maker_checker','segregation_of_duties'],target:{label},details:JSON.stringify(details).slice(0,1800)}]);
}

// ---------------------------------------------------------------------------------------------------------------
// Generic (candidate) assembly types: approval with maker-checker, and coverage depth across classes.
// ---------------------------------------------------------------------------------------------------------------
const typeCodesOf=(v:unknown,max=300)=>{const a=Array.isArray(v)?[...new Set(v.map(str))]:[];if(!a.length)throw new HttpError(400,'Select at least one generic type.');if(a.length>max)throw new HttpError(400,'Select at most '+max+' types per batch.');if(a.some(c=>!CANDIDATE_CODE.test(c)))throw new HttpError(400,'Invalid generic type code.');return a;};
async function bumpReviewVersion(){
 const v=await getDoc(CANDIDATE_REVIEWS_VERSION);
 const data={version:String((Number(v?.data.version)||0)+1),updatedAt:nowIso()};
 if(!(v?await writeDoc(CANDIDATE_REVIEWS_VERSION,data,{updateTime:v.updateTime}):await writeDoc(CANDIDATE_REVIEWS_VERSION,data,{exists:false})))throw new HttpError(409,'Generic type reviews changed at the same time. Retry.');
 resetCandidateReviewMemo();
}
/** How deeply each class is covered: full asset type, generic approved, generic awaiting review, or a recorded scope. */
async function classDepth(){
 const [d,reviews]=await Promise.all([libraryDictionary(),approvedCandidates()]);
 const depth=new Map<string,string>();
 for(const c of d.classes.values()){
  const mode=classMaintenanceMode(c),code=str(c.code);
  if(str(c.engineeringAssetCode))depth.set(code,'full');
  else if(mode==='assemblies'||mode==='whole_asset'){
   const maps=classAssemblyMappings(d,code);
   depth.set(code,maps.every(m=>reviews.approved.has(str(m.assemblyCode)))?'generic_approved':'generic_review');
  }else depth.set(code,mode);
 }
 return {d,reviews,depth};
}

export const libraryAdminRoutes={
 'POST /api/admin/asset/engineering/classes':[staff('admin.asset.engineering.classes','read',async()=>{
  const d=await libraryDictionary(),groups=names(d.groups),cats=names(d.categories),subs=names(d.subcategories);
  const classes=[...d.classes.values()].map(c=>({code:str(c.code),name:str(c.name),groupCode:str(c.groupCode),group:groups.get(str(c.groupCode))||'',categoryCode:str(c.categoryCode),category:cats.get(str(c.categoryCode))||'',
   subcategoryCode:str(c.subcategoryCode),subcategory:subs.get(str(c.subcategoryCode))||'',engineeringAssetCode:str(c.engineeringAssetCode),maintenanceMode:classMaintenanceMode(c),scopeBasis:classScopeBasis(c)?.basisName||'',assemblies:classAssemblyMappings(d,str(c.code)).length,attributes:Array.isArray(c.attributes)?c.attributes.length:0,
   requiredAttributes:Array.isArray(c.requiredAttributes)?c.requiredAttributes.length:0,usefulLifeYears:c.usefulLifeYears??null}));
  const count=(m:string)=>classes.filter(c=>c.maintenanceMode===m).length;
  // Coverage: every class is maintained by mapped assemblies, as one whole asset, outside engineering maintenance with a
  // recorded basis, or by a specialist plan per item. Unassigned classes cannot pass the library build.
  return {releaseId:d.releaseId,libraryVersion:d.version,classes,summary:{classes:classes.length,assemblies:count('assemblies'),wholeAsset:count('whole_asset'),outsideEngineering:count('outside_engineering'),specialistPlan:count('specialist_plan'),unassigned:count('unassigned'),linkedToAssetType:classes.filter(c=>c.engineeringAssetCode).length}};
 })],
 'POST /api/admin/asset/engineering/class':[staff('admin.asset.engineering.class','read',async ctx=>{
  const code=str(ctx.body.code);
  if(!CLASS_CODE.test(code))throw new HttpError(400,'Invalid asset class code.');
  const d=await libraryDictionary(),c=d.classes.get(code);
  if(!c)throw new HttpError(404,'Asset class not found in the active library release.');
  const attrs=(Array.isArray(c.attributes)?c.attributes:[]).map(a=>{const x=d.attributes.get(str(a))||{};return {code:str(a),name:str(x.name)||str(x.label),dataType:str(x.dataType),unit:str(x.unit),required:Array.isArray(c.requiredAttributes)&&c.requiredAttributes.includes(a)};});
  return {releaseId:d.releaseId,libraryVersion:d.version,assetClass:c,attributes:attrs,maintenanceMode:classMaintenanceMode(c),scopeBasis:classScopeBasis(c),assemblies:classAssemblyMappings(d,code)};
 })],
 'POST /api/admin/asset/engineering/candidate':[staff('admin.asset.engineering.candidate','read',async ctx=>{
  const code=str(ctx.body.code);
  if(!CANDIDATE_CODE.test(code))throw new HttpError(400,'Invalid candidate assembly code.');
  const releaseId=await activeEngineeringRelease();
  const {assembly,activities}=await candidateActivities(releaseId,code);
  return {releaseId,assembly,activities};
 })],

 'POST /api/admin/asset/engineering/class-links':[staff('admin.asset.engineering.class_links','read',async ctx=>{
  const [d,base,lib]=await Promise.all([libraryDictionary(),releaseDictionary(),activeLibrary()]);
  const [proposals,decisions]=await Promise.all([proposalsOf(d.releaseId),listDocs(CLASS_LINKS)]);
  const assets=rows(lib.index.assets).map(a=>({code:str(a.code),name:str(a.name),assetGroup:str(a.assetGroup)}));
  const assetName=new Map(assets.map(a=>[a.code,a.name]));
  const byClass=new Map(decisions.map(x=>[x.id,x.data]));
  const props=new Map(proposals.map(p=>[str(p.classCode),p]));
  const codes=[...new Set([...props.keys(),...byClass.keys()])].filter(c=>d.classes.has(c)).sort();
  const cats=names(d.categories);
  const out=codes.map(code=>{
   const c=d.classes.get(code)!,b=base.classes.get(code),p=props.get(code),x=byClass.get(code)||{};
   const pending=isObj(x.pending)?x.pending:null,effective=isObj(x.effective)?x.effective:null,dismissed=isObj(x.dismissed)?x.dismissed:null;
   const current=str(c.engineeringAssetCode);
   const state=pending?'pending':effective?'approved':dismissed?'dismissed':current?'linked':'proposed';
   return {classCode:code,className:str(c.name),category:cats.get(str(c.categoryCode))||'',releaseAssetCode:str(b?.engineeringAssetCode),currentAssetCode:current,currentAssetName:assetName.get(current)||'',
    proposedAssetCode:str(p?.assetCode),proposedAssetName:assetName.get(str(p?.assetCode))||'',confidence:str(p?.confidence),proposalReason:str(p?.reason),state,
    pendingAssetCode:pending?str(pending.assetCode):'',pendingAssetName:pending?assetName.get(str(pending.assetCode))||'':'',pendingBy:pending?str(pending.submittedBy):'',pendingByUid:pending?str(pending.submittedByUid):'',pendingAt:pending?str(pending.submittedAt):'',pendingReason:pending?str(pending.reason):'',
    approvedBy:effective?str(effective.approvedBy):'',approvedAt:effective?str(effective.approvedAt):'',dismissedReason:dismissed?str(dismissed.reason):'',lastEvent:rows(x.log)[0]||null};
  });
  const count=(st:string)=>out.filter(r=>r.state===st).length;
  return {releaseId:d.releaseId,libraryVersion:d.version,rows:out,assets,uid:ctx.uid,canWrite:ctx.role!=='mems_support',canApprove:ctx.role==='super_admin',
   summary:{proposals:proposals.length,high:proposals.filter(p=>p.confidence==='high').length,medium:proposals.filter(p=>p.confidence==='medium').length,proposed:count('proposed'),pending:count('pending'),approved:count('approved'),dismissed:count('dismissed'),linkedClasses:[...d.classes.values()].filter(c=>str(c.engineeringAssetCode)).length,classes:d.classes.size}};
 })],
 // Maker: submit link changes for approval. assetCode '' removes a link.
 'POST /api/admin/asset/engineering/class-links/submit':[staff('admin.asset.engineering.class_links.submit','write',async ctx=>{
  const reason=reasonOf(ctx.body.reason);
  const items=(Array.isArray(ctx.body.items)?ctx.body.items:[]).filter(isObj).map(i=>({classCode:str(i.classCode),assetCode:str(i.assetCode)}));
  codesOf(items.map(i=>i.classCode));
  const [d,lib]=await Promise.all([libraryDictionary(),activeLibrary()]);
  const assets=new Set(rows(lib.index.assets).map(a=>str(a.code)));
  const props=new Map((await proposalsOf(d.releaseId)).map(p=>[str(p.classCode),p]));
  const at=nowIso(),failures:string[]=[];let submitted=0;
  for(const i of items){
   try{
    const c=d.classes.get(i.classCode);
    if(!c)throw new HttpError(400,'unknown class');
    if(i.assetCode&&(!ASSET.test(i.assetCode)||!assets.has(i.assetCode)))throw new HttpError(400,'unknown asset type');
    if(str(c.engineeringAssetCode)===i.assetCode)throw new HttpError(409,'already the current link');
    const doc=await getDoc(CLASS_LINKS+'/'+i.classCode);
    const x=doc?.data||{};
    if(isObj(x.pending)&&str(x.pending.submittedByUid)!==ctx.uid)throw new HttpError(409,'another change is waiting for approval');
    const p=props.get(i.classCode);
    const data={...x,classCode:i.classCode,pending:{assetCode:i.assetCode,previousAssetCode:str(c.engineeringAssetCode),reason,submittedBy:who(ctx),submittedByUid:ctx.uid,submittedAt:at,fromProposal:!!p&&str(p.assetCode)===i.assetCode,confidence:p&&str(p.assetCode)===i.assetCode?str(p.confidence):''},dismissed:null,
     log:logged(x,{at,by:who(ctx),event:'submitted',assetCode:i.assetCode,reason})};
    if(!(doc?await writeDoc(CLASS_LINKS+'/'+i.classCode,data,{updateTime:doc.updateTime}):await writeDoc(CLASS_LINKS+'/'+i.classCode,data,{exists:false})))throw new HttpError(409,'changed at the same time');
    submitted++;
   }catch(e){failures.push(i.classCode+': '+(e instanceof Error?e.message:'failed'));}
  }
  await record(ctx,'asset.engineering.class_links.submit','Class asset type links',{submitted,failures:failures.length,reason,items:items.slice(0,60)});
  return {ok:failures.length===0,submitted,failures};
 })],
 // Maker: dismiss proposals that do not apply (no data change). Audited.
 'POST /api/admin/asset/engineering/class-links/dismiss':[staff('admin.asset.engineering.class_links.dismiss','write',async ctx=>{
  const reason=reasonOf(ctx.body.reason),codes=codesOf(ctx.body.classCodes),at=nowIso();let dismissed=0;const failures:string[]=[];
  for(const code of codes){
   const doc=await getDoc(CLASS_LINKS+'/'+code),x=doc?.data||{};
   if(isObj(x.pending)){failures.push(code+': a change is waiting for approval');continue;}
   const data={...x,classCode:code,dismissed:{by:who(ctx),byUid:ctx.uid,at,reason},log:logged(x,{at,by:who(ctx),event:'dismissed',reason})};
   if(doc?await writeDoc(CLASS_LINKS+'/'+code,data,{updateTime:doc.updateTime}):await writeDoc(CLASS_LINKS+'/'+code,data,{exists:false}))dismissed++;else failures.push(code+': changed at the same time');
  }
  await record(ctx,'asset.engineering.class_links.dismiss','Class asset type links',{dismissed,failures:failures.length,reason,classCodes:codes.slice(0,80)});
  return {ok:failures.length===0,dismissed,failures};
 })],
 // Maker: withdraw own pending changes.
 'POST /api/admin/asset/engineering/class-links/withdraw':[staff('admin.asset.engineering.class_links.withdraw','write',async ctx=>{
  const codes=codesOf(ctx.body.classCodes),at=nowIso();let withdrawn=0;const failures:string[]=[];
  for(const code of codes){
   const doc=await getDoc(CLASS_LINKS+'/'+code),x=doc?.data||{};
   if(!doc||!isObj(x.pending)){failures.push(code+': nothing pending');continue;}
   if(str(x.pending.submittedByUid)!==ctx.uid&&ctx.role!=='super_admin'){failures.push(code+': only the submitter can withdraw');continue;}
   if(await writeDoc(CLASS_LINKS+'/'+code,{...x,pending:null,log:logged(x,{at,by:who(ctx),event:'withdrawn'})},{updateTime:doc.updateTime}))withdrawn++;else failures.push(code+': changed at the same time');
  }
  await record(ctx,'asset.engineering.class_links.withdraw','Class asset type links',{withdrawn,failures:failures.length,classCodes:codes.slice(0,80)});
  return {ok:failures.length===0,withdrawn,failures};
 })],
 // Checker: approve or return pending changes. The submitter cannot approve their own change.
 'POST /api/admin/asset/engineering/class-links/decide':[staff('admin.asset.engineering.class_links.decide','super',async ctx=>{
  const codes=codesOf(ctx.body.classCodes),approve=ctx.body.approve===true,reason=reasonOf(ctx.body.reason),at=nowIso();
  let decided=0;const failures:string[]=[];
  for(const code of codes){
   const doc=await getDoc(CLASS_LINKS+'/'+code),x=doc?.data||{};
   const pending=isObj(x.pending)?x.pending:null;
   if(!doc||!pending){failures.push(code+': nothing pending');continue;}
   if(str(pending.submittedByUid)===ctx.uid){failures.push(code+': segregation of duties, you submitted this change');continue;}
   const data=approve
    ?{...x,effective:{assetCode:str(pending.assetCode),previousAssetCode:str(pending.previousAssetCode),approvedBy:who(ctx),approvedByUid:ctx.uid,approvedAt:at,approvalReason:reason,submittedBy:str(pending.submittedBy),submitReason:str(pending.reason)},pending:null,log:logged(x,{at,by:who(ctx),event:'approved',assetCode:str(pending.assetCode),reason})}
    :{...x,pending:null,log:logged(x,{at,by:who(ctx),event:'returned',assetCode:str(pending.assetCode),reason})};
   if(await writeDoc(CLASS_LINKS+'/'+code,data,{updateTime:doc.updateTime}))decided++;else failures.push(code+': changed at the same time');
  }
  if(approve&&decided)await bumpVersion();
  await record(ctx,approve?'asset.engineering.class_links.approve':'asset.engineering.class_links.return','Class asset type links',{decided,failures:failures.length,reason,classCodes:codes.slice(0,80)});
  return {ok:failures.length===0,decided,failures};
 })],

 'POST /api/admin/asset/engineering/coverage':[staff('admin.asset.engineering.coverage','read',async()=>{
  const {d,depth}=await classDepth();
  const groups=names(d.groups);
  const byGroup=new Map<string,Record<string,number>>();
  for(const c of d.classes.values()){
   const g=str(c.groupCode),row=byGroup.get(g)||{classes:0,full:0,generic_approved:0,generic_review:0,outside_engineering:0,specialist_plan:0,unassigned:0};
   row.classes++;row[depth.get(str(c.code))||'unassigned']=(row[depth.get(str(c.code))||'unassigned']||0)+1;byGroup.set(g,row);
  }
  const rows=[...byGroup.entries()].map(([g,r])=>({groupCode:g,group:groups.get(g)||g,...r,fullPercent:Math.round(100*r.full/Math.max(1,r.classes))})).sort((a,b)=>a.groupCode.localeCompare(b.groupCode));
  const total=rows.reduce((t,r)=>{for(const k of ['classes','full','generic_approved','generic_review','outside_engineering','specialist_plan','unassigned'])t[k]=(t[k]||0)+Number((r as Record<string,unknown>)[k]||0);return t;},{} as Record<string,number>);
  return {libraryVersion:d.version,releaseId:d.releaseId,rows,total};
 })],
 'POST /api/admin/asset/engineering/generic-types':[staff('admin.asset.engineering.generic_types','read',async ctx=>{
  const releaseId=await activeEngineeringRelease();
  const [{d,reviews,depth},rel,decisions]=await Promise.all([classDepth(),readReleaseHeader(releaseId),listDocs(CANDIDATE_REVIEWS)]);
  const using=new Map<string,{classes:number;onFull:number}>();
  for(const c of d.classes.values())for(const m of classAssemblyMappings(d,str(c.code))){
   const k=str(m.assemblyCode),u=using.get(k)||{classes:0,onFull:0};u.classes++;if(depth.get(str(c.code))==='full')u.onFull++;using.set(k,u);
  }
  const byCode=new Map(decisions.map(x=>[x.id,x.data]));
  const rowsOut=rows(rel.candidates).map(c=>{
   const code=str(c.code),x=byCode.get(code)||{},pending=isObj(x.pending)?x.pending:null,a=reviews.approved.get(code),u=using.get(code)||{classes:0,onFull:0};
   const st=isObj(c.statistics)?c.statistics:{};
   return {code,name:str(c.name),family:str(c.family),activities:Number(st.activities)||0,tasks:Number(st.tasks)||0,coverageComplete:isObj(st.coverage)&&st.coverage.complete===true,
    classes:u.classes,classesOnFullType:u.onFull,state:pending?'pending':a?'approved':'review_required',pendingAction:pending?str(pending.action):'',pendingBy:pending?str(pending.submittedBy):'',pendingByUid:pending?str(pending.submittedByUid):'',pendingReason:pending?str(pending.reason):'',
    approvedBy:a?.approvedBy||'',approvedAt:a?.approvedAt||''};
  });
  const count=(st:string)=>rowsOut.filter(r=>r.state===st).length;
  return {libraryVersion:d.version,rows:rowsOut,uid:ctx.uid,canWrite:ctx.role!=='mems_support',canApprove:ctx.role==='super_admin',summary:{types:rowsOut.length,approved:count('approved'),pending:count('pending'),reviewRequired:count('review_required'),inUse:rowsOut.filter(r=>r.classes>0).length}};
 })],
 // Maker: submit generic types for approval (or for revocation of an approval).
 'POST /api/admin/asset/engineering/generic-types/submit':[staff('admin.asset.engineering.generic_types.submit','write',async ctx=>{
  const reason=reasonOf(ctx.body.reason),codes=typeCodesOf(ctx.body.codes),action=str(ctx.body.action)==='revoke'?'revoke':'approve',at=nowIso();
  const releaseId=await activeEngineeringRelease();
  const known=new Set(rows((await readReleaseHeader(releaseId)).candidates).map(c=>str(c.code)));
  const reviews=await approvedCandidates();let submitted=0;const failures:string[]=[];
  for(const code of codes){
   if(!known.has(code)){failures.push(code+': not in the active library');continue;}
   if(action==='approve'&&reviews.approved.has(code)){failures.push(code+': already approved');continue;}
   if(action==='revoke'&&!reviews.approved.has(code)){failures.push(code+': not approved');continue;}
   const doc=await getDoc(CANDIDATE_REVIEWS+'/'+code),x=doc?.data||{};
   if(isObj(x.pending)&&str(x.pending.submittedByUid)!==ctx.uid){failures.push(code+': another request is waiting for approval');continue;}
   const data={...x,code,pending:{action,reason,submittedBy:who(ctx),submittedByUid:ctx.uid,submittedAt:at},log:logged(x,{at,by:who(ctx),event:'submitted_'+action,reason})};
   if(doc?await writeDoc(CANDIDATE_REVIEWS+'/'+code,data,{updateTime:doc.updateTime}):await writeDoc(CANDIDATE_REVIEWS+'/'+code,data,{exists:false}))submitted++;else failures.push(code+': changed at the same time');
  }
  await record(ctx,'asset.engineering.generic_types.submit','Generic assembly types',{action,submitted,failures:failures.length,reason,codes:codes.slice(0,80)});
  return {ok:failures.length===0,submitted,failures};
 })],
 'POST /api/admin/asset/engineering/generic-types/withdraw':[staff('admin.asset.engineering.generic_types.withdraw','write',async ctx=>{
  const codes=typeCodesOf(ctx.body.codes),at=nowIso();let withdrawn=0;const failures:string[]=[];
  for(const code of codes){
   const doc=await getDoc(CANDIDATE_REVIEWS+'/'+code),x=doc?.data||{};
   if(!doc||!isObj(x.pending)){failures.push(code+': nothing pending');continue;}
   if(str(x.pending.submittedByUid)!==ctx.uid&&ctx.role!=='super_admin'){failures.push(code+': only the submitter can withdraw');continue;}
   if(await writeDoc(CANDIDATE_REVIEWS+'/'+code,{...x,pending:null,log:logged(x,{at,by:who(ctx),event:'withdrawn'})},{updateTime:doc.updateTime}))withdrawn++;else failures.push(code+': changed at the same time');
  }
  await record(ctx,'asset.engineering.generic_types.withdraw','Generic assembly types',{withdrawn,failures:failures.length,codes:codes.slice(0,80)});
  return {ok:failures.length===0,withdrawn,failures};
 })],
 // Checker: approve or return requests. The submitter cannot decide their own request.
 'POST /api/admin/asset/engineering/generic-types/decide':[staff('admin.asset.engineering.generic_types.decide','super',async ctx=>{
  const codes=typeCodesOf(ctx.body.codes),approve=ctx.body.approve===true,reason=reasonOf(ctx.body.reason),at=nowIso();
  let decided=0;const failures:string[]=[];
  for(const code of codes){
   const doc=await getDoc(CANDIDATE_REVIEWS+'/'+code),x=doc?.data||{},pending=isObj(x.pending)?x.pending:null;
   if(!doc||!pending){failures.push(code+': nothing pending');continue;}
   if(str(pending.submittedByUid)===ctx.uid){failures.push(code+': segregation of duties, you submitted this request');continue;}
   const grant=str(pending.action)!=='revoke';
   const data=approve
    ?{...x,effective:{approved:grant,approvedBy:who(ctx),approvedByUid:ctx.uid,approvedAt:at,approvalReason:reason,submittedBy:str(pending.submittedBy),submitReason:str(pending.reason)},pending:null,log:logged(x,{at,by:who(ctx),event:grant?'approved':'approval_revoked',reason})}
    :{...x,pending:null,log:logged(x,{at,by:who(ctx),event:'returned',reason})};
   if(await writeDoc(CANDIDATE_REVIEWS+'/'+code,data,{updateTime:doc.updateTime}))decided++;else failures.push(code+': changed at the same time');
  }
  if(approve&&decided)await bumpReviewVersion();
  await record(ctx,approve?'asset.engineering.generic_types.approve':'asset.engineering.generic_types.return','Generic assembly types',{decided,failures:failures.length,reason,codes:codes.slice(0,80)});
  return {ok:failures.length===0,decided,failures};
 })],
 'POST /api/admin/asset/engineering/migration':[staff('admin.asset.engineering.migration','read',async()=>libraryMigrationHealth())],
};
