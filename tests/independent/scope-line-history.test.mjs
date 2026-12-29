import test from 'node:test';
import assert from 'node:assert/strict';
import { blankScopeLine } from '../../src/shared/projectScopes.ts';
import { maxLineNumber, scopeLineChanges } from '../../src/shared/scopeLineHistory.ts';
import { lineLogsOf, lineScopeDecisionsOf } from '../../backend/prjScopes.ts';

const asset = { ...blankScopeLine('asset', 'L1'), name: 'Filler', unitPrice: 100, taxes: [] };
const service = { ...blankScopeLine('service', 'L3'), name: 'Installation', mode: 'percentage', percentage: 10, taxes: [] };
const scope = (...lines) => ({ estimate: 'detailed', lines });

test('line history records additions, edits, calculated changes and removals separately', () => {
    assert.deepEqual(scopeLineChanges(undefined, scope(asset)).map((x) => [x.id, x.action, x.from, x.to]), [['L1', 'added', null, 100]]);
    const next = { ...asset, name: 'New filler', unitPrice: 200, attributes: { speed: 100 } };
    const changes = scopeLineChanges(scope(asset, service), scope(next, service));
    assert.deepEqual(changes.map((x) => [x.id, x.action, x.sections, x.from, x.to]), [
        ['L1', 'updated', ['Basic information', 'Attributes', 'Costs'], 100, 200],
        ['L3', 'updated', ['Calculated cost'], 10, 20],
    ]);
    assert.deepEqual(scopeLineChanges(scope(next, service), scope(service)).map((x) => [x.id, x.action, x.from, x.to]), [['L1', 'removed', 200, null], ['L3', 'updated', 20, 0]]);
    assert.deepEqual(scopeLineChanges(scope(asset), scope({ ...asset })), []);
    assert.equal(maxLineNumber([asset], [service]), 3);
});

test('a line sees its own real events, newest first, within the current scope identity', () => {
    const one = { ...scopeLineChanges(undefined, scope(asset))[0] }, other = { ...one, id: 'L3' };
    const doc = { data: { history: [
        { action: 'scope confirmed by the sponsor', at: 'old', byName: 'Old', lineChanges: [one] },
        { action: 'scope added', at: 'new', byName: 'Leonard', lineChanges: [other] },
        { action: 'scope changed', at: 'latest', byName: 'Manager', lineChanges: [{ ...one, action: 'updated', sections: ['Costs'], from: 100, to: 200 }] },
        { action: 'scope confirmed by the sponsor', at: 'decision', byName: 'Sponsor' },
    ] } };
    assert.deepEqual(lineLogsOf(doc, 'L1').map((x) => [x.at, x.byName, x.action, x.sections, x.from, x.to]), [['latest', 'Manager', 'updated', ['Costs'], 100, 200]]);
    assert.deepEqual(lineLogsOf(doc, 'L3').map((x) => x.at), ['new']);
    assert.deepEqual(lineScopeDecisionsOf(doc).map((x) => x.at), ['decision']);
    assert.deepEqual(lineLogsOf(undefined, 'L1'), []);
});
