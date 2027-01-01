import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { apRoutes } from '../../backend/accountsPayable.ts';
import { goodsControlRoutes } from '../../backend/goodsControl.ts';
import { supplierBalanceRoutes } from '../../backend/supplierBalances.ts';
import { purchaseExceptionRoutes } from '../../backend/purchaseExceptions.ts';
import { purchaseDocRoutes } from '../../backend/purchaseDocs.ts';
import { purchaseHubRoutes } from '../../backend/purchaseHub.ts';
import { physicalOf } from '../../backend/finCore.ts';
import { bankKey } from '../../backend/vendors.ts';

// Everything around a purchase, with finance live and real chart-of-authority steps (no test mode).
const org = 'ctl', r = 'organizations/' + org, now = new Date().toISOString().slice(0, 10), fy = Number(now.slice(0, 4));
seed(r, { status: 'active', name: 'Test company', orderSeq: 5, currencyCode: 'KES', modules: { PRC: true, INV: true, FIN: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/WH01', { level: 'cost_center', code: 'WH01', name: 'Main stores', parentId: 'LE01', attributes: { costType: 'INV' } });
seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', attributes: {} });
seed(r + '/warehouses/WH01', { name: 'Main stores', materialCategoryCodes: ['MEC'] });
seed(r + '/materials/MAT1', { materialNumber: 'M0001', name: 'Bearing', status: 'approved', warehouseIds: ['WH01'], categoryCode: 'MEC' });
const bank = { bankName: 'Test Bank', branch: 'Main', accountName: 'Supplier', accountNumber: '000111222', swift: '' };
const vendor = (extra) => ({ legalName: 'Supplier One', status: 'approved', currencyCode: 'USD', contact: { email: 'sales@supplier.test' }, bank, bankVerification: { key: bankKey(bank) }, ...extra });
seed(r + '/vendors/V1', vendor({ riskCode: 'HIGH', riskLabel: 'High risk' }));
seed(r + '/vendors/V2', vendor({ legalName: 'Supplier Two', currencyCode: 'KES' }));
seed('reference/currencies', { items: [{ code: 'USD', name: 'US dollar', unitsPerUsd: 1 }, { code: 'KES', name: 'Shilling', unitsPerUsd: 100 }] });
seed(r + '/fin_entities/LE01', { status: 'active', functionalCurrency: 'KES' });
seed(r + '/fin_years/LE01_' + fy, { leId: 'LE01', fy, label: 'FY' + fy, start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'active', periods: [{ no: 1, name: 'Year', start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'open' }] });
const chart = { 1100: ['Inventory', 'BS'], 2150: ['GR/IR', 'BS'], 1410: ['Input VAT', 'BS'], 2100: ['Trade payables', 'BS'], 5190: ['Purchase variance', 'PL'], 1010: ['Bank', 'BS'], 2210: ['WHT payable', 'BS'], 6100: ['Repairs', 'PL'], 1450: ['Supplier advances', 'BS'], 7100: ['Exchange difference', 'PL'], 1020: ['Petty cash', 'BS'] };
for (const [code, [name, statement]] of Object.entries(chart)) seed(r + '/fin_accounts/LE01__' + code, { leId: 'LE01', code, name, statement, status: 'active', postable: true });
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', version: 'f1', loadedAt: 'f', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(Object.keys(chart).map((code) => ({ code, name: chart[code][0], postingMode: 'posting', normalBalance: 'debit' }))) });
for (const cc of ['WH01', 'CC01']) seed(r + '/fin_cc/' + cc, { leId: 'LE01', status: 'open', glConfigured: true, allowedGl: Object.keys(chart), budgetGl: [], version: 1 });
seed(r + '/fin_mapping/LE01', { roles: { INVENTORY: '1100', GRIR: '2150', VAT_INPUT: '1410', SUPPLIER_PAYABLE: '2100', PRICE_VARIANCE: '5190', BANK: '1010', WHT_PAYABLE: '2210', SUPPLIER_ADVANCE: '1450', FX_GAIN_LOSS: '7100', PETTY_CASH: '1020' }, version: 1 });
seed('module_workspaces/PRC/catalogs/materials', { status: 'active' });
// Chart of authority: one manager decides everything in this company.
for (const [id, title] of [['ROL_MGR', 'Manager'], ['ROL_DIR', 'Director']]) seed(r + '/positions/' + id, { code: id, title, status: 'active' });
const { getAuthority } = await import('../../backend/procurementPolicy.ts');
const base = await getAuthority(org);
const levels = base.levels.map((l, i) => ({ ...l, positionCode: i % 2 ? 'ROL_DIR' : 'ROL_MGR' }));
seed(r + '/procurement_setup/authority', { ...base, levels, approval: base.approval.map((b) => ({ ...b, approvers: 1, levels: [levels[0].code] })), version: 1 });
const people = { STORE: [], INSPECTOR: [], BUYER: [], MGR: [{ positionCode: 'ROL_MGR' }], DIR: [{ positionCode: 'ROL_DIR' }], CLERK: [], PAY: [], ASKER: [], CASH: [], CHECK: [], ADMIN: [] };
for (const [uid, assignments] of Object.entries(people)) seed('users/' + uid, { orgId: org, firstName: uid, email: uid + '@x.test', status: 'active', role: 'staff', assignments });
const PERMS = {
    STORE: ['PRC.po.receive', 'INV.receive', 'PRC.case.view'], INSPECTOR: ['PRC.inspect', 'PRC.case.view'], BUYER: ['PRC.po.manage', 'PRC.po.view', 'PRC.return.request', 'PRC.advance.request', 'PRC.case.view'],
    MGR: ['PRC.return.approve', 'FIN.ap.approve', 'FIN.ap.payapprove', 'FIN.advance.approve', 'PRC.emergency.ratify', 'PRC.petty.approve', 'FIN.ap.view', 'PRC.case.view'], DIR: ['PRC.unit.approve', 'PRC.case.view'],
    CLERK: ['FIN.ap.view', 'FIN.ap.capture', 'PRC.case.view'], PAY: ['FIN.ap.view', 'FIN.ap.pay', 'PRC.case.view'], ASKER: ['PRC.petty.request', 'PRC.emergency.declare', 'PRC.case.view'], CASH: ['PRC.petty.custody', 'PRC.case.view'], CHECK: ['PRC.petty.check', 'PRC.case.view'], ADMIN: ['PRC.petty.setup', 'PRC.setup.manage', 'PRC.setup.view', 'PRC.case.view'],
};
for (const [uid, p] of Object.entries(PERMS)) { seed(r + '/roles/r_' + uid.toLowerCase(), { name: uid, permissions: p }); const u = snapshot('users/' + uid).data; seed('users/' + uid, { ...u, role: 'r_' + uid.toLowerCase() }); }
const routes = { ...apRoutes, ...goodsControlRoutes, ...supplierBalanceRoutes, ...purchaseExceptionRoutes, ...purchaseDocRoutes, ...purchaseHubRoutes };
const siteWide = (p) => [{ source: 'job', positionCode: 'P', nodeId: 'LE01', roleId: 'r', roleName: 'r', permissions: p }];
const ctx = (uid, body) => ({ uid, orgId: org, role: 'r_' + uid.toLowerCase(), testMode: false, org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: siteWide(PERMS[uid]), actor: { uid, email: uid + '@x.test', role: 'staff', orgId: org }, meta: { ip: 't', userAgent: 't' }, body });
const call = (path, uid, body) => { const h = routes['POST /api/org/' + path]; assert.ok(h, path); return h[0](ctx(uid, body)); };
const doc = (p) => snapshot(r + '/' + p).data;
const journals = async (type) => (await listDocs(r + '/fin_journal')).map((d) => d.data).filter((j) => j.type === type);
const sides = (j) => j.lines.map((l) => `${l.side}${l.glCode}:${l.amount}`).sort().join(' ');
const pdf = { name: 'x.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' };
const verified = (a) => ({ postingVerified: true, posting: a.map((x) => ({ key: x.key, costCenterId: x.costCenterId, glCode: x.glCode })) });

// ----- An order in dollars with freight and duty, from a high-risk supplier -----
seed(r + '/procurement_requirements/REQ1', { status: 'converted', title: 'Bearings', requesterUid: 'ASKER', requesterName: 'ASKER', lines: [{ no: 1, itemName: 'Bearing', quantity: 10, unit: 'EA' }], history: [{ at: fy + '-01-01T00:00:00Z', byName: 'ASKER', action: 'created' }] });
seed(r + '/procurement_requisitions/PRQ1', { status: 'converted', requirementId: 'REQ1' });
seed(r + '/procurement_orders/PO00000001-V1', {
    number: 'PO00000001-V1', baseNumber: 'PO00000001', status: 'sent', sentAt: (Number(fy) - 1) + '-12-01T00:00:00Z', approvedAt: (Number(fy) - 1) + '-12-01T00:00:00Z', vendorId: 'V1', vendorName: 'Supplier One', currency: 'USD', total: 1000, grandTotal: 1310, poType: 'material', ownerUid: 'BUYER', createdBy: 'BUYER',
    lines: [{ no: 10, type: 'material', costCenterId: 'WH01', itemCode: 'MAT1', itemName: 'Bearing', quantity: 10, netUnitPrice: 100, total: 1000, unit: 'EA', categoryCode: 'MEC', requisitionId: 'PRQ1', requirementId: 'REQ1' }],
    charges: [{ code: 'FREIGHT', amount: 100, requisitionId: 'PRQ1' }, { code: 'IMPORT_DUTY', amount: 50, requisitionId: 'PRQ1' }, { code: 'VAT', amount: 160, requisitionId: 'PRQ1' }], deliveries: [], history: [],
});

// Advance: at most 20%, fully secured, asked, approved and paid by three people.
const adv = { poId: 'PO00000001-V1', amount: 262, reason: 'Supplier needs material cover', securityKind: 'bank_guarantee', securityRef: 'BG-1', securityIssuer: 'Test Bank', securityExpiry: fy + 1 + '-12-31', securityAmount: 262, file: pdf };
await assert.rejects(() => call('fin/ap/advances/request', 'BUYER', { ...adv, amount: 263, securityAmount: 263 }), /within 20%/);
await assert.rejects(() => call('fin/ap/advances/request', 'BUYER', { ...adv, securityAmount: 100 }), /cover the whole advance/);
const a1 = await call('fin/ap/advances/request', 'BUYER', adv);
await assert.rejects(() => call('fin/ap/advances/pay', 'PAY', { id: a1.id, method: 'bank_transfer', reference: 'EFT-A' }), /approved advance/);
await call('fin/ap/advances/decide', 'MGR', { id: a1.id, action: 'approve' });
const advAcc = (await call('fin/ap/balances/accounts', 'PAY', { kind: 'advance', id: a1.id })).accounts;
await call('fin/ap/advances/pay', 'PAY', { id: a1.id, method: 'bank_transfer', reference: 'EFT-A', ...verified(advAcc) });
assert.equal(sides((await journals('SADV_PAY'))[0]), 'C1010:26200 D1450:26200');

// Receipt: boxes instead of pieces. No conversion is known, so a second person approves one first.
const receive = (extra) => call('inventory/receipts/receive', 'STORE', { poId: 'PO00000001-V1', ref: 'DN1', date: now, deliveryNote: { kind: 'delivery_note', ...pdf }, postingVerified: true, posting: [{ key: '10', costCenterId: 'WH01', glCode: '1100' }], ...extra });
await assert.rejects(() => receive({ lines: [{ no: 10, materialId: 'MAT1', deliveredUnit: 'BOX', deliveredQty: 2 }] }), /no approved conversion from BOX to EA/);
const u1 = await call('procurement/units/request', 'STORE', { poId: 'PO00000001-V1', no: 10, fromUnit: 'BOX', factor: 5, reason: 'Pack label says five pieces' });
await call('procurement/units/decide', 'DIR', { id: u1.id, action: 'approve' });
await assert.rejects(() => receive({ lines: [{ no: 10, materialId: 'MAT1', deliveredUnit: 'BOX', deliveredQty: 3 }] }), /only 10 EA is still to be delivered/);
const rec = await receive({ lines: [{ no: 10, materialId: 'MAT1', deliveredUnit: 'BOX', deliveredQty: 2 }] });
assert.match(rec.inspectionId, /^QIN_\d{8}$/, 'a high-risk supplier is inspected');
assert.equal(sides((await journals('GR_STOCK'))[0]), 'C2150:115000 D1100:115000', 'freight and duty are in the stock value, VAT is not');
assert.deepEqual(await physicalOf(org, 'WH01', 'MAT1'), { physical: 10, available: 0 }, 'quarantined goods cannot be issued');
let po = doc('procurement_orders/PO00000001-V1');
assert.deepEqual([po.lines[0].receivedQty, po.deliveries[0].lines[0].uom.factor, po.total], [10, 5, 1000], 'the order value did not change');

// Nothing is invoiced before the inspection; the receiver cannot inspect.
const prep = await call('fin/ap/invoices/prepare', 'CLERK', { poId: 'PO00000001-V1', scope: 'order' });
assert.ok(prep.blocking.some((c) => c.code === 'match.inspection'));
await assert.rejects(() => call('procurement/inspections/decide', 'INSPECTOR', { id: rec.inspectionId, confirm: true, lines: [{ no: 10, accepted: 8, rejected: 1 }] }), /must add up to 10/);
await assert.rejects(() => call('procurement/inspections/decide', 'INSPECTOR', { id: rec.inspectionId, confirm: true, lines: [{ no: 10, accepted: 8, rejected: 2, note: 'Two bearings are cracked' }] }), /photo or report/);
await call('procurement/inspections/decide', 'INSPECTOR', { id: rec.inspectionId, confirm: true, files: [pdf], lines: [{ no: 10, accepted: 8, rejected: 2, note: 'Two bearings are cracked' }] });
assert.deepEqual(await physicalOf(org, 'WH01', 'MAT1'), { physical: 10, available: 8 });
assert.ok((await call('fin/ap/invoices/prepare', 'CLERK', { poId: 'PO00000001-V1', scope: 'order' })).blocking.some((c) => /not returned/.test(c.detail)), 'refused goods must go back first');

// Return of the refused goods, before any invoice.
const back = { poId: 'PO00000001-V1', deliveryId: po.deliveries[0].id, reason: 'Two bearings arrived cracked and unusable' };
const rt = await call('procurement/returns/request', 'BUYER', { ...back, lines: [{ no: 10, qty: 2 }] });
await assert.rejects(() => call('procurement/returns/decide', 'BUYER', { id: rt.id, action: 'approve' }), /./);
await call('procurement/returns/decide', 'MGR', { id: rt.id, action: 'approve' });
assert.equal(sides((await journals('RTV'))[0]), 'C1100:23000 D2150:23000');
assert.deepEqual(await physicalOf(org, 'WH01', 'MAT1'), { physical: 8, available: 8 });
po = doc('procurement_orders/PO00000001-V1');
assert.deepEqual([po.status, po.lines[0].receivedQty], ['partial', 8], 'the supplier can replace them');

// Invoice for what stayed: 8 of 10 with its share of freight, duty and VAT. The advance is set against it at once.
const p2 = await call('fin/ap/invoices/prepare', 'CLERK', { poId: 'PO00000001-V1', scope: 'receipt', deliveryId: po.deliveries[0].id });
assert.equal(p2.blocking.length, 0, JSON.stringify(p2.blocking)); assert.equal(p2.expected.total, 1048); assert.equal(p2.expected.tax, 128);
const invoice = { poId: 'PO00000001-V1', scope: 'receipt', deliveryId: po.deliveries[0].id, number: 'S-1', date: now, amount: 1048, taxAmount: 128, file: pdf, ...verified(p2.postingAccounts) };
const over = await call('fin/ap/invoices/create', 'CLERK', { ...invoice, number: 'S-0', amount: 1120, varianceReason: 'Agreed by phone with the buyer today' });
assert.equal(over.status, 'on_hold', 'more than 5% never passes'); await call('fin/ap/invoices/withdraw', 'CLERK', { id: over.id, reason: 'Supplier corrects it' });
const inv = await call('fin/ap/invoices/create', 'CLERK', invoice);
assert.equal(inv.status, 'pending_approval', JSON.stringify(inv.checks.filter((c) => c.result === 'fail')));
await call('fin/ap/invoices/decide', 'MGR', { id: inv.id, action: 'approve', ...verified(p2.postingAccounts) });
assert.equal(sides((await journals('AP_INVOICE'))[0]), 'C2100:104800 D1410:12800 D2150:92000', 'GR/IR clears exactly, no variance');
let i = doc('ap_invoices/' + inv.id);
assert.deepEqual([i.status, i.credited, i.outstanding], ['posted', 262, 786]);
assert.equal(sides((await journals('SADV_CLEAR'))[0]), 'C1450:26200 D2100:26200');
assert.equal(doc('supplier_advances/' + a1.id).balance, 0);

// One more goes back after invoicing: a credit note is needed and reduces the invoice.
const rt2 = await call('procurement/returns/request', 'BUYER', { ...back, reason: 'One more bearing failed on the first run', lines: [{ no: 10, qty: 1 }] });
await call('procurement/returns/decide', 'MGR', { id: rt2.id, action: 'approve' });
const credAcc = await call('fin/ap/balances/accounts', 'CLERK', { kind: 'credit', id: rt2.id });
assert.deepEqual([credAcc.expected.total, credAcc.expected.tax], [131, 16]);
await assert.rejects(() => call('fin/ap/credits/create', 'CLERK', { returnId: rt2.id, number: 'CN-1', date: now, amount: 100, taxAmount: 16, file: pdf, ...verified(credAcc.accounts) }), /corrected credit note/);
const cn = await call('fin/ap/credits/create', 'CLERK', { returnId: rt2.id, number: 'CN-1', date: now, amount: 131, taxAmount: 16, file: pdf, ...verified(credAcc.accounts) });
await call('fin/ap/credits/decide', 'MGR', { id: cn.id, action: 'approve', ...verified(credAcc.accounts) });
assert.equal(sides((await journals('AP_CREDIT'))[0]), 'C1410:1600 C2150:11500 D2100:13100');
i = doc('ap_invoices/' + inv.id);
assert.deepEqual([i.credited, i.outstanding], [393, 655]);

// Payment at another rate: the payable clears at the booked rate, the bank pays today's, the rest is an exchange loss.
const payAcc = (await call('fin/ap/payments/accounts', 'PAY', { legalEntityId: 'LE01' })).accounts;
const payBody = { invoices: [{ id: inv.id, amount: 655 }], date: now, method: 'bank_transfer', reference: 'EFT-1', ...verified(payAcc) };
seed(r + '/vendors/V1', { ...doc('vendors/V1'), bank: { ...bank, accountNumber: '999' } });
await assert.rejects(() => call('fin/ap/payments/create', 'PAY', payBody), /bank details verified/, 'changed bank details stop the payment');
seed(r + '/vendors/V1', { ...doc('vendors/V1'), bank });
const pay = await call('fin/ap/payments/create', 'PAY', payBody);
seed('reference/currencies', { items: [{ code: 'USD', name: 'US dollar', unitsPerUsd: 1 }, { code: 'KES', name: 'Shilling', unitsPerUsd: 110 }] });
await call('fin/ap/payments/decide', 'MGR', { id: pay.id, action: 'approve', ...verified(payAcc) });
assert.equal(sides((await journals('AP_PAYMENT'))[0]), 'C1010:72050 D2100:65500 D7100:6550');
assert.equal(doc('ap_invoices/' + inv.id).status, 'paid');
// Supplier payables of this supplier end at exactly zero.
const all = (await listDocs(r + '/fin_journal')).flatMap((d) => d.data.lines);
const bal = (gl) => Math.round(all.filter((l) => l.glCode === gl).reduce((s, l) => s + (l.side === 'D' ? l.amount : -l.amount), 0) * 100) / 100;
assert.deepEqual(['2100', '2150', '1450'].map(bal), [0, 0, 0], 'payables, GR/IR and advances are clear');

// ----- Emergency -----
seed(r + '/procurement_setup/material', { categories: [{ code: 'MEC', name: 'Mechanical', subcategories: [] }], version: 1 });
const opts = await call('procurement/emergency/options', 'ASKER', {});
assert.ok(opts.vendors.length === 2 && opts.ceiling > 0);
const cat = opts.kinds[0].categories[0];
if (cat) {
    const em = { reason: 'The only packing line pump failed and production has stopped', danger: 'The whole batch spoils within a day', confirm: true, costCenterId: 'CC01', kind: 'material', categoryCode: cat.value, glCode: '6100', vendorId: 'V2', taxAmount: 160, lines: [{ name: 'Pump', quantity: 1, unit: 'EA', unitPrice: 1000 }] };
    await assert.rejects(() => call('procurement/emergency/declare', 'ASKER', { ...em, lines: [{ ...em.lines[0], unitPrice: 9_000_000 }] }), /capped/);
    const e1 = await call('procurement/emergency/declare', 'ASKER', em);
    assert.equal(doc('procurement_orders/' + e1.poId).status, 'open');
    await assert.rejects(() => call('procurement/emergency/declare', 'ASKER', em), /not ratified/);
    await call('inventory/receipts/receive', 'STORE', {}).catch(() => {});
    await assert.rejects(() => call('procurement/emergency/decide', 'ASKER', { id: e1.id, action: 'approve' }), /./);
    await call('procurement/emergency/decide', 'MGR', { id: e1.id, action: 'approve', reason: '' });
    assert.equal(doc('emergency_purchases/' + e1.id).status, 'ratified');
    await call('procurement/emergency/declare', 'ASKER', em);
}

// ----- Petty cash -----
await assert.rejects(() => call('procurement/petty/funds/save', 'ADMIN', { name: 'Office', float: 10000, legalEntityId: 'LE01', custodianUid: 'ASKER', reason: 'Small office spending' }), /custody right/);
const f = await call('procurement/petty/funds/save', 'ADMIN', { name: 'Office', float: 10000, legalEntityId: 'LE01', custodianUid: 'CASH', reason: 'Small office spending' });
const t1 = await call('procurement/petty/topups/request', 'CASH', { fundId: f.id, reason: 'First filling of the fund' });
await call('procurement/petty/topups/decide', 'MGR', { id: t1.id, action: 'approve' });
assert.equal(sides((await journals('PTC_TOPUP'))[0]), 'C1010:10000 D1020:10000');
const ask = { fundId: f.id, purpose: 'Taxi to the port office', payee: 'City Taxi', amount: 3000, costCenterId: 'CC01', glCode: '6100', nonStock: true };
await assert.rejects(() => call('procurement/petty/vouchers/request', 'ASKER', { ...ask, nonStock: false }), /never buys stock/);
await assert.rejects(() => call('procurement/petty/vouchers/request', 'ASKER', { ...ask, amount: 6000 }), /limited to/);
const v = await call('procurement/petty/vouchers/request', 'ASKER', ask);
await assert.rejects(() => call('procurement/petty/vouchers/request', 'ASKER', { ...ask, amount: 2500 }), /counting PCV_/, 'two requests cannot split one purchase');
await assert.rejects(() => call('procurement/petty/vouchers/pay', 'CASH', { id: v.id, confirm: true }), /approved request/, 'no cash before approval');
await call('procurement/petty/vouchers/decide', 'MGR', { id: v.id, action: 'approve' });
await call('procurement/petty/vouchers/pay', 'CASH', { id: v.id, confirm: true });
await call('procurement/petty/vouchers/settle', 'ASKER', { id: v.id, spent: 2800, files: [pdf] });
await call('procurement/petty/vouchers/check', 'CHECK', { id: v.id, action: 'approve', confirm: true });
assert.equal(sides((await journals('PTC_SPEND'))[0]), 'C1020:2800 D6100:2800');
assert.equal(doc('petty_cash_funds/' + f.id).balance, 7200);

// ----- Lists: people see what concerns them -----
const seen = await call('procurement/control/list', 'ASKER', { kinds: ['voucher', 'advance'] });
assert.deepEqual(seen.rows.map((x) => x.id), [v.id], 'a requester never sees supplier advances');
const hub = await call('procurement/purchases/list', 'ASKER', {});
assert.ok(hub.rows.find((x) => x.id === 'REQ1')); assert.equal((await call('procurement/purchases/list', 'CHECK', {})).rows.length, 0);
const one = await call('procurement/purchases/get', 'ASKER', { id: 'REQ1' });
assert.ok(one.timeline.length > 3 && one.records.some((x) => x.id === inv.id));
await assert.rejects(() => call('procurement/purchases/get', 'CHECK', { id: 'REQ1' }), /not found/);
console.log('purchase controls scenario passed', cat ? '(with emergency)' : '(emergency skipped: no category)');
