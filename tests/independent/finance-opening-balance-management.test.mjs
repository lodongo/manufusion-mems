import test from 'node:test';
import assert from 'node:assert/strict';
import {migrationQuantities,migrationKey,openingEligibility,openingBatch} from '../../backend/openingBalanceManagement.ts';
test('opening inventory derives from go-live history and subtracts prior opening journals',()=>{
 const cut='2026-11-01T00:00:00Z',k=migrationKey('W','M');
 const history=migrationQuantities(cut,'W',[{status:'posted',materialId:'M',postedAt:'2026-10-01T00:00:00Z',balancesDelta:{physicalStock:100}},{status:'posted',materialId:'M',postedAt:'2026-11-02T00:00:00Z',balancesDelta:{physicalStock:25}}],[{type:'STK_OPEN',stockMovements:[{warehouseId:'W',materialId:'M',qtyM:400000}]}]);
 assert.equal(history.opening.get(k),1000000);assert.equal(history.posted.get(k),400000);
 assert.equal(openingEligibility({gap:60,standardUnitCost:2},1000000,400000,false).status,'ready');
 assert.equal(openingEligibility({gap:85,standardUnitCost:2},1000000,400000,false).status,'exception');
 assert.equal(openingEligibility({gap:60,standardUnitCost:null},1000000,400000,false).status,'missing');
 assert.equal(openingEligibility({gap:0,standardUnitCost:2},1000000,1000000,false).status,'valued');
 assert.equal(openingEligibility({gap:5,standardUnitCost:2},0,0,false).status,'exception');
});
test('consolidated batch respects distinct warehouse balances and atomic posting limit',()=>{
 const rows=Array.from({length:300},(_,i)=>({warehouseId:'W'+i,materialId:'M',glCode:'A'+i}));
 const batch=openingBatch(rows,'CLEAR');
 assert.ok(batch.length<250);assert.ok(4+batch.length+batch.length+1+batch.length+1<=480);
 assert.equal(openingBatch(rows.slice(0,2),'CLEAR').length,2);
});
