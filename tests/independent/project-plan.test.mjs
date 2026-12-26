import test from 'node:test';
import assert from 'node:assert/strict';
import { readPlan, sharePct, settleCost, unplaced, movePhase, moveOpen, planGaps, suggestYears, days, addDays, changeOf, milestoneProgress, phaseMoney, planTotal } from '../../src/shared/projectPlan.ts';

const owner = { uid: 'A', name: 'A', status: 'accepted', manager: { uids: [], title: '', status: 'accepted', byName: '', at: '' } };
const phase = (id, start, end) => ({ id, reason: 'R01-01', name: 'Phase ' + id, start, end, owner, status: 'open' });
const part = (ph, pct, amount, start, end, progress = 0) => ({ phase: ph, pct, amount, start, end, weight: null, progress });
const make = () => readPlan({
    phases: [phase('F1', '2027-01-01', '2027-06-30'), phase('F2', '2027-07-01', '2027-12-31')],
    costs: [
        { id: 'M1', wbs: '1', category: 'C05', code: 'C05-01', name: 'Site work', total: 100, how: 'pct', parts: [part('F1', 33.33, 0, '2027-01-01', '2027-06-30'), part('F2', 66.67, 0, '2027-07-01', '2027-12-31')] },
        { id: 'M2', wbs: '2', category: 'C06', code: 'C06-01', name: 'Machines', total: 900, how: 'amount', parts: [part('F1', 0, 900, '2027-02-01', '2027-03-31')] },
        { id: 'M3', wbs: '3', category: 'C07', code: 'C07-01', name: 'Finished', total: 50, how: 'amount', parts: [part('F1', 0, 50, '2027-01-05', '2027-01-20', 100)] },
    ], controls: [], activities: [], items: [],
});

test('percentages always share the whole amount, to the last cent', () => {
    for (const [t, p] of [[100, [33.33, 33.33, 33.34]], [0.05, [50, 50]], [1234567.89, [10, 20, 70]]]) assert.equal(Math.round(sharePct(t, p).reduce((a, b) => a + b, 0) * 100) / 100, t);
});
test('a changed total keeps percentages, and typed amounts must be placed again', () => {
    const p = make(), a = settleCost({ ...p.costs[0], total: 200 }); assert.equal(unplaced(a), 0); assert.equal(Math.round(a.parts.reduce((s, x) => s + x.amount, 0) * 100) / 100, 200);
    const b = settleCost({ ...p.costs[1], total: 1000 }); assert.equal(unplaced(b), 100); assert.ok(planGaps({ ...p, costs: [a, b] }, { startMonth: 1 }).length > 0);
});
test('moving a phase moves its open work by the same days and leaves finished work', () => {
    const p = make(), m = movePhase(p, 'F1', addDays('2027-01-01', 10), addDays('2027-06-30', 10)); assert.equal(m.delta, 10);
    assert.equal(m.plan.costs[1].parts[0].start, '2027-02-11'); assert.equal(m.plan.costs[2].parts[0].start, '2027-01-05'); assert.equal(m.plan.phases[1].start, '2027-07-01');
});
test('open work moves to another phase with the money not used yet', () => {
    const p = make(), n = moveOpen(p, 'F1', 'F2', (id) => (id === 'M2' ? 300 : 0)), at = (id, ph) => n.costs.find((c) => c.id === id).parts.find((x) => x.phase === ph);
    assert.equal(planTotal(n), planTotal(p)); assert.equal(at('M2', 'F1').amount, 300); assert.equal(at('M2', 'F2').amount, 600); assert.equal(at('M1', 'F1'), undefined); assert.equal(at('M1', 'F2').amount, 100); assert.equal(at('M3', 'F1').amount, 50); assert.equal(at('M3', 'F2'), undefined);
    for (const c of n.costs) { assert.equal(unplaced(c), 0); for (const q of c.parts) { const f = n.phases.find((x) => x.id === q.phase); if (q.phase === 'F2') assert.ok(q.start >= f.start && q.end <= f.end); } }
    assert.equal(milestoneProgress(n, n.costs[2], 'F1'), 100);
});
test('a phase over two budget years shares its money by days', () => {
    const p = make(); p.phases[0].end = '2028-06-30'; p.costs[1].parts[0].end = '2028-06-30'; const y = suggestYears(p, p.phases[0], 1); assert.deepEqual(Object.keys(y), ['2027', '2028']); assert.equal(Math.round(Object.values(y).reduce((a, b) => a + b, 0) * 100) / 100, phaseMoney(p, 'F1')); assert.equal(days('2027-01-01', '2027-12-31'), 365);
});
test('more money than approved needs the chart of authority; new dates need the sponsor', () => {
    const p = make(), more = make(); more.costs[1] = settleCost({ ...more.costs[1], total: 1900, parts: [{ ...more.costs[1].parts[0], amount: 1900 }] });
    const c = changeOf(p, more, 1050); assert.equal(c.level, 'authority'); assert.equal(c.over, 1000);
    assert.equal(changeOf(p, movePhase(p, 'F1', '2027-01-11', '2027-07-10').plan, 5000).level, 'sponsor');
});
