import test from 'node:test';
import assert from 'node:assert/strict';
import {childrenOf,cellsOf,nextOf,readInsight,statesOf,summaryOn,trendOf,wayTo} from '../src/shared/maturityInsight';
import {statusLevels,statusOf,statusRows} from '../src/shared/maturityStatus';
import {datesBetween,momentOf,newCalendar,nextDue,targetAfter} from '../src/shared/maturityPlan';

const kpi={first:2,step:.3,goal:4},run=(id:string,sectionId:string,day:string,score:number,target:number,extra={})=>({id,sectionId,programCode:'X',status:'archived',archivedAt:day,scheduledDate:day,score:{score,themes:[]},target,...extra});
const section=(id:string,department:string,programs:object)=>({id,name:id,code:'',department,included:true,programs});
const data={today:'2026-08-15',programs:[{code:'X',enabled:true},{code:'Y',enabled:true}],calendar:{...newCalendar('2026-01-01')},
 sites:[{id:'S1',name:'One',upper:[{id:'G',name:'Group'}],sections:[section('A','Ops',{X:{included:true,kpi,nextDate:'2026-10-01'}}),section('B','Ops',{X:{included:true,kpi,nextDate:'2026-10-01'}})]},{id:'S2',name:'Two',upper:[{id:'G',name:'Group'}],sections:[section('C','',{X:{included:true,kpi,nextDate:'2026-07-01'},Y:{included:true,kpi,nextDate:'2026-09-01'}})]}],
 runs:[run('1','A','2026-02-10',2,2),run('2','A','2026-05-10',3,2.3),run('3','B','2026-05-11',1,2),run('4','C','2026-05-12',4,2)]};
test('scores, targets and coverage hold at every level and on every day',()=>{
 const x=readInsight(data),all=x.cells;
 assert.deepEqual(childrenOf(x,x.root).map(n=>n.id),['S1','S2']);assert.deepEqual(wayTo(x,'A').map(n=>n.name),['Organization','One','Ops','A']);assert.deepEqual(childrenOf(x,'S1').map(n=>n.name),['Ops']);
 // Site one is the mean of 3 and 1, the organization the mean of its two sites.
 assert.equal(summaryOn(cellsOf(x,'S1'),data.today).score,2);const now=summaryOn(all,data.today,'2026-01-01');assert.equal(now.score,3);assert.equal(now.assessed,3);assert.equal(now.total,4);assert.equal(now.onTarget,2);
 assert.equal(summaryOn(cellsOf(x,'A'),data.today).next,3.3);assert.equal(summaryOn(all,'2026-03-01').score,2);
 const t=trendOf(all,'quarter',data.today);assert.deepEqual(t.map(p=>[p.label,p.score,p.done]),[['Q1 26',2,1],['Q2 26',3,3],['Q3 26',3,0]]);
 assert.deepEqual(statesOf(all),{assessed:2,open:0,waiting:1,overdue:1});assert.equal(nextOf(all,data.today)?.day,'2026-09-01');
});
test('the calendar counts from its start date, and a target stops at the goal',()=>{
 const c={...newCalendar('2026-01-31'),programs:{X:'monthly' as const}};assert.deepEqual(datesBetween(c,'X','2026-02-01','2026-04-30'),['2026-02-28','2026-03-31','2026-04-30']);assert.deepEqual(datesBetween(c,'Y','2026-01-01','2026-12-31'),['2026-01-31','2026-04-30','2026-07-31','2026-10-31']);
 assert.equal(nextDue(c,'X',{}),'2026-01-31');assert.equal(nextDue(c,'X',{since:'2026-03-31'}),'2026-03-31');assert.equal(nextDue(c,'X',{latest:{scheduledDate:'2026-02-28',at:'2026-04-02T08:00:00Z'}}),'2026-04-30');
 assert.equal(nextDue({...c,programs:{X:'weekly'}},'X',{latest:{scheduledDate:'2030-01-01'}}),'2030-01-05');
 assert.equal(targetAfter(kpi,null),2);assert.equal(targetAfter(kpi,2.45),2.75);assert.equal(targetAfter(kpi,3.9),4);assert.equal(targetAfter(kpi,4.6),4);
 assert.equal(new Date(momentOf('2027-01-01','17:00','Africa/Nairobi')).toISOString(),'2027-01-01T14:00:00.000Z');
});

test('the status table counts the latest assessment of each area, its points and its actions',()=>{
 const live={id:'9',sectionId:'A',programCode:'X',status:'active',scheduledDate:'2026-10-01',progress:{score:3.5,answered:2},criterionCount:4},x=readInsight({...data,runs:[...data.runs,live]}),act=(runId:string,status:string,dueDate:string)=>({runId,status,dueDate});
 const all=statusOf(x.cells,[act('2','closed','2026-06-01'),act('9','open','2026-08-01'),act('3','open','2026-09-01'),act('1','open','2026-03-01')],data.today);
 // A is open again, B and C are closed, and Y in C has nothing yet.
 assert.deepEqual([all.areas,all.started,all.finished,all.open],[4,3,2,1]);assert.equal(all.live,3.5);
 // Levels 3, 1 and 4 are 50, 0 and 75 points of 100; the area without a result gives none.
 assert.deepEqual([all.points,all.possible],[125,400]);
 // The action of an assessment before the last one does not count.
 assert.deepEqual([all.actions,all.closed,all.late],[3,1,1]);
 assert.deepEqual(statusLevels(x,x.cells),['upper','site','department','cost_center']);
 const sites=statusRows(x,x.cells,'site',[],data.today);assert.deepEqual(sites.map(r=>[r.id,r.areas]),[['S1',2],['S2',2]]);assert.deepEqual(statusRows(x,x.cells,'programs',[],data.today).map(r=>[r.id,r.finished]),[['X',2],['Y',0]]);
});
