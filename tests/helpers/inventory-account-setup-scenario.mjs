import assert from 'node:assert/strict';
import { seed, snapshot } from './maintenance-fixture.ts';
import { finRoutes } from '../../backend/finRoutes.ts';
import { mappingOf } from '../../backend/finCore.ts';
import { adviseAccount } from '../../backend/accountAdvice.ts';
import { changeInventoryCategory } from '../../src/shared/inventoryAccountSetup.ts';

const org = 'inventory_mapping_fixture', root = `organizations/${org}`;
seed(root, { name: 'Fictional company', status: 'active', modules: { FIN: true, PRC: true, INV: true } });
for (const code of ['FIN', 'PRC', 'INV']) seed(`modules/${code}`, { enabled: true, name: code });
seed(`${root}/structure/LE`, { level: 'legal_entity', code: 'LE', name: 'Fictional entity', parentId: '', status: 'active', attributes: {} });
seed(`${root}/structure/W1`, { level: 'cost_center', code: 'W1', name: 'Engineering stores', parentId: 'LE', status: 'active', attributes: { costType: 'WHS' } });
seed(`${root}/warehouses/W1`, { name: 'Engineering stores', materialCategoryCodes: ['MRO'], status: 'active' });
seed(`${root}/fin_entities/LE`, { status: 'active', functionalCurrency: 'KES' });
seed(`${root}/fin_cc/W1`, { leId: 'LE', status: 'open', glConfigured: false, allowedGl: [], budgetGl: [], version: 1 });
const accounts = [
    { code: '10304070', name: 'Office Supplies Inventory' },
    { code: '10305020', name: 'MRO Spare Parts - General' },
    { code: '10305010', name: 'MRO Spare Parts - Critical' },
];
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', loadedAt: 'fixture', version: '1', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(accounts.map((account) => ({ ...account, classCode: '1', postingMode: 'posting', normalBalance: 'debit' }))) });
for (const account of accounts) seed(`${root}/fin_accounts/LE__${account.code}`, { ...account, leId: 'LE', statement: 'BS', status: 'active', postable: true });
const materialBase = 'module_workspaces/PRC/catalogs/materials';
seed(materialBase, { status: 'active', loadedAt: 'fixture', version: '1', sections: { categories: 1, subcategories: 1 } });
seed(`${materialBase}/parts/categories_0`, { json: JSON.stringify([{ code: 'MRO', name: 'Maintenance spares' }]) });
seed(`${materialBase}/parts/subcategories_0`, { json: JSON.stringify([{ code: 'BRG', name: 'Bearings', categoryCode: 'MRO' }]) });
seed(`${root}/fin_mapping/LE`, { roles: { INVENTORY: '10304070' }, byCategory: {}, rules: [], version: 1 });
for (const uid of ['MAKER', 'CHECKER']) seed(`users/${uid}`, { orgId: org, firstName: uid, email: `${uid}@fixture.test`, status: 'active', role: 'org_super_admin', assignments: [] });
const context = (uid, body) => ({ uid, orgId: org, role: 'org_super_admin', bypassed: [], org: snapshot(root), me: snapshot(`users/${uid}`), permissions: ['*'], directPermissions: ['*'], grants: [], actor: { uid, email: `${uid}@fixture.test`, role: 'org_super_admin', orgId: org }, meta: { ip: 'fixture', userAgent: 'fixture' }, body });
const call = (path, uid, body) => finRoutes[`POST /api/org/fin/${path}`][0](context(uid, body));
const propose = (uid, mapping, expectedVersion) => call('mapping/propose', uid, { leId: 'LE', mapping, expectedVersion, reason: 'Correct the MRO inventory account' });

let current = await mappingOf(org, 'LE');
const requested = changeInventoryCategory(current, 'MRO', 'W1', '10305020');
await assert.rejects(() => propose('MAKER', requested, 0), /mapping changed/i, 'stale drafts cannot be submitted');
const created = await propose('MAKER', requested, current.version);
assert.equal((await mappingOf(org, 'LE')).byCategory.MRO, undefined, 'a proposal is not an approval');
assert.match(snapshot(`${root}/fin_requests/${created.id}`).data.summary, /MRO INVENTORY: 10304070 \(default\) to 10305020/);
await assert.rejects(() => call('requests/decide', 'MAKER', { id: created.id, decision: 'approve', acknowledge: true }), /own|yourself|maker|someone else/i);
await call('requests/decide', 'CHECKER', { id: created.id, decision: 'approve', acknowledge: true });
current = await mappingOf(org, 'LE');
assert.equal(current.byCategory.MRO.INVENTORY, '10305020');
assert.equal(current.roles.INVENTORY, '10304070', 'the unrelated overall default is retained');
assert.equal((await adviseAccount(org, { costCenterId: 'W1', categoryCode: 'MRO', type: 'material' })).code, '10305020');

const later = changeInventoryCategory(current, 'MRO', 'W1', '10305010');
const pending = await propose('MAKER', later, current.version);
seed(`${root}/fin_mapping/LE`, { roles: current.roles, byCategory: current.byCategory, rules: current.rules, version: current.version + 1 });
await assert.rejects(() => call('requests/decide', 'CHECKER', { id: pending.id, decision: 'approve', acknowledge: true }), /mapping changed/i, 'a stale proposal cannot overwrite a newer approved mapping');
assert.equal((await mappingOf(org, 'LE')).byCategory.MRO.INVENTORY, '10305020');
assert.equal(snapshot(`${root}/fin_requests/${pending.id}`).data.status, 'pending');
await call('requests/withdraw', 'MAKER', { id: pending.id, reason: 'Mapping changed; prepare a fresh request' });
current = await mappingOf(org, 'LE');
const retryMapping = changeInventoryCategory(current, 'MRO', 'W1', '10305010');
const retry = await propose('MAKER', retryMapping, current.version);
seed(`${root}/fin_mapping/LE`, { roles: current.roles, byCategory: current.byCategory, rules: current.rules, version: current.version + 1, mappingRequestId: retry.id });
await assert.rejects(() => call('requests/decide', 'CHECKER', { id: retry.id, decision: 'approve', acknowledge: true }), /no longer matches/i, 'a retry cannot approve a different mapping under the same request ID');
seed(`${root}/fin_mapping/LE`, { roles: retryMapping.roles, byCategory: retryMapping.byCategory, rules: retryMapping.rules, version: current.version + 1, mappingRequestId: retry.id });
await call('requests/decide', 'CHECKER', { id: retry.id, decision: 'approve', acknowledge: true });
assert.equal((await mappingOf(org, 'LE')).version, current.version + 1, 'a retry finalizes a prior write without applying it twice');
assert.equal(snapshot(`${root}/fin_requests/${retry.id}`).data.status, 'approved');
console.log('inventory account setup scenario passed');
