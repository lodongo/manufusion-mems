import test from 'node:test';
import assert from 'node:assert/strict';
import {chartDelta,defaultChartSort,displayOrder,rotaWeek,taskBars} from '../../src/shared/maintenanceGanttView.ts';

test('Gantt sorting is natural and stable and keeps unplaced work at the end',()=>{
    const items=[{seq:0,title:'Z',code:'WO10',start:10,hours:3},{seq:1,title:'A',code:'WO2',start:80,hours:1},{seq:2,title:'B',code:'WO11',start:null,hours:2}];
    const order=(by,desc=false)=>displayOrder(items,{by,desc}).map(i=>i.seq);
    assert.deepEqual(order('code'),[1,0,2]);
    assert.deepEqual(order('name'),[1,2,0]);
    assert.deepEqual(order('duration',true),[0,2,1]);
    assert.deepEqual(order('start',true),[1,0,2]);
    assert.deepEqual(items.map(i=>i.seq),[0,1,2]);
});

test('task rows keep original time, index and completion after sorting',()=>{
    const a={steps:['Inspect','Fit'],stepHours:[1,3],stepsDone:[{index:1}]};
    const sorted=taskBars(a,{start:0,hours:2},{by:'duration',desc:true});
    assert.equal(sorted[0].index,2);
    assert.equal(sorted[0].start,1800000);
    assert.equal(sorted[0].end,7200000);
    assert.equal(sorted[0].done,true);
    assert.equal(sorted[1].done,false);
    const equal=taskBars({...a,stepHours:[]},{start:0,hours:2},defaultChartSort.tasks);
    assert.deepEqual(equal.map(s=>s.hours),[1,1]);
    assert.ok(equal.every(s=>s.estimated));
    const partial=taskBars({...a,stepHours:[3]},{start:0,hours:2},defaultChartSort.tasks);
    assert.deepEqual(partial,equal,'missing durations must not leave a zero-width task');
});
test('portrait drag follows the long edge and rota weeks follow the configured first day',()=>{
    assert.equal(chartDelta(0,52,true),52);
    assert.equal(chartDelta(-26,0,false),-26);
    assert.equal(rotaWeek('2026-12-29',1),'2026-12-28');
    assert.equal(rotaWeek('2027-01-01',0),'2026-12-27');
});
