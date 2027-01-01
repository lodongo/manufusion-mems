import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lacks, measuredLevel, moodOf, performanceOf, readBinding, settle, stands, tap, type Binding } from './maturityAssess.ts';

test('taps on a level go from green to yellow to nothing', () => {
    const none = { score: null, hope: null, plan: null }, chosen = tap(none, 3), hoped = tap(chosen, 3), planned = { score: 2, plan: 3 };
    assert.deepEqual(chosen, { score: 3, hope: null, plan: null }); assert.deepEqual(hoped, { score: null, hope: 3, plan: null }); assert.deepEqual(tap(hoped, 3), none); assert.deepEqual(tap(hoped, 4), { score: 4, hope: null, plan: null }); assert.deepEqual(tap(tap(none, 1), 1), none);
    assert.deepEqual(tap(planned, 2), { score: null, hope: 2, plan: 3 }); assert.deepEqual(tap(planned, 1), { score: 1, hope: null, plan: 3 }); assert.deepEqual(tap(planned, 3), { score: 3, hope: null, plan: null }); assert.deepEqual([2, 3, 4].map((n) => moodOf(hoped, n)), ['hoped', 'hoped', 'none']);
    assert.deepEqual([1, 2, 3, 4].map((n) => moodOf(planned, n)), ['met', 'met', 'planned', 'none']); assert.deepEqual(tap(planned, 4), { score: 4, hope: null, plan: null });
});
test('a level without valid proof is a projection, and only what was proven goes into the next assessment', () => {
    const photo = { attachments: [{ id: 'a' }] }, bare = { status: 'assessed', score: 4 };
    assert.equal(settle({ self: bare }).self.status, 'projected'); assert.equal(settle({ self: bare, ...photo }).self.status, 'assessed'); assert.equal(settle({ self: { ...bare, score: 1 } }).self.status, 'assessed'); assert.equal(settle({ self: bare, metric: { confirmed: true } }).self.status, 'assessed');
    assert.equal(settle({ ...bare, ...photo, marks: { 'f:a': { verdict: 'remove' } } }).status, 'projected'); assert.equal(settle({ ...bare, moderatedBy: 'm' }).status, 'assessed'); assert.deepEqual([bare, { ...bare, ...photo }, { ...bare, score: 1 }].map(stands), [false, true, true]);
    assert.deepEqual(lacks({ self: { status: 'projected', score: 4 }, ...photo }, true), ['proof']);
});
test('a measured figure gives the highest level whose targets are all reached', () => {
    const up: Binding = { metric: 'action_on_time', better: 'above', levels: [60, 75, 85, 95] }, down: Binding = { metric: 'task_hours', better: 'below', levels: [72, 48, 24, 12] };
    assert.deepEqual([null, 10, 60, 84.9, 100].map((v) => measuredLevel(up, v)), [null, 1, 2, 3, 5]); assert.deepEqual([100, 48, 12].map((v) => measuredLevel(down, v)), [1, 3, 5]);
    assert.equal(readBinding({ ...up, levels: [60, 50, 85, 95] }), null); assert.equal(readBinding({ ...down, levels: [10, 20, 30, 40] }), null);
});
test('performance is red below target, yellow when it fell, green otherwise', () => {
    assert.deepEqual([[2, 3, 1], [3, 3, 4], [3.5, 3, 3], [3, 3, null], [null, 3, 2]].map(([s, t, b]) => performanceOf(s as number | null, t as number, b as number | null)), ['below', 'slipped', 'reached', 'reached', 'none']);
});
