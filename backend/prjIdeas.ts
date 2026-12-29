import { HttpError, getDoc, isObj, listDocs, nowIso, str, writeDoc, type Doc, type Fields } from './core';
import { orgRoute, type OrgContext } from './guards';
import { record, orgUsers } from './org';
import { bypass } from './testModeCore';
import { isTest, solo, testMark } from './testRecords';
import { can } from './procurementSetup';
import { allowedAt } from './scopeGuard';
import { allowedNodeIds, nextOrgCounter } from './positions';
import { getAuthority } from './procurementPolicy';
import { approvalRoute, myPositions, type Step } from './purchaseOrders';
import { leOf, unitsOf, type Unit } from './finCore';
import { DEFAULT_RULES, IDEA_ID, IDEA_STATUS, SETUP_STATUS, averagePct, caseBudget, enforceQuotes, caseCost, caseGaps, cleanIdea, cleanMarks, ideaGaps, markPct, readCase, readRules, sizeOf, weigh, type Idea, type IdeaRules, type IdeaStatus, type Size, TECH_LIST, type TechKey } from '../src/shared/projectIdeas';
import { changeText, readNeedItems, readProposals, seedMarks, settle, track, type ItemChange } from '../src/shared/projectItems';
import { settleOpp } from '../src/shared/opportunity';
import { allIn, answers, type Member, type Need } from '../src/shared/projectSetup';
import { financeRules } from './prjFinance';
import { fresh, peopleOf } from './prjPeople';

// ---------------------------------------------------------------------------
// Where every project starts: idea, department head, project committee, business case, finance, chart of authority.
//
//   organizations/{org}/prj_ideas/{IDEA_YYYY_NNNNNN}          the idea and its business case
//   organizations/{org}/prj_ideas/{id}/versions/{NNNNNN}      every saved version, with who, when and why
//   organizations/{org}/prj_settings/ideas                    limits, committee rules and the scope list
//
// After promotion the people and the core settings are put in place (prjPeople.ts), then the business case is written.
// Every active employee may raise an idea (PRJ.idea). The head of the department is read from the organization structure.
// Nobody decides twice: submitter, head, case owner, technical reviewer, finance reviewer and each approver are different
// people. The approved budget creates the active project, with its scope as the work breakdown structure.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const root = (orgId: string) => `organizations/${orgId}`;
const path = (orgId: string, id: string) => `${root(orgId)}/prj_ideas/${id}`;
const rulesPath = (orgId: string) => `${root(orgId)}/prj_settings/ideas`;
const year = () => Number(nowIso().slice(0, 4));
export const nameOfUser = (d: Doc | null | undefined) => (d ? [str(d.data.firstName), str(d.data.lastName)].filter(Boolean).join(' ') || str(d.data.email) : '');
export const bad = (e: unknown): never => { if (e instanceof HttpError) throw e; throw new HttpError(400, e instanceof Error ? e.message : 'Check the details.'); };
const cur = (ctx: OrgContext) => (str(ctx.org.data.currencyCode) || 'USD').toUpperCase();
export function requireProjects(ctx: OrgContext) { if (o(ctx.org.data.modules).PRJ !== true) throw new HttpError(403, 'Project Management is not enabled for your organization.'); }

export async function ideaRules(orgId: string): Promise<{ rules: IdeaRules; version: number; byName: string; at: string }> {
    const d = (await getDoc(rulesPath(orgId)))?.data;
    let rules = DEFAULT_RULES;
    if (d) try { rules = readRules(d.rules); } catch { rules = DEFAULT_RULES; }
    return { rules, version: Number(d?.version) || 0, byName: str(d?.byName), at: str(d?.at) };
}

// ----- Who -----

export const active = (u: Doc) => str(u.data.status) !== 'disabled';
/** The head of the department of a cost center, or of the next level up. Never the person asking. */
export async function headOf(orgId: string, nodeId: string, notUid: string): Promise<{ uids: string[]; title: string; unit: string } | null> { return (await headsOf(orgId, nodeId, [notUid]))[0] ?? null; }
/** Every manager up the line, nearest first, each person once. */
export async function headsOf(orgId: string, nodeId: string, not: string[]): Promise<Array<{ uids: string[]; title: string; unit: string }>> {
    const out: Array<{ uids: string[]; title: string; unit: string }> = [], seen = new Set(not);
    const [units, users] = await Promise.all([unitsOf(orgId), orgUsers(orgId)]), line: Unit[] = [];
    for (let u = units.get(nodeId), i = 0; u && i < 12; u = units.get(u.parentId), i++) line.push(u);
    const dep = line.findIndex((u) => u.level === 'department'), order = dep >= 0 ? [...line.slice(dep), ...line.slice(0, dep).reverse()] : line;
    for (const u of order) {
        const uids = users.filter((x) => active(x) && !seen.has(x.id) && (u.managerUid ? x.id === u.managerUid : !!u.managerRoleCode && myPositions(x).includes(u.managerRoleCode))).map((x) => x.id);
        if (uids.length) { uids.forEach((x) => seen.add(x)); out.push({ uids, title: uids.length === 1 ? nameOfUser(users.find((x) => x.id === uids[0])) : `Head of ${u.name}`, unit: `${u.code} ${u.name}`.trim() }); }
    }
    return out;
}
const at = async (ctx: OrgContext, perm: string, nodeId: string) => can(ctx, perm) && (await allowedAt(ctx, [perm], nodeId, 'write'));
const teamOf = (d: Obj) => Array.from(new Set(objs(d.team).filter((m) => str(m.status) === 'accepted').map((m) => str(m.uid))));
/** An explicitly skipped team does not invent members: if none joined, its sponsor reviews the case. */
export const evaluatorsOf = (d: Obj) => { const team = teamOf(d), sponsor = str(o(d.sponsor).uid); return team.length ? team : str(o(d.teamSkip).by) && sponsor ? [sponsor] : []; };
const makers = (d: Obj) => [str(d.createdBy), str(o(d.head).by), str(o(d.owner).uid), ...evaluatorsOf(d)].filter(Boolean);
const pending = (d: Obj) => objs(o(d.approval).steps).find((s) => str(s.status) === 'pending');

export type IdeaTurn = 'head' | 'score' | 'chair' | 'lead' | 'core' | 'certify' | 'plan' | 'pick' | 'answer' | 'judge' | 'case' | 'technical' | 'finance' | 'approve';
/**
 * Whether this person takes the open step, by the same rule for the screen, the to-do list and the server.
 * `here` tells whether the person holds the right at the cost center of the idea.
 */
