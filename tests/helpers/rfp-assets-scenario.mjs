import assert from 'node:assert/strict';
import { seed, seedConduct, snapshot, listDocs } from './maintenance-fixture.ts';
import { quotationRoutes } from '../../backend/quotations.ts';
import { supplierQuoteRoutes } from '../../backend/supplierQuote.ts';
import { supplierDeskRoutes } from '../../backend/supplierDesk.ts';
import { supplierConductRoutes } from '../../backend/supplierConduct.ts';
import { rfpRoutes } from '../../backend/rfp.ts';
import { purchaseKindRoutes } from '../../backend/purchaseKinds.ts';
import { investmentRoutes, raiseForInvestment, boughtFor } from '../../backend/investmentPurchases.ts';
import { setupAssistantRoutes, fitting } from '../../backend/setupAssistant.ts';
import { purchaseRequirementRoutes } from '../../backend/purchaseRequirements.ts';
import { contractFromOrder } from '../../backend/prj.ts';
import { readEu } from '../../backend/screeningLists.ts';
import { isTest, testMark } from '../../backend/testRecords.ts';
import { post } from '../../backend/finCore.ts';

// Full proposals in two envelopes, procurement types, investments from approval to fixed assets, test purchases, setup.
process.env.RESEND_API_KEY = 'test'; process.env.PO_FROM_EMAIL = 'mems@x.test'; process.env.MEMS_PUBLIC_URL = 'https://mems.test';
const mails = [];
globalThis.fetch = async (_u, init) => { mails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
const org = 'rfp', r = 'organizations/' + org, fy = new Date().getUTCFullYear(), day = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
seed(r, { status: 'active', name: 'Buyer company', currencyCode: 'KES', modules: { PRC: true, FIN: true, AST: true, PRJ: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', status: 'active', attributes: {} });
seed('reference/currencies', { items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 100 }] });
for (const n of [1, 2, 3]) seed(`${r}/vendors/V${n}`, { legalName: 'Bidder ' + n, status: 'approved', currencyCode: 'KES', contact: { email: `bid${n}@s.test` } });
seedConduct(org, 'V1', 'V2', 'V3');
seed(r + '/positions/ROL_CLERK', { title: 'Clerk', parentCode: 'ROL_MGR' }); seed(r + '/positions/ROL_MGR', { title: 'Finance manager' });
const ALL = ['PRC.quotes.view', 'PRC.case.view'];
const PERMS = { BUYER: [...ALL, 'PRC.quotes.manage', 'PRC.po.manage'], EVA: [...ALL, 'PRC.quotes.evaluate'], EVB: [...ALL, 'PRC.quotes.evaluate'], EVC: [...ALL, 'PRC.quotes.evaluate'], OPEN1: [...ALL, 'PRC.quotes.open'], OPEN2: [...ALL, 'PRC.quotes.open'], SETUP: ['PRC.setup.view', 'PRC.setup.manage', 'PRC.authority.manage', 'PRC.vendors.manage', 'PRC.vendors.view', 'PRC.case.view'],
    CLERK: ['AST.view', 'AST.value.view', 'AST.value.manage', 'AST.value.approve'], BOSS: ['AST.view', 'AST.value.view', 'AST.value.approve'], TESTER: ['*'], ADMIN: ['*'] };
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [{ type: 'primary', positionCode: u === 'BOSS' ? 'ROL_MGR' : 'ROL_CLERK' }] });
const routes = { ...quotationRoutes, ...supplierQuoteRoutes, ...supplierDeskRoutes, ...supplierConductRoutes, ...rfpRoutes, ...purchaseKindRoutes, ...investmentRoutes, ...setupAssistantRoutes, ...purchaseRequirementRoutes };
const ctx = (uid, body = {}, more = {}) => ({ uid, orgId: org, role: uid === 'ADMIN' || uid === 'TESTER' ? 'org_super_admin' : 'x', testMode: uid === 'TESTER', bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [{ source: 'job', nodeId: 'LE01', permissions: PERMS[uid] }], actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body, ...more });
const call = (path, uid, body) => routes['POST /api/org/' + path][0](ctx(uid, body));
const q = (path, uid, body) => call('procurement/quotes/' + path, uid, body);
const pub = async (path, body) => { const res = await routes['POST /api/supplier/' + path][0]({ event: { headers: {}, requestContext: {} }, body }); return { code: res.statusCode, ...(typeof res.body === 'string' ? JSON.parse(res.body) : res.body) }; };
const get = (p) => snapshot(r + '/' + p)?.data;

