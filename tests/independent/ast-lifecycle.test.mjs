import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_LIFECYCLE_STATUSES as D, DEFAULT_AM_PRINCIPLES, LIFECYCLE_PHASES, allowedTargets, assetValue, cleanLifecycleStatuses, cleanPrinciples, detectValueAttributes, lifecycleOf, summarize } from '../../backend/astLifecycleModel.ts';

const byCode = (c) => D.find((x) => x.code === c);

test('MEMS default lifecycle statuses are valid and cover every ISO phase with the requested stages', () => {
    assert.equal(cleanLifecycleStatuses(D, D).length, D.length);
    for (const p of LIFECYCLE_PHASES) assert.ok(D.some((s) => s.phase === p.code), 'phase without a status: ' + p.code);
    for (const name of [/acquisition/i, /installation/i, /in service/i, /decommissioned/i, /mothballed/i, /idle/i]) assert.ok(D.some((s) => name.test(s.label)), String(name));
    assert.ok(cleanPrinciples(DEFAULT_AM_PRINCIPLES, DEFAULT_AM_PRINCIPLES).some((p) => /ISO 55001 clause 6/.test(p.iso)));
    assert.deepEqual(DEFAULT_AM_PRINCIPLES.slice(0, 4).map((p) => p.label), ['Value', 'Alignment', 'Leadership', 'Assurance']);
});

test('codes are permanent and the edited list must stay consistent', () => {
    assert.throws(() => cleanLifecycleStatuses(D.slice(1), D), /cannot be removed/);
    assert.throws(() => cleanLifecycleStatuses(D.map((x) => (x.code === 'ALS-005' ? { ...x, active: false } : x)), D), /cannot be disabled/);
    assert.throws(() => cleanLifecycleStatuses(D.map((x) => (x.code === 'ALS-006' ? { ...x, registerDefaults: ['active'] } : x)), D), /Only one status/);
    assert.throws(() => cleanLifecycleStatuses(D.map((x) => (x.code === 'ALS-006' ? { ...x, allowedNext: ['ALS-999'] } : x)), D), /next statuses/);
    assert.throws(() => cleanLifecycleStatuses(D.map((x) => (x.code === 'ALS-006' ? { ...x, phase: 'party' } : x)), D), /phase/);
});

test('an asset takes its approved lifecycle status, else the default for its register status', () => {
    assert.equal(lifecycleOf({ status: 'draft' }, D), null);
    assert.equal(lifecycleOf({ status: 'pending_approval', lifecycleStatus: 'ALS-007' }, D), null);
    assert.equal(lifecycleOf({ status: 'active' }, D).code, 'ALS-005');
    assert.equal(lifecycleOf({ status: 'active', lifecycleStatus: 'ALS-010' }, D).code, 'ALS-010');
    assert.equal(lifecycleOf({ status: 'disposed', lifecycleStatus: 'ALS-007' }, D).code, 'ALS-013');
});

test('requests can only move along allowed transitions and never to system-only statuses', () => {
    const t = allowedTargets(byCode('ALS-005'), D).map((x) => x.code);
    assert.ok(t.includes('ALS-010') && t.includes('ALS-011'));
    assert.ok(!t.includes('ALS-013') && !t.includes('ALS-001'));
    assert.ok(!allowedTargets(byCode('ALS-001'), D).some((x) => x.code === 'ALS-013'));
});

test('value attributes are detected and read with their currency', () => {
    const cfg = detectValueAttributes([
        { code: 'ATT-FIN-010', name: 'Depreciation rate', domain: 'FIN', dataType: 'decimal' },
        { code: 'ATT-FIN-002', name: 'Replacement value', domain: 'FIN', dataType: 'decimal' },
        { code: 'ATT-FIN-001', name: 'Acquisition cost', domain: 'FIN', dataType: 'decimal' },
        { code: 'ATT-FIN-003', name: 'Acquisition currency', domain: 'FIN', dataType: 'currency' },
    ]);
    assert.deepEqual(cfg, { value: ['ATT-FIN-001', 'ATT-FIN-002'], currency: ['ATT-FIN-003'] });
    assert.deepEqual(assetValue({ 'ATT-FIN-001': 1000, 'ATT-FIN-003': 'usd' }, cfg, 'KES'), { amount: 1000, currency: 'USD', attribute: 'ATT-FIN-001' });
    assert.deepEqual(assetValue({ 'ATT-FIN-002': '500' }, cfg, 'KES'), { amount: 500, currency: 'KES', attribute: 'ATT-FIN-002' });
    assert.equal(assetValue({}, cfg, 'KES'), null);
});

test('the asset base counts only in-base stages and converts both currencies', () => {
    const a = (tag, code, groupCode, value) => ({ tag, name: tag, groupCode, categoryCode: '', status: 'active', lifecycle: byCode(code), lifecyclePending: '', value, siteId: '' });
    const rows = [
        a('A1', 'ALS-005', 'PM', { amount: 100, currency: 'USD' }),
        a('A2', 'ALS-010', 'PM', { amount: 13000, currency: 'KES' }),
        a('A3', 'ALS-001', 'BL', { amount: 999, currency: 'USD' }),
        a('A4', 'ALS-007', 'BL', null),
        a('A5', 'ALS-005', 'BL', { amount: 5, currency: 'XXX' }),
    ];
    const toKes = (c) => ({ USD: 130, KES: 1 })[c] ?? null;
    const toUsd = (c) => ({ USD: 1, KES: 1 / 130 })[c] ?? null;
    const s = summarize(rows, toKes, toUsd);
    assert.equal(s.base.count, 4);
    assert.equal(s.base.valued, 3);
    assert.equal(s.base.unconverted, 1);
    assert.equal(s.base.local, 26000);
    assert.equal(s.base.reporting, 200);
    assert.equal(s.byGroup.find((g) => g.key === 'PM').count, 2);
    assert.equal(s.byStatus.find((g) => g.key === 'ALS-001').count, 1);
    assert.equal(s.byPhase.find((g) => g.key === 'operate').count, 3);
});

test('lifecycle changes are maker-checker, audited and reach approvers as actions', () => {
    const assets = readFileSync(new URL('../../backend/assets.ts', import.meta.url), 'utf8');
    assert.match(assets, /action === 'request_lifecycle'/);
    assert.match(assets, /org\.assets\.lifecycle_requested/);
    assert.match(assets, /org\.assets\.lifecycle_approved/);
    assert.match(assets, /'disposal_pending', 'lifecycle_pending'\]\.includes\(status\)\) throw new HttpError\(400, 'Nothing is waiting for approval\.'\)/);
    const adapters = readFileSync(new URL('../../backend/workflowAdapters.ts', import.meta.url), 'utf8');
    assert.match(adapters, /'disposal_pending', 'lifecycle_pending'\],\n    routes: \/\^org\\\.assets/);
    const index = readFileSync(new URL('../../backend/index.ts', import.meta.url), 'utf8');
    assert.ok((index.match(/AST_PROTECTED_METADATA\.includes\(key\)/g) || []).length === 2, 'generic metadata save and delete must refuse the lifecycle lists');
});
