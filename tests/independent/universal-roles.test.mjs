import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { AREAS, cleanRole, findRoles, parseGroups, parseRoles, plain, suggest } from '../../src/shared/roleCatalog.ts';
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
test('own roles are checked', () => { assert.throws(() => cleanRole({ name: 'X' }), /3 characters/); assert.throws(() => cleanRole({ name: 'Sorter', description: 'Sorts things', area: 'PROD', edu: '9' }), /education/); assert.deepEqual(cleanRole({ name: 'Sorter', description: 'Sorts things', area: 'PROD', edu: '1', alt: 'sorter; Picker, picker' }).alt, ['picker']); });
test('project teams use the work areas, and a compulsory area must be in use', () => {
    assert.equal(TEAM_AREAS.length, Object.keys(AREAS).length); assert.equal(DEFAULT_TEAM.roles.find((x) => x.code === 'MAINT').weight, 3);
    const t = readTeamRules({ roles: TEAM_AREAS.map((x) => (x.code === 'MAINT' ? { ...x, active: false } : x)) }); assert.ok(!t.must.equipment.large.includes('MAINT')); assert.ok(t.must.equipment.large.includes('PROD'));
});
test('adoption, placing, company lists and MEMS Admin', () => { assert.match(execFileSync(process.execPath, ['--import', 'tsx', '--import', './tests/helpers/maintenance-register.mjs', 'tests/helpers/universal-roles-scenario.mjs'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), /passed/); });
