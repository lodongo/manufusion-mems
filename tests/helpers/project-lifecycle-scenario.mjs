import assert from 'node:assert/strict';
import { adopt, readyList } from '../../src/shared/planReady.ts';
import { lay, tryWay } from '../../src/shared/planLogic.ts';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { seed, snapshot, listDocs } from './maintenance-fixture.ts';
import { purchaseRequirementRoutes } from '../../backend/purchaseRequirements.ts';
import { quotationRoutes } from '../../backend/quotations.ts';
import { purchaseOrderRoutes } from '../../backend/purchaseOrders.ts';
import { procurementRoutes } from '../../backend/procurement.ts';
import { apRoutes } from '../../backend/accountsPayable.ts';
import { PROCUREMENT_UNITS } from '../../backend/procurementUnits.ts';
import { unitRuleRoutes } from '../../backend/unitRules.ts';
import { poFinanceRoutes } from '../../backend/poFinance.ts';
import { prjIdeaRoutes, ideaRules } from '../../backend/prjIdeas.ts';
import { prjPeopleRoutes } from '../../backend/prjPeople.ts';
import { prjFinanceRoutes } from '../../backend/prjFinance.ts';
import { prjQuoteRoutes } from '../../backend/prjQuotes.ts';
import { prjFileRoutes } from '../../backend/prjFiles.ts';
import { projectListRoutes } from '../../backend/projectLists.ts';
import { prjRequestRoutes } from '../../backend/prjRequests.ts';
import { prjScopeRfpRoutes } from "../../backend/prjScopeRfp.ts";
import { prjPlanRoutes, prjStepRoutes } from '../../backend/prjPlan.ts';
import { prjProofRoutes } from '../../backend/prjProofs.ts';
import { prjEngagementRoutes } from '../../backend/prjEngagement.ts';
import { finFundingRoutes } from '../../backend/finFunding.ts';
import { DEFAULT_LABOR } from '../../src/shared/laborModel.ts';
import { DEFAULT_TEAM, QUESTIONS } from '../../src/shared/projectSetup.ts';
import { prjBudgetRoutes } from '../../backend/prjBudget.ts';
import { prjPackageRoutes, projectReady } from '../../backend/prjPackages.ts';
import { prjRoutes, projectRoom, projectRooms } from '../../backend/prj.ts';
import { investmentRoutes } from '../../backend/investmentPurchases.ts';
import { assetRoutes, activeDictionary } from '../../backend/assets.ts';
import { getAuthority } from '../../backend/procurementPolicy.ts';
import { storage } from '../../backend/platform/sdk.ts';
storage.write = async (list) => list.map(() => true); storage.url = async (list) => list.map((p) => ({ url: 'https://files.test/' + p }));
import { ADAPTERS } from '../../backend/workflowAdapters.ts';
import { DEFAULT_RULES, caseGaps, readCase, readRules, scopeElsewhere, shareCosts, sizeOf } from '../../src/shared/projectIdeas.ts';

// A project from idea to its assets: head, committee, business case, finance, approval, scope lots, purchase and cost.
const org = 'prjlc', r = 'organizations/' + org, day = (n) => new Date(Date.now() + n * 86_400_000).toISOString(), d = (n) => day(n).slice(0, 10), byCode = (c) => PROCUREMENT_UNITS.find((u) => u.code === c), unit = byCode('UOM-20-001'), kilo = byCode('UOM-01-002');
seed(r, { status: 'active', name: 'Company', currencyCode: 'KES', modules: { PRC: true, FIN: true, INV: true, PRJ: true, AST: true } });
seed(r + '/structure/LE01', { level: 'legal_entity', code: 'LE01', name: 'Entity', parentId: '', status: 'active', attributes: { currencyCode: 'KES' } });
seed(r + '/structure/DP01', { level: 'department', code: 'DP01', name: 'Packing', parentId: 'LE01', status: 'active', managerUid: 'HEAD', attributes: {} });
for (const c of ['CC01', 'WH01', 'WH02']) seed(r + '/structure/' + c, { level: 'cost_center', code: c, name: 'Center ' + c, parentId: 'DP01', status: 'active', attributes: c[0] === 'W' ? { costType: 'WHS' } : {} });
for (const w of ['WH01', 'WH02']) seed(r + '/warehouses/' + w, { name: w, materialCategoryCodes: ['FAST'], status: 'active' });
seed('reference/currencies', { ratesUpdatedAt: day(0), items: [{ code: 'KES', name: 'Shilling', unitsPerUsd: 130 }] });
const PERMS = { CLERK: ['PRJ.view'], HEAD: [], MEM1: ['PRJ.committee'], MEM2: ['PRJ.committee'], CHAIR: ['PRJ.committee', 'PRJ.portfolio'], OWNER: ['PRJ.manage', 'PRJ.view'], TECH: ['PRJ.technical', 'PRJ.view'], FIN: ['PRJ.finance', 'PRJ.view', 'AST.value.view'], SPON: ['PRJ.approve', 'PRJ.view', 'AST.value.approve'], TESTER: ['*'], BUDG: ['PRJ.budget.manage', 'PRJ.budget.view'], ASSET: ['AST.view', 'AST.create', 'AST.value.manage', 'AST.value.view'], BOSS: ['PRC.req.approve'], BUYER: ['PRC.req.acknowledge', 'PRC.req.viewall', 'PRC.quotes.view', 'PRC.quotes.manage', 'PRC.po.view', 'PRC.po.manage'], SETUP: ['PRC.setup.view', 'PRC.setup.manage'], STORE: ['PRC.po.view', 'PRC.po.receive', 'PRC.po.viewall', 'INV.receive'], STEWARD: ['PRC.materials.manage'], LEAD: ['PRJ.view'], ANN: [], BEN: [], CAT: [], FUND: ['FIN.view', 'FIN.funding.manage'] };
for (const p of Object.values(PERMS)) p.push('PRC.case.view', 'PRC.req.raise', 'PRJ.idea');
for (const u of Object.keys(PERMS)) seed('users/' + u, { orgId: org, firstName: u, email: u + '@x.test', status: 'active', assignments: [{ type: 'primary', nodeId: ['ANN', 'BEN', 'CAT'].includes(u) ? 'CC01' : 'LE01', positionCode: u === 'LEAD' ? 'ROL_L' : ['BOSS', 'SPON'].includes(u) ? 'ROL_B' : u === 'STEWARD' ? 'ROL_S' : 'ROL_A' }] });
seed(r + '/positions/ROL_A', { title: 'Clerk', parentCode: 'ROL_B' }); seed(r + '/positions/ROL_B', { title: 'Manager' }); seed(r + '/positions/ROL_S', { title: 'Data steward' }); seed(r + '/positions/ROL_L', { title: 'Head of projects' });
seed(r + '/prj_settings/ideas', { rules: { ...DEFAULT_RULES, team: { ...DEFAULT_TEAM, leads: [{ nodeId: 'LE01', positionCode: 'ROL_L' }], minTeam: { small: 1, medium: 1, large: 2 }, must: Object.fromEntries(Object.keys(DEFAULT_TEAM.must).map((k) => [k, { small: [], medium: [], large: ['PROD', 'QUAL'] }])) } }, version: 1 });
seed(r + '/assets/AST-000077', { status: 'active', name: 'Old nut line', nodeId: 'CC01', classCode: 'PRESS', attributes: {} });
const code = ['1500', '1590', '2150', '6100'];
for (const c of code) seed(`${r}/fin_accounts/LE01__${c}`, { leId: 'LE01', code: c, name: 'Account ' + c, statement: c[0] === '6' ? 'PL' : 'BS', status: 'active', postable: true });
seed('module_workspaces/FIN/catalogs/gl_accounts', { status: 'active', version: 'f', loadedAt: 'f', sections: { items: 1 } });
seed('module_workspaces/FIN/catalogs/gl_accounts/parts/items_0', { json: JSON.stringify(code.map((c) => ({ code: c, name: 'Account ' + c, postingMode: 'posting', normalBalance: 'debit' }))) });
for (const c of ['CC01', 'WH01', 'WH02']) seed(r + '/fin_cc/' + c, { leId: 'LE01', status: 'open', glConfigured: true, allowedGl: code, budgetGl: [], version: 1 });
seed(r + '/fin_entities/LE01', { status: 'not_live', functionalCurrency: 'KES' });
seed(r + '/fin_mapping/LE01', { roles: { GRIR: '2150', INVENTORY: '1500', ASSET_CLEARING: '1590' }, rules: [{ id: '1', event: 'PUR_LINE', role: 'PURCHASE', account: '6100', categoryCode: 'CLN', costCenterId: '', priority: 100, enabled: true }], version: 1 });
seed(r + '/procurement_setup/policy', { directToCostCenters: true }); seed(r + '/procurement_setup/buyer_groups', { groups: [] });
const cats = { material: [['FAST', 'Fasteners', 'NUT'], ['SEAL', 'Seals', 'RING']], service: [['CLN', 'Cleaning', 'C1']], asset: [['PLT', 'Plant', 'PUMP']] };
for (const [k, list] of Object.entries(cats)) seed(`${r}/procurement_setup/${k}`, { version: 1, categories: list.map(([c, name, s]) => ({ code: c, name, subcategories: [{ code: s, name: s }] })) });
const base = 'module_workspaces/PRC/catalogs/materials';
seed(base, { status: 'active', version: 'v', sha256: 'master-test', loadedAt: 'v', sections: { categories: 1, subcategories: 1, families: 1, items: 1, attributes: 1 } });
const part = (k, v) => seed(`${base}/parts/${k}_0`, { json: JSON.stringify(v) });
part('categories', [{ code: 'FAST', name: 'Fasteners' }]); part('subcategories', [{ code: 'NUT', name: 'Nuts', categoryCode: 'FAST' }]); part('families', [{ code: 'LOCK', name: 'Lock nuts', categoryCode: 'FAST', subcategoryCode: 'NUT' }]);
part('items', [{ code: 'NUT-LOCK', name: 'Lock Nut', categoryCode: 'FAST', subcategoryCode: 'NUT', familyCode: 'LOCK', attributes: ['SIZE', 'GRADE', 'FINISH'], requiredAttributes: ['SIZE', 'GRADE'] }]);
part('attributes', [{ code: 'SIZE', name: 'Size', dataType: 'decimal' }, { code: 'GRADE', name: 'Grade', dataType: 'text' }, { code: 'FINISH', name: 'Finish', dataType: 'text' }]);
seed('module_workspaces/PRC/metadata/unitsOfMeasure', { items: [{ code: unit.code, active: true }] });
for (const f of ['PRC-001', 'PRC-002']) seed(r + '/workflow_registry/' + f, { enabled: true, name: f, steps: [{ mode: 'role', role: 'ROL_S' }] });
const nut = (more) => ({ status: 'approved', categoryCode: 'FAST', subcategoryCode: 'NUT', familyCode: 'LOCK', materialCode: 'NUT-LOCK', uom: unit.code, warehouseIds: ['WH01', 'WH02'], ...more });
seed(r + '/materials/M8', nut({ materialNumber: 'FAST000008', name: 'Lock Nut M8', attributes: { SIZE: '8', GRADE: 'A2' } }));
seed(r + '/materials/M9', nut({ materialNumber: 'FAST000009', name: 'Lock Nut M9', attributes: { SIZE: '9', GRADE: 'A2' } }));

const routes = { ...procurementRoutes, ...purchaseRequirementRoutes, ...quotationRoutes, ...purchaseOrderRoutes, ...apRoutes, ...unitRuleRoutes, ...poFinanceRoutes, ...prjRoutes, ...prjIdeaRoutes, ...prjPeopleRoutes, ...prjFinanceRoutes, ...prjQuoteRoutes, ...prjFileRoutes, ...projectListRoutes, ...prjRequestRoutes, ...prjPlanRoutes, ...prjScopeRfpRoutes, ...prjProofRoutes, ...prjEngagementRoutes, ...prjStepRoutes, ...finFundingRoutes, ...prjBudgetRoutes, ...prjPackageRoutes, ...investmentRoutes, ...assetRoutes };
const ctx = (uid, body = {}) => ({ uid, orgId: org, role: uid === 'TESTER' ? 'org_super_admin' : 'x', testMode: uid === 'TESTER', bypassed: [], org: snapshot(r), me: snapshot('users/' + uid), permissions: PERMS[uid], directPermissions: PERMS[uid], grants: PERMS[uid].map((p) => ({ source: 'job', permissions: [p], nodeId: 'LE01' })), actor: { uid, email: uid + '@x.test', role: 'x', orgId: org }, meta: { ip: 't', userAgent: 't' }, body, claims: { email: uid + '@x.test' } });
const call = (path, uid, body) => routes['POST /api/org/' + path][0](ctx(uid, body)), req = (path, uid, body) => call('procurement/req/' + path, uid, body);
const get = (p) => snapshot(`${r}/${p}`)?.data, R = (id) => get('procurement_requirements/' + id);
// A small verified release of the asset catalog.
const sha = (t) => createHash('sha256').update(t, 'utf8').digest('hex'), pack = (v) => { const json = JSON.stringify(v); return { gz: gzipSync(Buffer.from(json, 'utf8')).toString('base64'), sha256: sha(json) }; }, lib = 'module_workspaces/AST/engineering_library/pointer/releases/test-release-1', index = pack({ assets: [] });
seed('module_workspaces/AST/engineering_library/pointer', { activeReleaseId: 'test-release-1' });
seed(lib, { verified: true, partLayout: 'standard-reference-1', libraryVersion: '1', indexGz: index.gz, indexSha: index.sha256, classCategories: ['PLT'] });
seed(lib + '/parts/TAXONOMY', pack({ groups: [{ code: 'G1', name: 'Plant' }], categories: [{ code: 'PLT', name: 'Plant', groupCode: 'G1' }], subcategories: [], profiles: [], attributeDomains: [], attributes: [{ code: 'ATT-IDN-001', name: 'Name', dataType: 'text' }] }));
seed(lib + '/parts/CLASSES-PLT', pack([{ code: 'PRESS', name: 'Nut press', categoryCode: 'PLT', groupCode: 'G1', attributes: ['ATT-IDN-001'] }]));
const base2 = await getAuthority(org), band = (from, to, levels) => ({ ...base2.approval[0], from, to, approvers: levels.length, levels });
seed(r + '/procurement_setup/authority', { ...base2, levels: base2.levels.map((l) => ({ ...l, positionCode: 'ROL_B' })), approval: [band(0, 200_000, ['L2']), band(200_000, null, ['L2', 'L3'])], version: 1 });
PERMS.BOSS.push('PRJ.approve', 'AST.value.approve', 'PRJ.budget.approve'); PERMS.SPON.push('PRJ.budget.approve'); PERMS.ASSET.push('AST.disposal.manage'); PERMS.HEAD.push('AST.view');
const idea = (path, uid, body) => call('prj/ideas/' + path, uid, body), act = (uid, id, action, more = {}) => idea('act', uid, { id, action, confirm: true, ...more }), I = (id) => get('prj_ideas/' + id), text = 'Written with enough words to be understood';
// ----- The rules -----
assert.deepEqual([sizeOf(500_000, [], DEFAULT_RULES), sizeOf(5_000_000, [], DEFAULT_RULES), sizeOf(500_000, ['safety'], DEFAULT_RULES), sizeOf(30_000_000, [], DEFAULT_RULES)], ['small', 'medium', 'large', 'large']);
assert.throws(() => readRules({ ...DEFAULT_RULES, criteria: DEFAULT_RULES.criteria.slice(1) }), /add up to/); assert.throws(() => readRules({ ...DEFAULT_RULES, largeFrom: 1 }), /above/); assert.throws(() => readRules({ ...DEFAULT_RULES, scope: DEFAULT_RULES.scope.filter((x) => x.code !== 'SL1') }), /Equipment/);
const split = shareCosts([{ key: 'a', amount: 100, way: 'share', tag: '' }, { key: 'b', amount: 50, way: 'direct', tag: 'T2' }, { key: 'c', amount: 30, way: 'expense', tag: '' }], [{ tag: 'T1', price: 100 }, { tag: 'T2', price: 200 }]);
assert.deepEqual([split.byAsset.map((x) => x.total), split.expensed], [[133.33, 316.67], 30]);
await assert.rejects(() => idea('settings', 'CHAIR', {}).then(() => { throw new Error('setup needs its right'); }));