// ----- When the full process is needed -----
const line = { no: 10, type: 'asset', categoryCode: 'PLT', categoryName: 'Plant', itemName: 'Boiler', requirement: 'Steam boiler', quantity: 1, unit: 'EA', costCenterId: 'CC01', budget: 900000 };
const kase = (id, more = {}) => seed(`${r}/procurement_quotations/${id}`, { number: id, status: 'reviewing', requirementId: 'REQ_' + id, requirementTitle: 'Boiler', createdBy: 'BUYER', lines: [line], invites: [], quotes: [], signs: [], history: [], quoteSeq: 0, rev: 0, ...more });
const id = 'QTN000000001', d = () => get('procurement_quotations/' + id), close = day(20), review = { id, note: 'Known market', estimateTotal: 900000, closingDate: close.slice(0, 10), closingAt: close };
kase(id);
const rules = await call('procurement/rfp/rules/get', 'SETUP');
await assert.rejects(() => call('procurement/rfp/rules/save', 'SETUP', { rules: { ...rules.base, criteria: rules.base.criteria.slice(1) }, expectedVersion: 0, reason: 'Try a wrong total here' }), /add up to/);
await call('procurement/rfp/rules/save', 'SETUP', { legalEntityId: 'LE01', rules: { ...rules.base, fromValue: 0, categories: ['asset|PLT'], techWeight: 60, passMark: 70, questionDays: 3 }, expectedVersion: 0, reason: 'Plant always needs a proposal' });
await assert.rejects(() => q('review', 'BUYER', { ...review, mode: 'rfq' }), /full proposal process/, 'the buyer cannot step around the rule');
await q('review', 'BUYER', { ...review, mode: 'rfp' });
assert.equal(d().review.sealed, true); assert.deepEqual(d().rfp.why, ['Plant always needs it']);
for (const v of ['V1', 'V2', 'V3']) { await q('invite', 'BUYER', { id, vendorId: v }); }
const token = {}, session = {};
for (const v of ['V1', 'V2', 'V3']) { await q('link/send', 'BUYER', { id, vendorId: v }); assert.equal(mails.at(-1).to[0], `bid${v[1]}@s.test`); token[v] = mails.at(-1).html.match(/supplier-quote\/([A-Za-z0-9_-]{43})/)[1]; }
const signIn = async (v) => { await pub('quote/code', { token: token[v] }); session[v] = (await pub('quote/verify', { token: token[v], code: mails.at(-1).html.match(/>(\d{6})</)[1] })).session; };
for (const v of ['V1', 'V2', 'V3']) await signIn(v);
const t = (v, body = {}) => ({ token: token[v], session: session[v], ...body });

// ----- Questions: one answer for everyone, nobody learns who asked -----
assert.equal((await pub('quote/ask', t('V1', { text: 'Which fuel must the boiler burn?' }))).code, 200);
assert.equal(d().openQuestions, 1);
const seen = await q('messages', 'BUYER', { id });
assert.ok(!JSON.stringify(seen).includes('V1') && !JSON.stringify(seen).includes('Bidder 1'), 'the buyer is not told who asked');
assert.equal((await pub('quote/load', t('V2'))).messages.length, 0, 'others see a question once it is answered');
await q('messages/answer', 'BUYER', { id, messageId: seen.messages[0].id, answer: 'Biomass briquettes and diesel.' });
assert.equal((await pub('quote/load', t('V2'))).messages[0].answer, 'Biomass briquettes and diesel.'); assert.equal(d().openQuestions, 0);

// ----- Two envelopes -----
const today = day(0).slice(0, 10), later = day(90).slice(0, 10), view = await pub('quote/load', t('V1'));
const offer = (price, words) => ({ ref: 'Q-1', date: today, validUntil: later, currency: 'KES', paymentTermsCode: view.paymentTerms?.[0]?.code ?? '', vatIncluded: false, leadTimeDays: 60, warrantyMonths: 12, charges: [], notes: '', accurate: true, keepFiles: [], lines: [{ no: 10, bid: true, unitPrice: price, quantity: 1 }],
    files: [{ name: 'price.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' }], technical: { noPrices: true, keepFiles: [], files: [{ name: 'spec.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' }], answers: Object.fromEntries(view.rfp.criteria.map((c) => [c.code, `${words} for ${c.label}`])) } });
