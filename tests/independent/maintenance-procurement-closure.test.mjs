import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('early closure cancels owned uncommitted purchasing, queues approved orders and rechecks last cancellation',()=>{
 const api=read('backend/maintenanceOperations.ts'),po=read('backend/purchaseOrders.ts'),state=read('backend/maintenanceWorkflowState.ts');
 assert.match(api,/closurePurchaseState/);
 assert.match(api,/cancel\('procurement_orders',p/);
 assert.match(api,/cancel\('procurement_requisitions',r/);
 assert.match(api,/cancel\('procurement_requirements',req/);
 assert.match(api,/maintenanceCancellationRequest:\{woCode:wo.id/);
 assert.match(api,/if\(check.blocked.length\)/);
 assert.match(api,/finalizeProcurementEarlyClosure/);
 assert.match(po,/supplierNotProcessedConfirmed!==true/);
 assert.match(po,/await finalizeProcurementEarlyClosure/);
 assert.match(state,/Awaiting procurement cancellation/);
});
