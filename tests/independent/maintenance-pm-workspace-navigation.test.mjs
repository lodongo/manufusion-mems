import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {NO_PM_CAPABILITIES,PM_STAGES,PM_VIEW_IDS,pmViewAccess,pmLandingView,pmIsTechnicianOnly,pmRoleBadges,pmViewFromRoute,pmStageCounts,pmFunnel} from '../../src/shared/pmWorkspace.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const caps=over=>({...NO_PM_CAPABILITIES,dashboard:true,...over});
const visible=c=>PM_VIEW_IDS.filter(v=>pmViewAccess(c,v).view);

test('lifecycle stages are ordered and each has a distinct status vocabulary',()=>{
 assert.deepEqual(PM_STAGES.map(s=>s.id),['schedules','staging','calling','scheduling','execution','closing']);
 assert.deepEqual(PM_STAGES.map(s=>s.step),[1,2,3,4,5,6]);
 for(const s of PM_STAGES){assert.ok(s.statuses.length>=2,s.id);assert.equal(new Set(s.statuses.map(x=>x.code)).size,s.statuses.length);}
});

test('technicians are separated from planning, staging and calling and land on their own tasks',()=>{
 const tech=caps({execute:true});
 assert.equal(pmIsTechnicianOnly(tech),true);
 assert.equal(pmLandingView(tech),'my_tasks');
 for(const v of ['staging','calling','scheduling','hierarchy','governance'])assert.equal(pmViewAccess(tech,v).view,false,v);
 for(const v of ['my_tasks','execution'])assert.equal(pmViewAccess(tech,v).act,true,v);
 assert.equal(pmViewAccess(tech,'closing').view,true);assert.equal(pmViewAccess(tech,'closing').act,false);
 assert.deepEqual(pmRoleBadges(tech),['Technician']);
});

test('planners oversee the pipeline read-only and act only where authorized; controller stages and calls',()=>{
 const planner=caps({plan:true,safety:true});
 assert.equal(pmIsTechnicianOnly(planner),false);
 assert.deepEqual(visible(planner).filter(v=>PM_STAGES.some(s=>s.id===v)),PM_STAGES.map(s=>s.id));
 assert.equal(pmViewAccess(planner,'scheduling').act,true);
 assert.equal(pmViewAccess(planner,'staging').act,false);assert.match(pmViewAccess(planner,'staging').reason,/PM controller/);
 assert.equal(pmViewAccess(planner,'calling').act,false);
 assert.equal(pmViewAccess(planner,'governance').view,false);
 const admin=caps({stage:true,call:true,governance:true,approve:true,plan:true,scheduleEdit:true,lifecycleEdit:true,execute:true,close:true});
 for(const v of ['staging','calling','scheduling','closing','governance'])assert.equal(pmViewAccess(admin,v).act,true,v);
 assert.equal(pmLandingView(admin),'overview');
 assert.equal(pmLandingView(caps({dashboard:false})),'schedules');
 assert.equal(pmViewAccess(caps({dashboard:false}),'overview').view,false);
});

test('legacy PM tab bookmarks resolve to the new views and unknown segments are ignored',()=>{
 assert.equal(pmViewFromRoute('dashboard'),'overview');assert.equal(pmViewFromRoute('generation'),'staging');
 assert.equal(pmViewFromRoute('portfolio'),'scheduling');assert.equal(pmViewFromRoute('my_execution'),'my_tasks');
 assert.equal(pmViewFromRoute('compliance'),'closing');assert.equal(pmViewFromRoute('configuration'),'schedules');
 assert.equal(pmViewFromRoute('calling'),'calling');assert.equal(pmViewFromRoute('../admin'),null);assert.equal(pmViewFromRoute(''),null);
});

test('rail counts and funnel never invent figures',()=>{
 const empty=pmStageCounts(null,null,'');
 for(const k of ['calling','scheduling','execution','closing'])assert.equal(empty[k].value,null,k);
 assert.equal(empty.schedules.value,null);
 const c=pmStageCounts({notCalled:2,awaitingPlanning:0,issued:3,overdueCurrent:1,awaitingClosure:4},{active:7,draft:1},'2026-12-11');
 assert.equal(c.calling.value,2);assert.equal(c.calling.tone,'warn');assert.equal(c.scheduling.tone,'success');
 assert.equal(c.execution.tone,'danger');assert.equal(c.execution.note,'1 overdue');assert.equal(c.closing.value,4);
 assert.equal(c.schedules.value,7);assert.equal(c.schedules.note,'1 draft');assert.equal(c.staging.value,null);assert.match(c.staging.note,/2026-12-11/);
 assert.deepEqual(pmFunnel(null),[]);
 const f=pmFunnel({called:8,planned:6,returned:4,completed:2,closed:1});
 assert.deepEqual(f.map(x=>x.share),[100,75,50,25,12.5]);
 assert.ok(pmFunnel({called:0}).every(x=>x.share===null));
});

test('workspace route is read-only and PM screens follow the lifecycle shell',()=>{
 const api=read('backend/preventiveMaintenance.ts'),route=api.slice(api.indexOf("'POST /api/org/mnt/pm/workspace'"),api.indexOf("'POST /api/org/mnt/pm/metrics'"));
 assert.match(route,/orgRoute\('org\.mnt\.pm\.workspace','MNT\.view'/);
 assert.doesNotMatch(route,/withLock|writeDoc|commitChecked|pmAuthorize/);
 assert.match(route,/stage:admin,call:admin/);assert.match(route,/plan:can\('MNT\.WO\.plan'\)/);assert.match(route,/execute:can\('MNT\.WO\.execute'\)/);
 assert.match(read('backend/maintenancePmDashboard.ts'),/rows:ctx\.body\.summaryOnly===true\?\[\]/);
 const shell=read('src/org/MntPreventiveMaintenance.tsx');
 assert.match(shell,/<SubmoduleHeader title=/);assert.match(shell,/<MntPmStageRail /);
 assert.match(shell,/navigate\('organization_home\/mnt_preventive_maintenance\/'\+v/);
 assert.match(shell,/<PmRestricted title=/);
 assert.match(shell,/<MntPmGeneration key='staging' mode='staging'\/>/);assert.match(shell,/<MntPmGeneration key='calling' mode='calling'\/>/);
 assert.match(shell,/stage='scheduling'/);assert.match(shell,/stage='execution'/);assert.match(shell,/stage='closing'/);
 assert.doesNotMatch(shell,/const PM_MENU=/);
 const gen=read('src/org/MntPmGeneration.tsx');
 assert.match(gen,/MODE_STATES:Record<'staging'\|'calling'/);assert.match(gen,/mode==='staging'\s*\n?\s*\?data\?\.editable&&manual&&<Button/);
 const mine=read('src/org/MntPmMyExecution.tsx');
 assert.match(mine,/Before starting: confirm the required machine state, isolation \/ LOTO and permits/);
 assert.match(mine,/saveDraft\(scope,pass,draft\)/);assert.match(mine,/pm_record_observation/);
 const schedule=read('src/org/MntPreventiveMaintenance.tsx');
 assert.match(schedule,/function ScheduleActivitySafety/);assert.match(schedule,/action:'tasks',nodeId:d\.nodeId,taskCode:d\.taskCode,releaseId:d\.releaseId/);
});
