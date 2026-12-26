import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { purchaseRequirementRoutes } from '../../backend/purchaseRequirements.ts';
import { quotationRoutes } from '../../backend/quotations.ts';
import { purchaseOrderRoutes } from '../../backend/purchaseOrders.ts';
import { procurementRoutes } from '../../backend/procurement.ts';
import { apRoutes } from '../../backend/accountsPayable.ts';
import { PROCUREMENT_UNITS } from '../../backend/procurementUnits.ts';
import { unitRuleRoutes } from '../../backend/unitRules.ts';
import { poFinanceRoutes } from '../../backend/poFinance.ts';
import { receivedPart, servicePartProblem } from '../../src/shared/unitRules.ts';

// Which units materials and services are ordered in, how each is received, and nothing received in parts where the unit or the
// material does not allow it.
const org = 'unitr', r = 'organizations/' + org, day = (n) => new Date(Date.now() + n * 86_400_000).toISOString(), d = (n) => day(n).slice(0, 10), byCode = (c) => PROCUREMENT_UNITS.find((u) => u.code === c), unit = byCode('UOM-20-001'), kilo = byCode('UOM-01-002');
seed(r, { status: 'active', name: 'Company', currencyCode: 'KES', modules: { PRC: true, FIN: true, INV: true, PRJ: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } });
for (const c of ['CC01', 'WH01', 'WH02']) seed(r + '/structure/' + c, { level: 'cost_center', code: c, name: 'Center ' + c, parentId: 'LE01', status: 'active', attributes: c[0] === 'W' ? { costType: 'WHS' } : {} });
for (const w of ['WH01', 'WH02']) seed(r + '/warehouses/' + w, { name: w, materialCategoryCodes: ['FAST'], status: 'active' });
seed('reference/currencies', { ratesUpdatedAt: day(0), items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 130 }] });
const PERMS = { CLERK: [], BOSS: ['PRC.req.approve'], BUYER: ['PRC.req.acknowledge', 'PRC.req.viewall', 'PRC.quotes.view', 'PRC.quotes.manage', 'PRC.po.view', 'PRC.po.manage'], SETUP: ['PRC.setup.view', 'PRC.setup.manage'], STORE: ['PRC.po.view', 'PRC.po.receive', 'PRC.po.viewall', 'INV.receive'], STEWARD: ['PRC.materials.manage'] };
for (const p of Object.values(PERMS)) p.push('PRC.case.view', 'PRC.req.raise');
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [{ type: 'primary', positionCode: u === 'BOSS' ? 'ROL_B' : u === 'STEWARD' ? 'ROL_S' : 'ROL_A' }] });
seed(r + '/positions/ROL_A', { title: 'Clerk', parentCode: 'ROL_B' }); seed(r + '/positions/ROL_B', { title: 'Manager' }); seed(r + '/positions/ROL_S', { title: 'Data steward' });
const code = ['1500', '1590', '2150', '6100'];
for (const c of code) seed(`${r}/fin_accounts/LE01__${c}`, { leId: 'LE01', code: c, name: 'Account ' + c, statement: c[0] === '6' ? 'PL' : 'BS', status: 'active', postable: true });
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', version: 'f', loadedAt: 'f', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(code.map((c) => ({ code: c, name: 'Account ' + c, postingMode: 'posting', normalBalance: 'debit' }))) });
for (const c of ['CC01', 'WH01', 'WH02']) seed(r + '/fin_cc/' + c, { leId: 'LE01', status: 'open', glConfigured: true, allowedGl: code, budgetGl: [], version: 1 });
seed(r + '/fin_entities/LE01', { status: 'not_live', functionalCurrency: 'KES' });
seed(r + '/fin_mapping/LE01', { roles: { GRIR: '2150', INVENTORY: '1500', ASSET_CLEARING: '1590' }, rules: [{ id: '1', event: 'PUR_LINE', role: 'PURCHASE', account: '6100', categoryCode: 'CLN', costCenterId: '', priority: 100, enabled: true }], version: 1 });
seed(r + '/procurement_setup/policy', { directToCostCenters: true }); seed(r + '/procurement_setup/buyer_groups', { groups: [] });
const direct = Object.fromEntries(['material|SEA', 'service|CLN', 'material|CLN', 'service|SEA', 'material|FAST', 'material|SEAL', 'material|LIQ'].map((k) => [k, { direct: true, modules: [], subs: {} }])); seed(r + '/procurement_setup/starts', { version: 1, rules: direct });
const cats = { material: [['FAST', 'Fasteners', 'NUT'], ['SEAL', 'Seals', 'RING']], service: [['CLN', 'Cleaning', 'C1']], asset: [['PLT', 'Plant', 'PUMP']] };
for (const [k, list] of Object.entries(cats)) seed(`${r}/procurement_setup/${k}`, { version: 1, categories: list.map(([c, name, s]) => ({ code: c, name, subcategories: [{ code: s, name: s }] })) });
const base = 'module_workspaces/PRC/catalogs/materials';
seed(base, { status: 'active', version: 'v', sha256: 'master-test', loadedAt: 'v', sections: { categories: 1, subcategories: 1, families: 1, items: 1, attributes: 1 } });
const part = (k, v) => seed(`${base}/parts/${k}_0`, { json: JSON.stringify(v) });
part('categories', [{ code: 'FAST', name: 'Fasteners' }]); part('subcategories', [{ code: 'NUT', name: 'Nuts', categoryCode: 'FAST' }]); part('families', [{ code: 'LOCK', name: 'Lock nuts', categoryCode: 'FAST', subcategoryCode: 'NUT' }]);
part('items', [{ code: 'NUT-LOCK', name: 'Lock Nut', categoryCode: 'FAST', subcategoryCode: 'NUT', familyCode: 'LOCK', attributes: ['SIZE', 'GRADE', 'FINISH'], requiredAttributes: ['SIZE', 'GRADE'] }]);
part('attributes', [{ code: 'SIZE', name: 'Size', dataType: 'decimal' }, { code: 'GRADE', name: 'Grade', dataType: 'text' }, { code: 'FINISH', name: 'Finish', dataType: 'text' }]);
seed('module_workspaces/PRC/metadata/unitsOfMeasure', { items: [{ code: unit.code, active: true }] });
for (const f of ['PRC-001', 'PRC-002']) seed(r + '/workflow_registry/' + f, { enabled: true, name: f, steps: [{ mode: 'role', role: 'ROL_S' }] });
const nut = (more) => ({ status: 'approved', categoryCode: 'FAST', subcategoryCode: 'NUT', familyCode: 'LOCK', materialCode: 'NUT-LOCK', uom: unit.code, warehouseIds: ['WH01', 'WH02'], ...more });
seed(r + '/materials/M8', nut({ materialNumber: 'FAST000008', name: 'Lock Nut M8', attributes: { SIZE: '8', GRADE: 'A2' } }));
seed(r + '/materials/M9', nut({ materialNumber: 'FAST000009', name: 'Lock Nut M9', attributes: { SIZE: '9', GRADE: 'A2' } }));

