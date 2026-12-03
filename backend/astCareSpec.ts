// ---------------------------------------------------------------------------
// Asset care, value and retirement records kept on each asset (Asset Register › asset). Shared by the server
// (validation, workflow) and the screens (forms, tables). Pure: no database, no browser.
//
// Standards applied:
//   ISO 55000/55001/55002 (asset management: custody, condition, life extension, decommissioning, disposal), IIMM
//   condition grading 1–5, IAS 16 (property, plant and equipment: recognition of subsequent costs 16.7/16.13, depreciation
//   16.50–16.62, revaluation 16.31–16.42, derecognition 16.67–16.72), IAS 36 (impairment: indicators 36.12, recoverable
//   amount 36.18, value in use 36.30–36.57, cash-generating units 36.66–36.108, reversal 36.110–36.125, disclosure of key
//   assumptions 36.134), IAS 37 (dismantling and restoration obligations), IFRS 13 (fair value and its hierarchy), IFRS 5
//   (held for sale), IVS 2024 (IVS 104 bases of value, IVS 105 valuation approaches and methods, IVS 300 plant and
//   equipment), RICS Red Book (valuer independence and review).
// Every list is AST metadata maintained in MEMS admin (codified).
// ---------------------------------------------------------------------------

export type CareListKey = 'astCustodyTypes' | 'astConditionGrades' | 'astConditionMethods' | 'astConditionActions' | 'astModificationTypes' | 'astValuationPurposes'
    | 'astValueBases' | 'astValuePremises' | 'astInspectionTypes' | 'astImpairmentIndicators' | 'astDecomReasons' | 'astHazards' | 'astDisposalMethods' | 'astSaleChannels';
export const CARE_LIST_KEYS: CareListKey[] = ['astCustodyTypes', 'astConditionGrades', 'astConditionMethods', 'astConditionActions', 'astModificationTypes', 'astValuationPurposes',
    'astValueBases', 'astValuePremises', 'astInspectionTypes', 'astImpairmentIndicators', 'astDecomReasons', 'astHazards', 'astDisposalMethods', 'astSaleChannels'];

/** Rights on asset records. `custodian` is the person named on a custody record. */
export type CarePerm = 'view' | 'care' | 'careApprove' | 'valueView' | 'value' | 'review' | 'valueApprove' | 'disposal' | 'disposalApprove' | 'setup' | 'custodian';
export const CARE_PERM: Record<Exclude<CarePerm, 'custodian'>, string> = {
    view: 'AST.view', care: 'AST.care.manage', careApprove: 'AST.care.approve', valueView: 'AST.value.view', value: 'AST.value.manage', review: 'AST.value.review',
    valueApprove: 'AST.value.approve', disposal: 'AST.disposal.manage', disposalApprove: 'AST.disposal.approve', setup: 'AST.care.setup',
};

export type FieldKind = 'text' | 'long' | 'money' | 'num' | 'pct' | 'date' | 'list' | 'multi' | 'choice' | 'bool' | 'user';
export interface FieldSpec {
    key: string; label: string; kind: FieldKind; required?: boolean; min?: number; max?: number; hint?: string;
    list?: CareListKey; choices?: Array<[string, string]>; dflt?: string | number | boolean;
    /** A tick that must be given (checklists, declarations). */
    mustBeTrue?: boolean;
    signed?: boolean;
}
export type Tone = 'brand' | 'warn' | 'danger' | 'muted';
export interface ActionSpec {
    key: string; label: string; from: string[]; to: string; perm: CarePerm; reason?: 'required' | 'optional'; confirm?: string; variant?: 'primary' | 'secondary' | 'danger';
    /** Goes through the chart of authority on the record's amount; `to` is the status once every level has approved. */
    coa?: boolean;
    /** Only goes through the chart of authority when the amount is above zero. */
    coaIfAmount?: boolean;
    /** The person acting must not be the one who prepared or last changed the record. */
    independent?: boolean;
    /** Extra values captured with the action (merged into the record). */
    fields?: FieldSpec[];
}
export interface RecordSpec {
    type: string; label: string; plural: string; prefix: string; standard: string; fields: FieldSpec[]; tab: CareTab;
    statuses: Record<string, [string, Tone]>; initial: string; create: CarePerm; edit: CarePerm; editIn: string[]; actions: ActionSpec[];
    /** Money records are only shown to holders of AST.value.view. */
    financial?: boolean;
    /** Field or computed key holding the amount the chart of authority is applied to. */
    amount?: string; columns: string[]; mobile: string[]; title: string;
    /** Statuses that count as open work on the asset. */
    open: string[];
}
export type CareTab = 'custody' | 'condition' | 'modification' | 'valuation' | 'impairment' | 'decommission' | 'disposal' | 'held_for_sale';

