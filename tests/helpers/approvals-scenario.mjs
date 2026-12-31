import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { recordWiredRoutes } from '../../backend/transactionRuntime.ts';
import { prjPlanRoutes } from '../../backend/prjPlan.ts';
import { approvalRoutes } from '../../backend/approvals.ts';
import { reminderRoutes, remind } from '../../backend/reminder.ts';
import { tatRoutes } from '../../backend/tat.ts';
import { sweepOrganization } from '../../backend/workflowActions.ts';

// Approvals of projects in one place: each milestone its own task, decided by the route of its module, by the right
// person or a delegate, with the time it took, and the reminder that asks, answers and approves after a yes.
const org = 'appr', r = 'organizations/' + org, id = 'PRJ_2026_000001', now = new Date().toISOString(), today = now.slice(0, 10), ago = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
seed(r, { status: 'active', name: 'Company', currencyCode: 'USD', modules: { PRJ: true, PRC: true }, timezone: 'Etc/UTC' });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'USD' } }); seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', status: 'active', attributes: {} });
for (const [k, p] of [['PM', 'BOSS'], ['BOSS', ''], ['TEAM', 'PM']]) seed(`${r}/positions/ROL_${k}`, { title: k, parentCode: p ? 'ROL_' + p : '' });
for (const [k, l] of [['pm_role', ['PRJ.view', 'PRJ.manage']], ['boss_role', ['PRJ.view', 'PRJ.approve']], ['team_role', ['PRJ.view']]]) seed(`${r}/roles/${k}`, { name: k, permissions: l });
const ROLE = { PM: 'pm_role', DEP: 'pm_role', BOSS: 'boss_role', TEAM: 'team_role', ADMIN: 'org_super_admin' }, PERMS = { PM: ['PRJ.view', 'PRJ.manage', 'PRJ.idea', 'WF.mine'], DEP: ['PRJ.view', 'PRJ.manage', 'PRJ.idea', 'WF.mine'], BOSS: ['PRJ.view', 'PRJ.approve', 'PRJ.idea', 'WF.mine'], TEAM: ['PRJ.view', 'PRJ.idea', 'WF.mine'], ADMIN: ['*'] };
for (const u of Object.keys(ROLE)) seed('users/' + u, { orgId: org, firstName: u, email: u.toLowerCase() + '@x.test', role: ROLE[u], status: 'active', assignments: u === 'ADMIN' ? [] : [{ type: 'primary', positionCode: 'ROL_' + (u === 'DEP' ? 'PM' : u), nodeId: 'CC01' }] });
const mark = (n, more = {}) => ({ id: 'K' + n, name: 'Milestone ' + n, phase: 'F1', scope: 'I1', date: today, sent: { by: 'TEAM', byName: 'TEAM', at: ago(200), note: 'Photos in the folder' }, done: null, ...more });
seed(`${r}/prj_projects/${id}`, { name: 'New line', nodeId: 'CC01', nodeCode: 'CC01', nodeName: 'Packing', currency: 'USD', status: 'active', manager: { uid: 'PM', name: 'PM' }, sponsor: { uid: 'BOSS', name: 'BOSS' }, team: [{ uid: 'TEAM', name: 'TEAM' }], history: [], version: 1, plan: { form: 2, rev: 1, phases: [{ id: 'F1', name: 'Build', start: today, end: today, status: 'open' }], items: [{ id: 'I1', name: 'Tanks', kind: 'service', budget: 100 }], costs: [], activities: [], controls: [mark(1), mark(2), mark(3), mark(4)] } });
const tag = (routes) => Object.fromEntries(Object.entries(routes).map(([k, [h]]) => [k, [Object.assign(h, { governanceMetadata: { name: 'org.' + k.slice(14).replaceAll('/', '.'), permission: 'PRJ.idea', kind: 'organization' } })]]));
recordWiredRoutes(tag(prjPlanRoutes));
const ctx = (uid, body = {}) => ({ uid, orgId: org, role: uid === 'ADMIN' ? 'org_super_admin' : 'x', testMode: false, bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [{ source: 'job', nodeId: 'LE01', permissions: PERMS[uid] }], actor: { uid, email: uid + '@x.test', orgId: org }, meta: null, claims: {}, body });
const call = (path, uid, body) => ({ ...approvalRoutes, ...reminderRoutes, ...tatRoutes })['POST /api/org/' + path][0](ctx(uid, body)), list = async (uid) => (await call('prj/approvals/list', uid)).rows, tasks = async () => listDocs(r + '/workflow_tasks'), plan = () => snapshot(`${r}/prj_projects/${id}`).data.plan;

// ----- Every milestone is its own task, with its own time -----
await sweepOrganization(org, Date.now() + 20_000);
let mine = await list('PM'); assert.equal(mine.length, 4, 'one for each milestone'); assert.deepEqual([(await list('BOSS')).length, (await list('TEAM')).length], [0, 0], 'only for the person who decides');
assert.deepEqual(mine[0].actions.map((a) => a.key), ['approve', 'return']); assert.ok(!JSON.stringify(mine[0].actions).includes('prj/plan/act'), 'the page is not told the route'); assert.ok(mine.every((m) => m.kind === 'decision' && m.allowed === 8 && m.due > now));
const at = (n) => mine.find((m) => m.step.endsWith('Milestone ' + n)).id;
await assert.rejects(() => call('workflow/decide', 'TEAM', { task: at(1), action: 'approve', confirm: true }), /someone else/);
await assert.rejects(() => call('workflow/decide', 'PM', { task: at(1), action: 'approve' }), /Confirm/); await assert.rejects(() => call('workflow/decide', 'PM', { task: at(1), action: 'return', note: 'no' }), /10 characters/);
await call('workflow/decide', 'PM', { task: at(1), action: 'approve', confirm: true }); assert.equal(plan().controls[0].done.by, 'PM', 'decided by the route of the module');
let done = (await tasks()).find((t) => t.id === at(1)).data; assert.deepEqual([done.status, done.closedBy], ['closed', 'PM']);
const mail = (await listDocs(`${r}/mailboxes/PM/items`)).find((m) => m.data.workflowTaskId === at(1)); assert.deepEqual([mail.data.workflowStatus, mail.data.read], ['closed', true], 'its email closes too');
const todo = snapshot(`${r}/chat_actions/wfa_${at(1).slice(3)}`).data; assert.equal(todo.workflowStatus, 'closed'); assert.match(todo.deadline, /^\d{4}-\d{2}-\d{2}$/, 'the calendar has its due date');
await assert.rejects(() => call('workflow/decide', 'PM', { task: at(1), action: 'approve', confirm: true }), /decided already/); assert.equal((await list('PM')).length, 3); assert.equal((await call('prj/approvals/list', 'PM')).done.length, 1);

