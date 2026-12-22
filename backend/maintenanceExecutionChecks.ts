import {getDoc,listDocs,HttpError,str,nowIso,type Doc,type Obj} from './core';
import type {OrgContext} from './guards';
import {commit} from './finCore';
import {assignmentCovers} from './maintenanceWorkGroupPolicy';
import {object,rows,texts} from './maintenanceDomain';
import {configuredOrderApprovalStage} from './maintenanceGovernancePolicy';
import {bypass} from './testModeCore';
import {riskMitigations} from '../src/shared/workOrderRisk';

const base=(ctx:OrgContext)=>'organizations/'+ctx.orgId;
const path=(ctx:OrgContext)=>base(ctx)+'/maintenance_execution_settings/default';
const active=(d:Doc|null|undefined)=>!!d&&!['inactive','disabled','archived','deleted'].includes(str(d.data.status));
async function policy(ctx:OrgContext){
 const prior=await getDoc(path(ctx)),d=prior?.data||{};
 return {prior,version:Number(d.version)||0,approvalEnabled:d.approvalEnabled!==false,planRole:str(d.planRole),mitigationRole:str(d.mitigationRole)};
}
export async function executionSettings(ctx:OrgContext){
 const {prior,...current}=await policy(ctx);
 const roles=(await listDocs(base(ctx)+'/positions')).filter(active).map(p=>({code:p.id,title:str(p.data.title)||str(p.data.name)||p.id})).sort((a,b)=>a.title.localeCompare(b.title));
 const b=ctx.body;
 if(b.save!==true)return {...current,roles};
 if(b.expectedVersion!==current.version)throw new HttpError(409,'Approval settings changed. Reload before saving.');
 const reason=str(b.reason).trim().slice(0,500);
 if(reason.length<10||typeof b.approvalEnabled!=='boolean')throw new HttpError(400,'Select an approval policy and enter a reason of at least 10 characters.');
 for(const role of [b.planRole,b.mitigationRole])if(role!==''&&!roles.some(p=>p.code===role))
    throw new HttpError(400,'Select an active security position or explicitly leave it unassigned.');
 const fields={version:current.version+1,reason,updatedBy:ctx.uid,updatedAt:nowIso(),approvalEnabled:b.approvalEnabled,planRole:str(b.planRole),mitigationRole:str(b.mitigationRole)};
 await commit([{path:path(ctx),fields,...(prior?{updateTime:prior.updateTime}:{exists:false})}]);
 return {...fields,roles};
}
export async function executionAccess(ctx:OrgContext,wo:Doc){
 const {prior,...settings}=await policy(ctx);
 const test=ctx.role==='org_super_admin'&&ctx.testMode===true;
 async function access(code:string){
  const position=code?await getDoc(base(ctx)+'/positions/'+code):null;
  const allowed=!code||active(position)&&assignmentCovers(ctx.me,code,texts(wo.data.path),nowIso().slice(0,10));
  return {code,title:code?(active(position)?str(position?.data.title)||code:'Inactive role · update approval settings'):'Anyone with access to this order',allowed:allowed||test,override:test&&!allowed};
 }
 const [plan,mitigation]=await Promise.all([access(settings.planRole),access(settings.mitigationRole)]);
 // An existing before-execution workflow already provides approval unless the site opts into an additional task decision.
 return {plan,mitigation,version:settings.version,required:settings.approvalEnabled&&(!!prior||configuredOrderApprovalStage(wo.data)!=='before_execution'),test};
}
export type ExecutionAccess=Awaited<ReturnType<typeof executionAccess>>;
export function taskChecks(wo:Doc,task:Obj,w:Doc,access:ExecutionAccess,labels:Obj,hash:(v:unknown)=>string,uid:string){
 const d=wo.data,tid=str(task.id),items=riskMitigations(rows(task.risk),labels);
 const signature=hash({wo:wo.id,task:tid,assessment:Number(d.assessmentTasksVersion)||0,risk:task.risk||[],items,
    window:w.id,revision:Number(w.data.revision)||0,scope:w.data.fingerprint||object(w.data.engineering).fingerprint||'',
    start:w.data.start||'',end:w.data.end||'',readiness:object(d.readiness).at||'',posting:object(d.postingPlan).verifiedAt||'',
    allocation:object(object(d.taskPlanning)[tid]).allocation||{},stage:object(d.stageApproval).fingerprint||'',
    policy:access.version,required:access.required});
 const stored=object(object(d.preStartChecks)[tid]),current=stored.signature===signature?stored:{};
 const approval=object(current.approval),mitigations=object(current.mitigations);
 const valid=(record:Obj)=>!!record.at&&!!record.by&&(!record.testOverride||access.test);
 const approved=!access.required||valid(approval),verified=!items.length||valid(mitigations)&&items.every(i=>texts(mitigations.checked).includes(i.id));
 const missing=items.some(i=>i.missing);
 const allocated=texts(object(object(object(d.taskPlanning)[tid]).allocation).personnel).includes(uid)||access.test;
 const reason=missing?'Complete the missing mitigation descriptions in the Safety assessment.':!approved?'Task plan approval is required.':!verified?'Verify every mitigation before starting.':'';
 return {signature,windowId:w.id,items,requiresApproval:access.required,approved,verified,
    approvedBy:approved?str(approval.name):'',verifiedBy:verified?str(mitigations.name):'',
    planRole:access.plan.title,mitigationRole:access.mitigation.title,
    canApprove:!missing&&!approved&&access.plan.allowed,canVerify:!missing&&approved&&!verified&&access.mitigation.allowed,
    ready:!reason,canStart:!reason&&allocated,reason:reason||(!allocated?'Only allocated personnel can start this task.':'')};
}
export function recordCheck(ctx:OrgContext,wo:Doc,tid:string,gate:ReturnType<typeof taskChecks>,access:ExecutionAccess,name:string){
 const b=ctx.body,plan=b.action==='approve_task_plan',role=plan?access.plan:access.mitigation;
 if(!role.allowed)throw new HttpError(403,'The assigned approval role is required for this work order.');
 if(b.signature!==gate.signature)throw new HttpError(409,'The plan, risk assessment or approval settings changed. Reload before signing.');
 if(!(plan?gate.canApprove:gate.canVerify))throw new HttpError(409,gate.reason||'This decision is already complete.');
 if(b.confirmed!==true)throw new HttpError(400,'Confirm the decision before saving.');
 const checked=texts(b.checked);
 if(!plan&&(!Array.isArray(b.checked)||b.checked.length!==gate.items.length||!gate.items.every(i=>checked.includes(i.id))))
     throw new HttpError(400,'Check every mitigation individually.');
 if(role.override)bypass(ctx,plan?'mnt.task.plan_approval':'mnt.task.mitigation_verification');
 const record={by:ctx.uid,name,at:nowIso(),role:role.code,testOverride:role.override};
 const all=object(wo.data.preStartChecks),previous=object(all[tid]);
 const decision={signature:gate.signature,windowId:gate.windowId,policyVersion:access.version,
    ...(plan?{approval:record}:{...(gate.requiresApproval?{approval:previous.approval}:{}),mitigations:{...record,checked,items:gate.items}})};
 return {...all,[tid]:decision};
}
