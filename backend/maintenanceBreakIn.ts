/**
 * Executed break-in jobs and PM findings booked from PM task feedback.
 *
 * Executed break-in (work already done on the spot): booked immediately as a sub-order of the PM order
 * (WO..._n, Break-in Maintenance) with the failure classification, the people and minutes, and the extra resources:
 *   - no spares: the sub-order is completed and reconciled; it waits for safety sign-off;
 *   - spares used: they are reserved against the sub-order and a stores issue voucher is raised for the person who
 *     used them. Stores issues it (maker-checker), the executor confirms actual usage, stores reconciles;
 *   - the actual spares cost is submitted for Chart of Authority approval (the booker and the people who did the
 *     work cannot approve it); safety sign-off and technical closure follow the maintenance governance policy.
 * PM finding (issue observed on a check): a work request is raised at once; its confirmation creates a sub-order.
 * Both are idempotent per PM task, so a retried submission never books twice. Every step is audited.
 */
import {createHash} from 'node:crypto';
import {getDoc,listDocs,nowIso,str,HttpError,type Doc,type Obj} from './core';
import type {OrgContext} from './guards';
import {audit} from './audit';
import {commit,materialIn,physicalOf,stockValOf} from './finCore';
import {nextSubOrderCode,subOrderBase} from './maintenanceSubOrders';
import {reserveTaskSpare,verifyMaintenanceStockLedger} from './maintenanceInventory';
import {raiseIssueVouchers} from './storesIssueVouchers';
import {submitBreakInCost} from './maintenancePlanning';
import {groupFields} from './maintenanceResponsibility';
import {newExpectedDates} from './maintenanceExpectedDates';
import {BREAK_IN_TYPE} from './moduleDefaults';
import {validateClosureFeedback} from './maintenanceClosureFeedback';
import {stateOf,WO_STATES} from './maintenanceWorkflowState';
import {object,rows,texts} from './maintenanceDomain';
import type {BreakInInput} from './maintenancePmFeedback';

type Choice={code:string;label:string;group?:string};
export type BreakInDeps={choice:(list:'failureModes'|'rootCauses'|'solutionTypes',code:unknown,label:string)=>Promise<Choice>};

const root=(ctx:OrgContext)=>'organizations/'+ctx.orgId;
/** maintenance.ts imports the operations engine, which imports this module: load it at call time only. */
type MaintenanceApi={createWorkRequestRecord(ctx:OrgContext,b:Record<string,unknown>,opts?:{permission?:string;origin?:Obj;parentWoCode?:string}):Promise<{code:string}>;activeMaintenanceSnapshot(ctx:OrgContext):Promise<Obj>};
const MAINTENANCE_MODULE:string='./maintenance';
const maintenanceApi=()=>import(MAINTENANCE_MODULE) as Promise<MaintenanceApi>;
const personName=(u:Doc|null)=>[str(u?.data.firstName),str(u?.data.lastName)].filter(Boolean).join(' ')||str(u?.data.email)||'';
const me=(ctx:OrgContext)=>[str(ctx.me.data.firstName),str(ctx.me.data.lastName)].filter(Boolean).join(' ')||ctx.actor.email;
async function rec(ctx:OrgContext,action:string,id:string,details:string){
 await audit([{category:'maintenance',action,actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:id},details:details.slice(0,900)}]);
}

/** The break-in sub-order already booked under this booking key, if any (retry safety). */
export async function bookedBreakIn(ctx:OrgContext,parent:Doc,taskId:string,key='pm:'+taskId){
 return (await listDocs(root(ctx)+'/work_orders')).find(x=>x.data.parentWoCode===parent.id&&(str(x.data.bookingKey)===key||!str(x.data.bookingKey)&&key==='pm:'+taskId&&x.data.origin==='pm_break_in'&&str(x.data.sourceTaskId)===taskId))||null;
}
export type BreakInBooking={key:string;origin:'pm_break_in'|'executed_break_in';source:string};
/** The work request already raised for an issue observed on this PM task, if any (retry safety). */
export async function raisedFinding(ctx:OrgContext,parent:Doc,taskId:string){
 return (await listDocs(root(ctx)+'/work_requests')).find(x=>object(x.data.origin).woCode===parent.id&&str(object(x.data.origin).taskId)===taskId&&!['cancelled','declined'].includes(str(x.data.status)))||null;
}

