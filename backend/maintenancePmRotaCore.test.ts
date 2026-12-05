import {test} from 'node:test';import assert from 'node:assert/strict';
import {rotaAdjustments,validateShiftDefinitions} from './maintenancePmRotaCore';
import {availability,type CapacityRule} from './maintenanceCapacityCore';
const rules:CapacityRule[]=[{scope:'org',effectiveFrom:'2026-01-01',values:{hoursPerDay:8,days:[1,2,3,4,5],shiftStart:'08:00',zone:'Africa/Nairobi',loadingPercent:80}}];
const entries=rotaAdjustments('2026-12-07',{u:['A','OFF','LV','TR','A','OFF','OFF']},validateShiftDefinitions({A:{start:'06:00',hours:8}}));
test('published rota overrides shift pattern but not leave or load target',()=>{const a=availability(rules,['employee:u'],'2026-12-07','2026-12-13',[],[],entries);assert.equal(a.netHours,16);assert.equal(a.loadableHours,12.8);assert.equal(a.net[0].start,Date.parse('2026-12-07T03:00:00Z'));assert.equal(availability(rules,['employee:u'],'2026-12-07','2026-12-13',[{start:'2026-12-07',end:'2026-12-07'}],[],entries).netHours,8);assert.equal(availability(rules,['employee:v'],'2026-12-07','2026-12-13',[],[],entries).netHours,40);});
test('incomplete shifts cannot publish, outside week base rules resume',()=>{assert.throws(()=>rotaAdjustments('2026-12-07',{u:['A','','OFF','OFF','OFF','OFF','OFF']},{A:{start:'06:00',hours:8}}));assert.equal(availability(rules,['employee:u'],'2026-12-14','2026-12-14',[],[],entries).netHours,8);});
