import { HttpError, getDoc, isObj, listDocs, nowIso, rateLimit, runQuery, str, encodeValue, type Doc } from './core';
import { orgRoute, runAs, type OrgContext } from './guards';
import { wiredRoute, type GovernanceHandlerMetadata } from './transactionRuntime';
import { enforceOrgTransactionGovernance } from './unifiedGovernanceRuntime';
import { orgUsers, record } from './org';
import { actionsFor, type Action } from './prjRequests';
import { leaveOf, nameIn, rulesOf, strs, TASKS } from './tat';
import { envFor, syncWorkflowActions, whenOf, type TaskDoc } from './workflowActions';
import { dueAt, isDecision, localDay, workHours, type Away, type TatRules } from '../src/shared/tat';

// Approvals of projects in one place. Nothing is decided here: every decision goes to the route of its own module, under
// that route's rights, rules, chart of authority and audit. This file only knows which route belongs to which step.

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
type Task = { id: string; t: TaskDoc };
const has = (d: Doc, uid: string) => strs(d.data.recipients).includes(uid) && !strs(d.data.withdrawn).includes(uid);
export const mineOpen = async (org: string, uid: string): Promise<Task[]> => (await runQuery({ from: [{ collectionId: 'workflow_tasks' }], where: { fieldFilter: { field: { fieldPath: 'recipients' }, op: 'ARRAY_CONTAINS', value: encodeValue(uid) } } }, `organizations/${org}`)).filter((d) => str(d.data.status) === 'open' && has(d, uid)).map((d) => ({ id: d.id, t: d.data as TaskDoc }));

