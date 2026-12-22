import test from 'node:test';
import assert from 'node:assert/strict';
import {workOrderGlHierarchy} from '../../src/shared/workOrderGl.ts';

test('work order GL headings combine legacy aliases without losing posting accounts or meaningful differences',()=>{
    const input=[
        ['62001370','Operating Expenses','Repairs','Parts'],
        ['62001371','Operating Expenses (OPEX)',' repairs ','parts'],
        ['50803010','Cost of Sales & Direct Costs','Production','Spares'],
        ['50803011','Cost of Sales (COGS) & Direct Costs','Production','Tools'],
        ['50803012','Cost of Sales (Export) & Direct Costs','Export','Tools']
    ].map(([code,category,subcategory,group])=>({code,name:code+' GL',category,subcategory,group}));
    const choices=workOrderGlHierarchy(input);
    assert.equal(new Set(choices.map(a=>a.category)).size,3);
    assert.equal(choices[0].category,choices[1].category);
    assert.equal(choices[0].subcategory,choices[1].subcategory);
    assert.equal(choices[0].group,choices[1].group);
    assert.equal(choices[2].category,choices[3].category);
    assert.notEqual(choices[2].category,choices[4].category);
    assert.deepEqual(choices.map(a=>a.code),input.map(a=>a.code));
    assert.equal(input[0].category,'Operating Expenses');
});
