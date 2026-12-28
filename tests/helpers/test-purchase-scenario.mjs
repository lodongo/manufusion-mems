import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { quotationRoutes } from '../../backend/quotations.ts';
import { supplierQuoteRoutes } from '../../backend/supplierQuote.ts';
import { supplierDeskRoutes } from '../../backend/supplierDesk.ts';
import { supplierConductRoutes } from '../../backend/supplierConduct.ts';
import { rfpRoutes } from '../../backend/rfp.ts';
import { purchaseKindRoutes } from '../../backend/purchaseKinds.ts';
import { investmentRoutes } from '../../backend/investmentPurchases.ts';
import { setupAssistantRoutes } from '../../backend/setupAssistant.ts';
import { flags, purchaseRequirementRoutes, storesGate } from '../../backend/purchaseRequirements.ts';
import { isTest } from '../../backend/testRecords.ts';
import { purchaseOrderRoutes } from '../../backend/purchaseOrders.ts';
import { testPurchaseRoutes } from '../../backend/testPurchase.ts';
import { publicTenderRoutes } from '../../backend/publicTenders.ts';
import { askOf } from '../../backend/purchaseBudget.ts';
import { pipelineDocs } from '../../backend/replenishment.ts';

// The organization super admin takes over a purchase in test mode and runs every stage alone.
process.env.RESEND_API_KEY = 'test'; process.env.PO_FROM_EMAIL = 'mems@x.test'; process.env.MEMS_PUBLIC_URL = 'https://mems.test';
const mails = [];
globalThis.fetch = async (_u, init) => { mails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
const org = 'solo', r = 'organizations/' + org, fy = new Date().getUTCFullYear(), day = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
seed(r, { status: 'active', name: 'Buyer company', currencyCode: 'KES', modules: { PRC: true, FIN: true, AST: true, PRJ: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', status: 'active', attributes: {} });
seed('reference/currencies', { items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 100 }] });
for (const n of [1, 2, 3]) seed(`${r}/vendors/V${n}`, { legalName: 'Bidder ' + n, status: 'approved', currencyCode: 'KES', contact: { email: `bid${n}@s.test` } });
seed(r + '/positions/ROL_CLERK', { title: 'Clerk', parentCode: 'ROL_MGR' }); seed(r + '/positions/ROL_MGR', { title: 'Finance manager' });
const ALL = ['PRC.quotes.view', 'PRC.case.view'];
const PERMS = { BUYER: [...ALL, 'PRC.quotes.manage', 'PRC.po.manage'], EVA: [...ALL, 'PRC.quotes.evaluate'], EVB: [...ALL, 'PRC.quotes.evaluate'], EVC: [...ALL, 'PRC.quotes.evaluate'], OPEN1: [...ALL, 'PRC.quotes.open'], OPEN2: [...ALL, 'PRC.quotes.open'], SETUP: ['PRC.setup.view', 'PRC.setup.manage', 'PRC.authority.manage', 'PRC.vendors.manage', 'PRC.vendors.view', 'PRC.case.view'],
    CLERK: ['AST.view', 'AST.value.view', 'AST.value.manage', 'AST.value.approve'], BOSS: ['AST.view', 'AST.value.view', 'AST.value.approve'], TESTER: ['*'], ADMIN: ['*'] };
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [{ type: 'primary', positionCode: u === 'BOSS' ? 'ROL_MGR' : 'ROL_CLERK' }] });
const routes = { ...quotationRoutes, ...supplierQuoteRoutes, ...supplierDeskRoutes, ...supplierConductRoutes, ...rfpRoutes, ...purchaseKindRoutes, ...investmentRoutes, ...setupAssistantRoutes, ...purchaseRequirementRoutes, ...purchaseOrderRoutes, ...testPurchaseRoutes, ...publicTenderRoutes };
const ctx = (uid, body = {}, more = {}) => ({ uid, orgId: org, role: uid === 'ADMIN' || uid === 'TESTER' ? 'org_super_admin' : 'x', testMode: uid === 'TESTER', bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [{ source: 'job', nodeId: 'LE01', permissions: PERMS[uid] }], actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body, ...more });
const call = (path, uid, body) => routes['POST /api/org/' + path][0](ctx(uid, body));
const q = (path, uid, body) => call('procurement/quotes/' + path, uid, body);
const pub = async (path, body) => { const res = await routes['POST /api/supplier/' + path][0]({ event: { headers: {}, requestContext: {} }, body }); return { code: res.statusCode, ...(typeof res.body === 'string' ? JSON.parse(res.body) : res.body) }; };
const get = (p) => snapshot(r + '/' + p)?.data;


