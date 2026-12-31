import {PM_SECURITY_ACTIVITIES} from './maintenancePmActivityCatalog';
import { CURRENT_MNT_ACTIVITIES as MNT_ACTIVITIES } from './maintenanceActivities';
import {RETIRED_MAINTENANCE_KEYS} from './maintenanceWorkflowConfig';
import { expandPermissions, hasPerm } from './guards';
import { HttpError } from './core';

// ---------------------------------------------------------------------------
// Permission policy: the single source of truth for what a security role can hold.
//
// A permission is only offered when code enforces it. Modules with no screens or actions yet offer nothing,
// so an administrator can never hand out a right that silently does nothing. When a feature ships, its
// permissions are added here (and nowhere else).
//
// Segregation of duties (SoD): some rights must not sit together. The server also enforces them per person at
// run time (a counter can never verify, approve or post the same stock take); the role editor warns here, and a
// role that combines them can only be saved with an acknowledged reason, which goes to the audit trail.
// ---------------------------------------------------------------------------

export interface PermDef {
    key: string;
    label: string;
    /** Approve, post, delete, configure or administer: shown with a warning and audited when granted. */
    sensitive?: boolean;
}

export interface PermGroup {
    module: string;
    name: string;
    permissions: PermDef[];
}

const p = (key: string, label: string, sensitive = false): PermDef => (sensitive ? { key, label, sensitive } : { key, label });

export const ADM_PERMISSIONS: PermDef[] = [
    p('ADM.users', 'Manage users', true),
    p('ADM.records.search', 'Search and link records from every module in email, chat and actions (results limited to what the person may see in each module; baseline for active members)'),
    p('WF.mine', 'Own approvals, personal reminder and own turnaround times (each person sees only what waits for them; baseline for active members)'),
    p('ADM.structure', 'Manage organization design and job roles', true),
    p('ADM.modules', 'Manage modules and subscription', true),
    p('ADM.roles', 'Manage security roles and permissions', true),
    p('ADM.audit', 'View audit trail'),
    p('ADM.workflows', 'Manage workflows and approvals', true),
    p('ADM.settings', 'Manage organization settings and branding', true),
    p('ADM.document_registry', 'Register and view controlled document drafts', true),
    p('ADM.document_config', 'Configure organization document controls', true),
    p('ADM.document_review', 'Independently review or return document drafts', true),
    p('ADM.document_publish', 'Publish independently approved, verified document revisions', true),
    p('ADM.scope.site', 'Grant view access beyond assigned site', true),
    p('ADM.scope.country', 'Grant country-wide view access', true),
    p('ADM.scope.business', 'Grant whole-organization view access', true),
    p('ADM.billing', 'Manage subscription and payments', true),
];

const STOCK_TAKE: PermDef[] = [
    p('INV_ST_001', 'Stock take: view configurations'),
    p('INV_ST_002', 'Stock take: create configuration'),
    p('INV_ST_003', 'Stock take: edit configuration'),
    p('INV_ST_005', 'Stock take: delete configuration', true),
    p('INV_ST_007', 'Stock take: view sessions'),
    p('INV_ST_008', 'Stock take: create session'),
    p('INV_ST_010', 'Stock take: confirm PI printing'),
    p('INV_ST_011', 'Stock take: view PI documents'),
    p('INV_ST_012', 'Stock take: disregard session', true),
    p('INV_ST_013', 'Stock take: close posted session'),
    p('INV_ST_016', 'Stock take: edit counts'),
    p('INV_ST_017', 'Stock take: enter and submit counts'),
    p('INV_ST_020', 'Stock take: verify counts', true),
    p('INV_ST_022', 'Stock take: request recount'),
    p('INV_ST_024', 'Stock take: refresh stock baseline'),
    p('INV_ST_026', 'Stock take: initiate posting'),
    p('INV_ST_027', 'Stock take: approve posting', true),
    p('INV_ST_028', 'Stock take: post and reconcile', true),
    p('INV_ST_030', 'Stock take: plan stock take sessions'),
    p('INV_ST_031', 'Stock take: close or cancel stock take sessions', true),
];

const warehouse = (code: string): PermDef[] => [
    p(`${code}.warehouse.view`, 'Warehouse: view setup and physical bins'),
    p(`${code}.warehouse.configure`, 'Warehouse: configure layout and storage locations', true),
    p(`${code}.cluster.create`, 'Warehouse: create storage clusters and allocate bins'),
    p(`${code}.cluster.delete`, 'Warehouse: remove storage clusters', true),
    p(`${code}.bin.view`, 'Warehouse: view bin and material details'),
    p(`${code}.bin.history`, 'Warehouse: view bin event history'),
    p(`${code}.bin.link`, 'Warehouse: link a material to a bin'),
    p(`${code}.bin.unlink`, 'Warehouse: delink a material from a bin'),
];

const SENSITIVE_MNT = new Set(['MNT.WO.safety', 'MNT.WO.release', 'MNT.WO.close', 'MNT.WO.cancel', 'MNT.WR.decline', 'MNT.WR.convert', 'MNT.assessment.review', 'MNT.WO.costApprove', 'MNT.budget.manage',...PM_SECURITY_ACTIVITIES.filter(a=>a.key!=='MNT.PM.dashboard').map(a=>a.key)]);

