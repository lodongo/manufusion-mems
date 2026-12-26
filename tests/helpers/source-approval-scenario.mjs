import assert from 'node:assert/strict';
import { seed } from './maintenance-fixture.ts';
import { sourceApproval } from '../../backend/sourceApproval.ts';

// A need that was approved where it came from is not approved twice, unless something changed.
const org = 'srcap', r = 'organizations/' + org, wo = 'WO00000001';
seed(`${r}/work_orders/${wo}`, { assessmentTasksVersion: 2, assessmentTasks: [{ id: 'T1', spares: [{ id: 'S1', qty: 4, unitCost: 100 }], services: [{ id: 'V1', expectedCost: 500 }] }], costApproval: { status: 'approved', requestId: 'FR1', version: 2, approvedBy: 'BOSS', approvedByName: 'Boss' } });
seed(`${r}/fin_requests/FR1`, { payload: { estimate: { labour: 900, spares: 400, services: 500, allowance: 50 } } });
const need = (more = {}, line = {}) => ({ source: 'maintenance', maintenanceSource: { woCode: wo, taskId: 'T1', resourceId: 'S1', key: 'K1' }, lines: [{ quantity: 4, budget: null, ...line }], ...more }), at = (d) => sourceApproval(org, d);
const ok = await at(need()); assert.deepEqual([ok.ok, ok.by, ok.cost], [true, 'BOSS', 400]);
assert.match((await at(need({}, { quantity: 5 }))).why, /above the assessment/); assert.match((await at(need({}, { budget: 5000 }))).why, /over the approved purchases/);
seed(`${r}/procurement_requirements/REQ1`, { source: 'maintenance', status: 'approved', approvalMode: 'source', sourceCost: 700, maintenanceSource: { woCode: wo, key: 'K2' } });
assert.match((await at(need())).why, /over the approved purchases/, 'all purchases of a work order count together');
seed(`${r}/work_orders/WO00000002`, { assessmentTasksVersion: 3, costApproval: { status: 'approved', version: 2 } });
assert.match((await at(need({ maintenanceSource: { woCode: 'WO00000002' } }))).why, /not approved yet/, 'a changed scope needs a new approval');
const rpl = (q) => at({ source: 'replenishment', plannedQuantity: 10, lines: [{ quantity: q }] }); assert.equal((await rpl(10)).ok, true); assert.equal((await rpl(12)).ok, false);
const plan = (q, by = 'EXEC') => at({ source: 'planning', planApproval: by ? { by } : null, lines: [{ quantity: q, planningSource: { firmedQuantity: 7 } }] }); assert.deepEqual([(await plan(7)).ok, (await plan(8)).ok, (await plan(7, '')).ok], [true, false, false]);
assert.equal((await at({ source: '', lines: [{ quantity: 1 }] })).ok, false, 'what a person raises is always decided by the manager');
console.log('source approval scenario passed');
