// ---------------------------------------------------------------------------
// Asset Acquisition & Projects (AST): project inception lifecycle, pure rules (no database).
//
// A project moves from an idea to handover through stages separated by approval gates (stage-gate model, as in
// PMI / PRINCE2 and the AACE cost-estimate maturity classes):
//
//   1 Bucket list            idea logged with cost center, asset type, project type, impact, benefits, rough estimate
//   2 Technical review       technical considerations, options and cost-benefit, estimate class, contingency
//   3 Under RFP              requests for proposal / quotation prepared and issued
//   4 Evaluation & award     bids evaluated, supplier recommended and awarded
//   5 Execution planning     detailed design, baseline schedule (Gantt), cost plan, risk register
//   6 Execution              procurement, construction, installation, progress and cost tracking
//   7 Commissioning          testing, performance acceptance, punch list
//   8 Handover & close-out   asset registered, documents handed over, lessons learned, budget closed
//
// Every gate is maker-checker. Gate 2 (technical review → RFP) commits money, so it needs a finance review and then
// approval through the organization's chart of authority on the approved budget (estimate + contingency).
// Each stage has a deliverables checklist that must be complete before its gate is requested.
// The schedule (stage plan and tasks) and the budget lines prepare the project-management phase.
// ---------------------------------------------------------------------------
import { analyseOption, cleanOptions, type CaseOption } from './astPlanningModel';

export type Obj = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface Stage { code: string; n: number; label: string; short: string; purpose: string; deliverables: Array<{ code: string; label: string }>; built: boolean }
const D = (code: string, label: string) => ({ code, label });

export const PROJECT_STAGES: Stage[] = [
    { code: 'bucket', n: 1, label: 'Bucket list', short: 'Idea', built: true, purpose: 'Log the idea with its cost center, asset type, impact, benefits and a rough estimate.',
        deliverables: [D('idea_logged', 'Idea logged with cost center, asset type, type and impact'), D('benefits_stated', 'Potential benefits described'), D('rough_estimate', 'Rough order-of-magnitude cost given')] },
    { code: 'technical_review', n: 2, label: 'Technical review', short: 'Review', built: true, purpose: 'Assess technical feasibility, compare options on whole-life cost and benefit, and set the budget.',
        deliverables: [D('technical_assessment', 'Technical considerations assessed'), D('options_appraised', 'Options appraised with cost-benefit analysis'), D('estimate_class', 'Estimate class and contingency set'), D('risks_identified', 'Key risks and permits identified')] },
    { code: 'rfp', n: 3, label: 'Under RFP', short: 'RFP', built: false, purpose: 'Prepare and issue the request for proposal or quotation to qualified suppliers.',
        deliverables: [D('scope_of_work', 'Scope of work and technical specification written'), D('supplier_list', 'Qualified suppliers short-listed'), D('evaluation_criteria', 'Evaluation criteria and weights agreed'), D('rfp_issued', 'RFP issued with closing date')] },
    { code: 'evaluation', n: 4, label: 'Evaluation & award', short: 'Award', built: false, purpose: 'Evaluate bids technically and commercially and award the contract.',
        deliverables: [D('bids_opened', 'Bids opened and recorded'), D('technical_evaluation', 'Technical evaluation done'), D('commercial_evaluation', 'Commercial evaluation done'), D('award_approved', 'Award recommendation approved and contract signed')] },
    { code: 'execution_planning', n: 5, label: 'Execution planning', short: 'Plan', built: false, purpose: 'Detailed design, baseline schedule, cost plan, risk register and team.',
        deliverables: [D('detailed_design', 'Detailed design approved'), D('baseline_schedule', 'Baseline schedule set (Gantt)'), D('cost_plan', 'Cost plan by budget line'), D('risk_register', 'Risk register and HSE plan'), D('team_assigned', 'Project team and responsibilities assigned')] },
    { code: 'execution', n: 6, label: 'Execution', short: 'Execute', built: false, purpose: 'Procure, build and install; track progress, cost and changes.',
        deliverables: [D('procurement_done', 'Equipment and services procured'), D('installation_done', 'Construction and installation complete'), D('changes_controlled', 'Changes approved through change control'), D('progress_reported', 'Progress and cost reported to the end')] },
    { code: 'commissioning', n: 7, label: 'Commissioning', short: 'Commission', built: false, purpose: 'Test, commission and accept performance.',
        deliverables: [D('pre_commissioning', 'Pre-commissioning checks done'), D('performance_test', 'Performance test passed'), D('punch_list', 'Punch list closed'), D('operator_training', 'Operators and maintainers trained')] },
    { code: 'handover', n: 8, label: 'Handover & close-out', short: 'Handover', built: false, purpose: 'Hand the asset to operations, register it and close the project.',
        deliverables: [D('asset_registered', 'Asset registered in the asset register'), D('documents_handed', 'Drawings, manuals and certificates handed over'), D('spares_set', 'Spares and maintenance plan set up'), D('lessons_learned', 'Lessons learned recorded'), D('budget_closed', 'Final cost reported and budget closed')] },
];
export const STAGE_CODES = PROJECT_STAGES.map((x) => x.code);
export const stageOf = (code: string) => PROJECT_STAGES.find((x) => x.code === code);
export const nextStage = (code: string) => PROJECT_STAGES[PROJECT_STAGES.findIndex((x) => x.code === code) + 1];

