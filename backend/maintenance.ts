import {executionSettings} from './maintenanceExecutionChecks';
import {readSiteCatalogueActivity} from './siteCatalogueActivity';
import {readCandidateActivityIndex,readCandidateActivityDetail,catalogueSourceOf,verifiedActivityOrigin} from './assetCatalogue';
import {requestClassification,requestEngineType,requestCategoryOnly,reviewRequestClassification} from '../src/shared/maintenanceProgramClassification';
import {closureThreshold} from './maintenanceClosureFeedback';
import {equipmentTaskSafetySnapshot} from './safEquipment';
import { relaxSafety, safetyBypassActive } from './maintenanceSafetyBypass';
import {serviceRequirementLibrary,addServiceRequirement} from './maintenanceServiceRequirementLibrary';
import {verifyCatalogueReferences,resolveGenericTaskScope,genericTaskForSite,taskCatalogueRoutes} from './maintenanceTaskCatalogue';
import {maintenanceToolCatalogueRoutes} from './maintenanceToolCatalogue';
import {assessmentSparePrice} from './maintenanceSparePrice';
import {assessmentEquipmentOptions,assessmentExecutionRoles,assessmentSkills} from './maintenanceAssessmentResources';
import {validatePmTaskScope} from './preventiveMaintenanceCallCore';
import {expectedDates,newExpectedDates,protectExpectedDates,expectedDatesLocked,editExpectedDates,expectedDateCompletionPatch,protectAssessmentSchedule} from './maintenanceExpectedDates';
import {maintenanceAnalyticsRoutes} from './maintenanceAnalytics';
import {maintenanceCostRoutes} from './maintenanceCost';
import {maintenanceReliabilityRoutes} from './maintenanceReliability';
import {maintenanceCapacityRoutes} from './maintenanceCapacity';
import {maintenanceTimeRoutes} from './maintenanceTime';
import {requestTransition,requestTransitionInitial} from './maintenanceAnalyticsCore';
import {previewPmScheduleDeletion,purgePmScheduleDeletion} from './maintenancePmScheduleDeletion';
import {testDeletionEnabled,listTestMaintenanceDeletion,purgeTestMaintenance,previewBulkTestMaintenance,purgeBulkTestMaintenance} from './maintenanceTestDeletion';
import {cleanupAuthorizationStatus,setCleanupAuthorization} from './maintenanceCleanupAuthorization';
import {defaultMaintenanceGovernance,validateMaintenanceGovernance,MAINTENANCE_APPROVAL_TRANSACTION_CODES,maintenanceActivationBlockers,maintenanceAssessmentApprovalRequired,readMaintenancePolicySnapshot} from './maintenanceGovernancePolicy';
import {shortWorkOrderStatus} from './maintenanceWorkflowState';
import {summarizeWorkOrderReview} from './maintenanceStatusReview';
import {requireStageApproval} from './maintenanceStageApproval';
import {decideMaintenanceFlow,flowPlain} from './maintenanceApprovalFlow';
import {approvalInput} from './maintenanceApprovalFlowCore';
import {getMaintenanceCycle,validateCycleDates,cycleRestricted} from './maintenanceCycle';
import {responsibilityData,responsibilityFor,groupFields,locationGroup,resolvedReviewDoc,closureExecutionPeople,approvalPreviewFor} from './maintenanceResponsibility';
import { storage } from './platform/sdk';
import { commit, withLock, stockValOf, materialIn } from './finCore';
import { enforceMaintenanceTransition, executeMaintenanceAction,syncWorkOrderState } from './maintenanceOperations';
import {isRequestClosureOrder} from './maintenanceDomain';
import {nextSubOrderCode,subOrderBase} from './maintenanceSubOrders';
import { requireMaintenanceRole, configuredMaintenanceRole, requireWorkOrderAssessor } from './maintenanceAccess';
import {groupAt,groupGateRole,workGroupGateAllowed,loadWorkGroupPolicy,outsideExecutionAccess} from './maintenanceWorkGroupPolicy';
import { prepareMaintenanceAssessment } from './maintenanceAssessmentIntegration';
import { resolveMaintenanceEquipmentAsset } from './maintenanceAssetLink';
import { assessmentReviewCurrent, approvedAssessmentSnapshot, reviewAssessmentPrerequisites, maintenanceAssessmentReady } from './maintenanceAssessmentReview';
import { HttpError, deleteDoc, getDoc, isObj, listDocs, nowIso, randomId, rateLimit, runQuery, fieldEq, str, updateFields, writeDoc, type Doc, type Obj, type Plain } from './core';
import { audit } from './audit';
import { orgUsers } from './org';
import { effectiveAccess, orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { nextOrgCounter } from './positions';
import { detectImage } from './branding';
import { DEFAULT_MODULE_METADATA, BREAK_IN_TYPE } from './moduleDefaults';
import { effectiveSafetyItems } from './safConfiguration';
import { ID_RE, col, signedUrl } from './structure';
import { canAnywhere, canAt, scopeOf,nodePath, type Scope } from './access';
import { searchCatalog,serviceCatalogHierarchy } from './procurement';
import {MAINTENANCE_GATES,maintenanceGateReadiness,MAINTENANCE_WORKFLOW_SCHEMA,RETIRED_MAINTENANCE_KEYS,currentMaintenanceMappings} from './maintenanceWorkflowConfig';
import {stableJson} from './scopeGuard';
import {commitmentMetrics,commitmentElapsed} from './maintenanceCommitment';
import {validateAssessmentTasks,summarizeAssessmentTasks,assessmentTaskSummaries,normalizeAssetActivityReference,type AssessedTask} from './maintenanceTaskAssessment';
import {defaultMaintenanceRiskMatrix,finalizeAssessedTaskRisks,type RiskMatrix} from './maintenanceTaskRisk';

// ---------------------------------------------------------------------------
// Maintenance Management (MNT)
//
// Work request  organizations/{orgId}/work_requests/{WR00000001}   (counter organizations/{orgId}.wrSeq)
//   created -> assigned review -> closed (work completed at review, cause, time, date)
//                              -> cancelled (reason, optional same-equipment repeat reference)
//                              -> confirmed (linked Work Order, assessed in place)
//   Historical standalone assessments remain accessible for completion only.
//   Legacy submitted / under_review / closure_pending records remain readable and actionable.
//
// Work order    organizations/{orgId}/work_orders/{WO00000001}     (counter organizations/{orgId}.woSeq)
//   planning (assessment, approval, resources) -> released -> scheduled -> in_progress -> completed -> closed
//   Eligible uncommitted orders can close early; final records cannot reopen.
//
// Every activity is a permission (MNT.WR.review, MNT.WO.plan, ...) checked at the record's location, so a
// person only acts where their job role (or direct security role) applies. Segregation of duties:
//   Work Request processing is permission-based, including for the requester;
//   high-risk work is safety-assessed by someone other than the planner;
//   the planner never releases their own plan;
//   nobody verifies work they completed or booked time on.
// Every step is audited and appended to the record's history.
// ---------------------------------------------------------------------------

import {MNT_ACTIVITIES} from './maintenanceActivities';
export {MNT_ACTIVITIES} from './maintenanceActivities';

import {getPublishedFailureMaster,validateDiagnosticSelection} from './assetFailureMaster';
import {validateSolutionPlan,type SolutionPlan} from './maintenanceSolutionPlan';

const P = Object.fromEntries(MNT_ACTIVITIES.map((a) => [a.key.replace(/^MNT\./, '').replace('.', '_'), a.key])) as Record<string, string>;

const WR_RE = /^WR\d{8}$/;
const ASSM_RE = /^ASSM_\d{8}$/;
const assessmentCol = (orgId: string) => `organizations/${orgId}/work_assessments`;
const REVIEW_CANCELLATION_REASONS = ['repeat', 'not_required', 'already_resolved', 'invalid_request', 'other'] as const;
const WO_RE = /^WO\d{8}(?:_[1-9]\d{0,8})?$/;
const PHOTO_RE = /^organizations\/[A-Za-z0-9_-]{1,120}\/mnt\/wr_photos\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9]{12}\.(jpg|png)$/;
const ASSESSMENT_PHOTO_RE=/^organizations\/[A-Za-z0-9_-]{1,120}\/mnt\/assessment_photos\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9]{12}\.(jpg|png|pdf)$/;
/** A reused library task is unchanged when it equals the approved template, ignoring its ASSMTASK reference. */
const sameTemplate=(template:unknown,task:unknown)=>{
    const strip=(x:unknown)=>{const {code:_c,templateStatus:_s,...rest}=(isObj(x)?x:{}) as Record<string,unknown>;return JSON.stringify(rest);};
    return strip(template)===strip(task);
};
/** Every photo or document path referenced by an assessment (spares and services). */
const assessmentFiles=(tasks:unknown)=>objs(tasks).flatMap(t=>[...strs(t.attachments),...objs(t.spares).flatMap(sp=>[str(sp.photoPath),...strs(sp.attachments)]),...objs(t.services).flatMap(sv=>strs(sv.attachments))]).filter(Boolean);
const wrCol = (orgId: string) => `organizations/${orgId}/work_requests`;
const woCol = (orgId: string) => `organizations/${orgId}/work_orders`;

/** True once the legal entity above this unit is live in finance: spares must then come through a goods issue. */
async function financeLiveFor(orgId: string, nodeId: string): Promise<boolean> {
    let cur = nodeId;
    for (let i = 0; i < 12 && cur; i++) {
        const n = await getDoc(`organizations/${orgId}/structure/${cur}`);
        if (!n) return false;
        if (str(n.data.level) === 'legal_entity') {
            const f = await getDoc(`organizations/${orgId}/fin_entities/${n.id}`);
            return !!f && !!str(f.data.status) && str(f.data.status) !== 'not_live';
        }
        cur = str(n.data.parentId);
    }
    return false;
}
const LOCATION_LEVELS = ['group', 'legal_entity', 'site', 'department', 'cost_center', 'work_center', 'equipment', 'assembly'];

const HAZARDS = ['Working at height', 'Confined space', 'Hot work', 'Electrical work and isolation', 'Lifting operations', 'Excavation', 'Hazardous substances', 'Pressure systems', 'Rotating machinery', 'Hot surfaces or steam', 'Noise', 'Manual handling'];
const PERMITS = ['Permit to work', 'Lock-out / tag-out (LOTO)', 'Hot work permit', 'Confined space entry permit', 'Work at height permit', 'Electrical isolation permit', 'Excavation permit', 'Lifting plan'];
const PPE = ['Safety helmet', 'Safety footwear', 'High-visibility clothing', 'Gloves', 'Eye protection', 'Face shield', 'Hearing protection', 'Respiratory protection', 'Fall arrest harness', 'Arc flash suit', 'Chemical suit'];

interface ListItem {
    code: string;
    label: string;
    color: string;
}
interface ListGroup extends ListItem {
    items: ListItem[];
}

// ----- Helpers -----

function requireMnt(ctx: OrgContext) {
    const map = isObj(ctx.org.data.modules) ? ctx.org.data.modules : {};
    if (map.MNT !== true) throw new HttpError(403, 'Maintenance Management (MNT) is not enabled for your organization. Adopt and enable it under Modules.');
}

function need(ctx: OrgContext, perm: string, path: string[], scope: Scope) {
    if (!canAt(ctx, perm, path, scope)) throw new HttpError(403, 'You do not have permission to do this here. Ask for the job role or security role that includes it.');
}

function rec(ctx: OrgContext, action: string, target: string, details = '') {
    return audit([{ category: 'maintenance', action, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details, orgId: ctx.orgId }]);
}

const requireConfiguredMaintenanceRole = requireMaintenanceRole;

/** Independence (maker-checker) holds, or the platform testing override relaxes it for this request (audited). */
const independent = (ctx: OrgContext, holds: boolean, rule: string) => holds || bypass(ctx, rule);
/** Assessment review prerequisites; the testing override relaxes only the reviewer-independence part. */
function reviewIssue(ctx: OrgContext, record: Obj): string {
    // Apply request-field completeness to WR approval; direct WO re-assessments retain their own gates.
    const header=WR_RE.test(str(record.code))||record.executionMode==='confirmed_request'?assessmentHeaderIssue(record):'';
    if(header)return header;
    const issue = reviewAssessmentPrerequisites(record as never, ctx.uid);
    if (!issue || ctx.testMode !== true) return issue;
    const relaxed = reviewAssessmentPrerequisites(record as never, `test-mode-${ctx.uid}`);
    if (relaxed !== issue) bypass(ctx, 'mnt.assessment.review_independence');
    return relaxed;
}

