import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIST_NAMES, parseList } from '../../src/shared/projectItems.ts';
import { readPlan } from '../../src/shared/projectPlan.ts';
import { lay } from '../../src/shared/planLogic.ts';
import { crewFactor, draftOf, estimated, guesses, owned, quantityFactor, withGuess } from '../../src/shared/planGuess.ts';
import { adopt, readyList } from '../../src/shared/planReady.ts';
import { learned } from '../../backend/prjProofs.ts';

const lists = Object.fromEntries(LIST_NAMES.map((n) => [n, parseList(n, readFileSync(new URL(`../../backend/projectLists/${n}.txt`, import.meta.url), 'utf8'))]));
const make = (qty, people, end = '2028-12-31', more = {}) => readPlan({ form: 2, sequenced: true, workSetup: { start: '2027-01-04', end, workingDays: [1, 2, 3, 4, 5] }, phases: [{ id: 'F1', name: 'Buy', start: '2027-01-04', end: end ? '2027-12-31' : '' }, { id: 'F2', name: 'Install', start: end ? '2028-01-01' : '', end }], items: [{ id: 'I1', kind: 'asset', name: 'Packing line', phases: ['F1', 'F2'], category: 'C', subcategory: 'S', scope: { estimate: 'detailed', lines: [{ id: 'L1', kind: 'asset', name: 'Packing line', mode: 'fixed', quantity: qty, unit: 'EA', unitPrice: 100 }, { id: 'L2', kind: 'labor', name: 'Fitters', mode: 'fixed', quantity: 1, unitPrice: 10, people }].map((l) => ({ category: 'C', subcategory: 'S', ...l })) } }], ...more });
const about = { name: 'Line', size: 'medium', today: '2027-01-01' }, draft = (p, past = {}) => draftOf(p, lists, past, about), take = (p) => adopt(p, 'I1', lists, { marks: readyList(p, p.items[0], lists, 2).flatMap((g) => g.marks).filter((m) => m.on).map((m) => m.code), without: [], phases: {}, size: 2 }, '2027-01-01');

