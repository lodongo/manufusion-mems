// ---------------------------------------------------------------------------
// Asset Acquisition & Projects (AST) routes: project inception lifecycle from idea to handover.
//
// organizations/{orgId}/ast_projects/{PRJ-000001}
//   stage    bucket → technical_review → rfp → evaluation → execution_planning → execution → commissioning → handover
//   status   draft | active | gate_review | gate_finance | gate_approval | on_hold | rejected | cancelled | closed
//
// Option lists (project types, impacts, benefit types) are MEMS Asset Management metadata:
//   module_workspaces/AST/metadata/projectTypes | projectImpacts | projectBenefits
// (shipped defaults until MEMS admin loads them).
//
// Gates are maker-checker. The gate out of technical review commits a budget: finance review (AST.case.finance),
// then the organization's chart of authority on budget = recommended capital cost + contingency.
// Every change is audited and kept in the project's history; pending gates reach people as email, to-do and chat.
// ---------------------------------------------------------------------------
import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields, type Plain } from './core';
import { audit } from './audit';
import { orgRoute, type OrgContext } from './guards';
import { allowedAt } from './scopeGuard';
import { nextOrgCounter } from './positions';
import { bypass } from './testModeCore';
import { can } from './procurementSetup';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, myPositions, type Step } from './purchaseOrders';
import { orgUsers } from './org';
import { activeDictionary } from './assets';
import { requireAst, scopeOf } from './astLifecycle';
import { planningSettings } from './astPlanning';
import { DEFAULT_MODULE_METADATA } from './moduleDefaults';
import { CARE_STRATEGIES, OPTION_TYPES } from './astPlanningModel';
import {
    ESTIMATE_CLASSES, FINANCIAL_GATE, PROJECT_STAGES, TECHNICAL_SECTIONS, budgetOf, cleanIdea, cleanReview, cleanSchedule, nextStage, reviewBudget, stageOf,
} from './astProjectsModel';

export const PP = { view: 'AST.projects.view', propose: 'AST.projects.propose', manage: 'AST.projects.manage', approve: 'AST.projects.approve', finance: 'AST.case.finance' } as const;

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const today = () => nowIso().slice(0, 10);
const thisYear = () => Number(today().slice(0, 4));
const ID = /^PRJ-\d{6}$/;
const col = (org: string) => `organizations/${org}/ast_projects`;
const nameOf = (ctx: OrgContext) => `${str(ctx.me.data.firstName)} ${str(ctx.me.data.lastName)}`.trim() || ctx.actor.email;
const history = (d: Obj, ctx: OrgContext, action: string, note = '') =>
    [...objs(d.history), { at: nowIso(), by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 400) }].slice(-150) as unknown as Plain;
const record = (ctx: OrgContext, action: string, target: string, details = '') =>
    audit([{ category: 'data', action: `org.ast.projects.${action}`, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details: details.slice(0, 500), orgId: ctx.orgId }]);
function reasonOf(body: Obj, what: string) {
    const r = str(body.reason ?? body.note).trim();
    if (r.length < 10 || r.length > 500) throw new HttpError(400, `${what} (10 to 500 characters).`);
    return r;
}
const confirmed = (body: Obj, what: string) => { if (body.confirmed !== true) throw new HttpError(400, what); };
async function put(p: string, prior: Doc | null, data: Fields) {
    const ok = prior ? await writeDoc(p, data, { updateTime: prior.updateTime }) : await writeDoc(p, data, { exists: false });
    if (!ok) throw new HttpError(409, 'Someone else changed this project. Reload and try again.');
}
const anyRight = (ctx: OrgContext) => Object.values(PP).some((x) => can(ctx, x));
async function rightAt(ctx: OrgContext, perm: string, nodeId: string) {
    return can(ctx, perm) && (await allowedAt(ctx, [perm], nodeId, 'write'));
}

// ----- Metadata lists -----

type ListItem = { code: string; label: string; category: string; description: string; color: string };
async function metaList(key: 'projectTypes' | 'projectImpacts' | 'projectBenefits') {
    const doc = await getDoc(`module_workspaces/AST/metadata/${key}`);
    const db = objs(doc?.data.items);
    const items = db.length ? db : ((DEFAULT_MODULE_METADATA.AST ?? []).find((l) => l.key === key)?.items ?? []) as unknown as Obj[];
    const all = items.filter((i) => i.active !== false).map((i) => ({ code: str(i.code), label: str(i.label), category: str(i.category), description: str(i.description), color: str(i.color), selectable: i.selectable !== false }));
    return { all, selectable: all.filter((i) => i.selectable) as Array<ListItem & { selectable: boolean }>, loaded: !!doc };
}

