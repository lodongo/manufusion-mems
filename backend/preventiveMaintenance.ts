import {normalizeDisciplineRequirements,primaryDiscipline,legacyDisciplineIdentity,resolveLegacyDisciplineRequirements} from '../src/shared/disciplineRequirements';
import {reconcileLiveSkills,ASSET_PM_SCHEMA_VERSION,frequency as catalogueFrequency} from './assetPmMasterDefaults';
import {readSiteCatalogueActivity,validCatalogueActivityIdentity} from './siteCatalogueActivity';
import {catalogueIsolationBlock,pmSafetyRequirements} from './catalogueSafety';
import {taskDecisionPath} from './safTaskDecision';
import {readCandidateActivityIndex,readCandidateActivityDetail} from './assetCatalogue';
import {activeEngineeringRelease} from './assetEngineeringLibrary';
import {pmBundlePolicy} from './preventiveMaintenanceIssueCore';
import {pmAuthorize,pmRole,pmEditable,pmGovernanceRoute,assertCallingMode,pmPolicy} from './maintenancePmGovernance';
import {PM_VIEW_IDS,pmViewAccess,pmLandingView,pmRoleBadges,pmIsTechnicianOnly,type PmCapabilities} from '../src/shared/pmWorkspace';
import {bypass} from './testModeCore';
import {pmDashboard} from './maintenancePmDashboard';
import {validateTolerance} from './maintenancePmLifecycleCore';
import {signedUrl} from './structure';
import type {TriggerRule} from './maintenancePmAdvancedCore';
import {meterReading,type Meter} from './maintenancePmMeterCore';
import {commitChecked} from './core';
import {proposePmWeek,pmPlanningDashboard} from './maintenancePmPortfolio';
import {occurrenceOutcome,carryForwardEligible,complianceSummary,type Outcome} from './maintenancePmExecutionCore';
import {normalizeDutyLimits,NON_DUTY_CODES,rotaLeaveMap,applyApprovedRotaLeave} from '../src/shared/maintenanceRotaProjection';
import {validateShiftDefinitions,rotaAdjustments,repeatRota,normalizeRotaCycle,cycleWeek,weeklyRotaHours,shiftCodes,shiftBasedMemberIds} from './maintenancePmRotaCore';
import {capacityContext} from './maintenanceCapacity';
import {availability,overlap,covered,ruleAt} from './maintenanceCapacityCore';
import {midnight} from './maintenanceAnalyticsCalendar';
import {unwindowedPmBookings} from './maintenancePmPersonnelCore';
import {addDays} from './preventiveMaintenanceCore';
import {pmPersonnelPolicy,pmPersonnelPath,pmPersonnelTitleSetup} from './maintenancePmPersonnelPolicy';
import {validatePolicy} from './maintenancePmPersonnelCore';
import {activeWorkGroupPath,outsideExecutionAccess} from './maintenanceWorkGroupPolicy';
import {randomUUID,createHash} from 'node:crypto';
import {getDoc,listDocs,writeDoc,HttpError,nowIso,str,isObj,runQuery,fieldIn,type Obj} from './core';
import {orgRoute,type OrgContext} from './guards';
import {scopeOf,canAt,nodePath,canAnywhere} from './access';
import {audit} from './audit';
import {getMaintenanceCycle} from './maintenanceCycle';
import {adoptedGenericTasks,genericTaskForSite} from './maintenanceTaskCatalogue';
import {DEFAULT_MODULE_METADATA} from './moduleDefaults';
import {weeklyWindow,validateFrequency,civilDate} from './preventiveMaintenanceCore';
import {scopeKey,scopesFor,applies,effectiveSchedule,transition,type Schedule,type Policy,type Scope} from './preventiveMaintenanceLifecycle';
import {withLock} from './finCore';
import {pmGenerationContext,pmCandidate,pmCarryCandidate,stagePmWeek} from './preventiveMaintenanceGenerationService';
import {callPmWeek} from './preventiveMaintenanceCall';
import {normalizedShiftStarts} from './preventiveMaintenanceGeneration';
import {appendDefinitionHistory,fixedCalendarRevision} from './preventiveMaintenanceRevision';

