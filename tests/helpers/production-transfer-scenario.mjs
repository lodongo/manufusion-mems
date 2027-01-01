import assert from 'node:assert/strict';
import { seed, snapshot, listDocs, deleteDoc } from './maintenance-fixture.ts';
import { stockTransferRoutes } from '../../backend/stockTransfers.ts';
import { productionOrderRoutes } from '../../backend/productionOrders.ts';
import { movementRuleRoutes } from '../../backend/stockMovement.ts';
import { recordTrailRoutes } from '../../backend/recordTrail.ts';
import { runChecks } from '../../backend/connections.ts';
import { physicalOf, stockValOf } from '../../backend/finCore.ts';

// Finance live: stock moves between warehouses through stock in transit, and a production order carries its cost from the
// store to finished stock. At the end nothing is left in transit or in work in progress, and the ledger agrees with stock.
const org = 'make', r = 'organizations/' + org, now = new Date().toISOString().slice(0, 10), fy = Number(now.slice(0, 4)), later = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
seed(r, { status: 'active', currencyCode: 'KES', modules: { INV: true, FIN: true, PLN: true, MFG: true } });
const unit = (id, level, parentId, name) => seed(`${r}/structure/${id}`, { level, code: id, name, parentId, status: 'active', attributes: { currencyCode: 'KES' } });
unit('LE01', 'legal_entity', '', 'Entity'); unit('LE02', 'legal_entity', '', 'Other entity'); unit('S1', 'site', 'LE01', 'Plant');
for (const [id, name, le] of [['WH01', 'Main store', 'S1'], ['WH02', 'Line store', 'S1'], ['WH03', 'Product store', 'S1'], ['CC10', 'Mixing', 'S1'], ['WH09', 'Foreign store', 'LE02']]) { unit(id, 'cost_center', le, name); if (id.startsWith('WH')) seed(`${r}/warehouses/${id}`, { name }); seed(`${r}/fin_cc/${id}`, { leId: 'LE01', status: 'open', glConfigured: true, allowedGl: [], budgetGl: [], version: 1 }); }
const mat = (id, uom, whs, name) => { seed(`${r}/materials/${id}`, { materialNumber: id, name, shortText: name, uom, status: 'approved', categoryCode: 'RAW', warehouseIds: whs }); for (const w of whs) seed(`${r}/inventory_material_info/${id}_${w}`, { materialId: id, warehouseId: w, uom }); };
mat('SUG', 'KG', ['WH01', 'WH02', 'WH09'], 'Sugar'); mat('BOT', 'EA', ['WH01', 'WH02'], 'Bottle'); mat('JUI', 'EA', ['WH03'], 'Juice bottle');
const accounts = { 1100: ['Inventory', 'BS'], 1150: ['Goods in transit', 'BS'], 1200: ['Work in progress', 'BS'], 5200: ['Stock differences', 'PL'], 5300: ['Production variance', 'PL'] };
for (const [c, [name, statement]] of Object.entries(accounts)) seed(`${r}/fin_accounts/LE01__${c}`, { leId: 'LE01', code: c, name, statement, status: 'active', postable: true });
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', version: 'f', loadedAt: 'f', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(Object.keys(accounts).map((code) => ({ code, name: code, postingMode: 'posting', normalBalance: 'debit' }))) });
seed(`${r}/fin_entities/LE01`, { status: 'active', functionalCurrency: 'KES' });
seed(`${r}/fin_years/LE01_${fy}`, { leId: 'LE01', fy, label: 'FY' + fy, start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'active', periods: [{ no: 1, name: 'Year', start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'open' }] });
const roles = { INVENTORY: '1100', IN_TRANSIT: '1150', WIP: '1200', STOCK_DIFF: '5200', PRODUCTION_VARIANCE: '5300' };
seed(`${r}/fin_mapping/LE01`, { roles: { INVENTORY: '1100', STOCK_DIFF: '5200' }, version: 1 });
const stock = (m, w, qty, value) => { seed(`${r}/material_journal/OPEN_${m}_${w}`, { materialId: m, warehouseId: w, materialNumber: m, type: 'OPENING', status: 'posted', reconciled: true, balancesDelta: { physicalStock: qty } }); seed(`${r}/fin_stock/${w}__${m}`, { leId: 'LE01', warehouseId: w, materialId: m, qtyM: qty * 10000, valueC: value * 100, glCode: '1100' }); };
stock('SUG', 'WH01', 100, 1000); stock('BOT', 'WH01', 1000, 5000);
seed(`${r}/positions/ROL_W`, { title: 'Worker', parentCode: 'ROL_M' }); seed(`${r}/positions/ROL_M`, { title: 'Plant manager' });
const P = {
    ASKER: ['INV.transfer.view', 'INV.transfer.request'], SENDER: ['INV.transfer.view', 'INV.transfer.dispatch', 'INV.transfer.receive', 'INV.production.issue', 'PLN.orders.view'], TAKER: ['INV.transfer.view', 'INV.transfer.dispatch', 'INV.transfer.receive'],
    PLANNER: ['PLN.orders.view', 'PLN.orders.plan', 'MFG.view', 'ADM.records.search'], MAKER: ['PLN.orders.view', 'PLN.orders.output'], CLOSER: ['PLN.orders.view', 'PLN.orders.close', 'PLN.configure'], BOSS: ['INV.transfer.view', 'INV.transfer.approve', 'PLN.orders.view', 'PLN.orders.release'], OUT: ['INV.transfer.view', 'INV.transfer.request', 'PLN.orders.view'],
};
for (const u of Object.keys(P)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', role: 'x', assignments: [{ type: 'primary', positionCode: u === 'BOSS' ? 'ROL_M' : 'ROL_W', nodeId: u === 'OUT' ? 'LE02' : 'LE01' }] });
const routes = { ...stockTransferRoutes, ...productionOrderRoutes, ...movementRuleRoutes, ...recordTrailRoutes };
const ctx = (uid, body, testMode) => ({ uid, orgId: org, role: testMode ? 'org_super_admin' : 'x', testMode, bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: testMode ? ['*'] : P[uid], directPermissions: testMode ? ['*'] : P[uid], grants: [{ source: 'job', nodeId: uid === 'OUT' ? 'LE02' : 'LE01', roleCode: 'x', permissions: P[uid] }], body, actor: { uid, email: uid + '@x.test' }, meta: {} });
const call = (path, uid, body = {}, test = false) => routes['POST /api/org/' + path][0](ctx(uid, body, test));
const T = (id) => snapshot(`${r}/stock_transfers/${id}`).data, M = (id) => snapshot(`${r}/production_orders/${id}`).data, step = async (path, uid, id, d, body = {}) => call(path, uid, { id, version: d(id).version, ...body });
const balance = async (gl) => Math.round((await listDocs(r + '/fin_bal')).filter((b) => b.data.glCode === gl).reduce((t, b) => t + Number(b.data.drC || 0) - Number(b.data.crC || 0), 0)) / 100;
const agrees = async (what) => { let t = 0; for (const d of await listDocs(r + '/fin_stock')) t += Number(d.data.valueC) / 100; assert.equal(Math.round((await balance('1100')) * 100), Math.round((t - 6000) * 100), 'inventory in the ledger equals the value of the stock: ' + what); };
const held = async (m, w) => [(await physicalOf(org, w, m)).physical, Math.round((await stockValOf(org, w, m)).value * 100) / 100];

// ----- Transfer -----
const ask = { fromId: 'WH01', toId: 'WH02', reason: 'Line is short of sugar', neededOn: later(1), lines: [{ materialId: 'SUG', qty: 33 }, { materialId: 'BOT', qty: 300 }] };
await assert.rejects(() => call('inv/transfers/save', 'ASKER', { ...ask, toId: 'WH09' }), /different legal entities/);
await assert.rejects(() => call('inv/transfers/save', 'ASKER', { ...ask, lines: [{ materialId: 'SUG', qty: 101 }] }), /only 100 is available/);
await assert.rejects(() => call('inv/transfers/save', 'OUT', ask), /warehouse you work in/);
const { id: t1 } = await call('inv/transfers/save', 'ASKER', ask);
assert.equal(T(t1).value, 1830);
await assert.rejects(() => step('inv/transfers/dispatch', 'SENDER', t1, T, { confirm: true, ref: 'Truck 1' }), /not ready/);
await assert.rejects(() => step('inv/transfers/decide', 'ASKER', t1, T, { action: 'approve' }), /denied|right to approve/);
await step('inv/transfers/decide', 'BOSS', t1, T, { action: 'approve' });
await assert.rejects(() => call('inv/transfers/get', 'OUT', { id: t1 }), /not found/);
await assert.rejects(() => step('inv/transfers/dispatch', 'SENDER', t1, T, { confirm: true, ref: 'Truck 1' }), /Stock in transit/, 'nothing moves while the account is missing');
assert.equal(T(t1).status, 'approved'); assert.deepEqual(await held('SUG', 'WH01'), [100, 1000]);
seed(`${r}/fin_mapping/LE01`, { roles, version: 2 });
await assert.rejects(() => call('inv/transfers/dispatch', 'SENDER', { id: t1, version: 1, confirm: true, ref: 'Truck 1' }), /changed since/);
await step('inv/transfers/dispatch', 'SENDER', t1, T, { confirm: true, ref: 'Truck 1' });
assert.deepEqual([T(t1).status, await balance('1150'), ...(await held('SUG', 'WH01'))], ['in_transit', 1830, 67, 670]); await agrees('sent');
assert.equal((await call('inv/transfers/get', 'SENDER', { id: t1 })).transfer.value, null, 'the store sees quantities, not values');
await assert.rejects(() => step('inv/transfers/receive', 'SENDER', t1, T, { confirm: true, lines: [{ no: 10, qty: 1 }] }), /someone else must receive/);
await assert.rejects(() => step('inv/transfers/receive', 'TAKER', t1, T, { confirm: true, lines: [{ no: 10, qty: 34 }] }), /0 to 33/);
await step('inv/transfers/receive', 'TAKER', t1, T, { confirm: true, lines: [{ no: 10, qty: 20 }, { no: 20, qty: 300 }] });
assert.deepEqual([T(t1).status, await balance('1150'), ...(await held('SUG', 'WH02'))], ['in_transit', 130, 20, 200]);
await assert.rejects(() => step('inv/transfers/receive', 'TAKER', t1, T, { confirm: true, last: true, lines: [{ no: 10, qty: 10 }] }), /missing/);
await step('inv/transfers/receive', 'TAKER', t1, T, { confirm: true, last: true, lines: [{ no: 10, qty: 10 }], note: 'Three kilos spilled from a torn bag' });
assert.deepEqual([T(t1).status, T(t1).shortage.value], ['short', 30]);
await step('inv/transfers/decide', 'BOSS', t1, T, { action: 'lost', note: 'Torn bag seen at the gate by security' });
assert.deepEqual([T(t1).status, await balance('1150'), await balance('5200')], ['received', 0, 30]); await agrees('received');
await assert.rejects(() => step('inv/transfers/receive', 'TAKER', t1, T, { confirm: true, lines: [{ no: 10, qty: 1 }] }), /Nothing can be received/);
// Goods that come back, and a request that is cancelled.
const { id: t2 } = await call('inv/transfers/save', 'ASKER', { ...ask, lines: [{ materialId: 'SUG', qty: 7 }] });
await step('inv/transfers/decide', 'BOSS', t2, T, { action: 'approve' }); await step('inv/transfers/dispatch', 'SENDER', t2, T, { confirm: true, ref: 'Truck 2' });
await step('inv/transfers/receive', 'TAKER', t2, T, { confirm: true, last: true, lines: [], note: 'The truck returned before it arrived' });
await step('inv/transfers/decide', 'BOSS', t2, T, { action: 'back', note: 'Goods are back in the main store' });
assert.deepEqual([await held('SUG', 'WH01'), await balance('1150')], [[67, 670], 0]); await agrees('back');

// ----- Production -----
const at = '2020-01-01T00:00:00.000Z', rel = { status: 'active', approvedAt: at, effectiveFrom: '2020-01-01', siteId: '' };
seed(`${r}/mfg_items/FG`, { name: 'Juice', category: 'FINISHED', uom: 'EA', status: 'approved', inventoryMaterialId: 'JUI' });
seed(`${r}/mfg_items/SYR`, { name: 'Syrup', category: 'INTERMEDIATE', uom: 'KG', status: 'approved' });
seed(`${r}/mfg_boms/B1`, { ...rel, name: 'Juice recipe', parentSkuId: 'FG', outputQty: 10, outputUom: 'EA', components: [{ source: 'WAREHOUSE', materialId: 'BOT', warehouseId: 'WH02', quantity: 10, uom: 'EA', splitRule: 'WHOLE' }, { source: 'SKU', skuId: 'SYR', quantity: 1, uom: 'KG' }] });
seed(`${r}/mfg_boms/B2`, { ...rel, name: 'Syrup recipe', parentSkuId: 'SYR', outputQty: 1, outputUom: 'KG', components: [{ source: 'WAREHOUSE', materialId: 'SUG', warehouseId: 'WH02', quantity: 1000, uom: 'GRAM' }] });
seed(`${r}/pln_requirements/CMR000000001`, { status: 'firmed', title: 'January', siteId: 'S1', lines: [{ no: 10, skuId: 'FG', quantity: 200, needDate: later(3) }], history: [] });
assert.equal((await runChecks(org)).find((c) => c.id === 'plan_no_order').issues.length, 1, 'a firm need without an order is found');
const plan = { skuId: 'FG', qty: 200, centreId: 'CC10', outputId: 'WH03', storeId: 'WH02', start: now, end: later(2), planId: 'CMR000000001' };
const pre = await call('pln/orders/preview', 'PLANNER', plan);
assert.deepEqual([pre.problems, pre.planCost, pre.components.map((c) => [c.number, c.planned, c.short])], [[], 1200, [['BOT', 200, 0], ['SUG', 20, 0]]], 'an intermediate without stock is replaced by its own recipe');
assert.match((await call('pln/orders/preview', 'PLANNER', { ...plan, outputId: 'WH02' })).problems[0], /not set up in the warehouse/);
const { id: m1 } = await call('pln/orders/save', 'PLANNER', plan);
await assert.rejects(() => step('pln/orders/issue', 'SENDER', m1, M, { confirm: true, receivedBy: 'MAKER', lines: [{ no: 10, qty: 1 }] }), /not released/);
await step('pln/orders/decide', 'BOSS', m1, M, { action: 'approve' });
assert.equal((await physicalOf(org, 'WH02', 'SUG')).available, 10, 'released material is kept for the order');
await assert.rejects(() => step('pln/orders/output', 'MAKER', m1, M, { confirm: true, qty: 10 }), /No material was issued/);
await assert.rejects(() => step('pln/orders/issue', 'SENDER', m1, M, { confirm: true, receivedBy: 'SENDER', lines: [{ no: 10, qty: 1 }] }), /cannot be you/);
await assert.rejects(() => step('pln/orders/issue', 'SENDER', m1, M, { confirm: true, receivedBy: 'MAKER', lines: [{ no: 20, qty: 25 }] }), /over the recipe/);
await step('pln/orders/issue', 'SENDER', m1, M, { confirm: true, receivedBy: 'MAKER', lines: [{ no: 10, qty: 200 }, { no: 20, qty: 25 }], note: 'First mix was too thin' });
assert.deepEqual([await balance('1200'), (await physicalOf(org, 'WH02', 'SUG')).available], [1250, 5]); await agrees('issued');
await step('pln/orders/issue', 'SENDER', m1, M, { kind: 'return', confirm: true, receivedBy: 'MAKER', lines: [{ no: 20, qty: 2 }], note: 'Two kilos were not used' });
assert.equal(await balance('1200'), 1230);
await step('pln/orders/output', 'MAKER', m1, M, { confirm: true, qty: 150, batch: 'a-1', expiry: later(90) });
assert.deepEqual([await balance('1200'), await held('JUI', 'WH03')], [330, [150, 900]]); await agrees('output');
await assert.rejects(() => step('pln/orders/output', 'MAKER', m1, M, { confirm: true, qty: 70 }), /At most 60 more/);
await step('pln/orders/output', 'MAKER', m1, M, { confirm: true, qty: 45, scrap: 5, note: 'Five bottles broke in filling' });
await step('pln/orders/output/take-back', 'CLOSER', m1, M, { no: 2, qty: 5, note: 'Five units were counted twice at the line' });
assert.deepEqual([M(m1).done, await balance('1200'), await held('JUI', 'WH03')], [190, 90, [190, 1140]]); await agrees('taken back');
await assert.rejects(() => step('pln/orders/close', 'MAKER', m1, M, { confirm: true, note: 'x'.repeat(20) }), /denied|cannot be closed/);
await step('pln/orders/close', 'CLOSER', m1, M, { confirm: true, note: 'Extra sugar in the first mix and five broken bottles' });
assert.deepEqual([M(m1).status, M(m1).closing.difference], ['cost_review', 90]);
await assert.rejects(() => step('pln/orders/decide', 'CLOSER', m1, M, { action: 'approve' }), /denied|right to approve/);
await step('pln/orders/decide', 'BOSS', m1, M, { action: 'approve' });
assert.deepEqual([M(m1).status, await balance('1200'), await balance('5300')], ['closed', 0, 90], 'nothing stays in work in progress'); await agrees('closed');
const seen = (await call('pln/orders/get', 'PLANNER', { id: m1 })).order;
assert.deepEqual([seen.difference.total, seen.difference.price, seen.difference.use, seen.wip], [90, 0, 90, 0]);
const trail = await call('records/trail', 'PLANNER', { type: 'MO', id: m1 }); assert.ok(trail.records.some((x) => x.type === 'CMR' || x.type === 'MO'));
assert.equal((await runChecks(org)).find((c) => c.id === 'plan_no_order').issues.length, 0);
// Cancelled before use: the reserved material is free again.
const { id: m2 } = await call('pln/orders/save', 'PLANNER', { ...plan, qty: 50, planId: '' }); await step('pln/orders/decide', 'BOSS', m2, M, { action: 'approve' });
const free = (await physicalOf(org, 'WH02', 'BOT')).available; await step('pln/orders/cancel', 'PLANNER', m2, M, { note: 'The customer moved the order' });
assert.equal((await physicalOf(org, 'WH02', 'BOT')).available, free + 50);
// Limits, and a test order that touches neither stock nor ledger.
await call('pln/orders/limits', 'CLOSER', { expectedVersion: 0, reason: 'Small orders need one signature', rules: { productionFrom: 5000, overUsePct: 10, overOutputPct: 0, varianceFrom: 100 } });
await assert.rejects(() => call('pln/orders/limits', 'CLOSER', { expectedVersion: 1, reason: 'Wrong on purpose here', rules: { productionFrom: 5000, overUsePct: 101, overOutputPct: 0, varianceFrom: 100 } }), /0 to 100/);
const { id: m3 } = await call('pln/orders/save', 'PLANNER', { ...plan, qty: 10, planId: '' }); assert.equal(M(m3).steps.length, 0); await step('pln/orders/decide', 'BOSS', m3, M, { action: 'approve' }); assert.equal(M(m3).status, 'released');
const before = JSON.stringify([await listDocs(r + '/material_journal'), await listDocs(r + '/fin_journal')]);
const { id: tt } = await call('inv/transfers/save', 'ASKER', ask, true); for (const [path, body] of [['decide', { action: 'approve' }], ['dispatch', { confirm: true, ref: 'Test' }], ['receive', { confirm: true, lines: [{ no: 10, qty: 33 }, { no: 20, qty: 300 }] }]]) await call('inv/transfers/' + path, 'ASKER', { id: tt, version: T(tt).version, ...body }, true);
assert.equal(T(tt).status, 'received'); assert.equal(JSON.stringify([await listDocs(r + '/material_journal'), await listDocs(r + '/fin_journal')]), before);
const list = await call('pln/orders/list', 'PLANNER'); assert.equal(list.rows.length, 3); assert.equal((await call('inv/transfers/list', 'BOSS')).totals.open, 0);
await deleteDoc(r + '/x');
console.log('production and transfer scenario passed');