assert.match((await pub('quote/save', t('V1', { ...offer(800111, 'Our full answer'), technical: {} }))).error, /mentions no price/);
for (const [v, p] of [['V1', 800111], ['V2', 700222], ['V3', 500333]]) { const s = await pub('quote/save', t(v, offer(p, 'Our full answer of ' + v))); assert.equal(s.code, 200, JSON.stringify(s)); }
const hidden = async () => JSON.stringify([d(), await listDocs(`${r}/procurement_quotations/${id}/sealed`), await listDocs(`${r}/procurement_quotations/${id}/technical`), await listDocs(`${r}/procurement_quotations/${id}/files`), await q('get', 'BUYER', { id })]);
let all = await hidden(); assert.ok(!/800111|700222|500333|Our full answer/.test(all), 'both envelopes are unreadable before closing');
seed(`${r}/procurement_quotations/${id}`, { ...d(), review: { ...d().review, closingAt: day(-0.01) } });
await q('opening/confirm', 'OPEN1', { id, confirm: true }); await q('opening/confirm', 'OPEN2', { id, confirm: true });
all = await hidden(); assert.ok(/Our full answer of V3/.test(all) && !/800111|700222|500333/.test(all), 'the technical envelope opens alone');
await assert.rejects(() => q('opening/confirm', 'OPEN1', { id, confirm: true }), /until the technical offers are scored/);
// A private clarification after closing, through the same link.
await q('messages/send', 'BUYER', { id, kind: 'clarification', vendorId: 'V2', text: 'Is the feed pump part of your scope?' });
assert.equal((await pub('quote/open', { token: token.V2 })).clarify, true); assert.equal((await pub('quote/code', { token: token.V1 })).code, 409, 'the others stay out');
const mine = (await pub('quote/load', t('V2'))).messages.find((m) => m.kind === 'clarification');
assert.equal((await pub('quote/load', t('V1'))).messages.some((m) => m.kind === 'clarification'), false);
assert.equal((await pub('quote/reply', t('V2', { messageId: mine.id, answer: 'Yes, one feed pump is part of it.' }))).code, 200);
assert.equal((await pub('quote/save', t('V2', offer(1, 'late')))).code, 409, 'the offer itself cannot change');
const marks = (a, b, c) => Object.fromEntries([['V1', a], ['V2', b], ['V3', c]].map(([v, n]) => [v, Object.fromEntries(view.rfp.criteria.map((x) => [x.code, n]))])), notes = { V1: 'Complete and clear', V2: 'Good, small gaps', V3: 'Method is missing' };
await assert.rejects(() => q('rfp/score', 'BUYER', { id, conflict: 'none', marks: marks(9, 9, 9), notes }), /permission|run this purchase/);
await assert.rejects(() => q('rfp/finish', 'BUYER', { id, confirm: true }), /3 evaluators/);
await q('rfp/score', 'EVA', { id, conflict: 'none', marks: marks(9, 8, 4), notes });
assert.equal((await q('get', 'EVB', { id })).rfp.scores.length, 0, 'no one sees the marks of another evaluator');
await q('rfp/score', 'EVB', { id, conflict: 'none', marks: marks(9, 7, 5), notes });
await q('rfp/score', 'EVC', { id, conflict: 'none', marks: marks(9, 7.5, 4.5), notes });
await q('rfp/finish', 'BUYER', { id, confirm: true });
assert.deepEqual(d().rfp.results.map((x) => [x.vendorId, x.score, x.passed]), [['V1', 90, true], ['V2', 75, true], ['V3', 45, false]]);
await assert.rejects(() => q('rfp/score', 'EVA', { id, conflict: 'none', marks: marks(1, 1, 1), notes }), /before the prices/);
await q('opening/confirm', 'OPEN1', { id, confirm: true }); await q('opening/confirm', 'OPEN2', { id, confirm: true });
all = await hidden(); assert.ok(/800111/.test(all) && /700222/.test(all) && !/500333/.test(all), 'the price of a failed offer is never opened, not even the lowest one');
assert.deepEqual(d().rfp.unopened.map((x) => x.vendorId), ['V3']);
const rank = (await q('get', 'BUYER', { id })).ranking;
assert.deepEqual(rank.map((x) => [x.vendorId, x.score]).sort(), [['V1', 89], ['V2', 85]], '60% technical and 40% price, nothing else');

