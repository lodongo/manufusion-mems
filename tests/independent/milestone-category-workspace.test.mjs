import test from 'node:test';
import assert from 'node:assert/strict';
import { fromGithub } from '../../backend/projectLists.ts';
import { categoryContents, categoryHasWbs, categoryLineAmount, categoryOrderShare, moveCategoryMilestone } from '../../src/org/prj/milestoneGroups.ts';
import { closedTouched, itemOn, marksInOrder, outsidePhase, ownMark, planDiff, readPlan, settlePlan } from '../../src/shared/projectPlan.ts';

const { lists } = fromGithub();
const work = (id, milestone, phase) => ({ id, milestone, name: `Activity ${id}`, days: 2, parts: [{ phase, start: '2027-01-01', end: '2027-01-02' }] });
function fixture() {
    const plan = readPlan({ phases: [{ id: 'F1', name: 'Phase 1', start: '2027-01-01', end: '2027-06-30' }, { id: 'F2', name: 'Phase 2', start: '2027-07-01', end: '2027-12-31' }], controls: [
        { id: 'K1', phase: 'F1', category: 'K03', code: 'K03-03', name: 'RFP sent' },
        { id: 'K2', phase: 'F1', category: 'K06', code: 'K06-05', name: 'Invoice received' },
        { id: 'K3', phase: 'F1', category: 'K03', code: 'K03-04', name: 'Offers received' },
        { id: 'K4', phase: 'F2', category: 'K03', code: 'K03-02', name: 'Requirement approved' },
    ], activities: [work('T-001', 'K1', 'F1'), work('T-002', 'K2', 'F1'), work('T-003', 'K3', 'F1'), work('T-004', 'K4', 'F2')], costs: [], items: [] });
    const cost = (id) => plan.costs.find((c) => c.activity === id);
    return readPlan({ ...plan, items: [{ id: 'I1', kind: 'service', name: 'Shared installation', price: 100.01, parts: [{ phase: 'F1', qty: 1 }], split: [{ on: cost('T-001').id, pct: 40 }, { on: cost('T-002').id, pct: 60 }] }] });
}

test('rearranging a category stays in the phase and leaves other category slots and links intact', () => {
    const p = fixture(), before = structuredClone(p), n = moveCategoryMilestone(p, lists.controls, 'K03', 'F1', 0, 1);
    assert.deepEqual(marksInOrder(n).map((m) => m.id), ['K3', 'K2', 'K1', 'K4']);
    assert.deepEqual(n.controls.map((m) => m.phase), p.controls.map((m) => m.phase));
    assert.deepEqual(n.activities, p.activities); assert.deepEqual(n.items, p.items); assert.deepEqual(p, before);
    assert.equal(moveCategoryMilestone(p, lists.controls, 'K03', 'F1', 0, 8), p);
    assert.match(planDiff(p, n).join('. '), /New order of milestones/);
});

test('category views include only their milestones, activities and share of a shared line', () => {
    const p = fixture(), sourcing = categoryContents(p, lists.controls, 'K03', 'F1'), other = categoryContents(p, lists.controls, 'K06', 'F1'), across = categoryContents(p, lists.controls, 'K03');
    assert.deepEqual(sourcing.milestones.map((m) => m.id), ['K1', 'K3']);
    assert.deepEqual(sourcing.activities.map((a) => a.id), ['T-001', 'T-003']);
    assert.deepEqual(across.milestones.map((m) => m.id), ['K1', 'K3', 'K4']);
    assert.deepEqual(sourcing.lines.map((i) => i.id), ['I1']);
    const i = p.items[0], first = p.costs.find((c) => c.activity === 'T-001'), second = p.costs.find((c) => c.activity === 'T-002');
    assert.equal(categoryLineAmount(i, sourcing.costs), itemOn(i, first.id));
    assert.equal(categoryLineAmount(i, other.costs), itemOn(i, second.id));
    assert.equal(Math.round((categoryLineAmount(i, sourcing.costs) + categoryLineAmount(i, other.costs)) * 100), 10001);
    assert.equal(categoryContents(p, lists.controls, 'K03', 'F2').lines.length, 0);
});

test('purchase order lines match the exact project, category and allocated phase', () => {
    const p = fixture(), one = categoryContents(p, lists.controls, 'K03', 'F1'), two = categoryContents(p, lists.controls, 'K03', 'F2');
    const a = p.costs.find((c) => c.activity === 'T-001'), b = p.costs.find((c) => c.activity === 'T-002'), c = p.costs.find((c) => c.activity === 'T-004');
    const inv = { id: 'PROJECT1', shares: [{ wbs: a.wbs, phase: 'F1', pct: 25 }, { wbs: b.wbs, phase: 'F1', pct: 40 }, { wbs: c.wbs, phase: 'F2', pct: 35 }] };
    assert.equal(categoryOrderShare(p, one.costs, 'PROJECT1', inv, 'F1'), 25);
    assert.equal(categoryOrderShare(p, two.costs, 'PROJECT1', inv, 'F2'), 35);
    assert.equal(categoryOrderShare(p, one.costs, 'OTHER_PROJECT', inv, 'F1'), 0);
    assert.equal(categoryOrderShare(p, one.costs, 'PROJECT1', { id: 'PROJECT1', wbs: a.wbs, phase: 'F2' }, 'F1'), 0);
    assert.equal(categoryOrderShare(p, one.costs, 'PROJECT1', { id: 'PROJECT1', wbs: `${a.wbs}.1`, phase: 'F1' }, 'F1'), 100);
    assert.equal(categoryHasWbs(p, one.costs, b.wbs, 'F1', 'F1'), false);
    assert.equal(categoryOrderShare(p, one.costs, 'PROJECT1', { id: 'PROJECT1', shares: [null, { wbs: null, pct: 100 }] }, 'F1'), 0);
});

test('own milestones can be categorized, validated, preserved and audited', () => {
    const base = fixture(), mark = ownMark('Site handover', 'F1', 'K5', 'K03'), next = readPlan({ ...base, controls: [...base.controls, mark] });
    settlePlan(lists, next, base); assert.equal(readPlan(next).controls.find((k) => k.id === 'K5').category, 'K03');
    const changed = readPlan({ ...next, controls: next.controls.map((k) => k.id === 'K5' ? { ...k, category: 'K06' } : k) });
    settlePlan(lists, changed, next); assert.match(planDiff(next, changed).join('. '), /category from K03 to K06/);
    const invalid = readPlan({ ...base, controls: [...base.controls, ownMark('Own milestone', 'F1', 'K5', 'K03-03')] });
    assert.throws(() => settlePlan(lists, invalid, base), /active milestone category/);
    const disabledLists = { ...lists, controls: lists.controls.map((e) => e.code === 'K03' ? { ...e, active: false } : e) };
    assert.throws(() => settlePlan(disabledLists, readPlan({ ...base, controls: [...base.controls, ownMark('Own milestone', 'F1', 'K5', 'K03')] }), base), /active milestone category/);
    assert.doesNotThrow(() => settlePlan(disabledLists, readPlan(next), next));
    const closed = readPlan({ ...next, phases: next.phases.map((f) => f.id === 'F1' ? { ...f, status: 'closed' } : f) });
    const attempted = readPlan({ ...closed, controls: closed.controls.map((k) => k.id === 'K5' ? { ...k, category: 'K06' } : k) });
    assert.match(closedTouched(closed, attempted), /closed/);
    assert.match(outsidePhase(next, changed, 'F2'), /one phase/);
});
