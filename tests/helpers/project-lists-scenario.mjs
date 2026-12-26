import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { fromGithub, listAdmin, listsFor, master, merge, projectListRoutes } from '../../backend/projectLists.ts';

// The master lists: from GitHub to the database, changed in MEMS Admin, switched off or extended by an organization.
const org = 'plist', r = 'organizations/' + org, text = 'Written with enough words';
seed('modules/PRJ', { name: 'Projects', enabled: true }); seed(r, { status: 'active', name: 'Company', currencyCode: 'KES', modules: { PRJ: true } }); seed('reference/currencies', { items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 130 }] });
for (const u of ['SET', 'CLERK']) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [] }); seed('users/STAFF', { role: 'mems_admin', status: 'active' });
const P = { SET: ['PRJ.idea', 'PRJ.setup'], CLERK: ['PRJ.idea'] }, ctx = (uid, body) => ({ uid, orgId: org, role: 'x', testMode: false, bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: P[uid] ?? [], directPermissions: P[uid] ?? [], grants: [], claims: { email: uid + '@manufusion.com', email_verified: true }, actor: { uid, email: uid + '@manufusion.com', role: 'x', orgId: org }, meta: { ip: '' }, body });
const call = (path, uid, body = {}) => path.startsWith('admin') ? listAdmin[path.split('/').pop()](ctx(uid, body)) : projectListRoutes['POST /api/' + path][0](ctx(uid, body)), get = (n) => snapshot('project_lists/' + n).data;

// ----- The first use brings GitHub into the database, once -----
const { items } = await master('needs', true); assert.equal(items.length, fromGithub().lists.needs.length); assert.equal(get('needs').version, 1); await master('needs', true); assert.equal(get('needs').version, 1);
// ----- A change of MEMS Admin stays when GitHub brings a newer version, which waits beside it -----
const code = 'N01-01', gh = fromGithub().lists.needs, mine = items.map((x) => (x.code === code ? { ...x, name: 'Changed here', edited: true } : x));
const m = merge(mine, [...gh.map((x) => (x.code === code ? { ...x, name: 'Newer in GitHub' } : x.code === 'N01-02' ? { ...x, name: 'Followed' } : x)), { ...gh[1], code: 'N01-99', name: 'Brand new' }]), of = (c) => m.items.find((x) => x.code === c);
assert.deepEqual([of(code).name, of(code).offer.name, of('N01-02').name, of('N01-99').name, m.added, m.updated, m.offered], ['Changed here', 'Newer in GitHub', 'Followed', 'Brand new', 1, 1, 1]);
assert.equal(merge(m.items, []).items.length, m.items.length, 'nothing is ever removed');
// ----- Admin routes: rights, versions, history, put back -----
const save = (uid, body) => call('admin/projects/lists/save', uid, { list: 'needs', version: get('needs').version, ...body }), one = async (c) => (await call('admin/projects/lists/get', 'STAFF', { list: 'needs' })).items.find((x) => x.code === c), was = await one(code);
for (const [k, need] of [['get', 'read'], ['history', 'read'], ['save', 'write']]) assert.deepEqual([projectListRoutes['POST /api/admin/projects/lists/' + k][0].governanceMetadata.kind, projectListRoutes['POST /api/admin/projects/lists/' + k][0].governanceMetadata.permission], ['staff', need]);
await save('STAFF', { action: 'save', entry: { ...was, name: 'Orders above capacity' }, note: 'Clearer' }); assert.deepEqual([(await one(code)).name, (await one(code)).edited], ['Orders above capacity', true]);
await assert.rejects(() => save('STAFF', { action: 'save', version: 1, entry: was }), /Someone else/); await assert.rejects(() => save('STAFF', { action: 'save', entry: { ...was, attrs: { effect: 'magic' } } }), /choose from the list/);
await save('STAFF', { action: 'restore', change: get('needs').version, entry: { code } }); assert.equal((await one(code)).name, was.name); assert.equal((await call('admin/projects/lists/history', 'STAFF', { list: 'needs', code })).changes.length, 2);
const added = (await save('STAFF', { action: 'save', entry: { category: 'N01', name: 'Queue at the gate', description: 'Trucks wait to load', attrs: {} } })).code; assert.match(added, /^N01-\d\d$/); assert.ok(!gh.some((x) => x.code === added)); await assert.rejects(() => save('STAFF', { action: 'save', entry: { category: 'N01', name: 'queue at the gate', description: 'Again', attrs: {} } }), /already in/);
assert.ok((await listDocs('audit_events')).some((x) => /project_lists/.test(x.data.action)));
// ----- The organization switches off and adds its own, seen only by itself -----
const osave = async (uid, body) => call('org/prj/lists/save', uid, { version: (await listsFor(org)).version, list: 'scope', ...body });
await assert.rejects(() => osave('CLERK', { action: 'switch', code: 'S01-01', on: false }), /Projects setup/);
await osave('SET', { action: 'switch', code: 'S01-01', on: false }); await osave('SET', { action: 'own', entry: { category: 'S01', name: 'Local levy', description: 'Paid to the county', attrs: { repeat: '1' } } });
const x = await listsFor(org), y = await listsFor('another'); assert.deepEqual([x.lists.scope.find((e) => e.code === 'S01-01').active, x.lists.scope.find((e) => e.code === 'S01-X01').local, y.lists.scope.find((e) => e.code === 'S01-01').active, y.lists.scope.some((e) => e.local)], [false, true, true, false]);
await osave('SET', { action: 'rule', rule: { nodeId: 'org', above: 5000, lines: ['S04-01', 'S99-99'] }, note: text }); assert.deepEqual((await listsFor(org)).rules, [{ nodeId: 'org', above: 5000, lines: ['S04-01'] }]);
console.log('project lists scenario passed');
