import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_LABOR, NO_KNOBS, actualCost, dayInfo, estimate, laborGaps, payDays, readDay, readLabor, simulate, versionOn } from '../../src/shared/laborModel.ts';

const D = JSON.parse(JSON.stringify(DEFAULT_LABOR)), base = (x = {}) => readLabor({ ...D, start: '2027-01-04', end: '2027-01-31', trades: [{ id: 'T1', name: 'Welder', by: 'hour', rate: 100 }], ...x }), T = (m) => m.trades[0], w = (date, start = '08:00', end = '17:00', breakMin = 60, more = {}) => ({ date, shift: 'S1', start, end, breakMin, ...more }), all = { start: '2027-01-01', end: '2027-12-31' };
const crew = (x = {}) => ({ id: 'C1', name: 'Welders', trade: 'T1', shift: 'S1', people: 2, start: '2027-01-04', end: '2027-01-10', ...x });
test('normal hours, then overtime by tier; a rest day and a holiday as they are configured', () => {
    const m = base({ overtime: [...D.overtime, { code: 'OT2', name: 'Late', when: 'hours', after: 2, how: 'factor', value: 2 }], special: [{ date: '2027-01-06', name: 'Holiday', kind: 'holiday', type: 'HOL', paid: true }] });
    const [mon] = payDays(m, T(m), [w('2027-01-04', '08:00', '21:00')], all); assert.deepEqual([mon.hours, mon.normal, mon.over, mon.labor, mon.overtime], [12, 8, { OT1: 2, OT2: 2 }, 800, 700]);
    assert.deepEqual(payDays(m, T(m), [w('2027-01-10')], all).map((x) => [x.date, x.over, x.total]), [['2027-01-06', {}, 800], ['2027-01-10', { REST: 8 }, 1600]], 'Sunday, and the paid holiday of a week with work');
    assert.deepEqual(payDays(m, T(m), [w('2027-01-06')], all)[0].over, { HOL: 8 });
    assert.deepEqual(payDays(m, T(m), [w('2027-01-09')], all).at(-1).over, { OT1: 2, OT2: 2 }, 'a half day has 4 normal hours');
});
test('a weekly trigger, a night window over midnight and own overtime rates', () => {
    const five = ['04', '05', '06', '07', '08', '09'].map((d) => w(`2027-01-${d}`)), week = base({ trigger: 'week', weekHours: 40 }), l = payDays(week, T(week), five, all); assert.deepEqual([l[4].normal, l[5].over], [8, { OT1: 8 }]);
    const night = base({ overtime: [...D.overtime, { code: 'NGT', name: 'Night', when: 'window', from: '22:00', to: '06:00', how: 'add', value: 25 }] }), n = payDays(night, T(night), [w('2027-01-04', '20:00', '04:00', 0)], all)[0]; assert.deepEqual([n.normal, n.over, n.total], [2, { NGT: 6 }, 200 + 750]);
    const own = base({ trades: [{ id: 'T1', name: 'Welder', by: 'day', rate: 800, over: { OT1: 140 } }] }); assert.equal(payDays(own, T(own), [w('2027-01-04', '08:00', '18:00')], all)[0].total, 940);
});
test('least hours of a day, a shift and a week, and the limits', () => {
    const d = base({ least: { hours: 6, per: 'day' } }), x = payDays(d, T(d), [w('2027-01-04', '08:00', '10:00', 0)], all)[0]; assert.deepEqual([x.hours, x.idle, x.total], [2, 4, 600]);
    const k = base({ least: { hours: 40, per: 'week' } }); assert.equal(payDays(k, T(k), [w('2027-01-04')], all)[0].total, 4000); assert.equal(payDays(k, T(k), [w('2027-01-04')], { start: '2027-01-04', end: '2027-01-04' })[0].total, 800, 'a week with one day counts for its part');
    assert.match(payDays(d, T(d), [w('2027-01-04', '06:00', '20:00')], all)[0].notes.join(), /13 hours, more than 12 in a day/); assert.match(payDays(d, T(d), [w('2027-01-04', '14:00', '23:00'), w('2027-01-05', '06:00', '12:00', 0)], all)[1].notes.join(), /11 hours of rest/);
});
test('allowances by day, night, trip, week and person', () => {
    const a = (id, kind, per, amount, x = {}) => ({ id, kind, per, amount, ...x }), m = base({ allowances: [a('A1', 'meal', 'day', 10, { least: 5 }), a('A2', 'hotel', 'night', 50), a('A3', 'mileage', 'km', 2, { qty: 30 }), a('A4', 'safety', 'once', 100), a('A5', 'phone', 'week', 7), a('A6', 'night', 'day', 99, { trades: [] , shifts: ['S1'] })] });
    const l = payDays(m, T(m), [w('2027-01-08'), w('2027-01-11', '08:00', '12:00', 0, { qty: { A3: 5 } })], all); assert.deepEqual(l.map((x) => x.allowances), [{ A1: 10, A2: 50, A3: 60, A4: 100, A5: 7, A6: 99 }, { A2: 150, A3: 10, A5: 7, A6: 99 }]);
});
test('the estimate of crews, with margin and reserve, and what is missing', () => {
    const m = base({ crews: [crew()], marginPct: 10, reservePct: 10 }), e = estimate(m); assert.deepEqual([e.crews[0].days, e.sum.hours, Math.round(e.sum.net), Math.round(e.sum.total), e.peak, e.finish], [6, 88, 8800, 10648, 2, '2027-01-09']);
    assert.deepEqual(laborGaps(m), []); assert.match(laborGaps(readLabor(D)).join(), /first and the last day/); assert.throws(() => base({ crews: [crew({ trade: 'T9' })] }), /specialization/); assert.throws(() => base({ week: D.week.map(() => ({ kind: 'off' })) }), /one working day/); assert.equal(dayInfo(base({ special: [{ date: '2026-01-05', name: 'Day', kind: 'holiday', yearly: true }] }), '2027-01-05').kind, 'holiday');
});
test('a simulation keeps the hours of work and moves the last day', () => {
    const m = base({ crews: [crew({ end: '2027-01-24' })] }), more = simulate(m, { ...NO_KNOBS, people: 100 }), a = estimate(m), b = estimate(more); assert.ok(b.finish < a.finish); assert.ok(Math.abs(b.sum.hours - a.sum.hours) <= 32); assert.equal(more.crews[0].people, 4);
    assert.equal(Math.round(estimate(simulate(m, { ...NO_KNOBS, ratePct: 10 })).sum.net), Math.round(a.sum.net * 1.1)); const sunday = simulate(m, { ...NO_KNOBS, sunday: 'full', keepWork: false }); assert.ok(estimate(sunday).sum.hours > a.sum.hours); assert.deepEqual(simulate(m, NO_KNOBS).crews[0].end, '2027-01-23');
});
test('attendance is checked, and paid with the model in force on the day', () => {
    const m = base(), who = [{ id: 'W1', name: 'A Person', trade: 'T1', shift: 'S1', scope: '', from: '2027-01-04', to: '' }], row = (x = {}) => ({ worker: 'W1', presence: 'present', shift: 'S1', start: '08:00', end: '17:00', breakMin: 60, ...x }), read = (r, sending = true, d = '2027-01-04') => readDay(r, m, d, who, sending);
    assert.throws(() => read([row()], true, '2027-01-03'), /allowed on site/); assert.throws(() => read([row({ end: '' })]), /time out/); assert.equal(read([row({ end: '' })], false)[0].end, ''); assert.throws(() => read([row(), row()]), /twice/);
    const v = [{ rev: 1, from: '2027-01-04', model: m }, { rev: 2, from: '2027-01-11', model: base({ trades: [{ id: 'T1', name: 'Welder', by: 'hour', rate: 200 }] }) }], sheet = (date, status) => ({ contractor: 'K1', date, status, rows: read([row()]) }); assert.equal(versionOn(v, '2027-01-10').rev, 1);
    const paid = actualCost(v, [sheet('2027-01-08', 'confirmed'), sheet('2027-01-11', 'sent')], [{ id: 'W1', from: '2027-01-04', to: '', person: 'a' }]); assert.deepEqual(paid.map((x) => [x.date, x.cost, x.confirmed]), [['2027-01-08', 800, true], ['2027-01-11', 1600, false]]);
    const twice = actualCost(v, [sheet('2027-01-04', 'sent'), { ...sheet('2027-01-04', 'sent'), contractor: 'K2', rows: [{ ...read([row({ start: '18:00', end: '20:00', breakMin: 0 })])[0], worker: 'W2' }] }], [{ id: 'W1', from: '2027-01-04', to: '', person: 'a' }, { id: 'W2', from: '2027-01-04', to: '', person: 'a' }]); assert.deepEqual(twice.map((x) => [x.normal, x.over]), [[8, { OT1: 2 }]], 'one person at two contractors has one normal day');
});

