import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_MODULE_METADATA } from '../../backend/moduleDefaults.ts';
import {
    BENEFIT_STATUS, FINANCIAL_GATE, LIST_KEYS, PROJECT_ID, RESTORABLE, STAGE_KEYS, baselineVariance, budgetOf, cleanBenefits, cleanIdea, cleanReview, cleanSchedule,
    cpm, earnedValue, ideaNumber, makeBaseline, nextStage, projectNumber, resourceLoad, reviewBudget, stageCode, deliverablesOf,
} from '../../backend/astProjectsModel.ts';

const AST = DEFAULT_MODULE_METADATA.AST;
const lists = Object.fromEntries(LIST_KEYS.map((k) => [k, AST.find((l) => l.key === k).items.filter((x) => x.active !== false)
    .map((x) => ({ code: x.code, label: x.label, category: x.category ?? '', description: x.description ?? '', color: x.color ?? '', selectable: x.selectable !== false }))]));
const by = { uid: 'u1', name: 'Asha', at: '2026-12-02T08:00:00Z' };
const idea = { name: 'New bottling line 3', nodeId: 'cc1', assetGroup: 'PM', assetCategory: '', projectType: 'PTY-01-02', impact: 'PIM-002',
    description: 'Add a third bottling line to meet the 2028 demand forecast.', estimate: 250000000, desiredYear: 2027, replacesAsset: '', notes: '' };
const sections = Object.fromEntries(lists.projectReviewSections.map((x) => [x.code, 'Assessed in detail, see note.']));
const review = { sections, feasibility: 'PFE-001', conditions: '', estimateClass: 'PEC-003', contingencyPct: 20, durationMonths: 14, recommended: 'OPT-2',
    recommendationReason: 'Lowest whole-life cost per unit and removes the capacity gap.',
    options: [{ type: 'POT-001', label: 'Continue', capex: 0, annualOpex: 1000, annualBenefit: 0, lifeYears: 10, residualValue: 0, riskAfter: 12 },
        { type: 'POT-006', label: 'New line', capex: 1000, annualOpex: 100, annualBenefit: 400, lifeYears: 10, residualValue: 50, riskAfter: 4 }] };
const task = (id, start, end, extra = {}) => ({ id, name: `Task ${id}`, stage: 'execution', start, end, progress: 0, owner: '', milestone: false, budget: 0, category: '', predecessors: [], resources: [], ...extra });

test('eight codified stages with a financial gate after technical review; every list is AST metadata', () => {
    assert.deepEqual([...STAGE_KEYS], ['bucket', 'technical_review', 'rfp', 'evaluation', 'execution_planning', 'execution', 'commissioning', 'handover']);
    assert.equal(FINANCIAL_GATE, 'technical_review');
    assert.equal(nextStage('technical_review'), 'rfp');
    assert.equal(nextStage('handover'), undefined);
    assert.deepEqual(STAGE_KEYS.map(stageCode), lists.projectStages.map((x) => x.code));
    for (const k of STAGE_KEYS) assert.ok(deliverablesOf(lists, k).length >= 3, k);
    for (const k of LIST_KEYS) assert.ok(lists[k].length >= 3, k);
    for (const k of LIST_KEYS) for (const x of lists[k]) assert.match(x.code, /^P[A-Z]{2}-\d{2,3}(-\d{2})?$/, `${k} ${x.code} is codified`);
    assert.ok(lists.projectOptionTypes.some((x) => x.category === 'base'));
    assert.ok(lists.projectFeasibility.some((x) => x.category === 'blocks'));
});

test('numbering is codified: IDEA_YYYY_ then a sequence, projects PRJ_YYYY_', () => {
    assert.equal(ideaNumber(2026, 7), 'IDEA_2026_000007');
    assert.equal(projectNumber(2027, 123), 'PRJ_2027_000123');
    assert.match(ideaNumber(2026, 7), PROJECT_ID);
    assert.doesNotMatch('IDEA_26_1', PROJECT_ID);
    const src = readFileSync(new URL('../../backend/astProjects.ts', import.meta.url), 'utf8');
    assert.match(src, /nextOrgCounter\(ctx\.orgId, `astIdea\$\{year\}`\)/);
    assert.match(src, /projectNumber\(year, await nextOrgCounter\(ctx\.orgId, `astProject\$\{year\}`\)\)/);
});

