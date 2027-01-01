import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../helpers/maintenance-register.mjs';

const {seed,snapshot,listDocs} = await import('../helpers/maintenance-fixture.ts');
const {publishMaturityCatalog} = await import('../../backend/maturityMaster.ts');
const {maturityRoutes:core,sweepMaturity} = await import('../../backend/maturity.ts');
const {maturityMoreRoutes} = await import('../../backend/maturityMore.ts');
const {maturityLeverRoutes} = await import('../../backend/maturityLevers.ts');
const maturityRoutes={...core,...maturityMoreRoutes,...maturityLeverRoutes,...(await import('../../backend/maturityTeam.ts')).maturityTeamRoutes,...(await import('../../backend/maturityReset.ts')).maturityResetRoutes,...(await import('../../backend/maturityLive.ts')).maturityLiveRoutes};
const {effectiveAccess} = await import('../../backend/guards.ts?actual');
const {DEFAULT_RULES} = await import('../../src/shared/maturityPeople.ts');

test('active members can search permitted records while expired roles lose the baseline entitlement',async()=>{
 const orgId='maturity_search_access';
 seed('organizations/'+orgId+'/roles/org_user',{name:'Member',permissions:['MAT.view','MAT.respond']});
 seed('users/searcher',{orgId,role:'org_user',assignments:[]});
 const active=await effectiveAccess(orgId,'org_user',snapshot('users/searcher'),{MAT:true});
 assert.ok(active.directPermissions.includes('ADM.records.search'));
 seed('users/searcher',{orgId,role:'org_user',roleExpiresAt:'2000-01-01',assignments:[]});
 const expired=await effectiveAccess(orgId,'org_user',snapshot('users/searcher'),{MAT:true});
 assert.equal(expired.directPermissions.includes('ADM.records.search'),false);
});


const orgId='maturity_flow',root=`organizations/${orgId}`,code='MAT-PRG-5S';
const catalog=JSON.parse(readFileSync(new URL('../../backend/maturityCatalog.json',import.meta.url),'utf8'));
const program=catalog.programs.find(p=>p.code===code);
// The first thirteen criteria, so that the numbers below stay easy to follow.
program.criteria=program.criteria.filter(c=>Number(c.code.slice(-3))<=13);
const STAFF=['admin','org','site','champ','assessee','assessor','moderator','manager','outsider','champ2','assessee2','spon'];
// The permission that each route declares (the guard itself is replaced by the test loader).
const GATES=Object.fromEntries(['maturity','maturityMore','maturityLevers','maturityTeam','maturityReset','maturityLive'].flatMap(file=>[...readFileSync(new URL(`../../backend/${file}.ts`,import.meta.url),'utf8').matchAll(/'POST \/api\/org\/maturity\/([^']+)': ?\[orgRoute\('[^']+', ?'([^']+)'/g)]).map(m=>[m[1],m[2]]));
const node=(id,level,parentId,extra={})=>seed(`${root}/structure/${id}`,{level,name:id,parentId,status:'active',...extra});
// Rights come from the real access rules, exactly as for a signed-in person.
const ctx=async(uid,body,testMode=false)=>{const me=snapshot('users/'+uid),role=me.data.role,a=await effectiveAccess(orgId,role,me,{MAT:true});return {uid,orgId,role,permissions:a.permissions,directPermissions:a.directPermissions,grants:a.grants,testMode,bypassed:[],body,org:snapshot(root),me,actor:{uid,email:uid+'@example.org',orgId},meta:{}};};
const call=async(name,uid,body={},testMode=false)=>{const route=maturityRoutes['POST /api/org/maturity/'+name][0],c=await ctx(uid,body,testMode),need=GATES[name];if(!need)throw new Error('No gate for '+name);if(c.role!=='org_super_admin'&&!c.permissions.includes(need))throw new Error('No permission '+need);return route(c);};
const today=new Date(Date.now()+0).toISOString().slice(0,10);
const section=async(uid,id)=>(await call('dashboard',uid)).sites.flatMap(s=>s.sections).find(x=>x.id===id);
const saveSection=async(uid,id,extra={})=>call('section/save',uid,{sectionId:id,revision:(await section(uid,id))?.revision??'',type:'MFG',included:true,programs:[{code}],...extra});
const team=(keys,backups=[])=>({keys:[keys].flat().filter(Boolean),backups:[backups].flat().filter(Boolean)});
const appoint=async(uid,id,assessee='assessee',champion='champ',extra={},program=code)=>call('section/people',uid,{sectionId:id,revision:(await section(uid,id))?.revision??'',teams:{[program]:{champion:team(champion,extra.champion),assessee:team(assessee,extra.assessee)}}});
const assign=(id,assessor,moderator,backups={})=>({id,teams:{assessor:team(assessor,backups.assessor),moderator:team(moderator,backups.moderator)}});
const setRules=async(change={})=>call('rules/save','org',{revision:(await call('dashboard','org')).settingsRevision,rules:{...DEFAULT_RULES,...change}});
const setUp=async(change={},uid='org')=>call('setup/save',uid,{revision:(await call('dashboard','org')).settingsRevision,gate:{on:false,program:85,theme:65},visitors:false,assurers:[],share:20,...change});
const saveCalendar=async(uid,change={},siteCalendars=false)=>call('calendar/save',uid,{revision:(await call('dashboard','org')).settingsRevision,siteCalendars,calendar:{startDate:today,time:'23:59',opens:14,closes:7,programs:{[code]:'monthly'},...change}});
const shift=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10),version=(run,c)=>snapshot(`${root}/maturity_runs/${run}/results/${c}`)?.data.v??0;
const answer=async(uid,as,run,c,extra={})=>call('result',uid,{id:run,as,criterionCode:c,status:'assessed',score:2,attachmentIds:(snapshot(`${root}/maturity_runs/${run}/results/${c}`)?.data.attachments??[]).map(a=>a.id),v:version(run,c),...extra});
const keepProof=(run,c)=>({attachmentIds:snapshot(`${root}/maturity_runs/${run}/results/${c}`).data.attachments.map(a=>a.id)});
const proveAll=async(uid,run)=>{for(const c of program.criteria){seed(`${root}/maturity_files/F_${c.code}`,{runId:run,sectionId:'PROD',name:'p.jpg',mime:'image/jpeg'});await answer(uid,'assessee',run,c.code,{attachmentIds:['F_'+c.code]});}};
/** Brings a prepared assessment to its due date. */
const arrive=id=>{const d=snapshot(`${root}/maturity_runs/${id}`).data;seed(`${root}/maturity_runs/${id}`,{...d,scheduledDate:today,opensOn:today});};
const saveSite=async(uid,teams)=>call('site/save',uid,{siteId:'SITEA',revision:(await call('dashboard',uid)).sites.find(s=>s.id==='SITEA').revision,teams});