function displayName(ctx: OrgContext) {
    return `${str(ctx.me.data.firstName)} ${str(ctx.me.data.lastName)}`.trim() || ctx.actor.email;
}

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Plain[]).filter(isObj) : []);
const object = (v: unknown): Obj => (isObj(v) ? v : {});
const numIn = (v: unknown, min: number, max: number, label: string): number => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${label} must be between ${min} and ${max}.`);
    return Math.round(n * 100) / 100;
};
const clean = (v: unknown, max: number) => str(v).trim().replace(/\s+/g, ' ').slice(0, max);

function history(doc: Doc | null, ctx: OrgContext, action: string, note = ''): Plain[] {
    const prev = doc && Array.isArray(doc.data.history) ? (doc.data.history as Plain[]) : [];
    return [...prev, { at: nowIso(), uid: ctx.uid, name: displayName(ctx), action, note: note.slice(0, 500) }];
}

function confirmCode(ctx: OrgContext, doc: Doc) {
    if (str(ctx.body.confirm) !== doc.id) throw new HttpError(400, `Type ${doc.id} to confirm.`);
}

// ----- Lists (MEMS module lists, falling back to the shipped defaults) -----

async function rawList(key: string): Promise<Obj[]> {
    const doc = await getDoc(`module_workspaces/MNT/metadata/${key}`);
    const fromDb = Array.isArray(doc?.data.items) ? (doc?.data.items as Plain[]).filter(isObj) : [];
    if (fromDb.length) return fromDb;
    const def = (DEFAULT_MODULE_METADATA.MNT ?? []).find((l) => l.key === key);
    return (def?.items ?? []) as unknown as Obj[];
}

function flat(items: Obj[]): ListItem[] {
    return items.filter((i) => i.active !== false && i.selectable !== false).map((i) => ({ code: str(i.code), label: str(i.label), color: str(i.color) }));
}

/** Only a registered active maintenance type may override the WO's primary strategy. */
async function verifiedTaskMaintenanceTypes(tasks:AssessedTask[]):Promise<AssessedTask[]>{
    const available=new Map(flat(await rawList('maintenanceTypes')).filter(v=>v.code!==BREAK_IN_TYPE.code).map(v=>[v.code,v.label]));
    return tasks.map(task=>{
        const code=str(task.maintenanceTypeCode);
        if(!code)return task;
        const label=available.get(code);
        if(!label)throw new HttpError(400,'Maintenance type '+code+' is not enabled in the maintenance reference registry.');
        return {...task,maintenanceTypeCode:code,maintenanceTypeLabel:label};
    });
}

function grouped(items: Obj[]): ListGroup[] {
    const active = items.filter((i) => i.active !== false);
    const heads = active.filter((i) => i.selectable === false || !str(i.category));
    const groups: ListGroup[] = heads.map((h) => ({ code: str(h.code), label: str(h.label), color: str(h.color), items: [] }));
    const byCode = new Map(groups.map((g) => [g.code, g]));
    const loose: ListItem[] = [];
    for (const i of active) {
        if (i.selectable === false) continue;
        const g = byCode.get(str(i.category));
        const item = { code: str(i.code), label: str(i.label), color: str(i.color) };
        if (g) g.items.push(item);
        else if (!byCode.has(str(i.code))) loose.push(item);
    }
    for (const g of groups) if (!g.items.length) g.items.push({ code: g.code, label: g.label, color: g.color });
    if (loose.length) groups.push({ code: 'OTHER', label: 'Other', color: '', items: loose });
    return groups;
}

async function lists() {
    const keys = ['workRequestSources', 'riskLevels', 'impacts', 'failureModes', 'maintenanceTypes', 'workTypes', 'workPriorities', 'disciplines', 'rootCauses', 'solutionTypes', 'workOutcomes', 'verificationTypes', 'downtimeClasses', 'resourceTypes', 'executionLocations'];
    const [sources, risk, impacts, failure, mtypes, wtypes, prio, disc, causes, solutions, outcomes, verif, downtime, resources, locations] = await Promise.all(keys.map(rawList));
    return {
        sources: grouped(sources),
        criticality: flat(risk),
        impacts: grouped(impacts),
        failureModes: grouped(failure),
        maintenanceTypes: flat(mtypes).filter(x=>x.code!==BREAK_IN_TYPE.code),
        workTypes: flat(wtypes),
        priorities: flat(prio),
        disciplines: flat(disc),
        rootCauses: grouped(causes),
        solutions: grouped(solutions),
        outcomes: flat(outcomes),
        verificationTypes: flat(verif),
        downtimeClasses: flat(downtime),
        resourceTypes: flat(resources),
        executionLocations: flat(locations),
        hazards: HAZARDS,
        permits: PERMITS,
        ppe: PPE,
    };
}
type Lists = Awaited<ReturnType<typeof lists>>;
async function validateAdoptedGovernanceConditions(policy:ReturnType<typeof validateMaintenanceGovernance>){
 const master=await lists(),codes={maintenanceType:new Set(master.maintenanceTypes.map(x=>x.code)),priority:new Set(master.priorities.map(x=>x.code)),criticality:new Set(master.criticality.map(x=>x.code))};
 for(const rule of [policy.workOrder,policy.technicalClosure])if(rule.enabled)for(const condition of rule.conditions)if(condition.field==='maintenanceType'||condition.field==='priority'||condition.field==='criticality'){if(!codes[condition.field].has(String(condition.value)))throw new HttpError(400,'Select an active adopted '+condition.field+' code: '+String(condition.value));}
}

function findIn(groups: ListGroup[], code: string): (ListItem & { group: string }) | null {
    for (const g of groups) for (const i of g.items) if (i.code === code) return { ...i, group: g.label };
    return null;
}
function pick(list: ListItem[], code: string, label: string, required = true): ListItem | null {
    if (!code) {
        if (required) throw new HttpError(400, `Choose the ${label}.`);
        return null;
    }
    const item = list.find((i) => i.code === code);
    if (!item) throw new HttpError(400, `Choose the ${label} from the list.`);
    return item;
}
function pickGrouped(groups: ListGroup[], code: string, label: string, required = true) {
    if (!code) {
        if (required) throw new HttpError(400, `Choose the ${label}.`);
        return null;
    }
    const item = findIn(groups, code);
    if (!item) throw new HttpError(400, `Choose the ${label} from the list.`);
    return item;
}

// ----- Locations -----

async function lineage(orgId: string, id: string): Promise<Doc[]> {
    const out: Doc[] = [];
    let current = id;
    for (let i = 0; i < 14 && current && current !== 'root'; i++) {
        const doc = await getDoc(`${col(orgId)}/${current}`);
        if (!doc) break;
        out.unshift(doc);
        current = str(doc.data.parentId);
    }
    return out;
}

/** Equipment-level nodes a defect can be reported against when the assembly is not known yet. */
const UNIT_LEVELS = ['work_center', 'equipment'];
/**
 * The place a work request is raised against: an assembly (preferred) or, at the least, its equipment. The person
 * must hold the permission at that place. Returns assembly = null when only the equipment is known.
 */
async function assemblyContext(ctx: OrgContext, assemblyId: string, perm: string, allowEquipment = false) {
    if (!ID_RE.test(assemblyId)) throw new HttpError(400, allowEquipment ? 'Choose the equipment or the assembly.' : 'Choose an assembly.');
    const scope = await scopeOf(ctx);
    const docs = await lineage(ctx.orgId, assemblyId);
    const node = docs[docs.length - 1];
    const level = str(node?.data.level);
    const atEquipment = allowEquipment && UNIT_LEVELS.includes(level);
    if (!node || node.id !== assemblyId || (level !== 'assembly' && !atEquipment)) throw new HttpError(400, allowEquipment ? 'Choose the equipment or the assembly.' : 'Choose an assembly.');
    if (str(node.data.status) === 'inactive') throw new HttpError(400, atEquipment ? 'This equipment is inactive.' : 'This assembly is inactive.');
    const assembly = atEquipment ? null : node;
    const pathIds = docs.map((d) => d.id);
    need(ctx, perm, pathIds, scope);
    const unit = docs.find((d) => ['work_center', 'equipment'].includes(str(d.data.level))) ?? null;
    const costCenter = docs.find((d) => str(d.data.level) === 'cost_center') ?? null;
    const site = docs.find((d) => str(d.data.level) === 'site') ?? null;
    const unitAttrs: Obj = unit && isObj(unit.data.attributes) ? unit.data.attributes : {};
    const linkedTag = str(unitAttrs.assetTag);
    // Equipment/Asset Management owns this one-to-one relationship.
    // Never offer other site/cost-centre assets on a maintenance request.
    const assetDocs=await listDocs(`organizations/${ctx.orgId}/assets`);
    let resolvedTag='';
    try {
        resolvedTag=resolveMaintenanceEquipmentAsset(unit?.id??'',linkedTag,
            assetDocs.map(d=>({id:d.id,status:str(d.data.status),workCenterId:str(d.data.workCenterId)})));
    } catch (e) { throw new HttpError(409,e instanceof Error?e.message:'The equipment asset mapping is invalid.'); }
    const linkedAsset=assetDocs.find(d=>d.id===resolvedTag);
    if(!linkedAsset)throw new HttpError(409,'The mapped asset is missing. Verify the asset in Asset Management.');
    const mappedSiteId=str(linkedAsset.data.siteId);
    if(mappedSiteId&&site&&mappedSiteId!==site.id)
        throw new HttpError(409,'The linked asset belongs to a different site. Repair the equipment-to-asset link.');
    const asset=(d:Doc)=>({tag:d.id,name:str(d.data.name),className:str(d.data.className),
        classCode:str(d.data.classCode),status:str(d.data.status),linked:true});
    return {
        assembly: assembly ? { id: assembly.id, code: str(assembly.data.code), name: str(assembly.data.name) } : null,
        unit: unit ? { id: unit.id, code: str(unit.data.code), name: str(unit.data.name), equipmentClass: str(unitAttrs.equipmentClass), equipmentClassName: str(unitAttrs.equipmentClassName) } : null,
        costCenter: costCenter ? { id: costCenter.id, code: str(costCenter.data.code), name: str(costCenter.data.name) } : null,
        site: site ? { id: site.id, code: str(site.data.code), name: str(site.data.name) } : null,
        path: docs.map((d) => ({ id: d.id, level: str(d.data.level), code: str(d.data.code), name: str(d.data.name) })),
        assets: [asset(linkedAsset)],
        linkedTag: resolvedTag,
        defaultAssetTag: resolvedTag,
    };
}
type Place = Awaited<ReturnType<typeof assemblyContext>>;

function placeFields(place: Place, assetTag: string) {
    const mappedTag=place.defaultAssetTag;
    if(assetTag&&assetTag!==mappedTag)
        throw new HttpError(409,'The selected asset differs from the equipment link. Refresh the request or fix the mapping in Asset Management.');
    const asset=place.assets.find(a=>a.tag===mappedTag&&a.linked);
    if(!asset)throw new HttpError(409,'The equipment has no valid linked asset. Fix the mapping in Asset Management.');
    return {
        assemblyId: place.assembly?.id ?? '',
        assemblyCode: place.assembly?.code ?? '',
        assemblyName: place.assembly?.name ?? '',
        unitId: place.unit?.id ?? '',
        unitCode: place.unit?.code ?? '',
        unitName: place.unit?.name ?? '',
        costCenterId: place.costCenter?.id ?? '',
        costCenterCode: place.costCenter?.code ?? '',
        costCenterName: place.costCenter?.name ?? '',
        siteId: place.site?.id ?? '',
        siteCode: place.site?.code ?? '',
        siteName: place.site?.name ?? '',
        path: place.path.map((p) => p.id),
        assetTag: asset.tag,
        assetName: asset.name,
        assetClass: asset.className,
    };
}

const pathOf = (doc: Doc) => strs(doc.data.path);

// ----- Work request -----

const WR_STATUS: Record<string, string> = {
    created: 'Created',
    to_be_assessed: 'To Be Assessed',
    submitted: 'Submitted',
    under_review: 'Under review',
    approval_pending: 'Awaiting work request approval',
    returned: 'Returned for information',
    declined: 'Declined',
    cancelled: 'Cancelled',
    confirmed: 'Confirmed · Work Order created',
    converted: 'Converted to work order',
    closure_pending: 'Historical closure pending',
    closed: 'Closed at review',
};
const wrStatus = (doc: Doc) => {
    const s = str(doc.data.status);
    return s === 'approved' ? 'submitted' : s === 'rejected' ? 'declined' : s;
};

function locationOut(d: Obj) {
    return {
        assemblyId: str(d.assemblyId),
        assemblyCode: str(d.assemblyCode),
        assemblyName: str(d.assemblyName),
        unitCode: str(d.unitCode),
        unitName: str(d.unitName),
        costCenterCode: str(d.costCenterCode),
        costCenterName: str(d.costCenterName),
        siteCode: str(d.siteCode),
        siteName: str(d.siteName),
        assetTag: str(d.assetTag),
        assetName: str(d.assetName),
        assetClass: str(d.assetClass),
    };
}

function wrOut(doc: Doc) {
    const d = doc.data;
    const status = wrStatus(doc);
    return {
        code: doc.id,
        title: str(d.title),
        status,
        statusLabel: WR_STATUS[status] ?? status,
        ...locationOut(d),
        sourceLabel: str(d.sourceLabel),
        sourceGroup: str(d.sourceGroup),
        criticalityCode: str(d.criticalityCode),
        criticalityLabel: str(d.criticalityLabel),
        criticalityColor: str(d.criticalityColor),
        impactLabels: objs(d.impacts).map((i) => str(i.label)),
        photoCount: objs(d.photos).length,
        priorityCode: str(d.priorityCode),priorityLabel: str(d.priorityLabel),
        maintenanceCategoryCode: str(d.maintenanceCategoryCode),
        maintenanceCategoryLabel: str(d.maintenanceCategoryLabel),
        maintenanceSubcategoryCode: str(d.maintenanceSubcategoryCode),
        maintenanceSubcategoryLabel: str(d.maintenanceSubcategoryLabel),
        maintenanceTypeLabel: str(d.maintenanceTypeLabel),
        requestedBy: str(d.requestedBy),
        requestedByName: str(d.requestedByName),
        requestedAt: str(d.requestedAt),
        reviewerName: str(d.reviewerName) || str(d.reviewAssignedName),
        reviewerUid: str(d.reviewerUid),
        assessmentCode: str(d.assessmentCode),
        reviewProcessVersion: Number(d.reviewProcessVersion) || 1,
        assessmentReviewStatus: str((isObj(d.assessmentReview)?d.assessmentReview:{}).status) || 'pending',
        woCode: str(d.woCode),woCodes:strs(d.woCodes).length?strs(d.woCodes):str(d.woCode)?[str(d.woCode)]:[],
        updatedAt: str(d.updatedAt),
    };
}

/**
 * What the requester reports. Only the place is required to raise a request; title, description, source, impacts,
 * criticality are reported or assessed separately. Failure mode is classified in Work Assessment,
 * never on the work request. Existing request fields are preserved for historic records.
 */
const MAX_IMPACTS = 5;
async function readFinding(l: Lists, b: Record<string, unknown>) {
    const title = clean(b.title, 120);
    const description = str(b.description).trim().slice(0, 2000);
    if (title && title.length < 3) throw new HttpError(400, 'A title needs at least 3 characters.');
    const source = str(b.sourceCode) ? pickGrouped(l.sources, str(b.sourceCode), 'source of the finding')! : null;
    const crit = str(b.criticalityCode) ? pick(l.criticality, str(b.criticalityCode), 'criticality') : null;
    const impactCodes = [...new Set(strs(b.impactCodes))];
    if (impactCodes.length > MAX_IMPACTS) throw new HttpError(400, `Choose up to ${MAX_IMPACTS} impacts.`);
    const impacts = impactCodes.map((c) => findIn(l.impacts, c));
    if (impacts.some((i) => !i)) throw new HttpError(400, 'Choose impacts from the list.');
    return {
        title,
        description,
        sourceCode: source?.code ?? '',
        sourceLabel: source?.label ?? '',
        sourceGroup: source?.group ?? '',
        ...(crit ? { criticalityCode: crit.code, criticalityLabel: crit.label, criticalityColor: crit.color } : {}),
        impacts: impacts.map((i) => ({ code: i!.code, label: i!.label, group: i!.group })),
    };
}
/**
 * The assessment header: technical evaluation, nature (failure mode), severity (risk level / criticality), solution
 * categories and maintenance type (the list Finance's GL account rules use). Requests assessed under the earlier
 * header (maintenance type, work type, priority, discipline) stay valid.
 */
export function technicalClassificationIssue(d:Obj):string {
    if(d.executionMode!=='confirmed_request'||d.source==='preventive_maintenance')return '';
    if(d.failureDiagnosticsRequired===true&&!str(object(d.failureDiagnostics).releaseId))return 'Complete and save the failure indications, diagnostic evidence and failure mode before Tasks and Requirements.';
    const target=expectedDates(d);
    if(!str(d.assessedAt)||isObj(object(d.assessmentDraft).header)||str(d.technicalEvaluation).trim().length<20||!str(d.natureCode)||!str(d.criticalityCode)||!str(d.severitySetBy)||!objs(d.solutions).length||!str(d.maintenanceTypeCode)||!target.expectedStart||!target.expectedEnd||target.expectedEnd<target.expectedStart)return 'Complete and save Technical Classification, including expected dates, before Tasks and Requirements.';
    return '';
}
export function assessmentHeaderIssue(d: Obj): string {
    const legacy = !!(str(d.maintenanceTypeCode) && str(d.workTypeCode) && str(d.priorityCode) && str(d.disciplineCode));
    const missing = [
        str(d.title) && d.titleAuto !== true ? '' : 'short title',
        str(d.description).length >= 10 ? '' : 'finding description (10+ characters)',
        str(d.sourceCode) ? '' : 'source of finding',
        objs(d.impacts).length ? '' : 'impact (at least one)',
        ...(legacy ? [] : [
        str(d.technicalEvaluation).length >= 20 ? '' : 'technical evaluation',
        str(d.natureCode) ? '' : 'nature',
        str(d.criticalityCode) && str(d.severitySetBy) ? '' : 'severity',
        objs(d.solutions).length ? '' : 'solution categories',
        str(d.maintenanceTypeCode) ? '' : 'maintenance type',
        ]),
    ].filter(Boolean);
    return missing.length ? `Complete the assessment: ${missing.join(', ')}.` : '';
}
/** Title shown in lists when the requester gave none; review or assessment may replace it. */
const autoTitle = (loc: { assemblyName: string; unitName: string }) => `Defect on ${loc.assemblyName || loc.unitName || 'equipment'}`.slice(0, 120);

function readPhotos(ctx: OrgContext, raw: unknown, existing: string[] = []) {
    const photos = [...new Set(strs(raw))];
    const prefix = `organizations/${ctx.orgId}/mnt/wr_photos/`;
    for (const p of photos) {
        if (existing.includes(p)) continue;
        if (!PHOTO_RE.test(p) || !p.startsWith(`${prefix}${ctx.uid}/`)) throw new HttpError(400, 'One of the photos is not valid. Take it again.');
    }
    return photos;
}

async function getWr(ctx: OrgContext, code: string): Promise<Doc> {
    if (!WR_RE.test(code)) throw new HttpError(400, 'Invalid work request number.');
    const doc = await getDoc(`${wrCol(ctx.orgId)}/${code}`);
    if (!doc) throw new HttpError(404, 'Work request not found.');
    return doc;
}

function assessmentHasStarted(d: Obj): boolean {
    return !!str(d.assessedAt) || !!str(d.assessmentTasksAt) || objs(d.assessmentTasks).length > 0
        || !!str(d.assessedBy) || !!str(d.assessmentTasksBy) || isObj(d.assessmentReview);
}

const WR_REVIEW_GATE = 'MNT.WR.REVIEW';
function reviewRoleOf(ctx:OrgContext,settings: Doc | null | undefined,path:string[]): string {
    return configuredMaintenanceRole(ctx,WR_REVIEW_GATE,path,settings?.data.approverRoles);
}
function holdsReviewRole(user: Doc, role: string, path: string[]): boolean {
    const today = nowIso().slice(0,10);
    return !!role && str(user.data.status) !== 'disabled' && objs(user.data.assignments).some(a =>
        str(a.positionCode) === role && path.includes(str(a.nodeId))
        && (!str(a.startsOn) || str(a.startsOn) <= today)
        && (!str(a.endsOn) || str(a.endsOn) >= today));
}
function eligibleReview(ctx: OrgContext, doc: Doc, scope: Scope, role: string): boolean {
    return (workGroupGateAllowed(ctx.workGroupPolicy,WR_REVIEW_GATE,pathOf(doc)) ?? holdsReviewRole(ctx.me, role, pathOf(doc)))
        && canAt(ctx, P.WR_review, pathOf(doc), scope)
        && canAt(ctx, P.view, pathOf(doc), scope);
}
/** Named assignment only when the workflow has one eligible holder; otherwise the
 * eligible role queue is claimed atomically by its first reviewer. */
async function automaticWrReviewer(ctx: OrgContext, role: string, path: string[]) {
    if (!role) return null;
    const group=groupAt(ctx.workGroupPolicy,path);
    if(group){const data=await responsibilityData(ctx);const route=responsibilityFor(data,{path,status:'created',requestedBy:ctx.uid},'wr');return route.responsibility.uid?data.users.get(route.responsibility.uid)||null:null;}
    const groupIds=group?new Set(Object.values(group.members).flatMap(ms=>ms.map(m=>m.uid))):null;
    const candidates = (await orgUsers(ctx.orgId)).filter(u => (groupIds?groupIds.has(u.id):holdsReviewRole(u, role, path)));
    const eligible = [];
    for (const user of candidates) {
        const storedRole = str(user.data.role);
        const securityRole = storedRole === 'org_admin' ? 'org_super_admin' : storedRole || 'org_user';
        const access = await effectiveAccess(ctx.orgId, securityRole, user, ctx.org.data.modules);
        const candidate = { ...ctx, me: user, uid: user.id, role: securityRole, ...access, testMode: false };
        const scope = await scopeOf(candidate);
        if ((workGroupGateAllowed(candidate.workGroupPolicy,WR_REVIEW_GATE,path)??holdsReviewRole(user,role,path)) && canAt(candidate,P.WR_review,path,scope) && canAt(candidate,P.view,path,scope)) eligible.push(user);
    }
    return eligible.length === 1 ? eligible[0] : null;
}
function wrCan(ctx: OrgContext, doc: Doc, scope: Scope, reviewRole = '') {
    const status = wrStatus(doc);
    const path = pathOf(doc);
    const mine = str(doc.data.requestedBy) === ctx.uid;
    const assessmentStarted = assessmentHasStarted(doc.data);
    const testing = ctx.role === 'org_super_admin' && ctx.testMode === true;
    const workflowEligible = eligibleReview(ctx, doc, scope, reviewRole) || testing;
    const liveAssessmentRole=groupGateRole(ctx.workGroupPolicy,'MNT.ASSESS.REVIEW',path);
    const approved=liveAssessmentRole===null?assessmentReviewCurrent(doc.data):!!liveAssessmentRole&&assessmentReviewCurrent(doc.data,liveAssessmentRole);
    const assigned = str(doc.data.reviewerUid);
    const workflowNamed = doc.data.reviewAssignmentSource === 'workflow' && str(doc.data.reviewRoleCode) === reviewRole;
    const ownAuthorized=mine&&workflowEligible;
    const reviewerAuthorized=workflowEligible&&(testing||assigned===ctx.uid||ownAuthorized);
    const at = (perm: string) => canAt(ctx, perm, path, scope);
    const gate=(code:string)=>workGroupGateAllowed(ctx.workGroupPolicy,code,path)!==false||(testing&&bypass(ctx,'mnt.work_group.gate.'+code));
    return {
        view: mine || at(P.view),
        edit: !str(doc.data.woCode)&&!assessmentStarted&&((mine&&['created','submitted','under_review','returned'].includes(status)&&at(P.WR_edit))||(['created','submitted','under_review','returned'].includes(status)&&Number(doc.data.reviewProcessVersion)>=2&&at(P.WR_edit)&&(reviewerAuthorized||workflowEligible&&!assigned))),
        resubmit: mine && status === 'returned' && !assessmentStarted && at(P.WR_edit),
        cancel: mine && ['created', 'submitted', 'under_review', 'returned'].includes(status) && !assessmentStarted && at(P.WR_cancel),
        startReview: status === 'created' ? workflowEligible && (testing || ownAuthorized || !workflowNamed || !assigned || assigned === ctx.uid)
            : status === 'submitted' && at(P.WR_review) && gate('MNT.WR.REVIEW'),
        reviewCancel: status === 'under_review' && Number(doc.data.reviewProcessVersion) === 2
            && reviewerAuthorized,
        toAssessment: (status === 'under_review' && reviewerAuthorized || status==='approval_pending'&&workflowEligible) && Number(doc.data.reviewProcessVersion) >= 2 && !str(doc.data.woCode),
        assess: ['under_review', 'to_be_assessed'].includes(status) && (status !== 'under_review' || Number(doc.data.reviewProcessVersion) < 2)
            && at(P.assessment_edit) && gate('MNT.WR.ASSESS') && !str(doc.data.woCode) && !approved,
        return: status === 'under_review' && Number(doc.data.reviewProcessVersion) < 2 && !assessmentStarted && at(P.WR_return),
        decline: status === 'under_review' && Number(doc.data.reviewProcessVersion) < 2 && at(P.WR_decline),
        // Legacy compatibility only for records created before the dedicated assessment flow.
        enrich: Number(doc.data.reviewProcessVersion) < 2 && ['submitted', 'under_review'].includes(status) && (at(P.WR_review) || at(P.assessment_edit)) && !assessmentReviewCurrent(doc.data),
        close: ['submitted', 'under_review','returned'].includes(status) && !str(doc.data.woCode) && gate('MNT.WR.CLOSE') && (Number(doc.data.reviewProcessVersion) >= 2 ? at(P.WR_review) : at(P.WR_close))
           
            && (Number(doc.data.reviewProcessVersion) < 2 || (['under_review','returned'].includes(status) && (testing || ownAuthorized || assigned === ctx.uid || status==='returned'&&!assigned) && workflowEligible))
            && !assessmentReviewCurrent(doc.data),
        confirmClosure: status === 'closure_pending' && (at(P.WR_close)||at(P.WR_review)),
        reviewAssessment: ['under_review', 'to_be_assessed'].includes(status) && (status !== 'under_review' || Number(doc.data.reviewProcessVersion) < 2)
            && !str(doc.data.woCode) && at(P.assessment_review) && gate('MNT.ASSESS.REVIEW'),
        convert: ['under_review', 'to_be_assessed'].includes(status) && (status !== 'under_review' || Number(doc.data.reviewProcessVersion) < 2)
            && !str(doc.data.woCode) && at(P.WR_convert) && gate('MNT.WR.CONVERT') && approved,
        approveRequest: false,
        ownRequest: mine,
    };
}

// ----- Work order -----

const WO_STATUS: Record<string, string> = {
    planning: 'In planning',
    plan_ready: 'Plan ready for release',
    released: 'Ready – awaiting a window',
    scheduled: 'Scheduled',
    in_progress: 'In progress',
    completed: 'Completed - to verify',
    verified: 'Verified - to close',
    closed: 'Closed',
    cancelled: 'Cancelled',
};

interface Task {
    id: string;
    description: string;
    disciplineCode: string;
    disciplineLabel: string;
    resourceTypeCode: string;
    resourceTypeLabel: string;
    persons: number;
    hours: number;
    rate: number;
}
interface Spare {
    id: string;
    source: string;
    catalogCode: string;
    description: string;
    qty: number;
    uom: string;
    unitCost: number;
}
interface Service {
    id: string;
    catalogCode: string;
    description: string;
    cost: number;
}

function estimate(d: Obj) {
    const tasks = objs(d.assessmentTasks).length?objs(d.assessmentTasks):objs(d.tasks);
    const spares = objs(d.spares);
    const services = objs(d.services);
    const labourHours = tasks.reduce((s, t) => s + (Number(t.persons) || 0) * (Number(t.hours) || 0), 0);
    const labour = tasks.reduce((s, t) => s + (Number(t.persons) || 0) * (Number(t.hours) || 0) * (Number(t.rate) || 0), 0);
    // New work assessments own resources within each task. Old work orders still
    // use flat spares/services, so preserve both representations without double counting.
    const taskSpares = tasks.flatMap(t => objs(t.spares));
    const taskServices = tasks.flatMap(t => objs(t.services));
    const sparesCost = (taskSpares.length ? taskSpares : spares).reduce((n, x) => n + (Number(x.qty) || 0) * (Number(x.unitCost) || 0), 0);
    const servicesCost = (taskServices.length ? taskServices : services).reduce((n, x) => n + (Number(x.expectedCost??x.cost) || 0), 0);
    const r = (n: number) => Math.round(n * 100) / 100;
    return { labourHours: r(labourHours), labour: r(labour), spares: r(sparesCost), services: r(servicesCost), total: r(labour + sparesCost + servicesCost) };
}

function actuals(d: Obj) {
    if(objs(d.assessmentTasks).length){const tasks=objs(d.assessmentTasks),execution=isObj(d.taskExecution)?d.taskExecution:{},planning=isObj(d.taskPlanning)?d.taskPlanning:{};let labourHours=0,labour=0,spares=0,services=0;for(const t of tasks){const e=isObj(execution[str(t.id)])?execution[str(t.id)] as Obj:{},feedback=isObj(e.feedback)?e.feedback:{};const h=Number(feedback.actualHours)||0;labourHours+=h;labour+=h*(Number(t.rate)||0);spares+=objs(e.consumption).reduce((n,c)=>n+(Number(c.consumed)||0)*(Number(c.unitCost)||0),0);const p=isObj(planning[str(t.id)])?planning[str(t.id)] as Obj:{};services+=objs(t.services).reduce((n,s)=>n+(Number(isObj(p[str(s.id)])?(p[str(s.id)] as Obj).cost:0)||0),0);}return {labourHours,labour,spares,services,total:labour+spares+services};}
    const logs = objs(d.timeLogs);
    const used = objs(d.sparesUsed);
    const est = estimate(d);
    const hours = logs.reduce((s, l) => s + (Number(l.hours) || 0), 0);
    const rate = est.labourHours ? est.labour / est.labourHours : 0;
    const spares = used.reduce((s, u) => s + (Number(u.qty) || 0) * (Number(u.unitCost) || 0), 0);
    const r = (n: number) => Math.round(n * 100) / 100;
    return { labourHours: r(hours), labour: r(hours * rate), spares: r(spares), services: est.services, total: r(hours * rate + spares + est.services) };
}

const isHighRisk = (d: Obj, l: Lists) => {
    const safety = isObj(d.safety) ? d.safety : {};
    const top = l.criticality.slice(0, 2).map((c) => c.code);
    return strs(safety.permits).length > 0 || top.includes(str(safety.riskCode));
};

function woOut(doc: Doc) {
    const d = doc.data;
    const status = str(d.status);
    return {
        code: doc.id,
        title: str(d.title),
        status,
        statusLabel: str(d.workflowLabel)||(isRequestClosureOrder(d)&&status==='in_progress'?'Work completed · awaiting feedback':WO_STATUS[status] ?? status),
        workflowCode:str(d.workflowCode),workflowStatusCode:shortWorkOrderStatus(str(d.workflowCode)),workflowSince:str(d.workflowSince),workflowReason:str(d.workflowReason),readinessPct:typeof object(d.readinessSnapshot).readinessPct==='number'?object(d.readinessSnapshot).readinessPct as number:null,readinessPhase:str(object(d.readinessSnapshot).phase),readinessDelays:Number(object(d.readinessSnapshot).delays)||0,
        executionMode:str(d.executionMode),conversionClassification:d.conversionClassification===true,solutionDurability:str(d.solutionDurability),solutionScope:str(d.solutionScope),solutionBatchRoot:str(d.solutionBatchRoot),relatedSolutionOrderCodes:strs(d.relatedSolutionOrderCodes),permanentFollowUpCodes:strs(d.permanentFollowUpCodes),
        origin: ['pm_finding','pm_break_in','executed_break_in','request_solution'].includes(str(d.origin))?str(d.origin):str(d.parentWoCode)?'break_in':str(d.wrCode) ? 'request' : 'direct',
        parentWoCode:str(d.parentWoCode),rootWoCode:str(d.rootWoCode),
        wrCode: str(d.wrCode),
        ...locationOut(d),
        criticalityCode: str(d.criticalityCode),
        criticalityLabel: str(d.criticalityLabel),
        criticalityColor: str(d.criticalityColor),
        priorityLabel: str(d.priorityLabel),
        maintenanceCategoryCode: str(d.maintenanceCategoryCode),
        maintenanceCategoryLabel: str(d.maintenanceCategoryLabel),
        maintenanceSubcategoryCode: str(d.maintenanceSubcategoryCode),
        maintenanceSubcategoryLabel: str(d.maintenanceSubcategoryLabel),
        maintenanceTypeLabel: str(d.maintenanceTypeLabel),
        workTypeLabel: str(d.workTypeLabel),
        disciplineLabel: str(d.disciplineLabel),
        plannerName: str(d.plannedByName),
        ...expectedDates(d),expectedDatesLocked:expectedDatesLocked(d),
        scheduledStart: str(d.scheduledStart),
        scheduledEnd: str(d.scheduledEnd),
        assigneeNames: objs(d.assignees).map((a) => str(a.name)),
        estimate: estimate(d),
        createdByName: str(d.createdByName),
        createdAt: str(d.createdAt),
        updatedAt: str(d.updatedAt),
    };
}

async function getWo(ctx: OrgContext, code: string): Promise<Doc> {
    if (!WO_RE.test(code)) throw new HttpError(400, 'Invalid work order number.');
    const doc = await getDoc(`${woCol(ctx.orgId)}/${code}`);
    if (!doc) throw new HttpError(404, 'Work order not found.');
    return doc;
}

function woCan(ctx: OrgContext, doc: Doc, scope: Scope, l: Lists) {
    const d = doc.data;
    const s = str(d.status);
    const path = pathOf(doc);
    const at = (perm: string) => canAt(ctx, perm, path, scope);
    const planner = str(d.plannedBy);
    const workers = new Set([...objs(d.timeLogs).map((t) => str(t.uid)), str(d.completedBy)]);
    const high = isHighRisk(d, l);
    return {
        view: at(P.view)||outsideExecutionAccess(ctx.workGroupPolicy,doc),
        plan: ['planning', 'plan_ready'].includes(s) && at(P.WO_plan),
        safety: ['planning', 'plan_ready'].includes(s) && at(P.WO_safety) && independent(ctx, !(high && planner === ctx.uid), 'mnt.wo.safety_independence'),
        submitPlan: s === 'planning' && at(P.WO_plan),
        release: s === 'plan_ready' && at(P.WO_release) && independent(ctx, planner !== ctx.uid, 'mnt.wo.release_independence'),
        schedule: ['released', 'scheduled'].includes(s) && at(P.WO_schedule),
        start: ['released', 'scheduled'].includes(s) && at(P.WO_execute),
        execute: s === 'in_progress' && at(P.WO_execute),
        verify: false,
        close: !['closed','cancelled'].includes(s) && at(P.WO_close),
        cancel: ['planning', 'plan_ready', 'released', 'scheduled'].includes(s) && at(P.WO_cancel),
        reopen: false,
        highRisk: high,
        isPlanner: planner === ctx.uid,
        didWork: workers.has(ctx.uid),
    };
}

async function createWo(ctx: OrgContext, base: Obj, wrCode: string): Promise<string> {
    const now = nowIso();
    for (let attempt = 0; attempt < 3; attempt++) {
        const n = await nextOrgCounter(ctx.orgId, 'woSeq');
        if (n > 99_999_999) throw new HttpError(400, 'Work order numbering is exhausted.');
        const code = `WO${String(n).padStart(8, '0')}`;
        const data:Obj = {
                ...(base as Record<string, Plain>),
                ...groupFields(ctx.workGroupPolicy,strs(base.path)),
                code,
                wrCode,
                status: 'planning',
                tasks: assessmentTaskSummaries(objs(base.assessmentTasks) as any),
                schemaVersion: 2,
                taskPlanning: {},
                taskExecution: {},
                spares: [],
                services: [],
                tools: '',
                timeLogs: [],
                sparesUsed: [],
                createdBy: ctx.uid,
                createdByName: displayName(ctx),
                createdAt: now,
                updatedAt: now,
                history: history(null, ctx, wrCode ? `Created from ${wrCode}` : 'Created directly'),
        };
        if(wrCode){const request=await getWr(ctx,wrCode);if(!assessmentReviewCurrent(request.data))throw new HttpError(409,'Approved assessment required before conversion.');if(!['under_review','to_be_assessed'].includes(str(request.data.status)))throw new HttpError(409,'The request has already progressed.');await commit([{path:`${woCol(ctx.orgId)}/${code}`,fields:data,exists:false},{path:`${wrCol(ctx.orgId)}/${wrCode}`,fields:{...request.data,...requestTransition(request.data,'converted',now,ctx.uid,displayName(ctx),'legacy_conversion'),analyticsConvertedAt:now,status:str(request.data.status)==='to_be_assessed'?'to_be_assessed':'converted',woCode:code,convertedBy:ctx.uid,convertedByName:displayName(ctx),convertedAt:now,updatedAt:now,history:history(request,ctx,`Converted to ${code}`,code)},updateTime:request.updateTime}]);return code;}
        const created=await writeDoc(`${woCol(ctx.orgId)}/${code}`,data,{exists:false});
        if (created) return code;
    }
    throw new HttpError(409, 'Could not number the work order. Please try again.');
}

/**
 * Number for the order created from a request. A request raised from PM task feedback (issue observed on a check)
 * carries its PM order as parent: its order is a sub-order of that PM order (WO..._n), never a new number.
 */
async function orderNumberFor(ctx:OrgContext,request:Doc):Promise<{code:string;sub:Obj}>{
 const parentCode=str(request.data.parentWoCode);
 const parent=/^WO\d{8}(?:_[1-9]\d{0,8})?$/.test(parentCode)?await getDoc(woCol(ctx.orgId)+'/'+parentCode):null;
 if(parent){
  const next=await nextSubOrderCode(ctx.orgId,parent),origin=isObj(request.data.origin)?request.data.origin:{};
  return {code:next.code,sub:{parentWoCode:parent.id,rootWoCode:next.rootCode,subOrderSequence:next.sequence,origin:str(origin.kind)==='pm_check'?'pm_finding':'request',originTaskId:str(origin.taskId)}};
 }
 const n=await nextOrgCounter(ctx.orgId,'woSeq');
 if(n>99_999_999)throw new HttpError(400,'Work order numbering is exhausted.');
 return {code:'WO'+String(n).padStart(8,'0'),sub:{}};
}

/** Close the request and create exactly one retrospective order in one commit. */
async function closeRequestWithOrder(ctx:OrgContext,request:Doc,closure:Obj,patch:Obj):Promise<string>{
 if(str(request.data.woCode))throw new HttpError(409,'A work order already exists for this request.');
 const minutes=Number(closure.durationMinutes);
 if(!Number.isInteger(minutes)||minutes<=0||closure.noSparesOrServices!==true||!str(closure.dateClosed)||!str(closure.closedBy))
  throw new HttpError(409,'Record the actual completion date, duration, executor and no-spares/no-services declaration.');
 const now=nowIso(),{code,sub}=await orderNumberFor(ctx,request),id='DIRECT_COMPLETION';
 const keys=['assemblyId','assemblyCode','assemblyName','unitId','unitCode','unitName','costCenterId','costCenterCode','costCenterName','siteId','siteCode','siteName','assetTag','assetName','assetClass','title','description','criticalityCode','criticalityLabel','criticalityColor','priorityCode','priorityLabel','disciplineCode','disciplineLabel','maintenanceCategoryCode','maintenanceCategoryLabel','maintenanceSubcategoryCode','maintenanceSubcategoryLabel','requestedBy','requestedByName','requestedAt'];
 const base=Object.fromEntries(keys.map(k=>[k,str(request.data[k])]));
 const path=pathOf(request),group=groupFields(ctx.workGroupPolicy,path);
 const executor={uid:str(closure.closedBy),name:str(closure.closedByName),role:str(closure.closedByRole),positionCode:str(closure.closedByPositionCode)};
 const task={id,title:'Work completed at request review',description:str(closure.description),assemblyId:str(request.data.assemblyId),equipmentId:str(request.data.unitId),maintenanceTypeCode:str(closure.maintenanceTypeCode),maintenanceTypeLabel:str(closure.maintenanceTypeLabel),spares:[],services:[],risk:[]};
 const directCompletion={requestCode:request.id,performedDate:str(closure.dateClosed),durationMinutes:minutes,executor,recordedBy:str(closure.recordedBy)||str(closure.by),recordedByName:str(closure.recordedByName)||str(closure.name),recordedAt:str(closure.recordedAt)||str(closure.at),noSparesOrServices:true,reportedWork:str(closure.description),failureModeCode:str(closure.failureModeCode),failureModeLabel:str(closure.failureModeLabel),causeCode:str(closure.causeCode),causeLabel:str(closure.causeLabel),solutions:objs(closure.solutions)};
 const wo:Obj={...base,...group,...await activeMaintenanceSnapshot(ctx),code,...sub,wrCode:request.id,path,executionMode:'request_closure',directCompletion,...newExpectedDates(str(closure.dateClosed),str(closure.dateClosed)),scheduledStart:str(closure.dateClosed),scheduledEnd:str(closure.dateClosed),status:'completed',completedAt:now,completedBy:executor.uid,completedByName:executor.name,workflowCode:'WO200',workflowLabel:'Awaiting safety sign-off',workflowSince:now,workflowTransitions:[{from:'',to:'WO200',label:'Awaiting safety sign-off',at:now,by:ctx.uid,byName:displayName(ctx),source:'request_closure'}],schemaVersion:2,maintenanceTypeCode:str(closure.maintenanceTypeCode),maintenanceTypeLabel:str(closure.maintenanceTypeLabel),failureModeCode:str(closure.failureModeCode),failureModeLabel:str(closure.failureModeLabel),solutions:objs(closure.solutions),assessmentTasks:[task],tasks:[{id,description:task.description}],taskPlanning:{},taskExecution:{[id]:{status:'completed',performers:[executor.uid],reportedWork:task.description,performedDate:directCompletion.performedDate,actualMinutes:minutes,feedback:{workPerformed:task.description,actualHours:minutes/60,actualMinutes:minutes,services:[],noSparesOrServicesConfirmed:true,source:'work_request'},completedAt:now,completedBy:executor.uid,feedbackRecordedBy:directCompletion.recordedBy,feedbackRecordedAt:directCompletion.recordedAt,reconciled:true,reconciliationMode:'no_resources_confirmed',reconciledAt:now,reconciledBy:ctx.uid,consumption:[],bomUpdated:false}},spares:[],services:[],sparesUsed:[],timeLogs:[{id,uid:executor.uid,name:executor.name,date:directCompletion.performedDate,hours:minutes/60,minutes,note:'Actual work reported on '+request.id}],assignees:[executor],createdBy:ctx.uid,createdByName:displayName(ctx),createdAt:now,updatedAt:now,history:history(null,ctx,'Retrospective work order created from '+request.id,'Work feedback inherited from request; safety sign-off pending. No planning or window created.')};
 const {reviewRoutingChanged:_changed,reviewRoutingPreviousUid:_previous,...requestData}=request.data;
 await commit([{path:woCol(ctx.orgId)+'/'+code,fields:wo,exists:false},{path:wrCol(ctx.orgId)+'/'+request.id,fields:{...requestData,...patch,...group,...requestTransition(request.data,'closed',now,ctx.uid,displayName(ctx),'request_closure'),status:'closed',closedAt:now,closure:{...closure,woCode:code},woCode:code,updatedAt:now,history:history(request,ctx,'Request closed; '+code+' created','Actual work '+minutes+' minutes; formal Work Order closure pending.')},updateTime:request.updateTime}]);
 await rec(ctx,'mnt.wr.closed_at_review',request.id,'Linked '+code+'; '+minutes+' minutes; '+executor.name);
 await rec(ctx,'mnt.wo.created_from_closure',code,'From '+request.id+'; no spares or services declared; planning and window not applicable.');
 return code;
}

/** Confirmation creates the order before any assessment or planning. */
async function confirmRequestWithOrder(ctx:OrgContext,request:Doc,note:string,maintenanceType:ListItem):Promise<string>{
 const cycle=await getMaintenanceCycle(ctx);
 const now=nowIso(),{code,sub}=await orderNumberFor(ctx,request);
 const path=pathOf(request),group=groupFields(ctx.workGroupPolicy,path);
 const keys=['assemblyId','assemblyCode','assemblyName','unitId','unitCode','unitName','costCenterId','costCenterCode','costCenterName','siteId','siteCode','siteName','assetTag','assetName','assetClass','title','description','criticalityCode','criticalityLabel','criticalityColor','priorityCode','priorityLabel','disciplineCode','disciplineLabel','maintenanceCategoryCode','maintenanceCategoryLabel','maintenanceSubcategoryCode','maintenanceSubcategoryLabel','requestedBy','requestedByName','requestedAt','sourceCode','sourceLabel','sourceGroup'];
 const base=Object.fromEntries(keys.map(k=>[k,str(request.data[k])]));
 const diagnosticRelease=await getDoc('module_workspaces/AST/metadata/failureDiagnosticsRelease');
 const wo:Obj={...base,...group,...await activeMaintenanceSnapshot(ctx),code,...sub,wrCode:request.id,path,executionMode:'confirmed_request',failureDiagnosticsRequired:diagnosticRelease?.data.verified===true,status:'planning',schemaVersion:2,maintenanceTypeCode:maintenanceType.code,maintenanceTypeLabel:maintenanceType.label,initialApprovalFacts:{maintenanceType:maintenanceType.code,priority:str(base.priorityCode),criticality:str(base.criticalityCode)},expectedStart:'',expectedEnd:'',expectedDateSource:'unavailable',scheduledStart:'',scheduledEnd:'',initialScheduledStart:'',initialScheduledEnd:'',cycleAdmission:{startDay:cycle.startDay,timeZone:cycle.timeZone,earliest:cycleRestricted(maintenanceType.code)?cycle.nextStart:cycle.today,at:now,version:cycle.version},requestConfirmation:{by:object(request.data.requestApproval).status==='approved'?str(object(request.data.requestApproval).submittedBy):ctx.uid,name:object(request.data.requestApproval).status==='approved'?str(object(request.data.requestApproval).submittedByName):displayName(ctx),at:object(request.data.requestApproval).status==='approved'?str(object(request.data.requestApproval).submittedAt):now,note,...(object(request.data.requestApproval).status==='approved'?{approvedBy:ctx.uid,approvedByName:displayName(ctx),approvedAt:now}:{})},impacts:objs(request.data.impacts),assessmentTasks:[],assessmentTasksVersion:0,tasks:[],taskPlanning:{},taskExecution:{},spares:[],services:[],sparesUsed:[],timeLogs:[],createdBy:ctx.uid,createdByName:displayName(ctx),createdAt:now,updatedAt:now,history:history(null,ctx,'Created by confirmation of '+request.id,note),workflowCode:'WO010',workflowLabel:'Awaiting assessment',workflowSince:now,workflowTransitions:[{from:'',to:'WO010',label:'Awaiting assessment',at:now,by:ctx.uid,byName:displayName(ctx),source:'request_confirmation'}]};
 const {reviewRoutingChanged:_changed,reviewRoutingPreviousUid:_previous,...requestData}=request.data;
 await commit([{path:woCol(ctx.orgId)+'/'+code,fields:wo,exists:false},{path:wrCol(ctx.orgId)+'/'+request.id,fields:{...requestData,...group,...requestTransition(request.data,'confirmed',now,ctx.uid,displayName(ctx),'request_confirmation',note),analyticsConvertedAt:now,status:'confirmed',reviewDecision:'confirmed',woCode:code,maintenanceTypeCode:maintenanceType.code,maintenanceTypeLabel:maintenanceType.label,reviewCompletedAt:object(request.data.requestApproval).status==='approved'?str(object(request.data.requestApproval).submittedAt):now,reviewer:object(request.data.requestApproval).status==='approved'?str(object(request.data.requestApproval).submittedBy):ctx.uid,reviewerName:object(request.data.requestApproval).status==='approved'?str(object(request.data.requestApproval).submittedByName):displayName(ctx),updatedAt:now,history:history(request,ctx,'Confirmed; '+code+' created',note)},updateTime:request.updateTime}]);
 await rec(ctx,'mnt.wr.confirmed',request.id,code);await rec(ctx,'mnt.wo.created',code,'Confirmed '+request.id);
 return code;
}
/** One reviewed solution action = one independently assessed order. All orders and request link commit together. */
async function confirmClassifiedRequest(ctx:OrgContext,request:Doc,type:ListItem,raw:Obj,l:Lists,scope:Scope):Promise<string[]>{
 const evaluation=str(raw.technicalEvaluation).trim();
 if(evaluation.length<20||evaluation.length>3000)throw new HttpError(400,'Describe the technical gap (20–3000 characters).');
 const diagnostics=validateDiagnosticSelection(await getPublishedFailureMaster(),raw.failureDiagnostics);
 const severity=pick(l.criticality,str(raw.severityCode),'severity')!,priority=pick(l.priorities,str(request.data.priorityCode),'Work Request priority');
 const cycle=await getMaintenanceCycle(ctx),plan:SolutionPlan=validateSolutionPlan(raw.solutionPlan,l.solutions,type.code,cycle);
 const assembly=str(raw.assemblyId),place=await assemblyContext(ctx,assembly||str(request.data.unitId),P.assessment_edit,!assembly);
 if((assembly&&!place.assembly)||place.unit?.id!==str(request.data.unitId)||place.defaultAssetTag!==str(request.data.assetTag))throw new HttpError(409,'Choose an assembly of the original equipment and asset.');
 const path=place.path.map(x=>x.id);
 if(!canAt(ctx,P.WR_review,path,scope)||!canAt(ctx,P.assessment_edit,path,scope))throw new HttpError(403,'Review and assessment must be authorized at the selected assembly.');
 if(groupAt(ctx.workGroupPolicy,path))await requireMaintenanceRole(ctx,'MNT.WR.ASSESS',path);
 const now=nowIso(),first=await orderNumberFor(ctx,request),root=str(first.sub.rootWoCode)||first.code,sequence=Number(first.sub.subOrderSequence)||0;
 if(sequence+plan.length-1>999999999)throw new HttpError(409,'Sub-order numbering exhausted.');
 const codes=plan.map((_,i)=>i===0?first.code:root+'_'+(sequence+i));
 const keys=['unitId','unitCode','unitName','costCenterId','costCenterCode','costCenterName','siteId','siteCode','siteName','assetTag','assetName','assetClass','title','description','disciplineCode','disciplineLabel','maintenanceCategoryCode','maintenanceCategoryLabel','maintenanceSubcategoryCode','maintenanceSubcategoryLabel','requestedBy','requestedByName','requestedAt','sourceCode','sourceLabel','sourceGroup'];
 const base:Obj={...Object.fromEntries(keys.map(k=>[k,str(request.data[k])])),assemblyId:place.assembly?.id||'',assemblyCode:place.assembly?.code||'',assemblyName:place.assembly?.name||''};
 const group=groupFields(ctx.workGroupPolicy,path),snapshot=await activeMaintenanceSnapshot(ctx);
 const classification:Obj={priorityCode:str(request.data.priorityCode),priorityLabel:str(request.data.priorityLabel),technicalEvaluation:evaluation,failureDiagnostics:diagnostics.classification,natureCode:diagnostics.nature.code,natureLabel:diagnostics.nature.group+' · '+diagnostics.nature.label,failureModeCode:diagnostics.nature.code,failureModeLabel:diagnostics.nature.group+' · '+diagnostics.nature.label,criticalityCode:severity.code,criticalityLabel:severity.label,criticalityColor:severity.color,severitySetBy:ctx.uid,...(priority?{priorityCode:priority.code,priorityLabel:priority.label}:{}),assessmentNote:str(raw.note).slice(0,1000),assessedBy:ctx.uid,assessedByName:displayName(ctx),assessedAt:now};
 const writes=plan.map((action,i)=>{
  const code=codes[i],sub=i===0?first.sub:{parentWoCode:first.code,rootWoCode:root,subOrderSequence:sequence+i,origin:'request_solution'};
  const wo:Obj={...base,...group,...snapshot,...classification,...sub,code,wrCode:request.id,path,title:(str(base.title)+' — '+action.label).slice(0,150),description:action.scope,sourceNotification:{code:request.id,title:base.title,description:base.description},executionMode:'confirmed_request',failureDiagnosticsRequired:true,conversionClassification:true,solutionPlanCode:action.code,solutionDurability:action.durability,solutionScope:action.scope,solutionBatchRoot:first.code,relatedSolutionOrderCodes:codes.filter(c=>c!==code),permanentFollowUpCodes:action.durability==='temporary'?plan.flatMap((p,j)=>p.durability==='permanent'?[codes[j]]:[]):[],solutions:[{code:action.code,label:action.label,group:action.group}],status:'planning',schemaVersion:2,maintenanceTypeCode:type.code,maintenanceTypeLabel:type.label,initialApprovalFacts:{maintenanceType:type.code,priority:str(classification.priorityCode),criticality:severity.code},...newExpectedDates(action.expectedStart,action.expectedEnd),expectedDatesLockedAt:now,scheduledStart:action.expectedStart,scheduledEnd:action.expectedEnd,initialScheduledStart:'',initialScheduledEnd:'',cycleAdmission:{startDay:cycle.startDay,timeZone:cycle.timeZone,earliest:cycleRestricted(type.code)?cycle.nextStart:cycle.today,at:now,version:cycle.version},requestConfirmation:{by:ctx.uid,name:displayName(ctx),at:now,note:str(raw.note)},impacts:objs(request.data.impacts),assessmentTasks:[],assessmentTasksVersion:0,tasks:[],taskPlanning:{},taskExecution:{},spares:[],services:[],sparesUsed:[],timeLogs:[],createdBy:ctx.uid,createdByName:displayName(ctx),createdAt:now,updatedAt:now,history:history(null,ctx,'Created from classified request '+request.id,action.scope),workflowCode:'WO010',workflowLabel:'Awaiting task assessment',workflowSince:now,workflowTransitions:[{from:'',to:'WO010',label:'Awaiting task assessment',at:now,by:ctx.uid,byName:displayName(ctx),source:'request_confirmation'}]};
  return {path:woCol(ctx.orgId)+'/'+code,fields:wo,exists:false};
 });
 const {conversionDraft:_draft,reviewRoutingChanged:_changed,reviewRoutingPreviousUid:_previous,...requestData}=request.data;
 const fields={...requestData,...base,...classification,...group,path,...requestTransition(request.data,'confirmed',now,ctx.uid,displayName(ctx),'request_confirmation',str(raw.note)),analyticsConvertedAt:now,status:'confirmed',reviewDecision:'confirmed',woCode:codes[0],woCodes:codes,solutionPlan:plan.map((p,i)=>({...p,woCode:codes[i]})),maintenanceTypeCode:type.code,maintenanceTypeLabel:type.label,reviewCompletedAt:now,reviewer:ctx.uid,reviewerName:displayName(ctx),updatedAt:now,history:history(request,ctx,'Confirmed '+codes.length+' proposed Work Order(s)',codes.join(', '))};
 await commit([...writes,{path:wrCol(ctx.orgId)+'/'+request.id,fields,updateTime:request.updateTime}]);
 await rec(ctx,'mnt.wr.confirmed',request.id,codes.join(', '));for(const code of codes)await rec(ctx,'mnt.wo.created',code,'Classified '+request.id);
 return codes;
}

function readTasks(raw: unknown, l: Lists): Task[] {
    const rows = objs(raw);
    if (rows.length > 40) throw new HttpError(400, 'Up to 40 tasks per work order.');
    return rows.map((t, i) => {
        const description = clean(t.description, 300);
        if (description.length < 3) throw new HttpError(400, `Task ${i + 1}: describe the task.`);
        const disc = pick(l.disciplines, str(t.disciplineCode), `discipline for task ${i + 1}`)!;
        const res = pick(l.resourceTypes, str(t.resourceTypeCode), `resource type for task ${i + 1}`)!;
        return {
            id: /^[a-z0-9]{6,16}$/.test(str(t.id)) ? str(t.id) : randomId(4),
            description,
            disciplineCode: disc.code,
            disciplineLabel: disc.label,
            resourceTypeCode: res.code,
            resourceTypeLabel: res.label,
            persons: numIn(t.persons, 1, 50, `People for task ${i + 1}`),
            hours: numIn(t.hours, 0.25, 2000, `Hours for task ${i + 1}`),
            rate: numIn(t.rate ?? 0, 0, 1_000_000, `Hourly rate for task ${i + 1}`),
        };
    });
}

function readSpares(raw: unknown): Spare[] {
    const rows = objs(raw);
    if (rows.length > 60) throw new HttpError(400, 'Up to 60 spare lines per work order.');
    return rows.map((s, i) => {
        const description = clean(s.description, 200);
        if (description.length < 2) throw new HttpError(400, `Spare ${i + 1}: describe the item.`);
        return {
            id: /^[a-z0-9]{6,16}$/.test(str(s.id)) ? str(s.id) : randomId(4),
            source: str(s.source) === 'catalog' ? 'catalog' : 'manual',
            catalogCode: clean(s.catalogCode, 40),
            description,
            qty: numIn(s.qty, 0.001, 1_000_000, `Quantity for spare ${i + 1}`),
            uom: clean(s.uom, 12) || 'EA',
            unitCost: numIn(s.unitCost ?? 0, 0, 1_000_000_000, `Unit cost for spare ${i + 1}`),
        };
    });
}

function readServices(raw: unknown): Service[] {
    const rows = objs(raw);
    if (rows.length > 20) throw new HttpError(400, 'Up to 20 service lines per work order.');
    return rows.map((s, i) => {
        const description = clean(s.description, 200);
        if (description.length < 3) throw new HttpError(400, `Service ${i + 1}: describe the service.`);
        return {
            id: /^[a-z0-9]{6,16}$/.test(str(s.id)) ? str(s.id) : randomId(4),
            catalogCode: clean(s.catalogCode, 40),
            description,
            cost: numIn(s.cost ?? 0, 0, 1_000_000_000, `Cost for service ${i + 1}`),
        };
    });
}

function readDate(v: unknown, label: string, required = true): string {
    const s = str(v);
    if (!s) {
        if (required) throw new HttpError(400, `Choose the ${label}.`);
        return '';
    }
    if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(s) || Number.isNaN(Date.parse(s))) throw new HttpError(400, `Enter a valid ${label}.`);
    return s;
}

async function orgUserMap(orgId: string) {
    const users = await runQuery({ from: [{ collectionId: 'users' }], where: fieldEq('orgId', orgId) });
    return new Map(users.filter((u) => str(u.data.status) !== 'disabled').map((u) => [u.id, `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email)]));
}

