import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    CRIT_FACTORS, DEFAULT_PLANNING_SETTINGS as S, analyseOption, cleanLifecyclePlan, cleanOptions, cleanRatings, cleanSettings, cleanStrategy,
    detectServiceDateAttributes, forecastAsset, lifeFromCatalog, needPriority, scoreCriticality, suggestOption, yearOf,
} from '../../backend/astPlanningModel.ts';

const base = () => Object.fromEntries(CRIT_FACTORS.map((f) => [f.code, f.kind === 'mitigation' ? 5 : f.kind === 'detection' ? 3 : 1]));

test('criticality covers every aspect: consequence, likelihood, redundancy and detectability on 1–5 scales', () => {
    const kinds = new Set(CRIT_FACTORS.map((f) => f.kind));
    for (const k of ['consequence', 'likelihood', 'mitigation', 'detection']) assert.ok(kinds.has(k), k);
    for (const code of ['SAF', 'ENV', 'REG', 'QLT', 'CUS', 'PRD', 'DTC', 'MTT', 'SDM', 'RED', 'CON', 'AGE', 'HIS', 'DUT', 'SUP', 'DET']) assert.ok(CRIT_FACTORS.some((f) => f.code === code), code);
    for (const f of CRIT_FACTORS) assert.equal(f.levels.length, 5, f.code);
});

test('the worst consequence governs and likelihood is weighted', () => {
    const r = { ...base(), PRD: 5, CON: 4, HIS: 4, AGE: 3, DUT: 3, SUP: 3 };
    const x = scoreCriticality(r, S);
    assert.equal(x.consequence, 5);
    assert.equal(x.likelihood, 4); // (3*4+2*3+3*4+2*3+2*3)/12 = 3.5 -> 4
    assert.equal(x.risk, 20);
    assert.equal(x.cls, 'A');
    assert.deepEqual(x.drivers, ['Production and throughput']);
    assert.equal(x.strategy, 'condition_based');
    assert.equal(x.reviewMonths, 12);
});

test('redundancy lowers operational consequences only, never safety', () => {
    const r = { ...base(), PRD: 5, CON: 3, HIS: 3, AGE: 3, DUT: 3, SUP: 3 };
    assert.equal(scoreCriticality(r, S).consequence, 5);
    assert.equal(scoreCriticality({ ...r, RED: 1 }, S).consequence, 3);
    assert.equal(scoreCriticality({ ...r, RED: 2 }, S).consequence, 4);
    assert.equal(scoreCriticality({ ...r, SAF: 5, RED: 1 }, S).consequence, 5);
});

test('HSE override forces class A at 5 and at least B at 4; it can be switched off', () => {
    const r = { ...base(), SAF: 5 }; // likelihood 1 -> risk 5 -> class C on the matrix
    const x = scoreCriticality(r, S);
    assert.equal(x.matrixClass, 'C');
    assert.equal(x.cls, 'A');
    assert.match(x.override, /Health and safety/);
    assert.equal(scoreCriticality({ ...base(), ENV: 4 }, S).cls, 'B');
    assert.equal(scoreCriticality(r, { ...S, hseOverride: false }).cls, 'C');
});

test('very poor condition or chronic failure lifts likelihood; borderline factors are reported', () => {
    assert.equal(scoreCriticality({ ...base(), CON: 5 }, S).likelihood, 4);
    const r = { ...base(), PRD: 3, CON: 3, HIS: 3, AGE: 3, DUT: 3, SUP: 3 }; // C3 x L3 = 9 -> B, one step down -> C
    const x = scoreCriticality(r, S);
    assert.equal(x.cls, 'B');
    assert.ok(x.swing.includes('Production and throughput'));
    assert.ok(x.rpn === x.risk * x.detection);
});

test('high ratings need evidence; settings are validated', () => {
    assert.throws(() => cleanRatings({ ...base(), SAF: 4 }, {}), /evidence/);
    assert.ok(cleanRatings({ ...base(), SAF: 4 }, { SAF: 'Guard missing on drive coupling, see inspection IR-22' }).notes.SAF);
    assert.throws(() => cleanRatings({ ...base(), SAF: 6 }, {}), /1 to 5/);
    assert.throws(() => cleanSettings({ ...S, thresholds: { A: 9, B: 9, C: 4 } }), /A > B > C/);
    assert.throws(() => cleanSettings({ ...S, reviewMonths: { A: 36, B: 24, C: 36, D: 48 } }), /reviewed at least as often/);
    assert.deepEqual(cleanSettings(S).thresholds, S.thresholds);
});

test('options appraisal: whole-life cost, NPV, equivalent annual cost, payback', () => {
    const opts = cleanOptions([
        { type: 'do_nothing', label: 'Continue', capex: 0, annualOpex: 300, annualBenefit: 0, lifeYears: 5, residualValue: 0, riskAfter: 16 },
        { type: 'replace', label: 'Replace', capex: 1000, annualOpex: 50, annualBenefit: 300, lifeYears: 5, residualValue: 100, riskAfter: 4 },
    ]);
    const a = analyseOption(opts[1], 10);
    // LCC = 1000 + 50*3.7908 - 100/1.61051 = 1127.45 ; NPV = -1000 + 250*3.7908 + 62.09 = 9.79
    assert.ok(Math.abs(a.lcc - 1127.45) < 0.05, String(a.lcc));
    assert.ok(Math.abs(a.npv - 9.79) < 0.05, String(a.npv));
    assert.equal(a.paybackYears, 4);
    assert.ok(Math.abs(a.eac - 297.42) < 0.1, String(a.eac));
    assert.equal(suggestOption(opts, 10), 'OPT-2');
    assert.throws(() => cleanOptions([opts[1], { ...opts[1] }]), /Continue as is/);
    assert.throws(() => cleanOptions([{ ...opts[0], capex: 5 }, opts[1]]), /no capital cost/);
});

