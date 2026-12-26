import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { purchaseStartRoutes } from '../../backend/purchaseStarts.ts';
import { startOf } from '../../src/shared/purchaseStarts.ts';
import { purchaseRequirementRoutes } from '../../backend/purchaseRequirements.ts';
import { quotationRoutes } from '../../backend/quotations.ts';
import { purchaseOrderRoutes } from '../../backend/purchaseOrders.ts';
import { procurementRoutes } from '../../backend/procurement.ts';
import { apRoutes } from '../../backend/accountsPayable.ts';
import { PROCUREMENT_UNITS } from '../../backend/procurementUnits.ts';
import { ADAPTERS } from '../../backend/workflowAdapters.ts';
import { agreement } from '../../backend/materialMatch.ts';

// One category per requirement, projects behind equipment, every material in the master data, a status that follows the order,
// and goods received only as the material that was ordered.
const org = 'mast', r = 'organizations/' + org, day = (n) => new Date(Date.now() + n * 86_400_000).toISOString(), d = (n) => day(n).slice(0, 10), unit = PROCUREMENT_UNITS.find((u) => u.active && u.selectable);
seed(r, { status: 'active', name: 'Company', currencyCode: 'KES', modules: { PRC: true, FIN: true, INV: true, PRJ: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } });
for (const c of ['CC01', 'WH01', 'WH02']) seed(r + '/structure/' + c, { level: 'cost_center', code: c, name: 'Center ' + c, parentId: 'LE01', status: 'active', attributes: c[0] === 'W' ? { costType: 'WHS' } : {} });
for (const w of ['WH01', 'WH02']) seed(r + '/warehouses/' + w, { name: w, materialCategoryCodes: ['FAST'], status: 'active' });
seed('reference/currencies', { ratesUpdatedAt: day(0), items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 130 }] });
const PERMS = { CLERK: [], BOSS: ['PRC.req.approve'], BUYER: ['PRC.req.acknowledge', 'PRC.req.viewall', 'PRC.quotes.view', 'PRC.quotes.manage', 'PRC.po.view', 'PRC.po.manage'], STORE: ['PRC.po.view', 'PRC.po.receive', 'PRC.po.viewall', 'INV.receive'], STEWARD: ['PRC.materials.manage'], SETUP: ['PRC.setup.manage', 'PRC.setup.view'] };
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
const nut = (more) => ({ status: 'approved', categoryCode: 'FAST', subcategoryCode: 'NUT', familyCode: 'LOCK', materialCode: 'NUT-LOCK', uom: unit.code, warehouseIds: ['WH01'], ...more });
seed(r + '/materials/M8', nut({ materialNumber: 'FAST000008', name: 'Lock Nut M8', attributes: { SIZE: '8', GRADE: 'A2' } }));
seed(r + '/materials/M9', nut({ materialNumber: 'FAST000009', name: 'Lock Nut M9', attributes: { SIZE: '9', GRADE: 'A2' } }));

const routes = { ...purchaseStartRoutes, ...procurementRoutes, ...purchaseRequirementRoutes, ...quotationRoutes, ...purchaseOrderRoutes, ...apRoutes };
const ctx = (uid, body = {}) => ({ uid, orgId: org, role: 'x', bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: PERMS[uid].map((p) => ({ source: 'job', permissions: [p], scope: 'all' })), actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body, claims: { email: uid + '@x.test' } });
const call = (path, uid, body) => routes['POST /api/org/' + path][0](ctx(uid, body)), req = (path, uid, body) => call('procurement/req/' + path, uid, body);
const get = (p) => snapshot(`${r}/${p}`)?.data, R = (id) => get('procurement_requirements/' + id);

// ----- Agreement of two specifications -----
assert.equal(agreement({ a: 30, b: ['y', 'x'], c: '' }, { a: '30.0', b: 'x,y' }).score, 100);
assert.equal(agreement({ a: 1, b: 2, c: 3 }, { a: 1, b: 2 }).score, 66.6, 'an attribute only one side fills in counts');

