// ---------------------------------------------------------------------------
// Asset Acquisition & Projects (AST) routes: project lifecycle management from idea to handover.
//
// organizations/{orgId}/ast_projects/{IDEA_YYYY_NNNNNN}            the project (latest version)
// organizations/{orgId}/ast_projects/{id}/versions/{NNNNNN}       every committed version: full snapshot, who, when, why
//
// Numbering: ideas IDEA_YYYY_NNNNNN; on passing the first gate the project also gets PRJ_YYYY_NNNNNN.
// Status: draft | active | gate_review | gate_finance | gate_approval | restore_pending | on_hold | rejected | cancelled | closed
//
// Rights come only from security roles (AST.projects.*). The idea owner may shape the idea (draft and bucket
// list) and request its first gate; beyond the idea the owner has no special right: they cannot change status,
// progress or cancel the project. Every decision is maker-checker. Test-mode relaxations for the organization
// super admin are recorded, audited and flagged to the screen (blue border).
//
// Versions: every change commits a new version. Any version can be viewed and compared. Going back to an older
// version and restarting at any stage up to the current one is requested (AST.projects.restore) and approved by
// someone else (AST.projects.approve). Financial records, verified benefits, history and numbering never roll back.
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
import { requireAst, scopeOf } from './astLifecycle';
import { planningSettings } from './astPlanning';
import { DEFAULT_MODULE_METADATA } from './moduleDefaults';
import {
    BENEFIT_STATUS, FINANCIAL_GATE, LIST_KEYS, PROJECT_ID, RESTORABLE, STAGE_KEYS, baselineVariance, budgetOf, cleanBenefits, cleanCostEntry, cleanCostPlan, cleanIdea, cleanRaid,
    cleanReview, cleanSchedule, cleanStatusReport, cpm, deliverablesOf, earnedValue, ideaNumber, makeBaseline, nextStage, projectNumber, resourceLoad, reviewBudget, stageIndex,
    stageLabel, usable, type Baseline, type Benefit, type CostEntry, type Lists, type Raid, type Review, type Task,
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

// ----- Lists from MEMS Asset Management metadata -----

export async function projectLists(): Promise<Lists & { loaded: boolean }> {
    const docs = await Promise.all(LIST_KEYS.map((k) => getDoc(`module_workspaces/AST/metadata/${k}`)));
    let loaded = true;
    const out = {} as Lists;
    LIST_KEYS.forEach((k, i) => {
        const db = objs(docs[i]?.data.items);
        if (!db.length) loaded = false;
        const items = db.length ? db : ((DEFAULT_MODULE_METADATA.AST ?? []).find((l) => l.key === k)?.items ?? []) as unknown as Obj[];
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
/** Writes the next version of a project and keeps a full snapshot of it. Fails if anyone changed it meanwhile. */
async function commit(ctx: OrgContext, path: string, prior: Doc | null, next: Obj, action: string, note = '', override = false) {
    const version = (Number(prior?.data.version) || 0) + 1;
    const at = nowIso();
    const entry = { at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 400), version, override };
    const data = { ...next, version, updatedAt: at, history: [...objs(prior?.data.history), entry].slice(-300) } as Fields;
    const ok = prior ? await writeDoc(path, data, { updateTime: prior.updateTime }) : await writeDoc(path, data, { exists: false });
    if (!ok) throw new HttpError(409, 'Someone else changed this project. Reload and try again.');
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
    if (gateMakers(d).includes(ctx.uid)) why = 'You proposed this project or requested this gate, so someone else must decide.';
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

const AUTO: Record<string, (d: Obj, lists: Lists) => boolean> = {
    'PDL-01-01': (d) => !!(str(d.name) && str(d.nodeId) && str(d.projectType) && str(d.impact) && (str(d.assetGroup) || str(d.assetCategory))),
    'PDL-01-02': (d) => objs(d.benefits).length > 0,
    'PDL-01-03': (d) => Number.isFinite(Number(o(d.budget).rough)),
    'PDL-02-01': (d, l) => usable(l.projectReviewSections).every((x) => str(o(o(d.review).sections)[x.code]).length >= 10),
    'PDL-02-02': (d) => objs(o(d.review).options).length >= 2 && !!str(o(d.review).recommended),
    'PDL-02-03': (d) => !!str(o(d.review).estimateClass),
    'PDL-02-04': (d) => str(o(o(d.review).sections)['PRS-005']).length >= 10 && str(o(o(d.review).sections)['PRS-009']).length >= 10,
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
    const inIdea = s === 'draft' || (stage === 'bucket' && s === 'active');
    const [manage, review, progress, approve, verify, restore, propose] = await Promise.all([PP.manage, PP.review, PP.progress, PP.approve, PP.verify, PP.restore, PP.propose].map((p) => rightAt(ctx, p, node)));
    const finance = can(ctx, PP.finance);
    const gate = projectGateCheck(ctx, d, approve);
    const fin = projectFinanceCheck(ctx, d);
    const rst = projectRestoreCheck(ctx, d, approve);
    const ownerIdea = inIdea && owner && propose;
    const override: Record<string, boolean> = {};
    const flag = (k: string, normal: boolean, viaOverride: boolean) => { if (!normal && viaOverride && ctx.testMode === true) { override[k] = true; return true; } return normal; };
    const live = ACTIVE.includes(s);
    const f = {
        editIdea: flag('editIdea', ownerIdea, inIdea && propose),
        submitIdea: flag('submitIdea', s === 'draft' && owner && propose, s === 'draft' && propose),
        editBenefits: flag('editBenefits', ownerIdea || (!inIdea && manage && live), inIdea && propose),
        verifyBenefits: s !== 'draft' && verify && !owner,
        editReview: review && s === 'active' && stage === 'technical_review',
        editPlan: manage && live && si >= 1,
        tick: (manage || ownerIdea) && s === 'active',
        costEntry: finance && live && si >= 2,
        requestGate: s === 'active' && ((stage === 'bucket' && owner) || progress),
        withdrawGate: GATES.includes(s) && str(o(d.gate).requestedBy) === ctx.uid,
        decideGate: gate.ok, finance: fin.ok,
        hold: approve && s === 'active' && !inIdea, resume: approve && s === 'on_hold',
        cancel: (approve && !inIdea && live) || (owner && inIdea),
        requestRestore: restore && live && Number(d.version) > 1,
        decideRestore: rst.ok, withdrawRestore: s === 'restore_pending' && str(o(d.restore).requestedBy) === ctx.uid,
        decideWhy: (s === 'gate_review' || s === 'gate_approval') && approve && !gate.ok ? gate.why : '',
    };
    if (gate.override) override.decideGate = true;
    if (fin.override) override.finance = true;
    if (rst.override) override.decideRestore = true;
    return { ...f, override };
}

async function load(ctx: OrgContext, id: string) {
    if (!PROJECT_ID.test(id)) throw new HttpError(400, 'Choose a project.');
    const p = `${col(ctx.orgId)}/${id}`;
    const doc = await getDoc(p);
    if (!doc) throw new HttpError(404, 'Project not found.');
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

// ----- Organization hierarchy for the cost center picker -----

const LOWER = new Set(['work_center', 'equipment', 'assembly']);
async function hierarchy(ctx: OrgContext) {
    const [nodes, view, write] = await Promise.all([listDocs(`organizations/${ctx.orgId}/structure`), viewScope(ctx), scopeOf(ctx)]);
    const keep = nodes.filter((n) => n.data.active !== false && str(n.data.status) !== 'inactive' && !LOWER.has(str(n.data.level)) && (view === 'all' || view.has(n.id)));
    const ids = new Set(keep.map((n) => n.id));
    return keep.map((n) => ({ id: n.id, parentId: ids.has(str(n.data.parentId)) ? str(n.data.parentId) : '', level: str(n.data.level), code: str(n.data.code), name: str(n.data.name),
        selectable: str(n.data.level) === 'cost_center' && (write === 'all' || write.has(n.id)) })).sort((a, b) => a.code.localeCompare(b.code));
}
async function pathOf(orgId: string, nodeId: string) {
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
                lists: rest, metadataLoaded: loaded, stageKeys: STAGE_KEYS, nodes, groups, categories,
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
            const t = today();
            return {
                myUid: ctx.uid,
                projects: docs.filter((d) => scope === 'all' || scope.has(str(d.data.nodeId)) || str(d.data.createdBy) === ctx.uid || (wide && str(d.data.status) !== 'draft')).map((d) => {
                    const b = budgetOf(d.data);
                    const tasks = objs(o(d.data.schedule).tasks) as unknown as Task[];
                    let ev = { percentComplete: 0, spi: null as number | null, cpi: null as number | null };
                    try { ev = earnedValue(tasks, objs(d.data.baselines).slice(-1)[0] as unknown as Baseline | undefined, b.actual, t); } catch { /* incomplete schedule */ }
                    const lastStatus = objs(d.data.statusReports).slice(-1)[0];
                    const raid = objs(d.data.raid).filter((x) => str(x.status) === 'open');
                    const s = str(d.data.status);
                    return {
                        id: d.id, projectNumber: str(d.data.projectNumber), name: str(d.data.name), stage: str(d.data.stage), status: s, version: Number(d.data.version) || 1,
                        nodeCode: str(d.data.nodeCode), nodeName: str(d.data.nodeName), projectType: str(d.data.projectTypeLabel), impact: str(d.data.impactLabel), assetType: str(d.data.assetTypeLabel),
                        desiredYear: Number(d.data.desiredYear) || null, rough: b.rough, approved: b.approved, committed: b.committed, actual: b.actual, currency: str(d.data.currency),
                        proposedBy: str(d.data.createdByName), createdAt: str(d.data.createdAt), updatedAt: str(d.data.updatedAt), health: str(lastStatus?.overall), percentComplete: ev.percentComplete,
                        spi: ev.spi, cpi: ev.cpi, openRaid: raid.length, criticalRaid: raid.filter((x) => str(x.severity) === 'PSV-004').length,
                        benefits: objs(d.data.benefits).length, benefitsVerified: objs(d.data.benefits).filter((x) => str(x.status) === BENEFIT_STATUS.verified).length,
                        waitingFor: s === 'gate_approval' ? str(currentStep(d.data)?.positionTitle) : s === 'gate_finance' ? 'Finance review' : s === 'gate_review' ? 'Gate decision' : s === 'restore_pending' ? 'Restore approval' : '',
                    };
                }).sort((a, b) => b.id.localeCompare(a.id)),
            };
        }),
    ],
    'POST /api/org/ast/projects/get': [
        orgRoute('org.ast.projects.get', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { doc } = await load(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, doc.data))) throw new HttpError(404, 'Project not found in your scope.');
            const d = doc.data;
            const [lists, settings] = await Promise.all([projectLists(), planningSettings(ctx.orgId)]);
            const review = o(d.review);
            const tasks = objs(o(d.schedule).tasks) as unknown as Task[];
            const baselines = objs(d.baselines) as unknown as Baseline[];
            const active = baselines.find((b) => b.code === str(ctx.body.baseline)) ?? baselines[baselines.length - 1];
            const budget = budgetOf(d);
            let schedule = null, evm = null, resources: ReturnType<typeof resourceLoad> = [];
            try {
                schedule = { cpm: cpm(tasks), variance: baselineVariance(tasks, active), baseline: active?.code ?? '' };
                evm = earnedValue(tasks, active, budget.actual, today());
                resources = resourceLoad(tasks);
            } catch { /* an incomplete schedule is shown without analysis */ }
            return {
                project: { id: doc.id, ...d, history: objs(d.history).slice(-100) },
                deliverables: deliverables(d, lists), budget,
                analysis: objs(review.options).length ? reviewBudget(review as unknown as Review, Number(review.discountRatePct) || settings.discountRatePct) : null,
                schedule, evm, resources, can: await flagsFor(ctx, d), myUid: ctx.uid,
            };
        }),
    ],
    'POST /api/org/ast/projects/versions': [
        orgRoute('org.ast.projects.versions', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, doc.data))) throw new HttpError(404, 'Project not found in your scope.');
            const vs = await listDocs(`${p}/versions`);
            return { current: Number(doc.data.version) || 1, versions: vs.map((v) => ({ version: Number(v.data.version), at: str(v.data.at), byName: str(v.data.byName), action: str(v.data.action), note: str(v.data.note), stage: str(v.data.stage), status: str(v.data.status), override: v.data.override === true })).sort((a, b) => b.version - a.version) };
        }),
    ],
    'POST /api/org/ast/projects/version': [
        orgRoute('org.ast.projects.version', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, doc.data))) throw new HttpError(404, 'Project not found in your scope.');
            const n = Number(ctx.body.version);
            if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'Choose a version.');
            const v = await getDoc(`${p}/versions/${String(n).padStart(6, '0')}`);
            if (!v) throw new HttpError(404, 'Version not found.');
            return { version: n, at: str(v.data.at), byName: str(v.data.byName), action: str(v.data.action), note: str(v.data.note), snapshot: o(v.data.snapshot) };
        }),
    ],

    // ----- The idea (owner during draft and bucket list) -----
    'POST /api/org/ast/projects/save-idea': [
        orgRoute('org.ast.projects.save-idea', 'AST.projects.propose', async (ctx) => {
            requireAst(ctx);
            const lists = await projectLists();
            let idea: ReturnType<typeof cleanIdea>;
            try { idea = cleanIdea(ctx.body.idea, lists, thisYear()); } catch (e) { return bad(e); }
            if (!(await allowedAt(ctx, [PP.propose], idea.nodeId, 'write'))) throw new HttpError(403, 'You can only log projects for cost centers in your scope.');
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
                if (!f.editIdea) throw new HttpError(403, 'Only the idea owner can change the idea, and only while it is a draft or on the bucket list.');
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
            await commit(ctx, `${col(ctx.orgId)}/${newId}`, null, { ...fields, benefits: benefits as unknown as Plain, stage: 'bucket', status: 'draft', budget: { rough: idea.estimate, technical: 0, approved: 0 },
                stageDates: {}, checklist: {}, raid: [], statusReports: [], costPlan: [], costEntries: [], baselines: [], schedule: { stages: [], tasks: [] },
                createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now }, 'idea logged');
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
            if (!f.editBenefits) throw new HttpError(403, 'You cannot change the benefit points of this project.');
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
            if (!f.verifyBenefits) throw new HttpError(403, 'You cannot verify the benefits of this project (Benefits Verifier right at its cost center, and not its proposer).');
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

    // ----- Technical review -----
    'POST /api/org/ast/projects/save-review': [
        orgRoute('org.ast.projects.save-review', 'AST.projects.review', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            const f = await flagsFor(ctx, doc.data);
            if (!f.editReview) throw new HttpError(403, 'The technical review is edited by a Technical Reviewer at this cost center while the project is in technical review.');
            const lists = await projectLists();
            let review: Review;
            try { review = cleanReview(ctx.body.review, lists); } catch (e) { return bad(e); }
            const settings = await planningSettings(ctx.orgId);
            const b = reviewBudget(review, settings.discountRatePct);
            const d = doc.data;
            await commit(ctx, p, doc, { ...d, review: { ...review, discountRatePct: settings.discountRatePct, reviewedBy: ctx.uid, reviewedByName: nameOf(ctx), reviewedAt: nowIso() } as unknown as Plain,
                budget: { ...o(d.budget), technical: b.budget }, leadBy: str(d.leadBy) || ctx.uid, leadByName: str(d.leadByName) || nameOf(ctx) }, 'technical review saved', `budget ${b.budget}`);
            await record(ctx, 'review.save', `${doc.id} ${str(d.name)}`, `${review.feasibility}; capex ${b.capex} + contingency ${b.contingency}`);
            return { ok: true, budget: b };
        }),
    ],

    // ----- Planning: schedule, baselines, RAID, status reports, cost plan, cost entries, checklist -----
    'POST /api/org/ast/projects/save-schedule': [
        orgRoute('org.ast.projects.save-schedule', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).editPlan) throw new HttpError(403, 'Only a Project Manager at this cost center plans the schedule, from technical review onwards.');
            let schedule;
            try { schedule = cleanSchedule(ctx.body.schedule, await projectLists()); } catch (e) { return bad(e); }
            await commit(ctx, p, doc, { ...doc.data, schedule: schedule as unknown as Plain }, 'schedule updated', `${schedule.tasks.length} tasks`);
            await record(ctx, 'schedule.save', `${doc.id} ${str(doc.data.name)}`, `${schedule.stages.length} stages, ${schedule.tasks.length} tasks`);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/baseline': [
        orgRoute('org.ast.projects.baseline', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).editPlan) throw new HttpError(403, 'Only a Project Manager at this cost center sets baselines.');
            const reason = reasonOf(ctx.body, 'Give the reason for this baseline');
            const prev = objs(doc.data.baselines) as unknown as Baseline[];
            const tasks = objs(o(doc.data.schedule).tasks) as unknown as Task[];
            let b: Baseline;
            try { b = makeBaseline(str(ctx.body.name), tasks, budgetOf(doc.data).approved || tasks.reduce((a, t) => a + t.budget, 0), prev, { name: nameOf(ctx), at: nowIso() }); } catch (e) { return bad(e); }
            await commit(ctx, p, doc, { ...doc.data, baselines: [...prev, { ...b, reason }] as unknown as Plain }, `baseline ${b.code} set`, reason);
            await record(ctx, 'baseline', `${doc.id} ${b.code}`, `${b.name}; finish ${b.finish}; ${reason}`);
            return { ok: true, code: b.code };
        }),
    ],
    'POST /api/org/ast/projects/save-raid': [
        orgRoute('org.ast.projects.save-raid', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).editPlan) throw new HttpError(403, 'Only a Project Manager at this cost center keeps the RAID log.');
            const lists = await projectLists();
            const list = objs(doc.data.raid) as unknown as Raid[];
            const code = str(ctx.body.code);
            const now = nowIso();
            let next: Raid[], note: string;
            if (str(ctx.body.action) === 'close') {
                const r = list.find((x) => x.code === code);
                if (!r || r.status !== 'open') throw new HttpError(409, 'Only an open entry can be closed.');
                const why = reasonOf(ctx.body, 'Say how it was resolved');
                next = list.map((x) => (x.code === code ? { ...x, status: 'closed' as const, closedNote: why, updatedAt: now } : x));
                note = `${code} closed: ${why}`;
            } else {
                let clean;
                try { clean = cleanRaid(ctx.body.entry, lists); } catch (e) { return bad(e); }
                if (code) {
                    const r = list.find((x) => x.code === code);
                    if (!r || r.status !== 'open') throw new HttpError(409, 'Only an open entry can be changed.');
                    next = list.map((x) => (x.code === code ? { ...x, ...clean, updatedAt: now } : x));
                    note = `${code} updated`;
                } else {
                    if (list.length >= 500) throw new HttpError(400, 'The RAID log holds up to 500 entries.');
                    const n = list.reduce((m, x) => Math.max(m, Number(x.code.slice(5)) || 0), 0) + 1;
                    const nc = `RAID-${String(n).padStart(3, '0')}`;
                    next = [...list, { code: nc, ...clean, status: 'open', closedNote: '', byName: nameOf(ctx), at: now, updatedAt: now }];
                    note = `${nc} added`;
                }
            }
            await commit(ctx, p, doc, { ...doc.data, raid: next as unknown as Plain }, `RAID log: ${note}`);
            await record(ctx, 'raid', `${doc.id} ${str(doc.data.name)}`, note);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/status-report': [
        orgRoute('org.ast.projects.status-report', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).editPlan) throw new HttpError(403, 'Only a Project Manager at this cost center publishes status reports.');
            let clean;
            try { clean = cleanStatusReport(ctx.body.report, await projectLists()); } catch (e) { return bad(e); }
            confirmed(ctx.body, 'Confirm the report is a true picture of the project today.');
            const list = objs(doc.data.statusReports);
            if (list.length >= 260) throw new HttpError(400, 'A project keeps up to 260 status reports.');
            const code = `SR-${String(list.length + 1).padStart(3, '0')}`;
            await commit(ctx, p, doc, { ...doc.data, statusReports: [...list, { code, date: today(), ...clean, byName: nameOf(ctx), at: nowIso() }] as unknown as Plain }, `status report ${code} published`, clean.summary.slice(0, 120));
            await record(ctx, 'status-report', `${doc.id} ${code}`, `overall ${clean.overall}`);
            return { ok: true, code };
        }),
    ],
    'POST /api/org/ast/projects/save-costplan': [
        orgRoute('org.ast.projects.save-costplan', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).editPlan) throw new HttpError(403, 'Only a Project Manager at this cost center keeps the cost plan.');
            let plan;
            try { plan = cleanCostPlan(ctx.body.plan, await projectLists()); } catch (e) { return bad(e); }
            const total = plan.reduce((a, x) => a + x.amount, 0);
            const approved = budgetOf(doc.data).approved;
            if (approved > 0 && total > approved + 0.005) throw new HttpError(409, `The cost plan (${total.toFixed(2)}) cannot exceed the approved budget (${approved.toFixed(2)}). A higher budget needs a new budget approval.`);
            await commit(ctx, p, doc, { ...doc.data, costPlan: plan as unknown as Plain }, 'cost plan updated', `total ${total.toFixed(2)}`);
            await record(ctx, 'costplan.save', `${doc.id} ${str(doc.data.name)}`, `${plan.length} lines, total ${total.toFixed(2)}`);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/cost-entry': [
        orgRoute('org.ast.projects.cost-entry', 'AST.case.finance', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            if (!(await flagsFor(ctx, doc.data)).costEntry) throw new HttpError(403, 'Commitments and actuals are recorded by the Capital Finance Reviewer once the budget is approved.');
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
                if (list.length >= 2000) throw new HttpError(400, 'Up to 2,000 cost entries per project.');
                const nc = `CE-${String(list.length + 1).padStart(4, '0')}`;
                next = [...list, { ...clean, code: nc, byName: nameOf(ctx), at: now, reversedBy: '' }];
                note = `${nc} ${clean.kind} ${clean.amount} ${clean.reference}`;
            }
            await commit(ctx, p, doc, { ...doc.data, costEntries: next as unknown as Plain }, `cost: ${note}`);
            await record(ctx, 'cost-entry', `${doc.id} ${str(doc.data.name)}`, note);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/tick': [
        orgRoute('org.ast.projects.tick', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await load(ctx, str(ctx.body.id));
            const d = doc.data;
            if (!(await flagsFor(ctx, d)).tick) throw new HttpError(403, 'Only a Project Manager at this cost center (or the idea owner during the idea) updates the stage checklist.');
            const lists = await projectLists();
            const stage = str(d.stage);
            const code = str(ctx.body.deliverable);
            const item = deliverablesOf(lists, stage).find((x) => x.code === code);
            if (!item || AUTO[code]) throw new HttpError(400, 'This deliverable is not ticked by hand in this stage.');
            const done = ctx.body.done === true;
            const note = str(ctx.body.note).trim();
            if (done && note.length < 5) throw new HttpError(400, 'Say where the evidence is (document, reference) in at least 5 characters.');
            const checklist = o(d.checklist);
            await commit(ctx, p, doc, { ...d, checklist: { ...checklist, [stage]: { ...o(checklist[stage]), [code]: { done, note: note.slice(0, 300), by: ctx.uid, byName: nameOf(ctx), at: nowIso() } } } },
                `${done ? 'completed' : 'reopened'}: ${item.label}`, note);
            await record(ctx, 'checklist', `${doc.id} ${str(d.name)}`, `${stage}.${code}=${done}`);
            return { ok: true };
        }),
    ],

    // ----- Status changes: gates, hold, cancel, restore -----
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

            if (action === 'submit_idea') {
                if (!f.submitIdea) throw new HttpError(403, 'Only the idea owner can put the idea on the bucket list.');
                override = !!f.override.submitIdea;
                confirmed(ctx.body, 'Confirm the idea is described as fully as you can at this stage.');
                await save({ status: 'active', stageDates: { ...stageDates, bucket: { start: today() } }, submittedAt: now }, 'added to the bucket list');
            } else if (action === 'request_gate') {
                if (!f.requestGate) throw new HttpError(403, stage === 'bucket' ? 'The idea owner or a person with the Project Progress right requests the first gate.' : 'Requesting the next stage needs the Project Progress right at this cost center.');
                const missing = deliverables(d, lists).filter((x) => !x.done);
                if (missing.length && !bypass(ctx, 'ast.project.deliverables')) throw new HttpError(409, `Complete the stage first: ${missing.map((x) => x.label).join('; ')}.`);
                if (missing.length) override = true;
                confirmed(ctx.body, `Confirm ${stageLabel(lists, stage)} is complete and ready for the gate.`);
                note = str(ctx.body.note).slice(0, 300);
                const to = nextStage(stage);
                const gate = { from: stage, to: to ?? 'closed', requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: now, note, atVersion: Number(d.version) || 1 };
                if (stage === FINANCIAL_GATE) {
                    const feas = lists.projectFeasibility.find((x) => x.code === str(o(d.review).feasibility));
                    if (feas?.category === 'blocks') throw new HttpError(409, `The technical review concludes "${feas.label}". Cancel the project or revise the review.`);
                    const amount = Number(o(d.budget).technical) || 0;
                    const route = await approvalRoute(ctx.orgId, ctx.me, amount, await getAuthority(ctx.orgId), ctx.testMode === true);
                    if (route.problems.length && !bypass(ctx, 'ast.project.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this budget. Ask the chart of authority administrator to set the bands.');
                    await save({ status: 'gate_finance', gate: { ...gate, amount } }, `requested gate to ${stageLabel(lists, to!)}`, note);
                } else await save({ status: 'gate_review', gate }, `requested gate to ${to ? stageLabel(lists, to) : 'close-out'}`, note);
            } else if (action === 'withdraw_gate') {
                if (!f.withdrawGate) throw new HttpError(403, 'Only the person who requested the gate can withdraw it.');
                await save({ status: 'active', gate: null }, 'gate request withdrawn');
            } else if (action === 'finance_confirm' || action === 'finance_return') {
                if (!f.finance) throw new HttpError(403, 'You cannot give the finance review (Capital Finance Reviewer right, and not the proposer or requester).');
                override = !!f.override.finance;
                if (override) bypass(ctx, 'ast.project.finance_maker');
                if (action === 'finance_return') {
                    note = reasonOf(ctx.body, 'Say what finance needs changed');
                    await save({ status: 'active', gate: null, returnReason: note }, 'returned by finance', note);
                } else {
                    const fit = str(ctx.body.budgetFit);
                    if (!['in_budget', 'needs_budget'].includes(fit)) throw new HttpError(400, 'Say whether the budget is in the capital plan.');
                    note = reasonOf(ctx.body, 'Record the finance review (funding, capital or expense treatment, budget line)');
                    confirmed(ctx.body, 'Confirm the estimate, contingency, accounting treatment and funding have been checked.');
                    const gate = o(d.gate);
                    const requester = (await orgUsers(ctx.orgId)).find((u) => u.id === str(gate.requestedBy)) ?? null;
                    const route = await approvalRoute(ctx.orgId, requester, Number(gate.amount) || 0, await getAuthority(ctx.orgId), ctx.testMode === true);
                    if (route.problems.length && !bypass(ctx, 'ast.project.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this budget.');
                    await save({ status: 'gate_approval', gate: { ...gate, finance: { by: ctx.uid, byName: nameOf(ctx), at: now, outcome: fit, note, override }, steps: route.steps, authorityVersion: route.authorityVersion } as unknown as Plain },
                        'finance review confirmed', `${fit === 'in_budget' ? 'In capital plan' : 'Needs budget'}: ${note}`);
                }
            } else if (action === 'approve_gate' || action === 'return_gate' || action === 'reject') {
                if (!f.decideGate) throw new HttpError(403, f.decideWhy || 'You cannot decide this gate (Project Gate Approver right at this cost center).');
                override = !!f.override.decideGate;
                if (override) bypass(ctx, 'ast.project.gate_approver');
                const gate = o(d.gate);
                if (action !== 'approve_gate') {
                    note = reasonOf(ctx.body, action === 'reject' ? 'Give the reason for rejecting the project' : 'Say what must change');
                    await save(action === 'reject' ? { status: 'rejected', gate: null, returnReason: note, closedAt: now } : { status: 'active', gate: null, returnReason: note }, action === 'reject' ? 'project rejected' : 'gate returned', note);
                } else {
                    confirmed(ctx.body, 'Confirm you have reviewed the stage deliverables and agree the project moves on.');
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
                    const closeStage = { ...stageDates, [stage]: { ...o(stageDates[stage]), end: today() } };
                    const extra: Obj = {};
                    if (stage === 'bucket' && !str(d.projectNumber)) {
                        const year = thisYear();
                        extra.projectNumber = projectNumber(year, await nextOrgCounter(ctx.orgId, `astProject${year}`));
                    }
                    if (stage === FINANCIAL_GATE) { extra.budget = { ...o(d.budget), approved: Number(gate.amount) || 0 }; extra.budgetApprovedAt = now; }
                    if (to === 'closed') await save({ status: 'closed', gate: null, gates: [...objs(d.gates), passed], stageDates: closeStage, closedAt: now, returnReason: '' }, 'project closed after handover', note);
                    else await save({ ...extra, stage: to, status: 'active', gate: null, gates: [...objs(d.gates), passed], returnReason: '', stageDates: { ...closeStage, [to]: { start: today() } } },
                        `gate passed: now ${stageLabel(lists, to)}${extra.projectNumber ? ` (project ${String(extra.projectNumber)})` : ''}`, note);
                }
            } else if (action === 'hold' || action === 'resume') {
                if (!(action === 'hold' ? f.hold : f.resume)) throw new HttpError(403, 'Putting a project on hold or resuming it needs the Project Gate Approver right at this cost center.');
                note = reasonOf(ctx.body, 'Give the reason');
                await save({ status: action === 'hold' ? 'on_hold' : 'active' }, action === 'hold' ? 'put on hold' : 'resumed', note);
            } else if (action === 'cancel') {
                if (!f.cancel) throw new HttpError(403, 'Beyond the idea, only a Project Gate Approver at this cost center can cancel the project.');
                note = reasonOf(ctx.body, 'Give the reason for cancelling');
                await save({ status: 'cancelled', gate: null, closedAt: now }, 'cancelled', note);
            } else if (action === 'request_restore') {
                if (!f.requestRestore) throw new HttpError(403, 'Going back to an older version needs the Project Restore right at this cost center, on a live project.');
                const version = Number(ctx.body.version);
                if (!Number.isInteger(version) || version < 1 || version >= (Number(d.version) || 1)) throw new HttpError(400, 'Choose an older version.');
                const v = await getDoc(`${p}/versions/${String(version).padStart(6, '0')}`);
                if (!v) throw new HttpError(404, 'Version not found.');
                const target = str(ctx.body.stage);
                if (!STAGE_KEYS.includes(target as never) || stageIndex(target) > stageIndex(stage)) throw new HttpError(400, 'Choose a stage up to the current one to restart at.');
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
                    confirmed(ctx.body, 'Confirm the project goes back to the older version and restarts at the chosen stage.');
                    note = str(ctx.body.note).slice(0, 300);
                    const v = await getDoc(`${p}/versions/${String(Number(r.version)).padStart(6, '0')}`);
                    if (!v) throw new HttpError(404, 'The version to restore no longer exists.');
                    const snap = o(v.data.snapshot);
                    const target = str(r.stage);
                    const restored: Obj = {};
                    for (const k of RESTORABLE) if (k in snap) restored[k] = snap[k];
                    const keptStages: Obj = {};
                    for (const k of STAGE_KEYS) if (stageIndex(k) < stageIndex(target) && stageDates[k]) keptStages[k] = stageDates[k];
                    keptStages[target] = { start: today() };
                    const checklist = o(d.checklist);
                    const keptChecks: Obj = {};
                    for (const k of Object.keys(checklist)) if (stageIndex(k) < stageIndex(target)) keptChecks[k] = checklist[k];
                    const reopensBudget = stageIndex(target) <= stageIndex(FINANCIAL_GATE);
                    const review = o(restored.review ?? d.review);
                    const technical = objs(review.options).length ? reviewBudget(review as unknown as Review, Number(review.discountRatePct) || 12).budget : Number(o(d.budget).technical) || 0;
                    await save({ ...restored, stage: target, status: 'active', gate: null, restore: null, stageDates: keptStages, checklist: keptChecks,
                        budget: { ...o(d.budget), technical, ...(reopensBudget ? { approved: 0 } : {}) },
                        restores: [...objs(d.restores), { ...r, approvedBy: ctx.uid, approvedByName: nameOf(ctx), approvedAt: now, note, override, budgetReopened: reopensBudget }] },
                        `restored version ${Number(r.version)}; restarted at ${stageLabel(lists, target)}${reopensBudget ? '; budget approval reopened' : ''}`, note);
                }
            } else throw new HttpError(400, 'Unknown action.');
            await record(ctx, action, label, note, override);
            return { ok: true };
        }),
    ],
};