// ----- Procurement types -----
const types = await call('procurement/types/get', 'SETUP');
await assert.rejects(() => call('procurement/types/save', 'SETUP', { types: types.types.map((x) => (x.code === 'STOCK' ? { ...x, sources: [] } : x)), expectedVersion: 0, reason: 'Leave a source without type' }), /exactly one active type/);
await assert.rejects(() => call('procurement/types/save', 'SETUP', { types: types.types.filter((x) => x.code !== 'STOCK').map((x) => (x.code === 'DEMAND' ? { ...x, sources: ['demand', 'replenishment'] } : x)), expectedVersion: 0, reason: 'Remove a used type here' }), /Switch off/);
await call('procurement/types/save', 'SETUP', { types: types.types.map((x) => (x.code === 'DEMAND' ? { ...x, label: 'Unplanned' } : x)), expectedVersion: 0, reason: 'Our own word for it' });
const { stampOf, withKinds } = await import('../../backend/purchaseKinds.ts'), { classOf } = await import('../../src/shared/purchaseKinds.ts');
assert.equal((await stampOf(org, { source: 'mrp' }, 'rfq')).buyTypeCode, 'PLANNED'); assert.equal((await stampOf(org, { source: 'warehouse' })).buyTypeLabel, 'Unplanned');
seed(r + '/procurement_requirements/REQ_M', { status: 'approved', source: 'maintenance', lines: [] });
const old = { id: 'x', data: { lines: [{ no: 1, requirementId: 'REQ_M' }] } };
assert.equal(classOf((await withKinds(org, [old]))[0].data).typeLabel, 'Maintenance and repair', 'an order made before gets its type from its requirement');
assert.equal(classOf({ lines: [{ buySource: 'mrp', buyTypeCode: 'A', buyTypeLabel: 'A' }, { buySource: 'demand', buyTypeCode: 'B', buyTypeLabel: 'B' }] }).typeLabel, 'Mixed');

// ----- An approved investment buys, is received, registered and capitalized -----
const rid = await raiseForInvestment(ctx('ADMIN'), { kind: 'asset', id: 'IDEA_2026_000001', name: 'New boiler' }, [{ ...line, budget: 1000 }], snapshot('users/CLERK'), { uid: 'BOSS', name: 'Boss' });
assert.deepEqual([get('procurement_requirements/' + rid).status, get('procurement_requirements/' + rid).source, isTest(get('procurement_requirements/' + rid))], ['approved', 'asset', false]);
const acct = (code, statement) => seed(`${r}/fin_accounts/LE01__${code}`, { leId: 'LE01', code, name: code, statement, status: 'active', postable: true });
for (const c of ['1500', '1590', '2150']) acct(c, 'BS');
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', version: 'fixture-v1', loadedAt: 'fixture', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(['1500', '1590', '2150'].map((code) => ({ code, name: code, postingMode: 'posting', normalBalance: 'debit' }))) });
seed(r + '/fin_cc/CC01', { leId: 'LE01', status: 'open', glConfigured: true, allowedGl: ['1500', '1590', '2150'], budgetGl: [], version: 1 });
seed(r + '/fin_entities/LE01', { status: 'active', functionalCurrency: 'KES' });
seed(`${r}/fin_years/LE01_${fy}`, { leId: 'LE01', fy, label: 'FY' + fy, start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'active', periods: [{ no: 1, name: 'Year', start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'open' }] });
seed(r + '/fin_mapping/LE01', { roles: { ASSET_CLEARING: '1590', GRIR: '2150', FIXED_ASSET: '1500' }, version: 1 });
const order = (n, more = {}) => ({ number: n, status: 'partial', vendorId: 'V1', vendorName: 'Bidder 1', currency: 'KES', total: 1000, grandTotal: 1000, baseTotal: 1000, poType: 'asset', lines: [{ ...line, quantity: 2, netUnitPrice: 500, total: 1000, receivedQty: 2, requirementId: rid }], deliveries: [{ id: n + '_D1', recNo: 'REC1', status: 'posted', date: today, lines: [{ no: 10, qty: 2 }], posted: [{ no: 10, leId: 'LE01', qty: 2, value: 1050 }], rates: { LE01: 1 } }], ...more });
seed(r + '/procurement_orders/PO00000001-V1', order('PO00000001-V1'));
const b = await boughtFor(org, 'asset', 'IDEA_2026_000001');
assert.deepEqual([b.orders.length, b.committed, b.received, b.receipts, b.registered], [1, 1000, 1000, 2, 0]);
const rec = 'PO00000001__REC1__10', cap = { id: rec, inService: today, life: 10, residualPct: 0, method: 'straight_line', note: 'Used for more than one year in production' };
await assert.rejects(() => call('ast/received/capitalize', 'CLERK', cap), /Register every unit/);
seed(r + '/asset_receipts/' + rec, { tags: [{ tag: 'AST-000001', name: 'Boiler 1' }, { tag: 'AST-000002', name: 'Boiler 2' }] });
seed(r + '/assets/AST-000001', { status: 'active', nodeId: 'CC01' }); seed(r + '/assets/AST-000002', { status: 'draft', nodeId: 'CC01' });
await assert.rejects(() => call('ast/received/capitalize', 'CLERK', cap), /approved and validated/);
seed(r + '/assets/AST-000002', { status: 'active', nodeId: 'CC01' });
await call('ast/received/capitalize', 'CLERK', cap);
await assert.rejects(() => call('ast/received/decide', 'CLERK', { id: rec, action: 'approve', confirm: true }), /someone else/);
assert.equal((await call('ast/received/decide', 'BOSS', { id: rec, action: 'approve', confirm: true })).posted, true);
const j = (await listDocs(r + '/fin_journal')).map((x) => x.data).find((x) => x.type === 'AST_CAPITALIZE');
assert.equal(j.lines.map((l) => `${l.side}${l.glCode}:${l.amount}`).sort().join(' '), 'C1590:1050 D1500:1050', 'exactly what the receipt posted leaves the clearing account');
const basis = (await listDocs(r + '/ast_records')).map((x) => x.data);
assert.deepEqual(basis.map((x) => [x.assetTag, x.data.cost, x.status]).sort(), [['AST-000001', 525, 'approved'], ['AST-000002', 525, 'approved']]);
await assert.rejects(() => call('ast/received/capitalize', 'CLERK', cap), /already prepared/);