test('site, sections, appointments and one complete assessment',async()=>{
 seed(root,{status:'active',modules:{MAT:true}});
 node('GROUP','group','root');node('ENTITY','legal_entity','GROUP');node('SITEA','site','ENTITY',{managerRoleCode:'ROL_001'});node('SITEB','site','ENTITY');
 node('D1','department','SITEA');node('D2','department','SITEA');node('D3','department','SITEB');
 node('PROD','cost_center','D1',{code:'CC-01'});node('BUY','cost_center','D2');node('OTHER','cost_center','D3');
 for(const uid of STAFF)seed('users/'+uid,{orgId,status:'active',displayName:uid,role:uid==='admin'?'org_super_admin':uid==='org'?'std_mat_org_coordinator':'org_user',assignments:uid==='manager'?[{positionCode:'ROL_001',nodeId:'SITEA',type:'primary'}]:[{positionCode:'ROL_009',nodeId:'SITEB',type:'primary'}]});
 seed(root+'/roles/org_user',{name:'Member',permissions:[]});seed(root+'/roles/std_mat_org_coordinator',{name:'Maturity Organization Coordinator',permissions:['MAT.view','MAT.programs','MAT.appoint']});
 await publishMaturityCatalog(catalog,'test','admin');
 // The coordinator holds a security role; the super admin does not run the programs.
 await assert.rejects(()=>call('adopt','admin',{programCode:code,enabled:true}),/organization coordinator/i);
 await assert.rejects(()=>call('dashboard','outsider'),/No permission/);
 assert.deepEqual((await call('dashboard','org')).coordinators,['org']);
 await call('adopt','org',{programCode:code,enabled:true});
 await assert.rejects(()=>saveSection('org','PROD'),/No permission|coordinator of this site/i);
 await assert.rejects(()=>call('site/save','org',{siteId:'SITEA',revision:'',teams:{site:team('site')}}),/people rules first/i);await assert.rejects(()=>call('rules/save','admin',{revision:'',rules:DEFAULT_RULES}),/organization coordinator/i);
 await assert.rejects(()=>setRules({championPrograms:4}),/1 to 3/);await setRules();
 // Stages, visitors and assurance have their own test below; here every stage is open and visitors stay out.
 await assert.rejects(()=>setUp({gate:{on:true,program:60,theme:80}}),/cannot need more/);await assert.rejects(()=>setUp({},'site'),/No permission/);await setUp();
 await call('site/save','org',{siteId:'SITEA',revision:'',teams:{site:team('site')}});
 // The cost centers of the site are assessed, under their own names and codes.
 assert.deepEqual((await call('dashboard','site')).sites.find(s=>s.id==='SITEA').sections.map(x=>[x.id,x.code,x.department]),[['PROD','CC-01','D1'],['BUY','','D2']]);
 assert.equal((await call('dashboard','site')).sites.some(s=>s.id==='SITEB'),false);
 node('EMPTY','site','ENTITY');assert.equal((await call('dashboard','org')).sites.some(s=>s.id==='EMPTY'),false,'a site without cost centers is not offered');
 await assert.rejects(()=>call('adopt','site',{programCode:code,enabled:false}),/No permission/);
 await assert.rejects(()=>saveSection('site','OTHER'),/coordinator of this site/i);
 await assert.rejects(()=>saveSection('site','PROD',{programs:[]}),/program/i);await assert.rejects(()=>appoint('site','PROD'),/Configure this cost center first/i);
 await assert.rejects(()=>saveSection('site','D1'),/active cost center/i);
 await saveSection('site','PROD');
 // Managers see their site and can change nothing.
 assert.equal((await call('dashboard','manager')).sites[0].id,'SITEA');await assert.rejects(()=>saveSection('manager','PROD'),/No permission/);

 // No assessment without the calendar. With it, the assessment is created and, on its opening day, started by itself.
 await assert.rejects(()=>call('create','site',{sectionId:'PROD',programCode:code,source:'new'}),/calendar first/i);
 await assert.rejects(()=>saveCalendar('site'),/No permission/);await assert.rejects(()=>saveCalendar('org',{time:'25:00'}),/Check the start date/);await saveCalendar('org');
 const id=(await section('site','PROD')).programs[code].openRunId,made=snapshot(`${root}/maturity_runs/${id}`).data;assert.equal(made.status,'active');assert.equal(made.scheduledDate,today);assert.equal(made.target,2);assert.deepEqual(made.gaps,['sponsor','champion','assessee']);
 const first=program.criteria[0].code;
 // Nobody appointed: the next one above answers, never the sponsor, and nobody beside them.
 await saveSite('site',{sponsor:team('spon')});await assert.rejects(()=>answer('spon','assessee',id,first),/program owner/i);await answer('site','assessee',id,first);assert.equal((await call('assessment','site',{id})).standIn,true);
 // The sponsor names an owner for a week, once; the same person only after a pause, and no backup.
 await assert.rejects(()=>call('owner/week','site',{sectionId:'PROD',programCode:code,uid:'outsider'}),/sponsor/i);await call('owner/week','spon',{sectionId:'PROD',programCode:code,uid:'outsider'});await answer('outsider','assessee',id,program.criteria[1].code);await assert.rejects(()=>answer('site','assessee',id,first),/program owner/i);
 await assert.rejects(()=>call('owner/week','spon',{sectionId:'PROD',programCode:code,uid:'champ2'}),/already has an owner/i);
 const weeks=snapshot(`${root}/maturity_sections/PROD`).data,ended={...weeks.programs[code],weekOwners:weeks.programs[code].weekOwners.map(w=>({...w,startsOn:shift(-9),endsOn:shift(-3)}))};seed(`${root}/maturity_sections/PROD`,{...weeks,programs:{...weeks.programs,[code]:ended}});await assert.rejects(()=>call('owner/week','spon',{sectionId:'PROD',programCode:code,uid:'outsider'}),/named again after/i);
 // Configuring and appointing are separate: neither one changes what the other saved.
 await assert.rejects(()=>appoint('manager','PROD'),/No permission/);await appoint('site','PROD');assert.equal((await section('site','PROD')).type,'MFG');await saveSection('site','PROD',{programs:[{code}]});
 const kept=await section('site','PROD');assert.deepEqual(kept.programs[code].teams.assessee.keys,['assessee']);assert.deepEqual(kept.programs[code].teams.champion.keys,['champ']);await assert.rejects(()=>appoint('site','PROD',''),/keeps a champion/i);
 for(const c of program.criteria)await answer('assessee','assessee',id,c.code);
 // Two people on the same answer: the second one is told, and a repeated send changes nothing.
 await assert.rejects(()=>call('result','assessee',{id,as:'assessee',criterionCode:first,status:'assessed',score:3,v:1}),/in the meantime/);const same={id,as:'assessee',criterionCode:first,status:'assessed',score:2,v:version(id,first),key:'k1'};assert.equal((await call('result','assessee',same)).v,(await call('result','assessee',same)).v);
 assert.equal((await call('assessment','assessee',{id})).score.completed,0,'an answer of the owner is not a score');await assert.rejects(()=>answer('champ','assessee',id,first),/program owner/i);
 // A comment is no proof. Level 1 needs none.
 await answer('assessee','assessee',id,first,{note:'Seen today'});await assert.rejects(()=>call('lock','assessee',{id}),/still need a level or proof/);await proveAll('assessee',id);
 await call('assign','org',assign(id,'assessor','moderator'));await assert.rejects(()=>answer('assessor','assessor',id,first),/submits first/i);await assert.rejects(()=>call('assign','site',assign(id,'assessor','moderator')),/No permission/);await assert.rejects(()=>call('assign','org',assign(id,'assessor','assessor')),/two different/i);await assert.rejects(()=>call('assign','org',assign(id,'assessee','moderator')),/cannot be a program owner/i);
 // Snapshots: five at most.
 for(let n=0;n<5;n++)await call('snapshot/take','assessee',{id});await assert.rejects(()=>call('snapshot/take','assessee',{id}),/5 snapshots/);
 await call('lock','assessee',{id});await assert.rejects(()=>answer('assessee','assessee',id,first),/locked/i);
 // The assessor gives a reason for every change, and a comment on every proof.
 await assert.rejects(()=>answer('assessor','assessor',id,first,{score:3}),/reason/i);for(const c of program.criteria)await answer('assessor','assessor',id,c.code,{score:3,reason:'Better than stated',...keepProof(id,c.code)});
 await assert.rejects(()=>call('submit','assessor',{id}),/comment on their proof/i);for(const c of program.criteria)await answer('assessor','assessor',id,c.code,{score:3,reason:'Better than stated',...keepProof(id,c.code),marks:{['f:F_'+c.code]:{verdict:'valid',comment:'Recent'}}});
 await call('submit','assessor',{id});await assert.rejects(()=>call('review','assessor',{id,decision:'approve'}),/moderator/i);await assert.rejects(()=>call('delete','site',{id}),/never deleted/i);
 await call('moderate-result','moderator',{id,criterionCode:first,score:4,reason:'Seen on both shifts'});
 await call('review','moderator',{id,decision:'return',note:'Check the second criterion'});assert.equal(snapshot(`${root}/maturity_runs/${id}`).data.status,'active');
 // Proof marked for removal does not count, and does not go into the next assessment.
 const second=program.criteria[1].code;seed(`${root}/maturity_files/G`,{runId:id,sectionId:'PROD',name:'g.jpg',mime:'image/jpeg'});await answer('assessor','assessor',id,second,{score:3,reason:'x',attachmentIds:['F_'+second,'G'],marks:{['f:F_'+second]:{verdict:'remove',comment:'Another area'},'f:G':{verdict:'valid',comment:'Clear'}}});
 await call('submit','assessor',{id});await call('review','moderator',{id,decision:'approve'});const closed=snapshot(`${root}/maturity_runs/${id}`).data;assert.equal(closed.status,'archived');assert.equal((await listDocs(`${root}/maturity_runs/${id}/snapshots`)).some(d=>d.data.kind==='manual'),false);
 // The rights of the assessor end with the assessment.
 await assert.rejects(()=>call('dashboard','assessor'),/No permission/);
 // The next one is there by itself, with the last scores to start from. It waits for its opening day.
 const done=(await section('site','PROD')).programs[code];assert.equal(done.latest.score,3.06);assert.equal(done.openRunId,'');const next={id:done.createdRunId},planned=snapshot(`${root}/maturity_runs/${next.id}`).data;assert.ok(planned.scheduledDate>today);assert.equal(planned.target,3.36);assert.equal(planned.starts[first],4);await assert.rejects(()=>call('start','site',{id:next.id}),/opens on/);
 // The second cost center is not scored, so the site shows the first with its coverage.
 await saveSection('site','BUY',{type:'PRC'});
 const site=(await call('dashboard','org')).reports.find(r=>r.nodeId==='SITEA'&&r.programCode===code);assert.equal(site.score,3.06);assert.equal(site.assessed,1);assert.equal(site.sectionCount,2);
 const department=(await call('dashboard','org')).reports.find(r=>r.nodeId==='D1'&&r.programCode===code);assert.equal(department.score,3.06);assert.equal(department.sectionCount,1);
 // An empty or unchanged assessment can go, and is then due a round later. One with something new stays.
 const empty=(await section('site','BUY')).programs[code].openRunId;await call('delete','site',{id:empty});const later=(await section('site','BUY')).programs[code];assert.equal(later.skipped,today);assert.equal(snapshot(`${root}/maturity_runs/${empty}`),null);

 arrive(next.id);await call('start','site',{id:next.id});const copy=await call('assessment','assessee',{id:next.id});assert.equal(copy.results[0].copied,true);assert.equal(copy.results.find(r=>r.criterionCode===first).self.score,4);assert.equal(copy.score.completed,0);assert.deepEqual(copy.results.find(r=>r.criterionCode===second).attachments.map(a=>a.id),['G']);
 // Lower than last time needs a reason from the owner. What is confirmed unchanged can still be deleted; a new note cannot.
 await assert.rejects(()=>answer('assessee','assessee',next.id,first,{score:2}),/lower than level 4/i);await answer('assessee','assessee',next.id,first,{score:4,...keepProof(id,first)});assert.equal((await listDocs(`${root}/maturity_runs/${next.id}/changes`)).length,1);
 await answer('assessee','assessee',next.id,second,{score:2,reason:'New line',attachmentIds:['G']});await assert.rejects(()=>call('delete','site',{id:next.id}),/new answers/i);
 // Planning a level creates its action for anyone in the organization, before the next assessment.
 const plan=(extra={})=>call('plan','assessee',{id:next.id,criterionCode:second,level:4,title:'Mark every place',owner:'outsider',startDate:today,dueDate:today,...extra});await assert.rejects(()=>plan({level:2}),/above the one/i);await assert.rejects(()=>plan({dueDate:'2099-01-01'}),/before the next assessment/i);await assert.rejects(()=>plan({title:''}),/Action/);
 const {actionId}=await plan();assert.equal(snapshot(`${root}/maturity_runs/${next.id}/results/${second}`).data.plan.level,4);assert.equal((await call('dashboard','org')).runs.find(r=>r.id===next.id).progress.planned,1);
 await call('action/submit','outsider',{id:actionId,proof:'Done'});await assert.rejects(()=>call('action/verify','outsider',{id:actionId,decision:'approve'}),/No permission/);await call('action/verify','champ',{id:actionId,decision:'approve'});assert.equal(snapshot(`${root}/maturity_actions/${actionId}`).data.status,'closed');assert.equal(snapshot(`${root}/maturity_runs/${next.id}/results/${second}`).data.self.score,2,'a closed action changes nothing until the next assessment');
 // From the current assessment, while it is open: prepared, but not started.
 const third=await call('create','site',{sectionId:'PROD',programCode:code,source:'current'});assert.equal((await call('assessment','site',{id:third.id})).results.length,program.criteria.length);await assert.rejects(()=>call('start','site',{id:third.id}),/Archive the current|opens on/i);await call('delete','site',{id:third.id});assert.equal(snapshot(`${root}/maturity_runs/${third.id}`),null);
});

