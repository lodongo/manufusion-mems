import test from 'node:test';
import assert from 'node:assert/strict';
import {historicalStockValues,journalStockMovements} from '../../backend/historicalStockValuation.ts';
const stock={warehouseId:'W',materialId:'M',glCode:'INV',valueC:15000};
const line=(side,amount,qty,glCode='INV',ccId='W')=>({side,amount,qty,glCode,ccId,materialId:'M'});
const journal=(id,period,type,lines,extra={})=>({id,data:{fy:2026,period,type,postedAt:'t'+period,lines,...extra}});
const base={fy:2026,no:2,stocks:[stock],inventoryAccounts:new Set(['INV']),fallbackGl:'INV',laterMarkers:[]};
test('P02 reconstructs valuation by reversing later signed stock postings, not by copying ledger balance',()=>{
 const journals=[journal('receipt',3,'GR_STOCK',[line('D',100,10)]),journal('issue',4,'GI_CC',[line('D',40,4,'EXP','CC'),line('C',40,-4)],{source:{kind:'goods_issue'},trace:{warehouseId:'W'}})];
 const result=historicalStockValues({...base,journals,laterMarkers:[{fy:2026,no:3,at:'t3'},{fy:2026,no:4,at:'t4'}]});
 assert.equal(result.get('W|INV'),9000);
 assert.equal(historicalStockValues({...base,no:4,journals}).get('W|INV'),15000);
});
test('opening stock, count adjustments and accounting-only receipt repost are distinguished',()=>{
 const journals=[journal('opening',3,'STK_OPEN',[line('D',150,15)]),journal('repost',4,'GR_STOCK',[line('D',30,3)],{sourceKey:'GRP_x'}),journal('count',5,'ST_ADJ',[line('D',20,-2,'DIFF'),line('C',20,-2)])];
 assert.equal(historicalStockValues({...base,stocks:[{...stock,valueC:13000}],journals}).get('W|INV'),0);
});
test('new exact atomic deltas override legacy lines, and missing historical evidence fails closed',()=>{
 const j=journal('new',3,'GR_STOCK',[],{stockMovements:[{warehouseId:'W',materialId:'M',glCode:'INV',valueC:5000}]});
 assert.equal(historicalStockValues({...base,journals:[j]}).get('W|INV'),10000);
 assert.throws(()=>historicalStockValues({...base,journals:[],laterMarkers:[{fy:2026,no:3,at:'missing'}]}),/no traceable journal/);
 assert.throws(()=>historicalStockValues({...base,journals:[{...j,data:{...j.data,stockMovements:[{warehouseId:'W',materialId:'M',glCode:'OTHER',valueC:5000}]}}]}),/account changed/);
 assert.throws(()=>journalStockMovements('bad',{type:'ST_ADJ',lines:[line('D',5,1)]},base.inventoryAccounts),/paired/);
});