/** Permissions of every module that has working screens or actions. Nothing else is ever offered. */
export const BUILT_PERMISSIONS: Record<string, PermDef[]> = {
    MAT: [p('MAT.view','Maturity: view programs, assessments and reports'), p('MAT.programs','Maturity: create, adapt, adopt and remove programs and section types for the organization',true), p('MAT.appoint','Maturity: appoint site coordinators, and the assessor and moderator of each assessment',true), p('MAT.configure','Maturity: configure sections, appoint champions, program owners and sponsors, and create assessments',true), p('MAT.respond','Maturity: answer criteria and add evidence'), p('MAT.assess','Maturity: score and submit assessments',true), p('MAT.verify','Maturity: verify improvement actions',true), p('MAT.moderate','Maturity: review, change, return or close assessments',true), p('MAT.actions','Maturity: create and manage improvement actions',true), p('MAT.assure','Maturity: review a sample of closed assessments to check that assessors score alike',true)],
    QLT: [p('QLT.haccp.view','Quality: view HACCP & food safety maturity programmes and results'), p('QLT.haccp.configure','Quality: configure scoped HACCP assessment programmes, cycles and targets',true), p('QLT.haccp.assess','Quality: start, score and submit scoped HACCP maturity assessments',true), p('QLT.haccp.review','Quality: independently review, approve or return HACCP maturity assessments',true)],
    MFG: [p('MFG.view','Manufacturing: view SKU, BOM, recipe, resources and routings'), p('MFG.master.edit','Manufacturing: maintain draft SKU and resource masters',true), p('MFG.sku.configure','Manufacturing: configure organization SKU parameters and normalization standards',true), p('MFG.batch.create','Manufacturing: reserve database-sequenced batch identifiers',true), p('MFG.bom.edit','Manufacturing: maintain draft BOMs and recipes',true), p('MFG.bom.delete','Manufacturing: delete draft BOMs with audit trail (approved BOMs only in privileged test mode)',true), p('MFG.routing.edit','Manufacturing: maintain draft production routings',true), p('MFG.bom.submit','Manufacturing: submit BOMs and recipes for independent release',true), p('MFG.bom.approve','Manufacturing: independently approve or reject BOMs and recipes',true), p('MFG.routing.submit','Manufacturing: submit production routings for independent release',true), p('MFG.routing.approve','Manufacturing: independently approve or reject production routings',true)],
    PLN: [p('PLN.orders.view', 'Production orders: see the orders of the cost centers you work in'), p('PLN.orders.plan', 'Production orders: prepare orders from released recipes and plans', true), p('PLN.orders.release', 'Production orders: approve and release orders, and approve cost differences, at your chart-of-authority level', true), p('PLN.orders.output', 'Production orders: record good and rejected output with its batch', true), p('PLN.orders.close', 'Production orders: close orders with their cost difference and correct output recorded by others', true), p('PLN.view','Planning: view demand and production planning masters, S&OP plans, forecasts, unitisation, MRP and capacity'), p('PLN.configure','Planning: maintain organization planning policies and the S&OP planning setup (financial-year balance rule, seasonality, unitisation tolerance, capacity calendar)',true), p('PLN.demand.plan','S&OP: prepare the annual demand plan per SKU, run the SKU forecast, override periods with a reason and submit the demand plan',true), p('PLN.demand.approve','S&OP: independently approve or return the demand plan (consensus demand)',true), p('PLN.supply.plan','S&OP: run BOM unitisation, MRP and rough-cut capacity on the approved demand and submit the supply plan to the Chart of Authority',true), p('PLN.sop.approve','S&OP: approve or return the supply plan at their Chart of Authority level (planned purchase value)',true), p('PLN.mrp.release','S&OP: release an approved plan as the plan of record for MPS and MRP execution',true), p('PLN.commercial.plan','Commercial requirements: prepare requirement sets of final-product SKUs, submit them for firming, work back through the BOMs to the materials and submit the purchase requirements to the Chart of Authority',true), p('PLN.commercial.firm','Commercial requirements: independently firm or return the commercial requirements of final-product SKUs',true), p('PLN.requirements.approve','Commercial requirements: approve or return the firmed purchase requirements at their Chart of Authority level (purchase value)',true), p('PLN.requirements.push','Commercial requirements: confirm the quantities of approved purchase requirements and push them to Procurement as purchase requirements',true)],
    HRM: [p('HRM.shell.view', 'HR: open HR submodules and employee portal (record access separately controlled)'), p('HRM.employee.site.read', 'HR: read minimum employee directory within verified assigned site', true), p('HRM.manager.hierarchy.read', 'Manager: read minimum profiles under verified managed hierarchy', true), p('HRM.skills.manage', 'HR: manage organization skills master and skill categories', true), p('HRM.rules.manage', 'HR: configure protected portal privacy and visibility rules', true), p('HRM.rules.approve', 'Privacy Officer: independently approve HR access rule changes', true), p('HRM.records.verify', 'HR: independently verify employee qualification evidence, with scope checks and no self-approval', true), p('HRM.compensation.approve', 'HR: approve activation of compensation, benefits and leave-entitlement policy (Chart of Authority applies)', true), p('HRM.employees.manage', 'HR: add employees (user accounts) and assign employee numbers; roles can only be assigned within your own rights', true), p('HRM.grades.manage', 'HR: maintain job grades (minimum salary, taxes, deductions) as a draft and submit them for approval', true), p('HRM.grades.approve', 'HR: approve activation of job grades and their minimum salaries (Chart of Authority applies)', true), p('HRM.roles.narrow', 'HR: propose which universal roles your company does not use, for an administrator to confirm', true), p('HRM.performance.manage', 'HR: prepare what each job role is assessed on: responsibilities, criteria, KPIs and targets', true), p('HRM.performance.approve', 'HR: approve the assessment set-up of job roles prepared by someone else', true), p('HRM.capability.manage', 'HR: name assessors, start capability assessments and reopen a review with a reason', true), p('HRM.education.manage', 'HR: maintain education levels and qualifications for a legal entity', true), p('HRM.benefits.manage', 'HR: maintain pay, benefits, leave types and statutory exceptions as a draft and submit them for approval', true), p('HRM.payroll.view', 'HR: view every employee in a legal entity with the draft basic salary and the payslip preview from the job grade', true), p('HRM.payroll.manage', 'HR: enter employees\u2019 draft basic salaries, bank details and personal earnings and deductions (check-offs, loans) for payroll', true), p('HRM.payroll.verify', 'HR: verify employees\u2019 bank details and personal pay items entered by someone else, and see a full account number (audited)', true)],
    INV: [p('INV.view', 'Inventory: view'), p('INV.transfer.view', 'Transfers: see transfers from and to the warehouses you work in'), p('INV.transfer.request', 'Transfers: ask to move stock from or to a warehouse you work in', true), p('INV.transfer.approve', 'Transfers: approve transfers and decide on missing goods at your chart-of-authority level', true), p('INV.transfer.dispatch', 'Transfers: send approved transfers from a warehouse you work in (posts stock in transit)', true), p('INV.transfer.receive', 'Transfers: count and receive transfers into a warehouse you work in', true), p('INV.production.issue', 'Production orders: issue material from a warehouse you work in and take unused material back (posts work in progress)', true), p('INV.edit', 'Inventory: maintain materials and settings'), p('INV.issue', 'Inventory: issue stock to a cost center or work order (posts to the ledger when finance is live)', true), p('INV.req.view', 'Inventory > Requirements: view purchase requirements for warehouse stock with their stock position, pipeline, reservations and lead time'), p('INV.req.release', 'Inventory > Requirements: release purchase requirements for warehouse stock to procurement, cancel automatic ones or return them to the requester (stores supervisor)', true), p('INV.receive', 'Inventory: receive purchase order deliveries into the warehouses you work in (Pending POs; posts stock and GR/IR, no prices shown)', true), p('INV.replenishment.view', 'Replenishment: view requests, signals and the run log'), p('INV.replenishment.run', 'Replenishment: run planning on demand for a warehouse or material'), p('INV.replenishment.verify', 'Replenishment: verify purchase requests (becomes the requester, manager approves), dismiss them, acknowledge signals to suppliers and owners', true), p('INV.criticality.view', 'Criticality: view assessments and the criticality grid'), p('INV.criticality.assess', 'Criticality: assess materials and submit the assessment'), p('INV.criticality.approve', 'Criticality: approve or return assessments (sets class, movement and, when configured, the on-demand strategy)', true), p('INV.criticality.setup', 'Criticality: maintain the criticality setup (factors, cutoff, strategy rule)', true), p('INV.forecast.view', 'Forecasting: view demand forecasts and forecast-derived levels'), p('INV.forecast.edit', 'Forecasting: mask movements, plan events, propose forecast levels and switch a material between forecasting and manual levels'), p('INV.forecast.approve', 'Forecasting: approve or return proposed minimum, maximum and reorder levels (Chart of Authority on the change in stock value)', true), p('INV.forecast.setup', 'Forecasting: maintain the forecasting setup (how levels are set, methods, service levels, lead times)', true), p('INV.audit.view', 'Material audit: run and view material audits (inconsistencies, alignment, stock-holding risk and opportunity) and their trend'), p('INV.controls.setup', 'Change control: allow or stop manual changes to Stock Control, Replenishment and Procurement Information', true), ...warehouse('INV'), ...STOCK_TAKE],
    WHS: [p('WHS.view', 'Warehousing: view'), ...warehouse('WHS')],
    MNT: MNT_ACTIVITIES.map((a) => p(a.key, a.label, SENSITIVE_MNT.has(a.key))),
    AST: [
        p('AST.view', 'Assets: view'),
        p('AST.create', 'Assets: create'),
        p('AST.edit', 'Assets: edit'),
        p('AST.approve', 'Assets: approve changes', true),
        p('AST.delete', 'Assets: delete', true),
        p('AST.admin', 'Assets: administer', true),
        p('AST.catalog.view', 'Asset catalog: view'),
        p('AST.utilities.view', 'Equipment utilities: view'),
        p('AST.utilities.edit', 'Equipment utilities: maintain'),
        p('AST.planning.view', 'Asset strategy & planning: view needs, criticality, lifecycle plans, renewal forecast, business cases and capital plan'),
        p('AST.planning.manage', 'Asset strategy & planning: raise needs, assess criticality, prepare lifecycle plans, strategy and business cases'),
        p('AST.planning.approve', 'Asset strategy & planning: screen needs, approve criticality, lifecycle plans and strategy; approve business cases at the chart-of-authority level of their job role', true),
        p('AST.planning.setup', 'Asset strategy & planning: set the criticality matrix, review intervals, discount and escalation rates', true),
        p('AST.projects.view', 'Asset projects: view the project pipeline from bucket list to handover'),
        p('AST.projects.propose', 'Asset projects: log project ideas on the bucket list for cost centers in scope'),
        p('AST.projects.manage', 'Asset projects: run projects: schedule, baselines, RAID log, status reports, cost plan, stage checklist and benefit points'),
        p('AST.projects.review', 'Asset projects: write the technical review (technical considerations, options, cost-benefit, estimate)'),
        p('AST.projects.progress', 'Asset projects: request the next stage gate once a stage is complete'),
        p('AST.projects.verify', 'Asset projects: verify benefit points with evidence (independent of the proposer and the person who added them)', true),
        p('AST.projects.restore', 'Asset projects: request going back to an older project version and restarting at a stage (approved by a gate approver)', true),
        p('AST.projects.approve', 'Asset projects: decide stage gates and version restores, hold, resume or cancel projects, and approve budgets at the chart-of-authority level of their job role', true),
        p('AST.case.finance', 'Asset business cases: finance review of cost, funding and capital budget fit', true),
        p('AST.care.manage', 'Asset care: assign custody, record condition assessments, prepare modifications and decommissioning on each asset'),
        p('AST.care.approve', 'Asset care: approve condition assessments, confirm custody returns, verify modifications and decommissioning; approve modifications and restoration costs at the chart-of-authority level of their job role', true),
        p('AST.value.view', 'Asset value: see carrying amounts, valuations, impairment tests, revenue contribution and maintenance costs of assets', true),
        p('AST.value.manage', 'Asset value: prepare the book value basis, valuations (new and from the previous valuation) and impairment tests', true),
        p('AST.value.review', 'Asset value: independent valuation review and impairment technical review (never on own work)', true),
        p('AST.value.approve', 'Asset value: approve the book value basis; approve valuations and impairment tests at the chart-of-authority level of their job role', true),
        p('AST.disposal.manage', 'Asset disposal: prepare disposals with proceeds, costs and gain or loss, and record the completed disposal', true),
        p('AST.disposal.approve', 'Asset disposal: approve disposals at the chart-of-authority level of their job role and confirm the asset is retired', true),
        p('AST.care.setup', 'Asset care: set the measurement model, valuation cycle, condition curve, discount rate and other valuation settings', true),
        p('AST.verify.view', 'Asset verification: see counts and audits, their results and reports'),
        p('AST.verify.manage', 'Asset verification: set up configurations, plan sessions, print and accept count documents, resolve exceptions and order recounts'),
        p('AST.verify.approve', 'Asset verification: approve session plans, and count documents with assets to provide for at the chart-of-authority level of their job role (the last approval posts)', true),
        p('AST.verify.scan', 'Asset verification: scan asset labels as a named counter of an open count (highly restricted, never on assets in their own custody)', true),
        p('AST.label.issue', 'Asset labels: issue and print signed QR and barcode labels; issuing revokes the previous label', true),
        p('AST.label.install', 'Asset labels: install a newly issued label on the asset and scan it back once; this validates the asset and activates a newly approved one (highly restricted, never on labels they issued)', true),
        p('AST.transfer.request', 'Asset transfers: request moves, loans and repairs of assets in scope'),
        p('AST.transfer.approve', 'Asset transfers: release at the source, accept at the destination, and approve at the chart-of-authority level of their job role', true),
        p('AST.transfer.execute', 'Asset transfers: scan assets out and in at each handover (highly restricted)', true),
    ],
    PRJ: [
        p('PRJ.idea', 'Projects: raise an idea and follow it; write the case or a package where appointed (baseline for active members)'),
        p('PRJ.committee', 'Projects: score ideas as a member of the project committee', true),
        p('PRJ.portfolio', 'Projects: chair of the project committee: promote, park, reject or cancel ideas', true),
        p('PRJ.technical', 'Projects: technical reviewer: check business cases and scope packages written by others', true),
        p('PRJ.budget.view', 'Projects: view the project budget of their part of the organization and its dashboard'),
        p('PRJ.budget.manage', 'Projects: prepare the yearly project budget, its division and the budget of projects; close the year', true),
        p('PRJ.budget.approve', 'Projects: approve project budget requests at the chart-of-authority level of their job role', true),
        p('PRJ.view', 'Projects: view projects in scope, their registers, schedule, cost and performance'),
        p('PRJ.manage', 'Projects: run a project as its manager or team member: charter, WBS and sub-projects, schedule, baselines, RAID, progress reports, site diary, meetings, documents, change requests, gate requests and scorecard proposals', true),
        p('PRJ.commercial', 'Projects: commercial management: tenders, contracts and subcontracts (FIDIC), variations, claims and notices, payment certificates, retention releases', true),
        p('PRJ.tender', 'Projects: sit on tender evaluation committees and score bids (after declaring conflicts of interest)', true),
        p('PRJ.labor.confirm', 'Projects: allow people of suppliers on site, confirm their attendance, decide overtime and corrections', true),
        p('PRJ.labor.site', 'Projects: sign people in who cannot do it themselves, enter standby, rework and travel, ask for overtime', true),
        p('PRJ.work.log', 'Projects: enter the daily site log and the documents of milestones and activities', true),
        p('PRJ.work.confirm', 'Projects: confirm the daily site log and approve the documents that another person entered', true),
        p('PRJ.labor.limit', 'Projects: set how much of the project budget may go to labor', true),
        p('PRJ.hse', 'Projects: health, safety and environment: incident investigation and closure, man-hours, inspections, inductions', true),
        p('PRJ.quality', 'Projects: quality assurance and control: inspection and test plans, non-conformance closure, submittal review, punch list', true),
        p('PRJ.legal', 'Projects: legal and compliance: statutory permits, insurances, bonds and guarantees, disputes', true),
        p('PRJ.finance', 'Projects: finance: payment recording of certificates and retention, actual costs outside certificates', true),
        p('PRJ.approve', 'Projects: sponsor: appoint the project team, decide phase gates, approve money decisions at the chart-of-authority level of their job role, issue completion certificates, release or call bonds, restore versions', true),
        p('PRJ.score', 'Projects: performance reviewer: confirm project and contractor scorecards independently of the project team', true),
        p('PRJ.restore', 'Projects: request going back to an older project version (approved by a sponsor)', true),
        p('PRJ.setup', 'Projects: maintain the limits, the committee rules, the scope list and the scorecard weights', true),
        p('PRJ.performance.view', 'Projects: view project-manager and contractor performance across all projects (HR and procurement)'),
    ],
    PRC: [
        p('PRC.view', 'Procurement: view'),
        p('PRC.create', 'Procurement: create'),
        p('PRC.edit', 'Procurement: edit'),
        p('PRC.admin', 'Procurement: administer', true),
        p('PRC.materials.manage', 'Material catalog: manage', true),
        p('PRC.materials.draft.edit.own', 'Materials: edit own draft before approval starts'),
        p('PRC.materials.draft.edit.any', 'Materials: edit drafts created by another person (designated editor)', true),
        p('PRC.materials.draft.delete.own', 'Materials: delete own draft before approval starts', true),
        p('PRC.materials.draft.delete.any', 'Materials: delete drafts created by another person (designated deleter)', true),
        p('PRC.materials.draft.submit.own', 'Materials: submit own draft to PRC-001', true),
        p('PRC.materials.draft.submit.any', 'Materials: submit another creator’s draft to PRC-001 (cannot approve it)', true),
        p('PRC.services.manage', 'Service catalog: manage', true),
        p('PRC.setup.view', 'Procurement setup and chart of authority: view'),
        p('PRC.setup.manage', 'Procurement setup: adopt categories and subcategories', true),
        p('PRC.authority.manage', 'Chart of authority: change amount limits, sourcing methods and approval levels', true),
        p('PRC.req.raise', 'Purchase requirements: raise your own, choose the project and ask for a material that is not registered (baseline for active members)'),
        p('PRC.req.approve', 'Purchase requirements: approve, reject or return as immediate manager', true),
        p('PRC.req.acknowledge', 'Purchase requirements: acknowledge and return as procurement', true),
        p('PRC.req.viewall', 'Purchase requirements: view all'),
        p('PRC.vendors.view', 'Vendors: view approved vendors'),
        p('PRC.vendors.manage', 'Vendors: register, maintain and submit for approval', true),
        p('PRC.vendors.approve', 'Vendors: approve, return, reject, suspend and reinstate', true),
        p('PRC.vendors.override', 'Vendors: grant a temporary override for a required document that cannot be uploaded', true),
        p('PRC.quotes.view', 'Quotations: view'),
        p('PRC.quotes.manage', 'Quotations: review, invite vendors, record quotes, recommend', true),
        p('PRC.quotes.evaluate', 'Quotations: give the technical view and sign off the evaluation', true),
        p('PRC.quotes.waiver', 'Quotations: approve going ahead with fewer quotes than the chart of authority asks for (at the approver\'s chart-of-authority level)', true),
        p('PRC.buyers.manage', 'Buyer groups: create groups, allocate subcategories, add people, switch the function on or off', true),
        p('PRC.prq.view', 'Purchase requisitions: view'),
        p('PRC.prq.manage', 'Purchase requisitions: create from a recommended quotation, send back, cancel', true),
        p('PRC.prq.approve', 'Purchase requisitions: reserved (the requester confirms)', true),
        p('PRC.po.view', 'Purchase orders: view'),
        p('PRC.po.manage', 'Purchase orders: create, consolidate, validate, confirm, send', true),
        p('PRC.po.approve', 'Purchase orders: approve, return or reject at the level the chart of authority assigns', true),
        p('PRC.po.receive', 'Purchase orders: record deliveries', true),
        p('PRC.receipt.adjust', 'Receipts: request reversal of a goods receipt or a change of its cost center and GL account before it is paid (approved under the chart of authority)', true),
        p('PRC.po.receive_posting', 'Purchase orders: change the cost center or GL account a non-stock line posts to when it is received (same legal entity, approved GL, with a reason)', true),
        p('PRC.vendors.sla', 'Service terms: prepare rate cards, overtime rules and service levels, and record delivery terms', true),
        p('PRC.terms.approve', 'Service terms: approve, return and end rate cards and service levels (never your own)', true),
        p('PRC.service.time', 'Service jobs: supervise jobs, record times and hours, and confirm hours someone else entered', true),
        p('PRC.srm.view', 'Supplier evaluation: view evaluations, scores, supplier dashboards and actions'),
        p('PRC.srm.setup', 'Supplier evaluation: set frequency, performance bands, eligible suppliers, the window and adopted template questions', true),
        p('PRC.srm.evaluate', 'Supplier evaluation: score suppliers for your legal entity, raise and complete improvement actions, submit', true),
        p('PRC.srm.approve', 'Supplier evaluation: approve or return submitted evaluations and verify completed actions', true),
        p('PRC.agreements.view', 'Purchase agreements: view agreements, their quotes, attachments and dashboard'),
        p('PRC.agreements.manage', 'Purchase agreements: create, send the RFQ, record quotes, attach, submit, activate, override items and terminate', true),
        p('PRC.agreements.approve', 'Purchase agreements: approve, return or reject at the level the chart of authority assigns', true),
        p('PRC.po.reassign', 'Purchase orders: take over and reassign an order when its owner is away', true),
        p('PRC.po.viewquotes', 'Purchase orders: see the quotes and quotation analysis behind any order you can open'),
        p('PRC.service.accept', 'Services: accept or reject rendered services as the cost center owner (reconciles and posts the journal)', true),
        p('PRC.journal.view', 'Journals: view every journal posted from procurement, with its source'),
        p('PRC.case.view', 'Purchases: follow the purchases and controlled documents you take part in (results limited to what each person may see; baseline for active members)'),
        p('PRC.rules.manage', 'Legal additions: propose the private or public profile and the local legal requirements of a legal entity', true),
        p('PRC.rules.verify', 'Legal additions: verify them as the appointed local expert before they apply', true),
        p('PRC.approval.delegate', 'Approvals: name a delegate for your own approvals, with dates and a value limit', true),
        p('PRC.vendors.bankverify', 'Vendors: verify supplier bank details with the supplier (never your own entry)', true),
        p('PRC.vendors.access', 'Supplier portal: give, suspend and remove sign-in for people of a supplier', true),
        p('PRC.vendors.access_approve', 'Supplier portal: approve sign-in for a person whose address is not on the supplier record (never your own request)', true),
        p('PRC.quotes.verify', 'Quotations: verify the figures a buyer entered from a supplier document', true),
        p('PRC.quotes.open', 'Quotations: open sealed prices together with other authorized people after closing', true),
        p('PRC.budget.approve', 'Budget: approve budget for an order that is over or without budget, at your chart-of-authority level', true),
        p('PRC.emergency.declare', 'Emergency: declare an emergency purchase before buying (capped, approved supplier only)', true),
        p('PRC.emergency.ratify', 'Emergency: ratify or refuse declared emergencies at your chart-of-authority level', true),
        p('PRC.inspect', 'Goods: inspect goods in quarantine and accept or refuse them', true),
        p('PRC.unit.approve', 'Goods: approve a new unit conversion asked for at receipt', true),
        p('PRC.return.request', 'Returns: ask to send goods back to the supplier', true),
        p('PRC.return.approve', 'Returns: approve returns to suppliers at your chart-of-authority level (posts the return)', true),
        p('PRC.advance.request', 'Advances: ask for a secured supplier advance on an approved order', true),
        p('PRC.petty.request', 'Petty cash: ask for petty cash and hand in the receipts', true),
        p('PRC.petty.approve', 'Petty cash: approve requests and top-ups at your chart-of-authority level', true),
        p('PRC.petty.custody', 'Petty cash: hold a fund, give approved cash and ask for top-ups', true),
        p('PRC.petty.check', 'Petty cash: check receipts and post the expense', true),
        p('PRC.screening.decide', 'Supplier screening: decide possible matches with sanctions and exclusion lists (never for a supplier you registered)', true),
        p('PRC.screening.senior', 'Supplier screening: decide what happens to open orders of a blocked supplier', true),
        p('PRC.conduct.review', 'Supplier conduct: accept paper signatures and review the answers and proof of high-risk suppliers', true),
        p('PRC.tender.publish', 'Tenders: publish an open tender that another person prepared', true),
        p('PRC.complaint.decide', 'Tenders: decide supplier complaints as a person outside the purchase', true),
        p('PRC.compliance.view', 'Compliance: see which control answers each requirement, with its live evidence'),
        p('PRC.copies.manage', 'Signed copies: see every signed print, give a new access code and withdraw a copy', true),
        p('PRC.petty.setup', 'Petty cash: create funds and name their custodians', true),
    ],
    SAF: [
        p('SAF.view', 'Safety: view'),
        p('SAF.edit', 'Safety: edit'),
        p('SAF.admin', 'Safety: administer', true),
        p('SAF.risk.view', 'Risk assessments: view (activity and stored energy)'),
        p('SAF.risk.assess', 'Risk assessments: assess hazards, impacts and controls'),
        p('SAF.risk.verify', 'Risk assessments: independently verify equipment safety master data'),
        p('SAF.configure', 'Risk matrix: configure for the whole organization (direct role only)', true),
    ],
    FIN: [
        p('FIN.view', 'Finance: view (the legal entities you work in)'),
        p('FIN.gl.view', 'GL account master: view'),
        p('FIN.gl.manage', 'Chart of accounts: propose adopting, blocking or removing accounts', true),
        p('FIN.gl.approve', 'Chart of accounts: approve changes', true),
        p('FIN.setup.manage', 'Finance setup: propose calendar rules, finance chart of authority and legal entity finance status', true),
        p('FIN.setup.approve', 'Finance setup: approve setup and legal entity status (go-live, block, close)', true),
        p('FIN.calendar.manage', 'Financial calendar: add years, propose initialising years and opening periods', true),
        p('FIN.calendar.approve', 'Financial calendar: approve year initialisation and the opening of periods', true),
        p('FIN.mapping.manage', 'GL account mapping: propose the account every transaction posts to', true),
        p('FIN.mapping.approve', 'GL account mapping: approve', true),
        p('FIN.tax.manage', 'Taxes: propose regimes and rates', true),
        p('FIN.tax.approve', 'Taxes: approve', true),
        p('FIN.cc.manage', 'Cost centers: propose posting status and account lists', true),
        p('FIN.cc.approve', 'Cost centers: approve finance settings', true),
        p('FIN.gltxn.manage', 'GL account transactions: propose which transactions may post to each GL account', true),
        p('FIN.gltxn.approve', 'GL account transactions: approve', true),
        p('FIN.journal.view', 'Journal: view every entry of the legal entity (cost center owners see their own without it)'),
        p('FIN.close.run', 'Period-end: start period-end, trial balance, reconciliation, propose adjustments, reallocations, opening stock valuation, close, lock and reopen closed periods', true),
        p('FIN.close.approve', 'Period-end: approve closing, locking and reopening periods and the year-end close', true),
        p('FIN.ap.view', 'Accounts payable: view supplier invoices, payments and the payables dashboard of your legal entities'),
        p('FIN.ap.capture', 'Accounts payable: record supplier invoices against receipts and send them for matching and approval', true),
        p('FIN.ap.approve', 'Accounts payable: approve supplier invoices at your chart-of-authority level (final approval posts to payables) and reverse unpaid invoices', true),
        p('FIN.ap.pay', 'Accounts payable: prepare supplier payments of approved invoices', true),
        p('FIN.ap.payapprove', 'Accounts payable: approve supplier payments at your chart-of-authority level (final approval posts the payment)', true),
        p('FIN.advance.approve', 'Accounts payable: approve secured supplier advances at your chart-of-authority level', true),
        p('FIN.receipt.approve', 'Receipts: approve reversal or re-posting of goods receipts at your chart-of-authority level (posts the correction)', true),
        p('FIN.post.approve', 'Approve system postings: reconciliation adjustments, reallocations, opening stock valuation, monthly depreciation and asset disposals', true),
        p('FIN.funding.manage', 'Project funding: keep the rates and funding models, prepare funding contracts and their payments', true),
        p('FIN.funding.approve', 'Project funding: approve funding contracts and payments at your finance chart-of-authority level (final approval posts them)', true),
    ],
};