// ----- Nothing starts directly in Procurement unless the setup allows it -----
const starts = (rules, uid = 'SETUP', more = {}) => routes['POST /api/org/procurement/starts/save'][0]({ ...ctx(uid, { version: get('procurement_setup/starts')?.version ?? 0, reason: 'Checked with the departments', confirm: true, rules, ...more }) });
assert.deepEqual(startOf({}, 'material', 'FAST'), { direct: false, modules: ['MNT', 'INV', 'PLN', 'PRJ'] }); assert.deepEqual(startOf({}, 'service', 'CLN').modules, ['MNT', 'PRJ']);
seed(r + '/procurement_setup/starts', { version: 1, rules: {} });
await assert.rejects(() => req('draft', 'CLERK', { title: 'Lock nuts', kind: 'material', categoryCode: 'FAST' }), /not bought directly from Procurement\. Start in .*Projects/);
await assert.rejects(() => starts({ 'material|FAST': { direct: false, modules: [], subs: {} } }), /tick where/); await assert.rejects(() => starts({ 'service|CLN': { direct: false, modules: ['PLN'], subs: {} } }), /tick where/); await assert.rejects(() => starts({ 'material|NONE': { direct: true, modules: [] } }), /adopted/);
await starts({ 'material|FAST': { direct: false, modules: ['MNT'], subs: { NUT: true } } }); assert.deepEqual(get('procurement_setup/starts').rules['material|FAST'].subs, { NUT: true }, 'a subcategory may differ');
const trial = (await req('draft', 'CLERK', { title: 'Lock nuts first', kind: 'material', categoryCode: 'FAST' })).id; await starts({ 'material|FAST': { direct: false, modules: ['MNT'], subs: {} } });
await assert.rejects(() => req('item/save', 'CLERK', { id: trial, type: 'material', categoryCode: 'FAST', subcategoryCode: 'NUT', source: 'catalogue', itemCode: 'NUT-LOCK', requirement: 'Lock nut for the filler', technical: 'Stainless lock nut for the filler', attributes: { SIZE: 8, GRADE: 'A2' }, quantity: 1, uomCode: unit.code, dateRequired: new Date(Date.now() + 9e8).toISOString().slice(0, 10), urgency: 'medium', costCenterId: 'WH01' }), /not bought directly/);
seed(r + '/procurement_setup/starts', { version: 9, rules: direct });
seed(r + '/procurement_requirements/' + trial, { ...get('procurement_requirements/' + trial), requesterUid: 'SETUP' });

// ----- One category on the requirement -----
await assert.rejects(() => req('draft', 'CLERK', { title: 'Pumps', kind: 'asset', categoryCode: 'PLT' }), /Material, Service or Project/);
await assert.rejects(() => req('draft', 'CLERK', { title: 'Pumps', kind: 'project', type: 'asset', categoryCode: 'PLT' }), /approved project/);
const { id } = await req('draft', 'CLERK', { title: 'Lock nuts', kind: 'material', categoryCode: 'FAST' });
const item = (more = {}) => ({ id, type: 'material', categoryCode: 'FAST', subcategoryCode: 'NUT', source: 'catalogue', itemCode: 'NUT-LOCK', requirement: 'Lock nut for the filler', technical: 'Stainless lock nut for the filler', attributes: { SIZE: 8, GRADE: 'a2' }, quantity: 50, uomCode: unit.code, dateRequired: d(20), urgency: 'low', costCenterId: 'WH01', budget: 500, ...more });
await assert.rejects(() => req('item/save', 'CLERK', item({ type: 'service', categoryCode: 'CLN', subcategoryCode: 'C1', source: 'description', itemCode: '' })), /one category/);
await assert.rejects(() => req('item/save', 'CLERK', item({ categoryCode: 'SEAL', subcategoryCode: 'RING' })), /one category/);

