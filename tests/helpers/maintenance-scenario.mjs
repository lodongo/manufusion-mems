import assert from 'node:assert/strict';
import { seed, snapshot, listDocs, dump } from './maintenance-fixture.ts';
import { writeFileSync } from 'node:fs';
import { maintenanceOperations } from '../../backend/maintenanceOperations.ts';
import { maintenanceRoutes } from '../../backend/maintenance.ts';
import {maintenanceMaterialCandidateRoutes} from '../../backend/maintenanceMaterialCandidates.ts';
import { procurementRoutes } from '../../backend/procurement.ts';
import { finOpsRoutes } from '../../backend/finOps.ts';
import { physicalOf } from '../../backend/finCore.ts';
import { MAINTENANCE_GATES } from '../../backend/maintenanceWorkflowConfig.ts';
import { PROCUREMENT_UNITS } from '../../backend/procurementUnits.ts';
import { maintenanceSourcingRoutes } from '../../backend/maintenanceSourcing.ts';
import { storesIssueVoucherRoutes } from '../../backend/storesIssueVouchers.ts';
import { maintenancePlanningRoutes } from '../../backend/maintenancePlanning.ts';
import { decideRequest } from '../../backend/finRoutes.ts';
import { taskSteps } from '../../src/shared/taskSteps.ts';

const org = 'maintenance_fixture',
    r = 'organizations/' + org;
const now = new Date().toISOString(),
    date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
seed(r, { status: 'active', modules: { MNT: true, INV: true, PRC: true, FIN: true }, currencyCode: 'KES' });
const nodes = [
    ['LE', 'legal_entity', 'root'],
    ['SITE', 'site', 'LE'],
    ['DEPT', 'department', 'SITE'],
    ['LINE_CC', 'cost_center', 'DEPT'],
    ['WAREHOUSE', 'cost_center', 'DEPT'],
    ['CONVEYOR', 'work_center', 'LINE_CC'],
    ['BEARINGS', 'assembly', 'CONVEYOR'],
    ['SENSORS', 'assembly', 'CONVEYOR'],
    ['GEARBOX', 'assembly', 'CONVEYOR'],
    ['OTHER_LINE', 'work_center', 'LINE_CC'],
    ['OTHER_ASSEMBLY', 'assembly', 'OTHER_LINE'],
];
for (const [id, level, parentId] of nodes)
    seed(r + '/structure/' + id, {
        code: id,
        name: id === 'CONVEYOR' ? 'Production Conveyor' : id,
        level,
        parentId,
        status: 'active',
        attributes: { ...(id === 'WAREHOUSE' ? { costType: 'INV' } : {}), ...(id === 'LE' ? { currencyCode: 'KES' } : {}) },
    });
seed(r + '/warehouses/WAREHOUSE', { name: 'Engineering Stores', materialCategoryCodes: ['MAT'] });
seed(r + '/assets/AST000001', {
    name: 'Production Conveyor',
    status: 'active',
    workCenterId: 'CONVEYOR',
    nodeId: 'CONVEYOR',
    siteId: 'SITE',
});
seed(r + '/assets/AST000002', {
    name: 'Other Line Equipment',
    status: 'active',
    workCenterId: 'OTHER_LINE',
    nodeId: 'OTHER_LINE',
    siteId: 'SITE',
});

seed(r + '/equipment_stored_energy/CONVEYOR', {
    initialized: true,
    items: [
        {
            id: 'electrical',
            energyCode: 'ELECTRIC',
            hazards: [
                {
                    code: 'SHOCK',
                    impacts: [
                        {
                            code: 'INJURY',
                            controls: ['LOTO'],
                            initialRisk: { score: 40, band: 'Moderate' },
                            residualRisk: { score: 2, band: 'Low' },
                        },
                    ],
                },
            ],
            notes: 'Isolate and prove dead',
        },
    ],
});
seed(r + '/equipment_stored_energy/OTHER_LINE', { initialized: true, items: [] });
for (const [key, code, label] of [
    ['hazardousEnergy', 'ELECTRIC', 'Electrical energy'],
    ['hazards', 'SHOCK', 'Electric shock'],
    ['impacts', 'INJURY', 'Personnel injury'],
    ['controlMeasures', 'LOTO', 'Lock, tag and prove zero energy'],
])
    seed('module_workspaces/SAF/metadata/' + key, { items: [{ code, label, active: true }] });
seed(r + '/activity_risk_assessments/UNSELECTED_HISTORY', { hazards: [{ code: 'HISTORICAL_UNSELECTED_HAZARD' }] });
const roles = {
    // Assessment entry stays open; independent approval is controlled by a configured role.
    'MNT.ASSESS.REVIEW': 'ASSESS_REVIEW',
    'MNT.WR.CONVERT': 'CONVERT',
    'MNT.TASK.VALIDATE': 'VALIDATE',
    'MNT.WO.PLAN': 'PLAN',
    'MNT.TASK.FEEDBACK': 'EXEC',
    'MNT.SPARES.RECONCILE': 'STORES',
    'MNT.SAFETY.SIGNOFF': 'SAFETY',
    'MNT.HANDOVER': 'OPS',
    'MNT.WO.TECHNICAL_CLOSE': 'TM',
};
seed(r + '/maintenance_workflow_settings/default', { version: 1, approverRoles: roles });
for (const role of new Set(Object.values(roles)))
    seed(r + '/positions/' + role, { code: role, title: role, parentCode: role === 'PLAN' ? 'TM' : '', operatingLevel: 'site' });
const people = {
    requester: ['REQUESTER_01', []],
    assessor: ['ASSESSOR_01', ['ASSESS', 'CONVERT']],
    validator: ['VALIDATOR_01', ['VALIDATE']],
    reviewer: ['REVIEWER_01', ['ASSESS_REVIEW']],
    planner: ['PLANNER_01', ['PLAN']],
    engineer: ['ENGINEER_01', ['ENG']],
    safety: ['SAFETY_01', ['SAFETY']],
    safety2: ['SAFETY_02', ['SAFETY']],
    tech: ['TECHNICIAN_01', ['EXEC']],
    stores: ['STORES_01', ['STORES']],
    ops: ['OPERATIONS_01', ['OPS']],
    manager: ['MANAGER_01', ['TM']],
};
for (const [key, [uid, rs]] of Object.entries(people))
    seed('users/' + uid, {
        orgId: org,
        status: 'active',
        role: 'org_super_admin',
        firstName: key,
        lastName: 'Fixture',
        email: key + '@example.test',
        assignments: rs.map((positionCode) => ({ positionCode, nodeId: 'SITE', type: 'primary', startsOn: '2020-01-01', endsOn: '' })),
    });
seed(r+'/maintenance_work_groups/TEAM', {code:'WG_0001',name:'Line team',siteId:'SITE',costCenterIds:['LINE_CC'],members:{'Maintenance Technician':[{uid:people.tech[0],positionCode:'EXEC'}]},version:1,status:'draft'});
const context = (who, body = {}) => {
    const uid = people[who][0];
    return {
        uid,
        orgId: org,
        role: 'org_super_admin',
        org: snapshot(r),
        me: snapshot('users/' + uid),
        permissions: ['MNT.*', 'INV.*', 'PRC.*', 'ADM.*'],
        directPermissions: ['MNT.*', 'INV.*', 'PRC.*', 'ADM.*'],
        grants: [],
        actor: { uid, email: who + '@example.test', role: 'org_super_admin', orgId: org },
        meta: { ip: 'test', userAgent: 'maintenance fixture' },
        body,
        query: {},
        claims: { email: who + '@example.test' },
    };
};
const op = (who, action, body = {}) => maintenanceOperations(context(who, { action, ...body }));
// Older scenario cases exercise the legacy WR lifecycle; the modern created →
// assigned review → three outcomes lifecycle is exercised separately below.
const route = async (routes, path, who, body) => {
    const handler = routes['POST ' + path]?.[0];
    assert.ok(handler, 'Missing handler ' + path);
    const result = await handler(context(who, body));
    if (routes === maintenanceRoutes && path === '/api/org/mnt/wr/create' && result.code) {
        const key = r + '/work_requests/' + result.code;
        const existing = snapshot(key).data;
        seed(key, { ...existing, status: 'submitted', reviewProcessVersion: 1, reviewerUid: '' });
    }
    return result;
};
function catalogue(kind, items) {
    const base = 'module_workspaces/' + (kind === 'gl_accounts' ? 'FIN' : 'PRC') + '/catalogs/' + kind;
    const sections = {
        categories: [{ code: kind === 'gl_accounts' ? 'GL' : 'MAT', name: 'Engineering' }],
        subcategories: [
            {
                code: kind === 'gl_accounts' ? 'EXP' : 'SPARES',
                name: 'Maintenance',
                categoryCode: kind === 'gl_accounts' ? 'GL' : 'MAT',
                classCode: 'GL',
            },
        ],
        families: [
            {
                code: kind === 'gl_accounts' ? 'MNT' : 'COMP',
                name: 'Technical',
                subcategoryCode: kind === 'gl_accounts' ? 'EXP' : 'SPARES',
                categoryCode: 'EXP',
            },
        ],
        items,
        attributes: [],
        attributeDomains: [],
        profiles: [],
    };
    seed(base, {
        status: 'active',
        loadedAt: now,
        sha256: kind,
        version: 'fixture-1',
        sections: Object.fromEntries(Object.keys(sections).map((k) => [k, 1])),
    });
    for (const [key, rows] of Object.entries(sections)) seed(base + '/parts/' + key + '_0', { json: JSON.stringify(rows) });
}
catalogue('materials', [
    {
        code: 'BEARING-CAT',
        name: 'Drive Bearing',
        categoryCode: 'MAT',
        subcategoryCode: 'SPARES',
        familyCode: 'COMP',
        attributes: [],
        requiredAttributes: [],
    },
    {
        code: 'SPECIAL-CAT',
        name: 'Special coupling',
        categoryCode: 'MAT',
        subcategoryCode: 'SPARES',
        familyCode: 'COMP',
        attributes: [],
        requiredAttributes: [],
    },
    {
        code: 'OIL-CAT',
        name: 'Gearbox Oil',
        categoryCode: 'MAT',
        subcategoryCode: 'SPARES',
        familyCode: 'COMP',
        attributes: [],
        requiredAttributes: [],
    },
]);
catalogue('services', [
    {
        code: 'GEARBOX-SVC',
        name: 'Gearbox specialist service',
        categoryCode: 'MAT',
        subcategoryCode: 'SPARES',
        familyCode: 'COMP',
        attributes: [],
        requiredAttributes: [],
    },
]);
catalogue('gl_accounts', [
    {
        code: '610000',
        name: 'Maintenance expense',
        classCode: 'GL',
        categoryCode: 'EXP',
        groupCode: 'MNT',
        accountType: 'expense',
        accountRole: 'MAINTENANCE',
        postingMode: 'manual',
        normalBalance: 'debit',
        usedInProcurement: true,
        usedInBudget: true,
    },
]);
for (const kind of ['material', 'service'])
    seed(r + '/procurement_setup/' + kind, {
        categories: [{ code: 'MAT', name: 'Engineering', subcategories: [{ code: 'SPARES', name: 'Maintenance' }] }],
    });
// Both the work-order cost center and the replenishment warehouse require explicit GL adoption.
for (const ccId of ['LINE_CC','WAREHOUSE']) seed(r+'/fin_cc/'+ccId,{leId:'LE',status:'open',glConfigured:true,allowedGl:['610000'],budgetGl:['610000'],version:1});
seed(r + '/fin_accounts/LE__610000', {
    leId: 'LE',
    code: '610000',
    name: 'Maintenance expense',
    statement: 'PL',
    status: 'active',
    postable: true,
});
seed(r + '/fin_entities/LE', { status: 'not_live', functionalCurrency: 'KES' });
seed(r + '/procurement_policy/default', { directToCostCenters: true });
const unit =
    PROCUREMENT_UNITS.find((u) => u.selectable && u.active && ['ea', 'pc', 'pcs'].includes(u.symbol.toLowerCase())) ||
    PROCUREMENT_UNITS.find((u) => u.selectable && u.active);
seed('module_workspaces/PRC/metadata/unitsOfMeasure', { items: [{ code: unit.code, active: true }] });
seed('module_workspaces/INV/metadata/materialClassifications', { items: [{ code: 'SPARE', active: true }] });
seed(r + '/workflow_registry/PRC-001', { enabled: true, steps: [{ mode: 'role', role: 'TM' }] });
for (const [id, number, name, qty] of [
    ['BEARING', 'MAT000001', 'Drive bearing', 10],
    ['SENSOR', 'MAT000002', 'Proximity sensor', 2],
    ['OIL', 'MAT000003', 'Gearbox oil', 5],
]) {
    seed(r + '/materials/' + id, {
        materialNumber: number,
        name,
        shortText: name,
        status: 'active',
        categoryCode: 'MAT',
        subcategoryCode: 'SPARES',
        familyCode: 'COMP',
        warehouseIds: ['WAREHOUSE'],
        uom: unit.code,
        baseUom: unit.symbol,
        materialCode: id === 'BEARING' ? 'BEARING-CAT' : id === 'OIL' ? 'OIL-CAT' : '',
    });
    seed(r + '/material_journal/OPEN_' + id, {
        materialId: id,
        warehouseId: 'WAREHOUSE',
        status: 'posted',
        reconciled: true,
        balancesDelta: { physicalStock: qty },
        postedAt: now,
    });
}
seed(r + '/vendors/VND000001', {
    status: 'approved', legalName: 'Gearbox Services Ltd', classCode: 'VCL-007', classLabel: 'Service contractor', brands: [],
    scopes: [{ kind: 'service', categoryCode: 'MAT', subcategoryCode: 'SPARES' }],
});
const setup = await route(maintenanceRoutes, '/api/org/mnt/setup', 'requester', {}),
    l = setup.lists;
