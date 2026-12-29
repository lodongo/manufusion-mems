import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record, orgUsers } from './org';
import { bypass } from './testModeCore';
import { isTest, solo, testMark } from './testRecords';
import { can } from './procurementSetup';
import { allowedAt } from './scopeGuard';
import { allowedNodeIds, nextOrgCounter } from './positions';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, holdsStep, myPositions, type Step } from './purchaseOrders';
import { chainOf, commit, fxRate, leOf, unitsOf, type Unit, type Write } from './finCore';
import { headOf, nameOfUser, requireProjects } from './prjIdeas';
import { IDEA_ID, cleanIdea, sizeOf } from '../src/shared/projectIdeas';
import { phaseMoney, readPlan, readRough, sharePct } from '../src/shared/projectPlan';
import {
    DEFAULT_BUDGET_RULES, EARLY, KINDS, REF, ROOT, STEP_LABEL, addUnbudgeted, allocate, allocatedTo, bestSource, closeRows, closeYear, divide, earlyQuarter, earlyYear, emptyBudget, hold, inBudget, netOf, nodeView, quarterOf, r2, readBudgetRules, releasedTo, revise, setTotal, shift, sum, under, upward, yearLabel, yearOf,
    type Budget, type BudgetRules, type CloseRow, type Kind, type Level, type ProjectRef, type Side, type StepKey, type TotalChange,
} from '../src/shared/projectBudget';
import { byWeight, phaseYears, readAmounts, sameAmounts, totalOf, wholeBudget, type Amounts, type Board, type BoardPeriod, type BoardProject } from '../src/shared/budgetReview';

// ---------------------------------------------------------------------------
// The yearly project budget, from the organization down to the project cost centers, and what each project gets.
//
//   organizations/{org}/prj_budgets/{FY2026}                       the approved budget of a year: levels, projects, money kept
//   organizations/{org}/prj_budgets/{FY2026}/versions/{REF}        the budget as each request left it
//   organizations/{org}/prj_budget_requests/{SHF_2026_000001}      every change: its own number, its own path, its approvals
//   organizations/{org}/prj_settings/budget                        first month of the year, year end rule, suggested reserve
//
// The budget is never edited. It changes only when the last approver of a request agrees, in one write with the request.
// The person who asks never decides, and nobody decides two steps. Budgets made while testing are kept apart (TEST_FY2026).
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const root = (orgId: string) => `organizations/${orgId}`;
const day = () => nowIso().slice(0, 10);
const budgetPath = (orgId: string, fy: number, test: boolean) => `${root(orgId)}/prj_budgets/${test ? 'TEST_' : ''}FY${fy}`;
const reqPath = (orgId: string, id: string) => `${root(orgId)}/prj_budget_requests/${id}`;
const rulesPath = (orgId: string) => `${root(orgId)}/prj_settings/budget`;
const PRJ_ID = /^PRJ_\d{4}_\d{6}$/;
const fmt = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
const orgCur = (ctx: OrgContext) => (str(ctx.org.data.currencyCode) || 'USD').toUpperCase();
/** A rule that refuses becomes an answer the person can act on. */
const run = <T,>(fn: () => T, status = 409): T => { try { return fn(); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(status, e instanceof Error ? e.message : 'Check the details.'); } };
const reason = (v: unknown, what: string) => { const r = str(v).trim(); if (r.length < 10 || r.length > 1000) throw new HttpError(400, `${what}, in at least 10 characters.`); return r; };
const sure = (b: Obj, what: string) => { if (b.confirm !== true) throw new HttpError(400, `Confirm that ${what}.`); };

export async function budgetRules(orgId: string): Promise<{ rules: BudgetRules; version: number }> {
    const d = (await getDoc(rulesPath(orgId)))?.data; let rules = DEFAULT_BUDGET_RULES;
    if (d) try { rules = readBudgetRules(d.rules); } catch { /* the defaults stand */ }
    return { rules, version: n(d?.version) };
}

// ----- Levels -----

const BUDGET_LEVELS = new Set(['group', 'legal_entity', 'site', 'department', 'cost_center']);
/** All organizational levels through the cost center, with their actual parents. */
export function levelsOf(units: Map<string, Unit>, orgName: string): Level[] {
    const live = Array.from(units.values()).filter((u) => BUDGET_LEVELS.has(u.level)), ids = new Set(live.map((u) => u.id));
    const up = (u: Unit) => chainOf(units, u.parentId).find((p) => ids.has(p.id))?.id ?? ROOT, rows: Level[] = [{ id: ROOT, code: '', name: orgName, parentId: '', leaf: false, depth: 0 }, ...live.map((u) => ({ id: u.id, code: u.code, name: u.name, parentId: up(u), leaf: false, depth: 0, inactive: u.status === 'inactive' }))];
    for (const l of rows) { const line = upward(rows, l.id); l.leaf = !rows.some((x) => x.parentId === l.id); l.depth = line.length - 1; l.inactive = line.some((id) => rows.find((x) => x.id === id)?.inactive); }
    const out: Level[] = [], walk = (id: string) => { const l = rows.find((x) => x.id === id); if (l && !out.includes(l)) { out.push(l); rows.filter((x) => x.parentId === id).sort((a, b) => a.code.localeCompare(b.code)).forEach((x) => walk(x.id)); } };
    walk(ROOT);
    return out;
}
export const homeOf = (units: Map<string, Unit>, nodeId: string) => chainOf(units, nodeId).find((u) => u.status !== 'inactive' && BUDGET_LEVELS.has(u.level))?.id ?? ROOT;
/** Use the deepest divided level on this project's path; keep an existing allocation at its recorded level. */
export function budgetNodeOf(units: Map<string, Unit>, nodeId: string, b: Budget, project = ''): string {
    if (project && b.allocs[project]) return b.allocs[project].nodeId;
    const levels = levelsOf(units, ''), line = chainOf(units, nodeId).filter((u) => levels.some((l) => l.id === u.id)).map((u) => u.id).reverse();
    let parent = ROOT;
    for (const id of line) {
        const children = levels.filter((l) => l.parentId === parent);
        if (!children.some((l) => Object.prototype.hasOwnProperty.call(b.nodes, l.id))) break;
        parent = id;
        if (!Object.prototype.hasOwnProperty.call(b.nodes, id)) break;
    }
    return parent;
}
/** Money of this year that a cost center's level has free, in the currency of the organization. Null when there is no budget. */
export async function roomFor(orgId: string, nodeId: string, test: boolean): Promise<{ level: string; currency: string; free: number; rate: number } | null> {
    const [units, books, { rules }, org] = await Promise.all([unitsOf(orgId), booksOf(orgId, test), budgetRules(orgId), getDoc(root(orgId))]), b = books.list.find((x) => x.fy === yearOf(day(), rules.startMonth) && !x.closed), levels = levelsOf(units, str(org?.data.name)), cur = str(org?.data.currencyCode);
    if (!b) return null;
    const id = budgetNodeOf(units, nodeId, b);
    const rate = b.currency === cur ? 1 : b.rates[cur] || 0;
    return { level: levels.find((l) => l.id === id)?.name ?? '', currency: b.currency, free: nodeView(b, levels, id).free, rate };
}
const orgName = (ctx: OrgContext) => str(ctx.org.data.name) || 'Organization';

// ----- The budgets -----

const toBudget = (d: Obj): Budget => ({ fy: n(d.fy), currency: str(d.currency), startMonth: n(d.startMonth) || 1, rates: o(d.rates) as Record<string, number>, nodes: o(d.nodes) as unknown as Budget['nodes'], allocs: o(d.allocs) as unknown as Budget['allocs'], holds: o(d.holds) as unknown as Budget['holds'], closed: d.closed === true });
interface Books { list: Budget[]; docs: Map<number, Doc> }
export async function booksOf(orgId: string, test: boolean): Promise<Books> {
    const docs = (await listDocs(`${root(orgId)}/prj_budgets`)).filter((d) => d.id.startsWith('TEST_') === test);
    return { list: docs.map((d) => toBudget(d.data)).sort((a, b) => a.fy - b.fy), docs: new Map(docs.map((d) => [n(d.data.fy), d])) };
}
function budgetWrites(ctx: OrgContext, books: Books, next: Budget[], ref: string, test: boolean): Write[] {
    const at = nowIso(), by = { by: ctx.uid, byName: nameOfUser(ctx.me), at };
    return next.flatMap((b) => {
        const prior = books.docs.get(b.fy), path = budgetPath(ctx.orgId, b.fy, test), version = n(prior?.data.version) + 1, fields = { ...b, version, updatedAt: at, lastRequest: ref, ...(test ? { testRecord: true } : {}), history: [...objs(prior?.data.history), { ...by, ref, version }].slice(-300) } as unknown as Write['fields'];
        const { history: _h, ...snap } = fields as Obj;
        return [prior ? { path, fields, updateTime: prior.updateTime } : { path, fields, exists: false }, { path: `${path}/versions/${ref}_${version}`, fields: { ...by, ref, version, snapshot: snap } as Write['fields'], exists: false }] as Write[];
    });
}

// ----- What projects used, and what they may still commit -----

export interface Used { committed: number; spent: number; paid: number; invoiced: number; forecast: number; working: number; pending: number }
/** What each project committed and spent, from its contracts, orders and costs. */
export async function usedBy(orgId: string, projects: Doc[]): Promise<Record<string, Used>> {
    const [{ projectBudget }, { orderSums }] = await Promise.all([import('./prj'), import('./investmentPurchases')]), sums = await orderSums(orgId), out: Record<string, Used> = {};
    await Promise.all(projects.map(async (p) => { const v = await projectBudget(orgId, p), s = sums[p.id] ?? { received: 0, invoiced: 0, waiting: 0 }; out[p.id] = { committed: r2(v.committed + v.otherActual), spent: r2(Math.max(v.actual, v.otherActual + s.received)), paid: v.paid, invoiced: s.invoiced, forecast: v.forecast, working: r2(v.base + v.added), pending: r2(s.waiting + v.pendingContracts) }; }));
    return out;
}
export interface Funding { funded: boolean; allocated: number; released: number; /** Later quarters of this year. */ laterThisYear: number; nextYear: number; years: Array<{ fy: number; label: string; quarters: number[]; net: number; ahead: number; carriedIn: number; phases?: Record<string, number>; phaseMoved: boolean }>; plan: Array<{ fy: number; quarters: number[]; phases?: Record<string, number> }>; phaseNames: Record<string, string>; quarter: number; fy: number }
/** The budget of one project: all years, and what is released by today. */
export async function fundingOf(orgId: string, p: Doc): Promise<Funding> {
    const [{ list }, { rules }] = await Promise.all([booksOf(orgId, isTest(p.data)), budgetRules(orgId)]), t = day(), fy = yearOf(t, rules.startMonth), quarter = quarterOf(t, rules.startMonth), mine = list.filter((b) => b.allocs[p.id]), now = mine.find((b) => b.fy === fy)?.allocs[p.id], next = mine.find((b) => b.fy === fy + 1)?.allocs[p.id];
    const src = o(p.data.source), phaseRef: Target = { doc: p, kind: 'project', full: n(o(p.data.budget).base), ref: { key: p.id, nodeId: '', ideaId: str(src.kind) === 'idea' && IDEA_ID.test(str(src.id)) ? str(src.id) : '', projectId: p.id, name: str(p.data.name), currency: str(p.data.currency) } }, phaseNames = Object.fromEntries((await fundingPhases(orgId, phaseRef)).map((phase) => [phase.id, phase.name]));
    return { funded: mine.length > 0, allocated: allocatedTo(list, p.id), released: releasedTo(list, p.id, t), laterThisYear: now ? sum(now.quarters.slice(quarter)) : 0, nextYear: next ? Math.max(0, netOf(next)) : 0, fy, quarter, phaseNames,
        years: mine.map((b) => { const a = b.allocs[p.id], phases = a.phases; return { fy: b.fy, label: yearLabel(b.fy, b.startMonth), quarters: a.quarters, net: netOf(a), ahead: a.ahead, carriedIn: a.carriedIn, phases, phaseMoved: !!phases && (a.ahead < 0 || a.carriedOut > 0 || a.returned > 0 || r2(sum(Object.values(phases)) - netOf(a)) > 0) }; }), plan: (objs(o(p.data.funding).plan) as unknown as Funding['plan']).filter((x) => !mine.some((b) => b.fy === n(x.fy))) };
}
export const NOT_FUNDED = 'This project has no budget allocated yet, so nothing new can be bought. Ask for it in Projects › Budget.';

