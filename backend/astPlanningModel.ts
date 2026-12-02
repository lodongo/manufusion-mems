// ---------------------------------------------------------------------------
// Asset Strategy & Planning (AST): pure rules, no database access, tested directly.
//
// 1. Asset criticality analysis. Each asset is rated on every aspect that decides how much its failure matters and
//    how likely failure is, on 1–5 scales with written descriptors (ISO 31000 style), the consequence categories of
//    ISO 14224 / NORSOK Z-008 and the likelihood drivers of ISO 55001 6.2 (condition, age, history, duty,
//    supportability), plus detectability (IEC 60812 FMECA):
//      - Consequence C (1–5) = the WORST consequence rating. Averaging would let a quiet asset hide a safety hazard.
//        Redundancy lowers only operational consequences: full automatic standby by 2, manual standby by 1.
//      - Likelihood L (1–5) = weighted mean of the likelihood factors, rounded half up; very poor condition or very
//        frequent failure lifts L to at least 4.
//      - Risk R = C × L (1–25) placed on a 5 × 5 matrix: class A ≥ 15, B ≥ 9, C ≥ 4, else D (organization setup).
//      - HSE override: a rating of 5 on safety, environment or legal compliance makes the asset class A; a 4 makes it
//        at least B (setup can switch this off).
//      - RPN = C × L × D (1–125) and a 0–100 index rank assets within a class.
//      - Sensitivity: the factors that, moved by one step, would change the class (borderline assessments).
//    The class drives the recommended care strategy, the review interval, the renewal priority and need priority.
// 2. Business case options appraisal: whole-life cost (ISO 15663), NPV, equivalent annual cost and payback.
// 3. Renewal forecast: end of life from in-service date and useful life, brought forward by poor condition.
// 4. Need priority from need type, criticality and urgency.
// ---------------------------------------------------------------------------

export type Obj = Record<string, unknown>;
const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const r2 = (n: number) => Math.round(n * 100) / 100;

export type Kind = 'consequence' | 'likelihood' | 'detection' | 'mitigation';
export interface CritFactor {
    code: string;
    kind: Kind;
    group: string;
    name: string;
    question: string;
    levels: [string, string, string, string, string];
    weight: number;
    hse?: boolean;
    /** Operational consequence: lowered by redundancy. */
    operational?: boolean;
}