/** Issue observed on a check: raise the work request now (its confirmation creates a sub-order of the PM order). */
export async function raisePmFinding(ctx:OrgContext,parent:Doc,task:Obj,occurrence:Obj|undefined,issue:Obj):Promise<string>{
 const taskId=str(task.id),existing=await raisedFinding(ctx,parent,taskId);
 if(existing)return existing.id;
 const {createWorkRequestRecord}=await maintenanceApi();
 const origin={kind:'pm_check',woCode:parent.id,taskId,taskTitle:str(task.title)||str(task.description),scheduleId:str(occurrence?.scheduleId),occurrenceId:str(occurrence?.id),at:nowIso(),by:ctx.uid};
 const out=await createWorkRequestRecord(ctx,{...issue,assemblyId:str(parent.data.assemblyId),equipmentId:str(parent.data.unitId),assetTag:str(parent.data.assetTag)},{permission:'MNT.WO.execute',origin,parentWoCode:parent.id});
 return out.code;
}

/** Book a break-in job executed on the spot as a sub-order of the PM order. */
export async function bookExecutedBreakIn(ctx:OrgContext,parent:Doc,task:Obj,input:BreakInInput,timing:{start:string;end:string},deps:BreakInDeps,booking:BreakInBooking={key:'pm:'+str(task.id),origin:'pm_break_in',source:'task feedback'}){
 const taskId=str(task.id),existing=await bookedBreakIn(ctx,parent,taskId,booking.key);
 if(existing)return {code:existing.id,reused:true,vouchers:[] as string[]};
 // Classification of the break-in job (validated against the active lists).
 const failure=await deps.choice('failureModes',input.failureModeCode,'failure mode');
 const cause=await deps.choice('rootCauses',input.causeCode,'failure cause');
 const solutions=await Promise.all(input.solutionCodes.map(c=>deps.choice('solutionTypes',c,'solution type')));
 // People: active employees of this organization.
 const labour:Obj[]=[];
 for(const l of input.labour){
  const u=await getDoc('users/'+l.uid);
  if(!u||str(u.data.orgId)!==ctx.orgId||['disabled','inactive','suspended','deleted'].includes(str(u.data.status)))throw new HttpError(400,'Choose active employees of your organization for the break-in labour.');
  labour.push({uid:l.uid,name:personName(u),minutes:l.minutes});
 }
 // Spares: approved material in that warehouse, reconciled ledger and enough stock to issue what was used.
 const spareLines:Obj[]=[];
 for(const [i,s] of input.spares.entries()){
  const m=await materialIn(ctx.orgId,s.materialId,s.warehouseId);
  if(!m||!['approved','active'].includes(str(m.data.status)))throw new HttpError(409,'Spare '+(i+1)+': choose an approved material held in that warehouse.');
  await verifyMaintenanceStockLedger(ctx.orgId,s.warehouseId,s.materialId);
  const {available}=await physicalOf(ctx.orgId,s.warehouseId,s.materialId);
  if(s.qty>available+1e-9)throw new HttpError(409,str(m.data.materialNumber)+': only '+available+' is available in the warehouse. Stores must correct the stock record before this usage can be booked.');
  const v=await stockValOf(ctx.orgId,s.warehouseId,s.materialId),unitCost=v.updateTime&&v.avg>0?v.avg:null;
  spareLines.push({id:'bis'+(i+1),source:'warehouse',materialId:s.materialId,warehouseId:s.warehouseId,materialNumber:str(m.data.materialNumber),description:str(m.data.shortText)||str(m.data.name)||str(m.data.materialNumber),uom:str(m.data.baseUom)||str(m.data.uom)||'EA',qty:s.qty,unitCost,value:unitCost===null?null:Math.round(unitCost*s.qty*100)/100,usedOnBreakIn:true});
 }
 const now=nowIso(),{code,rootCode,sequence}=await nextSubOrderCode(ctx.orgId,parent),d=parent.data,path=texts(d.path);
 const tid='breakin'+createHash('sha256').update(code+'|'+taskId).digest('hex').slice(0,8);
 const elapsed=Math.max(...input.labour.map(l=>l.minutes)),end=Number.isFinite(Date.parse(timing.end))&&Date.parse(timing.end)<=Date.now()?timing.end:now;
 const start=new Date(Date.parse(end)-elapsed*60000).toISOString(),date=end.slice(0,10),hasSpares=spareLines.length>0;
 const breakTask:Obj={id:tid,code:'BREAKIN',title:input.title,description:input.workDone,assemblyId:str(d.assemblyId),equipmentId:str(d.unitId),maintenanceTypeCode:BREAK_IN_TYPE.code,maintenanceTypeLabel:BREAK_IN_TYPE.label,hours:Math.round(elapsed/60*100)/100,persons:labour.length,spares:spareLines,services:[],risk:[],toolsNote:input.toolsNote,serviceNote:input.serviceNote,executedBreakIn:true};
 const feedback:Obj={workPerformed:input.workDone,failureModeCode:failure.code,failureModeLabel:failure.label,failureModeGroup:str(failure.group),causeCode:cause.code,causeLabel:cause.label,causeGroup:str(cause.group),solutions:solutions as unknown as Obj[],maintenanceTypeCode:BREAK_IN_TYPE.code,maintenanceTypeLabel:BREAK_IN_TYPE.label,actualMinutes:elapsed,actualHours:elapsed/60,personMinutes:input.labour.reduce((n,l)=>n+l.minutes,0),labour,dateClosed:date,closedBy:ctx.uid,closedByName:me(ctx),toolsNote:input.toolsNote,serviceNote:input.serviceNote,externalServiceDeclared:!!input.serviceNote,qualityOutcome:'not_assessed',services:[],source:'pm_break_in'};
 const execution:Obj={taskId:tid,status:hasSpares?'awaiting_issue':'completed',performers:labour.map(l=>str(l.uid)),startedAt:start,startedBy:ctx.uid,physicalFinishedAt:end,feedback,feedbackRecordedBy:ctx.uid,feedbackRecordedAt:now,...(hasSpares?{reconciled:false}:{completedAt:now,completedBy:ctx.uid,reconciled:true,reconciliationMode:'no_resources_confirmed',reconciledAt:now,reconciledBy:ctx.uid,consumption:[],bomUpdated:false})};
 const draft:Obj={...subOrderBase(d),executionMode:'executed_break_in',breakIn:true,maintenanceTypeCode:BREAK_IN_TYPE.code,status:hasSpares?'in_progress':'completed',assessmentTasks:[breakTask],taskExecution:{[tid]:execution}};
 const closureFeedback={...validateClosureFeedback(draft,{reason:'Break-in job executed on the spot during '+parent.id+' and booked from '+booking.source+'.',actualStartAt:start,actualEndAt:end},null,true,now),at:now,by:ctx.uid,byName:me(ctx),policyVersion:0,source:'pm_break_in'};
 const {activeMaintenanceSnapshot}=await maintenanceApi();
 const state=stateOf({...draft,closureFeedback,costApproval:{}},{});
 const child:Obj={...draft,...groupFields(ctx.workGroupPolicy,path),...await activeMaintenanceSnapshot(ctx),code,title:input.title,description:input.workDone,path,wrCode:'',parentWoCode:parent.id,rootWoCode:rootCode,subOrderSequence:sequence,origin:booking.origin,bookingKey:booking.key,sourceTaskId:taskId,sourceTaskTitle:str(task.title)||str(task.description),
  maintenanceTypeLabel:BREAK_IN_TYPE.label,failureModeCode:failure.code,failureModeLabel:failure.label,causeCode:cause.code,causeLabel:cause.label,solutions:solutions as unknown as Obj[],initialApprovalFacts:{maintenanceType:BREAK_IN_TYPE.code,priority:str(d.priorityCode),criticality:str(d.criticalityCode)},
  ...newExpectedDates(date,date),scheduledStart:date,scheduledEnd:date,initialScheduledStart:date,initialScheduledEnd:date,startDateMoves:0,assessmentTasksVersion:1,tasks:[{id:tid,description:input.title}],taskPlanning:{},spares:[],services:[],sparesUsed:[],
  timeLogs:labour.map(l=>({id:'BREAKIN_'+str(l.uid),uid:str(l.uid),name:str(l.name),date,hours:Number(l.minutes)/60,minutes:Number(l.minutes),note:'Break-in job executed during '+parent.id})),
  startedAt:start,...(hasSpares?{}:{completedAt:now,completedBy:ctx.uid,completedByName:me(ctx)}),closureFeedback,closureFeedbackRequired:true,
  breakInBooking:{bookedBy:ctx.uid,bookedByName:me(ctx),bookedAt:now,parentWoCode:parent.id,parentTaskId:taskId,labour,spares:spareLines,toolsNote:input.toolsNote,serviceNote:input.serviceNote},
  costApproval:{status:hasSpares?'not_submitted':'not_required',amount:0},
  createdBy:ctx.uid,createdByName:me(ctx),createdAt:now,updatedAt:now,
  history:[{at:now,uid:ctx.uid,name:me(ctx),action:'Executed break-in job booked from '+parent.id+' '+booking.source,note:input.workDone.slice(0,500)}],
  workflowCode:state.code,workflowLabel:state.label,workflowSince:now,workflowTransitions:[{from:'',to:state.code,label:state.label,at:now,by:ctx.uid,byName:me(ctx),source:'pm_break_in'}]};
 if(!WO_STATES.some(s=>s[0]===state.code))throw new HttpError(500,'Break-in workflow state is invalid.');
 await commit([{path:root(ctx)+'/work_orders/'+code,fields:child,exists:false}]);
 await rec(ctx,'mnt.wo.break_in_executed_booked',code,'Parent '+parent.id+' task '+taskId+' · '+labour.length+' people · '+spareLines.length+' spare line(s) · '+input.title);
 let vouchers:string[]=[];
 if(hasSpares){
  // Reserve what was used, then hand the issue to stores (the person who used the spares collects them).
  for(const spare of spareLines){
   const fresh=(await getDoc(root(ctx)+'/work_orders/'+code))!;
   const reserved=await reserveTaskSpare(ctx,fresh,breakTask,spare,{materialId:spare.materialId,warehouseId:spare.warehouseId});
   if(Number(reserved.reserved)+1e-9<Number(spare.qty))throw new HttpError(409,str(spare.materialNumber)+': the stock changed and only '+reserved.reserved+' could be reserved. Stores must correct the stock; the sub-order '+code+' is booked and awaits the remaining issue.');
  }
  const fresh=(await getDoc(root(ctx)+'/work_orders/'+code))!;
  vouchers=(await raiseIssueVouchers(ctx,fresh,{confirm:true,systemConfirm:true,requiredDate:nowIso().slice(0,10),receivedBy:ctx.uid,note:'Break-in job already executed during '+parent.id+'. Issue the spares used to '+code+'.'})).ids;
  // Chart of Authority: the actual spares cost is approved independently before closure.
  const lines=spareLines.map(l=>({materialNumber:l.materialNumber,description:l.description,qty:l.qty,uom:l.uom,unitCost:l.unitCost,value:l.value}));
  const amount=spareLines.reduce((n,l)=>n+(Number(l.value)||0),0);
  let costApproval:Obj={status:'not_required',amount:0,lines};
  if(amount>0){
   try{costApproval={...await submitBreakInCost(ctx,fresh,{amount,lines},'Actual spares used on a break-in job executed during '+parent.id+'.')};}
   catch(e){if(!(e instanceof HttpError))throw e;costApproval={status:'not_submitted',amount:Math.round(amount*100)/100,lines,error:e.message.slice(0,300)};}
  }
  const latest=(await getDoc(root(ctx)+'/work_orders/'+code))!;
  await commit([{path:root(ctx)+'/work_orders/'+code,fields:{costApproval,updatedAt:nowIso()},mask:['costApproval','updatedAt'],updateTime:latest.updateTime}]);
  await rec(ctx,'mnt.wo.break_in_cost_'+str(costApproval.status),code,(str(costApproval.requestId)||'')+' '+String(costApproval.amount)+(costApproval.error?' · '+str(costApproval.error):''));
 }
 return {code,reused:false,vouchers};
}

