import { fieldEq, isObj, nowIso, runQuery, str, type Doc } from './core';
import { orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { rights } from './prj';
import { ideaRules, nameOfUser } from './prjIdeas';
import { draftDocs, openPlan, projectFactsReach, scopeWaits } from './prjPlan';
import { scopeDocs } from './prjScopes';
import { purchases } from './prjTrail';
import { isTest } from './testRecords';
import { itemMoney } from '../src/shared/projectPlan';
import { scopeCode, scopeShort } from '../src/shared/scopeControl';
import { daysLate, deliveryOf, hoursBetween, peopleStats, scopeDecisions, scopeSince, type Decision, type Waiting } from '../src/shared/projectEngagement';

// What waits for people in one project, how quickly each person answers, and what runs late.
//   My actions   everything that waits for the person who is signed in
//   Engagement   the figures of every person: for the project manager, the sponsor and those who may see performance.
//                Everybody else sees their own figures and the delays of the project.
// Both only read. The answers themselves are recorded where they are given.

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : []);
const SOON = 14;

/** The workflow actions of the records of one project: its own, and those of its purchases. */
async function tasksOf(orgId: string, project: string, refs: string[]): Promise<Doc[]> {
    const from = [{ collectionId: 'workflow_tasks' }], at = `organizations/${orgId}`, range = (op: string, v: string) => ({ fieldFilter: { field: { fieldPath: 'refId' }, op, value: { stringValue: v } } });
    const own = (await runQuery({ from, where: { compositeFilter: { op: 'AND', filters: [range('GREATER_THAN_OR_EQUAL', project), range('LESS_THAN', `${project}~`)] } } }, at)).filter((d) => str(d.data.refId) === project || str(d.data.refId).startsWith(`${project}__`));
    const ids = [...new Set(refs.filter(Boolean))].slice(0, 300), more: Doc[] = [];
    for (let i = 0; i < ids.length; i += 15) more.push(...(await Promise.all(ids.slice(i, i + 15).map((id) => runQuery({ from, where: fieldEq('refId', id) }, at)))).flat());
    return [...new Map([...own, ...more].map((d) => [d.id, d])).values()];
}
async function gather(ctx: OrgContext) {
    const x = await openPlan(ctx, ctx.body.id), { p } = x, id = x.doc.id, [docs, scopes, buys, { rules }, users] = await Promise.all([draftDocs(ctx, x), scopeDocs(ctx.orgId, id), purchases(ctx.orgId, str(p.currency), (k) => k === id, isTest(p)), ideaRules(ctx.orgId), orgUsers(ctx.orgId)]);
    const names = new Map(users.map((u) => [u.id, nameOfUser(u)])), tasks = await tasksOf(ctx.orgId, id, [str(o(p.source).id), ...buys.flatMap((b) => [b.requirementId, b.orderId, b.adapter && b.adapter !== 'prj_packages' ? b.doc?.id ?? '' : ''])]);
    const live = str(p.status) === 'active', now = nowIso(), started = (d: Doc | undefined) => str(d?.data.createdAt) || str(p.createdAt) || now, history = (d: Doc | undefined) => objs(d?.data.history).map((h) => ({ at: str(h.at), by: str(h.by), byName: str(h.byName), action: str(h.action) }));
    // Scopes answer from their own history, which names the person, so their workflow actions are left out.
    const waits = live ? scopeWaits(x, docs, scopes) : [];
    const open: Waiting[] = waits.flatMap(({ item, uids, step }) => { const since = scopeSince(history(scopes.get(item.id)), started(scopes.get(item.id))); return uids.map((uid) => ({ id: `${item.id}.${uid}`, uid, name: names.get(uid) ?? '', what: `${scopeShort(item.id)} ${item.name}`, step, since, hours: hoursBetween(since, now), link: `scope:${item.id}` })); });
    const done: Decision[] = [...scopes.values()].flatMap((d) => scopeDecisions(history(d), `${scopeShort(str(d.data.item))} ${str(d.data.name)}`, str(d.data.createdAt)));
    for (const t of tasks) {
        const d = t.data; if (str(d.adapter) === 'prj.scope') continue;
        const people = strs(d.recipients).filter((u) => !strs(d.withdrawn).includes(u)), what = `${str(d.ref)} ${str(d.title)}`.trim();
        if (str(d.status) === 'open') { for (const uid of people) open.push({ id: `${t.id}.${uid}`, uid, name: names.get(uid) ?? '', what: str(d.title) || what, step: str(d.stageLabel), since: str(d.createdAt), hours: hoursBetween(str(d.createdAt), now), link: str(d.link) }); continue; }
        // The closing note names who did it. A step that several people could take counts for that person only.
        const by = / by ([^.]+(?:\.[^.]+)*)\.$/.exec(str(d.outcome))?.[1] ?? '', who = people.filter((u) => names.get(u) === by), uid = who.length === 1 ? who[0] : !by && people.length === 1 ? people[0] : '';
        if (uid && str(d.closedAt)) done.push({ uid, name: names.get(uid) ?? by, what: `${str(d.title) || what}: ${str(d.stageLabel)}`, from: str(d.createdAt), at: str(d.closedAt), hours: hoursBetween(str(d.createdAt), str(d.closedAt)) });
    }
    const plan = !x.written && docs[0] && isObj(docs[0].data.plan) ? (await import('../src/shared/projectPlan')).readPlan(docs[0].data.plan) : x.plan;
    return { x, p, id, plan, open, done, waits, names, now, targetDays: rules.team.answerDays, delivery: deliveryOf(plan, projectFactsReach(x.plan, buys), now.slice(0, 10), { uid: str(o(p.manager).uid), name: str(o(p.manager).name) }) };
}