// ----- 99% the same: that material is used, there is no choice -----
let seen = await req('materials/match', 'CLERK', { itemCode: 'NUT-LOCK', attributes: { SIZE: '8.0', GRADE: 'A2' }, costCenterId: 'WH01' });
assert.deepEqual([seen.hits[0].number, seen.hits[0].score, seen.hits[1].score, seen.hits[1].differ[0].theirs], ['FAST000008', 100, 50, '9']);
assert.equal((await req('materials/match', 'CLERK', { itemCode: 'NUT-LOCK', attributes: { SIZE: 8 }, costCenterId: 'WH01' })).ready, false, 'nothing is compared before the mandatory attributes are filled in');
let saved = await req('item/save', 'CLERK', item());
assert.deepEqual([saved.missing, R(id).lines[0].materialNumber, R(id).lines[0].warehouseId, R(id).lines[0].master.code], [[], 'FAST000008', 'WH01', 'FAST000008']);
saved = await req('item/save', 'CLERK', item({ no: 10, source: 'description', itemCode: '', attributes: {} }));
assert.deepEqual(saved.missing, ['Material from the master data'], 'a described material is never bought');

// ----- A new material goes through its own approval, and the purchase waits for it -----
saved = await req('item/save', 'CLERK', item({ no: 10, attributes: { SIZE: 12, GRADE: 'A4' } }));
assert.deepEqual(saved.missing, ['Material from the master data']);
const choices = (await req('materials/match', 'CLERK', { itemCode: 'NUT-LOCK', attributes: { SIZE: 12, GRADE: 'A4' }, costCenterId: 'WH01' })).choices;
assert.deepEqual(choices.warehouses.map((w) => w.id), ['WH01']); const condition = choices.conditions[0].code;
const create = (more = {}) => req('item/material', 'CLERK', { id, no: 10, action: 'create', condition, confirm: true, ...more });
await assert.rejects(() => create({ condition: '' }), /storage condition/); await assert.rejects(() => create({ confirm: false }), /Confirm/);
await assert.rejects(() => req('item/material', 'BUYER', { id, no: 10, action: 'create', condition, confirm: true }), /not found/, 'a draft belongs to its requester');
let made = await create(); const mid = made.masterWait.id;
assert.match(mid, /^NWREQ/); assert.equal(get('materials/' + mid).status, 'pending_approval'); assert.deepEqual(made.missing, [`Approval of the new material ${mid}`]);
await create(); assert.equal((await listDocs(r + '/materials')).length, 3, 'asking twice makes one request');
const submit = async (x = id) => { const v = await req('get', 'CLERK', { id: x }); return req('submit', 'CLERK', { id: x, acknowledgeNoQuotes: true, postingVerified: true, posting: v.lines.map((l) => ({ key: String(l.no), costCenterId: l.costCenterId, glCode: l.glCode })) }); };
await assert.rejects(() => submit(), /Approval of the new material/);
const waits = ADAPTERS.find((a) => a.key === 'prc.requirement_material'), env = () => ({ orgId: org, memo: new Map(), uids: (u) => [{ uid: u }], byUid: new Map([['CLERK', { uid: 'CLERK' }]]), people: [] });
assert.equal(await waits.stage(env(), id, R(id)), null, 'nothing to do while the approvers decide');
await assert.rejects(() => call('procurement/materials/approve', 'CLERK', { id: mid, decision: 'approve' }), /./, 'the requester never approves it');
// Returned once: the same request is corrected and sent again.
await call('procurement/materials/approve', 'STEWARD', { id: mid, decision: 'return', comment: 'Give the finish of the nut as well' });
assert.match((await waits.stage(env(), id, R(id))).key, /^refused/);
await req('item/save', 'CLERK', item({ no: 10, attributes: { SIZE: 12, GRADE: 'A4', FINISH: 'Plain' } }));
assert.equal((await create()).masterWait.id, mid);
await call('procurement/materials/approve', 'STEWARD', { id: mid, decision: 'approve' });
assert.match((await waits.stage(env(), id, R(id))).key, /^ready/);
seen = await req('get', 'CLERK', { id });
const number = seen.lines[0].materialNumber; assert.ok(number && seen.lines[0].complete, JSON.stringify(seen.lines[0].missing));

