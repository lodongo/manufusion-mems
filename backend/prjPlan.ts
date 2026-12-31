import { checkLaborLimit } from './prjWorkTeams';
import { byPhase } from '../src/shared/projectIdeas';
import { approvedScopeSnapshot, checkCatalogue, checkMoney, confirmScope, confirmedIds, costEvidenceOf, figuresOf, hideScopes, keepScopes, lineLogsOf, lineScopeDecisionsOf, needsReason, recordScopeCost, returnScope, reviewedWithPlan, reviewsOf, scopeDocs, scopeSignature, statusOf, syncScopes, type ScopeDocs } from './prjScopes';
import { newWork, placeGap, scopeCode, scopeCostIncreases, withScopeWork } from '../src/shared/scopeControl';
import { scopeTaxGap } from '../src/shared/projectScopes';
import { maxLineNumber } from '../src/shared/scopeLineHistory';
import { coreOf, type Core, type ProjectFacts } from '../src/shared/projectStats';
import { scopeOrderStats } from '../src/shared/scopeCostStats';
import { currenciesFor, lensOf } from './currencyView';
import { purchaseTaxes } from './taxes';
import { HttpError, commitChecked, getDoc, isObj, listDocs, nowIso, rateLimit, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { bypass } from './testModeCore';
import { isTest, solo, testMark } from './testRecords';
import { orgUsers, record } from './org';
import { can, requireProcurement } from './procurementSetup';
import { getAuthority } from './procurementPolicy';
import { accessFlags, approvalRoute, holdsStep, ordersPath, ownedCostCenters, poScope, sees, unitsOf, visibilityOf, type Step } from './purchaseOrders';
import { readAssignments } from './positions';
import { active, headsOf, ideaRules, nameOfUser, reason, requireProjects } from './prjIdeas';
import { addOwn, listsFor } from './projectLists';
import { canSee, changeFromBudget, commit, drawContingency, entriesOf, loadProject, rights, withSnapshot } from './prj';
import { budgetView, type Entry } from './prjModel';
import { makeBaseline, type Baseline } from './astProjectsModel';
import { budgetRules, fundingOf } from './prjBudget';
import { STEP_KEYS, purchases, usedMoney, withTurns, type Purchase } from './prjTrail';
import { asMethod, phasesFor } from '../src/shared/projectMethod';
import { ITEM_KIND } from '../src/shared/projectItems';
import { yearLabel, yearOf } from '../src/shared/projectBudget';
import { followProject, knownOf } from './prjFollow';
import { approvePhases, logsOf, sumsOf, type Log } from './prjProofs';
import { standings, TRACK, type Standing } from '../src/shared/planTrack';
import { firstOf } from '../src/shared/planLogic';
import { ROOM, acceptedTouched, lean, sizeOfPlan, carry, changeOf, closedTouched, costByWbs, marksOf, itemMoney, milestoneProgress, mustFor, nextCheck, outsidePhase, partOf, phaseMoney, planDiff, planGaps, planNotes, phaseProgress, planOf, plannedProgress, planProgress, planTotal, readPlan, rollUp, scheduled, scopePurchases, splitOf, strangers, settlePlan, tasksOf, yearsOf, type Change, type Owner, type Phase, type Plan, type PlanItem } from '../src/shared/projectPlan';

// ---------------------------------------------------------------------------
// The plan of a project: phases, milestones, activities, purchase lines and their money.
//
//   organizations/{org}/prj_projects/{PRJ}            `plan` is the plan in force; its budget lines and schedule follow it
//   organizations/{org}/prj_plans/{PRJ}               what the project manager writes next, with its approval
//   organizations/{org}/prj_plans/{PRJ}__{F1}         the same for the person responsible for one phase
//   organizations/{org}/prj_list_requests/{id}        a purchase line that fits no category: the people of Projects setup answer
//
// Work inside the phases goes on at once. Money moved between milestones of a phase: the project manager. Dates or money
// of a phase: the sponsor, who may use the reserve. Above the budget of the project: the chart of authority.
// Nothing is bought before the plan is approved, the person responsible accepted, and the money of the year is there.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const day = () => nowIso().slice(0, 10);
const root = (orgId: string) => `organizations/${orgId}`;
export const planPath = (orgId: string, id: string) => `${root(orgId)}/prj_plans/${id}`;
const ID = /^PRJ_\d{4}_\d{6}(__F\d{1,3})?$/, ASK = /^PRJ_\d{4}_\d{6}__I\d{1,3}$/;
const bad = (e: unknown): never => { if (e instanceof HttpError) throw e; throw new HttpError(400, e instanceof Error ? e.message : 'Check the plan.'); };
const sure = (b: Obj, what: string) => { if (b.confirm !== true) throw new HttpError(400, `Confirm that ${what}.`); };
export type DraftStatus = 'draft' | 'returned' | 'lead_review' | 'sponsor_review' | 'authority' | 'applied' | 'rejected' | 'withdrawn';
const OPEN: DraftStatus[] = ['lead_review', 'sponsor_review', 'authority'];
const checksOf = (p: Obj) => phasesFor(asMethod(p.method));
/** The plan in force. A project without a written plan is read as one phase from its budget lines and schedule. */
export function planIn(p: Obj, lists: Parameters<typeof planOf>[1]): { plan: Plan; approved: boolean; written: boolean } { const w = isObj(p.plan); return { plan: w ? readPlan(p.plan) : planOf(p, lists, checksOf(p)), approved: w || p.planNeeded !== true, written: w }; }
/** Milestones are known to purchases by their number; a purchase below a milestone belongs to it. */
const costBy = costByWbs;
export const homeOf = (p: Plan) => (wbs: string, phase: string) => { const c = costBy(p, wbs); return `${c?.id ?? ''}|${c && phase && partOf(c, phase) ? phase : c?.parts[0]?.phase ?? ''}`; };

// ----- Who -----

const step = (d: Obj) => objs(d.steps).find((s) => str(s.status) === 'pending') as unknown as Step | undefined;
export type PlanTurn = 'lead' | 'sponsor' | 'authority' | null;
/** Who takes the open step of a plan. The same rule for the screens, the to-do list and the server. */
export function planTurn(ctx: OrgContext, d: Obj, p: Obj, approveHere: boolean): { turn: PlanTurn; why: string; override: boolean } {
    const s = str(d.status), me = ctx.uid, wrote = str(d.by) === me, alone = solo(ctx, p), yes = (turn: Exclude<PlanTurn, null>, ok: boolean, why: string) => (ok ? { turn, why: '', override: false } : alone ? { turn, why: '', override: true } : { turn: null, why, override: false });
    if (s === 'lead_review') return yes('lead', str(o(p.manager).uid) === me && !wrote, `Waits for the project manager, ${str(o(p.manager).name)}.`);
    if (s === 'sponsor_review') return yes('sponsor', str(o(p.sponsor).uid) === me && !wrote, wrote ? 'You wrote this plan, so someone else approves it.' : `Waits for the sponsor${str(o(p.sponsor).name) ? `, ${str(o(p.sponsor).name)}` : ''}.`);
    if (s === 'authority') { const x = step(d); if (!x) return { turn: null, why: '', override: false }; return yes('authority', approveHere && holdsStep(ctx, x, Number(d.over) || 0) && !wrote && !objs(d.steps).some((y) => str(y.status) === 'approved' && str(y.by) === me), `Level ${x.level} is approved by ${x.positionTitle}.`); }
    return { turn: null, why: '', override: false };
}
const late = (since: string, days: number) => !!since && Date.now() - Date.parse(since) >= days * 86_400_000;
/** Whose answer a person responsible for a phase waits for. Without an answer in the set days, the manager answers. */
export function ownerTurn(f: Phase, days: number): { uids: string[]; who: 'person' | 'manager' | null; title: string } {
    const w = f.owner; if (!w || f.status === 'closed') return { uids: [], who: null, title: '' };
    if (w.status === 'asked') return { uids: late(w.askedAt, days) ? [w.uid, ...w.manager.uids] : [w.uid], who: 'person', title: w.name };
    if (w.status === 'accepted' && w.manager.status === 'asked') return { uids: w.manager.uids, who: 'manager', title: w.manager.title };
    return { uids: [], who: null, title: '' };
}
export const accepted = (f: Phase | undefined) => f?.owner?.status === 'accepted' && f.owner.manager.status === 'accepted';
async function asked(ctx: OrgContext, p: Obj, plan: Plan): Promise<Plan> {
    if (!plan.phases.some((f) => f.owner && f.owner.status === 'none')) return plan;
    const users = await orgUsers(ctx.orgId), now = nowIso(), sponsor = o(p.sponsor), out: Phase[] = [];
    for (const f of plan.phases) {
        const w = f.owner; if (!w || w.status !== 'none') { out.push(f); continue; }
        const u = users.find((x) => x.id === w.uid && active(x)); if (!u) throw new HttpError(400, `${f.name}: choose a person who works here.`);
        // The project manager accepted the whole project already.
        if (w.uid === str(o(p.manager).uid)) { out.push({ ...f, owner: { ...w, name: nameOfUser(u), status: 'accepted', askedAt: now, at: now, manager: { uids: [], title: '', status: 'accepted', byName: '', at: now } } }); continue; }
        const at = readAssignments(u.data.assignments).find((a) => a.type === 'primary')?.nodeId ?? '', head = at ? (await headsOf(ctx.orgId, at, [w.uid]))[0] : undefined;
        out.push({ ...f, owner: { ...w, name: nameOfUser(u), status: 'asked', askedAt: now, at: '', manager: { uids: head?.uids ?? [str(sponsor.uid)].filter(Boolean), title: head?.title ?? str(sponsor.name), status: 'none', byName: '', at: '' } } });
    }
    return { ...plan, phases: out };
}

// ----- Putting a plan in force -----

const DISC: Array<[RegExp, RegExp]> = [[/electric/i, /electric/i], [/structure|building|site|ground/i, /civil|struct/i], [/automation|control|digital/i, /instrument|automation|IT/i], [/safety/i, /safety|HSE/i], [/design|stud/i, /design|engineer/i], [/./, /mechan|equip|general/i]];
/** Budget lines and schedule that follow the plan, so that every register, report and purchase reads the same. */
async function follow(p: Obj, plan: Plan): Promise<Obj> {
    const lists = await (await import('./prj')).prjLists(), disc = lists.prjDisciplines.filter((x) => x.selectable), had = objs(p.wbs), tasks = objs(o(p.schedule).tasks), t = day();
    const find = (name: string) => { const hit = DISC.find(([a]) => a.test(name)); return (disc.find((x) => hit?.[1].test(x.label)) ?? disc[0])?.code ?? ''; };
    const wbs = plan.costs.flatMap((c) => { const w = had.find((x) => str(x.code) === c.wbs); if (!w && !(c.total > 0)) return []; return [{ code: c.wbs, name: c.name, discipline: str(w?.discipline) || find(c.name), parent: '', budget: c.total, owner: plan.phases.find((f) => f.id === c.parts[0]?.phase)?.owner?.name ?? '', scope: str(w?.scope), milestone: c.id }, ...had.filter((x) => str(x.code).startsWith(`${c.wbs}.`))]; });
    const next = nextCheck(plan), all = [...plan.phases.map((f) => f.start), ...plan.phases.map((f) => f.end)].filter(Boolean).sort();
    return { plan: lean(plan) as unknown as Fields, wbs, schedule: { tasks: tasksOf(plan).map((x) => { const w = tasks.find((y) => str(y.id) === x.id); return { ...x, resources: objs(w?.resources), ...(x.progress >= 100 ? { actualFinish: str(w?.actualFinish) || t } : {}) }; }) }, ...(next ? { phase: next.check, planPhase: next.phase } : {}), charter: { ...o(p.charter), start: plan.workSetup?.start || all[0] || '', finish: plan.workSetup?.end || all[all.length - 1] || '' } };
}
/** For the one place that follows the records. */
export const followPlan = follow;
/** Writes the plan in force, with the draft it came from. */
export async function putPlan(ctx: OrgContext, path: string, doc: Doc, plan: Plan, action: string, note: string, x: { override?: boolean; baseline?: string; also?: Parameters<typeof commitChecked>[0]; more?: Obj } = {}): Promise<void> {
    const p = doc.data, all = (await entriesOf(ctx.orgId, doc.id)) as unknown as Entry[], next: Obj = { ...p, ...x.more, ...(await follow(p, plan)) };
    if (x.baseline) try { const prev = objs(p.baselines) as unknown as Baseline[]; next.baselines = [...prev, { ...makeBaseline(x.baseline, objs(o(next.schedule).tasks) as unknown as Parameters<typeof makeBaseline>[1], budgetView(next, all).working, prev, { name: nameOfUser(ctx.me), at: nowIso() }), reason: note || x.baseline }].slice(-20); } catch { /* without dated work there is nothing to compare with yet */ }
    // Old baselines keep their finish and budget; their list of dates goes when the record gets full. The first and the last stay whole.
    { const l = objs(next.baselines), big = JSON.stringify(l).length > 150_000; if (big) next.baselines = l.map((b, n) => (n === 0 || n === l.length - 1 ? b : { ...b, tasks: [] })); }
    next.progressLog = withSnapshot(next, all);
    await commit(ctx, path, doc, next, action, note, x.override === true, x.also ?? []);
    await record(ctx, `org.prj.plan.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, `${doc.id} ${str(p.name)}`, note.slice(0, 400));
}

// ----- Money of a phase and its milestones -----

export interface Room { milestone: string; phase: string; money: number; used: number; left: number }
export const roomsOf = (plan: Plan, used: Record<string, number>): Room[] => plan.costs.flatMap((c) => c.parts.map((q) => { const u = used[`${c.id}|${q.phase}`] ?? 0; return { milestone: c.id, phase: q.phase, money: q.amount, used: u, left: r2(q.amount - u) }; }));
export interface Ask { wbs: string; phase: string; amount: number; lines: Obj[]; name: string }
/** Refuses a purchase that the plan does not carry: not approved, no person responsible, no purchase line, no money in the milestone or the year. */
export async function needPlan(orgId: string, currency: string, proj: Doc, asks: Ask[], except: { requirement?: string; order?: string } = {}, priceOnly = false): Promise<string[]> {
    const p = proj.data; if (isTest(p)) return [];
    if (!isObj(p.plan)) { if (p.planNeeded === true && !priceOnly) throw new HttpError(409, 'The phases, scopes and money of this project are not approved yet. Complete them in Phase plan first.'); return []; }
    const plan = readPlan(p.plan), used = usedMoney(await purchases(orgId, currency, (id) => id === proj.id), homeOf(plan), except), { rules } = await budgetRules(orgId), money = await fundingOf(orgId, proj), scopes = priceOnly ? null : await scopeDocs(orgId, proj.id), out: string[] = [], told: string[] = [], sums = new Map<string, number>(), phases = new Map<string, number>();
    for (const a of asks) {
        const c = costBy(plan, a.wbs), f = plan.phases.find((x) => x.id === a.phase) ?? plan.phases.find((x) => x.id === c?.parts[0]?.phase), q = c && f ? partOf(c, f.id) : undefined;
        if (!c || !f || !q) { if (!priceOnly) out.push(`${a.name}: choose a phase and one of its scope milestones`); continue; }
        const k = `${c.id}|${f.id}`, before = sums.get(k) ?? 0; sums.set(k, r2(before + a.amount)); phases.set(f.id, r2((phases.get(f.id) ?? 0) + a.amount));
        const left = r2(q.amount - (used[k] ?? 0) - before);
        // A percentage of a line can differ by a cent from the plan.
        if (a.amount > left + 0.05) told.push(`${a.name} needs ${fmt(a.amount)} and ${c.name} has ${fmt(Math.max(0, left))} left in ${f.name}. Move money in Phase plan`);
        if (priceOnly) continue;
        if (f.status === 'closed') out.push(`${f.name} is closed`);
        if (!accepted(f)) out.push(`${f.owner?.name || 'The person responsible'} has not accepted ${f.name} yet`);
        for (const l of a.lines) { const kind = str(l.type), hits = plan.items.filter((i) => splitOf(i).some((y) => y.on === c.id) && scopePurchases(i).some((x) => x.kind === kind && x.category === str(l.categoryCode) && (!str(l.subcategoryCode) || x.subcategory === str(l.subcategoryCode)))), named = hits.filter((i) => i.id === str(l.planItem)), these = named.length ? named : hits; if (these.length && scopes && !these.some((i) => statusOf(scopes, i, i) === 'confirmed')) out.push(`${these.map((i) => `${scopeCode(proj.id, i.id)} ${i.name}`).join(' or ')}: the project manager and the sponsor confirm this scope first`); if (!hits.length) out.push(`${str(l.requirement) || a.name}: no purchase line for this ${ITEM_KIND[kind as keyof typeof ITEM_KIND]?.toLowerCase() ?? 'kind'} category is planned under ${c.name} in ${f.name}`); }
    }
    // Money of a later year is spent now only when it is there and no other phase of this year needs it.
    if (!priceOnly) {
        const now = yearOf(day(), rules.startMonth), usedIn = (id: string) => r2(plan.costs.reduce((s, c) => s + (used[`${c.id}|${id}`] ?? 0), 0)), thisYear = (f: Phase) => r2(Object.entries(yearsOf(plan, f, rules.startMonth)).reduce((s, [y, v]) => s + (Number(y) <= now ? v : 0), 0));
        for (const [id, ask] of phases) { const f = plan.phases.find((x) => x.id === id)!, want = r2(usedIn(id) + ask); if (want <= thisYear(f) + 0.005) continue; const others = r2(plan.phases.filter((x) => x.id !== id).reduce((s, x) => s + Math.max(usedIn(x.id), x.status === 'closed' ? 0 : thisYear(x)), 0)), open = r2(Math.max(0, money.released - others)); if (want > open + 0.005) told.push(`${f.name} needs ${fmt(want)} and ${fmt(open)} is open for it now. The rest belongs to ${Object.keys(yearsOf(plan, f, rules.startMonth)).filter((y) => Number(y) > now).map((y) => yearLabel(Number(y), rules.startMonth)).join(', ') || 'a later year'}. Ask for the budget of that year or an early release in Projects › Budget`); }
    }
    if (out.length) throw new HttpError(409, `${Array.from(new Set(out)).join('. ')}.`);
    return Array.from(new Set(told));
}
/** The same money check for the price of an order. It tells; the approval of the order decides on the money (prjFunds.ts). */
export async function needPlanPrice(orgId: string, currency: string, order: Doc): Promise<string[]> {
    const told: string[] = [];
    const all = objs(order.data.lines), goods = all.reduce((s, l) => s + (Number(l.total) || 0), 0) || 1, rate = (Number(order.data.baseTotal) || 0) / goods, by = new Map<string, Map<string, Ask>>();
    if (isTest(order.data)) return told;
    for (const l of all) { const inv = o(l.investment); if (str(inv.kind) !== 'project') continue; const m = by.get(str(inv.id)) ?? new Map<string, Ask>(); for (const q of byPhase([inv], () => (Number(l.total) || 0) * rate)) { const k = `${q.wbs}|${q.phase}`, a = m.get(k) ?? { wbs: q.wbs, phase: q.phase, amount: 0, lines: [], name: 'This order' }; a.amount = r2(a.amount + q.amount); m.set(k, a); } by.set(str(inv.id), m); }
    for (const [id, m] of by) { const proj = await getDoc(`${root(orgId)}/prj_projects/${id}`); if (proj) told.push(...(await needPlan(orgId, currency, proj, [...m.values()], { order: order.id }, true))); }
    return told;
}

// ----- Payment by milestone -----

/** How much of an order the accepted milestones release, line by line. Lines bought before this rule keep the terms of their order. */
export async function milestonesReached(orgId: string, order: Obj, weights: Array<{ no: number; value: number }>): Promise<{ part: number; waits: string[] }> {
    const lines = objs(order.lines), plans = new Map<string, Plan | null>(), waits = new Set<string>(); let all = 0, open = 0;
    for (const w of weights) {
        const inv = o(lines.find((l) => Number(l.no) === w.no)?.investment), value = Math.max(0, w.value); all += value;
        if (str(inv.kind) !== 'project' || str(inv.pay) !== 'milestone') { open += value; continue; }
        const id = str(inv.id); if (!plans.has(id)) { const raw = await getDoc(`${root(orgId)}/prj_projects/${id}`), p = raw && (await followProject(orgId, raw)).doc; plans.set(id, p && isObj(p.data.plan) ? readPlan(p.data.plan) : null); }
        const plan = plans.get(id); if (!plan) continue;
        const list = objs(inv.shares).length ? objs(inv.shares) : [{ wbs: inv.wbs, pct: 100 }];
        for (const q of list) { const c = costBy(plan, str(q.wbs)), k = plan.controls.find((x) => x.id === c?.mark), pct = Number(q.pct) || 0; if (k?.done && !k.done.hold) open += (value * pct) / 100; else waits.add(`${c?.name ?? `Milestone ${str(q.wbs)}`}, ${fmt(r2(pct))}%`); }
    }
    return { part: all > 0 ? Math.min(1, open / all) : waits.size ? 0 : 1, waits: [...waits] };
}

// ----- What a phase still needs before it closes -----

/** Who accepts a reported milestone: the project manager, or the sponsor when the manager reported it. */
export const markTurn = (p: Obj, k: { sent?: { by: string } | null }): { uid: string; name: string } => { const boss = o(p.manager), y = k.sent && k.sent.by === str(boss.uid) ? o(p.sponsor) : boss; return { uid: str(y.uid), name: str(y.name) }; };
/** Who releases the money of a milestone that closed from the site log or a document: the project manager, or the sponsor when the manager entered some of it. */
export const payTurn = (p: Obj, plan: Plan, k: { id: string }, logs: Log[]): { uid: string; name: string } => { const boss = o(p.manager), of = new Set([k.id, ...plan.activities.filter((a) => a.milestone === k.id).map((a) => a.id)]), y = logs.some((l) => l.status === 'confirmed' && l.by === str(boss.uid) && l.rows.some((r) => of.has(r.id))) ? o(p.sponsor) : boss; return { uid: str(y.uid), name: str(y.name) }; };
const turnOpens = (p: Obj, uid: string) => [str(o(p.manager).uid), str(o(p.sponsor).uid)].includes(uid);
export function closeGaps(plan: Plan, f: Phase, buys: Purchase[]): string[] {
    const out: string[] = [], home = homeOf(plan), mine = buys.filter((b) => (b.split?.length ? b.split : [b]).some((q) => home(q.milestone, q.phase).endsWith(`|${f.id}`))), last = plan.phases.every((x) => x.id === f.id || x.status === 'closed');
    for (const k of plan.controls.filter((x) => x.phase === f.id && x.scope && !x.done && !plan.items.find((i) => i.id === x.scope)?.off)) { const i = plan.items.find((y) => y.id === k.scope)!; out.push(`${k.name} of ${i.name} is ${k.sent ? 'reported and not accepted yet' : 'not reached'}`); }
    for (const k of plan.controls.filter((x) => x.phase === f.id && !x.scope && !x.done && !x.step && !(last && x.check === 'closeout'))) out.push(`${k.name} is not reached`);
    for (const k of plan.controls.filter((x) => x.phase === f.id && x.done?.hold)) out.push(`The money of ${k.name} is not released yet`);
    const open = mine.filter((b) => b.step !== ''); if (open.length) out.push(`${open.length} purchase(s) are not received and paid`);
    return out;
}

// ----- Reading for the screens -----

/** The project team: the sponsor, the project manager and everyone who was named in it. */
export const membersOf = (p: Obj): string[] => [...new Set([str(o(p.sponsor).uid), str(o(p.manager).uid), ...objs(p.team).map((t) => str(t.uid))].filter(Boolean))];
const notFollowed = async (ctx: OrgContext, x: Loaded, id: string) => { const list = await purchases(ctx.orgId, str(x.p.currency), (k) => k === x.doc.id, isTest(x.p)), s = standings(x.plan, x.lists.lists, list, await knownOf(ctx.orgId, x.doc, x.plan, x.written))[id]; if (s) throw new HttpError(409, `MEMS follows this by itself${s.key === 'work' ? ', from its activities' : ` (${TRACK[s.key].toLowerCase()})`}. It stands at ${s.pct}% and nobody records it by hand.`); };
async function people(orgId: string) { return (await orgUsers(orgId)).filter(active).map((u) => ({ id: u.id, name: nameOfUser(u) })).sort((a, b) => a.name.localeCompare(b.name)); }
interface Loaded { startMonth: number; path: string; doc: Doc; p: Obj; plan: Plan; approved: boolean; written: boolean; lists: Awaited<ReturnType<typeof listsFor>>; isLead: boolean; mine: string[]; alone: boolean }
export async function openPlan(ctx: OrgContext, id: unknown, turned = false): Promise<Loaded> {
    requireProjects(ctx);
    const { path, doc } = await loadProject(ctx, str(id)); const d = doc.data, own = [str(o(d.manager).uid), str(o(d.sponsor).uid), str(d.createdBy), ...objs(d.team).map((t) => str(t.uid))].includes(ctx.uid);
    // The right to see projects opens those of the person's scope. Without it, only a part in this project does.
    if (!own && !(can(ctx, 'PRJ.view') && (await canSee(ctx, d))) && !objs(o(doc.data.plan).phases).some((f) => [str(o(f.owner).uid), ...(Array.isArray(o(o(f.owner).manager).uids) ? (o(o(f.owner).manager).uids as unknown[]).map(str) : [])].includes(ctx.uid)) && !objs(o(doc.data.plan).items).some((i) => str(o(i.owner).uid) === ctx.uid)) throw new HttpError(404, 'Project not found.');
    // A plan from before is written once in the new shape; the version before it keeps the plan as it was.
    if (isObj(d.plan) && Number(d.plan.form) !== 2 && !turned) {
        try { await putPlan(ctx, path, doc, readPlan(d.plan), 'plan moved to scopes with milestones', 'By MEMS. The version before this one keeps the old plan.'); } catch (e) { if (!(e instanceof HttpError) || e.status !== 409) throw e; }
        return openPlan(ctx, id, true);
    }
    const p = doc.data, [lists, { rules }] = await Promise.all([listsFor(ctx.orgId), budgetRules(ctx.orgId)]), x = planIn(p, lists.lists);
    return { startMonth: rules.startMonth, path, doc, p, ...x, lists, isLead: str(o(p.manager).uid) === ctx.uid, mine: x.plan.phases.filter((f) => f.owner?.uid === ctx.uid && accepted(f) && f.status !== 'closed').map((f) => f.id), alone: solo(ctx, p) };
}
/** Only orders whose price this reader may see contribute to a complete scope total. */
async function scopePurchasingStats(ctx: OrgContext, x: Loaded, scope: string) {
    const own = str(ctx.org.data.currencyCode), currency = str(x.p.currency), orders = (await listDocs(ordersPath(ctx.orgId))).filter((p) => isTest(p.data) === isTest(x.p) && objs(p.data.lines).some((l) => str(o(l.investment).kind) === 'project' && str(o(l.investment).id) === x.doc.id));
    let allowed = true; try { requireProcurement(ctx); } catch { allowed = false; }
    const [scopeRights, units, visibility, rates] = await Promise.all([allowed ? poScope(ctx) : Promise.resolve(null), allowed ? unitsOf(ctx.orgId) : Promise.resolve(null), allowed ? visibilityOf(ctx.orgId) : Promise.resolve(null), own === currency ? Promise.resolve([]) : currenciesFor(ctx.orgId, own, currency)]);
    const owned = units ? ownedCostCenters(units, ctx.me) : new Set<string>(), visible = (d: Doc) => { if (!scopeRights || !visibility) return false; const acc = accessFlags(ctx, d.data, scopeRights, owned); return acc.any && sees(ctx, acc, visibility, 'prices'); };
    return scopeOrderStats(orders.map((d) => ({ id: d.id, data: d.data, visible: visible(d) })), x.doc.id, scope, own === currency ? 1 : rates.find((r) => r.code === own)?.rate ?? 0);
}
const moneyOf = async (ctx: OrgContext, x: Loaded) => { const v = budgetView(x.p, (await entriesOf(ctx.orgId, x.doc.id)) as unknown as Entry[]); return { working: v.working, reserve: Math.max(0, v.contingencyLeft) }; };
/** What a draft needs, with the reserve that the sponsor may use. */
const needsOf = (x: Loaded, next: Plan, m: { working: number; reserve: number }): Change & { reserve: number } => {
    const over = r2(Math.max(0, planTotal(next) - m.working)), use = over > 0.005 && over <= m.reserve + 0.005 ? over : 0, c = changeOf(x.written ? x.plan : null, next, use ? m.working + use : m.working, x.startMonth), must = mustFor(x.lists.must, str(x.p.kind), str(x.p.size));
    const gone = must.filter((y) => (y.list === 'controls' && !next.controls.some((z) => z.code === y.code))); if (gone.length) { c.why.push(`Without ${gone.map((y) => x.lists.lists[y.list].find((e) => e.code === y.code)?.name ?? y.code).join(', ')}, which your organization asks for`); if (c.level === 'now' || c.level === 'lead') c.level = 'sponsor'; }
    if (use) { c.why.push(`${fmt(use)} of the reserve is used`); if (c.level !== 'authority') c.level = 'sponsor'; }
    return { ...c, reserve: use };
};
const draftOut = (d: Doc | null, ctx: OrgContext, p: Obj, approveHere: boolean) => { if (!d) return null; const t = planTurn(ctx, d.data, p, approveHere); return { id: d.id, status: str(d.data.status), plan: readPlan(d.data.plan), byName: str(d.data.byName), mine: str(d.data.by) === ctx.uid, sentAt: str(d.data.sentAt), why: Array.isArray(d.data.why) ? d.data.why.map(str) : [], over: Number(d.data.over) || 0, reserve: Number(d.data.reserve) || 0, note: str(d.data.note), returnReason: str(d.data.returnReason), returnedByName: str(o(d.data.returned).byName), steps: objs(d.data.steps).map((s) => ({ level: str(s.level), positionTitle: str(s.positionTitle), status: str(s.status), byName: str(s.byName) })), history: objs(d.data.history).slice(-30).reverse(), turn: t.turn, waits: t.why, override: t.override, baseRev: Number(d.data.baseRev) || 0 }; };
export type PlanDraft = NonNullable<ReturnType<typeof draftOut>>;

/** A compact baseline of the amounts and cost details, captured before a plan revision starts. */
const scopeBaseline = (p: Plan) => p.items.map((i) => ({ id: i.id, amount: itemMoney(i), signature: scopeSignature(i) }));
/** Recover a previous approved plan only when an older revision has a matching project snapshot. */
async function olderScopeBaselines(x: Loaded, docs: Array<Doc | null>) {
    const history = objs(x.p.history).filter((h) => ['phase plan approved', 'phase plan changed'].includes(str(h.action)));
    const revisions = [...new Set(docs.filter((d): d is Doc => !!d && str(d.data.status) === 'applied' && !Array.isArray(d.data.scopeBefore)).map((d) => Number(d.data.baseRev)).filter((v) => Number.isInteger(v) && v > 0 && v < x.plan.rev))].slice(0, 12);
    const found = await Promise.all(revisions.map(async (rev) => {
        const event = history[history.length - 1 - (x.plan.rev - rev)], version = Number(event?.version);
        if (!Number.isInteger(version) || version <= 0) return null;
        const snapshot = await getDoc(`${x.path}/versions/${String(version).padStart(6, '0')}`), plan = o(snapshot?.data.snapshot).plan;
        return isObj(plan) && Number(plan.rev) === rev ? [rev, scopeBaseline(readPlan(plan))] as const : null;
    }));
    return new Map(found.filter((r): r is NonNullable<typeof r> => !!r));
}
function scopeRevisions(docs: Array<Doc | null>, current: Plan, written: boolean, older: Awaited<ReturnType<typeof olderScopeBaselines>>) {
    const out = new Map<string, { id: string; draft: string; status: string; previous: number; proposed: number; reason: string }>();
    for (const d of docs.filter((x): x is Doc => !!x && !['withdrawn'].includes(str(x.data.status))).sort((a, b) => str(b.data.updatedAt).localeCompare(str(a.data.updatedAt)))) {
        if (!isObj(d.data.plan)) continue;
        // Older open drafts did not record a scope baseline. The current approved revision is a safe fallback only when its revision still matches the draft's base.
        const raw = Array.isArray(d.data.scopeBefore) ? objs(d.data.scopeBefore) : written && str(d.data.status) !== 'applied' && Number(d.data.baseRev) === current.rev ? scopeBaseline(current) : older.get(Number(d.data.baseRev)) ?? null;
        if (!raw) continue;
        const before = new Map<string, Obj>(raw.map((x): [string, Obj] => [str(x.id), x]));
        for (const i of readPlan(d.data.plan).items) { const b = before.get(i.id), live = current.items.find((x) => x.id === i.id); if (out.has(i.id) || (b && str(b.signature) === scopeSignature(i)) || (str(d.data.status) === 'applied' && (!live || scopeSignature(live) !== scopeSignature(i)))) continue; out.set(i.id, { id: i.id, draft: d.id, status: str(d.data.status), previous: Number(b?.amount) || 0, proposed: itemMoney(i), reason: str(d.data.returnReason).slice(0, 600) }); }
    }
    return [...out.values()];
}

/** The scope as it is being written, or as it is in force. */
const open = openPlan;
export function scopeNow(x: Pick<Loaded, 'plan' | 'written'>, docs: Array<Doc | null>, id: string): PlanItem | undefined {
    const live = x.plan.items.find((i) => i.id === id), mark = live ? scopeSignature(live) : '';
    for (const d of docs) { if (!d || ['applied', 'rejected', 'withdrawn'].includes(str(d.data.status)) || !isObj(d.data.plan)) continue; const i = readPlan(d.data.plan).items.find((y) => y.id === id); if (i && (!x.written || scopeSignature(i) !== mark)) return i; }
    return live;
}
const liveOf = (x: { written: boolean; plan: Plan }, id: string) => (x.written ? x.plan.items.find((i) => i.id === id) : undefined);
/** Old scopes with their own category are one purchase line; every other scope needs its lines, each with its taxes. */
const taxGapOf = (i: PlanItem) => (i.off || (i.scope?.estimate !== 'detailed' && i.category) ? '' : scopeTaxGap(i.scope));
/** Why nobody can confirm a scope of this project yet. */
const noSigners = (p: Obj, alone: boolean): string => { const m = str(o(p.manager).uid), s = str(o(p.sponsor).uid); return alone ? '' : !m && !s ? 'Name a project manager and a sponsor first.' : !m ? 'Name a project manager first.' : !s ? 'Name a sponsor first.' : m === s ? `${str(o(p.manager).name)} is both project manager and sponsor. Two different people must confirm, so name another sponsor.` : ''; };
/** Scopes that both persons must confirm before this plan goes for approval: all of a first plan, afterwards those whose cost changed. */
const unconfirmed = (x: Loaded, next: Plan, scopes: ScopeDocs) => next.items.filter((i) => { const live = x.written ? x.plan.items.find((y) => y.id === i.id) : undefined; if (!(itemMoney(i) > 0) || statusOf(scopes, i, live, x.written ? x.plan.rev : undefined) === 'confirmed') return false; return !live || scopeSignature(live) !== scopeSignature(i); }).map((i) => `${scopeCode(x.doc.id, i.id)} ${i.name}: to be confirmed by the project manager and the sponsor`);
export const draftsOf = (orgId: string, id: string, plan: Plan) => Promise.all([id, ...plan.phases.map((f) => `${id}__${f.id}`)].map((k) => getDoc(planPath(orgId, k))));
export const draftDocs = (ctx: OrgContext, x: Loaded) => draftsOf(ctx.orgId, x.doc.id, x.plan);

const LIST = ['costs', 'controls', 'activities'] as const;

async function save(ctx: OrgContext, key: string, prior: Doc | null, patch: Obj, action: string, note: string, p: Obj, override = false): Promise<void> {
    const now = nowIso(), data = { ...(prior?.data ?? { projectId: key.split('__')[0], createdAt: now }), projectName: str(p.name), nodeId: str(p.nodeId), currency: str(p.currency), ...testMark(ctx, false, p), ...patch, updatedAt: now, history: [...objs(prior?.data.history), { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 1000), override }].slice(-300) } as Fields;
    if (!(await writeDoc(planPath(ctx.orgId, key), data, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this plan. Open it again.');
    await record(ctx, `org.prj.plan.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, key, note.slice(0, 1000));
}
/** Lines of a draft that asked for a missing group and now have one are answered. */
async function settleAsks(ctx: OrgContext, x: Loaded, plan: Plan): Promise<void> {
    for (const a of await listDocs(`${root(ctx.orgId)}/prj_list_requests`)) if (str(a.data.projectId) === x.doc.id && str(a.data.status) !== 'closed' && !plan.items.some((i) => i.id === str(a.data.item) && i.ask)) await writeDoc(`${root(ctx.orgId)}/prj_list_requests/${a.id}`, { ...a.data, status: 'closed', updatedAt: nowIso() }, { updateTime: a.updateTime });
}

const read_ = new WeakMap<object, Plan>(), readOnce = (raw: object): Plan => { const had = read_.get(raw); if (had) return had; const p = readPlan(raw); read_.set(raw, p); return p; };
/** What is still to be placed, in the version of the plan the scope is written in. */
const placeNow = (x: Pick<Loaded, 'plan' | 'written'>, docs: Array<Doc | null>, i: PlanItem): string => { const l = docs.flatMap((d) => (d && !['applied', 'rejected', 'withdrawn'].includes(str(d.data.status)) && isObj(d.data.plan) ? [readOnce(d.data.plan)] : [])), p = l.find((y) => y.items.some((z) => z.id === i.id)) ?? x.plan; return placeGap(p, p.items.find((z) => z.id === i.id) ?? i); };
/** Every scope that waits for an answer, and the people it waits for: the signers, or the project manager while something is missing. */
export function scopeWaits(x: Loaded, docs: Array<Doc | null>, scopes: ScopeDocs): Array<{ item: PlanItem; uids: string[]; step: string }> {
    const ids = [...new Set([...x.plan.items, ...docs.flatMap((d) => (d && !['applied', 'rejected', 'withdrawn'].includes(str(d.data.status)) && isObj(d.data.plan) ? readPlan(d.data.plan).items : []))].map((i) => i.id))], manager = str(o(x.p.manager).uid), sponsor = str(o(x.p.sponsor).uid), stop = noSigners(x.p, x.alone), rev = x.written ? x.plan.rev : undefined;
    return ids.flatMap((id) => {
        const item = scopeNow(x, docs, id); if (!item || item.off || !(itemMoney(item) > 0)) return [];
        const status = statusOf(scopes, item, liveOf(x, id), rev), w = status === 'waiting' ? o(scopes.get(id)?.data.pending) : {}; if (status === 'confirmed') return [];
        const gap = taxGapOf(item) || placeNow(x, docs, item); if (gap || stop || status === 'returned') return manager ? [{ item, uids: [manager], step: status === 'returned' ? 'Correct the rejected scope cost' : gap ? `Complete it: ${gap}` : stop }] : [];
        const uids = [...new Set([...(str(o(w.manager).uid) ? [] : [manager]), ...(str(o(w.sponsor).uid) ? [] : [sponsor])])].filter(Boolean);
        return uids.length ? [{ item, uids, step: status === 'increase' || typeof scopes.get(id)?.data.amount === 'number' ? 'Approve the higher price' : 'Confirm the scope' }] : [];
    });
}
/** Whether the purchases under a milestone all passed its step. */
export const projectFactsReach = (plan: Plan, buys: Purchase[]) => { const home = homeOf(plan); return (k: Plan['controls'][number]) => { const here = buys.filter((b) => home(b.milestone, b.phase).split('|')[1] === k.phase); return here.length > 0 && here.every((b) => b.reached > STEP_KEYS.indexOf(k.step as never)); }; };

/** What the browser sent, or a plain message about what is wrong with it. */
const heard = <T>(fn: () => T): T => { try { return fn(); } catch (e) { return bad(e); } };
export const prjPlanRoutes = {
    'POST /api/org/prj/plan/get': [
        orgRoute('org.prj.plan.get', 'PRJ.idea', async (ctx) => {
            const before = await open(ctx, ctx.body.id), list = await purchases(ctx.orgId, str(before.p.currency), (id) => id === before.doc.id, isTest(before.p)), moved = await followProject(ctx.orgId, before.doc, { buys: list, lists: before.lists }), x = moved.changed ? await open(ctx, ctx.body.id) : before, { p, doc } = x, [rt, m, docs, funding, { rules }, users, { rules: idea }, tax, currencies] = await Promise.all([rights(ctx, p), moneyOf(ctx, x), Promise.all([doc.id, ...x.plan.phases.map((f) => `${doc.id}__${f.id}`)].map((k) => getDoc(planPath(ctx.orgId, k)))), fundingOf(ctx.orgId, doc), budgetRules(ctx.orgId), people(ctx.orgId), ideaRules(ctx.orgId), purchaseTaxes(ctx.orgId, str(p.nodeId)), currenciesFor(ctx.orgId, str(ctx.org.data.currencyCode), str(p.currency))]), buys = await withTurns(ctx, list), used = usedMoney(buys, homeOf(x.plan)), drafts = docs.map((d) => draftOut(d, ctx, p, rt.approve)).filter((d): d is PlanDraft => !!d && !['applied', 'rejected', 'withdrawn'].includes(d.status)), own = drafts.find((d) => (d.id === doc.id ? x.isLead || x.alone : x.mine.some((f) => d.id.endsWith(`__${f}`)))) ?? null, base = own?.plan ?? x.plan;
            const live = str(p.status) === 'active', lead = live && (x.isLead || (ctx.testMode === true && rt.manage)), days = idea.team.answerDays, older = await olderScopeBaselines(x, docs), scopes = await scopeDocs(ctx.orgId, doc.id), boss = str(o(p.manager).uid) === ctx.uid, spon = str(o(p.sponsor).uid) === ctx.uid;
            const ids = [...new Set([...x.plan.items, ...drafts.flatMap((d) => d.plan.items)].map((i) => i.id))], scopeStates = Object.fromEntries(ids.flatMap((id) => { const i = scopeNow(x, docs, id); if (!i) return []; const was = liveOf(x, id), status = statusOf(scopes, i, was, x.written ? x.plan.rev : undefined), r = scopes.get(id)?.data ?? {}, w = o(status === 'waiting' ? r.pending : status === 'confirmed' ? r : {}), open = live && itemMoney(i) > 0 && status !== 'confirmed'; return [[id, { status, hidden: isObj(r.hidden), ...figuresOf(scopes, was, i, x.written ? x.plan.rev : undefined), increases: (was ?? approvedScopeSnapshot(scopes.get(id), [])) ? scopeCostIncreases((was ?? approvedScopeSnapshot(scopes.get(id), []))!, i) : [], evidence: costEvidenceOf(scopes.get(id)), canRecord: live && (boss || spon || x.alone), lineSerial: Math.max(Number(r.lineSerial) || 0, maxLineNumber(i.scope?.lines, was?.scope?.lines)), taxGap: taxGapOf(i), place: open ? placeNow(x, docs, i) : '', stop: open ? noSigners(p, x.alone) : '', /** Agreed, and the plan that carries it is not in force yet. */ toSend: x.written && status === 'confirmed' && (!was || scopeSignature(was) !== scopeSignature(i)), needsReason: open && needsReason(scopes, was, i, x.written ? x.plan.rev : undefined), why: str(w.reason), reviews: reviewsOf(scopes.get(id)).slice(0, 100), amount: itemMoney(i), confirmed: typeof r.amount === 'number' ? r.amount : null, manager: { name: str(o(w.manager).name), at: str(o(w.manager).at) }, sponsor: { name: str(o(w.sponsor).name), at: str(o(w.sponsor).at) }, reason: status === 'returned' ? `${str(o(r.returned).name)}: ${str(o(r.returned).reason)}` : '', mine: open && ((boss && !str(o(w.manager).uid)) || (spon && !str(o(w.sponsor).uid)) || x.alone), mayReturn: open && (boss || spon || x.alone) }]]; }));
            const versions = [x.plan, ...drafts.map((d) => d.plan)], logs = await logsOf(ctx.orgId, doc.id), known = await knownOf(ctx.orgId, doc, { ...x.plan, items: [...new Map(versions.flatMap((v) => v.items).map((i) => [i.id, i])).values()] }, x.written), track: Record<string, Standing> = Object.assign({}, ...versions.reverse().map((v) => standings(v, x.lists.lists, list, known)));
            // The in-force plan is authoritative. Before the first plan, use only the exact cost signed by both people.
            const candidates = [x.plan, ...drafts.map((d) => d.plan)], approvedScopes = Object.fromEntries(ids.flatMap((id) => {
                const item = x.written ? liveOf(x, id) : approvedScopeSnapshot(scopes.get(id), candidates.flatMap((p) => p.items.filter((i) => i.id === id)));
                return item ? [[id, item]] : [];
            }));
            return {
                track, approvePhases: await approvePhases(ctx, x), at: nowIso(), members: membersOf(p), sums: sumsOf(logs), logsWait: logs.filter((l) => l.status === 'waiting').length,
                taxes: tax.options, taxEntity: tax.entity, currencies, scopeStates, approvedScopes, scopeGaps: unconfirmed(x, base, scopes), managerName: str(o(p.manager).name), sponsorName: str(o(p.sponsor).name),
                id: doc.id, name: str(p.name), currency: str(p.currency), status: str(p.status), kind: str(p.kind), size: str(p.size), test: isTest(p), plan: x.plan, approved: x.approved, written: x.written, drafts, scopeRevisions: scopeRevisions(docs, x.plan, x.written, older), own: own?.id ?? '', money: m, rooms: roomsOf(x.plan, used), buys, startMonth: rules.startMonth,
                years: funding.years.map((y) => ({ fy: y.fy, label: y.label, net: y.net, ahead: y.ahead })), funded: funding.funded, today: day(),
                lists: ctx.body.lists === false ? null : Object.fromEntries(LIST.map((n) => [n, x.lists.lists[n]])), must: mustFor(x.lists.must, str(p.kind), str(p.size)), checks: checksOf(p), users,
                gaps: planGaps(base, rules), notes: planNotes(base), needs: needsOf(x, base, m), progress: planProgress(x.plan),
                marks: Object.fromEntries(x.written ? x.plan.controls.filter((k) => k.scope).map((k) => { const i = x.plan.items.find((y) => y.id === k.scope), f = x.plan.phases.find((y) => y.id === k.phase), t = markTurn(p, k), open = live && f?.status !== 'closed' && !!i && !i.off, sure = !!i && statusOf(scopes, i, i, x.plan.rev) === 'confirmed', first = marksOf(x.plan, k.scope!), ahead = x.plan.smart ? firstOf(x.plan, k.id)[0] : first.slice(0, first.findIndex((y) => y.id === k.id)).find((y) => !y.done && !y.sent), own = i?.owner?.uid === ctx.uid || f?.owner?.uid === ctx.uid || x.isLead || x.alone;
                    const self = !!track[k.id]; return [k.id, { report: open && sure && !self && !k.sent && !k.done && !ahead && own, pay: live && f?.status !== 'closed' && !!k.done?.hold && (payTurn(p, x.plan, k, logs).uid === ctx.uid || x.alone), payer: k.done?.hold ? payTurn(p, x.plan, k, logs).name : '', accept: open && !!k.sent && !k.done && ((t.uid === ctx.uid && k.sent.by !== ctx.uid) || x.alone), reopen: open && !self && !!k.done && (turnOpens(p, ctx.uid) || x.alone), waits: t.name, stop: !open || k.sent ? '' : !sure ? 'The project manager and the sponsor confirm this scope first.' : ahead ? `First ${ahead.name}.` : '' }]; }) : []),
                closing: Object.fromEntries(x.plan.phases.map((f) => [f.id, closeGaps(x.plan, f, buys)])), answer: Object.fromEntries(x.plan.phases.map((f) => { const t = ownerTurn(f, days); return [f.id, { who: t.who, title: t.title, mine: t.uids.includes(ctx.uid) || (!!t.who && x.alone) }]; })),
                can: { lead, phases: live ? (lead ? x.plan.phases.map((f) => f.id) : x.mine) : [], close: live && (str(o(p.sponsor).uid) === ctx.uid || x.alone), setup: can(ctx, 'PRJ.setup') },
            };
        }),
    ],
    'POST /api/org/prj/plan/line-logs': [
        orgRoute('org.prj.plan.line_logs', 'PRJ.idea', async (ctx) => {
            const x = await open(ctx, ctx.body.id), scope = str(ctx.body.scope), line = str(ctx.body.line);
            if (!/^I\d{1,3}$/.test(scope) || !/^L\d{1,4}$/.test(line)) throw new HttpError(400, 'Choose a scope and requirement.');
            const d = (await scopeDocs(ctx.orgId, x.doc.id)).get(scope);
            return { line: lineLogsOf(d, line), scope: lineScopeDecisionsOf(d) };
        }),
    ],
    // Keeps what was written, complete or not.
    'POST /api/org/prj/plan/save': [
        orgRoute('org.prj.plan.save', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-plan', ctx.uid, 600, 3600);
            const x = await open(ctx, ctx.body.id), phase = str(ctx.body.phase), key = phase ? `${x.doc.id}__${phase}` : x.doc.id, prior = await getDoc(planPath(ctx.orgId, key)), s = str(prior?.data.status) as DraftStatus;
            const rt = await rights(ctx, x.p); if (phase ? !x.mine.includes(phase) && !x.alone : !x.isLead && !(ctx.testMode === true && rt.manage)) throw new HttpError(403, phase ? 'Only the person responsible for this phase changes it.' : 'Only the project manager writes the plan.');
            if (str(x.p.status) !== 'active') throw new HttpError(409, 'The project is not active.');
            if (OPEN.includes(s)) throw new HttpError(409, 'This plan is with its approver. Take it back first.');
            const said = heard(() => readPlan(ctx.body.plan)), had = prior && isObj(prior.data.plan) ? readPlan(prior.data.plan) : null, scopes = await scopeDocs(ctx.orgId, x.doc.id), known = x.written ? [x.plan, ...(had ? [had] : [])] : [had ?? x.plan], stay = keepScopes(ctx, said, known); let next = rollUp(scheduled(stay.plan, phase)); if (phase && JSON.stringify(next.workSetup ?? null) !== JSON.stringify(x.plan.workSetup ?? null)) throw new HttpError(403, 'Only the project manager changes the project setup.'); try { settlePlan(x.lists.lists, next, x.plan, prior && isObj(prior.data.plan) ? readPlan(prior.data.plan) : undefined); } catch (e) { return bad(e); }
            const new_ = strangers(next, membersOf(x.p), known); if (new_.length) throw new HttpError(409, `${new_.slice(0, 5).join(', ')}: not in the project team. Choose someone of the team, or press Include everyone and choose again.`);
            const touched = x.written ? closedTouched(x.plan, next) || acceptedTouched(x.plan, next) || (phase ? outsidePhase(x.plan, next, phase) : '') : ''; if (touched) throw new HttpError(409, touched);
            if (stay.disabled.length) { const buys = await purchases(ctx.orgId, str(x.p.currency), (id) => id === x.doc.id, isTest(x.p)); for (const i of stay.disabled) { const b = buys.filter((y) => y.items.includes(i.id)); if (b.length) throw new HttpError(409, `${scopeCode(x.doc.id, i.id)} ${i.name} has purchases: ${b.slice(0, 4).map((y) => y.ref || y.title).join(', ')}. Cancel them before you disable it.`); } }
            await checkCatalogue(next, known); await checkMoney(ctx, x.p, next, known); await checkLaborLimit(ctx, x.doc, next, known); if (!phase) try { next = withScopeWork(next, confirmedIds(scopes, next).filter((id) => known.some((y) => y.items.some((i) => i.id === id))), x.written ? x.plan : had ?? undefined); } catch (e) { return bad(e); }
            if (sizeOfPlan(next) > ROOM) throw new HttpError(409, 'This plan is too large to keep. Remove milestones or activities you do not need.');
            const keep = s === 'returned';
            const continuing = !['applied', 'rejected', 'withdrawn'].includes(s) && Array.isArray(prior?.data.scopeBefore) && Number(prior?.data.baseRev) === x.plan.rev, baseline = continuing ? objs(prior?.data.scopeBefore) : scopeBaseline(x.written ? x.plan : prior && isObj(prior.data.plan) ? readPlan(prior.data.plan) : x.plan);
            await save(ctx, key, prior, { ...(prior && isObj(prior.data.plan) && Number(o(prior.data.plan).form) !== 2 ? { planBefore: prior.data.plan } : {}), status: keep ? 'returned' : 'draft', phase, plan: lean({ ...next, rev: x.plan.rev }) as unknown as Fields, scopeBefore: baseline, baseRev: x.plan.rev, by: ctx.uid, byName: nameOfUser(ctx.me), ...(keep ? {} : { steps: [], returned: null, returnReason: '' }) }, prior || x.written ? 'plan edited' : 'plan started', planDiff(prior ? readPlan(prior.data.plan) : x.plan, next).join('. ') || 'Dates worked out again', x.p);
            await settleAsks(ctx, x, next); await syncScopes(ctx, x.p, x.doc.id, next, known, scopes, x.written ? x.plan : undefined);
            const m = await moneyOf(ctx, x), { rules } = await budgetRules(ctx.orgId);
            return { ok: true, id: key, gaps: planGaps(next, rules), notes: planNotes(next), needs: needsOf(x, next, m) };
        }),
    ],
    // Checks a scope while its form is still open, with the same rules as saving, so that nothing wrong enters the plan.
    'POST /api/org/prj/plan/check': [
        orgRoute('org.prj.plan.check', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-plan-check', ctx.uid, 600, 3600);
            const x = await open(ctx, ctx.body.id), phase = str(ctx.body.phase), rt = await rights(ctx, x.p); if (phase ? !x.mine.includes(phase) && !x.alone : !x.isLead && !(ctx.testMode === true && rt.manage)) throw new HttpError(403, 'Only the project manager or the person responsible for the phase changes a scope.');
            const prior = await getDoc(planPath(ctx.orgId, phase ? `${x.doc.id}__${phase}` : x.doc.id)), had = prior && isObj(prior.data.plan) ? readPlan(prior.data.plan) : null, known = x.written ? [x.plan, ...(had ? [had] : [])] : [had ?? x.plan], next = heard(() => readPlan({ phases: [...x.plan.phases, ...(had?.phases ?? [])], items: [ctx.body.item] }));
            await checkCatalogue(next, known); await checkMoney(ctx, x.p, next, known); await checkLaborLimit(ctx, x.doc, next, known); return { ok: true };
        }),
    ],
    // How long the supplier really needs: the delivery time of the order, or of the quotation that was recommended. No price is given.
    'POST /api/org/prj/plan/lead': [
        orgRoute('org.prj.plan.lead', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-plan-lead', ctx.uid, 300, 3600);
            const x = await open(ctx, ctx.body.id), all = await purchases(ctx.orgId, str(x.p.currency), (id) => id === x.doc.id, isTest(x.p)), cases = all.some((b) => !b.orderId) ? await listDocs(`${root(ctx.orgId)}/procurement_quotations`) : [], out = new Map<string, { scope: string; days: number; from: 'order' | 'quotation'; ref: string; since: string }>();
            for (const b of all) {
                const order = b.orderId ? await getDoc(`${ordersPath(ctx.orgId)}/${b.orderId}`) : null, quotes = order ? [] : cases.filter((c) => str(c.data.requirementId) === b.requirementId && str(c.data.status) !== 'cancelled' && isObj(c.data.recommendation)).flatMap((c) => objs(c.data.quotes).filter((q) => str(q.id) === str(o(c.data.recommendation).quoteId)));
                if (b.step === '' || (order && str(order.data.deliveredAt))) continue;
                const days = Math.max(0, ...(order ? objs(order.data.lines).filter((l) => str(l.requirementId) === b.requirementId).map((l) => Number(l.leadTimeDays) || 0) : quotes.flatMap((q) => [Number(q.leadTimeDays) || 0, ...objs(q.lines).map((l) => Number(l.leadTimeDays) || 0)]))); if (!(days > 0)) continue;
                for (const scope of b.items) { const was = out.get(scope); if (!was || (order && was.from === 'quotation') || (days > was.days && (!!order === (was.from === 'order')))) out.set(scope, { scope, days: Math.min(1500, Math.ceil(days)), from: order ? 'order' : 'quotation', ref: b.ref, since: order ? (str(order.data.sentAt) || str(order.data.approvedAt)).slice(0, 10) : '' }); }
            }
            return { leads: [...out.values()] };
        }),
    ],
    'POST /api/org/prj/plan/send': [
        orgRoute('org.prj.plan.send', 'PRJ.idea', async (ctx) => {
            const key = str(ctx.body.draft); if (!ID.test(key)) throw new HttpError(400, 'Choose the plan.');
            const x = await open(ctx, key.split('__')[0]), prior = await getDoc(planPath(ctx.orgId, key)), d = prior?.data ?? {}, s = str(d.status), note = str(ctx.body.note).trim().slice(0, 1000);
            if (!prior || !['draft', 'returned'].includes(s)) throw new HttpError(409, 'There is no plan to send.');
            if (str(d.by) !== ctx.uid) throw new HttpError(403, 'The person who wrote it sends it.');
            if (Number(d.baseRev) !== x.plan.rev && x.written) throw new HttpError(409, 'The plan in force changed since you started. Open your plan, check it and save it again.');
            const { rules } = await budgetRules(ctx.orgId), next = readPlan(d.plan), gaps = planGaps(next, rules); if (gaps.length) throw new HttpError(409, `Still needed. ${gaps.slice(0, 12).join('. ')}${gaps.length > 12 ? `. And ${gaps.length - 12} more` : ''}.`);
            const wait = unconfirmed(x, next, await scopeDocs(ctx.orgId, x.doc.id)); if (wait.length) throw new HttpError(409, `Scopes to confirm. ${wait.slice(0, 8).join('. ')}${wait.length > 8 ? `. And ${wait.length - 8} more` : ''}.`);
            sure(ctx.body, 'the phases, dates and money are right');
            if (!str(o(x.p.sponsor).uid)) throw new HttpError(409, 'Appoint the sponsor of the project first.');
            await keepUsed(ctx, x, next);
            const m = await moneyOf(ctx, x), need = needsOf(x, next, m); if (need.level !== 'now' && note.length < 10) throw new HttpError(400, 'Say why, in at least 10 characters.');
            const back = o(d.returned), patch: Obj = { why: need.why, level: need.level, over: need.over, reserve: need.reserve, note, sentAt: nowIso(), returnReason: '', returned: null };
            const lead = str(d.phase) === '' || x.isLead, first = need.level === 'now' || (need.level === 'lead' && lead) ? '' : !lead ? 'lead_review' : 'sponsor_review';
            if (!first) { await apply(ctx, x, prior, next, patch, false); return { ok: true, status: 'applied' }; }
            // A corrected plan goes straight back to the person who returned it.
            const order: string[] = ['lead_review', 'sponsor_review', 'authority'], to = str(back.at) && order.indexOf(str(back.at)) > order.indexOf(first) && (need.level === 'authority' || str(back.at) !== 'authority') ? str(back.at) : first;
            if (to === 'authority') patch.steps = (await steps(ctx, x, need.over)).map((y) => objs(d.steps).find((z) => str(z.level) === y.level && str(z.status) === 'approved') ?? y);
            await save(ctx, key, prior, { ...patch, status: to }, s === 'returned' ? 'corrected plan sent back' : 'plan sent', `${need.why.join('; ')}${note ? `. ${note}` : ''}`, x.p);
            return { ok: true, status: to };
        }),
    ],
    'POST /api/org/prj/plan/decide': [
        orgRoute('org.prj.plan.decide', 'PRJ.idea', async (ctx) => {
            const key = str(ctx.body.id); if (!ID.test(key)) throw new HttpError(400, 'Choose the plan.');
            const x = await open(ctx, key.split('__')[0]), prior = await getDoc(planPath(ctx.orgId, key)), act = str(ctx.body.action); if (!prior) throw new HttpError(404, 'Plan not found.');
            const d = prior.data, s = str(d.status), rt = await rights(ctx, x.p), now = nowIso(), me = { by: ctx.uid, byName: nameOfUser(ctx.me), at: now };
            if (act === 'take_back') { if (!OPEN.includes(s as DraftStatus) || (str(d.by) !== ctx.uid && !x.alone)) throw new HttpError(403, 'The person who sent it takes it back.'); await save(ctx, key, prior, { status: 'draft', steps: [] }, 'plan taken back', '', x.p); return { ok: true }; }
            if (act === 'drop') { if (!['draft', 'returned'].includes(s) || (str(d.by) !== ctx.uid && !x.isLead && !x.alone)) throw new HttpError(403, 'The person who wrote it removes it.'); if (!x.written && x.p.planNeeded === true) throw new HttpError(409, 'The first plan stays until it is approved.'); await save(ctx, key, prior, { status: 'withdrawn' }, 'plan withdrawn', '', x.p); return { ok: true }; }
            const t = planTurn(ctx, d, x.p, rt.approve); if (!t.turn) throw new HttpError(403, t.why || 'Nothing waits for your decision here.'); if (t.override) bypass(ctx, `prj.plan.${t.turn}`);
            if (act === 'return') { const why = reason(ctx.body, 'Say what must change'); await save(ctx, key, prior, { status: 'returned', returnReason: why, returned: { ...me, at: s } }, 'plan returned', why, x.p, t.override); return { ok: true }; }
            if (act === 'reject') { if (!x.written) throw new HttpError(409, 'Return the first plan instead, so that it can be corrected.'); const why = reason(ctx.body, 'Give the reason'); await save(ctx, key, prior, { status: 'rejected', returnReason: why }, 'plan rejected', why, x.p, t.override); await reviewedWithPlan(ctx, x.p, x.doc.id, readPlan(d.plan), x.plan, false, why, t.override); return { ok: true }; }
            if (act !== 'approve') throw new HttpError(400, 'Unknown action.');
            sure(ctx.body, 'you checked the phases, dates and money');
            if (Number(d.baseRev) !== x.plan.rev && x.written) throw new HttpError(409, 'The plan in force changed since this was written. Return it, so that it can be checked again.');
            const next = readPlan(d.plan); await keepUsed(ctx, x, next); const m = await moneyOf(ctx, x), need = needsOf(x, next, m), note = str(ctx.body.note).trim().slice(0, 600);
            if (t.turn === 'lead' && (need.level === 'sponsor' || need.level === 'authority')) { await save(ctx, key, prior, { status: 'sponsor_review' }, 'confirmed by the project manager', note, x.p, t.override); return { ok: true, status: 'sponsor_review' }; }
            if (t.turn === 'sponsor' && need.level === 'authority') { await save(ctx, key, prior, { status: 'authority', over: need.over, steps: await steps(ctx, x, need.over) as unknown as Fields[] }, 'approved by the sponsor', note, x.p, t.override); return { ok: true, status: 'authority' }; }
            if (t.turn === 'authority') {
                const cur = step(d)!, list = objs(d.steps).map((y) => (str(y.level) === cur.level ? { ...y, status: 'approved', ...me, note, override: t.override } : y));
                if (need.over > (Number(d.over) || 0) + 0.005) throw new HttpError(409, 'The budget of the project changed since. Return the plan, so that its amount is approved again.');
                if (list.some((y) => str(y.status) === 'pending')) { await save(ctx, key, prior, { steps: list as Fields[] }, `approved level ${cur.level}`, note, x.p, t.override); return { ok: true, status: 'authority' }; }
                await changeFromBudget(ctx, x.doc.id, need.over, str(d.note) || 'Approved with the phase plan', `PLAN-${key}-${Number(d.baseRev) + 1}`);
                await apply(ctx, x, prior, next, { steps: list }, t.override, note); return { ok: true, status: 'applied' };
            }
            if (need.reserve > 0) await drawContingency(ctx, x.doc, need.reserve, `Released by the sponsor with the phase plan. ${str(d.note)}`.slice(0, 500), `PLAN-${key}-${Number(d.baseRev) + 1}`);
            await apply(ctx, x, prior, next, {}, t.override, note); return { ok: true, status: 'applied' };
        }),
    ],
    // The project manager and the sponsor confirm each scope. When both have, its activities are added.
    'POST /api/org/prj/plan/scope': [
        orgRoute('org.prj.plan.scope', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-plan', ctx.uid, 600, 3600);
            const x = await open(ctx, ctx.body.id), id = x.doc.id, act = str(ctx.body.action), asked = objs(ctx.body.items).slice(0, 100), docs = await draftDocs(ctx, x), scopes = await scopeDocs(ctx.orgId, id), boss = str(o(x.p.manager).uid) === ctx.uid, spon = str(o(x.p.sponsor).uid) === ctx.uid;
            if (act === 'cost_stats') {
                const i = scopeNow(x, docs, str(ctx.body.scope)); if (!i) throw new HttpError(404, 'Scope not found.');
                return scopePurchasingStats(ctx, x, i.id);
            }
            if (str(x.p.status) !== 'active') throw new HttpError(409, 'The project is not active.');
            if (!boss && !spon && !x.alone) throw new HttpError(403, 'The project manager and the sponsor confirm the scopes.');
            if (act === 'record_cost') {
                const i = scopeNow(x, docs, str(ctx.body.scope));
                if (!i) throw new HttpError(404, 'Scope not found.');
                const override = !boss && !spon; if (override) bypass(ctx, 'prj.plan.scope_cost');
                await recordScopeCost(ctx, x.p, id, i, scopes, ctx.body, override);
                return { ok: true };
            }
            // Hidden scopes only leave the list. Their cost, their approvals and their reviews stay as they are.
            if (act === 'hide' || act === 'show') {
                const list = asked.map((a) => { const i = scopeNow(x, docs, str(a.id)); if (!i) throw new HttpError(404, 'Scope not found.'); return i; }); if (!list.length) throw new HttpError(400, 'Choose the scope.');
                if (!boss && !spon) bypass(ctx, 'prj.plan.scope');
                const changed = await hideScopes(ctx, x.p, id, list, scopes, act === 'hide', !boss && !spon); return { ok: true, changed };
            }
            const stop = noSigners(x.p, x.alone); if (stop) throw new HttpError(409, stop);
            if (!asked.length) throw new HttpError(400, 'Choose the scope.');
            // Everything is checked before anything is written.
            const work = asked.map((a) => { const i = scopeNow(x, docs, str(a.id)); if (!i) throw new HttpError(404, 'Scope not found.'); if (!(itemMoney(i) > 0)) throw new HttpError(409, `${i.name}: enter its cost first.`); if (Math.abs(itemMoney(i) - Number(a.amount)) > 0.005) throw new HttpError(409, `${i.name} changed meanwhile. Open it again.`); return i; });
            if (act === 'return') { const why = reason(ctx.body, 'Say what must change'); for (const i of work) { if (statusOf(scopes, i, liveOf(x, i.id), x.written ? x.plan.rev : undefined) === 'confirmed') throw new HttpError(409, `${i.name} is confirmed already.`); if (!boss && !spon) bypass(ctx, 'prj.plan.scope'); await returnScope(ctx, x.p, id, i, liveOf(x, i.id), scopes, why, !boss && !spon); } return { ok: true, confirmed: 0 }; }
            if (act !== 'confirm') throw new HttpError(400, 'Unknown action.');
            sure(ctx.body, 'you checked the scope and its cost'); const why = str(ctx.body.note).trim().slice(0, 600);
            for (const i of work) if (statusOf(scopes, i, liveOf(x, i.id), x.written ? x.plan.rev : undefined) !== 'confirmed') { const gap = taxGapOf(i); if (gap) throw new HttpError(409, `${i.name}: ${gap}.`); if (why.length < 10 && needsReason(scopes, liveOf(x, i.id), i, x.written ? x.plan.rev : undefined)) throw new HttpError(400, `${i.name}: a cost is above what was agreed. Give the reason, in at least 10 characters.`); }
            const main = docs[0], draft = main && ['draft', 'returned'].includes(str(main.data.status)) && isObj(main.data.plan) ? readPlan(main.data.plan) : null;
            try { withScopeWork(draft ?? x.plan, work.map((i) => i.id), x.plan); } catch (e) { return bad(e); }
            // Every activity the scope brings has its milestone, and the money of each phase is agreed, before anyone confirms.
            for (const i of work) { const gap = statusOf(scopes, i, liveOf(x, i.id), x.written ? x.plan.rev : undefined) === 'confirmed' ? '' : placeNow(x, docs, i); if (gap) throw new HttpError(409, `${i.name}: first ${gap}.`); }
            const done: string[] = [];
            for (const i of work) {
                if (statusOf(scopes, i, liveOf(x, i.id), x.written ? x.plan.rev : undefined) === 'confirmed') { done.push(i.id); continue; }
                const d = scopes.get(i.id), w = o(d?.data.pending), live = liveOf(x, i.id), same = str(w.signature) === scopeSignature(i) && (!live || (str(w.fromSignature) === scopeSignature(live) && Number(w.fromRev) === x.plan.rev)), has = (k: string) => same && !!str(o(w[k]).uid), side = boss && !has('manager') ? 'manager' : spon && !has('sponsor') ? 'sponsor' : x.alone ? (has('manager') ? 'sponsor' : 'manager') : null;
                if (!side) throw new HttpError(409, `${i.name} waits for ${boss ? `the sponsor, ${str(o(x.p.sponsor).name)}` : `the project manager, ${str(o(x.p.manager).name)}`}.`);
                const override = side === 'manager' ? !boss : !spon; if (override) bypass(ctx, `prj.plan.scope_${side}`);
                if (await confirmScope(ctx, x.p, id, i, liveOf(x, i.id), scopes, side, override, why, x.written ? x.plan.rev : undefined)) done.push(i.id);
            }
            if (done.length) {
                const names = done.map((k) => `${scopeCode(id, k)} ${work.find((i) => i.id === k)!.name}`).join(', '), all = await scopeDocs(ctx.orgId, id), live = x.written ? withScopeWork(x.plan, confirmedIds(all, x.plan)) : x.plan;
                if (live !== x.plan) await putPlan(ctx, x.path, x.doc, live, 'scope activities added', names);
                if (draft && main) { const next = withScopeWork(draft, confirmedIds(all, draft), live); if (next !== draft) await save(ctx, id, main, { plan: lean({ ...next, rev: draft.rev }) as unknown as Fields }, 'scope activities added', `${names}: ${work.flatMap((i) => newWork(draft, i)).join('; ')}`, x.p); }
            }
            return { ok: true, confirmed: done.length, left: work.length - done.length };
        }),
    ],
    // Progress, steps reached, answers and closing happen on the plan in force, at once.
    'POST /api/org/prj/plan/act': [
        orgRoute('org.prj.plan.act', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-plan', ctx.uid, 600, 3600);
            const x = await open(ctx, ctx.body.id), b = ctx.body, act = str(b.action), plan = x.plan, f = plan.phases.find((y) => y.id === str(b.phase)), now = nowIso(), me = nameOfUser(ctx.me), rt = await rights(ctx, x.p), { rules: idea } = await ideaRules(ctx.orgId);
            if (!x.written) throw new HttpError(409, 'Approve the plan of phases first.');
            if (act === 'checked') {
                if (!x.isLead && !x.alone) throw new HttpError(403, 'The project manager checks what moved.'); const l = plan.check ?? [], id = str(b.item), gone = id === 'all' ? l : l.filter((y) => y.id === id); if (!gone.length) throw new HttpError(409, 'It was checked already.');
                await putPlan(ctx, x.path, x.doc, { ...plan, check: l.filter((y) => !gone.includes(y)) }, 'new structure checked', gone.map((y) => y.what).join(' ').slice(0, 1000)); return { ok: true };
            }
            if (!f) throw new HttpError(404, 'Phase not found.');
            if (str(x.p.status) !== 'active') throw new HttpError(409, 'The project is not active.');
            const works = x.isLead || x.mine.includes(f.id) || (ctx.testMode === true && rt.manage), needs = () => { if (!works) throw new HttpError(403, 'The project manager or the person responsible for the phase does this.'); if (f.status === 'closed') throw new HttpError(409, `${f.name} is closed.`); }, put = (next: Plan, what: string, note = '') => putPlan(ctx, x.path, x.doc, next, what, note), phases = (y: Partial<Phase>) => ({ ...plan, phases: plan.phases.map((z) => (z.id === f.id ? { ...z, ...y } : z)) });
            if (act === 'progress') {
                const a = plan.activities.find((y) => y.id === str(b.item)), c = plan.costs.find((y) => y.id === str(b.item)), v = Number(b.progress), q = a?.parts.find((y) => y.phase === f.id) ?? partOf(c, f.id);
                if (!(works || (a?.owner?.uid === ctx.uid && f.status !== 'closed'))) needs(); if (f.status === 'closed') throw new HttpError(409, `${f.name} is closed.`);
                if (!q) throw new HttpError(404, 'This work was not found in the phase.'); if (!Number.isInteger(v) || v < 0 || v > 100) throw new HttpError(400, 'Progress: 0 to 100.');
                if (c) throw new HttpError(409, 'Progress is recorded on the activities.'); await notFollowed(ctx, x, a!.id);
                const set = <T extends { phase: string }>(l: T[]) => l.map((y) => (y.phase === f.id ? { ...y, progress: v } : y));
                let next: Plan = { ...plan, activities: plan.activities.map((y) => (y === a ? { ...y, parts: set(y.parts) } : y)) }, told = '';
                // The last activity done reports its milestone, so that nobody has to do it twice. Someone else still accepts it.
                const k = plan.controls.find((y) => y.id === a!.milestone && y.scope && !y.done && !y.sent), i = k && plan.items.find((y) => y.id === k.scope && !y.off), l = k ? next.activities.filter((y) => y.milestone === k.id) : [];
                if (k && i && v === 100 && l.every((y) => y.parts.every((z) => z.progress >= 100)) && !(plan.smart ? firstOf(next, k.id) : marksOf(plan, i.id).slice(0, marksOf(plan, i.id).findIndex((y) => y.id === k.id)).filter((y) => !y.done && !y.sent)).length && statusOf(await scopeDocs(ctx.orgId, x.doc.id), i, i, plan.rev) === 'confirmed') { next = { ...next, controls: next.controls.map((y) => (y.id === k.id ? { ...y, sent: { by: ctx.uid, byName: me, at: now, note: `All ${l.length} activities are done. Last: ${a!.name}` } } : y)) }; told = `. ${k.name} is reported and waits for acceptance`; }
                await put(next, 'progress updated', `${a!.name}: ${v}%${told}`);
            } else if (act === 'mark_send' || act === 'mark_ok' || act === 'mark_back' || act === 'mark_open') {
                // A milestone of a scope: the person responsible reports it with its proof, someone else accepts it. Payment follows.
                const k = plan.controls.find((y) => y.id === str(b.item) && y.phase === f.id && y.scope), i = plan.items.find((y) => y.id === k?.scope); if (!k || !i) throw new HttpError(404, 'Milestone not found.');
                if (f.status === 'closed') throw new HttpError(409, `${f.name} is closed.`); if (i.off) throw new HttpError(409, 'Its scope is disabled.');
                if (!k.sent || k.done) await notFollowed(ctx, x, k.id);
                const code = `${scopeCode(x.doc.id, i.id)} ${i.name}, ${k.name}`, set = (y: Partial<typeof k>) => ({ ...plan, controls: plan.controls.map((z) => (z === k ? { ...z, ...y } : z)) }), turn = markTurn(x.p, k);
                if (act === 'mark_send') {
                    if (k.done || k.sent) throw new HttpError(409, k.done ? 'It is accepted already.' : 'It is reported already.');
                    const own = i.owner?.uid === ctx.uid || f.owner?.uid === ctx.uid || x.isLead; if (!own && !x.alone) throw new HttpError(403, `${i.owner?.name || f.owner?.name || 'The person responsible'} reports this milestone.`); if (!own) bypass(ctx, 'prj.plan.mark_report');
                    if (statusOf(await scopeDocs(ctx.orgId, x.doc.id), i, i, plan.rev) !== 'confirmed') throw new HttpError(409, 'The project manager and the sponsor confirm this scope first.');
                    const open = plan.smart ? firstOf(plan, k.id) : marksOf(plan, i.id).slice(0, marksOf(plan, i.id).findIndex((y) => y.id === k.id)).filter((y) => !y.done && !y.sent); if (open.length) throw new HttpError(409, `First ${open.slice(0, 5).map((y) => y.name).join(', ')}${open.length > 5 ? ` and ${open.length - 5} more` : ''}.`);
                    const note = reason(b, 'Say what was reached and where the proof is'); sure(b, 'the milestone is reached');
                    await put(set({ sent: { by: ctx.uid, byName: me, at: now, note } }), 'milestone reported', `${code}: ${note}`);
                } else if (act === 'mark_open') {
                    if (!k.done) throw new HttpError(409, 'It is not accepted yet.'); if (!turnOpens(x.p, ctx.uid) && !x.alone) throw new HttpError(403, 'The project manager or the sponsor opens it again.'); if (!turnOpens(x.p, ctx.uid)) bypass(ctx, 'prj.plan.mark_open');
                    const why = reason(b, 'Give the reason'); await put(set({ done: null, sent: null }), 'milestone opened again', `${code}: ${why}`);
                } else {
                    if (!k.sent) throw new HttpError(409, 'Nobody reported it yet.'); const mineNow = turn.uid === ctx.uid && k.sent.by !== ctx.uid; if (!mineNow && !x.alone) throw new HttpError(403, k.sent.by === ctx.uid ? 'You reported it, so someone else accepts it.' : `Waits for ${turn.name || 'the project manager'}.`); if (!mineNow) bypass(ctx, 'prj.plan.mark_accept');
                    if (act === 'mark_back') { const why = reason(b, 'Say what is missing'); await put(set({ sent: null }), 'milestone returned', `${code}: ${why}`); }
                    else { sure(b, 'you checked the proof'); const note = str(b.note).trim().slice(0, 600); await put(set({ sent: k.sent, done: { at: now, by: ctx.uid, byName: me, note: [k.sent.note, note].filter(Boolean).join('. ').slice(0, 600) } }), 'milestone accepted', `${code}${note ? `: ${note}` : ''}`); }
                }
            } else if (act === 'mark_pay') {
                // It closed from the site log or a document. One person accepts the work before its money can be paid; the invoice still has its own approval.
                const k = plan.controls.find((y) => y.id === str(b.item) && y.phase === f.id && y.scope); if (!k?.done?.hold) throw new HttpError(409, 'No money of this milestone waits.'); if (f.status === 'closed') throw new HttpError(409, `${f.name} is closed.`);
                const turn = payTurn(x.p, plan, k, await logsOf(ctx.orgId, x.doc.id)); if (turn.uid !== ctx.uid && !x.alone) throw new HttpError(403, `Waits for ${turn.name || 'the project manager'}.`); if (turn.uid !== ctx.uid) bypass(ctx, 'prj.plan.mark_pay');
                sure(b, 'you accept the work and release its money'); const { hold: _h, ...done } = k.done, note = str(b.note).trim().slice(0, 600); void _h;
                await put({ ...plan, controls: plan.controls.map((z) => (z === k ? { ...z, done: { ...done, paid: { by: ctx.uid, byName: me, at: now } } } : z)) }, 'milestone money released', `${k.name}${note ? `: ${note}` : ''}`);
            } else if (act === 'reach' || act === 'reopen') {
                needs(); const k = plan.controls.find((y) => y.id === str(b.item) && y.phase === f.id && !y.scope); if (!k) throw new HttpError(404, 'Check not found.');
                if (k.step) throw new HttpError(409, 'This check follows the purchases by itself.'); if (k.check) throw new HttpError(409, 'The sponsor closes this step. Ask for it on the project.');
                const note = str(b.note).trim(); if (act === 'reach' ? note.length < 5 : note.length < 10) throw new HttpError(400, act === 'reach' ? 'Say where the proof is, in at least 5 characters.' : 'Give the reason, in at least 10 characters.');
                await put({ ...plan, controls: plan.controls.map((y) => (y === k ? { ...y, done: act === 'reach' ? { at: now, byName: me, note: note.slice(0, 600) } : null } : y)) }, act === 'reach' ? 'check reached' : 'check opened again', `${k.name}: ${note}`);
            } else if (act === 'accept' || act === 'decline') {
                const t = ownerTurn(f, idea.team.answerDays), w = f.owner!; if (!t.who || !(t.uids.includes(ctx.uid) || x.alone)) throw new HttpError(403, t.title ? `Waits for ${t.title}.` : 'This answer was given.'); if (!t.uids.includes(ctx.uid)) bypass(ctx, 'prj.plan.owner');
                const yes = act === 'accept'; if (yes) sure(b, 'the time for this phase is free'); const why = yes ? str(b.note).slice(0, 500) : reason(b, 'Give the reason'), boss = w.manager.uids.includes(ctx.uid) && w.uid !== ctx.uid; let next: Owner;
                if (t.who === 'person' && !(boss && !x.alone)) next = { ...w, status: yes ? 'accepted' : 'declined', at: now, note: why, manager: { ...w.manager, status: yes ? (w.manager.uids.length ? 'asked' : 'accepted') : 'none', at: '' } };
                else next = { ...w, status: yes ? 'accepted' : 'declined', at: w.at || now, note: why, manager: { ...w.manager, status: yes ? 'accepted' : 'declined', byName: me, at: now } };
                if (yes && x.alone && next.manager.status === 'asked') next = { ...next, manager: { ...next.manager, status: 'accepted', byName: me, at: now } };
                await put(phases({ owner: next }), yes ? 'phase accepted' : 'phase declined', `${f.name}: ${w.name}${why ? `. ${why}` : ''}`);
            } else if (act === 'ask_close') {
                needs(); const buys = await purchases(ctx.orgId, str(x.p.currency), (id) => id === x.doc.id, isTest(x.p)), gaps = closeGaps(plan, f, buys as unknown as Purchase[]); if (gaps.length && !bypassOr(ctx, 'prj.plan.close_gaps')) throw new HttpError(409, `Not ready. ${gaps.join('. ')}. Finish it, or move it to another phase in the plan.`);
                const note = reason(b, 'Say what this phase delivered'); sure(b, 'the work of this phase is finished'); await put(phases({ status: 'closing', closing: { by: ctx.uid, byName: me, at: now, note } }), 'phase close asked', `${f.name}: ${note}`);
            } else if (act === 'close' || act === 'close_return') {
                const boss = str(o(x.p.sponsor).uid) === ctx.uid && f.closing?.by !== ctx.uid; if (!boss && !x.alone) throw new HttpError(403, `Waits for the sponsor, ${str(o(x.p.sponsor).name)}.`); if (!boss) bypass(ctx, 'prj.plan.close');
                if (f.status !== 'closing') throw new HttpError(409, 'Nobody asked to close this phase.');
                if (act === 'close_return') { const why = reason(b, 'Say what must change'); await put(phases({ status: 'open', closing: null }), 'phase close returned', `${f.name}: ${why}`); } else { sure(b, 'you checked that the phase is finished'); await put(phases({ status: 'closed', closedAt: now, closedByName: me }), 'phase closed', `${f.name}. ${str(b.note)}`); }
            } else throw new HttpError(400, 'Unknown action.');
            return { ok: true };
        }),
    ],
    // A milestone category, milestone, activity group or activity of the organization itself. Every project can use it from then on.
    'POST /api/org/prj/plan/own': [
        orgRoute('org.prj.plan.own', 'PRJ.idea', async (ctx) => {
            await rateLimit('prj-plan-own', ctx.uid, 120, 3600);
            const x = await open(ctx, ctx.body.id), n = str(ctx.body.list); if (n !== 'controls' && n !== 'activities') throw new HttpError(400, 'Choose milestones or activities.');
            if (!x.isLead && !can(ctx, 'PRJ.setup') && !(ctx.testMode === true && x.alone)) throw new HttpError(403, 'The project manager or Projects setup adds to the lists.'); if (str(x.p.status) !== 'active') throw new HttpError(409, 'The project is not active.');
            const entry = await addOwn(ctx, n, o(ctx.body.entry), `${x.doc.id} ${str(x.p.name)}`); return { ok: true, entry };
        }),
    ],
    // A purchase line that fits no category. The people of Projects setup add the category or say which one to use.
    'POST /api/org/prj/plan/ask': [
        orgRoute('org.prj.plan.ask', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx); const b = ctx.body, act = str(b.action), now = nowIso();
            if (act === 'answer') {
                if (!can(ctx, 'PRJ.setup')) throw new HttpError(403, 'Projects setup answers this.'); const id = str(b.id), doc = ASK.test(id) ? await getDoc(`${root(ctx.orgId)}/prj_list_requests/${id}`) : null; if (!doc || str(doc.data.status) !== 'open') throw new HttpError(409, 'This was answered already.');
                const note = reason(b, 'Say which category to use'); if (!(await writeDoc(`${root(ctx.orgId)}/prj_list_requests/${id}`, { ...doc.data, status: 'answered', answer: note, answeredBy: ctx.uid, answeredByName: nameOfUser(ctx.me), updatedAt: now }, { updateTime: doc.updateTime }))) throw new HttpError(409, 'Someone else answered meanwhile.'); await record(ctx, 'org.prj.plan.group_answered', id, note); return { ok: true };
            }
            if (act === 'list') return { rows: (await listDocs(`${root(ctx.orgId)}/prj_list_requests`)).filter((d) => can(ctx, 'PRJ.setup') || str(d.data.by) === ctx.uid).map((d) => ({ id: d.id, project: str(d.data.projectId), projectName: str(d.data.projectName), name: str(d.data.name), what: str(d.data.what), status: str(d.data.status), byName: str(d.data.byName), answer: str(d.data.answer), at: str(d.data.createdAt) })).sort((a, c) => c.at.localeCompare(a.at)) };
            const x = await open(ctx, b.project), item = str(b.item), what = reason({ note: b.what }, 'Say which category is missing'); if (!x.isLead && !x.mine.length && !x.alone) throw new HttpError(403, 'The project team asks for a category.');
            const id = `${x.doc.id}__${item}`; if (!ASK.test(id)) throw new HttpError(400, 'Choose the purchase line.'); const prior = await getDoc(`${root(ctx.orgId)}/prj_list_requests/${id}`);
            await writeDoc(`${root(ctx.orgId)}/prj_list_requests/${id}`, { projectId: x.doc.id, projectName: str(x.p.name), item, name: str(b.name).slice(0, 160), what, status: 'open', answer: '', by: ctx.uid, byName: nameOfUser(ctx.me), createdAt: now, updatedAt: now, ...testMark(ctx, false, x.p) } as Fields, prior ? { updateTime: prior.updateTime } : { exists: false });
            await record(ctx, 'org.prj.plan.group_asked', id, what); return { ok: true };
        }),
    ],
};
/** A milestone never plans less than its purchases already use. */
async function keepUsed(ctx: OrgContext, x: Loaded, next: Plan): Promise<void> {
    if (!x.written) return; const used = usedMoney(await purchases(ctx.orgId, str(x.p.currency), (id) => id === x.doc.id, isTest(x.p)), homeOf(x.plan)), out: string[] = [];
    for (const [k, v] of Object.entries(used)) { const [m, f] = k.split('|'), c = x.plan.costs.find((y) => y.id === m), left = partOf(next.costs.find((y) => y.id === m), f)?.amount ?? 0; if (c && v > left + 0.005 && v <= (partOf(c, f)?.amount ?? 0) + 0.005) out.push(`${c.name} has purchases of ${fmt(v)} in ${x.plan.phases.find((y) => y.id === f)?.name ?? 'this phase'}, so it keeps at least that`); }
    if (out.length) throw new HttpError(409, `${out.join('. ')}.`);
}
const bypassOr = (ctx: OrgContext, k: string) => { if (ctx.testMode !== true) return false; bypass(ctx, k); return true; };
async function steps(ctx: OrgContext, x: Loaded, over: number): Promise<Step[]> {
    const who = (await orgUsers(ctx.orgId)).find((u) => u.id === str(o(x.p.manager).uid)) ?? null, route = await approvalRoute(ctx.orgId, who, over, await getAuthority(ctx.orgId), ctx.testMode === true);
    if (route.problems.length && !bypass(ctx, 'prj.plan.authority_route')) throw new HttpError(409, route.problems.join(' ')); return route.steps;
}
async function apply(ctx: OrgContext, x: Loaded, draft: Doc, next: Plan, patch: Obj, override: boolean, note = ''): Promise<void> {
    // The project may have moved on when money was added just now.
    const doc = (await getDoc(x.path))!, now = nowIso(), before = x.written ? readPlan(doc.data.plan) : null, plan = await asked(ctx, doc.data, { ...carry(next, before), rev: (before?.rev ?? 0) + 1 }), big = !before || ['sponsor', 'authority'].includes(String(patch.level ?? draft.data.level));
    const worked = withScopeWork(plan, confirmedIds(await scopeDocs(ctx.orgId, x.doc.id), plan), before ?? undefined); plan.activities = worked.activities; plan.costs = worked.costs; plan.phases = worked.phases; plan.controls = worked.controls; plan.items = worked.items;
    const first = !before && !isObj(doc.data.plan), old = first ? x.plan : null; if (old && doc.data.planNeeded !== true) plan.controls = plan.controls.map((k) => ({ ...k, done: (k.code && old.controls.find((y) => y.code === k.code)?.done) || null }));
    if (old && doc.data.planNeeded !== true) { plan.activities = plan.activities.map((a) => ({ ...a, parts: a.parts.map((q) => ({ ...q, progress: old.activities.find((y) => y.id === a.id)?.parts[0]?.progress ?? 0 })) })); }
    await putPlan(ctx, x.path, doc, plan, first ? 'phase plan approved' : 'phase plan changed', [str(patch.note ?? draft.data.note), note].filter(Boolean).join('. '), { override, baseline: big ? (first ? 'Approved phase plan' : `Changed phase plan ${plan.rev}`) : '', also: [{ path: planPath(ctx.orgId, draft.id), data: { ...draft.data, ...patch, status: 'applied', appliedAt: now, updatedAt: now, history: [...objs(draft.data.history), { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action: 'plan in force', note: note.slice(0, 600), override }].slice(-150) }, precondition: { updateTime: draft.updateTime } }] });
    await reviewedWithPlan(ctx, doc.data, x.doc.id, plan, before, true, [str(patch.note ?? draft.data.note), note].filter(Boolean).join('. '), override);
}
const openDrafts = (id: string, x: { plan: Plan }, drafts: Map<string, Fields>) => [id, ...x.plan.phases.map((f) => `${id}__${f.id}`)].map((k) => (drafts.has(k) ? { id: k, data: drafts.get(k)!, updateTime: '' } as Doc : null));
/** Every scope of a project, in the plan or being written, with its costs. */
function scopeRows(project: string, x: { plan: Plan; written: boolean }, open: Array<Doc | null>, own: ScopeDocs) {
    const main = open[0] && isObj(open[0].data.plan) ? readPlan(open[0].data.plan) : null, rev = x.written ? x.plan.rev : undefined;
    const items = x.written || !main ? [...x.plan.items, ...open.flatMap((y) => (y && !['applied', 'rejected', 'withdrawn'].includes(str(y.data.status)) && isObj(y.data.plan) ? readPlan(y.data.plan).items : []))] : main.items;
    return [...new Set(items.map((i) => i.id))].flatMap((id) => { const i = scopeNow(x, open, id); if (!i) return []; const was = liveOf(x, id); return [{ id, code: scopeCode(project, id), name: i.name, off: !!i.off, status: i.off ? 'disabled' as const : statusOf(own, i, was, rev), ...figuresOf(own, was, i, rev) }]; });
}
/** For the projects page: the core milestones and the scope costs of each project, in its own currency. */
export async function projectFacts(ctx: OrgContext, docs: Doc[]): Promise<Map<string, { core: Core; scopes: ProjectFacts['scopes']; finish: string; start: string }>> {
    const ids = new Set(docs.map((d) => d.id)), lists = await listsFor(ctx.orgId), cur = str(ctx.org.data.currencyCode), [plans, records, real, tests] = await Promise.all([listDocs(`${root(ctx.orgId)}/prj_plans`), listDocs(`${root(ctx.orgId)}/prj_scopes`), purchases(ctx.orgId, cur, (id) => ids.has(id), false), docs.some((d) => isTest(d.data)) ? purchases(ctx.orgId, cur, (id) => ids.has(id), true) : Promise.resolve([])]);
    const drafts = new Map(plans.map((d) => [d.id, d.data])), scopes = new Map<string, ScopeDocs>(), t = day(); for (const r of records) { const k = str(r.data.projectId); if (ids.has(k)) scopes.set(k, (scopes.get(k) ?? new Map()).set(str(r.data.item), r)); }
    return new Map(docs.map((d) => {
        const x = planIn(d.data, lists.lists), open = openDrafts(d.id, x, drafts), main = open[0], plan = !x.written && main && isObj(main.data.plan) ? readPlan(main.data.plan) : x.plan, home = homeOf(x.plan), mine = (isTest(d.data) ? tests : real).filter((b) => b.project === d.id);
        const core = coreOf(plan, (k) => { const here = mine.filter((b) => home(b.milestone, b.phase).split('|')[1] === k.phase); return here.length > 0 && here.every((b) => b.reached > STEP_KEYS.indexOf(k.step as never)); }, t);
        const rows = scopeRows(d.id, x, open, scopes.get(d.id) ?? new Map()), add = (f: 'initial' | 'current' | 'proposed' | 'rejected') => r2(rows.reduce((s, v) => s + v[f], 0));
        return [d.id, { core, start: plan.phases.map((f) => f.start).filter(Boolean).sort()[0] ?? '', finish: plan.phases.map((f) => f.end).filter(Boolean).sort().pop() ?? '', scopes: { count: rows.filter((v) => !v.off).length, toConfirm: rows.filter((v) => !v.off && v.status !== 'confirmed' && v.current + v.proposed > 0).length, initial: add('initial'), current: add('current'), proposed: add('proposed'), rejected: add('rejected') } }] as const;
    }));
}
/** For the dashboards: every purchase of the projects a person sees, the steps they wait for, and their money by phase and milestone. */
export const prjStepRoutes = {
    'POST /api/org/prj/steps': [
        orgRoute('org.prj.steps', 'PRJ.view', async (ctx) => {
            requireProjects(ctx);
            const one = str(ctx.body.id), all = await listDocs(`${root(ctx.orgId)}/prj_projects`), seen: Doc[] = [], lists = await listsFor(ctx.orgId), { rules } = await budgetRules(ctx.orgId), t = day();
            for (const d of all) if ((!one || d.id === one) && ['active', 'on_hold', 'gate_review'].includes(str(d.data.status)) && (one || !isTest(d.data)) && (await canSee(ctx, d.data))) seen.push(d);
            const ids = new Set(seen.map((d) => d.id)), drafts = new Map((await listDocs(`${root(ctx.orgId)}/prj_plans`)).map((d) => [d.id, d.data])), buys = await withTurns(ctx, await purchases(ctx.orgId, str(ctx.org.data.currencyCode), (id) => ids.has(id), !!one)), steps: Obj[] = [], phases: Obj[] = [], cells: Obj[] = [], scopes: Obj[] = [], lens = await lensOf(ctx, one && seen[0] ? str(seen[0].data.currency) : undefined), records = new Map<string, ScopeDocs>();
            for (const r of await listDocs(`${root(ctx.orgId)}/prj_scopes`)) { const k = str(r.data.projectId); if (ids.has(k)) records.set(k, (records.get(k) ?? new Map()).set(str(r.data.item), r)); }
            for (const b of buys) { b.amount = r2(lens.to(b.amount, b.currency)); b.currency = lens.currency; }
            for (const d of seen) {
                const p = d.data, x0 = planIn(p, lists.lists), open = openDrafts(d.id, x0, drafts), x = !x0.written && open[0] && isObj(open[0].data.plan) ? { ...x0, plan: readPlan(open[0].data.plan) } : x0, home = homeOf(x.plan), mine = buys.filter((b) => b.project === d.id), used = usedMoney(mine, home), gate = o(p.gate), manager = str(o(p.manager).name), sponsor = str(o(p.sponsor).name), w = drafts.get(d.id), base = { project: d.id, projectName: str(p.name), currency: lens.currency }, inView = (v: number) => r2(lens.to(v, str(p.currency)));
                const own = records.get(d.id) ?? new Map() as ScopeDocs;
                for (const v of scopeRows(d.id, x0, open, own)) scopes.push({ ...base, id: v.id, code: v.code, name: v.name, off: v.off, status: v.status, initial: inView(v.initial), current: inView(v.current), proposed: inView(v.proposed), rejected: inView(v.rejected) });
                for (const b of mine) { const [m, f] = home(b.milestone, b.phase).split('|'); Object.assign(b, { milestoneName: x.plan.costs.find((c) => c.id === m)?.name ?? '', phaseName: x.plan.phases.find((y) => y.id === f)?.name ?? '', phase: f, milestone: m, projectName: str(p.name) }); }
                if (!x.approved) { const s = str(w?.status), y = objs(w?.steps).find((z) => str(z.status) === 'pending'); steps.push({ ...base, kind: 'plan', name: s === 'sponsor_review' ? 'Phase plan with the sponsor' : s === 'authority' ? 'Phase plan in approval' : 'Phase plan being written', phase: '', who: s === 'sponsor_review' ? sponsor : s === 'authority' ? str(y?.positionTitle) : manager, since: str(w?.updatedAt) }); }
                for (const f of x.plan.phases) {
                    const k = x.plan.controls.filter((c) => c.phase === f.id && c.check && !c.done).sort((a, b) => a.code.localeCompare(b.code))[0], money = phaseMoney(x.plan, f.id), here = mine.filter((b) => b.phase === f.id), ordered = r2(here.filter((b) => b.orderId).reduce((s, b) => s + b.amount, 0));
                    if (x.approved && k && f.status !== 'closed' && (x.written || f.id === 'F1')) { const asked = str(p.status) === 'gate_review' && str(gate.control) === k.id; steps.push({ ...base, kind: 'check', name: k.name, check: k.check, phase: f.name, who: asked ? sponsor || 'Sponsor' : f.owner?.name || manager, waiting: asked, since: asked ? str(gate.requestedAt) : '' }); }
                    phases.push({ ...base, id: f.id, name: f.name, start: f.start, end: f.end, status: f.status, owner: f.owner?.name ?? '', ownerState: accepted(f) ? 'accepted' : f.owner?.status === 'declined' || f.owner?.manager.status === 'declined' ? 'declined' : f.owner ? 'asked' : 'none', money: inView(money), ordered, paid: r2(here.filter((b) => b.step === '').reduce((s, b) => s + b.amount, 0)), progress: phaseProgress(x.plan, f.id), planned: plannedProgress(x.plan, f.id, t), late: f.status !== 'closed' && f.end < t, years: Object.entries(yearsOf(x.plan, f, rules.startMonth)).map(([fy, v]) => ({ fy: yearLabel(Number(fy), rules.startMonth), amount: inView(v) })), controls: x.plan.controls.filter((c) => c.phase === f.id).map((c) => ({ id: c.id, name: c.name, step: c.step, date: c.date, done: c.step ? here.length > 0 && here.every((b) => b.reached > STEP_KEYS.indexOf(c.step as never)) : !!c.done, count: c.step ? here.length : 0, reached: c.step ? here.filter((b) => b.reached > STEP_KEYS.indexOf(c.step as never)).length : 0 })) });
                    for (const c of x.plan.costs) { const q = partOf(c, f.id); if (q && (q.amount > 0 || used[`${c.id}|${f.id}`])) cells.push({ ...base, phase: f.id, phaseName: f.name, milestone: c.id, name: c.name, group: x.plan.items.find((i) => i.id === x.plan.controls.find((k) => k.id === c.mark)?.scope)?.name ?? c.name, money: inView(q.amount), used: used[`${c.id}|${f.id}`] ?? 0, ordered: r2(here.filter((b) => b.milestone === c.id && b.orderId && !['po', 'po_ok'].includes(b.step)).reduce((s, b) => s + b.amount, 0)), paid: r2(here.filter((b) => b.milestone === c.id && b.step === '').reduce((s, b) => s + b.amount, 0)), progress: milestoneProgress(x.plan, c, f.id), start: q.start, end: q.end, late: f.status !== 'closed' && !!q.end && q.end < t && milestoneProgress(x.plan, c, f.id) < 100 }); }
                }
            }
            return { buys, steps, phases, cells, scopes, view: { ...lens.view(), options: [] } };
        }),
    ],
};
export { closeGaps as phaseGaps };
