import test from 'node:test';import assert from 'node:assert/strict';
const {measure}=await import('../../backend/maturityMetrics.ts'),{METRICS,AUTOMATIC,bindingFor,measuredLevel}=await import('../../src/shared/maturityAssess.ts');
const now=Date.parse('2027-01-01T12:00:00Z'),ago=n=>new Date(now-n*864e5).toISOString(),day=n=>ago(n).slice(0,10),doc=(id,data)=>({id,data}),base={actions:[],tasks:[],orders:[],requests:[],incidents:[]},of=x=>measure({...base,...x},'2027-01-01',now);
test('without records no figure is invented',()=>{const m=of({});assert.deepEqual(Object.keys(m).sort(),METRICS.map(x=>x.key).sort());assert.ok(METRICS.every(x=>m[x.key].value===null),JSON.stringify(m));});
test('maintenance: planned care, sudden work and machines that failed twice',()=>{
 const o=(id,t,tag,late,extra={})=>doc(id,{maintenanceTypeCode:t,assetTag:tag,status:'closed',createdAt:ago(30),closedAt:ago(late?5:12),scheduledEnd:day(10),...extra});
 const m=of({orders:[o('1','MAI-001','A',false),o('2','MAI-008','A',false),o('3','MAI-001','B',true),o('4','MAI-006','C',false),o('5','MAI-007','C',false),o('6','MAI-006','D',false),o('7','MAI-002','D',false),o('8','MAI-006','D',false,{status:'cancelled'}),o('9','MAI-006','D',false,{createdAt:ago(200),closedAt:ago(190)})]});
 assert.equal(m.pm_on_time.value,66.7);assert.equal(m.pm_on_time.count,3);assert.equal(m.breakdown_share.count,7);assert.equal(m.breakdown_share.value,42.9);assert.equal(m.fault_repeat.value,1,'corrective, cancelled and old orders do not count');
 const r=of({requests:[doc('a',{createdAt:ago(9),status:'open'}),doc('b',{createdAt:ago(2),status:'open'}),doc('c',{createdAt:ago(9),status:'rejected'}),doc('d',{createdAt:ago(9),convertedAt:ago(8)})]});assert.equal(r.request_open.value,1);
});
test('work-order timeliness includes date-and-time schedules and falls back to a valid due date',()=>{
 const m=of({orders:[
  doc('on-time',{maintenanceTypeCode:'MAI-001',status:'closed',createdAt:ago(30),scheduledEnd:day(10)+'T16:30',closedAt:ago(12)}),
  doc('late',{maintenanceTypeCode:'MAI-001',status:'closed',createdAt:ago(30),scheduledEnd:day(10)+'T16:30:00.000Z',closedAt:ago(5)}),
  doc('fallback',{maintenanceTypeCode:'MAI-002',status:'closed',createdAt:ago(30),scheduledEnd:'invalid',dueDate:day(10),closedAt:ago(12)}),
  doc('overdue',{status:'scheduled',createdAt:ago(30),scheduledEnd:day(10)+'T16:30'}),
  doc('undated',{status:'closed',createdAt:ago(30),scheduledEnd:'invalid',closedAt:ago(5)})
 ]});
 assert.deepEqual(m.order_on_time,{value:66.7,count:3});
 assert.deepEqual(m.pm_on_time,{value:50,count:2});
 assert.deepEqual(m.order_overdue,{value:100,count:1});
});
test('ideas, actions, people, results, stock and production',()=>{
 const m=of({people:10,active:4,actions:[doc('1',{status:'closed',createdAt:ago(30),verifiedAt:ago(20),dueDate:day(20)}),doc('2',{status:'closed',createdAt:ago(30),verifiedAt:ago(10),dueDate:day(20)})],
  ideas:[doc('1',{at:ago(40),decidedAt:ago(35),status:'promoted'}),doc('2',{at:ago(40),decidedAt:ago(10),status:'declined'}),doc('3',{at:ago(30),status:'new'}),doc('4',{at:ago(3),status:'new'})],
  runs:[doc('1',{sectionId:'S',programCode:'P',status:'archived',score:{score:4.2},archivedAt:ago(200),scheduledDate:day(210),lockedAt:ago(211)}),doc('2',{sectionId:'S',programCode:'P',status:'archived',score:{score:3.8},archivedAt:ago(100),scheduledDate:day(110),lockedAt:ago(109),lockedLate:true}),doc('3',{sectionId:'S',programCode:'P',status:'created',scheduledDate:'2027-02-01'}),doc('4',{sectionId:'S',programCode:'P',status:'archived',score:{score:1},archivedAt:ago(500),scheduledDate:day(510),lockedAt:ago(510)})],
  counts:[doc('1',{createdAt:ago(5),status:'reconciled',lines:[{expected:5,counted:5,verified:true},{expected:5,counted:4,verified:true},{expected:5,counted:null},{expected:0,counted:0,verified:true}]}),doc('2',{createdAt:ago(5),status:'disregarded',lines:[{expected:5,counted:1,verified:true}]})],
  production:[doc('1',{status:'closed',end:day(10),closing:{closedAt:ago(12)}}),doc('2',{status:'closed',end:day(10),closing:{closedAt:ago(3)}}),doc('3',{status:'released',end:day(10)})]});
 assert.deepEqual([m.action_days.value,m.idea_answered.value,m.idea_used.value,m.people_active.value],[15,33.3,50,40]);assert.deepEqual([m.assessment_on_time.value,m.score_low.value,m.score_fall.value],[50,70,10]);assert.deepEqual([m.stock_accuracy.value,m.stock_accuracy.count,m.production_on_time.value],[66.7,3,50]);
});
test('every automatic link has targets in order, and the levels follow them',()=>{
 for(const code of Object.keys(AUTOMATIC)){const b=bindingFor({}, {}, code);assert.ok(b&&b.levels.every((v,i)=>i===0||(b.better==='above'?v>=b.levels[i-1]:v<=b.levels[i-1])),code);assert.equal(measuredLevel(b,null),null);}
 const b=bindingFor({}, {}, 'MAT-CRI-5S-02-172');assert.deepEqual([80,90,97,98.5,99.4].map(v=>measuredLevel(b,v)),[1,2,3,4,5]);
});