// Validate adopted activity references from the authoritative order, including incomplete drafts.
export async function verifyAssetActivityReferences(ctx:OrgContext,record:Doc,tasks:Obj[]){
    const d=record.data,assemblyId=str(d.assemblyId),categoryCode=str(d.maintenanceCategoryCode),subcategoryCode=str(d.maintenanceSubcategoryCode);
    const prior=new Map([...objs(d.assessmentTasks),...objs(object(d.assessmentDraft).tasks)].map(t=>[str(t.id),t.assetActivityReference]));
    const checked=new Set<string>();
    const releases:{taskId:string;activityCode:string;adoptedVersion:string;validatedVersion:string}[]=[];
    let mapping:Obj|undefined;
    for(const t of tasks){
        let ref:ReturnType<typeof normalizeAssetActivityReference>;
        try{ref=normalizeAssetActivityReference(t.assetActivityReference);}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid asset activity reference.');}
        const previous=prior.get(str(t.id));
        if(previous&&stableJson(previous)!==stableJson(ref??null))throw new HttpError(409,'The adopted activity source is immutable. Remove the activity and adopt another one to change its source.');
        if(!ref)continue;
        const name=str(t.title).trim().slice(0,120)||ref.activityCode;
        if(ref.assemblyId!==assemblyId||ref.categoryCode!==categoryCode||ref.subcategoryCode!==subcategoryCode||(str(t.assemblyId)&&str(t.assemblyId)!==assemblyId))throw new HttpError(400,'“'+name+'” does not match the confirmed assembly and maintenance subcategory. Review this activity against '+subcategoryCode+'.');
        if(checked.has(ref.activityCode))throw new HttpError(400,'The same source activity has been adopted more than once.');
        checked.add(ref.activityCode);
        if(!mapping){
            const node=await getDoc(`organizations/${ctx.orgId}/structure/${assemblyId}`);
            if(!isObj(node?.data.catalogueAssembly))throw new HttpError(409,'The assembly catalogue mapping is missing. Ask Asset Management to restore the link for “'+name+'”.');
            mapping=node.data.catalogueAssembly;
        }
        const [detail,local]=await Promise.all([
            readCandidateActivityDetail(mapping,ref.activityCode).catch(e=>{
                if(e instanceof HttpError&&e.status===404&&e.message.startsWith('Activity is not defined'))throw new HttpError(409,'“'+name+'” is no longer available for this assembly. Check Suggested activities for a replacement.');
                throw e;
            }),
            getDoc(`organizations/${ctx.orgId}/site_catalogue_activities/${assemblyId}~${ref.activityCode}`)
        ]);
        if(local?.data.adopted===false)throw new HttpError(409,'“'+name+'” is disabled for this assembly. Ask Asset Management to restore it or select a different activity.');
        if(str(detail.activity.code)!==ref.activityCode||str(detail.activity.maintenanceCategoryCode)!==categoryCode||str(detail.activity.maintenanceSubcategoryCode)!==subcategoryCode)
            throw new HttpError(409,'“'+name+'” no longer matches '+subcategoryCode+'. Check Suggested activities for the confirmed assembly.');
        // Version is provenance, not classification. The same immutable source
        // on this task was verified at adoption. A first save spanning a release
        // must independently prove the origin before we accept a previous ID.
        if(detail.version!==ref.version){
            if(!previous&&!await verifiedActivityOrigin(mapping,ref))
                throw new HttpError(409,'The original catalogue entry for “'+name+'” could not be verified. Reopen Suggested activities to check the current entry.');
            releases.push({taskId:str(t.id),activityCode:ref.activityCode,adoptedVersion:ref.version,validatedVersion:detail.version});
        }
    }
    return releases;
}
async function verifyAssessedTaskChoices(ctx:OrgContext,record:Doc,tasks:AssessedTask[]){
    const activityReleases=await verifyAssetActivityReferences(ctx,record,tasks as unknown as Obj[]);
    const refs=tasks.flatMap(t=>[t.catalogueReference,...t.services.map(s=>s.catalogueReference)]).filter((r):r is NonNullable<AssessedTask['catalogueReference']>=>!!r);
    const previous=objs(record.data.assessmentTasks).flatMap(t=>[t.catalogueReference,...objs(t.services).map(s=>s.catalogueReference)]).filter(isObj) as unknown as typeof refs;
    await verifyCatalogueReferences(ctx,str(record.data.siteId),refs,previous);
    const [energies,permits,states]=await Promise.all([
        Promise.all([effectiveSafetyItems(ctx.orgId,'hazardousEnergy'),effectiveSafetyItems(ctx.orgId,'externalEnergySources')]).then(([internal,external])=>[...internal,...external]),effectiveSafetyItems(ctx.orgId,'permitTypes'),effectiveSafetyItems(ctx.orgId,'machineStatuses')
    ]);
    const [execution,skills]=await Promise.all([assessmentExecutionRoles(ctx,record),assessmentSkills()]);
    const roleMap=new Map(execution.roles.map(r=>[r.code,r])),skillMap=new Map(skills.map(s=>[s.code,s]));
    const scope=await scopeOf(ctx);
    const statesSet=new Set(states.map(x=>str(x.code)));
    const energyIds=new Set(energies.map(e=>str(e.code))),permitIds=new Set(permits.map(e=>str(e.code)));
    // Test mode only: the super admin may relax the safety gates of assessment (recorded per gate in the audit).
    const safetyOff=await safetyBypassActive(ctx),relax=(rule:string)=>relaxSafety(safetyOff,ctx,rule);
    const oldPaths=new Set([...assessmentFiles(record.data.assessmentTasks),...assessmentFiles(object(record.data.assessmentDraft).tasks)]);
    for(const task of tasks){
        if(task.internalRoleRequirements!==undefined){for(const r of task.internalRoleRequirements){const actual=roleMap.get(r.roleCode);if(!actual)throw new HttpError(400,'Choose an actual execution job role configured in this work group.');r.roleLabel=actual.label;}if(!task.internalRoleRequirements.length&&!task.externalResource&&!task.services.length)throw new HttpError(400,'Choose internal execution roles or an external resource.');}
        if(task.externalResource?.skillRequirements!==undefined){if(!task.externalResource.skillRequirements.length)throw new HttpError(400,'Select at least one external resource skill.');for(const r of task.externalResource.skillRequirements){const actual=skillMap.get(r.skillCode);if(!actual)throw new HttpError(400,'Choose an enabled skill from the MEMS skills catalogue.');r.skillLabel=actual.label;r.category=actual.category;r.subcategory=actual.subcategory;}}
        for(const service of task.services){for(const r of service.skillRequirements||[]){const actual=skillMap.get(r.skillCode);if(!actual)throw new HttpError(400,'Choose an enabled service skill from the MEMS catalogue.');r.skillLabel=actual.label;r.category=actual.category;r.subcategory=actual.subcategory;}if(service.skillRequirements?.length)service.qualifications=service.skillRequirements.map(r=>(r.skillLabel||r.skillCode)+' · '+r.level).join('; ');}
        for(const spare of task.spares){spare.unitCost=null;spare.estimateUnitPrice=null;spare.estimateCurrency='';spare.estimatePurchaseUom='';spare.estimateUomMatches=false;if(spare.materialId&&spare.warehouseId&&(scope==='all'||scope.has(spare.warehouseId))&&await materialIn(ctx.orgId,spare.materialId,spare.warehouseId)){const v=await stockValOf(ctx.orgId,spare.warehouseId,spare.materialId);if(v.updateTime&&v.avg>0)spare.unitCost=v.avg;Object.assign(spare,await assessmentSparePrice(ctx.orgId,spare.warehouseId,spare.materialId,spare.uom));}}
        if(task.machineStatus&&!statesSet.has(task.machineStatus)&&!relax('assessment.machine_status'))throw new HttpError(400,'This machine status is not enabled in organization Safety. Select an adopted status.');
        if(!task.registrySafety&&task.energySourceCodes?.some(code=>!energyIds.has(code))&&!relax('assessment.energy_sources'))
            throw new HttpError(400,'Choose hazardous energy sources from the active SAF list.');
        if(task.permitCodes?.some(code=>!permitIds.has(code))&&!relax('assessment.permits'))
            throw new HttpError(400,'Choose permits from the active SAF permit list.');
        if(task.lotoRequired&&!task.registrySafety&&!relax('assessment.loto')){
            if(!task.energySourceCodes?.every(code=>task.risk.some(r=>r.energyCode===code)))
                throw new HttpError(400,'Complete risk assessment for every selected LOTO hazardous energy source.');
            const lotoPermit=permits.find(x=>str(x.code)==='SAF_08_01_003')||permits.find(x=>/loto|lock.?out/i.test(str(x.label)));
            if(!lotoPermit)throw new HttpError(400,'LOTO is not available: enable the LOTO isolation permit in organization Safety before planning this hazardous work.');
            if(!task.permitCodes?.includes(str(lotoPermit.code)))
                throw new HttpError(400,'Add the SAF LOTO isolation permit for this task.');
        }
        if(task.liveEquipment&&!task.registrySafety&&!relax('assessment.live_work')){
            if(!task.risk.some(r=>r.energyCode==='LIVE_EQUIPMENT'))
                throw new HttpError(400,'Assess live-equipment hazards and mitigation for this task.');
            const livePermit=permits.find(x=>str(x.code)==='SAF_08_01_004')||permits.find(x=>/live/i.test(str(x.label)));
            if(!livePermit)throw new HttpError(400,'Live work is not available: enable the applicable live-work permit in organization Safety; do not proceed without authorization.');
            if(!task.permitCodes?.includes(str(livePermit.code)))
                throw new HttpError(400,'Add the SAF live work permit for this task.');
        }
        for(const file of assessmentFiles([task])){
            if(!ASSESSMENT_PHOTO_RE.test(file)||
                !file.startsWith(`organizations/${ctx.orgId}/mnt/assessment_photos/`)||
                !(file.startsWith(`organizations/${ctx.orgId}/mnt/assessment_photos/${ctx.uid}/`)||oldPaths.has(file)))
                throw new HttpError(400,'Invalid or unauthorized assessment photo or document.');
        }
    }
    return activityReleases;
}
async function ensureCurrentAssessmentApproval(ctx:OrgContext,data:Obj) {
    const settings=await getDoc(`organizations/${ctx.orgId}/maintenance_workflow_settings/default`);
    const reviewerRole=configuredMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',strs(data.path),settings?.data.approverRoles);
    if(!maintenanceAssessmentReady(data,reviewerRole))
        throw new HttpError(409,'Assessment approval is missing or outdated. Assign a reviewer and approve the latest assessment before planning.');
}

/**
 * Raise a work request (WR + 8 digits). Used by the request form and by PM task feedback when a check observes an
 * issue: the request then records its origin and the PM order as parent, so its confirmation creates a sub-order.
 * The caller holds the maintenance operations lock and has loaded the work-group policy.
 */
export async function createWorkRequestRecord(ctx: OrgContext, b: Record<string, unknown>, opts: { permission?: string; origin?: Obj; parentWoCode?: string } = {}): Promise<{ code: string }> {
    // The defect must be placed at least at equipment level (assembly preferred), within the person's scope.
    const place = await assemblyContext(ctx, str(b.assemblyId) || str(b.equipmentId), opts.permission || P.WR_create, true);
    const loc = placeFields(place, str(b.assetTag));
    if(ctx.workGroupPolicy&&!groupAt(ctx.workGroupPolicy,loc.path)&&!(ctx.role==='org_super_admin'&&bypass(ctx,'mnt.work_group.new_request.unassigned_cost_center')))throw new HttpError(409,'Activate a Work Group for this cost center before raising new requests.');
    let classification:Obj={};
    // Existing integrations without V2 classification are preserved until the coordinated cutover.
    if(b.classificationVersion===3||b.classificationVersion===4){
        try{classification=requestCategoryOnly(str(b.maintenanceCategoryCode));}
        catch(e){throw new HttpError(400,e instanceof Error?e.message:'Answer whether this is a breakdown.');}
    }else if(b.classificationVersion===2||b.maintenanceCategoryCode!==undefined||b.maintenanceSubcategoryCode!==undefined){
        try{classification=requestClassification(str(b.maintenanceCategoryCode),str(b.maintenanceSubcategoryCode));}
        catch(e){throw new HttpError(400,e instanceof Error?e.message:'Choose category and subcategory.');}
    }
    const masterLists=await lists();
    const finding = await readFinding(masterLists, b);
    const priority=pick(masterLists.priorities,str(b.priorityCode),'priority',b.classificationVersion===4);
    if (finding.title.length < 3 || finding.description.length < 10 || !finding.sourceCode || !finding.impacts.length)
        throw new HttpError(400, 'Short title (3+ characters), finding description (10+ characters), source of finding and at least one impact are required.');
    const titleAuto = !finding.title;
    if (titleAuto) finding.title = autoTitle(loc);
    const gembaId = str(b.gembaId), observationId = str(b.gembaObservationId);
    let gembaTypeCode = '', gembaTypeName = '', inheritedPhoto = '';
    if (gembaId || observationId) {
        if (!/^[A-Za-z0-9_-]{8,40}$/.test(gembaId) || !/^[A-Za-z0-9_-]{8,40}$/.test(observationId)) throw new HttpError(400, 'Invalid Gemba reference.');
        const origin = await getDoc('organizations/' + ctx.orgId + '/gembas/' + gembaId);
        const observation = await getDoc('organizations/' + ctx.orgId + '/gembas/' + gembaId + '/observations/' + observationId);
        if (!origin || !observation || str(origin.data.ownerUid) !== ctx.uid || str(origin.data.status) !== 'closed'
            || str(observation.data.reviewStatus) !== 'pending' || str(observation.data.assetTag) !== str(b.assetTag)) {
            throw new HttpError(403, 'This Gemba observation cannot be transferred to this work request.');
        }
        gembaTypeCode = str(origin.data.typeCode); gembaTypeName = str(origin.data.typeName);
        const sourcePath = str(observation.data.photoPath);
        const prefix = 'organizations/' + ctx.orgId + '/gemba_photos/' + ctx.uid + '/' + gembaId + '/';
        inheritedPhoto = sourcePath.startsWith(prefix) ? sourcePath : '';
    }
    const provided = strs(b.photos);
    const fresh = provided.filter(p => p !== inheritedPhoto);
    const photos = [...readPhotos(ctx, fresh), ...(inheritedPhoto && provided.includes(inheritedPhoto) ? [inheritedPhoto] : [])];
    const settings = await getDoc(`organizations/${ctx.orgId}/maintenance_workflow_settings/default`);
    const reviewRole = reviewRoleOf(ctx,settings,loc.path);
    const reviewer = await automaticWrReviewer(ctx, reviewRole, loc.path);
    const selectedReviewer = reviewer?.id || '';
    const reviewerName = reviewer ? [str(reviewer.data.firstName), str(reviewer.data.lastName)].filter(Boolean).join(' ') || str(reviewer.data.email) : '';
    const now = nowIso();
    const governanceSnapshot=await activeMaintenanceSnapshot(ctx);
    for (let attempt = 0; attempt < 3; attempt++) {
        const n = await nextOrgCounter(ctx.orgId, 'wrSeq');
        if (n > 99_999_999) throw new HttpError(400, 'Work request numbering is exhausted.');
        const code = `WR${String(n).padStart(8, '0')}`;
        const created = await writeDoc(
            `${wrCol(ctx.orgId)}/${code}`,
            {
                code,
                ...loc,
                ...groupFields(ctx.workGroupPolicy,loc.path),
                ...finding,
                ...(priority?{priorityCode:priority.code,priorityLabel:priority.label}:{}),
                ...classification,
                ...governanceSnapshot,
                ...requestTransitionInitial(governanceSnapshot,now,ctx.uid,displayName(ctx)),
                titleAuto,
                status: 'created',
                reviewProcessVersion: 4,
                reviewerUid: selectedReviewer, reviewAssignedName: reviewerName,
                reviewerAssignedAt: selectedReviewer ? now : '',
                reviewerAssignedBy: selectedReviewer ? 'workflow' : '',
                reviewRoleCode: reviewRole, reviewAssignmentSource: 'workflow',
                reviewWorkflowVersion: groupAt(ctx.workGroupPolicy,loc.path)?ctx.workGroupPolicy!.config.version:Number(settings?.data.version) || 0,
                photos: photos.map((p) => ({ path: p, addedAt: now })),
                gembaId, gembaObservationId: observationId, gembaTypeCode, gembaTypeName,
                ...(opts.origin ? { origin: opts.origin, parentWoCode: opts.parentWoCode || '' } : {}),
                requestedBy: ctx.uid,
                requestedByName: displayName(ctx),
                requestedAt: now,
                history: history(null, ctx, opts.origin ? 'Created from ' + str(opts.origin.woCode) + ' task feedback' : 'Created', reviewerName ? `Workflow assigned review to ${reviewerName}` : reviewRole ? `Routed to workflow role ${reviewRole}` : 'Awaiting workflow role configuration'),
                createdAt: now,
                updatedAt: now,
            },
            { exists: false }
        );
        if (created) {
            await rec(ctx, 'mnt.wr.created', code, `${finding.title} · ${loc.assemblyCode || loc.unitCode} · ${loc.assetTag}`);
            if (opts.origin) await rec(ctx, 'mnt.wr.raised_from_task_feedback', code, `${str(opts.origin.woCode)} · task ${str(opts.origin.taskId)} · confirmation creates a sub-order of ${str(opts.parentWoCode)}`);
            return { code };
        }
    }
    throw new HttpError(409, 'Could not number the work request. Please try again.');
}

export async function activeMaintenanceSnapshot(ctx:OrgContext):Promise<Obj>{
 const doc=await getDoc('organizations/'+ctx.orgId+'/maintenance_governance_settings/active');
 if(!doc)return {maintenanceGovernance:{version:0,activatedAt:nowIso(),policy:defaultMaintenanceGovernance()} as unknown as Plain};
 const snap=readMaintenancePolicySnapshot(doc.data);
 if(!snap||maintenanceActivationBlockers(snap.policy).length)throw new HttpError(409,'Active maintenance policy is not supported by this runtime.');
 return {maintenanceGovernance:snap as unknown as Plain};
}
async function maintenanceSetupView(ctx:OrgContext){
 const base='organizations/'+ctx.orgId+'/maintenance_governance_settings/';
 const [draft,active]=await Promise.all([getDoc(base+'draft'),getDoc(base+'active')]);
 const policy=draft?validateMaintenanceGovernance(draft.data.policy):defaultMaintenanceGovernance();
 const blockers=maintenanceActivationBlockers(policy);
 const employees=(await orgUsers(ctx.orgId)).filter(u=>!['disabled','inactive','suspended','deleted'].includes(str(u.data.status))).map(u=>({uid:u.id,name:[str(u.data.firstName),str(u.data.lastName)].filter(Boolean).join(' ')||str(u.data.displayName)||str(u.data.email)||u.id}));
 return {employees,policy,version:Number(draft?.data.version)||0,updatedAt:str(draft?.data.updatedAt),transactionCodes:MAINTENANCE_APPROVAL_TRANSACTION_CODES,activationReady:!!draft&&!blockers.length,activationBlockers:blockers,active:active?readMaintenancePolicySnapshot(active.data):null};
}

// ----- Routes -----

