import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineeringSource} from './assetEngineeringLibrary';
import {taskDecisionPath} from './safTaskDecision';
import {pmSafetyRequirements} from './catalogueSafety';
import {PART} from './assetEngineeringExtension';
import {enrichAssetActivity,assetEnergyDefaults,statutoryActivitiesForAssembly} from './assetPmMasterDefaults';
import {deepenStandardType,depthIssues,depthRiskScenarios,validateFailureClasses,DEPTH_REVISION} from './standardTypeDepth';

type Obj=Record<string,any>;
const p=engineeringSource();
const part=(code:string)=>JSON.parse(p.parts.find(x=>x.code===code)!.json) as Obj;
const cat=part(PART.catalogue);
const fmMaster=new Set(JSON.parse(readFileSync(new URL('./assetFailureData/failure-modes.json',import.meta.url),'utf8')).categories.flatMap((c:Obj)=>c.subcategories.flatMap((s:Obj)=>s.items.map((i:Obj)=>i.code))));
function deep(code:string){
 const {activities,...a}=part(PART.candidate(code));const typed={...a,energyDefaults:assetEnergyDefaults(a)};
 const acts=[...activities.map((x:Obj)=>enrichAssetActivity(x,typed,cat.riskProfiles)),...statutoryActivitiesForAssembly(a).filter(s=>!activities.some((x:Obj)=>x.code===s.code))];
 return deepenStandardType(typed,acts,cat);
}

test('every failure indicator maps to a failure class linked to the universal failure masters',()=>{
 const indicators=new Set<string>();
 for(const c of p.candidates)for(const i of part(PART.candidate(String(c.code))).failureIndicators)indicators.add(i);
 for(const f of cat.families)for(const i of f.failureIndicators)indicators.add(i);
 assert.deepEqual(validateFailureClasses(cat,indicators),[]);
});

test('standard types are completed to full depth: FMEA, timed steps, risk assessments with controls and SAF decisions',()=>{
 for(const code of ['ASM-T-0356','ASM-T-0001','ASM-T-0030','ASM-T-0489']){
  const d=deep(code);
  assert.deepEqual(depthIssues(code,d),[],code);
  const fms=d.type.failureModes as Obj[];
  assert.ok(fms.length>=3,code+' has failure modes');
  for(const f of fms){
   assert.ok(fmMaster.has(f.failureMasterCode),f.code+' links to the failure mode master');
   assert.equal(f.rpn,f.severity*f.occurrence*f.detection);
   assert.ok(f.recommendedActions.length>0,f.code+' is addressed by an activity');
  }
  for(const a of d.activities)for(const t of a.tasks as Obj[]){
   assert.ok(a.governingClass);
   assert.equal(a.estimatedDurationMinutes,a.tasks.reduce((n:number,x:Obj)=>n+x.durationMinutes,0));
   assert.equal(a.determination.duration.minutes,a.estimatedDurationMinutes);
   assert.equal(t.durationDetermination.minutes,t.durationMinutes);
   assert.equal(t.estimatedDurationMinutes,t.durationMinutes);
   assert.ok(t.permitCodes.every((c:string)=>a.permits.includes(c)));
   if(t.risks.length)assert.notEqual(t.decision.verdict.code,'AC01');
   const draft=t.decisionTree.draftReview;
   assert.equal(taskDecisionPath(draft.proposedAnswers).decision.code,t.decision.verdict.code);
   assert.equal(draft.proposedClassCode,t.decision.verdict.code);
   assert.equal(t.durationMinutes,(t.steps as Obj[]).reduce((n,x)=>n+x.minutes,0),t.code+' duration is the sum of its steps');
   if(t.machineState==='STOPPED_ISOLATED'){
    assert.ok(t.steps.some((x:Obj)=>x.phase==='ISOLATE'&&x.holdPoint===true),t.code+' proves zero energy at a hold point');
    assert.ok(t.permitCodes.includes('SAF_08_01_003'),t.code+' requires the LOTO permit');
   }
   for(const r of t.risks as Obj[]){
    const order=r.mitigations.map((m:Obj)=>m.hierarchyCode);
    assert.deepEqual(order,[...order].sort(),r.code+' controls follow the hierarchy');
    assert.ok(r.residual.score<=r.initial.score&&r.residual.score<=50,r.code+' residual is tolerable');
   }
  }
 }
});

