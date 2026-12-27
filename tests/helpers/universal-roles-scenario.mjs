import assert from 'node:assert/strict';
import { mergeLibrary } from '../../backend/hrRoleLibrary.ts';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { masterRoles, mergeRoles, roleAdmin, roleCatalogRoutes } from '../../backend/hrRoleCatalog.ts';
import { bare, mergeProfiles, unpackProfiles } from '../../backend/hrRoleProfiles.ts';
import { CLASSES, LEVELS } from '../../src/shared/roleProfile.ts';
import { positionRoutes } from '../../backend/positions.ts';

// Universal roles: GitHub to database, adoption, placing job roles, one company's list, MEMS Admin.
const org = 'roleorg', r = 'organizations/' + org, note = 'A reason with enough words';
seed(r, { status: 'active', name: 'Group', modules: { HRM: true, PRJ: true } });
for (const l of ['LE01', 'LE02']) { seed(`${r}/structure/${l}`, { level: 'legal_entity', code: l, name: 'Company ' + l, parentId: '', status: 'active', attributes: {} }); seed(`${r}/structure/CC-${l}`, { level: 'cost_center', code: 'CC-' + l, name: 'Line ' + l, parentId: l, status: 'active', attributes: {} }); }
const PERMS = { ADM: ['ADM.structure', 'ADM.users'], ADM2: ['ADM.structure'], HR1: ['HRM.shell.view', 'HRM.roles.narrow'], OP: [], OP2: [] };
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [{ type: 'primary', nodeId: u === 'OP2' ? 'CC-LE02' : 'CC-LE01', positionCode: u.startsWith('OP') ? 'ROL_000001' : 'ROL_000002' }] });
seed(r + '/positions/ROL_000001', { title: 'Machine Operator', parentCode: '', operatingLevel: 'cost_center', securityRoles: ['org_user'] }); seed(r + '/positions/ROL_000002', { title: 'HR Manager', parentCode: '', operatingLevel: '', securityRoles: ['org_user'] }); seed(r + '/positions/ROL_000003', { title: 'Welder', parentCode: '', operatingLevel: '', securityRoles: ['org_user'] });
seed(r + '/roles/org_user', { name: 'User', permissions: [] });
const routes = { ...roleCatalogRoutes, ...positionRoutes }, ctx = (uid, body = {}) => ({ uid, orgId: org, role: 'x', testMode: false, bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], actor: { uid, email: uid }, meta: {}, body }), call = (p, uid, body) => routes['POST /api/org/' + p][0](ctx(uid, body)), sr = (p, uid, body) => call((uid === 'HR1' && ['home', 'list', 'table', 'history', 'profile', 'profiles', 'guide', 'assessment', 'directory', 'versions', 'hierarchy', 'cascade'].includes(p) ? 'hr/' : '') + 'standard-roles/' + p, uid, body), home = () => sr('home', 'ADM');

// The first reader brings the GitHub release into the database, once.
const m = await masterRoles(); assert.ok(m.roles.length > 3600); assert.equal(m.version, 1); assert.equal((await listDocs('hr_role_catalog/index/changes')).length, 1); await masterRoles(true); assert.equal((await listDocs('hr_role_catalog/index/changes')).length, 1);
let h = await home(); assert.deepEqual([h.groups.filter((g) => g.code.length === 2).length, h.groups.filter((g) => g.code.length === 4).length, h.adopted, h.waiting], [43, 436, 0, 3]); assert.ok(h.groups.filter((g) => g.code.length === 4).every((g) => g.total > 0), 'every subcategory has roles');
await assert.rejects(() => sr('home', 'OP'), /ermission/); await assert.rejects(() => call('hr/standard-roles/home', 'OP'), /ermission/); assert.equal((await sr('home', 'HR1')).can.adopt, false); await assert.rejects(() => sr('adopt', 'HR1', { add: ['72'], version: 0 }), /ermission/);

