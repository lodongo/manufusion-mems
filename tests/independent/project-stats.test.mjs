import test from 'node:test';
import assert from 'node:assert/strict';
import { readPlan } from '../../src/shared/projectPlan.ts';
import { STAGES, coreOf, stageOf, statsOf } from '../../src/shared/projectStats.ts';

const T = '2026-06-30', ctl = (id, more = {}) => ({ id, phase: 'F1', category: 'C', code: '', name: id, step: '', check: '', date: '', must: true, done: null, ...more }), act = (id, milestone, progress, end = '2026-01-10') => ({ id, milestone, name: id, parts: [{ phase: 'F1', start: '2026-01-01', end, amount: 0, progress }] });
const plan = (controls, activities = []) => readPlan({ phases: [{ id: 'F1', name: 'Phase', start: '2026-01-01', end: '2026-12-31' }], controls, activities });
test('completion follows the core milestones: decided, bought or worked', () => {
    const p = plan([ctl('K1', { check: 'initiation', date: '2026-02-01', done: { at: '2026-02-01', byName: 'A', note: '' } }), ctl('K2', { step: 'po', date: '2026-05-01' }), ctl('K3', { date: '2026-09-01' }), ctl('K4', { check: 'closeout', date: '2027-01-15' }), ctl('K9', { must: false })], [act('T-001', 'K3', 50), act('T-002', 'K4', 100), act('T-003', 'K9', 100)]);
    const c = coreOf(p, () => false, T); assert.deepEqual([c.total, c.done, c.percent, c.dueYear, c.doneYear, c.late, c.next.name], [4, 1, 62, 3, 1, 1, 'K2'], 'a check with all its work done still waits for its decision');
    assert.deepEqual([coreOf(p, () => true, T).done, coreOf(p, () => true, T).late], [2, 0]);
    assert.deepEqual([coreOf(plan([ctl('K1', { must: false }), ctl('K2', { must: false })], [act('T-001', 'K1', 100)]), () => false, T).percent, coreOf(plan([]), () => false, T).percent], [50, 0], 'without marked milestones all of them count');
});
test('four stages, the year and the costs of the projects', () => {
    assert.deepEqual([0, 24, 25, 49, 50, 74, 75, 100].map(stageOf), [0, 0, 1, 1, 2, 2, 3, 3]); assert.equal(STAGES.length, 4);
    const f = (id, more = {}) => ({ id, name: id, status: 'active', test: false, nodeName: '', manager: '', currency: 'KES', start: '2026-01-05', finish: '2026-12-01', closedAt: '', working: 100, committed: 40, actual: 10, pendingApprovals: 0, core: { total: 4, done: 1, percent: 30, dueYear: 2, doneYear: 1, late: 0, next: null }, scopes: { count: 2, toConfirm: 1, initial: 80, current: 90, proposed: 15, rejected: 20 }, ...more });
    const s = statsOf([f('A'), f('B', { status: 'closed', closedAt: '2026-05-01', finish: '2027-02-01' }), f('C', { committed: 130, finish: '2026-03-01' }), f('D', { status: 'cancelled' })], T);
    assert.deepEqual([s.projects, s.live.length, s.closed.length, s.average, s.finishing.length, s.closedYear.length], [3, 2, 1, 53, 3, 1]); assert.deepEqual(s.stages.map((x) => x.list.map((y) => y.id)), [[], ['A', 'C'], [], ['B']]);
    assert.deepEqual([s.milestones.due, s.milestones.done, s.milestones.rate, s.late.map((x) => x.id), s.over.map((x) => x.id)], [6, 3, 50, ['C'], ['C']]); assert.deepEqual([s.cost.working, s.cost.initial, s.cost.current, s.cost.proposed, s.cost.rejected, s.cost.used, s.cost.left], [300, 240, 270, 45, 60, 70, 90]);
    assert.deepEqual([statsOf([], T).average, statsOf([], T).milestones.rate, statsOf([], T).cost.used], [null, null, null]);
});