const first = (groups) => groups.flatMap((g) => g.items)[0].code;
const finding = {
    confirm: true,
    assemblyId: 'BEARINGS',
    assetTag: 'AST000001',
    title: 'Service production conveyor',
    description: 'Conveyor bearings, sensors and gearbox require servicing.',
    sourceCode: first(l.sources),
    criticalityCode: l.criticality.at(-1).code,
    impactCodes: [first(l.impacts)],
};
const linkedPlace=await route(maintenanceRoutes,'/api/org/mnt/assembly','requester',{assemblyId:'BEARINGS',purpose:'wr'});
assert.equal(linkedPlace.defaultAssetTag,'AST000001');
assert.deepEqual(linkedPlace.assets.map(a=>a.tag),['AST000001'],'Do not offer other nearby assets');
await assert.rejects(
    ()=>route(maintenanceRoutes,'/api/org/mnt/wr/create','requester',{...finding,assetTag:'AST000002'}),
    /differs from the equipment link/,
);
const wr = await route(maintenanceRoutes, '/api/org/mnt/wr/create', 'requester', finding);
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: wr.code, action: 'start_review' });
const header = {
    technicalEvaluation: 'Bearings run hot, two sensors are damaged and the gearbox leaks: all verified on site.',
    natureCode: first(l.failureModes),
    severityCode: l.criticality[0].code,
    solutionCodes: [first(l.solutions)],
    maintenanceTypeCode: l.maintenanceTypes.find(x=>x.code==='MAI-006')?.code||l.maintenanceTypes[0].code,
};
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: wr.code, action: 'assess', ...header });
const risk = [
    {
        hazard: 'Stored energy',
        impact: 'Personnel injury',
        controls: 'Isolate supply, lock and prove zero energy before starting.; Verify the exclusion zone.',
        beforeRatings: { P: 2, S: 2, E: 2, A: 1 },
        afterRatings: { P: 1, S: 2, E: 1, A: 1 },
        permit: 'LOTO',
        responsiblePerson: 'Task technician',
    },
];
const task = (id, title, assemblyId, spares = [], services = []) => ({
    id,
    title,
    description: title,
    instructions: 'Follow OEM maintenance and torque instructions.',
    skills: 'Qualified mechanical / electrical technician',
    completionCriteria: 'Operational testing meets OEM acceptance requirements.',
    equipmentId: 'CONVEYOR',
    assemblyId,
    persons: 1,
    hours: 1,
    rate: 100,
    tools: 'Maintenance toolkit',
    spares,
    services,
    risk,
    dependencies: [],
    templateStatus: 'pending_validation',
});
const spare = (id, materialId, qty) => ({
    id,
    source: 'warehouse',
    description: materialId,
    materialId,
    warehouseId: 'WAREHOUSE',
    qty,
    uom: unit.code,
    unitCost: null,
});
const tasks = [
    task('bearings', 'Replace drive bearings', 'BEARINGS', [spare('bearing', 'BEARING', 2)]),
    task('sensors', 'Replace damaged sensors', 'SENSORS', [spare('sensor', 'SENSOR', 4)]),
    task(
        'gearbox',
        'Service gearbox',
        'GEARBOX',
        [spare('oil', 'OIL', 1)],
        [
            {
                id: 'rewind',
                description: 'Specialist gearbox service',
                categoryCode: 'MAT',
                subcategoryCode: 'SPARES',
                classCode: 'COMP',
                catalogCode: 'GEARBOX-SVC',
                attributes: {},
                proposedVendorIds: [],
                supplierCategory: 'VCL-007',
                executionDate: date,
                scope: 'Inspect gearbox, verify backlash and service seals.',
                deliverables: 'Inspection report and operational test results',
                qualifications: 'OEM certified gearbox technician',
                acceptanceCriteria: 'No leakage and vibration within OEM limits',
                quantity: 1,
            },
        ],
    ),
];
tasks[1].dependencies = ['bearings'];
tasks[2].dependencies = ['sensors'];
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: wr.code, action: 'save_task_assessment', tasks });
assert.equal((await listDocs(r + '/asset_task_templates')).length, 0, 'New tasks must not auto-approve');
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {code:wr.code,action:'convert',confirm:wr.code}),
    /convert|approval/,
);
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {code:wr.code,action:'review_assessment',note:'Attempt to self approve completed task assessment'}),
    /cannot approve|configured MNT\.ASSESS\.REVIEW organizational job role .*is required/,
);
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'reviewer', {
    code: wr.code, action: 'review_assessment', note: 'Independent check confirms all tasks, scope, risks and required resources.',
});
assert.equal(snapshot(r + '/work_requests/' + wr.code).data.assessmentReview.status, 'approved');
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: wr.code, action: 'convert', confirm: wr.code }),
    /scheduled start date/,
    'The planner must set the scheduled dates',
);
const wo = (await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: wr.code, action: 'convert', confirm: wr.code, scheduledStart: date, scheduledEnd: date }))
    .woCode;
assert.equal(snapshot(r + '/work_orders/' + wo).data.scheduledStart, date);
assert.ok(wo);
assert.equal(snapshot(r + '/work_orders/' + wo).data.assessmentTasks[1].spares[0].qty, 4);
await assert.rejects(() => op('planner', 'technical_close', { code: wo, note: 'Attempt premature closure' }), /no longer required/i);
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wo/action', 'manager', { code: wo, action: 'close', confirm: wo }),
    /task|Safety|handover|cannot close/i,
);
const poolRead=await op('planner','read',{code:wo});
assert.equal(poolRead.workGroup.code,'WG_0001');
assert.equal(poolRead.people.find(p=>p.id===people.tech[0]).inWorkGroup,true);
assert.equal(poolRead.people.find(p=>p.id===people.manager[0]).inWorkGroup,false);
const externalAllocation={code:wo,taskId:tasks[0].id,personnel:[people.manager[0]],toolsReady:true,competenciesConfirmed:true,note:'External employee deliberately requested for the task.'};
await assert.rejects(()=>op('planner','allocate',externalAllocation),/outside the work group/i);
await op('planner','allocate',{...externalAllocation,includeOutsideGroup:true});
assert.deepEqual(snapshot(r+'/work_orders/'+wo).data.taskPlanning[tasks[0].id].allocation.outsideGroupPersonnel,[people.manager[0]]);
for (const t of tasks)
    await op('planner', 'allocate', {
        code: wo,
        taskId: t.id,
        personnel: [people.tech[0]],
        toolsReady: true,
        competenciesConfirmed: true,
        note: 'Qualified assigned technician; all tools checked available.',
    });
for (const t of tasks) await op('planner', 'reserve', { code: wo, taskId: t.id, resourceId: t.spares[0].id });
await op('planner', 'reserve', { code: wo, taskId: 'bearings', resourceId: 'bearing' });
assert.equal((await physicalOf(org, 'WAREHOUSE', 'BEARING')).available, 8, 'Repeated reservation must not double allocate');
assert.equal((await physicalOf(org, 'WAREHOUSE', 'SENSOR')).available, 0);
await assert.rejects(() => op('planner', 'procure', { code: wo, taskId: 'sensors', resourceId: 'sensor', dateRequired: date, glCode: '610000' }), /Verify the cost center and GL account/);
const req = await op('planner', 'procure', { code: wo, taskId: 'sensors', resourceId: 'sensor', dateRequired: date, glCode: '610000', postingVerified: true });
assert.equal(snapshot(r + '/procurement_requirements/' + req.requirementId).data.status, 'pending_approval');
assert.equal(snapshot(r + '/procurement_requirements/' + req.requirementId).data.lines[0].quantity, 2);
// The existing procurement process supplies the shortage; posted receipt is read from the same stock journal.
seed(r+'/procurement_orders/PO_SENSOR_RECEIPT',{status:'full',lines:[{no:10,type:'material',requirementId:req.requirementId,quantity:2,receivedQty:2}],deliveries:[{status:'posted',lines:[{no:10,qty:2}]}]});
seed(r + '/material_journal/RECEIPT_SENSOR', {
    materialId: 'SENSOR',
    warehouseId: 'WAREHOUSE',
    status: 'posted',
    reconciled: true,
    balancesDelta: { physicalStock: 2 },
    postedAt: now,
});
await op('planner', 'reserve', { code: wo, taskId: 'sensors', resourceId: 'sensor' });
await assert.rejects(
    () => op('planner', 'procure', { code: wo, taskId: 'gearbox', resourceId: 'rewind', dateRequired: date, glCode: '610000', postingVerified: true }),
    /supplier category/,
    'A service requirement needs confirmed supplier sourcing',
);
await op('planner', 'service_sourcing', { code: wo, taskId: 'gearbox', resourceId: 'rewind', supplierCategory: 'VCL-007', preferredVendorId: 'VND000001' });
const svc = await op('planner', 'procure', { code: wo, taskId: 'gearbox', resourceId: 'rewind', dateRequired: date, glCode: '610000', postingVerified: true });
seed(r + '/procurement_orders/PO00000001-V1', {
    number: 'PO00000001-V1',
    status: 'open',
    vendorId: 'VENDOR',
    lines: [{ no: 10, type: 'service', requirementId: svc.requirementId, total: 1000 }],
});
await op('planner', 'secure_service', {
    code: wo,
    taskId: 'gearbox',
    resourceId: 'rewind',
    poId: 'PO00000001-V1',
    lineNo: 10,
    readyAt: date,
    note: 'Assessed service scope secured without technical changes.',
});
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wo/action', 'planner', { code: wo, action: 'release', confirm: wo }),
    /readiness checklist/,
    'Release by a second person is replaced by readiness confirmation and Chart of Authority cost approval',
);
await assert.rejects(() => op('planner', 'save_window', { equipmentId: 'CONVEYOR', date, startTime: '08:00', durationHours: 8, workOrderIds: [wo] }), /confirm readiness/);
await assert.rejects(() => op('planner', 'confirm_readiness', { code: wo }), /Not ready yet/);
await op('planner', 'lock_schedule', { code: wo, scheduledStart: date, scheduledEnd: date });
await assert.rejects(() => op('planner', 'review_risk', { code: wo, note: 'short' }), /Risk review notes/);
await op('planner', 'review_risk', { code: wo, note: 'Assessment hazards, LOTO and permits reviewed for every task.' });
await assert.rejects(() => op('planner', 'submit_cost', { code: wo, reason: 'Estimated cost for planned conveyor work.' }), /allowance/);
await assert.rejects(
    () => op('planner', 'submit_cost', { code: wo, allowance: 1000, reason: 'Estimated cost for planned conveyor work.' }),
    /No maintenance budget/,
);
const costReq = await op('planner', 'submit_cost', {
    code: wo, allowance: 1000, reason: 'Estimated cost for planned conveyor work.',
    justification: 'Production-critical conveyor work; the period budget is being set by finance.',
});
assert.match(costReq.requestId, /^FCR\d{8}$/);
await assert.rejects(() => op('planner', 'confirm_readiness', { code: wo }), /cost approved/i);
await assert.rejects(
    () => route(maintenancePlanningRoutes, '/api/org/mnt/cost/decide', 'planner', { id: costReq.requestId, decision: 'approve', acknowledge: true }),
    /submitted this request|planned this work order/,
    'The planner never approves their own estimate',
);
await route(maintenancePlanningRoutes, '/api/org/mnt/cost/decide', 'manager', { id: costReq.requestId, decision: 'approve', acknowledge: true, reason: 'Within the plan.' });
assert.equal(snapshot(r + '/work_orders/' + wo).data.costApproval.status, 'approved');
// Posting (cost center split and GL accounts) is verified before readiness can be confirmed.
await assert.rejects(() => op('planner', 'confirm_readiness', { code: wo }), /Posting verified/);
const postingView = (await op('planner', 'read', { code: wo })).postingPlanView;
assert.ok(postingView && postingView.costCenter.id, 'The planning read model carries the posting plan');
const sparesGl = postingView.spares.map((x) => ({ key: x.key, glCode: x.glCode }));
await assert.rejects(() => op('planner', 'verify_posting', { code: wo, split: [{ ccId: postingView.costCenter.id, pct: '100' }], spares: sparesGl }), /verified/);
await assert.rejects(() => op('planner', 'verify_posting', { code: wo, verified: true, split: [{ ccId: postingView.costCenter.id, pct: '99.999999' }], spares: sparesGl }), /5 decimal|100%/);
await assert.rejects(() => op('planner', 'verify_posting', { code: wo, verified: true, split: [{ ccId: postingView.costCenter.id, pct: '60' }], spares: sparesGl }), /100%/);
await op('planner', 'verify_posting', { code: wo, verified: true, split: [{ ccId: postingView.costCenter.id, pct: '100' }], spares: sparesGl });
assert.ok(snapshot(r + '/work_orders/' + wo).data.postingPlan.verifiedAt);
{
    const key=r+'/work_orders/'+wo, saved=snapshot(key).data;
    const readyPlan=await op('planner','read',{code:wo});
    assert.equal(readyPlan.windowReady,false);
    assert.equal(readyPlan.checklist.ready,true);
    const changed=structuredClone(saved);
    changed.taskPlanning.bearings.allocation.trainingRequirements=[{uid:people.tech[0],skillCode:'Example',label:'Precision fitting',supervisorUids:[]}];
    // A recorded gap without a coaching selection never blocks readiness; selected coaching still needs its coach.
    delete changed.taskPlanning.bearings.allocation.coachingSkillCodes;
    seed(key,changed);
    assert.equal((await op('planner','read',{code:wo})).checklist.ready,true);
    changed.taskPlanning.bearings.allocation.coachingSkillCodes=['Example'];
    seed(key,changed);
    const pending=await op('planner','read',{code:wo});
    assert.equal(pending.checklist.items.filter(i=>i.done).length,9);
    assert.equal(pending.checklist.blockers[0].key,'people');
    assert.equal(pending.checklist.blockers[0].taskId,'bearings');
    assert.match(pending.checklist.blockers[0].message,/Precision fitting/);
    await assert.rejects(()=>op('planner','confirm_readiness',{code:wo}),/qualified supervisor/i);
    seed(key,saved);
}
await op('planner', 'confirm_readiness', { code: wo });
assert.equal((await op('planner','read',{code:wo})).windowReady,true);
assert.equal(snapshot(r + '/work_orders/' + wo).data.status, 'released');
await assert.rejects(() => op('planner', 'save_window', { equipmentId: 'OTHER_LINE', date, startTime: '08:00', durationHours: 8, workOrderIds: [wo] }), /other equipment/);
await assert.rejects(() => op('planner', 'save_window', { equipmentId: 'CONVEYOR', date, startTime: '08:00', durationHours: 1, workOrderIds: [wo] }), /needs 3 h/);
const windowBody = { capacityOverrideReason:'Legacy fixture capacity has not been adopted; planner documents the warning.', title: 'Conveyor planned maintenance', equipmentId: 'CONVEYOR', date, startTime: '08:00', durationHours: 8, timeZone: 'UTC', workOrderIds: [wo] };
const win = await op('planner', 'save_window', windowBody),
    windowId = win.windowId;