const yes = true;
const COA: Record<string, [string, Tone]> = { pending_approval: ['Awaiting approval (chart of authority)', 'warn'], rejected: ['Rejected', 'danger'] };
const CANCELLED: Record<string, [string, Tone]> = { cancelled: ['Cancelled', 'muted'] };
const cancel = (from: string[], perm: CarePerm): ActionSpec => ({ key: 'cancel', label: 'Cancel', from, to: 'cancelled', perm, reason: 'required', variant: 'danger' });
const tick = (key: string, label: string): FieldSpec => ({ key, label, kind: 'bool', required: yes, mustBeTrue: yes });

export const RECORDS: RecordSpec[] = [
    {
        type: 'custody', label: 'Custody assignment', plural: 'Custody & assignment', prefix: 'CUS', tab: 'custody', standard: 'ISO 55001 7.6 / ISO 55002: accountability for each asset; handover and acceptance recorded',
        title: 'custodian', create: 'care', edit: 'care', editIn: ['draft'], initial: 'draft', open: ['draft', 'pending_acceptance', 'active', 'return_requested'],
        fields: [
            { key: 'custodian', label: 'Custodian (person responsible)', kind: 'user', required: yes },
            { key: 'custodyType', label: 'Type of custody', kind: 'list', list: 'astCustodyTypes', required: yes },
            { key: 'location', label: 'Where the asset is kept or used', kind: 'text', required: yes, min: 3, max: 160 },
            { key: 'from', label: 'Custody from', kind: 'date', required: yes },
            { key: 'until', label: 'Expected return date', kind: 'date', hint: 'Needed for temporary assignments and loans.' },
            { key: 'handoverGrade', label: 'Condition at handover', kind: 'list', list: 'astConditionGrades', required: yes },
            { key: 'items', label: 'Accessories, documents and keys handed over', kind: 'long', max: 1000 },
            { key: 'terms', label: 'Conditions of use', kind: 'long', max: 1000 },
        ],
        statuses: { draft: ['Draft', 'muted'], pending_acceptance: ['Awaiting custodian acceptance', 'warn'], active: ['In custody', 'brand'], return_requested: ['Return requested', 'warn'], returned: ['Returned', 'muted'], declined: ['Declined by custodian', 'danger'], ...CANCELLED },
        actions: [
            { key: 'issue', label: 'Hand over to the custodian', from: ['draft'], to: 'pending_acceptance', perm: 'care', confirm: 'The asset and the listed items are ready to hand over in the stated condition.' },
            { key: 'accept', label: 'Accept custody', from: ['pending_acceptance'], to: 'active', perm: 'custodian', confirm: 'I received the asset and items in the stated condition and accept responsibility for them.' },
            { key: 'decline', label: 'Decline', from: ['pending_acceptance'], to: 'declined', perm: 'custodian', reason: 'required', variant: 'danger' },
            { key: 'request_return', label: 'Return the asset', from: ['active'], to: 'return_requested', perm: 'custodian', fields: [{ key: 'returnGrade', label: 'Condition at return', kind: 'list', list: 'astConditionGrades', required: yes }], reason: 'optional' },
            { key: 'recall', label: 'Recall the asset', from: ['active'], to: 'return_requested', perm: 'care', reason: 'required', fields: [{ key: 'returnGrade', label: 'Condition at return', kind: 'list', list: 'astConditionGrades', required: yes }] },
            { key: 'confirm_return', label: 'Confirm the return', from: ['return_requested'], to: 'returned', perm: 'care', independent: yes, confirm: 'The asset and the listed items were received back as recorded.' },
            cancel(['draft', 'pending_acceptance'], 'care'),
        ],
        columns: ['code', 'status', 'custodian', 'custodyType', 'location', 'from', 'until'], mobile: ['code', 'custodian', 'status', 'from'],
    },
    {
        type: 'condition', label: 'Condition assessment', plural: 'Condition assessments', prefix: 'CND', tab: 'condition', standard: 'ISO 55002 / IIMM condition grading 1 (very good) to 5 (very poor); remaining useful life reviewed under IAS 16.51',
        title: 'grade', create: 'care', edit: 'care', editIn: ['draft', 'returned'], initial: 'draft', open: ['draft', 'submitted', 'returned'],
        fields: [
            { key: 'date', label: 'Inspection date', kind: 'date', required: yes },
            { key: 'method', label: 'Method', kind: 'list', list: 'astConditionMethods', required: yes },
            { key: 'grade', label: 'Overall condition grade', kind: 'list', list: 'astConditionGrades', required: yes },
            { key: 'rul', label: 'Remaining useful life (years)', kind: 'num', required: yes, min: 0, max: 100 },
            { key: 'defects', label: 'Findings and defects', kind: 'long', required: yes, min: 10, max: 3000 },
            { key: 'components', label: 'Condition of main components', kind: 'long', max: 3000 },
            { key: 'action', label: 'Recommended action', kind: 'list', list: 'astConditionActions', required: yes },
            { key: 'inspector', label: 'Inspected by', kind: 'user', required: yes },
            { key: 'evidence', label: 'Evidence (report, photo set or document number)', kind: 'text', max: 200, hint: 'Required for grades 4 and 5.' },
        ],
        statuses: { draft: ['Draft', 'muted'], submitted: ['Awaiting review', 'warn'], returned: ['Returned', 'warn'], approved: ['Approved', 'brand'], ...CANCELLED },
        actions: [
            { key: 'submit', label: 'Submit for review', from: ['draft', 'returned'], to: 'submitted', perm: 'care', confirm: 'The grade reflects the inspected condition and the evidence is filed.' },
            { key: 'approve', label: 'Approve', from: ['submitted'], to: 'approved', perm: 'careApprove', independent: yes, confirm: 'I checked the findings and the evidence; the grade and remaining life are reasonable.' },
            { key: 'return', label: 'Return', from: ['submitted'], to: 'returned', perm: 'careApprove', independent: yes, reason: 'required', variant: 'secondary' },
            cancel(['draft', 'returned'], 'care'),
        ],
        columns: ['code', 'status', 'date', 'grade', 'rul', 'method', 'action', 'inspector'], mobile: ['code', 'grade', 'date', 'status'],
    },
    {
        type: 'modification', label: 'Modification', plural: 'Modifications & life extension', prefix: 'MOD', tab: 'modification', standard: 'IAS 16.7 / 16.13 recognition of subsequent costs; ISO 55001 8.2 management of change',
        title: 'title', amount: 'estimatedCost', create: 'care', edit: 'care', editIn: ['draft'], initial: 'draft', open: ['draft', 'pending_approval', 'approved', 'in_progress', 'completed'],
        fields: [
            { key: 'title', label: 'Title', kind: 'text', required: yes, min: 5, max: 120 },
            { key: 'modType', label: 'Type', kind: 'list', list: 'astModificationTypes', required: yes },
            { key: 'description', label: 'Scope and justification', kind: 'long', required: yes, min: 30, max: 3000 },
            { key: 'moc', label: 'Management of change reference', kind: 'text', max: 60 },
            { key: 'estimatedCost', label: 'Estimated cost', kind: 'money', required: yes, min: 0 },
            { key: 'increasesCapacity', label: 'Increases capacity or output', kind: 'bool' },
            { key: 'improvesQuality', label: 'Substantially improves output quality', kind: 'bool' },
            { key: 'extendsLife', label: 'Extends the useful life', kind: 'bool' },
            { key: 'reducesCost', label: 'Materially reduces operating cost', kind: 'bool' },
            { key: 'replacesComponent', label: 'Replaces a significant component', kind: 'bool' },
            { key: 'treatment', label: 'Accounting treatment', kind: 'choice', required: yes, choices: [['capitalise', 'Capitalise (adds to the asset cost)'], ['expense', 'Expense (repair and maintenance)']], hint: 'Capitalise only when at least one of the tests above is met (IAS 16.7).' },
            { key: 'lifeAdded', label: 'Useful life added (years)', kind: 'num', min: 0, max: 50 },
            { key: 'capacityChangePct', label: 'Capacity change (%)', kind: 'pct', signed: yes, min: -100, max: 500 },
            { key: 'plannedStart', label: 'Planned start', kind: 'date' },
            { key: 'plannedEnd', label: 'Planned completion', kind: 'date' },
            { key: 'workOrder', label: 'Work order (if any)', kind: 'text', max: 40 },
        ],
        statuses: { draft: ['Draft', 'muted'], ...COA, approved: ['Approved', 'brand'], in_progress: ['In progress', 'brand'], completed: ['Completed, awaiting verification', 'warn'], verified: ['Verified', 'muted'], ...CANCELLED },
        actions: [
            { key: 'submit', label: 'Submit for approval', from: ['draft'], to: 'approved', perm: 'care', coa: yes, confirm: 'The scope, cost estimate and accounting treatment are complete and correct.' },
            { key: 'start', label: 'Start work', from: ['approved'], to: 'in_progress', perm: 'care' },
            { key: 'complete', label: 'Record completion', from: ['in_progress'], to: 'completed', perm: 'care', fields: [
                { key: 'actualCost', label: 'Actual cost', kind: 'money', required: yes, min: 0 },
                { key: 'completedOn', label: 'Completed on', kind: 'date', required: yes },
                { key: 'actualLifeAdded', label: 'Useful life actually added (years)', kind: 'num', min: 0, max: 50 },
                { key: 'completionNote', label: 'What was done and evidence', kind: 'long', required: yes, min: 20, max: 2000 },
            ] },
            { key: 'verify', label: 'Verify', from: ['completed'], to: 'verified', perm: 'careApprove', independent: yes, confirm: 'Work inspected; actual cost and life change agree with the evidence.' },
            cancel(['draft', 'approved'], 'care'),
        ],
        columns: ['code', 'status', 'title', 'modType', 'estimatedCost', 'treatment', 'lifeAdded', 'plannedEnd'], mobile: ['code', 'title', 'status', 'estimatedCost'],
    },
    {
        type: 'basis', label: 'Book value basis', plural: 'Book value basis', prefix: 'BVB', tab: 'valuation', financial: yes, standard: 'IAS 16.30 cost model, 16.50–16.62 depreciation: cost, in-service date, useful life, residual value and method',
        title: 'cost', amount: 'cost', create: 'value', edit: 'value', editIn: ['draft', 'returned'], initial: 'draft', open: ['draft', 'submitted', 'returned'],
        fields: [
            { key: 'cost', label: 'Original cost (capitalised amount)', kind: 'money', required: yes, min: 0 },
            { key: 'inService', label: 'In service from', kind: 'date', required: yes },
            { key: 'life', label: 'Useful life (years)', kind: 'num', required: yes, min: 0.5, max: 100 },
            { key: 'residualPct', label: 'Residual value (% of cost)', kind: 'pct', min: 0, max: 90, dflt: 0 },
            { key: 'method', label: 'Depreciation method', kind: 'choice', required: yes, choices: [['straight_line', 'Straight line'], ['reducing_balance', 'Reducing balance (double declining)']], dflt: 'straight_line' },
            { key: 'source', label: 'Source of the figures', kind: 'long', required: yes, min: 20, max: 1000, hint: 'Invoice, capitalisation journal, opening-balance migration or the fixed asset register.' },
        ],
        statuses: { draft: ['Draft', 'muted'], submitted: ['Awaiting approval', 'warn'], returned: ['Returned', 'warn'], approved: ['In use', 'brand'], superseded: ['Superseded', 'muted'], ...CANCELLED },
        actions: [
            { key: 'submit', label: 'Submit for approval', from: ['draft', 'returned'], to: 'submitted', perm: 'value', confirm: 'The figures agree with the source documents.' },
            { key: 'approve', label: 'Approve', from: ['submitted'], to: 'approved', perm: 'valueApprove', independent: yes, confirm: 'I checked the figures against the source documents.' },
            { key: 'return', label: 'Return', from: ['submitted'], to: 'returned', perm: 'valueApprove', independent: yes, reason: 'required', variant: 'secondary' },
            cancel(['draft', 'returned'], 'value'),
        ],
        columns: ['code', 'status', 'cost', 'inService', 'life', 'residualPct', 'method'], mobile: ['code', 'cost', 'inService', 'status'],
    },
    {
        type: 'valuation', label: 'Valuation', plural: 'Valuations', prefix: 'VAL', tab: 'valuation', financial: yes,
        standard: 'IVS 2024 (104 bases of value, 105 approaches, 300 plant and equipment), IFRS 13 fair value hierarchy, IAS 16.31 revaluation, RICS valuer independence and review',
        title: 'purpose', amount: 'concluded', create: 'value', edit: 'value', editIn: ['draft', 'returned'], initial: 'draft', open: ['draft', 'in_review', 'returned', 'pending_approval'],
        fields: [
            { key: 'purpose', label: 'Purpose of the valuation', kind: 'list', list: 'astValuationPurposes', required: yes },
            { key: 'basis', label: 'Basis of value', kind: 'list', list: 'astValueBases', required: yes },
            { key: 'premise', label: 'Premise of value', kind: 'list', list: 'astValuePremises', required: yes },
            { key: 'valuationDate', label: 'Valuation date', kind: 'date', required: yes },
            { key: 'inspection', label: 'Extent of inspection', kind: 'list', list: 'astInspectionTypes', required: yes },
            { key: 'inspectionDate', label: 'Inspection date', kind: 'date' },
            { key: 'valuer', label: 'Valuer', kind: 'text', required: yes, min: 3, max: 120 },
            { key: 'valuerType', label: 'Valuer', kind: 'choice', required: yes, choices: [['internal', 'Internal valuer'], ['external', 'External (independent firm)']] },
            { key: 'qualification', label: 'Qualification or registration', kind: 'text', max: 120 },
            { key: 'independence', label: 'The valuer is independent of the asset, its users and the outcome, and has no conflict of interest', kind: 'bool', required: yes, mustBeTrue: yes },
            { key: 'assumptions', label: 'Assumptions and special assumptions', kind: 'long', required: yes, min: 30, max: 4000 },
            { key: 'limitations', label: 'Limitations and sources of information', kind: 'long', max: 4000 },
        ],
        statuses: { draft: ['Draft', 'muted'], in_review: ['In valuation review', 'warn'], returned: ['Returned by the reviewer', 'warn'], ...COA, approved: ['Current valuation', 'brand'], superseded: ['Superseded', 'muted'], ...CANCELLED },
        actions: [
            { key: 'submit_review', label: 'Send to valuation review', from: ['draft', 'returned'], to: 'in_review', perm: 'value', confirm: 'Inputs, evidence and calculations are complete and the valuer declaration is true.' },
            { key: 'accept_review', label: 'Accept the review and send for approval', from: ['in_review'], to: 'approved', perm: 'review', independent: yes, coa: yes, fields: [
                tick('dataVerified', 'Asset data and inputs verified against the register and evidence'),
                tick('approachesAppropriate', 'Approaches and weights are appropriate to the purpose and basis of value'),
                tick('assumptionsReasonable', 'Assumptions, indices, rates and obsolescence are reasonable and supported'),
                tick('calcsChecked', 'Calculations checked and the conclusion is reasonable'),
                { key: 'reviewFindings', label: 'Review findings', kind: 'long', required: yes, min: 20, max: 3000 },
            ] },
            { key: 'return_review', label: 'Return to the valuer', from: ['in_review'], to: 'returned', perm: 'review', independent: yes, reason: 'required', variant: 'secondary' },
            cancel(['draft', 'returned'], 'value'),
        ],
        columns: ['code', 'status', 'valuationDate', 'purpose', 'basis', 'concluded', 'valuer'], mobile: ['code', 'valuationDate', 'concluded', 'status'],
    },
    {
        type: 'impairment', label: 'Impairment assessment', plural: 'Impairment assessments', prefix: 'IMP', tab: 'impairment', financial: yes,
        standard: 'IAS 36: indicators (36.12), recoverable amount (36.18), value in use (36.30–57), CGU (36.66–108), reversal (36.110–125), key assumptions and sensitivity (36.134)',
        title: 'assessmentDate', amount: 'decisionAmount', create: 'value', edit: 'value', editIn: ['draft', 'returned'], initial: 'draft', open: ['draft', 'in_review', 'returned', 'pending_approval'],
        fields: [
            { key: 'assessmentDate', label: 'Assessment date', kind: 'date', required: yes },
            { key: 'trigger', label: 'Why it is assessed', kind: 'choice', required: yes, choices: [['annual', 'Annual review of indicators (IAS 36.9)'], ['indicator', 'An impairment indicator was identified'], ['reversal', 'Possible reversal of an earlier impairment (36.110)']] },
            { key: 'unit', label: 'Level of the test', kind: 'choice', required: yes, choices: [['asset', 'The asset on its own (it generates its own cash inflows)'], ['cgu', 'Its cash-generating unit (the cost center)']], dflt: 'asset' },
            { key: 'conclusion', label: 'Conclusion and key assumptions', kind: 'long', required: yes, min: 30, max: 4000 },
        ],
        statuses: { draft: ['Draft', 'muted'], in_review: ['In technical review', 'warn'], returned: ['Returned by the reviewer', 'warn'], ...COA, approved: ['Approved', 'brand'], ...CANCELLED },
        actions: [
            { key: 'submit_review', label: 'Send to review', from: ['draft', 'returned'], to: 'in_review', perm: 'value', confirm: 'Indicators, cash flows, rates and fair value are complete and supported.' },
            { key: 'accept_review', label: 'Accept the review and send for approval', from: ['in_review'], to: 'approved', perm: 'review', independent: yes, coa: yes, fields: [
                tick('indicatorsChecked', 'Every indicator was considered with evidence'),
                tick('cashFlowsReasonable', 'Cash flows are reasonable, cover at most 5 explicit years and exclude enhancements, restructuring, financing and tax'),
                tick('rateAppropriate', 'The pre-tax discount rate reflects current market assessments and the asset risks'),
                tick('carryingChecked', 'The carrying amount and fair value agree with the records'),
                { key: 'reviewFindings', label: 'Review findings', kind: 'long', required: yes, min: 20, max: 3000 },
            ] },
            { key: 'return_review', label: 'Return to the preparer', from: ['in_review'], to: 'returned', perm: 'review', independent: yes, reason: 'required', variant: 'secondary' },
            cancel(['draft', 'returned'], 'value'),
        ],
        columns: ['code', 'status', 'assessmentDate', 'trigger', 'verdict', 'loss', 'recoverable'], mobile: ['code', 'assessmentDate', 'verdict', 'status'],
    },
    {
        type: 'decommission', label: 'Decommissioning', plural: 'Decommissioning', prefix: 'DEC', tab: 'decommission', standard: 'ISO 55001 8.1 (end of life), ISO 45001 8.1.2 (isolation), IAS 37 (dismantling and restoration obligations)',
        title: 'reason', amount: 'restorationCost', create: 'care', edit: 'care', editIn: ['draft', 'returned'], initial: 'draft', open: ['draft', 'submitted', 'returned', 'pending_approval', 'approved', 'in_progress', 'completed'],
        fields: [
            { key: 'reason', label: 'Reason', kind: 'list', list: 'astDecomReasons', required: yes },
            { key: 'mode', label: 'Kind', kind: 'choice', required: yes, choices: [['permanent', 'Permanent (decommissioned)'], ['temporary', 'Temporary (mothballed and preserved)']], dflt: 'permanent' },
            { key: 'plannedDate', label: 'Planned date', kind: 'date', required: yes },
            { key: 'justification', label: 'Justification', kind: 'long', required: yes, min: 30, max: 3000 },
            { key: 'isolation', label: 'Isolation and lock-out plan', kind: 'long', required: yes, min: 20, max: 3000 },
            { key: 'hazards', label: 'Hazardous materials and energy present', kind: 'multi', list: 'astHazards', required: yes },
            { key: 'restorationCost', label: 'Dismantling and site restoration cost', kind: 'money', min: 0, hint: 'Above zero, approval goes through the chart of authority.' },
            { key: 'sparesPlan', label: 'Spares and parts: redeploy, sell or scrap', kind: 'long', max: 2000 },
            { key: 'successor', label: 'Replacement asset tag (if any)', kind: 'text', max: 20 },
        ],
        statuses: { draft: ['Draft', 'muted'], submitted: ['Awaiting approval', 'warn'], returned: ['Returned', 'warn'], ...COA, approved: ['Approved to decommission', 'brand'], in_progress: ['Decommissioning', 'brand'], completed: ['Done, awaiting verification', 'warn'], verified: ['Verified', 'muted'], ...CANCELLED },
        actions: [
            { key: 'submit', label: 'Submit for approval', from: ['draft', 'returned'], to: 'submitted', perm: 'care', confirm: 'Isolation, hazards and the restoration cost are assessed.' },
            { key: 'approve', label: 'Approve', from: ['submitted'], to: 'approved', perm: 'careApprove', independent: yes, coaIfAmount: yes, confirm: 'The asset can be safely withdrawn and the plan is adequate.' },
            { key: 'return', label: 'Return', from: ['submitted'], to: 'returned', perm: 'careApprove', independent: yes, reason: 'required', variant: 'secondary' },
            { key: 'start', label: 'Start decommissioning', from: ['approved'], to: 'in_progress', perm: 'care' },
            { key: 'complete', label: 'Record completion', from: ['in_progress'], to: 'completed', perm: 'care', fields: [
                tick('isolated', 'Energy sources isolated and locked out'),
                tick('drained', 'Drained, purged and cleaned'),
                tick('disconnected', 'Disconnected from utilities and connected systems'),
                tick('hazardsRemoved', 'Hazardous materials removed or made safe'),
                tick('permitsClosed', 'Permits and licences closed or amended'),
                tick('sparesDone', 'Spares and parts dispositioned'),
                tick('recordsArchived', 'Drawings, manuals and records archived'),
                { key: 'completedOn', label: 'Completed on', kind: 'date', required: yes },
            ] },
            { key: 'verify', label: 'Verify (safety sign-off)', from: ['completed'], to: 'verified', perm: 'careApprove', independent: yes, confirm: 'Site inspected: isolated, safe and records archived.' },
            cancel(['draft', 'returned', 'approved'], 'care'),
        ],
        columns: ['code', 'status', 'reason', 'mode', 'plannedDate', 'restorationCost'], mobile: ['code', 'reason', 'plannedDate', 'status'],
    },
    {
        type: 'disposal', label: 'Disposal', plural: 'Disposal & retirement', prefix: 'DSP', tab: 'disposal', financial: yes, standard: 'IAS 16.67–16.72 derecognition and gain or loss; IFRS 5 held for sale; ISO 55001 8.1',
        title: 'method', amount: 'decisionAmount', create: 'disposal', edit: 'disposal', editIn: ['draft'], initial: 'draft', open: ['draft', 'pending_approval', 'approved', 'completed'],
        fields: [
            { key: 'method', label: 'Method', kind: 'list', list: 'astDisposalMethods', required: yes },
            { key: 'reason', label: 'Reason', kind: 'long', required: yes, min: 20, max: 2000 },
            { key: 'plannedDate', label: 'Planned date', kind: 'date', required: yes },
            { key: 'buyer', label: 'Buyer or recipient', kind: 'text', max: 160 },
            { key: 'estimatedProceeds', label: 'Estimated proceeds', kind: 'money', required: yes, min: 0 },
            { key: 'costsOfDisposal', label: 'Costs of disposal', kind: 'money', min: 0 },
            { key: 'heldForSale', label: 'Classified as held for sale (IFRS 5) before disposal', kind: 'bool' },
            { key: 'dataWiped', label: 'Data storage wiped or destroyed (where applicable)', kind: 'bool' },
        ],
        statuses: { draft: ['Draft', 'muted'], ...COA, approved: ['Approved', 'brand'], completed: ['Done, awaiting confirmation', 'warn'], disposed: ['Disposed', 'muted'], ...CANCELLED },
        actions: [
            { key: 'submit', label: 'Submit for approval', from: ['draft'], to: 'approved', perm: 'disposal', coa: yes, confirm: 'The method, proceeds and costs are supported by quotes, bids or a valuation.' },
            { key: 'complete', label: 'Record the disposal', from: ['approved'], to: 'completed', perm: 'disposal', fields: [
                { key: 'actualProceeds', label: 'Proceeds received', kind: 'money', required: yes, min: 0 },
                { key: 'actualCosts', label: 'Actual costs of disposal', kind: 'money', min: 0 },
                { key: 'disposedOn', label: 'Disposal date', kind: 'date', required: yes },
                { key: 'documentRef', label: 'Sale agreement, receipt or certificate number', kind: 'text', required: yes, min: 3, max: 80 },
            ] },
            { key: 'confirm', label: 'Confirm and retire the asset', from: ['completed'], to: 'disposed', perm: 'disposalApprove', independent: yes, confirm: 'Proceeds received or certificate held; the asset has left the organization.' },
            cancel(['draft', 'approved'], 'disposal'),
        ],
        columns: ['code', 'status', 'method', 'plannedDate', 'estimatedProceeds', 'carrying', 'gainLoss'], mobile: ['code', 'method', 'status', 'estimatedProceeds'],
    },
    {
        type: 'held_for_sale', label: 'Held-for-sale classification', plural: 'Held for sale (IFRS 5)', prefix: 'HFS', tab: 'held_for_sale', financial: yes,
        standard: 'IFRS 5.6–5.14 classification criteria; 5.15–5.25 measured at the lower of carrying amount and fair value less costs to sell, not depreciated while held; 5.26–5.29 changes to a plan of sale',
        title: 'classificationDate', amount: 'carrying', create: 'disposal', edit: 'disposal', editIn: ['draft'], initial: 'draft', open: ['draft', 'pending_approval', 'classified'],
        fields: [
            { key: 'classificationDate', label: 'Classification date', kind: 'date', required: yes },
            tick('available', 'Available for immediate sale in its present condition (IFRS 5.7)'),
            tick('committed', 'Management at the right level is committed to a plan to sell (5.8)'),
            tick('buyerSearch', 'An active programme to find a buyer has started (5.8)'),
            tick('marketed', 'Actively marketed at a price that is reasonable against its fair value (5.8)'),
            tick('withinYear', 'The sale is expected to be complete within one year of classification (5.8)'),
            tick('unlikelyWithdrawn', 'Significant changes to the plan, or its withdrawal, are unlikely (5.8)'),
            { key: 'channel', label: 'How it is being sold', kind: 'list', list: 'astSaleChannels', required: yes },
            { key: 'askingPrice', label: 'Asking price', kind: 'money', required: yes, min: 0 },
            { key: 'fairValue', label: 'Fair value (IFRS 13)', kind: 'money', required: yes, min: 0, hint: 'From the current valuation, bids or market evidence.' },
            { key: 'costsToSell', label: 'Costs to sell', kind: 'money', required: yes, min: 0 },
            { key: 'expectedSaleDate', label: 'Expected sale date', kind: 'date', required: yes },
            { key: 'marketing', label: 'Marketing plan: channels, agent and buyers approached', kind: 'long', required: yes, min: 30, max: 3000 },
        ],
        statuses: { draft: ['Draft', 'muted'], ...COA, classified: ['Held for sale', 'brand'], sold: ['Sold', 'muted'], withdrawn: ['Withdrawn, back in use', 'muted'], ...CANCELLED },
        actions: [
            { key: 'submit', label: 'Submit for approval', from: ['draft'], to: 'classified', perm: 'disposal', coa: yes, confirm: 'Every IFRS 5 criterion is met and the fair value and costs to sell are supported.' },
            { key: 'remeasure', label: 'Remeasure fair value', from: ['classified'], to: 'classified', perm: 'disposalApprove', independent: yes, fields: [
                { key: 'remeasureDate', label: 'Remeasured on', kind: 'date', required: yes },
                { key: 'newFairValue', label: 'Fair value now', kind: 'money', required: yes, min: 0 },
                { key: 'newCostsToSell', label: 'Costs to sell now', kind: 'money', required: yes, min: 0 },
                { key: 'remeasureNote', label: 'Evidence (bids, offers, market)', kind: 'long', required: yes, min: 20, max: 2000 },
            ] },
            { key: 'extend', label: 'Extend beyond one year', from: ['classified'], to: 'classified', perm: 'disposalApprove', independent: yes, fields: [
                { key: 'newExpectedDate', label: 'New expected sale date', kind: 'date', required: yes },
                { key: 'extensionReason', label: 'Events beyond the entity\'s control and the actions taken (IFRS 5.9, Appendix B)', kind: 'long', required: yes, min: 30, max: 2000 },
            ] },
            { key: 'withdraw', label: 'Withdraw: keep the asset in use', from: ['classified'], to: 'withdrawn', perm: 'disposalApprove', independent: yes, fields: [
                { key: 'withdrawDate', label: 'Decided on', kind: 'date', required: yes },
                { key: 'recoverableAmount', label: 'Recoverable amount on that date (IAS 36)', kind: 'money', required: yes, min: 0 },
                { key: 'withdrawReason', label: 'Why the plan changed', kind: 'long', required: yes, min: 30, max: 2000 },
            ] },
            cancel(['draft'], 'disposal'),
        ],
        columns: ['code', 'status', 'classificationDate', 'expectedSaleDate', 'carrying', 'measured', 'writeDown'], mobile: ['code', 'classificationDate', 'measured', 'status'],
    },
];
export const SPEC: Record<string, RecordSpec> = Object.fromEntries(RECORDS.map((r) => [r.type, r]));
export const COA_ACTIONS = { approve: 'approve_step', ret: 'return_approval', reject: 'reject_approval' } as const;
export const recordCode = (prefix: string, year: number, seq: number) => `${prefix}_${year}_${String(seq).padStart(6, '0')}`;
export const RECORD_CODE = /^[A-Z]{3}_\d{4}_\d{6}$/;