test('overtime and least hours have one place, and what a supplier agreed is never dropped silently', async () => {
    const { oneRule, DEFAULT_LABOR } = await import('../../src/shared/laborModel.ts');
    const trade = { id: 'T1', name: 'Electrician', by: 'hour', rate: 500, over: { OT1: 900 }, minHours: 4 }, had = { ...DEFAULT_LABOR, trades: [trade] }, one = (m, agreed) => { const { over, minHours } = oneRule(m, agreed).trades[0]; return [over, minHours]; };
    assert.deepEqual(one(had), [{}, 0]);
    assert.deepEqual(one(had, had), [{ OT1: 900 }, 4]);
    assert.deepEqual(one({ ...had, trades: [{ ...trade, over: { OT1: 950 }, minHours: 5 }] }, had), [{}, 0]);
    assert.deepEqual(one({ ...had, trades: [{ ...trade, over: {}, minHours: 0 }] }, had), [{}, 0]);
});

test('residents and non-residents get their own allowances, and days follow the calendar', async () => {
    const { daysOf, excess, mostExtra, onePerson, seatsOf, withDays } = await import('../../src/shared/laborModel.ts');
    const m = base({ allowances: [{ id: 'A1', kind: 'hotel', per: 'day', amount: 50, who: 'visitor' }, { id: 'A2', kind: 'mileage', per: 'day', amount: 10, who: 'resident' }], crews: [crew({ people: 3, hosted: [2, 9] }), crew({ id: 'C2', people: 1 })] }), days = daysOf(m, m.crews[0]);
    assert.deepEqual(m.crews[0].hosted, [2], 'a number that does not exist is dropped'); assert.deepEqual(seatsOf(m).map((s) => [s.id, s.name, s.stay]), [['C1-1', 'Welder 1', 'resident'], ['C1-2', 'Welder 2', 'visitor'], ['C1-3', 'Welder 3', 'resident'], ['C2-1', 'Welder 4', 'resident']]);
    assert.deepEqual(estimate({ ...m, crews: [m.crews[0]] }).sum.allowances, { A1: 50 * days.length, A2: 2 * 10 * days.length });
    assert.deepEqual(payDays(m, T(m), [w('2027-01-04', '08:00', '17:00', 60, { stay: 'visitor' })], all)[0].allowances, { A1: 50 }); assert.deepEqual(payDays(m, T(m), [w('2027-01-04')], all)[0].allowances, {});
    const c = withDays(m, m.crews[1], ['2027-01-05', '2027-01-10', '2027-01-07', '2027-03-01']); assert.deepEqual([c.start, c.end, c.on, c.off, daysOf(m, c)], ['2027-01-05', '2027-01-10', ['2027-01-10'], ['2027-01-06', '2027-01-08', '2027-01-09'], ['2027-01-05', '2027-01-07', '2027-01-10']]);
    assert.deepEqual(readLabor({ ...m, crews: [c] }).crews[0].on, ['2027-01-10']); assert.equal(estimate({ ...m, crews: [c] }).crews[0].days, 3); assert.equal(daysOf(m, withDays(m, m.crews[1], [])).length, 0); assert.match(excess({ ...m, crews: [withDays(m, m.crews[1], [])] }), /at least one/);
    assert.equal(excess(m), ''); assert.match(excess({ ...m, crews: [crew({ extra: 5 })] }), /13 hours in a day/); assert.equal(excess({ ...m, crews: [crew({ extra: 5 })] }, { ...m, crews: [crew({ extra: 5 })] }), '', 'what was there before is not refused'); const top = mostExtra(m, crew()); assert.equal(top, 3); assert.match(excess({ ...m, crews: [crew({ extra: 3.5 })] }), /rest|week/);
    assert.deepEqual(onePerson(m, { trade: 'T1', shift: 'S1', seat: 'C1-2', stay: 'visitor', from: '2027-01-06', to: '' }).crews.map((x) => [x.people, x.start, x.end, x.hosted]), [[1, '2027-01-06', '2027-01-10', [1]]]); assert.equal(onePerson(m, { trade: 'T1', shift: 'S1', from: '2027-01-04', to: '' }).crews.length, 1, 'two lines on one day are one person');
});
