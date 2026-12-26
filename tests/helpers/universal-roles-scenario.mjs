import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { masterRoles, mergeRoles, roleAdmin, roleCatalogRoutes } from '../../backend/hrRoleCatalog.ts';
import { positionRoutes } from '../../backend/positions.ts';

// Universal roles: GitHub to database, adoption, placing job roles, one company's list, MEMS Admin.
const org = 'roleorg', r = 'organizations/' + org, note = 'A reason with enough words';
seed(r, { status: 'active', name: 'Group', modules: { HRM: true, PRJ: true } });
for (const l of ['LE01', 'LE02']) { seed(`${r}/structure/${l}`, { level: 'legal_entity', code: l, name: 'Company ' + l, parentId: '', status: 'active', attributes: {} }); seed(`${r}/structure/CC-${l}`, { level: 'cost_center', code: 'CC-' + l, name: 'Line ' + l, parentId: l, status: 'active', attributes: {} }); }
const PERMS = { ADM: ['ADM.structure', 'ADM.users'], ADM2: ['ADM.structure'], HR1: ['HRM.shell.view', 'HRM.roles.narrow'], OP: [], OP2: [] };
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [{ type: 'primary', nodeId: u === 'OP2' ? 'CC-LE02' : 'CC-LE01', positionCode: u.startsWith('OP') ? 'ROL_000001' : 'ROL_000002' }] });
seed(r + '/positions/ROL_000001', { title: 'Machine Operator', parentCode: '', operatingLevel: 'cost_center', securityRoles: ['org_user'] }); seed(r + '/positions/ROL_000002', { title: 'HR Manager', parentCode: '', operatingLevel: '', securityRoles: ['org_user'] }); seed(r + '/positions/ROL_000003', { title: 'Welder', parentCode: '', operatingLevel: '', securityRoles: ['org_user'] });
seed(r + '/roles/org_user', { name: 'User', permissions: [] });
const routes = { ...roleCatalogRoutes, ...positionRoutes }, ctx = (uid, body = {}) => ({ uid, orgId: org, role: 'x', testMode: false, bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], actor: { uid, email: uid }, meta: {}, body }), call = (p, uid, body) => routes['POST /api/org/' + p][0](ctx(uid, body)), sr = (p, uid, body) => call((uid === 'HR1' && ['home', 'list', 'table', 'history'].includes(p) ? 'hr/' : '') + 'standard-roles/' + p, uid, body), home = () => sr('home', 'ADM');

// The first reader brings the GitHub release into the database, once.
const m = await masterRoles(); assert.ok(m.roles.length > 3600); assert.equal(m.version, 1); assert.equal((await listDocs('hr_role_catalog/index/changes')).length, 1); await masterRoles(true); assert.equal((await listDocs('hr_role_catalog/index/changes')).length, 1);
let h = await home(); assert.deepEqual([h.groups.filter((g) => g.code.length === 2).length, h.groups.filter((g) => g.code.length === 4).length, h.adopted, h.waiting], [43, 436, 0, 3]); assert.ok(h.groups.filter((g) => g.code.length === 4).every((g) => g.total > 0), 'every subcategory has roles');
await assert.rejects(() => sr('home', 'OP'), /ermission/); await assert.rejects(() => call('hr/standard-roles/home', 'OP'), /ermission/); assert.equal((await sr('home', 'HR1')).can.adopt, false); await assert.rejects(() => sr('adopt', 'HR1', { add: ['72'], version: 0 }), /ermission/);

// Suggestions, then placing adopts what is missing.
const s = await sr('suggest', 'ADM'), best = (t) => s.rows.find((x) => x.title === t).best[0]; assert.deepEqual(['Machine Operator', 'HR Manager', 'Welder'].map((t) => best(t).name), ['Machine operator', 'Human resources manager', 'Welder']);
const items = s.rows.map((x) => ({ code: x.code, roles: [x.best[0].code] })); items[0].roles.push('7233-018');
await assert.rejects(() => sr('place', 'ADM', { items, version: 0 }), /checked them/); await assert.rejects(() => sr('place', 'ADM', { items: [{ code: 'ROL_000001', roles: ['0000-999'] }], version: 0, sure: true }), /in use/);
await sr('place', 'ADM', { items, version: 0, sure: true }); h = await home(); assert.deepEqual([h.waiting, h.version, h.jobRoles.find((x) => x.code === items[0].code).places.length], [0, 1, 2]); await assert.rejects(() => sr('place', 'ADM', { items, version: 0, sure: true }), /Someone else/);

// Adopt a category, switch one role off, and never lose a role that is used.
await sr('adopt', 'ADM', { add: ['72'], version: 1 }); assert.equal((await home()).groups.filter((g) => g.code.startsWith('72') && g.code.length === 4 && g.on).length, 13, 'the whole category');
await assert.rejects(() => sr('adopt', 'ADM', { drop: ['72'], note, version: 2 }), /Still used by your job roles/); await assert.rejects(() => sr('adopt', 'ADM', { off: ['7234-001'], version: 2 }), /reason/);
await sr('adopt', 'ADM', { off: ['7234-001'], note, version: 2 }); assert.equal((await sr('list', 'HR1', { group: '7234', adopted: true })).rows.some((x) => x.code === '7234-001'), false);
assert.ok((await sr('list', 'HR1', { q: 'boda' })).rows[0].name.startsWith('Motorcycle taxi')); assert.ok((await sr('list', 'HR1', { area: 'MAINT', group: '72' })).rows.every((x) => x.area === 'MAINT'));