test('measured figures suggest a level, limit the owner, and follow the targets of the site',async()=>{
 const run=(await section('site','PROD')).programs[code].openRunId,linked='MAT-CRI-5S-05-005',figure=async()=>(await call('assessment','site',{id:run})).figures[linked];
 // The one action of this place was closed on time.
 const fresh=()=>{for(const id of ['SITEA__PROD'])seed(`${root}/maturity_metric_values/${id}`,{});};fresh();assert.equal((await figure()).value,100);assert.equal((await figure()).level,5);
 seed(`${root}/maturity_actions/LATE`,{sectionId:'PROD',siteId:'SITEA',status:'open',dueDate:shift(-2),owner:'champ'});fresh();assert.equal((await figure()).value,50);assert.equal((await figure()).level,1);
 await assert.rejects(()=>answer('assessee','assessee',run,linked,{score:3}),/MEMS measured level 1/);
 const save=(uid,extra)=>call('metric/save',uid,{siteId:'SITEA',criterionCode:linked,how:'set',binding:{metric:'action_on_time',better:'above',levels:[20,40,60,80]},...extra});await assert.rejects(()=>save('org'),/No permission/);await assert.rejects(()=>save('site',{binding:{metric:'action_on_time',better:'above',levels:[50,40,60,80]}}),/at least as strict/i);
 await save('site');assert.equal((await figure()).level,3);await save('site',{sectionId:'PROD',binding:{metric:'action_on_time',better:'above',levels:[20,30,45,80]}});assert.equal((await figure()).level,4);
 // Confirmed by a tap, the figure is proof by itself.
 await answer('assessee','assessee',run,linked,{score:3});assert.equal(snapshot(`${root}/maturity_runs/${run}/results/${linked}`).data.metric.confirmed,true);await save('site',{sectionId:'PROD',how:'off'});assert.equal(await figure(),undefined);await save('site',{sectionId:'PROD',how:'follow'});assert.equal((await figure()).level,3);
});

test('answers lock by themselves at the due time, and a change is heard at once',async()=>{
 const run=(await section('site','PROD')).programs[code].openRunId,d=snapshot(`${root}/maturity_runs/${run}`).data;seed(`${root}/maturity_runs/${run}`,{...d,dueAt:'2020-01-01T00:00:00Z'});const heard=call('pulse','site',{id:'main',rev:(await call('pulse','site',{wait:false})).rev});
 assert.equal((await sweepMaturity(Date.now()+20_000)).failed,0);const now=snapshot(`${root}/maturity_runs/${run}`).data;assert.ok(now.lockedAt);assert.equal(now.lockedLate,true);assert.ok((await heard).rev);
 const seen=await call('pulse','assessee',{id:run,at:'x',wait:false});assert.deepEqual(seen.people,[]);await call('pulse','site',{id:run,at:'y',wait:false});assert.equal((await call('pulse','assessee',{id:run,wait:false})).people[0].uid,'site');
});

test('only the organization coordinator adapts, adds and removes programs, and for this organization only',async()=>{
 for(const uid of ['site','champ','admin'])await assert.rejects(()=>call('program/get',uid,{programCode:code}),/No permission|organization coordinator/i);
 const open=await call('program/get','org',{programCode:code}),pack=(p,revision='')=>({json:JSON.stringify({formatVersion:1,version:'x',status:'organization',description:'',organizationRevision:revision,programs:[p]})});
 const extra={...open.program.criteria[0],code:`${code}-C01`,title:'Only for buyers',question:'Which buyer question is this?',critical:false,sectionTypes:['PRC'],systems:[]},edited={...open.program,name:'5S for us',criteria:[...open.program.criteria,extra]};
 await assert.rejects(()=>call('program/save','org',pack({...edited,criteria:[...open.program.criteria,{...extra,sectionTypes:['NOPE']}]})),/does not exist/i);
 // For which departments a MEMS criterion is, only MEMS decides.
 const first=open.program.criteria.find(c=>!c.sectionTypes?.length);assert.ok(open.fixed.includes(first.code));await assert.rejects(()=>call('program/save','org',pack({...edited,criteria:edited.criteria.map(c=>c.code===first.code?{...c,sectionTypes:['PRC']}:c)})),/Only MEMS decides/i);
 const was=(await call('dashboard','org')).programs.find(p=>p.code===code).typeCounts;await call('program/save','org',pack(edited));await assert.rejects(()=>call('program/save','org',pack(edited)),/changed/i);
 const seen=(await call('dashboard','org')).programs.find(p=>p.code===code);assert.equal(seen.origin,'adapted');assert.equal(seen.typeCounts.MFG,was.MFG);assert.equal(seen.typeCounts.PRC,was.PRC+1);
 await call('program/remove','org',{programCode:code});assert.equal((await call('dashboard','org')).programs.find(p=>p.code===code).name,'5S');
 await assert.rejects(()=>call('program/save','org',pack({...edited,code:'MAT-PRG-ZZ'})),/MAT-OWN-/);
});