test('the consumer shape gives each task its own assessed risk scenarios and hazard profiles',()=>{
 const d=deep('ASM-T-0356');
 const shaped=depthRiskScenarios(d.activities);
 const codes=new Set(shaped.risks.map(r=>r.code));
 for(const a of shaped.activities)for(const t of a.tasks as Obj[])for(const ref of t.riskProfileRefs)assert.ok(codes.has(ref),ref);
 for(const r of shaped.risks){assert.ok(shaped.hazards.some(h=>h.profileCode===r.hazardProfileRef));assert.ok(r.controls.length>0);assert.equal(r.executionAuthorized,false);}
});

test('published depth totals match the generator revision and cover every standard type',()=>{
 const totals=JSON.parse(readFileSync(new URL('./assetEngineeringData/standard-depth.json',import.meta.url),'utf8'));
 assert.equal(totals.revision,DEPTH_REVISION);
 assert.equal(totals.types,p.candidates.length);
 assert.equal(totals.failureModesAddressed,totals.failureModes);
 assert.equal(totals.intolerableResidual,0);
 const s=p.statistics as Obj;
 assert.equal(s.standardSteps,totals.steps);assert.equal(s.standardRisks,totals.risks);
});

test('isolated tasks without sources hold both the activity and PM enablement even with a supplied path',()=>{
 const d=deep('ASM-T-0002');
 const a=d.activities.find(a=>a.tasks.some((t:Obj)=>t.isolationReviewRequired));
 assert.ok(a);
 const t=a.tasks.find((t:Obj)=>t.isolationReviewRequired);
 assert.equal(t.machineState,'STOPPED_ISOLATED');
 assert.deepEqual(t.isolationEnergySourceCodes,[]);
 assert.equal(t.energyAlignment.aligned,false);
 assert.equal(t.decisionTree.draftReview.scopeGate.answer,'no');
 assert.equal(t.decisionTree.draftReview.executionAuthorized,false);
 assert.equal(a.determination.complete,false);
 assert.ok(a.metadataIssues.some((i:string)=>i.includes(t.code)));
 assert.match(pmSafetyRequirements(a,'AC03',[]).issue,/isolation/);
 assert.deepEqual(depthIssues('ASM-T-0002',d),[]);
 t.isolationReviewRequired=false;
 assert.ok(depthIssues('ASM-T-0002',d).some(i=>i.includes('unresolved isolation')));
});

test('a bounded observation with risks goes to assessment without inventing energy exposure',()=>{
 const d=deep('ASM-T-0001');
 const a=d.activities.find(a=>a.tasks.some((t:Obj)=>t.machineState==='RUNNING'&&t.risks.length));
 assert.ok(a);
 const t=a.tasks.find((t:Obj)=>t.machineState==='RUNNING'&&t.risks.length);
 assert.equal(t.decision.verdict.code,'AC20');
 assert.equal(t.decision.answers.nonEnergy,'yes');
 assert.equal(t.decision.answers.moving,'no');
 assert.deepEqual(t.isolationEnergySourceCodes,[]);
 assert.match(pmSafetyRequirements(a,'AC01',[]).issue,/No Risk/);
 t.decision.verdict.code='AC01';
 assert.ok(depthIssues('ASM-T-0001',d).some(i=>i.includes('No Risk')));
});

test('planning time follows the finished steps when the estimate is shorter than the minimum step count',()=>{
 const d=deep('ASM-T-0001');
 const a=d.activities.find(a=>a.tasks.some((t:Obj)=>t.sourceEstimatedDurationMinutes<t.durationMinutes));
 assert.ok(a);
 const t=a.tasks.find((t:Obj)=>t.sourceEstimatedDurationMinutes<t.durationMinutes);
 assert.equal(a.durationMinutes,a.durationDetermination.minutes);
 assert.equal(t.estimatedDurationMinutes,t.durationDetermination.minutes);
 assert.ok(t.steps.every((s:Obj)=>s.minutes>=1));
 t.estimatedDurationMinutes=t.sourceEstimatedDurationMinutes;
 assert.ok(depthIssues('ASM-T-0001',d).some(i=>i.includes('duration differs')));
});

