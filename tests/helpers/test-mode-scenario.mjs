import assert from 'node:assert/strict';
import { seed, snapshot } from './maintenance-fixture.ts';
import { TEST_MODE_DOC, bypass, clearTestModeCache, overrideActiveFor, readTestMode, testModeEnvironmentAllowed } from '../../backend/testModeCore.ts';
import { requireMaintenanceRole } from '../../backend/maintenanceAccess.ts';
import { approverCheck } from '../../backend/purchaseOrders.ts';

const org = 'test_mode_fixture';
const future = new Date(Date.now() + 3600_000).toISOString();
const past = new Date(Date.now() - 1000).toISOString();
const state = (over = {}) => ({ enabled: true, orgIds: [org], expiresAt: future, reason: 'Development end-to-end testing', enabledBy: 'S', enabledByEmail: 's@x', enabledAt: '', version: 1, ...over });

// ----- Environment gate: fail closed -----
delete process.env.MEMS_ENVIRONMENT;
delete process.env.MEMS_ALLOW_LIVE_DATA;
assert.equal(testModeEnvironmentAllowed(), false, 'no environment flag: test mode impossible');
assert.equal(overrideActiveFor(state(), org), false, 'a stored override has no effect outside development');
process.env.MEMS_ENVIRONMENT = 'production';
assert.equal(overrideActiveFor(state(), org), false);
process.env.MEMS_ENVIRONMENT = 'development';
assert.equal(overrideActiveFor(state(), org), true);
process.env.MEMS_ALLOW_LIVE_DATA = 'true';
assert.equal(overrideActiveFor(state(), org), false, 'live data flag disables test mode');
delete process.env.MEMS_ALLOW_LIVE_DATA;
assert.equal(overrideActiveFor(state({ expiresAt: past }), org), false, 'expired override is off');
assert.equal(overrideActiveFor(state({ enabled: false }), org), false);
assert.equal(overrideActiveFor(state({ orgIds: ['other_org'] }), org), false, 'only named tenants');
assert.equal(overrideActiveFor(state({ expiresAt: 'not-a-date' }), org), false);

seed(TEST_MODE_DOC, state());
clearTestModeCache();
assert.equal((await readTestMode()).enabled, true);

// ----- bypass(): only with ctx.testMode, records each rule once -----
const plain = { bypassed: [] };
assert.equal(bypass(plain, 'x.rule'), false);
assert.deepEqual(plain.bypassed, []);
const tm = { testMode: true, bypassed: [] };
assert.equal(bypass(tm, 'x.rule'), true);
assert.equal(bypass(tm, 'x.rule'), true);
assert.deepEqual(tm.bypassed, ['x.rule']);

// ----- Maintenance job-role gate: holding is relaxed, configuration is not -----
seed(`organizations/${org}/maintenance_workflow_settings/default`, { version: 3, approverRoles: { 'MNT.WO.TECHNICAL_CLOSE': 'TM' } });
seed('users/ADMIN_01', { orgId: org, status: 'active', assignments: [] });
const admin = (testMode) => ({ uid: 'ADMIN_01', orgId: org, role: 'org_super_admin', me: snapshot('users/ADMIN_01'), permissions: ['*'], directPermissions: ['*'], grants: [], testMode, bypassed: [] });
await assert.rejects(() => requireMaintenanceRole(admin(false), 'MNT.WO.TECHNICAL_CLOSE', ['SITE']), /job role TM is required at this location\. Organization super admins are not exempt/);
const relaxed = admin(true);
const gate = await requireMaintenanceRole(relaxed, 'MNT.WO.TECHNICAL_CLOSE', ['SITE']);
assert.equal(gate.role, 'TM');
assert.deepEqual(relaxed.bypassed, ['mnt.gate.MNT.WO.TECHNICAL_CLOSE']);
await assert.rejects(() => requireMaintenanceRole(admin(true), 'MNT.HANDOVER', ['SITE']), /Configure MNT.HANDOVER/, 'unconfigured gates still block');

