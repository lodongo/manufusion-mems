import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_MODULE_METADATA } from '../../backend/moduleDefaults.ts';
import { BUILT_PERMISSIONS, ROLE_TEMPLATES, SOD_RULES } from '../../backend/permissionPolicy.ts';
import { LEVEL_ROLES } from '../../backend/levelRoles.ts';
import { C128, barPayload, code128, labelSvg, locCode, parseLabel, qrPayload } from '../../backend/astLabelCodes.ts';
import { CONTROL_LIST_KEYS, CONTROL_PERM, LEGS, addDays, campaignSummary, cleanConfig, cleanPlan, cleanTeam, currentLeg, evaluateItem, needsAuthority, nextDue, planDocs, planFromConfig, scanResult, selectSample, statusAfterLeg, transferType } from '../../backend/astControlModel.ts';
import { CARE_LIST_KEYS, SPEC } from '../../backend/astCareSpec.ts';
import { bookValue, cleanRecord, hfsCalc } from '../../backend/astCareModel.ts';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const src = (f) => readFileSync(new URL(`../../backend/${f}`, import.meta.url), 'utf8');

test('Code 128 symbols follow ISO/IEC 15417 structure and decode back to the text', () => {
    const w = code128('AST-000101.CC-210.2.K7Q3X');
    assert.equal(w.length, (1 + 25 + 1) * 6 + 7, 'start, 25 data, check, stop');
    for (let i = 0; i < w.length - 7; i += 6) assert.equal(w.slice(i, i + 6).reduce((a, x) => a + x, 0), 11, `symbol at ${i} is 11 modules`);
    assert.equal(w.slice(-7).reduce((a, x) => a + x, 0), 13, 'stop is 13 modules');
    assert.deepEqual(w.slice(0, 6), [2, 1, 1, 2, 1, 4], 'start code B');
    // Decode with the inverse table and check the modulo-103 check character.
    const table = new Map();
    assert.equal(C128.length, 106);
    C128.forEach((p, v) => { assert.equal([...p].reduce((a, x) => a + Number(x), 0), 11, `value ${v} is 11 modules`); assert.ok(!table.has(p), `pattern of value ${v} is unique`); table.set(p, v); });
    assert.equal(code128(' ').slice(6, 12).join(''), C128[0]);
    const values = []; for (let i = 6; i < w.length - 13; i += 6) values.push(table.get(w.slice(i, i + 6).join('')));
    assert.equal(values.map((v) => String.fromCharCode(32 + v)).join(''), 'AST-000101.CC-210.2.K7Q3X');
    const check = table.get(w.slice(w.length - 13, w.length - 7).join(''));
    assert.equal(check, (104 + values.reduce((a, v, i) => a + v * (i + 1), 0)) % 103);
    assert.throws(() => code128('é'), /printable ASCII/);
});

test('label payloads are opaque, signed and strictly parsed', () => {
    const q = qrPayload('ABCDEFGH', 'AST-000101', 'CC-210', 2, 'K7Q3XZ9PLMNRSTUV');
    assert.deepEqual(parseLabel(q), { kind: 'qr', orgKey: 'ABCDEFGH', tag: 'AST-000101', loc: 'CC-210', version: 2, sig: 'K7Q3XZ9PLMNRSTUV' });
    assert.deepEqual(parseLabel(barPayload('AST-000101', 'CC-210', 2, 'K7Q3X')), { kind: 'bar', orgKey: '', tag: 'AST-000101', loc: 'CC-210', version: 2, sig: 'K7Q3X' });
    for (const bad of ['https://evil.example/AST-000101', 'AST-000101', q.toLowerCase(), `${q}:extra`, 'MEMS1:ABCDEFGH:AST-000101:CC-210:2:K7Q3XZ9PLMNRSTU0']) assert.equal(parseLabel(bad), null, bad);
    assert.equal(locCode('cc 210/b'), 'CC210B'); assert.equal(locCode(''), 'NA');
    const svg = labelSvg({ orgName: 'Manufusion & Co', tag: 'AST-000101', name: 'Filler <line 2>', loc: 'CC-210', locName: 'Bottling', version: 2, issued: '2026-12-03', qr: [[true, false], [false, true]], bar: 'AST-000101.CC-210.2.K7Q3X', symbology: 'both' });
    assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/); assert.match(svg, /AST-000101/); assert.match(svg, /Manufusion &amp; Co/); assert.ok(!svg.includes('<line 2>'), 'text is escaped');
    const s = src('astLabels.ts');
    assert.match(s, /timingSafeEqual/, 'signatures are compared in constant time');
    assert.match(s, /randomBytes\(32\)/, 'the signing key is 32 random bytes kept on the server');
    assert.match(s, /locked = rejected >= 3/, 'three rejected labels lock the session');
    assert.match(s, /ast_photo_hashes/, 'the same photo cannot be used twice');
});

