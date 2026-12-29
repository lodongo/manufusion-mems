import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('labor by line: terms, sign-in with phone, place and code, overtime, limit and confirmation', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--import', './tests/helpers/maintenance-register.mjs', './tests/helpers/project-work-scenario.mjs'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /scenario passed/);
});