// ----- Idea, department head, committee -----
const need1 = { id: 'n1', category: 'N01', code: 'N01-01', name: 'Orders above capacity', description: text, effect: 'earns', yearly: 400_000 }, way1 = { id: 'p1', option: 'A', category: 'P01', code: 'P01-02', name: 'New line', description: text, rough: 900_000 };
const raw = { title: 'New lock nut line', nodeId: 'CC01', needItems: [need1], proposals: [way1], year: new Date().getUTCFullYear(), risks: ['safety'], assets: true };
await assert.rejects(() => idea('save', 'CLERK', { idea: { ...raw, needItems: [] } }), /problem or need/); await assert.rejects(() => idea('save', 'CLERK', { idea: { ...raw, needItems: [{ ...need1, code: 'N02-01' }] } }), /from the list/);
const { id } = await idea('save', 'CLERK', { idea: raw }); assert.deepEqual([I(id).estimate, I(id).needItems[0].aspect, I(id).needItems[0].benefit, I(id).problem], [900_000, 'capacity', 'OUT', `Orders above capacity: ${text}`], 'what the list knows is filled in');
await assert.rejects(() => act('MEM1', id, 'submit'), /not found|author/);
await act('CLERK', id, 'submit'); assert.deepEqual([I(id).status, I(id).head.uids, I(id).size], ['head_review', ['HEAD'], 'large']);
await assert.rejects(() => act('CLERK', id, 'head_confirm'), /Waits for HEAD/);
await act('HEAD', id, 'head_confirm'); assert.equal(I(id).status, 'committee');
const marks = Object.fromEntries(DEFAULT_RULES.criteria.map((c) => [c.code, 4]));
await assert.rejects(() => act('CHAIR', id, 'promote', { ownerUid: 'OWNER' }), /not yours|scores given/);
await act('MEM1', id, 'score', { marks });
await assert.rejects(() => act('MEM1', id, 'score', { marks }), /1 of 2/);
await act('MEM2', id, 'score', { marks: { ...marks, FIT: 5 } });
await act('CHAIR', id, 'promote'); assert.deepEqual([I(id).status, I(id).chair.score, I(id).lead.uids], ['appoint', 82.5, ['LEAD']]);

// ----- People and core settings: the lead names the manager, who names the sponsor; one sets, the other certifies -----
const ppl = (uid, x, action, more = {}) => idea('people', uid, { id: x, action, confirm: true, ...more }), core = { start: d(10), finish: d(200), life: 10, replaces: ['AST-000077'], models: ['cash', 'loan', 'lease'], quotesBy: 'team', minQuotes: 2, evaluate: 'individual' };
await assert.rejects(() => ppl('OWNER', id, 'appoint', { uid: 'OWNER' }), /Waits for LEAD/);
await ppl('LEAD', id, 'appoint', { uid: 'OWNER' }); assert.deepEqual([I(id).status, I(id).owner.uid], ['core', 'OWNER']);
await assert.rejects(() => ppl('SPON', id, 'core_save', { core }), /names the sponsor/);
await assert.rejects(() => ppl('OWNER', id, 'core_send', { core }), /Name the sponsor/);
await assert.rejects(() => ppl('OWNER', id, 'sponsor', { uid: 'OWNER' }), /cannot also be/);
await ppl('OWNER', id, 'sponsor', { uid: 'SPON' });
await assert.rejects(() => ppl('SPON', id, 'core_send', { core: { ...core, finish: d(1) } }), /later finish/);
await ppl('SPON', id, 'core_send', { core: { ...core, sponsorCostPct: 90 } }); assert.equal(I(id).core.sponsorCostPct, 5, 'a project may be stricter, never looser');
await assert.rejects(() => ppl('SPON', id, 'certify'), /OWNER to certify/);
await ppl('OWNER', id, 'core_return', { note: text }); await ppl('OWNER', id, 'core_send', { core }); await assert.rejects(() => ppl('OWNER', id, 'certify'), /SPON to certify/); await ppl('SPON', id, 'certify');
// ----- The team: planned by the manager, chosen by the sponsor, accepted by each person and their manager -----
const needs = [{ role: 'PROD', position: 'ROL_A', nodeId: 'CC01', count: 1, days: 10 }, { role: 'QUAL', position: 'ROL_A', nodeId: 'CC01', count: 1, days: 5 }];
await assert.rejects(() => ppl('SPON', id, 'plan_send', { needs }), /plans the team/); await assert.rejects(() => ppl('OWNER', id, 'plan_send', { needs: needs.slice(1) }), /also needs Production and use/); await assert.rejects(() => ppl('OWNER', id, 'plan_send', { needs: [needs[0], { ...needs[1], position: '' }] }), /choose the job role/); await assert.rejects(() => ppl('OWNER', id, 'plan_send', { needs: [needs[0], { ...needs[1], position: 'ROL_S' }] }), /only 0 people/);
{ const x = await idea('job-roles', 'OWNER', { id, nodeId: 'CC01' }), s = x.roles.find((y) => y.code === 'ROL_S'); assert.deepEqual([x.line.map((l) => l.id), x.roles.find((y) => y.code === 'ROL_A').people[0], s.people], [['CC01', 'DP01', 'LE01', 'org'], 3, [0, 0, 1, 1]], 'a role that nobody holds here is found one level up'); }
await ppl('OWNER', id, 'plan_send', { needs }); await assert.rejects(() => ppl('OWNER', id, 'pick', { people: [] }), /chooses the team/);
assert.deepEqual((await idea('candidates', 'SPON', { id })).people.T1.map((x) => x.id), ['ANN', 'BEN', 'CAT']);
await assert.rejects(() => ppl('SPON', id, 'pick', { people: [{ needId: 'T1', uid: 'BUYER' }, { needId: 'T2', uid: 'BEN' }] }), /job role that was asked/);
await assert.rejects(() => ppl('SPON', id, 'pick', { people: [{ needId: 'T1', uid: 'ANN' }, { needId: 'T2', uid: 'ANN' }] }), /twice/);
await ppl('SPON', id, 'pick', { people: [{ needId: 'T1', uid: 'ANN' }, { needId: 'T2', uid: 'BEN' }] });
await assert.rejects(() => ppl('HEAD', id, 'accept', { index: 0 }), /Waits for ANN/); await assert.rejects(() => ppl('ANN', id, 'accept', { index: 1 }), /Waits for BEN/);
await ppl('ANN', id, 'accept', { index: 0 }); await ppl('BEN', id, 'decline', { index: 1, note: text }); assert.equal(I(id).status, 'team_pick');
await assert.rejects(() => ppl('SPON', id, 'pick', { people: [{ needId: 'T2', uid: 'CAT' }] }), /reason/); await ppl('SPON', id, 'pick', { people: [{ needId: 'T2', uid: 'CAT' }], note: text });
await ppl('HEAD', id, 'accept', { index: 0 }); assert.equal(I(id).status, 'team_accept');
// No answer in time: the manager answers for the person.
{ const x = I(id), team = x.team.map((m) => (m.uid === 'CAT' ? { ...m, askedAt: day(-4) } : m)); seed(r + '/prj_ideas/' + id, { ...x, team }); }
await ppl('HEAD', id, 'accept', { index: 1 });
assert.deepEqual([I(id).status, I(id).case.managerUid, I(id).case.sponsorUid, I(id).case.contingencyPct, I(id).case.replacement.assets[0].name], ['case', 'OWNER', 'SPON', 20, 'Old nut line']); assert.ok(I(id).case.risks.length, 'the case starts filled in');
const fits = Object.fromEntries(QUESTIONS.map(([k]) => [k, 4])), judge = async (x) => { for (const u of ['ANN', 'CAT']) await ppl(u, x, 'judge', { marks: fits }); };

// ----- A study before approval -----
const study = [{ type: 'service', categoryCode: 'CLN', subcategoryCode: 'C1', source: 'description', requirement: 'Soil survey of the site', technical: text, quantity: 1, dateRequired: d(20), urgency: 'medium', budget: 100_000 }];
await assert.rejects(() => idea('study', 'OWNER', { id, action: 'request', note: text, confirm: true, lines: [{ ...study[0], budget: 900_000 }] }), /over the/);
await idea('study', 'OWNER', { id, action: 'request', note: text, confirm: true, lines: study });
await assert.rejects(() => idea('study', 'OWNER', { id, action: 'approve', confirm: true }), /took part/);
const made = await idea('study', 'SPON', { id, action: 'approve', confirm: true });
assert.equal(R(made.requirementId).investment.kind, 'study'); assert.equal(R(made.requirementId).status, 'approved');

// ----- The business case: the full path, because of the safety risk -----
const lines = [{ code: 'S01-01', amount: 600_000 }, { code: 'S04-01', amount: 100_000 }, { code: 'S07-01', amount: 150_000 }, { code: 'S09-01', amount: 50_000, expense: true }, { code: 'S15-01', amount: 50_000 }], propose = (l) => [{ ...way1, lines: l }];
assert.equal(I(id).case.proposals[0].lines.length, 1, 'a proposal opens with its main purchase only'); assert.equal(I(id).case.proposals[0].lines.find((l) => l.code === 'S01-01').amount, 900_000);
const theCase = { drivers: ['OLD'], need: text, solution: text, outOfScope: '', risks: [{ type: 'LATE', chance: 3, effect: 4, response: 'REDUCE', action: 'Order early', owner: 'OWNER' }, { type: 'SAFE', chance: 2, effect: 5, response: 'REDUCE', action: 'Permit to work' }, { type: 'PRICE', chance: 2, effect: 2, response: 'ACCEPT' }], after: 'OWN', needItems: [need1], proposals: propose(lines), contingencyPct: 10, start: d(10), finish: d(200), phases: [], sponsorUid: 'CLERK', managerUid: 'CLERK', 
    plan: { life: 10, sources: [{ code: 'cash', pct: 60 }, { code: 'loan', pct: 40, terms: { ratePct: 12, years: 5, perYear: 12 } }], reason: text }, replacement: { costs: 'department', money: 'organization', assets: [{ tag: 'AST-000077', options: [{ way: 'sell', proceeds: 80_000, removal: 10_000 }, { way: 'scrap', proceeds: 20_000, removal: 15_000 }], chosen: 'sell', reason: 'Two buyers asked for it' }] },
    optionReason: text, technical: { site: text, utilities: text, permits: text, safety: text, operation: text, feasible: 'yes' } };
await assert.rejects(() => idea('case', 'CLERK', { id, case: theCase }), /writes the business case/);
await idea('case', 'OWNER', { id, case: { ...theCase, technical: {} } });
await assert.rejects(() => act('OWNER', id, 'submit_case'), /Site, space and layout/);
await assert.rejects(() => idea('case', 'OWNER', { id, case: { ...theCase, technical: { picks: { site: ['MADEUP'] } } } }), /choose from the list/);
await idea('case', 'OWNER', { id, case: { ...theCase, technical: { picks: { site: ['OK', 'CLEAR'] }, feasible: 'yes' } } }); await assert.rejects(() => act('OWNER', id, 'submit_case'), (e) => !/Site, space/.test(e.message) && /Power, water/.test(e.message), 'chosen answers are enough without text');
await idea('case', 'OWNER', { id, case: { ...theCase, proposals: propose([...lines, { code: 'S07-01~2', label: 'Second line installation', amount: 1 }]) } }); assert.deepEqual(I(id).case.proposals[0].lines.filter((l) => l.code.startsWith('S07-01')).map((l) => [l.code, l.label, l.part]), [['S07-01', 'Mechanical installation', I(id).case.proposals[0].lines.find((l) => l.code === 'S07-01').part], ['S07-01~2', 'Second line installation', I(id).case.proposals[0].lines.find((l) => l.code === 'S07-01').part]]); await assert.rejects(() => idea('case', 'OWNER', { id, case: { ...theCase, proposals: propose([{ code: 'S99-01~2', amount: 1 }]) } }), /from the list/);
await assert.rejects(() => idea('case', 'OWNER', { id, case: { ...theCase, plan: { ...theCase.plan, sources: [{ code: 'ppp', pct: 100 }] } } }), /certified settings/); await assert.rejects(() => idea('case', 'OWNER', { id, case: { ...theCase, needItems: [{ ...need1, qty: 5, uom: 'nuts' }] } }), /units of your organization/);
await idea('case', 'OWNER', { id, case: theCase }); assert.deepEqual(I(id).budget, { works: 900_000, study: 100_000, contingency: 90_000, removal: 0, total: 1_090_000 }); assert.deepEqual([I(id).case.sponsorUid, I(id).case.options[1].annualBenefit, I(id).case.options[1].annualCost], ['SPON', 400_000, 50_000], 'people and the chosen option follow their own steps');
// ----- Opportunity analysis, and who added and changed what -----
{ const c = I(id).case, opp = (o) => [{ ...need1, yearly: undefined, opp: [{ id: 'o1', measure: 'OUTPUT', label: 'More output sold', effect: 'earns', every: 'month', count: 6, ...o }] }], put = (needItems) => idea('case', 'OWNER', { id, case: { ...theCase, needItems } });
  assert.deepEqual([c.needItems[0].mark.by, c.needItems[0].opp[0].mark.by, c.proposals[0].mark.by], ['CLERK', 'CLERK', 'CLERK'], 'what came with the idea stays with its author'); assert.ok(c.proposals[0].lines.some((l) => l.mark.by === 'OWNER')); assert.ok(I(id).itemLog.some((x) => x.kind === 'cost' && x.act === 'removed' && x.id === 'S07-01~2' && x.byName));
  await assert.rejects(() => put(opp({ measure: 'NOPE', mode: 'total', total: 1 })), /from the list/); await assert.rejects(() => put(opp({ calc: 'qty', uom: 'nuts', price: 1, mode: 'total', total: 1 })), /units of your organization/); await assert.rejects(() => put(opp({ values: [] })), /at least one figure/);
  await put(opp({ values: [10_000, 20_000, 30_000, null, null, null] })); assert.deepEqual([I(id).case.needItems[0].yearly, I(id).case.needItems[0].opp[0].mark.edBy, I(id).case.plan.benefit], [240_000, 'OWNER', 240_000], 'three known months make a year'); await put([need1]); }
// ----- Budgetary quotes: asked by the manager, collected by the team, never typed as if they were quotes -----
const lists = (uid, body) => call('prj/lists/' + (body ? 'save' : 'get'), uid, body ?? {}), v0 = (await lists('CLERK')).version; await assert.rejects(() => lists('OWNER', { action: 'rule', version: v0, rule: { nodeId: 'LE01', above: 0, lines: ['S04-01'] }, note: text }), /all projects manager/);
await lists('LEAD', { action: 'rule', version: v0, rule: { nodeId: 'LE01', above: 0, lines: ['S04-01'] }, note: text });
const said = (more) => propose(lines.map((x) => (x.code === 'S04-01' ? { ...x, note: 'Sea freight of one line', ...more } : x))), freight = () => I(id).case.proposals[0].lines.find((l) => l.code === 'S04-01');
await idea('case', 'OWNER', { id, case: { ...theCase, proposals: said({ quote: false, pick: 'q1' }) } }); assert.deepEqual([freight().quote, freight().pick, I(id).case.costs[1].basis], [true, '', 'estimate'], 'the rule asks for the quote, and nobody types one away');
await assert.rejects(() => idea('case', 'OWNER', { id, case: { ...theCase, proposals: said({ quotes: [{ id: 'q1', supplier: 'Someone', reference: 'X-1', price: 1, currency: 'KES', validUntil: d(9) }] }) } }), /attach the quote/);
await assert.rejects(() => act('OWNER', id, 'submit_case'), /Budgetary quotes for 1/);
const quote = (path, uid, body) => call('prj/quotes/' + path, uid, body); for (const [v, n] of [['QV1', 'Sea Line'], ['QV2', 'Port Freight']]) seed(r + '/vendors/' + v, { status: 'approved', legalName: n, number: v, contact: { email: v + '@s.test' }, screening: { status: 'clear', at: day(0) } });
const prq = (await quote('ask', 'OWNER', { ideaId: id, codes: ['p1.S04-01'], needBy: d(7) })).id; await assert.rejects(() => quote('supplier', 'BUYER', { id: prq, vendorId: 'QV1' }), /not found|project team/);
for (const v of ['QV1', 'QV2']) await quote('supplier', 'ANN', { id: prq, vendorId: v }); await assert.rejects(() => quote('use', 'OWNER', { id: prq, confirm: true }), /no price yet/);
await quote('price', 'ANN', { id: prq, vendorId: 'QV1', currency: 'KES', reference: 'Q-1', validUntil: d(30), lines: [{ code: 'p1.S04-01', price: 90_000 }], confirm: true }); await assert.rejects(() => quote('use', 'OWNER', { id: prq, confirm: true }), /Fewer than 2/);
await quote('price', 'ANN', { id: prq, vendorId: 'QV2', currency: 'KES', reference: 'Q-2', validUntil: d(30), lines: [{ code: 'p1.S04-01', price: 110_000 }], confirm: true }); await assert.rejects(() => quote('use', 'ANN', { id: prq, confirm: true }), /project manager/);
assert.ok((await quote('get', 'OWNER', { id: prq })).request.history.some((h) => h.action.includes('price')), 'a price request exposes its recorded history to an authorized viewer');
await quote('use', 'OWNER', { id: prq, confirm: true }); assert.deepEqual([I(id).case.costs[1].amount, I(id).case.costs[1].basis, get('prj_price_requests/' + prq).status, freight().quotes.map((q) => q.supplier), freight().pick], [100_000, 'quote', 'done', ['Sea Line', 'Port Freight'], 'middle']);
await idea('case', 'OWNER', { id, case: { ...I(id).case, proposals: said({ quotes: [], pick: '' }) } }); assert.equal(freight().quotes.length, 2, 'collected prices are never taken away'); await assert.rejects(() => act('OWNER', id, 'submit_case'), /Budgetary quotes/);
await idea('case', 'OWNER', { id, case: { ...theCase, proposals: said({ quotes: freight().quotes, pick: 'middle' }) } });

