import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { bankKey, vendorRoutes } from '../../backend/vendors.ts';
import { purchaseOrderRoutes } from '../../backend/purchaseOrders.ts';
import { poFinanceRoutes } from '../../backend/poFinance.ts';
import { supplierDeskRoutes } from '../../backend/supplierDesk.ts';
import { serviceTermRoutes } from '../../backend/serviceTerms.ts';
import { serviceOrderRoutes, hoursDeciders } from '../../backend/serviceOrders.ts';
import { vendorOnboardingRoutes, askEndingDocuments } from '../../backend/vendorOnboarding.ts';
import { vendorPerformanceRoutes } from '../../backend/vendorPerformance.ts';
import { LEVELS_DEFAULT, WORK_DEFAULT } from '../../src/shared/serviceRates.ts';
import { RULES_DEFAULT } from '../../src/shared/supplierScore.ts';

// A supplier joins by invitation, a rate card is approved by a second person, a framework order is used job by job, hours are
// confirmed by somebody who did not enter them, and only confirmed hours are paid and counted.
process.env.RESEND_API_KEY = 'test'; process.env.PO_FROM_EMAIL = 'mems@x.test'; process.env.MEMS_PUBLIC_URL = 'https://mems.test';
const mails = [];
globalThis.fetch = async (_u, init) => { mails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
const org = 'svc', r = 'organizations/' + org, day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10), fy = Number(day(0).slice(0, 4));
seed(r, { status: 'active', name: 'Buyer company', currencyCode: 'USD', vendorSeq: 5, modules: { PRC: true, FIN: true, INV: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', attributes: { currencyCode: 'USD' } });
seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', attributes: { managerUid: 'OWNER' }, managerUid: 'OWNER' });
seed('reference/currencies', { items: [{ code: 'USD', name: 'Dollar', unitsPerUsd: 1 }] });
const bank = { bankName: 'Test Bank', branch: 'Main', accountName: 'Cool Air', accountNumber: '000111222', swift: '' };
const scopes = [{ kind: 'service', categoryCode: 'HVC', categoryName: 'Cooling service', subcategoryCode: '', subcategoryName: '' }];
seed(r + '/vendors/VND000001', { legalName: 'Cool Air', status: 'approved', currencyCode: 'USD', contact: { name: 'Sam Cool', email: 'sam@cool.test' }, bank, bankVerification: { key: bankKey(bank), by: 'BANKER' }, scopes, owners: [{ name: 'Sam Cool', role: 'owner', kind: 'person', share: 100 }], ownersComplete: true, documents: [{ id: 'VND000001_1', typeCode: 'TAX', typeName: 'Tax certificate', expires: true, expiry: day(10), name: 'tax.pdf' }], history: [] });
const PERMS = {
    TERMS: ['PRC.vendors.sla', 'PRC.vendors.view', 'PRC.case.view'], BOSS: ['PRC.terms.approve', 'PRC.vendors.view', 'PRC.case.view'], BUYER: ['PRC.po.manage', 'PRC.po.view', 'PRC.case.view'], OWNER: ['PRC.service.accept', 'PRC.po.view', 'PRC.case.view'], SUPER: ['PRC.service.time', 'PRC.case.view'],
    ASKER: ['PRC.service.time', 'PRC.case.view', 'PRC.req.create'], CLERK: ['PRC.vendors.manage', 'PRC.vendors.view', 'PRC.case.view'], NOBODY: ['PRC.case.view'], ADMIN: ['PRC.setup.manage', 'PRC.vendors.view', 'PRC.case.view'],
};
for (const u of Object.keys(PERMS)) { seed(r + '/roles/r_' + u.toLowerCase(), { name: u, permissions: PERMS[u] }); seed('users/' + u, { orgId: org, firstName: u, lastName: 'Person', email: u.toLowerCase() + '@x.test', status: 'active', role: 'r_' + u.toLowerCase(), assignments: [] }); }
const ctx = (uid, body) => ({ uid, orgId: org, role: 'x', testMode: false, org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [{ source: 'job', nodeId: 'LE01', permissions: PERMS[uid] }], actor: { uid, email: '', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body: body ?? {} });
const routes = { ...purchaseOrderRoutes, ...poFinanceRoutes, ...supplierDeskRoutes, ...serviceTermRoutes, ...serviceOrderRoutes, ...vendorOnboardingRoutes, ...vendorPerformanceRoutes, ...vendorRoutes };
const call = (path, uid, body) => routes['POST /api/org/procurement/' + path][0](ctx(uid, body));
const pub = async (path, body) => { const res = await routes['POST /api/' + path][0]({ event: { headers: {}, requestContext: {} }, body }); return { code: res.statusCode ?? res.status ?? 200, ...(typeof res.body === 'string' ? JSON.parse(res.body) : res.body) }; };
const get = (p) => snapshot(r + '/' + p)?.data ?? {}, put = (p, x) => seed(r + '/' + p, { ...get(p), ...x });
const signIn = async (token) => { assert.equal((await pub('supplier/desk/code', { token })).code, 200); const code = mails.at(-1).html.match(/>(\d{6})</)[1]; return (await pub('supplier/desk/verify', { token, code })).session; };
const tokenIn = (m) => m.html.match(/#\/supplier\/([A-Za-z0-9_-]{43})/)[1];
const pdf = { name: 'x.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' };

// ----- Rate card: prepared by one person, approved by another -----
const { metaList } = await import('../../backend/vendors.ts');
const pay = (await metaList('vendorPaymentTerms'))[0].code;
const body = { vendorId: 'VND000001', title: 'Cooling service', validFrom: day(-10), validTo: day(400), categoryKeys: ['service|HVC'], paymentTermsCode: pay, terms: { currency: 'USD', rates: [{ name: 'Technician', unit: 'hour', normal: 10, overtime: 15, double: 20 }, { name: 'Call-out', unit: 'visit', normal: 50 }], work: { ...WORK_DEFAULT, restDays: [], roundMin: 15, outsideIsOvertime: false }, levels: LEVELS_DEFAULT, clock: 'always', targetPct: 95, materialPct: 10 }, file: { kind: 'service_terms', ...pdf } };
const stm = await call('terms/save', 'TERMS', body);
await call('terms/submit', 'TERMS', { id: stm.id, confirm: true });
await assert.rejects(() => call('terms/decide', 'TERMS', { id: stm.id, action: 'approve', confirm: true }), /./);
await call('terms/decide', 'BOSS', { id: stm.id, action: 'approve', confirm: true });

// ----- Framework order -----
const PO = 'PO00000001-V1';
seed(r + '/procurement_requisitions/PRQ000000001', { status: 'converted', requesterUid: 'ASKER' });
seed(r + '/procurement_requirements/REQ000000001', { status: 'acknowledged', requesterUid: 'ASKER', title: 'Cooling' });
seed(r + '/procurement_orders/' + PO, { number: PO, baseNumber: 'PO00000001', status: 'draft', poType: 'service', vendorId: 'VND000001', vendorName: 'Cool Air', currency: 'USD', total: 1000, baseTotal: 1000, grandTotal: 1000, requesterUids: ['ASKER'], ownerUid: 'BUYER', ownerName: 'BUYER', createdBy: 'BUYER', createdAt: day(-3), lines: [{ no: 10, type: 'service', itemName: 'Cooling service', quantity: 1, unit: 'YR', netUnitPrice: 1000, unitPrice: 1000, total: 1000, costCenterId: 'CC01', categoryCode: 'HVC', requisitionId: 'PRQ000000001', requirementId: 'REQ000000001', glCode: '6100' }], charges: [], deliveries: [], receipts: [], history: [] });
assert.equal((await call('orders/service/plan/options', 'BUYER', { id: PO })).terms.length, 1);
await assert.rejects(() => call('orders/service/plan', 'BUYER', { id: PO, termsId: stm.id, kind: 'framework', start: day(-5), end: day(500), entry: 'both' }), /does not cover/);
await call('orders/service/plan', 'BUYER', { id: PO, termsId: stm.id, kind: 'framework', start: day(-5), end: day(360), entry: 'both' });
assert.equal(get('procurement_orders/' + PO).servicePlan.terms.rates[0].overtime, 15, 'the rates are frozen on the order');
put('procurement_orders/' + PO, { status: 'sent', approvedAt: day(-4) + 'T08:00:00Z', sentAt: day(-4) + 'T08:00:00Z' });

// ----- A job for each piece of work, released by the cost center owner -----
const job = { orderId: PO, lineNo: 10, title: 'Repair chiller 2', scope: 'Find and repair the refrigerant leak', site: 'Hall 2', priority: 'P1', limitValue: 300, limitHours: '', neededBy: day(2), supervisorUid: 'SUPER', confirm: true };
await assert.rejects(() => call('service/jobs/release', 'ASKER', job), /./);
await assert.rejects(() => call('service/jobs/release', 'OWNER', { ...job, supervisorUid: 'NOBODY' }), /supervises/);
await assert.rejects(() => call('service/jobs/release', 'OWNER', { ...job, limitValue: 1200 }), /is free on this line/);
const j = await call('service/jobs/release', 'OWNER', job);
assert.match(mails.at(-1).subject, /New job/); assert.ok(!mails.at(-1).html.includes('300'), 'no value in the email');
await assert.rejects(() => call('service/jobs/release', 'OWNER', { ...job, limitValue: 701 }), /Only 700/);

// ----- The supplier works on its page -----
const token = tokenIn(mails.at(-1)), session = await signIn(token), who = { name: 'Sam Cool', confirm: true };
const say = (x) => pub('supplier/desk/answer', { token, session, ...who, version: PO, jobId: j.id, ...x });
let v = await pub('supplier/desk/load', { token, session });
assert.deepEqual([v.work.jobs.length, v.work.jobs[0].limitValue, v.work.entry], [1, 300, 'both']);
assert.equal((await say({ action: 'hours', time: [] })).code, 409, 'no hours before arrival');
assert.equal((await say({ action: 'respond' })).code, 200); assert.equal((await say({ action: 'respond' })).code, 409);
assert.equal((await say({ action: 'arrive' })).code, 200);
// The job was called earlier today for the test, so that work of today can be entered whatever the hour.
put('service_jobs/' + j.id, { createdAt: day(-2) + 'T06:00:00.000Z', times: { ...get('service_jobs/' + j.id).times, calledAt: day(-2) + 'T06:00:00.000Z', respondedAt: day(-2) + 'T06:30:00.000Z', arrivedAt: day(-2) + 'T08:00:00.000Z' } });
const t = (date, start, end, person = 'Ann Lee') => ({ date, person, rate: 'R1', start, end, breakMin: 0 });
assert.equal((await say({ action: 'preview', time: [t(day(-1), '08:00', '18:00')] })).total, 110, '8 normal and 2 overtime hours');
const s1 = await say({ action: 'hours', time: [t(day(-1), '08:00', '18:00')] });
assert.equal(s1.code, 200, JSON.stringify(s1));
assert.equal((await say({ action: 'hours', time: [t(day(-1), '17:00', '19:00', 'ann LEE')] })).code, 409, 'the same time is paid once');
assert.equal((await say({ action: 'hours', time: [t(day(1), '08:00', '09:00')] })).code, 400, 'no hours in the future');
assert.equal((await say({ action: 'hours', time: [t(day(-1), '08:00', '23:00', 'Bo Ray')], materials: [{ name: 'Compressor', cost: 100 }] })).code, 409, 'above the limit of the job');

// ----- Confirmed by us, never by whoever entered or bought -----
assert.deepEqual([...(await hoursDeciders(org, get('service_timesheets/' + s1.id)))].sort(), ['ASKER', 'OWNER', 'SUPER']);
await assert.rejects(() => call('service/time/decide', 'BUYER', { id: s1.id, action: 'confirm', confirm: true }), /./);
await assert.rejects(() => call('service/time/decide', 'SUPER', { id: s1.id, action: 'correct', reason: 'One hour more was worked', confirm: true, entry: { time: [t(day(-1), '08:00', '19:00')] } }), /only lowers/);
await call('service/time/decide', 'SUPER', { id: s1.id, action: 'correct', reason: 'Left at 17:00 according to the gate', confirm: true, entry: { time: [t(day(-1), '08:00', '17:00')] } });
assert.deepEqual([get('service_timesheets/' + s1.id).priced.total, get('service_timesheets/' + s1.id).claimed.total], [95, 110]);
const own = await call('service/time/enter', 'SUPER', { jobId: j.id, other: [{ rate: 'R2', date: day(-1), quantity: 1 }], files: [pdf] });
await assert.rejects(() => call('service/time/decide', 'SUPER', { id: own.id, action: 'confirm', confirm: true }), /someone else/);
await call('service/time/decide', 'ASKER', { id: own.id, action: 'confirm', confirm: true });
let w = await call('orders/service/work', 'OWNER', { id: PO });
assert.deepEqual([w.lines[0].balance.confirmed, w.lines[0].balance.reserved, w.lines[0].balance.free], [145, 155, 700]);
await assert.rejects(() => call('orders/service/work', 'NOBODY', { id: PO }), /not found/);

// ----- Finish and close: a miss counts unless we caused it -----
assert.equal((await say({ action: 'finish', note: 'Leak repaired and tested' })).code, 200);
assert.equal((await say({ action: 'finish', note: 'Leak repaired and tested' })).code, 409);
await assert.rejects(() => call('service/jobs/act', 'SUPER', { id: j.id, action: 'close', confirm: true, quality: 2 }), /what was wrong/);
await call('service/jobs/act', 'SUPER', { id: j.id, action: 'close', confirm: true, quality: 4 });
assert.deepEqual([get('service_jobs/' + j.id).status, get('service_jobs/' + j.id).missed, get('service_jobs/' + j.id).levelsAgreed], ['closed', ['finish'], 3]);
w = await call('orders/service/work', 'OWNER', { id: PO });
assert.deepEqual([w.lines[0].balance.reserved, w.lines[0].balance.free], [0, 855], 'what the job did not use is free again');

// ----- Paid only from confirmed hours -----
const bill = { id: PO, periodFrom: day(-3), periodTo: day(0), invoiceNo: 'INV-1', invoiceDate: day(0), invoiceAmount: 145, files: [{ kind: 'invoice', ...pdf }] };
await assert.rejects(() => call('orders/service/render', 'ASKER', { ...bill, lines: [{ no: 10, basis: 'amount', amount: 500 }], signedStamped: true }), /confirmed hours/);
const rec = await call('orders/service/render', 'ASKER', { ...bill, timesheetIds: [s1.id, own.id] });
await assert.rejects(() => call('orders/service/render', 'ASKER', { ...bill, invoiceNo: 'INV-2', timesheetIds: [s1.id] }), /already on/);
assert.deepEqual([get('procurement_orders/' + PO).receipts[0].amount, get('procurement_orders/' + PO).receipts[0].hours], [145, 9]);
await assert.rejects(() => call('orders/service/finish', 'BUYER', { id: PO, reason: 'Service not needed any more' }), /waits for acceptance/);
put('procurement_orders/' + PO, { status: 'partial', receipts: [{ ...get('procurement_orders/' + PO).receipts[0], status: 'accepted', decidedAt: day(0) + 'T10:00:00Z' }] });
await call('orders/service/finish', 'BUYER', { id: PO, reason: 'Service not needed any more' });
const done = get('procurement_orders/' + PO);
assert.deepEqual([done.status, done.finished.unused, done.lines[0].heldTotal], ['full', 855, 145]);
assert.ok(rec.receiptId || rec.ok);

// ----- Performance and history -----
const perf = await call('vendors/performance', 'CLERK', { id: 'VND000001' }), kpi = Object.fromEntries(perf.score.kpis.map((k) => [k.key, k.pct]));
assert.deepEqual([kpi.levels, kpi.quality, kpi.hours, kpi.invoices, kpi.delivery], [66.7, 80, 90.6, 100, null]);
const eng = await call('vendors/engagement', 'OWNER', { id: 'VND000001' }).catch((e) => e);
assert.match(String(eng.message), /permission/, 'only people who may see suppliers');
PERMS.OWNER.push('PRC.vendors.view');
const book = await call('vendors/engagement', 'OWNER', { id: 'VND000001' });
assert.ok(['order', 'job', 'hours'].every((k) => book.items.some((x) => x.topic === k))); assert.ok(!book.items.some((x) => x.topic === 'invoice') && book.sees.payables === false);
assert.ok(!(await call('vendors/engagement', 'CLERK', { id: 'VND000001' })).items.some((x) => ['order', 'job', 'hours'].includes(x.topic)), 'values only for people who may see orders');
await assert.rejects(() => call('vendors/performance/rules', 'ADMIN', { ...RULES_DEFAULT, watch: 95, reason: 'Stricter bands from now on' }), /Good/);
await call('vendors/performance/rules', 'ADMIN', { ...RULES_DEFAULT, documentDays: 20, reason: 'Ask for documents a little later' });
assert.equal((await call('vendors/performance/all', 'ADMIN', {})).items[0].value, null, 'no values without the right to see orders');

// ----- A document that ends is asked by itself, once, and checked by us -----
assert.equal(await askEndingDocuments(org, Date.now() + 5000), 1); assert.equal(await askEndingDocuments(org, Date.now() + 5000), 0);
const rt = tokenIn(mails.at(-1)), rs = await signIn(rt), rl = await pub('supplier/desk/load', { token: rt, session: rs });
assert.deepEqual([rl.kind, rl.renew.length, rl.renew[0].status], ['renew', 1, 'asked']);

// ----- A new supplier by invitation -----
const cls = (await metaList('vendorClasses'))[0].code, legal = (await metaList('vendorLegalTypes'))[0].code;
await assert.rejects(() => call('vendors/invite', 'CLERK', { legalName: 'COOL AIR', contactName: 'Sam Cool', email: 'x@new.test', classCode: cls, confirm: true }), /same name/);
const inv = await call('vendors/invite', 'CLERK', { legalName: 'New Parts', contactName: 'Pia New', email: 'pia@new.test', classCode: cls, confirm: true });
assert.equal((await call('vendors/get', 'CLERK', { id: inv.id })).can.edit, false, 'nobody edits while the supplier does');
const it = tokenIn(mails.at(-1)), is = await signIn(it), send = (x) => pub('supplier/desk/answer', { token: it, session: is, name: 'Pia New', confirm: true, ...x });
const form = { legalName: 'New Parts', legalTypeCode: legal, registrationNumber: 'REG-778', taxPin: 'TAX-778', contactName: 'Pia New', contactEmail: 'other@new.test', contactPhone: '+100 200 3000', country: 'Anywhere', city: 'Town', currencyCode: 'USD', bank: { bankName: 'New Bank', accountName: 'New Parts', accountNumber: '000111222' }, conflict: 'none', owners: [{ name: 'Pia New', role: 'owner', kind: 'person', share: 100 }], ownersComplete: true, riskCode: 'LOW', classCode: 'HACK', status: 'approved' };
assert.equal((await send({ action: 'save', form })).code, 200);
let nv = get('vendors/' + inv.id);
assert.deepEqual([nv.riskCode ?? '', nv.classCode, nv.status], ['', cls, 'draft'], 'the supplier cannot set what is ours');
let ov = await pub('supplier/desk/load', { token: it, session: is });
assert.ok(ov.onboard.gaps.every((g) => /ocument/.test(g)), ov.onboard.gaps.join());
assert.equal((await send({ action: 'send', form })).code, 400);
for (const x of ov.onboard.types.filter((y) => y.required)) assert.equal((await send({ action: 'document', typeCode: x.code, expiry: day(200), file: pdf })).code, 200);
assert.equal((await send({ action: 'document', typeCode: ov.onboard.types[0].code, expiry: day(200), file: { ...pdf, data: 'data:application/pdf;base64,AAAA' } })).code, 400, 'a false PDF');
assert.equal((await send({ action: 'send', form })).code, 409, 'the code of conduct comes first');
assert.equal((await send({ action: 'sign', title: 'Director' })).code, 200);
const sent = await send({ action: 'send', form });
assert.equal(sent.code, 200, JSON.stringify(sent)); assert.ok(!JSON.stringify(sent).includes('VND000001'));
nv = await call('vendors/get', 'CLERK', { id: inv.id });
assert.match(nv.onboarding.double, /bank account/, 'we learn about the double, the supplier does not');
assert.equal(nv.can.edit, true); assert.equal((await send({ action: 'save', form })).code, 409);
await call('vendors/invite/act', 'CLERK', { id: inv.id, action: 'correct', reason: 'Please check the bank account number' });
assert.equal(mails.at(-1).to[0], 'pia@new.test', 'always to the invited address');
assert.equal((await pub('supplier/desk/load', { token: it, session: is })).code, 404, 'the old link is closed');
const links = JSON.stringify(await listDocs('supplier_desk_links')); assert.ok(!links.includes(it));
void fy;
console.log('vendor and service scenario passed');