/** The gate that commits money: it needs a finance review and chart-of-authority approval. */
export const FINANCIAL_GATE = 'technical_review';

// ----- Stage 1: the idea -----

export interface Idea { name: string; nodeId: string; assetGroup: string; assetCategory: string; projectType: string; impact: string; benefitTypes: string[]; description: string; benefits: string; estimate: number; desiredYear: number; replacesAsset: string; notes: string }

export function cleanIdea(raw: unknown, thisYear: number): Idea {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
    const name = s(o.name), description = s(o.description), benefits = s(o.benefits), notes = s(o.notes);
    if (name.length < 5 || name.length > 120) throw new Error('Give the project a name of 5 to 120 characters.');
    if (!/^[A-Za-z0-9_-]{1,120}$/.test(s(o.nodeId))) throw new Error('Choose the cost center.');
    if (!s(o.assetCategory) && !s(o.assetGroup)) throw new Error('Choose the asset type.');
    if (!s(o.projectType)) throw new Error('Choose the project type (capex classification).');
    if (!s(o.impact)) throw new Error('Choose the impact.');
    if (description.length < 30 || description.length > 3000) throw new Error('Describe the project in 30 to 3,000 characters.');
    if (benefits.length < 20 || benefits.length > 2000) throw new Error('Describe the potential benefits in 20 to 2,000 characters.');
    if (notes.length > 1000) throw new Error('Other information can be up to 1,000 characters.');
    const estimate = Number(o.estimate);
    if (!Number.isFinite(estimate) || estimate < 0 || estimate > 1e13) throw new Error('Enter a rough cost estimate (0 or more).');
    const desiredYear = Number(o.desiredYear);
    if (!Number.isInteger(desiredYear) || desiredYear < thisYear || desiredYear > thisYear + 20) throw new Error(`Choose the year you would like it done (${thisYear} or later).`);
    const replacesAsset = s(o.replacesAsset);
    if (replacesAsset && !/^AST-\d{6}$/.test(replacesAsset)) throw new Error('Choose a valid asset to replace.');
    const benefitTypes = [...new Set((Array.isArray(o.benefitTypes) ? o.benefitTypes : []).map(s).filter(Boolean))].slice(0, 10);
    return { name, nodeId: s(o.nodeId), assetGroup: s(o.assetGroup), assetCategory: s(o.assetCategory), projectType: s(o.projectType), impact: s(o.impact), benefitTypes, description, benefits, estimate: r2(estimate), desiredYear, replacesAsset, notes };
}

// ----- Stage 2: technical review -----

