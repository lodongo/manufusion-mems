import test from 'node:test';
import assert from 'node:assert/strict';
import { changeInventoryCategory, inventoryReceiptSetting } from '../../src/shared/inventoryAccountSetup.ts';
import { validateRuleDraft } from '../../backend/finAccountRules.ts';
import { roleAccount } from '../../backend/finCore.ts';
import { spawnSync } from 'node:child_process';

const rule = (id, account, categoryCode = '', costCenterId = '', priority = 100, enabled = true) => ({ id, event: 'GR_STOCK', role: 'INVENTORY', account, categoryCode, costCenterId, priority, enabled });
const base = () => ({ roles: { INVENTORY: 'OFFICE', GRIR: 'GRIR' }, byCategory: { OTHER: { INVENTORY: 'OTHER' } }, rules: [], version: 3 });
const resolve = (mapping, category, warehouse) => roleAccount(mapping, 'INVENTORY', category, { event: 'GR_STOCK', costCenterId: warehouse });

test('MRO category gets its own inventory default without changing office or other categories', () => {
    const original = base();
    const next = changeInventoryCategory(original, 'MRO', 'W1', 'SPARES');
    assert.equal(resolve(next, 'MRO', 'W1'), 'SPARES');
    assert.equal(resolve(next, 'MRO', 'W2'), 'SPARES');
    assert.equal(resolve(next, 'OTHER', 'W1'), 'OTHER');
    assert.equal(resolve(next, 'OFFICE', 'W1'), 'OFFICE');
    assert.equal(original.byCategory.MRO, undefined);
    assert.deepEqual(next.roles, original.roles);
    assert.equal(inventoryReceiptSetting(next, 'MRO', 'W1').source, 'category default');
});

test('a broad transaction rule remains intact while this category and warehouse get the chosen account', () => {
    const original = { ...base(), rules: [rule('all', 'OFFICE', '', 'W1'), rule('disabled', 'OLD', 'MRO', 'W1', 100, false)] };
    const next = changeInventoryCategory(original, 'MRO', 'W1', 'SPARES');
    validateRuleDraft(next.rules);
    assert.equal(resolve(next, 'MRO', 'W1'), 'SPARES');
    assert.equal(resolve(next, 'OTHER', 'W1'), 'OFFICE');
    assert.deepEqual(next.rules[0], original.rules[0]);
    assert.equal(next.rules.at(-1).categoryCode, 'MRO');
    assert.equal(next.rules.at(-1).costCenterId, 'W1');
    assert.notEqual(next.rules.at(-1).priority, 100, 'disabled rules still reserve their priority');
});

test('an existing category rule is updated without altering other transaction rules', () => {
    const original = { ...base(), rules: [rule('mro', 'OFFICE', 'MRO'), rule('other', 'OTHER', 'OTHER'), { ...rule('issue', 'OLD', 'MRO'), event: 'GI_WO' }] };
    const next = changeInventoryCategory(original, 'MRO', 'W1', 'SPARES');
    validateRuleDraft(next.rules);
    assert.equal(resolve(next, 'MRO', 'W1'), 'SPARES');
    assert.equal(resolve(next, 'MRO', 'W2'), 'SPARES');
    assert.equal(next.rules.find((r) => r.id === 'issue').account, 'OLD');
    assert.equal(next.rules.find((r) => r.id === 'other').account, 'OTHER');
    assert.equal(original.rules[0].account, 'OFFICE');
});

test('the change needs an explicit category, warehouse and account', () => {
    assert.throws(() => changeInventoryCategory(base(), '', 'W1', 'SPARES'), /Choose/);
    assert.throws(() => changeInventoryCategory(base(), 'MRO', '', 'SPARES'), /Choose/);
    assert.throws(() => changeInventoryCategory(base(), 'MRO', 'W1', ''), /Choose/);
});

test('Finance approval applies the selected account and rejects stale mappings', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--import', './tests/helpers/maintenance-register.mjs', './tests/helpers/inventory-account-setup-scenario.mjs'], { cwd: process.cwd(), encoding: 'utf8', timeout: 90000 });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /inventory account setup scenario passed/);
});
