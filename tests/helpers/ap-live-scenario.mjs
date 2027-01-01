import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { apRoutes } from '../../backend/accountsPayable.ts';
import { bankKey } from '../../backend/vendors.ts';

// Finance live: a warehouse receipt posts GR/IR, the invoice is matched, approved under the chart of authority 
// and only then posted to payables; the payment is approved and posts Dr payables, Cr bank and withholding tax.
const org = 'ap_live', r = 'organizations/' + org;
const now = new Date().toISOString().slice(0, 10);
const fy = Number(now.slice(0, 4));
seed(r, { status: 'active', currencyCode: 'KES', modules: { PRC: true, INV: true, FIN: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/WH01', { level: 'cost_center', code: 'WH01', name: 'Main stores', parentId: 'LE01', attributes: { costType: 'INV' } });
seed(r + '/warehouses/WH01', { name: 'Main stores', materialCategoryCodes: ['MEC'] });
seed(r + '/materials/MAT1', { materialNumber: 'M0001', name: 'Bearing', status: 'approved', warehouseIds: ['WH01'], categoryCode: 'MEC' });
const bank = { bankName: 'Test Bank', branch: 'Main', accountName: 'Krones', accountNumber: '000111222', swift: '' };
seed(r + '/vendors/V1', { name: 'Krones', status: 'approved', bank, bankVerification: { key: bankKey(bank), byName: 'Checker', at: now } });
seed(r + '/procurement_requirements/REQ1', { status: 'approved' });
seed(r + '/procurement_requisitions/PRQ000000001', { status: 'converted' });
seed(r + '/fin_entities/LE01', { status: 'active', functionalCurrency: 'KES' });
seed(r + '/fin_years/LE01_' + fy, { leId: 'LE01', fy, label: 'FY' + fy, start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'active', periods: [{ no: 1, name: 'Year', start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'open' }] });
const acct = (code, name, statement) => seed(r + '/fin_accounts/LE01__' + code, { leId: 'LE01', code, name, statement, status: 'active', postable: true });
acct('1100', 'Inventory', 'BS'); acct('2150', 'GR/IR', 'BS'); acct('1410', 'Input VAT', 'BS'); acct('2100', 'Trade payables', 'BS'); acct('5190', 'Purchase variance', 'PL'); acct('1010', 'Bank', 'BS'); acct('2210', 'WHT payable', 'BS'); acct('6100', 'Maintenance spares', 'PL');
seed('module_workspaces/FIN/catalogs/gl_accounts',{status:'active',version:'fixture-v1',loadedAt:'fixture',sections:{items:1}});
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0',{json:JSON.stringify(['1100','2150','1410','2100','5190','1010','2210','6100'].map(code=>({code,name:code,postingMode:'posting',normalBalance:'debit'})))});
seed(r+'/fin_cc/WH01',{leId:'LE01',status:'open',glConfigured:true,allowedGl:['1100','2150','1410','2100','5190','1010','2210'],budgetGl:[],version:1});
seed(r + '/fin_mapping/LE01', { roles: { INVENTORY: '1100', GRIR: '2150', VAT_INPUT: '1410', SUPPLIER_PAYABLE: '2100', PRICE_VARIANCE: '5190', BANK: '1010', WHT_PAYABLE: '2210' }, version: 1 });
seed(r + '/procurement_orders/PO00000001', {
    number: 'PO00000001', status: 'sent', sentAt: '2026-01-02T00:00:00Z', approvedAt: (Number(fy) - 1) + '-12-01T00:00:00Z', vendorId: 'V1', vendorName: 'Krones', currency: 'KES', total: 1000, poType: 'material', createdBy: 'BUYER', paymentTermsLabel: 'Net 30 days',
    lines: [{ no: 10, type: 'material', costCenterId: 'WH01', itemCode: 'MAT1', itemName: 'Bearing', quantity: 10, netUnitPrice: 100, total: 1000, unit: 'EA', categoryCode: 'MEC', requisitionId: 'PRQ000000001', requirementId: 'REQ1' }],
    charges: [{ code: 'VAT', label: 'VAT', kind: 'tax', basis: 'percent', value: 16, amount: 160, requisitionId: 'PRQ000000001' }], deliveries: [], history: [],
});
// An active purchase agreement for the bearing: agreed 100 against a standard price of 120.
seed(r + '/purchase_agreements/PA00000001', { number: 'PA00000001', status: 'active', vendorId: 'V1', vendorName: 'Krones', currency: 'KES', startDate: (Number(fy) - 1) + '-01-01', endDate: fy + '-12-31',
    items: [{ no: 10, materialId: 'MAT1', warehouseId: 'WH01', materialNumber: 'M0001', name: 'Bearing', expectedQty: 50, applied: true, quote: { unitPrice: 100, currency: 'KES' }, standard: { unitPrice: 120, currency: 'KES' } }] });
const pdf = { name: 'x.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' };
// Real purchases are approved by the people the chart of authority names; test mode cannot stand in for them.
seed(r + '/positions/ROL_CLERK', { title: 'Clerk', parentCode: 'ROL_MGR' }); seed(r + '/positions/ROL_MGR', { title: 'Finance manager' });
for (const [u, positionCode] of [['CLERK', 'ROL_CLERK'], ['PAYOFFICER', 'ROL_CLERK'], ['SPEC', 'ROL_CLERK'], ['CONTROLLER', 'ROL_MGR'], ['APPROVER0', 'ROL_MGR'], ['PAYAPPROVER0', 'ROL_MGR']]) seed('users/' + u, { orgId: org, firstName: u, status: 'active', assignments: [{ type: 'primary', positionCode }] });
const ctx = (uid, body, testMode = false) => ({ uid, orgId: org, role: 'org_super_admin', testMode, bypassed: [], org: snapshot(r), me: snapshot('users/' + uid) ?? { id: uid, data: { firstName: uid } }, permissions: ['*'], directPermissions: ['*'], grants: [], actor: { uid, email: uid + '@x.test', role: 'org_super_admin', orgId: org }, meta: { ip: 't', userAgent: 't' }, body, claims: { email: uid + '@x.test' }, bypassed: [] });
const call = (path, uid, body) => apRoutes['POST ' + path][0](ctx(uid, body));
const journals = async () => (await listDocs(r + '/fin_journal')).map((d) => d.data);

// Verification: the receiver sees where each line posts (warehouse, inventory account, GR/IR) and confirms it.
const verified = (accounts) => ({ postingVerified: true, posting: accounts.map((a) => ({ key: a.key, costCenterId: a.costCenterId, glCode: a.glCode })) });
const view = await call('/api/org/inventory/receipts/po', 'STORE', { poId: 'PO00000001' });
const vl = view.lines.find((l) => l.no === 10);
assert.equal(vl.costCenterId, 'WH01'); assert.equal(vl.debitGlCode, '1100', 'stock posts to the inventory account'); assert.equal(vl.creditGlCode, '2150', 'credit GR/IR');
assert.equal(vl.debitGlName, 'Inventory');
const receiveBody = { poId: 'PO00000001', ref: 'DN1', date: now, lines: [{ no: 10, qty: 10, materialId: 'MAT1' }], deliveryNote: { kind: 'delivery_note', ...pdf } };
await assert.rejects(() => call('/api/org/inventory/receipts/receive', 'STORE', receiveBody), /Verify the cost center and GL account each line posts to/);
await assert.rejects(() => call('/api/org/inventory/receipts/receive', 'STORE', { ...receiveBody, postingVerified: true, posting: [{ key: '10', costCenterId: 'WH01', glCode: '5190' }] }), /Line 10: the GL account changed/);
const rec = await call('/api/org/inventory/receipts/receive', 'STORE', { ...receiveBody, postingVerified: true, posting: [{ key: '10', costCenterId: 'WH01', glCode: '1100' }] });
assert.equal(snapshot(r + '/procurement_orders/PO00000001').data.deliveries[0].postingVerification.lines[0].glCode, '1100', 'the verification is recorded on the receipt');
// After posting, the saving against the standard price is logged on the agreement (Actual Benefits).
const benefits = (await listDocs(r + '/purchase_agreement_benefits')).map((b) => b.data);
assert.equal(benefits.length, 1, 'one benefit per agreement, receipt and line');
assert.deepEqual([benefits[0].paId, benefits[0].poId, benefits[0].lineNo, benefits[0].netQty, benefits[0].standardPrice, benefits[0].actualPrice, benefits[0].savingPerUnit, benefits[0].benefit, benefits[0].benefitOrg], ['PA00000001', 'PO00000001', 10, 10, 120, 100, 20, 200, 200]);
assert.ok(benefits[0].journals.length >= 1, 'the receipt journal is referenced');
const { agreementBenefitRoutes } = await import('../../backend/agreementBenefits.ts');
const benefitView = await agreementBenefitRoutes['POST /api/org/procurement/agreements/benefits'][0](ctx('BUYER', { id: 'PA00000001' }));
assert.equal(benefitView.totals.benefit, 200); assert.equal(benefitView.totals.receipts, 1);
const rebuilt = await agreementBenefitRoutes['POST /api/org/procurement/agreements/benefits/rebuild'][0](ctx('BUYER', { id: 'PA00000001' }));
assert.deepEqual(rebuilt, { logged: 0, updated: 0 }, 'logging again never double counts');
assert.equal(rec.journals.length, 1, 'goods receipt posted');
const po = snapshot(r + '/procurement_orders/PO00000001').data;
assert.equal(po.status, 'full');
const prep = await call('/api/org/fin/ap/invoices/prepare', 'CLERK', { poId: 'PO00000001', scope: 'order' });
assert.deepEqual(prep.postingAccounts.map((a) => `${a.side}${a.key}:${a.glCode}`), ['DGRIR:2150', 'DVAT_INPUT:1410', 'DPRICE_VARIANCE:5190', 'CSUPPLIER_PAYABLE:2100']);
assert.equal(prep.postingAccounts.find((a) => a.key === 'PRICE_VARIANCE').costCenterCode, 'WH01');
const invBody = { poId: 'PO00000001', scope: 'order', number: 'SUP-1', date: now, amount: 1160, taxAmount: 160, file: { kind: 'invoice', ...pdf } };
await assert.rejects(() => call('/api/org/fin/ap/invoices/create', 'CLERK', invBody), /Verify the GL accounts and cost centers this invoice posts to/);
await assert.rejects(() => call('/api/org/fin/ap/invoices/create', 'CLERK', { ...invBody, ...verified(prep.postingAccounts.map((a) => (a.key === 'SUPPLIER_PAYABLE' ? { ...a, glCode: '1010' } : a))) }), /accounts of this invoice changed/);
const inv = await call('/api/org/fin/ap/invoices/create', 'CLERK', { ...invBody, ...verified(prep.postingAccounts) });
assert.equal(inv.status, 'pending_approval', JSON.stringify(inv.checks.filter((c) => c.result !== 'pass')));
assert.equal((await journals()).filter((j) => j.type === 'AP_INVOICE').length, 0, 'nothing posts to payables before approval');
let d;
const steps = snapshot(r + '/ap_invoices/' + inv.id).data.approval.steps;
const invView = await call('/api/org/fin/ap/invoices/get', 'APPROVER0', { id: inv.id });
await assert.rejects(() => call('/api/org/fin/ap/invoices/decide', 'APPROVER0', { id: inv.id, action: 'approve' }), /Verify the GL accounts/, 'every approver verifies the accounts');
for (let i = 0; i < Math.max(1, steps.length); i++) await call('/api/org/fin/ap/invoices/decide', 'APPROVER' + i, { id: inv.id, action: 'approve', ...verified(invView.postingAccounts) });
d = snapshot(r + '/ap_invoices/' + inv.id).data;
assert.equal(d.status, 'posted');
assert.ok(d.dueDate > d.date, 'due date from payment terms');
const apj = (await journals()).find((j) => j.type === 'AP_INVOICE');
assert.ok(apj, 'AP journal posted on final approval');
const sides = (j) => j.lines.map((l) => `${l.side}${l.glCode}:${l.amount}`).sort().join(' ');
assert.equal(sides(apj), 'C2100:1160 D1410:160 D2150:1000');
const payAccounts = (await call('/api/org/fin/ap/payments/accounts', 'PAYOFFICER', { legalEntityId: 'LE01', wht: 30 })).accounts;
assert.deepEqual(payAccounts.map((a) => `${a.side}${a.key}:${a.glCode}`), ['DSUPPLIER_PAYABLE:2100', 'CBANK:1010', 'CWHT_PAYABLE:2210']);
const payBody = { invoices: [{ id: inv.id, amount: 1160 }], date: now, method: 'bank_transfer', reference: 'EFT1', whtAmount: 30, whtNote: 'WHT 3% on goods' };
await assert.rejects(() => call('/api/org/fin/ap/payments/create', 'PAYOFFICER', payBody), /Verify the GL accounts and cost centers this payment posts to/);
const pay = await call('/api/org/fin/ap/payments/create', 'PAYOFFICER', { ...payBody, ...verified(payAccounts) });
await assert.rejects(() => call('/api/org/fin/ap/payments/create', 'PAYOFFICER', { invoices: [{ id: inv.id, amount: 1 }], date: now, method: 'bank_transfer' }), /open for payment/);
const ps = snapshot(r + '/ap_payments/' + pay.id).data.approval.steps;
await assert.rejects(() => call('/api/org/fin/ap/payments/decide', 'PAYAPPROVER0', { id: pay.id, action: 'approve' }), /Verify the GL accounts/);
for (let i = 0; i < Math.max(1, ps.length); i++) await call('/api/org/fin/ap/payments/decide', 'PAYAPPROVER' + i, { id: pay.id, action: 'approve', ...verified(payAccounts) });
assert.equal(snapshot(r + '/ap_payments/' + pay.id).data.status, 'paid');
d = snapshot(r + '/ap_invoices/' + inv.id).data;
assert.equal(d.status, 'paid');
assert.equal(d.outstanding, 0);
const pj = (await journals()).find((j) => j.type === 'AP_PAYMENT');
assert.equal(sides(pj), 'C1010:1130 C2210:30 D2100:1160');
await assert.rejects(() => call('/api/org/fin/ap/adjust/request', 'SPEC', { poId: 'PO00000001', deliveryId: po.deliveries[0].id, kind: 'reverse', lines: [{ no: 10, qty: 1 }], reason: 'Damaged on arrival, found later' }), /after payment/);

// Direct (non-stock) goods bought for a corrective work order follow its verified cost center split at receipt;
// the GL account never splits, GR/IR stays on the line's cost center, and a reversal credits the shares as posted.
seed(r + '/structure/CCA', { level: 'cost_center', code: 'CCA', name: 'Line A', parentId: 'LE01', attributes: {} });
seed(r + '/structure/CCB', { level: 'cost_center', code: 'CCB', name: 'Line B', parentId: 'LE01', attributes: {} });
for (const cc of ['CCA', 'CCB']) seed(r + '/fin_cc/' + cc, { leId: 'LE01', status: 'open', glConfigured: true, allowedGl: ['6100', '2150'], budgetGl: [], version: 1 });
seed(r + '/work_orders/WO00000001', { assessmentTasks: [{ id: 'T1' }], postingPlan: { verifiedAt: now, version: 0, defaultSplit: false, split: [{ ccId: 'CCA', pct: 60.12345 }, { ccId: 'CCB', pct: 39.87655 }] } });
seed(r + '/procurement_requirements/REQ2', { status: 'approved', lines: [{ no: 1, maintenanceSource: { woCode: 'WO00000001', taskId: 'T1', resourceKind: 'spare' } }] });
seed(r + '/procurement_requisitions/PRQ000000002', { status: 'converted' });
seed(r + '/procurement_orders/PO00000002', {
    number: 'PO00000002', status: 'sent', sentAt: '2026-01-02T00:00:00Z', approvedAt: (Number(fy) - 1) + '-12-01T00:00:00Z', vendorId: 'V1', vendorName: 'Krones', currency: 'KES', total: 99.99, poType: 'material', createdBy: 'BUYER', paymentTermsLabel: 'Net 30 days',
    lines: [{ no: 1, type: 'material', costCenterId: 'CCA', itemName: 'Special seal kit', quantity: 3, netUnitPrice: 33.33, total: 99.99, unit: 'EA', categoryCode: 'MEC', glCode: '6100', glName: 'Maintenance spares', requisitionId: 'PRQ000000002', requirementId: 'REQ2', requirementLineNo: 1 }],
    charges: [], deliveries: [], history: [],
});
const directView = (await call('/api/org/inventory/receipts/po', 'STORE', { poId: 'PO00000002' })).lines.find((l) => l.no === 1);
assert.equal(directView.debitGlCode, '6100'); assert.deepEqual(directView.split.map((x) => [x.code, x.pct]), [['CCA', 60.12345], ['CCB', 39.87655]], 'the receiver sees the work order split');
await call('/api/org/inventory/receipts/receive', 'STORE', { poId: 'PO00000002', ref: 'DN2', date: now, lines: [{ no: 1, qty: 3 }], deliveryNote: { kind: 'delivery_note', ...pdf }, postingVerified: true, posting: [{ key: '1', costCenterId: 'CCA', glCode: '6100' }] });
const gd = (await journals()).find((j) => j.type === 'GR_DIRECT' && JSON.stringify(j).includes('PO00000002'));
assert.ok(gd, 'direct receipt posted');
const dr = gd.lines.filter((l) => l.side === 'D'), cr = gd.lines.filter((l) => l.side === 'C');
assert.deepEqual(dr.map((l) => l.ccId).sort(), ['CCA', 'CCB']); assert.ok(dr.every((l) => l.glCode === '6100'), 'the GL account is never split');
assert.equal(Math.round(dr.reduce((a, l) => a + l.amount, 0) * 100), 9999, 'the shares add up to the receipt value to the cent');
assert.deepEqual(cr.map((l) => `${l.glCode}:${l.ccId}:${l.amount}`), ['2150:CCA:99.99'], 'GR/IR stays on the line cost center');
assert.equal(snapshot(r + '/procurement_orders/PO00000002').data.deliveries[0].posted[0].split.length, 2, 'the split is kept on the receipt');
const po2 = snapshot(r + '/procurement_orders/PO00000002').data;
const rad = await call('/api/org/fin/ap/adjust/request', 'SPEC', { poId: 'PO00000002', deliveryId: po2.deliveries[0].id, kind: 'reverse', lines: [{ no: 1, qty: 1 }], reason: 'One seal kit was the wrong size' });
await call('/api/org/fin/ap/adjust/decide', 'CONTROLLER', { id: rad.id, action: 'approve' });
const gx = (await journals()).filter((j) => j.type === 'GR_DIRECT' && j !== gd && JSON.stringify(j).includes('PO00000002')).pop();
assert.ok(gx, 'reversal posted');
const gxc = gx.lines.filter((l) => l.side === 'C');
assert.deepEqual(gxc.map((l) => l.ccId).sort(), ['CCA', 'CCB'], 'the reversal credits the shares as posted');
assert.equal(Math.round(gxc.reduce((a, l) => a + l.amount, 0) * 100), 3333);
assert.deepEqual(gx.lines.filter((l) => l.side === 'D').map((l) => `${l.glCode}:${l.ccId}:${l.amount}`), ['2150:CCA:33.33']);
// Re-posting the rest of the split line to one cost center credits each share and debits the new cost center.
const rp = await call('/api/org/fin/ap/adjust/request', 'SPEC', { poId: 'PO00000002', deliveryId: po2.deliveries[0].id, kind: 'repost', changes: [{ no: 1, costCenterId: 'CCB', glCode: '6100' }], reason: 'Both remaining kits are used on line B' });
await call('/api/org/fin/ap/adjust/decide', 'CONTROLLER', { id: rp.id, action: 'approve' });
const gp = (await journals()).filter((j) => j.type === 'GR_DIRECT' && j !== gd && j !== gx && JSON.stringify(j).includes('PO00000002')).pop();
assert.ok(gp, 're-post posted');
assert.deepEqual(gp.lines.filter((l) => l.side === 'D').map((l) => `${l.glCode}:${l.ccId}:${l.amount}`), ['6100:CCB:66.66']);
assert.deepEqual(gp.lines.filter((l) => l.side === 'C').map((l) => l.ccId).sort(), ['CCA', 'CCB'], 'the shares are credited as posted');
assert.equal(Math.round(gp.lines.filter((l) => l.side === 'C').reduce((a, l) => a + l.amount, 0) * 100), 6666);
console.log('accounts payable live scenario passed: GR posted, invoice approved then posted, payment approved and posted, no correction after payment, direct maintenance goods split, reversed and re-posted by share');