// The profiles came with the release: one document for each subcategory, and the level of each role for lists and filters.
const pdocs = await listDocs('hr_role_profiles'); assert.equal(pdocs.length, 436); assert.ok(m.roles.every((x) => LEVELS[x.level] && CLASSES[x.cls])); assert.ok(pdocs.every((d) => d.data.profiles.length < 900000), 'a document stays below the limit of the database');
const fitter = await sr('profile', 'HR1', { code: '7233-018' }); assert.deepEqual([fitter.profile.level, fitter.profile.cls, fitter.profile.up[0].name], ['EXE', 'MAIN', 'Maintenance supervisor']); assert.ok(Object.keys(fitter.profile.parts).length >= 14); assert.deepEqual([fitter.profile.parts.S[0].code, fitter.profile.parts.S.every((x) => x.title && x.detail)], ['7233-018.03.01', true]);
const g1 = await sr('guide', 'HR1', { code: '7233-018', item: 'S01' }); assert.ok(g1.lines.filter((x) => x.kind === 'a').length >= 5 && ['l', 'q', 'e'].every((k) => g1.lines.some((x) => x.kind === k))); assert.equal(g1.lines[0].code, '7233-018.03.01.A1'); for (const item of ['S99', 'K01', '../x', '']) await assert.rejects(() => sr('guide', 'ADM', { code: '7233-018', item }), /not found/); for (const p of ['guide', 'assessment']) { await assert.rejects(() => sr(p, 'OP', { code: '7233-018', item: 'S01' }), /ermission/); await assert.rejects(() => call(`hr/standard-roles/${p}`, 'OP', { code: '7233-018', item: 'S01' }), /ermission/); }
const whole = (await sr('assessment', 'HR1', { code: '7233-018' })).rows; assert.ok(whole.length > 1000 && new Set(whole.map((x) => x.code)).size === whole.length);
assert.equal((await listDocs('hr_role_library')).length, 11); await assert.rejects(() => sr('profile', 'OP', { code: '7233-018' }), /ermission/); await assert.rejects(() => sr('profile', 'ADM', { code: '7233-999' }), /not found/);
assert.ok((await sr('list', 'ADM', { level: 'SUV', cls: 'MAIN' })).rows.every((x) => x.level === 'SUV' && x.cls === 'MAIN')); const sheet = await sr('profiles', 'HR1', { group: '72' }); assert.ok(sheet.rows.length > 90 && sheet.rows.every((x) => x.objective && x.up && x.parts.S)); await assert.rejects(() => sr('profiles', 'ADM', { group: '7' }), /category/);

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
const profile = { level: 'SUP', cls: 'OPER', objective: 'To sort crates so that the filling line never waits', parts: { D: ['Sort crates by colour and size'], S: ['Lift with straight back'], Q: ['Set damaged crates aside'], V: ['Keep the line supplied'], C: ['Return usable crates'], P: ['Help the next shift'] }, up: [{ code: '3122-012', name: '' }], peer: [], down: [{ code: '', name: 'No direct reports' }] };
const role = { name: 'Bottle crate sorter', description: 'Sorts crates by colour and size', area: 'PROD', edu: '1', alt: 'Crate man, crate man' }; await assert.rejects(() => sr('own', 'ADM', { sub: '9329', profile, role: { ...role, name: 'Welder' }, version: 3 }), /already in the list/); await assert.rejects(() => sr('own', 'ADM', { sub: '9329', role: { ...role, area: 'constructor' }, version: 3 }), /work area/);
await assert.rejects(() => sr('own', 'ADM', { sub: '9329', role, version: 3 }), /level/); await assert.rejects(() => sr('own', 'ADM', { sub: '9329', role, version: 3, profile: { ...profile, parts: { D: ['Sort crates'], S: ['Lift safely'] } } }), /at least 5 sections/); await assert.rejects(() => sr('own', 'ADM', { sub: '9329', role, version: 3, profile: { ...profile, up: [{ code: '9629-010' }] } }), /cannot report/);
assert.equal((await sr('own', 'ADM', { sub: '9329', role, profile, version: 3 })).code, '9329-X01'); const mineP = await sr('profile', 'HR1', { code: '9329-X01' }); assert.deepEqual([mineP.profile.level, mineP.profile.up[0].name, mineP.profile.down[0]], ['SUP', 'Production supervisor', { code: '', name: 'No direct reports' }]); assert.deepEqual([mineP.profile.parts.D[0].code, mineP.profile.parts.D[0].title], ['9329-X01.01.01', 'Sort crates by colour and size']); assert.ok(mineP.profile.parts.D[0].detail.length > 30); assert.ok((await sr('guide', 'HR1', { code: '9329-X01', item: 'D01' })).lines.length >= 15, 'our own role has guides too'); assert.deepEqual((await sr('list', 'ADM', { q: 'crate man' })).rows.map((x) => [x.code, x.alt.length]), [['9329-X01', 1]]);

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