// An own role takes its own code and cannot repeat the list.
const role = { name: 'Bottle crate sorter', description: 'Sorts crates by colour and size', area: 'PROD', edu: '1', alt: 'Crate man, crate man' }; await assert.rejects(() => sr('own', 'ADM', { sub: '9329', role: { ...role, name: 'Welder' }, version: 3 }), /already in the list/); await assert.rejects(() => sr('own', 'ADM', { sub: '9329', role: { ...role, area: 'constructor' }, version: 3 }), /work area/);
assert.equal((await sr('own', 'ADM', { sub: '9329', role, version: 3 })).code, '9329-X01'); assert.deepEqual((await sr('list', 'ADM', { q: 'crate man' })).rows.map((x) => [x.code, x.alt.length]), [['9329-X01', 1]]);

// A job role is saved only under an adopted universal role.
const pos = { title: 'Crate Sorter', description: '', parentCode: '', operatingLevel: '', securityRoles: [] };
await assert.rejects(() => call('positions/save', 'ADM', pos), /Choose the standard role/); await assert.rejects(() => call('positions/save', 'ADM', { ...pos, standardRoles: ['2212-005'] }), /not adopted/); await assert.rejects(() => call('positions/save', 'ADM', { ...pos, standardRoles: ['9329-X01', '9329-X01'] }), /different/);

// One company: HR proposes, an administrator who did not propose confirms; what people hold stays.
await assert.rejects(() => sr('narrow', 'HR1', { entity: 'LE02', off: ['7212'], note, version: 0 }), /own company/); await assert.rejects(() => sr('narrow', 'HR1', { entity: 'LE01', off: ['8189'], note, version: 0 }), /Machine Operator/); await assert.rejects(() => sr('narrow', 'HR1', { entity: 'LE01', off: ['7212'], version: 0 }), /reason/);
await sr('narrow', 'HR1', { entity: 'LE01', off: ['7212'], note, version: 0 }); assert.deepEqual(snapshot(`${r}/hr_settings/roles_LE01`).data.off, [], 'nothing changes before it is confirmed'); await assert.rejects(() => sr('decide', 'HR1', { entity: 'LE01', approve: true, version: 1 }), /ermission/);
await sr('decide', 'ADM', { entity: 'LE01', approve: true, version: 1 }); assert.deepEqual(snapshot(`${r}/hr_settings/roles_LE01`).data.off, ['7212']);
const { needCompanyRole } = await import('../../backend/hrRoleCatalog.ts'), welder = snapshot(r + '/positions/ROL_000003').data.standardRoles; await assert.rejects(() => needCompanyRole(org, 'Welder', welder, 'CC-LE01'), /not used in this company/); await needCompanyRole(org, 'Welder', welder, 'CC-LE02');
PERMS.ADM2.push('HRM.roles.narrow'); await sr('narrow', 'ADM2', { entity: 'LE02', off: ['7212'], note, version: 0 }); await assert.rejects(() => sr('decide', 'ADM2', { entity: 'LE02', approve: true, version: 1 }), /another administrator/); await sr('decide', 'ADM', { entity: 'LE02', approve: false, note, version: 1 }); assert.equal((await home()).companies.find((c) => c.id === 'LE02').returned, note);
assert.ok((await sr('history', 'ADM')).rows.length >= 8); assert.ok((await sr('history', 'HR1')).rows.every((x) => x.entity !== 'LE02'), 'HR reads the history of its own company'); assert.ok((await sr('table', 'HR1', { adopted: true })).rows.every((x) => x.on));

// MEMS Admin changes a role; the next GitHub release does not overwrite it.
const staff = (body) => ({ uid: 'S', body, actor: { uid: 'S', email: 'staff@x.test' }, meta: {} }), row = (await roleAdmin.get(staff({ group: '7212', fresh: true }))).rows.find((x) => x.name === 'Welder'), v = (await masterRoles()).version;
await roleAdmin.save(staff({ action: 'save', version: v, role: { ...row, description: 'Joins metal parts by heat' } })); await assert.rejects(() => roleAdmin.save(staff({ action: 'save', version: v, role: row })), /Someone else/);
const kept = (await masterRoles()).stored['72'].find((x) => x.code === row.code); assert.deepEqual([kept.edited, kept.description], [true, 'Joins metal parts by heat']); const next = mergeRoles([kept], [{ ...row, description: 'New in GitHub' }]); assert.deepEqual([next.offered, next.items[0].description, next.items[0].offer.description], [1, 'Joins metal parts by heat', 'New in GitHub']);
const made = await roleAdmin.save(staff({ action: 'save', version: v + 1, sub: '7212', role: { name: 'Underwater test welder', description: 'Welds test pieces in a tank', area: 'MAINT', edu: '2' } })); assert.match(made.code, /^7212-\d{3}$/); assert.equal((await sr('list', 'ADM', { q: 'underwater test welder' })).rows[0].code, made.code);
console.log('universal roles scenario passed');
