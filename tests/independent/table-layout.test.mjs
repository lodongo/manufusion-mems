import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTableSorts, normalizeColumnWidths, normalizePinnedColumn, cycleTableSort, orderPinnedColumn } from '../../src/shared/tableLayout.ts';

test('legacy primary sort migrates; explicit empty sort wins', () => {
    assert.deepEqual(normalizeTableSorts(undefined,{col:'ref',dir:'asc'}),[{col:'ref',dir:'asc'}]);
    assert.deepEqual(normalizeTableSorts([],{col:'ref',dir:'asc'}),[]);
    assert.deepEqual(normalizeTableSorts(undefined,null),[]);
});
test('multi-sort filters invalid, duplicate and excessive values', () => {
    const values=[{col:'ref',dir:'asc'},{col:'ref',dir:'desc'},{col:'bad key',dir:'asc'},{col:'name',dir:'bad'},...Array.from({length:10},(_,i)=>({col:'c'+i,dir:'desc'}))];
    const result=normalizeTableSorts(values);
    assert.equal(result.length,5);
    assert.deepEqual(result[0],{col:'ref',dir:'asc'});
    assert.equal(result[4].col,'c3');
});
test('sort cycle preserves explicit priority and caps number of columns',()=>{
    const first=cycleTableSort([],'ref');
    const two=cycleTableSort(first,'status',true);
    assert.deepEqual(two,[{col:'ref',dir:'asc'},{col:'status',dir:'asc'}]);
    assert.deepEqual(cycleTableSort(two,'ref',true),[{col:'ref',dir:'desc'},{col:'status',dir:'asc'}]);
    assert.deepEqual(cycleTableSort([{col:'ref',dir:'desc'}],'ref'),[]);
    assert.deepEqual(cycleTableSort(two,'status'),[{col:'status',dir:'desc'}]);
    assert.equal(cycleTableSort(Array.from({length:5},(_,i)=>({col:'c'+i,dir:'asc'})),'six',true).length,5);
});
test('column widths are finite, bounded and reject unsafe keys',()=>{
    const result=normalizeColumnWidths(JSON.parse('{"small":10,"large":9999,"ok":183.7,"invalid":"120","__proto__":200,"constructor":160}'));
    assert.deepEqual({...result},{small:96,large:640,ok:184});
    assert.equal(normalizeColumnWidths({x:Infinity}).x,undefined);
});
test('pin ordering retains every visible column once without mutation',()=>{
    const order=['a','b','c'];
    assert.deepEqual(orderPinnedColumn(order,'c'),['c','a','b']);
    assert.deepEqual(order,['a','b','c']);
    assert.deepEqual(orderPinnedColumn(order,'missing'),order);
    assert.equal(normalizePinnedColumn('bad key'),null);
    assert.equal(normalizePinnedColumn('fx_123'), 'fx_123');
});
