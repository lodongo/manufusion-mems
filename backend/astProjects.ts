// ---------------------------------------------------------------------------
// Asset Acquisition (AST) routes: the investment lifecycle from idea to commercial acceptance.
//
// organizations/{orgId}/ast_projects/{IDEA_YYYY_NNNNNN}            the acquisition (latest version)
// organizations/{orgId}/ast_projects/{id}/versions/{NNNNNN}       every committed version: full snapshot, who, when, why
//
// Stages: idea · screening · technical · estimate · business_case · approval · sourcing · award · delivery · handover · acceptance
// Status: draft | active | gate_review | gate_finance | gate_approval | restore_pending | on_hold | in_project | rejected | cancelled | closed
//
// The business case chooses the delivery route. A direct acquisition continues here through sourcing to acceptance with
// Procurement documents as evidence. A managed project is created in Project Management (PRJ) once the budget is
// approved (status in_project); the remaining stages then mirror the PRJ phases and are controlled there.
//
// Rights come only from security roles (AST.projects.*). The idea owner shapes the idea and submits it; beyond the idea
// the owner has no special right. Every decision is maker-checker; money goes through finance review and the chart of
// authority. Test-mode relaxations for the organization super admin are recorded, audited and flagged (blue border).
// ---------------------------------------------------------------------------
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields, type Plain } from './core';
import { audit } from './audit';
import { orgRoute, type OrgContext } from './guards';
import { allowedAt } from './scopeGuard';
import { allowedNodeIds, nextOrgCounter } from './positions';
import { bypass } from './testModeCore';
import { can } from './procurementSetup';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, myPositions, type Step } from './purchaseOrders';
import { orgUsers } from './org';
import { activeDictionary } from './assets';
import { boughtFor, planLines, raiseForInvestment, type Bought } from './investmentPurchases';
import { requireAst, scopeOf } from './astLifecycle';
import { planningSettings } from './astPlanning';
import { DEFAULT_MODULE_METADATA } from './moduleDefaults';
import {
    APPROVAL_STAGE, BENEFIT_STATUS, FINANCIAL_GATE, LIST_KEYS, PROJECT_ID, RESTORABLE, STAGE_KEYS, budgetOf, cleanAssessment, cleanBenefits, cleanBusinessCase, cleanCostEntry, cleanEstimate,
    cleanIdea, cleanScreening, deliverablesOf, estimateBudget, ideaNumber, nextStage, normalize, stageIndex, stageLabel, usable, type Benefit, type CostEntry, type Estimate, type Lists,
} from './astProjectsModel';

export const PP = {
    view: 'AST.projects.view', propose: 'AST.projects.propose', manage: 'AST.projects.manage', review: 'AST.projects.review', progress: 'AST.projects.progress',
    approve: 'AST.projects.approve', verify: 'AST.projects.verify', restore: 'AST.projects.restore', finance: 'AST.case.finance',
} as const;

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const today = () => nowIso().slice(0, 10);
const thisYear = () => Number(today().slice(0, 4));
const col = (org: string) => `organizations/${org}/ast_projects`;
const nameOf = (ctx: OrgContext) => `${str(ctx.me.data.firstName)} ${str(ctx.me.data.lastName)}`.trim() || ctx.actor.email;
const record = (ctx: OrgContext, action: string, target: string, details = '', override = false) =>
    audit([{ category: 'data', action: `org.ast.projects.${action}`, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details: `${override ? '[test-mode override] ' : ''}${details}`.slice(0, 500), orgId: ctx.orgId }]);
function reasonOf(body: Obj, what: string) {
    const r = str(body.reason ?? body.note).trim();
    if (r.length < 10 || r.length > 500) throw new HttpError(400, `${what} (10 to 500 characters).`);
    return r;
}
const confirmed = (body: Obj, what: string) => { if (body.confirmed !== true) throw new HttpError(400, what); };
const bad = (e: unknown): never => { if (e instanceof HttpError) throw e; throw new HttpError(400, e instanceof Error ? e.message : 'Invalid data.'); };
const ACTIVE = ['active', 'on_hold'];
const GATES = ['gate_review', 'gate_finance', 'gate_approval'];
const prjEnabled = (ctx: OrgContext) => o(ctx.org.data.modules).PRJ === true;
const routeKind = (d: Obj) => str(o(d.businessCase).routeKind);

// ----- Lists from MEMS Asset Management metadata -----

export async function projectLists(): Promise<Lists & { loaded: boolean }> {
    const docs = await Promise.all(LIST_KEYS.map((k) => getDoc(`module_workspaces/AST/metadata/${k}`)));
    let loaded = true;
    const out = {} as Lists;
    LIST_KEYS.forEach((k, i) => {
        const db = objs(docs[i]?.data.items);
        const fallback = ((DEFAULT_MODULE_METADATA.AST ?? []).find((l) => l.key === k)?.items ?? []) as unknown as Obj[];
        // A list loaded under an older model (other stage codes) falls back to the defaults until MEMS admin reloads it.
        const stale = k === 'projectStages' && db.length > 0 && db.length !== fallback.length;
        if (!db.length || stale) loaded = false;
        const items = db.length && !stale ? db : fallback;
        out[k] = items.filter((x) => x.active !== false).map((x) => ({ code: str(x.code), label: str(x.label), category: str(x.category), description: str(x.description), color: str(x.color), selectable: x.selectable !== false }));
    });
    return { ...out, loaded };
}

// ----- Versioned commit -----

function snapshotOf(d: Obj): Plain {
    const out: Obj = {};
    for (const [k, v] of Object.entries(d)) if (k !== 'history') out[k] = v;
    return out as Plain;
}
/** Writes the next version and keeps a full snapshot of it. Fails if anyone changed it meanwhile. */
async function commit(ctx: OrgContext, path: string, prior: Doc | null, next: Obj, action: string, note = '', override = false) {
    const version = (Number(prior?.data.version) || 0) + 1;
    const at = nowIso();
    const entry = { at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 400), version, override };
    const data = { ...next, version, updatedAt: at, history: [...objs(prior?.data.history), entry].slice(-300) } as Fields;
    const ok = prior ? await writeDoc(path, data, { updateTime: prior.updateTime }) : await writeDoc(path, data, { exists: false });
    if (!ok) throw new HttpError(409, 'Someone else changed this record. Reload and try again.');
    await writeDoc(`${path}/versions/${String(version).padStart(6, '0')}`, { version, at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 400), override,
        stage: str(next.stage), status: str(next.status), snapshot: snapshotOf(data as Obj) } as Fields, { exists: false });
    return version;
}

// ----- Approval helpers -----

const steps = (d: Obj): Step[] => objs(o(d.gate).steps) as unknown as Step[];
const currentStep = (d: Obj) => steps(d).find((x) => x.status === 'pending');
const gateMakers = (d: Obj) => [str(o(d.gate).requestedBy), str(d.createdBy)].filter(Boolean);
async function rightAt(ctx: OrgContext, perm: string, nodeId: string) {
    return can(ctx, perm) && (await allowedAt(ctx, [perm], nodeId, 'write'));
}

