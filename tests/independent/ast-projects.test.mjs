import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_MODULE_METADATA } from '../../backend/moduleDefaults.ts';
import { FINANCIAL_GATE, PROJECT_STAGES, budgetOf, cleanIdea, cleanReview, cleanSchedule, nextStage, reviewBudget } from '../../backend/astProjectsModel.ts';

const idea = { name: 'New bottling line 3', nodeId: 'cc1', assetGroup: 'PM', assetCategory: '', projectType: 'PTY-01-02', impact: 'PIM-002', benefitTypes: ['PBE-001'],
    description: 'Add a third bottling line to meet the 2028 demand forecast.', benefits: 'Plus 30% filling capacity and less overtime.', estimate: 250000000, desiredYear: 2027, replacesAsset: '', notes: '' };
const sections = Object.fromEntries(['requirements', 'site', 'utilities', 'integration', 'hse', 'standards', 'operations', 'alternatives', 'risks'].map((k) => [k, 'Assessed in detail, see note.']));
const review = { sections, feasibility: 'feasible', conditions: '', estimateClass: '3', contingencyPct: 20, durationMonths: 14, recommended: 'OPT-2',
    recommendationReason: 'Lowest whole-life cost per unit and removes the capacity gap.',
    options: [{ type: 'do_nothing', label: 'Continue', capex: 0, annualOpex: 1000, annualBenefit: 0, lifeYears: 10, residualValue: 0, riskAfter: 12 },
        { type: 'new', label: 'New line', capex: 1000, annualOpex: 100, annualBenefit: 400, lifeYears: 10, residualValue: 50, riskAfter: 4 }] };

test('the lifecycle runs from bucket list to handover with a financial gate after technical review', () => {
    assert.deepEqual(PROJECT_STAGES.map((s) => s.code), ['bucket', 'technical_review', 'rfp', 'evaluation', 'execution_planning', 'execution', 'commissioning', 'handover']);
    assert.equal(FINANCIAL_GATE, 'technical_review');
    assert.equal(nextStage('technical_review').code, 'rfp');
    assert.equal(nextStage('handover'), undefined);
    for (const s of PROJECT_STAGES) assert.ok(s.deliverables.length >= 3, s.code);
});

test('project options are MEMS Asset Management metadata with the requested classifications', () => {
    const ast = DEFAULT_MODULE_METADATA.AST;
    const types = ast.find((l) => l.key === 'projectTypes').items, impacts = ast.find((l) => l.key === 'projectImpacts').items;
    for (const label of ['Plant – small equipment', 'Plant – big equipment', 'Trucks and heavy vehicles', 'Tools']) assert.ok(types.some((t) => t.label === label && t.selectable), label);
    assert.ok(types.filter((t) => !t.category).every((t) => t.selectable === false), 'type groups are headings only');
    for (const label of ['Business as usual (sustaining)', 'Capacity expansion', 'Legal or regulatory requirement']) assert.ok(impacts.some((t) => t.label === label), label);
    assert.ok(ast.some((l) => l.key === 'projectBenefits'));
});

test('an idea needs the basics but no technical detail', () => {
    assert.equal(cleanIdea(idea, 2026).name, 'New bottling line 3');
    assert.throws(() => cleanIdea({ ...idea, nodeId: '' }, 2026), /cost center/);
    assert.throws(() => cleanIdea({ ...idea, impact: '' }, 2026), /impact/);
    assert.throws(() => cleanIdea({ ...idea, benefits: 'more' }, 2026), /benefits/);
    assert.throws(() => cleanIdea({ ...idea, desiredYear: 2020 }, 2026), /2026 or later/);
});

test('technical review covers every consideration and sets the budget with contingency', () => {
    const r = cleanReview(review);
    const b = reviewBudget(r, 10);
    assert.equal(b.capex, 1000);
    assert.equal(b.contingency, 200);
    assert.equal(b.budget, 1200);
    assert.equal(b.analysis.length, 2);
    assert.throws(() => cleanReview({ ...review, sections: { ...sections, hse: '' } }), /permits/);
    assert.throws(() => cleanReview({ ...review, feasibility: 'feasible_with_conditions' }), /conditions/);
    assert.throws(() => cleanReview({ ...review, recommended: 'OPT-9' }), /recommended/);
});

test('schedule: stages in order, task dates and dependencies checked', () => {
    const s = cleanSchedule({ stages: [{ stage: 'technical_review', start: '2027-01-01', end: '2027-02-28' }, { stage: 'rfp', start: '2027-03-01', end: '2027-04-30' }],
        tasks: [{ id: 'T-001', name: 'Site survey', stage: 'technical_review', start: '2027-01-05', end: '2027-01-20', progress: 50, owner: 'Eng', dependsOn: '' },
            { id: 'T-002', name: 'Write RFP', stage: 'rfp', start: '2027-03-01', end: '2027-03-20', progress: 0, owner: '', dependsOn: 'T-001' }] });
    assert.equal(s.tasks.length, 2);
    assert.throws(() => cleanSchedule({ stages: [{ stage: 'rfp', start: '2027-03-01', end: '2027-02-01' }] }), /end date/);
    assert.throws(() => cleanSchedule({ tasks: [{ id: 'T-001', name: 'A task', stage: 'rfp', start: '2027-03-01', end: '2027-03-02', progress: 0, dependsOn: 'T-002' }, { id: 'T-002', name: 'B task', stage: 'rfp', start: '2027-03-05', end: '2027-03-06', progress: 0 }] }), /starts before/);
    assert.equal(budgetOf({ budget: { approved: 1000, committed: 300, actual: 200 } }).remaining, 500);
});

test('gates are maker-checker, the money gate goes through finance and the chart of authority, and everything is audited', () => {
    const src = readFileSync(new URL('../../backend/astProjects.ts', import.meta.url), 'utf8');
    assert.match(src, /You proposed this project or requested this gate, so someone else must decide/);
    assert.match(src, /if \(stage === FINANCIAL_GATE\)/);
    assert.match(src, /approvalRoute\(ctx\.orgId, requester, Number\(gate\.amount\) \|\| 0/);
    assert.match(src, /You gave the finance review, so someone else must approve/);
    assert.match(src, /Complete the stage first/);
    assert.ok((src.match(/await record\(ctx,/g) || []).length >= 6);
    const policy = readFileSync(new URL('../../backend/permissionPolicy.ts', import.meta.url), 'utf8');
    for (const k of ['ast_project_proposer', 'ast_project_manager', 'ast_project_gate_approver', 'ast-projects-maker-checker', 'ast-projects-finance', "p('AST.projects.approve'"]) assert.ok(policy.includes(k), k);
    const adapters = readFileSync(new URL('../../backend/workflowAdapters.ts', import.meta.url), 'utf8');
    assert.match(adapters, /astCases, astProjects,/);
    assert.match(readFileSync(new URL('../../backend/index.ts', import.meta.url), 'utf8'), /\.\.\.astProjectRoutes,/);
});
