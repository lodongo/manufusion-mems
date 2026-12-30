import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FOLLOW, LIST_NAMES, cleanAttrs, parseList } from '../../src/shared/projectItems.ts';
import { readPlan, strangers } from '../../src/shared/projectPlan.ts';
import { adopt, moveMarks } from '../../src/shared/planReady.ts';
import { placeAll, withScopeWork } from '../../src/shared/scopeControl.ts';
import { followed, standings, TRAIL } from '../../src/shared/planTrack.ts';

const lists = Object.fromEntries(LIST_NAMES.map((n) => [n, parseList(n, readFileSync(new URL(`../../backend/projectLists/${n}.txt`, import.meta.url), 'utf8'))]));
const base = () => { const p = readPlan({ form: 2, sequenced: true, phases: [{ id: 'F1', name: 'Buy', start: '2027-01-04', end: '2027-12-31' }, { id: 'F2', name: 'Install', start: '2028-01-01', end: '2028-12-31' }], items: [{ id: 'I1', kind: 'asset', name: 'Solar', phases: ['F1'], scope: { estimate: 'detailed', lines: [['L1', 'asset', 300], ['L2', 'material', 100]].map(([id, kind, unitPrice]) => ({ id, kind, name: id, mode: 'fixed', quantity: 2, unitPrice, category: 'C', subcategory: 'S' })) } }], controls: [{ id: 'K1', phase: 'F1', scope: 'I1', category: 'K04', code: 'K04-02', name: 'PO approved', at: 'po_ok' }, { id: 'K2', phase: 'F1', scope: 'I1', category: 'K05', code: 'K05-06', name: 'Delivered', at: 'delivered' }, { id: 'K3', phase: 'F1', scope: 'I1', category: 'K07', code: 'K07-07', name: 'Installed', at: 'execution' }] }); return withScopeWork(placeAll(p, 'I1'), ['I1']); };
const all = (upTo) => Object.fromEntries(TRAIL.map((k, n) => [k, n <= TRAIL.indexOf(upTo) ? { pct: 100, at: `2027-02-${String(n + 1).padStart(2, '0')}` } : { pct: 0, at: '' }]));
const buy = (id, line, kind, facts, qty = 2) => ({ id, phase: 'F1', items: ['I1'], cover: [{ item: 'I1', line, kind, qty }], facts, amount: 1 }), known = { project: { plan_ok: { pct: 100, at: '' } }, scopes: { I1: { scope_ok: { pct: 100, at: '' } } } };