test('verification like a stock take: configurations, team, sessions, documents, sheets and results', () => {
    const ok = { types: ['AVT-001'], users: new Set(['c1', 'c2', 'c3', 's1', 'sa']), nodes: new Set(['n1']), superAdmins: new Set(['sa']) };
    const cfg = { name: 'Bottling quarterly count', type: 'AVT-001', objective: 'Confirm existence and location of every asset in bottling.', scopeNodes: ['n1'], assetsPerDoc: 20, sheets: 2, durationDays: 5, frequency: 'quarterly', counters: ['c1', 'c2'], supervisors: ['s1'] };
    const c = cleanConfig(cfg, ok);
    assert.equal(c.sampling, 'all'); assert.equal(c.docsCreation, 'automatic');
    assert.throws(() => cleanConfig({ ...cfg, supervisors: ['c1'] }, ok), /Only the organization super administrator may be both/);
    assert.doesNotThrow(() => cleanConfig({ ...cfg, counters: ['sa', 'c1'], supervisors: ['sa'] }, ok), 'the super administrator may be counter and supervisor');
    assert.deepEqual(cleanTeam(['sa', 'c1'], ['sa'], { users: ok.users, superAdmins: ok.superAdmins, sheets: 2 }).dual, ['sa']);
    assert.throws(() => cleanConfig({ ...cfg, counters: ['c1'] }, ok), /at least 2 counters/, 'each sheet needs a different counter');
    assert.throws(() => cleanConfig({ ...cfg, sheets: 4 }, ok), /Sheets per count document/);
    assert.throws(() => cleanConfig({ ...cfg, scopeNodes: ['elsewhere'] }, ok), /inside your scope/);
    const plan = planFromConfig('AVC_0001', c, { start: '2026-12-07' }, { users: ok.users, superAdmins: ok.superAdmins, today: '2026-12-03' });
    assert.equal(plan.end, addDays('2026-12-07', 4)); assert.equal(plan.config, 'AVC_0001'); assert.deepEqual(plan.counters, ['c1', 'c2']);
    assert.throws(() => planFromConfig('AVC_0001', c, { start: '2026-12-01' }, { users: ok.users, superAdmins: ok.superAdmins, today: '2026-12-03' }), /past/);
    assert.equal(nextDue('quarterly', '2026-10-01', '2026-01-01'), '2027-01-01'); assert.equal(nextDue('none', '2026-10-01', ''), '');
    assert.equal(cleanPlan({ title: 'Year-end count bottling', type: 'AVT-001', objective: cfg.objective, scopeNodes: ['n1'], start: '2026-12-05', end: '2026-12-10', counters: ['c1'], supervisors: ['s1'] }, { ...ok, today: '2026-12-03' }).sampling, 'all');
    // Documents by register location, each sheet counted by a different person.
    const items = [...Array.from({ length: 45 }, (_, i) => ({ tag: `AST-${String(i + 1).padStart(6, '0')}`, nodeId: 'n1', location: 'CC-100 Utilities' })), { tag: 'AST-000900', nodeId: 'n2', location: 'CC-200 Packing' }];
    const docs = planDocs(items, 20, 2, ['c1', 'c2', 'c3'], 'VER_2026_000001');
    assert.deepEqual(docs.map((d) => d.tags.length), [20, 20, 5, 1]);
    assert.deepEqual(docs.map((d) => d.code), ['VER_2026_000001_D001', 'VER_2026_000001_D002', 'VER_2026_000001_D003', 'VER_2026_000001_D004']);
    for (const d of docs) assert.notEqual(d.sheets[0].counter, d.sheets[1].counter, `${d.code}: independent sheets`);
    // Sheets agree → their result; disagree → mandatory recount; nobody saw it → not counted (provided for), unless seen on another document.
    const D = 'VER_2026_000001_D001';
    assert.deepEqual(evaluateItem({ expected: true, doc: D, scans: { [`${D}:A`]: { result: 'found' }, [`${D}:B`]: { result: 'found' } } }, D, ['A', 'B']), { status: 'found', recount: false });
    assert.deepEqual(evaluateItem({ expected: true, doc: D, scans: { [`${D}:A`]: { result: 'found' }, [`${D}:B`]: { result: 'condition' } } }, D, ['A', 'B']), { status: 'condition', recount: false });
    assert.deepEqual(evaluateItem({ expected: true, doc: D, scans: { [`${D}:A`]: { result: 'found' } } }, D, ['A', 'B']), { status: 'recount', recount: true });
    assert.deepEqual(evaluateItem({ expected: true, doc: D, scans: {} }, D, ['A', 'B']), { status: 'missing', recount: false });
    assert.deepEqual(evaluateItem({ expected: true, doc: D, scans: { 'VER_2026_000001_D004:A': { result: 'found_elsewhere' } } }, D, ['A', 'B']), { status: 'found_elsewhere', recount: false });
    assert.deepEqual(evaluateItem({ expected: false, doc: D, scans: { [`${D}:A`]: { result: 'unexpected' } } }, D, ['A']), { status: 'unexpected', recount: false });
    // Sampling and scan results.
    const cands = Array.from({ length: 100 }, (_, i) => ({ tag: `AST-${String(i + 1).padStart(6, '0')}`, cls: i < 10 ? 'A' : i < 20 ? 'B' : 'C', classCode: 'X' }));
    assert.equal(selectSample(cands, { sampling: 'all', samplePct: 0, classes: [], criticality: [] }, 'VER_2026_000001').length, 100);
    const r1 = selectSample(cands, { sampling: 'random', samplePct: 20, classes: [], criticality: [] }, 'VER_2026_000001');
    assert.equal(r1.length, 20); assert.deepEqual(r1, selectSample(cands, { sampling: 'random', samplePct: 20, classes: [], criticality: [] }, 'VER_2026_000001'), 'the sample can be re-derived');
    const crit = selectSample(cands, { sampling: 'criticality', samplePct: 10, classes: [], criticality: [] }, 'X');
    assert.equal(crit.length, 20 + 8); assert.ok(cands.slice(0, 20).every((x) => crit.includes(x.tag)), 'every class A and B asset is counted');
    assert.equal(scanResult({ expected: false, assetNode: 'a', atNodeChain: [], assetChainHasAt: true, grade: null, recordedGrade: null }), 'unexpected');
    assert.equal(scanResult({ expected: true, assetNode: 'a', atNodeChain: [], assetChainHasAt: false, grade: null, recordedGrade: null }), 'found_elsewhere');
    assert.equal(scanResult({ expected: true, assetNode: 'a', atNodeChain: [], assetChainHasAt: true, grade: 4, recordedGrade: 2 }), 'condition');
    assert.equal(scanResult({ expected: true, assetNode: 'a', atNodeChain: [], assetChainHasAt: true, grade: 2, recordedGrade: 2 }), 'found');
    const sum = campaignSummary([{ status: 'found', carrying: 10, resolution: null }, { status: 'missing', carrying: 500, resolution: null }, { status: 'found_elsewhere', carrying: 5, resolution: { action: 'AVX-003' } }, { status: 'unexpected', carrying: null, resolution: null }, { status: 'recount', carrying: 1, resolution: null }]);
    assert.equal(sum.expected, 4); assert.equal(sum.located, 2); assert.equal(sum.missingValue, 500); assert.equal(sum.unresolved, 1, 'missing assets are provided for, not resolved'); assert.equal(sum.recount, 1);
    assert.equal(sum.existencePct, 50); assert.equal(sum.accuracyPct, 25);
});