test('an idea takes codified lists only and no free-text benefits', () => {
    const i = cleanIdea(idea, lists, 2026);
    assert.equal(i.projectTypeLabel, 'Plant and production equipment › Plant – big equipment');
    assert.equal(i.impactLabel, 'Capacity expansion');
    assert.equal('benefits' in i, false);
    assert.throws(() => cleanIdea({ ...idea, projectType: 'PTY-01' }, lists, 2026), /project type/);
    assert.throws(() => cleanIdea({ ...idea, impact: 'Capacity' }, lists, 2026), /impact/);
    assert.throws(() => cleanIdea({ ...idea, desiredYear: 2025 }, lists, 2026), /2026 or later/);
});

test('benefits are points; verified points are locked and cannot be removed', () => {
    const first = cleanBenefits([{ type: 'PBE-001', description: 'Plus 30% filling capacity', target: 30, unit: '%' }, { type: 'PBE-002', description: 'Less overtime on lines 1 and 2' }], [], lists, by);
    assert.deepEqual(first.map((b) => b.code), ['BEN-01', 'BEN-02']);
    assert.ok(first.every((b) => b.status === BENEFIT_STATUS.claimed && b.addedBy === 'u1'));
    assert.throws(() => cleanBenefits([], [], lists, by), /at least one/);
    assert.throws(() => cleanBenefits([{ type: 'Output', description: 'Plus 30% filling capacity' }], [], lists, by), /benefit type/);
    const verified = [{ ...first[0], status: BENEFIT_STATUS.verified, actual: 32, evidence: 'OEE report', verifiedBy: 'u2' }, first[1]];
    const edited = cleanBenefits([{ code: 'BEN-01', type: 'PBE-003', description: 'Tampered with after verification' }, { code: 'BEN-02', type: 'PBE-002', description: 'Less overtime, now 20%' }, { type: 'PBE-003', description: 'Lower energy per bottle' }], verified, lists, { ...by, uid: 'u3' });
    assert.equal(edited[0].description, 'Plus 30% filling capacity', 'a verified point is kept exactly');
    assert.equal(edited[0].status, BENEFIT_STATUS.verified);
    assert.equal(edited[1].addedBy, 'u1', 'the original author is kept');
    assert.equal(edited[2].code, 'BEN-03');
    assert.throws(() => cleanBenefits([{ code: 'BEN-02', type: 'PBE-002', description: 'Less overtime only here' }], verified, lists, by), /BEN-01 is verified and cannot be removed/);
});

test('technical review uses metadata sections, a base option and an estimate class; budget adds contingency', () => {
    const r = cleanReview(review, lists);
    assert.deepEqual(Object.keys(r.sections), lists.projectReviewSections.map((x) => x.code));
    assert.equal(reviewBudget(r, 12).budget, 1200);
    assert.throws(() => cleanReview({ ...review, options: [review.options[1], { ...review.options[1], type: 'POT-004' }] }, lists), /Continue as is/);
    assert.throws(() => cleanReview({ ...review, feasibility: 'PFE-002' }, lists), /conditions/);
    assert.throws(() => cleanReview({ ...review, estimateClass: '3' }, lists), /estimate class/);
    assert.throws(() => cleanReview({ ...review, sections: { ...sections, 'PRS-003': '' } }, lists), /Utilities/);
});

test('schedule: dependencies with lag, loops refused, critical path and float computed', () => {
    const s = cleanSchedule({ stages: [], tasks: [
        task('T-001', '2027-01-04', '2027-01-08'),
        task('T-002', '2027-01-04', '2027-01-06', { predecessors: [{ id: 'T-001', lag: 2 }] }),
        task('T-003', '2027-01-04', '2027-01-05', { predecessors: [{ id: 'T-001', lag: 0 }] }),
        task('T-004', '2027-01-04', '2027-01-04', { milestone: true, predecessors: [{ id: 'T-002', lag: 0 }, { id: 'T-003', lag: 0 }] }),
    ] }, lists);
    const c = cpm(s.tasks);
    const row = Object.fromEntries(c.rows.map((r) => [r.id, r]));
    assert.equal(row['T-002'].es, '2027-01-11', 'starts the day after T-001 plus 2 days lag');
    assert.equal(row['T-002'].pushedDays, 7);
    assert.equal(row['T-003'].float, 3);
    assert.deepEqual(c.criticalIds.sort(), ['T-001', 'T-002', 'T-004']);
    assert.equal(c.finish, '2027-01-14', 'the milestone falls the day after its last predecessor');
    assert.throws(() => cleanSchedule({ tasks: [task('T-001', '2027-01-01', '2027-01-02', { predecessors: [{ id: 'T-002', lag: 0 }] }), task('T-002', '2027-01-01', '2027-01-02', { predecessors: [{ id: 'T-001', lag: 0 }] })] }, lists), /Dependency loop/);
    assert.throws(() => cleanSchedule({ tasks: [task('T-001', '2027-01-01', '2027-01-02', { category: 'Steel' })] }, lists), /cost category/);
});

