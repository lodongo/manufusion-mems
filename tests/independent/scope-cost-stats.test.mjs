import test from 'node:test';
import assert from 'node:assert/strict';
import { scopeOrderStats } from '../../src/shared/scopeCostStats.ts';

const line = (scope, id, amount, qty = 10, received = 0, project = 'P1') => ({ total: amount, quantity: qty, receivedQty: received, investment: { kind: 'project', id: project, scope, scopeLine: id } });
const order = (id, status, lines, baseTotal, visible = true) => ({ id, visible, data: { status, lines, baseTotal } });

test('committed and partial delivered amounts use linked lines and apportioned order charges', () => {
    const data = [order('PO000000001', 'partial', [line('I1', 'L1', 100, 10, 5), line('I1', 'L2', 50, 10, 10), line('I2', 'L3', 50, 10, 0)], 240)];
    assert.deepEqual(scopeOrderStats(data, 'P1', 'I1', 1), { committed: 180, delivered: 120, lines: { L1: { committed: 120, delivered: 60 }, L2: { committed: 60, delivered: 60 } }, unavailable: '' });
    assert.equal(scopeOrderStats(data, 'P1', 'I1', 0.5).committed, 90);
});

test('amendments are counted once; pending versions and unrelated projects do not change totals', () => {
    const data = [order('PO000000001-V1', 'partial', [line('I1', 'L1', 100, 10, 4)], 110), order('PO000000001-V2', 'partial', [line('I1', 'L1', 120, 10, 6)], 132), order('PO000000001-V3', 'pending_approval', [line('I1', 'L1', 200)], 220), order('PO000000002-V1', 'open', [line('I1', 'L9', 999, 10, 10, 'P2')], 999)];
    assert.deepEqual(scopeOrderStats(data, 'P1', 'I1', 1), { committed: 132, delivered: 79.2, lines: { L1: { committed: 132, delivered: 79.2 } }, unavailable: '' });
});

test('inaccessible orders and missing rates never appear as zero or as partial totals', () => {
    const visible = order('PO000000001', 'open', [line('I1', 'L1', 100)], 100), hidden = order('PO000000002', 'open', [line('I1', 'L2', 20)], 20, false);
    const restricted = scopeOrderStats([visible, hidden], 'P1', 'I1', 1);
    assert.equal(restricted.committed, null); assert.equal(restricted.delivered, null); assert.deepEqual(restricted.lines, {}); assert.match(restricted.unavailable, /access/);
    assert.equal(scopeOrderStats([visible], 'P1', 'I1', 0).committed, null);
    assert.equal(scopeOrderStats([visible], 'P1', 'I1', 1).committed, 100);
    assert.equal(scopeOrderStats([hidden], 'P1', 'I2', 1).committed, 0);
});

test('received quantities cannot produce negative values or exceed the committed value', () => {
    const data = [order('PO000000001', 'full', [line('I1', 'L1', 100, 10, 11), line('I1', 'L2', 100, 10, -1)], 200)];
    assert.deepEqual(scopeOrderStats(data, 'P1', 'I1', 1).lines, { L1: { committed: 100, delivered: 100 }, L2: { committed: 100, delivered: 0 } });
});