// Team setup can be skipped on test projects, or by the owner/sponsor when the organization enables it.
const skipYear = new Date().getUTCFullYear(), skipId = (n) => `IDEA_${skipYear}_${String(900000 + n).padStart(6, '0')}`, readyIdea = structuredClone(I(id));
const seedSkip = (n, status, test, team = []) => { const key = skipId(n); seed(`${r}/prj_ideas/${key}`, { ...readyIdea, status, team, teamSkip: null, returned: null, returnReason: '', history: [], version: 1, ...(test ? { testRecord: true, testTo: 'tester@x.test' } : {}) }); return key; };
const realSkip = seedSkip(1, 'team_plan', false);
await assert.rejects(() => ppl('OWNER', realSkip, 'skip_team', { note: text }), /not enabled/i);
await assert.rejects(() => ppl('TESTER', realSkip, 'skip_team', { note: text }), /not enabled/i, 'test mode does not skip the team of a real project');
const testPlan = seedSkip(2, 'team_plan', true), testPick = seedSkip(3, 'team_pick', true);
seed(`${r}/prj_ideas/${testPlan}`, { ...I(testPlan), core: { ...I(testPlan).core, evaluate: 'joint' } });
assert.equal((await idea('get', 'TESTER', { id: testPlan })).people.canSkip, true);
await ppl('TESTER', testPlan, 'skip_team'); await ppl('TESTER', testPick, 'skip_team');
for (const [key, from] of [[testPlan, 'team_plan'], [testPick, 'team_pick']]) {
    assert.equal(I(key).status, 'case'); assert.equal(I(key).teamSkip.from, from); assert.equal(I(key).teamSkip.testOverride, true);
    assert.deepEqual(I(key).team, []); assert.equal(I(key).testRecord, true); assert.ok(I(key).history.at(-1).override);
    assert.equal((await idea('get', 'TESTER', { id: key })).people.sponsorReview, true);
}
const partialTeam = structuredClone(readyIdea.team); partialTeam[1].status = 'asked'; partialTeam[1].manager.status = 'asked';
const testAnswer = seedSkip(4, 'team_accept', true, partialTeam); await ppl('TESTER', testAnswer, 'skip_team');
assert.deepEqual(I(testAnswer).team.map((m) => m.uid), ['ANN'], 'only fully accepted people stay on the team');
assert.deepEqual(I(testAnswer).teamSkip.pending.map((m) => m.uid), ['CAT'], 'unanswered choices remain recorded without being accepted');
const setupBeforeSkip = snapshot(`${r}/prj_settings/ideas`).data;
await idea('settings', 'TESTER', { version: setupBeforeSkip.version, rules: { ...setupBeforeSkip.rules, team: { ...setupBeforeSkip.rules.team, allowSkip: true } }, note: text });
assert.equal((await idea('reference', 'OWNER', {})).rules.team.allowSkip, true);
await assert.rejects(() => ppl('CLERK', realSkip, 'skip_team', { note: text }), /not enabled/i, 'only the manager or sponsor can use the configured option');
await assert.rejects(() => ppl('OWNER', realSkip, 'skip_team'), /at least 10/i);
await ppl('OWNER', realSkip, 'skip_team', { note: text });
assert.equal(I(realSkip).status, 'case'); assert.equal(I(realSkip).teamSkip.testOverride, false); assert.equal(I(realSkip).teamSkip.reason, text);
await idea('settings', 'TESTER', { version: setupBeforeSkip.version + 1, rules: setupBeforeSkip.rules, note: text });
assert.ok((await idea('reference', 'TESTER', { history: true })).settingsHistory.some((h) => h.note === text));
assert.deepEqual((await idea('reference', 'OWNER', { history: true })).settingsHistory, [], 'setup history is restricted to project administrators');
await act('OWNER', realSkip, 'submit_case'); assert.equal(I(realSkip).status, 'case_team');
assert.equal((await idea('get', 'SPON', { id: realSkip })).turn, 'judge');
await ppl('SPON', realSkip, 'judge', { marks: fits });
assert.deepEqual([I(realSkip).status, I(realSkip).teamResult.pct, I(realSkip).judgements[0].role], ['case_technical', 80, 'Sponsor']);
PERMS.SPON.push('PRJ.technical'); await assert.rejects(() => act('SPON', realSkip, 'technical_ok', { note: text }), /took part/i); PERMS.SPON.pop();
await act('TESTER', testPlan, 'submit_case'); await ppl('TESTER', testPlan, 'judge', { marks: fits });
assert.deepEqual([I(testPlan).status, I(testPlan).teamResult.pct, I(testPlan).teamResult.joint], ['case_technical', 80, false], 'one sponsor evaluates individually even if the original team setting was joint');
await act('TESTER', testAnswer, 'submit_case');
assert.equal((await idea('get', 'ANN', { id: testAnswer })).turn, 'judge', 'the member who completed both acceptances evaluates the case');
await ppl('TESTER', testAnswer, 'judge', { marks: fits }); assert.equal(I(testAnswer).status, 'case_technical');

// ----- The team judges alone: hidden until all are in, then the weighted average decides -----
await act('OWNER', id, 'submit_case'); assert.equal(I(id).status, 'case_team'); await assert.rejects(() => ppl('OWNER', id, 'judge', { marks: fits }), /0 of 2/);
await ppl('ANN', id, 'judge', { marks: Object.fromEntries(QUESTIONS.map(([k]) => [k, 1])) }); assert.equal((await idea('get', 'CAT', { id })).people.judgements.length, 0); await ppl('CAT', id, 'judge', { marks: fits }); assert.deepEqual([I(id).status, I(id).teamResult.pct], ['case', 44], 'weights 3 and 2: 20 and 80');
await act('OWNER', id, 'submit_case'); await judge(id); assert.deepEqual([I(id).status, I(id).teamResult.pct], ['case_technical', 80]);
await assert.rejects(() => act('OWNER', id, 'technical_ok', { note: text }), /technical reviewer/);
await act('TECH', id, 'technical_ok', { note: text });
await act('FIN', id, 'finance_return', { note: text }); assert.equal(I(id).status, 'case');
await act('OWNER', id, 'submit_case'); assert.deepEqual([I(id).status, I(id).technicalReview.by, I(id).returned], ['case_finance', 'TECH', null], 'it goes back to finance, who returned it'); await act('FIN', id, 'finance_ok', { note: text });
assert.equal(I(id).status, 'approval');
await assert.rejects(() => act('FIN', id, 'approve'), /took part/);
// Returned by the second approver: the first approval stands, and it comes back to the second.
const reqs = async (uid) => (await call('prj/requests/list', uid)).rows; { const row = (await reqs('SPON')).find((x) => x.id === id); assert.deepEqual([row.turn, row.kind, row.amount, row.open], [true, 'Business case', 1_090_000, true]); assert.match(row.next, /level L2/); assert.deepEqual((await call('prj/requests/get', 'SPON', { id })).actions.map((a) => a.key), ['approve', 'return', 'reject']); assert.deepEqual((await call('prj/requests/get', 'OWNER', { id })).actions, []); }
let last = await act('SPON', id, 'approve'); await act('BOSS', id, 'return', { note: text }); assert.deepEqual([I(id).status, (await reqs('OWNER')).find((x) => x.id === id).returned], ['case', true]);
await idea('case', 'OWNER', { id, case: { ...I(id).case, contingencyPct: 11 } }); await act('OWNER', id, 'submit_case'); assert.deepEqual([I(id).status, I(id).approval.steps.map((x) => x.status), I(id).changed], ['approval', ['approved', 'pending'], { from: 1_090_000, to: 1_099_000, after: ['TECH', 'SPON'] }]);
await act('BOSS', id, 'return', { note: text }); await idea('case', 'OWNER', { id, case: { ...I(id).case, contingencyPct: 10 } }); await act('OWNER', id, 'submit_case'); await act('BOSS', id, 'approve');
assert.equal(I(id).status, 'funding'); assert.equal((await listDocs(r + '/prj_projects')).length, 0, 'nothing opens without budget');
assert.deepEqual([I(id).approval.finance.line, (await idea('get', 'OWNER', { id })).fund.mine, (await idea('get', 'SPON', { id })).fund.mine, (await idea('list', 'OWNER')).ideas.find((x) => x.id === id).turn], [undefined, true, false, true], 'the project manager requests the budget after the final approval');

// Reopening an earlier step preserves the written case and prior decisions, and requires a fresh review.
const approvedIdea = structuredClone(I(id)), revisionId = (n) => `IDEA_${new Date().getUTCFullYear()}_${String(990000 + n).padStart(6, '0')}`;
const seedRevision = (n) => { const key = revisionId(n); seed(`${r}/prj_ideas/${key}`, { ...structuredClone(approvedIdea), history: [], version: 1 }); return key; };
const committeeEdit = seedRevision(1), settingsEdit = seedRevision(2), peopleEdit = seedRevision(3), whyChange = { note: text };
await assert.rejects(() => act('CLERK', committeeEdit, 'revisit', { target: 'committee', ...whyChange }), /cannot return/);
await act('CHAIR', committeeEdit, 'revisit', { target: 'committee', ...whyChange });
assert.deepEqual([I(committeeEdit).status, I(committeeEdit).scores.length, I(committeeEdit).approval, I(committeeEdit).pastApprovals.length], ['committee', 2, null, 1]);
await assert.rejects(() => act('MEM2', committeeEdit, 'revise_score', { marks: {} }), /score/i);
await act('MEM1', committeeEdit, 'revise_score', { marks: { ...marks, FIT: 5 } });
assert.equal(I(committeeEdit).scores.length, 2); assert.equal(I(committeeEdit).scores.find((x) => x.uid === 'MEM1').marks.FIT, 5);
await act('CHAIR', committeeEdit, 'promote'); assert.equal(I(committeeEdit).status, 'case');
assert.deepEqual(I(committeeEdit).case, approvedIdea.case);
await assert.rejects(() => act('OWNER', committeeEdit, 'submit_case'), /review and save/i);
await idea('case', 'OWNER', { id: committeeEdit, case: I(committeeEdit).case }); assert.equal(I(committeeEdit).revision.caseNeedsSave, false);
await act('OWNER', committeeEdit, 'submit_case'); await judge(committeeEdit); await act('TECH', committeeEdit, 'technical_ok', { note: text });
await act('FIN', committeeEdit, 'finance_ok', { note: text });
await act('SPON', committeeEdit, 'approve'); await act('BOSS', committeeEdit, 'approve');
assert.deepEqual([I(committeeEdit).status, I(committeeEdit).revision, I(committeeEdit).pastApprovals.length], ['funding', null, 1], 'the revised case returns to funding only after a fresh review and approval');

await act('OWNER', settingsEdit, 'revisit', { target: 'settings', ...whyChange });
assert.equal(I(settingsEdit).status, 'core');
await ppl('OWNER', settingsEdit, 'core_send', { core: { ...I(settingsEdit).core, sponsorDays: 10, method: 'sprints' } });
await assert.rejects(() => ppl('OWNER', settingsEdit, 'certify'), /certify/i);
await ppl('SPON', settingsEdit, 'certify');
assert.deepEqual([I(settingsEdit).status, I(settingsEdit).team.map((m) => m.uid), I(settingsEdit).case], ['case', ['ANN', 'CAT'], { ...approvedIdea.case, method: 'sprints' }]);
await assert.rejects(() => act('OWNER', settingsEdit, 'submit_case'), /review and save/i);

await act('OWNER', peopleEdit, 'revisit', { target: 'people', ...whyChange });
await ppl('OWNER', peopleEdit, 'plan_save', { needs: I(peopleEdit).needs, removeUids: ['CAT'] });
assert.deepEqual((await idea('get', 'OWNER', { id: peopleEdit })).people.removeUids, ['CAT']);
await ppl('OWNER', peopleEdit, 'plan_send', { needs: I(peopleEdit).needs, removeUids: ['CAT'] });
assert.deepEqual([I(peopleEdit).status, I(peopleEdit).team.map((m) => m.uid)], ['team_pick', ['ANN']]);
await ppl('SPON', peopleEdit, 'pick', { people: [{ needId: 'T2', uid: 'BEN' }], note: text });
await ppl('BEN', peopleEdit, 'accept', { index: 1 }); await ppl('HEAD', peopleEdit, 'accept', { index: 1 });
assert.deepEqual([I(peopleEdit).status, I(peopleEdit).team.map((m) => m.uid), I(peopleEdit).case], ['case', ['ANN', 'BEN'], approvedIdea.case]);
assert.ok(I(peopleEdit).history.some((h) => h.action === 'returned to people'));

// ----- The yearly budget, and the money of this project -----
const bud = (path, uid, body = {}) => call('prj/budget/' + path, uid, body), fyNow = new Date().getUTCFullYear(), qNow = Math.floor(new Date().getUTCMonth() / 3), q4 = (v) => [0, 0, 0, 0].map((_, i) => (i === qNow ? v : 0)), B = (y = fyNow) => get('prj_budgets/FY' + y), Q = (x) => get('prj_budget_requests/' + x);
const ask1 = (uid, kind, data, more = {}) => bud('request', uid, { kind, data, why: text, confirm: true, fy: fyNow, ...more }), ok = (uid, x, more = {}) => bud('act', uid, { id: x, action: 'approve', confirm: true, ...more });
const through = async (x, first = []) => { let out; for (const u of [...first, 'SPON', 'BOSS']) if (Q(x).status === 'open') out = await ok(u, x); return out; };
await assert.rejects(() => ask1('OWNER', 'allocation', { id, years: [{ fy: fyNow, quarters: q4(0) }] }), /Enter an amount/);
await assert.rejects(() => ask1('CLERK', 'total', { amount: 50_000, reserve: 5_000, currency: 'USD', rates: { KES: 100 } }), /budget manager/);
await assert.rejects(() => ask1('BUDG', 'total', { amount: 50_000, reserve: 5_000, currency: 'USD', rates: {} }), /rate of KES/);
const t1 = (await ask1('BUDG', 'total', { amount: 50_000, reserve: 5_000, currency: 'USD', rates: { KES: 100 } })).id; assert.match(t1, /^BUD_\d{4}_000001$/); assert.equal(Q(t1).amount, 5_000_000);
await assert.rejects(() => ok('BUDG', t1), /asked for this/); await assert.rejects(() => ok('SPON', t1), /Waits for finance|not found/); assert.equal(B(), undefined);
await through(t1, ['FIN']); assert.deepEqual([B().nodes.org, B().currency], [{ amount: 50_000, reserve: 5_000 }, 'USD']);
const staleCase = seedRevision(4), staleRequest = (await ask1('OWNER', 'allocation', { id: staleCase, years: [{ fy: fyNow, quarters: q4(10_000) }] })).id;
await act('OWNER', staleCase, 'revisit', { target: 'people', ...whyChange });
seed(`${r}/prj_ideas/${staleCase}`, { ...I(staleCase), status: 'funding', approvedAt: day(0) });
await assert.rejects(() => ok('BUDG', staleRequest), /before the project was reopened/i);
await bud('act', 'OWNER', { id: staleRequest, action: 'withdraw' });
await assert.rejects(() => ask1('OWNER', 'allocation', { id, years: [{ fy: fyNow, quarters: q4(1_100_000) }] }), /approved project budget is 1,090,000/);
const a1 = (await ask1('OWNER', 'allocation', { id, years: [{ fy: fyNow, quarters: q4(1_090_000) }] })).id; await assert.rejects(() => ask1('OWNER', 'allocation', { id, years: [{ fy: fyNow, quarters: q4(1_090_000) }] }), /already asks/);
last = await through(a1, ['BUDG']); assert.equal(last.result.projectId, I(id).projectId);
const pid = last.result.projectId, prj = () => get('prj_projects/' + pid); assert.deepEqual([B().allocs[pid].quarters, Q(a1).status], [q4(1_090_000), 'approved']);
{ const p = get('prj_projects/' + pid), es = (await listDocs(r + '/prj_entries')).filter((e) => e.data.projectId === pid && e.data.type === 'raid'); assert.deepEqual([p.team.map((t) => t.uid).sort(), p.baselines.length, p.schedule.tasks.length, es.length, p.sponsorLimit, p.fundingSources, p.replaces], [['ANN', 'CAT'], 1, 18, 3, { costPct: 5, days: 14 }, ['loan'], ['AST-000077']], 'the case becomes the baseline, the team and the risk register'); }
assert.equal(I(id).status, 'approved'); assert.deepEqual([prj().status, prj().phase, prj().budget.base, prj().budget.contingency, prj().sponsor.uid, prj().manager.uid], ['active', 'initiation', 1_090_000, 90_000, 'SPON', 'OWNER']);
assert.deepEqual(prj().wbs.map((w) => [w.name.slice(-5), w.budget]), [['(S01)', 600_000], ['(S02)', 100_000], ['(S03)', 150_000], ['(S04)', 50_000], ['(S05)', 100_000]]);
await idea('open-project', 'CLERK', { id }); assert.equal((await listDocs(r + '/prj_projects')).length, 1, 'the project is opened once');
assert.equal(await projectRoom(org, pid, ''), 900_000, 'the study is spent and the contingency is kept back');
assert.deepEqual(await projectReady(org, pid), { released: false, assetsReady: true });

