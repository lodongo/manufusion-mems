import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIST_NAMES, cleanAttrs, parseList, WORK_KEYS } from '../../src/shared/projectItems.ts';
import { addDays, changeOf, lean, planGaps, readPlan, rollUp, scheduled } from '../../src/shared/projectPlan.ts';
import { SCOPE_WORK, placeAll, withScopeWork } from '../../src/shared/scopeControl.ts';
import { adopt, readyList, waiting } from '../../src/shared/planReady.ts';
import { calendarOf, firstOf, forecast, lay, shareTime, supplyDays, tryWay, withSupply } from '../../src/shared/planLogic.ts';

const lists = Object.fromEntries(LIST_NAMES.map((n) => [n, parseList(n, readFileSync(new URL(`../../backend/projectLists/${n}.txt`, import.meta.url), 'utf8'))]));
const make = (name, kinds, phases = ['F1'], end = '2029-12-31') => {
    let p = readPlan({ form: 2, sequenced: true, workSetup: { start: '2027-01-04', end, workingDays: [1, 2, 3, 4, 5] }, phases: [{ id: 'F1', name: 'Buy and build', start: '2027-01-04', end: phases.length > 1 ? '2027-12-31' : end }, ...(phases.length > 1 ? [{ id: 'F2', name: 'Install', start: '2028-01-01', end }] : [])], controls: [{ id: 'K1', phase: 'F1', scope: 'I1', category: 'K04', code: 'K04-04', name: 'PO accepted', at: 'accepted' }, { id: 'K2', phase: phases[phases.length - 1], scope: 'I1', category: 'K07', code: 'K07-07', name: 'Installation complete', at: 'execution' }], items: [{ id: 'I1', kind: kinds[0], name, phases, category: 'C', subcategory: 'S', scope: { estimate: 'detailed', lines: kinds.map((kind, n) => ({ id: `L${n + 1}`, kind, name, mode: 'fixed', quantity: 1, unitPrice: 100, category: 'C', subcategory: 'S' })) } }] });
    p = withScopeWork(placeAll(p, 'I1'), ['I1']); return { ...p, phases: p.phases.map((f) => ({ ...f, end: f.id === 'F1' && phases.length > 1 ? '2027-12-31' : end })) };
};
const taken = (p, size = 2, without = []) => { const all = readyList(p, p.items[0], lists, size).flatMap((g) => g.marks); return adopt(p, 'I1', lists, { marks: all.filter((m) => m.on).map((m) => m.code), without, phases: {}, size }, '2027-01-01'); };
const mark = (p, x, code) => x.marks.get(p.controls.find((k) => k.code === code)?.id);

