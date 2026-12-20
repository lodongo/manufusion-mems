import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import '../helpers/maintenance-register.mjs';
const {seed}=await import('../helpers/maintenance-fixture.ts');
const {verifyAssetActivityReferences}=await import('../../backend/maintenance.ts');
const {PART_LAYOUT,PART}=await import('../../backend/assetEngineeringExtension.ts');
const {verifiedActivityOrigin}=await import('../../backend/assetCatalogue.ts');
const pointer='module_workspaces/AST/engineering_library/pointer';
const ctx={orgId:'assembly_fixture'},root='organizations/'+ctx.orgId;
const assemblyId='unit_assembly',categoryCode='MT03',subcategoryCode='MT03.01',activityCode='AEL-UNIT-REPAIR';
const mapping={source:'ael',assemblyCode:'AEL-UNIT'};
const ref={assemblyId,activityCode,categoryCode,subcategoryCode,version:'gh-initial'};
const order={data:{assemblyId,maintenanceCategoryCode:categoryCode,maintenanceSubcategoryCode:subcategoryCode}};
const task={id:'activity_1',assetActivityReference:ref,title:'Repair component',subtasks:['Edited local task'],registryVersion:6,
 spares:[{estimateUnitPrice:40000,qty:1,estimateCurrency:'KES'}]};
function packed(item){
 const json=JSON.stringify(item);
 return {gz:gzipSync(json).toString('base64'),sha256:createHash('sha256').update(json).digest('hex')};
}
function publish(id,change={},verified=true){
 const index=packed({}),code=mapping.assemblyCode,release=pointer+'/releases/'+id;
 seed(pointer,{activeReleaseId:id});
 seed(release,{verified,partLayout:PART_LAYOUT,assemblies:[{code}],libraryVersion:id,indexGz:index.gz,indexSha:index.sha256});
 seed(release+'/parts/'+code,packed({code,activities:[{code:activityCode,name:'Repair component',categoryCode,subcategoryCode,tasks:[],...change}]}));
 seed(root+'/structure/'+assemblyId,{catalogueAssembly:mapping});
 seed(root+'/site_catalogue_activities/'+assemblyId+'~'+activityCode,{adopted:true});
}
const check=(record=order,rows=[task])=>verifyAssetActivityReferences(ctx,record,rows);
const draft={data:{...order.data,assessmentDraft:{tasks:[structuredClone(task)]}}};
test('stable assembly and classification survive an intervening library publication, with the original draft and prices intact',async()=>{
 const before=structuredClone({draft,task});
 publish('gh-initial');
 assert.deepEqual(await check(),[]);
 publish('gh-current');
 for(const record of [order,draft,{data:{...order.data,assessmentTasks:[task]}}]){
  assert.deepEqual(await check(record),[{taskId:task.id,activityCode,adoptedVersion:ref.version,validatedVersion:'gh-current'}]);
 }
 assert.deepEqual({draft,task},before);
});
test('release compatibility cannot authorize a changed source, wrong assembly, disabled site entry, missing activity or changed class',async()=>{
 publish('gh-second');
 const changed=patch=>[{...task,assetActivityReference:{...ref,...patch}}];
 await assert.rejects(check(draft,changed({version:'gh-second'})),/immutable/);
 await assert.rejects(check(draft,[{...task,assetActivityReference:undefined}]),/immutable/);
 await assert.rejects(check(order,changed({version:'gh-invalid'})),/could not be verified/);
 await assert.rejects(check(order,changed({assemblyId:'OTHER'})),/confirmed assembly/);
 await assert.rejects(check(order,changed({subcategoryCode:'MT03.02'})),/confirmed assembly/);
 await assert.rejects(check(order,[...changed({version:'gh-second'}),...changed({version:'gh-second'})]),/more than once/);
 seed(root+'/site_catalogue_activities/'+assemblyId+'~'+activityCode,{adopted:false});
 await assert.rejects(check(draft),/disabled/);
 publish('gh-reclassified',{subcategoryCode:'MT03.02'});
 await assert.rejects(check(draft),/no longer matches/);
 publish('gh-removed',{code:'OTHER'});
 await assert.rejects(check(draft),/no longer available/);
 publish('gh-unverified',{},false);
 await assert.rejects(check(draft),/not verified/);
});
test('first save from a standard assembly verifies the adopted source and original classification',async()=>{
 const candidate='ASM-T-0144',path=pointer+'/releases/gh-standard';
 const link={source:'ael',assemblyCode:candidate};
 seed(path,{verified:true,partLayout:PART_LAYOUT});
 seed(path+'/parts/'+PART.candidate(candidate),packed({code:candidate,activities:[{code:activityCode,maintenanceCategoryCode:categoryCode,maintenanceSubcategoryCode:subcategoryCode}]}));
 const prev={...ref,version:'gh-standard'};
 assert.ok(await verifiedActivityOrigin(link,prev));
 assert.equal(await verifiedActivityOrigin(link,{...prev,subcategoryCode:'MT03.02'}),false);
 assert.equal(await verifiedActivityOrigin(link,{...prev,activityCode:'OTHER'}),false);
});
