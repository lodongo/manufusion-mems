import assert from 'node:assert/strict';
import test from 'node:test';
import { anyDirect, modulesFor, readStarts, startOf } from '../../src/shared/purchaseStarts.ts';
import { PROJECT_KINDS, readAgile, sprintView, suggestMethod } from '../../src/shared/projectMethod.ts';

test('no material or service starts directly in Procurement until the setup allows it', () => {
    for (const kind of ['material', 'service']) {
        assert.equal(startOf({}, kind, 'ANY').direct, false);
        assert.equal(anyDirect({}, kind, 'ANY'), false);
        assert.deepEqual(startOf({}, kind, 'ANY').modules, modulesFor(kind));
    }
    const s = readStarts({ 'material|FAST': { direct: false, modules: ['MNT'], subs: { NUT: true } }, 'service|CLEAN': { direct: true, modules: ['INV'], subs: { WIN: false } }, 'asset|X': { direct: true }, 'material|ODD': { direct: 'yes' } });
    assert.equal(startOf(s, 'material', 'FAST', 'NUT').direct, true);
    assert.equal(startOf(s, 'material', 'FAST', 'BOLT').direct, false);
    assert.equal(anyDirect(s, 'material', 'FAST'), true);
    assert.equal(startOf(s, 'service', 'CLEAN', 'WIN').direct, false);
    assert.deepEqual(s['service|CLEAN'].modules, [], 'a service never starts in Inventory');
    assert.equal(s['asset|X'], undefined);
    assert.equal(s['material|ODD'].direct, false, 'only a real true allows it');
});

test('every project kind has a suggested method for every size', () => {
    for (const k of PROJECT_KINDS) for (const size of ['small', 'medium', 'large']) assert.ok(['phases', 'sprints', 'mix'].includes(suggestMethod(k.code, size)), `${k.code}/${size}`);
});

test('sprint figures survive empty and unreadable records', () => {
    const v = sprintView(readAgile(undefined), '2026-12-26');
    assert.ok(v && typeof v === 'object');
    assert.doesNotThrow(() => readAgile({ items: 'x', sprints: [null, 4] }));
});