assert.equal(snapshot(r + '/maintenance_windows/' + windowId).data.status, 'scheduled');
assert.equal(snapshot(r + '/maintenance_windows/' + windowId).data.end, date + 'T16:00:00.000Z');
assert.equal(snapshot(r + '/work_orders/' + wo).data.status, 'scheduled');
await assert.rejects(() => op('engineer', 'approve_engineering', { windowId, note: 'Old approval path.' }), /no longer need/);
await assert.rejects(() => op('planner', 'save_window', { ...windowBody, windowId, durationHours: 9 }), /reason/);
await op('planner', 'save_window', { ...windowBody, windowId, reason: 'Extend the window by one hour after production review.', durationHours: 9 });
assert.equal(snapshot(r + '/maintenance_windows/' + windowId).data.end, date + 'T17:00:00.000Z');
// Window workspace: read-only insight, governed Gantt settings and governed rescheduling.
{
    const insight = await op('planner', 'window_insight', { kind: 'execution', windowId });
    assert.equal(insight.days.length, 7);
    assert.deepEqual(insight.orders.map((o) => o.code), [wo]);
    assert.ok(insight.activities.length >= 1 && insight.activities.every((a) => typeof a.start === 'number' && a.windowId === windowId));
    assert.equal(insight.canReschedule, true);
    assert.equal(insight.settings.sequence, 'order');
    await assert.rejects(() => op('planner', 'window_gantt_settings', { kind: 'execution', windowId, settingsVersion: 4, settings: {} }), /reload the window/);
    const saved = await op('planner', 'window_gantt_settings', { kind: 'execution', windowId, settingsVersion: 0, settings: { personOverlap: 'serialize', lagMinutes: 15, criticalPeople: ['someone_else'] } });
    assert.equal(saved.settings.personOverlap, 'serialize');
    assert.deepEqual(saved.settings.criticalPeople, [], 'only people of the window can be registered as critical');
    assert.equal(snapshot(r + '/maintenance_windows/' + windowId).data.ganttSettingsVersion, 1);
    const first = [...insight.activities].sort((a, b) => a.start - b.start)[0];
    const later = new Date(first.start + 30 * 60000).toISOString();
    await assert.rejects(() => op('planner', 'window_reschedule', { windowId, reason: 'short', moves: [{ woCode: first.woCode, taskId: first.taskId, start: later }] }), /reason/);
    await assert.rejects(() => op('planner', 'window_reschedule', { windowId, reason: 'Production asked for a later start.', moves: [{ woCode: first.woCode, taskId: first.taskId, start: new Date(first.start + 7 * 60000).toISOString() }] }), /quarter hour/);
    await assert.rejects(() => op('planner', 'window_reschedule', { windowId, reason: 'Production asked for a later start.', moves: [{ woCode: first.woCode, taskId: 'not_here', start: later }] }), /only activities of this window/);
    const revision = snapshot(r + '/maintenance_windows/' + windowId).data.revision;
    await op('planner', 'window_reschedule', { windowId, reason: 'Production asked for a later start.', moves: [{ woCode: first.woCode, taskId: first.taskId, start: later }] });
    const moved = snapshot(r + '/maintenance_windows/' + windowId).data;
    assert.ok(moved.revision > revision);
    const slot = moved.schedule.tasks.find((t) => t.woCode === first.woCode && t.taskId === first.taskId);
    assert.equal(Date.parse(moved.start) + slot.start * 3600000, Date.parse(later), 'the moved activity starts at the planner time');
    assert.ok(Date.parse(moved.end) - Date.parse(moved.start) >= moved.schedule.duration * 3600000 - 1, 'the window covers the levelled plan');
}
await assert.rejects(() => op('tech', 'start_task', { code: wo, taskId: 'bearings' }), /prerequisites/);
for (const step of snapshot(r + '/maintenance_windows/' + windowId).data.safetySteps)
    await op('safety', 'safety_prerequisite', {
        windowId,
        stepId: step.id,
        note: 'Isolation verified, locks fitted, test for zero energy complete.',
    });
await assert.rejects(() => op('tech', 'start_task', { code: wo, taskId: 'sensors' }), /predecessor/);
const report = await op('planner', 'window_report', { windowId });
if (process.env.MEMS_UI_SNAPSHOT) writeFileSync(process.env.MEMS_UI_SNAPSHOT, JSON.stringify(dump()));
assert.equal(report.workOrders[0].tasks.length, 3);
assert.ok(!JSON.stringify(report).includes('HISTORICAL_UNSELECTED_HAZARD'));
seed(r+'/positions/ENG',{title:'Engineer',status:'active'});
const policyRoute='/api/org/mnt/setup/execution-policy';
const config=(expectedVersion,planRole,mitigationRole,approvalEnabled=true)=>route(maintenanceRoutes,policyRoute,'planner',
    {save:true,reason:'Review site execution approval roles',planRole,mitigationRole,approvalEnabled,expectedVersion});
