import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {HR_SKILL_EXPANDED} from './hrSkillsExpanded';
import {engineeringSource} from './assetEngineeringLibrary';
import {libraryActivityShape,frequencyOf,riskLevelOf,rankMatches,matchScore,isLibraryReference,libraryReference} from './assetEngineeringCatalogue';
import {pmSafetyRequirements,catalogueSafetySummary} from './catalogueSafety';
import {taskDecisionPath} from './safTaskDecision';
import {defaultMaintenanceRiskMatrix,scoreMaintenanceRisk} from './maintenanceTaskRisk';
import {normalizeAssetActivityReference} from './maintenanceTaskAssessment';
import {DEFAULT_MODULE_METADATA} from './moduleDefaults';
import {SAF_DEFAULT_LISTS} from './safDefaults';

const p=engineeringSource();
// Fully written assemblies only; the dictionary and standard-type parts are covered by libraryExtension.test.ts.
const assemblies=p.parts.filter(x=>/^AEL-/.test(x.code)).map(x=>JSON.parse(x.json));
const index=p.index as {assets:Array<{code:string;name:string;aliases?:string[];assetGroup:string;assemblies:Array<{assemblyCode:string}>}>};
const codes=(list:string,key:string)=>new Set(((list==='SAF'?SAF_DEFAULT_LISTS:DEFAULT_MODULE_METADATA.MNT).find(l=>l.key===key)?.items||[]).map(i=>String((i as {code:string}).code)));

