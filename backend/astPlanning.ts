// ---------------------------------------------------------------------------
// Asset Strategy & Planning (AST) routes.
//
// organizations/{orgId}/
//   ast_planning_settings/current   criticality matrix, review intervals, discount and escalation rates (AST.planning.setup)
//   ast_strategy/current            asset management policy and objectives (SAMP), approved by top management
//   ast_needs/{NEED-000001}         asset needs register: screened and accepted before appraisal
//   ast_criticality/{AST-000001}    asset criticality assessment (one per asset); approved snapshot kept while re-assessed
//   ast_lifecycle_plans/{class}     lifecycle plan per asset class: life, renewal trigger, care strategy by class
//   ast_cases/{BC-000001}           business case (options appraisal) approved through the chart of authority
//
// Controls on every record: maker-checker (the preparer never approves), scope (records at a place are only seen
// and changed by people whose access covers that place), a reason or confirmation on every decision, optimistic
// locking, history on the record and an audit entry. Pending steps reach the right people as email, to-do and chat
// actions through the workflow adapters.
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
import { catalogAttributes, currencyTable, lifecycleStatuses, requireAst, scopeOf, valuation } from './astLifecycle';
import { assetValue, lifecycleOf } from './astLifecycleModel';
import {
    CARE_STRATEGIES, CRIT_FACTORS, DEFAULT_PLANNING_SETTINGS, DISPOSAL_ROUTES, LIFECYCLE_PLAN_DEFAULT, NEED_TYPES, NEED_TYPE_CODES, OPTION_TYPES,
    addMonths, analyseOption, cleanLifecyclePlan, cleanOptions, cleanRatings, cleanSettings, cleanStrategy, detectServiceDateAttributes,
    forecastAsset, lifeFromCatalog, needPriority, scoreCriticality, strategyFor, suggestOption, yearOf,
    type CritClass, type CritSettings, type ForecastRow, type Ratings,
} from './astPlanningModel';

export const P = { view: 'AST.planning.view', manage: 'AST.planning.manage', approve: 'AST.planning.approve', setup: 'AST.planning.setup', finance: 'AST.case.finance' } as const;

type Obj = Record<string, unknown>;
const root = (org: string) => `organizations/${org}`;
const COL = { needs: 'ast_needs', crit: 'ast_criticality', plans: 'ast_lifecycle_plans', cases: 'ast_cases', strategy: 'ast_strategy', settings: 'ast_planning_settings' } as const;
const path = (org: string, c: keyof typeof COL, id: string) => `${root(org)}/${COL[c]}/${id}`;
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const today = () => nowIso().slice(0, 10);
const thisYear = () => Number(today().slice(0, 4));
const ID = { need: /^NEED-\d{6}$/, tag: /^AST-\d{6}$/, case: /^BC-\d{6}$/, cls: /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/ };

const nameOf = (ctx: OrgContext) => `${str(ctx.me.data.firstName)} ${str(ctx.me.data.lastName)}`.trim() || ctx.actor.email;
function history(d: Obj, ctx: OrgContext, action: string, note = '') {
    return [...objs(d.history), { at: nowIso(), by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 400) }].slice(-100) as unknown as Plain;
}
function record(ctx: OrgContext, action: string, target: string, details = '') {
    return audit([{ category: 'data', action: `org.ast.planning.${action}`, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details: details.slice(0, 500), orgId: ctx.orgId }]);
}
function reasonOf(body: Obj, min = 10, what = 'Give the reason') {
    const r = str(body.reason ?? body.note).trim();
    if (r.length < min || r.length > 500) throw new HttpError(400, `${what} (${min} to 500 characters).`);
    return r;
}
function confirmed(body: Obj, what: string) {
    if (body.confirmed !== true) throw new HttpError(400, what);
}
/** Writes only if nobody changed the record since it was read. */
async function put(p: string, prior: Doc | null, data: Fields) {
    const ok = prior ? await writeDoc(p, data, { updateTime: prior.updateTime }) : await writeDoc(p, data, { exists: false });
    if (!ok) throw new HttpError(409, 'Someone else changed this record. Reload and try again.');
}
const canView = (ctx: OrgContext) => [P.view, P.manage, P.approve, P.finance, P.setup].some((x) => can(ctx, x));
function needView(ctx: OrgContext) {
    requireAst(ctx);
    if (!canView(ctx)) throw new HttpError(403, 'You need an Asset Strategy & Planning role.');
}
async function needAt(ctx: OrgContext, perm: string, nodeId: string, what: string) {
    if (!can(ctx, perm) || !(await allowedAt(ctx, [perm], nodeId, 'write'))) throw new HttpError(403, `You do not hold the right to ${what} at this location.`);
}
const inScope = (scope: Set<string> | 'all', nodeId: string) => scope === 'all' || scope.has(nodeId);

export async function planningSettings(orgId: string): Promise<CritSettings & { version: number }> {
    const doc = await getDoc(path(orgId, 'settings', 'current'));
    if (!doc) return { ...DEFAULT_PLANNING_SETTINGS, version: 0 };
    try { return { ...cleanSettings(doc.data), version: Number(doc.data.version) || 1 }; } catch { return { ...DEFAULT_PLANNING_SETTINGS, version: Number(doc.data.version) || 1 }; }
}

async function assetsInScope(ctx: OrgContext) {
    const [scope, docs] = await Promise.all([scopeOf(ctx), listDocs(`${root(ctx.orgId)}/assets`)]);
    return docs.filter((d) => inScope(scope, str(d.data.nodeId)) && !['draft', 'rejected', 'pending_approval'].includes(str(d.data.status)));
}

// ----- Criticality -----

const critSummary = (d: Obj | undefined) => {
    const a = o(d?.approved);
    const res = o(a.result);
    return a.approvedAt ? { cls: str(res.cls) as CritClass, risk: Number(res.risk) || 0, rpn: Number(res.rpn) || 0, index: Number(res.index) || 0, reviewDue: str(a.reviewDue), approvedAt: str(a.approvedAt) } : null;
};

// ----- Business case approval (chart of authority) -----

const steps = (d: Obj): Step[] => objs(o(d.approval).steps) as unknown as Step[];
const currentStep = (d: Obj) => steps(d).find((s) => s.status === 'pending');

/** May this person approve the current level of a business case now; if not, why not. */
export function caseApproverCheck(ctx: OrgContext, d: Obj): { ok: boolean; why: string; testMode?: boolean } {
    if (str(d.status) !== 'pending_approval') return { ok: false, why: '' };
    const step = currentStep(d);
    if (!step || !can(ctx, P.approve)) return { ok: false, why: '' };
    let why = '';
    if (!myPositions(ctx.me).includes(step.positionCode)) why = `Level ${step.level} is approved by ${step.positionTitle}.`;
    else if ([str(d.createdBy), str(d.submittedBy)].includes(ctx.uid)) why = 'You prepared or submitted this business case, so someone else must approve it.';
    else if (str(o(d.finance).by) === ctx.uid) why = 'You gave the finance review, so someone else must approve it.';
    else if (steps(d).some((s) => s.status === 'approved' && s.by === ctx.uid)) why = 'You approved an earlier level, so a different person must approve this one.';
    if (!why) return { ok: true, why: '' };
    if (ctx.testMode === true) return { ok: true, why: '', testMode: true };
    return { ok: false, why };
}
export function caseFinanceCheck(ctx: OrgContext, d: Obj): boolean {
    return str(d.status) === 'finance_review' && can(ctx, P.finance) && ![str(d.createdBy), str(d.submittedBy)].includes(ctx.uid);
}