/** Money kept for an idea that will not go on returns to its level. What early work already used stays. */
export async function releaseHolds(ctx: OrgContext, ideaId: string, test: boolean): Promise<void> {
    const books = await booksOf(ctx.orgId, test), next = books.list.filter((b) => Object.entries(b.holds).some(([k, h]) => h.ideaId === ideaId && !k.startsWith('ERL')));
    if (!next.length) return;
    await commit(budgetWrites(ctx, books, next.map((b) => ({ ...b, holds: Object.fromEntries(Object.entries(b.holds).filter(([k, h]) => h.ideaId !== ideaId || k.startsWith('ERL'))) })), `${ideaId}_ENDED`, test));
    await record(ctx, 'org.prj.budget.hold_returned', ideaId, 'The money kept for this idea returned to its level');
}

// ----- Who -----

const VIEW = ['PRJ.budget.view', 'PRJ.budget.manage', 'PRJ.budget.approve', 'PRJ.finance'];
const canTestBudget = (ctx: Pick<OrgContext, 'role' | 'testMode'>) => ctx.role === 'org_super_admin' && ctx.testMode === true;
const at = async (ctx: OrgContext, perm: string, node: string) => can(ctx, perm) && (node === ROOT || !node || (await allowedAt(ctx, [perm], node, 'write')));
/** The person configured as all-projects lead for the whole organization may prepare divisions and funding. */
async function organizationProjectLead(ctx: OrgContext, uid = ctx.uid): Promise<boolean> {
    const { rules } = await (await import('./prjIdeas')).ideaRules(ctx.orgId);
    if (!rules.team.leads.some((l) => l.nodeId === ROOT)) return false;
    return ((await (await import('./prjPeople')).leadOf(ctx.orgId, ROOT, rules))?.uids ?? []).includes(uid);
}
/** The levels whose money this person sees: those in their part of the organization. */
async function seenLevels(ctx: OrgContext, units: Map<string, Unit>, levels: Level[], lead?: boolean): Promise<Set<string>> {
    if (lead ?? await organizationProjectLead(ctx)) return new Set(levels.map((l) => l.id));
    if (!VIEW.some((p) => can(ctx, p))) return new Set();
    const scope = ctx.role === 'org_super_admin' ? 'all' as const : await allowedNodeIds(ctx.orgId, ctx.me, true);
    if (scope === 'all') return new Set(levels.map((l) => l.id));
    const tops = Array.from(units.values()).filter((u) => u.status !== 'inactive' && !units.has(u.parentId)), out = new Set(levels.filter((l) => scope.has(l.id)).map((l) => l.id));
    if (tops.length && tops.every((u) => scope.has(u.id))) for (const l of levels) out.add(l.id);
    return out;
}
const onProject = (uid: string, d: Obj) => [str(o(d.manager).uid), str(o(d.sponsor).uid), str(o(d.owner).uid), ...objs(d.team).map((t) => str(t.uid))].includes(uid);

interface ReqStep { key: StepKey; label: string; status: 'pending' | 'approved'; uids?: string[]; perm?: string; nodeId?: string; level?: string; positionCode?: string; positionTitle?: string; delegates?: unknown; by?: string; byName?: string; at?: string; note?: string; [k: string]: unknown }
const stepsOf = (d: Obj) => objs(d.steps) as unknown as ReqStep[];
export const pendingBudgetStep = (d: Obj) => (str(d.status) === 'open' ? stepsOf(d).find((s) => s.status === 'pending') ?? null : null);
/** Whether this person takes the open step. The same rule for the screen, the to-do list and the server. */
export function budgetTurn(ctx: Pick<OrgContext, 'uid' | 'me' | 'role' | 'testMode'>, d: Obj, here: boolean): { ok: boolean; why: string; override: boolean } {
    const s = pendingBudgetStep(d);
    if (!s) return { ok: false, why: '', override: false };
    const early = [str(d.createdBy), ...stepsOf(d).map((x) => str(x.by))].filter(Boolean), mine = s.key === 'level' ? here && holdsStep(ctx as OrgContext, s as unknown as Step, n(d.amount)) : s.uids?.length ? s.uids.includes(ctx.uid) : here;
    if (mine && !early.includes(ctx.uid)) return { ok: true, why: '', override: false };
    if (canTestBudget(ctx) && solo(ctx, d)) return { ok: true, why: '', override: true };
    return { ok: false, override: false, why: early.includes(ctx.uid) ? 'You asked for this or decided an earlier step, so someone else decides now.' : `Waits for ${s.key === 'level' ? s.positionTitle : s.label.toLowerCase()}.` };
}
export const stepHere = (ctx: OrgContext, d: Obj) => { const s = pendingBudgetStep(d); return s?.perm ? at(ctx, s.perm, str(s.nodeId)) : Promise.resolve(false); };
const PERM: Record<StepKey, string> = { budget: 'PRJ.budget.manage', giver: 'PRJ.budget.manage', need: '', head: '', assets: 'AST.disposal.manage', finance: 'PRJ.finance', level: 'PRJ.budget.approve' };

export async function levelSteps(ctx: OrgContext, creatorUid: string, amount: number, leId: string | undefined, node: string, alone: boolean, perm = PERM.level): Promise<ReqStep[]> {
    const who = (await orgUsers(ctx.orgId)).find((u) => u.id === creatorUid) ?? null, r = await approvalRoute(ctx.orgId, who, Math.max(amount, 0.01), await getAuthority(ctx.orgId, leId), alone);
    if (r.problems.length && !alone) throw new HttpError(409, r.problems.join(' '));
    if (r.problems.length) bypass(ctx, 'prj.budget.authority_route');
    if (!r.steps.length) throw new HttpError(409, 'The chart of authority has no approval level for this amount. Ask its administrator to set the limits.');
    return r.steps.map((s) => ({ ...s, key: 'level' as const, label: s.positionTitle, perm, nodeId: node, status: 'pending' as const }));
}

// ----- What a request asks for -----

