import { isTest, testMark } from './testRecords';
import { GROUPS, readCase, techText } from '../src/shared/projectIdeas';
import { asMethod, cleanAgile, phaseAfter, phasesFor, readAgile, suggestMethod } from '../src/shared/projectMethod';
import { milestoneProgress, mustFor, nextCheck, partOf, readPlan, starterPlan, tasksOf, type Plan } from '../src/shared/projectPlan';
import { CHECKS, type CheckKey } from '../src/shared/projectItems';
// ---------------------------------------------------------------------------
// Project Management (PRJ) routes.
//
// organizations/{org}/prj_projects/{PRJ_YYYY_NNNNNN}                 the project: charter, team, WBS, schedule, baselines, budget, phase
// organizations/{org}/prj_projects/{id}/versions/{NNNNNN}           every committed version of the project (full snapshot)
// organizations/{org}/prj_entries/{projectId}__{CODE-NNNN}          register entries (contracts, variations, claims, payment
//                                                                   certificates, HSE, quality, legal, RAID, reports, tenders,
//                                                                   scorecards…), each with its own history
// organizations/{org}/prj_settings/main                             scorecard weights
//
// Projects come from an approved Asset Acquisition (managed-project route) or are chartered here (budget through finance
// review and the chart of authority). Eight phases with gate reviews decided by someone other than the project manager;
// every money decision (contract award, variation, claim, payment certificate, retention, change request) goes through
// the chart of authority; independent checks on safety, quality and legal closures. Test-mode relaxations for the
// organization super admin are recorded and flagged (blue border).
// ---------------------------------------------------------------------------
import { HttpError, commitChecked, fieldEq, getDoc, isObj, listDocs, nowIso, runQuery, str, writeDoc, type Doc, type Fields, type Plain } from './core';
import { audit } from './audit';
import { lensOf } from './currencyView';
import { orgRoute, type OrgContext } from './guards';
import { allowedAt } from './scopeGuard';
import { allowedNodeIds, nextOrgCounter } from './positions';
import { bypass } from './testModeCore';
import { can } from './procurementSetup';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, myPositions, type Step } from './purchaseOrders';
import { orgUsers } from './org';
import { DEFAULT_MODULE_METADATA } from './moduleDefaults';
import { baselineVariance, cpm, earnedValue, makeBaseline, resourceLoad, type Baseline } from './astProjectsModel';
import {
    AST_STAGE_OF_PHASE, DEFAULT_CONTRACTOR_WEIGHTS, DEFAULT_WEIGHTS, PERM, PRICES_OPEN, PRJ_ID, PRJ_LIST_KEYS, PRJ_PHASES, RATING, SPEC_BY_TYPE, phaseIndex, prjNumber,
    type ActionSpec, type PrjPerm, type RegisterSpec,
} from './prjSpec';
import {
    budgetView, cleanEntry, cleanField, cleanTasks, cleanTender, cleanWbs, commitmentCheck, complianceStats, computed, contractView, gateChecks, hseStats, ipcCalc, phaseDeliverableCodes,
    qualityStats, retentionAmount, scoreProject, tenderEvaluation, type Bid, type Entry, type Lookups, type PrjLists,
} from './prjModel';
import { closureStats, costView, progressSnapshot, projectKpis } from './prjKpi';
import { needClear } from './supplierScreening';
import { needConduct } from './supplierConduct';
import { bankVerified } from './vendors';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const today = () => nowIso().slice(0, 10);
const root = (org: string) => `organizations/${org}`;
const projPath = (org: string, id: string) => `${root(org)}/prj_projects/${id}`;
const entPath = (org: string, pid: string, code: string) => `${root(org)}/prj_entries/${pid}__${code}`;
const nameOf = (ctx: OrgContext) => `${str(ctx.me.data.firstName)} ${str(ctx.me.data.lastName)}`.trim() || ctx.actor.email;
const record = (ctx: OrgContext, action: string, target: string, details = '', override = false) =>
    audit([{ category: 'data', action: `org.prj.${action}`, actor: ctx.actor, meta: ctx.meta, target: { label: target }, details: `${override ? '[test-mode override] ' : ''}${details}`.slice(0, 500), orgId: ctx.orgId }]);
const bad = (e: unknown): never => { if (e instanceof HttpError) throw e; throw new HttpError(400, e instanceof Error ? e.message : 'Invalid data.'); };
function reasonOf(body: Obj, what: string) {
    const r = str(body.reason ?? body.note).trim();
    if (r.length < 10 || r.length > 1000) throw new HttpError(400, `${what} (10 to 1,000 characters).`);
    return r;
}
const confirmed = (body: Obj, what: string) => { if (body.confirmed !== true) throw new HttpError(400, what); };
export function requirePrj(ctx: OrgContext) {
    if (o(ctx.org.data.modules).PRJ !== true) throw new HttpError(403, 'Project Management (PRJ) is not enabled for your organization. Adopt and enable it under Modules.');
}
const LIVE = ['active', 'on_hold', 'gate_review'];
const r2v = (x: number) => Math.round(x * 100) / 100;

// ----- Lists and settings -----

export async function prjLists(): Promise<PrjLists & { loaded: boolean }> {
    const docs = await Promise.all(PRJ_LIST_KEYS.map((k) => getDoc(`module_workspaces/PRJ/metadata/${k}`)));
    let loaded = true;
    const out = {} as PrjLists;
    PRJ_LIST_KEYS.forEach((k, i) => {
        const db = objs(docs[i]?.data.items);
        if (!db.length) loaded = false;
        const items = db.length ? db : ((DEFAULT_MODULE_METADATA.PRJ ?? []).find((l) => l.key === k)?.items ?? []) as unknown as Obj[];
        out[k] = items.filter((x) => x.active !== false).map((x) => ({ code: str(x.code), label: str(x.label), category: str(x.category), description: str(x.description), color: str(x.color), selectable: x.selectable !== false }));
    });
    return { ...out, loaded };
}
async function settingsOf(orgId: string) {
    const d = (await getDoc(`${root(orgId)}/prj_settings/main`))?.data ?? {};
    const w = o(d.weights), cw = o(d.contractorWeights);
    return { weights: Object.keys(w).length ? (w as Record<string, number>) : DEFAULT_WEIGHTS, contractorWeights: Object.keys(cw).length ? (cw as Record<string, number>) : DEFAULT_CONTRACTOR_WEIGHTS, version: n(d.version), updatedByName: str(d.updatedByName), updatedAt: str(d.updatedAt) };
}

// ----- Versioned project commit -----

/** Every change of a project makes a version. `also` is written with it or not at all. */
export async function commit(ctx: OrgContext, path: string, prior: Doc | null, next: Obj, action: string, note = '', override = false, also: Parameters<typeof commitChecked>[0] = []) {
    const version = (Number(prior?.data.version) || 0) + 1;
    const at = nowIso();
    const entry = { at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 400), version, override };
    const data = { ...next, version, updatedAt: at, history: [...objs(prior?.data.history), entry].slice(-400) } as Fields;
    const first = prior ? { updateTime: prior.updateTime } : { exists: false }, ok = also.length ? await commitChecked([{ path, data, precondition: first }, ...also]) : await writeDoc(path, data, first);
    if (!ok) throw new HttpError(409, 'Someone else changed this project. Reload and try again.');
    const snapshot: Obj = {};
    for (const [k, v] of Object.entries(data)) if (k !== 'history') snapshot[k] = v;
    await writeDoc(`${path}/versions/${String(version).padStart(6, '0')}`, { version, at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 400), override, phase: str(next.phase), status: str(next.status), snapshot: snapshot as Plain } as Fields, { exists: false });
    return version;
}

// ----- Loading -----

const toEntry = (d: Doc): Entry & { updateTime: string } => ({ id: d.id, projectId: str(d.data.projectId), type: str(d.data.type), code: str(d.data.code), status: str(d.data.status), data: o(d.data.data),
    createdBy: str(d.data.createdBy), createdByName: str(d.data.createdByName), createdAt: str(d.data.createdAt), updatedBy: str(d.data.updatedBy), updatedAt: str(d.data.updatedAt),
    approval: isObj(d.data.approval) ? d.data.approval : null, history: objs(d.data.history), updateTime: d.updateTime });
export async function entriesOf(orgId: string, pid: string) {
    return (await runQuery({ from: [{ collectionId: 'prj_entries' }], where: fieldEq('projectId', pid) }, root(orgId))).map(toEntry);
}
export async function loadProject(ctx: OrgContext, id: string) {
    if (!PRJ_ID.test(id)) throw new HttpError(400, 'Choose a project.');
    const path = projPath(ctx.orgId, id);
    const doc = await getDoc(path);
    if (!doc) throw new HttpError(404, 'Project not found.');
    return { path, doc };
}
async function viewScope(ctx: OrgContext): Promise<Set<string> | 'all'> {
    return ctx.role === 'org_super_admin' ? 'all' : allowedNodeIds(ctx.orgId, ctx.me, true);
}
export async function canSee(ctx: OrgContext, d: Obj) {
    const scope = await viewScope(ctx);
    if (scope === 'all' || scope.has(str(d.nodeId)) || str(d.createdBy) === ctx.uid || str(o(d.manager).uid) === ctx.uid || objs(d.team).some((t) => str(t.uid) === ctx.uid)) return true;
    return [PERM.approve, PERM.finance, PERM.score].some((x) => can(ctx, x)) && str(d.status) !== 'draft';
}
async function vendorsMap(orgId: string) {
    return new Map((await listDocs(`${root(orgId)}/vendors`)).filter((v) => str(v.data.status) === 'approved').map((v) => [v.id, str(v.data.legalName) || str(v.data.tradingName) || v.id]));
}

// ----- Rights -----

type Rights = Record<PrjPerm, boolean> & { isManager: boolean; onTeam: boolean; sponsor: boolean };
export async function rights(ctx: OrgContext, p: Obj): Promise<Rights> {
    const node = str(p.nodeId);
    const keys = Object.keys(PERM) as PrjPerm[];
    const vals = await Promise.all(keys.map(async (k) => (['view', 'setup', 'performance'].includes(k) ? can(ctx, PERM[k]) : can(ctx, PERM[k]) && (await allowedAt(ctx, [PERM[k]], node, 'write')))));
    const r = Object.fromEntries(keys.map((k, i) => [k, vals[i]])) as Record<PrjPerm, boolean>;
    const isManager = str(o(p.manager).uid) === ctx.uid;
    return { ...r, isManager, onTeam: isManager || objs(p.team).some((t) => str(t.uid) === ctx.uid), sponsor: str(o(p.sponsor).uid) === ctx.uid };
}
/** Whether a person holds a register permission on this project. `manage` also needs a place on the project team. */
const holds = (rt: Rights, perm: PrjPerm) => (perm === 'manage' ? rt.manage && rt.onTeam : rt[perm]);

const pendingStep = (a: Obj | null | undefined) => objs(o(a).steps).find((s) => str(s.status) === 'pending');
/** Approving one level of an entry waiting at the chart of authority. */
export function entryApproverCheck(ctx: OrgContext, e: { status: string; createdBy: string; updatedBy: string; approval?: Obj | null }, approveHere: boolean): { ok: boolean; why: string; override: boolean } {
    // A small change is decided by the sponsor of this very project, whatever other rights the sponsor holds.
    if (e.status !== 'pending_approval' || (!approveHere && str(pendingStep(e.approval)?.uid) !== ctx.uid)) return { ok: false, why: '', override: false };
    const step = pendingStep(e.approval);
    if (!step) return { ok: false, why: '', override: false };
    let why = '';
    if (str(step.uid)) { if (str(step.uid) !== ctx.uid) why = `The sponsor, ${str(step.positionTitle)}, decides on this change.`; else if ([e.createdBy, e.updatedBy, str(o(e.approval).requestedBy)].includes(ctx.uid)) why = 'You prepared this, so someone else must approve it.'; }
    else if (!myPositions(ctx.me).includes(str(step.positionCode))) why = `Level ${str(step.level)} is approved by ${str(step.positionTitle)}.`;
    else if ([e.createdBy, e.updatedBy, str(o(e.approval).requestedBy)].includes(ctx.uid)) why = 'You prepared or submitted this, so someone else must approve it.';
    else if (objs(o(e.approval).steps).some((s) => str(s.status) === 'approved' && str(s.by) === ctx.uid)) why = 'You approved an earlier level, so a different person must approve this one.';
    if (!why) return { ok: true, why: '', override: false };
    return ctx.testMode === true ? { ok: true, why: '', override: true } : { ok: false, why, override: false };
}
/** Deciding a phase gate or the charter budget: never the project manager, the requester or an earlier approver. */
export function projectGateCheck(ctx: OrgContext, d: Obj, approveHere: boolean): { ok: boolean; why: string; override: boolean } {
    const s = str(d.status);
    if (!['gate_review', 'charter_approval'].includes(s) || !approveHere) return { ok: false, why: '', override: false };
    let why = '';
    if ([str(o(d.gate).requestedBy), str(o(d.manager).uid)].includes(ctx.uid) || (s === 'charter_approval' && str(d.createdBy) === ctx.uid)) why = 'You manage this project or requested the decision, so someone else must decide.';
    else if (s === 'charter_approval') {
        const step = pendingStep(o(d.charterApproval));
        if (!step) return { ok: false, why: '', override: false };
        if (!myPositions(ctx.me).includes(str(step.positionCode))) why = `Level ${str(step.level)} is approved by ${str(step.positionTitle)}.`;
        else if (str(o(o(d.charterApproval).finance).by) === ctx.uid) why = 'You gave the finance review, so someone else must approve.';
        else if (objs(o(d.charterApproval).steps).some((x) => str(x.status) === 'approved' && str(x.by) === ctx.uid)) why = 'You approved an earlier level, so a different person must approve this one.';
    }
    if (!why) return { ok: true, why: '', override: false };
    return ctx.testMode === true ? { ok: true, why: '', override: true } : { ok: false, why, override: false };
}
export function projectFinanceCheck(ctx: OrgContext, d: Obj): { ok: boolean; override: boolean } {
    if (str(d.status) !== 'charter_finance' || !can(ctx, PERM.finance)) return { ok: false, override: false };
    if (![str(d.createdBy), str(o(d.manager).uid)].includes(ctx.uid)) return { ok: true, override: false };
    return ctx.testMode === true ? { ok: true, override: true } : { ok: false, override: false };
}
export function projectRestoreCheck(ctx: OrgContext, d: Obj, approveHere: boolean): { ok: boolean; override: boolean } {
    if (str(d.status) !== 'restore_pending' || !approveHere) return { ok: false, override: false };
    if (str(o(d.restore).requestedBy) !== ctx.uid && str(o(d.manager).uid) !== ctx.uid) return { ok: true, override: false };
    return ctx.testMode === true ? { ok: true, override: true } : { ok: false, override: false };
}
/** Confirming a scorecard: independent of the person who proposed it and of the project manager. */
export function scoreCheck(ctx: OrgContext, e: { status: string; createdBy: string }, p: Obj, scoreHere: boolean): { ok: boolean; override: boolean } {
    if (e.status !== 'proposed' || !scoreHere) return { ok: false, override: false };
    if (![e.createdBy, str(o(p.manager).uid)].includes(ctx.uid)) return { ok: true, override: false };
    return ctx.testMode === true ? { ok: true, override: true } : { ok: false, override: false };
}