const routes = { ...procurementRoutes, ...purchaseRequirementRoutes, ...quotationRoutes, ...purchaseOrderRoutes, ...apRoutes, ...unitRuleRoutes, ...poFinanceRoutes };
const ctx = (uid, body = {}) => ({ uid, orgId: org, role: 'x', bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: PERMS[uid].map((p) => ({ source: 'job', permissions: [p], scope: 'all' })), actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body, claims: { email: uid + '@x.test' } });
const call = (path, uid, body) => routes['POST /api/org/' + path][0](ctx(uid, body)), req = (path, uid, body) => call('procurement/req/' + path, uid, body);
const get = (p) => snapshot(`${r}/${p}`)?.data, R = (id) => get('procurement_requirements/' + id);

// ----- What one receipt stands for -----
const half = (partial, ask, whole = false) => receivedPart({ partial, whole }, 'kg', { ordered: 80, outstanding: 80, ...ask });
assert.deepEqual([half('absolute', { qty: 20 }), half('percent', { pct: 25 }), half('either', { pct: 25 }), half('none', { qty: 80 }), half('none', { pct: 100 })], [20, 20, 20, 80, 80]);
assert.throws(() => half('none', { qty: 79 }), /in full only/); assert.throws(() => half('none', { pct: 50 }), /in full only/);
assert.throws(() => half('absolute', { pct: 25 }), /not by percentage/); assert.throws(() => half('percent', { qty: 20 }), /by percentage/);
assert.throws(() => half('either', { qty: 81 }), /only 80 kg/); assert.throws(() => half('either', { pct: 101 }), /up to 100/); assert.throws(() => half('absolute', { qty: 1.5 }, true), /whole numbers/);
assert.equal(receivedPart({ partial: 'percent', whole: false }, 'kg', { ordered: 7, outstanding: 4.6667, pct: 66.6667 }), 4.6667, 'the last percentage closes the line');
assert.match(servicePartProblem({ partial: 'none', whole: false }, 'job', 'percent', 0.5, false), /in full only/); assert.equal(servicePartProblem({ partial: 'none', whole: false }, 'job', 'quantity', 1, true), '');
assert.match(servicePartProblem({ partial: 'absolute', whole: false }, 'h', 'milestone', 1, false), /not by percentage/); assert.match(servicePartProblem({ partial: 'percent', whole: false }, 'job', 'amount', 1, false), /by percentage/);

