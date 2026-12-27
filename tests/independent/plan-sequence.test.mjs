import test from 'node:test';
import assert from 'node:assert/strict';
import { itemOn, planGaps, readPlan, rollUp, scheduled, waitsFor } from '../../src/shared/projectPlan.ts';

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