const readChecks=async taskId=>(await op('tech','read',{code:wo})).startChecks[taskId];
assert.equal((await readChecks('bearings')).requiresApproval,true);
await assert.rejects(()=>config(0,'missing','SAFETY'),/active security position/);
const firstGate=await readChecks('bearings');
assert.equal(firstGate.canApprove,true);
await op('tech','approve_task_plan',{code:wo,taskId:'bearings',signature:firstGate.signature,confirmed:true});
assert.equal((await readChecks('bearings')).canVerify,true);
await config(0,'ENG','SAFETY');
await assert.rejects(()=>config(0,'',''),/changed/);
await assert.rejects(()=>op('engineer','approve_task_plan',{code:wo,taskId:'bearings',signature:firstGate.signature,confirmed:true}),/changed/);
for (const [index, t] of tasks.entries()) {
    const input={code:wo,taskId:t.id,confirmed:true};
    const override=(action,body)=>maintenanceOperations({...context('tech',{action,...body}),testMode:true,bypassed:[]});
    if(index===2)await config(1,'','',false);
    const gate=await readChecks(t.id);
    assert.equal(gate.canStart,false,JSON.stringify(gate));
    const request={...input,signature:gate.signature};
    if(index===0){
        const wrongSite=context('engineer',{action:'approve_task_plan',...request});
        wrongSite.me={...wrongSite.me,data:{...wrongSite.me.data,assignments:[{positionCode:'ENG',nodeId:'OTHER_SITE'}]}};
        await assert.rejects(()=>maintenanceOperations(wrongSite),/assigned approval role/);
        const other=context('tech',{action:'approve_task_plan',...request});
        await assert.rejects(()=>maintenanceOperations({...other,testMode:true,role:'org_user'}),/assigned approval role/);
    }
    if(index<2){
        await assert.rejects(()=>op('tech','start_task',input),/approval is required/);
        await assert.rejects(()=>op('tech','approve_task_plan',request),/assigned approval role/);
        if(index===1)await override('approve_task_plan',request);
        else await op('engineer','approve_task_plan',request);
    }
    const sign={...request,checked:gate.items.map(i=>i.id)};
    assert.ok(sign.checked.length>=2);
    if(index===1){
        await assert.rejects(()=>override('start_task',input),/Verify every/);
        await assert.rejects(()=>override('verify_task_mitigations',{...sign,checked:[]}),/individually/);
        await override('verify_task_mitigations',sign);
        assert.equal((await readChecks(t.id)).canStart,false);
        await override('start_task',input);
    }else{
        await assert.rejects(()=>op('tech','start_task',input),/Verify every/);
        if(index===0)await assert.rejects(()=>op('engineer','verify_task_mitigations',sign),/assigned approval role/);
        await assert.rejects(()=>op('safety','verify_task_mitigations',{...sign,checked:sign.checked.map(()=>sign.checked[0])}),/individually/);
        await op(index===0?'safety':'tech','verify_task_mitigations',sign);
        assert.equal((await readChecks(t.id)).canStart,true);
        await op('tech', 'start_task', { code: wo, taskId: t.id });
    }
    if (index === 0)
        await assert.rejects(
            () =>
                op('planner', 'map_line', {
                    equipmentId: 'CONVEYOR',
                    lineId: 'LINE_CC',
                    note: 'Attempt to change a line association during execution.',
                }),
            /Complete active maintenance/,
        );
    const s = t.spares[0];
    let issue;
    if (index === 0) {
        // Stores Issue Voucher: the planner raises it from the task reservation, stores issues against it.
        const before = await route(storesIssueVoucherRoutes, '/api/org/mnt/siv/for-wo', 'planner', { code: wo });
        assert.equal(before.canRaise, true);
        const line = before.available.find((l) => l.taskId === t.id && l.materialId === s.materialId);
        assert.ok(line, 'reserved line is offered on a stores issue voucher');
        await assert.rejects(
            () => route(storesIssueVoucherRoutes, '/api/org/mnt/siv/create', 'planner', { code: wo, requiredDate: date, receivedBy: people.tech[0], lines: [{ reservationId: line.reservationId, qty: line.qty + 1 }], confirm: true }),
            /request between/,
        );
        // The planner confirms the posting: work order cost center, expense GL account per line and amount.
        const preview = await route(storesIssueVoucherRoutes, '/api/org/mnt/siv/posting-preview', 'planner', { code: wo, lines: [{ reservationId: line.reservationId, qty: line.qty }] });
        assert.equal(preview.costCenter.id, snapshot(r + '/work_orders/' + wo).data.costCenterId, 'the posting goes to the work order cost center');
        assert.equal(preview.lines.length, 1);
        const posting = { costCenterId: preview.costCenter.id, total: preview.total, lines: preview.lines.map((l) => ({ key: l.key, expenseGlCode: l.expenseGlCode })) };
        await assert.rejects(() => route(storesIssueVoucherRoutes, '/api/org/mnt/siv/create', 'planner', { code: wo, requiredDate: date, receivedBy: people.tech[0], confirm: true, lines: [{ reservationId: line.reservationId, qty: line.qty }] }), /Confirm the cost center, GL account and amount/);
        await assert.rejects(() => route(storesIssueVoucherRoutes, '/api/org/mnt/siv/create', 'planner', { code: wo, requiredDate: date, receivedBy: people.tech[0], confirm: true, posting: { ...posting, costCenterId: 'OTHER_CC' }, lines: [{ reservationId: line.reservationId, qty: line.qty }] }), /The cost center is now/);
        await assert.rejects(() => route(storesIssueVoucherRoutes, '/api/org/mnt/siv/create', 'planner', { code: wo, requiredDate: date, receivedBy: people.tech[0], confirm: true, posting: { ...posting, total: posting.total + 5 }, lines: [{ reservationId: line.reservationId, qty: line.qty }] }), /The amount is now/);
        // The cost center (never the GL account) can be split by percentage, to 5 decimals, summing to exactly 100%.
        const other = preview.costCenters.find((c) => c.id !== preview.costCenter.id);
        assert.ok(other, 'another open cost center of the same legal entity is offered for a split');
        const raise = (split) => route(storesIssueVoucherRoutes, '/api/org/mnt/siv/create', 'planner', { code: wo, requiredDate: date, receivedBy: people.tech[0], note: 'Bearing task spares', confirm: true, posting, split, lines: [{ reservationId: line.reservationId, qty: line.qty }] });
        await assert.rejects(() => raise([{ ccId: preview.costCenter.id, pct: '60.12345' }, { ccId: other.id, pct: '39.87654' }]), /100%/);
        await assert.rejects(() => raise([{ ccId: preview.costCenter.id, pct: '60.123456' }, { ccId: other.id, pct: '39.876544' }]), /5 decimal/);
        await assert.rejects(() => raise([{ ccId: preview.costCenter.id, pct: '60' }, { ccId: 'NOT_A_CC', pct: '40' }]), /cost center/i);
        const made = await raise([{ ccId: preview.costCenter.id, pct: '60.12345' }, { ccId: other.id, pct: '39.87655' }]);
        const raised = snapshot(r + '/stores_issue_vouchers/' + made.ids[0]).data;
        assert.deepEqual(raised.posting.split.map((x) => [x.ccId, x.pct]), [[preview.costCenter.id, 60.12345], [other.id, 39.87655]]);
        assert.equal(raised.posting.costCenterId, posting.costCenterId);assert.equal(raised.posting.confirmedBy, people.planner[0]);assert.equal(raised.posting.total, preview.total);
        assert.equal(made.ids.length, 1);
        assert.match(made.ids[0], /^SIV\d{8}$/);
        const offered = await route(storesIssueVoucherRoutes, '/api/org/mnt/siv/for-wo', 'planner', { code: wo });
        assert.ok(!offered.available.some((l) => l.reservationId === line.reservationId), 'a line on an open voucher is not offered again');
        const queue = await route(storesIssueVoucherRoutes, '/api/org/mnt/siv/list', 'stores', { view: 'open' });
        assert.ok(queue.rows.some((v) => v.id === made.ids[0] && v.canIssue));
        const voucher = await route(storesIssueVoucherRoutes, '/api/org/mnt/siv/get', 'stores', { id: made.ids[0] });
        assert.equal(voucher.can.issue, true);
        // Maker-checker: the person collecting cannot issue to themselves.
        await assert.rejects(
            () => route(storesIssueVoucherRoutes, '/api/org/mnt/siv/issue', 'tech', { id: voucher.id, expectedVersion: voucher.version, acknowledge: true, lines: [{ no: voucher.lines[0].no, qty: voucher.lines[0].qty }] }),
            /cannot be you/i,
        );
        await assert.rejects(
            () => route(storesIssueVoucherRoutes, '/api/org/mnt/siv/issue', 'stores', { id: voucher.id, expectedVersion: voucher.version, acknowledge: true, lines: [{ no: voucher.lines[0].no, qty: voucher.lines[0].qty + 1 }] }),
            /still to be issued/,
        );
        const issued = await route(storesIssueVoucherRoutes, '/api/org/mnt/siv/issue', 'stores', {
            id: voucher.id, expectedVersion: voucher.version, acknowledge: true, lines: [{ no: voucher.lines[0].no, qty: voucher.lines[0].qty }],
        });
        assert.equal(issued.status, 'issued');
        assert.match(issued.goodsIssues[0], /^GI\d{8}$/);
        await assert.rejects(
            () => route(storesIssueVoucherRoutes, '/api/org/mnt/siv/issue', 'stores', { id: voucher.id, expectedVersion: voucher.version, acknowledge: true, lines: [{ no: voucher.lines[0].no, qty: 1 }] }),
            /changed/,
        );
        issue = { id: issued.goodsIssues[0] };
        const gi = snapshot(r + '/goods_issues/' + issue.id);
        assert.equal(gi.data.ref, voucher.id + '-1');
        assert.equal(gi.data.ccSplit?.length, 2, 'the goods issue records the confirmed cost center split');
        assert.equal(gi.data.receivedBy, people.tech[0]);
    } else {
        issue = await route(finOpsRoutes, '/api/org/inv/issue/post', 'stores', {
            warehouseId: 'WAREHOUSE',
            workOrderId: wo,
            taskId: t.id,
            receivedBy: people.tech[0],
            ref: 'TASK_ISSUE_' + t.id,
            lines: [{ materialId: s.materialId, qty: s.qty }],
            acknowledge: true,
        });
        const again = await route(finOpsRoutes, '/api/org/inv/issue/post', 'stores', {
            warehouseId: 'WAREHOUSE',
            workOrderId: wo,
            taskId: t.id,
            receivedBy: people.tech[0],
            ref: 'TASK_ISSUE_' + t.id,
            lines: [{ materialId: s.materialId, qty: s.qty }],
            acknowledge: true,
        });
        assert.equal(again.id, issue.id);
    }
    const additional =
        t.id === 'gearbox'
            ? await route(finOpsRoutes, '/api/org/inv/issue/post', 'stores', {
                  warehouseId: 'WAREHOUSE',
                  workOrderId: wo,
                  taskId: t.id,
                  receivedBy: people.tech[0],
                  ref: 'ADDITIONAL_GEARBOX_OIL',
                  lines: [{ materialId: 'OIL', qty: 0.5 }],
                  acknowledge: true,
              })
            : null;
    // Each step is ticked complete personally by the execution team with the time it took, before completion.
    {
        const order = snapshot(r + '/work_orders/' + wo).data, task = (order.assessmentTasks || []).find((x) => x.id === t.id) || t, steps = taskSteps(task);
        assert.equal(order.taskExecution[t.id].stepChecksRequired, steps.length > 0, 'Step checks are required for digital execution with steps');
        if (steps.length) {
            await assert.rejects(() => op('tech', 'complete_task', { code: wo, taskId: t.id, feedback: { workPerformed: 'Done.' } }), /Every step must be checked complete/);
            await assert.rejects(() => op('tech', 'task_step_check', { code: wo, taskId: t.id, step: steps.length, minutes: 1 }), /Select a step/);
            await assert.rejects(() => op('tech', 'task_step_check', { code: wo, taskId: t.id, step: 0, minutes: 0 }), /whole minutes/);
            await assert.rejects(() => op('tech', 'task_step_check', { code: wo, taskId: t.id, step: 0, minutes: 600 }), /cannot exceed the time since the task started/);
            await assert.rejects(() => op('tech', 'task_step_check', { code: wo, taskId: t.id, step: 0, stepTitle: 'Something else', minutes: 1 }), /steps have changed/);
            await assert.rejects(() => op('manager', 'task_step_check', { code: wo, taskId: t.id, step: 0, minutes: 1 }), /execution team|MNT\.TASK\.FEEDBACK|execute/i);
            for (const [i, title] of steps.entries()) await op('tech', 'task_step_check', { code: wo, taskId: t.id, step: i, stepTitle: title, minutes: 1 });
            assert.equal((await op('tech', 'task_step_check', { code: wo, taskId: t.id, step: 0, minutes: 1 })).reused, true, 'A repeated tick is idempotent');
            await op('tech', 'task_step_check', { code: wo, taskId: t.id, step: 0, done: false });
            assert.equal(snapshot(r + '/work_orders/' + wo).data.taskExecution[t.id].stepChecks['0'], undefined, 'Unticked by the person who ticked it');
            await op('tech', 'task_step_check', { code: wo, taskId: t.id, step: 0, stepTitle: steps[0], minutes: 1 });
            const checks = snapshot(r + '/work_orders/' + wo).data.taskExecution[t.id].stepChecks;
            assert.deepEqual(Object.keys(checks).sort(), steps.map((_, i) => String(i)).sort());
            assert.ok(Object.values(checks).every((c) => c.by === people.tech[0] && c.minutes === 1 && c.done === true), 'Each tick names the person and the time taken');
            assert.ok((snapshot(r + '/work_orders/' + wo).data.history || []).some((h) => /task\.step_unchecked/.test(JSON.stringify(h))), 'Ticks and unticks are audited');
        }
    }
    const feedback = {
        workPerformed: 'Completed assessed maintenance work.',
        findings: 'Components inspected and defects corrected.',
        results: 'Operational verification passed.',
        remarks: 'Ready for safety and operations review.',
        outstandingDefects: 'None',
        followUp: 'None',
        actualHours: 1,
        services: [],
    };
    if (t.services.length) {
        await assert.rejects(() => op('tech', 'complete_task', { code: wo, taskId: t.id, feedback }), /service/i);
        feedback.services = [
            {
                id: 'rewind',
                provider: 'Approved service provider',
                scopeDelivered: 'Gearbox inspection, backlash check and seal service complete.',
                results: 'All OEM measurements within specification.',
                acceptance: 'Service inspected and accepted with no leakage.',
                completedAt: date + 'T11:00',
                accepted: true,
                outstandingIssues: 'None',
            },
        ];
    }
    if(t.services.length){
        await assert.rejects(()=>op('tech','complete_task',{code:wo,taskId:t.id,feedback}),/attach the service report/i);
        const path=r+'/work_orders/'+wo,record=snapshot(path).data;
        seed(path,{...record,serviceReports:{[t.id]:{rewind:{path:r+'/mnt/service_reports/'+wo+'/'+t.id+'/rewind/test.pdf',filename:'test.pdf',by:people.tech[0],at:now}}}});
    }
    await op('tech', 'complete_task', { code: wo, taskId: t.id, feedback });
    const actual = t.id === 'sensors' ? 3 : s.qty,
        returned = s.qty - actual;
    await op('tech', 'confirm_consumption', {
        code: wo,
        taskId: t.id,
        consumption: [
            {
                issueLineId: issue.id + '_1',
                spareId: s.id,
                consumed: actual,
                returned,
                installed: t.id !== 'gearbox',
                remarks: 'Actual task consumption counted and confirmed.',
            },
            ...(additional
                ? [
                      {
                          issueLineId: additional.id + '_1',
                          spareId: '',
                          consumed: 0.5,
                          returned: 0,
                          installed: false,
                          remarks: 'Additional gearbox oil recorded as actual consumable use.',
                      },
                  ]
                : []),
        ],
        dispositions: [],
    });
    await op('stores', 'reconcile_task', { code: wo, taskId: t.id });
    await op('stores', 'reconcile_task', { code: wo, taskId: t.id });
}
assert.equal((await physicalOf(org, 'WAREHOUSE', 'SENSOR')).physical, 1, 'Only three sensors consumed; one returned');
const boms = await listDocs(r + '/boms');
assert.equal(boms.length, 2);
assert.ok(boms.find((b) => b.data.assemblyId === 'SENSORS').data.lines.some((l) => l.materialId === 'SENSOR' && l.quantity === 3));
assert.ok(!boms.some((b) => b.data.assemblyId === 'GEARBOX'));
await assert.rejects(
    () =>
        op('ops', 'handover', {
            code: wo,
            accepted: true,
            ready: true,
            receivingParty: people.ops[0],
            functionalChecks: 'All checks passed',
            condition: 'Good condition',
            restrictions: 'None',
        }),
    /no longer/i,
);
await assert.rejects(() => op('safety', 'safety_signoff', { code: wo, note: 'Safety verification completed' }), /explicit/);
const servicePoPath=r+'/procurement_orders/PO00000001-V1';
await assert.rejects(()=>op('safety','safety_signoff',{code:wo,declaration:'none',noIncidentsConfirmed:true,note:'Safety review complete.'}),/service acceptance/i);
seed(servicePoPath,{...snapshot(servicePoPath).data,receipts:[{status:'accepted'}]});
const closureTimes={actualStartAt:new Date(Date.now()-3600000).toISOString(),actualEndAt:new Date(Date.now()-1000).toISOString(),machineStopAt:new Date(Date.now()-3600000).toISOString(),machineStartAt:new Date(Date.now()-1000).toISOString()};
await op('manager','record_closure_feedback',{code:wo,feedback:{reason:'Completed assessed maintenance scope.',...closureTimes}});
// Gantt drill-down: role-authorized closure verification (never by a performer) and a break-in job booked from the window.
{
    const order = () => snapshot(r + '/work_orders/' + wo).data, tid = order().assessmentTasks[0].id;
    const workflowPath = r + '/maintenance_workflow_settings/default', workflowBefore = snapshot(workflowPath).data;
    await assert.rejects(() => op('manager', 'task_closure_verify', { code: wo, taskId: tid, verified: true }), /Configure MNT\.WO\.CLOSE_APPROVAL/, 'Verification needs the configured technical closure approver role');
    seed(workflowPath, { ...workflowBefore, approverRoles: { ...workflowBefore.approverRoles, 'MNT.WO.CLOSE_APPROVAL': 'TM' } });
    await assert.rejects(() => op('tech', 'task_closure_verify', { code: wo, taskId: tid, verified: true }), (e) => e.status === 403 || /role|authori[sz]|position/i.test(e.message), 'Only the technical closure approver role verifies closure');
    // Independence: an approver who performed the task cannot verify it.
    const plain = order();
    seed(r + '/work_orders/' + wo, { ...plain, taskExecution: { ...plain.taskExecution, [tid]: { ...plain.taskExecution[tid], performers: [...plain.taskExecution[tid].performers, people.manager[0]] } } });
    await assert.rejects(() => op('manager', 'task_closure_verify', { code: wo, taskId: tid, verified: true }), /performed this task/);
    seed(r + '/work_orders/' + wo, plain);
    assert.ok((order().taskExecution[tid].performers || []).includes(people.tech[0]), 'The technician performed the first task');
    await op('manager', 'task_closure_verify', { code: wo, taskId: tid, verified: true, note: 'Checked on site.' });
    assert.equal(order().taskVerification[tid].by, people.manager[0]);
    assert.equal((await op('manager', 'task_closure_verify', { code: wo, taskId: tid, verified: true })).reused, true, 'A repeated tick is idempotent');
    await assert.rejects(() => op('manager', 'task_closure_verify', { code: wo, taskId: tid, verified: false }), /10 characters/);
    await op('manager', 'task_closure_verify', { code: wo, taskId: tid, verified: false, note: 'Guard bolts found loose on re-check.' });
    assert.equal(order().taskVerification[tid], undefined, 'Withdrawn verification is removed (history keeps the audit)');
    await op('manager', 'task_closure_verify', { code: wo, taskId: tid, verified: true, note: 'Bolts re-torqued and re-checked.' });
    assert.ok((order().history || []).some((h) => /task\.closure_verification_withdrawn/.test(JSON.stringify(h))), 'Withdrawal is audited');
    const breakIn = { title: 'Re-seat loose guard bolts', workDone: 'Re-seated and torqued the loose guard bolts found during the window.', failureModeCode: first(l.failureModes), causeCode: first(l.rootCauses), solutionCodes: [first(l.solutions)], labour: [{ uid: people.tech[0], minutes: 20 }], spares: [] };
    await assert.rejects(() => op('tech', 'book_break_in', { code: wo, taskId: tid, bookingKey: 'x', breakIn }), /Booking reference/);
    await assert.rejects(() => op('manager', 'book_break_in', { code: wo, taskId: tid, bookingKey: 'window-key-0001', breakIn }), /own time|MNT\.TASK\.FEEDBACK|execute/i);
    const booked = await op('tech', 'book_break_in', { code: wo, taskId: tid, bookingKey: 'window-key-0001', breakIn });
    assert.match(booked.code, new RegExp('^' + wo + '_\\d+$'), 'The Gantt break-in is an executed sub-order');
    assert.equal((await op('tech', 'book_break_in', { code: wo, taskId: tid, bookingKey: 'window-key-0001', breakIn })).code, booked.code, 'A retried booking never books twice');
    const child = snapshot(r + '/work_orders/' + booked.code).data;
    assert.equal(child.origin, 'executed_break_in'); assert.equal(child.bookingKey, 'window:window-key-0001'); assert.equal(child.parentWoCode, wo);
    assert.equal(child.executionMode, 'executed_break_in');
    seed(workflowPath, workflowBefore);
}
const beforeNoIncident = snapshot(r + '/work_orders/' + wo);
await op('safety', 'safety_signoff', {
    code: wo,
    declaration: 'none',
    noIncidentsConfirmed: true,
    note: 'All reconciled tasks reviewed; explicitly no incidents or near misses.',
});
assert.equal(snapshot(r + '/work_orders/' + wo).data.safetySignoff.noIncidentsConfirmed, true);
// Restore this fixture checkpoint to exercise the alternative reported-incident branch.
seed(r + '/work_orders/' + wo, beforeNoIncident.data);
const incident = await op('safety', 'report_incident', {
    code: wo,
    classification: 'Near miss',
    narrative: 'A tool was dropped inside the controlled work zone; nobody injured.',
    occurredAt: now,
    immediateControls: 'Stopped work, contained area and secured all tools.',
    followUp: 'Review tool tethering controls before release.',
});
await assert.rejects(
    () =>
        op('safety', 'clear_incident', {
            code: wo,
            incidentId: incident.incidentId,
            note: 'Containment verified and safety clearance granted.',
        }),
    /independent/,
);
await op('safety2', 'clear_incident', {
    code: wo,
    incidentId: incident.incidentId,
    note: 'Containment verified and safety clearance granted.',
});
await op('safety2', 'safety_signoff', {
    code: wo,
    declaration: 'reported',
    incidentId: incident.incidentId,
    classification: 'Near miss',
    narrative: 'Tool dropped; no injury, controlled and cleared.',
    occurredAt: now,
    immediateControls: 'Area contained and tools tethered.',
    clearanceConfirmed: true,
    note: 'All task results, returns and incident controls reviewed.',
});
assert.equal(snapshot(r + '/work_orders/' + wo).data.status, 'closed');
assert.equal(snapshot(r + '/work_orders/' + wo).data.safetySignoff.by, people.safety2[0]);
// Financial settlement at closure: internal labour is journalled to the work order cost center (or the reason recorded).
{
    const closed = snapshot(r + '/work_orders/' + wo).data, settlement = closed.financialSettlement;
    assert.ok(settlement && ['posted', 'not_posted', 'nothing'].includes(settlement.status), 'Closure records the financial settlement');
    if (settlement.status === 'not_posted') assert.ok(settlement.labour.reason.length > 0, 'An unposted settlement names the reason for Finance');
    if (settlement.status === 'posted') assert.match(settlement.labour.journalId, /\S/);
    assert.equal(typeof settlement.materials.amount, 'number');
    const view = await op('planner', 'read', { code: wo });
    const path = view.maintenancePath;
    assert.ok(path && path.stages.length === 12, 'The work order shows the 12-stage maintenance path');
    assert.deepEqual(path.stages.map((x) => x.key), ['request', 'conversion', 'assessment', 'cost', 'planning', 'scheduling', 'spares', 'execution', 'reconciliation', 'safety', 'technical', 'settlement']);
    for (const k of ['assessment', 'planning', 'scheduling', 'execution', 'reconciliation', 'safety']) assert.equal(path.stages.find((x) => x.key === k).state, 'done', k + ' is done on a closed order');
    assert.ok(['done', 'warning'].includes(path.stages.find((x) => x.key === 'settlement').state));
    assert.ok(path.alignment && path.alignment.procurement && path.alignment.people && Array.isArray(path.alignment.people.onLeave), 'Alignment with procurement, safety, asset and people');
    assert.equal((await maintenanceOperations(context('planner', { action: 'read', code: wo }))).wo.code, wo);
}
assert.ok(snapshot(r + '/work_orders/' + wo).data.history.length > 15);
// Direct creation is forbidden; every additional work order must be converted
// from a reviewed Work Request. Exercise that API boundary explicitly.
await assert.rejects(
    () => route(maintenanceRoutes,'/api/org/mnt/wo/create','planner',{
        confirm:true,assemblyId:'BEARINGS',assetTag:'AST000001',
        title:'Unsupported direct work order',description:'Direct creation must be rejected.'
    }),
    /Direct work order creation is disabled/,
);
async function createAssessedWorkOrder(title,description,assemblyId,assessedTasks,prepare){
    const wrNew=await route(maintenanceRoutes,'/api/org/mnt/wr/create','requester',{
        ...finding,title,description,assemblyId,assetTag:assemblyId==='OTHER_ASSEMBLY'?'AST000002':'AST000001'
    });
    await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:wrNew.code,action:'start_review'});
    await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:wrNew.code,action:'assess',...header});
    if(prepare)await prepare(wrNew.code);
    await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:wrNew.code,action:'save_task_assessment',tasks:assessedTasks});
    await assert.rejects(
        () => route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:wrNew.code,action:'convert',confirm:wrNew.code}),
        /approval|convert/,
    );
    await route(maintenanceRoutes,'/api/org/mnt/wr/action','reviewer',{
        code:wrNew.code,action:'review_assessment',note:'Independent technical review verified scope, controls and resources.'
    });
    const result=await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:wrNew.code,action:'convert',confirm:wrNew.code,scheduledStart:date,scheduledEnd:date});
    assert.ok(result.woCode);
    return result.woCode;
}
async function makeReady(code, approver = 'manager') {
    await op('planner', 'lock_schedule', { code, scheduledStart: date, scheduledEnd: date });
    await op('planner', 'review_risk', { code, note: 'Assessment hazards and controls reviewed for every task.' });
    const c = await op('planner', 'submit_cost', { code, allowance: 100, reason: 'Estimated cost of the planned work.', justification: 'Needed now; the period budget is being set by finance.' });
    await route(maintenancePlanningRoutes, '/api/org/mnt/cost/decide', approver, { id: c.requestId, decision: 'approve', acknowledge: true });
    const pv = (await op('planner', 'read', { code })).postingPlanView;
    if (pv) await op('planner', 'verify_posting', { code, verified: true, split: [{ ccId: pv.costCenter.id, pct: '100' }], spares: pv.spares.map((x) => ({ key: x.key, glCode: x.glCode })) });
    await op('planner', 'confirm_readiness', { code });
}
const candidateTask = task('coupling', 'Replace coupling', 'GEARBOX', [
    {
        id: 'coupling_part',
        source: 'catalog',
        catalogCode: 'SPECIAL-CAT',
        description: 'Special coupling with approved specifications',
        qty: 1,
        uom: unit.code,
        attributes: {},
    },
    { id: 'bracket_part', source: 'description', description: 'Drive bearing to approved equipment specification', qty: 1, uom: unit.code },
]);
const hiddenTask = task('hidden_task', 'Unselected historical-style task', 'BEARINGS');
hiddenTask.risk = [{ ...risk[0], hazard: 'EXCLUDED_TASK_HAZARD' }];
const direct = await createAssessedWorkOrder(
    'Follow-up conveyor work','Assess coupling and mounting bracket for the conveyor.','BEARINGS',
    [candidateTask,hiddenTask],
    async(code)=>{
        // Free text only after searching the warehouse and catalogue and confirming nothing suitable exists.
        const search=await route(maintenanceSourcingRoutes,'/api/org/mnt/sourcing/materials','assessor',{code,q:'mounting bracket'});
        Object.assign(candidateTask.spares[1],{searchReceiptId:search.receiptId,noMatchConfirmed:true,function:'Holds the drive bearing housing',
            specifications:'Steel bracket, 4 x M12 holes, fits the conveyor drive bearing housing',requiredDate:date});
    },
);
const proposal = (await listDocs(r + '/asset_task_proposals')).find((p) => p.data.taskId === 'coupling' && (p.data.woCode === direct || p.data.wrCode));
assert.ok(proposal, 'Task registry proposal should be retained across WR assessment and conversion');
await assert.rejects(() => route(maintenanceRoutes, '/api/org/mnt/tasks/validate', 'assessor', { id: proposal.id }), /own task/);
await route(maintenanceRoutes, '/api/org/mnt/tasks/validate', 'validator', { id: proposal.id });
assert.equal((await listDocs(r + '/asset_task_template_revisions')).length, 1);
// The planner can send a candidate without Materials Master permissions.
const plannerWithoutMaterials = context('planner', {
    action:'candidate',code:direct,taskId:'coupling',resourceId:'coupling_part',attributes:{},
    note:'Planner submitted the assessed spare for Materials Master creation.',
});
plannerWithoutMaterials.permissions=['MNT.*'];
plannerWithoutMaterials.directPermissions=['MNT.*'];
const queued = await maintenanceOperations(plannerWithoutMaterials);
// duplicate candidate requests update the same controlled proposal rather than creating materials.
await op('planner', 'candidate', {
    code: direct, taskId: 'coupling', resourceId: 'coupling_part', attributes: {},
    note: 'Planner reviewed assessed coupling and submitted its technical catalogue specification.',
});
assert.equal(snapshot(r + '/material_creation_candidates/' + queued.candidateId).data.status, 'ready_for_material_creation');
const candidate = await route(maintenanceMaterialCandidateRoutes, '/api/org/mnt/material-candidates/adopt', 'planner', {
    candidateId: queued.candidateId, catalogCode: 'SPECIAL-CAT', attributes: {},
});
assert.equal(snapshot(r + '/materials/' + candidate.materialDraftId).data.status, 'draft');
assert.equal(snapshot(r + '/material_creation_candidates/' + queued.candidateId).data.status, 'awaiting_material_approval');
await assert.rejects(
    () => op('planner', 'candidate', {
        code: direct, taskId: 'coupling', resourceId: 'coupling_part',
        note: 'Do not create duplicate drafts.',
    }),
    /material draft has already been created/,
);
const descriptionQueue = await op('planner', 'candidate', {
    code: direct, taskId: 'coupling', resourceId: 'bracket_part',
    note: 'Specification is incomplete. Send to Materials Master for classification review.',
});
assert.equal(snapshot(r + '/material_creation_candidates/' + descriptionQueue.candidateId).data.status, 'needs_specification');
await assert.rejects(
    () => op('planner', 'procure', { code: direct, taskId: 'coupling', resourceId: 'coupling_part', dateRequired: date, glCode: '610000', postingVerified: true }),
    /approval/,
);
await route(procurementRoutes, '/api/org/procurement/materials/update', 'planner', {
    id: candidate.materialDraftId,
    data: {
        warehouseId: 'WAREHOUSE',
        uom: unit.code,
        materialClassification: 'SPARE',
        warehouseRestriction: 'RS15',
        supplyType: 'GENERAL',
        generalPartNumber: 'SPECIAL-COUPLING-001',
        partyEntryMode: 'manual',
        partyName: 'Approved supplier',
    },
});
await route(procurementRoutes, '/api/org/procurement/materials/submit', 'planner', { id: candidate.materialDraftId });
await assert.rejects(
    () =>
        route(procurementRoutes, '/api/org/procurement/materials/approve', 'planner', {
            id: candidate.materialDraftId,
            decision: 'approve',
        }),
    /own material/,
);
await route(procurementRoutes, '/api/org/procurement/materials/approve', 'manager', { id: candidate.materialDraftId, decision: 'approve' });
// Since 07cd34f the creation approval allocates the material number and publishes it to its warehouse atomically.
{
    const approved = snapshot(r + '/materials/' + candidate.materialDraftId).data;
    assert.equal(approved.status, 'approved');
    assert.ok(approved.materialNumber, 'approval allocates the material number');
    assert.ok(approved.pushedAt, 'approval publishes the material to its warehouse');
}
await op('planner', 'match_spare', {
    code: direct,
    taskId: 'coupling',
    resourceId: 'coupling_part',
    materialId: candidate.materialDraftId,
    warehouseId: 'WAREHOUSE',
    note: 'Approved catalogue specification and technical attributes match the assessed coupling.',
});
await op('planner', 'match_spare', {
    code: direct,
    taskId: 'coupling',
    resourceId: 'bracket_part',
    materialId: 'BEARING',
    warehouseId: 'WAREHOUSE',
    note: 'Existing approved bearing matches the assessed technical description.',
});
const candidateReq = await op('planner', 'procure', {
    code: direct,
    taskId: 'coupling',
    resourceId: 'coupling_part',
    dateRequired: date,
    glCode: '610000',
    postingVerified: true,
});
const duplicateReq = await op('planner', 'procure', {
    code: direct,
    taskId: 'coupling',
    resourceId: 'coupling_part',
    dateRequired: date,
    glCode: '610000',
    postingVerified: true,
});
assert.equal(candidateReq.requirementId, duplicateReq.requirementId);
seed(r + '/material_journal/SPECIAL_RECEIPT', {
    materialId: candidate.materialDraftId,
    warehouseId: 'WAREHOUSE',
    status: 'posted',
    reconciled: true,
    balancesDelta: { physicalStock: 1 },
});
await op('planner', 'reserve', { code: direct, taskId: 'coupling', resourceId: 'coupling_part' });
await op('planner', 'reserve', { code: direct, taskId: 'coupling', resourceId: 'bracket_part' });
await op('planner', 'allocate', {
    code: direct,
    taskId: 'coupling',
    personnel: [people.tech[0]],
    toolsReady: true,
    competenciesConfirmed: true,
    note: 'All qualified people and task tools checked.',
});
await op('planner', 'allocate', { code: direct, taskId: 'hidden_task', personnel: [people.tech[0]], toolsReady: true, competenciesConfirmed: true, note: 'Qualified technician and tools checked.' });
await makeReady(direct);
const subset = await op('planner', 'save_window', {
    capacityOverrideReason:'Legacy fixture capacity has not been adopted; planner documents the warning.', title: 'Selected coupling task only',
    equipmentId: 'CONVEYOR', date, startTime: '08:00', durationHours: 8,
    workOrderIds: [direct],
    tasks: [{ woCode: direct, taskId: 'coupling' }],
});
const subsetReport = await op('planner', 'window_report', { windowId: subset.windowId });
assert.equal(subsetReport.workOrders[0].tasks.length, 1);
assert.ok(!JSON.stringify(subsetReport).includes('EXCLUDED_TASK_HAZARD'));
const otherTask = { ...task('other', 'Other line task', 'OTHER_ASSEMBLY'), equipmentId: 'OTHER_LINE' };
const other = await createAssessedWorkOrder(
    'Other production line work','Assess work on another production line equipment.','OTHER_ASSEMBLY',[otherTask]
);
await op('planner', 'allocate', { code: other, taskId: 'other', personnel: [people.tech[0]], toolsReady: true, competenciesConfirmed: true, note: 'Qualified technician and tools checked.' });
await makeReady(other);
await assert.rejects(
    () => op('planner', 'save_window', { title: 'Forbidden mixed equipment', equipmentId: 'CONVEYOR', date, startTime: '08:00', durationHours: 8, workOrderIds: [other] }),
    /other equipment/,
);
// Cross-equipment windows do not waive an individual's scheduling conflict.
const otherWindowBody={capacityOverrideReason:'Legacy fixture capacity has not been adopted; planner documents the warning.', title:'Other line equipment',equipmentId:'OTHER_LINE',date,startTime:'09:00',durationHours:2,workOrderIds:[other]};
await assert.rejects(()=>op('planner','save_window',otherWindowBody),/conflicting scheduled activity/);
// The refused window says what to do: the next free slot avoids the technician's other booking and saves as proposed.
{
    const blocked=await op('planner','preview_window',otherWindowBody);
    assert.ok(blocked.capacityBlockers.some(x=>/conflicting scheduled activity/.test(x)));
    const windowsBefore=[...(await op('planner','workspace',{})).windows].length;
    const next=await op('planner','window_next_slot',otherWindowBody);
    assert.ok(next.slot&&!next.outsidePlan,JSON.stringify(next));
    assert.ok(Date.parse(next.slot.start)>=Date.now()-60000);
    const free=await op('planner','preview_window',{...otherWindowBody,...next.slot});
    assert.deepEqual([free.capacityBlockers,free.schedule.conflicts],[[],[]]);
    assert.equal((await op('planner','workspace',{})).windows.length,windowsBefore,'searching never books anything');
}
const otherWindow=await op('planner','save_window',{...otherWindowBody,startTime:'18:00'});
{
    const key=r+'/maintenance_windows/'+otherWindow.windowId;
    const before=snapshot(key).data;
    const request={windowId:otherWindow.windowId,source:'gantt_edit',moves:[{woCode:other,taskId:'other',start:date+'T08:00:00.000Z'}]};
    await assert.rejects(()=>op('planner','window_reschedule',request),/conflicting scheduled activity/);
    const result=await op('planner','window_reschedule',{...request,explainCapacity:true});
    assert.equal(result.ok,false);
    const issue=result.capacityIssues[0];
    assert.deepEqual([issue.woCode,issue.taskId,issue.uid,issue.start],[other,'other',people.tech[0],Date.parse(request.moves[0].start)]);
    assert.equal(snapshot(key).data.revision,before.revision);
    assert.equal(snapshot(key).data.start,before.start);
}
const sameLine = await op('planner', 'save_window', {
    windowId: subset.windowId,
    capacityOverrideReason:'Legacy fixture capacity has not been adopted; planner documents the warning.', reason: 'Schedule every remaining task of the follow-up work order together.',
    equipmentId: 'CONVEYOR', date, startTime: '08:00', durationHours: 8,
    workOrderIds: [direct],
});
assert.equal(snapshot(r + '/maintenance_windows/' + otherWindow.windowId).data.workOrderIds.length, 1);
assert.equal(snapshot(r + '/maintenance_windows/' + sameLine.windowId).data.tasks.length, 2);
const noPermission = context('planner', { action: 'read', code: direct });
noPermission.role = 'org_user';
noPermission.permissions = [];
noPermission.directPermissions = [];
await assert.rejects(() => maintenanceOperations(noPermission), /MNT.view/);
await route(maintenanceRoutes, '/api/org/mnt/wo/action', 'planner', {
    code: direct,
    action: 'cancel',
    confirm: direct,
    note: 'Test cancellation releases all reserved task materials.',
});
assert.equal(
    (await physicalOf(org, 'WAREHOUSE', candidate.materialDraftId)).available,
    1,
    'Cancellation releases material reservations without consuming stock',
);
// ----- Raising on the equipment only; review builds on the request; closure at review needs a second person -----
const eqWr = await route(maintenanceRoutes, '/api/org/mnt/wr/create', 'requester', { equipmentId: 'CONVEYOR', assetTag: 'AST000001', title: 'Gearbox knocking', description: 'Loud knocking noise from the drive end.', sourceCode: first(l.sources), impactCodes: [first(l.impacts)] });
let eq = snapshot(r + '/work_requests/' + eqWr.code).data;
assert.equal(eq.assemblyId, '', 'Only the equipment is required to raise a request');
assert.equal(eq.titleAuto, false, 'The requester now supplies a mandatory short title');
assert.equal(eq.title, 'Gearbox knocking');
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: eqWr.code, action: 'start_review' });
await assert.rejects(() => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: eqWr.code, action: 'enrich', description: 'A different description from the reviewer.' }), /kept as written/);
await assert.rejects(() => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: eqWr.code, action: 'enrich', assemblyId: 'OTHER_ASSEMBLY' }), /assembly of CONVEYOR/);
await assert.rejects(() => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: eqWr.code, action: 'enrich' }), /Nothing new/);
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: eqWr.code, action: 'enrich', assemblyId: 'GEARBOX', impactCodes: [first(l.impacts)] });
eq = snapshot(r + '/work_requests/' + eqWr.code).data;
assert.equal(eq.assemblyId, 'GEARBOX');
assert.equal(eq.title, 'Gearbox knocking');
assert.equal(eq.impacts.length, 1, 'Impact is present from the request stage');
assert.equal(eq.description, 'Loud knocking noise from the drive end.', 'The requester description is kept');
assert.ok(eq.path.includes('GEARBOX'));
assert.ok(eq.history.some((h) => h.action === 'Details added' && /Assembly/.test(h.note)), 'Every change is logged');
const closeBody = { code: eqWr.code, action: 'close_review', causeCode: first(l.rootCauses), failureModeCode:first(l.failureModes), closedByUid:people.tech[0], solutionCode: first(l.solutions), maintenanceTypeCode: l.maintenanceTypes[0].code, description: 'Retightened the loose gearbox mounting bolts.', confirm: eqWr.code,closedDate:new Date().toISOString().slice(0,10),durationMinutes:25,noSparesOrServices:true };
const requesterOnly=context('requester',closeBody);requesterOnly.role='org_user';requesterOnly.permissions=['MNT.WR.create'];requesterOnly.directPermissions=['MNT.WR.create'];requesterOnly.grants=[];
await assert.rejects(()=>maintenanceRoutes['POST /api/org/mnt/wr/action'][0](requesterOnly),/closure authority|cannot close|not in a closable stage/i);
await assert.rejects(() => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { ...closeBody, description: 'short' }), /at least 10/);
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{...closeBody,closedByUid:people.requester[0]}),/maintenance execution rights/i);
const closureDetail=await route(maintenanceRoutes,'/api/org/mnt/wr/get','assessor',{code:eqWr.code});
assert.deepEqual(closureDetail.closurePeople.map(p=>p.uid),[people.tech[0]]);
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{...closeBody,closedDate:''}),/closure date/i);
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{...closeBody,durationMinutes:0}),/time taken/i);
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{...closeBody,durationMinutes:1.5}),/whole minutes/i);
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', closeBody);
assert.equal(snapshot(r + '/work_requests/' + eqWr.code).data.status, 'closed');
assert.equal(snapshot(r+'/work_requests/'+eqWr.code).data.closure.dateClosed,closeBody.closedDate);
assert.equal(snapshot(r+'/work_requests/'+eqWr.code).data.closure.durationMinutes,25);
eq = snapshot(r + '/work_requests/' + eqWr.code).data;
assert.equal(eq.status,'closed');assert.ok(eq.woCode);
assert.equal(eq.maintenanceTypeCode, l.maintenanceTypes[0].code, 'The closure records the GL maintenance type');
// Equipment-only requests can choose their assembly and classify failure mode in the
// independent assessment without any request-enrichment action.
const equipmentAssessmentWr = await route(maintenanceRoutes, '/api/org/mnt/wr/create', 'requester', {
    equipmentId: 'CONVEYOR', assetTag: 'AST000001', title: 'Bearing noise on conveyor',
    description: 'Intermittent vibration at the conveyor drive bearing.',
    sourceCode: first(l.sources), impactCodes: [first(l.impacts)],
    failureModeCode: first(l.failureModes),
});
const preAssessment = snapshot(r + '/work_requests/' + equipmentAssessmentWr.code).data;
assert.equal(preAssessment.assemblyId, '');
assert.equal(preAssessment.failureModeCode || '', '', 'Failure mode must not be collected in work request creation');
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: equipmentAssessmentWr.code, action: 'start_review' });
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {
        code: equipmentAssessmentWr.code, action: 'assess', ...header, assemblyId: 'OTHER_ASSEMBLY',
    }),
    /assembly of CONVEYOR/,
);
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {
    code: equipmentAssessmentWr.code, action: 'assess', ...header, assemblyId: 'GEARBOX',
});
const afterAssessment = snapshot(r + '/work_requests/' + equipmentAssessmentWr.code).data;
assert.equal(afterAssessment.assemblyId, 'GEARBOX', 'Assessment links the assembly to an equipment-only request');
assert.equal(afterAssessment.natureCode, header.natureCode, 'Failure mode is recorded by assessment');
assert.equal(afterAssessment.failureModeCode, header.natureCode, 'Legacy failure mode remains aligned to assessment');
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'requester', {
        code: equipmentAssessmentWr.code, action: 'edit',
        title: 'Changed after assessment', description: 'Changed after assessment',
        sourceCode: first(l.sources), impactCodes: [first(l.impacts)],
    }), /before technical assessment/,
);