interface ActionFlag { key: string; label: string; override: boolean; why?: string }
/** The actions this person may take on an entry now. */
export function entryActions(ctx: OrgContext, p: Obj, e: Entry, rt: Rights): { edit: boolean; editOverride: boolean; actions: ActionFlag[] } {
    const spec = SPEC_BY_TYPE[e.type];
    const out: ActionFlag[] = [];
    const live = LIVE.includes(str(p.status));
    if (!live) return { edit: false, editOverride: false, actions: [] };
    const test = ctx.testMode === true;
    const touched = [e.createdBy, e.updatedBy].includes(ctx.uid);
    if (e.status === 'pending_approval') {
        const chk = entryApproverCheck(ctx, e, rt.approve);
        if (chk.ok) out.push({ key: 'approve_step', label: `Approve level ${str(pendingStep(e.approval)?.level)}`, override: chk.override }, { key: 'return_approval', label: 'Return', override: chk.override }, { key: 'reject_approval', label: 'Reject', override: chk.override });
        else if (chk.why && rt.approve) out.push({ key: '', label: '', override: false, why: chk.why });
    }
    if (!spec) return { edit: false, editOverride: false, actions: out };
    for (const a of spec.actions) {
        if (!a.from.includes(e.status)) continue;
        let ok = holds(rt, a.perm), ov = false;
        // An action is marked done by its owner (or the project manager); someone else verifies it.
        if (e.type === 'action' && a.key === 'complete' && str(e.data.owner) !== ctx.uid && !rt.isManager) { ok = false; if (test && rt.view) { ok = true; ov = true; } }
        if (ok && a.independent && touched) { ok = false; if (test) { ok = true; ov = true; } }
        if (!ok && test && rt[a.perm]) { ok = true; ov = true; }
        if (ok) out.push({ key: a.key, label: a.label, override: ov });
    }
    let edit = spec.editIn.includes(e.status) && holds(rt, spec.edit), editOverride = false;
    if (!edit && spec.editIn.includes(e.status) && test && rt[spec.edit]) { edit = true; editOverride = true; }
    return { edit, editOverride, actions: out };
}