/** Spare lines still to be issued by stores on an executed break-in (open voucher quantity and unissued reservations). */
export async function breakInIssueState(ctx:OrgContext,wo:Doc){
 const [reservations,vouchers,issues]=await Promise.all([listDocs(root(ctx)+'/inventory_reservations'),listDocs(root(ctx)+'/stores_issue_vouchers'),listDocs(root(ctx)+'/goods_issues')]);
 const reserved=reservations.filter(r=>r.data.workOrderId===wo.id&&Number(r.data.qty)>1e-9).length;
 const open=vouchers.filter(v=>v.data.workOrderId===wo.id&&['open','partial'].includes(str(v.data.status))).map(v=>v.id);
 const issued=issues.filter(i=>i.data.workOrderId===wo.id).map(i=>i.id);
 return {complete:!reserved&&!open.length&&issued.length>0,openVouchers:open,issued,reservedLines:reserved};
}

/** Lines of the cost approval summary for the read model. */
export function breakInCostView(d:Obj){
 const ca=object(d.costApproval);
 return {status:str(ca.status),amount:Number(ca.amount)||0,currency:str(ca.currency),requestId:str(ca.requestId),error:str(ca.error),approvedByName:str(ca.approvedByName),approvedAt:str(ca.approvedAt),lines:rows(ca.lines)};
}