export function ideaTurn(ctx: Pick<OrgContext, 'uid' | 'me' | 'testMode'>, d: Obj, here: (perm: string) => boolean): { turn: IdeaTurn | null; why: string; override: boolean } {
    const s = str(d.status) as IdeaStatus, me = ctx.uid, alone = solo(ctx, d), no = (why = '') => ({ turn: null, why, override: false });
    const yes = (turn: IdeaTurn, ok: boolean, why = '') => (ok ? { turn, why: '', override: false } : alone ? { turn, why: '', override: true } : no(why));
    if (s === 'head_review') return yes('head', strs(o(d.head).uids).includes(me) && str(d.createdBy) !== me, `Waits for ${str(o(d.head).title)}.`);
    if (s === 'committee') {
        const scores = objs(d.scores), own = [str(d.createdBy), str(o(d.head).by)].includes(me), enough = scores.length >= (Number(d.quorum) || 2);
        if (here('PRJ.portfolio') && !own && enough) return yes('chair', true);
        if (here('PRJ.committee') && !scores.some((x) => str(x.uid) === me)) return yes('score', !own, 'You raised or confirmed this idea, so others score it.');
        return alone ? yes(enough ? 'chair' : 'score', false) : no(enough ? 'Waits for the committee chair.' : `${scores.length} of ${Number(d.quorum) || 2} scores given.`);
    }
    if (s === 'parked') return yes('chair', here('PRJ.portfolio') && str(d.createdBy) !== me);
    const boss = str(o(d.owner).uid) === me, sponsor = str(o(d.sponsor).uid) === me;
    if (s === 'appoint') return yes('lead', strs(o(d.lead).uids).includes(me), str(o(d.lead).title) ? `Waits for ${str(o(d.lead).title)}.` : 'No all projects manager is set for this part of the organization. Set the job title in Projects › Setup.');
    if (s === 'core') return yes('core', boss || (sponsor && !!str(o(d.sponsor).uid)), `${str(o(d.owner).name)} names the sponsor and sets the core settings.`);
    if (s === 'certify') return yes('certify', (boss || sponsor) && str(o(d.coreSet).by) !== me, `Waits for ${str(o(d.coreSet).by) === str(o(d.owner).uid) ? str(o(d.sponsor).name) : str(o(d.owner).name)} to certify the settings.`);
    if (s === 'team_plan') return yes('plan', boss, `${str(o(d.owner).name)} plans the team.`);
    if (s === 'team_pick') return yes('pick', sponsor, `${str(o(d.sponsor).name)} chooses the team.`);
    if (s === 'team_accept') {
        const wait = (objs(d.team) as unknown as Member[]).map((m) => answers(m, Number(d.answerDays) || 3, nowIso())).filter((x) => x.who);
        return yes('answer', wait.some((x) => x.uids.includes(me)), `Waits for ${wait.slice(0, 3).map((x) => x.title).join(', ')}${wait.length > 3 ? ` and ${wait.length - 3} more` : ''}.`);
    }
    if (s === 'case_team') {
        const given = objs(d.judgements).map((x) => str(x.uid)), j = o(d.jointForm), team = evaluatorsOf(d), joint = !(str(o(d.teamSkip).by) && !teamOf(d).length) && str(o(d.core).evaluate) === 'joint';
        const mine = team.includes(me) && (joint ? !strs(j.signed).includes(me) : !given.includes(me));
        return yes('judge', mine, joint ? `${strs(j.signed).length} of ${team.length} signed.` : `${given.length} of ${team.length} scores given.`);
    }
    if (s === 'case') return yes('case', str(o(d.owner).uid) === me, `${str(o(d.owner).name)} writes the business case.`);
    if (s === 'case_technical') return yes('technical', here('PRJ.technical') && !makers(d).includes(me), here('PRJ.technical') ? 'You took part in this idea, so someone else reviews it.' : 'Waits for a technical reviewer.');
    if (s === 'case_finance') return yes('finance', here('PRJ.finance') && ![...makers(d), str(o(d.technicalReview).by)].includes(me), here('PRJ.finance') ? 'You took part in this idea, so someone else reviews it.' : 'Waits for finance.');
    if (s === 'approval') {
        const step = pending(d);
        if (!step) return no();
        const early = [...makers(d), str(o(d.technicalReview).by), str(o(o(d.approval).finance).by), ...objs(o(d.approval).steps).map((x) => str(x.by))].filter(Boolean);
        return yes('approve', here('PRJ.approve') && myPositions(ctx.me).includes(str(step.positionCode)) && !early.includes(me), early.includes(me) ? 'You took part in this idea, so someone else approves it.' : `Level ${str(step.level)} is approved by ${str(step.positionTitle)}.`);
    }
    return no();
}
/** After the final approval the project manager asks for the money: the last step before the project opens. */
export function fundStep(ctx: Pick<OrgContext, 'uid' | 'me' | 'testMode'>, d: Obj, ask?: { id: string; status: string; by: string }): { mine: boolean; why: string; ask: string } {
    if (str(d.status) !== 'funding') return { mine: false, why: '', ask: '' };
    if (ask) return { mine: ask.status === 'returned' && ask.by === ctx.uid, why: ask.status === 'returned' ? `The budget request ${ask.id} was returned.` : `The budget request ${ask.id} waits for approval.`, ask: ask.id };
    const mine = str(o(d.owner).uid) === ctx.uid || solo(ctx, d);
    return { mine, why: mine ? '' : `${str(o(d.owner).name)} requests the budget.`, ask: '' };
}
const RIGHTS = ['PRJ.portfolio', 'PRJ.committee', 'PRJ.technical', 'PRJ.finance', 'PRJ.approve'];
export async function hereOf(ctx: OrgContext, d: Obj) { const got = new Set<string>(); for (const p of RIGHTS) if (await at(ctx, p, str(d.nodeId))) got.add(p); return (p: string) => got.has(p); }
/** Earlier decisions may be reopened only before an active project has been created. */
export function revisitRights(ctx: OrgContext, d: Obj, here: (p: string) => boolean) {
    const s = str(d.status), eligible = ['appoint', 'core', 'certify', 'team_plan', 'team_pick', 'team_accept', 'case', 'case_team', 'case_technical', 'case_finance', 'approval', 'funding'].includes(s) && !str(d.projectId) && !isObj(d.revision);
    const test = solo(ctx, d), chair = here('PRJ.portfolio'), manager = str(o(d.owner).uid) === ctx.uid, sponsor = str(o(d.sponsor).uid) === ctx.uid, lead = strs(o(d.lead).uids).includes(ctx.uid);
    return {
        committee: eligible && (chair || test),
        people: eligible && ['team_pick', 'team_accept', 'case', 'case_team', 'case_technical', 'case_finance', 'approval', 'funding'].includes(s) && !!str(o(d.owner).uid) && !!str(o(d.sponsor).uid) && (manager || sponsor || lead || chair || test),
        settings: eligible && ['certify', 'team_plan', 'team_pick', 'team_accept', 'case', 'case_team', 'case_technical', 'case_finance', 'approval', 'funding'].includes(s) && isObj(d.core) && !!str(o(d.owner).uid) && !!str(o(d.sponsor).uid) && (manager || sponsor || lead || chair || test),
    };
}
/** People of the study approval: the chart of authority, and nobody who asked for it. */
export function studyTurn(ctx: Pick<OrgContext, 'uid' | 'me' | 'testMode'>, d: Obj, here: boolean): { ok: boolean; why: string; override: boolean } {
    const st = o(d.study), step = objs(st.steps).find((x) => str(x.status) === 'pending');
    if (str(st.status) !== 'approval' || !step) return { ok: false, why: '', override: false };
    const early = [str(st.by), ...objs(st.steps).map((x) => str(x.by))].filter(Boolean);
    if (here && myPositions(ctx.me).includes(str(step.positionCode)) && !early.includes(ctx.uid)) return { ok: true, why: '', override: false };
    return solo(ctx, d) ? { ok: true, why: '', override: true } : { ok: false, why: early.includes(ctx.uid) ? 'You took part in this request, so someone else approves it.' : `Level ${str(step.level)} is approved by ${str(step.positionTitle)}.`, override: false };
}
export async function viewScope(ctx: OrgContext): Promise<Set<string> | 'all'> { return ctx.role === 'org_super_admin' ? 'all' : allowedNodeIds(ctx.orgId, ctx.me, true); }
export function sees(ctx: OrgContext, d: Obj, scope: Set<string> | 'all'): boolean {
    const c = o(d.case);
    if ([str(d.createdBy), str(o(d.owner).uid), str(o(d.sponsor).uid), str(c.sponsorUid), str(c.managerUid), ...strs(o(d.head).uids), ...strs(o(d.lead).uids), ...objs(d.team).flatMap((m) => [str(m.uid), ...strs(o(m.manager).uids), ...strs(o(m.manager).upUids)])].includes(ctx.uid) || scope === 'all') return true;
    return str(d.status) !== 'draft' && scope.has(str(d.nodeId)) && [...RIGHTS, 'PRJ.view'].some((p) => can(ctx, p));
}
export async function load(ctx: OrgContext, id: unknown): Promise<Doc> {
    requireProjects(ctx);
    const key = str(id), found = IDEA_ID.test(key) ? await getDoc(path(ctx.orgId, key)) : null, doc = found ? { ...found, data: (await fresh(ctx.orgId, found.data)) as Doc['data'] } : null;
    if (!doc || !sees(ctx, doc.data, await viewScope(ctx))) throw new HttpError(404, 'This idea was not found.');
    return doc;
}
export async function save(ctx: OrgContext, id: string, prior: Doc | null, next: Obj, action: string, note = '', override = false): Promise<void> {
    const version = (Number(prior?.data.version) || 0) + 1, now = nowIso(), row = { at: now, by: ctx.uid, byName: nameOfUser(ctx.me), action, note: note.slice(0, 400), from: str(prior?.data.status), to: str(next.status), override };
    const data = { ...next, ...(prior ? testMark(ctx, false, prior.data) : {}), version, updatedAt: now, history: [...objs(prior?.data.history), row].slice(-300) } as Fields;
    if (!(await writeDoc(path(ctx.orgId, id), data, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this idea. Open it again.');
    const { history: _h, ...snapshot } = data as Obj;
    await writeDoc(`${path(ctx.orgId, id)}/versions/${String(version).padStart(6, '0')}`, { ...row, version, snapshot } as Fields, { exists: false });
    await record(ctx, `org.prj.ideas.${action.replace(/[^a-z]+/gi, '_').toLowerCase()}`, `${id} ${str(next.title)}`, `${override ? '[test-mode override] ' : ''}${note}`.slice(0, 400));
}
export const reason = (b: Obj, what: string) => { const r = str(b.note).trim(); if (r.length < 10 || r.length > 1000) throw new HttpError(400, `${what}, in at least 10 characters.`); return r; };
export const sure = (b: Obj, what: string) => { if (b.confirm !== true) throw new HttpError(400, `Confirm that ${what}.`); };
/** What was spent before the approval: the study, and early work that the budget released. */
export const studyOf = (d: Obj) => (str(o(d.study).status) === 'approved' ? Number(o(d.study).amount) || 0 : 0) + (str(o(d.early).status) === 'approved' ? Number(o(d.early).amount) || 0 : 0);
const discount = async (orgId: string) => (await (await import('./astPlanning')).planningSettings(orgId)).discountRatePct;

/** Names, settings and units of the items of an idea come from the lists, whatever was sent. */
export async function cleanItems(orgId: string, idea: Idea, was: Obj): Promise<Idea> {
    const { lists } = await (await import('./projectLists')).listsFor(orgId);
    const had = { needs: readNeedItems(was.needItems), proposals: readProposals(was.proposals) }, { rules } = await ideaRules(orgId);
    try { settle(lists, idea.needItems, idea.proposals, had); settleOpp(idea.needItems, had.needs, rules.opportunity); } catch (e) { return bad(e); }
    await unitsIn(orgId, [...idea.needItems, ...idea.needItems.flatMap((x) => x.opp), ...idea.proposals]);
    return cleanIdea(idea, year());
}
export const whoOf = (ctx: OrgContext) => ({ by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso() });
/** Every change of an item, newest last. The full record of each save stays in the versions of the idea. */
const logged = (d: Obj, changes: ItemChange[], who: ReturnType<typeof whoOf>) => [...objs(d.itemLog), ...changes.map((c) => ({ ...c, ...who }))].slice(-300) as unknown as Fields[];
const told = (changes: ItemChange[]) => { const l = changes.map(changeText), text = l.join('. '); return text.length <= 360 ? text : `${l.length} changes. ${text}`.slice(0, 360); };
/** Units come from the units of the organization, with the names they have there. */
async function unitsIn(orgId: string, rows: Array<{ uom: string; uomCategory: string; unit: string }>): Promise<void> {
    const { units } = await (await import('./unitRules')).unitSetup(orgId);
    for (const x of rows) { if (!x.uom) { x.unit = ''; continue; } const u = units.find((y) => y.code === x.uom); if (!u) throw new HttpError(400, 'Choose units from the units of your organization.'); x.uomCategory = u.categoryCode; x.unit = u.symbol || u.label; }
}
/** The route of an amount, for the legal entity of the cost center. */
async function route(ctx: OrgContext, d: Obj, requesterUid: string, amount: number): Promise<{ steps: Step[]; version: unknown }> {
    const units = await unitsOf(ctx.orgId), le = leOf(units, str(d.nodeId)), who = (await orgUsers(ctx.orgId)).find((u) => u.id === requesterUid) ?? null;
    const r = await approvalRoute(ctx.orgId, who, amount, await getAuthority(ctx.orgId, le?.id), solo(ctx, d));
    if (r.problems.length && !solo(ctx, d)) throw new HttpError(409, r.problems.join(' '));
    if (r.problems.length) bypass(ctx, 'prj.idea.authority_route');
    if (!r.steps.length) throw new HttpError(409, 'The chart of authority has no approval level for this amount. Ask its administrator to set the limits.');
    return { steps: r.steps, version: r.authorityVersion };
}

const listOut = (id: string, d: Obj, rules: IdeaRules) => ({
    id, title: str(d.title), status: str(d.status), statusLabel: IDEA_STATUS[str(d.status) as IdeaStatus]?.[0] ?? str(d.status), size: str(d.size), unit: `${str(d.nodeCode)} ${str(d.nodeName)}`.trim(), estimate: Number(o(d.budget).total) || Number(d.estimate) || 0, currency: str(d.currency), year: Number(d.year) || 0,
    score: objs(d.scores).length ? averagePct(objs(d.scores) as never, (d.criteria as never) ?? rules.criteria) : null, scores: objs(d.scores).length, byName: str(d.createdByName), createdAt: str(d.createdAt), updatedAt: str(d.updatedAt), owner: str(o(d.owner).name), projectId: str(d.projectId), assets: d.assets === true, risks: strs(d.risks), test: isTest(d),
});

export const prjIdeaRoutes = {
    'POST /api/org/prj/ideas/reference': [
        orgRoute('org.prj.ideas.reference', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            const [{ rules, version, byName, at: when }, units, scope, users, { rules: finance }, setup, positions] = await Promise.all([ideaRules(ctx.orgId), unitsOf(ctx.orgId), viewScope(ctx), orgUsers(ctx.orgId), financeRules(ctx.orgId), (await import('./unitRules')).unitSetup(ctx.orgId), listDocs(`${root(ctx.orgId)}/positions`)]);
            const keep = Array.from(units.values()).filter((u) => u.status !== 'inactive' && ['legal_entity', 'site', 'department', 'cost_center'].includes(u.level) && (scope === 'all' || scope.has(u.id))), ids = new Set(keep.map((u) => u.id));
            const settingsHistory = ctx.body.history === true && can(ctx, 'PRJ.setup') ? (await listDocs(`${rulesPath(ctx.orgId)}/versions`)).sort((a, b) => Number(b.data.version) - Number(a.data.version)).slice(0, 100).map((x) => ({ at: str(x.data.at), byName: str(x.data.byName), action: `Project settings, version ${Number(x.data.version) || x.id}`, note: str(x.data.reason) })) : [];
            return { rules, version, byName, at: when, settingsHistory, currency: cur(ctx), thisYear: year(), myUid: ctx.uid, testMode: ctx.testMode === true, discountRatePct: await discount(ctx.orgId), finance, units: (await import('./unitRules')).unitGroups(setup).map((g) => ({ code: g.code, name: g.name, units: g.units.map((u) => ({ code: u.code, label: u.label, symbol: u.symbol })) })),
                levels: [{ id: 'org', name: str(ctx.org.data.name) || 'Whole organization', level: 'org' }, ...Array.from(units.values()).filter((u) => u.status !== 'inactive' && ['group', 'legal_entity', 'site'].includes(u.level)).map((u) => ({ id: u.id, name: `${u.code} ${u.name}`.trim(), level: u.level }))],
                positions: positions.filter((p) => str(p.data.status) !== 'inactive').map((p) => ({ code: p.id, title: str(p.data.title) })).sort((a, b) => a.title.localeCompare(b.title)),
                can: { setup: can(ctx, 'PRJ.setup'), committee: can(ctx, 'PRJ.committee') || can(ctx, 'PRJ.portfolio'), lead: !can(ctx, 'PRJ.setup') && (await (await import('./projectLists')).myLevels(ctx)).ids.length > 0 },
                nodes: keep.map((u) => ({ id: u.id, parentId: ids.has(u.parentId) ? u.parentId : '', level: u.level, code: u.code, name: u.name, selectable: u.level === 'cost_center' })).sort((a, b) => a.code.localeCompare(b.code)),
                users: users.filter(active).map((u) => ({ id: u.id, name: nameOfUser(u) })).sort((a, b) => a.name.localeCompare(b.name)) };
        }),
    ],
    'POST /api/org/prj/ideas/settings': [
        orgRoute('org.prj.ideas.settings', 'PRJ.setup', async (ctx) => {
            requireProjects(ctx);
            const prior = await getDoc(rulesPath(ctx.orgId)), version = Number(prior?.data.version) || 0, why = reason(ctx.body, 'Give the reason for the change');
            if (Number(ctx.body.version) !== version) throw new HttpError(409, 'Someone else changed these settings. Open them again.');
            let rules: IdeaRules;
            try { rules = readRules(ctx.body.rules); } catch (e) { return bad(e); }
            await unitsIn(ctx.orgId, rules.opportunity.measures);
            const was = (await ideaRules(ctx.orgId)).rules, gone = was.scope.filter((x) => !rules.scope.some((y) => y.code === x.code));
            if (gone.length) throw new HttpError(409, `${gone.map((x) => x.label).join(', ')} may be used by a project. Switch it off instead of removing it.`);
            const next = { rules: rules as unknown as Fields, version: version + 1, at: nowIso(), by: ctx.uid, byName: nameOfUser(ctx.me), reason: why } as Fields;
            if (!(await writeDoc(rulesPath(ctx.orgId), next, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed these settings. Open them again.');
            await writeDoc(`${rulesPath(ctx.orgId)}/versions/${version + 1}`, { ...next, before: was as unknown as Fields } as Fields, { exists: false });
            await record(ctx, 'org.prj.ideas.settings', `Version ${version + 1}`, why);
            return { ok: true };
        }),
    ],
    'POST /api/org/prj/ideas/list': [
        orgRoute('org.prj.ideas.list', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            const [raw, scope, { rules }] = await Promise.all([listDocs(`${root(ctx.orgId)}/prj_ideas`), viewScope(ctx), ideaRules(ctx.orgId)]), asks = raw.some((x) => str(x.data.status) === 'funding') ? await (await import('./prjBudget')).asksFor(ctx.orgId) : new Map(), rows = [], docs = await Promise.all(raw.map(async (x) => ({ ...x, data: (await fresh(ctx.orgId, x.data)) as Doc['data'] })));
            for (const x of docs) { if (!sees(ctx, x.data, scope)) continue; const here = await hereOf(ctx, x.data), now = ideaTurn(ctx, x.data, here), fund = fundStep(ctx, x.data, asks.get(x.id)); rows.push({ ...listOut(x.id, x.data, rules), waits: now.turn ? '' : now.why || fund.why, mine: str(x.data.createdBy) === ctx.uid, turn: !!now.turn || fund.mine || (str(x.data.status) === 'draft' && str(x.data.createdBy) === ctx.uid) || studyTurn(ctx, x.data, here('PRJ.approve')).ok }); }
            return { ideas: rows.sort((a, b) => b.id.localeCompare(a.id)) };
        }),
    ],
    'POST /api/org/prj/ideas/get': [
        orgRoute('org.prj.ideas.get', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), d = doc.data, here = await hereOf(ctx, d), [{ rules }, { rules: fin }] = await Promise.all([ideaRules(ctx.orgId), financeRules(ctx.orgId)]), turn = ideaTurn(ctx, d, here), study = studyTurn(ctx, d, here('PRJ.approve')), criteria = (d.criteria as unknown as IdeaRules['criteria']) ?? rules.criteria, rate = await discount(ctx.orgId);
            const c = isObj(d.case) && isObj(d.core) ? readCase(d.case, rules.scope, fin) : null, quotes = c ? (await (await import('./prjQuotes')).requestsOf(ctx.orgId, doc.id)) : [], owner = str(o(d.owner).uid) === ctx.uid || solo(ctx, d), bought = str(o(d.study).status) === 'approved' ? await (await import('./investmentPurchases')).boughtFor(ctx.orgId, 'study', doc.id) : null;
            // A member sees the scores of others only after giving their own.
            const open = str(d.status) !== 'committee' || turn.turn !== 'score', scores = objs(d.scores);
            return {
                idea: { id: doc.id, ...d, core: undefined, needs: undefined, team: undefined, judgements: undefined, jointForm: undefined, history: objs(d.history).slice(-300).reverse(), scores: open ? scores.map((x) => ({ name: str(x.name), at: str(x.at), marks: o(x.marks), note: str(x.note), pct: markPct(o(x.marks) as Record<string, number>, criteria) })) : [], scoreCount: scores.length },
                fund: fundStep(ctx, d, str(d.status) === 'funding' ? (await (await import('./prjBudget')).asksFor(ctx.orgId)).get(doc.id) : undefined), score: open ? averagePct(scores as never, criteria) : null, criteria, case: c, people: await peopleOf(ctx, d, rules), quotes, cost: c ? caseCost(c, studyOf(d)) : null, room: c ? await (await import('./prjBudget')).roomFor(ctx.orgId, str(d.nodeId), isTest(d)) : null, budget: c ? caseBudget(c, studyOf(d)) : null, gaps: c && str(d.status) === 'case' ? caseGaps(c, sizeOf(caseBudget(c, studyOf(d)).total || Number(d.estimate), strs(d.risks), rules)) : [],
                size: c && caseBudget(c).works ? sizeOf(caseBudget(c, studyOf(d)).total, strs(d.risks), rules) : str(d.size), options: c ? c.options.map((x) => weigh(x, rate)) : [], turn: turn.turn, override: turn.override || study.override, why: turn.why || study.why, studyTurn: study.ok, bought,
                can: { edit: str(d.status) === 'draft' && str(d.createdBy) === ctx.uid, withdraw: ['draft', 'head_review'].includes(str(d.status)) && str(d.createdBy) === ctx.uid, reappoint: [...SETUP_STATUS, 'case'].includes(str(d.status) as IdeaStatus) && str(d.status) !== 'appoint' && (strs(o(d.lead).uids).includes(ctx.uid) || solo(ctx, d)), sponsor: ['core', 'team_plan', 'team_pick', 'team_accept', 'case'].includes(str(d.status)) && owner, cancel: ['committee', 'parked', ...SETUP_STATUS, 'case'].includes(str(d.status)) && (here('PRJ.portfolio') || solo(ctx, d)), study: str(d.status) === 'case' && owner && !['approval', 'approved'].includes(str(o(d.study).status)), revisit: revisitRights(ctx, d, here), reviseScore: str(d.status) === 'committee' && str(o(d.revision).target) === 'committee' && scores.some((x) => str(x.uid) === ctx.uid) && (here('PRJ.committee') || solo(ctx, d)) },
                myScore: o(scores.find((x) => str(x.uid) === ctx.uid)?.marks),
                currency: str(d.currency), test: isTest(d), quoteRule: await (async () => { const { listsFor, quoteRuleFor } = await import('./projectLists'); return quoteRuleFor(ctx.orgId, str(d.nodeId), (await listsFor(ctx.orgId)).rules); })(),
            };
        }),
    ],
    'POST /api/org/prj/ideas/save': [
        orgRoute('org.prj.ideas.save', 'PRJ.idea', async (ctx) => {
            requireProjects(ctx);
            const { rules } = await ideaRules(ctx.orgId);
            let idea;
            try { idea = cleanIdea(ctx.body.idea, year()); } catch (e) { return bad(e); }
            const scope = await viewScope(ctx), units = await unitsOf(ctx.orgId), node = units.get(idea.nodeId);
            if (!node || node.level !== 'cost_center' || node.status === 'inactive' || (scope !== 'all' && !scope.has(node.id))) throw new HttpError(403, 'Choose a cost center that you can see.');
            const before: Obj = str(ctx.body.id) ? (await load(ctx, ctx.body.id)).data : {}; idea = await cleanItems(ctx.orgId, idea, before);
            const changes = track({ needs: readNeedItems(before.needItems), proposals: readProposals(before.proposals) }, { needs: idea.needItems, proposals: idea.proposals }, whoOf(ctx));
            const fields: Obj = { ...idea, nodeCode: node.code, nodeName: node.name, currency: cur(ctx), size: sizeOf(idea.estimate, idea.risks, rules) }, id = str(ctx.body.id);
            if (id) {
                const doc = await load(ctx, id);
                if (str(doc.data.status) !== 'draft' || str(doc.data.createdBy) !== ctx.uid) throw new HttpError(403, 'Only its author changes an idea, while it is a draft.');
                await save(ctx, id, doc, { ...doc.data, ...fields, itemLog: logged(doc.data, changes, whoOf(ctx)) }, 'idea changed', told(changes));
                return { id };
            }
            const made = `IDEA_${year()}_${String(await nextOrgCounter(ctx.orgId, `astIdea${year()}`)).padStart(6, '0')}`;
            await save(ctx, made, null, { ...fields, ...testMark(ctx, true), itemLog: logged({}, changes, whoOf(ctx)), status: 'draft', scores: [], createdBy: ctx.uid, createdByName: nameOfUser(ctx.me), createdAt: nowIso() }, 'idea raised');
            return { id: made };
        }),
    ],
    'POST /api/org/prj/ideas/case': [
        orgRoute('org.prj.ideas.case', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), d = doc.data, [{ rules }, { rules: fin }] = await Promise.all([ideaRules(ctx.orgId), financeRules(ctx.orgId)]);
            if (ideaTurn(ctx, d, await hereOf(ctx, d)).turn !== 'case') throw new HttpError(403, 'The case owner writes the business case.');
            const c = readCase(ctx.body.case, rules.scope.filter((x) => x.active), fin), users = new Set((await orgUsers(ctx.orgId)).filter(active).map((u) => u.id)), was = readCase(d.case, rules.scope, fin), core = o(d.core);
            // People, the old assets and the prices from suppliers come from their own steps. They cannot be typed into the case.
            c.sponsorUid = str(o(d.sponsor).uid); c.managerUid = str(o(d.owner).uid);
            for (const r of c.risks) if (r.owner && !users.has(r.owner)) throw new HttpError(400, 'Choose risk owners of your organization.');
            for (const [k, l] of Object.entries(c.technical.picks ?? {}) as Array<[TechKey, string[]]>) if (l.some((x) => !rules.team.lists[TECH_LIST[k]].some((y) => y.code === x))) throw new HttpError(400, 'Technical assessment: choose from the list.');
            await unitsIn(ctx.orgId, [...c.needItems, ...c.needItems.flatMap((x) => x.opp), ...c.proposals]);
            const { listsFor, quoteRuleFor } = await import('./projectLists'), { lists, rules: quoteRules } = await listsFor(ctx.orgId), rule = await quoteRuleFor(ctx.orgId, str(d.nodeId), quoteRules), { fileFor } = await import('./prjFiles'), { fxRate } = await import('./finCore');
            try { settle(lists, c.needItems, c.proposals, { needs: was.needItems, proposals: was.proposals }); settleOpp(c.needItems, was.needItems, rules.opportunity); } catch (e) { return bad(e); }
            for (const p of c.proposals) for (const l of p.lines) {
                const old = was.proposals.find((x) => x.id === p.id)?.lines.find((x) => x.code === l.code)?.quotes ?? [], byTeam = str(core.quotesBy) === 'team';
                // Prices that Procurement or the team collected under a number are never typed over or taken away here.
                l.quotes = [...old.filter((q) => q.request), ...l.quotes.filter((q) => !old.some((x) => x.id === q.id && x.request))];
                for (const q of l.quotes) {
                    const had = old.find((x) => x.id === q.id); if (had && (had.request || JSON.stringify(had) === JSON.stringify(q))) { Object.assign(q, had); continue; }
                    if (!byTeam) throw new HttpError(403, 'Procurement collects the prices of this project. Ask for them on the cost items.');
                    if (q.supplier.length < 2 || q.reference.length < 2) throw new HttpError(400, `${l.label}: enter the supplier and the reference of the quote.`);
                    if (!q.validUntil) throw new HttpError(400, `${l.label}: enter until when the quote holds.`);
                    if (!/^[A-Z]{3}$/.test(q.currency)) throw new HttpError(400, `${l.label}: choose the currency of the quote.`);
                    if (!q.file) throw new HttpError(400, `${l.label}: attach the quote of ${q.supplier}.`);
                    q.rate = q.currency === str(d.currency) ? 1 : await fxRate(q.currency, str(d.currency)); q.request = ''; q.byName = nameOfUser(ctx.me); q.fileName = await fileFor(ctx, q.file, [doc.id]);
                }
            }
            enforceQuotes(c.proposals, rule);
            const off = c.plan.sources.filter((s) => s.pct > 0 && s.code !== 'sale' && !strs(core.models).includes(s.code));
            if (off.length) throw new HttpError(400, `${off.map((s) => s.code).join(', ')}: this funding is not in the certified settings.`);
            const tags = strs(core.replaces);
            if (tags.length) {
                const books = await (await import('./prjFinance')).booksFor(ctx, tags), given = c.replacement ?? was.replacement;
                c.replacement = { costs: given?.costs ?? 'project', money: given?.money ?? 'organization', date: given?.date ?? '', assets: tags.map((tag) => { const a = given?.assets.find((x) => x.tag === tag), n = was.replacement?.assets.find((x) => x.tag === tag); return { tag, name: n?.name || tag, options: a?.options ?? [], chosen: a?.chosen ?? '', reason: a?.reason ?? '', book: books.get(tag) ?? null }; }) };
            } else c.replacement = null;
            const full = readCase(c, rules.scope, fin); enforceQuotes(full.proposals, rule);
            // Who added, changed or removed each need, opportunity, proposal and cost item stays with it, starting with whoever raised the idea.
            seedMarks({ needs: was.needItems, proposals: was.proposals }, { needs: readNeedItems(d.needItems), proposals: readProposals(d.proposals) }, { by: str(d.createdBy), byName: str(d.createdByName), at: str(d.createdAt) });
            const changes = track({ needs: was.needItems, proposals: was.proposals }, { needs: full.needItems, proposals: full.proposals }, whoOf(ctx)), b = caseBudget(full, studyOf(d));
            await save(ctx, doc.id, doc, { ...d, itemLog: logged(d, changes, whoOf(ctx)), case: full as unknown as Fields, budget: b as unknown as Fields, size: b.works ? sizeOf(b.total, strs(d.risks), rules) : d.size, ...(isObj(d.revision) ? { revision: { ...d.revision, caseNeedsSave: false } } : {}) }, 'business case saved', [`${b.total} ${str(d.currency)}`, told(changes)].filter(Boolean).join('. '));
            return { ok: true };
        }),
    ],
    // A small budget to study the idea before it is approved. It buys services only.
    'POST /api/org/prj/ideas/study': [
        orgRoute('org.prj.ideas.study', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), d = doc.data, b = ctx.body, st = o(d.study), act = str(b.action), { rules } = await ideaRules(ctx.orgId), now = nowIso();
            if (act === 'request') {
                if (str(d.status) !== 'case' || (str(o(d.owner).uid) !== ctx.uid && !solo(ctx, d))) throw new HttpError(403, 'The case owner asks for a study budget, while the case is written.');
                if (['approval', 'approved'].includes(str(st.status))) throw new HttpError(409, 'A study was already asked for.');
                const why = reason(b, 'Say what the study must answer'), { planLines } = await import('./investmentPurchases');
                if (!(rules.studyCap > 0)) throw new HttpError(409, 'Study budgets are switched off in Projects setup.');
                sure(b, 'the study is needed to decide on the project');
                const lines = await planLines(ctx, objs(b.lines).map((l) => ({ ...l, technical: str(l.technical).trim() || why })), str(d.nodeId), rules.studyCap, ['service']), amount = Math.round(lines.reduce((s, l) => s + Number(l.budget), 0) * 100) / 100, r = await route(ctx, d, ctx.uid, amount);
                await save(ctx, doc.id, doc, { ...d, study: { status: 'approval', amount, lines, why, by: ctx.uid, byName: nameOfUser(ctx.me), at: now, steps: r.steps } as unknown as Fields }, 'study budget requested', `${amount} ${str(d.currency)}: ${why}`);
                return { ok: true };
            }
            const turn = studyTurn(ctx, d, await at(ctx, 'PRJ.approve', str(d.nodeId)));
            if (!turn.ok) throw new HttpError(403, turn.why || 'Nothing waits for your decision here.');
            if (turn.override) bypass(ctx, 'prj.idea.study_approver');
            if (act === 'return') { const why = reason(b, 'Say what must change'); await save(ctx, doc.id, doc, { ...d, study: { ...st, status: 'returned', returnReason: why } as Fields }, 'study budget returned', why, turn.override); return { ok: true }; }
            if (act !== 'approve') throw new HttpError(400, 'Unknown action.');
            sure(b, 'you checked the study and its budget');
            const cur1 = objs(st.steps).find((x) => str(x.status) === 'pending')!, steps = objs(st.steps).map((x) => (x === cur1 ? { ...x, status: 'approved', by: ctx.uid, byName: nameOfUser(ctx.me), at: now } : x)), all = steps.every((x) => str(x.status) === 'approved');
            await save(ctx, doc.id, doc, { ...d, study: { ...st, steps, status: all ? 'approved' : 'approval', approvedAt: all ? now : '', approvedBy: all ? ctx.uid : '', approvedByName: all ? nameOfUser(ctx.me) : '' } as Fields }, all ? 'study budget approved' : 'study budget approved at one level', str(cur1.level), turn.override);
            return all ? raiseStudy(ctx, doc.id) : { ok: true };
        }),
    ],
    'POST /api/org/prj/ideas/study/raise': [
        orgRoute('org.prj.ideas.study.raise', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), d = doc.data;
            if (str(o(d.owner).uid) !== ctx.uid && !solo(ctx, d)) throw new HttpError(403, 'The case owner does this.');
            if (str(o(d.study).status) !== 'approved' || str(o(d.study).requirementId)) throw new HttpError(409, 'There is nothing left to send.');
            return raiseStudy(ctx, doc.id);
        }),
    ],
    'POST /api/org/prj/ideas/act': [
        orgRoute('org.prj.ideas.act', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), d = doc.data, b = ctx.body, act = str(b.action), s = str(d.status) as IdeaStatus, { rules } = await ideaRules(ctx.orgId), here = await hereOf(ctx, d), turn = ideaTurn(ctx, d, here), now = nowIso(), me = { by: ctx.uid, byName: nameOfUser(ctx.me), at: now };
            const need = (t: IdeaTurn) => { if (turn.turn !== t) throw new HttpError(403, turn.why || 'This step is not yours.'); if (turn.override) bypass(ctx, `prj.idea.${t}`); };
            const put = (patch: Obj, action: string, note = '') => save(ctx, doc.id, doc, { ...d, returnReason: '', ...patch }, action, note, turn.override);
            const mine = str(d.createdBy) === ctx.uid;

            if (act === 'revisit') {
                const target = str(b.target) as 'committee' | 'people' | 'settings', rights = revisitRights(ctx, d, here);
                if (!['committee', 'people', 'settings'].includes(target) || !rights[target]) throw new HttpError(403, 'You cannot return this project to that step.');
                const why = reason(b, 'Give the reason for returning'), override = solo(ctx, d) && !(here('PRJ.portfolio') || (target !== 'committee' && [str(o(d.owner).uid), str(o(d.sponsor).uid), ...strs(o(d.lead).uids)].includes(ctx.uid)));
                sure(b, 'the earlier step should be reopened');
                if (override) bypass(ctx, 'prj.idea.revisit');
                const priorApproval = isObj(d.approval) ? [{ ...d.approval, archivedAt: now, archivedByName: me.byName, reason: why }] : [];
                await save(ctx, doc.id, doc, { ...d, status: target === 'committee' ? 'committee' : target === 'settings' ? 'core' : 'team_plan', lastReopenedAt: now,
                    revision: { target, from: s, by: ctx.uid, byName: me.byName, at: now, reason: why, originalNeeds: objs(d.needs), originalCore: o(d.core), removeUids: [], caseNeedsSave: isObj(d.case) },
                    pastApprovals: [...objs(d.pastApprovals), ...priorApproval].slice(-20), approval: null, technicalReview: null, judgements: [], jointForm: null, teamResult: null, returned: null, changed: null, approvedAt: '',
                    ...(target === 'settings' ? { certified: null, coreSet: null } : {}), returnReason: '' }, `returned to ${target}`, why, override);
                return { ok: true };
            } else if (act === 'submit') {
                if (s !== 'draft' || !mine) throw new HttpError(403, 'Its author sends an idea.');
                const gap = ideaGaps(d, year())[0];
                if (gap) throw new HttpError(409, gap);
                sure(b, 'the idea is described as well as you can now');
                let head = await headOf(ctx.orgId, str(d.nodeId), ctx.uid);
                if (!head) { if (!solo(ctx, d)) throw new HttpError(409, 'The organization structure names no head for this department. Ask your administrator to set one.'); bypass(ctx, 'prj.idea.head_missing'); head = { uids: [], title: 'Department head', unit: '' }; }
                await put({ status: 'head_review', head, submittedAt: now, size: sizeOf(Number(d.estimate), strs(d.risks), rules) }, 'sent to the department head', head.title);
            } else if (act === 'withdraw') {
                if (!['draft', 'head_review'].includes(s) || !mine) throw new HttpError(403, 'Its author withdraws an idea, before the head decides.');
                await put(s === 'draft' ? { status: 'cancelled' } : { status: 'draft' }, s === 'draft' ? 'draft cancelled' : 'taken back');
            } else if (act === 'head_confirm') {
                need('head'); sure(b, 'your department needs this');
                await put({ status: 'committee', head: { ...o(d.head), ...me, note: str(b.note).slice(0, 500) }, quorum: rules.quorum, criteria: rules.criteria as unknown as Fields, scores: [] }, 'need confirmed by the department head', str(b.note));
            } else if (act === 'head_return') {
                need('head'); const why = reason(b, 'Say what must change'); await put({ status: 'draft', returnReason: why }, 'returned by the department head', why);
            } else if (act === 'head_reject') {
                need('head'); const why = reason(b, 'Give the reason'); await put({ status: 'rejected', returnReason: why }, 'rejected by the department head', why);
            } else if (act === 'score' || act === 'revise_score') {
                if (act === 'score') need('score');
                else if (s !== 'committee' || str(o(d.revision).target) !== 'committee' || !objs(d.scores).some((x) => str(x.uid) === ctx.uid) || !(here('PRJ.committee') || solo(ctx, d))) throw new HttpError(403, 'Only the committee member who scored can change that score.');
                let marks; try { marks = cleanMarks(b.marks, (d.criteria as unknown as IdeaRules['criteria']) ?? rules.criteria); } catch (e) { return bad(e); }
                sure(b, 'you have no personal interest in this idea');
                // Alone in test mode, one score stands for the whole committee.
                await put({ scores: [...objs(d.scores).filter((x) => act !== 'revise_score' || str(x.uid) !== ctx.uid), { uid: ctx.uid, name: me.byName, at: now, marks, note: '' }] as unknown as Fields, ...(turn.override ? { quorum: 1 } : {}) }, act === 'revise_score' ? 'committee score changed' : 'scored', `${markPct(marks, (d.criteria as unknown as IdeaRules['criteria']) ?? rules.criteria)}%`);
            } else if (act === 'promote') {
                need('chair');
                if (s !== 'committee') throw new HttpError(409, 'Take it back to the committee first.');
                const pct = averagePct(objs(d.scores) as never, (d.criteria as never) ?? rules.criteria) ?? 0;
                const lead = await (await import('./prjPeople')).leadOf(ctx.orgId, str(d.nodeId), rules);
                const note = pct < rules.passMark ? reason(b, `The score is ${pct}%, below ${rules.passMark}%. Say why it goes on`) : str(b.note).slice(0, 500);
                sure(b, 'the committee promotes this idea');
                const rev = o(d.revision), prior = str(rev.from), resume = str(rev.target) === 'committee' ? ([...SETUP_STATUS].includes(prior as IdeaStatus) ? prior : isObj(d.case) ? 'case' : 'appoint') : 'appoint';
                await put({ status: resume, lead: o(d.lead).title ? d.lead : lead, chair: { ...me, score: pct, note }, ...(str(rev.target) === 'committee' && !isObj(d.case) ? { revision: null } : {}) }, 'promoted by the committee', `${pct}%${note ? `: ${note}` : ''}`);
            } else if (act === 'park') {
                need('chair'); const why = reason(b, 'Say why it waits'); await put({ status: 'parked', returnReason: why }, 'parked', why);
            } else if (act === 'reopen') {
                need('chair'); if (s !== 'parked') throw new HttpError(409, 'This idea is not parked.');
                await put({ status: 'committee', scores: [], quorum: rules.quorum, criteria: rules.criteria as unknown as Fields }, 'back with the committee', str(b.note));
            } else if (act === 'reject' && ['committee', 'parked'].includes(s)) {
                need('chair'); const why = reason(b, 'Give the reason'); await put({ status: 'rejected', returnReason: why }, 'rejected by the committee', why);
            } else if (act === 'cancel') {
                if (!['committee', 'parked', ...SETUP_STATUS, 'case'].includes(s) || !(here('PRJ.portfolio') || solo(ctx, d))) throw new HttpError(403, 'The committee chair cancels an idea.');
                if (str(o(d.study).status) === 'approval') throw new HttpError(409, 'A study budget waits for approval. Decide it first.');
                const why = reason(b, 'Give the reason'); await put({ status: 'cancelled', returnReason: why }, 'cancelled', why);
            } else if (act === 'submit_case') {
                need('case');
                if (o(d.revision).caseNeedsSave === true) throw new HttpError(409, 'Review and save the business case after the returned step before sending it.');
                if (str(o(d.study).status) === 'approval') throw new HttpError(409, 'The study budget waits for approval. Wait for that decision first.');
                if ((await listDocs(`${root(ctx.orgId)}/prj_budget_requests`)).some((r) => str(r.data.kind) === 'early' && ['open', 'returned'].includes(str(r.data.status)) && str(o(r.data.data).id) === doc.id)) throw new HttpError(409, 'The request for early work waits for a decision. Wait for it, or withdraw it.');
                const c = readCase(d.case, rules.scope, (await financeRules(ctx.orgId)).rules), money = caseBudget(c, studyOf(d)), size = sizeOf(money.total, strs(d.risks), rules), gaps = caseGaps(c, size);
                if (gaps.length) throw new HttpError(409, `Still needed: ${gaps.join('; ')}.`);
                sure(b, 'the figures are complete and come from evidence you can show');
                // The route is checked now, so that nobody finds out at the end that it has no approver.
                await route(ctx, d, str(o(d.owner).uid), money.total);
                const skipped = !!str(o(d.teamSkip).by);
                if (!skipped && !allIn(objs(d.needs) as unknown as Need[], objs(d.team) as unknown as Member[])) throw new HttpError(409, 'The team is not complete.');
                if (skipped && !evaluatorsOf(d).length) throw new HttpError(409, 'Name the sponsor to review the business case.');
                // A returned case goes back to the person who returned it. A case that has become large still gets the technical review it never had.
                const back = o(d.returned), to = str(back.status), late = Math.abs((Number(back.total) || 0) - money.total) > 0.01 ? { from: Number(back.total) || 0, to: money.total, after: [...(isObj(d.technicalReview) ? [str(o(d.technicalReview).byName)] : []), ...objs(o(back.approval).steps).filter((x) => str(x.status) === 'approved').map((x) => str(x.byName))].filter(Boolean) } : null;
                if (['case_technical', 'case_finance', 'approval'].includes(to)) {
                    const first = size === 'large' && !isObj(d.technicalReview) ? 'case_technical' : to; let approval: Obj | null = null;
                    if (first === 'approval') {
                        const r = await route(ctx, d, str(o(d.owner).uid), money.total), old = objs(o(back.approval).steps), steps = (r.steps as unknown as Obj[]).map((x) => old.find((y) => str(y.status) === 'approved' && str(y.level) === str(x.level) && str(y.positionCode) === str(x.positionCode)) ?? x);
                        approval = { ...o(back.approval), amount: money.total, authorityVersion: r.version, steps: steps.some((x) => str(x.status) === 'pending') ? steps : old };
                    }
                    await put({ status: first, size, budget: money as unknown as Fields, caseAt: now, approval: approval as Fields | null, returned: null, changed: late?.after.length ? late : null }, 'business case corrected and sent back', `${str(back.byName)}${late ? `, ${late.from} is now ${late.to} ${str(d.currency)}` : ''}`);
                    return { ok: true };
                }
                await put({ status: 'case_team', size, returned: null, changed: null, budget: money as unknown as Fields, caseAt: now, judgements: [], jointForm: null, teamResult: null, technicalReview: null, approval: null }, skipped && !teamOf(d).length ? 'business case sent to the sponsor' : 'business case sent to the team', `${money.total} ${str(d.currency)}, ${size}`);
            } else if (act === 'take_back') {
                if (!['case_team', 'case_technical', 'case_finance'].includes(s) || str(o(d.owner).uid) !== ctx.uid) throw new HttpError(403, 'The case owner takes it back, before finance decides.');
                await put({ status: 'case', returned: null }, 'business case taken back');
            } else if (act === 'technical_ok') {
                need('technical'); sure(b, 'you checked the technical assessment'); const note = reason(b, 'Give your conclusion');
                await put({ status: 'case_finance', technicalReview: { ...me, note } }, 'technical review passed', note);
            } else if (act === 'finance_ok') {
                need('finance'); const note = reason(b, 'Record your review');
                sure(b, 'you checked the costs, the funding and the accounting treatment');
                const total = Number(o(d.budget).total) || 0, r = await route(ctx, d, str(o(d.owner).uid), total);
                await put({ status: 'approval', approval: { amount: total, steps: r.steps, authorityVersion: r.version, startedAt: now, finance: { ...me, note } } as unknown as Fields }, 'finance review passed', note);
            } else if (['technical_return', 'finance_return', 'return'].includes(act)) {
                need(act === 'technical_return' ? 'technical' : act === 'finance_return' ? 'finance' : 'approve');
                const why = reason(b, 'Say what must change'); await put({ status: 'case', approval: null, returned: { status: s, ...me, approval: d.approval ?? null, total: Number(o(d.budget).total) || 0 } as Fields, returnReason: why }, act === 'technical_return' ? 'returned by the technical reviewer' : act === 'finance_return' ? 'returned by finance' : 'returned by an approver', why);
            } else if (act === 'reject') {
                need('approve'); const why = reason(b, 'Give the reason'); await put({ status: 'rejected', returnReason: why }, 'rejected', why);
            } else if (act === 'approve') {
                need('approve'); sure(b, 'you reviewed the business case and its budget');
                const ap = o(d.approval), cur1 = pending(d)!, steps = objs(ap.steps).map((x) => (x === cur1 ? { ...x, status: 'approved', by: ctx.uid, byName: me.byName, at: now, note: str(b.note).slice(0, 300) } : x));
                if (steps.some((x) => str(x.status) !== 'approved')) { await put({ approval: { ...ap, steps } as Fields }, `approved at level ${str(cur1.level)}`, str(b.note)); return { ok: true }; }
                // It opens as a project once the yearly project budget has money for it (prjBudget.ts).
                await put({ status: 'funding', approvedAt: now, revision: null, approval: { ...ap, steps } as Fields }, 'business case approved', 'Waits for its budget');
                return { ok: true, funding: true };
            } else throw new HttpError(400, 'Unknown action.');
            if (['reject', 'head_reject', 'cancel', 'withdraw'].includes(act)) await (await import('./prjBudget')).releaseHolds(ctx, doc.id, isTest(d)).catch((e) => console.error('Budget hold not returned', doc.id, e));
            return { ok: true };
        }),
    ],
    // Opens the project of an approved idea when the first attempt was cut off. It never opens a second one.
    'POST /api/org/prj/ideas/open-project': [
        orgRoute('org.prj.ideas.open-project', 'PRJ.idea', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), id = str(doc.data.projectId);
            if (str(doc.data.status) !== 'approved' || !id) throw new HttpError(409, 'This idea is not approved.');
            await (await import('./prj')).createProjectFromIdea(ctx, id, doc.id);
            return { ok: true, projectId: id };
        }),
    ],
    // After the project: another person confirms what each benefit really brought.
    'POST /api/org/prj/ideas/benefit': [
        orgRoute('org.prj.ideas.benefit', 'PRJ.score', async (ctx) => {
            const doc = await load(ctx, ctx.body.id), d = doc.data, code = str(ctx.body.code), b = objs(o(d.case).benefits).find((x) => str(x.code) === code), got = o(d.benefitResults);
            if (str(d.status) !== 'approved' || !b) throw new HttpError(404, 'Benefit not found.');
            if (!(await at(ctx, 'PRJ.score', str(d.nodeId)))) throw new HttpError(403, 'You review projects of other cost centers.');
            if ([...makers(d), str(o(d.case).managerUid)].includes(ctx.uid)) { if (!solo(ctx, d)) throw new HttpError(403, 'You took part in this project, so someone else confirms its benefits.'); bypass(ctx, 'prj.idea.benefit_reviewer'); }
            if (isObj(got[code])) throw new HttpError(409, 'This benefit was already confirmed.');
            const note = reason(ctx.body, 'Give the evidence'), actual = str(ctx.body.actual).trim() === '' ? null : Number(ctx.body.actual);
            if (actual !== null && !Number.isFinite(actual)) throw new HttpError(400, 'The result must be a number.');
            if (b.target !== null && actual === null) throw new HttpError(400, 'Enter the result measured.');
            sure(ctx.body, 'you checked the evidence yourself');
            await save(ctx, doc.id, doc, { ...d, benefitResults: { ...got, [code]: { reached: ctx.body.reached === true, actual, note, by: ctx.uid, byName: nameOfUser(ctx.me), at: nowIso() } } as Fields }, 'benefit confirmed', `${code}, ${ctx.body.reached === true ? 'reached' : 'not reached'}: ${note}`);
            return { ok: true };
        }),
    ],
};