// A senior role in one industry: found, read, placed, changed for the organization and shown in the directory.
seed(r, { ...snapshot(r).data, industry: 'IND-H-021' }); const ceoList = await sr('versions', 'HR1', { code: '1120-002' }); assert.ok(ceoList.rows.length > 400); assert.equal(ceoList.rows[0].mine > 0 && ceoList.rows[0].code.startsWith('1120-002-H'), true); await assert.rejects(() => sr('versions', 'OP', { code: '1120-002' }), /ermission/); await assert.rejects(() => call('hr/standard-roles/versions', 'OP', { code: '1120-002' }), /ermission/); assert.equal((await sr('versions', 'ADM', { code: '7233-018' })).rows.length, 0);
const air = '1120-002-H21', airP = await sr('profile', 'HR1', { code: air }), general = await sr('profile', 'HR1', { code: '1120-002' }); assert.deepEqual([airP.role.name, airP.role.general.code, airP.role.industry.title, general.role.versions], ['Chief executive officer, Airport operations', '1120-002', 'Airport operations', true]); assert.ok(airP.profile.parts.D[0].code === `${air}.01.71` && airP.profile.skills.length > general.profile.skills.length && !/airport/i.test(JSON.stringify(general.profile)));
for (const code of ['1120-002-Z99', '1120-002-A99', '7233-018-H21', '1321-024-R01x']) await assert.rejects(() => sr('profile', 'ADM', { code }), /not found/);
assert.equal((await sr('list', 'HR1', { q: 'ceo airport' })).rows.some((x) => x.code === air), true); assert.equal((await sr('list', 'ADM', { q: air })).rows[0].code, air); assert.equal((await sr('list', 'ADM', { q: 'fitter' })).rows[0].name, 'Fitter'); assert.ok((await sr('suggest', 'ADM', { title: 'CEO Airport operations' })).rows[0].best.some((x) => x.code === air && x.sure < 85));
assert.ok((await sr('guide', 'HR1', { code: air, item: 'S61' })).lines.length > 10); const assess = (await sr('assessment', 'HR1', { code: air })).rows; assert.ok(assess.some((x) => x.kind === 'Core skill' && x.title.includes(',')) && new Set(assess.map((x) => x.code)).size === assess.length);
seed(r + '/positions/ROL_000004', { title: 'Airport chief', parentCode: '', operatingLevel: '', securityRoles: ['org_user'] }); let hv = (await home()).version; await sr('place', 'ADM', { items: [{ code: 'ROL_000004', roles: [air] }], version: hv, sure: true }); assert.equal((await home()).jobRoles.find((x) => x.code === 'ROL_000004').places[0].name, 'Chief executive officer, Airport operations'); await assert.rejects(() => sr('adopt', 'ADM', { off: ['1120-002'], note, version: hv + 1 }), /Still used/);
const dirAir = (await sr('directory', 'HR1', { scope: 'selected', q: 'airport operations' })).rows[0]; assert.deepEqual([dirAir.code, dirAir.jobRoles[0]], [air, 'Airport chief']); assert.match(dirAir.skillNames, /Aviation operations: .*Airport operations/);
const sendBack = (p) => ({ ...p, skills: p.skills.map((x) => x.code), parts: Object.fromEntries(Object.entries(p.parts).map(([k, l]) => [k, l.map((x) => ({ n: x.n, raw: x.raw }))])) }), airRole = { ...airP.role, description: 'Leads our airport for its owners' };
await assert.rejects(() => sr('local', 'ADM', { action: 'save', code: air, version: hv + 1, role: airRole, profile: { ...sendBack(airP.profile), skills: ['HR_NSK_999_001'] } }), /HR skills catalog/); await sr('local', 'ADM', { action: 'save', code: air, version: hv + 1, role: airRole, profile: { ...sendBack(airP.profile), skills: ['HR_NSK_026_001'], objective: 'To lead our airport so that every flight leaves safely and on time' } });
const ourAir = await sr('profile', 'HR1', { code: air }); assert.deepEqual([ourAir.role.local, ourAir.profile.skills.map((x) => x.code), ourAir.profile.parts.D[0].code], [true, ['HR_NSK_026_001'], `${air}.01.71`]); assert.ok(ourAir.profile.skills[0].category); assert.equal((await sr('profile', 'HR1', { code: '1120-002-H22' })).role.local, false); await sr('local', 'ADM', { action: 'reset', code: air, version: hv + 2 }); assert.equal((await sr('profile', 'HR1', { code: air })).profile.objective, airP.profile.objective);
seed(r + '/positions/ROL_000004', { title: 'Airport chief', status: 'removed', standardRoles: [] });