// ----- A project gets its contract from the approved order, once -----
const inv = { kind: 'project', id: 'PRJ_2026_000001', name: 'Boiler house works', wbs: '1', form: 'PCF-001', method: 'PPM-001', completion: later };
seed(r + '/prj_projects/PRJ_2026_000001', { status: 'active', nodeId: 'CC01', budget: { base: 5000 } });
seed(r + '/procurement_orders/PO00000002-V1', order('PO00000002-V1', { status: 'open', deliveries: [], lines: [{ ...line, type: 'service', total: 1000, investment: inv }] }));
await contractFromOrder(ctx('ADMIN'), 'PO00000002-V1'); await contractFromOrder(ctx('ADMIN'), 'PO00000002-V1');
const contracts = (await listDocs(r + '/prj_entries')).map((x) => x.data);
assert.deepEqual(contracts.map((x) => [x.type, x.status, x.data.vendor, x.data.sum, x.data.order]), [['contract', 'active', 'V1', 1000, 'PO00000002']]);

// ----- Test purchases never touch anything real; real purchases cannot be skipped -----
const mark = testMark(ctx('TESTER'), true); assert.deepEqual(mark, { testRecord: true, testTo: 'TESTER@x.test' });
assert.throws(() => testMark(ctx('TESTER', {}, { bypassed: ['x'] }), false, { status: 'draft' }), /real purchase/);
assert.deepEqual(testMark(ctx('TESTER'), true, { status: 'draft' }), {}, 'working on a real purchase without skipping anything leaves it real');
assert.throws(() => testMark(ctx('ADMIN'), true, { testRecord: true }, { status: 'x' }), /cannot be combined/);
kase('QTN000000009', { ...mark, status: 'sourcing', review: { closingAt: day(5), mode: 'rfq' }, invites: [{ vendorId: 'V1', vendorName: 'Bidder 1' }] });
await q('link/send', 'BUYER', { id: 'QTN000000009', vendorId: 'V1' });
assert.equal(mails.at(-1).to[0], 'TESTER@x.test', 'the supplier gets nothing'); assert.match(mails.at(-1).subject, /^\[TEST\]/);
const before = (await listDocs(r + '/fin_journal')).length;
assert.match((await post(ctx('ADMIN', {}, { testRecord: true }), { leId: 'LE01', type: 'AP_PAYMENT', docCurrency: 'KES', fxRate: 1, lines: [], narrative: '', source: {}, sourceKey: 'k' })).id, /^TEST-/);
assert.equal((await listDocs(r + '/fin_journal')).length, before);

