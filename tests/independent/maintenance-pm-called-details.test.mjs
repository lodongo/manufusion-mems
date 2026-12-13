import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calledScheduleDetails} from '../../backend/maintenancePmCalledDetails.ts';
const doc=(id,data)=>({id,data,updateTime:''});
test('called schedule details preserve the called scope and include every linked occurrence',()=>{
 const batch=doc('b',{taskName:'Clean bearing',frequency:1,frequencyUnit:'shift',durationMinutes:28,taskCode:'T1',taskVersion:2,releaseId:'R1',machineState:'non_run',endState:'Clean',path:['site','machine'],weekEnd:'2026-12-06',timeZone:'Africa/Nairobi',occurrences:[{id:'occ1',dueDate:'2026-11-30',localTime:'07:30',scheduledStart:'2026-11-30',scheduledEnd:'2026-11-30'},{id:'occ2',dueDate:'2026-12-01'}]});
 const task={id:'t',title:'Clean bearing',hours:28/60,subtasks:['Clean','Observe'],subtaskDurations:[20/60,8/60],expectedOutcomes:['Clean surface'],completionCriteria:'Clean',skillCodes:['SK1']};
 const wo=doc('WO1',{unitName:'Wrapper',pmWindowId:'W1',pmOccurrences:[{id:'occ1',taskId:'t',batchId:'b'},{id:'occ2',taskId:'t2',batchId:'b'}],taskExecution:{t:{status:'completed'}}});
 const d=calledScheduleDetails('s','2026-11-30',[batch],[{wo,tasks:[task]}],[doc('machine',{name:'Wrapper',level:'work_center'})],{});
 assert.equal(d.durationMinutes,28);assert.equal(d.catalogue.version,2);assert.equal(d.catalogue.steps[1].minutes,8);
 assert.equal(d.occurrences.length,2);assert.equal(d.occurrences[0].workOrderId,'WO1');assert.equal(d.occurrences[0].windowId,'W1');assert.equal(d.occurrences[0].status,'completed');
 assert.equal(d.definitionVersion,null);assert.equal(d.hierarchy[1].name,'Wrapper');
});
test('planning stays mounted while the read-only details tab is selected',()=>{
 const ui=readFileSync(new URL('../../src/org/MntPmCommonPlan.tsx',import.meta.url),'utf8');
 assert.match(ui,/Schedule details/);assert.match(ui,/hidden=\{tab!=='planning'\}/);
 assert.match(ui,/<MntPmCalledDetails details=\{common.details\}/);
});