// ----- PO chart of authority: identity checks relaxed, status checks kept -----
const po = { status: 'pending_approval', createdBy: 'ADMIN_01', approval: { steps: [{ level: 'L1', title: 'Manager', positionCode: 'MGR', positionTitle: 'Manager', status: 'pending', by: '' }] } };
assert.equal(approverCheck(admin(false), po).ok, false, 'preparer cannot approve without test mode');
const poCtx = admin(true);
const check = approverCheck(poCtx, po);
assert.equal(check.ok, true);
assert.equal(check.testMode, true);
assert.equal(approverCheck(admin(true), { ...po, status: 'open' }).ok, false, 'status is never relaxed');

// Finance configuration and repeated authority levels: preview is pure, actual decisions log skipped controls.
const {cannotDecide,financeTestOverride}=await import('../../backend/finCore.ts');
const financeRequest={type:'corp.budget.policy',status:'pending',makerUid:'ADMIN_01',approvePerm:'FIN.setup.approve',leId:'LE',steps:[{level:'L1',positionCode:'MGR',positionTitle:'Manager',status:'pending'},{level:'L0',status:'approved',by:'ADMIN_01'}]};
const units=new Map(),scope={all:true,ids:new Set()};
assert.match(cannotDecide(admin(false),financeRequest,units,scope),/submitted/);
const financeCtx=admin(true);
assert.equal(cannotDecide(financeCtx,financeRequest,units,scope),'');
assert.deepEqual(financeCtx.bypassed,[],'preview never logs a bypass');
assert.equal(cannotDecide(financeCtx,financeRequest,units,scope,true),'');
assert.deepEqual(financeCtx.bypassed,['finance.approval.maker_checker','finance.approval.position','finance.approval.distinct_approvers']);
assert.match(cannotDecide(financeCtx,{...financeRequest,status:'approved'},units,scope),/not waiting/);
assert.equal(financeTestOverride({...financeCtx,role:'org_admin'}),false);
process.env.MEMS_ENVIRONMENT='production';
assert.equal(financeTestOverride(financeCtx),false);
assert.match(cannotDecide(financeCtx,financeRequest,units,scope),/submitted/);
process.env.MEMS_ENVIRONMENT='development';