seed(r + '/procurement_requirements/REQ_T', { ...get('procurement_requirements/' + rid), ...mark });
seed(r + '/procurement_orders/PO00000003-V1', order('PO00000003-V1', { ...mark, lines: [{ ...line, quantity: 2, netUnitPrice: 500, total: 1000, receivedQty: 2, requirementId: 'REQ_T', investment: inv }] }));
await assert.rejects(() => call('ast/received/register', 'ADMIN', { id: 'PO00000003__REC1__10', count: 1 }), /test purchase/);
await assert.rejects(() => call('ast/received/capitalize', 'CLERK', { ...cap, id: 'PO00000003__REC1__10' }), /test purchase/);
await contractFromOrder(ctx('ADMIN'), 'PO00000003-V1');
assert.equal((await listDocs(r + '/prj_entries')).length, 1, 'no contract from a test order'); assert.equal((await boughtFor(org, 'asset', 'IDEA_2026_000001')).committed, 1000, 'no cost either');

// ----- Setup assistant -----
seed(r + '/roles/role_buy', { name: 'Buyer', permissions: ['PRC.quotes.manage'] });
const pos = [{ doc: { id: 'P1' }, title: 'Procurement manager', roles: ['role_buy'], perms: ['PRC.quotes.manage'], people: ['u1'] }, { doc: { id: 'P2' }, title: 'Legal officer', roles: [], perms: [], people: ['u2'] }, { doc: { id: 'P3' }, title: 'Compliance officer', roles: [], perms: [], people: ['u3'] }];
assert.deepEqual(fitting(['PRC.complaint.decide'], /legal|compliance/i, pos, new Map([['u3', ['PRC.quotes.evaluate']]])).map((x) => x.code), ['P2'], 'no suggestion breaks the separation of duties, not even through another role of the same person');
const s = await call('procurement/assistant', 'SETUP');
assert.deepEqual([s.unsigned.length, s.owners.length, s.ledger[0].missing.length], [0, 3, 3]);
await call('procurement/assistant/suppliers', 'SETUP', { confirm: true, vendorIds: ['V3'] });
const desk = mails.at(-1).html.match(/supplier\/([A-Za-z0-9_-]{43})/)[1];
await pub('desk/code', { token: desk });
const ds = (await pub('desk/verify', { token: desk, code: mails.at(-1).html.match(/>(\d{6})</)[1] })).session;
assert.equal((await pub('desk/load', { token: desk, session: ds })).conduct.needOwners, true);
const own = { token: desk, session: ds, action: 'owners', name: 'Ann Seller', confirm: true, owners: [{ name: 'Ann Seller', role: 'owner', kind: 'person', country: '', share: '80' }] };
assert.match((await pub('desk/answer', own)).error, /complete/);
assert.equal((await pub('desk/answer', { ...own, ownersComplete: true })).code, 200);
assert.equal(get('vendors/V3').owners, undefined, 'a declaration changes nothing until a person accepts it');
await call('procurement/conduct/owners', 'SETUP', { vendorId: 'V3', confirm: true });
assert.deepEqual([get('vendors/V3').owners[0].name, get('vendors/V3').ownersComplete], ['Ann Seller', true]);

// ----- The evidence counts these records, and no test purchase -----
const { evidence } = await import('../../backend/procurementCompliance.ts');
const ev = await evidence(org);
assert.equal(ev.assets.text, '2 of 2 units received have an asset record, 2 are in fixed assets'); assert.equal(ev.proposals.text, '1 full proposal(s), 1 scored before the prices');
assert.match(ev.types.text, /^All 2 orders in force have a type/);

// ----- The EU file is read in pieces -----
async function* parts() { const x = '<export><sanctionEntity euReferenceNumber="EU.1" logicalId="1"><regulation programme="ABC"></regulation><subjectType code="person"/><nameAlias wholeName="Jos&#233; Example" x="1"/></sanctionEntity><sanctionEntity logicalId="2"><subjectType code="enterprise"/><nameAlias wholeName="Fictive &amp; Sons"/></sanctionEntity></export>'; for (let i = 0; i < x.length; i += 7) yield x.slice(i, i + 7); }
assert.deepEqual(await readEu(parts()), [['EU.1', 'P', ['José Example'], 'ABC'], ['2', 'C', ['Fictive & Sons'], '']]);
console.log('proposals, types, investments, test purchases and setup scenario passed');
