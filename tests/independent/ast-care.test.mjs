import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_MODULE_METADATA } from '../../backend/moduleDefaults.ts';
import { BUILT_PERMISSIONS, ROLE_TEMPLATES, SOD_RULES } from '../../backend/permissionPolicy.ts';
import { LEVEL_ROLES } from '../../backend/levelRoles.ts';
import { CARE_LIST_KEYS, CARE_PERM, DEFAULT_CARE_SETTINGS, RECORDS, SPEC, recordCode, RECORD_CODE } from '../../backend/astCareSpec.ts';
import { bookValue, cleanImpairmentInputs, cleanRecord, cleanValuationInputs, impairmentCalc, maintenanceView, revaluationStatus, revenueShare, revenueWeight, systemEvidence, valuationCalc, woCost } from '../../backend/astCareModel.ts';

const lists = Object.fromEntries(CARE_LIST_KEYS.map((k) => [k, DEFAULT_MODULE_METADATA.AST.find((l) => l.key === k).items.map((x) => ({ code: x.code, label: x.label, category: x.category ?? '', description: x.description ?? '', color: x.color ?? '', selectable: x.selectable !== false }))]));
const lk = { lists, users: new Map([['u1', 'Ann'], ['u2', 'Ben']]), today: '2026-12-02' };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);
const ctx = (over = {}) => ({ valuationDate: '2026-12-01', originalCost: 100000, grossCost: 100000, carrying: 50000, age: 5, usefulLife: 10, remainingLife: 5, conditionGrade: 3, additions: [], revenueContribution: 200000, avgMaintenance: 4000, settings: DEFAULT_CARE_SETTINGS, previous: null, ...over });

test('care lists are codified MEMS metadata and every record names lists and rights that exist', () => {
    for (const k of CARE_LIST_KEYS) { assert.ok(lists[k].length >= 3, k); for (const x of lists[k]) assert.match(x.code, /^A[A-Z]{2}-\d{3}$/, `${k} ${x.code}`); }
    assert.deepEqual(lists.astConditionGrades.map((x) => x.code), ['ACG-001', 'ACG-002', 'ACG-003', 'ACG-004', 'ACG-005']);
    const perms = new Set(BUILT_PERMISSIONS.AST.map((p) => p.key));
    for (const p of Object.values(CARE_PERM)) assert.ok(perms.has(p), p);
    for (const r of RECORDS) {
        for (const f of [...r.fields, ...r.actions.flatMap((a) => a.fields ?? [])]) if (f.kind === 'list' || f.kind === 'multi') assert.ok(CARE_LIST_KEYS.includes(f.list), `${r.type}.${f.key}`);
        assert.ok(r.statuses[r.initial], r.type);
        for (const a of r.actions) for (const t of [...a.from, a.to]) assert.ok(r.statuses[t], `${r.type}.${a.key} ${t}`);
    }
    for (const t of ['modification', 'valuation', 'impairment', 'disposal']) assert.ok(SPEC[t].actions.some((a) => a.coa), `${t} goes through the chart of authority`);
    assert.ok(SPEC.decommission.actions.find((a) => a.key === 'approve').coaIfAmount);
    for (const [t, k] of [['condition', 'approve'], ['valuation', 'accept_review'], ['impairment', 'accept_review'], ['modification', 'verify'], ['decommission', 'verify'], ['disposal', 'confirm'], ['basis', 'approve'], ['custody', 'confirm_return']])
        assert.ok(SPEC[t].actions.find((a) => a.key === k).independent, `${t}.${k} is independent`);
    assert.equal(recordCode('VAL', 2026, 7), 'VAL_2026_000007'); assert.match(recordCode('VAL', 2026, 7), RECORD_CODE);
});