test('every library activity converts to the maintenance consumer shape with complete tasks and safety',()=>{
 const units=codes('MNT','pmFrequencyUnits'),modes=codes('MNT','pmActivityModes'),levels=codes('MNT','riskLevels'),machine=codes('SAF','pmMachineStates'),permits=codes('SAF','permitTypes'),energy=codes('SAF','hazardousEnergy');
 const activeSkills=new Set(HR_SKILL_EXPANDED.map(s=>s.code));
 let activities=0,tasks=0,risks=0;
 for(const asm of assemblies)for(const act of asm.activities){
  const {activity:a,risks:r,hazards:h}=libraryActivityShape(asm,act,'gh-test-release','test');
  activities++;
  assert.deepEqual(a.unmappedSkillReferences,[],a.code);
  assert.deepEqual(new Set(a.requiredSkills),new Set(a.tasks.flatMap(t=>t.requiredSkills)));
  assert.equal(a.estimatedDurationMinutes,a.tasks.reduce((n,t)=>n+t.estimatedDurationMinutes,0));
  if(act.categoryCode==='MT02'){
   assert.ok(a.recurrence&&a.recurrence.kind!=='review',a.code);
   if(!a.frequency)assert.ok(['event','cycle'].includes(a.recurrence.kind));
   if(act.subcategoryCode==='MT02.05'&&a.frequency)assert.equal(a.frequency.planningOnly,true);
  }
  assert.ok(a.governingClass,a.code);
  assert.equal(a.governingClass,act.governingClass);
  assert.deepEqual(a.permits,act.permits);
  assert.deepEqual(a.permits,[...new Set(a.tasks.flatMap(t=>t.permitCodes))]);
  assert.deepEqual(catalogueSafetySummary(a).permits,act.permits);
  const pm=pmSafetyRequirements(a,a.governingClass,a.tasks);
  assert.equal(pm.governingClass,act.governingClass);
  assert.ok(act.permits.every((p:string)=>pm.permitCodes.includes(p)));
  assert.equal(!!pm.issue,a.isolationReviewRequired);
  assert.equal(a.determination.complete,!a.isolationReviewRequired);
  assert.ok(a.name&&a.maintenanceCategoryCode&&a.maintenanceSubcategoryCode.startsWith(a.maintenanceCategoryCode+'.'),a.code);
  assert.ok(machine.has(a.machineState)&&modes.has(a.activityModeCode)&&levels.has(a.riskLevelCode),a.code+' controlled references');
  if(a.frequency)assert.ok(units.has(a.frequency.unit)&&Number.isInteger(a.frequency.cycleLength)&&a.frequency.cycleLength>0,a.code+' frequency');
  assert.equal(a.executionAuthorized,false);
  assert.ok(a.tasks.length>0,a.code+' has tasks');
  for(const t of a.tasks){
   tasks++;
   assert.ok(t.requiredSkills.length&&t.methodSkillCodes.length,t.code);
   assert.ok(t.requiredSkills.every(c=>activeSkills.has(c)),t.code);
   assert.deepEqual(t.skillRequirements.map(r=>r.code),t.requiredSkills);
   assert.ok(!t.technicalSkillReviewRequired,t.code+' has technical coverage for physical work');
   assert.ok(t.name.length>=3&&t.instructions.length>0&&t.estimatedDurationMinutes>0,t.code+' name, steps and duration');
   assert.ok(t.disciplineRequirements.some(d=>d.requirement==='M'),t.code+' mandatory discipline');
   for(const c of t.energySourceCodes)assert.ok(energy.has(c),t.code+' energy '+c);
   for(const c of t.permitCodes)assert.ok(permits.has(c),t.code+' permit '+c);
   // The authored SAF answers reproduce the authored verdict, and isolation tasks are full LOTO.
   const draft=t.decisionTree.draftReview as {proposedAnswers:Record<string,string>;proposedClassCode:string};
   const path=taskDecisionPath(draft.proposedAnswers);
   assert.equal(path.decision.code,draft.proposedClassCode,t.code+' verdict');
   if(t.riskProfileRefs.length)assert.notEqual(path.decision.code,'AC01',t.code);
   const source=act.tasks.find((x:{code:string})=>x.code===t.code);
   assert.deepEqual(t.decisionTree.draftReview.additionalClassCodes,source.decision.additionalClasses);
   assert.deepEqual(t.permitCodes,source.decision.permits);
   if(t.machineState==='STOPPED_ISOLATED'){
    assert.deepEqual(t.isolationEnergySourceCodes,t.energySourceCodes);
    assert.equal(t.isolationReviewRequired,path.decision.code!=='AC03');
    if(t.isolationReviewRequired){
     assert.equal(t.decisionTree.draftReview.conclusionStatus,'review_required');
     assert.equal(t.isolationReview.kind,path.decision.code==='AC05'?'live_conflict':'partial_conflict');
     assert.equal(t.isolationReview.evidence.length,2);
     assert.equal(t.isolationReview.executionAuthorized,false);
     assert.match(t.instructions,/Planning hold/);
     assert.doesNotMatch(t.instructions,/attempt a start/i);
     assert.ok(a.metadataIssues.some(i=>i.includes(t.isolationReview.evidence[0])));
    }
   }
   for(const ref of t.riskProfileRefs){
    risks++;
    const risk=r.find(x=>x.code===ref),hazard=h.find(x=>x.profileCode===ref);
    assert.ok(risk&&hazard,t.code+' risk '+ref);
    const before=scoreMaintenanceRisk(defaultMaintenanceRiskMatrix,risk!.initialRisk as Record<string,number>);
    const after=scoreMaintenanceRisk(defaultMaintenanceRiskMatrix,risk!.residualRiskIfControlsVerified as Record<string,number>);
    assert.ok(before.score>=after.score,ref+' controls do not raise risk');
    assert.ok((risk!.safetyReferences as {hazardCodes:string[]}).hazardCodes.length===1&&(risk!.mitigationCodes as string[]).length>0,ref+' hazard and controls');
   }
  }
 }
 assert.ok(activities>=2300&&tasks>=2360&&risks>=6700,`${activities} activities, ${tasks} tasks, ${risks} risks`);
});

