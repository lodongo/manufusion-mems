import test from 'node:test';
import assert from 'node:assert/strict';
import { attributeQuestions, briefGaps, followScope, fromSheet, pointsOf, scoreAnswers, startBrief, PAST } from '../../src/shared/scopeRfp.ts';

const lines = [{ key: 'S1-1', name: 'Filler', type: 'asset', qty: 1, unit: 'EA', attributes: [{ name: 'Capacity', value: '1,000', unit: 'bph' }, { name: 'Noise', value: '80', unit: 'dB' }, { name: 'Colour', value: 'Blue', unit: '' }] }];
test('every attribute of the scope becomes a question that scores by how close the offer comes', () => {
    const [cap, noise, colour] = attributeQuestions(lines); assert.deepEqual([cap.rule, cap.target, noise.rule, colour.kind], ['min', 1000, 'max', 'choice']);
    assert.deepEqual([1000, 1200, 850, 700, 500].map((v) => pointsOf(cap, { value: String(v) })), [100, 100, 50, 0, 0]); assert.deepEqual(['same', 'equal', 'other'].map((v) => pointsOf(colour, { value: v })), [100, 70, 0]);
});
test('the same answers always give the same score, a missed mandatory point puts the offer out, a new supplier is not scored on past results', () => {
    const b = startBrief(lines, '2030-01-01'), full = Object.fromEntries(b.questions.filter((q) => q.id !== PAST).map((q) => [q.id, { value: q.kind === 'number' ? String(q.target) : q.choices.find((c) => c.points === 100).id }])), s = scoreAnswers(b, full, null);
    assert.deepEqual([s.technical, s.supplier, s.score, s.passed], [100, 100, 100, true]); assert.deepEqual(scoreAnswers(b, full, null), s); assert.ok(scoreAnswers(b, full, 60).supplier < 100);
    const must = b.questions.find((q) => q.must), out = scoreAnswers(b, { ...full, [must.id]: { value: must.kind === 'yesno' ? 'no' : must.choices.at(-1).id } }, null); assert.deepEqual([out.passed, out.out], [false, [must.text]]);
});
test('weights add up to 100, and the settings of the team stay when the scope changes', () => {
    const b = startBrief(lines, '2030-01-01'); b.visit = false; assert.deepEqual(briefGaps(b, lines, '2029-01-01'), []); assert.match(briefGaps({ ...b, weights: { technical: 50, supplier: 20, price: 20 } }, lines, '2029-01-01')[0], /add up to 90/);
    b.questions[0] = { ...b.questions[0], must: true, weight: 9 }; const next = followScope(b, [{ ...lines[0], attributes: [{ name: 'Capacity', value: '1200', unit: 'bph' }] }]).questions.filter((q) => q.source === 'attribute'); assert.deepEqual([next.length, next[0].target, next[0].must, next[0].weight], [1, 1200, true, 9]);
});
test('the Excel template takes numbers, choices and yes or no, and names every wrong row', () => {
    const r = fromSheet([['Technical', 'Safety', 'Filler', 'Emergency stop on every side', 'Yes or no', '', '', '', '', '', 'Yes', '5', 'No'], ['Technical', '', '', 'Width', 'Number', 'At most', '2,400', '', 'mm', '', 'No', '6', ''], ['Supplier', '', '', 'Service office', 'Choices', '', '', '', '', 'In this city=100; Abroad=0', '', '', 'Yes'], ['Technical', '', 'Nothing', 'Wrong item', 'Number', '', '5', '', '', '', '', '', ''], ['Technical', '', '', 'Example: skipped', 'Number']], lines, 4);
    assert.deepEqual(r.questions.map((q) => [q.id, q.kind, q.must, q.line ?? '']), [['X-4', 'yesno', true, 'S1-1'], ['X-5', 'number', false, ''], ['X-6', 'choice', false, '']]); assert.equal(r.questions[1].zero, 3120); assert.equal(r.problems.length, 1);
});
