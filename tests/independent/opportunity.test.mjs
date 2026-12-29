import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_OPP, analyse, annualOf, evidenceOf, oppGap, periodName, readOppLine, readOppRules, settleOpp, trendOf, usualStart } from '../../src/shared/opportunity.ts';
import { changeText, itemGaps, lossYear, readNeedItems, readProposals, seedMarks, track } from '../../src/shared/projectItems.ts';

const line = (x) => readOppLine({ id: 'a', label: 'Unplanned stops', effect: 'loses', every: 'month', count: 6, ...x });
test('six months of figures, or their total, give the same year', () => {
    const each = line({ calc: 'qty', uom: 'HR', price: 1000, values: [10, 20, 30, 10, 20, 30] }), total = line({ calc: 'qty', uom: 'HR', price: 1000, mode: 'total', total: 120 });
    assert.deepEqual([annualOf(each).quantity, annualOf(each).yearly, annualOf(total).yearly], [240, 240_000, 240_000]);
    assert.equal(annualOf(line({ values: [100, null, '', 100] })).yearly, 1200, 'a blank month is not known, so it does not lower the year');
    assert.equal(annualOf(line({ values: [100, 0, 100, 0], count: 4 })).yearly, 600, 'a zero month counts');
    assert.equal(annualOf(line({ every: 'day', count: 10, mode: 'total', total: 100, days: 300 })).yearly, 3000);
    const m = line({ effect: 'earns', calc: 'margin', uom: 'EA', price: 50, cost: 30, every: 'year', count: 1, mode: 'total', total: 100, share: 50 }); assert.deepEqual([annualOf(m).full, annualOf(m).yearly], [2000, 1000]);
});
test('periods have names, a usual start, a trend and a measure of how sure they are', () => {
    assert.equal(usualStart('loss', 'month', 6, '2026-12-29'), '2026-06-01'); assert.equal(usualStart('gain', 'month', 6, '2026-12-29'), '2027-01-01'); assert.equal(usualStart('loss', 'day', 7, '2026-12-29'), '2026-12-22');
    assert.equal(periodName({ start: '2026-06-01', every: 'month' }, 5), 'Nov 2026'); assert.equal(periodName({ start: '2026-01-01', every: 'quarter' }, 1), 'Apr 26 to Jun 26'); assert.equal(periodName({ start: '', every: 'week' }, 1), 'Week 2');
    assert.equal(trendOf(line({ values: [10, 10, 20, 20] })), 100); assert.equal(trendOf(line({ values: [10, 10] })), null);
    assert.deepEqual([evidenceOf(line({ source: 'measured', values: [1, 1, 1, 1, 1, 1] })), evidenceOf(line({ source: 'estimate', mode: 'total', total: 9, count: 12 }))], [50, 40]);
});
test('old needs keep their money as one line, and new ones add up', () => {
    const old = readNeedItems([{ id: 'n', name: 'Need', effect: 'loses', yearly: 300 }])[0]; assert.deepEqual([old.yearly, old.opp.length, old.opp[0].mode, old.effect], [300, 1, 'total', 'loses']);
    assert.equal(readNeedItems([old])[0].opp.length, 1); assert.equal(readNeedItems([{ ...old, opp: [] }])[0].yearly, 0, 'a removed line stays removed');
    const n = readNeedItems([{ id: 'n', name: 'Need', effect: 'loses', opp: [line({ mode: 'total', total: 60 }), line({ id: 'b', label: 'More output', effect: 'earns', every: 'year', count: 1, mode: 'total', total: 500, share: 50 }), line({ id: 'c', mode: 'total', total: 60, share: 50 })] }])[0];
    assert.deepEqual([n.yearly, n.effect, lossYear([n])], [120 + 250 + 60, 'earns', 240]);
    const v = analyse([n]); assert.deepEqual([v.losses, v.gains, v.rows[0].pct, v.few], [180, 250, 58.1, 2]);
    assert.match(itemGaps([{ ...n, code: 'N', description: 'Long enough', opp: [], yearly: 0 }], [], true).join(), /opportunity analysis/);
});
test('the kinds come from the organization and are checked', () => {
    assert.deepEqual(readOppRules(undefined), DEFAULT_OPP); assert.deepEqual(readOppRules(JSON.parse(JSON.stringify(DEFAULT_OPP))), DEFAULT_OPP);
    assert.throws(() => readOppRules({ ...DEFAULT_OPP, days: 400 }), /366/); assert.throws(() => readOppRules({ ...DEFAULT_OPP, measures: DEFAULT_OPP.measures.filter((x) => x.effect === 'loses') }), /one gain/);
    const need = (l) => ({ id: 'n', name: 'Need', opp: [l] }), good = need(line({ measure: 'STOP', mode: 'total', total: 1 })); settleOpp([good], [], { ...DEFAULT_OPP, days: 300 }); assert.equal(good.opp[0].days, 300);
    assert.throws(() => settleOpp([need(line({ measure: 'NOPE', mode: 'total', total: 1 }))], [], DEFAULT_OPP), /from the list/);
    assert.match(oppGap(line({ calc: 'qty', total: 1, mode: 'total' })), /unit/); assert.match(oppGap(line({ calc: 'margin', uom: 'EA', price: 5, cost: 5, total: 1, mode: 'total' })), /above the cost/); assert.match(oppGap(line({})), /one figure/);
});
test('each row remembers who added it and who changed it, whatever the browser sent', () => {
    const way = (lines) => readProposals([{ id: 'p', name: 'Line', code: 'P', description: 'Long enough', lines }]), who = (by) => ({ by, byName: by, at: '2026-12-29' }), l = (code, amount, x = {}) => ({ code, label: code, amount, ...x });
    const was = { needs: [], proposals: way([l('S1', 10), l('S2', 20)]) }; seedMarks(was, { needs: [], proposals: was.proposals }, who('IDEA')); track({ needs: [], proposals: [] }, was, who('IDEA'));
    const now = { needs: [], proposals: way([l('S1', 15, { mark: who('FAKE') }), l('S3', 30)]) }, told = track(was, now, who('PM'));
    assert.deepEqual(told.map((c) => [c.kind, c.act, c.id, c.from, c.to]), [['cost', 'changed', 'S1', 10, 15], ['cost', 'added', 'S3', 0, 30], ['cost', 'removed', 'S2', 20, 0]]);
    assert.deepEqual([now.proposals[0].lines[0].mark.by, now.proposals[0].lines[0].mark.edBy, now.proposals[0].lines[1].mark.by, now.proposals[0].mark.by], ['IDEA', 'PM', 'PM', 'IDEA']); assert.equal(changeText(told[0]), 'cost item changed: S1, 10 to 15');
    assert.equal(track(now, { needs: [], proposals: readProposals(now.proposals) }, who('X')).length, 0, 'nothing changed, nothing told');
});
