import test from 'node:test';
import assert from 'node:assert/strict';
import {buildYear,DEFAULT_SETTINGS} from '../../backend/finCore.ts';

const utc=s=>Date.parse(s+'T00:00:00Z');
const DAY=86400000;
const standard = type=>({...DEFAULT_SETTINGS,calendarType:type,yearStartMonth:1,yearNaming:'start',yearEndRule:'nearest',weekEndDay:6,extraWeekPeriod:0});

test('Gregorian leap day occurs within generated calendar-month financial periods',()=>{
  const y=buildYear(2024,standard('month'),null);
  assert.equal(y.start,'2024-01-01');
  assert.equal(y.end,'2024-12-31');
  assert.equal(y.periods[1].end,'2024-02-29');
  assert.equal(y.periods.filter(x=>!x.special).length,12);
});
for(const type of ['445','454','544','13x4','weekly','quarterly','custom']){
 test(type+' builds 52/53-week periods with no gaps or overlap',()=>{
   const s=standard(type);
   const one=buildYear(2025,s,null);
   const two=buildYear(2026,s,one.end);
   assert.equal(utc(two.start)-utc(one.end),DAY);
   for(const y of [one,two]){
     const normal=y.periods.filter(x=>!x.special);
     assert.equal(normal[0].start,y.start);
     assert.equal(normal.at(-1).end,y.end);
     assert.equal(normal.reduce((sum,p)=>sum+(p.weeks||0),0),y.weeks);
     normal.slice(1).forEach((p,i)=>assert.equal(utc(p.start)-utc(normal[i].end),DAY));
     assert.ok([52,53].includes(y.weeks));
   }
 });
}
test('explicit week placement works in 53-week years',()=>{
  const s={...standard('445'),extraWeekPeriod:1};
  let fy=2020;
  let found=null;
  for(;fy<2035;fy++){
    const year=buildYear(fy,s,null);
    if(year.weeks===53){found=year;break;}
  }
  assert.ok(found);
  assert.equal(found.periods[0].weeks,5);
  assert.equal(found.periods[11].weeks,5);
});
test('week boundary on or after month end yields complete financial weeks',()=>{
  const s={...standard('445'),yearEndRule:'on_or_after'};
  const y=buildYear(2027,s,null);
  assert.ok([52,53].includes(y.weeks));
  assert.equal(new Date(utc(y.end)).getUTCDay(),6);
});
test('changed rules that create gaps are not accepted for a continuing fiscal year',()=>{
  const one=buildYear(2026,standard('month'),null);
  assert.throws(()=>buildYear(2027,{...standard('month'),yearStartMonth:2},one.end));
});

test('custom 52-week distribution generates the specified period count',()=>{
  const s={...standard('custom'),customWeeks:[2,3,4,5,6,7,8,9,8]};
  const year=buildYear(2025,s,null);
  assert.equal(year.periods.filter(p=>!p.special).length,9);
  assert.equal(year.periods.filter(p=>!p.special).reduce((n,p)=>n+p.weeks,0),year.weeks);
});

import {ruleLibrary,updateRule} from '../../backend/calendarRules.ts';
import {DEFAULT_SETTINGS as ruleDefaults} from '../../backend/finCore.ts';
test('named calendar rules preserve one default and legacy approved configuration',()=>{
 const initial=ruleLibrary(undefined,ruleDefaults);
 assert.equal(initial.defaultId,'CAL_001');
 const second=updateRule(initial,{id:'',name:'Retail calendar',config:{...ruleDefaults,calendarType:'13x4'},makeDefault:false},ruleDefaults.authority);
 assert.equal(second.rules.length,2);assert.equal(second.defaultId,'CAL_001');
 const r=second.rules[1];
 const active=updateRule(second,{id:r.id,name:r.name,config:r.config,makeDefault:true},ruleDefaults.authority);
 assert.equal(active.defaultId,r.id);assert.equal(active.rules.length,2);
 assert.equal(initial.rules.length,1);
});

import {sameCalendarPeriods,budgetPeriodEnabled,budgetYearEnabled} from '../../backend/calendarYearControls.ts';
test('calendar comparison catches shifted dates; budget eligibility is independent of posting',()=>{
 const p={no:1,start:'2027-01-01',end:'2027-01-31',special:false,weeks:null};
 assert.equal(sameCalendarPeriods([p],[{...p}]),true);
 assert.equal(sameCalendarPeriods([p],[{...p,end:'2027-01-30'}]),false);
 assert.equal(budgetPeriodEnabled(p),true);
 assert.equal(budgetPeriodEnabled({...p,budgetEnabled:false}),false);
 assert.equal(budgetPeriodEnabled({...p,special:true}),false);
 assert.equal(budgetYearEnabled({budgetEnabled:false}),false);
});

import {forceDeletableCalendarRecord,calendarDependencyFingerprint,forceDeleteYearReview} from '../../backend/calendarResetDependencies.ts';
test('calendar force deletion supports scoped finance records regardless of status',()=>{
 assert.equal(forceDeletableCalendarRecord('Period-end runs',{kind:'trial_balance'}),true);
 assert.equal(forceDeletableCalendarRecord('Period-end runs',{kind:'inventory',status:'differences'}),true);
 assert.equal(forceDeletableCalendarRecord('Period-end runs',{kind:'inventory',status:'adjusted'}),true);
 assert.equal(forceDeletableCalendarRecord('Period-end runs',{kind:'inventory',journalId:'J1'}),true);
 assert.equal(forceDeletableCalendarRecord('GL budget drafts',{status:'draft'}),true);
 assert.equal(forceDeletableCalendarRecord('Approved budgets',{status:'approved'}),true);
 assert.equal(forceDeletableCalendarRecord('Journals',{}),true);
 assert.notEqual(calendarDependencyFingerprint([{path:'p',version:'1'}]),calendarDependencyFingerprint([{path:'p',version:'2'}]));
});

