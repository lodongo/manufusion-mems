import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canEnhanceSingleSelect, confirmableOption, filterSelectionOptions} from '../../src/lib/selectionPolicy.ts';

const options=[
    {value:'',label:'None',disabled:false},
    {value:'WH-001',label:'Main warehouse',group:'Kenya',disabled:false},
    {value:'WH-002',label:'Quarantine',group:'Kenya',disabled:true},
    {value:'WH-003',label:'Secondary warehouse',group:'Uganda',disabled:false}
];
test('only connected, enabled, ordinary single-choice selects are enhanced',()=>{
    const state={connected:true,disabled:false,multiple:false,size:0,native:false};
    assert.equal(canEnhanceSingleSelect(state),true);
    assert.equal(canEnhanceSingleSelect({...state,size:1}),true);
    for(const override of [{connected:false},{disabled:true},{multiple:true},{size:4},{native:true}])assert.equal(canEnhanceSingleSelect({...state,...override}),false);
});
test('explicit blank value is valid when enabled but missing and disabled values are not',()=>{
    assert.equal(confirmableOption(options,'')?.label,'None');
    assert.equal(confirmableOption(options,null),undefined);
    assert.equal(confirmableOption(options,'WH-002'),undefined);
    assert.equal(confirmableOption(options,'missing'),undefined);
    assert.equal(confirmableOption(options,'WH-001')?.label,'Main warehouse');
});
test('search matches code, label or group without changing selection or options',()=>{
    assert.deepEqual(filterSelectionOptions(options,'  kenya ').map(o=>o.value),['WH-001','WH-002']);
    assert.deepEqual(filterSelectionOptions(options,'wh-003').map(o=>o.value),['WH-003']);
    assert.deepEqual(filterSelectionOptions(options,'warehouse').map(o=>o.value),['WH-001','WH-003']);
    assert.deepEqual(filterSelectionOptions(options,'missing'),[]);
    assert.equal(filterSelectionOptions(options,'').length,4);
});
test('revalidate staged option if its availability changes',()=>{
    const updated=options.map(o=>o.value==='WH-001'?{...o,disabled:true}:o);
    assert.equal(confirmableOption(updated,'WH-001'),undefined);
    assert.equal(confirmableOption(options,'WH-001')?.value,'WH-001');
});
