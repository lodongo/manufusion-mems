import assert from 'node:assert/strict';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { finRoutes } from '../../backend/finRoutes.ts';
import { finFundingRoutes, planOf } from '../../backend/finFunding.ts';
import { prjFinanceRoutes } from '../../backend/prjFinance.ts';
import { bySponsor } from '../../backend/prj.ts';
import { getAuthority } from '../../backend/procurementPolicy.ts';
import { DEFAULT_RULES } from '../../src/shared/projectIdeas.ts';
import { DEFAULT_FINANCE } from '../../src/shared/projectFinance.ts';

// Funding contracts, their payments, monthly depreciation and the entry of an asset that leaves: prepared by one, approved by another, posted once.
const org = 'pfin', r = 'organizations/' + org, y = new Date().getUTCFullYear() - 1, now = new Date().toISOString(), text = 'Written with enough words';
for (const m of ['FIN', 'PRJ', 'AST']) seed('modules/' + m, { name: m, enabled: true });
seed(r, { status: 'active', name: 'Company', currencyCode: 'KES', modules: { FIN: true, PRJ: true, AST: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/CC01', { level: 'cost_center', code: 'CC01', name: 'Packing', parentId: 'LE01', status: 'active', attributes: {} });
seed('reference/currencies', { ratesUpdatedAt: now, items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 130 }] });
const PERMS = { FUND: ['FIN.view', 'FIN.funding.manage', 'FIN.close.run', 'PRJ.idea'], BOSS: ['FIN.view', 'FIN.funding.approve', 'FIN.post.approve'], BOSS2: ['FIN.view', 'FIN.funding.approve', 'FIN.post.approve'], MGR: ['PRJ.idea'], ASSET: ['PRJ.idea', 'AST.view', 'AST.disposal.manage'] };
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [{ type: 'primary', nodeId: 'LE01', positionCode: u.startsWith('BOSS') ? 'ROL_B' : 'ROL_A' }] });
seed(r + '/positions/ROL_A', { title: 'Clerk', parentCode: 'ROL_B' }); seed(r + '/positions/ROL_B', { title: 'Manager' });
const chart = { 1010: ['Bank', 'BS'], 1600: ['Plant', 'BS'], 1690: ['Accumulated depreciation', 'BS'], 1700: ['Leased assets', 'BS'], 2300: ['Loans', 'BS'], 2350: ['Lease liability', 'BS'], 6500: ['Depreciation', 'PL'], 6600: ['Interest', 'PL'], 7200: ['Disposal result', 'PL'] };
for (const [code, [name, statement]] of Object.entries(chart)) seed(r + '/fin_accounts/LE01__' + code, { leId: 'LE01', code, name, statement, status: 'active', postable: true });
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', version: 'f', loadedAt: 'f', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(Object.entries(chart).map(([code, [name]]) => ({ code, name, postingMode: 'posting', normalBalance: 'debit' }))) });
seed(r + '/fin_cc/CC01', { leId: 'LE01', status: 'open', glConfigured: true, allowedGl: Object.keys(chart), budgetGl: [], version: 1 });
seed(r + '/fin_mapping/LE01', { roles: { BANK: '1010', FIXED_ASSET: '1600', ACCUM_DEPRECIATION: '1690', ROU_ASSET: '1700', LOAN_LIABILITY: '2300', LEASE_LIABILITY: '2350', DEPRECIATION_EXPENSE: '6500', FINANCE_COST: '6600', ASSET_DISPOSAL: '7200' }, version: 1 });
seed(r + '/fin_entities/LE01', { status: 'active', functionalCurrency: 'KES' });
const mm = (m) => String(m).padStart(2, '0'), last = (m) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
seed(`${r}/fin_years/LE01_${y}`, { leId: 'LE01', fy: y, label: 'FY' + y, start: `${y}-01-01`, end: `${y}-12-31`, status: 'active', periods: Array.from({ length: 12 }, (_, i) => ({ no: i + 1, name: 'Month ' + (i + 1), start: `${y}-${mm(i + 1)}-01`, end: last(i + 1), status: 'open' })) });
const a = await getAuthority(org); seed(r + '/procurement_setup/authority', { ...a, levels: a.levels.map((l) => ({ ...l, positionCode: 'ROL_B' })), version: 1 });
seed(r + '/prj_settings/ideas', { rules: DEFAULT_RULES, version: 1 });
const PID = `PRJ_${y}_000001`, IID = `IDEA_${y}_000001`;
seed(`${r}/prj_ideas/${IID}`, { status: 'approved', projectId: PID, nodeId: 'CC01', title: 'New line', case: { costs: [{ code: 'SL1', amount: 1_000_000 }], contingencyPct: 0, plan: { life: 10, sources: [{ code: 'loan', pct: 60 }, { code: 'lease', pct: 40 }] }, replacement: { costs: 'project', money: 'organization', assets: [{ tag: 'AST-000001', name: 'Old line', options: [{ way: 'spare' }], chosen: 'spare', reason: text }] } } });
seed(`${r}/prj_projects/${PID}`, { name: 'New line', status: 'active', nodeId: 'CC01', currency: 'KES', source: { kind: 'idea', id: IID }, manager: { uid: 'MGR', name: 'MGR' }, sponsor: { uid: 'BOSS', name: 'BOSS' }, budget: { base: 1_000_000 }, team: [], wbs: [] });
const routes = { ...finRoutes, ...finFundingRoutes, ...prjFinanceRoutes }, ctx = (uid, body) => ({ uid, orgId: org, role: 'x', testMode: false, bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: PERMS[uid].map((p) => ({ source: 'job', permissions: [p], nodeId: 'LE01' })), actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body, claims: { email: uid + '@x.test' } });
const call = (path, uid, body = {}) => routes['POST /api/org/' + path][0](ctx(uid, { leId: 'LE01', ...body })), F = (id) => snapshot(`${r}/fin_funding/${id}`).data, journals = async (t) => (await listDocs(r + '/fin_journal')).map((d) => d.data).filter((j) => j.type === t), decide = async (id) => { let x; for (let i = 0; i < 2 && snapshot(`${r}/fin_requests/${id}`).data.status === 'pending'; i++) x = await call('fin/requests/decide', i ? 'BOSS2' : 'BOSS', { id, decision: 'approve', acknowledge: true, reason: text }); return x; }, side = (j, s) => Object.fromEntries(j.lines.filter((l) => l.side === s).map((l) => [l.glCode, l.amount]));