// ----- The planned asset -----
const pk = (path, uid, body) => call('prj/packages/' + path, uid, body), as = (path, uid, body) => call('prj/assets/' + path, uid, body), dict = await activeDictionary(), cls = Array.from(dict.classes.values()).find((c) => c.categoryCode);
const ask = { projectId: pid, name: 'Nut press', purpose: text, quantity: 2, categoryCode: cls.categoryCode, neededBy: d(60) };
await assert.rejects(() => as('request', 'CLERK', ask), /project team/);
const { id: ar } = await as('request', 'OWNER', ask);
await assert.rejects(() => as('plan', 'ASSET', { id: ar, classCode: cls.code, spec: [] }), /technical specification/);
const plan = await as('plan', 'ASSET', { id: ar, classCode: cls.code, spec: [{ name: 'Capacity', value: '1000', unit: 'nuts per hour' }], notes: '' });
assert.equal(plan.tags.length, 2); assert.deepEqual([get('assets/' + plan.tags[0]).status, get('assets/' + plan.tags[0]).project.id], ['planned', pid]);

// ----- The package: complete, reviewed, released, one requirement, one request for proposal -----
const steps0 = (item) => PL().controls.filter((k) => k.scope === item);
const W = (n) => prj().wbs.find((w) => w.name.includes(`(S0${n})`))?.code;
const lot = (more) => ({ kind: 'service', categoryCode: svc('x', 1).categoryCode, covers: [], wbs: W(1), phase: 'F1', form: 'PCF-007', method: 'PPM-003', completion: d(120), scope: 'Supply as described in the specification', spec: [{ name: 'Voltage', value: '400', unit: 'V' }], tests: 'Test at the factory and on site', lines: [], requests: [], ...more });
const svc = (what, budget) => ({ ...study[0], requirement: what, budget, dateRequired: d(100) });
const press = { type: 'asset', categoryCode: 'PLT', subcategoryCode: 'PUMP', source: 'description', requirement: 'Nut press', technical: '', quantity: 2, uomCode: unit.code, dateRequired: d(100), urgency: 'medium', budget: 600_000, request: 'AR-01' };
const lots = [lot({ kind: 'asset', categoryCode: 'PLT', name: 'Nut presses', covers: ['SL1', 'SL3', 'SL5', 'SL6', 'SH4', 'SH5'], requests: ['AR-01'], lines: [press] }),
    lot({ name: 'Shipping and installation', covers: ['SL4', 'SL7', 'SI2', 'SI3', 'SI4', 'SH1', 'SH2'], wbs: W(3), lines: [svc('Ship and install the presses', 250_000)] }), lot({ name: 'Operator training', covers: ['SH3'], wbs: W(4), lines: [svc('Train the operators', 80_000)] })];
const offer = { method: 'PPM-003', rfp: { full: true, criteria: [{ code: 'SPEC', label: 'Meets the specification', weight: 60 }, { code: 'PLAN', label: 'Delivery plan', weight: 40 }], qualification: 'Three similar machines sold', submit: 'Drawings and test plan' } };
const notNeeded = Object.fromEntries(['DE1', 'DE2', 'DE3', 'DE4', 'SL2', 'SI1', 'SI5', 'SI6', 'SI7'].map((c) => [c, 'Not in this project']));
await assert.rejects(() => pk('save', 'CLERK', { projectId: pid, title: 'Complete scope', ...offer, lots, notNeeded }), /project team/);
const { id: kid } = await pk('save', 'OWNER', { projectId: pid, title: 'Complete scope', ...offer, lots, notNeeded: {} }), K = () => get('prj_packages/' + kid);
await assert.rejects(() => pk('act', 'OWNER', { id: kid, action: 'submit', confirm: true }), /say why they are not needed: Surveys/);
await pk('save', 'OWNER', { projectId: pid, id: kid, title: 'Complete scope', ...offer, lots: K().lots, notNeeded });
await pk('file', 'OWNER', { id: kid, lot: 1, name: 'drawing.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,JVBERi0xLjQK' });
assert.ok((await pk('preview', 'OWNER', { id: kid, lot: 1 })).data.length > 2000);
// ----- The phase plan: rough from the case, completed by the project manager, approved by the sponsor with the reserve -----
await assert.rejects(() => pk('act', 'OWNER', { id: kid, action: 'submit', confirm: true }), /not approved yet/);
const pl = (path, uid, body) => call('prj/plan/' + path, uid, body), PL = () => prj().plan, start0 = await pl('get', 'OWNER', { id: pid });
assert.deepEqual([start0.approved, start0.own, start0.drafts[0].plan.costs.map((c) => c.total).filter((x) => x), start0.drafts[0].plan.items.length, start0.drafts[0].plan.phases[0].owner.uid], [false, pid, [600_000, 100_000, 150_000, 50_000, 100_000], 5, 'OWNER']);
const p1 = structuredClone(start0.drafts[0].plan), F = (n) => p1.phases[n], begin = p1.phases[0].start, end = p1.phases[0].end;
await assert.rejects(() => pl('save', 'CLERK', { id: pid, plan: p1 }), /not found|project manager/); await assert.rejects(() => pl('save', 'OWNER', { id: pid, plan: { ...p1, controls: [{ ...p1.controls[0], code: 'K99-99' }, ...p1.controls.slice(1)] } }), /from the list/);
// Shipping joins the installation, and training costs more: 30,000 above the plan, taken from the reserve.
const paidBy = (p, item) => p.costs.find((c) => c.total > 0 && p.controls.some((k) => k.id === c.mark && k.scope === item)); assert.deepEqual(p1.items.map((i) => i.id), ['I1', 'I2', 'I3', 'I4', 'I5']); assert.ok(p1.controls.some((k) => !k.scope && k.check) && p1.controls.every((k) => k.scope || !k.step), 'the phase keeps its checks, buying belongs to the scopes');
p1.controls = p1.controls.filter((k) => k.scope !== 'I2'); const place = { service: ['CLN', 'C1'], asset: ['PLT', 'PUMP'], material: ['FAST', 'NUT'] };
p1.items = p1.items.filter((i) => i.id !== 'I2').map((i) => ({ ...i, owner: { uid: 'BEN', name: 'BEN', outside: true }, category: place[i.kind][0], subcategory: place[i.kind][1], price: i.id === 'I3' ? 250_000 : i.id === 'I4' ? 80_000 : i.price }));
p1.phases[0].owner = { uid: 'ANN', name: 'ANN', outside: true }; const whole = structuredClone(p1.items[1].shares), pays4 = Object.keys(whole['*'])[0]; p1.items[1].shares = { '*': { [pays4]: 60 } };
let sv = await pl('save', 'OWNER', { id: pid, plan: p1 }); assert.ok(sv.gaps.some((g) => /share its cost over the milestones, 100% in all \(now 60%\)/.test(g)), 'every line is shared over the milestones of its scope'); await assert.rejects(() => pl('send', 'OWNER', { draft: pid, confirm: true, note: text }), /over the milestones/);
p1.items[1].shares = whole; sv = await pl('save', 'OWNER', { id: pid, plan: p1 }); assert.deepEqual([sv.gaps, sv.needs.level, sv.needs.reserve], [[], 'sponsor', 30_000]);
const revisedScope = 'I3';
assert.deepEqual(((await pl('get', 'OWNER', { id: pid })).scopeRevisions.find((r) => r.id === revisedScope) || {}).status, 'draft');
// Every scope is confirmed by the project manager and the sponsor before the plan goes on; then its activities are there.
const { placeAll } = await import('../../src/shared/scopeControl.ts');
/** The project manager puts every activity of the scopes under a milestone. */
const placeWork = async (id = pid) => { const raw = get('prj_plans/' + id), p = raw && !['applied'].includes(raw.status) ? raw.plan : get('prj_projects/' + id).plan; await pl('save', 'OWNER', { id, plan: p.items.reduce((q, i) => placeAll(q, i.id), structuredClone(p)) }); };
const toConfirm = async (uid) => Object.entries((await pl('get', uid, { id: pid })).scopeStates).filter(([, s]) => s.mine).map(([id, s]) => ({ id, amount: s.amount })), confirmAll = async (...uids) => { for (const u of uids) { const items = await toConfirm(u); if (items.length) await pl('scope', u, { id: pid, action: 'confirm', confirm: true, note: text, items }); } };
assert.deepEqual((await pl('get', 'OWNER', { id: pid })).approvedScopes, {}, 'unconfirmed draft costs are not approved');
await assert.rejects(() => pl('send', 'OWNER', { draft: pid, confirm: true, note: text }), /Scopes to confirm/); await assert.rejects(() => pl('scope', 'CLERK', { id: pid, action: 'confirm', confirm: true, note: text, items: [{ id: 'I1', amount: 1 }] }), /not found|project manager and the sponsor/);
{ const items = await toConfirm('OWNER'); assert.ok(items.length); await assert.rejects(() => pl('scope', 'OWNER', { id: pid, action: 'confirm', confirm: true, note: text, items }), /first choose the milestone of/); await placeWork(); await assert.rejects(() => pl('scope', 'OWNER', { id: pid, action: 'confirm', confirm: true, note: text, items: [{ ...items[0], amount: items[0].amount - 1 }] }), /changed meanwhile/); await pl('scope', 'OWNER', { id: pid, action: 'confirm', confirm: true, note: text, items }); assert.equal(get('prj_plans/' + pid).plan.activities.filter((a) => a.auto).length, 0, 'one person is not enough'); assert.deepEqual((await pl('get', 'OWNER', { id: pid })).approvedScopes, {}, 'one signature cannot approve a breakdown'); await assert.rejects(() => pl('scope', 'OWNER', { id: pid, action: 'confirm', confirm: true, note: text, items }), /waits for the sponsor/); }
await pl('scope', 'SPON', { id: pid, action: 'return', note: text, items: (await toConfirm('SPON')).slice(0, 1) }); await confirmAll('OWNER', 'SPON');
assert.equal(Object.keys((await pl('get', 'OWNER', { id: pid })).approvedScopes).length, p1.items.length, 'both signatures preserve each approved scope');
{ const acts = get('prj_plans/' + pid).plan.activities, one = p1.items[0]; assert.ok(acts.some((a) => a.auto === one.id + ':need' && a.name.startsWith('Create Requirements for ' + one.name))); for (const k of ['pr', 'po', 'close']) assert.equal(acts.filter((a) => a.auto?.endsWith(':' + k)).length, p1.items.length); const saved = structuredClone(get('prj_plans/' + pid).plan); await pl('save', 'OWNER', { id: pid, plan: { ...saved, activities: saved.activities.filter((a) => !a.auto) } }); assert.equal(get('prj_plans/' + pid).plan.activities.filter((a) => a.auto).length, acts.filter((a) => a.auto).length, 'they stay with the scope'); }
assert.equal((await pl('send', 'OWNER', { draft: pid, confirm: true, note: text })).status, 'sponsor_review'); await assert.rejects(() => pl('decide', 'OWNER', { id: pid, action: 'approve', confirm: true }), /Waits for|someone else/);
assert.equal((await pl('get', 'OWNER', { id: pid })).scopeRevisions.find((r) => r.id === revisedScope).status, 'sponsor_review');
{ const row = (await reqs('SPON')).find((x) => x.source === 'plan'); assert.deepEqual([row.turn, row.kind], [true, 'Phase plan']); assert.deepEqual((await call('prj/requests/get', 'SPON', { id: pid })).actions.map((a) => a.key), ['approve', 'return']); }
await pl('decide', 'SPON', { id: pid, action: 'return', note: text }); await assert.rejects(() => pl('send', 'SPON', { draft: pid, confirm: true, note: text }), /wrote it/); assert.equal((await pl('send', 'OWNER', { draft: pid, confirm: true, note: text })).status, 'sponsor_review');
await pl('decide', 'SPON', { id: pid, action: 'approve', confirm: true }); assert.deepEqual([PL().rev, prj().wbs.filter((w) => w.budget > 0).map((w) => [w.code, w.budget]), PL().phases[0].owner.status, prj().baselines.length], [1, [[W(1), 600_000], [W(3), 250_000], [W(4), 80_000], [W(5), 100_000]], 'asked', 2]);
{ const r = (await pl('get', 'OWNER', { id: pid })).scopeRevisions.find((x) => x.id === revisedScope); assert.deepEqual([r.status, r.previous, r.proposed], ['applied', 150_000, 250_000]); }
await assert.rejects(() => pk('act', 'OWNER', { id: kid, action: 'submit', confirm: true }), /ANN has not accepted/);
await assert.rejects(() => pl('act', 'BEN', { id: pid, phase: 'F1', action: 'accept', confirm: true }), /not found|Waits for/); await pl('act', 'ANN', { id: pid, phase: 'F1', action: 'accept', confirm: true }); assert.equal(PL().phases[0].owner.manager.status, 'asked'); await pl('act', 'HEAD', { id: pid, phase: 'F1', action: 'accept', confirm: true }); assert.equal(PL().phases[0].owner.manager.status, 'accepted');
// What the plan does not carry is not bought.
{ const other = K().lots; await pk('save', 'OWNER', { projectId: pid, id: kid, title: 'Complete scope', ...offer, lots: other.map((l) => (l.no === 3 ? { ...l, lines: [{ ...l.lines[0], budget: 90_000 }] } : l)), notNeeded }); { const { planCheck } = await import('../../backend/prjPackages.ts'), lot = K().lots, told = await planCheck(ctx('OWNER', {}), (await import('./maintenance-fixture.ts')).snapshot(r + '/prj_projects/' + pid), { lots: lot, projectId: pid }); assert.match(told.join(' '), /needs 90,000 and .* has 80,000 left/, 'told, and not refused'); }
  await pk('save', 'OWNER', { projectId: pid, id: kid, title: 'Complete scope', ...offer, lots: other.map((l) => (l.no === 3 ? { ...l, wbs: W(5) } : l)), notNeeded }); await pk('save', 'OWNER', { projectId: pid, id: kid, title: 'Complete scope', ...offer, lots: other, notNeeded }); }
await pk('act', 'OWNER', { id: kid, action: 'submit', confirm: true });
await assert.rejects(() => pk('act', 'OWNER', { id: kid, action: 'technical_ok', confirm: true, note: text }), /technical reviewer/); await assert.rejects(() => pk('act', 'SPON', { id: kid, action: 'release', confirm: true }), /technical reviewer/);
await assert.rejects(() => as('plan', 'ASSET', { id: ar, spec: [], notes: text }), /no longer changes/);
await pk('act', 'TECH', { id: kid, action: 'technical_ok', confirm: true, note: text });
const out = await pk('act', 'SPON', { id: kid, action: 'release', confirm: true, contingency: true });
assert.deepEqual([out.sent.length, out.problems], [1, []]); assert.equal(K().status, 'released'); assert.equal(await projectRoom(org, pid, ''), 0);
const main = R(out.sent[0]); assert.deepEqual([main.status, main.source, main.investment.package, main.lines[0].investment.assets, main.attachments.length, main.rfpDraft.criteria.length, main.lines.map((l) => [l.no, l.investment.lot])], ['approved', 'project', kid, plan.tags, 4, 2, [[10, 1], [20, 2], [30, 3]]]);
await pk('act', 'SPON', { id: kid, action: 'release', confirm: true }).catch(() => undefined); assert.equal((await listDocs(r + '/procurement_requirements')).length, 2, 'nothing is sent twice');
seed(`${r}/procurement_requirements/${out.sent[0]}`, { ...main, status: 'acknowledged' });
await assert.rejects(() => call('procurement/quotes/create', 'BUYER', { requirementId: out.sent[0], lineNos: [10] }), /one request for proposal/);
const qtn = get('procurement_quotations/' + (await call('procurement/quotes/create', 'BUYER', { requirementId: out.sent[0], lineNos: [10, 20, 30] })).id);
assert.deepEqual([qtn.rfp.criteria.length, qtn.documents.length], [2, 4], 'the proposal and the specification go on to the suppliers');

