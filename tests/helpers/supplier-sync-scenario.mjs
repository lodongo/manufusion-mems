import { bankKey } from '../../backend/vendors.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { storage } from '../../backend/platform/sdk.ts';
import { purchaseOrderRoutes } from '../../backend/purchaseOrders.ts';
import { supplierDeskRoutes, askExpiringPrices } from '../../backend/supplierDesk.ts';
import { signedCopyRoutes } from '../../backend/signedCopies.ts';
import { refreshCover } from '../../backend/approvalCover.ts';
import { RESPONSIBILITY_VERSION } from '../../src/shared/postingVerification.ts';

// Prices that end while an order waits, one version for buyer and supplier, and signed copies anyone can check.
process.env.RESEND_API_KEY = 'test'; process.env.PO_FROM_EMAIL = 'mems@x.test'; process.env.MEMS_PUBLIC_URL = 'https://mems.test';
const mails = []; let mailDown = false;
globalThis.fetch = async (_u, init) => { if (mailDown) return new Response('{}', { status: 500 }); mails.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }); };
const files = new Map();
storage.writeImmutable = async (items) => items.map((i) => (files.has(i.path) ? false : (files.set(i.path, Buffer.from(i.content, 'base64')), true)));
storage.read = async (p) => { if (!files.has(p)) throw new Error('missing'); return files.get(p); };
const org = 'sync', r = 'organizations/' + org, day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10), ago = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
seed(r, { status: 'active', name: 'Buyer company', currencyCode: 'KES', modules: { PRC: true, FIN: true, INV: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', attributes: {} });
seed('reference/currencies', { items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 100 }] });
const bank = { bankName: 'Test Bank', branch: 'Main', accountName: 'Supplier One', accountNumber: '000111222', swift: '' };
seed(r + '/vendors/V1', { legalName: 'Supplier One', status: 'approved', currencyCode: 'KES', contact: { email: 'sales@s.test' }, bank, bankVerification: { key: bankKey(bank), by: 'BANKER' } });
for (const c of ['ROL_MGR', 'ROL_DIR']) seed(r + '/positions/' + c, { code: c, title: c, status: 'active' });
const { getAuthority } = await import('../../backend/procurementPolicy.ts');
const base = await getAuthority(org), levels = base.levels.map((l, i) => ({ ...l, positionCode: i % 2 ? 'ROL_DIR' : 'ROL_MGR' }));
seed(r + '/procurement_setup/authority', { ...base, levels, version: 1 });
const PERMS = { BUYER: ['PRC.po.manage', 'PRC.po.view', 'PRC.prq.manage', 'PRC.quotes.manage', 'PRC.quotes.view', 'PRC.case.view'], MGR: ['PRC.po.approve', 'PRC.case.view', 'PRC.po.view'], CHECK: ['PRC.quotes.verify', 'PRC.quotes.view', 'PRC.po.view', 'PRC.case.view'], OTHER: ['PRC.case.view'], AUDIT: ['PRC.copies.manage', 'PRC.case.view'] };
for (const u of [...Object.keys(PERMS), 'ASKER']) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', role: 'r', assignments: u === 'MGR' ? [{ positionCode: 'ROL_MGR' }] : [] });
const ctx = (uid, body) => ({ uid, orgId: org, role: 'x', testMode: false, org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [{ source: 'job', nodeId: 'LE01', permissions: PERMS[uid] }], actor: { uid, email: '', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body });
const routes = { ...purchaseOrderRoutes, ...supplierDeskRoutes, ...signedCopyRoutes };
const call = (path, uid, body) => routes['POST /api/org/procurement/' + path][0](ctx(uid, body));
const pub = async (path, body) => { const res = await routes['POST /api/' + path][0]({ event: { headers: {}, requestContext: {} }, body }); return { code: res.statusCode ?? res.status ?? 200, ...(typeof res.body === 'string' ? JSON.parse(res.body) : res.body) }; };
const get = (p) => snapshot(r + '/' + p)?.data ?? {}, put = (p, x) => seed(r + '/' + p, { ...get(p), ...x });

const step = (level) => ({ level, title: level, positionCode: 'ROL_MGR', positionTitle: 'Manager', viaReportingLine: false, status: 'pending', by: '', byName: '', at: '', note: '' });
const Q = 'QTN000000001', PO = 'PO00000001-V1';
const line = { no: 10, type: 'material', itemName: 'Pump', requirement: 'Pump', quantity: 2, unit: 'EA', unitPrice: 100, netUnitPrice: 100, total: 200, costCenterId: 'CC01', categoryCode: 'MEC', requisitionId: 'PRQ000000001', requirementLineNo: 10, quotationId: Q, quoteValidUntil: day(-1) };
seed(r + '/procurement_quotations/' + Q, { number: Q, status: 'recommended', requirementId: 'REQ000000001', lines: [{ no: 10, itemName: 'Pump', quantity: 2, unit: 'EA', type: 'material', categoryCode: 'MEC', costCenterId: 'CC01' }], quotes: [{ id: 'Q1', vendorId: 'V1', vendorName: 'Supplier One', currency: 'KES', validUntil: day(-1), lines: [{ no: 10, unitPrice: 100, quantity: 2 }], attachments: [] }], recommendation: { quoteId: 'Q1', vendorName: 'Supplier One' }, history: [] });
seed(r + '/procurement_requisitions/PRQ000000001', { number: 'PRQ000000001', status: 'converted', orderId: 'PO00000001', quotationId: Q, requesterUid: 'ASKER', vendorId: 'V1', vendorName: 'Supplier One', currency: 'KES', validUntil: day(-1), total: 200, lines: [{ ...line }], charges: [], history: [] });
seed(r + '/procurement_orders/' + PO, { number: PO, baseNumber: 'PO00000001', status: 'pending_approval', vendorId: 'V1', vendorName: 'Supplier One', currency: 'KES', total: 200, baseTotal: 200, poType: 'material', ownerUid: 'BUYER', ownerName: 'BUYER', createdBy: 'BUYER', createdAt: ago(100), lines: [line], charges: [], deliveries: [], history: [], approval: { amount: 200, startedAt: ago(10), steps: [step('L1')] } });
const approve = (id) => { const d = get('procurement_orders/' + id); return call('orders/approve', 'MGR', { id, acknowledge: true, responsibilityAcknowledged: true, responsibilityVersion: RESPONSIBILITY_VERSION, interest: 'none', approvalOrderId: id, approvalLevel: d.approval.steps.find((s) => s.status === 'pending').level, approvalRev: Number(d.rev) || 0, approvalStartedAt: d.approval.startedAt || '' }); };
const signIn = async (token) => { assert.equal((await pub('supplier/desk/code', { token })).code, 200); const code = mails.at(-1).html.match(/>(\d{6})</)[1]; return (await pub('supplier/desk/verify', { token, code })).session; };
const tokenIn = (m) => m.html.match(/#\/supplier\/([A-Za-z0-9_-]{43})/)[1];

// ----- Prices ended: no approval can bind the organization to them -----
await assert.rejects(() => approve(PO), /prices ended on/);
await assert.rejects(() => call('prices/ask', 'MGR', { orderId: PO }), /buyer asks/);
await call('prices/ask', 'BUYER', { orderId: PO, until: day(20) });
const t1 = tokenIn(mails.at(-1));
assert.ok(!JSON.stringify(await listDocs('supplier_desk_links')).includes(t1), 'only a hash of the link is stored');
assert.equal((await pub('supplier/desk/load', { token: t1, session: 'x' })).code, 401, 'the link alone opens nothing');
let s = await signIn(t1), view = await pub('supplier/desk/load', { token: t1, session: s });
assert.deepEqual([view.price.lines[0].price, view.price.wish], [100, day(20)]);
assert.ok(!JSON.stringify(view).includes('CC01'));
const me = { name: 'Jane Seller', confirm: true };
assert.equal((await pub('supplier/desk/answer', { token: t1, session: s, ...me, action: 'keep', until: day(-1) })).code, 400);
assert.equal((await pub('supplier/desk/answer', { token: t1, session: s, ...me, action: 'keep', until: day(20) })).code, 200);
assert.equal((await pub('supplier/desk/answer', { token: t1, session: s, ...me, action: 'keep', until: day(30) })).code, 409, 'answered once');
assert.deepEqual([get('procurement_orders/' + PO).lines[0].quoteValidUntil, get('procurement_requisitions/PRQ000000001').validUntil, get('procurement_quotations/' + Q).quotes[0].validUntil], [day(20), day(20), day(20)]);
assert.equal(get('procurement_orders/' + PO).status, 'pending_approval', 'the approval keeps running');

// ----- The letter route: a second person verifies the date -----
const pdf = { name: 'letter.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' };
await call('prices/record', 'BUYER', { orderId: PO, until: day(25), note: 'Supplier answered by letter only', file: pdf });
assert.equal(get('procurement_orders/' + PO).lines[0].quoteValidUntil, day(20), 'nothing changes before the check');
await assert.rejects(() => call('prices/verify', 'BUYER', { orderId: PO, action: 'approve', until: day(25) }), /./);
await assert.rejects(() => call('prices/verify', 'CHECK', { caseId: Q, action: 'approve', until: day(26) }), /does not match/);
await call('prices/verify', 'CHECK', { caseId: Q, action: 'approve', until: day(25) });
assert.equal(get('procurement_orders/' + PO).lines[0].quoteValidUntil, day(25));

// ----- Prices that end soon shorten the wait before the next level may act -----
put('procurement_orders/' + PO, { lines: [{ ...line, quoteValidUntil: day(0) }], approval: { amount: 200, startedAt: ago(30), steps: [step('L1')] } });
assert.equal((await refreshCover(org)).escalated, 1, 'before the configured 48 hours');
assert.ok(get('procurement_orders/' + PO).approval.steps[0].escalatedTo);

// ----- New prices never enter by themselves: the chain starts again -----
put('procurement_setup/orders', { askPriceDays: 3 });
assert.equal(await askExpiringPrices(org, Date.now() + 5000), 1); assert.equal(await askExpiringPrices(org, Date.now() + 5000), 0, 'asked once');
const t2 = tokenIn(mails.at(-1)); s = await signIn(t2);
assert.equal((await pub('supplier/desk/answer', { token: t2, session: s, ...me, action: 'change', until: day(40), note: 'Steel became more expensive', lines: [{ no: 10, price: 120 }] })).code, 200);
assert.equal(get('procurement_orders/' + PO).lines[0].netUnitPrice, 100);
await call('prices/apply', 'BUYER', { orderId: PO, confirm: true });
assert.equal(get('procurement_orders/' + PO).status, 'returned');
const rq = get('procurement_requisitions/PRQ000000001');
assert.deepEqual([rq.status, rq.lines[0].netUnitPrice, rq.total, rq.validUntil], ['draft', 120, 240, day(40)], 'the requester confirms the new price');

// ----- One version for both sides -----
const A = 'PO00000002-V1', B = 'PO00000002-V2';
seed(r + '/procurement_orders/' + A, { number: A, baseNumber: 'PO00000002', status: 'pending_approval', vendorId: 'V1', vendorName: 'Supplier One', currency: 'KES', total: 200, baseTotal: 200, poType: 'material', ownerUid: 'BUYER', ownerName: 'BUYER', createdBy: 'BUYER', createdAt: ago(5), lines: [{ ...line, requisitionId: '', quotationId: '', quoteValidUntil: day(0) }], charges: [], deliveries: [], history: [], approval: { amount: 200, startedAt: ago(1), steps: [step('L1')] } });
await approve(A);
assert.equal(get('procurement_orders/' + A).status, 'open');
await call('orders/send', 'BUYER', { id: A, method: 'email' });
const t3 = tokenIn(mails.at(-1)); s = await signIn(t3);
view = await pub('supplier/desk/load', { token: t3, session: s });
assert.deepEqual([view.order.id, view.coming, view.versions.length], [A, null, 1]);
assert.equal((await pub('supplier/desk/answer', { token: t3, session: s, ...me, action: 'question', version: A, note: 'We can deliver only one pump' })).code, 200);
assert.equal((await call('orders/get', 'BUYER', { id: A })).supplier.state, 'question');
await call('orders/question/close', 'BUYER', { id: A, answer: 'Agreed to reduce to one pump' });
const v2 = await call('orders/amend', 'BUYER', { id: A, reason: 'Supplier can deliver one pump only' });
assert.equal(v2.id, B);
assert.deepEqual((await pub('supplier/desk/load', { token: t3, session: s })).coming, { ver: 2, approved: false }, 'the supplier knows a change is coming, not what');
// The first quotation ended long ago; an agreed price on a smaller quantity still holds.
put('procurement_orders/' + B, { status: 'pending_approval', lines: [{ ...get('procurement_orders/' + B).lines[0], quantity: 1, total: 100, quoteValidUntil: day(-30) }], total: 100, approval: { amount: 100, startedAt: ago(1), steps: [step('L1')] } });
mailDown = true; await approve(B);
let sync = (await call('orders/get', 'BUYER', { id: B })).supplier;
assert.equal(sync.state, 'behind', 'a failed email is shown, never hidden'); assert.match(sync.label, /still works with V1/); assert.match(get('procurement_orders/' + B).sendError, /email service/);
const down = await pub('supplier/desk/load', { token: t3, session: s });
assert.deepEqual([down.order, down.coming], [null, { ver: 2, approved: true }], 'V1 is no longer shown as valid');
mailDown = false; await call('orders/send', 'BUYER', { id: B, method: 'email' });
assert.match(mails.at(-1).subject, /replaces V1/); assert.match(mails.at(-1).html, /quantity 2 EA to 1 EA/);
view = await pub('supplier/desk/load', { token: t3, session: s });
assert.deepEqual([view.order.id, view.order.replaces, view.order.changes[0].changes[0].to, view.versions[1].label], [B, 1, '1 EA', 'Replaced by V2'], 'the first link shows the new version');
assert.equal((await pub('supplier/desk/answer', { token: t3, session: s, ...me, action: 'confirm', version: A })).code, 409, 'a replaced version cannot be confirmed');
await assert.rejects(() => (async () => { const { recordDelivery } = await import('../../backend/purchaseOrders.ts'); await recordDelivery(ctx('OTHER', {}), snapshot(r + '/procurement_orders/' + B), {}, 'procurement'); })(), /has not confirmed V2/);
assert.equal((await pub('supplier/desk/answer', { token: t3, session: s, ...me, action: 'confirm', version: B })).code, 200);
assert.match((await call('orders/get', 'BUYER', { id: B })).supplier.label, /confirmed V2/);

// ----- Signed copies -----
await assert.rejects(() => call('copies/print', 'OTHER', { kind: 'order', id: B }), /not found/i, 'only those who may open the order can print it');
await assert.rejects(() => call('copies/print', 'BUYER', { kind: '__proto__', id: B }), /Choose the document/);
const c1 = await call('copies/print', 'BUYER', { kind: 'order', id: B, timeZone: 'Africa/Nairobi' }), c2 = await call('copies/print', 'BUYER', { kind: 'order', id: B });
assert.match(c1.printId, /^MC-[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/); assert.notEqual(c1.printId, c2.printId, 'every print has its own ID'); assert.notEqual(c1.data, c2.data);
const bytes = Buffer.from(c1.data.split(',')[1], 'base64'), doc = await PDFDocument.load(bytes);
assert.ok(doc.getKeywords().includes(c1.printId)); assert.equal(c1.state, 'final');
const entry = get('signed_copies/' + c1.printId);
assert.deepEqual([entry.finalBy, entry.printedBy, entry.fileHash], ['MGR', 'BUYER', createHash('sha256').update(bytes).digest('hex')]);
assert.ok(!JSON.stringify([await listDocs('signed_copy_links'), entry]).includes(c1.code.replace('-', '')), 'the access code is never stored');
const old = await call('copies/print', 'BUYER', { kind: 'order', id: A });
assert.deepEqual([old.state, old.mark], ['void', 'Replaced by V2'], 'a past version prints, and says so');
const rqCopy = await call('copies/print', 'BUYER', { kind: 'requisition', id: 'PRQ000000001' });
assert.deepEqual([rqCopy.state, rqCopy.mark], ['pending', 'Not confirmed']);

const { readPaper } = await import('../../backend/signedCopyContent.ts');
assert.deepEqual((await readPaper(ctx('BUYER', {}), 'order', B)).sections[1].table.body[0], ['10', 'Pump', '1 EA', '100.00', '100.00', ''], 'numbers are printed too');
assert.equal((await readPaper(ctx('BUYER', {}), 'quotation', Q)).kindLabel, 'Quotation record');

// The QR code: read from the picture's own content is not needed here, the link is taken before it is drawn.
const { issueCopy } = await import('../../backend/signedCopies.ts');
const paper = { kindLabel: 'Purchase order', number: B, title: 'Ünïcode – ŝample', party: 'Supplier One', statusLabel: 'Sent to supplier', state: 'final', mark: '', approvals: [{ level: 'L1', role: 'Manager', name: 'MGR', at: ago(1) }], finalApproval: { name: 'MGR', role: 'Manager', at: ago(1) }, sections: [{ heading: 'Lines', table: { head: ['No', 'Item'], body: Array.from({ length: 120 }, (_x, i) => [String(i), 'A long description of an item that wraps over more than one line in its column '.repeat(3)]) } }] };
const real = Buffer.from, seen = []; const QR = (await import('qrcode')).default, draw = QR.toBuffer; QR.toBuffer = async (u, x) => { seen.push(u); return draw(u, x); };
const c3 = await issueCopy({ orgId: org, org: snapshot(r), uid: 'BUYER', name: 'BUYER' }, 'order', B, paper); QR.toBuffer = draw; void real;
const token = seen[0].match(/#\/copy\/([A-Za-z0-9_-]{43})$/)[1];
assert.deepEqual(Object.keys(await pub('copy/open', { token })).sort(), ['code', 'printId'], 'nothing about the document before the code');
assert.equal((await pub('copy/check', { token, code: 'AAAA-AAAA' })).code, 401);
const checked = await pub('copy/check', { token, code: c3.code.toLowerCase() });
assert.deepEqual([checked.genuine, checked.number, checked.finalApproval.name, checked.printedBy, checked.now.state], [true, B, 'MGR', 'BUYER', 'final']);
assert.equal((await pub('copy/file', { token, session: 'x' })).code, 401);
assert.equal((await pub('copy/file', { token, session: checked.session })).data, c3.data);
// Later the order is replaced: an old print tells its reader.
put('procurement_orders/' + B, { status: 'superseded', supersededBy: 'PO00000002-V3' });
assert.deepEqual([(await pub('copy/check', { token, code: c3.code })).now.mark], ['Replaced by V3']);
// A changed register entry or file is not genuine.
const path = `${r}/signed_copies/${c3.printId}.pdf`, good = files.get(path);
files.set(path, Buffer.concat([good, Buffer.from(' ')])); assert.equal((await pub('copy/check', { token, code: c3.code })).genuine, false); files.set(path, good);
put('signed_copies/' + c3.printId, { finalBy: 'Somebody else' }); assert.equal((await pub('copy/check', { token, code: c3.code })).genuine, false); put('signed_copies/' + c3.printId, { finalBy: 'MGR' });
for (let i = 0; i < 5; i++) await pub('copy/check', { token, code: 'BBBB-BBBB' });
assert.equal((await pub('copy/check', { token, code: c3.code })).code, 429, 'guessing locks the copy for a while');
await assert.rejects(() => call('copies/code', 'OTHER', { printId: c3.printId }), /not found/);
const fresh = await call('copies/code', 'AUDIT', { printId: c3.printId });
assert.equal((await pub('copy/check', { token, code: c3.code })).code, 401); assert.equal((await pub('copy/check', { token, code: fresh.code })).genuine, true);
await call('copies/withdraw', 'AUDIT', { printId: c3.printId, reason: 'Sent to the wrong company' });
const gone = await pub('copy/check', { token, code: fresh.code }); assert.equal(gone.withdrawn.reason, 'Sent to the wrong company'); assert.equal((await pub('copy/file', { token, session: gone.session })).code, 409);
assert.equal((await call('copies/list', 'OTHER', {})).rows.length, 0); assert.ok((await call('copies/list', 'AUDIT', {})).rows.length >= 5);
// The supplier takes its own copy of what it received, and of nothing else.
const own = await pub('supplier/desk/copy', { token: t3, session: s, version: A }); assert.equal(own.mark, 'Replaced by V2'); assert.equal((await pub('supplier/desk/copy', { token: t3, session: s, version: PO })).code, 404);
if (process.env.COPY_OUT) { const { writeFileSync } = await import('node:fs'); for (const [n, c] of [['final', c1], ['old', old], ['long', c3], ['requisition', rqCopy], ['supplier', own]]) writeFileSync(`${process.env.COPY_OUT}/${n}.pdf`, Buffer.from(c.data.split(',')[1], 'base64')); }
console.log('supplier sync and signed copies scenario passed');