// ----- A purchase that other people started: the tester is stopped, then goes on with it as a test -----
const line = { no: 10, type: 'asset', categoryCode: 'PLT', categoryName: 'Plant', subcategoryCode: 'BLR', itemName: 'Boiler', requirement: 'Steam boiler', quantity: 1, unit: 'EA', costCenterId: 'CC01', costCenterCode: 'CC01', budget: 900000, glCode: '1590', dateRequired: day(90).slice(0, 10), urgency: 'low' };
const REQ = 'REQ000000001', at = day(-1);
seed(`${r}/procurement_requirements/${REQ}`, { number: REQ, title: 'Boiler', status: 'approved', requesterUid: 'CLERK', requesterName: 'CLERK', lines: [line], attachments: [], approvedAt: at, version: 1, history: [{ at, by: 'BOSS', action: 'approved' }] });
seed(`${r}/procurement_setup/buyer_groups`, { groups: [] });
for (const c of ['1590', '2150']) seed(`${r}/fin_accounts/LE01__${c}`, { leId: 'LE01', code: c, name: 'Account ' + c, statement: 'BS', status: 'active', postable: true });
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', version: 'f', loadedAt: 'f', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(['1590', '2150'].map((c) => ({ code: c, name: 'Account ' + c, postingMode: 'posting', normalBalance: 'debit' }))) });
seed(r + '/fin_cc/CC01', { leId: 'LE01', status: 'open', glConfigured: true, allowedGl: [], budgetGl: [], version: 1 });
seed(r + '/fin_entities/LE01', { status: 'active', functionalCurrency: 'KES' });
seed(r + '/fin_mapping/LE01', { roles: { GRIR: '2150', ASSET_CLEARING: '1590' }, rules: [], version: 1 });
const T = 'TESTER', req = () => get('procurement_requirements/' + REQ);
await call('procurement/req/acknowledge', 'ADMIN', { id: REQ, expectedVersion: 1 });
assert.equal(req().status, 'acknowledged'); assert.ok(!isTest(req()));
assert.deepEqual((await call('procurement/req/get', 'ADMIN', { id: REQ })).toSource, [10], 'procurement goes on from the requirement itself');
const { id } = await q('create', 'BUYER', { requirementId: REQ, lineNos: [10] }), d = () => get('procurement_quotations/' + id);
assert.deepEqual((await call('procurement/req/get', 'ADMIN', { id: REQ })).toSource, []);
await call('procurement/rfp/rules/save', 'SETUP', { legalEntityId: 'LE01', rules: { ...(await call('procurement/rfp/rules/get', 'SETUP')).base, fromValue: 0, categories: ['asset|PLT'], techWeight: 60, passMark: 70, questionDays: 3 }, expectedVersion: 0, reason: 'Plant always needs a proposal' });
const close = day(20), review = { id, note: 'Known market', estimateTotal: 900000, closingDate: close.slice(0, 10), closingAt: close, mode: 'rfp', deviationReason: 'Three known makers, all invited to a sealed proposal' };
await q('review', 'BUYER', review); await q('invite', 'BUYER', { id, vendorId: 'V1' }); await q('link/send', 'BUYER', { id, vendorId: 'V1' });
const realToken = mails.at(-1).html.match(/supplier-quote\/([A-Za-z0-9_-]{43})/)[1];
assert.equal((await pub('quote/open', { token: realToken })).code, 200);
await assert.rejects(() => q('closing/now', T, { id, confirm: true }), /Only a test purchase/);
await assert.rejects(() => q('link/test', T, { id, vendorId: 'V1' }), /Only a test purchase/);
await assert.rejects(() => call('procurement/test/continue', 'ADMIN', { id }), /test mode is on/, 'never outside test mode, not even the super admin');
assert.equal((await q('get', 'ADMIN', { id })).testSwitch, false);
assert.equal((await q('get', T, { id })).testSwitch, true);
const plan = await call('procurement/test/continue', T, { id });
assert.deepEqual([plan.documents, plan.suppliers, plan.planned], [[id, REQ].sort(), ['Bidder 1'], false]); assert.ok(!isTest(d()), 'looking changes nothing');
await assert.rejects(() => call('procurement/test/continue', T, { id, confirm: true, documents: [id] }), /changed in the meantime/);
await call('procurement/test/continue', T, { id, confirm: true, documents: plan.documents });
assert.ok(isTest(d()) && isTest(req()) && d().testTo === 'TESTER@x.test'); assert.match(req().history.at(-1).action, /test purchase/);
assert.equal((await pub('quote/open', { token: realToken })).code, 404, 'the real supplier is out of the test');
assert.deepEqual(askOf(REQ, req(), [], 'KES').lines, [], 'a test holds no budget');
assert.equal((await pipelineDocs(org)).requirements.length, 0, 'and is no supply');
await assert.rejects(() => call('procurement/test/continue', T, { id }), /already a test/);
await assert.rejects(() => q('closing/now', 'BUYER', { id, confirm: true }), /super admin/, 'nobody else can skip a step of a test');