// ----- Received, registered as the planned asset, and the project costs shared -----
seed(r + '/fin_entities/LE01', { status: 'active', functionalCurrency: 'KES' }); const fy = new Date().getUTCFullYear();
seed(`${r}/fin_years/LE01_${fy}`, { leId: 'LE01', fy, label: 'FY' + fy, start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'active', periods: [{ no: 1, name: 'Year', start: (Number(fy) - 1) + '-01-01', end: (Number(fy) + 1) + '-12-31', status: 'open' }] });
seed(r + '/fin_mapping/LE01', { ...get('fin_mapping/LE01'), roles: { GRIR: '2150', INVENTORY: '1500', ASSET_CLEARING: '1590', FIXED_ASSET: '1500' } });
const po = (n, reqId, total, more) => seed(`${r}/procurement_orders/PO0000000${n}-V1`, { number: 'PO0000000' + n, status: 'full', vendorId: 'V1', vendorName: 'Supplier', currency: 'KES', total, grandTotal: total, baseTotal: total, lines: [{ ...R(reqId).lines[n - 1], no: 10, requirementLineNo: n * 10, requirementId: reqId, quantity: more.qty, netUnitPrice: total / more.qty, total, receivedQty: more.qty, glCode: more.gl, costCenterId: 'CC01' }], ...more.rest });
po(1, out.sent[0], 600_000, { qty: 2, gl: '', rest: { deliveries: [{ id: 'D1', recNo: 'REC1', status: 'posted', date: d(0), lines: [{ no: 10, qty: 2 }], posted: [{ no: 10, leId: 'LE01', qty: 2, value: 600_000 }], rates: { LE01: 1 } }] } });
po(2, out.sent[0], 240_000, { qty: 1, gl: '6100', rest: { deliveries: [{ id: 'D1', recNo: 'REC2', kind: 'service', status: 'posted', date: d(0), lines: [{ no: 10, qty: 1 }] }], receipts: [{ id: 'S1', recNo: 'REC2', status: 'accepted', lines: [{ no: 10, qty: 1, amount: 240_000 }] }] } });
po(3, out.sent[0], 80_000, { qty: 1, gl: '6100', rest: { deliveries: [{ id: 'D1', recNo: 'REC3', kind: 'service', status: 'posted', date: d(0), lines: [{ no: 10, qty: 1 }] }], receipts: [{ id: 'S1', recNo: 'REC3', status: 'accepted', lines: [{ no: 10, qty: 1, amount: 80_000 }] }] } });
const rec = 'PO00000001__REC1__10', reg = await call('ast/received/register', 'ASSET', { id: rec, count: 2, classCode: cls.code, name: 'Press' });
assert.deepEqual(reg.tags, plan.tags, 'the planned assets keep their numbers'); assert.equal(get('assets/' + plan.tags[0]).status, 'draft');
assert.equal((await projectReady(org, pid)).assetsReady, false);
for (const t of plan.tags) seed(r + '/assets/' + t, { ...get('assets/' + t), status: 'active' });
assert.equal((await projectReady(org, pid)).assetsReady, true);
await call('ast/received/capitalize', 'ASSET', { id: rec, inService: d(0), life: 10, residualPct: 0, method: 'straight_line', note: 'Used for more than one year in production' });
for (const u of ['SPON', 'BOSS']) if (get('asset_receipts/' + rec).capital.status !== 'posted') await call('ast/received/decide', u, { id: rec, action: 'approve', confirm: true });
const cost = (path, uid, body = {}) => call('prj/costs/' + path, uid, { id: pid, confirm: true, ...body }), view = await cost('get', 'FIN');
assert.deepEqual(view.costs.map((c) => [c.lot, c.amount, c.suggested]), [['Shipping and installation', 240_000, 'share'], ['Operator training', 80_000, 'expense']]);
await assert.rejects(() => cost('prepare', 'OWNER', { note: text, rows: [] }));
await cost('prepare', 'FIN', { note: text, rows: view.costs.map((c) => ({ key: c.key, way: c.suggested })) });
await assert.rejects(() => cost('decide', 'FIN', { action: 'approve' }));
for (const u of ['SPON', 'BOSS']) if (get('prj_cost_shares/' + pid).status === 'approval') await cost('decide', u, { action: 'approve' });
const j = (await listDocs(r + '/fin_journal')).map((x) => x.data).find((x) => /Project costs/.test(x.narrative));
assert.equal(j.lines.map((l) => `${l.side}${l.glCode}:${l.amount}`).sort().join(' '), 'C6100:240000 D1500:120000 D1500:120000');
assert.deepEqual((await listDocs(r + '/ast_records')).map((x) => [x.data.assetTag === plan.tags[0], x.data.status, x.data.data.cost]).sort(), [[false, 'approved', 420_000], [false, 'superseded', 300_000], [true, 'approved', 420_000], [true, 'superseded', 300_000]]);
await assert.rejects(() => cost('prepare', 'FIN', { note: text, rows: view.costs.map((c) => ({ key: c.key, way: 'share' })) }), /no cost to share/);

// ----- Phases at work: steps read from the purchases, progress, changes with the right approver, closing -----
{ const st = await call('prj/steps', 'OWNER', {}); assert.deepEqual(st.buys.map((b) => [b.step, b.phaseName, b.milestoneName.slice(-5), b.amount]).sort((a, b) => b[3] - a[3]), [['invoiced', PL().phases[0].name, '(S01)', 600_000], ['invoiced', PL().phases[0].name, '(S03)', 240_000], ['invoiced', PL().phases[0].name, '(S04)', 80_000]]);
  const ph = st.phases.find((f) => f.project === pid); assert.deepEqual([ph.ordered, ph.paid], [920_000, 0]); assert.equal(st.steps.find((x) => x.project === pid).name, 'Initiation complete'); assert.equal((await call('prj/steps', 'BUYER', {}).catch(() => ({ buys: [] }))).buys.length, 0, 'others see no project');
  // Work is recorded on the activities of a milestone; the milestone is reported by its person and accepted by someone else.
  const { track } = await pl('get', 'OWNER', { id: pid }), auto1 = PL().activities.find((a) => track[a.id]?.key === 'need_ok'), act1 = PL().activities.find((a) => track[a.id]?.key === 'site' && steps0('I1').some((k) => k.id === a.milestone)).id; for (const u of ['ANN', 'OWNER', 'TESTER']) for (const item of [auto1.id, act1]) await assert.rejects(() => pl('act', u, { id: pid, phase: 'F1', action: 'progress', item, progress: 100 }), /follows this by itself|not found|responsible/); await assert.rejects(() => pl('act', 'OWNER', { id: pid, phase: 'F1', action: 'progress', item: steps0('I1')[0].id, progress: 10 }), /not found/);
  const step = (uid, action, k, more = {}) => pl('act', uid, { id: pid, phase: k.phase, item: k.id, action, note: text, confirm: true, ...more }), ks = steps0('I1'), pay = ks.find((k) => PL().costs.find((c) => c.mark === k.id).total > 0), { milestonesReached } = await import('../../backend/prjPlan.ts');
  const inv = { lines: [{ no: 10, investment: { ...main.lines[0].investment, kind: 'project', id: pid, pay: 'milestone', shares: undefined, wbs: W(1) } }] }, open = async () => (await milestonesReached(org, inv, [{ no: 10, value: 600 }])).part; assert.equal(await open(), 1, 'the receipt itself reached the paying milestone'); assert.deepEqual([PL().controls.find((k) => k.id === pay.id).done.by, track[pay.id].key], ['mems', 'delivered']); await assert.rejects(() => pl('act', 'OWNER', { id: pid, phase: 'F1', item: pay.id, action: 'mark_open', note: text }), /follows this by itself/); assert.ok(prj().history.some((h) => h.byName === 'MEMS' && h.action === 'followed the records'));
  // Site work: entered once with a photo, confirmed by someone else. MEMS works out the rest and closes the milestone.
  const now = new Date().toISOString().slice(0, 10), jpg = Buffer.from([255, 216, 255, 224, 0, 0, 0, 0]).toString('base64'), photo = async (u) => (await call('prj/files/upload', u, { owner: '', name: 'photo.jpg', mime: 'image/jpeg', data: jpg })).id, proof = (path, u, b) => call('prj/proof/' + path, u, { id: pid, ...b }), at = async (id) => (await pl('get', 'OWNER', { id: pid })).track[id].pct;
  const enter = async (u, kind, rows, more = {}) => (await proof('send', u, { kind, date: now, rows, files: [await photo(u)], confirm: true, ...more })).id, job = PL().activities.find((a) => a.id === act1).milestone, row = (qty, total = 40) => [{ id: act1, qty, total, unit: 'panels' }];
  await assert.rejects(() => enter('CLERK', 'site', row(10)), /not found|project team/); await assert.rejects(() => enter('ANN', 'site', row(50)), /are left/); await assert.rejects(() => enter('ANN', 'site', row(10), { files: [] }), /photo/); await assert.rejects(() => enter('ANN', 'site', [{ id: auto1.id, qty: 1, total: 1, unit: 'job' }]), /not proven this way/); await assert.rejects(() => enter('ANN', 'site', row(10), { date: '2020-01-01' }), /last month/);
  const one = await enter('ANN', 'site', row(20)); assert.equal(await at(act1), 0, 'nothing counts before it is confirmed'); await assert.rejects(() => proof('decide', 'ANN', { log: one, action: 'confirm', confirm: true }), /someone else/); await assert.rejects(() => proof('decide', 'CLERK', { log: one, action: 'confirm', confirm: true }), /not found|confirms it/); assert.ok(ADAPTERS.some((a) => a.key === 'prj.proof'));
  await proof('decide', 'OWNER', { log: one, action: 'confirm', confirm: true }); assert.deepEqual([await at(act1), await at(job)], [50, 50]); await assert.rejects(() => enter('ANN', 'site', row(25)), /20 panels are left/); await assert.rejects(() => enter('ANN', 'site', row(5, 60), { note: '' }), /why it changed/);
  const log2 = await enter('ANN', 'site', row(20)); await proof('decide', 'OWNER', { log: log2, action: 'return', note: text }); const log3 = await enter('ANN', 'site', row(20), { from: log2 }); assert.equal(get('prj_proofs/' + log2).status, 'withdrawn'); await proof('decide', 'OWNER', { log: log3, action: 'confirm', confirm: true }); assert.deepEqual([await at(act1), PL().controls.find((k) => k.id === job).done.by], [100, 'mems']);
  await assert.rejects(() => proof('decide', 'ANN', { log: log3, action: 'open', note: text }), /manager or the sponsor/); await proof('decide', 'SPON', { log: log3, action: 'open', note: text }); assert.deepEqual([await at(act1), PL().controls.find((k) => k.id === job).done ?? null], [50, null]); await proof('decide', 'SPON', { log: await enter('OWNER', 'site', row(20)), action: 'confirm', confirm: true }); assert.equal(await at(act1), 100);
  // One approval closes a milestone; no document is asked for, and it can be opened again.
  { const it = steps0('I1').find((k) => track[k.id]?.key === 'doc'), ok = (u, more = {}) => proof('approve', u, { items: [it.id], confirm: true, ...more }); await assert.rejects(() => enter('ANN', 'doc', [{ id: it.id }]), /closes with an approval/); await assert.rejects(() => ok('BEN'), /not found|approves it/); await assert.rejects(() => ok('OWNER', { confirm: false }), /Confirm/); await assert.rejects(() => ok('OWNER', { items: [act1] }), /not with an approval|done already/);
    const first = (await ok('OWNER')).id; assert.equal(PL().controls.find((k) => k.id === it.id).done.by, 'mems'); assert.deepEqual([get('prj_proofs/' + first).status, get('prj_proofs/' + first).decided.by], ['confirmed', 'OWNER']); await assert.rejects(() => ok('SPON'), /done already/); await proof('decide', 'SPON', { log: first, action: 'open', note: text }); assert.equal(PL().controls.find((k) => k.id === it.id).done ?? null, null); await ok('SPON'); assert.equal(await at(it.id), 100); assert.ok((await pl('get', 'OWNER', { id: pid })).approvePhases.length); }
  // A document is filed with its particulars and approved by someone else. What a supplier gives is not asked for before that supplier is there.
  { const st = (await pl('get', 'OWNER', { id: pid })).track, all = PL().controls.filter((k) => k.scope), it = all.find((k) => st[k.id]?.key === 'paper' && !st[k.id].wait && st[k.id].pct < 100 && !(st[k.id].need ?? []).length);
    const paper = { no: 'CERT-1', date: '2026-01-05', issuer: 'Inspection body', amount: '', expiry: '' }, file = (id, x = {}, more = {}) => enter('ANN', 'paper', [{ id }], { paper: { ...paper, ...x }, ...more });
    await assert.rejects(() => proof('approve', 'OWNER', { items: [it.id], confirm: true }), /needs its document/); await assert.rejects(() => file(it.id, { no: '' }), /number/); await assert.rejects(() => file(it.id, {}, { files: [] }), /Attach/); const sent = await file(it.id); await assert.rejects(() => file(it.id), /waits for its approval/); await assert.rejects(() => proof('decide', 'ANN', { log: sent, action: 'confirm', confirm: true }), /someone else/); await proof('decide', 'OWNER', { log: sent, action: 'confirm', confirm: true }); assert.equal(PL().controls.find((k) => k.id === it.id).done.by, 'mems'); }
  // Money of a milestone that people's entries closed waits for one person.
  { const doc = snapshot(`${r}/prj_projects/${pid}`), held = structuredClone(doc.data); held.plan.controls.find((k) => k.id === pay.id).done.hold = true; seed(`${r}/prj_projects/${pid}`, held); assert.equal(await open(), 0); assert.equal((await pl('get', 'OWNER', { id: pid })).marks[pay.id].pay, true); await assert.rejects(() => step('BEN', 'mark_pay', pay), /Waits for/); await step('OWNER', 'mark_pay', pay); assert.deepEqual([await open(), PL().controls.find((k) => k.id === pay.id).done.paid.by], [1, 'OWNER']); await assert.rejects(() => step('OWNER', 'mark_pay', pay), /No money/); }
  // An accepted milestone keeps its cost and its place.
  { const x = structuredClone(PL()), i = x.items.find((y) => y.id === 'I1'); i.shares = { '*': { [pay.id]: 60, [steps0('I1').find((k) => k.id !== pay.id).id]: 40 } }; await assert.rejects(() => pl('save', 'OWNER', { id: pid, plan: x }), /accepted/); }
  // Cost moved between log2 milestones of one phase: the project manager. A dearer scope asks both again.
  const own = structuredClone(PL()), four = own.items.find((i) => i.id === 'I5'), [a4, b4] = steps0('I5').slice(-2); four.shares = { '*': { [a4.id]: 40, [b4.id]: 60 } }; await assert.rejects(() => pl('save', 'ANN', { id: pid, phase: 'F1', plan: { ...own, phases: [{ ...own.phases[0], end: d(150) }] } }), /only that phase/);
  assert.equal((await pl('save', 'ANN', { id: pid, phase: 'F1', plan: own })).needs.level, 'lead'); assert.equal((await pl('send', 'ANN', { draft: pid + '__F1', confirm: true, note: text })).status, 'lead_review'); await assert.rejects(() => pl('decide', 'ANN', { id: pid + '__F1', action: 'approve', confirm: true }), /project manager/); await pl('decide', 'OWNER', { id: pid + '__F1', action: 'approve', confirm: true });
  assert.deepEqual([PL().rev, PL().costs.filter((c) => [a4.id, b4.id].includes(c.mark)).map((c) => c.total), PL().activities.find((x) => x.id === act1).parts[0].progress], [2, [40_000, 60_000], 100]);
  // A second phase above the budget: the sponsor, then the chart of authority. One new scope reaches over both phases.
  const two = structuredClone(PL()), a = two.phases[0]; two.phases.push({ ...a, id: 'F2', name: 'Second year', owner: { uid: 'CAT', name: 'CAT', outside: true }, start: d(150), end: d(260) }); two.items.push({ ...two.items.find((i) => i.id === 'I3'), id: 'I60', name: 'Machine guards', price: 250_000, line: '', split: [], milestone: '', shares: { '*': { K601: 40, K602: 60 } }, parts: [{ phase: 'F1', qty: 1 }] });
  two.controls.push({ id: 'K601', phase: 'F1', scope: 'I60', code: '', name: 'Guards delivered', days: 5 }, { id: 'K602', phase: 'F2', scope: 'I60', code: '', name: 'Guards tested', days: 5 });
  await assert.rejects(() => pl('save', 'OWNER', { id: pid, plan: two }), /Add the scope to the phase first/); two.items.at(-1).phases = ['F1', 'F2'];
  const s2 = await pl('save', 'OWNER', { id: pid, plan: two }); assert.deepEqual([s2.gaps, s2.needs.level, s2.needs.over, s2.notes.some((x) => /overlap/.test(x))], [[], 'authority', 250_000, true]); await placeWork(); assert.deepEqual(get('prj_plans/' + pid).plan.items.find((i) => i.id === 'I60').agreed, { F1: 40, F2: 60 }); await confirmAll('OWNER', 'SPON'); await pl('send', 'OWNER', { draft: pid, confirm: true, note: text }); assert.equal((await pl('decide', 'SPON', { id: pid, action: 'approve', confirm: true })).status, 'authority');
  await assert.rejects(() => pl('decide', 'HEAD', { id: pid, action: 'approve', confirm: true }), /approved by|not found/); for (const u of ['SPON', 'BOSS']) if (get('prj_plans/' + pid).status === 'authority') await pl('decide', u, { id: pid, action: 'approve', confirm: true });
  assert.deepEqual([PL().rev, PL().phases.length, steps0('I60').map((k) => [k.phase, PL().costs.find((c) => c.mark === k.id).total]), PL().phases[1].owner.status, (await projectRooms(org, pid)).working], [3, 2, [['F1', 100_000], ['F2', 150_000]], 'asked', 1_180_000]);
  // The same total with a part moved to the other phase: the sponsor decides.
  { const x = structuredClone(PL()); x.items.find((i) => i.id === 'I60').shares = { '*': { K601: 50, K602: 50 } }; assert.equal((await pl('save', 'OWNER', { id: pid, plan: x })).needs.level, 'sponsor'); }
  // An own category, milestone and activity are in the lists of every project from then on. Only the project manager or the setup adds them.
  { const own = (uid, list, entry) => pl('own', uid, { id: pid, list, entry }), text2 = { description: 'Own step of the works', active: true }; await assert.rejects(() => own('CLERK', 'controls', { ...text2, name: 'Own group', attrs: { stage: 'test' } }), /project manager|not found/);
    const cat = (await own('OWNER', 'controls', { ...text2, name: 'Own group', attrs: { stage: 'test' } })).entry, mark = (await own('OWNER', 'controls', { ...text2, name: 'Own milestone', category: cat.code, attrs: {} })).entry, group = (await own('OWNER', 'activities', { ...text2, name: 'Own works', attrs: {} })).entry, work = (await own('OWNER', 'activities', { ...text2, name: 'Own work', category: group.code, attrs: { mark: mark.code, days: '3' } })).entry; assert.deepEqual([cat.code, mark.code, group.code, work.code], ['KX01', 'KX01-X01', 'AX01', 'AX01-X01']);
    await assert.rejects(() => own('OWNER', 'controls', { ...text2, name: 'own MILESTONE', category: cat.code, attrs: {} }), /already/); await assert.rejects(() => own('OWNER', 'activities', { ...text2, name: 'Lost work', category: group.code, attrs: { mark: 'K99-99' } }), /milestone from the list/); const g = await pl('get', 'OWNER', { id: pid }); assert.ok(g.lists.activities.some((e) => e.code === 'AX01-X01' && e.attrs.mark === 'KX01-X01'));
    const stranger = structuredClone(PL()); stranger.items.at(-1).owner = { uid: 'BUYER', name: 'BUYER' }; await assert.rejects(() => pl('save', 'OWNER', { id: pid, plan: stranger }), /not in the project team/); }
  // The ready list of a confirmed scope, accepted once, saved with dates from the logic of the work, and made to fit.
  { const { readPlan, scheduled } = await import('../../src/shared/projectPlan.ts'), g = await pl('get', 'OWNER', { id: pid }), all = readyList(g.plan, g.plan.items.find((x) => x.id === 'I60'), g.lists, 1).flatMap((x) => x.marks), x = adopt(structuredClone(g.plan), 'I60', g.lists, { marks: all.filter((m) => m.on).map((m) => m.code), without: [], phases: {}, size: 1 }, d(0)); { const w = lay(x), f = x.phases.find((y) => y.id === 'F1'); f.end = d(Math.round((Date.parse(w.phases.find((y) => y.id === 'F1').last) - Date.parse(d(0))) / 86_400_000) - 20); } const r1 = await pl('save', 'OWNER', { id: pid, plan: x }), kept = get('prj_plans/' + pid).plan;
    assert.ok(kept.smart && kept.items.find((y) => y.id === 'I60').adopted && kept.activities.length > g.plan.activities.length + 30); assert.ok(!('owner' in kept.activities.at(-1)), 'empty fields are not stored'); assert.ok(r1.gaps.some((y) => /Choose how it fits/.test(y))); assert.match(get('prj_plans/' + pid).history.at(-1).note, /Added milestone/);
    const back = readPlan(kept), money = (p) => p.costs.reduce((t, c) => t + c.total, 0); assert.equal(money(back), money(g.plan), 'the money stays'); assert.deepEqual(scheduled(back).activities.map((a) => a.parts), back.activities.map((a) => a.parts));
    const longer = tryWay(back, 'longer'); assert.equal(longer.over, 0); const r2 = await pl('save', 'OWNER', { id: pid, plan: longer.plan }); assert.ok(!r2.gaps.some((y) => /Optimize plan/.test(y))); assert.equal(r2.needs.level, 'sponsor');
    assert.ok(Array.isArray((await pl('lead', 'OWNER', { id: pid })).leads)); assert.equal((await pl('get', 'OWNER', { id: pid, lists: false })).lists, null); await assert.rejects(() => pl('save', 'CLERK', { id: pid, plan: x }), /not found|project manager/); await pl('save', 'OWNER', { id: pid, plan: structuredClone(PL()) }); }
  // A person responsible for a phase finds it and accepts it without any right to projects.
  { const { rows } = await call('prj/requests/list', 'CAT', {}), row = rows.find((x) => x.source === 'phase'); assert.deepEqual([row.turn, row.link], [true, 'prj_ideas/' + pid]); assert.equal((await pl('get', 'CAT', { id: pid })).answer.F2.mine, true); assert.ok(await pl('get', 'BEN', { id: pid }), 'the person responsible for a scope opens the plan'); await assert.rejects(() => pl('get', 'BUYER', { id: pid })); }
  // An order above the money of its milestone waits, and an item without a group is asked for.
  const { needPlanPrice } = await import('../../backend/prjPlan.ts'), dear = { id: 'PO00000001-V1', data: { ...get('procurement_orders/PO00000001-V1'), baseTotal: 700_000, total: 700_000, lines: [{ ...get('procurement_orders/PO00000001-V1').lines[0], total: 700_000 }] } }; assert.match((await needPlanPrice(org, 'KES', dear)).join(' '), /needs 700,000 and .* has 600,000 left/); await needPlanPrice(org, 'KES', { ...dear, data: get('procurement_orders/PO00000001-V1') });
  await pl('ask', 'OWNER', { project: pid, item: 'I1', name: 'Robot dog', what: 'A group for inspection robots' }); await assert.rejects(() => pl('ask', 'OWNER', { action: 'answer', id: pid + '__I1', note: text }), /setup/);
  // Closing: refused while work or purchases are open.
  await assert.rejects(() => pl('act', 'ANN', { id: pid, phase: 'F1', action: 'ask_close', note: text, confirm: true }), /not received and paid/); await assert.rejects(() => call('prj/action', 'OWNER', { id: pid, action: 'request_gate', confirmed: true, control: PL().controls.filter((k) => k.check).at(-1).id }), /Every step|Not ready|First|before/); }

