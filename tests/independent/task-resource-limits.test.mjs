import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TASK_LIMITS, quarterHours, rangeProblem } from '../../src/shared/taskResourceLimits.ts';
import { validateAssessmentTasks } from '../../backend/maintenanceTaskAssessment.ts';

const base = (over = {}) => ({ id: 'T1', title: 'Replace bearing', subtasks: ['Isolate and lock out', 'Align coupling'], subtaskDurations: [1, 0.5], spares: [], services: [], risk: [], ...over });

test('a refused value names the task, the item, the field, the allowed range and what was entered', () => {
    assert.throws(() => validateAssessmentTasks([base({ subtaskDurations: [1, 0] })], new Set(['T1'])), /^Error: Task 1 “Replace bearing”, subtask 2 “Align coupling”: duration must be between 0\.25 and 2,000 h \(entered: 0 h\)\.$/);
    assert.throws(() => validateAssessmentTasks([base({ subtaskDurations: [1, 5 / 60] })], new Set(['T1'])), /subtask 2 “Align coupling”: duration must be between 0\.25 and 2,000 h \(entered: 0\.083 h\)/, 'a 5-minute catalogue step is below the 15-minute minimum');
    assert.throws(() => validateAssessmentTasks([base({ subtaskDurations: [1, null] })], new Set(['T1'])), /entered: nothing/);
    assert.equal(validateAssessmentTasks([base()], new Set(['T1'])).length, 1, 'valid values still pass');
    assert.doesNotMatch(readFileSync(new URL('../../backend/maintenanceTaskAssessment.ts', import.meta.url), 'utf8'), /Invalid task resource quantity or cost/, 'no generic message left');
});

test('the shared limits keep the old reading of empty values and the planning minimum of 15 minutes', () => {
    assert.equal(rangeProblem('', TASK_LIMITS.taskRate, 'Labour rate'), '', 'an empty rate is 0, which is allowed');
    assert.match(rangeProblem('', TASK_LIMITS.spareQty, 'Spare 1: quantity'), /between 0\.001 and 1,000,000 \(entered: nothing\)/);
    assert.match(rangeProblem(2.5, TASK_LIMITS.rolePersons, 'Fitter: people'), /whole number between 1 and 50/);
    assert.equal(rangeProblem(0.25, TASK_LIMITS.subtaskHours, 'x'), '');
    assert.deepEqual([quarterHours(0), quarterHours(5), quarterHours(15), quarterHours(16), quarterHours(60), quarterHours(100)], [0, 0.25, 0.25, 0.5, 1, 1.75]);
});

test('the assessment form checks the same limits where the values are entered', () => {
    const form = readFileSync(new URL('../../src/org/MntTaskAssessment.tsx', import.meta.url), 'utf8');
    assert.match(form, /const limitIssues=\(t:TaskAssessment\)=>/);
    assert.match(form, /const resourceIssues=\(t:TaskAssessment\)=>\[\.\.\.limitIssues\(t\)\.resources,/);
    assert.match(form, /\[\.\.\.limitIssues\(t\)\.spares,/);
    assert.match(form, /\.\.\.limitIssues\(t\)\.services\]/);
    assert.equal((form.match(/quarterHours\(Number\(s\.estimatedMinutes\)\|\|0\)/g) || []).length, 2, 'catalogue times are rounded up to quarter hours');
    assert.doesNotMatch(form, /Number\(s\.estimatedMinutes\)\/60/);
});
