import test from 'node:test';
import assert from 'node:assert/strict';
import {pmRotaAllows,rotaAdjustments} from './maintenancePmRotaCore';
const zone='Africa/Nairobi',week='2026-12-07',uid='emp';
const shifts={A:{start:'07:30',hours:12},B:{start:'19:30',hours:12}};
const rows=rotaAdjustments(week,{emp:['A','OFF','B','LV','TR','SC','A']},shifts);
test('missing rota coverage does not exclude otherwise eligible employees',()=>{
 assert.equal(pmRotaAllows([],uid,week,week,zone),true);
 assert.equal(pmRotaAllows(rows,'other',week,week,zone),true);
 assert.equal(pmRotaAllows(rows,uid,'2026-12-14','2026-12-14',zone),true);
});
test('daily and weekly duty eligibility respects published OFF and absence',()=>{
 assert.equal(pmRotaAllows(rows,uid,week,week,zone),true);
 assert.equal(pmRotaAllows(rows,uid,'2026-12-08','2026-12-08',zone),false);
 assert.equal(pmRotaAllows(rows,uid,'2026-12-10','2026-12-12',zone),false);
 assert.equal(pmRotaAllows(rows,uid,week,'2026-12-13',zone),true);
});
test('hourly and shift assignments must fit the local duty interval',()=>{
 assert.equal(pmRotaAllows(rows,uid,week,week,zone,Date.parse('2026-12-07T05:00:00Z'),1),true);
 assert.equal(pmRotaAllows(rows,uid,week,week,zone,Date.parse('2026-12-07T17:00:00Z'),1),false);
 assert.equal(pmRotaAllows(rows,uid,'2026-12-09','2026-12-10',zone,Date.parse('2026-12-09T20:30:00Z'),1),false);
 const overnight=rotaAdjustments(week,{emp:['B','OFF','A','A','A','A','A']},shifts);
 assert.equal(pmRotaAllows(overnight,uid,'2026-12-07','2026-12-08',zone,Date.parse('2026-12-07T20:30:00Z'),1),true);
 assert.equal(pmRotaAllows(rows,uid,'2026-12-08','2026-12-08',zone,Date.parse('2026-12-08T05:00:00Z'),1),false);
});
