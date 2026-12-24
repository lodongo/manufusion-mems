import test from 'node:test';
import assert from 'node:assert/strict';
import { ASSET_SUBMODULES, canOpenAssetSubmodule, isAssetWorkspace, isRetiredAssetPath, retiredAssetTarget } from '../../src/org/assetSubmodules.ts';

test('every Asset Management menu item is its own submodule and the grouped submodules are gone', () => {
    assert.equal(ASSET_SUBMODULES.length, 12);
    assert.equal(new Set(ASSET_SUBMODULES.map(s => s.path)).size, 12);
    for (const old of ['asset_plan_acquire','asset_register_operate','asset_value_review','asset_retire_dispose','asset_governance'])
        assert.ok(!ASSET_SUBMODULES.some(s => s.path === old), old+' must not be a submodule');
    assert.deepEqual(ASSET_SUBMODULES.slice(0,5).map(s => s.label), ['Asset Lifecycle Dashboard','Asset Strategy & Planning','Asset Acquisition','Assets Received','Installation & Commissioning']);
});

test('existing register screens keep their routes; planned workspaces are separate', () => {
    assert.ok(!isAssetWorkspace('assets') && !isAssetWorkspace('asset_dictionary') && !isAssetWorkspace('asset_approvals'));
    assert.ok(isAssetWorkspace('asset_dashboard') && isAssetWorkspace('asset_setup'));
});

test('permissions decide each submodule on its own', () => {
    assert.ok(canOpenAssetSubmodule('asset_dashboard',['AST.view']));
    assert.ok(!canOpenAssetSubmodule('asset_approvals',['AST.view']));
    assert.ok(canOpenAssetSubmodule('asset_approvals',['AST.approve']));
    assert.ok(!canOpenAssetSubmodule('asset_dashboard',['AST.approve']));
    assert.ok(!canOpenAssetSubmodule('asset_dashboard',[]));
});

test('old grouped links forward to the new submodule without widening access', () => {
    assert.ok(isRetiredAssetPath('asset_plan_acquire'));
    assert.equal(retiredAssetTarget('asset_plan_acquire','planning',['AST.view','AST.planning.view']), 'asset_planning');
    assert.equal(retiredAssetTarget('asset_plan_acquire','planning',['AST.view']), 'asset_dashboard', 'planning needs its own permission');
    assert.equal(retiredAssetTarget('asset_plan_acquire',undefined,['AST.view']), 'asset_dashboard');
    assert.equal(retiredAssetTarget('asset_register_operate','approvals',['AST.approve']), 'asset_approvals');
    assert.equal(retiredAssetTarget('asset_register_operate','register',['AST.approve']), 'asset_approvals');
    assert.equal(retiredAssetTarget('asset_governance',undefined,['AST.approve']), undefined);
});

test('per-asset workspaces live inside each asset; old menu links open the asset register', () => {
    for (const old of ['custody','condition','performance','maintenance','improvement','valuation','impairment','revaluation','decommissioning','disposal','history']) {
        assert.ok(!ASSET_SUBMODULES.some(s => s.key === old), old+' is now kept on each asset');
        assert.ok(isRetiredAssetPath('asset_'+old));
        assert.equal(retiredAssetTarget('asset_'+old, undefined, ['AST.view']), 'assets');
        assert.equal(retiredAssetTarget('asset_'+old, undefined, []), undefined, 'no access is widened');
    }
    for (const kept of ['verification','transfers','held_for_sale']) assert.ok(ASSET_SUBMODULES.some(s => s.key === kept), kept);
});
