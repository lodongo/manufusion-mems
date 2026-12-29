import test from 'node:test';
import assert from 'node:assert/strict';
import { badShare, costScore, gateOf, pctOf, scoreHue } from '../../src/shared/score.ts';
import { deliveryOf, peopleStats, scopeDecisions } from '../../src/shared/projectEngagement.ts';

test('one colour rule: red, yellow and green with every shade between, and the first gate against the first approval', () => {
    assert.deepEqual([scoreHue(0), scoreHue(50), scoreHue(100), scoreHue(-5), scoreHue(500)], [0, 50, 140, 0, 140]);
    for (let n = 1; n <= 100; n++) assert.ok(scoreHue(n) >= scoreHue(n - 1));
    assert.deepEqual(gateOf(1_000_000, 4_611_000), { reference: 1_000_000, now: 4_611_000, difference: 3_611_000, pct: 361.1, score: 0, within: false });
    assert.equal(gateOf(100, 90).within, true); assert.equal(gateOf(0, 90), null); assert.equal(costScore(110, 100), 50); assert.equal(pctOf(1, 3), 33.3); assert.equal(pctOf(1, 0), null); assert.equal(badShare(0, 4), 100); assert.equal(badShare(2, 4), 0);
});
test('answers on a scope: the second person starts when the first answered, and later changes restart the clock', () => {
    const at = (h) => new Date(Date.UTC(2026, 0, 1, h)).toISOString(), row = (h, by, action) => ({ at: at(h), by, byName: by, action });
    const l = scopeDecisions([row(0, 'M', 'scope added'), row(4, 'M', 'scope changed'), row(6, 'M', 'scope confirmed by the project manager'), row(7, 'M', 'scope hidden from the list'), row(16, 'S', 'scope confirmed by the sponsor'), row(20, 'M', 'price increased'), row(21, 'S', 'cost rejected')], 'S01', at(0));
    assert.deepEqual(l.map((x) => [x.uid, x.hours]), [['M', 2], ['S', 10], ['S', 1]]);
    const people = peopleStats(l, [{ id: '1', uid: 'M', name: 'M', what: '', step: '', since: at(0), hours: 90, link: '' }], 8, [], new Map()), s = people.find((x) => x.uid === 'S'), m = people[0];
    assert.deepEqual([m.uid, m.open, m.openLate, m.oldest], ['M', 1, 1, 90]); assert.deepEqual([s.answered, s.onTime, s.average, s.longest], [2, 1, 5.5, 10]);
});
test('delays: late now, reached late and in time, with the person who holds the phase', () => {
    const k = (id, date, done) => ({ id, phase: 'F1', category: '', code: '', name: id, step: '', check: '', date, must: false, done: done ? { at: done, byName: '', note: '' } : null });
    const plan = { rev: 1, costs: [], items: [], activities: [], phases: [{ id: 'F1', name: 'One', end: '2026-01-05', status: 'open', closedAt: '', owner: { uid: 'A', name: 'Ann', status: 'accepted' } }], controls: [k('late', '2026-01-01'), k('slow', '2026-01-01', '2026-01-04T10:00:00Z'), k('good', '2026-01-03', '2026-01-02'), k('next', '2026-02-01'), k('none', '')] };
    const d = deliveryOf(plan, () => false, '2026-01-11', { uid: 'M', name: 'Mo' });
    assert.deepEqual(d.milestones, { total: 5, dated: 4, onTime: 1, doneLate: 1, late: 1, ahead: 1 }); assert.deepEqual(d.delays.map((x) => [x.id, x.days, x.done, x.uid]), [['late', 10, false, 'A'], ['F1', 6, false, 'A'], ['slow', 3, true, 'A']]);
});
