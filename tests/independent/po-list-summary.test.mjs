import test from 'node:test';
import assert from 'node:assert/strict';
import { indexPoTasks, poListSummary } from '../../backend/poListSummary.ts';

test('PO summary distinguishes validation results, exposes the current assignee and respects price access', () => {
    const id = 'PO00000001-V1', at = '2026-12-26T10:30:00Z';
    const po = { status: 'pending_approval', rev: 3, validation: { at, rev: 3, fails: 1, warns: 0 }, approval: { startedAt: at, steps: [{ level: 'L1', positionTitle: 'Manager', status: 'pending' }] }, lines: [{ categoryName: 'MRO Materials', subcategoryName: 'Bearings' }], total: 100, chargesTotal: 16 };
    const task = { id: 'T1', data: { adapter: 'prc.order', refId: id, status: 'open', stageKey: `level|L1||${at}`, recipients: ['A', 'B'], withdrawn: ['B'] } };
    const f = poListSummary(po, id, true, indexPoTasks([task]).get(id), new Map([['A', 'Alice'], ['B', 'Bob']]));
    assert.deepEqual([f.lineCount, f.categories, f.subcategories, f.totalCost, f.validationResult, f.waitingFor], [1, 'MRO Materials', 'Bearings', 116, 'With gaps', 'L1 · Manager · Alice']);
    assert.equal(poListSummary(po, id, false).totalCost, null);
    assert.equal(poListSummary({ ...po, validation: { at, rev: 3, fails: 0, warns: 0 } }, id, true).validationResult, 'Passed');
    assert.equal(poListSummary({ ...po, validation: { at, rev: 3, fails: 0, warns: 1 } }, id, true).validationResult, 'Passed with warnings');
    assert.equal(poListSummary({ ...po, validation: { at, rev: 2, fails: 0, warns: 0 } }, id, true).validationResult, 'Needs recheck');
    assert.equal(poListSummary({ ...po, validation: { at, rev: 3 } }, id, true).validationResult, 'Needs recheck');
    assert.equal(poListSummary({ ...po, validation: null }, id, true).validationResult, 'Not checked');
    assert.match(poListSummary(po, id, true).waitingFor, /Assignee not yet identified/);
});