export const BUILT_MODULE_CODES = Object.keys(BUILT_PERMISSIONS);

/** Every permission key that is real, whichever modules an organization has adopted. */
export const ALL_BUILT_KEYS: Set<string> = new Set([...ADM_PERMISSIONS.map((x) => x.key), ...Object.values(BUILT_PERMISSIONS).flatMap((list) => list.map((x) => x.key))]);

/** Groups offered to an organization: administration, plus every built module it has adopted. */
export function buildCatalogue(modules: Array<{ code: string; name: string }>): PermGroup[] {
    const groups: PermGroup[] = [{ module: 'ADM', name: 'Administration & Security', permissions: ADM_PERMISSIONS }];
    for (const m of modules) {
        if (m.code === 'ADM') continue;
        const list = BUILT_PERMISSIONS[m.code];
        if (list?.length) groups.push({ module: m.code, name: m.name, permissions: list });
    }
    return groups;
}

export function sensitiveKeys(): string[] {
    return [...ADM_PERMISSIONS, ...Object.values(BUILT_PERMISSIONS).flat()].filter((x) => x.sensitive).map((x) => x.key);
}

/** Why a stored key is no longer offered (shown in the review). */
export function retirementReason(key: string): string {
    if(RETIRED_MAINTENANCE_KEYS.has(key))return 'Retired maintenance workflow activity: requests close directly and work orders close through safety sign-off; no duplicate approval or reopening.';
    if (key === 'INV_ST_034') return 'Super admin self-approval contradicts segregation of duties and is not allowed anywhere.';
    if (/^INV_ST_\d+$/.test(key)) return 'No stock take action uses this permission.';
    if (/\.feature\.\d+\.view$/.test(key)) return 'Placeholder for a functional area that has no screen yet.';
    if (key === 'ADM.delegations' || key === 'ADM.authority') return 'The screen is planned but not built yet, so the permission would do nothing.';
    if (key === 'ADM.profile' || key === 'ADM.activity') return 'Everyone can always view and update their own profile and activity.';
    if (/^WMS\./.test(key)) return 'There is no WMS module. Warehouse rights belong to Inventory (INV) and Warehousing (WHS).';
    const module = key.split('.')[0];
    if (!BUILT_MODULE_CODES.includes(module) && module !== 'ADM') return 'This module has no screens or actions yet.';
    return 'No action in the system uses this permission.';
}

/** Older keys that code still honours by expanding them; cleanup replaces them with their exact equivalents. */
export function replacementsFor(key: string): string[] {
    return expandPermissions([key]).filter((x) => x !== key && ALL_BUILT_KEYS.has(x));
}

export interface StaleKey {
    key: string;
    reason: string;
    replacedBy: string[];
}

/** Split a stored permission list into what stays, what converts and what is retired. Wildcards are left alone. */
export function reviewPermissions(perms: string[]): { keep: string[]; stale: StaleKey[]; wildcards: string[]; after: string[] } {
    const keep: string[] = [];
    const stale: StaleKey[] = [];
    const wildcards: string[] = [];
    const after = new Set<string>();
    for (const key of perms) {
        if (key === '*') {
            after.add(key);
            continue;
        }
        if (key.endsWith('.*')) {
            wildcards.push(key);
            after.add(key);
            continue;
        }
        if (ALL_BUILT_KEYS.has(key)) {
            keep.push(key);
            after.add(key);
            continue;
        }
        const replacedBy = replacementsFor(key);
        for (const r of replacedBy) after.add(r);
        stale.push({ key, reason: replacedBy.length ? 'Older module-wide right. Replaced by the exact activities it used to cover.' : retirementReason(key), replacedBy });
    }
    return { keep, stale, wildcards, after: [...after].sort() };
}

// ---------------------------------------------------------------------------
// Segregation of duties
// ---------------------------------------------------------------------------

export interface SodRule {
    id: string;
    a: string;
    b: string;
    why: string;
}

