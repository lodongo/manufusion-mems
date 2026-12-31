import assert from 'node:assert/strict';
import test from 'node:test';
import { changeOf, missingAll, missingNow, orderAgainst, sourcesFor, type Funds } from './projectFunds';

const f = (x: Partial<Funds> = {}): Funds => ({ project: 'P', name: 'P', currency: 'KES', test: false, approved: 100, allocated: 80, released: 50, later: 20, nextYear: 10, committed: 10, free: 40, waiting: [], coming: 60, rest: 90, ...x });
test('missing money comes from the nearest place first, and adds up', () => {
    assert.deepEqual(sourcesFor(f(), 65).map((s) => [s.key, s.amount]), [['quarter', 20], ['year', 10], ['allocation', 20], ['unbudgeted', 15]]);
    assert.deepEqual(sourcesFor(f({ later: 0, nextYear: 0 }), 5).map((s) => s.key), ['allocation']); assert.deepEqual(sourcesFor(f(), 0), []);
});
test('the suggestion follows what waits and what is left to buy', () => { assert.equal(missingNow(f()), 20); assert.equal(missingAll(f()), 50); assert.equal(missingNow(f({ free: 70 })), 0); });
test('an order passes with exactly enough, and warns when the rest is short', () => {
    const x = orderAgainst(f(), 40, 50); assert.deepEqual([x.ok, x.missing, x.balance, x.short, x.shortPct], [true, 0, 30, 20, 40]);
    assert.equal(orderAgainst(f(), 40.01, 0).ok, false); assert.equal(orderAgainst(f(), 30, 0).short, 0);
});
test('a change says how much and how far', () => { const c = changeOf(200, 250); assert.deepEqual([c.diff, c.pct], [50, 25]); assert.equal(changeOf(0, 5).pct, null); });