// ----- A delegate: only when it is late or the person is on leave, never on own work, and both names stay -----
const dlg = (to, more = {}) => seed(`${r}/approval_delegations/DLG${to}`, { fromUid: 'PM', toUid: to, startsOn: today, endsOn: today, maxAmount: 1000, status: 'active', ...more });
dlg('DEP'); assert.equal((await list('DEP')).length, 0, 'the person still has time'); await assert.rejects(() => call('workflow/decide', 'DEP', { task: at(2), action: 'approve', confirm: true }), /still has time/);
seed(`${r}/hr_leave_requests/L1`, { employeeUid: 'PM', kind: 'application', status: 'approved', start: today, end: today });
assert.deepEqual([(await list('DEP')).length, (await list('DEP'))[0].for], [3, 'PM']); await call('workflow/decide', 'DEP', { task: at(2), action: 'approve', confirm: true });
assert.match(plan().controls[1].done.byName, /DEP for PM/); done = (await tasks()).find((t) => t.id === at(2)).data; assert.deepEqual([done.status, done.closedBy, done.closedFor], ['closed', 'DEP', 'PM']);
dlg('TEAM'); await assert.rejects(() => call('workflow/decide', 'TEAM', { task: at(3), action: 'approve', confirm: true }), /You prepared this/);
seed(`${r}/hr_leave_requests/L1`, { employeeUid: 'PM', kind: 'application', status: 'rejected', start: today, end: today });

// ----- The reminder -----
const room = (await call('workflow/today/list', 'PM')).roomId, said = async () => (await listDocs(`${r}/chat_rooms/${room}/messages`)).map((m) => m.data).filter((m) => m.workflowStatus === 'note').at(-1), ask = async (text) => { await new Promise((x) => setTimeout(x, 3)); await call('workflow/reminder/ask', 'PM', { text }); return (await said()).text; };
assert.match(await ask('What waits?'), /2 things wait/); assert.match(await ask('approve 1'), /Write YES/); assert.equal(plan().controls.filter((k) => k.done).length, 2, 'nothing happens before the yes');
assert.match(await ask('no'), /nothing was decided/i); assert.match(await ask('yes'), /You can write|did not find/, 'a yes without a question does nothing'); await ask('what waits'); await ask('approve 1'); assert.match(await ask('YES'), /Done/); assert.equal(plan().controls.filter((k) => k.done).length, 3);
assert.match(await ask('snooze 1 for 3 hours'), /Which one/, 'an old number is not taken for another one'); assert.match(await ask('snooze 1 for 3 hours'), /will not remind/); assert.match(await ask('my report'), /On time: 100%/);
// Late work: said once, and the manager is told once. The week of this test never sleeps.
await call('workflow/tat/settings-save', 'ADMIN', { rules: { hours: { decision: 1, money: 1, review: 1, fix: 1, site: 1, work: 1 }, own: {}, clock: { days: [0, 1, 2, 3, 4, 5, 6], from: '00:00', to: '23:59', holidays: [], zone: 'Etc/UTC' }, target: 90, remind: 1, escalate: 8, morning: false, managers: {} } });
const left = (await tasks()).find((t) => t.data.status === 'open'); seed(`${r}/workflow_tasks/${left.id}`, { ...left.data, hours: 1, createdAt: ago(60) }); seed(`${r}/wf_reminders/PM`, {});
const first = await remind(org, Date.now() + 20_000), next = await remind(org, Date.now() + 20_000); assert.ok(first.messages === 1 && first.escalated >= 1, JSON.stringify(first)); assert.deepEqual([next.escalated], [0], 'a manager is told once'); assert.match((await said()).text, /late/i);
const boss = (await listDocs(r + '/chat_rooms')).find((x) => x.data.ownerUid === 'BOSS'); assert.ok(boss, 'the line manager got it');

// ----- Times -----
const me = await call('workflow/tat/report', 'PM', {}); assert.deepEqual([me.report.done, me.report.open, me.report.openLate], [2, 1, 1]); await assert.rejects(() => call('workflow/tat/report', 'TEAM', { scope: 'all' }), /your own times/); await assert.rejects(() => call('workflow/tat/report', 'TEAM', { scope: `project:${id}` }), /your own times/);
const team = await call('workflow/tat/report', 'BOSS', { scope: 'team' }); assert.ok(team.people.some((p) => p.uid === 'PM')); const proj = await call('workflow/tat/report', 'PM', { scope: `project:${id}` }); assert.deepEqual(proj.people.find((p) => p.uid === 'DEP').done, 1);
await assert.rejects(() => call('workflow/push/subscribe', 'PM', { endpoint: 'https://evil.test/x', p256dh: 'a', auth: 'b' }), /cannot receive/);
console.log('APPROVALS_SCENARIO_OK');