export const SOD_RULES: SodRule[] = [
    { id: 'performance-manage-approve', a: 'HRM.performance.manage', b: 'HRM.performance.approve', why: 'The person who decides what a job role is assessed on must not approve it.' },
    { id: 'roles-narrow-confirm', a: 'HRM.roles.narrow', b: 'ADM.structure', why: 'The person who proposes which universal roles a company does not use must not confirm it.' },
    { id: 'comp-settings-approve', a: 'ADM.settings', b: 'HRM.compensation.approve', why: 'The person who edits compensation and leave policy drafts must not approve their activation.' },
    { id: 'benefits-manage-approve', a: 'HRM.benefits.manage', b: 'HRM.compensation.approve', why: 'The person who prepares pay, benefits, leave types and statutory exceptions must not approve their activation.' },
    { id: 'benefits-grades-approve', a: 'HRM.benefits.manage', b: 'HRM.grades.approve', why: 'The person who prepares the pay catalogue must not approve the job grades that select from it.' },
    { id: 'payroll-manage-verify', a: 'HRM.payroll.manage', b: 'HRM.payroll.verify', why: 'The person who enters bank details and personal pay items must not also verify them (payment-diversion and fake-deduction control).' },
    { id: 'payroll-employees-manage', a: 'HRM.payroll.manage', b: 'HRM.employees.manage', why: 'The person who adds employees must not also set what they are paid (ghost-employee control).' },
    { id: 'grades-manage-approve', a: 'HRM.grades.manage', b: 'HRM.grades.approve', why: 'The person who prepares job grades and their minimum salaries must not approve their activation.' },
    { id: 'mnt-plan-cost', a: 'MNT.WO.plan', b: 'MNT.WO.costApprove', why: 'The planner who estimates a work order must not approve its cost.' },
    { id: 'mnt-budget-approve', a: 'MNT.budget.manage', b: 'FIN.cc.approve', why: 'The person who proposes a maintenance budget must not approve it.' },
    { id: 'st-count-verify', a: 'INV_ST_017', b: 'INV_ST_020', why: 'The person who counts stock must not verify the same count.' },
    { id: 'st-count-approve', a: 'INV_ST_017', b: 'INV_ST_027', why: 'The person who counts stock must not approve its posting.' },
    { id: 'st-count-post', a: 'INV_ST_017', b: 'INV_ST_028', why: 'The person who counts stock must not post the result to inventory.' },
    { id: 'st-initiate-approve', a: 'INV_ST_026', b: 'INV_ST_027', why: 'The person who requests a posting must not approve it.' },
    { id: 'st-plan-approve', a: 'INV_ST_030', b: 'INV_ST_027', why: 'The person who plans a stock take session must not approve its variances.' },
    { id: 'vendor-create-approve', a: 'PRC.vendors.manage', b: 'PRC.vendors.approve', why: 'The person who creates a vendor must not approve it.' },
    { id: 'vendor-override-manage', a: 'PRC.vendors.override', b: 'PRC.vendors.manage', why: 'The person who waives a vendor document must not be the person who registers the vendor.' },
    { id: 'vendor-override-approve', a: 'PRC.vendors.override', b: 'PRC.vendors.approve', why: 'The person who waives a vendor document must not also approve the vendor.' },
    { id: 'authority-po-approve', a: 'PRC.authority.manage', b: 'PRC.po.approve', why: 'The person who sets the limits of authority must not approve purchase orders against those limits.' },
    { id: 'prq-prepare-approve', a: 'PRC.prq.manage', b: 'PRC.prq.approve', why: 'The person who prepares a purchase requisition must not approve it.' },
    { id: 'po-prepare-approve', a: 'PRC.po.manage', b: 'PRC.po.approve', why: 'The person who prepares a purchase order must not approve it.' },
    { id: 'stores-release-acknowledge', a: 'INV.req.release', b: 'PRC.req.acknowledge', why: 'The stores supervisor who releases a requirement must not also take it into procurement.' },
    { id: 'ap-capture-approve', a: 'FIN.ap.capture', b: 'FIN.ap.approve', why: 'The person who records a supplier invoice must not also approve it.' },
    { id: 'ap-pay-approve', a: 'FIN.ap.pay', b: 'FIN.ap.payapprove', why: 'The person who prepares a payment must not also approve it.' },
    { id: 'ap-capture-pay', a: 'FIN.ap.capture', b: 'FIN.ap.payapprove', why: 'The person who records invoices must not also release their payment.' },
    { id: 'receive-invoice', a: 'PRC.po.receive', b: 'FIN.ap.capture', why: 'The person who receives goods must not also record the supplier invoice for them.' },
    { id: 'inv-receive-invoice', a: 'INV.receive', b: 'FIN.ap.capture', why: 'The storekeeper who receives goods must not also record the supplier invoice for them.' },
    { id: 'receipt-adjust-approve', a: 'PRC.receipt.adjust', b: 'FIN.receipt.approve', why: 'The person who asks to reverse or re-post a receipt must not also approve it.' },
    { id: 'po-manage-pay', a: 'PRC.po.manage', b: 'FIN.ap.pay', why: 'The buyer who prepares orders must not also prepare their payment.' },
    { id: 'po-manage-receive-posting', a: 'PRC.po.manage', b: 'PRC.po.receive_posting', why: 'The person who prepares a purchase order must not also redirect its posting at receipt.' },
    { id: 'po-manage-receive', a: 'PRC.po.manage', b: 'PRC.po.receive', why: 'The person who prepares and sends a purchase order must not also record its deliveries.' },
    { id: 'srm-evaluate-approve', a: 'PRC.srm.evaluate', b: 'PRC.srm.approve', why: 'The person who scores a supplier must not approve the evaluation or verify its actions.' },
    { id: 'srm-setup-approve', a: 'PRC.srm.setup', b: 'PRC.srm.approve', why: 'The person who sets the performance bands and adopted questions must not approve evaluations against them.' },
    { id: 'agreement-manage-approve', a: 'PRC.agreements.manage', b: 'PRC.agreements.approve', why: 'The officer who prepares a purchase agreement and records its quotes must not approve it.' },
    { id: 'authority-agreement-approve', a: 'PRC.authority.manage', b: 'PRC.agreements.approve', why: 'The person who sets the limits of authority must not approve purchase agreements against those limits.' },
    { id: 'vendor-sla-po-manage', a: 'PRC.vendors.sla', b: 'PRC.po.manage', why: 'The person who agrees the service levels with a supplier must not also prepare orders that are checked against them.' },
    { id: 'prq-po-approve', a: 'PRC.prq.approve', b: 'PRC.po.approve', why: 'The person who approves the requisition must not also approve the purchase order raised from it.' },
    { id: 'terms-prepare-approve', a: 'PRC.vendors.sla', b: 'PRC.terms.approve', why: 'The person who prepares rates and service levels must not approve them.' },
    { id: 'terms-approve-po', a: 'PRC.terms.approve', b: 'PRC.po.manage', why: 'The person who approves rates must not also prepare the orders that use them.' },
    { id: 'service-time-po', a: 'PRC.service.time', b: 'PRC.po.manage', why: 'The person who confirms hours must not also prepare the order they are paid from.' },
    { id: 'service-time-pay', a: 'PRC.service.time', b: 'FIN.ap.pay', why: 'The person who confirms hours must not also prepare their payment.' },
    { id: 'service-accept-manage', a: 'PRC.service.accept', b: 'PRC.po.manage', why: 'The person who accepts a service and posts its journal must not also prepare the purchase order.' },
    { id: 'service-accept-setup', a: 'PRC.service.accept', b: 'PRC.setup.manage', why: 'The person who sets the payable account must not also accept services posted to it.' },
    { id: 'reassign-approve', a: 'PRC.po.reassign', b: 'PRC.po.approve', why: 'The person who can take over purchase orders must not also approve them.' },
    { id: 'bom-submit-approve', a: 'MFG.bom.submit', b: 'MFG.bom.approve', why: 'The person who submits a BOM must not release it.' },
    { id: 'routing-submit-approve', a: 'MFG.routing.submit', b: 'MFG.routing.approve', why: 'The person who submits a routing must not release it.' },
    { id: 'haccp-assess-review', a: 'QLT.haccp.assess', b: 'QLT.haccp.review', why: 'The person who scores an assessment must not review it.' },
    { id: 'maturity-assess-verify', a: 'MAT.assess', b: 'MAT.verify', why: 'The person who scores must not verify the improvement actions of the assessment.' },
    { id: 'maturity-respond-moderate', a: 'MAT.respond', b: 'MAT.moderate', why: 'The person who answers an assessment must not moderate it.' },
    { id: 'maturity-appoint-assess', a: 'MAT.appoint', b: 'MAT.assess', why: 'The person who assigns assessors must not hold a standing right to score.' },
    { id: 'maturity-assess-assure', a: 'MAT.assess', b: 'MAT.assure', why: 'The person who scores assessments must not check how assessors score.' },
    { id: 'maturity-moderate-assure', a: 'MAT.moderate', b: 'MAT.assure', why: 'The person who closes assessments must not check how they were scored.' },
    { id: 'maturity-assess-moderate', a: 'MAT.assess', b: 'MAT.moderate', why: 'The person who scores an assessment must not independently moderate it.' },
    { id: 'req-approve-acknowledge', a: 'PRC.req.approve', b: 'PRC.req.acknowledge', why: 'The manager who approves a purchase requirement must not also acknowledge it for procurement.' },
    { id: 'quote-recommend-waiver', a: 'PRC.quotes.manage', b: 'PRC.quotes.waiver', why: 'The person who recommends a quotation with fewer quotes must not also approve the waiver.' },
    { id: 'quote-record-evaluate', a: 'PRC.quotes.manage', b: 'PRC.quotes.evaluate', why: 'The person who records and recommends quotations must not also evaluate and sign them off.' },
    { id: 'rules-propose-verify', a: 'PRC.rules.manage', b: 'PRC.rules.verify', why: 'The person who proposes legal additions must not verify them.' },
    { id: 'vendor-bank-verify', a: 'PRC.vendors.manage', b: 'PRC.vendors.bankverify', why: 'The person who enters supplier bank details must not verify them.' },
    { id: 'vendor-access', a: 'PRC.vendors.access', b: 'PRC.vendors.access_approve', why: 'The person who asks for a supplier sign-in must not approve it.' },
    { id: 'vendor-screening', a: 'PRC.vendors.manage', b: 'PRC.screening.decide', why: 'The person who registers suppliers must not decide their matches with sanctions lists.' },
    { id: 'po-screening', a: 'PRC.po.manage', b: 'PRC.screening.decide', why: 'The buyer must not decide whether a supplier is on a sanctions list.' },
    { id: 'screening-senior', a: 'PRC.screening.decide', b: 'PRC.screening.senior', why: 'The person who confirms a match must not decide about the open orders of that supplier.' },
    { id: 'vendor-conduct', a: 'PRC.vendors.manage', b: 'PRC.conduct.review', why: 'The person who registers suppliers must not review their conduct answers.' },
    { id: 'tender-publish', a: 'PRC.quotes.manage', b: 'PRC.tender.publish', why: 'The buyer who prepares a tender must not publish it.' },
    { id: 'complaint-buyer', a: 'PRC.quotes.manage', b: 'PRC.complaint.decide', why: 'The buyer must not decide complaints about purchases.' },
    { id: 'complaint-evaluate', a: 'PRC.quotes.evaluate', b: 'PRC.complaint.decide', why: 'The people who evaluate offers must not decide complaints about them.' },
    { id: 'complaint-approve', a: 'PRC.po.approve', b: 'PRC.complaint.decide', why: 'The person who approves the order must not decide the complaint about its award.' },
    { id: 'vendor-bank-pay', a: 'PRC.vendors.bankverify', b: 'FIN.ap.pay', why: 'The person who verifies supplier bank details must not prepare payments to them.' },
    { id: 'vendor-manage-pay', a: 'PRC.vendors.manage', b: 'FIN.ap.pay', why: 'The person who registers suppliers and their bank details must not prepare payments to them.' },
    { id: 'vendor-manage-payapprove', a: 'PRC.vendors.manage', b: 'FIN.ap.payapprove', why: 'The person who registers suppliers and their bank details must not release payments to them.' },
    { id: 'vendor-bank-payapprove', a: 'PRC.vendors.bankverify', b: 'FIN.ap.payapprove', why: 'The person who verifies supplier bank details must not release payments to them.' },
    { id: 'po-manage-inv-receive', a: 'PRC.po.manage', b: 'INV.receive', why: 'The person who prepares and sends a purchase order must not also receive its goods into the store.' },
    { id: 'po-manage-capture', a: 'PRC.po.manage', b: 'FIN.ap.capture', why: 'The buyer must not record the supplier invoice of the order.' },
    { id: 'po-approve-receive', a: 'PRC.po.approve', b: 'PRC.po.receive', why: 'The person who approves a purchase order must not receive its goods.' },
    { id: 'quote-evaluate-po-approve', a: 'PRC.quotes.evaluate', b: 'PRC.po.approve', why: 'The people who evaluate the offers must not approve the order that follows.' },
    { id: 'quote-record-verify', a: 'PRC.quotes.manage', b: 'PRC.quotes.verify', why: 'The buyer who enters a quotation must not verify it.' },
    { id: 'quote-record-open', a: 'PRC.quotes.manage', b: 'PRC.quotes.open', why: 'The buyer who runs a quotation must not open its sealed prices.' },
    { id: 'quote-evaluate-open', a: 'PRC.quotes.evaluate', b: 'PRC.quotes.open', why: 'The people who evaluate quotations must not open their sealed prices.' },
    { id: 'budget-ask-approve', a: 'PRC.po.manage', b: 'PRC.budget.approve', why: 'The buyer who asks for budget must not approve it.' },
    { id: 'emergency-declare-ratify', a: 'PRC.emergency.declare', b: 'PRC.emergency.ratify', why: 'The person who declares an emergency must not ratify it.' },
    { id: 'receive-inspect', a: 'PRC.po.receive', b: 'PRC.inspect', why: 'The person who receives goods must not inspect them.' },
    { id: 'inv-receive-inspect', a: 'INV.receive', b: 'PRC.inspect', why: 'The storekeeper who receives goods must not inspect them.' },
    { id: 'po-manage-inspect', a: 'PRC.po.manage', b: 'PRC.inspect', why: 'The buyer who orders goods must not inspect them.' },
    { id: 'receive-unit-approve', a: 'PRC.po.receive', b: 'PRC.unit.approve', why: 'The person who receives goods must not approve the unit conversion they ask for.' },
    { id: 'inv-receive-unit-approve', a: 'INV.receive', b: 'PRC.unit.approve', why: 'The storekeeper who receives goods must not approve the unit conversion they ask for.' },
    { id: 'return-ask-approve', a: 'PRC.return.request', b: 'PRC.return.approve', why: 'The person who asks to return goods must not approve the return.' },
    { id: 'advance-ask-approve', a: 'PRC.advance.request', b: 'FIN.advance.approve', why: 'The person who asks for a supplier advance must not approve it.' },
    { id: 'advance-approve-pay', a: 'FIN.advance.approve', b: 'FIN.ap.pay', why: 'The person who approves a supplier advance must not pay it.' },
    { id: 'petty-custody-approve', a: 'PRC.petty.custody', b: 'PRC.petty.approve', why: 'The person who holds petty cash must not approve its use.' },
    { id: 'petty-custody-check', a: 'PRC.petty.custody', b: 'PRC.petty.check', why: 'The person who holds petty cash must not check its receipts.' },
    { id: 'petty-ask-approve', a: 'PRC.petty.request', b: 'PRC.petty.approve', why: 'The person who asks for petty cash must not approve it.' },
    { id: 'petty-setup-custody', a: 'PRC.petty.setup', b: 'PRC.petty.custody', why: 'The person who creates petty cash funds must not hold the cash.' },
    { id: 'buyers-allocate-process', a: 'PRC.buyers.manage', b: 'PRC.quotes.manage', why: 'The person who decides which buyer group handles a subcategory must not also process its quotations.' },
    { id: 'fin-gl-maker-checker', a: 'FIN.gl.manage', b: 'FIN.gl.approve', why: 'The person who proposes chart of accounts changes must not approve them.' },
    { id: 'fin-setup-maker-checker', a: 'FIN.setup.manage', b: 'FIN.setup.approve', why: 'The person who proposes finance setup or go-live must not approve it.' },
    { id: 'fin-calendar-maker-checker', a: 'FIN.calendar.manage', b: 'FIN.calendar.approve', why: 'The person who proposes years and period openings must not approve them.' },
    { id: 'fin-mapping-maker-checker', a: 'FIN.mapping.manage', b: 'FIN.mapping.approve', why: 'The person who proposes the account mapping must not approve it.' },
    { id: 'fin-tax-maker-checker', a: 'FIN.tax.manage', b: 'FIN.tax.approve', why: 'The person who proposes tax rates must not approve them.' },
    { id: 'fin-gltxn-maker-checker', a: 'FIN.gltxn.manage', b: 'FIN.gltxn.approve', why: 'The person who proposes which transactions may post to a GL account must not approve it.' },
    { id: 'fin-gltxn-post', a: 'FIN.gltxn.manage', b: 'FIN.post.approve', why: 'The person who decides which transactions reach an account must not approve postings.' },
    { id: 'fin-cc-maker-checker', a: 'FIN.cc.manage', b: 'FIN.cc.approve', why: 'The person who proposes cost center finance settings must not approve them.' },
    { id: 'fin-close-run-approve', a: 'FIN.close.run', b: 'FIN.close.approve', why: 'The person who runs period-end must not approve closing, locking or reopening.' },
    { id: 'fin-close-run-post', a: 'FIN.close.run', b: 'FIN.post.approve', why: 'The person who proposes reconciliation adjustments, reallocations and valuations must not approve them.' },
    { id: 'fin-mapping-post', a: 'FIN.mapping.manage', b: 'FIN.post.approve', why: 'The person who decides which accounts postings go to must not approve postings.' },
    { id: 'criticality-assess-approve', a: 'INV.criticality.assess', b: 'INV.criticality.approve', why: 'The person who assesses a material must not also approve the assessment.' },
    { id: 'ast-planning-maker-checker', a: 'AST.planning.manage', b: 'AST.planning.approve', why: 'The asset planner who raises needs, rates criticality and prepares business cases must not approve them.' },
    { id: 'ast-planning-finance', a: 'AST.planning.manage', b: 'AST.case.finance', why: 'The person who prepares a business case must not give its finance review.' },
    { id: 'ast-finance-approve', a: 'AST.case.finance', b: 'AST.planning.approve', why: 'The finance reviewer of a business case must not also approve it under the chart of authority.' },
    { id: 'ast-projects-maker-checker', a: 'AST.projects.manage', b: 'AST.projects.approve', why: 'The project manager who prepares a stage must not pass its gate.' },
    { id: 'ast-projects-review-approve', a: 'AST.projects.review', b: 'AST.projects.approve', why: 'The technical reviewer must not pass the gate on their own review.' },
    { id: 'ast-projects-verify', a: 'AST.projects.manage', b: 'AST.projects.verify', why: 'The project team must not verify its own benefits.' },
    { id: 'ast-projects-restore-approve', a: 'AST.projects.restore', b: 'AST.projects.approve', why: 'The person who asks to go back to an older version must not approve it.' },
    { id: 'ast-projects-finance', a: 'AST.projects.manage', b: 'AST.case.finance', why: 'The project manager must not give the finance review of their own project budget.' },
    { id: 'prj-manage-approve', a: 'PRJ.manage', b: 'PRJ.approve', why: 'The project manager must not decide the gates or approve the money of the project they run.' },
    { id: 'prj-commercial-approve', a: 'PRJ.commercial', b: 'PRJ.approve', why: 'The person who prepares contracts, variations, claims and certificates must not approve them.' },
    { id: 'prj-commercial-finance', a: 'PRJ.commercial', b: 'PRJ.finance', why: 'The person who certifies payments must not record or release them.' },
    { id: 'prj-commercial-tender', a: 'PRJ.commercial', b: 'PRJ.tender', why: 'The person who runs a tender and holds the bid prices must not score the bids.' },
    { id: 'prj-labor-finance', a: 'PRJ.labor.confirm', b: 'PRJ.finance', why: 'The person who confirms the hours of contractors must not record or release their payments.' },
    { id: 'prj-work-log-confirm', a: 'PRJ.work.log', b: 'PRJ.work.confirm', why: 'The person who enters the work done must not confirm it.' },
    { id: 'prj-work-finance', a: 'PRJ.work.confirm', b: 'PRJ.finance', why: 'The person who confirms the work done must not record or release its payment.' },
    { id: 'prj-manage-labor-limit', a: 'PRJ.manage', b: 'PRJ.labor.limit', why: 'The person who plans the labor must not set how much of the budget it may take.' },
    { id: 'prj-manage-score', a: 'PRJ.manage', b: 'PRJ.score', why: 'The project team must not confirm its own performance scorecards.' },
    { id: 'prj-restore-approve', a: 'PRJ.restore', b: 'PRJ.approve', why: 'The person who asks to go back to an older version must not approve it.' },
    { id: 'prj-manage-technical', a: 'PRJ.manage', b: 'PRJ.technical', why: 'The person who writes the scope and the specifications must not review them.' },
    { id: 'prj-commercial-technical', a: 'PRJ.commercial', b: 'PRJ.technical', why: 'The person who prepares the packages must not review their specifications.' },
    { id: 'prj-portfolio-finance', a: 'PRJ.portfolio', b: 'PRJ.finance', why: 'The person who promotes an idea must not give its finance review.' },
    { id: 'fin-funding-maker-checker', a: 'FIN.funding.manage', b: 'FIN.funding.approve', why: 'The person who prepares a funding contract or its payment must not approve it.' },
    { id: 'prj-manage-funding', a: 'PRJ.manage', b: 'FIN.funding.manage', why: 'The person who runs the project must not arrange its funding contracts.' },
    { id: 'prj-manage-funding-approve', a: 'PRJ.manage', b: 'FIN.funding.approve', why: 'The person who runs the project must not approve its funding.' },
    { id: 'prj-budget-approve', a: 'PRJ.budget.manage', b: 'PRJ.budget.approve', why: 'The person who prepares the project budget must not approve it.' },
    { id: 'prj-budget-finance', a: 'PRJ.budget.manage', b: 'PRJ.finance', why: 'The person who prepares the project budget must not give its finance review.' },
    { id: 'prj-budget-finance-approve', a: 'PRJ.finance', b: 'PRJ.budget.approve', why: 'The person who gives the finance review must not approve the same budget.' },
    { id: 'prj-setup-portfolio', a: 'PRJ.setup', b: 'PRJ.portfolio', why: 'The person who sets the limits and criteria must not decide on ideas.' },
    { id: 'prj-setup-score', a: 'PRJ.setup', b: 'PRJ.score', why: 'The person who sets the scorecard weights must not confirm scorecards.' },
    { id: 'ast-setup-approve', a: 'AST.planning.setup', b: 'AST.planning.approve', why: 'The person who sets the criticality matrix and appraisal rates must not approve assessments and cases against them.' },
    { id: 'ast-care-maker-checker', a: 'AST.care.manage', b: 'AST.care.approve', why: 'The person who records condition, custody, modifications and decommissioning must not approve or verify them.' },
    { id: 'ast-value-maker-checker', a: 'AST.value.manage', b: 'AST.value.approve', why: 'The valuer or preparer of an impairment test must not approve it.' },
    { id: 'ast-value-review', a: 'AST.value.manage', b: 'AST.value.review', why: 'Valuations and impairment tests are reviewed by someone independent of the preparer.' },
    { id: 'ast-disposal-maker-checker', a: 'AST.disposal.manage', b: 'AST.disposal.approve', why: 'The person who prepares a disposal must not approve it or confirm the asset is retired.' },
    { id: 'ast-care-setup-approve', a: 'AST.care.setup', b: 'AST.value.approve', why: 'The person who sets the measurement model, curves and rates must not approve valuations and impairments against them.' },
    { id: 'ast-verify-plan-approve', a: 'AST.verify.manage', b: 'AST.verify.approve', why: 'The person who plans and supervises a count must not approve its plan or its report.' },
    { id: 'ast-verify-scan-approve', a: 'AST.verify.scan', b: 'AST.verify.approve', why: 'Counters must not approve the counts they performed.' },
    { id: 'ast-label-scan', a: 'AST.label.issue', b: 'AST.verify.scan', why: 'The person who prints signed labels must not also verify assets by scanning them.' },
    { id: 'ast-label-transfer-scan', a: 'AST.label.issue', b: 'AST.transfer.execute', why: 'The person who prints signed labels must not also scan assets in and out.' },
    { id: 'ast-label-install', a: 'AST.label.issue', b: 'AST.label.install', why: 'The person who prints signed labels must not also confirm they are installed on the assets.' },
    { id: 'ast-transfer-request-approve', a: 'AST.transfer.request', b: 'AST.transfer.approve', why: 'The person who requests a transfer must not release, accept or approve it.' },
    { id: 'pln-demand-maker-checker', a: 'PLN.demand.plan', b: 'PLN.demand.approve', why: 'The planner who prepares the demand plan must not also approve it.' },
    { id: 'pln-supply-sop', a: 'PLN.supply.plan', b: 'PLN.sop.approve', why: 'The planner who prepares the supply plan and its purchases must not also approve it.' },
    { id: 'pln-demand-sop', a: 'PLN.demand.plan', b: 'PLN.sop.approve', why: 'The planner who prepares the demand must not also approve the S&OP plan built on it.' },
    { id: 'pln-setup-sop', a: 'PLN.configure', b: 'PLN.sop.approve', why: 'The person who sets the planning rules must not also approve the plans they drive.' },
    { id: 'pln-sop-release', a: 'PLN.sop.approve', b: 'PLN.mrp.release', why: 'The person who approves the S&OP plan must not also release it for execution.' },
    { id: 'pln-commercial-maker-checker', a: 'PLN.commercial.plan', b: 'PLN.commercial.firm', why: 'The planner who prepares the commercial requirements must not also firm them.' },
    { id: 'pln-commercial-purchase', a: 'PLN.commercial.plan', b: 'PLN.requirements.approve', why: 'The planner who prepares the requirements and the purchases must not also approve the purchase.' },
    { id: 'pln-firm-purchase', a: 'PLN.commercial.firm', b: 'PLN.requirements.approve', why: 'The person who firms the commercial requirements must not also approve the purchase built on them.' },
    { id: 'pln-purchase-push', a: 'PLN.requirements.approve', b: 'PLN.requirements.push', why: 'The person who approves the purchase requirements must not also push them to procurement.' },
    { id: 'forecast-propose-approve', a: 'INV.forecast.edit', b: 'INV.forecast.approve', why: 'The person who proposes forecast levels must not also approve them.' },
    { id: 'forecast-setup-approve', a: 'INV.forecast.setup', b: 'INV.forecast.approve', why: 'The person who sets the forecasting rules must not also approve the levels they drive.' },
    { id: 'criticality-setup-approve', a: 'INV.criticality.setup', b: 'INV.criticality.approve', why: 'The person who sets the criticality rules must not also approve the assessments they drive.' },
    { id: 'replenishment-verify-acknowledge', a: 'INV.replenishment.verify', b: 'PRC.req.acknowledge', why: 'The planner who confirms an automatic replenishment request must not also accept it for procurement.' },
    { id: 'replenishment-verify-po-approve', a: 'INV.replenishment.verify', b: 'PRC.po.approve', why: 'The planner who confirms what to buy must not also approve the purchase order for it.' },
    { id: 'inv-issue-post', a: 'INV.issue', b: 'FIN.post.approve', why: 'The person who issues stock must not approve stock valuations and adjustments.' },
    { id: 'transfer-ask-approve', a: 'INV.transfer.request', b: 'INV.transfer.approve', why: 'The person who asks for a stock transfer must not approve it.' },
    { id: 'transfer-approve-send', a: 'INV.transfer.approve', b: 'INV.transfer.dispatch', why: 'The person who approves transfers and missing goods must not send the stock.' },
    { id: 'transfer-approve-receive', a: 'INV.transfer.approve', b: 'INV.transfer.receive', why: 'The person who decides on missing goods must not receive the stock.' },
    { id: 'order-plan-release', a: 'PLN.orders.plan', b: 'PLN.orders.release', why: 'The person who prepares production orders must not release them.' },
    { id: 'order-output-close', a: 'PLN.orders.output', b: 'PLN.orders.close', why: 'The person who records output must not close the order or correct the output.' },
    { id: 'order-issue-output', a: 'INV.production.issue', b: 'PLN.orders.output', why: 'The person who issues material to production must not record what was made from it.' },
    { id: 'inv-issue-verify', a: 'INV.issue', b: 'INV_ST_020', why: 'The person who issues stock must not verify stock counts.' },
    { id: 'hr-employees-roles', a: 'HRM.employees.manage', b: 'ADM.roles', why: 'The person who adds employee accounts must not also decide what security roles grant.' },
];