// ----- The setup -----
const setup = () => call('procurement/setup/units/get', 'SETUP'), row = async (c) => (await setup()).units.find((u) => u.code === c);
let s = await setup();
assert.equal(s.version, 0); assert.ok(s.units.length > 200, 'every unit of every category is listed'); assert.ok(new Set(s.units.map((u) => u.categoryCode)).size > 30);
assert.equal(s.units[0].code, unit.code, 'the most used unit comes first'); assert.deepEqual([(await row('SRV-01-001')).partial, (await row(unit.code)).whole], ['either', true]);
const change = async (code, more) => { const { materials, services, receive, partial, whole, priority } = await row(code); return { code, materials, services, receive, partial, whole, priority, ...more }; };
const save = async (changes, reason = 'Agreed with the stores team', version) => call('procurement/setup/units/save', 'SETUP', { version: version ?? (await setup()).version, reason, changes });
await assert.rejects(async () => save([await change(unit.code, { partial: 'none' })], 'short'), /reason/);
await assert.rejects(async () => save([await change(unit.code, { partial: 'sometimes' })]), /in parts/);
await assert.rejects(async () => save([await change(unit.code, { priority: 0 })]), /1 to 999/);
await assert.rejects(async () => save([await change(unit.code, {})]), /Nothing has changed/);
await assert.rejects(async () => save([{ ...(await change(unit.code, {})), code: 'NOPE' }]), /not in the list/);
await assert.rejects(async () => save(s.units.filter((u) => u.services).map((u) => ({ ...u, services: false }))), /one for services/);
await save([await change(kilo.code, { partial: 'percent', priority: 5 })]);
await assert.rejects(async () => save([await change(unit.code, { partial: 'none' })], undefined, 0), /changed meanwhile/);
assert.equal((await setup()).units[0].code, kilo.code, 'priority decides the order'); assert.equal(get('procurement_setup/units/versions/1').changes[0].to.partial, 'percent');
assert.ok((await listDocs('audit_events')).concat(await listDocs(r + '/audit_events')).some((x) => JSON.stringify(x.data).includes('org.procurement.setup.units.save')), 'the change is audited');

