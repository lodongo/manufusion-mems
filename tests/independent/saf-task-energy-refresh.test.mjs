import test from 'node:test';
import assert from 'node:assert/strict';
import '../helpers/maintenance-register.mjs';

const {seed,snapshot}=await import('../helpers/maintenance-fixture.ts');
const {safEquipmentRoutes,equipmentTaskSafetySnapshot,currentTaskSafetyReview}=await import('../../backend/safEquipment.ts');
const {statutoryProfile}=await import('../../backend/safStatutoryInspections.ts');
const {currentEnergyPlan}=await import('../../backend/safTaskDecision.ts');
const {lotoProgramDiagnostics}=await import('../../backend/safLotoProcedure.ts');

const mode='individual_points',empty=lotoProgramDiagnostics(mode,[])[0];
const code='SAF_03_01_001';
const values=Object.fromEntries(statutoryProfile(code,new Set()).fields.map(f=>[f.code,
 f.options?.[0]??(f.kind==='number'?100:'Fixture reference')]));
const point={code,pointId:'supply',tag:'Main Supply',status:'documented',values,photoToken:'fixture.jpg',
 procedureSteps:['Fixture procedure'],verification:'Fixture verification'};
const taskId='TSK_000000001',name='Fixture activity';
const task={taskId,name,version:3,classCodes:['AC22'],status:'energy_register_incomplete',
 assessmentOutstanding:[empty],devicesReviewed:true,deviceVersion:0,energyPlan:[],rows:[{hazard:'fixture'}],
 controlProgramVersions:{energyVersion:0},executionAuthorized:false};
const orgId='equipment_energy_fixture',root='organizations/'+orgId;
const taskPath=root+'/equipment_task_register/FILLER/tasks/'+taskId;
const registerPath=root+'/equipment_energy_sources/FILLER';
const context=body=>({uid:'tester',orgId,role:'org_super_admin',permissions:['SAF.*','ADM.*'],directPermissions:['SAF.*','ADM.*'],
 grants:[],actor:{uid:'tester',role:'org_super_admin',orgId},org:snapshot(root),me:snapshot('users/tester'),body,meta:{},query:{}});
const read=workCenterId=>safEquipmentRoutes['POST /api/org/saf/equipment-tasks/read'][0](context({workCenterId,includeRiskReport:true}));

test('read refreshes an old AC22 task after registering AC mains on that equipment only',async()=>{
 seed(root,{status:'active',modules:{SAF:true}});
 seed('users/tester',{role:'org_super_admin',orgId,status:'active'});
 seed(root+'/saf/loto_policy',{mode,version:1});
 for(const id of ['FILLER','OTHER']){
  seed(root+'/structure/'+id,{level:'work_center',name:id,status:'active'});
  seed(root+'/equipment_task_register/'+id+'/tasks/'+taskId,{...task,workCenterId:id});
 }
 const original=snapshot(taskPath);
 assert.deepEqual((await read('FILLER')).tasks[0].assessmentOutstanding,[empty]);
 seed(registerPath,{version:1,items:[point]});
 const data=await read('FILLER'),result=data.tasks[0];
 assert.deepEqual(data.controlPrograms.lotoGaps,[]);
 assert.equal(data.energy[0].tag,point.tag);
 assert.equal(data.energy[0].status,'documented');
 assert.equal(result.assessmentOutstanding.length,1);
 assert.match(result.assessmentOutstanding[0],/disposition/i);
 assert.deepEqual(result.energyPlan,[]);
 assert.equal(result.executionAuthorized,false);
 assert.deepEqual(snapshot(taskPath),original);
 assert.deepEqual((await read('OTHER')).tasks[0].assessmentOutstanding,[empty]);
 await assert.rejects(equipmentTaskSafetySnapshot(context({}),'FILLER',{registryTaskId:taskId,registryVersion:3,title:name}),
  e=>e.status===409&&/disposition/i.test(e.message)&&!e.message.includes(empty));
 // A stale open editor must not silently adopt a different energy register.
 const save=versions=>safEquipmentRoutes['POST /api/org/saf/equipment-tasks/save'][0](context({
  workCenterId:'FILLER',taskId,version:3,source:'work_assessment',controlProgramVersions:versions,
  answers:{routine:'no',body:'no',door:'no',moving:'yes',otherExposure:'no',inching:'yes'},
  permitCodes:['SAF_08_01_007'],rows:[],devicesReviewed:true,deviceVersion:0,
  energyPlan:[{pointId:point.pointId,state:'retained',reason:'Synthetic assessment fixture'}]
 }));
 seed(registerPath,{version:2,items:[{...point,status:'draft'}]});
 await assert.rejects(save(data.controlPrograms.versions),e=>e.status===409&&/register changed/i.test(e.message));
 const draft=await read('FILLER');
 assert.match(draft.tasks[0].assessmentOutstanding.join(' '),/Main Supply.*draft/i);
 assert.deepEqual(snapshot(taskPath),original);
 seed(registerPath,{version:3,items:[point]});
 const current=await read('FILLER');
 await save(current.controlPrograms.versions);
 const updated=(await read('FILLER')).tasks[0];
 assert.equal(updated.version,4);
 assert.equal(updated.energyPlan[0].tag,point.tag);
 assert.equal(updated.energyPlan[0].state,'retained');
 assert.equal(updated.status,'task_assessment_pending');
 assert.match(updated.assessmentOutstanding.join(' '),/No risk assessment/);
 assert.equal(updated.verificationStatus,'pending_verification');
 assert.equal(updated.executionAuthorized,false);
});