/**
 * Segregation of duties across everything one person (or one job role) would hold together, not only within one
 * security role. Conflicts block the change unless each is acknowledged (acknowledgeSod ids, or acknowledgeSodAll)
 * with a reason of 10 to 300 characters. Returns the audit note.
 */
export function requireCombinedSodAcknowledgement(raw: Record<string, unknown>, permissions: string[], subject: string): string {
    const conflicts = sodConflicts(permissions);
    if (!conflicts.length) return '';
    const list = Array.isArray(raw.acknowledgeSod) ? raw.acknowledgeSod.map((x) => String(x ?? '')) : [];
    const all = raw.acknowledgeSodAll === true;
    const reason = String(raw.sodReason ?? '').trim();
    if ((!all && !conflicts.every((c) => list.includes(c.id))) || reason.length < 10 || reason.length > 300) {
        throw new HttpError(409, `Segregation of duties: ${subject} would combine duties that must stay apart. ${conflicts.map((c) => c.why).join(' ')} To continue anyway, acknowledge the conflict and give a reason of at least 10 characters.`);
    }
    return `SoD acknowledged (${conflicts.map((c) => c.id).join(', ')}): ${reason}`;
}

export function sodConflicts(perms: string[]): SodRule[] {
    if (perms.includes('*')) return [];
    return SOD_RULES.filter((r) => hasPerm(perms, r.a) && hasPerm(perms, r.b));
}

// ---------------------------------------------------------------------------
// Recommended security roles (created only when an administrator asks; always editable)
// ---------------------------------------------------------------------------

export interface RoleTemplate {
    id: string;
    module: string;
    name: string;
    description: string;
    permissions: string[];
}

const T = (id: string, module: string, name: string, description: string, permissions: string[]): RoleTemplate => ({ id, module, name, description, permissions });

