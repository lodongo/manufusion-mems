import { HttpError, fieldEq, getDoc, isObj, listDocs, nowIso, runQuery, str, writeDoc, type Doc, type Fields } from './core';
import { hasPerm, orgRoute, type OrgContext } from './guards';
import { orgUsers, record } from './org';
import { activeAssignments, computeAutoTeams } from './autoTeamRules';
import { HOURS, KINDS, isDecision, late, localDay, readRules, reportOf, timeZones, workHours, type Away, type Kind, type TatRow, type TatRules } from '../src/shared/tat';
import type { TaskDoc } from './workflowActions';

// Turnaround times: the rules of an organization (time allowed, working week, holidays, target), and the reports.
// Everything is read from the workflow actions themselves, so a report can never differ from what a person was asked.

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (isObj(v) ? v : {});
export const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
export const TASKS = (org: string) => `organizations/${org}/workflow_tasks`;
const RULES_AT = (org: string) => `organizations/${org}/wf_settings/main`;
export const rulesOf = async (org: string): Promise<TatRules> => { const [d, home] = await Promise.all([getDoc(RULES_AT(org)), getDoc(`organizations/${org}`)]); return readRules(d?.data, str(home?.data.timezone)); };
/** Approved leave of each person, as days from and to. */
export async function leaveOf(org: string): Promise<Map<string, Away>> {
    const out = new Map<string, Away>(); for (const d of await runQuery({ from: [{ collectionId: 'hr_leave_requests' }], where: fieldEq('status', 'approved') }, `organizations/${org}`).catch(() => [] as Doc[])) if (str(d.data.kind) === 'application' && str(d.data.start) && str(d.data.end)) out.set(str(d.data.employeeUid), [...(out.get(str(d.data.employeeUid)) ?? []), [str(d.data.start), str(d.data.end)]]); return out;
}
/** Who reports to whom, from the job roles of the organization design. */
export async function lines(org: string, users: Doc[]) {
    const [positions, structure] = await Promise.all([listDocs(`organizations/${org}/positions`), listDocs(`organizations/${org}/structure`)]), today = nowIso().slice(0, 10), roster = users.map((u) => ({ uid: u.id, assignments: activeAssignments(u.data.assignments, today) })), up = new Map(positions.map((p) => [p.id, str(p.data.parentCode)])), node = new Map(structure.map((n) => [n.id, str(n.data.parentId)]));
    return (uid: string) => computeAutoTeams(uid, roster, up, node);
}
export const nameIn = (u: Doc | undefined) => (u ? [str(u.data.firstName), str(u.data.lastName)].filter(Boolean).join(' ') || str(u.data.displayName) || str(u.data.email) : '');
/** One row for each person and step. A closed step counts for the person who did it, never for the others who could have. */
export function rowsOf(tasks: Doc[], rules: TatRules, leave: Map<string, Away>, names: Map<string, string>, now: string): TatRow[] {
    return tasks.flatMap((x) => {
        const t = x.data as TaskDoc, open = str(t.status) === 'open', kind = (t.kind || 'work') as Kind, allowed = Number(t.hours) || rules.hours[kind] || HOURS.work, people = strs(t.recipients).filter((u) => !strs(t.withdrawn).includes(u)); if (!str(t.createdAt)) return [];
        const by = / by ([^.]+(?:\.[^.]+)*)\.$/.exec(str(t.outcome))?.[1] ?? '', same = by ? people.filter((u) => names.get(u) === by) : [], who = open ? people : str(t.closedBy) ? [str(t.closedBy)] : same.length === 1 ? same : !by && people.length === 1 && !/no longer exists|withdrawn/.test(str(t.outcome)) ? people : [], to = open ? now : str(t.closedAt); if (!to) return [];
        return who.map((uid): TatRow => ({ id: x.id, uid, module: str(t.module), label: str(t.label), title: str(t.title), step: str(t.stageLabel), kind, project: str(t.project), from: str(t.createdAt), to, hours: workHours(str(t.createdAt), to, rules.clock, leave.get(uid) ?? []), allowed, open, link: str(t.link) }));
    });
}
export async function recentTasks(org: string, days: number): Promise<Doc[]> { const since = new Date(Date.now() - days * 86_400_000).toISOString(); return (await listDocs(TASKS(org))).filter((d) => str(d.data.status) === 'open' || str(d.data.closedAt) >= since); }
const admin = (ctx: OrgContext) => ctx.role === 'org_super_admin' || hasPerm(ctx.directPermissions, 'ADM.workflows');