export const TECHNICAL_SECTIONS = [
    { code: 'requirements', label: 'Scope and requirements', hint: 'What the asset must do: capacity, duty, quality, standards.' },
    { code: 'site', label: 'Site, space and layout', hint: 'Location, footprint, foundations, access, building changes.' },
    { code: 'utilities', label: 'Utilities and services', hint: 'Power, water, steam, air, gas, drainage, IT and their capacity.' },
    { code: 'integration', label: 'Installation and integration', hint: 'Tie-ins, shutdown needed, interfaces with existing plant and systems.' },
    { code: 'hse', label: 'Health, safety, environment and permits', hint: 'Hazards, permits, licences, environmental approvals.' },
    { code: 'standards', label: 'Standards and compliance', hint: 'Codes, certification, statutory inspection, insurance.' },
    { code: 'operations', label: 'Operation and maintenance impact', hint: 'Staffing, skills, spares, maintenance strategy, running cost.' },
    { code: 'alternatives', label: 'Alternatives considered', hint: 'Other technical solutions and why they were set aside.' },
    { code: 'risks', label: 'Key risks', hint: 'Technical, schedule, cost and supply risks with mitigation.' },
] as const;

/** AACE International cost estimate classes (18R-97): maturity and expected accuracy. */
export const ESTIMATE_CLASSES = [
    { code: '5', label: 'Class 5 · concept screening', accuracy: '-50% to +100%', contingency: 40 },
    { code: '4', label: 'Class 4 · feasibility study', accuracy: '-30% to +50%', contingency: 30 },
    { code: '3', label: 'Class 3 · budget authorization', accuracy: '-20% to +30%', contingency: 20 },
    { code: '2', label: 'Class 2 · control estimate', accuracy: '-15% to +20%', contingency: 10 },
    { code: '1', label: 'Class 1 · bid or tender check', accuracy: '-10% to +15%', contingency: 5 },
] as const;

export interface Review { sections: Record<string, string>; feasibility: 'feasible' | 'feasible_with_conditions' | 'not_feasible'; conditions: string; options: CaseOption[]; recommended: string; recommendationReason: string; estimateClass: string; contingencyPct: number; durationMonths: number }

export function cleanReview(raw: unknown): Review {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
    const sec = (o.sections && typeof o.sections === 'object' ? o.sections : {}) as Obj;
    const sections: Record<string, string> = {};
    for (const x of TECHNICAL_SECTIONS) {
        const t = s(sec[x.code]);
        if (t.length < 10 || t.length > 3000) throw new Error(`${x.label}: write 10 to 3,000 characters (write "Not applicable" and why, if it does not apply).`);
        sections[x.code] = t;
    }
    const feasibility = s(o.feasibility);
    if (!['feasible', 'feasible_with_conditions', 'not_feasible'].includes(feasibility)) throw new Error('Give the technical feasibility conclusion.');
    const conditions = s(o.conditions);
    if (feasibility === 'feasible_with_conditions' && conditions.length < 10) throw new Error('State the conditions for feasibility.');
    const options = cleanOptions(o.options);
    const recommended = s(o.recommended);
    if (!options.some((x) => x.code === recommended)) throw new Error('Choose the recommended option.');
    const recommendationReason = s(o.recommendationReason);
    if (recommendationReason.length < 30 || recommendationReason.length > 2000) throw new Error('Explain the recommendation in 30 to 2,000 characters.');
    const estimateClass = s(o.estimateClass);
    if (!ESTIMATE_CLASSES.some((x) => x.code === estimateClass)) throw new Error('Choose the estimate class.');
    const contingencyPct = Number(o.contingencyPct);
    if (!Number.isFinite(contingencyPct) || contingencyPct < 0 || contingencyPct > 100) throw new Error('Contingency must be 0 to 100 percent.');
    const durationMonths = Number(o.durationMonths);
    if (!Number.isInteger(durationMonths) || durationMonths < 1 || durationMonths > 120) throw new Error('Estimated duration must be 1 to 120 months.');
    return { sections, feasibility: feasibility as Review['feasibility'], conditions, options, recommended, recommendationReason, estimateClass, contingencyPct: r2(contingencyPct), durationMonths };
}