function caseView(ctx: OrgContext, d: Obj) {
    const chk = caseApproverCheck(ctx, d);
    const s = str(d.status);
    const mine = str(d.createdBy) === ctx.uid;
    return {
        edit: can(ctx, P.manage) && (mine || ctx.testMode === true) && ['draft', 'returned'].includes(s),
        submit: can(ctx, P.manage) && (mine || ctx.testMode === true) && ['draft', 'returned'].includes(s),
        withdraw: (str(d.submittedBy) === ctx.uid) && ['finance_review', 'pending_approval'].includes(s),
        finance: caseFinanceCheck(ctx, d),
        approve: chk.ok,
        approveWhy: s === 'pending_approval' && can(ctx, P.approve) && !chk.ok ? chk.why : '',
        cancel: can(ctx, P.manage) && mine && ['draft', 'returned'].includes(s),
    };
}

// ----- Helpers for maker-checker records (needs, criticality, plans, strategy) -----

function decide(ctx: OrgContext, d: Obj, perm: string) {
    if (!can(ctx, perm)) throw new HttpError(403, 'You do not hold the approval right for this.');
    const maker = [str(d.submittedBy), str(d.createdBy), str(d.preparedBy)].filter(Boolean);
    if (maker.includes(ctx.uid) && !bypass(ctx, 'ast.planning.maker_checker')) throw new HttpError(403, 'You prepared or submitted this, so someone else must decide.');
}

