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

test('work-order decision links name only missing physical points and never choose an action',async()=>{
 const {pendingEnergyDecisions,energyDecisionPrompt,energyPlanConflict}=await import('../../backend/safTaskDecision.ts');
 const first={pointId:'a',tag:'Main Supply',label:'AC mains'},second={pointId:'b',tag:'Auxiliary',label:'Air'};
 const points=[first,second],saved=[{...first,state:'isolate',reason:''}];
 const before=JSON.stringify({points,saved});
 assert.deepEqual(pendingEnergyDecisions('AC22',points,saved),[second]);
 assert.match(energyDecisionPrompt([first]),/Review Main Supply.*save/);
 assert.match(energyDecisionPrompt(points),/Main Supply and 1 more energy point/);
 assert.deepEqual(pendingEnergyDecisions('AC05',[{...first,tag:'Replaced'}],saved),[{...first,tag:'Replaced'}]);
 assert.deepEqual(pendingEnergyDecisions('AC03',points,[]),[]);
 assert.deepEqual(pendingEnergyDecisions('AC02',points,[]),[]);
 assert.equal(JSON.stringify({points,saved}),before);
 assert.match(energyPlanConflict('AC22',saved),/Ask Safety/);
 assert.match(energyPlanConflict('AC05',[{state:'not_applicable'}]),/AC05/);
 assert.match(energyPlanConflict('AC06',saved),/AC06/);
 assert.equal(energyPlanConflict('AC06',[...saved,{state:'retained'}]),'');
 assert.equal(energyPlanConflict('AC03',saved),'');
});

test('assessment options only include the recorded equipment and its own assembly descendants',async()=>{
 const {assessmentEquipmentOptions}=await import('../../backend/maintenanceAssessmentResources.ts');
 const n=(id,level,parentId)=>({id,data:{name:id,code:id,level,parentId}});
 const nodes=[n('A','work_center','root'),n('B','work_center','root'),n('sub','section','A'),
  n('ok','assembly','sub'),n('other','assembly','B'),n('broken','assembly','missing'),n('cycle','assembly','cycle')];
 assert.deepEqual(assessmentEquipmentOptions(nodes,'A').map(x=>x.id),['A','ok']);
 assert.deepEqual(assessmentEquipmentOptions(nodes,'missing'),[]);
 assert.deepEqual(assessmentEquipmentOptions(nodes,''),[]);
});

test('a documented point with one task decision still due clears only after a valid save and re-read',async()=>{
 const id='REVIEW',path=root+'/equipment_task_register/'+id+'/tasks/'+taskId;
 const rating={matrixVersion:1,ratings:{fixture:1}};
 const baseline={code:'AC22',version:1,status:'recorded',rows:[{hazard:'Fixture',before:rating,after:rating,controls:[]}]};
 seed(root,{status:'active',modules:{SAF:true}});
 seed('users/tester',{role:'org_super_admin',orgId,status:'active'});
 seed(root+'/saf/risk_matrix',{configuration:{version:1}});
 seed(root+'/saf/loto_policy',{mode,version:1});
 seed(root+'/structure/'+id,{level:'work_center',name:id,status:'active'});
 seed(root+'/equipment_activity_class_risks/'+id+'_AC22',baseline);
 seed(root+'/equipment_energy_sources/'+id,{version:2,items:[point]});
 seed(path,{...task,workCenterId:id,version:5,noAdditionalRisks:true,rows:[],classBaseline:[baseline]});
 const data=await read(id);
 assert.equal(data.tasks[0].assessmentOutstanding.length,1);
 assert.match(data.tasks[0].assessmentOutstanding[0],/Review Main Supply/);
 const save=decision=>safEquipmentRoutes['POST /api/org/saf/equipment-tasks/save'][0](context({
  workCenterId:id,taskId,version:5,source:'work_assessment',controlProgramVersions:data.controlPrograms.versions,
  answers:{routine:'no',body:'no',door:'no',moving:'yes',otherExposure:'no',inching:'yes'},
  permitCodes:['SAF_08_01_007'],rows:[],noAdditionalRisks:true,devicesReviewed:true,deviceVersion:0,
  energyPlan:[{pointId:point.pointId,...decision}]
 }));
 await assert.rejects(save({state:'retained',reason:'short'}),e=>e.status===400);
 await assert.rejects(save({state:'not_applicable',reason:'Synthetic conflict'}),e=>e.status===400&&/AC22/.test(e.message));
 assert.equal(snapshot(path).data.version,5);
 await save({state:'retained',reason:'Synthetic assessment fixture'});
 const saved=(await read(id)).tasks[0];
 assert.equal(saved.version,6);
 assert.deepEqual(saved.assessmentOutstanding,[]);
 assert.ok(saved.assessmentCompletedAt);
 const result=await equipmentTaskSafetySnapshot(context({}),id,{registryTaskId:taskId,registryVersion:6,title:name});
 assert.equal(result.verificationStatus,'pending_verification');
 assert.equal(result.executionAuthorized,false);
});
