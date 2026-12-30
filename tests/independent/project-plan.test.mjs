import test from 'node:test';
import assert from 'node:assert/strict';
import { blankScopeLine } from '../../src/shared/projectScopes.ts';
import { costByWbs, marksOf, purchaseShares, removePhase, scheduled, suggested, readPlan, sharePct, movePhase, moveOpen, planGaps, suggestYears, days, changeOf, milestoneProgress, phaseMoney, planTotal, starterPlan, settlePlan } from '../../src/shared/projectPlan.ts';
import { fromGithub } from '../../backend/projectLists.ts';

const owner = { uid: 'A', name: 'A', status: 'accepted', manager: { uids: [], title: '', status: 'accepted', byName: '', at: '' } };
const phase = (id, start, end) => ({ id, name: 'Phase ' + id, start, end, owner, status: 'open' });
const part = (ph, pct, amount, start, end, progress = 0) => ({ phase: ph, pct, amount, start, end, weight: null, progress });
const make = () => readPlan({
    phases: [phase('F1', '2027-01-01', '2027-06-30'), phase('F2', '2027-07-01', '2027-12-31')],
    costs: [
        { id: 'M1', wbs: '1', category: 'C05', code: 'C05-01', name: 'Site work', total: 100, how: 'pct', parts: [part('F1', 100, 0, '2027-01-01', '2027-06-30')] },
        { id: 'M2', wbs: '2', category: 'C06', code: 'C06-01', name: 'Machines', total: 900, how: 'amount', parts: [part('F1', 0, 900, '2027-02-01', '2027-03-31')] },
        { id: 'M3', wbs: '3', category: 'C07', code: 'C07-01', name: 'Finished', total: 50, how: 'amount', parts: [part('F1', 0, 50, '2027-01-05', '2027-01-20', 100)] },
    ], controls: [], activities: [], items: [],
});

test('percentages always share the whole amount, to the last cent', () => {
    for (const [t, p] of [[100, [33.33, 33.33, 33.34]], [0.05, [50, 50]], [1234567.89, [10, 20, 70]]]) assert.equal(Math.round(sharePct(t, p).reduce((a, b) => a + b, 0) * 100) / 100, t);
});
const cost = (p, name) => p.costs.find((c) => c.name.includes(name));
test('a plan from before gets milestones in its scopes, with the same money in the same phase', () => {
    const p = make(); assert.equal(p.form, 2); assert.deepEqual(p.costs.map((c) => [c.id, c.wbs, c.total, c.parts[0].phase]), [['M1', '1', 100, 'F1'], ['M2', '2', 900, 'F1'], ['M3', '3', 50, 'F1']]);
    assert.deepEqual(p.items.map((i) => [i.price, /not yet itemised/.test(i.name)]), [[100, true], [900, true], [50, true]]); assert.ok(p.controls.every((k) => k.scope)); assert.deepEqual(readPlan(p), p); assert.deepEqual(readPlan(JSON.parse(JSON.stringify(p))), p);
    assert.equal(readPlan({ ...p, items: p.items.map((i) => (i.id === 'I1' ? { ...i, price: 125 } : i)) }).costs[0].total, 125); assert.equal(readPlan({ ...p, costs: [{ ...p.costs[0], total: 5000 }, ...p.costs.slice(1)] }).costs[0].total, 100);
});
test('an old activity shared by two scopes: both keep their money, and the project manager is told', () => {
    const k = (id, x = {}) => ({ id, phase: 'F1', code: '', name: 'Mark ' + id, step: '', check: '', ...x }), raw = { phases: [phase('F1', '2027-01-01', '2027-06-30')], controls: [k('K1', { check: 'initiation' }), k('K2', { step: 'po_ok' }), k('K3', { must: true }), k('K4')],
        activities: [{ id: 'T-001', milestone: 'K2', name: 'Buy', days: 5, parts: [part('F1', 0, 0, '2027-01-01', '2027-01-05')] }, { id: 'T-002', milestone: 'K1', name: 'Plan', days: 5, parts: [part('F1', 0, 0, '2027-01-01', '2027-01-05')] }], costs: [{ id: 'M7', activity: 'T-001', wbs: '7', name: 'Buy', parts: [part('F1', 100, 0, '', '')] }],
        items: [{ id: 'I1', kind: 'asset', name: 'Filler', price: 100.01, parts: [{ phase: 'F1', qty: 1 }], split: [{ on: 'M7', pct: 100 }] }, { id: 'I2', kind: 'service', name: 'Fitting', price: 33.33, parts: [{ phase: 'F1', qty: 3 }], split: [{ on: 'M7', pct: 33.33 }] }] };
    const p = readPlan(raw); assert.equal(phaseMoney(p, 'F1'), Math.round((100.01 + 33.33) * 100) / 100); assert.deepEqual(p.costs.map((c) => [c.wbs, c.total]), [['7', 100.01], ['2002', 33.33]]); assert.deepEqual(marksOf(p, 'I1').map((x) => x.name), ['Mark K2']);
    assert.deepEqual(p.controls.filter((x) => !x.scope).map((x) => x.id), ['K1', 'K3', 'K4']); assert.match(p.check.map((x) => x.what).join(), /carried 2 scopes/); assert.ok(planGaps(p, { startMonth: 1 }).some((g) => /moved to the new structure/.test(g))); assert.equal(costByWbs(p, '7.1').id, 'M7');
});
/** Two phases, one scope with two lines: the machine is shared 30 and 70, the training follows the milestone it belongs to. */
const scoped = () => { const l = (kind, id, unitPrice) => ({ ...blankScopeLine(kind, id), name: kind, unitPrice, taxes: [] }), k = (id, ph, name, x = {}) => ({ id, phase: ph, scope: 'I1', name, days: 10, ...x });
    return readPlan({ form: 2, sequenced: true, phases: [phase('F1', '2027-01-01', '2027-06-30'), phase('F2', '2027-07-01', '2027-12-31')], controls: [k('K1', 'F1', 'Delivered', { at: 'delivered' }), k('K2', 'F2', 'Tested'), { id: 'K9', phase: 'F1', name: 'Design approved' }], items: [{ id: 'I1', kind: 'asset', name: 'Filler', price: 0, owner: { uid: 'A', name: 'A' }, parts: [{ phase: 'F1', qty: 1 }], shares: { '*': { K1: 30, K2: 70 }, L2: { K2: 100 } }, scope: { estimate: 'detailed', lines: [l('asset', 'L1', 1000.01), l('service', 'L2', 200)] } }] }); };