// ----- Rates: only Finance changes them -----
await call('prj/finance/settings/save', 'FUND', { version: 0, note: text, confirm: true, rules: { ...DEFAULT_FINANCE, taxPct: 25 } });
assert.deepEqual([(await call('prj/finance/settings/get', 'MGR')).rules.taxPct, (await call('prj/finance/settings/get', 'MGR')).canSave], [25, false]);

// ----- What projects chose waits for Finance. The contract posts only when someone else approves it -----
let list = await call('fin/funding/list', 'FUND'); assert.deepEqual(list.arrange.map((x) => [x.code, x.amount]), [['loan', 600_000], ['lease', 400_000]]);
await assert.rejects(() => call('fin/funding/list', 'MGR'), /denied/);
const terms = { ratePct: 12, years: 1, perYear: 12, way: 'annuity', feePct: 1 }, base = { projectId: PID, code: 'loan', provider: 'Any Bank', reference: 'LN-1', amount: 600_000, start: `${y}-01-10`, terms };
await assert.rejects(() => call('fin/funding/save', 'FUND', { ...base, provider: '' }), /who provides/);
const { id } = await call('fin/funding/save', 'FUND', base); await assert.rejects(() => call('fin/funding/save', 'FUND', base), /already has a contract/);
const { requestId } = await call('fin/funding/submit', 'FUND', { id, reason: text, confirm: true }); assert.equal(F(id).status, 'pending'); assert.equal((await journals('FUND_IN')).length, 0);
await assert.rejects(() => call('fin/requests/decide', 'FUND', { id: requestId, decision: 'approve', acknowledge: true }));
await decide(requestId); assert.equal(F(id).status, 'active');
const inn = (await journals('FUND_IN'))[0]; assert.deepEqual([side(inn, 'D'), side(inn, 'C')], [{ 1010: 600_000 }, { 2300: 600_000 }]);
// ----- Payments in order, each approved, each posted once -----
assert.equal(F(id).rows.length, 13); await assert.rejects(() => call('fin/funding/pay', 'FUND', { id, no: 1, date: `${y}-02-10`, reference: 'B-1', confirm: true, reason: text }), /at the start comes first/);
const fee = await call('fin/funding/pay', 'FUND', { id, no: 0, date: `${y}-01-10`, reference: 'B-0', confirm: true, reason: text }); await assert.rejects(() => call('fin/funding/pay', 'FUND', { id, no: 0, date: `${y}-01-10`, reference: 'B-0', confirm: true, reason: text }), /waits for approval/); await decide(fee.requestId);
await decide((await call('fin/funding/pay', 'FUND', { id, no: 1, date: `${y}-02-10`, reference: 'B-1', confirm: true, reason: text })).requestId);
const pays = await journals('FUND_PAY'); assert.equal(pays.length, 2); const p1 = pays.find((j) => side(j, 'D')[2300]); assert.deepEqual([side(p1, 'D')[6600], Math.round((side(p1, 'D')[2300] + 6000) * 100) / 100], [6000, side(p1, 'C')[1010]], '1% of 600,000 for the first month');
assert.equal(F(id).rows[1].status, 'paid');
// ----- A lease is an asset we use and a debt -----
const lease = await call('fin/funding/save', 'FUND', { ...base, code: 'lease', provider: 'Lease Co', reference: 'LS-1', amount: 120_000, start: `${y}-01-01`, terms: { ratePct: 0, years: 1, perYear: 12, advance: true } });
await decide((await call('fin/funding/submit', 'FUND', { id: lease.id, reason: text, confirm: true })).requestId); assert.deepEqual(side((await journals('FUND_IN')).find((j) => side(j, 'D')[1700]), 'C'), { 2350: 120_000 });
assert.equal(planOf('lease', 120_000, F(lease.id).terms, `${y}-01-01`)[0].date, `${y}-01-01`, 'the first rent is due at the start');

