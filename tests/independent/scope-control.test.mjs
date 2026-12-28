import test from 'node:test';
import assert from 'node:assert/strict';
import { itemMoney, planGaps, readPlan, scopePurchases } from '../../src/shared/projectPlan.ts';
import { blankScopeLine } from '../../src/shared/projectScopes.ts';
import { lineCode, scopeCode, scopeStatus, withScopeWork } from '../../src/shared/scopeControl.ts';

const owner = { uid: 'A', name: 'A', status: 'accepted', manager: { uids: [], title: '', status: 'accepted', byName: '', at: '' } };
const mark = (id, over) => ({ id, phase: 'F1', code: '', name: 'Mark ' + id, step: '', check: '', ...over });
const line = (kind, id, more = {}) => ({ ...blankScopeLine(kind, id), name: kind, unitPrice: 100, ...more });
const make = (lines) => readPlan({ sequenced: true, phases: [{ id: 'F1', name: 'Phase 1', start: '2027-03-01', end: '2027-03-31', owner }], controls: [mark('K1', { step: 'need_ok' }), mark('K2', { step: 'rfp' }), mark('K3', { step: 'po_ok' }), mark('K4', { check: 'execution' }), mark('K5', { check: 'handover' })],
    activities: [{ id: 'T-001', milestone: 'K4', name: 'Site work', days: 5, parts: [{ phase: 'F1', start: '2027-03-01', end: '2027-03-05' }], after: [] }], costs: [{ id: 'M1', activity: 'T-001', wbs: '1', name: 'Site work', parts: [{ phase: 'F1', pct: 100 }] }],
    items: [{ id: 'I1', kind: 'service', name: 'Transport insurance', price: 0, parts: [{ phase: 'F1', qty: 1 }], split: [{ on: 'M1', pct: 100 }], scope: { estimate: 'detailed', lines } }] });
const autos = (p) => p.activities.filter((a) => a.auto).map((a) => a.auto.split(':')[1]);

test('codes start with the project and follow the scope and its lines', () => {
    assert.equal(scopeCode('PRJ_2026_000001', 'I7'), 'PRJ_2026_000001-S07'); assert.equal(lineCode('PRJ_2026_000001', 'I7', { id: 'L2', kind: 'material' }), 'PRJ_2026_000001-S07-MT02');
});
test('a confirmed scope brings its activities once, by what it holds, in the milestones they belong to', () => {
    const p = make([line('service', 'L1')]), n = withScopeWork(p, ['I1']); assert.equal(withScopeWork(p, []), p);
    assert.deepEqual(autos(n), ['need', 'pr', 'po', 'start', 'service', 'accept', 'pay', 'close']); assert.deepEqual(n.activities.filter((a) => a.auto).slice(0, 3).map((a) => [a.name, a.milestone]), [['Create Requirements for Transport insurance (S01)', 'K1'], ['Create Purchase Requisition for Transport insurance (S01)', 'K2'], ['Create PO for Transport insurance (S01)', 'K3']]);
    assert.equal(itemMoney(n.items[0]), 100); assert.equal(n.costs.find((c) => c.id === 'M1').total, 100); assert.deepEqual(readPlan(n), n); assert.equal(withScopeWork(n, ['I1']), n);
    assert.ok(!planGaps(n, { startMonth: 1 }).some((g) => /dates inside|a milestone of/.test(g)));
});
test('assets, materials and labor each bring their own work; a scope that leaves takes its unstarted work with it', () => {
    const all = withScopeWork(make([line('asset', 'L1'), line('material', 'L2'), line('labor', 'L3', { parentId: 'L1', mode: 'fixed' })]), ['I1']), l = autos(all);
    for (const k of ['deliver', 'install', 'test', 'record', 'receive', 'issue', 'balance', 'align', 'labor', 'spend', 'sheets']) assert.ok(l.includes(k), k); assert.ok(!l.includes('service'));
    assert.deepEqual(withScopeWork(readPlan({ ...all, items: [] }), []).activities.map((a) => a.id), ['T-001']);
    const renamed = withScopeWork(readPlan({ ...all, items: [{ ...all.items[0], name: 'Cargo cover' }] }), ['I1']); assert.ok(renamed.activities.some((a) => a.name === 'Create PO for Cargo cover (S01)')); assert.equal(renamed.activities.length, all.activities.length);
});
test('a higher price asks again; a lower one stays confirmed; a change while waiting starts over', () => {
    const who = { uid: 'A', name: 'A', at: 'x' }, r = { amount: 100, signature: 'a', manager: who, sponsor: who, pending: null, returned: null };
    assert.deepEqual([scopeStatus(undefined, 1, 'a'), scopeStatus(r, 100, 'b'), scopeStatus(r, 80, 'b'), scopeStatus(r, 101, 'b')], ['open', 'confirmed', 'confirmed', 'increase']);
    const w = { ...r, pending: { amount: 120, signature: 'c', manager: who, sponsor: null } }; assert.deepEqual([scopeStatus(w, 120, 'c'), scopeStatus(w, 130, 'd')], ['waiting', 'increase']);
});
test('the attributes chosen for a requirement are kept with it and go along to purchasing', () => {
    const p = make([line('asset', 'L1', { category: 'C1', subcategory: 'S1', itemCode: 'HFF', relevant: ['A2', 'A2', 'A5'], attributes: { A2: 'Maker' } }), line('service', 'L2', { category: 'C2', subcategory: 'S2' })]);
    assert.deepEqual(p.items[0].scope.lines.map((l) => l.relevant), [['A2', 'A5'], undefined]); assert.deepEqual(scopePurchases(p.items[0]).map((l) => l.relevant), [['A2', 'A5'], undefined]);
});