// ----- Safety bypass of WO assessment and planning: super admin + test mode only, typed, timed, audited -----
{
    const { maintenanceSafetyBypassRoutes: sb, safetyBypassActive, relaxSafety, SAFETY_BYPASS_PHRASE } = await import('../../backend/maintenanceSafetyBypass.ts');
    const setRoute = sb['POST /api/org/mnt/safety-bypass/set'][0], statusRoute = sb['POST /api/org/mnt/safety-bypass/status'][0];
    const as = (testMode, body = {}, extra = {}) => ({ ...admin(testMode), ...extra, body });
    const on = { enabled: true, hours: 24, reason: 'Exercise assessment without safety data', phrase: SAFETY_BYPASS_PHRASE, expectedVersion: 0 };
    assert.equal(await safetyBypassActive(admin(true)), false, 'off until switched on');
    await assert.rejects(() => setRoute(as(true, on, { role: 'org_admin' })), /super admin/);
    await assert.rejects(() => setRoute(as(false, on)), /test mode/i, 'never outside test mode');
    await assert.rejects(() => setRoute(as(true, { ...on, phrase: 'bypass' })), /Type BYPASS SAFETY/);
    await assert.rejects(() => setRoute(as(true, { ...on, hours: 25 })), /1 to 24 hours/);
    await assert.rejects(() => setRoute(as(true, { ...on, hours: 1.5 })), /1 to 24 hours/);
    await assert.rejects(() => setRoute(as(true, { ...on, reason: 'short' })), /reason/);
    await assert.rejects(() => setRoute(as(true, { ...on, expectedVersion: 3 })), /changed/);
    const enabled = await setRoute(as(true, on));
    assert.ok(Date.parse(enabled.expiresAt) <= Date.parse(future), 'the bypass never outlasts test mode');
    assert.equal(snapshot(`organizations/${org}/maintenance_settings/safety_bypass`).data.version, 1);
    assert.equal(await safetyBypassActive(admin(true)), true);
    assert.equal(await safetyBypassActive(admin(false)), false, 'super admin outside test mode: gates apply');
    assert.equal(await safetyBypassActive({ ...admin(true), role: 'org_admin' }), false, 'other users: gates apply');
    const st = await statusRoute(as(true));
    assert.equal(st.active, true); assert.equal(st.appliesToMe, true);
    assert.equal((await statusRoute(as(false, {}, { role: 'org_user' }))).appliesToMe, false);
    const relaxedCtx = admin(true);
    assert.equal(relaxSafety(true, relaxedCtx, 'assessment.loto'), true);
    assert.deepEqual(relaxedCtx.bypassed, ['mnt.safety_bypass.assessment.loto'], 'each relaxed gate is recorded for the test mode audit');
    assert.equal(relaxSafety(false, admin(true), 'assessment.loto'), false);
    assert.equal(relaxSafety(true, admin(false), 'assessment.loto'), false, 'no relaxation without ctx.testMode');
    // A task with no equipment safety record: refused normally, accepted as an empty, marked snapshot under the bypass.
    const { equipmentTaskSafetySnapshot } = await import('../../backend/safEquipment.ts');
    const { validateAssessmentTasks } = await import('../../backend/maintenanceTaskAssessment.ts');
    const { safetyBypassInForce } = await import('../../backend/maintenanceSafetyBypass.ts');
    await assert.rejects(() => equipmentTaskSafetySnapshot(admin(true), 'EQ_1', { title: 'Replace bearing' }), /Select an equipment task in Safety/);
    await assert.rejects(() => equipmentTaskSafetySnapshot(admin(true), 'EQ_1', { title: 'Replace bearing', registryTaskId: 'TSK_000000001', registryVersion: 1 }), /Add the task to the equipment safety register/);
    const bypassedSnapshot = await equipmentTaskSafetySnapshot(admin(true), 'EQ_1', { title: 'Replace bearing' }, { allowIncomplete: () => true });
    assert.equal(bypassedSnapshot.safetyBypassed, true, 'the bypassed snapshot is marked');
    assert.equal(bypassedSnapshot.taskId, '');
    assert.deepEqual(bypassedSnapshot.inheritedRisks, []);
    await assert.rejects(() => equipmentTaskSafetySnapshot(admin(true), 'EQ_1', { title: 'Replace bearing' }, { allowIncomplete: () => false }), /Select an equipment task/, 'no bypass: still refused');
    // Work request assessment: a task without its risk assessment passes only when the bypass names it.
    const plainTask = { id: 'T1', description: 'Replace the drive bearing', subtasks: ['Remove guard', 'Replace bearing'], spares: [], services: [], risk: [] };
    assert.throws(() => validateAssessmentTasks([plainTask]), /complete a risk assessment/);
    assert.equal(validateAssessmentTasks([plainTask], new Set(['T1'])).length, 1);
    assert.equal(await safetyBypassInForce(org), true, 'in force for the organization while on');
    // Ending test mode ends the bypass at once, whatever the stored expiry.
    seed(TEST_MODE_DOC, state({ enabled: false })); clearTestModeCache();
    assert.equal(await safetyBypassActive(admin(true)), false);
    assert.equal(await safetyBypassInForce(org), false, 'recorded bypasses stop counting when test mode ends');
    seed(TEST_MODE_DOC, state()); clearTestModeCache();
    assert.equal(await safetyBypassActive(admin(true)), true);
    // Expired: off.
    seed(`organizations/${org}/maintenance_settings/safety_bypass`, { ...snapshot(`organizations/${org}/maintenance_settings/safety_bypass`).data, expiresAt: past });
    assert.equal(await safetyBypassActive(admin(true)), false);
    // Switching off needs only the reason (allowed outside test mode, so it can always be stopped).
    await setRoute(as(false, { enabled: false, reason: 'Testing finished for today', expectedVersion: 1 }));
    assert.equal(snapshot(`organizations/${org}/maintenance_settings/safety_bypass`).data.enabled, false);
    assert.equal(await safetyBypassActive(admin(true)), false);
}

console.log('test mode scenario passed: fail-closed environment gate, expiry, tenant scope, audited bypass, job-role gates and chart-of-authority identity checks');


