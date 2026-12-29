import test from 'node:test';
import assert from 'node:assert/strict';
import { fromGithub } from '../../backend/projectLists.ts';
import { settlePlan } from '../../src/shared/projectPlan.ts';
import { mapTo, marksInOrder, moveMark, moveWork, ownMark, planDiff, planGaps, planNotes, readPlan, removePhase, removeWork, rollUp, scheduled, unmap, waitsFor } from '../../src/shared/projectPlan.ts';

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
test('an activity waits in the list without a milestone, and goes in and out of a phase with its milestone', () => {
    const p = make(), a = { id: 'T-009', days: 4, overlap: false, milestone: '', code: '', name: 'Survey', note: '', owner: null, after: [], parts: [] }, n = readPlan(rollUp(scheduled({ ...p, activities: [...p.activities, a] }))), at = (x) => x.activities.find((y) => y.id === 'T-009');
    assert.deepEqual([at(n).milestone, at(n).parts, at(n).days], ['', [], 4]); assert.ok(!planGaps(n, { startMonth: 1 }).some((g) => /Survey/.test(g))); assert.ok(planNotes(n).some((g) => /not in a milestone/.test(g)));
    const m = rollUp(scheduled({ ...n, activities: n.activities.map((x) => (x.id === 'T-009' ? mapTo(n, x, 'K2') : x)) })); assert.deepEqual([at(m).parts[0].phase, at(m).parts[0].start, at(m).parts[0].end], ['F1', '2027-03-16', '2027-03-19']);
    const o = rollUp(scheduled(unmap(m, 'K2'))); assert.deepEqual([o.controls.map((k) => k.id), at(o).milestone, at(o).parts], [['K1'], '', []]);
});
test('an entry takes the place, and so the phase or milestone, of the one it is moved to', () => {
    const p = readPlan({ ...make(), phases: [{ id: 'F1', name: 'Phase 1', start: '2027-03-01', end: '2027-03-31', owner }, { id: 'F2', name: 'Phase 2', start: '2027-04-01', end: '2027-04-30', owner }], controls: [{ id: 'K1', phase: 'F1', code: 'K01-01', name: 'First' }, { id: 'K2', phase: 'F1', code: 'K01-02', name: 'Second' }, { id: 'K3', phase: 'F2', code: 'K01-03', name: 'Third' }] }), free = () => '';
    const m = moveMark(p, 0, 2, free); assert.deepEqual([marksInOrder(m).map((k) => k.id + k.phase), m.activities.map((a) => a.parts[0].phase)], [['K2F1', 'K3F2', 'K1F2'], ['F2', 'F2', 'F1']]);
    assert.equal(moveMark(p, 0, 2, (kind) => (kind === 'mark' ? 'started' : '')), 'started'); assert.deepEqual(marksInOrder(moveMark(p, 1, 0, () => '')).map((k) => k.id), ['K2', 'K1', 'K3']);
    const w = moveWork(p, 0, 2, free); assert.deepEqual(w.activities.map((a) => a.id + a.milestone), ['T-002K1', 'T-003K2', 'T-001K2']);
});
test('removing keeps what was below it, and the history says what was done', () => {
    const F2 = { id: 'F2', name: 'Phase 2', start: '2027-04-01', end: '2027-04-30', owner }, base = make(), mark = (id, name) => ({ id, phase: 'F1', scope: 'I1', code: '', name, days: 5 });
    const n = readPlan({ ...base, form: 2, phases: [...base.phases, F2], controls: [...base.controls, mark('K10', 'Delivered'), mark('K11', 'Tested')], activities: [...base.activities, act('T-010', 'K10', 4)], items: [{ id: 'I1', kind: 'service', name: 'Cabling', price: 100, parts: [{ phase: 'F1', qty: 2 }], shares: { '*': { K10: 25, K11: 75 } } }] });
    assert.deepEqual(n.costs.map((c) => c.total), [50, 150]); const w = readPlan(rollUp(removeWork(n, 'T-001'))); assert.deepEqual([w.activities.length, w.activities.find((a) => a.id === 'T-003').after, w.costs.map((c) => c.total)], [3, [], [50, 150]]);
    const f = readPlan(rollUp(removePhase(n, 'F1'))); assert.deepEqual([f.phases.map((x) => x.id), f.controls.map((k) => k.id + k.phase), f.costs.map((c) => c.total), f.activities.find((a) => a.id === 'T-010').milestone], [['F2'], ['K10F2', 'K11F2'], [50, 150], 'K10']); assert.equal(removePhase(f, 'F2'), f);
    assert.deepEqual(planDiff(n, n), []); const said = planDiff(n, f).join('. '); for (const x of [/Removed phase Phase 1/, /First/]) assert.match(said, x);
    assert.match(planDiff(n, w).join('. '), /Removed activity Work T-001/); assert.match(planDiff(n, readPlan({ ...n, items: [{ ...n.items[0], price: 150 }] })).join(), /price from 100 to 150/);
});
test('an own milestone needs only a name; milestones the sponsor closes keep the name of the list', () => {
    const { lists } = fromGithub(), e = lists.controls.find((x) => x.category && x.attrs?.check), base = { ...make(), costs: [], activities: [] }, p = readPlan({ ...base, controls: [ownMark('Site ready', 'F1', 'K1'), { id: 'K2', phase: 'F1', code: e.code, name: 'Renamed' }] });
    settlePlan(lists, p, { ...p, controls: [] }); assert.deepEqual(p.controls.map((k) => k.name), ['Site ready', e.name]); assert.throws(() => settlePlan(lists, readPlan({ ...base, controls: [ownMark('x', 'F1', 'K1')] }), p), /name/);
});
