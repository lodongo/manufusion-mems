import assert from 'node:assert/strict';
import { deleteDoc, seed, snapshot } from './maintenance-fixture.ts';
import { quotationRoutes } from '../../backend/quotations.ts';
import { purchaseOrderRoutes, recordDelivery } from '../../backend/purchaseOrders.ts';
import { apRoutes } from '../../backend/accountsPayable.ts';
import { goodsControlRoutes } from '../../backend/goodsControl.ts';
import { purchaseHubRoutes } from '../../backend/purchaseHub.ts';
import { vendorRoutes, bankKey } from '../../backend/vendors.ts';
import { getAuthority } from '../../backend/procurementPolicy.ts';
import { takeLock, LOCK_MS } from '../../backend/recordLock.ts';
import { RESPONSIBILITY_VERSION } from '../../src/shared/postingVerification.ts';
import { CONDUCT_VERSION } from '../../src/shared/supplierConduct.ts';
import { PURCHASE_STEPS, stepStates } from '../../src/shared/purchaseSteps.ts';

// An outsider's attempt to break a purchase: rights are given generously on purpose, so only the checks on each record stop it.
const org = 'ind', r = 'organizations/' + org, day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10), ago = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
seed(r, { status: 'active', name: 'Buyer company', currencyCode: 'KES', modules: { PRC: true, FIN: true, INV: true } });
for (const n of [1, 2]) { seed(r + `/structure/LE0${n}`, { level: 'legal_entity', code: `LE0${n}`, name: 'Entity ' + n, parentId: '', attributes: { currencyCode: 'KES' } }); seed(r + `/structure/CC0${n}`, { level: 'cost_center', code: `CC0${n}`, name: 'Center ' + n, parentId: `LE0${n}`, attributes: {} }); }
seed('reference/currencies', { items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 100 }, { code: 'USD', name: 'US dollar', unitsPerUsd: 1 }] });
const bank = { bankName: 'Test Bank', branch: 'Main', accountName: 'Supplier', accountNumber: '000111222', swift: '' };
for (const n of [1, 2, 3]) { const own = { ...bank, accountNumber: '00011122' + n }; seed(r + '/vendors/VND00000' + n, { number: 'VND00000' + n, legalName: 'Supplier ' + n, status: 'approved', currencyCode: 'KES', bank: own, bankVerification: { key: bankKey(own), by: 'BANKER' }, createdBy: 'REG', editors: ['REG'], documents: [], scopes: [{ kind: 'material', categoryCode: 'MEC' }] }); seed(r + '/supplier_conduct/VND00000' + n, { code: { signedAt: ago(24), version: CONDUCT_VERSION } }); }
seed(r + '/positions/ROL_MGR', { code: 'ROL_MGR', title: 'Manager', status: 'active' });
const base = await getAuthority(org);
seed(r + '/procurement_setup/authority', { ...base, levels: base.levels.map((l) => ({ ...l, positionCode: 'ROL_MGR' })), sourcing: [{ from: 0, to: 5000, method: 'rfq', minQuotes: 3, minEvaluators: 1, justification: false }, { from: 5000, to: null, method: 'rft', minQuotes: 3, minEvaluators: 1, justification: true }], approval: base.approval.map((b) => ({ ...b, approvers: 1, levels: [base.levels[0].code] })), version: 1 });
const ALL = ['PRC.quotes.view', 'PRC.quotes.manage', 'PRC.quotes.evaluate', 'PRC.quotes.waiver', 'PRC.po.manage', 'PRC.po.approve', 'PRC.po.receive', 'PRC.po.view', 'PRC.case.view', 'PRC.vendors.manage', 'PRC.vendors.bankverify', 'PRC.prq.manage', 'FIN.ap.view', 'FIN.ap.capture', 'FIN.ap.approve', 'FIN.ap.pay', 'FIN.ap.payapprove', 'PRC.receipt.adjust', 'PRC.return.request', 'FIN.receipt.approve'];
const users = { BUYER: 'LE01', EVAL: 'LE01', MGR: 'LE01', MGR2: 'LE01', MGR3: 'LE01', FAR: 'LE02', CLERK: 'LE01', BANKER: 'LE01', REG: 'LE01', ASKER: 'LE01', EVAL2: 'LE01', EVAL3: 'LE01' };
for (const u of Object.keys(users)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', role: 'x', assignments: ['MGR', 'MGR2', 'MGR3', 'FAR', 'EVAL', 'BUYER', 'BANKER'].includes(u) ? [{ positionCode: 'ROL_MGR' }] : [] });
const ctx = (uid, body, perms = ALL) => ({ uid, orgId: org, role: 'x', testMode: false, org: snapshot(r), me: snapshot('users/' + uid), permissions: perms, directPermissions: [], grants: [{ source: 'job', positionCode: 'P', nodeId: users[uid], roleId: 'r', roleName: 'r', permissions: perms }], actor: { uid, email: '', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body });
const routes = { ...quotationRoutes, ...purchaseOrderRoutes, ...apRoutes, ...goodsControlRoutes, ...purchaseHubRoutes, ...vendorRoutes };
const call = (path, uid, body, perms) => { const h = routes['POST /api/org/' + path]; assert.ok(h, path); return h[0](ctx(uid, body, perms)); };
const get = (p) => snapshot(r + '/' + p)?.data, put = (p, x) => seed(r + '/' + p, { ...get(p), ...x });

// ----- Quotations: the price decides how much competition is needed -----
const rq = (id) => 'REQ' + id.slice(3);
const line = (extra = {}) => ({ attributeView: [], no: 10, type: 'material', categoryCode: 'MEC', itemName: 'Pump', requirement: 'Pump', quantity: 1, unit: 'EA', costCenterId: 'CC01', budget: 0, ...extra });
const quote = (n, price) => ({ id: 'Q' + n, vendorId: 'VND00000' + n, vendorName: 'Supplier ' + n, source: 'supplier', ref: 'S' + n, date: day(-1), validUntil: day(40), currency: 'KES', fxRate: 1, fxAsOf: day(0), paymentTermsCode: 'N30', paymentTermsLabel: 'Net 30', incotermCode: 'DAP', incotermLabel: 'DAP', vatIncluded: false, leadTimeDays: 5, warrantyMonths: 12, discountPct: 0, deliveryPlace: 'Main store', charges: [], attachments: [{ id: 'f' + n, name: 'q.pdf' }], lines: [{ no: 10, bid: true, unitPrice: price, quantity: 1, leadTimeDays: 5, warrantyMonths: 12 }] });
const kase = (id, price, extra = {}, l = line()) => { seed(r + '/procurement_requirements/' + rq(id), { status: 'acknowledged', title: 'Pump', requesterUid: 'ASKER', requesterName: 'ASKER', source: 'manual', lines: [l], history: [] }); seed(r + '/procurement_quotations/' + id, { number: id, status: 'sourcing', requirementId: rq(id), requirementTitle: 'Pump', createdBy: 'BUYER', createdAt: ago(5), rev: 1, lines: [l], invites: [], quotes: [quote(1, price), quote(2, price + 50), quote(3, price + 90)], signs: [], review: { mode: 'rfq', estimateTotal: 1000, minQuotes: 3, minEvaluators: 1, sealed: false, reviewedBy: 'BUYER' }, history: [], ...extra }); };
const A = 'QTN000000001', B = 'QTN000000002', C = 'QTN000000003', D = 'QTN000000004';
const doc = (id) => get('procurement_quotations/' + id);
kase(A, 9000);
await assert.rejects(() => call('procurement/quotes/sign', 'BUYER', { id: A, conflict: 'none', confirm: true }), /You run this purchase/);
await assert.rejects(() => call('procurement/quotes/technical', 'BUYER', { id: A, quoteId: 'Q1', preference: 'preferred' }), /You run this purchase/);
await call('procurement/quotes/sign', 'EVAL', { id: A, conflict: 'none', confirm: true });
const seen = await call('procurement/quotes/get', 'BUYER', { id: A });
assert.ok(seen.ranking[0].eligible, JSON.stringify([seen.ranking[0].flags, seen.quotes[0].gaps]));
assert.ok(seen.authority.gapsByQuote.Q1.some((g) => /instead of/.test(g)), 'a low estimate of 1,000 does not hide a price of 9,000');
await assert.rejects(() => call('procurement/quotes/recommend', 'BUYER', { id: A, quoteId: 'Q1' }), /more competition/);
await assert.rejects(() => call('procurement/quotes/recommend', 'EVAL', { id: A, quoteId: 'Q1', shortfallReason: 'Three known suppliers make this pump' }), /You signed the evaluation/);
await assert.rejects(() => call('procurement/quotes/recommend', 'BUYER', { id: A, quoteId: 'Q1', shortfallReason: 'Three known suppliers make this pump' }), /3 evaluator sign-off/, 'the committee follows the price too');
for (const who of ['EVAL2', 'EVAL3']) await call('procurement/quotes/sign', who, { id: A, conflict: 'none', confirm: true });
await call('procurement/quotes/recommend', 'BUYER', { id: A, quoteId: 'Q1', shortfallReason: 'Three known suppliers make this pump' });
assert.equal(doc(A).recommendation.waiver.status, 'pending'); assert.ok(doc(A).recommendation.waiver.gaps.length);
for (const who of ['BUYER', 'EVAL']) await assert.rejects(() => call('procurement/quotes/waiver/decide', who, { id: A, action: 'approve' }), /someone else must approve/);
assert.equal((await call('procurement/quotes/get', 'BUYER', { id: A })).can.requisition, false);
await call('procurement/quotes/waiver/decide', 'MGR', { id: A, action: 'approve' });
assert.equal(doc(A).recommendation.waiver.status, 'approved');

// A need cut into small purchases counts as one: neither is above the band alone.
kase(B, 3000, {}, line({ costCenterId: 'CC02' })); kase(C, 3000, {}, line({ costCenterId: 'CC02' }));
await call('procurement/quotes/sign', 'EVAL', { id: B, conflict: 'none', confirm: true }); await call('procurement/quotes/recommend', 'BUYER', { id: B, quoteId: 'Q1' });
assert.equal(doc(B).recommendation.waiver, null, 'the first small purchase is fine');
await call('procurement/quotes/sign', 'EVAL', { id: C, conflict: 'none', confirm: true });
await assert.rejects(() => call('procurement/quotes/recommend', 'BUYER', { id: C, quoteId: 'Q1' }), /1 recent purchase/);
// Planned purchases repeat for good reasons and are not counted.
seed(r + '/procurement_requirements/' + rq(C), { ...get('procurement_requirements/' + rq(C)), source: 'mrp' });
await call('procurement/quotes/recommend', 'BUYER', { id: C, quoteId: 'Q1' });

// A declared conflict ends every part in the purchase, buyer included.
kase(D, 1000, { conflicts: [{ uid: 'BUYER', name: 'BUYER', at: ago(1), note: 'Family' }] });
await assert.rejects(() => call('procurement/quotes/cancel', 'BUYER', { id: D, reason: 'Not needed any more' }), /conflict of interest/);
// A quotation behind a requisition stays as it was decided.
seed(r + '/procurement_requisitions/PRQ000000001', { status: 'confirmed', quotationId: B, lines: [] });
await assert.rejects(() => call('procurement/quotes/reopen', 'BUYER', { id: B, reason: 'Change of supplier wanted' }), /PRQ000000001 is based on this quotation/);

// ----- Orders -----
const PO = 'PO00000001-V1', step = { level: 'L1', title: 'L1', positionCode: 'ROL_MGR', positionTitle: 'Manager', status: 'pending', by: '', byName: '', at: '', note: '' };
const poLine = { ...line(), unitPrice: 9000, netUnitPrice: 9000, total: 9000, requirementId: rq(A), quotationId: A, quoteValidUntil: day(30), glCode: '6100' };
const order = (extra = {}) => seed(r + '/procurement_orders/' + PO, { number: PO, baseNumber: 'PO00000001', status: 'pending_approval', vendorId: 'VND000001', vendorName: 'Supplier 1', currency: 'KES', total: 9000, grandTotal: 9000, baseTotal: 9000, poType: 'material', ownerUid: 'BUYER', createdBy: 'BUYER', confirmedBy: 'BUYER', createdAt: ago(3), lines: [poLine], charges: [], deliveries: [], receipts: [], history: [], testRecord: false, approval: { amount: 9000, steps: [step] }, ...extra });
const approvalContext = () => { const d = get('procurement_orders/' + PO); return { approvalOrderId: PO, approvalLevel: d.approval.steps.find((s) => s.status === 'pending').level, approvalRev: Number(d.rev) || 0, approvalStartedAt: d.approval.startedAt || '' }; };
const approve = (uid, extra = {}) => call('procurement/orders/approve', uid, { id: PO, acknowledge: true, responsibilityAcknowledged: true, responsibilityVersion: RESPONSIBILITY_VERSION, interest: 'none', ...approvalContext(), ...extra });
order();
await assert.rejects(() => approve('EVAL'), /evaluated or recommended/, 'whoever judged the offers never approves the order');
const vendor = get('vendors/VND000001');
for (const [change, says] of [[{ status: 'suspended' }, /suspended/], [{ bank: { ...vendor.bank, accountNumber: '777' } }, /bank details/], [{ documents: [{ typeName: 'Tax certificate', expires: true, expiry: day(-1) }] }, /expired document: Tax certificate/]]) {
    put('vendors/VND000001', change); await assert.rejects(() => approve('MGR'), says); seed(r + '/vendors/VND000001', vendor);
}
assert.equal(get('procurement_orders/' + PO).status, 'pending_approval');

// Every decision has its own declaration; a recorded conflict stays out, even in test mode or a new version.
order({ approval: { amount: 9000, startedAt: ago(1), steps: [step, { ...step, level: 'L2' }, { ...step, level: 'L3' }] } });
await assert.rejects(() => approve('MGR', { interest: undefined }), /Declare your interest/);
await assert.rejects(() => approve('MGR', { interest: 'declared' }), /Declare your interest/);
await assert.rejects(() => call('procurement/orders/interest', 'MGR', { id: PO, note: 'short', ...approvalContext() }), /at least 10/);
await call('procurement/orders/interest', 'MGR', { id: PO, note: 'Supplier is a family member', ...approvalContext() });
assert.equal(get('procurement_orders/' + PO).interestConflicts[0].uid, 'MGR');
assert.equal(get('procurement_orders/' + PO).approval.steps[0].status, 'pending');
await assert.rejects(() => approve('MGR'), /declared an interest/);
const testCtx = { ...ctx('MGR', { id: PO, acknowledge: true, responsibilityAcknowledged: true, responsibilityVersion: RESPONSIBILITY_VERSION, interest: 'none', ...approvalContext() }), testMode: true, role: 'org_super_admin' };
await assert.rejects(() => routes['POST /api/org/procurement/orders/approve'][0](testCtx), /declared an interest/);
const stale = approvalContext();
await approve('MGR2');
assert.equal(get('procurement_orders/' + PO).approval.steps[0].interestDeclaration.uid, 'MGR2');
await assert.rejects(() => approve('BANKER', stale), /approval level changed/);
await approve('BANKER');
assert.equal(get('procurement_orders/' + PO).approval.steps[1].interestDeclaration.uid, 'BANKER');
const next = await call('procurement/orders/return', 'MGR3', { id: PO, reason: 'Please correct the order details' });
const revised = get('procurement_orders/' + next.id);
assert.equal(revised.interestConflicts[0].uid, 'MGR');
seed(r + '/procurement_orders/' + next.id, { ...revised, status: 'pending_approval', approval: { amount: 9000, startedAt: ago(1), steps: [step] } });
await assert.rejects(() => call('procurement/orders/approve', 'MGR', { id: next.id, acknowledge: true, responsibilityAcknowledged: true, responsibilityVersion: RESPONSIBILITY_VERSION, interest: 'none', approvalOrderId: next.id, approvalLevel: 'L1', approvalRev: 1, approvalStartedAt: get('procurement_orders/' + next.id).approval.startedAt }), /declared an interest/);
await deleteDoc(r + '/procurement_orders/' + next.id);

// ----- Money of a project: only this approval stops for it, at every level, and test mode does not skip it -----
{
    const fy = new Date().getUTCFullYear(), qn = Math.floor(new Date().getUTCMonth() / 3), PRJ = `PRJ_${fy}_000009`, other = 'PO00000009-V1';
    const money = (released, ahead = 0) => seed(`${r}/prj_budgets/FY${fy}`, { fy, currency: 'KES', startMonth: 1, rates: {}, nodes: { org: { amount: 90000, reserve: 0 } }, allocs: { [PRJ]: { nodeId: 'org', ideaId: '', projectId: PRJ, name: 'P', currency: 'KES', quarters: [0, 1, 2, 3].map((k) => (k === qn ? released : 0)), ahead, carriedIn: 0, carriedOut: 0, returned: 0, refs: [] } }, holds: {} });
    seed(`${r}/prj_projects/${PRJ}`, { name: 'New hall', status: 'active', phase: 'execution', nodeId: 'CC01', currency: 'KES', manager: { uid: 'ASKER', name: 'ASKER' }, sponsor: { uid: 'MGR', name: 'MGR' }, team: [], wbs: [{ code: '1', name: 'Pumps', budget: 20000 }], budget: { base: 20000, contingency: 0 }, source: { kind: 'ast', id: '' }, version: 1 });
    const mine = { ...poLine, investment: { kind: 'project', id: PRJ, wbs: '1' } }, two = { amount: 9000, startedAt: ago(1), steps: [step, { ...step, level: 'L2' }] };
    const { fundsOf, orderMoney } = await import('../../backend/prjFunds.ts'), proj = () => snapshot(`${r}/prj_projects/${PRJ}`);
    money(8000); order({ lines: [mine], approval: two });
    await assert.rejects(() => approve('MGR2'), /needs KES 9,000 and 8,000 is usable now\. KES 1,000 is missing/);
    await assert.rejects(() => routes['POST /api/org/procurement/orders/approve'][0]({ ...ctx('MGR2', { id: PO, acknowledge: true, responsibilityAcknowledged: true, responsibilityVersion: RESPONSIBILITY_VERSION, interest: 'none', ...approvalContext() }), testMode: true, role: 'org_super_admin' }), /is missing/);
    assert.equal(get('procurement_orders/' + PO).approval.steps[0].status, 'pending');
    // The money arrives: the same approval goes through, and keeps the figures it was given on.
    money(9000); await approve('MGR2'); const kept = get('procurement_orders/' + PO).approval.steps[0].funds[0];
    assert.deepEqual([kept.usable, kept.order, kept.balance, kept.rest, kept.short], [9000, 9000, 0, 11000, 11000]);
    assert.match(JSON.stringify(get('procurement_orders/' + PO).history), /is short of KES 11,000/);
    // Another order takes the money between the two levels: the next level stops.
    seed(r + '/procurement_orders/' + other, { ...get('procurement_orders/' + PO), number: other, status: 'sent', baseTotal: 500, total: 500, lines: [{ ...mine, total: 500 }] });
    assert.equal((await fundsOf(org, 'KES', proj(), PO)).free, 8500); await assert.rejects(() => approve('BANKER'), /KES 500 is missing/);
    // A new version of an order replaces the old one, and is not counted twice.
    seed(r + '/procurement_orders/PO00000009-V2', { ...get('procurement_orders/' + other), status: 'draft' }); assert.equal((await fundsOf(org, 'KES', proj(), PO)).free, 8500);
    // The story starts at the first amount and says how far the order is above it.
    seed(r + '/procurement_requirements/' + rq(A), { ...get('procurement_requirements/' + rq(A)), lines: [{ ...line(), budget: 6000 }] });
    const [x] = await orderMoney(org, 'KES', PO, get('procurement_orders/' + PO)); assert.deepEqual([x.ok, x.missing, x.above, x.scopes[0].requested, x.scopes[0].change.diff, x.scopes[0].change.pct], [false, 500, 1, 6000, 3000, 50]);
    // An order that is not for a project never asks.
    order(); assert.deepEqual(await orderMoney(org, 'KES', PO, get('procurement_orders/' + PO)), []);
    await deleteDoc(r + '/procurement_orders/' + other); await deleteDoc(r + '/procurement_orders/PO00000009-V2'); await deleteDoc(`${r}/prj_projects/${PRJ}`); await deleteDoc(`${r}/prj_budgets/FY${fy}`);
}

// ----- Receipt -----
order({ status: 'sent', sentAt: ago(2), approvedAt: ago(2), approval: { amount: 9000, steps: [{ ...step, status: 'approved', by: 'MGR' }] } });
for (const who of ['BUYER', 'MGR']) await assert.rejects(() => recordDelivery(ctx(who, {}), snapshot(r + '/procurement_orders/' + PO), {}, 'procurement'), /someone else must receive/);
await assert.rejects(() => recordDelivery(ctx('CLERK', {}), snapshot(r + '/procurement_orders/' + PO), {}, 'procurement'), /Enter/, 'an uninvolved person gets past that check');
await assert.rejects(() => call('procurement/orders/reassign', 'BUYER', { id: PO, toUid: 'MGR', reason: 'Away for two weeks' }), /./);

// ----- Payables -----
const INV = 'INV_00000001', inv = (extra = {}) => seed(r + '/ap_invoices/' + INV, { id: INV, supplierInvoiceNo: 'S1', poId: PO, vendorId: 'VND000001', vendorName: 'Supplier 1', currency: 'KES', amount: 9000, legalEntityId: 'LE01', status: 'pending_approval', lines: [], deliveryIds: [], checks: [], grir: [], approval: { amount: 9000, steps: [step] }, createdBy: 'CLERK', history: [], ...extra });
inv();
for (const [path, extra] of [['invoices/withdraw', { reason: 'Recorded by mistake' }], ['invoices/recheck', {}], ['invoices/reverse', { reason: 'Recorded against the wrong order' }]]) await assert.rejects(() => call('fin/ap/' + path, 'FAR', { id: INV, ...extra }), /not found/, path + ' of another legal entity');
await assert.rejects(() => call('fin/ap/invoices/decide', 'FAR', { id: INV, action: 'reject', reason: 'Not ours to pay at all' }), /does not cover the legal entity/);
// One lock for every action on an invoice: while it is being posted nobody withdraws it.
const held = await takeLock(`${r}/fin_locks/ap_${INV}`, 'MGR'); assert.ok(held);
await assert.rejects(() => call('fin/ap/invoices/withdraw', 'CLERK', { id: INV, reason: 'Recorded by mistake' }), /being updated/);
await assert.rejects(() => call('fin/ap/invoices/decide', 'MGR', { id: INV, action: 'reject', reason: 'Wrong amount on the invoice' }), /being updated/);
await held();
await call('fin/ap/invoices/withdraw', 'CLERK', { id: INV, reason: 'Recorded by mistake' });
assert.equal(get('ap_invoices/' + INV).status, 'cancelled');
// Whoever touched the bank details does not pay on them.
inv({ status: 'posted', outstanding: 9000, paid: 0, reserved: 0 });
const payment = { invoices: [{ id: INV, amount: 9000 }], date: day(0), method: 'bank_transfer', reference: 'EFT-1' };
for (const who of ['BANKER', 'REG']) await assert.rejects(() => call('fin/ap/payments/create', who, payment), /bank details, so someone else/);
seed(r + '/procurement_files/FILE1', { poId: PO, kind: 'invoice', name: 'i.pdf', type: 'application/pdf', data: 'x' });
await assert.rejects(() => call('fin/ap/file', 'FAR', { fileId: 'FILE1' }), /File not found/);
assert.equal((await call('fin/ap/file', 'CLERK', { fileId: 'FILE1' })).name, 'i.pdf');
await assert.rejects(() => call('procurement/returns/options', 'FAR', { poId: PO }, ['PRC.return.request']), /not found/, 'an order of others stays closed');

// ----- Suppliers -----
seed(r + '/hr_payroll_people/ASKER', { bank: { accountNumber: '55 66 77' } });
seed(r + '/vendors/VND000009', { ...vendor, number: 'VND000009', status: 'pending_approval', bank: { ...bank, accountNumber: '556677' }, bankVerification: {}, conflict: 'none' });
const check = { id: 'VND000009', method: 'call_back', contact: 'Jane Seller', evidence: 'Called the number on file', confirm: true, last4: '6677' };
await assert.rejects(() => call('procurement/vendors/bank/verify', 'BANKER', check), /also used to pay an employee/);
put('vendors/VND000009', { conflict: 'declared', conflictNotes: 'Run by an employee, approved by the board' });
await call('procurement/vendors/bank/verify', 'BANKER', check);
assert.ok(!routes['POST /api/org/procurement/vendors/srm'], 'nobody types a supplier score');

// ----- Locks recover, but never while in use -----
const path = r + '/procurement_order_locks/X', one = await takeLock(path, 'A');
assert.equal(await takeLock(path, 'B'), null);
seed(path, { ...snapshot(path).data, at: new Date(Date.now() - LOCK_MS - 1000).toISOString() });
const two = await takeLock(path, 'B'); assert.ok(two, 'left behind by a request that stopped');
await one(); assert.equal(await takeLock(path, 'C'), null, 'the first holder cannot remove the new lock'); await two();

// ----- Seven steps, reached from any record -----
assert.equal(PURCHASE_STEPS.length, 7);
assert.deepEqual(stepStates(3, false, false), ['done', 'done', 'done', 'now', 'next', 'next', 'next']); assert.deepEqual(stepStates(4, false, false, 3), ['skipped', 'skipped', 'skipped', 'done', 'now', 'next', 'next']);
seed(r + '/ap_payments/PAY_00000001', { id: 'PAY_00000001', status: 'pending_approval', invoices: [{ id: INV, amount: 9000 }], history: [] });
for (const ref of [rq(A), A, PO, 'PO00000001', INV, 'PAY_00000001']) assert.equal((await call('procurement/purchases/where', 'ASKER', { ref }, ['PRC.case.view'])).id, rq(A), ref);
await assert.rejects(() => call('procurement/purchases/where', 'FAR', { ref: PO }, ['PRC.case.view']), /not found/i);
const whole = await call('procurement/purchases/get', 'ASKER', { id: PO }, ['PRC.case.view']);
assert.deepEqual(whole.steps.map((x) => x.records.length), [1, 1, 0, 1, 0, 1, 1]); assert.equal(whole.steps[5].records[0].link, '', 'a record the person may not open has no link');
console.log('procurement independence scenario passed');