test('an order moves its milestone by itself, and a line nobody asked for holds it back', () => {
    const p = base(), one = standings(p, lists, [buy('A', 'L1', 'asset', all('po_ok'))], known); assert.equal(one.K1.pct, 75); assert.equal(one.K2.pct, 0); assert.equal(one.K3, undefined, 'installation has no record behind it');
    const two = standings(p, lists, [buy('A', 'L1', 'asset', all('po_ok')), buy('B', 'L2', 'material', all('po_ok'))], known); assert.equal(two.K1.pct, 100); assert.deepEqual(two.K1.buys, ['A', 'B']); assert.equal(two.K1.at, '2027-02-07');
    assert.equal(standings(p, lists, [buy('A', 'L1', 'asset', all('po_ok'), 1), buy('B', 'L2', 'material', all('po_ok'))], known).K1.pct, 62.5, 'half the quantity is half the line');
});
test('received is what the receipt says, not the step the order waits at', () => {
    const p = base(), f = { ...all('accepted'), delivered: { pct: 50, at: '' }, invoiced: { pct: 99, at: '' } }, x = standings(p, lists, [buy('A', 'L1', 'asset', f), buy('B', 'L2', 'material', f)], known); assert.equal(x.K2.pct, 50);
    const work = p.activities.find((a) => a.auto === 'I1:deliver'); assert.equal(x[work.id].key, 'inspected'); assert.ok(x[work.id].pct < 100);
});
test('the plan follows, opens again when an order is cancelled, and keeps what people accepted and closed', () => {
    const p = base(), on = standings(p, lists, [buy('A', 'L1', 'asset', all('po_ok')), buy('B', 'L2', 'material', all('po_ok'))], known), a = followed(p, on, '2027-02-20T00:00:00Z'), k = a.plan.controls.find((x) => x.id === 'K1'); assert.deepEqual([k.done.by, k.done.at], ['mems', '2027-02-07']); assert.equal(a.plan.controls.find((x) => x.id === 'K3').done, null);
    assert.equal(followed(a.plan, on, '').changes.length, 0, 'nothing to write twice'); const off = standings(a.plan, lists, [buy('B', 'L2', 'material', all('po_ok'))], known); assert.equal(followed(a.plan, off, '').plan.controls.find((x) => x.id === 'K1').done, null);
    const person = { ...p, controls: p.controls.map((x) => (x.id === 'K1' ? { ...x, done: { at: '2027-01-05', by: 'U1', byName: 'A', note: '' } } : x)) }; assert.equal(followed(person, off, '').plan.controls[0].done.by, 'U1'); const shut = { ...p, phases: p.phases.map((f) => ({ ...f, status: 'closed' })) }; assert.equal(followed(shut, on, '').changes.length, 0);
});
test('chosen from the whole list: a category with exactly its ticked activities, also own ones', () => {
    const own = { ...lists, controls: [...lists.controls, { code: 'KX01', category: '', name: 'Own group', description: 'Own steps', attrs: { stage: 'test' }, active: true, local: true }, { code: 'KX01-X01', category: 'KX01', name: 'Own milestone', description: 'Own step', attrs: { seq: '90' }, active: true, local: true }], activities: [...lists.activities, { code: 'A02-X01', category: 'A02', name: 'Own work', description: 'Own activity', attrs: { mark: 'KX01-X01', days: '4', seq: '90', track: 'paid' }, active: true, local: true }] };
    const p = adopt(base(), 'I1', own, { marks: ['KX01-X01', 'K04-03'], without: [], phases: {}, size: 2, exact: { work: ['A02-X01'], phase: 'F1' } }, '2027-01-01'), k = p.controls.find((x) => x.code === 'KX01-X01'); assert.equal(k.stage, 'test'); assert.deepEqual(p.activities.filter((a) => a.milestone === k.id).map((a) => [a.code, a.days]), [['A02-X01', 4]]);
    assert.equal(p.items[0].adopted, undefined, 'its ready list still waits'); assert.equal(p.activities.filter((a) => a.milestone === p.controls.find((x) => x.code === 'K04-03').id).length, 0); assert.equal(standings(p, own, [], known)[k.id].key, 'work', 'a milestone whose work is all followed is followed too');
    assert.deepEqual(cleanAttrs('activities', { mark: 'KX01-X01', track: 'paid' }), { mark: 'KX01-X01', track: 'paid' }); assert.throws(() => cleanAttrs('controls', { track: 'guess' }), /list/); assert.ok(lists.controls.filter((e) => e.attrs.track || e.attrs.step).every((e) => (e.attrs.track ?? e.attrs.step) in FOLLOW));
});
test('milestones move to another phase with their activities, and people outside the team are chosen on purpose', () => {
    const p = base(), x = moveMarks(p, ['K3'], 'F2', () => ''); assert.equal(x.moved, 1); assert.deepEqual(x.plan.items[0].phases, ['F1', 'F2']); assert.ok(x.plan.activities.filter((a) => a.milestone === 'K3').every((a) => a.parts[0].phase === 'F2')); assert.deepEqual(moveMarks(p, ['K3'], 'F2', () => 'Work has started.').stay, ['Work has started.']);
    const q = { ...p, items: p.items.map((i) => ({ ...i, owner: { uid: 'Z', name: 'Zed' } })) }; assert.deepEqual(strangers(q, ['A'], [p]), ['Zed']); assert.deepEqual(strangers(q, ['Z'], [p]), []); assert.deepEqual(strangers(q, ['A'], [q]), []); assert.deepEqual(strangers(readPlan({ ...q, items: q.items.map((i) => ({ ...i, owner: { ...i.owner, outside: true } })) }), ['A'], [p]), []);
});
test('a buying milestone is never recorded by hand, also before its scope has lines', () => {
    const p = base(), bare = { ...p, items: p.items.map((i) => ({ ...i, scope: undefined, category: '', subcategory: '' })) }; assert.equal(standings(bare, lists, [], known).K1.pct, 0); assert.equal(standings(bare, lists, [{ ...buy('A', '', '', all('po_ok')), cover: [], items: ['I1'] }], known).K1.pct, 100);
});
