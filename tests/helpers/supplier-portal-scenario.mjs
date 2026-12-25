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
import { purchaseRequirementRoutes } from '../../backend/purchaseRequirements.ts';
import { purchaseOrderRoutes } from '../../backend/purchaseOrders.ts';
import { testPurchaseRoutes } from '../../backend/testPurchase.ts';
import { publicTenderRoutes } from '../../backend/publicTenders.ts';
import { supplierPortalRoutes, workOf } from '../../backend/supplierPortal.ts';
import { procurementPolicyRoutes } from '../../backend/procurementPolicy.ts';
import { ADAPTERS } from '../../backend/workflowAdapters.ts';

// Checks set per value in the chart of authority, and the supplier portal: who gets in, what they see, and when it ends.
process.env.RESEND_API_KEY = 'test'; process.env.PO_FROM_EMAIL = 'mems@x.test'; process.env.MEMS_PUBLIC_URL = 'https://mems.test';
const mails = [];
globalThis.fetch = async (_u, init) => { mails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
const org = 'portal', r = 'organizations/' + org, fy = new Date().getUTCFullYear(), day = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
seed(r, { status: 'active', name: 'Buyer company', currencyCode: 'KES', modules: { PRC: true, FIN: true, AST: true, PRJ: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', status: 'active', attributes: {} });
seed('reference/currencies', { items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 100 }] });
for (const n of [1, 2, 3]) seed(`${r}/vendors/V${n}`, { legalName: 'Bidder ' + n, status: 'approved', currencyCode: 'KES', contact: { email: `bid${n}@s.test` } });
seed(r + '/positions/ROL_CLERK', { title: 'Clerk', parentCode: 'ROL_MGR' }); seed(r + '/positions/ROL_MGR', { title: 'Finance manager' });
const ALL = ['PRC.quotes.view', 'PRC.case.view'];
const PERMS = { BUYER: [...ALL, 'PRC.quotes.manage', 'PRC.po.manage'], EVA: [...ALL, 'PRC.quotes.evaluate'], EVB: [...ALL, 'PRC.quotes.evaluate'], EVC: [...ALL, 'PRC.quotes.evaluate'], OPEN1: [...ALL, 'PRC.quotes.open'], OPEN2: [...ALL, 'PRC.quotes.open'], CHECK: [...ALL, 'PRC.quotes.verify'], DESK: ['PRC.vendors.view', 'PRC.vendors.access'], SECOND: ['PRC.vendors.view', 'PRC.vendors.access_approve'], BOTH: ['PRC.vendors.view', 'PRC.vendors.access', 'PRC.vendors.access_approve'], SETUP: ['PRC.setup.view', 'PRC.setup.manage', 'PRC.authority.manage', 'PRC.vendors.manage', 'PRC.vendors.view', 'PRC.case.view'],
    CLERK: ['AST.view', 'AST.value.view', 'AST.value.manage', 'AST.value.approve'], BOSS: ['AST.view', 'AST.value.view', 'AST.value.approve'], TESTER: ['*'], ADMIN: ['*'] };
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [{ type: 'primary', positionCode: u === 'BOSS' ? 'ROL_MGR' : 'ROL_CLERK' }] });
const routes = { ...quotationRoutes, ...supplierQuoteRoutes, ...supplierDeskRoutes, ...supplierConductRoutes, ...rfpRoutes, ...purchaseKindRoutes, ...investmentRoutes, ...setupAssistantRoutes, ...purchaseRequirementRoutes, ...purchaseOrderRoutes, ...testPurchaseRoutes, ...publicTenderRoutes, ...supplierPortalRoutes, ...procurementPolicyRoutes };
const ctx = (uid, body = {}, more = {}) => ({ uid, orgId: org, role: uid === 'ADMIN' || uid === 'TESTER' ? 'org_super_admin' : 'x', testMode: uid === 'TESTER', bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [{ source: 'job', nodeId: 'LE01', permissions: PERMS[uid] }], actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body, ...more });
const call = (path, uid, body) => routes['POST /api/org/' + path][0](ctx(uid, body));
const q = (path, uid, body) => call('procurement/quotes/' + path, uid, body);
const pub = async (path, body) => { const res = await routes['POST /api/supplier/' + path][0]({ event: { headers: {}, requestContext: {} }, body }); return { ...(typeof res.body === 'string' ? JSON.parse(res.body) : res.body), http: res.statusCode }; };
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
const T = 'TESTER', ID = 'QTN000000001';
const close = day(5), item = { ...line, type: 'material', categoryCode: 'SEA', subcategoryCode: 'S1', budget: 60000 };
const invite = (v, more = {}) => ({ vendorId: v, vendorName: 'Bidder ' + v[1], status: 'invited', invitedAt: at, ...more });
const kase = (id, more = {}) => seed(`${r}/procurement_quotations/${id}`, { number: id, requirementId: REQ, requirementTitle: 'Seals', status: 'sourcing', createdBy: 'BUYER', lines: [item], review: { mode: 'direct', closingAt: close, estimateTotal: 60000 }, invites: [invite('V1')], quotes: [], signs: [], rev: 0, version: 1, history: [], rules: { limits: {} }, ...more });

