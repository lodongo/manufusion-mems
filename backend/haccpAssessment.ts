import {randomUUID} from 'node:crypto';
import {getDoc,listDocs,writeDoc,commitChecked,nowIso,HttpError,str,type Doc} from './core';
import {orgRoute,type OrgContext} from './guards';
import {canAt,nodePath,scopeOf} from './access';
import {audit} from './audit';
import {getPublishedHaccpMaster} from './haccpMaster';

type Row=Record<string,any>;
const P='QLT.haccp.';
const root=(c:OrgContext)=>'organizations/'+c.orgId;
const configs=(c:OrgContext)=>root(c)+'/haccp_programmes';
const runs=(c:OrgContext)=>root(c)+'/haccp_assessments';
const id=(v:unknown)=>{const s=str(v);if(!/^[A-Za-z0-9_-]{1,100}$/.test(s))throw new HttpError(400,'Invalid record identifier.');return s;};
const required=(v:unknown,max:number,label:string)=>{const s=str(v).trim();if(!s||s.length>max)throw new HttpError(400,label+' is required (maximum '+max+' characters).');return s;};
const optional=(v:unknown,max:number,label:string)=>{const s=str(v).trim();if(s.length>max)throw new HttpError(400,label+' exceeds '+max+' characters.');return s;};
const today=()=>nowIso().slice(0,10);
const date=(v:unknown)=>{const s=str(v);if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)throw new HttpError(400,'Select a valid calendar date.');return s;};
export const FREQUENCIES=['weekly','monthly','half_yearly','yearly'] as const;
export function nextHaccpDate(anchor:string,frequency:string,index:number){
 const d=new Date(anchor+'T00:00:00Z');
 if(!Number.isInteger(index)||index<0||!FREQUENCIES.includes(frequency as any))throw Error('Invalid assessment cycle');
 if(frequency==='weekly'){d.setUTCDate(d.getUTCDate()+7*index);return d.toISOString().slice(0,10);}
 const months=frequency==='monthly'?1:frequency==='half_yearly'?6:12;
 const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months*index);
 const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
 d.setUTCDate(Math.min(day,last));return d.toISOString().slice(0,10);
}
function target(v:unknown){if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>100)throw new HttpError(400,'Target must be between 0 and 100%.');return v;}
async function allowed(c:OrgContext,permission:string,nodeId:string){
 const path=await nodePath(c.orgId,nodeId);
 return path.at(-1)===nodeId&&canAt(c,P+permission,path,await scopeOf(c));
}
async function scope(c:OrgContext,permission:string,nodeId:string){
 if(!await allowed(c,permission,nodeId))throw new HttpError(403,'No '+permission+' permission at the selected organizational scope.');
}
async function record(c:OrgContext,collection:string,key:unknown,permission:string){
 const d=await getDoc(collection+'/'+id(key));if(!d)throw new HttpError(404,'Assessment record not found.');
 await scope(c,permission,str(d.data.scopeId));return d;
}
async function event(c:OrgContext,action:string,key:string,details:string){await audit([{category:'quality',action:'haccp.'+action,actor:c.actor,orgId:c.orgId,meta:c.meta,target:{type:'haccp_assessment',id:key,label:key},details}]);}
function summary(d:Doc){return {id:d.id,...d.data};}
function selectedCriteria(lib:Row,packs:string[]){return (lib.criteria as Row[]).filter(x=>!x.pack_id||packs.includes(x.pack_id));}
function assertRevision(d:Doc,v:unknown){if(v!==d.updateTime)throw new HttpError(409,'This record changed. Reload before saving.');}
function checkedScore(v:unknown){if(typeof v!=='number'||!Number.isInteger(v)||v<0||v>5)throw new HttpError(400,'Select a score from 0 to 5.');return v;}
/** Criticality defaults to the library gate-candidate flag until an assessor confirms it either way. */
export function effectiveCritical(c:Row,r:Row){return r.critical==='yes'||(r.critical!=='no'&&c.critical_gate_candidate===true);}
export function calculateHaccpScore(classifications:Row[],criteria:Row[],results:Row[]){
 const map=new Map(results.map(r=>[r.criterionId,r]));let totalWeight=0,totalScore=0,assessed=0,na=0,mandatory=0,conforming=0,critical=0,pendingCritical=0;const areas=[];
 for(const cl of classifications){
  let w=0,s=0,count=0,done=0,aAssessed=0,aNa=0,aMandatory=0,aConforming=0,aCritical=0;
  for(const c of criteria.filter(x=>x.classification_id===cl.classification_id)){
   count++;const r=map.get(c.criterion_id);if(!r)continue;
   if(r.status==='na'){na++;aNa++;done++;continue;}
   if(r.status!=='assessed')continue;
   done++;assessed++;aAssessed++;w+=c.criticality_weight;s+=r.score*c.criticality_weight;
   if(r.mandatory==='yes'&&['conforming','nonconforming'].includes(r.compliance)){mandatory++;aMandatory++;if(r.compliance==='conforming'){conforming++;aConforming++;}}
   if(effectiveCritical(c,r)&&(r.score<3||r.compliance==='nonconforming'||r.criticalFailure===true)){critical++;aCritical++;}
   if(c.critical_gate_candidate&&r.critical!=='yes'&&r.critical!=='no')pendingCritical++;
  }
  const maturity=w?s/(w*5)*100:null;
  if(maturity!==null){totalWeight+=cl.weight_percent;totalScore+=maturity*cl.weight_percent;}
  areas.push({id:cl.classification_id,title:cl.title,weight:cl.weight_percent,maturity,total:count,completed:done,assessed:aAssessed,na:aNa,mandatory:aMandatory,conforming:aConforming,critical:aCritical});
 }
 // Criticality confirmation is optional during scoring; unconfirmed gate candidates count as critical and stay visible to the reviewer.
 return {maturity:totalWeight?Math.round(totalScore/totalWeight*100)/100:null,coverage:criteria.length?Math.round((assessed+na)/criteria.length*10000)/100:0,assessed,na,total:criteria.length,mandatory,conforming,compliance:mandatory?Math.round(conforming/mandatory*10000)/100:null,critical,pendingCritical,areas,complete:assessed+na===criteria.length&&assessed>0};
}
async function allResults(c:OrgContext,runId:string){const docs=await listDocs(runs(c)+'/'+runId+'/sections');return docs.flatMap(d=>Array.isArray(d.data.results)?d.data.results as Row[]:[]);}
function freshResult(criterion:Row,previous?:Row){return {criterionId:criterion.criterion_id,status:'unassessed',previous:previous?{status:previous.status,score:previous.score??null,mandatory:previous.mandatory??null,compliance:previous.compliance??null,critical:previous.critical??null,criticalReason:previous.criticalReason??'',criticalFailure:previous.criticalFailure===true,evidence:previous.evidence??'',finding:previous.finding??'',naReason:previous.naReason??''}:null};}
const pick=(v:unknown,allowed:string[],label:string)=>{const s=str(v);if(s&&!allowed.includes(s))throw new HttpError(400,'Invalid '+label+'.');return s;};
/** One tap (a score or N/A) is a complete result. Every other field is optional but still validated for consistency. */
export function inputResult(_criterion:Row,input:Row,actor:string,prev:Row):Row{
 const status=str(input.status);
 if(status==='unassessed')return {criterionId:prev.criterionId,status:'unassessed',previous:prev.previous??null,clearedBy:actor,clearedAt:nowIso()};
 if(status==='na')return {...prev,status,score:null,mandatory:null,compliance:null,critical:null,criticalReason:'',criticalFailure:false,evidence:optional(input.evidence,1000,'Evidence'),naReason:optional(input.naReason,500,'N/A justification'),finding:'',assessedBy:actor,assessedAt:nowIso()};
 if(status!=='assessed')throw new HttpError(400,'Select a score or not applicable.');
 const score=checkedScore(input.score),mandatory=pick(input.mandatory,['yes','no'],'mandatory status'),critical=pick(input.critical,['yes','no'],'criticality');
 let compliance=mandatory==='yes'?pick(input.compliance,['conforming','nonconforming'],'compliance status'):(mandatory==='no'?'not_mandatory':'');
 // A score below 3 can never be conforming; the stricter outcome wins instead of rejecting the tap.
 if(compliance==='conforming'&&score<3)compliance='nonconforming';
 const criticalFailure=input.criticalFailure===true;
 if(criticalFailure&&critical==='no')throw new HttpError(400,'A critical control failure cannot be marked not critical.');
 return {...prev,status,score,mandatory,compliance,critical:criticalFailure?'yes':critical,criticalFailure,criticalReason:optional(input.criticalReason,500,'Criticality rationale'),evidence:optional(input.evidence,1000,'Evidence'),finding:optional(input.finding,1000,'Finding'),naReason:'',assessedBy:actor,assessedAt:nowIso()};
}
export const haccpAssessmentRoutes={
 'POST /api/org/quality/haccp/dashboard':[orgRoute('org.quality.haccp.dashboard','QLT.haccp.view',async c=>{
  const lib=await getPublishedHaccpMaster();
  const [nodes,programmes,assessments]=await Promise.all([listDocs(root(c)+'/structure'),listDocs(configs(c)),listDocs(runs(c))]);
  const sc=await scopeOf(c),nodeMap=new Map(nodes.map(n=>[n.id,n]));
  function path(key:string){const out:string[]=[];let n=nodeMap.get(key);for(let i=0;n&&i<14;i++){out.unshift(n.id);n=nodeMap.get(str(n.data.parentId));}return out;}
  const visible=(d:Doc)=>{const p=path(str(d.data.scopeId));return p.length>0&&canAt(c,P+'view',p,sc);};
  const configRows=programmes.filter(visible).map(d=>({...summary(d),revision:d.updateTime,canConfigure:canAt(c,P+'configure',path(str(d.data.scopeId)),sc),canAssess:canAt(c,P+'assess',path(str(d.data.scopeId)),sc),canReview:canAt(c,P+'review',path(str(d.data.scopeId)),sc)}));
  return {libraryVersion:lib.metadata.version,sourceStatus:lib.metadata.status,processPacks:lib.process_packs,scopes:nodes.filter(n=>n.data.status!=='inactive'&&canAt(c,P+'view',path(n.id),sc)).map(n=>({id:n.id,name:str(n.data.name)||n.id,level:n.data.level,path:path(n.id).map(k=>str(nodeMap.get(k)?.data.name)||k).join(' / '),canConfigure:canAt(c,P+'configure',path(n.id),sc)})),programmes:configRows,assessments:assessments.filter(visible).map(summary).sort((a:Row,b:Row)=>str(b.startedAt).localeCompare(str(a.startedAt))),today:today()};
 })],
 'POST /api/org/quality/haccp/configure':[orgRoute('org.quality.haccp.configure','QLT.haccp.configure',async c=>{
  const b=c.body,lib=await getPublishedHaccpMaster(),scopeId=id(b.scopeId);await scope(c,'configure',scopeId);await scope(c,'view',scopeId);
  const node=await getDoc(root(c)+'/structure/'+scopeId);if(!node||node.data.status==='inactive')throw new HttpError(400,'Select an active organization node.');
  const frequency=str(b.frequency);if(!FREQUENCIES.includes(frequency as any))throw new HttpError(400,'Invalid assessment frequency.');
  const packs=Array.isArray(b.packs)?Array.from(new Set(b.packs.map(str))):[];
  if(packs.some(x=>!lib.process_packs.some((p:Row)=>p.pack_id===x)))throw new HttpError(400,'Invalid process pack.');
  const anchorDate=date(b.anchorDate),name=required(b.name,120,'Programme name'),targetScore=target(b.targetScore);
  const key=b.id?id(b.id):randomUUID(),path=configs(c)+'/'+key,old=await getDoc(path);
  if(b.id&&!old)throw new HttpError(404,'Programme not found.');
  if(old){await scope(c,'configure',str(old.data.scopeId));assertRevision(old,b.revision);if(old.data.scopeId!==scopeId)throw new HttpError(400,'Create a new programme for a different organizational scope.');if(old.data.activeRunId)throw new HttpError(409,'Finish the active assessment before changing configuration.');}
  const cadenceChanged=!!old&&(old.data.frequency!==frequency||old.data.anchorDate!==anchorDate);
  const cycleIndex=old&&!cadenceChanged?Number(old.data.cycleIndex)||0:0;
  const data={name,scopeId,scopeName:str(node.data.name)||scopeId,frequency,anchorDate,targetScore,packs,libraryVersion:lib.metadata.version,cycleIndex,nextDue:nextHaccpDate(anchorDate,frequency,cycleIndex),activeRunId:'',latestReviewedId:old?.data.latestReviewedId??'',createdAt:old?.data.createdAt??nowIso(),updatedAt:nowIso(),updatedBy:c.uid};
  if(!await writeDoc(path,data,old?{updateTime:old.updateTime}:{exists:false}))throw new HttpError(409,'Programme changed. Reload and retry.');
  await event(c,'configure',key,frequency+'; target '+targetScore+'%; scope '+scopeId);return {id:key};
 })],
 'POST /api/org/quality/haccp/start':[orgRoute('org.quality.haccp.start','QLT.haccp.assess',async c=>{
  const p=await record(c,configs(c),c.body.programmeId,'assess');await scope(c,'view',str(p.data.scopeId));
  if(p.data.activeRunId)throw new HttpError(409,'An assessment is already active for this programme.');
  const lib=await getPublishedHaccpMaster();if(p.data.libraryVersion!==lib.metadata.version)throw new HttpError(409,'Review the new library version in programme setup.');
  const criteria=selectedCriteria(lib,p.data.packs as string[]),prevId=str(p.data.latestReviewedId),previous=prevId?await allResults(c,prevId):[],prev=new Map(previous.map(r=>[r.criterionId,r]));
  const key=randomUUID(),path=runs(c)+'/'+key,now=nowIso(),due=str(p.data.nextDue);
  const data={programmeId:p.id,scopeId:p.data.scopeId,scopeName:p.data.scopeName,name:p.data.name,frequency:p.data.frequency,targetScore:p.data.targetScore,packs:p.data.packs,libraryVersion:lib.metadata.version,previousAssessmentId:prevId,scheduledDate:due,startedAt:now,startedBy:c.uid,contributorIds:[c.uid],status:'in_progress',score:calculateHaccpScore(lib.classifications,criteria,[]),updatedAt:now};
  const writes=[{path,data,precondition:{exists:false}},{path:configs(c)+'/'+p.id,data:{...p.data,activeRunId:key,updatedAt:now},precondition:{updateTime:p.updateTime}},...lib.classifications.map((cl:Row)=>({path:path+'/sections/'+cl.classification_id,data:{classificationId:cl.classification_id,results:criteria.filter(x=>x.classification_id===cl.classification_id).map(x=>freshResult(x,prev.get(x.criterion_id)))},precondition:{exists:false}}))];
  if(!await commitChecked(writes))throw new HttpError(409,'Another assessment was started or programme changed.');
  await event(c,'start',key,'Previous reviewed assessment: '+(prevId||'none'));return {id:key};
 })],
 'POST /api/org/quality/haccp/section':[orgRoute('org.quality.haccp.section','QLT.haccp.view',async c=>{
  const r=await record(c,runs(c),c.body.id,'view');const section=id(c.body.classificationId),lib=await getPublishedHaccpMaster();
  if(r.data.libraryVersion!==lib.metadata.version)throw new HttpError(409,'This historical library version is not available.');
  const d=await getDoc(runs(c)+'/'+r.id+'/sections/'+section);if(!d)throw new HttpError(404,'Classification not found.');
  return {run:summary(r),revision:d.updateTime,runRevision:r.updateTime,classification:lib.classifications.find((x:Row)=>x.classification_id===section),items:lib.items.filter((x:Row)=>x.classification_id===section),criteria:selectedCriteria(lib,r.data.packs as string[]).filter(x=>x.classification_id===section),results:d.data.results,canAssess:await allowed(c,'assess',str(r.data.scopeId)),canReview:await allowed(c,'review',str(r.data.scopeId))};
 })],
 'POST /api/org/quality/haccp/save':[orgRoute('org.quality.haccp.save','QLT.haccp.assess',async c=>{
  const r=await record(c,runs(c),c.body.id,'assess');if(!['in_progress','returned'].includes(str(r.data.status)))throw new HttpError(409,'Assessment is locked for review.');
  const section=id(c.body.classificationId),path=runs(c)+'/'+r.id+'/sections/'+section,d=await getDoc(path);if(!d)throw new HttpError(404,'Classification not found.');assertRevision(d,c.body.revision);
  const lib=await getPublishedHaccpMaster(),criteria=selectedCriteria(lib,r.data.packs as string[]);if(lib.metadata.version!==r.data.libraryVersion)throw new HttpError(409,'Library version changed.');
  const inputs=c.body.results;if(!Array.isArray(inputs)||inputs.length<1||inputs.length>100)throw new HttpError(400,'Select assessment results to save.');
  const sectionResults=(d.data.results as Row[]),byId=new Map(sectionResults.map(x=>[x.criterionId,x])),seen=new Set<string>();
  for(const input of inputs){if(!input||typeof input!=='object')throw new HttpError(400,'Invalid assessment result.');const key=str(input.criterionId),old=byId.get(key),criterion=criteria.find(x=>x.criterion_id===key&&x.classification_id===section);if(!old||!criterion||seen.has(key))throw new HttpError(400,'Invalid or duplicate criterion.');seen.add(key);byId.set(key,inputResult(criterion,input,c.uid,old));}
  const results=Array.from(byId.values());
  // Recalculate from the entire versioned assessment; optimistic run lock prevents stale concurrent rollups.
  const docs=await listDocs(runs(c)+'/'+r.id+'/sections'),all=docs.flatMap(x=>x.id===section?results:x.data.results as Row[]);
  const score=calculateHaccpScore(lib.classifications,criteria,all);
  const contributors=Array.from(new Set([...(r.data.contributorIds as string[]),c.uid]));
  const now=nowIso(),updated={...r.data,score,contributorIds:contributors,updatedAt:now};
  if(!await commitChecked([{path,data:{classificationId:section,results},precondition:{updateTime:d.updateTime}},{path:runs(c)+'/'+r.id,data:updated,precondition:{updateTime:r.updateTime}}]))throw new HttpError(409,'Another assessor saved changes. Reload before saving.');
  await event(c,'save',r.id,seen.size+' criteria; critical failures '+score.critical);
  // A lightweight post-save snapshot avoids downloading the immutable rubric on every touch.
  // A failed read must not disguise an already committed score as a failed write.
  try{
   const [saved,latest]=await Promise.all([getDoc(path),getDoc(runs(c)+'/'+r.id)]);
   if(saved&&latest&&Array.isArray(saved.data.results))return {score:latest.data.score,results:saved.data.results,revision:saved.updateTime,runRevision:latest.updateTime,run:summary(latest)};
  }catch(e){console.warn('HACCP saved; refresh snapshot required',e instanceof Error?e.message:'unknown');}
  return {score,refreshRequired:true};
 })],
 'POST /api/org/quality/haccp/submit':[orgRoute('org.quality.haccp.submit','QLT.haccp.assess',async c=>{
  const r=await record(c,runs(c),c.body.id,'assess');if(!['in_progress','returned'].includes(str(r.data.status)))throw new HttpError(409,'Assessment is not editable.');
  const lib=await getPublishedHaccpMaster(),score=calculateHaccpScore(lib.classifications,selectedCriteria(lib,r.data.packs as string[]),await allResults(c,r.id));
  if(!score.complete)throw new HttpError(400,'Score or mark N/A every criterion before submitting.');
  const updated={...r.data,score,status:'submitted',submittedBy:c.uid,submittedAt:nowIso(),updatedAt:nowIso(),contributorIds:Array.from(new Set([...(r.data.contributorIds as string[]),c.uid]))};
  if(!await writeDoc(runs(c)+'/'+r.id,updated,{updateTime:r.updateTime}))throw new HttpError(409,'Assessment changed; retry.');
  await event(c,'submit',r.id,'Submitted for independent review');return {status:'submitted'};
 })],
 'POST /api/org/quality/haccp/review':[orgRoute('org.quality.haccp.review','QLT.haccp.review',async c=>{
  const r=await record(c,runs(c),c.body.id,'review');if(r.data.status!=='submitted')throw new HttpError(409,'Only submitted assessments can be reviewed.');
  if((r.data.contributorIds as string[]).includes(c.uid))throw new HttpError(403,'An independent reviewer must review this assessment.');
  const decision=str(c.body.decision),note=required(c.body.note,2000,'Review comments');
  if(decision==='return'){
   if(!await writeDoc(runs(c)+'/'+r.id,{...r.data,status:'returned',reviewNote:note,reviewedBy:c.uid,reviewedAt:nowIso(),updatedAt:nowIso()},{updateTime:r.updateTime}))throw new HttpError(409,'Assessment changed; retry.');
   await event(c,'return',r.id,note);return {status:'returned'};
  }
  if(decision!=='approve')throw new HttpError(400,'Invalid review decision.');
  const lib=await getPublishedHaccpMaster(),score=calculateHaccpScore(lib.classifications,selectedCriteria(lib,r.data.packs as string[]),await allResults(c,r.id));
  if(!score.complete||c.body.confirmReview!==true||(score.na>0&&c.body.approveNa!==true))throw new HttpError(400,'Confirm independent review of all results and N/A justifications.');
  const p=await getDoc(configs(c)+'/'+str(r.data.programmeId));if(!p||p.data.activeRunId!==r.id)throw new HttpError(409,'Programme active assessment changed.');
  const idx=Number(p.data.cycleIndex)+1,now=nowIso(),qualified=score.critical===0&&score.mandatory>0&&score.conforming===score.mandatory&&score.maturity!==null&&score.maturity>=Number(r.data.targetScore);
  const update={...r.data,score,status:'reviewed',reviewNote:note,reviewedBy:c.uid,reviewedAt:now,updatedAt:now,naApproved:true,targetAchieved:qualified,riskStatus:score.critical?'critical_gaps_open':'no_confirmed_critical_gaps'};
  if(!await commitChecked([{path:runs(c)+'/'+r.id,data:update,precondition:{updateTime:r.updateTime}},{path:configs(c)+'/'+p.id,data:{...p.data,activeRunId:'',latestReviewedId:r.id,cycleIndex:idx,nextDue:nextHaccpDate(str(p.data.anchorDate),str(p.data.frequency),idx),updatedAt:now},precondition:{updateTime:p.updateTime}}]))throw new HttpError(409,'Assessment changed; retry.');
  await event(c,'review',r.id,'Reviewed; critical gaps '+score.critical+'; '+note);return {status:'reviewed'};
 })],
};