// ----- New WR lifecycle: created → named reviewer → Closed / Canceled / To Be Assessed -----
const createCurrentWorkRequest = (body) => maintenanceRoutes['POST /api/org/mnt/wr/create'][0](context('requester', {
    ...finding, title: 'Conveyor defect needing review', description: 'New conveyor drive condition requires review.',
    ...body,
}));
const createNewWorkRequest=async body=>{const result=await createCurrentWorkRequest(body);const key=r+'/work_requests/'+result.code;seed(key,{...snapshot(key).data,reviewProcessVersion:2});return result;};
const noReviewer = await createNewWorkRequest({ reviewerUid: '', title: 'Unassigned conveyor defect' });
assert.equal(snapshot(r + '/work_requests/' + noReviewer.code).data.status, 'created');
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: noReviewer.code, action: 'start_review' }),
    /Configure MNT.WR.REVIEW/,
);
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { code: noReviewer.code, action: 'assign_review', reviewerUid: people.assessor[0] }),
    /controlled by Maintenance Workflows/,
);
// The development override can complete the same review without a configured job role.
const overrideWr=await createNewWorkRequest({title:'Development override workflow review'});
const testAction=async(action,extra={})=>{
 const ctx=context('requester',{code:overrideWr.code,action,...extra});
 ctx.testMode=true;ctx.bypassed=[];
 const result=await maintenanceRoutes['POST /api/org/mnt/wr/action'][0](ctx);
 assert.ok(ctx.bypassed.length,'An actual relaxed rule must be audited');
 return result;
};
await testAction('start_review');
assert.equal(snapshot(r+'/work_requests/'+overrideWr.code).data.status,'under_review');
await assert.rejects(()=>testAction('close_review',{causeCode:first(l.rootCauses),failureModeCode:first(l.failureModes),solutionCodes:[first(l.solutions)],closedByUid:people.tech[0],maintenanceTypeCode:l.maintenanceTypes[0].code,noSparesOrServices:true,description:'Recorded corrective work at site.',closedDate:new Date().toISOString().slice(0,10),durationMinutes:0}),/time taken/);
await testAction('close_review',{causeCode:first(l.rootCauses),failureModeCode:first(l.failureModes),solutionCodes:[first(l.solutions)],closedByUid:people.tech[0],maintenanceTypeCode:l.maintenanceTypes[0].code,noSparesOrServices:true,description:'Recorded corrective work at site.',closedDate:new Date().toISOString().slice(0,10),durationMinutes:15});
assert.equal(snapshot(r+'/work_requests/'+overrideWr.code).data.status,'closed');
seed(r + '/maintenance_workflow_settings/default', { version: 1, approverRoles: {...roles, 'MNT.WR.REVIEW': 'ASSESS'} });
// The authorized reviewer can raise and process the same request without an override.
const selfWr=await maintenanceRoutes['POST /api/org/mnt/wr/create'][0](context('assessor',{...finding,title:'Authorized self-raised request',description:'Check and repair an authorized self-raised work request.'}));
seed(r+'/work_requests/'+selfWr.code,{...snapshot(r+'/work_requests/'+selfWr.code).data,reviewProcessVersion:3}); // historical order-first fixture
const selfBefore=await route(maintenanceRoutes,'/api/org/mnt/wr/get','assessor',{code:selfWr.code});
assert.equal(selfBefore.can.ownRequest,true);
assert.equal(selfBefore.can.startReview,true);
await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:selfWr.code,action:'start_review'});
const selfConfirmed=await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:selfWr.code,action:'confirm_review',maintenanceTypeCode:l.maintenanceTypes[0].code});
assert.ok(selfConfirmed.woCode);
const selfProgress=await route(maintenanceRoutes,'/api/org/mnt/wr/get','assessor',{code:selfWr.code});
assert.equal(selfProgress.progress.workOrder.code,selfConfirmed.woCode);
assert.equal(selfProgress.progress.workOrder.expectedStart,'');
assert.ok(selfProgress.progress.workOrder.history.length);
const ownRead=context('assessor',{code:selfWr.code});ownRead.role='org_user';ownRead.permissions=['MNT.WR.create'];ownRead.directPermissions=['MNT.WR.create'];ownRead.grants=[];
const ownTracking=await maintenanceRoutes['POST /api/org/mnt/wr/get'][0](ownRead);assert.equal(ownTracking.progress.workOrder.code,selfConfirmed.woCode);assert.equal(ownTracking.progress.workOrder.canOpen,false);assert.equal(ownTracking.can.toAssessment,false);

