import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedScopeSnapshot, scopeSignature } from '../../backend/prjScopes.ts';
import { itemMoney, readPlan } from '../../src/shared/projectPlan.ts';
import { blankScopeLine, partOf, scopeBreakdown } from '../../src/shared/projectScopes.ts';
import { approvedRequirements } from '../../src/shared/scopeApproved.ts';

const vat = { code: 'VAT.STD', name: 'VAT', rate: 16, on: 'cost', held: false };
const duty = { code: 'DUTY.STD', name: 'Duty', rate: 10, on: 'running', held: false };
const withholding = { code: 'WHT.STD', name: 'Withholding', rate: 5, on: 'cost', held: true };
const line = (kind, id, extra) => ({ ...blankScopeLine(kind, id), name: id, ...extra });
const asset = line('asset', 'L1', { name: 'Filler', unitPrice: 1000, taxes: [vat, duty, withholding] });
const service = line('service', 'L2', { name: 'Training', quantity: 2, unitPrice: 100, taxes: [vat] });
const material = line('material', 'L3', { name: 'Pipes', quantity: 2, unitPrice: 10, currency: 'USD', fx: 130, taxes: [vat] });
const normal = line('labor', 'L4', { mode: 'hours', specialization: 'Mechanical specialist', baseRate: 10, normalHours: 3, overtimeHours: 2, doubleHours: 1, taxes: [vat] });
const percent = line('labor', 'L4', { mode: 'percentage', specialization: 'Supervisor', percentageBase: 'parent', percentage: 10, taxes: [vat] });
const labor = line('labor', 'L4', { name: 'Installation labor', parentId: 'L1', parts: [partOf(normal, 'C1'), partOf(percent, 'C2')] });
const item = readPlan({ phases: [{ id: 'F1', name: 'Phase 1' }], items: [{ id: 'I1', name: 'Production line', kind: 'asset', parts: [{ phase: 'F1', qty: 1 }], scope: { estimate: 'detailed', lines: [material, labor, service, asset] } }] }).items[0];

test('approved lines group by kind and reconcile to the approved total and Finance taxes', () => {
    const view = approvedRequirements(item);
    assert.deepEqual(view.groups.map((g) => [g.kind, g.rows.map((r) => [r.line.name, r.amount])]), [
        ['asset', [['Filler', 1000]]], ['service', [['Training', 200]]], ['material', [['Pipes', 2600]]], ['labor', [['Installation labor', 180]]],
    ]);
    assert.deepEqual([view.subtotal, view.taxTotal, view.total], [3980, 752.8, 4732.8]);
    assert.deepEqual(view.taxes.map((t) => [t.label, t.amount, t.held]), [['VAT (16%)', 636.8, false], ['Duty (10%)', 116, false], ['Withholding (5%)', 50, true]]);
    assert.equal(view.groups[0].rows[0].share, 21.13);
    assert.equal(Math.round(view.taxes.filter((t) => !t.held).reduce((n, t) => n + t.amount, 0) * 100), Math.round(view.taxTotal * 100));
    assert.equal(view.total, scopeBreakdown(item.scope).total);
});

test('legacy tax, zero totals, disabled scopes and unitemised estimates are honest', () => {
    const old = { ...item, scope: { estimate: 'detailed', lines: [{ ...asset, taxes: [] }], taxes: [{ id: 'X1', name: 'Legacy levy', basis: 'percent', value: 5 }] } };
    const view = approvedRequirements(old);
    assert.deepEqual([view.taxes[0].label, view.taxes[0].amount, view.taxTotal, view.total, view.taxComplete], ['Legacy levy (5%)', 50, 50, 1050, true]);
    assert.equal(approvedRequirements({ ...item, scope: { estimate: 'detailed', lines: [{ ...asset, taxes: undefined }] } }).taxComplete, false, 'an old line without tax information is not treated as no tax');
    const zero = approvedRequirements({ ...item, scope: { estimate: 'detailed', lines: [{ ...asset, unitPrice: 0, taxes: [] }] } });
    assert.equal(zero.groups[0].rows[0].share, null);
    const disabled = approvedRequirements({ ...item, off: { reason: 'Not needed', at: '', by: '', byName: '' } });
    assert.deepEqual([disabled.disabled, disabled.groups.flatMap((g) => g.rows).length, disabled.total, disabled.taxTotal], [true, 0, 0, 0]);
    assert.deepEqual([approvedRequirements(undefined).total, approvedRequirements(undefined).taxTotal], [null, null]);
    const original = approvedRequirements({ ...item, price: 50, scope: { ...item.scope, estimate: 'original' } });
    assert.deepEqual([original.detailed, original.total, original.taxTotal, original.groups.flatMap((g) => g.rows).length], [false, 50, null, 0]);
});

test('a historical breakdown is returned only for the exact amount and details signed by both people', () => {
    const sign = { uid: 'manager', name: 'A', at: '2026-12-28' }, data = { item: item.id, amount: itemMoney(item), signature: scopeSignature(item), manager: sign, sponsor: { ...sign, uid: 'sponsor' }, approvedItem: JSON.stringify(item) };
    const doc = (extra) => ({ id: 'scope', data: { ...data, ...extra } });
    const changed = { ...item, scope: { ...item.scope, lines: item.scope.lines.map((l) => l.id === 'L1' ? { ...l, unitPrice: 1200 } : l) } };
    assert.deepEqual(approvedScopeSnapshot(doc({}), [changed]), item);
    assert.equal(approvedScopeSnapshot(doc({ sponsor: null }), [item]), undefined);
    assert.equal(approvedScopeSnapshot(doc({ amount: data.amount + 1 }), [item]), undefined);
    assert.equal(approvedScopeSnapshot(doc({ signature: scopeSignature(changed) }), [item]), undefined);
    assert.deepEqual(approvedScopeSnapshot(doc({ approvedItem: '{bad json' }), [changed, item]), item);
    assert.equal(approvedScopeSnapshot(doc({ approvedItem: JSON.stringify({ id: 'I1' }) }), [changed]), undefined);
});