// ----- Another warehouse asks for an extension first -----
await req('item/save', 'CLERK', item({ no: 10, costCenterId: 'WH02' }));
assert.deepEqual(R(id).lines[0].masterWait, { kind: 'extension', id: '', number: 'FAST000008' });
made = await req('item/material', 'CLERK', { id, no: 10, action: 'extend' }); const ext = made.masterWait.id; assert.match(ext, /^EXREQ/);
await assert.rejects(() => submit(), /for this warehouse/);
await call('procurement/materials/extension/approve', 'STEWARD', { id: ext, decision: 'approve' });

// ----- Submitted, approved, acknowledged, quoted: it can go back only until the quotation starts -----
await submit(); assert.equal((await req('get', 'CLERK', { id })).statusLabel, 'Submitted');
await req('approve', 'BOSS', { id }); assert.equal((await req('get', 'CLERK', { id })).statusLabel, 'Approved');
seed(`${r}/procurement_requirements/${id}`, { ...R(id), storesRelease: { status: 'released', hash: `10:M8@WH02=50` } });
await req('acknowledge', 'BUYER', { id });
let view = await req('get', 'BUYER', { id }); assert.deepEqual([view.statusLabel, view.can.returnDesk], ['Acknowledged', true]);
const { id: qtn } = await call('procurement/quotes/create', 'BUYER', { requirementId: id, lineNos: [10] });
assert.deepEqual([get('procurement_quotations/' + qtn).lines[0].materialId, get('procurement_quotations/' + qtn).lines[0].materialNumber], ['M8', 'FAST000008']);
view = await req('get', 'BUYER', { id }); assert.deepEqual([view.status, view.can.returnDesk, view.can.returnManager, view.progress], ['acknowledged', false, false, 'Quotation being prepared']);
for (const to of ['user', 'manager']) await assert.rejects(() => req('return', 'BUYER', { id, to, reason: 'The quantity looks wrong here' }), new RegExp(`already in ${qtn}`));
assert.equal(R(id).status, 'acknowledged');

// ----- Converted with the order, then the order speaks -----
const po = (more = {}) => ({ number: 'PO00000001-V1', baseNumber: 'PO00000001', status: 'draft', poType: 'material', ownerUid: 'BUYER', createdBy: 'BUYER', createdByName: 'BUYER', createdAt: day(0), vendorId: 'V1', vendorName: 'Fixings Ltd', currency: 'KES', total: 500, lines: [{ no: 10, type: 'material', itemCode: 'FAST000008', materialId: 'M8', itemName: 'Lock Nut M8', categoryCode: 'FAST', subcategoryCode: 'NUT', quantity: 50, unit: 'EA', netUnitPrice: 10, total: 500, costCenterId: 'WH02', glCode: '1500', requirementId: id, requirementLineNo: 10 }], deliveries: [], history: [], version: 1, rev: 1, ...more });
const PO = `${r}/procurement_orders/PO00000001-V1`, state = async () => { const v = await req('get', 'CLERK', { id }); return [v.statusLabel, v.progress, v.orders.map((x) => x.id).join()]; };
seed(PO, po()); assert.deepEqual(await state(), ['Converted', 'Order being prepared', 'PO00000001-V1']);
view = await req('get', 'CLERK', { id }); assert.equal(view.history.at(-1).action, 'converted to order PO00000001-V1');
assert.equal((await req('list', 'BUYER', { view: 'desk' })).rows.length, 0, 'the desk is done with it');
seed(PO, po({ status: 'sent', sentAt: day(0), approvedAt: day(-1) })); assert.equal((await state())[1], 'Waiting for delivery');
assert.deepEqual((await req('list', 'CLERK', { view: 'mine' })).rows.map((x) => [x.statusLabel, x.progress]), [['Converted', 'Waiting for delivery']]);
seed(PO, po({ status: 'cancelled' })); assert.deepEqual((await state())[0], 'Acknowledged', 'a cancelled order gives the requirement back');
seed(PO, po({ status: 'sent', sentAt: day(0), approvedAt: day(-1) }));