// Permanent maintenance deletions: production, tenant, role, typed ID, linked records and durable audit.
const {purgeTestMaintenance,listTestMaintenanceDeletion}=await import('../../backend/maintenanceTestDeletion.ts');
const base='organizations/'+org,order='WO00000801',request='WR00000801',assessment='ASSM_00000801';
const actor={uid:'ADMIN_01',email:'admin@example.test'};
const {setCleanupAuthorization}=await import('../../backend/maintenanceCleanupAuthorization.ts');
const {setPlatformCleanup,cleanupPlatformPath,cleanupPlatformActive,CLEANUP_PLATFORM_PHRASE}=await import('../../backend/maintenanceCleanupPlatform.ts');
seed('organizations/'+org,{status:'active',name:'Test tenant'});
const platformCtx=(enabled,expectedVersion,extra={})=>({uid:'MEMS_ADMIN',role:'super_admin',actor:{email:'admin@manufusion.com'},body:{orgId:org,enabled,expectedVersion,reason:'Testing permanent record cleanup',confirmation:CLEANUP_PLATFORM_PHRASE,...extra}});
let cleanupToken='';const authTime=Math.floor(Date.now()/1000);
const ctx=(kind,code,extra={})=>({...admin(true),actor,claims:{authTime},...extra,body:{kind,code,confirm:code,reason:'Remove end-to-end test fixture',cleanupToken,...extra.body}});
await assert.rejects(()=>setCleanupAuthorization(ctx('order','',{body:{enabled:true,confirm:'wrong'}})),/ENABLE CLEANUP/);
await assert.rejects(()=>purgeTestMaintenance(ctx('order','WO00000001')),/Enable Database Cleanup separately/);
await assert.rejects(()=>setCleanupAuthorization(ctx('order','',{body:{enabled:true,confirm:'ENABLE CLEANUP'}})),/MEMS Admin/);
await assert.rejects(()=>setPlatformCleanup({...platformCtx(true,0),role:'mems_support'}),/Super Admin/);
await assert.rejects(()=>setPlatformCleanup(platformCtx(true,0,{orgId:'wrong_org'})),/active Test Mode/i);
await assert.rejects(()=>setPlatformCleanup(platformCtx(true,0,{confirmation:'wrong'})),/ENABLE DATABASE CLEANUP/);
assert.equal((await setPlatformCleanup(platformCtx(true,0))).enabled,true);
await assert.rejects(()=>setPlatformCleanup(platformCtx(true,0)),/changed/);
assert.equal(cleanupPlatformActive(snapshot(cleanupPlatformPath(org)).data,state({version:2}),org),false);
assert.equal(cleanupPlatformActive(snapshot(cleanupPlatformPath(org)).data,state(),org,Date.now()+3600_000),false);
cleanupToken=(await setCleanupAuthorization(ctx('order','',{body:{enabled:true,confirm:'ENABLE CLEANUP'}}))).cleanupToken;
assert.match(cleanupToken,/^[a-f0-9]{64}$/);
await assert.rejects(()=>purgeTestMaintenance(ctx('order','WO00000001',{claims:{authTime:authTime+1}})),/Enable Database Cleanup separately/);
seed(base+'/work_orders/'+order,{code:order,title:'Test WO',status:'closed',wrCode:request});
seed(base+'/work_requests/'+request,{code:request,title:'Test WR',status:'closed',woCode:order,assessmentCode:assessment});
seed(base+'/work_assessments/'+assessment,{code:assessment,workRequestCode:request,status:'converted',woCode:order});
await assert.rejects(()=>purgeTestMaintenance(ctx('order',order,{testMode:false})),/active development Test Mode/i);
await assert.rejects(()=>purgeTestMaintenance(ctx('order',order,{role:'org_user'})),/Super Admin/i);
process.env.MEMS_ENVIRONMENT='production';
await assert.rejects(()=>purgeTestMaintenance(ctx('order',order)),/active development Test Mode/i);
process.env.MEMS_ENVIRONMENT='development';
await assert.rejects(()=>purgeTestMaintenance(ctx('order',order,{orgId:'wrong_org'})),/Enable Database Cleanup separately/i);
await assert.rejects(()=>purgeTestMaintenance(ctx('order',order,{body:{kind:'order',code:order,confirm:'wrong',reason:'Remove test record'}})),/exact record number/i);
await assert.rejects(()=>purgeTestMaintenance(ctx('request',request)),/linked records/i);
const child=order+'_1';
seed(base+'/work_orders/'+child,{code:child,parentWoCode:order,rootWoCode:order,status:'planning'});
await assert.rejects(()=>purgeTestMaintenance(ctx('order',order)),/linked records/i);
await purgeTestMaintenance(ctx('order',child));
assert.equal(snapshot(base+'/work_orders/'+child),null);
seed(base+'/goods_issues/GI00000001',{workOrderId:order});
await assert.rejects(()=>purgeTestMaintenance(ctx('order',order)),/goods_issues/i);
assert.ok(snapshot(base+'/work_orders/'+order));
assert.equal(snapshot(base+'/maintenance_deletion_audit/order_'+order),null);
const {deleteDoc}=await import('./maintenance-fixture.ts');await deleteDoc(base+'/goods_issues/GI00000001');
await purgeTestMaintenance(ctx('order',order));
assert.equal(snapshot(base+'/work_orders/'+order),null);
assert.equal(snapshot(base+'/work_requests/'+request).data.woCode,'');
assert.equal(snapshot(base+'/work_assessments/'+assessment).data.woCode,'');
const audit=snapshot(base+'/maintenance_deletion_audit/order_'+order).data;
assert.equal(audit.deletedBy,'ADMIN_01');assert.equal(audit.reason,'Remove end-to-end test fixture');assert.equal(audit.status,'closed');assert.equal(audit.testMode,true);
await purgeTestMaintenance(ctx('assessment',assessment));
assert.equal(snapshot(base+'/work_assessments/'+assessment),null);
assert.equal(snapshot(base+'/work_requests/'+request).data.assessmentCode,'');
await purgeTestMaintenance(ctx('request',request));
assert.equal(snapshot(base+'/work_requests/'+request),null);
assert.equal((await listTestMaintenanceDeletion(ctx('request',request))).trail.length,4);
await assert.rejects(()=>purgeTestMaintenance(ctx('request',request)),/does not exist/i);
console.log('permanent maintenance deletion scenario passed');


