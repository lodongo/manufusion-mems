import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { CLOCK, dueAt, intentOf, kindOf, readRules, reportOf, workHours } from '../../src/shared/tat.ts';
import { encrypt, validEndpoint } from '../../backend/webPush.ts';

const C = { ...CLOCK, zone: 'Etc/UTC' };
test('working time leaves out nights, weekends, holidays and leave', () => {
    assert.equal(workHours('2027-01-08T15:00:00Z', '2027-01-11T10:00:00Z', C), 4, 'Friday 15 to 17 and Monday 8 to 10');
    assert.equal(workHours('2027-01-08T15:00:00Z', '2027-01-11T10:00:00Z', { ...C, holidays: ['2027-01-11'] }), 2);
    assert.equal(workHours('2027-01-04T08:00:00Z', '2027-01-08T17:00:00Z', C, [['2027-01-05', '2027-01-07']]), 18);
    assert.equal(dueAt('2027-01-08T16:00:00Z', 8, C), '2027-01-11T15:00:00.000Z'); assert.equal(dueAt('2027-01-09T12:00:00Z', 1, C), '2027-01-11T09:00:00.000Z');
    const zone = { ...C, zone: 'Asia/Tokyo' }; assert.equal(dueAt('2027-01-10T20:00:00Z', 1, zone), '2027-01-11T00:00:00.000Z', 'the working day of the place'); assert.equal(workHours('2027-01-11T00:00:00Z', '2027-01-11T02:00:00Z', zone), 2);
    // A country that changes its clocks keeps its working hours.
    assert.equal(dueAt('2027-03-26T16:00:00Z', 9, { ...C, zone: 'Europe/Paris' }), '2027-03-29T15:00:00.000Z');
});
test('each step gets the time of its kind, and settings cannot break the clock', () => {
    const k = (label, money = false, adapter = 'x.y', stageKey = 'a|1') => kindOf({ adapter, stageKey, label, money });
    assert.deepEqual([k('Approve level 1'), k('Approve level 1', true), k('Finance review of the case', true), k('Correct the returned idea'), k('Confirm who was on site', false, 'prj.work_day'), k('Write the business case')], ['decision', 'money', 'review', 'fix', 'site', 'work']);
    const r = readRules({ hours: { money: -4, decision: 6 }, clock: { from: '17:00', to: '08:00', days: [9], zone: 'Nowhere/Land' }, own: { 'prj.idea': 5, bad: 3 } }); assert.deepEqual([r.hours.money, r.hours.decision, r.clock.from, r.clock.days, r.clock.zone, r.own], [16, 6, '08:00', [1, 2, 3, 4, 5], 'Etc/UTC', { 'prj.idea': 5 }]);
});
test('the report counts each person once and compares with the time allowed', () => {
    const row = (id, to, hours, open = false) => ({ id, uid: 'A', module: 'Projects', label: '', title: '', step: '', kind: 'decision', project: '', from: '', to, hours, allowed: 8, open, link: '' }), r = reportOf([row('1', '2027-01-04T10:00', 4), row('2', '2027-01-05T10:00', 8), row('3', '2027-01-06T10:00', 20), row('4', '2027-01-06T10:00', 9, true)], '2027-01-07');
    assert.deepEqual([r.done, r.onTime, r.pct, r.median, r.open, r.openLate, r.streak], [3, 2, 66.7, 8, 1, 1, 0]); assert.equal(r.weeks.at(-1).done, 3); assert.deepEqual(r.spread.map((x) => x.n), [1, 1, 0, 1]); assert.equal(reportOf([], '2027-01-07').pct, null);
});
test('the reminder understands short questions', () => {
    assert.deepEqual([intentOf('What waits?').what, intentOf('what is late').what, intentOf('Approve 3'), intentOf('snooze 2 for 4 hours'), intentOf('open 1').what, intentOf('my report').what, intentOf('boiler').what], ['list', 'late', { what: 'approve', n: 3 }, { what: 'snooze', n: 2, hours: 4 }, 'open', 'report', 'find']);
});
test('phone notifications follow the standard and go to known services only', () => {
    const un = (s) => Buffer.from(s, 'base64url'); // RFC 8291, appendix A
    const body = encrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', { key: un('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), salt: un('DGv6ra1nlYgDCS1FRnbzlw') });
    assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
    assert.ok(validEndpoint('https://fcm.googleapis.com/fcm/send/abc') && validEndpoint('https://web.push.apple.com/x')); for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.test/x', 'https://169.254.169.254/x', 'https://fcm.googleapis.com:8443/x']) assert.equal(validEndpoint(bad), false, bad);
});
test('approvals, delegation, reminder and times work together', () => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', '--import', './tests/helpers/maintenance-register.mjs', 'tests/helpers/approvals-scenario.mjs'], { encoding: 'utf8', timeout: 90_000 }); assert.match(r.stdout, /APPROVALS_SCENARIO_OK/, r.stderr.slice(-1500));
});