/** What a person can answer from here. A step that needs more than a comment has no action and opens its own page. */
export async function answersOf(ctx: OrgContext, t: TaskDoc): Promise<Action[]> {
    const a = t.args ?? {}, id = str(t.project), key = t.stageKey, starts = (...l: string[]) => l.some((x) => key.startsWith(`${x}|`)), yes = (label: string, route: string, body: Obj, confirm: string, needed = false, comment = 'Comment'): Action => ({ key: 'approve', label, tone: 'primary', route, body, comment, needed, confirm }), no = (route: string, body: Obj, label = 'Return', comment = 'What must change?'): Action => ({ key: 'return', label, tone: 'secondary', route, body, comment, needed: true, confirm: '' });
    switch (t.adapter) {
        case 'prj.idea': return starts('head', 'technical', 'level', 'study') ? (await actionsFor(ctx, 'idea', t.refId).catch(() => ({ actions: [] as Action[] }))).actions : [];
        case 'prj.budget': return starts('returned') ? [] : (await actionsFor(ctx, 'budget', t.refId).catch(() => ({ actions: [] as Action[] }))).actions;
        case 'prj.plan': return key === 'first' || starts('returned') ? [] : (await actionsFor(ctx, 'plan', t.refId).catch(() => ({ actions: [] as Action[] }))).actions;
        case 'prj.proof': return starts('waiting') ? [yes('Approve', 'prj/proof/decide', { id: t.refId.split('__')[0], log: t.refId, action: 'confirm' }, 'I checked it.'), no('prj/proof/decide', { id: t.refId.split('__')[0], log: t.refId, action: 'return' })] : [];
        case 'prj.step': return a.way === 'doc' && id ? [yes('Approve', 'prj/proof/approve', { id, items: [a.item] }, 'I checked that it is done.')] : [];
        case 'prj.milestone': return a.item ? [yes('Accept', 'prj/plan/act', { id, phase: a.phase, item: a.item, action: 'mark_ok' }, 'I checked the proof.'), no('prj/plan/act', { id, phase: a.phase, item: a.item, action: 'mark_back' }, 'Return', 'What is missing?')] : [];
        case 'prj.milestone_money': return a.item ? [yes('Accept and release', 'prj/plan/act', { id, phase: a.phase, item: a.item, action: 'mark_pay' }, 'I accept the work and release its money.')] : [];
        case 'prj.phase': return !a.phase ? [] : starts('close') ? [yes('Close the phase', 'prj/plan/act', { id: t.refId, phase: a.phase, action: 'close' }, 'I checked that the phase is finished.'), no('prj/plan/act', { id: t.refId, phase: a.phase, action: 'close_return' })] : starts('owner') ? [yes('Accept', 'prj/plan/act', { id: t.refId, phase: a.phase, action: 'accept' }, 'The time for this phase is free.'), no('prj/plan/act', { id: t.refId, phase: a.phase, action: 'decline' }, 'Decline', 'Reason')] : [];
        case 'prj.scope': return !starts('returned') && a.item && Number(a.amount) > 0 ? [yes('Approve', 'prj/plan/scope', { id: str(t.project), action: 'confirm', items: [{ id: a.item, amount: Number(a.amount) }] }, 'I checked the scope and its cost.'), no('prj/plan/scope', { id: str(t.project), action: 'return', items: [{ id: a.item, amount: Number(a.amount) }] })] : [];
        case 'prj.rfp': return starts('technical', 'manager', 'sponsor', 'authority') ? [yes(starts('technical') ? 'Pass' : 'Approve', 'prj/rfp/act', { rfp: t.refId, action: 'approve' }, 'I checked the request for proposal.', starts('technical'), starts('technical') ? 'Your conclusion' : 'Comment'), no('prj/rfp/act', { rfp: t.refId, action: 'return' })] : [];
        case 'prj.package': return starts('technical_review') ? [yes('Pass', 'prj/packages/act', { id: t.refId, action: 'technical_ok' }, 'I checked the specifications and the drafts.', true, 'Your conclusion'), no('prj/packages/act', { id: t.refId, action: 'return' })] : starts('sponsor_review') ? [yes('Release', 'prj/packages/act', { id: t.refId, action: 'release' }, 'The scope is complete and Procurement may start.'), no('prj/packages/act', { id: t.refId, action: 'return' })] : [];
        case 'prj.cost_share': return [yes('Approve', 'prj/costs/decide', { id: t.refId, action: 'approve' }, 'I checked the costs, the shares and the accounting.'), no('prj/costs/decide', { id: t.refId, action: 'return' })];
        case 'prj.work': return starts('change') ? [yes('Approve', 'prj/work/change', { id, contract: t.refId, action: 'approve' }, 'I checked the terms and the value.'), no('prj/work/change', { id, contract: t.refId, action: 'return' })] : [];
        case 'prj.work_day': return starts('confirm') ? [yes('Confirm', 'prj/work/days', { id, days: [t.refId], action: 'confirm' }, 'I checked who was on site.')] : [];
        case 'prj.work_overtime': return [yes('Approve', 'prj/work/overtime', { id, overtime: t.refId, action: 'approve' }, 'The overtime is needed.'), no('prj/work/overtime', { id, overtime: t.refId, action: 'refuse' }, 'Refuse', 'Reason')];
        case 'prj.entry': return starts('level') ? [yes('Approve', 'prj/entry-act', { id, code: t.refId.split('__')[1] ?? '', action: 'approve_step' }, 'I reviewed the amount, the documents and the budget.'), no('prj/entry-act', { id, code: t.refId.split('__')[1] ?? '', action: 'return_approval' })] : [];
        default: return [];
    }
}

// ----- Acting for someone who is away -----

