import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { AREAS, cleanRole, findRoles, parseGroups, parseRoles, plain, suggest } from '../../src/shared/roleCatalog.ts';
import { CLASSES, LEVELS, SECTIONS, cleanProfile, parseProfiles, viewProfile } from '../../src/shared/roleProfile.ts';
import { DEFAULT_TEAM, TEAM_AREAS, readTeamRules } from '../../src/shared/projectSetup.ts';

const dir = new URL('../../backend/roleCatalog/', import.meta.url), read = (f) => readFileSync(new URL(f, dir), 'utf8'), groups = parseGroups(read('groups.txt')), all = readdirSync(dir).filter((f) => /^\d\d\.txt$/.test(f)).sort().flatMap((f) => parseRoles(read(f)).map((r) => { assert.equal(r.code.slice(0, 2), f.slice(0, 2)); return r; }));
test('the list keeps the ISCO-08 shape and every subcategory has roles', () => {
    assert.deepEqual([1, 2, 3, 4].map((n) => groups.filter((g) => g.code.length === n).length), [10, 43, 130, 436]);
    const known = new Set(groups.map((g) => g.code)), used = new Set(all.map((r) => r.code.slice(0, 4))); assert.equal(used.size, 436); assert.ok([...used].every((c) => known.has(c)));
});
test('codes are unique, names are unique in a subcategory, and every role says what it is', () => {
    assert.equal(new Set(all.map((r) => r.code)).size, all.length); assert.equal(new Set(all.map((r) => `${r.code.slice(0, 4)} ${plain(r.name)}`)).size, all.length); assert.ok(all.every((r) => r.description.length > 4 && AREAS[r.area] && r.ref)); assert.ok(Object.keys(AREAS).every((a) => all.some((r) => r.area === a)));
});
test('everyday titles find their role', () => {
    for (const [title, code] of [['Machine Operator', '8189'], ['Plant Manager', '1321'], ['Storekeeper', '4321'], ['CEO', '1120'], ['HR Manager', '1212'], ['Clinical Officer', '2240'], ['Prompt Engineer', '2512']]) assert.equal(suggest(all, title)[0].role.code.slice(0, 4), code, title);
    assert.deepEqual(suggest(all, 'constructor toString'), []); assert.equal(findRoles(all, '7233-018')[0].name, 'Fitter');
});
const profiles = new Map(readdirSync(new URL('profiles/', dir)).sort().flatMap((f) => parseProfiles(read(`profiles/${f}`)).map(([c, p]) => { assert.equal(c.slice(0, 2), f.slice(0, 2)); return [c, p]; }))), role = new Map(all.map((r) => [r.code, r]));
test('every role has a level, a classification, an objective and its responsibilities in at least ten sections', () => {
    assert.equal(profiles.size, all.length); for (const r of all) { const p = profiles.get(r.code), k = Object.keys(p.parts); assert.ok(p.objective.length > 30, r.name); for (const s of 'DSQVCEPNGK') assert.ok(p.parts[s]?.length >= 2, `${r.name}: ${SECTIONS[s]}`); assert.ok(k.includes('W') || k.includes('L')); assert.ok(Object.values(p.parts).flat().every((x) => x.length >= 5 && x.length <= 260 && !/[{}]|undefined/.test(x)), r.name); }
    assert.ok(Object.keys(LEVELS).every((l) => [...profiles.values()].some((p) => p.level === l))); assert.ok(Object.keys(CLASSES).every((c) => [...profiles.values()].some((p) => p.cls === c))); assert.ok([...profiles.values()].filter((p) => p.level === 'TRN').length >= 50);
});
test('the reporting lines name known roles, run upwards and never in a circle', () => {
    for (const [c, p] of profiles) { assert.ok(p.up.length && p.peer.length && p.down.length, c); for (const x of [...p.up, ...p.peer, ...p.down]) { assert.notEqual(x, c); assert.ok(x[0] === '~' || role.has(x), `${c} names ${x}`); } for (const u of p.up) if (u[0] !== '~') { assert.ok(LEVELS[profiles.get(u).level].rank >= LEVELS[p.level].rank, `${role.get(c).name} reports to ${role.get(u).name}`); assert.ok(!profiles.get(u).up.includes(c)); } }
    for (const [name, boss] of [['Fitter', 'Maintenance supervisor'], ['Internal auditor', 'Audit supervisor'], ['Production manager', 'Factory manager'], ['Accountant', 'Accounting manager']]) { const r = all.find((x) => x.name === name); assert.equal(viewProfile(profiles.get(r.code), (c) => role.get(c).name).up[0].name, boss); }
});
test('each role is described in its own way', () => {
    const by = Map.groupBy([...profiles], ([c]) => c.slice(0, 4)); let close = 0, pairs = 0;
    for (const l of by.values()) { const sets = l.map(([, p]) => new Set(Object.values(p.parts).flat())); sets.forEach((a, i) => sets.slice(i + 1).forEach((b) => { const same = [...a].filter((x) => b.has(x)).length / new Set([...a, ...b]).size; pairs++; if (same > 0.7) close++; assert.ok(same < 0.85, `${l[i][0]} is too close to a neighbour`); })); }
    assert.ok(close / pairs < 0.001, `${close} of ${pairs}`);
});
test('a profile from a form is checked', () => {
    const good = { level: 'EXE', cls: 'MAIN', objective: 'To keep machines running safely', parts: { D: ['Fit parts'], S: ['Lock out'], Q: ['Check fit'], V: ['Finish on time'], C: ['Save parts'] }, up: ['3122-031'], peer: [], down: [] }, known = (c) => (c === '3122-031' ? { name: 'Boss', level: 'SUV' } : null), bad = (p, m) => assert.throws(() => cleanProfile({ ...good, ...p }, '7233-018', known), m);
    assert.equal(cleanProfile(good, '7233-018', known).up[0], '3122-031'); bad({ level: 'constructor' }, /level/); bad({ cls: '' }, /classification/); bad({ up: [] }, /reports to/); bad({ up: ['7233-018'] }, /beside itself/); bad({ up: ['9999-001'] }, /not in the list/); bad({ level: 'EXC' }, /below this level/); bad({ down: ['3122-031'], up: [{ name: 'Board' }] }, /above this level/); bad({ parts: { D: ['Fit parts'] } }, /at least 5/);
});
test('own roles are checked', () => { assert.throws(() => cleanRole({ name: 'X' }), /3 characters/); assert.throws(() => cleanRole({ name: 'Sorter', description: 'Sorts things', area: 'PROD', edu: '9' }), /education/); assert.deepEqual(cleanRole({ name: 'Sorter', description: 'Sorts things', area: 'PROD', edu: '1', alt: 'sorter; Picker, picker' }).alt, ['picker']); });
test('project teams use the work areas, and a compulsory area must be in use', () => {
    assert.equal(TEAM_AREAS.length, Object.keys(AREAS).length); assert.equal(DEFAULT_TEAM.roles.find((x) => x.code === 'MAINT').weight, 3);
    const t = readTeamRules({ roles: TEAM_AREAS.map((x) => (x.code === 'MAINT' ? { ...x, active: false } : x)) }); assert.ok(!t.must.equipment.large.includes('MAINT')); assert.ok(t.must.equipment.large.includes('PROD'));
});
test('adoption, placing, company lists and MEMS Admin', () => { assert.match(execFileSync(process.execPath, ['--import', 'tsx', '--import', './tests/helpers/maintenance-register.mjs', 'tests/helpers/universal-roles-scenario.mjs'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), /passed/); });