interface Target { ref: ProjectRef; doc: Doc; kind: 'project' | 'idea'; full: number }
interface FundingPhase { id: string; name: string; amount: number; start: string; finish: string }
type FundingYear = { fy: number; quarters: number[]; phases?: Record<string, number> };
/** Phase limits come from the approved plan or, before the project opens, its approved business case. */
async function fundingPhases(orgId: string, g: Target, source?: Doc | null): Promise<FundingPhase[]> {
    if (g.kind === 'project' && isObj(g.doc.data.plan)) {
        const plan = readPlan(g.doc.data.plan), phases = plan.phases.map((p) => ({ id: p.id, name: p.name, amount: phaseMoney(plan, p.id), start: p.start, finish: p.end })).filter((p) => p.amount > 0);
        if (phases.length) return phases;
    }
    const idea = g.kind === 'idea' ? g.doc : source === undefined && g.ref.ideaId ? await getDoc(`${root(orgId)}/prj_ideas/${g.ref.ideaId}`) : source;
    const rough = readRough(o(idea?.data.case).phases); if (!rough.length) { const c = g.kind === 'idea' ? o(g.doc.data.case) : o(g.doc.data.charter); return g.full > 0 ? [{ id: 'F1', name: 'Whole project', amount: g.full, start: str(c.start), finish: str(c.finish) }] : []; }
    const amounts = sharePct(g.full, rough.map((p) => p.pct));
    return rough.map((p, i) => ({ id: `F${i + 1}`, name: p.name, amount: amounts[i], start: p.start, finish: p.finish }));
}
const pendingPlan = (g: Target, books: Books): FundingYear[] => (objs(o(g.doc.data.funding).plan) as unknown as FundingYear[]).filter((y) => !books.list.some((b) => b.fy === n(y.fy) && !!b.allocs[g.ref.key]));
async function target(ctx: OrgContext, id: string, units: Map<string, Unit>, test: boolean): Promise<Target> {
    const kind = PRJ_ID.test(id) ? 'project' : IDEA_ID.test(id) ? 'idea' : null, doc = kind ? await getDoc(`${root(ctx.orgId)}/${kind === 'project' ? 'prj_projects' : 'prj_ideas'}/${id}`) : null;
    if (!kind || !doc) throw new HttpError(404, 'Choose a project.');
    const d = doc.data;
    if (isTest(d) !== test) throw new HttpError(409, test ? 'A test request is for test projects only.' : 'This project is a test. Use the test budget.');
    const src = o(d.source), b = o(d.budget);
    let full = n(b.total);
    if (kind === 'project') { const { projectBudget } = await import('./prj'), v = await projectBudget(ctx.orgId, doc); full = r2(v.base + v.added); }
    return { doc, kind, full, ref: { key: id, nodeId: homeOf(units, str(d.nodeId)), ideaId: kind === 'idea' ? id : str(src.kind) === 'idea' ? str(src.id) : '', projectId: kind === 'project' ? id : '', name: str(d.name) || str(d.title), currency: str(d.currency) } };
}
const closedYears = (books: Books) => books.list.filter((b) => b.closed).map((b) => b.fy);
/** What each phase was given before, over all years. A budget from before the phases is shared by their size. */
function givenByPhase(books: Books, key: string, phases: FundingPhase[], only?: number): Amounts {
    const out: Amounts = Object.fromEntries(phases.map((p) => [p.id, 0]));
    for (const b of books.list) { const a = b.allocs[key]; if (!a || (only !== undefined && b.fy !== only)) continue; const known = phases.map((p) => ({ id: p.id, weight: n(a.phases?.[p.id]) })), part = byWeight(netOf(a), known.some((x) => x.weight > 0) ? known : phases.map((p) => ({ id: p.id, weight: p.amount }))); for (const [k, v] of Object.entries(part)) out[k] = r2((out[k] ?? 0) + v); }
    return out;
}
const phasesWith = (books: Books, g: Target, phases: FundingPhase[]) => { const had = givenByPhase(books, g.ref.key, phases); return phases.map((p) => ({ ...p, allocated: had[p.id] ?? 0 })); };
/** A project asks for everything it still needs. Only an answer to a returned request may say other amounts. */
async function wholeRequest(ctx: OrgContext, x: Obj, test: boolean, answer: boolean): Promise<Obj> {
    const [units, books] = await Promise.all([unitsOf(ctx.orgId), booksOf(ctx.orgId, test)]), many = Array.isArray(x.projects);
    const one = async (v: Obj): Promise<Obj> => {
        if (Array.isArray(v.years) && v.years.length) return v;
        const g = await target(ctx, str(v.id), units, test), phases = phasesWith(books, g, await fundingPhases(ctx.orgId, g)), need = r2(g.full - allocatedTo(books.list, g.ref.key));
        if (!(need > 0)) throw new HttpError(409, `The whole budget of ${g.ref.name} is given already.`);
        return { id: str(v.id), phases: answer && isObj(v.phases) ? run(() => readAmounts(v.phases, phases), 400) : wholeBudget(need, phases) };
    };
    return many ? { projects: await Promise.all(objs(x.projects).map(one)) } : one(x);
}
/** The amounts by phase of every project in a request, also of one that was made year by year. */
const askedOf = (x: Obj): Array<{ id: string; phases: Amounts | null; total: number }> => (Array.isArray(x.projects) ? objs(x.projects) : [x]).map((v) => { if (isObj(v.phases)) return { id: str(v.id), phases: v.phases as Amounts, total: totalOf(v.phases as Amounts) }; const years = objs(v.years), total = sum(years.flatMap((y) => (Array.isArray(y.quarters) ? y.quarters : []).map(n))), out: Amounts = {}; for (const y of years) for (const [k, a] of Object.entries(o(y.phases))) out[k] = r2((out[k] ?? 0) + n(a)); return { id: str(v.id), phases: total > 0 && Math.abs(totalOf(out) - total) < 0.01 ? out : null, total }; });
/** Ordered money of a project by phase, from its purchase orders. */
async function orderedByPhase(ctx: OrgContext, p: Doc): Promise<Amounts> {
    if (!isObj(p.data.plan)) return {};
    const [{ purchases, usedMoney }, { homeOf: home }] = await Promise.all([import('./prjTrail'), import('./prjPlan')]), used = usedMoney((await purchases(ctx.orgId, str(p.data.currency), (id) => id === p.id, isTest(p.data))).filter((x) => x.orderId), home(readPlan(p.data.plan))), out: Amounts = {};
    for (const [k, v] of Object.entries(used)) { const f = k.split('|')[1]; if (f) out[f] = r2((out[f] ?? 0) + v); }
    return out;
}
/** What cannot be taken from a year: orders that no other year pays for. */
async function floorsOf(ctx: OrgContext, books: Books, p: Doc, phases: FundingPhase[], fy: number): Promise<{ phases: Amounts; total: number; now: Amounts }> {
    const [ordered, used] = await Promise.all([orderedByPhase(ctx, p), usedBy(ctx.orgId, [p])]), now = givenByPhase(books, p.id, phases, fy), all = givenByPhase(books, p.id, phases), u = used[p.id], a = books.list.find((b) => b.fy === fy)!.allocs[p.id], net = netOf(a);
    return { now, phases: Object.fromEntries(phases.map((f) => [f.id, r2(Math.max(0, Math.min(now[f.id] ?? 0, (ordered[f.id] ?? 0) - ((all[f.id] ?? 0) - (now[f.id] ?? 0)))))])), total: r2(Math.max(0, Math.min(net, u.committed + u.pending - (allocatedTo(books.list, p.id) - net)))) };
}
/** Everything a person needs to decide: the projects by phase, and the full budget of each year they draw on. */
async function boardOf(ctx: OrgContext, asks: Array<{ id: string; phases: Amounts | null; total: number }>, test: boolean, year: number | null, open: (node: string) => boolean): Promise<Board> {
    const [units, books, { rules }] = await Promise.all([unitsOf(ctx.orgId), booksOf(ctx.orgId, test), budgetRules(ctx.orgId)]), levels = levelsOf(units, orgName(ctx)), list = books.list.filter((b) => !b.closed && (year === null || b.fy === year)), ideas = new Set<string>(), projects: BoardProject[] = [], periods: BoardPeriod[] = [];
    for (const a of asks) {
        const g = await target(ctx, a.id, units, test), base = await fundingPhases(ctx.orgId, g), phases = phasesWith(books, g, base), had = allocatedTo(books.list, g.ref.key), need = Math.max(0, r2(g.full - had)), floor = year !== null ? await floorsOf(ctx, books, g.doc, base, year) : null; if (g.ref.ideaId) ideas.add(g.ref.ideaId);
        const asked = floor ? floor.now : a.phases ?? byWeight(a.total, phases.map((p) => ({ id: p.id, weight: Math.max(0, p.amount - p.allocated) || p.amount })));
        projects.push({ id: a.id, name: g.ref.name, unit: `${str(g.doc.data.nodeCode)} ${str(g.doc.data.nodeName)}`.trim(), currency: g.ref.currency, full: g.full, allocated: had, cap: floor ? r2(Math.max(totalOf(floor.now), g.full - (had - totalOf(floor.now)))) : Math.max(need, totalOf(asked)), floor: floor?.total ?? 0, phases: phases.map((p) => ({ id: p.id, name: p.name, start: p.start, finish: p.finish, approved: p.amount, allocated: p.allocated, asked: asked[p.id] ?? 0, floor: floor?.phases[p.id] ?? 0 })),
            homes: Object.fromEntries(list.map((b) => [b.fy, { node: budgetNodeOf(units, str(g.doc.data.nodeId), b, g.ref.key), rate: g.ref.currency === b.currency ? 1 : b.rates[g.ref.currency] > 0 ? b.rates[g.ref.currency] : null }])) });
    }
    for (const b of list) for (const node of new Set(projects.map((p) => p.homes[b.fy].node))) {
        const v = nodeView(b, levels, node), mine = Object.entries(b.allocs).filter(([, a]) => a.nodeId === node).map(([k, a]) => ({ key: k, name: a.name, amount: inBudget(b, sum(a.quarters) - a.returned, a.currency) })), here = year === null ? 0 : sum(mine.filter((x) => projects.some((p) => p.id === x.key)).map((x) => x.amount)), kept = sum(Object.values(b.holds).filter((h) => h.nodeId === node && ideas.has(h.ideaId)).map((h) => h.amount));
        periods.push({ fy: b.fy, label: yearLabel(b.fy, rules.startMonth), node, level: levels.find((l) => l.id === node)?.name ?? '', currency: b.currency, amount: v.amount, reserve: v.reserve, divided: v.divided, projects: r2(v.projects - here), held: r2(v.held - kept), free: r2(v.free + here + kept), others: open(node) ? mine.filter((x) => year === null || !projects.some((p) => p.id === x.key)).filter((x) => x.amount > 0).map(({ name, amount }) => ({ name, amount })).sort((x, y) => y.amount - x.amount).slice(0, 30) : [] });
    }
    return { startMonth: rules.startMonth, today: day(), closed: closedYears(books), year, projects, periods };
}
/** Who may change a budget that is given: whoever prepares or approves the budget of its level. */
const mayReview = async (ctx: OrgContext, node: string, test: boolean) => (test && canTestBudget(ctx)) || (await at(ctx, 'PRJ.budget.approve', node)) || (await at(ctx, 'PRJ.budget.manage', node));
/** `effects` follow the write. Each can be repeated without doing anything twice. */
type Extra = { effects?: Obj[]; writes?: Write[] };
/** Applies a request to the budgets. Called when it is raised, to refuse early, and again by its last approver. */
async function apply(ctx: OrgContext, d: Obj, ref: string, final: boolean, simulated?: Books): Promise<{ next: Budget[]; more: Extra; amount: number; amountText: string; node: string; leId?: string; facts: Obj }> {
    const test = isTest(d), kind = str(d.kind) as Kind, x = o(d.data), [units, books, { rules }] = await Promise.all([unitsOf(ctx.orgId), simulated ?? booksOf(ctx.orgId, test), budgetRules(ctx.orgId)]), levels = levelsOf(units, orgName(ctx)), t = day(), fy = n(d.fy) || yearOf(t, rules.startMonth), quarter = quarterOf(t, rules.startMonth), oc = orgCur(ctx);
    const book = (y: number) => { const b = books.list.find((v) => v.fy === y); if (!b) throw new HttpError(409, `There is no approved project budget for ${yearLabel(y, rules.startMonth)} yet.`); if (b.closed) throw new HttpError(409, `The budget of ${yearLabel(y, rules.startMonth)} is closed.`); return b; };
    const toOrg = (b: Budget, v: number) => run(() => (b.currency === oc ? v : r2(v * (b.rates[oc] > 0 ? b.rates[oc] : (() => { throw new Error(`Add the rate of ${oc} to the budget first.`); })()))));
    const level = (id: string) => { const l = levels.find((v) => v.id === id); if (!l) throw new HttpError(400, 'Choose a level of the organization.'); return l; };
    const done = (next: Budget[], amount: number, node: string, facts: Obj = {}, more: Extra = {}, leId?: string) => ({ next, more, amount: r2(amount), amountText: `${oc} ${fmt(amount)}`, node, leId, facts });
    const le = (nodeId: string) => leOf(units, nodeId)?.id;

    if (kind === 'total') {
        const now = yearOf(t, rules.startMonth); if (fy < now || fy > now + 10) throw new HttpError(400, 'Choose this year or a coming one.');
        const prior = books.list.find((b) => b.fy === fy) ?? emptyBudget(fy, str(x.currency), rules.startMonth); if (prior.closed) throw new HttpError(409, 'This year is closed.');
        const b = run(() => setTotal(prior, levels, x as unknown as TotalChange), 400);
        if (b.currency !== oc && !(b.rates[oc] > 0)) throw new HttpError(400, `Enter the rate of ${oc}.`);
        return done([b], toOrg(b, Math.abs(b.nodes[ROOT].amount - prior.nodes[ROOT].amount) || Math.abs(b.nodes[ROOT].reserve - prior.nodes[ROOT].reserve)), ROOT, { before: prior.nodes[ROOT].amount, after: b.nodes[ROOT].amount });
    }
    if (kind === 'division') {
        const prior = book(fy), id = str(x.level), b = run(() => divide(prior, levels, level(id).id, objs(x.rows) as never)), diff = levels.filter((l) => l.parentId === id).map((l) => (b.nodes[l.id]?.amount ?? 0) - (prior.nodes[l.id]?.amount ?? 0)), up = sum(diff.filter((v) => v > 0)), down = -sum(diff.filter((v) => v < 0));
        if (!up && !down && JSON.stringify(prior.nodes) === JSON.stringify(b.nodes)) throw new HttpError(400, 'Nothing has changed.');
        return done([b], toOrg(b, Math.max(up, down, 0.01)), id);
    }
    if (kind === 'allocation') {
        if (Array.isArray(x.projects)) {
            const projects = objs(x.projects), ids = projects.map((v) => str(v.id)), creator = str(d.createdBy), creatorDoc = await getDoc(`users/${creator}`);
            if (projects.length < 2 || projects.length > 30 || ids.some((id) => !id) || new Set(ids).size !== ids.length) throw new HttpError(400, 'Choose 2 to 30 different approved projects.');
            if (!(test && canTestBudget(ctx)) && !(await organizationProjectLead(ctx, creator)) && !(creator === ctx.uid && ctx.role === 'org_super_admin') && str(creatorDoc?.data.role) !== 'org_super_admin') throw new HttpError(403, 'The organization project lead prepares an allocation for several projects.');
            let working: Books = { list: [...books.list], docs: books.docs }, total = 0; const changed = new Map<number, Budget>(), writes: Write[] = [], effects: Obj[] = [], facts: Obj[] = [];
            for (const project of projects) {
                const part = await apply(ctx, { ...d, data: project }, ref, final, working);
                for (const b of part.next) changed.set(b.fy, b);
                working = { ...working, list: working.list.map((b) => changed.get(b.fy) ?? b) };
                total = r2(total + part.amount); writes.push(...(part.more.writes ?? [])); effects.push(...(part.more.effects ?? [])); facts.push({ id: str(project.id), ...part.facts });
            }
            return done([...changed.values()], total, ROOT, { name: `${projects.length} projects`, projects: facts }, { writes, effects });
        }
        const g = await target(ctx, str(x.id), units, test), byPhases = isObj(x.phases), spans = byPhases ? await fundingPhases(ctx.orgId, g) : [], made = byPhases ? phaseYears(spans, run(() => readAmounts(x.phases, spans), 400), rules.startMonth, t, closedYears(books)) : null;
        const entries = made ?? objs(x.years).map((y): FundingYear => ({ fy: n(y.fy), quarters: (Array.isArray(y.quarters) ? y.quarters : []).map(n), ...(isObj(y.phases) ? { phases: Object.fromEntries(Object.entries(y.phases).map(([k, v]) => [k, n(v)])) } : {}) })), clearPlans = made ? pendingPlan(g, books).map((y) => n(y.fy)).filter((fy) => !made.some((y) => y.fy === fy)) : (Array.isArray(x.clearPlans) ? x.clearPlans : []).map(n), rows = entries.filter((y) => sum(y.quarters) > 0).sort((a, b) => a.fy - b.fy), asked = sum(rows.map((y) => sum(y.quarters)));
        if (!rows.length && !clearPlans.length) throw new HttpError(400, 'Enter an amount or remove an existing planned year.');
        if (entries.some((y) => !Number.isInteger(y.fy) || y.fy < 1900 || y.fy > 9999 || y.quarters.length !== 4 || y.quarters.some((q) => !Number.isFinite(q) || q < 0))) throw new HttpError(400, 'Choose a valid year and enter four non-negative quarterly amounts.');
        if (new Set(rows.map((y) => y.fy)).size !== rows.length) throw new HttpError(400, 'Enter each year once.');
        if (g.kind === 'idea' && str(g.doc.data.status) !== 'funding') throw new HttpError(409, 'The business case of this project is not approved yet.');
        // A request prepared against a previous approval must not allocate money after that case is reopened.
        if (g.kind === 'idea' && str(g.doc.data.lastReopenedAt) && (!str(d.createdAt) || str(d.createdAt) <= str(g.doc.data.lastReopenedAt))) throw new HttpError(409, 'This budget request was made before the project was reopened. Withdraw it and make a new request for the newly approved case.');
        if (g.kind === 'project' && !['active', 'on_hold', 'gate_review'].includes(str(g.doc.data.status))) throw new HttpError(409, 'This project is not open.');
        const had = allocatedTo(books.list, g.ref.key), oldPlan = pendingPlan(g, books);
        if (new Set(clearPlans).size !== clearPlans.length || clearPlans.some((y) => !oldPlan.some((p) => n(p.fy) === y) || rows.some((r) => r.fy === y))) throw new HttpError(400, 'Only an existing unfunded planned year can be removed.');
        const retained = oldPlan.filter((y) => !rows.some((r) => r.fy === n(y.fy)) && !clearPlans.includes(n(y.fy))), kept = sum(retained.flatMap((y) => (y.quarters ?? []).map(n))), removed = sum(oldPlan.filter((y) => clearPlans.includes(n(y.fy))).flatMap((y) => (y.quarters ?? []).map(n)));
        if (r2(had + kept + asked - g.full) > 0) throw new HttpError(409, `The approved project budget is ${fmt(g.full)} ${g.ref.currency}; ${fmt(had)} is allocated and ${fmt(kept)} is already planned. Ask for ${fmt(Math.max(0, g.full - had - kept))} at most.`);
        const allowedPhases = await fundingPhases(ctx.orgId, g), byPhase: Record<string, number> = {};
        for (const b of books.list) for (const [id, value] of Object.entries(b.allocs[g.ref.key]?.phases ?? {})) byPhase[id] = r2((byPhase[id] ?? 0) + n(value));
        for (const y of [...retained, ...rows]) for (const [id, value] of Object.entries(y.phases ?? {})) {
            if (!allowedPhases.some((p) => p.id === id) || !Number.isFinite(value) || value < 0) throw new HttpError(400, 'Choose a valid project phase and a non-negative amount.');
            byPhase[id] = r2((byPhase[id] ?? 0) + value);
        }
        for (const y of rows) if (y.phases && Object.keys(y.phases).length && Math.abs(r2(sum(Object.values(y.phases)) - sum(y.quarters))) > 0) throw new HttpError(400, `The phases in ${y.fy} must add up to its amount.`);
        // Whoever decides may give a phase more or less than suggested. The total keeps its limit.
        if (!byPhases) for (const p of allowedPhases) if (r2((byPhase[p.id] ?? 0) - p.amount) > 0) throw new HttpError(409, `${p.name} exceeds its approved ${fmt(p.amount)} ${g.ref.currency}.`);
        const open = rows.filter((y) => books.list.some((b) => b.fy === y.fy));
        // The number is given in the same write, so that a repeated tap can never open two projects.
        const pid = g.kind === 'idea' && final && open.length ? str(g.doc.data.projectId) || (await (await import('./prj')).newProjectId(ctx.orgId)) : '', key = pid || g.ref.key, p: ProjectRef = { ...g.ref, key, projectId: pid || g.ref.projectId };
        const next = open.map((y) => { const b = book(y.fy), target = { ...p, nodeId: budgetNodeOf(units, str(g.doc.data.nodeId), b, p.key) }; return run(() => allocate(b, levels, target, y.quarters, ref, y.phases, byPhases && !final)); }), plan = [...retained, ...rows.filter((y) => !open.includes(y))];
        const rate = p.currency === oc || (!removed && !rows.some((y) => !books.list.some((b) => b.fy === y.fy))) ? 1 : await fxRate(p.currency, oc), amount = Math.max(r2(removed * rate), sum(rows.map((y) => { const b = books.list.find((v) => v.fy === y.fy); return b ? toOrg(b, inBudget(b, sum(y.quarters), p.currency)) : r2(sum(y.quarters) * rate); }))), at2 = nowIso(), more: Extra = {};
        if (final) {
            if (g.kind === 'idea') { more.writes = [{ path: `${root(ctx.orgId)}/prj_ideas/${g.doc.id}`, updateTime: g.doc.updateTime, fields: { ...g.doc.data, ...(pid ? { status: 'approved', projectId: pid, fundedAt: at2 } : {}), funding: { ...o(g.doc.data.funding), ref, plan }, version: n(g.doc.data.version) + 1, updatedAt: at2, history: [...objs(g.doc.data.history), { at: at2, by: ctx.uid, byName: nameOfUser(ctx.me), action: pid ? 'budget allocated' : 'future budget planned', note: pid ? `${ref}, ${pid} opened` : ref, from: 'funding', to: pid ? 'approved' : 'funding', override: false }].slice(-300) } as unknown as Write['fields'] }]; if (pid) more.effects = [{ do: 'project', projectId: pid, ideaId: g.doc.id }]; }
            else more.writes = [{ path: `${root(ctx.orgId)}/prj_projects/${g.doc.id}`, updateTime: g.doc.updateTime, fields: { ...g.doc.data, funding: { ...o(g.doc.data.funding), ref, plan }, updatedAt: at2 } as unknown as Write['fields'] }];
        }
        return done(next, amount, p.nodeId, { name: p.name, asked, currency: p.currency, plan, phases: allowedPhases.map(({ id, name }) => ({ id, name })) }, more, le(str(g.doc.data.nodeId)));
    }
    if (kind === 'review') {
        const b = book(fy), g = await target(ctx, str(x.id), units, test), a = b.allocs[g.ref.key]; if (g.kind !== 'project' || !a) throw new HttpError(409, 'This project has no budget in this year.');
        if (!['active', 'on_hold', 'gate_review'].includes(str(g.doc.data.status))) throw new HttpError(409, 'This project is not open.');
        const spans = await fundingPhases(ctx.orgId, g), want = run(() => readAmounts(x.phases, spans), 400), low = await floorsOf(ctx, books, g.doc, spans, fy), before = netOf(a), after = totalOf(want);
        if (sameAmounts(want, low.now)) throw new HttpError(400, 'Nothing has changed.');
        for (const p of spans) if (r2((low.phases[p.id] ?? 0) - want[p.id]) > 0) throw new HttpError(409, `${p.name} has ${fmt(low.phases[p.id])} ${g.ref.currency} on orders. It cannot have less.`);
        if (r2(low.total - after) > 0) throw new HttpError(409, `${fmt(low.total)} ${g.ref.currency} of this budget is on orders. It cannot be less.`);
        const most = r2(Math.max(before, g.full - (allocatedTo(books.list, g.ref.key) - before))); if (r2(after - most) > 0) throw new HttpError(409, `The approved project budget allows ${fmt(most)} ${g.ref.currency} in this year. More money is asked for as Not budgeted.`);
        const diff = spans.map((p) => r2(want[p.id] - (low.now[p.id] ?? 0))), moved = Math.max(sum(diff.filter((v) => v > 0)), -sum(diff.filter((v) => v < 0))), next = run(() => revise(b, levels, g.ref.key, want, fy === yearOf(t, rules.startMonth) ? quarter : 1, ref)), at2 = nowIso(), note = `${ref}, ${fy}: ${fmt(before)} to ${fmt(after)} ${g.ref.currency}. ${str(d.why)}`.slice(0, 400);
        return done([next], toOrg(b, inBudgetOf(b, moved, g.ref.currency)), a.nodeId, { name: g.ref.name, currency: g.ref.currency, before, after, was: low.now, phases: spans.map(({ id, name }) => ({ id, name })) }, final ? { writes: [{ path: `${root(ctx.orgId)}/prj_projects/${g.doc.id}`, updateTime: g.doc.updateTime, fields: { ...g.doc.data, updatedAt: at2, version: n(g.doc.data.version) + 1, history: [...objs(g.doc.data.history), { at: at2, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'budget reviewed', note, from: str(g.doc.data.status), to: str(g.doc.data.status), override: false }].slice(-400) } as unknown as Write['fields'] }] } : {}, le(str(g.doc.data.nodeId)));
    }
    if (kind === 'shift') {
        const b = book(fy), side = async (v: Obj): Promise<[Side, Target | null]> => { if (str(v.project)) { const g = await target(ctx, str(v.project), units, test); if (g.kind !== 'project') throw new HttpError(400, 'Choose an open project.'); return [{ project: { ...g.ref, nodeId: budgetNodeOf(units, str(g.doc.data.nodeId), b, g.ref.key) } }, g]; } return [{ level: level(str(v.level)).id }, null]; };
        const [[from, gf], [to, gt]] = await Promise.all([side(o(x.from)), side(o(x.to))]), amount = n(x.amount), q = fy === yearOf(t, rules.startMonth) ? quarter : 1, next = run(() => shift(b, levels, from, to, amount, q, ref));
        // Only money that is not committed can leave a project.
        if (gf) { const u = (await usedBy(ctx.orgId, [gf.doc]))[gf.doc.id], left = allocatedTo(books.list.map((v) => (v.fy === fy ? next : v)), gf.ref.key); if (left + 0.01 < u.committed + u.pending) throw new HttpError(409, `${gf.ref.name} has committed ${fmt(u.committed + u.pending)} ${gf.ref.currency}, so it can give ${fmt(Math.max(0, allocatedTo(books.list, gf.ref.key) - u.committed - u.pending))} at most.`); }
        const change = (g: Target | null, sign: number): Obj[] => (g ? [{ do: 'change', projectId: g.doc.id, amount: sign * r2(amount * (g.ref.currency === b.currency ? 1 : b.rates[g.ref.currency])) }] : []);
        const home = 'level' in from ? from.level : from.project.nodeId;
        return done([next], toOrg(b, amount), home, { fromName: gf?.ref.name ?? level(home).name, toName: gt?.ref.name ?? level('level' in to ? to.level : '').name, giver: gf ? [str(o(gf.doc.data.sponsor).uid) || str(o(gf.doc.data.manager).uid)] : [units.get(home)?.managerUid ?? ''] }, { effects: [...change(gf, -1), ...change(gt, 1)] }, gf || gt ? le(str((gf ?? gt)!.doc.data.nodeId)) : undefined);
    }
    if (kind === 'early') {
        const mode = str(x.mode) as keyof typeof EARLY, g = await target(ctx, str(x.id), units, test), amount = n(x.amount), now = book(yearOf(t, rules.startMonth));
        if (mode === 'work') {
            if (g.kind !== 'idea' || str(g.doc.data.status) !== 'case') throw new HttpError(409, 'Early work is asked for while the business case is written.');
            if (final && !['', ref].includes(str(o(g.doc.data.early).ref))) throw new HttpError(409, 'Early work was already approved for this idea.');
            const cost = inBudgetOf(now, amount, g.ref.currency), fundNode = budgetNodeOf(units, str(g.doc.data.nodeId), now, g.ref.key), next = run(() => hold(now, levels, fundNode, g.doc.id, `Early work: ${g.ref.name}`, cost, ref)), at2 = nowIso(), lines = objs(x.lines);
            return done([next], toOrg(now, cost), g.ref.nodeId, { name: g.ref.name }, final ? { writes: [{ path: `${root(ctx.orgId)}/prj_ideas/${g.doc.id}`, updateTime: g.doc.updateTime, fields: { ...g.doc.data, early: { status: 'approved', ref, amount, lines, why: str(d.why), by: str(d.createdBy), byName: str(d.createdByName), approvedAt: at2, approvedBy: ctx.uid, approvedByName: nameOfUser(ctx.me) }, version: n(g.doc.data.version) + 1, updatedAt: at2, history: [...objs(g.doc.data.history), { at: at2, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'early work approved', note: `${ref}, ${fmt(amount)} ${g.ref.currency}`, from: 'case', to: 'case', override: false }].slice(-300) } as unknown as Write['fields'] }], effects: [{ do: 'early', ideaId: g.doc.id }] } : {}, le(str(g.doc.data.nodeId)));
        }
        if (g.kind !== 'project') throw new HttpError(400, 'Choose an open project.');
        const next = mode === 'year' ? run(() => earlyYear(now, book(now.fy + 1), levels, g.ref.key, amount, ref)) : mode === 'quarter' ? [run(() => earlyQuarter(now, levels, g.ref.key, amount, quarter, ref))] : (() => { throw new HttpError(400, 'Choose which money is needed early.'); })();
        return done(next, toOrg(now, inBudgetOf(now, amount, g.ref.currency)), g.ref.nodeId, { name: g.ref.name }, {}, le(str(g.doc.data.nodeId)));
    }
    if (kind === 'unbudgeted' || kind === 'acquisition') {
        const b = book(yearOf(t, rules.startMonth)), made = !str(x.id), id = made ? '' : str(x.id);
        let p: ProjectRef, node: string, amount: number, more: Extra = {}, need: string[] = [], keep = true;
        if (made) {
            const idea = run(() => cleanIdea(x.idea, Number(t.slice(0, 4))), 400), u = units.get(idea.nodeId); if (!u || u.level !== 'cost_center' || u.status === 'inactive') throw new HttpError(400, 'Choose a cost center.');
            const ideaId = final ? `IDEA_${t.slice(0, 4)}_${String(await nextOrgCounter(ctx.orgId, `astIdea${t.slice(0, 4)}`)).padStart(6, '0')}` : 'IDEA_0000_000000';
            node = idea.nodeId; amount = idea.estimate; p = { key: ideaId, nodeId: budgetNodeOf(units, node, b), ideaId, projectId: '', name: idea.title, currency: oc };
            if (final) { const { rules: ir } = await (await import('./prjIdeas')).ideaRules(ctx.orgId), at2 = nowIso(), head = stepsOf(d).find((s) => ['head', 'need'].includes(s.key)); more = { effects: [{ do: 'idea', ideaId }], writes: [{ path: `${root(ctx.orgId)}/prj_ideas/${ideaId}`, exists: false, fields: { ...idea, nodeCode: u.code, nodeName: u.name, currency: oc, size: sizeOf(idea.estimate, idea.risks, ir), status: 'committee', quorum: ir.quorum, criteria: ir.criteria, scores: [], head: { uids: head?.uids ?? [], title: head?.byName ?? '', by: str(head?.by), byName: str(head?.byName), at: str(head?.at) }, reserved: { ref, amount }, createdBy: str(d.createdBy), createdByName: str(d.createdByName), createdAt: at2, submittedAt: at2, updatedAt: at2, version: 1, ...(test ? { testRecord: true, testTo: str(d.testTo) } : {}), history: [{ at: at2, by: str(d.createdBy), byName: str(d.createdByName), action: `raised from ${ref}`, note: `${fmt(amount)} ${oc} reserved`, from: '', to: 'committee', override: false }] } as unknown as Write['fields'] }] }; }
            const head = await headOf(ctx.orgId, node, str(d.createdBy)); need = head?.uids ?? [];
        } else {
            if (kind === 'acquisition') throw new HttpError(400, 'Describe what is to be acquired.');
            const g = await target(ctx, id, units, test); node = str(g.doc.data.nodeId); amount = n(x.amount); p = { ...g.ref, nodeId: budgetNodeOf(units, node, b, g.ref.key) }; keep = g.kind === 'idea';
            if (g.kind === 'idea' && !['case', 'case_technical', 'case_finance', 'approval', 'funding'].includes(str(g.doc.data.status))) throw new HttpError(409, 'This idea is not promoted yet.');
            if (!keep) more = { effects: [{ do: 'change', projectId: g.doc.id, amount }] };
            const sponsor = str(o(g.doc.data.sponsor).uid) || str(o(g.doc.data.case).sponsorUid); need = sponsor && sponsor !== str(d.createdBy) ? [sponsor] : (await headOf(ctx.orgId, node, str(d.createdBy)))?.uids ?? [];
        }
        const cost = inBudgetOf(b, amount, p.currency), source = kind === 'acquisition' ? '' : str(x.source) || bestSource(b, levels, p.nodeId, cost), next = run(() => (kind === 'acquisition' ? hold(b, levels, p.nodeId, p.ideaId, p.name, cost, ref) : addUnbudgeted(b, levels, p, amount, quarter, source, ref, keep)));
        return done([next], toOrg(b, cost), p.nodeId, { name: p.name, source, sourceName: source === 'extra' ? 'New money' : source ? `Reserve of ${level(source).name}` : '', need, reserves: upward(levels, p.nodeId).map((l) => ({ id: l, name: level(l).name, reserve: b.nodes[l]?.reserve ?? 0 })) }, more, le(node));
    }
    if (kind === 'disposal') {
        const tags = strs(x.tags); if (!tags.length || tags.length > 40) throw new HttpError(400, 'Choose 1 to 40 assets.');
        const assets = await Promise.all(tags.map((g) => (/^[A-Za-z0-9_-]{3,60}$/.test(g) ? getDoc(`${root(ctx.orgId)}/assets/${g}`) : null))), nodes = assets.map((a) => str(a?.data.nodeId));
        if (assets.some((a) => !a || !['active', 'change_pending', 'lifecycle_pending'].includes(str(a.data.status)))) throw new HttpError(409, 'Every asset must have an approved record and not be disposed of.');
        if (new Set(nodes.map(le)).size > 1) throw new HttpError(400, 'Choose assets of one legal entity.');
        const plan = o(x.plan);
        return done([], n(plan.value), nodes[0], { assets: assets.map((a) => ({ tag: a!.id, name: str(a!.data.name) })) }, { effects: [{ do: 'disposal', tags }] }, le(nodes[0]));
    }
    // Year close.
    const b = book(fy); if (fy > yearOf(t, rules.startMonth) || (fy === yearOf(t, rules.startMonth) && quarter < 4)) throw new HttpError(409, 'A year is closed from its last quarter on.');
    const rows = await closing(ctx, books, fy, rules, o(x.extra) as Record<string, number>, test), moved = rows.some((v) => v.carry > 0), next = moved ? run(() => closeYear(b, book(fy + 1), levels, rows, ref)) : [{ ...run(() => closeYear(b, emptyBudget(fy + 1, b.currency, b.startMonth), levels, rows, ref))[0] }];
    return done(next, Math.max(sum(rows.map((v) => toOrg(b, inBudget(b, v.carry + v.back, v.currency)))), 0.01), ROOT, { rows });
}
const inBudgetOf = (b: Budget, v: number, c: string) => run(() => inBudget(b, v, c));
async function closing(ctx: OrgContext, books: Books, fy: number, rules: BudgetRules, extra: Record<string, number>, test: boolean): Promise<CloseRow[]> {
    const keys = Object.keys(books.list.find((b) => b.fy === fy)?.allocs ?? {}), docs = (await Promise.all(keys.filter((k) => PRJ_ID.test(k)).map((k) => getDoc(`${root(ctx.orgId)}/prj_projects/${k}`)))).filter((x): x is Doc => !!x && isTest(x.data) === test);
    const used = await usedBy(ctx.orgId, docs);
    return run(() => closeRows(books.list, fy, used, rules.yearEnd, extra));
}