/** Decide the open gate. `override` = only possible through the test-mode relaxation. */
export function projectGateCheck(ctx: OrgContext, d: Obj, approveHere: boolean): { ok: boolean; why: string; override: boolean } {
    const s = str(d.status);
    if ((s !== 'gate_review' && s !== 'gate_approval') || !approveHere) return { ok: false, why: '', override: false };
    let why = '';
    if (gateMakers(d).includes(ctx.uid)) why = 'You proposed this idea or requested this gate, so someone else must decide.';
    else if (s === 'gate_approval') {
        const step = currentStep(d);
        if (!step) return { ok: false, why: '', override: false };
        if (!myPositions(ctx.me).includes(step.positionCode)) why = `Level ${step.level} is approved by ${step.positionTitle}.`;
        else if (str(o(o(d.gate).finance).by) === ctx.uid) why = 'You gave the finance review, so someone else must approve.';
        else if (steps(d).some((x) => x.status === 'approved' && x.by === ctx.uid)) why = 'You approved an earlier level, so a different person must approve this one.';
    }
    if (!why) return { ok: true, why: '', override: false };
    return ctx.testMode === true ? { ok: true, why: '', override: true } : { ok: false, why, override: false };
}
export function projectFinanceCheck(ctx: OrgContext, d: Obj): { ok: boolean; override: boolean } {
    if (str(d.status) !== 'gate_finance' || !can(ctx, PP.finance)) return { ok: false, override: false };
    if (!gateMakers(d).includes(ctx.uid)) return { ok: true, override: false };
    return ctx.testMode === true ? { ok: true, override: true } : { ok: false, override: false };
}
export function projectRestoreCheck(ctx: OrgContext, d: Obj, approveHere: boolean): { ok: boolean; override: boolean } {
    if (str(d.status) !== 'restore_pending' || !approveHere) return { ok: false, override: false };
    if (str(o(d.restore).requestedBy) !== ctx.uid) return { ok: true, override: false };
    return ctx.testMode === true ? { ok: true, override: true } : { ok: false, override: false };
}

// ----- Deliverables -----

/** What was bought, read from the purchasing records themselves. */
const bought = (d: Obj, k: string) => Number(o(d.purchaseCosts)[k]) || 0;
async function withPurchases(orgId: string, id: string, d: Obj): Promise<{ d: Obj; purchases: Bought }> {
    const b = await boughtFor(orgId, 'asset', id);
    return { purchases: b, d: { ...d, purchaseCosts: { committed: b.committed, received: b.received, invoiced: b.invoiced, planned: b.planned, requirements: b.requirements.length, offers: b.quotations.reduce((s, q) => s + q.offers, 0), recommended: b.quotations.filter((q) => q.recommended).length, orders: b.orders.length, receipts: b.receipts, registered: b.registered } } };
}

const AUTO: Record<string, (d: Obj, lists: Lists) => boolean> = {
    'PDL-01-01': (d) => !!(str(d.name) && str(d.nodeId) && str(d.projectType) && str(d.impact) && (str(d.assetGroup) || str(d.assetCategory))),
    'PDL-01-02': (d) => objs(d.benefits).length > 0,
    'PDL-01-03': (d) => Number.isFinite(Number(o(d.budget).rough)),
    'PDL-02-01': (d, l) => usable(l.projectScreeningCriteria).every((x) => Number(o(o(d.screening).scores)[x.code]) >= 1),
    'PDL-02-02': (d) => !!str(o(d.screening).recommendation),
    'PDL-03-01': (d, l) => usable(l.projectReviewSections).every((x) => str(o(o(d.assessment).sections)[x.code]).length >= 10),
    'PDL-03-02': (d) => !!str(o(d.assessment).feasibility),
    'PDL-03-03': (d) => str(o(o(d.assessment).sections)['PRS-005']).length >= 10 && str(o(o(d.assessment).sections)['PRS-009']).length >= 10,
    'PDL-04-01': (d) => objs(o(d.costEstimate).options).length >= 2 && !!str(o(d.costEstimate).recommended),
    'PDL-04-02': (d) => !!str(o(d.costEstimate).estimateClass),
    'PDL-04-03': (d) => objs(o(d.costEstimate).breakdown).length > 0,
    'PDL-05-01': (d, l) => usable(l.projectBusinessCaseSections).every((x) => str(o(o(d.businessCase).sections)[x.code]).length >= 30),
    'PDL-05-02': (d) => !!str(o(d.businessCase).route) && str(o(d.businessCase).routeReason).length >= 30,
    'PDL-05-03': (d) => !!str(o(d.businessCase).fundingSource),
    'PDL-06-01': (d) => !!str(o(d.budget).line),
    'PDL-07-01': (d) => bought(d, 'requirements') > 0,
    'PDL-07-02': (d) => bought(d, 'offers') > 0,
    'PDL-07-03': (d) => bought(d, 'recommended') > 0,
    'PDL-08-01': (d) => bought(d, 'orders') > 0,
    'PDL-09-01': (d) => bought(d, 'received') > 0 && bought(d, 'received') >= bought(d, 'committed') - 0.01,
    'PDL-10-02': (d) => bought(d, 'receipts') > 0 && bought(d, 'registered') >= bought(d, 'receipts'),
    'PDL-11-01': (d) => bought(d, 'invoiced') > 0 && bought(d, 'invoiced') >= bought(d, 'committed') - 0.01,
    'PDL-08-02': (d) => budgetOf(d).committed > 0,
    'PDL-11-02': (d) => { const b = budgetOf(d); return b.actual > 0 && b.actual >= b.committed - 0.01; },
};
function deliverables(d: Obj, lists: Lists) {
    const stage = str(d.stage);
    const ticks = o(o(d.checklist)[stage]);
    return deliverablesOf(lists, stage).map((x) => {
        const auto = AUTO[x.code];
        const t = o(ticks[x.code]);
        return { code: x.code, label: x.label, auto: !!auto, done: auto ? auto(d, lists) : t.done === true, byName: str(t.byName), at: str(t.at), note: str(t.note) };
    });
}

// ----- What this person may do -----