export const prjEngagementRoutes = {
    'POST /api/org/prj/my-actions/list': [
        orgRoute('org.prj.my-actions.list', 'PRJ.idea', async (ctx) => {
            const g = await gather(ctx), today = g.now.slice(0, 10), me = ctx.uid, target = g.targetDays * 24, amounts = new Map(g.waits.map((w) => [w.item.id, itemMoney(w.item)]));
            const actions = g.open.filter((w) => w.uid === me).map((w) => ({ id: w.id, kind: w.link.startsWith('scope:') ? 'scope' as const : 'step' as const, title: w.what, step: w.step, since: w.since, hours: w.hours, late: w.hours > target, due: '', days: 0, amount: amounts.get(w.link.slice(6)) ?? null, code: w.link.startsWith('scope:') ? scopeCode(g.id, w.link.slice(6)) : '', link: w.link }));
            // Dated work of the plan that this person carries: late now, or due within two weeks.
            const work = str(g.p.status) !== 'active' ? [] : [
                ...g.plan.controls.filter((k) => k.date && !k.done).map((k) => { const w = g.plan.phases.find((f) => f.id === k.phase)?.owner, i = g.plan.items.find((y) => y.id === k.scope); return { id: k.id, name: i ? `${k.name}, ${i.name}` : k.name, due: k.date, uid: k.sent ? '' : i?.owner?.uid || (w?.status === 'accepted' ? w.uid : str(o(g.p.manager).uid)), what: i ? 'Milestone to report' : 'Check of the phase' }; }),
                ...g.plan.activities.filter((a) => a.owner?.uid && a.parts.some((q) => q.progress < 100)).map((a) => ({ id: a.id, name: a.name, due: a.parts.map((q) => q.end).sort().pop() ?? '', uid: a.owner!.uid, what: 'Activity' })),
            ].filter((w) => w.uid === me && w.due && daysLate(w.due, today) >= -SOON).map((w) => { const days = daysLate(w.due, today); return { id: w.id, kind: 'work' as const, title: w.name, step: w.what, since: '', hours: 0, late: days > 0, due: w.due, days, amount: null, code: '', link: 'plan' }; });
            return { today, targetDays: g.targetDays, currency: str(g.p.currency), actions: [...actions, ...work].sort((a, b) => Number(b.late) - Number(a.late) || b.hours - a.hours || b.days - a.days), others: g.open.filter((w) => w.uid !== me).length };
        }),
    ],
    'POST /api/org/prj/engagement/get': [
        orgRoute('org.prj.engagement.get', 'PRJ.idea', async (ctx) => {
            const g = await gather(ctx), { p } = g, rt = await rights(ctx, p), all = rt.performance || [str(o(p.manager).uid), str(o(p.sponsor).uid)].includes(ctx.uid) || ctx.role === 'org_super_admin', roles = new Map<string, { name: string; roles: string[] }>();
            const add = (uid: string, name: string, role: string) => { if (uid) { const x = roles.get(uid) ?? { name: g.names.get(uid) ?? name, roles: [] }; if (!x.roles.includes(role)) x.roles.push(role); roles.set(uid, x); } };
            add(str(o(p.manager).uid), str(o(p.manager).name), 'Project manager'); add(str(o(p.sponsor).uid), str(o(p.sponsor).name), 'Sponsor'); for (const t of objs(p.team)) add(str(t.uid), str(t.name), str(t.role) || str(t.roleName) || 'Team'); for (const f of g.plan.phases) if (f.owner?.status === 'accepted') add(f.owner.uid, f.owner.name, f.name); for (const i of g.plan.items) if (i.owner && !i.off) add(i.owner.uid, i.owner.name, `Scope ${scopeShort(i.id)}`);
            if (!roles.has(ctx.uid)) add(ctx.uid, nameOfUser(ctx.me), 'You');
            const people = peopleStats(g.done, g.open, g.targetDays * 24, g.delivery.delays, roles).filter((x) => all || x.uid === ctx.uid), seen = (l: { uid: string }) => all || l.uid === ctx.uid;
            // Looking at the figures of other people is recorded.
            if (all) await record(ctx, 'org.prj.engagement.viewed', g.id, `${people.length} people`);
            return { targetDays: g.targetDays, all, people, waiting: g.open.filter(seen).sort((a, b) => b.hours - a.hours).slice(0, 200), delivery: g.delivery, finish: g.plan.phases.map((f) => f.end).filter(Boolean).sort().pop() ?? '' };
        }),
    ],
};