test('whole-site records are deleted only on a typed confirmation with the right numbers',async()=>{
 seed(root+'/maturity_assessments/OLD',{siteId:'SITEA'});seed(root+'/maturity_assessments/OLD/results/a',{x:1});seed(root+'/maturity_configurations/OLD',{siteId:'SITEA'});seed(root+'/maturity_actions/OLD',{siteId:'SITEA',configurationId:'OLD'});
 await assert.rejects(()=>call('legacy/purge','site',{confirm:'DELETE',assessments:1,configurations:1}),/organization coordinator|No permission/i);
 await assert.rejects(()=>call('legacy/purge','admin',{confirm:'yes',assessments:1,configurations:1}),/Type DELETE/);
 await assert.rejects(()=>call('legacy/purge','admin',{confirm:'DELETE',assessments:9,configurations:1}),/changed/i);
 const runs=(await listDocs(root+'/maturity_runs')).length,actions=(await listDocs(root+'/maturity_actions')).length;
 assert.equal((await call('legacy/purge','admin',{confirm:'DELETE',assessments:1,configurations:1})).left,0);
 assert.equal(snapshot(root+'/maturity_assessments/OLD/results/a'),null);assert.equal((await listDocs(root+'/maturity_runs')).length,runs);assert.equal((await listDocs(root+'/maturity_actions')).length,actions-1);
});

test('a set-up made for a department is taken over by its cost centers and counts nowhere',async()=>{
 node('CC9','cost_center','D2');
 seed(root+'/maturity_sections/D2',{siteId:'SITEA',siteName:'SITEA',name:'D2',type:'MNT',included:true,assessees:['assessee'],programs:{[code]:{included:true,champion:'champ',frequency:'monthly',firstDate:today,target:3,latest:{score:1,runId:'x'}}}});
 seed(root+'/maturity_runs/DEP',{sectionId:'D2',siteId:'SITEA',status:'created',programCode:code});
 const fresh=await section('site','CC9');assert.equal(fresh.configured,false);assert.equal(fresh.takeOver.type,'MNT');assert.equal(fresh.takeOver.programs[code].champion,'champ');
 const seen=await call('dashboard','org');assert.equal(seen.reports.find(r=>r.nodeId==='SITEA'&&r.programCode===code).score,3.06);assert.equal(seen.sites[0].sections.some(x=>x.id==='D2'),false);
 assert.equal(seen.legacy.configurations,1);assert.equal(seen.legacy.assessments,1);
 const kept=(await listDocs(root+'/maturity_sections')).length;
 assert.equal((await call('legacy/purge','admin',{confirm:'DELETE',assessments:1,configurations:1})).left,0);
 assert.equal(snapshot(root+'/maturity_sections/D2'),null);assert.equal(snapshot(root+'/maturity_runs/DEP'),null);assert.equal((await listDocs(root+'/maturity_sections')).length,kept-1);
});

test('test mode lets the super admin take every role, and records it',async()=>{
 const c=await ctx('admin',{programCode:'MAT-PRG-AC',enabled:true},true);await maturityRoutes['POST /api/org/maturity/adopt'][0](c);assert.ok(c.bypassed.includes('maturity.organization_coordinator'));
});

test('the people rules hold for every appointment, and what was there before them stays',async()=>{
 const other='MAT-PRG-AC',both=[code,other].map(x=>({code:x}));await call('adopt','org',{programCode:other,enabled:true});await saveSection('site','BUY',{type:'PRC',programs:both});
 // Numbers: one key person and one backup, one program for each person in a cost center, unless the rules say more.
 await assert.rejects(()=>appoint('site','BUY',['assessee','assessee2']),/allow 1 for each/i);await assert.rejects(()=>appoint('site','BUY','assessee','champ',{champion:'champ'}),/own backup/i);
 await appoint('site','BUY','assessee','champ',{champion:'champ2'});
 await assert.rejects(()=>appoint('site','BUY','assessee2','champ',{},other),/champ champions 2 programs in BUY. The rule allows 1/);await assert.rejects(()=>appoint('site','BUY','assessee','champ2',{},other),/answers for 2 programs/);
 await setRules({championPrograms:2});await appoint('site','BUY','assessee2','champ',{},other);
 // Lowered again: the appointment stays and is shown, and a save that makes nothing worse still passes.
 await setRules();const seen=await call('dashboard','org');assert.ok(seen.issues.some(i=>i.uid==='champ'&&/2 programs/.test(i.text)));await appoint('site','BUY','assessee2','champ',{assessee:'outsider'},other);
 // A higher role in a lower one.
 await assert.rejects(()=>appoint('site','BUY','site','champ',{},other),/higher role/i);await assert.rejects(()=>appoint('site','BUY','champ','champ2',{},other),/higher role/i);await assert.rejects(()=>saveSite('site',{sponsor:team('champ')}),/higher role/i);
 await setRules({higherInLower:true});await appoint('site','BUY','site','champ2',{},other);await appoint('site','BUY','assessee2','champ2',{},other);await setRules();
});

test('an assessor keeps to the programs of the period, to one at a time, and to programs they do not answer for',async()=>{
 const other='MAT-PRG-AC',open=async(place,program)=>{const p=(await section('site',place)).programs[program];if(p.openRunId)return p.openRunId;arrive(p.createdRunId);await call('start','site',{id:p.createdRunId});return p.createdRunId;};
 const one=await open('BUY',code),two=await open('BUY',other);await call('assign','org',assign((await section('site','PROD')).programs[code].openRunId,'assessor','moderator'));
 await assert.rejects(()=>call('assign','org',assign(one,'assessor','moderator')),/at the same time/i);
 await setRules({oneAudit:false});await call('assign','org',assign(one,'assessor','moderator'));await assert.rejects(()=>call('assign','org',assign(two,'assessor','moderator')),/assesses 2 programs in \d{4} Q\d/);
 // Every program of the period counts, a closed one too; the same program elsewhere does not.
 await setRules({oneAudit:false,auditPrograms:2});await assert.rejects(()=>call('assign','org',assign(two,'assessee','moderator')),/do not allow both/i);
 await setRules({oneAudit:false,auditeeAudits:true});await call('assign','org',assign(two,'assessee','moderator'));await assert.rejects(()=>call('assign','org',assign(one,'assessee','moderator')),/cannot be a program owner/i);
 await setRules({oneAudit:false,auditPrograms:2});await call('assign','org',assign(two,'assessor','moderator',{assessor:'outsider'}));
});

test('a backup acts only during a handover, and then in place of the key person',async()=>{
 const run=(await call('dashboard','org')).runs.find(r=>r.programCode==='MAT-PRG-AC'&&r.sectionId==='BUY'),item=(await call("assessment","org",{id:run.id})).program.criteria[0].code,later=new Date(Date.now()+5*864e5).toISOString().slice(0,10);
 seed(`${root}/maturity_runs/${run.id}`,{...snapshot(`${root}/maturity_runs/${run.id}`).data,lockedAt:'2026-01-01T00:00:00Z'});const score=uid=>answer(uid,'assessor',run.id,item,{score:3}),over=(extra={})=>({role:'assessor',id:run.id,from:'assessor',to:'outsider',startsOn:today,endsOn:later,reason:'Leave',...extra});
 await assert.rejects(()=>score('outsider'),/No permission|assigned assessor|right here/i);
 await assert.rejects(()=>call('handover/save','site',over()),/organization coordinator/i);await assert.rejects(()=>call('handover/save','assessor',over({reason:''})),/Reason/);await assert.rejects(()=>call('handover/save','assessor',over({to:'champ'})),/one of the backups/i);
 const {id}=await call('handover/save','assessor',over());await assert.rejects(()=>call('handover/save','org',over()),/already has a handover/i);
 await score('outsider');await assert.rejects(()=>score('assessor'),/assigned assessor/i);
 await call('handover/end','org',{role:'assessor',id:run.id,handoverId:id});await assert.rejects(()=>score('outsider'),/No permission|assigned assessor|right here/i);await score('assessor');
 // A later handover changes nothing yet.
 await call('handover/save','assessor',over({startsOn:later}));await score('assessor');await assert.rejects(()=>score('outsider'),/No permission|assigned assessor|right here/i);
 // The same for a program of a cost center, arranged by the site coordinator.
 await call('handover/save','site',{role:'assessee',id:'BUY',programCode:'MAT-PRG-AC',from:'assessee2',to:'outsider',startsOn:today,endsOn:today,reason:'Training'}).catch(e=>assert.match(e.message,/one of the backups/i));
});