async function lookups(ctx: OrgContext, p: Obj, all: Entry[], lists: PrjLists): Promise<Lookups> {
    return { lists, wbs: new Set(objs(p.wbs).map((w) => str(w.code))), contracts: new Map(all.filter((e) => e.type === 'contract' && e.status !== 'rejected').map((e) => [e.code, e])), entries: new Map(all.map((e) => [e.code, e])), vendors: await vendorsMap(ctx.orgId), members: new Set([str(o(p.sponsor).uid), str(o(p.manager).uid), ...objs(p.team).map((t) => str(t.uid)), ...all.map((e) => str(e.data.owner))].filter(Boolean)),
        users: new Map((await orgUsers(ctx.orgId)).filter((u) => str(u.data.status) !== 'disabled').map((u) => [u.id, `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email)])) };
}
async function newCode(orgId: string, pid: string, prefix: string) {
    return `${prefix}-${String(await nextOrgCounter(orgId, `prj_${pid}_${prefix}`)).padStart(4, '0')}`;
}
async function writeEntry(ctx: OrgContext, pid: string, e: Entry, prior: (Entry & { updateTime: string }) | null, action: string, note = '', override = false) {
    const at = nowIso();
    const history = [...(prior?.history ?? []), { at, by: ctx.uid, byName: nameOf(ctx), action, note: note.slice(0, 400), status: e.status, override }].slice(-200);
    const data = { projectId: pid, type: e.type, code: e.code, status: e.status, data: e.data as Plain, approval: (e.approval ?? null) as Plain, createdBy: e.createdBy, createdByName: e.createdByName, createdAt: e.createdAt,
        updatedBy: ctx.uid, updatedByName: nameOf(ctx), updatedAt: at, history: history as unknown as Plain } as Fields;
    const ok = prior ? await writeDoc(entPath(ctx.orgId, pid, e.code), data, { updateTime: prior.updateTime }) : await writeDoc(entPath(ctx.orgId, pid, e.code), data, { exists: false });
    if (!ok) throw new HttpError(409, 'Someone else changed this entry. Reload and try again.');
    await record(ctx, `entry.${action}`, `${pid} ${e.code}`, note, override);
}
/** An action of the register that somebody of a contractor carries out. Its owner in the organization follows it, and someone else checks it. */
export async function newAction(ctx: OrgContext, doc: Doc, raw: unknown, about: { worker: string; workerName: string; company: string }): Promise<string> {
    if (!LIVE.includes(str(doc.data.status))) throw new HttpError(409, 'Entries are recorded while the project is live.'); const spec = SPEC_BY_TYPE.action!, [lists, all] = await Promise.all([prjLists(), entriesOf(ctx.orgId, doc.id)]); let data: Obj; try { data = cleanEntry(spec, raw, await lookups(ctx, doc.data, all, lists)); } catch (e) { return bad(e); }
    if (str(data.due) < nowIso().slice(0, 10)) throw new HttpError(400, 'Due: choose today or later.'); const now = nowIso(), code = await newCode(ctx.orgId, doc.id, spec.prefix), who = `For ${about.workerName}, ${about.company}`;
    await writeEntry(ctx, doc.id, { id: '', projectId: doc.id, type: 'action', code, status: spec.initial, data: { ...data, ...about, description: [`${who}.`, str(data.description)].filter(Boolean).join(' ') }, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedAt: now, approval: null }, null, 'created', `Action. ${who}`); return code;
}
const amountOf = (spec: RegisterSpec | null, e: Entry, all: Entry[], lists: PrjLists, weights: Record<string, number>) => {
    const key = spec?.amount ?? 'amount';
    const c = computed(e, all, lists, weights);
    return Math.abs(n(c[key] ?? e.data[key] ?? o(e.data.calc)[key]));
};

// ----- Daily progress snapshots (trend and S-curve) -----

export function withSnapshot(p: Obj, all: Entry[]) {
    const snap = progressSnapshot(p, all, today());
    return [...objs(p.progressLog).filter((x) => str(x.date) !== snap.date), snap].slice(-400) as unknown as Plain;
}
async function logProgress(ctx: OrgContext, pid: string, all: Entry[]) {
    const path = projPath(ctx.orgId, pid);
    const doc = await getDoc(path);
    if (!doc) return;
    await writeDoc(path, { ...doc.data, progressLog: withSnapshot(doc.data, all) } as Fields, { updateTime: doc.updateTime }).catch(() => false);
}

// ----- Project from an approved acquisition -----

export async function createProjectFromAcquisition(ctx: OrgContext, astId: string, d: Obj): Promise<string> {
    if (o(ctx.org.data.modules).PRJ !== true) throw new HttpError(409, 'Enable Project Management (PRJ) before approving a managed project.');
    const year = Number(today().slice(0, 4));
    const id = prjNumber(year, await nextOrgCounter(ctx.orgId, `prjProject${year}`));
    const est = o(d.costEstimate), bc = o(d.businessCase), as = o(d.assessment);
    const approved = n(o(d.budget).approved);
    const contingency = Math.min(approved, Math.round(approved * n(est.contingencyPct) / (100 + n(est.contingencyPct)) * 100) / 100);
    const rec = objs(est.options).find((x) => str(x.code) === str(est.recommended));
    await commit(ctx, projPath(ctx.orgId, id), null, {
        name: str(d.name), description: str(d.description), nodeId: str(d.nodeId), nodeCode: str(d.nodeCode), nodeName: str(d.nodeName), nodePath: str(d.nodePath), currency: str(d.currency),
        source: { kind: 'ast', id: astId }, phase: 'initiation', status: 'active', phaseDates: { initiation: { start: today() } },
        budget: { base: approved, contingency, line: str(o(d.budget).line) },
        charter: { objectives: str(o(bc.sections)['PBC-001']), scope: `${rec ? `Recommended option: ${str(rec.label)}. ` : ''}${str(o(as.sections)['PRS-001'])}`.slice(0, 4000), outOfScope: '',
            deliverables: '', successCriteria: objs(d.benefits).map((b) => `${str(b.code)} ${str(b.description)}`).join('\n').slice(0, 2000), constraints: str(as.conditions), assumptions: '', governance: str(o(bc.sections)['PBC-005']).slice(0, 2000),
            start: str(bc.targetStart), finish: '' },
        sponsor: null, manager: null, team: [], wbs: [], schedule: { tasks: [] }, baselines: [], checklist: {}, gates: [],
        createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: nowIso(),
    }, `created from acquisition ${astId} after investment approval`);
    await record(ctx, 'project.create', `${id} ${str(d.name)}`, `from ${astId}; budget ${approved}`);
    return id;
}
// ----- Project from an approved idea -----

export async function newProjectId(orgId: string): Promise<string> { const year = Number(today().slice(0, 4)); return prjNumber(year, await nextOrgCounter(orgId, `prjProject${year}`)); }
const DISCIPLINE: Record<string, string> = { DE: 'PDS-012', SL: 'PDS-011', SI1: 'PDS-001', SI2: 'PDS-007', SI3: 'PDS-003', SI4: 'PDS-006', SI5: 'PDS-008', SI6: 'PDS-010', SI: 'PDS-001', SH: 'PDS-013' };
/** The approved business case becomes the charter, the budget, the team and the work breakdown structure. Running it twice changes nothing. */
export async function createProjectFromIdea(ctx: OrgContext, id: string, ideaId: string): Promise<void> {
    const path = projPath(ctx.orgId, id), idea = await getDoc(`${root(ctx.orgId)}/prj_ideas/${ideaId}`);
    if (!idea || str(idea.data.status) !== 'approved' || str(idea.data.projectId) !== id) throw new HttpError(409, 'This idea is not approved.');
    if (await getDoc(path)) return;
    const { ideaRules } = await import('./prjIdeas'), { financeRules } = await import('./prjFinance'), [{ rules }, lists, users, { rules: fin }] = await Promise.all([ideaRules(ctx.orgId), prjLists(), orgUsers(ctx.orgId), financeRules(ctx.orgId)]);
    const d = idea.data, c = readCase(d.case, rules.scope, fin), b = o(d.budget), study = n(b.study), who = (uid: string) => { const u = users.find((x) => x.id === uid); return u ? { uid, name: [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.email) } : null; };
    // The approved case opens the first plan: its rough phases, its scope lines under their cost milestones, the usual steps.
    const master = await (await import('./projectLists')).listsFor(ctx.orgId), method = c.method || suggestMethod(d.kind, str(d.size)), pick = c.options[c.chosen], person = (uid: string) => who(uid)?.name ?? '';
    const scopeLines = c.proposals.filter((x) => x.option === c.pick).flatMap((x) => x.lines.filter((l) => !l.repeat && c.costs.some((y) => y.code === l.part)).map((l) => ({ code: l.code, label: l.label, part: l.part, amount: l.amount, note: l.note || x.name }))), lines = scopeLines.length ? scopeLines : c.costs.map((x) => ({ code: x.code, label: rules.scope.find((y) => y.code === x.code)?.label ?? x.code, part: x.code, amount: x.amount, note: x.note }));
    if (study > 0) lines.push({ code: 'STUDY', label: 'Studies before approval', part: 'DE1', amount: study, note: 'Bought before the project was approved' });
    if (n(b.removal) > 0) lines.push({ code: 'REMOVAL', label: 'Removal of the old asset', part: 'SI7', amount: n(b.removal), note: '' });
    const plan = starterPlan({ lists: master.lists, lines, rough: c.phases, start: c.start || today(), finish: c.finish || c.start || today(), name: str(d.title), checks: phasesFor(asMethod(method)), must: mustFor(master.must, str(d.kind), str(d.size)) }), disc = lists.prjDisciplines.find((x) => x.selectable)?.code ?? '';
    for (const f of plan.phases) { const w = who(c.managerUid); if (w) f.owner = { uid: w.uid, name: w.name, status: 'none', askedAt: '', at: '', note: '', manager: { uids: [], title: '', status: 'none', byName: '', at: '' } }; }
    const wbs: Obj[] = plan.costs.filter((x) => x.total > 0).map((x) => ({ code: x.wbs, name: x.name, discipline: disc, parent: '', budget: x.total, owner: '', milestone: x.id })), tasks = tasksOf(plan);
    let first: Baseline[] = [];
    if (tasks.length) try { first = [{ ...makeBaseline('Approved business case', tasks as unknown as Parameters<typeof makeBaseline>[1], r2v(n(b.total) - n(b.contingency)), [], { name: nameOf(ctx), at: nowIso() }), reason: 'Approved with the business case' } as Baseline]; } catch { first = []; }
    await writeDoc(`${root(ctx.orgId)}/prj_plans/${id}`, { projectId: id, projectName: str(d.title), nodeId: str(d.nodeId), currency: str(d.currency), ...testMark(ctx, false, d), status: 'draft', phase: '', plan: plan as unknown as Plain, baseRev: 0, by: c.managerUid, byName: person(c.managerUid), steps: [], createdAt: nowIso(), updatedAt: nowIso(), history: [{ at: nowIso(), by: ctx.uid, byName: nameOf(ctx), action: 'opened from the business case', note: ideaId }] } as unknown as Fields, { exists: false });
    const core = o(d.core), named = (l: Array<{ code: string; label: string }>, codes: string[]) => codes.map((x) => l.find((y) => y.code === x)?.label ?? x).join('\n'), after = rules.team.lists.after.find((x) => x.code === c.after)?.label ?? '';
    await commit(ctx, path, null, {
        name: str(d.title), description: str(d.proposal), nodeId: str(d.nodeId), nodeCode: str(d.nodeCode), nodeName: str(d.nodeName), nodePath: `${str(d.nodeCode)} ${str(d.nodeName)}`.trim(), currency: str(d.currency), size: str(d.size), assets: d.assets === true, risks: (Array.isArray(d.risks) ? d.risks : []) as Plain, kind: str(d.kind), method, agile: { items: [], sprints: [] }, planNeeded: true, studyCost: study,
        ...testMark(ctx, false, d), source: { kind: 'idea', id: ideaId }, phase: 'initiation', status: 'active', phaseDates: { initiation: { start: today() } },
        budget: { base: n(b.total), contingency: n(b.contingency), line: str(o(o(d.approval).finance).line) }, studyIdea: study > 0 ? ideaId : '', funding: (d.funding ?? null) as Plain,
        charter: { objectives: c.need, scope: `${pick ? `Chosen option: ${pick.name}. ` : ''}${c.solution}`.slice(0, 4000), outOfScope: c.outOfScope, deliverables: c.costs.map((x) => rules.scope.find((y) => y.code === x.code)?.label ?? x.code).join('\n').slice(0, 3000),
            successCriteria: c.benefits.map((x) => `${x.code} ${x.description}${x.target !== null ? `: ${x.target} ${x.unit}` : ''}`).join('\n').slice(0, 2000), constraints: [named(rules.team.lists.limits, c.limits), c.technical.feasible === 'conditions' ? techText(rules.team.lists, c.technical, 'conditions') : ''].filter(Boolean).join('\n').slice(0, 2000), assumptions: named(rules.team.lists.assumptions, c.assumptions).slice(0, 2000), governance: `Sponsor and project manager as approved with the business case. Afterwards: ${after}. ${c.afterwards}`.slice(0, 2000), start: c.start, finish: c.finish },
        sponsorLimit: { costPct: n(core.sponsorCostPct), days: n(core.sponsorDays) }, replaces: (c.replacement?.assets ?? []).map((a) => a.tag), fundingSources: c.plan.sources.filter((s) => s.pct > 0 && !['cash', 'sale'].includes(s.code)).map((s) => s.code),
        sponsor: who(c.sponsorUid), manager: who(c.managerUid), team: Array.from(new Map(objs(d.team).filter((m) => str(m.status) === 'accepted').map((m) => [str(m.uid), { uid: str(m.uid), name: str(m.name), role: rules.team.roles.find((r) => r.code === str(m.role))?.label ?? 'Team member' }])).values()), wbs, schedule: { tasks }, baselines: first, checklist: {}, gates: [], createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: nowIso(),
    }, `opened from ${ideaId} after budget approval`);
    await record(ctx, 'project.create', `${id} ${str(d.title)}`, `from ${ideaId}; budget ${n(b.total)}`);
    // The risks of the case open the risk register of the project.
    const find = (l: Array<{ code: string; label: string; selectable: boolean }>, re: RegExp) => (l.find((x) => x.selectable && re.test(x.label)) ?? l.find((x) => x.selectable))?.code ?? '', now = nowIso();
    for (const x of c.risks) {
        const label = rules.team.lists.risks.find((y) => y.code === x.type)?.label ?? x.detail, how = x.response === 'AVOID' ? /avoid/i : x.response === 'SHARE' ? /transfer|share/i : x.response === 'ACCEPT' ? /accept/i : /reduce|mitigat/i, area = { LATE: /schedule/i, PRICE: /cost/i, SAFE: /safety/i, PERM: /legal/i, SUPP: /supply/i, CYBER: /security/i, MONEY: /cost/i, ENV: /environment/i }[x.type] ?? /technical/i;
        await writeEntry(ctx, id, { id: '', projectId: id, type: 'raid', code: await newCode(ctx.orgId, id, 'RSK'), status: 'open', data: { raidType: find(lists.prjRaidTypes, /^risk$/i), category: find(lists.prjRiskCategories, area), title: label.slice(0, 120).padEnd(5, '.'), description: (x.detail || label).padEnd(10, '.'), probability: x.chance, impact: x.effect, response: find(lists.prjRiskResponses, how), action: x.action || 'Watch it', owner: person(x.owner) || person(c.managerUid) || 'Project manager', due: '', score: x.chance * x.effect }, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedAt: now, approval: null }, null, 'from the business case', ideaId);
    }
}
/** The benefits promised when the project was approved, and what was confirmed since. */
async function benefitsOf(ctx: OrgContext, p: Obj): Promise<{ list: Obj[]; scores: Record<string, number> } | null> {
    const src = o(p.source);
    if (str(src.kind) === 'ast') { const d = await getDoc(`${root(ctx.orgId)}/ast_projects/${str(src.id)}`); const sc = o(o(d?.data.screening).scores); return d ? { list: objs(d.data.benefits), scores: { value: (n(sc['PSC-001']) + n(sc['PSC-003'])) / 2, urgency: n(sc['PSC-002']) } } : null; }
    if (str(src.kind) !== 'idea') return null;
    const d = await getDoc(`${root(ctx.orgId)}/prj_ideas/${str(src.id)}`), got = o(d?.data.benefitResults), marks = objs(d?.data.scores).map((x) => o(x.marks)), mean = (k: string) => (marks.length ? marks.reduce((s, m) => s + n(m[k]), 0) / marks.length : 0);
    return d ? { list: objs(o(d.data.case).benefits).map((x) => { const r = o(got[str(x.code)]); return { ...x, actual: r.actual ?? null, evidence: str(r.note), status: !str(r.by) ? 'PBS-001' : r.reached === true ? 'PBS-002' : 'PBS-003' }; }), scores: { value: mean('VALUE'), urgency: mean('NEED') } } : null;
}
async function mirror(ctx: OrgContext, p: Obj, patch: { stage?: string; status?: string; prjPhase?: string; prjStatus?: string; note: string }) {
    if (str(o(p.source).kind) !== 'ast') return;
    const { mirrorFromProject } = await import('./astProjects');
    await mirrorFromProject(ctx, str(o(p.source).id), patch).catch(() => undefined);
}

// ----- Buying for a project from a purchase requirement -----

export interface ProjectBuy { id: string; name: string; phase: string; manager: string; sponsor: string; location: string; nodeId: string; currency: string; start: string; finish: string; source: string; wbs: Array<{ code: string; name: string; budget: number }>; working: number; available: number }
/** An approved project is active: its charter and budget were decided. Its team, its sponsor and the commercial manager buy for it. */
const mayBuyFor = async (ctx: OrgContext, d: Obj) => str(d.status) === 'active' && (await canSee(ctx, d)) && (ctx.role === 'org_super_admin' || await rights(ctx, d).then((r) => r.onTeam || r.sponsor || r.commercial));
export async function projectsToBuyFor(ctx: OrgContext): Promise<Array<{ id: string; name: string; phase: string; manager: string; location: string }>> {
    if (o(ctx.org.data.modules).PRJ !== true) return [];
    const out: Array<{ id: string; name: string; phase: string; manager: string; location: string }> = [];
    for (const x of await listDocs(`${root(ctx.orgId)}/prj_projects`)) if (PRJ_ID.test(x.id) && (!isTest(x.data) || ctx.testMode === true) && (await mayBuyFor(ctx, x.data))) out.push({ id: x.id, name: str(x.data.name), phase: str(x.data.phase), manager: str(o(x.data.manager).name), location: [str(x.data.nodeCode), str(x.data.nodeName)].filter(Boolean).join(' ') });
    return out.sort((a, b) => b.id.localeCompare(a.id));
}
/** What the project may still commit: its working budget less contracts, costs, and requirements on their way to an order. */
export async function projectToBuyFor(ctx: OrgContext, id: string, exceptRequirement = ''): Promise<ProjectBuy> {
    requirePrj(ctx);
    const { doc } = await loadProject(ctx, id), p = doc.data;
    if (!(await mayBuyFor(ctx, p))) throw new HttpError(403, str(p.status) === 'active' ? 'Only the project team, its sponsor or the commercial manager buys for this project.' : 'This project is not approved and active.');
    const v = budgetView(p, await entriesOf(ctx.orgId, doc.id)), c = o(p.charter), available = (await projectRoom(ctx.orgId, doc.id, exceptRequirement)) ?? 0;
    return { id: doc.id, name: str(p.name), phase: str(p.phase), manager: str(o(p.manager).name), sponsor: str(o(p.sponsor).name), location: [str(p.nodeCode), str(p.nodeName)].filter(Boolean).join(' '), nodeId: str(p.nodeId), currency: str(p.currency), start: str(c.start), finish: str(c.finish), source: str(o(p.source).id),
        // With a phase plan a purchase names its phase and cost milestone together.
        wbs: (() => { const plan = written(p); return plan ? plan.phases.filter((f) => f.status !== 'closed').flatMap((f) => plan.costs.filter((x) => (partOf(x, f.id)?.amount ?? 0) > 0).map((x) => ({ code: `${x.wbs}@${f.id}`, name: `${x.name}, ${f.name}`, budget: partOf(x, f.id)!.amount }))) : objs(p.wbs).map((w) => ({ code: str(w.code), name: str(w.name), budget: n(w.budget) })); })(), working: r2v(v.working), available };
}

/** The same amount for a requirement already raised, whoever asks. Null when the project is not active. */
export async function projectRoom(orgId: string, id: string, exceptRequirement: string): Promise<number | null> { const r = await projectRooms(orgId, id, exceptRequirement); return r ? Math.min(r.working, r.funded) : null; }
/** Two limits: the approved budget of the project, and the part of the yearly budget that is released by today. */
export async function projectRooms(orgId: string, id: string, exceptRequirement = ''): Promise<{ working: number; funded: number; hasBudget: boolean } | null> {
    const doc = PRJ_ID.test(id) ? await getDoc(projPath(orgId, id)) : null;
    if (!doc || str(doc.data.status) !== 'active') return null;
    const [all, { boughtFor }] = await Promise.all([entriesOf(orgId, id), import('./investmentPurchases')]), had = await boughtFor(orgId, 'project', id), v = budgetView(doc.data, all);
    const used = v.committed + v.otherActual + v.pendingContracts + had.requirements.filter((r) => !r.ordered && r.id !== exceptRequirement).reduce((s, r) => s + r.budget, 0), money = await (await import('./prjBudget')).fundingOf(orgId, doc);
    return { working: r2v(Math.max(0, v.working - used)), funded: r2v(Math.max(0, money.released - used)), hasBudget: money.funded };
}

export async function projectBudget(orgId: string, doc: Doc) { return budgetView(doc.data, await entriesOf(orgId, doc.id)); }
/** An approved budget request raised or lowered what this project may spend. It shows as an approved change, once. */
export async function changeFromBudget(ctx: OrgContext, id: string, cost: number, why: string, ref: string): Promise<void> {
    if ((await entriesOf(ctx.orgId, id)).some((e) => e.type === 'change' && str(e.data.budgetRef) === ref)) return;
    const lists = await prjLists(), now = nowIso(), type = lists.prjChangeTypes.find((x) => x.selectable && /budget|cost/i.test(x.label)) ?? lists.prjChangeTypes.find((x) => x.selectable);
    await writeEntry(ctx, id, { id: '', projectId: id, type: 'change', code: await newCode(ctx.orgId, id, 'CHG'), status: 'approved', data: { changeType: type?.code ?? '', title: `Budget ${cost < 0 ? 'given' : 'received'}, ${ref}`, wbs: '', description: why, cost, days: 0, contingency: false, budgetRef: ref }, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedAt: now, approval: { via: ref } }, null, 'approved', `${ref}: ${cost}`);
}
/** The sponsor releases part of the contingency approved with the project. It shows as an approved change request. */
export async function drawContingency(ctx: OrgContext, doc: Doc, cost: number, why: string, ref = ''): Promise<void> {
    if (ref && (await entriesOf(ctx.orgId, doc.id)).some((e) => e.type === 'change' && str(e.data.budgetRef) === ref)) return;
    const lists = await prjLists(), now = nowIso(), type = lists.prjChangeTypes.find((x) => x.selectable && /budget|cost/i.test(x.label)) ?? lists.prjChangeTypes.find((x) => x.selectable);
    await writeEntry(ctx, doc.id, { id: '', projectId: doc.id, type: 'change', code: await newCode(ctx.orgId, doc.id, 'CHG'), status: 'approved', data: { changeType: type?.code ?? '', title: 'Contingency released by the sponsor', wbs: '', description: why, cost, days: 0, contingency: true, ...(ref ? { budgetRef: ref } : {}) }, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedAt: now, approval: { via: 'sponsor' } }, null, 'approved', why);
}

// ----- The steps the sponsor closes, phase by phase -----

const written = (d: Obj): Plan | null => (isObj(d.plan) ? readPlan(d.plan) : null);
/** The project as one of its phases sees it: which step is open there, and whether the work of the phase is complete. */
const inPhase = (d: Obj, plan: Plan, phase: string, check: string): Obj => { const own = plan.costs.filter((c) => partOf(c, phase)); return { ...d, phase: check, planPhase: phase, phaseDone: own.length > 0 && own.every((c) => milestoneProgress(plan, c, phase) >= 100) && plan.activities.every((a) => a.parts.every((q) => q.phase !== phase || q.progress >= 100)) }; };
/** The step each open phase waits for. */
const openSteps = (plan: Plan) => plan.phases.filter((f) => f.status !== 'closed').flatMap((f) => { const k = plan.controls.filter((x) => x.phase === f.id && x.check && !x.done).sort((a, b) => a.code.localeCompare(b.code))[0]; return k ? [{ phase: f.id, phaseName: f.name, control: k.id, check: k.check as CheckKey, name: k.name }] : []; });

// ----- Project view -----

async function projectView(ctx: OrgContext, doc: Doc, baselineCode = '') {
    const d = doc.data;
    const [lists, all, rt, st, users] = await Promise.all([prjLists(), entriesOf(ctx.orgId, doc.id), rights(ctx, d), settingsOf(ctx.orgId), orgUsers(ctx.orgId)]);
    const t = today();
    const tasks = objs(o(d.schedule).tasks) as unknown as Parameters<typeof cpm>[0];
    const baselines = objs(d.baselines) as unknown as Baseline[];
    const active = baselines.find((b) => b.code === baselineCode) ?? baselines[baselines.length - 1];
    const budget = budgetView(d, all);
    let schedule = null, evm = null, resources: ReturnType<typeof resourceLoad> = [];
    try { schedule = { cpm: cpm(tasks), variance: baselineVariance(tasks, active), baseline: active?.code ?? '' }; evm = tasks.length ? earnedValue(tasks, active, budget.actual, t) : null; resources = resourceLoad(tasks); } catch { /* incomplete schedule */ }
    const open = PRICES_OPEN;
    const entries = all.map((e) => {
        const flags = entryActions(ctx, d, e, rt);
        const data = e.type === 'tender' && !open.includes(e.status) ? { ...e.data, bids: objs(e.data.bids).map((b) => ({ ...b, price: null })) } : e.data;
        return { ...e, data, history: (e.history ?? []).slice(-30), computed: computed(e, all, lists, st.contractorWeights), ...flags };
    });
    const plan = written(d), ready: { released?: boolean; assetsReady?: boolean } = str(o(d.source).kind) === 'idea' && (plan ? openSteps(plan).some((x) => ['initiation', 'handover'].includes(x.check)) : ['initiation', 'handover'].includes(str(d.phase))) ? await (await import('./prjPackages')).projectReady(ctx.orgId, doc.id) : {};
    const sourced = (plan ? openSteps(plan).some((x) => x.check === 'sourcing') : str(d.phase) === 'sourcing') && (await (await import('./investmentPurchases')).boughtFor(ctx.orgId, 'project', doc.id)).quotations.some((q) => !!q.recommended);
    const funding = await (await import('./prjBudget')).fundingOf(ctx.orgId, doc);
    // Only the last handover waits for every asset record of the project.
    const lastHandover = plan ? [...plan.controls].reverse().find((k) => k.check === 'handover')?.phase : '', stepChecks = (x: Obj) => gateChecks({ ...x, sourced, ...ready, ...(lastHandover && str(x.planPhase) !== lastHandover ? { assetsReady: undefined } : {}), ...(str(x.phase) === 'initiation' ? { funded: funding.funded } : {}) }, all, lists, t);
    const steps = plan ? openSteps(plan).map((x) => ({ ...x, checks: stepChecks(inPhase(d, plan, x.phase, x.check)) })) : [], checks = plan ? (steps.find((x) => x.phase === str(d.planPhase)) ?? steps[0])?.checks ?? [] : stepChecks(d);
    const s = str(d.status);
    const gate = projectGateCheck(ctx, d, rt.approve), fin = projectFinanceCheck(ctx, d), rst = projectRestoreCheck(ctx, d, rt.approve);
    const test = ctx.testMode === true;
    const mgr = rt.manage && rt.isManager;
    const live = LIVE.includes(s);
    const flag = (normal: boolean, viaTest: boolean) => (normal ? { ok: true, override: false } : viaTest && test ? { ok: true, override: true } : { ok: false, override: false });
    const can2 = {
        editCharter: flag((s === 'draft' && (str(d.createdBy) === ctx.uid || mgr)) || (s === 'active' && str(d.phase) === 'initiation' && mgr), rt.manage && (s === 'draft' || s === 'active')),
        editPlan: flag(mgr && s === 'active', rt.manage && s === 'active'),
        assign: flag(rt.approve && live && str(o(d.manager).uid) !== ctx.uid, rt.approve && live),
        finance: { ok: fin.ok, override: fin.override },
        decide: { ok: gate.ok, override: gate.override, why: !gate.ok && rt.approve && ['gate_review', 'charter_approval'].includes(s) ? projectGateCheck({ ...ctx, testMode: false } as OrgContext, d, true).why : '' },
        requestGate: flag(mgr && s === 'active', rt.manage && s === 'active'),
        withdrawGate: flag(s === 'gate_review' && str(o(d.gate).requestedBy) === ctx.uid, false),
        hold: flag(rt.approve && s === 'active', false), resume: flag(rt.approve && s === 'on_hold', false), cancel: flag(rt.approve && (live || s === 'draft'), false),
        requestRestore: flag(rt.restore && rt.onTeam && s === 'active' && Number(d.version) > 1, rt.restore && s === 'active' && Number(d.version) > 1),
        decideRestore: { ok: rst.ok, override: rst.override }, withdrawRestore: flag(s === 'restore_pending' && str(o(d.restore).requestedBy) === ctx.uid, false),
        proposeScore: flag(rt.manage && rt.onTeam && live, rt.manage && live),
    };
    const scoreFlags = Object.fromEntries(all.filter((e) => e.type === 'scorecard').map((e) => [e.code, scoreCheck(ctx, e, d, rt.score)]));
    const promised = await benefitsOf(ctx, d), bens = promised?.list ?? [], kpis = projectKpis(d, all, lists, t), hse = hseStats(all, lists, t), quality = qualityStats(all), compliance = complianceStats(all, t), method = asMethod(d.method);
    const phaseLabel = (k: string) => lists.prjPhases.find((x) => x.code === `PPH-0${PRJ_PHASES.indexOf(k as (typeof PRJ_PHASES)[number]) + 1}`)?.label ?? k;
    const home = await (await import('./prjHome')).projectHome(ctx.orgId, doc, ctx.uid, all, { checks, can: can2, evm, budget, hse, quality, compliance, tasks: kpis.progress.tasks, milestones: kpis.progress.milestones, highRisks: kpis.risk.high }, funding, phaseLabel, (e) => entryApproverCheck(ctx, e, rt.approve).ok);
    return {
        home, funding, method, steps, phases: phasesFor(method), agile: readAgile(d.agile),
        project: { id: doc.id, ...d, history: objs(d.history).slice(-150) }, entries, budget, schedule, evm, resources, checks, rights: rt, can: can2, scoreFlags,
        hse, quality, compliance, myUid: ctx.uid, testMode: test,
        kpi: { groups: kpis.groups, health: kpis.health, progress: kpis.progress, risk: kpis.risk, nearMiss: kpis.nearMiss },
        closure: closureStats(all, t), cost: costView(d, all, t),
        benefits: promised ? bens.map((b) => ({ code: str(b.code), description: str(b.description), status: str(b.status), target: b.target, actual: b.actual, unit: str(b.unit) })) : null,
        contracts: all.filter((e) => e.type === 'contract').map((c) => ({ ...contractView(c, all), title: str(c.data.title), vendor: str(c.data.vendor), status: c.status, parent: str(c.data.parent) })),
        members: [...new Set([str(o(d.sponsor).uid), str(o(d.manager).uid), ...objs(d.team).map((x) => str(x.uid))].filter(Boolean))],
        users: users.filter((u) => str(u.data.status) !== 'disabled').map((u) => ({ id: u.id, name: `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email) })),
    };
}

