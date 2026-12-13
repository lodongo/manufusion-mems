import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_GANTT_SETTINGS,normalizeGanttSettings,scheduleActivities,personOverlaps,criticalPath,withTaskOrder,optimizePlan,taskOrderViolations,activitySteps,zonedEpoch} from '../../src/shared/maintenanceWindowPlan.ts';
import {pmTimeCheck,pmTimePayload,toZoneInput,fromZoneInput,pmTimeForm} from '../../src/shared/pmTimeEntry.ts';
import {pmFinishTiming,pmScheduleWindow} from '../../backend/maintenancePmExecutionCore.ts';
import {taskSteps,stepChecks,stepProgress,suggestStepMinutes,maxStepMinutes} from '../../src/shared/taskSteps.ts';
import {GANTT_SOURCES} from '../../backend/maintenanceWindowPlanning.ts';

const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const H=3600000,M=60000,T0=Date.UTC(2027,0,4,6,0);
const act=(key,woCode,seq,hours,startH,personnel=[],extra={})=>({key,woCode,taskId:key,title:key,hours,start:startH===null?null:T0+startH*H,personnel,seq,status:'scheduled',windowId:'W1',...extra});
const S=(over={})=>({...DEFAULT_GANTT_SETTINGS,...over});

test('task sequence: normalized from untrusted input and applied to the order chain',()=>{
 const W1='WO00000001',W2='WO00000002';
 const s=normalizeGanttSettings({taskOrder:{[W1]:['b','a','b','zz','bad id'],[W2]:['x'],WO00000009:['q','r'],'../x':['a','b']},requireClosureVerification:'yes'},[],{[W1]:['a','b','c'],[W2]:['x','y']});
 assert.deepEqual(s.taskOrder,{[W1]:['b','a']},'unknown orders, unknown tasks, duplicates and one-task orders are dropped');
 assert.equal(s.requireClosureVerification,false,'only a real true enables the closure gate');
 assert.equal(normalizeGanttSettings({requireClosureVerification:true}).requireClosureVerification,true);
 assert.equal(normalizeGanttSettings({}).optimizeMode,'compress');assert.equal(normalizeGanttSettings({optimizeMode:'resolve'}).optimizeMode,'resolve');assert.equal(normalizeGanttSettings({optimizeMode:'x'}).optimizeMode,'compress');
 const acts=[act('a','WO1',0,1,0),act('b','WO1',1,1,1),act('c','WO1',2,1,2)];
 assert.deepEqual(withTaskOrder(acts,{WO1:['b','a']}).map(a=>[a.key,a.seq]),[['a',1],['b',0],['c',1002]]);
 const placed=scheduleActivities(acts,S({taskOrder:{WO1:['c','b','a']}}));
 const by=Object.fromEntries(placed.map(p=>[p.key,p]));
 assert.ok(by.c.start<by.b.start&&by.b.start<by.a.start,'the scenario follows the planner sequence finish-to-start');
});

test('task sequence never breaks technical dependencies',()=>{
 const deps={WO1:{b:['a'],c:[]}};
 assert.deepEqual(taskOrderViolations({WO1:['a','b','c']},deps),[]);
 assert.match(taskOrderViolations({WO1:['b','a']},deps)[0],/WO1: task b depends on a/);
 assert.deepEqual(taskOrderViolations({WO1:['b','c']},deps),[],'a dependency outside the order list is not judged');
});

