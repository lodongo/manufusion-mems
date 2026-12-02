// ---------------------------------------------------------------------------
// Project Management (PRJ): the register specification shared by the server (validation, workflow) and the screens
// (forms, tables). Pure: no database, no browser.
//
// Standards applied: ISO 21502:2020 (project, programme and portfolio management, guidance on project management),
// ISO 21511 (work breakdown structures), ISO 21508 (earned value management), ISO 31000 (risk), ISO 45001 (occupational
// health and safety), ISO 9001 / ISO 10005 (quality plans) / ISO 10006 (quality management in projects), ISO 14001
// (environment), ISO 19650 (information management: document status codes), ISO 10007 (configuration and change), and
// the FIDIC 2017 suite for contracts (Red, Yellow, Silver; Green Book short form; White Book; 2019 subcontract): notices
// and time bars (Sub-Clause 20), variations (13), interim payments, retention and advance recovery (14), taking-over (10),
// performance certificate (11.9), delay damages (8.8). Every list is PRJ metadata maintained in MEMS admin.
// ---------------------------------------------------------------------------

export const PRJ_PHASES = ['initiation', 'sourcing', 'award', 'mobilisation', 'execution', 'commissioning', 'handover', 'closeout'] as const;
export type PhaseKey = (typeof PRJ_PHASES)[number];
export const phaseCode = (k: string) => `PPH-0${PRJ_PHASES.indexOf(k as PhaseKey) + 1}`;
export const phaseIndex = (k: string) => PRJ_PHASES.indexOf(k as PhaseKey);
export const nextPhase = (k: string) => PRJ_PHASES[phaseIndex(k) + 1] as PhaseKey | undefined;
/** Which Asset Acquisition stage a PRJ phase stands for (the acquisition record mirrors the project). */
export const AST_STAGE_OF_PHASE: Record<PhaseKey, string> = { initiation: 'sourcing', sourcing: 'sourcing', award: 'award', mobilisation: 'delivery', execution: 'delivery', commissioning: 'delivery', handover: 'handover', closeout: 'acceptance' };
export const prjNumber = (year: number, seq: number) => `PRJ_${year}_${String(seq).padStart(6, '0')}`;
export const PRJ_ID = /^PRJ_\d{4}_\d{6}$/;
export const ENTRY_CODE = /^[A-Z]{3}-\d{4}$/;

export type PrjListKey = 'prjPhases' | 'prjPhaseDeliverables' | 'prjDisciplines' | 'prjContractForms' | 'prjProcurementMethods' | 'prjTenderCriteria' | 'prjVariationReasons' | 'prjClaimTypes'
    | 'prjIncidentTypes' | 'prjNcrDispositions' | 'prjInspectionPoints' | 'prjDocTypes' | 'prjDocStatus' | 'prjPermitTypes' | 'prjInsuranceTypes' | 'prjBondTypes' | 'prjRiskCategories'
    | 'prjRiskResponses' | 'prjRaidTypes' | 'prjChangeTypes' | 'prjCertificates' | 'prjScoreDimensions' | 'prjContractorDimensions' | 'prjCostCategories' | 'prjResourceTypes' | 'prjRag' | 'prjMeetingTypes';
export const PRJ_LIST_KEYS: PrjListKey[] = ['prjPhases', 'prjPhaseDeliverables', 'prjDisciplines', 'prjContractForms', 'prjProcurementMethods', 'prjTenderCriteria', 'prjVariationReasons', 'prjClaimTypes',
    'prjIncidentTypes', 'prjNcrDispositions', 'prjInspectionPoints', 'prjDocTypes', 'prjDocStatus', 'prjPermitTypes', 'prjInsuranceTypes', 'prjBondTypes', 'prjRiskCategories',
    'prjRiskResponses', 'prjRaidTypes', 'prjChangeTypes', 'prjCertificates', 'prjScoreDimensions', 'prjContractorDimensions', 'prjCostCategories', 'prjResourceTypes', 'prjRag', 'prjMeetingTypes'];

export type PrjPerm = 'view' | 'manage' | 'commercial' | 'tender' | 'hse' | 'quality' | 'legal' | 'finance' | 'approve' | 'score' | 'restore' | 'setup' | 'performance';
export const PERM: Record<PrjPerm, string> = {
    view: 'PRJ.view', manage: 'PRJ.manage', commercial: 'PRJ.commercial', tender: 'PRJ.tender', hse: 'PRJ.hse', quality: 'PRJ.quality', legal: 'PRJ.legal',
    finance: 'PRJ.finance', approve: 'PRJ.approve', score: 'PRJ.score', restore: 'PRJ.restore', setup: 'PRJ.setup', performance: 'PRJ.performance.view',
};

export type FieldKind = 'text' | 'long' | 'money' | 'num' | 'int' | 'pct' | 'date' | 'list' | 'choice' | 'bool' | 'contract' | 'wbs' | 'vendor' | 'entry' | 'user';
export interface FieldSpec {
    key: string; label: string; kind: FieldKind; required?: boolean; min?: number; max?: number; hint?: string;
    list?: PrjListKey; choices?: Array<[string, string]>; entryType?: string; dflt?: string | number | boolean;
    /** The value may be negative (money and numbers are 0 or more by default). */
    signed?: boolean;
}
export type Tone = 'brand' | 'warn' | 'danger' | 'muted';
export interface ActionSpec {
    key: string; label: string; from: string[]; to: string; perm: PrjPerm; reason?: 'required' | 'optional'; confirm?: string; variant?: 'primary' | 'secondary' | 'danger';
    /** Goes through the chart of authority on the entry's amount; `to` is the status once every level has approved. */
    coa?: boolean;
    /** The person acting must not be the one who raised or last edited the entry. */
    independent?: boolean;
    /** Extra values captured with the action (merged into the entry). */
    fields?: FieldSpec[];
}
export type Group = 'commercial' | 'hse' | 'quality' | 'legal' | 'control' | 'closeout' | 'performance';
export const GROUPS: Record<Group, string> = {
    commercial: 'Contracts & commercial', hse: 'Health, safety & environment', quality: 'Quality', legal: 'Legal & compliance', control: 'Control & communication', closeout: 'Handover & close-out', performance: 'Performance',
};
export interface RegisterSpec {
    type: string; label: string; plural: string; group: Group; prefix: string; standard: string; fields: FieldSpec[];
    statuses: Record<string, [string, Tone]>; initial: string; create: PrjPerm; edit: PrjPerm; editIn: string[]; actions: ActionSpec[];
    /** Field or computed key holding the amount the chart of authority is applied to. */
    amount?: string; columns: string[]; mobile: string[]; title: string;
}

const yes = true;
const COA_STATUSES: Record<string, [string, Tone]> = { pending_approval: ['Awaiting approval', 'warn'], rejected: ['Rejected', 'danger'] };
const submit = (to: string, perm: PrjPerm, label = 'Submit for approval'): ActionSpec => ({ key: 'submit', label, from: ['draft'], to, perm, coa: yes, confirm: 'The figures and documents are complete and correct.' });

