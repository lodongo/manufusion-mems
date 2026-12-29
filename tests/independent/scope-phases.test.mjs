import test from 'node:test';
import assert from 'node:assert/strict';
import { marksOf, planGaps, purchaseShares, readPlan, rollUp, scopePurchases, settlePlan, itemMoney } from '../../src/shared/projectPlan.ts';
import { blankScopeLine, laborGap, lineTotal, scopeLineMoney, suggestShares, withoutTarget } from '../../src/shared/projectScopes.ts';
import { joinCopies, phaseSplit, purchaseParts, spreadMark, spreadScope } from '../../src/shared/scopePhases.ts';
import { placeAll, placeGap, scopeCostIncreased, withScopeWork } from '../../src/shared/scopeControl.ts';
import { fromGithub } from '../../backend/projectLists.ts';

const owner = { uid: 'A', name: 'A', status: 'accepted', manager: { uids: [], title: '', status: 'accepted', byName: '', at: '' } };
const phase = (id, start, end) => ({ id, name: 'Phase ' + id.slice(1), start, end, owner });
const mark = (id, over) => ({ id, phase: 'F1', scope: 'I1', code: '', name: 'Mark ' + id, ...over });
const line = (kind, id, more = {}) => ({ ...blankScopeLine(kind, id), name: kind + ' ' + id, category: 'C', subcategory: 'S', unitPrice: 100, taxes: [], ...more });
const make = (lines, more = {}) => readPlan({ form: 2, sequenced: true, phases: [phase('F1', '2027-01-01', '2027-06-30'), phase('F2', '2027-07-01', '2027-12-31'), phase('F3', '2028-01-01', '2028-06-30')], controls: [mark('K1', { at: 'po_ok', name: 'Ordered' }), mark('K2', { at: 'delivered', name: 'Delivered' })],
    items: [{ id: 'I1', kind: 'asset', name: 'Filler', price: 0, owner: { uid: 'A', name: 'A' }, phases: ['F1'], parts: [{ phase: 'F1', qty: 1 }], shares: { '*': { K1: 20, K2: 80 } }, scope: { estimate: 'detailed', lines }, ...more }] });
const item = (p) => p.items[0], names = (p) => marksOf(p, 'I1').map((k) => k.name);