test('optimizer: shortest finish removes double-booking and respects locks and floors',()=>{
 // Two orders share one person; as planned they overlap.
 const acts=[act('a1','WO1',0,2,0,['p1']),act('a2','WO1',1,1,2,['p2']),act('b1','WO2',0,3,0,['p1']),act('b2','WO2',1,1,3,['p3'])];
 const settings=S({lagMinutes:0});
 const before=scheduleActivities(acts,settings);
 assert.ok(personOverlaps(before).length>0,'the starting plan double-books p1');
 const edits=optimizePlan(acts,settings,{earliest:T0,mode:'compress',locked:()=>false});
 const after=scheduleActivities(acts,settings,edits);
 assert.equal(personOverlaps(after).length,0,'no person is in two activities at once');
 const by=Object.fromEntries(after.map(a=>[a.key,a]));
 assert.equal(by.b1.start,T0,'the longest chain (critical path first) starts first');
 assert.equal(by.a1.start,T0+3*H);
 assert.ok(criticalPath(after,settings).finish<=T0+6*H);
 for(const e of Object.values(edits))assert.equal(e%(15*M),0,'optimized starts stay on the snap grid');
 // A locked activity stays put and keeps its person busy.
 const locked=optimizePlan(acts,settings,{earliest:T0,mode:'compress',locked:a=>a.key==='a1'});
 assert.equal(locked.a1,undefined);
 const lockedPlan=Object.fromEntries(scheduleActivities(acts,settings,locked).map(a=>[a.key,a]));
 assert.ok(lockedPlan.b1.start>=T0+2*H,'b1 waits for p1 to finish the locked a1');
 // A per-activity floor (PM occurrence interval) is respected.
 const floored=optimizePlan(acts,settings,{earliest:T0,mode:'compress',locked:()=>false,floor:a=>a.woCode==='WO2'?T0+10*H:-Infinity});
 assert.ok(scheduleActivities(acts,settings,floored).filter(a=>a.woCode==='WO2').every(a=>a.start>=T0+10*H));
 // Resolve keeps activities at or after their current start.
 const resolve=optimizePlan(acts,settings,{earliest:T0,mode:'resolve',locked:()=>false});
 const resolved=scheduleActivities(acts,settings,resolve);
 for(const a of resolved)assert.ok(a.start>=acts.find(x=>x.key===a.key).start,'resolve never pulls work earlier');
 assert.equal(personOverlaps(resolved).length,0);
});

test('activity steps are laid out in sequence and scaled to the activity',()=>{
 const equal=activitySteps(T0,2,['Isolate','Inspect','Restore']);
 assert.deepEqual(equal.map(s=>s.index),[1,2,3]);
 assert.equal(equal[0].start,T0);assert.equal(equal[2].end,T0+2*H);
 const weighted=activitySteps(T0,2,['A','B'],[3,1]);
 assert.equal(weighted[0].hours,1.5);assert.equal(weighted[1].start,T0+1.5*H);
 assert.deepEqual(activitySteps(T0,1,[]),[]);
});

test('PM actual time: start + end, start + duration or end + duration inside the schedule window, even in the past',()=>{
 const now=Date.UTC(2027,0,4,15,0),window={start:Date.UTC(2027,0,4,6,0),end:Date.UTC(2027,0,5,6,0),label:'daily'};
 const started=new Date(Date.UTC(2027,0,4,9,0)).toISOString(),rec=new Date(now).toISOString();
 const a=pmFinishTiming(started,'start_end','',undefined,rec,{startAt:'2027-01-04T07:30:20Z',endAt:'2027-01-04T08:45:00Z',window});
 assert.equal(a.actualStartAt,'2027-01-04T07:30:00.000Z','minute precision');assert.equal(a.actualMinutes,75);
 assert.equal(a.startCorrected,true);assert.equal(a.recordedStartAt,started);assert.equal(a.window.label,'daily');
 assert.equal(pmFinishTiming(started,'start_duration','',30,rec,{startAt:started,window}).actualEndAt,'2027-01-04T09:30:00.000Z');
 assert.equal(pmFinishTiming(started,'end_duration','',45,rec,{endAt:'2027-01-04T10:00:00Z',window}).actualStartAt,'2027-01-04T09:15:00.000Z');
 assert.throws(()=>pmFinishTiming(started,'start_end','',undefined,rec,{startAt:'2027-01-04T05:00:00Z',endAt:'2027-01-04T08:00:00Z',window}),/within the daily schedule window/);
 assert.throws(()=>pmFinishTiming(started,'start_end','',undefined,rec,{startAt:'2027-01-04T14:00:00Z',endAt:'2027-01-04T16:00:00Z',window}),/future/);
 assert.throws(()=>pmFinishTiming(started,'start_end','',undefined,rec,{startAt:'2027-01-04T10:00:00Z',endAt:'2027-01-04T10:00:00Z',window}),/after the actual start/);
 assert.throws(()=>pmFinishTiming(started,'start_duration','',0,rec,{startAt:started,window}),/whole-minute/);
 assert.throws(()=>pmFinishTiming(started,'start_end','',undefined,rec,{startAt:started,endAt:rec,window:null}),/schedule window of this occurrence is unknown/);
 assert.throws(()=>pmFinishTiming(started,'other',rec,undefined,rec),/Choose how to record the actual time/);
});

