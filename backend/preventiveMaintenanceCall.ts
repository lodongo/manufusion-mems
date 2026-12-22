import {getDoc,listDocs,commitChecked,str,isObj,nowIso,HttpError,type Obj,type Plain} from './core';
import {withLock} from './finCore';
import {nextOrgCounter} from './positions';
import {defaultMaintenanceGovernance,readMaintenancePolicySnapshot,maintenanceActivationBlockers} from './maintenanceGovernancePolicy';
import {resolveMaintenanceEquipmentAsset} from './maintenanceAssetLink';
import {activeWorkGroupPath} from './maintenanceWorkGroupPolicy';
import {genericTaskForSite} from './maintenanceTaskCatalogue';
import {newExpectedDates} from './maintenanceExpectedDates';
import {stageApprovalPending} from './maintenanceStageApproval';
import {weeklyWindow,manualPmWeekAllowed} from './preventiveMaintenanceCore';
import {pmGenerationContext,pmCandidate,pmCarryCandidate} from './preventiveMaintenanceGenerationService';
import {pmWindowId,orderGroups,groupingKey,dedupKey,chunk,sharedPriority,fairCallGroups} from './preventiveMaintenanceCallCore';
import {pmOrderTitle,pmBundleBounds,periodForUnit} from './preventiveMaintenanceIssueCore';
import type {Occurrence} from './preventiveMaintenanceGeneration';
import {DEFAULT_MODULE_METADATA} from './moduleDefaults';
const root=(id:string)=>'organizations/'+id;
const arr=(v:unknown):Obj[]=>Array.isArray(v)?v.filter(isObj):[];
const texts=(v:unknown):string[]=>Array.isArray(v)?v.map(str).filter(Boolean):[];
const obj=(v:unknown):Obj=>isObj(v)?v:{};
async function meta(key:string,code:string,titleOnlyFallback?:string){const doc=await getDoc('module_workspaces/MNT/metadata/'+key);const items=Array.isArray(doc?.data.items)?arr(doc.data.items):DEFAULT_MODULE_METADATA.MNT.find(x=>x.key===key)?.items||[];const row=items.find(x=>x.code===code&&x.active!==false&&x.selectable!==false);if(!row){if(titleOnlyFallback!==undefined)return titleOnlyFallback;throw Error('Active maintenance metadata required: '+key+' '+code);}return str(row.label);}
export async function callPmWeek(orgId:string,week:string,mode:'manual'|'automatic',actor:string,deadline=Date.now()+40000,authorize?:()=>Promise<void>){
 return withLock(orgId,'maintenance_pm_lifecycle',async()=>{
 const c=await pmGenerationContext(orgId),w=weeklyWindow(week,c.firstDay,c.maturityDays,'');
 if(!(mode==='manual'&&week===c.current)&&c.calling!==mode)throw new HttpError(409,'PM setup is configured for '+c.calling+' calling');
 if(!manualPmWeekAllowed(c.today,week,c.firstDay,c.maturityDays,mode,c.calling))throw new HttpError(409,'Choose the current maintenance week for manual calling, or the matured next maintenance week.');
 if(authorize)await authorize();
 const base=root(orgId),[batches,assets,groups,gov,orders]=await Promise.all([listDocs(base+'/maintenance_pm_batches'),listDocs(base+'/assets'),getDoc(activeWorkGroupPath(orgId)),getDoc(base+'/maintenance_governance_settings/active'),listDocs(base+'/work_orders')]);
 const governance=gov?readMaintenancePolicySnapshot(gov.data):{version:0,activatedAt:nowIso(),policy:defaultMaintenanceGovernance()};
 if(!governance||maintenanceActivationBlockers(governance.policy).length)throw new HttpError(409,'Active maintenance governance is invalid');
 const activeGroups=arr(groups?.data.groups);
 const result={called:0,orders:0,blocked:0,complete:true,errors:[] as {batchId:string;reason:string}[]};

 const staged=batches.filter(b=>b.data.weekStart===week&&b.data.status==='staged').sort((a,b)=>sharedPriority(a,b,c.sharedExecutionPriority));
 const groupsByKey=new Map<string,typeof staged>();
 for(const b of staged){const k=['hour','shift','day'].includes(str(b.data.frequencyUnit))?b.id:groupingKey(b.data,c.consolidation,b.id),g=groupsByKey.get(k)||[];g.push(b);groupsByKey.set(k,g);}
 for(const groupBatches of fairCallGroups([...groupsByKey.values()].flatMap(g=>chunk(g,6)))){
  if(Date.now()>deadline-3000){result.complete=false;break;}
  const successful=new Set<string>();
  try{
   const settled=await Promise.allSettled(groupBatches.map(async b=>{
   const d=c.schedules.find(s=>s.id===b.data.scheduleId);if(!d)throw Error('Schedule no longer exists');
   const p=b.data.kind==='carry_forward'?pmCarryCandidate(c,d,week,batches,orders):pmCandidate(c,d,week);if(!p)throw Error('Carry-forward source no longer eligible or schedule changed; reconcile before calling');if(!p.eligible)throw Error(p.blocker||'Schedule is not eligible');
   const oldOccurrences=arr(b.data.occurrences);if(JSON.stringify(oldOccurrences.map(o=>[str(o.id),str(o.scheduledStart),str(o.scheduledEnd)]))!==JSON.stringify(p.occurrences.map(o=>[o.id,o.scheduledStart,o.scheduledEnd]))||b.id!==p.id||(str(b.data.anchorMode)||'calendar')!==p.anchorMode||(str(b.data.triggerMode)||'calendar')!==p.triggerMode||JSON.stringify(b.data.triggerRules||[])!==JSON.stringify(p.triggerRules)||b.data.anchor!==p.anchor||Boolean(b.data.allowSharedExecution)!==p.allowSharedExecution||(str(b.data.maintenanceTypeCode)||'MAI-001')!==p.maintenanceTypeCode||str(b.data.riskLevelCode)!==p.riskLevelCode||b.data.machineState!==p.machineState||str(b.data.pmActivityMode)!==p.pmActivityMode||b.data.taskVersion!==p.taskVersion||b.data.timeZone!==p.timeZone||b.data.releaseId!==p.releaseId||b.data.taskCode!==p.taskCode||b.data.windowKey!==p.windowKey||JSON.stringify(b.data.path)!==JSON.stringify(p.path))throw Error('Staged snapshot changed; reconcile before calling');
   const equipment=c.nodeMap.get(p.equipmentId),assembly=p.nodeId===p.equipmentId?undefined:c.nodeMap.get(p.nodeId);
   const costCenterId=p.path.find(n=>c.nodeMap.get(n)?.level==='cost_center')||'',siteId=p.path.find(n=>c.nodeMap.get(n)?.level==='site')||'',cc=c.nodeMap.get(costCenterId),site=c.nodeMap.get(siteId);
   if(!equipment||!cc||!site)throw Error('Equipment site or cost center not configured');
   const gs=activeGroups.filter(g=>texts(g.costCenterIds).includes(costCenterId));if(gs.length!==1)throw Error('Activate exactly one Work Group for this cost center');const group=gs[0];
   const assetTag=resolveMaintenanceEquipmentAsset(p.equipmentId,str(obj(equipment.attributes).assetTag),assets.map(a=>({id:a.id,status:str(a.data.status),workCenterId:str(a.data.workCenterId)})));
   const asset=assets.find(a=>a.id===assetTag)!;if(str(asset.data.siteId)&&asset.data.siteId!==siteId)throw Error('Linked asset belongs to another site');
   const task=await genericTaskForSite({orgId},siteId,p.releaseId,p.taskCode);if(Number(task.version)!==p.taskVersion)throw Error('Task revision changed; reconcile schedule before calling');if(p.releaseId==='asset-pm-v1'&&(task.equipmentId!==p.equipmentId||task.assemblyId!==p.nodeId))throw Error('Asset PM task snapshot does not match this assembly.');
   const typeLabel=await meta('maintenanceTypes',p.maintenanceTypeCode),disciplineLabel=await meta('disciplines',p.discipline),activityLabel=await meta(p.maintenanceTypeCode==='MAI-005'?'amActivities':'pmActivities',p.activity,str(task.subcategoryLabel)||(p.activity==='INSPECT'?'Inspection':p.activity||p.taskName));
   const windowId=pmWindowId(p.equipmentId,week),windowPath=base+'/maintenance_pm_windows/'+windowId,old=await getDoc(windowPath);
   if(old&&(old.data.weekStart!==week||old.data.equipmentId!==p.equipmentId||old.data.status!=='planning'))throw Error('Weekly maintenance window cannot accept orders');

    return {b,p,equipment,assembly,costCenterId,siteId,cc,site,group,assetTag,asset,task,typeLabel,disciplineLabel,activityLabel,windowId,windowPath,old};
   }));
   const prepared=settled.flatMap((r,i)=>{if(r.status==='fulfilled')return [r.value];result.blocked++;if(result.errors.length<30)result.errors.push({batchId:groupBatches[i].id,reason:r.reason instanceof Error?r.reason.message:'PM validation failed'});return [];});
   if(!prepared.length)continue;
   const first=prepared[0],{b,p,equipment,assembly,costCenterId,siteId,cc,site,group,assetTag,asset,typeLabel,disciplineLabel,windowId,windowPath,old}=first;
   if(prepared.some(x=>x.windowId!==windowId||x.assetTag!==assetTag||x.group.id!==group.id))throw Error('Consolidation scope changed; retry after reconciliation');
   const at=nowIso(),ids:string[]=[],writes:Parameters<typeof commitChecked>[0]=[],batchOrders=new Map<string,Set<string>>();
   type Entry={source:typeof first;occ:Occurrence;start:string;end:string};
   const byBounds=new Map<string,Entry[]>();
   for(const source of prepared)for(const occurrences of orderGroups(source.p.occurrences as Occurrence[]))for(const occ of occurrences){
    const fixed=source.b.data.kind!=='carry_forward'&&source.p.anchorMode==='calendar'&&source.p.triggerMode==='calendar'&&['hour','shift','day','week','month','year'].includes(source.p.frequencyUnit);
    const bounds=fixed?pmBundleBounds(occ,source.p.frequencyUnit,periodForUnit(c.bundlePeriods,source.p.frequencyUnit),w.start,w.end,true):{start:occ.scheduledStart,end:occ.scheduledEnd,key:occ.scheduledStart+'|'+occ.scheduledEnd+'|'+occ.id};
    const safetyKey=JSON.stringify([source.p.machineState,source.p.pmActivityMode,source.p.riskLevelCode,str(obj(source.task.taskClassification).recommendedPrimaryClassCode),texts(source.task.permitCodes).sort()]);
    const key=JSON.stringify([bounds.key,safetyKey,...(['hour','shift','day'].includes(source.p.frequencyUnit)?[source.b.id]:[])]),items=byBounds.get(key)||[];items.push({source,occ,start:bounds.start,end:bounds.end});byBounds.set(key,items);
   }
   for(const entries of byBounds.values())for(const portion of (['hour','shift','day'].includes(entries[0].source.p.frequencyUnit)?[entries]:chunk(entries,30))){
    const seq=await nextOrgCounter(orgId,'woSeq');if(seq>99999999)throw Error('Work order numbering exhausted');const code='WO'+String(seq).padStart(8,'0');ids.push(code);
    const start=portion[0].start,end=portion[0].end;
    const taskDrafts:Obj[]=[],pmOccurrences:Obj[]=[],duplicates=new Map<string,string>(),memberIds=new Set<string>();
    for(const {source,occ:o} of portion){
     const {p,task,assembly,b}=source;
     const k=p.frequencyUnit!=='day'&&periodForUnit(c.bundlePeriods,p.frequencyUnit)!=='separate'&&c.deduplicate&&p.anchorMode==='calendar'&&p.triggerMode==='calendar'&&p.frequencyUnit!=='operating_hour'&&p.allowSharedExecution&&b.data.allowSharedExecution===true&&b.data.kind!=='carry_forward'?dedupKey(p,o):o.id;
     const existing=duplicates.get(k),taskId=existing||o.id.slice(0,48);
     if(!existing){
    const subtasks=arr(task.subtasks),i=taskDrafts.length;taskDrafts.push(({id:taskId,code:'ASSMTASK_'+String(i+1),title:str(task.name),description:subtasks.map(t=>str(t.name)).join('\n')||str(task.name),subtasks:subtasks.map(t=>str(t.name)),subtaskDurations:subtasks.map(t=>Number(t.estimatedMinutes)/60),expectedOutcomes:texts(task.expectedOutcomes),catalogueReference:{releaseId:p.releaseId,taskCode:p.taskCode,familyCode:str(task.familyCode),categoryCode:str(task.categoryCode),subcategoryCode:str(task.subcategoryCode),version:p.taskVersion},disciplineCode:p.discipline,disciplineRequirements:p.disciplineRequirements.length?p.disciplineRequirements:arr(task.disciplineRequirements),resourceTypeCode:'',persons:1,hours:p.durationMinutes/60,rate:0,tools:'',toolRequirements:[],spares:[],services:[],risk:[],templateStatus:'pending_validation',internalRoles:[],internalRoleRequirements:[],skillCodes:texts(task.skillCodes),permitCodes:texts(task.permitCodes),pmActivityMode:p.pmActivityMode,pmCatalogueSafetyClass:str(obj(task.taskClassification).recommendedPrimaryClassCode),pmCatalogueSafetyAnswers:obj(task.answers),...(p.releaseId==='asset-pm-v1'?{assetTaskRisks:arr(task.assetTaskRisks),assetSuggestedEnergySourceCodes:texts(task.suggestedEnergySourceCodes),assetActivityCode:str(task.activityCode),assetSiteRiskReviewRequired:true}:{}),maintenanceTypeCode:p.maintenanceTypeCode,riskLevelCode:p.riskLevelCode,maintenanceTypeLabel:typeLabel,equipmentId:p.equipmentId,assemblyId:assembly?p.nodeId:'',completionCriteria:p.endState,instructions:'PM occurrence '+o.dueDate+(o.localTime?' '+o.localTime:'')+'; required machine state: '+p.machineState+'. Activity: '+(p.pmActivityMode||'unclassified')+'. Catalogue safety recommendation: '+(str(obj(task.taskClassification).recommendedPrimaryClassCode)||'review required')+'. Confirm personnel, task risks, isolation, applicable checkpoints and resources during planning.',assessmentSetup:{spares:false,services:false,tools:false,equipment:false}}));
      duplicates.set(k,taskId);
     }
     pmOccurrences.push({...o,taskId,batchId:b.id,scheduleId:p.scheduleId,taskCode:p.taskCode,releaseId:p.releaseId,version:p.taskVersion,requiredMachineState:p.machineState,pmActivityMode:p.pmActivityMode,maintenanceTypeCode:p.maintenanceTypeCode,riskLevelCode:p.riskLevelCode,endState:p.endState,...(existing?{sharedExecution:true}:{})});
     memberIds.add(b.id);const members=batchOrders.get(b.id)||new Set<string>();members.add(code);batchOrders.set(b.id,members);
    }
    if(JSON.stringify(taskDrafts).length>350000)throw Error('PM assessment scope too large; split frequency or catalogue task');
    const occurrences=portion.map(x=>x.occ);
    const data:Obj={code,wrCode:'',source:'preventive_maintenance',pmBatchId:portion[0].source.b.id,pmBatchIds:[...memberIds],pmCarryForward:portion.some(x=>x.source.b.data.kind==='carry_forward'),pmWindowId:windowId,pmWindowName:p.windowName,pmOccurrences:pmOccurrences as unknown as Plain,path:p.path,unitId:p.equipmentId,unitCode:str(equipment.code),unitName:str(equipment.name),assemblyId:assembly?p.nodeId:'',assemblyCode:str(assembly?.code),assemblyName:str(assembly?.name),costCenterId,costCenterCode:str(cc.code),costCenterName:str(cc.name),siteId,siteCode:str(site.code),siteName:str(site.name),assetTag,assetName:str(asset.data.name),assetClass:str(asset.data.className),workGroupId:str(group.id),workGroupCode:str(group.code),workGroupName:str(group.name),workGroupVersion:Number(group.version)||0,title:pmOrderTitle({disciplineCode:p.discipline,disciplineLabel,equipment:[str(equipment.code),str(equipment.name)].filter(Boolean).join(' '),activities:portion.map(x=>x.source.activityLabel),frequencies:portion.map(x=>({unit:x.source.p.frequencyUnit,interval:x.source.p.frequency})),weekStart:w.start,start,end}),description:'Scheduled preventive maintenance for '+p.windowName+'; '+occurrences.length+' occurrence(s).',disciplineCode:p.discipline,disciplineLabel,maintenanceTypeCode:p.maintenanceTypeCode,riskLevelCode:portion[0].source.p.riskLevelCode,maintenanceTypeLabel:typeLabel,maintenanceGovernance:governance as unknown as Plain,initialApprovalFacts:{maintenanceType:p.maintenanceTypeCode},executionMode:'confirmed_request',status:'planning',schemaVersion:2,...newExpectedDates(w.start,w.end),expectedDatesLockedAt:at,scheduledStart:start,scheduledEnd:end,initialScheduledStart:w.start,initialScheduledEnd:w.end,cycleAdmission:{startDay:c.firstDay,timeZone:c.zone,earliest:w.start,at,version:0},pmPlanningScope:{source:'published_catalogue',version:1,at,by:actor},assessmentTasks:taskDrafts as unknown as Plain,assessmentTasksVersion:1,assessmentTasksAt:at,assessmentTasksBy:actor,tasks:taskDrafts.map(t=>({id:t.id,description:t.description,disciplineCode:t.disciplineCode,resourceTypeCode:t.resourceTypeCode,persons:t.persons,hours:t.hours,rate:t.rate})) as unknown as Plain,taskPlanning:{},taskExecution:{},spares:[],services:[],sparesUsed:[],timeLogs:[],createdBy:actor,createdByName:mode==='automatic'?'PM automation':actor,createdAt:at,updatedAt:at,history:[{at,name:'PM schedule calling',action:'Catalogue scope created directly in planning',note:[...memberIds].join(', ')}],workflowCode:'WO060',workflowLabel:'Awaiting internal labour',workflowSince:at};
    if(stageApprovalPending(data,'before_assessment')){data.workflowCode='WO015';data.workflowLabel='Awaiting work order approval';}
    data.workflowTransitions=[{from:'',to:data.workflowCode,label:data.workflowLabel,at,by:actor,byName:'PM schedule calling',source:'preventive_maintenance'}];
    writes.push({path:base+'/work_orders/'+code,data,precondition:{exists:false}});
   }
   if(!ids.length)throw Error('No occurrences to call');
   writes.push({path:windowPath,data:{...old?.data,id:windowId,model:'pm_weekly_planning',title:p.windowName,equipmentId:p.equipmentId,equipmentNumber:p.equipmentNumber,equipmentName:str(equipment.name),path:p.path.slice(0,p.path.indexOf(p.equipmentId)+1),weekStart:w.start,weekEnd:w.end,timeZone:c.zone,workOrderIds:[...new Set([...texts(old?.data.workOrderIds),...ids])],status:'planning',updatedAt:at,createdAt:str(old?.data.createdAt)||at},precondition:old?{updateTime:old.updateTime}:{exists:false}});
   for(const x of prepared)writes.push({path:base+'/maintenance_pm_batches/'+x.b.id,data:{...x.b.data,status:'called',calledAt:at,calledBy:actor,workOrderIds:[...(batchOrders.get(x.b.id)||[])],pmWindowId:windowId},precondition:{updateTime:x.b.updateTime}});
   if(!await commitChecked(writes))throw Error('Concurrent call or planning change; retry safely');
   for(const x of prepared)successful.add(x.b.id);
   result.called+=prepared.length;result.orders+=ids.length;
  }catch(e){result.blocked+=groupBatches.length;for(const b of groupBatches)if(result.errors.length<30)result.errors.push({batchId:b.id,reason:e instanceof Error?e.message:'PM call failed'});}
  finally{
   // Persist only retry metadata on unchanged staged batches; never overwrite a concurrent call.
   const failed=groupBatches.filter(b=>!successful.has(b.id));
   if(failed.length){const at=nowIso();const saved=await commitChecked(failed.map(b=>({path:base+'/maintenance_pm_batches/'+b.id,data:{...b.data,callLastBlockedAt:at},precondition:{updateTime:b.updateTime}})));if(!saved)throw Error('Could not checkpoint blocked PM calls; retry safely');}
  }
 }

 return result;
 });
}
