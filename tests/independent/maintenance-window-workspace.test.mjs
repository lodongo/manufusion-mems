import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_GANTT_SETTINGS,normalizeGanttSettings,scheduleActivities,personOverlaps,criticalPath,busyHours,plannedHours,loadingPercent,loadTone,localParts,zonedEpoch,hoursInDay,personDayLoad,snap} from '../../src/shared/maintenanceWindowPlan.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const H=3600000,T0=Date.UTC(2027,0,4,6,0);
const act=(key,woCode,seq,hours,startH,personnel=[],extra={})=>({key,woCode,taskId:key,title:key,hours,start:startH===null?null:T0+startH*H,personnel,seq,status:'scheduled',windowId:'W1',...extra});
const S=(over={})=>({...DEFAULT_GANTT_SETTINGS,...over});

test('settings are normalized from untrusted input',()=>{
 const s=normalizeGanttSettings({sequence:'x',personOverlap:'serialize',lagMinutes:9999,snapMinutes:7,shiftHours:-3,equipmentHoursPerDay:'abc',axisStartHour:10,axisEndHour:5,criticalPeople:['u1','u1','bad id!','u9']},['u1','u2']);
 assert.equal(s.sequence,'order');assert.equal(s.personOverlap,'serialize');assert.equal(s.lagMinutes,240);assert.equal(s.snapMinutes,15);
 assert.equal(s.shiftHours,1);assert.equal(s.equipmentHoursPerDay,24);assert.equal(s.axisStartHour,10);assert.ok(s.axisEndHour>s.axisStartHour);
 assert.deepEqual(s.criticalPeople,['u1']);
 assert.deepEqual(normalizeGanttSettings(null),DEFAULT_GANTT_SETTINGS);
 assert.equal(normalizeGanttSettings({snapMinutes:30}).snapMinutes,30);
});

test('order sequence chains each activity after the previous one (finish-to-start) with lag and quarter-hour snapping',()=>{
 const acts=[act('a1','WO1',0,1.1,0),act('a2','WO1',1,1,0),act('a3','WO1',2,0.5,0),act('b1','WO2',0,2,0)];
 const out=scheduleActivities(acts,S({lagMinutes:15}));
 const by=Object.fromEntries(out.map(a=>[a.key,a]));
 assert.equal(by.a1.start,T0);
 assert.equal(by.a2.start,T0+1.5*H,'1.1 h + 15 min lag rounds up to the next quarter hour');
 assert.equal(by.a3.start,T0+2.75*H);assert.equal(by.a3.pushedBy,'a2');assert.equal(by.a2.moved,true);
 assert.equal(by.b1.start,T0,'other orders are independent');
 const free=scheduleActivities(acts,S({sequence:'free'}));
 assert.ok(free.every(a=>a.start===T0));
 for(const a of out)assert.equal(a.start%(15*60000),0);
});

test('planner edits move desired starts; unscheduled activities appear only when edited',()=>{
 const acts=[act('a1','WO1',0,1,0),act('a2','WO1',1,1,null)];
 assert.deepEqual(scheduleActivities(acts,S()).map(a=>a.key),['a1']);
 const out=scheduleActivities(acts,S(),{a1:T0+2*H,a2:T0});
 const by=Object.fromEntries(out.map(a=>[a.key,a]));
 assert.equal(by.a1.start,T0+2*H);assert.equal(by.a2.start,T0+3*H,'still follows its predecessor');
});

test('same-person overlaps are flagged or serialized',()=>{
 const acts=[act('a1','WO1',0,2,0,['u1']),act('b1','WO2',0,1,1,['u1','u2']),act('c1','WO3',0,1,1,['u3'])];
 const flagged=scheduleActivities(acts,S());
 const o=personOverlaps(flagged);
 assert.equal(o.length,1);assert.equal(o[0].person,'u1');assert.equal(o[0].minutes,60);
 const serial=scheduleActivities(acts,S({personOverlap:'serialize'}));
 assert.equal(personOverlaps(serial).length,0);
 assert.equal(serial.find(a=>a.key==='b1').start,T0+2*H);
 assert.equal(serial.find(a=>a.key==='b1').pushedBy,'a1');
});

