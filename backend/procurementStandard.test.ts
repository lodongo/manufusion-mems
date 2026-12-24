import assert from 'node:assert/strict';
import test from 'node:test';
import { amendmentProblems, effectiveLimits, fxDifference, landedByLine, landedForReceipt, readAdditions, readMilestones, registryFactor, servicePart, STANDARD, strictest, type UnitDef } from '../src/shared/procurementStandard';
import { escalationTarget } from './approvalCover';

const add = (kind: string, value: number, startsOn = '2026-01-01') => ({ kind, value, startsOn, title: '', source: 'Procurement regulation 5' });

test('legal additions only ever tighten the standard, from their start date', () => {
    const list = readAdditions([add('min_quotes', 5), add('max_advance_pct', 10), add('standstill_days', 7), add('openers', 4, '2027-01-01')]);
    const l = effectiveLimits('public', list, '2026-06-01');
    assert.equal(l.minQuotes, 5);
    assert.equal(l.maxAdvancePct, 10);
    assert.equal(l.standstillDays, 14, 'a shorter wait never replaces the standard');
    assert.equal(l.openers, STANDARD.public.openers, 'not in force yet');
    assert.equal(effectiveLimits('public', list, '2027-01-01').openers, 4);
    assert.throws(() => readAdditions([add('min_quotes', 2)]), /3 to 20/);
    assert.throws(() => readAdditions([add('max_advance_pct', 30)]), /0 to 20/);
    assert.throws(() => readAdditions([{ ...add('min_quotes', 5), source: '' }]), /law or regulation/);
});

test('a purchase for several legal entities follows the strictest limit of each', () => {
    const s = strictest([{ ...STANDARD.private, maxAdvancePct: 5 }, STANDARD.public]);
    assert.deepEqual([s.openers, s.independentOpener, s.evaluationDays, s.standstillDays, s.maxAdvancePct], [3, true, 30, 14, 5]);
});

test('freight and duty reach stock exactly, over lines and partial receipts; VAT never does', () => {
    const charges = [{ code: 'FREIGHT', amount: 100 }, { code: 'VAT', amount: 160 }];
    const by = landedByLine([{ no: 1, quantity: 1, total: 100 }, { no: 2, quantity: 1, total: 100 }, { no: 3, quantity: 1, total: 100 }], charges, 'value');
    assert.equal(Math.round([...by.values()].reduce((a, b) => a + b, 0) * 100), 10_000);
    const parts = [landedForReceipt(100, 3, 0, 1), landedForReceipt(100, 3, 1, 1), landedForReceipt(100, 3, 2, 1)];
    assert.equal(Math.round(parts.reduce((a, b) => a + b, 0) * 100), 10_000);
});

test('units convert only within one registered base unit', () => {
    const u = (code: string, baseUnit: string, multiplier: number): UnitDef => ({ code, label: code, symbol: code, baseUnit, multiplier });
    const units = [u('KG', 'g', 1000), u('G', 'g', 1), u('L', 'ml', 1000)];
    assert.equal(registryFactor(units, 'KG', 'G'), 1000);
    assert.equal(registryFactor(units, 'KG', 'L'), null);
    assert.equal(registryFactor(units, 'BOX', 'G'), null);
});

test('services are received by amount, percentage or milestone and never beyond what is left', () => {
    const line = { total: 1000, quantity: 1, price: 1000 };
    assert.deepEqual(servicePart({ ...line, basis: 'amount', left: 1000, amount: 250 }), { amount: 250, qty: 0.25 });
    assert.equal(servicePart({ ...line, basis: 'percent', left: 750, pct: 30 }).amount, 300);
    assert.throws(() => servicePart({ ...line, basis: 'percent', left: 200, pct: 30 }), /only 200 is left/);
    assert.throws(() => servicePart({ ...line, basis: 'amount', left: 1000, amount: -1 }), /above zero/);
    const milestones = readMilestones([{ name: 'Design', pct: 33.33 }, { name: 'Build', pct: 66.67 }]);
    assert.equal(servicePart({ ...line, basis: 'milestone', left: 1000, milestones, milestoneIds: ['M1'] }).amount, 333.3);
    assert.equal(servicePart({ ...line, basis: 'milestone', left: 666.7, milestones, done: ['M1'], milestoneIds: ['M2'] }).amount, 666.7);
    assert.throws(() => servicePart({ ...line, basis: 'milestone', left: 666.7, milestones, done: ['M1'], milestoneIds: ['M1'] }), /already recorded/);
    assert.throws(() => readMilestones([{ name: 'Design', pct: 50 }]), /100%/);
});

test('amendments are measured against the first approved version', () => {
    const first = { lines: [{ no: 1, quantity: 100 }], total: 1000 };
    const l = STANDARD.private;
    assert.deepEqual(amendmentProblems(first, { lines: [{ no: 1, quantity: 115 }], total: 1250 }, l), []);
    assert.equal(amendmentProblems(first, { lines: [{ no: 1, quantity: 116 }], total: 1251 }, l).length, 2);
});

test('paying at a higher rate than booked is a loss', () => {
    assert.equal(fxDifference(100, 130, 132), 200);
    assert.equal(fxDifference(100, 130, 129), -100);
});

test('a late approval escalates upward only, to a level with a job role', () => {
    const levels = [{ code: 'L1', positionCode: 'MGR' }, { code: 'L2', positionCode: '' }, { code: 'L3', positionCode: 'DIR' }, { code: 'L4', positionCode: 'CEO' }];
    assert.equal(escalationTarget(levels, [{ level: 'L1', status: 'pending' }, { level: 'L3', status: 'pending' }], 'L1'), 'CEO');
    assert.equal(escalationTarget(levels, [{ level: 'L1', status: 'pending' }], 'L1'), 'DIR');
    assert.equal(escalationTarget(levels, [{ level: 'L4', status: 'pending' }], 'L4'), '');
});