// ----- Entry chart-of-authority submission -----

/** A change small enough for the sponsor: within the certified limits, and paid from the reserve or saving money. */
export function bySponsor(p: Obj, e: { type: string; data: Obj }): boolean {
    const l = o(p.sponsorLimit); if (e.type !== 'change' || !str(o(p.sponsor).uid) || !isObj(p.sponsorLimit)) return false;
    const cost = n(e.data.cost), days = Math.abs(n(e.data.days));
    return days <= n(l.days) && Math.abs(cost) <= (n(o(p.budget).base) * n(l.costPct)) / 100 && (cost <= 0 || e.data.contingency === true);
}
async function startApproval(ctx: OrgContext, p: Obj, e: Entry, a: ActionSpec, amount: number) {
    if (str(p.status) !== 'active' && !bypass(ctx, 'prj.entry.project_not_active')) throw new HttpError(409, 'Money decisions need an active project (not on hold or at a gate).');
    const route = await approvalRoute(ctx.orgId, ctx.me, amount, await getAuthority(ctx.orgId), ctx.testMode === true);
    if (route.problems.length && !bypass(ctx, 'prj.entry.authority_route')) throw new HttpError(409, route.problems.join(' '));
    if (!route.steps.length) throw new HttpError(409, 'The chart of authority gives no approval level for this amount. Ask the chart of authority administrator to set the bands.');
    return { steps: route.steps, authorityVersion: route.authorityVersion, amount, to: a.to, from: e.status, requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: nowIso() } as Obj;
}

const MONEY = ['contract', 'variation', 'claim', 'ipc', 'retention'];
/**
 * A project deals with a supplier under the same rules as every other purchase: not on a sanctions or exclusion list,
 * verified bank details, and for a new contract a signed code of conduct. Nothing switches these off, not even testing.
 */
async function needSupplier(ctx: OrgContext, e: Entry, all: Entry[]) {
    if (!MONEY.includes(e.type) || (e.type === 'claim' && str(e.data.party) !== 'contractor')) return;
    const con = e.type === 'contract' ? e : all.find((x) => x.type === 'contract' && x.code === str(e.data.contract));
    const vendor = str(con?.data.vendor) ? await getDoc(`${root(ctx.orgId)}/vendors/${str(con!.data.vendor)}`) : null;
    if (!vendor) throw new HttpError(409, 'The supplier of this contract is not in the supplier register, so nothing can be committed or paid.');
    await needClear(ctx.orgId, vendor);
    if (['contract', 'variation'].includes(e.type)) {
        if (str(vendor.data.status) !== 'approved') throw new HttpError(409, `${str(vendor.data.legalName)} is not an approved supplier.`);
        await needConduct(ctx.orgId, vendor);
    }
    if (!bankVerified(vendor.data)) throw new HttpError(409, `The bank details of ${str(vendor.data.legalName)} are not verified by a second person yet.`);
}

/** Side effects once an entry reaches a status: contract taking-over from certificates, contract from an awarded tender. */
async function afterStatus(ctx: OrgContext, pid: string, e: Entry, all: Entry[], lists: PrjLists) {
    if (e.type === 'certificate' && e.status === 'issued' && str(e.data.contract)) {
        const label = lists.prjCertificates.find((x) => x.code === str(e.data.certType))?.label ?? '';
        const con = all.find((x) => x.code === str(e.data.contract)) as (Entry & { updateTime: string }) | undefined;
        const to = /taking-over/i.test(label) && con?.status === 'active' ? 'taken_over' : /performance certificate/i.test(label) && con?.status === 'taken_over' ? 'performance_certified' : '';
        if (con && to) await writeEntry(ctx, pid, { ...con, status: to }, con, `status ${to}`, `${e.code} ${label}`);
    }
    if (e.type === 'tender' && e.status === 'awarded') {
        const bid = objs(e.data.bids).find((b) => str(b.id) === str(e.data.recommended));
        if (!bid) return;
        const code = await newCode(ctx.orgId, pid, 'CON');
        const d = e.data;
        const data: Obj = { title: str(d.title), kind: 'main', parent: '', vendor: str(bid.vendor), form: str(d.form), method: str(d.method), wbs: str(d.wbs), sum: n(bid.price), start: today(), completion: str(d.completion) || today(),
            retentionPct: 5, retentionLimitPct: 5, perfSecurityPct: 10, advancePct: 0, advanceRecoveryPct: 25, ldPerDay: 0, ldCapPct: 10, dnpDays: 365, noticeDays: 28, paymentDays: 56, scope: str(d.scope), tender: e.code };
        const now = nowIso();
        await writeEntry(ctx, pid, { id: '', projectId: pid, type: 'contract', code, status: 'active', data, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedAt: now, approval: { ...o(e.approval), via: e.code } },
            null, 'created', `awarded through tender ${e.code}; contract terms default to FIDIC values — review them`);
    }
}

/** Main contracts come from the one tender process in Procurement. Only a subcontract, made by the contractor, is written here. */
const needsOrder = (e: Entry) => e.type === 'contract' && str(e.data.kind) !== 'subcontract' && !str(e.data.order) && !str(e.data.tender);
const viaProcurement = 'Main contracts and tenders run in Procurement. Send the package from this project; its contract appears here when the order is approved.';

/** Writes or updates the contract of a project from its approved order. Running it twice changes nothing. */
export async function contractFromOrder(ctx: OrgContext, poId: string): Promise<void> {
    const po = await getDoc(`${root(ctx.orgId)}/procurement_orders/${poId}`), base = poId.replace(/-V\d+$/, '');
    if (!po || isTest(po.data)) return;
    const lines = objs(po.data.lines).filter((l) => str(o(l.investment).kind) === 'project'), goods = objs(po.data.lines).reduce((s, l) => s + n(l.total), 0) || 1, rate = n(po.data.baseTotal) / goods, groups = new Map<string, Obj[]>();
    for (const l of lines) { const k = `${str(o(l.investment).id)}|${str(o(l.investment).wbs)}`; groups.set(k, [...(groups.get(k) ?? []), l]); }
    for (const [k, own] of groups) {
        const [pid, wbs] = k.split('|');
        if (!PRJ_ID.test(pid)) continue;
        const all = await entriesOf(ctx.orgId, pid), inv = o(own[0].investment), sum = Math.round(own.reduce((s, l) => s + n(l.total), 0) * rate * 100) / 100, now = nowIso();
        const prior = all.find((x) => x.type === 'contract' && str(x.data.order) === base && str(x.data.wbs) === wbs) as (Entry & { updateTime: string }) | undefined;
        if (prior) { if (n(prior.data.sum) !== sum || str(prior.data.orderId) !== poId) await writeEntry(ctx, pid, { ...prior, data: { ...prior.data, sum, orderId: poId } }, prior, 'updated from the order', `${poId}: ${sum}`); continue; }
        const completion = str(inv.completion) || str(own[0].dateRequired) || today();
        await writeEntry(ctx, pid, { id: '', projectId: pid, type: 'contract', code: await newCode(ctx.orgId, pid, 'CON'), status: 'active', createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedAt: now, approval: { via: poId },
            data: { title: str(inv.name) || str(own[0].itemName) || str(own[0].requirement), kind: 'main', parent: '', vendor: str(po.data.vendorId), form: str(inv.form), method: str(inv.method), wbs, sum, start: today(), completion, retentionPct: 5, retentionLimitPct: 5, perfSecurityPct: 10, advancePct: 0, advanceRecoveryPct: 25, ldPerDay: 0, ldCapPct: 10, dnpDays: 365, noticeDays: 28, paymentDays: 56,
                scope: own.map((l) => str(l.requirement)).join('; ').slice(0, 4000), order: base, orderId: poId } }, null, 'created', `from order ${poId}; review the contract terms`);
    }
}

// ----- Routes -----