export const CRIT_FACTORS: CritFactor[] = [
    // Consequence of failure (ISO 14224 consequence classes, NORSOK Z-008, ISO 31000 impact scale)
    { code: 'SAF', kind: 'consequence', group: 'Health, safety and environment', name: 'Health and safety', weight: 3, hse: true,
        question: 'If this asset fails, what is the worst credible harm to people?',
        levels: ['No credible injury', 'First aid case', 'Medical treatment or restricted work', 'Lost-time injury or occupational illness', 'Fatality, permanent disability or multiple serious injuries'] },
    { code: 'ENV', kind: 'consequence', group: 'Health, safety and environment', name: 'Environment', weight: 3, hse: true,
        question: 'What is the worst credible environmental effect of its failure?',
        levels: ['No environmental effect', 'Minor release contained on site', 'Release needing clean-up, reportable internally', 'Reportable release with short-term off-site impact', 'Major release with lasting off-site damage'] },
    { code: 'REG', kind: 'consequence', group: 'Health, safety and environment', name: 'Legal and regulatory compliance', weight: 3, hse: true,
        question: 'Would its failure breach a law, permit, licence or statutory inspection?',
        levels: ['No compliance effect', 'Internal procedure deviation', 'Minor permit or standard deviation, self-reported', 'Regulatory notice, fine or failed statutory inspection', 'Licence suspension, prosecution or forced shutdown'] },
    { code: 'QLT', kind: 'consequence', group: 'Product and customer', name: 'Product quality and food safety', weight: 2,
        question: 'What happens to product quality or food safety if it fails?',
        levels: ['No quality effect', 'Rework within the shift', 'Batch hold or downgrade', 'Batch rejection or customer complaint', 'Unsafe product reaches the market or recall'] },
    { code: 'CUS', kind: 'consequence', group: 'Product and customer', name: 'Customer and reputation', weight: 1, operational: true,
        question: 'How would customers and the organization\'s reputation be affected?',
        levels: ['Not noticed outside', 'Minor delay absorbed by stock', 'Late deliveries to some customers', 'Lost orders or key customer escalation', 'Lost major customer or national media coverage'] },
    { code: 'PRD', kind: 'consequence', group: 'Operations', name: 'Production and throughput', weight: 3, operational: true,
        question: 'How much production stops or slows when it fails?',
        levels: ['No production effect', 'Minor slowdown, recovered in the shift', 'One line or process slowed or partly stopped', 'One line or process stopped', 'Whole site or bottleneck process stopped'] },
    { code: 'DTC', kind: 'consequence', group: 'Operations', name: 'Downtime and financial loss', weight: 2, operational: true,
        question: 'What is the financial loss per day of outage (lost margin, penalties, extra cost)?',
        levels: ['Negligible', 'Low: within the cost center\'s monthly tolerance', 'Moderate: noticeable in the monthly result', 'High: material to the site\'s quarterly result', 'Severe: material to the organization\'s annual result'] },
    { code: 'MTT', kind: 'consequence', group: 'Operations', name: 'Restoration time', weight: 2, operational: true,
        question: 'How long does it take to restore service after a failure (repair or replace)?',
        levels: ['Under 2 hours', '2 to 8 hours', '8 hours to 2 days', '2 days to 2 weeks', 'More than 2 weeks or long-lead replacement'] },
    { code: 'SDM', kind: 'consequence', group: 'Operations', name: 'Secondary damage', weight: 1,
        question: 'Can its failure damage other assets, buildings or stock?',
        levels: ['No secondary damage', 'Minor damage to its own parts', 'Damage to connected equipment', 'Damage to several assets or stock', 'Fire, explosion or structural damage'] },
    // Mitigation
    { code: 'RED', kind: 'mitigation', group: 'Mitigation', name: 'Redundancy', weight: 0,
        question: 'Is there a standby that takes over when it fails?',
        levels: ['Full standby that switches over automatically', 'Standby started manually within the restoration window', 'Partial standby or alternative route at reduced output', 'Temporary hire or workaround possible', 'No standby or alternative'] },
    // Likelihood of failure (ISO 55001 6.2 asset management planning inputs)
    { code: 'CON', kind: 'likelihood', group: 'Likelihood of failure', name: 'Current condition', weight: 3,
        question: 'What is the asset\'s condition today (inspection, testing, condition monitoring)?',
        levels: ['As new', 'Good: minor wear only', 'Fair: wear needing planned attention', 'Poor: defects affecting performance', 'Very poor: failure expected soon'] },
    { code: 'AGE', kind: 'likelihood', group: 'Likelihood of failure', name: 'Age against useful life', weight: 2,
        question: 'How far through its expected useful life is the asset?',
        levels: ['Under 20% of useful life', '20% to 50%', '50% to 80%', '80% to 100%', 'Beyond its useful life'] },
    { code: 'HIS', kind: 'likelihood', group: 'Likelihood of failure', name: 'Failure history', weight: 3,
        question: 'How often has it failed in the last 12 months (breakdowns, not planned work)?',
        levels: ['No failures in over 2 years', 'One failure in the last 12 months', '2 to 3 failures', '4 to 6 failures', 'More than 6 failures or chronic repeat failure'] },
    { code: 'DUT', kind: 'likelihood', group: 'Likelihood of failure', name: 'Operating duty and environment', weight: 2,
        question: 'How hard is it worked and how harsh is its environment?',
        levels: ['Light duty, clean and controlled', 'Normal duty within design', 'Continuous duty or moderately harsh (dust, heat, moisture)', 'Near design limits or corrosive and abrasive', 'Beyond design, overloaded or severe environment'] },
    { code: 'SUP', kind: 'likelihood', group: 'Likelihood of failure', name: 'Maintainability and supportability', weight: 2,
        question: 'How easy is it to maintain, and are spares, skills and the manufacturer\'s support available?',
        levels: ['Fully supported, spares on hand, skills in-house', 'Supported, spares available locally', 'Some spares long-lead or skills external', 'Obsolescence notified or spares scarce', 'Obsolete, unsupported, no spares'] },
    // Detectability (IEC 60812 FMECA)
    { code: 'DET', kind: 'detection', group: 'Detectability', name: 'Detectability of failure', weight: 0,
        question: 'How much warning is there before it fails?',
        levels: ['Continuous monitoring with automatic alarm', 'Routine condition monitoring gives weeks of warning', 'Routine inspection gives some warning', 'Warning only by chance or very late', 'No warning: hidden or sudden failure'] },
];
export const FACTOR_CODES = CRIT_FACTORS.map((f) => f.code);
const F = new Map(CRIT_FACTORS.map((f) => [f.code, f]));

