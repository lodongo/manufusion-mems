import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {programForSection,scoredResults,maturityScore,nextMaturityDate,parseMaturityCatalog,validateMaturitySubmission,type MaturityResult} from './maturityCore';
import {bypass,overrideActiveFor} from './testModeCore';
import {canAt} from './access';
import {archive,unpack,independent,maturityRoutes,previousCriterionAttachmentIds,previousResultsFor,mergeResults,nextRun,programFrom,freshProgramContent,openProgram,unresolvedTeamworkActions} from './maturity';
import {dateAfter} from '../src/shared/maturityPlan';
import type {OrgContext} from './guards';
import type {Doc} from './core';

const catalog=parseMaturityCatalog(readFileSync(new URL('./maturityCatalog.json',import.meta.url),'utf8'));
const program=catalog.programs.find(p=>p.code==='MAT-PRG-5S')!;
const answer=(criterionCode:string,score=3):MaturityResult=>({criterionCode,status:'assessed',score,explanation:'',interview:'',finding:'',naReason:'',attachments:[],links:[],assessedBy:'person-a',assessedAt:'2026-12-31T00:00:00Z'});

test('the fifteen independent pillars, distinct 5S themes, and truthful starter status are preserved',()=>{
 assert.equal(catalog.programs.length,15);assert.equal(catalog.status,'starter');
 assert.deepEqual(program.themes.slice(0,5).map(x=>x.name),['Sort','Set in Order','Shine and Inspect','Standardize','Sustain']);
 assert.equal(new Set(catalog.programs.map(x=>x.code)).size,15);
 assert.equal(catalog.programs.find(p=>p.code==='MAT-PRG-AC')?.themes[8].name,'Early Equipment Management');
 assert.ok(catalog.programs.every(p=>p.stages.length===(p.code==='MAT-PRG-AM'?8:4)&&p.criteria.every(c=>c.levels.length===5)));
});
test('baseline allows no evidence; later submission requires evidence for every assessed criterion',()=>{
 const answers=program.criteria.map(c=>answer(c.code));
 assert.equal(validateMaturitySubmission(program,answers,true).complete,true);
 assert.throws(()=>validateMaturitySubmission(program,answers,false),/evidence/i);
 const explained=answers.map((a,i)=>({...a,...(i===0?{links:[{type:'WO',id:'work-1'}]}:{explanation:'Observed and recorded'})}));
 assert.equal(validateMaturitySubmission(program,explained,false).score,3);
 assert.throws(()=>validateMaturitySubmission(program,answers.slice(1),true),/each criterion/i);
 assert.throws(()=>validateMaturitySubmission(program,[...answers,answers[0]],true),/duplicate/i);
 assert.throws(()=>validateMaturitySubmission(program,[{...answers[0],score:6},...answers.slice(1)],true),/level/i);
});
// One criterion in each of the first five themes, so that the weights of the themes are easy to follow.
const five={...program,criteria:program.criteria.slice(0,5)};
test('not applicable requires a reason and is excluded; equal theme weighting and missing coverage remain visible',()=>{
 const answers=five.criteria.map((c,i)=>i===0?{...answer(c.code),status:'na' as const,score:null,naReason:'Not applicable to this scope'}:answer(c.code,i===1?1:5));
 const scored=validateMaturitySubmission(five,answers,true);assert.equal(scored.score,4);assert.equal(scored.index,75);assert.equal(scored.completed,5);
 assert.throws(()=>validateMaturitySubmission(five,[{...answers[0],naReason:''},...answers.slice(1)],true),/reason/i);
 assert.equal(maturityScore(five,answers.slice(0,4)).complete,false);
});
test('all requested frequencies respect the anchor date and leap years',()=>{
 assert.equal(nextMaturityDate('2026-01-31','weekly',1),'2026-02-07');
 assert.equal(nextMaturityDate('2026-01-31','monthly',1),'2026-02-28');
 assert.equal(nextMaturityDate('2026-01-31','monthly',2),'2026-03-31');
 assert.equal(nextMaturityDate('2026-01-31','quarterly',1),'2026-04-30');
 assert.equal(nextMaturityDate('2026-08-31','half_yearly',1),'2027-02-28');
 assert.equal(nextMaturityDate('2024-02-29','yearly',4),'2028-02-29');
 assert.throws(()=>nextMaturityDate('2026-02-30','monthly',1));
});
test('catalog round trip preserves additional authored guidance and rejects incomplete levels',()=>{
 const copy=JSON.parse(JSON.stringify(catalog));copy.customRegister=[{code:'REF-1'}];copy.programs[0].criteria[0].extraGuidance='Site example';
 const parsed=parseMaturityCatalog(copy) as any;assert.equal(parsed.customRegister[0].code,'REF-1');assert.equal(parsed.programs[0].criteria[0].extraGuidance,'Site example');
 copy.programs[0].criteria[0].levels.pop();assert.throws(()=>parseMaturityCatalog(copy),/levels 1 through 5/i);
});
test('testing override remains tenant- and development-scoped, records every bypass',()=>{
 const env=process.env.MEMS_ENVIRONMENT,live=process.env.MEMS_ALLOW_LIVE_DATA;
 try{process.env.MEMS_ENVIRONMENT='development';delete process.env.MEMS_ALLOW_LIVE_DATA;
  const state={enabled:true,orgIds:['site-org'],expiresAt:'2099-01-01T00:00:00Z',reason:'test',enabledBy:'admin',enabledByEmail:'',enabledAt:'',version:1};
  assert.equal(overrideActiveFor(state,'site-org'),true);assert.equal(overrideActiveFor(state,'other-org'),false);
  const ctx={testMode:true,bypassed:[] as string[]};assert.equal(bypass(ctx,'maturity.baseline.independent_verifier'),true);assert.deepEqual(ctx.bypassed,['maturity.baseline.independent_verifier']);
  process.env.MEMS_ENVIRONMENT='production';assert.equal(overrideActiveFor(state,'site-org'),false);assert.equal(bypass({testMode:false},'x'),false);
 }finally{if(env===undefined)delete process.env.MEMS_ENVIRONMENT;else process.env.MEMS_ENVIRONMENT=env;if(live===undefined)delete process.env.MEMS_ALLOW_LIVE_DATA;else process.env.MEMS_ALLOW_LIVE_DATA=live;}
});
test('site permissions and independent verification remain enforced outside test mode',()=>{
 const ctx={uid:'author',role:'org_user',testMode:false,directPermissions:['MAT.view'],grants:[{nodeId:'site-a',permissions:['MAT.verify']}]} as unknown as OrgContext;
 assert.equal(canAt(ctx,'MAT.view',['group','site-a'],new Set(['site-a'])),true);
 assert.equal(canAt(ctx,'MAT.view',['group','site-b'],new Set(['site-a'])),false);
 assert.equal(canAt(ctx,'MAT.verify',['group','site-a'],new Set(['site-a'])),true);
 assert.equal(canAt(ctx,'MAT.verify',['group','site-b'],new Set(['site-a'])),false);
 assert.throws(()=>independent(ctx,['author'],'maturity.baseline.independent_verifier'),/independent/i);
 const testContext={...ctx,role:'org_super_admin',testMode:true,bypassed:[]} as unknown as OrgContext;
 independent(testContext,['author'],'maturity.baseline.independent_verifier');
 assert.deepEqual(testContext.bypassed,['maturity.baseline.independent_verifier']);
});
test('a section gets the shared criteria and those of its type',()=>{
 const own={...program,criteria:five.criteria.map((c,i)=>i===0?{...c,sectionTypes:['PRC']}:c)};
 assert.equal(programForSection(own,'PRC').criteria.length,5);assert.equal(programForSection(own,'MFG').criteria.length,4);
 const kept=parseMaturityCatalog({...catalog,programs:[own]}).programs[0];assert.deepEqual(kept.criteria[0].sectionTypes,['PRC']);assert.ok(kept.themes[0].description);
 assert.ok(catalog.programs.every(p=>p.themes.every(t=>t.description)));
});
test('Asset Care work-order figures apply to equipment work and every section retains theme coverage',()=>{
 const asset=catalog.programs.find(p=>p.code==='MAT-PRG-AC')!;
 const codes=['MAT-CRI-AC-09-001','MAT-CRI-AC-05-172','MAT-CRI-AC-05-173'];
 for(const type of ['MFG','MNT','WHS','LOG','UTL','LAB','PRJ']){
  const selected=programForSection(asset,type);for(const code of codes)assert.ok(selected.criteria.some(c=>c.code===code),`${type}: ${code}`);
 }
 for(const type of ['QLT','PRC','PLN','HSE','SAL','HRM','FIN','ICT','ADM','SEC']){
  const selected=programForSection(asset,type);for(const code of codes)assert.ok(!selected.criteria.some(c=>c.code===code),`${type}: ${code}`);
 }
 // Those who hold assets get every shared theme in every stage. Others see only their own part.
 for(const type of ['MFG','MNT','WHS','LOG','UTL','LAB','PRJ','FLT','RES','FAC','INF'])for(const stage of asset.stages)assert.ok(new Set(programForSection(asset,type).criteria.filter(c=>c.stage===stage.code).map(c=>c.themeCode)).size>=18,`${type}: ${stage.code}`);
 assert.equal(programForSection(asset,'SAL').criteria.filter(c=>!c.sectionTypes?.includes('SAL')).length,0);assert.ok(programForSection(asset,'FLT').criteria.some(c=>c.systems?.includes('CAR')));assert.ok(!programForSection(asset,'FLT','',['CAR']).criteria.some(c=>c.systems?.includes('CAR')));
});
test('copied answers are proposals: they never score until they are confirmed',()=>{
 const merged=mergeResults(five,[answer(program.criteria[0].code,4)],five.criteria.map((c,i)=>i===4?answer(c.code,5):{...answer(c.code,5),attachments:[{id:'p',name:'p.jpg'}]}));
 assert.equal(merged[4].self,undefined,'a level without proof was a projection and is not carried over');assert.equal(merged.length,5);assert.equal(scoredResults(merged).length,1);assert.equal(merged[1].self?.score,5);assert.equal(merged[1].copied,true);
 assert.equal(maturityScore(five,scoredResults(merged)).score,4);
});
test('the former equipment-specification answer is not carried into work-order timeliness',()=>{
 const current=catalog.programs.find(p=>p.code==='MAT-PRG-AC')!,code='MAT-CRI-AC-09-001';
 const old={...current,criteria:current.criteria.map(c=>c.code===code?{...c,themeCode:'MAT-THM-AC-09',title:'Maintainability is considered in equipment specifications'}:c)};
 const previous={program:old,results:[answer(code,5),answer('other',3)]};
 assert.deepEqual(previousResultsFor(current,previous).map(r=>r.criterionCode),['other']);
 assert.deepEqual(previousResultsFor(old,previous).map(r=>r.criterionCode),[code,'other'],'open assessments retain their original meaning');
 assert.deepEqual(previousResultsFor(current,{...previous,program:current}).map(r=>r.criterionCode),[code,'other'],'future results of the corrected metric can be reused');
});
test('refreshing an unstarted assessment uses current content without changing a saved copy',()=>{
 const current=catalog.programs.find(p=>p.code==='MAT-PRG-AC')!,code=current.code;
 const earlier={...current,criteria:current.criteria.filter(c=>c.code==='MAT-CRI-AC-01-002')};
 const section={data:{id:'section',name:'Section',type:'MFG',siteId:'site',programs:{[code]:{}}}} as unknown as Doc;
 const settings={data:{calendar:{startDate:'2027-01-01',programs:{},time:'17:00',opens:14,closes:7}}} as unknown as Doc;
 const context={uid:'u',org:{data:{industry:'IND-C'}}} as unknown as OrgContext;
 const saved=nextRun(context,{program:earlier},section,code,settings,null,[])!;
 const content=freshProgramContent(context,current,section,{},settings,[]),refreshed:{data:Record<string,unknown>}={data:{...saved.data,...content}};
 assert.equal(programFrom({data:saved.data} as unknown as Doc).criteria.length,1);
 assert.ok(programFrom({data:refreshed.data} as unknown as Doc).criteria.length>1);
 assert.equal(refreshed.data.scheduledDate,saved.data.scheduledDate);assert.equal(refreshed.data.target,saved.data.target);
 assert.equal(programFrom({data:saved.data} as unknown as Doc).criteria.length,1,'the original packed content remains unchanged');
});
test('an old Asset Care starter stage flag cannot unlock the rewritten program',()=>{
 const current=catalog.programs.find(p=>p.code==='MAT-PRG-AC')!;
 const section={data:{type:'MFG'}} as unknown as Doc,context={org:{data:{industry:'IND-C'}}} as unknown as OrgContext;
 const view=openProgram(context,current,section,{stages:['EMBED']},null,[]);
 assert.equal(view.stages.find(s=>s.code==='ESTABLISH')?.open,true);
 assert.equal(view.stages.find(s=>s.code==='DEVELOP')?.open,false);
 assert.equal(view.stages.find(s=>s.code==='EMBED')?.open,false);
});
test('the former single Teamwork starter answer cannot unlock Embed in the expanded program',()=>{
 const current=catalog.programs.find(p=>p.code==='MAT-PRG-TEA')!;
 const section={data:{type:'MFG'}} as unknown as Doc,context={org:{data:{industry:'IND-C'}}} as unknown as OrgContext;
 const view=openProgram(context,current,section,{stages:['EMBED']},null,[answer('MAT-CRI-TEA-03-001',5)]);
 assert.equal(view.stages.find(s=>s.code==='ESTABLISH')?.open,true);
 assert.equal(view.stages.find(s=>s.code==='DEVELOP')?.open,false);
 assert.equal(view.stages.find(s=>s.code==='EMBED')?.open,false);
});
test('open Teamwork action blockers are scoped to the same section and program',()=>{
 const rows=[
  {data:{sectionId:'a',programCode:'MAT-PRG-TEA',criterionCode:'open',status:'open'}},
  {data:{sectionId:'a',programCode:'MAT-PRG-TEA',criterionCode:'verify',status:'verification'}},
  {data:{sectionId:'a',programCode:'MAT-PRG-TEA',criterionCode:'closed',status:'closed'}},
  {data:{sectionId:'b',programCode:'MAT-PRG-TEA',criterionCode:'elsewhere',status:'open'}},
  {data:{sectionId:'a',programCode:'MAT-PRG-OHS',criterionCode:'other',status:'open'}}
 ] as Array<Pick<Doc,'data'>>;
 assert.deepEqual([...unresolvedTeamworkActions(rows,'a','MAT-PRG-TEA')].sort(),['open','verify']);
 assert.equal(unresolvedTeamworkActions(rows,'a','MAT-PRG-OHS').size,0);
});
test('the next date is the first planned one after the closed assessment',()=>{
 assert.equal(dateAfter('2026-01-31','monthly',''),'2026-01-31');assert.equal(dateAfter('2026-01-31','monthly','2026-01-31'),'2026-02-28');assert.equal(dateAfter('2026-01-31','quarterly','2026-12-30'),'2027-01-31');
});
test('maturity endpoints expose explicit authorization metadata',()=>{
 for(const [route,handlers] of Object.entries(maturityRoutes))for(const handler of handlers){
  assert.equal(handler.governanceMetadata.kind,'organization',route);
  assert.ok(handler.governanceMetadata.permission,route);
 }
});
test('a stored snapshot retains the program, original responses, evidence and assessment setup',()=>{
 const answers=[{...answer(program.criteria[0].code),explanation:'Observed',links:[{type:'WO',id:'work-1'}]}];
 const data=archive(program,answers,'submitted','person-a',{configuration:{siteId:'site-a',target:4},assessment:{status:'submitted'}});
 const restored=unpack({data} as unknown as Doc) as any;
 assert.equal(restored.configuration.target,4);assert.equal(restored.assessment.status,'submitted');
 assert.equal(restored.results[0].links[0].id,'work-1');assert.equal(restored.program.code,program.code);
});
test('carried-forward attachments are limited to the same criterion in the previous snapshot',()=>{
 const previous={results:[{...answer('criterion-a'),attachments:[{id:'file-a',name:'A'}]},{...answer('criterion-b'),attachments:[{id:'file-b',name:'B'}]}]};
 assert.deepEqual([...previousCriterionAttachmentIds(previous,'criterion-a')],['file-a']);
 assert.equal(previousCriterionAttachmentIds(previous,'criterion-a').has('file-b'),false);
 assert.equal(previousCriterionAttachmentIds(previous,'criterion-c').size,0);
});