test('only reviewed record scopes change method, while related field work retains the hold and permits',()=>{
 const profiles=JSON.parse(readFileSync(new URL('./assetEngineeringData/isolation-review.json',import.meta.url),'utf8'));
 const counts=new Map<string,number>();
 let unresolved=0;
 for(const code of Object.keys(profiles.standardAssemblies)){
  const d=deep(code);
  assert.deepEqual(depthIssues(code,d),[]);
  for(const a of d.activities)for(const t of a.tasks as Obj[]){
   const draft=t.decisionTree.draftReview;
   if(t.isolationReviewRequired){
    unresolved++;
    assert.equal(t.isolationReview.kind,'sources_missing');
    assert.ok(t.isolationReview.evidence.includes(profiles.standardAssemblies[code].evidence+'.'));
    assert.equal(t.isolationReview.executionAuthorized,false);
    assert.equal(t.steps[0].holdPoint,true);
    assert.doesNotMatch(t.instructions,/attempt a start/i);
    assert.match(pmSafetyRequirements(a,'AC03',[]).issue,/Site energy survey/);
   }
   if(draft.methodBasis!=='reviewed_records')continue;
   counts.set(t.name,(counts.get(t.name)||0)+1);
   assert.equal(t.stage,'review');
   assert.equal(t.machineState,'NO_INTERVENTION');
   assert.equal(t.isolationReviewRequired,false);
   assert.equal(t.executionAuthorized,false);
   assert.equal(t.decision.verdict.code,'AC20');
   assert.equal(draft.reviewRequired,true);
   assert.deepEqual(t.decisionTree.answers,{});
   assert.ok(t.risks.length>0);
   assert.ok(t.steps.every((s:Obj)=>s.phase!=='ISOLATE'));
   assert.match(t.instructions,/Use existing records only/);
   assert.equal(a.isolationReviewRequired,true);
   assert.equal(a.determination.complete,false);
   assert.ok(a.permits.includes('SAF_08_01_003'));
   if(profiles.standardAssemblies[code].family==='CIVIL')assert.ok(a.permits.includes('SAF_08_03_002'));
  }
 }
 assert.equal(unresolved,521);
 assert.deepEqual(Object.fromEntries(counts),{
  'Correlate intermittent events':24,'Confirm legal applicability and competent person':15,
  'Review temporary repair and permanent design':28,'Establish reliability baseline and design scope':28,
  'Confirm preservation and review date':4
 });
});

test('a different parent, additional instruction, answer, risk or method cannot claim a reviewed record scope',()=>{
 const {activities,...a}=part(PART.candidate('ASM-T-0005'));
 const act=activities.find((x:Obj)=>x.maintenanceSubcategoryCode==='MT03.02');
 const task=act.tasks[1];
 function proposal(changes:Obj,parent:Obj=a){
  return enrichAssetActivity({...act,tasks:[{...task,...changes}]},parent,cat.riskProfiles).tasks[0].decisionTree.draftReview;
 }
 assert.equal(proposal({}).methodBasis,'reviewed_records');
 for(const changes of [{scope:task.scope+' Remove the guard.'},{stage:'intervene'},{machineState:'STOPPED_ISOLATED'},
  {instructions:'Open the guard.'},{steps:[{phase:'EXECUTE'}]},{answers:{body:'yes'}},{energySourceCodes:['MISSING']},
  {riskProfileRefs:[...task.riskProfileRefs,'RISK-STRUCT-INTERVENE']},{completionEvidence:'Contact test evidence'}]){
  assert.notEqual(proposal(changes).methodBasis,'reviewed_records');
 }
 assert.notEqual(proposal({},{...a,code:'ASM-T-0006'}).methodBasis,'reviewed_records');
});