export type CritClass = 'A' | 'B' | 'C' | 'D';
export interface CritSettings {
    thresholds: { A: number; B: number; C: number };
    hseOverride: boolean;
    reviewMonths: Record<CritClass, number>;
    discountRatePct: number;
    escalationPct: number;
    forecastYears: number;
}
export const DEFAULT_PLANNING_SETTINGS: CritSettings = {
    thresholds: { A: 15, B: 9, C: 4 },
    hseOverride: true,
    reviewMonths: { A: 12, B: 24, C: 36, D: 48 },
    discountRatePct: 12,
    escalationPct: 5,
    forecastYears: 10,
};

export function cleanSettings(raw: unknown): CritSettings {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
    const t = (o.thresholds && typeof o.thresholds === 'object' ? o.thresholds : {}) as Obj;
    const rm = (o.reviewMonths && typeof o.reviewMonths === 'object' ? o.reviewMonths : {}) as Obj;
    const int = (v: unknown, lo: number, hi: number, what: string) => {
        const n = Number(v);
        if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${what} must be a whole number from ${lo} to ${hi}.`);
        return n;
    };
    const pct = (v: unknown, lo: number, hi: number, what: string) => {
        const n = Number(v);
        if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${what} must be from ${lo} to ${hi} percent.`);
        return r2(n);
    };
    const thresholds = { A: int(t.A, 2, 25, 'Class A threshold'), B: int(t.B, 2, 25, 'Class B threshold'), C: int(t.C, 2, 25, 'Class C threshold') };
    if (!(thresholds.A > thresholds.B && thresholds.B > thresholds.C)) throw new Error('Thresholds must fall from class A to class C (A > B > C).');
    const reviewMonths = { A: int(rm.A, 3, 60, 'Class A review'), B: int(rm.B, 3, 60, 'Class B review'), C: int(rm.C, 3, 72, 'Class C review'), D: int(rm.D, 3, 96, 'Class D review') };
    if (!(reviewMonths.A <= reviewMonths.B && reviewMonths.B <= reviewMonths.C && reviewMonths.C <= reviewMonths.D)) throw new Error('More critical classes must be reviewed at least as often (A ≤ B ≤ C ≤ D months).');
    return {
        thresholds, reviewMonths,
        hseOverride: o.hseOverride !== false,
        discountRatePct: pct(o.discountRatePct, 0, 40, 'Discount rate'),
        escalationPct: pct(o.escalationPct, 0, 50, 'Cost escalation'),
        forecastYears: int(o.forecastYears, 3, 30, 'Forecast horizon'),
    };
}

export type Ratings = Record<string, number>;

/** Checks ratings and notes; a rating of 4 or 5 needs a justification (verification). */
export function cleanRatings(raw: unknown, notesRaw: unknown): { ratings: Ratings; notes: Record<string, string> } {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
    const n = (notesRaw && typeof notesRaw === 'object' ? notesRaw : {}) as Obj;
    const ratings: Ratings = {};
    const notes: Record<string, string> = {};
    for (const f of CRIT_FACTORS) {
        const v = Number(o[f.code]);
        if (!Number.isInteger(v) || v < 1 || v > 5) throw new Error(`Rate "${f.name}" from 1 to 5.`);
        ratings[f.code] = v;
        const note = s(n[f.code]).slice(0, 400);
        if (f.kind !== 'mitigation' && f.kind !== 'detection' && v >= 4 && note.length < 10) throw new Error(`"${f.name}" is rated ${v}: give the evidence in at least 10 characters.`);
        if (note) notes[f.code] = note;
    }
    return { ratings, notes };
}