test('a scope spans phases: each line is shared over its milestones, to the cent', () => {
    const p = scoped(); assert.deepEqual([phaseMoney(p, 'F1'), phaseMoney(p, 'F2'), planTotal(p)], [300, 900.01, 1200.01]); assert.deepEqual(planGaps(p, { startMonth: 1 }).filter((g) => /Filler/.test(g)), []);
    assert.deepEqual(purchaseShares(p, p.items[0], 'L2').map((x) => [x.phase, x.pct]), [['F2', 100]]); assert.deepEqual(purchaseShares(p, p.items[0], 'L1').map((x) => [x.phase, x.pct]), [['F1', 30], ['F2', 70]]);
    const half = readPlan({ ...p, items: [{ ...p.items[0], shares: { '*': { K1: 30 }, L2: { K2: 100 } } }] }); assert.ok(planGaps(half, { startMonth: 1 }).some((g) => /share asset over the milestones, 100% in all \(now 30%\)/.test(g)));
    const s = scheduled(p); assert.deepEqual(s.controls.map((k) => k.date), ['2027-01-10', '2027-07-10', '2027-01-10']); const gone = readPlan(removePhase(p, 'F2')); assert.equal(planTotal(gone), planTotal(p)); assert.equal(phaseMoney(gone, 'F1'), 1200.01);
});
test('moving cost inside a phase asks the project manager, to another phase or year the sponsor', () => {
    const p = scoped(), more = (x) => readPlan({ ...p, ...x }), third = { ...p.controls[0], id: 'K3', name: 'Shipped' };
    const base = more({ controls: [...p.controls, third] }), inside = readPlan({ ...base, items: [{ ...base.items[0], shares: { '*': { K1: 20, K3: 10, K2: 70 }, L2: { K2: 100 } } }] }), across = readPlan({ ...base, items: [{ ...base.items[0], shares: { '*': { K1: 40, K2: 60 }, L2: { K2: 100 } } }] });
    assert.equal(changeOf(base, inside, 5000).level, 'lead'); assert.equal(changeOf(base, across, 5000).level, 'sponsor'); assert.equal(changeOf(base, base, 5000).level, 'now'); const dear = changeOf(p, p, 200); assert.equal(dear.level, 'authority'); assert.equal(dear.over, 1000.01);
    assert.equal(changeOf(p, movePhase(p, 'F1', '2027-01-11', '2027-07-10').plan, 5000).level, 'sponsor');
});
test('a milestone counts as done only when it is accepted; open work moves, used money stays', () => {
    const p = scoped(), busy = readPlan({ ...p, activities: [{ id: 'T-001', milestone: 'K1', name: 'Unload', days: 5, after: [], parts: [part('F1', 0, 0, '2027-01-01', '2027-01-05', 100)] }] }), c = busy.costs[0]; assert.equal(milestoneProgress(busy, c, 'F1'), 99);
    const ok = readPlan({ ...busy, controls: busy.controls.map((k) => (k.id === 'K1' ? { ...k, done: { at: '2027-01-06', by: 'M', byName: 'M', note: '' } } : k)) }); assert.equal(milestoneProgress(ok, ok.costs[0], 'F1'), 100);
    const went = moveOpen(p, 'F1', 'F2', () => 0); assert.equal(phaseMoney(went, 'F2'), 1200.01); assert.equal(phaseMoney(moveOpen(p, 'F1', 'F2', () => 5), 'F1'), 300); assert.equal(phaseMoney(moveOpen(ok, 'F1', 'F2', () => 0), 'F1'), 300);
});
test('the first plan has one scope for each approved line, placed over the phases as approved', () => {
    const { lists } = fromGithub(), rough = [{ name: 'Phase 1', start: '2027-01-01', finish: '2027-06-30', pct: 33.33 }, { name: 'Phase 2', start: '2027-07-01', finish: '2027-12-31', pct: 66.67 }];
    const n = starterPlan({ lists, lines: [{ code: 'S', label: 'Machines', part: 'SL1', amount: 1000.01, note: '' }], rough, start: '2027-01-01', finish: '2027-12-31', name: 'Line', checks: ['initiation', 'execution'], must: [] });
    assert.equal(n.items.length, 1); assert.deepEqual([phaseMoney(n, 'F1'), phaseMoney(n, 'F2'), planTotal(n)], [333.3, 666.71, 1000.01]); assert.deepEqual(marksOf(n, 'I1').map((k) => k.code), suggested(lists, 'asset')); assert.ok(n.controls.filter((k) => !k.scope).every((k) => k.check)); assert.doesNotThrow(() => settlePlan(lists, n, n));
    const one = starterPlan({ lists, lines: [{ code: 'S', label: 'Machines', part: 'SL1', amount: 10, note: '' }], rough: [], start: '2027-01-01', finish: '2027-12-31', name: 'Line', checks: [], must: [] }); assert.equal(one.costs.filter((c) => c.total > 0).length, 1); assert.match(cost(one, 'Delivered').name, /S01/);
});
test('a phase over two budget years shares its money by days', () => {
    const p = make(); p.phases[0].end = '2028-06-30'; p.costs[1].parts[0].end = '2028-06-30'; const y = suggestYears(p, p.phases[0], 1); assert.deepEqual(Object.keys(y), ['2027', '2028']); assert.equal(Math.round(Object.values(y).reduce((a, b) => a + b, 0) * 100) / 100, phaseMoney(p, 'F1')); assert.equal(days('2027-01-01', '2027-12-31'), 365);
});

