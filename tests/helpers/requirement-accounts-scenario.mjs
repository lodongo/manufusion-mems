import assert from 'node:assert/strict';
import { seed, snapshot } from './maintenance-fixture.ts';
import { adviseAccount, awayFromFinance } from '../../backend/accountAdvice.ts';
import { checkChosenGl, choosableAccounts } from '../../backend/finCore.ts';
import { purchaseRequirementRoutes } from '../../backend/purchaseRequirements.ts';
import { ADAPTERS } from '../../backend/workflowAdapters.ts';

// The account of a requirement: stock and assets take the one Finance mapped, a category rule opens its account, and an item
// waits as a draft, with a to-do for Finance, when no account is open.
const org = 'acct', r = 'organizations/' + org, now = new Date(), day = (n) => new Date(Date.now() + n * 86_400_000).toISOString(), d = (n) => day(n).slice(0, 10);
seed(r, { status: 'active', name: 'Company', currencyCode: 'KES', modules: { PRC: true, FIN: true, MNT: true, INV: true, AST: true, PLN: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/S1', { level: 'site', code: 'S1', name: 'Plant', parentId: 'LE01', status: 'active' });
for (const c of ['CC01', 'CC02', 'WH01']) seed(r + '/structure/' + c, { level: 'cost_center', code: c, name: 'Center ' + c, parentId: 'S1', status: 'active', attributes: c === 'WH01' ? { costType: 'WHS' } : {} });
seed('reference/currencies', { ratesUpdatedAt: day(0), items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 130 }, { code: 'EUR', name: 'Euro', unitsPerUsd: 0.9 }, { code: 'USD', name: 'Dollar', unitsPerUsd: 1 }] });
const PERMS = { PLANNER: ['MNT.view'], BUYER: ['PRC.po.view', 'PRC.quotes.view', 'PRC.req.viewall', 'PRC.req.acknowledge', 'PRC.setup.view', 'PRC.setup.manage'], AP: ['FIN.ap.view', 'FIN.view'], BOSS: ['PRC.req.approve'], OUT: [], ADM: ['ADM.roles'], ADMIN: ['*'] };
for (const p of Object.values(PERMS)) if (!p.includes('*')) p.push('ADM.records.search', 'PRC.case.view');
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', role: u === 'ADMIN' ? 'org_super_admin' : 'role_' + u.toLowerCase(), assignments: [{ type: 'primary', positionCode: u === 'BOSS' ? 'ROL_B' : 'ROL_A' }] });
seed(r + '/positions/ROL_A', { title: 'Clerk', parentCode: 'ROL_B' }); seed(r + '/positions/ROL_B', { title: 'Manager' });
const routes = { ...purchaseRequirementRoutes };
const ctx = (uid, body = {}) => ({ uid, orgId: org, role: uid === 'ADMIN' ? 'org_super_admin' : 'x', bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [{ source: 'job', nodeId: 'LE01', permissions: PERMS[uid] }], actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body });
const call = (path, uid, body) => routes['POST /api/org/' + path][0](ctx(uid, body));
// ----- Accounts come from Finance -----
const code = ['1500', '1590', '2150', '6100', '6200', '6300'];
for (const c of code) seed(`${r}/fin_accounts/LE01__${c}`, { leId: 'LE01', code: c, name: 'Account ' + c, statement: c[0] === '6' ? 'PL' : 'BS', status: 'active', postable: true });
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', version: 'f', loadedAt: 'f', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(code.map((c) => ({ code: c, name: 'Account ' + c, postingMode: 'posting', normalBalance: 'debit' }))) });
for (const c of ['CC01', 'CC02', 'WH01']) seed(r + '/fin_cc/' + c, { leId: 'LE01', status: 'open', glConfigured: false, allowedGl: [], budgetGl: [], version: 1 });
seed(r + '/fin_entities/LE01', { status: 'active', functionalCurrency: 'KES' });
const map = (roles, rules = []) => seed(r + '/fin_mapping/LE01', { roles, rules, version: 1 });
const rule = (id, account, categoryCode, costCenterId = '') => ({ id, event: 'PUR_LINE', role: 'PURCHASE', account, categoryCode, costCenterId, priority: 100, enabled: true });
seed(r + '/warehouses/WH01', { name: 'Engineering stores', materialCategoryCodes: ['SEA'], status: 'active' });
seed(r + '/procurement_setup/policy', { directToCostCenters: true });
const direct = Object.fromEntries(['material|SEA', 'service|CLN', 'material|CLN', 'service|SEA', 'material|FAST', 'material|SEAL', 'material|LIQ'].map((k) => [k, { direct: true, modules: [], subs: {} }])); seed(r + '/procurement_setup/starts', { version: 1, rules: direct });
for (const k of ['materials', 'services', 'assets', 'material', 'service', 'asset']) seed(`${r}/procurement_setup/${k}`, { version: 1, categories: [{ code: 'SEA', name: 'Seals', subcategories: [{ code: 'S1', name: 'Seal' }] }, { code: 'CLN', name: 'Cleaning', subcategories: [{ code: 'C1', name: 'Clean' }] }] });
const item = (more) => ({ type: 'service', categoryCode: 'CLN', subcategoryCode: 'C1', requirement: 'Clean the tank', technical: 'Clean tank 4 inside and outside', dateRequired: d(20), urgency: 'low', costCenterId: 'CC01', ...more });
const get = (id) => snapshot(`${r}/procurement_requirements/${id}`).data;

// ----- No account is open: the item is kept, nothing can be submitted, Finance is asked -----
map({ GRIR: '2150' });
const { id } = await call('procurement/req/draft', 'ADMIN', { title: 'Tank cleaning' });
assert.equal(id, 'REQ000000001');
const save = (body, no) => call('procurement/req/item/save', 'ADMIN', { id, expectedVersion: get(id).version, ...(no ? { no } : {}), ...item(body) });
await save({ glCode: '6100' });
assert.equal(get(id).lines[0].glCode, '', 'an account that is not open is never kept');
let seen = await call('procurement/req/get', 'ADMIN', { id });
assert.deepEqual(seen.lines[0].missing, ['GL account from Finance']);
const submit = () => call('procurement/req/submit', 'ADMIN', { id, expectedVersion: get(id).version, acknowledgeNoQuotes: true, postingVerified: true, posting: get(id).lines.map((l) => ({ key: String(l.no), costCenterId: l.costCenterId, glCode: l.glCode })) });
await assert.rejects(submit, /GL account from Finance/);
const task = ADAPTERS.find((a) => a.key === 'prc.requirement_account'), env = { orgId: org, uids: () => [], who: async () => [{ uid: 'AP' }], at: async () => [{ uid: 'AP' }], byUid: new Map(), people: [] };
let step = await task.stage(env, id, get(id));
assert.match(step.key ?? JSON.stringify(step), /set\|CLN@CC01/);
assert.ok(!JSON.stringify(step).includes('Tank'), 'Finance sees the category and cost center, not the request');

// ----- Finance opens an account for that category only -----
map({ GRIR: '2150' }, [rule('1', '6200', 'CLN')]);
step = await task.stage(env, id, get(id));
assert.match(step.key ?? JSON.stringify(step), /ready/, 'now it is up to the requester');
assert.deepEqual((await choosableAccounts(org, 'CC01', 'CLN')).accounts.map((a) => a.code), ['6200']);
assert.deepEqual((await choosableAccounts(org, 'CC01', 'SEA')).accounts, []);
await assert.rejects(() => checkChosenGl(org, 'CC01', '6200', '', { type: 'service', categoryCode: 'SEA' }), /not opened/);
seen = await call('procurement/req/get', 'ADMIN', { id });
assert.deepEqual([seen.lines[0].glCode, seen.lines[0].complete], ['6200', true], 'the waiting item takes it');
assert.deepEqual((await call('procurement/req/gl', 'ADMIN', { costCenterId: 'CC01', purchaseCategory: 'CLN', q: '6200' })).items?.map((x) => x.code) ?? ['6200'], ['6200']);

// ----- Stock and assets carry the account of their receipt -----
map({ GRIR: '2150', INVENTORY: '1500', ASSET_CLEARING: '1590' }, [rule('1', '6200', 'CLN')]);
const ask = (costCenterId, categoryCode, type) => adviseAccount(org, { costCenterId, categoryCode, type });
assert.deepEqual([(await ask('WH01', 'SEA', 'material')).code, (await ask('WH01', 'SEA', 'material')).fixed], ['1500', true]);
assert.deepEqual([(await ask('WH01', 'SEA', 'material')).leId, (await ask('WH01', 'SEA', 'material')).leName], ['LE01', 'Entity'], 'inventory setup opens for the warehouse legal entity');
assert.equal((await ask('CC01', 'SEA', 'material')).code, '', 'a cost center without a store does not take the stock account');
assert.equal((await ask('CC01', 'SEA', 'asset')).code, '1590');
assert.equal((await ask('CC01', 'CLN', 'service')).code, '6200');
assert.equal((await checkChosenGl(org, 'WH01', '1500', '', { type: 'material', categoryCode: 'SEA' })).code, '1500');
await assert.rejects(() => checkChosenGl(org, 'WH01', '1500', '', { type: 'service', categoryCode: 'SEA' }), /not opened/, 'a service cannot be charged to stock');
// Equipment is bought for an approved project, on its own requirement.
seed(r, { ...snapshot(r).data, modules: { ...snapshot(r).data.modules, PRJ: true } });
seed(r + '/prj_projects/PRJ_2026_000001', { name: 'Test bench', status: 'active', nodeId: 'CC01', budget: { base: 9000 }, wbs: [], version: 1 });
const { id: gear } = await call('procurement/req/draft', 'ADMIN', { title: 'Seal tester', kind: 'project', type: 'asset', categoryCode: 'SEA', projectId: 'PRJ_2026_000001' });
await call('procurement/req/item/save', 'ADMIN', { id: gear, ...item({ type: 'asset', categoryCode: 'SEA', subcategoryCode: 'S1', requirement: 'Seal tester', quantity: 1, uomCode: 'UOM-01-001', glCode: '6200', budget: 100 }) });
assert.equal(get(gear).lines[0].glCode, '1590', 'a chosen account gives way to the one receipts use');
assert.deepEqual(await awayFromFinance(org, [{ no: 10, type: 'material', costCenterId: 'WH01', categoryCode: 'CLN', glCode: '1500' }]), [], 'the receipt account is never a deviation');
seen = await call('procurement/req/get', 'ADMIN', { id });
await call('procurement/req/submit', 'ADMIN', { id, expectedVersion: seen.version, acknowledgeNoQuotes: true, postingVerified: true, posting: seen.lines.map((l) => ({ key: String(l.no), costCenterId: l.costCenterId, glCode: l.glCode })) });
assert.deepEqual([get(id).status === 'draft', get(id).lines.map((l) => l.glCode)], [false, ['6200']], 'submitted with the accounts shown to the requester');
console.log('requirement accounts scenario passed');
