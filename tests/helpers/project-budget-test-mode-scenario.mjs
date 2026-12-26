import assert from 'node:assert/strict';
import { seed, snapshot } from './maintenance-fixture.ts';
import { prjBudgetRoutes } from '../../backend/prjBudget.ts';
import { emptyBudget } from '../../src/shared/projectBudget.ts';

const orgId = 'budget_test_org', root = `organizations/${orgId}`, uid = 'TESTER';
const fy = new Date().getUTCFullYear() + 1;
seed(root, { status: 'active', name: 'Example company', currencyCode: 'KES', modules: { PRJ: true } });
seed(`users/${uid}`, { orgId, firstName: 'Test admin', email: 'tester@example.test', status: 'active', assignments: [] });
seed('reference/currencies', { items: [{ code: 'KES', name: 'Kenyan shilling', unitsPerUsd: 130 }] });
const real = { ...emptyBudget(fy, 'KES', 1), nodes: { org: { amount: 250_000, reserve: 10_000 } }, version: 1 };
seed(`${root}/prj_budgets/FY${fy}`, real);
const realBefore = snapshot(`${root}/prj_budgets/FY${fy}`);
const context = (body = {}, overrides = {}) => ({ uid, orgId, role: 'org_super_admin', testMode: true, bypassed: [],
    org: snapshot(root), me: snapshot(`users/${uid}`), permissions: ['*'], directPermissions: ['*'], grants: [],
    actor: { uid, email: 'tester@example.test', role: 'org_super_admin', orgId }, meta: { ip: 'fixture' }, body, claims: {}, ...overrides });
const call = (path, ctx) => prjBudgetRoutes[`POST /api/org/prj/budget/${path}`][0](ctx);
const request = (extra = {}) => ({ kind: 'total', fy, data: { amount: 1_000_000_000, reserve: 50_000_000, currency: 'KES', rates: {} }, why: 'Set up the next year for testing', confirm: true, ...extra });

assert.equal((await call('home', context({ fy }))).test, true, 'the eligible admin opens the test budget by default');
assert.equal((await call('home', context({ fy, test: false }))).test, false, 'the real budget can still be selected');
assert.equal((await call('home', context({ fy }, { testMode: false }))).test, false);
assert.equal((await call('home', context({ fy }, { role: 'org_admin' }))).test, false, 'another role cannot use the override');
await assert.rejects(() => call('request', context(request({ test: true }), { testMode: false })), /Test mode is no longer active/);
await assert.rejects(() => call('request', context(request({ test: true }), { role: 'org_admin' })), /Test mode is no longer active/);
await assert.rejects(() => call('request', context(request({ test: false }))), /not mapped|reporting line/, 'real budgets still need the authority roles');
await assert.rejects(() => call('request', context(request({ data: { amount: 1, reserve: 2, currency: 'KES', rates: {} } }))), /reserve/i, 'test mode does not relax budget validation');

const start = context(request());
const { id } = await call('request', start);
const get = () => snapshot(`${root}/prj_budget_requests/${id}`).data;
assert.equal(get().testRecord, true);
assert.ok(start.bypassed.includes('prj.budget.authority_route'));
assert.equal(get().history.at(-1).override, true, 'the unresolved authority route is recorded');
const levels = get().steps.filter((s) => s.key === 'level');
assert.ok(levels.length >= 2, 'a high-value request retains its separate approval levels');
assert.ok(levels.every((s) => s.positionCode === 'TEST_MODE'), 'unmapped levels are assigned to the tester');
assert.deepEqual(snapshot(`${root}/prj_budgets/FY${fy}`), realBefore, 'raising a test request leaves the real budget alone');
await assert.rejects(() => call('act', context({ id, action: 'approve', confirm: true }, { testMode: false })), /asked for this|Waits/);
await assert.rejects(() => call('act', context({ id, action: 'approve', confirm: true }, { role: 'org_admin' })), /asked for this|Waits/);
await assert.rejects(() => call('act', context({ id, action: 'approve' })), /Confirm/);

let decisions = 0;
while (get().status === 'open') {
    const before = get().steps.filter((s) => s.status === 'approved').length;
    const current = context({ id, action: 'approve', confirm: true });
    await call('act', current);
    assert.equal(get().steps.filter((s) => s.status === 'approved').length, before + 1, 'each approval is recorded separately');
    assert.ok(current.bypassed.some((rule) => rule.startsWith('prj.budget.')));
    assert.ok(++decisions <= levels.length + 2, 'the approval path terminates');
}
assert.equal(get().status, 'approved');
assert.equal(decisions, levels.length + 1, 'finance and each authority level were completed');
assert.ok(get().history.slice(1).every((h) => h.override === true));
assert.equal(snapshot(`${root}/prj_budgets/TEST_FY${fy}`).data.nodes.org.amount, 1_000_000_000);
assert.deepEqual(snapshot(`${root}/prj_budgets/FY${fy}`), realBefore, 'approving a test request leaves the real budget alone');

// Allocate part of that test budget to an open test project under the same unmapped authority.
const projectId = `PRJ_${fy}_000001`;
seed(`${root}/prj_projects/${projectId}`, { testRecord: true, name: 'Test project', status: 'active', currency: 'KES', nodeId: '', budget: { base: 100_000_000, contingency: 0 } });
const allocation = (amount) => ({ kind: 'allocation', fy, data: { id: projectId, years: [{ fy, quarters: [amount, 0, 0, 0] }] }, why: 'Allocate a budget for the test project', confirm: true });
await assert.rejects(() => call('request', context(allocation(200_000_000))), /at most/, 'the approved project ceiling still applies');
const allocated = await call('request', context(allocation(40_000_000)));
const projectRequest = () => snapshot(`${root}/prj_budget_requests/${allocated.id}`).data;
assert.ok(projectRequest().steps.some((s) => s.positionCode === 'TEST_MODE'));
let allocationDecisions = 0;
while (projectRequest().status === 'open') {
    await call('act', context({ id: allocated.id, action: 'approve', confirm: true }));
    assert.ok(++allocationDecisions <= 7);
}
assert.deepEqual(snapshot(`${root}/prj_budgets/TEST_FY${fy}`).data.allocs[projectId].quarters, [40_000_000, 0, 0, 0]);
assert.deepEqual(snapshot(`${root}/prj_budgets/FY${fy}`), realBefore, 'test allocation cannot change the real budget');
console.log('project budget test-mode scenario passed');