async function flagsFor(ctx: OrgContext, d: Obj) {
    const s = str(d.status), stage = str(d.stage), node = str(d.nodeId), si = stageIndex(stage);
    const owner = str(d.createdBy) === ctx.uid;
    const inIdea = s === 'draft';
    const [manage, review, progress, approve, verify, restore, propose] = await Promise.all([PP.manage, PP.review, PP.progress, PP.approve, PP.verify, PP.restore, PP.propose].map((p) => rightAt(ctx, p, node)));
    const finance = can(ctx, PP.finance);
    const gate = projectGateCheck(ctx, d, approve);
    const fin = projectFinanceCheck(ctx, d);
    const rst = projectRestoreCheck(ctx, d, approve);
    const ownerIdea = inIdea && owner && propose;
    const override: Record<string, boolean> = {};
    const flag = (k: string, normal: boolean, viaOverride: boolean) => { if (!normal && viaOverride && ctx.testMode === true) { override[k] = true; return true; } return normal; };
    const live = ACTIVE.includes(s);
    const active = s === 'active';
    const direct = routeKind(d) === 'direct';
    const f = {
        editIdea: flag('editIdea', ownerIdea, inIdea && propose),
        submitIdea: flag('submitIdea', inIdea && owner && propose, inIdea && propose),
        editBenefits: flag('editBenefits', ownerIdea || (!inIdea && manage && live), inIdea && propose),
        verifyBenefits: s !== 'draft' && verify && !owner,
        editScreening: review && active && stage === 'screening',
        editAssessment: review && active && stage === 'technical',
        editEstimate: review && active && stage === 'estimate',
        editBusinessCase: manage && active && stage === 'business_case',
        tick: manage && active && (si < stageIndex(APPROVAL_STAGE) || direct),
        planPurchase: manage && active && direct && (stage === 'business_case' || (stage === 'sourcing' && !(Number(o(d.purchaseCosts).requirements) > 0))),
        raisePurchase: manage && active && direct && stage === 'sourcing' && objs(o(d.purchasePlan).lines).length > 0 && !(Number(o(d.purchaseCosts).requirements) > 0),
        costEntry: finance && live && direct && si >= stageIndex('sourcing'),
        requestGate: active && progress && stage !== 'idea',
        withdrawGate: GATES.includes(s) && str(o(d.gate).requestedBy) === ctx.uid,
        decideGate: gate.ok, finance: fin.ok,
        hold: approve && active, resume: approve && s === 'on_hold',
        cancel: (approve && live) || ownerIdea,
        requestRestore: restore && live && Number(d.version) > 1 && !str(d.prjId),
        decideRestore: rst.ok, withdrawRestore: s === 'restore_pending' && str(o(d.restore).requestedBy) === ctx.uid,
        decideWhy: (s === 'gate_review' || s === 'gate_approval') && approve && !gate.ok ? gate.why : '',
    };
    if (gate.override) override.decideGate = true;
    if (fin.override) override.finance = true;
    if (rst.override) override.decideRestore = true;
    return { ...f, override };
}

async function load(ctx: OrgContext, id: string) {
    if (!PROJECT_ID.test(id)) throw new HttpError(400, 'Choose an idea or project.');
    const p = `${col(ctx.orgId)}/${id}`;
    const raw = await getDoc(p);
    if (!raw) throw new HttpError(404, 'Not found.');
    const base = normalize(raw.data) as Obj, live = routeKind(base) === 'direct' && Number(o(base.budget).approved) > 0;
    const doc: Doc = { ...raw, data: (live ? (await withPurchases(ctx.orgId, id, base)).d : base) as Fields };
    return { p, doc };
}
async function viewScope(ctx: OrgContext): Promise<Set<string> | 'all'> {
    return ctx.role === 'org_super_admin' ? 'all' : allowedNodeIds(ctx.orgId, ctx.me, true);
}
async function canSee(ctx: OrgContext, d: Obj) {
    const scope = await viewScope(ctx);
    if (scope === 'all' || scope.has(str(d.nodeId)) || str(d.createdBy) === ctx.uid) return true;
    return [PP.approve, PP.finance, PP.verify].some((x) => can(ctx, x)) && str(d.status) !== 'draft';
}

// ----- Organization hierarchy for the cost center picker (also used by Project Management) -----

const LOWER = new Set(['work_center', 'equipment', 'assembly']);
export async function hierarchy(ctx: OrgContext) {
    const [nodes, view, write] = await Promise.all([listDocs(`organizations/${ctx.orgId}/structure`), viewScope(ctx), scopeOf(ctx)]);
    const keep = nodes.filter((n) => n.data.active !== false && str(n.data.status) !== 'inactive' && !LOWER.has(str(n.data.level)) && (view === 'all' || view.has(n.id)));
    const ids = new Set(keep.map((n) => n.id));
    return keep.map((n) => ({ id: n.id, parentId: ids.has(str(n.data.parentId)) ? str(n.data.parentId) : '', level: str(n.data.level), code: str(n.data.code), name: str(n.data.name),
        selectable: str(n.data.level) === 'cost_center' && (write === 'all' || write.has(n.id)) })).sort((a, b) => a.code.localeCompare(b.code));
}
export async function pathOf(orgId: string, nodeId: string) {
    const parts: string[] = [];
    let id = nodeId;
    for (let i = 0; i < 12 && id; i++) {
        const n = await getDoc(`organizations/${orgId}/structure/${id}`);
        if (!n) break;
        parts.unshift(`${str(n.data.code)} ${str(n.data.name)}`.trim());
        id = str(n.data.parentId);
    }
    return parts.join(' › ');
}

/** Project Management reports a phase change of a project created from this acquisition: the stage mirrors it. */
export async function mirrorFromProject(ctx: OrgContext, astId: string, patch: { stage?: string; status?: string; prjPhase?: string; prjStatus?: string; note: string }) {
    if (!PROJECT_ID.test(astId)) return;
    const { p, doc } = await load(ctx, astId);
    const d = doc.data;
    if (str(d.status) !== 'in_project' && str(d.status) !== 'closed') return;
    const next: Obj = { ...d, prjPhase: patch.prjPhase ?? d.prjPhase, prjStatus: patch.prjStatus ?? d.prjStatus };
    if (patch.stage && STAGE_KEYS.includes(patch.stage as never)) next.stage = patch.stage;
    if (patch.status) next.status = patch.status;
    if (patch.status === 'closed') next.closedAt = nowIso();
    await commit(ctx, p, doc, next, `project ${str(d.prjId)}: ${patch.note}`);
}

/** Raises the requirement of an approved direct acquisition. A problem never undoes the approval: it is shown, and can be tried again. */
async function raisePlanned(ctx: OrgContext, id: string): Promise<{ id: string; problem: string }> {
    const { p, doc } = await load(ctx, id), d = doc.data, lines = objs(o(d.purchasePlan).lines);
    let made = '', problem = '';
    if (!lines.length) problem = 'No purchase plan was saved, so no requirement was raised. Add what to buy.';
    else if (Number(o(d.purchaseCosts).requirements) > 0) return { id: '', problem: 'The requirement was raised already.' };
    else try {
        const users = await orgUsers(ctx.orgId), who = users.find((u) => u.id === str(o(d.purchasePlan).by)) ?? users.find((u) => u.id === str(d.createdBy)) ?? ctx.me, last = objs(d.gates).filter((g) => str(g.to) === 'sourcing').pop();
        const total = lines.reduce((s, l) => s + (Number(l.budget) || 0), 0), approved = Number(o(d.budget).approved) || 0;
        if (total > approved + 0.005) throw new HttpError(409, `The plan (${total}) is over the approved budget (${approved}).`);
        made = await raiseForInvestment(ctx, { kind: 'asset', id, name: str(d.name) }, lines, who, { uid: str(last?.decidedBy), name: str(last?.decidedByName) });
    } catch (e) { if (!(e instanceof HttpError)) console.error('Investment purchase failed', id, e); problem = e instanceof HttpError ? e.message : 'The requirement could not be raised. Try again.'; }
    await commit(ctx, p, doc, { ...d, purchaseProblem: problem, ...(made ? { purchaseRequirementId: made } : {}) }, made ? `purchase requirement ${made} raised` : 'purchase requirement not raised', problem);
    return { id: made, problem };
}

// ----- Routes -----

