import test from 'node:test';
import assert from 'node:assert/strict';
import { attached, itemOn, leftOf, linked, mapTo, planGaps, planNotes, readPlan, rollUp, scheduled, unmap, waitsFor } from '../../src/shared/projectPlan.ts';

const owner = { uid: 'A', name: 'A', status: 'accepted', manager: { uids: [], title: '', status: 'accepted', byName: '', at: '' } };
const act = (id, milestone, d, more = {}) => ({ id, milestone, name: 'Work ' + id, days: d, parts: [{ phase: 'F1', start: '2027-01-01', end: '2027-01-02' }], after: [], ...more });
const make = () => readPlan({ sequenced: true, phases: [{ id: 'F1', name: 'Phase 1', start: '2027-03-01', end: '2027-03-31', owner }],
    controls: [{ id: 'K1', phase: 'F1', code: 'K01-01', name: 'First' }, { id: 'K2', phase: 'F1', code: 'K01-02', name: 'Second' }], costs: [],
    activities: [act('T-001', 'K1', 5), act('T-002', 'K1', 3, { overlap: true }), act('T-003', 'K2', 10, { after: ['T-001'] })], items: [] });
const spans = (p) => p.activities.map((a) => [a.parts[0].start, a.parts[0].end]);

test('the first activity starts with the phase and the rest follow the sequence, unless they may overlap', () => {
    const p = scheduled(make());
    assert.deepEqual(spans(p), [['2027-03-01', '2027-03-05'], ['2027-03-01', '2027-03-03'], ['2027-03-06', '2027-03-15']]);
    assert.equal(p.phases[0].end, '2027-03-15'); assert.deepEqual(p.controls.map((k) => k.date), ['2027-03-05', '2027-03-15']);
    const turned = make(); turned.controls.reverse(); assert.deepEqual(spans(scheduled(turned))[0], ['2027-03-11', '2027-03-15']);
    assert.ok(waitsFor(p, 'T-003', 'T-001') && !waitsFor(p, 'T-001', 'T-003'));
    const full = rollUp(p); assert.deepEqual(readPlan(full), full);
});
test('a purchase line is carried by activities in shares that add up to the cent', () => {
    const p = make(), [a, b] = p.costs, line = { id: 'I1', kind: 'service', name: 'Cabling', price: 100.01, parts: [{ phase: 'F1', qty: 1 }], milestone: a.id, split: [{ on: a.id, pct: 33.33 }, { on: b.id, pct: 66.67 }] };
    const n = readPlan({ ...p, items: [line] });
    assert.deepEqual([n.costs[0].total, n.costs[1].total, itemOn(n.items[0], a.id) + itemOn(n.items[0], b.id)], [33.33, 66.68, 100.01]);
    assert.equal(n.items[0].milestone, b.id);
    const part = rollUp({ ...n, items: [{ ...n.items[0], split: [{ on: a.id, pct: 40 }] }] });
    assert.equal(part.costs[0].total, 40); assert.ok(planGaps(part, { startMonth: 1 }).some((g) => /100% in all/.test(g)));
});
test('a line is linked by amount and percentage together, and an amount stays when the price changes', () => {
    const p = make(), [a, b] = p.costs, line = { id: 'I1', kind: 'service', name: 'Cabling', price: 100.01, parts: [{ phase: 'F1', qty: 1 }], split: [{ on: a.id, pct: 0, amount: 30 }, { on: b.id, pct: 70 }] };
    const n = readPlan({ ...p, items: [line] }), i = n.items[0];
    assert.deepEqual([n.costs[0].total, n.costs[1].total, linked(i)], [30, 70.01, true]); const saved = readPlan(n); assert.deepEqual(saved, n);
    const dear = rollUp({ ...n, items: [{ ...i, price: 200 }] }); assert.deepEqual([dear.costs[0].total, leftOf(dear.items[0]), linked(dear.items[0]), attached(dear.items[0])], [30, 30, false, 85]);
    assert.ok(leftOf({ ...i, split: [{ on: a.id, pct: 0, amount: 150 }] }) < 0);
});
test('an activity waits in the list without a milestone, and goes in and out of a phase with its milestone', () => {
    const p = make(), a = { id: 'T-009', days: 4, overlap: false, milestone: '', code: '', name: 'Survey', note: '', owner: null, after: [], parts: [] }, n = readPlan(rollUp(scheduled({ ...p, activities: [...p.activities, a] }))), at = (x) => x.activities.find((y) => y.id === 'T-009');
    assert.deepEqual([at(n).milestone, at(n).parts, at(n).days], ['', [], 4]); assert.ok(!planGaps(n, { startMonth: 1 }).some((g) => /Survey/.test(g))); assert.ok(planNotes(n).some((g) => /not in a milestone/.test(g)));
    const cost = n.costs.find((c) => c.activity === 'T-009').id, paid = readPlan({ ...n, items: [{ id: 'I1', kind: 'service', name: 'Survey work', price: 10, parts: [{ phase: 'F1', qty: 1 }], split: [{ on: cost, pct: 100 }] }] }); assert.ok(planGaps(paid, { startMonth: 1 }).some((g) => /Survey: a milestone/.test(g)), 'cost needs a phase');
    const m = rollUp(scheduled({ ...n, activities: n.activities.map((x) => (x.id === 'T-009' ? mapTo(n, x, 'K2') : x)) })); assert.deepEqual([at(m).parts[0].phase, at(m).parts[0].start, at(m).parts[0].end], ['F1', '2027-03-16', '2027-03-19']);
    const o = rollUp(scheduled(unmap(m, 'K2'))); assert.deepEqual([o.controls.map((k) => k.id), at(o).milestone, at(o).parts], [['K1'], '', []]);
});