test('baselines, variance and earned value', () => {
    const tasks = [task('T-001', '2027-01-01', '2027-01-10', { budget: 1000, progress: 50 }), task('T-002', '2027-01-11', '2027-01-20', { budget: 1000 })];
    const b = makeBaseline('Approved plan', tasks, 2000, [], { name: 'Asha', at: by.at });
    assert.equal(b.code, 'BL-01');
    const slipped = [{ ...tasks[0], end: '2027-01-13' }, tasks[1]];
    assert.equal(baselineVariance(slipped, b).find((v) => v.id === 'T-001').finishVar, 3);
    const ev = earnedValue(tasks, b, 600, '2027-01-10');
    assert.equal(ev.bac, 2000); assert.equal(ev.pv, 1000); assert.equal(ev.ev, 500); assert.equal(ev.spi, 0.5); assert.equal(ev.cpi, 0.83);
    assert.ok(ev.eac > 2000 && ev.vac < 0);
    assert.equal(ev.baselined, true);
});

test('resource load flags weeks over 40 hours', () => {
    const r = resourceLoad([task('T-001', '2027-01-04', '2027-01-08', { resources: [{ type: 'PRE-002', name: 'Wanjiru', hours: 60 }] })]);
    assert.equal(r[0].overWeeks, 1);
    assert.equal(r[0].total, 60);
});

test('budget: committed and actual come from entries, reversals cancel them', () => {
    const b = budgetOf({ estimate: 100, budget: { technical: 1200, approved: 1200 }, costPlan: [{ category: 'PCC-001', amount: 900 }],
        costEntries: [{ code: 'CE-001', kind: 'commitment', category: 'PCC-001', amount: 500 }, { code: 'CE-002', kind: 'actual', category: 'PCC-001', amount: 200 }, { code: 'CE-003', kind: 'actual', category: 'PCC-001', amount: 200, reverses: 'CE-002' }] });
    assert.equal(b.committed, 500); assert.equal(b.actual, 0); assert.equal(b.approved, 1200);
});

test('restore never rolls back identity, finance records, benefits or history', () => {
    for (const k of ['id', 'projectNumber', 'createdBy', 'costEntries', 'benefits', 'history', 'version', 'gates', 'budget']) assert.ok(!RESTORABLE.includes(k), k);
    for (const k of ['review', 'schedule', 'description']) assert.ok(RESTORABLE.includes(k), k);
});

test('owner rights end after the idea; roles, separation of duties, override and audit are wired', () => {
    const src = readFileSync(new URL('../../backend/astProjects.ts', import.meta.url), 'utf8');
    assert.match(src, /so someone else must decide/);
    assert.match(src, /You added this benefit point, so someone else must verify it/);
    assert.match(src, /Beyond the idea, only a Project Gate Approver/);
    assert.match(src, /Choose a stage up to the current one to restart at/);
    assert.match(src, /bypass\(ctx, 'ast\.project\.restore_maker'\)/);
    assert.match(src, /versions\/\$\{String/);
    assert.ok((src.match(/await record\(ctx,/g) || []).length >= 10);
    const policy = readFileSync(new URL('../../backend/permissionPolicy.ts', import.meta.url), 'utf8');
    for (const k of ["p('AST.projects.review'", "p('AST.projects.progress'", "p('AST.projects.verify'", "p('AST.projects.restore'", 'ast_project_reviewer', 'ast_benefits_verifier',
        'ast-projects-verify', 'ast-projects-restore-approve', 'ast-projects-review-approve', 'ast-projects-maker-checker', 'ast-projects-finance']) assert.ok(policy.includes(k), k);
    const adapters = readFileSync(new URL('../../backend/workflowAdapters.ts', import.meta.url), 'utf8');
    assert.match(adapters, /restore_pending/);
    const ui = ['ProjectDetail', 'Versions', 'ProjectTabs'].map((f) => readFileSync(new URL(`../../src/org/astProjects/${f}.tsx`, import.meta.url), 'utf8')).join('\n');
    assert.match(ui, /testOverride=\{!!/);
    assert.match(ui, /ring-blue-500/);
    assert.match(readFileSync(new URL('../../src/org/astProjects/Pickers.tsx', import.meta.url), 'utf8'), /Starts at the highest level you can view/);
});
