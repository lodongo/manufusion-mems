import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { quotationRoutes } from '../../backend/quotations.ts';
import { supplierQuoteRoutes, seal, unseal } from '../../backend/supplierQuote.ts';
import { getAuthority } from '../../backend/procurementPolicy.ts';

// Suppliers quote through a secure link; prices above the set value stay encrypted until two people open them.
process.env.RESEND_API_KEY = 'test'; process.env.PO_FROM_EMAIL = 'mems@x.test'; process.env.MEMS_PUBLIC_URL = 'https://mems.test';
const mails = [];
globalThis.fetch = async (url, init) => { assert.equal(String(url), 'https://api.resend.com/emails'); mails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
const org = 'seal', r = 'organizations/' + org;
seed(r, { status: 'active', name: 'Buyer company', currencyCode: 'KES', modules: { PRC: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', attributes: {} });
seed('reference/currencies', { items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 100 }, { code: 'USD', name: 'US dollar', unitsPerUsd: 1 }] });
for (const n of [1, 2, 3]) seed(r + '/vendors/V' + n, { legalName: 'Supplier ' + n, status: 'approved', currencyCode: 'KES', contact: { email: `sales${n}@s.test` } });
const meta = (key, items) => seed('reference/' + key, { items });
void meta;
const line = { no: 10, type: 'material', categoryCode: 'MEC', itemName: 'Pump', requirement: 'Pump', quantity: 2, unit: 'EA', costCenterId: 'CC01', budget: 400000 };
const newCase = (id, lines = [line]) => seed(r + '/procurement_quotations/' + id, { number: id, status: 'reviewing', requirementId: 'R' + id, requirementTitle: 'Pumps', createdBy: 'BUYER', lines, invites: [], quotes: [], signs: [], history: [], quoteSeq: 0, rev: 0 });
newCase('QTN000000001');
const PERMS = { BUYER: ['PRC.quotes.view', 'PRC.quotes.manage'], OPEN1: ['PRC.quotes.open', 'PRC.quotes.view'], OPEN2: ['PRC.quotes.open'], CHECK: ['PRC.quotes.verify'] };
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [] });
const ctx = (uid, body) => ({ uid, orgId: org, role: 'x', testMode: false, org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [], actor: { uid, email: '', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body });
const all = { ...quotationRoutes, ...supplierQuoteRoutes };
const call = (path, uid, body) => all['POST /api/org/procurement/quotes/' + path][0](ctx(uid, body));
const supplier = async (path, body) => { const res = await all['POST /api/supplier/quote/' + path][0]({ event: { headers: {}, requestContext: {}, headers2: 0 }, body }); const out = typeof res.body === 'string' ? JSON.parse(res.body) : res.body; return { code: res.statusCode, ...out }; };
const id = 'QTN000000001', kase = () => snapshot(r + '/procurement_quotations/' + id).data;

// Above the set value the prices are sealed and a closing time is needed.
assert.ok(800000 >= (await getAuthority(org)).controls.sealedFrom);
const method = 'rft';
await assert.rejects(() => call('review', 'BUYER', { id, mode: method, note: 'Three known suppliers', estimateTotal: 800000 }), /sealed.*closing/i);
const closingAt = new Date(Date.now() + 3_600_000).toISOString();
await call('review', 'BUYER', { id, mode: method, note: 'Three known suppliers', estimateTotal: 800000, closingDate: closingAt.slice(0, 10), closingAt });
assert.equal(kase().review.sealed, true);
for (const v of ['V1', 'V2', 'V3']) await call('invite', 'BUYER', { id, vendorId: v });
await assert.rejects(() => call('quote/save', 'BUYER', { id, vendorId: 'V1', lines: [] }), /sealed/);

const tokens = {};
for (const v of ['V1', 'V2', 'V3']) { await call('link/send', 'BUYER', { id, vendorId: v }); tokens[v] = mails.at(-1).html.match(/supplier-quote\/([A-Za-z0-9_-]{43})/)[1]; }
assert.ok(!JSON.stringify(await listDocs('supplier_quote_links')).includes(tokens.V1), 'the token itself is never stored');
const first = await supplier('open', { token: tokens.V1 });
assert.equal(first.supplier, 'Supplier 1'); assert.match(first.email, /•••@s\.test/);
assert.equal((await supplier('open', { token: 'x'.repeat(43) })).code, 404);
const signIn = async (v) => { await supplier('code', { token: tokens[v] }); const code = mails.at(-1).html.match(/>(\d{6})</)[1]; assert.equal((await supplier('verify', { token: tokens[v], code: code === '000000' ? '111111' : '000000' })).code, 401); return (await supplier('verify', { token: tokens[v], code })).session; };
const s1 = await signIn('V1'), s2 = await signIn('V2');
assert.equal((await supplier('load', { token: tokens.V1, session: s2 })).code, 401, 'a session belongs to one link');
const view = await supplier('load', { token: tokens.V1, session: s1 });
assert.ok(!JSON.stringify(view).includes('400000') && !JSON.stringify(view).includes('Supplier 2'), 'budgets and other suppliers stay hidden');
const today = new Date().toISOString().slice(0, 10), later = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
const quote = (price) => ({ ref: 'Q-1', date: today, validUntil: later, currency: 'KES', paymentTermsCode: view.paymentTerms?.[0]?.code ?? '', incotermCode: view.incoterms?.[0]?.code ?? '', vatIncluded: false, leadTimeDays: 14, warrantyMonths: 12, charges: [], lines: [{ no: 10, unitPrice: price, quantity: 2, compliance: 'full' }], files: [{ name: 'q.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' }], keepFiles: [], accurate: true });
assert.ok(view.conduct.length > 5, 'the code of conduct comes with the first quotation');
assert.match((await supplier('save', { token: tokens.V1, session: s1, ...quote(390123) })).error, /code of conduct/);
const sign = { conduct: true, signer: 'Jane Seller' };
const a = await supplier('save', { token: tokens.V1, session: s1, ...quote(390123), ...sign });
assert.equal(a.code, 200, JSON.stringify(a));
assert.equal((await supplier('save', { token: tokens.V1, session: s1, ...quote(380123) })).submission, 2, 'revised before closing');
assert.equal((await supplier('save', { token: tokens.V2, session: s2, ...quote(370456), ...sign })).code, 200);
assert.equal((await supplier('load', { token: tokens.V1, session: s1 })).conduct, null, 'signed once');
// A supplier that will not quote says so itself.
const s3 = await signIn('V3');
assert.equal((await supplier('decline', { token: tokens.V3, session: s3, name: 'Tom Seller', reason: 'No stock this month' })).code, 200);
assert.equal(kase().invites.find((i) => i.vendorId === 'V3').status, 'declined');
assert.equal((await supplier('decline', { token: tokens.V1, session: s1, name: 'Jane Seller', reason: 'Changed our mind' })).code, 409);
// Nobody can read a price: not on screen, not in the stored case, not in the stored submission.
const everything = JSON.stringify([await listDocs(r + '/procurement_quotations'), await listDocs(`${r}/procurement_quotations/${id}/sealed`), await listDocs(`${r}/procurement_quotations/${id}/sealed_files`), await call('get', 'BUYER', { id })]);
assert.ok(!everything.includes('380123') && !everything.includes('370456'));
assert.equal((await call('get', 'BUYER', { id })).sealed.received, 2);
await assert.rejects(() => call('opening/confirm', 'OPEN1', { id, confirm: true }), /until the closing time/);

// Closing passes. Late quotations are refused and logged; the buyer cannot open; two officers can.
seed(r + '/procurement_quotations/' + id, { ...kase(), review: { ...kase().review, closingAt: new Date(Date.now() - 1000).toISOString() } });
assert.equal((await supplier('save', { token: tokens.V2, session: s2, ...quote(1) })).code, 409);
await assert.rejects(() => call('opening/confirm', 'BUYER', { id, confirm: true }), /./);
assert.equal((await call('opening/confirm', 'OPEN1', { id, confirm: true })).opened, false);
await assert.rejects(() => call('opening/confirm', 'OPEN1', { id, confirm: true }), /already confirmed/);
assert.equal((await call('opening/confirm', 'OPEN2', { id, confirm: true })).opened, true);
let d = kase();
assert.deepEqual(d.quotes.map((q) => [q.vendorId, q.lines[0].unitPrice, q.submission]).sort(), [['V1', 380123, 2], ['V2', 370456, 1]]);
assert.equal(d.opening.record.length, 2); assert.equal(d.invites.find((i) => i.vendorId === 'V3').status, 'declined');
assert.equal((await listDocs(`${r}/procurement_quotations/${id}/files`)).length >= 2, true, 'documents opened with the prices');

// The seal itself: another key, another case or a changed byte never opens.
const k = Buffer.alloc(32, 1), box = seal(k, 'price 5', 'A|V1');
assert.equal(unseal(k, box, 'A|V1'), 'price 5');
assert.throws(() => unseal(k, box, 'B|V1')); assert.throws(() => unseal(Buffer.alloc(32, 2), box, 'A|V1'));

// Small value: the buyer may enter a quotation, with a reason, and a second person verifies it before it counts.
newCase('QTN000000002', [{ ...line, budget: 100 }]);
const id2 = 'QTN000000002';
await call('review', 'BUYER', { id: id2, mode: 'rfq', note: 'Small purchase', estimateTotal: 200, closingDate: later });
await call('invite', 'BUYER', { id: id2, vendorId: 'V1' });
const entry = { ...quote(95), id: id2, vendorId: 'V1' };
await assert.rejects(() => call('quote/save', 'BUYER', entry), /why you are entering/);
await call('quote/save', 'BUYER', { ...entry, entryReason: 'Supplier has no internet access' });
const q = () => snapshot(r + '/procurement_quotations/' + id2).data.quotes[0];
assert.equal(q().verified, null);
seed(r + '/procurement_quotations/' + id2, { ...snapshot(r + '/procurement_quotations/' + id2).data, quotes: [{ ...q(), attachments: [{ id: 'f', name: 'q.pdf' }] }] });
await assert.rejects(() => call('quote/verify', 'CHECK', { id: id2, quoteId: q().id, confirm: true, total: 1 }), /does not match/);
await call('quote/verify', 'CHECK', { id: id2, quoteId: q().id, confirm: true, total: 190 });
assert.ok(q().verified.at);
console.log('sealed quotes scenario passed');