const classOf = (risk: number, t: CritSettings['thresholds']): CritClass => (risk >= t.A ? 'A' : risk >= t.B ? 'B' : risk >= t.C ? 'C' : 'D');

export interface CritResult {
    consequence: number; likelihood: number; detection: number; risk: number; rpn: number; index: number;
    cls: CritClass; matrixClass: CritClass; override: string; drivers: string[]; swing: string[];
    consequenceWeighted: number; strategy: string; strategyNote: string; reviewMonths: number;
}

function core(r: Ratings, set: CritSettings) {
    const red = r.RED ?? 5;
    const credit = red === 1 ? 2 : red === 2 ? 1 : 0;
    const cons = CRIT_FACTORS.filter((f) => f.kind === 'consequence').map((f) => ({ f, v: clamp((r[f.code] ?? 1) - (f.operational ? credit : 0), 1, 5) }));
    const consequence = Math.max(...cons.map((x) => x.v));
    const wsum = cons.reduce((a, x) => a + x.f.weight, 0);
    const consequenceWeighted = r2(cons.reduce((a, x) => a + x.f.weight * x.v, 0) / wsum);
    const like = CRIT_FACTORS.filter((f) => f.kind === 'likelihood');
    const lw = like.reduce((a, f) => a + f.weight, 0);
    let likelihood = Math.floor(like.reduce((a, f) => a + f.weight * (r[f.code] ?? 1), 0) / lw + 0.5);
    if ((r.CON ?? 1) === 5 || (r.HIS ?? 1) === 5) likelihood = Math.max(likelihood, 4);
    likelihood = clamp(likelihood, 1, 5);
    const detection = clamp(r.DET ?? 3, 1, 5);
    const risk = consequence * likelihood;
    const matrixClass = classOf(risk, set.thresholds);
    let cls = matrixClass;
    let override = '';
    if (set.hseOverride) {
        const hse = CRIT_FACTORS.filter((f) => f.hse);
        const top = hse.filter((f) => (r[f.code] ?? 1) === 5);
        const high = hse.filter((f) => (r[f.code] ?? 1) === 4);
        if (top.length && cls !== 'A') { cls = 'A'; override = `${top.map((f) => f.name).join(', ')} rated 5: class A whatever the likelihood.`; }
        else if (high.length && (cls === 'C' || cls === 'D')) { cls = 'B'; override = `${high.map((f) => f.name).join(', ')} rated 4: at least class B.`; }
    }
    const drivers = cons.filter((x) => x.v === consequence).map((x) => x.f.name);
    return { consequence, consequenceWeighted, likelihood, detection, risk, matrixClass, cls, override, drivers };
}

export function strategyFor(cls: CritClass, detection: number, hseDriven: boolean): { code: string; note: string } {
    if (cls === 'A') return detection >= 4
        ? { code: 'condition_based', note: 'Install condition monitoring (failures give little warning), hold critical spares and plan renewal ahead of end of life.' }
        : { code: 'condition_based', note: 'Condition-based or predictive maintenance, critical spares on hand, documented contingency plan.' };
    if (cls === 'B') return { code: 'time_based', note: 'Time-based preventive maintenance with routine inspection; review spares for long-lead parts.' };
    if (cls === 'C') return { code: 'inspection', note: 'Routine inspection and light preventive maintenance; repair on condition.' };
    return hseDriven ? { code: 'inspection', note: 'Inspection to confirm safe condition; otherwise run to failure.' } : { code: 'run_to_failure', note: 'Run to failure; repair or replace when it fails.' };
}

export function scoreCriticality(r: Ratings, set: CritSettings = DEFAULT_PLANNING_SETTINGS): CritResult {
    const c = core(r, set);
    const rpn = c.consequence * c.likelihood * c.detection;
    const index = Math.round(((c.risk - 1) / 24) * 80 + ((c.detection - 1) / 4) * 20);
    // Sensitivity: which single one-step change would move the class?
    const swing: string[] = [];
    for (const f of CRIT_FACTORS) {
        if (f.kind === 'detection') continue;
        for (const d of [-1, 1]) {
            const v = (r[f.code] ?? 1) + d;
            if (v < 1 || v > 5) continue;
            if (core({ ...r, [f.code]: v }, set).cls !== c.cls) { swing.push(f.name); break; }
        }
    }
    const st = strategyFor(c.cls, c.detection, !!c.override);
    return { consequence: c.consequence, likelihood: c.likelihood, detection: c.detection, risk: c.risk, rpn, index, cls: c.cls, matrixClass: c.matrixClass,
        override: c.override, drivers: c.drivers, swing, consequenceWeighted: c.consequenceWeighted, strategy: st.code, strategyNote: st.note, reviewMonths: set.reviewMonths[c.cls] };
}