test('an item split by percentage pays each phase its part, to the cent', async () => {
    const { byPhase, sharesOf } = await import('../../src/shared/projectIdeas.ts');
    const item = { alloc: 'percent', shares: [{ wbs: '1', phase: 'F1', pct: 33.33 }, { wbs: '2', phase: 'F2', pct: 66.67 }], wbs: '1', phase: 'F1' };
    const out = byPhase([{ budget: 100.01, shares: sharesOf(item, {}) }], (l) => l.budget);
    assert.deepEqual(out.map((x) => [x.phase, x.amount]), [['F1', 33.33], ['F2', 66.68]]);
    assert.deepEqual(sharesOf({ ...item, alloc: 'line' }, { wbs: '2', phase: 'F2' }), [{ wbs: '2', phase: 'F2', pct: 100 }]);
});

test('what is missing names the place where it is put right', async () => {
    const { planGapList } = await import('../../src/shared/projectPlan.ts'), p = scoped(); p.phases[0].owner = null; for (const i of p.items) i.owner = null; const l = planGapList(p);
    assert.deepEqual(l.map((g) => g.text), planGaps(p, { startMonth: 1 })); assert.deepEqual(l.filter((g) => g.at === 'phase' && g.spot === 'owner').map((g) => g.id).includes('F1'), true); assert.ok(l.some((g) => g.at === 'scopeMarks' && g.spot === 'owner' && p.items.some((i) => i.id === g.id)));
});