// Select multiple test cases, expand dependencies and remove ordinary tenant/platform audit copies atomically.
const {previewBulkTestMaintenance,purgeBulkTestMaintenance}=await import('../../backend/maintenanceTestDeletion.ts');
const w1='WO00000820',w2='WO00000821',w3='WO00000822',q1='WR00000820',a1='ASSM_00000820';
seed(base+'/work_orders/'+w1,{code:w1,status:'closed',wrCode:q1});
seed(base+'/work_orders/'+w1+'_1',{code:w1+'_1',rootWoCode:w1,parentWoCode:w1,wrCode:q1,status:'closed'});
seed(base+'/work_orders/'+w2,{code:w2,status:'planning'});
seed(base+'/work_orders/'+w3,{code:w3,status:'planning'});
seed(base+'/work_requests/'+q1,{code:q1,woCode:w1,assessmentCode:a1,status:'closed'});
seed(base+'/work_assessments/'+a1,{code:a1,woCode:w1,workRequestCode:q1,status:'converted'});
seed(base+'/asset_task_proposals/P1',{woCode:w1,status:'pending_validation'});
seed(base+'/asset_task_proposals/P2',{woCode:w1,status:'approved'});
seed(base+'/asset_task_templates/template',{validatedFrom:'P2',status:'approved'});
seed(base+'/inventory_reservations/R1',{workOrderId:w1,qty:2,status:'active'});
seed(base+'/material_journal/MR_R1_1',{workOrderId:w1,type:'MAINTENANCE_RESERVATION',balancesDelta:{reservedStock:2}});
seed(base+'/safety_incidents/INC1',{woCode:w1,status:'open'});
seed(base+'/maintenance_windows/WIN1',{workOrderIds:[w1,w2],tasks:[{woCode:w1},{woCode:w2}]});
seed(base+'/audit_events/A1',{category:'maintenance',action:'mnt.wo.created',orgId:org,targetLabel:w1});
seed('audit_events/A2',{category:'maintenance',action:'mnt.wo.created',orgId:org,targetLabel:w1});
seed('audit_events/A3',{category:'maintenance',action:'mnt.wo.created',orgId:'different_org',targetLabel:w1});
seed(base+'/audit_events/A4',{category:'maintenance',action:'mnt.test.permanent_delete',orgId:org,targetLabel:w1});
seed(base+'/audit_events/A5',{category:'auth',action:'login',orgId:org,targetLabel:w1});
const bulkCtx=(records,extra={})=>({...admin(true),actor,claims:{authTime},body:{records,reason:'Clean up end to end test cases',confirm:'DELETE TEST DATA',cleanupToken,...extra}});
const roots=[{kind:'order',code:w1},{kind:'order',code:w2}];
const shared=await previewBulkTestMaintenance(bulkCtx([roots[0]]));assert.ok(shared.blockers.some(x=>x.includes('Shared maintenance record')));
seed(base+'/goods_issues/GI_TEST',{workOrderId:w1});
let blocked=await previewBulkTestMaintenance(bulkCtx(roots));assert.ok(blocked.blockers.some(x=>x.includes('goods_issues')));
await assert.rejects(()=>purgeBulkTestMaintenance(bulkCtx(roots,{fingerprint:blocked.fingerprint})),/Cleanup blocked/);
await deleteDoc(base+'/goods_issues/GI_TEST');
let preview=await previewBulkTestMaintenance(bulkCtx(roots));
assert.equal(preview.records.length,5);assert.deepEqual(preview.blockers,[]);assert.ok(preview.retained.includes('asset_task_proposals/P2'));
assert.ok(!preview.counts.audit_events&&!preview.counts['@platform/audit_events'],'a cleanup never touches the audit trail');
seed(base+'/asset_task_proposals/P3',{woCode:w1,status:'pending_validation'});
await assert.rejects(()=>purgeBulkTestMaintenance(bulkCtx(roots,{fingerprint:preview.fingerprint})),/changed since preview/);
preview=await previewBulkTestMaintenance(bulkCtx(roots));
const result=await purgeBulkTestMaintenance(bulkCtx(roots,{fingerprint:preview.fingerprint}));
for(const path of ['work_orders/'+w1,'work_orders/'+w1+'_1','work_orders/'+w2,'work_requests/'+q1,'work_assessments/'+a1,'asset_task_proposals/P1','asset_task_proposals/P3','inventory_reservations/R1','material_journal/MR_R1_1','safety_incidents/INC1','maintenance_windows/WIN1'])assert.equal(snapshot(base+'/'+path),null,path);
assert.ok(snapshot('audit_events/A2')&&snapshot(base+'/audit_events/A1'));
for(const path of [base+'/work_orders/'+w3,base+'/asset_task_proposals/P2',base+'/asset_task_templates/template','audit_events/A3',base+'/audit_events/A4',base+'/audit_events/A5'])assert.ok(snapshot(path),path);
assert.equal(snapshot(base+'/maintenance_deletion_audit/order_'+w1).data.batchId,result.batchId);
assert.ok(snapshot(base+'/maintenance_cleanup_batches/'+result.batchId).data.deleted.includes('asset_task_proposals/P1'));
assert.equal((await setPlatformCleanup(platformCtx(false,1))).enabled,false);
await assert.rejects(()=>listTestMaintenanceDeletion(ctx('order',w3)),/Enable Database Cleanup separately/);
await setPlatformCleanup(platformCtx(true,2));
await assert.rejects(()=>listTestMaintenanceDeletion(ctx('order',w3)),/Enable Database Cleanup separately/);
cleanupToken=(await setCleanupAuthorization(ctx('order','',{body:{enabled:true,confirm:'ENABLE CLEANUP'}}))).cleanupToken;
assert.ok((await listTestMaintenanceDeletion(ctx('order',w3))).records.some(r=>r.code===w3));
console.log('bulk test cleanup scenario passed');