test('not counted means not verified: the provision takes the whole carrying amount and is released when seen again', () => {
    const basis = { cost: 1200, inService: '2020-01-01', life: 12, residualPct: 0, method: 'straight_line', source: 'test' };
    const before = bookValue(basis, [], '2026-01-01');
    const provided = bookValue(basis, [{ kind: 'missing', date: '2026-01-01', ref: 'PRV_2026_000001' }], '2026-07-01');
    assert.equal(provided.carrying, 0); assert.equal(provided.provision, before.carrying); assert.equal(provided.provisionSince, '2026-01-01'); assert.equal(provided.annualDepreciation, 0);
    const found = bookValue(basis, [{ kind: 'missing', date: '2026-01-01', ref: 'P' }, { kind: 'found', date: '2027-01-01', ref: 'D' }], '2027-01-01');
    const never = bookValue(basis, [], '2027-01-01');
    near(found.carrying, never.carrying, 1, 'released to what it would have been');
    assert.equal(found.provision, 0);
    const last = found.schedule.at(-1); near(last.closing, found.carrying, 0.01, 'schedule closes on the carrying amount');
    const v = src('astVerify.ts');
    assert.match(v, /status === 'missing'/); assert.match(v, /ast_provisions/); assert.match(v, /provision_released/);
    assert.match(v, /You counted this document: another supervisor accepts it/); assert.match(v, /ctx\.role === 'org_super_admin'/, 'the super administrator may be counter and supervisor');
    assert.match(v, /Only the counter of an open sheet of this document scans for it/); assert.match(v, /Scanning is open from/); assert.match(v, /is in your custody: another counter must verify it/);
    assert.match(v, /Take the photo of the signed count sheet/); assert.match(v, /approvalRoute\(/, 'chart of authority on the value to provide for');
});

test('asset validation: labels are installed and scanned back once before they scan anywhere; new assets activate then', () => {
    const l = src('astLabels.ts');
    assert.match(l, /has not been installed and scanned back yet/); assert.match(l, /purpose !== 'install'/);
    assert.match(l, /You issued this label: another person installs it and scans it back/);
    assert.match(l, /Take the photo of the label installed on the asset/);
    assert.match(l, /superOverride\(ctx, 'ast\.label\.validate_without_scan'\)/); assert.match(l, /return ctx\.role === 'org_super_admin';/);
    const a = src('assets.ts');
    assert.match(a, /status: validated \? 'active' : 'validation_pending'/, 'approval waits for label validation');
    assert.match(a, /export async function validateAssetFromLabel/); assert.match(a, /status === 'validation_pending'\) throw new HttpError\(400/);
    assert.match(src('astTransfers.ts'), /has no installed, scanned-back label/);
});

test('transfers: type from the destination, authority on value moves, and the scan legs', () => {
    const a = { node: 'n1', cc: 'cc1', site: 's1', le: 'l1' };
    assert.equal(transferType('move', a, { ...a, node: 'n2' }), 'ATT-001');
    assert.equal(transferType('move', a, { ...a, cc: 'cc2', node: 'cc2' }), 'ATT-002');
    assert.equal(transferType('move', a, { ...a, site: 's2', cc: 'cc9', node: 'cc9' }), 'ATT-003');
    assert.equal(transferType('move', a, { node: 'x', cc: 'x', site: 'x', le: 'l2' }), 'ATT-004');
    assert.equal(transferType('repair', a, null), 'ATT-006');
    assert.ok(needsAuthority('ATT-002') && needsAuthority('ATT-004') && !needsAuthority('ATT-001') && !needsAuthority('ATT-005'));
    assert.equal(currentLeg('move', 'approved').key, 'dispatch'); assert.equal(currentLeg('move', 'in_transit').key, 'receive'); assert.equal(currentLeg('move', 'completed'), null);
    assert.deepEqual(['approved', 'in_transit', 'on_loan', 'returning'].map((s) => currentLeg('loan', s).key), ['dispatch', 'receive', 'return_dispatch', 'return_receive']);
    assert.deepEqual(['approved', 'on_loan'].map((s) => currentLeg('repair', s).key), ['dispatch', 'return_receive']);
    assert.equal(statusAfterLeg('move', 'dispatch', 2, 3, 'approved'), 'approved'); assert.equal(statusAfterLeg('move', 'dispatch', 3, 3, 'approved'), 'in_transit');
    assert.equal(LEGS.move.at(-1).after, 'completed');
    const t = src('astTransfers.ts');
    assert.match(t, /!prevBy\.includes\(ctx\.uid\)/, 'the receiver is never the dispatcher');
    assert.match(t, /relocateAssetFromTransfer/); assert.match(t, /markLabelStale/);
});

test('held for sale (IFRS 5): criteria, measurement, no depreciation, remeasurement cap and withdrawal', () => {
    const lists = Object.fromEntries(CARE_LIST_KEYS.map((k) => [k, DEFAULT_MODULE_METADATA.AST.find((l) => l.key === k).items.map((x) => ({ code: x.code, label: x.label, category: '', description: '', color: '', selectable: true }))]));
    const lk = { lists, users: new Map(), today: '2026-12-03' };
    const base = { classificationDate: '2026-06-30', available: true, committed: true, buyerSearch: true, marketed: true, withinYear: true, unlikelyWithdrawn: true, channel: 'ASC-002', askingPrice: 50000, fairValue: 45000, costsToSell: 5000, expectedSaleDate: '2027-03-31', marketing: 'Listed with the regional auctioneer and two dealers approached.' };
    assert.equal(cleanRecord(SPEC.held_for_sale, base, lk).channel, 'ASC-002');
    assert.throws(() => cleanRecord(SPEC.held_for_sale, { ...base, marketed: false }, lk), /Actively marketed/);
    assert.throws(() => cleanRecord(SPEC.held_for_sale, { ...base, expectedSaleDate: '2027-08-01' }, lk), /within one year/);
    assert.ok(SPEC.held_for_sale.actions.find((x) => x.key === 'submit').coa);
    for (const k of ['remeasure', 'extend', 'withdraw']) assert.ok(SPEC.held_for_sale.actions.find((x) => x.key === k).independent, k);
    const b = { cost: 100000, inService: '2020-01-01', life: 10, residualPct: 0, method: 'straight_line', source: 'x' };
    const before = bookValue(b, [], '2025-01-01').carrying;
    const held = bookValue(b, [{ kind: 'hfs', date: '2025-01-01', amount: 40000, ref: 'HFS' }], '2026-01-01');
    near(held.carrying, 40000, 1, 'written down to fair value less costs to sell'); near(held.accumulatedImpairment, before - 40000, 1, 'the write-down is an impairment');
    assert.equal(held.annualDepreciation, 0); assert.equal(held.heldForSaleSince, '2025-01-01');
    const gain = bookValue(b, [{ kind: 'hfs', date: '2025-01-01', amount: 40000, ref: 'HFS' }, { kind: 'hfs_remeasure', date: '2025-06-01', amount: 90000, ref: 'HFS' }], '2026-01-01');
    near(gain.carrying, before, 1, 'a later gain never exceeds the losses recognised (IFRS 5.21)');
    const back = bookValue(b, [{ kind: 'hfs', date: '2025-01-01', amount: 40000, ref: 'HFS' }, { kind: 'hfs_end', date: '2026-01-01', amount: 100000, ref: 'HFS' }], '2026-01-02');
    near(back.carrying, before - 10000, 60, 'back in use at the depreciated pre-classification amount (IFRS 5.27)');
    const c = hfsCalc({ ...base, remeasurements: [{ fairValue: 42000, costsToSell: 4000 }] }, 47000, '2026-12-03');
    assert.equal(c.fvlcs, 40000); assert.equal(c.latestFvlcs, 38000); assert.equal(c.writeDown, 7000); assert.equal(c.measured, 40000); assert.equal(c.monthsHeld, 5); assert.equal(c.overdue, false);
});

test('security: permissions, separation of duties, roles, lists and routes', () => {
    const perms = new Set(BUILT_PERMISSIONS.AST.map((p) => p.key));
    for (const p of Object.values(CONTROL_PERM)) assert.ok(perms.has(p), p);
    for (const id of ['ast-verify-plan-approve', 'ast-verify-scan-approve', 'ast-label-scan', 'ast-label-transfer-scan', 'ast-label-install', 'ast-transfer-request-approve']) assert.ok(SOD_RULES.some((r) => r.id === id), id);
    for (const t of ROLE_TEMPLATES) for (const r of SOD_RULES) assert.ok(!(t.permissions.includes(r.a) && t.permissions.includes(r.b)), `${t.id} breaks ${r.id}`);
    for (const r of LEVEL_ROLES.filter((x) => x.module === 'AST')) for (const s of SOD_RULES.filter((x) => x.id.startsWith('ast-verify') || x.id.startsWith('ast-label') || x.id.startsWith('ast-transfer'))) assert.ok(!(r.permissions.includes(s.a) && r.permissions.includes(s.b)), `${r.title} breaks ${s.id}`);
    for (const k of [...CONTROL_LIST_KEYS, 'astSaleChannels']) { const l = DEFAULT_MODULE_METADATA.AST.find((x) => x.key === k); assert.ok(l && l.items.length >= 4, k); for (const i of l.items) assert.match(i.code, /^A[A-Z]{2}-\d{3}$/); }
    for (const f of ['astLabels.ts', 'astVerify.ts', 'astTransfers.ts']) for (const m of src(f).matchAll(/orgRoute\('([^']+)', '([^']+)'/g)) assert.equal(m[2], 'AST.view', m[1]);
    const idx = src('index.ts'); for (const r of ['astLabelRoutes', 'astVerifyRoutes', 'astTransferRoutes']) assert.match(idx, new RegExp(`\\.\\.\\.${r},`));
    assert.match(src('workflowAdapters.ts'), /astRecords, astVerifications, astVerifyDocs, astValidation, astTransfers,/);
});