import { maintenanceWorkGroupRoutes } from './maintenanceWorkGroups';
export const maintenanceRoutes = {
    ...maintenanceToolCatalogueRoutes,
    ...taskCatalogueRoutes,
    ...maintenanceWorkGroupRoutes,
    ...maintenanceAnalyticsRoutes,
    ...maintenanceCostRoutes,
    ...maintenanceReliabilityRoutes,
    ...maintenanceCapacityRoutes,
    ...maintenanceTimeRoutes,
    'POST /api/org/mnt/setup/execution-policy': [orgRoute('org.mnt.setup.execution-policy','ADM.workflows',async ctx=>withLock(ctx.orgId,'maintenance_operations',async()=>{
        requireMnt(ctx);
        if(ctx.role!=='org_super_admin')throw new HttpError(403,'Organization Super Admin is required.');
        const settings=await executionSettings(ctx);
        if(ctx.body.save===true)await rec(ctx,'mnt.execution_policy.saved','Task approvals v'+settings.version,str(ctx.body.reason));
        return settings;
    }))],
    'POST /api/org/mnt/setup/closure-policy': [orgRoute('org.mnt.setup.closure-policy','ADM.workflows',async ctx=>{
        requireMnt(ctx);if(ctx.role!=='org_super_admin')throw new HttpError(403,'Organization Super Admin is required.');
        const path='organizations/'+ctx.orgId+'/maintenance_closure_settings/default',prior=await getDoc(path),version=Number(prior?.data.version)||0;
        if(ctx.body.save===true){const thresholdMinutes=closureThreshold(ctx.body.thresholdMinutes),reason=clean(ctx.body.reason,500);if(reason.length<10)throw new HttpError(400,'Enter a reason for changing RCA policy.');if(Number(ctx.body.expectedVersion)!==version)throw new HttpError(409,'Policy changed. Reload before saving.');const fields={thresholdMinutes,version:version+1,updatedAt:nowIso(),updatedBy:ctx.uid,reason};await commit([{path,fields,...(prior?{updateTime:prior.updateTime}:{exists:false})}]);await rec(ctx,'mnt.closure_policy.saved','RCA threshold',reason);return fields;}
        return {thresholdMinutes:closureThreshold(prior?.data.thresholdMinutes),version};
    })],
    'POST /api/org/mnt/setup/governance': [orgRoute('org.mnt.setup.governance','ADM.workflows',async ctx=>{
        requireMnt(ctx);
        if(ctx.role!=='org_super_admin')throw new HttpError(403,'Organization Super Admin is required for organization-wide maintenance setup.');
        return maintenanceSetupView(ctx);
    })],
    'POST /api/org/mnt/setup/governance/save': [orgRoute('org.mnt.setup.governance.save','ADM.workflows',async ctx=>{
        requireMnt(ctx);
        if(ctx.role!=='org_super_admin')throw new HttpError(403,'Organization Super Admin is required for organization-wide maintenance setup.');
        let policy;try{policy=validateMaintenanceGovernance(ctx.body.policy);policy.workRequest={enabled:false,match:'all',conditions:[]};}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid maintenance policy.');}
        await validateAdoptedGovernanceConditions(policy);
        const reason=clean(ctx.body.reason,500);
        if(reason.length<10)throw new HttpError(400,'Explain the proposed configuration change (at least 10 characters).');
        const base='organizations/'+ctx.orgId,path=base+'/maintenance_governance_settings/draft';
        const prior=await getDoc(path),version=Number(prior?.data.version)||0;
        if(!Number.isInteger(ctx.body.expectedVersion)||Number(ctx.body.expectedVersion)!==version||prior&&!prior.updateTime)throw new HttpError(409,'Configuration changed. Reload before saving.');
        const updatedAt=nowIso(),fields={policy,version:version+1,status:'draft',updatedAt,updatedBy:ctx.uid,reason};
        await commit([{path,fields,...(prior?{updateTime:prior.updateTime}:{exists:false})},{path:base+'/maintenance_governance_revisions/'+randomId(16),fields,exists:false}]);
        await rec(ctx,'mnt.governance.draft_saved','v'+(version+1),reason);
        return maintenanceSetupView(ctx);
    })],
    'POST /api/org/mnt/setup/governance/activate': [orgRoute('org.mnt.setup.governance.activate','ADM.workflows',async ctx=>withLock(ctx.orgId,'maintenance_operations',async()=>{
        requireMnt(ctx);
        if(ctx.role!=='org_super_admin')throw new HttpError(403,'Organization Super Admin is required for organization-wide maintenance setup.');
        if(ctx.body.confirm!=='ACTIVATE FOR NEW TRANSACTIONS')throw new HttpError(400,'Confirm activation for new transactions only.');
        const reason=clean(ctx.body.reason,500);
        if(reason.length<10)throw new HttpError(400,'Enter an activation reason (minimum 10 characters).');
        const base='organizations/'+ctx.orgId,dp=base+'/maintenance_governance_settings/draft',ap=base+'/maintenance_governance_settings/active';
        const [draft,active]=await Promise.all([getDoc(dp),getDoc(ap)]);
        const v=Number(draft?.data.version)||0;
        const av=Number(active?.data.version)||0;
        if(!draft?.updateTime||ctx.body.expectedVersion!==v||ctx.body.expectedActiveVersion!==av||active&&!active.updateTime)throw new HttpError(409,'Configuration changed. Reload before activation.');
        const policy=validateMaintenanceGovernance(draft.data.policy);policy.workRequest={enabled:false,match:'all',conditions:[]};const blockers=maintenanceActivationBlockers(policy);
        await validateAdoptedGovernanceConditions(policy);
        if(blockers.length)throw new HttpError(409,blockers.join(' '));
        if(policy.workOrder.enabled||policy.technicalClosure.enabled){
            const [legacy,group]=await Promise.all([getDoc(base+'/maintenance_workflow_settings/default'),getDoc(base+'/maintenance_work_group_active/default')]);
            const required=[...(policy.workOrder.enabled?['MNT.ASSESS.REVIEW']:[]),...(policy.technicalClosure.enabled?['MNT.WO.CLOSE_APPROVAL']:[])];
            for(const gate of required){
                const legacyRole=str(object(legacy?.data.approverRoles)[gate]),taskRoles=strs(object(group?.data.tasks)[gate]);
                if(group&&!taskRoles.length)throw new HttpError(409,'Configure '+gate+' in the active Work Groups master before activation.');
                if(!group&&!legacyRole)throw new HttpError(409,'Configure '+gate+' in Maintenance Workflows before activation.');
            }
        }
        const activeEmployees=new Set((await orgUsers(ctx.orgId)).filter(u=>!['disabled','inactive','suspended','deleted'].includes(str(u.data.status))).map(u=>u.id));
        for(const rule of [policy.workRequest,policy.workOrder,policy.technicalClosure])if(rule.enabled&&rule.flow){for(const uid of [...rule.flow.steps.flatMap(s=>s.approverUids),...rule.flow.alternates.flatMap(a=>[a.principalUid,a.alternateUid])])if(!activeEmployees.has(uid))throw new HttpError(409,'A configured approval employee is inactive or outside the organization.');}
        const activatedAt=nowIso(),fields={version:av+1,draftVersion:v,activatedAt,activatedBy:ctx.uid,policy,reason,transition:'new_transactions_only'};
        await commit([{path:dp,fields:{lastActivatedAt:activatedAt},mask:['lastActivatedAt'],updateTime:draft.updateTime},{path:ap,fields,...(active?{updateTime:active.updateTime}:{exists:false})},{path:base+'/maintenance_governance_activations/'+String(av+1),fields,exists:false}]);
        await rec(ctx,'mnt.governance.activated','v'+(av+1),reason);
        return maintenanceSetupView(ctx);
    }))],
    'POST /api/org/mnt/test_deletion/authorization': [orgRoute('org.mnt.test_deletion.authorization',null,async ctx=>{requireMnt(ctx);return cleanupAuthorizationStatus(ctx);})],
    'POST /api/org/mnt/test_deletion/authorization/set': [orgRoute('org.mnt.test_deletion.authorization.set',null,async ctx=>{requireMnt(ctx);return setCleanupAuthorization(ctx);})],
    'POST /api/org/mnt/test_deletion/list': [
        orgRoute('org.mnt.test_deletion.list',null,async ctx=>{requireMnt(ctx);return listTestMaintenanceDeletion(ctx);}),
    ],
    'POST /api/org/mnt/test_deletion/pm_schedule_preview': [orgRoute('org.mnt.test_deletion.pm_schedule_preview',null,async ctx=>{requireMnt(ctx);return previewPmScheduleDeletion(ctx);})],
    'POST /api/org/mnt/test_deletion/pm_schedule_purge': [orgRoute('org.mnt.test_deletion.pm_schedule_purge',null,async ctx=>{requireMnt(ctx);return purgePmScheduleDeletion(ctx);})],
    'POST /api/org/mnt/test_deletion/bulk_preview': [
        orgRoute('org.mnt.test_deletion.bulk_preview',null,async ctx=>{requireMnt(ctx);return previewBulkTestMaintenance(ctx);}),
    ],
    'POST /api/org/mnt/test_deletion/bulk_purge': [
        orgRoute('org.mnt.test_deletion.bulk_purge',null,async ctx=>{requireMnt(ctx);const result=await purgeBulkTestMaintenance(ctx);await rec(ctx,'mnt.test.bulk_cleanup',result.batchId,str(ctx.body.reason));return result;}),
    ],
    'POST /api/org/mnt/test_deletion/purge': [
        orgRoute('org.mnt.test_deletion.purge',null,async ctx=>{
            requireMnt(ctx);
            const result=await purgeTestMaintenance(ctx);
            // The immutable deletion record already exists atomically; mirror it to general audit.
            try{await rec(ctx,'mnt.test.permanent_delete',result.code,str(ctx.body.reason));}catch(e){console.error('Maintenance deletion audit mirror failed',result.auditId,e);}
            return result;
        }),
    ],
    'POST /api/org/mnt/workflow/configuration': [
        orgRoute('org.mnt.workflow.configuration', null, async (ctx) => {
            requireMnt(ctx);
            if (!canAnywhere(ctx, 'MNT.view') && !canAnywhere(ctx, 'ADM.workflows'))
                throw new HttpError(403, 'Maintenance or workflow administration access is required.');
            const [saved,positions]=await Promise.all([
                getDoc(`organizations/${ctx.orgId}/maintenance_workflow_settings/default`),
                listDocs(`organizations/${ctx.orgId}/positions`)
            ]);
            const selected=isObj(saved?.data.approverRoles)?saved.data.approverRoles:{};
            const allRoles=Object.fromEntries(Object.entries(selected).map(([k,v])=>[k,str(v)]));
            const roles=currentMaintenanceMappings(allRoles);
            return {
                gates:maintenanceGateReadiness(roles),
                workflowSchema:MAINTENANCE_WORKFLOW_SCHEMA,retiredKeys:Object.keys(allRoles).filter(k=>RETIRED_MAINTENANCE_KEYS.has(k)),
                jobRoles:positions.filter(p=>p.data.status!=='inactive').map(p=>({id:p.id,label:str(p.data.title)||str(p.data.name)||p.id})),
                revision:Number(saved?.data.version)||0,
                configuredAt:str(saved?.data.updatedAt),
                note:'Operational handlers enforce these role mappings and their prerequisites; changed approval responsibilities require window revalidation.'
            };
        })
    ],
    'POST /api/org/mnt/workflow/configuration/cleanup': [
        orgRoute('org.mnt.workflow.configuration.cleanup','ADM.workflows',async ctx=>withLock(ctx.orgId,'maintenance_operations',()=>withLock(ctx.orgId,'maintenance_work_groups',async()=>{
            requireMnt(ctx);
            if(ctx.role!=='org_super_admin')throw new HttpError(403,'Organization Super Admin is required for configuration cleanup.');
            const reason=clean(ctx.body.reason,500);
            if(ctx.body.confirm!==true||reason.length<10)throw new HttpError(400,'Confirm the cleanup and enter a reason of at least 10 characters.');
            const root='organizations/'+ctx.orgId,at=nowIso(),receipt='MNT_CLEAN_'+randomId(12);
            const specs=[['maintenance_workflow_settings/default','approverRoles'],['maintenance_work_group_settings/default','tasks'],['maintenance_work_group_active/default','tasks']];
            const writes: Array<Parameters<typeof commit>[0][number]>=[],removed:Array<{path:string;keys:string[]}>=[];
            for(const [suffix,field] of specs){
                const doc=await getDoc(root+'/'+suffix);if(!doc)continue;
                const old=object(doc.data[field]),keys=Object.keys(old).filter(k=>RETIRED_MAINTENANCE_KEYS.has(k));
                if(!keys.length)continue;
                if(!doc.updateTime)throw new HttpError(409,'Configuration changed. Reload.');
                const fields={ [field]:currentMaintenanceMappings(old),workflowCleanupSchema:MAINTENANCE_WORKFLOW_SCHEMA,workflowCleanedAt:at,workflowCleanedBy:ctx.uid };
                writes.push({path:root+'/'+suffix,fields,mask:Object.keys(fields),updateTime:doc.updateTime});removed.push({path:suffix,keys});
            }
            for(const role of await listDocs(root+'/roles')){
                const permissions=strs(role.data.permissions),keys=permissions.filter(k=>RETIRED_MAINTENANCE_KEYS.has(k));
                if(!keys.length)continue;
                if(!role.updateTime)throw new HttpError(409,'Security role changed. Reload.');
                const fields={permissions:permissions.filter(k=>!RETIRED_MAINTENANCE_KEYS.has(k)),updatedAt:at,updatedBy:ctx.uid};
                writes.push({path:root+'/roles/'+role.id,fields,mask:Object.keys(fields),updateTime:role.updateTime});removed.push({path:'roles/'+role.id,keys});
            }
            if(!writes.length)return {ok:true,removed:[],changed:0};
            if(writes.length>440)throw new HttpError(409,'Too many security roles to clean in one atomic operation.');
            writes.push({path:root+'/maintenance_configuration_cleanup/'+receipt,fields:{at,by:ctx.uid,name:displayName(ctx),reason,removed,schema:MAINTENANCE_WORKFLOW_SCHEMA},exists:false});
            await commit(writes);await rec(ctx,'mnt.workflow.configuration.cleaned',receipt,reason+'; '+removed.length+' documents cleaned');
            return {ok:true,removed,changed:removed.length,receipt};
        })))],
    'POST /api/org/mnt/workflow/configuration/save': [
        orgRoute('org.mnt.workflow.configuration.save','ADM.workflows',async(ctx)=>{
            requireMnt(ctx);
            const raw=ctx.body.approverRoles;
            if(!isObj(raw))throw new HttpError(400,'Approver role mappings are required.');
            const eligible=new Set(MAINTENANCE_GATES.map(g=>g.code));
            if(Object.keys(raw).some(k=>!eligible.has(k)&&!RETIRED_MAINTENANCE_KEYS.has(k)))throw new HttpError(400,'Unknown maintenance workflow gate.');
            const positions=await listDocs(`organizations/${ctx.orgId}/positions`);
            const ids=new Set(positions.filter(p=>p.data.status!=='inactive').map(p=>p.id));
            const roles:Record<string,string>={};
            for(const [key,val] of Object.entries(raw)){
                if(RETIRED_MAINTENANCE_KEYS.has(key))continue;
                const id=str(val);
                if(id&&!ids.has(id))throw new HttpError(400,`Unknown organizational job role for ${key}.`);
                if(id)roles[key]=id;
            }
            const path=`organizations/${ctx.orgId}/maintenance_workflow_settings/default`;
            const prior=await getDoc(path);
            const expected=Number(ctx.body.expectedVersion);
            const version=Number(prior?.data.version)||0;
            if(!Number.isInteger(expected)||expected!==version)
                throw new HttpError(409,'Workflow configuration changed. Reload before saving.');
            const reason=clean(ctx.body.reason,500);
            if(reason.length<10)throw new HttpError(400,'Explain the configuration change (10 characters minimum).');
            const previous=isObj(prior?.data.approverRoles)?prior.data.approverRoles:{};
            const removed=Object.keys(previous).filter(k=>RETIRED_MAINTENANCE_KEYS.has(k));
            const saved=await writeDoc(path,{
                version:version+1,workflowSchema:MAINTENANCE_WORKFLOW_SCHEMA,approverRoles:roles,
                retiredKeys:removed,updatedAt:nowIso(),updatedBy:ctx.uid,reason,
            },prior?{updateTime:prior.updateTime}:{exists:false});
            if(!saved)throw new HttpError(409,'Workflow configuration changed. Reload and try again.');
            await rec(ctx,'mnt.workflow.configuration.updated','Maintenance approval configuration',reason);
            return {ok:true,version:version+1,configured:roles};
        })
    ],

    'POST /api/org/mnt/service-requirements/library': [orgRoute('org.mnt.service_requirements.library',null,async ctx=>{
        requireMnt(ctx);const code=str(ctx.body.code),isOrder=WO_RE.test(code),doc=isOrder?await getWo(ctx,code):await getWr(ctx,code),scope=await scopeOf(ctx);
        if(!(isOrder?woCan(ctx,doc,scope,await lists()).view:wrCan(ctx,doc,scope).view))throw new HttpError(403,'Work request/order access required.');
        return serviceRequirementLibrary(ctx,str(doc.data.siteId),ctx.body);
    })],
    'POST /api/org/mnt/service-requirements/add': [orgRoute('org.mnt.service_requirements.add',null,async ctx=>{
        requireMnt(ctx);const code=str(ctx.body.code),isOrder=WO_RE.test(code),doc=isOrder?await getWo(ctx,code):await getWr(ctx,code);
        if(isOrder)await requireWorkOrderAssessor(ctx,doc);else if(!wrCan(ctx,doc,await scopeOf(ctx)).assess)throw new HttpError(403,'Assessment editing required.');
        return addServiceRequirement(ctx,str(doc.data.siteId),ctx.body);
    })],
    // The Work Order is authoritative: never accept an assembly or classification from the client.
    'POST /api/org/mnt/assessment/activities': [
        orgRoute('org.mnt.assessment.activities','MNT.assessment.edit',async ctx=>{
            requireMnt(ctx);
            const doc=await getWo(ctx,str(ctx.body.code)),scope=await scopeOf(ctx);
            if(!woCan(ctx,doc,scope,await lists()).view)throw new HttpError(403,'Work Order access is required.');
            await requireWorkOrderAssessor(ctx,doc);
            const d=doc.data,assemblyId=str(d.assemblyId),categoryCode=str(d.maintenanceCategoryCode),subcategoryCode=str(d.maintenanceSubcategoryCode),solution=str(d.solutionScope);
            const result={assemblyId,categoryCode,subcategoryCode,solution};
            if(!assemblyId||!categoryCode||!subcategoryCode)return {...result,items:[],reason:'No confirmed assembly or maintenance subcategory. Create a local activity or complete the classification.'};
            const place=await assemblyContext(ctx,assemblyId,P.assessment_edit);
            if(!place.assembly||place.unit?.id!==str(d.unitId)||place.defaultAssetTag!==str(d.assetTag))throw new HttpError(409,'Work Order assembly does not belong to the recorded equipment and asset.');
            const node=await getDoc(`organizations/${ctx.orgId}/structure/${assemblyId}`);
            const reference=node?.data.catalogueAssembly;
            if(!isObj(reference))return {...result,items:[],reason:'No published asset catalogue mapping for this assembly.'};
            const activityCode=str(ctx.body.activityCode);
            // An activity from another subcategory of the same assembly may be copied as a local, unreferenced activity:
            // its library tasks, steps and outcomes are reused, and its safety is still assessed in the equipment register.
            const copyCode=str(ctx.body.copyActivityCode);
            if(copyCode){
                const detail=await readCandidateActivityDetail(reference,copyCode);
                const a=detail.activity;
                return {...result,copy:{activityCode:copyCode,name:str(a.name),objective:str(a.objective)||str(a.description),subcategoryCode:str(a.maintenanceSubcategoryCode),expectedEndState:str(a.expectedEndState),
                    tasks:objs(a.tasks).map(t=>({name:str(t.name),estimatedDurationMinutes:Number(t.estimatedDurationMinutes)||0,instructions:str(t.instructions),acceptanceCriteria:strs(t.acceptanceCriteria),tools:strs(t.tools),machineState:str(t.machineState),energySourceCodes:strs(t.energySourceCodes),permitCodes:strs(t.permitCodes),crew:Number(t.crew)||1})),
                    version:str(detail.version),executionAuthorized:false}};
            }
            if(activityCode){
                const detail=await readCandidateActivityDetail(reference,activityCode);
                if(str(detail.activity.maintenanceCategoryCode)!==categoryCode||str(detail.activity.maintenanceSubcategoryCode)!==subcategoryCode)throw new HttpError(404,'Activity is not in the confirmed maintenance subcategory.');
                const saved=await getDoc(`organizations/${ctx.orgId}/site_catalogue_activities/${assemblyId}~${activityCode}`);
                if(saved?.data.adopted===false)throw new HttpError(409,'This activity is not adopted for the assembly.');
                const configured=await readSiteCatalogueActivity(ctx,assemblyId,reference,activityCode);
                const configuredTasks:Obj[]=configured.tasks.map(t=>({...t,executionAuthorized:false}));
                return {...result,...detail,activity:{...detail.activity,name:configured.name,expectedEndState:configured.expectedEndState,requiredSkills:[...new Set(configuredTasks.flatMap(t=>strs(t.requiredSkills)))],tasks:configuredTasks.map(t=>({...t,estimatedDurationMinutes:Number(t.duration)||0}))},configuredSafety:{revision:configured.revision,matrixVersion:configured.matrixVersion,tasks:configuredTasks,executionAuthorized:false},assetActivityReference:{assemblyId,activityCode,version:detail.version,categoryCode,subcategoryCode}};
            }
            const words=new Set(solution.toLowerCase().split(/[^a-z0-9]+/).filter(w=>w.length>2));
            const score=(name:string)=>name.toLowerCase().split(/[^a-z0-9]+/).filter(w=>words.has(w)).length;
            const all=await readCandidateActivityIndex([{assemblyId,assemblyName:place.assembly.name,reference}],true);
            const items=all
                .filter(a=>a.assemblyId===assemblyId&&a.categoryCode===categoryCode&&a.subcategoryCode===subcategoryCode)
                .sort((a,b)=>score(b.name)-score(a.name)||a.name.localeCompare(b.name));
            // Use the assembly's locally configured activity revisions, not just inherited master summaries.
            const configuredItems=await Promise.all(items.map(async a=>{
                const saved=await getDoc(`organizations/${ctx.orgId}/site_catalogue_activities/${assemblyId}~${a.activityCode}`);
                if(!saved||saved.data.adopted===false)return saved?.data.adopted===false?null:a;
                const taskRows=objs(saved.data.tasks);
                const name=str(saved.data.name)||a.name;
                return {...a,name,expectedEndState:str(saved.data.expectedEndState)||a.expectedEndState,taskCount:taskRows.length,duration:taskRows.reduce((n,t)=>n+(Number(t.duration)||0),0),skillCodes:[...new Set(taskRows.flatMap(t=>strs(t.requiredSkills)))],taskPreview:taskRows.map((t,i)=>({sequence:i+1,name:str(t.name),durationMinutes:Number(t.duration)||0})),siteRevision:Number(saved.data.revision)||0};
            }));
            const visibleItems=configuredItems.filter((a):a is NonNullable<typeof a>=>a!==null).sort((a,b)=>score(b.name)-score(a.name)||a.name.localeCompare(b.name));
            // Other library activities of the same assembly, for copying as additional local activities.
            const otherItems=ctx.body.includeOther===true?all.filter(a=>a.assemblyId===assemblyId&&!(a.categoryCode===categoryCode&&a.subcategoryCode===subcategoryCode)).map(a=>({activityCode:a.activityCode,name:a.name,categoryCode:a.categoryCode,subcategoryCode:a.subcategoryCode,subcategory:a.subcategory,taskCount:a.taskCount,duration:a.duration,source:str((a as Obj).source)})).sort((a,b)=>a.subcategoryCode.localeCompare(b.subcategoryCode)||a.name.localeCompare(b.name)):[];
            return {...result,assemblyName:place.assembly.name,catalogueSource:catalogueSourceOf(reference),solutionNameMatch:visibleItems.some(a=>score(a.name)>0),items:visibleItems,otherItems,reason:visibleItems.length?'':'No catalogue activities match this exact assembly and maintenance subcategory.'};
        })
    ],
    'POST /api/org/mnt/tasks/generic': [
        orgRoute('org.mnt.tasks.generic',null,async ctx=>{
            requireMnt(ctx);
            const code=str(ctx.body.code),isOrder=WO_RE.test(code),doc=isOrder?await getWo(ctx,code):await getWr(ctx,code),scope=await scopeOf(ctx);
            const visible=isOrder?woCan(ctx,doc,scope,await lists()).view:wrCan(ctx,doc,scope).view;
            if(!visible)throw new HttpError(403,'Work request/order access is required.');
            const siteId=str(doc.data.siteId);
            return ctx.body.taskCode?genericTaskForSite(ctx,siteId,str(ctx.body.releaseId),str(ctx.body.taskCode)):resolveGenericTaskScope(ctx,siteId);
        })
    ],
    'POST /api/org/mnt/tasks/library': [
        orgRoute('org.mnt.tasks.library',null,async(ctx)=>{
            requireMnt(ctx);
            const code=str(ctx.body.code),isOrder=WO_RE.test(code);
            const doc=isOrder?await getWo(ctx,code):await getWr(ctx,code);
            const scope=await scopeOf(ctx);
            const visible=isOrder?woCan(ctx,doc,scope,await lists()).view:wrCan(ctx,doc,scope).view;
            if(!visible)throw new HttpError(403,'Work request/order access is required.');
            const docs=await listDocs(`organizations/${ctx.orgId}/asset_task_templates`);
            const assemblyId=str(doc.data.assemblyId), equipmentId=str(doc.data.unitId);
            return {items:docs.filter(d=>str(d.data.status)==='approved' && (assemblyId
                ? str(d.data.assemblyId)===assemblyId
                : !!equipmentId && !str(d.data.assemblyId) && str(d.data.equipmentId)===equipmentId))
                .map(d=>({id:str(d.data.taskId),version:Number(d.data.version)||1,task:d.data.task,validatedBy:str(d.data.approvedByName)}))};
        })
    ],
    'POST /api/org/mnt/tasks/proposals': [
        orgRoute('org.mnt.tasks.proposals',null,async(ctx)=>{
            requireMnt(ctx);
            const scope=await scopeOf(ctx);
            const wr=await getWr(ctx,str(ctx.body.code));
            if(!wrCan(ctx,wr,scope).view)throw new HttpError(403,'Work request access is required.');
            const proposals=await listDocs(`organizations/${ctx.orgId}/asset_task_proposals`);
            return {items:proposals.filter(p=>str(p.data.wrCode)===wr.id).map(p=>({
                id:p.id,taskId:str(p.data.taskId),name:str(p.data.description),status:str(p.data.status),
                revision:Number(p.data.assessmentVersion)||1,approvedBy:str(p.data.approvedByName)
            }))};
        })
    ],
    'POST /api/org/mnt/tasks/pending': [
        orgRoute('org.mnt.tasks.pending',null,async(ctx)=>{
            requireMnt(ctx);
            const conf=await getDoc(`organizations/${ctx.orgId}/maintenance_workflow_settings/default`);
            const roles=isObj(conf?.data.approverRoles)?conf.data.approverRoles:{};
            const positionCode=str(roles['MNT.TASK.VALIDATE']);
            if(!positionCode&&!ctx.workGroupPolicy)return {items:[],configurationNeeded:true};
            const today=new Date().toISOString().slice(0,10);
            const authorized=objs(ctx.me.data.assignments).some(a=>
                str(a.positionCode)===positionCode&&(!str(a.startsOn)||str(a.startsOn)<=today)&&(!str(a.endsOn)||str(a.endsOn)>=today));
            if(!ctx.workGroupPolicy&&!authorized&&!bypass(ctx,'mnt.gate.MNT.TASK.VALIDATE'))throw new HttpError(403,'Only the assigned asset-task validation role can view the pending task queue.');
            const scope=await scopeOf(ctx);
            const docs=await listDocs(`organizations/${ctx.orgId}/asset_task_proposals`);
            const pending=[];
            const routing=await responsibilityData(ctx);
            for(const d of docs.filter(x=>str(x.data.status)==='pending_validation')){
                const path=await nodePath(ctx.orgId,str(d.data.assemblyId)||str(d.data.equipmentId));
                try{await requireMaintenanceRole(ctx,'MNT.TASK.VALIDATE',path);}catch{continue;}
                if(canAt(ctx,'MNT.activities.edit',path,scope))
                    pending.push({...responsibilityFor(routing,d.data,'validation',path),id:d.id,wrCode:str(d.data.wrCode),taskId:str(d.data.taskId),
                        description:str(d.data.description),assemblyId:str(d.data.assemblyId),equipmentId:str(d.data.equipmentId),
                        assetTag:str(d.data.assetTag),createdBy:str(d.data.createdBy),task:d.data.task});
            }
            return {items:pending,configurationNeeded:false,testModeOverride:ctx.role==='org_super_admin'&&ctx.testMode===true};
        })
    ],
    'POST /api/org/mnt/tasks/validate': [
        orgRoute('org.mnt.tasks.validate',null,async(ctx)=>{
            requireMnt(ctx);
            const id=str(ctx.body.id);
            if(!/^[A-Za-z0-9_-]{6,120}$/.test(id))throw new HttpError(400,'Choose a valid task proposal.');
            const path=`organizations/${ctx.orgId}/asset_task_proposals/${id}`;
            const proposal=await getDoc(path);
            if(!proposal||str(proposal.data.status)!=='pending_validation')throw new HttpError(409,'Task proposal not awaiting validation.');
            if(str(proposal.data.createdBy)===ctx.uid&&!bypass(ctx,'mnt.task.validator_independence'))throw new HttpError(403,'A task creator cannot validate their own task.');
            const srcWo=str(proposal.data.woCode);
            const request=srcWo?await getWo(ctx,srcWo):await getWr(ctx,str(proposal.data.wrCode));
            if(Number(request.data.assessmentTasksVersion)!==Number(proposal.data.assessmentVersion))
                throw new HttpError(409,'This task belongs to an outdated assessment revision. Validate the latest proposal.');
            const matching=objs(request.data.assessmentTasks).find(t=>str(t.id)===str(proposal.data.taskId));
            if(!matching||JSON.stringify(matching)!==JSON.stringify(proposal.data.task))
                throw new HttpError(409,'The assessed task has been revised. Reload the latest proposal.');

            const scope=await scopeOf(ctx);
            const assemblyId=str(proposal.data.assemblyId), equipmentId=str(proposal.data.equipmentId)||str(request.data.unitId);
            const taskLocationId=assemblyId||equipmentId;
            if(!taskLocationId)throw new HttpError(409,'The task has no valid equipment location.');
            const pathIds=await nodePath(ctx.orgId,taskLocationId);
            await requireMaintenanceRole(ctx,'MNT.TASK.VALIDATE',pathIds);
            if(!canAt(ctx,'MNT.activities.edit',pathIds,scope))
                throw new HttpError(403,'Asset activity maintenance permission is also required.');
            const taskId=str(proposal.data.taskId);
            const dest=`organizations/${ctx.orgId}/asset_task_templates/${taskLocationId}_${taskId}`;
            const existing=await getDoc(dest);
            const version=(Number(existing?.data.version)||0)+1;
            const writes:any[]=[{path:dest,fields:{assemblyId,equipmentId,taskId,task:proposal.data.task,status:'approved',version,validatedFrom:proposal.id,approvedBy:ctx.uid,approvedByName:displayName(ctx),approvedAt:nowIso()},...(existing?{updateTime:existing.updateTime}:{exists:false})},
                {path,fields:{...proposal.data,status:'approved',approvedBy:ctx.uid,approvedByName:displayName(ctx),approvedAt:nowIso(),templateVersion:version},updateTime:proposal.updateTime},
                {path:`organizations/${ctx.orgId}/asset_task_template_revisions/${taskLocationId}_${taskId}_v${version}`,fields:{task:proposal.data.task,version,validatedFrom:proposal.id,approvedBy:ctx.uid,approvedAt:nowIso()},exists:false}];
            await commit(writes);
            await rec(ctx,'mnt.task.validated',taskId,`Location ${taskLocationId}, revision ${version}`);
            return {ok:true,version};
        })
    ],
    'POST /api/org/mnt/warehouse-spares/search': [
        orgRoute('org.mnt.warehouse_spares.search',null,async(ctx)=>{
            requireMnt(ctx);
            const q=clean(ctx.body.q,80).toLowerCase();
            const root=`organizations/${ctx.orgId}`;
            const [warehouses,materials,extensions,journal]=await Promise.all([
                listDocs(root+'/warehouses'),listDocs(root+'/materials'),listDocs(root+'/material_extensions'),
                listDocs(root+'/material_journal')
            ]);
            const scope=await scopeOf(ctx);
            const activeWarehouse=new Map(warehouses.filter(w=>(scope==='all'||scope.has(w.id))&&str(w.data.status)!=='inactive').map(w=>[w.id,w]));
            if(str(ctx.body.mode)==='warehouses')return {warehouses:[...activeWarehouse.values()].map(w=>({id:w.id,name:str(w.data.name)||w.id})).sort((a,b)=>a.name.localeCompare(b.name)),items:[]};
            const selectedWarehouse=str(ctx.body.warehouseId),selectedIds=new Set(strs(ctx.body.materialIds).slice(0,100));
            if(!selectedWarehouse||!activeWarehouse.has(selectedWarehouse))return {items:[]};
            if(q.length<2&&!selectedIds.size)return {items:[]};
            const balances=new Map<string,{physical:number;reserved:number;blocked:number;valid:boolean}>();
            for(const entry of journal){
                const d=entry.data,k=str(d.materialId)+'|'+str(d.warehouseId);
                if(!activeWarehouse.has(str(d.warehouseId)))continue;
                const b=balances.get(k)||{physical:0,reserved:0,blocked:0,valid:true};
                if(str(d.status)!=='posted'||d.reconciled!==true)b.valid=false;
                else {
                    const deltas=isObj(d.balancesDelta)?d.balancesDelta:{};
                    b.physical+=Number(deltas.physicalStock)||0;
                    b.reserved+=Number(deltas.reservedStock)||0;
                    b.blocked+=['quarantinedStock','damagedStock','expiredStock','other'].reduce((n,k)=>n+(Number(deltas[k])||0),0);
                }
                balances.set(k,b);
            }
            const items=[];
            for(const m of materials){
                if(!['approved','active'].includes(str(m.data.status)))continue;
                const number=str(m.data.materialNumber),name=str(m.data.shortText)||str(m.data.name);
                if(selectedIds.size?!selectedIds.has(m.id):!(number+' '+name).toLowerCase().includes(q))continue;
                const linked=new Set(strs(m.data.warehouseIds));
                if(str(m.data.warehouseId)&&str(m.data.pushedAt))linked.add(str(m.data.warehouseId));
                for(const x of extensions)if(str(x.data.sourceId)===m.id&&str(x.data.status)==='approved')linked.add(str(x.data.warehouseId));
                for(const warehouseId of linked){
                    if(warehouseId!==selectedWarehouse)continue;
                    const warehouse=activeWarehouse.get(warehouseId);if(!warehouse)continue;
                    const balance=balances.get(m.id+'|'+warehouseId);
                    items.push({materialId:m.id,materialNumber:number,name,warehouseId,
                        warehouseName:str(warehouse.data.name)||warehouseId,uom:str(m.data.uom)||'EA',
                        physical:balance?.valid?balance.physical:null,
                        available:balance?.valid?Math.max(0,(balance.physical-balance.reserved-balance.blocked)):null,
                        stockVerified:!!balance?.valid&&!!balance,unitCost:null as number|null});
                }
            }
            const chosen=items.slice(0,selectedIds.size?100:40);const priced=await Promise.all(chosen.map(async item=>{const [v,p]=await Promise.all([stockValOf(ctx.orgId,item.warehouseId,item.materialId),assessmentSparePrice(ctx.orgId,item.warehouseId,item.materialId,item.uom)]);return {...item,...p,unitCost:v.updateTime&&v.avg>0?v.avg:null};}));return {items:priced,currency:str(ctx.org.data.currencyCode)};
        })
    ],
    'POST /api/org/mnt/assessment/photo': [
        orgRoute('org.mnt.assessment.photo','MNT.assessment.edit',async(ctx)=>{
            requireMnt(ctx);
            const code=str(ctx.body.code);
            const record=WR_RE.test(code)?await getWr(ctx,code):WO_RE.test(code)?await getWo(ctx,code):null;
            if(!record)throw new HttpError(400,'Choose a valid work assessment.');
            need(ctx,P.assessment_edit,pathOf(record),await scopeOf(ctx));
            if((WR_RE.test(code)&&!['submitted','under_review','to_be_assessed'].includes(wrStatus(record)))||
               (WO_RE.test(code)&&str(record.data.status)!=='planning'))
                throw new HttpError(409,'This assessment is locked.');
            await rateLimit('mnt-assessment-photo',ctx.uid,30,3600);
            const data=str(ctx.body.data);
            if(!data||data.length>2_000_000||!/^[A-Za-z0-9+/=]+$/.test(data))
                throw new HttpError(400,'Upload a JPEG or PNG photo, or a PDF drawing, smaller than 1.5 MB.');
            const buffer=Buffer.from(data,'base64');
            if(!buffer.length||buffer.length>1_500_000)throw new HttpError(400,'File too large (1.5 MB maximum).');
            // Content is identified by its signature, never by the name or declared type.
            const pdf=buffer.subarray(0,5).toString('latin1')==='%PDF-'&&!/\/(JavaScript|JS|Launch|EmbeddedFile|OpenAction)\b/.test(buffer.toString('latin1'));
            const detected=pdf?{ext:'pdf',contentType:'application/pdf'}:detectImage(buffer);
            if(!detected)throw new HttpError(400,'Only JPEG or PNG photos and PDF drawings without active content are allowed.');
            const path=`organizations/${ctx.orgId}/mnt/assessment_photos/${ctx.uid}/${randomId(6)}.${detected.ext}`;
            const [ok]=await storage.write([{path,content:data,contentType:detected.contentType}]);
            if(!ok)throw new HttpError(502,'Photo could not be stored.');
            return {token:path,url:await signedUrl(path)};
        })
    ],
    'POST /api/org/mnt/assessment/options': [
        orgRoute('org.mnt.assessment.options',null,async(ctx)=>{
            requireMnt(ctx);
            // This returns organisation-wide supplier, safety, skill and risk-matrix master data, so a signed-in employee with no
            // maintenance permission at all must not reach it. Any MNT permission is enough (planners, assessors and PM planners
            // all hold one); record-level visibility is still enforced below when a work request or order is named.
            if(!Object.values(P).some(perm=>canAnywhere(ctx,perm)))throw new HttpError(403,'You do not have permission to do this.');
            const vendors=await listDocs(`organizations/${ctx.orgId}/vendors`);
            const serviceVendors=vendors.filter(d=>str(d.data.status)==='approved'&&objs(d.data.scopes).some(x=>str(x.kind)==='service'));
            const [riskDoc,serviceHierarchy,energy,permits,machineStates,hazards,impacts,controls]=await Promise.all([
                getDoc(`organizations/${ctx.orgId}/saf/risk_matrix`),serviceCatalogHierarchy(),
                Promise.all([effectiveSafetyItems(ctx.orgId,'hazardousEnergy'),effectiveSafetyItems(ctx.orgId,'externalEnergySources')]).then(([internal,external])=>[...internal,...external]),effectiveSafetyItems(ctx.orgId,'permitTypes'),
                effectiveSafetyItems(ctx.orgId,'machineStatuses'),effectiveSafetyItems(ctx.orgId,'hazards'),
                effectiveSafetyItems(ctx.orgId,'impacts'),effectiveSafetyItems(ctx.orgId,'controlMeasures')]);
            const safetyOptions=(records:Obj[])=>records.map(v=>({code:str(v.code),label:str(v.label),category:str(v.category),subcategory:str(v.subcategory),description:str(v.description)})).filter(v=>v.code&&v.label);
            const code=str(ctx.body.code);
            const record=WO_RE.test(code)?await getWo(ctx,code):WR_RE.test(code)?await getWr(ctx,code):null;
            if(record)need(ctx,'MNT.view',pathOf(record),await scopeOf(ctx));
            const equipmentOptions=record?assessmentEquipmentOptions(await listDocs(col(ctx.orgId)),str(record.data.unitId)):[];
            const [skills,execution]=await Promise.all([assessmentSkills(),record?assessmentExecutionRoles(ctx,record):Promise.resolve({configured:false,roles:[]})]);
            const photos:Record<string,string>={};
            if(record)for(const path of [...new Set([...assessmentFiles(record.data.assessmentTasks),...assessmentFiles(object(record.data.assessmentDraft).tasks)])].slice(0,200)){
                if(ASSESSMENT_PHOTO_RE.test(path)&&path.startsWith(`organizations/${ctx.orgId}/mnt/assessment_photos/`))
                    photos[path]=await signedUrl(path);
            }
            return {skills,executionRoles:execution.roles,workGroupConfigured:execution.configured,currency:str(ctx.org.data.currencyCode),equipmentOptions,equipmentId:str(record?.data.unitId),photos,serviceHierarchy,
                maintenanceTypes:flat(await rawList('maintenanceTypes')).filter(x=>x.code!==BREAK_IN_TYPE.code),vendors:serviceVendors.map(d=>({id:d.id,name:str(d.data.tradeName)||str(d.data.legalName)||d.id})).sort((a,b)=>a.name.localeCompare(b.name)),
                hazardousEnergy:safetyOptions(energy),
                safetyPermits:safetyOptions(permits),
                machineStatuses:safetyOptions(machineStates),safetyHazards:safetyOptions(hazards),safetyImpacts:safetyOptions(impacts),safetyControls:safetyOptions(controls),
                riskMatrix:riskDoc?.data?.configuration||defaultMaintenanceRiskMatrix};
        })
    ],
    'POST /api/org/mnt/setup': [
        orgRoute('org.mnt.setup', null, async (ctx) => {
            const map = isObj(ctx.org.data.modules) ? ctx.org.data.modules : {};
            const enabled = map.MNT === true;
            const can = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, canAnywhere(ctx, v)]));
            return { enabled, can, lists: enabled ? await lists() : null, currency: str(ctx.org.data.currencyCode),...(enabled?{maintenanceCycle:await getMaintenanceCycle(ctx)}:{}) };
        }),
    ],

    'POST /api/org/mnt/locations': [
        orgRoute('org.mnt.locations', null, async (ctx) => {
            requireMnt(ctx);
            const perm = str(ctx.body.purpose) === 'wo' ? P.WO_create : P.WR_create;
            const scope = await scopeOf(ctx);
            const docs = (await listDocs(col(ctx.orgId))).filter((d) => LOCATION_LEVELS.includes(str(d.data.level)) && str(d.data.status) !== 'inactive');
            const byId = new Map(docs.map((d) => [d.id, d]));
            const pathCache = new Map<string, string[]>();
            const pathTo = (id: string): string[] => {
                const hit = pathCache.get(id);
                if (hit) return hit;
                const d = byId.get(id);
                const parent = d ? str(d.data.parentId) : '';
                const p = d ? [...(parent && byId.has(parent) ? pathTo(parent) : []), id] : [];
                pathCache.set(id, p);
                return p;
            };
            const routing=await responsibilityData(ctx);
            const nodes = docs.map((d) => ({
                ...locationGroup(routing,pathTo(d.id)),
                id: d.id,
                parentId: str(d.data.parentId),
                level: str(d.data.level),
                code: str(d.data.code),
                name: str(d.data.name),
                assetTag: isObj(d.data.attributes) ? str(d.data.attributes.assetTag) : '',
                inScope: (str(d.data.level) === 'assembly' || (perm === P.WR_create && UNIT_LEVELS.includes(str(d.data.level))))
                    && canAt(ctx, perm, pathTo(d.id), scope),
            }));
            const keep = new Set<string>();
            for (const n of nodes) if (n.inScope) for (const id of pathTo(n.id)) keep.add(id);
            // Start the picker at the legal entity of the person raising the request (current primary assignment
            // first), when it holds assemblies the person may use.
            const today = nowIso().slice(0, 10);
            const assignments = objs(ctx.me.data.assignments)
                .filter((a) => (!str(a.startsOn) || str(a.startsOn) <= today) && (!str(a.endsOn) || str(a.endsOn) >= today))
                .sort((a, b) => Number(str(b.type) === 'primary') - Number(str(a.type) === 'primary'));
            let homeId = '';
            for (const a of assignments) {
                const entity = pathTo(str(a.nodeId)).find((id) => str(byId.get(id)?.data.level) === 'legal_entity');
                if (entity && keep.has(entity)) {
                    homeId = entity;
                    break;
                }
            }
            const prefPath = `organizations/${ctx.orgId}/mnt_wr_preferences/${ctx.uid}`;
            const preferred = perm === P.WR_create ? await getDoc(prefPath) : null;
            const validSite = (id: string) => !!id && keep.has(id) && str(byId.get(id)?.data.level) === 'site';
            const siteOf = (id: string) => pathTo(id).find(validSite) || '';
            let lastSiteId = '';
            let lastSelectionId = str(preferred?.data.lastSelectionId);
            if (perm === P.WR_create) {
                const rememberSiteId = str(ctx.body.rememberSiteId);
                if (rememberSiteId) {
                    if (!validSite(rememberSiteId)) throw new HttpError(403, 'Choose a site with accessible work request locations.');
                    await writeDoc(prefPath, { ...preferred?.data, lastSiteId: rememberSiteId, selectedAt: nowIso(), selectedBy: ctx.uid });
                    lastSiteId = rememberSiteId;
                } else {
                    // Migrate the previous assembly/equipment preference to its site.
                    const savedSiteId = str(preferred?.data.lastSiteId);
                    lastSiteId = validSite(savedSiteId) ? savedSiteId : siteOf(lastSelectionId);
                    if (!lastSiteId) {
                        const recent = (await listDocs(wrCol(ctx.orgId)))
                            .filter((w) => str(w.data.requestedBy) === ctx.uid)
                            .sort((a, b) => str(b.data.requestedAt).localeCompare(str(a.data.requestedAt)));
                        for (const w of recent) {
                            const site = str(w.data.siteId);
                            lastSiteId = validSite(site) ? site : siteOf(str(w.data.assemblyId) || str(w.data.unitId));
                            if (lastSiteId) break;
                        }
                    }
                }
            }
            if (!nodes.some((n) => n.id === lastSelectionId && n.inScope)) lastSelectionId = '';
            // A remembered site is a browsing position, never a selected asset.
            return { nodes: nodes.filter((n) => keep.has(n.id)), homeId, lastSiteId, lastSelectionId };
        }),
    ],

    'POST /api/org/mnt/assembly': [
        orgRoute('org.mnt.assembly', null, async (ctx) => {
            requireMnt(ctx);
            const forWr = str(ctx.body.purpose) !== 'wo';
            const selected = str(ctx.body.assemblyId);
            const place = await assemblyContext(ctx, selected, forWr ? P.WR_create : P.WO_create, forWr);
            if (forWr && ctx.body.remember === true) {
                await writeDoc(`organizations/${ctx.orgId}/mnt_wr_preferences/${ctx.uid}`, {
                    lastSelectionId: selected, lastSiteId: place.site?.id || '', selectedAt: nowIso(), selectedBy: ctx.uid,
                });
            }
            return {...place,...responsibilityFor(await responsibilityData(ctx),{path:place.path.map(p=>p.id),status:'created',requestedBy:ctx.uid},'wr')};
        }),
    ],

    'POST /api/org/mnt/wr/photo': [
        orgRoute('org.mnt.wr.photo', null, async (ctx) => {
            requireMnt(ctx);
            if (![P.WR_create, P.WR_edit, P.WR_review, P.assessment_edit].some((x) => canAnywhere(ctx, x))) throw new HttpError(403, 'You do not have permission to do this.');
            await rateLimit('wr-photo', ctx.uid, 60, 3600);
            const data = str(ctx.body.data);
            if (!data || data.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(400, 'The photo must be a JPEG or PNG image under 1.5 MB.');
            const buf = Buffer.from(data, 'base64');
            if (!buf.length || buf.length > 1_500_000) throw new HttpError(400, 'The photo must be under 1.5 MB.');
            const detected = detectImage(buf);
            if (!detected) throw new HttpError(400, 'The photo must be a JPEG or PNG image.');
            const path = `organizations/${ctx.orgId}/mnt/wr_photos/${ctx.uid}/${randomId(6)}.${detected.ext}`;
            const [ok] = await storage.write([{ path, content: data, contentType: detected.contentType }]);
            if (!ok) throw new HttpError(502, 'The photo could not be stored. Please try again.');
            const url=await signedUrl(path);
            return { token:path,url,...(!url?{warning:'Photo stored, but the server could not generate a preview link. Contact support if it persists.'}:{}) };
        }),
    ],

    // ----- Work requests -----

    'POST /api/org/mnt/wr/create': [
        orgRoute('org.mnt.wr.create', null, async (ctx) => withLock(ctx.orgId,'maintenance_operations',async()=>{
            ctx.workGroupPolicy=await loadWorkGroupPolicy(ctx.orgId,ctx.me);
            requireMnt(ctx);
            return createWorkRequestRecord(ctx, ctx.body);
        })),
    ],

    'POST /api/org/mnt/wr/repeat-search': [
        orgRoute('org.mnt.wr.repeat_search', null, async (ctx) => {
            requireMnt(ctx);
            const doc = resolvedReviewDoc(await responsibilityData(ctx),await getWr(ctx, str(ctx.body.code)));
            const scope = await scopeOf(ctx);
            need(ctx, P.WR_review, pathOf(doc), scope);
            if ((str(doc.data.reviewerUid) !== ctx.uid || !eligibleReview(ctx,doc,scope,reviewRoleOf(ctx,await getDoc(`organizations/${ctx.orgId}/maintenance_workflow_settings/default`),pathOf(doc)))) && !(ctx.role === 'org_super_admin' && ctx.testMode === true && bypass(ctx,'mnt.wr.workflow_reviewer')))
                throw new HttpError(403, 'Only the assigned workflow reviewer may search repeat requests.');
            const q = clean(ctx.body.query, 120).toLowerCase();
            const candidates = (await listDocs(wrCol(ctx.orgId)))
                .filter((d) => d.id !== doc.id && str(d.data.unitId) === str(doc.data.unitId) && !['cancelled','declined'].includes(wrStatus(d)))
                .filter((d) => !q || `${d.id} ${str(d.data.title)} ${str(d.data.description)}`.toLowerCase().includes(q))
                .sort((a,b)=>b.id.localeCompare(a.id)).slice(0,40)
                .map((d)=>({ code:d.id,title:str(d.data.title),description:str(d.data.description).slice(0,160),status:wrStatus(d) }));
            return { rows: candidates };
        }),
    ],
    'POST /api/org/mnt/wr/list': [
        orgRoute('org.mnt.wr.list', null, async (ctx) => {
            requireMnt(ctx);
            const view = str(ctx.body.view);
            const scope = await scopeOf(ctx);
            const settings = await getDoc(`organizations/${ctx.orgId}/maintenance_workflow_settings/default`);
            const routing=await responsibilityData(ctx);
            const rows = (await listDocs(wrCol(ctx.orgId)))
                .filter((d) => str(d.data.requestedBy) === ctx.uid || canAt(ctx, P.view, pathOf(d), scope))
                .filter(d=>!str(ctx.body.maintenanceCategoryCode)||str(d.data.maintenanceCategoryCode)===str(ctx.body.maintenanceCategoryCode))
                .map(d=>resolvedReviewDoc(routing,d))
                .filter((d) => {
                    const reviewRole=reviewRoleOf(ctx,settings,pathOf(d));
                    const s = wrStatus(d);
                    const mine = str(d.data.requestedBy) === ctx.uid;
                    if (view === 'assessment'||view==='legacy_assessment') return (view!=='legacy_assessment'||!str(d.data.woCode)) && (s === 'under_review' && Number(d.data.reviewProcessVersion) < 2 || s === 'to_be_assessed') && (canAt(ctx, P.assessment_edit, pathOf(d), scope) || canAt(ctx, P.assessment_review, pathOf(d), scope) || canAt(ctx, P.WR_convert, pathOf(d), scope));
                    if (view === 'mine') return mine;
                    if (view === 'review') {const c=wrCan(ctx,d,scope,reviewRole);return c.startReview||c.toAssessment||c.close||c.confirmClosure||c.reviewCancel||c.return||c.decline;}
                    if (view === 'open') return ['created', 'submitted', 'under_review','approval_pending', 'returned', 'closure_pending'].includes(s);
                    return true;
                })
                .sort((a, b) => b.id.localeCompare(a.id))
                .map(d=>({...wrOut(d),...responsibilityFor(routing,d.data,'wr')}));
            if (view === 'assessment'||view==='legacy_assessment') {
                // Assessments are independent documents. Existing legacy assessments
                // still appear under their WR numbers until migrated.
                const documents = await listDocs(assessmentCol(ctx.orgId));
                const wrs = new Map((await listDocs(wrCol(ctx.orgId))).map((d) => [d.id, d]));
                const independent = documents.flatMap((assm) => {
                    const wr = wrs.get(str(assm.data.workRequestCode));
                    if (!wr || str(wr.data.assessmentCode) !== assm.id || (view==='legacy_assessment'&&str(wr.data.woCode))) return [];
                    if (str(wr.data.requestedBy) !== ctx.uid && !canAt(ctx, P.view, pathOf(wr), scope)) return [];
                    if (![P.assessment_edit, P.assessment_review, P.WR_convert].some((p) => canAt(ctx, p, pathOf(wr), scope))) return [];
                    return [{ ...wrOut(wr),...responsibilityFor(routing,wr.data,'wr'), code: assm.id, workRequestCode: wr.id, assessmentCode: assm.id }];
                });
                if(view==='legacy_assessment')return {rows:[...independent,...rows.filter(r=>!r.assessmentCode)].sort((a,b)=>b.code.localeCompare(a.code)),testDeletionEnabled:testDeletionEnabled(ctx)};
                const pendingOrders=(await listDocs(woCol(ctx.orgId))).filter(w=>w.data.executionMode==='confirmed_request'&&['planning','plan_ready'].includes(str(w.data.status))&&canAt(ctx,P.view,pathOf(w),scope)&&[P.assessment_edit,P.assessment_review].some(p=>canAt(ctx,p,pathOf(w),scope)));
                const orderRows=[];for(const pending of pendingOrders){const w=await syncWorkOrderState(ctx,pending);if(!['WO010','WO020'].includes(str(w.data.workflowCode)))continue;const wr=wrs.get(str(w.data.wrCode));if(wr)orderRows.push({...wrOut(wr),...responsibilityFor(routing,w.data,'wo'),code:w.id,woCode:w.id,workRequestCode:wr.id,statusLabel:str(w.data.workflowLabel),status:'under_review'});}
                return { rows: [...orderRows,...independent, ...rows.filter((r) => !r.assessmentCode)].sort((a, b) => b.code.localeCompare(a.code)),testDeletionEnabled:testDeletionEnabled(ctx) };
            }
            return { rows,testDeletionEnabled:testDeletionEnabled(ctx) };
        }),
    ],

    'POST /api/org/mnt/wr/get': [
        orgRoute('org.mnt.wr.get', null, async (ctx) => {
            requireMnt(ctx);
            const scope = await scopeOf(ctx);
            const selectedCode = str(ctx.body.code);
            const assessmentRecord = ASSM_RE.test(selectedCode) ? await getDoc(`${assessmentCol(ctx.orgId)}/${selectedCode}`) : null;
            if (ASSM_RE.test(selectedCode) && !assessmentRecord) throw new HttpError(404, 'Work assessment not found.');
            const routing=await responsibilityData(ctx);
            const doc = resolvedReviewDoc(routing,await getWr(ctx, assessmentRecord ? str(assessmentRecord.data.workRequestCode) : selectedCode));
            if (assessmentRecord && str(doc.data.assessmentCode) !== selectedCode)
                throw new HttpError(409, 'The assessment is not linked to this work request.');
            const workflowConfig=await getDoc(`organizations/${ctx.orgId}/maintenance_workflow_settings/default`);
            const reviewRole = reviewRoleOf(ctx,workflowConfig,pathOf(doc));
            const can = wrCan(ctx, doc, scope, reviewRole);
            const assignedReviewerRole=configuredMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',pathOf(doc),workflowConfig?.data.approverRoles);
            const currentReview=!!assignedReviewerRole&&assessmentReviewCurrent(doc.data,assignedReviewerRole);
            can.convert = can.convert && currentReview;
            const approvalPreview=null;
            // Return precise, actionable review readiness instead of silently hiding approval.
            const reviewBlockers: string[] = [];
            if (!['under_review','to_be_assessed'].includes(str(doc.data.status))) reviewBlockers.push('Send the work request to assessment first.');
            if (!assignedReviewerRole) reviewBlockers.push('MEMS Admin > Maintenance Workflows: assign MNT.ASSESS.REVIEW to the Maintenance Lead job role.');
            if (!canAt(ctx, P.assessment_review, pathOf(doc), scope)) reviewBlockers.push('Grant MNT.assessment.review security permission at this asset/location.');
            if (assignedReviewerRole) {
                try { await requireConfiguredMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',pathOf(doc)); }
                catch { reviewBlockers.push('Assign your employee to the configured Maintenance Lead organizational position at this asset/location.'); }
            }
            {const header=assessmentHeaderIssue(doc.data);if(header)reviewBlockers.push('The technical assessor must '+header.charAt(0).toLowerCase()+header.slice(1));}
            if (!Array.isArray(doc.data.assessmentTasks)||doc.data.assessmentTasks.length===0)
                reviewBlockers.push('The technical assessor must save at least one fully assessed task.');
            else if (!Number(doc.data.assessmentTasksVersion)||!str(doc.data.assessmentTasksAt))
                reviewBlockers.push('The technical assessor must save the latest task assessment revision.');
            can.reviewAssessment = reviewBlockers.length===0 && !currentReview && !str(doc.data.woCode);
            if (currentReview) can.reviewAssessment = false;
            if (!can.view) throw new HttpError(403, 'This work request is outside your access.');
            const d = doc.data;
            // Assemblies of the request's equipment, for the reviewer or assessor who adds or changes it.
            let assemblyOptions: Array<{ id: string; code: string; name: string }> = [];
            if ((can.enrich || can.assess || can.toAssessment) && str(d.unitId)) {
                const nodes = (await listDocs(col(ctx.orgId))).filter((n) => str(n.data.status) !== 'inactive');
                const parent = new Map(nodes.map((n) => [n.id, str(n.data.parentId)]));
                const under = (id: string) => { for (let cur = parent.get(id), i = 0; cur && i < 14; cur = parent.get(cur), i++) if (cur === str(d.unitId)) return true; return false; };
                assemblyOptions = nodes.filter((n) => str(n.data.level) === 'assembly' && under(n.id))
                    .map((n) => ({ id: n.id, code: str(n.data.code), name: str(n.data.name) }))
                    .sort((a, b) => a.code.localeCompare(b.code));
            }
            const closurePool=can.close?closureExecutionPeople(routing,pathOf(doc)):{people:[],diagnostic:''};
            const linkedCode=str(d.woCode);
            const linkedCodes=[...new Set([linkedCode,...strs(d.woCodes)])].filter(c=>WO_RE.test(c));
            const linkedOrders=(await Promise.all(linkedCodes.map(c=>getDoc(woCol(ctx.orgId)+'/'+c)))).filter((x):x is Doc=>!!x&&str(x.data.wrCode)===doc.id);
            const candidate=linkedOrders.find(x=>x.id===linkedCode)||null;
            const linked=candidate&&str(candidate.data.wrCode)===doc.id?candidate:null;
            const linkedData=linked?.data;
            const currentAt=nowIso(),cycle=await getMaintenanceCycle(ctx);
            const terminal=linkedOrders.length?linkedOrders.every(x=>['closed','cancelled'].includes(str(x.data.status))):['closed','cancelled','declined'].includes(str(d.status));
            const end=linkedData?str(linkedData.closedAt||linkedData.cancelledAt):str(d.closedAt||d.cancelledAt);
            const elapsed=(start:string,finish:string)=>{const ms=Date.parse(finish)-Date.parse(start);return Number.isFinite(ms)?Math.max(0,Math.floor(ms/3600000)):null;};
            const h=(value:unknown)=>objs(value).map(e=>({at:str(e.at),name:str(e.name)||str(e.byName),action:str(e.action)||str(e.label)||str(e.to),note:str(e.note)||str(e.reason)}));
            const tracking=linkedData?responsibilityFor(routing,linkedData,'wo').responsibility:responsibilityFor(routing,d,'wr').responsibility;
            const since=linkedData?str(linkedData.workflowSince)||str(linkedData.createdAt):str(objs(d.analyticsTransitions).filter(e=>str(e.to)===str(d.status)).at(-1)?.at)||str(d.reviewStartedAt)||str(d.requestedAt)||str(d.createdAt);
            const report=linkedData?summarizeWorkOrderReview(linkedData,currentAt,null):null;
            const dates=linkedData?expectedDates(linkedData):null;
            const finishDay=terminal&&end?end.slice(0,10):cycle.today;
            const late=(date:string)=>date&&finishDay>date?Math.floor((Date.parse(finishDay)-Date.parse(date))/86400000):0;
            const progress={asOf:currentAt,terminal,stage:tracking.stage,owner:tracking.name,role:tracking.role,diagnostic:tracking.diagnostic,ageHours:elapsed(str(d.requestedAt)||str(d.createdAt),terminal&&end?end:currentAt),stageHours:terminal?null:elapsed(since,currentAt),requestTransitions:h(d.analyticsTransitions),
                workOrder:linked&&linkedData?{code:linked.id,title:str(linkedData.title),description:str(linkedData.description),status:str(linkedData.status),statusLabel:str(linkedData.workflowLabel)||WO_STATUS[str(linkedData.status)]||str(linkedData.status),createdAt:str(linkedData.createdAt),updatedAt:str(linkedData.updatedAt),expectedStart:dates?.expectedStart||'',expectedEnd:dates?.expectedEnd||'',scheduledStart:str(linkedData.scheduledStart),scheduledEnd:str(linkedData.scheduledEnd),expectedLateDays:late(dates?.expectedEnd||''),scheduledLateDays:late(str(linkedData.scheduledEnd)),technicalEvaluation:str(linkedData.technicalEvaluation),natureLabel:str(linkedData.natureLabel),maintenanceTypeLabel:str(linkedData.maintenanceTypeLabel),criticalityLabel:str(linkedData.criticalityLabel),priorityLabel:str(linkedData.priorityLabel),solutions:objs(linkedData.solutions).map(v=>str(v.label)),tasks:objs(linkedData.assessmentTasks).map(task=>{const execution=object(object(linkedData.taskExecution)[str(task.id)]),planning=object(object(linkedData.taskPlanning)[str(task.id)]);return {id:str(task.id),title:str(task.title)||str(task.description),status:str(execution.status)||'Not started',description:str(task.description),hours:Number(task.hours)||0,spares:objs(task.spares).map(v=>({label:str(v.description)||str(v.name),status:str(object(planning[str(v.id)]).status)||'Not planned',reference:str(object(planning[str(v.id)]).requirementId)})),services:objs(task.services).map(v=>({label:str(v.description)||str(v.name),status:str(object(planning[str(v.id)]).status)||'Not planned',reference:str(object(planning[str(v.id)]).requirementId)}))};}),completedTasks:report?.completedTasks||0,taskCount:report?.taskCount||0,states:report?.states.map(v=>({label:v.label,hours:v.hours,waiting:v.waiting}))||[],history:h(linkedData.history),transitions:h(linkedData.workflowTransitions),dateChanges:objs(linkedData.dateChanges).map(v=>({at:str(v.at),name:str(v.byName)||str(v.name),action:'Schedule changed',note:['Start: '+str(v.fromStart)+' → '+str(v.toStart),'End: '+str(v.fromEnd)+' → '+str(v.toEnd),str(v.reason)||str(v.note)].filter(Boolean).join(' · ')})),canOpen:canAt(ctx,P.view,pathOf(linked),scope)}:null};
            const photoPaths = objs(d.photos).map((p) => str(p.path));
            const urls = await Promise.all(photoPaths.map((p) => signedUrl(p)));
            return {
                ...wrOut(doc),
                progress,conversionDraft:object(d.conversionDraft),linkedOrders:linkedOrders.map(x=>{const a=x.data,owner=responsibilityFor(routing,a,'wo').responsibility,dates=expectedDates(a),terminal=['closed','cancelled'].includes(str(a.status)),summary=summarizeWorkOrderReview(a,currentAt,null);return {code:x.id,title:str(a.title),scope:str(a.solutionScope)||str(a.description),durability:str(a.solutionDurability),status:str(a.status),statusLabel:str(a.workflowLabel)||WO_STATUS[str(a.status)]||str(a.status),owner:owner.name,role:owner.role,pendingAction:owner.stage,expectedStart:dates.expectedStart,expectedEnd:dates.expectedEnd,scheduledStart:str(a.scheduledStart),scheduledEnd:str(a.scheduledEnd),lateDays:dates.expectedEnd&&cycle.today>dates.expectedEnd&&!terminal?Math.floor((Date.parse(cycle.today)-Date.parse(dates.expectedEnd))/86400000):0,completedTasks:summary.completedTasks,taskCount:summary.taskCount,history:[...h(a.history),...h(a.workflowTransitions),...h(a.dateChanges)].sort((a,b)=>a.at.localeCompare(b.at)),canOpen:canAt(ctx,P.view,pathOf(x),scope)};}),
                ...responsibilityFor(routing,doc.data,'wr'),
                description: str(d.description),
                sourceCode: str(d.sourceCode),
                criticalityOriginalLabel: str(d.criticalityOriginalLabel),
                failureModeCode: str(d.failureModeCode),
                failureModeLabel: str(d.failureModeLabel),
                failureDiagnostics:object(d.failureDiagnostics),failureDiagnosticsRequired:d.failureDiagnosticsRequired===true,
                impacts: objs(d.impacts).map((i) => ({ code: str(i.code), label: str(i.label), group: str(i.group) })),
                photos: photoPaths.map((p, i) => ({ token: p, url: urls[i] })),
                gembaTypeCode: str(d.gembaTypeCode), gembaTypeName: str(d.gembaTypeName),
                gembaId: str(d.gembaId), gembaObservationId: str(d.gembaObservationId),
                origin: isObj(d.origin) ? { kind: str(d.origin.kind), woCode: str(d.origin.woCode), taskId: str(d.origin.taskId), taskTitle: str(d.origin.taskTitle) } : null,
                parentWoCode: str(d.parentWoCode),
                assessment: {
                    maintenanceTypeCode: str(d.maintenanceTypeCode),
                    maintenanceCategoryCode: str(d.maintenanceCategoryCode),
        maintenanceCategoryLabel: str(d.maintenanceCategoryLabel),
        maintenanceSubcategoryCode: str(d.maintenanceSubcategoryCode),
        maintenanceSubcategoryLabel: str(d.maintenanceSubcategoryLabel),
        maintenanceTypeLabel: str(d.maintenanceTypeLabel),
                    workTypeCode: str(d.workTypeCode),
                    workTypeLabel: str(d.workTypeLabel),
                    priorityCode: str(d.priorityCode),
                    priorityLabel: str(d.priorityLabel),
                    disciplineCode: str(d.disciplineCode),
                    disciplineLabel: str(d.disciplineLabel),
                    duplicateOf: str(d.duplicateOf),
                    note: str(d.assessmentNote),
                    technicalEvaluation: str(d.technicalEvaluation),
                    natureCode: str(d.natureCode),
                    natureLabel: str(d.natureLabel),
                    severityCode: str(d.severitySetBy) ? str(d.criticalityCode) : '',
                    solutions: objs(d.solutions).map((x) => ({ code: str(x.code), label: str(x.label), group: str(x.group) })),
                    headerIssue: assessmentHeaderIssue(d),
                },
                titleAuto: d.titleAuto === true,
                unitId: str(d.unitId),
                assemblyOptions,
                closure: isObj(d.closure) ? d.closure : null,
                closurePeople: closurePool.people,
                closurePeopleDiagnostic:closurePool.diagnostic,
                closureRejections: objs(d.closureRejections),
                assessmentTasks: objs(d.assessmentTasks),
                assessmentReview: isObj(d.assessmentReview)?d.assessmentReview:{status:'pending'},
                assessmentReviewCurrent: currentReview,
                assessmentStarted: assessmentHasStarted(d),
                returnNote: str(d.returnNote),
                reviewAssignedName: str(d.status) === 'created' && (d.reviewAssignmentSource !== 'workflow' || str(d.reviewRoleCode) !== reviewRole) ? '' : str(d.reviewAssignedName),
                reviewRoleCode: reviewRole,
                reviewRoleName: reviewRole.startsWith('WG:') ? (groupAt(ctx.workGroupPolicy,pathOf(doc))?.name||'Work Group')+' · Assigned reviewer' : reviewRole ? str((await getDoc(`organizations/${ctx.orgId}/positions/${reviewRole}`))?.data.title) || reviewRole : '',
                reviewWorkflowConfigured: !!reviewRole,
                requestApproval: isObj(d.requestApproval)?d.requestApproval:null,
                approvalPreview,
                requestApprovalEnabled:false,
                reviewDecision: str(d.reviewDecision),
                reviewCancellationCategory: str(d.reviewCancellationCategory),
                repeatRequestCode: str(d.repeatRequestCode),
                declineReason: str(d.declineReason),
                history: objs(d.history).map((h) => ({ at: str(h.at), name: str(h.name), action: str(h.action), note: str(h.note) })),
                can,
                assessmentReviewBlockers: reviewBlockers,
                testModeOverride: ctx.role === 'org_super_admin' && ctx.testMode === true,
            };
        }),
    ],

    'POST /api/org/mnt/wr/action': [
        orgRoute('org.mnt.wr.action', null, async (ctx) => withLock(ctx.orgId,'maintenance_operations',async()=>{
            ctx.workGroupPolicy=await loadWorkGroupPolicy(ctx.orgId,ctx.me);
            requireMnt(ctx);
            const action = str(ctx.body.action);
            const note = str(ctx.body.note).trim().slice(0, 500);
            const scope = await scopeOf(ctx);
            const routing=await responsibilityData(ctx);
            const doc = resolvedReviewDoc(routing,await getWr(ctx, str(ctx.body.code)));
            const workflowSettings = await getDoc(`organizations/${ctx.orgId}/maintenance_workflow_settings/default`);
            const reviewRole = reviewRoleOf(ctx,workflowSettings,pathOf(doc));
            const can = wrCan(ctx, doc, scope, reviewRole);
            const ref = `${wrCol(ctx.orgId)}/${doc.id}`;
            const now = nowIso();
            const done = async (fields: Record<string, Plain>, label: string, auditAction: string, details = note) => {
                const group=groupFields(ctx.workGroupPolicy,strs(fields.path||doc.data.path));
                const reassignment=doc.data.reviewRoutingChanged===true?{reviewerUid:str(doc.data.reviewerUid),reviewAssignedName:str(doc.data.reviewAssignedName),reviewRoleCode:str(doc.data.reviewRoleCode),reviewAssignmentSource:'workflow',reviewerAssignedBy:'workflow_refresh',reviewerAssignedAt:now}:{};
                if(doc.data.reviewRoutingChanged===true)await rec(ctx,'mnt.wr.reviewer_rerouted',doc.id,'Previous reviewer '+str(doc.data.reviewRoutingPreviousUid)+'; current reviewer '+str(doc.data.reviewerUid));
                await updateFields(ref, { ...reassignment,...fields,...group,...(str(fields.status)?requestTransition(doc.data,str(fields.status),now,ctx.uid,displayName(ctx),auditAction,details):{}), history: history(doc, ctx, label, details), updatedAt: now });
                const linked = str(fields.assessmentCode) || str(doc.data.assessmentCode);
                if (linked && ASSM_RE.test(linked)) {
                    const assessmentPath = `${assessmentCol(ctx.orgId)}/${linked}`;
                    if (await getDoc(assessmentPath)) {
                        const { status: _requestStatus, ...assessmentFields } = fields;
                        const assessmentStatus = auditAction === 'mnt.assessment.approved' ? 'approved'
                            : auditAction === 'mnt.assessment.returned' ? 'changes_requested'
                            : auditAction === 'mnt.wr.converted' ? 'converted'
                            : auditAction === 'mnt.wr.assessed' || auditAction === 'mnt.wr.task_assessments' ? 'in_progress' : 'created';
                        await updateFields(assessmentPath, { ...assessmentFields,...group, status: assessmentStatus,
                            updatedAt: now, lastAction: label, lastActionBy: ctx.uid });
                    }
                }
                await rec(ctx, auditAction, doc.id, details);
            };
            const deny = (allowed: boolean, why: string) => {
                if (!allowed) throw new HttpError(403, why);
            };
            const l = await lists();
            const assignedReviewer = str(doc.data.reviewerUid) === ctx.uid || (str(doc.data.requestedBy)===ctx.uid&&eligibleReview(ctx,doc,scope,reviewRole));
            const reviewOverride = ctx.role === 'org_super_admin' && ctx.testMode === true;
            if (reviewOverride && ['start_review','close_review','cancel_review','to_assessment','confirm_review','edit'].includes(action) && Number(doc.data.reviewProcessVersion) >= 2) {
                if (!reviewRole) bypass(ctx,'mnt.wr.review_role_unconfigured');
                if (!eligibleReview(ctx,doc,scope,reviewRole)) bypass(ctx,'mnt.wr.workflow_reviewer');
                if (!assignedReviewer && str(doc.data.reviewerUid)) bypass(ctx,'mnt.wr.assigned_reviewer');
            }
            const reviewNew = Number(doc.data.reviewProcessVersion) >= 2;
            const reviewerClassification=()=>{
                try{return reviewRequestClassification(str(doc.data.maintenanceCategoryCode),str(doc.data.maintenanceSubcategoryCode),str(ctx.body.maintenanceSubcategoryCode));}
                catch(e){throw new HttpError(400,e instanceof Error?e.message:'Choose the technical subcategory at review.');}
            };
            if(doc.data.status==='approval_pending'&&!['confirm_review','to_assessment','save_conversion_draft'].includes(action))throw new HttpError(409,'A historical confirmation is pending. An authorized reviewer can confirm and create the Work Order directly.');
            switch (action) {
                case 'edit': {
                    deny(can.edit, 'Only the requester or assigned reviewer can edit before technical assessment is saved.');
                    const finding = await readFinding(l, ctx.body);
                    const priority=ctx.body.priorityCode===undefined?null:pick(l.priorities,str(ctx.body.priorityCode),'priority');
                    if (finding.title.length < 3 || finding.description.length < 10 || !finding.sourceCode || !finding.impacts.length)
                        throw new HttpError(400, 'Short title, finding description, source of finding and at least one impact are required.');
                    const titleAuto = !finding.title;
                    if (titleAuto) finding.title = autoTitle({ assemblyName: str(doc.data.assemblyName), unitName: str(doc.data.unitName) });
                    const existing = objs(doc.data.photos).map((p) => str(p.path));
                    const photos = readPhotos(ctx, ctx.body.photos, existing);
                    // A work request can be edited and submitted without any photo.
                    await done({ ...finding, ...(priority?{priorityCode:priority.code,priorityLabel:priority.label}:{}), titleAuto, photos: photos.map((p) => ({ path: p, addedAt: now })) }, ctx.uid===str(doc.data.requestedBy)?'Edited by requester':'Edited by assigned reviewer', 'mnt.wr.edited', finding.title+(priority&&priority.code!==str(doc.data.priorityCode)?' · Priority: '+(str(doc.data.priorityLabel)||'Not set')+' → '+priority.label:''));
                    return { ok: true };
                }
                case 'resubmit':
                    deny(can.resubmit, 'Only the requester can resubmit a returned request.');
                    if(str(doc.data.title).length<3||doc.data.titleAuto===true||str(doc.data.description).length<10||!str(doc.data.sourceCode)||!objs(doc.data.impacts).length)
                        throw new HttpError(409,'Complete the mandatory title, finding description and source before resubmitting.');
                    await done({ status: 'submitted', returnNote: '', assessmentReview: null }, 'Resubmitted', 'mnt.wr.resubmitted');
                    return { ok: true };
                case 'cancel':
                    deny(can.cancel, 'Only the requester can cancel before technical assessment is saved.');
                    if (note.length < 5) throw new HttpError(400, 'Give the reason for cancelling (at least 5 characters).');
                    confirmCode(ctx, doc);
                    await done({ status: 'cancelled', cancelReason: note, closedAt: now }, 'Cancelled', 'mnt.wr.cancelled');
                    return { ok: true };
                case 'enrich': {
                    // Legacy older clients only: new screens use requester Edit and independent Work Assessment.
                    deny(can.enrich, 'You cannot change this request outside the allowed workflow.');
                    if (str(ctx.body.failureModeCode)) throw new HttpError(400, 'Failure mode is selected in Work Assessment, not the work request.');
                    const d = doc.data;
                    const fields: Record<string, Plain> = {};
                    const changes: string[] = [];
                    const asmId = str(ctx.body.assemblyId);
                    if (asmId && asmId !== str(d.assemblyId)) {
                        const perm = canAt(ctx, P.WR_review, pathOf(doc), scope) ? P.WR_review : P.assessment_edit;
                        const place = await assemblyContext(ctx, asmId, perm);
                        if (!place.unit || place.unit.id !== str(d.unitId))
                            throw new HttpError(409, `Choose an assembly of ${str(d.unitCode)} ${str(d.unitName)}. The equipment of a request does not change.`);
                        if (objs(d.assessmentTasks).length)
                            throw new HttpError(409, 'Tasks are already assessed against the current assembly. Change the assembly before assessing tasks.');
                        Object.assign(fields, {
                            assemblyId: place.assembly!.id, assemblyCode: place.assembly!.code, assemblyName: place.assembly!.name,
                            path: place.path.map((x) => x.id),
                        });
                        changes.push(`Assembly ${str(d.assemblyCode) || 'not set'} → ${place.assembly!.code} ${place.assembly!.name}`);
                    }
                    const f = await readFinding(l, ctx.body);
                    const keep = (label: string) => { throw new HttpError(409, `${label} was recorded by the requester and is kept as written.`); };
                    if (f.title && f.title !== str(d.title)) {
                        if (d.titleAuto === true || !str(d.title)) { fields.title = f.title; fields.titleAuto = false; changes.push(`Title: ${f.title}`); }
                        else keep('The title');
                    }
                    if (f.description && f.description !== str(d.description)) {
                        if (!str(d.description)) { fields.description = f.description; changes.push('Description added'); }
                        else keep('The description');
                    }
                    if (f.sourceCode && f.sourceCode !== str(d.sourceCode)) {
                        if (!str(d.sourceCode)) { Object.assign(fields, { sourceCode: f.sourceCode, sourceLabel: f.sourceLabel, sourceGroup: f.sourceGroup }); changes.push(`Source: ${f.sourceGroup} · ${f.sourceLabel}`); }
                        else keep('The source');
                    }
                    if (f.impacts.length) {
                        const had = objs(d.impacts).map((i) => str(i.code));
                        const added = f.impacts.filter((i) => !had.includes(i.code));
                        if (had.length + added.length > MAX_IMPACTS) throw new HttpError(400, `A request holds up to ${MAX_IMPACTS} impacts.`);
                        if (added.length) { fields.impacts = [...objs(d.impacts), ...added] as unknown as Plain; changes.push(`Impacts added: ${added.map((i) => i.label).join(', ')}`); }
                    }
                    if (f.criticalityCode && f.criticalityCode !== str(d.criticalityCode)) {
                        if (!str(d.criticalityCode)) { Object.assign(fields, { criticalityCode: f.criticalityCode, criticalityLabel: f.criticalityLabel, criticalityColor: f.criticalityColor }); changes.push(`Criticality: ${f.criticalityLabel}`); }
                        else keep('The criticality');
                    }
                    const existing = objs(d.photos).map((x) => str(x.path));
                    const newPhotos = [...new Set(strs(ctx.body.addPhotos))].filter((x) => !existing.includes(x));
                    if (newPhotos.length) {
                        readPhotos(ctx, newPhotos);
                        fields.photos = [...objs(d.photos), ...newPhotos.map((x) => ({ path: x, addedAt: now, addedBy: ctx.uid }))] as unknown as Plain;
                        changes.push(`${newPhotos.length} photo(s) added`);
                    }
                    if (!changes.length) throw new HttpError(400, 'Nothing new to add.');
                    await done(fields, 'Details added', 'mnt.wr.enriched', changes.join(' · '));
                    return { ok: true };
                }
                case 'assign_review':
                    throw new HttpError(403, 'Reviewer assignment is controlled by Maintenance Workflows, not by the requester or another employee.');
                case 'close_review': {
                    // Fixed on the spot: no planning needed. Recorded with cause, solution and maintenance type (the
                    // same maintenance type list Finance uses for GL account rules); closure is immediate.
                    deny(can.close, 'You cannot close this request without the required closure authority and a closable stage.');
                    const classification=reviewerClassification();
                    const classifiedDoc={...doc,data:{...doc.data,...classification}};
                    const failureMode = pickGrouped(l.failureModes,str(ctx.body.failureModeCode),'failure mode')!;
                    const solutionCodes = [...new Set(strs(ctx.body.solutionCodes).length ? strs(ctx.body.solutionCodes) : strs([ctx.body.solutionCode]))];
                    if (!solutionCodes.length || solutionCodes.length > 5) throw new HttpError(400,'Choose between 1 and 5 solution types.');
                    const solutionTypes = solutionCodes.map(code=>pickGrouped(l.solutions,code,'solution type')!);
                    const closedBy = str(ctx.body.closedByUid);
                    const closurePool=closureExecutionPeople(routing,pathOf(doc));
                    const executor=closurePool.people.find(p=>p.uid===closedBy);
                    if(!executor)throw new HttpError(403,closurePool.diagnostic||'Closed by must be an eligible employee assigned maintenance execution rights (MNT.WO.execute) in this Work Group.');
                    const closedByName=executor.name;
                    const closedDate = str(ctx.body.closedDate);
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(closedDate) || !Number.isFinite(Date.parse(closedDate))
                        || new Date(closedDate).toISOString().slice(0,10)!==closedDate
                        || closedDate > new Date(Date.now() + 14 * 3600_000).toISOString().slice(0, 10) || closedDate < str(doc.data.requestedAt).slice(0, 10))
                        throw new HttpError(400, 'Choose a closure date from the request date up to today.');
                    const durationMinutes = Number(ctx.body.durationMinutes);
                    if (!Number.isInteger(durationMinutes) || durationMinutes <= 0 || durationMinutes > 525600)
                        throw new HttpError(400, 'Enter the actual time taken in whole minutes (greater than zero).');
                    const classifications = {
                        noSparesOrServices:ctx.body.noSparesOrServices===true,
                        failureModeCode:failureMode.code, failureModeLabel:failureMode.label, failureModeGroup:failureMode.group,
                        solutionCode:solutionTypes[0].code, solutionLabel:solutionTypes[0].label, solutionGroup:solutionTypes[0].group,
                        solutions:solutionTypes.map(s=>({code:s.code,label:s.label,group:s.group})),
                        closedBy, closedByName, closedByRole:executor.role,closedByPositionCode:executor.positionCode,closedByGenericRole:executor.genericRole,recordedBy:ctx.uid, recordedByName:displayName(ctx), recordedAt:now,
                    };
                    if (ctx.body.noSparesOrServices!==true)throw new HttpError(400,'Confirm no spare parts or external services were used. Otherwise use the assessed work order route.');
                    const mtype=pick(l.maintenanceTypes,requestEngineType(str(doc.data.maintenanceCategoryCode))||str(ctx.body.maintenanceTypeCode),'maintenance type')!;
                    if (reviewNew) {
                        if (!['under_review','returned'].includes(str(doc.data.status)) || (!assignedReviewer && !reviewOverride && !(doc.data.status==='returned'&&!str(doc.data.reviewerUid)&&eligibleReview(ctx,doc,scope,reviewRole))))
                            throw new HttpError(403, 'Only the assigned or eligible workflow reviewer can close a returned request.');
                        const cause = pickGrouped(l.rootCauses, str(ctx.body.causeCode), 'failure cause')!;
                        const description = str(ctx.body.description).trim().slice(0, 2000);
                        if (description.length < 10) throw new HttpError(400, 'Describe what was done (at least 10 characters).');
                        const closure = { ...classifications, causeCode: cause.code, causeLabel: cause.label, causeGroup: cause.group,
                            description, dateClosed: closedDate, durationMinutes,maintenanceTypeCode:mtype.code,maintenanceTypeLabel:mtype.label, by: ctx.uid,
                            name: displayName(ctx), at: now };
                        const woCode=await closeRequestWithOrder(ctx,classifiedDoc,closure,{...classification,reviewDecision:'closed',failureModeCode:failureMode.code,failureModeLabel:failureMode.group+' · '+failureMode.label,solutions:classifications.solutions,maintenanceTypeCode:mtype.code,maintenanceTypeLabel:mtype.label,reviewer:ctx.uid,reviewerName:displayName(ctx),reviewCompletedAt:now});
                        return {ok:true,woCode};
                    }
                    const cause = pickGrouped(l.rootCauses, str(ctx.body.causeCode), 'cause')!;
                    const solution = solutionTypes[0];
                    const description = str(ctx.body.description).trim().slice(0, 2000);
                    if (description.length < 10) throw new HttpError(400, 'Describe what was done (at least 10 characters).');
                    const closure = {
                        ...classifications,
                        causeCode: cause.code, causeLabel: cause.label, causeGroup: cause.group,
                        solutionCode: solution.code, solutionLabel: solution.label, solutionGroup: solution.group,
                        maintenanceTypeCode: mtype.code, maintenanceTypeLabel: mtype.label,
                        description, dateClosed:closedDate,durationMinutes, by: ctx.uid, name: displayName(ctx), at: now,
                    };
                    const woCode=await closeRequestWithOrder(ctx,classifiedDoc,closure,{...classification,reviewDecision:'closed',failureModeCode:failureMode.code,failureModeLabel:failureMode.group+' · '+failureMode.label,solutions:classifications.solutions,maintenanceTypeCode:mtype.code,maintenanceTypeLabel:mtype.label,reviewer:ctx.uid,reviewerName:displayName(ctx),reviewCompletedAt:now});
                    return {ok:true,woCode};
                }
                case 'close_pending_request':{
                    deny(can.confirmClosure,'You cannot close this historical request.');
                    const closure=object(doc.data.closure);
                    if(closure.noSparesOrServices===true){const woCode=await closeRequestWithOrder(ctx,doc,closure,{reviewDecision:'closed'});return {ok:true,woCode};}
                    await done({status:'closed',closedAt:now,reviewDecision:'closed'},'Work request closed','mnt.wr.closed_at_review');return {ok:true};
                }
                case 'confirm_closure':
                case 'reject_closure':throw new HttpError(409,'Closure confirmation is no longer required. Use Close request.');
                case 'start_review':
                    if (wrStatus(doc) === 'created' && !reviewRole && !reviewOverride)
                        throw new HttpError(409, 'Configure MNT.WR.REVIEW in Maintenance Workflows before proceeding.');
                    deny(can.startReview, 'You are not the assigned workflow reviewer or lack the required job role and security permission.');
                    await done({ status: 'under_review', reviewer: ctx.uid, reviewerUid: ctx.uid, reviewerName: displayName(ctx),
                        reviewAssignedName: displayName(ctx), reviewStartedAt: now,
                        ...(reviewNew ? {reviewRoleCode: reviewRole, reviewAssignmentSource: 'workflow', reviewerAssignedBy:reviewOverride && (!eligibleReview(ctx,doc,scope,reviewRole) || (str(doc.data.reviewerUid) && !assignedReviewer)) ? 'test_override' : 'workflow', reviewerAssignedAt: str(doc.data.reviewerAssignedAt) || now,
                            reviewWorkflowVersion:groupAt(ctx.workGroupPolicy,pathOf(doc))?ctx.workGroupPolicy!.config.version:Number(workflowSettings?.data.version)||0} : {}) }, 'Review started', 'mnt.wr.review_started', '');
                    return { ok: true };
                case 'cancel_review': {
                    deny(can.reviewCancel, 'Only the assigned reviewer can cancel during review.');
                    const category = str(ctx.body.category);
                    if (!REVIEW_CANCELLATION_REASONS.includes(category as typeof REVIEW_CANCELLATION_REASONS[number]))
                        throw new HttpError(400, 'Choose a cancellation reason category.');
                    const reason = clean(ctx.body.reason, 500);
                    if (reason.length < 10) throw new HttpError(400, 'Provide a cancellation reason of at least 10 characters.');
                    let repeatRequestCode = '';
                    if (category === 'repeat') {
                        repeatRequestCode = str(ctx.body.repeatRequestCode);
                        if (!WR_RE.test(repeatRequestCode) || repeatRequestCode === doc.id)
                            throw new HttpError(400, 'Choose a different existing work request for the same equipment.');
                        const other = await getWr(ctx, repeatRequestCode);
                        if (str(other.data.unitId) !== str(doc.data.unitId) || ['cancelled','declined'].includes(wrStatus(other)))
                            throw new HttpError(400, 'The repeat request must exist on the same equipment and must not be canceled.');
                    }
                    await done({ status: 'cancelled', reviewDecision: 'cancelled', reviewCancellationCategory: category,
                        repeatRequestCode, cancelReason: reason, closedAt: now, reviewCompletedAt: now,
                        reviewedBy: ctx.uid, reviewerName: displayName(ctx) },
                        'Canceled during review', 'mnt.wr.review_cancelled',
                        `${category}${repeatRequestCode ? ' · repeat of '+repeatRequestCode : ''}: ${reason}`);
                    return { ok: true };
                }
                case 'approve_request':
                case 'return_request_approval':throw new HttpError(409,'Work Request approval is retired. Confirm through the authorized Work Request reviewer.');
                case 'save_conversion_draft': {
                    deny(can.toAssessment&&canAt(ctx,P.assessment_edit,pathOf(doc),scope),'Work Request classification authority required.');
                    if(groupAt(ctx.workGroupPolicy,pathOf(doc)))await requireMaintenanceRole(ctx,'MNT.WR.ASSESS',pathOf(doc));
                    const draft=object(ctx.body.classification);if(JSON.stringify(draft).length>110000)throw new HttpError(400,'Conversion draft too large.');
                    await done({conversionDraft:{...draft,updatedAt:now,updatedBy:ctx.uid}},'Technical classification draft saved','mnt.wr.conversion_draft');return {ok:true};
                }
                case 'confirm_review':
                case 'to_assessment': {
                    if(action==='confirm_review'||Number(doc.data.reviewProcessVersion)>=3){
                        if(str(doc.data.woCode)){if(!can.view)throw new HttpError(403,'Work request is outside your access.');if(str(doc.data.status)!=='confirmed')throw new HttpError(409,'This request already has a different review outcome.');return {ok:true,woCode:str(doc.data.woCode),woCodes:strs(doc.data.woCodes).length?strs(doc.data.woCodes):[str(doc.data.woCode)]};}
                        deny(can.toAssessment,'Only the assigned reviewer can confirm this request.');
                        const classification=reviewerClassification();
                        const classifiedDoc={...doc,data:{...doc.data,...classification}};
                        if(str(doc.data.title).length<3||doc.data.titleAuto===true||str(doc.data.description).length<10||!str(doc.data.sourceCode)||!objs(doc.data.impacts).length)throw new HttpError(400,'Complete the request title, finding, source and impacts before confirmation.');
                        const type=pick(l.maintenanceTypes,requestEngineType(str(doc.data.maintenanceCategoryCode))||str(ctx.body.maintenanceTypeCode),'maintenance type')!;
                        const previous=object(doc.data.requestApproval);
                        const superseded=doc.data.status==='approval_pending'?{...previous,status:'superseded',decidedBy:ctx.uid,decidedByName:displayName(ctx),decidedAt:now,decisionNote:'Historical Work Request approval retired; confirmed by authorized reviewer.'}:null;
                        const confirmationDoc=superseded?{...classifiedDoc,data:{...classifiedDoc.data,requestApproval:superseded,requestApprovalHistory:[...objs(doc.data.requestApprovalHistory),superseded]}}:classifiedDoc;
                        const raw=ctx.body.classification;
                        if(raw!==undefined){
                            deny(canAt(ctx,P.assessment_edit,pathOf(doc),scope),'Technical classification permission required at this location.');
                            if(groupAt(ctx.workGroupPolicy,pathOf(doc)))await requireMaintenanceRole(ctx,'MNT.WR.ASSESS',pathOf(doc));
                            const woCodes=await confirmClassifiedRequest(ctx,confirmationDoc,type,object(raw),l,scope);return {ok:true,woCode:woCodes[0],woCodes};
                        }
                        const published=await getDoc('module_workspaces/AST/metadata/failureDiagnosticsRelease');
                        if(Number(doc.data.reviewProcessVersion)>=4||published?.data.verified===true)throw new HttpError(409,'Complete Technical Classification and confirm all proposed Work Orders before conversion.');
                        const woCode=await confirmRequestWithOrder(ctx,confirmationDoc,note,type);return {ok:true,woCode,woCodes:[woCode]};
                    }
                    if (str(doc.data.assessmentCode) && str(doc.data.status) === 'to_be_assessed')
                        return { ok: true, assessmentCode: str(doc.data.assessmentCode) };
                    deny(can.toAssessment, 'Only the assigned reviewer can send this request to assessment.');
                    let assessmentCode = '';
                    for (let attempt = 0; attempt < 3; attempt++) {
                        const number = await nextOrgCounter(ctx.orgId, 'assessmentSeq');
                        if (number > 99999999) throw new HttpError(409, 'Work assessment numbers are exhausted.');
                        const candidate = `ASSM_${String(number).padStart(8,'0')}`;
                        const created = await writeDoc(`${assessmentCol(ctx.orgId)}/${candidate}`, {
                            code: candidate, workRequestCode: doc.id,
                            ...groupFields(ctx.workGroupPolicy,pathOf(doc)),path:pathOf(doc),costCenterId:str(doc.data.costCenterId),
                            sourceRequest: { code: doc.id, title: str(doc.data.title), description: str(doc.data.description),
                                unitId: str(doc.data.unitId), unitCode: str(doc.data.unitCode),
                                assemblyId: str(doc.data.assemblyId), assetTag: str(doc.data.assetTag),
                                siteId: str(doc.data.siteId), costCenterId: str(doc.data.costCenterId),
                                impactCodes: objs(doc.data.impacts).map((x) => str(x.code)) },
                            status: 'created', assessmentTasks: [], assessmentTasksVersion: 0,
                            createdAt: now, updatedAt: now, createdBy: ctx.uid, createdByName: displayName(ctx),
                            reviewCompletedAt: now, reviewerUid: ctx.uid, reviewerName: displayName(ctx),
                        }, { exists: false });
                        if (created) { assessmentCode = candidate; break; }
                    }
                    if (!assessmentCode) throw new HttpError(409, 'Could not create a unique work assessment.');
                    try {
                        await done({ status: 'to_be_assessed', assessmentCode, reviewDecision: 'to_be_assessed',
                            reviewCompletedAt: now, reviewer: ctx.uid, reviewerName: displayName(ctx) },
                            'Sent for work assessment', 'mnt.wr.to_assessment', assessmentCode);
                    } catch (error) {
                        await deleteDoc(`${assessmentCol(ctx.orgId)}/${assessmentCode}`).catch(() => undefined);
                        throw error;
                    }
                    return { ok: true, assessmentCode };
                }
                case 'assess': {
                    // The technical verification of the need and the proposed solution.
                    deny(can.assess, 'You cannot assess this request.');
                    const b = ctx.body;
                    const evaluation = str(b.technicalEvaluation).trim().slice(0, 3000);
                    if (evaluation.length < 20) throw new HttpError(400, 'Write the technical evaluation of the request (at least 20 characters).');
                    const nature = pickGrouped(l.failureModes, str(b.natureCode), 'failure mode')!;
                    // Empty explicitly selects equipment; omitted retains the current assembly.
                    const selectedAssembly = b.assemblyId === undefined ? str(doc.data.assemblyId) : str(b.assemblyId);
                    const assemblyPatch: Record<string, Plain> = {};
                    if (selectedAssembly !== str(doc.data.assemblyId)) {
                        if (objs(doc.data.assessmentTasks).length || str(doc.data.assessmentTasksAt))
                            throw new HttpError(409, 'Task assessment has started; the assembly cannot be changed.');
                        const place = await assemblyContext(ctx, selectedAssembly || str(doc.data.unitId), P.assessment_edit, !selectedAssembly);
                        if ((selectedAssembly && !place.assembly) || !place.unit || place.unit.id !== str(doc.data.unitId))
                            throw new HttpError(409, `Choose an assembly of ${str(doc.data.unitCode)} ${str(doc.data.unitName)}. The equipment of a request cannot change.`);
                        if (place.defaultAssetTag !== str(doc.data.assetTag))
                            throw new HttpError(409, 'The assembly does not match the equipment-linked asset of the work request.');
                        Object.assign(assemblyPatch, {
                            assemblyId: place.assembly?.id || '', assemblyCode: place.assembly?.code || '', assemblyName: place.assembly?.name || '',
                            path: place.path.map((x) => x.id),
                        });
                    }
                    const crit = pick(l.criticality, str(b.severityCode), 'severity')!;
                    const solutionCodes = [...new Set(strs(b.solutionCodes))];
                    if (!solutionCodes.length || solutionCodes.length > 5) throw new HttpError(400, 'Choose between 1 and 5 solution categories.');
                    const solutions = solutionCodes.map((c) => findIn(l.solutions, c));
                    if (solutions.some((x) => !x)) throw new HttpError(400, 'Choose solution categories from the list.');
                    const mtype = pick(l.maintenanceTypes, str(b.maintenanceTypeCode), 'maintenance type')!;
                    const prio = pick(l.priorities, str(doc.data.priorityCode), 'priority', false);
                    const duplicateOf = str(b.duplicateOf);
                    if (duplicateOf && (!WR_RE.test(duplicateOf) || duplicateOf === doc.id)) throw new HttpError(400, 'Enter a valid related work request number.');
                    const changedCrit = crit.code !== str(doc.data.criticalityCode);
                    await done(
                        {
                            ...assemblyPatch,
                            technicalEvaluation: evaluation,
                            natureCode: nature.code,
                            natureLabel: `${nature.group} · ${nature.label}`,
                            // Retain legacy consumers' names, updated exclusively by assessment.
                            failureModeCode: nature.code,
                            failureModeLabel: `${nature.group} · ${nature.label}`,
                            solutions: solutions.map((x) => ({ code: x!.code, label: x!.label, group: x!.group })) as unknown as Plain,
                            maintenanceTypeCode: mtype.code,
                            maintenanceTypeLabel: mtype.label,
                            ...(prio ? { priorityCode: prio.code, priorityLabel: prio.label } : {}),
                            criticalityCode: crit.code,
                            criticalityLabel: crit.label,
                            criticalityColor: crit.color,
                            severitySetBy: ctx.uid,
                            ...(changedCrit && str(doc.data.criticalityCode) && !str(doc.data.criticalityOriginalLabel) ? { criticalityOriginalLabel: str(doc.data.criticalityLabel) } : {}),
                            duplicateOf,
                            assessmentNote: note,
                            assessedBy: ctx.uid,
                            assessedByName: displayName(ctx),
                            assessedAt: now,
                            assessmentReview: null,
                        },
                        'Assessed',
                        'mnt.wr.assessed',
                        `${nature.group} · ${nature.label} · severity ${crit.label} · ${solutions.map((x) => x!.label).join(', ')} · ${mtype.label}${changedCrit ? ` · criticality ${str(doc.data.criticalityLabel) || 'not set'} → ${crit.label}` : ''}${note ? ` · ${note}` : ''}`
                    );
                    return { ok: true };
                }
                case 'save_task_assessment': {
                    deny(can.assess, 'You cannot assess this request.');
                    if (!str(doc.data.unitId)) throw new HttpError(409, 'A valid equipment location is required before assessing tasks.');
                    let tasks;
                    try{
                        const matrixDoc=await getDoc(`organizations/${ctx.orgId}/saf/risk_matrix`);
                        const matrix=(matrixDoc?.data?.configuration||defaultMaintenanceRiskMatrix) as RiskMatrix;
                        // Test-mode safety bypass (super admin only): a task may be saved without its risk assessment
                        // and with an intolerable residual risk; each relaxed rule is recorded in the test mode audit.
                        const safetyOff=await safetyBypassActive(ctx),raw=Array.isArray(ctx.body.tasks)?objs(ctx.body.tasks):[];
                        const unassessed=safetyOff?raw.filter(t=>!(Array.isArray(t.risk)&&t.risk.length)).map(t=>str(t.id)).filter(Boolean):[];
                        const allowMissingRisk=unassessed.length>0&&relaxSafety(true,ctx,'assessment.task_risk_missing');
                        tasks=finalizeAssessedTaskRisks(validateAssessmentTasks(ctx.body.tasks,new Set(allowMissingRisk?unassessed:[])),matrix,safetyOff?()=>relaxSafety(true,ctx,'assessment.intolerable_residual_risk'):undefined);
                    } catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid assessment tasks.');}
                    tasks=await verifiedTaskMaintenanceTypes(tasks);
                    // Every task owns its parts/services/tools/risk. Legacy header-level
                    // spares/services are deliberately not written by this action.
                    const hierarchy=await serviceCatalogHierarchy();
                    if(hierarchy.categories.length){
                        for(const task of tasks)for(const service of task.services){
                            const sub=hierarchy.subcategories.find(c=>c.code===service.subcategoryCode&&c.categoryCode===service.categoryCode);
                            const family=hierarchy.families.find(c=>c.code===service.classCode&&c.subcategoryCode===service.subcategoryCode);
                            if(!sub||!family)throw new HttpError(400,'Choose a valid service category, subcategory and family/class from the approved hierarchy.');
                        }
                    }
                    await verifyAssessedTaskChoices(ctx,doc,tasks);
                    tasks=await prepareMaintenanceAssessment(ctx,doc,tasks);
                    for(const t of tasks){if(t.externalResource)throw new HttpError(400,'External specialists must be attached to a service.');}
                    const allProposed=tasks.flatMap(t=>t.services.flatMap(x=>x.proposedVendorIds));
                    if(allProposed.length){
                        const vendors=await listDocs(`organizations/${ctx.orgId}/vendors`);
                        const approved=new Set(vendors.filter(v=>str(v.data.status)==='approved'&&objs(v.data.scopes).some(x=>str(x.kind)==='service')).map(v=>v.id));
                        if(allProposed.some(id=>!approved.has(id)))throw new HttpError(400,'Choose proposed service vendors from the approved service vendor list.');
                    }
                    const version=(Number(doc.data.assessmentTasksVersion)||0)+1;
                    const assemblyId=str(doc.data.assemblyId);
                    for(const task of tasks){
                        const dest=`organizations/${ctx.orgId}/asset_task_templates/${task.assemblyId||assemblyId||task.equipmentId||str(doc.data.unitId)}_${task.id}`;
                        const adopted=await getDoc(dest);
                        if(task.templateStatus==='existing'&&(!adopted||str(adopted.data.status)!=='approved'))
                            throw new HttpError(400,'Selected reusable task has not been validated for this equipment or assembly.');
                        if(task.templateStatus==='existing'&&!sameTemplate(adopted.data.task,task))task.templateStatus='pending_validation';
                    }
                    // Snapshot each newly created task as a separate validation candidate.
                    // These entries are not active equipment/assembly templates yet.
                    for(const task of tasks.filter(t=>t.templateStatus!=='existing')){
                        const id=`${doc.id}_${task.id}_v${version}`;
                        await writeDoc(`organizations/${ctx.orgId}/asset_task_proposals/${id}`,{
                            wrCode:doc.id,assemblyId:task.assemblyId||assemblyId,equipmentId:task.equipmentId||str(doc.data.unitId),assetTag:str(doc.data.assetTag),taskId:task.id,
                            description:task.description,task:task as unknown as Plain,assessmentVersion:version,
                            status:'pending_validation',createdBy:ctx.uid,createdAt:now
                        },{exists:false});
                    }
                    const summary=summarizeAssessmentTasks(tasks);
                    await done({assessmentTasks:tasks as unknown as Plain,assessmentTasksBy:ctx.uid,
                        assessmentTasksAt:now,assessmentTasksVersion:version,assessmentReview:null},
                        'Task assessments saved','mnt.wr.task_assessments',JSON.stringify(summary));
                    return {ok:true,summary};
                }
                case 'review_assessment':
                case 'return_assessment': {
                    if(str(doc.data.woCode)||!['under_review','to_be_assessed'].includes(str(doc.data.status)))throw new HttpError(409,'The work request is not in assessment or has already been converted.');
                    need(ctx,P.assessment_review,pathOf(doc),scope);
                    const role=await requireConfiguredMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',pathOf(doc));
                    const issue=reviewIssue(ctx,doc.data);
                    if(issue)throw new HttpError(409,issue);
                    {const header=assessmentHeaderIssue(doc.data);if(header)throw new HttpError(409,header);}
                    if(note.length<10)throw new HttpError(400,'Provide technical review notes (at least 10 characters).');
                    if(action==='return_assessment'){
                        await done({assessmentReview:{status:'changes_requested',version:Number(doc.data.assessmentTasksVersion)||0,
                            by:ctx.uid,name:displayName(ctx),at:now,note,jobRole:role.role}},
                            'Assessment returned for correction','mnt.assessment.returned',note);
                        return {ok:true};
                    }
                    const snapshot=approvedAssessmentSnapshot(doc.data,ctx.uid,displayName(ctx),role.role,now,note,ctx.role==='org_super_admin' && ctx.testMode===true);
                    await done({assessmentReview:snapshot},'Work assessment approved','mnt.assessment.approved',note);
                    return {ok:true};
                }
                case 'return':
                    deny(can.return, 'You cannot return this request.');
                    if (note.length < 5) throw new HttpError(400, 'Say what information is needed (at least 5 characters).');
                    await done({ status: 'returned', returnNote: note }, 'Returned for information', 'mnt.wr.returned');
                    return { ok: true };
                case 'decline':
                    deny(can.decline, 'You cannot decline this request.');
                    if (note.length < 5) throw new HttpError(400, 'Give the reason for declining (at least 5 characters).');
                    confirmCode(ctx, doc);
                    await done({ status: 'declined', declineReason: note, closedAt: now }, 'Declined', 'mnt.wr.declined');
                    return { ok: true };
                case 'convert': {
                    deny(can.convert, 'You cannot convert this request without the required authority and complete assessment.');
                    const d = doc.data;
                    {const header=assessmentHeaderIssue(d);if(header)throw new HttpError(400,header.replace(/\.$/,' before converting.'));}
                    // The planner sets the scheduled start and end dates of the work order.
                    const scheduledStart = readDate(ctx.body.scheduledStart, 'scheduled start date');
                    const scheduledEnd = readDate(ctx.body.scheduledEnd, 'scheduled end date');
                    if (scheduledStart.length !== 10 || scheduledEnd.length !== 10) throw new HttpError(400, 'Enter the scheduled dates as dates (YYYY-MM-DD).');
                    if (scheduledEnd < scheduledStart) throw new HttpError(400, 'The scheduled end date cannot be before the start date.');
                    if (scheduledStart < now.slice(0, 10)) throw new HttpError(400, 'The scheduled start date cannot be in the past.');
                    if (Date.parse(scheduledEnd) - Date.parse(scheduledStart) > 366 * 86400_000) throw new HttpError(400, 'A work order can be scheduled over at most one year.');
                    const cycle=await getMaintenanceCycle(ctx);validateCycleDates(str(d.maintenanceTypeCode),scheduledStart,scheduledEnd,cycle);
                    if(!objs(d.assessmentTasks).length) throw new HttpError(409,'Complete the task-by-task work assessment, including spares, services and each task risk assessment, before conversion.');
                    await ensureCurrentAssessmentApproval(ctx,d);
                    await requireConfiguredMaintenanceRole(ctx,'MNT.WR.CONVERT',pathOf(doc));
                    confirmCode(ctx, doc);
                    const keys = ['assemblyId', 'assemblyCode', 'assemblyName', 'unitId', 'unitCode', 'unitName', 'costCenterId', 'costCenterCode', 'costCenterName', 'siteId', 'siteCode', 'siteName', 'assetTag', 'assetName', 'assetClass', 'title', 'description', 'criticalityCode', 'criticalityLabel', 'criticalityColor', 'maintenanceTypeCode', 'maintenanceTypeLabel', 'workTypeCode', 'workTypeLabel', 'priorityCode', 'priorityLabel', 'disciplineCode', 'disciplineLabel', 'technicalEvaluation', 'natureCode', 'natureLabel', 'failureModeCode', 'failureModeLabel'];
                    const base: Record<string, Plain> = Object.fromEntries(keys.map((k) => [k, str(d[k])]));
                    base.path = strs(d.path);
                    base.assessmentTasks = objs(d.assessmentTasks) as unknown as Plain;
                    base.assessmentTasksVersion = Number(d.assessmentTasksVersion)||1;
                    base.assessmentTasksAt = str(d.assessmentTasksAt);
                    base.assessedAt = str(d.assessedAt);
                    base.requestedBy = str(d.requestedBy);
                    base.assessedBy = str(d.assessedBy);
                    base.assessmentTasksBy = str(d.assessmentTasksBy);
                    base.assessmentReview = d.assessmentReview as Plain;
                    base.solutions = objs(d.solutions) as unknown as Plain;
                    base.scheduledStart = scheduledStart;
                    base.scheduledEnd = scheduledEnd;
                    Object.assign(base,newExpectedDates(scheduledStart,scheduledEnd));base.initialScheduledStart=scheduledStart;base.initialScheduledEnd=scheduledEnd;base.cycleAdmission={startDay:cycle.startDay,timeZone:cycle.timeZone,earliest:cycleRestricted(str(d.maintenanceTypeCode))?cycle.nextStart:cycle.today,at:now,version:cycle.version};
                    base.convertedBy = ctx.uid;
                    const woCode = await createWo(ctx, base, doc.id);
                    await done({ ...(str(d.status)==='to_be_assessed'?{}:{status:'converted'}), woCode, convertedBy: ctx.uid, convertedByName: displayName(ctx), convertedAt: now }, `Converted to ${woCode}`, 'mnt.wr.converted', woCode);
                    await rec(ctx, 'mnt.wo.created', woCode, `From ${doc.id}`);
                    return { ok: true, woCode };
                }
                default:
                    throw new HttpError(400, 'Unknown action.');
            }
        })),
    ],

    // ----- Work orders -----

    // Legacy endpoint fails closed: work orders originate from approved Work Requests only.
    'POST /api/org/mnt/wo/create': [
        orgRoute('org.mnt.wo.create',null,async()=>{
            throw new HttpError(409,'Direct work order creation is disabled. Complete and approve a Work Request assessment first, or use the controlled no-resource request closure route.');
        })
    ],

    'POST /api/org/mnt/wo/list': [
        orgRoute('org.mnt.wo.list', null, async (ctx) => {
            requireMnt(ctx);
            const view = str(ctx.body.view);
            const scope = await scopeOf(ctx);
            const groups: Record<string, string[]> = {
                assessment: ['planning','plan_ready'],
                planning: ['planning', 'plan_ready'],
                execution: ['released', 'scheduled', 'in_progress'],
                verification: ['completed', 'verified'],
                closed: ['closed', 'cancelled'],
            };
            const routing=await responsibilityData(ctx,true);
            const visible = (await listDocs(woCol(ctx.orgId)))
                .filter((d) => canAt(ctx, P.view, pathOf(d), scope)||outsideExecutionAccess(ctx.workGroupPolicy,d))
                .filter(d=>!str(ctx.body.maintenanceCategoryCode)||str(d.data.maintenanceCategoryCode)===str(ctx.body.maintenanceCategoryCode))
                .filter((d) => (groups[view] ? groups[view].includes(str(d.data.status)) : view === 'mine' ? objs(d.data.assignees).some((a) => str(a.uid) === ctx.uid) || str(d.data.plannedBy) === ctx.uid : true))
                .sort((a, b) => b.id.localeCompare(a.id));
            const rows=[];for(let i=0;i<visible.length;i+=8){const batch=await Promise.all(visible.slice(i,i+8).map(d=>syncWorkOrderState(ctx,d)));rows.push(...batch.filter(d=>view==='assessment'?['WO010','WO020'].includes(str(d.data.workflowCode)):view==='planning'?!['WO010','WO020'].includes(str(d.data.workflowCode)):true).map(d=>({...woOut(d),...responsibilityFor(routing,d.data,'wo')})));}
            const legacyAssessmentCount=(await listDocs(wrCol(ctx.orgId))).filter(d=>!str(d.data.woCode)&&(str(d.data.status)==='to_be_assessed'||wrStatus(d)==='under_review'&&Number(d.data.reviewProcessVersion)<2)&&canAt(ctx,P.view,pathOf(d),scope)&&[P.assessment_edit,P.assessment_review,P.WR_convert].some(p=>canAt(ctx,p,pathOf(d),scope))).length;
            return { rows,testDeletionEnabled:testDeletionEnabled(ctx),legacyAssessmentCount };
        }),
    ],

    'POST /api/org/mnt/wr/failure-master': [orgRoute('org.mnt.wr.failure_master','MNT.assessment.edit',async ctx=>{
        requireMnt(ctx);const routing=await responsibilityData(ctx),doc=resolvedReviewDoc(routing,await getWr(ctx,str(ctx.body.code))),scope=await scopeOf(ctx);
        const settings=await getDoc('organizations/'+ctx.orgId+'/maintenance_workflow_settings/default');
        if(!wrCan(ctx,doc,scope,reviewRoleOf(ctx,settings,pathOf(doc))).toAssessment||!canAt(ctx,P.assessment_edit,pathOf(doc),scope))throw new HttpError(403,'Work Request review and technical classification authority required.');
        if(groupAt(ctx.workGroupPolicy,pathOf(doc)))await requireMaintenanceRole(ctx,'MNT.WR.ASSESS',pathOf(doc));
        const master=await getPublishedFailureMaster();return {...master,notification:{code:doc.id,title:str(doc.data.title),description:str(doc.data.description)}};
    })],
    'POST /api/org/mnt/wo/failure-master': [orgRoute('org.mnt.wo.failure_master','MNT.assessment.edit',async ctx=>{
        requireMnt(ctx);const doc=await getWo(ctx,str(ctx.body.code));const scope=await scopeOf(ctx);if(!woCan(ctx,doc,scope,await lists()).view)throw new HttpError(403,'Work Order outside your access.');
        const wrCode=str(doc.data.wrCode);const request=WR_RE.test(wrCode)?await getDoc(wrCol(ctx.orgId)+'/'+wrCode):null;
        const linked=request&&(str(request.data.woCode)===doc.id||str(request.data.woCode)===str(doc.data.rootWoCode))?request.data:null;
        await requireWorkOrderAssessor(ctx,doc);const master=await getPublishedFailureMaster();return {...master,notification:{code:linked?wrCode:'',title:str(linked?.title||doc.data.title),description:str(linked?.description||doc.data.description)}};
    })],
    'POST /api/org/mnt/wo/get': [
        orgRoute('org.mnt.wo.get', null, async (ctx) => {
            requireMnt(ctx);
            const scope = await scopeOf(ctx);
            const doc = await getWo(ctx, str(ctx.body.code));
            const l = await lists();
            const can = woCan(ctx, doc, scope, l);
            if (!can.view) throw new HttpError(403, 'This work order is outside your access.');
            const d = (await syncWorkOrderState(ctx,doc)).data;
            const safety = isObj(d.safety) ? d.safety : {};
            const completion = isObj(d.completion) ? d.completion : {};
            return {
                ...woOut({...doc,data:d}),
                ...responsibilityFor(await responsibilityData(ctx,true),d,'wo'),workflowTransitions:objs(d.workflowTransitions),
                description: str(d.description),
                pmWindowName:str(d.pmWindowName),pmOccurrences:objs(d.pmOccurrences),pmBatchId:str(d.pmBatchId),
                failureModeLabel: str(d.failureModeLabel),
                maintenanceTypeCode: str(d.maintenanceTypeCode),
                workTypeCode: str(d.workTypeCode),
                priorityCode: str(d.priorityCode),
                disciplineCode: str(d.disciplineCode),
                tasks: objs(d.tasks),
                assessmentTasks: objs(d.assessmentTasks),
                spares: objs(d.spares),
                services: objs(d.services),
                tools: str(d.tools),
                executionLocationCode: str(d.executionLocationCode),
                executionLocationLabel: str(d.executionLocationLabel),
                downtimeHours: Number(d.downtimeHours) || 0,
                targetDate: str(d.targetDate),
                plannedByName: str(d.plannedByName),
                plannedAt: str(d.plannedAt),
                safety: {
                    riskCode: str(safety.riskCode),
                    riskLabel: str(safety.riskLabel),
                    hazards: strs(safety.hazards),
                    permits: strs(safety.permits),
                    ppe: strs(safety.ppe),
                    isolation: safety.isolation === true,
                    controls: str(safety.controls),
                    assessedByName: str(safety.assessedByName),
                    assessedAt: str(safety.assessedAt),
                },
                releasedByName: str(d.releasedByName),
                releasedAt: str(d.releasedAt),
                assignees: objs(d.assignees).map((a) => ({ uid: str(a.uid), name: str(a.name) })),
                supervisorName: str(d.supervisorName),
                startedAt: str(d.startedAt),
                timeLogs: objs(d.timeLogs).map((t) => ({ id: str(t.id), name: str(t.name), date: str(t.date), hours: Number(t.hours) || 0, note: str(t.note) })),
                sparesUsed: objs(d.sparesUsed).map((s) => ({ id: str(s.id), description: str(s.description), qty: Number(s.qty) || 0, uom: str(s.uom), unitCost: Number(s.unitCost) || 0, name: str(s.name) })),
                completion: {
                    findings: str(completion.findings),
                    rootCauseLabel: str(completion.rootCauseLabel),
                    solutionLabel: str(completion.solutionLabel),
                    outcomeLabel: str(completion.outcomeLabel),
                    downtimeClassLabel: str(completion.downtimeClassLabel),
                    actualDowntimeHours: Number(completion.actualDowntimeHours) || 0,
                    completedByName: str(d.completedByName),
                    completedAt: str(d.completedAt),
                },
                verification: { typeLabel: str(d.verificationTypeLabel), note: str(d.verificationNote), byName: str(d.verifiedByName), at: str(d.verifiedAt) },
                actuals: actuals(d),
                closeNote: str(d.closeNote),
                cancelReason: str(d.cancelReason),
                history: objs(d.history).map((h) => ({ at: str(h.at), name: str(h.name), action: str(h.action), note: str(h.note) })),
                currency: str(ctx.org.data.currencyCode),
                can,
            };
        }),
    ],

    'POST /api/org/mnt/wo/people': [
        orgRoute('org.mnt.wo.people', null, async (ctx) => {
            requireMnt(ctx);
            if (!canAnywhere(ctx, P.WO_schedule)) throw new HttpError(403, 'You do not have permission to do this.');
            const users = await orgUserMap(ctx.orgId);
            return { people: Array.from(users.entries()).map(([uid, name]) => ({ uid, name })).sort((a, b) => a.name.localeCompare(b.name)) };
        }),
    ],

    'POST /api/org/mnt/catalog-search': [
        orgRoute('org.mnt.catalog_search', null, async (ctx) => {
            requireMnt(ctx);
            // Technical catalogue lookups are needed during open work assessment,
            // before the maintenance planner is involved. Read-only and tenant-authenticated.
            const kind = str(ctx.body.kind) === 'services' ? 'services' : 'materials';
            const q = clean(ctx.body.q, 60);
            if (q.length < 2) return { items: [] };
            return { items: await searchCatalog(kind, q, 25) };
        }),
    ],

    'POST /api/org/mnt/wo/action': [
        orgRoute('org.mnt.wo.action', null, async (ctx) => withLock(ctx.orgId,'maintenance_operations',async()=>{
            ctx.workGroupPolicy=await loadWorkGroupPolicy(ctx.orgId,ctx.me);
            requireMnt(ctx);
            const action = str(ctx.body.action);
            const note = str(ctx.body.note).trim().slice(0, 1000);
            const scope = await scopeOf(ctx);
            const doc = await getWo(ctx, str(ctx.body.code));
            const l = await lists();
            const can = woCan(ctx, doc, scope, l);
            const d = doc.data;
            const b = ctx.body;
            const ref = `${woCol(ctx.orgId)}/${doc.id}`;
            const now = nowIso();
            const done = async (fields: Record<string, Plain>, label: string, auditAction: string, details = note) => {
                await updateFields(ref, { ...fields,...groupFields(ctx.workGroupPolicy,strs(fields.path||doc.data.path)), history: history(doc, ctx, label, details), updatedAt: now });
                await rec(ctx, auditAction, doc.id, details);
                const fresh=await getDoc(ref);if(fresh)try{await syncWorkOrderState(ctx,fresh,auditAction);}catch(e){console.error('Maintenance status refresh failed',doc.id,e);}
            };
            const deny = (allowed: boolean, why: string) => {
                if (!allowed) throw new HttpError(403, why);
            };
            if(action==='create_break_in'){
                if(!can.view||!canAt(ctx,P.WO_close,pathOf(doc),scope))throw new HttpError(403,'Only employees authorized for early closure and break-in orders may create a sub-order.');
                if(!['completed','verified','closed'].includes(str(d.status)))throw new HttpError(409,'Create a break-in sub-order at closure or after the original work order is closed.');
                const description=str(b.description).trim().slice(0,2000),title=str(b.title).trim().slice(0,150),start=str(b.scheduledStart),end=str(b.scheduledEnd);
                if(title.length<3||description.length<10)throw new HttpError(400,'Provide a title and describe the additional work.');
                const cycle=await getMaintenanceCycle(ctx);validateCycleDates(BREAK_IN_TYPE.code,start,end,cycle);
                const {code,rootCode,sequence}=await nextSubOrderCode(ctx.orgId,doc),path=pathOf(doc);
                const base=subOrderBase(d);
                const child:Obj={...base,...groupFields(ctx.workGroupPolicy,path),...await activeMaintenanceSnapshot(ctx),code,title,description,path,wrCode:str(d.wrCode),parentWoCode:doc.id,rootWoCode:rootCode,subOrderSequence:sequence,executionMode:'confirmed_request',breakIn:true,status:'planning',schemaVersion:2,maintenanceTypeCode:BREAK_IN_TYPE.code,maintenanceTypeLabel:BREAK_IN_TYPE.label,initialApprovalFacts:{maintenanceType:BREAK_IN_TYPE.code,priority:str(base.priorityCode),criticality:str(base.criticalityCode)},...newExpectedDates(start,end),scheduledStart:start,scheduledEnd:end,initialScheduledStart:start,initialScheduledEnd:end,startDateMoves:0,cycleAdmission:{startDay:cycle.startDay,timeZone:cycle.timeZone,earliest:cycle.today,at:now,version:cycle.version},assessmentTasks:[],assessmentTasksVersion:0,tasks:[],taskPlanning:{},taskExecution:{},spares:[],services:[],sparesUsed:[],timeLogs:[],createdBy:ctx.uid,createdByName:displayName(ctx),createdAt:now,updatedAt:now,history:history(null,ctx,'Break-in sub-order created from '+doc.id,description),workflowCode:'WO010',workflowLabel:'Awaiting assessment',workflowSince:now,workflowTransitions:[{from:'',to:'WO010',label:'Awaiting assessment',at:now,by:ctx.uid,byName:displayName(ctx),source:'break_in'}]};
                // The parent (including a closed parent) is never rewritten.
                await commit([{path:woCol(ctx.orgId)+'/'+code,fields:child,exists:false}]);await rec(ctx,'mnt.wo.break_in_created',code,'Parent '+doc.id+' · '+description);return {ok:true,woCode:code};
            }
            if(['closed','cancelled'].includes(str(d.status)))throw new HttpError(409,'Closed or cancelled work orders are immutable. Create a break-in sub-order on a closed order for further work.');
            if(action==='cancel'&&(!can.cancel||note.length<5))throw new HttpError(403,'Cancellation requires permission and a reason.');
            if(action==='cancel'){confirmCode(ctx,doc);return executeMaintenanceAction(ctx,doc,'cancel_order_legacy');}
            if(object(d.earlyClosureRequest).at)throw new HttpError(409,'Early closure requested. Use the actual feedback, safety and early closure actions.');
            await enforceMaintenanceTransition(ctx,doc,action==='commit_task_assessment'||action==='submit_committed_assessment'?'save_task_assessment':action);
            switch (action) {
                case 'save_assessment_draft': {
                    await requireWorkOrderAssessor(ctx,doc);
                    const previous=object(d.assessmentDraft),next:Obj={...previous,updatedAt:now,updatedBy:ctx.uid,updatedByName:displayName(ctx)};
                    if(b.header!==undefined){
                        if(d.conversionClassification===true)throw new HttpError(409,'The confirmed request classification is read-only.');
                        const raw=object(b.header),header:Obj={};
                        protectAssessmentSchedule(d,raw);
                        for(const k of ['technicalEvaluation','natureCode','severityCode','maintenanceTypeCode','assemblyId','note','expectedStart','expectedEnd'])if(raw[k]!==undefined)header[k]=str(raw[k]).slice(0,k==='technicalEvaluation'?3000:k==='note'?1000:k==='dateChangeReason'?500:120);
                        header.solutionCodes=strs(raw.solutionCodes).slice(0,5);
                        if(raw.failureDiagnostics!==undefined){if(!isObj(raw.failureDiagnostics)||JSON.stringify(raw.failureDiagnostics).length>75000)throw new HttpError(400,'Invalid diagnostic draft');header.failureDiagnostics=raw.failureDiagnostics;}
                        if(expectedDatesLocked(d))protectExpectedDates(d,header);
                        next.header=header;delete next.commit;
                    }
                    if(b.tasks!==undefined){
                        const issue=technicalClassificationIssue(d);if(issue||b.header!==undefined&&d.executionMode==='confirmed_request'&&d.source!=='preventive_maintenance')throw new HttpError(409,issue||'Save Technical Classification separately before task drafts.');
                        if(!Array.isArray(b.tasks)||b.tasks.length>40||b.tasks.some(t=>!isObj(t)||!str(t.id)||!Array.isArray(t.spares)||!Array.isArray(t.services)||!Array.isArray(t.risk)))throw new HttpError(400,'Invalid draft task structure.');
                        for(const t of b.tasks as Obj[]){if(objs(t.spares).length>60||objs(t.services).length>60||objs(t.risk).length>50)throw new HttpError(400,'Draft task resource limit exceeded.');}
                        const old=new Set([...assessmentFiles(d.assessmentTasks),...assessmentFiles(previous.tasks)]);
                        for(const file of assessmentFiles(b.tasks))if(!ASSESSMENT_PHOTO_RE.test(file)||!file.startsWith(`organizations/${ctx.orgId}/mnt/assessment_photos/`)||!(file.startsWith(`organizations/${ctx.orgId}/mnt/assessment_photos/${ctx.uid}/`)||old.has(file)))throw new HttpError(400,'Invalid assessment draft attachment.');
                        await verifyAssetActivityReferences(ctx,doc,b.tasks as Obj[]);
                        next.tasks=b.tasks as Plain;delete next.commit;
                    }
                    if(b.header===undefined&&b.tasks===undefined)throw new HttpError(400,'Enter draft assessment details.');
                    if(JSON.stringify(next).length>240000)throw new HttpError(400,'Assessment draft is too large. Reduce notes or task count.');
                    await done({...expectedDateCompletionPatch(d,now),assessmentDraft:next},'Assessment draft saved','mnt.wo.assessment_draft_saved','Incomplete assessment saved without submission');
                    return {ok:true,updatedAt:now};
                }
                case 'assess_header': {
                    await requireWorkOrderAssessor(ctx,doc);
                    if(d.conversionClassification===true)throw new HttpError(409,'Technical classification was confirmed on the Work Request. Assess tasks and requirements for this order.');
                    if(d.executionMode!=='confirmed_request')throw new HttpError(409,'Technical classification belongs to a confirmed Work Order.');
                    const evaluation=str(b.technicalEvaluation).trim().slice(0,3000);if(evaluation.length<20)throw new HttpError(400,'Write at least 20 characters of technical evaluation.');
                    const diagnostics=b.failureDiagnostics!==undefined?validateDiagnosticSelection(await getPublishedFailureMaster(),b.failureDiagnostics):null;
                    if(!diagnostics&&(d.failureDiagnosticsRequired===true||str(b.natureCode).startsWith('FM-')||object(d.failureDiagnostics).releaseId))throw new HttpError(400,'Complete the database-sourced failure diagnosis.');
                    const nature=diagnostics?.nature||pickGrouped(l.failureModes,str(b.natureCode),'failure mode')!,crit=pick(l.criticality,str(b.severityCode),'severity')!,mtype=d.breakIn===true&&str(d.parentWoCode)?BREAK_IN_TYPE:pick(l.maintenanceTypes,str(d.maintenanceTypeCode)||str(b.maintenanceTypeCode),'maintenance type')!,prio=pick(l.priorities,str(d.priorityCode),'priority',false);
                    protectAssessmentSchedule(d,b);
                    const cycle=await getMaintenanceCycle(ctx);
                    const datePatch:Obj=editExpectedDates(d,b,mtype.code,cycle);
                    if(!str(d.scheduledStart)&&!str(d.scheduledEnd)){datePatch.scheduledStart=str(datePatch.expectedStart);datePatch.scheduledEnd=str(datePatch.expectedEnd);}
                    const codes=[...new Set(strs(b.solutionCodes))];if(!codes.length||codes.length>5)throw new HttpError(400,'Choose one to five solution categories.');const solutions=codes.map(c=>pickGrouped(l.solutions,c,'solution category')!).map(x=>({code:x.code,label:x.label,group:x.group}));
                    const assemblyPatch:Record<string,Plain>={};const assembly=b.assemblyId===undefined?str(d.assemblyId):str(b.assemblyId);if(assembly!==str(d.assemblyId)){if(objs(d.assessmentTasks).length)throw new HttpError(409,'The assembly cannot change after tasks are assessed.');const place=await assemblyContext(ctx,assembly||str(d.unitId),P.assessment_edit,!assembly);if((assembly&&!place.assembly)||place.unit?.id!==str(d.unitId)||place.defaultAssetTag!==str(d.assetTag))throw new HttpError(409,'Choose an assembly of the original equipment and asset.');Object.assign(assemblyPatch,{assemblyId:place.assembly?.id||'',assemblyCode:place.assembly?.code||'',assemblyName:place.assembly?.name||'',path:place.path.map(x=>x.id)});}
                    const draftAfterHeader={...object(d.assessmentDraft)};delete draftAfterHeader.header;delete draftAfterHeader.commit;
                    const remainingDraft=Array.isArray(draftAfterHeader.tasks)?draftAfterHeader:null;
                    const completedHeader={...d,...datePatch,assessmentDraft:remainingDraft,technicalEvaluation:evaluation,natureCode:nature.code,criticalityCode:crit.code,severitySetBy:ctx.uid,solutions,maintenanceTypeCode:mtype.code,assessedAt:now};
                    await done({...assemblyPatch,...datePatch,assessmentDraft:remainingDraft,...expectedDateCompletionPatch(completedHeader,now),...(diagnostics?{failureDiagnostics:diagnostics.classification}:{}),technicalEvaluation:evaluation,natureCode:nature.code,natureLabel:nature.group+' · '+nature.label,failureModeCode:nature.code,failureModeLabel:nature.group+' · '+nature.label,solutions,maintenanceTypeCode:mtype.code,maintenanceTypeLabel:mtype.label,criticalityCode:crit.code,criticalityLabel:crit.label,criticalityColor:crit.color,severitySetBy:ctx.uid,...(prio?{priorityCode:prio.code,priorityLabel:prio.label}:{}),assessmentNote:note,assessedBy:ctx.uid,assessedByName:displayName(ctx),assessedAt:now,assessmentReview:null},'Technical assessment classification saved','mnt.wo.assessed',note);return {ok:true};
                }
                case 'commit_task_assessment':
                case 'submit_committed_assessment':
                case 'save_task_assessment': {
                    await requireWorkOrderAssessor(ctx,doc);
                    const committedDraft=object(d.assessmentDraft),commitRecord=object(committedDraft.commit);
                    if(action==='submit_committed_assessment'&&(!str(commitRecord.at)||!Array.isArray(committedDraft.tasks)||str(b.committedAt)!==str(commitRecord.at)))throw new HttpError(409,'Committed assessment is missing or has changed. Reopen and review the current commitment before submitting for planning.');
                    const classificationIssue=technicalClassificationIssue(d);if(classificationIssue)throw new HttpError(409,classificationIssue);
                    if(action==='commit_task_assessment'&&b.acknowledged!==true)throw new HttpError(400,'Acknowledge the reviewed assessment before committing.');
                    const rawTasks=action==='submit_committed_assessment'?committedDraft.tasks:b.tasks;
                    let tasks;
                    try{
                        const m=await getDoc(`organizations/${ctx.orgId}/saf/risk_matrix`);
                        const safetyOff=await safetyBypassActive(ctx);
                        if(!Array.isArray(rawTasks)||objs(rawTasks).length!==rawTasks.length)throw new HttpError(400,'Add valid assessed tasks.');
                        const snapshots=new Map<string,Awaited<ReturnType<typeof equipmentTaskSafetySnapshot>>>();
                        const linked=await Promise.all(objs(rawTasks).map(async raw=>{
                            const snapshot=await equipmentTaskSafetySnapshot(ctx,str(doc.data.unitId),raw,{allowIncomplete:safetyOff?()=>relaxSafety(true,ctx,'assessment.equipment_safety_incomplete'):undefined});snapshots.set(str(raw.id),snapshot);
                            const primary=snapshot.classCodes[0],machineStatus=primary==='AC03'?'full_loto':primary==='AC06'?'partial_isolation':['AC05','AC22'].includes(primary)?'live':'total_shutdown';
                            const inherited=snapshot.inheritedRisks,extras=objs(raw.risk).filter(r=>r.registryInherited!==true&&(str(r.hazard)||str(r.impact)||str(r.controls)));
                            if(extras.some(r=>inherited.some(v=>v.hazard.toLowerCase()===str(r.hazard).toLowerCase())))throw new HttpError(400,'A work hazard duplicates the equipment task risk. Enrich the equipment safety assessment rather than repeat the hazard.');
                            return {...raw,machineStatus,lotoRequired:snapshot.isolationCodes.length>0,liveEquipment:machineStatus==='live',energySourceCodes:snapshot.isolationCodes,permitCodes:snapshot.permitCodes,risk:[...inherited,...extras]};
                        }));
                        tasks=finalizeAssessedTaskRisks(validateAssessmentTasks(linked,new Set(snapshots.keys())),
                            (m?.data?.configuration||defaultMaintenanceRiskMatrix) as RiskMatrix,safetyOff?()=>relaxSafety(true,ctx,'assessment.intolerable_residual_risk'):undefined).map(t=>{const snapshot=snapshots.get(t.id)!;return {...t,risk:t.risk.map((r,i)=>({...r,registryInherited:i<snapshot.inheritedRisks.length})),registryTaskId:snapshot.taskId,registryVersion:snapshot.version,registrySafety:snapshot};});
                    }catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid task work assessment.');}
                    tasks=d.breakIn===true?tasks.map(t=>({...t,maintenanceTypeCode:'',maintenanceTypeLabel:''})):await verifiedTaskMaintenanceTypes(tasks);
                    const activityReleases=await verifyAssessedTaskChoices(ctx,doc,tasks);
                    tasks=await prepareMaintenanceAssessment(ctx,doc,tasks);
                    const allProposed=tasks.flatMap(t=>t.services.flatMap(v=>v.proposedVendorIds));
                    if(allProposed.length){
                        const vendors=await listDocs(`organizations/${ctx.orgId}/vendors`);
                        const valid=new Set(vendors.filter(v=>str(v.data.status)==='approved'&&objs(v.data.scopes).some(x=>str(x.kind)==='service')).map(v=>v.id));
                        if(allProposed.some(id=>!valid.has(id)))throw new HttpError(400,'Choose approved service vendors only.');
                    }
                    const assemblyId=str(d.assemblyId);
                    const hierarchy=await serviceCatalogHierarchy();
                    if(hierarchy.categories.length)for(const t of tasks)for(const svc of t.services){
                        if(!hierarchy.subcategories.some(x=>x.code===svc.subcategoryCode&&x.categoryCode===svc.categoryCode)
                            ||!hierarchy.families.some(x=>x.code===svc.classCode&&x.subcategoryCode===svc.subcategoryCode))
                            throw new HttpError(400,'Select a valid service category, subcategory and class.');
                    }
                    const version=(Number(d.assessmentTasksVersion)||0)+1,taskStandardSnapshots:Obj={};
                    for(const t of tasks){
                        const templateId=`${t.assemblyId||assemblyId||t.equipmentId||str(d.unitId)}_${t.id}`;
                        const approved=await getDoc(`organizations/${ctx.orgId}/asset_task_templates/${templateId}`);
                        if(t.templateStatus==='existing'&&(!approved||str(approved.data.status)!=='approved'))
                            throw new HttpError(400,'Selected task template must be validated for the equipment or assembly.');
                        if(t.templateStatus==='existing'&&!sameTemplate(approved.data.task,t))t.templateStatus='pending_validation';
                        if(t.templateStatus==='existing'&&approved&&Number(approved.data.version)>0&&Number(t.hours)>0&&Number(t.persons)>0)taskStandardSnapshots[t.id]={templateId,version:Number(approved.data.version),durationHours:Number(t.hours),persons:Number(t.persons),standardManHours:Number(t.hours)*Number(t.persons),skills:t.skillCodes||[],approvedAt:str(approved.data.approvedAt),capturedAt:now,assessmentVersion:version};
                    }
                    if(action==='commit_task_assessment'){
                        const input=object(b.commitment),cycle=await getMaintenanceCycle(ctx),type=str(d.maintenanceTypeCode);
                        const metrics=commitmentMetrics(tasks,str(ctx.org.data.currencyCode)),overlap=Number(input.overlapHours),hoursPerDay=Number(input.hoursPerDay);
                        let elapsed;try{elapsed=commitmentElapsed(metrics,overlap,hoursPerDay);}catch(e){throw new HttpError(400,e instanceof Error?e.message:'Invalid time estimate.');}
                        if(stableJson(input.reviewedMetrics)!==stableJson(metrics))throw new HttpError(409,'Resources, durations or current cost estimates changed. Refresh the assessment and review the latest figures before committing.');
                        const overlapBasis=str(input.overlapBasis).trim().slice(0,1000);
                        if(overlap>0&&overlapBasis.length<10)throw new HttpError(400,'Explain the basis for concurrent work.');
                        protectAssessmentSchedule(d,input);
                        const baseline=editExpectedDates(d,input,type,cycle);
                        const datePatch:Obj={...baseline,expectedDatesLockedAt:str(d.expectedDatesLockedAt)||now};
                        const commitment={at:now,by:ctx.uid,name:displayName(ctx),taskCount:tasks.length,...(activityReleases.length?{activityReleases}:{}),...baseline,overlapHours:overlap,hoursPerDay,overlapBasis,elapsedHours:elapsed.elapsedHours,estimatedCalendarDays:elapsed.days,metrics};
                        const next={...object(d.assessmentDraft),tasks:rawTasks as Plain,updatedAt:now,updatedBy:ctx.uid,commit:commitment};
                        if(JSON.stringify(next).length>240000)throw new HttpError(400,'Assessment draft is too large. Split the work scope.');
                        await done({...datePatch,assessmentDraft:next},'Assessment committed for planning handoff','mnt.wo.assessment_committed','Validated assessment snapshot, not authorization for execution');return {ok:true,committedAt:now};
                    }
                    if(d.source==='preventive_maintenance'){try{validatePmTaskScope(objs(d.pmOccurrences).map(o=>({id:str(o.taskId)||str(o.id),taskCode:str(o.taskCode),releaseId:str(o.releaseId),version:Number(o.version)})),tasks);}catch(e){throw new HttpError(409,e instanceof Error?e.message:'PM scope changed');}}
                    if(action==='submit_committed_assessment'){const current=commitmentMetrics(tasks,str(ctx.org.data.currencyCode));if(!isObj(commitRecord.metrics)||stableJson(current)!==stableJson(commitRecord.metrics)||str(commitRecord.expectedStart)!==expectedDates(d).expectedStart||str(commitRecord.expectedEnd)!==expectedDates(d).expectedEnd)throw new HttpError(409,'Assessment dates, resources or cost estimates changed. Reopen and recommit before submitting.');}
                    for(const t of tasks.filter(x=>x.templateStatus!=='existing')){
                        const id=`${doc.id}_${t.id}_v${version}`;
                        await writeDoc(`organizations/${ctx.orgId}/asset_task_proposals/${id}`,{
                            woCode:doc.id,assemblyId:t.assemblyId||assemblyId,equipmentId:t.equipmentId||str(d.unitId),assetTag:str(d.assetTag),taskId:t.id,description:t.description,
                            task:t as unknown as Plain,assessmentVersion:version,status:'pending_validation',
                            createdBy:ctx.uid,createdAt:now
                        },{exists:false});
                    }
                    const draftAfterTasks={...object(d.assessmentDraft)};delete draftAfterTasks.tasks;delete draftAfterTasks.commit;
                    const remainingDraft=isObj(draftAfterTasks.header)?draftAfterTasks:null;
                    
                    const completedAssessment={...d,assessmentDraft:remainingDraft,assessmentTasks:tasks as unknown as Plain,assessmentTasksVersion:version,assessmentTasksAt:now};
                    // Test-mode safety bypass: what was bypassed in the assessment is recorded on the order (banner, later checks).
                    const bypassRules=[...new Set((ctx.bypassed??[]).filter(r=>r.startsWith('mnt.safety_bypass.')))];
                    const bypassPatch=bypassRules.length?{safetyBypass:{at:now,by:ctx.uid,name:displayName(ctx),stage:'assessment',rules:[...new Set([...strs(object(d.safetyBypass).rules),...bypassRules])].slice(0,40)}}:{};
                    await done({...bypassPatch,assessmentDraft:remainingDraft,...expectedDateCompletionPatch(completedAssessment,now),assessmentTasks:tasks as unknown as Plain,taskStandardSnapshots:taskStandardSnapshots as unknown as Plain,tasks:assessmentTaskSummaries(tasks) as unknown as Plain,
                        spares:[],services:[],tools:'',assessmentTasksBy:ctx.uid,assessmentTasksAt:now,
                        assessmentTasksVersion:version,assessmentReview:null,safety:null,...(action==='submit_committed_assessment'?{assessmentCommitment:commitRecord}:{})},
                        'Task assessments completed','mnt.wo.task_assessments',
                        JSON.stringify(summarizeAssessmentTasks(tasks)));
                    return {ok:true};
                }
                case 'review_assessment':
                case 'return_assessment': {
                    if(!maintenanceAssessmentApprovalRequired(d))throw new HttpError(409,'Independent assessment approval is not required for this work order policy.');
                    if(object(d.assessmentReview).status==='approved')throw new HttpError(409,'Approved assessment is locked. Open controlled reassessment for changes.');
                    if(str(d.status)!=='planning')throw new HttpError(409,'Assessment review must occur before planning submission.');
                    need(ctx,P.assessment_review,pathOf(doc),scope);
                    const role=await requireConfiguredMaintenanceRole(ctx,'MNT.ASSESS.REVIEW',pathOf(doc));
                    const issue=reviewIssue(ctx,d);
                    if(issue)throw new HttpError(409,issue);
                    if(note.length<10)throw new HttpError(400,'Write technical review notes (at least 10 characters).');
                    const input=approvalInput(d,'workOrder'),flow=await decideMaintenanceFlow(ctx,doc,'workOrder',input.payload,input.startedAt,input.previous,input.exclude,action==='return_assessment'?'return':'approve',note);
                    const approval:Obj=action==='return_assessment'
                        ?{status:'changes_requested',version:Number(d.assessmentTasksVersion)||0,by:ctx.uid,name:displayName(ctx),at:now,note,jobRole:role.role}
                        :flow&&flow.status==='pending'?{status:'pending',version:Number(d.assessmentTasksVersion)||0,by:ctx.uid,name:displayName(ctx),at:now,note,jobRole:role.role}:approvedAssessmentSnapshot(d,ctx.uid,displayName(ctx),role.role,now,note,ctx.role==='org_super_admin' && ctx.testMode===true);
                    if(flow)approval.flow=flowPlain(flow);
                    if(flow?.status==='pending'){await done({assessmentReview:approval,assessmentReviewHistory:[...objs(d.assessmentReviewHistory),approval]},'Assessment approval vote recorded','mnt.assessment.approval_vote',note);return {ok:true,pendingApproval:true};}
                    if(action==='return_assessment'){
                        const archive='organizations/'+ctx.orgId+'/maintenance_assessment_revisions/'+doc.id+'_'+(Number(d.assessmentTasksVersion)||1);
                        if(!await getDoc(archive)){await commit([{path:archive,fields:{...d,revisionReason:note,archivedAt:now,archivedBy:ctx.uid},exists:false}]);}
                    }
                    await done({assessmentReview:approval,...(flow?{assessmentReviewHistory:[...objs(d.assessmentReviewHistory),approval]}:{})},action==='return_assessment'?'Assessment returned for correction':'Work assessment approved',
                        action==='return_assessment'?'mnt.assessment.returned':'mnt.assessment.approved',note);
                    return {ok:true};
                }
                case 'save_plan': {
                    deny(can.plan, 'You cannot plan this work order.');
                    protectExpectedDates(d,b);
                    const assessedTasks=objs(d.assessmentTasks);
                    // A converted request already has assessed task scope/resources/risk;
                    // planning cannot silently replace them through the legacy flat form.
                    if (!assessedTasks.length) throw new HttpError(409, 'Complete the task-by-task work assessment first.');
                    await ensureCurrentAssessmentApproval(ctx,d);
                    if(objs(b.tasks).length||objs(b.spares).length||objs(b.services).length||str(b.tools))throw new HttpError(409,'Technical requirements can only change through controlled task reassessment.');
                    await requireMaintenanceRole(ctx,'MNT.WO.PLAN',pathOf(doc));
                    const tasks = assessedTasks;
                    const spares: Obj[] = [];
                    const services: Obj[] = [];
                    const exec = pick(l.executionLocations, str(b.executionLocationCode), 'execution location', false);
                    const fields: Record<string, Plain> = {
                        tasks: assessmentTaskSummaries(tasks as any) as unknown as Plain,
                        spares: spares as unknown as Plain,
                        services: services as unknown as Plain,
                        tools: '',
                        executionLocationCode: exec?.code ?? '',
                        executionLocationLabel: exec?.label ?? '',
                        downtimeHours: numIn(b.downtimeHours ?? 0, 0, 10000, 'Downtime hours'),
                        targetDate: readDate(b.targetDate, 'target date', false),
                        plannedBy: ctx.uid,
                        plannedByName: displayName(ctx),
                        plannedAt: now,
                    };
                    // A changed plan must be safety-assessed again and is back in planning.
                    if (str(d.status) === 'plan_ready' || isObj(d.safety)) {
                        fields.status = 'planning';
                        fields.safety = null;
                    }
                    const est = estimate({...d,...fields} as Obj);
                    await done(fields, 'Plan saved', 'mnt.wo.planned', `${tasks.length} tasks, ${spares.length} spares, ${services.length} services · estimate ${est.total}`);
                    return { ok: true };
                }
                case 'save_safety': {
                    deny(can.safety, can.highRisk && can.isPlanner ? 'High-risk work must be safety-assessed by someone other than the planner.' : 'You cannot do the safety assessment here.');
                    const risk = pick(l.criticality, str(b.riskCode), 'risk level')!;
                    const hazards = strs(b.hazards).filter((h) => HAZARDS.includes(h));
                    const permits = strs(b.permits).filter((p) => PERMITS.includes(p));
                    const ppe = strs(b.ppe).filter((p) => PPE.includes(p));
                    const controls = str(b.controls).trim().slice(0, 1500);
                    if (controls.length < 10) throw new HttpError(400, 'Describe the control measures (at least 10 characters).');
                    if (!ppe.length) throw new HttpError(400, 'Choose the PPE required.');
                    const top = l.criticality.slice(0, 2).map((c) => c.code);
                    if ((permits.length || top.includes(risk.code)) && str(d.plannedBy) === ctx.uid && !bypass(ctx, 'mnt.wo.safety_independence')) throw new HttpError(403, 'High-risk work must be safety-assessed by someone other than the planner.');
                    await done(
                        { safety: { riskCode: risk.code, riskLabel: risk.label, hazards, permits, ppe, isolation: b.isolation === true, controls, assessedBy: ctx.uid, assessedByName: displayName(ctx), assessedAt: now } },
                        'Safety assessed',
                        'mnt.wo.safety',
                        `${risk.label} · ${permits.length ? permits.join(', ') : 'no permits'}`
                    );
                    return { ok: true };
                }
                case 'submit_plan':
                case 'release':
                    // Readiness is now confirmed by the planner on the checklist once spares, services, people, the
                    // schedule, the risk review and the Chart of Authority cost approval are all in place.
                    throw new HttpError(409, 'Use the readiness checklist on the work order (Plan) and confirm readiness there.');
                case 'schedule': {
                    deny(can.schedule, 'You cannot schedule this work order.');
                    const start = readDate(b.scheduledStart, 'start');
                    const end = readDate(b.scheduledEnd, 'finish');
                    if (Date.parse(end) < Date.parse(start)) throw new HttpError(400, 'The finish must be after the start.');
                    validateCycleDates(str(d.maintenanceTypeCode),start,end,await getMaintenanceCycle(ctx),d);
                    const users = await orgUserMap(ctx.orgId);
                    const ids = [...new Set(strs(b.assignees))];
                    if (!ids.length || ids.length > 20) throw new HttpError(400, 'Assign between 1 and 20 people.');
                    if (ids.some((id) => !users.has(id))) throw new HttpError(400, 'Choose people from your organization.');
                    const sup = str(b.supervisor);
                    if (sup && !users.has(sup)) throw new HttpError(400, 'Choose the supervisor from your organization.');
                    await done(
                        { ...protectExpectedDates(d,b), status: 'scheduled', scheduledStart: start, scheduledEnd: end, assignees: ids.map((id) => ({ uid: id, name: users.get(id) ?? '' })), supervisor: sup, supervisorName: sup ? users.get(sup) ?? '' : '', scheduledBy: ctx.uid, scheduledByName: displayName(ctx), scheduledAt: now },
                        'Scheduled',
                        'mnt.wo.scheduled',
                        `${start} to ${end} · ${ids.map((id) => users.get(id)).join(', ')}`
                    );
                    return { ok: true };
                }
                case 'start':
                    deny(can.start, 'You cannot start this work order.');
                    await done({ status: 'in_progress', startedAt: now, startedBy: ctx.uid, startedByName: displayName(ctx) }, 'Work started', 'mnt.wo.started', '');
                    return { ok: true };
                case 'log_time': {
                    deny(can.execute, 'You cannot book time on this work order.');
                    const date = readDate(b.date, 'date');
                    const hours = numIn(b.hours, 0.25, 24, 'Hours');
                    const precise=(await listDocs('organizations/'+ctx.orgId+'/maintenance_time_bookings')).some(x=>x.data.uid===ctx.uid&&!['superseded','void'].includes(str(x.data.status))&&str(x.data.start).slice(0,10)<=date&&(!x.data.end||str(x.data.end).slice(0,10)>=date));if(precise)throw new HttpError(409,'Precise activity time already exists on that date. Use individual time booking.');
                    const logs = [...objs(d.timeLogs), { id: randomId(4), uid: ctx.uid, name: displayName(ctx), date, hours, note: clean(note, 300), at: now }];
                    if (logs.length > 300) throw new HttpError(400, 'Too many time entries.');
                    await done({ timeLogs: logs as unknown as Plain }, `Booked ${hours} h`, 'mnt.wo.time', `${hours} h on ${date}`);
                    return { ok: true };
                }
                case 'use_spare': {
                    deny(can.execute, 'You cannot book spares on this work order.');
                    if (await financeLiveFor(ctx.orgId, str(d.costCenterId))) throw new HttpError(409, 'Finance is live for this legal entity, so spares are drawn from the warehouse with a goods issue against this work order (Inventory > Goods issue). Their cost then reaches the ledger.');
                    const planned = objs(d.spares).find((s) => str(s.id) === str(b.spareId));
                    const description = planned ? str(planned.description) : clean(b.description, 200);
                    if (description.length < 2) throw new HttpError(400, 'Describe the spare used.');
                    const qty = numIn(b.qty, 0.001, 1_000_000, 'Quantity');
                    const used = [...objs(d.sparesUsed), { id: planned ? str(planned.id) : randomId(4), description, qty, uom: planned ? str(planned.uom) : clean(b.uom, 12) || 'EA', unitCost: planned ? Number(planned.unitCost) || 0 : numIn(b.unitCost ?? 0, 0, 1_000_000_000, 'Unit cost'), uid: ctx.uid, name: displayName(ctx), at: now }];
                    if (used.length > 200) throw new HttpError(400, 'Too many spare entries.');
                    await done({ sparesUsed: used as unknown as Plain }, `Spare used: ${qty} × ${description}`, 'mnt.wo.spare', `${qty} × ${description}`);
                    return { ok: true };
                }
                case 'complete': {
                    deny(can.execute, 'You cannot complete this work order.');
                    if (!objs(d.timeLogs).length) throw new HttpError(400, 'Book the time worked before completing.');
                    const findings = str(b.findings).trim().slice(0, 2000);
                    if (findings.length < 10) throw new HttpError(400, 'Describe what was found and done (at least 10 characters).');
                    const cause = pickGrouped(l.rootCauses, str(b.rootCauseCode), 'cause')!;
                    const solution = pickGrouped(l.solutions, str(b.solutionCode), 'action taken')!;
                    const outcome = pick(l.outcomes, str(b.outcomeCode), 'outcome')!;
                    const downtime = pick(l.downtimeClasses, str(b.downtimeClassCode), 'downtime class')!;
                    await done(
                        {
                            status: 'completed',
                            completion: { findings, rootCauseCode: cause.code, rootCauseLabel: `${cause.group} · ${cause.label}`, solutionCode: solution.code, solutionLabel: `${solution.group} · ${solution.label}`, outcomeCode: outcome.code, outcomeLabel: outcome.label, downtimeClassCode: downtime.code, downtimeClassLabel: downtime.label, actualDowntimeHours: numIn(b.actualDowntimeHours ?? 0, 0, 10000, 'Downtime hours') },
                            completedBy: ctx.uid,
                            completedByName: displayName(ctx),
                            completedAt: now,
                        },
                        'Completed',
                        'mnt.wo.completed',
                        `${outcome.label} · ${solution.label}`
                    );
                    return { ok: true };
                }
                case 'verify': {
                    deny(can.verify, can.didWork ? 'You worked on this order, so someone else must verify it.' : 'You cannot verify this work order.');
                    const vtype = pick(l.verificationTypes, str(b.verificationTypeCode), 'verification type')!;
                    const result = str(b.result);
                    if (result === 'rework') {
                        if (note.length < 5) throw new HttpError(400, 'Say what must be redone (at least 5 characters).');
                        await done({ status: 'in_progress', verificationTypeLabel: vtype.label, verificationNote: note }, 'Sent back for rework', 'mnt.wo.rework');
                        return { ok: true };
                    }
                    if (result !== 'accepted') throw new HttpError(400, 'Choose whether the work is accepted.');
                    await done({ status: 'verified', verificationTypeCode: vtype.code, verificationTypeLabel: vtype.label, verificationNote: note, verifiedBy: ctx.uid, verifiedByName: displayName(ctx), verifiedAt: now }, 'Verified', 'mnt.wo.verified', `${vtype.label}${note ? ` · ${note}` : ''}`);
                    return { ok: true };
                }
                case 'close': {
                    return executeMaintenanceAction(ctx,doc,'safety_signoff');
                }
                case 'cancel':
                    deny(can.cancel, 'You cannot cancel this work order.');
                    if (note.length < 5) throw new HttpError(400, 'Give the reason for cancelling (at least 5 characters).');
                    confirmCode(ctx, doc);
                    await done({ status: 'cancelled', cancelReason: note, cancelledBy: ctx.uid, cancelledByName: displayName(ctx), cancelledAt: now }, 'Cancelled', 'mnt.wo.cancelled');
                    return { ok: true };
                case 'reopen':
                    deny(can.reopen, 'You cannot reopen this work order.');
                    if (note.length < 5) throw new HttpError(400, 'Give the reason for reopening (at least 5 characters).');
                    confirmCode(ctx, doc);
                    await done({ status: 'in_progress', reopenReason: note }, 'Reopened', 'mnt.wo.reopened');
                    return { ok: true };
                default:
                    throw new HttpError(400, 'Unknown action.');
            }
        })),
    ],
};