// ----- Received only as the material that was ordered -----
seed(r + '/vendors/V1', { legalName: 'Fixings Ltd', status: 'approved' });
const pdf = { kind: 'delivery_note', name: 'dn.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' };
const receive = (more = {}, line = {}) => call('procurement/orders/receive', 'STORE', { id: 'PO00000001-V1', ref: 'DN-1', date: d(0), deliveryNote: pdf, lines: [{ no: 10, qty: 14, ...line }], postingVerified: true, posting: [{ key: '10', costCenterId: 'WH02', glCode: '' }], ...more });
const plan = async () => (await call('procurement/orders/receive/prepare', 'STORE', { id: 'PO00000001-V1' })).lines[0];
assert.equal((await plan()).materialNumber, 'FAST000008');
const posting = async () => [{ key: '10', costCenterId: 'WH02', glCode: (await plan()).debitGlCode }];
await assert.rejects(async () => receive({ posting: await posting() }, { materialId: 'M9' }), /ordered as FAST000008/);
// An order without a number finds its material by the specification that was requested, never by choice.
const line = po().lines[0], loose = (more) => seed(PO, po({ status: 'sent', sentAt: day(0), approvedAt: day(-1), lines: [{ ...line, materialId: '', itemCode: 'NUT-LOCK', ...more }] }));
const asked = R(id); loose(); assert.equal((await plan()).materialNumber, 'FAST000008');
const spec = (attributes) => seed(`${r}/procurement_requirements/${id}`, { ...asked, lines: [{ ...asked.lines[0], materialId: '', attributes }] });
spec({ SIZE: 9, GRADE: 'A2' }); let p = await plan(); assert.deepEqual([p.materialId, p.materialFix, p.candidate.number], ['', 'extend', 'FAST000009']);
spec({ SIZE: 77, GRADE: 'A2' }); p = await plan(); assert.deepEqual([p.materialId, p.materialFix], ['', 'create']);
await assert.rejects(async () => receive({ posting: await posting() }, { materialId: 'M8' }), /No registered material has this specification/);
const fix = (uid, body) => call('procurement/orders/line/material', uid, { id: 'PO00000001-V1', no: 10, confirm: true, ...body });
const asks = await fix('STORE', { action: '' }); assert.equal(asks.choices.warehouses[0].id, 'WH02');
await fix('STORE', { action: 'create', condition }); assert.match((await plan()).materialWhy, /NWREQ.*waits for approval/);
// Bought without a requirement line: the buyer names it with a reason, and somebody else receives it.
loose({ requirementId: '', itemCode: '' }); assert.equal((await plan()).materialFix, 'identify');
await assert.rejects(() => fix('STORE', { action: 'identify', materialId: 'M8', reason: 'Same as the drawing' }), /buyer names/);
await fix('BUYER', { action: 'identify', materialId: 'M8', reason: 'Matches drawing 14 and the packing list' });
assert.equal(get('procurement_orders/PO00000001-V1').lines[0].materialNumber, 'FAST000008');
seed(PO, po({ status: 'sent', sentAt: day(0), approvedAt: day(-1) })); seed(`${r}/procurement_requirements/${id}`, asked);
const got = await receive({ posting: await posting() }); assert.ok(got.recNo);
assert.deepEqual(await state(), ['Converted', 'Partly delivered', 'PO00000001-V1']);

