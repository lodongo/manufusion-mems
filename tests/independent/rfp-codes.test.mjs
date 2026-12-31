import test from 'node:test';
import assert from 'node:assert/strict';
import { briefFixes, followScope, startBrief } from '../../src/shared/scopeRfp.ts';
import { codify, keepCodes, rfpCode } from '../../src/shared/rfpCodes.ts';

const A = (name, value) => ({ name, value, unit: '' }), line = (attributes) => [{ key: 'L1', name: 'Filler', type: 'asset', qty: 1, unit: 'EA', attributes }, { key: 'L2', name: 'Fitting', type: 'service', qty: 1, unit: '', attributes: [] }], lines = line([A('Capacity', '1000'), A('Noise', '80'), A('Colour', 'Blue')]);
const own = (id, more = {}) => ({ id, part: 'technical', group: 'Delivery', text: 'Own ' + id, source: 'extra', kind: 'yesno', unit: '', rule: 'min', target: 0, zero: 0, choices: [], must: false, weight: 5, proof: false, ...more }), codeOf = (b, id) => b.questions.find((q) => q.id === id)?.code;
test('every requirement has one code, and a standard one has the same code everywhere', () => {
    const b = codify(startBrief(lines, ''), lines), all = b.questions.map((q) => q.code); assert.equal(new Set(all).size, all.length); assert.ok(all.every((c) => /^(TEC|SUP)-[A-Z0-9]{3}(-[A-Z]{2}\d{2})?-\d{3}$/.test(c)), all.join());
    assert.deepEqual(b.questions.slice(0, 3).map((q) => q.code), ['TEC-SPC-AS01-001', 'TEC-SPC-AS01-002', 'TEC-SPC-AS01-003']); const other = [{ ...lines[1], type: 'labor' }]; assert.equal(codeOf(codify(startBrief(other, ''), other), 'T-LATE'), codeOf(b, 'T-LATE')); assert.deepEqual(codify(b, lines), b, 'the same again');
});
test('codes stay when others go, and a removed code is not used again', () => {
    const b = codify({ ...startBrief(lines, ''), questions: [...startBrief(lines, '').questions, own('X-1'), own('X-2'), own('X-3', { line: 'L2', group: 'Safety checks' })] }, lines); assert.deepEqual([codeOf(b, 'X-1'), codeOf(b, 'X-2'), codeOf(b, 'X-3')], ['TEC-DEL-101', 'TEC-DEL-102', 'TEC-SAF-SV02-101']);
    const saved = keepCodes({ ...b, codes: undefined, questions: [...b.questions.filter((q) => q.id !== 'X-2').map((q) => ({ ...q, code: 'TEC-DEL-999' })), own('X-4')] }, b, lines); assert.deepEqual([codeOf(saved, 'X-1'), codeOf(saved, 'X-4')], ['TEC-DEL-101', 'TEC-DEL-103'], 'codes of a browser are not taken');
    const less = line([A('Noise', '80'), A('Colour', 'Red'), A('Power', '9')]), next = codify(followScope(saved, less), less).questions.filter((q) => q.source === 'attribute').map((q) => q.code); assert.deepEqual(next, ['TEC-SPC-AS01-002', 'TEC-SPC-AS01-003', 'TEC-SPC-AS01-004']);
});
test('every open point names the place where it is put right', () => { const b = startBrief(lines, ''); assert.deepEqual(briefFixes(b, lines, '2029-01-01').map((x) => x.to), ['needBy', 'visitPlace']); assert.equal(rfpCode('PRJ_2026_000001-S01', 'PRJ_2026_000001__I1__2'), 'PRJ_2026_000001-S01-RFP2'); });
