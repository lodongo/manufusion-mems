import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gainIn, leversOf, shareOf, togetherOf, topOf, type LeverArea } from './maturityLevers.ts';
import { stagesOf, DEFAULT_GATE } from './maturityStages.ts';
import { proofFlags } from './maturityAssess.ts';

const c = (code: string, themeCode: string, level: number | null, more = {}) => ({ code, title: code, themeCode, level, left: 1, todo: 'Do it', ...more });
const area = (sectionId: string, siteId: string, criteria: LeverArea['criteria'], more: Partial<LeverArea> = {}): LeverArea => ({ sectionId, siteId, place: sectionId, siteName: siteId, code: 'P', program: '5S', runId: 'r' + sectionId, score: 2, target: 3, criteria, lockedTheme: '', nextStage: '', due: '', submitted: false, owner: true, moves: 1, ...more });
test('a lever is worth what it adds to the result, and critical points come first', () => {
    const a = area('A', 'S1', [c('a1', 't1', 2), c('a2', 't1', 4), c('b1', 't2', 2, { critical: true })]), b = area('B', 'S1', [c('a1', 't1', 3)]), z = area('Z', 'S2', [c('a1', 't1', 3)]);
    assert.equal(shareOf([a, b, z], a), 0.25); assert.equal(shareOf([a, b, z], z), 0.5); assert.equal(gainIn(a.criteria, 'a1', 1), 6.25); assert.equal(gainIn(a.criteria, 'b1', 1), 12.5);
    const l = leversOf({ areas: [a, b, z], actions: [{ id: 'x', sectionId: 'A', code: 'P', criterionCode: 'a1', title: 'Fix', person: 'Ann', dueDate: '2026-01-01', planLevel: 4, waits: false }], figures: [{ sectionId: 'Z', code: 'P', criterionCode: 'a1', name: 'Late', now: '5', next: '3', level: 3, to: 4, link: 'x' }], ideas: [], today: '2026-02-01' });
    const by = (id: string) => l.find((x) => x.id.startsWith(id))!; assert.equal(l[0].kind, 'critical'); assert.equal(by('critical|A').to, 3); assert.equal(by('critical|A').gain, 3.13); assert.equal(by('action|x').gain, 3.13); assert.ok(by('action|x').late); assert.equal(by('figure|Z').gain, 12.5); assert.ok(!l.some((x) => x.id === 'criterion|A|a1'), 'one entry for each criterion');
    assert.equal(togetherOf([by('action|x'), { ...by('action|x'), stake: true }]), 3.1);
});
test('the top list is mixed, and work without a direct effect is marked as at stake', () => {
    const l = leversOf({ areas: [area('A', 'S1', Array.from({ length: 40 }, (_, i) => c(`c${i}`, 't1', 2)), { moves: 0, owner: false, due: '2026-02-03' })], actions: [], figures: [], ideas: [{ sectionId: 'A', code: 'P' }], today: '2026-02-01' }), top = topOf(l);
    assert.equal(top.length, 20); assert.ok(top.filter((x) => x.stake).length <= 8); for (const k of ['engage', 'owner', 'submit', 'idea']) assert.ok(top.some((x) => x.kind === k && x.stake), k);
});
test('a critical criterion below level 3 keeps the next stage closed', () => {
    const p = { stages: [{ code: 'A', name: 'A' }, { code: 'B', name: 'B' }], themes: [{ code: 't', name: 'T' }], criteria: [...Array.from({ length: 30 }, (_, i) => ({ code: `x${i}`, themeCode: 't', stage: 'A' })), { code: 'k', themeCode: 't', stage: 'A', title: 'Exit free', critical: true }, { code: 'b', themeCode: 't', stage: 'B' }] };
    const at = (k: number | null) => stagesOf(p, DEFAULT_GATE, [], (code) => (code === 'k' ? k : code === 'b' ? null : 5)); assert.equal(at(3)[1].open, true); assert.equal(at(2)[1].open, false); assert.deepEqual(at(2)[0].gaps, [{ code: 'k', title: 'Exit free' }]); assert.equal(at(null)[1].open, false, 'an unanswered critical point blocks the next stage');
});
test('proof that was used twice, is old or came along is shown', () => {
    const file = (id: string, more = {}) => ({ id, name: id, hash: id, ...more }), r = (criterionCode: string, ...attachments: object[]) => ({ criterionCode, attachments });
    const f = proofFlags([r('c1', file('1', { origin: 'same', takenAt: '2026-05-01' }), file('9')), r('c2', file('2', { origin: 'same', takenAt: '2025-01-01' }))], [r('c1', file('9'))], '2026-04-01', '2026-05-10');
    assert.deepEqual(f['1'], { also: ['c2'], old: false, before: false, date: '2026-05-01' }); assert.ok(f['2'].old); assert.ok(f['9'].before); assert.equal(f['9'].date, '');
});