const spoofed=await createNewWorkRequest({reviewerUid:people.reviewer[0],title:'Ignore requester nominated reviewer'});
assert.equal(snapshot(r+'/work_requests/'+spoofed.code).data.reviewerUid,people.assessor[0]);
assert.equal(snapshot(r+'/work_requests/'+spoofed.code).data.reviewerAssignedBy,'workflow');
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','reviewer',{code:spoofed.code,action:'start_review'}),/workflow reviewer/);
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','requester',{code:spoofed.code,action:'start_review'}),/workflow reviewer|closure authority|cannot close|not in a closable stage/i);
const deniedSecurity=context('assessor',{code:spoofed.code,action:'start_review'});
deniedSecurity.role='org_user'; deniedSecurity.permissions=['MNT.view']; deniedSecurity.directPermissions=['MNT.view']; deniedSecurity.grants=[];
await assert.rejects(()=>maintenanceRoutes['POST /api/org/mnt/wr/action'][0](deniedSecurity),/workflow reviewer|security permission/);
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {
    code: noReviewer.code, action: 'start_review',
});
assert.equal(snapshot(r + '/work_requests/' + noReviewer.code).data.status, 'under_review');
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'reviewer', { code: noReviewer.code, action: 'to_assessment' }),
    /assigned reviewer/,
);
const linkedAssessment = await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {
    code: noReviewer.code, action: 'to_assessment',
});
assert.match(linkedAssessment.assessmentCode, /^ASSM_\d{8}$/);
const linkedWr = snapshot(r + '/work_requests/' + noReviewer.code).data;
assert.equal(linkedWr.status, 'to_be_assessed');
assert.equal(linkedWr.assessmentCode, linkedAssessment.assessmentCode);
assert.equal(snapshot(r + '/work_assessments/' + linkedAssessment.assessmentCode).data.workRequestCode, noReviewer.code);
const sameAssessment = await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {
    code: noReviewer.code, action: 'to_assessment',
});
assert.equal(sameAssessment.assessmentCode, linkedAssessment.assessmentCode, 'Repeat click must not issue a second number');
const foundAssm = await route(maintenanceRoutes, '/api/org/mnt/wr/list', 'assessor', { view: 'assessment' });
assert.ok(foundAssm.rows.some((x) => x.code === linkedAssessment.assessmentCode && x.workRequestCode === noReviewer.code));
const assmDetail = await route(maintenanceRoutes, '/api/org/mnt/wr/get', 'assessor', { code: linkedAssessment.assessmentCode });
assert.equal(assmDetail.code, noReviewer.code);
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {code:noReviewer.code,action:'assess',...header});
assert.equal(snapshot(r + '/work_assessments/' + linkedAssessment.assessmentCode).data.natureCode, header.natureCode,
    'Independent assessment document must reflect saved technical assessment');
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'requester', {
        code: noReviewer.code, action: 'edit', title: 'Changed',
        description: 'Changed after review stage.', sourceCode: first(l.sources), impactCodes: [first(l.impacts)],
    }), /before technical assessment/,
);
const directClose = await createNewWorkRequest({ title: 'Fixed on site', description: 'Conveyor guard retightened during inspection.' });
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {code:directClose.code,action:'start_review'});
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {
    code: directClose.code, action: 'close_review', causeCode: first(l.rootCauses), failureModeCode:first(l.failureModes), solutionCodes:[first(l.solutions)],closedByUid:people.tech[0],
    description: 'Restored the conveyor guard and verified a safe condition.',
    closedDate: new Date().toISOString().slice(0,10), durationMinutes: 25, maintenanceTypeCode:l.maintenanceTypes[0].code,noSparesOrServices:true,
});
assert.equal(snapshot(r + '/work_requests/' + directClose.code).data.status, 'closed');
assert.equal(snapshot(r + '/work_requests/' + directClose.code).data.closure.durationMinutes, 25);
const finalClosure=snapshot(r+'/work_requests/'+directClose.code).data.closure;
assert.equal(finalClosure.closedBy,people.tech[0]);
assert.equal(finalClosure.closedByPositionCode,'EXEC');
assert.equal(finalClosure.recordedBy,people.assessor[0]);
assert.equal(finalClosure.failureModeCode,first(l.failureModes));
assert.equal(finalClosure.solutions[0].code,first(l.solutions));
const fastWo=snapshot(r+'/work_requests/'+directClose.code).data.woCode,fast=snapshot(r+'/work_orders/'+fastWo).data;
assert.equal(fast.executionMode,'request_closure');
assert.equal(fast.wrCode,directClose.code);
// The request already records completed work; only safety sign-off remains.
assert.equal(fast.status,'completed');
assert.equal(fast.directCompletion.durationMinutes,25);
assert.equal(fast.taskExecution.DIRECT_COMPLETION.status,'completed');
assert.deepEqual(fast.taskPlanning,{});
assert.deepEqual(fast.spares,[]);
assert.deepEqual(fast.services,[]);
assert.ok(!fast.windowId);
await assert.rejects(()=>op('manager','technical_close',{code:fastWo}),/no longer required/i);
await assert.rejects(()=>op('planner','allocate',{code:fastWo,taskId:'DIRECT_COMPLETION'}),/no planning/i);
assert.equal(snapshot(r+'/work_orders/'+fastWo).data.taskExecution.DIRECT_COMPLETION.feedback.actualMinutes,25);
assert.equal(snapshot(r+'/work_orders/'+fastWo).data.taskExecution.DIRECT_COMPLETION.feedback.workPerformed,finalClosure.description);
assert.equal(snapshot(r+'/work_orders/'+fastWo).data.status,'completed');
await op('manager','record_closure_feedback',{code:fastWo,feedback:{reason:'Retrospective work completed safely.',...closureTimes}});
await op('safety','safety_signoff',{code:fastWo,declaration:'none',noIncidentsConfirmed:true,note:'Confirmed actual work incident history and safe condition.'});
assert.equal(snapshot(r+'/work_orders/'+fastWo).data.status,'closed');
assert.equal(snapshot(r+'/work_orders/'+fastWo).data.finalCost.pendingLabourValuation,true);
assert.equal(snapshot(r+'/work_requests/'+directClose.code).data.status,'closed');
const parentBefore=structuredClone(snapshot(r+'/work_orders/'+fastWo).data);
const sub=await route(maintenanceRoutes,'/api/org/mnt/wo/action','manager',{code:fastWo,action:'create_break_in',title:'Additional guard work',description:'Investigate additional mounting concern.',scheduledStart:date,scheduledEnd:date});
const subData=snapshot(r+'/work_orders/'+sub.woCode).data;
assert.equal(sub.woCode,fastWo+'_1');assert.equal(subData.subOrderSequence,1);
const sub2=await route(maintenanceRoutes,'/api/org/mnt/wo/action','manager',{code:fastWo,action:'create_break_in',title:'Second follow-up',description:'Additional maintenance scope found.',scheduledStart:date,scheduledEnd:date});
assert.equal(sub2.woCode,fastWo+'_2');
await assert.rejects(()=>op('manager','early_close',{code:sub2.woCode,note:'Close work that is no longer necessary.',confirm:sub2.woCode}),/confirm/i);
await op('manager','early_close',{code:sub2.woCode,note:'Close work that is no longer necessary.',confirm:sub2.woCode,noCommitmentConfirmed:true});
assert.notEqual(snapshot(r+'/work_orders/'+sub2.woCode).data.status,'closed');
await op('manager','record_closure_feedback',{code:sub2.woCode,feedback:{reason:'Close work that is no longer necessary.'}});
assert.equal(snapshot(r+'/work_orders/'+sub2.woCode).data.status,'closed');assert.equal(snapshot(r+'/work_orders/'+sub2.woCode).data.closureMode,'early');
const earlyReq=r+'/procurement_requirements/REQ987654321';
seed(earlyReq,{source:'maintenance',maintenanceSource:{woCode:sub.woCode},status:'pending_approval',lines:[{no:1,quantity:1}]});
const earlyPo=r+'/procurement_orders/PO98765432-V1';
seed(earlyPo,{status:'open',lines:[{no:1,requirementId:'REQ987654321',quantity:1,receivedQty:0}]});
await assert.rejects(()=>op('manager','early_close',{code:sub.woCode,note:'Work is no longer required.',confirm:sub.woCode,noCommitmentConfirmed:true}),/committed purchase order/i);
assert.equal(snapshot(r+'/work_orders/'+sub.woCode).data.status,'planning');
seed(earlyPo,{status:'draft',lines:[{no:1,requirementId:'REQ987654321',quantity:1,receivedQty:0}]});
await op('manager','early_close',{code:sub.woCode,note:'Work is no longer required.',confirm:sub.woCode,noCommitmentConfirmed:true});
await op('manager','record_closure_feedback',{code:sub.woCode,feedback:{reason:'Work is no longer required.'}});
assert.equal(snapshot(earlyReq).data.status,'cancelled');
assert.equal(subData.parentWoCode,fastWo);assert.equal(subData.wrCode,directClose.code);assert.equal(subData.maintenanceTypeCode,'MAI-016');assert.equal(subData.status,'planning');assert.deepEqual(snapshot(r+'/work_orders/'+fastWo).data,parentBefore);
const returned=await createNewWorkRequest({title:'Returned guard report',description:'Guard restored while awaiting requested corrections.'});
await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:returned.code,action:'start_review'});
const returnedPath=r+'/work_requests/'+returned.code;
seed(returnedPath,{...snapshot(returnedPath).data,status:'returned',returnNote:'Clarification requested.'});
const closureBody={code:returned.code,action:'close_review',causeCode:first(l.rootCauses),failureModeCode:first(l.failureModes),solutionCodes:[first(l.solutions)],closedByUid:people.tech[0],description:'Guard restored and verified safe.',closedDate:new Date().toISOString().slice(0,10),durationMinutes:15,maintenanceTypeCode:l.maintenanceTypes[0].code,noSparesOrServices:true};
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','requester',closureBody),/cannot close/i);
await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',closureBody);
assert.equal(snapshot(returnedPath).data.status,'closed');assert.ok(snapshot(returnedPath).data.woCode);
const repeat = await createNewWorkRequest({ title:'Same conveyor fault reported twice', description:'Duplicate request on the conveyor drive.' });
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {code:repeat.code,action:'start_review'});
const search = await route(maintenanceRoutes, '/api/org/mnt/wr/repeat-search', 'assessor', {
    code:repeat.code,query:directClose.code,
});
assert.ok(search.rows.some(x=>x.code===directClose.code),'Same equipment request can be found by number');
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {
    code:repeat.code,action:'cancel_review',category:'repeat',
    repeatRequestCode:directClose.code,reason:'This repeats the same conveyor repair already completed.',
});
const repeatDoc=snapshot(r + '/work_requests/' + repeat.code).data;
assert.equal(repeatDoc.status,'cancelled');
assert.equal(repeatDoc.reviewCancellationCategory,'repeat');
assert.equal(repeatDoc.repeatRequestCode,directClose.code);
const otherUnit = await createNewWorkRequest({ assemblyId:'OTHER_ASSEMBLY', assetTag:'AST000002',
    title:'Other equipment failure', description:'A different equipment unit needs maintenance.'});