test('a site gets its own timing or KPI only when someone else approves it',async()=>{
 const state=async()=>(await call('dashboard','org')).sites.find(s=>s.id==='SITEA'),timing={startDate:'2030-02-01',time:'09:00',opens:5,closes:5,programs:{[code]:'yearly'}},ask=(body)=>call('request/save','site',{siteId:'SITEA',reason:'Shutdown in January',...body});
 await assert.rejects(()=>ask({kind:'calendar',proposal:timing}),/same for all sites/i);await saveCalendar('org',{},true);await assert.rejects(()=>ask({kind:'calendar',proposal:timing,reason:''}),/Reason/);await assert.rejects(()=>ask({kind:'calendar',proposal:{...timing,opens:99}}),/Check the start date/);
 const {id}=await ask({kind:'calendar',proposal:timing});await assert.rejects(()=>ask({kind:'calendar',proposal:timing}),/already waiting/i);assert.equal((await state()).own,false);
 await assert.rejects(()=>call('request/decide','site',{id,decision:'approve'}),/No permission/);await call('request/decide','org',{id,decision:'approve'});assert.equal((await state()).own,true);assert.equal((await state()).calendar.startDate,'2030-02-01');
 // Turning site timing off brings everyone back to the one calendar.
 await saveCalendar('org');assert.equal((await state()).own,false);
 const kpi={first:1.5,step:0.5,goal:5},{id:k}=await ask({kind:'kpi',sectionId:'PROD',programCode:code,proposal:kpi});await assert.rejects(()=>call('request/decide','org',{id:k,decision:'return'}),/Note/);await call('request/decide','org',{id:k,decision:'approve'});
 const prod=(await section('org','PROD')).programs[code];assert.equal(prod.kpi.source,'section');assert.equal(prod.target,3.56);assert.equal((await section('org','BUY')).programs[code].kpi.source,'standard');
 const {id:w}=await ask({kind:'kpi',programCode:code,proposal:kpi});await call('request/withdraw','site',{id:w});await assert.rejects(()=>call('request/decide','org',{id:w,decision:'approve'}),/already decided/);
 await call('kpi/save','org',{revision:(await call('dashboard','org')).settingsRevision,kpis:{[code]:{first:2,step:0.2,goal:4}}});assert.equal((await section('org','BUY')).programs[code].kpi.source,'organization');
});

test('stages open one after the other, visitors only look and suggest, and a closed assessment can be scored again blind',async()=>{
 const by=Object.fromEntries(program.stages.map(s=>[s.code,program.criteria.filter(c=>c.stage===s.code)])),first=by.ESTABLISH,later=by.EMBED,store=async()=>(await section('site','STORE')).programs[code],run=id=>snapshot(`${root}/maturity_runs/${id}`).data;
 // STORE is new. With the gate, its first assessment holds only the first stage.
 await setUp({gate:{on:true,program:85,theme:65},assurers:['champ2']});node('STORE','cost_center','D2');await saveSection('site','STORE');const id=(await store()).openRunId||(await store()).createdRunId;assert.equal(run(id).criterionCount,first.length);assert.deepEqual(run(id).stages.map(s=>[s.code,s.open,s.total]),[['ESTABLISH',true,first.length],['EMBED',false,later.length]]);
 arrive(id);await sweepMaturity(Date.now()+20_000);assert.equal(run(id).status,'active');await assert.rejects(()=>answer('site','assessee',id,later[0].code),/not in this assessment/);
 await appoint('site','STORE','assessee2','champ');
 // Everyone signed in may look once visitors are welcome, is recorded, and changes nothing but a suggestion.
 await assert.rejects(()=>call('assessment','outsider',{id}),/No permission/);await setUp({gate:{on:true,program:85,theme:65},assurers:['champ2'],visitors:true});const guest=await call('assessment','outsider',{id});assert.equal(guest.visitor,true);assert.equal(Object.entries(guest.permissions).filter(([k,v])=>k!=='appoints'&&v).length,0);assert.ok(guest.program.criteria.every(c=>!c.references.length),'references stay with MEMS');
 await assert.rejects(()=>answer('outsider','assessee',id,first[0].code),/program owner/i);const {id:idea}=await call('suggestion/save','outsider',{id,criterionCode:first[0].code,text:'Use red tags with a date'});await assert.rejects(()=>call('suggestion/decide','outsider',{id:idea,decision:'decline',reason:'x'}),/program owner or the assessor/);
 const {actionId}=await call('suggestion/decide','assessee2',{id:idea,decision:'promote',title:'Order red tags',owner:'outsider',dueDate:today});assert.equal(snapshot(`${root}/maturity_actions/${actionId}`).data.suggestionId,idea);await assert.rejects(()=>call('suggestion/decide','assessee2',{id:idea,decision:'decline',reason:'x'}),/already decided/);
 // The checklist belongs to the program owner, and travels with the answer.
 const points=first[0].checklist.map(p=>p.code);await assert.rejects(()=>answer('assessee2','assessee',id,first[0].code,{checks:['NOPE']}),/checklist point/);await answer('assessee2','assessee',id,first[0].code,{checks:points.slice(0,2)});assert.deepEqual(snapshot(`${root}/maturity_runs/${id}/results/${first[0].code}`).data.checks,points.slice(0,2));
 for(const c of first){seed(`${root}/maturity_files/S_${c.code}`,{runId:id,sectionId:'STORE',name:'p.jpg',mime:'image/jpeg'});await answer('assessee2','assessee',id,c.code,{score:5,attachmentIds:['S_'+c.code]});}
 await call('lock','assessee2',{id});await call('assign','org',assign(id,'assessor','moderator'));for(const [i,c] of first.entries())await answer('assessor','assessor',id,c.code,{score:i?5:4,reason:i?'':'One tag is old',...keepProof(id,c.code),marks:{['f:S_'+c.code]:{verdict:'valid',comment:'Recent'}}});
 await call('submit','assessor',{id});await call('review','moderator',{id,decision:'approve'});
 // Over 85% in the program and 65% in each theme: the next stage is open, and the first one stays.
 const next=run((await store()).createdRunId);assert.equal(next.criterionCount,first.length+later.length);assert.ok(next.stages.every(s=>s.open));assert.equal((await store()).latest.levels,undefined,'levels are not sent with the dashboard');
 // The first closed work of an assessor is always drawn. The reviewer sees no level and no name.
 const review=snapshot(`${root}/maturity_assurance/${id}`).data;assert.equal(review.assessor,'assessor');assert.equal(review.criteria.length,first.length);const blind=await call('assurance/get','champ2',{id});assert.equal(JSON.stringify(blind).includes('"was"'),false);assert.equal(blind.review.assessor,undefined);await assert.rejects(()=>call('assurance/get','assessor',{id}),/assurance reviewer/);
 const all=Object.fromEntries(review.criteria.map(k=>[k,{level:5}]));await assert.rejects(()=>call('assurance/save','champ2',{id,answers:{}}),/at least one|still need/);const out=await call('assurance/save','champ2',{id,answers:all});assert.equal(out.total,first.length);assert.equal(out.same,first.length-1);assert.equal(out.bias,Math.round(100/first.length)/100);assert.equal((await call('assurance/get','assessor',{id})).criteria.length,first.length);
 // Readiness counts what was not assessed as not met, and says nothing about clauses.
 const {standards,disclaimer}=await call('standards','org',{sectionIds:['STORE'],codes:[code]}),iso=standards.find(s=>s.code==='ISO-9001');assert.ok(iso.ready!==null&&iso.ready<iso.met);assert.equal(iso.total,7);assert.equal('weak' in iso,false);assert.match(disclaimer,/not a certification/);
 // Activity: names only for those who lead. Management gives an action from it, for its own place.
 const seen=await call('activity','outsider');assert.equal(seen.management,false);assert.deepEqual(seen.names,{});assert.equal(JSON.stringify(seen.areas).includes('assessee2'),false);const lead=await call('activity','manager',{people:true});assert.ok(lead.names.assessee2);assert.ok(lead.people.length);
 await assert.rejects(()=>call('action/direct','outsider',{sectionId:'STORE',programCode:code,title:'x',owner:'champ',dueDate:today}),/manager of this place/);await call('action/direct','manager',{sectionId:'STORE',programCode:code,title:'Visit the store',owner:'champ',dueDate:today});
 // Each person sees the KPIs of the own roles, with results from the records.
 const mine=await call('my','assessee2'),kpi=(p,k)=>p.kpis.find(x=>x.code===k);assert.deepEqual(mine.roles,['owner']);assert.equal(kpi(mine,'KPI-MAT-01').value,100);assert.equal(kpi(mine,'KPI-MAT-04').value,100);assert.equal(mine.areas[0].own,false);const scorer=await call('my','assessor');assert.equal(kpi(scorer,'KPI-MAT-08').value,Math.round((first.length-1)/first.length*1000)/10);assert.equal(kpi(scorer,'KPI-MAT-06').value,100);assert.deepEqual((await call('my','spon')).kpis.map(k=>k.code),['KPI-MAT-01','KPI-MAT-02']);
});

