import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pmNeedsPlanning,pmPastUnassigned} from '../../backend/maintenancePmPlanningScope.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const zone='Africa/Nairobi',before=Date.parse('2026-12-07T07:59:00Z'),after=Date.parse('2026-12-07T08:01:00Z');
const d={source:'preventive_maintenance',status:'planning',pmOccurrences:[{id:'t',taskId:'t',dueAt:'2026-12-07T08:00:00Z',scheduledStart:'2026-12-07',scheduledEnd:'2026-12-07'}]};
test('current available calls only; planned, terminal, issued or elapsed work is not in the planning queue',()=>{
 assert.equal(pmNeedsPlanning(d,'t',zone,before),true);
 assert.equal(pmNeedsPlanning(d,'t',zone,after),false);
 assert.equal(pmNeedsPlanning({...d,status:'completed'},'t',zone,before),false);
 assert.equal(pmNeedsPlanning({...d,taskWindows:{t:'w'}},'t',zone,before),false);
 assert.equal(pmNeedsPlanning({...d,taskExecution:{t:{status:'not_executed'}}},'t',zone,before),false);
 assert.equal(pmNeedsPlanning({...d,pmPaper:{issuedAt:'2026-12-07T07:00:00Z'}},'t',zone,before),false);
 assert.equal(pmPastUnassigned(d,'t',zone,after),true);
 assert.equal(pmPastUnassigned(d,'t',zone,before),false);
});
test('proposal pagination uses frozen session time and automatic bounded restart before business writes',()=>{
 const api=read('backend/maintenancePmPortfolio.ts'),ui=read('src/org/MntPmCommonPlan.tsx');
 assert.match(api,/scopeNow=session\?Number\(session.data.startedAt\):now/);
 assert.match(api,/pmPastUnassigned\(w,tid,zone,scopeNow\)/);
 assert.match(api,/session.data.fingerprint!==fingerprint/);
 assert.match(ui,/attempt<3/);
 assert.match(ui,/stillPending/);
 assert.match(ui,/expiredDuringAdoption/);
 assert.match(read('backend/maintenanceOperations.ts'),/pmPendingScheduleIds/);
});
test('test-mode cleanup checks actual dependent documents rather than treating uncommitted planned resources as transactions',()=>{
 const api=read('backend/maintenancePmScheduleDeletion.ts');
 assert.match(api,/await requireCleanupAuthorization\(ctx\)/);
 assert.match(api,/pmOrderOwnership/);
 assert.match(api,/protectedCollections=.*goods_issues.*fin_journal/);
 assert.match(api,/hasMaintenanceReference\(doc.data,code\)/);
 assert.doesNotMatch(api,/rows\(d.spares\).length\|\|rows\(d.services\).length/);
 assert.match(api,/maintenance_po_commitment/);
 assert.match(api,/inventory_movements/);
});
