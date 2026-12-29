import assert from 'node:assert/strict';
import { test } from 'node:test';
import { byWeight, fillScore, phaseYears, readAmounts, scaleTo, totalOf, usageOf, wholeBudget } from '../../src/shared/budgetReview.ts';

const span = (id, start, finish) => ({ id, name: id, start, finish });
test('the whole budget is shared over the phases and always adds up', () => {
    assert.deepEqual(wholeBudget(100, [{ id: 'F1', amount: 60, allocated: 20 }, { id: 'F2', amount: 40, allocated: 0 }]), { F1: 50, F2: 50 }); assert.equal(totalOf(byWeight(100, [1, 1, 1].map((weight, i) => ({ id: `F${i}`, weight })))), 100); assert.equal(totalOf(byWeight(0.01, [{ id: 'F1', weight: 0 }, { id: 'F2', weight: 0 }])), 0.01);
});
test('years follow the dates of the phases, and a closed year passes its part on', () => {
    const p = [span('F1', '2026-10-01', '2027-03-31'), span('F2', '2027-01-01', '2027-12-31')]; assert.deepEqual(phaseYears(p, { F1: 100, F2: 40 }, 1, '2026-10-02'), [{ fy: 2026, quarters: [0, 0, 0, 50], phases: { F1: 50 } }, { fy: 2027, quarters: [60, 10, 10, 10], phases: { F1: 50, F2: 40 } }]);
    assert.deepEqual(phaseYears(p, { F1: 100 }, 1, '2026-10-02', [2026]), [{ fy: 2027, quarters: [100, 0, 0, 0], phases: { F1: 100 } }]);
});
test('the total slider keeps the shape and never goes below what is ordered', () => {
    const base = { F1: 60, F2: 40 }; assert.deepEqual(scaleTo(50, base, base), { F1: 30, F2: 20 }); assert.deepEqual(scaleTo(0, base, base, { F1: 25 }), { F1: 25, F2: 0 }); assert.deepEqual(scaleTo(50, { F1: 0, F2: 0 }, base), { F1: 30, F2: 20 });
    assert.throws(() => readAmounts({ F9: 1 }, [{ id: 'F1' }]), /phases/); assert.throws(() => readAmounts({ F1: -1 }, [{ id: 'F1' }]), /0 or more/);
});
test('the full budget of a year moves with the amounts', () => {
    const b = { startMonth: 1, today: '2026-01-02', closed: [], year: null, projects: [{ id: 'P', name: 'P', currency: 'KES', phases: [span('F1', '2026-01-01', '2026-12-31'), span('F2', '2027-01-01', '2027-12-31')], homes: { 2026: { node: 'org', rate: 100 } } }], periods: [{ fy: 2026, node: 'org', amount: 1000, free: 300 }] };
    const u = usageOf(b, { P: { F1: 20_000, F2: 500 } }); assert.deepEqual([u.periods[0].here, u.periods[0].left, u.periods[0].pct, u.planned[0].amount], [200, 100, 90, 500]); assert.deepEqual([fillScore(50), fillScore(101), fillScore(100)], [100, 0, 40]);
});