const invalidRepeat = await createNewWorkRequest({title:'Check duplicate equipment',description:'Repeated report from a different equipment.'});
await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {code:invalidRepeat.code,action:'start_review'});
await assert.rejects(
    () => route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', {
        code:invalidRepeat.code,action:'cancel_review',category:'repeat',
        repeatRequestCode:otherUnit.code,reason:'This purported repeat is on other equipment.',
    }), /same equipment/,
);

// Equipment with no child assembly: modern lifecycle, task, approval and work order.
seed(r+'/structure/NO_ASM', {code:'NO_ASM',name:'Standalone pump',level:'work_center',parentId:'LINE_CC',status:'active',attributes:{}});
seed(r+'/assets/AST000003', {name:'Standalone pump',status:'active',workCenterId:'NO_ASM',nodeId:'NO_ASM',siteId:'SITE'});
const noAsmLocations=await route(maintenanceRoutes,'/api/org/mnt/locations','requester',{purpose:'wr'});
assert.ok(noAsmLocations.nodes.some(n=>n.id==='NO_ASM'&&n.inScope));
const noAsmPlace=await route(maintenanceRoutes,'/api/org/mnt/assembly','requester',{assemblyId:'NO_ASM',purpose:'wr'});
assert.equal(noAsmPlace.assembly,null);
const noAsmWr=await createNewWorkRequest({assemblyId:'',equipmentId:'NO_ASM',assetTag:'AST000003',title:'Standalone pump leak',description:'Inspect and repair leak from the standalone pump.'});
await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:noAsmWr.code,action:'start_review'});
const noAsmLink=await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:noAsmWr.code,action:'to_assessment'});
await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:noAsmWr.code,action:'assess',...header,assemblyId:''});
const pumpTask={...task('pump_check','Inspect standalone pump',''),equipmentId:'NO_ASM'};
await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:noAsmWr.code,action:'save_task_assessment',tasks:[pumpTask]});
const pumpWr=snapshot(r+'/work_requests/'+noAsmWr.code).data;
assert.equal(pumpWr.assemblyId,'');
assert.equal(pumpWr.assessmentTasks[0].assemblyId,'');
assert.equal(pumpWr.assessmentTasks[0].equipmentId,'NO_ASM');
assert.equal(snapshot(r+'/work_assessments/'+noAsmLink.assessmentCode).data.assessmentTasks[0].equipmentId,'NO_ASM');
const pumpProposal=r+'/asset_task_proposals/'+noAsmWr.code+'_pump_check_v1';
assert.equal(snapshot(pumpProposal).data.equipmentId,'NO_ASM');
await route(maintenanceRoutes,'/api/org/mnt/tasks/validate','validator',{id:noAsmWr.code+'_pump_check_v1'});
assert.equal(snapshot(r+'/asset_task_templates/NO_ASM_pump_check').data.assemblyId,'');
const pumpLibrary=await route(maintenanceRoutes,'/api/org/mnt/tasks/library','assessor',{code:noAsmWr.code});
assert.ok(pumpLibrary.items.some(t=>t.id==='pump_check'));
const otherLibrary=await route(maintenanceRoutes,'/api/org/mnt/tasks/library','assessor',{code:noReviewer.code});
assert.ok(!otherLibrary.items.some(t=>t.id==='pump_check'));
await route(maintenanceRoutes,'/api/org/mnt/wr/action','reviewer',{code:noAsmWr.code,action:'review_assessment',note:'Independent review verifies the standalone pump task and risk.'});
const pumpWo=await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:noAsmWr.code,action:'convert',confirm:noAsmWr.code,scheduledStart:date,scheduledEnd:date});
assert.equal(snapshot(r+'/work_orders/'+pumpWo.woCode).data.assemblyId,'');
assert.equal(snapshot(r+'/work_orders/'+pumpWo.woCode).data.unitId,'NO_ASM');
// Current flow confirms directly to WO, with no standalone assessment or schedule.
const confirmedWR=await createCurrentWorkRequest({title:'Current order-first request',description:'Perform current order-first testing.'});
assert.equal(snapshot(r+'/work_requests/'+confirmedWR.code).data.reviewProcessVersion,4);
// New classification-first requests cannot use the historical confirmation API.
await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:confirmedWR.code,action:'start_review'});
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:confirmedWR.code,action:'confirm_review',maintenanceTypeCode:l.maintenanceTypes[0].code}),/Complete Technical Classification/);
assert.equal(snapshot(r+'/work_requests/'+confirmedWR.code).data.woCode||'','');
seed(r+'/work_requests/'+confirmedWR.code,{...snapshot(r+'/work_requests/'+confirmedWR.code).data,status:'created',reviewProcessVersion:3}); // explicit historical compatibility scenario
await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:confirmedWR.code,action:'start_review'});
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:confirmedWR.code,action:'confirm_review'}),/maintenance type/i);
const {nextCycleStart}=await import('../../backend/maintenanceCycle.ts');
const futureDate=nextCycleStart(new Date().toISOString().slice(0,10),1),plannedHeader={...header,maintenanceTypeCode:l.maintenanceTypes[0].code};
const currentDate=new Date().toISOString().slice(0,10);
const confirmedWO=await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:confirmedWR.code,action:'confirm_review',maintenanceTypeCode:plannedHeader.maintenanceTypeCode});
assert.equal(snapshot(r+'/work_orders/'+confirmedWO.woCode).data.scheduledStart,'');
assert.equal(snapshot(r+'/work_orders/'+confirmedWO.woCode).data.expectedStart,'');
assert.equal(snapshot(r+'/work_orders/'+confirmedWO.woCode).data.expectedEnd,'');
assert.equal(snapshot(r+'/work_requests/'+confirmedWR.code).data.status,'confirmed');
assert.equal(snapshot(r+'/work_orders/'+confirmedWO.woCode).data.workflowCode,'WO010');
assert.deepEqual(snapshot(r+'/work_orders/'+confirmedWO.woCode).data.assessmentTasks,[]);
assert.equal((await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:confirmedWR.code,action:'confirm_review'})).woCode,confirmedWO.woCode);
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wo/action','assessor',{code:confirmedWO.woCode,action:'assess_header',...plannedHeader,expectedStart:'2099-01-01',expectedEnd:currentDate}),/End date cannot be before start date/);
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wo/action','assessor',{code:confirmedWO.woCode,action:'save_assessment_draft',tasks:[]}),/Technical Classification/i);
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wo/action','assessor',{code:confirmedWO.woCode,action:'save_task_assessment',tasks:[]}),/Technical Classification/i);
await route(maintenanceRoutes,'/api/org/mnt/wo/action','assessor',{code:confirmedWO.woCode,action:'assess_header',...plannedHeader,expectedStart:currentDate,expectedEnd:futureDate});
assert.equal(snapshot(r+'/work_orders/'+confirmedWO.woCode).data.expectedStart,currentDate);
assert.equal(snapshot(r+'/work_orders/'+confirmedWO.woCode).data.assessedBy,people.assessor[0]);
// Since 4331a9e every submitted task must reference a verified task in the equipment Safety register.
// Seed a screened "No risk" (AC01) register task; equipmentTaskSafetySnapshot still validates it on submission.
const conveyorUnit=String(snapshot(r+'/work_orders/'+confirmedWO.woCode).data.unitId);
seed(r+'/equipment_task_register/'+conveyorUnit+'/tasks/TSK_000000001',{
    name:'Inspect and repair conveyor condition',version:1,status:'review_required',
    answers:{routine:'no',body:'no',door:'no',moving:'no',otherExposure:'no',inching:'no',nonEnergy:'no'},
    classCodes:['AC01'],classBaseline:[{code:'AC01',version:0}],permitCodes:[],energyPlan:[],rows:[],
    safetyDeviceIds:[],deviceVersion:0,devicesReviewed:true,
    assessmentCompletedAt:'2026-11-01T08:00:00Z',assessmentVerifiedAt:'2026-11-01T09:00:00Z',verificationStatus:'verified',executionAuthorized:false});
const currentTask={...task('current_check','Inspect and repair conveyor condition',''),equipmentId:'CONVEYOR',registryTaskId:'TSK_000000001',registryVersion:1};
await route(maintenanceRoutes,'/api/org/mnt/wo/action','assessor',{code:confirmedWO.woCode,action:'save_assessment_draft',tasks:[{...currentTask,risk:[{hazard:'',impact:'',controls:''}]}]});
const savedDraftOrder=snapshot(r+'/work_orders/'+confirmedWO.woCode).data;
assert.equal(savedDraftOrder.workflowCode,'WO010');assert.equal(savedDraftOrder.assessmentDraft.tasks.length,1);assert.equal(savedDraftOrder.assessmentTasks.length,0);assert.ok(!savedDraftOrder.expectedDatesLockedAt);
await route(maintenanceRoutes,'/api/org/mnt/wo/action','assessor',{code:confirmedWO.woCode,action:'save_task_assessment',tasks:[currentTask]});
// New orders snapshot the organization default with optional approvals disabled.
const currentOrder=snapshot(r+'/work_orders/'+confirmedWO.woCode).data;
assert.ok(currentOrder.expectedDatesLockedAt,'Expected dates lock when the task assessment is complete');assert.equal(currentOrder.assessmentDraft,null);
assert.equal(currentOrder.maintenanceGovernance.policy.workOrder.enabled,false);
assert.ok(['WO030','WO040','WO050','WO060','WO070','WO080'].includes(currentOrder.workflowCode));
await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wo/action','reviewer',{code:confirmedWO.woCode,action:'review_assessment',note:'Independent approval is not required for this snapshot.'}),/not required/i);
assert.equal(currentOrder.workflowTransitions[0].to,'WO010');
assert.ok(!currentOrder.workflowTransitions.some(e=>e.to==='WO020'));
// ----- Period maintenance budget: proposed, approved under the Chart of Authority, committed by approved estimates -----
const month = date.slice(0, 7);
await assert.rejects(() => route(maintenancePlanningRoutes, '/api/org/mnt/budget/propose', 'planner', { ccId: 'LINE_CC', period: month, amount: -1, reason: 'Monthly maintenance budget for the line.' }), /amount/);
const proposal2 = await route(maintenancePlanningRoutes, '/api/org/mnt/budget/propose', 'planner', { ccId: 'LINE_CC', period: month, amount: 50000, reason: 'Monthly maintenance budget for the line.' });
await assert.rejects(() => route(maintenancePlanningRoutes, '/api/org/mnt/budget/propose', 'planner', { ccId: 'LINE_CC', period: month, amount: 60000, reason: 'A second budget proposal at once.' }), /already waiting/);
await assert.rejects(() => decideRequest(context('planner'), proposal2.id, 'approve', 'Self approval attempt'), /submitted this request/);
await decideRequest(context('manager'), proposal2.id, 'approve', 'Budget agreed.');
const budgets = await route(maintenancePlanningRoutes, '/api/org/mnt/budget/list', 'planner', { period: month });
const lineBudget = budgets.rows.find((x) => x.ccId === 'LINE_CC');
assert.equal(lineBudget.budget, 50000);
assert.ok(lineBudget.committed > 0, 'Approved work order estimates commit the period budget');
assert.equal(lineBudget.available, 50000 - lineBudget.committed);
await assert.rejects(() => route(maintenancePlanningRoutes, '/api/org/mnt/budget/propose', 'planner', { ccId: 'LINE_CC', period: month, amount: 1, reason: 'Cut the budget below what is committed.' }), /cannot be lower/);

// Configuration cleanup is tenant-scoped, retains active assignments and is idempotent.
const configPath=r+'/maintenance_workflow_settings/default';
const beforeCleanup=snapshot(configPath).data;
seed(configPath,{...beforeCleanup,approverRoles:{...beforeCleanup.approverRoles,'MNT.WO.TECHNICAL_CLOSE':'TM','MNT.HANDOVER':'OPS'}});
seed(r+'/roles/CLEAN_FIXTURE',{name:'Fixture',permissions:['MNT.view','MNT.WO.verify','MNT.WO.close','FIN.view']});
const cleanup=await route(maintenanceRoutes,'/api/org/mnt/workflow/configuration/cleanup','manager',{confirm:true,reason:'Retire redundant maintenance workflow permissions'});
assert.equal(cleanup.ok,true);
assert.ok(cleanup.changed>=2);
assert.ok(cleanup.receipt);
assert.equal(snapshot(configPath).data.version,beforeCleanup.version);
assert.equal(snapshot(configPath).data.approverRoles['MNT.SAFETY.SIGNOFF'],beforeCleanup.approverRoles['MNT.SAFETY.SIGNOFF']);
assert.equal(snapshot(configPath).data.approverRoles['MNT.WO.TECHNICAL_CLOSE'],undefined);
assert.deepEqual(snapshot(r+'/roles/CLEAN_FIXTURE').data.permissions,['MNT.view','MNT.WO.close','FIN.view']);
assert.ok(snapshot(r+'/maintenance_configuration_cleanup/'+cleanup.receipt).data);
assert.equal((await route(maintenanceRoutes,'/api/org/mnt/workflow/configuration/cleanup','manager',{confirm:true,reason:'Check idempotent configuration cleanup'})).changed,0);