/** Budget asked for at gate 2: the recommended option's capital cost plus contingency. */
export function reviewBudget(r: Review, ratePct: number) {
    const rec = r.options.find((x) => x.code === r.recommended)!;
    const contingency = r2((rec.capex * r.contingencyPct) / 100);
    return { capex: rec.capex, contingency, budget: r2(rec.capex + contingency), analysis: r.options.map((x) => analyseOption(x, ratePct)) };
}

// ----- Schedule and budget (preparing project management) -----

export interface StagePlan { stage: string; start: string; end: string }
export interface Task { id: string; name: string; stage: string; start: string; end: string; progress: number; owner: string; dependsOn: string }
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function cleanSchedule(raw: unknown): { stages: StagePlan[]; tasks: Task[] } {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
    const stagesIn = Array.isArray(o.stages) ? o.stages : [];
    const stages: StagePlan[] = [];
    for (const x of stagesIn) {
        const v = (x && typeof x === 'object' ? x : {}) as Obj;
        const stage = s(v.stage), start = s(v.start), end = s(v.end);
        if (!STAGE_CODES.includes(stage)) throw new Error('Unknown stage in the plan.');
        if (!start && !end) continue;
        if (!DATE.test(start) || !DATE.test(end) || end < start) throw new Error(`${stageOf(stage)!.label}: give a start and an end date on or after it.`);
        stages.push({ stage, start, end });
    }
    for (let i = 1; i < stages.length; i++) {
        const a = stages[i - 1], b = stages[i];
        if (STAGE_CODES.indexOf(b.stage) < STAGE_CODES.indexOf(a.stage)) throw new Error('List the stages in order.');
        if (b.start < a.start) throw new Error(`${stageOf(b.stage)!.label} cannot start before ${stageOf(a.stage)!.label}.`);
    }
    const tasksIn = Array.isArray(o.tasks) ? o.tasks : [];
    if (tasksIn.length > 300) throw new Error('A project can hold up to 300 tasks.');
    const ids = new Set<string>();
    const tasks = tasksIn.map((x, i) => {
        const v = (x && typeof x === 'object' ? x : {}) as Obj;
        const id = s(v.id) || `T-${String(i + 1).padStart(3, '0')}`;
        if (!/^T-\d{3}$/.test(id) || ids.has(id)) throw new Error(`Task ${i + 1}: invalid or duplicate id.`);
        ids.add(id);
        const name = s(v.name), stage = s(v.stage), start = s(v.start), end = s(v.end), owner = s(v.owner).slice(0, 80), dependsOn = s(v.dependsOn);
        if (name.length < 3 || name.length > 120) throw new Error(`Task ${i + 1}: name of 3 to 120 characters.`);
        if (!STAGE_CODES.includes(stage)) throw new Error(`Task ${i + 1}: choose its stage.`);
        if (!DATE.test(start) || !DATE.test(end) || end < start) throw new Error(`Task ${i + 1}: give a start and an end date on or after it.`);
        const progress = Number(v.progress);
        if (!Number.isInteger(progress) || progress < 0 || progress > 100) throw new Error(`Task ${i + 1}: progress must be 0 to 100.`);
        return { id, name, stage, start, end, progress, owner, dependsOn };
    });
    for (const t of tasks) {
        if (!t.dependsOn) continue;
        const p = tasks.find((x) => x.id === t.dependsOn);
        if (!p || p.id === t.id) throw new Error(`${t.name}: it must depend on another task in the list.`);
        if (t.start < p.end) throw new Error(`${t.name} starts before ${p.name} ends.`);
    }
    return { stages, tasks };
}

/** Budget view. Committed and actual will come from purchase orders and invoices once projects reach execution. */
export function budgetOf(p: Obj) {
    const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const b = (p.budget && typeof p.budget === 'object' ? p.budget : {}) as Obj;
    const approved = n(b.approved), committed = n(b.committed), actual = n(b.actual);
    return { rough: n(b.rough), technical: n(b.technical), approved, committed, actual, remaining: r2(approved - committed - actual), consumedPct: approved > 0 ? Math.round(((committed + actual) / approved) * 1000) / 10 : 0 };
}