// ----- The requirement -----
const { id } = await req('draft', 'CLERK', { title: 'Lock nuts', kind: 'material', categoryCode: 'FAST' });
const item = (more = {}) => ({ id, type: 'material', categoryCode: 'FAST', subcategoryCode: 'NUT', source: 'master', materialId: 'M8', requirement: 'Lock nut for the filler', technical: 'Stainless lock nut for the filler', attributes: {}, quantity: 80, uomCode: unit.code, dateRequired: d(20), urgency: 'medium', costCenterId: 'WH02', ...more });
await assert.rejects(() => req('item/save', 'CLERK', item({ quantity: 1.5 })), /whole numbers/);
await assert.rejects(() => req('item/save', 'CLERK', item({ uomCode: 'UOM-05-005' })), /materials are not ordered in/);
const groups = (await req('options', 'CLERK', { id })).units;
assert.equal(groups[0].units[0].code, kilo.code); assert.ok(groups.every((g) => g.units.every((u) => u.materials || u.services)));
assert.equal((await req('materials/find', 'CLERK', { q: 'Lock Nut M8', categoryCode: 'FAST' })).items[0].uomCode, unit.code, 'the form takes the unit of the material');
let saved = await req('item/save', 'CLERK', item({ uomCode: kilo.code }));
assert.ok(saved.missing.some((m) => /Quantity in .*, the unit of FAST000008/.test(m)), 'a stocked material is bought in its own unit: ' + saved.missing);
saved = await req('item/save', 'CLERK', item({ no: 10 })); assert.deepEqual(saved.missing, []);
await save([await change(unit.code, { materials: false })]);
const submit = async (x = id) => { const v = await req('get', 'CLERK', { id: x }); return req('submit', 'CLERK', { id: x, acknowledgeNoQuotes: true, postingVerified: true, posting: v.lines.map((l) => ({ key: String(l.no), costCenterId: l.costCenterId, glCode: l.glCode })) }); };
await assert.rejects(() => submit(), /no longer orders in/);
await save([await change(unit.code, { materials: true })]);
const sv = (await req('draft', 'CLERK', { title: 'Cleaning', kind: 'service', categoryCode: 'CLN' })).id;
const clean = (more) => ({ id: sv, type: 'service', categoryCode: 'CLN', subcategoryCode: 'C1', source: 'description', requirement: 'Clean the filling hall', technical: 'Night cleaning of the filling hall', quantity: 1, dateRequired: d(20), urgency: 'medium', costCenterId: 'CC01', ...more });
await req('item/save', 'CLERK', clean({})); assert.deepEqual([R(sv).lines[0].uomCode, R(sv).lines[0].quantity], ['SRV-01-001', 1]);
await req('item/save', 'CLERK', clean({ no: 10, uomCode: 'UOM-05-005', quantity: 40 })); assert.deepEqual([R(sv).lines[0].uomCode, R(sv).lines[0].quantity], ['UOM-05-005', 40]);
await assert.rejects(() => req('item/save', 'CLERK', clean({ no: 10, uomCode: 'UOM-21-001', quantity: 1 })), /services are not ordered in/);