/** Sends an approved study to Procurement. A problem never undoes the approval: it is shown and can be tried again. */
async function raiseStudy(ctx: OrgContext, id: string): Promise<{ ok: true; requirementId: string; problem: string }> {
    const doc = (await getDoc(path(ctx.orgId, id)))!, d = doc.data, st = o(d.study);
    let made = '', problem = '';
    try {
        const { raiseForInvestment, boughtFor } = await import('./investmentPurchases'), had = await boughtFor(ctx.orgId, 'study', id), users = await orgUsers(ctx.orgId), who = users.find((u) => u.id === str(st.by)) ?? ctx.me;
        made = had.requirements.find((r) => !r.package)?.id || (await raiseForInvestment(ctx, { kind: 'study', id, name: `Study: ${str(d.title)}` }, objs(st.lines), who, { uid: str(st.approvedBy), name: str(st.approvedByName) }, { parent: d }));
    } catch (e) { if (!(e instanceof HttpError)) console.error('Study purchase failed', id, e); problem = e instanceof HttpError ? e.message : 'The purchase could not be raised. Try again.'; }
    await save(ctx, id, doc, { ...d, study: { ...st, requirementId: made, problem } as Fields }, made ? 'study sent to Procurement' : 'study not sent', made || problem);
    return { ok: true, requirementId: made, problem };
}