test('critical points keep a stage closed, visitors see roles, KPIs count after an agreement, and the page says what would help most',async()=>{
 const {maturityFrameKpis}=await import('../../backend/maturityPersonal.ts'),key='MAT-CRI-5S-02-007',critical=program.criteria.find(c=>c.code===key);critical.critical=true;await publishMaturityCatalog({...catalog,version:'critical'},'test','admin');
 // An adapted program cannot switch it off.
 const own=(await call('program/get','org',{programCode:code})).program;await call('program/save','org',{json:JSON.stringify({formatVersion:1,version:'x',status:'organization',description:'',organizationRevision:'',programs:[{...own,criteria:own.criteria.map(c=>({...c,critical:false}))}]})});assert.equal((await call('program/get','org',{programCode:code})).program.criteria.find(c=>c.code===key).critical,true);await call('program/remove','org',{programCode:code});
 node('YARD','cost_center','D2');await saveSection('site','YARD');const setup=async()=>(await section('site','YARD')).programs[code],id=(await setup()).openRunId||(await setup()).createdRunId,run=k=>snapshot(`${root}/maturity_runs/${k}`).data,list=program.criteria.filter(c=>c.stage==='ESTABLISH');arrive(id);await sweepMaturity(Date.now()+20_000);await appoint('site','YARD','champ2','champ');
 // A visitor reads roles, asks for names, and both that and each opened photo is recorded.
 await answer('champ2','assessee',id,key,{score:2,note:'x',attachmentIds:[]});const guest=await call('assessment','outsider',{id});assert.equal(guest.names.champ2,'Program owner');assert.equal((await call('assessment','outsider',{id,names:true})).names.champ2,'champ2');assert.equal((await call('assessment','site',{id})).names.champ2,'champ2');
 // The same picture for two criteria is shown to the assessor, and nobody is stopped.
 for(const [i,c] of list.entries()){seed(`${root}/maturity_files/Y_${c.code}`,{runId:id,sectionId:'YARD',name:'p.jpg',mime:'image/jpeg',hash:i<2?'same':c.code,origin:'',takenAt:i?'':'2020-01-01T00:00:00Z'});await answer('champ2','assessee',id,c.code,{score:c.code===key?2:5,reason:'x',attachmentIds:['Y_'+c.code]});}
 const flags=(await call('assessment','site',{id})).proof;assert.deepEqual(flags['Y_'+list[0].code].also,[list[1].code]);assert.equal(flags['Y_'+list[0].code].old,true);assert.equal(flags['Y_'+list[1].code].date,'');
 // What would help most: the critical point first, with its effect on the result.
 const page=await call('levers','site',{sectionIds:['YARD'],codes:[code]});assert.equal(page.top[0].kind,'critical');assert.equal(page.top[0].to,3);assert.equal(page.top[0].gain,Math.round(2500/list.length)/100);assert.ok(page.links.some(l=>l.figure&&l.targets.length===4&&l.module));assert.equal(page.personal.find(k=>k.code==='KPI-MAT-05').roles.includes('Assessor'),false);assert.equal(JSON.stringify(await call('levers','outsider',{sectionIds:['YARD']})).includes('champ2'),false);
 await call('lock','champ2',{id});await call('assign','org',assign(id,'assessor','moderator'));for(const c of list)await answer('assessor','assessor',id,c.code,{score:c.code===key?2:5,...keepProof(id,c.code),marks:{['f:Y_'+c.code]:{verdict:'valid',comment:'Recent'}}});await call('submit','assessor',{id});await call('review','moderator',{id,decision:'approve'});
 const closed=await setup(),next=run(closed.createdRunId);assert.ok(closed.latest.score>4.4);assert.equal(next.stages[1].open,false,'the average is high enough, the critical point is not');assert.deepEqual(next.stages[0].gaps.map(g=>g.code),[key]);assert.deepEqual(closed.gaps.map(g=>g.code),[key]);
 // Nothing counts in HR until the person agreed. An objection goes to the manager, or to the coordinator without one.
 await sweepMaturity(Date.now()+20_000);const codes=(await call('my','champ2')).kpis.map(k=>k.code);assert.equal(snapshot(`${root}/maturity_kpi_agreements/champ2`).data.status,'open');assert.equal((await maturityFrameKpis(orgId,'champ2',today)).kpis.length,0);
 await call('kpi/answer','champ2',{codes:codes.slice(1),answer:'confirm'});await assert.rejects(()=>call('kpi/answer','champ2',{codes:[codes[0]],answer:'object'}),/Reason/);await call('kpi/answer','champ2',{codes:[codes[0]],answer:'object',note:'I started last week'});assert.equal((await maturityFrameKpis(orgId,'champ2',today)).kpis.length,codes.length-1);
 await assert.rejects(()=>call('kpi/decide','site',{uid:'champ2',code:codes[0],decision:'keep',reason:'x'}),/manager of this person/);assert.equal((await call('kpi/objections','org')).list.length,1);await call('kpi/decide','org',{uid:'champ2',code:codes[0],decision:'keep',reason:'It counts from the next period'});assert.equal((await maturityFrameKpis(orgId,'champ2',today)).kpis.length,codes.length);assert.equal(snapshot(`${root}/maturity_kpi_agreements/champ2`).data.status,'done');
});