test('only a matching current point and tag carry a decision into the plan',()=>{
 const retained={pointId:point.pointId,tag:point.tag,state:'retained'};
 const versions={energyVersion:4,utilityVersion:1,policyVersion:2};
 const saved={...task,status:'review_required',controlProgramVersions:versions,
  energyPlan:[retained],assessmentOutstanding:[],assessmentCompletedAt:'saved'};
 const gaps=(energy,t=saved,v=versions)=>currentTaskSafetyReview(t,{energy,versions:v,lotoGaps:[]},0).assessmentOutstanding;
 assert.deepEqual(gaps([point]),[]);
 assert.match(gaps([point],saved,{...versions,utilityVersion:2})[0],/review.*save/i);
 for(const other of [{...point,tag:'Replacement'},{...point,pointId:'new'}]){
  assert.deepEqual(currentEnergyPlan([other],[retained]),[]);
  assert.match(gaps([other])[0],/disposition/);
 }
 assert.deepEqual(currentEnergyPlan([point],[retained,retained]),[retained]);
 const second={...point,pointId:'auxiliary',tag:'Auxiliary supply'};
 assert.match(gaps([point,second])[0],/disposition/);
 assert.deepEqual(currentEnergyPlan([point],[retained,{...second,state:'isolate'}]),[retained]);
});

test('current LOTO requirements never clear independent risk or device gaps',()=>{
 const review=(code,lotoGaps=[])=>currentTaskSafetyReview({...task,classCodes:[code],rows:[],status:'intolerable'},
  {energy:[point],versions:{energyVersion:1},lotoGaps},2).assessmentOutstanding.join(' ');
 for(const code of ['AC03','AC05','AC06','AC22']){
  const result=review(code);
  assert.match(result,/No risk assessment/);
  assert.match(result,/revision 0 to 2/);
  assert.match(result,/intolerable/);
  assert.match(result,code==='AC03'?/review the current equipment energy plan/i:/disposition/);
  assert.doesNotMatch(result,/No hazardous energy points/);
  assert.match(review(code,['Current point issue']),/Current point issue/);
 }
 const short={...task,classCodes:['AC02'],assessmentOutstanding:['Short Intervention safeguards required']};
 assert.deepEqual(currentTaskSafetyReview(short,{energy:[],versions:{},lotoGaps:[empty]},0).assessmentOutstanding,short.assessmentOutstanding);
});