export const prjRoutes = {
    'POST /api/org/prj/reference': [
        orgRoute('org.prj.reference', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { hierarchy } = await import('./astProjects');
            const [lists, nodes, vendors, users, st] = await Promise.all([prjLists(), hierarchy(ctx), vendorsMap(ctx.orgId), orgUsers(ctx.orgId), settingsOf(ctx.orgId)]);
            const { loaded, ...rest } = lists;
            return {
                lists: rest, metadataLoaded: loaded, phases: PRJ_PHASES, nodes, vendors: [...vendors].map(([id, name]) => ({ id, name })), settings: st,
                users: users.filter((u) => str(u.data.status) !== 'disabled').map((u) => ({ id: u.id, name: `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email) })),
                currency: (str(ctx.org.data.currencyCode) || 'USD').toUpperCase(), testMode: ctx.testMode === true, myUid: ctx.uid,
                can: Object.fromEntries(Object.entries(PERM).map(([k, v]) => [k, can(ctx, v)])),
            };
        }),
    ],
    'POST /api/org/prj/list': [
        orgRoute('org.prj.list', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const docs: Doc[] = []; for (const x of await listDocs(`${root(ctx.orgId)}/prj_projects`)) if (await canSee(ctx, x.data)) docs.push(x);
            const { projectFacts } = await import('./prjPlan'), [facts, lens] = await Promise.all([projectFacts(ctx, docs), lensOf(ctx)]), out = [];
            const lists = await prjLists();
            for (const x of docs) {
                const f = facts.get(x.id)!, inView = (v: number) => r2v(lens.to(v, str(x.data.currency)));
                const d = x.data, b = o(d.budget), ls = o(d.lastScore);
                const all = await entriesOf(ctx.orgId, x.id);
                const bv = budgetView(d, all);
                const tasks = objs(o(d.schedule).tasks) as unknown as Parameters<typeof cpm>[0];
                let ev: ReturnType<typeof earnedValue> | null = null;
                try { ev = tasks.length ? earnedValue(tasks, objs(d.baselines).slice(-1)[0] as unknown as Baseline | undefined, bv.actual, today()) : null; } catch { ev = null; }
                const lastRpt = all.filter((e) => e.type === 'report').sort((a, b2) => str(a.data.periodEnd).localeCompare(str(b2.data.periodEnd))).pop();
                const summary = { committed: inView(bv.committed), actual: inView(bv.actual), percent: ev?.percentComplete ?? 0, spi: ev?.spi ?? null, cpi: ev?.cpi ?? null, ltifr: hseStats(all, lists, today()).ltifr, openNcr: qualityStats(all).ncrOpen, overrun: bv.overrun };
                const lr = { overall: str(lastRpt?.data.overall) };
                out.push({ id: x.id, name: str(d.name), phase: str(d.phase), status: str(d.status), nodeCode: str(d.nodeCode), nodeName: str(d.nodeName), source: str(o(d.source).id), manager: str(o(d.manager).name), sponsor: str(o(d.sponsor).name),
                    base: inView(n(b.base)), contingency: inView(n(b.contingency)), currency: lens.currency, test: isTest(d), start: str(o(d.charter).start) || f.start, finish: str(o(d.charter).finish) || f.finish, closedAt: str(d.status) === 'closed' ? (str(d.closedAt) || str(d.updatedAt)).slice(0, 10) : '', core: f.core,
                    scopes: { ...f.scopes, initial: inView(f.scopes.initial), current: inView(f.scopes.current), proposed: inView(f.scopes.proposed), rejected: inView(f.scopes.rejected) }, score: n(ls.total) || null, rating: str(ls.rating), health: str(lr.overall), version: n(d.version), updatedAt: str(d.updatedAt),
                    working: inView(bv.working), pendingApprovals: all.filter((e) => e.status === 'pending_approval').length, ...summary });
            }
            return { projects: out.sort((a, b) => b.id.localeCompare(a.id)), myUid: ctx.uid, today: today(), testMode: ctx.testMode === true, view: { ...lens.view(), options: [] } };
        }),
    ],
    'POST /api/org/prj/get': [
        orgRoute('org.prj.get', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { doc: found } = await loadProject(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, found.data))) throw new HttpError(404, 'Project not found in your scope.');
            const { doc } = await (await import('./prjFollow')).followProject(ctx.orgId, found);
            return projectView(ctx, doc, str(ctx.body.baseline));
        }),
    ],
    'POST /api/org/prj/portfolio': [
        orgRoute('org.prj.portfolio', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { booksOf } = await import('./prjBudget'), { allocatedTo } = await import('../src/shared/projectBudget'), { unitsOf } = await import('./finCore'), [docs, lists, users, ideas, real, tests, units, lens] = await Promise.all([listDocs(`${root(ctx.orgId)}/prj_projects`), prjLists(), orgUsers(ctx.orgId), listDocs(`${root(ctx.orgId)}/prj_ideas`), booksOf(ctx.orgId, false), booksOf(ctx.orgId, true), unitsOf(ctx.orgId), lensOf(ctx)]), seen = await viewScope(ctx);
            const t = today();
            const nameById = new Map(users.map((u) => [u.id, `${str(u.data.firstName)} ${str(u.data.lastName)}`.trim() || str(u.data.email)]));
            type PRow = { [k: string]: unknown; live: boolean; health: number | null; phase: string; working: number; committed: number; actual: number; forecast: number; tasks: { total: number; overdue: number; completed: number; inProgress: number };
                milestonesOverdue: number; highRisks: number; actionsOpen: number; actionsOverdue: number; nearMisses: number; pendingApprovals: number };
            const seenIn = (v: number, d: Obj) => r2v(lens.to(v, str(d.currency))), projects: PRow[] = [], milestones: Array<{ project: string; projectName: string; id: string; name: string; date: string; overdue: boolean }> = [], risks: Array<{ project: string; projectName: string; score: number; code: string }> = [];
            const workload = new Map<string, { name: string; hours: number; actions: number; overdue: number }>();
            for (const x of docs) {
                const d = x.data;
                if (!(await canSee(ctx, d))) continue;
                const all = await entriesOf(ctx.orgId, x.id);
                const k = projectKpis(d, all, lists, t);
                const b = budgetView(d, all);
                const live = LIVE.includes(str(d.status));
                const first = (await benefitsOf(ctx, d))?.scores, value = first?.value || null, urgency = first?.urgency || null;
                const lastRpt = all.filter((e) => e.type === 'report').sort((a, b2) => str(a.data.periodEnd).localeCompare(str(b2.data.periodEnd))).pop();
                const red = k.groups.flatMap((g) => g.kpis).filter((kp) => kp.rating === 'bad').map((kp) => kp.label);
                projects.push({ id: x.id, nodeId: str(d.nodeId), kind: str(d.kind), method: asMethod(d.method), size: str(d.size), allocated: seenIn(allocatedTo((isTest(d) ? tests : real).list, x.id), d), start: str(o(d.charter).start), finish: str(o(d.charter).finish), test: isTest(d), name: str(d.name), phase: str(d.phase), status: str(d.status), manager: str(o(d.manager).name), currency: lens.currency, health: k.health, rag: str(lastRpt?.data.overall),
                    working: seenIn(b.working, d), committed: seenIn(b.committed, d), actual: seenIn(b.actual, d), forecast: seenIn(b.forecast, d), variance: seenIn(b.working - b.forecast, d), percent: k.evm?.percentComplete ?? 0, spi: k.evm?.spi ?? null, cpi: k.evm?.cpi ?? null,
                    tasks: k.progress.tasks, milestonesOverdue: k.progress.milestones.overdue, openRisks: k.risk.open, highRisks: k.risk.high, ltifr: hseStats(all, lists, t).ltifr, nearMisses: k.nearMiss.nearMisses,
                    actionsOpen: all.filter((e) => e.type === 'action' && ['open', 'done'].includes(e.status)).length, actionsOverdue: all.filter((e) => e.type === 'action' && e.status === 'open' && str(e.data.due) < t).length,
                    pendingApprovals: all.filter((e) => e.status === 'pending_approval').length, score: n(o(d.lastScore).total) || null, value, urgency, redKpis: red.slice(0, 5), live });
                if (!live) continue;
                for (const m of objs(o(d.schedule).tasks).filter((tk) => tk.milestone === true && n(tk.progress) < 100)) milestones.push({ project: x.id, projectName: str(d.name), id: str(m.id), name: str(m.name), date: str(m.start), overdue: str(m.start) < t });
                for (const r of k.risk.top.filter((r2) => r2.score >= 12)) risks.push({ project: x.id, projectName: str(d.name), ...r });
                for (const tk of objs(o(d.schedule).tasks)) for (const rs of objs(tk.resources)) {
                    const a = str(tk.start), e2 = str(tk.end);
                    if (!a || !e2 || e2 < t) continue;
                    const key = str(rs.name).toLowerCase();
                    const w = workload.get(key) ?? { name: str(rs.name), hours: 0, actions: 0, overdue: 0 };
                    w.hours += n(rs.hours) * (n(tk.progress) < 100 ? (100 - n(tk.progress)) / 100 : 0);
                    workload.set(key, w);
                }
                for (const e of all.filter((e2) => e2.type === 'action' && e2.status === 'open')) {
                    const nm = nameById.get(str(e.data.owner)) ?? str(e.data.owner);
                    const key = nm.toLowerCase();
                    const w = workload.get(key) ?? { name: nm, hours: 0, actions: 0, overdue: 0 };
                    w.actions += 1; if (str(e.data.due) < t) w.overdue += 1;
                    workload.set(key, w);
                }
            }
            const live = projects.filter((p) => p.live);
            const sum = (f: (p: PRow) => number) => r2v(live.reduce((a, p) => a + f(p), 0));
            return {
                view: { ...lens.view(), options: [] },
                // Levels above what a person may see are shown only as the way to it.
                nodes: (() => { const on = Array.from(units.values()).filter((u) => u.status !== 'inactive' && !['warehouse', 'location', 'bin'].includes(u.level)), may = (id: string) => seen === 'all' || seen.has(id), way = new Set<string>(); for (const u of on) if (may(u.id)) for (let c: typeof u | undefined = u, i = 0; c && i < 20; c = units.get(c.parentId), i++) way.add(c.id); return on.filter((u) => way.has(u.id)).map((u) => ({ id: u.id, parentId: units.has(u.parentId) ? u.parentId : '', level: u.level, code: u.code, name: u.name, open: may(u.id) })); })(),
                ideas: ideas.filter((i) => !['draft', 'approved', 'rejected', 'cancelled'].includes(str(i.data.status)) && (seen === 'all' || seen.has(str(i.data.nodeId)))).map((i) => ({ id: i.id, title: str(i.data.title), status: str(i.data.status), nodeId: str(i.data.nodeId), value: seenIn(n(o(i.data.budget).total) || n(i.data.estimate), i.data), currency: lens.currency, since: str(i.data.updatedAt) })),
                projects, totals: { projects: projects.length, live: live.length, working: sum((p) => p.working), committed: sum((p) => p.committed), actual: sum((p) => p.actual), forecast: sum((p) => p.forecast),
                    tasks: sum((p) => p.tasks.total), tasksOverdue: sum((p) => p.tasks.overdue), tasksDone: sum((p) => p.tasks.completed), tasksInProgress: sum((p) => p.tasks.inProgress), milestonesOverdue: sum((p) => p.milestonesOverdue),
                    highRisks: sum((p) => p.highRisks), actionsOpen: sum((p) => p.actionsOpen), actionsOverdue: sum((p) => p.actionsOverdue), nearMisses: sum((p) => p.nearMisses), pendingApprovals: sum((p) => p.pendingApprovals),
                    health: live.filter((p) => p.health !== null).length ? r2v(live.reduce((a, p) => a + (p.health ?? 0), 0) / live.filter((p) => p.health !== null).length) : null },
                byPhase: PRJ_PHASES.map((ph) => ({ phase: ph, count: live.filter((p) => p.phase === ph).length })),
                milestones: milestones.sort((a, b) => a.date.localeCompare(b.date)).filter((m) => m.overdue || m.date <= `${Number(t.slice(0, 4)) + 1}${t.slice(4)}`).slice(0, 25),
                risks: risks.sort((a, b) => b.score - a.score).slice(0, 15), workload: [...workload.values()].map((w) => ({ ...w, hours: Math.round(w.hours) })).sort((a, b) => b.hours + b.actions * 8 - (a.hours + a.actions * 8)).slice(0, 15),
            };
        }),
    ],
    'POST /api/org/prj/versions': [
        orgRoute('org.prj.versions', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { path, doc } = await loadProject(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, doc.data))) throw new HttpError(404, 'Project not found in your scope.');
            const n2 = Number(ctx.body.version);
            if (Number.isInteger(n2) && n2 > 0) {
                const v = await getDoc(`${path}/versions/${String(n2).padStart(6, '0')}`);
                if (!v) throw new HttpError(404, 'Version not found.');
                return { version: n2, snapshot: o(v.data.snapshot) };
            }
            const vs = await listDocs(`${path}/versions`);
            return { current: n(doc.data.version), versions: vs.map((v) => ({ version: n(v.data.version), at: str(v.data.at), byName: str(v.data.byName), action: str(v.data.action), note: str(v.data.note), phase: str(v.data.phase), status: str(v.data.status), override: v.data.override === true })).sort((a, b) => b.version - a.version) };
        }),
    ],

    // ----- Charter, team, WBS, schedule, baselines, phase checklist -----
    'POST /api/org/prj/save': [
        orgRoute('org.prj.save', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { path, doc } = await loadProject(ctx, str(ctx.body.id));
            const view = await projectView(ctx, doc);
            const what = str(ctx.body.what);
            const d = doc.data;
            const lists = await prjLists();
            let next: Obj, note = '', override = false;
            if (['wbs', 'schedule'].includes(what) && (isObj(d.plan) || d.planNeeded === true)) throw new HttpError(409, 'Milestones, activities and dates are kept in the phase plan.');
            if (what === 'charter') {
                if (!view.can.editCharter.ok) throw new HttpError(403, 'The charter is written by the project manager during initiation (or by its author while a draft).');
                override = view.can.editCharter.override;
                const c = o(ctx.body.charter);
                const t = (k: string, min: number, max: number, label: string) => { const v = str(c[k]).trim(); if (v.length < min || v.length > max) throw new HttpError(400, `${label}: ${min} to ${max} characters.`); return v; };
                const charter = { objectives: t('objectives', 20, 3000, 'Objectives'), scope: t('scope', 20, 4000, 'Scope'), outOfScope: t('outOfScope', 0, 2000, 'Out of scope'), deliverables: t('deliverables', 10, 3000, 'Deliverables'),
                    successCriteria: t('successCriteria', 10, 2000, 'Success criteria'), constraints: t('constraints', 0, 2000, 'Constraints'), assumptions: t('assumptions', 0, 2000, 'Assumptions'), governance: t('governance', 10, 2000, 'Governance'),
                    start: str(c.start), finish: str(c.finish) };
                if (charter.start && charter.finish && charter.finish < charter.start) throw new HttpError(400, 'The finish must be after the start.');
                next = { ...d, charter };
                note = 'charter saved';
            } else if (what === 'wbs') {
                if (!view.can.editPlan.ok) throw new HttpError(403, 'Only the project manager maintains the work breakdown structure.');
                override = view.can.editPlan.override;
                let wbs;
                try { wbs = cleanWbs(ctx.body.wbs, lists, view.budget.working); } catch (e) { return bad(e); }
                const used = new Set(view.entries.flatMap((e) => [str(e.data.wbs)]).filter(Boolean));
                const gone = [...used].filter((c) => !wbs.some((w) => w.code === c));
                if (gone.length) throw new HttpError(409, `WBS ${gone.join(', ')} is used by entries and cannot be removed.`);
                next = { ...d, wbs };
                note = `${wbs.length} WBS elements`;
            } else if (what === 'schedule') {
                if (!view.can.editPlan.ok) throw new HttpError(403, 'Only the project manager maintains the schedule.');
                override = view.can.editPlan.override;
                let tasks;
                try { tasks = cleanTasks(ctx.body.tasks, lists, new Set(objs(d.wbs).map((w) => str(w.code)))); } catch (e) { return bad(e); }
                const prevFinish = new Map(objs(o(d.schedule).tasks).map((t) => [str(t.id), str(t.actualFinish)]));
                const tday = today();
                const withFinish = tasks.map((t) => (t.progress >= 100 ? { ...t, actualFinish: prevFinish.get(t.id) || tday } : t));
                next = { ...d, schedule: { tasks: withFinish } };
                next.progressLog = withSnapshot({ ...next }, view.entries as unknown as Entry[]);
                note = `${tasks.length} tasks`;
            } else if (what === 'baseline') {
                if (!view.can.editPlan.ok) throw new HttpError(403, 'Only the project manager sets baselines.');
                override = view.can.editPlan.override;
                const reason = reasonOf(ctx.body, 'Give the reason for this baseline');
                const prev = objs(d.baselines) as unknown as Baseline[], last = str(prev[prev.length - 1]?.at);
                // The approved plan is only replaced after an approved change.
                if (isObj(d.sponsorLimit) && last && !(view.entries as unknown as Entry[]).some((e) => e.type === 'change' && e.status === 'approved' && str(e.updatedAt) > last) && !bypass(ctx, 'prj.baseline.no_change')) throw new HttpError(409, 'A new baseline follows an approved change. Raise a change request first.');
                let b: Baseline;
                try { b = makeBaseline(str(ctx.body.name), objs(o(d.schedule).tasks) as unknown as Parameters<typeof makeBaseline>[1], view.budget.working, prev, { name: nameOf(ctx), at: nowIso() }); } catch (e) { return bad(e); }
                next = { ...d, baselines: [...prev, { ...b, reason }] };
                note = `baseline ${b.code}: ${reason}`;
            } else if (what === 'tick') {
                if (!view.can.editPlan.ok) throw new HttpError(403, 'Only the project manager updates the phase checklist.');
                override = view.can.editPlan.override;
                const phase = str(d.phase), code = str(ctx.body.deliverable), done = ctx.body.done === true, ev = str(ctx.body.note).trim();
                if (!phaseDeliverableCodes(lists, phase).includes(code)) throw new HttpError(400, 'Not a deliverable of this phase.');
                if (done && ev.length < 5) throw new HttpError(400, 'Say where the evidence is (document, reference) in at least 5 characters.');
                const cl = o(d.checklist);
                const ck = str(d.planPhase) ? `${phase}@${str(d.planPhase)}` : phase; next = { ...d, checklist: { ...cl, [ck]: { ...o(cl[ck]), [code]: { done, note: ev.slice(0, 300), by: ctx.uid, byName: nameOf(ctx), at: nowIso() } } } };
                note = `${done ? 'completed' : 'reopened'} ${code}: ${ev}`;
            } else if (what === 'sprints') {
                if (!view.can.editPlan.ok && !(view.rights.onTeam && str(d.status) === 'active')) throw new HttpError(403, 'The project team keeps the work items and the sprints.');
                override = !view.rights.onTeam && view.can.editPlan.override;
                if (asMethod(d.method) === 'phases') throw new HttpError(409, 'This project runs in phases. Change its method first.');
                const had = readAgile(d.agile), team = new Set([str(o(d.sponsor).uid), str(o(d.manager).uid), ...objs(d.team).map((t) => str(t.uid)), ...had.items.map((x) => x.owner), ctx.uid]), sent = o(ctx.body.agile), items = objs(sent.items).map((x) => { const w = str(x.owner), uid = w.replace(/^\+/, ''); if (uid && w === uid && !team.has(uid)) throw new HttpError(409, 'Work goes to the project team. Press Include everyone to choose someone else.'); return { ...x, owner: uid }; });
                let agile; try { agile = cleanAgile({ ...sent, items }, had, today()); } catch (e) { return bad(e); }
                next = { ...d, agile: agile as unknown as Plain }; note = `${agile.items.length} items, ${agile.sprints.length} sprints`;
            } else if (what === 'method') {
                if (!view.can.editPlan.ok) throw new HttpError(403, 'Only the project manager changes the method.');
                override = view.can.editPlan.override;
                const method = asMethod(ctx.body.method); note = reasonOf(ctx.body, 'Give the reason for the change');
                if (str(d.size) === 'large' && method === 'sprints') throw new HttpError(409, 'A large project keeps its phases and gates. Choose phases and sprints.');
                if (!phasesFor(method).includes(str(d.phase))) throw new HttpError(409, 'The project is in a phase that this method does not have.');
                next = { ...d, method, agile: d.agile ?? { items: [], sprints: [] } };
            } else throw new HttpError(400, 'Unknown change.');
            await commit(ctx, path, doc, next, `${what} updated`, note, override);
            await record(ctx, `project.${what}`, `${doc.id} ${str(d.name)}`, note, override);
            return { ok: true };
        }),
    ],
    'POST /api/org/prj/assign': [
        orgRoute('org.prj.assign', 'PRJ.approve', async (ctx) => {
            requirePrj(ctx);
            const { path, doc } = await loadProject(ctx, str(ctx.body.id));
            const view = await projectView(ctx, doc);
            if (!view.can.assign.ok) throw new HttpError(403, 'The sponsor and project team are appointed by a Project Sponsor at this cost center (not the project manager).');
            const users = new Map(view.users.map((u) => [u.id, u.name]));
            const pick = (uid: unknown, what: string) => { const id = str(uid); if (!users.has(id)) throw new HttpError(400, `Choose the ${what}.`); return { uid: id, name: users.get(id)! }; };
            const sponsor = pick(ctx.body.sponsor, 'sponsor'), manager = pick(ctx.body.manager, 'project manager');
            if (sponsor.uid === manager.uid && !bypass(ctx, 'prj.sponsor_is_manager')) throw new HttpError(400, 'The sponsor and the project manager must be different people.');
            const team = objs(ctx.body.team).slice(0, 40).map((t) => ({ ...pick(t.uid, 'team member'), role: str(t.role).slice(0, 60) || 'Team member' }));
            const note = reasonOf(ctx.body, 'Give the reason for this appointment');
            await commit(ctx, path, doc, { ...doc.data, sponsor, manager, team }, `team appointed: sponsor ${sponsor.name}, manager ${manager.name}, ${team.length} members`, note, view.can.assign.override);
            await record(ctx, 'project.assign', `${doc.id} ${str(doc.data.name)}`, `${sponsor.name}; ${manager.name}; ${team.length}`, view.can.assign.override);
            return { ok: true };
        }),
    ],
    'POST /api/org/prj/settings': [
        orgRoute('org.prj.settings', 'PRJ.setup', async (ctx) => {
            requirePrj(ctx);
            const cur = await settingsOf(ctx.orgId);
            if (ctx.body.save !== true) return cur;
            const lists = await prjLists();
            const check = (raw: unknown, keys: string[], what: string) => {
                const w = o(raw), out: Record<string, number> = {};
                for (const k of keys) { const v = Number(w[k]); if (!Number.isFinite(v) || v < 0 || v > 100) throw new HttpError(400, `${what}: weights 0 to 100.`); out[k] = Math.round(v * 100) / 100; }
                if (Math.abs(Object.values(out).reduce((a, v) => a + v, 0) - 100) > 0.01) throw new HttpError(400, `${what}: the weights must total 100.`);
                return out;
            };
            const weights = check(ctx.body.weights, lists.prjScoreDimensions.filter((x) => x.selectable).map((x) => x.code), 'Project scorecard');
            const contractorWeights = check(ctx.body.contractorWeights, lists.prjContractorDimensions.filter((x) => x.selectable).map((x) => x.code), 'Contractor scorecard');
            const note = reasonOf(ctx.body, 'Give the reason for the change');
            const prior = await getDoc(`${root(ctx.orgId)}/prj_settings/main`);
            const version = cur.version + 1;
            const ok = await writeDoc(`${root(ctx.orgId)}/prj_settings/main`, { weights, contractorWeights, version, updatedBy: ctx.uid, updatedByName: nameOf(ctx), updatedAt: nowIso(), note, history: [...objs(prior?.data.history), { version, at: nowIso(), byName: nameOf(ctx), note, weights, contractorWeights }].slice(-50) } as Fields, prior ? { updateTime: prior.updateTime } : { exists: false });
            if (!ok) throw new HttpError(409, 'Someone else changed the settings. Reload and try again.');
            await record(ctx, 'settings', 'scorecard weights', `v${version}: ${note}`);
            return { ok: true };
        }),
    ],

    // ----- Register entries -----
    'POST /api/org/prj/entry-save': [
        orgRoute('org.prj.entry-save', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { doc } = await loadProject(ctx, str(ctx.body.id));
            const p = doc.data;
            if (!LIVE.includes(str(p.status))) throw new HttpError(409, 'Entries are recorded while the project is live.');
            const spec = SPEC_BY_TYPE[str(ctx.body.type)];
            if (!spec) throw new HttpError(400, 'Choose a register.');
            const [lists, all, rt, st] = await Promise.all([prjLists(), entriesOf(ctx.orgId, doc.id), rights(ctx, p), settingsOf(ctx.orgId)]);
            const lk = await lookups(ctx, p, all, lists);
            let data: Obj;
            try { data = cleanEntry(spec, ctx.body.data, lk); } catch (e) { return bad(e); }
            const code = str(ctx.body.code);
            let override = false;
            if (code) {
                const prior = all.find((e) => e.code === code && e.type === spec.type);
                if (!prior) throw new HttpError(404, 'Entry not found.');
                const fl = entryActions(ctx, p, prior, rt);
                if (!fl.edit) throw new HttpError(403, `This ${spec.label.toLowerCase()} can no longer be changed here, or you do not hold the right to change it.`);
                override = fl.editOverride;
                const next: Entry = { ...prior, data: { ...prior.data, ...data } };
                if (spec.type === 'ipc') { const con = lk.contracts.get(str(data.contract))!; try { next.data.calc = ipcCalc(con, data, all.filter((e) => e.type === 'ipc' && e.code !== code)); } catch (e) { return bad(e); } }
                if (spec.type === 'retention') next.data.amount = retentionAmount(lk.contracts.get(str(data.contract))!, all, str(data.release));
                await writeEntry(ctx, doc.id, next, prior as Entry & { updateTime: string }, 'edited', spec.label, override);
                return { ok: true, code };
            }
            if (!holds(rt, spec.create)) { if (ctx.testMode === true && rt[spec.create]) override = true; else throw new HttpError(403, `Recording a ${spec.label.toLowerCase()} needs the ${PERM[spec.create]} right at this project${spec.create === 'manage' ? ' and a place on its team' : ''}.`); }
            if (spec.type === 'ipc') {
                const con = lk.contracts.get(str(data.contract))!;
                if (!['active', 'taken_over', 'performance_certified'].includes(con.status)) throw new HttpError(409, 'Payment certificates are issued on a signed contract.');
                if (all.some((e) => e.type === 'ipc' && str(e.data.contract) === con.code && ['draft', 'pending_approval'].includes(e.status))) throw new HttpError(409, 'Finish the open certificate of this contract first.');
                try { data.calc = ipcCalc(con, data, all.filter((e) => e.type === 'ipc')); } catch (e) { return bad(e); }
                const view = contractView(con, all);
                if (n(o(data.calc).grossToDate) > view.revisedSum * 1.0 + 0.005 && !bypass(ctx, 'prj.ipc.over_contract')) throw new HttpError(409, `The gross value (${n(o(data.calc).grossToDate)}) exceeds the revised contract amount (${view.revisedSum}). Approve a variation first.`);
            }
            if (spec.type === 'retention') { try { data.amount = retentionAmount(lk.contracts.get(str(data.contract))!, all, str(data.release)); } catch (e) { return bad(e); } if (!(n(data.amount) > 0)) throw new HttpError(409, 'No retention is held to release.'); }
            if (['variation', 'claim', 'ipc', 'retention', 'bond'].includes(spec.type) && str(data.contract) && ['terminated', 'closed'].includes(lk.contracts.get(str(data.contract))?.status ?? '')) throw new HttpError(409, 'The contract is closed or terminated.');
            const newC = await newCode(ctx.orgId, doc.id, spec.prefix);
            const now = nowIso();
            const e: Entry = { id: '', projectId: doc.id, type: spec.type, code: newC, status: spec.initial, data, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedAt: now, approval: null };
            await writeEntry(ctx, doc.id, e, null, 'created', `${spec.label}${amountOf(spec, e, all, lists, st.contractorWeights) ? ` ${amountOf(spec, e, all, lists, st.contractorWeights)}` : ''}`, override);
            return { ok: true, code: newC };
        }),
    ],
    'POST /api/org/prj/entry-act': [
        orgRoute('org.prj.entry-act', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { doc } = await loadProject(ctx, str(ctx.body.id));
            const p = doc.data;
            const [lists, all, rt, st] = await Promise.all([prjLists(), entriesOf(ctx.orgId, doc.id), rights(ctx, p), settingsOf(ctx.orgId)]);
            const e = all.find((x) => x.code === str(ctx.body.code));
            if (!e) throw new HttpError(404, 'Entry not found.');
            const spec = SPEC_BY_TYPE[e.type] ?? null;
            const key = str(ctx.body.action);
            const fl = entryActions(ctx, p, e, rt);
            const flag = fl.actions.find((x) => x.key === key && x.key);
            if (!flag) throw new HttpError(403, fl.actions.find((x) => x.why)?.why || 'You cannot take this action on this entry now.');
            const override = flag.override;
            const now = nowIso();
            let next: Entry = { ...e, data: { ...e.data } }, note = '';
            if (key === 'approve_step' || key === 'return_approval' || key === 'reject_approval') {
                const ap = o(e.approval);
                if (override) bypass(ctx, 'prj.entry.approver');
                if (key === 'approve_step') {
                    confirmed(ctx.body, 'Confirm you reviewed the amount, the documents and the budget.');
                    await needSupplier(ctx, e, all);
                    note = str(ctx.body.reason).slice(0, 300);
                    const step = pendingStep(ap)!;
                    const steps = objs(ap.steps).map((s) => (s === step ? { ...s, status: 'approved', by: ctx.uid, byName: nameOf(ctx), at: now, note, override } : s));
                    const done = steps.every((s) => str(s.status) === 'approved');
                    next = { ...next, approval: { ...ap, steps }, status: done ? str(ap.to) : 'pending_approval' };
                    if (done && e.type === 'tender') next.data.awardedAt = now;
                } else {
                    note = reasonOf(ctx.body, key === 'reject_approval' ? 'Give the reason for rejecting' : 'Say what must change');
                    next = { ...next, approval: { ...ap, closed: key, closedBy: ctx.uid, closedAt: now, note }, status: key === 'reject_approval' ? (e.type === 'claim' ? 'declined' : e.type === 'tender' ? 'recommended' : 'rejected') : str(ap.from) || 'draft' };
                }
            } else {
                const a = spec?.actions.find((x) => x.key === key);
                if (!a) throw new HttpError(400, 'Unknown action.');
                if (a.reason === 'required') note = reasonOf(ctx.body, 'Give the reason');
                else note = str(ctx.body.reason).slice(0, 500);
                if (a.confirm) confirmed(ctx.body, a.confirm);
                if (a.fields?.length) {
                    const lk = await lookups(ctx, p, all, lists);
                    try { for (const f of a.fields) next.data[f.key] = cleanField(f, o(ctx.body.values)[f.key], lk); } catch (er) { return bad(er); }
                }
                if (a.independent && [e.createdBy, e.updatedBy].includes(ctx.uid)) bypass(ctx, `prj.${e.type}.${key}.independent`);
                if (a.coa) {
                    if (needsOrder(next)) throw new HttpError(409, viaProcurement);
                    await needSupplier(ctx, next, all);
                    const amount = amountOf(spec, next, all, lists, st.contractorWeights);
                    if ((e.type === 'contract' || (e.type === 'variation' && n(next.data.cost) > 0) || (e.type === 'claim' && str(next.data.party) === 'contractor')) && !e.data.tender) {
                        const add = e.type === 'contract' ? n(next.data.sum) : e.type === 'variation' ? n(next.data.cost) : n(next.data.agreedAmount);
                        const why = commitmentCheck(p, all.filter((x) => x.code !== e.code), add);
                        if (why && !bypass(ctx, 'prj.budget.commitment')) throw new HttpError(409, why);
                    }
                    if (e.type === 'ipc') { const con = all.find((x) => x.code === str(e.data.contract))!; next.data.calc = ipcCalc(con, next.data, all.filter((x) => x.type === 'ipc' && x.code !== e.code)); }
                    next = { ...next, status: 'pending_approval', approval: bySponsor(p, next) ? { steps: [{ level: 'Sponsor', title: 'Sponsor', positionCode: '', positionTitle: str(o(p.sponsor).name), uid: str(o(p.sponsor).uid), status: 'pending', by: '', byName: '', at: '', note: '' }], amount, to: a.to, from: e.status, requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: nowIso() } : await startApproval(ctx, p, e, a, e.type === 'ipc' ? Math.abs(n(o(next.data.calc).netDue)) : amount) };
                } else { if (['paid', 'released', 'agreed', 'approved'].includes(a.to)) await needSupplier(ctx, next, all); next = { ...next, status: a.to }; }
            }
            await writeEntry(ctx, doc.id, next, e as Entry & { updateTime: string }, key, note, override);
            if (next.status !== e.status) await afterStatus(ctx, doc.id, next, all, lists);
            if (next.status !== e.status && ['ipc', 'cost', 'contract', 'variation'].includes(e.type)) await logProgress(ctx, doc.id, all.map((x) => (x.code === next.code ? next : x)));
            return { ok: true, status: next.status };
        }),
    ],

    // ----- Packages: what the project buys. They go to Procurement as approved requirements within the project budget -----
    'POST /api/org/prj/package': [
        orgRoute('org.prj.package', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { doc } = await loadProject(ctx, str(ctx.body.id));
            if (!(await canSee(ctx, doc.data))) throw new HttpError(404, 'Project not found in your scope.');
            const { boughtFor } = await import('./investmentPurchases');
            return { purchases: await boughtFor(ctx.orgId, 'project', doc.id), currency: str(doc.data.currency) };
        }),
    ],

    // ----- Tenders: issue, bids, sealed two-envelope evaluation by a committee, recommendation, award -----
    'POST /api/org/prj/tender': [
        orgRoute('org.prj.tender', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { doc } = await loadProject(ctx, str(ctx.body.id));
            const p = doc.data;
            if (!LIVE.includes(str(p.status))) throw new HttpError(409, 'Tenders run while the project is live.');
            const [lists, all, rt] = await Promise.all([prjLists(), entriesOf(ctx.orgId, doc.id), rights(ctx, p)]);
            const act = str(ctx.body.action);
            const test = ctx.testMode === true;
            const need = (ok: boolean, what: string) => { if (!ok) { if (test) { bypass(ctx, `prj.tender.${act}`); return true; } throw new HttpError(403, what); } return false; };
            const now = nowIso();
            if (['save', 'issue', 'bid'].includes(act)) throw new HttpError(409, viaProcurement);
            if (act === 'save') {
                let t;
                try { t = cleanTender(ctx.body.tender, lists, new Set(objs(p.wbs).map((w) => str(w.code)))); } catch (e) { return bad(e); }
                const vendors = await vendorsMap(ctx.orgId);
                if (t.invited.some((v) => !vendors.has(v))) throw new HttpError(400, 'Invite approved vendors only.');
                const code = str(ctx.body.code);
                if (code) {
                    const prior = all.find((x) => x.code === code && x.type === 'tender');
                    if (!prior || prior.status !== 'draft') throw new HttpError(409, 'Only a draft tender can be changed.');
                    const ov = need(rt.commercial, 'Tenders are prepared by the Commercial Manager.');
                    if (t.committee.includes(prior.createdBy)) throw new HttpError(400, 'The person who prepared the tender cannot sit on its evaluation committee.');
                    await writeEntry(ctx, doc.id, { ...prior, data: { ...prior.data, ...t } }, prior as Entry & { updateTime: string }, 'edited', t.title, ov);
                    return { ok: true, code };
                }
                const ov = need(rt.commercial, 'Tenders are prepared by the Commercial Manager.');
                if (t.committee.includes(ctx.uid)) throw new HttpError(400, 'You prepare this tender, so you cannot sit on its evaluation committee.');
                const nc = await newCode(ctx.orgId, doc.id, 'TEN');
                await writeEntry(ctx, doc.id, { id: '', projectId: doc.id, type: 'tender', code: nc, status: 'draft', data: { ...t, bids: [], declarations: {} }, createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedAt: now, approval: null }, null, 'created', t.title, ov);
                return { ok: true, code: nc };
            }
            const e = all.find((x) => x.code === str(ctx.body.code) && x.type === 'tender') as (Entry & { updateTime: string }) | undefined;
            if (!e) throw new HttpError(404, 'Tender not found.');
            const d = { ...e.data };
            const bids = objs(d.bids) as unknown as Bid[];
            const committee = (Array.isArray(d.committee) ? d.committee : []).map(str);
            let status = e.status, note = '', ov = false, approval = e.approval ?? null;
            if (act === 'issue') {
                if (e.status !== 'draft') throw new HttpError(409, 'Only a draft tender is issued.');
                ov = need(rt.commercial, 'Tenders are issued by the Commercial Manager.');
                if (str(d.closingDate) <= today() && !bypass(ctx, 'prj.tender.closing_past')) throw new HttpError(409, 'The closing date must be in the future.');
                status = 'issued'; note = `issued; closes ${str(d.closingDate)}`;
            } else if (act === 'bid') {
                if (!['issued', 'closed'].includes(e.status)) throw new HttpError(409, 'Bids are recorded while the tender is issued or just closed.');
                ov = need(rt.commercial, 'Bids are opened and recorded by the Commercial Manager (with a witness).');
                const vendors = await vendorsMap(ctx.orgId);
                const b = o(ctx.body.bid), vendor = str(b.vendor), receivedAt = str(b.receivedAt), price = Number(b.price);
                if (!vendors.has(vendor)) throw new HttpError(400, 'Choose an approved vendor.');
                if (bids.some((x) => x.vendor === vendor)) throw new HttpError(409, 'This bidder already has a bid recorded.');
                if (!/^\d{4}-\d{2}-\d{2}$/.test(receivedAt)) throw new HttpError(400, 'Give the date the bid was received.');
                if (!(price > 0)) throw new HttpError(400, 'Record the tender sum from the financial envelope (it stays sealed until the financial opening).');
                const witness = str(b.witness).trim();
                if (witness.length < 3) throw new HttpError(400, 'Name the witness to the bid opening.');
                bids.push({ id: `BID-${String(bids.length + 1).padStart(2, '0')}`, vendor, vendorName: vendors.get(vendor)!, receivedAt, late: receivedAt > str(d.closingDate), bidBond: b.bidBond === true, price: Math.round(price * 100) / 100, scores: {}, witness } as unknown as Bid);
                d.bids = bids as unknown as Plain;
                note = `bid from ${vendors.get(vendor)} recorded${receivedAt > str(d.closingDate) ? ' (late: excluded)' : ''}; witness ${witness}`;
            } else if (act === 'close') {
                if (e.status !== 'issued') throw new HttpError(409, 'Only an issued tender is closed.');
                ov = need(rt.commercial, 'Tenders are closed by the Commercial Manager.');
                if (str(d.closingDate) > today() && !bypass(ctx, 'prj.tender.close_early')) throw new HttpError(409, 'The tender closes on its closing date.');
                if (!bids.filter((b) => !b.late).length) throw new HttpError(409, 'No valid bid was received. Cancel or re-issue the tender.');
                status = 'closed'; note = `closed with ${bids.filter((b) => !b.late).length} valid bids`;
            } else if (act === 'declare' || act === 'score') {
                if (!['closed', 'technical_evaluation'].includes(e.status)) throw new HttpError(409, 'The technical evaluation runs after the tender closes.');
                if (!committee.includes(ctx.uid)) { if (!test) throw new HttpError(403, 'Only the appointed evaluation committee scores this tender.'); ov = true; bypass(ctx, 'prj.tender.committee'); }
                ov = need(rt.tender, 'Scoring needs the Tender Committee right.') || ov;
                const decl = o(d.declarations);
                if (act === 'declare') {
                    const conflict = ctx.body.conflict === true;
                    const text = str(ctx.body.reason).trim();
                    if (conflict && text.length < 10) throw new HttpError(400, 'Describe the conflict of interest.');
                    decl[ctx.uid] = { conflict, text: text.slice(0, 500), at: now, name: nameOf(ctx) };
                    d.declarations = decl as Plain;
                    note = conflict ? `conflict of interest declared by ${nameOf(ctx)}: ${text}` : `no conflict of interest declared by ${nameOf(ctx)}`;
                } else {
                    const mine = o(decl[ctx.uid]);
                    if (!mine.at) throw new HttpError(409, 'Declare any conflict of interest before scoring.');
                    if (mine.conflict === true && !bypass(ctx, 'prj.tender.conflict')) throw new HttpError(403, 'You declared a conflict of interest, so you cannot score this tender.');
                    const crit = objs(d.criteria).map((c) => str(c.code));
                    const sc = o(ctx.body.scores);
                    for (const b of bids.filter((x) => !x.late)) {
                        const row = o(sc[b.id]), out: Record<string, number> = {};
                        for (const c of crit) { const v = Number(row[c]); if (!Number.isFinite(v) || v < 0 || v > 10) throw new HttpError(400, `${b.vendorName}: score every criterion 0 to 10.`); out[c] = v; }
                        b.scores = { ...(b.scores ?? {}), [ctx.uid]: out };
                    }
                    d.bids = bids as unknown as Plain;
                    status = 'technical_evaluation'; note = `technical scores entered by ${nameOf(ctx)}`;
                }
            } else if (act === 'open_financial') {
                if (e.status !== 'technical_evaluation') throw new HttpError(409, 'Financial envelopes are opened after the technical evaluation.');
                ov = need(rt.commercial && !committee.includes(ctx.uid), 'The Commercial Manager (not a committee member) opens the financial envelopes.');
                const ev = tenderEvaluation(d);
                const voters = committee.filter((m) => o(o(d.declarations)[m]).conflict !== true);
                if (!ev.rows.every((r) => r.scoredBy >= voters.length) && !bypass(ctx, 'prj.tender.incomplete_scores')) throw new HttpError(409, 'Every committee member without a conflict must score every bid first.');
                status = 'financial_opened'; note = 'financial envelopes opened';
            } else if (act === 'recommend') {
                if (e.status !== 'financial_opened') throw new HttpError(409, 'Recommend after the financial opening.');
                ov = need(rt.commercial, 'The award recommendation is made by the Commercial Manager.');
                const ev = tenderEvaluation(d);
                const id = str(ctx.body.bid);
                const row = ev.rows.find((r) => r.id === id);
                if (!row || !row.qualified) throw new HttpError(400, 'Recommend a technically qualified bid.');
                const why = str(ctx.body.reason).trim();
                if (ev.best && ev.best.id !== id && why.length < 30) throw new HttpError(400, 'You recommend a bid that is not the best evaluated: justify it (30+ characters).');
                const completion = str(ctx.body.completion);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(completion)) throw new HttpError(400, 'Give the time for completion of the contract.');
                const add = commitmentCheck(p, all, n(row.price));
                if (add && !bypass(ctx, 'prj.budget.commitment')) throw new HttpError(409, add);
                d.recommended = id; d.recommendation = why.slice(0, 1000); d.completion = completion; d.evaluation = ev as unknown as Plain;
                status = 'recommended'; note = `recommended ${row.vendorName} at ${row.price} (combined ${row.combined})`;
            } else if (act === 'submit_award') {
                if (e.status !== 'recommended') throw new HttpError(409, 'Submit the recommendation for award approval.');
                ov = need(rt.commercial, 'The award is submitted by the Commercial Manager.');
                confirmed(ctx.body, 'Confirm the evaluation report and recommendation are complete.');
                const bid = bids.find((b) => b.id === str(d.recommended))!;
                approval = await startApproval(ctx, p, e, { key: 'submit_award', label: '', from: ['recommended'], to: 'awarded', perm: 'commercial' }, n(bid.price));
                status = 'pending_approval'; note = `award of ${bid.vendorName} at ${bid.price} submitted for approval`;
            } else if (act === 'cancel') {
                if (['awarded', 'cancelled'].includes(e.status)) throw new HttpError(409, 'This tender cannot be cancelled.');
                ov = need(rt.approve, 'A tender is cancelled by a Project Sponsor.');
                note = reasonOf(ctx.body, 'Give the reason for cancelling the tender');
                status = 'cancelled';
            } else throw new HttpError(400, 'Unknown tender action.');
            await writeEntry(ctx, doc.id, { ...e, data: d, status, approval }, e, act, note, ov);
            return { ok: true };
        }),
    ],

    // ----- Project scorecards -----
    'POST /api/org/prj/scorecard': [
        orgRoute('org.prj.scorecard', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { path, doc } = await loadProject(ctx, str(ctx.body.id));
            const p = doc.data;
            const [lists, all, rt, st] = await Promise.all([prjLists(), entriesOf(ctx.orgId, doc.id), rights(ctx, p), settingsOf(ctx.orgId)]);
            const act = str(ctx.body.action);
            const now = nowIso();
            if (act === 'propose') {
                let ov = false;
                if (!(rt.manage && rt.onTeam)) { if (ctx.testMode === true && rt.manage) ov = true; else throw new HttpError(403, 'Scorecards are proposed by the project team.'); }
                const kind = str(ctx.body.kind);
                if (!['monthly', 'gate', 'pir'].includes(kind)) throw new HttpError(400, 'Choose the kind of review.');
                if (kind === 'pir' && str(p.phase) !== 'closeout') throw new HttpError(409, 'The post-implementation review is done at close-out.');
                const promised = await benefitsOf(ctx, p), bens = promised?.list ?? [];
                const sc = scoreProject(p, all, lists, st.weights, today(), promised ? { total: bens.length, verified: bens.filter((b) => str(b.status) === 'PBS-002').length } : null);
                const commentary = str(ctx.body.reason).trim();
                if (commentary.length < 20) throw new HttpError(400, 'Add the project manager\'s commentary (20+ characters).');
                const code = await newCode(ctx.orgId, doc.id, 'SCR');
                await writeEntry(ctx, doc.id, { id: '', projectId: doc.id, type: 'scorecard', code, status: 'proposed', createdBy: ctx.uid, createdByName: nameOf(ctx), createdAt: now, updatedBy: ctx.uid, updatedAt: now, approval: null,
                    data: { kind, phase: str(p.phase), planPhase: str(p.planPhase), periodEnd: today(), dims: sc.dims as unknown as Plain, total: sc.total, rating: RATING(sc.total), coverage: sc.coverage, weights: st.weights as Plain, weightsVersion: st.version, commentary: commentary.slice(0, 2000),
                        managerUid: str(o(p.manager).uid), managerName: str(o(p.manager).name) } }, null, 'proposed', `${kind} ${sc.total}%`, ov);
                return { ok: true, code, total: sc.total };
            }
            const e = all.find((x) => x.code === str(ctx.body.code) && x.type === 'scorecard') as (Entry & { updateTime: string }) | undefined;
            if (!e) throw new HttpError(404, 'Scorecard not found.');
            const chk = scoreCheck(ctx, e, p, rt.score);
            if (!chk.ok) throw new HttpError(403, 'Scorecards are confirmed by a Performance Reviewer who did not propose them and does not manage the project.');
            if (chk.override) bypass(ctx, 'prj.scorecard.reviewer');
            if (act === 'return') {
                const note = reasonOf(ctx.body, 'Say what must change');
                await writeEntry(ctx, doc.id, { ...e, status: 'returned', data: { ...e.data, returnNote: note } }, e, 'returned', note, chk.override);
                return { ok: true };
            }
            if (act !== 'confirm') throw new HttpError(400, 'Unknown action.');
            const adj = o(ctx.body.adjustments);
            const dims = objs(e.data.dims).map((dm) => {
                const a = o(adj[str(dm.code)]);
                if (a.score === undefined || a.score === '' || a.score === null) return dm;
                const v = Number(a.score), why = str(a.reason).trim();
                if (!Number.isFinite(v) || v < 0 || v > 100) throw new HttpError(400, `${str(dm.label)}: adjusted score 0 to 100.`);
                if (why.length < 10) throw new HttpError(400, `${str(dm.label)}: give the reason for the adjustment.`);
                return { ...dm, computedScore: dm.score, score: v, adjustReason: why };
            });
            const scored = dims.filter((dm) => dm.score !== null && n(dm.weight) > 0);
            const wsum = scored.reduce((a, dm) => a + n(dm.weight), 0);
            const total = wsum ? Math.round(scored.reduce((a, dm) => a + n(dm.weight) * n(dm.score), 0) / wsum * 100) / 100 : 0;
            const note = str(ctx.body.reason).slice(0, 500);
            await writeEntry(ctx, doc.id, { ...e, status: 'confirmed', data: { ...e.data, dims: dims as unknown as Plain, total, rating: RATING(total), confirmedBy: ctx.uid, confirmedByName: nameOf(ctx), confirmedAt: now, reviewNote: note } }, e, 'confirmed', `${total}%`, chk.override);
            const fresh = await getDoc(path);
            if (fresh) await writeDoc(path, { ...fresh.data, lastScore: { total, rating: RATING(total), kind: str(e.data.kind), at: now, code: e.code } } as Fields, { updateTime: fresh.updateTime });
            return { ok: true, total };
        }),
    ],
    'POST /api/org/prj/performance': [
        orgRoute('org.prj.performance', 'PRJ.performance.view', async (ctx) => {
            requirePrj(ctx);
            const [cards, scores, vendors, lists, st] = await Promise.all([
                runQuery({ from: [{ collectionId: 'prj_entries' }], where: fieldEq('type', 'scorecard') }, root(ctx.orgId)),
                runQuery({ from: [{ collectionId: 'prj_entries' }], where: fieldEq('type', 'contractorScore') }, root(ctx.orgId)), vendorsMap(ctx.orgId), prjLists(), settingsOf(ctx.orgId)]);
            const managers = new Map<string, { uid: string; name: string; scores: number[]; projects: Set<string>; last: string }>();
            for (const c of cards.map(toEntry).filter((x) => x.status === 'confirmed')) {
                const uid = str(c.data.managerUid);
                if (!uid) continue;
                const m = managers.get(uid) ?? { uid, name: str(c.data.managerName), scores: [], projects: new Set(), last: '' };
                m.scores.push(n(c.data.total)); m.projects.add(c.projectId); if (str(c.data.confirmedAt) > m.last) m.last = str(c.data.confirmedAt);
                managers.set(uid, m);
            }
            const contractorRows = await contractorPerformance(ctx.orgId, scores.map(toEntry), vendors, lists, st.contractorWeights);
            return { managers: [...managers.values()].map((m) => ({ uid: m.uid, name: m.name, reviews: m.scores.length, projects: m.projects.size, average: Math.round(m.scores.reduce((a, v) => a + v, 0) / m.scores.length * 10) / 10, rating: RATING(m.scores.reduce((a, v) => a + v, 0) / m.scores.length), last: m.last })), contractors: contractorRows };
        }),
    ],
    'POST /api/org/prj/contractor-performance': [
        orgRoute('org.prj.contractor-performance', 'PRC.srm.view', async (ctx) => {
            requirePrj(ctx);
            const [scores, vendors, lists, st] = await Promise.all([runQuery({ from: [{ collectionId: 'prj_entries' }], where: fieldEq('type', 'contractorScore') }, root(ctx.orgId)), vendorsMap(ctx.orgId), prjLists(), settingsOf(ctx.orgId)]);
            const rows = await contractorPerformance(ctx.orgId, scores.map(toEntry), vendors, lists, st.contractorWeights);
            const v = str(ctx.body.vendor);
            return { contractors: v ? rows.filter((r) => r.vendor === v) : rows };
        }),
    ],

    // ----- Project status: charter approval, phase gates, hold, cancel, restore -----
    'POST /api/org/prj/action': [
        orgRoute('org.prj.action', 'PRJ.view', async (ctx) => {
            requirePrj(ctx);
            const { path, doc } = await loadProject(ctx, str(ctx.body.id));
            const d = doc.data;
            const view = await projectView(ctx, doc);
            const c = view.can;
            const act = str(ctx.body.action);
            const s = str(d.status), phase = str(d.phase), now = nowIso();
            let note = '', override = false;
            const save = (fields: Obj, a: string, nt = '') => commit(ctx, path, doc, { ...d, ...fields }, a, nt, override);
            const need = (f: { ok: boolean; override: boolean }, why: string) => { if (!f.ok) throw new HttpError(403, why); override = f.override; if (override) bypass(ctx, `prj.project.${act}`); };
            const label = `${doc.id} ${str(d.name)}`;
            if (act === 'approve_gate' || act === 'return_gate' || act === 'reject') {
                need(c.decide, c.decide.why || 'Gates are decided by a Project Sponsor at this cost center who does not manage the project.');
                if (act !== 'approve_gate') {
                    note = reasonOf(ctx.body, 'Say what must change');
                    if (s === 'charter_approval') await save(act === 'reject' ? { status: 'rejected', charterApproval: { ...o(d.charterApproval), closed: 'rejected', note } } : { status: 'draft', charterApproval: null, returnReason: note }, act === 'reject' ? 'charter rejected' : 'charter returned', note);
                    else await save({ status: 'active', gate: null, returnReason: note }, 'gate returned', note);
                } else {
                    confirmed(ctx.body, 'Confirm you reviewed the evidence and agree the project moves on.');
                    note = str(ctx.body.note).slice(0, 400);
                    if (s === 'charter_approval') {
                        const ap = o(d.charterApproval);
                        const step = pendingStep(ap)!;
                        const steps = objs(ap.steps).map((x) => (x === step ? { ...x, status: 'approved', by: ctx.uid, byName: nameOf(ctx), at: now, note, override } : x));
                        const done = steps.every((x) => str(x.status) === 'approved');
                        await save({ charterApproval: { ...ap, steps } as Plain, ...(done ? { status: 'active', phaseDates: { initiation: { start: today() } } } : {}) }, done ? 'charter and budget approved: project active' : `approved ${str(step.level)} (${str(step.positionTitle)})`, note);
                    } else {
                        const g = o(d.gate), live = written(d), gone = live?.controls.find((k) => k.id === str(g.control)), kept: Plan | null = live && gone ? { ...live, controls: live.controls.map((k) => (k === gone ? { ...k, done: { at: now, byName: nameOf(ctx), note } } : k)) } : null, after = kept ? nextCheck(kept) : null, to = kept ? after?.check ?? 'closed' : str(g.to);
                        if (kept && to === 'closed') { const open = kept.phases.filter((f) => f.id !== str(g.planPhase) && f.status !== 'closed'); if (open.length) throw new HttpError(409, `Close ${open.map((f) => f.name).join(', ')} first.`); kept.phases = kept.phases.map((f) => (f.status === 'closed' ? f : { ...f, status: 'closed', closing: null, closedAt: now, closedByName: nameOf(ctx) })); }
                        const planned: Obj = kept ? { plan: kept as unknown as Plain, planPhase: after?.phase ?? str(g.planPhase) } : {};
                        const pd = o(d.phaseDates);
                        const passed = { ...g, decidedBy: ctx.uid, decidedByName: nameOf(ctx), decidedAt: now, note, override };
                        const summary = { committed: view.budget.committed, actual: view.budget.actual, percent: view.evm?.percentComplete ?? 0, spi: view.evm?.spi ?? null, cpi: view.evm?.cpi ?? null, ltifr: view.hse.ltifr, openNcr: view.quality.ncrOpen };
                        if (to === 'closed') {
                            await save({ ...planned, status: 'closed', gate: null, gates: [...objs(d.gates), passed], phaseDates: { ...pd, [phase]: { ...o(pd[phase]), end: today() } }, closedAt: now, summary }, 'project closed after close-out', note);
                            await mirror(ctx, d, { stage: 'acceptance', status: 'closed', prjPhase: 'closeout', prjStatus: 'closed', note: 'project closed; acquisition complete' });
                        } else {
                            await save({ ...planned, phase: to, status: 'active', gate: null, gates: [...objs(d.gates), passed], returnReason: '', phaseDates: { ...pd, [phase]: { ...o(pd[phase]), end: today() }, [to]: { start: today() } }, summary }, `gate passed: now ${to}`, note);
                            await mirror(ctx, d, { stage: AST_STAGE_OF_PHASE[to as keyof typeof AST_STAGE_OF_PHASE], prjPhase: to, prjStatus: 'active', note: `phase ${to}` });
                        }
                    }
                }
            } else if (act === 'request_gate') {
                need(c.requestGate, 'Gates are requested by the project manager.');
                const live = written(d), at = live ? view.steps.find((x) => x.control === str(ctx.body.control)) ?? view.steps.find((x) => x.phase === str(d.planPhase)) ?? view.steps[0] : null;
                if (live && !at) throw new HttpError(409, 'Every step of this project is closed.');
                if (!live && d.planNeeded === true) throw new HttpError(409, 'Send the phase plan for approval first.');
                const missing = (at?.checks ?? view.checks).filter((x) => x.required && !x.ok), from = at?.check ?? phase;
                if (missing.length && !bypass(ctx, 'prj.gate.readiness')) throw new HttpError(409, `Not ready: ${missing.map((x) => x.label).join('; ')}.`);
                if (missing.length) override = true;
                confirmed(ctx.body, 'Confirm the phase is complete and the evidence is in MEMS.');
                note = str(ctx.body.note).slice(0, 400);
                const to = live ? nextCheck(live, at!.control)?.check ?? 'closed' : phaseAfter(asMethod(d.method), phase) ?? 'closed';
                await save({ status: 'gate_review', gate: { from, to, control: at?.control ?? '', planPhase: at?.phase ?? '', phaseName: at?.phaseName ?? '', stepName: at?.name ?? '', requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: now, note, atVersion: n(d.version), checks: (at?.checks ?? view.checks) as unknown as Plain } }, `asked to close ${CHECKS[from as CheckKey] ?? from}${at ? ` in ${at.phaseName}` : ''}`, note);
            } else if (act === 'withdraw_gate') {
                need(c.withdrawGate, 'Only the person who requested the gate can withdraw it.');
                await save({ status: 'active', gate: null }, 'gate request withdrawn');
            } else if (act === 'hold' || act === 'resume' || act === 'cancel') {
                need(act === 'hold' ? c.hold : act === 'resume' ? c.resume : c.cancel, 'Holding, resuming or cancelling needs a Project Sponsor at this cost center.');
                note = reasonOf(ctx.body, 'Give the reason');
                await save({ status: act === 'hold' ? 'on_hold' : act === 'resume' ? 'active' : 'cancelled', gate: null }, act === 'hold' ? 'put on hold' : act === 'resume' ? 'resumed' : 'cancelled', note);
                if (act === 'cancel') await mirror(ctx, d, { status: 'cancelled', prjStatus: 'cancelled', note: `project cancelled: ${note}` });
            } else if (act === 'request_restore') {
                need(c.requestRestore, 'Going back to an older version needs the Project Restore right and a place on the team.');
                const version = Number(ctx.body.version), target = str(ctx.body.phase);
                if (!Number.isInteger(version) || version < 1 || version >= n(d.version)) throw new HttpError(400, 'Choose an older version.');
                if (phaseIndex(target) < 0 || phaseIndex(target) > phaseIndex(phase)) throw new HttpError(400, 'Choose a phase up to the current one.');
                if (!(await getDoc(`${path}/versions/${String(version).padStart(6, '0')}`))) throw new HttpError(404, 'Version not found.');
                note = reasonOf(ctx.body, 'Give the reason for going back');
                confirmed(ctx.body, 'Confirm the charter, WBS and schedule will be replaced by the older version once approved; register entries are kept.');
                await save({ status: 'restore_pending', restore: { version, phase: target, requestedBy: ctx.uid, requestedByName: nameOf(ctx), requestedAt: now, reason: note } }, `requested restore of version ${version}, restart at ${target}`, note);
            } else if (act === 'withdraw_restore') {
                need(c.withdrawRestore, 'Only the person who requested the restore can withdraw it.');
                await save({ status: 'active', restore: null }, 'restore withdrawn');
            } else if (act === 'approve_restore' || act === 'decline_restore') {
                need(c.decideRestore, 'A Project Sponsor who did not request it decides the restore.');
                const r = o(d.restore);
                if (act === 'decline_restore') { note = reasonOf(ctx.body, 'Give the reason'); await save({ status: 'active', restore: null }, 'restore declined', note); }
                else {
                    confirmed(ctx.body, 'Confirm the project goes back to the older version.');
                    const v = await getDoc(`${path}/versions/${String(n(r.version)).padStart(6, '0')}`);
                    if (!v) throw new HttpError(404, 'The version no longer exists.');
                    const snap = o(v.data.snapshot);
                    const target = str(r.phase);
                    const pd = o(d.phaseDates), kept: Obj = {};
                    for (const k of PRJ_PHASES) if (phaseIndex(k) < phaseIndex(target) && pd[k]) kept[k] = pd[k];
                    kept[target] = { start: today() };
                    const old = written(snap), step2 = old ? nextCheck(old) : null;
                    await save({ ...(isObj(d.plan) || old ? { plan: (old ? { ...old, rev: (written(d)?.rev ?? 0) + 1 } : null) as unknown as Plain, planPhase: step2?.phase ?? '' } : {}), charter: snap.charter ?? d.charter, wbs: snap.wbs ?? d.wbs, schedule: snap.schedule ?? d.schedule, phase: step2?.check ?? target, status: 'active', restore: null, phaseDates: kept, restores: [...objs(d.restores), { ...r, approvedBy: ctx.uid, approvedByName: nameOf(ctx), approvedAt: now }] },
                        `restored version ${n(r.version)}; restarted at ${target}`, str(ctx.body.note));
                    await mirror(ctx, d, { stage: AST_STAGE_OF_PHASE[target as keyof typeof AST_STAGE_OF_PHASE], prjPhase: target, note: `restored to phase ${target}` });
                }
            } else throw new HttpError(400, 'Unknown action.');
            await record(ctx, `project.${act}`, label, note, override);
            return { ok: true };
        }),
    ],
};

async function contractorPerformance(orgId: string, scores: Entry[], vendors: Map<string, string>, lists: PrjLists, weights: Record<string, number>) {
    const { contractorScorePct } = await import('./prjModel');
    const byVendor = new Map<string, { vendor: string; name: string; scores: number[]; projects: Set<string> }>();
    const contractCache = new Map<string, Entry | null>();
    for (const s of scores.filter((x) => x.status === 'confirmed')) {
        const key = `${s.projectId}__${str(s.data.contract)}`;
        if (!contractCache.has(key)) { const c = await getDoc(`${root(orgId)}/prj_entries/${key}`); contractCache.set(key, c ? toEntry(c) : null); }
        const con = contractCache.get(key);
        const vendor = str(con?.data.vendor);
        if (!vendor) continue;
        const row = byVendor.get(vendor) ?? { vendor, name: vendors.get(vendor) ?? vendor, scores: [], projects: new Set() };
        row.scores.push(contractorScorePct(o(s.data.scores), lists, weights)); row.projects.add(s.projectId);
        byVendor.set(vendor, row);
    }
    return [...byVendor.values()].map((r) => { const avg = r.scores.reduce((a, v) => a + v, 0) / r.scores.length; return { vendor: r.vendor, name: r.name, reviews: r.scores.length, projects: r.projects.size, average: Math.round(avg * 10) / 10, rating: RATING(avg) }; });
}