export interface Cover { from: string; name: string; max: number; id: string }
/** People who named this person as their delegate for today. */
export async function coversFor(org: string, uid: string, users: Doc[]): Promise<Cover[]> {
    const today = nowIso().slice(0, 10), names = new Map(users.map((u) => [u.id, u]));
    return (await listDocs(`organizations/${org}/approval_delegations`).catch(() => [] as Doc[])).filter((d) => str(d.data.status) === 'active' && str(d.data.toUid) === uid && str(d.data.startsOn) <= today && str(d.data.endsOn) >= today && names.has(str(d.data.fromUid)) && str(names.get(str(d.data.fromUid))!.data.status) !== 'disabled').map((d) => ({ from: str(d.data.fromUid), name: nameIn(names.get(str(d.data.fromUid))), max: Number(d.data.maxAmount) || 0, id: d.id }));
}
const lateNow = (t: TaskDoc, rules: TatRules, away: Away) => workHours(t.createdAt, nowIso(), rules.clock, away) > (Number(t.hours) || rules.hours[t.kind ?? 'work']);
const isAway = (away: Away, day: string) => away.some(([a, b]) => a <= day && day <= b);
/** A delegate decides only when the person is on leave or the time is over, within the agreed value, and never on own work. */
export function mayCover(t: TaskDoc, c: Cover, uid: string, rules: TatRules, away: Away): string {
    if (!isDecision(t.kind ?? 'work')) return 'Only approvals can be decided for someone else.';
    if (t.owner === uid) return 'You prepared this, so someone else decides it.';
    if (t.money && t.amount === undefined) return 'Its value is not shown here, so the person decides it.';
    if (t.money && (t.amount ?? 0) > c.max) return `It is above the value you may decide for ${c.name}.`;
    return isAway(away, localDay(rules.clock, Date.now())) || lateNow(t, rules, away) ? '' : `${c.name} still has time to decide.`;
}