import {eligiblePeriodNumbers,normalizedPeriodSelection} from '../../backend/calendarPeriodSelection.ts';
test('bulk period selection allows multiple open or closing periods and separates reopen/lock',()=>{
 const periods=[{no:1,status:'closed'},{no:2,status:'open'},{no:3,status:'closing'},{no:4,status:'future'},{no:5,status:'locked'}];
 assert.deepEqual(eligiblePeriodNumbers(periods,'closed'),[2,3]);
 assert.deepEqual(eligiblePeriodNumbers(periods,'open'),[4]);
 assert.deepEqual(eligiblePeriodNumbers(periods,'reopen'),[1]);
 assert.deepEqual(eligiblePeriodNumbers(periods,'locked'),[1]);
 assert.deepEqual(normalizedPeriodSelection([3,2]),[2,3]);
 assert.throws(()=>normalizedPeriodSelection([2,2]),/distinct/);
 assert.throws(()=>normalizedPeriodSelection([]),/distinct/);
});

test('test force deletion permits earlier years and posted or approved records, even without dependencies',()=>{
 const input={count:6,allVersioned:true,postingEvidence:true,laterYears:[2026,2027]};
 const review=forceDeleteYearReview(input);assert.equal(review.canForce,true);assert.equal(review.warnings.length,2);assert.deepEqual(review.blockers,[]);
 assert.equal(forceDeleteYearReview({...input,count:0}).canForce,true);
 assert.equal(forceDeleteYearReview({...input,allVersioned:false}).canForce,false);
 assert.equal(forceDeletableCalendarRecord('Finance requests',{status:'pending'}),true);
 assert.equal(forceDeletableCalendarRecord('Posting keys',{}),true);
 assert.equal(forceDeletableCalendarRecord('Unrelated organization records',{}),false);
});

import {calendarYearDisplayStatus,calendarBudgetDisplay} from '../../backend/calendarYearControls.ts';
test('calendar colour semantics keep posting state separate from budget eligibility',()=>{
 const p={status:'future',special:false,budgetEnabled:true};
 const y={status:'active',budgetEnabled:true,periods:[p]};
 assert.equal(calendarYearDisplayStatus(y),'future');assert.equal(calendarBudgetDisplay(y),true);
 assert.equal(calendarYearDisplayStatus({...y,periods:[{...p,status:'open'}]}),'active');
 assert.equal(calendarYearDisplayStatus({...y,periods:[{...p,status:'closed'}]}),'periods_closed');
 assert.equal(calendarBudgetDisplay({...y,budgetEnabled:false}),false);
 assert.equal(calendarBudgetDisplay({...y,periods:[{...p,budgetEnabled:false}]}),false);
 assert.equal(calendarBudgetDisplay({...y,periods:[{...p,special:true}]}),false);
 assert.equal(calendarBudgetDisplay({...y,status:'draft'}),false);
});

import {financeLocalDate,automaticPeriodStatus,postingPermitted,requestedPeriodStatus} from '../../backend/calendarLifecycle.ts';
test('midnight transition uses legal entity timezone; closing and locked periods are not reopened',()=>{
 const p={start:'2026-11-28',end:'2027-01-01',status:'future',special:false};
 assert.equal(financeLocalDate(new Date('2026-11-27T21:00:00Z'),'Africa/Nairobi'),'2026-11-28');
 assert.equal(financeLocalDate(new Date('2026-11-27T20:59:59Z'),'Africa/Nairobi'),'2026-11-27');
 assert.equal(automaticPeriodStatus(p,'2026-11-27'),'future');
 assert.equal(automaticPeriodStatus(p,'2026-11-28'),'open');
 assert.equal(automaticPeriodStatus({...p,status:'open'},'2027-01-02'),'closing');
 assert.equal(automaticPeriodStatus({...p,status:'closed'},'2027-01-02'),'closed');
 assert.equal(automaticPeriodStatus({...p,status:'locked'},'2027-01-02'),'locked');
 assert.equal(automaticPeriodStatus({...p,special:true},'2027-01-02'),'future');
 assert.equal(postingPermitted('closing',false),false);assert.equal(postingPermitted('closing',true),true);
 assert.equal(postingPermitted('closed',true),false);
 assert.equal(requestedPeriodStatus('closed','reopen'),'closing');assert.equal(requestedPeriodStatus('closed','open'),'closing');
});

import {readFileSync} from 'node:fs';
test('financial calendar list keeps navigation compact and year setup follows calendar rules',()=>{
 const cal=readFileSync('src/org/FinCalendar.tsx','utf8'),setup=readFileSync('src/org/FinSetup.tsx','utf8'),css=readFileSync('src/index.css','utf8');
 const admin=cal.slice(cal.indexOf('export function FinancialYearSetup'),cal.indexOf('export function FinancialYears'));
 const list=cal.slice(cal.indexOf('export function FinancialYears'),cal.indexOf('// ----- One period'));
 assert.match(admin,/Current date period/);assert.match(admin,/Add a financial year/);assert.match(admin,/calendar\/year\/add/);assert.match(admin,/data.can.calendar_manage/);
 assert.doesNotMatch(list,/title='Current date period'|title='Add a financial year'|>Open financial year</);
 assert.match(list,/aria-label=\{'View financial year '/);assert.match(list,/cal-year-card cal-year-/);assert.match(list,/calendarBudgetDisplay\(y\)\?' cal-year-budgetable'/);
 assert.match(setup,/Calendar rules', icon: CalendarCheck \}, \{ value: 'years', label: 'Financial year setup'/);
 assert.match(css,/\.cal-year-budgetable \{border-color:#2563eb/);
});