// ----- The chart of authority decides about the document and the second person -----
kase(ID);
const typed = { id: ID, vendorId: 'V1', entryReason: 'The supplier sent it by email', ref: 'K-1', date: day(0).slice(0, 10), validUntil: day(60).slice(0, 10), currency: 'KES', paymentTermsCode: 'PT', leadTimeDays: 5, lines: [{ no: 10, bid: true, unitPrice: 58500, quantity: 1 }], charges: [{ code: 'VAT', basis: 'percent', value: 16 }] };
seed('module_workspaces/PRC/metadata/vendorPaymentTerms', { items: [{ code: 'PT', label: '30 days' }] });
await q('quote/save', 'BUYER', typed);
const quote = async (uid = 'BUYER') => (await q('get', uid, { id: ID })).quotes[0];
assert.deepEqual((await quote()).gaps, ['Verification of the entered figures by a second person'], 'a missing document no longer stops the purchase');
assert.deepEqual([(await quote()).mayVerify, (await quote('CHECK')).mayVerify], [false, true]);
const verify = (uid, more) => q('quote/verify', uid, { id: ID, quoteId: 'Q1', total: 67860, confirm: true, ...more });
await assert.rejects(() => verify('CHECK', {}), /where you saw/i);
await assert.rejects(() => verify('CHECK', { seen: 'Email of the supplier', total: 1 }), /does not match/);
await assert.rejects(() => q('quote/verify', 'ADMIN', { id: ID, quoteId: 'Q1', total: 1, seen: 'Email of the supplier', confirm: true }), /does not match/);
await verify('CHECK', { seen: 'Email of the supplier' });
assert.deepEqual((await quote()).gaps, []); assert.equal(get('procurement_quotations/' + ID).quotes[0].verified.seen, 'Email of the supplier');
const tiers = await call('procurement/authority/tiers', 'SETUP', {}), save = (sourcing, v) => call('procurement/authority/save', 'SETUP', { ...tiers.authority, sourcing, expectedVersion: v, reason: 'Checks for each value band' });
const bands = (f) => tiers.authority.sourcing.map((b, i) => ({ ...b, ...f(i) }));
await assert.rejects(() => save(bands((i) => ({ document: i === 0 })), 0), /cannot have fewer checks/);
await save(bands((i) => ({ document: i >= 1, secondCheck: i >= 2 })), 0);
await q('quote/save', 'BUYER', typed);
assert.deepEqual((await quote()).gaps, ["The vendor's quotation document"], 'this band asks for the document and no second person');
kase(ID, { ...get('procurement_quotations/' + ID), rules: { limits: {}, entities: [{ id: 'LE01', profile: 'public' }] } });
assert.ok((await quote()).gaps.some((g) => /second person/.test(g)), 'a public entity always has the second person');