export const REGISTERS: RegisterSpec[] = [
    // ----- Contracts & commercial (FIDIC 2017) -----
    {
        type: 'contract', label: 'Contract', plural: 'Contracts & subcontracts', group: 'commercial', prefix: 'CON', standard: 'FIDIC 2017 Red / Yellow / Silver, Green Book, White Book, 2019 Subcontract',
        title: 'title', amount: 'sum', create: 'commercial', edit: 'commercial', editIn: ['draft'], initial: 'draft',
        fields: [
            { key: 'title', label: 'Contract title', kind: 'text', required: yes, min: 5, max: 120 },
            { key: 'kind', label: 'Kind', kind: 'choice', required: yes, choices: [['main', 'Main contract'], ['subcontract', 'Subcontract'], ['consultancy', 'Consultancy (engineer, designer)'], ['supply', 'Supply only']], dflt: 'main' },
            { key: 'parent', label: 'Main contract (for a subcontract)', kind: 'contract' },
            { key: 'vendor', label: 'Contractor or supplier', kind: 'vendor', required: yes },
            { key: 'form', label: 'Contract form', kind: 'list', list: 'prjContractForms', required: yes },
            { key: 'method', label: 'Procurement method', kind: 'list', list: 'prjProcurementMethods', required: yes },
            { key: 'wbs', label: 'WBS element (sub-project)', kind: 'wbs', required: yes },
            { key: 'sum', label: 'Accepted contract amount', kind: 'money', required: yes, min: 1 },
            { key: 'start', label: 'Commencement date', kind: 'date', required: yes },
            { key: 'completion', label: 'Time for completion (date)', kind: 'date', required: yes },
            { key: 'retentionPct', label: 'Retention %', kind: 'pct', dflt: 5, max: 20 },
            { key: 'retentionLimitPct', label: 'Retention limit % of contract amount', kind: 'pct', dflt: 5, max: 20 },
            { key: 'perfSecurityPct', label: 'Performance security %', kind: 'pct', dflt: 10, max: 30 },
            { key: 'advancePct', label: 'Advance payment %', kind: 'pct', dflt: 0, max: 40 },
            { key: 'advanceRecoveryPct', label: 'Advance recovery rate % of each certificate', kind: 'pct', dflt: 25, max: 100 },
            { key: 'ldPerDay', label: 'Delay damages per day', kind: 'money', dflt: 0 },
            { key: 'ldCapPct', label: 'Delay damages cap %', kind: 'pct', dflt: 10, max: 100 },
            { key: 'dnpDays', label: 'Defects notification period (days)', kind: 'int', dflt: 365, min: 0, max: 1825 },
            { key: 'noticeDays', label: 'Claim notice time bar (days)', kind: 'int', dflt: 28, min: 7, max: 120 },
            { key: 'paymentDays', label: 'Payment period after certificate (days)', kind: 'int', dflt: 56, min: 7, max: 120 },
            { key: 'scope', label: 'Scope of works', kind: 'long', required: yes, min: 30, max: 4000 },
        ],
        statuses: { draft: ['Draft', 'muted'], ...COA_STATUSES, active: ['Signed and active', 'brand'], taken_over: ['Taken over', 'brand'], performance_certified: ['Performance certified', 'brand'], closed: ['Closed', 'muted'], terminated: ['Terminated', 'danger'] },
        actions: [
            submit('active', 'commercial', 'Submit award for approval'),
            { key: 'terminate', label: 'Terminate', from: ['active'], to: 'terminated', perm: 'approve', reason: 'required', confirm: 'Termination follows the contract notice procedure.', variant: 'danger', independent: yes },
            { key: 'close', label: 'Close contract', from: ['performance_certified'], to: 'closed', perm: 'commercial', confirm: 'Final payment certificate is paid and retention released.' },
        ],
        columns: ['code', 'title', 'vendor', 'kind', 'sum', 'revisedSum', 'certified', 'completion', 'status'], mobile: ['code', 'title', 'vendor', 'status'],
    },
    {
        type: 'variation', label: 'Variation', plural: 'Variations', group: 'commercial', prefix: 'VAR', standard: 'FIDIC 2017 Sub-Clause 13', title: 'description', amount: 'absCost',
        create: 'commercial', edit: 'commercial', editIn: ['draft'], initial: 'draft',
        fields: [
            { key: 'contract', label: 'Contract', kind: 'contract', required: yes },
            { key: 'reason', label: 'Reason', kind: 'list', list: 'prjVariationReasons', required: yes },
            { key: 'description', label: 'Variation instruction', kind: 'long', required: yes, min: 20, max: 3000 },
            { key: 'instructed', label: 'Instruction date', kind: 'date', required: yes },
            { key: 'cost', label: 'Valuation (negative for an omission)', kind: 'money', required: yes, signed: yes },
            { key: 'days', label: 'Extension of time (days)', kind: 'int', dflt: 0, min: 0, max: 1000 },
        ],
        statuses: { draft: ['Draft', 'muted'], ...COA_STATUSES, approved: ['Approved', 'brand'] },
        actions: [submit('approved', 'commercial')], columns: ['code', 'contract', 'description', 'cost', 'days', 'status'], mobile: ['code', 'contract', 'cost', 'status'],
    },
    {
        type: 'claim', label: 'Claim or notice', plural: 'Claims & notices', group: 'commercial', prefix: 'CLM', standard: 'FIDIC 2017 Sub-Clause 20 (notice within 28 days of awareness)', title: 'description', amount: 'agreedAmount',
        create: 'commercial', edit: 'commercial', editIn: ['notified'], initial: 'notified',
        fields: [
            { key: 'contract', label: 'Contract', kind: 'contract', required: yes },
            { key: 'claimType', label: 'Claim type', kind: 'list', list: 'prjClaimTypes', required: yes },
            { key: 'party', label: 'Claiming party', kind: 'choice', required: yes, choices: [['contractor', 'Contractor'], ['employer', 'Employer']] },
            { key: 'eventDate', label: 'Event date', kind: 'date', required: yes },
            { key: 'awareDate', label: 'Date the party became aware', kind: 'date', required: yes },
            { key: 'noticeDate', label: 'Notice date', kind: 'date', required: yes },
            { key: 'description', label: 'Event and basis of claim', kind: 'long', required: yes, min: 30, max: 4000 },
            { key: 'claimedAmount', label: 'Amount claimed', kind: 'money', dflt: 0 },
            { key: 'claimedDays', label: 'Time claimed (days)', kind: 'int', dflt: 0, min: 0, max: 2000 },
        ],
        statuses: { notified: ['Notified', 'warn'], determined: ['Determined', 'warn'], ...COA_STATUSES, agreed: ['Agreed', 'brand'], declined: ['Declined', 'muted'], disputed: ['Disputed', 'danger'] },
        actions: [
            { key: 'determine', label: 'Record the determination', from: ['notified'], to: 'determined', perm: 'commercial', independent: yes, reason: 'required', fields: [
                { key: 'agreedAmount', label: 'Amount determined', kind: 'money', required: yes }, { key: 'agreedDays', label: 'Time determined (days)', kind: 'int', required: yes, min: 0, max: 2000 }] },
            { key: 'submit', label: 'Submit the determination for approval', from: ['determined'], to: 'agreed', perm: 'commercial', coa: yes, confirm: 'The determination is fair and in line with the contract.' },
            { key: 'decline', label: 'Decline (time-barred or unfounded)', from: ['notified', 'determined'], to: 'declined', perm: 'approve', reason: 'required', independent: yes, variant: 'danger' },
            { key: 'dispute', label: 'Mark disputed', from: ['determined', 'declined'], to: 'disputed', perm: 'commercial', reason: 'required', variant: 'secondary' },
        ],
        columns: ['code', 'contract', 'party', 'claimType', 'claimedAmount', 'claimedDays', 'timeBar', 'status'], mobile: ['code', 'contract', 'claimedAmount', 'status'],
    },
    {
        type: 'ipc', label: 'Interim payment certificate', plural: 'Payment certificates', group: 'commercial', prefix: 'IPC', standard: 'FIDIC 2017 Sub-Clause 14 (retention, advance recovery, delay damages)', title: 'periodEnd', amount: 'netDue',
        create: 'commercial', edit: 'commercial', editIn: ['draft'], initial: 'draft',
        fields: [
            { key: 'contract', label: 'Contract', kind: 'contract', required: yes },
            { key: 'periodEnd', label: 'Valuation date', kind: 'date', required: yes },
            { key: 'grossToDate', label: 'Gross value of work done to date (incl. variations)', kind: 'money', required: yes },
            { key: 'materialsOnSite', label: 'Materials on site', kind: 'money', dflt: 0 },
            { key: 'ldDeduction', label: 'Delay damages deducted this certificate', kind: 'money', dflt: 0 },
            { key: 'otherDeductions', label: 'Other deductions', kind: 'money', dflt: 0 },
            { key: 'final', label: 'Final payment certificate', kind: 'bool', dflt: false },
            { key: 'note', label: 'Measurement notes', kind: 'long', max: 2000 },
        ],
        statuses: { draft: ['Draft', 'muted'], ...COA_STATUSES, certified: ['Certified', 'brand'], paid: ['Paid', 'brand'] },
        actions: [
            submit('certified', 'commercial', 'Submit for certification'),
            { key: 'pay', label: 'Record payment', from: ['certified'], to: 'paid', perm: 'finance', independent: yes, fields: [{ key: 'paymentRef', label: 'Payment reference', kind: 'text', required: yes, min: 3, max: 60 }, { key: 'paidOn', label: 'Paid on', kind: 'date', required: yes }] },
        ],
        columns: ['code', 'contract', 'periodEnd', 'grossToDate', 'retention', 'netDue', 'status'], mobile: ['code', 'contract', 'netDue', 'status'],
    },
    {
        type: 'retention', label: 'Retention release', plural: 'Retention releases', group: 'commercial', prefix: 'RET', standard: 'FIDIC 2017 Sub-Clause 14.9', title: 'release', amount: 'amount',
        create: 'commercial', edit: 'commercial', editIn: ['draft'], initial: 'draft',
        fields: [
            { key: 'contract', label: 'Contract', kind: 'contract', required: yes },
            { key: 'release', label: 'Release', kind: 'choice', required: yes, choices: [['first', 'First half (taking-over certificate)'], ['second', 'Second half (end of defects notification period)']] },
        ],
        statuses: { draft: ['Draft', 'muted'], ...COA_STATUSES, approved: ['Approved', 'brand'], paid: ['Paid', 'brand'] },
        actions: [submit('approved', 'commercial'), { key: 'pay', label: 'Record payment', from: ['approved'], to: 'paid', perm: 'finance', independent: yes, fields: [{ key: 'paymentRef', label: 'Payment reference', kind: 'text', required: yes, min: 3, max: 60 }] }],
        columns: ['code', 'contract', 'release', 'amount', 'status'], mobile: ['code', 'contract', 'amount', 'status'],
    },
    {
        type: 'change', label: 'Change request', plural: 'Change requests', group: 'control', prefix: 'CHG', standard: 'ISO 21502 change control, ISO 10007', title: 'title', amount: 'absCost',
        create: 'manage', edit: 'manage', editIn: ['draft'], initial: 'draft',
        fields: [
            { key: 'changeType', label: 'Change type', kind: 'list', list: 'prjChangeTypes', required: yes },
            { key: 'title', label: 'Title', kind: 'text', required: yes, min: 5, max: 120 },
            { key: 'wbs', label: 'WBS element', kind: 'wbs' },
            { key: 'description', label: 'What changes and why', kind: 'long', required: yes, min: 30, max: 3000 },
            { key: 'cost', label: 'Budget impact (negative for a saving)', kind: 'money', dflt: 0, signed: yes },
            { key: 'days', label: 'Schedule impact (days)', kind: 'int', dflt: 0, min: -365, max: 1000, signed: yes },
            { key: 'contingency', label: 'Funded from contingency', kind: 'bool', dflt: false },
        ],
        statuses: { draft: ['Draft', 'muted'], ...COA_STATUSES, approved: ['Approved', 'brand'] },
        actions: [submit('approved', 'manage')], columns: ['code', 'changeType', 'title', 'cost', 'days', 'status'], mobile: ['code', 'title', 'cost', 'status'],
    },
    {
        type: 'cost', label: 'Actual cost', plural: 'Other actual costs', group: 'commercial', prefix: 'ACT', standard: 'Cost actuals outside payment certificates (direct purchases, internal labour)', title: 'description',
        create: 'finance', edit: 'finance', editIn: [], initial: 'posted',
        fields: [
            { key: 'wbs', label: 'WBS element', kind: 'wbs', required: yes },
            { key: 'category', label: 'Cost category', kind: 'list', list: 'prjCostCategories', required: yes },
            { key: 'amount', label: 'Amount', kind: 'money', required: yes, min: 0.01 },
            { key: 'date', label: 'Date', kind: 'date', required: yes },
            { key: 'reference', label: 'Document reference (PO, invoice, journal)', kind: 'text', required: yes, min: 3, max: 60 },
            { key: 'description', label: 'Description', kind: 'text', required: yes, min: 5, max: 200 },
        ],
        statuses: { posted: ['Posted', 'brand'], reversed: ['Reversed', 'muted'] },
        actions: [{ key: 'reverse', label: 'Reverse', from: ['posted'], to: 'reversed', perm: 'finance', reason: 'required', variant: 'danger' }],
        columns: ['code', 'wbs', 'category', 'amount', 'date', 'reference', 'status'], mobile: ['code', 'amount', 'reference', 'status'],
    },

    // ----- Health, safety and environment (ISO 45001, ISO 14001) -----
    {
        type: 'incident', label: 'Incident', plural: 'Incidents & near misses', group: 'hse', prefix: 'INC', standard: 'ISO 45001 clause 10.2', title: 'description',
        create: 'view', edit: 'hse', editIn: ['reported'], initial: 'reported',
        fields: [
            { key: 'date', label: 'Date', kind: 'date', required: yes },
            { key: 'incidentType', label: 'Type', kind: 'list', list: 'prjIncidentTypes', required: yes },
            { key: 'contract', label: 'Contractor (contract)', kind: 'contract' },
            { key: 'location', label: 'Location on site', kind: 'text', required: yes, min: 2, max: 120 },
            { key: 'description', label: 'What happened', kind: 'long', required: yes, min: 20, max: 3000 },
            { key: 'injured', label: 'People injured', kind: 'int', dflt: 0, min: 0, max: 500 },
            { key: 'lostDays', label: 'Days lost', kind: 'int', dflt: 0, min: 0, max: 5000 },
            { key: 'immediateAction', label: 'Immediate action taken', kind: 'long', required: yes, min: 10, max: 2000 },
        ],
        statuses: { reported: ['Reported', 'danger'], investigating: ['Under investigation', 'warn'], closed: ['Closed', 'brand'] },
        actions: [
            { key: 'investigate', label: 'Start investigation', from: ['reported'], to: 'investigating', perm: 'hse' },
            { key: 'close', label: 'Close with root cause and corrective action', from: ['investigating'], to: 'closed', perm: 'hse', independent: yes, fields: [
                { key: 'rootCause', label: 'Root cause', kind: 'long', required: yes, min: 20, max: 2000 }, { key: 'correctiveAction', label: 'Corrective and preventive action', kind: 'long', required: yes, min: 20, max: 2000 }] },
        ],
        columns: ['code', 'date', 'incidentType', 'location', 'injured', 'lostDays', 'status'], mobile: ['code', 'date', 'incidentType', 'status'],
    },
    {
        type: 'manhours', label: 'Man-hours return', plural: 'Man-hours', group: 'hse', prefix: 'MHR', standard: 'Exposure hours for LTIFR and TRIR (per 1,000,000 and 200,000 hours)', title: 'periodEnd',
        create: 'hse', edit: 'hse', editIn: ['recorded'], initial: 'recorded',
        fields: [
            { key: 'periodEnd', label: 'Period end', kind: 'date', required: yes },
            { key: 'contract', label: 'Contractor (contract)', kind: 'contract' },
            { key: 'hours', label: 'Hours worked', kind: 'num', required: yes, min: 0, max: 10_000_000 },
            { key: 'headcount', label: 'Average headcount', kind: 'int', required: yes, min: 0, max: 100_000 },
        ],
        statuses: { recorded: ['Recorded', 'warn'], verified: ['Verified', 'brand'] },
        actions: [{ key: 'verify', label: 'Verify', from: ['recorded'], to: 'verified', perm: 'hse', independent: yes }],
        columns: ['code', 'periodEnd', 'contract', 'hours', 'headcount', 'status'], mobile: ['code', 'periodEnd', 'hours', 'status'],
    },
    {
        type: 'hseInspection', label: 'HSE inspection', plural: 'HSE inspections', group: 'hse', prefix: 'HSI', standard: 'ISO 45001 clause 9.1', title: 'area',
        create: 'hse', edit: 'hse', editIn: ['open'], initial: 'open',
        fields: [
            { key: 'date', label: 'Date', kind: 'date', required: yes },
            { key: 'area', label: 'Area or activity', kind: 'text', required: yes, min: 3, max: 120 },
            { key: 'contract', label: 'Contractor (contract)', kind: 'contract' },
            { key: 'score', label: 'Compliance score %', kind: 'pct', required: yes, max: 100 },
            { key: 'unsafeActs', label: 'Unsafe acts', kind: 'int', dflt: 0, min: 0, max: 500 },
            { key: 'unsafeConditions', label: 'Unsafe conditions', kind: 'int', dflt: 0, min: 0, max: 500 },
            { key: 'findings', label: 'Findings and actions', kind: 'long', required: yes, min: 10, max: 3000 },
        ],
        statuses: { open: ['Actions open', 'warn'], closed: ['Closed', 'brand'] },
        actions: [{ key: 'close', label: 'Close (actions done)', from: ['open'], to: 'closed', perm: 'hse', reason: 'required' }],
        columns: ['code', 'date', 'area', 'score', 'unsafeActs', 'unsafeConditions', 'status'], mobile: ['code', 'area', 'score', 'status'],
    },
    {
        type: 'training', label: 'Induction or toolbox talk', plural: 'Inductions & toolbox talks', group: 'hse', prefix: 'TBT', standard: 'ISO 45001 clause 7.2 (competence) and 7.4 (communication)', title: 'topic',
        create: 'hse', edit: 'hse', editIn: ['recorded'], initial: 'recorded',
        fields: [
            { key: 'date', label: 'Date', kind: 'date', required: yes },
            { key: 'kind', label: 'Kind', kind: 'choice', required: yes, choices: [['induction', 'Site induction'], ['toolbox', 'Toolbox talk'], ['drill', 'Emergency drill'], ['training', 'Training']] },
            { key: 'topic', label: 'Topic', kind: 'text', required: yes, min: 3, max: 120 },
            { key: 'attendees', label: 'Attendees', kind: 'int', required: yes, min: 1, max: 5000 },
            { key: 'contract', label: 'Contractor (contract)', kind: 'contract' },
            { key: 'permitRef', label: 'Related work permit (Safety)', kind: 'text', max: 40 },
        ],
        statuses: { recorded: ['Recorded', 'brand'] }, actions: [], columns: ['code', 'date', 'kind', 'topic', 'attendees'], mobile: ['code', 'date', 'topic'],
    },

    // ----- Quality (ISO 9001, ISO 10005, ISO 10006, ISO 19650) -----
    {
        type: 'itp', label: 'Inspection and test point', plural: 'Inspection & test plan', group: 'quality', prefix: 'ITP', standard: 'ISO 10005 quality plan; hold, witness, review and surveillance points', title: 'activity',
        create: 'quality', edit: 'quality', editIn: ['planned'], initial: 'planned',
        fields: [
            { key: 'wbs', label: 'WBS element', kind: 'wbs', required: yes },
            { key: 'contract', label: 'Contract', kind: 'contract' },
            { key: 'activity', label: 'Activity', kind: 'text', required: yes, min: 3, max: 120 },
            { key: 'check', label: 'Check or test', kind: 'text', required: yes, min: 3, max: 200 },
            { key: 'criteria', label: 'Acceptance criteria (standard, drawing, tolerance)', kind: 'long', required: yes, min: 5, max: 1000 },
            { key: 'point', label: 'Inspection point', kind: 'list', list: 'prjInspectionPoints', required: yes },
            { key: 'planned', label: 'Planned date', kind: 'date' },
        ],
        statuses: { planned: ['Planned', 'muted'], passed: ['Passed', 'brand'], failed: ['Failed', 'danger'] },
        actions: [
            { key: 'pass', label: 'Record pass', from: ['planned'], to: 'passed', perm: 'quality', fields: [{ key: 'inspected', label: 'Inspection date', kind: 'date', required: yes }, { key: 'result', label: 'Result and evidence', kind: 'long', required: yes, min: 5, max: 1000 }] },
            { key: 'fail', label: 'Record fail', from: ['planned'], to: 'failed', perm: 'quality', variant: 'danger', fields: [{ key: 'inspected', label: 'Inspection date', kind: 'date', required: yes }, { key: 'result', label: 'What failed (raise an NCR)', kind: 'long', required: yes, min: 5, max: 1000 }] },
            { key: 'reinspect', label: 'Re-inspect', from: ['failed'], to: 'planned', perm: 'quality', reason: 'required', variant: 'secondary' },
        ],
        columns: ['code', 'wbs', 'activity', 'point', 'planned', 'status'], mobile: ['code', 'activity', 'point', 'status'],
    },
    {
        type: 'ncr', label: 'Non-conformance report', plural: 'Non-conformances (NCR)', group: 'quality', prefix: 'NCR', standard: 'ISO 9001 clause 8.7 and 10.2', title: 'description',
        create: 'view', edit: 'quality', editIn: ['open'], initial: 'open',
        fields: [
            { key: 'wbs', label: 'WBS element', kind: 'wbs', required: yes },
            { key: 'contract', label: 'Contract', kind: 'contract' },
            { key: 'category', label: 'Category', kind: 'choice', required: yes, choices: [['material', 'Material'], ['workmanship', 'Workmanship'], ['design', 'Design'], ['documentation', 'Documentation'], ['supplier', 'Supplier']] },
            { key: 'severity', label: 'Severity', kind: 'choice', required: yes, choices: [['minor', 'Minor'], ['major', 'Major'], ['critical', 'Critical']] },
            { key: 'description', label: 'Non-conformance', kind: 'long', required: yes, min: 20, max: 3000 },
            { key: 'costImpact', label: 'Cost impact', kind: 'money', dflt: 0 },
        ],
        statuses: { open: ['Open', 'danger'], action: ['Action proposed', 'warn'], closed: ['Closed', 'brand'] },
        actions: [
            { key: 'propose', label: 'Propose disposition and corrective action', from: ['open'], to: 'action', perm: 'quality', fields: [
                { key: 'disposition', label: 'Disposition', kind: 'list', list: 'prjNcrDispositions', required: yes }, { key: 'rootCause', label: 'Root cause', kind: 'long', required: yes, min: 10, max: 2000 },
                { key: 'correctiveAction', label: 'Corrective action', kind: 'long', required: yes, min: 10, max: 2000 }] },
            { key: 'close', label: 'Verify and close', from: ['action'], to: 'closed', perm: 'quality', independent: yes, reason: 'required', confirm: 'I verified the corrective action myself.' },
            { key: 'reopen', label: 'Reopen', from: ['action', 'closed'], to: 'open', perm: 'quality', reason: 'required', variant: 'secondary' },
        ],
        columns: ['code', 'wbs', 'category', 'severity', 'description', 'status'], mobile: ['code', 'severity', 'description', 'status'],
    },
    {
        type: 'submittal', label: 'Submittal', plural: 'Submittals & approvals', group: 'quality', prefix: 'SUB', standard: 'ISO 19650 status codes (A approved, B with comments, C rejected)', title: 'title',
        create: 'commercial', edit: 'commercial', editIn: ['submitted'], initial: 'submitted',
        fields: [
            { key: 'docType', label: 'Type', kind: 'list', list: 'prjDocTypes', required: yes },
            { key: 'title', label: 'Title', kind: 'text', required: yes, min: 3, max: 160 },
            { key: 'contract', label: 'Contract', kind: 'contract', required: yes },
            { key: 'revision', label: 'Revision', kind: 'text', required: yes, min: 1, max: 10 },
            { key: 'due', label: 'Review due', kind: 'date' },
        ],
        statuses: { submitted: ['Under review', 'warn'], approved: ['Approved (A)', 'brand'], approved_comments: ['Approved with comments (B)', 'brand'], rejected: ['Rejected, resubmit (C)', 'danger'] },
        actions: [
            { key: 'approve', label: 'Code A: approved', from: ['submitted'], to: 'approved', perm: 'quality', independent: yes, reason: 'optional' },
            { key: 'comments', label: 'Code B: approved with comments', from: ['submitted'], to: 'approved_comments', perm: 'quality', independent: yes, reason: 'required' },
            { key: 'reject', label: 'Code C: rejected', from: ['submitted'], to: 'rejected', perm: 'quality', independent: yes, reason: 'required', variant: 'danger' },
            { key: 'resubmit', label: 'Resubmit next revision', from: ['rejected'], to: 'submitted', perm: 'commercial', fields: [{ key: 'revision', label: 'New revision', kind: 'text', required: yes, min: 1, max: 10 }] },
        ],
        columns: ['code', 'docType', 'title', 'contract', 'revision', 'status'], mobile: ['code', 'title', 'revision', 'status'],
    },
    {
        type: 'document', label: 'Controlled document', plural: 'Document register', group: 'control', prefix: 'DOC', standard: 'ISO 19650 information management', title: 'title',
        create: 'manage', edit: 'manage', editIn: ['current'], initial: 'current',
        fields: [
            { key: 'number', label: 'Document number', kind: 'text', required: yes, min: 3, max: 60 },
            { key: 'title', label: 'Title', kind: 'text', required: yes, min: 3, max: 160 },
            { key: 'discipline', label: 'Discipline', kind: 'list', list: 'prjDisciplines', required: yes },
            { key: 'docType', label: 'Type', kind: 'list', list: 'prjDocTypes', required: yes },
            { key: 'revision', label: 'Revision', kind: 'text', required: yes, min: 1, max: 10 },
            { key: 'docStatus', label: 'Status code', kind: 'list', list: 'prjDocStatus', required: yes },
            { key: 'date', label: 'Date', kind: 'date', required: yes },
            { key: 'location', label: 'Where it is stored (link or Documents reference)', kind: 'text', max: 300 },
        ],
        statuses: { current: ['Current', 'brand'], superseded: ['Superseded', 'muted'] },
        actions: [{ key: 'supersede', label: 'Supersede', from: ['current'], to: 'superseded', perm: 'manage', reason: 'required', variant: 'secondary' }],
        columns: ['code', 'number', 'title', 'discipline', 'revision', 'docStatus', 'status'], mobile: ['code', 'number', 'revision', 'status'],
    },
    {
        type: 'punch', label: 'Punch item', plural: 'Punch list', group: 'closeout', prefix: 'PUN', standard: 'Category A items block taking-over (FIDIC 10.1)', title: 'description',
        create: 'quality', edit: 'quality', editIn: ['open'], initial: 'open',
        fields: [
            { key: 'wbs', label: 'WBS element', kind: 'wbs', required: yes },
            { key: 'contract', label: 'Contract', kind: 'contract' },
            { key: 'category', label: 'Category', kind: 'choice', required: yes, choices: [['A', 'A: must be done before taking over'], ['B', 'B: may be done after taking over']] },
            { key: 'description', label: 'Item', kind: 'long', required: yes, min: 5, max: 1000 },
            { key: 'due', label: 'Due', kind: 'date' },
        ],
        statuses: { open: ['Open', 'warn'], closed: ['Closed', 'brand'] },
        actions: [{ key: 'close', label: 'Verify and close', from: ['open'], to: 'closed', perm: 'quality', independent: yes, reason: 'required' }],
        columns: ['code', 'wbs', 'category', 'description', 'due', 'status'], mobile: ['code', 'category', 'description', 'status'],
    },

    // ----- Legal and compliance -----
    {
        type: 'permit', label: 'Statutory permit or licence', plural: 'Permits & licences', group: 'legal', prefix: 'PER', standard: 'Statutory approvals (environment, building, contractor registration, OSH, fire, energy)', title: 'authority',
        create: 'legal', edit: 'legal', editIn: ['applied'], initial: 'applied',
        fields: [
            { key: 'permitType', label: 'Permit type', kind: 'list', list: 'prjPermitTypes', required: yes },
            { key: 'authority', label: 'Issuing authority', kind: 'text', required: yes, min: 2, max: 120 },
            { key: 'applied', label: 'Applied on', kind: 'date', required: yes },
            { key: 'conditions', label: 'Conditions and notes', kind: 'long', max: 2000 },
        ],
        statuses: { applied: ['Applied', 'warn'], granted: ['Granted', 'brand'], refused: ['Refused', 'danger'], expired: ['Expired or closed', 'muted'] },
        actions: [
            { key: 'grant', label: 'Record grant', from: ['applied'], to: 'granted', perm: 'legal', fields: [{ key: 'reference', label: 'Permit number', kind: 'text', required: yes, min: 2, max: 60 }, { key: 'issued', label: 'Issued on', kind: 'date', required: yes }, { key: 'expiry', label: 'Expires on', kind: 'date' }] },
            { key: 'refuse', label: 'Record refusal', from: ['applied'], to: 'refused', perm: 'legal', reason: 'required', variant: 'danger' },
            { key: 'expire', label: 'Mark expired or closed', from: ['granted'], to: 'expired', perm: 'legal', reason: 'required', variant: 'secondary' },
        ],
        columns: ['code', 'permitType', 'authority', 'reference', 'expiry', 'status'], mobile: ['code', 'permitType', 'expiry', 'status'],
    },
    {
        type: 'insurance', label: 'Insurance policy', plural: 'Insurances', group: 'legal', prefix: 'INS', standard: 'FIDIC 2017 Clause 19 (insurances)', title: 'policy',
        create: 'legal', edit: 'legal', editIn: ['active'], initial: 'active',
        fields: [
            { key: 'insuranceType', label: 'Insurance', kind: 'list', list: 'prjInsuranceTypes', required: yes },
            { key: 'insurer', label: 'Insurer', kind: 'text', required: yes, min: 2, max: 120 },
            { key: 'policy', label: 'Policy number', kind: 'text', required: yes, min: 2, max: 60 },
            { key: 'contract', label: 'Contract (if taken by a contractor)', kind: 'contract' },
            { key: 'sumInsured', label: 'Sum insured', kind: 'money', required: yes },
            { key: 'start', label: 'Start', kind: 'date', required: yes },
            { key: 'expiry', label: 'Expiry', kind: 'date', required: yes },
        ],
        statuses: { active: ['In force', 'brand'], lapsed: ['Lapsed or ended', 'muted'] },
        actions: [{ key: 'lapse', label: 'Mark lapsed or ended', from: ['active'], to: 'lapsed', perm: 'legal', reason: 'required', variant: 'secondary' }],
        columns: ['code', 'insuranceType', 'insurer', 'policy', 'sumInsured', 'expiry', 'status'], mobile: ['code', 'insuranceType', 'expiry', 'status'],
    },
    {
        type: 'bond', label: 'Bond or guarantee', plural: 'Bonds & guarantees', group: 'legal', prefix: 'BND', standard: 'FIDIC 2017 Sub-Clauses 4.2 (performance security) and 14.2 (advance payment guarantee)', title: 'reference', amount: 'amount',
        create: 'legal', edit: 'legal', editIn: ['held'], initial: 'held',
        fields: [
            { key: 'bondType', label: 'Type', kind: 'list', list: 'prjBondTypes', required: yes },
            { key: 'contract', label: 'Contract', kind: 'contract', required: yes },
            { key: 'issuer', label: 'Issuing bank or insurer', kind: 'text', required: yes, min: 2, max: 120 },
            { key: 'reference', label: 'Guarantee number', kind: 'text', required: yes, min: 2, max: 60 },
            { key: 'amount', label: 'Amount', kind: 'money', required: yes, min: 1 },
            { key: 'expiry', label: 'Expiry', kind: 'date', required: yes },
        ],
        statuses: { held: ['Held', 'brand'], released: ['Released', 'muted'], called: ['Called', 'danger'] },
        actions: [
            { key: 'release', label: 'Release', from: ['held'], to: 'released', perm: 'approve', reason: 'required', independent: yes },
            { key: 'call', label: 'Call the bond', from: ['held'], to: 'called', perm: 'approve', reason: 'required', independent: yes, variant: 'danger', confirm: 'The contractual grounds for calling the bond are met.' },
        ],
        columns: ['code', 'bondType', 'contract', 'issuer', 'amount', 'expiry', 'status'], mobile: ['code', 'bondType', 'expiry', 'status'],
    },
    {
        type: 'dispute', label: 'Dispute', plural: 'Disputes', group: 'legal', prefix: 'DIS', standard: 'FIDIC 2017 Clause 21 (DAAB, amicable settlement, arbitration)', title: 'description',
        create: 'legal', edit: 'legal', editIn: ['open'], initial: 'open',
        fields: [
            { key: 'contract', label: 'Contract', kind: 'contract', required: yes },
            { key: 'claim', label: 'Claim', kind: 'entry', entryType: 'claim' },
            { key: 'forum', label: 'Stage', kind: 'choice', required: yes, choices: [['negotiation', 'Negotiation'], ['daab', 'Dispute avoidance / adjudication board'], ['amicable', 'Amicable settlement'], ['arbitration', 'Arbitration'], ['court', 'Court']] },
            { key: 'amount', label: 'Amount in dispute', kind: 'money', dflt: 0 },
            { key: 'description', label: 'Matter in dispute', kind: 'long', required: yes, min: 20, max: 3000 },
        ],
        statuses: { open: ['Open', 'danger'], resolved: ['Resolved', 'brand'] },
        actions: [{ key: 'resolve', label: 'Record the outcome', from: ['open'], to: 'resolved', perm: 'legal', reason: 'required', fields: [{ key: 'outcome', label: 'Outcome', kind: 'long', required: yes, min: 10, max: 2000 }] }],
        columns: ['code', 'contract', 'forum', 'amount', 'status'], mobile: ['code', 'forum', 'amount', 'status'],
    },

    // ----- Control and communication -----
    // ----- Action tracker: every follow-up action from any register, owned, dated and independently verified -----
    {
        type: 'action', label: 'Action', plural: 'Action tracker', group: 'control', prefix: 'ACN', standard: 'Corrective and preventive actions (ISO 9001 10.2, ISO 45001 10.2, ISO 21502 issue management)', title: 'title',
        create: 'view', edit: 'manage', editIn: ['open'], initial: 'open',
        fields: [
            { key: 'title', label: 'Action', kind: 'text', required: yes, min: 5, max: 160 },
            { key: 'source', label: 'Raised from (incident, NCR, inspection, risk, meeting…)', kind: 'entry' },
            { key: 'category', label: 'Kind', kind: 'choice', required: yes, choices: [['corrective', 'Corrective'], ['preventive', 'Preventive'], ['improvement', 'Improvement'], ['follow_up', 'Follow-up']] },
            { key: 'priority', label: 'Priority', kind: 'choice', required: yes, choices: [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']] },
            { key: 'owner', label: 'Owner', kind: 'user', required: yes },
            { key: 'due', label: 'Due', kind: 'date', required: yes },
            { key: 'description', label: 'What must be done', kind: 'long', max: 2000 },
        ],
        statuses: { open: ['Open', 'warn'], done: ['Done: awaiting verification', 'warn'], verified: ['Verified and closed', 'brand'], cancelled: ['Cancelled', 'muted'] },
        actions: [
            { key: 'complete', label: 'Mark done', from: ['open'], to: 'done', perm: 'view', fields: [{ key: 'evidence', label: 'Evidence of completion', kind: 'long', required: yes, min: 10, max: 2000 }] },
            { key: 'verify', label: 'Verify and close', from: ['done'], to: 'verified', perm: 'manage', independent: yes, reason: 'optional', confirm: 'I checked the action is effective.' },
            { key: 'reopen', label: 'Reopen (not effective)', from: ['done'], to: 'open', perm: 'manage', reason: 'required', variant: 'secondary' },
            { key: 'cancel', label: 'Cancel', from: ['open'], to: 'cancelled', perm: 'manage', reason: 'required', variant: 'secondary' },
        ],
        columns: ['code', 'title', 'priority', 'owner', 'due', 'source', 'status'], mobile: ['code', 'title', 'due', 'status'],
    },
    {
        type: 'raid', label: 'RAID entry', plural: 'Risks, issues & actions (RAID)', group: 'control', prefix: 'RSK', standard: 'ISO 31000 risk management; probability x impact (1 to 5)', title: 'title',
        create: 'manage', edit: 'manage', editIn: ['open'], initial: 'open',
        fields: [
            { key: 'raidType', label: 'Type', kind: 'list', list: 'prjRaidTypes', required: yes },
            { key: 'category', label: 'Category', kind: 'list', list: 'prjRiskCategories', required: yes },
            { key: 'title', label: 'Title', kind: 'text', required: yes, min: 5, max: 120 },
            { key: 'description', label: 'Cause, event and effect', kind: 'long', required: yes, min: 10, max: 2000 },
            { key: 'probability', label: 'Probability (1 to 5)', kind: 'int', required: yes, min: 1, max: 5 },
            { key: 'impact', label: 'Impact (1 to 5)', kind: 'int', required: yes, min: 1, max: 5 },
            { key: 'response', label: 'Response strategy', kind: 'list', list: 'prjRiskResponses', required: yes },
            { key: 'action', label: 'Response action', kind: 'long', required: yes, min: 5, max: 2000 },
            { key: 'owner', label: 'Owner', kind: 'text', required: yes, min: 2, max: 80 },
            { key: 'due', label: 'Due', kind: 'date' },
            { key: 'residualProbability', label: 'Residual probability', kind: 'int', min: 1, max: 5 },
            { key: 'residualImpact', label: 'Residual impact', kind: 'int', min: 1, max: 5 },
        ],
        statuses: { open: ['Open', 'warn'], closed: ['Closed', 'brand'] },
        actions: [{ key: 'close', label: 'Close', from: ['open'], to: 'closed', perm: 'manage', reason: 'required' }],
        columns: ['code', 'raidType', 'category', 'title', 'score', 'owner', 'due', 'status'], mobile: ['code', 'title', 'score', 'status'],
    },
    {
        type: 'report', label: 'Progress report', plural: 'Progress reports', group: 'control', prefix: 'RPT', standard: 'ISO 21502 clause 7 (reporting)', title: 'periodEnd',
        create: 'manage', edit: 'manage', editIn: [], initial: 'published',
        fields: [
            { key: 'periodEnd', label: 'Period end', kind: 'date', required: yes },
            { key: 'overall', label: 'Overall health', kind: 'list', list: 'prjRag', required: yes },
            { key: 'ragSchedule', label: 'Schedule', kind: 'list', list: 'prjRag', required: yes },
            { key: 'ragCost', label: 'Cost', kind: 'list', list: 'prjRag', required: yes },
            { key: 'ragQuality', label: 'Quality', kind: 'list', list: 'prjRag', required: yes },
            { key: 'ragSafety', label: 'Health and safety', kind: 'list', list: 'prjRag', required: yes },
            { key: 'summary', label: 'Summary', kind: 'long', required: yes, min: 20, max: 3000 },
            { key: 'achievements', label: 'Achieved this period', kind: 'long', max: 3000 },
            { key: 'lookAhead', label: 'Next period', kind: 'long', max: 3000 },
            { key: 'escalations', label: 'Escalations and help needed (required for any red)', kind: 'long', max: 3000 },
        ],
        statuses: { published: ['Published', 'brand'] }, actions: [], columns: ['code', 'periodEnd', 'overall', 'ragSchedule', 'ragCost', 'ragQuality', 'ragSafety'], mobile: ['code', 'periodEnd', 'overall'],
    },
    {
        type: 'diary', label: 'Site diary', plural: 'Site diary', group: 'control', prefix: 'DRY', standard: 'Daily record (evidence for progress and claims)', title: 'date',
        create: 'manage', edit: 'manage', editIn: ['recorded'], initial: 'recorded',
        fields: [
            { key: 'date', label: 'Date', kind: 'date', required: yes },
            { key: 'weather', label: 'Weather', kind: 'text', max: 60 },
            { key: 'labour', label: 'Labour on site', kind: 'int', dflt: 0, min: 0, max: 10000 },
            { key: 'equipment', label: 'Equipment on site', kind: 'text', max: 300 },
            { key: 'workDone', label: 'Work done', kind: 'long', required: yes, min: 10, max: 3000 },
            { key: 'delays', label: 'Delays, instructions and visitors', kind: 'long', max: 2000 },
        ],
        statuses: { recorded: ['Recorded', 'brand'] }, actions: [], columns: ['code', 'date', 'labour', 'workDone'], mobile: ['code', 'date', 'labour'],
    },
    {
        type: 'meeting', label: 'Meeting', plural: 'Meetings & minutes', group: 'control', prefix: 'MTG', standard: 'Governance and communication record', title: 'date',
        create: 'manage', edit: 'manage', editIn: ['recorded'], initial: 'recorded',
        fields: [
            { key: 'meetingType', label: 'Meeting', kind: 'list', list: 'prjMeetingTypes', required: yes },
            { key: 'date', label: 'Date', kind: 'date', required: yes },
            { key: 'attendees', label: 'Attendees', kind: 'long', required: yes, min: 3, max: 1000 },
            { key: 'minutes', label: 'Minutes', kind: 'long', required: yes, min: 10, max: 4000 },
            { key: 'decisions', label: 'Decisions', kind: 'long', max: 2000 },
            { key: 'actions', label: 'Actions (owner, date)', kind: 'long', max: 2000 },
        ],
        statuses: { recorded: ['Recorded', 'brand'] }, actions: [], columns: ['code', 'meetingType', 'date', 'decisions'], mobile: ['code', 'meetingType', 'date'],
    },
    {
        type: 'stakeholder', label: 'Stakeholder', plural: 'Stakeholders', group: 'control', prefix: 'STK', standard: 'ISO 21502 clause 6 (stakeholder engagement); power-interest grid', title: 'name',
        create: 'manage', edit: 'manage', editIn: ['active'], initial: 'active',
        fields: [
            { key: 'name', label: 'Name or group', kind: 'text', required: yes, min: 2, max: 120 },
            { key: 'organisation', label: 'Organisation', kind: 'text', max: 120 },
            { key: 'role', label: 'Role in the project', kind: 'text', required: yes, min: 2, max: 120 },
            { key: 'interest', label: 'Interest (1 to 5)', kind: 'int', required: yes, min: 1, max: 5 },
            { key: 'influence', label: 'Influence (1 to 5)', kind: 'int', required: yes, min: 1, max: 5 },
            { key: 'engagement', label: 'Engagement plan', kind: 'long', max: 1000 },
        ],
        statuses: { active: ['Active', 'brand'], inactive: ['Inactive', 'muted'] },
        actions: [{ key: 'retire', label: 'Mark inactive', from: ['active'], to: 'inactive', perm: 'manage', variant: 'secondary' }],
        columns: ['code', 'name', 'role', 'interest', 'influence', 'strategy', 'status'], mobile: ['code', 'name', 'strategy'],
    },
    {
        type: 'lesson', label: 'Lesson learned', plural: 'Lessons learned', group: 'closeout', prefix: 'LES', standard: 'ISO 21502 clause 7.13 (closing; lessons)', title: 'title',
        create: 'view', edit: 'manage', editIn: ['recorded'], initial: 'recorded',
        fields: [
            { key: 'category', label: 'Area', kind: 'list', list: 'prjRiskCategories', required: yes },
            { key: 'title', label: 'Lesson', kind: 'text', required: yes, min: 5, max: 120 },
            { key: 'whatHappened', label: 'What happened', kind: 'long', required: yes, min: 20, max: 2000 },
            { key: 'recommendation', label: 'Recommendation for future projects', kind: 'long', required: yes, min: 20, max: 2000 },
        ],
        statuses: { recorded: ['Recorded', 'warn'], endorsed: ['Endorsed', 'brand'] },
        actions: [{ key: 'endorse', label: 'Endorse', from: ['recorded'], to: 'endorsed', perm: 'approve', independent: yes }],
        columns: ['code', 'category', 'title', 'status'], mobile: ['code', 'title', 'status'],
    },
    {
        type: 'certificate', label: 'Completion certificate', plural: 'Completion certificates', group: 'closeout', prefix: 'CRT', standard: 'FIDIC 2017 Sub-Clauses 10.1 (taking over), 11.9 (performance), 14.13 (final payment)', title: 'certType',
        create: 'manage', edit: 'manage', editIn: ['draft'], initial: 'draft',
        fields: [
            { key: 'certType', label: 'Certificate', kind: 'list', list: 'prjCertificates', required: yes },
            { key: 'contract', label: 'Contract', kind: 'contract' },
            { key: 'date', label: 'Effective date', kind: 'date', required: yes },
            { key: 'conditions', label: 'Conditions, outstanding works, evidence', kind: 'long', required: yes, min: 10, max: 3000 },
        ],
        statuses: { draft: ['Draft', 'muted'], pending: ['Awaiting issue', 'warn'], issued: ['Issued', 'brand'], withdrawn: ['Withdrawn', 'muted'] },
        actions: [
            { key: 'request', label: 'Request issue', from: ['draft'], to: 'pending', perm: 'manage', confirm: 'The evidence supports this certificate.' },
            { key: 'issue', label: 'Issue certificate', from: ['pending'], to: 'issued', perm: 'approve', independent: yes, reason: 'optional', confirm: 'I checked the evidence and the outstanding items.' },
            { key: 'return', label: 'Return', from: ['pending'], to: 'draft', perm: 'approve', reason: 'required', variant: 'secondary' },
        ],
        columns: ['code', 'certType', 'contract', 'date', 'status'], mobile: ['code', 'certType', 'date', 'status'],
    },

    // ----- Performance -----
    {
        type: 'contractorScore', label: 'Contractor scorecard', plural: 'Contractor scorecards', group: 'performance', prefix: 'CSC', standard: 'Contractor performance (feeds Supplier evaluation, project profile)', title: 'periodEnd',
        create: 'manage', edit: 'manage', editIn: ['proposed'], initial: 'proposed',
        fields: [
            { key: 'contract', label: 'Contract', kind: 'contract', required: yes },
            { key: 'periodEnd', label: 'Period end', kind: 'date', required: yes },
            { key: 'comments', label: 'Comments and evidence', kind: 'long', required: yes, min: 20, max: 3000 },
        ],
        statuses: { proposed: ['Proposed', 'warn'], confirmed: ['Confirmed', 'brand'], returned: ['Returned', 'danger'] },
        actions: [
            { key: 'confirm', label: 'Confirm', from: ['proposed'], to: 'confirmed', perm: 'score', independent: yes, reason: 'optional' },
            { key: 'return', label: 'Return', from: ['proposed'], to: 'returned', perm: 'score', independent: yes, reason: 'required', variant: 'secondary' },
            { key: 'repropose', label: 'Propose again', from: ['returned'], to: 'proposed', perm: 'manage' },
        ],
        columns: ['code', 'contract', 'periodEnd', 'scorePct', 'status'], mobile: ['code', 'contract', 'scorePct', 'status'],
    },
];

export const SPEC_BY_TYPE: Record<string, RegisterSpec> = Object.fromEntries(REGISTERS.map((r) => [r.type, r]));
export const SPEC_BY_PREFIX: Record<string, RegisterSpec> = Object.fromEntries(REGISTERS.map((r) => [r.prefix, r]));
/** Generic chart-of-authority actions available on any entry waiting for approval. */
export const COA_ACTIONS = { approve: 'approve_step', ret: 'return_approval', reject: 'reject_approval' } as const;

// ----- Scorecards (project performance, ISO 21502 / PMI-based) -----

export const SCORE_KINDS: Array<[string, string]> = [['monthly', 'Monthly review'], ['gate', 'Phase gate review'], ['pir', 'Post-implementation review']];
/** Default weights (sum 100); the organization sets its own in PRJ setup. Keyed by the PRJ metadata dimension codes. */
export const DEFAULT_WEIGHTS: Record<string, number> = { 'PSC-001': 15, 'PSC-002': 15, 'PSC-003': 15, 'PSC-004': 15, 'PSC-005': 10, 'PSC-006': 8, 'PSC-007': 7, 'PSC-008': 5, 'PSC-009': 5, 'PSC-010': 5 };
export const DEFAULT_CONTRACTOR_WEIGHTS: Record<string, number> = { 'PCS-001': 20, 'PCS-002': 20, 'PCS-003': 20, 'PCS-004': 10, 'PCS-005': 10, 'PCS-006': 10, 'PCS-007': 10 };
export const RATING = (pct: number) => (pct >= 85 ? 'Excellent' : pct >= 70 ? 'Good' : pct >= 55 ? 'Fair' : 'Poor');

// ----- Tenders (two-envelope evaluation by a committee) and project scorecards: specialised registers -----

export const TENDER_STATUSES: Record<string, [string, Tone]> = {
    draft: ['Draft', 'muted'], issued: ['Issued to bidders', 'warn'], closed: ['Closed: awaiting evaluation', 'warn'], technical_evaluation: ['Technical evaluation', 'warn'],
    financial_opened: ['Financial envelopes opened', 'warn'], recommended: ['Award recommended', 'warn'], pending_approval: ['Award awaiting approval', 'warn'], awarded: ['Awarded', 'brand'], cancelled: ['Cancelled', 'muted'],
};
/** Bid prices stay sealed until the financial envelopes are opened. */
export const PRICES_OPEN = ['financial_opened', 'recommended', 'pending_approval', 'awarded'];
export const SCORECARD_STATUSES: Record<string, [string, Tone]> = { proposed: ['Proposed', 'warn'], confirmed: ['Confirmed', 'brand'], returned: ['Returned', 'danger'] };
export const PROJECT_STATUSES: Record<string, [string, Tone]> = {
    draft: ['Charter draft', 'muted'], charter_finance: ['Finance review', 'warn'], charter_approval: ['Budget approval', 'warn'], active: ['In progress', 'brand'], gate_review: ['Gate decision', 'warn'],
    restore_pending: ['Restore pending', 'warn'], on_hold: ['On hold', 'muted'], closed: ['Closed', 'brand'], cancelled: ['Cancelled', 'muted'], rejected: ['Rejected', 'danger'],
};
