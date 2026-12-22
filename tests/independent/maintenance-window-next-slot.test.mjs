import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { teamSlots } from '../../backend/maintenanceResourceLeveling.ts';
import { addedWorkOnly } from '../../backend/maintenanceDomain.ts';
import { unavailableReason } from '../../backend/maintenanceCapacity.ts';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const task = (id, hours, extra = {}) => ({ id, woCode: 'WO1', taskId: id, description: id, hours, offset: 0, dependencies: [], personnel: ['p1'], tools: [], safety: false, ...extra });
const H = 3600000;

test('the next slot fits the whole plan inside the team\'s free time', () => {
    const free = new Map([['a', [{ start: 8, end: 9 }, { start: 32, end: 41 }]], ['b', [{ start: 8, end: 9 }, { start: 32, end: 41 }]]]);
    const first = teamSlots([task('a', 1), task('b', 2, { dependencies: ['a'] })], 3, 72, free).next().value;
    assert.equal(first.at, 32);
    assert.deepEqual(first.schedule.tasks.map((t) => [t.id, t.start, t.finish]).sort(), [['a', 0, 1], ['b', 1, 3]]);
    assert.equal(teamSlots([task('a', 10)], 10, 72, free).next().done, true, 'no slot is invented');
});

test('an unavailable person is explained with leave or that day\'s hours', () => {
    const at = Date.parse('2026-12-29T05:30:00Z'), span = { start: at, end: at + 2.25 * H };
    const shift = [{ start: Date.parse('2026-12-29T06:00:00Z'), end: Date.parse('2026-12-29T14:00:00Z') }];
    assert.equal(unavailableReason('Asha', span, 'Africa/Nairobi', false, shift), 'Asha works 09:00–17:00 on 2026-12-29, which does not cover 08:30–10:45.');
    assert.equal(unavailableReason('Asha', span, 'Africa/Nairobi', true, shift), 'Asha is on approved leave on 2026-12-29.');
    assert.equal(unavailableReason('Asha', span, 'Africa/Nairobi', false, []), 'Asha has no working shift on 2026-12-29.');
});

test('one kind of window, and an inactive button always says why', () => {
    const ui = read('src/org/MntWindows.tsx'), board = read('src/org/MntReadinessBoard.tsx'), orders = read('src/org/WorkOrders.tsx');
    assert.match(ui, /disabled=\{!valid \|\| !preview \|\| blockers\.length > 0\}/);
    assert.match(ui, /<WhyInactive action=\{saveLabel\} items=\{blockers\}/);
    assert.match(ui, /action: 'window_next_slot'/);
    for (const s of [ui, board, orders]) assert.doesNotMatch(s, /[Pp]lanning.?[Ww]indow/);
    assert.match(board, /maintenance_windows\/schedule-/);
});

test('adding ready work needs no reason; moving time or removing work does', () => {
    const o = read('backend/maintenanceOperations.ts');
    assert.match(o, /if \(existing && !addsOnly && changeReason\.length < 10 && !readOnly\)/);
    const was = { date: '2026-12-29', startTime: '09:00', durationHours: 4, timeZone: 'Africa/Nairobi', workOrderIds: ['WO1'] };
    assert.deepEqual(addedWorkOnly(was, { ...was, workOrderIds: ['WO1', 'WO2'] }), ['WO2']);
    assert.deepEqual(addedWorkOnly(was, was), []);
    assert.deepEqual(addedWorkOnly(was, { ...was, workOrderIds: ['WO2'] }), []);
    assert.deepEqual(addedWorkOnly(was, { ...was, startTime: '10:00', workOrderIds: ['WO1', 'WO2'] }), []);
});
