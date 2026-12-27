import test from 'node:test';
import assert from 'node:assert/strict';
import { readPlan, sharePct, settleCost, unplaced, movePhase, moveOpen, planGaps, suggestYears, days, addDays, changeOf, milestoneProgress, phaseMoney, planTotal, starterPlan, settlePlan } from '../../src/shared/projectPlan.ts';
import { fromGithub } from '../../backend/projectLists.ts';

const owner = { uid: 'A', name: 'A', status: 'accepted', manager: { uids: [], title: '', status: 'accepted', byName: '', at: '' } };
const phase = (id, start, end) => ({ id, name: 'Phase ' + id, start, end, owner, status: 'open' });
const part = (ph, pct, amount, start, end, progress = 0) => ({ phase: ph, pct, amount, start, end, weight: null, progress });
const make = () => readPlan({
    phases: [phase('F1', '2027-01-01', '2027-06-30'), phase('F2', '2027-07-01', '2027-12-31')],
    costs: [
        { id: 'M1', wbs: '1', category: 'C05', code: 'C05-01', name: 'Site work', total: 100, how: 'pct', parts: [part('F1', 100, 0, '2027-01-01', '2027-06-30')] },
        { id: 'M2', wbs: '2', category: 'C06', code: 'C06-01', name: 'Machines', total: 900, how: 'amount', parts: [part('F1', 0, 900, '2027-02-01', '2027-03-31')] },
        { id: 'M3', wbs: '3', category: 'C07', code: 'C07-01', name: 'Finished', total: 50, how: 'amount', parts: [part('F1', 0, 50, '2027-01-05', '2027-01-20', 100)] },
    ], controls: [], activities: [], items: [],
});