export function addMonths(isoDate: string, months: number): string {
    const d = new Date(isoDate.slice(0, 10) + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
}

// ----- Care strategies (lifecycle plans) -----

export const CARE_STRATEGIES = [
    { code: 'run_to_failure', label: 'Run to failure', note: 'Repair or replace on failure; for low-consequence assets.' },
    { code: 'inspection', label: 'Inspection and minor maintenance', note: 'Routine inspection, repair on condition.' },
    { code: 'time_based', label: 'Time-based preventive maintenance', note: 'Fixed-interval maintenance by calendar or running hours.' },
    { code: 'condition_based', label: 'Condition-based maintenance', note: 'Maintenance triggered by measured condition (vibration, oil, thermography).' },
    { code: 'predictive', label: 'Predictive maintenance', note: 'Trend analysis forecasts failure; work is planned ahead of it.' },
    { code: 'design_out', label: 'Design out (modification)', note: 'Eliminate the failure mode by redesign or upgrade.' },
    { code: 'planned_replacement', label: 'Planned replacement', note: 'Replace at a fixed age or condition, before failure.' },
] as const;
export const STRATEGY_CODES: readonly string[] = CARE_STRATEGIES.map((x) => x.code);

export const DISPOSAL_ROUTES = ['sell', 'trade_in', 'scrap', 'donate', 'return_to_lessor', 'redeploy'] as const;

export interface LifecyclePlanInput {
    usefulLifeYears: number;
    renewalAtLifePct: number;
    renewalConditionRating: number;
    strategyByClass: Record<CritClass, string>;
    inspectionMonths: number;
    disposalRoute: string;
    notes: string;
}
export function cleanLifecyclePlan(raw: unknown): LifecyclePlanInput {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
    const life = Number(o.usefulLifeYears);
    if (!Number.isFinite(life) || life < 1 || life > 100) throw new Error('Useful life must be from 1 to 100 years.');
    const pct = Number(o.renewalAtLifePct);
    if (!Number.isInteger(pct) || pct < 50 || pct > 150) throw new Error('Plan renewal at 50% to 150% of useful life.');
    const cond = Number(o.renewalConditionRating);
    if (!Number.isInteger(cond) || cond < 3 || cond > 5) throw new Error('Choose the condition rating (3 to 5) that triggers renewal.');
    const by = (o.strategyByClass && typeof o.strategyByClass === 'object' ? o.strategyByClass : {}) as Obj;
    const strategyByClass = {} as Record<CritClass, string>;
    for (const c of ['A', 'B', 'C', 'D'] as CritClass[]) {
        const v = s(by[c]);
        if (!STRATEGY_CODES.includes(v)) throw new Error(`Choose the care strategy for criticality class ${c}.`);
        strategyByClass[c] = v;
    }
    if (strategyByClass.A === 'run_to_failure') throw new Error('Class A assets cannot be run to failure.');
    const insp = Number(o.inspectionMonths);
    if (!Number.isInteger(insp) || insp < 1 || insp > 60) throw new Error('Inspection interval must be 1 to 60 months.');
    const disposalRoute = s(o.disposalRoute);
    if (!(DISPOSAL_ROUTES as readonly string[]).includes(disposalRoute)) throw new Error('Choose the usual disposal route.');
    const notes = s(o.notes);
    if (notes.length > 1000) throw new Error('Notes can be up to 1,000 characters.');
    return { usefulLifeYears: r2(life), renewalAtLifePct: pct, renewalConditionRating: cond, strategyByClass, inspectionMonths: insp, disposalRoute, notes };
}

// ----- Business case options appraisal (ISO 15663 whole-life cost) -----

export const OPTION_TYPES = [
    { code: 'do_nothing', label: 'Continue as is (do nothing)' },
    { code: 'repair', label: 'Repair' },
    { code: 'refurbish', label: 'Refurbish or life-extend' },
    { code: 'replace', label: 'Replace like for like' },
    { code: 'upgrade', label: 'Replace with upgrade' },
    { code: 'new', label: 'New asset (additional capacity)' },
    { code: 'lease', label: 'Lease or hire' },
    { code: 'outsource', label: 'Outsource the service' },
] as const;
const OPTION_CODES: readonly string[] = OPTION_TYPES.map((x) => x.code);

export interface CaseOption { code: string; type: string; label: string; capex: number; annualOpex: number; annualBenefit: number; lifeYears: number; residualValue: number; riskAfter: number; notes: string }
export interface OptionAnalysis { code: string; lcc: number; npv: number; eac: number; paybackYears: number | null; riskAfter: number }

export function cleanOptions(raw: unknown): CaseOption[] {
    if (!Array.isArray(raw) || raw.length < 2 || raw.length > 6) throw new Error('Compare 2 to 6 options, including continuing as is.');
    const seen = new Set<string>();
    const out = raw.map((r, i) => {
        const o = (r && typeof r === 'object' ? r : {}) as Obj;
        const at = `Option ${i + 1}`;
        const type = s(o.type);
        if (!OPTION_CODES.includes(type)) throw new Error(`${at}: choose the option type.`);
        const label = s(o.label) || OPTION_TYPES.find((x) => x.code === type)!.label;
        if (label.length > 80) throw new Error(`${at}: the name can be up to 80 characters.`);
        const money = (k: string, what: string) => { const n = Number(o[k]); if (!Number.isFinite(n) || n < 0 || n > 1e13) throw new Error(`${at}: ${what} must be 0 or more.`); return r2(n); };
        const lifeYears = Number(o.lifeYears);
        if (!Number.isInteger(lifeYears) || lifeYears < 1 || lifeYears > 60) throw new Error(`${at}: life must be 1 to 60 years.`);
        const riskAfter = Number(o.riskAfter);
        if (!Number.isInteger(riskAfter) || riskAfter < 1 || riskAfter > 25) throw new Error(`${at}: risk after must be 1 to 25 (consequence × likelihood).`);
        const code = `OPT-${i + 1}`;
        if (seen.has(code)) throw new Error('Duplicate option.');
        seen.add(code);
        const capex = money('capex', 'capital cost');
        if (type === 'do_nothing' && capex > 0) throw new Error(`${at}: continuing as is has no capital cost; put its running cost in annual cost.`);
        return { code, type, label, capex, annualOpex: money('annualOpex', 'annual running cost'), annualBenefit: money('annualBenefit', 'annual benefit'), lifeYears, residualValue: money('residualValue', 'residual value'), riskAfter, notes: s(o.notes).slice(0, 500) };
    });
    if (!out.some((x) => x.type === 'do_nothing')) throw new Error('Include "Continue as is" as the base option so the others can be compared with it.');
    return out;
}

export function analyseOption(o: CaseOption, ratePct: number): OptionAnalysis {
    const r = ratePct / 100;
    const df = (t: number) => 1 / (1 + r) ** t;
    let pvOpex = 0, pvBenefit = 0;
    for (let t = 1; t <= o.lifeYears; t++) { pvOpex += o.annualOpex * df(t); pvBenefit += o.annualBenefit * df(t); }
    const pvResidual = o.residualValue * df(o.lifeYears);
    const lcc = o.capex + pvOpex - pvResidual;
    const npv = -o.capex + pvBenefit - pvOpex + pvResidual;
    const annuity = r === 0 ? 1 / o.lifeYears : r / (1 - (1 + r) ** -o.lifeYears);
    const net = o.annualBenefit - o.annualOpex;
    return { code: o.code, lcc: r2(lcc), npv: r2(npv), eac: r2(lcc * annuity), paybackYears: o.capex > 0 && net > 0 ? r2(o.capex / net) : null, riskAfter: o.riskAfter };
}

/** Lowest equivalent annual cost, ties broken by lower residual risk: a suggestion, not a decision. */
export function suggestOption(options: CaseOption[], ratePct: number): string {
    const a = options.map((o) => analyseOption(o, ratePct));
    return a.sort((x, y) => x.eac - y.eac || x.riskAfter - y.riskAfter)[0]?.code ?? '';
}

// ----- Needs -----

export const NEED_TYPES = [
    { code: 'safety', label: 'Safety or environmental risk', weight: 40 },
    { code: 'compliance', label: 'Legal or regulatory compliance', weight: 40 },
    { code: 'replacement', label: 'Replacement of a worn-out asset', weight: 25 },
    { code: 'capacity', label: 'New capacity (production plan)', weight: 20 },
    { code: 'reliability', label: 'Reliability or performance improvement', weight: 18 },
    { code: 'efficiency', label: 'Cost or energy efficiency', weight: 15 },
    { code: 'other', label: 'Other', weight: 10 },
] as const;
export const NEED_TYPE_CODES: readonly string[] = NEED_TYPES.map((x) => x.code);

export function needPriority(type: string, cls: CritClass | '', targetDate: string, today: string): { score: number; band: 'P1' | 'P2' | 'P3' | 'P4' } {
    const tw = NEED_TYPES.find((x) => x.code === type)?.weight ?? 10;
    const cw = cls === 'A' ? 35 : cls === 'B' ? 25 : cls === 'C' ? 15 : cls === 'D' ? 5 : 10;
    const days = targetDate ? (Date.parse(targetDate) - Date.parse(today)) / 86_400_000 : 9999;
    const uw = days <= 365 ? 25 : days <= 730 ? 15 : 5;
    const score = clamp(tw + cw + uw, 0, 100);
    return { score, band: score >= 70 ? 'P1' : score >= 50 ? 'P2' : score >= 30 ? 'P3' : 'P4' };
}

// ----- Renewal forecast -----

export interface ForecastInput { tag: string; inServiceYear: number | null; lifeYears: number | null; renewalAtLifePct: number; condition: number | null; renewalConditionRating: number; cost: number | null; cls: CritClass | '' }
export interface ForecastRow { tag: string; age: number | null; lifeYears: number | null; endYear: number | null; remainingYears: number | null; renewalYear: number | null; cost: number | null; escalated: number | null; reason: string; priority: number }

export function forecastAsset(a: ForecastInput, year: number, escalationPct: number): ForecastRow {
    const age = a.inServiceYear ? year - a.inServiceYear : null;
    if (!a.inServiceYear || !a.lifeYears) return { tag: a.tag, age, lifeYears: a.lifeYears, endYear: null, remainingYears: null, renewalYear: null, cost: a.cost, escalated: null, reason: !a.inServiceYear ? 'No in-service date recorded' : 'No useful life set', priority: 0 };
    const endYear = Math.round(a.inServiceYear + a.lifeYears);
    let renewalYear = Math.round(a.inServiceYear + (a.lifeYears * a.renewalAtLifePct) / 100);
    let reason = `${a.renewalAtLifePct}% of a ${a.lifeYears}-year life`;
    if (a.condition !== null && a.condition >= a.renewalConditionRating) { renewalYear = Math.min(renewalYear, year + (a.condition >= 5 ? 0 : 1)); reason = `Condition rated ${a.condition}`; }
    if (renewalYear < year) { reason = `Overdue since ${renewalYear} (${reason})`; renewalYear = year; }
    const escalated = a.cost === null ? null : r2(a.cost * (1 + escalationPct / 100) ** Math.max(0, renewalYear - year));
    const clsW = a.cls === 'A' ? 40 : a.cls === 'B' ? 28 : a.cls === 'C' ? 16 : a.cls === 'D' ? 6 : 12;
    const urgency = clamp(60 - (renewalYear - year) * 6, 0, 60);
    return { tag: a.tag, age, lifeYears: a.lifeYears, endYear, remainingYears: endYear - year, renewalYear, cost: a.cost, escalated, reason, priority: clamp(clsW + urgency, 0, 100) };
}

/** Year of a date-like attribute value: 'YYYY-MM-DD' or a 4-digit year. */
export function yearOf(v: unknown, thisYear: number): number | null {
    const t = s(v);
    const m = /^(\d{4})(-\d{2}-\d{2})?$/.exec(t);
    const y = m ? Number(m[1]) : Number.isInteger(Number(v)) ? Number(v) : NaN;
    return Number.isInteger(y) && y >= 1900 && y <= thisYear ? y : null;
}

const SERVICE_NAME = [/commission/i, /in[ -]?service/i, /install/i, /acquisition|acquired/i, /purchase/i, /manufactur|built|year of/i];
/** Picks the attributes that tell when an asset entered service, best first. */
export function detectServiceDateAttributes(attrs: Array<{ code: string; name: string; dataType: string }>): string[] {
    const rank = (n: string) => { const i = SERVICE_NAME.findIndex((r) => r.test(n)); return i < 0 ? 99 : i; };
    return attrs.filter((a) => (a.dataType === 'date' || (a.dataType === 'integer' && /year/i.test(a.name))) && rank(a.name) < 99 && !/expir|warranty|due|next|last|inspection|calibration/i.test(a.name))
        .sort((x, y) => rank(x.name) - rank(y.name) || x.code.localeCompare(y.code)).map((a) => a.code);
}

export function lifeFromCatalog(l: unknown): number | null {
    if (!l || typeof l !== 'object') return null;
    const o = l as Obj;
    if (o.depreciable === false) return null;
    const min = Number(o.min), max = Number(o.max);
    if (Number.isFinite(min) && Number.isFinite(max) && max > 0) return r2((min + max) / 2);
    return Number.isFinite(max) && max > 0 ? max : null;
}

// ----- Strategy and objectives -----

export interface Objective { code: string; title: string; kpi: string; target: number; unit: string; direction: 'at_least' | 'at_most'; dueYear: number; principle: string }
export function cleanStrategy(raw: unknown, thisYear: number): { policy: string; scope: string; horizonYears: number; objectives: Objective[] } {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Obj;
    const policy = s(o.policy), scope = s(o.scope);
    if (policy.length < 50 || policy.length > 4000) throw new Error('Write the asset management policy in 50 to 4,000 characters.');
    if (scope.length < 10 || scope.length > 1000) throw new Error('Describe the scope (sites, asset groups) in 10 to 1,000 characters.');
    const horizonYears = Number(o.horizonYears);
    if (!Number.isInteger(horizonYears) || horizonYears < 1 || horizonYears > 30) throw new Error('The plan horizon must be 1 to 30 years.');
    const list = Array.isArray(o.objectives) ? o.objectives : [];
    if (!list.length || list.length > 30) throw new Error('Set 1 to 30 measurable objectives.');
    const objectives = list.map((x, i) => {
        const v = (x && typeof x === 'object' ? x : {}) as Obj;
        const at = `Objective ${i + 1}`;
        const title = s(v.title), kpi = s(v.kpi), unit = s(v.unit);
        if (title.length < 5 || title.length > 120) throw new Error(`${at}: the objective must be 5 to 120 characters.`);
        if (kpi.length < 3 || kpi.length > 80) throw new Error(`${at}: name the measure (KPI) in 3 to 80 characters.`);
        if (!unit || unit.length > 20) throw new Error(`${at}: give the unit (%, hours, ${'KES'} …).`);
        const target = Number(v.target);
        if (!Number.isFinite(target)) throw new Error(`${at}: the target must be a number.`);
        const direction = s(v.direction) === 'at_most' ? 'at_most' : 'at_least';
        const dueYear = Number(v.dueYear);
        if (!Number.isInteger(dueYear) || dueYear < thisYear || dueYear > thisYear + 30) throw new Error(`${at}: the due year must be from ${thisYear} on.`);
        return { code: `OBJ-${String(i + 1).padStart(2, '0')}`, title, kpi, target: r2(target), unit, direction, dueYear, principle: s(v.principle).slice(0, 40) } as Objective;
    });
    return { policy, scope, horizonYears, objectives };
}

/** Starting values for a new lifecycle plan. */
export const LIFECYCLE_PLAN_DEFAULT: LifecyclePlanInput = {
    usefulLifeYears: 15, renewalAtLifePct: 100, renewalConditionRating: 4,
    strategyByClass: { A: 'condition_based', B: 'time_based', C: 'inspection', D: 'run_to_failure' },
    inspectionMonths: 6, disposalRoute: 'sell', notes: '',
};