test('people multiply the hours, and an old labor line keeps its cost and its form', () => {
    const l = line('labor', 'L2', { parentId: 'L1', mode: 'hours', baseRate: 10, normalHours: 100, overtimeHours: 10, overtimeFactor: 1.5 }); assert.equal(scopeLineMoney(l, [l]), 1150); assert.equal(scopeLineMoney({ ...l, people: 4 }, [l]), 4600);
    const p = make([line('asset', 'L1'), line('labor', 'L2', { parentId: 'L1', parts: [{ ...l, id: 'C1', specialization: 'Fitter', people: 4 }, { ...l, id: 'C2', specialization: 'Welder' }] })]), parts = item(p).scope.lines[1].parts; assert.deepEqual(parts.map((x) => x.people), [4, undefined]); assert.equal('people' in parts[1], false);
    const more = structuredClone(item(p)); more.scope.lines[1].parts[1].people = 2; assert.equal(scopeCostIncreased(item(p), more), true, 'more people is a higher cost'); assert.match(scopePurchases(item(p))[0].note, /4 people, Fitter \(100 normal, 10 overtime, 0 double overtime hours each\)/);
});
test('one labor line serves several items: each takes its part, to the cent', () => {
    const lines = [line('asset', 'L1', { unitPrice: 300 }), line('service', 'L2', { unitPrice: 100 }), line('labor', 'L3', { mode: 'fixed', unitPrice: 100.01, serves: [{ id: 'L1', pct: 33.33 }, { id: 'L2', pct: 66.67 }] })], p = make(lines), l = item(p).scope.lines;
    assert.deepEqual(suggestShares(['L1', 'L2'], l), [{ id: 'L1', pct: 75 }, { id: 'L2', pct: 25 }]); assert.deepEqual(scopePurchases(item(p)).map((x) => x.budget), [333.33, 166.68]); assert.equal(itemMoney(item(p)), 500.01); assert.equal(laborGap(l[2], l), '');
    assert.match(laborGap({ ...l[2], serves: [{ id: 'L1', pct: 30 }, { id: 'L2', pct: 60 }] }, l), /now 90%/); assert.match(laborGap({ ...l[2], serves: [{ id: 'L1', pct: 50 }, { id: 'L9', pct: 50 }] }, l), /choose/);
    assert.equal(withoutTarget(l[2], 'L1').parentId, 'L2'); assert.equal(withoutTarget(l[2], 'L1').serves, undefined); assert.equal(withoutTarget(withoutTarget(l[2], 'L1'), 'L2'), undefined);
    const { lists } = fromGithub(), broken = make([...lines.slice(0, 2), { ...lines[2], serves: [{ id: 'L1', pct: 30 }, { id: 'L2', pct: 60 }] }]); assert.throws(() => settlePlan(lists, broken, p), /100% in all/);
    // The labor follows its own milestones; the asset pays only its part of them.
    const q = make(lines, { shares: { '*': { K2: 100 }, L3: { K1: 100 } } }), s = purchaseShares(q, item(q), 'L1'); assert.equal(Math.round(s.find((x) => x.wbs === q.costs[0].wbs).pct * 100) / 100, 10); assert.equal(lineTotal(l[2], l), 100.01);
});
test('a milestone only stands in a phase its scope is in', () => {
    const { lists } = fromGithub(), p = make([line('asset', 'L1')]), bad = readPlan({ ...p, controls: p.controls.map((k) => (k.id === 'K2' ? { ...k, phase: 'F2' } : k)) }); assert.throws(() => settlePlan(lists, bad, p), /Add the scope to the phase first/); assert.doesNotThrow(() => settlePlan(lists, p, p));
    const { phases: _p, ...old } = item(bad); assert.deepEqual(item(readPlan({ ...bad, items: [old] })).phases, ['F1', 'F2'], 'a plan from before takes the phases of its milestones'); assert.ok(planGaps(readPlan({ ...p, controls: [], items: [{ ...item(p), phases: [] }] }), { startMonth: 1 }).some((g) => /at least one phase/.test(g)));
});
test('a milestone in several phases is there once for each, with the money as agreed and its work in each', () => {
    const p = withScopeWork(placeAll(make([line('asset', 'L1', { unitPrice: 1000 })]), 'I1'), ['I1']), before = p.activities.filter((a) => a.milestone === 'K2').length; assert.ok(before > 3);
    const s = rollUp(spreadMark(p, 'K2', { F1: 25, F2: 75 })); assert.deepEqual(names(s), ['Ordered', 'Delivered_Phase 1', 'Delivered_Phase 2']); assert.deepEqual(s.costs.map((c) => c.total), [200, 200, 600]); assert.deepEqual(phaseSplit(s, item(s)), { F1: 40, F2: 60 }); assert.deepEqual(readPlan(s), s);
    const two = marksOf(s, 'I1')[2]; assert.equal(s.activities.filter((a) => a.milestone === two.id).length, before); assert.equal(s.activities.filter((a) => /:(need|pr|po)/.test(a.auto)).length, 3, 'bought once'); const w = withScopeWork(s, ['I1']); assert.equal(w.activities.length, s.activities.length); assert.ok(w.activities.some((a) => /_Phase 2$/.test(a.name))); assert.equal(withScopeWork(w, ['I1']), w);
    assert.deepEqual(names(readPlan({ ...s, phases: s.phases.map((f) => (f.id === 'F2' ? { ...f, name: 'Next year' } : f)) })).at(-1), 'Delivered_Next year');
    const each = withScopeWork({ ...w, items: w.items.map((i) => ({ ...i, buy: 'each' })) }, ['I1']); assert.equal(each.activities.filter((a) => /:(need|pr|po)/.test(a.auto)).length, 6, 'bought phase by phase'); assert.equal(withScopeWork({ ...each, items: each.items.map((i) => ({ ...i, buy: 'once' })) }, ['I1']).activities.length, w.activities.length);
    const back = rollUp(spreadMark(w, 'K2', { F1: 100 })); assert.deepEqual([names(back), back.costs.map((c) => c.total), back.activities.length], [['Ordered', 'Delivered'], [200, 800], p.activities.length]); const joined = rollUp(joinCopies(w, 'F2', 'F1')); assert.deepEqual(joined.costs.map((c) => c.total), [200, 800]);
});
test('a scope in several phases asks for the ratio, and gives each phase a milestone that carries it', () => {
    const s = rollUp(spreadScope(make([line('asset', 'L1', { unitPrice: 1000 })]), 'I1', { F1: 30, F2: 50, F3: 20 })); assert.deepEqual([item(s).phases, phaseSplit(s, item(s)), names(s)], [['F1', 'F2', 'F3'], { F1: 30, F2: 50, F3: 20 }, ['Ordered', 'Delivered_Phase 1', 'Delivered_Phase 2', 'Delivered_Phase 3']]);
    assert.match(placeGap(s, item(s)), /choose the milestone of \d+ activities/); const placed = placeAll(s, 'I1', undefined); assert.match(placeGap(placed, item(placed)) || 'once', /once/); const ok = placeAll(s, 'I1'); assert.equal(placeGap(ok, item(ok)), '');
    const moved = rollUp(spreadScope(ok, 'I1', { F1: 40, F2: 40, F3: 20 })); assert.match(placeGap(moved, item(moved)), /confirm how its money is split/);
});
test('bought phase by phase, a line is offered for each phase; one machine stays one purchase', () => {
    const p = rollUp(spreadScope(make([line('asset', 'L1', { quantity: 1 }), line('service', 'L2', { quantity: 1, unitPrice: 100.01 }), line('material', 'L3', { quantity: 10 })], { buy: 'each' }), 'I1', { F1: 40, F2: 60 })), parts = Object.fromEntries(scopePurchases(item(p)).map((l) => [l.line, purchaseParts(p, item(p), l)]));
    assert.deepEqual(parts.L1.map((x) => [x.phase, x.qty]), [['', 1]]); assert.deepEqual(parts.L2.map((x) => [x.phase, x.qty, x.budget]), [['F1', 1, 40], ['F2', 1, 60.01]]); assert.deepEqual(parts.L3.map((x) => [x.phase, x.qty, x.budget]), [['F1', 4, 400], ['F2', 6, 600]]); assert.equal(purchaseShares(p, item(p), 'L3', 'F2').reduce((s, x) => s + x.pct, 0), 100);
});