// MEMS Admin changes a role; the next GitHub release does not overwrite it.
const staff = (body) => ({ uid: 'S', body, actor: { uid: 'S', email: 'staff@x.test' }, meta: {} }), row = (await roleAdmin.get(staff({ group: '7212', fresh: true }))).rows.find((x) => x.name === 'Welder'), v = (await masterRoles()).version;
await roleAdmin.save(staff({ action: 'save', version: v, role: { ...row, description: 'Joins metal parts by heat' } })); await assert.rejects(() => roleAdmin.save(staff({ action: 'save', version: v, role: row })), /Someone else/);
const kept = (await masterRoles()).stored['72'].find((x) => x.code === row.code); assert.deepEqual([kept.edited, kept.description], [true, 'Joins metal parts by heat']); const next = mergeRoles([kept], [{ ...row, description: 'New in GitHub' }]); assert.deepEqual([next.offered, next.items[0].description, next.items[0].offer.description], [1, 'Joins metal parts by heat', 'New in GitHub']);
const made = await roleAdmin.save(staff({ action: 'save', version: v + 1, sub: '7212', role: { name: 'Underwater test welder', description: 'Welds test pieces in a tank', area: 'MAINT', edu: '2' } })); assert.match(made.code, /^7212-\d{3}$/); assert.equal((await sr('list', 'ADM', { q: 'underwater test welder' })).rows[0].code, made.code);
// MEMS Admin changes a profile; the next release waits beside it. A role that was added here gets its profile here.
const back = (p) => ({ ...p, parts: Object.fromEntries(Object.entries(p.parts).map(([k, l]) => [k, l.map((x) => ({ n: x.n, raw: x.raw }))])) }), pv = (await masterRoles()).version, before = await roleAdmin.profile(staff({ code: row.code })); assert.equal((await roleAdmin.get(staff({ group: '7212', fresh: true }))).noProfile, 1); await assert.rejects(() => roleAdmin.saveProfile(staff({ action: 'save', code: row.code, version: pv, profile: back(before.profile) })), /Nothing has changed/);
await roleAdmin.saveProfile(staff({ action: 'save', code: row.code, version: pv, profile: { ...back(before.profile), level: 'TEC', objective: 'To join metal parts by heat so that they last in service' } })); assert.equal((await masterRoles()).by.get(row.code).level, 'TEC'); await assert.rejects(() => roleAdmin.saveProfile(staff({ action: 'save', code: row.code, version: pv, profile })), /Someone else/);
const item = unpackProfiles(snapshot('hr_role_profiles/7212'))[row.code], again = mergeProfiles({ [row.code]: item }, { [row.code]: { ...bare(item), objective: 'New objective in GitHub for this role' } }); assert.deepEqual([item.edited, again.offered, again.items[row.code].level], [true, 1, 'TEC']); assert.equal(mergeProfiles({ [row.code]: { ...item, edited: false } }, { [row.code]: { ...bare(item), objective: 'New objective in GitHub for this role' } }).changed, 1);
{ const x = await roleAdmin.skills(); assert.ok(x.skills.length === 3200 && x.skills[0].category); }
await assert.rejects(() => roleAdmin.saveProfile(staff({ action: 'save', code: made.code, version: pv + 1, profile: { ...profile, skills: ['HR_SK_001_001'] } })), /HR skills catalog/); await roleAdmin.saveProfile(staff({ action: 'save', code: made.code, version: pv + 1, profile: { ...profile, skills: ['HR_NSK_026_001', 'HR_MSK_116_001'] } })); assert.equal((await roleAdmin.profile(staff({ code: made.code }))).profile.skills.length, 2); assert.equal((await roleAdmin.profile(staff({ code: made.code }))).profile.cls, 'OPER'); assert.ok((await roleAdmin.history(staff({ code: row.code }))).changes.some((c) => c.action === 'profile_save' && /level, objective/.test(c.note)));
// MEMS Admin changes the library: every role shows it, the history keeps both texts and the next release waits beside it.
const lb = await roleAdmin.library(staff({ kind: 'themes' })), s1 = lb.rows.find((x) => x.key === 'S1'), save = (b) => roleAdmin.saveLibrary(staff({ action: 'save', kind: 'themes', key: 'S1', version: lb.version, ...b })); await assert.rejects(() => save({ entry: { title: s1.title, f: s1.f } }), /Nothing has changed/); await assert.rejects(() => save({ entry: { title: s1.title, f: { ...s1.f, a: s1.f.a.slice(0, 4) } } }), /at least 5/); await assert.rejects(() => save({ kind: 'constructor', entry: {} }), /not found/);
await save({ entry: { title: 'Find hazards first', f: { ...s1.f, EXE: ['Find hazards first|Walk round the machine before the start.'] } } }); assert.equal((await sr('guide', 'HR1', { code: '7233-018', item: 'S01' })).title, 'Find hazards first'); await assert.rejects(() => save({ entry: { title: 'Again and again', f: s1.f } }), /Someone else/); const inDb = JSON.parse(snapshot('hr_role_library/themes').data.entries).S1; assert.equal(mergeLibrary({ S1: inDb }, { S1: { ...s1, title: 'New in GitHub' } }).offered, 1); assert.ok((await roleAdmin.history(staff({ code: 'S1' }))).changes.some((c) => c.action === 'library_save' && c.before.title === s1.title));

