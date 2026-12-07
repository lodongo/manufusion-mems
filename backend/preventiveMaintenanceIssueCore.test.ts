import {test} from 'node:test';
import assert from 'node:assert/strict';
import {forecast} from './preventiveMaintenanceGeneration';
import {defaultPmBundlePeriod,pmBundlePolicy,periodForUnit,pmBundleBounds,pmOrderTitle,validatePaperEvent,type PaperEvent} from './preventiveMaintenanceIssueCore';

const start='2026-12-07',end='2026-12-13';
const occurrences=(unit:string)=>forecast({id:unit,anchor:start,frequencyUnit:unit,frequency:1,shiftStarts:['07:00','15:00','23:00']},start,1,2,'Africa/Nairobi').occurrences;
test('default bundle periods preserve every unique occurrence and due time',()=>{
 for(const [unit,total,bundles] of [['hour',168,7],['shift',21,7],['day',7,7]] as const){
  const os=occurrences(unit),snapshot=JSON.stringify(os);
  assert.equal(os.length,total);
  assert.equal(new Set(os.map(o=>pmBundleBounds(o,unit,defaultPmBundlePeriod(unit),start,end,true).key)).size,bundles);
  assert.equal(new Set(os.map(o=>o.id)).size,total);
  assert.equal(JSON.stringify(os),snapshot);
 }
});
test('separate and weekly hourly modes, out-of-cycle and advanced guards',()=>{
 const os=occurrences('hour');
 assert.equal(new Set(os.map(o=>pmBundleBounds(o,'hour','separate',start,end,true).key)).size,168);
 assert.equal(new Set(os.map(o=>pmBundleBounds(o,'hour','week',start,end,true).key)).size,1);
 assert.equal(new Set(os.map(o=>pmBundleBounds(o,'hour','week',start,end,false).key)).size,168);
 assert.throws(()=>pmBundleBounds({...os[0],dueDate:'2026-12-14'},'hour','week',start,end,true));
});
test('daily separation overrides legacy weekly configuration',()=>{const os=occurrences('day');assert.equal(pmBundlePolicy({day:'week'}).day,'separate');assert.equal(new Set(os.map(o=>pmBundleBounds(o,'day','week',start,end,true).key)).size,7);});
test('new titles retain discipline, equipment, activity, recurrence, and actual cycle date',()=>{
 assert.equal(pmOrderTitle({disciplineCode:'DIS-002',disciplineLabel:'Mechanical',equipment:'L11 Filler',activities:['Inspection','Inspection'],frequencies:[{unit:'day',interval:1}],weekStart:start,start,end}),'MECH – L11 Filler – Inspection – Daily – Week of 2026-12-07');
});
test('paper event sequence, reprint reason, mobile conflict, and immutable closure',()=>{
 const base={revision:'r1',by:'artisan',at:'2026-12-07T07:00:00Z'};
 const generated:PaperEvent={...base,type:'generated'},printed:PaperEvent={...base,type:'printed',copies:1},issued:PaperEvent={...base,type:'issued',recipient:'WG01'},returned:PaperEvent={...base,type:'returned'};
 assert.throws(()=>validatePaperEvent([],printed,null,false));
 assert.doesNotThrow(()=>validatePaperEvent([],generated,null,false));
 assert.doesNotThrow(()=>validatePaperEvent([generated],printed,null,false));
 assert.throws(()=>validatePaperEvent([generated],issued,null,false));
 assert.throws(()=>validatePaperEvent([generated,printed],printed,null,false));
 assert.doesNotThrow(()=>validatePaperEvent([generated,printed],{...printed,reason:'Damaged copy'},null,false));
 assert.doesNotThrow(()=>validatePaperEvent([generated,printed],issued,null,false));
 assert.throws(()=>validatePaperEvent([generated,printed],issued,'mobile',false));
 assert.throws(()=>validatePaperEvent([generated,printed,issued],issued,'paper',false));
 assert.doesNotThrow(()=>validatePaperEvent([generated,printed,issued],returned,'paper',false));
 assert.throws(()=>validatePaperEvent([generated,printed,issued],returned,'paper',true));
});

test('configurable periods validate independently and preserve default values',()=>{const p=pmBundlePolicy({hour:'week',shift:'shift'});assert.equal(periodForUnit(p,'hour'),'week');assert.equal(periodForUnit(p,'shift'),'shift');assert.equal(periodForUnit(p,'day'),'separate');assert.throws(()=>pmBundlePolicy({hour:'shift'}));assert.throws(()=>pmBundlePolicy({unknown:'week'}));});
