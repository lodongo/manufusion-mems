import test from 'node:test';
import assert from 'node:assert/strict';
import { readPlan, itemMoney, itemOn, planTotal, scopePurchases, closedTouched, outsidePhase, changeOf } from '../../src/shared/projectPlan.ts';
import { blankScopeLine, readScope, scopeLineMoney, scopeTotal, samePurchaseScope } from '../../src/shared/projectScopes.ts';

const direct = { ...blankScopeLine('material', 'L1'), name: 'Pipe', quantity: 2, unitPrice: 500, category: 'M', subcategory: 'P', familyCode: 'F', itemCode: 'PIPE', attributes: { size: '50mm' }, materialId: 'MAT1' };
const labor = { ...blankScopeLine('labor', 'L2'), name: 'Installation', category: 'S', subcategory: 'L', specialization: 'Mechanical specialist', mode: 'hours', baseRate: 100, normalHours: 10, overtimeHours: 2, doubleHours: 1, overtimeFactor: 1.5, doubleFactor: 2 };
const included = { ...blankScopeLine('service', 'L3'), name: 'Included transport', mode: 'included', unitPrice: 99999 };
const pct = { ...blankScopeLine('service', 'L4'), name: 'Management', mode: 'percentage', category: 'S', subcategory: 'M', percentage: 10 };
const external = { ...blankScopeLine('service', 'L5'), name: 'Insurance', mode: 'percentage', percentage: 5, percentageBase: 'amount', baseAmount: 2000 };
const lines = [direct, labor, included, pct, external];
const raw = () => ({ phases: [{ id: 'F1', name: 'Phase 1', start: '2027-01-01', end: '2027-12-31', status: 'open' }], controls: [{ id: 'K1', phase: 'F1', name: 'Delivery' }], activities: [{ id: 'T-001', milestone: 'K1', name: 'Install', parts: [{ phase: 'F1', start: '2027-01-01', end: '2027-01-31' }] }], costs: [{ id: 'M1', activity: 'T-001', wbs: '1', name: 'Install', parts: [{ phase: 'F1', pct: 100, start: '2027-01-01', end: '2027-01-31' }] }], items: [{ id: 'I1', kind: 'material', category: 'M', subcategory: 'P', milestone: 'M1', name: 'Line installation', price: 1000, parts: [{ phase: 'F1', qty: 2 }], split: [{ on: 'M1', pct: 100 }], scope: { estimate: 'original', lines } }] });

test('normal, overtime and double overtime are entered by specialization; percentage bases do not compound', () => {
    assert.equal(scopeLineMoney(labor, lines), 1500);
    assert.equal(scopeLineMoney(included, lines), 0);
    assert.equal(scopeLineMoney(pct, lines), 250);
    assert.equal(scopeLineMoney(external, lines), 100);
    assert.equal(scopeTotal({ estimate: 'detailed', lines }), 2850);
});
test('adding detailed lines preserves an existing estimate until the user selects the breakdown', () => {
    const p = readPlan(raw());
    assert.equal(itemMoney(p.items[0]), 2000);
    assert.equal(planTotal(p), 2000);
    const detailed = readPlan({ ...p, items: [{ ...p.items[0], scope: { ...p.items[0].scope, estimate: 'detailed' } }] });
    assert.equal(itemMoney(detailed.items[0]), 2850);
    assert.equal(itemOn(detailed.items[0], 'M1'), 2850);
    assert.equal(planTotal(detailed), 2850);
    assert.equal(detailed.items[0].price, 1000);
    assert.deepEqual(detailed.items[0].scope.lines[0].attributes, { size: '50mm' });
    assert.deepEqual(readPlan(detailed), detailed);
    const purchasable = scopePurchases(detailed.items[0]);
    assert.deepEqual(purchasable.map((l) => [l.line, l.kind, l.budget]), [['L1', 'material', 1000], ['L2', 'service', 1500], ['L4', 'service', 250]]);
    assert.equal(purchasable[0].materialId, 'MAT1');
});
test('scope data is sanitized and included costs remain zero', () => {
    const scope = readScope({ estimate: 'detailed', lines: [included, { ...labor, id: 'L2', baseRate: -1 }, { ...direct, id: 'bad' }, { ...direct, id: 'L1' }, { ...direct, id: 'L1' }] });
    assert.deepEqual(scope.lines.map((l) => l.id), ['L3', 'L2', 'L1']);
    assert.equal(scope.lines[1].baseRate, 0);
    assert.equal(scopeLineMoney(scope.lines[0], scope.lines), 0);
});
test('closed work and phase owners cannot silently change scope details or the project calendar', () => {
    const base = readPlan(raw()), closed = { ...base, phases: base.phases.map((p) => ({ ...p, status: 'closed' })) };
    const changed = { ...closed, items: closed.items.map((i) => ({ ...i, scope: { ...i.scope, lines: i.scope.lines.map((l) => l.id === 'L1' ? { ...l, name: 'Different pipe' } : l) } })) };
    assert.match(closedTouched(closed, changed), /closed/);
    const withCalendar = { ...base, workSetup: { start: '2027-01-01', end: '2028-01-01', workStart: '08:00', workEnd: '17:00', workingDays: [1, 2, 3, 4, 5], weeklyHours: 40, overtimeBasis: 'weekly' } };
    assert.match(outsidePhase(base, withCalendar, 'F1'), /only that phase/);
    assert.equal(changeOf(base, withCalendar, 100000).level, 'sponsor');
});
test('a project purchase order can consolidate only lines of the same project and scope', () => {
    const line = (id, scope) => ({ investment: { kind: 'project', id, package: 'P1', scope } });
    assert.equal(samePurchaseScope([line('A', 'I1')], [line('A', 'I1')]), true);
    assert.equal(samePurchaseScope([line('A', 'I1')], [line('A', 'I2')]), false);
    assert.equal(samePurchaseScope([line('A', 'I1')], [line('B', 'I1')]), false);
    assert.equal(samePurchaseScope([line('A', '')], [line('A', '')]), false);
    assert.equal(samePurchaseScope([{ type: 'material' }], [{ type: 'material' }]), true);
    assert.equal(samePurchaseScope([line('A', 'I1')], [{ type: 'material' }]), false);
});
