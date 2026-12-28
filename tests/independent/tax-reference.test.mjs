import test from 'node:test';
import assert from 'node:assert/strict';
import { COVERS, TAX_KINDS, TAX_TYPES } from '../../src/shared/taxTypes.ts';
import { optionsFrom } from '../../backend/taxes.ts';

test('every kind of tax has a unique code, a known kind, what it applies to, and no rate', () => {
    assert.equal(new Set(TAX_TYPES.map((t) => t.code)).size, TAX_TYPES.length);
    for (const t of TAX_TYPES) { assert.match(t.code, /^[A-Z0-9_]{2,12}$/); assert.ok(TAX_KINDS[t.kind], t.code); assert.ok(t.covers.length && t.covers.every((c) => c in COVERS), t.code); assert.ok(!('rate' in t)); }
});
test('only purchase taxes in use and in force on the day are offered, taxes on the cost first', () => {
    const rate = (code, validFrom, validTo = '') => ({ code, name: code, rate: 10, validFrom, validTo }), r = (code, more = {}) => ({ code, name: code, kind: 'vat', appliesTo: ['purchase'], active: true, rates: [rate('STD', '2026-01-01')], ...more });
    const l = optionsFrom([r('VAT', { onTop: true, rates: [rate('OLD', '2020-01-01', '2025-12-31'), rate('STD', '2026-01-01'), rate('NEXT', '2028-01-01')] }), r('SOLD', { appliesTo: ['sale'] }), r('GONE', { active: false }), r('DUTY', { kind: 'duty', covers: ['asset'] }), r('WHT', { kind: 'withholding' })], '2027-01-01');
    assert.deepEqual(l.map((x) => [x.code, x.on, x.held]), [['DUTY.STD', 'cost', false], ['WHT.STD', 'cost', true], ['VAT.STD', 'running', false]]);
});
