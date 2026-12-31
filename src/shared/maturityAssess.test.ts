import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measuredLevel, moodOf, performanceOf, readBinding, tap, type Binding } from './maturityAssess.ts';

test('a level goes from unchosen to chosen, to planned, and back to unchosen', () => {
    const none = { score: null, plan: null }, chosen = tap(none, 3), planned = { score: 2, plan: 3 };
    assert.deepEqual(chosen, { score: 3, plan: null }); assert.deepEqual(tap(chosen, 3), none); assert.deepEqual(tap(planned, 2), none); assert.deepEqual(tap(planned, 1), { score: 1, plan: 3 }); assert.deepEqual(tap(planned, 3), { score: 3, plan: null });
    assert.deepEqual([1, 2, 3, 4].map((n) => moodOf(planned, n)), ['met', 'met', 'planned', 'none']); assert.deepEqual(tap(planned, 4), { score: 4, plan: null });
});
test('a measured figure gives the highest level whose targets are all reached', () => {
    const up: Binding = { metric: 'action_on_time', better: 'above', levels: [60, 75, 85, 95] }, down: Binding = { metric: 'task_hours', better: 'below', levels: [72, 48, 24, 12] };
    assert.deepEqual([null, 10, 60, 84.9, 100].map((v) => measuredLevel(up, v)), [null, 1, 2, 3, 5]); assert.deepEqual([100, 48, 12].map((v) => measuredLevel(down, v)), [1, 3, 5]);
    assert.equal(readBinding({ ...up, levels: [60, 50, 85, 95] }), null); assert.equal(readBinding({ ...down, levels: [10, 20, 30, 40] }), null);
});
test('performance is red below target, yellow when it fell, green otherwise', () => {
    assert.deepEqual([[2, 3, 1], [3, 3, 4], [3.5, 3, 3], [3, 3, null], [null, 3, 2]].map(([s, t, b]) => performanceOf(s as number | null, t as number, b as number | null)), ['below', 'slipped', 'reached', 'reached', 'none']);
});