export const astPlanningRoutes = {
    // ===== Overview and settings =====
    'POST /api/org/ast/planning/overview': [
        orgRoute('org.ast.planning.overview', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const [settings, needs, crit, plans, cases, strategy, assets] = await Promise.all([
                planningSettings(ctx.orgId), listDocs(`${root(ctx.orgId)}/${COL.needs}`), listDocs(`${root(ctx.orgId)}/${COL.crit}`),
                listDocs(`${root(ctx.orgId)}/${COL.plans}`), listDocs(`${root(ctx.orgId)}/${COL.cases}`), getDoc(path(ctx.orgId, 'strategy', 'current')), assetsInScope(ctx),
            ]);
            const scoped = new Set(assets.map((a) => a.id));
            const critIn = crit.filter((c) => scoped.has(c.id));
            const due = today();
            return {
                settings,
                currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(),
                can: { view: true, manage: can(ctx, P.manage), approve: can(ctx, P.approve), setup: can(ctx, P.setup), finance: can(ctx, P.finance) },
                counts: {
                    assets: assets.length,
                    assessed: critIn.filter((c) => critSummary(c.data)).length,
                    reviewOverdue: critIn.filter((c) => { const x = critSummary(c.data); return x && x.reviewDue && x.reviewDue < due; }).length,
                    classA: critIn.filter((c) => critSummary(c.data)?.cls === 'A').length,
                    critPending: critIn.filter((c) => str(c.data.status) === 'pending_review').length,
                    needsOpen: needs.filter((n) => ['draft', 'submitted', 'returned', 'accepted', 'in_appraisal'].includes(str(n.data.status))).length,
                    needsPending: needs.filter((n) => str(n.data.status) === 'submitted').length,
                    plans: plans.filter((p) => o(p.data.approved).approvedAt).length,
                    plansPending: plans.filter((p) => str(p.data.status) === 'pending_approval').length,
                    casesPending: cases.filter((c) => ['finance_review', 'pending_approval'].includes(str(c.data.status))).length,
                    capitalApproved: cases.filter((c) => str(c.data.status) === 'approved').reduce((a, c) => a + (Number(c.data.amount) || 0), 0),
                },
                strategy: strategy ? { status: str(strategy.data.status), approvedVersion: Number(o(strategy.data.approved).version) || 0 } : null,
                reference: {
                    factors: CRIT_FACTORS, strategies: CARE_STRATEGIES, needTypes: NEED_TYPES, optionTypes: OPTION_TYPES, disposalRoutes: DISPOSAL_ROUTES,
                },
            };
        }),
    ],
    'POST /api/org/ast/planning/settings/save': [
        orgRoute('org.ast.planning.settings.save', 'AST.planning.setup', async (ctx) => {
            requireAst(ctx);
            const reason = reasonOf(ctx.body, 10, 'Give the reason for the change');
            confirmed(ctx.body, 'Confirm that the new settings re-rank criticality and forecasts from now on.');
            let clean: CritSettings;
            try { clean = cleanSettings(ctx.body.settings); } catch (e) { throw new HttpError(400, (e as Error).message); }
            const p = path(ctx.orgId, 'settings', 'current');
            const prior = await getDoc(p);
            if (Number(ctx.body.expectedVersion) !== (Number(prior?.data.version) || 0)) throw new HttpError(409, 'Someone else changed the settings. Reload and try again.');
            const version = (Number(prior?.data.version) || 0) + 1;
            await put(p, prior, { ...clean, version, updatedAt: nowIso(), updatedBy: ctx.uid, updatedByName: nameOf(ctx), history: history(prior?.data ?? {}, ctx, `version ${version}`, reason) } as unknown as Fields);
            await record(ctx, 'settings.save', `AST planning settings v${version}`, `A≥${clean.thresholds.A} B≥${clean.thresholds.B} C≥${clean.thresholds.C}; discount ${clean.discountRatePct}%; escalation ${clean.escalationPct}%. ${reason}`);
            return { ok: true, version };
        }),
    ],

    // ===== Strategy and objectives =====
    'POST /api/org/ast/planning/strategy/get': [
        orgRoute('org.ast.planning.strategy.get', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const d = await getDoc(path(ctx.orgId, 'strategy', 'current'));
            const data = d?.data ?? {};
            return { strategy: d ? { ...data, history: objs(data.history).slice(-30) } : null, thisYear: thisYear(),
                can: { edit: can(ctx, P.manage) && ['', 'draft', 'returned', 'approved'].includes(str(data.status)), approve: str(data.status) === 'pending_approval' && can(ctx, P.approve) && str(data.submittedBy) !== ctx.uid } };
        }),
    ],
    'POST /api/org/ast/planning/strategy/save': [
        orgRoute('org.ast.planning.strategy.save', 'AST.planning.manage', async (ctx) => {
            requireAst(ctx);
            let clean;
            try { clean = cleanStrategy(ctx.body.strategy, thisYear()); } catch (e) { throw new HttpError(400, (e as Error).message); }
            const p = path(ctx.orgId, 'strategy', 'current');
            const prior = await getDoc(p);
            const d = prior?.data ?? {};
            if (['pending_approval'].includes(str(d.status))) throw new HttpError(409, 'The strategy is waiting for approval. Withdraw it first.');
            await put(p, prior, { ...d, draft: clean as unknown as Plain, status: 'draft', preparedBy: ctx.uid, preparedByName: nameOf(ctx), updatedAt: nowIso(), history: history(d, ctx, 'draft saved') } as Fields);
            await record(ctx, 'strategy.save', 'Asset management strategy', `${clean.objectives.length} objectives`);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/planning/strategy/action': [
        orgRoute('org.ast.planning.strategy.action', 'AST.planning.view', async (ctx) => {
            requireAst(ctx);
            const action = str(ctx.body.action);
            const p = path(ctx.orgId, 'strategy', 'current');
            const prior = await getDoc(p);
            if (!prior) throw new HttpError(404, 'Save a strategy draft first.');
            const d = prior.data;
            const s = str(d.status);
            const now = nowIso();
            if (action === 'submit') {
                if (!can(ctx, P.manage)) throw new HttpError(403, 'You need the Asset Planner right.');
                if (!['draft', 'returned'].includes(s)) throw new HttpError(409, 'Only a draft can be submitted.');
                confirmed(ctx.body, 'Confirm the policy and objectives before submitting them for approval.');
                await put(p, prior, { ...d, status: 'pending_approval', submittedBy: ctx.uid, submittedByName: nameOf(ctx), submittedAt: now, updatedAt: now, history: history(d, ctx, 'submitted for approval') } as Fields);
            } else if (action === 'withdraw') {
                if (s !== 'pending_approval' || str(d.submittedBy) !== ctx.uid) throw new HttpError(409, 'Only the person who submitted can withdraw it.');
                await put(p, prior, { ...d, status: 'draft', updatedAt: now, history: history(d, ctx, 'withdrawn') } as Fields);
            } else if (action === 'approve' || action === 'return') {
                if (s !== 'pending_approval') throw new HttpError(409, 'Nothing is waiting for approval.');
                decide(ctx, d, P.approve);
                const note = action === 'return' ? reasonOf(ctx.body, 10, 'Say what must change') : str(ctx.body.note).slice(0, 300);
                if (action === 'approve') {
                    confirmed(ctx.body, 'Confirm that top management approves this policy and these objectives.');
                    const version = (Number(o(d.approved).version) || 0) + 1;
                    await put(p, prior, { ...d, status: 'approved', approved: { ...o(d.draft), version, approvedBy: ctx.uid, approvedByName: nameOf(ctx), approvedAt: now, preparedByName: str(d.preparedByName) } as Plain, updatedAt: now, history: history(d, ctx, `approved as version ${version}`, note) } as Fields);
                } else await put(p, prior, { ...d, status: 'returned', returnReason: note, updatedAt: now, history: history(d, ctx, 'returned', note) } as Fields);
            } else throw new HttpError(400, 'Unknown action.');
            await record(ctx, `strategy.${action}`, 'Asset management strategy', str(ctx.body.note || ctx.body.reason));
            return { ok: true };
        }),
    ],

    // ===== Criticality =====
    'POST /api/org/ast/planning/criticality/list': [
        orgRoute('org.ast.planning.criticality.list', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const [assets, crit, st] = await Promise.all([assetsInScope(ctx), listDocs(`${root(ctx.orgId)}/${COL.crit}`), lifecycleStatuses()]);
            const byTag = new Map(crit.map((c) => [c.id, c.data]));
            const due = today();
            let groups = new Map<string, string>();
            try { const d = await activeDictionary(); groups = new Map(d.groups.map((g) => [str(g.code), str(g.name)])); } catch { /* codes shown */ }
            return {
                rows: assets.map((a) => {
                    const c = byTag.get(a.id);
                    const sum = critSummary(c);
                    const life = lifecycleOf(a.data, st.statuses);
                    return {
                        tag: a.id, name: str(a.data.name), className: str(a.data.className), group: groups.get(str(a.data.groupCode)) || str(a.data.groupCode), location: `${str(a.data.nodeCode)} ${str(a.data.nodeName)}`.trim(),
                        lifecycle: life?.label ?? '', status: str(c?.status) || 'not_assessed',
                        cls: sum?.cls ?? '', risk: sum?.risk ?? null, rpn: sum?.rpn ?? null, index: sum?.index ?? null, reviewDue: sum?.reviewDue ?? '', overdue: !!(sum?.reviewDue && sum.reviewDue < due),
                        draftCls: str(o(c?.result).cls),
                    };
                }),
            };
        }),
    ],
    'POST /api/org/ast/planning/criticality/get': [
        orgRoute('org.ast.planning.criticality.get', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const tag = str(ctx.body.tag);
            if (!ID.tag.test(tag)) throw new HttpError(400, 'Choose an asset.');
            const a = await getDoc(`${root(ctx.orgId)}/assets/${tag}`);
            const scope = await scopeOf(ctx);
            if (!a || !inScope(scope, str(a.data.nodeId))) throw new HttpError(404, 'Asset not found in your scope.');
            const [c, settings] = await Promise.all([getDoc(path(ctx.orgId, 'crit', tag)), planningSettings(ctx.orgId)]);
            const d = c?.data ?? {};
            const s = str(d.status);
            const nodeId = str(a.data.nodeId);
            const mine = [str(d.submittedBy), str(d.assessedBy)].includes(ctx.uid);
            return {
                asset: { tag, name: str(a.data.name), className: str(a.data.className), location: `${str(a.data.nodeCode)} ${str(a.data.nodeName)}`.trim(), nodeId },
                assessment: c ? { status: s, ratings: o(d.ratings), notes: o(d.notes), result: o(d.result), assessedByName: str(d.assessedByName), submittedAt: str(d.submittedAt), returnReason: str(d.returnReason), approved: o(d.approved), history: objs(d.history).slice(-30) } : null,
                settings,
                can: {
                    edit: can(ctx, P.manage) && (await allowedAt(ctx, [P.manage], nodeId, 'write')) && s !== 'pending_review',
                    approve: s === 'pending_review' && can(ctx, P.approve) && (await allowedAt(ctx, [P.approve], nodeId, 'write')) && (!mine || ctx.testMode === true),
                    withdraw: s === 'pending_review' && str(d.submittedBy) === ctx.uid,
                },
            };
        }),
    ],
    /** Live score while the assessor rates (no save). */
    'POST /api/org/ast/planning/criticality/score': [
        orgRoute('org.ast.planning.criticality.score', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const r = o(ctx.body.ratings);
            const ratings: Ratings = {};
            for (const f of CRIT_FACTORS) { const v = Number(r[f.code]); ratings[f.code] = Number.isInteger(v) && v >= 1 && v <= 5 ? v : 1; }
            return { result: scoreCriticality(ratings, await planningSettings(ctx.orgId)) };
        }),
    ],
    'POST /api/org/ast/planning/criticality/save': [
        orgRoute('org.ast.planning.criticality.save', 'AST.planning.manage', async (ctx) => {
            requireAst(ctx);
            const tag = str(ctx.body.tag);
            if (!ID.tag.test(tag)) throw new HttpError(400, 'Choose an asset.');
            const a = await getDoc(`${root(ctx.orgId)}/assets/${tag}`);
            if (!a || ['draft', 'rejected', 'pending_approval', 'disposed'].includes(str(a.data.status))) throw new HttpError(409, 'Only approved assets in the register are assessed.');
            await needAt(ctx, P.manage, str(a.data.nodeId), 'assess criticality');
            let clean;
            try { clean = cleanRatings(ctx.body.ratings, ctx.body.notes); } catch (e) { throw new HttpError(400, (e as Error).message); }
            const settings = await planningSettings(ctx.orgId);
            const result = scoreCriticality(clean.ratings, settings);
            const p = path(ctx.orgId, 'crit', tag);
            const prior = await getDoc(p);
            const d = prior?.data ?? {};
            if (str(d.status) === 'pending_review') throw new HttpError(409, 'This assessment is waiting for review. Withdraw it first.');
            const now = nowIso();
            await put(p, prior, { ...d, assetName: str(a.data.name), nodeId: str(a.data.nodeId), ratings: clean.ratings, notes: clean.notes, result: result as unknown as Plain, settingsVersion: settings.version,
                status: 'draft', assessedBy: ctx.uid, assessedByName: nameOf(ctx), createdBy: str(d.createdBy) || ctx.uid, updatedAt: now, history: history(d, ctx, 'rated', `class ${result.cls}, risk ${result.risk}`) } as unknown as Fields);
            await record(ctx, 'criticality.save', `${tag} ${str(a.data.name)}`, `class ${result.cls} risk ${result.risk} RPN ${result.rpn}`);
            return { ok: true, result };
        }),
    ],
    'POST /api/org/ast/planning/criticality/action': [
        orgRoute('org.ast.planning.criticality.action', 'AST.planning.view', async (ctx) => {
            requireAst(ctx);
            const tag = str(ctx.body.tag), action = str(ctx.body.action);
            if (!ID.tag.test(tag)) throw new HttpError(400, 'Choose an asset.');
            const p = path(ctx.orgId, 'crit', tag);
            const prior = await getDoc(p);
            if (!prior) throw new HttpError(404, 'Rate the asset first.');
            const d = prior.data, s = str(d.status), nodeId = str(d.nodeId), now = nowIso();
            const label = `${tag} ${str(d.assetName)}`;
            if (action === 'submit') {
                await needAt(ctx, P.manage, nodeId, 'submit criticality');
                if (!['draft', 'returned'].includes(s)) throw new HttpError(409, 'Only a draft can be submitted.');
                confirmed(ctx.body, 'Confirm the ratings reflect the asset\'s real consequence and condition.');
                // Score again with today's settings so the reviewer sees the current method.
                const result = scoreCriticality(o(d.ratings) as Ratings, await planningSettings(ctx.orgId));
                await put(p, prior, { ...d, result: result as unknown as Plain, status: 'pending_review', submittedBy: ctx.uid, submittedByName: nameOf(ctx), submittedAt: now, updatedAt: now, history: history(d, ctx, 'submitted for review', `class ${result.cls}`) } as unknown as Fields);
            } else if (action === 'withdraw') {
                if (s !== 'pending_review' || str(d.submittedBy) !== ctx.uid) throw new HttpError(409, 'Only the person who submitted can withdraw it.');
                await put(p, prior, { ...d, status: 'draft', updatedAt: now, history: history(d, ctx, 'withdrawn') } as Fields);
            } else if (action === 'approve' || action === 'return') {
                if (s !== 'pending_review') throw new HttpError(409, 'Nothing is waiting for review.');
                await needAt(ctx, P.approve, nodeId, 'approve criticality');
                decide(ctx, { ...d, createdBy: str(d.assessedBy) }, P.approve);
                if (action === 'return') {
                    const why = reasonOf(ctx.body, 10, 'Say what must be re-rated');
                    await put(p, prior, { ...d, status: 'returned', returnReason: why, updatedAt: now, history: history(d, ctx, 'returned', why) } as Fields);
                } else {
                    confirmed(ctx.body, 'Confirm you have checked the ratings and their evidence.');
                    const settings = await planningSettings(ctx.orgId);
                    const result = scoreCriticality(o(d.ratings) as Ratings, settings);
                    const reviewDue = addMonths(now, settings.reviewMonths[result.cls]);
                    const approved = { ratings: o(d.ratings), notes: o(d.notes), result, approvedAt: now, approvedBy: ctx.uid, approvedByName: nameOf(ctx), assessedByName: str(d.assessedByName), reviewDue };
                    await put(p, prior, { ...d, result: result as unknown as Plain, status: 'approved', approved: approved as unknown as Plain, previous: d.approved ?? null, updatedAt: now, history: history(d, ctx, 'approved', `class ${result.cls}, review by ${reviewDue}`) } as unknown as Fields);
                    // The approved class is shown on the asset itself for maintenance and the register.
                    const asset = await getDoc(`${root(ctx.orgId)}/assets/${tag}`);
                    if (asset) await writeDoc(`${root(ctx.orgId)}/assets/${tag}`, { ...asset.data, criticality: { cls: result.cls, risk: result.risk, rpn: result.rpn, reviewDue, approvedAt: now } as Plain }, { updateTime: asset.updateTime });
                }
            } else throw new HttpError(400, 'Unknown action.');
            await record(ctx, `criticality.${action}`, label, str(ctx.body.note || ctx.body.reason));
            return { ok: true };
        }),
    ],

    // ===== Needs register =====
    'POST /api/org/ast/planning/needs/list': [
        orgRoute('org.ast.planning.needs.list', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const [docs, scope] = await Promise.all([listDocs(`${root(ctx.orgId)}/${COL.needs}`), scopeOf(ctx)]);
            const wide = can(ctx, P.approve) || can(ctx, P.finance);
            return { myUid: ctx.uid, needs: docs.filter((n) => inScope(scope, str(n.data.nodeId)) || (wide && str(n.data.status) !== 'draft')).map((n) => ({ id: n.id, ...n.data, history: objs(n.data.history).slice(-30) })).sort((a, b) => b.id.localeCompare(a.id)) };
        }),
    ],
    'POST /api/org/ast/planning/needs/save': [
        orgRoute('org.ast.planning.needs.save', 'AST.planning.manage', async (ctx) => {
            requireAst(ctx);
            const b = ctx.body;
            const id = str(b.id);
            const title = str(b.title).trim(), type = str(b.type), justification = str(b.justification).trim(), assetTag = str(b.assetTag), targetDate = str(b.targetDate), objectiveCode = str(b.objectiveCode).slice(0, 10);
            if (title.length < 5 || title.length > 120) throw new HttpError(400, 'Give the need a title of 5 to 120 characters.');
            if (!NEED_TYPE_CODES.includes(type)) throw new HttpError(400, 'Choose the type of need.');
            if (justification.length < 30 || justification.length > 2000) throw new HttpError(400, 'Explain why it is needed (30 to 2,000 characters).');
            if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || targetDate < today()) throw new HttpError(400, 'Choose a target date from today on.');
            const cost = Number(b.estimatedCost);
            if (!Number.isFinite(cost) || cost < 0 || cost > 1e13) throw new HttpError(400, 'Enter the estimated cost (0 or more).');
            let nodeId = str(b.nodeId), assetName = '', cls: CritClass | '' = '';
            if (assetTag) {
                if (!ID.tag.test(assetTag)) throw new HttpError(400, 'Choose a valid asset.');
                const a = await getDoc(`${root(ctx.orgId)}/assets/${assetTag}`);
                if (!a || ['draft', 'rejected', 'pending_approval', 'disposed'].includes(str(a.data.status))) throw new HttpError(409, 'Choose an approved asset from the register.');
                nodeId = str(a.data.nodeId); assetName = str(a.data.name);
                cls = (critSummary((await getDoc(path(ctx.orgId, 'crit', assetTag)))?.data)?.cls ?? '') as CritClass | '';
            } else if (['replacement'].includes(type)) throw new HttpError(400, 'A replacement need must name the asset to be replaced.');
            if (!/^[A-Za-z0-9_-]{1,120}$/.test(nodeId)) throw new HttpError(400, 'Choose where the need is (site, department or cost center).');
            await needAt(ctx, P.manage, nodeId, 'raise asset needs');
            const node = await getDoc(`${root(ctx.orgId)}/structure/${nodeId}`);
            if (!node || !['site', 'department', 'cost_center', 'work_center'].includes(str(node.data.level))) throw new HttpError(400, 'Choose a site, department or cost center.');
            const pr = needPriority(type, cls, targetDate, today());
            const now = nowIso();
            const fields = { title, type, justification, assetTag, assetName, nodeId, nodeCode: str(node.data.code), nodeName: str(node.data.name), targetDate, estimatedCost: Math.round(cost * 100) / 100, currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(), objectiveCode, criticalityClass: cls, priority: pr.score, priorityBand: pr.band, updatedAt: now };
            if (id) {
                if (!ID.need.test(id)) throw new HttpError(400, 'Invalid need.');
                const p = path(ctx.orgId, 'needs', id);
                const prior = await getDoc(p);
                if (!prior) throw new HttpError(404, 'Need not found.');
                if (!['draft', 'returned'].includes(str(prior.data.status))) throw new HttpError(409, 'Only a draft or returned need can be changed.');
                if (str(prior.data.createdBy) !== ctx.uid && !bypass(ctx, 'ast.need.owner')) throw new HttpError(403, 'Only the person who raised it can change it.');
                await put(p, prior, { ...prior.data, ...fields, history: history(prior.data, ctx, 'edited') } as Fields);
                await record(ctx, 'need.edit', `${id} ${title}`, `${type} ${pr.band}`);
                return { id };
            }
            const seq = await nextOrgCounter(ctx.orgId, 'astNeedSeq');
            const newId = `NEED-${String(seq).padStart(6, '0')}`;
            await put(path(ctx.orgId, 'needs', newId), null, { ...fields, status: 'draft', createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, history: history({}, ctx, 'raised') } as Fields);
            await record(ctx, 'need.create', `${newId} ${title}`, `${type} ${pr.band} at ${fields.nodeCode}`);
            return { id: newId };
        }),
    ],
    'POST /api/org/ast/planning/needs/action': [
        orgRoute('org.ast.planning.needs.action', 'AST.planning.view', async (ctx) => {
            requireAst(ctx);
            const id = str(ctx.body.id), action = str(ctx.body.action);
            if (!ID.need.test(id)) throw new HttpError(400, 'Choose a need.');
            const p = path(ctx.orgId, 'needs', id);
            const prior = await getDoc(p);
            if (!prior) throw new HttpError(404, 'Need not found.');
            const d = prior.data, s = str(d.status), now = nowIso(), nodeId = str(d.nodeId);
            let next = '', note = '';
            if (action === 'submit') {
                await needAt(ctx, P.manage, nodeId, 'submit needs');
                if (!['draft', 'returned'].includes(s)) throw new HttpError(409, 'Only a draft can be submitted.');
                if (str(d.createdBy) !== ctx.uid && !bypass(ctx, 'ast.need.owner')) throw new HttpError(403, 'Only the person who raised it can submit it.');
                confirmed(ctx.body, 'Confirm the need, its cost estimate and target date.');
                next = 'submitted';
                await put(p, prior, { ...d, status: next, submittedBy: ctx.uid, submittedByName: nameOf(ctx), submittedAt: now, updatedAt: now, history: history(d, ctx, 'submitted for screening') } as Fields);
            } else if (action === 'withdraw') {
                if (s !== 'submitted' || str(d.submittedBy) !== ctx.uid) throw new HttpError(409, 'Only the person who submitted can withdraw it.');
                next = 'draft';
                await put(p, prior, { ...d, status: next, updatedAt: now, history: history(d, ctx, 'withdrawn') } as Fields);
            } else if (['accept', 'return', 'reject'].includes(action)) {
                if (s !== 'submitted') throw new HttpError(409, 'Nothing is waiting for screening.');
                await needAt(ctx, P.approve, nodeId, 'screen needs');
                decide(ctx, d, P.approve);
                note = action === 'accept' ? str(ctx.body.note).slice(0, 300) : reasonOf(ctx.body, 10, action === 'return' ? 'Say what must change' : 'Give the reason for rejecting');
                if (action === 'accept') confirmed(ctx.body, 'Confirm the need is valid and should be appraised.');
                next = action === 'accept' ? 'accepted' : action === 'return' ? 'returned' : 'rejected';
                await put(p, prior, { ...d, status: next, decidedBy: ctx.uid, decidedByName: nameOf(ctx), decidedAt: now, ...(action !== 'accept' ? { returnReason: note } : {}), updatedAt: now, history: history(d, ctx, next, note) } as Fields);
            } else if (action === 'cancel') {
                if (!['draft', 'returned', 'accepted'].includes(s)) throw new HttpError(409, 'This need cannot be cancelled now.');
                if (str(d.createdBy) !== ctx.uid && !can(ctx, P.approve)) throw new HttpError(403, 'Only the person who raised it or an approver can cancel it.');
                note = reasonOf(ctx.body, 10, 'Give the reason for cancelling');
                next = 'cancelled';
                await put(p, prior, { ...d, status: next, updatedAt: now, history: history(d, ctx, 'cancelled', note) } as Fields);
            } else throw new HttpError(400, 'Unknown action.');
            await record(ctx, `need.${action}`, `${id} ${str(d.title)}`, note);
            return { status: next };
        }),
    ],

    // ===== Lifecycle plans per asset class =====
    'POST /api/org/ast/planning/plans/list': [
        orgRoute('org.ast.planning.plans.list', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const [assets, plans] = await Promise.all([assetsInScope(ctx), listDocs(`${root(ctx.orgId)}/${COL.plans}`)]);
            let classes = new Map<string, { name: string; life: number | null; group: string }>();
            try {
                const d = await activeDictionary();
                classes = new Map([...d.classes.values()].map((c) => [str(c.code), { name: str(c.name), life: lifeFromCatalog(c.usefulLifeYears), group: str(c.groupCode) }]));
            } catch { /* catalog not loaded */ }
            const used = new Map<string, number>();
            for (const a of assets) used.set(str(a.data.classCode), (used.get(str(a.data.classCode)) ?? 0) + 1);
            const byClass = new Map(plans.map((p) => [p.id, p.data]));
            const codes = [...new Set([...used.keys(), ...byClass.keys()])].filter(Boolean);
            return {
                plans: codes.map((code) => {
                    const p = byClass.get(code);
                    const ap = o(p?.approved);
                    return { classCode: code, className: classes.get(code)?.name || str(p?.className) || code, assets: used.get(code) ?? 0, catalogLife: classes.get(code)?.life ?? null,
                        status: str(p?.status) || 'none', approved: ap.approvedAt ? ap : null, draft: o(p?.draft), returnReason: str(p?.returnReason), preparedBy: str(p?.preparedBy), submittedBy: str(p?.submittedBy) };
                }).sort((a, b) => b.assets - a.assets || a.classCode.localeCompare(b.classCode)),
                defaults: LIFECYCLE_PLAN_DEFAULT,
                myUid: ctx.uid,
            };
        }),
    ],
    'POST /api/org/ast/planning/plans/save': [
        orgRoute('org.ast.planning.plans.save', 'AST.planning.manage', async (ctx) => {
            requireAst(ctx);
            const code = str(ctx.body.classCode);
            if (!ID.cls.test(code)) throw new HttpError(400, 'Choose an asset class.');
            let clean;
            try { clean = cleanLifecyclePlan(ctx.body.plan); } catch (e) { throw new HttpError(400, (e as Error).message); }
            let className = '';
            try { const d = await activeDictionary(); const c = d.classes.get(code); if (!c) throw new Error(); className = str(c.name); } catch { throw new HttpError(400, 'That asset class is not in the active asset catalog.'); }
            const p = path(ctx.orgId, 'plans', code);
            const prior = await getDoc(p);
            const d = prior?.data ?? {};
            if (str(d.status) === 'pending_approval') throw new HttpError(409, 'This plan is waiting for approval. Withdraw it first.');
            await put(p, prior, { ...d, className, draft: clean as unknown as Plain, status: 'draft', preparedBy: ctx.uid, preparedByName: nameOf(ctx), updatedAt: nowIso(), history: history(d, ctx, 'draft saved') } as Fields);
            await record(ctx, 'plan.save', `${code} ${className}`, `life ${clean.usefulLifeYears}y, renew at ${clean.renewalAtLifePct}%`);
            return { ok: true };
        }),
    ],
    'POST /api/org/ast/planning/plans/action': [
        orgRoute('org.ast.planning.plans.action', 'AST.planning.view', async (ctx) => {
            requireAst(ctx);
            const code = str(ctx.body.classCode), action = str(ctx.body.action);
            if (!ID.cls.test(code)) throw new HttpError(400, 'Choose an asset class.');
            const p = path(ctx.orgId, 'plans', code);
            const prior = await getDoc(p);
            if (!prior) throw new HttpError(404, 'Save a plan first.');
            const d = prior.data, s = str(d.status), now = nowIso();
            let note = '';
            if (action === 'submit') {
                if (!can(ctx, P.manage)) throw new HttpError(403, 'You need the Asset Planner right.');
                if (!['draft', 'returned'].includes(s)) throw new HttpError(409, 'Only a draft can be submitted.');
                confirmed(ctx.body, 'Confirm the useful life, renewal trigger and care strategies.');
                await put(p, prior, { ...d, status: 'pending_approval', submittedBy: ctx.uid, submittedByName: nameOf(ctx), submittedAt: now, updatedAt: now, history: history(d, ctx, 'submitted for approval') } as Fields);
            } else if (action === 'withdraw') {
                if (s !== 'pending_approval' || str(d.submittedBy) !== ctx.uid) throw new HttpError(409, 'Only the person who submitted can withdraw it.');
                await put(p, prior, { ...d, status: 'draft', updatedAt: now, history: history(d, ctx, 'withdrawn') } as Fields);
            } else if (action === 'approve' || action === 'return') {
                if (s !== 'pending_approval') throw new HttpError(409, 'Nothing is waiting for approval.');
                decide(ctx, d, P.approve);
                if (action === 'return') {
                    note = reasonOf(ctx.body, 10, 'Say what must change');
                    await put(p, prior, { ...d, status: 'returned', returnReason: note, updatedAt: now, history: history(d, ctx, 'returned', note) } as Fields);
                } else {
                    confirmed(ctx.body, 'Confirm the plan applies to every asset of this class.');
                    await put(p, prior, { ...d, status: 'approved', approved: { ...o(d.draft), approvedAt: now, approvedBy: ctx.uid, approvedByName: nameOf(ctx), preparedByName: str(d.preparedByName) } as Plain, updatedAt: now, history: history(d, ctx, 'approved') } as Fields);
                }
            } else throw new HttpError(400, 'Unknown action.');
            await record(ctx, `plan.${action}`, `${code} ${str(d.className)}`, note);
            return { ok: true };
        }),
    ],

    // ===== Renewal forecast =====
    'POST /api/org/ast/planning/forecast': [
        orgRoute('org.ast.planning.forecast', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const year = thisYear();
            const local = (str(ctx.org.data.currencyCode) || 'USD').toUpperCase();
            const fx = await currencyTable();
            const asked = str(ctx.body.reportingCurrency).toUpperCase();
            if (asked && !fx.per.has(asked)) throw new HttpError(400, 'Choose an enabled reporting currency.');
            const reporting = asked || (local === 'USD' ? 'EUR' : 'USD');
            const [assets, settings, crit, plans, st, attrs] = await Promise.all([assetsInScope(ctx), planningSettings(ctx.orgId), listDocs(`${root(ctx.orgId)}/${COL.crit}`), listDocs(`${root(ctx.orgId)}/${COL.plans}`), lifecycleStatuses(), catalogAttributes()]);
            const val = await valuation(attrs);
            const dateAttrs = detectServiceDateAttributes(attrs);
            let classes = new Map<string, number | null>(), groups = new Map<string, string>();
            try { const d = await activeDictionary(); classes = new Map([...d.classes.values()].map((c) => [str(c.code), lifeFromCatalog(c.usefulLifeYears)])); groups = new Map(d.groups.map((g) => [str(g.code), str(g.name)])); } catch { /* catalog not loaded */ }
            const critBy = new Map(crit.map((c) => [c.id, c.data]));
            const planBy = new Map(plans.map((p) => [p.id, o(p.data.approved)]));
            const toLocal = fx.rateTo(local), toRep = fx.rateTo(reporting);
            const rows: Array<ForecastRow & { name: string; group: string; className: string; cls: string; lifecycle: string; planSource: string; reporting: number | null }> = [];
            for (const a of assets) {
                const life = lifecycleOf(a.data, st.statuses);
                if (!life?.inAssetBase || str(a.data.status) === 'disposed') continue;
                const attributes = o(a.data.attributes);
                const plan = planBy.get(str(a.data.classCode)) ?? {};
                const ap = o(critBy.get(a.id)?.approved);
                const ratings = o(ap.ratings);
                const v = assetValue(attributes, val.cfg, local);
                const lr = v ? toLocal(v.currency) : null;
                const inService = dateAttrs.map((c) => yearOf(attributes[c], year)).find((y) => y !== null) ?? null;
                const f = forecastAsset({
                    tag: a.id, inServiceYear: inService,
                    lifeYears: plan.approvedAt ? Number(plan.usefulLifeYears) : classes.get(str(a.data.classCode)) ?? null,
                    renewalAtLifePct: plan.approvedAt ? Number(plan.renewalAtLifePct) : 100,
                    condition: Number(ratings.CON) || null,
                    renewalConditionRating: plan.approvedAt ? Number(plan.renewalConditionRating) : 4,
                    cost: v && lr !== null ? Math.round(v.amount * lr * 100) / 100 : null,
                    cls: (str(o(ap.result).cls) || '') as CritClass | '',
                }, year, settings.escalationPct);
                const rr = toRep(local);
                rows.push({ ...f, name: str(a.data.name), group: groups.get(str(a.data.groupCode)) || str(a.data.groupCode), className: str(a.data.className), cls: str(o(ap.result).cls), lifecycle: life.label,
                    planSource: plan.approvedAt ? 'Lifecycle plan' : classes.get(str(a.data.classCode)) ? 'Catalog' : '', reporting: f.escalated !== null && rr !== null ? Math.round(f.escalated * rr * 100) / 100 : null });
            }
            const horizon = Array.from({ length: settings.forecastYears }, (_, i) => year + i);
            const byYear = horizon.map((y) => {
                const r = rows.filter((x) => x.renewalYear === y);
                return { year: y, count: r.length, local: Math.round(r.reduce((a, x) => a + (x.escalated ?? 0), 0)), reporting: Math.round(r.reduce((a, x) => a + (x.reporting ?? 0), 0)), unvalued: r.filter((x) => x.escalated === null).length };
            });
            return {
                year, horizon: settings.forecastYears, escalationPct: settings.escalationPct, currency: { local, reporting, options: [...fx.names.keys()].sort() },
                byYear, rows: rows.sort((a, b) => (a.renewalYear ?? 9999) - (b.renewalYear ?? 9999) || b.priority - a.priority),
                gaps: { noDate: rows.filter((r) => r.age === null).length, noLife: rows.filter((r) => r.age !== null && r.lifeYears === null).length, noValue: rows.filter((r) => r.cost === null).length },
                serviceDateAttributes: dateAttrs.slice(0, 3),
            };
        }),
    ],

    // ===== Business cases and capital plan =====
    'POST /api/org/ast/planning/cases/list': [
        orgRoute('org.ast.planning.cases.list', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const [docs, scope] = await Promise.all([listDocs(`${root(ctx.orgId)}/${COL.cases}`), scopeOf(ctx)]);
            const wide = can(ctx, P.approve) || can(ctx, P.finance);
            return {
                cases: docs.filter((c) => inScope(scope, str(c.data.nodeId)) || (wide && str(c.data.status) !== 'draft')).map((c) => ({
                    id: c.id, number: c.id, title: str(c.data.title), needId: str(c.data.needId), status: str(c.data.status), amount: Number(c.data.amount) || 0, currency: str(c.data.currency),
                    plannedYear: Number(c.data.plannedYear) || null, recommended: str(o(objs(c.data.options).find((x) => str(x.code) === str(c.data.recommended))).label), nodeCode: str(c.data.nodeCode),
                    priorityBand: str(c.data.priorityBand), preparedByName: str(c.data.createdByName), approvedAt: str(c.data.approvedAt), step: str(currentStep(c.data)?.positionTitle),
                })).sort((a, b) => b.id.localeCompare(a.id)),
            };
        }),
    ],
    'POST /api/org/ast/planning/cases/get': [
        orgRoute('org.ast.planning.cases.get', 'AST.planning.view', async (ctx) => {
            needView(ctx);
            const id = str(ctx.body.id);
            if (!ID.case.test(id)) throw new HttpError(400, 'Choose a business case.');
            const c = await getDoc(path(ctx.orgId, 'cases', id));
            if (!c) throw new HttpError(404, 'Business case not found.');
            const scope = await scopeOf(ctx);
            const wide = can(ctx, P.approve) || can(ctx, P.finance);
            if (!inScope(scope, str(c.data.nodeId)) && !(wide && str(c.data.status) !== 'draft')) throw new HttpError(404, 'Business case not found in your scope.');
            const settings = await planningSettings(ctx.orgId);
            const rate = Number(c.data.discountRatePct) || settings.discountRatePct;
            const options = objs(c.data.options);
            return { case: { id, ...c.data, history: objs(c.data.history).slice(-40) }, analysis: options.map((x) => analyseOption(x as never, rate)), can: caseView(ctx, c.data), myUid: ctx.uid };
        }),
    ],
    'POST /api/org/ast/planning/cases/save': [
        orgRoute('org.ast.planning.cases.save', 'AST.planning.manage', async (ctx) => {
            requireAst(ctx);
            const b = ctx.body;
            let options;
            try { options = cleanOptions(b.options); } catch (e) { throw new HttpError(400, (e as Error).message); }
            const recommended = str(b.recommended);
            const rec = options.find((x) => x.code === recommended);
            if (!rec) throw new HttpError(400, 'Choose the recommended option.');
            const reason = str(b.recommendationReason).trim();
            if (reason.length < 30 || reason.length > 2000) throw new HttpError(400, 'Explain the recommendation (30 to 2,000 characters): cost, risk, objectives.');
            const plannedYear = Number(b.plannedYear);
            if (!Number.isInteger(plannedYear) || plannedYear < thisYear() || plannedYear > thisYear() + 30) throw new HttpError(400, 'Choose the year the money is needed (this year or later).');
            const settings = await planningSettings(ctx.orgId);
            const now = nowIso();
            const analysis = options.map((x) => analyseOption(x, settings.discountRatePct));
            const suggested = suggestOption(options, settings.discountRatePct);
            const id = str(b.id);
            const base = { options: options as unknown as Plain, recommended, recommendationReason: reason, plannedYear, amount: rec.capex, currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(),
                discountRatePct: settings.discountRatePct, analysis: analysis as unknown as Plain, suggested, updatedAt: now };
            if (id) {
                if (!ID.case.test(id)) throw new HttpError(400, 'Invalid business case.');
                const p = path(ctx.orgId, 'cases', id);
                const prior = await getDoc(p);
                if (!prior) throw new HttpError(404, 'Business case not found.');
                if (!['draft', 'returned'].includes(str(prior.data.status))) throw new HttpError(409, 'Only a draft or returned case can be changed.');
                if (str(prior.data.createdBy) !== ctx.uid && !bypass(ctx, 'ast.case.owner')) throw new HttpError(403, 'Only the person who prepared it can change it.');
                await needAt(ctx, P.manage, str(prior.data.nodeId), 'prepare business cases');
                await put(p, prior, { ...prior.data, ...base, history: history(prior.data, ctx, 'edited', `${rec.label}: ${rec.capex}`) } as Fields);
                await record(ctx, 'case.edit', `${id} ${str(prior.data.title)}`, `${rec.label} ${rec.capex}`);
                return { id };
            }
            const needId = str(b.needId);
            if (!ID.need.test(needId)) throw new HttpError(400, 'Choose the accepted need this case appraises.');
            const np = path(ctx.orgId, 'needs', needId);
            const need = await getDoc(np);
            if (!need || str(need.data.status) !== 'accepted') throw new HttpError(409, 'Only an accepted need can be appraised. Have it screened first.');
            await needAt(ctx, P.manage, str(need.data.nodeId), 'prepare business cases');
            const seq = await nextOrgCounter(ctx.orgId, 'astCaseSeq');
            const newId = `BC-${String(seq).padStart(6, '0')}`;
            await put(path(ctx.orgId, 'cases', newId), null, { ...base, title: str(need.data.title), needId, needType: str(need.data.type), assetTag: str(need.data.assetTag), nodeId: str(need.data.nodeId), nodeCode: str(need.data.nodeCode), nodeName: str(need.data.nodeName),
                priorityBand: str(need.data.priorityBand), criticalityClass: str(need.data.criticalityClass), status: 'draft', createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, history: history({}, ctx, 'prepared') } as Fields);
            await put(np, need, { ...need.data, status: 'in_appraisal', caseId: newId, updatedAt: now, history: history(need.data, ctx, `business case ${newId} started`) } as Fields);
            await record(ctx, 'case.create', `${newId} ${str(need.data.title)}`, `${rec.label} ${rec.capex}`);
            return { id: newId };
        }),
    ],
    'POST /api/org/ast/planning/cases/action': [
        orgRoute('org.ast.planning.cases.action', 'AST.planning.view', async (ctx) => {
            requireAst(ctx);
            const id = str(ctx.body.id), action = str(ctx.body.action);
            if (!ID.case.test(id)) throw new HttpError(400, 'Choose a business case.');
            const p = path(ctx.orgId, 'cases', id);
            const prior = await getDoc(p);
            if (!prior) throw new HttpError(404, 'Business case not found.');
            const d = prior.data, s = str(d.status), now = nowIso();
            const needP = path(ctx.orgId, 'needs', str(d.needId));
            const setNeed = async (status: string, note: string) => {
                const n = await getDoc(needP);
                if (n) await writeDoc(needP, { ...n.data, status, updatedAt: now, history: history(n.data, ctx, note) }, { updateTime: n.updateTime });
            };
            let note = '';
            if (action === 'submit') {
                if (!can(ctx, P.manage)) throw new HttpError(403, 'You need the Asset Planner right.');
                if (!['draft', 'returned'].includes(s)) throw new HttpError(409, 'Only a draft can be submitted.');
                if (str(d.createdBy) !== ctx.uid && !bypass(ctx, 'ast.case.owner')) throw new HttpError(403, 'Only the person who prepared it can submit it.');
                confirmed(ctx.body, 'Confirm the options, costs and recommendation are complete and correct.');
                // Check the chart of authority now, so the case cannot get stuck after the finance review.
                const authority = await getAuthority(ctx.orgId);
                const route = await approvalRoute(ctx.orgId, ctx.me, Number(d.amount) || 0, authority, ctx.testMode === true);
                if (route.problems.length && !bypass(ctx, 'ast.case.authority_route')) throw new HttpError(409, route.problems.join(' '));
                if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this value. Ask the chart of authority administrator to set the bands.');
                await put(p, prior, { ...d, status: 'finance_review', submittedBy: ctx.uid, submittedByName: nameOf(ctx), submittedAt: now, finance: null, approval: null, updatedAt: now, history: history(d, ctx, 'submitted for finance review') } as Fields);
            } else if (action === 'withdraw') {
                if (!['finance_review', 'pending_approval'].includes(s) || str(d.submittedBy) !== ctx.uid) throw new HttpError(409, 'Only the person who submitted can withdraw it.');
                await put(p, prior, { ...d, status: 'draft', approval: null, finance: null, updatedAt: now, history: history(d, ctx, 'withdrawn') } as Fields);
            } else if (action === 'finance_confirm' || action === 'finance_return') {
                if (!caseFinanceCheck(ctx, d)) throw new HttpError(403, 'You cannot give the finance review for this case (you need the Capital Finance Reviewer right and must not have prepared it).');
                if (action === 'finance_return') {
                    note = reasonOf(ctx.body, 10, 'Say what finance needs changed');
                    await put(p, prior, { ...d, status: 'returned', returnReason: note, finance: { by: ctx.uid, byName: nameOf(ctx), at: now, outcome: 'returned', note } as Plain, updatedAt: now, history: history(d, ctx, 'returned by finance', note) } as Fields);
                } else {
                    const budget = str(ctx.body.budgetFit);
                    if (!['in_budget', 'needs_budget'].includes(budget)) throw new HttpError(400, 'Say whether the money is in the capital budget.');
                    note = reasonOf(ctx.body, 10, 'Record the finance review (budget line, funding, accounting treatment)');
                    confirmed(ctx.body, 'Confirm the costs, accounting treatment (capital or expense) and funding have been checked.');
                    const authority = await getAuthority(ctx.orgId);
                    const users = await orgUsers(ctx.orgId);
                    const preparer = users.find((u) => u.id === str(d.createdBy)) ?? null;
                    const route = await approvalRoute(ctx.orgId, preparer, Number(d.amount) || 0, authority, ctx.testMode === true);
                    if (route.problems.length && !bypass(ctx, 'ast.case.authority_route')) throw new HttpError(409, route.problems.join(' '));
                    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this value.');
                    await put(p, prior, { ...d, status: 'pending_approval', finance: { by: ctx.uid, byName: nameOf(ctx), at: now, outcome: budget, note } as Plain,
                        approval: { amount: Number(d.amount) || 0, steps: route.steps, authorityVersion: route.authorityVersion, startedAt: now } as unknown as Plain, updatedAt: now,
                        history: history(d, ctx, 'finance review confirmed', `${budget === 'in_budget' ? 'In capital budget' : 'Needs budget'}: ${note}. Route ${route.steps.map((x) => x.level + ' ' + x.positionTitle).join(' then ')}`) } as Fields);
                }
            } else if (action === 'approve') {
                const chk = caseApproverCheck(ctx, d);
                if (!chk.ok) throw new HttpError(403, chk.why || 'You cannot approve this business case now.');
                if (chk.testMode) bypass(ctx, 'ast.case.approver_authority');
                confirmed(ctx.body, 'Confirm you have reviewed the options, whole-life costs, risk and the finance review.');
                note = str(ctx.body.note).slice(0, 300);
                const cur = currentStep(d)!;
                const list = steps(d).map((x) => (x.level === cur.level ? { ...x, status: 'approved' as const, by: ctx.uid, byName: nameOf(ctx), at: now, note } : x));
                const done = list.every((x) => x.status === 'approved');
                await put(p, prior, { ...d, approval: { ...o(d.approval), steps: list } as unknown as Plain, ...(done ? { status: 'approved', approvedAt: now } : {}), updatedAt: now, history: history(d, ctx, `approved ${cur.level} (${cur.positionTitle})`, note) } as Fields);
                if (done) await setNeed('approved', `business case ${id} approved: in the capital plan for ${Number(d.plannedYear)}`);
            } else if (action === 'return' || action === 'reject') {
                const chk = caseApproverCheck(ctx, d);
                if (!chk.ok) throw new HttpError(403, chk.why || 'You cannot decide this business case now.');
                if (chk.testMode) bypass(ctx, 'ast.case.approver_authority');
                note = reasonOf(ctx.body, 10, action === 'return' ? 'Say what must change' : 'Give the reason for rejecting');
                await put(p, prior, { ...d, status: action === 'return' ? 'returned' : 'rejected', returnReason: note, updatedAt: now, history: history(d, ctx, action === 'return' ? 'returned' : 'rejected', note) } as Fields);
                if (action === 'reject') await setNeed('accepted', `business case ${id} rejected; the need can be appraised again`);
            } else if (action === 'cancel') {
                if (!caseView(ctx, d).cancel) throw new HttpError(403, 'Only the preparer can cancel a draft or returned case.');
                note = reasonOf(ctx.body, 10, 'Give the reason for cancelling');
                await put(p, prior, { ...d, status: 'cancelled', updatedAt: now, history: history(d, ctx, 'cancelled', note) } as Fields);
                await setNeed('accepted', `business case ${id} cancelled`);
            } else throw new HttpError(400, 'Unknown action.');
            await record(ctx, `case.${action}`, `${id} ${str(d.title)}`, note);
            return { ok: true };
        }),
    ],
};

/** The recommended care strategy for a class, for screens that show it without an approved plan. */
export const recommendedStrategy = strategyFor;