test('PM schedule window by frequency: hourly, shift, daily and weekly',()=>{
 const zone='Africa/Nairobi',due='2027-01-04T05:00:00.000Z';// 08:00 local
 const hourly=pmScheduleWindow({unit:'hour',frequency:4,shiftStarts:[],dueAt:due,scheduledStart:'2027-01-04',scheduledEnd:'2027-01-04'},zone);
 assert.equal(hourly.label,'hourly');assert.equal(hourly.end-hourly.start,4*H);
 const shift=pmScheduleWindow({unit:'shift',frequency:1,shiftStarts:['06:00','14:00','22:00'],dueAt:'2027-01-04T03:00:00.000Z',scheduledStart:'2027-01-04',scheduledEnd:'2027-01-04'},zone);
 assert.equal(shift.label,'shift');assert.equal(new Date(shift.end).toISOString(),'2027-01-04T11:00:00.000Z','ends at the next shift start (14:00 local)');
 const daily=pmScheduleWindow({unit:'day',frequency:1,shiftStarts:[],dueAt:null,scheduledStart:'2027-01-04',scheduledEnd:'2027-01-04'},zone);
 assert.equal(daily.label,'daily');assert.equal(daily.start,zonedEpoch('2027-01-04',0,zone));assert.equal(daily.end,zonedEpoch('2027-01-05',0,zone));
 const weekly=pmScheduleWindow({unit:'week',frequency:1,shiftStarts:[],dueAt:null,scheduledStart:'2027-01-04',scheduledEnd:'2027-01-10'},zone);
 assert.equal(weekly.label,'weekly');assert.equal(weekly.end-weekly.start,7*24*H);
 assert.throws(()=>pmScheduleWindow({unit:'week',frequency:1,shiftStarts:[],dueAt:null,scheduledStart:'',scheduledEnd:''},zone),/no schedule window/);
});

test('client time entry mirrors the server rule in the plant time zone',()=>{
 const zone='Africa/Nairobi',ms=Date.UTC(2027,0,4,5,30);
 assert.equal(toZoneInput(ms,zone),'2027-01-04T08:30');assert.equal(fromZoneInput('2027-01-04T08:30',zone),ms);
 assert.ok(Number.isNaN(fromZoneInput('yesterday',zone)));
 const window={start:'2027-01-04T03:00:00.000Z',end:'2027-01-05T03:00:00.000Z',label:'daily'},now=Date.UTC(2027,0,4,12,0);
 const ok=pmTimeCheck({mode:'start_end',start:'2027-01-04T08:30',end:'2027-01-04T09:15',minutes:''},{zone,window,now});
 assert.equal(ok.error,'');assert.equal(ok.minutes,45);
 assert.match(pmTimeCheck({mode:'start_end',start:'2027-01-04T05:00',end:'2027-01-04T07:00',minutes:''},{zone,window,now}).error,/daily schedule window/);
 assert.match(pmTimeCheck({mode:'end_duration',start:'',end:'2027-01-04T18:00',minutes:'30'},{zone,window,now}).error,/future/);
 assert.match(pmTimeCheck({mode:'start_duration',start:'2027-01-04T08:30',end:'',minutes:'1.5'},{zone,window,now}).error,/whole-minute/);
 assert.match(pmTimeCheck({mode:'start_end',start:'2027-01-04T08:30',end:'2027-01-04T09:15',minutes:''},{zone,window:null,now}).error,/unknown/);
 assert.deepEqual(pmTimePayload({mode:'start_duration',start:'2027-01-04T08:30',end:'',minutes:'20'},zone,''),{endMode:'start_duration',startAt:'2027-01-04T05:30:00.000Z',durationMinutes:20});
 assert.deepEqual(pmTimePayload({mode:'timestamp',start:'',end:'',minutes:''},zone,'X'),{endMode:'timestamp',capturedAt:'X'});
 assert.equal(pmTimeForm('2027-01-04T05:30:00.000Z',now,zone).start,'2027-01-04T08:30');
});

