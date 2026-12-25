import assert from 'node:assert/strict';
import { seed, snapshot, listDocs, deleteDoc } from './maintenance-fixture.ts';
import { recordTrailRoutes, storeOf, threadOf } from '../../backend/recordTrail.ts';
import { buildAudit } from '../../backend/audit.ts';
import { canonical, markState } from '../../backend/auditMark.ts';
import { checkTrail, sealOrganization } from '../../backend/auditSeal.ts';
import { adviseAccount, awayFromFinance } from '../../backend/accountAdvice.ts';
import { validateRuleDraft } from '../../backend/finAccountRules.ts';
import { systemAccounts } from '../../backend/finCore.ts';
import { forgetRates, lensOf, rateOn } from '../../backend/currencyView.ts';
import { apRoutes } from '../../backend/accountsPayable.ts';
import { purchaseRequirementRoutes } from '../../backend/purchaseRequirements.ts';
import '../../backend/plnRequirements.ts';
import { connectionRoutes, runChecks, saveAlerts } from '../../backend/connections.ts';
import { accessCoverageRoutes, accessState } from '../../backend/accessCoverage.ts';

// The links between modules: one thread from need to payment, accounts from Finance, one currency, plans told when a
// purchase stops, broken handovers found, access confirmed and an audit trail that shows any change.
const org = 'link', r = 'organizations/' + org, now = new Date(), day = (n) => new Date(Date.now() + n * 86_400_000).toISOString(), d = (n) => day(n).slice(0, 10);
seed(r, { status: 'active', name: 'Company', currencyCode: 'KES', modules: { PRC: true, FIN: true, MNT: true, INV: true, AST: true, PLN: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/S1', { level: 'site', code: 'S1', name: 'Plant', parentId: 'LE01', status: 'active' });
for (const c of ['CC01', 'CC02']) seed(r + '/structure/' + c, { level: 'cost_center', code: c, name: 'Center ' + c, parentId: 'S1', status: 'active', attributes: {} });
seed('reference/currencies', { ratesUpdatedAt: day(0), items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 130 }, { code: 'EUR', name: 'Euro', unitsPerUsd: 0.9 }, { code: 'USD', name: 'Dollar', unitsPerUsd: 1 }] });
seed('fx_snapshots/a', { capturedAt: day(-40), observedAt: day(-40), rates: { KES: 100, EUR: 0.8, USD: 1 } });
seed('fx_snapshots/b', { capturedAt: day(-10), observedAt: day(-10), rates: { KES: 120, EUR: 1, USD: 1 } });
const PERMS = { PLANNER: ['MNT.view'], BUYER: ['PRC.po.view', 'PRC.quotes.view', 'PRC.req.viewall', 'PRC.req.acknowledge', 'PRC.setup.view', 'PRC.setup.manage'], AP: ['FIN.ap.view', 'FIN.view'], BOSS: ['PRC.req.approve'], OUT: [], ADM: ['ADM.roles'], ADMIN: ['*'] };
for (const p of Object.values(PERMS)) if (!p.includes('*')) p.push('ADM.records.search', 'PRC.case.view');
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', role: u === 'ADMIN' ? 'org_super_admin' : 'role_' + u.toLowerCase(), assignments: [{ type: 'primary', positionCode: u === 'BOSS' ? 'ROL_B' : 'ROL_A' }] });
seed(r + '/positions/ROL_A', { title: 'Clerk', parentCode: 'ROL_B' }); seed(r + '/positions/ROL_B', { title: 'Manager' });
const routes = { ...recordTrailRoutes, ...apRoutes, ...purchaseRequirementRoutes, ...connectionRoutes, ...accessCoverageRoutes };
const ctx = (uid, body = {}) => ({ uid, orgId: org, role: uid === 'ADMIN' ? 'org_super_admin' : 'x', bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: [{ source: 'job', nodeId: 'LE01', permissions: PERMS[uid] }], actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body });
const call = (path, uid, body) => routes['POST /api/org/' + path][0](ctx(uid, body));
const get = (p) => snapshot(r + '/' + p)?.data;

// ----- One thread -----
const hist = (by, action, n) => [{ at: day(n), by, byName: by, action, note: 'n', from: 'a', to: 'b' }];
seed(r + '/work_requests/WR00000001', { code: 'WR00000001', title: 'Leaking pump', status: 'converted', siteId: 'S1', history: hist('PLANNER', 'raised', -30) });
seed(r + '/work_orders/WO00000001', { code: 'WO00000001', wrCode: 'WR00000001', title: 'Replace seal', status: 'planning', siteId: 'S1', expectedStart: d(2), expectedEnd: d(3), createdBy: 'PLANNER', history: hist('PLANNER', 'created', -29) });
const line = { no: 10, type: 'material', categoryCode: 'SEA', categoryName: 'Seals', itemName: 'Seal', quantity: 2, unit: 'EA', costCenterId: 'CC01', glCode: '6100', total: 200, netUnitPrice: 100, leadTimeDays: 30 };
seed(r + '/procurement_requirements/REQ000000001', { number: 'REQ000000001', title: 'Seal', status: 'acknowledged', source: 'maintenance', requesterUid: 'PLANNER', requesterName: 'PLANNER', maintenanceSource: { woCode: 'WO00000001' }, lines: [line], approvedAt: day(-20), history: hist('PLANNER', 'submitted', -28) });
seed(r + '/procurement_quotations/QTN000000001', { number: 'QTN000000001', status: 'sourcing', requirementId: 'REQ000000001', review: { sealed: true, closingAt: day(1) }, lines: [line], invites: [], history: hist('BUYER', 'opened', -18) });
seed(r + '/procurement_requisitions/RQ1', { number: 'RQ1', status: 'converted', requirementId: 'REQ000000001', lines: [line], history: [] });
const po = (n, v, more) => seed(`${r}/procurement_orders/PO0000000${n}-V${v}`, { number: `PO0000000${n}-V${v}`, status: 'partial', vendorId: 'V1', vendorName: 'Seal house', currency: 'EUR', total: 200, grandTotal: 200, baseTotal: 26000, lines: [{ ...line, requirementId: 'REQ000000001' }], approvedAt: day(-12), sentAt: day(-10), deliveries: [{ id: 'D1', recNo: 'REC1', status: 'posted', at: day(-45), lines: [{ no: 10, qty: 1 }] }], history: hist('BUYER', 'approved', -12), ...more });
po(1, 1, { status: 'superseded' }); po(1, 2);
seed(r + '/ap_invoices/INV1', { status: 'posted', poId: 'PO00000001-V2', vendorId: 'V1', vendorName: 'Seal house', currency: 'EUR', amount: 100, outstanding: 100, date: d(-10), dueDate: d(-1), legalEntityId: 'LE01', deliveryIds: ['D9'], history: hist('AP', 'recorded', -9) });
seed(r + '/ap_invoices/INV2', { status: 'posted', poId: 'PO00000099-V1', vendorId: 'V2', vendorName: 'Local', currency: 'KES', amount: 1000, outstanding: 1000, date: d(-10), dueDate: d(5), legalEntityId: 'LE01', deliveryIds: [] });
seed(r + '/ap_payments/PAY_00000001', { status: 'paid', vendorName: 'Seal house', currency: 'EUR', amount: 100, legalEntityId: 'LE01', invoices: [{ id: 'INV1', amount: 100 }], history: hist('AP', 'paid', -1) });
const all = ['WR:WR00000001', 'WO:WO00000001', 'PR:REQ000000001', 'QTN:QTN000000001', 'PRQ:RQ1', 'PO:PO00000001-V2', 'INV:INV1', 'PAY:PAY_00000001'].sort();
for (const [t, id] of [['WR', 'WR00000001'], ['WO', 'WO00000001'], ['PR', 'REQ000000001'], ['QTN', 'QTN000000001'], ['PO', 'PO00000001-V2'], ['INV', 'INV1'], ['PAY', 'PAY_00000001']]) assert.deepEqual(Array.from((await threadOf(storeOf(org), t, id)).keys()).sort(), all, `the same thread from ${t}`);
const trail = await call('records/trail', 'BUYER', { type: 'PO', id: 'PO00000001-V2' });
assert.deepEqual(trail.records.filter((x) => x.here).map((x) => x.id), ['PO00000001-V2']);
assert.ok(trail.events.some((e) => e.what === 'approved' && e.who === 'BUYER' && e.change === 'a → b'));
const mine = await call('records/trail', 'PLANNER', { type: 'WO', id: 'WO00000001' }), shown = mine.records.find((x) => x.type === 'PO');
assert.deepEqual([shown.open, shown.status, shown.title, shown.sub, shown.link], [false, 'partial', '', '', ''], 'the planner sees where the order stands, not what it costs');
assert.ok(!mine.events.some((e) => e.type === 'PO'), 'and none of its history');
await assert.rejects(() => call('records/trail', 'OUT', { type: 'PO', id: 'PO00000001-V2' }), /not found/i);
seed(r + '/audit_events/E1', { at: day(-1), action: 'supplier.quote.save', targetLabel: 'QTN000000001', actorEmail: 'secret@s.test', details: 'x', outcome: 'success' });
seed(r + '/audit_events/E2', { at: day(-1), action: 'org.procurement.quotes.review', targetLabel: 'QTN000000001', actorEmail: 'b@x.test', details: 'x', outcome: 'success' });
const log = await call('records/trail', 'BUYER', { type: 'QTN', id: 'QTN000000001', log: true });
assert.ok(log.events.some((e) => e.source === 'log' && e.who === 'b@x.test') && !JSON.stringify(log).includes('secret@s.test'), 'who answered stays hidden until the offers are opened');
await deleteDoc(r + '/audit_events/E1'); await deleteDoc(r + '/audit_events/E2');

// ----- The audit trail shows any change -----
assert.equal(canonical({ b: 1, a: [null, 'x'] }), canonical({ a: [null, 'x'], b: 1, c: undefined, d: null }));
const event = (n, id, text) => { const e = buildAudit({ category: 'data', action: 'a.b', orgId: org, actor: { uid: 'U', email: 'u@x.test' }, details: text }); delete e.data.mark; const at = day(n), data = { ...e.data, at }; return import('../../backend/auditMark.ts').then(({ markOf }) => seed(`${r}/audit_events/${id}`, { ...data, mark: markOf(data) })); };
for (const n of [-3, -2, -1]) for (const i of [1, 2]) await event(n, `A${-n}${i}`, 'did ' + i);
const fresh = buildAudit({ category: 'data', action: 'x', details: 'cut in half \ud83d' }).data; assert.equal(markState(JSON.parse(JSON.stringify(fresh).replace('\\ud83d', '\ufffd'))), 'ok', 'a character cut in half is no false alarm');
assert.equal(await sealOrganization(org), 30); assert.equal(await sealOrganization(org), 0);
const whole = await checkTrail(org, d(-5), d(-1)); assert.ok(whole.every((x) => x.state === 'intact')); assert.deepEqual(whole.map((x) => x.entries), [0, 0, 2, 2, 2]);
const keep = get('audit_events/A21');
seed(r + '/audit_events/A21', { ...keep, details: 'did nothing' });
assert.deepEqual((await checkTrail(org, d(-3), d(-1))).map((x) => x.state), ['intact', 'altered', 'intact']);
await deleteDoc(r + '/audit_events/A21'); assert.match((await checkTrail(org, d(-2), d(-2)))[0].note, /1 missing/);
seed(r + '/audit_events/A21', keep); assert.equal((await checkTrail(org, d(-2), d(-2)))[0].state, 'intact');
const s2 = get('audit_seals/' + d(-2)); seed(r + '/audit_seals/' + d(-2), { ...s2, seal: 'h:forged' });
assert.deepEqual((await checkTrail(org, d(-2), d(-1))).map((x) => x.state), ['altered', 'altered'], 'a forged seal breaks the next day too'); seed(r + '/audit_seals/' + d(-2), s2);

// ----- Accounts come from Finance -----
const code = ['1500', '1590', '2150', '6100', '6200', '6300'];
for (const c of code) seed(`${r}/fin_accounts/LE01__${c}`, { leId: 'LE01', code: c, name: 'Account ' + c, statement: c[0] === '6' ? 'PL' : 'BS', status: 'active', postable: true });
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', version: 'f', loadedAt: 'f', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(code.map((c) => ({ code: c, name: 'Account ' + c, postingMode: 'posting', normalBalance: 'debit' }))) });
for (const c of ['CC01', 'CC02']) seed(r + '/fin_cc/' + c, { leId: 'LE01', status: 'open', glConfigured: true, allowedGl: ['6100', '6200', '6300'], budgetGl: [], version: 1 });
seed(r + '/fin_entities/LE01', { status: 'active', functionalCurrency: 'KES' });
const rule = (id, account, categoryCode, costCenterId = '') => ({ id, event: 'PUR_LINE', role: 'PURCHASE', account, categoryCode, costCenterId, priority: 100, enabled: true });
assert.throws(() => validateRuleDraft([{ ...rule('x', '6200', 'SEA'), role: 'INVENTORY' }]), /unsupported/);
seed(r + '/fin_mapping/LE01', { roles: { GRIR: '2150', INVENTORY: '1590' }, rules: [rule('1', '6200', 'SEA'), rule('2', '6300', 'SEA', 'CC02')], version: 1 });
const ask = (costCenterId, categoryCode) => adviseAccount(org, { costCenterId, categoryCode });
assert.deepEqual([(await ask('CC01', 'SEA')).code, (await ask('CC01', 'SEA')).basis, (await ask('CC02', 'SEA')).code], ['6200', 'finance', '6300'], 'the closest rule wins');
assert.equal((await ask('CC01', 'NEW')).code, '');
po(5, 1, { lines: [{ ...line, categoryCode: 'NEW', glCode: '6100' }], status: 'cancelled' });
assert.deepEqual([(await ask('CC01', 'NEW')).code, (await ask('CC01', 'NEW')).basis], ['6100', 'previous']);
assert.deepEqual(await awayFromFinance(org, [{ no: 10, costCenterId: 'CC01', categoryCode: 'SEA', glCode: '6100' }, { no: 20, costCenterId: 'CC01', categoryCode: 'SEA', glCode: '6200' }]), [{ no: 10, code: '6100', rule: '6200' }]);
assert.ok(!systemAccounts({ roles: { GRIR: '2150' }, byCategory: {}, rules: [rule('1', '6200', 'SEA')], version: 1 }).has('6200'), 'people may use the account of a purchase rule');

// ----- One currency -----
forgetRates();
const today = await lensOf(ctx('AP', { viewCurrency: 'USD', rateBasis: 'today' })), then = await lensOf(ctx('AP', { viewCurrency: 'USD' }));
assert.equal(Math.round(today.to(1300, 'KES', d(-10))), 10); assert.equal(Math.round(then.to(1200, 'KES', d(-10))), 10); assert.equal(Math.round(then.to(1000, 'KES', d(-15))), 10, 'the last rate known before the date');
assert.equal(then.to(5, 'XXX', d(-1)), 0); assert.equal(then.view().missing, 1, 'an amount without a rate is counted as left out, never as one to one');
assert.deepEqual(rateOn({ today: {}, days: [{ day: d(-10), rates: { KES: 120, USD: 1 } }] }, 'USD', 'KES', d(-90)), { rate: 120, exact: false });
await assert.rejects(() => lensOf(ctx('AP', { viewCurrency: 'ZZZ' })), /no exchange rate/);
const ap = await call('fin/ap/dashboard', 'ADMIN', { viewCurrency: 'KES' });
assert.deepEqual([ap.currency, ap.aging.d30, ap.aging.current], ['KES', 12000, 1000], 'euro and shilling invoices are added up after conversion');

// ----- A planned purchase that stops goes back to its plan -----
const firmed = [{ key: 'k1', number: 'M1', name: 'Sugar', pushedTo: 'REQ000000002', value: 10 }, { key: 'k2', number: 'M2', name: 'Salt', pushedTo: 'REQ000000003', value: 5 }];
seed(r + '/pln_requirements/CMR000000001', { status: 'pushed', title: 'January', siteId: 'S1', firmed, revision: 4, history: [] });
seed(r + '/procurement_requirements/REQ000000002', { number: 'REQ000000002', title: 'Sugar', status: 'pending_approval', source: 'planning', planningSource: { setId: 'CMR000000001' }, requesterUid: 'OUT', approverPosition: 'ROL_B', lines: [line], history: [] });
await call('procurement/req/reject', 'BOSS', { id: 'REQ000000002', reason: 'Not needed this month at all' });
assert.equal(get('procurement_requirements/REQ000000002').status, 'rejected');
const plan = get('pln_requirements/CMR000000001');
assert.deepEqual([plan.status, plan.firmed[0].pushedTo, plan.firmed[1].pushedTo], ['approved', undefined, 'REQ000000003'], 'only the stopped line can be pushed again'); assert.match(plan.history[0].note, /REQ000000002 stopped/);

// ----- Broken handovers are found and given to someone -----
let checks = await runChecks(org); const of = (id) => checks.find((c) => c.id === id);
assert.equal(of('plan_stopped').issues.length, 1, 'the other line points to a purchase that does not exist');
assert.equal(of('not_invoiced').issues.length, 1); assert.match(of('wo_late').issues[0].why, /work starts on/); assert.equal(of('mapping').issues.length, 1); assert.equal(of('audit').issues.length, 0); assert.equal(of('wo_closed').issues.length, 0);
seed(r + '/work_orders/WO00000001', { ...get('work_orders/WO00000001'), status: 'cancelled' });
checks = await runChecks(org); assert.equal(of('wo_closed').issues[0].ref, 'REQ000000001');
await saveAlerts(org, checks); assert.deepEqual([get('connection_alerts/wo_closed').status, get('connection_alerts/wo_closed').count, get('connection_alerts/wo_closed').perm], ['open', 1, 'PRC.req.acknowledge']);
seed(r + '/procurement_requirements/REQ000000001', { ...get('procurement_requirements/REQ000000001'), status: 'cancelled' });
await saveAlerts(org, await runChecks(org)); assert.equal(get('connection_alerts/wo_closed').status, 'closed', 'the to-do closes itself');
const seen = await call('procurement/connections', 'BUYER', {}); assert.ok(seen.checks.find((c) => c.id === 'mapping').hidden && !seen.checks.find((c) => c.id === 'mapping').issues.length, 'records only for those whose work it is');
await assert.rejects(() => call('procurement/connections/limits', 'BUYER', { limits: { ...seen.limits, holdDays: 0 }, expectedVersion: 0, reason: 'Try a wrong value here' }), /1 to 730/);
await call('procurement/connections/limits', 'BUYER', { limits: { ...seen.limits, invoiceDays: 60 }, expectedVersion: 0, reason: 'Our suppliers invoice monthly' });
assert.equal((await runChecks(org)).find((c) => c.id === 'not_invoiced').issues.length, 0);

// ----- Access is confirmed role by role -----
seed(r + '/roles/role_adm', { name: 'Role administrator', permissions: ['ADM.roles'] }); seed(r + '/roles/role_ap', { name: 'Payables', permissions: ['FIN.ap.capture', 'FIN.ap.approve'] });
let a = await accessState(org, 180); const role = (id) => a.roles.find((x) => x.id === id);
assert.equal(role('role_ap').state, 'never'); assert.deepEqual(a.conflicts.map((c) => c.uid), ['AP']); assert.equal(a.duties.find((x) => x.key === 'FIN.ap.approve').state, 'one');
await assert.rejects(() => call('access/confirm', 'ADM', { roleId: 'role_adm', print: role('role_adm').print, confirm: true }), /another administrator/);
await assert.rejects(() => call('access/confirm', 'ADM', { roleId: 'role_ap', print: 'old', confirm: true }), /changed while/);
await call('access/confirm', 'ADM', { roleId: 'role_ap', print: role('role_ap').print, confirm: true });
a = await accessState(org, 180); assert.equal(role('role_ap').state, 'confirmed');
seed(r + '/roles/role_ap', { name: 'Payables', permissions: ['FIN.ap.capture'] }); a = await accessState(org, 180); assert.equal(role('role_ap').state, 'changed');
console.log('links, accounts, currency, plans, checks, access and audit scenario passed');