// ----- Approval checks (exported for the workflow adapter) -----

const steps = (d: Obj): Step[] => objs(o(d.gate).steps) as unknown as Step[];
const currentStep = (d: Obj) => steps(d).find((s) => s.status === 'pending');
const makers = (d: Obj) => [str(d.createdBy), str(o(d.gate).requestedBy)].filter(Boolean);

export function projectGateCheck(ctx: OrgContext, d: Obj, atNode: boolean): { ok: boolean; why: string; testMode?: boolean } {
    const s = str(d.status);
    if (s !== 'gate_review' && s !== 'gate_approval') return { ok: false, why: '' };
    if (!can(ctx, PP.approve) || !atNode) return { ok: false, why: '' };
    let why = '';
    if (makers(d).includes(ctx.uid)) why = 'You proposed this project or requested this gate, so someone else must decide.';
    else if (s === 'gate_approval') {
        const step = currentStep(d);
        if (!step) return { ok: false, why: '' };
        if (!myPositions(ctx.me).includes(step.positionCode)) why = `Level ${step.level} is approved by ${step.positionTitle}.`;
        else if (str(o(o(d.gate).finance).by) === ctx.uid) why = 'You gave the finance review, so someone else must approve.';
        else if (steps(d).some((x) => x.status === 'approved' && x.by === ctx.uid)) why = 'You approved an earlier level, so a different person must approve this one.';
    }
    if (!why) return { ok: true, why: '' };
    if (ctx.testMode === true) return { ok: true, why: '', testMode: true };
    return { ok: false, why };
}
export function projectFinanceCheck(ctx: OrgContext, d: Obj): boolean {
    return str(d.status) === 'gate_finance' && can(ctx, PP.finance) && !makers(d).includes(ctx.uid);
}

/** Deliverables of the current stage: stages 1 and 2 complete themselves from the data; later stages are ticked. */
function deliverables(d: Obj) {
    const st = stageOf(str(d.stage));
    if (!st) return [];
    const ticks = o(o(d.checklist)[st.code]);
    const review = o(d.review);
    const auto: Record<string, boolean> = {
        idea_logged: !!(str(d.name) && str(d.nodeId) && str(d.projectType) && str(d.impact)),
        benefits_stated: str(d.benefits).length >= 20,
        rough_estimate: Number.isFinite(Number(o(d.budget).rough)),
        technical_assessment: Object.keys(o(review.sections)).length === TECHNICAL_SECTIONS.length,
        options_appraised: objs(review.options).length >= 2 && !!str(review.recommended),
        estimate_class: !!str(review.estimateClass),
        risks_identified: str(o(review.sections).risks).length >= 10 && str(o(review.sections).hse).length >= 10,
    };
    return st.deliverables.map((x) => {
        const t = o(ticks[x.code]);
        const isAuto = st.n <= 2;
        return { ...x, auto: isAuto, done: isAuto ? !!auto[x.code] : t.done === true, byName: str(t.byName), at: str(t.at), note: str(t.note) };
    });
}

async function viewFlags(ctx: OrgContext, d: Obj) {
    const s = str(d.status), stage = str(d.stage), nodeId = str(d.nodeId);
    const mine = str(d.createdBy) === ctx.uid;
    const manageHere = await rightAt(ctx, PP.manage, nodeId);
    const approveHere = await rightAt(ctx, PP.approve, nodeId);
    const gate = projectGateCheck(ctx, d, approveHere);
    const st = stageOf(stage)!;
    return {
        editIdea: can(ctx, PP.propose) && (mine || ctx.testMode === true) && (s === 'draft' || (s === 'active' && stage === 'bucket')),
        submitIdea: can(ctx, PP.propose) && (mine || ctx.testMode === true) && s === 'draft',
        editReview: manageHere && s === 'active' && stage === 'technical_review',
        editSchedule: manageHere && ['active', 'on_hold'].includes(s) && st.n >= 2,
        tick: manageHere && s === 'active' && st.n >= 3,
        requestGate: s === 'active' && ((stage === 'bucket' && (mine || manageHere)) || (stage !== 'bucket' && manageHere)),
        withdrawGate: ['gate_review', 'gate_finance', 'gate_approval'].includes(s) && str(o(d.gate).requestedBy) === ctx.uid,
        decideGate: gate.ok,
        decideWhy: ['gate_review', 'gate_approval'].includes(s) && can(ctx, PP.approve) && !gate.ok ? gate.why : '',
        finance: projectFinanceCheck(ctx, d),
        hold: approveHere && s === 'active',
        resume: approveHere && s === 'on_hold',
        cancel: ((mine && (s === 'draft' || (s === 'active' && stage === 'bucket'))) || approveHere) && ['draft', 'active', 'on_hold'].includes(s),
    };
}