test('percentages always share the whole amount, to the last cent', () => {
    for (const [t, p] of [[100, [33.33, 33.33, 33.34]], [0.05, [50, 50]], [1234567.89, [10, 20, 70]]]) assert.equal(Math.round(sharePct(t, p).reduce((a, b) => a + b, 0) * 100) / 100, t);
});
test('a changed total keeps percentages, and typed amounts must be placed again', () => {
    const p = make(), a = settleCost({ ...p.costs[0], total: 200 }); assert.equal(unplaced(a), 0); assert.equal(Math.round(a.parts.reduce((s, x) => s + x.amount, 0) * 100) / 100, 200);
    const b = settleCost({ ...p.costs[1], how: 'amount', total: 1000 }); assert.equal(unplaced(b), 100); assert.ok(planGaps({ ...p, costs: [a, b] }, { startMonth: 1 }).length > 0);
});
test('moving a phase moves its open work by the same days and leaves finished work', () => {
    const p = make(), m = movePhase(p, 'F1', addDays('2027-01-01', 10), addDays('2027-06-30', 10)); assert.equal(m.delta, 10);
    assert.equal(m.plan.costs[1].parts[0].start, '2027-02-11'); assert.equal(m.plan.costs[2].parts[0].start, '2027-01-05'); assert.equal(m.plan.phases[1].start, '2027-07-01');
});
test('open work moves to another phase; an activity with money used stays with its purchases', () => {
    const p = make(), n = moveOpen(p, 'F1', 'F2', (id) => (id === 'M2' ? 300 : 0)), one = (id) => { const c = n.costs.find((x) => x.id === id); assert.equal(c.parts.length, 1); return [c.parts[0].phase, c.total]; };
    assert.equal(planTotal(n), planTotal(p)); assert.deepEqual([one('M1'), one('M2'), one('M3')], [['F2', 100], ['F1', 900], ['F1', 50]]);
    for (const c of n.costs) { assert.equal(unplaced(c), 0); const q = c.parts[0], f = n.phases.find((x) => x.id === q.phase); if (q.phase === 'F2') assert.ok(q.start >= f.start && q.end <= f.end); }
    assert.equal(milestoneProgress(n, n.costs[2], 'F1'), 100);
});
test('a milestone that carried money becomes an activity; money comes only from purchase lines', () => {
    const p = make();
    assert.deepEqual(p.activities.map((a) => a.name), ['Site work', 'Machines', 'Finished']); assert.deepEqual(p.costs.map((c) => [c.id, c.total]), [['M1', 100], ['M2', 900], ['M3', 50]]);
    assert.deepEqual(p.items.map((i) => [i.milestone, i.price, /not yet itemised/.test(i.name)]), [['M1', 100, true], ['M2', 900, true], ['M3', 50, true]]);
    assert.deepEqual(readPlan(p), p);
    const more = readPlan({ ...p, items: [...p.items, { ...p.items[0], id: 'I9', price: 25 }] }); assert.equal(more.costs[0].total, 125);
    assert.equal(readPlan({ ...p, costs: [{ ...p.costs[0], total: 5000 }, ...p.costs.slice(1)] }).costs[0].total, 100);
});
test('the first plan has a milestone in each phase, and names and money add up', () => {
    const { lists } = fromGithub(), rough = [{ name: 'Phase 1', start: '2027-01-01', finish: '2027-06-30', pct: 33.33 }, { name: 'Phase 2', start: '2027-07-01', finish: '2027-12-31', pct: 66.67 }];
    const n = starterPlan({ lists, lines: [{ code: 'S', label: 'Machines', part: 'SL1', amount: 1000.01, note: '' }], rough, start: '2027-01-01', finish: '2027-12-31', name: 'Line', checks: [], must: [] });
    assert.deepEqual([n.phases.map((f) => f.name), n.costs.map((c) => c.parts.map((q) => q.phase)), planTotal(n), n.items.map((i) => i.parts.length)], [['Phase 1', 'Phase 2'], [['F1'], ['F2']], 1000.01, [1, 1]]);
    assert.ok(!('reasons' in lists)); assert.throws(() => settlePlan(lists, { ...n, costs: [{ ...n.costs[0], parts: [n.costs[0].parts[0], n.costs[1].parts[0]] }] }, n), /belongs to one phase/);
});
test('a phase over two budget years shares its money by days', () => {
    const p = make(); p.phases[0].end = '2028-06-30'; p.costs[1].parts[0].end = '2028-06-30'; const y = suggestYears(p, p.phases[0], 1); assert.deepEqual(Object.keys(y), ['2027', '2028']); assert.equal(Math.round(Object.values(y).reduce((a, b) => a + b, 0) * 100) / 100, phaseMoney(p, 'F1')); assert.equal(days('2027-01-01', '2027-12-31'), 365);
});
test('more money than approved needs the chart of authority; new dates need the sponsor', () => {
    const p = make(), more = make(); more.costs[1] = settleCost({ ...more.costs[1], total: 1900, parts: [{ ...more.costs[1].parts[0], amount: 1900 }] });
    const c = changeOf(p, more, 1050); assert.equal(c.level, 'authority'); assert.equal(c.over, 1000);
    assert.equal(changeOf(p, movePhase(p, 'F1', '2027-01-11', '2027-07-10').plan, 5000).level, 'sponsor');
});

test('an item split by percentage pays each phase its part, to the cent', async () => {
    const { byPhase, sharesOf } = await import('../../src/shared/projectIdeas.ts');
    const item = { alloc: 'percent', shares: [{ wbs: '1', phase: 'F1', pct: 33.33 }, { wbs: '2', phase: 'F2', pct: 66.67 }], wbs: '1', phase: 'F1' };
    const out = byPhase([{ budget: 100.01, shares: sharesOf(item, {}) }], (l) => l.budget);
    assert.deepEqual(out.map((x) => [x.phase, x.amount]), [['F1', 33.33], ['F2', 66.68]]);
    assert.deepEqual(sharesOf({ ...item, alloc: 'line' }, { wbs: '2', phase: 'F2' }), [{ wbs: '2', phase: 'F2', pct: 100 }]);
});
