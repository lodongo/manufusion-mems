import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../helpers/maintenance-register.mjs';

const {seed,snapshot,listDocs} = await import('../helpers/maintenance-fixture.ts');
const {publishMaturityCatalog} = await import('../../backend/maturityMaster.ts');
const {maturityRoutes} = await import('../../backend/maturity.ts');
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
const STAFF=['admin','org','site','champ','assessee','assessor','moderator','manager','outsider','champ2','assessee2'];
// The permission that each route declares (the guard itself is replaced by the test loader).
const GATES=Object.fromEntries([...readFileSync(new URL('../../backend/maturity.ts',import.meta.url),'utf8').matchAll(/'POST \/api\/org\/maturity\/([^']+)':\[orgRoute\('[^']+','([^']+)'/g)].map(m=>[m[1],m[2]]));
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
const saveCalendar=async(uid,change={},siteCalendars=false)=>call('calendar/save',uid,{revision:(await call('dashboard','org')).settingsRevision,siteCalendars,calendar:{startDate:today,time:'17:00',opens:14,closes:7,programs:{[code]:'monthly'},...change}});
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

 // No assessment without the calendar; its start date is the first due date.
 await assert.rejects(()=>call('create','site',{sectionId:'PROD',programCode:code,source:'new'}),/calendar first/i);
 await assert.rejects(()=>saveCalendar('site'),/No permission/);await assert.rejects(()=>saveCalendar('org',{time:'25:00'}),/Check the start date/);await saveCalendar('org');
 await assert.rejects(()=>call('create','site',{sectionId:'PROD',programCode:code,source:'last',dueDate:today}),/no archived/i);
 const {id}=await call('create','site',{sectionId:'PROD',programCode:code,source:'new',dueDate:today});
 assert.equal(snapshot(`${root}/maturity_runs/${id}`).data.status,'created');
 await assert.rejects(()=>call('create','site',{sectionId:'PROD',programCode:code,source:'new',dueDate:today}),/already prepared/i);
 const answer=(uid,as,runId,criterionCode,extra={})=>call('result',uid,{id:runId,as,criterionCode,status:'assessed',score:2,...extra});
 // Configuring and appointing are separate: neither one changes what the other saved.
 await assert.rejects(()=>call('start','site',{id}),/champion/i);await assert.rejects(()=>appoint('manager','PROD'),/No permission/);
 await appoint('site','PROD');assert.equal((await section('site','PROD')).type,'MFG');
 await saveSection('site','PROD',{programs:[{code}]});
 const kept=await section('site','PROD');assert.deepEqual(kept.programs[code].teams.assessee.keys,['assessee']);assert.deepEqual(kept.programs[code].teams.champion.keys,['champ']);assert.equal(kept.programs[code].target,2);assert.ok(kept.programs[code].nextDate>today,"the date after the prepared one");
 await assert.rejects(()=>answer('assessee','assessee',id,program.criteria[0].code),/not open/i);
 // It becomes active with a champion and an assessee; no assessor is needed yet.
 await call('start','site',{id});
 await assert.rejects(()=>appoint('site','PROD',''),/keeps a champion/i);
 for(const c of program.criteria)await answer('assessee','assessee',id,c.code);
 assert.equal((await call('assessment','assessee',{id})).score.completed,0,'an answer of the section is not a score');
 await assert.rejects(()=>answer('champ','assessee',id,program.criteria[0].code),/program owner/i);
 await assert.rejects(()=>call('assign','site',assign(id,'assessor','moderator')),/No permission/);
 await assert.rejects(()=>call('assign','org',assign(id,'assessor','assessor')),/two different/i);
 await assert.rejects(()=>call('assign','org',assign(id,'assessee','moderator')),/cannot be a program owner/i);
 await assert.rejects(()=>call('assessment','assessor',{id}),/No permission/);
 await call('assign','org',assign(id,'assessor','moderator'));
 for(const c of program.criteria)await answer('assessor','assessor',id,c.code,{score:3});
 await assert.rejects(()=>answer('assessee','assessee',id,program.criteria[0].code),/already scored/i);
 await call('submit','assessor',{id});
 await assert.rejects(()=>call('review','assessor',{id,decision:'approve'}),/No permission/);
 await call('moderate-result','moderator',{id,criterionCode:program.criteria[0].code,score:4,reason:'Seen on both shifts'});
 await call('review','moderator',{id,decision:'return',note:'Check the second criterion'});
 assert.equal(snapshot(`${root}/maturity_runs/${id}`).data.status,'active');
 await call('submit','assessor',{id});await call('review','moderator',{id,decision:'approve'});
 assert.equal(snapshot(`${root}/maturity_runs/${id}`).data.status,'archived');
 // The rights of the assessor end with the assessment.
 await assert.rejects(()=>call('dashboard','assessor'),/No permission/);
 const done=(await section('site','PROD')).programs[code];assert.equal(done.latest.score,3.2);assert.equal(done.openRunId,'');assert.ok(done.nextDate>today);
 // The second section is not scored, so the site shows the first with its coverage.
 await saveSection('site','BUY',{type:'PRC'});
 const site=(await call('dashboard','org')).reports.find(r=>r.nodeId==='SITEA'&&r.programCode===code);assert.equal(site.score,3.2);assert.equal(site.assessed,1);assert.equal(site.sectionCount,2);
 const department=(await call('dashboard','org')).reports.find(r=>r.nodeId==='D1'&&r.programCode===code);assert.equal(department.score,3.2);assert.equal(department.sectionCount,1);

 // From the last assessment: copied answers must be confirmed, and evidence is now needed.
 const next=await call('create','site',{sectionId:'PROD',programCode:code,source:'last',dueDate:today});
 // The calendar gives the next date and the KPI the next target: a step of 0.3 above 3.2. It starts only once it opens.
 const planned=snapshot(`${root}/maturity_runs/${next.id}`).data;assert.ok(planned.scheduledDate>today);assert.equal(planned.target,3.5);await assert.rejects(()=>call('start','site',{id:next.id}),/opens on/);arrive(next.id);await call('start','site',{id:next.id});
 const copy=await call('assessment','assessee',{id:next.id});assert.equal(copy.results[0].copied,true);assert.equal(copy.results.find(r=>r.criterionCode===program.criteria[0].code).self.score,4);assert.equal(copy.score.completed,0);
 await call('assign','org',assign(next.id,'assessor','moderator'));
 await assert.rejects(()=>call('submit','assessor',{id:next.id}),/each criterion/i);
 for(const c of program.criteria)await answer('assessor','assessor',next.id,c.code,{score:3});
 await assert.rejects(()=>call('submit','assessor',{id:next.id}),/evidence/i);
 // From the current assessment, while it is open: prepared, but not started.
 const third=await call('create','site',{sectionId:'PROD',programCode:code,source:'current',dueDate:today});
 assert.equal((await call('assessment','site',{id:third.id})).results.length,5);
 await assert.rejects(()=>call('start','site',{id:third.id}),/Archive the current/i);await call('discard','site',{id:third.id});assert.equal(snapshot(`${root}/maturity_runs/${third.id}`),null);

 const action=await call('action/create','champ',{id:next.id,criterionCode:program.criteria[0].code,title:'Fix it',owner:'outsider',dueDate:today});
 await call('action/submit','outsider',{id:action.id,proof:'Done'});await assert.rejects(()=>call('action/verify','outsider',{id:action.id,decision:'approve'}),/No permission/);
 await call('action/verify','champ',{id:action.id,decision:'approve'});assert.equal(snapshot(`${root}/maturity_actions/${action.id}`).data.status,'closed');
});