/** Sends approved early work to Procurement. Like a study, it can be tried again and is never raised twice. */
export async function raiseEarly(ctx: OrgContext, id: string): Promise<{ requirementId: string; problem: string }> {
    const doc = (await getDoc(path(ctx.orgId, id)))!, d = doc.data, e = o(d.early), ref = str(e.ref);
    let made = str(e.requirementId), problem = '';
    if (made) return { requirementId: made, problem };
    try {
        const { raiseForInvestment, boughtFor } = await import('./investmentPurchases'), had = await boughtFor(ctx.orgId, 'study', id), who = (await orgUsers(ctx.orgId)).find((u) => u.id === str(e.by)) ?? ctx.me;
        made = had.requirements.find((r) => r.package === ref)?.id || (await raiseForInvestment(ctx, { kind: 'study', id, name: `Early work: ${str(d.title)}`, package: ref }, objs(e.lines), who, { uid: str(e.approvedBy), name: str(e.approvedByName) }, { parent: d }));
    } catch (err) { if (!(err instanceof HttpError)) console.error('Early work purchase failed', id, err); problem = err instanceof HttpError ? err.message : 'The purchase could not be raised. Try again.'; }
    await save(ctx, id, doc, { ...d, early: { ...e, requirementId: made, problem } as Fields }, made ? 'early work sent to Procurement' : 'early work not sent', made || problem);
    return { requirementId: made, problem };
}
