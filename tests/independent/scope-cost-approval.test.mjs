import test from 'node:test';
import assert from 'node:assert/strict';
import { blankScopeLine } from '../../src/shared/projectScopes.ts';
import { createHash } from 'node:crypto';
import { oldBudgetKey, readPlan, itemMoney } from '../../src/shared/projectPlan.ts';
import { costEvidenceOf, needsReason, recordScopeCost, scopeSignature, statusOf } from '../../backend/prjScopes.ts';

const line = (id, amount) => ({ ...blankScopeLine('asset', id), name: id, unitPrice: amount, taxes: [] });
const item = (one, two) => readPlan({ items: [{ id: 'I1', name: 'Scope', parts: [{ phase: 'F1', qty: 1 }], scope: { estimate: 'detailed', lines: [line('L1', one), line('L2', two)] } }], phases: [{ id: 'F1', name: 'Phase' }] }).items[0];
const signer = { uid: 'one', name: 'One', at: 'now' };
const docsFor = (approved, more = {}) => new Map([['I1', { data: { item: 'I1', amount: itemMoney(approved), signature: scopeSignature(approved), approvedItem: JSON.stringify(approved), manager: signer, sponsor: signer, pending: null, returned: null, ...more } }]]);

test('the server blocks a line increase offset by a decrease, and requires a reason', () => {
    const prior = item(100, 100), candidate = item(150, 50), docs = docsFor(prior);
    assert.equal(statusOf(docs, candidate, prior), 'increase');
    assert.equal(needsReason(docs, prior, candidate), true);
    const pending = docsFor(prior, { pending: { amount: itemMoney(candidate), signature: scopeSignature(candidate), manager: signer, sponsor: null, reason: 'Supplier pricing changed', fromSignature: scopeSignature(prior), fromRev: 7 } });
    assert.equal(statusOf(pending, candidate, prior, 7), 'waiting');
    assert.equal(needsReason(pending, prior, candidate, 7), false);
    assert.equal(statusOf(pending, candidate, prior, 8), 'increase');
    assert.equal(statusOf(docsFor(candidate, { confirmedFromSignature: scopeSignature(prior), confirmedFromRev: 7 }), candidate, prior, 7), 'confirmed');
});

test('a later increase is measured from the in-force cost, even after an approved reduction', () => {
    const initial = item(100, 100), live = item(50, 50), next = item(75, 50), docs = docsFor(initial);
    assert.ok(itemMoney(next) < itemMoney(initial));
    assert.equal(statusOf(docs, live, live), 'confirmed');
    assert.equal(statusOf(docs, next, live), 'increase');
    assert.equal(needsReason(docs, live, next), true);
    assert.equal(statusOf(docsFor(next, { confirmedFromSignature: scopeSignature(live), confirmedFromRev: 4 }), next, live, 4), 'confirmed');
    assert.equal(statusOf(docs, initial, live, 4), 'increase', 'restoring an old signed amount still needs approval');
    assert.equal(statusOf(docsFor(initial, { confirmedFromSignature: scopeSignature(live), confirmedFromRev: 4 }), initial, live, 4), 'confirmed');
    assert.equal(statusOf(docsFor(initial, { confirmedFromSignature: scopeSignature(live), confirmedFromRev: 4 }), initial, live, 5), 'increase', 'approval does not carry to a later plan revision');
});

test('recorded quotes and submitted PO prices require a valid line, amount and reason', async () => {
    const i = item(100, 100), args = [{}, {}, 'PRJ_2026_000001', i, new Map()];
    await assert.rejects(() => recordScopeCost(...args, { line: 'L9', kind: 'quote', amount: 1, reason: 'Supplier price update' }), /Save the requirement/);
    await assert.rejects(() => recordScopeCost(...args, { line: 'L1.C1', kind: 'quote', amount: 1, reason: 'Supplier price update' }), /Save the requirement/);
    await assert.rejects(() => recordScopeCost(...args, { line: 'L1', kind: 'other', amount: 1, reason: 'Supplier price update' }), /Choose a quote/);
    await assert.rejects(() => recordScopeCost(...args, { line: 'L1', kind: 'quote', amount: null, reason: 'Supplier price update' }), /valid non-negative/);
    await assert.rejects(() => recordScopeCost(...args, { line: 'L1', kind: 'submitted_po', amount: 50, reason: 'short' }), /at least 10/);
    assert.deepEqual(costEvidenceOf({ data: { costEvidence: [{ line: 'L1', kind: 'quote', amount: 110, reason: 'New supplier quote', reference: 'Q1', byName: 'A', at: 'now' }, { line: 'L2', kind: 'invalid', amount: 5 }] } }), [{ line: 'L1', kind: 'quote', amount: 110, reason: 'New supplier quote', reference: 'Q1', byName: 'A', at: 'now' }]);
});

test('an approval stays valid whatever order the database gives the attributes in, also one signed before', () => {
    const withAttrs = (attributes, price = 150) => { const i = item(price, 50); return readPlan({ phases: [{ id: 'F1', name: 'Phase' }], items: [{ ...i, scope: { ...i.scope, lines: i.scope.lines.map((l, n) => (n ? l : { ...l, attributes })) } }] }).items[0]; };
    const one = withAttrs({ B: 'x', A: 'y', C: 1 }), two = withAttrs({ C: 1, A: 'y', B: 'x' }), prior = item(100, 50); assert.equal(scopeSignature(one), scopeSignature(two)); assert.notEqual(scopeSignature(one), scopeSignature(withAttrs({ C: 2, A: 'y', B: 'x' })));
    const pending = docsFor(prior, { pending: { amount: itemMoney(one), signature: scopeSignature(one), manager: signer, sponsor: null, reason: 'Supplier pricing changed', fromSignature: scopeSignature(prior), fromRev: 7 } }); assert.equal(statusOf(pending, two, prior, 7), 'waiting', 'the first approval is not lost');
    // Signed with the former key, which followed the order of the attributes.
    const raw = { ...one, scope: { ...one.scope, lines: one.scope.lines.map((l, n) => (n ? l : { ...l, attributes: { B: 'x', A: 'y', C: 1 } })) } }, old = createHash('sha256').update(oldBudgetKey(raw)).digest('hex'); assert.notEqual(old, scopeSignature(one));
    assert.equal(statusOf(docsFor(one, { signature: old, approvedItem: JSON.stringify(raw) }), two, two), 'confirmed'); assert.equal(statusOf(docsFor(one, { signature: old, approvedItem: JSON.stringify({ ...raw, price: 9 }) }), withAttrs({ A: 'y' }, 151), one), 'increase', 'a copy that does not match proves nothing');
});