// The responsibility directory contains the actual adopted roles and respects both permissions and pagination.
const selected = await sr('directory', 'ADM', { scope: 'selected', limit: 1 });
assert.equal(selected.rows.length, 1); assert.ok(selected.total >= 3); assert.equal(selected.organization, 'Group');
const nextPage = await sr('directory', 'ADM', { scope: 'selected', limit: 1, offset: selected.next, version: selected.version, masterVersion: selected.masterVersion, positionVersion: selected.positionVersion });
assert.notEqual(nextPage.rows[0].code, selected.rows[0].code);
await assert.rejects(() => sr('directory', 'ADM', { scope: 'selected', version: selected.version + 1 }), /changed/);
await assert.rejects(() => sr('directory', 'ADM', { scope: 'selected', positionVersion: 'stale' }), /changed/);
await assert.rejects(() => sr('directory', 'OP', { scope: 'selected' }), /ermission/);
const full = await sr('directory', 'HR1', { scope: 'selected', limit: 250 });
assert.ok(full.rows.every(x => x.jobRoles.length > 0)); assert.ok(full.rows.some(x => x.code === '7233-018' && x.profile.parts.D.length));
assert.equal((await sr('directory', 'ADM', { scope: 'selected', q: '7233-018' })).rows.length, 1);
assert.ok((await sr('directory', 'ADM', { scope: 'adopted', group: '72' })).total > full.total);