export const tatRoutes = {
    'POST /api/org/workflow/tat/report': [
        orgRoute('org.workflow.tat.report', 'WF.mine', async (ctx) => {
            const [rules, users, leave, all, projects] = await Promise.all([rulesOf(ctx.orgId), orgUsers(ctx.orgId), leaveOf(ctx.orgId), recentTasks(ctx.orgId, 95), listDocs(`organizations/${ctx.orgId}/prj_projects`).catch(() => [] as Doc[])]);
            const names = new Map(users.map((u) => [u.id, nameIn(u)])), team = (await lines(ctx.orgId, users))(ctx.uid).reportees.filter((u) => u !== ctx.uid), mine = projects.filter((p) => [str(o(p.data.manager).uid), str(o(p.data.sponsor).uid)].includes(ctx.uid)), modules = Object.entries(rules.managers).filter(([, l]) => l.includes(ctx.uid)).map(([m]) => m), boss = admin(ctx);
            const scopes = [{ key: 'me', label: 'Me' }, ...(team.length ? [{ key: 'team', label: 'My team' }] : []), ...mine.filter((p) => str(p.data.status) === 'active').slice(0, 40).map((p) => ({ key: `project:${p.id}`, label: str(p.data.name) })), ...modules.map((m) => ({ key: `module:${m}`, label: m })), ...(boss ? [{ key: 'all', label: 'Everyone' }] : [])];
            const key = str(ctx.body.scope) || 'me', at = scopes.find((s) => s.key === key); if (!at) throw new HttpError(403, 'You may see your own times, those of your team, and those of the projects and modules you manage.');
            const now = nowIso(), today = localDay(rules.clock, Date.now()), rows = rowsOf(all, rules, leave, names, now), wide = key === 'me' ? rows.filter((r) => r.uid === ctx.uid) : key === 'team' ? rows.filter((r) => team.includes(r.uid)) : key === 'all' ? rows : rows.filter((r) => (key.startsWith('project:') ? r.project === key.slice(8) : r.module === key.slice(7)));
            const only = str(ctx.body.what) === 'approvals', seen = only ? wide.filter((r) => isDecision(r.kind)) : wide, who = key === 'me' ? '' : str(ctx.body.person), shown = who ? seen.filter((r) => r.uid === who) : seen;
            const people = key === 'me' ? [] : [...new Set(seen.map((r) => r.uid))].map((uid) => { const l = seen.filter((r) => r.uid === uid), d = l.filter((r) => !r.open), ok = d.filter((r) => !late(r)).length, w = l.filter((r) => r.open); return { uid, name: names.get(uid) || 'Former member', done: d.length, onTime: ok, pct: d.length ? Math.round((ok / d.length) * 1000) / 10 : null, open: w.length, openLate: w.filter(late).length }; }).sort((a, b) => b.openLate - a.openLate || (a.pct ?? 101) - (b.pct ?? 101));
            // Looking at the figures of other people is recorded.
            if (key !== 'me') await record(ctx, 'org.workflow.tat.viewed', key, `${people.length} people${who ? `, ${names.get(who)}` : ''}`);
            return { scope: key, person: who, scopes, target: rules.target, people, zone: rules.clock.zone, set: boss, report: reportOf(shown, today), names: key === 'me' ? {} : Object.fromEntries(people.map((p) => [p.uid, p.name])) };
        }),
    ],
    'POST /api/org/workflow/tat/settings': [
        orgRoute('org.workflow.tat.settings', 'ADM.workflows', async (ctx) => {
            const { ADAPTERS } = await import('./workflowAdapters'), users = await orgUsers(ctx.orgId);
            return { rules: await rulesOf(ctx.orgId), suggested: HOURS, kinds: KINDS, zones: timeZones(), workflows: ADAPTERS.map((a) => ({ key: a.key, module: a.module, label: a.label })), modules: [...new Set(ADAPTERS.map((a) => a.module))].sort(), people: users.filter((u) => str(u.data.status) !== 'disabled' && str(u.data.role) !== 'applicant').map((u) => ({ uid: u.id, name: nameIn(u) })).sort((a, b) => a.name.localeCompare(b.name)) };
        }),
    ],
    'POST /api/org/workflow/tat/settings-save': [
        orgRoute('org.workflow.tat.settings_save', 'ADM.workflows', async (ctx) => {
            const raw = o(ctx.body.rules), h = o(raw.hours); for (const k of Object.keys(KINDS)) if (!(Number(h[k]) >= 0.5) || Number(h[k]) > 400) throw new HttpError(400, `${KINDS[k as Kind]}: enter 0.5 to 400 working hours.`);
            const known = new Set((await orgUsers(ctx.orgId)).map((u) => u.id)), next = readRules(raw, str(ctx.org.data.timezone)), prior = await getDoc(RULES_AT(ctx.orgId)), before = readRules(prior?.data, str(ctx.org.data.timezone)); next.managers = Object.fromEntries(Object.entries(next.managers).map(([m, l]) => [m, l.filter((u) => known.has(u))]).filter(([, l]) => l.length));
            if (!(await writeDoc(RULES_AT(ctx.orgId), { ...next, updatedAt: nowIso(), updatedBy: ctx.uid } as unknown as Fields, prior ? { updateTime: prior.updateTime } : { exists: false }))) throw new HttpError(409, 'Someone else changed this meanwhile. Open it again.');
            const said = (Object.keys(next) as Array<keyof TatRules>).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(before[k])).map((k) => `${k}: ${JSON.stringify(before[k]).slice(0, 200)} to ${JSON.stringify(next[k]).slice(0, 200)}`); await record(ctx, 'org.workflow.tat.settings_saved', 'Turnaround times', said.join('; ').slice(0, 1200) || 'No change');
            return { ok: true, rules: next };
        }),
    ],
};