test('the team proposes and the owner decides, advice blocks nothing silently, and the history keeps it all',async()=>{
 for(const uid of ['t1','t2','t3','t4','t5','t6','t7'])seed('users/'+uid,{orgId,status:'active',displayName:uid,role:'org_user',assignments:[]});
 node('LAB','cost_center','D2');await saveSection('site','LAB');const setup=async()=>(await section('site','LAB')).programs[code],id=(await setup()).openRunId||(await setup()).createdRunId;arrive(id);await sweepMaturity(Date.now()+20_000);await appoint('site','LAB','champ2','champ');
 const ask=(uid,extra={})=>call('team/ask','champ2',{sectionId:'LAB',programCode:code,uid,themes:[],duty:'Photos',...extra}),row=k=>snapshot(`${root}/maturity_runs/${id}/results/${k}`)?.data,list=program.criteria.filter(c=>c.stage==='ESTABLISH'),[one,two]=list.map(c=>c.code),say=(uid,k,extra={})=>call('team/propose',uid,{id,criterionCode:k,status:'assessed',score:3,attachmentIds:[],links:[],v:row(k)?.v??0,...extra});
 // Six at most, only by the owner, never the people who score. The person decides, and reads before accepting.
 await assert.rejects(()=>call('team/ask','site',{sectionId:'LAB',programCode:code,uid:'t1'}),/program owner/i);await assert.rejects(()=>ask('champ2'),/lead this team/);for(const u of ['t1','t2','t3','t4','t5','t6'])await ask(u);await assert.rejects(()=>ask('t7'),/6 people at most/);
 await assert.rejects(()=>say('t1',one),/No permission|member of the team/);await assert.rejects(()=>call('team/answer','t2',{memberId:`LAB__${code}__t1`,accept:true}),/Only the person/);await call('team/answer','t1',{memberId:`LAB__${code}__t1`,accept:true});await assert.rejects(()=>call('team/answer','t2',{memberId:`LAB__${code}__t2`,accept:false}),/Reason/);await call('team/answer','t2',{memberId:`LAB__${code}__t2`,accept:false,reason:'No time'});
 // The same KPIs as the owner, and nothing counts in HR before the person confirms them.
 const kpis=async u=>(await call('my',u)).kpis.map(k=>k.code);assert.deepEqual(await kpis('t1'),[1,2,3,4,5].map(n=>'KPI-MAT-0'+n));assert.equal(snapshot(`${root}/maturity_kpi_agreements/t1`).data.status,'open');assert.equal((await call('my','t3')).teams[0].status,'asked');
 // A proposal is no answer. The owner confirms it, changes it with a reason, sends it back, or takes a confirmation back.
 seed(`${root}/maturity_files/T1`,{runId:id,sectionId:'LAB',name:'t.jpg',mime:'image/jpeg'});await say('t1',one,{score:4,note:'New board',attachmentIds:['T1']});assert.equal(row(one).pending.score,4);assert.equal(row(one).self??null,null);let page=await call('assessment','champ2',{id});assert.equal(page.selfScore.completed,0);assert.equal(snapshot(`${root}/maturity_runs/${id}`).data.teamWaits,1);
 await assert.rejects(()=>call('team/decide','t1',{id,criterionCode:one,decision:'confirm'}),/owner/i);await assert.rejects(()=>call('team/decide','champ2',{id,criterionCode:one,decision:'confirm',score:3}),/reason/i);await call('team/decide','champ2',{id,criterionCode:one,decision:'confirm',score:3,reason:'Two tools have no place'});
 assert.equal(row(one).self.score,3);assert.equal(row(one).pending,null);assert.deepEqual(row(one).attachments.map(a=>a.id),['T1']);assert.equal(row(one).notes[0].by,'t1');assert.equal(snapshot(`${root}/maturity_runs/${id}`).data.teamWaits,0);
 await call('team/rescind','champ2',{id,criterionCode:one,reason:'Seen wrong'});assert.equal(row(one).self,null);assert.equal(row(one).attachments.length,1);
 await say('t1',two);await call('team/decide','champ2',{id,criterionCode:two,decision:'return',reason:'Add a photo'});assert.equal(row(two).pending.answer,'Add a photo');await say('t1',two,{score:2});await say('t1',one,{score:3,attachmentIds:['T1']});await assert.rejects(()=>say('t1',one,{score:3,attachmentIds:[]}),/take proof away/);
 for(const c of list)if(c.code!==one&&c.code!==two)await answer('champ2','assessee',id,c.code,{score:1});const both=await call('team/confirm-all','champ2',{id});assert.deepEqual([both.done,both.left.length],[2,0]);
 // Advice: a sponsor, a coordinator, or an earlier assessor. Disapproval needs a reason to go on, or an action.
 const people=(await call('consult/options','champ2',{id})).people.map(p=>p.uid);assert.ok(people.includes('site')&&people.includes('assessor')&&!people.includes('t3'));await assert.rejects(()=>call('consult/ask','champ2',{id,criterionCode:one,to:'t3',text:'Fine?'}),/sponsor, a coordinator/);
 const {id:talk}=await call('consult/ask','champ2',{id,criterionCode:one,to:'assessor',text:'Is level 3 right?'});await assert.rejects(()=>call('consult/ask','champ2',{id,criterionCode:one,to:'assessor',text:'Again'}),/already talk/);assert.equal((await call('consult/get','assessor',{consultId:talk})).mine,true);await assert.rejects(()=>call('consult/reply','site',{consultId:talk,verdict:'approve',text:''}),/Only the person/);await assert.rejects(()=>call('consult/reply','assessor',{consultId:talk,verdict:'disapprove',text:''}),/Explanation/);await call('consult/reply','assessor',{consultId:talk,verdict:'disapprove',text:'One shelf is not marked'});
 for(const k of [two]){seed(`${root}/maturity_files/T2`,{runId:id,sectionId:'LAB',name:'u.jpg',mime:'image/jpeg'});await answer('champ2','assessee',id,k,{score:2,attachmentIds:['T2'],links:[]});}await assert.rejects(()=>call('lock','champ2',{id}),/disapproves of a criterion/);await assert.rejects(()=>call('consult/close','champ2',{consultId:talk,outcome:'close'}),/Reason/);
 const {actionId}=await call('consult/close','champ2',{consultId:talk,outcome:'action',title:'Mark the shelf',owner:'t1',dueDate:today});assert.equal(snapshot(`${root}/maturity_actions/${actionId}`).data.consultId,talk);await call('lock','champ2',{id});await assert.rejects(()=>call('assign','org',assign(id,'assessor','moderator')),/given advice/);await assert.rejects(()=>call('assign','org',assign(id,'t1','moderator')),/in the team/);
 // The whole story of one criterion, in order, and never the names for a visitor.
 const history=await call('criterion/history','champ2',{id,criterionCode:one}),told=history.events.flatMap(e=>e.what).join('|');for(const w of ['proposed: level','proposed: proof','confirmed with another level','confirmation taken back','confirmed','asked for advice','advice: disapproves','advice became an action','action given'])assert.ok(told.includes(w),w);assert.ok(history.events.every((e,i,l)=>!i||l[i-1].at>=e.at));
 await setUp({visitors:true});assert.equal(JSON.stringify((await call('criterion/history','t7',{id,criterionCode:one})).names).includes('t1"'),true);assert.equal(Object.values((await call('criterion/history','t7',{id,criterionCode:one})).names).includes('champ2'),false);
 // Leaving ends the rights and the KPIs. The way of working is kept for each person.
 await call('team/end','t1',{memberId:`LAB__${code}__t1`,reason:'New job'});assert.deepEqual(await kpis('t1'),[]);assert.equal((await call('view/save','champ2',{prefs:{view:'single',hand:'left',full:'x'}})).prefs.hand,'left');assert.equal((await call('dashboard','champ2')).prefs.view,'single');
});
test('unopened photos stay out of confirm all, the owner has one more day, and a move ends the membership',async()=>{
 for(const uid of ['m1','m2'])seed('users/'+uid,{orgId,status:'active',displayName:uid,role:'org_user',assignments:[{nodeId:'LAB2'}]});node('LAB2','cost_center','D2');await saveSection('site','LAB2');const setup=async()=>(await section('site','LAB2')).programs[code],id=(await setup()).openRunId||(await setup()).createdRunId;arrive(id);await sweepMaturity(Date.now()+20_000);await appoint('site','LAB2','champ2','champ');
 const at=`${root}/maturity_runs/${id}`,run=()=>snapshot(at).data,row=k=>snapshot(`${at}/results/${k}`)?.data,member=()=>snapshot(`${root}/maturity_team/LAB2__${code}__m1`),[one,two]=program.criteria.filter(c=>c.stage==='ESTABLISH').map(c=>c.code),say=(k,extra={})=>call('team/propose','m1',{id,criterionCode:k,status:'assessed',score:3,attachmentIds:[],links:[],v:row(k)?.v??0,...extra});
 await call('team/ask','champ2',{sectionId:'LAB2',programCode:code,uid:'m1',themes:[],duty:''});await call('team/answer','m1',{memberId:`LAB2__${code}__m1`,accept:true});assert.deepEqual(member().data.home,['LAB2']);
 seed(`${root}/maturity_files/Z1`,{runId:id,sectionId:'LAB2',name:'z.jpg',mime:'image/jpeg'});await say(one,{attachmentIds:['Z1']});await say(two);let all=await call('team/confirm-all','champ2',{id});assert.equal(all.done,1);assert.match(all.left[0],/not opened/);
 // The due time has passed: the team's work gets a day, and nothing else moves.
 seed(at,{...run(),dueAt:'2020-01-01T00:00:00.000Z'});await sweepMaturity(Date.now()+20_000);assert.equal(run().lockedAt??'','');assert.ok(run().graceUntil>new Date().toISOString());await assert.rejects(()=>say(two,{score:4}),/due time has passed/);await assert.rejects(()=>answer('champ2','assessee',id,two,{score:4}),/due time has passed/);assert.equal((await call('assessment','m1',{id})).permissions.propose,false);
 seed(`${at}/seen/champ2`,{files:['Z1']});all=await call('team/confirm-all','champ2',{id});assert.deepEqual([all.done,all.left.length],[1,0]);assert.equal(row(one).self.score,3);await sweepMaturity(Date.now()+20_000);assert.ok(run().lockedAt);assert.equal(run().lockedLate,true);
 // Another place of work ends the membership, and the owner reads about it.
 seed('users/m1',{...snapshot('users/m1').data,assignments:[{nodeId:'LAB'}]});await sweepMaturity(Date.now()+20_000);assert.equal(member().data.status,'moved');const mine=await call('my','champ2');assert.equal(mine.left.length,1);assert.equal(mine.names.m1,'m1');await assert.rejects(()=>call('team/seen','m1',{memberId:member().id??`LAB2__${code}__m1`}),/program owner/);await call('team/seen','champ2',{memberId:`LAB2__${code}__m1`});assert.equal((await call('my','champ2')).left.length,0);
 // Codes for the wall are for those who lead the site.
 await assert.rejects(()=>call('codes','m2',{siteId:run().siteId}),/permission|coordinator/i);assert.ok((await call('codes','site',{siteId:run().siteId})).list.some(x=>x.id==='LAB2'));
});
test('submitting warns and goes on, a second tap clears everything, and the live board says who did what as a role',async()=>{
 node('LAB3','cost_center','D2');await saveSection('site','LAB3');const setup=async()=>(await section('site','LAB3')).programs[code],id=(await setup()).openRunId||(await setup()).createdRunId;arrive(id);await sweepMaturity(Date.now()+20_000);await appoint('site','LAB3','champ2','champ');
 const at=`${root}/maturity_runs/${id}`,run=()=>snapshot(at).data,row=k=>snapshot(`${at}/results/${k}`)?.data,list=program.criteria.filter(c=>c.stage==='ESTABLISH').map(c=>c.code),[one,two,low]=list,before=run().criterionCount;
 await answer('champ2','assessee',id,low,{score:1});await answer('champ2','assessee',id,one,{score:3});seed(`${at}/results/${one}`,{...row(one),plan:{level:4}});await answer('champ2','assessee',id,one,{status:'',score:null,clear:true});assert.equal(row(one).self,null);assert.equal(row(one).plan,null);await assert.rejects(()=>answer('champ2','assessee',id,one,{status:'na',score:null,naReason:'No'}),/level from 1 to 5/);
 // The owner submits with one level, without proof. The next person sees what was missing.
 await answer('champ2','assessee',id,one,{score:3});await assert.rejects(()=>call('lock','champ2',{id}),/still need a level or proof/);await call('lock','champ2',{id,anyway:true});assert.deepEqual([run().lacking.owner.level,run().lacking.owner.proof],[before-2,1]);
 await call('assign','org',assign(id,'assessor','moderator'));await answer('assessor','assessor',id,low,{score:1});await answer('assessor','assessor',id,one,{score:3});await assert.rejects(()=>call('submit','assessor',{id}),/still need a level/);await call('submit','assessor',{id,anyway:true});assert.equal(run().status,'under_review');assert.equal(row(two).score,1);assert.equal(row(two).ungiven,true);{const open=run();seed(at,{...open,programPack:null,programJson:JSON.stringify({...program,criteria:program.criteria.filter(c=>c.stage==='ESTABLISH')}),stages:[{code:'ESTABLISH',name:'Establish',open:true,total:1},{code:'EMBED',name:'Embed',open:false,total:5}]});const view=await call('assessment','champ2',{id});assert.ok(view.later.length>1&&view.later.every(x=>x.title&&!x.levels)&&view.gate.program>0);const read=async stage=>(await call('assessment','champ2',{id,read:stage})).criteria,full=await read('EMBED');assert.ok(full.length&&full.every(x=>x.stage==='EMBED'&&x.levels.length===5&&!x.references.length));assert.deepEqual(await read('ESTABLISH'),[],'an open stage is not read this way');assert.deepEqual(view.work,[]);seed(at,open);}assert.deepEqual([row(one).score,row(one).projection,row(one).ungiven],[1,3,true],'a projection is not a result');assert.deepEqual([run().lacking.assessor.level,run().lacking.assessor.proof],[before-2,1]);
 await call('moderate-result','moderator',{id,criterionCode:two,score:2,reason:'Seen on the floor'});await call('review','moderator',{id,decision:'approve',note:''});assert.equal(run().status,'archived');
 // Management reads names and sign-ins. Everyone else reads roles.
 seed('users/champ2',{...snapshot('users/champ2').data,lastLoginAt:new Date().toISOString()});const board=await call('live','site',{first:true}),here=board.events.filter(e=>e.s==='LAB3');assert.equal(board.management,true);for(const k of ['level','submitted','reviewed','closed'])assert.ok(here.some(e=>e.k===k),k);const mark=here.find(e=>e.k==='level'&&e.c===low&&e.who==='owner');assert.ok(mark);assert.ok(here.some(e=>e.who==='assessor'));assert.equal(mark.stage,'Establish');assert.ok(mark.theme&&mark.title);assert.ok(board.events.some(e=>e.k==='signin'&&e.name==='champ2'&&e.at.some(a=>a.s==='LAB3')));
 const plain=await call('live','champ');assert.equal(plain.events.some(e=>e.k==='signin'),false);assert.equal(plain.events.some(e=>e.name&&e.name!=='You'),false);assert.equal(plain.events.some(e=>'u' in e),false);
});