test('adopted library activities are traceable by release id, which the assessment reference accepts',()=>{
 const ref=normalizeAssetActivityReference({assemblyId:'EQ-01-02',activityCode:'AEL-PMP-01-A010',version:'gh-2026-12-16-full-coverage-11551e96532ac29a',categoryCode:'MT02',subcategoryCode:'MT02.02'});
 assert.equal(ref?.version,'gh-2026-12-16-full-coverage-11551e96532ac29a');
 const link=libraryReference('AEL-AST-0001','AEL-PMP-01','Pump',3,'uid','gh-x','2026-12-16T00:00:00Z');
 assert.equal(isLibraryReference(link),true);assert.equal(isLibraryReference({version:'3.0.0-candidate.1'}),false);
 assert.equal(link.mappingCode,'AEL-AST-0001/AEL-PMP-01/03');assert.equal(link.executionAuthorized,false);assert.equal(link.reviewRequired,true);
});

test('frequencies, risk levels and suggestions map conservatively',()=>{
 assert.deepEqual(frequencyOf('FRQ-006','Quarterly'),{unit:'month',cycleLength:3,label:'Quarterly',source:'engineering_library',planningOnly:false});
 assert.equal(frequencyOf('FRQ-012','On condition'),null,'condition-based needs site recurrence evidence');
 assert.equal(frequencyOf('',''),null);
 assert.deepEqual([riskLevelOf(0),riskLevelOf(20),riskLevelOf(21),riskLevelOf(51),riskLevelOf(101)],['RIS-005','RIS-004','RIS-003','RIS-002','RIS-001']);
 assert.equal(rankMatches('Centrifugal pumps',index.assets)[0].item.code,'AEL-AST-0001');
 assert.equal(matchScore('',''),0);
 const asm=assemblies.map(a=>({code:a.code as string,name:a.name as string,family:a.family as string}));
 assert.ok(rankMatches('Gearbox',asm).length>0);
 // Every asset references only authored library assemblies.
 const authored=new Set(assemblies.map(a=>a.code));
 for(const a of index.assets)for(const x of a.assemblies)assert.ok(authored.has(x.assemblyCode),a.code+' '+x.assemblyCode);
});

test('every maintenance consumer reads the catalogue through the single library-first entry point',()=>{
 for(const f of ['maintenance','preventiveMaintenance','assemblyActivities','activityRiskLegacy','siteCatalogueActivity','safEquipment','structure']){
  const src=readFileSync(new URL('./'+f+'.ts',import.meta.url),'utf8');
  assert.ok(!src.includes("from './assetCatalogueV3'"),f+' must not read the earlier catalogue directly');
 }
 const links=readFileSync(new URL('./structureLibraryLinks.ts',import.meta.url),'utf8');
 for(const s of ["reasonOf(ctx.body.reason)","precondition:{exists:false}","{updateTime:d.updateTime}","catalogueAssemblyHistory","catalogueSuperseded","org.structure.library_link","org.structure.library_asset","load_class_assemblies","executionAuthorized:false"])assert.ok(links.includes(s),s);
 // The library is the only catalogue: no other catalogue module or admin screen exists.
 assert.deepEqual(readdirSync(new URL('.',import.meta.url)).filter(f=>/^assetCatalogue.+\.ts$/.test(f)&&!f.endsWith('.test.ts')),[]);
});

test('technical recommendations use assembly and task scope and retain competency evidence',()=>{
 const asm=assemblies.find(a=>a.code==='AEL-AGT-01');
 const act=asm.activities.find((a:any)=>a.tasks.some((t:any)=>t.name==='Change the cartridge seal'));
 const {activity}=libraryActivityShape(asm,act,'test','test');
 const task=activity.tasks.find(t=>t.name==='Change the cartridge seal')!;
 const topics=task.technicalSkillCodes.map(c=>HR_SKILL_EXPANDED.find(s=>s.code===c)?.label||'');
 assert.ok(topics.some(x=>x.startsWith('Mechanical seals')));
 assert.ok(!topics.some(x=>/Plumbing|Piping design/.test(x)));
 assert.deepEqual(task.competencies,act.tasks.find((t:any)=>t.code===task.code).competencies);
 const inactive=libraryActivityShape(asm,act,'test','test',[]).activity;
 assert.equal(inactive.requiredSkills.length,0);
 assert.ok(inactive.unmappedSkillReferences.length&&inactive.defaultsReviewRequired);
 assert.equal(inactive.isolationReviewRequired,activity.isolationReviewRequired);
});