// ----- The receipt -----
const pdf = { kind: 'delivery_note', name: 'x.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' };
seed(r + '/vendors/V1', { name: 'Supplier', status: 'approved' }); seed(r + '/procurement_requisitions/PRQ000000001', { status: 'converted', requesterUid: 'CLERK' });
const order = (po, u, more = {}) => seed(`${r}/procurement_orders/${po}-V1`, { number: po, version: 1, status: 'sent', sentAt: day(-3), approvedAt: day(-3), vendorId: 'V1', vendorName: 'Supplier', currency: 'KES', total: 800, poType: more.type ?? 'material', createdBy: 'BUYER', requesterUids: ['CLERK'], charges: [], deliveries: [], receipts: [], history: [], lines: [{ no: 10, type: 'material', costCenterId: 'WH02', itemName: 'Lock Nut M8', materialId: 'M8', materialNumber: 'FAST000008', quantity: 80, netUnitPrice: 10, total: 800, unit: u.symbol, uomCode: u.code, categoryCode: 'FAST', subcategoryCode: 'NUT', dateRequired: d(5), requisitionId: 'PRQ000000001', requirementId: id, ...more }] });
let note = 0;
const receive = async (po, line) => { const l = (await call('procurement/orders/receive/prepare', 'STORE', { id: po + '-V1' })).lines[0]; return call('procurement/orders/receive', 'STORE', { id: po + '-V1', ref: 'DN-' + ++note, date: d(0), deliveryNote: pdf, lines: [{ no: 10, ...line }], postingVerified: true, posting: [{ key: '10', costCenterId: l.costCenterId, glCode: l.debitGlCode || l.glCode || '' }] }); };
const got = (po) => get(`procurement_orders/${po}-V1`).lines[0].receivedQty;
order('PO00000001', unit); await assert.rejects(() => receive('PO00000001', { pct: 50 }), /not by percentage/); await assert.rejects(() => receive('PO00000001', { qty: 1.5 }), /whole numbers/); await receive('PO00000001', { qty: 30 }); assert.equal(got('PO00000001'), 30);
await save([await change(unit.code, { partial: 'none' })]);
await assert.rejects(() => receive('PO00000001', { qty: 20 }), /in full only/, 'the rule of today decides, also on an open order');
await receive('PO00000001', { qty: 50 }); assert.equal(got('PO00000001'), 80);
order('PO00000002', kilo); await assert.rejects(() => receive('PO00000002', { qty: 20 }), /by percentage/); await receive('PO00000002', { pct: 25 }); assert.equal(got('PO00000002'), 20); await receive('PO00000002', { qty: 60 }); assert.equal(got('PO00000002'), 80);
await save([await change(unit.code, { partial: 'absolute' })]);
seed(r + '/procurement_material_info/M8_WH02', { partialDelivery: 'FULL' });
order('PO00000003', unit); assert.deepEqual((await call('procurement/orders/receive/prepare', 'STORE', { id: 'PO00000003-V1' })).lines[0].rule, { partial: 'none', whole: true, receive: 'count', why: 'material' });
await assert.rejects(() => receive('PO00000003', { qty: 20 }), /in full only/, 'the material is stricter than its unit'); await receive('PO00000003', { qty: 80 }); assert.equal(got('PO00000003'), 80);
const job = { symbol: 'job', code: 'SRV-01-001' }, svc = { type: 'service', costCenterId: 'CC01', materialId: '', materialNumber: '', itemName: 'Cleaning', categoryCode: 'CLN', subcategoryCode: 'C1', quantity: 1, netUnitPrice: 800, glCode: '6100' };
const files = ['timesheet', 'report', 'invoice'].map((kind) => ({ ...pdf, kind }));
const render = (po, line) => call('procurement/orders/service/render', 'CLERK', { id: po + '-V1', periodFrom: d(-2), periodTo: d(0), invoiceNo: 'I' + ++note, invoiceDate: d(0), invoiceAmount: 400, signedStamped: true, files, lines: [{ no: 10, ...line }] });
await save([await change('SRV-01-001', { partial: 'none' })]);
order('PO00000004', job, svc); await assert.rejects(() => render('PO00000004', { basis: 'percent', pct: 50 }), /in full only/); await assert.rejects(() => render('PO00000004', { basis: 'amount', amount: 400 }), /in full only/);
await save([await change('SRV-01-001', { partial: 'percent' })]);
await assert.rejects(() => render('PO00000004', { basis: 'amount', amount: 400 }), /by percentage/); await render('PO00000004', { basis: 'percent', pct: 50 });
assert.equal(get('procurement_orders/PO00000004-V1').receipts[0].lines[0].amount, 400);
console.log('unit rules scenario passed');