async function loadProject(ctx: OrgContext, id: string) {
    if (!ID.test(id)) throw new HttpError(400, 'Choose a project.');
    const p = `${col(ctx.orgId)}/${id}`;
    const doc = await getDoc(p);
    if (!doc) throw new HttpError(404, 'Project not found.');
    return { p, doc };
}

async function canSee(ctx: OrgContext, d: Obj) {
    const scope = await scopeOf(ctx);
    if (scope === 'all' || scope.has(str(d.nodeId))) return true;
    if (str(d.createdBy) === ctx.uid) return true;
    return (can(ctx, PP.approve) || can(ctx, PP.finance)) && str(d.status) !== 'draft';
}

export const astProjectRoutes = {
    'POST /api/org/ast/projects/reference': [
        orgRoute('org.ast.projects.reference', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            if (!anyRight(ctx)) throw new HttpError(403, 'You need an Asset Projects role.');
            const [types, impacts, benefits, scope, nodes, settings] = await Promise.all([metaList('projectTypes'), metaList('projectImpacts'), metaList('projectBenefits'), scopeOf(ctx), listDocs(`organizations/${ctx.orgId}/structure`), planningSettings(ctx.orgId)]);
            let groups: Array<{ code: string; name: string }> = [], categories: Array<{ code: string; name: string; groupCode: string }> = [];
            try {
                const d = await activeDictionary();
                groups = d.groups.map((g) => ({ code: str(g.code), name: str(g.name) }));
                categories = d.categories.map((c) => ({ code: str(c.code), name: str(c.name), groupCode: str(c.groupCode) }));
            } catch { /* catalog not loaded: asset type cannot be chosen yet */ }
            const costCenters = nodes.filter((n) => str(n.data.level) === 'cost_center' && n.data.active !== false && (scope === 'all' || scope.has(n.id)))
                .map((n) => ({ id: n.id, code: str(n.data.code), name: str(n.data.name) })).sort((a, b) => a.code.localeCompare(b.code));
            return {
                stages: PROJECT_STAGES, technicalSections: TECHNICAL_SECTIONS, estimateClasses: ESTIMATE_CLASSES, optionTypes: OPTION_TYPES, strategies: CARE_STRATEGIES,
                types: types.all, impacts: impacts.selectable, benefits: benefits.selectable, metadataLoaded: types.loaded && impacts.loaded && benefits.loaded,
                groups, categories, costCenters, currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(), discountRatePct: settings.discountRatePct, thisYear: thisYear(),
                can: { propose: can(ctx, PP.propose), manage: can(ctx, PP.manage), approve: can(ctx, PP.approve), finance: can(ctx, PP.finance) },
            };
        }),
    ],
    'POST /api/org/ast/projects/list': [
        orgRoute('org.ast.projects.list', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            if (!anyRight(ctx)) throw new HttpError(403, 'You need an Asset Projects role.');
            const [docs, scope] = await Promise.all([listDocs(col(ctx.orgId)), scopeOf(ctx)]);
            const wide = can(ctx, PP.approve) || can(ctx, PP.finance);
            return {
                myUid: ctx.uid,
                projects: docs.filter((d) => scope === 'all' || scope.has(str(d.data.nodeId)) || str(d.data.createdBy) === ctx.uid || (wide && str(d.data.status) !== 'draft')).map((d) => {
                    const b = budgetOf(d.data);
                    return {
                        id: d.id, name: str(d.data.name), stage: str(d.data.stage), status: str(d.data.status), nodeCode: str(d.data.nodeCode), nodeName: str(d.data.nodeName),
                        projectType: str(d.data.projectTypeLabel), impact: str(d.data.impactLabel), assetType: str(d.data.assetTypeLabel), desiredYear: Number(d.data.desiredYear) || null,
                        rough: b.rough, approved: b.approved, committed: b.committed, actual: b.actual, currency: str(d.data.currency), proposedBy: str(d.data.createdByName), createdAt: str(d.data.createdAt),
                        updatedAt: str(d.data.updatedAt), waitingFor: str(d.data.status) === 'gate_approval' ? str(currentStep(d.data)?.positionTitle) : str(d.data.status) === 'gate_finance' ? 'Finance review' : str(d.data.status) === 'gate_review' ? 'Gate approval' : '',
                    };
                }).sort((a, b) => b.id.localeCompare(a.id)),
            };
        }),
    ],
    'POST /api/org/ast/projects/get': [
        orgRoute('org.ast.projects.get', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const { doc } = await loadProject(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, doc.data))) throw new HttpError(404, 'Project not found in your scope.');
            const d = doc.data;
            const settings = await planningSettings(ctx.orgId);
            const review = o(d.review);
            const analysis = objs(review.options).length ? reviewBudget(review as never, settings.discountRatePct) : null;
            return { project: { id: doc.id, ...d, history: objs(d.history).slice(-60) }, deliverables: deliverables(d), budget: budgetOf(d), analysis, can: await viewFlags(ctx, d), myUid: ctx.uid };
        }),
    ],
    'POST /api/org/ast/projects/save-idea': [
        orgRoute('org.ast.projects.save-idea', 'AST.projects.propose', async (ctx) => {
            requireAst(ctx);
            let idea;
            try { idea = cleanIdea(ctx.body.idea, thisYear()); } catch (e) { throw new HttpError(400, (e as Error).message); }
            if (!(await allowedAt(ctx, [PP.propose], idea.nodeId, 'write'))) throw new HttpError(403, 'You can only log projects for cost centers in your scope.');
            const node = await getDoc(`organizations/${ctx.orgId}/structure/${idea.nodeId}`);
            if (!node || str(node.data.level) !== 'cost_center') throw new HttpError(400, 'Choose a cost center.');
            const [types, impacts, benefits] = await Promise.all([metaList('projectTypes'), metaList('projectImpacts'), metaList('projectBenefits')]);
            const type = types.selectable.find((x) => x.code === idea.projectType);
            const impact = impacts.selectable.find((x) => x.code === idea.impact);
            if (!type) throw new HttpError(400, 'Choose an active project type.');
            if (!impact) throw new HttpError(400, 'Choose an active impact.');
            const bad = idea.benefitTypes.filter((c) => !benefits.selectable.some((x) => x.code === c));
            if (bad.length) throw new HttpError(400, 'Choose benefit types from the list.');
            let assetTypeLabel = '';
            try {
                const d = await activeDictionary();
                const cat = idea.assetCategory ? d.categories.find((c) => str(c.code) === idea.assetCategory) : null;
                const grp = d.groups.find((g) => str(g.code) === (cat ? str(cat.groupCode) : idea.assetGroup));
                if ((idea.assetCategory && !cat) || !grp) throw new Error();
                idea.assetGroup = str(grp.code);
                assetTypeLabel = cat ? `${str(grp.name)} › ${str(cat.name)}` : str(grp.name);
            } catch { throw new HttpError(400, 'Choose an asset type from the asset catalog.'); }
            if (idea.replacesAsset) {
                const a = await getDoc(`organizations/${ctx.orgId}/assets/${idea.replacesAsset}`);
                if (!a || str(a.data.status) === 'disposed') throw new HttpError(400, 'The asset to replace is not in the register.');
            }
            const typeGroup = types.all.find((x) => x.code === type.category);
            const now = nowIso();
            const fields = {
                ...idea, nodeCode: str(node.data.code), nodeName: str(node.data.name), assetTypeLabel,
                projectTypeLabel: typeGroup ? `${typeGroup.label} › ${type.label}` : type.label, impactLabel: impact.label,
                benefitLabels: idea.benefitTypes.map((c) => benefits.selectable.find((x) => x.code === c)!.label), currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(), updatedAt: now,
            };
            const id = str(ctx.body.id);
            if (id) {
                const { p, doc } = await loadProject(ctx, id);
                const d = doc.data;
                if (!(str(d.status) === 'draft' || (str(d.status) === 'active' && str(d.stage) === 'bucket'))) throw new HttpError(409, 'The idea can only be changed while it is on the bucket list.');
                if (str(d.createdBy) !== ctx.uid && !bypass(ctx, 'ast.project.owner')) throw new HttpError(403, 'Only the person who logged it can change it.');
                await put(p, doc, { ...d, ...fields, budget: { ...o(d.budget), rough: idea.estimate } as Plain, history: history(d, ctx, 'idea edited') } as Fields);
                await record(ctx, 'idea.edit', `${id} ${idea.name}`, `${fields.projectTypeLabel}; ${impact.label}; ${idea.estimate}`);
                return { id };
            }
            const seq = await nextOrgCounter(ctx.orgId, 'astProjectSeq');
            const newId = `PRJ-${String(seq).padStart(6, '0')}`;
            await put(`${col(ctx.orgId)}/${newId}`, null, { ...fields, stage: 'bucket', status: 'draft', budget: { rough: idea.estimate, technical: 0, approved: 0, committed: 0, actual: 0 } as Plain,
                stageDates: {} as Plain, checklist: {} as Plain, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, history: history({}, ctx, 'idea logged') } as Fields);
            await record(ctx, 'idea.create', `${newId} ${idea.name}`, `${fields.projectTypeLabel}; ${impact.label}; ${idea.estimate}`);
            return { id: newId };
        }),
    ],
    'POST /api/org/ast/projects/save-review': [
        orgRoute('org.ast.projects.save-review', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await loadProject(ctx, str(ctx.body.id));
            const d = doc.data;
            if (!(await viewFlags(ctx, d)).editReview) throw new HttpError(403, 'The technical review can only be edited by a project manager at this cost center while the project is in technical review.');
            let review;
            try { review = cleanReview(ctx.body.review); } catch (e) { throw new HttpError(400, (e as Error).message); }
            const settings = await planningSettings(ctx.orgId);
            const b = reviewBudget(review, settings.discountRatePct);
            await put(p, doc, { ...d, review: { ...review, discountRatePct: settings.discountRatePct, reviewedBy: ctx.uid, reviewedByName: nameOf(ctx), reviewedAt: nowIso() } as unknown as Plain,
                budget: { ...o(d.budget), technical: b.budget } as Plain, leadBy: str(d.leadBy) || ctx.uid, leadByName: str(d.leadByName) || nameOf(ctx), updatedAt: nowIso(),
                history: history(d, ctx, 'technical review saved', `${review.feasibility}; budget ${b.budget}`) } as Fields);
            await record(ctx, 'review.save', `${doc.id} ${str(d.name)}`, `${review.feasibility}; capex ${b.capex} + contingency ${b.contingency}`);
            return { ok: true, budget: b };
        }),
    ],
    'POST /api/org/ast/projects/save-schedule': [
        orgRoute('org.ast.projects.save-schedule', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await loadProject(ctx, str(ctx.body.id));
            const d = doc.data;
            if (!(await viewFlags(ctx, d)).editSchedule) throw new HttpError(403, 'Only a project manager at this cost center can plan the schedule, from technical review onwards.');
            let schedule;
            try { schedule = cleanSchedule(ctx.body.schedule); } catch (e) { throw new HttpError(400, (e as Error).message); }
            await put(p, doc, { ...d, schedule: schedule as unknown as Plain, updatedAt: nowIso(), history: history(d, ctx, 'schedule updated', `${schedule.stages.length} stages, ${schedule.tasks.length} tasks`) } as Fields);
            await record(ctx, 'schedule.save', `${doc.id} ${str(d.name)}`, `${schedule.stages.length} stages, ${schedule.tasks.length} tasks`);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/tick': [
        orgRoute('org.ast.projects.tick', 'AST.projects.manage', async (ctx) => {
            requireAst(ctx);
            const { p, doc } = await loadProject(ctx, str(ctx.body.id));
            const d = doc.data;
            if (!(await viewFlags(ctx, d)).tick) throw new HttpError(403, 'Only a project manager at this cost center can update the stage checklist.');
            const st = stageOf(str(d.stage))!;
            const code = str(ctx.body.deliverable);
            if (!st.deliverables.some((x) => x.code === code)) throw new HttpError(400, 'Unknown deliverable for this stage.');
            const done = ctx.body.done === true;
            const note = str(ctx.body.note).trim();
            if (done && note.length < 5) throw new HttpError(400, 'Say where the evidence is (document, reference) in at least 5 characters.');
            const checklist = o(d.checklist);
            const stageTicks = { ...o(checklist[st.code]), [code]: { done, note: note.slice(0, 300), by: ctx.uid, byName: nameOf(ctx), at: nowIso() } };
            await put(p, doc, { ...d, checklist: { ...checklist, [st.code]: stageTicks } as Plain, updatedAt: nowIso(), history: history(d, ctx, `${done ? 'completed' : 'reopened'}: ${st.deliverables.find((x) => x.code === code)!.label}`, note) } as Fields);
            await record(ctx, 'checklist', `${doc.id} ${str(d.name)}`, `${st.code}.${code}=${done}`);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/projects/action': [
        orgRoute('org.ast.projects.action', 'AST.projects.view', async (ctx) => {
            requireAst(ctx);
            const action = str(ctx.body.action);
            const { p, doc } = await loadProject(ctx, str(ctx.body.id));
            const d = doc.data;
            const flags = await viewFlags(ctx, d);
            const s = str(d.status), stage = str(d.stage), now = nowIso();
            const st = stageOf(stage)!;
            const label = `${doc.id} ${str(d.name)}`;
            const stageDates = o(d.stageDates);
            let note = '';
            const save = (fields: Obj, act: string, n = '') => put(p, doc, { ...d, ...fields, updatedAt: now, history: history(d, ctx, act, n) } as Fields);

            if (action === 'submit_idea') {
                if (!flags.submitIdea) throw new HttpError(403, 'Only the person who logged the idea can put it on the bucket list.');
                confirmed(ctx.body, 'Confirm the idea is described as fully as you can at this stage.');
                await save({ status: 'active', stageDates: { ...stageDates, bucket: { start: today() } }, submittedAt: now }, 'added to the bucket list');
            } else if (action === 'request_gate') {
                if (!flags.requestGate) throw new HttpError(403, 'You cannot request this gate now.');
                const missing = deliverables(d).filter((x) => !x.done);
                if (missing.length && !bypass(ctx, 'ast.project.deliverables')) throw new HttpError(409, `Complete the stage first: ${missing.map((x) => x.label).join('; ')}.`);
                confirmed(ctx.body, `Confirm ${st.label} is complete and ready for the gate.`);
                note = str(ctx.body.note).slice(0, 300);
                const to = nextStage(stage);
                if (stage === FINANCIAL_GATE) {
                    const review = o(d.review);
                    if (str(review.feasibility) === 'not_feasible') throw new HttpError(409, 'The technical review concludes the project is not feasible. Cancel it or revise the review.');
                    const amount = Number(o(d.budget).technical) || 0;
                    const authority = await getAuthority(ctx.orgId);
                    const route = await approvalRoute(ctx.orgId, ctx.me, amount, authority, ctx.testMode === true);
                    if (route.problems.length && !bypass(ctx, 'ast.project.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this budget. Ask the chart of authority administrator to set the bands.');
                    await save({ status: 'gate_finance', gate: { from: stage, to: to?.code ?? 'closed', requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: now, note, amount } as Plain }, `requested gate to ${to?.label}`, note);
                } else {
                    await save({ status: 'gate_review', gate: { from: stage, to: to?.code ?? 'closed', requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: now, note } as Plain }, `requested gate to ${to?.label ?? 'close-out'}`, note);
                }
            } else if (action === 'withdraw_gate') {
                if (!flags.withdrawGate) throw new HttpError(403, 'Only the person who requested the gate can withdraw it.');
                await save({ status: 'active', gate: null }, 'gate request withdrawn');
            } else if (action === 'finance_confirm' || action === 'finance_return') {
                if (!flags.finance) throw new HttpError(403, 'You cannot give the finance review (you need the Capital Finance Reviewer right and must not have proposed or requested it).');
                if (action === 'finance_return') {
                    note = reasonOf(ctx.body, 'Say what finance needs changed');
                    await save({ status: 'active', gate: null, returnReason: note }, 'returned by finance', note);
                } else {
                    const budget = str(ctx.body.budgetFit);
                    if (!['in_budget', 'needs_budget'].includes(budget)) throw new HttpError(400, 'Say whether the budget is in the capital plan.');
                    note = reasonOf(ctx.body, 'Record the finance review (funding, capital or expense treatment, budget line)');
                    confirmed(ctx.body, 'Confirm the estimate, contingency, accounting treatment and funding have been checked.');
                    const gate = o(d.gate);
                    const users = await orgUsers(ctx.orgId);
                    const requester = users.find((u) => u.id === str(gate.requestedBy)) ?? null;
                    const route = await approvalRoute(ctx.orgId, requester, Number(gate.amount) || 0, await getAuthority(ctx.orgId), ctx.testMode === true);
                    if (route.problems.length && !bypass(ctx, 'ast.project.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this budget.');
                    await save({ status: 'gate_approval', gate: { ...gate, finance: { by: ctx.uid, byName: nameOf(ctx), at: now, outcome: budget, note }, steps: route.steps, authorityVersion: route.authorityVersion } as unknown as Plain },
                        'finance review confirmed', `${budget === 'in_budget' ? 'In capital plan' : 'Needs budget'}: ${note}`);
                }
            } else if (action === 'approve_gate' || action === 'return_gate' || action === 'reject') {
                if (!flags.decideGate) throw new HttpError(403, flags.decideWhy || 'You cannot decide this gate.');
                if (ctx.testMode === true) bypass(ctx, 'ast.project.gate_approver');
                const gate = o(d.gate);
                if (action === 'return_gate' || action === 'reject') {
                    note = reasonOf(ctx.body, action === 'reject' ? 'Give the reason for rejecting the project' : 'Say what must change');
                    await save(action === 'reject' ? { status: 'rejected', gate: null, returnReason: note, closedAt: now } : { status: 'active', gate: null, returnReason: note }, action === 'reject' ? 'project rejected' : 'gate returned', note);
                } else {
                    confirmed(ctx.body, 'Confirm you have reviewed the stage deliverables and agree the project moves on.');
                    note = str(ctx.body.note).slice(0, 300);
                    const to = stageOf(str(gate.to));
                    if (s === 'gate_approval') {
                        const cur = currentStep(d)!;
                        const list = steps(d).map((x) => (x.level === cur.level ? { ...x, status: 'approved' as const, by: ctx.uid, byName: nameOf(ctx), at: now, note } : x));
                        if (!list.every((x) => x.status === 'approved')) {
                            await save({ gate: { ...gate, steps: list } as unknown as Plain }, `approved ${cur.level} (${cur.positionTitle})`, note);
                            await record(ctx, 'gate.level', label, `${cur.level} ${note}`);
                            return { ok: true };
                        }
                        gate.steps = list;
                    }
                    const passed = { ...gate, decidedBy: ctx.uid, decidedByName: nameOf(ctx), decidedAt: now, note };
                    const gates = [...objs(d.gates), passed];
                    const closeStage = { ...stageDates, [stage]: { ...o(stageDates[stage]), end: today() } };
                    if (!to) await save({ status: 'closed', gate: null, gates: gates as unknown as Plain, stageDates: closeStage, closedAt: now, returnReason: '' }, 'project closed after handover', note);
                    else await save({
                        stage: to.code, status: 'active', gate: null, gates: gates as unknown as Plain, returnReason: '',
                        stageDates: { ...closeStage, [to.code]: { start: today() } },
                        ...(stage === FINANCIAL_GATE ? { budget: { ...o(d.budget), approved: Number(gate.amount) || 0 }, budgetApprovedAt: now } : {}),
                    }, `gate passed: now ${to.label}`, note);
                }
            } else if (action === 'hold' || action === 'resume') {
                if (!(action === 'hold' ? flags.hold : flags.resume)) throw new HttpError(403, 'Only a project approver at this cost center can put a project on hold or resume it.');
                note = reasonOf(ctx.body, 'Give the reason');
                await save({ status: action === 'hold' ? 'on_hold' : 'active' }, action === 'hold' ? 'put on hold' : 'resumed', note);
            } else if (action === 'cancel') {
                if (!flags.cancel) throw new HttpError(403, 'You cannot cancel this project.');
                note = reasonOf(ctx.body, 'Give the reason for cancelling');
                await save({ status: 'cancelled', gate: null, closedAt: now }, 'cancelled', note);
            } else throw new HttpError(400, 'Unknown action.');
            await record(ctx, action, label, note);
            return { ok: true };
        }),
    ],
};