export const astProjectRoutes = {
    'POST /api/org/ast/projects/reference': [
        orgRoute('org.ast.projects.reference', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const [lists, nodes, settings] = await Promise.all([projectLists(), hierarchy(ctx), planningSettings(ctx.orgId)]);
            let groups: Array<{ code: string; name: string }> = [], categories: Array<{ code: string; name: string; groupCode: string }> = [];
            try {
                const d = await activeDictionary();
                groups = d.groups.map((g) => ({ code: str(g.code), name: str(g.name) }));
                categories = d.categories.map((c) => ({ code: str(c.code), name: str(c.name), groupCode: str(c.groupCode) }));
            } catch { /* catalog not loaded */ }
            const { loaded, ...rest } = lists;
            return {
                lists: rest, metadataLoaded: loaded, stageKeys: STAGE_KEYS, nodes, groups, categories, prjEnabled: prjEnabled(ctx),
                currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(), discountRatePct: settings.discountRatePct, thisYear: thisYear(), testMode: ctx.testMode === true,
                can: Object.fromEntries(Object.entries(PP).map(([k, v]) => [k, can(ctx, v)])),
            };
        }),
    ],
    'POST /api/org/ast/projects/list': [
        orgRoute('org.ast.projects.list', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const [docs, scope] = await Promise.all([listDocs(col(ctx.orgId)), viewScope(ctx)]);
            const wide = [PP.approve, PP.finance, PP.verify].some((x) => can(ctx, x));
            return {
                myUid: ctx.uid,
                projects: docs.map((x) => ({ id: x.id, data: normalize(x.data) })).filter((x) => scope === 'all' || scope.has(str(x.data.nodeId)) || str(x.data.createdBy) === ctx.uid || (wide && str(x.data.status) !== 'draft')).map(({ id, data: d }) => {
                    const b = budgetOf(d);
                    const s = str(d.status);
                    return {
                        id, projectNumber: str(d.prjId) || str(d.projectNumber), name: str(d.name), stage: str(d.stage), status: s, version: Number(d.version) || 1, route: routeKind(d), prjId: str(d.prjId), prjPhase: str(d.prjPhase),
                        nodeCode: str(d.nodeCode), nodeName: str(d.nodeName), projectType: str(d.projectTypeLabel), impact: str(d.impactLabel), assetType: str(d.assetTypeLabel),
                        desiredYear: Number(d.desiredYear) || null, rough: b.rough, estimate: b.technical, approved: b.approved, committed: b.committed, actual: b.actual, currency: str(d.currency),
                        proposedBy: str(d.createdByName), createdAt: str(d.createdAt), updatedAt: str(d.updatedAt), screenPct: Number(o(d.screening).totalPct) || null,
                        benefits: objs(d.benefits).length, benefitsVerified: objs(d.benefits).filter((x) => str(x.status) === BENEFIT_STATUS.verified).length,
                        waitingFor: s === 'gate_approval' ? str(currentStep(d)?.positionTitle) : s === 'gate_finance' ? 'Finance review' : s === 'gate_review' ? 'Gate decision' : s === 'restore_pending' ? 'Restore approval' : '',
                    };
                }).sort((a, b) => b.id.localeCompare(a.id)),
            };
        }),
    ],
    'POST /api/org/ast/projects/get': [
        orgRoute('org.ast.projects.get', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { doc } = await load(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, doc.data))) throw new HttpError(404, 'Not found in your scope.');
            const d = doc.data;
            const [lists, settings] = await Promise.all([projectLists(), planningSettings(ctx.orgId)]);
            const est = o(d.costEstimate);
            let prj: Obj | null = null;
            if (str(d.prjId)) {
                const pd = await getDoc(`organizations/${ctx.orgId}/prj_projects/${str(d.prjId)}`);
                if (pd) prj = { id: pd.id, phase: str(pd.data.phase), status: str(pd.data.status), manager: str(o(pd.data.manager).name), score: Number(o(pd.data.lastScore).total) || null, scoreAt: str(o(pd.data.lastScore).at) };
            }
            return {
                project: { id: doc.id, ...d, history: objs(d.history).slice(-100) },
                deliverables: deliverables(d, lists), budget: budgetOf(d), prj, purchases: routeKind(d) === 'direct' && Number(o(d.budget).approved) > 0 ? await boughtFor(ctx.orgId, 'asset', doc.id) : null,
                analysis: objs(est.options).length ? estimateBudget(est as unknown as Estimate, Number(est.discountRatePct) || settings.discountRatePct) : null,
                can: await flagsFor(ctx, d), myUid: ctx.uid,
            };
        }),
    ],
    'POST /api/org/ast/projects/versions': [
        orgRoute('org.ast.projects.versions', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, doc.data))) throw new HttpError(404, 'Not found in your scope.');
            const vs = await listDocs(`${p}/versions`);
            return { current: Number(doc.data.version) || 1, versions: vs.map((v) => ({ version: Number(v.data.version), at: str(v.data.at), byName: str(v.data.byName), action: str(v.data.action), note: str(v.data.note), stage: str(v.data.stage), status: str(v.data.status), override: v.data.override === true })).sort((a, b) => b.version - a.version) };
        }),
    ],
    'POST /api/org/ast/projects/version': [
        orgRoute('org.ast.projects.version', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, doc.data))) throw new HttpError(404, 'Not found in your scope.');
            const n = Number(ctx.body.version);
            if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'Choose a version.');
            const v = await getDoc(`${p}/versions/${String(n).padStart(6, '0')}`);
            if (!v) throw new HttpError(404, 'Version not found.');
            return { version: n, at: str(v.data.at), byName: str(v.data.byName), action: str(v.data.action), note: str(v.data.note), snapshot: normalize(o(v.data.snapshot)) };
        }),
    ],

    // ----- The idea (owner while it is a draft) -----
    'POST /api/org/ast/projects/save-idea': [
        orgRoute('org.ast.projects.save-idea', 'AST.projects.propose', async (ctx) => {
            requireAst(ctx);
            const lists = await projectLists();
            let idea: ReturnType<typeof cleanIdea>;
            try { idea = cleanIdea(ctx.body.idea, lists, thisYear()); } catch (e) { return bad(e); }
            if (!(await allowedAt(ctx, [PP.propose], idea.nodeId, 'write'))) throw new HttpError(403, 'You can only log ideas for cost centers in your scope.');
            const node = await getDoc(`organizations/${ctx.orgId}/structure/${idea.nodeId}`);
            if (!node || str(node.data.level) !== 'cost_center') throw new HttpError(400, 'Choose a cost center.');
            let assetTypeLabel = '';
            try {
                const dict = await activeDictionary();
                const cat = idea.assetCategory ? dict.categories.find((c) => str(c.code) === idea.assetCategory) : null;
                const grp = dict.groups.find((g) => str(g.code) === (cat ? str(cat.groupCode) : idea.assetGroup));
                if ((idea.assetCategory && !cat) || !grp) throw new Error();
                idea.assetGroup = str(grp.code);
                assetTypeLabel = cat ? `${str(grp.name)} › ${str(cat.name)}` : str(grp.name);
            } catch { throw new HttpError(400, 'Choose an asset type from the asset catalog.'); }
            if (idea.replacesAsset) {
                const a = await getDoc(`organizations/${ctx.orgId}/assets/${idea.replacesAsset}`);
                if (!a || str(a.data.status) === 'disposed') throw new HttpError(400, 'The asset to replace is not in the register.');
            }
            const now = nowIso();
            const by = { uid: ctx.uid, name: nameOf(ctx), at: now };
            const id = str(ctx.body.id);
            const fields = { ...idea, assetTypeLabel, nodeCode: str(node.data.code), nodeName: str(node.data.name), nodePath: await pathOf(ctx.orgId, idea.nodeId), currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase() };
            if (id) {
                const { p, doc } = await load(ctx, id);
                const f = await flagsFor(ctx, doc.data);
                if (!f.editIdea) throw new HttpError(403, 'Only the idea owner can change the idea, and only while it is a draft.');
                let benefits: Benefit[];
                try { benefits = cleanBenefits(ctx.body.benefits, objs(doc.data.benefits) as unknown as Benefit[], lists, by); } catch (e) { return bad(e); }
                await commit(ctx, p, doc, { ...doc.data, ...fields, benefits: benefits as unknown as Plain, budget: { ...o(doc.data.budget), rough: idea.estimate } }, 'idea edited', '', !!f.override.editIdea);
                await record(ctx, 'idea.edit', `${id} ${idea.name}`, `${idea.projectTypeLabel}; ${idea.impactLabel}; ${benefits.length} benefit points`, !!f.override.editIdea);
                return { id };
            }
            let benefits: Benefit[];
            try { benefits = cleanBenefits(ctx.body.benefits, [], lists, by); } catch (e) { return bad(e); }
            const year = thisYear();
            const seq = await nextOrgCounter(ctx.orgId, `astIdea${year}`);
            const newId = ideaNumber(year, seq);
            await commit(ctx, `${col(ctx.orgId)}/${newId}`, null, { ...fields, benefits: benefits as unknown as Plain, stage: 'idea', status: 'draft', budget: { rough: idea.estimate, technical: 0, approved: 0 },
                stageDates: { idea: { start: today() } }, checklist: {}, costEntries: [], createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now }, 'idea logged');
            await record(ctx, 'idea.create', `${newId} ${idea.name}`, `${idea.projectTypeLabel}; ${idea.impactLabel}; ${idea.estimate}`);
            return { id: newId };
        }),
    ],

    // ----- Benefits register -----
    'POST /api/org/ast/projects/save-benefits': [
        orgRoute('org.ast.projects.save-benefits', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            const f = await flagsFor(ctx, doc.data);
            if (!f.editBenefits) throw new HttpError(403, 'You cannot change the benefit points of this record.');
            const lists = await projectLists();
            let benefits: Benefit[];
            try { benefits = cleanBenefits(ctx.body.benefits, objs(doc.data.benefits) as unknown as Benefit[], lists, { uid: ctx.uid, name: nameOf(ctx), at: nowIso() }); } catch (e) { return bad(e); }
            await commit(ctx, p, doc, { ...doc.data, benefits: benefits as unknown as Plain }, 'benefit points updated', `${benefits.length} points`, !!f.override.editBenefits);
            await record(ctx, 'benefits.save', `${doc.id} ${str(doc.data.name)}`, `${benefits.length} points`, !!f.override.editBenefits);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/verify-benefit': [
        orgRoute('org.ast.projects.verify-benefit', 'AST.projects.verify', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            const f = await flagsFor(ctx, doc.data);
            if (!f.verifyBenefits) throw new HttpError(403, 'You cannot verify these benefits (Benefits Verifier right at the cost center, and not the proposer).');
            const list = objs(doc.data.benefits) as unknown as Benefit[];
            const code = str(ctx.body.code);
            const b = list.find((x) => x.code === code);
            if (!b) throw new HttpError(404, 'Benefit point not found.');
            if (b.status !== BENEFIT_STATUS.claimed) throw new HttpError(409, 'This benefit point is already assessed.');
            if (b.addedBy === ctx.uid) throw new HttpError(403, 'You added this benefit point, so someone else must verify it.');
            const outcome = str(ctx.body.outcome);
            if (outcome !== 'verified' && outcome !== 'not_achieved') throw new HttpError(400, 'Say whether the benefit is verified or not achieved.');
            const evidence = reasonOf(ctx.body, 'Give the evidence: measurement, report or document reference');
            const actual = ctx.body.actual === '' || ctx.body.actual === undefined || ctx.body.actual === null ? null : Number(ctx.body.actual);
            if (actual !== null && !Number.isFinite(actual)) throw new HttpError(400, 'The measured value must be a number.');
            if (b.target !== null && actual === null) throw new HttpError(400, 'This benefit has a target: record the measured value.');
            confirmed(ctx.body, 'Confirm you have checked the evidence yourself.');
            const next = list.map((x) => (x.code === code ? { ...x, status: outcome === 'verified' ? BENEFIT_STATUS.verified : BENEFIT_STATUS.notAchieved, actual, evidence, verifiedBy: ctx.uid, verifiedByName: nameOf(ctx), verifiedAt: nowIso() } : x));
            await commit(ctx, p, doc, { ...doc.data, benefits: next as unknown as Plain }, `benefit ${code} ${outcome === 'verified' ? 'verified' : 'not achieved'}`, evidence);
            await record(ctx, 'benefit.verify', `${doc.id} ${code}`, `${outcome}; actual ${actual ?? '—'}; ${evidence}`);
            return { ok: true };
        }),
    ],

    // ----- Appraisal: screening, technical assessment, cost estimate, business case -----
    'POST /api/org/ast/projects/save-screening': [
        orgRoute('org.ast.projects.save-screening', 'AST.projects.review', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).editScreening) throw new HttpError(403, 'Screening is done by a Technical Reviewer at this cost center while the idea is in screening.');
            if (str(doc.data.createdBy) === ctx.uid && ctx.testMode !== true) throw new HttpError(403, 'You proposed this idea, so someone else must screen it.');
            let sc;
            try { sc = cleanScreening(ctx.body.screening, await projectLists()); } catch (e) { return bad(e); }
            await commit(ctx, p, doc, { ...doc.data, screening: { ...sc, by: ctx.uid, byName: nameOf(ctx), at: nowIso() } as unknown as Plain }, `screening saved (${sc.totalPct}%, ${sc.recommendation})`, sc.comments.slice(0, 200));
            await record(ctx, 'screening.save', `${doc.id} ${str(doc.data.name)}`, `${sc.totalPct}%; ${sc.recommendation}`);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/save-assessment': [
        orgRoute('org.ast.projects.save-assessment', 'AST.projects.review', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).editAssessment) throw new HttpError(403, 'The technical assessment is written by a Technical Reviewer at this cost center during that stage.');
            let a;
            try { a = cleanAssessment(ctx.body.assessment, await projectLists()); } catch (e) { return bad(e); }
            await commit(ctx, p, doc, { ...doc.data, assessment: { ...a, assessedBy: ctx.uid, assessedByName: nameOf(ctx), assessedAt: nowIso() } as unknown as Plain }, 'technical assessment saved', a.feasibility);
            await record(ctx, 'assessment.save', `${doc.id} ${str(doc.data.name)}`, a.feasibility);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/save-estimate': [
        orgRoute('org.ast.projects.save-estimate', 'AST.projects.review', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).editEstimate) throw new HttpError(403, 'The cost estimate is prepared by a Technical Reviewer at this cost center during that stage.');
            let est: Estimate;
            try { est = cleanEstimate(ctx.body.estimate, await projectLists()); } catch (e) { return bad(e); }
            const settings = await planningSettings(ctx.orgId);
            const b = estimateBudget(est, settings.discountRatePct);
            await commit(ctx, p, doc, { ...doc.data, costEstimate: { ...est, discountRatePct: settings.discountRatePct, estimatedBy: ctx.uid, estimatedByName: nameOf(ctx), estimatedAt: nowIso() } as unknown as Plain,
                budget: { ...o(doc.data.budget), technical: b.budget } }, 'cost estimate and cost-benefit analysis saved', `budget ${b.budget}`);
            await record(ctx, 'estimate.save', `${doc.id} ${str(doc.data.name)}`, `capex ${b.capex} + contingency ${b.contingency}`);
            return { ok: true, budget: b };
        }),
    ],
    'POST /api/org/ast/projects/save-business-case': [
        orgRoute('org.ast.projects.save-business-case', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).editBusinessCase) throw new HttpError(403, 'The business case is written by a Project Manager (Assets) at this cost center during that stage.');
            let bc;
            try { bc = cleanBusinessCase(ctx.body.businessCase, await projectLists()); } catch (e) { return bad(e); }
            if (bc.routeKind === 'project' && !prjEnabled(ctx)) throw new HttpError(409, 'A managed project needs the Project Management (PRJ) module. Enable it under Modules, or choose a direct acquisition.');
            await commit(ctx, p, doc, { ...doc.data, businessCase: { ...bc, by: ctx.uid, byName: nameOf(ctx), at: nowIso() } as unknown as Plain }, `business case saved (${bc.routeKind === 'project' ? 'managed project' : 'direct acquisition'})`, bc.routeReason.slice(0, 200));
            await record(ctx, 'business-case.save', `${doc.id} ${str(doc.data.name)}`, `${bc.route}; ${bc.fundingSource}`);
            return { ok: true };
        }),
    ],

    // ----- Direct acquisition: commitments and actuals, stage checklist -----
    'POST /api/org/ast/projects/cost-entry': [
        orgRoute('org.ast.projects.cost-entry', 'AST.case.finance', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).costEntry) throw new HttpError(403, 'Commitments and actuals of a direct acquisition are recorded by the Capital Finance Reviewer once the budget is approved.');
            const list = objs(doc.data.costEntries) as unknown as CostEntry[];
            const now = nowIso();
            let next: CostEntry[], note: string;
            if (str(ctx.body.action) === 'reverse') {
                const code = str(ctx.body.code);
                const e = list.find((x) => x.code === code);
                if (!e || e.reverses || e.reversedBy) throw new HttpError(409, 'Only a live entry can be reversed.');
                const why = reasonOf(ctx.body, 'Give the reason for the reversal');
                const nc = `CE-${String(list.length + 1).padStart(4, '0')}`;
                next = [...list.map((x) => (x.code === code ? { ...x, reversedBy: nc } : x)), { ...e, code: nc, reverses: code, reversedBy: '', description: `Reversal of ${code}: ${why}`, byName: nameOf(ctx), at: now, date: today() }];
                note = `${code} reversed by ${nc}`;
            } else {
                let clean;
                try { clean = cleanCostEntry(ctx.body.entry, await projectLists(), list); } catch (e) { return bad(e); }
                if (list.length >= 2000) throw new HttpError(400, 'Up to 2,000 cost entries.');
                if (clean.kind === 'commitment') throw new HttpError(409, 'Commitments come from the purchase orders of this acquisition. Record here only costs that were not bought, such as internal work.');
                const b = budgetOf(doc.data);
                if (b.actual + clean.amount > b.approved + 0.005 && b.committed + clean.amount > b.approved + 0.005 && !bypass(ctx, 'ast.acquisition.over_budget')) throw new HttpError(409, `This commitment would exceed the approved budget (${b.approved}). A higher budget needs a new approval.`);
                const nc = `CE-${String(list.length + 1).padStart(4, '0')}`;
                next = [...list, { ...clean, code: nc, byName: nameOf(ctx), at: now, reversedBy: '' }];
                note = `${nc} ${clean.kind} ${clean.amount} ${clean.reference}`;
            }
            await commit(ctx, p, doc, { ...doc.data, costEntries: next as unknown as Plain }, `cost: ${note}`);
            await record(ctx, 'cost-entry', `${doc.id} ${str(doc.data.name)}`, note);
            return { ok: true };
        }),
    ],
    // What will be bought once the investment is approved. MEMS raises the requirement from it, with no second approval.
    'POST /api/org/ast/projects/purchase-plan': [
        orgRoute('org.ast.projects.purchase-plan', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id)), d = doc.data;
            if (!(await flagsFor(ctx, d)).planPurchase) throw new HttpError(403, 'The purchase plan is prepared with the business case, or at sourcing while nothing was raised yet.');
            const limit = Number(o(d.budget).approved) || Number(o(d.budget).technical) || 0;
            if (!(limit > 0)) throw new HttpError(409, 'Prepare the cost estimate first.');
            const old = str(d.replacesAsset) ? await getDoc(`organizations/${ctx.orgId}/assets/${str(d.replacesAsset)}`) : null, critical = str(o(old?.data.criticality).cls) === 'A';
            const lines = (await planLines(ctx, ctx.body.lines, str(d.nodeId), limit, ['asset', 'service', 'material'])).map((l) => ({ ...l, critical: str(l.type) === 'asset' && (l.critical === true || critical) }));
            await commit(ctx, p, doc, { ...d, purchasePlan: { lines, at: nowIso(), by: ctx.uid, byName: nameOf(ctx) } as Plain, purchaseProblem: '' }, 'purchase plan saved', `${lines.length} item(s)`);
            await record(ctx, 'purchase-plan', `${doc.id} ${str(d.name)}`, `${lines.length} item(s)`);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/raise-purchase': [
        orgRoute('org.ast.projects.raise-purchase', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).raisePurchase) throw new HttpError(409, 'There is nothing to raise: the plan is missing, or its requirement exists already.');
            const out = await raisePlanned(ctx, doc.id);
            if (out.problem) throw new HttpError(409, out.problem);
            return { ok: true, requirementId: out.id };
        }),
    ],
    'POST /api/org/ast/projects/tick': [
        orgRoute('org.ast.projects.tick', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            const d = doc.data;
            if (!(await flagsFor(ctx, d)).tick) throw new HttpError(403, 'Only a Project Manager (Assets) at this cost center updates the stage checklist.');
            const lists = await projectLists();
            const stage = str(d.stage);
            const code = str(ctx.body.deliverable);
            const item = deliverablesOf(lists, stage).find((x) => x.code === code);
            if (!item || AUTO[code]) throw new HttpError(400, 'This deliverable is not ticked by hand in this stage.');
            const done = ctx.body.done === true;
            const note = str(ctx.body.note).trim();
            if (done && note.length < 3) throw new HttpError(400, 'Give the evidence: document number (requisition, PO, goods receipt, asset tag, invoice) or where it is.');
            const checklist = o(d.checklist);
            await commit(ctx, p, doc, { ...d, checklist: { ...checklist, [stage]: { ...o(checklist[stage]), [code]: { done, note: note.slice(0, 300), by: ctx.uid, byName: nameOf(ctx), at: nowIso() } } } },
                `${done ? 'completed' : 'reopened'}: ${item.label}`, note);
            await record(ctx, 'checklist', `${doc.id} ${str(d.name)}`, `${stage}.${code}=${done}; ${note}`);
            return { ok: true };
        }),
    ],

    // ----- Status changes: submission, gates, hold, cancel, restore -----
    'POST /api/org/ast/projects/action': [
        orgRoute('org.ast.projects.action', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const action = str(ctx.body.action);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            const d = doc.data;
            const f = await flagsFor(ctx, d);
            const lists = await projectLists();
            const s = str(d.status), stage = str(d.stage), now = nowIso();
            const label = `${doc.id} ${str(d.name)}`;
            const stageDates = o(d.stageDates);
            let note = '', override = false;
            const save = (fields: Obj, act: string, n = '') => commit(ctx, p, doc, { ...d, ...fields }, act, n, override);
            const into = (k: string) => ({ ...stageDates, [stage]: { ...o(stageDates[stage]), end: today() }, [k]: { start: today() } });

            if (action === 'submit_idea') {
                if (!f.submitIdea) throw new HttpError(403, 'Only the idea owner submits the idea.');
                override = !!f.override.submitIdea;
                const missing = deliverables(d, lists).filter((x) => !x.done);
                if (missing.length) throw new HttpError(409, `Complete the idea first: ${missing.map((x) => x.label).join('; ')}.`);
                confirmed(ctx.body, 'Confirm the idea is described as fully as you can at this stage.');
                await save({ status: 'active', stage: 'screening', stageDates: into('screening'), submittedAt: now }, 'submitted: on the bucket list for screening');
            } else if (action === 'request_gate') {
                if (!f.requestGate) throw new HttpError(403, 'Requesting the next stage needs the Project Progress right at this cost center.');
                const missing = deliverables(d, lists).filter((x) => !x.done);
                if (missing.length && !bypass(ctx, 'ast.project.deliverables')) throw new HttpError(409, `Complete the stage first: ${missing.map((x) => x.label).join('; ')}.`);
                if (missing.length) override = true;
                confirmed(ctx.body, `Confirm ${stageLabel(lists, stage)} is complete and ready for the gate.`);
                note = str(ctx.body.note).slice(0, 300);
                const to = nextStage(stage);
                const gate = { from: stage, to: to ?? 'closed', requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: now, note, atVersion: Number(d.version) || 1 };
                if (stage === 'screening' && str(o(d.screening).recommendation) === 'reject') note = `${note} (screening recommends rejection)`.trim();
                if (stage === FINANCIAL_GATE) {
                    const feas = lists.projectFeasibility.find((x) => x.code === str(o(d.assessment).feasibility));
                    if (feas?.category === 'blocks') throw new HttpError(409, `The technical assessment concludes "${feas.label}". Cancel the idea or revise the assessment.`);
                    if (routeKind(d) === 'project' && !prjEnabled(ctx)) throw new HttpError(409, 'A managed project needs the Project Management (PRJ) module. Enable it under Modules, or change the delivery route.');
                    const amount = Number(o(d.budget).technical) || 0;
                    const route = await approvalRoute(ctx.orgId, ctx.me, amount, await getAuthority(ctx.orgId), ctx.testMode === true);
                    if (route.problems.length && !bypass(ctx, 'ast.project.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this budget. Ask the chart of authority administrator to set the bands.');
                    await save({ status: 'gate_finance', stage: APPROVAL_STAGE, stageDates: into(APPROVAL_STAGE), gate: { ...gate, to: 'sourcing', amount } }, 'business case submitted for investment approval', note);
                } else await save({ status: 'gate_review', gate }, `requested gate to ${to ? stageLabel(lists, to) : 'close-out'}`, note);
            } else if (action === 'withdraw_gate') {
                if (!f.withdrawGate) throw new HttpError(403, 'Only the person who requested the gate can withdraw it.');
                const back = str(o(d.gate).from);
                await save({ status: 'active', gate: null, ...(stage === APPROVAL_STAGE ? { stage: back, stageDates: { ...stageDates, [APPROVAL_STAGE]: {} } } : {}) }, 'gate request withdrawn');
            } else if (action === 'finance_confirm' || action === 'finance_return') {
                if (!f.finance) throw new HttpError(403, 'You cannot give the finance review (Capital Finance Reviewer right, and not the proposer or requester).');
                override = !!f.override.finance;
                if (override) bypass(ctx, 'ast.project.finance_maker');
                if (action === 'finance_return') {
                    note = reasonOf(ctx.body, 'Say what finance needs changed');
                    await save({ status: 'active', stage: FINANCIAL_GATE, gate: null, returnReason: note }, 'returned by finance', note);
                } else {
                    const fit = str(ctx.body.budgetFit), line = str(ctx.body.budgetLine).trim();
                    if (!['in_budget', 'needs_budget'].includes(fit)) throw new HttpError(400, 'Say whether the amount is in the capital budget.');
                    if (line.length < 3 || line.length > 80) throw new HttpError(400, 'Allocate the budget line (capital budget code, GL or project code).');
                    note = reasonOf(ctx.body, 'Record the finance review (funding, capital or expense treatment)');
                    confirmed(ctx.body, 'Confirm the estimate, contingency, accounting treatment and funding have been checked.');
                    const gate = o(d.gate);
                    const requester = (await orgUsers(ctx.orgId)).find((u) => u.id === str(gate.requestedBy)) ?? null;
                    const route = await approvalRoute(ctx.orgId, requester, Number(gate.amount) || 0, await getAuthority(ctx.orgId), ctx.testMode === true);
                    if (route.problems.length && !bypass(ctx, 'ast.project.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this budget.');
                    await save({ status: 'gate_approval', budget: { ...o(d.budget), line }, gate: { ...gate, finance: { by: ctx.uid, byName: nameOf(ctx), at: now, outcome: fit, line, note, override }, steps: route.steps, authorityVersion: route.authorityVersion } as unknown as Plain },
                        'finance review confirmed; budget line allocated', `${fit === 'in_budget' ? 'In capital budget' : 'Needs budget'} · ${line}: ${note}`);
                }
            } else if (action === 'approve_gate' || action === 'return_gate' || action === 'reject') {
                if (!f.decideGate) throw new HttpError(403, f.decideWhy || 'You cannot decide this gate (Project Gate Approver right at this cost center).');
                override = !!f.override.decideGate;
                if (override) bypass(ctx, 'ast.project.gate_approver');
                const gate = o(d.gate);
                if (action !== 'approve_gate') {
                    note = reasonOf(ctx.body, action === 'reject' ? 'Give the reason for rejecting' : 'Say what must change');
                    const back = stage === APPROVAL_STAGE ? { stage: FINANCIAL_GATE } : {};
                    await save(action === 'reject' ? { status: 'rejected', gate: null, returnReason: note, closedAt: now } : { status: 'active', gate: null, returnReason: note, ...back }, action === 'reject' ? 'rejected' : 'gate returned', note);
                } else {
                    confirmed(ctx.body, 'Confirm you have reviewed the stage deliverables and agree it moves on.');
                    note = str(ctx.body.note).slice(0, 300);
                    if (s === 'gate_approval') {
                        const cur = currentStep(d)!;
                        const list = steps(d).map((x) => (x.level === cur.level ? { ...x, status: 'approved' as const, by: ctx.uid, byName: nameOf(ctx), at: now, note, override } : x));
                        if (!list.every((x) => x.status === 'approved')) {
                            await save({ gate: { ...gate, steps: list } as unknown as Plain }, `approved ${cur.level} (${cur.positionTitle})`, note);
                            await record(ctx, 'gate.level', label, `${cur.level} ${note}`, override);
                            return { ok: true };
                        }
                        gate.steps = list;
                    }
                    const to = str(gate.to);
                    const passed = { ...gate, decidedBy: ctx.uid, decidedByName: nameOf(ctx), decidedAt: now, note, override };
                    if (stage === APPROVAL_STAGE) {
                        const budget = { ...o(d.budget), approved: Number(gate.amount) || 0 };
                        const base = { stage: 'sourcing', gate: null, gates: [...objs(d.gates), passed], returnReason: '', stageDates: into('sourcing'), budget, budgetApprovedAt: now };
                        if (routeKind(d) === 'project') {
                            const { createProjectFromAcquisition } = await import('./prj');
                            const prjId = await createProjectFromAcquisition(ctx, doc.id, { ...d, budget });
                            await save({ ...base, status: 'in_project', prjId, projectNumber: prjId, prjPhase: 'initiation', prjStatus: 'active' }, `investment approved; project ${prjId} created in Project Management`, note);
                        } else {
                            await save({ ...base, status: 'active' }, 'investment approved; direct acquisition goes to sourcing', note);
                            await record(ctx, 'investment.approved', label, note, override);
                            const out = await raisePlanned(ctx, doc.id);
                            return { ok: true, requirementId: out.id, purchaseProblem: out.problem };
                        }
                    } else if (to === 'closed') await save({ status: 'closed', gate: null, gates: [...objs(d.gates), passed], stageDates: { ...stageDates, [stage]: { ...o(stageDates[stage]), end: today() } }, closedAt: now, returnReason: '' }, 'closed after commercial acceptance', note);
                    else await save({ stage: to, status: 'active', gate: null, gates: [...objs(d.gates), passed], returnReason: '', stageDates: into(to) }, `gate passed: now ${stageLabel(lists, to)}`, note);
                }
            } else if (action === 'hold' || action === 'resume') {
                if (!(action === 'hold' ? f.hold : f.resume)) throw new HttpError(403, 'Putting on hold or resuming needs the Project Gate Approver right at this cost center.');
                note = reasonOf(ctx.body, 'Give the reason');
                await save({ status: action === 'hold' ? 'on_hold' : 'active' }, action === 'hold' ? 'put on hold (parked)' : 'resumed', note);
            } else if (action === 'cancel') {
                if (!f.cancel) throw new HttpError(403, 'Beyond the idea, only a Project Gate Approver at this cost center can cancel.');
                note = reasonOf(ctx.body, 'Give the reason for cancelling');
                await save({ status: 'cancelled', gate: null, closedAt: now }, 'cancelled', note);
            } else if (action === 'request_restore') {
                if (!f.requestRestore) throw new HttpError(403, 'Going back to an older version needs the Project Restore right at this cost center, on a live record that is not run in Project Management.');
                const version = Number(ctx.body.version);
                if (!Number.isInteger(version) || version < 1 || version >= (Number(d.version) || 1)) throw new HttpError(400, 'Choose an older version.');
                const v = await getDoc(`${p}/versions/${String(version).padStart(6, '0')}`);
                if (!v) throw new HttpError(404, 'Version not found.');
                const target = str(ctx.body.stage);
                if (!STAGE_KEYS.includes(target as never) || target === 'idea' || target === APPROVAL_STAGE || stageIndex(target) > stageIndex(stage)) throw new HttpError(400, 'Choose a stage up to the current one to restart at (not the idea or the approval itself).');
                note = reasonOf(ctx.body, 'Give the reason for going back');
                confirmed(ctx.body, 'Confirm you understand later work will be replaced by the older version once approved.');
                await save({ status: 'restore_pending', restore: { version, stage: target, fromStatus: s, requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: now, reason: note } },
                    `requested restore of version ${version}, restart at ${stageLabel(lists, target)}`, note);
            } else if (action === 'withdraw_restore') {
                if (!f.withdrawRestore) throw new HttpError(403, 'Only the person who requested the restore can withdraw it.');
                await save({ status: str(o(d.restore).fromStatus) || 'active', restore: null }, 'restore request withdrawn');
            } else if (action === 'approve_restore' || action === 'decline_restore') {
                if (!f.decideRestore) throw new HttpError(403, 'Another Project Gate Approver at this cost center must decide the restore.');
                override = !!f.override.decideRestore;
                if (override) bypass(ctx, 'ast.project.restore_maker');
                const r = o(d.restore);
                if (action === 'decline_restore') {
                    note = reasonOf(ctx.body, 'Give the reason for declining');
                    await save({ status: str(r.fromStatus) || 'active', restore: null }, 'restore declined', note);
                } else {
                    confirmed(ctx.body, 'Confirm the record goes back to the older version and restarts at the chosen stage.');
                    note = str(ctx.body.note).slice(0, 300);
                    const v = await getDoc(`${p}/versions/${String(Number(r.version)).padStart(6, '0')}`);
                    if (!v) throw new HttpError(404, 'The version to restore no longer exists.');
                    const snap = normalize(o(v.data.snapshot));
                    const target = str(r.stage);
                    const restored: Obj = {};
                    for (const k of RESTORABLE) if (k in snap) restored[k] = snap[k];
                    const keptStages: Obj = {};
                    for (const k of STAGE_KEYS) if (stageIndex(k) < stageIndex(target) && stageDates[k]) keptStages[k] = stageDates[k];
                    keptStages[target] = { start: today() };
                    const checklist = o(d.checklist);
                    const keptChecks: Obj = {};
                    for (const k of Object.keys(checklist)) if (stageIndex(k) < stageIndex(target)) keptChecks[k] = checklist[k];
                    const reopens = stageIndex(target) <= stageIndex(FINANCIAL_GATE);
                    const est = o(restored.costEstimate ?? d.costEstimate);
                    const technical = objs(est.options).length ? estimateBudget(est as unknown as Estimate, Number(est.discountRatePct) || 12).budget : Number(o(d.budget).technical) || 0;
                    await save({ ...restored, stage: target, status: 'active', gate: null, restore: null, stageDates: keptStages, checklist: keptChecks,
                        budget: { ...o(d.budget), technical, ...(reopens ? { approved: 0, line: '' } : {}) },
                        restores: [...objs(d.restores), { ...r, approvedBy: ctx.uid, approvedByName: nameOf(ctx), approvedAt: now, note, override, budgetReopened: reopens }] },
                        `restored version ${Number(r.version)}; restarted at ${stageLabel(lists, target)}${reopens ? '; budget approval reopened' : ''}`, note);
                }
            } else throw new HttpError(400, 'Unknown action.');
            await record(ctx, action, label, note, override);
            return { ok: true };
        }),
    ],
};