// ----- Each step reaches the right people, and a tester alone makes test records only -----
for (const k of ['prj.plan', 'prj.phase', 'prj.milestone', 'prj.group', 'prj.idea', 'prj.package', 'prj.asset_request', 'prj.cost_share']) assert.ok(ADAPTERS.some((a) => a.key === k), k);
await lists('LEAD', { action: 'rule', remove: true, version: (await lists('CLERK')).version, rule: { nodeId: 'LE01' }, note: text });
const solo = (await idea('save', 'TESTER', { idea: { ...raw, title: 'A trial of the process', proposals: [{ ...way1, rough: 1000 }], risks: [] } })).id; assert.equal(I(solo).testRecord, true);
await act('TESTER', solo, 'submit'); await act('TESTER', solo, 'head_confirm'); await act('TESTER', solo, 'score', { marks, note: text }); await act('TESTER', solo, 'promote');
await ppl('TESTER', solo, 'appoint', { uid: 'TESTER' }); await ppl('TESTER', solo, 'sponsor', { uid: 'SPON' }); await ppl('TESTER', solo, 'core_send', { core: { ...core, replaces: [] } }); await ppl('TESTER', solo, 'certify'); await ppl('TESTER', solo, 'plan_send', { needs: needs.slice(0, 1) }); await ppl('TESTER', solo, 'pick', { people: [{ needId: 'T1', uid: 'ANN' }] }); assert.equal((await ppl('TESTER', solo, 'accept', { index: 0, all: true })).complete, true);
await idea('case', 'TESTER', { id: solo, case: theCase }); await act('TESTER', solo, 'submit_case'); await ppl('TESTER', solo, 'judge', { marks: fits }); await act('TESTER', solo, 'finance_ok', { note: text });
while (I(solo).status === 'approval') await act('TESTER', solo, 'approve'); assert.equal(I(solo).status, 'funding');
const alone = async (kind, data) => { const x = (await ask1('TESTER', kind, data, { test: true })).id; let y; while (Q(x).status === 'open') y = await ok('TESTER', x); return y; }, kept = JSON.stringify(B());
await alone('total', { amount: 2_000_000, reserve: 0, currency: 'KES', rates: {} });
const plannedOnly = await alone('allocation', { id: solo, years: [{ fy: fyNow + 2, quarters: [200_000, 0, 0, 0] }] });
assert.equal(plannedOnly.result.plannedOnly, true); assert.equal(I(solo).status, 'funding', 'a future plan alone does not open an unfunded project');
const t = await alone('allocation', { id: solo, years: [{ fy: fyNow, quarters: q4(500_000) }] });
assert.equal(get('prj_projects/' + t.result.projectId).testRecord, true); assert.equal(get('prj_projects/' + t.result.projectId).funding.plan[0].quarters[0], 200_000); assert.equal(JSON.stringify(B()), kept, 'a test never touches the real budget'); assert.equal(get('prj_budgets/TEST_FY' + fyNow).allocs[t.result.projectId].name, 'A trial of the process');
const real = (await idea('save', 'CLERK', { idea: raw })).id; await act('CLERK', real, 'submit');
await assert.rejects(() => act('TESTER', real, 'head_confirm'), /Waits for HEAD/, 'test mode never skips a step of a real idea');

// ----- Every budget request: its own number, its own path -----
const other2 = (await idea('save', 'CLERK', { idea: { ...raw, title: 'Second small line', risks: [] } })).id; seed(r + '/prj_ideas/' + other2, { ...I(other2), status: 'case', core: {}, owner: { uid: 'OWNER', name: 'OWNER' }, sponsor: { uid: 'SPON', name: 'SPON' } });
const early = { id: other2, mode: 'work', lines: [svc('Reserve the long delivery press', 50_000)] }, e1 = (await ask1('OWNER', 'early', early)).id; assert.match(e1, /^ERL/);
const e2 = await through(e1, ['FIN']); assert.deepEqual([I(other2).early.amount, R(e2.result.requirementId).status, B().holds[e1].amount], [50_000, 'approved', 500]);
const n1 = (await ask1('OWNER', 'unbudgeted', { id: pid, amount: 40_000, emergency: true })).id; assert.equal(Q(n1).steps[0].key, 'need'); for (const u of ['SPON', 'FIN', 'BOSS']) await ok(u, n1);
assert.deepEqual([Q(n1).status, Q(n1).data.emergency, B().nodes.org.reserve, B().allocs[pid].quarters[qNow]], ['approved', true, 4_600, 1_130_000]); assert.equal((await listDocs(r + '/prj_entries')).map((x) => x.data).filter((x) => x.type === 'change' && x.data.budgetRef === n1).length, 1);
const acq = (await ask1('CLERK', 'acquisition', { idea: { ...raw, title: 'A second lathe', proposals: [{ ...way1, rough: 100_000 }] } })).id; await ok('HEAD', acq); const a2 = await through(acq, ['FIN']);
assert.deepEqual([I(a2.result.ideaId).status, I(a2.result.ideaId).head.byName, B().holds[acq].ideaId], ['committee', 'HEAD', a2.result.ideaId]);
await act('CHAIR', a2.result.ideaId, 'cancel', { note: text }); assert.equal(B().holds[acq], undefined, 'money kept for a cancelled idea returns');
const homeView = await bud('home', 'BUDG'); assert.deepEqual([homeView.projects.map((x) => x.id), homeView.view.org.amount], [[pid], 50_000]); assert.equal((await bud('home', 'CLERK')).levels.length, 0, 'others see no budget');
assert.equal((await projectRooms(org, pid)).hasBudget, true);
// Next year: its money can be taken early, a shift needs the owner of the money, and the year is closed by the rule.
await through((await ask1('BUDG', 'total', { amount: 20_000, reserve: 0, currency: 'USD', rates: { KES: 100 } }, { fy: fyNow + 1 })).id, ['FIN']);
const spare = 'PRJ_' + fyNow + '_000777'; seed(r + '/prj_projects/' + spare, { ...prj(), name: 'Older project', source: {}, studyIdea: '', studyCost: 0, plan: null, planNeeded: false, wbs: [], funding: null, budget: { base: 300_000, contingency: 0 } });
assert.ok((await bud('home', 'BUDG')).toFund.some((x) => x.id === spare)); await assert.rejects(() => pk('act', 'OWNER', { id: kid, action: 'submit', confirm: true }));
assert.equal((await projectRooms(org, spare)).funded, 0, 'an open project without budget buys nothing new');
await through((await ask1('BUDG', 'allocation', { id: spare, years: [{ fy: fyNow, quarters: q4(100_000) }, { fy: fyNow + 1, quarters: [200_000, 0, 0, 0] }] })).id); assert.equal((await projectRooms(org, spare)).funded, 100_000);
await through((await ask1('OWNER', 'early', { id: spare, mode: 'year', amount: 50_000 })).id, ['FIN']); assert.equal((await projectRooms(org, spare)).funded, 150_000);
const sh = (await ask1('BUDG', 'shift', { from: { project: spare }, to: { level: 'org' }, amount: 300 })).id; assert.deepEqual([Q(sh).steps[0].key, Q(sh).steps[0].uids], ['giver', ['SPON']]); for (const u of ['SPON', 'FIN', 'BOSS']) await ok(u, sh);
// ----- The whole budget is asked for by phase; whoever decides gives a part, suggests, and reviews it later -----
{ const w = 'PRJ_' + fyNow + '_000778', wi = 'IDEA_' + fyNow + '_000888', kept0 = JSON.parse(JSON.stringify(B())), d1 = `${fyNow}-01-01`, d2 = `${fyNow}-12-31`, A = () => B().allocs[w], total = (x) => Object.values(x).reduce((a, b) => a + b, 0);
  seed(r + '/prj_ideas/' + wi, { ...I(id), projectId: w, status: 'approved', case: { phases: [{ name: 'Build', start: d1, finish: d2, pct: 60 }, { name: 'Start', start: d1, finish: d2, pct: 40 }] } });
  seed(r + '/prj_projects/' + w, { ...prj(), name: 'Whole budget', source: { kind: 'idea', id: wi }, studyIdea: '', studyCost: 0, plan: null, planNeeded: false, wbs: [], funding: null, budget: { base: 100_000, contingency: 0 } });
  const q = (await ask1('OWNER', 'allocation', { id: w, phases: { F1: 5, F2: 5 } })).id; assert.deepEqual(Q(q).data, { id: w, phases: { F1: 60_000, F2: 40_000 } }, 'a first request is always for everything');
  const seen = await bud('get', 'BUDG', { id: q }); assert.deepEqual([seen.board.projects[0].cap, seen.board.projects[0].phases.map((x) => x.asked), seen.board.periods[0].amount], [100_000, [60_000, 40_000], B().nodes.org.amount]);
  await assert.rejects(() => bud('act', 'BUDG', { id: q, action: 'approve', confirm: true, amounts: { [w]: { F1: 10, F2: 10 } } }), /Say why/); await assert.rejects(() => bud('act', 'BUDG', { id: q, action: 'return', note: text, amounts: { [w]: { F9: 10 } } }), /phases of this project/);
  await bud('act', 'BUDG', { id: q, action: 'return', note: text, amounts: { [w]: { F1: 30_000, F2: 50_000 } } }); assert.deepEqual([Q(q).status, Q(q).suggestion.to, Q(q).data.phases.F1], ['returned', 80_000, 60_000]);
  await assert.rejects(() => bud('request', 'OWNER', { id: q, kind: 'allocation', fy: fyNow, data: { id: w, phases: { F1: 90_000, F2: 50_000 } }, why: text, confirm: true }), /approved project budget is 100,000/);
  await bud('request', 'OWNER', { id: q, kind: 'allocation', fy: fyNow, data: { id: w, phases: { F1: 30_000, F2: 50_000 } }, why: text, confirm: true }); assert.deepEqual([Q(q).status, Q(q).suggestion, total(Q(q).data.phases)], ['open', null, 80_000]);
  await ok('BUDG', q); await ok('SPON', q, { amounts: { [w]: { F1: 20_000, F2: 50_000 } }, note: text }); while (Q(q).status === 'open') await ok('BOSS', q);
  assert.deepEqual([A().phases, total(A().quarters), Q(q).adjusted[0].to, Q(q).asked.phases.F1], [{ F1: 20_000, F2: 50_000 }, 70_000, 70_000, 30_000], 'what the approver gave is what the project has');
  await assert.rejects(() => bud('board', 'OWNER', { id: w }), /that you can review/); const view = await bud('board', 'BOSS', { id: w, fy: fyNow }); assert.deepEqual([view.board.projects[0].cap, view.board.projects[0].phases.map((x) => x.asked)], [100_000, [20_000, 50_000]]);
  await assert.rejects(() => ask1('OWNER', 'review', { id: w, phases: { F1: 1, F2: 1 } }), /reviews it/); await assert.rejects(() => ask1('BOSS', 'review', { id: w, phases: { F1: 80_000, F2: 50_000 } }), /allows 100,000/); await assert.rejects(() => ask1('BOSS', 'review', { id: w, phases: { F1: 20_000, F2: 50_000 } }), /Nothing has changed/);
  const cut = await ask1('BOSS', 'review', { id: w, phases: { F1: 25_000, F2: 25_000 } }); assert.deepEqual([cut.approved, A().phases, total(A().quarters), get('prj_projects/' + w).history.at(-1).action], [true, { F1: 25_000, F2: 25_000 }, 50_000, 'budget reviewed'], 'the holder of the authority takes money back at once');
  const more = await ask1('BOSS', 'review', { id: w, phases: { F1: 40_000, F2: 25_000 } }); assert.equal(more.approved, undefined); assert.equal(A().phases.F1, 25_000, 'more money waits for a second person'); await assert.rejects(() => ok('BOSS', more.id), /asked for this/); await bud('act', 'BOSS', { id: more.id, action: 'withdraw' });
  const slow = await ask1('BUDG', 'review', { id: w, phases: { F1: 10_000, F2: 25_000 } }); assert.equal(slow.approved, undefined, 'whoever only prepares the budget needs an approval'); await through(slow.id); assert.deepEqual(A().phases, { F1: 10_000, F2: 25_000 });
  seed(r + '/prj_budgets/FY' + fyNow, kept0); seed(r + '/prj_projects/' + w, { ...get('prj_projects/' + w), status: 'cancelled' }); seed(r + '/prj_ideas/' + wi, { ...get('prj_ideas/' + wi), status: 'cancelled' }); }