// ----- Settings (AST.care.setup) -----

export interface CareSettings {
    /** IAS 16.29: cost model or revaluation model for the class of assets. */
    measurement: 'cost' | 'revaluation';
    /** Default when no approved book value basis exists. */
    method: 'straight_line' | 'reducing_balance';
    /** Months between valuations before a revaluation is due (IAS 16.34: every 3 to 5 years, yearly when values move a lot). */
    revaluationMonths: number;
    /** A change in replacement-cost index above this % since the last valuation makes a revaluation due. */
    significantChangePct: number;
    /** Physical deterioration (% of replacement cost) for each condition grade 1 to 5. */
    conditionCurve: [number, number, number, number, number];
    /** Minimum value left in an asset in service (% of replacement cost) under the cost approach. */
    floorPct: number;
    discountRatePct: number;
    costsToSellPct: number;
    /** Capacity scale factor for economic obsolescence from under-use (0.6 to 0.7 for plant). */
    scaleFactor: number;
    /** Use the remaining life of the latest approved condition assessment as a change in estimate (IAS 16.51). */
    conditionLife: boolean;
    /** Months between condition assessments by criticality class. */
    conditionMonths: { A: number; B: number; C: number; D: number };
    /** A maintenance cost rise above this % year on year is flagged as an impairment indicator. */
    maintenanceRisePct: number;
    version: number;
}
export const DEFAULT_CARE_SETTINGS: CareSettings = {
    measurement: 'cost', method: 'straight_line', revaluationMonths: 36, significantChangePct: 10, conditionCurve: [5, 20, 45, 70, 90], floorPct: 5,
    discountRatePct: 12, costsToSellPct: 5, scaleFactor: 0.6, conditionLife: true, conditionMonths: { A: 6, B: 12, C: 24, D: 36 }, maintenanceRisePct: 25, version: 0,
};

/** Maintenance types that are reactive (breakdowns and repairs). */
export const REACTIVE_TYPES = ['MAI-002', 'MAI-006', 'MAI-007', 'MAI-016'];
export const isReactive = (code: string, label: string) => REACTIVE_TYPES.includes(code) || /corrective|breakdown|emergency|break-in|repair/i.test(label);