/** What follows an approval outside the budget. A problem never undoes the approval: it is shown and can be tried again. */
async function finish(ctx: OrgContext, id: string): Promise<string> {
    const doc = (await getDoc(reqPath(ctx.orgId, id)))!, d = doc.data, x = o(d.data), plan = o(x.plan), left: Obj[] = [], result: Obj = { ...o(d.result) }; let problem = '';
    for (const e of objs(d.effects)) try {
        if (str(e.do) === 'project') { await (await import('./prj')).createProjectFromIdea(ctx, str(e.projectId), str(e.ideaId)); result.projectId = str(e.projectId); }
        else if (str(e.do) === 'idea') result.ideaId = str(e.ideaId);
        else if (str(e.do) === 'change') await (await import('./prj')).changeFromBudget(ctx, str(e.projectId), n(e.amount), str(d.why), id);
        else if (str(e.do) === 'early') { const r = await (await import('./prjIdeas')).raiseEarly(ctx, str(e.ideaId)); result.requirementId = r.requirementId; if (r.problem) throw new HttpError(409, r.problem); }
        else if (str(e.do) === 'disposal' && isTest(d)) result.opened = strs(e.tags).map((tag) => ({ tag, problem: 'This is a test, so no disposal was opened.' }));
        else if (str(e.do) === 'disposal') {
            const tags = strs(e.tags), { openDisposal } = await import('./astCare'), opened = objs(result.opened);
            for (const tag of tags) if (!opened.some((v) => str(v.tag) === tag)) opened.push({ tag, code: await openDisposal(ctx, tag, { method: str(plan.method), reason: str(d.why), plannedDate: str(plan.date) < day() ? day() : str(plan.date), estimatedProceeds: r2(n(plan.proceeds) / tags.length), costsOfDisposal: r2(n(plan.costs) / tags.length) }, { uid: str(plan.by), name: str(plan.byName) }, id) });
            result.opened = opened;
        }
    } catch (err) { if (!(err instanceof HttpError)) console.error('Budget follow-up failed', id, err); problem = err instanceof HttpError ? err.message : 'The last part did not finish. Try again.'; left.push(e); }
    await writeDoc(reqPath(ctx.orgId, id), { ...d, effects: left, result, problem } as Fields, { updateTime: doc.updateTime });
    return problem;
}

