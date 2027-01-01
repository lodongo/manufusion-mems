// For which departments and equipment a criterion is: what the library holds, what counts, and what a later file may not undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { mergeCatalog, parseMaturityCatalog, programForSection } from '../../backend/maturityCore.ts';
import { departmentsAfter } from '../../backend/maturityMaster.ts';
import { typesOf } from '../../backend/maturity.ts';

const catalog = parseMaturityCatalog(readFileSync(new URL('../../backend/maturityCatalog.json', import.meta.url), 'utf8')), am = catalog.programs.find((p) => p.code === 'MAT-PRG-AM');
test('Autonomous Maintenance follows its eight steps, and every criterion says for whom it is', () => {
    assert.deepEqual(am.stages.map((s) => s.code), [0, 1, 2, 3, 4, 5, 6, 7].map((n) => 'STEP-' + n)); assert.ok(am.criteria.length >= 450); assert.ok(am.criteria.every((c) => c.sectionTypes?.length));
    for (const s of am.stages) assert.ok(am.criteria.filter((c) => c.stage === s.code).length >= 25, s.name);
});
test('a cost center is asked only for its department and the equipment that it has', () => {
    const all = programForSection(am, 'MFG').criteria, less = programForSection(am, 'MFG', '', ['HYD', 'VEH']).criteria;
    assert.ok(all.some((c) => c.systems?.includes('HYD'))); assert.ok(less.length < all.length); assert.ok(!less.some((c) => c.systems?.includes('HYD') || c.systems?.includes('VEH')));
    assert.ok(programForSection(am, 'QLT').criteria.length < 60); assert.equal(programForSection(am, 'SAL').criteria.length, 0);
});
test('a file that says nothing about departments leaves them, and one that does changes them', () => {
    const [x, y] = am.criteria, bare = ({ sectionTypes, systems, ...c }) => c, next = mergeCatalog(catalog, { ...catalog, programs: [{ ...am, criteria: [bare(x), { ...y, sectionTypes: [] }, ...am.criteria.slice(2)] }] }).programs.find((p) => p.code === am.code);
    assert.deepEqual(next.criteria[0].sectionTypes, x.sectionTypes); assert.deepEqual(next.criteria[1].sectionTypes, []);
});
test('the largest program fits into one record when it is kept compressed', () => { for (const p of catalog.programs) assert.ok(gzipSync(JSON.stringify(p)).toString('base64').length < 900_000, p.code); });
test('set, add and remove keep the meaning of blank', () => {
    const all = ['A', 'B', 'C'];
    assert.deepEqual(departmentsAfter([], 'add', ['A'], all), []); assert.deepEqual(departmentsAfter(['B'], 'add', ['A'], all), ['A', 'B']); assert.deepEqual(departmentsAfter([], 'remove', ['B'], all), ['A', 'C']);
    assert.deepEqual(departmentsAfter(['A'], 'set', all, all), []); assert.throws(() => departmentsAfter(['A'], 'remove', ['A'], all), /without a department/);
});
test('the list comes from MEMS, and an earlier own department stays readable but retired', () => {
    const list = typesOf({ id: 'main', data: { sectionTypes: [{ code: 'MFG', name: 'Renamed' }, { code: 'KIT', name: 'Kitchen' }] } }, catalog);
    assert.equal(list.find((t) => t.code === 'MFG').name, 'Manufacturing'); assert.equal(list.find((t) => t.code === 'KIT').retired, true);
});