export const ROLE_TEMPLATES: RoleTemplate[] = [
    T('st_controller', 'INV', 'Stock Take Controller', 'Sets up stock take configurations and sessions. Cannot count, verify, approve or post.', ['INV_ST_001', 'INV_ST_002', 'INV_ST_003', 'INV_ST_005', 'INV_ST_007', 'INV_ST_008', 'INV_ST_010', 'INV_ST_011', 'INV_ST_012', 'INV_ST_013', 'INV_ST_024', 'INV_ST_030', 'INV_ST_031']),
    T('st_counter', 'INV', 'Stock Take Counter', 'Counts stock and submits the counts.', ['INV_ST_007', 'INV_ST_011', 'INV_ST_016', 'INV_ST_017']),
    T('st_verifier', 'INV', 'Stock Take Verifier', 'Verifies submitted counts and asks for recounts.', ['INV_ST_007', 'INV_ST_011', 'INV_ST_020', 'INV_ST_022']),
    T('st_poster', 'INV', 'Stock Take Posting Clerk', 'Requests posting of verified counts and posts approved results.', ['INV_ST_007', 'INV_ST_011', 'INV_ST_026', 'INV_ST_028']),
    T('st_approver', 'INV', 'Stock Take Approver', 'Approves stock take variances at their Chart of Authority level (the job role mapped to the level must also be held). Cannot count, plan sessions or request posting.', ['INV_ST_007', 'INV_ST_011', 'INV_ST_027']),
    T('inv_viewer', 'INV', 'Inventory Viewer', 'Read-only view of inventory.', ['INV.view', 'INV.warehouse.view', 'INV.bin.view']),
    T('wh_manager', 'INV', 'Warehouse Manager', 'Sets up warehouses, clusters and bins and links materials to bins.', ['INV.view', 'INV.edit', 'INV.warehouse.view', 'INV.warehouse.configure', 'INV.cluster.create', 'INV.cluster.delete', 'INV.bin.view', 'INV.bin.history', 'INV.bin.link', 'INV.bin.unlink']),
    T('mnt_requester', 'MNT', 'Maintenance Requester', 'Raises and follows own work requests.', ['MNT.view', 'MNT.WR.create', 'MNT.WR.edit', 'MNT.WR.cancel']),
    T('mnt_assessor', 'MNT', 'Maintenance Assessor', 'Create task-based technical work assessments; cannot independently approve own assessments.', ['MNT.view','MNT.assessment.edit']),
    T('mnt_assessment_reviewer', 'MNT', 'Maintenance Assessment Reviewer', 'Independently approves or returns completed technical work assessments; also assign an organizational reviewer job role in Maintenance Workflows.', ['MNT.view', 'MNT.assessment.review']),
    T('mnt_planner', 'MNT', 'Maintenance Planner', 'Reviews requests and plans, schedules and releases work orders.', ['MNT.view', 'MNT.WR.review', 'MNT.WR.return', 'MNT.WR.decline', 'MNT.WR.convert', 'MNT.WO.plan', 'MNT.WO.schedule', 'MNT.WO.release', 'MNT.activities.view', 'MNT.activities.edit']),
    T('mnt_technician', 'MNT', 'Maintenance Technician', 'Executes assigned work orders.', ['MNT.view', 'MNT.WO.execute', 'MNT.activities.view']),
    T('mnt_request_reviewer', 'MNT', 'Maintenance Request Reviewer', 'Artisan review of work requests: adds missing details, returns, or closes when no planning is needed (cause, solution, maintenance type).', ['MNT.view', 'MNT.WR.review', 'MNT.WR.return', 'MNT.WR.close']),
    T('mnt_cost_approver', 'MNT', 'Maintenance Cost Approver', 'Approves work order cost estimates at their Chart of Authority level; never estimates they planned.', ['MNT.view', 'MNT.WO.costApprove']),
    T('mnt_budget_officer', 'MNT', 'Maintenance Budget Officer', 'Proposes period maintenance budgets for cost centers; Finance approves them under the Chart of Authority.', ['MNT.view', 'MNT.budget.manage']),
    T('mnt_safety', 'MNT', 'Maintenance Safety Officer', 'Records incident clearance and final safety sign-off; the Work Order closes automatically.', ['MNT.view', 'MNT.WO.safety']),
    T('mnt_early_closure', 'MNT', 'Maintenance Lead – Early Closure', 'Closes uncommitted work at its current stage and creates linked break-in orders; completed work requires safety sign-off.', ['MNT.view', 'MNT.WO.close']),
    T('ast_clerk', 'AST', 'Asset Clerk', 'Registers and edits assets. Cannot approve.', ['AST.view', 'AST.create', 'AST.edit', 'AST.catalog.view']),
    T('ast_approver', 'AST', 'Asset Approver', 'Approves asset changes. Cannot create or edit.', ['AST.view', 'AST.approve', 'AST.catalog.view']),
    T('ast_viewer', 'AST', 'Asset Viewer', 'Read-only view of assets.', ['AST.view', 'AST.catalog.view']),
    T('ast_planner', 'AST', 'Asset Planner', 'Raises asset needs, assesses asset criticality, prepares lifecycle plans, the asset strategy and business cases. Cannot approve any of them.', ['AST.view', 'AST.catalog.view', 'AST.planning.view', 'AST.planning.manage']),
    T('ast_strategy_approver', 'AST', 'Asset Strategy Approver', 'Screens needs, approves criticality assessments, lifecycle plans and the asset strategy, and approves business cases at the chart-of-authority level of their job role. Never approves what they prepared.', ['AST.view', 'AST.catalog.view', 'AST.planning.view', 'AST.planning.approve']),
    T('prj_project_manager', 'PRJ', 'Project Manager', 'Runs projects as manager or team member: charter, WBS and sub-projects, schedule and baselines, RAID, progress reports, site diary, meetings, documents, change requests, gate requests and scorecard proposals. Never decides gates or approves money.', ['PRJ.view', 'PRJ.manage', 'PRJ.restore']),
    T('prj_commercial_manager', 'PRJ', 'Commercial Manager (Quantity Surveyor)', 'Runs tenders and administers contracts and subcontracts under FIDIC: variations, claims and notices, payment certificates and retention. Never approves them, scores bids or records payments.', ['PRJ.view', 'PRJ.commercial']),
    T('prj_tender_committee', 'PRJ', 'Tender Evaluation Committee Member', 'Declares conflicts of interest and scores bids in the technical envelope. Sees prices only after the financial opening.', ['PRJ.view', 'PRJ.tender']),
    T('prj_time_keeper', 'PRJ', 'Project Time Keeper', 'Decides which people of a supplier come on site, confirms their attendance, and decides overtime and corrections. Never days in which they signed someone in, and never payments.', ['PRJ.view', 'PRJ.labor.confirm']),
    T('prj_site_supervisor', 'PRJ', 'Project Site Supervisor', 'On site: signs in people who cannot do it themselves, with a photo and a reason, enters standby, rework, travel and missing times, and asks for overtime. Also enters the daily site log with photos. Someone else confirms.', ['PRJ.view', 'PRJ.labor.site', 'PRJ.work.log']),
    T('prj_work_checker', 'PRJ', 'Project Work Checker', 'Confirms the daily site log and approves the documents of milestones and activities, or returns them with a reason. Never own entries, and never payments.', ['PRJ.view', 'PRJ.work.confirm']),
    T('prj_labor_limit', 'PRJ', 'Project Labor Limit Controller', 'Sets which share of the project budget may go to labor, and gives a reason for every change. Never plans the labor.', ['PRJ.view', 'PRJ.labor.limit']),
    T('prj_hse_officer', 'PRJ', 'Project HSE Officer', 'Investigates and closes incidents, verifies man-hours, runs HSE inspections and inductions (ISO 45001).', ['PRJ.view', 'PRJ.hse']),
    T('prj_quality_officer', 'PRJ', 'Project QA/QC Officer', 'Runs inspection and test plans, proposes and independently closes non-conformances, reviews submittals, closes punch items, and confirms the daily site log and the documents that others enter.', ['PRJ.view', 'PRJ.quality', 'PRJ.work.confirm']),
    T('prj_legal_officer', 'PRJ', 'Project Legal & Compliance Officer', 'Keeps statutory permits, insurances, bonds and disputes.', ['PRJ.view', 'PRJ.legal']),
    T('prj_finance_controller', 'PRJ', 'Project Finance Controller', 'Records payments of certificates and retention, and other actual costs. Never certifies them.', ['PRJ.view', 'PRJ.finance']),
    T('prj_sponsor', 'PRJ', 'Project Sponsor', 'Appoints the project team, decides phase gates and approves contracts, variations, claims, certificates and change requests at the chart-of-authority level of their job role; issues completion certificates. Never on a project they manage.', ['PRJ.view', 'PRJ.approve']),
    T('prj_committee_member', 'PRJ', 'Project Committee Member', 'Scores project ideas. Never an idea they raised or confirmed for their department.', ['PRJ.view', 'PRJ.committee']),
    T('prj_committee_chair', 'PRJ', 'Project Committee Chair', 'Promotes, parks or rejects ideas after the committee scored them.', ['PRJ.view', 'PRJ.committee', 'PRJ.portfolio']),
    T('prj_technical_reviewer', 'PRJ', 'Project Technical Reviewer', 'Reviews the technical part of business cases and the specifications and proposal drafts of scope packages. Never what they wrote.', ['PRJ.view', 'PRJ.technical']),
    T('prj_budget_manager', 'PRJ', 'Project Budget Manager', 'Prepares the yearly project budget, divides it over the organization, funds approved projects and closes the year. Never approves.', ['PRJ.view', 'PRJ.budget.view', 'PRJ.budget.manage']),
    T('prj_budget_approver', 'PRJ', 'Project Budget Approver', 'Approves the project budget, its division, project funding and every budget request at the chart-of-authority level of their job role.', ['PRJ.view', 'PRJ.budget.view', 'PRJ.budget.approve']),
    T('prj_budget_viewer', 'PRJ', 'Project Budget Viewer', 'Sees the project budget and its dashboard for their part of the organization.', ['PRJ.view', 'PRJ.budget.view']),
    T('prj_performance_reviewer', 'PRJ', 'Project Performance Reviewer', 'Confirms project and contractor scorecards independently and sees performance across projects.', ['PRJ.view', 'PRJ.score', 'PRJ.performance.view']),
    T('prj_setup_admin', 'PRJ', 'Project Management Administrator', 'Maintains the limits, the committee rules, the scope list and the scorecard weights.', ['PRJ.view', 'PRJ.setup']),
    T('ast_care_officer', 'AST', 'Asset Care Officer', 'Assigns custody, records condition assessments and prepares modifications and decommissioning on assets in scope. Cannot approve them.', ['AST.view', 'AST.catalog.view', 'AST.care.manage']),
    T('ast_care_approver', 'AST', 'Asset Care Approver', 'Approves condition assessments, confirms custody returns, verifies modifications and decommissioning, and approves modifications at the chart-of-authority level of their job role. Never approves what they recorded.', ['AST.view', 'AST.catalog.view', 'AST.care.approve']),
    T('ast_valuer', 'AST', 'Asset Valuer', 'Prepares book value bases, valuations and impairment tests. Cannot review or approve them.', ['AST.view', 'AST.catalog.view', 'AST.value.view', 'AST.value.manage']),
    T('ast_valuation_reviewer', 'AST', 'Valuation Reviewer', 'Independent technical review of valuations and impairment tests before chart-of-authority approval.', ['AST.view', 'AST.value.view', 'AST.value.review']),
    T('ast_value_approver', 'AST', 'Asset Value Approver', 'Approves book value bases, valuations and impairment tests at the chart-of-authority level of their job role.', ['AST.view', 'AST.value.view', 'AST.value.approve']),
    T('ast_disposal_officer', 'AST', 'Asset Disposal Officer', 'Prepares disposals and records completed disposals. Cannot approve them.', ['AST.view', 'AST.value.view', 'AST.disposal.manage']),
    T('ast_disposal_approver', 'AST', 'Asset Disposal Approver', 'Approves disposals at the chart-of-authority level of their job role and confirms assets are retired.', ['AST.view', 'AST.value.view', 'AST.disposal.approve']),
    T('ast_verification_supervisor', 'AST', 'Asset Count Supervisor', 'Sets up count configurations, plans sessions, prints and accepts count documents, resolves exceptions and sends lines to recount. Cannot approve them or scan.', ['AST.view', 'AST.verify.view', 'AST.verify.manage']),
    T('ast_verification_approver', 'AST', 'Asset Count Approver', 'Approves session plans independently, and count documents with assets to provide for at the chart-of-authority level of their job role (the last approval posts).', ['AST.view', 'AST.verify.view', 'AST.verify.approve', 'AST.value.view']),
    T('ast_counter', 'AST', 'Asset Counter', 'Scans asset labels as a named counter of an open count, inside their scope. Never verifies assets in their own custody.', ['AST.view', 'AST.verify.view', 'AST.verify.scan']),
    T('ast_label_officer', 'AST', 'Asset Label Officer', 'Issues and prints signed asset labels; issuing revokes the previous label. Cannot scan or install them.', ['AST.view', 'AST.label.issue']),
    T('ast_label_installer', 'AST', 'Asset Label Installer', 'Installs newly issued labels on the assets and scans each back once, which validates the asset. Never on labels they issued.', ['AST.view', 'AST.verify.view', 'AST.label.install']),
    T('ast_transfer_requester', 'AST', 'Asset Transfer Requester', 'Requests moves, loans and repairs of assets in scope.', ['AST.view', 'AST.transfer.request']),
    T('ast_transfer_approver', 'AST', 'Asset Transfer Approver', 'Releases transfers at the source, accepts them at the destination and approves at the chart-of-authority level of their job role.', ['AST.view', 'AST.transfer.approve']),
    T('ast_transfer_handler', 'AST', 'Asset Transfer Handler', 'Scans assets out at dispatch and in at receipt.', ['AST.view', 'AST.transfer.execute']),
    T('ast_care_admin', 'AST', 'Asset Valuation Settings Administrator', 'Sets the measurement model, valuation cycle, condition curve and rates. Cannot approve valuations.', ['AST.view', 'AST.care.setup']),
    T('ast_capital_finance', 'AST', 'Capital Finance Reviewer', 'Reviews business case and project budget costs, funding and capital budget fit before chart-of-authority approval. Cannot prepare or approve them.', ['AST.view', 'AST.planning.view', 'AST.projects.view', 'AST.case.finance']),
    T('ast_project_proposer', 'AST', 'Project Proposer', 'Logs project ideas on the bucket list for cost centers in their scope.', ['AST.view', 'AST.catalog.view', 'AST.projects.view', 'AST.projects.propose']),
    T('ast_project_manager', 'AST', 'Project Manager (Assets)', 'Runs asset projects: schedule and baselines, RAID log, status reports, cost plan, stage checklists, benefit points, gate requests and version-restore requests. Cannot pass gates or verify benefits.', ['AST.view', 'AST.catalog.view', 'AST.projects.view', 'AST.projects.propose', 'AST.projects.manage', 'AST.projects.progress', 'AST.projects.restore']),
    T('ast_project_reviewer', 'AST', 'Asset Technical Reviewer', 'Writes the technical review of projects: technical considerations, options appraisal, estimate class and contingency. Cannot pass gates.', ['AST.view', 'AST.catalog.view', 'AST.projects.view', 'AST.projects.review']),
    T('ast_benefits_verifier', 'AST', 'Benefits Verifier', 'Verifies project benefit points with evidence and measured values, independently of the project team.', ['AST.view', 'AST.projects.view', 'AST.projects.verify']),
    T('ast_project_gate_approver', 'AST', 'Project Gate Approver', 'Decides project stage gates and approves budgets at the chart-of-authority level of their job role. Never decides a gate on a project they proposed or requested.', ['AST.view', 'AST.catalog.view', 'AST.projects.view', 'AST.projects.approve']),
    T('ast_planning_admin', 'AST', 'Asset Planning Administrator', 'Sets the criticality matrix, review intervals, discount and escalation rates. Cannot approve against them.', ['AST.view', 'AST.planning.view', 'AST.planning.setup']),
    T('prc_catalog', 'PRC', 'Catalog Maintainer', 'Creates and maintains materials and services (approval stays with the workflow).', ['PRC.view', 'PRC.create', 'PRC.edit', 'PRC.materials.manage', 'PRC.services.manage']),
    T('prc_viewer', 'PRC', 'Catalog Viewer', 'Read-only view of materials and services.', ['PRC.view']),
    T('prc_materials', 'PRC', 'Materials Master Maintainer', 'Creates and maintains materials (approval stays with the material workflow).', ['PRC.view', 'PRC.create', 'PRC.edit', 'PRC.materials.manage']),
    T('prc_material_creator', 'PRC', 'Material Draft Creator', 'Creates, edits, deletes and submits own unsubmitted materials; approvals remain independently assigned in PRC-001.', ['PRC.view','PRC.create','PRC.materials.draft.edit.own','PRC.materials.draft.delete.own','PRC.materials.draft.submit.own']),
    T('prc_material_draft_editor', 'PRC', 'Material Draft Editor', 'Designated editor of another employee’s unsubmitted material; becomes a maker and cannot approve that material.', ['PRC.view','PRC.materials.draft.edit.any']),
    T('prc_material_draft_deleter', 'PRC', 'Material Draft Deleter', 'Designated deleter of unsubmitted material drafts only; every deletion is recorded.', ['PRC.view','PRC.materials.draft.delete.any']),
    T('prc_material_draft_submitter', 'PRC', 'Material Draft Submitter', 'Submits a completed draft on behalf of its creator into PRC-001; may not approve that material.', ['PRC.view','PRC.materials.draft.submit.any']),
    T('prc_services', 'PRC', 'Service Catalog Maintainer', 'Maintains the service catalog.', ['PRC.view', 'PRC.create', 'PRC.edit', 'PRC.services.manage']),
    T('prc_asset_catalog', 'PRC', 'Asset Catalog Reader', 'Reads the asset catalog when specifying assets in procurement.', ['PRC.view', 'AST.view', 'AST.catalog.view']),
    T('prc_setup_admin', 'PRC', 'Procurement Setup Administrator', 'Decides which categories and subcategories the organization accepts, and views the chart of authority.', ['PRC.view', 'PRC.setup.view', 'PRC.setup.manage']),
    T('prc_req_approver', 'PRC', 'Requirement Approver', 'Immediate manager who approves, rejects or returns purchase requirements of the people who report to them. Cannot acknowledge.', ['PRC.view', 'PRC.req.approve']),
    T('prc_buyer', 'PRC', 'Procurement Officer', 'Acknowledges approved requirements to start the quotation and returns them with a reason. Cannot approve.', ['PRC.view', 'PRC.req.acknowledge']),
    T('prc_authority_admin', 'PRC', 'Chart of Authority Administrator', 'Sets the amount bands: sourcing method, quotes needed, approval levels and controls. Cannot approve purchase orders.', ['PRC.view', 'PRC.setup.view', 'PRC.authority.manage']),
    T('prc_vendor_clerk', 'PRC', 'Vendor Clerk', 'Registers vendors, keeps their documents and submits them for approval. Cannot approve.', ['PRC.view', 'PRC.vendors.view', 'PRC.vendors.manage']),
    T('prc_vendor_override', 'PRC', 'Vendor Document Override Officer', 'Grants a temporary, time-limited override for a required vendor document that cannot be uploaded, with a written reason. Cannot register or approve vendors.', ['PRC.view', 'PRC.vendors.view', 'PRC.vendors.override']),
    T('prc_vendor_approver', 'PRC', 'Vendor Approver', 'Approves, returns, rejects, suspends and reinstates vendors. Cannot register or edit them.', ['PRC.view', 'PRC.vendors.view', 'PRC.vendors.approve']),
    T('prc_quotes_officer', 'PRC', 'Quotations Officer', 'Takes acknowledged requirements into quotations, decides the mode of procurement, invites vendors, records quotes and recommends one. Cannot evaluate or sign off.', ['PRC.view', 'PRC.quotes.view', 'PRC.quotes.manage', 'PRC.vendors.view']),
    T('prc_quotes_waiver_approver', 'PRC', 'Quotation Waiver Approver', 'Approves or rejects going ahead with fewer quotes than the chart of authority asks for, at the level of their job role. Cannot record or recommend quotations.', ['PRC.view', 'PRC.quotes.view', 'PRC.quotes.waiver', 'PRC.approval.delegate']),
    T('prc_quotes_evaluator', 'PRC', 'Quotations Evaluator', 'Technical team and evaluators: give the technical view of a quote and sign off the evaluation. Cannot record quotes.', ['PRC.view', 'PRC.quotes.view', 'PRC.quotes.evaluate']),
    T('prc_buyer_admin', 'PRC', 'Buyer Group Administrator', 'Creates buyer groups, gives them subcategories and people, and switches the buyer group function on or off. Cannot process quotations.', ['PRC.view', 'PRC.setup.view', 'PRC.buyers.manage']),
    T('prc_prq_officer', 'PRC', 'Requisition Officer', 'Turns recommended quotations into requisitions for the requester to confirm. Cannot prepare or approve orders.', ['PRC.view', 'PRC.prq.view', 'PRC.prq.manage', 'PRC.quotes.view']),
    T('prc_prq_approver', 'PRC', 'Requisition Approver', 'Reserved. Requisitions are confirmed by the person who raised the requirement.', ['PRC.view', 'PRC.prq.view', 'PRC.prq.approve']),
    T('prc_po_officer', 'PRC', 'Purchase Order Officer', 'Turns confirmed requisitions into orders, consolidates them, validates, confirms for approval and sends approved orders to the supplier. Cannot approve or receive.', ['PRC.view', 'PRC.po.view', 'PRC.po.manage', 'PRC.prq.view', 'PRC.vendors.view', 'PRC.advance.request']),
    T('prc_po_approver', 'PRC', 'Purchase Order Approver', 'Approves, returns or rejects confirmed orders at the level the chart of authority gives their job role. Cannot prepare or receive.', ['PRC.view', 'PRC.po.view', 'PRC.po.approve', 'PRC.approval.delegate']),
    T('inv_stores_supervisor_release', 'INV', 'Stores Supervisor (Requirement Release)', 'Reviews every purchase requirement for warehouse stock (automatic, maintenance and raised by people) against stock, reservations, the pipeline and lead time, then releases it to procurement, cancels automatic ones or returns it to the requester. Cannot acknowledge requirements in procurement.', ['INV.view', 'INV.req.view', 'INV.req.release']),
    T('inv_goods_receiver', 'INV', 'Goods Receiver (Stores)', 'Receives purchase order deliveries into the warehouses they work in from Inventory > Pending POs. Sees no prices and has no procurement or finance access.', ['INV.view', 'INV.receive']),
    T('prc_receipt_adjust_requester', 'PRC', 'Receipt Adjustment Requester', 'Asks to reverse a goods receipt or change its cost center and GL account before it is paid. Cannot approve the request.', ['PRC.view', 'PRC.po.view', 'PRC.receipt.adjust']),
    T('fin_ap_clerk', 'FIN', 'Accounts Payable Clerk', 'Records supplier invoices against receipts; the system matches them to the requirement, requisition, order and receipt and sends them for approval. Cannot approve or pay.', ['FIN.view', 'FIN.ap.view', 'FIN.ap.capture']),
    T('fin_ap_approver', 'FIN', 'Accounts Payable Approver', 'Approves matched supplier invoices at the chart-of-authority level of their job role; final approval posts to payables. Cannot record invoices or prepare payments.', ['FIN.view', 'FIN.ap.view', 'FIN.ap.approve', 'PRC.approval.delegate']),
    T('fin_payment_officer', 'FIN', 'Payment Officer', 'Prepares payments of approved invoices with withholding tax. Cannot approve payments or record invoices.', ['FIN.view', 'FIN.ap.view', 'FIN.ap.pay']),
    T('fin_payment_approver', 'FIN', 'Payment Approver', 'Approves supplier payments at the chart-of-authority level of their job role; final approval posts the payment.', ['FIN.view', 'FIN.ap.view', 'FIN.ap.payapprove', 'PRC.approval.delegate']),
    T('fin_receipt_adjust_approver', 'FIN', 'Receipt Adjustment Approver', 'Approves reversal or re-posting of goods receipts at their chart-of-authority level; approval posts the correction.', ['FIN.view', 'FIN.ap.view', 'FIN.receipt.approve', 'PRC.approval.delegate']),
    T('prc_po_receipt_posting', 'PRC', 'Receipt Posting Aligner', 'Records deliveries and aligns the cost center and GL account of non-stock lines at receipt, within the same legal entity and the approved GL accounts. Cannot prepare or approve orders.', ['PRC.view', 'PRC.po.view', 'PRC.po.receive', 'PRC.po.receive_posting']),
    T('prc_po_receiver', 'PRC', 'Purchase Order Receiver', 'Records deliveries against approved orders. Cannot prepare or approve orders.', ['PRC.view', 'PRC.po.view', 'PRC.po.receive']),
    T('prc_service_acceptor', 'PRC', 'Service Acceptor (Cost Center Owner)', 'Accepts or rejects services rendered against orders charged to the cost centers they own. Acceptance reconciles and posts the journal. Cannot prepare orders.', ['PRC.view', 'PRC.po.view', 'PRC.service.accept', 'PRC.journal.view']),
    T('prc_po_delegate', 'PRC', 'Purchase Order Delegate', 'Takes over and reassigns purchase orders when their owner is away. Cannot approve.', ['PRC.view', 'PRC.po.view', 'PRC.po.reassign']),
    T('prc_quotes_reader', 'PRC', 'Quotes and Analysis Reader', 'Sees the quotes and quotation analysis behind purchase orders they can open.', ['PRC.view', 'PRC.po.view', 'PRC.po.viewquotes', 'PRC.quotes.view']),
    T('prc_journal_viewer', 'PRC', 'Procurement Journal Viewer', 'Reads every journal posted from procurement and traces it back to its source.', ['PRC.view', 'PRC.journal.view']),
    T('prc_srm_admin', 'PRC', 'Supplier Evaluation Administrator', 'Sets up supplier relationship evaluation: frequency, Fail / Needs improvement / Pass bands, eligible suppliers and categories, the evaluation window and adopted template questions. Cannot approve evaluations.', ['PRC.view', 'PRC.vendors.view', 'PRC.srm.view', 'PRC.srm.setup']),
    T('prc_srm_evaluator', 'PRC', 'Supplier Evaluator', 'Scores suppliers for their legal entity in the evaluation window, records findings, raises and completes improvement actions, and submits. Cannot approve.', ['PRC.view', 'PRC.vendors.view', 'PRC.srm.view', 'PRC.srm.evaluate']),
    T('prc_srm_approver', 'PRC', 'Supplier Evaluation Approver', 'Approves or returns submitted supplier evaluations and verifies completed improvement actions. Cannot score suppliers or change the setup.', ['PRC.view', 'PRC.vendors.view', 'PRC.srm.view', 'PRC.srm.approve']),
    T('prc_pa_officer', 'PRC', 'Purchase Agreement Officer', 'Prepares purchase agreements for spares with an approved supplier: sends the RFQ, records each quote against the material\'s procurement setup, attaches the agreement, submits it, activates it, overrides items and terminates it. Cannot approve.', ['PRC.view', 'PRC.vendors.view', 'PRC.agreements.view', 'PRC.agreements.manage']),
    T('prc_pa_approver', 'PRC', 'Purchase Agreement Approver', 'Approves, returns or rejects purchase agreements at the level the chart of authority gives their job role. Cannot prepare agreements or record quotes.', ['PRC.view', 'PRC.agreements.view', 'PRC.agreements.approve', 'PRC.approval.delegate']),
    T('prc_rules_admin', 'PRC', 'Procurement Rules Administrator', 'Proposes the private or public profile and the local legal requirements of each legal entity. Cannot verify them.', ['PRC.view', 'PRC.setup.view', 'PRC.rules.manage']),
    T('prc_rules_expert', 'PRC', 'Local Procurement Law Expert', 'Verifies the legal additions of a legal entity before they apply. Cannot propose them.', ['PRC.view', 'PRC.setup.view', 'PRC.rules.verify']),
    T('prc_screening_officer', 'PRC', 'Supplier Screening Officer', 'Decides possible matches between suppliers, their owners and the official sanctions and exclusion lists. Cannot register suppliers or buy.', ['PRC.view', 'PRC.vendors.view', 'PRC.screening.decide']),
    T('prc_screening_senior', 'PRC', 'Blocked Supplier Decision Maker', 'Decides what happens to open orders of a supplier confirmed on an official list. Never releases a payment.', ['PRC.view', 'PRC.vendors.view', 'PRC.po.view', 'PRC.screening.senior']),
    T('prc_conduct_reviewer', 'PRC', 'Supplier Conduct Reviewer', 'Reviews the answers and proof of high-risk suppliers on ethics, labour, safety and environment. Cannot register suppliers.', ['PRC.view', 'PRC.vendors.view', 'PRC.conduct.review']),
    T('prc_tender_publisher', 'PRC', 'Tender Publisher', 'Publishes open tenders that a buyer prepared. Cannot prepare or evaluate them.', ['PRC.view', 'PRC.quotes.view', 'PRC.tender.publish']),
    T('prc_complaint_officer', 'PRC', 'Complaints Officer', 'Decides supplier complaints about tenders, outside the purchase. Cannot buy, evaluate or approve orders.', ['PRC.view', 'PRC.quotes.view', 'PRC.complaint.decide']),
    T('prc_compliance_reader', 'PRC', 'Procurement Compliance Reader', 'Sees each requirement, the control that answers it and its live evidence. Changes nothing.', ['PRC.view', 'PRC.compliance.view']),
    T('prc_bank_verifier', 'PRC', 'Supplier Bank Verifier', 'Checks supplier bank details with the supplier through a known contact. Cannot register vendors or prepare payments.', ['PRC.view', 'PRC.vendors.view', 'PRC.vendors.bankverify']),
    T('prc_access_officer', 'PRC', 'Supplier Access Officer', 'Gives people of approved suppliers their sign-in to the supplier portal, suspends and removes it. Cannot approve an address that is not on the supplier record.', ['PRC.view', 'PRC.vendors.view', 'PRC.vendors.access']),
    T('prc_access_approver', 'PRC', 'Supplier Access Approver', 'Approves or refuses sign-in for a person whose address is not on the supplier record. Cannot ask for it.', ['PRC.view', 'PRC.vendors.view', 'PRC.vendors.access_approve']),
    T('prc_quote_verifier', 'PRC', 'Quotation Verifier', 'Compares quotation figures entered by a buyer with the supplier document. Cannot record quotations.', ['PRC.view', 'PRC.quotes.view', 'PRC.quotes.verify']),
    T('prc_bid_opener', 'PRC', 'Bid Opening Officer', 'Opens sealed prices together with other officers after closing. Cannot run or evaluate quotations.', ['PRC.view', 'PRC.quotes.view', 'PRC.quotes.open']),
    T('prc_budget_approver', 'PRC', 'Purchase Budget Approver', 'Approves budget for orders over or without budget at the chart-of-authority level of their job role.', ['PRC.view', 'PRC.budget.approve', 'PRC.approval.delegate']),
    T('prc_emergency_declarer', 'PRC', 'Emergency Purchase Officer', 'Declares an emergency before buying, within the ceiling and from approved suppliers. Cannot ratify.', ['PRC.view', 'PRC.emergency.declare']),
    T('prc_emergency_ratifier', 'PRC', 'Emergency Ratifier', 'Ratifies or refuses declared emergencies at the chart-of-authority level of their job role. Cannot declare.', ['PRC.view', 'PRC.emergency.ratify', 'PRC.approval.delegate']),
    T('prc_quality_inspector', 'PRC', 'Goods Quality Inspector', 'Inspects goods held in quarantine and accepts or refuses them. Cannot buy or receive.', ['PRC.view', 'PRC.inspect']),
    T('prc_unit_approver', 'PRC', 'Unit Conversion Approver', 'Approves new unit conversions asked for at receipt. Cannot receive.', ['PRC.view', 'PRC.unit.approve']),
    T('prc_return_officer', 'PRC', 'Supplier Return Officer', 'Asks to send goods back to the supplier. Cannot approve.', ['PRC.view', 'PRC.po.view', 'PRC.return.request']),
    T('prc_return_approver', 'PRC', 'Supplier Return Approver', 'Approves returns to suppliers at the chart-of-authority level of their job role; approval posts the return.', ['PRC.view', 'PRC.return.approve', 'PRC.approval.delegate']),
    T('prc_petty_requester', 'PRC', 'Petty Cash Requester', 'Asks for petty cash for small non-stock spending and hands in the receipts.', ['PRC.view', 'PRC.petty.request']),
    T('prc_petty_approver', 'PRC', 'Petty Cash Approver', 'Approves petty cash requests and top-ups at the chart-of-authority level of their job role.', ['PRC.view', 'PRC.petty.approve', 'PRC.approval.delegate']),
    T('prc_petty_custodian', 'PRC', 'Petty Cash Custodian', 'Holds a petty cash fund, gives approved cash and asks for top-ups. Cannot approve or check receipts.', ['PRC.view', 'PRC.petty.custody']),
    T('prc_petty_checker', 'PRC', 'Petty Cash Checker', 'Checks petty cash receipts and posts the expense. Cannot hold cash.', ['PRC.view', 'PRC.petty.check']),
    T('prc_copies_officer', 'PRC', 'Signed Copies Officer', 'Sees every signed copy that was printed, gives new access codes and withdraws copies. Prints only documents this person may already open.', ['PRC.view', 'PRC.copies.manage']),
    T('prc_petty_admin', 'PRC', 'Petty Cash Administrator', 'Creates petty cash funds and names their custodians. Cannot hold cash.', ['PRC.view', 'PRC.petty.setup']),
    T('fin_advance_approver', 'FIN', 'Supplier Advance Approver', 'Approves secured supplier advances at the chart-of-authority level of their job role. Cannot ask for or pay them.', ['FIN.view', 'FIN.ap.view', 'FIN.advance.approve', 'PRC.approval.delegate']),
    T('prc_terms_approver', 'PRC', 'Service Terms Approver', 'Approves, returns and ends rate cards, overtime rules and service levels agreed with suppliers. Cannot prepare them or place orders.', ['PRC.view', 'PRC.vendors.view', 'PRC.terms.approve']),
    T('prc_service_supervisor', 'PRC', 'Service Job Supervisor', 'Follows released service jobs: records arrival and completion, enters or confirms hours and closes jobs. Cannot release jobs, prepare orders or accept the service for payment.', ['PRC.view', 'PRC.service.time']),
    T('prc_vendor_sla', 'PRC', 'Service Terms Officer', 'Prepares rate cards, overtime rules and service levels with approved suppliers and records delivery terms. Cannot approve them or prepare orders.', ['PRC.view', 'PRC.vendors.view', 'PRC.vendors.sla']),
    T('prc_req_auditor', 'PRC', 'Requirements Auditor', 'Read-only view of every purchase requirement and the chart of authority.', ['PRC.view', 'PRC.req.viewall', 'PRC.setup.view']),
    T('saf_assessor', 'SAF', 'Risk Assessor', 'Assesses hazards, impacts and controls.', ['SAF.view', 'SAF.risk.view', 'SAF.risk.assess']),
    T('saf_verifier', 'SAF', 'Safety Risk Verifier', 'Independently verifies saved equipment task safety master data.', ['SAF.view', 'SAF.risk.view', 'SAF.risk.verify']),
    T('saf_matrix', 'SAF', 'Risk Matrix Owner', 'Configures the organization risk matrix. Must be given as a direct role.', ['SAF.view', 'SAF.risk.view', 'SAF.configure']),
    T('fin_funding_officer', 'FIN', 'Project Funding Officer', 'Keeps the rates and funding models for projects, prepares funding contracts and their payments. Never approves them.', ['FIN.view', 'FIN.funding.manage']),
    T('fin_funding_approver', 'FIN', 'Project Funding Approver', 'Approves funding contracts and payments at the finance chart-of-authority level of their job role; final approval posts them. Never prepares them.', ['FIN.view', 'FIN.funding.approve']),
    T('fin_gl_viewer', 'FIN', 'GL Account Viewer', 'Read-only view of the GL account master.', ['FIN.view', 'FIN.gl.view']),
    T('fin_viewer', 'FIN', 'Finance Viewer', 'Reads finance setup, calendar, chart, mapping, taxes, cost centers and the journal of their legal entities.', ['FIN.view', 'FIN.gl.view', 'FIN.journal.view']),
    T('fin_gl_officer', 'FIN', 'Chart of Accounts Officer', 'Proposes accounts to adopt from the MEMS GL master, and blocking or removing unused accounts. Cannot approve.', ['FIN.view', 'FIN.gl.view', 'FIN.gl.manage']),
    T('fin_gl_approver', 'FIN', 'Chart of Accounts Approver', 'Approves chart of accounts changes. Cannot propose them.', ['FIN.view', 'FIN.gl.view', 'FIN.gl.approve']),
    T('fin_setup_officer', 'FIN', 'Finance Setup Officer', 'Proposes calendar rules, the finance chart of authority, taxes and the go-live of a legal entity. Cannot approve.', ['FIN.view', 'FIN.setup.manage', 'FIN.tax.manage']),
    T('fin_setup_approver', 'FIN', 'Finance Setup Approver', 'Approves finance setup, taxes and legal entity status. Cannot propose them.', ['FIN.view', 'FIN.setup.approve', 'FIN.tax.approve']),
    T('fin_calendar_officer', 'FIN', 'Financial Calendar Officer', 'Adds financial years, proposes initialising them and opening periods. Cannot approve.', ['FIN.view', 'FIN.calendar.manage']),
    T('fin_calendar_approver', 'FIN', 'Financial Calendar Approver', 'Approves year initialisation and period opening. Cannot propose.', ['FIN.view', 'FIN.calendar.approve']),
    T('fin_mapping_officer', 'FIN', 'GL Mapping Officer', 'Proposes the account each system transaction posts to, the transactions each GL account takes and cost center finance settings. Cannot approve them or postings.', ['FIN.view', 'FIN.gl.view', 'FIN.mapping.manage', 'FIN.cc.manage', 'FIN.gltxn.manage']),
    T('fin_mapping_approver', 'FIN', 'GL Mapping Approver', 'Approves the account mapping, GL account transactions and cost center finance settings.', ['FIN.view', 'FIN.gl.view', 'FIN.mapping.approve', 'FIN.cc.approve', 'FIN.gltxn.approve']),
    T('fin_accountant', 'FIN', 'Accountant (Period-end)', 'Runs period-end: trial balance, reconciliation, reallocation and opening stock valuation; proposes close and lock. Cannot approve them.', ['FIN.view', 'FIN.gl.view', 'FIN.journal.view', 'FIN.close.run']),
    T('fin_controller', 'FIN', 'Financial Controller', 'Approves reconciliation adjustments, reallocations, opening stock valuation, period close and lock and the year-end close. Cannot run them.', ['FIN.view', 'FIN.gl.view', 'FIN.journal.view', 'FIN.close.approve', 'FIN.post.approve']),
    T('doc_author', 'DOC', 'Document Author', 'Registers controlled document drafts from standard templates at their locations, uploads the source files, assigns who signs them off, submits them for independent review, requests publication approval under the chart of authority and publishes the approved revision. Cannot review documents.', ['ADM.document_registry', 'ADM.document_publish']),
    T('doc_reviewer', 'DOC', 'Document Technical Reviewer', 'Independently reviews submitted documents at their locations and verifies, returns or rejects them with a reason. Never reviews a document they wrote.', ['ADM.document_registry', 'ADM.document_review']),
    T('doc_controller', 'DOC', 'Document Controller', 'Configures the organization document controls: enabled classes, review cycle and DOC sections. Does not write, review or publish documents through this role.', ['ADM.document_registry', 'ADM.document_config']),
    T('inv_replenishment_planner', 'INV', 'Replenishment Planner', 'Reviews replenishment for warehouse materials under the automated strategies chosen in Stock Control (RP01 Min-Max, RP02 Reorder Point, RP03 EOQ, RP04 Just-in-Time, RP06 MRP): verifies purchase requests (they then go to the manager for approval) or dismisses them, acknowledges signals to suppliers and owners, and runs planning on demand. Cannot acknowledge requirements or approve orders.', ['INV.view', 'INV.replenishment.view', 'INV.replenishment.run', 'INV.replenishment.verify', 'PRC.view']),
    T('inv_criticality_assessor', 'INV', 'Criticality Assessor', 'Assesses material criticality (consequence and supply-risk factors, movement) and submits the assessment. Cannot approve assessments or change the setup.', ['INV.view', 'INV.criticality.view', 'INV.criticality.assess']),
    T('inv_criticality_approver', 'INV', 'Criticality Approver', 'Approves or returns criticality assessments; approval sets the class, movement and, when the setup says so, the on-demand procurement strategy. Cannot assess or change the setup.', ['INV.view', 'INV.criticality.view', 'INV.criticality.approve']),
    T('adm_internal_auditor', 'ADM', 'Internal Auditor', 'Reads the audit trail, checks that it is untouched and sees purchases, orders and the compliance evidence. Cannot change or approve anything.', ['ADM.audit', 'PRC.view', 'PRC.setup.view', 'PRC.req.viewall', 'PRC.po.view', 'PRC.quotes.view', 'PRC.vendors.view', 'PRC.compliance.view', 'FIN.view', 'FIN.ap.view', 'INV.view', 'AST.view', 'MNT.view', 'PLN.view']),
    // The organization coordinator is a security role of a user. The other maturity roles are given by appointment inside the
    // module, at one site, cost center or assessment (maturityAccess.ts).
    T('mat_org_coordinator', 'MAT', 'Maturity Organization Coordinator', 'Sets the people rules, the assessment calendar and the KPIs, creates, adapts, adopts and removes programs and types of work for the organization, appoints site coordinators, and assigns the assessor and the moderator of each assessment when it is due. Give this role to a person under Users.', ['MAT.view','MAT.programs','MAT.appoint']),
    T('mat_site_coordinator', 'MAT', 'Maturity Site Coordinator', 'Configures the cost centers of a site, appoints champions, program owners and sponsors, and creates and starts assessments, and asks for another timing or KPI. Appointed by the organization coordinator for a site.', ['MAT.view','MAT.configure','MAT.actions','MAT.verify']),
    T('mat_program_champion', 'MAT', 'Maturity Program Champion', 'Leads one program in a section: follows its assessments, and creates and verifies its improvement actions. Appointed by the site coordinator.', ['MAT.view','MAT.actions','MAT.verify']),
    T('mat_section_assessee', 'MAT', 'Maturity Program Owner', 'Answers the criteria of a program in a cost center and adds the evidence. Appointed by the site coordinator.', ['MAT.view','MAT.respond']),
    T('mat_owner_team_member', 'MAT', 'Maturity Owner Team Member', 'Helps the program owner: proposes levels, proof and notes, and does actions. Nothing counts until the program owner confirms it. Asked by the program owner, and holds the role from the day the person accepts.', ['MAT.view','MAT.respond']),
    T('mat_period_assessor', 'MAT', 'Maturity Assessor', 'Scores and submits one assessment. Assigned when it is due, and ends when it is archived.', ['MAT.view','MAT.assess','MAT.actions']),
    T('mat_period_moderator', 'MAT', 'Maturity Moderator', 'Reviews one submitted assessment and closes or returns it. Assigned when it is due, and ends when it is archived.', ['MAT.view','MAT.moderate']),
    T('mat_assurance_reviewer', 'MAT', 'Maturity Assurance Reviewer', 'Scores a sample of closed assessments again without seeing the levels, to show whether assessors score alike. Changes no result. Named by the organization coordinator.', ['MAT.view','MAT.assure']),
    T('mat_program_sponsor', 'MAT', 'Maturity Program Sponsor', 'Follows the results and the overdue improvement actions of a site. Decides nothing.', ['MAT.view']),
    T('qlt_haccp_administrator', 'QLT', 'Food Safety Programme Administrator', 'Sets up the assessment programmes, cycles and targets. Cannot score or review.', ['QLT.haccp.view', 'QLT.haccp.configure']),
    T('qlt_haccp_assessor', 'QLT', 'Food Safety Assessor', 'Scores and submits assessments. Cannot review them.', ['QLT.haccp.view', 'QLT.haccp.assess']),
    T('qlt_haccp_reviewer', 'QLT', 'Food Safety Reviewer', 'Approves or returns submitted assessments. Cannot score them.', ['QLT.haccp.view', 'QLT.haccp.review']),
    T('mfg_master_data', 'MFG', 'Manufacturing Master Data Officer', 'Maintains products, resources and batch numbers. Cannot release BOMs or routings.', ['MFG.view', 'MFG.master.edit', 'MFG.sku.configure', 'MFG.batch.create']),
    T('mfg_process_engineer', 'MFG', 'Process Engineer', 'Prepares and submits BOMs, recipes and routings. Cannot release them.', ['MFG.view', 'MFG.bom.edit', 'MFG.bom.delete', 'MFG.bom.submit', 'MFG.routing.edit', 'MFG.routing.submit']),
    T('mfg_release_approver', 'MFG', 'BOM and Routing Approver', 'Releases or returns BOMs, recipes and routings. Cannot prepare them.', ['MFG.view', 'MFG.bom.approve', 'MFG.routing.approve']),
    T('hrm_performance_officer', 'HRM', 'Performance Officer', 'Prepares what job roles are assessed on, names assessors and starts assessments. Cannot approve a set-up.', ['HRM.shell.view', 'HRM.employee.site.read', 'HRM.performance.manage', 'HRM.capability.manage']),
    T('hrm_performance_approver', 'HRM', 'Performance Approver', 'Approves the assessment set-up of job roles prepared by someone else.', ['HRM.shell.view', 'HRM.performance.approve']),
    T('hrm_payroll_officer', 'HRM', 'Payroll Officer', 'Enters pay items and bank details. Cannot verify them or add employees.', ['HRM.shell.view', 'HRM.payroll.view', 'HRM.payroll.manage']),
    T('hrm_payroll_verifier', 'HRM', 'Payroll Verifier', 'Verifies pay items and bank details entered by someone else.', ['HRM.shell.view', 'HRM.payroll.view', 'HRM.payroll.verify']),
    T('pln_demand_planner', 'PLN', 'Demand Planner', 'Prepares the annual demand plan per SKU for the financial year (balance months when part-way), chooses the seasonality and forecast basis, runs the detailed SKU forecast, overrides periods with a reason and submits the demand plan. Cannot approve demand or S&OP plans.', ['PLN.view', 'MFG.view', 'PLN.demand.plan']),
    T('pln_demand_manager', 'PLN', 'Demand Manager', 'Independently reviews the consensus demand plan and approves it or returns it with a reason. Cannot prepare demand or approve S&OP plans built on it.', ['PLN.view', 'MFG.view', 'PLN.demand.approve']),
    T('pln_supply_planner', 'PLN', 'Supply / Master Planner', 'Runs BOM unitisation (minimal batches), multi-level MRP and rough-cut capacity on the approved demand and submits the supply plan to the Chart of Authority. Cannot approve or release plans.', ['PLN.view', 'MFG.view', 'INV.view', 'PLN.supply.plan']),
    T('pln_sop_approver', 'PLN', 'S&OP Approver', 'Approves or returns supply plans at their Chart of Authority level on the planned purchase value (executive S&OP). Cannot prepare, configure or release plans.', ['PLN.view', 'MFG.view', 'PLN.sop.approve']),
    T('pln_plan_releaser', 'PLN', 'Planning Releaser', 'Releases approved S&OP plans as the plan of record for MPS and MRP execution. Cannot approve plans.', ['PLN.view', 'MFG.view', 'PLN.mrp.release']),
    T('pln_requirements_planner', 'PLN', 'Requirements Planner', 'Prepares requirement sets of final-product SKUs (manual for now), submits them for firming, works back through the BOMs to the materials and submits the purchase requirements to the Chart of Authority. Cannot firm commercial requirements, approve the purchase or push it.', ['PLN.view', 'MFG.view', 'INV.view', 'PLN.commercial.plan']),
    T('pln_commercial_firming_approver', 'PLN', 'Commercial Firming Approver', 'Independently firms or returns the commercial requirements of final-product SKUs. Cannot prepare them or approve the purchase built on them.', ['PLN.view', 'MFG.view', 'PLN.commercial.firm']),
    T('pln_purchase_requirements_approver', 'PLN', 'Purchase Requirements Approver', 'Approves or returns the firmed purchase requirements at their Chart of Authority level on the purchase value. Cannot prepare, firm or push them.', ['PLN.view', 'MFG.view', 'PLN.requirements.approve']),
    T('pln_purchase_requirements_releaser', 'PLN', 'Purchase Requirements Releaser', 'Confirms the quantities of approved purchase requirements (changing them with a reason, never above the approved value) and pushes them to Procurement. Cannot approve them.', ['PLN.view', 'MFG.view', 'PLN.requirements.push']),
    T('pln_planning_admin', 'PLN', 'Planning Administrator', 'Maintains the planning setup: how the current period is planned, seasonality, forecast basis, unitisation tolerance and the capacity calendar. Cannot prepare or approve plans.', ['PLN.view', 'MFG.view', 'PLN.configure']),
    T('inv_forecast_planner', 'INV', 'Forecast Planner', 'Reviews demand forecasts, masks one-off movements with a reason, plans overhauls and peaks, proposes forecast minimum, maximum and reorder levels and switches materials between forecasting and manual levels. Cannot approve levels or change the setup.', ['INV.view', 'INV.forecast.view', 'INV.forecast.edit']),
    T('inv_forecast_approver', 'INV', 'Forecast Approver', 'Approves or returns proposed forecast levels at their Chart of Authority level. Cannot propose levels or change the setup.', ['INV.view', 'INV.forecast.view', 'INV.forecast.approve']),
    T('inv_forecast_admin', 'INV', 'Forecasting Administrator', 'Maintains the forecasting setup: whether levels come from the forecast or are manual, the minimum history, methods, service levels by criticality class, lead times and the reorder quantity rule. Cannot propose or approve levels.', ['INV.view', 'INV.forecast.view', 'INV.forecast.setup']),
    T('inv_stock_auditor', 'INV', 'Stock Auditor', 'Runs and reviews material audits: what has not been done, levels and strategy out of line, count adjustment patterns, and stock-holding risk and opportunity, with their trend. Cannot change materials.', ['INV.view', 'INV.audit.view', 'INV.criticality.view', 'INV.forecast.view']),
    T('inv_change_control_admin', 'INV', 'Inventory Change Control Administrator', 'Decides whether Stock Control, Replenishment and Procurement Information may be changed by hand, and the audit tolerance. Cannot change materials.', ['INV.view', 'INV.controls.setup']),
    T('inv_criticality_admin', 'INV', 'Criticality Administrator', 'Maintains the criticality setup: declared factors and weights, the high-consequence rule, movement thresholds, the cutoff cell and whether the procurement strategy follows the analysis. Cannot assess or approve.', ['INV.view', 'INV.criticality.view', 'INV.criticality.setup']),
    T('inv_replenishment_viewer', 'INV', 'Replenishment Viewer', 'Read-only view of replenishment requests, signals and the run log.', ['INV.view', 'INV.replenishment.view']),
    T('inv_transfer_requester', 'INV', 'Transfer Requester', 'Asks to move stock between warehouses. Cannot approve, send or decide on missing goods.', ['INV.view', 'INV.transfer.view', 'INV.transfer.request']),
    T('inv_transfer_approver', 'INV', 'Transfer Approver', 'Approves transfers and decides on goods that never arrived, at the chart-of-authority level of their job role. Cannot send or receive.', ['INV.view', 'INV.transfer.view', 'INV.transfer.approve']),
    T('inv_transfer_handler', 'INV', 'Transfer Handler', 'Sends approved transfers and counts what arrives. Nobody receives what they sent.', ['INV.view', 'INV.transfer.view', 'INV.transfer.dispatch', 'INV.transfer.receive']),
    T('inv_production_issuer', 'INV', 'Production Store Issuer', 'Issues material to released production orders and takes unused material back. Cannot record output.', ['INV.view', 'INV.production.issue', 'PLN.orders.view']),
    T('pln_order_planner', 'PLN', 'Production Order Planner', 'Prepares production orders from released recipes and plans. Cannot release them.', ['PLN.view', 'MFG.view', 'PLN.orders.view', 'PLN.orders.plan']),
    T('pln_order_releaser', 'PLN', 'Production Order Approver', 'Releases production orders and approves cost differences at the chart-of-authority level of their job role. Cannot prepare orders.', ['PLN.view', 'MFG.view', 'PLN.orders.view', 'PLN.orders.release']),
    T('pln_output_recorder', 'PLN', 'Production Output Recorder', 'Records good and rejected output with its batch number. Cannot issue material or close orders.', ['PLN.view', 'MFG.view', 'PLN.orders.view', 'PLN.orders.output']),
    T('pln_order_closer', 'PLN', 'Production Cost Controller', 'Closes production orders with their cost difference and corrects output recorded by others. Cannot record output.', ['PLN.view', 'MFG.view', 'PLN.orders.view', 'PLN.orders.close']),
    T('inv_issuer', 'INV', 'Stores Issuer', 'Issues stock from warehouses to cost centers and work orders. Cannot approve postings or verify counts.', ['INV.view', 'INV.issue', 'INV.warehouse.view', 'INV.bin.view']),
];