// ----- Equipment is bought for an approved project, within its budget -----
const prj = { name: 'New filling hall', status: 'active', phase: 'execution', nodeId: 'CC01', nodeCode: 'CC01', nodeName: 'Packing', currency: 'KES', manager: { uid: 'CLERK', name: 'CLERK' }, sponsor: { uid: 'BOSS', name: 'BOSS' }, team: [], wbs: [{ code: '1', name: 'Pumps', budget: 1000 }], charter: { start: d(-9), finish: d(90) }, budget: { base: 1000, contingency: 100 }, source: { kind: 'ast', id: 'IDEA_2026_000004' }, version: 1 };
const fy0 = new Date().getUTCFullYear(); seed(`${r}/prj_budgets/FY${fy0}`, { fy: fy0, currency: 'KES', startMonth: 1, rates: {}, nodes: { org: { amount: 5000, reserve: 0 } }, allocs: { PRJ_2026_000001: { nodeId: 'org', ideaId: '', projectId: 'PRJ_2026_000001', name: 'P', currency: 'KES', quarters: [2000, 0, 0, 0], ahead: 0, carriedIn: 0, carriedOut: 0, returned: 0, refs: [] } }, holds: {} });
seed(r + '/prj_projects/PRJ_2026_000001', prj); seed(r + '/prj_projects/PRJ_2026_000002', { ...prj, status: 'charter_approval' });
assert.deepEqual((await req('projects', 'CLERK', {})).projects.map((x) => x.id), ['PRJ_2026_000001'], 'only approved projects');
assert.deepEqual((await req('projects', 'STORE', {})).projects, [], 'and only for the people of the project');
await assert.rejects(() => req('projects', 'STORE', { projectId: 'PRJ_2026_000001' }), /project team/);
const project = (await req('projects', 'CLERK', { projectId: 'PRJ_2026_000001' })).project; assert.deepEqual([project.available, project.manager, project.source, project.wbs[0].code], [900, 'CLERK', 'IDEA_2026_000004', '1']);
const head = { title: 'Transfer pumps', kind: 'project', type: 'asset', categoryCode: 'PLT', projectId: 'PRJ_2026_000001', wbs: '1' };
await assert.rejects(() => req('draft', 'CLERK', { ...head, wbs: '' }), /cost milestone/); await assert.rejects(() => req('draft', 'CLERK', { ...head, projectId: 'PRJ_2026_000002' }), /not approved/);
const { id: pr } = await req('draft', 'CLERK', head);
const pump = (more = {}) => req('item/save', 'CLERK', { ...item(), id: pr, type: 'asset', categoryCode: 'PLT', subcategoryCode: 'PUMP', source: 'description', itemCode: '', attributes: {}, requirement: 'Transfer pump', quantity: 1, costCenterId: 'CC01', budget: 950, ...more });
await pump(); assert.deepEqual([R(pr).investment.id, R(pr).lines[0].investment.wbs, R(pr).scope.project.manager], ['PRJ_2026_000001', '1', 'CLERK']);
await assert.rejects(() => submit(pr), /has 900 left/);
await pump({ no: 10, budget: '' }); await assert.rejects(() => submit(pr), /Enter the budget of item 10/);
await pump({ no: 10, budget: 800 }); await submit(pr);
seed(r + '/prj_projects/PRJ_2026_000001', { ...prj, status: 'on_hold' }); await assert.rejects(() => req('approve', 'BOSS', { id: pr }), /not active/);
seed(r + '/prj_projects/PRJ_2026_000001', prj); await req('approve', 'BOSS', { id: pr });
assert.equal((await req('get', 'CLERK', { id: pr })).project, 'PRJ_2026_000001');
await assert.rejects(() => req('scope/save', 'CLERK', { id: pr, kind: 'material', categoryCode: 'FAST' }), /can no longer be changed/);
const { id: bare } = await req('draft', 'CLERK', { title: 'Loose pump' }); await assert.rejects(() => pump({ id: bare }), /approved project/);
console.log('requirement status, master data and project scenario passed');