test('separation of duties, role templates and level roles cover asset care and value', () => {
    for (const id of ['ast-care-maker-checker', 'ast-value-maker-checker', 'ast-value-review', 'ast-disposal-maker-checker', 'ast-care-setup-approve']) assert.ok(SOD_RULES.some((r) => r.id === id), id);
    for (const t of ['ast_care_officer', 'ast_care_approver', 'ast_valuer', 'ast_valuation_reviewer', 'ast_value_approver', 'ast_disposal_officer', 'ast_disposal_approver', 'ast_care_admin']) assert.ok(ROLE_TEMPLATES.some((x) => x.id === t), t);
    for (const t of ROLE_TEMPLATES) for (const r of SOD_RULES) assert.ok(!(t.permissions.includes(r.a) && t.permissions.includes(r.b)), `${t.id} breaks ${r.id}`);
    const clerk = LEVEL_ROLES.find((r) => r.module === 'AST' && r.rank === 2), manager = LEVEL_ROLES.find((r) => r.module === 'AST' && r.rank === 3);
    assert.ok(clerk.permissions.includes('AST.value.manage') && !clerk.permissions.includes('AST.value.approve'));
    assert.ok(manager.permissions.includes('AST.value.approve') && !manager.permissions.includes('AST.value.manage'));
    const src = readFileSync(new URL('../../backend/astCare.ts', import.meta.url), 'utf8');
    for (const m of src.matchAll(/orgRoute\('([^']+)', '([^']+)'/g)) assert.equal(m[2], 'AST.view', m[1]);
    assert.match(readFileSync(new URL('../../backend/workflowAdapters.ts', import.meta.url), 'utf8'), /prjEntries, astRecords/);
    assert.match(readFileSync(new URL('../../backend/index.ts', import.meta.url), 'utf8'), /\.\.\.astCareRoutes,/);
});

test('record rules: temporary custody needs a return date, poor condition needs evidence, capitalising needs an IAS 16 test', () => {
    const custody = { custodian: 'u1', custodyType: 'ACT-002', location: 'Workshop 2', from: '2026-11-01', handoverGrade: 'ACG-002' };
    assert.throws(() => cleanRecord(SPEC.custody, custody, lk), /return date/);
    assert.equal(cleanRecord(SPEC.custody, { ...custody, until: '2026-12-31' }, lk).until, '2026-12-31');
    assert.throws(() => cleanRecord(SPEC.custody, { ...custody, custodian: 'nobody', until: '2026-12-31' }, lk), /active user/);
    const cnd = { date: '2026-11-30', method: 'ACM-001', grade: 'ACG-004', rul: 3, defects: 'Bearing housing cracked, corrosion on frame', action: 'ACA-005', inspector: 'u2' };
    assert.throws(() => cleanRecord(SPEC.condition, cnd, lk), /evidence/);
    assert.throws(() => cleanRecord(SPEC.condition, { ...cnd, date: '2027-01-01', evidence: 'RPT-1' }, lk), /future/);
    const mod = { title: 'Rewind main motor', modType: 'AMT-002', description: 'Rewind and re-balance the main drive motor after insulation failure.', estimatedCost: 5000, treatment: 'capitalise' };
    assert.throws(() => cleanRecord(SPEC.modification, mod, lk), /IAS 16/);
    assert.throws(() => cleanRecord(SPEC.modification, { ...mod, extendsLife: true }, lk), /years of useful life/);
    assert.equal(cleanRecord(SPEC.modification, { ...mod, extendsLife: true, lifeAdded: 4 }, lk).lifeAdded, 4);
    assert.throws(() => cleanRecord(SPEC.decommission, { reason: 'ADR-001', mode: 'permanent', plannedDate: '2027-01-10', justification: 'End of life reached and a replacement is installed.', isolation: 'LOTO per permit, drain and purge', hazards: ['AHZ-009', 'AHZ-001'] }, lk), /None identified/);
});

test('carrying amount: straight line, a capital addition, an impairment and a capped reversal', () => {
    const b = { cost: 100000, inService: '2020-01-01', life: 10, residualPct: 0, method: 'straight_line', source: 'x' };
    const plain = bookValue(b, [], '2025-01-01');
    near(plain.carrying, 50000, 60, 'half the life used');
    near(plain.annualDepreciation, 10000, 20, 'annual depreciation');
    assert.equal(plain.schedule[0].year, 2020); near(plain.schedule[0].closing, 90000, 60, 'end of first year');
    const added = bookValue(b, [{ kind: 'addition', date: '2023-01-01', amount: 20000, lifeAdded: 2, ref: 'MOD_2023_000001' }], '2025-01-01');
    near(added.carrying, 70000, 120, 'addition spread over the extended remaining life');
    assert.equal(added.usefulLife, 12); assert.equal(added.grossCost, 120000);
    const imp = bookValue(b, [{ kind: 'impairment', date: '2024-01-01', amount: 20000, ref: 'IMP' }, { kind: 'reversal', date: '2025-01-01', amount: 50000, ref: 'IMP2' }], '2025-01-02');
    assert.ok(imp.carrying <= imp.carryingNoImpairment + 0.01, 'a reversal never lifts the carrying amount above depreciated cost (IAS 36.117)');
    near(imp.carrying, imp.carryingNoImpairment, 1, 'reversal lifts the carrying amount up to depreciated cost only');
    near(imp.accumulatedImpairment, 3333, 10, 'the part of the loss already absorbed by lower depreciation is not reversed');
    const ddb = bookValue({ ...b, method: 'reducing_balance' }, [], '2021-01-01');
    near(ddb.carrying, 80000, 60, 'double declining at 20% a year');
});

test('valuation: cost approach (DRC), market comparables, income and the reconciled value', () => {
    const inputs = cleanValuationInputs({
        cost: { use: true, rcnMethod: 'index', baseIndex: 100, currentIndex: 130, onCostPct: 10, physicalMethod: 'age_life', functionalMethod: 'pct', functionalPct: 10, economicMethod: 'pct', economicPct: 0 },
        market: { use: true, comps: [{ description: 'Same model 2021, good', source: 'Dealer quote', price: 70000 }, { description: 'Same model 2020, fair', source: 'Auction result', price: 60000, conditionAdjPct: 5 }, { description: 'Similar model 2021', source: 'Listing', price: 66000 }] },
        income: { use: false }, weights: { cost: 60, market: 40, income: 0 },
    });
    const v = valuationCalc(inputs, ctx());
    assert.equal(v.cost.rcnTotal, 143000); assert.equal(v.cost.physicalPct, 50); assert.equal(v.cost.drc, 64350);
    assert.equal(v.market.indicated, 66000);
    assert.equal(v.concluded, 64350 * 0.6 + 66000 * 0.4);
    assert.equal(v.fvlcd, Math.round(v.concluded * 0.95 * 100) / 100);
    assert.equal(v.hierarchy, 'Level 3');
    assert.ok(v.vsCarrying.amount > 0 && v.vsOriginal.pct < 0);
    assert.throws(() => valuationCalc(cleanValuationInputs({ ...inputs, weights: { cost: 50, market: 40, income: 0 } }), ctx()), /add up to 100/);
    assert.throws(() => valuationCalc(cleanValuationInputs({ cost: { use: false }, market: { use: true, comps: [{ description: 'One only here', source: 'quote', price: 1 }] }, weights: { market: 100 } }), ctx()), /two comparable/);
    const cond = valuationCalc(cleanValuationInputs({ cost: { use: true, rcnMethod: 'quote', quote: 120000, physicalMethod: 'condition', economicMethod: 'utilisation', utilisationPct: 64 }, weights: { cost: 100 } }), ctx({ additions: [{ date: '2025-01-01', amount: 10000, lifeAtAddition: 5 }] }));
    assert.equal(cond.cost.physicalPct, 45); near(cond.cost.economicPct, 100 * (1 - 0.64 ** 0.6), 0.01, 'inutility from under-use');
    assert.ok(cond.warnings.some((w) => /modern equivalent/.test(w)));
    const inc = valuationCalc(cleanValuationInputs({ income: { use: true, revenueSource: 'ledger', marginPct: 20, years: 5, discountRatePct: 12 }, weights: { income: 100 } }), ctx());
    near(inc.income.indicated, (200000 * 0.2 - 4000) * 3.60478, 5, 'income approach present value');
    assert.equal(inc.valueToRevenue, Math.round((inc.concluded / 200000) * 100) / 100);
});

test('impairment: no indicator, impaired with a verdict, CGU allocation and sensitivity', () => {
    const codes = lists.astImpairmentIndicators.map((x) => x.code);
    const none = Object.fromEntries(codes.map((c) => [c, { present: false, note: '' }]));
    assert.throws(() => cleanImpairmentInputs({ indicators: {} }, codes), /every impairment indicator/);
    const base = { trigger: 'annual', unit: 'asset', carrying: 50000, carryingNoImpairment: 50000, accumulatedImpairment: 0, remainingLife: 5, settings: DEFAULT_CARE_SETTINGS, valuation: null, cguCarrying: null, assetShare: null };
    assert.equal(impairmentCalc(cleanImpairmentInputs({ indicators: none }, codes), base).verdict, 'no_indicator');
    const ind = { ...none, 'AII-005': { present: true, note: 'Frame corrosion found at inspection CND_2026_000004' } };
    const inp = cleanImpairmentInputs({ indicators: ind, fairValue: { source: 'manual', amount: 40000, note: 'Two dealer bids in November' }, viu: { use: true, flows: [8000, 8000, 8000, 8000, 8000], discountRatePct: 12, years: 5 } }, codes);
    const r = impairmentCalc(inp, base);
    assert.equal(r.fvlcd, 38000); near(r.viu.pv, 8000 * 3.60478, 1, 'value in use');
    assert.equal(r.recoverable, 38000); assert.equal(r.basis, 'Fair value less costs of disposal');
    assert.equal(r.loss, 12000); assert.equal(r.verdict, 'impaired'); assert.equal(r.decisionAmount, 12000);
    assert.ok(r.sensitivity.ratePlus1 < r.viu.pv && r.sensitivity.cashMinus10 < r.viu.pv);
    const ok = impairmentCalc(cleanImpairmentInputs({ indicators: ind, viu: { use: true, flows: [15000, 15000, 15000, 15000, 15000], discountRatePct: 12, years: 5 } }, codes), base);
    assert.equal(ok.verdict, 'not_impaired'); assert.ok(ok.headroom > 0 && ok.sensitivity.breakevenRate > 12);
    assert.throws(() => cleanImpairmentInputs({ indicators: ind, viu: { use: true, flows: [1], growthPct: 5 } }, codes), /steady or declining/);
    const cgu = impairmentCalc(cleanImpairmentInputs({ indicators: ind, fairValue: { source: 'manual', amount: 45000, costsOfDisposal: 0, note: 'Dealer bid on the asset' }, viu: { use: true, flows: [20000, 20000, 20000], years: 3, discountRatePct: 12 } }, codes), { ...base, unit: 'cgu', cguCarrying: 200000, assetShare: 25 });
    assert.equal(cgu.cgu.loss, Math.round((200000 - cgu.cgu.recoverable) * 100) / 100);
    assert.equal(cgu.loss, 5000, 'allocated pro rata but never below the asset fair value less costs of disposal (IAS 36.105)');
    const rev = impairmentCalc(cleanImpairmentInputs({ indicators: ind, viu: { use: true, flows: [20000, 20000, 20000, 20000, 20000], discountRatePct: 12, years: 5 } }, codes), { ...base, trigger: 'reversal', carrying: 30000, carryingNoImpairment: 45000, accumulatedImpairment: 20000 });
    assert.equal(rev.verdict, 'reversal'); assert.equal(rev.reversal, 15000);
});

test('revenue contribution follows criticality among the cost center assets', () => {
    assert.deepEqual(revenueWeight({ PRD: 5, DTC: 5, RED: 5 }, 'A'), { weight: 5, basis: 'ratings' });
    assert.equal(revenueWeight({ PRD: 5, DTC: 5, RED: 1 }, 'A').weight, 3, 'a full automatic standby lowers the revenue at stake');
    assert.deepEqual(revenueWeight(null, 'C'), { weight: 2.5, basis: 'class' });
    const s = revenueShare('AST-000001', [{ tag: 'AST-000001', weight: 5 }, { tag: 'AST-000002', weight: 3 }, { tag: 'AST-000003', weight: 2 }], 1000000);
    assert.equal(s.share, 50); assert.equal(s.contribution, 500000);
    assert.equal(revenueShare('AST-000001', [{ tag: 'AST-000001', weight: 5 }], null).contribution, null);
});

test('maintenance and reliability view of one asset', () => {
    const wo = (id, type, code, date, extra = {}) => ({ id, data: { status: 'closed', maintenanceTypeLabel: type, maintenanceTypeCode: code, closedAt: `${date}T10:00:00Z`, createdAt: `${date}T08:00:00Z`, title: id,
        assessmentTasks: [{ id: 't1', rate: 50, services: [{ id: 's1' }] }], taskExecution: { t1: { feedback: { actualHours: 4 }, consumption: [{ materialNumber: 'M-1', description: 'Bearing', consumed: 2, unitCost: 30, uom: 'EA' }] } }, taskPlanning: { t1: { s1: { cost: 100 } } }, ...extra } });
    assert.deepEqual(woCost(wo('a', 'x', '', '2026-01-01').data), { labour: 200, spares: 60, services: 100, total: 360, hours: 4 });
    const v = maintenanceView({
        orders: [wo('WO1', 'Preventive Maintenance', 'MAI-001', '2025-03-01'), wo('WO2', 'Breakdown Maintenance', 'MAI-006', '2026-06-01', { failureModeLabel: 'Bearing · seized' }), wo('WO3', 'Corrective Maintenance', 'MAI-002', '2026-09-01', { failureModeLabel: 'Bearing · seized' }),
            { id: 'WO4', data: { status: 'planning', maintenanceTypeLabel: 'Preventive Maintenance', maintenanceTypeCode: 'MAI-001', createdAt: '2026-11-20T08:00:00Z', title: 'PM' } }],
        requests: [{ id: 'WR1', data: { status: 'submitted', title: 'Noise', createdAt: '2026-11-25T08:00:00Z' } }, { id: 'WR2', data: { status: 'converted', title: 'Old', createdAt: '2026-01-01T08:00:00Z' } }],
        failures: [{ orderCode: 'WO2', startedAt: '2026-06-01T00:00:00Z', restoredAt: '2026-06-01T06:00:00Z', mode: 'Bearing', strategy: 'Breakdown Maintenance' }],
        boms: [{ id: 'B1', owner: 'EQ-1 Pump', data: { name: 'Pump BOM', version: 1, status: 'active', lines: [{ component: 'M-1', description: 'Bearing', quantity: 2, unit: 'EA' }] } }], today: '2026-12-02', replacementValue: 36000,
    });
    assert.deepEqual(v.costByYear.map((y) => [y.year, y.total, y.incidents]), [[2025, 360, 0], [2026, 720, 2]]);
    assert.equal(v.kpis.incidents12, 2); assert.equal(v.kpis.openOrders, 1); assert.equal(v.kpis.openRequests, 1); assert.equal(v.kpis.repeatModes, 1);
    assert.equal(v.kpis.costToRavPct, 2); assert.equal(v.kpis.plannedPct, 0);
    assert.equal(v.byType.find((t) => t.type === 'Breakdown Maintenance').downtimeHours, 6);
    assert.equal(v.sparesByMaterial[0].qty, 6); assert.equal(v.bom.length, 1);
    const ev = systemEvidence({ grade: 4, lifecycle: 'ALS-007', lifecycleLabel: 'Idle', costByYear: [{ year: 2024, total: 1000 }, { year: 2025, total: 2000 }], carrying: 50000, fairValue: 40000, openRetirement: false, risePct: 25, thisYear: 2026 });
    assert.deepEqual(ev.map((x) => x.code).sort(), ['AII-001', 'AII-005', 'AII-006', 'AII-008']);
});

test('revaluation is due on the cycle and on significant change', () => {
    assert.ok(revaluationStatus(null, { today: '2026-12-02', settings: DEFAULT_CARE_SETTINGS, carryingNow: 1, changesSince: [] }).due);
    const fresh = revaluationStatus({ date: '2026-01-01', code: 'VAL', concluded: 100, carryingAtValuation: 100 }, { today: '2026-12-02', settings: DEFAULT_CARE_SETTINGS, carryingNow: 95, changesSince: [] });
    assert.ok(!fresh.due); assert.equal(fresh.nextDue, '2029-01-01');
    assert.ok(revaluationStatus({ date: '2022-01-01', code: 'VAL', concluded: 100, carryingAtValuation: 100 }, { today: '2026-12-02', settings: DEFAULT_CARE_SETTINGS, carryingNow: 95, changesSince: [] }).due);
    assert.ok(revaluationStatus({ date: '2026-01-01', code: 'VAL', concluded: 100, carryingAtValuation: 100 }, { today: '2026-12-02', settings: { ...DEFAULT_CARE_SETTINGS, measurement: 'revaluation' }, carryingNow: 70, changesSince: [] }).due);
});