test('days follow the quantity, the crew and finished work, and typed days stay', () => {
    assert.ok(quantityFactor(make(1, 4).items[0]) === 1 && quantityFactor(make(200, 4).items[0]) === 3 && crewFactor(4) === 1 && crewFactor(8) < 1 && crewFactor(2) > 1 && crewFactor(0) === 1);
    const days = (p, past = {}) => { const q = take(p), g = guesses(q, lists, past), a = q.activities.find((x) => g[x.id]?.usual >= 5 && g[x.id].lap !== 100 && q.controls.find((k) => k.id === x.milestone).stage === 'install' && !x.fixed && !x.every); return { q, a, g: g[a.id] }; };
    const one = days(make(1, 4)), many = days(make(20, 4)), crew = days(make(20, 12)), past = days(make(1, 4), { [one.a.code]: { ratio: 2, n: 2 } }); assert.equal(one.g.days, one.g.usual); assert.ok(many.g.days > one.g.days && crew.g.days < many.g.days); assert.deepEqual([past.g.past, past.g.seen, past.g.days], [1.5, 2, Math.round(one.g.usual * 1.5)]);
    const typed = owned(many.q, { ...many.q, activities: many.q.activities.map((x) => (x.id === many.a.id ? { ...x, days: 77 } : x)) }), kept = readPlan(typed).activities.find((x) => x.id === many.a.id); assert.deepEqual([kept.own, withGuess(typed, lists, {}).activities.find((x) => x.id === many.a.id).days], [true, 77]);
    const bought = many.q.activities.find((x) => x.fixed && x.code); assert.equal(guesses(many.q, lists, {})[bought.id].qty, 1, 'waiting for others does not grow with the quantity');
});
test('a new scope gets a draft chart without a change of the plan', () => {
    const p = make(20, 4), was = JSON.stringify(p), x = draft(p); assert.equal(JSON.stringify(p), was); assert.deepEqual(x.open, ['I1']); assert.ok(x.plan.activities.length > 150 && x.plan.activities.some((a) => a.lap === 50) && x.plan.activities.some((a) => a.overlap));
    assert.deepEqual([...new Set(x.plan.controls.filter((k) => k.scope).map((k) => k.phase))].sort(), ['F1', 'F2'], 'the work is shared over the phases'); for (const n of x.phases) { assert.ok(n.days > 0 && n.row > 0 && n.given > 0); assert.equal(n.gap, n.days - n.given); } assert.equal(x.project.days, x.phases[0].days + x.phases[1].days);
    for (const k of x.plan.controls.filter((y) => y.scope)) assert.ok(x.marks[k.id], k.name);
});
test('overlaps come first when the time is short, and what is missing is said', () => {
    const wide = draft(make(20, 4, '2031-12-31')), short = draft(make(20, 4, '2028-02-15')); assert.ok(short.phases[1].gap > 0); assert.ok(short.phases[1].days < short.before[1].days, 'overlaps saved days'); assert.ok(wide.phases[1].gap < 0);
    const least = Math.min(...Object.values(short.slack)); assert.ok(least < 0); assert.ok(Math.min(...Object.values(draft(make(20, 4, '2031-12-31')).slack).filter((_, n) => n)) > -400);
    const k = wide.plan.controls.filter((y) => y.scope && y.phase === 'F2'), end = Math.max(...k.map((y) => Date.parse(wide.late.marks.get(y.id).end))); assert.ok(end <= Date.parse('2031-12-31')); for (const y of k) assert.ok(wide.late.marks.get(y.id).start >= wide.laid.marks.get(y.id).start);
});
test('phases without dates get none said as given', () => { const x = draft(make(5, 4, '')); assert.ok(x.project.days > 0); assert.deepEqual(x.phases.map((n) => n.given), [0, 0]); });
test('partial overlap starts inside the work before it and never ends before it', () => {
    const p = readPlan({ form: 2, sequenced: true, smart: { phase: 0, end: 0, risk: false }, workSetup: { start: '2027-01-04', workingDays: [1, 2, 3, 4, 5] }, phases: [{ id: 'F1', name: 'A', start: '2027-01-04', end: '2027-12-31' }], items: [{ id: 'I1', kind: 'asset', name: 'X', phases: ['F1'] }], controls: [{ id: 'K1', phase: 'F1', scope: 'I1', name: 'M', stage: 'install' }], activities: [['T-001', 10, 0], ['T-002', 10, 50], ['T-003', 2, 95]].map(([id, days, lap]) => ({ id, milestone: 'K1', name: `Work ${id}`, days, lap, parts: [{ phase: 'F1' }] })) }), w = lay(p).work;
    assert.deepEqual([w.get('T-001').end, w.get('T-002').start, w.get('T-002').end], ['2027-01-15', '2027-01-11', '2027-01-22']); assert.ok(w.get('T-003').end >= w.get('T-002').end && w.get('T-003').start > w.get('T-001').end);
});
test('taking the list uses the estimate for fresh work only', () => { const p = make(20, 4), q = estimated(p, take(p), lists, {}), g = guesses(q, lists, {}); assert.ok(q.activities.filter((a) => g[a.id] && !a.own).every((a) => a.days === g[a.id].days)); const again = estimated({ ...q, activities: q.activities.map((a) => ({ ...a, days: 9 })) }, { ...q, activities: q.activities.map((a) => ({ ...a, days: 9 })) }, lists, {}); assert.ok(again.activities.every((a) => a.days === 9)); });
test('only whole confirmed jobs teach, by code and without a project', () => {
    const row = (id, qty, more = {}) => ({ id, name: 'x', qty, total: 10, unit: 'm', had: 0, phase: 'F1', code: 'A08-01', plan: 2, ...more }), l = (date, rows, more = {}) => ({ project: 'P1', kind: 'site', status: 'confirmed', date, at: date, rows, ...more });
    assert.deepEqual(learned([l('2027-01-01', [row('T-1', 5)]), l('2027-01-02', [row('T-1', 2)]), l('2027-01-03', [row('T-1', 3)]), l('2027-01-01', [row('T-2', 4)]), l('2027-01-01', [row('T-3', 10, { had: 40 })]), l('2027-01-01', [row('T-4', 10)], { status: 'waiting' })]), { 'A08-01': { ratio: 1.5, n: 1 } });
});