// Local edits and deletion never write shared MEMS catalog/profile documents or another organization's roles.
const sharedPaths = ['hr_role_catalog/index', 'hr_role_catalog/72', 'hr_role_profiles/7233', 'hr_role_profiles/9329', 'hr_role_library/themes'];
const sharedBefore = sharedPaths.map(snapshot), globalFitter = (await sr('list', 'ADM', { group: '7233' })).rows.find(x => x.code === '7233-018');
seed('organizations/otherorg', { status: 'active', name: 'Other organization' });
seed('organizations/otherorg/hr_settings/roles', { on: ['7233'], off: [], own: [], version: 1 });
const otherCtx = { ...ctx('ADM', { scope: 'adopted', group: '7233' }), orgId: 'otherorg', org: snapshot('organizations/otherorg') };
const otherBefore = await roleCatalogRoutes['POST /api/org/standard-roles/directory'][0](otherCtx);
let version = (await home()).version;
const originalGuide = await sr('guide', 'ADM', { code: globalFitter.code, item: 'S01' });
const localGuide = Object.fromEntries(['a','l','q','e'].map(k => [k, originalGuide.lines.filter(x => x.kind === k).map(x => x.text)]));
localGuide.a[0] = 'Our organization verifies this safety criterion in the field.';
const localProfile = back(fitter.profile); localProfile.parts.S[0].own = localGuide;
await assert.rejects(() => sr('local', 'HR1', { action: 'save', code: globalFitter.code, version, role: globalFitter, profile: localProfile }), /ermission/);
await sr('local', 'ADM', { action: 'save', code: globalFitter.code, version, role: { ...globalFitter, description: 'Fits and maintains machinery for this organization' }, profile: { ...localProfile, objective: 'To maintain our machinery safely and reliably for our organization' } }); version++;
const ownGuide = await sr('guide', 'ADM', { code: globalFitter.code, item: 'S01' });
assert.equal(ownGuide.code, originalGuide.code); assert.equal(ownGuide.own, true); assert.ok(ownGuide.lines.some(x => x.text === localGuide.a[0]));
const edited = await sr('directory', 'ADM', { scope: 'selected', q: globalFitter.code });
assert.equal(edited.rows[0].profile.objective, 'To maintain our machinery safely and reliably for our organization');
assert.equal(edited.rows[0].description, 'Fits and maintains machinery for this organization'); assert.equal(edited.rows[0].local, true);
assert.deepEqual(edited.rows[0].profile.parts.S.map(x => x.code), fitter.profile.parts.S.map(x => x.code), 'existing responsibility identifiers remain stable');
assert.equal((await sr('profile', 'ADM', { code: globalFitter.code })).profile.objective, edited.rows[0].profile.objective);
assert.deepEqual(await roleCatalogRoutes['POST /api/org/standard-roles/directory'][0](otherCtx), otherBefore);
await assert.rejects(() => sr('local', 'ADM', { action: 'save', code: globalFitter.code, version: version - 1, role: globalFitter, profile: fitter.profile }), /Someone else/);
await assert.rejects(() => sr('local', 'ADM', { action: 'delete', code: globalFitter.code, version, note }), /universal role/);
await sr('local', 'ADM', { action: 'reset', code: globalFitter.code, version }); version++;
assert.equal((await sr('profile', 'ADM', { code: globalFitter.code })).profile.objective, fitter.profile.objective);
await sr('local', 'ADM', { action: 'delete', code: '9329-X01', version, note }); version++;
assert.ok(!(await sr('directory', 'ADM', { scope: 'adopted', q: '9329-X01' })).rows.length);
assert.equal((await sr('own', 'ADM', { sub: '9329', role, profile, version })).code, '9329-X02', 'deleted identifiers are never reused'); version++;
seed(`${r}/hr_role_profiles/ref-test`, { profile: { ...profile, up: ['9329-X02'] } });
await assert.rejects(() => sr('local', 'ADM', { action: 'delete', code: '9329-X02', version, note }), /profiles refer/);
seed(`${r}/hr_role_profiles/ref-test`, { deleted: true });
const roleBeforeReference = snapshot(`${r}/positions/ROL_000003`).data;
seed(`${r}/positions/ROL_000003`, { ...roleBeforeReference, standardRoles: [...roleBeforeReference.standardRoles, '9329-X02'] });
await assert.rejects(() => sr('local', 'ADM', { action: 'delete', code: '9329-X02', version, note }), /Still used/);
seed(`${r}/positions/ROL_000003`, roleBeforeReference);
assert.deepEqual(sharedPaths.map(snapshot), sharedBefore, 'organization CRUD leaves MEMS role definitions unchanged');
seed(`${r}/roles/admin_only`, { name: 'Administrator', permissions: ['ADM.structure', 'ADM.users'] });
seed(`${r}/roles/mixed`, { name: 'Mixed role', permissions: ['ADM.roles', 'HRM.shell.view'] });
const options = (await call('positions/list', 'ADM')).roleOptions;
assert.deepEqual(options.filter(x => x.id === 'admin_only' || x.id === 'mixed').map(x => [x.id, x.effectivePermissions, x.admin]), [['admin_only', 0, true], ['mixed', 1, true]]);