test('backend: closure verification, Gantt break-in booking and time correction are governed and audited',()=>{
 const ops=read('backend/maintenanceOperations.ts'),bi=read('backend/maintenanceBreakIn.ts'),plan=read('backend/maintenanceWindowPlanning.ts');
 const verify=ops.slice(ops.indexOf("if(action==='task_closure_verify')"),ops.indexOf("if(action==='book_break_in')"));
 assert.match(verify,/authority\(ctx,wo,'MNT\.WO\.technicalApprove','MNT\.WO\.CLOSE_APPROVAL'\)/,'technical closure approver role');
 assert.match(verify,/texts\(e\.performers\)\.includes\(ctx\.uid\)&&!bypass\(ctx,'mnt\.task\.closure_verification_independence'\)/,'never the performer');
 assert.match(verify,/Closure verification is locked after safety sign-off/);
 assert.match(verify,/'task\.closure_verified':'task\.closure_verification_withdrawn'/);
 assert.match(verify,/note\.length<10/,'withdrawal needs a reason');
 const book=ops.slice(ops.indexOf("if(action==='book_break_in')"),ops.indexOf("if(action==='pm_adjust_timing')"));
 assert.match(book,/authority\(ctx,wo,'MNT\.WO\.execute','MNT\.TASK\.FEEDBACK'\)/);
 assert.match(book,/\/\^\[A-Za-z0-9_-\]\{8,64\}\$\/\.test\(key\)/,'idempotent booking reference');
 assert.match(book,/origin:'executed_break_in'/);assert.match(book,/event\(ctx,'break_in\.booked'/);
 assert.match(bi,/origin:booking\.origin,/);assert.match(bi,/bookingKey:booking\.key/);
 const adjust=ops.slice(ops.indexOf("if(action==='pm_adjust_timing')"));
 assert.match(adjust,/e\.status!=='awaiting_feedback'/);assert.match(adjust,/Only this task execution team may correct its actual time/);
 assert.match(adjust,/requiredText\(b\.reason,'Reason for the time correction',10\)/);assert.match(adjust,/'pm\.timing_adjusted'/);
 assert.match(adjust,/previous:\{actualStartAt/,'the previous times are kept');
 assert.match(ops,/pm_adjust_timing:'execute',book_break_in:'execute'/);
 assert.match(ops,/const window=\['start_end','start_duration','end_duration'\]\.includes\(str\(b\.endMode\)\)\?await pmTimingWindow\(ctx,wo,pmOccurrence\):null/);
 assert.match(ops,/requireClosureVerification===true/,'window sign-off waits for verification when the plan requires it');
 assert.match(plan,/canVerify:/);assert.match(plan,/canBookBreakIn:/);assert.match(plan,/dependsOn:texts\(t\.dependencies\)/);
});

test('UI: order drill-down, optimizer, critical path, verification checkboxes and time entry',()=>{
 const order=read('src/org/MntWindowOrder.tsx'),ws=read('src/org/MntWindowWorkspace.tsx'),gantt=read('src/org/MntWindowGantt.tsx'),wo=read('src/org/MntWorkOrder.tsx'),timing=read('src/org/MntPmTiming.tsx'),fb=read('src/org/MntPmFeedback.tsx');
 assert.match(gantt,/onFocusOrder\(r\.code\)/,'week grid and day Gantt open the order drill-down');
 assert.match(order,/aria-label="Closure progress"/);assert.match(order,/\['Closure verified', order\.verified/);
 assert.match(order,/type="checkbox"[^>]*checked=\{!!a\.verifiedAt\}[^>]*disabled=\{!!verifyBlock\}/,'verification is a role-gated checkbox');
 assert.match(order,/You performed this task; another authorized person verifies it\./);
 assert.match(order,/activitySteps\(s\.start, s\.hours, a\.steps/,'steps of each task are laid out in time');
 assert.match(order,/Depends on the task before/);assert.match(order,/action: 'book_break_in'/);assert.match(order,/<BreakInFields/);
 assert.match(ws,/action: 'task_closure_verify'/);assert.match(ws,/<WithdrawVerificationDialog/);
 assert.match(ws,/async function runOptimize\(\)/);assert.match(ws,/persist\(list, 'gantt_optimize'/,'Optimize saves straight away');assert.doesNotMatch(ws,/function OptimizeDialog/);
 assert.match(ws,/function CriticalPathDialog/);assert.match(ws,/optimizePlan\(current, settings/);
 assert.match(ws,/queueSave\('gantt_edit', 'Start changed'\)/,'start edits save after a short pause');assert.match(ws,/'gantt_sequence'/);
 assert.match(ws,/if \(!\(await saveSettings\(next, true\)\)\) \{ setDraftSettings\(null\); return false; \}\n        await persist\(list, source, label\);/,'the sequence is saved, then the resulting starts');
 assert.match(ws,/requireClosureVerification/);
 assert.match(wo,/<MntPmTiming /);assert.match(wo,/'pm_adjust_timing'/);assert.match(wo,/Correct actual time/);
 assert.match(timing,/\['start_end', 'Start & end'\], \['start_duration', 'Start & duration'\], \['end_duration', 'End & duration'\]/);
 assert.match(timing,/type="datetime-local"/);
 assert.match(fb,/export function BreakInFields/);assert.match(fb,/export function breakInProblems/);
 for(const src of [order,timing])assert.doesNotMatch(src,/<select|<input(?![^>]*type=["']?(checkbox|radio|file))/,'shared form controls');
});

test('Gantt saves without a confirmation dialog: the Gantt action is the audited reason',()=>{
 for(const [k,v] of Object.entries(GANTT_SOURCES)){assert.match(k,/^gantt_/);assert.ok(v.length>=10&&v.length<=500,k);}
 const plan=read('backend/maintenanceWindowPlanning.ts');
 assert.match(plan,/reason=str\(b\.reason\)\.trim\(\)\|\|GANTT_SOURCES\[source\]\|\|''/,'an unknown source still needs a typed reason');
 assert.match(plan,/'window\.rescheduled',w\.id,moves\.length\+' activities · '\+\(GANTT_SOURCES\[source\]\?source\+' · ':''\)\+reason/);
 assert.match(plan,/await deps\.authority\(ctx,wo,'MNT\.WO\.schedule'/,'scheduling authority is still required');
});

test('task steps: personal checks with time taken',()=>{
 assert.deepEqual(taskSteps({subtasks:[' Isolate ','',{name:'Inspect'},7,'Restore']}),['Isolate','Inspect','Restore']);
 assert.deepEqual(taskSteps({description:'Line one\r\n\nLine two'}),['Line one','Line two']);
 assert.deepEqual(taskSteps({subtasks:[],description:'ignored'}),[]);
 assert.equal(taskSteps({subtasks:Array.from({length:80},(_,i)=>'s'+i)}).length,60);
 const steps=['A','B','C'],raw={0:{done:true,title:'A',minutes:5,at:'2027-01-04T06:05:00Z',by:'u1',name:'Ann'},1:{done:true,title:'old text',minutes:3},5:{done:true,title:'X'},2:{done:false,title:'C'}};
 assert.deepEqual(Object.keys(stepChecks(steps,raw)),['0'],'a check counts only for the same step text and when done');
 const p=stepProgress(steps,raw);assert.equal(p.done,1);assert.deepEqual(p.open,[1,2]);assert.equal(p.minutes,5);
 const now=Date.parse('2027-01-04T06:20:00Z');
 assert.equal(suggestStepMinutes('2027-01-04T06:00:00Z',p.checks,'u1',now),15,'since my last tick');
 assert.equal(suggestStepMinutes('2027-01-04T06:00:00Z',p.checks,'u2',now),20,'since the task started');
 assert.equal(maxStepMinutes('2027-01-04T06:00:00Z',now),21);assert.equal(maxStepMinutes('bad',now),1440);
});

test('backend: step checks are personal, bounded, audited and required before completion',()=>{
 const ops=read('backend/maintenanceOperations.ts');
 const check=ops.slice(ops.indexOf("if(action==='task_step_check'){"),ops.indexOf("if(action==='finish_task_execution'){"));
 assert.match(check,/e\.status!=='in_progress'/);assert.match(check,/minutes>max/);assert.match(check,/only that person can change it/);
 assert.match(check,/by:ctx\.uid,name:name\(ctx\)/);assert.match(check,/'task\.step_checked':'task\.step_unchecked'/);
 assert.match(ops,/Only this task execution team may record feedback\.'\);\n        const steps=taskSteps\(task\)/,'only the execution team ticks steps');
 assert.match(ops,/stepChecksRequired: object\(wo\.data\.pmPaper\)\.channel !== 'paper' && taskSteps\(task\)\.length > 0/);
 assert.match(ops,/if\(e\.stepChecksRequired===true&&progress\.open\.length&&!\(pmOccurrence&&b\.stoppedEarly===true\)\)/,'End task needs every step, or a PM stop before completion');
 assert.match(ops,/if\(e\.stepChecksRequired===true&&!partial&&progress\.open\.length\)/,'completion needs every step');
 assert.match(ops,/\['start_task','task_step_check','finish_task_execution'/,'paper executions keep the paper record');
 assert.match(ops,/task_step_check:'execute'/);
 const wo=read('src/org/MntWorkOrder.tsx'),steps=read('src/org/MntTaskSteps.tsx'),order=read('src/org/MntWindowOrder.tsx');
 assert.match(wo,/<MntTaskSteps steps=\{taskSteps\(task\)\}/);assert.match(wo,/run\('task_step_check'/);assert.match(wo,/Work stopped before all steps were completed/);
 assert.match(steps,/label="Time taken \(minutes\) \*"/);assert.match(steps,/type="checkbox"/);assert.match(steps,/Mark complete/);
 assert.doesNotMatch(steps,/<select|<input(?![^>]*type=["']?(checkbox|radio|file))/);
 assert.match(order,/Done by \{doneSteps\.get/);
});