test('lifecycle plans refuse run-to-failure for class A', () => {
    const p = { usefulLifeYears: 20, renewalAtLifePct: 90, renewalConditionRating: 4, strategyByClass: { A: 'condition_based', B: 'time_based', C: 'inspection', D: 'run_to_failure' }, inspectionMonths: 6, disposalRoute: 'sell', notes: '' };
    assert.equal(cleanLifecyclePlan(p).usefulLifeYears, 20);
    assert.throws(() => cleanLifecyclePlan({ ...p, strategyByClass: { ...p.strategyByClass, A: 'run_to_failure' } }), /cannot be run to failure/);
});

test('renewal forecast: due year, condition pulls forward, overdue falls in this year, cost escalates', () => {
    const f = forecastAsset({ tag: 'A', inServiceYear: 2016, lifeYears: 15, renewalAtLifePct: 100, condition: 2, renewalConditionRating: 4, cost: 1000, cls: 'B' }, 2026, 5);
    assert.equal(f.renewalYear, 2031);
    assert.equal(f.escalated, 1276.28);
    const poor = forecastAsset({ tag: 'B', inServiceYear: 2020, lifeYears: 20, renewalAtLifePct: 100, condition: 4, renewalConditionRating: 4, cost: 1000, cls: 'A' }, 2026, 5);
    assert.equal(poor.renewalYear, 2027);
    const old = forecastAsset({ tag: 'C', inServiceYear: 2000, lifeYears: 10, renewalAtLifePct: 100, condition: null, renewalConditionRating: 4, cost: 10, cls: '' }, 2026, 5);
    assert.equal(old.renewalYear, 2026);
    assert.match(old.reason, /Overdue since 2010/);
    assert.equal(forecastAsset({ tag: 'D', inServiceYear: null, lifeYears: 10, renewalAtLifePct: 100, condition: null, renewalConditionRating: 4, cost: 1, cls: '' }, 2026, 5).renewalYear, null);
    assert.equal(yearOf('2019-04-01', 2026), 2019);
    assert.equal(yearOf(2031, 2026), null);
    assert.equal(lifeFromCatalog({ depreciable: true, min: 10, max: 20 }), 15);
    assert.deepEqual(detectServiceDateAttributes([{ code: 'X1', name: 'Warranty expiry date', dataType: 'date' }, { code: 'X2', name: 'Purchase date', dataType: 'date' }, { code: 'X3', name: 'Commissioning date', dataType: 'date' }]), ['X3', 'X2']);
});

test('need priority and strategy validation', () => {
    assert.equal(needPriority('safety', 'A', '2026-12-31', '2026-12-02').band, 'P1');
    assert.equal(needPriority('other', 'D', '2030-01-01', '2026-12-02').band, 'P4');
    const s = { policy: 'x'.repeat(60), scope: 'All sites and plant', horizonYears: 5, objectives: [{ title: 'Raise availability', kpi: 'Availability', target: 95, unit: '%', direction: 'at_least', dueYear: 2027 }] };
    assert.equal(cleanStrategy(s, 2026).objectives[0].code, 'OBJ-01');
    assert.throws(() => cleanStrategy({ ...s, objectives: [] }, 2026), /objectives/);
});

test('roles, separation of duties, chart of authority and actions are wired', () => {
    const policy = readFileSync(new URL('../../backend/permissionPolicy.ts', import.meta.url), 'utf8');
    for (const k of ['AST.planning.view', 'AST.planning.manage', 'AST.planning.approve', 'AST.planning.setup', 'AST.case.finance']) assert.ok(policy.includes(`p('${k}'`), k);
    for (const id of ['ast_planner', 'ast_strategy_approver', 'ast_capital_finance', 'ast_planning_admin', 'ast-planning-maker-checker', 'ast-planning-finance', 'ast-finance-approve', 'ast-setup-approve']) assert.ok(policy.includes(`'${id}'`), id);
    const routes = readFileSync(new URL('../../backend/astPlanning.ts', import.meta.url), 'utf8');
    assert.match(routes, /approvalRoute\(ctx\.orgId, preparer, Number\(d\.amount\) \|\| 0, authority/);
    assert.match(routes, /You gave the finance review, so someone else must approve it/);
    assert.ok((routes.match(/await record\(ctx,/g) || []).length >= 12, 'every change is audited');
    const adapters = readFileSync(new URL('../../backend/workflowAdapters.ts', import.meta.url), 'utf8');
    assert.match(adapters, /assets, astNeeds, astCriticality, astPlans, astStrategy, astCases,/);
    const index = readFileSync(new URL('../../backend/index.ts', import.meta.url), 'utf8');
    assert.match(index, /\.\.\.astPlanningRoutes,/);
});