test('only the organization coordinator adapts, adds and removes programs, and for this organization only',async()=>{
 for(const uid of ['site','champ','admin'])await assert.rejects(()=>call('program/get',uid,{programCode:code}),/No permission|organization coordinator/i);
 const open=await call('program/get','org',{programCode:code}),pack=(p,revision='')=>({json:JSON.stringify({formatVersion:1,version:'x',status:'organization',description:'',organizationRevision:revision,programs:[p]})});
 const edited={...open.program,name:'5S for us',criteria:open.program.criteria.map((c,i)=>i?c:{...c,sectionTypes:['PRC']})};
 await assert.rejects(()=>call('program/save','org',pack({...edited,criteria:[{...edited.criteria[0],sectionTypes:['NOPE']}]})),/does not exist/i);
 await call('program/save','org',pack(edited));await assert.rejects(()=>call('program/save','org',pack(edited)),/changed/i);
 const seen=(await call('dashboard','org')).programs.find(p=>p.code===code);assert.equal(seen.origin,'adapted');assert.equal(seen.typeCounts.MFG,4);assert.equal(seen.typeCounts.PRC,5);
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
 const seen=await call('dashboard','org');assert.equal(seen.reports.find(r=>r.nodeId==='SITEA'&&r.programCode===code).score,3.2);assert.equal(seen.sites[0].sections.some(x=>x.id==='D2'),false);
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
 const other='MAT-PRG-AC',open=async(place,program)=>{const {id}=await call('create','site',{sectionId:place,programCode:program,source:'new',dueDate:today});await call('start','site',{id});return id;};
 const one=await open('BUY',code),two=await open('BUY',other);
 await assert.rejects(()=>call('assign','org',assign(one,'assessor','moderator')),/at the same time/i);
 await setRules({oneAudit:false});await call('assign','org',assign(one,'assessor','moderator'));await assert.rejects(()=>call('assign','org',assign(two,'assessor','moderator')),/assesses 2 programs in \d{4} Q\d/);
 // Every program of the period counts, a closed one too; the same program elsewhere does not.
 await setRules({oneAudit:false,auditPrograms:2});await assert.rejects(()=>call('assign','org',assign(two,'assessee','moderator')),/do not allow both/i);
 await setRules({oneAudit:false,auditeeAudits:true});await call('assign','org',assign(two,'assessee','moderator'));await assert.rejects(()=>call('assign','org',assign(one,'assessee','moderator')),/cannot be a program owner/i);
 await setRules({oneAudit:false,auditPrograms:2});await call('assign','org',assign(two,'assessor','moderator',{assessor:'outsider'}));
});

