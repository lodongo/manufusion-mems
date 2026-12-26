import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('project budget divisions and phase allocations reconcile across levels and years', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--import', './tests/helpers/maintenance-register.mjs', './tests/helpers/project-budget-division-scenario.mjs'], { cwd: process.cwd(), encoding: 'utf8', timeout: 90000 });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /scenario passed/);
});