// ----- Who gets in -----
const A = (path, uid, body) => call('procurement/vendors/access/' + path, uid, body);
const grant = (uid, vendorId, email, more = {}) => A('grant', uid, { vendorId, name: 'Pat Seller', email, confirm: true, ...more });
await assert.rejects(() => grant('DESK', 'V1', 'other@s.test'), /not the address on the supplier record/);
assert.equal((await grant('DESK', 'V1', 'BID1@s.test')).status, 'active');
assert.match(mails.at(-1).html, /#\/supplier-portal\/[a-z0-9]{20}/); assert.equal(mails.at(-1).to[0], 'bid1@s.test');
const portal = mails.at(-1).html.match(/supplier-portal\/([a-z0-9]{20})/)[1];
await assert.rejects(() => grant('DESK', 'V2', 'bid1@s.test', { reason: 'Works for both companies' }), /belongs to another supplier/);
assert.equal((await grant('BOTH', 'V2', 'sales@s.test', { reason: 'Runs the offers of the company' })).status, 'pending');
const people = async (v, uid = 'DESK') => (await A('get', uid, { vendorId: v })).people, wait = (await people('V2'))[0];
await assert.rejects(() => A('decide', 'BOTH', { id: wait.id, approve: true }), /someone else/);
await assert.rejects(() => A('decide', T, { id: 'x', approve: true }), /no access/);
const task = ADAPTERS.find((a) => a.key === 'prc.supplier_access');
const step = await task.stage({ orgId: org, uids: () => [], who: async () => [], holds: async () => true }, wait.id, get('supplier_access/' + wait.id)); assert.match(step.label, /Pat Seller/);
const say = async (path, body) => pub('portal/' + path, { portal, ...body });
let n = mails.length;
assert.deepEqual([(await say('code', { email: 'sales@s.test' })).http, (await say('code', { email: 'nobody@s.test' })).http, mails.length - n], [200, 200, 0], 'nobody learns who has access');
await A('decide', 'SECOND', { id: wait.id, approve: true });

// ----- Signing in -----
const enter = async (email) => { await say('code', { email }); const code = mails.at(-1).html.match(/>(\d{6})</)[1]; const bad = await say('verify', { email, code: code === '000000' ? '111111' : '000000' }); assert.equal(bad.http, 401); const x = await say('verify', { email, code }); assert.equal(x.http, 200, JSON.stringify(x)); return { email, session: x.session }; };
const one = await enter('bid1@s.test'), two = await enter('sales@s.test');
assert.equal((await say('load', { email: 'bid1@s.test', session: two.session })).http, 401, 'a session belongs to one person');
const keys = async (who) => (await say('load', who)).items.map((w) => w.key);
assert.deepEqual(await keys(one), ['conduct|V1'], 'an invitation shows only once it was sent');
await q('link/send', 'BUYER', { id: ID, vendorId: 'V1' }); const mailed = mails.at(-1).html.match(/supplier-quote\/([A-Za-z0-9_-]{43})/)[1];
kase('QTN000000002', { invites: [invite('V2', { linkSentAt: at }), invite('V1', { linkSentAt: at })], testRecord: true, testTo: 't@x.test' });
kase('QTN000000003', { invites: [invite('V2', { linkSentAt: at })], recommendation: { vendorId: 'V3', quoteId: 'Q9' }, status: 'recommended', quotes: [{ id: 'Q1', vendorId: 'V2' }, { id: 'Q9', vendorId: 'V3', total: 5 }] });
seed(`${r}/procurement_orders/PO00000001-V1`, { number: 'PO00000001-V1', status: 'sent', sentAt: at, vendorId: 'V2', vendorName: 'Bidder 2', currency: 'KES', total: 500, lines: [{ ...item, itemName: 'Seal', quantity: 2 }], history: [], version: 1 });
seed(`${r}/procurement_orders/PO00000002-V1`, { number: 'PO00000002-V1', status: 'open', vendorId: 'V2', currency: 'KES', total: 500, lines: [item], history: [], version: 1 });
seed(`${r}/ap_invoices/INV_00000001`, { vendorId: 'V2', status: 'posted', supplierInvoiceNo: 'S-77', total: 500, currency: 'KES', dueDate: day(9).slice(0, 10), createdAt: at });
assert.ok((await keys(one)).includes('quote|' + ID)); assert.ok(!(await keys(one)).includes('quote|QTN000000002'), 'test purchases stay out of a real sign-in');
const seen = await say('load', two), text = JSON.stringify(seen);
assert.deepEqual(seen.items.map((w) => w.key).sort(), ['conduct|V2', 'invoice|INV_00000001', 'order|PO00000001', 'quote|QTN000000003'], 'only its own, and only what was sent');
assert.equal(seen.items.find((w) => w.kind === 'quote').status, 'Being evaluated', 'the choice stays inside until it is announced');
assert.ok(!/Bidder 1|Bidder 3|budget|60000|V3/i.test(text), 'nothing about others or the budget');

// ----- Every engagement has its own code -----
assert.equal((await say('open', { ...two, key: 'quote|' + ID })).http, 404, 'not its invitation');
n = mails.length;
const go = await say('open', { ...one, key: 'quote|' + ID }); assert.deepEqual([go.http, go.session, go.code, mails.length - n], [200, '', '', 1]);
assert.equal((await pub('quote/load', { token: go.token, session: '' })).http, 401);
const its = mails.at(-1).html.match(/>(\d{6})</)[1], inside = await pub('quote/verify', { token: go.token, code: its });
assert.equal((await pub('quote/load', { token: go.token, session: inside.session })).http, 200);
assert.equal((await pub('quote/open', { token: mailed })).http, 200, 'the link from the email keeps working');
const again = await say('open', { ...one, key: 'quote|' + ID }); assert.ok(again.session, 'known in this session, so no second code'); assert.equal(mails.length - n, 1);
assert.equal((await pub('quote/load', { token: again.token, session: again.session })).http, 200);
assert.equal((await pub('quote/open', { token: go.token })).http, 404, 'and only one page at a time');
const ord = await say('open', { ...two, key: 'order|PO00000001' }), oc = mails.at(-1).html.match(/>(\d{6})</)[1]; assert.equal(ord.page, 'supplier');
const os = await pub('desk/verify', { token: ord.token, code: oc }); assert.equal((await pub('desk/load', { token: ord.token, session: os.session })).order.id, 'PO00000001-V1');
assert.equal((await pub('desk/answer', { token: ord.token, session: os.session, action: 'confirm', version: 'PO00000001-V1', name: 'Pat Seller', confirm: true })).http, 200);
assert.equal((await say('load', two)).items.find((w) => w.kind === 'order').status, 'Confirmed');

// ----- Performance, settings and the end of access -----
const perf = await say('performance', two); assert.equal(perf.http, 200); assert.ok(Array.isArray(perf.score.kpis)); assert.equal(perf.trend.length, 6);
await A('settings', 'SETUP', { open: true, performance: false, expectedVersion: 0 }); assert.equal((await say('performance', two)).http, 403);
await A('set', 'DESK', { id: (await people('V1'))[0].id, action: 'suspend', reason: 'Left the company last week' });
assert.equal((await say('load', one)).http, 401); assert.equal((await pub('quote/load', { token: again.token, session: again.session })).http, 404, 'open pages end at once');
await A('settings', 'SETUP', { open: false, performance: true, expectedVersion: 1 }); assert.equal((await say('load', two)).http, 401); assert.equal((await pub('desk/load', { token: ord.token, session: os.session })).http, 404);
await A('settings', 'SETUP', { open: true, performance: true, expectedVersion: 2 });
assert.equal((await say('signout', two)).http, 200); assert.equal((await say('load', two)).http, 401); assert.equal((await pub('desk/open', { token: ord.token })).http, 404);

// ----- The super admin plays the supplier -----
await assert.rejects(() => A('test', 'ADMIN', { vendorId: 'V2' }), /test mode/);
const play = await A('test', T, { vendorId: 'V2' }); n = mails.length;
assert.equal((await say('code', { email: play.email })).http, 200); assert.equal(mails.length, n);
const tp = { email: play.email, session: (await say('verify', { email: play.email, code: play.code })).session };
assert.deepEqual(await keys(tp), ['quote|QTN000000002'], 'test purchases only');
const to = await say('open', { ...tp, key: 'quote|QTN000000002' }); assert.match(to.code, /^\d{6}$/); assert.equal(mails.length, n, 'the code shows on screen');
assert.equal((await pub('quote/verify', { token: to.token, code: to.code })).http, 200);
assert.ok(!(await people('V2')).some((p) => p.email.startsWith("test.")), 'the test sign-in is not a person of the supplier');
assert.equal((await listDocs(r + '/supplier_access')).filter((a) => JSON.stringify(a.data).match(/\b\d{6}\b/)).length, 0, 'no code is stored in the clear');
void workOf;
console.log('supplier portal scenario passed');