export interface Row { id: string; adapter: string; step: string; title: string; label: string; module: string; ref: string; kind: string; money: boolean; details: Array<{ label: string; value: string }>; project: string; projectName: string; since: string; due: string; dueText: string; used: number; allowed: number; late: boolean; link: string; linkLabel: string; test: boolean; decide: boolean; for: string; actions: Array<Omit<Action, 'route' | 'body'>> }
const say = (l: Action[]) => l.map(({ route: _r, body: _b, ...x }) => { void _r; void _b; return x; });
export async function rowOf(ctx: OrgContext, x: Task, rules: TatRules, away: Away, names: Map<string, string>, for_ = '', actions?: Action[]): Promise<Row> {
    const { id, t } = x, kind = t.kind ?? 'work', allowed = Number(t.hours) || rules.hours[kind], used = workHours(t.createdAt, nowIso(), rules.clock, away), due = dueAt(t.createdAt, allowed, rules.clock, away);
    return { id, adapter: t.adapter, step: t.stageLabel, title: t.title, label: t.label, module: t.module, ref: t.ref, kind, money: t.money === true, details: t.details ?? [], project: str(t.project), projectName: names.get(str(t.project)) ?? '', since: t.createdAt, due, dueText: whenOf(due, rules.clock.zone), used, allowed, late: used > allowed, link: t.link, linkLabel: t.linkLabel, test: t.testMode === true, decide: isDecision(kind), for: for_, actions: say(actions ?? (await answersOf(ctx, t))) };
}
async function pool<T, R>(list: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> { const out: R[] = []; for (let i = 0; i < list.length; i += n) out.push(...(await Promise.all(list.slice(i, i + n).map(fn)))); return out; }
/** The context of the person who is away, with the name of both, for one decision. The audit keeps who really did it. */
async function asDelegate(ctx: OrgContext, c: Cover): Promise<OrgContext> {
    const p = (await envFor(ctx.orgId, ctx.org, ctx)).byUid.get(c.from); if (!p) throw new HttpError(409, `${c.name} is no longer active.`);
    return { ...p.ctx, claims: ctx.claims, meta: ctx.meta, actor: ctx.actor, testMode: false, bypassed: [], me: { ...p.user, data: { ...p.user.data, firstName: nameIn(ctx.me), lastName: `for ${c.name}`, displayName: `${nameIn(ctx.me)} for ${c.name}` } } } as OrgContext;
}

/** One decision, taken by the route of its module. Used by the page and by the reminder. */
export async function decide(ctx: OrgContext, id: string, key: string, b: { note?: string; confirm?: boolean; bulk?: boolean; contingency?: boolean }): Promise<{ ok: true; said: string }> {
    const doc = /^wf_[a-f0-9]{32}$/.test(id) ? await getDoc(`${TASKS(ctx.orgId)}/${id}`) : null; if (!doc) throw new HttpError(404, 'This approval was not found.');
    const t = doc.data as TaskDoc; if (t.status !== 'open') throw new HttpError(409, 'This was decided already.');
    let as = ctx, cover: Cover | undefined;
    if (!has(doc, ctx.uid)) {
        const [covers, rules, leave] = await Promise.all([orgUsers(ctx.orgId).then((u) => coversFor(ctx.orgId, ctx.uid, u)), rulesOf(ctx.orgId), leaveOf(ctx.orgId)]); cover = covers.find((c) => has(doc, c.from)); if (!cover) throw new HttpError(403, 'This waits for someone else.');
        const why = mayCover(t, cover, ctx.uid, rules, leave.get(cover.from) ?? []); if (why) throw new HttpError(403, why); as = await asDelegate(ctx, cover);
    }
    if (b.bulk && t.money) throw new HttpError(400, 'Approvals with money are decided one by one.');
    const act = (await answersOf(as, t)).find((x) => x.key === key); if (!act) throw new HttpError(409, 'Open the record to decide this.');
    const note = str(b.note).trim().slice(0, 1000); if (act.needed && note.length < 10) throw new HttpError(400, `${act.comment.replace(/\?$/, '')}: at least 10 characters.`); if (act.confirm && b.confirm !== true) throw new HttpError(400, 'Confirm that you checked it.');
    const path = `POST /api/org/${act.route}`; if (!wiredRoute(path)) await import('./index'); const route = wiredRoute(path) as Array<{ governanceMetadata?: GovernanceHandlerMetadata }> | undefined, meta = route?.[0]?.governanceMetadata; if (!route || !meta) throw new HttpError(500, 'This step cannot be decided here.');
    const body = { ...act.body, note, reason: note, confirm: b.confirm === true, confirmed: b.confirm === true, ...(b.contingency === true ? { contingency: true } : {}) };
    const finish = await enforceOrgTransactionGovernance({ orgId: ctx.orgId, name: meta.name, permission: meta.permission, effectivePermissionGranted: true, org: ctx.org, uid: as.uid, body });
    try { await runAs(as, route, body); } catch (e) { await finish?.(false); throw e; }
    await finish?.(true);
    await record(ctx, 'org.workflow.decided', `${t.ref} ${t.title}`.slice(0, 160), `${act.label}: ${t.stageLabel}${cover ? `, for ${cover.name} (${cover.id})` : ''}${note ? `. ${note}` : ''}`.slice(0, 900));
    await syncWorkflowActions({ ...ctx, body: { ref: t.refId }, ...(cover ? { actingFor: cover.from } : {}) } as OrgContext, meta.name);
    return { ok: true, said: `${act.label}: ${t.stageLabel}` };
}

/** Everything that waits for this person, and what they may decide for someone who is away. */
export async function waiting(ctx: OrgContext, keep: (t: TaskDoc) => boolean = () => true, answers = true): Promise<Row[]> {
    const users = await orgUsers(ctx.orgId), [rules, leave, mine, covers, projects] = await Promise.all([rulesOf(ctx.orgId), leaveOf(ctx.orgId), mineOpen(ctx.orgId, ctx.uid), coversFor(ctx.orgId, ctx.uid, users), listDocs(`organizations/${ctx.orgId}/prj_projects`).catch(() => [] as Doc[])]), names = new Map(projects.map((p) => [p.id, str(p.data.name)]));
    const rows = await pool(mine.filter((x) => keep(x.t)), 8, (x) => rowOf(ctx, x, rules, leave.get(ctx.uid) ?? [], names, '', answers ? undefined : []));
    for (const c of covers) { const away = leave.get(c.from) ?? [], list = (await mineOpen(ctx.orgId, c.from)).filter((x) => keep(x.t) && !strs(x.t.recipients).includes(ctx.uid) && !mayCover(x.t, c, ctx.uid, rules, away)); if (!list.length) continue; const as = await asDelegate(ctx, c); rows.push(...(await pool(list, 8, (x) => rowOf(as, x, rules, away, names, c.name, answers ? undefined : [])))); }
    return rows.sort((a, b) => Number(b.late) - Number(a.late) || a.due.localeCompare(b.due));
}
const ofProjects = (t: TaskDoc) => t.module === 'Projects' || !!str(t.project);

export const approvalRoutes = {
    'POST /api/org/prj/approvals/list': [
        orgRoute('org.prj.approvals.list', 'WF.mine', async (ctx) => {
            const rows = await waiting(ctx, ofProjects), since = new Date(Date.now() - 30 * 86_400_000).toISOString(), done = (await runQuery({ from: [{ collectionId: 'workflow_tasks' }], where: { fieldFilter: { field: { fieldPath: 'closedBy' }, op: 'EQUAL', value: encodeValue(ctx.uid) } } }, `organizations/${ctx.orgId}`)).filter((d) => ofProjects(d.data as TaskDoc) && str(d.data.closedAt) >= since).sort((a, b) => str(b.data.closedAt).localeCompare(str(a.data.closedAt))).slice(0, 60);
            return { rows, done: done.map((d) => ({ id: d.id, step: str(d.data.stageLabel), title: str(d.data.title), at: str(d.data.closedAt), outcome: str(d.data.outcome).replace(/^Closed: /, ''), link: str(d.data.link) })) };
        }),
    ],
    'POST /api/org/prj/approvals/get': [
        orgRoute('org.prj.approvals.get', 'WF.mine', async (ctx) => {
            const doc = /^wf_[a-f0-9]{32}$/.test(str(ctx.body.task)) ? await getDoc(`${TASKS(ctx.orgId)}/${str(ctx.body.task)}`) : null, users = await orgUsers(ctx.orgId); if (!doc || !(has(doc, ctx.uid) || (await coversFor(ctx.orgId, ctx.uid, users)).some((c) => has(doc, c.from)))) throw new HttpError(404, 'This approval was not found.');
            const { ADAPTERS } = await import('./workflowAdapters'), t = doc.data as TaskDoc, a = ADAPTERS.find((x) => x.key === t.adapter), rec = a ? await getDoc(`${a.collection(ctx.orgId)}/${t.refId}`) : null, d = rec?.data ?? {}, name = (t.args?.item && /prj\.(milestone|milestone_money|step)/.test(t.adapter) ? /(?:milestone|money:|Approve:|document:) (.+)$/.exec(t.stageLabel)?.[1] ?? '' : ''), whole = a?.collection(ctx.orgId).endsWith('/prj_projects');
            const history = objs(d.history).filter((h) => !whole || (name && str(h.note).includes(name)) || (!name && /phase|gate/.test(str(h.action)))).slice(-12).reverse().map((h) => ({ at: str(h.at), by: str(h.byName) || nameIn(users.find((u) => u.id === str(h.by))), what: str(h.action), note: str(h.note).slice(0, 400) }));
            return { history, files: whole ? [] : objs(d.files).map((f) => ({ id: str(f.id), name: str(f.name) })).filter((f) => f.id).slice(0, 30), owner: ['prj.idea', 'prj.budget', 'prj.plan'].includes(t.adapter) ? t.refId : '' };
        }),
    ],
    'POST /api/org/workflow/decide': [
        orgRoute('org.workflow.decide', 'WF.mine', async (ctx) => { await rateLimit('wf-decide', ctx.uid, 300, 3600); return decide(ctx, str(ctx.body.task), str(ctx.body.action), { note: str(ctx.body.note), confirm: ctx.body.confirm === true, bulk: ctx.body.bulk === true, contingency: ctx.body.contingency === true }); }),
    ],
};