test('the lists are linked: every activity names a real milestone, days and an order', () => {
    const codes = new Set(lists.controls.filter((e) => e.category).map((e) => e.code)), l = lists.activities.filter((e) => e.category);
    assert.ok(codes.size >= 240 && l.length >= 590); assert.deepEqual(l.filter((e) => e.attrs.mark?.split(',').some((m) => !codes.has(m))).map((e) => e.code), []);
    assert.ok(l.filter((e) => e.attrs.mark).every((e) => Number(e.attrs.days) > 0 && Number(e.attrs.seq) > 0)); assert.deepEqual(Object.keys(WORK_KEYS).sort(), SCOPE_WORK.map((w) => w.key).sort());
    assert.deepEqual(SCOPE_WORK.map((w) => w.key).filter((k) => !l.some((e) => e.attrs.work === k)), []);
    for (const n of LIST_NAMES) { const names = new Set(); for (const e of lists[n]) { const k = `${e.category} ${e.name.toLowerCase()}`; assert.ok(!names.has(k), `${n}: ${k}`); names.add(k); } }
});
test('settings of an entry are checked', () => {
    assert.deepEqual(cleanAttrs('activities', { days: '12', mark: 'k05-02, K05-03', every: '1' }), { mark: 'K05-02,K05-03', days: '12', every: '1' });
    assert.throws(() => cleanAttrs('activities', { days: 'many' }), /number/); assert.throws(() => cleanAttrs('activities', { mark: 'X1' }), /codes/); assert.throws(() => cleanAttrs('controls', { words: 'two words' }), /single words/); assert.throws(() => cleanAttrs('controls', { stage: 'never' }), /list/);
});
test('a scope gets only what belongs to it', () => {
    const codes = (name, kinds, size = 2) => readyList(make(name, kinds), make(name, kinds).items[0], lists, size).flatMap((g) => g.marks).map((m) => m.code), office = codes('Office chairs', ['material']), line = codes('Bottling line filler', ['asset', 'service', 'labor']);
    assert.ok(!office.some((c) => /^K(16|19|22|24)/.test(c)) && line.some((c) => c.startsWith('K22')) && !line.some((c) => c.startsWith('K34')));
    assert.ok(codes('Bottling line filler', ['asset'], 1).length < codes('Bottling line filler', ['asset'], 3).length);
    assert.ok(codes('ERP software', ['service']).some((c) => c.startsWith('K11')) && codes('Warehouse building', ['service']).some((c) => c.startsWith('K16')));
});
test('nothing is received before it is bought, nor tested before it is installed', () => {
    for (const phases of [['F1'], ['F1', 'F2']]) {
        const p = taken(make('Bottling line filler', ['asset', 'service', 'labor'], phases, '2032-12-31')), x = lay(p), before = (a, b) => assert.ok(mark(p, x, a).hold < mark(p, x, b).start, `${a} before ${b}`);
        before('K03-02', 'K03-03'); before('K03-07', 'K04-01'); before('K04-04', 'K05-02'); before('K05-02', 'K05-04'); before('K05-04', 'K05-07'); before('K05-07', 'K07-06'); before('K07-07', 'K08-02');
        assert.ok(p.activities.every((a) => a.parts[0]?.start && a.parts[0].end >= a.parts[0].start)); const m = p.activities.find((a) => a.auto === 'I1:deliver'); assert.equal(p.controls.find((k) => k.id === m.milestone).code, 'K05-07');
        for (const w of ['overlap', 'shrink', 'longer']) { const q = tryWay({ ...p, phases: p.phases.map((f) => ({ ...f, end: addDays(f.start, 150) })) }, w).plan, y = lay(q); for (const [a, b] of [['K04-04', 'K05-02'], ['K05-04', 'K05-07'], ['K05-07', 'K07-06'], ['K07-07', 'K08-02']]) assert.ok(mark(q, y, a).end < mark(q, y, b).start, `${w}: ${a} before ${b}`); }
    }
});
test('accepted once: no work twice, saved dates are the same, and what a person set stays', () => {
    const p = taken(make('Bottling line filler', ['asset', 'service', 'labor'])), again = taken(p), read = rollUp(scheduled(readPlan(JSON.parse(JSON.stringify(lean(p))))));
    assert.equal(again.controls.length, p.controls.length); assert.equal(again.activities.length, p.activities.length); assert.equal(new Set(p.activities.map((a) => a.id)).size, p.activities.length); assert.equal(waiting(p, () => true).length, 0);
    assert.deepEqual(read.activities.map((a) => a.parts), p.activities.map((a) => a.parts)); assert.deepEqual(read.controls.map((k) => [k.id, k.date, k.stage, k.lap]), p.controls.map((k) => [k.id, k.date, k.stage, k.lap])); assert.equal(withScopeWork(p, ['I1']), p);
    const cut = taken(make('Office chairs', ['material']), 1, ['A25-03']); assert.ok(!cut.activities.some((a) => a.code === 'A25-03'));
});
test('office work counts working days and holidays, shipping counts every day', () => {
    const cal = calendarOf({ workSetup: { workingDays: [1, 2, 3, 4, 5] }, items: [{ scope: { lines: [{ labor: { week: [], special: [{ date: '2027-01-06', kind: 'holiday', yearly: true }] } }] } }] }), n = (d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
    assert.equal(cal.add(n('2027-01-04'), 5), n('2027-01-11')); assert.equal(cal.from(n('2027-01-09')), n('2027-01-11')); assert.equal(cal.on(n('2028-01-06')), false);
    const p = taken(make('Bottling line filler', ['asset'])), ship = p.activities.find((a) => a.name === 'Goods travel by the main transport'); assert.equal((Date.parse(ship.parts[0].end) - Date.parse(ship.parts[0].start)) / 86_400_000 + 1, ship.days);
});
test('three ways: side by side and faster keep the phase, longer moves its end, fixed times stay', () => {
    const base = taken(make('Warehouse building', ['service', 'labor'], ['F1', 'F2'], '2028-12-31')), p = scheduled({ ...base, phases: [{ ...base.phases[0], end: '2027-06-30' }, { ...base.phases[1], start: '2027-07-01', end: '2027-12-31' }] }), tight = lay(p).phases.reduce((s, f) => s + f.over, 0); assert.ok(tight > 0);
    assert.ok(planGaps(p, { startMonth: 1 }).some((g) => /Choose how it fits/.test(g)));
    const [a, b, c] = ['overlap', 'shrink', 'longer'].map((w) => tryWay(p, w)); assert.ok(a.over < tight && b.over < tight); assert.equal(c.over, 0); assert.deepEqual([a, b].map((x) => x.plan.phases.map((f) => f.end)), [p.phases, p.phases].map((l) => l.map((f) => f.end)));
    assert.ok(c.plan.phases[0].end > p.phases[0].end && c.plan.phases[1].start > c.plan.phases[0].end); assert.ok(b.plan.activities.every((x, n) => !x.fixed || x.days === p.activities[n].days)); assert.equal(changeOf(p, c.plan, 1e9).level, 'sponsor');
    const kept = { ...p, controls: p.controls.map((k) => ({ ...k, firm: true })) }; assert.equal(tryWay(kept, 'shrink').changed, 0); assert.equal(tryWay(kept, 'overlap').changed, 0);
    const s = shareTime(p, '2027-01-04', '2029-12-31'); assert.equal(s.phases[1].end, '2029-12-31'); assert.equal(s.phases[1].start, addDays(s.phases[0].end, 1)); assert.equal(lay(s).phases.reduce((t, f) => t + f.over, 0), 0);
});
test('reserves follow risky work and stay free at the end; the delivery time of the supplier replaces the usual one', () => {
    const p = taken(make('Bottling line filler', ['asset'])), x = lay(p), a = p.activities.find((y) => y.risk && y.fixed), y = x.work.get(a.id); assert.ok(y.hold > y.end); assert.ok(x.phases[0].limit < x.phases[0].end);
    assert.ok(lay({ ...p, smart: { ...p.smart, risk: false } }).finish < x.finish); const q = withSupply(p, 'I1', 200); assert.ok(Math.abs(supplyDays(q, 'I1') - 200) <= 3); assert.ok(q.activities.find((z) => z.id === a.id).fixed);
});
test('the approved plan stays, the forecast moves, and reserve is used first', () => {
    const p = taken(make('Bottling line filler', ['asset'])), first = p.controls.find((k) => k.scope === 'I1'), calm = forecast(p, '2027-01-04'); assert.equal(calm.slip.F1, 0); assert.deepEqual(calm.breaks, []);
    const late = forecast(p, '2027-03-15'); assert.ok(late.slip.F1 > 0); assert.ok(late.marks.get(first.id).end >= '2027-03-15'); assert.ok(late.slip.F1 < 71);
    const tight = { ...p, phases: p.phases.map((f) => ({ ...f, end: addDays(lay(p).phases[0].last, 5) })) }; assert.deepEqual(forecast(tight, '2027-09-01').breaks, ['F1']);
});
test('a milestone waits only for what the work needs first', () => {
    const p = taken(make('Bottling line filler', ['asset', 'labor'])), id = (c) => p.controls.find((k) => k.code === c).id, names = (c) => firstOf(p, id(c)).map((k) => k.code);
    assert.ok(names('K05-07').includes('K05-04')); assert.ok(!names('K21-03').includes('K20-03')); const done = { ...p, controls: p.controls.map((k) => (k.code === 'K05-07' ? k : { ...k, done: { at: '2027-02-01T00:00:00Z', byName: 'A', note: '' } })) }; assert.deepEqual(firstOf(done, id('K05-07')), []);
});
test('a plan that did not choose the logic keeps its dates', () => {
    const p = make('Bottling line filler', ['asset']); assert.equal(p.smart, undefined); assert.equal(readPlan(p).smart, undefined); const q = scheduled(p); assert.equal(q.controls[1].stage, undefined);
});
