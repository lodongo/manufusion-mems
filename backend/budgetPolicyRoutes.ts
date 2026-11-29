import {HttpError,getDoc,listDocs,nowIso,str} from './core';
import {orgRoute,type OrgContext} from './guards';
import {chainOf,commit,createRequest,hashKey,leOf,needEntity,permAt,reasonOf,registerHandler,scopeOf,today,unitsOf,withLock,yearsOf,entityOf,type Obj,type Unit} from './finCore';
import {testModeEnvironmentAllowed} from './testModeCore';
import {hasBudgetPolicyApproval,resolveBudgetPolicy,validateBudgetPolicy,type ApprovedBudgetPolicy,type BudgetPolicyInput} from './budgetPolicy';

const root=(org:string)=>`organizations/${org}`;
const headPath=(org:string,le:string,scope:string)=>`${root(org)}/budget_policy_heads/${hashKey(le+'|'+scope)}`;
const versionPath=(org:string,le:string,scope:string,version:number)=>`${root(org)}/budget_policy_versions/${hashKey(le+'|'+scope+'|'+version)}`;
const clean=(x:unknown)=>str(x).trim().slice(0,128);
async function access(ctx:OrgContext,leId:string,scopeId:string,permission:string) {
 const [units,scope]=await Promise.all([unitsOf(ctx.orgId),scopeOf(ctx)]);
 needEntity(units,scope,leId);
 const node=units.get(scopeId);
 if (!node || node.status==='inactive' || leOf(units,scopeId)?.id!==leId) throw new HttpError(404,'Budget scope not found in this legal entity.');
 if (!permAt(ctx,permission,scopeId,units,scope)) throw new HttpError(403,permission+' is required for this scope.');
 return {units,node};
}
function parse(raw:unknown,status=400):BudgetPolicyInput {
 try { return validateBudgetPolicy(raw); } catch (e) { throw new HttpError(status,(e as Error).message); }
}
async function head(org:string,input:BudgetPolicyInput) { return getDoc(headPath(org,input.legalEntityId,input.scopeId)); }
function checkHead(input:BudgetPolicyInput,prior:Awaited<ReturnType<typeof getDoc>>) {
 if ((Number(prior?.data.version)||0)!==input.expectedVersion) throw new HttpError(409,'Policy changed since proposal; reload and resubmit.');
 if (prior && !prior.updateTime) throw new HttpError(409,'Policy version cannot be updated safely; reload and contact Finance.');
 if (input.effectiveFrom<today()) throw new HttpError(409,'An effective date cannot be in the past.');
 if (prior && input.effectiveFrom<=str(prior.data.effectiveFrom)) throw new HttpError(409,'A new policy must start after the latest approved effective date for this scope.');
}
registerHandler('corp.budget.policy',{
 label:'Budget preparation policy',approvePerm:'FIN.setup.approve',valued:false,
 apply:async(ctx,req,id)=>{
  const input=parse(req.payload,409);
  if (clean(req.leId)!==input.legalEntityId) throw new HttpError(409,'Request and policy legal entity differ.');
  await access(ctx,input.legalEntityId,input.scopeId,'FIN.setup.approve');
  return withLock(ctx.orgId,'budget_policy_'+hashKey(input.legalEntityId+'|'+input.scopeId),async()=>{
   const prior=await head(ctx.orgId,input); checkHead(input,prior);
   const policy:ApprovedBudgetPolicy={...input,version:input.expectedVersion+1,approvalRef:id,approvedBy:ctx.uid,approvedAt:str(req._decisionAt)||nowIso(),...(req._testOverride===true?{testOverride:true}:{})};
   await commit([
    {path:headPath(ctx.orgId,input.legalEntityId,input.scopeId),fields:policy as unknown as Obj,...(prior?{updateTime:prior.updateTime}:{exists:false})},
    {path:versionPath(ctx.orgId,input.legalEntityId,input.scopeId,policy.version),fields:policy as unknown as Obj,exists:false},
   ]);
   return {scopeId:input.scopeId,version:policy.version,approvalRef:id,note:'Preparation policy saved; spending control was not activated.'};
  });
 }
});
export const budgetPolicyRoutes={
 'POST /api/org/finance/budget-policy/scopes':[orgRoute('org.finance.budget-policy.scopes','FIN.view',async ctx=>{
  const leId=clean(ctx.body.legalEntityId),{units}=await access(ctx,leId,leId,'FIN.view');
  const scope=await scopeOf(ctx);
  return {scopes:[...units.values()].filter((u:Unit)=>u.status!=='inactive' && leOf(units,u.id)?.id===leId && permAt(ctx,'FIN.view',u.id,units,scope)).map(u=>({id:u.id,name:u.name,code:u.code,level:u.level}))};
 })],
 'POST /api/org/finance/budget-policy/get':[orgRoute('org.finance.budget-policy.get','FIN.view',async ctx=>{
  const leId=clean(ctx.body.legalEntityId),scopeId=clean(ctx.body.scopeId),on=clean(ctx.body.on)||today();
  const {units}=await access(ctx,leId,scopeId,'FIN.view');
  const chain=chainOf(units,scopeId).map(u=>u.id),leIndex=chain.indexOf(leId);
  if (leIndex<0) throw new HttpError(404,'Legal entity is not an ancestor of scope.');
  const path=chain.slice(0,leIndex+1),versions=await listDocs(`${root(ctx.orgId)}/budget_policy_versions`);
  const candidates=versions.map(d=>d.data as unknown as ApprovedBudgetPolicy).filter(p=>p.legalEntityId===leId && path.includes(p.scopeId));
  // Finance applies handlers before final request status is persisted. Do not use
  // a policy whose independent approval record is still pending or was not saved.
  const proofs=await Promise.all(candidates.map(async p=>{
   if (!/^FCR\d{8}$/.test(p.approvalRef)) return false;
   const request=await getDoc(`${root(ctx.orgId)}/fin_requests/${p.approvalRef}`);
   return !!request && hasBudgetPolicyApproval(p,request.data,testModeEnvironmentAllowed());
  }));
  const policies=candidates.filter((_,i)=>proofs[i]);
  let effective:ApprovedBudgetPolicy|null;
  try{effective=resolveBudgetPolicy(path,policies,on);}catch(e){throw new HttpError(400,(e as Error).message);}
  const ownHead=await getDoc(headPath(ctx.orgId,leId,scopeId));
  const [financial,years]=await Promise.all([entityOf(ctx.orgId,leId),yearsOf(ctx.orgId,leId)]);
  const headProven=!!ownHead && policies.some(p=>p.scopeId===scopeId && p.version===Number(ownHead.data.version));
  return {effective,ownHead:headProven?ownHead?.data:null,ownVersion:Number(ownHead?.data.version)||0,on,
   readiness:{policy:!!effective,functionalCurrency:financial.functionalCurrency||null,fiscalYears:years.map(y=>({fy:y.fy,label:y.label,status:y.status,periods:y.periods.length})),
    transactionControl:'not_verified',actualsReconciliation:'not_verified'},
   note:ownHead&&!headProven?'Latest policy approval is incomplete or unverified; contact Finance.':'Policy supports preparation choices only; it does not activate budget control or validate all readiness dependencies.'};
 })],
 'POST /api/org/finance/budget-policy/propose':[orgRoute('org.finance.budget-policy.propose','FIN.setup.manage',async ctx=>{
  const input=parse(ctx.body);
  await access(ctx,input.legalEntityId,input.scopeId,'FIN.setup.manage');
  checkHead(input,await head(ctx.orgId,input));
  return createRequest(ctx,{leId:input.legalEntityId,type:'corp.budget.policy',scopeKey:'corp.budget.policy.'+hashKey(input.legalEntityId+'|'+input.scopeId),
   title:'Budget preparation policy',summary:'Scope '+input.scopeId+' · effective '+input.effectiveFrom+' · default '+input.defaultMethod,
   payload:input as unknown as Obj,reason:reasonOf(ctx.body,10)});
 })],
};
