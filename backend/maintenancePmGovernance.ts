import {createHash} from 'node:crypto';
import {getDoc,listDocs,writeDoc,commitChecked,HttpError,str,isObj,nowIso,type Obj,type Plain} from './core';
import {canAt,canAnywhere,scopeOf} from './access';
import type {OrgContext} from './guards';
import {withLock} from './finCore';
import {bypass} from './testModeCore';
import {audit} from './audit';
import {PM_ACTIONS,normalizedRules,approvalPayload,stablePmJson,pmPermission,type PmAction} from './maintenancePmActivityCatalog';
const root=(ctx:OrgContext)=>'organizations/'+ctx.orgId;
const policyPath=(ctx:OrgContext)=>root(ctx)+'/maintenance_pm_governance/active';
const draftPath=(ctx:OrgContext)=>root(ctx)+'/maintenance_pm_governance/draft';
const approvalCol=(ctx:OrgContext)=>root(ctx)+'/maintenance_pm_approvals';
const arr=(x:unknown)=>Array.isArray(x)?x.map(str).filter(Boolean):[];
const admin=(ctx:OrgContext)=>ctx.role==='org_super_admin';
const hash=(x:unknown)=>createHash('sha256').update(stablePmJson(x)).digest('hex');
async function log(ctx:OrgContext,action:string,id:string,detail:string){await audit([{category:'maintenance',action:'mnt.pm.governance.'+action,actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:id},details:detail}]);}
export async function pmPolicy(ctx:OrgContext){const d=await getDoc(policyPath(ctx));return {version:Number(d?.data.version)||0,rules:normalizedRules(d?.data.rules)};}
export async function pmRole(ctx:OrgContext,key:PmAction,path:string[],legacyAdmin=false){
 const p=await pmPolicy(ctx),a=PM_ACTIONS[key],r=p.rules[key];
 if(a.global&&!admin(ctx))throw new HttpError(403,'Organization super administrator required for '+a.label+'.');
 if(!a.global){
  if(!path.length)throw new HttpError(403,'A valid equipment scope is required.');
  if(legacyAdmin&&!admin(ctx)&&!r.restricted)throw new HttpError(403,'Organization super administrator required; enable delegated PM activity access in governance first.');
  if(r.restricted&&!canAt(ctx,pmPermission(key),path,await scopeOf(ctx))&&!bypass(ctx,'mnt.pm.role.'+key))throw new HttpError(403,pmPermission(key)+' is required at this location.');
 }
 return p;
}
export async function pmEditable(ctx:OrgContext,key:PmAction,basePermission='MNT.admin'){if(admin(ctx))return true;const p=await pmPolicy(ctx);return !PM_ACTIONS[key].global&&p.rules[key].restricted&&canAnywhere(ctx,pmPermission(key))&&canAnywhere(ctx,basePermission);}
async function allowedChecker(ctx:OrgContext,key:PmAction,path:string[]){return PM_ACTIONS[key].global?admin(ctx):canAt(ctx,'MNT.PM.approve',path,await scopeOf(ctx))&&canAt(ctx,'MNT.view',path,await scopeOf(ctx));}
/** Called only inside existing mutation locks, AFTER existing role/scope/business checks. An approved token is consumed once before mutation. */
export async function pmAuthorize(ctx:OrgContext,key:PmAction,path:string[],legacyAdmin=false){
 const p=await pmRole(ctx,key,path,legacyAdmin);
 if(!p.rules[key].checker)return;
 if(bypass(ctx,'mnt.pm.maker_checker.'+key))return;
 const payload=approvalPayload(key,ctx.body),fingerprint=hash([p.version,key,path,ctx.uid,payload]),id=fingerprint,docPath=approvalCol(ctx)+'/'+id;
 await withLock(ctx.orgId,'maintenance_pm_governance',async()=>{
 const live=await pmPolicy(ctx);if(live.version!==p.version)throw new HttpError(409,'PM governance changed; reload and try again.');
 const old=await getDoc(docPath),d=old?.data,at=nowIso(),attempt=(Number(d?.attempt)||0)+1;
 if(d?.status==='approved'){
  if(d.maker!==ctx.uid||d.fingerprint!==fingerprint||Number(d.policyVersion)!==p.version||Date.parse(str(d.expiresAt))<=Date.now())throw new HttpError(409,'Approval expired or no longer matches this exact change.');
  if(!await writeDoc(docPath,{...d,status:'consumed',consumedAt:at,consumedBy:ctx.uid},{updateTime:old!.updateTime}))throw new HttpError(409,'Approval was already used.');
  await log(ctx,'consume',id,key+' — approval consumed before application; outcome remains in the normal transaction audit.');return;
 }
 if(d?.status==='pending')throw new HttpError(409,'Pending independent PM approval. Open PM Governance & approvals to review the request.');
 if(d?.status==='rejected')throw new HttpError(409,'This exact change was rejected. Revise it or request a new approval in PM Governance & approvals.');
 const next:Obj={key,path,payload:payload as Plain,fingerprint,policyVersion:p.version,maker:ctx.uid,makerName:[str(ctx.me.data.firstName),str(ctx.me.data.lastName)].filter(Boolean).join(' ')||ctx.uid,submittedAt:at,status:'pending',attempt};
 if(!await commitChecked([{path:docPath,data:next,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:docPath+'/attempts/'+String(attempt),data:{...next,priorStatus:str(d?.status)},precondition:{exists:false}}]))throw new HttpError(409,'Approval request changed.');
 await log(ctx,'submit',id,key);throw new HttpError(409,'Submitted for independent PM approval. Open PM Governance & approvals, then apply the approved change.');
 });
}
export async function assertCallingMode(ctx:OrgContext,calling:string){const p=await pmPolicy(ctx);if(calling==='automatic'&&(p.rules.stage.checker||p.rules.call.checker))throw new HttpError(409,'Switch off per-batch stage/call approval before enabling automatic calling. Automatic calling is authorized through the PM setup policy.');}
export async function pmGovernanceRoute(ctx:OrgContext){
 const b=ctx.body,action=str(b.action),p=await pmPolicy(ctx);
 if(['save_policy','publish_policy'].includes(action)){
 if(!admin(ctx))throw new HttpError(403,'Organization super administrator required.');
 // Lifecycle lock first: same order as setup mutations; automatic calling and manual approval must never conflict.
 return withLock(ctx.orgId,'maintenance_pm_lifecycle',()=>withLock(ctx.orgId,'maintenance_pm_governance',async()=>{
 const active=await getDoc(policyPath(ctx)),draft=await getDoc(draftPath(ctx)),version=Number(active?.data.version)||0,at=nowIso(),reason=str(b.reason).trim();
 if(reason.length<10||reason.length>500)throw new HttpError(400,'Enter a governance change reason (10–500 characters).');
 if(Number(b.version)!==version)throw new HttpError(409,'Active PM governance changed; reload.');
 if(action==='save_policy'){
 if(Number(b.draftVersion||0)!==Number(draft?.data.draftVersion||0)&&Number(draft?.data.baseVersion)===version)throw new HttpError(409,'Governance draft changed; reload.');
 const next={baseVersion:version,draftVersion:(Number(draft?.data.draftVersion)||0)+1,rules:normalizedRules(b.rules),maker:ctx.uid,at,reason};
 if(!await writeDoc(draftPath(ctx),next,draft?{updateTime:draft.updateTime}:{exists:false}))throw new HttpError(409,'Governance draft changed; reload.');
 await log(ctx,'policy_draft','default',reason);return {ok:true};
 }
 if(!draft||Number(draft.data.baseVersion)!==version||Number(b.draftVersion)!==Number(draft.data.draftVersion))throw new HttpError(409,'Save and review the current governance draft first.');
 if(draft.data.maker===ctx.uid&&!bypass(ctx,'mnt.pm.governance.policy_maker_checker'))throw new HttpError(403,'A different organization super administrator must publish this governance draft.');
 const rules=normalizedRules(draft.data.rules),setup=await getDoc(root(ctx)+'/maintenance_pm_settings/default');
 if(setup?.data.calling==='automatic'&&(rules.stage.checker||rules.call.checker))throw new HttpError(409,'Switch to manual calling before enabling per-batch maker-checker.');
 const next={version:version+1,rules,maker:str(draft.data.maker),approvedBy:ctx.uid,approvedAt:at,reason,approvalMode:draft.data.maker===ctx.uid?'development_test_override':'independent'};
 if(!await commitChecked([{path:policyPath(ctx),data:next,precondition:active?{updateTime:active.updateTime}:{exists:false}},{path:policyPath(ctx)+'/versions/'+String(next.version),data:next,precondition:{exists:false}},{path:draftPath(ctx),data:{...draft.data,publishedAt:at,publishedVersion:next.version},precondition:{updateTime:draft.updateTime}}]))throw new HttpError(409,'Governance changed; reload.');
 await log(ctx,'policy_publish','default',reason);return {ok:true};
 }));
 }
 if(['approve','reject','resubmit'].includes(action))return withLock(ctx.orgId,'maintenance_pm_governance',async()=>{
 const id=str(b.id);if(!/^[a-f0-9]{64}$/.test(id))throw new HttpError(400,'Invalid approval request');
 const path=approvalCol(ctx)+'/'+id,d=await getDoc(path);if(!d)throw new HttpError(404,'Approval request not found.');
 const key=str(d.data.key) as PmAction,scope=arr(d.data.path),live=await pmPolicy(ctx);
 if(!Object.prototype.hasOwnProperty.call(PM_ACTIONS,key)||Number(d.data.policyVersion)!==live.version)throw new HttpError(409,'Request policy is no longer current.');
 const reason=str(b.reason).trim();if(reason.length<10||reason.length>500)throw new HttpError(400,'Enter decision reason (10–500 characters).');
 const at=nowIso();
 if(action==='resubmit'){
 if(d.data.maker!==ctx.uid||!['rejected','consumed','approved'].includes(str(d.data.status))||d.data.status==='approved'&&Date.parse(str(d.data.expiresAt))>Date.now())throw new HttpError(403,'Only the original maker may resubmit a rejected, consumed or expired request.');
 const attempt=(Number(d.data.attempt)||0)+1,next={key,path:scope,payload:d.data.payload,fingerprint:d.data.fingerprint,policyVersion:live.version,maker:ctx.uid,makerName:d.data.makerName,submittedAt:at,status:'pending',attempt};
 if(!await commitChecked([{path,data:next,precondition:{updateTime:d.updateTime}},{path:path+'/attempts/'+String(attempt),data:{...next,reason},precondition:{exists:false}}]))throw new HttpError(409,'Request changed.');await log(ctx,'resubmit',id,reason);return {ok:true};
 }
 if(d.data.status!=='pending'||!await allowedChecker(ctx,key,scope))throw new HttpError(403,'An authorized checker is required for this pending request.');
 if(d.data.maker===ctx.uid&&!bypass(ctx,'mnt.pm.approval.independence'))throw new HttpError(403,'Maker and checker must be different employees.');
 const next={...d.data,status:action==='approve'?'approved':'rejected',decidedBy:ctx.uid,decidedAt:at,decisionReason:reason,expiresAt:new Date(Date.now()+7*86400000).toISOString()};
 if(!await commitChecked([{path,data:next,precondition:{updateTime:d.updateTime}},{path:path+'/attempts/'+String(d.data.attempt)+'/decisions/final',data:next,precondition:{exists:false}}]))throw new HttpError(409,'Request changed.');
 await log(ctx,action,id,reason);return {ok:true};
 });
 const draft=admin(ctx)?await getDoc(draftPath(ctx)):null,requests=[];
 for(const d of (await listDocs(approvalCol(ctx))).sort((a,b)=>str(b.data.submittedAt).localeCompare(str(a.data.submittedAt)))){
 const key=str(d.data.key) as PmAction;if(!Object.prototype.hasOwnProperty.call(PM_ACTIONS,key))continue;
 const maker=d.data.maker===ctx.uid,checker=await allowedChecker(ctx,key,arr(d.data.path));if(!maker&&!checker)continue;
 if(maker&&!PM_ACTIONS[key].global&&!canAt(ctx,'MNT.view',arr(d.data.path),await scopeOf(ctx)))continue;
 requests.push({id:d.id,key,label:PM_ACTIONS[key].label,status:d.data.status,makerName:d.data.makerName,submittedAt:d.data.submittedAt,policyVersion:d.data.policyVersion,decisionReason:d.data.decisionReason||'',canDecide:checker&&d.data.status==='pending'&&(!maker||ctx.testMode===true)&&Number(d.data.policyVersion)===p.version,canApply:maker&&d.data.status==='approved'&&Date.parse(str(d.data.expiresAt))>Date.now()&&Number(d.data.policyVersion)===p.version,canResubmit:maker&&Number(d.data.policyVersion)===p.version&&(['consumed','rejected'].includes(str(d.data.status))||d.data.status==='approved'&&Date.parse(str(d.data.expiresAt))<=Date.now()),...(maker||checker?{payload:d.data.payload,route:PM_ACTIONS[key].route}:{} )});if(requests.length>=100)break;
 }
 return {...p,activities:Object.entries(PM_ACTIONS).map(([key,a])=>({key,label:a.label,permission:a.global?'org_super_admin':pmPermission(key as PmAction),global:a.global,checkerEligible:a.checker})),draft:draft&&Number(draft.data.baseVersion)===p.version?draft.data:null,editable:admin(ctx),testMode:ctx.testMode===true,requests};
}
