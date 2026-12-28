import test from 'node:test';
import assert from 'node:assert/strict';
import { readPlan, itemMoney, itemOn, planTotal, scopePurchases, closedTouched, outsidePhase, changeOf, settlePlan, planGaps } from '../../src/shared/projectPlan.ts';
import { blankScopeLine, readScope, scopeBreakdown, scopeLineMoney, scopeTotal, scopeTaxGap, lineTaxes, lineTotal, samePurchaseScope } from '../../src/shared/projectScopes.ts';
import { fromGithub } from '../../backend/projectLists.ts';
import { scopeBudgetView } from '../../src/shared/scopeBudgetView.ts';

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
test('legacy original estimates remain intact until a detailed revision is saved', () => {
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
test('attached labor and additional tax count once and follow the requirement into purchasing', () => {
    const attached = { ...labor, parentId: 'L1' }, service = { ...blankScopeLine('service', 'L6'), name: 'Training', category: 'S', subcategory: 'T', quantity: 1, unitPrice: 500 }, s = { estimate: 'detailed', lines: [direct, attached, service], taxes: [{ id: 'X1', name: 'VAT', basis: 'percent', value: 16 }] };
    assert.deepEqual(scopeBreakdown(s), { material: 1000, asset: 0, service: 500, labor: 1500, subtotal: 3000, taxes: 480, total: 3480 });
    const p = readPlan({ ...raw(), items: [{ ...raw().items[0], scope: s }] });
    assert.equal(planTotal(p), 3480);
    assert.deepEqual(scopePurchases(p.items[0]).map((l) => [l.line, l.kind, l.budget]), [['L1', 'material', 2900], ['L6', 'service', 580]]);
    assert.match(scopePurchases(p.items[0])[0].note, /Mechanical specialist/);
    assert.deepEqual(readPlan(p), p);
});
test('labor percentages may use their chosen requirement without compounding scope percentages', () => {
    const percentage = { ...labor, parentId: 'L1', mode: 'percentage', percentageBase: 'parent', percentage: 10 };
    assert.equal(scopeLineMoney(percentage, [direct, percentage]), 100);
    assert.equal(scopeTotal({ estimate: 'detailed', lines: [direct, percentage] }), 1100);
});
test('tax allocation reconciles to the cent and a tax without a cost cannot be approved', () => {
    const roots = (['material', 'asset', 'service']).map((kind, n) => ({ ...blankScopeLine(kind, `L${n + 1}`), name: kind, category: 'A', subcategory: 'B', quantity: 1, unitPrice: 0.01 }));
    const p = readPlan({ ...raw(), items: [{ ...raw().items[0], scope: { estimate: 'detailed', lines: roots, taxes: [{ id: 'X1', name: 'Tax', basis: 'amount', value: 0.01 }] } }] });
    assert.equal(itemMoney(p.items[0]), 0.04);
    assert.equal(Math.round(scopePurchases(p.items[0]).reduce((s, l) => s + l.budget, 0) * 100), 4);
    const empty = readPlan({ ...raw(), items: [{ ...raw().items[0], scope: { estimate: 'detailed', lines: [], taxes: [{ id: 'X1', name: 'Tax', basis: 'amount', value: 10 }] } }] });
    assert.ok(planGaps(empty, { startMonth: 1 }).some((x) => /add a cost before estimating taxes/.test(x)));
});
test('new labor requires a real requirement and deleting a parent cannot orphan existing labor', () => {
    const { lists } = fromGithub(), base = readPlan(raw()), original = base.items[0];
    const invalid = readPlan({ ...base, items: [{ ...original, scope: { estimate: 'detailed', lines: [direct, { ...labor, id: 'L7' }] } }] });
    assert.throws(() => settlePlan(lists, invalid, base), /attach it to a material, asset or service/);
    assert.ok(planGaps(invalid, { startMonth: 1 }).some((x) => /attach .* to a requirement/.test(x)));
    const attached = readPlan({ ...base, items: [{ ...original, scope: { estimate: 'detailed', lines: [direct, { ...labor, parentId: 'L1' }] } }] });
    const withoutParent = readPlan({ ...attached, items: [{ ...attached.items[0], scope: { ...attached.items[0].scope, lines: attached.items[0].scope.lines.filter((l) => l.id !== 'L1') } }] });
    assert.throws(() => settlePlan(lists, withoutParent, attached), /attach it to a material, asset or service/);
    const legacy = readPlan({ ...base, items: [{ ...original, scope: { estimate: 'detailed', lines: [direct, labor] } }] });
    assert.doesNotThrow(() => settlePlan(lists, structuredClone(legacy), legacy), 'unchanged historical unlinked labor is preserved');
    const noApprovedScope = readPlan({ ...base, items: [{ ...original, scope: undefined }] });
    assert.doesNotThrow(() => settlePlan(lists, structuredClone(legacy), noApprovedScope, legacy), 'legacy unlinked labor in an existing draft is preserved');
});
test('the budget view shows actual draft, awaiting, approved and rejected revision states', () => {
    const approvedPlan = readPlan(raw()), proposedPlan = readPlan({ ...approvedPlan, items: [{ ...approvedPlan.items[0], price: 800 }] }), current = approvedPlan.items[0], changed = proposedPlan.items[0];
    const record = { id: 'I1', draft: 'D1', status: 'sponsor_review', previous: 2000, proposed: 1600, reason: '' };
    const ctx = { d: { plan: approvedPlan, approved: true, written: true, drafts: [{ id: 'D1', plan: proposedPlan }], scopeRevisions: [record] }, editing: false, selectedDraft: '' };
    const awaiting = scopeBudgetView(ctx, current);
    assert.deepEqual([awaiting.revision.status, awaiting.revision.previous, awaiting.revision.proposed, awaiting.revision.approved, itemMoney(awaiting.item)], ['awaiting', 2000, 1600, 2000, 1600]);
    const editing = scopeBudgetView({ ...ctx, editing: true }, changed);
    assert.deepEqual([editing.revision.status, editing.revision.previous, editing.revision.proposed], ['draft', 2000, 1600]);
    const rejected = scopeBudgetView({ ...ctx, d: { ...ctx.d, drafts: [], scopeRevisions: [{ ...record, status: 'rejected', reason: 'Revise the estimate' }] } }, current);
    assert.deepEqual([rejected.revision.status, rejected.revision.approved, rejected.revision.proposed, rejected.revision.reason, itemMoney(rejected.item)], ['rejected', 2000, 1600, 'Revise the estimate', 2000]);
    const applied = scopeBudgetView({ ...ctx, d: { ...ctx.d, plan: proposedPlan, drafts: [], scopeRevisions: [{ ...record, status: 'applied' }] } }, changed);
    assert.deepEqual([applied.revision.status, applied.revision.previous, applied.revision.approved, itemMoney(applied.item)], ['approved', 2000, 1600, 1600]);
    assert.equal(scopeBudgetView({ ...ctx, d: { ...ctx.d, drafts: [], scopeRevisions: [] } }, current).revision, undefined);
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
test('line taxes: duty on the cost, value added tax on both, withholding kept back; another currency at its rate', () => {
    const tax = (code, rate, on = 'cost', held = false) => ({ code, name: code, rate, on, held }), asset = { ...blankScopeLine('asset', 'L1'), name: 'Filler', category: 'A', subcategory: 'B', unitPrice: 100, currency: 'USD', fx: 10, fxAt: '2027-01-01', taxes: [tax('VAT.STD', 16, 'running'), tax('DUTY.STD', 25), tax('WHT.STD', 5, 'cost', true)] };
    assert.equal(scopeLineMoney(asset, [asset]), 1000); assert.deepEqual(lineTaxes(asset, [asset]).map((t) => [t.code, t.amount]), [['DUTY.STD', 250], ['WHT.STD', 50], ['VAT.STD', 200]]); assert.equal(lineTotal(asset, [asset]), 1450);
    const work = { ...labor, parentId: 'L1', taxes: [tax('VAT.STD', 10)] }, s = { estimate: 'detailed', lines: [asset, work] }, b = scopeBreakdown(s); assert.deepEqual([b.subtotal, b.taxes, b.total], [2500, 600, 3100]);
    const p = readPlan({ ...raw(), items: [{ ...raw().items[0], scope: s }] }); assert.deepEqual(readPlan(p), p); assert.deepEqual(scopePurchases(p.items[0]).map((l) => [l.line, l.budget]), [['L1', 3100]]); assert.equal(scopeTaxGap(s), '');
    assert.match(scopeTaxGap({ estimate: 'detailed', lines: [{ ...asset, taxes: undefined }] }), /choose the taxes of Filler/); assert.match(scopeTaxGap(undefined), /add its lines/); assert.equal(scopeTaxGap({ estimate: 'detailed', lines: [{ ...asset, taxes: [] }] }), '');
});
test('a disabled scope costs nothing, buys nothing and keeps what it held', () => {
    const p = readPlan(raw()), off = readPlan({ ...p, items: [{ ...p.items[0], off: { reason: 'Not needed', by: 'A', byName: 'A', at: '2027-01-01' } }] });
    assert.deepEqual([itemMoney(off.items[0]), planTotal(off), scopePurchases(off.items[0]).length, off.items[0].price, off.items[0].scope.lines.length], [0, 0, 0, 1000, 5]); assert.deepEqual(readPlan(off), off); assert.notEqual(changeOf(p, off, 1e9).level, 'now');
});
test('a labor entry holds several lines, each with its own cost, currency and taxes; an entry from before is one line itself', () => {
    const vat = [{ code: 'VAT.STD', name: 'VAT', rate: 10, on: 'cost', held: false }], part = (id, more) => ({ id, specialization: id, mode: 'hours', baseRate: 100, normalHours: 10, ...more });
    const entry = { ...blankScopeLine('labor', 'L2'), name: 'Labor for installation', parentId: 'L1', baseRate: 999, normalHours: 999, parts: [part('C1', { taxes: vat }), part('C2', { currency: 'USD', fx: 2, taxes: [] }), part('C2', {}), part('C3', { mode: 'percentage', percentage: 10, percentageBase: 'parent', taxes: [] })] };
    const s = readScope({ estimate: 'detailed', lines: [{ ...direct, taxes: [] }, entry] }), l = s.lines[1]; assert.deepEqual([l.parts.map((x) => x.id), l.baseRate], [['C1', 'C2', 'C3'], 0]); assert.deepEqual(readScope(s), s);
    assert.deepEqual([scopeLineMoney(l, s.lines), lineTotal(l, s.lines), scopeTaxGap(s)], [3100, 3200, '']); assert.deepEqual(lineTaxes(l, s.lines).map((t) => t.amount), [100]);
    const all = { ...blankScopeLine('service', 'L3'), name: 'Management', mode: 'percentage', percentage: 10 }; assert.equal(scopeLineMoney(all, [...s.lines, all]), 400, 'a share of the scope counts direct labor lines, never other shares');
    const p = readPlan({ ...raw(), items: [{ ...raw().items[0], scope: s }] }), [buy] = scopePurchases(p.items[0]); assert.equal(buy.budget, 4200); assert.match(buy.note, /Labor: C1.*\nLabor: C2.*\nLabor: C3/);
    assert.match(scopeTaxGap({ ...s, lines: [s.lines[0], { ...l, parts: [{ ...l.parts[0], taxes: undefined }] }] }), /Labor for installation, C1/);
});