test('critical path follows order and person sequences and reports float and critical people',()=>{
 const acts=[act('a1','WO1',0,2,0,['u1']),act('a2','WO1',1,3,0,['u1']),act('b1','WO2',0,1,0,['u2'])];
 const out=scheduleActivities(acts,S());
 const cp=criticalPath(out,S());
 assert.equal(cp.finish,T0+5*H);
 assert.ok(cp.critical.has('a1')&&cp.critical.has('a2'));assert.ok(!cp.critical.has('b1'));
 assert.equal(cp.float.b1,240);assert.deepEqual(cp.chain,['a1','a2']);assert.deepEqual(cp.criticalPeople,['u1']);
 assert.equal(criticalPath([],S()).critical.size,0);
});

test('loading arithmetic: merged busy time, summed planned time and tones',()=>{
 const spans=[{start:0,end:2*H},{start:H,end:3*H}];
 assert.equal(busyHours(spans),3);assert.equal(plannedHours(spans),4);assert.equal(busyHours(spans,H,2*H),1);
 assert.equal(loadingPercent(9,8),112.5);assert.equal(loadingPercent(1,null),null);
 assert.equal(loadTone(112.5),'danger');assert.equal(loadTone(90),'warn');assert.equal(loadTone(50),'success');assert.equal(loadTone(null),'neutral');
 assert.equal(snap(T0+7*60000,15),T0);
});

test('time zone helpers place days and minutes in the window time zone',()=>{
 const zone='Africa/Nairobi',at=zonedEpoch('2027-01-04',7*60+30,zone);
 assert.equal(new Date(at).toISOString(),'2027-01-04T04:30:00.000Z');
 assert.deepEqual(localParts(at,zone),{day:'2027-01-04',minute:450});
 assert.equal(zonedEpoch('2027-01-04',1440,zone),zonedEpoch('2027-01-05',0,zone));
 assert.equal(hoursInDay({start:zonedEpoch('2027-01-04',22*60,zone),end:zonedEpoch('2027-01-05',2*60,zone)},'2027-01-04',zone),2);
 const items=scheduleActivities([act('x','WO1',0,2,0,['u1'])],S());
 assert.equal(personDayLoad(items,'u1',localParts(T0,zone).day,zone).planned,2);
});