assert.deepEqual([B().allocs[spare].quarters[qNow], (await projectRooms(org, spare)).working], [70_000, 270_000]);
// A returned budget request comes back to the person who returned it. Its files are changed while it is returned, and never after.
{ const big = { amount: 70_000, reserve: 5_000, currency: 'USD', rates: { KES: 100 } }, files = (path, uid, body) => call('prj/files/' + path, uid, body), pdf = { name: 'plan.pdf', mime: 'application/pdf', data: Buffer.from('%PDF-1.4 plan').toString('base64') };
    await assert.rejects(() => files('upload', 'BUDG', { ...pdf, mime: 'image/png' }), /not what its name says/); const f1 = (await files('upload', 'BUDG', pdf)).id; await assert.rejects(() => ask1('BUDG', 'total', big, { files: ['f_aaaaaaaaaaaaaaaa'] }), /not yours/);
    const open = (await listDocs(r + '/prj_budget_requests')).find((x) => x.data.kind === 'total' && x.data.status === 'open')?.id ?? (await ask1('BUDG', 'total', big, { files: [f1] })).id; await ok('FIN', open); await ok('SPON', open);
    await assert.rejects(() => files('upload', 'BUDG', { ...pdf, owner: open }), /cannot be changed/); await files('upload', 'BOSS', { ...pdf, name: 'remark.pdf', owner: open });
    await bud('act', 'BOSS', { id: open, action: 'return', note: text }); const next = (await files('upload', 'BUDG', { ...pdf, name: 'plan 2.pdf', owner: open, ...(get('prj_files/' + f1).owner === open ? { replaces: f1 } : {}) })).id; assert.ok(next);
    await ask1('BUDG', 'total', { ...big, amount: 90_000 }, { id: open }); assert.deepEqual([Q(open).steps.map((x) => x.status), Q(open).changed.after.length], [['approved', 'approved', 'pending'], 2]);
    await assert.rejects(() => files('remove', 'BUDG', { id: next, note: text }), /cannot be changed/); assert.ok((await files('list', 'BOSS', { owner: open })).files.some((x) => x.status === 'live')); await assert.rejects(() => files('list', 'CLERK', { owner: open }), /not found/); await bud('act', 'BOSS', { id: open, action: 'reject', note: text }); }
if (qNow === 3) { const yc = (await ask1('BUDG', 'close', { extra: { [spare]: 20_000 } })).id; await through(yc, ['FIN']); assert.deepEqual([B().closed, B(fyNow + 1).allocs[spare].carriedIn, B().allocs[spare].returned], [true, 20_000, 100_000]); }
// Disposal: the asset team plans it, and the record opens in Asset Management.
const ds = (await ask1('HEAD', 'disposal', { tags: [plan.tags[1]] })).id; assert.deepEqual(Q(ds).steps.map((x) => x.key), ['assets', 'finance']); const ways = (await bud('get', 'ASSET', { id: ds })).methods;
await assert.rejects(() => ok('ASSET', ds, { plan: { method: 'x' } }), /disposed of/); await ok('ASSET', ds, { plan: { method: ways[0].code, date: d(5), value: 100_000, proceeds: 90_000, costs: 1_000 } }); assert.equal(Q(ds).steps.at(-1).key, 'level');
const dsp = await through(ds, ['FIN']); assert.match(dsp.result.opened[0].code, /^DSP_/); assert.equal(dsp.problem, '');
const other = (status) => scopeElsewhere([{ id: 'A', status, lots: [{ covers: ['equipment'] }], notNeeded: { it: 'Not in this project' } }], 'B');
assert.deepEqual(other('released'), { equipment: 'In another package', it: 'Not in this project' }, 'a further package asks only for what is not settled yet'); assert.deepEqual(other('draft'), {}); assert.deepEqual(other('cancelled'), {});
assert.ok((await call('prj/requests/list', 'BEN', {})).rows.some((x) => x.source === 'phase'), 'the person responsible for a scope finds the project in the requests');
// A plan written before scopes had milestones is moved once, with the same money. The old one stays in the versions.
{ const id = `PRJ_${fyNow}_000779`, ph = structuredClone(PL().phases[0]), old = { rev: 4, phases: [ph], controls: [{ id: 'K1', phase: 'F1', code: '', name: 'Contract signed' }, { id: 'K2', phase: 'F1', code: '', name: 'Site ready' }], activities: [{ id: 'T-001', milestone: 'K1', name: 'Buy it', days: 5, parts: [{ phase: 'F1', start: ph.start, end: ph.end, progress: 0 }] }], costs: [{ id: 'M7', activity: 'T-001', wbs: '7', name: 'Buy it', parts: [{ phase: 'F1', pct: 100, start: ph.start, end: ph.end }] }], items: [{ id: 'I1', kind: 'service', name: 'Moving', price: 900, parts: [{ phase: 'F1', qty: 1 }], split: [{ on: 'M7', pct: 100 }] }, { id: 'I2', kind: 'service', name: 'Fitting', price: 100, parts: [{ phase: 'F1', qty: 1 }], split: [{ on: 'M7', pct: 100 }] }] };
  seed(`${r}/prj_projects/${id}`, { ...prj(), name: 'Older plan', wbs: [{ code: '7', name: 'Buy it', budget: 1000 }], plan: old, history: [] }); await pl('get', 'OWNER', { id }); await pl('get', 'OWNER', { id }); const now = get('prj_projects/' + id);
  assert.deepEqual([now.plan.form, now.plan.costs.reduce((s, c) => s + c.total, 0), now.history.filter((h) => /moved to scopes/.test(h.action)).length, now.wbs.reduce((s, w) => s + w.budget, 0)], [2, 1000, 1, 1000]); assert.ok(now.plan.check.length); await assert.rejects(() => pl('act', 'SPON', { id, action: 'checked', item: 'all' }), /project manager/); await pl('act', 'OWNER', { id, action: 'checked', item: 'all' }); assert.equal((get('prj_projects/' + id).plan.check ?? []).length, 0); }
// The approved project plan offers each detailed scope line to purchasing with its own amount and reference.
const scopeProject = `PRJ_${fyNow}_000778`, detailedPlan = structuredClone(PL()), scopeItem = detailedPlan.items.find((i) => i.id === 'I5'), service = svc('Specialist work', 100);
scopeItem.scope = { estimate: 'detailed', lines: [
    { id: 'L1', kind: 'service', name: 'Installation', category: service.categoryCode, subcategory: service.subcategoryCode, mode: 'fixed', quantity: 1, unitPrice: 100 },
    { id: 'L2', kind: 'labor', name: 'Mechanical specialist', category: service.categoryCode, subcategory: service.subcategoryCode, mode: 'hours', specialization: 'Mechanical specialist', baseRate: 10, normalHours: 2, overtimeHours: 2, overtimeFactor: 1.5, doubleHours: 1, doubleFactor: 2 },
    { id: 'L3', kind: 'service', name: 'Included in contract', category: service.categoryCode, subcategory: service.subcategoryCode, mode: 'included' },
] };
seed(`${r}/prj_projects/${scopeProject}`, { ...prj(), name: 'Scope estimate', plan: detailedPlan });
assert.deepEqual(await pl('line-logs', 'OWNER', { id: scopeProject, scope: scopeItem.id, line: 'L1' }), { line: [], scope: [] }, 'old estimates do not invent line history');
await assert.rejects(() => pl('line-logs', 'SETUP', { id: scopeProject, scope: scopeItem.id, line: 'L1' }), /not found/);
const priorPlanEvent = [...prj().history].reverse().find((h) => ['phase plan approved', 'phase plan changed'].includes(h.action));
assert.ok(priorPlanEvent, 'the approved plan has a project version');
const priorPlanVersion = `${r}/prj_projects/${scopeProject}/versions/${String(priorPlanEvent.version).padStart(6, '0')}`;
seed(priorPlanVersion, { snapshot: { plan: detailedPlan } });
const offered = (await pk('get', 'OWNER', { id: scopeProject })).planItems.filter((l) => l.id === scopeItem.id);
assert.deepEqual(offered.map((l) => [l.line, l.kind, l.budget]), [['L1', 'service', 100], ['L2', 'service', 70]]);
assert.ok(offered.every((l) => l.scopeName === scopeItem.name));
const scopeChange = structuredClone(get(`prj_projects/${scopeProject}`).plan), revised = scopeChange.items.find((i) => i.id === scopeItem.id);
revised.scope.lines.find((l) => l.id === 'L2').parentId = 'L1'; 
{ const lens = await import('../../backend/finCore.ts'), le = lens.leOf(await lens.unitsOf(org), prj().nodeId); seed(`${r}/fin_taxes/${le.id}`, { regimes: [{ code: 'VAT', name: 'Value added tax', kind: 'vat', onTop: true, appliesTo: ['purchase'], covers: ['service', 'labor'], active: true, rates: [{ code: 'STD', name: 'Standard', rate: 10, validFrom: '2020-01-01', validTo: '' }, { code: 'OLD', name: 'Old', rate: 5, validFrom: '2010-01-01', validTo: '2019-12-31' }] }, { code: 'DUTY', name: 'Import duty', kind: 'duty', appliesTo: ['purchase'], covers: ['asset'], active: true, rates: [{ code: 'STD', name: 'Standard', rate: 25, validFrom: '2020-01-01', validTo: '' }] }] }); }
const vat = (code = 'VAT.STD') => [{ code, name: 'made up', rate: 1, on: 'cost', held: true }], one = (id) => revised.scope.lines.find((l) => l.id === id);
await assert.rejects(() => pl('save', 'OWNER', { id: scopeProject, plan: scopeChange }), /choose its taxes, or that none applies/);
one('L1').taxes = vat('VAT.OLD'); one('L2').taxes = vat(); await assert.rejects(() => pl('save', 'OWNER', { id: scopeProject, plan: scopeChange }), /not a tax in force/);
one('L1').taxes = vat('DUTY.STD'); await assert.rejects(() => pl('save', 'OWNER', { id: scopeProject, plan: scopeChange }), /does not apply to this kind/); one('L1').taxes = vat();
revised.scope.taxes = [{ id: 'X1', name: 'Typed tax', basis: 'percent', value: 10 }]; await assert.rejects(() => pl('save', 'OWNER', { id: scopeProject, plan: scopeChange }), /taxes of Finance/); delete revised.scope.taxes;
await pl('save', 'OWNER', { id: scopeProject, plan: scopeChange });
{ const h = await pl('line-logs', 'OWNER', { id: scopeProject, scope: scopeItem.id, line: 'L1' }); assert.deepEqual([h.line[0].action, h.line[0].sections, h.line[0].from, h.line[0].to], ['updated', ['Taxes'], 100, 110]); assert.ok((await pl('get', 'OWNER', { id: scopeProject })).scopeStates[scopeItem.id].lineSerial >= 3); }
assert.equal((await pl('get', 'OWNER', { id: scopeProject })).approvedScopes[scopeItem.id].scope.lines[0].taxes, undefined, 'pending taxes must not replace the in-force costs');
{ const r = (await pl('get', 'OWNER', { id: scopeProject })).scopeRevisions.find((x) => x.id === scopeItem.id); assert.deepEqual([r.status, r.previous, r.proposed], ['draft', 170, 187]); const t = get('prj_plans/' + scopeProject).plan.items.find((i) => i.id === scopeItem.id).scope.lines.find((l) => l.id === 'L1').taxes[0]; assert.deepEqual(t, { code: 'VAT.STD', name: 'Value added tax, Standard', rate: 10, on: 'running', held: false }, 'the rate comes from Finance, not from the browser'); const st = (await pl('get', 'OWNER', { id: scopeProject })).scopeStates[scopeItem.id]; assert.deepEqual([st.current, st.proposed, st.needsReason, st.taxGap, st.reviews[0].from, st.reviews[0].to], [170, 17, true, '', 170, 187]); await assert.rejects(() => pl('scope', 'OWNER', { id: scopeProject, action: 'confirm', confirm: true, items: [{ id: scopeItem.id, amount: 187 }] }), /Give the reason/); }
await placeWork(scopeProject);
for (const u of ['OWNER', 'SPON']) await pl('scope', u, { id: scopeProject, action: 'confirm', confirm: true, note: text, items: [{ id: scopeItem.id, amount: 187 }] });
{ const st = (await pl('get', 'OWNER', { id: scopeProject })).scopeStates[scopeItem.id]; assert.deepEqual([st.status, st.toSend, st.stop, st.mine], ['confirmed', true, '', false], 'agreed by both, and the changed plan still has to be sent'); }
assert.equal((await pl('line-logs', 'OWNER', { id: scopeProject, scope: scopeItem.id, line: 'L1' })).scope.filter((x) => /approved by|confirmed by/.test(x.action)).length, 2, 'scope decisions are clearly separate from line edits');
assert.equal((await pl('get', 'OWNER', { id: scopeProject })).approvedScopes[scopeItem.id].scope.lines[0].taxes, undefined, 'dual signature does not put a revised plan in force');
await pl('send', 'OWNER', { draft: scopeProject, confirm: true, note: text });
assert.equal((await pl('get', 'OWNER', { id: scopeProject })).scopeRevisions.find((x) => x.id === scopeItem.id).status, 'sponsor_review');
await pl('decide', 'SPON', { id: scopeProject, action: 'reject', note: text });
{ const r = (await pl('get', 'OWNER', { id: scopeProject })).scopeRevisions.find((x) => x.id === scopeItem.id); assert.deepEqual([r.status, r.previous, r.proposed], ['rejected', 170, 187]); assert.equal(r.reason, text); }
assert.equal(get(`prj_projects/${scopeProject}`).plan.items.find((i) => i.id === scopeItem.id).scope.lines[0].taxes, undefined, 'rejection keeps the approved estimate'); assert.equal(get(`prj_scopes/${scopeProject}__${scopeItem.id}`).rejected, 187, 'the refused cost is kept');
await pl('save', 'OWNER', { id: scopeProject, plan: scopeChange }); await pl('send', 'OWNER', { draft: scopeProject, confirm: true, note: text }); await pl('decide', 'SPON', { id: scopeProject, action: 'approve', confirm: true });
for (const uid of ['SPON', 'BOSS']) if (get('prj_plans/' + scopeProject).status === 'authority') await pl('decide', uid, { id: scopeProject, action: 'approve', confirm: true });
{ const r = (await pl('get', 'OWNER', { id: scopeProject })).scopeRevisions.find((x) => x.id === scopeItem.id); assert.deepEqual([r.status, r.previous, r.proposed], ['applied', 170, 187]); }
assert.equal((await pl('get', 'OWNER', { id: scopeProject })).approvedScopes[scopeItem.id].scope.lines[0].taxes[0].rate, 10, 'the approved plan becomes the source after it is applied');
// Plans approved before scope baselines existed can recover them from a matching project version.
{ const path = `${r}/prj_plans/${scopeProject}`, saved = get(`prj_plans/${scopeProject}`), legacy = { ...saved }; delete legacy.scopeBefore; seed(path, legacy);
  const recovered = (await pl('get', 'OWNER', { id: scopeProject })).scopeRevisions.find((x) => x.id === scopeItem.id); assert.deepEqual([recovered.status, recovered.previous, recovered.proposed], ['applied', 170, 187]);
  seed(priorPlanVersion, { snapshot: { plan: { ...detailedPlan, rev: 999 } } }); assert.equal((await pl('get', 'OWNER', { id: scopeProject })).scopeRevisions.find((x) => x.id === scopeItem.id), undefined, 'never invent a previous value from a different revision'); seed(path, saved); }
{ const rows = (await pk('get', 'OWNER', { id: scopeProject })).planItems.filter((x) => x.id === scopeItem.id); assert.deepEqual(rows.map((x) => [x.line, x.kind, x.budget]), [['L1', 'service', 187]]); assert.match(rows[0].note, /Mechanical specialist/); }
// A requirement comes from the catalogue only, with the attributes chosen for this stage and no others.
{ const { specOf } = await import('../../backend/purchaseRequirements.ts'), sample = Object.assign(Array.from((await activeDictionary()).classes.values()).find((c) => c.code === cls.code), { subcategoryCode: 'SAMPLE' }), spec = await specOf('asset', sample.code), must = spec.attributes, base = structuredClone(get(`prj_projects/${scopeProject}`).plan), at = base.items.find((i) => i.id === scopeItem.id), line = { id: 'L9', kind: 'asset', name: 'Filler', category: spec.categoryCode, subcategory: spec.subcategoryCode, itemCode: spec.code, quantity: 1, unitPrice: 5, mode: 'fixed', taxes: [], attributes: {}, extraAttributes: [] }, tryLine = (more) => { const plan = structuredClone(base); plan.items.find((i) => i.id === at.id).scope.lines.push({ ...line, ...more }); return pl('save', 'OWNER', { id: scopeProject, plan }); }, saved = () => get('prj_plans/' + scopeProject).plan.items.find((i) => i.id === at.id).scope.lines.find((l) => l.id === 'L9');
  await assert.rejects(() => tryLine({}), /choose the attributes that matter/); if (must.length) await assert.rejects(() => tryLine({ relevant: [must[0].code] }), /fill in/); await assert.rejects(() => tryLine({ relevant: [], itemCode: 'NOT-THERE' }), /not in this category/); await assert.rejects(() => tryLine({ relevant: [], extraAttributes: [{ name: 'Own', value: '1', unit: '' }] }), /from the catalogue/); await assert.rejects(() => tryLine({ itemCode: '' }), /choose the entry/);
  await tryLine({ relevant: ['MADE-UP'], attributes: { 'MADE-UP': 'x' } }); assert.deepEqual([saved().relevant, saved().attributes], [[], {}], 'mandatory ones may wait; unknown ones are dropped'); }