// PM task feedback follow-ups. (1) A break-in job executed on the spot is booked at once as a sub-order: spares
// reserved and handed to stores on a voucher, issued (maker-checker), usage confirmed by the executor, reconciled by
// stores, actual cost approved under the Chart of Authority, then safety sign-off. (2) An issue observed on a check
// raises a work request whose confirmation creates a sub-order of the PM order.
{
    const { bookExecutedBreakIn, raisePmFinding } = await import('../../backend/maintenanceBreakIn.ts');
    const { readBreakIn, readPmIssue, pmOutcomeFor } = await import('../../backend/maintenancePmFeedback.ts');
    assert.throws(() => pmOutcomeFor('check', 'completed'), /CHECK is recorded/);
    assert.throws(() => pmOutcomeFor('execute', 'all_well'), /EXECUTE task/);
    const parent = snapshot(r + '/work_orders/' + wo), pmTask = parent.data.assessmentTasks[0];
    const tech = people.tech[0], ctx = context('tech');
    const stock = await physicalOf(org, 'WAREHOUSE', 'SENSOR');
    assert.ok(stock.available >= 1, 'A sensor is in stock for the break-in job');
    // A valued material, so the actual cost goes to the Chart of Authority.
    seed(r + '/fin_stock/WAREHOUSE__SENSOR', { qtyM: stock.physical * 10000, valueC: stock.physical * 250000 });
    const choice = async (_list, code, label) => { if (!code) throw new Error('Choose the ' + label); return { code: String(code), label: String(code) }; };
    const input = readBreakIn({ title: 'Replace cracked sensor bracket', workDone: 'Replaced the cracked proximity sensor bracket and re-aligned the sensor.', failureModeCode: first(l.failureModes), causeCode: first(l.rootCauses), solutionCodes: [first(l.solutions)], labour: [{ uid: tech, minutes: 40 }], spares: [{ materialId: 'SENSOR', warehouseId: 'WAREHOUSE', qty: 1 }], toolsNote: 'Torque wrench', serviceNote: '' }, tech);
    assert.throws(() => readBreakIn({ ...input, labour: [{ uid: people.stores[0], minutes: 10 }] }, tech), /your own time/);
    const end = new Date(Date.now() - 60000).toISOString();
    const booked = await bookExecutedBreakIn(ctx, parent, pmTask, input, { start: new Date(Date.now() - 3600000).toISOString(), end }, { choice });
    assert.match(booked.code, new RegExp('^' + wo + '_\\d+$'), 'Executed break-in is a sub-order of the order');
    const again = await bookExecutedBreakIn(ctx, parent, pmTask, input, { start: '', end }, { choice });
    assert.equal(again.code, booked.code); assert.equal(again.reused, true, 'A retried feedback never books twice');
    const sub = () => snapshot(r + '/work_orders/' + booked.code).data;
    assert.equal(sub().executionMode, 'executed_break_in'); assert.equal(sub().breakIn, true); assert.equal(sub().parentWoCode, wo);
    assert.equal(sub().maintenanceTypeCode, 'MAI-016'); assert.equal(sub().failureModeCode, first(l.failureModes));
    assert.ok(sub().closureFeedback.at, 'Closure feedback is recorded at booking');
    const tid = sub().assessmentTasks[0].id;
    await assert.rejects(() => op('tech', 'start_task', { code: booked.code, taskId: tid }), /booked as executed work/);
    if (input.spares.length) {
        assert.equal(sub().status, 'in_progress');
        assert.equal(booked.vouchers.length, 1, 'Stores gets one voucher per warehouse');
        await op('tech', 'read', { code: booked.code });
        assert.equal(sub().workflowCode, 'WO186', 'Awaiting stores issue of the spares used');
        await assert.rejects(() => op('tech', 'break_in_confirm_usage', { code: booked.code, taskId: tid, consumption: [], dispositions: [] }), /not yet issued/);
        const voucher = await route(storesIssueVoucherRoutes, '/api/org/mnt/siv/get', 'stores', { id: booked.vouchers[0] });
        assert.equal(voucher.receivedBy, tech);
        await route(storesIssueVoucherRoutes, '/api/org/mnt/siv/issue', 'stores', { id: voucher.id, expectedVersion: voucher.version, acknowledge: true, lines: voucher.lines.map((x) => ({ no: x.no, qty: x.qty })) });
        const gi = snapshot(r + '/stores_issue_vouchers/' + voucher.id).data.issues[0].goodsIssueId;
        await assert.rejects(() => op('stores', 'break_in_confirm_usage', { code: booked.code, taskId: tid, consumption: [], dispositions: [] }), /people who did the break-in|MNT.TASK.FEEDBACK/);
        await op('tech', 'break_in_confirm_usage', { code: booked.code, taskId: tid, consumption: [{ issueLineId: gi + '_1', spareId: 'bis1', consumed: 1, returned: 0, installed: false, remarks: 'Bracket sensor used on the break-in repair.' }], dispositions: [] });
        assert.equal(sub().status, 'completed');
        await op('stores', 'reconcile_task', { code: booked.code, taskId: tid });
        assert.equal(sub().taskExecution[tid].reconciled, true);
        let ca = sub().costApproval;
        if (ca.status === 'not_submitted') {
            // The technician has no manager mapping in the authority chain: a planner submits the actual cost.
            assert.ok(ca.amount > 0 && ca.error, 'The submission problem is recorded on the sub-order');
            await assert.rejects(() => op('planner', 'break_in_submit_cost', { code: booked.code, reason: 'short' }), /10/);
            await op('planner', 'break_in_submit_cost', { code: booked.code, reason: 'Technician has no authority-chain manager; planner submits the actual cost.' });
            ca = sub().costApproval;
        }
        if (ca.status === 'pending') {
            await assert.rejects(() => op('safety', 'safety_signoff', { code: booked.code, declaration: 'none', noIncidentsConfirmed: true, note: 'Break-in reviewed.' }), /Chart of Authority/);
            await assert.rejects(() => route(maintenancePlanningRoutes, '/api/org/mnt/cost/decide', 'tech', { id: ca.requestId, decision: 'approve', acknowledge: true }), /someone else|submitted this request|cannot|approved by/i);
            await route(maintenancePlanningRoutes, '/api/org/mnt/cost/decide', 'manager', { id: ca.requestId, decision: 'approve', acknowledge: true, reason: 'Actual break-in spares verified.' });
            assert.equal(sub().costApproval.status, 'approved');
        } else assert.fail('The valued break-in cost must be submitted for approval: ' + ca.status + ' ' + (ca.error || ''));
    } else {
        assert.equal(sub().status, 'completed');
        assert.equal(sub().taskExecution[tid].reconciled, true);
    }
    await op('safety', 'safety_signoff', { code: booked.code, declaration: 'none', noIncidentsConfirmed: true, note: 'Break-in job reviewed: no incidents.' });
    assert.ok(sub().safetySignoff.at);
    assert.ok(['closed', 'completed'].includes(sub().status));

    // Issue observed on a check: the work request is raised now; its confirmation creates the next sub-order.
    const issue = readPmIssue({ title: 'Belt edge fraying', description: 'Belt edge fraying observed during the PM check.', sourceCode: first(l.sources), impactCodes: [first(l.impacts)] });
    const wrCode = await raisePmFinding(ctx, parent, pmTask, { scheduleId: 'PMS_FIXTURE', id: 'OCC1' }, issue);
    assert.equal(await raisePmFinding(ctx, parent, pmTask, undefined, issue), wrCode, 'One finding request per PM task');
    const finding = snapshot(r + '/work_requests/' + wrCode).data;
    assert.equal(finding.origin.kind, 'pm_check'); assert.equal(finding.parentWoCode, wo);
    seed(r+'/work_requests/'+wrCode,{...finding,reviewProcessVersion:3}); // historical PM-finding confirmation compatibility
    const findingReq = { code: wrCode };
    await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { ...findingReq, action: 'start_review' });
    const followUp = await route(maintenanceRoutes, '/api/org/mnt/wr/action', 'assessor', { ...findingReq, action: 'confirm_review', maintenanceTypeCode: plannedHeader.maintenanceTypeCode, scheduledStart: futureDate, scheduledEnd: futureDate });
    assert.match(followUp.woCode, new RegExp('^' + wo + '_\\d+$'), 'Confirmation creates a sub-order of the PM order');
    assert.notEqual(followUp.woCode, booked.code);
    const followOrder = snapshot(r + '/work_orders/' + followUp.woCode).data;
    assert.equal(followOrder.parentWoCode, wo); assert.equal(followOrder.origin, 'pm_finding'); assert.equal(followOrder.wrCode, wrCode);
}


// Classification-first conversion against the real published master projection.
// All proposed orders are committed atomically, each with its own dates and task records.
{
 const {ensureAssetFailureMaster,getPublishedFailureMaster}=await import('../../backend/assetFailureMaster.ts');
 seed('modules/AST',{code:'AST'});
 await ensureAssetFailureMaster();
 const master=await getPublishedFailureMaster();
 seed(r+'/maintenance_workflow_settings/default',{version:1,approverRoles:{...roles,'MNT.WR.REVIEW':'ASSESS'}});
 const guided={...finding,classificationVersion:4,maintenanceCategoryCode:'MT03'};
 await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/create','requester',{...guided,priorityCode:''}),/Choose the priority/);
 await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/create','requester',{...guided,priorityCode:'INVALID-PRIORITY'}),/priority from the list/);
 const priorityRequest=await route(maintenanceRoutes,'/api/org/mnt/wr/create','requester',{...guided,priorityCode:l.priorities[0].code});
 assert.equal(snapshot(r+'/work_requests/'+priorityRequest.code).data.priorityCode,l.priorities[0].code);
 const editedPriority=l.priorities.at(-1);
 await route(maintenanceRoutes,'/api/org/mnt/wr/action','requester',{...finding,code:priorityRequest.code,action:'edit',priorityCode:editedPriority.code});
 assert.equal(snapshot(r+'/work_requests/'+priorityRequest.code).data.priorityCode,editedPriority.code);
 const priorityDetail=await route(maintenanceRoutes,'/api/org/mnt/wr/get','requester',{code:priorityRequest.code});
 assert.equal(priorityDetail.priorityCode,editedPriority.code);assert.equal(priorityDetail.priorityLabel,editedPriority.label);
 const wr=await createCurrentWorkRequest({title:'Temporary containment and permanent repair',description:'The conveyor seal leaks under normal operating conditions.',priorityCode:l.priorities[0].code});
 await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:wr.code,action:'start_review'});
 const current=snapshot(r+'/work_requests/'+wr.code).data;
 const item=master.fc.categories.flatMap(c=>c.subcategories.flatMap(s=>s.items)).find(i=>!i.requiresFreeText&&i.suggestedFailureModeCodes.length);
 const modeCode=item.suggestedFailureModeCodes.find(c=>!master.fm.categories.flatMap(g=>g.subcategories.flatMap(s=>s.items)).find(v=>v.code===c)?.requiresFreeText);
 const action=(code,durability,scope,expectedEnd)=>({code,durability,scope,expectedStart:date,expectedEnd});
 const firstAction=action('SOL-013-02','temporary','Approved temporary containment pending replacement',date);
 const permanentAction=action('SOL-002-01','permanent','Replace failed component and verify required function','2099-12-31');
 const classification={technicalEvaluation:'The assembly has lost its required containment function.',assemblyId:current.assemblyId||'',severityCode:l.criticality[0].code,priorityCode:'INVALID-PRIORITY',failureDiagnostics:{releaseId:master.id,indications:[{code:item.code,evidence:[{code:item.diagnosticMethods[0].code,result:'Observed and recorded the abnormal condition at the equipment'}]}],modeCode,status:'suspected'},solutionPlan:[firstAction,permanentAction]};
 const body={code:wr.code,action:'confirm_review',maintenanceTypeCode:plannedHeader.maintenanceTypeCode,classification};
 await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{code:wr.code,action:'save_conversion_draft',classification});
 assert.equal(snapshot(r+'/work_requests/'+wr.code).data.woCode||'','');
 const before=(await listDocs(r+'/work_orders')).length;
 await assert.rejects(()=>route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',{...body,classification:{...classification,solutionPlan:[firstAction]}}),/permanent/);
 assert.equal((await listDocs(r+'/work_orders')).length,before);
 const result=await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',body);
 assert.equal(result.woCodes.length,2);assert.equal(result.woCodes[1],result.woCodes[0]+'_1');
 assert.equal((await listDocs(r+'/work_orders')).length,before+2);
 const a=snapshot(r+'/work_orders/'+result.woCodes[0]).data,b=snapshot(r+'/work_orders/'+result.woCodes[1]).data;
 assert.equal(a.priorityCode,l.priorities[0].code);assert.equal(b.priorityCode,l.priorities[0].code);assert.equal(a.solutionDurability,'temporary');assert.equal(b.solutionDurability,'permanent');assert.deepEqual(a.permanentFollowUpCodes,[b.code]);
 assert.equal(a.expectedEnd,date);assert.equal(b.expectedEnd,'2099-12-31');assert.equal(a.conversionClassification,true);assert.equal(b.conversionClassification,true);
 assert.deepEqual(a.assessmentTasks,[]);assert.deepEqual(b.assessmentTasks,[]);
 await route(maintenanceRoutes,'/api/org/mnt/wo/action','assessor',{code:a.code,action:'save_assessment_draft',tasks:[]});
 assert.ok(snapshot(r+'/work_orders/'+a.code).data.assessmentDraft);assert.equal(snapshot(r+'/work_orders/'+b.code).data.assessmentDraft,undefined);
 const retry=await route(maintenanceRoutes,'/api/org/mnt/wr/action','assessor',body);assert.deepEqual(retry.woCodes,result.woCodes);
 const read=context('requester',{code:wr.code});read.role='org_user';read.permissions=['MNT.WR.create'];read.directPermissions=['MNT.WR.create'];read.grants=[];
 const tracking=await maintenanceRoutes['POST /api/org/mnt/wr/get'][0](read);assert.equal(tracking.linkedOrders.length,2);assert.ok(tracking.linkedOrders.every(o=>!o.canOpen));assert.equal(tracking.can.toAssessment,false);
}

// The no-incident confirmation also has a separate successful, explicit path.
import { safetyDeclaration } from '../../backend/maintenanceDomain.ts';
safetyDeclaration({ declaration: 'none', noIncidentsConfirmed: true });
console.log(
    'maintenance scenario passed: request, task assessment, conversion, shortages, reservation, material creation/approval, procurement, planner readiness, Chart of Authority cost approval, equipment windows and revisions, feedback, partial consumption, returns, BOM, incident, safety closure, configuration cleanup and denial paths',
);
