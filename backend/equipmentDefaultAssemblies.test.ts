import test from 'node:test';
import assert from 'node:assert/strict';
import {planDefaultAssemblies,equipmentDefaultsPending} from './equipmentDefaultAssemblies';
const row=(n:number,name:string)=>({code:'CLASS-ASM-'+n,name,assemblyTypeCode:'ASM-T-'+n});
test('default assembly materialization retains existing nodes and is idempotent',()=>{
 const defaults=[row(1,'Carousel'),row(2,'Guarding'),row(3,'Motor')];
 const existing=[{id:'EQ-01',data:{level:'assembly',name:'Carousel',catalogueAssembly:{mappingCode:'CLASS-ASM-1'}}},{id:'EQ-02',data:{level:'assembly',name:' guarding '}}];
 const p=planDefaultAssemblies(defaults,existing,'EQ');
 assert.equal(p.alreadyLoaded,1);
 assert.deepEqual(p.manualMatches,['Guarding']);
 assert.deepEqual(p.create.map(x=>x.id),['EQ-03']);
 const after=[...existing,{id:'EQ-03',data:{level:'assembly',name:'Motor',catalogueAssembly:{mappingCode:'CLASS-ASM-3'}}}];
 assert.equal(planDefaultAssemblies(defaults,after,'EQ').create.length,0);
});
test('default assembly materialization supports more than one transaction batch and never allocates duplicate ids',()=>{
 const defaults=Array.from({length:80},(_,i)=>row(i+1,'Assembly '+(i+1)));
 const p=planDefaultAssemblies(defaults,[],'EQ');
 assert.equal(p.create.length,80);assert.equal(new Set(p.create.map(x=>x.id)).size,80);
 assert.equal(p.create[79].id,'EQ-80');
});

test('default loading resumes only for active classified equipment without a completed current import',()=>{
 const base={level:'work_center',status:'active',attributes:{equipmentClass:'PM-BEV-FIL-003'}};
 const marker={version:'3.0.0-candidate.1',classCode:'PM-BEV-FIL-003',state:'loaded'};
 assert.equal(equipmentDefaultsPending(base),true);
 assert.equal(equipmentDefaultsPending({...base,defaultAssemblyImport:marker}),false);
 assert.equal(equipmentDefaultsPending({...base,defaultAssemblyImport:{...marker,state:'in_progress'}}),true);
 assert.equal(equipmentDefaultsPending({...base,defaultAssemblyImport:{...marker,state:'review_manual_matches'}}),false);
 assert.equal(equipmentDefaultsPending({...base,defaultAssemblyImport:{...marker,classCode:'OLD'}}),true);
 assert.equal(equipmentDefaultsPending({...base,status:'inactive'}),false);
 assert.equal(equipmentDefaultsPending({...base,attributes:{}}),false);
 assert.equal(equipmentDefaultsPending({...base,level:'assembly'}),false);
});