// ----- Every stage alone: supplier, closing, opening, scoring, sign-off, exception, waiting time -----
for (const v of ['V2', 'V3']) await q('invite', T, { id, vendorId: v });
const sent = mails.length, s = {};
for (const v of ['V1', 'V2', 'V3']) {
    const shown = await q('link/test', T, { id, vendorId: v });
    assert.match(shown.code, /^\d{6}$/); assert.match(shown.url, /#\/supplier-quote\//);
    assert.equal((await pub('quote/load', { token: shown.token, session: '' })).code, 401, 'the link alone opens nothing');
    s[v] = { token: shown.token, session: (await pub('quote/verify', { token: shown.token, code: shown.code })).session };
}
assert.equal(mails.length, sent, 'no email is needed');
assert.equal((await pub('quote/ask', { ...s.V1, text: 'Which fuel must the boiler burn?' })).code, 200);
await q('messages/answer', T, { id, messageId: (await q('messages', T, { id })).messages[0].id, answer: 'Biomass briquettes and diesel.' });
const view = await pub('quote/load', s.V1); assert.equal(view.conduct, null, 'a test signs nothing for the supplier');
const pdf = (name) => ({ name, type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' });
const offer = (price) => ({ ref: 'Q-1', date: day(0).slice(0, 10), validUntil: day(90).slice(0, 10), currency: 'KES', paymentTermsCode: view.paymentTerms?.[0]?.code ?? '', vatIncluded: false, leadTimeDays: 60, warrantyMonths: 12, charges: [], notes: '', accurate: true, keepFiles: [], lines: [{ no: 10, bid: true, unitPrice: price, quantity: 1 }], files: [pdf('price.pdf')],
    technical: { noPrices: true, keepFiles: [], files: [pdf('spec.pdf')], answers: Object.fromEntries(view.rfp.criteria.map((c) => [c.code, `Our full answer for ${c.label}`])) } });
for (const [v, p] of [['V1', 800000], ['V2', 700000], ['V3', 750000]]) { const x = await pub('quote/save', { ...s[v], ...offer(p) }); assert.equal(x.code, 200, JSON.stringify(x)); }
assert.equal(get('supplier_conduct/V1'), undefined);
assert.equal((await q('get', T, { id })).actions.closeNow, true);
await assert.rejects(() => q('opening/confirm', T, { id, confirm: true }), /closing time/);
await q('closing/now', T, { id, confirm: true });
assert.equal((await q('opening/confirm', T, { id, confirm: true })).opened, true, 'one person opens the technical envelopes');
const crit = Object.fromEntries(view.rfp.criteria.map((x) => [x.code, 9]));
await q('rfp/score', T, { id, conflict: 'none', marks: { V1: crit, V2: crit, V3: crit }, notes: { V1: 'Complete and clear', V2: 'Complete and clear', V3: 'Complete and clear' } });
await q('rfp/finish', T, { id, confirm: true });
assert.equal((await q('opening/confirm', T, { id, confirm: true })).opened, true, 'and the prices');
await q('sign', T, { id, conflict: 'declared', note: 'Checking the conflict rule here', confirm: true });
await q('sign', T, { id, conflict: 'none', confirm: true });
let c = await q('get', T, { id }); const best = c.ranking.find((x) => x.rank === 1); assert.ok(best, JSON.stringify(c.ranking.map((x) => x.flags)));
await q('recommend', T, { id, quoteId: best.quoteId, reason: 'The lowest price of three equal offers', shortfallReason: 'Exception to test the approval route here' });
c = await q('get', T, { id });
for (let i = 0; i < 6 && (c = await q('get', T, { id })).can.waiverDecide; i++) await q('waiver/decide', T, { id, action: 'approve', reason: 'Accepted for the test run' });
if (c.actions.notify) await q('award/notify', T, { id, confirm: true });
assert.ok(mails.slice(sent).every((m) => m.to[0] === 'TESTER@x.test'), 'suppliers hear nothing');
const { id: rq } = await call('procurement/requisitions/create', T, { quotationId: id });
const rd = () => get('procurement_requisitions/' + rq), posting = (ls) => ls.map((l, i) => ({ key: String(i + 1), costCenterId: l.costCenterId, glCode: l.glCode }));
await call('procurement/requisitions/confirm', T, { id: rq, acknowledge: true, postingVerified: true, posting: posting(rd().lines) });
const { id: po } = await call('procurement/orders/create', T, { requisitionId: rq, mode: 'new', postingVerified: true, posting: posting(rd().lines) });
assert.ok(isTest(rd()) && isTest(get('procurement_orders/' + po)));
const p = () => get('procurement_orders/' + po), P = (path, body = {}) => call('procurement/orders/' + path, T, { id: po, ...body });
await P('update', { contractRef: 'CTR-1', notes: '' });
await P('validate');
assert.deepEqual((p().validation?.checks ?? []).filter((x) => x.result === 'fail').map((x) => `${x.code}: ${x.detail}`), []);
assert.equal(p().validation.checks.find((x) => x.code === 'approval.interest')?.result, 'info', 'future approver declarations never block validation');
await P('confirm', { acknowledge: true, reason: 'Accepted for the test of the process', postingVerified: true, posting: p().lines.map((l) => ({ key: String(l.no), costCenterId: l.costCenterId, glCode: l.glCode })) });
for (let i = 0; i < 8 && p().status === 'pending_approval'; i++) {
    const current = p();
    await P('approve', { acknowledge: true, responsibilityAcknowledged: true, responsibilityVersion: 1, interest: 'none', approvalOrderId: po, approvalLevel: current.approval.steps.find((s) => s.status === 'pending').level, approvalRev: Number(current.rev) || 0, approvalStartedAt: current.approval.startedAt || '' });
}
assert.ok(p().approval.steps.every((s) => s.interestDeclaration?.uid === T && s.interestDeclaration.value === 'none'), 'test-mode decisions each have an individual declaration');
assert.ok(['open', 'sent'].includes(p().status), p().status); assert.ok(isTest(p()));
assert.equal((await listDocs(r + '/fin_journal')).length, 0, 'nothing reaches the ledger');

// Stock waits for the stores release: only the tester on a test purchase goes on without it.
const stock = { status: 'approved', requesterUid: 'CLERK', history: [], lines: [{ ...line, type: 'material', source: 'warehouse', warehouseId: 'CC01', materialId: 'M1' }] };
assert.ok(storesGate(stock));
assert.deepEqual([flags(ctx(T), stock), flags(ctx('ADMIN'), stock), flags(ctx('ADMIN'), { ...stock, testRecord: true }), flags(ctx(T), { ...stock, testRecord: true })].map((x) => x.acknowledge), [false, false, false, true]);

// ----- What stays real -----
const real = (n, orderStatus, more = {}) => { seed(`${r}/procurement_requirements/REQ00000000${n}`, { number: 'REQ00000000' + n, status: 'acknowledged', requesterUid: 'CLERK', lines: [line], history: [], version: 1 }); if (orderStatus) seed(`${r}/procurement_orders/PO0000009${n}-V1`, { number: `PO0000009${n}-V1`, status: orderStatus, lines: [{ ...line, requirementId: 'REQ00000000' + n }], history: [], ...more }); };
real(5, 'open'); await assert.rejects(() => call('procurement/test/continue', T, { id: 'REQ000000005' }), /already an approved order/);
real(6); seed(`${r}/procurement_quotations/QTN000000096`, { number: 'QTN000000096', status: 'sourcing', requirementId: 'REQ000000006', lines: [line], tender: { noticeId: 'TND_00000001' }, history: [] });
await assert.rejects(() => call('procurement/test/continue', T, { id: 'REQ000000006' }), /published tender/);
// One order holds two requirements: both go together. A cancelled order is left as it is.
real(7, 'cancelled'); real(8, 'draft', { lines: [{ ...line, requirementId: 'REQ000000008' }, { ...line, no: 20, requirementId: 'REQ000000007' }] });
const both = await call('procurement/test/continue', T, { id: 'REQ000000007' }); assert.deepEqual(both.documents, ['PO00000098-V1', 'REQ000000007', 'REQ000000008']);
await call('procurement/test/continue', T, { id: 'REQ000000007', confirm: true, documents: both.documents });
assert.ok(isTest(get('procurement_requirements/REQ000000008')) && !isTest(get('procurement_orders/PO00000097-V1')));

// Project requisitions of one scope can share an order, but cannot be combined with another scope.
const scopeRequest = (number, scope) => {
    const rid = `PRQ${String(number).padStart(9, '0')}`;
    const lines = rd().lines.map((l) => ({ ...l, technical: 'Capacity: 1000 per hour', familyCode: 'FAMILY1', attributes: { capacity: 1000 }, planItem: scope, planLine: `L${number}`, investment: { kind: 'project', id: 'PRJ_2026_000001', package: 'PKG1', lot: number, scope } }));
    seed(`${r}/procurement_requisitions/${rid}`, { ...rd(), number: rid, status: 'confirmed', itemNo: number, orderId: '', orderNumber: '', lines, history: [] });
    return rid;
};
const ra = scopeRequest(80, 'I1'), rb = scopeRequest(81, 'I1'), rc = scopeRequest(82, 'I2');
const creation = (rid, mode, orderId = '') => call('procurement/orders/create', T, { requisitionId: rid, mode, orderId, postingVerified: true, posting: posting(get('procurement_requisitions/' + rid).lines) });
const scopeOrder = (await creation(ra, 'new')).id;
assert.ok((await call('procurement/requisitions/targets', T, { id: rb })).items.some((x) => x.id === scopeOrder));
assert.ok(!(await call('procurement/requisitions/targets', T, { id: rc })).items.some((x) => x.id === scopeOrder));
await assert.rejects(() => creation(rc, 'consolidate', scopeOrder), /does not match/);
await creation(rb, 'consolidate', scopeOrder);
const combined = get('procurement_orders/' + scopeOrder);
assert.equal(combined.lines.length, 2);
assert.deepEqual(combined.lines.map((l) => l.investment.scope), ['I1', 'I1']);
assert.equal(combined.lines[0].attributes.capacity, 1000);
assert.equal(combined.lines[0].technical, 'Capacity: 1000 per hour');
console.log('going on as a test, every stage alone scenario passed');
