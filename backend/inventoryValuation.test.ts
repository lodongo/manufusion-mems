import test from 'node:test';
import assert from 'node:assert/strict';
import { unitPricePerStockUnit, convertStockCurrency, inventoryNumericField, procurementStandardCost } from './inventoryValuation';

test('supplier price is converted from metric tonnes to stock kilograms',()=>{
    assert.equal(unitPricePerStockUnit(50000,'UOM-01-003','UOM-01-002'),50);
    assert.equal(unitPricePerStockUnit(50000,'Metric tonne','Kilogram'),50);
    assert.equal(1600*unitPricePerStockUnit(50000,'UOM-01-003','UOM-01-002')!,80000);
});
test('same UOM uses entered cost even when the master is missing',()=>{
    assert.equal(unitPricePerStockUnit(50,'UOM-01-002','UOM-01-002',[]),50);
});
test('incompatible, ambiguous, missing, inactive, or invalid units cannot be valued',()=>{
    assert.equal(unitPricePerStockUnit(50000,'UOM-01-003','UOM-03-001'),null);
    assert.equal(unitPricePerStockUnit(100,'','UOM-01-002'),null);
    assert.equal(unitPricePerStockUnit(-1,'UOM-01-003','UOM-01-002'),null);
    assert.equal(unitPricePerStockUnit(100,'UOM-A','UOM-B',[
        {code:'UOM-A',baseUnit:'g',multiplier:1000,active:false},
        {code:'UOM-B',baseUnit:'g',multiplier:1},
    ]),null);
    assert.equal(unitPricePerStockUnit(100,'UOM-A','UOM-B',[
        {code:'UOM-A',baseUnit:'g',multiplier:0},
        {code:'UOM-B',baseUnit:'g',multiplier:1},
    ]),null);
    assert.equal(unitPricePerStockUnit(100,'UOM-A','UOM-B',[
        {code:'UOM-A',baseUnit:'L',multiplier:1},
        {code:'UOM-B',baseUnit:'g',multiplier:1},
    ]),null);
});
test('local and selected currency conversion uses configured USD-base quotations',()=>{
    const rates={KES:130,USD:1,EUR:0.9};
    assert.equal(convertStockCurrency(50000,'KES','KES',rates),50000);
    assert.equal(convertStockCurrency(50000,'KES','USD',rates),50000/130);
    assert.equal(convertStockCurrency(50,'USD','KES',rates),6500);
    assert.equal(convertStockCurrency(50,'USD','EUR',rates),45);
    assert.equal(convertStockCurrency(50,'USD','EUR',{}),null);
    assert.equal(convertStockCurrency(50,'','EUR',rates),null);
});

test('admin UoM records without multipliers use matching canonical PRC conversion only',()=>{
    const old=[
        {code:'UOM-01-003',label:'Metric tonne',active:true},
        {code:'UOM-01-002',label:'Kilogram',active:true},
    ];
    assert.equal(unitPricePerStockUnit(50000,'UOM-01-003','UOM-01-002',old),50);
    assert.equal(unitPricePerStockUnit(50000,'UOM-01-003','UOM-01-002',[
        {...old[0],active:false},old[1],
    ]),null);
});

test('persisted numeric procurement prices and stock limits are never mistaken for blank text',()=>{
    assert.equal(inventoryNumericField(50000),50000);
    assert.equal(inventoryNumericField(0),0);
    assert.equal(inventoryNumericField(100.25),100.25);
    assert.equal(inventoryNumericField('50,000.00'),50000);
    assert.equal(inventoryNumericField('0'),0);
    assert.equal(inventoryNumericField('  '),null);
    assert.equal(inventoryNumericField(undefined),null);
    assert.equal(inventoryNumericField(null),null);
    assert.equal(inventoryNumericField('not a price'),null);
    assert.equal(inventoryNumericField('1,00'),null);
    assert.equal(inventoryNumericField(Number.POSITIVE_INFINITY),null);
});

test('procurement standard cost drives opening stock and estimates without duplicate entry',()=>{
    const cost=procurementStandardCost({unitPrice:52350,purchaseUom:'Each',priceCurrency:'KES'},'Each','KES',{});
    assert.equal(cost,52350);
    assert.equal(1600*cost!,83760000);
    assert.equal(procurementStandardCost({unitPrice:'50,000',purchaseUom:'Metric tonne',priceCurrency:'USD'},'Kilogram','KES',{USD:1,KES:130}),6500);
    assert.equal(procurementStandardCost({unitPrice:50,priceCurrency:'USD'},'Each','KES',{}),null);
    assert.equal(procurementStandardCost({},'Each','KES',{}),null);
});
