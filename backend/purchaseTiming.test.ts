import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalDays, escalateHours, pricesEnd, pricesExpired, supplierSync, versionDiff, versionUnconfirmed } from '../src/shared/purchaseTiming';
import { printable } from './paperPdf';

const line = { no: 1, itemName: 'Pump', quantity: 2, unit: 'EA', netUnitPrice: 100, quoteValidUntil: '2026-06-10' };

test('the first price to end decides, until the order is sent', () => {
    const order = { status: 'pending_approval', lines: [line, { ...line, no: 2, quoteValidUntil: '2026-06-05' }, { ...line, no: 3, quoteValidUntil: '' }] };
    assert.equal(pricesEnd(order), '2026-06-05');
    assert.equal(pricesExpired(order, '2026-06-05'), false, 'the last day still counts');
    assert.equal(pricesExpired(order, '2026-06-06'), true);
    assert.equal(pricesExpired({ ...order, status: 'sent', sentAt: '2026-06-01T00:00:00Z' }, '2026-07-01'), false);
});
test('an amendment keeps agreed prices, but not for more goods or a higher price', () => {
    const agreed = { ...line, agreedPrice: 100, agreedQty: 2 };
    assert.equal(pricesEnd({ lines: [agreed] }), '');
    assert.equal(pricesEnd({ lines: [{ ...agreed, quantity: 1, netUnitPrice: 90 }] }), '');
    assert.equal(pricesEnd({ lines: [{ ...agreed, quantity: 3 }] }), '2026-06-10');
    assert.equal(pricesEnd({ lines: [{ ...agreed, netUnitPrice: 101 }] }), '2026-06-10');
});
test('approvals move up sooner when prices end, never later than configured', () => {
    assert.equal(escalateHours(48, '2026-06-01T00:00:00Z', '', 2), 48);
    assert.equal(escalateHours(48, '2026-06-01T00:00:00Z', '2026-12-31', 2), 48);
    assert.ok(Math.abs(escalateHours(48, '2026-06-09T00:00:00Z', '2026-06-10', 2) - 16) < 0.01);
    assert.equal(escalateHours(48, '2026-06-09T00:00:00Z', '2026-06-01', 1), 2, 'at least two hours');
    assert.equal(approvalDays(3, 48), 6);
});
test('the supplier always works from a known version', () => {
    const at = '2026-06-01T00:00:00Z';
    assert.equal(supplierSync({ status: 'open' }, 1).state, 'not_sent');
    assert.equal(supplierSync({ status: 'open', supplierHas: 1 }, 2).state, 'behind');
    assert.equal(supplierSync({ status: 'sent', sentAt: at, supplierHas: 1 }, 2).state, 'waiting');
    assert.equal(supplierSync({ status: 'sent', sentAt: at, supplierQuery: { at } }, 1).state, 'question');
    assert.equal(supplierSync({ status: 'partial', sentAt: at, ack: { at } }, 2).state, 'confirmed');
    assert.equal(versionUnconfirmed({ status: 'sent', supplierHas: 1 }), true);
    assert.equal(versionUnconfirmed({ status: 'sent', supplierHas: 1, ack: { at } }), false);
    assert.equal(versionUnconfirmed({ status: 'sent' }), false, 'a first version is received as before');
});
test('differences between versions name every added, removed and changed line', () => {
    const d = versionDiff({ lines: [line, { ...line, no: 2 }] }, { lines: [{ ...line, quantity: 1, netUnitPrice: 90 }, { ...line, no: 3 }] }, 'KES');
    assert.deepEqual(d.map((x) => [x.no, x.what]), [[1, 'changed'], [2, 'removed'], [3, 'added']]);
    assert.deepEqual(d[0].changes, [{ label: 'Quantity', from: '2 EA', to: '1 EA' }, { label: 'Price', from: 'KES 100', to: 'KES 90' }]);
});
test('names keep their letters in the PDF or lose only the accent', () => assert.equal(printable('Ngũgĩ Ọlá – Ñandú 5\u202f000'), 'Ngugi Olá – Ñandú 5 000'));
