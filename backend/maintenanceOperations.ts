import {executionAccess,taskChecks,recordCheck} from './maintenanceExecutionChecks';
import {workRolePlan,validateRoleTeam} from '../src/shared/workOrderRoles';
import {trainingCoverage,coachingAssignments,plannedCoaching,MAX_COACHING_SKILLS} from './maintenanceTrainingCore';
import {normalizeDisciplineRequirements} from '../src/shared/disciplineRequirements';
import {SAF_DEFAULT_LISTS} from './safDefaults';
import {effectiveSafetyItems,safetyCatalogue as safetyDefinitions} from './safConfiguration';
import {pmPastUnassigned,pmStoredZone,pmPaperPlanningScope,pmNeedsPlanning} from './maintenancePmPlanningScope';
import {taskClassificationVerdict} from './safTaskDecision';
import {calledScheduleDetails} from './maintenancePmCalledDetails';
import {pmRotaAllows} from './maintenancePmRotaCore';
import {pmPrintSnapshot} from './preventiveMaintenancePrintSnapshot';
import {renderPmPrintPdf} from './preventiveMaintenancePrint';
import {validatePaperEvent,normalizePaperReturn,type PaperEvent} from './preventiveMaintenanceIssueCore';
import {resourceWindow,bookingConflict,resourceAvailability} from './maintenanceResourceBooking';
import {closureThreshold,validateClosureFeedback,publishedClosureRca,isBreakdown} from './maintenanceClosureFeedback';
import {assetUsable} from './maintenanceToolCatalogue';
import {expectedDates,protectExpectedDates,expectedDatesLocked,expectedDateCompletionPatch} from './maintenanceExpectedDates';
import {summarizeWorkOrderReview} from './maintenanceStatusReview';
import {requiredPmState,verifiedPlan,pmSlotProblems,overlappingEquipmentWindow,type VerifiedInterval} from './maintenancePmWindowCore';
import {normalizeObservation,observationReplay} from './maintenancePmObservationCore';
import {terminalTask,taskPerformed,skippedPmTask,validateUnexecuted,missedSiblingAllowsPlanning} from './maintenancePmTaskOutcome';
import {verifyMachineState,validateMachineException,pmFinishTiming,pmScheduleWindow} from './maintenancePmExecutionCore';
import {pmPersonnelPolicy} from './maintenancePmPersonnelPolicy';
import {selectionWarnings,rolesCovered,pmAllocationFindings,pmPositionAllowed,pmTitlesForDiscipline,skillMatch} from './maintenancePmPersonnelCore';
import {WindowStaffingError,capacityForWindow,capacityContext,windowTeamAvailability,personnelRecommendations} from './maintenanceCapacity';
import {levelResources,teamSlots} from './maintenanceResourceLeveling';
import {getMaintenanceCycle,validateCycleDates,localDate,validateStartDateMove,startDateMoves} from './maintenanceCycle';
import {stateOf,transitionPatch,shortWorkOrderStatus,type FactSet} from './maintenanceWorkflowState';
import {responsibilityData,responsibilityFor,groupFields,approvalPreviewFor} from './maintenanceResponsibility';
import { createHash } from 'node:crypto';
import {pmRole} from './maintenancePmGovernance';
import {confirmedForWindow,isCorrective,openCorrectiveWeeks,correctiveDates,windowInsight,windowGanttSettings,windowReschedule} from './maintenanceWindowPlanning';
import type {PmAction} from './maintenancePmActivityCatalog';
import { bypass } from './testModeCore';
import { stableJson,requireAt,PERMS } from './scopeGuard';
import {equipmentTaskSafetySnapshot,equipmentPmLotoSnapshot} from './safEquipment';
import { defaultMaintenanceRiskMatrix, scoreMaintenanceRisk, finalizeAssessedTaskRisks, type RiskMatrix } from './maintenanceTaskRisk';
import { HttpError, getDoc, listDocs, nowIso, str, writeDoc, runQuery, fieldEq, type Doc, type Obj } from './core';
import { orgRoute, hasPerm, type OrgContext } from './guards';
import { canAt, canAnywhere, nodePath, scopeOf } from './access';
import { audit } from './audit';
import { commit, materialIn, physicalOf, stockValOf, withLock, type Write } from './finCore';
import { sparePurchasePrice } from './maintenanceSparePrice';
import { catalogItemSpec } from './procurement';
import { createMaintenanceRequirement } from './purchaseRequirements';
import {externalPlanKey,externalResourceId,externalTechnical,externalOrderProblem,externalSecured,externalClosureProblem,type ExternalKind} from './maintenanceExternalProcurement';
import { PROCUREMENT_UNITS } from './procurementUnits';
import { postMaintenanceReturn } from './finOps';
import { maintenancePermission, requireMaintenanceRole, configuredMaintenanceRole, requireWorkOrderAssessor } from './maintenanceAccess';
import {groupAt,groupGateRole,outsideExecutionAccess,loadWorkGroupPolicy,workGroupGateAllowed} from './maintenanceWorkGroupPolicy';
import { workGroupResourcePool, requireOutsideGroupOptIn } from './maintenanceWorkGroups';
import {validateAssessmentTasks} from './maintenanceTaskAssessment';
import { assessmentExecutionRoles,assessmentSkills,pmPlanningRoles } from './maintenanceAssessmentResources';
import { assessmentReviewCurrent,maintenanceAssessmentReady } from './maintenanceAssessmentReview';
import {maintenanceAssessmentApprovalRequired,configuredOrderApprovalStage,technicalClosureApprovalRequired,readMaintenancePolicySnapshot} from './maintenanceGovernancePolicy';
import {approveStage,requireStageApproval,stageApprovalCurrent,stageApprovalPending,stageReached,STAGE_LABELS} from './maintenanceStageApproval';
import {decideMaintenanceFlow,flowPlain} from './maintenanceApprovalFlow';
import {approvalInput} from './maintenanceApprovalFlowCore';
import { maintenanceKey, reserveTaskSpare, releaseMaintenanceReservations, verifyMaintenanceStockLedger } from './maintenanceInventory';
import {
    equipmentMake,
    linkPath,
    openReplenishmentCover,
    procurementTrace,
    qualifiedServiceVendors,
    raiseSupplierOnboarding,
    requireQualifiedVendor,
    supplierCategories,
} from './maintenanceSourcing';
import { planningGroup } from './maintenanceMaterialHook';
import { DEFAULT_MODULE_METADATA } from './moduleDefaults';
import { storage } from './platform/sdk';
import { signedUrl } from './structure';
import { budgetStatus, costApprovalOf, estimateOf, periodOf, submitBreakInCost, submitCost } from './maintenancePlanning';
import { bookExecutedBreakIn, breakInCostView, breakInIssueState, raisePmFinding } from './maintenanceBreakIn';
import { PM_OUTCOMES, pmModeOf, pmOutcomeFor, readBreakIn, readPmIssue } from './maintenancePmFeedback';
import { MANUAL_LIBRARY, readinessModel, readinessSnapshot } from './maintenanceReadinessModel';
import { readinessActions } from './maintenanceReadiness';
import { maxStepMinutes, stepProgress, taskSteps } from '../src/shared/taskSteps';
import { workOrderPath } from './maintenancePath';
import { settleWorkOrder } from './maintenanceSettlement';
import { relaxSafety, safetyBypassActive, safetyBypassInForce } from './maintenanceSafetyBypass';
import {slipForReservation,refreshPlannedSlips} from './storesIssueVouchers';
import { postingPlanView, verifiedPostingPlan, planningAccounts, checkedSplit } from './maintenancePostingPlan';
import { addedWorkOnly,
    closurePrerequisites,
    isRequestClosureOrder,
    isExecutedBreakIn,
    isWindowFreeOrder,
    criticalPath,
    identifier,
    object,
    quantity,
    reconcileQuantities,
    requiredText,
    rows,
    safetyDeclaration,
    taskCompletion,
    texts,
    type ScheduleTask,
} from './maintenanceDomain';

const root = (ctx: OrgContext) => `organizations/${ctx.orgId}`;
const name = (ctx: OrgContext) => [str(ctx.me.data.firstName), str(ctx.me.data.lastName)].filter(Boolean).join(' ') || ctx.uid;
const hash = (v: unknown) => createHash('sha256').update(stableJson(v)).digest('hex');
const tasksOf = (wo: Doc) => rows(wo.data.assessmentTasks);
const recordPath = (wo: Doc) => texts(wo.data.path);
async function pmRegistryChoices(ctx:OrgContext,wo:Doc,task:Obj){
 const ref=object(task.catalogueReference);
 return (await listDocs(root(ctx)+'/equipment_task_register/'+str(wo.data.unitId)+'/tasks')).filter(r=>{
  const source=object(r.data.catalogueSource);
  return source.code===ref.taskCode&&source.releaseId===ref.releaseId&&Number(source.version)===Number(ref.version);
 }).map(r=>({id:r.id,version:Number(r.data.version),name:str(r.data.name),primary:texts(r.data.classCodes)[0]||'',status:str(r.data.verificationStatus),complete:!!(str(r.data.assessmentCompletedAt)||str(r.data.assessmentVerifiedAt)),hazards:rows(r.data.rows).length}));
}
async function pmReferenceSafety(ctx:OrgContext,wo:Doc,task:Obj,selectedReference=''){
 const ref=object(task.catalogueReference),code=str(ref.taskCode),release=str(ref.releaseId);
 let answers=object(task.pmCatalogueSafetyAnswers);
 if(!Object.keys(answers).length&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(code)&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(release)){
  const doc=await getDoc(code.startsWith('ORG-TASK-')?root(ctx)+'/task_catalogue_variants/'+code:'module_workspaces/MNT/task_catalogue/'+release+'/tasks/'+code);
  if(doc&&Number(doc.data.version)===Number(ref.version))answers=object(doc.data.answers);
 }
 const verdict=taskClassificationVerdict(answers as Record<string,string>),requiredState=str(rows(wo.data.pmOccurrences).find(o=>(str(o.taskId)||str(o.id))===task.id)?.requiredMachineState),mode=str(task.pmActivityMode);
 const mandatory=mode==='execute'&&requiredState==='non_run';
 const outcome=mandatory||verdict.code==='AC03'?'Full LOTO':verdict.code==='AC02'?'Short Intervention':verdict.code==='AC01'?'No additional intervention':'Specialist Safety review required';
 let reason='';if(!verdict.complete)reason='The called catalogue revision has no complete decision-tree answers.';else if(!['check','execute'].includes(mode)||!['run','non_run'].includes(requiredState))reason='Verify the called task classification and machine state.';else if(!['AC01','AC02','AC03'].includes(verdict.code))reason='This decision-tree outcome requires specialist Safety review; it cannot be reduced to a routine PM control.';else if(requiredState==='run'&&outcome!=='No additional intervention')reason='The called running state conflicts with the required intervention.';
 let snapshot:Awaited<ReturnType<typeof equipmentTaskSafetySnapshot>>|null=null;let masterOnly=false;let programChoices:{id:string;label:string}[]=[];
 if(!reason){const allChoices=await pmRegistryChoices(ctx,wo,task),expectedClass=outcome==='Full LOTO'?'AC03':outcome==='Short Intervention'?'AC02':'AC01',choices=allChoices.filter(r=>r.complete&&r.primary===expectedClass);
  programChoices=choices.map(r=>({id:r.id,label:r.name+' · '+outcome+' · revision '+r.version}));
  const chosen=selectedReference?choices.find(r=>r.id===selectedReference):choices.find(r=>r.id===task.registryTaskId)||(choices.length===1?choices[0]:undefined);
  if(release!=='asset-pm-v1'&&!allChoices.length&&verdict.code==='AC01'&&outcome==='No additional intervention'&&!texts(task.permitCodes).length&&!rows(task.risk).length&&task.lotoRequired!==true&&!str(task.registryTaskId)){masterOnly=true;}
  else if(release!=='asset-pm-v1'&&!chosen&&!allChoices.length&&outcome==='Full LOTO'&&requiredState==='non_run'&&!selectedReference&&!verdict.exception&&!str(task.registryTaskId)){try{snapshot=await equipmentPmLotoSnapshot(ctx,str(wo.data.unitId),verdict);}catch(e){reason=e instanceof Error?e.message:'Equipment Full LOTO program unavailable.';}}
  else if(!chosen)reason=choices.length?'Select the applicable saved equipment Safety program reference.':'No applicable documented '+outcome+' reference for this catalogue revision. Configure the required controls in Safety; no repeat assessment is required in PM.';
  else try{const candidate=await equipmentTaskSafetySnapshot(ctx,str(wo.data.unitId),{...task,registryTaskId:chosen.id,registryVersion:chosen.version});const primary=candidate.classCodes[0];if(primary!==(outcome==='Full LOTO'?'AC03':outcome==='Short Intervention'?'AC02':'AC01')||requiredState==='run'&&(candidate.isolationCodes.length||primary!=='AC01'))throw new Error('Equipment Safety decision differs from the required PM intervention. Resolve in Safety before release.');snapshot=candidate;}catch(e){reason=e instanceof Error?e.message:'Equipment Safety reference not ready.';}
 }
 return {outcome,verdict,requiredState,reason,snapshot,masterOnly,programChoices};
}
async function pmRegistrySafety(ctx:OrgContext,wo:Doc,task:Obj){
 if(wo.data.source!=='preventive_maintenance'||object(wo.data.pmPlanningScope).source!=='published_catalogue')return;
 if(terminalTask(wo.data.source,object(object(wo.data.taskExecution)[str(task.id)]).status))return;
 try{return await pmRegistrySafetyCheck(ctx,wo,task);}
 // Test-mode safety bypass (super admin only, while it is in force): the PM equipment safety review is not required;
 // each pass is recorded in the test mode audit. When the bypass ends the check applies again.
 catch(e){if(e instanceof HttpError&&relaxSafety(await safetyBypassActive(ctx),ctx,'planning.pm_safety_review'))return null;throw e;}
}
/** Whether a PM task's equipment safety review is missing or no longer current (a plain check: nothing is relaxed). */
async function pmSafetyReviewGap(ctx:OrgContext,wo:Doc,task:Obj):Promise<boolean>{
 if(wo.data.source!=='preventive_maintenance'||object(wo.data.pmPlanningScope).source!=='published_catalogue')return false;
 if(terminalTask(wo.data.source,object(object(wo.data.taskExecution)[str(task.id)]).status))return false;
 try{await pmRegistrySafetyCheck(ctx,wo,task);return false;}catch(e){if(e instanceof HttpError)return true;throw e;}
}
async function pmRegistrySafetyCheck(ctx:OrgContext,wo:Doc,task:Obj){
 if(str(task.pmSafetyReviewedAt)&&task.pmMasterSafetyReference){const r=await pmReferenceSafety(ctx,wo,task);if(!r.masterOnly||hash({verdict:r.verdict,state:r.requiredState,ref:task.catalogueReference})!==task.pmMasterSafetyReference)throw new HttpError(409,'Master safety reference or equipment conditions changed. Reconfirm in planning.');return;}
 if(str(task.pmSafetyReviewedAt)&&task.pmEquipmentProgramReference){const r=await pmReferenceSafety(ctx,wo,task);if(!r.snapshot||r.snapshot.taskId||hash({snapshot:r.snapshot,verdict:r.verdict,state:r.requiredState,ref:task.catalogueReference})!==task.pmEquipmentProgramReference||hash(r.snapshot)!==hash(task.registrySafety))throw new HttpError(409,r.reason||'Equipment Full LOTO program changed. Reconfirm the current reference in planning.');return r.snapshot;}
 if(!str(task.pmSafetyReviewedAt)||!str(task.registryTaskId))throw new HttpError(409,'Complete equipment-specific PM safety review in planning before release or execution.');
 const snapshot=await equipmentTaskSafetySnapshot(ctx,str(wo.data.unitId),task);
 if(hash(snapshot)!==hash(task.registrySafety))throw new HttpError(409,'Equipment Safety definition or control program changed. Return to planning and reconfirm the current record.');
 return snapshot;
}
async function event(ctx: OrgContext, action: string, id: string, details = '') {
    await audit([
        {
            category: 'maintenance',
            action: 'mnt.' + action,
            actor: ctx.actor,
            meta: ctx.meta,
            orgId: ctx.orgId,
            target: { label: id },
            details,
        },
    ]);
}
function history(ctx: OrgContext, d: Obj, action: string, note = '') {
    return [...rows(d.history), { at: nowIso(), uid: ctx.uid, name: name(ctx), action, note }];
}
async function saveWo(ctx: OrgContext, wo: Doc, patch: Obj, action: string, note = '') {
    const at=nowIso(),stopping=Object.entries(object(patch.taskExecution)).filter(([id,value])=>['blocked','awaiting_feedback','completed','partial','not_executed'].includes(str(object(value).status))&&object(object(wo.data.taskExecution)[id]).status!==object(value).status).map(([id])=>id);
    const timed:Write[]=[];
    if(stopping.length){const entries=await runQuery({from:[{collectionId:'maintenance_time_bookings'}],where:fieldEq('woCode',wo.id)},root(ctx));for(const d of entries){if(d.data.status!=='running'||!stopping.includes(str(d.data.taskId)))continue;const start=Date.parse(str(d.data.start)),end=Date.parse(at),valid=Number.isFinite(start)&&end>start&&end-start<=36*3600000;timed.push({path:root(ctx)+'/maintenance_time_bookings/'+d.id,fields:{...d.data,end:at,status:valid?(d.data.approvalRequired===true?'pending_approval':'recorded'):'needs_review',stopReason:'physical_activity_state_changed',stoppedAt:at,systemStopped:true,stopNote:action},updateTime:d.updateTime});}}
    await commit([
        ...timed,
        {
            path: `${root(ctx)}/work_orders/${wo.id}`,
            fields: { ...wo.data, ...patch,...groupFields(ctx.workGroupPolicy,recordPath(wo)), updatedAt: nowIso(), history: history(ctx, wo.data, action, note) },
            updateTime: wo.updateTime,
        },
    ]);
    await event(ctx, action, wo.id, note);
    await syncOrderAfter(ctx,wo.id,action);
}
async function order(ctx: OrgContext, code: unknown) {
    const id = identifier(code);
    if (!/^WO\d{8}(?:_[1-9]\d{0,8})?$/.test(id)) throw new HttpError(400, 'Choose a work order.');
    const wo = await getDoc(`${root(ctx)}/work_orders/${id}`);
    if (!wo) throw new HttpError(404, 'Work order not found.');
    if(!outsideExecutionAccess(ctx.workGroupPolicy,wo))await maintenancePermission(ctx, 'MNT.view', recordPath(wo));
    return wo;
}
async function authority(ctx: OrgContext, wo: Doc, permission: string, gate?: string) {
    await maintenancePermission(ctx, permission, recordPath(wo));
    if (gate) await requireMaintenanceRole(ctx, gate, recordPath(wo));
}
/** The existing equipment unit is the scheduling boundary. An explicit line mapping must be a real unit in the same site. */
async function productionLine(ctx: OrgContext, wo: Doc) {
    const unit = await getDoc(`${root(ctx)}/structure/${identifier(wo.data.unitId)}`);
    if (!unit) throw new HttpError(409, 'Equipment unit is missing from Organization design.');
    const mapping = await getDoc(`${root(ctx)}/maintenance_line_mappings/${unit.id}`);
    const id = str(mapping?.data.lineId) || str(object(unit.data.attributes).productionLineId) || unit.id;
    const line = await getDoc(`${root(ctx)}/structure/${identifier(id)}`);
    const path = await nodePath(ctx.orgId, id);
    if (!line || !['work_center', 'equipment', 'cost_center'].includes(str(line.data.level)) || !path.includes(str(wo.data.siteId)))
        throw new HttpError(409, 'The production-line mapping must reference a designated line node in the same site.');
    return { id, name: str(line.data.name), path };
}
// Resolve saved identifiers against current and historical SAF descriptions.
async function riskDisplay(ctx:OrgContext,tasks:Obj[]){
    const keys=['hazards','impacts','injuryNatures','controlMeasures','hazardMitigations','permitTypes'] as const;
    const matrix=object((await getDoc(root(ctx)+'/saf/risk_matrix'))?.data.configuration);
    const needed=new Set(tasks.flatMap(t=>rows(t.risk).flatMap(r=>[r.controls,r.hazard,r.impact,r.permit,r.precautions].flatMap(v=>str(v).split(/[;,\n]/).map(x=>x.trim())))));
    const lists=needed.size?await Promise.all(keys.map(k=>safetyDefinitions(ctx.orgId,k))):[];
    const fallback=needed.size?keys.flatMap(k=>rows(SAF_DEFAULT_LISTS.find(l=>l.key===k)?.items)):[];
    const labels=Object.fromEntries([...fallback,...lists.flatMap(l=>l.items)]
        .filter(i=>needed.has(str(i.code))&&(str(i.label)||str(i.description)))
        .map(i=>[str(i.code),str(i.label)||str(i.description)]));
    return {factors:matrix.factors||defaultMaintenanceRiskMatrix.factors,labels};
}
async function safetyCatalogue(ctx:OrgContext) {
    const out: Obj = {};
    const keys=['hazardousEnergy','externalEnergySources','hazards','impacts','controlMeasures','injuryNatures','hazardMitigations','permitTypes','machineStatuses'] as const;
    for (const key of keys) out[key]=(await effectiveSafetyItems(ctx.orgId,key)).map(x=>({code:x.code,label:x.label}));
    out.hazardousEnergy=[...rows(out.hazardousEnergy),...rows(out.externalEnergySources)];
    return out;
}
async function equipmentSafety(ctx: OrgContext, wos: Doc[]) {
    const result: Obj[] = [];
    for (const id of [...new Set(wos.map((w) => str(w.data.unitId)))]) {
        const [equipment, energy, utilities] = await Promise.all([
            getDoc(`${root(ctx)}/structure/${id}`),
            getDoc(`${root(ctx)}/equipment_stored_energy/${id}`),
            getDoc(`${root(ctx)}/equipment_utilities/${id}`),
        ]);
        result.push({
            equipmentId: id,
            name: str(equipment?.data.name),
            storedEnergy: energy?.data || {},
            utilities: utilities?.data || {},
            energyRevision: energy?.updateTime || '',
            equipmentRevision: equipment?.updateTime || '',
            utilitiesRevision: utilities?.updateTime || '',
        });
    }
    return result;
}
async function currentWindow(ctx: OrgContext, id: unknown) {
    const doc = await getDoc(`${root(ctx)}/maintenance_windows/${identifier(id)}`);
    if (!doc) throw new HttpError(404, 'Maintenance window not found.');
    await maintenancePermission(ctx, 'MNT.view', texts(doc.data.path));
    return doc;
}
async function internalOrder(ctx: OrgContext, code: unknown) {
    const id = identifier(code);
    if (!/^WO\d{8}(?:_[1-9]\d{0,8})?$/.test(id)) throw new HttpError(409, 'Invalid window work order.');
    const doc = await getDoc(`${root(ctx)}/work_orders/${id}`);
    if (!doc) throw new HttpError(409, 'Window work order no longer exists.');
    return doc;
}
async function windowContext(ctx: OrgContext, window: Doc, internal = false) {
    const wos: Doc[] = [];
    for (const id of texts(window.data.workOrderIds)) wos.push(await (internal ? internalOrder(ctx, id) : order(ctx, id)));
    for (const wo of wos) {
        if (wo.data.status === 'closed') continue;
        if (window.data.model === EQUIPMENT_WINDOW) {
            if (str(wo.data.unitId) !== str(window.data.equipmentId)) throw new HttpError(409, 'Every work order must belong to the window equipment.');
        } else if ((await productionLine(ctx, wo)).id !== window.data.lineId)
            throw new HttpError(409, 'Every work order must belong to this production line.');
    }
    const equipment = await equipmentSafety(ctx, wos);
    const settings = await getDoc(`${root(ctx)}/maintenance_workflow_settings/default`);
    const riskMatrix = (await getDoc(`${root(ctx)}/saf/risk_matrix`))?.data.configuration || defaultMaintenanceRiskMatrix;
    const fingerprint = hash({
        revision: window.data.revision,
        tasks: window.data.tasks,
        start: window.data.start,
        end: window.data.end,
        safetySteps: rows(window.data.safetySteps).map((s) => ({ id: s.id, instruction: s.instruction })),
        riskMatrix,
        wos: wos.map((w) => ({
            id: w.id,
            assessment: tasksOf(w).filter((t) => rows(window.data.tasks).some((s) => s.woCode === w.id && s.taskId === t.id)),
            version: w.data.assessmentTasksVersion,
            planning: Object.fromEntries(
                rows(window.data.tasks)
                    .filter((s) => s.woCode === w.id)
                    .map((s) => [str(s.taskId), object(object(w.data.taskPlanning)[str(s.taskId)])]),
            ),
            status: ['cancelled', 'planning'].includes(str(w.data.status)) ? w.data.status : 'active',
        })),
        equipment,
        configurationVersion: settings?.data.version || 0,
        ...(wos.some(w=>groupAt(ctx.workGroupPolicy,recordPath(w)))?{workGroupRevisions:wos.map(w=>groupGateRole(ctx.workGroupPolicy,'MNT.ASSESS.REVIEW',recordPath(w)))}:{}),
    });
    return { wos, equipment, fingerprint, configurationVersion: Number(settings?.data.version) || 0 };
}
export async function requireApprovedWindow(ctx: OrgContext, wo: Doc, taskId?: string, validated?: Map<string,Doc>) {
    const execution = object(object(wo.data.taskExecution)[taskId || '']);
    const id = str(execution.windowId) || str(object(wo.data.taskWindows)[taskId || '']) || str(wo.data.windowId);
    if (!id) throw new HttpError(409, 'Schedule the task in an approved maintenance window.');
    const cached=validated?.get(id);
    if(cached&&rows(cached.data.tasks).some(t=>t.woCode===wo.id&&t.taskId===taskId))return cached;
    const w = await getDoc(root(ctx)+'/maintenance_windows/'+identifier(id));
    if (!w||!texts(w.data.workOrderIds).includes(wo.id)) throw new HttpError(409, 'The task maintenance window no longer includes this order.');
    const context = await windowContext(ctx, w, true);
    if (w.data.model === EQUIPMENT_WINDOW) {
        // Planner-scheduled window: valid while the work, resources and safety setup match what was scheduled.
        if (!['scheduled', 'in_progress', 'completed'].includes(str(w.data.status)))
            throw new HttpError(409, 'The maintenance window is not scheduled.');
        if (w.data.fingerprint !== context.fingerprint)
            throw new HttpError(409, 'The work, resources or safety setup changed after the window was scheduled. The planner must save the window again.');
    } else {
        if (!['authorized', 'in_progress', 'completed'].includes(str(w.data.status)))
            throw new HttpError(409, 'The maintenance window is not authorized.');
        for (const gate of ['engineering', 'safety'])
            if (object(w.data[gate]).fingerprint !== context.fingerprint)
                throw new HttpError(
                    409,
                    'Scope, resources, equipment safety or approval configuration changed. Reapprove the maintenance window.',
                );
    }
    const selected = rows(w.data.tasks).filter((t) => t.woCode === wo.id && (!taskId || t.taskId === taskId));
    if (!selected.length) throw new HttpError(409, 'This task is not selected in the approved maintenance window.');
    if (rows(w.data.safetySteps).some((s) => !s.completedAt))
        throw new HttpError(409, 'Complete the maintenance window safety prerequisites before physical work starts.');
    validated?.set(id,w);
    return w;
}

function planIssue(wo:Doc,check:Awaited<ReturnType<typeof planChecklist>>,approved:boolean){
 const d=wo.data,stage=configuredOrderApprovalStage(d);
 if(isWindowFreeOrder(d)||object(d.earlyClosureRequest).at||object(d.safetySignoff).at||['completed','closed','cancelled'].includes(str(d.status)))return 'This order is closed to new work.';
 if(!approved)return 'Complete the activity assessment and its required approval.';
 if(!object(d.readiness).at||!check.ready)return 'Complete planning and confirm readiness. '+[...check.items.filter(i=>!i.done).map(i=>i.label),...check.problems].slice(0,3).join(' · ');
 if(!['scheduled','in_progress'].includes(str(d.status)))return 'Schedule this task in a maintenance window.';
 if(stage&&stageApprovalPending(d,stage))return 'Work order approval required · '+STAGE_LABELS[stage];
 return '';
}
function activeStart(wo:Doc,task:Obj,w:Doc){
 const e=object(object(wo.data.taskExecution)[str(task.id)]);
 if(w.data.status==='completed'||object(w.data.finalClosure).at)throw new HttpError(409,'The maintenance window has ended.');
 if(terminalTask(wo.data.source,e.status)||e.status==='in_progress'||e.status==='awaiting_feedback')throw new HttpError(409,'This task has already started or finished.');
 if(!texts(object(object(object(wo.data.taskPlanning)[str(task.id)]).allocation).personnel).length)
    throw new HttpError(409,'Allocate personnel to this task.');
}
async function currentChecks(ctx:OrgContext,wo:Doc,task:Obj,w:Doc){
 activeStart(wo,task,w);
 const workflow=await getDoc(root(ctx)+'/maintenance_workflow_settings/default');
 const role=configuredMaintenanceRole({...ctx,testMode:false},'MNT.ASSESS.REVIEW',recordPath(wo),workflow?.data.approverRoles);
 const problem=planIssue(wo,await planChecklist(ctx,wo),maintenanceAssessmentReady(wo.data,role));
 if(problem)throw new HttpError(409,problem);
 const access=await executionAccess(ctx,wo);
 const gate=taskChecks(wo,task,w,access,(await riskDisplay(ctx,[task])).labels,hash,ctx.uid);
 return {gate,access};
}
async function startOptions(ctx:OrgContext,wo:Doc,problem:string,labels:Obj){
 const results:Obj={},cache=new Map<string,Doc>(),access=problem?null:await executionAccess(ctx,wo);
 for(const task of tasksOf(wo)){
    const tid=str(task.id);
    if(!access){results[tid]={reason:problem};continue;}
    if(object(wo.data.pmPaper).channel==='paper'){results[tid]={reason:'This order was issued for paper execution.'};continue;}
    try{
        const w=await requireApprovedWindow(ctx,wo,tid,cache);
        activeStart(wo,task,w);
        const gate=taskChecks(wo,task,w,access,labels,hash,ctx.uid);
        const selected=rows(w.data.tasks).find(t=>t.woCode===wo.id&&t.taskId===tid);
        for(const id of texts(selected?.dependencies)){
            const s=rows(w.data.tasks).find(t=>t.id===id);
            const other=s?.woCode===wo.id?wo:s?await internalOrder(ctx,str(s.woCode)):null;
            if(!other||object(object(other.data.taskExecution)[str(s?.taskId)]).status!=='completed'){
                gate.canStart=false;
                if(gate.ready)gate.reason='Complete the predecessor tasks first.';
                break;
            }
        }
        results[tid]=gate;
    }catch(e){results[tid]={reason:e instanceof HttpError?e.message:'Could not verify the maintenance window. Reload before starting.'};}
 }
 return results;
}
async function paperStartIssue(ctx:OrgContext,wo:Doc,taskIds:Set<string>){
 const tasks=tasksOf(wo).filter(t=>taskIds.has(str(t.id)));
 if(!tasks.length||tasks.length!==taskIds.size)return 'Review the task scope for this paper issue.';
 const problem=planIssue(wo,await planChecklist(ctx,wo),maintenanceAssessmentReady(wo.data))||await pmSchedulePlanningBlocker(ctx,wo);
 if(problem)return problem;
 const access=await executionAccess(ctx,wo),display=await riskDisplay(ctx,tasks),validated=new Map<string,Doc>();
 for(const task of tasks){
    try{
        const window=await requireApprovedWindow(ctx,wo,str(task.id),validated);
        activeStart(wo,task,window);
        const gate=taskChecks(wo,task,window,access,display.labels,hash,ctx.uid);
        if(!gate.ready)return (str(task.title)||str(task.id))+' · '+gate.reason+' Open Execution on the task.';
    }catch(e){return e instanceof HttpError?e.message:'Could not verify planning for paper execution.';}
 }
 return '';
}
export async function enforceMaintenanceTransition(ctx: OrgContext, wo: Doc, action: string) {
    if(isWindowFreeOrder(wo.data)&&action!=='close')throw new HttpError(409,'Use safety sign-off to close the linked work order. Create a break-in sub-order for additional work.');
    // The task-based engine is authoritative. Old flat-order mutation endpoints cannot bypass it.
    if(['save_plan','save_safety','start','complete','verify','reopen'].includes(action))
        throw new HttpError(409,'Use the Work Order task assessment, readiness, execution feedback and safety sign-off. Additional work uses a break-in sub-order.');
    if (action === 'start') await requireApprovedWindow(ctx, wo);
    if (action === 'schedule') throw new HttpError(409, 'Schedule assessed tasks through Maintenance Windows.');
    if (action === 'log_time') throw new HttpError(409, 'Record actual labour hours with the individual task execution feedback.');
    if (action === 'use_spare')
        throw new HttpError(409, 'Issue materials to the selected task in Inventory, then confirm actual consumption in task execution.');
    if (action === 'complete') {
        for (const t of tasksOf(wo)) {
            const e = object(object(wo.data.taskExecution)[str(t.id)]);
            if (e.status !== 'completed' || e.reconciled !== true)
                throw new HttpError(409, 'Complete feedback and reconcile every task before completing the work order.');
            taskCompletion(t, object(e.feedback));
        }
        if (!tasksOf(wo).length) throw new HttpError(409, 'Assess and execute the individual tasks first.');
    }
    if (action === 'close') {
        await requireMaintenanceRole(ctx, 'MNT.SAFETY.SIGNOFF', recordPath(wo));
        closurePrerequisites(wo.data);
        if(!isWindowFreeOrder(wo.data))for (const t of tasksOf(wo)) if(!skippedPmTask(wo.data.source,object(object(wo.data.taskExecution)[str(t.id)]).status))await requireApprovedWindow(ctx, wo, str(t.id));
    }
    if (action === 'cancel')throw new HttpError(409,'Use the controlled cancellation handler.');
    if (action === 'reopen')
        throw new HttpError(409, 'Closed maintenance history is immutable. Raise a follow-up work request for further work.');
}
/**
 * Task and work-order readiness, recalculated on every read and before scheduling approval from the live stock,
 * reservation and procurement records. A spare is ready only when its full quantity is reserved or issued; a
 * service only when it is secured on a placed purchase order raised from this task's requirement.
 */
function directHeadcount(task:Obj):number {
    if(!Array.isArray(task.subtaskRoles))return Number(task.persons)||0;
    const peaks=new Map<string,number>();
    for(const r of rows((task.subtaskRoles as unknown[]).flat())){const code=str(r.roleCode);peaks.set(code,Math.max(peaks.get(code)||0,Number(r.persons)||0));}
    return [...peaks.values()].reduce((n,v)=>n+v,0);
}
type ResourceKey='spares'|'services'|'people'|'tools'|'equipment'|'external_specialist';
type ReadinessBlocker={key:ResourceKey|'schedule'|'risk'|'cost'|'posting';taskId:string;taskTitle:string;resourceId:string;message:string};
async function readiness(ctx: OrgContext, wo: Doc, selected?: Set<string>) {
    const items: Obj[] = [], blockers:ReadinessBlocker[]=[];
    const chosen = tasksOf(wo).filter((t) => (!selected || selected.has(str(t.id)))&&(wo.data.source!=='preventive_maintenance'||!terminalTask(wo.data.source,object(object(wo.data.taskExecution)[str(t.id)]).status)&&!pmPastUnassigned(wo.data,str(t.id),pmStoredZone(wo.data))));
    const links = new Map(
        (await listDocs(`${root(ctx)}/mnt_supply_links`)).filter((l) => l.data.woCode === wo.id && l.data.status === 'active').map((l) => [l.id, l.data]),
    );
    const reqIds: string[] = [...[...links.values()].map((l) => str(l.requirementId))];
    for (const t of chosen) {
        const planning = object(object(wo.data.taskPlanning)[str(t.id)]);
        for (const r of [...rows(t.spares), ...rows(t.services)]) reqIds.push(str(object(planning[str(r.id)]).requirementId));
    }
    const trace = await procurementTrace(ctx.orgId, reqIds);
    const pmPolicy=wo.data.source==='preventive_maintenance'?await pmPersonnelPolicy(ctx.orgId):null;
    for (const t of chosen) {
        const planning = object(object(wo.data.taskPlanning)[str(t.id)]),
            allocation = object(planning.allocation);
        const block=(key:ResourceKey,message:string,resourceId='')=>blockers.push({
            key,taskId:str(t.id),taskTitle:str(t.title)||str(t.description),resourceId,message
        });
        if (
            texts(allocation.personnel).length < (rows(allocation.roleTeam).length
                ?workRolePlan(t,allocation.overheadRoles,allocation.taskRoles,[]).required
                :directHeadcount(t)+rows(allocation.overheadRoles??t.overheadRoles).reduce((n,r)=>n+Number(r.persons),0)) ||
            allocation.competenciesConfirmed !== true
        )
            block('people','Allocate the required personnel and confirm their competencies.');
        if(pmPolicy){
            const v=object(allocation.pmVerification);
            if(!str(v.verifiedAt)||Number(v.policyVersion)!==pmPolicy.version||JSON.stringify(texts(v.personnel).sort())!==JSON.stringify(texts(allocation.personnel).sort()))
                block('people','Verify PM personnel against the current eligibility policy.');
        }
        const uncovered=[...new Set(plannedCoaching<Obj>(allocation).filter(r=>!texts(r.supervisorUids).length)
            .map(r=>str(r.label)||str(r.skillCode)||'uncovered skill'))];
        if(uncovered.length){
            const count=uncovered.length,examples=uncovered.slice(0,2).join(', ')+(count>2?' and '+(count-2)+' more':'');
            block('people','The selected coaching needs a qualified supervisor for '+count+(count===1?' skill':' skills')+' ('+examples+'). Add a qualified team member or remove the coaching skill, then save the plan.');
        }
        const resourceState=resourceAvailability(wo.data,t,planning);
        if(!resourceState.tools)block('tools','Confirm tools availability.');
        if(!resourceState.equipment)block('equipment','Confirm equipment availability.');
        const window=resourceWindow(wo.data);
        if(window)for(const r of rows(t.toolRequirements)){
            const b=object(object(planning.resourceBookings)[str(r.id)]);
            if(b.source!=='registered')continue;
            for(const tag of texts(b.assetTags)){
                const asset=await getDoc(root(ctx)+'/assets/'+tag);
                if(!asset||asset.data.siteId!==wo.data.siteId||asset.data.classCode!==r.assetClassCode||!(await assetUsable(asset)))
                    block(r.kind==='Equipment'?'equipment':'tools',tag+' is no longer eligible. Choose an available replacement.',str(r.id));
            }
        }
        for (const spare of rows(t.spares)) {
            const key = maintenanceKey(wo.id, str(t.id), str(spare.id));
            const p = object(planning[str(spare.id)]),
                materialId = str(p.materialId) || (['warehouse', 'material'].includes(str(spare.source)) ? str(spare.materialId) : ''),
                warehouseId = str(p.warehouseId) || str(spare.warehouseId);
            let available: number | null = null,
                unitCost: number | null = null,
                stockAvg = 0,
                buy: Awaited<ReturnType<typeof sparePurchasePrice>> | null = null,
                reserved = 0;
            if (materialId && warehouseId) {
                const m = await materialIn(ctx.orgId, materialId, warehouseId);
                if (m && ['approved', 'active'].includes(str(m.data.status))) {
                    try {
                        await verifyMaintenanceStockLedger(ctx.orgId, warehouseId, materialId);
                        available = (await physicalOf(ctx.orgId, warehouseId, materialId)).available;
                    } catch {
                        available = null;
                    }
                    stockAvg = (await stockValOf(ctx.orgId, warehouseId, materialId)).avg || 0;
                    buy = await sparePurchasePrice(ctx.orgId, warehouseId, materialId, str(m.data.uom) || str(spare.uom) || 'EA');
                }
                const r = await getDoc(`${root(ctx)}/inventory_reservations/${key}`);
                reserved = Number(r?.data.qty) || 0;
                reserved += Number(r?.data.issued) || 0;
            }
            if (materialId && warehouseId && available === null)
                block('spares','Reconcile stock movements and verify the approved material for '+str(spare.description)+'.',str(spare.id));
            const link = links.get(key);
            const requirementId = str(link?.requirementId) || str(p.requirementId);
            const procurement = requirementId ? trace.get(requirementId) : undefined;
            const shortage = Math.max(0, Number(spare.qty) - reserved);
            // Cost per unit: what is reserved from the warehouse at the stock's moving average, what is still to buy at the
            // active purchase agreement's price (else the material's standard price). With no stock value, the purchase price
            // prices all of it.
            const need = Number(spare.qty) || 0, fromStock = Math.min(reserved, need), toBuy = Math.max(0, need - fromStock);
            const buyPrice = buy?.price ?? null;
            if (stockAvg > 0 && buyPrice !== null && toBuy > 0 && need > 0) unitCost = (fromStock * stockAvg + toBuy * buyPrice) / need;
            else if (stockAvg > 0) unitCost = stockAvg;
            else if (buyPrice !== null) unitCost = buyPrice;
            const buyLabel = buy?.source === 'agreement' ? `purchase agreement ${buy.agreement?.number}` : buy?.source === 'standard' ? 'standard price' : '';
            const priceSource = unitCost === null ? null : {
                kind: stockAvg > 0 && (toBuy === 0 || buyPrice === null) ? 'stock' : stockAvg > 0 ? 'mixed' : buy?.source || '',
                label: stockAvg > 0 && (toBuy === 0 || buyPrice === null) ? 'stock average' : stockAvg > 0 ? `stock average and ${buyLabel}` : buyLabel,
                agreement: buy?.agreement ? { id: buy.agreement.id, number: buy.agreement.number } : null,
                agreementPrice: buy?.source === 'agreement' ? buyPrice : null,
                standardPrice: buy?.standard ?? null,
                currency: buy?.currency ?? '',
            };
            const status =
                shortage === 0
                    ? 'reserved'
                    : ['needs_specification', 'ready_for_material_creation', 'material_rejected'].includes(str(p.status))
                      ? str(p.status)
                      : p.materialDraftId && !p.materialId
                        ? 'awaiting_material_approval'
                        : procurement && procurement.open === false
                          ? 'supply_closed'
                          : procurement && ['received', 'partially_received'].includes(str(procurement.stage)) && (available ?? 0) > 0
                            ? 'received_reserve'
                            : str(link?.kind) === 'replenishment'
                              ? 'linked_replenishment'
                              : procurement?.stage === 'verification'
                                ? 'awaiting_verification'
                                : requirementId
                                  ? 'awaiting_procurement'
                                  : !materialId
                                    ? 'awaiting_material_creation'
                                    : 'shortage';
            items.push({
                taskId: t.id,
                spareId: spare.id,
                ...spare,
                ...p,
                materialId,
                warehouseId,
                available,
                unitCost: unitCost === null ? null : Math.round(unitCost * 10000) / 10000,
                priceSource,
                reserved,
                shortage,
                status,
                requirementId,
                supply: link ? { kind: str(link.kind), requirementId: str(link.requirementId), qty: Number(link.qty) || 0, at: str(link.at) } : null,
                procurement: procurement ?? null,
            });
            if(status==='supply_closed')block('spares','Requirement '+requirementId+' was cancelled or rejected. Secure '+str(spare.description)+' again.',str(spare.id));
            else if(shortage>0)block('spares','Secure '+shortage+' '+str(spare.uom)+' of '+str(spare.description)+'.',str(spare.id));
        }
        if(object(t.externalResource).type&&!object(planning.externalSpecialist).at)
            block('external_specialist','Secure the external specialist through procurement and confirm availability.');
        for (const s of rows(t.services)) {
            const p = object(planning[str(s.id)]);
            const procurement = str(p.requirementId) ? trace.get(str(p.requirementId)) : undefined;
            let orderLive = false;
            if (p.status === 'secured' && str(p.poId)) {
                const po = await getDoc(`${root(ctx)}/procurement_orders/${identifier(p.poId)}`);
                orderLive = !!po && ['open', 'sent', 'partial', 'full'].includes(str(po.data.status));
            }
            const ready = p.status === 'secured' && orderLive;
            const orderReady = procurement ? rows(procurement.orders).find((o) => o.live === true) ?? null : null;
            const status = ready
                ? 'secured'
                : p.status === 'secured'
                  ? 'order_inactive'
                  : procurement && procurement.open === false
                    ? 'supply_closed'
                    : orderReady
                      ? 'order_placed'
                      : str(p.requirementId)
                        ? 'awaiting_procurement'
                        : str(p.status) === 'awaiting_supplier_onboarding'
                          ? 'awaiting_supplier_onboarding'
                          : object(p.sourcing).supplierCategory
                            ? 'sourcing_confirmed'
                            : 'awaiting_sourcing';
            items.push({ taskId: t.id, serviceId: s.id, kind: 'service', ...p, description:str(s.description), status, procurement: procurement ?? null, orderReady });
            if (!ready)block('services',status==='order_inactive'
                ?'The purchase order securing '+str(s.description)+' is no longer active.'
                :'Secure service '+str(s.description)+'.',str(s.id));
        }
    }
    const problems=blockers.map(b=>b.taskTitle+': '+b.message);
    return { items, problems, blockers, ready: blockers.length === 0 };
}
/**
 * The planner's readiness checklist: spares secured (reserved or issued, shortages sourced), services secured,
 * people and tools allocated, the schedule locked, the assessment risks reviewed and the estimated cost approved under
 * the Chart of Authority. Recomputed from live records on every read and again when readiness is confirmed.
 */
async function planChecklist(ctx: OrgContext, wo: Doc, ready?: Awaited<ReturnType<typeof readiness>>) {
    const r = ready ?? (await readiness(ctx, wo));
    const est = estimateOf(wo, r.items);
    const cost = await costApprovalOf(ctx.orgId, wo, est);
    const period = periodOf(str(wo.data.scheduledStart));
    const budget = await budgetStatus(ctx.orgId, str(wo.data.costCenterId), period, wo.id);
    const expected=expectedDates(wo.data),expectedPeriod=periodOf(expected.expectedStart);
    const expectedBudget=expected.expectedStart?(expectedPeriod===period?budget:await budgetStatus(ctx.orgId,str(wo.data.costCenterId),expectedPeriod,wo.id)):null;
    const lock = object(wo.data.scheduleLock);
    const riskReview = object(wo.data.riskReview);
    const version = Number(wo.data.assessmentTasksVersion) || 0;
    const spares = r.items.filter((i) => i.spareId);
    const services = r.items.filter((i) => i.kind === 'service');
    const items = [
        { key: 'spares', label: 'Spares available and reserved', done: spares.every((i) => i.status === 'reserved'), detail: `${spares.filter((i) => i.status === 'reserved').length} of ${spares.length} reserved` },
        { key: 'services', label: 'Services engaged with procurement and secured', done: services.every((i) => i.status === 'secured'), detail: `${services.filter((i) => i.status === 'secured').length} of ${services.length} secured` },
        {key:'external_specialist',label:'External specialists secured',done:true,detail:''},
        {key:'people',label:'Qualified personnel allocated',done:true,detail:''},
        {key:'tools',label:'Tools availability',done:true,detail:''},
        {key:'equipment',label:'Equipment availability',done:true,detail:''},
        { key: 'schedule', label: 'Schedule dates reviewed and locked', done: !!lock.at && lock.start === wo.data.scheduledStart && lock.end === wo.data.scheduledEnd, detail: `${str(wo.data.scheduledStart) || 'no start'} to ${str(wo.data.scheduledEnd) || 'no end'}` },
        ...await (async () => {
            const reviewed = !!riskReview.at && Number(riskReview.version) === version;
            // Test-mode safety bypass (super admin only): the item passes, marked as bypassed; it is audited and recorded
            // on the order when readiness is confirmed (not on every read).
            const relaxed = !reviewed && await safetyBypassActive(ctx);
            return [{ key: 'risk', label: wo.data.source==='preventive_maintenance'?'PM risk controls reviewed':'Risk assessment reviewed from the assessment', done: reviewed || relaxed, bypassed: relaxed, detail: relaxed ? 'Bypassed in test mode (safety bypass)' : str(riskReview.note) }];
        })(),
        { key: 'cost', label: 'Estimated cost approved (Chart of Authority)', done: cost.current, detail: est.total === 0 ? 'Nothing to approve' : `${cost.status}` },
        // Corrective work: the planner verifies the posting (cost center split and spares GL accounts) before release.
        ...(wo.data.source === 'preventive_maintenance' ? [] : [(() => {
            const plan = object(wo.data.postingPlan), current = !!plan.verifiedAt && Number(plan.version) === version;
            return { key: 'posting', label: 'Posting verified (cost center split and GL accounts)', done: current, detail: current ? rows(plan.split).map((x) => `${str(x.code) || str(x.ccId)} ${Number(x.pct)}%`).join(', ') : plan.verifiedAt ? 'The assessment changed: verify again' : 'Verify the cost center and GL accounts' };
        })()]),
    ];
    // The counter, links and release decision all use the same structured blockers.
    const blockers:ReadinessBlocker[]=[...r.blockers];
    const reasons:Record<string,string>={
        schedule:'Review the scheduled start and end dates and lock them.',
        risk:'Review the task risks and save the risk review.',
        cost:cost.status==='pending'?'Cost request '+str(cost.requestId)+' is awaiting approval.':'Submit the current estimate for approval.',
        posting:'Verify the cost center and GL accounts.'
    };
    for(const item of items){
        const issues=blockers.filter(b=>b.key===item.key);
        if(issues.length){
            item.done=false;
            item.detail=issues.length===1?issues[0].message:issues.length+' items need attention';
        }else if(!item.done)blockers.push({key:item.key as ReadinessBlocker['key'],taskId:'',taskTitle:'',resourceId:'',message:reasons[item.key]||item.label});
    }
    return {items,estimate:est,cost,budget,expectedBudget,expectedDates:expected,problems:r.problems,blockers,ready:blockers.length===0};
}

/** Evaluate on each successful maintenance mutation and on read. External changes are observed from live source records. */
export async function syncWorkOrderState(ctx:OrgContext,doc:Doc,source='refresh'):Promise<Doc>{
 let wo=doc;
 for(let attempt=0;attempt<3;attempt++){
  const d=wo.data,status=str(d.status),facts:FactSet={};
  if(['closed','cancelled'].includes(status))return wo;
  if(!isRequestClosureOrder(d)&&['planning','plan_ready','released','scheduled'].includes(status)){
    const settings=await getDoc(root(ctx)+'/maintenance_workflow_settings/default'),token=configuredMaintenanceRole({...ctx,testMode:false},'MNT.ASSESS.REVIEW',recordPath(wo),settings?.data.approverRoles);
    facts.approved=maintenanceAssessmentReady(d,token);
    if(facts.approved){const ready=await readiness(ctx,wo),check=await planChecklist(ctx,wo,ready);facts.items=ready.items;facts.checklist=check.items;facts.costStatus=check.cost.status;}
  }
  // Readiness model: every dimension side by side, kept as a snapshot for the prioritised readiness report.
  let readinessPatch:Obj={};
  if(!isRequestClosureOrder(d)&&['planning','plan_ready','released','scheduled'].includes(status)){
    try{
      const model=readinessModel({wo:d,items:facts.items??[],checklist:facts.checklist??[],costStatus:facts.costStatus,assessmentApproved:!!facts.approved,now:nowIso()});
      const snap=readinessSnapshot(model),{asOf:_a,...cmp}=snap,{asOf:_b,...was}=object(d.readinessSnapshot) as Obj;void _a;void _b;
      if(stableJson(cmp)!==stableJson(was))readinessPatch.readinessSnapshot=snap;
      if(model.fullyReady&&!str(d.readinessAchievedAt))readinessPatch.readinessAchievedAt=nowIso();
      if(!model.fullyReady&&str(d.readinessAchievedAt))Object.assign(readinessPatch,{readinessAchievedAt:'',readinessLostAt:nowIso()});
    }catch(e){console.error('Readiness snapshot failed',wo.id,e);}
  }
  if(!isWindowFreeOrder(d)&&['scheduled','in_progress'].includes(status)){
    const pending=tasksOf(wo).filter(t=>!terminalTask(d.source,object(object(d.taskExecution)[str(t.id)]).status)&&!pmPastUnassigned(d,str(t.id),pmStoredZone(d)));
    facts.windowStatus='ready';
    for(const t of pending){const tid=str(t.id),win=str(object(object(d.taskExecution)[tid]).windowId)||str(object(d.taskWindows)[tid])||str(d.windowId);if(!win){facts.windowStatus='missing';break;}try{await requireApprovedWindow(ctx,wo,tid);}catch{facts.windowStatus='blocked';}}
  }
  if(object(d.earlyClosureRequest).at&&!['closed','cancelled'].includes(status))facts.openIncident=(await listDocs(root(ctx)+'/safety_incidents')).some(i=>i.data.woCode===wo.id&&i.data.status!=='cleared');
  if(!object(d.earlyClosureRequest).at&&['completed','verified','in_progress'].includes(status)&&tasksOf(wo).length&&tasksOf(wo).every(t=>terminalTask(d.source,object(object(d.taskExecution)[str(t.id)]).status))){
    facts.openIncident=(await listDocs(root(ctx)+'/safety_incidents')).some(i=>i.data.woCode===wo.id&&i.data.status!=='cleared');
    if(!isRequestClosureOrder(d)&&tasksOf(wo).every(t=>object(object(d.taskExecution)[str(t.id)]).reconciled===true)){
        try{await ensureClosureResources(ctx,wo);}catch(e){if(!(e instanceof HttpError))throw e;const reason=e.message;facts.closureResource={code:/service report|service feedback/i.test(reason)?'WO185':/service acceptance|service receipt/i.test(reason)?'WO187':/reconcil/i.test(reason)?'WO180':'WO186',reason};}
    }
  }
  if(d.source==='preventive_maintenance'&&status==='scheduled'&&facts.windowStatus==='ready'&&await pmSchedulePlanningBlocker(ctx,wo).catch(()=> 'Planning could not be verified'))facts.windowStatus='missing';
  const state=stateOf(d,facts),patch:Obj={...transitionPatch(d,state,nowIso(),source==='refresh'?'SYSTEM':ctx.uid,source==='refresh'?'System observation':name(ctx),source),...readinessPatch};
  if(!Object.keys(readinessPatch).length&&d.workflowCode===patch.workflowCode&&d.workflowReason===patch.workflowReason&&d.workflowLabel===patch.workflowLabel&&d.workflowSince===patch.workflowSince&&(d.workflowStatusCode===patch.workflowStatusCode||['closed','cancelled'].includes(status)))return wo;
  try{await commit([{path:root(ctx)+'/work_orders/'+wo.id,fields:patch,mask:Object.keys(patch),updateTime:wo.updateTime}]);return {...wo,data:{...d,...patch}};}
  catch(e){const latest=await getDoc(root(ctx)+'/work_orders/'+wo.id);if(!latest||attempt===2)throw e;wo=latest;}
 }
 return wo;
}
export async function syncOrderAfter(ctx:OrgContext,id:string,source:string){
 if(!/^WO\d{8}(?:_[1-9]\d{0,8})?$/.test(id))return;
 try{const fresh=await getDoc(root(ctx)+'/work_orders/'+id);if(!fresh)return;const policy=ctx.workGroupPolicy||await loadWorkGroupPolicy(ctx.orgId,ctx.me);await syncWorkOrderState({...ctx,workGroupPolicy:policy},fresh,source);}catch(e){console.error('Maintenance status refresh failed',id,source,e);}
}
export async function syncProcurementOrderStates(ctx:OrgContext,ids:string[],source:string){
 const reqs=new Set(ids.filter(id=>/^REQ\d{9}$/.test(id)));if(!reqs.size)return;
 try{const whos=new Set<string>();for(const l of await listDocs(root(ctx)+'/mnt_supply_links'))if(reqs.has(str(l.data.requirementId)))whos.add(str(l.data.woCode));
 for(const wo of await listDocs(root(ctx)+'/work_orders'))if(!['closed','cancelled'].includes(str(wo.data.status))&&Object.values(object(wo.data.taskPlanning)).some(t=>Object.values(object(t)).some(r=>reqs.has(str(object(r).requirementId)))))whos.add(wo.id);
 for(const id of whos)await syncOrderAfter(ctx,id,source);}catch(e){console.error('Maintenance procurement status observation failed',source,e);}
}

// A called weekly PM schedule is a planning obligation, not execution authorization.
// Check every linked occurrence, including those allocated to split work orders.
async function pmSchedulePlanningBlocker(ctx:OrgContext,wo:Doc):Promise<string>{
 if(wo.data.source!=='preventive_maintenance')return '';
 if(!['scheduled','in_progress'].includes(str(wo.data.status)))return 'Complete planning and schedule every called occurrence.';
 const base=root(ctx),occ=rows(wo.data.pmOccurrences);
 if(!occ.length||object(wo.data.pmPlanningScope).source!=='published_catalogue')return 'Catalogue PM planning scope is missing.';
 const initial=[...new Set(occ.map(o=>str(o.batchId)).filter(Boolean))];
 if(!initial.length)return 'Called PM batch lineage is missing.';
 const batches=new Map<string,Doc>(),orderDocs=new Map<string,Doc>([[wo.id,wo]]),windows=new Map<string,Doc|null>();
 for(const id of initial){const b=await getDoc(base+'/maintenance_pm_batches/'+identifier(id));if(!b||b.data.status!=='called')return 'Called PM batch is missing or inactive.';batches.set(b.id,b);}
 const pairs=[...new Set([...batches.values()].map(b=>str(b.data.scheduleId)+'|'+str(b.data.weekStart)))];
 for(const pair of pairs){const [schedule,week]=pair.split('|');for(const b of await runQuery({from:[{collectionId:'maintenance_pm_batches'}],where:fieldEq('scheduleId',schedule)},base))if(b.data.weekStart===week&&b.data.status==='called')batches.set(b.id,b);}
 const ids=[...new Set([...batches.values()].flatMap(b=>texts(b.data.workOrderIds)))];
 if(!ids.length)return 'No work orders linked to called PM schedules.';
 for(let i=0;i<ids.length;i+=16)await Promise.all(ids.slice(i,i+16).map(async id=>{if(!orderDocs.has(id)){const d=await getDoc(base+'/work_orders/'+identifier(id));if(d)orderDocs.set(id,d);}}));
 for(const b of batches.values())for(const o of rows(b.data.occurrences)){const found=texts(b.data.workOrderIds).some(id=>rows(orderDocs.get(id)?.data.pmOccurrences).some(r=>r.id===o.id&&r.batchId===b.id));if(!found)return 'A called occurrence has no linked work order; reconcile the call.';}
 for(const id of ids){
  const doc=orderDocs.get(id);if(!doc||doc.data.source!=='preventive_maintenance')return 'A linked PM work order is missing.';
  const d=doc.data,tasks=tasksOf(doc),pending=tasks.filter(t=>!terminalTask(d.source,object(object(d.taskExecution)[str(t.id)]).status)&&!pmPastUnassigned(d,str(t.id),pmStoredZone(d)));
  if(!tasks.length)return 'A called work order has no planning tasks.';
  if(!pending.length)continue;
  if(!['scheduled','in_progress'].includes(str(d.status))||!str(object(d.readiness).at)||object(d.earlyClosureRequest).at)return 'Complete planning and schedule every called occurrence.';
  if(!object(d.riskReview).at||Number(object(d.riskReview).version)!==Number(d.assessmentTasksVersion)||!object(d.scheduleLock).at||object(d.scheduleLock).start!==d.scheduledStart||object(d.scheduleLock).end!==d.scheduledEnd)return 'Risk review or planning dates are not current.';
  if(stageApprovalPending(d,'after_readiness')||stageApprovalPending(d,'before_execution'))return 'A required work order approval is pending.';
  for(const t of pending){
   const tid=str(t.id),a=object(object(object(d.taskPlanning)[tid]).allocation),e=object(object(d.taskExecution)[tid]);
   const safetyReviewed=!!t.pmSafetyReviewedAt&&!!(t.registryTaskId||t.pmMasterSafetyReference||t.pmEquipmentProgramReference)||!!t.pmSafetyBypassedAt&&await safetyBypassInForce(ctx.orgId);
   if(!safetyReviewed||!texts(a.personnel).length||a.competenciesConfirmed!==true||!object(a.pmVerification).verifiedAt)return 'Complete task risk and qualified personnel verification.';
   if(plannedCoaching<Obj>(a).some(r=>!texts(r.supervisorUids).length))return 'Assign qualified supervision for the selected coaching skills before execution.';
   if(object(object(d.pmTaskExceptions)[tid]).status==='open')return 'Resolve open equipment-state exceptions.';
   const wid=str(e.windowId)||str(object(d.taskWindows)[tid]);if(!wid)return 'All called occurrences must be assigned to Maintenance Windows.';
   if(!windows.has(wid))windows.set(wid,await getDoc(base+'/maintenance_windows/'+identifier(wid)));
   const w=windows.get(wid);if(!w||!['scheduled','authorized','in_progress','completed'].includes(str(w.data.status))||!rows(w.data.tasks).some(x=>x.woCode===id&&x.taskId===tid))return 'A called occurrence has no current scheduled Maintenance Window.';
  }
 }
 return '';
}

/** Planner actions on the readiness checklist. */
/** A purchase requirement raised from planning needs the planner's verification of its cost center and GL account. */
function requirePostingVerified(b: Record<string, unknown>) {
    if (b.postingVerified !== true) throw new HttpError(400, 'Verify the cost center and GL account of this purchase before raising the requirement.');
}
async function planningAction(ctx: OrgContext, wo: Doc, action: string) {
    if (!['planning', 'plan_ready'].includes(str(wo.data.status))) throw new HttpError(409, 'The work order is no longer in planning.');
    await authority(ctx, wo, 'MNT.WO.plan', 'MNT.WO.PLAN');
    await requireStageApproval(ctx,wo,'before_assessment');
    const settings = await getDoc(`${root(ctx)}/maintenance_workflow_settings/default`);
    const jobRole = configuredMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',recordPath(wo),settings?.data.approverRoles);
    if (!maintenanceAssessmentReady(wo.data, jobRole))
        throw new HttpError(409, wo.data.source==='preventive_maintenance'?'Initialize or repair the catalogue-derived PM planning scope; no assessment is required.':'Approve the latest work assessment through the configured reviewer before planning.');
    const b = ctx.body;
    if (action === 'lock_schedule') {
        const start = requiredText(b.scheduledStart, 'Scheduled start', 10, 10),
            end = requiredText(b.scheduledEnd, 'Scheduled end', 10, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end)))
            throw new HttpError(400, 'Enter the scheduled dates as YYYY-MM-DD.');
        if (end < start) throw new HttpError(400, 'The scheduled end cannot be before the start.');
        const cycle=await getMaintenanceCycle(ctx);
        validateCycleDates(str(wo.data.maintenanceTypeCode),start,end,cycle,wo.data);
        const moves=validateStartDateMove(wo.data,start);
        const baseline=protectExpectedDates(wo.data,b);
        const changed = start !== wo.data.scheduledStart || end !== wo.data.scheduledEnd;
        const reason = str(b.note).trim().slice(0, 300);
        if (changed && reason.length < 10) throw new HttpError(400, 'Explain why the dates change (at least 10 characters).');
        const ca = object(wo.data.costApproval);
        // A move to another budget period needs a new cost approval against that period's budget.
        const periodMoved = periodOf(start) !== periodOf(str(wo.data.scheduledStart));
        await saveWo(ctx, wo, {
            ...baseline,scheduledStart: start, scheduledEnd: end,startDateMoves:moves,
            ...(start!==str(wo.data.scheduledStart)?{currentCycleAdmission:{startDay:cycle.startDay,timeZone:cycle.timeZone,version:cycle.version,at:nowIso()}}:{}),
            dateChanges:changed?[...rows(wo.data.dateChanges),{at:nowIso(),by:ctx.uid,name:name(ctx),fromStart:str(wo.data.scheduledStart),fromEnd:str(wo.data.scheduledEnd),toStart:start,toEnd:end,reason}]:rows(wo.data.dateChanges),
            scheduleLock: { start, end, at: nowIso(), by: ctx.uid, name: name(ctx) },
            ...(periodMoved && str(ca.status) ? { costApproval: { ...ca, status: 'superseded' } } : {}),
        }, 'plan.schedule_locked', `${start} to ${end}${changed ? ' · ' + reason : ''}${periodMoved && str(ca.status) ? ' · cost approval superseded (period changed)' : ''}`);
        return { ok: true };
    }
    if (action === 'review_risk') {
        const note = requiredText(b.note, 'Risk review notes', 10, 1000);
        const tasks = tasksOf(wo).filter(t=>!pmPastUnassigned(wo.data,str(t.id),pmStoredZone(wo.data)));
        for(const task of tasks)await pmRegistrySafety(ctx,wo,task);
        if (!tasks.every((t) => (wo.data.source==='preventive_maintenance'&&(terminalTask(wo.data.source,object(object(wo.data.taskExecution)[str(t.id)]).status)||!!t.pmMasterSafetyReference||!!t.pmEquipmentProgramReference))||rows(t.risk).length||str(object(t.registrySafety).assessmentCompletedAt)||str(object(t.registrySafety).assessmentVerifiedAt)) && !(relaxSafety(await safetyBypassActive(ctx),ctx,'planning.task_risk'))) throw new HttpError(409, 'Every task needs its preliminary risk assessment before review.');
        await saveWo(ctx, wo, { riskReview: { version: Number(wo.data.assessmentTasksVersion) || 0, at: nowIso(), by: ctx.uid, name: name(ctx), note,
            hazards: tasks.reduce((n, t) => n + rows(t.risk).length, 0), permits: [...new Set(tasks.flatMap((t) => texts(t.permitCodes)))] } }, 'plan.risk_reviewed', note);
        return { ok: true };
    }
    if (action === 'submit_cost') {
        const ready = await readiness(ctx, wo);
        const allowance = b.allowance === undefined || b.allowance === '' ? Number(object(wo.data.costPlan).allowance) || 0 : Number(b.allowance);
        if (!Number.isFinite(allowance) || allowance < 0 || allowance > 1e12) throw new HttpError(400, 'Enter a valid allowance (0 or more).');
        const est = estimateOf(wo, ready.items, allowance);
        const current = await costApprovalOf(ctx.orgId, wo, est);
        if (current.status === 'pending') throw new HttpError(409, `${current.requestId} is already waiting for approval.`);
        if (current.current && current.status === 'approved') throw new HttpError(409, 'The current estimate is already approved.');
        const out = await submitCost(ctx, wo, est, b);
        await saveWo(ctx, wo, { costApproval: out.costApproval, costPlan: out.costPlan, plannedBy: ctx.uid, plannedByName: name(ctx) }, 'plan.cost_submitted', `${out.requestId} · ${est.total}`);
        return { ok: true, requestId: out.requestId };
    }
    if (action === 'verify_posting') {
        if (wo.data.source === 'preventive_maintenance') throw new HttpError(409, 'PM work posts through the stores issue voucher confirmation.');
        const plan = await verifiedPostingPlan(ctx, wo, b as Obj, name(ctx));
        await saveWo(ctx, wo, { postingPlan: plan }, 'plan.posting_verified', `${rows(plan.split).map((x) => `${str(x.code)} ${Number(x.pct)}%`).join(', ')} · ${rows(plan.spares).map(s=>str(s.glCode)).join(', ')} spare GL account(s) verified`.slice(0, 300));
        await refreshPlannedSlips(ctx,wo,plan);
        return { ok: true };
    }
    if (action === 'confirm_readiness') {
        if(groupAt(ctx.workGroupPolicy,recordPath(wo)))await requireMaintenanceRole(ctx,'MNT.WO.RELEASE',recordPath(wo));
        const check = await planChecklist(ctx, wo);
        if (!check.ready) {
            const open = check.items.filter((i) => !i.done).map((i) => i.label);
            throw new HttpError(409, `Not ready yet: ${[...open, ...check.problems].slice(0, 6).join('; ')}.`);
        }
        // Test-mode safety bypass: what was bypassed is recorded on the order (risk review and PM task safety reviews),
        // so later checks see it; they accept it only while the bypass stays in force.
        const at = nowIso(), safetyOff = await safetyBypassActive(ctx);
        const riskBypassed = check.items.some((i) => i.key === 'risk' && (i as { bypassed?: boolean }).bypassed === true);
        const pmUnreviewed: string[] = [];
        if (safetyOff) for (const t of tasksOf(wo)) if (await pmSafetyReviewGap(ctx, wo, t)) pmUnreviewed.push(str(t.id));
        if (riskBypassed) relaxSafety(true, ctx, 'planning.risk_review');
        if (pmUnreviewed.length) relaxSafety(true, ctx, 'planning.pm_safety_review');
        const bypassRules = [...new Set((ctx.bypassed ?? []).filter((r) => r.startsWith('mnt.safety_bypass.')))];
        const bypassPatch: Obj = {
            ...(riskBypassed ? { riskReview: { version: Number(wo.data.assessmentTasksVersion) || 0, at, by: ctx.uid, name: name(ctx), note: 'Bypassed in test mode (safety bypass)', bypassed: true, hazards: 0, permits: [] } } : {}),
            ...(pmUnreviewed.length ? { assessmentTasks: tasksOf(wo).map((t) => (pmUnreviewed.includes(str(t.id)) ? { ...t, pmSafetyBypassedAt: at, pmSafetyBypassedBy: ctx.uid } : t)) } : {}),
            ...(bypassRules.length ? { safetyBypass: { at, by: ctx.uid, name: name(ctx), stage: 'readiness', rules: [...new Set([...texts(object(wo.data.safetyBypass).rules), ...bypassRules])].slice(0, 40) } } : {}),
        };
        await saveWo(ctx, wo, { ...bypassPatch, status: 'released', readiness: { at, by: ctx.uid, name: name(ctx), estimate: check.estimate.total }, releasedBy: ctx.uid, releasedByName: name(ctx), releasedAt: at, releaseEstimate: check.estimate.total },
            'plan.readiness_confirmed', `Estimate ${check.estimate.total}${bypassRules.length ? ' · safety checks bypassed in test mode: ' + bypassRules.map((r) => r.replace('mnt.safety_bypass.', '')).join(', ') : ''}`.slice(0, 500));
        return { ok: true };
    }
    throw new HttpError(400, 'Unknown planning action.');
}
/**
 * How the chosen employees cover the task's HRM competencies (skills held on their user records). Advisory: a gap is
 * shown to the planner and, when the plan is saved anyway, acknowledged and recorded on the allocation.
 */

async function allocationSkills(task: Obj, personnel: string[]) {
 const required=[...new Set(texts(task.skillCodes))],ids=[...new Set(personnel)].slice(0,50).filter(id=>/^[A-Za-z0-9_-]{1,128}$/.test(id));
 const employees=required.length?await Promise.all(ids.map(async id=>({uid:id,skills:new Set(texts((await getDoc('users/'+id))?.data.skillCodes))}))):[];
 const names=new Map((required.length?await assessmentSkills():[]).map(x=>[x.code,x.label] as [string,string]));
 return trainingCoverage(required,employees,names);
}
function trainingClosureRows(d:Obj){
 return Object.entries(object(d.taskPlanning)).flatMap(([taskId,p])=>plannedCoaching<Obj>(object(object(p).allocation),!!object(object(d.taskExecution)[taskId]).startedAt).map(t=>({taskId,uid:str(t.uid),skillCode:str(t.skillCode),label:str(t.label),supervisorUids:texts(t.supervisorUids)}))).filter(t=>t.uid&&t.skillCode);
}
function trainingClosureEvidence(d:Obj,value:unknown,ctx:OrgContext){
 const expected=trainingClosureRows(d),submitted=rows(value);
 if(!expected.length)return [];
 if(submitted.length!==expected.length)throw new HttpError(400,'Record a technical competency verification outcome for each training assignment.');
 return expected.map(t=>{
  const matches=submitted.filter(v=>v.taskId===t.taskId&&v.uid===t.uid&&v.skillCode===t.skillCode),v=matches[0];
  if(matches.length!==1||!v||!['demonstrated','not_yet_competent','not_performed'].includes(str(v.outcome)))throw new HttpError(400,'Select a valid competency outcome for each training assignment.');
  const execution=object(object(d.taskExecution)[t.taskId]);
  if(str(v.outcome)!=='not_performed'&&(!execution.startedAt&&execution.status!=='completed'||!texts(execution.performers).includes(t.uid)&&!rows(d.timeLogs).some(l=>l.uid===t.uid&&l.taskId===t.taskId)))throw new HttpError(409,'Only actual participating personnel may receive a demonstrated or not-yet-competent result. Use Not performed when appropriate.');
  if(str(v.outcome)==='demonstrated'&&!t.supervisorUids.some(uid=>texts(execution.performers).includes(uid)||rows(d.timeLogs).some(l=>l.uid===uid&&l.taskId===t.taskId)))throw new HttpError(409,'A qualified supervisor must have actually participated for demonstrated training evidence.');
  return {...t,outcome:str(v.outcome),evidence:requiredText(v.evidence,'Training verification evidence',10,1000),verifiedBy:ctx.uid,verifiedAt:nowIso(),hrAwarded:false};
 });
}

async function resourceAction(ctx: OrgContext, wo: Doc, action: string) {
    if(wo.data.source==='preventive_maintenance'&&action==='allocate')await pmRole(ctx,'allocation',recordPath(wo));
     await requireStageApproval(ctx,wo,'before_assessment');
     const settings=await getDoc(`${root(ctx)}/maintenance_workflow_settings/default`);
     const jobRole=configuredMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',recordPath(wo),settings?.data.approverRoles);
     if(!maintenanceAssessmentReady(wo.data,jobRole))
         throw new HttpError(409,wo.data.source==='preventive_maintenance'?'Initialize or repair the catalogue-derived PM planning scope; no assessment is required.':'Approve the latest work assessment through the configured reviewer before allocating or sourcing resources.');
    await authority(ctx, wo, 'MNT.WO.plan', 'MNT.WO.PLAN');
    if (!['planning', 'plan_ready', 'released', 'scheduled', 'in_progress'].includes(str(wo.data.status)))
        throw new HttpError(409, 'Resource planning is locked after execution starts.');
    const b = ctx.body,
        task = tasksOf(wo).find((t) => t.id === str(b.taskId));
    if (!task) throw new HttpError(400, 'Select an assessed task.');
    if (object(object(wo.data.taskExecution)[str(task.id)]).startedAt)
        throw new HttpError(409, 'Resource planning is locked for a task once execution begins.');
    const spare = rows(task.spares).find((s) => s.id === str(b.resourceId)),
        service = rows(task.services).find((s) => s.id === str(b.resourceId));
    const planning = object(wo.data.taskPlanning),
        p = object(planning[str(task.id)]),
        previous = object(p[str(b.resourceId)]);
    let state: Obj = { ...previous },
        result: Obj = {};
    // Specialists and hired tools/equipment from the assessment are bought through procurement (manager approval and
    // chart of authority), so their cost is posted on service acceptance like any other service.
    if(action==='procure_external'||action==='secure_external'){
        const kind:ExternalKind=str(b.kind)==='hire'?'hire':'specialist';
        const tool=kind==='hire'?rows(task.toolRequirements).find(x=>x.id===str(b.resourceId)):null;
        if(kind==='specialist'&&!str(object(task.externalResource).type))throw new HttpError(400,'This task does not require an external specialist.');
        if(kind==='hire'&&!tool)throw new HttpError(400,'Select an assessed tool or equipment requirement.');
        const planKey=externalPlanKey(kind,str(tool?.id)),entry=object(p[planKey]);
        if(action==='procure_external'){
            if(str(entry.requirementId))throw new HttpError(409,'A purchase requirement is already raised for this resource ('+str(entry.requirementId)+'). Change it through Procurement.');
            if(kind==='specialist'&&object(p.externalSpecialist).at)throw new HttpError(409,'The external specialist is already confirmed.');
            if(kind==='hire'&&object(object(p.resourceBookings)[str(tool!.id)]).at)throw new HttpError(409,'Release the current booking before procuring a hire.');
            const catalogCode=requiredText(b.catalogCode,'Service catalogue entry',3,60);
            const spec=await catalogItemSpec('services',catalogCode);if(!spec)throw new HttpError(400,'Choose a service from the MEMS catalogue.');
            const executionDate=requiredText(b.dateRequired,'Date required',10,10);
            const budget=b.budget===undefined||b.budget===null||b.budget===''?null:Number(b.budget);
            if(budget!==null&&(!Number.isFinite(budget)||budget<0))throw new HttpError(400,'Enter a valid non-negative estimate.');
            const description=kind==='specialist'?'External specialist: '+str(object(task.externalResource).type):'Hire: '+str(tool!.name)+' × '+(Number(tool!.quantity)||1);
            const resourceId=externalResourceId(kind,str(tool?.id));
            requirePostingVerified(b);
            const requirementId=await createMaintenanceRequirement(ctx,{
                type:'service',source:'catalogue',requirement:description,technical:externalTechnical(kind,task,tool??{},{id:wo.id,window:resourceWindow(wo.data)}),
                categoryCode:spec.categoryCode,subcategoryCode:spec.subcategoryCode,familyCode:spec.familyCode,itemCode:spec.code,attributes:object(b.attributes),
                quantity:1,dateRequired:executionDate,urgency:['low','medium','high'].includes(str(b.urgency))?b.urgency:'medium',
                costCenterId:str(wo.data.costCenterId),glCode:b.glCode,budget,
            },{
                key:maintenanceKey(wo.id,str(task.id),resourceId),woCode:wo.id,taskId:task.id,resourceId,resourceKind:kind,description,quantity:1,serviceCode:spec.code,
                assessedRequirement:kind==='specialist'?object(task.externalResource):tool,assessmentVersion:Number(wo.data.assessmentTasksVersion)||1,
                executionDate,costCenterId:str(wo.data.costCenterId),planningGroup:planningGroup(wo),
            });
            await saveWo(ctx,wo,{taskPlanning:{...planning,[str(task.id)]:{...p,[planKey]:{...entry,kind,requirementId,executionDate,expectedCost:budget,status:'awaiting_procurement',raisedAt:nowIso(),raisedBy:ctx.uid}}}},'task.external.procure',kind+':'+requirementId);
            return {ok:true,requirementId};
        }
        const po=str(b.poId)?await getDoc(`${root(ctx)}/procurement_orders/${identifier(b.poId)}`):null;
        const problem=externalOrderProblem(po,b.lineNo,str(entry.requirementId));if(problem)throw new HttpError(409,problem);
        const line=rows(po!.data.lines).find(l=>Number(l.no)===Number(b.lineNo))!;
        await saveWo(ctx,wo,{taskPlanning:{...planning,[str(task.id)]:{...p,[planKey]:{...entry,poId:po!.id,lineNo:Number(line.no),vendorId:str(po!.data.vendorId),vendorName:str(po!.data.vendorName),cost:Number(line.net)||Number(line.total)||0,status:'secured',securedAt:nowIso(),securedBy:ctx.uid}}}},'task.external.secured',kind+':'+po!.id);
        return {ok:true};
    }
    if(action==='confirm_external_specialist'){
        const ext=object(task.externalResource);if(!ext.type)throw new HttpError(400,'This task does not require an external specialist.');
        const bought=object(p.externalSpecialist),po=str(bought.poId)?await getDoc(`${root(ctx)}/procurement_orders/${identifier(bought.poId)}`):null;
        if(!externalSecured(bought,!!po&&['open','sent','partial','full'].includes(str(po.data.status))))throw new HttpError(409,'Raise the purchase requirement for the specialist and link its approved purchase order before confirming availability.');
        const persons=Number(b.persons);if(!Number.isInteger(persons)||persons<Number(ext.persons)||persons>50)throw new HttpError(400,'Confirm sufficient specialist personnel.');
        const date=requiredText(b.availableDate,'Confirmed availability date',10,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw new HttpError(400,'Choose a valid availability date.');
        const externalSpecialist={...bought,provider:str(bought.vendorName)||str(po!.data.vendorName),reference:po!.id,persons,availableDate:date,note:requiredText(b.note,'Confirmation evidence',5),at:nowIso(),by:ctx.uid,name:name(ctx)};
        await saveWo(ctx,wo,{taskPlanning:{...planning,[str(task.id)]:{...p,externalSpecialist}}},'task.external_specialist.confirmed',str(task.id));return {ok:true};
    }
    // Read-only: how the chosen employees cover the task's competencies (advisory, shown live while allocating).
    if (action === 'skill_check') return { ...(await allocationSkills(task, texts(b.personnel))), coachingLimit: MAX_COACHING_SKILLS, pm: wo.data.source === 'preventive_maintenance' };
    if (action === 'allocate') {
        const ids = [...new Set(texts(b.personnel))];
        const rawOverhead=b.overheadRoles===undefined?rows(object(p.allocation).overheadRoles??task.overheadRoles):rows(b.overheadRoles);
        if(rawOverhead.length>30||new Set(rawOverhead.map(r=>str(r.roleCode))).size!==rawOverhead.length)throw new HttpError(400,'Duplicate or excessive overhead roles.');
        const roles=new Map((await assessmentExecutionRoles(ctx,wo)).roles.map(r=>[r.code,r]));
        const overheadRoles=rawOverhead.map(r=>{const role=roles.get(str(r.roleCode)),persons=Number(r.persons),hours=wo.data.source==='preventive_maintenance'?Number(task.hours):Number(r.hours);if(!role||!Number.isInteger(persons)||persons<1||persons>50||!Number.isFinite(hours)||hours<.25||hours>2000)throw new HttpError(400,'Choose a valid work group overhead role, headcount and hours.');return {roleCode:role.code,roleLabel:role.label,persons,hours};});
        const rolePlan=workRolePlan(task,overheadRoles,b.taskRoles,[...roles.values()]);
        const scoped=wo.data.source!=='preventive_maintenance'&&rolePlan.direct.length>0;
        const directPersons=scoped?rolePlan.demand.filter(r=>!r.overhead).reduce((n,r)=>n+r.persons,0):directHeadcount(task);
        const previousOverhead=rows(object(p.allocation).overheadRoles??task.overheadRoles);
        const overheadChanged=JSON.stringify(overheadRoles)!==JSON.stringify(previousOverhead);
        if(overheadChanged&&str(object(wo.data.costApproval).status)==='pending'){
            const current=await costApprovalOf(ctx.orgId,wo,estimateOf(wo,[]));
            if(current.status==='pending')throw new HttpError(409,'Resolve the pending cost approval before changing overhead resources.');
        }
        const requiredPersons=directPersons+overheadRoles.reduce((n,r)=>n+r.persons,0);
        // A PM team identical to the planner's saved named assignment is authoritative (role slots validated on save).
        const pmNamed=texts(object(object(wo.data.pmNamedAssignments)[str(task.id)]).personnel),pmNamedTeam=wo.data.source==='preventive_maintenance'&&pmNamed.length>0&&JSON.stringify([...pmNamed].sort())===JSON.stringify([...ids].sort());
        if(ids.length<requiredPersons&&!(pmNamedTeam&&ids.length>=directPersons))throw new HttpError(400,'Personnel: '+ids.length+' selected of '+requiredPersons+' required ('+directPersons+' direct, '+(requiredPersons-directPersons)+' overhead). Add '+(requiredPersons-ids.length)+' more distinct employee(s), or remove unnecessary overhead roles.');
        if(ids.length>50)throw new HttpError(400,'Select no more than 50 distinct employees.');
        const pool = await workGroupResourcePool(ctx.orgId, wo);
        const outside = requireOutsideGroupOptIn(ids, pool.people, b.includeOutsideGroup);
        const executionPool=await capacityContext(ctx);if(executionPool.active&&ids.some(id=>!executionPool.artisans.some(a=>a.id===id)))throw new HttpError(409,'All assigned employees must hold an active maintenance execution role.');
        let positions=null;
        if(scoped){
            try{positions=validateRoleTeam(rolePlan,b.roleTeam,executionPool.artisans,ids);}
            catch(e){throw new HttpError(400,e instanceof Error?e.message:'Check the planned roles and employees.');}
        }
        for (const id of ids) identifier(id);
        let pmVerification:Obj|null=null;
        if(wo.data.source==='preventive_maintenance'){
            const start=Date.parse(str(b.pmProposedStart)),hours=Number(task.hours),end=start+hours*3600000;
            if(!Number.isFinite(start)||!Number.isFinite(end)||hours<=0||hours>72)throw new HttpError(400,'Verify the selected personnel against a proposed activity interval before saving.');
            const recommendation=await personnelRecommendations(ctx,wo,task,start,end,b.includeOutsideGroup===true);
            const directRoles=new Map<string,number>();for(const r of (Array.isArray(task.subtaskRoles)?rows(task.subtaskRoles.flat()):rows(task.internalRoleRequirements))){const code=str(r.roleCode);if(code)directRoles.set(code,Math.max(directRoles.get(code)||0,Number(r.persons)||0));}for(const r of overheadRoles)directRoles.set(r.roleCode,(directRoles.get(r.roleCode)||0)+r.persons);
            // Planner-authoritative: availability, overlapping work, loading, skills and headcount findings are advisory and recorded; work-group identity stays strict.
            const verification=pmAllocationFindings(ids,recommendation.people,{hours,requiredRoles:[...directRoles].map(([code,count])=>({code,count})),requiredSkills:recommendation.requiredSkills,requiredPeople:requiredPersons,namedTeam:pmNamedTeam});
            if(verification.blockers.length)throw new HttpError(409,verification.blockers.join('; '));
            if(b.pmPersonnelVerified!==true)throw new HttpError(400,'Verify the selected personnel before saving.');
            if(verification.warnings.length&&b.pmWarningsAcknowledged!==true)throw new HttpError(409,verification.warnings.join('; ')+' — acknowledge or choose another team.');
            pmVerification={start:new Date(start).toISOString(),end:new Date(end).toISOString(),personnel:ids,policyVersion:recommendation.policy?.version||0,warnings:verification.warnings,plannerAuthoritative:verification.warnings.length>0,namedTeam:pmNamedTeam,verifiedBy:ctx.uid,verifiedAt:nowIso()};
        }
        // Competency matching is advisory (PM records it in its own verification): a gap does not stop the plan, but the
        // planner must acknowledge it, and the missing skills are recorded on the allocation and in the audit history.
        const skillAssessment=await allocationSkills(task,ids),skillGaps=skillAssessment.missing;
        let coaching;
        try{coaching=coachingAssignments(skillAssessment,b.coachingSkillCodes);}
        catch(e){throw new HttpError(409,e instanceof Error?e.message:'Review the coaching selection.');}
        const trainingRequirements=coaching.requirements;
        if (skillGaps.length && b.skillGapsAcknowledged !== true && !(wo.data.source==='preventive_maintenance'&&b.pmWarningsAcknowledged===true))
            throw new HttpError(409, `The allocated employees do not hold: ${skillGaps.map((x) => x.label).join(', ')}. Acknowledge the competency gap to save, or choose other employees.`);
        if ((typeof object(task.assessmentSetup).equipment!=='boolean'||task.toolboxSufficient===true)&&b.toolsReady!==true||b.competenciesConfirmed!==true)
            throw new HttpError(400, 'Confirm tool availability and personnel competencies.');
        await saveWo(
            ctx,
            wo,
            {
                taskPlanning: {
                    ...planning,
                    [str(task.id)]: {
                        ...p,
                        allocation: {
                            personnel: ids,
                            ...(positions||{}),
                            overheadRoles,
                            workGroupId: pool.group?.id || '',
                            workGroupCode: pool.group?.code || '',
                            workGroupVersion: pool.group?.version || 0,
                            outsideGroupPersonnel: outside,
                            outsideGroupOptIn: outside.length > 0,
                            toolsReady: b.toolsReady===true,
                            competenciesConfirmed: true,
                            trainingTag:trainingRequirements.length>0,trainingRequirements,coachingSkillCodes:coaching.codes,
                            ...(skillGaps.length ? { skillGaps, skillGapsAcknowledged: { at: nowIso(), by: ctx.uid, name: name(ctx) } } : { skillGaps: [] }),
                            ...(pmVerification?{pmVerification}:{}),
                            notes: str(b.note).trim().slice(0,2000),
                            by: ctx.uid,
                            at: nowIso(),
                        },
                    },
                },
                ...(overheadChanged&&str(object(wo.data.costApproval).status)?{costApproval:{...object(wo.data.costApproval),status:'superseded'}}:{}),
                plannedBy: ctx.uid,
                plannedByName: name(ctx),
            },
            'task.resources.allocated',
            (pool.group?.code || 'No work group configured') + (positions?' · '+positions.taskRoles.map(r=>r.key+' '+r.assessed+' → '+r.roleCode+' '+r.personnel.join(',')).join(' | ').slice(0,700):'') + (outside.length ? ' · Outside group (explicitly selected): ' + outside.join(', ') : ' · Work group team only')+(pmVerification&&texts(pmVerification.warnings).length?' · Planner-confirmed despite: '+texts(pmVerification.warnings).join('; ').slice(0,600):'')+(coaching.codes.length?' · Coaching selected: '+[...new Set(trainingRequirements.map(t=>t.label))].join(', '):'')+(skillGaps.length?' · Competency gap acknowledged: '+skillGaps.map(x=>x.label).join(', '):''),
        );
        return { ok: true };
    }
    if(action==='book_task_resource'||action==='release_task_resource'){
        const r=rows(task.toolRequirements).find(x=>x.id===str(b.resourceId));if(!r)throw new HttpError(400,'Select an assessed tool or equipment requirement.');
        const resourceBookings={...object(p.resourceBookings)};
        if(action==='release_task_resource'){delete resourceBookings[str(r.id)];}
        else{
            const window=resourceWindow(wo.data);if(!window)throw new HttpError(400,'Set work-order dates before booking resources.');
            const source=str(b.source),qty=Number(r.quantity),assetTags=[...new Set(texts(b.assetTags))];
            if(source==='registered'){
                if(!r.assetClassCode||assetTags.length!==qty)throw new HttpError(400,'Select enough distinct class-matched registered assets.');
                const orders=await listDocs(root(ctx)+'/work_orders');
                for(const tag of assetTags){if(!/^AST-\d{6}$/.test(tag))throw new HttpError(400,'Invalid asset tag.');const a=await getDoc(root(ctx)+'/assets/'+tag);if(!a||a.data.classCode!==r.assetClassCode||a.data.siteId!==wo.data.siteId||!(await assetUsable(a)))throw new HttpError(400,'Asset '+tag+' is not eligible.');const clash=bookingConflict(orders,wo.id,str(task.id),str(r.id),tag,window.start,window.end);if(clash)throw new HttpError(409,tag+' is already booked for '+clash+' during these dates.');}
            }else if(source!=='external'&&(source!=='legacy'||r.assetClassCode))throw new HttpError(400,'Choose registered asset or confirmed external supply.');
            let reference=source==='registered'?'':source==='legacy'?requiredText(b.reference,'Confirmed availability reference',5):'';
            if(source==='external'){
                // External hire is bought: the booking needs the approved purchase order raised for it.
                const hire=object(p[externalPlanKey('hire',str(r.id))]),po=str(hire.poId)?await getDoc(`${root(ctx)}/procurement_orders/${identifier(hire.poId)}`):null;
                if(!externalSecured(hire,!!po&&['open','sent','partial','full'].includes(str(po.data.status))))throw new HttpError(409,'Raise the hire purchase requirement and link its approved purchase order before booking external supply.');
                reference=po!.id;
            }
            resourceBookings[str(r.id)]={source,assetTags:source==='registered'?assetTags:[],quantity:qty,reference,...window,at:nowIso(),by:ctx.uid};
        }
        await saveWo(ctx,wo,{taskPlanning:{...planning,[str(task.id)]:{...p,resourceBookings}}},action==='book_task_resource'?'task.resource.booked':'task.resource.released',str(r.id));return {ok:true};
    }
    if (!spare && !service) throw new HttpError(400, 'Select an assessed spare or service.');
    if (action === 'match_spare') {
        if (!spare) throw new HttpError(400, 'Select a spare requirement.');
        const materialId = identifier(b.materialId),
            warehouseId = identifier(b.warehouseId),
            m = await materialIn(ctx.orgId, materialId, warehouseId);
        if (!m || !['approved', 'active'].includes(str(m.data.status))) throw new HttpError(409, 'Select an approved warehouse material.');
        if (previous.reservationId) throw new HttpError(409, 'Reassess before changing a reserved material.');
        requiredText(b.note, 'Technical equivalence review');
        state = {
            ...state,
            materialId,
            warehouseId,
            status: 'matched',
            equivalenceReview: str(b.note),
            matchedBy: ctx.uid,
            matchedAt: nowIso(),
        };
    } else if (action === 'candidate') {
        if (!spare) throw new HttpError(400, 'Select a spare requirement.');
        if (previous.materialId || previous.reservationId)
            throw new HttpError(409, 'This spare is already matched or reserved. Use the existing approved material.');
        const candidateId = maintenanceKey(wo.id, str(task.id), str(spare.id));
        const path = `${root(ctx)}/material_creation_candidates/${candidateId}`;
        const existing = await getDoc(path);
        if (existing?.data.materialDraftId)
            throw new HttpError(409, 'The material draft has already been created. Complete its normal Materials Master approval.');
        if (existing && existing.data.assessmentVersion !== wo.data.assessmentTasksVersion)
            throw new HttpError(409, 'Reassess this work order before updating an outdated material candidate.');
        const code = str(b.catalogCode) || str(spare.catalogCode);
        const spec = code ? await catalogItemSpec('materials', code) : null;
        if (code && !spec)
            throw new HttpError(400, 'Choose a valid approved technical catalogue specification.');
        const attrs = { ...object(spare.attributes), ...object(b.attributes) };
        const reason = requiredText(b.note, 'Planner specification review', 5, 500);
        const status = spec ? 'ready_for_material_creation' : 'needs_specification';
        // Assessment owns the required quantity and technical description.
        // Planner queues a proposal; an authorized Materials Master maintainer
        // validates specifications and creates the material using PRC governance.
        const candidate: Obj = {
            woCode: wo.id, taskId: task.id, spareId: spare.id,
            assemblyId: str(task.assemblyId) || str(wo.data.assemblyId),
            equipmentId: str(task.equipmentId) || str(wo.data.unitId),
            assessmentVersion: wo.data.assessmentTasksVersion,
            source: str(spare.source), description: str(spare.description),
            qty: Number(spare.qty), uom: str(spare.uom),
            catalogCode: code, catalogueSpecification: spec ? (spec as unknown as Obj) : null,
            procurementWarehouseId: str(spare.warehouseId),
            attributes: attrs, plannerNotes: reason, status,
            createdBy: str(existing?.data.createdBy) || ctx.uid,
            createdAt: str(existing?.data.createdAt) || nowIso(),
            updatedBy: ctx.uid, updatedAt: nowIso(),
        };
        await commit([{
            path, fields: candidate,
            ...(existing ? { updateTime: existing.updateTime } : { exists: false }),
        }]);
        state = { ...state, candidateId, status, materialDraftId: '' };
        result = { candidateId, status };
    } else if (action === 'reserve') {
        if (!spare) throw new HttpError(400, 'Select a spare requirement.');
        await reserveTaskSpare(ctx, wo, task, spare, previous);
        await event(ctx, 'task.spare.reserved', wo.id, str(task.id));
        if(b.createSlip===true)return {ok:true,slipIds:await slipForReservation(ctx,wo,maintenanceKey(wo.id,str(task.id),str(spare.id)),str(b.receivedBy),str(wo.data.scheduledStart))};
        return { ok: true };
    } else if (action === 'secure_spare' || (action === 'procure' && spare)) {
        // Warehouse first: reserve what is usable and uncommitted, then cover only the shortage, by linking an
        // existing open replenishment or raising (or reusing) this task's procurement requirement.
        if (!spare) throw new HttpError(400, 'Select a spare requirement.');
        const materialId = str(previous.materialId) || (['warehouse', 'material'].includes(str(spare.source)) ? str(spare.materialId) : '');
        const warehouseId = (str(b.warehouseId) ? identifier(b.warehouseId) : '') || str(previous.warehouseId) || str(spare.warehouseId);
        if (!materialId)
            throw new HttpError(409, 'This spare has no approved material code yet. Material creation and approval must complete first; the need is then pushed to procurement automatically.');
        const m = await materialIn(ctx.orgId, materialId, warehouseId);
        if (!m || !['approved', 'active'].includes(str(m.data.status)))
            throw new HttpError(409, 'Choose a warehouse where this approved material is stocked (material approval and warehouse extension must be complete).');
        await maintenancePermission(ctx, 'INV.issue', await nodePath(ctx.orgId, warehouseId));
        const key = maintenanceKey(wo.id, str(task.id), str(spare.id));
        let current = wo;
        if (action === 'secure_spare') {
            await reserveTaskSpare(ctx, wo, task, spare, { ...previous, materialId, warehouseId });
            current = (await getDoc(`${root(ctx)}/work_orders/${wo.id}`))!;
        }
        const reservation = await getDoc(`${root(ctx)}/inventory_reservations/${key}`);
        if (reservation && (str(reservation.data.warehouseId) !== warehouseId || str(reservation.data.materialId) !== materialId) && Number(reservation.data.qty) > 0)
            throw new HttpError(409, 'Release the existing reservation before sourcing from another warehouse.');
        const reserved = (Number(reservation?.data.qty) || 0) + (Number(reservation?.data.issued) || 0);
        const shortage = Math.max(0, Number(spare.qty) - reserved);
        const cp = object(object(current.data.taskPlanning)[str(task.id)]),
            cur = object(cp[str(spare.id)]);
        state = { ...cur, materialId, warehouseId };
        // A reservation can succeed even if the remaining purchase still needs a GL.
        // Give Stores a slip for the reserved balance and reuse it on retry.
        const slipIds=action==='secure_spare'&&Number(reservation?.data.qty)>0
            ?await slipForReservation(ctx,current,key,str(b.receivedBy),str(b.dateRequired)||str(current.data.scheduledStart)):[];
        if (!shortage) {
            if (action === 'procure') throw new HttpError(409, 'No shortage remains.');
            await event(ctx, 'task.spare.secured', wo.id, `${str(task.id)}/${str(spare.id)} reserved in full`);
            return { ok: true, reserved, shortage: 0,slipIds };
        }
        const linkDoc = await getDoc(linkPath(ctx.orgId, key));
        const trace = linkDoc && linkDoc.data.status === 'active' ? (await procurementTrace(ctx.orgId, [str(linkDoc.data.requirementId)])).get(str(linkDoc.data.requirementId)) : undefined;
        let requirementId = '',
            kind: 'maintenance' | 'replenishment' = 'maintenance';
        if (linkDoc && linkDoc.data.status === 'active' && trace?.open && Number(linkDoc.data.qty) >= shortage) {
            requirementId = str(linkDoc.data.requirementId);
            kind = str(linkDoc.data.kind) === 'replenishment' ? 'replenishment' : 'maintenance';
            if (kind === 'maintenance' && trace.stage === 'verification') {
                requirePostingVerified(b);
                await createMaintenanceRequirement(ctx, { glCode: b.glCode, dateRequired: b.dateRequired || str(spare.requiredDate) || expectedDates(wo.data).expectedStart, urgency: b.urgency, budget: b.budget ?? null }, { key, woCode: wo.id, taskId: task.id, resourceId: spare.id });
            }
        } else {
            const cover = await openReplenishmentCover(ctx.orgId, materialId, warehouseId, shortage, key);
            if (cover) {
                requirementId = cover.requirementId;
                kind = 'replenishment';
            } else {
                const uom = PROCUREMENT_UNITS.find((u) => u.active && u.selectable && (u.code === str(spare.uom) || u.code === str(m.data.uom) || u.symbol.toLowerCase() === str(spare.uom).toLowerCase()));
                if (!str(b.glCode)) throw new HttpError(400, (slipIds.length?'Reserved stock is on Stores issue slip '+slipIds.join(', ')+'. ':'')+`No open supply covers the shortage of ${shortage}. Choose the GL account and date required to raise the purchase requirement.`);
                requirePostingVerified(b);
                requirementId = await createMaintenanceRequirement(
                    ctx,
                    {
                        type: 'material',
                        source: 'warehouse',
                        requirement: str(spare.description) || str(m.data.name),
                        technical: [str(spare.specifications), str(spare.function) ? 'Function: ' + str(spare.function) : '', `Work order ${wo.id}, task ${str(task.title) || str(task.description)}`].filter(Boolean).join('\n'),
                        categoryCode: str(m.data.categoryCode),
                        subcategoryCode: str(m.data.subcategoryCode),
                        familyCode: str(m.data.familyCode),
                        materialId,
                        warehouseId,
                        quantity: shortage,
                        uomCode: uom?.code || str(b.uomCode),
                        dateRequired: b.dateRequired || str(spare.requiredDate) || expectedDates(wo.data).expectedStart,
                        urgency: ['low', 'medium', 'high'].includes(str(b.urgency)) ? b.urgency : 'medium',
                        costCenterId: warehouseId,
                        glCode: b.glCode,
                        budget: b.budget ?? null,
                    },
                    {
                        key,
                        woCode: wo.id,
                        taskId: task.id,
                        resourceId: spare.id,
                        description: spare.description,
                        quantity: shortage,
                        assessedRequirement: spare,
                        assessmentVersion: Number(wo.data.assessmentTasksVersion) || 1,
                        costCenterId: str(wo.data.costCenterId),
                        planningGroup: planningGroup(wo),
                        attachments: [str(spare.photoPath), ...texts(spare.attachments)].filter(Boolean),
                    },
                );
            }
        }
        await commit([
            {
                path: linkPath(ctx.orgId, key),
                fields: { woCode: wo.id, taskId: str(task.id), resourceId: str(spare.id), requirementId, kind, qty: shortage, materialId, warehouseId, status: 'active', at: nowIso(), by: ctx.uid },
            },
        ]);
        state = { ...state, requirementId, supplyKind: kind, status: kind === 'replenishment' ? 'linked_replenishment' : 'awaiting_procurement' };
        result = { requirementId, kind, reserved, shortage,slipIds };
        wo = current;
    } else if (action === 'service_sourcing') {
        // The planner confirms the supplier category and a qualified registered vendor, or routes the need to
        // supplier onboarding when no suitable approved vendor exists. Never a free-text vendor.
        if (!service) throw new HttpError(400, 'Select a service.');
        if (str(previous.requirementId)) throw new HttpError(409, 'Supplier sourcing is fixed once the purchase requirement is raised. Change it through Procurement.');
        const category = (await supplierCategories()).find((c) => c.code === str(b.supplierCategory));
        if (!category) throw new HttpError(400, 'Choose the supplier category.');
        const make = await equipmentMake(ctx.orgId, wo);
        const q = { supplierCategory: category.code, categoryCode: str(service.categoryCode), subcategoryCode: str(service.subcategoryCode), make };
        const at = nowIso();
        if (str(b.preferredVendorId)) {
            const vendor = await requireQualifiedVendor(ctx.orgId, identifier(b.preferredVendorId), q);
            const shortlist=[...new Set([vendor.id,...texts(b.shortlistedVendorIds)])];if(shortlist.length>3)throw new HttpError(400,'Shortlist up to three qualified vendors, including the preferred vendor.');
            const shortlistedVendors=await Promise.all(shortlist.map(id=>requireQualifiedVendor(ctx.orgId,identifier(id),q)));
            state = {
                ...state,
                status: 'sourcing_confirmed',
                sourcing: { supplierCategory: category.code, supplierCategoryLabel: category.label, preferredVendorId: vendor.id, preferredVendorName: vendor.name, shortlistedVendorIds:shortlist,shortlistedVendors:shortlistedVendors.map(v=>({id:v.id,name:v.name})), manufacturerMatch: vendor.manufacturerMatch, by: ctx.uid, at },
            };
        } else {
            const { vendors } = await qualifiedServiceVendors(ctx.orgId, q);
            const reason = requiredText(b.onboardingReason, 'Reason no approved vendor is suitable', vendors.length ? 20 : 10, 600);
            const suggested = requiredText(b.suggestedVendor, 'Suggested supplier name', 3, 120);
            const onboardingRequestId = await raiseSupplierOnboarding(ctx, wo, task, service, { supplierCategory: category, name: suggested, contact: str(b.suggestedContact).trim().slice(0, 160), reason });
            state = {
                ...state,
                status: 'awaiting_supplier_onboarding',
                sourcing: { supplierCategory: category.code, supplierCategoryLabel: category.label, preferredVendorId: '', preferredVendorName: '', onboardingRequestId, suggestedVendor: suggested, approvedAlternatives: vendors.length, by: ctx.uid, at },
            };
        }
        result = { status: state.status };
    } else if (action === 'procure') {
        // External service → Procurement Requirement, carrying the full scope, supplier category and preferred vendor.
        if (!service) throw new HttpError(400, 'Select a service.');
        const sourcing = object(previous.sourcing);
        if (!str(sourcing.supplierCategory)) throw new HttpError(409, 'Confirm the supplier category and vendor (or supplier onboarding) first.');
        if (str(sourcing.preferredVendorId))
            await requireQualifiedVendor(ctx.orgId, str(sourcing.preferredVendorId), {
                supplierCategory: str(sourcing.supplierCategory), categoryCode: str(service.categoryCode), subcategoryCode: str(service.subcategoryCode), make: await equipmentMake(ctx.orgId, wo),
            });
        const executionDate=str(b.dateRequired)||str(previous.executionDate)||str(service.executionDate)||str(wo.data.scheduledStart)||expectedDates(wo.data).expectedStart;
        const plannedEstimate=b.budget===undefined||b.budget===null||b.budget===''?previous.expectedCost??service.expectedCost??null:Number(b.budget);
        if(plannedEstimate!==null&&(!Number.isFinite(Number(plannedEstimate))||Number(plannedEstimate)<0))throw new HttpError(400,'Enter a valid non-negative service estimate.');
        const technical = [
            `Scope: ${str(service.scope)}`,
            str(service.instructions) && `Instructions: ${str(service.instructions)}`,
            `Deliverables: ${str(service.deliverables)}`,
            `Acceptance: ${str(service.acceptanceCriteria)}`,
            `Competencies: ${str(service.qualifications)}${str(service.certifications) ? '; certifications: ' + str(service.certifications) : ''}`,
            (service.personnel || service.durationHours) && `Personnel ${Number(service.personnel) || '—'}, duration ${Number(service.durationHours) || '—'} h`,
            `Supplier category: ${str(sourcing.supplierCategoryLabel)}${str(sourcing.preferredVendorName) ? '; preferred vendor ' + str(sourcing.preferredVendorName) + ' (' + str(sourcing.preferredVendorId) + ')' : '; supplier onboarding requested: ' + str(sourcing.suggestedVendor)}`,
            `Work order ${wo.id}, task ${str(task.title) || str(task.description)}; planning group ${planningGroup(wo).label}`,
        ]
            .filter(Boolean)
            .join('\n');
        requirePostingVerified(b);
        const requirementId = await createMaintenanceRequirement(
            ctx,
            {
                type: 'service',
                source: str(service.catalogCode) ? 'catalogue' : 'description',
                requirement: service.description,
                technical,
                categoryCode: str(service.categoryCode),
                subcategoryCode: str(service.subcategoryCode),
                familyCode: str(service.classCode),
                itemCode: str(service.catalogCode),
                attributes: object(service.attributes),
                quantity: 1,
                dateRequired: executionDate,
                urgency: ['low', 'medium', 'high'].includes(str(b.urgency)) ? b.urgency : 'medium',
                costCenterId: str(wo.data.costCenterId),
                glCode: b.glCode,
                budget: plannedEstimate,
            },
            {
                key: maintenanceKey(wo.id, str(task.id), str(service.id)),
                woCode: wo.id,
                taskId: task.id,
                resourceId: service.id,
                description: service.description,
                quantity: Number(service.quantity) || 1,
                serviceCode: str(service.catalogCode),
                assessedRequirement: service,
                assessmentVersion: Number(wo.data.assessmentTasksVersion) || 1,
                supplierCategory: str(sourcing.supplierCategory),
                supplierCategoryLabel: str(sourcing.supplierCategoryLabel),
                preferredVendor: str(sourcing.preferredVendorId) ? { id: str(sourcing.preferredVendorId), name: str(sourcing.preferredVendorName) } : null,
                supplierOnboardingRequestId: str(sourcing.onboardingRequestId),
                executionDate,
                costCenterId: str(wo.data.costCenterId),
                planningGroup: planningGroup(wo),
                attachments: texts(service.attachments),
                proposedVendors: await Promise.all(
                    (str(sourcing.preferredVendorId)?[...new Set([str(sourcing.preferredVendorId),...texts(sourcing.shortlistedVendorIds)])]:[]).map(async (id) => {
                        const vendor = await requireQualifiedVendor(ctx.orgId,id,{supplierCategory:str(sourcing.supplierCategory),categoryCode:str(service.categoryCode),subcategoryCode:str(service.subcategoryCode),make:await equipmentMake(ctx.orgId,wo)});
                        return { id, name: vendor.name };
                    }),
                ),
            },
        );
        state = { ...state, requirementId, executionDate, expectedCost:plannedEstimate, status: 'awaiting_procurement' };
        result = { requirementId };
    } else if (action === 'secure_service') {
        if (!service) throw new HttpError(400, 'Select a service.');
        const po = await getDoc(`${root(ctx)}/procurement_orders/${identifier(b.poId)}`);
        const line = rows(po?.data.lines).find((l) => Number(l.no) === Number(b.lineNo));
        if (!po || !['open', 'sent', 'partial', 'full'].includes(str(po.data.status)) || !line || line.type !== 'service')
            throw new HttpError(409, 'Choose an approved service purchase-order line.');
        const reqId = str(previous.requirementId);
        if (
            !reqId ||
            !(
                po.data.requirementId === reqId ||
                po.data.requirementNumber === reqId ||
                texts(po.data.requirementIds).includes(reqId) ||
                line.requirementId === reqId
            )
        )
            throw new HttpError(409, 'The service purchase order must originate from this task purchase requirement.');
        state = {
            ...state,
            poId: po.id,
            lineNo: line.no,
            vendorId: po.data.vendorId || '',
            vendorName: str(po.data.vendorName),
            cost: Number(line.net) || Number(line.total) || 0,
            readyAt: requiredText(b.readyAt, 'Service readiness date'),
            scopeConfirmation: requiredText(b.note, 'Service scope confirmation'),
            status: 'secured',
        };
    } else throw new HttpError(400, 'Unknown resource action.');
    // Re-read the planning map from the record being saved (a reservation may have just updated it).
    const latest = object(wo.data.taskPlanning),
        latestTask = object(latest[str(task.id)]);
    await saveWo(
        ctx,
        wo,
        {
            taskPlanning: { ...latest, [str(task.id)]: { ...latestTask, [str((spare || service)!.id)]: state } },
            plannedBy: ctx.uid,
            plannedByName: name(ctx),
        },
        'task.resource.' + action,
    );
    return { ok: true, ...result };
}

export const EQUIPMENT_WINDOW = 'equipment_v2';
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Offset (ms) of a time zone from UTC at an instant. */
function zoneOffset(ms: number, timeZone: string) {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - ms;
}
/** The UTC instant of a local date and time in a time zone. */
export function zonedInstant(date: string, time: string, timeZone: string) {
    const guess = Date.parse(`${date}T${time}:00Z`);
    let t = guess - zoneOffset(guess, timeZone);
    const second = zoneOffset(t, timeZone);
    if (guess - second !== t) t = guess - second;
    return new Date(t).toISOString();
}

/**
 * A maintenance window is one piece of equipment on one date: start date, start time and duration (the end follows).
 * The planner fills it with as many ready work orders of that equipment as fit; no separate approval. Every task of
 * the chosen work orders is scheduled; people allocated to several tasks do them one after another. Isolation and
 * permit prerequisites are listed for verification before physical work starts.
 */
function verifiedPmIntervals(wo:Doc,selected?:Set<string>):VerifiedInterval[]{
 if(wo.data.source!=='preventive_maintenance')return [];
 return tasksOf(wo).filter(t=>!selected||selected.has(wo.id+'_'+str(t.id))).map(t=>{
 const id=str(t.id),o=rows(wo.data.pmOccurrences).find(o=>(str(o.taskId)||str(o.id))===id),v=object(object(object(object(wo.data.taskPlanning)[id]).allocation).pmVerification);
 return {id:wo.id+'_'+id,requiredState:str(o?.requiredMachineState),start:str(v.start),end:str(v.end)};
 });
}
async function windowSave(ctx: OrgContext) {
    const b = ctx.body,
        existing = b.windowId ? await currentWindow(ctx, b.windowId) : null;
    const readOnly = b.action === 'preview_window' || b.action === 'window_next_slot';
    // Adding ready work to a window needs no reason. Moving its time or taking work out does.
    const added = existing ? addedWorkOnly(existing.data, b) : [], addsOnly = added.length > 0;
    const changeReason = str(b.reason).trim() || (addsOnly ? 'Added ' + added.join(', ') : '');
    if (existing && !addsOnly && changeReason.length < 10 && !readOnly)
        throw new HttpError(400, 'Explain the reason for changing the window (at least 10 characters).');
    if (existing && ['in_progress', 'completed', 'superseded'].includes(str(existing.data.status)))
        throw new HttpError(409, 'A started, completed or replaced window cannot change.');
    if (existing && existing.data.model !== EQUIPMENT_WINDOW)
        throw new HttpError(409, 'This is an older production-line window. Create a new equipment window for its work orders; the old one is replaced.');
    const equipmentId = identifier(b.equipmentId);
    const equipment = await getDoc(`${root(ctx)}/structure/${equipmentId}`);
    if (!equipment || !['work_center', 'equipment'].includes(str(equipment.data.level))) throw new HttpError(400, 'Choose the equipment.');
    const date = str(b.date), startTime = str(b.startTime);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date) throw new HttpError(400, 'Choose a valid window date.');
    if (!TIME_RE.test(startTime)) throw new HttpError(400, 'Choose the start time (HH:MM).');
    const durationHours = Number(b.durationHours);
    if (!Number.isFinite(durationHours) || durationHours < 0.25 || durationHours > 72 || Math.round(durationHours * 4) !== durationHours * 4)
        throw new HttpError(400, 'Enter a duration from 0.25 to 72 hours, in quarter hours.');
    const timeZone = str(b.timeZone) || 'UTC';
    try {
        new Intl.DateTimeFormat('en', { timeZone });
    } catch {
        throw new HttpError(400, 'Choose a valid planning timezone.');
    }
    const start = zonedInstant(date, startTime, timeZone),
        end = new Date(Date.parse(start) + durationHours * 3600000).toISOString();
    if (b.action !== 'window_next_slot' && Date.parse(start) < Date.now() - 15 * 60000 && (!existing || existing.data.start !== start))
        throw new HttpError(400, 'The window cannot start in the past.');
    const ids = [...new Set(texts(b.workOrderIds))];
    if (!ids.length || ids.length > 30) throw new HttpError(400, 'Choose 1 to 30 work orders.');
    const wos: Doc[] = [];
    for (const id of ids) {
        const wo = await order(ctx, id);
        await authority(ctx, wo, 'MNT.WO.schedule', groupGateRole(ctx.workGroupPolicy,'MNT.WINDOW.LOCK',recordPath(wo))!==null?'MNT.WINDOW.LOCK':'MNT.WO.PLAN');
        if(wo.data.source==='preventive_maintenance')await pmRole(ctx,'booking',recordPath(wo));
        if (str(wo.data.unitId) !== equipmentId) throw new HttpError(400, `${id} is on other equipment (${str(wo.data.unitCode)}).`);
        const inThis = !!existing && texts(existing.data.workOrderIds).includes(id);
        const pmSplit=wo.data.source==='preventive_maintenance'&&['scheduled','in_progress'].includes(str(wo.data.status))&&!existing&&rows(b.tasks).some(t=>t.woCode===wo.id)&&rows(b.tasks).filter(t=>t.woCode===wo.id).every(t=>!str(object(wo.data.taskWindows)[str(t.taskId)])&&!terminalTask(wo.data.source,object(object(wo.data.taskExecution)[str(t.taskId)]).status)&&!object(object(wo.data.taskExecution)[str(t.taskId)]).startedAt);
        if (!confirmedForWindow(wo)||!(str(wo.data.status) === 'released' || pmSplit || (inThis && str(wo.data.status) === 'scheduled')))
            throw new HttpError(409, `${id}: the planner must confirm readiness on the work order first.`);
        if(object(wo.data.earlyClosureRequest).at)throw new HttpError(409,'Work order is pending early closure.');
        await requireStageApproval(ctx,wo,'before_assessment');
        await requireStageApproval(ctx,wo,'after_readiness');
        const ready = await readiness(ctx, wo);
        if (!ready.ready) throw new HttpError(409, `${id} is no longer ready: ${ready.problems.slice(0, 3).join(' ')}`);
        wos.push(wo);
    }
    // Tasks: every not-started task of the chosen work orders. People allocated to several tasks do them in turn.
    const selected: ScheduleTask[] = [];
    const offsets=object(b.manualOffsets);
    const superseded = new Map<string, Doc>();
    // Optionally only some tasks of a work order (the rest go to a later window); by default all of them.
    const chosen = new Set(rows(b.tasks).map((x) => `${str(x.woCode)}_${str(x.taskId)}`));
    for (const key of chosen)
        if (!wos.some((wo) => tasksOf(wo).some((t) => `${wo.id}_${str(t.id)}` === key))) throw new HttpError(400, 'Choose tasks of the selected work orders.');
    for (const wo of wos)
        for (const t of tasksOf(wo)) {
            if (object(object(wo.data.taskExecution)[str(t.id)]).startedAt||wo.data.source==='preventive_maintenance'&&(terminalTask(wo.data.source,object(object(wo.data.taskExecution)[str(t.id)]).status)||pmPastUnassigned(wo.data,str(t.id),pmStoredZone(wo.data)))) continue;
            // A work order with chosen tasks contributes only those; one without contributes all its tasks.
            const picksHere = [...chosen].some((k) => k.startsWith(wo.id + '_'));
            if (picksHere && !chosen.has(`${wo.id}_${str(t.id)}`)) continue;
            const assigned = str(object(wo.data.taskWindows)[str(t.id)]);
            if (assigned && assigned !== existing?.id && !superseded.has(assigned)) {
                const other = await getDoc(`${root(ctx)}/maintenance_windows/${identifier(assigned)}`);
                if (other && other.data.model !== EQUIPMENT_WINDOW && ['draft', 'awaiting_approval'].includes(str(other.data.status))) superseded.set(other.id, other);
                else if (other && !['superseded'].includes(str(other.data.status)))
                    throw new HttpError(409, `${wo.id}: a task is already in window ${other.id}. Remove the work order from that window first.`);
            }
            await pmRegistrySafety(ctx,wo,t);
            const personnel = texts(object(object(object(wo.data.taskPlanning)[str(t.id)]).allocation).personnel);
            const hours = Number(t.hours) || 0.25;
            const taskKey=wo.id+'_'+str(t.id),offset=offsets[taskKey]===undefined?0:Number(offsets[taskKey]);if(!Number.isFinite(offset)||offset<0||offset>durationHours||Math.abs(offset*4-Math.round(offset*4))>1e-6)throw new HttpError(400,'Choose a valid quarter-hour earliest start inside the window.');
            selected.push({
                id: `${wo.id}_${str(t.id)}`, woCode: wo.id, taskId: str(t.id), description: str(t.title) || str(t.description),
                hours, offset, dependencies: [], personnel, tools: [], safety: false, executionPriority: 50,
            });
            (selected[selected.length - 1] as ScheduleTask & { _deps: string[] })._deps = texts(t.dependencies).map((dep) => `${wo.id}_${dep}`);
        }
    // Technical dependencies on tasks scheduled here; dependencies outside this window must already be complete.
    for (const sTask of selected as Array<ScheduleTask & { _deps?: string[] }>) {
        const wo = wos.find((w) => w.id === sTask.woCode)!;
        for (const dep of sTask._deps ?? []) {
            if (selected.some((x) => x.id === dep)) sTask.dependencies.push(dep);
            else if (object(object(wo.data.taskExecution)[dep.slice(wo.id.length + 1)]).status !== 'completed')
                throw new HttpError(409, `${sTask.description} depends on a task that is neither in this window nor completed.`);
        }
        delete sTask._deps;
    }
    if (!selected.length) throw new HttpError(409, 'Every task of these work orders has already started.');
    const selectedIds=new Set(selected.map(t=>t.id)),pmTasks=wos.flatMap(w=>verifiedPmIntervals(w,selectedIds));
    let pmState='';
    try{pmState=requiredPmState(pmTasks);}catch(e){throw new HttpError(409,e instanceof Error?e.message:'Invalid PM equipment state');}
    if(pmState&&wos.some(w=>w.data.source!=='preventive_maintenance'))throw new HttpError(409,'Keep PM and other maintenance work in separate executable windows until their equipment-state requirements are jointly verified.');
    const equipmentWindows=(await listDocs(root(ctx)+'/maintenance_windows')).filter(d=>d.data.model===EQUIPMENT_WINDOW&&d.data.equipmentId===equipmentId).map(d=>({id:d.id,start:str(d.data.start),end:str(d.data.end),status:str(d.data.status)}));
    const conflictingWindow=overlappingEquipmentWindow(Date.parse(start),Date.parse(end),equipmentWindows,existing?.id||'');
    if(conflictingWindow&&(pmState||wos.some(w=>w.data.source==='preventive_maintenance')))throw new HttpError(409,'Equipment already booked in '+conflictingWindow.id+'. Select a non-overlapping execution interval.');
    const cycle=await getMaintenanceCycle(ctx);
    // Work that carries cycle dates must stay inside the start and end dates confirmed on its work order.
    const outsidePlan=(at:string,placed:{woCode:string;start:number;finish:number}[])=>{for(const t of placed){const w=wos.find(x=>x.id===t.woCode);if(!w||!w.data.cycleAdmission)continue;const zone=str(object(w.data.currentCycleAdmission).timeZone)||str(object(w.data.cycleAdmission).timeZone)||cycle.timeZone,a=localDate(new Date(Date.parse(at)+t.start*3600000),zone),z=localDate(new Date(Date.parse(at)+t.finish*3600000-1),zone);if(a<str(w.data.scheduledStart)||z>str(w.data.scheduledEnd))return w.id+': the task falls outside the Work Order start/end dates. Change and reconfirm the plan before scheduling.';}return '';};
    if (b.action === 'window_next_slot') {
        if (pmState) throw new HttpError(409, 'Preventive maintenance keeps its verified personnel times. Use the verified PM personnel times instead.');
        const team = selected.map(t => ({ ...t, path: recordPath(wos.find(w => w.id === t.woCode)!) })) as unknown as Obj[];
        const pathOf = (code: string) => texts(wos.find(w => w.id === code)?.data.path);
        // The window must at least hold the work when everybody is free.
        const least = Math.max(...levelResources(selected.map(t => ({ ...t, offset: 0 })), 72, new Map()).schedule.tasks.map(t => t.finish));
        const hours = Math.min(72, Math.max(durationHours, Math.ceil(least * 4) / 4));
        const quarter = 15 * 60000, from = Math.max(Date.parse(zonedInstant(date, '00:00', timeZone)), Math.ceil(Date.now() / quarter) * quarter), horizon = 14 * 24;
        const base = new Date(from).toISOString(), open = await windowTeamAvailability(ctx, base, horizon, team, existing?.id || '');
        const wall = (at: string) => { const p = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at)), g = (k: string) => p.find(x => x.type === k)?.value || ''; return { date: `${g('year')}-${g('month')}-${g('day')}`, startTime: `${g('hour')}:${g('minute')}` }; };
        let outside: Obj | null = null, checked = 0;
        for (const found of teamSlots(selected.map(t => ({ ...t, offset: 0 })), hours, horizon, open)) {
            const at = new Date(from + found.at * 3600000).toISOString(), slot = { ...wall(at), durationHours: hours, start: at };
            if (outsidePlan(at, found.schedule.tasks)) { outside ??= slot; continue; }
            if (++checked > 8) break;
            const check = await capacityForWindow(ctx, at, found.schedule.tasks.map(t => ({ ...t, path: pathOf(t.woCode) })) as unknown as Obj[], existing?.id || '');
            if (!check.blockers.length) return { slot, outsidePlan: false, searchedDays: 14 };
        }
        return { slot: outside, outsidePlan: !!outside, searchedDays: 14 };
    }
    // PM windows follow the planner-confirmed occurrence intervals and named teams; personnel availability is advisory there.
    const constraints=pmState?new Map<string,{start:number;end:number}[]>():await windowTeamAvailability(ctx,start,durationHours,selected.map(t=>({...t,path:recordPath(wos.find(w=>w.id===t.woCode)!)})) as unknown as Obj[],existing?.id||'');
    const levelled=levelResources(selected,durationHours,constraints),schedule=levelled.schedule;
    selected.splice(0,selected.length,...levelled.tasks);
    const needed = Math.max(...schedule.tasks.map((t) => t.finish));
    const planDates=outsidePlan(start,schedule.tasks);if(planDates)throw new HttpError(409,planDates);
    const capacity=await capacityForWindow(ctx,start,schedule.tasks.map(t=>({...t,path:texts(wos.find(w=>w.id===t.woCode)?.data.path)})) as unknown as Obj[],existing?.id||'',!!pmState);
    const pmProblems=pmSlotProblems(pmTasks,schedule.tasks.map(t=>({id:t.id,start:Date.parse(start)+t.start*3600000,end:Date.parse(start)+t.finish*3600000})));
    if (b.action === 'preview_window') return { schedule:{...schedule,conflicts:[...schedule.conflicts,...capacity.blockers,...pmProblems]}, neededHours: needed, start, end,capacityBlockers:capacity.blockers,capacityWarnings:capacity.warnings,pmRequiredState:pmState };
    if(pmProblems.length)throw new HttpError(409,pmProblems.slice(0,8).join(' '));
    // PM windows follow verified maintenance intervals; production scheduling is not a prerequisite.
    // Required machine state and physical safety authorization remain mandatory at execution.
    if (needed > durationHours + 1e-6)
        throw new HttpError(409, `The work needs ${Math.round(needed * 100) / 100} h but the window is ${durationHours} h. Lengthen the window or remove a work order.`);
    if(capacity.blockers.length)throw new WindowStaffingError(capacity.blockers,capacity.issues);
    if (schedule.conflicts.length) throw new HttpError(409, schedule.conflicts.join(' '));
    const overrideReason=(str(b.capacityOverrideReason).trim()||(pmState?'PM planner allocation confirmed; availability, overlap and loading findings are advisory.':'' )).slice(0,500);if(capacity.warnings.length&&overrideReason.length<10)throw new HttpError(409,'Acknowledge capacity warnings with a documented planning reason (10+ characters).');
    // Safety prerequisites to verify before physical work starts (isolation and permits).
    const steps: Obj[] = [],
        catalogue = await safetyCatalogue(ctx);
    const label = (kind: string, code: string) => str(rows(catalogue[kind]).find((x) => x.code === code)?.label) || code;
    const needsIsolation = wos.some((wo) => tasksOf(wo).some((t) => t.lotoRequired === true));
    for (const e of await equipmentSafety(ctx, wos)) {
        // PM inherits the exact equipment registry isolation plan, not blanket legacy stored-energy steps.
        if(wos.every(w=>w.data.source==='preventive_maintenance'&&object(w.data.pmPlanningScope).source==='published_catalogue'))continue;
        const energy = object(e.storedEnergy);
        if (energy.initialized !== true) {
            if (needsIsolation && !relaxSafety(await safetyBypassActive(ctx), ctx, 'planning.stored_energy')) throw new HttpError(409, `Complete the stored energy assessment for ${str(e.name)} before scheduling isolation work.`);
            continue;
        }
        for (const source of rows(energy.items))
            steps.push({ id: maintenanceKey(str(e.equipmentId), str(source.id)), equipmentId: e.equipmentId, instruction: `Verify isolation of ${label('hazardousEnergy', str(source.energyCode))}. ${str(source.notes)}`.trim(), completedAt: '', completedBy: '' });
    }
    for (const sTask of selected) {
        const t = tasksOf(wos.find((w) => w.id === sTask.woCode)!).find((x) => x.id === sTask.taskId)!;
        const exceptional=object(object(t.registrySafety).classificationVerdict).exception===true;
        const program=object(object(t.registrySafety).controlPrograms);
        const instructions = [
            ...(exceptional?['Independent Safety authorization: confirm task-specific protective measures, permits and conditions before execution']:[]),
            ...(t.lotoRequired === true ? (rows(object(t.registrySafety).energyPlan).length?rows(object(t.registrySafety).energyPlan).filter(p=>p.state==='isolate').map(p=>'LOTO: isolate, lock, tag and prove zero '+str(p.label)+' · '+str(p.tag)):texts(t.energySourceCodes).map((c) => `LOTO: isolate, lock, tag and prove zero ${label('hazardousEnergy', c)}`)) : []),
            ...(t.liveEquipment === true ? ['Live work: authorized procedure, guarding, exclusion zone and emergency stop ready'] : []),
            ...rows(program.shortIntervention).map(d=>'Short Intervention: verify '+str(d.tag)+' · '+str(d.label)+' · '+str(d.procedure)),
            ...texts(t.permitCodes).map(c=>'Verify applicable permit '+c+' and its authorization'),
            str(t.isolation),
            ...rows(t.risk).filter((r) => str(r.permit)).map((r) => `${str(r.permit)}: ${str(r.controls)}`),
        ].filter(Boolean);
        for (const instruction of instructions) steps.push({ id: maintenanceKey(sTask.id, instruction, ...(str(t.pmSafetyReviewedAt)?[hash(t.registrySafety),str(t.pmSafetyReviewedAt)]:[])), taskId: sTask.id, instruction, ...(instruction.startsWith('Independent Safety authorization:')?{independentSafety:true,equipmentId:str(wos.find(w=>w.id===sTask.woCode)?.data.unitId)}:{}), completedAt: '', completedBy: '' });
    }
    // Keep verifications already done for unchanged prerequisites.
    const previous = new Map(rows(existing?.data.safetySteps).map((x) => [str(x.id), x]));
    const safetySteps = steps.map((x) => { const p = previous.get(str(x.id)); return p && p.completedAt ? { ...x, completedAt: p.completedAt, completedBy: p.completedBy, evidence: p.evidence } : x; });
    const id = existing?.id || 'MW_' + maintenanceKey(ctx.orgId, nowIso(), ctx.uid).slice(0, 16),
        revision = (Number(existing?.data.revision) || 0) + 1;
    const weekDate = new Date(date + 'T00:00:00Z');
    weekDate.setUTCDate(weekDate.getUTCDate() + 4 - (weekDate.getUTCDay() || 7));
    const isoWeekYear = weekDate.getUTCFullYear(),
        isoWeek = Math.ceil(((weekDate.getTime() - Date.UTC(isoWeekYear, 0, 1)) / 86400000 + 1) / 7);
    const data: Obj = {
        id,
        model: EQUIPMENT_WINDOW,
        title: str(b.title).trim().slice(0, 120) || `${str(equipment.data.code)} ${date} ${startTime}`,
        equipmentId, equipmentCode: str(equipment.data.code), equipmentName: str(equipment.data.name),
        lineId: equipmentId, lineName: str(equipment.data.name),
        siteId: wos[0].data.siteId,
        ...groupFields(ctx.workGroupPolicy,recordPath(wos[0])),
        path: await nodePath(ctx.orgId, equipmentId),
        date, startTime, durationHours, start, end, timeZone, isoWeek, isoWeekYear, rangeType: 'equipment',
        workOrderIds: ids,
        tasks: selected as unknown as Obj[],
        schedule: schedule as unknown as Obj,
        safetySteps,
        revision,
        status: 'scheduled',
        engineering: null,
        safety: null,
        plannedBy: ctx.uid,
        plannedByName: name(ctx),
        scheduledAt: nowIso(),
        capacityWarnings:capacity.warnings,
        manualOffsets:offsets,
        ...(pmState?{pmRequiredMachineState:pmState,pmPlanningBasis:'maintenance_schedule'}:{}),
        capacityOverride:capacity.warnings.length?{by:ctx.uid,at:nowIso(),reason:overrideReason,warnings:capacity.warnings}:null,
        updatedAt: nowIso(),
        history: history(ctx, existing?.data || {}, revision === 1 ? 'Window scheduled' : 'Window revised (revision ' + revision + ')', changeReason),
    };
    data.fingerprint = (await windowContext(ctx, { id, data, updateTime: '' } as unknown as Doc)).fingerprint;
    const writes: Write[] = [
        { path: `${root(ctx)}/maintenance_windows/${id}`, fields: data, ...(existing ? { updateTime: existing.updateTime } : { exists: false }) },
    ];
    const touched = new Map<string, Doc>(wos.map((w) => [w.id, w]));
    const patches = new Map<string, Obj>();
    for (const wo of wos) {
        const assignments = { ...object(wo.data.taskWindows) };
        for (const [key, value] of Object.entries(assignments)) if (value === id || superseded.has(str(value))) delete assignments[key];
        for (const sTask of selected.filter((x) => x.woCode === wo.id)) assignments[sTask.taskId] = id;
        patches.set(wo.id, { status: str(wo.data.status) === 'in_progress' ? 'in_progress' : 'scheduled', taskWindows: assignments, windowId: id, windowIds: [...new Set([...texts(wo.data.windowIds), id])], windowStart: start, windowEnd: end,windowApprovalRevision:revision });
    }
    // Work orders taken out of this window, or left in a replaced older window, go back to ready.
    const released = [...(existing ? texts(existing.data.workOrderIds).filter((x) => !ids.includes(x)) : []), ...[...superseded.values()].flatMap((w) => texts(w.data.workOrderIds).filter((x) => !ids.includes(x)))];
    for (const woId of [...new Set(released)]) {
        const wo = await internalOrder(ctx, woId);
        touched.set(wo.id, wo);
        const assignments = { ...object(wo.data.taskWindows) };
        for (const [key, value] of Object.entries(assignments)) if (value === id || superseded.has(str(value))) delete assignments[key];
        patches.set(wo.id, { taskWindows: assignments, ...(str(wo.data.status) === 'scheduled' ? { status: 'released', windowId: '', windowStart: '', windowEnd: '' } : {}) });
    }
    for (const [woId, patch] of patches) {
        const wo = touched.get(woId)!;
        writes.push({ path: `${root(ctx)}/work_orders/${woId}`, fields: { ...patch, updatedAt: nowIso(), history: history(ctx, wo.data, patch.status === 'released' ? 'Removed from window ' + id : 'Scheduled in window ' + id, `${date} ${startTime} for ${durationHours} h`) }, mask: [...Object.keys(patch), 'updatedAt', 'history'], updateTime: wo.updateTime });
    }
    for (const old of superseded.values())
        writes.push({ path: `${root(ctx)}/maintenance_windows/${old.id}`, fields: { status: 'superseded', supersededBy: id, history: history(ctx, old.data, 'Replaced by equipment window ' + id) }, mask: ['status', 'supersededBy', 'history'], updateTime: old.updateTime });
    await commit(writes);
    for(const woId of touched.keys())await syncOrderAfter(ctx,woId,'window.scheduled');
    await event(ctx, 'window.scheduled', id, `${str(equipment.data.code)} ${date} ${startTime} ${durationHours} h · ${ids.join(', ')}${existing ? ' · ' + changeReason : ''}`);
    return { ok: true, windowId: id };
}

// Consolidate the existing independent, role-gated order sign-offs without inventing
// safety evidence. Split-window orders retain the individual closure route.
function windowClosureSummary(w:Doc,wos:Doc[]) {
    const members=texts(w.data.workOrderIds);
    const orders=members.map(id=>wos.find(x=>x.id===id));
    const eligible=w.data.model===EQUIPMENT_WINDOW&&members.length>0&&orders.every(wo=>!!wo&&tasksOf(wo).length>0&&tasksOf(wo).every(t=>rows(w.data.tasks).some(s=>s.woCode===wo.id&&s.taskId===t.id)));
    const fully=orders.filter((wo):wo is Doc=>!!wo);
    return {eligible,ready:eligible&&fully.every(wo=>wo.data.status==='closed'&&wo.data.closureMode==='early'||tasksOf(wo).every(t=>{const e=object(object(wo.data.taskExecution)[str(t.id)]);return terminalTask(wo.data.source,e.status)&&e.reconciled===true;})),
        safety:fully.filter(wo=>wo.data.status==='closed'&&wo.data.closureMode==='early'||!!object(wo.data.safetySignoff).at).length,
        closed:fully.filter(wo=>wo.data.status==='closed').length,total:members.length};
}
async function windowManagedClosure(ctx:OrgContext,wo:Doc){
    if(isWindowFreeOrder(wo.data)||object(wo.data.earlyClosureRequest).at||wo.data.closureMode==='early'||!wo.data.windowId)return false;
    const w=await getDoc(`${root(ctx)}/maintenance_windows/${identifier(wo.data.windowId)}`);
    if(!w)return false;
    const members=await Promise.all(texts(w.data.workOrderIds).map(id=>internalOrder(ctx,id)));
    return windowClosureSummary(w,members).eligible;
}
async function windowAction(ctx: OrgContext, action: string) {
    if (action === 'save_window' || action === 'preview_window' || action === 'window_next_slot') return windowSave(ctx);
    const w = await currentWindow(ctx, ctx.body.windowId),
        c = await windowContext(ctx, w),
        b = ctx.body,
        path = texts(w.data.path);
    if(['window_close_handover','window_close_final'].includes(action))throw new HttpError(409,'Only window safety sign-off is needed for closure.');
    if(action==='window_close_safety'){
        const summary=windowClosureSummary(w,c.wos);
        if(!summary.ready||w.data.status!=='completed')throw new HttpError(409,'Complete and reconcile all work orders before window safety sign-off.');
        if(object(w.data.ganttSettings).requireClosureVerification===true){
            // Planner-enabled gate: every executed task of the window needs its role-authorized closure verification.
            const missing=c.wos.flatMap(wo=>rows(w.data.schedule&&object(w.data.schedule).tasks).filter(t=>t.woCode===wo.id&&!t.safety).map(t=>str(t.taskId)).filter(tid=>['completed','partial'].includes(str(object(object(wo.data.taskExecution)[tid]).status))&&!object(object(wo.data.taskVerification)[tid]).at).map(tid=>wo.id+'/'+tid));
            if(missing.length)throw new HttpError(409,'Verify the closure of every executed task first: '+missing.slice(0,8).join(', ')+(missing.length>8?' …':''));
        }
        const active=c.wos.filter(wo=>wo.data.status!=='closed');
        for(const wo of active){await authority(ctx,wo,'MNT.WO.safety','MNT.SAFETY.SIGNOFF');await ensureClosureResources(ctx,wo);requireClosureFeedback(wo.data);}
        const incidents=(await listDocs(root(ctx)+'/safety_incidents')).filter(i=>c.wos.some(wo=>wo.id===i.data.woCode));
        if(incidents.some(i=>i.data.status!=='cleared'))throw new HttpError(409,'Clear every recorded incident or near miss first.');
        if(active.length&&(incidents.length?b.declaration!=='reported'||b.clearanceConfirmed!==true:b.declaration!=='none'||b.noIncidentsConfirmed!==true))throw new HttpError(400,'Explicitly declare the window incident history.');
        if(!active.length)for(const wo of c.wos)await authority(ctx,wo,'MNT.WO.safety','MNT.SAFETY.SIGNOFF');
        for(const original of active){
            const wo=await internalOrder(ctx,original.id),incident=incidents.find(i=>i.data.woCode===wo.id);
            const body={...b,declaration:incident?'reported':'none',noIncidentsConfirmed:!incident,clearanceConfirmed:!!incident,...(incident?{incidentId:incident.id,classification:incident.data.classification,narrative:incident.data.narrative,occurredAt:incident.data.occurredAt,immediateControls:incident.data.immediateControls}:{})};
            await executeMaintenanceAction({...ctx,body} as OrgContext,wo,'safety_signoff');
        }
        const current=await currentWindow(ctx,w.id);
        if(!object(current.data.finalClosure).at){
            const fresh=await Promise.all(c.wos.map(wo=>internalOrder(ctx,wo.id)));
            if(!fresh.every(wo=>wo.data.status==='closed')){
                if(fresh.every(wo=>wo.data.status==='closed'||!!object(wo.data.technicalClosurePending).at)){
                    const safetyClosure=object(current.data.safetyClosure).at?object(current.data.safetyClosure):{at:nowIso(),by:ctx.uid,name:name(ctx),note:str(b.note),workOrderIds:fresh.map(wo=>wo.id)};
                    await commit([{path:root(ctx)+'/maintenance_windows/'+w.id,fields:{safetyClosure},mask:['safetyClosure'],updateTime:current.updateTime}]);
                    return {ok:true,pendingTechnicalApproval:fresh.filter(wo=>wo.data.status!=='closed').map(wo=>wo.id)};
                }
                throw new HttpError(409,'Every linked work order must be closed.');
            }
            const finalClosure={at:nowIso(),by:ctx.uid,name:name(ctx),note:str(b.note),workOrderIds:fresh.map(wo=>wo.id)};
            await commit([{path:root(ctx)+'/maintenance_windows/'+w.id,fields:{finalClosure,history:history(ctx,current.data,'Maintenance window closed',str(b.note))},mask:['finalClosure','history'],updateTime:current.updateTime}]);
            await event(ctx,'window.closed',w.id,str(b.note));
        }
        return {ok:true};
    }
    if (action === 'window_report' && c.wos.every((wo) => wo.data.status === 'closed') && object(w.data.approvedReport).fingerprint) {
        const snapshot = object(w.data.approvedReport);
        return {
            window: { id: w.id, ...w.data },
            equipment: snapshot.equipment,
            workOrders: snapshot.workOrders,
            fingerprint: snapshot.fingerprint,
            safetyCatalogue: await safetyCatalogue(ctx),
            riskDisplay:await riskDisplay(ctx,rows(snapshot.workOrders).flatMap(w=>rows(w.tasks))),
            approvedSnapshot: snapshot,
        };
    }
    if (action === 'window_report')
        return {
            window: { id: w.id, ...w.data },
            equipment: c.equipment,
            workOrders: c.wos.map((wo) => ({
                code: wo.id,
                title: wo.data.title,
                assetTag: wo.data.assetTag,
                unitName: wo.data.unitName,
                tasks: tasksOf(wo).filter((t) => rows(w.data.tasks).some((s) => s.woCode === wo.id && s.taskId === t.id)),
            })),
            fingerprint: c.fingerprint,
            safetyCatalogue: await safetyCatalogue(ctx),
            riskDisplay:await riskDisplay(ctx,[...c.wos.flatMap(tasksOf),...rows(object(w.data.approvedReport).workOrders).flatMap(w=>rows(w.tasks))]),
            approvedSnapshot: w.data.approvedReport || null,
        };
    if (['approve_engineering', 'approve_safety', 'reject_window', 'authorize_window'].includes(action))
        throw new HttpError(409, 'Maintenance windows no longer need engineering or safety approval: the planner schedules them. Create an equipment window for these work orders.');
    if (action === 'safety_prerequisite') {
        if (!['authorized', 'scheduled', 'in_progress'].includes(str(w.data.status)))
            throw new HttpError(409, 'Schedule the window before verifying safety prerequisites.');
        // The people who apply isolation and do the work verify it: safety officers or allocated executors.
        try {
            await maintenancePermission(ctx, 'MNT.WO.safety', path);
        } catch {
            await maintenancePermission(ctx, 'MNT.WO.execute', path);
        }
        const id = str(b.stepId);
        const target=rows(w.data.safetySteps).find(s=>s.id===id);if(!target)throw new HttpError(400,'Choose a safety prerequisite.');
        if(target.independentSafety===true){
            await requireAt(ctx,PERMS.riskVerify,str(target.equipmentId),'write','Independent Safety authorization requires a Safety verifier at this equipment.');
            const selected=rows(w.data.tasks).find(t=>t.id===target.taskId);
            if(selected){const wo=await internalOrder(ctx,selected.woCode),task=tasksOf(wo).find(t=>t.id===selected.taskId);if(wo.data.source==='preventive_maintenance'&&task&&str(task.pmSafetyReviewedBy)===ctx.uid)throw new HttpError(403,'A different Safety verifier must authorize exceptional PM work.');}
        }
        const steps = rows(w.data.safetySteps).map((s) =>
            s.id === id
                ? { ...s, completedAt: nowIso(), completedBy: ctx.uid, evidence: requiredText(b.note, 'Safety verification evidence', 5) }
                : s,
        );
        await commit([
            {
                path: `${root(ctx)}/maintenance_windows/${w.id}`,
                fields: { ...w.data, safetySteps: steps, history: history(ctx, w.data, 'Safety prerequisite verified', id) },
                updateTime: w.updateTime,
            },
        ]);
        return { ok: true };
    }
    throw new HttpError(400, 'Unknown maintenance-window action.');
}

async function reconcileTask(ctx: OrgContext, wo: Doc, task: Obj, execution: Obj, confirmOnly = false) {
    if (!taskPerformed(wo.data.source,execution.status)) throw new HttpError(409, 'Record actual task feedback before reconciliation.');
    if (execution.reconciled === true) return { ok: true, reused: true };
    const allIssues = (await listDocs(`${root(ctx)}/goods_issues`)).filter(
        (i) => i.data.workOrderId === wo.id && i.data.taskId === task.id,
    );
    const issued = allIssues.flatMap((issue) => rows(issue.data.lines).map((line) => ({ issue, line, id: issue.id + '_' + line.no })));
    const proposal = object(execution.consumptionProposal);
    if (!confirmOnly && !proposal.confirmedAt)
        throw new HttpError(409, 'The task executor must explicitly confirm actual material consumption first.');
    const consumption = rows(confirmOnly ? ctx.body.consumption : proposal.rawConsumption);
    if (new Set(consumption.map((c) => str(c.issueLineId))).size !== consumption.length || consumption.length !== issued.length)
        throw new HttpError(400, 'Confirm actual use and unused returns for every issued material line, including additional spares.');
    const normalized: Obj[] = [];
    for (const i of issued) {
        const c = consumption.find((c) => c.issueLineId === i.id);
        if (!c) throw new HttpError(400, 'An issued material has no actual-consumption confirmation.');
        const q = reconcileQuantities(Number(i.line.qty), c.consumed, c.returned);
        if (c.installed !== true && c.installed !== false)
            throw new HttpError(400, 'Explicitly identify whether each consumed material is an installed BOM component.');
        if (c.installed === true && q.consumed <= 0) throw new HttpError(400, 'Only actually consumed parts can be installed in the BOM.');
        const requirementId = str(c.spareId);
        if (requirementId && !rows(task.spares).some((s) => s.id === requirementId))
            throw new HttpError(400, 'Select this task spare requirement, or mark the material as additional.');
        normalized.push({
            issueLineId: i.id,
            issueId: i.issue.id,
            lineNo: i.line.no,
            materialId: i.line.materialId,
            materialNumber: i.line.materialNumber,
            description: i.line.name,
            warehouseId: i.issue.data.warehouseId,
            plannedSpareId: requirementId,
            plannedQuantity: rows(task.spares).find((s) => s.id === requirementId)?.qty || 0,
            issued: Number(i.line.qty),
            ...q,
            installed: c.installed,
            uom: i.line.uom,
            unitCost: i.issue.data.finance === 'live' ? i.line.unitCost : null,
            remarks: requiredText(c.remarks, 'Material reconciliation remarks'),
            confirmedBy: ctx.uid,
            confirmedAt: nowIso(),
        });
    }
    // A planned spare not used must be explicitly dispositioned, never auto-consumed.
    const dispositions = rows(confirmOnly ? ctx.body.dispositions : proposal.dispositions);
    for (const spare of rows(task.spares))
        if (!normalized.some((c) => c.plannedSpareId === spare.id)) {
            const d = dispositions.find((d) => d.spareId === spare.id);
            if (!d || str(d.reason).trim().length < 5)
                throw new HttpError(400, `Record why planned spare ${str(spare.description)} was not used.`);
        }
    if (confirmOnly) {
        await saveWo(
            ctx,
            wo,
            {
                taskExecution: {
                    ...object(wo.data.taskExecution),
                    [str(task.id)]: {
                        ...execution,
                        consumptionProposal: {
                            rawConsumption: consumption,
                            consumption: normalized,
                            dispositions,
                            confirmedAt: nowIso(),
                            confirmedBy: ctx.uid,
                        },
                    },
                },
            },
            'task.actual_materials.confirmed',
            str(task.id),
        );
        return { ok: true };
    }
    for (const i of allIssues) await maintenancePermission(ctx, 'INV.issue', await nodePath(ctx.orgId, str(i.data.warehouseId)));
    // Confirm stores returns first. Stable keys make a retry safe if the final BOM transaction fails.
    for (const c of normalized.filter((c) => Number(c.returned) > 0)) {
        const i = issued.find((i) => i.id === c.issueLineId)!;
        await postMaintenanceReturn(ctx, i.issue, i.line, Number(c.returned), maintenanceKey(wo.id, str(task.id), str(c.issueLineId)));
    }
    const target = str(task.assemblyId) || str(task.equipmentId) || str(wo.data.assemblyId) || str(wo.data.unitId);
    const node = await getDoc(`${root(ctx)}/structure/${identifier(target)}`),
        path = await nodePath(ctx.orgId, target);
    if (!node || !path.includes(str(wo.data.unitId)))
        throw new HttpError(409, 'The BOM target must be this task equipment or an assembly below it.');
    const writes: Write[] = [],
        at = nowIso();
    const installed = normalized.filter((c) => c.installed === true && Number(c.consumed) > 0);
    if (installed.length) {
        const versions = (await listDocs(`${root(ctx)}/boms`)).filter(
                (d) => d.data.assemblyId === target || (!str(d.data.assemblyId) && d.data.equipmentId === target),
            ),
            boms = versions.filter((d) => d.data.status === 'active');
        if (boms.length > 1) throw new HttpError(409, 'Select a single active BOM at this technical level before reconciliation.');
        const current = boms[0],
            nextVersion = Math.max(0, ...versions.map((b) => Number(b.data.version) || 0)) + 1,
            bomId = current?.id || 'BOM_MNT_' + maintenanceKey(target, String(nextVersion)).slice(0, 20),
            lines = rows(current?.data.lines);
        if (current)
            writes.push({
                path: `${root(ctx)}/bom_revisions/${current.id}_v${current.data.version}_${maintenanceKey(wo.id, str(task.id))}`,
                fields: { ...current.data, archivedAt: at, sourceWorkOrder: wo.id, sourceTask: task.id },
                exists: false,
            });
        for (const c of installed) {
            const found = lines.find((l) => l.materialId === c.materialId || l.component === c.materialNumber);
            const link = {
                woCode: wo.id,
                taskId: task.id,
                issueId: c.issueId,
                issueLineId: c.issueLineId,
                quantity: c.consumed,
                installedAt: at,
                confirmedBy: ctx.uid,
            };
            if (found) {
                found.materialId = c.materialId;
                found.quantity = Math.max(
                    Number(found.quantity) || 0,
                    installed.filter((part) => part.materialId === c.materialId).reduce((n, part) => n + Number(part.consumed), 0),
                );
                found.lastInstalledQuantity = c.consumed;
                found.unit = c.uom;
                found.installations = [...rows(found.installations), link];
            } else
                lines.push({
                    component: c.materialNumber,
                    materialId: c.materialId,
                    description: c.description,
                    quantity: installed
                        .filter((part) => part.materialId === c.materialId)
                        .reduce((n, part) => n + Number(part.consumed), 0),
                    unit: c.uom,
                    installations: [link],
                });
        }
        writes.push({
            path: `${root(ctx)}/boms/${bomId}`,
            fields: {
                ...(current?.data || {}),
                assemblyId: node.data.level === 'assembly' ? target : '',
                equipmentId: node.data.level === 'assembly' ? str(wo.data.unitId) : target,
                name: str(current?.data.name) || 'Maintenance confirmed installed parts',
                code: str(current?.data.code),
                status: 'active',
                version: nextVersion,
                lines,
                updatedAt: at,
                updatedBy: ctx.uid,
            },
            ...(current ? { updateTime: current.updateTime } : { exists: false }),
        });
    }
    const executions = object(wo.data.taskExecution),
        e = {
            ...execution,
            reconciled: true,
            consumption: normalized,
            unusedPlannedSpares: dispositions,
            reconciledAt: at,
            reconciledBy: ctx.uid,
            bomTargetId: target,
            bomUpdated: installed.length > 0,
        };
    writes.push(
        {
            path: `${root(ctx)}/maintenance_material_reconciliations/${maintenanceKey(wo.id, str(task.id))}`,
            fields: {
                woCode: wo.id,
                taskId: task.id,
                consumption: normalized,
                unusedPlannedSpares: dispositions,
                bomTargetId: target,
                at,
                by: ctx.uid,
            },
            exists: false,
        },
        {
            path: `${root(ctx)}/work_orders/${wo.id}`,
            fields: {
                ...wo.data,
                taskExecution: { ...executions, [str(task.id)]: e },
                history: history(ctx, wo.data, 'Task materials reconciled and BOM reviewed', str(task.id)),
                updatedAt: at,
            },
            updateTime: wo.updateTime,
        },
    );
    await commit(writes);
    await event(ctx, 'task.reconciled', wo.id, str(task.id));
    return { ok: true };
}

function executionSchedule(window: Doc, wos: Doc[]) {
    const tasks = rows(object(window.data.schedule).tasks).map((raw) => {
        const s = raw as unknown as ScheduleTask;
        if (s.safety) return s;
        const wo = wos.find((w) => w.id === s.woCode),
            e = object(object(wo?.data.taskExecution)[s.taskId]);
        if (!e.startedAt) return { ...s, status: 'not_started' };
        const elapsed = Math.max(
                0.001,
                ((e.completedAt ? Date.parse(str(e.completedAt)) : Date.now()) - Date.parse(str(e.startedAt))) / 3600000,
            ),
            offset = Math.max(s.offset, (Date.parse(str(e.startedAt)) - Date.parse(str(window.data.start))) / 3600000);
        return { ...s, hours: e.status === 'completed' ? elapsed : Math.max(s.hours, elapsed), offset, status: str(e.status) };
    });
    try {
        return criticalPath(tasks, (Date.parse(str(window.data.end)) - Date.parse(str(window.data.start))) / 3600000);
    } catch {
        return window.data.schedule;
    }
}

// Same reference registry as Work Request closure.
async function actualClosureChoice(key:string,code:unknown,label:string){
    const db=rows((await getDoc('module_workspaces/MNT/metadata/'+key))?.data.items);
    const items=(db.length?db:rows((DEFAULT_MODULE_METADATA.MNT??[]).find(x=>x.key===key)?.items)).filter(x=>x.active!==false);
    const item=items.find(x=>x.code===code);
    if(!item||item.selectable===false&&items.some(x=>x.category===item.code&&x.selectable!==false))throw new HttpError(400,'Choose the '+label+' from the maintenance reference list.');
    const group=items.find(x=>x.code===item.category);
    return {code:str(item.code),label:str(item.label),group:str(group?.label)||str(item.label)};
}
/** Schedule window of the PM occurrence (hourly slot, shift, day or week) in the order's time zone. */
async function pmTimingWindow(ctx:OrgContext,wo:Doc,occurrence:Obj){
    const schedule=str(occurrence.scheduleId)?await getDoc(root(ctx)+'/maintenance_pm_schedules/'+identifier(occurrence.scheduleId)):null;
    return pmScheduleWindow({unit:str(schedule?.data.frequencyUnit),frequency:Number(schedule?.data.frequency)||1,shiftStarts:texts(schedule?.data.shiftStarts),dueAt:str(occurrence.dueAt)||null,scheduledStart:str(occurrence.scheduledStart),scheduledEnd:str(occurrence.scheduledEnd)},pmStoredZone(wo.data));
}
/** PM feedback version 2: outcome by CHECK / EXECUTE classification, actual time from End task, optional follow-ups. */
async function pmOutcomeFeedback(ctx:OrgContext,wo:Doc,task:Obj,occurrence:Obj,e:Obj,submitted:Obj){
    const mode=pmModeOf(occurrence,task),{outcome}=pmOutcomeFor(mode,submitted.pmOutcome),timing=object(e.pmTiming);
    let minutes=Number(timing.actualMinutes);
    if(!Number.isInteger(minutes)||minutes<=0){minutes=Number(submitted.durationMinutes);if(!Number.isInteger(minutes)||minutes<=0||minutes>525600)throw new HttpError(400,'Enter actual time in whole minutes.');}
    const cycle=await getMaintenanceCycle(ctx),endAt=str(timing.actualEndAt)||str(e.physicalFinishedAt)||nowIso();
    const remarks=str(submitted.remarks).trim().slice(0,1000);
    const issue=outcome==='issue_observed'?readPmIssue(submitted.issue):null;
    const breakIn=object(submitted.breakIn).done===true?readBreakIn(submitted.breakIn,ctx.uid):null;
    const feedback:Obj={closureFieldsVersion:2,pmOutcome:outcome,pmOutcomeLabel:PM_OUTCOMES[outcome].label,pmActivityMode:mode||'unclassified',
        workPerformed:remarks||(issue?PM_OUTCOMES.issue_observed.workDefault+' '+issue.title:PM_OUTCOMES[outcome].workDefault),remarks,
        followUp:str(submitted.followUp).trim().slice(0,1000),pmStopConfirmed:submitted.pmStopConfirmed===true,
        actualMinutes:minutes,actualHours:minutes/60,durationMinutes:minutes,dateClosed:localDate(new Date(endAt),cycle.timeZone),closedBy:ctx.uid,closedByName:name(ctx),
        maintenanceTypeCode:str(task.maintenanceTypeCode)||str(wo.data.maintenanceTypeCode),maintenanceTypeLabel:str(task.maintenanceTypeLabel)||str(wo.data.maintenanceTypeLabel),
        qualityOutcome:'not_assessed',qualitySource:'pm_outcome',services:rows(submitted.services),...(issue?{issue:issue as unknown as Obj}:{}),breakInDone:!!breakIn};
    return {feedback,issue:issue as unknown as Obj|null,breakIn};
}
async function normalClosureFeedback(ctx:OrgContext,wo:Doc,task:Obj,feedback:Obj):Promise<Obj>{
    if(feedback.closureFieldsVersion!==1)return feedback;
    const failure=await actualClosureChoice('failureModes',feedback.failureModeCode,'failure mode');
    const cause=await actualClosureChoice('rootCauses',feedback.causeCode,'failure cause');
    const codes=[...new Set(texts(feedback.solutionCodes))];
    if(!codes.length||codes.length>5)throw new HttpError(400,'Choose one to five solution types.');
    const solutions=await Promise.all(codes.map(code=>actualClosureChoice('solutionTypes',code,'solution type')));
    const minutes=Number(feedback.durationMinutes),date=str(feedback.dateClosed);
    if(!Number.isInteger(minutes)||minutes<=0||minutes>525600)throw new HttpError(400,'Enter actual time in whole minutes.');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>new Date(Date.now()+14*3600000).toISOString().slice(0,10)||date<str(wo.data.createdAt).slice(0,10))throw new HttpError(400,'Enter an actual closure date from work order creation up to today.');
    const qualityOutcome=str(feedback.qualityOutcome)||'not_assessed',qualityNote=str(feedback.qualityNote).trim().slice(0,500);if(!['not_assessed','first_pass','rework_completed','follow_up'].includes(qualityOutcome))throw new HttpError(400,'Invalid execution-quality declaration.');if(['rework_completed','follow_up'].includes(qualityOutcome)&&qualityNote.length<5)throw new HttpError(400,'Describe the rework or follow-up.');
    return {...feedback,qualityOutcome,qualityNote,qualitySource:'execution_declaration',failureModeCode:failure.code,failureModeLabel:failure.label,failureModeGroup:failure.group,causeCode:cause.code,causeLabel:cause.label,causeGroup:cause.group,solutions,maintenanceTypeCode:str(task.maintenanceTypeCode)||str(wo.data.maintenanceTypeCode),maintenanceTypeLabel:str(task.maintenanceTypeLabel)||str(wo.data.maintenanceTypeLabel),actualHours:minutes/60,actualMinutes:minutes,dateClosed:date,closedBy:ctx.uid,closedByName:name(ctx)};
}
/** No material or service transaction can be silently ignored by retrospective closure. */
async function ensureClosureResources(ctx:OrgContext,wo:Doc){
    const executions=object(wo.data.taskExecution),planning=object(wo.data.taskPlanning);
    const issues=(await listDocs(root(ctx)+'/goods_issues')).filter(x=>x.data.workOrderId===wo.id);
    const links=(await listDocs(root(ctx)+'/mnt_supply_links')).filter(x=>x.data.woCode===wo.id&&x.data.status==='active');
    const trace=await procurementTrace(ctx.orgId,links.map(x=>str(x.data.requirementId)));
    const orders=await listDocs(root(ctx)+'/procurement_orders');
    const requirePostedReceipt=(req:string)=>{
        for(const po of orders.filter(x=>['open','sent','partial','full'].includes(str(x.data.status)))){
            for(const line of rows(po.data.lines).filter(x=>x.requirementId===req&&x.type!=='service')){
                if((Number(line.receivedQty)||0)+1e-6<Number(line.quantity))throw new HttpError(409,'Purchase order '+po.id+' is not fully received.');
                const posted=rows(po.data.deliveries).filter(x=>x.status==='posted').flatMap(x=>rows(x.lines)).filter(x=>Number(x.no)===Number(line.no)).reduce((n,x)=>n+Number(x.qty||x.quantity||0),0);
                if(posted+1e-6<Number(line.quantity))throw new HttpError(409,'Post the goods receipt for '+po.id+' line '+line.no+'.');
            }
        }
    };
    for(const link of links){
        const p=trace.get(str(link.data.requirementId));
        if(!p||p.open===false||p.stage!=='received'&&p.stage!=='service_accepted')throw new HttpError(409,'Receive and post every linked procurement requirement before closure: '+str(link.data.requirementId));
        if(p.stage==='received')requirePostedReceipt(str(link.data.requirementId));
    }
    for(const issue of issues){
        if(issue.data.finance==='live'&&!str(issue.data.journalId))throw new HttpError(409,'Goods issue '+issue.id+' has not been financially posted.');
        const e=object(executions[str(issue.data.taskId)]);
        if(e.reconciled!==true)throw new HttpError(409,'Reconcile every goods issue before closure.');
        for(const line of rows(issue.data.lines)){
            const c=rows(e.consumption).find(x=>x.issueLineId===issue.id+'_'+line.no);
            if(!c||Math.abs(Number(c.consumed)+Number(c.returned)-Number(line.qty))>1e-6)throw new HttpError(409,'Reconcile all issued and returned quantities: '+issue.id);
            await verifyMaintenanceStockLedger(ctx.orgId,str(issue.data.warehouseId),str(line.materialId));
        }
    }
    for(const task of tasksOf(wo)){
        const e=object(executions[str(task.id)]),plan=object(planning[str(task.id)]),reports=object(object(wo.data.serviceReports)[str(task.id)]);
        if(skippedPmTask(wo.data.source,e.status)&&e.reconciliationMode==='unused_resources_released'){
            const check=await earlyClosureCommitments(ctx,wo,str(task.id));
            if(check.blocked.length||check.uncommitted.length||check.associated.length||check.owned.some(r=>!['cancelled','rejected'].includes(str(r.data.status)))||check.cancellableRequisitions.length||(await listDocs(root(ctx)+'/inventory_reservations')).some(r=>r.data.workOrderId===wo.id&&r.data.taskId===task.id&&(Number(r.data.qty)>0||Number(r.data.issued)>0)))throw new HttpError(409,'Resolve remaining resource commitments on the unexecuted PM task.');
            continue;
        }
        for(const spare of rows(task.spares)){
            const p=object(plan[str(spare.id)]),req=str(p.requirementId);
            if(req&&!links.some(l=>l.data.requirementId===req)){
                const t=(await procurementTrace(ctx.orgId,[req])).get(req);
                if(!t||t.stage!=='received')throw new HttpError(409,'Receive and post spare '+str(spare.description)+' before closure.');
                requirePostedReceipt(req);
            }
            const issued=rows(e.consumption).filter(c=>c.plannedSpareId===spare.id).reduce((n,c)=>n+Number(c.issued),0);
            // Unused received material must be returned and reconciled; a note alone cannot satisfy the quantity gate.
            if(issued+1e-6<Number(spare.qty))throw new HttpError(409,'Receive, issue and reconcile the full planned quantity of '+str(spare.description)+'.');
        }
        for(const service of rows(task.services)){
            const f=rows(object(e.feedback).services).find(x=>x.id===service.id),report=object(reports[str(service.id)]);
            if(!f||f.accepted!==true||!str(report.path).startsWith(root(ctx)+'/mnt/service_reports/'+wo.id+'/'))throw new HttpError(409,'Complete service feedback and attach the service report: '+str(service.description));
            const servicePlan=object(plan[str(service.id)]),po=orders.find(x=>x.id===servicePlan.poId);
            if(!po||!rows(po.data.receipts).some(receipt=>receipt.status==='accepted'))throw new HttpError(409,'Complete procurement service acceptance for '+str(service.description)+'.');
        }
        // Specialists and hires bought through procurement: their service must be accepted, which posts the cost.
        const externals:Array<[string,Obj]>=[['external specialist '+str(object(task.externalResource).type),object(plan.externalSpecialist)],...rows(task.toolRequirements).map(r=>['hire of '+str(r.name),object(plan[externalPlanKey('hire',str(r.id))])] as [string,Obj])];
        for(const [label,entry] of externals){const problem=externalClosureProblem(label,entry,orders.find(x=>x.id===str(entry.poId))??null);if(problem)throw new HttpError(409,problem);}
    }
}
/** Purchase closure is scoped to owned demand, not a shared replenishment or consolidated order. */
export function closurePurchaseState(po:Obj,exclusive:boolean){
    const status=str(po.status);
    const received=rows(po.lines).some(l=>Number(l.receivedQty)>0||Number(l.invoicedQty)>0)||rows(po.deliveries).length>0||rows(po.receipts).length>0||!!str(po.firstDeliveryAt)||!!str(po.deliveredAt)||['partial','full'].includes(status)||['partial','full'].includes(str(po.invoiceStatus));
    if(received)return 'received';
    if(['cancelled','rejected','returned','superseded'].includes(status))return 'inactive';
    if(!exclusive)return 'shared';
    if(['draft','validated','pending_approval'].includes(status)&&!str(po.approvedAt)&&!str(po.sentAt)&&!object(po.ack).at)return 'uncommitted';
    if(['open','sent'].includes(status))return 'procurement';
    return 'blocked';
}
async function earlyClosureCommitments(ctx:OrgContext,wo:Doc,taskId?:string){
    const [requirements,links,orders,requisitions]=await Promise.all([listDocs(root(ctx)+'/procurement_requirements'),listDocs(root(ctx)+'/mnt_supply_links'),listDocs(root(ctx)+'/procurement_orders'),listDocs(root(ctx)+'/procurement_requisitions')]);
    const matchesTask=(x:Obj)=>!taskId||str(x.taskId)===taskId;
    const associated=links.filter(x=>x.data.woCode===wo.id&&x.data.status==='active'&&matchesTask(x.data));
    const sources=requirements.filter(x=>x.data.source==='maintenance'&&object(x.data.maintenanceSource).woCode===wo.id&&matchesTask(object(x.data.maintenanceSource)));
    const owned=sources.filter(x=>!links.some(l=>l.data.requirementId===x.id&&l.data.status==='active'&&(l.data.woCode!==wo.id||!matchesTask(l.data))));
    const ownIds=new Set(owned.map(x=>x.id));
    const plan=object(wo.data.taskPlanning),items=(taskId?[object(plan[taskId])]:Object.values(plan)).flatMap(v=>Object.values(object(v))).map(object);
    const ids=new Set([...sources.map(x=>x.id),...associated.map(x=>str(x.data.requirementId)),...items.map(x=>str(x.requirementId))].filter(Boolean));
    const poIds=new Set(items.map(x=>str(x.poId)).filter(Boolean));
    const reqMap=new Map(requisitions.map(r=>[r.id,str(r.data.requirementId)]));
    const refs=(p:Doc)=>[str(p.data.requirementId),...texts(p.data.requirementIds),...rows(p.data.lines).map(l=>str(l.requirementId)||reqMap.get(str(l.requisitionId))||'')].filter(Boolean);
    const matched=orders.filter(p=>poIds.has(p.id)||refs(p).some(id=>ids.has(id))||rows(p.data.lines).some(l=>(l.workOrderId===wo.id||l.woCode===wo.id)&&(!taskId||!str(l.taskId)||str(l.taskId)===taskId)));
    const classify=(p:Doc)=>closurePurchaseState(p.data,refs(p).length>0&&refs(p).every(id=>ownIds.has(id))&&rows(p.data.lines).every(l=>ownIds.has(str(l.requirementId)||reqMap.get(str(l.requisitionId))||'')));
    const uncommitted=matched.filter(p=>classify(p)==='uncommitted');
    const procurement=matched.filter(p=>classify(p)==='procurement');
    const hard=matched.filter(p=>['received','shared','blocked'].includes(classify(p)));
    const blocked=[...procurement,...hard].map(p=>p.id);
    const active=matched.filter(p=>!['inactive','uncommitted'].includes(classify(p)));
    const heldIds=new Set(active.flatMap(refs));
    const heldReqs=new Set(active.flatMap(p=>rows(p.data.lines).map(l=>str(l.requisitionId))));
    const cancellableRequisitions=requisitions.filter(r=>ownIds.has(str(r.data.requirementId))&&!heldIds.has(str(r.data.requirementId))&&!heldReqs.has(r.id)&&str(r.data.status)!=='cancelled');
    return {owned,associated,blocked,procurement,hard,uncommitted,cancellableRequisitions,heldIds,unownedIds:[...ids].filter(id=>!ownIds.has(id)),missingPoIds:[...poIds].filter(id=>!orders.some(o=>o.id===id))};
}
function closureProcurementWrites(ctx:OrgContext,check:Awaited<ReturnType<typeof earlyClosureCommitments>>,reason:string,at:string):Write[]{
    const writes:Write[]=[];
    const cancel=(path:string,doc:Doc,extra:Obj={})=>{const fields={...extra,status:'cancelled',cancelReason:'Work order early closure: '+reason,updatedAt:at,version:(Number(doc.data.version)||0)+1,history:[...rows(doc.data.history),{at,by:ctx.uid,byName:name(ctx),action:'cancelled',note:reason,from:str(doc.data.status),to:'cancelled'}]};writes.push({path:root(ctx)+'/'+path+'/'+doc.id,fields,mask:Object.keys(fields),updateTime:doc.updateTime});};
    // Unreleased orders have no approved commitment. Do not release an older approved version's budget.
    for(const p of check.uncommitted)cancel('procurement_orders',p,{approval:null,validation:null});
    for(const r of check.cancellableRequisitions)cancel('procurement_requisitions',r,{orderId:'',orderNumber:''});
    for(const req of check.owned.filter(x=>!['cancelled','rejected'].includes(str(x.data.status))&&!check.heldIds.has(x.id)))cancel('procurement_requirements',req);
    return writes;
}
function incidentReportingOpen(wo:Doc){
    return !!wo.data.startedAt||Object.values(object(wo.data.taskExecution)).some(v=>!!object(v).startedAt||!!object(v).physicalFinishedAt);
}
function earlyExecutionStarted(wo:Doc){return !!wo.data.startedAt||Object.values(object(wo.data.taskExecution)).some(v=>!!object(v).startedAt||['in_progress','blocked','awaiting_feedback','completed'].includes(str(object(v).status)));}
async function ensureEarlyActuals(ctx:OrgContext,wo:Doc){
    const executions=object(wo.data.taskExecution);
    for(const task of tasksOf(wo)){
        const e=object(executions[str(task.id)]);
        if(e.startedAt||['in_progress','blocked','awaiting_feedback','completed','partial'].includes(str(e.status))){
            if(!taskPerformed(wo.data.source,e.status)||e.reconciled!==true)throw new HttpError(409,'Record actual feedback and reconcile every started task before early closure.');
            taskCompletion(task,object(e.feedback));
        }
    }
    for(const issue of (await listDocs(root(ctx)+'/goods_issues')).filter(x=>x.data.workOrderId===wo.id)){
        const e=object(executions[str(issue.data.taskId)]);
        if(e.reconciled!==true||issue.data.finance==='live'&&!str(issue.data.journalId))throw new HttpError(409,'Post and reconcile all actual goods issues before early closure.');
        for(const l of rows(issue.data.lines)){
            const c=rows(e.consumption).find(v=>v.issueLineId===issue.id+'_'+l.no);
            if(!c||Math.abs(Number(c.consumed)+Number(c.returned)-Number(l.qty))>1e-6)throw new HttpError(409,'Reconcile the issued and returned quantities for '+issue.id+'.');
            await verifyMaintenanceStockLedger(ctx.orgId,str(issue.data.warehouseId),str(l.materialId));
        }
    }
    if((await listDocs(root(ctx)+'/safety_incidents')).some(i=>i.data.woCode===wo.id&&i.data.status!=='cleared'))throw new HttpError(409,'Clear all recorded incidents before early closure.');
}
async function earlyClose(ctx:OrgContext,wo:Doc,prepare=false,safetyFinal=false,cancel=false,technicalFinal=false,procurementFinal=false,notifyProcurement=false){
    if(procurementFinal){if(!object(wo.data.procurementClosureRequest).at||!object(wo.data.earlyClosureRequest).at)throw new HttpError(409,'No authorized procurement closure request.');}
    else if(technicalFinal)await authority(ctx,wo,'MNT.WO.technicalApprove','MNT.WO.CLOSE_APPROVAL');
    else if(safetyFinal)await authority(ctx,wo,'MNT.WO.safety','MNT.SAFETY.SIGNOFF');
    else await authority(ctx,wo,cancel?'MNT.WO.cancel':'MNT.WO.close');
    if(['closed','cancelled'].includes(str(wo.data.status)))throw new HttpError(409,'This order is already final.');
    if(isWindowFreeOrder(wo.data))throw new HttpError(409,'Use safety sign-off to close work that was already executed (retrospective or break-in).');
    return withLock(ctx.orgId,'maintenance_po_commitment',async()=>{
        const fresh=await getDoc(root(ctx)+'/work_orders/'+wo.id);if(!fresh||['closed','cancelled'].includes(str(fresh.data.status)))return {ok:true};wo={...fresh,data:{...fresh.data,...(safetyFinal?{safetySignoff:object(wo.data.safetySignoff)}:{}),...(technicalFinal?{technicalClosure:object(wo.data.technicalClosure)}:{})}};
        const check=await earlyClosureCommitments(ctx,wo);
        const prior=object(wo.data.earlyClosureRequest),reason=requiredText(safetyFinal||technicalFinal||procurementFinal?prior.reason:ctx.body.note||prior.reason,'Early closure reason',10);
        if(notifyProcurement){
            if(!check.procurement.length&&!check.hard.length)throw new HttpError(409,'No committed purchase orders remain. Use early closure.');
            if(!check.procurement.length)throw new HttpError(409,'Resolve shared or received purchase orders in procurement before early closure.');
            const at=nowIso(),request={at,by:ctx.uid,name:name(ctx),reason,poIds:check.procurement.map(p=>p.id)};
            const writes=closureProcurementWrites(ctx,check,reason,at);
            for(const p of check.procurement){const fields={maintenanceCancellationRequest:{woCode:wo.id,...request},updatedAt:at,history:[...rows(p.data.history),{at,by:ctx.uid,byName:name(ctx),action:'maintenance cancellation requested',note:wo.id+': '+reason,from:str(p.data.status),to:str(p.data.status)}]};writes.push({path:root(ctx)+'/procurement_orders/'+p.id,fields,mask:Object.keys(fields),updateTime:p.updateTime});}
            const patch={earlyClosureRequest:prior.at?prior:{at,by:ctx.uid,name:name(ctx),reason},closureFeedbackRequired:true,procurementClosureRequest:request,updatedAt:at,history:history(ctx,wo.data,'Procurement cancellation requested',reason)};
            writes.push({path:root(ctx)+'/work_orders/'+wo.id,fields:patch,mask:Object.keys(patch),updateTime:wo.updateTime});
            if(writes.length>430)throw new HttpError(409,'Too many linked records; resolve in procurement first.');
            await commit(writes);await event(ctx,'work_order.procurement_cancellation_requested',wo.id,reason);await syncOrderAfter(ctx,wo.id,'work_order.procurement_cancellation_requested');return {ok:true,pendingProcurement:true};
        }
        if(check.blocked.length){if(procurementFinal)return {ok:true,pendingProcurement:true};throw new HttpError(409,'Early closure is blocked by committed purchase order(s) or shared orders: '+check.blocked.join(', '));}
        const started=earlyExecutionStarted(wo);
        if(cancel&&object(wo.data.technicalClosurePending).at)throw new HttpError(409,'Resolve the pending technical closure approval before cancellation.');
        if(cancel&&started)throw new HttpError(409,'Record actual work and use early closure after execution starts.');
        if(prepare){
            if(ctx.body.stopConfirmed!==true&&(ctx.body.confirm!==wo.id||ctx.body.noCommitmentConfirmed!==true))throw new HttpError(400,'Confirm that work has stopped safely or has not started.');
            if(prior.at)return {ok:true,pendingClosureFeedback:true};
            const at=nowIso(),execution=object(wo.data.taskExecution),next={...execution};
            for(const [id,raw] of Object.entries(execution)){const e=object(raw);if(e.startedAt&&['in_progress','blocked'].includes(str(e.status)))next[id]={...e,status:'awaiting_feedback',physicalFinishedAt:at,physicalFinishedBy:ctx.uid,earlyStop:true};}
            await saveWo(ctx,wo,{earlyClosureRequest:{at,by:ctx.uid,name:name(ctx),reason},closureFeedbackRequired:true,taskExecution:next},'work_order.early_closure_requested',reason);
            return {ok:true,pendingClosureFeedback:true};
        }
        if(!safetyFinal&&!technicalFinal&&!procurementFinal&&(ctx.body.confirm!==wo.id||!cancel&&ctx.body.noCommitmentConfirmed!==true))throw new HttpError(400,'Confirm the order number and no outstanding PO commitment.');
        if(!cancel&&!object(wo.data.closureFeedback).at){
            if(procurementFinal){await saveWo(ctx,wo,{procurementClosureRequest:{...object(wo.data.procurementClosureRequest),resolvedAt:nowIso()}},'work_order.procurement_cancellation_resolved',reason);return {ok:true,pendingClosureFeedback:true};}
            throw new HttpError(409,'Record closure feedback before technical closure.');
        }
        if(!cancel&&object(wo.data.closureFeedback).rcaRequired===true&&!object(wo.data.closureRca).at){
            if(procurementFinal){await saveWo(ctx,wo,{procurementClosureRequest:{...object(wo.data.procurementClosureRequest),resolvedAt:nowIso()}},'work_order.procurement_cancellation_resolved',reason);return {ok:true,pendingRca:true};}
            throw new HttpError(409,'Complete the linked RCA before technical closure.');
        }
        if(procurementFinal&&started&&!object(wo.data.safetySignoff).at){await saveWo(ctx,wo,{procurementClosureRequest:{...object(wo.data.procurementClosureRequest),resolvedAt:nowIso()}},'work_order.procurement_cancellation_resolved',reason);return {ok:true,pendingSafety:true};}
        await ensureEarlyActuals(ctx,wo);
        if(started&&!object(wo.data.safetySignoff).at)throw new HttpError(409,'Complete safety sign-off for the work actually performed.');
        if(!cancel&&!technicalFinal&&(technicalClosureApprovalRequired(wo.data)||trainingClosureRows(wo.data).length>0||object(wo.data.technicalClosurePending).at)){
            const pending=object(wo.data.technicalClosurePending);
            if(pending.at)return {ok:true,pendingTechnicalApproval:true};
            const at=nowIso(),earlyClosureRequest=prior.at?prior:{at,by:ctx.uid,name:name(ctx),reason};
            await saveWo(ctx,wo,{earlyClosureRequest,...(object(wo.data.procurementClosureRequest).at?{procurementClosureRequest:{...object(wo.data.procurementClosureRequest),resolvedAt:nowIso()}}:{}),technicalClosurePending:{at,by:ctx.uid,name:name(ctx),mode:'early',policyVersion:readMaintenancePolicySnapshot(wo.data.maintenanceGovernance)?.version||0}},'work_order.technical_closure_requested',reason);
            return {ok:true,pendingTechnicalApproval:true};
        }
        const at=nowIso(),execution=object(wo.data.taskExecution);
        const skipped=tasksOf(wo).filter(t=>object(execution[str(t.id)]).status!=='completed').map(t=>str(t.id));
        const writes=closureProcurementWrites(ctx,check,reason,at);
        for(const link of check.associated)writes.push({path:root(ctx)+'/mnt_supply_links/'+link.id,fields:{status:'released',releasedAt:at,releasedBy:ctx.uid},mask:['status','releasedAt','releasedBy'],updateTime:link.updateTime});
        const labour=tasksOf(wo).reduce((n,t)=>n+(Number(object(object(execution[str(t.id)]).feedback).actualHours)||0)*(Number(t.rate)||0),0);
        const spares=Object.values(execution).reduce<number>((n,e)=>n+rows(object(e).consumption).reduce((v,c)=>v+(Number(c.consumed)||0)*(Number(c.unitCost)||0),0),0);
        const closure={at,by:ctx.uid,name:name(ctx),note:str(object(wo.data.closureFeedback).reason)||reason,outcome:started?'work_stopped':'not_started',skippedTaskIds:skipped,previousStatus:str(wo.data.status),noPoCommitment:true};
        const patch={...transitionPatch(wo.data,stateOf({...wo.data,status:cancel?'cancelled':'closed',closureMode:'early'},{}),at,ctx.uid,name(ctx),'work_order.early_closed'),...(object(wo.data.procurementClosureRequest).at?{procurementClosureRequest:{...object(wo.data.procurementClosureRequest),resolvedAt:at}}:{}),...(technicalFinal?{technicalClosure:object(wo.data.technicalClosure),technicalClosurePending:null}:{}),status:cancel?'cancelled':'closed',...(cancel?{cancelledAt:at,cancelledBy:ctx.uid,cancelledByName:name(ctx),cancelReason:reason}:{closedAt:at}),closureMode:'early',...(object(wo.data.safetySignoff).at?{safetySignoff:object(wo.data.safetySignoff)}:{}),earlyClosure:closure,closedBy:ctx.uid,closedByName:name(ctx),finalCost:{labour,spares,services:0,total:labour+spares},updatedAt:at,history:history(ctx,wo.data,cancel?'Work order cancelled before execution':'Work order closed early',reason)};
        writes.push({path:root(ctx)+'/work_orders/'+wo.id,fields:patch,mask:Object.keys(patch),updateTime:wo.updateTime});
        if(writes.length>430)throw new HttpError(409,'Too many linked procurement records; resolve them in procurement first.');
        await releaseMaintenanceReservations(ctx,wo.id);
        await commit(writes);
        await event(ctx,cancel?'work_order.cancelled':'work_order.early_closed',wo.id,reason);
        await syncOrderAfter(ctx,wo.id,cancel?'work_order.cancelled':'work_order.early_closed');
        if(!cancel)await settleWorkOrder(ctx,wo.id);
        return {ok:true};
    });
}
function requireClosureFeedback(d:Obj){
    if(!object(d.closureFeedback).at)throw new HttpError(409,'Record closure feedback before technical closure.');
    if(object(d.closureFeedback).rcaRequired===true&&!object(d.closureRca).at)throw new HttpError(409,'Complete the linked RCA before technical closure.');
}
/** Called only after procurement has recorded an authorized cancellation. Rechecks every linked order. */
export async function finalizeProcurementEarlyClosure(ctx:OrgContext,woCode:string){
    const wo=await getDoc(root(ctx)+'/work_orders/'+woCode);
    if(!wo||['closed','cancelled'].includes(str(wo.data.status))||!object(wo.data.procurementClosureRequest).at)return;
    const policy=ctx.workGroupPolicy||await loadWorkGroupPolicy(ctx.orgId,ctx.me);
    return earlyClose({...ctx,workGroupPolicy:policy},wo,false,false,false,false,true);
}
async function ensureNoDirectResources(ctx:OrgContext,wo:Doc){
 if(!isRequestClosureOrder(wo.data))return;
 const [issues,links]=await Promise.all([listDocs(root(ctx)+'/goods_issues'),listDocs(root(ctx)+'/mnt_supply_links')]);
 if(issues.some(i=>i.data.workOrderId===wo.id)||links.some(i=>i.data.woCode===wo.id&&i.data.status==='active')||rows(wo.data.sparesUsed).length||rows(wo.data.spares).length||rows(wo.data.services).length||tasksOf(wo).some(t=>rows(t.spares).length||rows(t.services).length)||Object.keys(object(wo.data.taskPlanning)).length)
  throw new HttpError(409,'This retrospective order has resource activity. Resolve the discrepancy through controlled maintenance review; do not close it as no-spares/no-services.');
}
async function finalizeSafetyClosure(ctx:OrgContext,wo:Doc){
    requireClosureFeedback(wo.data);
    const executions=object(wo.data.taskExecution),retrospective=isRequestClosureOrder(wo.data);
        const at = nowIso(),
            spares = Object.values(executions).reduce<number>(
                (sum, e) => sum + rows(object(e).consumption).reduce((n, c) => n + Number(c.consumed) * Number(c.unitCost || 0), 0),
                0,
            ),
            labour = tasksOf(wo).reduce(
                (n, t) => n + Number(object(object(executions[str(t.id)]).feedback).actualHours) * Number(t.rate || 0),
                0,
            );
        const services = tasksOf(wo).reduce(
            (n, t) =>
                skippedPmTask(wo.data.source,object(executions[str(t.id)]).status)?n:n +
                rows(t.services).reduce(
                    (sum, s) => sum + Number(object(object(object(wo.data.taskPlanning)[str(t.id)])[str(s.id)]).cost || 0),
                    0,
                ),
            0,
        );
        await saveWo(
            ctx,
            wo,
            {
                status: 'closed',
                ...transitionPatch(wo.data,stateOf({...wo.data,status:'closed'},{}),at,ctx.uid,name(ctx),'work_order.technical_closed'),
                closedBy: ctx.uid,
                closedByName: name(ctx),
                closedAt: at,
                safetySignoff:object(wo.data.safetySignoff),closureMode:'safety',
                ...(object(wo.data.technicalClosure).at?{technicalClosure:object(wo.data.technicalClosure),technicalClosurePending:null}:{}),
                finalCost: {
                    spares,
                    labour,
                    services,
                    total: spares + labour + services,
                    ...(retrospective?{pendingLabourValuation:tasksOf(wo).some(t=>!(Number(t.rate)>0)),actualLabourMinutes:Number(object(wo.data.directCompletion).durationMinutes)}:{}),
                    pendingMaterialValuation: Object.values(executions).some((e) =>
                        rows(object(e).consumption).some((c) => c.unitCost === null),
                    ),
                },
            },
            object(wo.data.technicalClosure).at?'work_order.technical_closed':'work_order.safety_closed',
        );
        await releaseMaintenanceReservations(ctx, wo.id);
        for (const id of texts(wo.data.windowIds)) {
            const window = (await getDoc(`${root(ctx)}/maintenance_windows/${identifier(id)}`))!;
            let complete = true;
            for (const s of rows(window.data.tasks)) {
                const other = await internalOrder(ctx, s.woCode);
                if (!(other.data.status==='closed'&&other.data.closureMode==='early')&&!terminalTask(other.data.source,object(object(other.data.taskExecution)[str(s.taskId)]).status)) complete = false;
            }
            if (complete)
                await commit([
                    {
                        path: `${root(ctx)}/maintenance_windows/${id}`,
                        fields: { status: 'completed', completedAt: at },
                        mask: ['status', 'completedAt'],
                        updateTime: window.updateTime,
                    },
                ]);
        }
        // Financial settlement: internal labour is journalled to the work order cost center at closure.
        const settlement = await settleWorkOrder(ctx, wo.id);
        return { ok: true, settlement: str(object(settlement).status) };
    }
/** Executed break-in: once stores has issued every spare used, an executor confirms actual usage (and BOM installs). */
async function breakInConfirmUsage(ctx:OrgContext,wo:Doc,task:Obj|undefined,e:Obj){
    if(!task)throw new HttpError(400,'Select the break-in task.');
    if(!outsideExecutionAccess(ctx.workGroupPolicy,wo,str(task.id)))await authority(ctx,wo,'MNT.WO.execute','MNT.TASK.FEEDBACK');
    if(object(wo.data.safetySignoff).at)throw new HttpError(409,'Task execution is locked after safety sign-off or closure.');
    if(e.status!=='awaiting_issue')throw new HttpError(409,'Actual usage is confirmed once, after stores has issued the spares.');
    if(!texts(e.performers).includes(ctx.uid)&&!bypass(ctx,'mnt.task.execution_team'))throw new HttpError(403,'Only the people who did the break-in job confirm the spares used.');
    const state=await breakInIssueState(ctx,wo);
    if(!state.complete)throw new HttpError(409,state.openVouchers.length?'Stores has not yet issued voucher '+state.openVouchers.join(', ')+'.':'Stores has not yet issued every spare used on this break-in job.');
    const at=nowIso();
    await reconcileTask(ctx,wo,task,{...e,status:'completed',completedAt:at,completedBy:ctx.uid},true);
    const fresh=(await getDoc(root(ctx)+'/work_orders/'+wo.id))!;
    if(str(fresh.data.status)==='in_progress')await saveWo(ctx,fresh,{status:'completed',completedAt:at,completedBy:ctx.uid,completedByName:name(ctx)},'break_in.usage_confirmed',str(task.id));
    return {ok:true};
}
/** Executed break-in: (re)submit the actual spares cost for Chart of Authority approval (planner; reason required). */
async function breakInSubmitCost(ctx:OrgContext,wo:Doc){
    await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
    const ca=object(wo.data.costApproval);
    if(ca.status==='approved')throw new HttpError(409,'The break-in cost is already approved.');
    if(ca.status==='pending'&&str(ca.requestId)){
        const req=await getDoc(root(ctx)+'/fin_requests/'+identifier(ca.requestId));
        if(req&&!['rejected','withdrawn'].includes(str(req.data.status)))throw new HttpError(409,str(ca.requestId)+' is still waiting for approval.');
    }
    const reason=requiredText(ctx.body.reason,'Reason for submitting the break-in cost',10).slice(0,500);
    // Actual consumption once reconciled, otherwise the booked usage; unit cost from the posted issue, else the booked
    // average cost, else the live average cost of the material.
    const booked=rows(object(wo.data.breakInBooking).spares),consumed=Object.values(object(wo.data.taskExecution)).flatMap(x=>rows(object(x).consumption));
    const source=consumed.length?consumed.map(c=>({materialId:str(c.materialId),warehouseId:str(c.warehouseId),materialNumber:str(c.materialNumber),description:str(c.description),qty:Number(c.consumed),uom:str(c.uom),unitCost:Number(c.unitCost)>0?Number(c.unitCost):null})):booked.map(b=>({materialId:str(b.materialId),warehouseId:str(b.warehouseId),materialNumber:str(b.materialNumber),description:str(b.description),qty:Number(b.qty),uom:str(b.uom),unitCost:Number(b.unitCost)>0?Number(b.unitCost):null}));
    const lines:Obj[]=[];
    for(const l of source){
        let unit=l.unitCost??(Number(booked.find(b=>str(b.materialId)===l.materialId)?.unitCost)||null);
        if(unit===null){const v=await stockValOf(ctx.orgId,l.warehouseId,l.materialId);unit=v.updateTime&&v.avg>0?v.avg:null;}
        lines.push({materialNumber:l.materialNumber,description:l.description,qty:l.qty,uom:l.uom,unitCost:unit,value:unit===null?null:Math.round(unit*l.qty*100)/100});
    }
    const amount=lines.reduce<number>((n,l)=>n+(Number(l.value)||0),0);
    if(!(amount>0)){await saveWo(ctx,wo,{costApproval:{status:'not_required',amount:0,lines}},'break_in.cost_not_required',reason);return {ok:true,status:'not_required'};}
    const costApproval=await submitBreakInCost(ctx,wo,{amount,lines},reason);
    await saveWo(ctx,wo,{costApproval},'break_in.cost_submitted',costApproval.requestId+' · '+costApproval.amount);
    return {ok:true,requestId:costApproval.requestId};
}
export async function executeMaintenanceAction(ctx: OrgContext, wo: Doc, action: string) {
    const b = ctx.body,
        executions = object(wo.data.taskExecution),
        task = tasksOf(wo).find((t) => t.id === str(b.taskId)),
        e = object(executions[str(b.taskId)]);
    const retrospective=isRequestClosureOrder(wo.data);
    if(['closed','cancelled'].includes(str(wo.data.status)))throw new HttpError(409,'A closed or cancelled work order cannot be reopened or modified.');
    if(isExecutedBreakIn(wo.data)){
        // Executed break-in: work is done. Only stores issue (inventory routes), usage confirmation, reconciliation,
        // Chart of Authority cost approval, incidents, safety sign-off and technical closure remain.
        if(!['break_in_confirm_usage','break_in_submit_cost','reconcile_task','safety_signoff','report_incident','clear_incident','technical_close','confirm_closure_rca'].includes(action))
            throw new HttpError(409,'This break-in job was booked as executed work. Stores issue its spares, the executor confirms actual usage, then cost approval and safety sign-off close it.');
        if(action==='break_in_confirm_usage')return breakInConfirmUsage(ctx,wo,task,e);
        if(action==='break_in_submit_cost')return breakInSubmitCost(ctx,wo);
        if(action==='reconcile_task'){
            await authority(ctx,wo,'MNT.view','MNT.SPARES.RECONCILE');
            if(!task)throw new HttpError(400,'Select a maintenance task.');
            if(object(wo.data.safetySignoff).at)throw new HttpError(409,'Task execution is locked after safety sign-off or closure.');
            return reconcileTask(ctx,wo,task,e);
        }
    }
    const pmOccurrence=wo.data.source==='preventive_maintenance'&&task?rows(wo.data.pmOccurrences).find(o=>(str(o.taskId)||str(o.id))===str(task.id)):undefined;
    const pmExceptions=object(wo.data.pmTaskExceptions),pmException=object(pmExceptions[str(b.taskId)]);
    if(wo.data.source==='preventive_maintenance'){
      if(object(wo.data.pmPaper).channel==='paper'&&object(wo.data.pmPaper).returnVerification!=='reconciled'&&['start_task','task_step_check','finish_task_execution','pm_adjust_timing','complete_task','pm_record_observation','pause_task','resume_task','block_task','pm_close_unexecuted','early_close','prepare_early_close','cancel_order_legacy'].includes(action))throw new HttpError(409,'Paper execution is issued; reconcile the controlled returned document before using mobile execution or closure.');
      const keys:Record<string,PmAction>={pm_adjust_timing:'execute',book_break_in:'execute',task_step_check:'execute',pm_record_observation:'observation',pm_handover:'handover',pm_ack_handover:'handover',pm_report_machine_state:'exception_report',pm_resolve_machine_state:'exception_resolve',pm_close_unexecuted:'task_close',start_task:'execute',finish_task_execution:'execute',complete_task:'execute',block_task:'execute',pause_task:'execute',resume_task:'execute',reconcile_task:'reconcile'};
      if(keys[action])await pmRole(ctx,keys[action],recordPath(wo));
    }
    if(action==='pm_record_observation'){
        if(!task||!pmOccurrence)throw new HttpError(400,'Choose a called PM task.');
        if(!outsideExecutionAccess(ctx.workGroupPolicy,wo,str(task.id)))await authority(ctx,wo,'MNT.WO.execute','MNT.TASK.FEEDBACK');
        const tid=str(task.id),ids=texts(object(object(object(wo.data.taskPlanning)[tid]).allocation).personnel);
        if(!ids.includes(ctx.uid)&&!bypass(ctx,'mnt.pm.observation.assignment'))throw new HttpError(403,'Only assigned personnel can submit observations.');
        const all=object(wo.data.pmObservations),prior=rows(all[tid]);
        let v:ReturnType<typeof normalizeObservation>;try{v=normalizeObservation({...b,photoDigest:str(b.photo)?createHash('sha256').update(str(b.photo)).digest('hex'):''},Date.now());if(observationReplay(prior.find(o=>o.mutationId===v.mutationId),v,ctx.uid))return {ok:true,reused:true};}catch(err){throw new HttpError(409,err instanceof Error?err.message:'Invalid observation');}
        if(terminalTask(wo.data.source,e.status)||object(wo.data.safetySignoff).at||object(wo.data.earlyClosureRequest).at)throw new HttpError(409,'Finalized task cannot receive new observations.');
        if(str(b.expectedRevision)!==str(wo.data.updatedAt))throw new HttpError(409,'Work order changed since this draft was opened. Refresh and review the current task before resubmitting.');
        if(prior.length>=100)throw new HttpError(409,'Observation limit reached. Use the controlled work-order feedback process.');
        let photoPath='';
        const photo=str(b.photo);
        if(photo){
          if(photo.length>800000||!/^[A-Za-z0-9+/=]+$/.test(photo))throw new HttpError(400,'JPEG photo exceeds 600 KB.');
          const buffer=Buffer.from(photo,'base64');
          if(buffer.length<4||buffer.length>600000||buffer[0]!==255||buffer[1]!==216||buffer[buffer.length-2]!==255||buffer[buffer.length-1]!==217)throw new HttpError(400,'Choose a valid JPEG photo, maximum 600 KB.');
          photoPath=root(ctx)+'/mnt/pm_observations/'+wo.id+'/'+identifier(tid)+'/'+identifier(v.mutationId)+'-'+maintenanceKey(photo).slice(0,24)+'.jpg';
          const [ok]=await storage.write([{path:photoPath,content:photo,contentType:'image/jpeg'}]);if(!ok)throw new HttpError(502,'Photo upload failed; retry the observation.');
        }
        await saveWo(ctx,wo,{pmObservations:{...all,[tid]:[...prior,{...v,photoPath,by:ctx.uid,byName:name(ctx),receivedAt:nowIso()}]}},'pm.observation.recorded',tid+' · '+v.mutationId);
        return {ok:true};
    }
    if(action==='task_closure_verify'){
        // Role-authorized closure verification of a finished task (technical closure approver; never a performer).
        if(!task)throw new HttpError(400,'Choose the task to verify.');
        await authority(ctx,wo,'MNT.WO.technicalApprove','MNT.WO.CLOSE_APPROVAL');
        if(object(wo.data.safetySignoff).at)throw new HttpError(409,'Closure verification is locked after safety sign-off.');
        if(!terminalTask(wo.data.source,e.status))throw new HttpError(409,'Verify closure after the task is finished and its feedback is recorded.');
        if(texts(e.performers).includes(ctx.uid)&&!bypass(ctx,'mnt.task.closure_verification_independence'))throw new HttpError(403,'You performed this task; another authorized person must verify its closure.');
        const tid=str(task.id),all=object(wo.data.taskVerification),verified=b.verified!==false,note=str(b.note).trim().slice(0,500);
        if(!verified&&note.length<10)throw new HttpError(400,'Give a reason of at least 10 characters to withdraw a closure verification.');
        if(verified&&object(all[tid]).at)return {ok:true,reused:true};
        const next:Obj={...all};
        if(verified)next[tid]={at:nowIso(),by:ctx.uid,name:name(ctx),note,taskStatus:str(e.status),reconciled:e.reconciled===true};else delete next[tid];
        await saveWo(ctx,wo,{taskVerification:next},verified?'task.closure_verified':'task.closure_verification_withdrawn',tid+(note?' · '+note:''));
        return {ok:true};
    }
    if(action==='book_break_in'){
        // A break-in job done on the spot during this task, booked from the maintenance window Gantt.
        if(!task)throw new HttpError(400,'Choose the task during which the break-in job was done.');
        if(!outsideExecutionAccess(ctx.workGroupPolicy,wo,str(task.id)))await authority(ctx,wo,'MNT.WO.execute','MNT.TASK.FEEDBACK');
        if(object(wo.data.safetySignoff).at||object(wo.data.earlyClosureRequest).at||!['scheduled','in_progress','completed'].includes(str(wo.data.status)))throw new HttpError(409,'Book a break-in job on an order that is scheduled, in execution or completed, before safety sign-off.');
        if(!str(e.startedAt)&&!terminalTask(wo.data.source,e.status))throw new HttpError(409,'Book a break-in job against a task that has started.');
        const key=str(b.bookingKey);if(!/^[A-Za-z0-9_-]{8,64}$/.test(key))throw new HttpError(400,'Booking reference is missing; reopen the form.');
        const booked=await bookExecutedBreakIn(ctx,wo,task,readBreakIn(b.breakIn,ctx.uid),{start:str(e.startedAt)||nowIso(),end:nowIso()},{choice:(list,code,label)=>actualClosureChoice(list,code,label)},{key:'window:'+key,origin:'executed_break_in',source:'the maintenance window'});
        await event(ctx,'break_in.booked',wo.id,str(task.id)+' → '+booked.code);
        return {ok:true,...booked};
    }
    if(action==='pm_adjust_timing'){
        // Correct the actual start / end / duration before feedback, within the occurrence's schedule window.
        if(!task||!pmOccurrence)throw new HttpError(400,'Choose a called PM task.');
        if(!outsideExecutionAccess(ctx.workGroupPolicy,wo,str(task.id)))await authority(ctx,wo,'MNT.WO.execute','MNT.TASK.FEEDBACK');
        if(e.status!=='awaiting_feedback'||object(wo.data.safetySignoff).at||object(wo.data.earlyClosureRequest).at)throw new HttpError(409,'Actual time can be corrected after End task and before the PM feedback is submitted.');
        if(!texts(e.performers).includes(ctx.uid)&&!bypass(ctx,'mnt.task.execution_team'))throw new HttpError(403,'Only this task execution team may correct its actual time.');
        if(!['start_end','start_duration','end_duration'].includes(str(b.endMode)))throw new HttpError(400,'Enter start and end, start and duration, or end and duration.');
        const reason=requiredText(b.reason,'Reason for the time correction',10).slice(0,500),at=nowIso();
        let timing:ReturnType<typeof pmFinishTiming>;
        try{timing=pmFinishTiming(str(e.startedAt),b.endMode,'',b.durationMinutes,at,{startAt:b.startAt,endAt:b.endAt,window:await pmTimingWindow(ctx,wo,pmOccurrence)});}catch(err){throw new HttpError(400,err instanceof Error?err.message:'Invalid PM time');}
        const previous=object(e.pmTiming);
        await saveWo(ctx,wo,{taskExecution:{...executions,[str(task.id)]:{...e,physicalFinishedAt:timing.actualEndAt,pmTiming:{...timing,recordedBy:ctx.uid,adjustedAt:at,adjustedBy:ctx.uid,adjustedReason:reason,previous:{actualStartAt:str(previous.actualStartAt),actualEndAt:str(previous.actualEndAt),actualMinutes:Number(previous.actualMinutes)||0}}}}},'pm.timing_adjusted',str(task.id)+' · '+str(previous.actualStartAt)+'→'+timing.actualStartAt+' / '+str(previous.actualEndAt)+'→'+timing.actualEndAt+' · '+reason);
        return {ok:true,timing};
    }
    if(action==='pm_handover'||action==='pm_ack_handover'){
        if(!task||!pmOccurrence||terminalTask(wo.data.source,e.status)||object(wo.data.safetySignoff).at||object(wo.data.earlyClosureRequest).at)throw new HttpError(409,'Choose an unfinished PM task.');
        if(!outsideExecutionAccess(ctx.workGroupPolicy,wo,str(task.id)))await authority(ctx,wo,'MNT.WO.execute','MNT.TASK.FEEDBACK');
        const tid=str(task.id),ids=texts(object(object(object(wo.data.taskPlanning)[tid]).allocation).personnel),all=object(wo.data.pmHandovers),prior=rows(all[tid]),last=prior.at(-1),at=nowIso();
        if(!ids.includes(ctx.uid)&&!bypass(ctx,'mnt.pm.handover.assignment'))throw new HttpError(403,'Only assigned personnel may hand over or acknowledge this task.');
        let entry:Obj;
        if(action==='pm_ack_handover'){
            if(!last||last.kind!=='handover'||last.to!==ctx.uid)throw new HttpError(409,'No pending handover addressed to you.');
            entry={kind:'acknowledgement',handoverAt:last.at,at,by:ctx.uid,byName:name(ctx)};
        }else{
            if(e.status==='in_progress')throw new HttpError(409,'Stop physical work safely and record the block before handing over.');
            if(last?.kind==='handover')throw new HttpError(409,'The previous handover is awaiting acknowledgement.');
            const to=str(b.to);if(to===ctx.uid||!ids.includes(to)||b.stopConfirmed!==true)throw new HttpError(400,'Choose another assigned employee and confirm physical work is safely stopped.');
            entry={kind:'handover',to,at,by:ctx.uid,byName:name(ctx),note:requiredText(b.note,'Outstanding work and handover details',10).slice(0,1000),safety:requiredText(b.safetyNote,'Current equipment and safety state',10).slice(0,1000)};
        }
        await saveWo(ctx,wo,{pmHandovers:{...all,[tid]:[...prior,entry]}},'pm.'+action,tid);return {ok:true};
    }
    if(action==='pm_close_unexecuted'){
        if(!task||!pmOccurrence)throw new HttpError(400,'Select a called PM task.');
        await authority(ctx,wo,'MNT.WO.close');
        if(!['scheduled','in_progress'].includes(str(wo.data.status))||object(wo.data.safetySignoff).at||object(wo.data.earlyClosureRequest).at||object(wo.data.closureFeedback).at)throw new HttpError(409,'Use the standard closure workflow for this order state.');
        return withLock(ctx.orgId,'maintenance_po_commitment',()=>withLock(ctx.orgId,'inventory_movements',async()=>{
        const tid=str(task.id),reason=str(b.note).trim();
        const [issues,links,reservations,times,requirements,check]=await Promise.all([listDocs(root(ctx)+'/goods_issues'),listDocs(root(ctx)+'/mnt_supply_links'),listDocs(root(ctx)+'/inventory_reservations'),listDocs(root(ctx)+'/maintenance_time_bookings'),listDocs(root(ctx)+'/procurement_requirements'),earlyClosureCommitments(ctx,wo,tid)]);
        const actualRecords=issues.some(x=>x.data.workOrderId===wo.id&&x.data.taskId===tid)||times.some(x=>x.data.woCode===wo.id&&x.data.taskId===tid)||!!e.feedback||!!e.physicalFinishedAt||!!Object.keys(object(object(wo.data.serviceReports)[tid])).length;
        const scopedReservations=reservations.filter(x=>x.data.workOrderId===wo.id&&x.data.taskId===tid);
        const ambiguous=links.some(x=>x.data.woCode===wo.id&&x.data.status==='active'&&!str(x.data.taskId))||reservations.some(x=>x.data.workOrderId===wo.id&&!str(x.data.taskId)&&(Number(x.data.qty)>0||Number(x.data.issued)>0))||requirements.some(x=>{const s=object(x.data.maintenanceSource);return s.woCode===wo.id&&!str(s.taskId)&&!['cancelled','rejected'].includes(str(x.data.status));});
        if(check.blocked.length)throw new HttpError(409,'Committed, shared or received purchase orders prevent this task closure: '+check.blocked.join(', ')+'. Resolve through Procurement first.');
        const resourceCommitments=ambiguous||check.unownedIds.length>0||check.missingPoIds.length>0||scopedReservations.some(x=>Number(x.data.issued)>0);
        try{validateUnexecuted({started:!!e.startedAt,status:str(e.status),reason,resourceCommitments,actualRecords,confirmed:b.noWorkConfirmed===true});}catch(err){throw new HttpError(409,err instanceof Error?err.message:'Cannot close unexecuted task');}
        const windowId=str(object(wo.data.taskWindows)[tid])||str(wo.data.windowId),w=windowId?await getDoc(root(ctx)+'/maintenance_windows/'+identifier(windowId)):null;
        if(!w||!['scheduled','authorized','in_progress','completed'].includes(str(w.data.status))||!rows(w.data.tasks).some(s=>s.woCode===wo.id&&s.taskId===tid))throw new HttpError(409,'The task must belong to an existing scheduled maintenance window.');
        const at=nowIso(),entry={...pmException,status:'closed_unexecuted',reason,closedAt:at,closedBy:ctx.uid,closedByName:name(ctx)},writes=closureProcurementWrites(ctx,check,'Task '+tid+': '+reason,at);
        for(const link of check.associated)writes.push({path:root(ctx)+'/mnt_supply_links/'+link.id,fields:{status:'released',releasedAt:at,releasedBy:ctx.uid},mask:['status','releasedAt','releasedBy'],updateTime:link.updateTime});
        for(const r of scopedReservations.filter(r=>Number(r.data.qty)>0)){
            await maintenancePermission(ctx,'INV.issue',await nodePath(ctx.orgId,str(r.data.warehouseId)));
            await verifyMaintenanceStockLedger(ctx.orgId,str(r.data.warehouseId),str(r.data.materialId));
            const version=(Number(r.data.version)||0)+1;
            writes.push({path:root(ctx)+'/inventory_reservations/'+r.id,fields:{...r.data,qty:0,status:'released',version,at},updateTime:r.updateTime},{path:root(ctx)+'/material_journal/MR_'+r.id+'_'+version,fields:{...r.data,type:'MAINTENANCE_RESERVATION_RELEASE',status:'posted',reconciled:true,balancesDelta:{reservedStock:-Number(r.data.qty)},postedAt:at,postedBy:ctx.uid},exists:false});
        }
        const next={...executions,[tid]:{...e,status:'not_executed',feedback:{actualHours:0,actualMinutes:0,workPerformed:'No work performed',followUp:reason},outcomeReason:reason,outcomeAt:at,outcomeBy:ctx.uid,reconciled:true,reconciliationMode:'unused_resources_released',resourceClosure:{at,by:ctx.uid,cancelledOrderIds:check.uncommitted.map(x=>x.id),releasedReservationIds:scopedReservations.filter(r=>Number(r.data.qty)>0).map(r=>r.id)},consumption:[],windowId}};
        const complete=tasksOf(wo).every(t=>terminalTask(wo.data.source,object(next[str(t.id)]).status));
        const patch={taskExecution:next,pmTaskExceptions:{...pmExceptions,[tid]:entry},pmExceptionHistory:[...rows(wo.data.pmExceptionHistory),{taskId:tid,...entry}],status:complete?'completed':wo.data.status,...(complete?{completedAt:at,completedBy:ctx.uid}:{}),updatedAt:at,history:history(ctx,wo.data,'pm.task_not_executed',tid+' · '+reason)};
        writes.push({path:root(ctx)+'/work_orders/'+wo.id,fields:patch,mask:Object.keys(patch),updateTime:wo.updateTime});
        if(writes.length>430)throw new HttpError(409,'Too many linked transactions; reconcile resources manually.');
        await commit(writes);
        await event(ctx,'pm.task_not_executed',wo.id,tid+' · '+reason);
        const current=await getDoc(root(ctx)+'/maintenance_windows/'+w.id);
        if(current){const members=await Promise.all(rows(current.data.tasks).map(async s=>{const order=await internalOrder(ctx,s.woCode);return terminalTask(order.data.source,object(object(order.data.taskExecution)[str(s.taskId)]).status)||order.data.status==='closed'&&order.data.closureMode==='early';}));if(members.every(Boolean))await commit([{path:root(ctx)+'/maintenance_windows/'+current.id,fields:{status:'completed',executionCompletedAt:at},mask:['status','executionCompletedAt'],updateTime:current.updateTime}]);}
        await syncOrderAfter(ctx,wo.id,'pm.task_not_executed');
        return {ok:true};
        }));
    }
    if(action==='pm_report_machine_state'||action==='pm_resolve_machine_state'){
        if(!task||!pmOccurrence)throw new HttpError(400,'Select a called PM occurrence.');
        if(object(wo.data.safetySignoff).at||object(wo.data.earlyClosureRequest).at||terminalTask(wo.data.source,e.status)||e.status==='awaiting_feedback')throw new HttpError(409,'Execution feedback or closure is already in progress; use the normal closure process.');
        const actual=str(b.actualState),required=str(pmOccurrence.requiredMachineState),reason=str(b.note).trim(),at=nowIso(),tid=str(task.id);
        const allocation=object(object(object(wo.data.taskPlanning)[tid]).allocation);
        if(action==='pm_report_machine_state'){
            if(!outsideExecutionAccess(ctx.workGroupPolicy,wo,tid))await authority(ctx,wo,'MNT.WO.execute','MNT.TASK.FEEDBACK');
            if(!texts(allocation.personnel).includes(ctx.uid)&&!texts(e.performers).includes(ctx.uid)&&!bypass(ctx,'mnt.pm.exception.assignment'))throw new HttpError(403,'Only assigned personnel may report an execution exception.');
            if(pmException.status==='open')throw new HttpError(409,'An equipment-state exception is already open for this occurrence.');
            try{validateMachineException(required,actual,reason);}catch(err){throw new HttpError(400,err instanceof Error?err.message:'Invalid equipment state');}
            if(e.status==='in_progress'&&b.stopConfirmed!==true)throw new HttpError(409,'Confirm physical work has stopped safely before reporting.');
            const entry={status:'open',type:'equipment_not_in_planned_state',requiredState:required,actualState:actual,reason,at,by:ctx.uid,byName:name(ctx)};
            await saveWo(ctx,wo,{pmTaskExceptions:{...pmExceptions,[tid]:entry},pmExceptionHistory:[...rows(wo.data.pmExceptionHistory),{taskId:tid,...entry}],...(e.startedAt&&e.status==='in_progress'?{taskExecution:{...executions,[tid]:{...e,status:'blocked',blockReason:'Equipment not in planned state: '+reason,blockedAt:at}}}:{})},'pm.machine_state_exception',tid+' · '+reason);
            return {ok:true};
        }
        await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
        if(pmException.status!=='open')throw new HttpError(409,'No open exception to resolve.');
        if(actual!==required||reason.length<10||reason.length>1000)throw new HttpError(400,'Confirm the required machine state and explain the resolution (10–1000 characters).');
        const entry={...pmException,status:'resolved',resolvedAt:at,resolvedBy:ctx.uid,resolvedByName:name(ctx),resolution:reason,resolvedState:actual};
        await saveWo(ctx,wo,{pmTaskExceptions:{...pmExceptions,[tid]:entry},pmExceptionHistory:[...rows(wo.data.pmExceptionHistory),{taskId:tid,...entry}]},'pm.machine_state_resolved',tid+' · '+reason);
        return {ok:true};
    }
    if(action==='approve_order_stage'){
        const approval=await approveStage(ctx,wo);
        await saveWo(ctx,wo,{stageApproval:approval,stageApprovalHistory:[...rows(wo.data.stageApprovalHistory),approval]},approval.status==='approved'?'work_order.stage_approved':'work_order.stage_approval_vote',str(approval.note));return {ok:true,pendingApproval:approval.status==='pending'};
    }
    if(action==='notify_procurement_cancel')return earlyClose(ctx,wo,false,false,false,false,false,true);
    if(action==='retry_procurement_closure'){await authority(ctx,wo,'MNT.WO.close');return finalizeProcurementEarlyClosure(ctx,wo.id);}
    if(action==='early_close'||action==='prepare_early_close')return earlyClose(ctx,wo,true);
    if(action==='record_closure_feedback'){
        await authority(ctx,wo,'MNT.WO.close');
        if(object(wo.data.closureFeedback).at)throw new HttpError(409,'Closure feedback is already recorded and immutable.');
        if(!object(wo.data.earlyClosureRequest).at&&!['completed','verified'].includes(str(wo.data.status)))throw new HttpError(409,'Complete or stop work before recording closure feedback.');
        const setting=await getDoc(root(ctx)+'/maintenance_closure_settings/default'),at=nowIso();
        const feedback={...validateClosureFeedback(wo.data,object(b.feedback),closureThreshold(setting?.data.thresholdMinutes),earlyExecutionStarted(wo)||retrospective,at),at,by:ctx.uid,byName:name(ctx),policyVersion:Number(setting?.data.version)||0};
        await saveWo(ctx,wo,{closureFeedback:feedback,closureFeedbackRequired:true},'work_order.closure_feedback_recorded',feedback.reason);
        const current=await getDoc(root(ctx)+'/work_orders/'+wo.id);
        if(current&&object(current.data.earlyClosureRequest).at&&!earlyExecutionStarted(current)&&!feedback.rcaRequired&&!object(current.data.procurementClosureRequest).at)return earlyClose({...ctx,body:{...b,confirm:wo.id,noCommitmentConfirmed:true,note:feedback.reason}},current);
        if(current&&object(current.data.procurementClosureRequest).at&&!feedback.rcaRequired)return finalizeProcurementEarlyClosure(ctx,wo.id);
        return {ok:true,pendingRca:feedback.rcaRequired};
    }
    if(action==='confirm_closure_rca'){
        await authority(ctx,wo,'MNT.WO.close');
        if(object(wo.data.closureFeedback).rcaRequired!==true||object(wo.data.closureRca).at)throw new HttpError(409,'No outstanding RCA is required.');
        const id=identifier(b.documentId),document=await getDoc(root(ctx)+'/drkms_documents/'+id);
        if(!document||!publishedClosureRca(document.data,wo.id))throw new HttpError(409,'Publish an RCA linked to this exact breakdown work order in Documents & Records first.');
        await saveWo(ctx,wo,{closureRca:{at:nowIso(),by:ctx.uid,byName:name(ctx),documentId:id,title:str(document.data.title)}},'work_order.rca_verified',id);
        const current=await getDoc(root(ctx)+'/work_orders/'+wo.id);
        if(current&&object(current.data.procurementClosureRequest).at)return finalizeProcurementEarlyClosure(ctx,wo.id);
        if(current&&object(current.data.earlyClosureRequest).at&&!earlyExecutionStarted(current))return earlyClose({...ctx,body:{...b,confirm:wo.id,noCommitmentConfirmed:true,note:str(object(current.data.closureFeedback).reason)}},current);
        return {ok:true};
    }
    if(action==='cancel_order_legacy')return earlyClose(ctx,wo,false,false,true);
    if(action==='handover')throw new HttpError(409,'Equipment handover is no longer a work order closure step.');
    if(action==='technical_close'){
        const pending=object(wo.data.technicalClosurePending);
        if(!pending.at||['closed','cancelled'].includes(str(wo.data.status)))throw new HttpError(409,technicalClosureApprovalRequired(wo.data)?'Technical closure approval is not pending.':'Technical closure approval is no longer required under this work order policy.');
        await authority(ctx,wo,'MNT.WO.technicalApprove','MNT.WO.CLOSE_APPROVAL');
        const excluded=new Set([str(pending.by),str(object(wo.data.safetySignoff).by),...Object.values(executions).flatMap(e=>texts(object(e).performers)),...rows(wo.data.timeLogs).map(e=>str(e.uid))].filter(Boolean));
        if(excluded.has(ctx.uid)&&!bypass(ctx,'mnt.wo.technical_closure.independence'))throw new HttpError(403,'An independent technical closure approver is required.');
        const note=requiredText(b.note,'Technical closure approval notes',10);
        const trainingVerification=trainingClosureEvidence(wo.data,b.trainingVerification,ctx);
        const input=approvalInput(wo.data,'technicalClosure'),flow=await decideMaintenanceFlow(ctx,wo,'technicalClosure',input.payload,input.startedAt,input.previous,input.exclude,'approve',note);
        if(flow?.status==='pending'){await saveWo(ctx,wo,{technicalClosurePending:{...pending,flow:flowPlain(flow)},technicalClosureVoteHistory:[...rows(wo.data.technicalClosureVoteHistory),flowPlain(flow)]},'work_order.technical_closure_vote',note);return {ok:true,pendingTechnicalApproval:true};}
        const approved:Doc={...wo,data:{...wo.data,technicalClosure:{at:nowIso(),by:ctx.uid,name:name(ctx),note,policyVersion:pending.policyVersion,trainingVerification,...(flow?{flow:flowPlain(flow)}:{})}}};
        if(pending.mode==='early')return earlyClose(ctx,approved,false,false,false,true);
        if(!object(wo.data.safetySignoff).at)throw new HttpError(409,'Complete safety sign-off first.');
        if((await listDocs(root(ctx)+'/safety_incidents')).some(i=>i.data.woCode===wo.id&&i.data.status!=='cleared'))throw new HttpError(409,'Clear every recorded incident or near miss before technical closure.');
        if(retrospective)await ensureNoDirectResources(ctx,wo);
        else for(const t of tasksOf(wo))await requireApprovedWindow(ctx,wo,str(t.id));
        closurePrerequisites(wo.data);await ensureClosureResources(ctx,wo);
        const result=await finalizeSafetyClosure(ctx,approved);
        for(const id of texts(wo.data.windowIds)){
            const window=await getDoc(root(ctx)+'/maintenance_windows/'+identifier(id));
            if(!window||!object(window.data.safetyClosure).at||object(window.data.finalClosure).at)continue;
            const all=await Promise.all(texts(window.data.workOrderIds).map(id=>internalOrder(ctx,id)));
            if(!all.length||!all.every(order=>order.data.status==='closed'))continue;
            const finalClosure={at:nowIso(),by:ctx.uid,name:name(ctx),note:'All required work order technical closure approvals completed.',workOrderIds:all.map(order=>order.id)};
            await commit([{path:root(ctx)+'/maintenance_windows/'+window.id,fields:{finalClosure,history:history(ctx,window.data,'Maintenance window closed after technical approvals','')},mask:['finalClosure','history'],updateTime:window.updateTime}]);
            await event(ctx,'window.closed',window.id,'Work order technical approvals completed');
        }
        return result;
    }

    if(action==='upload_service_report'){
        await authority(ctx,wo,'MNT.WO.execute','MNT.TASK.FEEDBACK');
        if(!task||!['in_progress','blocked','awaiting_feedback','completed'].includes(str(e.status))||!texts(e.performers).includes(ctx.uid)&&!bypass(ctx,'mnt.task.execution_team'))throw new HttpError(403,'Only the allocated execution team can upload the completed service report.');
        const service=rows(task.services).find(s=>s.id===b.serviceId);
        if(!service)throw new HttpError(400,'Choose a service on this task.');
        const data=str(b.data);if(data.length>2_000_000)throw new HttpError(400,'Service report exceeds 1.5 MB.');const buffer=Buffer.from(data,'base64');
        if(!data||data.length>2_000_000||!/^[A-Za-z0-9+/=]+$/.test(data)||buffer.length>1_500_000||buffer.subarray(0,5).toString('latin1')!=='%PDF-'||/\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/.test(buffer.toString('latin1')))throw new HttpError(400,'Upload a PDF service report without active content, maximum 1.5 MB.');
        const filename=str(b.filename).slice(0,150)||'service-report.pdf';
        const path=root(ctx)+'/mnt/service_reports/'+wo.id+'/'+identifier(task.id)+'/'+identifier(service.id)+'/'+maintenanceKey(nowIso(),ctx.uid,data).slice(0,24)+'.pdf';
        const [ok]=await storage.write([{path,content:data,contentType:'application/pdf'}]);if(!ok)throw new HttpError(502,'Service report upload failed.');
        const all=object(wo.data.serviceReports),reports=object(all[str(task.id)]);
        await saveWo(ctx,wo,{serviceReports:{...all,[str(task.id)]:{...reports,[str(service.id)]:{path,filename,by:ctx.uid,at:nowIso()}}}},'service.report_attached',filename);
        return {ok:true,filename};
    }
    if(retrospective){
        if(!['complete_task','safety_signoff','report_incident','clear_incident'].includes(action))throw new HttpError(409,'No planning, scheduling, new execution or resource transactions are allowed on work already completed at request review.');
        if(action==='complete_task'){
            await authority(ctx,wo,'MNT.WO.execute','MNT.TASK.FEEDBACK');
            if(wo.data.status!=='in_progress'||!task||e.status!=='awaiting_feedback'||object(wo.data.safetySignoff).at)throw new HttpError(409,'This retrospective feedback is not pending.');
            const source=object(wo.data.directCompletion),executor=object(source.executor),minutes=Number(source.durationMinutes);
            if(str(executor.uid)!==ctx.uid&&!bypass(ctx,'mnt.direct_completion.executor_feedback'))throw new HttpError(403,'The named employee who performed the work must confirm the execution feedback.');
            const submitted=object(b.feedback);
            const feedback:Obj={...submitted,workPerformed:str(source.reportedWork)};
            if(feedback.noSparesOrServicesConfirmed!==true)throw new HttpError(400,'Explicitly confirm no spare parts or external services were used.');
            
            taskCompletion(task,feedback);
            if(!Number.isInteger(minutes)||minutes<=0)throw new HttpError(409,'The source request has an invalid recorded duration.');
            await ensureNoDirectResources(ctx,wo);
            const at=nowIso(),actualHours=minutes/60;
            await saveWo(ctx,wo,{taskExecution:{...executions,[str(task.id)]:{...e,status:'completed',feedback:{...feedback,actualHours,actualMinutes:minutes,services:[]},completedAt:at,completedBy:str(executor.uid),feedbackRecordedBy:ctx.uid,feedbackRecordedAt:at,reconciled:true,reconciliationMode:'no_resources_confirmed',reconciledAt:at,reconciledBy:ctx.uid,consumption:[],bomUpdated:false}},status:'completed',completedBy:str(executor.uid),completedByName:str(executor.name),completedAt:at,timeLogs:[{id:'DIRECT_COMPLETION',uid:str(executor.uid),name:str(executor.name),date:str(source.performedDate),hours:actualHours,minutes,note:'Actual work reported on '+str(wo.data.wrCode)}]},'task.completed_from_request',str(task.id));
            return {ok:true};
        }
    }
    if (['start_task', 'task_step_check', 'block_task','finish_task_execution', 'complete_task', 'confirm_consumption', 'reconcile_task'].includes(action)) {
        if (action === 'reconcile_task') {
            await authority(ctx, wo, 'MNT.view', 'MNT.SPARES.RECONCILE');
        } else if(!outsideExecutionAccess(ctx.workGroupPolicy,wo,str(b.taskId)))await authority(ctx, wo, 'MNT.WO.execute', 'MNT.TASK.FEEDBACK');
        if (!task) throw new HttpError(400, 'Select a maintenance task.');
        if (['closed', 'cancelled'].includes(str(wo.data.status)) || object(wo.data.safetySignoff).at)
            throw new HttpError(409, 'Task execution is locked after safety sign-off or closure.');
        const w = await requireApprovedWindow(ctx, wo, str(task.id));
        if (action === 'reconcile_task') return reconcileTask(ctx, wo, task, e);
        if (action === 'confirm_consumption') {
            if (!texts(e.performers).includes(ctx.uid) && !bypass(ctx, 'mnt.task.execution_team')) throw new HttpError(403, 'The task execution team must confirm actual usage.');
            return reconcileTask(ctx, wo, task, e, true);
        }
        if (terminalTask(wo.data.source,e.status)) throw new HttpError(409, 'Completed task history is immutable.');
        if (action === 'start_task') {
            if(wo.data.source==='preventive_maintenance'){const blocker=await pmSchedulePlanningBlocker(ctx,wo);if(blocker)throw new HttpError(409,blocker);const check=await planChecklist(ctx,wo);if(!check.ready)throw new HttpError(409,'PM planning is no longer fully ready: '+[...check.items.filter(i=>!i.done).map(i=>i.label),...check.problems].slice(0,6).join('; '));}

            if(pmOccurrence){try{verifyMachineState(str(pmOccurrence.requiredMachineState),str(b.pmActualMachineState),pmException.status==='open');}catch(err){throw new HttpError(409,err instanceof Error?err.message:'Equipment state not verified');}}
            await pmRegistrySafety(ctx,wo,task);
            if(str(task.registryTaskId)){
                const current=await equipmentTaskSafetySnapshot(ctx,str(wo.data.unitId),task);
                if(current.classificationVerdict.exception&&!rows(w.data.safetySteps).some(s=>s.independentSafety===true&&s.taskId===rows(w.data.tasks).find(t=>t.woCode===wo.id&&t.taskId===task.id)?.id&&str(s.completedAt)))throw new HttpError(409,'Independent task-specific Safety authorization is required before starting exceptional work.');
            }
            await requireStageApproval(ctx,wo,'before_assessment');
            await requireStageApproval(ctx,wo,'after_readiness');
            await requireStageApproval(ctx,wo,'before_execution');
            if(object(wo.data.earlyClosureRequest).at)throw new HttpError(409,'Early closure requested. Do not start new work.');
            if(e.status==='awaiting_feedback'||e.status==='in_progress')throw new HttpError(409,'This task is already started or physically finished.');
            const selected = rows(w.data.tasks).find((t) => t.woCode === wo.id && t.taskId === task.id)!;
            for (const dependency of texts(selected.dependencies)) {
                const s = rows(w.data.tasks).find((s) => s.id === dependency)!;
                const other = await order(ctx, s.woCode),
                    prior = object(object(other.data.taskExecution)[str(s.taskId)]);
                if (prior.status !== 'completed') throw new HttpError(409, 'Complete every predecessor task before starting this task.');
            }
            const {gate}=await currentChecks(ctx,wo,task,w);
            if(!gate.ready)throw new HttpError(409,gate.reason);
            const allocation = object(object(object(wo.data.taskPlanning)[str(task.id)]).allocation);
            for (const other of await listDocs(`${root(ctx)}/work_orders`))
                for (const [id, raw] of Object.entries(object(other.data.taskExecution))) {
                    const running = object(raw);
                    if ((other.id === wo.id && id === task.id) || !['in_progress', 'blocked'].includes(str(running.status))) continue;
                    const otherWindow = await getDoc(`${root(ctx)}/maintenance_windows/${str(running.windowId)}`),
                        otherSchedule = rows(otherWindow?.data.tasks).find((s) => s.woCode === other.id && s.taskId === id);
                    if (
                        texts(running.performers).some((p) => texts(allocation.personnel).includes(p)) ||
                        texts(selected.tools).some((tool) => texts(otherSchedule?.tools).includes(tool))
                    )
                        throw new HttpError(
                            409,
                            'An assigned person or exclusive tool is already occupied by another active maintenance task.',
                        );
                }
            if (!texts(allocation.personnel).includes(ctx.uid) && !bypass(ctx, 'mnt.task.execution_team'))
                throw new HttpError(403, 'Only personnel allocated to this task may start it.');
            await saveWo(
                ctx,
                wo,
                {
                    status: 'in_progress',
                    startedAt: wo.data.startedAt || nowIso(),
                    taskExecution: {
                        ...executions,
                        [str(task.id)]: {
                            ...e,
                            taskId: task.id,
                            status: 'in_progress',
                            windowId: w.id,
                            startedAt: e.startedAt || nowIso(),
                            startedBy: ctx.uid,
                            performers: texts(allocation.personnel),
                            // Each step is checked personally with its time taken (paper executions keep the controlled paper record).
                            stepChecksRequired: object(wo.data.pmPaper).channel !== 'paper' && taskSteps(task).length > 0,
                            stepChecks: object(e.stepChecks),
                            ...(pmOccurrence?{pmStateChecks:[...rows(e.pmStateChecks),{requiredState:str(pmOccurrence.requiredMachineState),actualState:str(b.pmActualMachineState),at:nowIso(),by:ctx.uid}]}:{}),
                        },
                    },
                },
                'task.started',
                str(task.id),
            );
            await commit([
                {
                    path: `${root(ctx)}/maintenance_windows/${w.id}`,
                    fields: { status: 'in_progress' },
                    mask: ['status'],
                    updateTime: w.updateTime,
                },
            ]);
            return { ok: true };
        }
        if (!['in_progress', 'blocked','awaiting_feedback'].includes(str(e.status)))
            throw new HttpError(409, 'Start the task before recording execution results.');
        if (!texts(e.performers).includes(ctx.uid) && !bypass(ctx, 'mnt.task.execution_team')) throw new HttpError(403, 'Only this task execution team may record feedback.');
        const steps=taskSteps(task),progress=stepProgress(steps,e.stepChecks);
        if(action==='task_step_check'){
            // A step is checked complete personally by a member of the execution team, with the time it took.
            if(e.status!=='in_progress')throw new HttpError(409,'Check steps while the task is in progress, before ending it.');
            const i=Number(b.step),tid=str(task.id);
            if(!Number.isInteger(i)||i<0||i>=steps.length)throw new HttpError(400,'Select a step of this task.');
            if(b.stepTitle!==undefined&&str(b.stepTitle).trim()!==steps[i])throw new HttpError(409,'The task steps have changed. Refresh and check the step again.');
            const all=object(e.stepChecks),prev=progress.checks[i],done=b.done!==false,others=bypass(ctx,'mnt.task.step_check_owner');
            if(prev&&prev.by!==ctx.uid&&!others)throw new HttpError(403,'This step was checked by '+(prev.name||'another person')+'; only that person can change it.');
            const next:Obj={...all};
            let detail=tid+' · step '+(i+1);
            if(done){
                const minutes=Number(b.minutes),max=maxStepMinutes(str(e.startedAt));
                if(!Number.isInteger(minutes)||minutes<1||minutes>1440)throw new HttpError(400,'Enter the time taken in whole minutes (1–1440).');
                if(minutes>max)throw new HttpError(400,'The time taken cannot exceed the time since the task started ('+max+' min).');
                if(prev&&prev.minutes===minutes)return {ok:true,reused:true};
                next[String(i)]={index:i,title:steps[i],done:true,minutes,at:nowIso(),by:ctx.uid,name:name(ctx),...(prev?{previousMinutes:prev.minutes}:{})};
                detail+=' · '+minutes+' min'+(prev?' (was '+prev.minutes+')':'');
            }else{
                if(!prev)return {ok:true,reused:true};
                delete next[String(i)];
            }
            await saveWo(ctx,wo,{taskExecution:{...executions,[tid]:{...e,stepChecks:next}}},done?'task.step_checked':'task.step_unchecked',detail);
            return {ok:true};
        }
        if(action==='finish_task_execution'){
            if(e.status!=='in_progress')throw new HttpError(409,'Only an active task can be marked physically complete.');
            if(e.stepChecksRequired===true&&progress.open.length&&!(pmOccurrence&&b.stoppedEarly===true))throw new HttpError(409,'Check every step as complete with its time taken ('+progress.open.length+' of '+steps.length+' open)'+(pmOccurrence?', or confirm that work stopped before completion.':', or block the task with a reason.'));
            const recordedAt=nowIso();
            let timing:ReturnType<typeof pmFinishTiming>|undefined;
            if(pmOccurrence){try{const window=['start_end','start_duration','end_duration'].includes(str(b.endMode))?await pmTimingWindow(ctx,wo,pmOccurrence):null;timing=pmFinishTiming(str(e.startedAt),b.endMode,b.capturedAt,b.durationMinutes,recordedAt,{startAt:b.startAt,endAt:b.endAt,window});}catch(err){throw new HttpError(400,err instanceof Error?err.message:'Invalid PM completion time');}}
            const stopped:Obj=e.stepChecksRequired===true&&progress.open.length>0?{stoppedEarly:{at:recordedAt,by:ctx.uid,openSteps:progress.open.map(i=>i+1)}}:{};
            await saveWo(ctx,wo,{taskExecution:{...executions,[str(task.id)]:{...e,...stopped,status:'awaiting_feedback',physicalFinishedAt:timing?.actualEndAt||recordedAt,physicalFinishedBy:ctx.uid,...(timing?{pmTiming:{...timing,recordedBy:ctx.uid}}:{})}}},'task.physical_execution_finished',str(task.id)+(timing?' · '+timing.mode+' · '+timing.actualStartAt+' → '+timing.actualEndAt+' · '+timing.actualMinutes+' min'+(timing.startCorrected?' · start corrected from '+timing.recordedStartAt:''):'')+(progress.total?' · steps '+progress.done+'/'+progress.total+(progress.open.length&&e.stepChecksRequired===true?' · stopped before completion':''):''));return {ok:true};
        }
        if (action === 'block_task') {
            if(e.status==='awaiting_feedback')throw new HttpError(409,'Physical execution has finished; record feedback instead.');
            await saveWo(
                ctx,
                wo,
                {
                    taskExecution: {
                        ...executions,
                        [str(task.id)]: {
                            ...e,
                            status: 'blocked',
                            blockReason: requiredText(b.note, 'Reason for blocking', 5),
                            blockedAt: nowIso(),
                        },
                    },
                },
                'task.blocked',
            );
            return { ok: true };
        }
        const partial=!!pmOccurrence&&object(b.feedback).pmOutcome==='partial';
        if(partial&&(!e.startedAt||e.status==='in_progress'||object(b.feedback).pmStopConfirmed!==true||str(object(b.feedback).followUp).trim().length<10))throw new HttpError(409,'Stop physical work safely, record actual work and describe outstanding scope before partial feedback.');
        if(pmOccurrence&&pmException.status==='open'&&!partial)throw new HttpError(409,'Resolve the open PM equipment-state exception before recording completion. Unexecuted work must not be marked complete.');
        if(pmOccurrence&&e.status==='in_progress')throw new HttpError(409,'Confirm End task and actual time before submitting PM feedback.');
        if(e.stepChecksRequired===true&&!partial&&progress.open.length)throw new HttpError(409,'Every step must be checked complete with its time taken before the task is completed ('+progress.open.length+' open)'+(pmOccurrence?'; otherwise record it as stopped before completion.':'.'));
        const timing=object(e.pmTiming);
        const submitted=object(b.feedback);
        // PM feedback by CHECK / EXECUTE outcome (version 2); failure classification only for a break-in job done on the spot.
        const pm=pmOccurrence&&submitted.closureFieldsVersion===2?await pmOutcomeFeedback(ctx,wo,task,pmOccurrence,e,submitted):null;
        const feedback = pm?pm.feedback:await normalClosureFeedback(ctx,wo,task,pmOccurrence&&timing.actualMinutes?{...submitted,durationMinutes:timing.actualMinutes,actualMinutes:timing.actualMinutes,actualHours:Number(timing.actualMinutes)/60}:submitted);
        if(feedback.closureFieldsVersion===1&&str(e.startedAt)&&str(feedback.dateClosed)<str(e.startedAt).slice(0,10))throw new HttpError(400,'Actual completion date cannot precede task execution.');
        taskCompletion(task, feedback);
        for(const service of rows(task.services))if(!str(object(object(object(wo.data.serviceReports)[str(task.id)])[str(service.id)]).path))throw new HttpError(409,'Attach the service report for '+str(service.description)+'.');
        if(pm){
            // Follow-ups are created before the PM task is finalized and are idempotent per task, so a retry never duplicates them.
            if(pm.issue)feedback.workRequestCode=await raisePmFinding(ctx,wo,task,pmOccurrence,pm.issue);
            if(pm.breakIn){
                const booked=await bookExecutedBreakIn(ctx,wo,task,pm.breakIn,{start:str(timing.actualStartAt)||str(e.startedAt),end:str(timing.actualEndAt)||str(e.physicalFinishedAt)||nowIso()},{choice:(list,code,label)=>actualClosureChoice(list,code,label)});
                feedback.breakInSubOrder=booked.code;feedback.breakInVouchers=booked.vouchers;
            }
        }
        const hours = quantity(feedback.actualHours),
            next = {
                ...executions,
                [str(task.id)]: {
                    ...e,
                    status: partial?'partial':'completed',
                    feedback: { ...feedback, actualHours: hours },
                    completedAt: nowIso(),
                    completedBy: ctx.uid,
                    reconciled: false,
                },
            };
        const complete = tasksOf(wo).every((t) => terminalTask(wo.data.source,object(next[str(t.id)]).status));
        await saveWo(
            ctx,
            wo,
            {
                taskExecution: next,
                ...(partial&&pmException.status==='open'?{pmTaskExceptions:{...pmExceptions,[str(task.id)]:{...pmException,status:'closed_partial',closedAt:nowIso(),closedBy:ctx.uid}},pmExceptionHistory:[...rows(wo.data.pmExceptionHistory),{taskId:str(task.id),status:'closed_partial',at:nowIso(),by:ctx.uid,reason:str(feedback.followUp)}]}:{}),
                status: complete ? 'completed' : 'in_progress',
                ...(complete ? { completedAt: nowIso(), completedBy: ctx.uid } : {}),
            },
            partial?'pm.task_partial':'task.completed',
            str(task.id),
        );
        const current = (await getDoc(`${root(ctx)}/maintenance_windows/${w.id}`))!;
        let windowComplete = true;
        for (const scheduled of rows(current.data.tasks)) {
            const related = await internalOrder(ctx, scheduled.woCode);
            if (!(related.data.status==='closed'&&related.data.closureMode==='early')&&!terminalTask(related.data.source,object(object(related.data.taskExecution)[str(scheduled.taskId)]).status)) windowComplete = false;
        }
        if (windowComplete)
            await commit([
                {
                    path: `${root(ctx)}/maintenance_windows/${w.id}`,
                    fields: { status: 'completed', executionCompletedAt: nowIso() },
                    mask: ['status', 'executionCompletedAt'],
                    updateTime: current.updateTime,
                },
            ]);
        return { ok: true };
    }
    if (action === 'safety_signoff') {
        await authority(ctx, wo, 'MNT.WO.safety', 'MNT.SAFETY.SIGNOFF');
        if(retrospective){
            await ensureNoDirectResources(ctx,wo);
            const source=object(wo.data.directCompletion),executor=object(source.executor),minutes=Number(source.durationMinutes);
            const direct=object(executions.DIRECT_COMPLETION);
            if(direct.status==='awaiting_feedback'){
                if(!Number.isInteger(minutes)||minutes<=0||!str(executor.uid)||!str(source.reportedWork))throw new HttpError(409,'The original work request is missing actual work feedback.');
                const at=nowIso(),feedback={workPerformed:str(source.reportedWork),actualHours:minutes/60,actualMinutes:minutes,services:[],noSparesOrServicesConfirmed:true,source:'work_request'};
                executions.DIRECT_COMPLETION={...direct,status:'completed',feedback,completedAt:at,completedBy:str(executor.uid),feedbackRecordedBy:str(source.recordedBy),feedbackRecordedAt:str(source.recordedAt),reconciled:true,reconciliationMode:'no_resources_confirmed',reconciledAt:at,reconciledBy:ctx.uid,consumption:[],bomUpdated:false};
                wo={...wo,data:{...wo.data,taskExecution:executions,completedAt:at,completedBy:str(executor.uid),completedByName:str(executor.name),timeLogs:[{id:'DIRECT_COMPLETION',uid:str(executor.uid),name:str(executor.name),date:str(source.performedDate),hours:minutes/60,minutes,note:'Actual work reported on '+str(wo.data.wrCode)}]}};
            }
        }
        if(object(wo.data.earlyClosureRequest).at){requireClosureFeedback(wo.data);await ensureEarlyActuals(ctx,wo);}
        for (const t of tasksOf(wo)) {
            const state = object(executions[str(t.id)]);
            if(object(wo.data.earlyClosureRequest).at&&!state.startedAt&&!['completed','in_progress','blocked','awaiting_feedback'].includes(str(state.status)))continue;
            if (!terminalTask(wo.data.source,state.status) || state.reconciled !== true)
                throw new HttpError(409, 'Finalize and reconcile every task before safety sign-off.');
            if(skippedPmTask(wo.data.source,state.status))continue;
            if(!retrospective&&!isExecutedBreakIn(wo.data))await requireApprovedWindow(ctx, wo, str(t.id));
            else taskCompletion(t,object(state.feedback));
        }
        if(retrospective)await ensureNoDirectResources(ctx,wo);
        if(isExecutedBreakIn(wo.data)){const ca=object(wo.data.costApproval);if(Number(ca.amount)>0&&ca.status!=='approved')throw new HttpError(409,'The actual break-in cost needs Chart of Authority approval before safety sign-off.');}
        if (!tasksOf(wo).length)throw new HttpError(409,'Safety sign-off cannot be applied before the work is recorded.');
        const previousSignoff=object(wo.data.safetySignoff);
        if(!previousSignoff.at)safetyDeclaration(object(b));
        const incidentRecords = (await listDocs(`${root(ctx)}/safety_incidents`)).filter((i) => i.data.woCode === wo.id);
        if (!previousSignoff.at&&b.declaration === 'none' && incidentRecords.length)
            throw new HttpError(
                409,
                'An incident or near miss is already recorded for this work order. Use the reported-incident declaration.',
            );
        if (incidentRecords.some((i) => i.data.status !== 'cleared'))
            throw new HttpError(409, 'Every recorded incident requires containment and independent safety clearance before sign-off.');
        if (!previousSignoff.at&&b.declaration === 'reported') {
            const incident = await getDoc(`${root(ctx)}/safety_incidents/${identifier(b.incidentId)}`);
            if (!incident || incident.data.woCode !== wo.id || incident.data.status !== 'cleared')
                throw new HttpError(409, 'Link a cleared safety incident for this work order.');
        }
        const signoff=previousSignoff.at?previousSignoff:{declaration:str(b.declaration),noIncidentsConfirmed:b.noIncidentsConfirmed===true,statement:b.declaration==='none'?'No safety incidents or near misses occurred during this maintenance activity.':str(b.narrative),incidentId:str(b.incidentId),note:str(b.note).trim(),by:ctx.uid,name:name(ctx),at:nowIso()};
        const signed:Doc={...wo,data:{...wo.data,safetySignoff:signoff}};
        if(object(wo.data.earlyClosureRequest).at)return earlyClose(ctx,signed,false,true);
        closurePrerequisites(signed.data);await ensureClosureResources(ctx,signed);requireClosureFeedback(signed.data);
        if(technicalClosureApprovalRequired(signed.data)||trainingClosureRows(signed.data).length>0||object(signed.data.technicalClosurePending).at){
            if(!object(signed.data.technicalClosurePending).at)await saveWo(ctx,signed,{safetySignoff:signoff,technicalClosurePending:{at:nowIso(),by:ctx.uid,name:name(ctx),mode:'normal',policyVersion:readMaintenancePolicySnapshot(signed.data.maintenanceGovernance)?.version||0}},'work_order.safety_signed_technical_pending',str(signoff.note));
            return {ok:true,pendingTechnicalApproval:true};
        }
        return finalizeSafetyClosure(ctx,signed);
    }
    if (action === 'report_incident') {
        if(!incidentReportingOpen(wo))throw new HttpError(409,'Work order incident reporting opens when execution starts.');
        await authority(ctx, wo, 'MNT.WO.safety', 'MNT.SAFETY.SIGNOFF');
        const id = 'INC_' + maintenanceKey(wo.id, nowIso(), ctx.uid).slice(0, 16);
        const data: Obj = {
            id,
            woCode: wo.id,
            windowIds: wo.data.windowIds || [],
            equipmentId: wo.data.unitId,
            taskIds: texts(b.taskIds).length ? texts(b.taskIds) : tasksOf(wo).some((t) => t.id === str(b.taskId)) ? [str(b.taskId)] : [],
            classification: requiredText(b.classification, 'Incident classification'),
            narrative: requiredText(b.narrative, 'Incident narrative', 10),
            occurredAt: requiredText(b.occurredAt, 'Incident date'),
            immediateControls: requiredText(b.immediateControls, 'Immediate controls', 10),
            status: 'open',
            createdBy: ctx.uid,
            createdAt: nowIso(),
            peopleOrRoles: str(b.peopleOrRoles),
            followUp: requiredText(b.followUp, 'Incident follow-up', 5),
        };
        if (!Number.isFinite(Date.parse(str(data.occurredAt)))) throw new HttpError(400, 'Enter the incident date and time.');
        await writeDoc(`${root(ctx)}/safety_incidents/${id}`, data, { exists: false });
        await event(ctx, 'incident.reported', id, wo.id);
        return { ok: true, incidentId: id };
    }
    if (action === 'clear_incident') {
        await authority(ctx, wo, 'MNT.WO.safety', 'MNT.SAFETY.SIGNOFF');
        const id = identifier(b.incidentId),
            incident = await getDoc(`${root(ctx)}/safety_incidents/${id}`);
        if (!incident || incident.data.woCode !== wo.id || incident.data.status !== 'open')
            throw new HttpError(409, 'Choose an open incident for this work order.');
        if (incident.data.createdBy === ctx.uid && !bypass(ctx, 'mnt.incident.independent_clearance'))
            throw new HttpError(403, 'An independent safety representative must clear the reported incident.');
        await commit([
            {
                path: `${root(ctx)}/safety_incidents/${id}`,
                fields: {
                    ...incident.data,
                    status: 'cleared',
                    clearance: requiredText(b.note, 'Containment and clearance evidence', 10),
                    clearedAt: nowIso(),
                    clearedBy: ctx.uid,
                },
                updateTime: incident.updateTime,
            },
        ]);
        await event(ctx, 'incident.cleared', id);
        return { ok: true };
    }
    if(action==='return_to_planning'){
        await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
        if(wo.data.status!=='released'||Object.values(executions).some(x=>object(x).startedAt)||Object.keys(object(wo.data.taskWindows)).length)throw new HttpError(409,'Remove unstarted work from its window before returning to planning.');
        const reason=requiredText(b.note,'Reason for returning to planning',10);
        await saveWo(ctx,wo,{status:'planning',readiness:null,scheduleLock:null},'plan.returned_for_update',reason);return {ok:true};
    }
    if (action === 'reassess') {
        await authority(ctx, wo, 'MNT.WO.plan', 'MNT.WO.PLAN');
        if(str(wo.data.assessmentTasksAt))throw new HttpError(409,'Submitted assessments are immutable. Raise a separate work order for additional scope.');
        if (Object.values(executions).some((e) => object(e).startedAt) || !['planning','plan_ready','released'].includes(str(wo.data.status)))
            throw new HttpError(409, 'Executed history is immutable. Create a break-in sub-order for additional scope.');
        if(Object.keys(object(wo.data.taskWindows)).length||str(wo.data.windowId))throw new HttpError(409,'Remove work from its maintenance window before reassessment.');
        const currentCommitments=await earlyClosureCommitments(ctx,wo);
        if(currentCommitments.blocked.length)throw new HttpError(409,'Committed purchase orders prevent reassessment: '+currentCommitments.blocked.join(', '));
        if(currentCommitments.associated.length||currentCommitments.owned.some(x=>!['cancelled','rejected'].includes(str(x.data.status))))throw new HttpError(409,'Resolve existing purchase requirements before reassessment.');
        const reason = requiredText(b.note, 'Controlled reassessment reason', 10);
        await releaseMaintenanceReservations(ctx, wo.id);
        const revision = Number(wo.data.assessmentTasksVersion) || 1;
        await commit([
            {
                path: `${root(ctx)}/maintenance_assessment_revisions/${wo.id}_${revision}`,
                fields: { ...wo.data, revisionReason: reason, archivedAt: nowIso(), archivedBy: ctx.uid },
                exists: false,
            },
            {
                path: `${root(ctx)}/work_orders/${wo.id}`,
                fields: {
                    ...wo.data,...expectedDateCompletionPatch(wo.data,nowIso()),
                    status: 'planning',
                    taskPlanning: {},
                    assessmentReview: null,
                    readiness:null,riskReview:null,scheduleLock:null,costApproval:null,costPlan:null,
                    safety: null,
                    safetySignoff: null,
                    handover: null,
                    reassessmentReason: reason,
                    history: history(ctx, wo.data, 'Controlled reassessment opened', reason),
                },
                updateTime: wo.updateTime,
            },
        ]);
        await event(ctx, 'assessment.reopened', wo.id, reason);
        return { ok: true };
    }
    throw new HttpError(400, 'Unknown task execution action.');
}

export async function maintenanceOperations(ctx: OrgContext) {
    const b = ctx.body,
        action = str(b.action);
    let cachedScope: Awaited<ReturnType<typeof scopeOf>> | null = null;
    const readinessResult = await readinessActions(ctx, action, {
        order, authority, saveWo, syncOrderAfter, displayName: name,
        visible: async (c, path) => { cachedScope ??= await scopeOf(c); return canAt(c, 'MNT.view', path, cachedScope); },
    });
    if (readinessResult !== undefined) return readinessResult;
    if (action === 'line_options') {
        const scope = await scopeOf(ctx),
            nodes = await listDocs(`${root(ctx)}/structure`),
            items: Obj[] = [];
        for (const n of nodes.filter(
            (n) => ['work_center', 'equipment', 'cost_center'].includes(str(n.data.level)) && n.data.status !== 'inactive',
        )) {
            const path = await nodePath(ctx.orgId, n.id);
            if (!canAt(ctx, 'MNT.view', path, scope)) continue;
            const site = nodes.find((s) => s.data.level === 'site' && path.includes(s.id));
            items.push({ id: n.id, name: str(n.data.name), code: str(n.data.code), siteId: site?.id || '', level: str(n.data.level) });
        }
        const mappings = await listDocs(`${root(ctx)}/maintenance_line_mappings`);
        return {
            nodes: items,
            mappings: mappings.map((m) => ({ equipmentId: m.id, ...m.data })),
            canEdit: ctx.role === 'org_super_admin' || hasPerm(ctx.directPermissions, 'ADM.structure') || canAnywhere(ctx, 'MNT.admin'),
        };
    }
    if (action === 'catalog_spec') {
        await order(ctx, b.code);
        const spec = await catalogItemSpec(b.kind === 'services' ? 'services' : 'materials', str(b.catalogCode));
        if (!spec) throw new HttpError(404, 'Catalogue specification not found.');
        return { spec };
    }
    if(action==='pm_verified_window_proposal'){
        const ids=[...new Set(texts(b.workOrderIds))];if(!ids.length||ids.length>30)throw new HttpError(400,'Choose 1 to 30 ready PM work orders.');
        const wos:Doc[]=[];
        for(const id of ids){const wo=await order(ctx,id);await authority(ctx,wo,'MNT.WO.schedule',groupGateRole(ctx.workGroupPolicy,'MNT.WINDOW.LOCK',recordPath(wo))!==null?'MNT.WINDOW.LOCK':'MNT.WO.PLAN');if(!confirmedForWindow(wo)||wo.data.source!=='preventive_maintenance'||wo.data.status!=='released'||str(wo.data.unitId)!==str(b.equipmentId)||object(wo.data.earlyClosureRequest).at)throw new HttpError(409,id+': choose ready PM work orders on the same equipment.');wos.push(wo);}
        try{
            const p=verifiedPlan(wos.flatMap(w=>verifiedPmIntervals(w)));
            const cycle=await getMaintenanceCycle(ctx),timeZone=cycle.timeZone;
            const parts=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(p.start)),v=(k:string)=>parts.find(x=>x.type===k)?.value||'';
            return {date:v('year')+'-'+v('month')+'-'+v('day'),startTime:v('hour')+':'+v('minute'),timeZone,durationHours:p.durationHours,manualOffsets:p.offsets,pmRequiredState:p.requiredState};
        }catch(e){throw new HttpError(409,e instanceof Error?e.message:'No verified PM window proposal');}
    }
    const planningDeps=()=>({windowSave:(c:OrgContext)=>windowSave(c),order,internalOrder,currentWindow,authority,event,history,syncOrderAfter,scheduleGate:(c:OrgContext,wo:Doc)=>groupGateRole(c.workGroupPolicy,'MNT.WINDOW.LOCK',recordPath(wo))!==null?'MNT.WINDOW.LOCK':'MNT.WO.PLAN'});
    if(action==='window_insight')return windowInsight(ctx,planningDeps());
    if (action === 'workspace') {
        const scope = await scopeOf(ctx),
            wos = (await listDocs(`${root(ctx)}/work_orders`)).filter((w) => canAt(ctx, 'MNT.view', recordPath(w), scope)||outsideExecutionAccess(ctx.workGroupPolicy,w));
        const windows = (await listDocs(`${root(ctx)}/maintenance_windows`)).filter((w) =>
            canAt(ctx, 'MNT.view', texts(w.data.path), scope),
        );
        const routing=await responsibilityData(ctx,true);
        const items: Obj[] = [];
        for (const w of wos) {
            if(isWindowFreeOrder(w.data))continue;
            let line: Obj = {};
            try {
                line = await productionLine(ctx, w);
            } catch {}
            items.push({
                code: w.id,
                source:str(w.data.source),pmWindowName:str(w.data.pmWindowName),windowReady:confirmedForWindow(w),
                ...responsibilityFor(routing,w.data,'wo'),
                title: w.data.title,
                status: w.data.status,
                unitId: str(w.data.unitId),
                unitCode: str(w.data.unitCode),
                unitName: str(w.data.unitName),
                scheduledStart: str(w.data.scheduledStart),
                scheduledEnd: str(w.data.scheduledEnd),
                windowId: str(w.data.windowId),
                line,
                siteId: w.data.siteId,
                tasks: tasksOf(w),
                taskPlanning: object(w.data.taskPlanning),
                taskWindows: object(w.data.taskWindows),
            });
        }
        // Weekly PM scope exists at calling time; derive actual booking/loading from child execution windows.
        const weeklyDocs=(await listDocs(root(ctx)+'/maintenance_pm_windows')).filter(w=>canAt(ctx,'MNT.view',texts(w.data.path),scope));
        const personIds=new Set<string>();
        const pmWeeklyWindows=weeklyDocs.map(w=>{
            const orders=wos.filter(o=>o.data.source==='preventive_maintenance'&&o.data.pmWindowId===w.id&&texts(w.data.workOrderIds).includes(o.id));
            const activities=orders.flatMap(o=>tasksOf(o).flatMap(t=>{
                const taskId=str(t.id),occ=rows(o.data.pmOccurrences).filter(r=>(str(r.taskId)||str(r.id))===taskId);
                const allocation=object(object(object(o.data.taskPlanning)[taskId]).allocation),verification=object(allocation.pmVerification),execution=object(object(o.data.taskExecution)[taskId]);
                const windowId=str(object(o.data.taskWindows)[taskId])||str(execution.windowId),child=windows.find(x=>x.id===windowId&&!['cancelled','superseded','rejected'].includes(str(x.data.status))),slot=rows(object(child?.data.schedule).tasks).find(x=>x.woCode===o.id&&x.taskId===taskId);
                const start=slot?Date.parse(str(child?.data.start))+Number(slot.start)*3600000:NaN,end=slot?Date.parse(str(child?.data.start))+Number(slot.finish)*3600000:NaN,booked=Number.isFinite(start)&&Number.isFinite(end)&&end>start;
                const personnel=texts(allocation.personnel);personnel.forEach(id=>personIds.add(id));
                const first=occ[0];if(!first)return [];
                return [{id:o.id+'_'+taskId,woCode:o.id,taskId,activity:str(t.title)||str(t.description),dueDate:str(first.dueDate)||str(first.scheduledStart),durationMinutes:Math.round(Number(t.hours)*60),machineState:str(first.requiredMachineState),personnel,windowId:booked?windowId:'',start:booked?new Date(start).toISOString():'',end:booked?new Date(end).toISOString():'',status:str(execution.status)||(booked?'scheduled':pmPastUnassigned(o.data,taskId,str(w.data.timeZone)||'UTC')?'overdue':'awaiting_planning'),warnings:texts(verification.warnings)}];
            }));
            return {id:w.id,title:str(w.data.title),equipmentName:str(w.data.equipmentName),equipmentNumber:str(w.data.equipmentNumber),weekStart:str(w.data.weekStart),weekEnd:str(w.data.weekEnd),timeZone:str(w.data.timeZone)||'UTC',workOrderIds:orders.map(o=>o.id),activities};
        });
        const cmWeeklyWindows=(await listDocs(root(ctx)+'/maintenance_cm_windows')).filter(w=>canAt(ctx,'MNT.view',texts(w.data.path),scope)).flatMap(w=>{
            const ids=new Set(texts(w.data.workOrderIds));
            const orders=wos.filter(o=>ids.has(o.id)&&correctiveDates(o,w).length>0);
            const activities=orders.flatMap(o=>tasksOf(o).map(t=>{
                const taskId=str(t.id),windowId=str(object(o.data.taskWindows)[taskId]);
                const booked=windows.some(x=>x.id===windowId&&str(x.data.date)>=str(w.data.weekStart)&&str(x.data.date)<=str(w.data.weekEnd)&&!['cancelled','superseded','rejected'].includes(str(x.data.status)));
                return {woCode:o.id,taskId,activity:str(t.title)||str(t.description),scopeDates:correctiveDates(o,w),windowId:booked?windowId:''};
            }));
            return orders.length?[{id:w.id,model:'cm_weekly_planning',title:str(w.data.title),equipmentName:str(w.data.equipmentName),equipmentNumber:str(w.data.equipmentNumber),weekStart:str(w.data.weekStart),weekEnd:str(w.data.weekEnd),timeZone:str(w.data.timeZone),workOrderIds:orders.map(o=>o.id),activities}]:[];
        });
        const people=await Promise.all([...personIds].map(async id=>{const u=await getDoc('users/'+id);return [id,[str(u?.data.firstName),str(u?.data.lastName)].filter(Boolean).join(' ')||id];}));
        return {
            orders: items,
            cmWeeklyWindows,pmWeeklyWindows,pmWeeklyPeople:Object.fromEntries(people),
            testModeOverride: ctx.role==='org_super_admin' && ctx.testMode===true,
            windows: windows.map((w) => ({
                id: w.id,
                ...w.data,
                ...responsibilityFor(routing,w.data,'window'),
                closureSummary:windowClosureSummary(w,wos),
                liveSchedule: executionSchedule(w, wos),
                progress: rows(w.data.tasks).length
                    ? Math.round(
                          (100 *
                              rows(w.data.tasks).filter(
                                  (s) =>
                                      object(object(wos.find((wo) => wo.id === s.woCode)?.data.taskExecution)[str(s.taskId)]).status ===
                                      'completed',
                              ).length) /
                              rows(w.data.tasks).length,
                      )
                    : 0,
            })),
        };
    }
    if (action === 'read') {
        const wo = await syncWorkOrderState(ctx,await order(ctx,b.code)),
            retrospective=isRequestClosureOrder(wo.data),executedBreakIn=isExecutedBreakIn(wo.data),windowFree=retrospective||executedBreakIn,
            readinessData = windowFree?{items:[],problems:[],blockers:[],ready:true}:await readiness(ctx, wo),
            permissions: Obj = {};
        let assessmentBlockReason='';
        for (const [key, perm, gate] of [
            ['reconcile', 'MNT.view', 'MNT.SPARES.RECONCILE'],
            ['assess', 'MNT.view', 'MNT.WR.ASSESS'],
            ['reviewAssessment', 'MNT.assessment.review', 'MNT.ASSESS.REVIEW'],
            ['plan', 'MNT.WO.plan', 'MNT.WO.PLAN'],
            ['execute', 'MNT.WO.execute', 'MNT.TASK.FEEDBACK'],
            ['safety', 'MNT.WO.safety', 'MNT.SAFETY.SIGNOFF'],
            
            ['close', 'MNT.WO.close', ''],
        ]) {
            try {
                // Assessment is intentionally open to employees who can view the
                // work order at their organizational scope. Conversion, planning,
                // execution, approvals and closure remain role-gated.
                if (key === 'assess') {await requireWorkOrderAssessor(ctx,wo);}
                else if (key === 'reviewAssessment') {
                    if(!maintenanceAssessmentApprovalRequired(wo.data))throw Error('Approval not required');
                    if(str(wo.data.status)!=='planning'||([str(wo.data.requestedBy),wo.data.executionMode==='confirmed_request'?'':str(wo.data.createdBy),str(wo.data.assessedBy),str(wo.data.assessmentTasksBy)].includes(ctx.uid)&&!bypass(ctx,'mnt.assessment.review_independence')))throw new Error('Not independently reviewable');
                    await maintenancePermission(ctx, 'MNT.assessment.review', recordPath(wo));
                    await requireMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',recordPath(wo));
                }
                else if(key!=='execute'||!outsideExecutionAccess(ctx.workGroupPolicy,wo))await authority(ctx, wo, perm, gate);
                permissions[key] = true;
            } catch (e) {
                if(key==='assess')assessmentBlockReason=e instanceof Error?e.message:'Assessment access could not be verified.';
                permissions[key] = false;
            }
        }
        if(retrospective){
            for(const k of ['assess','reviewAssessment','plan','reconcile'])permissions[k]=false;
            permissions.execute=false;
            permissions.safety=permissions.safety===true&&!['closed','cancelled'].includes(str(wo.data.status));
        }
        if(executedBreakIn)for(const k of ['assess','reviewAssessment','plan'])permissions[k]=false;
        permissions.earlyClose=permissions.close===true&&!windowFree&&!['closed','cancelled'].includes(str(wo.data.status));
        const earlyCheck=permissions.earlyClose?await earlyClosureCommitments(ctx,wo):null;
        if(object(wo.data.earlyClosureRequest).at){permissions.assess=false;permissions.plan=false;permissions.reviewAssessment=false;permissions.cancel=false;}
        permissions.createBreakIn=permissions.close===true&&['completed','verified','closed'].includes(str(wo.data.status));
        if(retrospective&&['completed','closed'].includes(str(wo.data.status))){try{await authority(ctx,wo,'MNT.WO.close');permissions.createBreakIn=true;}catch{/* restricted */}}
        if(['closed','cancelled'].includes(str(wo.data.status)))for(const k of ['reconcile','assess','reviewAssessment','plan','execute','safety','close'])permissions[k]=false;
        if(str(wo.data.status)!=='planning'||['approved','pending'].includes(str(object(wo.data.assessmentReview).status))||Object.keys(object(wo.data.taskPlanning)).length)permissions.assess=false;
        if(object(wo.data.assessmentReview).status==='approved'||wo.data.assessmentDraft)permissions.reviewAssessment=false;
        if(wo.data.source==='preventive_maintenance'){permissions.assess=false;permissions.reviewAssessment=false;}
        const approvalStage=configuredOrderApprovalStage(wo.data);
        permissions.approveOrderStage=false;
        if(approvalStage&&stageReached(wo.data,approvalStage)&&stageApprovalPending(wo.data,approvalStage)){
            try{await maintenancePermission(ctx,'MNT.assessment.review',recordPath(wo));await requireMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',recordPath(wo));const excluded=[wo.data.requestedBy,wo.data.createdBy,...(approvalStage==='before_assessment'?[]:[wo.data.assessedBy,wo.data.assessmentTasksBy,wo.data.plannedBy,object(wo.data.readiness).by])];permissions.approveOrderStage=!excluded.includes(ctx.uid)||ctx.testMode===true;}catch{/* unauthorized */}
        }
        if(stageApprovalPending(wo.data,'before_assessment'))permissions.assess=false;
        permissions.technicalApprove=false;
        if(object(wo.data.technicalClosurePending).at&&!['closed','cancelled'].includes(str(wo.data.status))){
            try{
                await authority(ctx,wo,'MNT.WO.technicalApprove','MNT.WO.CLOSE_APPROVAL');
                const excluded=[str(object(wo.data.technicalClosurePending).by),str(object(wo.data.safetySignoff).by),...Object.values(object(wo.data.taskExecution)).flatMap(e=>texts(object(e).performers)),...rows(wo.data.timeLogs).map(e=>str(e.uid))];
                permissions.technicalApprove=!excluded.includes(ctx.uid)||ctx.testMode===true;
            }catch{/* no approval authority */}
        }
        permissions.confirmReadiness=permissions.plan===true;
        if(permissions.plan&&groupAt(ctx.workGroupPolicy,recordPath(wo))){
            try{await requireMaintenanceRole(ctx,'MNT.WO.RELEASE',recordPath(wo));}
            catch{permissions.confirmReadiness=false;}
        }
        permissions.signoff=permissions.safety===true&&wo.data.workflowCode==='WO200'&&!object(wo.data.technicalClosurePending).at;
        permissions.schedule=!['closed','cancelled'].includes(str(wo.data.status))&&canAt(ctx,'MNT.WO.schedule',recordPath(wo),await scopeOf(ctx));
        permissions.cancel =
            ['planning', 'plan_ready', 'released', 'scheduled'].includes(str(wo.data.status)) &&
            !object(wo.data.earlyClosureRequest).at&&!earlyExecutionStarted(wo)&&!earlyCheck?.blocked.length&&canAt(ctx, 'MNT.WO.cancel', recordPath(wo), await scopeOf(ctx));
        const users = await runQuery({ from: [{ collectionId: 'users' }], where: fieldEq('orgId', ctx.orgId) });
        const pool=await workGroupResourcePool(ctx.orgId,wo,users);
        const display=await riskDisplay(ctx,tasksOf(wo));
        const names=new Map((tasksOf(wo).some(t=>texts(t.skillCodes).length)?await assessmentSkills():[]).map(s=>[s.code,s.label] as [string,string]));
        const staff=new Map(users.map(u=>[u.id,new Set(texts(u.data.skillCodes))]));
        const skillFit=Object.fromEntries(tasksOf(wo).map(t=>{
            const ids=texts(object(object(object(wo.data.taskPlanning)[str(t.id)]).allocation).personnel);
            return [str(t.id),trainingCoverage(texts(t.skillCodes),ids.map(uid=>({uid,skills:staff.get(uid)||new Set<string>()})),names)];
        }));
        // Who could coach each task skill if the planner adds them to the team.
        const skillHolders=permissions.plan?Object.fromEntries(tasksOf(wo).map(t=>[str(t.id),Object.fromEntries([...new Set(texts(t.skillCodes))].map(code=>[code,pool.people.filter(p=>staff.get(p.id)?.has(code)).map(p=>p.id)]))])):{};
        const rolePeople=wo.data.source!=='preventive_maintenance'&&permissions.plan&&tasksOf(wo).some(t=>rows(t.internalRoleRequirements).length||Array.isArray(t.subtaskRoles))
            ?(await capacityContext(ctx)).artisans:[];
        const workflow=await getDoc(`${root(ctx)}/maintenance_workflow_settings/default`);
        const reviewRole=configuredMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',recordPath(wo),workflow?.data.approverRoles);
        const routing=await responsibilityData(ctx,true),approvalKey=object(wo.data.technicalClosurePending).at?'technicalClosure':approvalStage&&stageReached(wo.data,approvalStage)&&stageApprovalPending(wo.data,approvalStage)||wo.data.workflowCode==='WO020'?'workOrder':null;
        const approvalPreview=approvalKey&&!['closed','cancelled'].includes(str(wo.data.status))?approvalPreviewFor(routing,wo.data,approvalKey,recordPath(wo)):null;
        if(approvalPreview&&!approvalPreview.actions.some(a=>a.actorUid===ctx.uid)){if(approvalKey==='technicalClosure')permissions.technicalApprove=false;else if(approvalStage)permissions.approveOrderStage=false;else permissions.reviewAssessment=false;}
        const pmPendingScheduleIds=[...new Set(rows(wo.data.pmOccurrences).filter(o=>pmNeedsPlanning(wo.data,str(o.taskId)||str(o.id),pmStoredZone(wo.data))).map(o=>str(o.scheduleId)).filter(Boolean))];
        const pmPlanningBlocker=wo.data.source==='preventive_maintenance'&&!['completed','closed','cancelled'].includes(str(wo.data.status))&&!(rows(wo.data.pmOccurrences).length>0&&tasksOf(wo).length>0&&tasksOf(wo).every(t=>pmPastUnassigned(wo.data,str(t.id),pmStoredZone(wo.data))||terminalTask(wo.data.source,object(object(wo.data.taskExecution)[str(t.id)]).status)))?await pmSchedulePlanningBlocker(ctx,wo).catch(()=> 'Could not verify the complete called schedule plan. Refresh before execution.'):'';
        const cycle=await getMaintenanceCycle(ctx),d=wo.data,zone=str(object(d.currentCycleAdmission).timeZone)||str(object(d.cycleAdmission).timeZone)||cycle.timeZone;
        let dueAt:string|null=null;const dueDate=str(d.scheduledEnd);if(!windowFree&&/^\d{4}-\d{2}-\d{2}$/.test(dueDate)){try{const day=new Date(dueDate+'T00:00:00Z');day.setUTCDate(day.getUTCDate()+1);dueAt=zonedInstant(day.toISOString().slice(0,10),'00:00',zone);}catch{/* Invalid historical dates stay unclassified. */}}
        return {
            wo: { code: wo.id, ...wo.data,...expectedDates(wo.data),expectedDatesLocked:expectedDatesLocked(wo.data),workflowStatusCode:shortWorkOrderStatus(str(wo.data.workflowCode)),...responsibilityFor(routing,wo.data,'wo'),approvalPreview, assessmentReviewCurrent: !!reviewRole && assessmentReviewCurrent(wo.data,reviewRole),assessmentReady:maintenanceAssessmentReady(wo.data,reviewRole),assessmentApprovalRequired:maintenanceAssessmentApprovalRequired(wo.data),orderApprovalStage:approvalStage,orderApprovalLabel:approvalStage?STAGE_LABELS[approvalStage]:'',orderStageApprovalPending:!!approvalStage&&stageApprovalPending(wo.data,approvalStage),orderStageApprovalReached:!!approvalStage&&stageReached(wo.data,approvalStage),trainingReview:trainingClosureRows(wo.data),technicalClosureApprovalRequired:technicalClosureApprovalRequired(wo.data)||trainingClosureRows(wo.data).length>0 },
            assemblyOptions:wo.data.executionMode==='confirmed_request'?await (async()=>{const nodes=(await listDocs(root(ctx)+'/structure')).filter(n=>n.data.status!=='inactive'),by=new Map(nodes.map(n=>[n.id,str(n.data.parentId)]));return nodes.filter(n=>{if(n.data.level!=='assembly')return false;let p=by.get(n.id);for(let i=0;i<14&&p;i++,p=by.get(p))if(p===wo.data.unitId)return true;return false;}).map(n=>({id:n.id,code:str(n.data.code),name:str(n.data.name)}));})():[],
            earlyClosure:earlyCheck?{blocked:earlyCheck.blocked,procurement:earlyCheck.procurement.map(p=>p.id),hard:earlyCheck.hard.map(p=>p.id),uncommitted:earlyCheck.uncommitted.map(p=>p.id),procurementRequested:!!object(wo.data.procurementClosureRequest).at&&!object(wo.data.procurementClosureRequest).resolvedAt,started:earlyExecutionStarted(wo),requested:!!object(wo.data.earlyClosureRequest).at}:null,
            closureRcaDocuments:object(wo.data.closureFeedback).rcaRequired===true&&!object(wo.data.closureRca).at?(await listDocs(root(ctx)+'/drkms_documents')).filter(doc=>publishedClosureRca(doc.data,wo.id)).map(doc=>({id:doc.id,title:str(doc.data.title)||doc.id})):[],
            currentUserName:name(ctx),
            closureBreakdown:isBreakdown(wo.data),
            riskDisplay:display,skillFit,skillHolders,
            executionStarted:incidentReportingOpen(wo),corrective:isCorrective(wo),windowReady:!windowFree&&confirmedForWindow(wo),
            maintenanceCycle:cycle,
            windowClosureManaged:await windowManagedClosure(ctx,wo),
            startDateMoves:startDateMoves(wo.data),
            subOrders:(await listDocs(root(ctx)+'/work_orders')).filter(x=>x.data.parentWoCode===wo.id).map(x=>({code:x.id,title:str(x.data.title),status:str(x.data.status),origin:str(x.data.origin)||'break_in',sourceTaskId:str(x.data.sourceTaskId)||str(x.data.originTaskId),workflowLabel:str(x.data.workflowLabel)})),
            maintenancePath:wo.data.source==='preventive_maintenance'?null:await workOrderPath(ctx,wo),
            postingPlanView:wo.data.source==='preventive_maintenance'||['closed','cancelled'].includes(str(wo.data.status))?null:await postingPlanView(ctx,wo).catch(()=>null),
            pmTimingWindows:wo.data.source==='preventive_maintenance'?Object.fromEntries(await Promise.all(rows(wo.data.pmOccurrences).map(async o=>{const tid=str(o.taskId)||str(o.id);try{const w=await pmTimingWindow(ctx,wo,o);return [tid,{start:new Date(w.start).toISOString(),end:new Date(w.end).toISOString(),label:w.label}];}catch{return [tid,null];}}))):{},
            pmFindings:wo.data.source==='preventive_maintenance'?(await listDocs(root(ctx)+'/work_requests')).filter(x=>object(x.data.origin).woCode===wo.id).map(x=>({code:x.id,title:str(x.data.title),status:str(x.data.status),taskId:str(object(x.data.origin).taskId),woCode:str(x.data.woCode)})):[],
            executedBreakIn:executedBreakIn?await (async()=>{
                const issue=await breakInIssueState(ctx,wo),e=Object.values(object(wo.data.taskExecution)).map(object)[0]||{};
                let costStatus=breakInCostView(wo.data);
                if(costStatus.status==='pending'&&costStatus.requestId){const req=await getDoc(root(ctx)+'/fin_requests/'+identifier(costStatus.requestId));if(['rejected','withdrawn'].includes(str(req?.data.status)))costStatus={...costStatus,status:str(req?.data.status)};}
                let canSubmitCost=false;try{await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');canSubmitCost=!['approved','pending','not_required'].includes(costStatus.status)&&!['closed','cancelled'].includes(str(wo.data.status));}catch{/* planners only */}
                return {issue,cost:costStatus,canConfirmUsage:e.status==='awaiting_issue'&&issue.complete&&(texts(e.performers).includes(ctx.uid)||bypass(ctx,'mnt.task.execution_team')),canSubmitCost,booking:object(wo.data.breakInBooking)};
            })():null,
            serviceReportUrls:Object.fromEntries(await Promise.all(Object.values(object(wo.data.serviceReports)).flatMap(v=>Object.values(object(v))).map(object).filter(v=>str(v.path)).map(async v=>[str(v.path),await signedUrl(str(v.path)).catch(()=> '')]))),
            statusReview:summarizeWorkOrderReview(d,nowIso(),dueAt),
            readiness: readinessData,
            pmPlanningBlocker,pmPendingScheduleIds,
            ...await (async()=>{
                if(windowFree)return {checklist:null,readinessModel:null};
                const check=await planChecklist(ctx, wo, readinessData);
                const approved=maintenanceAssessmentReady(wo.data,configuredMaintenanceRole({...ctx,testMode:false},'MNT.ASSESS.REVIEW',recordPath(wo),(await getDoc(root(ctx)+'/maintenance_workflow_settings/default'))?.data.approverRoles));
                return {checklist:check,startChecks:await startOptions(ctx,wo,planIssue(wo,check,approved)||pmPlanningBlocker,display.labels),readinessModel:['planning','plan_ready','released','scheduled'].includes(str(wo.data.status))?readinessModel({wo:wo.data,items:approved?readinessData.items:[],checklist:approved?check.items:[],costStatus:check.cost.status,assessmentApproved:approved,now:nowIso()}):null,manualLibrary:MANUAL_LIBRARY};
            })(),
            currency: str(ctx.org.data.currencyCode),
            permissions,
            assessmentBlockReason,
            testModeOverride: ctx.role==='org_super_admin' && ctx.testMode===true,
            currentUserId: ctx.uid,
            workGroup: pool.group,
            people: pool.people.map(p=>({...p,positions:rolePeople.find(a=>a.id===p.id)?.positions||[]})),
            issues: (await listDocs(`${root(ctx)}/goods_issues`))
                .filter((i) => i.data.workOrderId === wo.id)
                .map((i) => ({ id: i.id, ...i.data })),
            incidents: (await listDocs(`${root(ctx)}/safety_incidents`))
                .filter((i) => i.data.woCode === wo.id)
                .map((i) => ({ id: i.id, ...i.data })),
        };
    }
    // Read-only PM previews must not compete with each other for the organization mutation lock.
    // Every write still reloads current records and uses the existing lock and commit preconditions.
    const runOperation = async () => {
        ctx.workGroupPolicy=await loadWorkGroupPolicy(ctx.orgId,ctx.me);
        if(action==='window_gantt_settings')return windowGanttSettings(ctx,planningDeps());
        if(action==='window_reschedule')return windowReschedule(ctx,planningDeps());
        if(action==='pm_paper_reconcile'){
            const wo=await order(ctx,b.code),d=wo.data,paper=object(d.pmPaper);
            await authority(ctx,wo,'MNT.WO.safety','MNT.SAFETY.SIGNOFF');
            await pmRole(ctx,'reconcile',recordPath(wo));
            if(d.source!=='preventive_maintenance'||['closed','cancelled'].includes(str(d.status))||object(d.earlyClosureRequest).at||object(d.safetySignoff).at||paper.channel!=='paper'||!str(paper.returnedAt))throw new HttpError(409,'Return the open paper work order before independent reconciliation.');
            const revision=str(b.revision);
            if(revision!==str(paper.revision)||b.signedDocumentVerified!==true||b.safetyEvidenceVerified!==true||b.noResourcesConfirmed!==true)throw new HttpError(400,'Confirm the current signed document, safety evidence and absence of resource use.');
            const orderPath=root(ctx)+'/work_orders/'+wo.id,collection=orderPath+'/pm_paper_events';
            const entry=await getDoc(collection+'/returned-'+revision);
            if(!entry)throw new HttpError(409,'Returned record not found.');
            const prior=await getDoc(collection+'/reconciled-'+revision);
            if(prior)return {ok:true,reused:true};
            if(entry.data.by===ctx.uid||paper.issuedBy===ctx.uid)throw new HttpError(403,'An independent authorized reviewer must reconcile paper feedback.');
            const paperScope=pmPaperPlanningScope(d,pmStoredZone(d)),submitted=rows(entry.data.checks),occurrences=rows(paperScope.pmOccurrences),tasks=tasksOf(wo),executions=object(d.taskExecution);
            if(submitted.length!==occurrences.length||Object.values(executions).some(x=>!!object(x).startedAt||!!object(x).status))throw new HttpError(409,'Paper scope or execution changed. Resolve the conflict before reconciliation.');
            const [issues,links,reservations,times]=await Promise.all([listDocs(root(ctx)+'/goods_issues'),listDocs(root(ctx)+'/mnt_supply_links'),listDocs(root(ctx)+'/inventory_reservations'),listDocs(root(ctx)+'/maintenance_time_bookings')]);
            if(issues.some(x=>x.data.workOrderId===wo.id)||links.some(x=>x.data.woCode===wo.id&&x.data.status==='active')||reservations.some(x=>x.data.workOrderId===wo.id&&(Number(x.data.qty)>0||Number(x.data.issued)>0))||times.some(x=>x.data.woCode===wo.id))throw new HttpError(409,'Resource or time transactions require controlled reconciliation, not paper-only completion.');
            const next:Obj={...executions},at=nowIso(),windows=new Map<string,Doc>();
            for(const o of occurrences){
                const task=tasks.find(t=>t.id===o.taskId),v=submitted.find(x=>x.id===o.id);
                if(!task||!v)throw new HttpError(409,'Returned check does not match the called occurrence.');
                const tid=str(task.id),s=object(task.registrySafety);
                if(task.pmActivityMode!=='check'||(!task.pmMasterSafetyReference&&texts(s.classCodes)[0]!=='AC01')||task.lotoRequired===true||texts(task.permitCodes).length||rows(task.spares).length||rows(task.services).length||rows(task.toolRequirements).length||str(object(task.externalResource).type))throw new HttpError(409,'This check is not eligible for paper-only reconciliation.');
                await pmRegistrySafety(ctx,wo,task);
                const w=await requireApprovedWindow(ctx,wo,tid);windows.set(w.id,w);
                const allocated=texts(object(object(object(d.taskPlanning)[tid]).allocation).personnel),artisan=str(v.artisan);
                if(!allocated.includes(artisan))throw new HttpError(409,'Returned check must identify an allocated employee by employee ID.');
                if(v.outcome==='not_executed'){
                    next[tid]={taskId:tid,status:'not_executed',windowId:w.id,feedback:{actualHours:0,actualMinutes:0,workPerformed:'No work performed',followUp:str(v.comments)},outcomeReason:str(v.comments),outcomeAt:at,outcomeBy:ctx.uid,reconciled:true,reconciliationMode:'no_resources_or_work',consumption:[],paperRevision:revision};
                }else{
                    const a=Date.parse(str(v.actualStart)),z=Date.parse(str(v.actualEnd));
                    if(a<Date.parse(str(w.data.start))||z>Date.parse(str(w.data.end)))throw new HttpError(409,'Actual paper execution falls outside its authorized window; investigate before recording completion.');
                    try{verifyMachineState(str(o.requiredMachineState),str(v.actualMachineState),object(object(d.pmTaskExceptions)[tid]).status==='open');}catch(e){throw new HttpError(409,e instanceof Error?e.message:'Machine state not verified');}
                    if(v.safetyConfirmed!==true)throw new HttpError(409,'Signed safety confirmation is required for each performed check.');

                    const minutes=Number(v.minutes),feedback={workPerformed:str(v.reading),followUp:str(v.comments),actualHours:minutes/60,actualMinutes:minutes,pmOutcome:str(v.outcome),paperEvidenceReference:str(entry.data.signedReference)};
                    taskCompletion(task,feedback);
                    next[tid]={taskId:tid,status:str(v.outcome),windowId:w.id,startedAt:str(v.actualStart),startedBy:artisan,performers:[artisan],physicalFinishedAt:str(v.actualEnd),completedAt:str(v.actualEnd),completedBy:artisan,feedback,pmTiming:{actualStartAt:str(v.actualStart),actualEndAt:str(v.actualEnd),actualMinutes:minutes,mode:'paper',recordedAt:at,recordedBy:ctx.uid},reconciled:true,reconciliationMode:'paper_no_resources',reconciledAt:at,reconciledBy:ctx.uid,consumption:[],paperRevision:revision,pmStateChecks:[{requiredState:str(o.requiredMachineState),actualState:str(v.actualMachineState),at:str(v.actualStart),by:artisan,source:'signed_paper',verifiedBy:ctx.uid}]};
                }
            }
            const register=await listDocs(collection),proof={type:'reconciled',revision,sequence:register.length+1,by:ctx.uid,byName:name(ctx),at,signedReference:str(entry.data.signedReference),sourceReturnId:entry.id};
            const allFinished=tasks.every(t=>terminalTask(d.source,object(next[str(t.id)]).status));
            const patch={taskExecution:next,...(allFinished?{status:'completed',completedAt:at,completedBy:ctx.uid}:{}),pmPaper:{...paper,lastEvent:'reconciled',lastEventAt:at,returnVerification:'reconciled',reconciledAt:at,reconciledBy:ctx.uid},updatedAt:at,history:history(ctx,d,'pm.paper.reconciled',revision)};
            const writes:Write[]=[{path:collection+'/reconciled-'+revision,fields:proof,exists:false},{path:orderPath,fields:patch,mask:Object.keys(patch),updateTime:wo.updateTime}];
            for(const w of windows.values()){
                let complete=true;for(const selected of rows(w.data.tasks)){
                    const related=selected.woCode===wo.id?{...wo,data:{...d,taskExecution:next}}:await internalOrder(ctx,selected.woCode);
                    if(!terminalTask(related.data.source,object(object(related.data.taskExecution)[str(selected.taskId)]).status))complete=false;
                }
                if(complete)writes.push({path:root(ctx)+'/maintenance_windows/'+w.id,fields:{status:'completed',executionCompletedAt:at},mask:['status','executionCompletedAt'],updateTime:w.updateTime});
            }
            await commit(writes);await event(ctx,'pm.paper.reconciled',wo.id,revision);await syncOrderAfter(ctx,wo.id,'pm.paper.reconciled');
            return {ok:true};
        }
        if(['pm_paper_issue','pm_paper_return'].includes(action)){
            const wo=await order(ctx,b.code),d=wo.data,paper=object(d.pmPaper);
            await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
            if(d.source!=='preventive_maintenance'||object(d.pmPlanningScope).source!=='published_catalogue'||['closed','cancelled'].includes(str(d.status))||object(d.earlyClosureRequest).at||object(d.safetySignoff).at)throw new HttpError(409,'Choose an open catalogue PM order not pending closure.');
            const orderPath=root(ctx)+'/work_orders/'+wo.id,collection=orderPath+'/pm_paper_events',revision=str(b.revision),at=nowIso();
            if(!/^[a-f0-9]{32}$/.test(revision)||revision!==str(paper.revision))throw new HttpError(409,'Select the current controlled paper revision.');
            const register=(await listDocs(collection)).map(x=>x.data).sort((a,b)=>Number(a.sequence)-Number(b.sequence));
            const sequence=register.length+1;if(sequence>500)throw new HttpError(409,'Paper register capacity reached.');
            const issued=register.find(x=>x.revision===revision&&x.type==='issued');
            const type=action==='pm_paper_issue'?'issued':'returned',eventId=type+'-'+revision;
            const existing=await getDoc(collection+'/'+eventId);
            if(existing)return {ok:true,reused:true,revision,events:register};
            const recipient=str(b.recipient).trim(),entry:PaperEvent={type,revision,by:ctx.uid,at,...(type==='issued'?{recipient}:{})};
            let checks:ReturnType<typeof normalizePaperReturn>|null=null;const paperScope=pmPaperPlanningScope(d,pmStoredZone(d)),paperTaskIds=new Set(rows(paperScope.assessmentTasks).map(t=>str(t.id)));
            if(type==='issued'){
                const blocker=await paperStartIssue(ctx,wo,paperTaskIds);
                if(blocker)throw new HttpError(409,blocker);
                if(paper.channel==='paper'||Object.values(object(d.taskExecution)).some(x=>!!object(x).startedAt||!!object(x).status)||!['scheduled','released'].includes(str(d.status)))throw new HttpError(409,'Paper issue requires scheduled, unstarted work.');
                if(!recipient||recipient.length>120||b.custodyConfirmed!==true)throw new HttpError(400,'Confirm physical handover and name the recipient.');
                const [issues,links,reservations,times]=await Promise.all([listDocs(root(ctx)+'/goods_issues'),listDocs(root(ctx)+'/mnt_supply_links'),listDocs(root(ctx)+'/inventory_reservations'),listDocs(root(ctx)+'/maintenance_time_bookings')]);
                if(issues.some(x=>x.data.workOrderId===wo.id)||links.some(x=>x.data.woCode===wo.id&&x.data.status==='active')||reservations.some(x=>x.data.workOrderId===wo.id&&(Number(x.data.qty)>0||Number(x.data.issued)>0))||times.some(x=>x.data.woCode===wo.id))throw new HttpError(409,'Existing resource or time transactions require mobile execution.');
                for(const task of tasksOf(wo).filter(t=>paperTaskIds.has(str(t.id)))){
                    await pmRegistrySafety(ctx,wo,task);
                    // Paper release must not silently bypass exceptional-work authorization.
                    const snapshot=object(task.registrySafety);
                    if(task.pmActivityMode!=='check'||(!task.pmMasterSafetyReference&&texts(snapshot.classCodes)[0]!=='AC01')||object(snapshot.classificationVerdict).exception===true||task.lotoRequired===true||texts(task.permitCodes).length||rows(task.spares).length||rows(task.services).length||rows(task.toolRequirements).length||str(object(task.externalResource).type))throw new HttpError(409,'Paper execution is currently limited to routine checks without special permits, isolation or resource commitments. Use the existing controlled execution workflow for other tasks.');
                    const allocation=object(object(object(d.taskPlanning)[str(task.id)]).allocation);
                    if(!texts(allocation.personnel).length)throw new HttpError(409,'Allocate personnel for every check before paper issuance.');
                }
                await requireStageApproval(ctx,wo,'before_assessment');await requireStageApproval(ctx,wo,'after_readiness');await requireStageApproval(ctx,wo,'before_execution');
                const timeZone=str(object(d.cycleAdmission).timeZone)||(await getMaintenanceCycle(ctx)).timeZone;
                if(hash(pmPrintSnapshot(paperScope,'pending',timeZone)).slice(0,32)!==revision)throw new HttpError(409,'Safety or work scope changed. Regenerate and print the current revision.');
            }else{
                if(paper.channel!=='paper'||!issued||b.custodyConfirmed!==true||str(b.signedReference).trim().length<5||str(b.signedReference).length>200)throw new HttpError(409,'Confirm receipt of the issued signed paper checklist and its filing reference.');
                try{checks=normalizePaperReturn(rows(paperScope.pmOccurrences).map(o=>str(o.id)),b.checks,str(issued.at),at);}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid returned checks');}
            }
            try{validatePaperEvent(register as unknown as PaperEvent[],entry,null,false);}catch(e){throw new HttpError(409,e instanceof Error?e.message:'Invalid paper custody event');}
            const data:Obj={...entry,sequence,byName:name(ctx),...(checks?{checks:checks as unknown as Obj[],verification:'pending_reconciliation',signedReference:str(b.signedReference).trim()}:{})};
            const state:Obj={...paper,channel:'paper',lastEvent:type,lastEventAt:at,...(type==='issued'?{issuedAt:at,issuedTo:recipient,issuedBy:ctx.uid,issuedCheckIds:rows(paperScope.pmOccurrences).map(o=>str(o.id))}:{returnedAt:at,returnVerification:'pending_reconciliation'})};
            await commit([{path:collection+'/'+eventId,fields:data,exists:false},{path:orderPath,fields:{pmPaper:state,updatedAt:at},mask:['pmPaper','updatedAt'],updateTime:wo.updateTime}]);
            await event(ctx,'pm.paper.'+type,wo.id,revision);
            return {ok:true,revision,events:[...register,data]};
        }
        if(['pm_paper_register','pm_paper_generate','pm_paper_printed'].includes(action)){
            const wo=await order(ctx,b.code),d=wo.data;
            if(action==='pm_paper_register'){try{await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');}catch{await authority(ctx,wo,'MNT.WO.safety','MNT.SAFETY.SIGNOFF');}}else await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
            if(d.source!=='preventive_maintenance'||object(d.pmPlanningScope).source!=='published_catalogue')throw new HttpError(409,'Choose a catalogue-generated PM order.');
            const requestedWindow=str(b.windowId);if(!requestedWindow)throw new HttpError(400,'Open the relevant Maintenance Window to access the PM checklist.');
            const paperWindow=await getDoc(root(ctx)+'/maintenance_windows/'+identifier(requestedWindow));
            if(!paperWindow||!canAt(ctx,'MNT.view',texts(paperWindow.data.path),await scopeOf(ctx))||!rows(paperWindow.data.tasks).some(t=>t.woCode===wo.id))throw new HttpError(403,'This work order does not belong to the selected accessible Maintenance Window.');
            const orderPath=root(ctx)+'/work_orders/'+wo.id,collection=orderPath+'/pm_paper_events',revisionCollection=orderPath+'/pm_paper_documents';
            const register=(await listDocs(collection)).map(x=>x.data).sort((a,b)=>Number(a.sequence)-Number(b.sequence));
            const paperScope=pmPaperPlanningScope(d,pmStoredZone(d)),paperTaskIds=new Set(rows(paperScope.assessmentTasks).map(t=>str(t.id)));
            if(action==='pm_paper_register')return {startIssue:object(d.pmPaper).channel==='paper'?'':await paperStartIssue(ctx,wo,paperTaskIds),revision:str(object(d.pmPaper).revision),events:register,state:object(d.pmPaper),checks:rows(paperScope.pmOccurrences).map(o=>({id:str(o.id),dueDate:str(o.dueDate),localTime:str(o.localTime),taskName:str(tasksOf(wo).find(t=>t.id===o.taskId)?.title),personnel:texts(object(object(object(d.taskPlanning)[str(o.taskId)]).allocation).personnel)}))};
            if(['closed','cancelled'].includes(str(d.status))||object(d.earlyClosureRequest).at||object(d.safetySignoff).at)throw new HttpError(409,'Final or closing work orders cannot receive new print events.');
            if(object(d.pmPaper).channel==='paper'||Object.values(object(d.taskExecution)).some(x=>!!object(x).startedAt||!!object(x).status))throw new HttpError(409,'Use existing execution records; this work order has already entered execution.');
            for(const task of tasksOf(wo).filter(t=>paperTaskIds.has(str(t.id)))){const assigned=await requireApprovedWindow(ctx,wo,str(task.id));if(!canAt(ctx,'MNT.view',texts(assigned.data.path),await scopeOf(ctx)))throw new HttpError(403,'A linked Maintenance Window is outside your access scope.');await pmRegistrySafety(ctx,wo,task);}
            const timeZone=str(object(d.cycleAdmission).timeZone)||(await getMaintenanceCycle(ctx)).timeZone;
            let snapshot:ReturnType<typeof pmPrintSnapshot>;
            try{snapshot=pmPrintSnapshot(paperScope,'pending',timeZone);}catch(e){throw new HttpError(409,e instanceof Error?e.message:'Incomplete print scope');}
            const revision=hash(snapshot).slice(0,32);
            snapshot={...snapshot,revision};
            const docPath=revisionCollection+'/'+revision;
            const previous=await getDoc(docPath),at=nowIso(),sequence=register.length+1;
            if(sequence>500)throw new HttpError(409,'Paper register capacity reached. Contact the maintenance administrator.');
            const prior=register as unknown as PaperEvent[];
            const type=action==='pm_paper_generate'?'generated':'printed';
            const eventData:PaperEvent={type,revision,by:ctx.uid,at,...(type==='printed'?{copies:Number(b.copies),reason:str(b.reason).trim().slice(0,500)}:{})};
            if(type==='generated'&&previous)return {revision,pdf:str(previous.data.pdf),reused:true,events:register};
            if(type==='printed'&&(str(b.revision)!==revision||!previous))throw new HttpError(409,'The printable scope changed. Generate the current PDF first.');
            const mutationId=str(b.mutationId);
            if(type==='printed'&&!/^[a-zA-Z0-9_-]{12,100}$/.test(mutationId))throw new HttpError(400,'A print confirmation reference is required.');
            const eventId=type==='generated'?'generated-'+revision:'printed-'+hash([ctx.uid,mutationId]);
            const existing=await getDoc(collection+'/'+eventId);
            if(existing){
                if(existing.data.revision!==revision||Number(existing.data.copies)!==eventData.copies||str(existing.data.reason)!==str(eventData.reason))throw new HttpError(409,'Print confirmation reference already used for different details.');
                return {ok:true,revision,reused:true,events:register};
            }
            try{validatePaperEvent(prior,eventData,null,false);}catch(e){throw new HttpError(409,e instanceof Error?e.message:'Invalid print event');}
            let pdf='';
            const writes:Write[]=[];
            if(type==='generated'){
                try{pdf=Buffer.from(renderPmPrintPdf(snapshot)).toString('base64');}catch(e){throw new HttpError(409,e instanceof Error?e.message:'PDF generation failed');}
                if(pdf.length>750000)throw new HttpError(409,'Printable document too large; split this work order before generation.');
                writes.push({path:docPath,fields:{revision,pdf,createdAt:at,createdBy:ctx.uid,checksum:hash(pdf)},exists:false});
            }
            const entry={...eventData,sequence,byName:name(ctx)};
            await commit([...writes,{path:collection+'/'+eventId,fields:entry,exists:false},{path:orderPath,fields:{pmPaper:{...object(d.pmPaper),revision,lastEvent:type,lastEventAt:at,confirmedCopies:register.filter(x=>x.type==='printed'&&x.revision===revision).reduce((n,x)=>n+(Number(x.copies)||0),0)+(type==='printed'?Number(b.copies):0)},updatedAt:at},mask:['pmPaper','updatedAt'],updateTime:wo.updateTime}]);
            await event(ctx,'pm.paper.'+type,wo.id,revision);
            return {ok:true,revision,...(pdf?{pdf}:{}),events:[...register,entry]};
        }
        if (action === 'map_line') {
            const equipmentId = identifier(b.equipmentId),
                lineId = identifier(b.lineId),
                equipment = await getDoc(`${root(ctx)}/structure/${equipmentId}`),
                line = await getDoc(`${root(ctx)}/structure/${lineId}`);
            if (
                !equipment ||
                !line ||
                !['work_center', 'equipment'].includes(str(equipment.data.level)) ||
                !['work_center', 'equipment', 'cost_center'].includes(str(line.data.level))
            )
                throw new HttpError(400, 'Select existing equipment and a production-line node.');
            const a = await nodePath(ctx.orgId, equipmentId),
                z = await nodePath(ctx.orgId, lineId),
                scope = await scopeOf(ctx);
            const authorized = (path: string[]) =>
                ctx.role === 'org_super_admin' ||
                canAt(ctx, 'MNT.admin', path, scope) ||
                (hasPerm(ctx.directPermissions, 'ADM.structure') && (scope === 'all' || scope.has(path[path.length - 1])));
            if (!authorized(a) || !authorized(z))
                throw new HttpError(403, 'Maintenance administration or Organization design authority is required for both nodes.');
            const site = (await listDocs(`${root(ctx)}/structure`)).find((n) => n.data.level === 'site' && a.includes(n.id));
            if (!site || !z.includes(site.id)) throw new HttpError(400, 'Equipment and its production line must belong to the same site.');
            const live = (await listDocs(`${root(ctx)}/work_orders`)).some(
                (w) =>
                    w.data.unitId === equipmentId &&
                    !['closed', 'cancelled'].includes(str(w.data.status)) &&
                    Object.values(object(w.data.taskExecution)).some((e) => object(e).startedAt),
            );
            if (live) throw new HttpError(409, 'Complete active maintenance before changing this equipment production-line association.');
            const reason = requiredText(b.note, 'Production-line mapping reason', 10),
                path = `${root(ctx)}/maintenance_line_mappings/${equipmentId}`,
                prior = await getDoc(path);
            const mappingWrites: Write[] = [
                {
                    path,
                    fields: {
                        equipmentId,
                        lineId,
                        siteId: site.id,
                        version: (Number(prior?.data.version) || 0) + 1,
                        updatedAt: nowIso(),
                        updatedBy: ctx.uid,
                        reason,
                    },
                    ...(prior ? { updateTime: prior.updateTime } : { exists: false }),
                },
            ];
            const affectedOrders = new Set(
                (await listDocs(`${root(ctx)}/work_orders`)).filter((wo) => wo.data.unitId === equipmentId).map((wo) => wo.id),
            );
            for (const window of await listDocs(`${root(ctx)}/maintenance_windows`))
                if (
                    !['completed'].includes(str(window.data.status)) &&
                    texts(window.data.workOrderIds).some((id) => affectedOrders.has(id))
                )
                    mappingWrites.push({
                        path: `${root(ctx)}/maintenance_windows/${window.id}`,
                        fields: {
                            ...window.data,
                            status: 'draft',
                            engineering: null,
                            safety: null,
                            approvedReport: null,
                            revision: (Number(window.data.revision) || 0) + 1,
                            lineAssociationChanged: true,
                            history: history(ctx, window.data, 'Production line association changed; replan and reapprove', reason),
                        },
                        updateTime: window.updateTime,
                    });
            await commit(mappingWrites);
            await event(ctx, 'production_line.mapped', equipmentId, lineId + ' · ' + reason);
            return { ok: true };
        }
        if (
            [
                'save_window',
                'preview_window',
                'window_next_slot',
                'approve_engineering',
                'approve_safety',
                'authorize_window',
                'safety_prerequisite',
                'window_report',
                'window_close_safety',
                'reject_window',
            ].includes(action)
        )
            {const result=await windowAction(ctx,action);if(!['preview_window','window_next_slot','save_window'].includes(action)&&b.windowId){const w=await getDoc(root(ctx)+'/maintenance_windows/'+str(b.windowId));for(const id of texts(w?.data.workOrderIds))await syncOrderAfter(ctx,id,'window.'+action);}return result;}
        if(['pm_direct_plan','pm_planning_risk_setup','pm_planning_risk','pm_reference_safety_setup','pm_reference_safety_confirm'].includes(action)){
            const wo=await order(ctx,b.code),d=wo.data;
            await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
            const referenceAction=action==='pm_reference_safety_setup'||action==='pm_reference_safety_confirm';
            if(d.source!=='preventive_maintenance'||!['planning','plan_ready'].includes(str(d.status))||str(d.windowId)||object(d.earlyClosureRequest).at||object(d.safetySignoff).at||object(d.closureFeedback).at)throw new HttpError(409,'This PM work order is no longer open for planning.');
            if(referenceAction){
                const tid=str(b.taskId),executions=object(d.taskExecution),current=object(executions[tid]);
                if(current.startedAt||current.status||str(object(d.taskWindows)[tid]))throw new HttpError(409,'This occurrence is already scheduled, started or closed.');
                // A missed sibling is terminal evidence, not an indication that this occurrence has started.
                if(Object.entries(executions).some(([id,value])=>{const e=object(value);return id!==tid&&(e.startedAt||e.status)&&!missedSiblingAllowsPlanning(e);})||Object.keys(object(d.taskWindows)).length)throw new HttpError(409,'Other work on this order has already been scheduled or executed. Review its planning state before changing safety.');
            }else if(Object.keys(object(d.taskWindows)).length||Object.values(object(d.taskExecution)).some(x=>object(x).startedAt||object(x).status))throw new HttpError(409,'Only open unstarted PM work in planning can be changed.');
            if(action==='pm_direct_plan'){
                const draft=object(d.assessmentDraft),tasks=rows(draft.tasks),occ=rows(d.pmOccurrences);
                if(!tasks.length||rows(d.assessmentTasks).length||d.assessmentTasksAt||d.assessedAt||d.technicalEvaluation||Object.keys(object(d.taskPlanning)).length||draft.updatedAt!==d.createdAt||draft.updatedBy!==d.createdBy)throw new HttpError(409,'This is not an untouched generated draft. Preserve the existing assessment work.');
                if(!occ.length||tasks.some(t=>!occ.some(o=>o.taskId===t.id&&o.taskCode===object(t.catalogueReference).taskCode&&o.releaseId===object(t.catalogueReference).releaseId))||occ.some(o=>!tasks.some(t=>t.id===o.taskId)))throw new HttpError(409,'Catalogue occurrence lineage no longer matches the draft.');
                const at=nowIso();
                await saveWo(ctx,wo,{assessmentDraft:null,assessmentTasks:tasks,assessmentTasksVersion:1,assessmentTasksAt:at,assessmentTasksBy:ctx.uid,pmPlanningScope:{source:'published_catalogue',version:1,at,by:ctx.uid},tasks:tasks.map(t=>({id:t.id,description:t.description,disciplineCode:t.disciplineCode,resourceTypeCode:t.resourceTypeCode,persons:t.persons,hours:t.hours,rate:t.rate}))},'pm.catalogue_direct_planning','Untouched generated PM scope moved to planning; risk review and readiness still required.');return {ok:true};
            }
            if(object(d.pmPlanningScope).source!=='published_catalogue')throw new HttpError(409,'Use the existing risk assessment for previously assessed work.');
            const task=tasksOf(wo).find(t=>t.id===str(b.taskId));if(!task)throw new HttpError(404,'Task not found.');
            if(action==='pm_reference_safety_setup'||action==='pm_reference_safety_confirm'){
                const reference=await pmReferenceSafety(ctx,wo,task,str(b.programReference));
                if(action==='pm_reference_safety_setup')return {outcome:reference.outcome,decision:reference.verdict,requiredState:reference.requiredState,reason:reference.reason,ready:!!reference.snapshot||reference.masterOnly,version:Number(d.assessmentTasksVersion),programChoices:reference.programChoices,selectedProgram:reference.snapshot?.taskId||'',referenceHash:hash({snapshot:reference.snapshot,verdict:reference.verdict,state:reference.requiredState,ref:task.catalogueReference})};
                if(Number(b.version)!==Number(d.assessmentTasksVersion)||b.safetyConfirmed!==true||(b.referenceHash!==undefined&&b.referenceHash!==hash({snapshot:reference.snapshot,verdict:reference.verdict,state:reference.requiredState,ref:task.catalogueReference})))throw new HttpError(409,'Reload and confirm the current safety reference.');
                if(object(d.costApproval).status==='pending')throw new HttpError(409,'Resolve pending cost approval before revising safety controls.');
                if(reference.masterOnly){const at=nowIso(),version=Number(d.assessmentTasksVersion)+1;await saveWo(ctx,wo,{assessmentTasks:tasksOf(wo).map(t=>t.id===task.id?{...t,pmMasterSafetyReference:hash({verdict:reference.verdict,state:reference.requiredState,ref:t.catalogueReference}),pmReferenceSafetyOutcome:reference.outcome,pmSafetyReviewedAt:at,pmSafetyReviewedBy:ctx.uid,lotoRequired:false,liveEquipment:reference.requiredState==='run',isolation:'Verify unchanged routine scope, no credible exposure, and normal safe working conditions before starting.'}:t),assessmentTasksVersion:version,assessmentTasksAt:at,riskReview:null,readiness:null,...(object(d.costApproval).status==='approved'?{costApproval:{...object(d.costApproval),status:'superseded'}}:{})},'pm.master_safety_confirmed',reference.outcome);return {ok:true};}
                if(!reference.snapshot)throw new HttpError(409,reference.reason);
                const snapshot=reference.snapshot,at=nowIso(),version=Number(d.assessmentTasksVersion)+1;
                const retained=rows(task.risk).filter(r=>r.registryInherited!==true);
                const matrix=((await getDoc(root(ctx)+'/saf/risk_matrix'))?.data.configuration||defaultMaintenanceRiskMatrix) as unknown as RiskMatrix;
                const hazards=[...snapshot.inheritedRisks.map(r=>({...r,registryInherited:true})),...retained].map(r=>{const before=scoreMaintenanceRisk(matrix,object(r.beforeRatings) as Record<string,number>),after=scoreMaintenanceRisk(matrix,object(r.afterRatings) as Record<string,number>);if(after.tolerability==='Intolerable')throw new HttpError(409,'Residual risk is intolerable. Resolve in Safety before planning.');return {...r,before:before.score+' · '+before.band,after:after.score+' · '+after.band,beforeScore:before,afterScore:after};});
                await saveWo(ctx,wo,{assessmentTasks:tasksOf(wo).map(t=>t.id===task.id?{...t,risk:hazards,registryTaskId:snapshot.taskId,registryVersion:snapshot.version,pmMasterSafetyReference:'',pmEquipmentProgramReference:snapshot.taskId?'':hash({snapshot,verdict:reference.verdict,state:reference.requiredState,ref:t.catalogueReference}),registrySafety:snapshot as unknown as Obj,permitCodes:snapshot.permitCodes,lotoRequired:snapshot.classCodes[0]==='AC03'||snapshot.isolationCodes.length>0,liveEquipment:reference.requiredState==='run',energySourceCodes:snapshot.isolationCodes,isolation:reference.outcome+' — follow current equipment Safety reference and verify before execution.',pmSafetyReviewedAt:at,pmSafetyReviewedBy:ctx.uid,pmReferenceSafetyOutcome:reference.outcome}:t),assessmentTasksVersion:version,assessmentTasksAt:at,riskReview:null,readiness:null,...(object(d.costApproval).status==='approved'?{costApproval:{...object(d.costApproval),status:'superseded'}}:{})},'pm.reference_safety_confirmed',reference.outcome);return {ok:true};
            }
            const matrix=((await getDoc(root(ctx)+'/saf/risk_matrix'))?.data.configuration||defaultMaintenanceRiskMatrix) as unknown as RiskMatrix,catalogue=await safetyCatalogue(ctx),energy=await getDoc(root(ctx)+'/equipment_stored_energy/'+str(d.unitId)),requiredState=str(rows(d.pmOccurrences).find(o=>o.taskId===task.id)?.requiredMachineState);
            const pmMode=str(task.pmActivityMode),catalogueSafetyClass=str(task.pmCatalogueSafetyClass),mandatoryFullLoto=pmMode==='execute'&&requiredState==='non_run'||catalogueSafetyClass==='AC03';
            const recommendedSafety=mandatoryFullLoto?'full_loto':catalogueSafetyClass==='AC02'?'short_intervention':catalogueSafetyClass==='AC01'?'no_additional_intervention':'review_required';
            const registryChoices=await pmRegistryChoices(ctx,wo,task);
            if(action==='pm_planning_risk_setup')return {registryChoices,registryTaskId:str(task.registryTaskId),inheritedRisks:rows(task.risk).filter(r=>r.registryInherited===true),pmActivityMode:pmMode||'unclassified',catalogueSafetyClass,recommendedSafety,mandatoryFullLoto,matrix,energySources:rows(catalogue.hazardousEnergy),storedEnergy:rows(energy?.data.items).map(x=>({energyCode:str(x.energyCode),notes:str(x.notes)})),energyInitialized:energy?.data.initialized===true,requiredState,risks:rows(task.risk).filter(r=>r.registryInherited!==true),lotoRequired:task.lotoRequired===true||mandatoryFullLoto,energySourceCodes:texts(task.energySourceCodes),isolation:str(task.isolation),version:Number(d.assessmentTasksVersion)};
            if(Number(b.version)!==Number(d.assessmentTasksVersion))throw new HttpError(409,'Risk scope changed. Reload before saving.');
            if(object(d.costApproval).status==='pending')throw new HttpError(409,'Resolve pending cost approval before revising task safety requirements.');
            if(b.safetyConfirmed!==true)throw new HttpError(400,'Confirm the equipment Safety definition and any additional task hazards.');
            if(!['check','execute'].includes(pmMode))throw new HttpError(409,'PM task classification is unverified. Reconcile the legacy schedule and work scope before release.');
            const chosen=registryChoices.find(r=>r.id===str(b.registryTaskId)&&r.version===Number(b.registryVersion));
            if(!chosen||!chosen.complete)throw new HttpError(409,'Select a completed equipment-specific Safety task matching the exact catalogue revision.');
            const snapshot=await equipmentTaskSafetySnapshot(ctx,str(d.unitId),{...task,registryTaskId:chosen.id,registryVersion:chosen.version});
            const primary=snapshot.classCodes[0],full=primary==='AC03',short=primary==='AC02',energyCodes=snapshot.isolationCodes;
            if(mandatoryFullLoto&&!full)throw new HttpError(409,'Full LOTO is mandatory. Reconcile the equipment Safety classification before planning.');
            if(requiredState==='run'&&(full||energyCodes.length||short))throw new HttpError(409,'Equipment Safety requires a stopped or isolated state. Reconcile the PM machine state and window; do not downgrade the safety decision.');
            if(short&&!snapshot.controlPrograms.shortIntervention.length)throw new HttpError(409,'Adopt the current approved Short Intervention safeguards.');
            if(!['run','non_run'].includes(requiredState))throw new HttpError(409,'Verify the required machine state.');
            if(['AC05','AC22'].includes(primary)&&requiredState!=='run')throw new HttpError(409,'The equipment Safety decision requires live or controlled-motion work. Reconcile the required PM machine state.');
            const raw=rows(b.risks).filter(r=>str(r.hazard)||str(r.impact)||str(r.controls));if(raw.length>30)throw new HttpError(400,'Enter up to 30 additional task hazards.');
            const inherited=snapshot.inheritedRisks;
            if(raw.some(r=>inherited.some(v=>v.hazard.toLowerCase()===str(r.hazard).trim().toLowerCase())))throw new HttpError(400,'Do not duplicate inherited equipment or class hazards. Update the Safety register instead.');
            const riskRows:Obj[]=[...inherited.map(r=>({...r,registryInherited:true} as unknown as Obj)),...raw.map(r=>({...r,registryInherited:false}))];
            const hazards=riskRows.map(r=>{const hazard=requiredText(r.hazard,'Hazard',3,500),impact=requiredText(r.impact,'Impact',3,500),controls=requiredText(r.controls,'Controls',3,1000),before=scoreMaintenanceRisk(matrix,object(r.beforeRatings) as Record<string,number>),after=scoreMaintenanceRisk(matrix,object(r.afterRatings) as Record<string,number>);if(after.tolerability==='Intolerable')throw new HttpError(409,'Residual risk is intolerable. Improve controls before planning.');return {hazard,impact,controls,permit:str(r.permit).slice(0,200),before:before.score+' · '+before.band,after:after.score+' · '+after.band,beforeRatings:before.ratings,afterRatings:after.ratings,beforeScore:before,afterScore:after,registryInherited:r.registryInherited===true};});
            const isolation=requiredText(b.isolation,'Isolation / safe working method',10,1000),at=nowIso(),version=Number(d.assessmentTasksVersion)+1;
            await saveWo(ctx,wo,{assessmentTasks:tasksOf(wo).map(t=>t.id===task.id?{...t,risk:hazards,registryTaskId:snapshot.taskId,registryVersion:snapshot.version,registrySafety:snapshot as unknown as Obj,permitCodes:snapshot.permitCodes,lotoRequired:full||energyCodes.length>0,liveEquipment:requiredState==='run',energySourceCodes:energyCodes,isolation,pmSafetyReviewedAt:at,pmSafetyReviewedBy:ctx.uid}:t),assessmentTasksVersion:version,assessmentTasksAt:at,riskReview:null,readiness:null,...(object(d.costApproval).status==='approved'?{costApproval:{...object(d.costApproval),status:'superseded'}}:{})},'pm.planning_risk_saved',str(task.title)||str(task.id));return {ok:true};
        }

        if(action==='pm_common_plan_read'||action==='pm_common_plan_save'||action==='pm_named_assignments_save'){
            const scheduleId=identifier(b.scheduleId),week=str(b.week);
            if(!/^\d{4}-\d{2}-\d{2}$/.test(week))throw new HttpError(400,'Select a maintenance week.');
            const batches=(await runQuery({from:[{collectionId:'maintenance_pm_batches'}],where:fieldEq('scheduleId',scheduleId)},root(ctx))).filter(x=>x.data.weekStart===week&&x.data.status==='called');
            if(!batches.length)throw new HttpError(404,'No called occurrences for this schedule and week.');
            const first=batches[0].data,minutes=Number(first.durationMinutes);
            if(!Number.isFinite(minutes)||minutes<=0||batches.some(x=>Number(x.data.durationMinutes)!==minutes||x.data.releaseId!==first.releaseId||x.data.taskVersion!==first.taskVersion||x.data.taskCode!==first.taskCode))throw new HttpError(409,'Called activity revisions or durations differ. Reconcile the schedule before common planning.');
            const ids=[...new Set(batches.flatMap(x=>texts(x.data.workOrderIds)))],targets:{wo:Doc;tasks:Obj[]}[]=[];
            if(!ids.length||ids.length>200)throw new HttpError(409,'Missing or excessive called work orders; reconcile the batch.');
            const batchIds=new Set(batches.map(x=>x.id));
            for(const id of ids){const wo=await order(ctx,id);await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');const selected=rows(wo.data.pmOccurrences).filter(o=>o.scheduleId===scheduleId&&batchIds.has(str(o.batchId))),taskIds=new Set(selected.map(o=>str(o.taskId)||str(o.id))),tasks=tasksOf(wo).filter(t=>taskIds.has(str(t.id)));
                if(wo.data.source!=='preventive_maintenance'||object(wo.data.pmPlanningScope).source!=='published_catalogue'||!tasks.length||tasks.length!==taskIds.size||tasks.some(t=>Math.abs(Number(t.hours)*60-minutes)>1e-6))throw new HttpError(409,'Called activity duration or scope does not match the catalogue snapshot.');
                if(rows(wo.data.pmOccurrences).some(o=>taskIds.has(str(o.taskId)||str(o.id))&&o.scheduleId!==scheduleId))throw new HttpError(409,'This task shares execution with another schedule. Reconcile shared scope before changing resources.');
                targets.push({wo,tasks});}
            for(const batch of batches)for(const occurrence of rows(batch.data.occurrences))if(!targets.some(({wo})=>rows(wo.data.pmOccurrences).some(o=>o.id===occurrence.id&&o.batchId===batch.id)))throw new HttpError(409,'Called occurrence missing from linked work orders.');
            const planningNow=Date.now(),activeTargets=targets.map(({wo,tasks})=>({wo,tasks:tasks.filter(t=>pmNeedsPlanning(wo.data,str(t.id),pmStoredZone(wo.data),planningNow))})).filter(x=>x.tasks.length);
            const base=activeTargets[0]||targets[0],baseTask=base.tasks[0],baseWo=base.wo,pmPolicy=await pmPersonnelPolicy(ctx.orgId);
            const pmPositions=await listDocs(root(ctx)+'/positions');
            const disciplinesFor=(t:Obj,wo:Doc)=>{const req=normalizeDisciplineRequirements(t.disciplineRequirements);return req.length?req:[{code:str(t.disciplineCode)||str(wo.data.disciplineCode),requirement:'M' as const}];};
            const roleContexts=await Promise.all((activeTargets.length?activeTargets:[base]).map(async ({wo,tasks})=>{
                const requirements=normalizeDisciplineRequirements(tasks.flatMap(t=>disciplinesFor(t,wo))),byDiscipline=await Promise.all(requirements.map(async r=>({code:r.code,requirement:r.requirement,...await pmPlanningRoles(ctx,wo,pmPolicy,[r.code],pmPositions)})));
                const first=byDiscipline[0]||await pmPlanningRoles(ctx,wo,pmPolicy,[],pmPositions);
                return {id:wo.id,...first,requirements,byDiscipline,roles:[...new Map(byDiscipline.flatMap(d=>d.roles).map(r=>[r.code,r])).values()]};
            }));
            const roles=roleContexts[0].roles.filter(r=>roleContexts.every(c=>c.roles.some(x=>x.code===r.code)));
            const roleReason=roles.length?'':roleContexts.find(c=>c.reason)?.reason||'No common eligible job role covers all linked occurrences.';
            const peopleCache=new Map<string,Promise<{id:string;name:string;roles:string[]}[]>>();
            const peopleFor=async(wo:Doc)=>{const group=groupAt(ctx.workGroupPolicy,recordPath(wo)),allowed=roleContexts.find(c=>c.id===wo.id)?.roles||[],key=JSON.stringify([group?.id||wo.id,allowed.map(r=>r.code)]);const cached=peopleCache.get(key);if(cached)return cached;const pending=workGroupResourcePool(ctx.orgId,wo).then(pool=>pool.people.filter(p=>p.inWorkGroup).map(p=>({id:p.id,name:p.name,roles:allowed.filter(r=>(pmPolicy.standardTitles||[]).some(title=>p.genericTitles.includes(title)&&(group?.members[title]||[]).some(m=>m.uid===p.id&&m.positionCode===r.code)&&(ctx.workGroupPolicy?.config.roleAlignment[title]||[]).includes(r.code))).map(r=>r.code)})).filter(p=>p.roles.length));peopleCache.set(key,pending);return pending;};
            const eligibility:Record<string,{id:string;roles:string[];match:number;operator:boolean;advisory:string[]}[]>={};
            if(action!=='pm_common_plan_save'){const {timeZone}=await getMaintenanceCycle(ctx),capacity=await capacityContext(ctx,week);for(const {wo,tasks} of activeTargets){const people=await peopleFor(wo);for(const task of tasks){const tid=str(task.id),o=rows(wo.data.pmOccurrences).find(x=>(str(x.taskId)||str(x.id))===tid&&x.scheduleId===scheduleId);if(!o)continue;const exact=str(o.dueAt)?Date.parse(str(o.dueAt)):undefined,from=exact!==undefined&&Number.isFinite(exact)?localDate(new Date(exact),timeZone):str(o.scheduledStart),through=exact!==undefined&&Number.isFinite(exact)?localDate(new Date(exact+Number(task.hours)*3600000-1),timeZone):str(o.scheduledEnd),discipline=str(task.disciplineCode)||str(wo.data.disciplineCode),group=groupAt(ctx.workGroupPolicy,recordPath(wo));eligibility[wo.id+'_'+tid]=people.map(p=>({p,advisory:[...(pmRotaAllows(capacity.adjustments,p.id,from,through,timeZone,exact,Number(task.hours))?[]:['off duty on the published rota']),...(capacity.approvedLeave.some(l=>l.uid===p.id&&(exact!==undefined?l.start<=through&&l.end>=from:l.start<=from&&l.end>=through))?['approved leave']:[])]})).map(({p,advisory})=>({id:p.id,advisory,match:skillMatch(texts(task.skillCodes),capacity.artisans.find(a=>a.id===p.id)?.skills||[]).match,operator:(group?.members.Operator||[]).some(m=>m.uid===p.id&&(ctx.workGroupPolicy?.config.roleAlignment.Operator||[]).includes(m.positionCode)),roles:p.roles.filter(code=>disciplinesFor(task,wo).some(d=>pmPositionAllowed(pmPolicy,code,d.code)&&pmTitlesForDiscipline(pmPolicy,d.code).some(title=>(group?.members[title]||[]).some(m=>m.uid===p.id&&m.positionCode===code)&&(ctx.workGroupPolicy?.config.roleAlignment[title]||[]).includes(code))))})).filter(p=>p.roles.length);}}}
            const defaultTask=activeTargets[0]?.tasks[0]||baseTask;
            const defaultResourceShape=(t:Obj)=>({roles:rows(t.internalRoleRequirements).map(r=>({roleCode:str(r.roleCode),persons:Number(r.persons)})),spares:rows(t.spares),services:rows(t.services),tools:rows(t.toolRequirements),toolboxSufficient:typeof t.toolboxSufficient==='boolean'?t.toolboxSufficient:!rows(t.toolRequirements).some(r=>r.kind==='Tools'),persons:Number(t.persons)||1});
            const defaults=defaultResourceShape(defaultTask),defaultsConsistent=activeTargets.every(({tasks})=>tasks.every(t=>hash(defaultResourceShape(t))===hash(defaults)));
            const current=object(defaultTask.pmCommonResourcePlan),count=batches.reduce((n,x)=>n+rows(x.data.occurrences).length,0);
            const same=!!current.hash&&activeTargets.every(({tasks})=>tasks.every(t=>object(t.pmCommonResourcePlan).hash===current.hash));
            const editable=activeTargets.length>0&&activeTargets.every(({wo,tasks})=>['planning','plan_ready'].includes(str(wo.data.status))&&!object(wo.data.earlyClosureRequest).at&&tasks.every(t=>!object(object(wo.data.taskExecution)[str(t.id)]).startedAt&&!object(object(wo.data.taskExecution)[str(t.id)]).status&&!str(object(wo.data.taskWindows)[str(t.id)])));
            if(action==='pm_common_plan_read'){
                const metadataKeys=['maintenanceTypes','disciplines','activities','pmActivities','amActivities','riskLevels'];
                const [structure,...metadata]=await Promise.all([listDocs(root(ctx)+'/structure'),...metadataKeys.map(key=>getDoc('module_workspaces/MNT/metadata/'+key))]);
                const labels:Record<string,Record<string,string>>={};
                for(const [i,key] of metadataKeys.entries()){const defaults=DEFAULT_MODULE_METADATA.MNT.find(x=>x.key===key)?.items||[];labels[key]=Object.fromEntries([...defaults,...rows(metadata[i]?.data.items)].map(x=>[str(x.code),str(x.label)]));}
                labels.activities={...labels.activities,...labels.pmActivities,...labels.amActivities};
                const details=calledScheduleDetails(scheduleId,week,batches,targets,structure,labels);
                return {details,disciplineRequirements:roleContexts.flatMap(c=>c.requirements),defaultResources:defaults,defaultsConsistent,skillTarget:pmPolicy.skillMatching?pmPolicy.skillTarget:0,operational:str(first.discipline)==='DIS-001',operatorRoleCodes:roles.filter(r=>(ctx.workGroupPolicy?.config.roleAlignment.Operator||[]).includes(r.code)).map(r=>r.code),people:[...new Map((await Promise.all(activeTargets.map(({wo})=>peopleFor(wo)))).flat().map(p=>[p.id,p])).values()],eligiblePersonnel:eligibility,roleReason,workGroups:[...new Set(roleContexts.map(c=>c.group?.code).filter(Boolean))],alignmentVersion:pmPolicy.alignmentVersion||0,code:baseWo.id,taskId:baseTask.id,title:str(baseTask.title),equipmentId:str(baseWo.data.unitId),equipmentName:str(baseWo.data.unitName),machineState:str(first.machineState),frequencyUnit:str(first.frequencyUnit),frequency:Number(first.frequency),minutes,count,roles,editable,configured:same,resources:same?current.resources:null,targets:targets.flatMap(({wo,tasks})=>tasks.map(t=>({code:wo.id,taskId:t.id})))};}

            if(action==='pm_named_assignments_save'){
                if(!activeTargets.length)return {ok:true,saved:0};
                if(!same)throw new HttpError(409,'Save the common resource plan first.');
                const submitted=object(b.namedAssignments),writes:Write[]=[],flagged:string[]=[];let saved=0;
                for(const {wo,tasks} of activeTargets){const pool=new Set((await workGroupResourcePool(ctx.orgId,wo)).people.filter(p=>p.inWorkGroup).map(p=>p.id)),next={...object(wo.data.pmNamedAssignments)};let changed=false;
                    for(const task of tasks){const tid=str(task.id),key=wo.id+'_'+tid,e=object(object(wo.data.taskExecution)[tid]);if(e.startedAt||e.status||str(object(wo.data.taskWindows)[tid]))continue;const ids=texts(submitted[key]),eligible=eligibility[key]||[],slots=rows(task.internalRoleRequirements).flatMap(r=>Array.from({length:Number(r.persons)||0},()=>str(r.roleCode)));if(ids.length!==Number(task.persons)||ids.length!==slots.length||new Set(ids).size!==ids.length||ids.some((id,i)=>!pool.has(id)||!eligible.some(p=>p.id===id&&p.roles.includes(slots[i]))))throw new HttpError(400,'Choose distinct work-group employees holding the configured PM role for each slot.');const group=groupAt(ctx.workGroupPolicy,recordPath(wo));
                    for(const requirement of disciplinesFor(task,wo).filter(d=>d.requirement==='M'))if(!ids.some((id,i)=>pmPositionAllowed(pmPolicy,slots[i],requirement.code)&&pmTitlesForDiscipline(pmPolicy,requirement.code).some(title=>(group?.members[title]||[]).some(m=>m.uid===id&&m.positionCode===slots[i])&&(ctx.workGroupPolicy?.config.roleAlignment[title]||[]).includes(slots[i]))))throw new HttpError(400,'Mandatory discipline '+requirement.code+' is not covered by the assigned personnel.');
                    const advisories=ids.flatMap(id=>{const e=eligible.find(p=>p.id===id);return e?.advisory?.length?[id+': '+e.advisory.join(', ')]:[];});if(advisories.length)flagged.push(...advisories.map(a=>wo.id+'/'+tid+' '+a));next[tid]={personnel:ids,at:nowIso(),by:ctx.uid,commonPlanHash:str(object(task.pmCommonResourcePlan).hash),...(advisories.length?{plannerConfirmedDespite:advisories}:{})};changed=true;saved++;}
                    if(changed){const patch:Obj={pmNamedAssignments:next,updatedAt:nowIso(),history:history(ctx,wo.data,'pm.named_assignments_saved',scheduleId)};writes.push({path:root(ctx)+'/work_orders/'+wo.id,fields:patch,mask:Object.keys(patch),updateTime:wo.updateTime});}}
                if(writes.length){await commit(writes);await event(ctx,'pm.named_assignments_saved',baseWo.id,scheduleId+' · '+saved+' task records'+(flagged.length?' · planner-confirmed despite: '+flagged.join('; ').slice(0,800):''));}return {ok:true,saved,advisories:flagged};
            }
            if(!activeTargets.length)return {ok:true,saved:0};
            if(!editable)throw new HttpError(409,'Common resource requirements are locked after readiness release, scheduling or execution.');
            const raw=object(b.resources),roleRows=rows(raw.roles),toolRows=rows(raw.tools),spareRows=rows(raw.spares),serviceRows=rows(raw.services);
            if(raw.toolboxSufficient!==true&&raw.toolboxSufficient!==false)throw new HttpError(400,'Confirm whether the toolbox is sufficient.');
            const allowed=new Map(roles.map(r=>[r.code,r]));
            if(!roleRows.length||roleRows.length>30||new Set(roleRows.map(r=>str(r.roleCode))).size!==roleRows.length)throw new HttpError(400,'Select the required internal job roles once for this schedule.');
            const internalRoleRequirements=roleRows.map(r=>{const role=allowed.get(str(r.roleCode)),persons=Number(r.persons);if(!role||!Number.isInteger(persons)||persons<1||persons>50)throw new HttpError(400,'Choose an active job role and whole headcount.');return {roleCode:role.code,roleLabel:role.label,persons,hours:minutes/60};});
            for(const context of roleContexts)for(const requirement of context.byDiscipline.filter(d=>d.requirement==='M'))if(!internalRoleRequirements.some(r=>requirement.roles.some(role=>role.code===r.roleCode)))throw new HttpError(400,'Mandatory discipline '+requirement.code+' is not covered by the selected PM roles.');
            const persons=internalRoleRequirements.reduce((n,r)=>n+r.persons,0);
            if(persons>50)throw new HttpError(400,'Maximum 50 people per activity.');
            const setup={spares:!!spareRows.length,services:!!serviceRows.length,tools:raw.toolboxSufficient===true||toolRows.some(t=>t.kind==='Tools'),equipment:toolRows.some(t=>t.kind==='Equipment')};
            if(raw.toolboxSufficient===false&&!toolRows.some(t=>t.kind==='Tools'))throw new HttpError(400,'Add the required tools when the toolbox is insufficient.');
            let validated:ReturnType<typeof validateAssessmentTasks>[number];
            try{validated=validateAssessmentTasks([{id:'pm_resource_validation',description:'Common PM resource requirements',risk:[],persons:1,hours:Math.max(.25,minutes/60),rate:0,internalRoles:['technician'],spares:spareRows,services:serviceRows.map(v=>({...v,...(v.specialistRequired===true||v.durationHours?{durationHours:minutes/60}:{})})),toolRequirements:toolRows,assessmentSetup:setup,toolboxSufficient:raw.toolboxSufficient}],new Set(['pm_resource_validation']))[0];}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid PM resources.');}
            for(const spare of validated.spares){if(!['warehouse','material'].includes(spare.source)||!spare.materialId||!spare.warehouseId)throw new HttpError(400,'Select an approved warehouse material for each common spare.');const m=await materialIn(ctx.orgId,identifier(spare.materialId),identifier(spare.warehouseId));if(!m||!['active','approved'].includes(str(m.data.status)))throw new HttpError(409,'Spare material is not approved in the selected warehouse.');}
            const resources={roles:internalRoleRequirements.map(({roleCode,persons})=>({roleCode,persons})),spares:validated.spares,services:validated.services,tools:validated.toolRequirements||[],toolboxSufficient:raw.toolboxSufficient};
            const fingerprint=hash(resources);
            if(same&&current.hash===fingerprint)return {ok:true,count,reused:true};
            const writes:Write[]=[];
            for(const {wo,tasks} of activeTargets){
                if(object(wo.data.costApproval).status==='pending')throw new HttpError(409,'Resolve pending cost approval before editing common resources.');
                const roleSet=new Set((roleContexts.find(c=>c.id===wo.id)?.roles||[]).map(r=>r.code));if(internalRoleRequirements.some(r=>!roleSet.has(r.roleCode)))throw new HttpError(409,'Required role is not available in every linked work group.');
                const planning=object(wo.data.taskPlanning),nextPlanning={...planning},selected=new Set(tasks.map(t=>str(t.id)));
                for(const t of tasks){const existing=object(planning[str(t.id)]);if(Object.entries(existing).some(([k,v])=>k!=='allocation'&&Object.keys(object(v)).length))throw new HttpError(409,'A linked task already has reserved, sourced or booked resources. Reconcile commitments before changing the common plan.');delete nextPlanning[str(t.id)];}
                const next:Obj[]=tasksOf(wo).map(t=>selected.has(str(t.id))?({...t,persons,internalRoleRequirements,spares:validated.spares,services:validated.services,toolRequirements:validated.toolRequirements||[],toolboxSufficient:raw.toolboxSufficient,assessmentSetup:setup,pmCommonResourcePlan:{hash:fingerprint,resources,at:nowIso(),by:ctx.uid},hours:Number(t.hours)} as unknown as Obj):t);
                const patch:Obj={assessmentTasks:next,assessmentTasksVersion:Number(wo.data.assessmentTasksVersion)+1,taskPlanning:nextPlanning,riskReview:null,readiness:null,...(object(wo.data.costApproval).status==='approved'?{costApproval:{...object(wo.data.costApproval),status:'superseded'}}:{}),tasks:next.map(t=>({id:t.id,description:t.description,disciplineCode:t.disciplineCode,resourceTypeCode:t.resourceTypeCode,persons:t.persons,hours:t.hours,rate:t.rate})),updatedAt:nowIso(),history:history(ctx,wo.data,'pm.common_resources_saved',scheduleId+' · '+count+' called occurrences')};
                writes.push({path:root(ctx)+'/work_orders/'+wo.id,fields:patch,mask:Object.keys(patch),updateTime:wo.updateTime});
            }
            await commit(writes);await event(ctx,'pm.common_resources_saved',baseWo.id,scheduleId+' · '+count+' occurrences');
            return {ok:true,count};
        }
        if(action==='pm_close_overdue_unissued'){
            const wo=await order(ctx,b.code),d=wo.data,tid=identifier(b.taskId),task=tasksOf(wo).find(t=>t.id===tid),occ=rows(d.pmOccurrences).filter(o=>(str(o.taskId)||str(o.id))===tid);
            await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
            if(d.source!=='preventive_maintenance'||!task||!occ.length||!occ.some(o=>o.scheduleId===b.scheduleId))throw new HttpError(400,'Select a called PM occurrence.');
            const executions=object(d.taskExecution),e=object(executions[tid]);
            if(terminalTask(d.source,e.status))return {ok:true,reused:true};
            if(!['planning','plan_ready'].includes(str(d.status))||e.status||e.startedAt||str(object(d.taskWindows)[tid])||str(d.windowId)||object(d.pmPaper).issuedAt||Number(object(d.pmPaper).confirmedCopies)>0||object(d.earlyClosureRequest).at||b.noWorkConfirmed!==true)throw new HttpError(409,'Only confirmed unissued, unprinted and unstarted planning tasks can be closed here.');
            const {timeZone}=await getMaintenanceCycle(ctx),today=localDate(new Date(),timeZone);
            if(!occ.every(o=>str(o.dueAt)?Number.isFinite(Date.parse(str(o.dueAt)))&&Date.parse(str(o.dueAt))+Number(task.hours)*3600000<=Date.now():!!str(o.scheduledEnd)&&str(o.scheduledEnd)<today))throw new HttpError(409,'Occurrence interval has not elapsed.');
            return withLock(ctx.orgId,'maintenance_po_commitment',()=>withLock(ctx.orgId,'inventory_movements',async()=>{
                const [issues,times,reservations,links,windows,paperEvents,check]=await Promise.all([listDocs(root(ctx)+'/goods_issues'),listDocs(root(ctx)+'/maintenance_time_bookings'),listDocs(root(ctx)+'/inventory_reservations'),listDocs(root(ctx)+'/mnt_supply_links'),listDocs(root(ctx)+'/maintenance_windows'),listDocs(root(ctx)+'/work_orders/'+wo.id+'/pm_paper_events'),earlyClosureCommitments(ctx,wo,tid)]);
                const applies=(x:Obj)=>!str(x.taskId)||x.taskId===tid;
                if(paperEvents.some(x=>['printed','issued','returned','reconciled'].includes(str(x.data.type)))||check.owned.some(x=>!['cancelled','rejected'].includes(str(x.data.status)))||issues.some(x=>x.data.workOrderId===wo.id&&applies(x.data))||times.some(x=>x.data.woCode===wo.id&&applies(x.data))||reservations.some(x=>x.data.workOrderId===wo.id&&applies(x.data)&&(Number(x.data.qty)>0||Number(x.data.issued)>0))||links.some(x=>x.data.woCode===wo.id&&applies(x.data)&&x.data.status==='active')||windows.some(x=>rows(x.data.tasks).some(t=>t.woCode===wo.id&&t.taskId===tid))||check.blocked.length||check.uncommitted.length||check.unownedIds.length||check.missingPoIds.length||Object.entries(object(object(d.taskPlanning)[tid])).some(([k,v])=>k!=='allocation'&&Object.keys(object(v)).length)||Object.keys(object(object(d.serviceReports)[tid])).length||e.feedback||e.physicalFinishedAt)throw new HttpError(409,'Existing issue, booking, purchase or execution evidence needs reconciliation; zero-hour closure blocked.');
                const at=nowIso(),reason='Overdue — not printed / not issued; no work performed',next={...executions,[tid]:{status:'not_executed',feedback:{actualHours:0,actualMinutes:0,workPerformed:'No work performed',followUp:reason},outcomeReason:reason,outcomeAt:at,outcomeBy:ctx.uid,reconciled:true,reconciliationMode:'no_resources_or_work',consumption:[],issueStatus:'not_printed'}};
                const complete=tasksOf(wo).every(t=>terminalTask(d.source,object(next[str(t.id)]).status)),planning={...object(d.taskPlanning)},named={...object(d.pmNamedAssignments)};delete planning[tid];delete named[tid];
                await saveWo(ctx,wo,{taskExecution:next,taskPlanning:planning,pmNamedAssignments:named,...(complete?{status:'completed',completedAt:at,completedBy:ctx.uid}:{}),riskReview:null,readiness:null},'pm.overdue_unissued_closed',tid+' · '+reason);return {ok:true};
            }));
        }
        if(action==='pm_finalize_plan'){
            let wo=await order(ctx,b.code);if(wo.data.source!=='preventive_maintenance'||!rows(wo.data.pmOccurrences).some(o=>o.scheduleId===b.scheduleId))throw new HttpError(409,'Choose a work order belonging to this PM schedule.');
            await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
            if(b.planningConfirmed!==true)throw new HttpError(400,'Confirm the reviewed planning scope.');
            const note=requiredText(b.note,'Planning review evidence',10,1000);
            if(tasksOf(wo).length&&tasksOf(wo).every(t=>pmPastUnassigned(wo.data,str(t.id),pmStoredZone(wo.data))))return {ok:true,overdue:true,reason:'No available calls remain. Original overdue work stays open.'};
            if(['released','scheduled','in_progress'].includes(str(wo.data.status))){const check=await planChecklist(ctx,wo);if(!check.ready)throw new HttpError(409,'Current readiness has outstanding items: '+[...check.items.filter(i=>!i.done).map(i=>i.label),...check.problems].slice(0,5).join('; '));return {ok:true};}
            if(!['planning','plan_ready'].includes(str(wo.data.status)))throw new HttpError(409,'Work order is not open for planning.');
            for(const t of tasksOf(wo).filter(t=>!pmPastUnassigned(wo.data,str(t.id),pmStoredZone(wo.data))))await pmRegistrySafety(ctx,wo,t);
            const ready=await readiness(ctx,wo);if(!ready.ready)throw new HttpError(409,'Complete resources for every task: '+ready.problems.slice(0,5).join('; '));
            if(!object(wo.data.riskReview).at||Number(object(wo.data.riskReview).version)!==Number(wo.data.assessmentTasksVersion)){await planningAction({...ctx,body:{...b,note}},wo,'review_risk');wo=await order(ctx,b.code);}
            if(!object(wo.data.scheduleLock).at||object(wo.data.scheduleLock).start!==wo.data.scheduledStart||object(wo.data.scheduleLock).end!==wo.data.scheduledEnd){await planningAction({...ctx,body:{...b,scheduledStart:wo.data.scheduledStart,scheduledEnd:wo.data.scheduledEnd,note}},wo,'lock_schedule');wo=await order(ctx,b.code);}
            const result=await planningAction(ctx,wo,'confirm_readiness');await syncOrderAfter(ctx,wo.id,action);return result;
        }
        if(action==='pm_adopt_proposal'||action==='pm_book_proposal'||action==='pm_auto_book'){
            const wo=await order(ctx,b.code),task=tasksOf(wo).find(t=>t.id===str(b.taskId)),o=rows(wo.data.pmOccurrences).find(x=>(str(x.taskId)||str(x.id))===str(b.taskId));
            if(wo.data.source!=='preventive_maintenance'||!task||!o||object(wo.data.earlyClosureRequest).at)throw new HttpError(409,'Choose an active assessed PM task.');
            await pmRole(ctx,action==='pm_adopt_proposal'?'allocation':'booking',recordPath(wo));
            if(action==='pm_auto_book'&&!rows(wo.data.pmOccurrences).some(x=>(str(x.taskId)||str(x.id))===str(task.id)&&x.scheduleId===b.scheduleId))throw new HttpError(409,'Choose an occurrence of this called schedule.');
            const tid=str(task.id),p=object(object(wo.data.taskPlanning)[tid]),e=object(object(wo.data.taskExecution)[tid]),v=object(object(p.allocation).pmVerification);
            if(action==='pm_auto_book'&&str(object(wo.data.taskWindows)[tid])){const wid=str(object(wo.data.taskWindows)[tid]);const existing=await getDoc(root(ctx)+'/maintenance_windows/'+identifier(wid));if(existing&&['scheduled','authorized','in_progress','completed'].includes(str(existing.data.status))&&rows(existing.data.tasks).some(t=>t.woCode===wo.id&&t.taskId===tid))return {ok:true,windowId:wid,reused:true};throw new HttpError(409,'Existing window assignment needs reconciliation.');}
            if(e.startedAt||e.status||str(object(wo.data.taskWindows)[tid]))throw new HttpError(409,'This task is already scheduled or has execution history.');
            if((action==='pm_adopt_proposal'||action==='pm_auto_book')&&pmPastUnassigned(wo.data,tid,pmStoredZone(wo.data)))return {ok:true,overdue:true,reason:'Occurrence interval elapsed; retained open for follow-up.'};
            const start=Date.parse(str(action==='pm_auto_book'?v.start:b.start)),end=start+Number(task.hours)*3600000;
            if(start<Date.now()||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw new HttpError(409,'Choose a future proposed interval.');
            const cycle=await getMaintenanceCycle(ctx);
            if(localDate(new Date(start),cycle.timeZone)<str(o.scheduledStart)||localDate(new Date(end-1),cycle.timeZone)>str(o.scheduledEnd)||str(o.dueAt)&&Date.parse(str(o.dueAt))!==start)throw new HttpError(409,'Proposal falls outside occurrence due boundaries.');
            if(action==='pm_adopt_proposal'){
                if(b.pmPersonnelVerified!==true||b.competenciesConfirmed!==true||(task.toolboxSufficient===true&&b.toolsReady!==true))throw new HttpError(400,'Verify proposed team, skills and tool availability before adoption.');
                if(v.verifiedAt&&b.revise!==true)throw new HttpError(409,'Personnel already verified; choose change allocation to revise.');
                const result=await resourceAction({...ctx,body:{...b,personnel:texts(b.personnel),pmProposedStart:new Date(start).toISOString(),includeOutsideGroup:false,pmWarningsAcknowledged:true,note:requiredText(b.note,'Allocation evidence',10)}},wo,'allocate');
                await syncOrderAfter(ctx,wo.id,action);return result;
            }
            if(!['released','scheduled','in_progress'].includes(str(wo.data.status))||str(v.start)!==new Date(start).toISOString()||str(v.end)!==new Date(end).toISOString())throw new HttpError(409,'Confirm full order readiness and verify the same personnel interval before booking.');
            const durationHours=Math.ceil((end-start)/900000)/4;
            if(action==='pm_auto_book'){
                // Keep compatible occurrences of the same schedule and order together whenever
                // verified maintenance intervals and personnel capacity permit it.
                const day=localDate(new Date(start),cycle.timeZone),members=tasksOf(wo).flatMap(t=>{const id=str(t.id),occ=rows(wo.data.pmOccurrences).find(x=>x.taskId===id&&x.scheduleId===b.scheduleId),execution=object(object(wo.data.taskExecution)[id]),verification=object(object(object(object(wo.data.taskPlanning)[id]).allocation).pmVerification),from=Date.parse(str(verification.start)),to=Date.parse(str(verification.end));if(!occ||occ.requiredMachineState!==o.requiredMachineState||execution.startedAt||execution.status||str(object(wo.data.taskWindows)[id])||!verification.verifiedAt||!Number.isFinite(from)||!Number.isFinite(to)||to<=from||from<Date.now()||localDate(new Date(from),cycle.timeZone)!==day)return [];return [{id:wo.id+'_'+id,taskId:id,requiredState:str(occ.requiredMachineState),start:str(verification.start),end:str(verification.end)}];});
                let groupBody:Obj|null=null;
                if(members.length>1&&members.length<=30&&members.some(x=>x.taskId===tid))try{
                    const verified=verifiedPlan(members),groupStart=Date.parse(verified.start),groupEnd=groupStart+verified.durationHours*3600000;
                    if(Number.isFinite(groupEnd)){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:cycle.timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(groupStart)),part=(k:string)=>parts.find(p=>p.type===k)?.value||'';
                    const body:Obj={action:'save_window',title:str(wo.data.pmWindowName)+' · '+day,equipmentId:str(wo.data.unitId),workOrderIds:[wo.id],tasks:members.map(x=>({woCode:wo.id,taskId:x.taskId})),date:part('year')+'-'+part('month')+'-'+part('day'),startTime:part('hour')+':'+part('minute'),timeZone:cycle.timeZone,durationHours:verified.durationHours,manualOffsets:verified.offsets,pmConfirmedState:verified.requiredState};
                    const preview=await windowSave({...ctx,body:{...body,action:'preview_window'}});if('schedule' in preview&&preview.schedule&&!preview.schedule.conflicts.length&&Number(preview.neededHours)<=verified.durationHours+1e-6)groupBody=body;}
                }catch(e){if(!(e instanceof HttpError)&&!(e instanceof Error))throw e;/* combined preview failed: validate the individual interval normally */}
                if(groupBody)return windowSave({...ctx,body:groupBody});
            }

            const parts=new Intl.DateTimeFormat('en-CA',{timeZone:cycle.timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(start)),part=(k:string)=>parts.find(p=>p.type===k)?.value||'';
            if(start%60000!==0)throw new HttpError(409,'Align the execution start to a whole minute.');
            return windowSave({...ctx,body:{action:'save_window',equipmentId:str(wo.data.unitId),workOrderIds:[wo.id],tasks:[{woCode:wo.id,taskId:tid}],date:part('year')+'-'+part('month')+'-'+part('day'),startTime:part('hour')+':'+part('minute'),timeZone:cycle.timeZone,durationHours,manualOffsets:{[wo.id+'_'+tid]:0},pmConfirmedState:str(o.requiredMachineState)}});
        }
        const wo = await order(ctx, b.code);
        if(action==='approve_task_plan'||action==='verify_task_mitigations'){
            const task=tasksOf(wo).find(t=>t.id===b.taskId);
            if(!task||isWindowFreeOrder(wo.data)||object(wo.data.pmPaper).channel==='paper')throw new HttpError(409,'Choose a scheduled task before paper issue.');
            if(!outsideExecutionAccess(ctx.workGroupPolicy,wo,str(task.id)))await maintenancePermission(ctx,'MNT.view',recordPath(wo));
            const w=await requireApprovedWindow(ctx,wo,str(task.id));
            const {gate,access}=await currentChecks(ctx,wo,task,w);
            const preStartChecks=recordCheck(ctx,wo,str(task.id),gate,access,name(ctx));
            await saveWo(ctx,wo,{preStartChecks},action==='approve_task_plan'?'task.plan_approved':'task.mitigations_verified',
                str(task.id)+' · '+w.id+' · '+gate.items.length+' mitigation(s) · '+gate.signature);
            return {ok:true};
        }
        if(action==='open_cm_window'){
            if(isWindowFreeOrder(wo.data))throw new HttpError(409,'This order does not use a maintenance window.');
            return openCorrectiveWeeks(ctx,wo,planningDeps());
        }
        if(action==='posting_accounts'){
            await authority(ctx,wo,'MNT.WO.plan','MNT.WO.PLAN');
            const cc=str(wo.data.costCenterId),wh=str(b.warehouseId);
            // Only the account Finance set for what is bought, so the planner confirms instead of searching.
            if(b.suggest===true){
                const task=tasksOf(wo).find(t=>t.id===b.taskId),item=[...rows(task?.spares),...rows(task?.services),...rows(task?.externalServices),...rows(task?.tools)].find(s=>s.id===b.spareId),plan=object(object(object(wo.data.taskPlanning)[str(b.taskId)])[str(b.spareId)]);
                const materialId=str(plan.materialId)||str(item?.materialId),m=materialId?await getDoc(root(ctx)+'/materials/'+identifier(materialId)):null,{adviseAccount}=await import('./accountAdvice');
                const a=await adviseAccount(ctx.orgId,{costCenterId:wh||cc,categoryCode:str(m?.data.categoryCode)||str(item?.categoryCode)||str(b.categoryCode).slice(0,60),workOrder:true}).catch(()=>null);
                return {accounts:[],suggested:a?.code?{code:a.code,name:a.name,why:a.why}:null};
            }
            if(wh){
                await maintenancePermission(ctx,'INV.issue',await nodePath(ctx.orgId,identifier(wh)));
                if(!tasksOf(wo).some(t=>rows(t.spares).some(s=>s.id===b.spareId&&t.id===b.taskId)))
                    throw new HttpError(400,'Choose a spare on this work order.');
                return {accounts:await planningAccounts(ctx.orgId,[wh])};
            }
            const split=await checkedSplit(ctx.orgId,cc,b.split);
            return {accounts:await planningAccounts(ctx.orgId,split.map(s=>s.ccId))};
        }
        if(action==='reassess'&&wo.data.source==='preventive_maintenance')throw new HttpError(409,'Catalogue PM scope is locked; use planning risk and resource controls.');
        if(['closed','cancelled'].includes(str(wo.data.status)))throw new HttpError(409,'A closed or cancelled work order cannot be modified.');
        if(object(wo.data.earlyClosureRequest).at&&['match_spare','candidate','reserve','procure','secure_spare','service_sourcing','secure_service','allocate','confirm_external_specialist','procure_external','secure_external','book_task_resource','lock_schedule','review_risk','submit_cost','confirm_readiness','reassess','return_to_planning'].includes(action))throw new HttpError(409,'Work order is pending early closure. Resource and scope changes are locked.');
        if(wo.data.source==='preventive_maintenance'&&b.taskId&&terminalTask(wo.data.source,object(object(wo.data.taskExecution)[str(b.taskId)]).status)&&['match_spare','candidate','reserve','procure','secure_spare','service_sourcing','secure_service','allocate','confirm_external_specialist','procure_external','secure_external','book_task_resource','release_task_resource'].includes(action))throw new HttpError(409,'Final task resource configuration is immutable.');
        let result;
        if(isWindowFreeOrder(wo.data))result=await executeMaintenanceAction(ctx,wo,action);
        else if (['match_spare', 'candidate', 'reserve', 'procure', 'secure_spare', 'service_sourcing', 'secure_service', 'allocate','skill_check','confirm_external_specialist','procure_external','secure_external','book_task_resource','release_task_resource'].includes(action))result=await resourceAction(ctx, wo, action);
        else if (['lock_schedule', 'review_risk', 'verify_posting', 'submit_cost', 'confirm_readiness'].includes(action))result=await planningAction(ctx, wo, action);
        else result=await executeMaintenanceAction(ctx, wo, action);
        if(action!=='skill_check')await syncOrderAfter(ctx,wo.id,action);return result;
    };
    if(['pm_common_plan_read','pm_reference_safety_setup','pm_planning_risk_setup','skill_check'].includes(action))return runOperation();
    if(action==='posting_accounts')return runOperation();
    return withLock(ctx.orgId,'maintenance_operations',runOperation);
}
export const maintenanceOperationRoutes = {
    // prettier-ignore
    'POST /api/org/mnt/operations': [
        orgRoute('org.mnt.operations', 'MNT.view', maintenanceOperations),
    ],
};
