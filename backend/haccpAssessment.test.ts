import test from 'node:test';
import assert from 'node:assert/strict';
import {nextHaccpDate,calculateHaccpScore} from './haccpAssessment';
test('HACCP weekly/monthly/half-yearly/yearly calendar preserves original day and leap-year limits',()=>{
 assert.equal(nextHaccpDate('2026-12-09','weekly',1),'2026-12-16');
 assert.equal(nextHaccpDate('2026-01-31','monthly',1),'2026-02-28');
 assert.equal(nextHaccpDate('2026-01-31','monthly',2),'2026-03-31');
 assert.equal(nextHaccpDate('2026-08-31','half_yearly',1),'2027-02-28');
 assert.equal(nextHaccpDate('2024-02-29','yearly',1),'2025-02-28');
 assert.equal(nextHaccpDate('2024-02-29','yearly',4),'2028-02-29');
});
test('HACCP score independently weights classifications, excludes NA, counts critical failures, and rejects incomplete coverage',()=>{
 const cl=[{classification_id:'01',title:'One',weight_percent:60},{classification_id:'02',title:'Two',weight_percent:40}];
 const cr=[{criterion_id:'a',classification_id:'01',criticality_weight:5,critical_gate_candidate:true},{criterion_id:'b',classification_id:'01',criticality_weight:1},{criterion_id:'c',classification_id:'02',criticality_weight:4}];
 const results=[{criterionId:'a',status:'assessed',score:2,mandatory:'yes',compliance:'nonconforming',critical:'yes'},{criterionId:'b',status:'na'},{criterionId:'c',status:'assessed',score:5,mandatory:'yes',compliance:'conforming',critical:'no'}];
 const s=calculateHaccpScore(cl,cr,results);
 assert.equal(s.maturity,64);assert.equal(s.coverage,100);assert.equal(s.compliance,50);assert.equal(s.critical,1);assert.equal(s.complete,true);
 assert.equal(calculateHaccpScore(cl,cr,results.slice(0,2)).complete,false);
});