// A scope that is not needed is disabled with its cost, never deleted. Its first cost and its reviews stay.
{ const plan = structuredClone(get(`prj_projects/${scopeProject}`).plan), it = plan.items.find((i) => i.id === scopeItem.id), cost = 187, scopesDoc = () => get(`prj_scopes/${scopeProject}__${scopeItem.id}`);
  it.off = { reason: 'short' }; await assert.rejects(() => pl('save', 'OWNER', { id: scopeProject, plan }), /at least 10 characters/); it.off = { reason: text, by: 'SPON', byName: 'x', at: 'x' }; await pl('save', 'OWNER', { id: scopeProject, plan });
  const now = get('prj_plans/' + scopeProject).plan.items.find((i) => i.id === scopeItem.id), st = (await pl('get', 'OWNER', { id: scopeProject })).scopeStates[scopeItem.id]; assert.deepEqual([now.off.by, st.current, st.proposed, st.reviews[0].action, scopesDoc().status], ['OWNER', cost, -cost, 'scope disabled', 'disabled']); assert.ok(now.scope.lines.length > 0);
  const row = (await call('prj/steps', 'OWNER', { id: scopeProject })).scopes.find((x) => x.id === scopeItem.id); assert.deepEqual([row.off, row.initial, row.current, row.proposed, row.rejected], [true, st.initial, cost, -cost, 187]);
  await pl('save', 'OWNER', { id: scopeProject, plan: { ...plan, items: plan.items.filter((i) => i.id !== scopeItem.id) } }); assert.ok(get('prj_plans/' + scopeProject).plan.items.some((i) => i.id === scopeItem.id && i.off), 'a missing scope comes back disabled');
  delete it.off; await pl('save', 'OWNER', { id: scopeProject, plan }); assert.equal((await pl('get', 'OWNER', { id: scopeProject })).scopeStates[scopeItem.id].status, 'confirmed'); }
{ const logs = await pl('line-logs', 'OWNER', { id: scopeProject, scope: scopeItem.id, line: 'L9' }), state = (await pl('get', 'OWNER', { id: scopeProject })).scopeStates[scopeItem.id]; assert.deepEqual(logs.line.slice(0, 2).map((x) => x.action), ['removed', 'added']); assert.ok(state.lineSerial >= 9, 'a removed requirement keeps its number reserved'); }
// A labor entry with its lines is checked in its form before it enters the plan, by the same rules as saving.
{ const it = structuredClone(get(`prj_projects/${scopeProject}`).plan).items.find((i) => i.id === scopeItem.id), trade = (id, name) => ({ id, name, by: 'hour', rate: 10 }), crew = (id, t) => ({ id, name: `Line ${id}`, trade: t, shift: 'S1', people: 1, start: '2027-01-04', end: '2027-01-08' }), labor = { ...JSON.parse(JSON.stringify(DEFAULT_LABOR)), start: '2027-01-04', end: '2027-01-08', trades: [trade('T1', 'Electrician')], crews: [crew('C1', 'T1')] }, two = { ...labor, trades: [...labor.trades, trade('T2', 'Helper')], crews: [...labor.crews, crew('C2', 'T2')] };
  const check = (parts, plan, uid = 'OWNER') => { const item = structuredClone(it); item.scope.lines.push({ id: 'L8', kind: 'labor', name: 'Labor for installation', parentId: 'L1', parts, ...(plan ? { labor: plan } : {}) }); return pl('check', uid, { id: scopeProject, item }); }, one = { id: 'C1', specialization: 'Electrician', mode: 'hours', baseRate: 10, normalHours: 2 };
  await assert.rejects(() => check([]), /at least one labor line/); await assert.rejects(() => check([{ ...one, taxes: vat() }]), /labor plan first/); await assert.rejects(() => check([], { ...labor, crews: [] }), /at least one labor line/); await assert.rejects(() => check([], { ...labor, trades: [], crews: [] }), /specializations and their rates/); await assert.rejects(() => check([], labor), /Electrician: choose its taxes/); await assert.rejects(() => check([{ ...one, taxes: vat('DUTY.STD') }], labor), /does not apply/); await assert.rejects(() => check([{ ...one, taxes: [] }], labor, 'CLERK'), /not found|Only the project manager/);
  const before = JSON.stringify(get('prj_plans/' + scopeProject)); assert.deepEqual(await check([{ ...one, taxes: vat() }, { ...one, id: 'C2', specialization: 'Helper', taxes: [] }], two), { ok: true }); assert.equal(JSON.stringify(get('prj_plans/' + scopeProject)), before, 'checking writes nothing'); }
// The projects page: core milestones and scope costs of every project, and the reason when nobody can confirm.
{ const l = await call('prj/list', 'OWNER', {}), x = l.projects.find((y) => y.id === scopeProject), rows = (await call('prj/steps', 'OWNER', { id: scopeProject })).scopes, add = (k) => Math.round(rows.reduce((t, y) => t + y[k], 0) * 100) / 100;
  assert.deepEqual([x.scopes.initial, x.scopes.current, x.scopes.proposed, x.scopes.rejected], ['initial', 'current', 'proposed', 'rejected'].map(add)); assert.ok(x.core.total > 0 && x.core.percent >= 0 && x.core.percent <= 100); assert.equal(l.view.currency, x.currency);
  const path = `${r}/prj_projects/${scopeProject}`, saved = get(`prj_projects/${scopeProject}`); seed(path, { ...saved, sponsor: saved.manager }); const st = Object.values((await pl('get', 'OWNER', { id: scopeProject })).scopeStates); assert.ok(st.some((y) => /Two different people/.test(y.stop)) || st.every((y) => y.status === 'confirmed' || !(y.amount > 0)));
  await assert.rejects(() => pl('scope', 'OWNER', { id: scopeProject, action: 'confirm', confirm: true, note: text, items: [{ id: scopeItem.id, amount: 1 }] }), /Two different people/); seed(path, saved); }
// What waits for a person in the project, how quickly people answer, and hiding a scope without touching its cost.
{ const mine = (uid) => call('prj/my-actions/list', uid, { id: scopeProject }), eng = (uid) => call('prj/engagement/get', uid, { id: scopeProject }), path = `${r}/prj_scopes/${scopeProject}__${scopeItem.id}`, saved = structuredClone(get(`prj_scopes/${scopeProject}__${scopeItem.id}`)), state = async () => (await pl('get', 'OWNER', { id: scopeProject })).scopeStates[scopeItem.id];
  seed(path, { ...saved, status: 'open', amount: null, signature: '', manager: null, sponsor: null, pending: null, returned: null, history: [{ at: '2026-01-01T00:00:00.000Z', by: 'OWNER', byName: 'x', action: 'scope changed', note: '' }] });
  const st = await state(), task = (l) => l.actions.find((x) => x.link === `scope:${scopeItem.id}`); if (st.mine) { const a = task(await mine('OWNER')); assert.ok(a.late && a.hours > 1000 && a.amount === st.amount); assert.ok(task(await mine('SPON')), 'the sponsor has the same scope to confirm'); assert.equal(task(await mine('CLERK').catch(() => ({ actions: [] }))), undefined, 'nobody else has'); }
  await pl('scope', 'OWNER', { id: scopeProject, action: 'hide', items: [{ id: scopeItem.id }] }); const hid = await state(); assert.deepEqual([hid.hidden, hid.amount, hid.status, hid.reviews[0].action], [true, st.amount, st.status, 'scope hidden from the list']); if (st.mine) assert.ok(task(await mine('OWNER')), 'hiding never removes an action');
  await assert.rejects(() => pl('scope', 'CLERK', { id: scopeProject, action: 'hide', items: [{ id: scopeItem.id }] })); assert.equal((await pl('scope', 'OWNER', { id: scopeProject, action: 'show', items: [{ id: scopeItem.id }] })).changed, 1); assert.equal((await state()).hidden, false);
  if (st.mine) { await pl('scope', 'OWNER', { id: scopeProject, action: 'confirm', confirm: true, note: text, items: [{ id: scopeItem.id, amount: st.amount }] }); assert.equal(task(await mine('OWNER')), undefined, 'answered'); const e = await eng('OWNER'), me = e.people.find((x) => x.uid === 'OWNER'); assert.ok(e.all && me.answered >= 1 && me.longest > 1000 && me.onTime < me.answered); assert.ok(e.waiting.some((x) => x.uid === 'SPON' && x.hours < 1), 'the sponsor clock starts with the answer of the manager'); }
  const d = (await eng('OWNER')).delivery.milestones; assert.equal(d.onTime + d.doneLate + d.late + d.ahead, d.dated); { const c = await eng('CLERK'); assert.equal(c.all, false); assert.ok([...c.people, ...c.waiting].every((x) => x.uid === 'CLERK'), 'other people keep their figures to themselves, the project manager and the sponsor'); } seed(path, saved); }
// The whole plan on paper, and the figures of a first plan that is still being written.
{ const { planBook } = await import('../../backend/prjPlanPaper.ts'), { planPdf } = await import('../../backend/planPdf.ts'), { PDFDocument } = await import('pdf-lib'), { planTotal } = await import('../../src/shared/projectPlan.ts');
  const stamp = { orgName: 'Test organization', logo: '', printId: 'MC-TEST-TEST-TEST', printedBy: 'OWNER', printedAt: new Date().toISOString(), printedLocal: 'today', fingerprint: 'a'.repeat(64), signature: 'x', url: 'https://example.test/#/copy/x' };
  const { book } = await planBook(ctx('OWNER'), pid); assert.deepEqual([book.state, book.phases.length, book.marks.length > 0, book.chart.length > book.overview.length, book.finalApproval?.name !== undefined], ['final', PL().phases.length, true, true, true]);
  assert.ok(book.approvals.some((a) => a[0] === 'Phase plan') && book.people.some((x) => /Project manager/.test(x[1])) && book.history.length > 5); assert.equal(Math.round(book.phases.reduce((n, f) => n + f.money, 0)), Math.round(planTotal(PL())));
  const made = await planPdf(book, stamp), doc = await PDFDocument.load(made); assert.ok(doc.getPageCount() > 12 && doc.getKeywords().includes(stamp.printId)); if (process.env.PLAN_PDF) (await import('node:fs')).writeFileSync(process.env.PLAN_PDF, made);
  await assert.rejects(() => planBook(ctx('SETUP'), pid), /not found/i, 'only people who may open the plan');
  const id = `PRJ_${fyNow}_000779`, { plan: _in, ...rest } = structuredClone(prj()), next = structuredClone(PL()); seed(`${r}/prj_projects/${id}`, { ...rest, name: 'First plan', planNeeded: true }); seed(`${r}/prj_plans/${id}`, { projectId: id, status: 'draft', phase: '', plan: next, baseRev: 0, by: 'OWNER', byName: 'OWNER', steps: [], history: [] });
  const st = await call('prj/steps', 'OWNER', { id }); assert.equal(Math.round(st.cells.reduce((n, c) => n + c.money, 0)), Math.round(planTotal(next)), 'not ordered yet follows the plan being written'); const early = await planBook(ctx('OWNER'), id); assert.deepEqual([early.book.state, early.book.mark, early.book.finalApproval], ['pending', 'Draft, not approved', null]); await planPdf(early.book, stamp); }
// The request for proposal of one scope: written, approved by four, and raised in Procurement.
{ const rf = (path, uid, body) => call('prj/rfp/' + path, uid, body), items = PL().items.filter((i) => !i.off); let done = '';
  void items; void done; assert.ok((await rf('get', 'OWNER', { id: pid, scope: 'I1' })).elsewhere, 'a scope with an order is not bought twice'); const other = `PRJ_${fyNow}_000780`; seed(`${r}/prj_projects/${other}`, { ...structuredClone(prj()), testRecord: true, name: 'One scope' }); { const c = get(`prj_scopes/${pid}__I3`); seed(`${r}/prj_scopes/${other}__I3`, { ...c, projectId: other }); for (const b of await listDocs(`${r}/prj_budgets`)) if (b.data.allocs?.[pid]) seed(`${r}/prj_budgets/TEST_${b.id}`, { ...b.data, testRecord: true, allocs: { [other]: b.data.allocs[pid] } }); } const at = { id: other, scope: 'I3' }, g = await rf('get', 'OWNER', at); assert.deepEqual([g.edit, g.status, g.elsewhere], [true, 'draft', '']);
  const brief = { ...g.brief, visit: false, needBy: new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10), weights: { technical: 50, supplier: 20, price: 20 } }; await assert.rejects(() => rf('save', 'CLERK', { ...at, brief }), /project team writes|not found/i); const { id } = await rf('save', 'OWNER', { ...at, brief }), doc = () => get('prj_rfps/' + id), go = (uid, action, more = {}) => rf('act', uid, { rfp: id, action, confirm: true, ...more });
  await assert.rejects(() => go('OWNER', 'send'), /add up to 90/); const r0 = await rf('get', 'OWNER', at); await assert.rejects(() => rf('save', 'OWNER', { ...at, rev: 'old', brief }), /Someone else/); await rf('save', 'OWNER', { ...at, rev: r0.rev, brief: { ...brief, weights: { technical: 50, supplier: 20, price: 30 } } });
  // A unit that the scope left open is chosen here, with every open point leading to its place. The scope stays confirmed.
  { const pp = get('prj_projects/' + other), bare = structuredClone(pp), x = bare.plan.items.find((y) => y.id === 'I3'), strip = (l) => { l.unit = 'GONE'; l.unitName = ''; }; if (x.scope?.lines?.length) x.scope.lines.forEach(strip); else x.uom = 'GONE'; seed(`${r}/prj_projects/${other}`, bare); const q = await rf('get', 'OWNER', at), need = q.gaps.filter((y) => y.to === 'unit');
    assert.ok(need.length && q.needUnits.length === need.length && need.every((y) => q.needUnits.some((u) => u.line === y.id)), JSON.stringify([q.gaps, q.needUnits.length])); await assert.rejects(() => go('OWNER', 'send'), /The unit of/); await assert.rejects(() => rf('save', 'OWNER', { ...at, rev: q.rev, brief: q.brief, units: { [need[0].id]: 'NOPE' } }), /choose one of the units/);
    const units = Object.fromEntries(q.needUnits.map((u) => [u.line, u.groups[0].units[0].code])); await rf('save', 'OWNER', { ...at, rev: q.rev, brief: q.brief, units }); const z = await rf('get', 'OWNER', at); assert.deepEqual(z.gaps.filter((y) => y.to === 'unit' || y.to === 'line'), []); assert.match(doc().history.at(-1).note, /Unit: /); assert.match(z.code, /-S03-RFP1$/); assert.deepEqual(z.brief.questions.map((y) => y.code), q.brief.questions.map((y) => y.code)); }
  { const path = `${r}/prj_projects/${other}`, was = snapshot(path).data, x = structuredClone(was), k = x.plan.controls.find((y) => y.scope === 'I3' && !y.done); k.code = 'K10-04'; seed(path, x); const st = (await pl('get', 'OWNER', { id: other })).track[k.id]; assert.deepEqual([st.key, st.wait], ['paper', 'onboard']); await assert.rejects(() => call('prj/proof/send', 'OWNER', { id: other, kind: 'paper', rows: [{ id: k.id }], files: ['x'], confirm: true, paper: {} }), /opens when the supplier is onboarded/); seed(path, was); }
  await go('OWNER', 'send'); assert.equal(doc().status, 'technical'); await assert.rejects(() => go('OWNER', 'approve', { note: text }), /technical reviewer/); await go('TECH', 'approve', { note: text }); assert.equal(doc().status, 'sponsor', 'the manager confirmed it by sending it'); await go('SPON', 'return', { note: text }); assert.equal(doc().status, 'draft'); await go('OWNER', 'send'); await go('TECH', 'approve', { note: text }); await go('SPON', 'approve');
  assert.equal(doc().status, 'authority'); await assert.rejects(() => go('SPON', 'approve'), /Level|approved by/, 'nobody takes two steps'); PERMS.BOSS.push('PRJ.approve'); await go('BOSS', 'approve'); assert.equal(doc().status, 'authority'); await assert.rejects(() => go('BOSS', 'approve'), /Level L3/, 'one person never takes two levels'); PERMS.BOSS.pop(); await go('TESTER', 'approve'); assert.deepEqual([doc().status, doc().problem], ['sent', '']);
  const req = get('procurement_requirements/' + doc().requirementId); assert.equal(req.status, 'approved'); assert.equal(req.rfpDraft.brief.weights.price, 30); assert.ok(req.rfpDraft.brief.questions.every((y) => y.code) && req.lines.every((l) => l.uomCode || l.unit)); assert.ok(req.lines.every((l) => l.investment.rfp && l.askKey && l.investment.scope === 'I3')); await assert.rejects(() => rf('save', 'OWNER', { ...at, rev: '', brief }), /no longer be changed/); assert.equal((await rf('get', 'OWNER', at)).sourcing.requirement.id, req.number);
}
console.log('project lifecycle scenario passed');