// ----- Requests -----

async function save(ctx: OrgContext, id: string, prior: Doc | null, next: Obj, action: string, note: string, override: boolean, writes: Write[] = []): Promise<void> {
    const at2 = nowIso(), fields = { ...next, ...(prior ? testMark(ctx, false, prior.data) : {}), updatedAt: at2, history: [...objs(prior?.data.history), { at: at2, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 400), override }].slice(-200) } as Write['fields'];
    await commit([{ path: reqPath(ctx.orgId, id), fields, ...(prior ? { updateTime: prior.updateTime } : { exists: false }) }, ...writes]);
    await record(ctx, `org.prj.budget.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, `${id} ${str(next.title)}`, `${override ? '[test-mode override] ' : ''}${note}`.slice(0, 400));
}
const TITLE: Record<Kind, (f: Obj, d: Obj, l: Level[]) => string> = {
    total: (_f, d) => `Project budget ${n(d.fy)}`, division: (_f, d, l) => `Division of ${l.find((x) => x.id === str(o(d.data).level))?.name ?? ''}`, allocation: (f) => `Budget for ${str(f.name)}`, review: (f, d) => `Budget review ${n(d.fy)}, ${str(f.name)}`, shift: (f) => `${str(f.fromName)} to ${str(f.toName)}`, early: (f) => `Early money for ${str(f.name)}`,
    unbudgeted: (f) => `Not budgeted: ${str(f.name)}`, acquisition: (f) => `Acquire ${str(f.name)}`, disposal: (f) => `Dispose of ${objs(f.assets).map((a) => str(a.name)).slice(0, 3).join(', ')}`, close: (_f, d) => `Close ${n(d.fy)}`,
};
async function mayAsk(ctx: OrgContext, kind: Kind, x: Obj, node: string, test: boolean): Promise<void> {
    if (test && canTestBudget(ctx)) return;
    if (kind === 'review') { if (await mayReview(ctx, node, test)) return; throw new HttpError(403, 'Whoever prepares or approves the budget of this level reviews it.'); }
    if (await at(ctx, 'PRJ.budget.manage', node)) return;
    if ((kind === 'division' || kind === 'allocation') && await organizationProjectLead(ctx)) return;
    if (['total', 'division', 'close'].includes(kind)) throw new HttpError(403, 'A budget manager of this level does this.');
    if (kind === 'acquisition' || (kind === 'unbudgeted' && !str(x.id))) return;
    if (kind === 'disposal') { if (await at(ctx, 'AST.view', node)) return; throw new HttpError(403, 'You ask for the disposal of assets that you can see.'); }
    for (const id of kind === 'shift' ? [str(o(x.from).project), str(o(x.to).project)] : [str(x.id)]) { const d = id ? await getDoc(`${root(ctx.orgId)}/${PRJ_ID.test(id) ? 'prj_projects' : 'prj_ideas'}/${id}`) : null; if (d && (onProject(ctx.uid, d.data) || [str(o(d.data.case).managerUid), str(o(d.data.case).sponsorUid)].includes(ctx.uid))) return; }
    throw new HttpError(403, 'The project team or a budget manager asks for this.');
}
const subjectsOf = (kind: Kind, x: Obj): string[] => kind === 'allocation' && Array.isArray(x.projects) ? objs(x.projects).map((p) => str(p.id)).filter(Boolean) : kind === 'allocation' ? [str(x.id)].filter(Boolean) : [];
/** The open or returned budget request of each project or approved idea. */
export async function asksFor(orgId: string): Promise<Map<string, { id: string; status: string; by: string }>> {
    const out = new Map<string, { id: string; status: string; by: string }>();
    for (const r of await listDocs(`${root(orgId)}/prj_budget_requests`)) if (str(r.data.kind) === 'allocation' && ['open', 'returned'].includes(str(r.data.status))) for (const id of subjectsOf('allocation', o(r.data.data))) out.set(id, { id: r.id, status: str(r.data.status), by: str(r.data.createdBy) });
    return out;
}
const subject = (kind: Kind, d: Obj) => { const x = o(d.data); return `${kind}|${n(d.fy)}|${str(x.level) || str(x.id) || strs(x.tags).join() || str(o(x.idea).title) || JSON.stringify([x.from ?? '', x.to ?? ''])}`; };
const plainData = (kind: Kind, b: Obj): Obj => {
    const x = o(b.data), side = (v: unknown) => (str(o(v).project) ? { project: str(o(v).project) } : { level: str(o(v).level) });
    if (kind === 'total') return { amount: n(x.amount), reserve: n(x.reserve), currency: str(x.currency).toUpperCase(), rates: Object.fromEntries(Object.entries(o(x.rates)).slice(0, 40).map(([k, v]) => [str(k), n(v)])) };
    if (kind === 'division') return { level: str(x.level), rows: objs(x.rows).slice(0, 300).map((r) => ({ id: str(r.id), amount: n(r.amount), reserve: n(r.reserve) })) };
    if (kind === 'allocation') {
        const clean = (v: Obj) => (!Array.isArray(v.years) || !v.years.length) && !Array.isArray(v.clearPlans) ? { id: str(v.id), ...(isObj(v.phases) ? { phases: Object.fromEntries(Object.entries(v.phases).slice(0, 40).map(([k, a]) => [k, n(a)])) } : {}) } : ({ id: str(v.id), years: objs(v.years).slice(0, 20).map((y) => ({ fy: n(y.fy), quarters: (Array.isArray(y.quarters) ? y.quarters : []).slice(0, 4).map(n), ...(isObj(y.phases) ? { phases: Object.fromEntries(Object.entries(y.phases).slice(0, 12).map(([id, value]) => [id, n(value)])) } : {}) })), clearPlans: (Array.isArray(v.clearPlans) ? v.clearPlans : []).slice(0, 20).map(n) });
        return Array.isArray(x.projects) ? { projects: objs(x.projects).slice(0, 30).map(clean) } : clean(x);
    }
    if (kind === 'review') return { id: str(x.id), phases: Object.fromEntries(Object.entries(o(x.phases)).slice(0, 40).map(([k, a]) => [k, n(a)])) };
    if (kind === 'shift') return { from: side(x.from), to: side(x.to), amount: n(x.amount) };
    if (kind === 'early') return { id: str(x.id), mode: str(x.mode), amount: n(x.amount), lines: objs(x.lines).slice(0, 40) };
    if (kind === 'unbudgeted') return str(x.id) ? { id: str(x.id), amount: n(x.amount), emergency: x.emergency === true } : { idea: o(x.idea), emergency: x.emergency === true };
    if (kind === 'acquisition') return { idea: o(x.idea) };
    if (kind === 'disposal') return { tags: Array.from(new Set(strs(x.tags))) };
    return { extra: Object.fromEntries(Object.entries(o(x.extra)).slice(0, 400).map(([k, v]) => [str(k), Math.max(0, n(v))])) };
};

async function plan(ctx: OrgContext, d: Obj, id: string): Promise<{ steps: ReqStep[]; amount: number; node: string; facts: Obj }> {
    const kind = str(d.kind) as Kind, r = await apply(ctx, d, id, false), alone = canTestBudget(ctx) && solo(ctx, d), creator = str(d.createdBy), manages = kind === 'allocation' && creator === ctx.uid && (await at(ctx, 'PRJ.budget.manage', r.node)), steps: ReqStep[] = [];
    for (const key of KINDS[kind].steps) {
        if (key === 'level') { if (kind !== 'disposal') steps.push(...(await levelSteps(ctx, creator, r.amount, r.leId, r.node, alone))); continue; }
        if (key === 'budget' && manages) continue;
        let uids: string[] = [], label = STEP_LABEL[key];
        if (key === 'giver') uids = strs(r.facts.giver).filter((u) => u !== creator);
        if (key === 'need' || key === 'head') { uids = strs(r.facts.need).filter((u) => u !== creator); if (key === 'need' && !str(o(d.data).id)) label = STEP_LABEL.head; if (!uids.length) { if (!alone) throw new HttpError(409, 'The organization structure names nobody who can confirm this need. Ask your administrator to set the head of the department.'); bypass(ctx, 'prj.budget.head_missing'); } }
        steps.push({ key, label, status: 'pending', uids, perm: uids.length ? '' : PERM[key], nodeId: r.node });
    }
    return { steps, amount: r.amount, node: r.node, facts: r.facts };
}
const reqOut = (id: string, d: Obj, me: string, turn: { ok: boolean; why: string; override: boolean }) => { const s = pendingBudgetStep(d); return { id, kind: str(d.kind) as Kind, kindLabel: KINDS[str(d.kind) as Kind]?.label ?? '', title: str(d.title), status: str(d.status), waits: s ? (s.key === 'level' ? `${s.level} ${s.positionTitle}` : s.label) : '', amount: n(d.amount), currency: str(d.currency), fy: n(d.fy), byName: str(d.createdByName), createdAt: str(d.createdAt), updatedAt: str(d.updatedAt), mine: str(d.createdBy) === me, turn: turn.ok, test: isTest(d), node: str(d.node) }; };
export async function loadReq(ctx: OrgContext, id: unknown): Promise<Doc> {
    requireProjects(ctx);
    const key = str(id), doc = REF.test(key) ? await getDoc(reqPath(ctx.orgId, key)) : null;
    if (!doc || !(await seesReq(ctx, doc.data))) throw new HttpError(404, 'This request was not found.');
    return doc;
}
export async function seesReq(ctx: OrgContext, d: Obj, seen?: Set<string>, units?: Map<string, Unit>): Promise<boolean> {
    if (str(d.createdBy) === ctx.uid || stepsOf(d).some((s) => s.uids?.includes(ctx.uid) || s.by === ctx.uid)) return true;
    if (budgetTurn(ctx, d, await stepHere(ctx, d)).ok) return true;
    const u = units ?? (await unitsOf(ctx.orgId)), set = seen ?? (await seenLevels(ctx, u, levelsOf(u, orgName(ctx))));
    return set.has(str(d.node)) || set.has(homeOf(u, str(d.node)));
}

/** The amounts that a decider set for the phases, read against the request. */
async function decided(ctx: OrgContext, d: Obj, raw: unknown): Promise<{ changed: boolean; data: Obj; projects: Array<{ id: string; phases: Amounts }>; from: number; to: number; text: string }> {
    const kind = str(d.kind), x = o(d.data), test = isTest(d); if (kind !== 'allocation' && kind !== 'review') throw new HttpError(400, 'The amounts of this request cannot be changed here.');
    const board = await boardOf(ctx, askedOf(x), test, kind === 'review' ? n(d.fy) : null, () => false), sent = o(raw), was = (p: BoardProject): Amounts => (kind === 'review' ? readAmounts(x.phases, p.phases) : Object.fromEntries(p.phases.map((f) => [f.id, f.asked]))), rows = board.projects.map((p) => ({ id: p.id, name: p.name, currency: p.currency, was: was(p), phases: sent[p.id] === undefined ? was(p) : run(() => readAmounts(sent[p.id], p.phases), 400), of: p.phases })), changed = rows.some((r) => !sameAmounts(r.was, r.phases));
    if (rows.some((r) => !(totalOf(r.phases) > 0)) && kind === 'allocation') throw new HttpError(400, 'Give each project an amount, or return or reject the request.');
    const text = rows.filter((r) => !sameAmounts(r.was, r.phases)).map((r) => `${r.name}: ${fmt(totalOf(r.was))} to ${fmt(totalOf(r.phases))} ${r.currency} (${r.of.filter((f) => Math.abs((r.was[f.id] ?? 0) - r.phases[f.id]) >= 0.005).map((f) => `${f.name} ${fmt(r.was[f.id] ?? 0)} to ${fmt(r.phases[f.id])}`).join(', ')})`).join('. '), projects = rows.map((r) => ({ id: r.id, phases: r.phases }));
    return { changed, projects, data: Array.isArray(x.projects) ? { projects } : { ...projects[0] }, from: sum(rows.map((r) => totalOf(r.was))), to: sum(rows.map((r) => totalOf(r.phases))), text };
}

export const prjBudgetRoutes = {
    // One section of the organization: its budget, its projects, its requests, and what Finance approved for it.
    'POST /api/org/prj/budget/home': [
        orgRoute('org.prj.budget.home', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            const test = canTestBudget(ctx) && ctx.body.test !== false, [units, books, { rules, version }, reqs, projects, ideas] = await Promise.all([unitsOf(ctx.orgId), booksOf(ctx.orgId, test), budgetRules(ctx.orgId), listDocs(`${root(ctx.orgId)}/prj_budget_requests`), listDocs(`${root(ctx.orgId)}/prj_projects`), listDocs(`${root(ctx.orgId)}/prj_ideas`)]);
            const levels = levelsOf(units, orgName(ctx)), lead = await organizationProjectLead(ctx), seen = await seenLevels(ctx, units, levels, lead), t = day(), thisYear = yearOf(t, rules.startMonth), fy = n(ctx.body.fy) || thisYear, b = books.list.find((x) => x.fy === fy) ?? null, open = levels.filter((l) => seen.has(l.id));
            const level = seen.has(str(ctx.body.level)) ? str(ctx.body.level) : open[0]?.id ?? '', inside = level ? under(levels, level) : new Set<string>();
            const live = projects.filter((p) => isTest(p.data) === test && PRJ_ID.test(p.id)), mine = live.filter((p) => b?.allocs[p.id] && (inside.has(b.allocs[p.id].nodeId) || onProject(ctx.uid, p.data))), used = await usedBy(ctx.orgId, mine), oc = orgCur(ctx);
            const live_ = async (c: string) => { try { return b ? await fxRate(b.currency, c) : 0; } catch { return 0; } };
            const rows = b ? mine.map((p) => { const a = b.allocs[p.id], u = used[p.id], early = allocatedTo(books.list.filter((x) => x.fy < fy), p.id), to = (v: number) => inBudget(b, v, a.currency), all = allocatedTo(books.list, p.id), released = releasedTo(books.list, p.id, t); return { id: p.id, name: str(p.data.name), phase: str(p.data.phase), status: str(p.data.status), manager: str(o(p.data.manager).name), nodeId: a.nodeId, unit: `${str(p.data.nodeCode)} ${str(p.data.nodeName)}`.trim(), currency: a.currency, local: netOf(a), allocated: to(netOf(a)), allYears: to(all), quarters: a.quarters.map(to), released: to(released), committed: to(u.committed), spent: to(u.spent), invoiced: to(u.invoiced), paid: to(u.paid), left: to(r2(all - u.committed)), thisYearSpent: to(Math.max(0, r2(u.spent - early))), forecast: to(u.forecast), over: u.committed > all + 0.01 || u.forecast > all + 0.01, budget: to(u.working) }; }) : [];
            const view = b ? Object.fromEntries(open.map((l) => [l.id, nodeView(b, levels, l.id)])) : {}, reqRows = [];
            for (const r of reqs) if (isTest(r.data) === test && (await seesReq(ctx, r.data, seen, units))) reqRows.push(reqOut(r.id, r.data, ctx.uid, budgetTurn(ctx, r.data, await stepHere(ctx, r.data))));
            const wait = async (doc: Doc, kind: Target['kind'], full: number, why: string, start: string, finish: string) => {
                const d = doc.data, id = doc.id, currency = str(d.currency), sourceId = str(o(d.source).id), g: Target = { doc, kind, full, ref: { key: id, nodeId: homeOf(units, str(d.nodeId)), ideaId: kind === 'idea' ? id : sourceId, projectId: kind === 'project' ? id : '', name: str(d.name) || str(d.title), currency } };
                const allocated = allocatedTo(books.list, id), plan = pendingPlan(g, books), planned = sum(plan.flatMap((y) => (y.quarters ?? []).map(n))), phases = await fundingPhases(ctx.orgId, g, kind === 'idea' ? doc : ideas.find((i) => i.id === sourceId) ?? null), past: Record<string, number> = {}, future: Record<string, number> = {};
                for (const b of books.list) for (const [phase, value] of Object.entries(b.allocs[id]?.phases ?? {})) past[phase] = r2((past[phase] ?? 0) + n(value));
                for (const y of plan) for (const [phase, value] of Object.entries(y.phases ?? {})) future[phase] = r2((future[phase] ?? 0) + n(value));
                const availability = books.list.map((b) => { const at = budgetNodeOf(units, str(d.nodeId), b, id), v = nodeView(b, levels, at), rate = currency === b.currency ? 1 : b.rates[currency]; return { fy: b.fy, nodeId: at, level: levels.find((l) => l.id === at)?.name ?? '', budgetCurrency: b.currency, rate: rate > 0 ? rate : null, free: rate > 0 ? r2(v.free * rate) : null, closed: b.closed }; });
                return { id, name: g.ref.name, unit: `${str(d.nodeCode)} ${str(d.nodeName)}`.trim(), nodeId: g.ref.nodeId, currency, need: Math.max(0, r2(full - allocated)), approved: full, allocated, planned, plan, phases: phases.map((p) => ({ ...p, allocated: past[p.id] ?? 0, planned: future[p.id] ?? 0 })), availability, why, start, finish, asked: reqs.some((r) => isTest(r.data) === test && str(r.data.kind) === 'allocation' && str(r.data.status) === 'open' && subjectsOf('allocation', o(r.data.data)).includes(id)) };
            };
            const mayFund = (d: Obj) => inside.has(homeOf(units, str(d.nodeId))) || onProject(ctx.uid, d) || [str(o(d.case).managerUid), str(o(d.case).sponsorUid)].includes(ctx.uid), toFund = [];
            for (const i of ideas) if (isTest(i.data) === test && str(i.data.status) === 'funding' && mayFund(i.data)) toFund.push(await wait(i, 'idea', n(o(i.data.budget).total), 'Approved, waits for budget', str(o(i.data.case).start), str(o(i.data.case).finish)));
            for (const p of live) if (['active', 'on_hold', 'gate_review'].includes(str(p.data.status)) && mayFund(p.data)) { const had = allocatedTo(books.list, p.id), v = await (await import('./prj')).projectBudget(ctx.orgId, p), full = r2(v.base + v.added); if (r2(full - had) > 0) toFund.push(await wait(p, 'project', full, had ? 'Partly allocated' : 'Approved, waits for budget', str(o(p.data.charter).start), str(o(p.data.charter).finish))); }
            // What Finance approved as capital budget for the legal entities of this section.
            const finance = []; if (b && level) for (const l of Array.from(units.values()).filter((u) => u.level === 'legal_entity' && u.status !== 'inactive' && inside.has(homeOf(units, u.id)))) { const d = await getDoc(`${root(ctx.orgId)}/corp_budgets/${l.id}_${fy}`); if (!d || str(d.data.status) !== 'approved') { finance.push({ id: l.id, name: `${l.code} ${l.name}`.trim(), amount: null }); continue; } const { minorFactor } = await import('./corporateBudget'), c = str(d.data.currency), own = objs(d.data.lines).filter((x) => str(x.category) === 'CAPEX').reduce((s, x) => s + n(x.approvedMinor) + n(x.adjustmentsMinor), 0) / minorFactor(c), rate = c === b.currency ? 1 : b.rates[c] > 0 ? b.rates[c] : await live_(c); finance.push({ id: l.id, name: `${l.code} ${l.name}`.trim(), amount: rate > 0 ? r2(own / rate) : null }); }
            const currencies = Array.from(new Set([oc, ...Object.keys(b?.rates ?? {})])).filter((c) => c !== b?.currency), rates = b ? await Promise.all(currencies.map(async (c) => ({ currency: c, fixed: b.rates[c] ?? 0, today: await live_(c) }))) : [];
            // For looking only: every amount can also be seen in another currency, at the rate of today.
            const money = objs((await getDoc('reference/currencies'))?.data.items).filter((x) => n(x.unitsPerUsd) > 0).map((x) => ({ code: str(x.code), name: str(x.name), perUsd: n(x.unitsPerUsd) })), home = objs(ctx.me.data.assignments).find((a) => str(a.type) === 'primary'), entity = leOf(units, str(home?.nodeId)), entityUnit = entity ? await getDoc(`${root(ctx.orgId)}/structure/${entity.id}`) : null;
            return {
                currencies: money, ratesAt: str((await getDoc('reference/currencies'))?.data.ratesUpdatedAt), entity: { name: entity ? `${entity.code} ${entity.name}`.trim() : orgName(ctx), currency: str(o(entityUnit?.data.attributes).currencyCode).toUpperCase() || oc },
                fy, thisYear, quarter: quarterOf(t, rules.startMonth), label: yearLabel(fy, rules.startMonth), years: Array.from(new Set([thisYear, thisYear + 1, ...books.list.map((x) => x.fy)])).sort().map((y) => ({ fy: y, label: yearLabel(y, rules.startMonth), set: books.list.some((x) => x.fy === y), closed: books.list.some((x) => x.fy === y && x.closed) })), rules, version, test, testMode: canTestBudget(ctx), orgCurrency: oc,
                budget: b && seen.size ? { currency: b.currency, rates: b.rates, closed: b.closed, nodes: Object.fromEntries(open.map((l) => [l.id, b.nodes[l.id] ?? { amount: 0, reserve: 0 }])) } : b ? { currency: b.currency, rates: b.rates, closed: b.closed, nodes: {} } : null,
                levels: open, level, view, projects: rows, requests: reqRows.sort((x, y) => y.createdAt.localeCompare(x.createdAt)), toFund, finance, rates,
                can: { manage: test || can(ctx, 'PRJ.budget.manage'), divide: test || can(ctx, 'PRJ.budget.manage') || lead, allocate: test || can(ctx, 'PRJ.budget.manage') || lead, review: test || can(ctx, 'PRJ.budget.manage') || can(ctx, 'PRJ.budget.approve'), portfolio: test || lead || ctx.role === 'org_super_admin', see: seen.size > 0, setup: can(ctx, 'PRJ.setup'), assets: o(ctx.org.data.modules).AST === true && can(ctx, 'AST.view') },
                open: live.filter((p) => ['active', 'on_hold'].includes(str(p.data.status)) && (inside.has(homeOf(units, str(p.data.nodeId))) || onProject(ctx.uid, p.data))).map((p) => ({ id: p.id, name: str(p.data.name), currency: str(p.data.currency), funded: books.list.some((x) => x.allocs[p.id]), later: b?.allocs[p.id] && fy === thisYear ? sum(b.allocs[p.id].quarters.slice(quarterOf(t, rules.startMonth))) : 0, next: (() => { const x = books.list.find((y) => y.fy === thisYear + 1)?.allocs[p.id]; return x ? Math.max(0, netOf(x)) : 0; })() })),
                cases: ideas.filter((i) => isTest(i.data) === test && ['case', 'case_technical', 'case_finance', 'approval', 'funding'].includes(str(i.data.status)) && mayFund(i.data)).map((i) => ({ id: i.id, name: str(i.data.title), currency: str(i.data.currency), nodeId: str(i.data.nodeId), early: str(i.data.status) === 'case' && !str(o(i.data.early).ref) })),
            };
        }),
    ],
    'POST /api/org/prj/budget/closing': [
        orgRoute('org.prj.budget.closing', 'PRJ.budget.manage', async (ctx) => {
            requireProjects(ctx);
            const test = canTestBudget(ctx) && ctx.body.test === true, { rules } = await budgetRules(ctx.orgId);
            return { rows: await closing(ctx, await booksOf(ctx.orgId, test), n(ctx.body.fy), rules, {}, test), rule: rules.yearEnd };
        }),
    ],
    'POST /api/org/prj/budget/assets': [
        orgRoute('org.prj.budget.assets', 'AST.view', async (ctx) => {
            requireProjects(ctx);
            const q = str(ctx.body.q).trim().toLowerCase(), scope = ctx.role === 'org_super_admin' ? 'all' as const : await allowedNodeIds(ctx.orgId, ctx.me, true);
            const list = (await listDocs(`${root(ctx.orgId)}/assets`)).filter((a) => ['active', 'change_pending', 'lifecycle_pending'].includes(str(a.data.status)) && (scope === 'all' || scope.has(str(a.data.nodeId))) && `${a.id} ${str(a.data.name)}`.toLowerCase().includes(q));
            const methods = (await (await import('./astCare')).disposalMethods());
            return { assets: list.slice(0, 50).map((a) => ({ tag: a.id, name: str(a.data.name), unit: str(a.data.nodeName) })), more: list.length > 50, methods };
        }),
    ],
    'POST /api/org/prj/budget/get': [
        orgRoute('org.prj.budget.get', 'PRJ.idea', async (ctx) => {
            const doc = await loadReq(ctx, ctx.body.id), d = doc.data, turn = budgetTurn(ctx, d, await stepHere(ctx, d)), s = pendingBudgetStep(d), units = await unitsOf(ctx.orgId), levels = levelsOf(units, orgName(ctx)), users = await orgUsers(ctx.orgId), name = (u: string) => nameOfUser(users.find((x) => x.id === u));
            const kind = str(d.kind), live = ['open', 'returned'].includes(str(d.status)) && (kind === 'allocation' || kind === 'review'), seen = live ? await seenLevels(ctx, units, levels) : new Set<string>(); let board: Board | null = null, boardProblem = '';
            if (live) try { board = await boardOf(ctx, askedOf(o(d.data)), isTest(d), kind === 'review' ? n(d.fy) : null, (node) => turn.ok || seen.has(node)); if (kind === 'review') { const want = o(o(d.data).phases); board.projects = board.projects.map((p) => ({ ...p, phases: p.phases.map((f) => ({ ...f, asked: n(want[f.id]) })) })); } } catch (e) { if (!(e instanceof HttpError)) throw e; boardProblem = e.message; }
            return { board, boardProblem, request: { ...reqOut(doc.id, d, ctx.uid, turn), suggestion: d.suggestion ?? null, asked: d.asked ?? null, adjusted: objs(d.adjusted), why: str(d.why), data: o(d.data), facts: o(d.facts), result: o(d.result), problem: str(d.problem), changed: d.changed ?? null, returnReason: str(d.returnReason), nodeName: levels.find((l) => l.id === str(d.node))?.name ?? units.get(str(d.node))?.name ?? '', steps: stepsOf(d).map((x) => ({ key: x.key, label: x.key === 'level' ? `${x.level} ${x.positionTitle}` : x.label, status: x.status, who: (x.uids ?? []).map(name).filter(Boolean).join(', '), byName: str(x.byName), at: str(x.at), note: str(x.note) })), history: objs(d.history).slice(-60).reverse() },
                step: s?.key ?? null, why: turn.why, override: turn.override, budgetCurrency: str(d.budgetCurrency), levels: levels.map((l) => ({ id: l.id, name: l.name })), can: { withdraw: str(d.createdBy) === ctx.uid && ['open', 'returned'].includes(str(d.status)), edit: str(d.createdBy) === ctx.uid && str(d.status) === 'returned', retry: !!str(d.problem) }, methods: s?.key === 'assets' && turn.ok ? await (await import('./astCare')).disposalMethods() : [] };
        }),
    ],
    // A budget that is given, with the full budget of its year, to review it.
    'POST /api/org/prj/budget/board': [
        orgRoute('org.prj.budget.board', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            const id = str(ctx.body.id), p = PRJ_ID.test(id) ? await getDoc(`${root(ctx.orgId)}/prj_projects/${id}`) : null; if (!p) throw new HttpError(404, 'Choose a project.');
            const test = isTest(p.data), books = await booksOf(ctx.orgId, test), mine = books.list.filter((b) => b.allocs[id] && !b.closed), { rules } = await budgetRules(ctx.orgId), now = yearOf(day(), rules.startMonth), fy = n(ctx.body.fy) || (mine.find((b) => b.fy >= now) ?? mine[mine.length - 1])?.fy || 0, b = mine.find((v) => v.fy === fy);
            if (!mine.length || !(await mayReview(ctx, (b ?? mine[0]).allocs[id].nodeId, test))) throw new HttpError(404, 'There is no budget of this project that you can review.');
            if (!b) throw new HttpError(409, 'This project has no open budget in that year.');
            const waits = (await listDocs(`${root(ctx.orgId)}/prj_budget_requests`)).find((r) => str(r.data.kind) === 'review' && str(r.data.status) === 'open' && str(o(r.data.data).id) === id && n(r.data.fy) === fy);
            return { fy, years: mine.map((v) => ({ fy: v.fy, label: yearLabel(v.fy, v.startMonth) })), board: await boardOf(ctx, [{ id, phases: null, total: 0 }], test, fy, () => true), waits: waits?.id ?? '', test };
        }),
    ],
    // Raises a request, or sends a returned one again under the same number.
    'POST /api/org/prj/budget/request': [
        orgRoute('org.prj.budget.request', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            const b = ctx.body, id = str(b.id), prior = id ? await loadReq(ctx, id) : null, kind = (prior ? str(prior.data.kind) : str(b.kind)) as Kind;
            if (!prior && b.test === true && !canTestBudget(ctx)) throw new HttpError(403, 'Test mode is no longer active for you. Reload before sending this test budget.');
            const test = prior ? isTest(prior.data) : canTestBudget(ctx) && b.test !== false;
            if (!(kind in KINDS)) throw new HttpError(400, 'Choose what you need.');
            if (prior && (str(prior.data.status) !== 'returned' || str(prior.data.createdBy) !== ctx.uid)) throw new HttpError(403, 'Only its author changes a returned request.');
            const why = reason(b.why, 'Say why this is needed'), { rules } = await budgetRules(ctx.orgId), data = plainData(kind, b); sure(b, 'the figures are correct');
            const mark: Obj = prior ? {} : test ? testMark(ctx, true) : {}, d: Obj = { ...(prior?.data ?? { createdBy: ctx.uid, createdByName: nameOfUser(ctx.me), createdAt: nowIso() }), ...mark, kind, why, data, fy: n(b.fy) || yearOf(day(), rules.startMonth), currency: orgCur(ctx) };
            // The things for early work are checked like any purchase, and their total is the amount.
            if (kind === 'early' && str(data.mode) === 'work') { const { planLines } = await import('./investmentPurchases'), idea = await getDoc(`${root(ctx.orgId)}/prj_ideas/${IDEA_ID.test(str(data.id)) ? str(data.id) : '-'}`); if (!idea) throw new HttpError(404, 'Choose the project.'); data.lines = await planLines(ctx, objs(data.lines).map((l) => ({ ...l, technical: str(l.technical).trim() || why })), str(idea.data.nodeId), 1e13, ['asset', 'material', 'service']); data.amount = sum(objs(data.lines).map((l) => n(l.budget))); }
            if (isObj(data.idea)) { const { cleanItems } = await import('./prjIdeas'); data.idea = await cleanItems(ctx.orgId, run(() => cleanIdea(data.idea, Number(day().slice(0, 4))), 400), o(o(prior?.data.data).idea)) as unknown as Obj; }
            if (kind === 'allocation' && !(Array.isArray(data.clearPlans) && !Array.isArray(data.projects))) { const whole = await wholeRequest(ctx, data, test, !!prior); for (const k of Object.keys(data)) delete data[k]; Object.assign(data, whole); }
            const same = subject(kind, d), requestedProjects = subjectsOf(kind, data), twin = (await listDocs(`${root(ctx.orgId)}/prj_budget_requests`)).find((r) => r.id !== id && str(r.data.status) === 'open' && isTest(r.data) === test && (kind === 'allocation' && str(r.data.kind) === 'allocation' ? subjectsOf('allocation', o(r.data.data)).some((p) => requestedProjects.includes(p)) : subject(str(r.data.kind) as Kind, r.data) === same));
            if (twin) throw new HttpError(409, `${twin.id} already asks for this. Wait for its decision, or withdraw it.`);
            const p = await plan(ctx, d, id || `${KINDS[kind].prefix}_0000_000000`); await mayAsk(ctx, kind, data, p.node, test);
            const y = day().slice(0, 4), ref = id || `${KINDS[kind].prefix}_${y}_${String(await nextOrgCounter(ctx.orgId, `prjBudget${KINDS[kind].prefix}${y}`)).padStart(6, '0')}`, units = await unitsOf(ctx.orgId), facts = { ...p.facts }; delete facts.need; delete facts.giver;
            // A returned request goes back to the person who returned it. Earlier approvals stand; levels that a larger amount adds still decide.
            const was = prior ? o(prior.data.data) : {}, before = prior ? stepsOf(prior.data) : [], stands = kind !== 'disposal' || strs(was.tags).join() === strs(data.tags).join(), late = before.filter((s) => s.status === 'approved').map((s) => str(s.byName));
            if (prior && stands) {
                if (kind === 'disposal' && isObj(was.plan)) { data.plan = was.plan; p.steps = before; p.amount = n(prior.data.amount); }
                else p.steps = p.steps.map((s) => before.find((v) => v.status === 'approved' && v.key === s.key && str(v.level) === str(s.level) && str(v.positionCode) === str(s.positionCode)) ?? s);
                if (p.steps.every((s) => s.status === 'approved')) p.steps = before;
                if (str(was.source) && kind === 'unbudgeted' && str(was.id) === str(data.id)) data.source = was.source;
            }
            const changed = prior && late.length && Math.abs(n(prior.data.amount) - p.amount) > 0.01 ? { from: n(prior.data.amount), to: p.amount, after: late } : null;
            const title = TITLE[kind](facts, d, levelsOf(units, orgName(ctx))).slice(0, 160);
            // Taking back or moving given money is the right of whoever holds the authority for it. More money always needs a second person.
            if (kind === 'review' && n(facts.after) <= n(facts.before) + 0.005) {
                const lastStep = p.steps[p.steps.length - 1], alone = test && canTestBudget(ctx);
                if (alone || (lastStep && (await at(ctx, 'PRJ.budget.approve', p.node)) && holdsStep(ctx, lastStep as unknown as Step, p.amount))) {
                    const books = await booksOf(ctx.orgId, test), when = nowIso(), r = await apply(ctx, d, ref, true, books), by = { status: 'approved' as const, by: ctx.uid, byName: nameOfUser(ctx.me), at: when, note: why.slice(0, 300) };
                    await save(ctx, ref, prior, { ...d, title, facts, changed: null, amount: p.amount, node: p.node, steps: [{ ...lastStep, ...by }], status: 'approved', approvedAt: when, returnReason: '', suggestion: null, effects: [], result: {}, problem: '' }, 'budget reviewed', `${title}, ${fmt(n(facts.before))} to ${fmt(n(facts.after))} ${str(facts.currency)}. ${why}`, ctx.bypassed?.some((rule) => rule.startsWith('prj.budget.')) === true, [...budgetWrites(ctx, books, r.next, ref, test), ...(r.more.writes ?? [])]);
                    return { ok: true, id: ref, approved: true };
                }
            }
            await save(ctx, ref, prior, { ...d, title, facts, changed, amount: p.amount, node: p.node, steps: p.steps, status: 'open', returnReason: '', suggestion: null, effects: [], result: {}, problem: '' }, prior ? 'request sent again' : 'request raised', `${title}, ${fmt(p.amount)} ${orgCur(ctx)}${changed ? `, it was ${fmt(changed.from)}` : ''}`, ctx.bypassed?.some((rule) => rule.startsWith('prj.budget.')) === true);
            await (await import('./prjFiles')).bindFiles(ctx, b.files, ref);
            return { ok: true, id: ref };
        }),
    ],
    'POST /api/org/prj/budget/act': [
        orgRoute('org.prj.budget.act', 'PRJ.idea', async (ctx) => {
            const doc = await loadReq(ctx, ctx.body.id), d = doc.data, b = ctx.body, act = str(b.action), now = nowIso(), test = isTest(d);
            if (act === 'withdraw') { if (str(d.createdBy) !== ctx.uid || !['open', 'returned'].includes(str(d.status))) throw new HttpError(403, 'Its author withdraws a request, before it is decided.'); await save(ctx, doc.id, doc, { ...d, status: 'cancelled' }, 'request withdrawn', str(b.note), false); return { ok: true }; }
            if (act === 'retry') { if (!str(d.problem)) throw new HttpError(409, 'Nothing is left to do.'); return { ok: true, problem: await finish(ctx, doc.id) }; }
            const turn = budgetTurn(ctx, d, await stepHere(ctx, d)), step = pendingBudgetStep(d);
            if (!turn.ok || !step) throw new HttpError(403, turn.why || 'Nothing waits for your decision here.');
            if (turn.override) bypass(ctx, `prj.budget.${step.key}`);
            if (act === 'return' || act === 'reject') { const why = reason(b.note, act === 'return' ? 'Say what must change' : 'Give the reason'), said = act === 'return' && b.amounts ? await decided(ctx, d, b.amounts) : null; await save(ctx, doc.id, doc, { ...d, status: act === 'return' ? 'returned' : 'rejected', returnReason: why, suggestion: said?.changed ? { projects: said.projects, from: said.from, to: said.to, byName: nameOfUser(ctx.me), at: now } : null }, act === 'return' ? 'request returned' : 'request rejected', said?.changed ? `${said.text}. ${why}` : why, turn.override); return { ok: true }; }
            if (act !== 'approve') throw new HttpError(400, 'Unknown action.');
            sure(b, 'you checked this request');
            const kind = str(d.kind) as Kind, given = b.amounts ? await decided(ctx, d, b.amounts) : null, data: Obj = given?.changed ? given.data : { ...o(d.data) }; if (given?.changed) reason(b.note, 'Say why the amounts change');
            let steps = stepsOf(d).map((s) => (s === step || (s.key === step.key && s.level === step.level && s.status === 'pending') ? { ...s, status: 'approved' as const, by: ctx.uid, byName: nameOfUser(ctx.me), at: now, note: str(b.note).slice(0, 300) } : s)), amount = n(d.amount);
            if (step.key === 'finance' && kind === 'unbudgeted' && str(b.source)) data.source = str(b.source);
            if (step.key === 'assets') {
                const v = o(b.plan), date = str(v.date), methods = await (await import('./astCare')).disposalMethods();
                if (!methods.some((m) => m.code === str(v.method))) throw new HttpError(400, 'Choose how the assets are disposed of.');
                if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < day()) throw new HttpError(400, 'Choose the planned date.');
                for (const [k, l] of [['value', 'Value today'], ['proceeds', 'Expected proceeds'], ['costs', 'Costs of the disposal']]) if (v[k] === '' || v[k] === undefined || v[k] === null || !(Number(v[k]) >= 0)) throw new HttpError(400, `${l}: enter an amount of 0 or more.`);
                data.plan = { method: str(v.method), date, value: r2(n(v.value)), proceeds: r2(n(v.proceeds)), costs: r2(n(v.costs)), by: ctx.uid, byName: nameOfUser(ctx.me) }; amount = Math.max(n(v.value), n(v.proceeds));
                const units = await unitsOf(ctx.orgId); steps = [...steps, ...(await levelSteps(ctx, str(d.createdBy), amount, leOf(units, str(d.node))?.id, str(d.node), canTestBudget(ctx) && solo(ctx, d)))];
            }
            if (given?.changed) {
                const look = await apply(ctx, { ...d, data }, doc.id, false), units = await unitsOf(ctx.orgId);
                // More than what was sent for approval can need a higher level of the chart of authority.
                if (look.amount > n(d.amount) + 0.01) for (const s of await levelSteps(ctx, str(d.createdBy), look.amount, look.leId ?? leOf(units, look.node)?.id, look.node, canTestBudget(ctx) && solo(ctx, d))) if (!steps.some((v) => v.key === 'level' && str(v.level) === str(s.level) && str(v.positionCode) === str(s.positionCode))) steps = [...steps, s];
                amount = look.amount;
            }
            const next: Obj = { ...d, data, steps, amount, returnReason: '', ...(given?.changed ? { asked: d.asked ?? d.data, adjusted: [...objs(d.adjusted), { by: ctx.uid, byName: nameOfUser(ctx.me), at: now, note: str(b.note).slice(0, 300), from: given.from, to: given.to }].slice(-20) } : {}) }, last = steps.every((s) => s.status === 'approved');
            // The preconditions must belong to the same snapshot used to calculate the new balances.
            // A later read could otherwise make a stale calculation overwrite another approval.
            const books = last ? await booksOf(ctx.orgId, test) : undefined, r = await apply(ctx, next, doc.id, last, books);
            if (kind === 'unbudgeted') { const { need: _n, ...facts } = r.facts; next.facts = facts; }
            if (given?.changed) next.facts = { ...o(d.facts), ...r.facts };
            const told = [given?.changed ? given.text : '', str(b.note)].filter(Boolean).join('. ');
            if (!last) { await save(ctx, doc.id, doc, next, `${step.key === 'level' ? `approved at level ${step.level}` : `passed by ${step.label.toLowerCase()}`}`, told, turn.override); return { ok: true }; }
            // The budget and the request change together, or not at all.
            await save(ctx, doc.id, doc, { ...next, status: 'approved', approvedAt: now, effects: r.more.effects ?? [], result: { ...o(next.result), ...(kind === 'allocation' && !r.next.length ? { plannedOnly: true } : {}) } }, 'request approved', [r.amountText, told].filter(Boolean).join('. '), turn.override, [...budgetWrites(ctx, books!, r.next, doc.id, test), ...(r.more.writes ?? [])]);
            const problem = await finish(ctx, doc.id), done = (await getDoc(reqPath(ctx.orgId, doc.id)))!.data;
            return { ok: true, approved: true, problem, result: o(done.result) };
        }),
    ],
    'POST /api/org/prj/budget/settings': [
        orgRoute('org.prj.budget.settings', 'PRJ.setup', async (ctx) => {
            requireProjects(ctx);
            const prior = await getDoc(rulesPath(ctx.orgId)), version = n(prior?.data.version);
            if (ctx.body.save !== true) return budgetRules(ctx.orgId);
            const why = reason(ctx.body.note, 'Give the reason for the change'), rules = run(() => readBudgetRules(ctx.body.rules), 400), was = (await budgetRules(ctx.orgId)).rules;
            if (n(ctx.body.version) !== version) throw new HttpError(409, 'Someone else changed these settings. Open them again.');
            if (rules.startMonth !== was.startMonth && (await listDocs(`${root(ctx.orgId)}/prj_budgets`)).length) throw new HttpError(409, 'The first month stays once a budget exists.');
            const next = { rules: rules as unknown as Fields, version: version + 1, at: nowIso(), by: ctx.uid, byName: nameOfUser(ctx.me), reason: why, history: [...objs(prior?.data.history), { version: version + 1, at: nowIso(), byName: nameOfUser(ctx.me), reason: why, before: was as unknown as Fields }].slice(-50) } as unknown as Fields;
            if (!(await writeDoc(rulesPath(ctx.orgId), next, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed these settings. Open them again.');
            await record(ctx, 'org.prj.budget.settings', `Version ${version + 1}`, why);
            return { ok: true };
        }),
    ],
};