test('backend: insight is read-only and scoped, settings and reschedule are governed and audited',()=>{
 const api=read('backend/maintenanceOperations.ts'),plan=read('backend/maintenanceWindowPlanning.ts');
 assert.match(api,/if\(action==='window_insight'\)return windowInsight\(ctx,planningDeps\(\)\);/);
 const lockAt=api.indexOf('const runOperation = async'),settingsAt=api.indexOf("if(action==='window_gantt_settings')"),moveAt=api.indexOf("if(action==='window_reschedule')"),insightAt=api.indexOf("if(action==='window_insight')");
 assert.ok(insightAt>0&&insightAt<lockAt,'insight is a read outside the write lock');
 assert.ok(settingsAt>lockAt&&moveAt>lockAt,'writes run inside the maintenance operations lock');
 assert.match(plan,/canAt\(ctx,'MNT.view',texts\(w.data.path\),scope\)/);
 assert.match(plan,/Maintenance planning or scheduling authority is required/);
 assert.match(plan,/Gantt settings changed; reload the window\./);
 assert.match(plan,/deps.event\(ctx,'window.gantt_settings'/);
 assert.match(plan,/const allowed=await windowPeople\(ctx,doc,deps\),allowedTasks/,'critical people are limited to people of the window');
 assert.match(plan,/normalizeGanttSettings\(b\.settings,allowed,allowedTasks\)/,'task sequences only name tasks of the window orders');
 assert.match(plan,/taskOrderViolations\(settings\.taskOrder,dependencies\)/,'a task sequence never breaks technical dependencies');
 assert.match(plan,/reason.length<10\|\|reason.length>500/);
 assert.match(plan,/at%QUARTER!==0/);assert.match(plan,/cannot be moved into the past/);
 assert.match(plan,/deps.authority\(ctx,wo,'MNT.WO.schedule',deps.scheduleGate\(ctx,wo\)\)/);
 assert.match(plan,/fixed due time and cannot move/);assert.match(plan,/outside the occurrence interval/);
 assert.match(plan,/pmAllocationFindings\(personnel,rec.people/);assert.match(plan,/if\(findings.blockers.length\)throw/);
 assert.match(plan,/const body:Obj=\{action:'save_window',windowId:w.id/);assert.match(plan,/deps.windowSave\(\{\.\.\.ctx,body:\{\.\.\.body,action:'preview_window'\}\}\)/);assert.match(plan,/deps.windowSave\(\{\.\.\.ctx,body:\{\.\.\.body,durationHours:Math.max\(durationHours,needed\)\}\}\)/,'the governed window save re-validates everything');
 assert.match(plan,/window.reschedule_reverted/);assert.match(plan,/taskPlanning:r.taskPlanning/,'PM intervals are restored when the window save refuses');
 assert.match(plan,/cannot span more than 72 hours/);
 assert.match(read('backend/maintenanceCost.ts'),/codes=Array.isArray\(b.codes\)/);
});

test('UI: window workspace tabs, Gantt drill-down, loading and governed apply',()=>{
 const ws=read('src/org/MntWindowWorkspace.tsx'),g=read('src/org/MntWindowGantt.tsx'),l=read('src/org/MntWindowLoading.tsx'),w=read('src/org/MntWindows.tsx');
 for(const label of ['Pre-maintenance checklist','Mapped orders','Gantt chart','Resources loading','Equipment loading','Costs','Post-maintenance checklist'])assert.ok(ws.includes(`label: '${label}'`),label);
 assert.match(ws,/track\('navigation', 'mnt.window.tab'/);
 assert.match(ws,/action: 'window_reschedule', windowId, source, moves/,'Gantt changes save through the governed window save');assert.match(ws,/action: 'window_gantt_settings'/);
 assert.doesNotMatch(ws,/function ApplyDialog|Reason for rescheduling/,'no confirmation dialog for Gantt changes');
 assert.match(ws,/action: 'window_reschedule', windowId, source: 'gantt_undo'/,'the last save can be undone');
 assert.match(ws,/id='mnt-window-orders'/);assert.match(ws,/id='mnt-window-costs'/);
 assert.match(ws,/different currencies are never added together/);
 assert.match(g,/role='tablist' aria-label='Gantt period'/);assert.match(g,/insight.days.map/);
 assert.match(g,/bg-red-600 text-red-50/,'same person overlaps are red');
 assert.match(g,/markerEnd='url\(#mw-arrow\)'/,'finish-to-start links');
 assert.match(g,/<Field label='Start time' type='time'/);assert.match(g,/onPointerDown/);assert.match(g,/ArrowLeft/);
 assert.match(l,/id='mnt-window-resource-loading'/);assert.match(l,/id='mnt-window-equipment-loading'/);
 assert.match(l,/Register /);
 assert.match(w,/rows=\{standalone\}/,'execution windows of a weekly PM window are not in the general list');assert.match(w,/executionWindows=\{weekly \?/);
 assert.match(ws,/label: 'Execution windows'/);assert.match(ws,/id='mnt-weekly-execution-windows'/);
 assert.match(w,/<MntWindowWorkspace/);assert.match(w,/windowId=\{selected.id\}/);assert.doesNotMatch(w,/function PmWeeklyPlan/);
 for(const f of [ws,g,l])assert.doesNotMatch(f,/text-\[(9|10|11)px\]/);
});
