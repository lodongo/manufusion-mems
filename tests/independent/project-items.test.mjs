import assert from 'node:assert/strict';
import test from 'node:test';
import { fromGithub } from '../../backend/projectLists.ts';
import { recognized } from '../../backend/prjFiles.ts';
import { shareOut } from '../../src/shared/projectPlan.ts';
import { ATTRS, addLines, usualLines, attrsOf, bestOption, firstLines, itemGaps, mustDo, mustQuote, parseList, perYear, readNeedItems, readOptions, readProposals, settle, weighOption } from '../../src/shared/projectItems.ts';
import { DEFAULT_RULES, caseCost, enforceQuotes, readCase, weakReturn } from '../../src/shared/projectIdeas.ts';

const { lists } = fromGithub(), entries = (n) => lists[n].filter((x) => x.category);
test('the lists of GitHub are complete, coded once and described', () => {
    assert.ok(entries('needs').length >= 230 && entries('proposals').length >= 170 && entries('scope').length >= 150);
    for (const n of ['needs', 'proposals', 'scope']) { const l = lists[n]; assert.equal(new Set(l.map((x) => x.code)).size, l.length); for (const c of l.filter((x) => !x.category)) { const names = l.filter((x) => x.category === c.code).map((x) => x.name.toLowerCase()); assert.ok(names.length >= 3, c.name); assert.equal(new Set(names).size, names.length, c.name); } }
    for (const x of entries('needs')) for (const k of ['effect', 'aspect', 'benefit', 'driver']) assert.ok(attrsOf(lists.needs, x.code)[k], `${x.code} ${k}`);
    for (const x of entries('proposals')) assert.ok(attrsOf(lists.proposals, x.code).set, x.code); for (const x of entries('scope')) { const a = attrsOf(lists.scope, x.code); assert.ok(a.repeat === '1' ? a.run : a.part, x.code); assert.ok(!a.part || DEFAULT_RULES.scope.some((s) => s.code === a.part), x.code); }
    for (const set of Object.keys(ATTRS.proposals[0].values).filter((x) => x !== 'none')) { const p = entries('proposals').find((x) => attrsOf(lists.proposals, x.code).set === set); assert.ok(p && usualLines(lists, p.code, null).length >= 2 && firstLines(lists, p.code, null).length === 1, set); }
    assert.throws(() => parseList('needs', '# N01 | Name | Words here\nN02-01 | Other | Words here'), /not below/); assert.throws(() => parseList('needs', '# N01 | Name | Words here | effect=luck'), /choose from/);
});
test('a scope line that is there can be added again, and keeps its own name, price and rule', () => {
    const l = addLines(lists, addLines(lists, [], ['S04-01', 'S04-02'], null), ['S04-01', 'S04-01'], null); assert.deepEqual(l.map((x) => [x.code, x.label]), [['S04-01', 'Shipping or air freight'], ['S04-02', 'Transport insurance'], ['S04-01~2', 'Shipping or air freight 2'], ['S04-01~3', 'Shipping or air freight 3']]);
    assert.equal(readProposals([{ id: 'p1', name: 'P', lines: l }])[0].lines.length, 4); assert.equal(mustQuote({ nodeId: 'x', above: 0, lines: ['S04-01'] }, 'S04-01~3', 0), true); assert.equal(attrsOf(lists.scope, 'S04-01~2').part, attrsOf(lists.scope, 'S04-01').part);
});
test('phases share one total: a new share comes out of the others', () => {
    const p = (...l) => l.map((pct, i) => ({ name: 'Phase ' + (i + 1), start: '', finish: '', pct })), v = (l) => l.map((x) => x.pct);
    assert.deepEqual([v(shareOut(p(100, 0), 1, 40)), v(shareOut(p(50, 30, 20), 2, 40)), v(shareOut(p(100, 40))), v(shareOut(p(70))), v(shareOut(p(0, 0, 0)))], [[60, 40], [37.5, 22.5, 40], [71.43, 28.57], [100], [33.33, 33.33, 33.34]]);
});
const need = (x) => readNeedItems([{ id: 'n', code: 'N01-01', category: 'N01', name: 'Need', description: 'Long enough', effect: 'loses', yearly: 300, ...x }])[0];
test('money of a need: more output counts its margin, never its full sales', () => {
    assert.equal(need({ effect: 'earns', how: 'qty', yearQty: 100, price: 50, cost: 30 }).yearly, 2000); assert.equal(need({ effect: 'loses', how: 'qty', yearQty: 12, price: 50, cost: 30 }).yearly, 600); assert.equal(need({ effect: 'none' }).yearly, 0); assert.equal(need({ effect: 'earns', how: 'qty', yearQty: 5, price: 3, cost: 9 }).yearly, 0);
});
const line = (code, amount, x = {}) => ({ code, label: code, amount, part: 'SL1', ...x }), way = (option, lines, x = {}) => ({ id: `p${option}`, option, category: 'P01', code: 'P01-01', name: `Way ${option}`, description: 'Long enough', lines, ...x });
test('once is spread over the years of use, every year is averaged, and the options are compared', () => {
    assert.equal(perYear({ amount: 100, years: 5 }, 10), 50); assert.equal(perYear({ amount: 100, years: 0 }, 10), 100);
    const props = readProposals([way('A', [line('a', 1000), line('b', 50, { repeat: true, run: 'upkeep' })]), way('B', [line('a', 400), line('b', 100, { repeat: true })])]), o = readOptions([{ key: 'B', solvesPct: 50 }], props), w = o.map((x) => weighOption(x, props, [need({})], { life: 10, ratePct: 0 }));
    assert.deepEqual(w.map((x) => [x.invest, x.running, x.costYear, x.brings, x.gain, x.roi, x.roiLife, x.payback, x.npv]), [[1000, 50, 150, 300, 150, 15, 150, 4, 1500], [400, 100, 140, 150, 10, 2.5, 25, 8, 100]]); assert.equal(bestOption(w).key, 'A');
});
test('a chosen quote gives the amount, the rule cannot be switched off, and several give the middle', () => {
    const quotes = [100, 300, 200].map((price, i) => ({ id: `q${i}`, supplier: 'S', price, currency: 'KES', rate: 2 })), l = (x) => readProposals([way('A', [line('a', 9, { quotes, ...x })])])[0].lines[0]; assert.deepEqual([l({ pick: 'q1' }).amount, l({ pick: 'middle' }).amount, l({ pick: 'none' }).amount], [600, 400, 9]);
    const rule = { nodeId: 'org', above: 500, lines: ['x'] }; assert.deepEqual([mustQuote(rule, 'a', 499), mustQuote(rule, 'a', 500), mustQuote(rule, 'x', 0), mustQuote(null, 'x', 9e9)], [false, true, true, false]); const p = readProposals([way('A', [line('x', 1, { quote: false }), line('y', 1, { quote: true })])]); enforceQuotes(p, rule); assert.deepEqual(p[0].lines.map((y) => y.quote), [true, true]);
});
test('the recommended option becomes the scope, the running cost and the benefit of the case', () => {
    const c = readCase({ needItems: [need({ qty: 5, target: 1, uom: 'KG' })], proposals: [way('A', [line('a', 800), line('t', 200, { part: 'SH3', expense: true }), line('e', 40, { repeat: true, run: 'energy' })]), way('B', [line('a', 9e6)])], pick: 'A', contingencyPct: 10, plan: { life: 10, sources: [{ code: 'cash', pct: 100 }] } }, DEFAULT_RULES.scope);
    assert.deepEqual([c.costs.map((x) => [x.code, x.amount, x.expense]), c.plan.energy, c.plan.benefit, c.options.map((o) => o.name), c.chosen], [[['SL1', 800, false], ['SH3', 200, true]], 40, 300, ['Continue as today', 'Way A', 'Way B'], 1]); assert.equal(caseCost(c).capital, 880); assert.equal(weakReturn(c), false); assert.deepEqual([c.benefits[0].today, c.benefits[0].target], [5, 1]);
});
test('names and settings come from the list, and danger or duty may outweigh money', () => {
    const n = [need({ code: 'N06-01', category: 'N06', name: '', aspect: 'money' })], p = readProposals([way('A', [line('S15-01', 5, { repeat: false }), line('S09-01', 5, { repeat: true })])]); settle(lists, n, p); assert.deepEqual([n[0].aspect, n[0].name, p[0].lines[0].repeat, p[0].lines[1].repeat, p[0].lines[1].part], ['safety', 'Accident or injury happened', true, false, 'SH3']);
    assert.throws(() => settle(lists, [need({ code: 'N06-01', category: 'N01' })], []), /from the list/); assert.throws(() => settle(lists, [], readProposals([way('A', [line('S99-01', 1)])])), /scope lines from the list/);
    assert.deepEqual([mustDo({ safety: { before: 1, after: 4 } }), mustDo({ safety: { before: 3, after: 5 } }), mustDo({ quality: { before: 1, after: 5 } })], [['safety'], [], []]); assert.ok(itemGaps([], []).length === 2 && itemGaps([need({})], [], true).length === 1);
});
test('a file must be what its name says', () => { assert.ok(recognized(Buffer.from('%PDF-1.7'), 'application/pdf')); assert.ok(!recognized(Buffer.from('<html>'), 'application/pdf')); assert.ok(!recognized(Buffer.from('MZ..'), 'image/png')); });
