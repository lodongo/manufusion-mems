import test from 'node:test';
import assert from 'node:assert/strict';
import {OPENING_STOCK_BATCH_LIMIT,openingStockStatus,openingStockValue,openingStockBatchWrites} from '../../src/shared/openingStockValuation.ts';
test('opening valuation uses only the unvalued quantity and standard price',()=>{
 assert.equal(openingStockValue({gap:1600,standardUnitCost:52350}),83760000);
 assert.equal(openingStockValue({gap:10,standardUnitCost:2.555}),25.55);
 assert.equal(openingStockStatus({gap:0,standardUnitCost:10}),'valued');
 assert.equal(openingStockStatus({gap:-1,standardUnitCost:10}),'discrepancy');
 for(const standardUnitCost of [null,0,-2,NaN,Infinity])assert.equal(openingStockStatus({gap:1,standardUnitCost}),'missing');
 assert.equal(openingStockValue({gap:0.0001,standardUnitCost:0.01}),null);
});
test('warehouse batch fits journal lines and explicitly accounts for atomic writes',()=>{
 assert.ok(OPENING_STOCK_BATCH_LIMIT+1<=300);
 assert.equal(openingStockBatchWrites(250,10),274);
 assert.ok(openingStockBatchWrites(250,125)>490);
});