// A template can never carry a permission that is not real (never throws at load: it just drops the key).
for (const t of ROLE_TEMPLATES) t.permissions = t.permissions.filter((k) => ALL_BUILT_KEYS.has(k));

// ---------------------------------------------------------------------------
// Role documentation helpers
// ---------------------------------------------------------------------------

/** Short fingerprint of a permission list; documentation remembers it to show when the role has changed since review. */
export function permissionsDigest(perms: string[]): string {
    const s = [...new Set(perms)].sort().join('|');
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return `${(h >>> 0).toString(16)}:${new Set(perms).size}`;
}

export type DocStatus = 'missing' | 'outdated' | 'current';

export function docStatus(doc: Record<string, unknown> | undefined | null, perms: string[], today: string): DocStatus {
    if (!doc) return 'missing';
    if (String(doc.reviewedDigest ?? '') !== permissionsDigest(perms)) return 'outdated';
    const next = String(doc.nextReview ?? '');
    return next && next < today ? 'outdated' : 'current';
}

const LABELS: Map<string, string> = new Map([...ADM_PERMISSIONS, ...Object.values(BUILT_PERMISSIONS).flat()].map((x) => [x.key, x.label]));

/** Permission labels grouped by module, for reading. Unknown (leftover) keys are left out. */
export function groupLabels(perms: string[]): Array<{ module: string; items: string[] }> {
    if (perms.includes('*')) return [{ module: 'ALL', items: ['Every permission in the organization'] }];
    const groups = new Map<string, string[]>();
    for (const key of perms) {
        const label = LABELS.get(key);
        if (!label) continue;
        const module = key.startsWith('INV_ST_') ? 'INV' : key.split('.')[0];
        groups.set(module, [...(groups.get(module) ?? []), label]);
    }
    return [...groups.entries()].map(([module, items]) => ({ module, items }));
}

