import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseLibrary } from '../src/shared/roleGuide';
import { entryStamp, plainEntry, type StoredEntry } from './hrRoleLibrary';
import { checkKpiParents, kpiPackage, kpiText, readKpiPackage, reconcileKpis, storedKpis } from './hrKpiMaster';

const text = readFileSync(new URL('./roleCatalog/library/kpis.txt', import.meta.url), 'utf8');
const source = parseLibrary(text);
const old = (key: string): StoredEntry => ({ ...plainEntry(source[key]), base: entryStamp(source[key]), edited: false, offer: null });

test('the existing KPI definitions round-trip without changing the GitHub file', () => {
    assert.ok(source.EFF08 && source.EFF11);
    assert.equal(kpiText(source), text);
    assert.deepEqual(readKpiPackage(kpiPackage(source)), source);
});

test('the import refuses malformed or duplicate KPI codes', () => {
    const one = plainEntry(source.EFF08);
    assert.throws(() => readKpiPackage(JSON.stringify({ formatVersion: 1, kpis: [one, one] })), /duplicate/);
    assert.throws(() => readKpiPackage(JSON.stringify({ formatVersion: 1, kpis: [{ ...one, key: 'BAD/CODE' }] })), /Invalid/);
    assert.throws(() => readKpiPackage(JSON.stringify({ formatVersion: 2, kpis: [one] })), /version 1/);
});

test('parent links cannot point to missing KPIs or form a cycle', () => {
    assert.doesNotThrow(() => checkKpiParents(source));
    const a = { ...source.EFF08, f: { ...source.EFF08.f, parent: ['EFF11'] } };
    assert.throws(() => checkKpiParents({ ...source, EFF08: a }), /cycle/);
    assert.throws(() => checkKpiParents({ ...source, EFF08: { ...a, f: { ...a.f, parent: ['ZZZ99'] } } }), /not in the master/);
});

test('an older Admin edit is carried forward when its GitHub base has not changed', () => {
    const edit = { ...old('EFF08'), title: 'A locally edited KPI', edited: true };
    const result = reconcileKpis(source, { EFF08: edit });
    assert.equal(result.entries.EFF08.title, edit.title);
    assert.deepEqual(result.pending, []);
    assert.equal(Object.keys(result.entries).length, Object.keys(source).length);
});

test('a conflicting edit is kept for a decision rather than replacing GitHub', () => {
    const edit = { ...old('EFF08'), title: 'Admin value', edited: true, offer: plainEntry(source.EFF08) };
    const result = reconcileKpis(source, { EFF08: edit });
    assert.equal(result.entries.EFF08.title, source.EFF08.title);
    assert.deepEqual(result.pending, ['EFF08']);
    const saved = storedKpis(result.entries, { EFF08: edit }, result.pending, true);
    assert.equal(saved.EFF08.title, 'Admin value');
    assert.equal(saved.EFF08.offer?.title, source.EFF08.title);
});

test('an explicit choice resolves a conflict and becomes the new baseline', () => {
    const edit = { ...old('EFF08'), title: 'Admin value', edited: true, offer: plainEntry(source.EFF08) };
    const result = reconcileKpis(source, { EFF08: edit }, { EFF08: plainEntry(edit) });
    const saved = storedKpis(result.entries, { EFF08: edit }, result.pending, true);
    assert.equal(result.entries.EFF08.title, 'Admin value');
    assert.deepEqual(result.pending, []);
    assert.equal(saved.EFF08.edited, false);
    assert.equal(saved.EFF08.base, entryStamp(result.entries.EFF08));
});

test('sync retains entries missing from GitHub for an explicit decision', () => {
    const missing = { ...old('EFF08'), title: 'Keep for review', edited: true };
    const previous = { EFF08: missing, EFF09: old('EFF09') };
    const plan = reconcileKpis({ EFF11: source.EFF11 }, previous);
    const saved = storedKpis(plan.entries, previous, plan.pending, true);
    assert.deepEqual(plan.pending.sort(), ['EFF08', 'EFF09']);
    assert.equal(saved.EFF08.title, 'Keep for review');
    assert.equal(saved.EFF11.title, source.EFF11.title);
    assert.equal(saved.EFF09.title, source.EFF09.title);
    assert.equal(saved.EFF09.edited, true);
});