test('a level without proof is yellow and counts nowhere, the first proof turns it green, and a reset keeps only green',async()=>{
 node('LAB4','cost_center','D2');await saveSection('site','LAB4');const setup=async()=>(await section('site','LAB4')).programs[code],id=(await setup()).openRunId||(await setup()).createdRunId;arrive(id);await sweepMaturity(Date.now()+20_000);await appoint('site','LAB4','champ2','champ');
 const at=`${root}/maturity_runs/${id}`,row=k=>snapshot(`${at}/results/${k}`)?.data,view=()=>call('assessment','champ2',{id}),[a,b,d,e]=program.criteria.filter(c=>c.stage==='ESTABLISH').map(c=>c.code),file=k=>{seed(`${root}/maturity_files/Z_${k}`,{runId:id,sectionId:'LAB4',name:'z.jpg',mime:'image/jpeg'});return 'Z_'+k;};
 const first=await answer('champ2','assessee',id,a,{score:4,note:'Later'});assert.equal(row(a).self.status,'projected');assert.deepEqual([first.progress.answered,first.progress.projected,first.progress.score],[0,1,null]);assert.equal((await view()).selfScore.score,null);
 const proven=await answer('champ2','assessee',id,a,{status:'projected',score:4,attachmentIds:[file(a)]});assert.equal(row(a).self.status,'assessed');assert.equal(proven.progress.score,4);
 await answer('champ2','assessee',id,a,{status:'projected',score:4});assert.equal(row(a).self.status,'projected','yellow on purpose stays yellow with proof');await answer('champ2','assessee',id,a,{score:4});assert.equal(row(a).self.status,'assessed');
 await answer('champ2','assessee',id,b,{score:5,checks:[program.criteria.find(c=>c.code===b).checklist[0].code]});await answer('champ2','assessee',id,d,{score:1});assert.equal(row(d).self.status,'assessed','level 1 claims nothing');seed(`${at}/results/${a}`,{...row(a),plan:{level:5}});
 // An answer from before this rule counts as a projection as well.
 seed(`${at}/results/${e}`,{criterionCode:e,attachments:[],links:[],self:{status:'assessed',score:5},v:1});assert.equal((await view()).results.find(r=>r.criterionCode===e).self.status,'projected');
 await assert.rejects(()=>call('reset','assessor',{id,as:'assessee'}),/Only the program owner/);await assert.rejects(()=>call('reset','assessor',{id,as:'assessor'}),/submits first/);
 const r=await call('reset','champ2',{id,as:'assessee'});assert.equal(r.cleared,3);assert.deepEqual([row(a).self.score,row(a).plan,row(a).attachments.length],[4,null,1]);assert.equal(row(d).self.score,1);for(const k of [b,e])assert.ok(!row(k).self&&!row(k).checks?.length&&!row(k).notes?.length,k);
 const kept=(await view()).snapshots.find(s=>s.kind==='reset');assert.ok(kept);assert.equal((await call('snapshot','champ2',{id,snapshotId:kept.id})).results.find(x=>x.criterionCode===b).self.score,5,'the copy still holds what was cleared');assert.equal((await call('reset','champ2',{id,as:'assessee'})).cleared,0);
 // A real stage has more criteria than one small save may hold.
 const whole=JSON.parse(readFileSync(new URL('../../backend/maturityCatalog.json',import.meta.url),'utf8')).programs.find(p=>p.code===code),many=whole.criteria.filter(c=>c.stage==='ESTABLISH');assert.ok(many.length>40);seed(at,{...snapshot(at).data,programPack:null,programJson:JSON.stringify({...whole,criteria:many})});
 for(const c of many)if(!row(c.code))seed(`${at}/results/${c.code}`,{criterionCode:c.code,attachments:[],links:[],self:{status:'projected',score:3},v:1});assert.ok((await call('reset','champ2',{id,as:'assessee'})).cleared>30);assert.equal(row(a).self.score,4);
 // The assessor ticks the checklist as well; what the owner ticked is kept. Proof that is refused takes the green away.
 await call('lock','champ2',{id,anyway:true});await call('assign','org',assign(id,'assessor','moderator'));const point=program.criteria.find(c=>c.code===a).checklist[0].code,mark=verdict=>({['f:Z_'+a]:{verdict,comment:'Seen'}});
 await answer('assessor','assessor',id,a,{score:4,checks:[point],marks:mark('valid')});assert.deepEqual([row(a).status,row(a).checks,row(a).selfChecks],['assessed',[point],[]]);await answer('assessor','assessor',id,a,{score:4,checks:[point],marks:mark('remove')});assert.equal(row(a).status,'projected');
 const again=await call('reset','assessor',{id,as:'assessor'});assert.equal(again.cleared,1);assert.deepEqual([row(a).status,row(a).self.score,row(a).checks],['',4,[]]);
 await call('submit','assessor',{id,anyway:true});assert.equal(snapshot(at).data.status,'under_review');assert.ok(many.every(c=>row(c.code).score===1));assert.ok((await view()).changes.filter(x=>x.what.includes('submitted without a level')).length>=40);
});
