import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {engineeringSource} from './assetEngineeringLibrary';
import {PART} from './assetEngineeringExtension';
import {withApprovedLink} from './classAssetLinkStore';
import {assetTypePlan} from './structureLibraryLinks';
import {libraryReference} from './assetEngineeringCatalogue';

const p=engineeringSource();
const part=(code:string)=>JSON.parse(p.parts.find(x=>x.code===code)!.json);

test('class link proposals are published, validated and never override a curated link',()=>{
 assert.deepEqual(p.errors,[]);
 const s=p.statistics as Record<string,number>;
 const props=part(PART.proposals).proposals as Array<Record<string,string>>;
 assert.equal(s.classLinkProposals,props.length);assert.ok(props.length>=200);
 const classes=new Map((p.classCategories.flatMap(c=>part(PART.classes(c))) as Array<Record<string,any>>).map(c=>[c.code,c]));
 const assets=new Set((p.index as {assets:Array<{code:string}>}).assets.map(a=>a.code));
 for(const x of props){
  assert.ok(classes.has(x.classCode)&&!classes.get(x.classCode)!.engineeringAssetCode,x.classCode+' exists and is not curated');
  assert.ok(assets.has(x.assetCode),x.assetCode);assert.ok(['high','medium'].includes(x.confidence));assert.ok(x.reason.length>=20);
 }
 assert.equal(new Set(props.map(x=>x.classCode)).size,props.length);
});

test('only approved links overlay the release value; an approved empty link removes it',()=>{
 const c={code:'ME-PMP-CEN-008',name:'Chemical Process Pump'};
 assert.equal(withApprovedLink(c,new Map()),c);
 assert.equal(withApprovedLink(c,new Map([['ME-PMP-CEN-008','AEL-AST-0001']])).engineeringAssetCode,'AEL-AST-0001');
 const removed=withApprovedLink({...c,engineeringAssetCode:'AEL-AST-0001'},new Map([['ME-PMP-CEN-008','']]));
 assert.equal(removed.engineeringAssetCode,undefined);assert.equal(removed.releaseEngineeringAssetCode,'AEL-AST-0001');assert.equal(removed.engineeringAssetSource,'admin');
});

test('switching equipment to an asset type relinks matching assemblies, adds missing ones and keeps the rest',()=>{
 const asset={code:'AEL-AST-0001',name:'Centrifugal pump set',assetGroup:'Pumps',sectors:[],aliases:[],description:'',assemblies:[
  {sequence:1,assemblyCode:'AEL-PMP-01',role:'Pump',quantity:'1',name:'Centrifugal pump',family:'PUMP'},
  {sequence:2,assemblyCode:'AEL-MOT-01',role:'Driver',quantity:'1',name:'Electric motor',family:'MOTOR'},
  {sequence:3,assemblyCode:'AEL-CPL-01',role:'Coupling',quantity:'1',name:'Flexible coupling',family:'DRIVE'}]};
 const cand=(name:string,code:string)=>({level:'assembly',status:'active',name,catalogueAssembly:libraryReference('',code,name,1,'u','r','t',{classCode:'ME-PMP-CEN-008',mappingCode:'M-'+code})});
 const children=[
  {id:'EQ-01',data:cand('Centrifugal pump','ASM-T-0001')},
  {id:'EQ-02',data:{level:'assembly',status:'active',name:'Electric motor'}},
  {id:'EQ-03',data:cand('Baseplate and grouting','ASM-T-0002')},
  {id:'EQ-04',data:{level:'assembly',status:'inactive',name:'Flexible coupling'}},
 ];
 const plan=assetTypePlan(asset,children);
 assert.deepEqual(plan.relink.map(r=>[r.assemblyId,r.slot.assemblyCode]),[['EQ-01','AEL-PMP-01'],['EQ-02','AEL-MOT-01']]);
 assert.deepEqual(plan.create.map(a=>a.assemblyCode),['AEL-CPL-01'],'inactive records are not reused');
 assert.deepEqual(plan.keep.map(k=>k.assemblyId),['EQ-03']);
 // Already switched: authored links are left alone and nothing is created again.
 const done=[{id:'EQ-01',data:{level:'assembly',status:'active',name:'Pump',catalogueAssembly:libraryReference('AEL-AST-0001','AEL-PMP-01','Pump',1,'u','r','t')}}];
 const again=assetTypePlan(asset,done);
 assert.deepEqual(again.already,['AEL-PMP-01']);assert.equal(again.relink.length,0);
});

test('class links follow maker-checker with segregation of duties and audit',()=>{
 const s=readFileSync(new URL('./libraryAdminRoutes.ts',import.meta.url),'utf8');
 assert.match(s,/class-links\/submit':\[staff\('admin\.asset\.engineering\.class_links\.submit','write'/);
 assert.match(s,/class-links\/decide':\[staff\('admin\.asset\.engineering\.class_links\.decide','super'/);
 assert.match(s,/str\(pending\.submittedByUid\)===ctx\.uid\)\{failures\.push\(code\+': segregation of duties/);
 assert.match(s,/if\(approve&&decided\)await bumpVersion\(\)/);
 for(const a of ['class_links.submit','class_links.approve','class_links.return','class_links.dismiss','class_links.withdraw'])assert.ok(s.includes("'asset.engineering."+a+"'"),a);
 const links=readFileSync(new URL('./structureLibraryLinks.ts',import.meta.url),'utf8');
 assert.match(links,/\(before&&str\(before\.code\)!==code\)\|\|plan\.relink\.length\?reasonOf\(ctx\.body\.reason\)/,'switching relinked assemblies needs a reason');
 assert.match(links,/event:'from_class'/);
});
