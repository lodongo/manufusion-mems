import assert from 'node:assert/strict';
import test from 'node:test';
import { WORK_DEFAULT, LEVELS_DEFAULT, levelResults, priceEntry, readEntry, readTerms, slaHours } from '../src/shared/serviceRates';
import { RULES_DEFAULT, addMeasure, readRules, ruleProblems, scoreOf, KPI_KEYS, type KpiKey, type Measure } from '../src/shared/supplierScore';

const raw = { currency: 'USD', rates: [{ name: 'Electrician', unit: 'hour', normal: 10, overtime: 15, double: 20, minHours: 0 }, { name: 'Call-out', unit: 'visit', normal: 50 }, { name: 'Night helper', unit: 'hour', normal: 6, overtime: 9, double: 12, minHours: 4 }], work: { ...WORK_DEFAULT, roundMin: 15 }, levels: LEVELS_DEFAULT, clock: 'always', targetPct: 95, materialPct: 10 };
const terms = readTerms(raw as never);
// 2026-12-21 is a Monday, 2026-12-26 a Saturday.
const at = (date: string, start: string, end: string, breakMin = 0, rate = 'R1', person = 'Ann Lee') => ({ date, person, rate, start, end, breakMin });
const price = (time: unknown[], extra: object = {}, prior: never[] = []) => priceEntry(terms, readEntry({ time, ...extra } as never, terms), prior);

test('a normal day with a break pays the hours worked', () => { const p = price([at('2026-12-21', '08:00', '17:00', 60)]); assert.deepEqual([p.hours, p.total], [{ normal: 8, overtime: 0, double: 0 }, 80]); });
test('work past the day is overtime, then double overtime', () => { const p = price([at('2026-12-21', '08:00', '22:00', 60)]); assert.deepEqual(p.hours, { normal: 8, overtime: 4, double: 1 }); assert.equal(p.total, 80 + 60 + 20); });
test('rest days and holidays use their own class', () => {
    assert.equal(price([at('2026-12-26', '09:00', '11:00')]).hours.double, 2);
    const t = readTerms({ ...raw, work: { ...raw.work, holidays: ['2026-12-21'], holidayClass: 'overtime' } } as never);
    assert.equal(priceEntry(t, readEntry({ time: [at('2026-12-21', '08:00', '10:00')] } as never, t)).hours.overtime, 2);
});
test('a shift over midnight belongs to the day it starts', () => { const t = readTerms({ ...raw, work: { ...raw.work, outsideIsOvertime: true } } as never), p = priceEntry(t, readEntry({ time: [at('2026-12-21', '22:00', '02:00')] } as never, t)); assert.deepEqual([p.totalHours, p.hours.overtime, p.time[0].date], [4, 4, '2026-12-21']); assert.equal(price([at('2026-12-21', '22:00', '02:00')]).totalHours, 4); });
test('a second timesheet never starts at the normal rate again', () => {
    const first = price([at('2026-12-21', '08:00', '16:00')]);
    const p = priceEntry(terms, readEntry({ time: [at('2026-12-21', '16:00', '17:00')] } as never, terms), first.time);
    assert.deepEqual(p.hours, { normal: 0, overtime: 1, double: 0 });
    const spelled = priceEntry(terms, readEntry({ time: [at('2026-12-21', '16:00', '17:00', 0, 'R1', 'ann  LEE')] } as never, terms), first.time);
    assert.equal(spelled.hours.overtime, 1, 'the same person written differently');
});
test('weekly limits, least hours, visits and materials', () => {
    const t = readTerms({ ...raw, work: { ...raw.work, weekHours: 40 } } as never), days = ['21', '22', '23', '24', '25'].map((d) => at(`2026-12-${d}`, '08:00', '16:00'));
    const sat = readTerms({ ...raw, work: { ...raw.work, weekHours: 32 } } as never);
    assert.equal(priceEntry(t, readEntry({ time: days } as never, t)).hours.normal, 40);
    assert.deepEqual(priceEntry(sat, readEntry({ time: days } as never, sat)).hours, { normal: 32, overtime: 8, double: 0 });
    assert.equal(price([at('2026-12-21', '08:00', '09:00', 0, 'R3')]).total, 24, 'four hours are paid');
    assert.equal(price([], { other: [{ rate: 'R2', date: '2026-12-21', quantity: 2 }], materials: [{ name: 'Cable', cost: 100 }] }).total, 210);
});
test('what cannot be right is refused', () => {
    assert.throws(() => price([at('2026-12-21', '08:00', '08:00')]), /start and end/);
    assert.throws(() => price([at('2026-12-21', '08:00', '09:00', 60)]), /break/);
    assert.throws(() => price([at('2026-12-21', '08:00', '09:00', 0, 'R2')]), /choose a rate/);
    assert.throws(() => price([at('2026-12-21', '06:00', '23:59')]), /16 hours/);
    assert.throws(() => readTerms({ ...raw, rates: [{ name: 'X1', unit: 'hour', normal: 10, overtime: 8, double: 20 }] } as never), /overtime cannot be below/);
});
test('service levels run on the agreed clock', () => {
    assert.equal(slaHours({ clock: 'always', work: terms.work }, '2026-12-21T16:00:00Z', '2026-12-22T09:00:00Z'), 17);
    assert.equal(slaHours({ clock: 'working', work: terms.work }, '2026-12-21T16:00:00Z', '2026-12-22T09:00:00Z'), 2);
    assert.equal(slaHours({ clock: 'working', work: terms.work }, '2026-12-25T16:00:00Z', '2026-12-28T09:00:00Z'), 2, 'the weekend does not count');
    const l = levelResults(terms, 'P1', { calledAt: '2026-12-21T08:00:00Z', respondedAt: '2026-12-21T08:30:00Z' }, '2026-12-21T13:00:00Z');
    assert.deepEqual(l.map((x) => x.state), ['met', 'missed', 'running'], 'a time that ran out is missed at once');
});
test('the score weighs only what could be measured', () => {
    const m = Object.fromEntries(KPI_KEYS.map((k) => [k, { good: 0, of: 0, count: 0 }])) as Record<KpiKey, Measure>;
    assert.equal(scoreOf(m, RULES_DEFAULT).score, null);
    addMeasure(m.delivery, 95, 100); assert.equal(scoreOf(m, RULES_DEFAULT).score, 100, 'the target is reached');
    addMeasure(m.quality, 49, 100); const s = scoreOf(m, RULES_DEFAULT);
    assert.equal(s.score, 77.8); assert.equal(s.band, 'watch'); assert.equal(s.measured, 2);
    assert.deepEqual(readRules({ good: 60, watch: 80 }).good, 90, 'bands in the wrong order fall back');
    assert.deepEqual(ruleProblems(RULES_DEFAULT as never), []); assert.equal(ruleProblems({ ...RULES_DEFAULT, watch: 95 } as never).length, 1);
});
