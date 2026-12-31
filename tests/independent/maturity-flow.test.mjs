import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../helpers/maintenance-register.mjs';

const {seed,snapshot,listDocs} = await import('../helpers/maintenance-fixture.ts');
const {publishMaturityCatalog} = await import('../../backend/maturityMaster.ts');
const {maturityRoutes} = await import('../../backend/maturity.ts');
const {effectiveAccess} = await import('../../backend/guards.ts?actual');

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
const STAFF=['admin','org','site','champ','assessee','assessor','moderator','manager','outsider'];
// The permission that each route declares (the guard itself is replaced by the test loader).
const GATES=Object.fromEntries([...readFileSync(new URL('../../backend/maturity.ts',import.meta.url),'utf8').matchAll(/'POST \/api\/org\/maturity\/([^']+)':\[orgRoute\('[^']+','([^']+)'/g)].map(m=>[m[1],m[2]]));
const node=(id,level,parentId,extra={})=>seed(`${root}/structure/${id}`,{level,name:id,parentId,status:'active',...extra});
// Rights come from the real access rules, exactly as for a signed-in person.
const ctx=async(uid,body,testMode=false)=>{const me=snapshot('users/'+uid),role=me.data.role,a=await effectiveAccess(orgId,role,me,{MAT:true});return {uid,orgId,role,permissions:a.permissions,directPermissions:a.directPermissions,grants:a.grants,testMode,bypassed:[],body,org:snapshot(root),me,actor:{uid,email:uid+'@example.org',orgId},meta:{}};};
const call=async(name,uid,body={},testMode=false)=>{const route=maturityRoutes['POST /api/org/maturity/'+name][0],c=await ctx(uid,body,testMode),need=GATES[name];if(!need)throw new Error('No gate for '+name);if(c.role!=='org_super_admin'&&!c.permissions.includes(need))throw new Error('No permission '+need);return route(c);};
const today=new Date(Date.now()+0).toISOString().slice(0,10);
const section=async(uid,id)=>(await call('dashboard',uid)).sites.flatMap(s=>s.sections).find(x=>x.id===id);
const saveSection=async(uid,id,extra={})=>call('section/save',uid,{sectionId:id,revision:(await section(uid,id))?.revision??'',type:'MFG',included:true,programs:[{code,frequency:'monthly',firstDate:today,target:3}],...extra});
const appoint=async(uid,id,assessees=['assessee'],champion='champ')=>call('section/people',uid,{sectionId:id,revision:(await section(uid,id))?.revision??'',assessees,champions:{[code]:champion}});

test('site, sections, appointments and one complete assessment',async()=>{
 seed(root,{status:'active',modules:{MAT:true}});
 node('GROUP','group','root');node('ENTITY','legal_entity','GROUP');node('SITEA','site','ENTITY',{managerRoleCode:'ROL_001'});node('SITEB','site','ENTITY');
 node('D1','department','SITEA');node('D2','department','SITEA');node('D3','department','SITEB');
 node('PROD','cost_center','D1',{code:'CC-01'});node('BUY','cost_center','D2');node('OTHER','cost_center','D3');
 for(const uid of STAFF)seed('users/'+uid,{orgId,status:'active',displayName:uid,role:uid==='admin'?'org_super_admin':'org_user',assignments:uid==='manager'?[{positionCode:'ROL_001',nodeId:'SITEA',type:'primary'}]:[{positionCode:'ROL_009',nodeId:'SITEB',type:'primary'}]});
 seed(root+'/roles/org_user',{name:'Member',permissions:[]});
 await publishMaturityCatalog(catalog,'test','admin');
 // The super admin appoints; the coordinator, not the super admin, runs the programs.
 await assert.rejects(()=>call('adopt','admin',{programCode:code,enabled:true}),/organization coordinator/i);
 await assert.rejects(()=>call('dashboard','outsider'),/No permission/);
 await call('coordinators/save','admin',{coordinators:['org'],revision:''});
 await call('adopt','org',{programCode:code,enabled:true});
 await assert.rejects(()=>saveSection('org','PROD'),/No permission|coordinator of this site/i);
 await call('site/save','org',{siteId:'SITEA',revision:'',coordinators:['site']});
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

 await assert.rejects(()=>call('create','site',{sectionId:'PROD',programCode:code,source:'last',dueDate:today}),/no archived/i);
 const {id}=await call('create','site',{sectionId:'PROD',programCode:code,source:'new',dueDate:today});
 assert.equal(snapshot(`${root}/maturity_runs/${id}`).data.status,'created');
 await assert.rejects(()=>call('create','site',{sectionId:'PROD',programCode:code,source:'new',dueDate:today}),/already prepared/i);
 const answer=(uid,as,runId,criterionCode,extra={})=>call('result',uid,{id:runId,as,criterionCode,status:'assessed',score:2,...extra});
 // Configuring and appointing are separate: neither one changes what the other saved.
 await assert.rejects(()=>call('start','site',{id}),/champion/i);await assert.rejects(()=>appoint('manager','PROD'),/No permission/);
 await appoint('site','PROD');assert.equal((await section('site','PROD')).type,'MFG');
 await saveSection('site','PROD',{programs:[{code,frequency:'monthly',firstDate:today,target:4}]});
 const kept=await section('site','PROD');assert.deepEqual(kept.assessees,['assessee']);assert.equal(kept.programs[code].champion,'champ');assert.equal(kept.programs[code].target,4);
 await assert.rejects(()=>answer('assessee','assessee',id,program.criteria[0].code),/not open/i);
 // It becomes active with a champion and an assessee; no assessor is needed yet.
 await call('start','site',{id});
 await assert.rejects(()=>appoint('site','PROD',[]),/keeps a champion/i);
 for(const c of program.criteria)await answer('assessee','assessee',id,c.code);
 assert.equal((await call('assessment','assessee',{id})).score.completed,0,'an answer of the section is not a score');
 await assert.rejects(()=>answer('champ','assessee',id,program.criteria[0].code),/assessee/i);
 await assert.rejects(()=>call('assign','site',{id,assessor:'assessor',moderator:'moderator'}),/No permission/);
 await assert.rejects(()=>call('assign','org',{id,assessor:'assessor',moderator:'assessor'}),/two different/i);
 await assert.rejects(()=>call('assign','org',{id,assessor:'assessee',moderator:'moderator'}),/cannot be an assessee/i);
 await assert.rejects(()=>call('assessment','assessor',{id}),/No permission/);
 await call('assign','org',{id,assessor:'assessor',moderator:'moderator'});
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
 const next=await call('create','site',{sectionId:'PROD',programCode:code,source:'last',dueDate:today});await call('start','site',{id:next.id});
 const copy=await call('assessment','assessee',{id:next.id});assert.equal(copy.results[0].copied,true);assert.equal(copy.results.find(r=>r.criterionCode===program.criteria[0].code).self.score,4);assert.equal(copy.score.completed,0);
 await call('assign','org',{id:next.id,assessor:'assessor',moderator:'moderator'});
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