const root=(ctx:OrgContext)=>'organizations/'+ctx.orgId;
const settings=(ctx:OrgContext)=>root(ctx)+'/maintenance_pm_settings/default';
const schedules=(ctx:OrgContext)=>root(ctx)+'/maintenance_pm_schedules';
const policyCol=(ctx:OrgContext)=>root(ctx)+'/maintenance_pm_scope_policies';
const policyId=(v:Scope)=>createHash('sha256').update(scopeKey(v)).digest('hex');
const asSchedule=(d:{id:string;data:Obj}):Schedule=>({id:d.id,nodeId:str(d.data.nodeId),path:Array.isArray(d.data.path)?d.data.path.map(str):[],discipline:str(d.data.discipline),activity:str(d.data.activity),createdAt:str(d.data.createdAt),anchor:str(d.data.anchor),frequencyUnit:str(d.data.frequencyUnit)});
const asPolicy=(d:{data:Obj})=>d.data as unknown as Policy;
function enabled(ctx:OrgContext){if(!isObj(ctx.org.data.modules)||ctx.org.data.modules.MNT!==true)throw new HttpError(403,'Maintenance is not enabled.');}
const admin=(ctx:OrgContext)=>{if(ctx.role!=='org_super_admin')throw new HttpError(403,'Organization super administrator required for this initial PM setup.');};
const idOk=(v:string)=>/^[A-Za-z0-9_.-]{1,128}$/.test(v)&&v!=='.'&&v!=='..';
async function references(key:string,includeCategories=false){const d=await getDoc('module_workspaces/MNT/metadata/'+key);const def=DEFAULT_MODULE_METADATA.MNT.find(x=>x.key===key);return (Array.isArray(d?.data.items)?d.data.items.filter(isObj):def?.items||[]).filter(x=>x.active!==false&&(includeCategories||x.selectable!==false)).map(x=>({code:str(x.code),label:str(x.label),category:str(x.category),color:/^#[0-9a-f]{6}$/i.test(str(x.color))?str(x.color):'',selectable:x.selectable!==false}));}
async function config(ctx:OrgContext){const [d,cycle]=await Promise.all([getDoc(settings(ctx)),getMaintenanceCycle(ctx)]);return {version:Number(d?.data.version)||0,firstDay:Number(d?.data.firstDay??cycle.startDay),maturityDays:Number(d?.data.maturityDays??2),calling:str(d?.data.calling)||'manual',consolidation:str(d?.data.consolidation)||'compatible',bundlePeriods:pmBundlePolicy(d?.data.bundlePeriods),deduplicate:d?.data.deduplicate===true,sharedExecutionPriority:str(d?.data.sharedExecutionPriority)||'stable',timeZone:cycle.timeZone,today:cycle.today};}
async function record(ctx:OrgContext,action:string,id:string,detail:string){await audit([{category:'maintenance',action:'mnt.pm.'+action,actor:ctx.actor,meta:ctx.meta,orgId:ctx.orgId,target:{label:id},details:detail}]);}
function check(fn:()=>void){try{fn();}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid schedule');}}
export const preventiveMaintenanceRoutes={
 'POST /api/org/mnt/pm/governance':[orgRoute('org.mnt.pm.governance','MNT.view',async ctx=>{enabled(ctx);return pmGovernanceRoute(ctx);})],
 'POST /api/org/mnt/pm/dashboard':[orgRoute('org.mnt.pm.dashboard','MNT.view',async ctx=>{enabled(ctx);return pmDashboard(ctx);})],
 /** Read-only: menu-level PM capabilities, separation-of-duty badges and the maintenance week. Never authorizes a mutation. */
 'POST /api/org/mnt/pm/workspace':[orgRoute('org.mnt.pm.workspace','MNT.view',async ctx=>{
 enabled(ctx);const admin=ctx.role==='org_super_admin',policy=await pmPolicy(ctx),can=(p:string)=>canAnywhere(ctx,p),setup=await config(ctx),modules=isObj(ctx.org.data.modules)?ctx.org.data.modules:{};
 const capabilities:PmCapabilities={dashboard:!policy.rules.dashboard.restricted||can('MNT.PM.dashboard'),scheduleEdit:await pmEditable(ctx,'schedule'),lifecycleEdit:await pmEditable(ctx,'lifecycle'),stage:admin,call:admin,withdraw:await pmEditable(ctx,'withdraw'),plan:can('MNT.WO.plan'),safety:can('MNT.WO.safety'),execute:can('MNT.WO.execute'),close:can('MNT.WO.close'),approve:admin||can('MNT.PM.approve'),governance:admin,rota:can('ADM.workflows'),safetyModule:modules.SAF===true&&can('SAF.view'),testMode:admin&&ctx.testMode===true};
 const current=weeklyWindow(setup.today,setup.firstDay,setup.maturityDays,'').start,next=addDays(current,7),nextMaturesOn=weeklyWindow(next,setup.firstDay,setup.maturityDays,'').maturesOn;
 return {capabilities,views:Object.fromEntries(PM_VIEW_IDS.map(v=>[v,pmViewAccess(capabilities,v)])),landing:pmLandingView(capabilities),technician:pmIsTechnicianOnly(capabilities),roles:pmRoleBadges(capabilities),cycle:{today:setup.today,timeZone:setup.timeZone,firstDay:setup.firstDay,maturityDays:setup.maturityDays,calling:setup.calling,current,currentEnd:addDays(current,6),next,nextEnd:addDays(next,6),nextMaturesOn}};
 })],
 'POST /api/org/mnt/pm/metrics':[orgRoute('org.mnt.pm.metrics','MNT.view',async ctx=>{
 enabled(ctx);const b=ctx.body,s=await scopeOf(ctx),col=root(ctx)+'/maintenance_pm_metrics',nodes=(await listDocs(root(ctx)+'/structure')).filter(n=>n.data.level==='work_center'&&n.data.status!=='inactive'),equipment=[];
 for(const n of nodes){const path=await nodePath(ctx.orgId,n.id);if(canAt(ctx,'MNT.view',path,s))equipment.push({id:n.id,label:str(n.data.code)+' · '+str(n.data.name)});}
 if(b.action==='save')return withLock(ctx.orgId,'maintenance_pm_lifecycle',async()=>{
 const equipmentId=str(b.equipmentId),code=str(b.code).toUpperCase(),kind=str(b.kind),unit=str(b.unit).trim(),reason=str(b.reason).trim();
 if(!idOk(equipmentId)||!equipment.some(n=>n.id===equipmentId)||!canAt(ctx,'MNT.WO.plan',await nodePath(ctx.orgId,equipmentId),s))throw new HttpError(403,'Maintenance planning permission required');
 if(!/^[A-Z0-9_-]{1,40}$/.test(code)||!['counter','condition'].includes(kind)||!unit||unit.length>30||reason.length<5||reason.length>500||b.value===''||b.value==null||!Number.isFinite(Number(b.value))||Math.abs(Number(b.value))>1e12)throw new HttpError(400,'Enter metric code, type, unit, reading and source');
 const id=createHash('sha256').update(JSON.stringify([equipmentId,code])).digest('hex'),old=await getDoc(col+'/'+id),version=Number(old?.data.version)||0;
 if(Number(b.version)!==version||old&&(old.data.kind!==kind||old.data.unit!==unit))throw new HttpError(409,'Metric changed or unit/type differs; reload');
 const at=nowIso(),value=Number(b.value);let total=value;
 if(kind!=='counter'&&b.reset===true)throw new HttpError(400,'Only cumulative counters can be reset');
 if(kind==='counter'){if(b.reset===true)await pmRole(ctx,'metric_reset',await nodePath(ctx.orgId,equipmentId),true);try{total=meterReading(old?{raw:Number(old.data.value),total:Number(old.data.total),readAt:str(old.data.readAt),version}:null,value,at,b.reset===true,reason).total;}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid counter');}}
 await pmAuthorize(ctx,b.reset===true?'metric_reset':'metric',await nodePath(ctx.orgId,equipmentId),b.reset===true);
 const data={equipmentId,code,kind,unit,value,total,readAt:at,version:version+1,reason,by:ctx.uid,reset:b.reset===true};
 if(!await commitChecked([{path:col+'/'+id,data,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:col+'/'+id+'/readings/'+String(version+1).padStart(10,'0'),data,precondition:{exists:false}}]))throw new HttpError(409,'Metric changed');
 await record(ctx,'metric.reading',id,reason);return {id,...data};
 });
 const metrics=(await listDocs(col)).filter(d=>equipment.some(e=>e.id===d.data.equipmentId)).map(d=>({id:d.id,...d.data}));
 return {equipment,metrics,canReset:await pmEditable(ctx,'metric_reset','MNT.WO.plan')};
 })],

 'POST /api/org/mnt/pm/meters':[orgRoute('org.mnt.pm.meters','MNT.view',async ctx=>{
 enabled(ctx);const b=ctx.body,s=await scopeOf(ctx),col=root(ctx)+'/maintenance_pm_meters',nodes=(await listDocs(root(ctx)+'/structure')).filter(n=>n.data.level==='work_center'&&n.data.status!=='inactive'),equipment=[];
 for(const n of nodes){const path=await nodePath(ctx.orgId,n.id);if(canAt(ctx,'MNT.view',path,s))equipment.push({id:n.id,label:str(n.data.code)+' · '+str(n.data.name)});}
 if(b.action==='read'){const id=str(b.equipmentId);if(!equipment.some(n=>n.id===id))throw new HttpError(403,'Choose permitted equipment');return {readings:(await listDocs(col+'/'+id+'/readings')).sort((a,b)=>str(b.data.readAt).localeCompare(str(a.data.readAt))).slice(0,50).map(d=>({id:d.id,...d.data}))};}
 if(b.action==='save')return withLock(ctx.orgId,'maintenance_pm_lifecycle',async()=>{
 const id=str(b.equipmentId),path=await nodePath(ctx.orgId,id);if(!idOk(id)||!equipment.some(n=>n.id===id)||!canAt(ctx,'MNT.WO.plan',path,s))throw new HttpError(403,'Maintenance planning permission required at equipment');
 const prev=await getDoc(col+'/'+id),version=Number(prev?.data.version)||0;if(Number(b.version)!==version)throw new HttpError(409,'Meter changed; reload.');
 if(b.reset===true)await pmRole(ctx,'meter_reset',path,true);const at=str(b.readAt),reason=str(b.reason).trim();if(Date.parse(at)>Date.now()+60000||Date.parse(at)<Date.now()-30*86400000||b.raw===''||b.raw===null||b.raw===undefined)throw new HttpError(400,'Reading must be recorded within the last 30 days, not in the future.');
 let m:Meter;try{m=meterReading(prev?{raw:Number(prev.data.raw),total:Number(prev.data.total),readAt:str(prev.data.readAt),version}:null,Number(b.raw),at,b.reset===true,reason);}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid reading');}
 await pmAuthorize(ctx,b.reset===true?'meter_reset':'meter',path,b.reset===true);
 const data={...m,equipmentId:id,path,source:reason,reset:b.reset===true,recordedBy:ctx.uid,recordedAt:nowIso()};
 if(!await commitChecked([{path:col+'/'+id,data,precondition:prev?{updateTime:prev.updateTime}:{exists:false}},{path:col+'/'+id+'/readings/'+String(m.version).padStart(10,'0'),data,precondition:{exists:false}}]))throw new HttpError(409,'Meter changed; reload.');
 await record(ctx,'meter.reading',id,reason);return data;
 });
 const meters=(await listDocs(col)).filter(d=>equipment.some(n=>n.id===d.id)).map(d=>({id:d.id,...d.data}));
 return {equipment,meters,canReset:await pmEditable(ctx,'meter_reset','MNT.WO.plan')};
 })],

 'POST /api/org/mnt/pm/portfolio':[orgRoute('org.mnt.pm.portfolio','MNT.view',async ctx=>{
 enabled(ctx);const cfg=await config(ctx),s=await scopeOf(ctx),b=ctx.body,week=str(b.week)||weeklyWindow(cfg.today,cfg.firstDay,cfg.maturityDays,'').start;
 check(()=>{civilDate(week);if(weeklyWindow(week,cfg.firstDay,cfg.maturityDays,'').start!==week||Math.abs(+civilDate(week)-+civilDate(cfg.today))>92*86400000)throw Error('Choose a configured maintenance week within 92 days');});
 const scheduleId=str(b.scheduleId);if(scheduleId&&!/^[a-f0-9]{32}$/.test(scheduleId))throw new HttpError(400,'Invalid PM schedule scope.');
 if(b.action==='propose'){const raw=isObj(b.namedAssignments)?b.namedAssignments:null;if(raw&&(!scheduleId||Object.keys(raw).length>2000||Object.entries(raw).some(([id,v])=>!/^WO\d{8}(?:_\d+)?_[A-Za-z0-9_-]{1,80}$/.test(id)||!Array.isArray(v)||v.length>50||v.some(x=>typeof x!=='string'||!x)||new Set(v).size!==v.length)))throw new HttpError(400,'Choose distinct named employees for each called task.');const named=raw?Object.fromEntries(Object.entries(raw).map(([id,v])=>[id,(v as string[]).map(str)])):null;return proposePmWeek(ctx,week,cfg.timeZone,str(b.sessionId),b.page===undefined?0:Number(b.page),scheduleId,Array.isArray(b.personnelPool)?[...new Set(b.personnelPool.map(str).filter(Boolean))].slice(0,100).sort():[],named);}
 if(b.action==='dashboard')return pmPlanningDashboard(ctx,week,cfg.timeZone,scheduleId);
 if(b.action==='save'||b.action==='withdraw')throw new HttpError(410,'Production scheduling is no longer part of PM planning.');
 return {week,timeZone:cfg.timeZone,equipment:[],intervals:[],editable:false};
 })],

 'POST /api/org/mnt/pm/compliance':[orgRoute('org.mnt.pm.compliance','MNT.view',async ctx=>{
 enabled(ctx);const s=await scopeOf(ctx),c=await pmGenerationContext(ctx.orgId),cfg=await config(ctx),week=weeklyWindow(cfg.today,cfg.firstDay,cfg.maturityDays,'');
 const from=str(ctx.body.from)||week.start,through=str(ctx.body.through)||week.end;
 check(()=>{civilDate(from);civilDate(through);if(from>through||+civilDate(through)-+civilDate(from)>92*86400000)throw Error('Choose a range of up to 93 days');});
 const object=(v:unknown)=>isObj(v)?v:{},array=(v:unknown)=>Array.isArray(v)?v.filter(isObj):[],texts=(v:unknown)=>Array.isArray(v)?v.map(str).filter(Boolean):[];
 const [batches,orders]=await Promise.all([listDocs(root(ctx)+'/maintenance_pm_batches'),listDocs(root(ctx)+'/work_orders')]);
 const orderMap=new Map(orders.map(d=>[d.id,d])),scheduleMap=new Map(c.schedules.map(d=>[d.id,d]));
 const result:(Obj&{outcome:Outcome;scheduledEnd:string})[]=[];
 for(const b of batches){
 const d=b.data;if(str(d.weekEnd)<from||str(d.weekStart)>through||!canAt(ctx,'MNT.view',texts(d.path),s))continue;
 const linked=texts(d.workOrderIds).map(id=>orderMap.get(id)).filter(x=>!!x);
 const schedule=scheduleMap.get(str(d.scheduleId)),active=schedule&&pmCandidate(c,schedule,c.next).blocker!=='Schedule or equipment hierarchy not active';
 for(const o of array(d.occurrences)){
 const start=str(o.scheduledStart),end=str(o.scheduledEnd);if(end<from||start>through)continue;
 const wo=linked.find(w=>array(w.data.pmOccurrences).some(x=>str(x.id)===str(o.id)));
 if(wo&&!canAt(ctx,'MNT.view',texts(wo.data.path),s))continue;
 const entry=wo?array(wo.data.pmOccurrences).find(x=>str(x.id)===str(o.id)):undefined,tid=str(entry?.taskId)||str(o.id).slice(0,48),e=object(object(wo?.data.taskExecution)[tid]),ex=object(object(wo?.data.pmTaskExceptions)[tid]);
 const outcome=occurrenceOutcome({called:d.status==='called',linked:!!wo,orderStatus:str(wo?.data.status),taskStatus:str(e.status),completedAt:str(object(e.pmTiming).actualEndAt)||str(e.completedAt),exceptionOpen:ex.status==='open',scheduledEnd:end,today:cfg.today,zone:str(d.timeZone)||cfg.timeZone});
 const eligible=!!active&&!!wo&&['closed','cancelled'].includes(str(wo.data.status))&&carryForwardEligible(outcome,str(d.frequencyUnit),Number(d.frequency),end,cfg.today);
 result.push({id:str(o.id),batchId:b.id,taskName:str(d.taskName),equipmentNumber:str(d.equipmentNumber),windowName:str(d.windowName),dueDate:str(o.dueDate),localTime:str(o.localTime),scheduledStart:start,scheduledEnd:end,outcome,code:wo?.id||'',taskId:tid,sharedExecution:entry?.sharedExecution===true,actualHours:entry?.sharedExecution===true?null:typeof object(e.feedback).actualHours==='number'?Number(object(e.feedback).actualHours):null,frequencyUnit:str(d.frequencyUnit),frequency:Number(d.frequency),exceptionStatus:str(ex.status),exceptionReason:str(ex.reason),requiredState:str(ex.requiredState),actualState:str(ex.actualState),reportedAt:str(ex.at),carryForwardEligible:eligible,proposedWeek:eligible?c.next:'',originalDueDate:str(o.originalDueDate)||str(o.dueDate),attempt:Number(o.attempt)||0});
 }
 }
 // Reconstruct only stable calendar rules whose currently applicable policy was already in place before the assessed week.
 // This is an estimate, not historical proof; keep it separate from the official staged-record denominator.
 const generated=new Set(batches.flatMap(b=>array(b.data.occurrences).map(o=>str(o.id)))),missing:Obj[]=[];
 const expectationDocs=await listDocs(root(ctx)+'/maintenance_pm_expectations'),verifiedMissing=new Set<string>();
 for(const e of expectationDocs){
  const d=e.data;if(str(d.weekEnd)<from||str(d.weekStart)>through||!canAt(ctx,'MNT.view',texts(d.path),s))continue;
  for(const o of array(d.occurrences)){
   const id=str(o.id),start=str(o.scheduledStart),end=str(o.scheduledEnd);
   if(!id||generated.has(id)||verifiedMissing.has(id)||end>=cfg.today||end<from||start>through)continue;
   verifiedMissing.add(id);
   result.push({id,batchId:e.id,taskName:str(d.taskName),equipmentNumber:str(d.equipmentNumber),windowName:str(d.windowName),dueDate:str(o.dueDate),localTime:str(o.localTime),scheduledStart:start,scheduledEnd:end,outcome:'not_generated',code:'',taskId:'',actualHours:null,frequencyUnit:str(d.frequencyUnit),frequency:Number(d.frequency),exceptionStatus:'',exceptionReason:'Matured expectation recorded '+str(d.observedAt)+'; no staged occurrence found',requiredState:str(d.machineState),actualState:'',carryForwardEligible:false,proposedWeek:'',originalDueDate:str(o.originalDueDate)||str(o.dueDate),attempt:0});
  }
 }

 let uncertain=0;const first=weeklyWindow(from,cfg.firstDay,cfg.maturityDays,'').start;
 for(let weekStart=first;weekStart<=through&&weekStart<=cfg.today;weekStart=addDays(weekStart,7)){
  for(const d of c.schedules){
   const schedule=asSchedule(d);if(!canAt(ctx,'MNT.view',schedule.path,s)||schedule.frequencyUnit==='operating_hour'||(str(d.data.anchorMode)||'calendar')!=='calendar'||(str(d.data.triggerMode)||'calendar')!=='calendar'||str(d.data.createdAt).slice(0,10)>weekStart)continue;
   const relevant=c.policies.filter(p=>applies(schedule,p));
   if(relevant.some(p=>str(p.updatedAt||p.activatedAt||p.resetAt).slice(0,10)>weekStart)){uncertain++;continue;}
   const candidate=pmCandidate({...c,today:weekStart},d,weekStart);
   if(candidate.blocker)continue;
   for(const o of candidate.occurrences){
    if(generated.has(o.id)||verifiedMissing.has(o.id)||o.scheduledEnd>=cfg.today||o.scheduledEnd<from||o.scheduledStart>through)continue;
    missing.push({id:o.id,taskName:candidate.taskName,equipmentNumber:candidate.equipmentNumber,windowName:candidate.windowName,dueDate:o.dueDate,scheduledEnd:o.scheduledEnd});
   }
  }
 }
 result.sort((a,b)=>str(a.dueDate).localeCompare(str(b.dueDate))||str(a.id).localeCompare(str(b.id)));
 return {from,through,today:cfg.today,firstDay:cfg.firstDay,timeZone:cfg.timeZone,summary:complianceSummary(result,cfg.today),rows:result,missingGeneration:missing.slice(0,500),missingGenerationCount:missing.length,verifiedMissingGenerationCount:verifiedMissing.size,uncertainScheduleWeeks:uncertain};
 })],

 'POST /api/org/mnt/pm/my-execution':[orgRoute('org.mnt.pm.my-execution','MNT.view',async ctx=>{
 enabled(ctx);
 const s=await scopeOf(ctx),cfg=await config(ctx),week=weeklyWindow(cfg.today,cfg.firstDay,cfg.maturityDays,'');
 const from=str(ctx.body.from)||week.start,through=str(ctx.body.through)||week.end;
 check(()=>{civilDate(from);civilDate(through);if(from>through||+civilDate(through)-+civilDate(from)>92*86400000)throw Error('Choose a range of up to 93 days');});
 const object=(v:unknown)=>isObj(v)?v:{},array=(v:unknown)=>Array.isArray(v)?v.filter(isObj):[],texts=(v:unknown)=>Array.isArray(v)?v.map(str).filter(Boolean):[];
 const orders=await listDocs(root(ctx)+'/work_orders'),result:Obj[]=[];
 for(const d of orders){
  const w=d.data;if(w.source!=='preventive_maintenance'||!canAt(ctx,'MNT.view',texts(w.path),s)&&!outsideExecutionAccess(ctx.workGroupPolicy,d))continue;
  for(const t of array(w.assessmentTasks)){
   const tid=str(t.id),allocation=object(object(object(w.taskPlanning)[tid]).allocation),e=object(object(w.taskExecution)[tid]);
   if(!texts(allocation.personnel).includes(ctx.uid)&&!texts(e.performers).includes(ctx.uid)&&!bypass(ctx,'mnt.pm.personal_queue.assignment'))continue;
   const o=array(w.pmOccurrences).find(x=>(str(x.taskId)||str(x.id))===tid);if(!o)continue;
   const due=str(o.dueDate),start=str(o.scheduledStart)||str(w.scheduledStart),end=str(o.scheduledEnd)||str(w.scheduledEnd);
   if(end<from||start>through)continue;
   const verification=object(allocation.pmVerification),windowId=str(e.windowId)||str(object(w.taskWindows)[tid])||str(w.windowId),status=str(e.status)||'not_started';
   result.push({code:d.id,taskId:tid,revision:str(w.updatedAt),equipmentCode:str(w.unitCode),assetTag:str(w.assetTag),observations:await Promise.all(array(object(w.pmObservations)[tid]).slice(-10).map(async o=>({...o,photoUrl:str(o.photoPath).startsWith(root(ctx)+'/mnt/pm_observations/'+d.id+'/')?await signedUrl(str(o.photoPath)).catch(()=>''):''}))),title:str(t.title)||str(t.description),equipmentName:str(w.unitName),assemblyName:str(w.assemblyName),windowName:str(w.pmWindowName),dueDate:due,dueAt:str(o.dueAt),localTime:str(o.localTime),scheduledStart:start,scheduledEnd:end,estimatedHours:Number(t.hours)||0,machineState:str(o.requiredMachineState),endState:str(o.endState),status,orderStatus:str(w.status),workflowLabel:str(w.workflowLabel),windowAssigned:!!windowId,proposedStart:str(verification.start),startedAt:str(e.startedAt),completedAt:str(object(e.pmTiming).actualEndAt)||str(e.physicalFinishedAt)||str(e.completedAt),actualHours:typeof object(e.pmTiming).actualMinutes==='number'?Number(object(e.pmTiming).actualMinutes)/60:typeof object(e.feedback).actualHours==='number'?Number(object(e.feedback).actualHours):null,blockReason:str(e.blockReason),exceptionStatus:str(object(object(w.pmTaskExceptions)[tid]).status),exceptionReason:str(object(object(w.pmTaskExceptions)[tid]).reason)});
  }
 }
 result.sort((a,b)=>str(a.dueDate).localeCompare(str(b.dueDate))||str(a.dueAt).localeCompare(str(b.dueAt))||str(a.code).localeCompare(str(b.code)));
 return {rows:result,from,through,today:cfg.today,firstDay:cfg.firstDay,timeZone:cfg.timeZone,testMode:ctx.testMode===true,draftScope:createHash('sha256').update(JSON.stringify([ctx.orgId,ctx.uid])).digest('hex')};
 })],

 'POST /api/org/mnt/pm/personnel-policy':[orgRoute('org.mnt.pm.personnel-policy','MNT.view',async ctx=>{
 enabled(ctx);admin(ctx);
 const {policy:p,roles,legacy}=await pmPersonnelTitleSetup(ctx.orgId);
 const disciplines=await references('disciplines');
 if(ctx.body.action!=='save')return {policy:p,roles,disciplines,legacy};
 return withLock(ctx.orgId,'maintenance_operations',async()=>{
 const path=pmPersonnelPath(ctx.orgId),prior=await getDoc(path),version=Number(prior?.data.version)||0;if(Number(ctx.body.version)!==version)throw new HttpError(409,'Personnel policy changed. Reload.');
 const reason=str(ctx.body.reason).trim();if(reason.length<10||reason.length>500)throw new HttpError(400,'Give a reason (10–500 characters)');
 let next=p;check(()=>{next=validatePolicy(ctx.body.policy,roles.map(r=>r.code),version+1);if(!next.roleFilter)throw Error('PM title eligibility must be explicitly configured.');for(const titles of Object.values(next.disciplineRoles||{}))if(titles.some(t=>!next.roleCodes.includes(t)))throw Error('Discipline titles must also be selected in global PM eligibility.');});
 await pmAuthorize(ctx,'personnel',[]);if(!await writeDoc(path,{...next,roleBasis:'standard_titles',updatedAt:nowIso(),updatedBy:ctx.uid,reason},prior?{updateTime:prior.updateTime}:{exists:false}))throw new HttpError(409,'Personnel policy changed. Reload.');
 await record(ctx,'personnel_policy.saved','personnel',reason);return {policy:next,roles,disciplines,legacy:false};
 });
 })],

 'POST /api/org/mnt/pm/generation':[orgRoute('org.mnt.pm.generation','MNT.view',async ctx=>{
 enabled(ctx);const c=await pmGenerationContext(ctx.orgId),b=ctx.body,week=str(b.week)||c.next,s=await scopeOf(ctx);
 check(()=>{civilDate(week);if(weeklyWindow(week,c.firstDay,c.maturityDays,'').start!==week)throw Error('Choose first day of maintenance week');if(Math.abs(+civilDate(week)-+civilDate(c.next))>366*86400000)throw Error('Choose a week within one year');});
 if(b.action==='withdraw'){
 return withLock(ctx.orgId,'maintenance_pm_lifecycle',async()=>{
 const id=str(b.id),reason=str(b.reason).trim();if(!idOk(id)||reason.length<10||reason.length>500)throw new HttpError(400,'Choose staged batch and record withdrawal reason');
 const path=root(ctx)+'/maintenance_pm_batches/'+id,d=await getDoc(path);
 if(!d||d.data.status!=='staged'||d.data.weekStart!==week||!Array.isArray(d.data.path)||!canAt(ctx,'MNT.admin',d.data.path.map(str),s)||Array.isArray(d.data.workOrderIds)&&d.data.workOrderIds.length)throw new HttpError(409,'Only uncalled staged batches can be withdrawn');
 await pmAuthorize(ctx,'withdraw',(d.data.path as unknown[]).map(str),true);
 const at=nowIso(),revision=(Number(d.data.revision)||0)+1;
 if(!await commitChecked([{path,data:{...d.data,status:'withdrawn',withdrawnAt:at,withdrawnBy:ctx.uid,withdrawalReason:reason,revision},precondition:{updateTime:d.updateTime}},{path:path+'/revisions/'+String(revision),data:{...d.data,archivedAt:at,withdrawalReason:reason,withdrawnBy:ctx.uid},precondition:{exists:false}}]))throw new HttpError(409,'Batch changed; reload');
 await record(ctx,'generation.withdraw',id,reason);return {ok:true};
 });}
 if(b.action==='call'){admin(ctx);const r=await callPmWeek(ctx.orgId,week,'manual',ctx.uid,Date.now()+40000,()=>pmAuthorize(ctx,'call',[]));await record(ctx,'generation.call',week,JSON.stringify(r));return r;}
 if(b.action==='stage'){admin(ctx);const r=await stagePmWeek(ctx.orgId,week,'manual',ctx.uid,Date.now()+40000,()=>pmAuthorize(ctx,'stage',[]));await record(ctx,'generation.stage',week,JSON.stringify(r));return r;}
 const visible=c.schedules.filter(d=>Array.isArray(d.data.path)&&canAt(ctx,'MNT.view',d.data.path.map(str),s));
 const stored=(await listDocs(root(ctx)+'/maintenance_pm_batches')).filter(d=>d.data.weekStart===week&&Array.isArray(d.data.path)&&canAt(ctx,'MNT.view',d.data.path.map(str),s));
 const historical=week===c.next?await listDocs(root(ctx)+'/maintenance_pm_batches'):[],orders=week===c.next?await listDocs(root(ctx)+'/work_orders'):[];
 const rows=visible.flatMap<Obj>(d=>{
 const p=pmCandidate(c,d,week),existing=stored.filter(b=>b.data.scheduleId===d.id);
 if(existing.length)return existing.map(b=>({...b.data,id:b.id,eligible:false,blocker:b.data.status==='called'?'':p.blocker||'',status:str(b.data.status)||'staged'}));
 const carry=pmCarryCandidate(c,d,week,historical,orders);
 return [{...(carry||p),status:'forecast'}];
 }).filter(p=>p.blocker!=='Schedule or equipment hierarchy not active'||p.status==='staged'||p.status==='called').filter(p=>p.blocker||(Array.isArray(p.occurrences)&&p.occurrences.length));
 const windows=(await listDocs(root(ctx)+'/maintenance_pm_windows')).filter(d=>d.data.weekStart===week&&Array.isArray(d.data.path)&&canAt(ctx,'MNT.view',d.data.path.map(str),s)).map(d=>({id:d.id,title:str(d.data.title),equipmentName:str(d.data.equipmentName),weekStart:str(d.data.weekStart),weekEnd:str(d.data.weekEnd),workOrderIds:Array.isArray(d.data.workOrderIds)?d.data.workOrderIds.map(str).filter(id=>stored.some(b=>Array.isArray(b.data.workOrderIds)&&b.data.workOrderIds.includes(id))):[]}));
 return {windows,week,current:c.current,next:c.next,today:c.today,calling:c.calling,timeZone:c.zone,maturesOn:weeklyWindow(week,c.firstDay,c.maturityDays,'').maturesOn,editable:ctx.role==='org_super_admin',canWithdraw:await pmEditable(ctx,'withdraw'),canTestCleanup:ctx.role==='org_super_admin'&&ctx.testMode===true,rows};
 })],
 'POST /api/org/mnt/pm/rota':[orgRoute('org.mnt.pm.rota','ADM.workflows',async ctx=>{
 enabled(ctx);admin(ctx);const b=ctx.body,id=str(b.groupId),week=str(b.week);
 if(!idOk(id))throw new HttpError(400,'Choose Work Group');check(()=>civilDate(week));
 const group=await getDoc(root(ctx)+'/maintenance_work_groups/'+id);
 if(!group)throw new HttpError(404,'Work Group not found');
 const current=await config(ctx);if(weeklyWindow(week,current.firstDay,current.maturityDays,'').start!==week)throw new HttpError(400,'Choose the first date of the configured PM week');
 const ids=shiftBasedMemberIds(group.data.members);
 const path=root(ctx)+'/maintenance_pm_rota/'+id+'_'+week,old=await getDoc(path);
 const hrRecords=async()=> (await listDocs(root(ctx)+'/hr_leave_requests')).map(d=>({employeeUid:str(d.data.employeeUid),kind:str(d.data.kind),status:str(d.data.status),start:str(d.data.start),end:str(d.data.end)}));
 const response=async(data:Obj)=>{const members=data.status==='published'?Object.keys(isObj(data.rows)?data.rows:{}):ids,hrLeave=rotaLeaveMap(await hrRecords(),members,week,7),rows=applyApprovedRotaLeave((isObj(data.rows)?data.rows:{}) as Record<string,string[]>,members,week,hrLeave);return {...data,members,week,firstDay:current.firstDay,hrLeave,rows,weeklyHours:weeklyRotaHours(rows,(isObj(data.shifts)?data.shifts:{}) as ReturnType<typeof validateShiftDefinitions>)};};
 if(b.action==='outlook'){const hrLeave=rotaLeaveMap(await hrRecords(),ids,week,7);return {week,firstDay:current.firstDay,members:ids,hrLeave};}
 if(b.action==='repeat'){if(old?.data.status==='published')throw new HttpError(409,'Published rota is immutable.');if(week<=current.today)throw new HttpError(409,'Choose a future week.');const prior=await getDoc(root(ctx)+'/maintenance_pm_rota/'+id+'_'+addDays(week,-7));if(!prior||prior.data.status!=='published')throw new HttpError(409,'Publish the immediately preceding week before repeating its pattern.');const source=isObj(prior.data.rows)?prior.data.rows:{};const safeRows=Object.fromEntries(Object.entries(source).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,(v as unknown[]).map(str)]));const count=Number(prior.data.shiftCount)||Math.max(1,...Object.keys(isObj(prior.data.shifts)?prior.data.shifts:{}).map(k=>shiftCodes.indexOf(k as typeof shiftCodes[number])+1));const rows=repeatRota(safeRows,ids,b.rotate===true,shiftCodes.slice(0,count));return response({version:Number(old?.data.version)||0,rows,shifts:prior.data.shifts||{},shiftCount:count,cycle:null,dutyLimits:old?.data.dutyLimits||prior.data.dutyLimits||{weekly:0,monthly:0},status:'draft'});}
 if(!['save','publish'].includes(str(b.action))){
 const priorWeeks=!old?(await listDocs(root(ctx)+'/maintenance_pm_rota')).filter(d=>d.data.groupId===id&&str(d.data.week)<week).sort((a,b)=>str(b.data.week).localeCompare(str(a.data.week))):[];
 const source=priorWeeks.find(d=>d.data.status==='published')||priorWeeks.find(d=>isObj(d.data.cycle));
 const settings=old?.data||source?.data||{},shifts=isObj(settings.shifts)?settings.shifts:{};
 const count=Number(settings.shiftCount)||Math.max(2,...Object.keys(shifts).map(k=>shiftCodes.indexOf(k as typeof shiftCodes[number])+1));
 let cycle:ReturnType<typeof normalizeRotaCycle>=null;
 if(settings.cycle&&isObj(settings.cycle)&&isObj(settings.cycle.rows)){const raw=settings.cycle;const allowedIds=old?.data.status==='published'?Object.keys(isObj(old.data.rows)?old.data.rows:{}):ids;const memberRows=isObj(raw.rows)?Object.fromEntries(Object.entries(raw.rows).filter(([uid])=>allowedIds.includes(uid))):{};check(()=>{cycle=normalizeRotaCycle({...raw,rows:memberRows},allowedIds,shiftCodes.slice(0,count));});}
 return response({version:Number(old?.data.version)||0,rows:old&&isObj(old.data.rows)?old.data.status==='published'?old.data.rows:Object.fromEntries(Object.entries(old.data.rows).filter(([uid])=>ids.includes(uid))):cycle?cycleWeek(cycle,week,ids):{},shifts,shiftCount:count,cycle:cycle as unknown as Obj|null,dutyLimits:settings.dutyLimits||{weekly:0,monthly:0},status:str(old?.data.status)||'draft',publishedAt:str(old?.data.publishedAt)});
 }
 return withLock(ctx.orgId,'maintenance_operations',async()=>{
 const prior=await getDoc(path);
 const freshGroup=await getDoc(root(ctx)+'/maintenance_work_groups/'+id);if(!freshGroup||freshGroup.data.version!==group.data.version)throw new HttpError(409,'Work Group membership changed. Reload the rota.');
 if(Number(b.version)!==(Number(prior?.data.version)||0))throw new HttpError(409,'Rota changed. Reload.');
 if(prior?.data.status==='published')throw new HttpError(409,'Published rota is immutable. Future changes require an approved calendar adjustment.');
 if(week<=current.today)throw new HttpError(409,'Choose a future maintenance week. Started weeks cannot be changed.');
 if(!isObj(b.rows)||Object.keys(b.rows).length>500)throw new HttpError(400,'Invalid rota');
 const shiftCount=b.shiftCount==null?4:Number(b.shiftCount);
 if(!Number.isInteger(shiftCount)||shiftCount<1||shiftCount>shiftCodes.length)throw new HttpError(400,'Choose 1–8 shifts.');
 const allowed=shiftCodes.slice(0,shiftCount);
 const rows:Obj={};for(const [uid,v] of Object.entries(b.rows)){if(!ids.includes(uid)||!Array.isArray(v)||v.length!==7)throw new HttpError(400,'Each rota row must belong to a saved shift-based named employee and contain seven days');const codes=v.map(str);if(codes.some(c=>!['',...NON_DUTY_CODES,...allowed].includes(c)))throw new HttpError(400,'Invalid rota shift code');rows[uid]=codes;}
 let shifts:ReturnType<typeof validateShiftDefinitions>={};let cycle:ReturnType<typeof normalizeRotaCycle>=null;check(()=>{shifts=validateShiftDefinitions(b.shifts||{});if(Object.keys(shifts).some(k=>!allowed.some(c=>c===k)))throw Error('Shift definitions exceed the selected shift count.');cycle=normalizeRotaCycle(b.cycle,ids,allowed,b.action==='publish');});
 let dutyLimits={weekly:0,monthly:0};check(()=>{dutyLimits=normalizeDutyLimits(b.dutyLimits??prior?.data.dutyLimits);});
 const hrLeave=rotaLeaveMap(await hrRecords(),ids,week,7);
 const forcedRows=applyApprovedRotaLeave(rows as Record<string,string[]>,ids,week,hrLeave);
 const publishing=b.action==='publish',reason=str(b.reason).trim(),at=nowIso();
 if(publishing){
 if(reason.length<10||reason.length>500)throw new HttpError(400,'Enter a publication reason (10–500 characters)');
 const canonical=(v:unknown):string=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':isObj(v)?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v)??'null';
 if(!prior||canonical(applyApprovedRotaLeave((isObj(prior.data.rows)?prior.data.rows:{}) as Record<string,string[]>,ids,week,hrLeave))!==canonical(forcedRows)||canonical(prior.data.shifts)!==canonical(shifts)||Number(prior.data.shiftCount||4)!==shiftCount||canonical(prior.data.cycle??null)!==canonical(cycle)||canonical(normalizeDutyLimits(prior.data.dutyLimits))!==canonical(dutyLimits))throw new HttpError(409,'Save the rota draft before publishing.');
 const live=await getDoc(activeWorkGroupPath(ctx.orgId)),active=(Array.isArray(live?.data.groups)?live.data.groups.filter(isObj):[]).find(g=>g.id===id);
 if(!active||Number(active.version)!==Number(group.data.version))throw new HttpError(409,'Publish the saved Work Group first.');
 const c=await capacityContext(ctx,week),team=c.rotaPeople.filter(p=>p.groupId===id);
 const activeIds=shiftBasedMemberIds(active.members);
 if(!activeIds.length)throw new HttpError(400,'Mark named employees as shift-based and activate the Work Group first.');
 if(activeIds.some(uid=>!team.some(p=>p.id===uid)))throw new HttpError(409,'A shift-based employee no longer has an eligible active role at this location. Review the Work Group.');
 if(activeIds.some(uid=>!Array.isArray(rows[uid]))||Object.keys(rows).some(uid=>!activeIds.includes(uid)))throw new HttpError(400,'Complete all seven days for every active shift-based employee only.');
 let entries:ReturnType<typeof rotaAdjustments>=[];check(()=>{entries=rotaAdjustments(week,forcedRows,shifts);});
 const other=(await listDocs(root(ctx)+'/maintenance_pm_rota')).filter(d=>d.id!==id+'_'+week&&d.data.status==='published');
 if(other.some(d=>str(d.data.week)<=addDays(week,6)&&addDays(str(d.data.week),6)>=week&&Object.keys(isObj(d.data.rows)?d.data.rows:{}).some(uid=>Object.prototype.hasOwnProperty.call(rows,uid))))throw new HttpError(409,'An employee already has a published rota covering these dates.');
 const commitments=[...c.bookings,...unwindowedPmBookings(await listDocs(root(ctx)+'/work_orders'),c.bookings)];
 for(const p of team){
 const r=ruleAt(c.rules,p.scopeKeys,week);if(!r)throw new HttpError(409,p.name+': configure effective working hours before publishing.');
 const from=addDays(week,-1),through=addDays(week,7),av=availability(c.rules,p.scopeKeys,from,through,c.approvedLeave.filter(l=>l.uid===p.id),[],[...c.adjustments,...entries]);
 if(av.missingDays)throw new HttpError(409,p.name+': working hours are not configured across the rota boundary.');
 const bounds={start:midnight(week,r.values.zone),end:midnight(addDays(week,8),r.values.zone)};
 if(commitments.some(b=>b.uid===p.id&&!b.final&&overlap(b,bounds)&&!covered(b,av.net)))throw new HttpError(409,p.name+': rota conflicts with existing maintenance allocation. Replan it first.');
 }
 }
 await pmAuthorize(ctx,publishing?'rota_publish':'rota_edit',[]);
 const next={groupId:id,week,rows:forcedRows,shifts,shiftCount,cycle:cycle as unknown as Obj|null,dutyLimits,version:(Number(prior?.data.version)||0)+1,status:publishing?'published':'draft',groupVersion:Number(group.data.version)||0,updatedAt:at,updatedBy:ctx.uid,...(publishing?{publishedAt:at,publishedBy:ctx.uid,reason}:{})};
 if(!await writeDoc(path,next,prior?{updateTime:prior.updateTime}:{exists:false}))throw new HttpError(409,'Rota changed. Reload.');
 await record(ctx,publishing?'rota.published':'rota.draft',id+'_'+week,publishing?reason:'Weekly rota draft saved.');return response(next);
 });

 })],

 'POST /api/org/mnt/pm/setup':[orgRoute('org.mnt.pm.setup','MNT.view',async ctx=>{
 enabled(ctx);const current=await config(ctx),b=ctx.body;
 if(b.action!=='save')return {...current,editable:ctx.role==='org_super_admin'};
 return withLock(ctx.orgId,'maintenance_pm_lifecycle',async()=>{
 admin(ctx);const firstDay=Number(b.firstDay),maturityDays=Number(b.maturityDays),calling=str(b.calling),consolidation=str(b.consolidation)||current.consolidation,deduplicate=b.deduplicate===undefined?current.deduplicate:b.deduplicate===true,sharedExecutionPriority=str(b.sharedExecutionPriority)||current.sharedExecutionPriority;
 check(()=>{weeklyWindow(current.today,firstDay,maturityDays,'');if(!['manual','automatic'].includes(calling))throw Error('Choose calling method');if(!['separate','compatible','activity','frequency'].includes(consolidation))throw Error('Choose a valid consolidation rule');if(!['stable','longer_first','shorter_first'].includes(sharedExecutionPriority))throw Error('Choose shared execution precedence');});
 let bundlePeriods=current.bundlePeriods;check(()=>{bundlePeriods=pmBundlePolicy(b.bundlePeriods===undefined?current.bundlePeriods:b.bundlePeriods);});
 const old=await getDoc(settings(ctx));if(Number(b.version)!==(Number(old?.data.version)||0))throw new HttpError(409,'Setup changed. Reload.');
 if(firstDay!==current.firstDay&&((await listDocs(root(ctx)+'/maintenance_pm_batches')).some(d=>str(d.data.weekEnd)>=current.today)||(await listDocs(root(ctx)+'/maintenance_pm_rota')).some(d=>d.data.status==='published'&&addDays(str(d.data.week),6)>=current.today)))throw new HttpError(409,'First day cannot change while staged PM batches or published current/future rotas exist.');
 await assertCallingMode(ctx,calling);await pmAuthorize(ctx,'setup',[]);
 const next={version:(Number(old?.data.version)||0)+1,firstDay,maturityDays,calling,consolidation,bundlePeriods,deduplicate,sharedExecutionPriority,updatedAt:nowIso(),updatedBy:ctx.uid};
 if(!await writeDoc(settings(ctx),next,old?{updateTime:old.updateTime}:{exists:false}))throw new HttpError(409,'Setup changed. Reload.');
 await record(ctx,'setup','default','Weekly PM configuration updated.');return {...current,...next,editable:true};
 });
 })],
 'POST /api/org/mnt/pm/configuration':[orgRoute('org.mnt.pm.configuration','MNT.view',async ctx=>{
 enabled(ctx);const b=ctx.body,s=await scopeOf(ctx),nodes=await listDocs(root(ctx)+'/structure');
 const permitted=async(id:string,perm:string)=>{if(!idOk(id))throw new HttpError(400,'Choose equipment or assembly');const n=nodes.find(x=>x.id===id);if(!n||n.data.status==='inactive'||!['work_center','assembly','subassembly','sub_assembly'].includes(str(n.data.level)))throw new HttpError(400,'Choose active equipment or assembly');const path=await nodePath(ctx.orgId,id);if(!canAt(ctx,perm,path,s))throw new HttpError(403,'Maintenance permission required at this location');const ancestors=path.map(p=>nodes.find(x=>x.id===p)).filter(x=>!!x);const site=ancestors.find(x=>x?.data.level==='site'),equipment=[...ancestors].reverse().find(x=>x?.data.level==='work_center');if(!site||!equipment)throw new HttpError(400,'Equipment must belong to a site');return {n,path,siteId:site.id,equipmentId:equipment.id,equipmentNumber:str(equipment.data.code)||equipment.id};};
 if(b.action==='lifecycle'||b.action==='lifecycle_preview')return withLock(ctx.orgId,'maintenance_pm_lifecycle',async()=>{
 const nodeId=str(b.nodeId),discipline=str(b.discipline),activity=str(b.activity),taskId=str(b.taskId),action=str(b.operation);
 const location=await permitted(nodeId,'MNT.admin');await pmRole(ctx,'lifecycle',location.path,true);
 if((activity&&!discipline)||(taskId&&!activity))throw new HttpError(400,'Select the hierarchy in order');
 const selected:Scope={nodeId,...(discipline?{discipline}:{}),...(activity?{activity}:{}),...(taskId?{taskId}:{})};
 const allDocs=await listDocs(schedules(ctx)),all=allDocs.map(asSchedule),affected=all.filter(d=>applies(d,selected));
 if(!affected.length)throw new HttpError(400,'No schedules in this hierarchy');
 for(const d of affected)if(!canAt(ctx,'MNT.admin',await nodePath(ctx.orgId,d.nodeId),s))throw new HttpError(403,'Maintenance administration required for all affected tasks');
 const current=await config(ctx),path=policyCol(ctx)+'/'+policyId(selected),old=await getDoc(path),prior=old?asPolicy(old):{...selected,version:0};
 if(Number(b.version)!==prior.version)throw new HttpError(409,'Hierarchy changed. Reload.');
 const reason=str(b.reason),resumeOn=str(b.resumeOn),anchor=str(b.anchor),mode=str(b.suspensionMode)||'continue';
 if(!['continue','freeze','restart'].includes(mode))throw new HttpError(400,'Invalid suspension mode');
 const policies=(await listDocs(policyCol(ctx))).map(asPolicy);
 const frozen=action==='suspend'&&mode==='freeze';
 if(frozen&&(!taskId||affected.length!==1||!['week','month','year'].includes(affected[0].frequencyUnit)||allDocs.some(d=>d.id===taskId&&((str(d.data.anchorMode)||'calendar')!=='calendar'||(str(d.data.triggerMode)||'calendar')!=='calendar'))||policies.some(p=>scopeKey(p)!==scopeKey(selected)&&applies(affected[0],p)&&p.state==='suspended'&&(!p.resumeOn||p.resumeOn>current.today))))throw new HttpError(409,'Freeze is supported only for a single fixed-calendar task without overlapping suspension.');
 if(action==='suspend'&&mode==='restart'&&affected.some(d=>d.frequencyUnit==='operating_hour'))throw new HttpError(400,'Operating-hour schedules require explicit counter reset rather than automatic restart');
 const frozenAnchor=frozen?effectiveSchedule(affected[0],policies,current.today).anchor:undefined;
 let counter:number|undefined;
 if(b.counter!==null&&b.counter!==undefined&&b.counter!==''){counter=Number(b.counter);if(affected.some(d=>d.frequencyUnit!=='operating_hour'))throw new HttpError(400,'Counter reset requires an operating-hour-only selection');}
 let next:Policy=prior;
 check(()=>{if(resumeOn)civilDate(resumeOn);if(anchor)civilDate(anchor);next=transition(prior,action,nowIso(),current.today,reason,{resumeOn,anchor,counter,mode:mode as 'continue'|'freeze'|'restart',frozenAnchor});});
 const changes=affected.map(d=>({id:d.id,before:effectiveSchedule(d,policies,current.today),after:effectiveSchedule(d,[...policies.filter(p=>scopeKey(p)!==scopeKey(selected)),next],current.today)}));
 if(action==='activate'&&(changes.every(c=>c.before.status==='active')||prior.state==='active'&&prior.activatedAt&&affected.every(d=>str(prior.activatedAt)>=d.createdAt)))throw new HttpError(409,'This schedule is already active. No duplicate activation was recorded.');
 if(b.action==='lifecycle_preview')return {affected:affected.length,changes:changes.slice(0,100),truncated:changes.length>100};
 await pmAuthorize(ctx,'lifecycle',location.path,true);
 if(!await commitChecked([{path,data:next,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:path+'/versions/'+String(next.version),data:{before:prior,after:next,at:nowIso(),by:ctx.uid,operation:action,affected:affected.length},precondition:{exists:false}}]))throw new HttpError(409,'Hierarchy changed. Reload.');
 await record(ctx,'hierarchy.'+action,policyId(selected),scopeKey(selected)+' · '+affected.length+' schedule(s) · '+reason);
 return {policy:next,affected:affected.length};
 });
 if(b.action==='save'||b.action==='edit')return withLock(ctx.orgId,'maintenance_pm_lifecycle',async()=>{
 const loc=await permitted(str(b.nodeId),'MNT.admin'),discipline=str(b.discipline),activity=str(b.activity),code=str(b.taskCode),releaseId=str(b.releaseId),frequencyUnit=str(b.frequencyUnit),frequency=Number(b.frequency),anchor=str(b.anchor),machineState=str(b.machineState),endState=str(b.endState).trim();
 check(()=>{validateFrequency(frequencyUnit,frequency);civilDate(anchor);if(!['run','non_run'].includes(machineState)||!endState||endState.length>300)throw Error('Choose machine state and expected end state');});
 let shiftStarts:string[]=[];if(frequencyUnit==='shift'&&b.shiftStarts!==undefined)check(()=>{shiftStarts=normalizedShiftStarts(b.shiftStarts);});
 const maintenanceTypeCode=str(b.maintenanceTypeCode)||'MAI-001',riskLevelCode=str(b.riskLevelCode);
 if(!['MAI-001','MAI-005'].includes(maintenanceTypeCode))throw new HttpError(400,'Choose PM or AM.');
 if(releaseId==='asset-pm-v1')throw new HttpError(400,'Use the assembly activity schedule settings for asset-backed tasks.');
 const [ds,as,risks,types,task]=await Promise.all([references('disciplines'),references(maintenanceTypeCode==='MAI-005'?'amActivities':'pmActivities'),references('riskLevels'),references('maintenanceTypes'),genericTaskForSite(ctx,loc.siteId,releaseId,code)]);
 if(!as.some(x=>x.code===activity)||!types.some(x=>x.code===maintenanceTypeCode))throw new HttpError(400,'Choose an active maintenance type and matching activity subcategory.');
 if(!riskLevelCode||riskLevelCode==='RIS-006'||!risks.some(x=>x.code===riskLevelCode))throw new HttpError(400,'Choose an active risk level.');
 const applicable=Array.isArray(task.applicableMaintenanceTypeCodes)?task.applicableMaintenanceTypeCodes.map(str):[str(task.primaryMaintenanceTypeCode)];
 if(!applicable.includes(maintenanceTypeCode))throw new HttpError(400,'Selected catalogue task is not applicable to this maintenance type.');
 const edit=b.action==='edit',id=edit?str(b.id):randomUUID().replaceAll('-','');
 const old=edit&&idOk(id)?await getDoc(schedules(ctx)+'/'+id):null;
 const legacy=legacyDisciplineIdentity(str(old?.data.discipline),discipline,edit);
 const disciplineRequirements=resolveLegacyDisciplineRequirements(b.disciplineRequirements??old?.data.disciplineRequirements,discipline,task.disciplineRequirements);
 if((!legacy&&!ds.some(x=>x.code===discipline))||disciplineRequirements.some(r=>!ds.some(x=>x.code===r.code))||(!legacy&&!disciplineRequirements.some(r=>r.code===discipline&&r.requirement==='M')))throw new HttpError(400,'Choose active individual disciplines including a mandatory primary discipline. Only existing legacy identities may be retained.');

 let changedScope=false,revisionFrom='',revisionReason='';
 if(edit){
 if(old?.data.catalogueBacked===true||isObj(old?.data.assetActivityReference))throw new HttpError(409,'Edit asset PM definitions through their activity schedule settings.');
 if(!old||!Array.isArray(old.data.path)||!canAt(ctx,'MNT.admin',old.data.path.map(str),s))throw new HttpError(403,'Schedule is unavailable or outside your administration scope.');
 await pmRole(ctx,'schedule',old.data.path.map(str),true);
 if(Number(b.version)!==(Number(old.data.version)||0))throw new HttpError(409,'Schedule changed. Reload before editing.');
 const batches=(await listDocs(root(ctx)+'/maintenance_pm_batches')).filter(x=>x.data.scheduleId===id),expectations=(await listDocs(root(ctx)+'/maintenance_pm_expectations')).filter(x=>x.data.scheduleId===id);
 const used=batches.length>0||expectations.length>0||!!old.data.effectiveFrom;
 if(used){
  const cfg=await config(ctx);revisionFrom=str(b.effectiveFrom);revisionReason=str(b.revisionReason).trim();
  check(()=>{civilDate(revisionFrom);if(revisionFrom<=cfg.today||weeklyWindow(revisionFrom,cfg.firstDay,cfg.maturityDays,'').start!==revisionFrom)throw Error('Select a future maintenance-week boundary');});
  if(!fixedCalendarRevision(old.data)||!fixedCalendarRevision({frequencyUnit,anchorMode:str(b.anchorMode)||'calendar',triggerMode:str(b.triggerMode)||'calendar'}))throw new HttpError(409,'Effective-dated revision currently supports fixed calendar schedules only. Preserve meter and relative recurrence evidence.');
  if(str(old.data.effectiveFrom)>=revisionFrom||str(old.data.effectiveFrom)>cfg.today)throw new HttpError(409,'A future revision is already recorded; wait for its cutover before revising again.');
  if([...batches,...expectations].some(x=>str(x.data.weekStart)>=revisionFrom))throw new HttpError(409,'Choose a boundary after all recorded batches and matured expectations.');
  if(revisionReason.length<10||revisionReason.length>500)throw new HttpError(400,'Record revision reason (10–500 characters).');
  if((str(old.data.maintenanceTypeCode)||'MAI-001')!==maintenanceTypeCode||old.data.nodeId!==loc.n.id||old.data.discipline!==discipline||old.data.activity!==activity||old.data.taskCode!==code||old.data.releaseId!==releaseId)throw new HttpError(409,'A revision must preserve the schedule hierarchy and catalogue identity.');
  if(anchor>revisionFrom)throw new HttpError(409,'Reference date cannot be later than the revision boundary.');
  if(appendDefinitionHistory(old.data).length>30)throw new HttpError(409,'Schedule revision history limit reached; contact maintenance administration.');
 }
 const priorPolicies=(await listDocs(policyCol(ctx))).map(asPolicy);
 const wasActivated=priorPolicies.some(p=>applies(asSchedule(old),p)&&p.activatedAt&&p.activatedAt>=str(old.data.createdAt));
 changedScope=old.data.nodeId!==loc.n.id||old.data.discipline!==discipline||old.data.activity!==activity;
 if(wasActivated&&(old.data.nodeId!==loc.n.id||old.data.discipline!==discipline||old.data.activity!==activity||old.data.taskCode!==code||old.data.releaseId!==releaseId))throw new HttpError(409,'An activated schedule cannot change its hierarchy or task identity. Deactivate and create a replacement.');
 }
 const pmActivityMode=b.pmActivityMode===undefined?str(old?.data.pmActivityMode):str(b.pmActivityMode);
 if(!['','check','execute'].includes(pmActivityMode)||old?.data.pmActivityMode&&!pmActivityMode)throw new HttpError(400,'Choose CHECK or EXECUTE; a classified schedule cannot be cleared.');
 const durationMinutes=Number(task.durationMinutes);if(!Number.isFinite(durationMinutes)||durationMinutes<=0)throw new HttpError(400,'Catalogue task must have a default duration');
 const tolerance=b.useTolerance===true,earlyDays=Number(b.earlyDays),lateDays=Number(b.lateDays);
 if(tolerance){if(!['week','month','year'].includes(frequencyUnit)||(str(b.anchorMode)||'calendar')!=='calendar'||(str(b.triggerMode)||'calendar')!=='calendar')throw new HttpError(400,'Day tolerances apply to fixed calendar weekly or longer schedules');check(()=>validateTolerance(earlyDays,lateDays));}
 const anchorMode=str(b.anchorMode)||'calendar',triggerMode=str(b.triggerMode)||'calendar';
 if(!['calendar','completion','calling'].includes(anchorMode)||!['calendar','metrics_all','metrics_any','calendar_and','calendar_or'].includes(triggerMode))throw new HttpError(400,'Invalid recurrence policy');
 if((anchorMode!=='calendar'||triggerMode!=='calendar')&&!['week','month','year'].includes(frequencyUnit))throw new HttpError(400,'Advanced rules use weekly or longer calendar units');
 const triggerRules:TriggerRule[]=[];
 if(triggerMode!=='calendar'){
 const rules=Array.isArray(b.triggerRules)?b.triggerRules.filter(isObj):[];if(!rules.length||rules.length>8||new Set(rules.map(r=>str(r.metricId))).size!==rules.length)throw new HttpError(400,'Choose one to eight distinct metrics');
 for(const r of rules){const metricId=str(r.metricId),operator=str(r.operator),threshold=Number(r.threshold),maxAgeDays=Number(r.maxAgeDays),m=idOk(metricId)?await getDoc(root(ctx)+'/maintenance_pm_metrics/'+metricId):null;
 if(!m||m.data.equipmentId!==loc.equipmentId||!['gte','lte','delta'].includes(operator)||!Number.isFinite(threshold)||r.threshold===''||r.threshold==null||!Number.isInteger(maxAgeDays)||maxAgeDays<1||maxAgeDays>365||(operator==='delta'&&(m.data.kind!=='counter'||threshold<=0)))throw new HttpError(400,'Invalid equipment metric rule');
 triggerRules.push({metricId,operator:operator as TriggerRule['operator'],threshold,baseline:Number(m.data.total),maxAgeDays});
 }}
 const meter=frequencyUnit==='operating_hour'?await getDoc(root(ctx)+'/maintenance_pm_meters/'+loc.equipmentId):null;
 if(frequencyUnit==='operating_hour'&&(!meter||typeof meter.data.total!=='number'))throw new HttpError(409,'Record the equipment operating-hour meter first.');
 await pmAuthorize(ctx,'schedule',loc.path,true);
 const data:Obj={maintenanceTypeCode,riskLevelCode,activityCategory:as.find(x=>x.code===activity)?.category||'',...(meter?{meterBaseline:Number(meter.data.total)}:{}),...(tolerance?{earlyDays,lateDays}:{}),pmActivityMode,anchorMode,triggerMode,triggerRules:triggerRules.map(r=>({...r})),nodeId:loc.n.id,path:loc.path,siteId:loc.siteId,equipmentId:loc.equipmentId,equipmentNumber:loc.equipmentNumber,discipline,disciplineRequirements,activity,taskCode:code,releaseId,taskVersion:Number(task.version),taskName:str(task.name),skillCodes:Array.isArray(task.skillCodes)?task.skillCodes.map(str):[],durationMinutes,frequencyUnit,frequency,anchor,machineState,endState,shiftStarts,allowSharedExecution:b.allowSharedExecution===true,status:'draft',createdBy:old?str(old.data.createdBy):ctx.uid,createdAt:old&&!changedScope?str(old.data.createdAt):nowIso(),...(old?{originalCreatedAt:str(old.data.originalCreatedAt)||str(old.data.createdAt)}:{}),version:(Number(old?.data.version)||0)+1,updatedBy:ctx.uid,updatedAt:nowIso()};
 if(old&&isObj(old.data.assetActivityReference))data.assetActivityReference=old.data.assetActivityReference;
 if(old?.data.catalogueBacked===true)data.catalogueBacked=true;
 if(revisionFrom&&old){data.effectiveFrom=revisionFrom;data.revisionReason=revisionReason;data.priorDefinitions=appendDefinitionHistory(old.data);}
 // A fixed-calendar duplicate would create a second independent occurrence stream.
 // Keep this check inside the lifecycle lock and after target-scope authorization.
 if(anchorMode==='calendar'&&triggerMode==='calendar'&&frequencyUnit!=='operating_hour'){
 const existing=await listDocs(schedules(ctx)),policies=(await listDocs(policyCol(ctx))).map(asPolicy),today=(await config(ctx)).today;
 const identity=(d:Obj)=>JSON.stringify([str(d.nodeId),str(d.discipline),str(d.maintenanceTypeCode)||'MAI-001',str(d.activity),str(d.taskCode),str(d.releaseId),Number(d.taskVersion),str(d.frequencyUnit),Number(d.frequency),str(d.anchor),str(d.anchorMode)||'calendar',str(d.triggerMode)||'calendar',str(d.machineState),str(d.endState).trim(),Array.isArray(d.shiftStarts)?d.shiftStarts:[],d.earlyDays??null,d.lateDays??null,d.allowSharedExecution===true]);
 const key=identity(data),duplicate=existing.find(d=>d.id!==id&&identity(d.data)===key&&effectiveSchedule(asSchedule(d),policies,today).status!=='inactive');
 if(duplicate){const why=str(b.duplicateReason).trim();if(why.length<10||why.length>500)throw new HttpError(409,'An identical schedule already exists. Use the existing schedule, or record a 10–500 character reason for an independent duplicate.');data.duplicateOf=duplicate.id;data.duplicateReason=why;}
 }
 if(!await commitChecked([{path:schedules(ctx)+'/'+id,data,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:schedules(ctx)+'/'+id+'/versions/'+String(data.version),data:{before:old?.data||{},after:data,at:nowIso(),by:ctx.uid},precondition:{exists:false}}]))throw new HttpError(409,'Schedule changed or not saved');
 await record(ctx,edit?'definition.edit':'draft.create',id,(revisionFrom?'Effective '+revisionFrom+' · '+revisionReason+'; historical definition retained.':edit?'PM schedule definition revised; existing work history unchanged.':'PM schedule draft; no work order generated.')+(data.duplicateOf?' Independent duplicate of '+str(data.duplicateOf)+': '+str(data.duplicateReason):''));return {id,...data};
 });
 if(b.action==='tasks'){const loc=await permitted(str(b.nodeId),'MNT.view');if(b.taskCode){const task=await genericTaskForSite(ctx,loc.siteId,str(b.releaseId),str(b.taskCode));if(str(b.releaseId)==='asset-pm-v1'&&task.assemblyId!==loc.n.id)throw new HttpError(403,'Asset task is outside the selected assembly.');return task;}const catalogue=await adoptedGenericTasks(ctx,loc.siteId);return {releaseId:catalogue.releaseId,items:catalogue.items,catalogue:catalogue.catalogue};}
 // Use the already-read organization structure instead of N x depth Firestore requests.
 const nodeIndex=new Map(nodes.map(n=>[n.id,n]));
 const indexedPath=(id:string)=>{const out:string[]=[];let current=id;for(let i=0;i<14&&current&&current!=='root';i++){const n=nodeIndex.get(current);if(!n)break;out.unshift(n.id);current=str(n.data.parentId);}return out;};
 const list=[];for(const n of nodes.filter(x=>x.data.status!=='inactive'&&['work_center','assembly','subassembly','sub_assembly'].includes(str(x.data.level)))){const path=indexedPath(n.id);if(canAt(ctx,'MNT.view',path,s))list.push({id:n.id,label:path.map(p=>{const v=nodeIndex.get(p);return str(v?.data.name)||str(v?.data.code)||p;}).join(' / '),hierarchy:path.map(p=>{const v=nodeIndex.get(p);return {id:p,label:str(v?.data.name)||str(v?.data.code)||p,code:str(v?.data.code),level:str(v?.data.level)};})});}


 // Bounded bulk intent/disable writes. Incomplete local definitions may be selected for
 // enablement, but remain non-callable until the ordinary validated activation is saved.
 if(b.action==='asset_default_bulk'||b.action==='asset_default_disable'){
  const operation=b.action==='asset_default_disable'?'disable':str(b.operation);
  const requested=b.action==='asset_default_disable'?[b]:(Array.isArray(b.items)?b.items.filter(isObj):[]);
  if(operation==='request_enable')throw new HttpError(400,'Enable schedules using validated activation; no pending enablement request is created.');
  if(operation!=='disable'||!requested.length||requested.length>30)throw new HttpError(400,'Choose up to 30 localized schedules and a valid action.');
  const keys=requested.map(x=>str(x.assemblyId)+'|'+str(x.activityCode));if(new Set(keys).size!==keys.length)throw new HttpError(400,'Duplicate schedule selection.');
  return withLock(ctx.orgId,'maintenance_pm_lifecycle',async()=>{
   const cfg=await config(ctx),writes:Parameters<typeof commitChecked>[0]=[],results:{id:string;ok:boolean;reason?:string;pending?:boolean}[]=[];
   const locations=new Map<string,Awaited<ReturnType<typeof permitted>>>();
   const sourceSets=new Map<string,Set<string>>();
   for(const target of new Set(requested.map(x=>str(x.assemblyId)))){
    try{
     const loc=await permitted(target,'MNT.admin');await pmAuthorize(ctx,'schedule',loc.path,true);await pmAuthorize(ctx,'lifecycle',loc.path,true);locations.set(target,loc);
     const [snapshot,local]=await Promise.all([getDoc(root(ctx)+'/maintenance_pm_local_catalogues/'+createHash('sha256').update(target).digest('hex')),getDoc(root(ctx)+'/assembly_activities/'+target)]);
     const source=Array.isArray(snapshot?.data.items)?snapshot.data.items.filter(isObj):[];
     const localItems=Array.isArray(local?.data.items)?local.data.items.filter(isObj).filter(a=>a.type==='PM'):[];
     sourceSets.set(target,new Set([...source.map(a=>str(a.activityCode)),...localItems.map(a=>str(a.id))]));
    }catch{/* Each denied target is reported without writing it. */}
   }
   for(const item of requested){
    const target=str(item.assemblyId),code=str(item.activityCode),id=target+'|'+code;
    try{
     if(!idOk(target)||!validCatalogueActivityIdentity(code)||!locations.has(target))throw new HttpError(403,'No maintenance administration authority for this asset.');
     const p=root(ctx)+'/maintenance_pm_asset_preferences/'+createHash('sha256').update(id).digest('hex'),sid=createHash('sha256').update('asset-pm:'+id).digest('hex').slice(0,32);
     const [old,existing]=await Promise.all([getDoc(p),getDoc(schedules(ctx)+'/'+sid)]),version=Number(old?.data.version)||0;
     if(Number(item.version)!==version)throw new HttpError(409,'Schedule preference changed. Reload.');
     const actual=existing&&existing.data.catalogueBacked===true&&str(existing.data.nodeId)===target&&str((isObj(existing.data.assetActivityReference)?existing.data.assetActivityReference:{}).activityCode)===code?existing:null;
     if(!sourceSets.get(target)?.has(code)&&!actual)throw new HttpError(404,'Localized activity is not available.');
     
     const rowWrites:Parameters<typeof commitChecked>[0]=[];
     if(operation==='disable'&&actual){
      const selected:Scope={nodeId:target,discipline:str(actual.data.discipline),activity:str(actual.data.activity),taskId:sid},pp=policyCol(ctx)+'/'+policyId(selected),policy=await getDoc(pp),prior=policy?asPolicy(policy):{...selected,version:0};
      const next=transition(prior,'deactivate',nowIso(),cfg.today,'Filtered site disable; existing work retained.');
      if(prior.state!==next.state)rowWrites.push({path:pp,data:next,precondition:policy?{updateTime:policy.updateTime}:{exists:false}},{path:pp+'/versions/'+String(next.version),data:{before:prior,after:next,operation:'deactivate',at:nowIso(),by:ctx.uid},precondition:{exists:false}});
     }
     const data={...old?.data,assemblyId:target,activityCode:code,included:false,requestedEnabled:false,version:version+1,updatedAt:nowIso(),updatedBy:ctx.uid};
     rowWrites.push({path:p,data,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:p+'/versions/'+String(version+1),data:{before:old?.data||{},after:data},precondition:{exists:false}});
     writes.push(...rowWrites);results.push({id,ok:true,pending:false});
    }catch(e){results.push({id,ok:false,reason:e instanceof Error?e.message:'Unable to change schedule.'});}
   }
   if(writes.length&&!await commitChecked(writes))throw new HttpError(409,'Some schedules changed. No bulk writes saved; reload and retry.');
   if(writes.length)await record(ctx,'asset_preference.bulk_'+operation,keys.join(',').slice(0,150),'Filtered action: '+results.filter(r=>r.ok).length+' disabled; existing work retained.');
   return {ok:true,results};
  });
 }
 if(b.action==='asset_defaults'||b.action==='asset_default_save'){
 const saving=b.action==='asset_default_save',target=str(b.assemblyId),activityCode=str(b.activityCode);
 if(saving&&(!idOk(target)||!validCatalogueActivityIdentity(activityCode)))throw new HttpError(400,'Choose a valid assembly activity.');
 const importIds=Array.isArray(b.importAssemblyIds)?b.importAssemblyIds.map(str):[];
 const maxBatch=b.localOnly===true?16:8;
 if(importIds.length>maxBatch||new Set(importIds).size!==importIds.length||importIds.some(id=>!idOk(id)))throw new HttpError(400,'Invalid assembly batch.');
 const importSet=new Set(importIds);
 const bootstrap=!saving&&b.localOnly===true&&b.streamCatalogue===true&&!importSet.size;
 const visibleNodes=list.filter(n=>!saving||n.id===target);
 const pageNodes=bootstrap?visibleNodes.slice(0,16):visibleNodes.filter(n=>!importSet.size||importSet.has(n.id));
 const remainingLocalAssemblyIds=bootstrap?visibleNodes.slice(16).map(n=>n.id):[];
 const allowed=new Map(pageNodes.map(n=>[n.id,n]));
 if(saving)await permitted(target,'MNT.admin');
 const refs=nodes.filter(n=>allowed.has(n.id)&&isObj(n.data.catalogueAssembly)).map(n=>({assemblyId:n.id,assemblyName:str(n.data.name),reference:n.data.catalogueAssembly as Obj}));

 // Persist a local, disabled-by-default catalogue snapshot per registered assembly.
 // Only a new assembly, metadata revision or explicit refresh reads the central catalogue. Preferences
 // and immutable generated orders are independent of the snapshot.
 type Candidate=Awaited<ReturnType<typeof readCandidateActivityIndex>>[number];
 const snapshotPath=(id:string)=>root(ctx)+'/maintenance_pm_local_catalogues/'+createHash('sha256').update(id).digest('hex');
 // Library-linked snapshots follow the active engineering library release, so an approved library change refreshes them.
 const libraryRelease=refs.some(r=>r.reference.source==='ael')?await activeEngineeringRelease():'';
 // Library-linked snapshots refresh when the library release changes; anything else is not catalogue-backed.
 const refKey=(r:Obj)=>r.source==='ael'?['ael',str(r.assemblyCode),libraryRelease].join('|'):'unlinked';
 const snapshotDocs=saving||importSet.size||bootstrap?await Promise.all(refs.map(r=>getDoc(snapshotPath(r.assemblyId)))):await listDocs(root(ctx)+'/maintenance_pm_local_catalogues');
 const snapshots=new Map(snapshotDocs.filter(d=>!!d).map(d=>[str(d!.data.assemblyId),d!]));
 const refresh=b.refreshCatalogue===true&&!saving;
 const pending=refs.filter(r=>{const d=snapshots.get(r.assemblyId);return !d||d.data.referenceKey!==refKey(r.reference)||d.data.sourceVersion!==ASSET_PM_SCHEMA_VERSION||!Array.isArray(d.data.items)||(refresh&&canAt(ctx,'MNT.admin',allowed.get(r.assemblyId)!.hierarchy.map(n=>n.id),s));});
 // The initial local-only response never blocks on the central catalogue. The client requests only missing assemblies in bounded batches.
 const missing=b.localOnly===true&&!saving?[]:pending;
 // Never surface stale safety data while a local-only request awaits the new release.
 const missingIds=new Set(pending.map(r=>r.assemblyId));
 const isPm=(a:Candidate)=>/^preventive(?: maintenance)?(?:\s*\(pm\))?$/i.test(a.category.trim())||a.category.trim().toUpperCase()==='PM'||['PM','MT02'].includes(a.categoryCode.toUpperCase());
 const imported=missing.length?(await readCandidateActivityIndex(missing)).filter(isPm):[];
 const byAssembly=new Map<string,Candidate[]>();for(const a of imported){const items=byAssembly.get(a.assemblyId)||[];items.push(a);byAssembly.set(a.assemblyId,items);}
 // No catalogue activation or execution authorization is created by localization.
 for(let i=0;i<missing.length;i+=8)await Promise.all(missing.slice(i,i+8).map(async r=>{
  const path=allowed.get(r.assemblyId)!.hierarchy.map(n=>n.id);
  // This is a system-derived, disabled-by-default cache, not a user schedule edit. Authorized scoped readers may initialize it.
  if(!canAt(ctx,'MNT.view',path,s))throw new HttpError(403,'Maintenance view permission required for catalogue localization.');
  const old=snapshots.get(r.assemblyId),items=byAssembly.get(r.assemblyId)||[];
  const data={assemblyId:r.assemblyId,referenceKey:refKey(r.reference),sourceVersion:ASSET_PM_SCHEMA_VERSION,items,localizedAt:nowIso(),localizedBy:ctx.uid,executionAuthorized:false};
  if(Buffer.byteLength(JSON.stringify(data),'utf8')>650000)throw new HttpError(413,'Assembly PM catalogue is too large for local storage: '+r.assemblyName);
  if(!await writeDoc(snapshotPath(r.assemblyId),data,old?{updateTime:old.updateTime}:{exists:false})){const current=await getDoc(snapshotPath(r.assemblyId));if(!current||current.data.referenceKey!==refKey(r.reference)||current.data.sourceVersion!==ASSET_PM_SCHEMA_VERSION||!Array.isArray(current.data.items))throw new HttpError(409,'Local catalogue changed; reload the schedule list.');}
 }));
 const candidates:Candidate[]=[...refs.filter(r=>!missingIds.has(r.assemblyId)).flatMap(r=>(snapshots.get(r.assemblyId)?.data.items as Candidate[]||[])),...imported];

 const scopedBatch=bootstrap||importSet.size>0||saving;
 const scopedIds=[...allowed.keys()];
 const scopedDocs=(collection:string,field:string)=>scopedBatch?(scopedIds.length?runQuery({from:[{collectionId:collection}],where:fieldIn(field,scopedIds)},root(ctx)):Promise.resolve([])):listDocs(root(ctx)+'/'+collection);
 const localActivityDocs=scopedBatch?Promise.all(scopedIds.map(id=>getDoc(root(ctx)+'/assembly_activities/'+id))).then(docs=>docs.filter((d):d is NonNullable<typeof d>=>!!d)):listDocs(root(ctx)+'/assembly_activities');
 const [skillDoc,siteEdits,localDocs,preferences,subcategories,frequencyMaster,operational]=await Promise.all([getDoc('module_workspaces/HRM/metadata/skillsMaster'),scopedDocs('site_catalogue_activities','assemblyId'),localActivityDocs,scopedDocs('maintenance_pm_asset_preferences','assemblyId'),references('pmActivities',true),references('maintenanceFrequencies',true),scopedDocs('maintenance_pm_schedules','nodeId')]);
 const liveSkills=Array.isArray(skillDoc?.data.items)?skillDoc.data.items.filter(isObj).filter(x=>x.active!==false&&x.selectable!==false):[];
 const skillNames=new Map(liveSkills.map(x=>[str(x.code),str(x.label)||str(x.code)]));
 const edits=new Map(siteEdits.filter(d=>allowed.has(str(d.data.assemblyId))).map(d=>[str(d.data.assemblyId)+'|'+str(d.data.activityCode),d.data]));
 const pref=new Map(preferences.filter(d=>allowed.has(str(d.data.assemblyId))).map(d=>[str(d.data.assemblyId)+'|'+str(d.data.activityCode),d.data]));
 const local=localDocs.filter(d=>allowed.has(d.id)).flatMap(d=>(Array.isArray(d.data.items)?d.data.items.filter(isObj):[]).filter(a=>a.type==='PM').map(a=>{
 const code=str(a.id),sub=str(a.subcategory)||str(a.category),frequencyCode=str(a.frequency);
 return {id:d.id+'|'+code,assemblyId:d.id,assemblyName:allowed.get(d.id)?.hierarchy.at(-1)?.label||d.id,activityCode:code,name:str(a.name),categoryCode:'PM',subcategoryCode:sub,category:'Preventive maintenance',subcategory:subcategories.find(x=>x.code===sub)?.label||sub,disciplineCode:str(a.disciplineCode),skillCodes:Array.isArray(a.skills)?a.skills.map(str):[],frequency:catalogueFrequency({...a,frequencyCode,maintenanceSubcategoryCode:sub}),frequencyLabel:frequencyMaster.find(x=>x.code===frequencyCode)?.label||frequencyCode,duration:Number(a.duration)*(a.durationUnit==='DUR-001'?1:a.durationUnit==='DUR-002'?60:a.durationUnit==='DUR-003'?1440:0),localActivity:true};
 }));
 const candidateIds=new Set(candidates.map(a=>a.id));
 const sources=[...candidates.map(a=>({...a,localActivity:false})),...local.filter(a=>!candidateIds.has(a.id))];
 if(saving){
 const source=sources.find(a=>a.assemblyId===target&&a.activityCode===activityCode);
 if(!source)throw new HttpError(404,'Preventive activity not found at this assembly.');
 const loc=await permitted(target,'MNT.admin');
 return withLock(ctx.orgId,'maintenance_pm_lifecycle',async()=>{
 const p=root(ctx)+'/maintenance_pm_asset_preferences/'+createHash('sha256').update(source.id).digest('hex'),old=await getDoc(p),version=Number(old?.data.version)||0;
 if(Number(b.version)!==version)throw new HttpError(409,'Schedule preference changed. Reload.');
 if(typeof b.included!=='boolean')throw new HttpError(400,'Choose whether to include this activity.');
 const sourceRequirements=normalizeDisciplineRequirements('disciplineRequirements' in source?source.disciplineRequirements:[source.disciplineCode]);
 const disciplineRequirements=normalizeDisciplineRequirements(Array.isArray(b.disciplineRequirements)?b.disciplineRequirements:sourceRequirements);
 const discipline=primaryDiscipline(disciplineRequirements,str(b.disciplineCode)||source.disciplineCode),unit=str(b.frequencyUnit),count=Number(b.frequency);
 const activeDisciplines=await references('disciplines');
 if(disciplineRequirements.some(r=>!activeDisciplines.some(d=>d.code===r.code)))throw new HttpError(400,'Choose active individual discipline references.');
 if(b.included&&!discipline)throw new HttpError(400,'Select at least one mandatory discipline.');
 if(unit.length>32||discipline.length>128||unit&&(!Number.isSafeInteger(count)||count<1||count>1000000))throw new HttpError(400,'Invalid frequency or discipline.');
 if(b.included&&unit)check(()=>validateFrequency(unit,count));
 if(b.included&&discipline&&!(await references('disciplines')).some(d=>d.code===discipline))throw new HttpError(400,'Select an active discipline.');
 await pmAuthorize(ctx,'schedule',loc.path,true);
 const sid=createHash('sha256').update('asset-pm:'+source.id).digest('hex').slice(0,32),sp=schedules(ctx)+'/'+sid,existing=await getDoc(sp),cfg=await config(ctx);
 const selectedSkills=Array.isArray(b.skillCodes)?[...new Set(b.skillCodes.map(str).filter(Boolean))]:reconcileLiveSkills(source.skillCodes,liveSkills).codes;
 if(selectedSkills.length>100||b.included&&selectedSkills.some(code=>!skillNames.has(code)))throw new HttpError(400,'Choose valid active HR skills.');
 const modeCode=str(b.activityModeCode)|| (str(b.pmActivityMode)==='execute'?'do':str(b.pmActivityMode));
 if(modeCode&&!['check','do','check_do'].includes(modeCode))throw new HttpError(400,'Invalid activity mode.');
 const requiresIntervalEvidence=('statutoryInspectionCode' in source&&!!str(source.statutoryInspectionCode))||source.subcategoryCode==='MT02.05'||(isObj(source.frequency)&&source.frequency.planningOnly===true)||!source.frequency;
 const recurrenceConfirmed=b.recurrenceConfirmed===true||b.recurrenceConfirmed!==false&&(old?.data.recurrenceConfirmed===true&&str(old.data.frequencyUnit)===unit&&Number(old.data.frequency)===count||existing?.data.frequencyUnit===unit&&Number(existing?.data.frequency)===count&&!!existing);
 if(b.included&&'recurrence' in source&&isObj(source.recurrence)&&['event','cycle'].includes(str(source.recurrence.kind))&&(!unit||!recurrenceConfirmed)){
  throw new HttpError(400,source.frequencyLabel+' is a catalogue trigger. Keep the schedule disabled or confirm a separate site-supported interval.');
 }
 if(b.included&&requiresIntervalEvidence&&(!unit||!recurrenceConfirmed))throw new HttpError(400,'Actual intervention interval is not established. The catalogue cadence is for planning or compliance follow-up only; record the applicable OEM, condition or statutory recurrence before enabling.');
 const data={pmSchemaVersion:ASSET_PM_SCHEMA_VERSION,assemblyId:target,activityCode,included:b.included,requestedEnabled:false,recurrenceConfirmed:!!recurrenceConfirmed,skillCodes:selectedSkills,frequencyUnit:unit,frequency:unit?count:null,cycleLength:unit?count:null,activityModeCode:modeCode,disciplineRequirements,disciplineCode:discipline,riskLevelCode:str(b.riskLevelCode),machineState:str(b.machineState),pmActivityMode:str(b.pmActivityMode),anchor:str(b.anchor),endState:str(b.endState),shiftStarts:Array.isArray(b.shiftStarts)?b.shiftStarts.map(str):[],answers:taskDecisionPath((isObj(b.answers)?Object.fromEntries(Object.entries(b.answers).filter(([,v])=>v==='yes'||v==='no')):{}) as Record<string,string>).answers,version:version+1,updatedAt:nowIso(),updatedBy:ctx.uid};
 const writes:Parameters<typeof commitChecked>[0]=[{path:p,data,precondition:old?{updateTime:old.updateTime}:{exists:false}},{path:p+'/versions/'+String(version+1),data:{before:old?.data||{},after:data},precondition:{exists:false}}];
 // A disabled catalogue row is adopted by reference; it has no occurrence stream until explicitly enabled.
 if(b.included===true||existing){
  const prev=existing?.data,operation=b.included===true?'activate':'deactivate';
  let definition:Obj|null=null;
  if(b.included===true){
   const selectedUnit=unit||str(source.frequency?.unit),selectedCount=unit?count:Number(source.frequency?.cycleLength),selectedDiscipline=discipline;
   const riskLevelCode=str(b.riskLevelCode),machineState=str(b.machineState),pmActivityMode=modeCode==='check'?'check':modeCode?'execute':'',anchor=str(b.anchor)||cfg.today;
   const activity=str(source.subcategoryCode),endState=str(b.endState).trim();
   check(()=>{validateFrequency(selectedUnit,selectedCount);civilDate(anchor);if(anchor<cfg.today&&anchor!==existing?.data.anchor)throw Error('Choose today or a future first due date');});
   if(!['run','non_run'].includes(machineState)||!['check','execute'].includes(pmActivityMode)||!endState||endState.length>300)throw new HttpError(400,'Confirm machine state, activity mode and expected end state.');
   const [units,modes,machineDoc]=await Promise.all([references('pmFrequencyUnits'),references('pmActivityModes'),getDoc('module_workspaces/SAF/metadata/pmMachineStates')]);
   const machineOptions=Array.isArray(machineDoc?.data.items)?machineDoc.data.items.filter(isObj):DEFAULT_MODULE_METADATA.SAF.find(x=>x.key==='pmMachineStates')?.items||[];
   if(!units.some(x=>x.code===selectedUnit)||!modes.some(x=>x.code===modeCode)||!machineOptions.some(x=>x.code===machineState&&x.active!==false&&x.selectable!==false))throw new HttpError(400,'Select active controlled recurrence, activity mode and machine state references.');
   if(riskLevelCode==='RIS-006'||!(await references('disciplines')).some(d=>d.code===selectedDiscipline)||!(await references('riskLevels')).some(d=>d.code===riskLevelCode))throw new HttpError(400,'Select an active discipline and risk level.');
   const reference=source.localActivity?null:isObj(loc.n.data.catalogueAssembly)?loc.n.data.catalogueAssembly:null;
   if(!source.localActivity&&!reference)throw new HttpError(409,'Assembly catalogue reference is unavailable.');
   const site=await readSiteCatalogueActivity(ctx,target,reference,activityCode);
   const detail=reference?await readCandidateActivityDetail(reference,activityCode):null;
   const taskRows:Obj[]=site.tasks.filter(isObj);
   const isolationBlock=detail&&catalogueIsolationBlock(detail.activity,taskRows);
   if(isolationBlock)throw new HttpError(400,isolationBlock);
   const tasks=taskRows.filter(t=>str(t.name)&&Number.isFinite(Number(t.duration))&&Number(t.duration)>0);
   if(!tasks.length||tasks.length!==site.tasks.length)throw new HttpError(400,'Configure positive durations for every activity task before enabling.');
   const requiredByTasks=normalizeDisciplineRequirements(tasks.flatMap(t=>Array.isArray(t.disciplineRequirements)?t.disciplineRequirements:[]));
   if(requiredByTasks.some(r=>r.requirement==='M'&&!disciplineRequirements.some(d=>d.code===r.code&&d.requirement==='M')))throw new HttpError(400,'Include all mandatory disciplines from the activity tasks.');
   const skills=[...new Set([...selectedSkills,...tasks.flatMap(t=>Array.isArray(t.requiredSkills)?t.requiredSkills.map(str):[])])];
   if(skills.some(code=>!skillNames.has(code)))throw new HttpError(400,'Task skills must resolve to active HR skills.');
   if(!skills.length||skills.some(code=>!skillNames.has(code)))throw new HttpError(400,'Complete valid HR skill references for this activity.');
   const rawAnswers=isObj(b.answers)?b.answers:{},answers=Object.fromEntries(Object.entries(rawAnswers).filter(([,v])=>v==='yes'||v==='no')) as Record<string,string>;
   let screening=taskDecisionPath(answers);
   let safetyAnswersSource='site';
   if(!screening.decision.code){
    const proposals=tasks.map(t=>{const tree=isObj(t.decisionTree)?t.decisionTree:{},draft=isObj(tree.draftReview)?tree.draftReview:{};const path=taskDecisionPath((isObj(draft.proposedAnswers)?draft.proposedAnswers:{}) as Record<string,string>);return {path,valid:!!path.decision.code&&path.decision.code===str(draft.proposedClassCode)&&['AC01','AC03'].includes(path.decision.code)&&!path.decision.exception&&!(Array.isArray(draft.additionalClassCodes)&&draft.additionalClassCodes.length)};});
    const first=proposals[0];
    if(!first||!proposals.every(p=>p.valid&&JSON.stringify(p.path.answers)===JSON.stringify(first.path.answers)))throw new HttpError(400,'Safety classification unavailable or task controls differ. Enablement requires a compatible activity safety path; individual task recommendations remain available in the activity details.');
    screening=first.path;safetyAnswersSource='catalogue_proposal';
   }
   if(machineState==='run'&&(screening.decision.code!=='AC01'||screening.decision.exception))throw new HttpError(400,'Running state conflicts with the selected safety classification.');
   const {issue,...requirements}=detail?pmSafetyRequirements(detail.activity,screening.decision.code,tasks):
    {issue:'',additionalClasses:[],classCodes:[screening.decision.code],permitCodes:[]};
   if(issue)throw new HttpError(400,issue);
   const snapshot={pmSchemaVersion:ASSET_PM_SCHEMA_VERSION,sourceRecurrence:detail?.activity.recurrence??null,activityModeCode:modeCode,disciplineRequirements,suggestedEnergySourceCodes:'energySourceCodes' in source&&Array.isArray(source.energySourceCodes)?source.energySourceCodes.map(str):[],name:site.name,description:site.description,expectedEndState:endState,expectedOutcomes:[endState],skillCodes:skills,subtasks:tasks.map(t=>({name:str(t.name)+(str(t.instructions)?' — '+str(t.instructions):''),estimatedMinutes:Number(t.duration),skillCodes:Array.isArray(t.requiredSkills)?t.requiredSkills.map(str):[],disciplineRequirements:normalizeDisciplineRequirements(t.disciplineRequirements)})),durationMinutes:tasks.reduce((sum,t)=>sum+Number(t.duration),0),answers:screening.answers,safetyAnswersSource,taskClassification:{recommendedPrimaryClassCode:screening.decision.code,authorizationGranted:false},executor:'Multi-disciplinary team',...requirements,assetTaskRisks:tasks.map(t=>({id:str(t.id),permitCodes:Array.isArray(t.permitCodes)?t.permitCodes.map(str):[],disciplineRequirements:normalizeDisciplineRequirements(t.disciplineRequirements),risks:t.risks,decisionTree:t.decisionTree??null})),sourceActivity:detail?.activity||null,siteRevision:site.revision,siteId:loc.siteId,equipmentId:loc.equipmentId,assemblyId:target,activityCode,categoryCode:source.categoryCode,subcategoryCode:activity,subcategoryLabel:source.subcategory,familyCode:activity,version:1,executionAuthorized:false,siteRiskReviewRequired:true};
   const code='ASSET-PM-'+createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'),releaseId='asset-pm-v1',tp=root(ctx)+'/maintenance_pm_asset_tasks/'+code;
   const savedTask=await getDoc(tp);
   if(!savedTask)writes.push({path:tp,data:{...snapshot,code,releaseId},precondition:{exists:false}});
   const meter=selectedUnit==='operating_hour'?await getDoc(root(ctx)+'/maintenance_pm_meters/'+loc.equipmentId):null;
   if(selectedUnit==='operating_hour'&&(!meter||typeof meter.data.total!=='number'))throw new HttpError(409,'Record the equipment operating-hour meter first.');
   let shiftStarts:string[]=[];if(selectedUnit==='shift')check(()=>{shiftStarts=normalizedShiftStarts(b.shiftStarts);});
   definition={pmSchemaVersion:ASSET_PM_SCHEMA_VERSION,activityModeCode:modeCode,cycleLength:selectedCount,nodeId:target,path:loc.path,siteId:loc.siteId,equipmentId:loc.equipmentId,equipmentNumber:loc.equipmentNumber,maintenanceTypeCode:'MAI-001',riskLevelCode,discipline:prev?.discipline==='DIS-066'?'DIS-066':selectedDiscipline,disciplineRequirements,activity,activityCategory:source.categoryCode,activityLabel:source.subcategory,taskCode:code,releaseId,taskVersion:1,taskName:site.name,skillCodes:skills,durationMinutes:snapshot.durationMinutes,frequencyUnit:selectedUnit,frequency:selectedCount,anchor,machineState,pmActivityMode,endState,shiftStarts,anchorMode:'calendar',triggerMode:'calendar',triggerRules:[],allowSharedExecution:false,...(meter?{meterBaseline:Number(meter.data.total)}:{}),catalogueBacked:true,assetActivityReference:{assemblyId:target,activityCode,localActivity:source.localActivity,catalogueReference:reference},status:'draft',createdAt:str(prev?.createdAt)||nowIso(),createdBy:str(prev?.createdBy)||ctx.uid,updatedAt:nowIso(),updatedBy:ctx.uid,version:(Number(prev?.version)||0)+1};
   if(prev){
    const evidence=(await Promise.all([listDocs(root(ctx)+'/maintenance_pm_batches'),listDocs(root(ctx)+'/maintenance_pm_expectations')])).flat().filter(x=>x.data.scheduleId===sid);
    const unchanged=['taskCode','frequencyUnit','frequency','activityModeCode','discipline','activity','machineState','pmActivityMode','riskLevelCode','endState','anchor'].every(k=>prev[k]===definition![k])&&JSON.stringify(prev.shiftStarts||[])===JSON.stringify(definition.shiftStarts||[])&&JSON.stringify(prev.disciplineRequirements||[])===JSON.stringify(definition.disciplineRequirements||[]);
    if(unchanged)definition=null;
    else if(evidence.length||prev.effectiveFrom){
     if(!fixedCalendarRevision(prev)||!fixedCalendarRevision(definition)||prev.discipline!==definition.discipline||prev.activity!==definition.activity)throw new HttpError(409,'Existing work requires controlled revision of the schedule identity or meter rule.');
     const boundary=addDays(weeklyWindow(cfg.today,cfg.firstDay,cfg.maturityDays,'').start,7);
     if(str(prev.effectiveFrom)>cfg.today||evidence.some(x=>str(x.data.weekStart)>=boundary)||appendDefinitionHistory(prev).length>=30)throw new HttpError(409,'Future work or a pending revision exists. Reconcile it before changing this schedule.');
     if(anchor>boundary)throw new HttpError(400,'Choose a first due date no later than the next maintenance week.');
     definition.effectiveFrom=boundary;definition.revisionReason='Site asset PM schedule revision';definition.priorDefinitions=appendDefinitionHistory(prev);
    }
   }
   if(definition)writes.push({path:sp,data:definition,precondition:existing?{updateTime:existing.updateTime}:{exists:false}},{path:sp+'/versions/'+String(definition.version),data:{before:prev||{},after:definition,at:nowIso(),by:ctx.uid},precondition:{exists:false}});
  }
  const current=definition||prev!;
  const selected:Scope={nodeId:target,discipline:str(current.discipline),activity:str(current.activity),taskId:sid};
  const pp=policyCol(ctx)+'/'+policyId(selected),policy=await getDoc(pp),prior=policy?asPolicy(policy):{...selected,version:0};
  await pmAuthorize(ctx,'lifecycle',loc.path,true);
  const next=transition(prior,operation,nowIso(),cfg.today,operation==='activate'?'Site enabled asset PM schedule':'Site disabled asset PM schedule');
  if(prior.state!==next.state||!prior.activatedAt&&operation==='activate')writes.push({path:pp,data:next,precondition:policy?{updateTime:policy.updateTime}:{exists:false}},{path:pp+'/versions/'+String(next.version),data:{before:prior,after:next,operation,at:nowIso(),by:ctx.uid},precondition:{exists:false}});
 }
 if(!await commitChecked(writes))throw new HttpError(409,'Schedule changed. Reload.');
 await record(ctx,'asset_preference.save',source.id,b.included?'Site enabled asset PM schedule; work release still subject to planning and Safety.':'Site disabled asset PM schedule; history retained.');
 return {ok:true,version:version+1};
 });
 }
 const operationalById=new Map(operational.filter(d=>Array.isArray(d.data.path)&&canAt(ctx,'MNT.view',d.data.path.map(str),s)).map(d=>[d.id,d.data]));
 return {localizedAssemblies:refs.length-pending.length+missing.length,importedAssemblies:missing.length,pendingAssemblyIds:b.localOnly===true?pending.map(r=>r.assemblyId):[],remainingLocalAssemblyIds,items:sources.map(a=>{const edit=edits.get(a.id),p=pref.get(a.id),scheduleId=createHash('sha256').update('asset-pm:'+a.id).digest('hex').slice(0,32),stored=operationalById.get(scheduleId);const requested=Array.isArray(p?.skillCodes)&&p.skillCodes.length?p.skillCodes.map(str):a.skillCodes;const mapped=reconcileLiveSkills(requested,liveSkills);const inherited=reconcileLiveSkills(a.skillCodes,liveSkills);const skills=mapped.codes.length?mapped.codes:inherited.codes;return {...a,unmappedSkillReferences:[...new Set([...mapped.unmapped,...('unmappedSkillReferences' in a?a.unmappedSkillReferences:[])])],skills:skills.map(code=>({code,label:skillNames.get(code)||code,category:str(liveSkills.find(s=>s.code===code)?.category),subcategory:str(liveSkills.find(s=>s.code===code)?.subcategory)})),name:str(edit?.name)||a.name,hierarchy:allowed.get(a.assemblyId)?.hierarchy||[],duration:edit&&Array.isArray(edit.tasks)?edit.tasks.filter(isObj).reduce((sum,t)=>sum+(Number(t.duration)||0),0):a.duration,disciplineRequirements:resolveLegacyDisciplineRequirements(Array.isArray(p?.disciplineRequirements)&&p.disciplineRequirements.length?p.disciplineRequirements:('disciplineRequirements' in a?a.disciplineRequirements:undefined),str(p?.disciplineCode)||a.disciplineCode,'disciplineRequirements' in a?a.disciplineRequirements:[]),disciplineCode:primaryDiscipline(normalizeDisciplineRequirements(Array.isArray(p?.disciplineRequirements)&&p.disciplineRequirements.length?p.disciplineRequirements:'disciplineRequirements' in a?a.disciplineRequirements:[a.disciplineCode]),str(p?.disciplineCode)||a.disciplineCode),frequencyOverride:str(p?.frequencyUnit)?{unit:str(p?.frequencyUnit),cycleLength:Number(p?.frequency)}:null,included:p?.included===true&&!!stored,requestedEnabled:p?.requestedEnabled===true,recurrenceConfirmed:p?.recurrenceConfirmed===true||!!stored&&str(stored.frequencyUnit)===str(p?.frequencyUnit)&&Number(stored.frequency)===Number(p?.frequency),siteAnswersConfirmed:isObj(p?.answers)&&!!taskDecisionPath(p.answers as Record<string,string>).decision.code,scheduleId,stored:!!stored,settings:{riskLevelCode:str(p?.riskLevelCode)||('riskLevelCode' in a?str(a.riskLevelCode):''),activityModeCode:str(p?.activityModeCode)||('activityModeCode' in a?str(a.activityModeCode):''),machineState:str(p?.machineState)||('machineState' in a?str(a.machineState):''),pmActivityMode:str(p?.pmActivityMode)||('pmActivityMode' in a?str(a.pmActivityMode):''),anchor:str(p?.anchor),endState:str(p?.endState)||str(edit?.expectedEndState)||('expectedEndState' in a?str(a.expectedEndState):''),shiftStarts:Array.isArray(p?.shiftStarts)?p.shiftStarts:[],answers:isObj(p?.answers)&&Object.keys(p.answers).length?p.answers:'decisionTree' in a&&isObj(a.decisionTree)&&isObj(a.decisionTree.answers)?a.decisionTree.answers:{}},taskCode:str(stored?.taskCode),equipmentId:str(stored?.equipmentId),version:Number(p?.version)||0};}),skillOptions:liveSkills.map(s=>({code:str(s.code),label:str(s.label)||str(s.code),category:str(s.category),subcategory:str(s.subcategory)})),machineStates:(await getDoc('module_workspaces/SAF/metadata/pmMachineStates'))?.data.items||DEFAULT_MODULE_METADATA.SAF.find(x=>x.key==='pmMachineStates')?.items||[],activityModes:await references('pmActivityModes',true),frequencyUnits:await references('pmFrequencyUnits',true),canEdit:await pmEditable(ctx,'schedule')};
 }
 const visible=(await listDocs(schedules(ctx))).filter(d=>Array.isArray(d.data.path)&&canAt(ctx,'MNT.view',d.data.path.map(str),s));
 const keys=new Set(visible.flatMap(d=>scopesFor(asSchedule(d)).map(scopeKey)));
 const policies=(await listDocs(policyCol(ctx))).map(asPolicy).filter(p=>keys.has(scopeKey(p)));
 const current=await config(ctx);
 const used=new Set((await Promise.all([listDocs(root(ctx)+'/maintenance_pm_batches'),listDocs(root(ctx)+'/maintenance_pm_expectations')])).flat().map(d=>str(d.data.scheduleId)));
 const drafts=visible.map(d=>({...d.data,id:d.id,definitionAnchor:str(d.data.anchor),definitionEditable:!used.has(d.id)&&!d.data.effectiveFrom,revisionEligible:fixedCalendarRevision(d.data),...effectiveSchedule(asSchedule(d),policies,current.today)}));
 return {nodes:list,drafts,policies,disciplines:await references('disciplines',true),activities:[...await references('pmActivities',true),...await references('amActivities',true)],pmActivities:await references('pmActivities',true),amActivities:await references('amActivities',true),riskLevels:await references('riskLevels',true),maintenanceTypes:(await references('maintenanceTypes',true)).filter(x=>['MAI-001','MAI-005'].includes(x.code)),editable:await pmEditable(ctx,'schedule')||await pmEditable(ctx,'lifecycle'),scheduleEditable:await pmEditable(ctx,'schedule'),lifecycleEditable:await pmEditable(ctx,'lifecycle'),testMode:ctx.testMode===true,canTestCleanup:ctx.role==='org_super_admin'&&ctx.testMode===true};
 })]
};
