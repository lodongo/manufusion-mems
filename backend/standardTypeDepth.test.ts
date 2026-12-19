import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineeringSource} from './assetEngineeringLibrary';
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