// Existing grades from removed or inactive entities do not block a valid role edit, but new foreign mappings do.
seed(`${r}/structure/LE_OLD`, { level: 'legal_entity', code: 'LE_OLD', name: 'Former company', status: 'inactive' });
const oldPos = snapshot(`${r}/positions/ROL_000003`).data;
seed(`${r}/positions/ROL_000003`, { ...oldPos, jobGradeByLegalEntity: { LE_OLD: 'JG01', REMOVED: 'JG02' } });
const editRole = { code: 'ROL_000003', title: 'Welder', description: '', parentCode: '', operatingLevel: '', securityRoles: [], standardRoles: oldPos.standardRoles, jobGradeByLegalEntity: { LE01: 'JG09', LE_OLD: 'JG01', REMOVED: 'JG02', LE02: '' }, minEducation: 'BACHELOR' };
await assert.rejects(() => call('positions/save', 'ADM', { ...editRole, minEducation: '' }), /minimum level of education/);
await assert.rejects(() => call('positions/save', 'ADM', { ...editRole, jobGradeByLegalEntity: { ...editRole.jobGradeByLegalEntity, FOREIGN: 'JG09' } }), /active legal entities/);
await assert.rejects(() => call('positions/save', 'ADM', { ...editRole, jobGradeByLegalEntity: { ...editRole.jobGradeByLegalEntity, LE_OLD: 'JG03' } }), /active legal entities/);
await call('positions/save', 'ADM', editRole);
assert.deepEqual(snapshot(`${r}/positions/ROL_000003`).data.jobGradeByLegalEntity, { LE01: 'JG09', LE_OLD: 'JG01', REMOVED: 'JG02' });

console.log('universal roles scenario passed');