test('a backup acts only during a handover, and then in place of the key person',async()=>{
 const run=(await call('dashboard','org')).runs.find(r=>r.programCode==='MAT-PRG-AC'&&r.sectionId==='BUY'),item=JSON.parse(snapshot(`${root}/maturity_runs/${run.id}`).data.programJson).criteria[0].code,later=new Date(Date.now()+5*864e5).toISOString().slice(0,10);
 const score=uid=>call('result',uid,{id:run.id,as:'assessor',criterionCode:item,status:'assessed',score:3}),over=(extra={})=>({role:'assessor',id:run.id,from:'assessor',to:'outsider',startsOn:today,endsOn:later,reason:'Leave',...extra});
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
 const prod=(await section('org','PROD')).programs[code];assert.equal(prod.kpi.source,'section');assert.equal(prod.target,3.7);assert.equal((await section('org','BUY')).programs[code].kpi.source,'standard');
 const {id:w}=await ask({kind:'kpi',programCode:code,proposal:kpi});await call('request/withdraw','site',{id:w});await assert.rejects(()=>call('request/decide','org',{id:w,decision:'approve'}),/already decided/);
 await call('kpi/save','org',{revision:(await call('dashboard','org')).settingsRevision,kpis:{[code]:{first:2,step:0.2,goal:4}}});assert.equal((await section('org','BUY')).programs[code].kpi.source,'organization');
});
