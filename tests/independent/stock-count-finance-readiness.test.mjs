import test from 'node:test';
import assert from 'node:assert/strict';
import {stockCountValuationIssue,stockCountApprovalChanged} from '../../backend/stockTakeFinanceReadiness.ts';
test('stock count loss needs enough valued quantity and a financial cost',()=>{
 assert.equal(stockCountValuationIssue(-1586,0,0),'Insufficient financially valued quantity');
 assert.equal(stockCountValuationIssue(-1586,2000,10),'');
 assert.equal(stockCountValuationIssue(5,0,0),'Missing financial unit cost');
 assert.equal(stockCountValuationIssue(5,0,10),'');
 assert.equal(stockCountApprovalChanged(0,15860),true);
 assert.equal(stockCountApprovalChanged(15860,15860),false);
});