// ----- Depreciation: only what the ledger holds, only what is left to post -----
seed(r + '/assets/AST-000001', { status: 'active', name: 'Old line', nodeId: 'CC01', classCode: 'X', attributes: {} }); seed(r + '/assets/AST-000002', { status: 'active', name: 'Not capitalized', nodeId: 'CC01', classCode: 'X', attributes: {} });
for (const t of ['AST-000001', 'AST-000002']) seed(`${r}/ast_records/${t}__BVB_1`, { assetTag: t, type: 'basis', code: 'BVB_1', status: 'approved', nodeId: 'CC01', data: { cost: 120_000, inService: `${y}-01-01`, life: 10, residualPct: 0, method: 'straight_line' }, createdAt: now, updatedAt: now });
seed(r + '/fin_journal/J1', { id: 'J1', lines: [{ side: 'D', glCode: '1600' }] }); seed(r + '/asset_receipts/R1', { tags: [{ tag: 'AST-000001' }], costCenterId: 'CC01', capital: { status: 'posted', journalId: 'J1', legalEntityId: 'LE01', amount: 120_000, ledgerValue: 120_000 } });
let run = await call('fin/funding/run', 'FUND', { fy: y, no: 1 }); assert.deepEqual(run.lines.map((l) => [l.kind, Math.round(l.amount / 100)]), [['asset', 10], ['lease', 100]]);
run = await call('fin/funding/run', 'FUND', { fy: y, no: 1, send: true, reason: text }); await decide(run.requestId);
const dep = (await journals('DEPRECIATION'))[0]; assert.equal(side(dep, 'D')[6500], run.total); assert.equal((await call('fin/funding/run', 'FUND', { fy: y, no: 1 })).lines.length, 0, 'the same month is never posted twice');
run = await call('fin/funding/run', 'FUND', { fy: y, no: 3 }); assert.equal(Math.round(run.lines[1].amount), 20_000, 'a missed month is caught up');

// ----- An asset that left: cost and depreciation out, the difference is a gain or a loss -----
assert.equal(list.leaving.length, 0); seed(`${r}/ast_records/AST-000001__DSP_1`, { assetTag: 'AST-000001', type: 'disposal', code: 'DSP_1', status: 'disposed', nodeId: 'CC01', data: { actualProceeds: 90_000, actualCosts: 5_000, disposedOn: `${y}-02-15` }, createdAt: now, updatedAt: now });
list = await call('fin/funding/list', 'FUND'); const gone = list.leaving[0], acc = snapshot(r + '/fin_asset_ledger/AST-000001').data.accumulated; assert.equal(gone.gain, Math.round((85_000 - (120_000 - acc)) * 100) / 100);
await decide((await call('fin/funding/disposal', 'FUND', { tag: 'AST-000001', reason: text })).requestId); const out = (await journals('AST_DISPOSAL'))[0]; assert.deepEqual([side(out, 'C')[1600], side(out, 'D')[1010], side(out, 'D')[7200]], [120_000, 85_000, -gone.gain]);
await assert.rejects(() => call('fin/funding/disposal', 'FUND', { tag: 'AST-000001', reason: text }), /posted already/);

// ----- The project sees its money, and hands the old asset over only when the new one works -----
const view = await call('prj/finance/project', 'MGR', { id: PID }); assert.deepEqual([view.kitty.cost, view.kitty.outside, view.contracts.length, view.can.funding], [1_000_000, 720_000, 2, false]);
await assert.rejects(() => call('prj/finance/release-old', 'ASSET', { id: PID, confirm: true }), /not accepted in service/); await assert.rejects(() => call('prj/finance/in-service', 'ASSET', { id: PID, note: text, confirm: true }), /project manager/);
await call('prj/finance/in-service', 'MGR', { id: PID, note: text, confirm: true }); await assert.rejects(() => call('prj/finance/release-old', 'MGR', { id: PID, confirm: true })); assert.deepEqual((await call('prj/finance/release-old', 'ASSET', { id: PID, confirm: true })).records, ['AST-000001: Keep as backup']);

// ----- Small changes go to the sponsor, larger ones and more money to the chart of authority -----
const p = { sponsor: { uid: 'S' }, budget: { base: 1_000_000 }, sponsorLimit: { costPct: 5, days: 14 } }, ch = (cost, days, contingency) => bySponsor(p, { type: 'change', data: { cost, days, contingency } });
assert.deepEqual([ch(50_000, 14, true), ch(50_001, 0, true), ch(0, 15, false), ch(10_000, 0, false), ch(-20_000, 5, false)], [true, false, false, false, true]);
console.log('project finance scenario passed');
