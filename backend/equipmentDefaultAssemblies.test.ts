import test from 'node:test';
import assert from 'node:assert/strict';
import {equipmentDefaultsPending} from './equipmentDefaultAssemblies';
test('library assemblies load for active equipment by asset type, or by asset class when no type is set, once per type or class',()=>{
 const base={level:'work_center',status:'active',attributes:{equipmentClass:'PM-BEV-FIL-003'},engineeringAsset:{code:'AEL-AST-0001',name:'Centrifugal pump set'}};
 const marker={source:'ael',assetCode:'AEL-AST-0001',state:'loaded'};
 assert.equal(equipmentDefaultsPending(base),true);
 assert.equal(equipmentDefaultsPending({...base,defaultAssemblyImport:marker}),false);
 assert.equal(equipmentDefaultsPending({...base,defaultAssemblyImport:{...marker,state:'in_progress'}}),true);
 assert.equal(equipmentDefaultsPending({...base,defaultAssemblyImport:{...marker,assetCode:'AEL-AST-0002'}}),true,'a changed asset type loads its assemblies');
 assert.equal(equipmentDefaultsPending({...base,defaultAssemblyImport:{version:'3.0.0-candidate.1',classCode:'PM-BEV-FIL-003',state:'loaded'}}),true,'an earlier inherited import does not count as a library load');
 assert.equal(equipmentDefaultsPending({...base,engineeringAsset:null}),true,'equipment without an asset type loads its class assemblies from the library');
 assert.equal(equipmentDefaultsPending({...base,engineeringAsset:null,defaultAssemblyImport:{source:'ael',classCode:'PM-BEV-FIL-003',state:'loaded'}}),false);
 assert.equal(equipmentDefaultsPending({...base,engineeringAsset:null,defaultAssemblyImport:{source:'ael',classCode:'PM-BEV-FIL-001',state:'loaded'}}),true,'a changed class loads its assemblies');
 assert.equal(equipmentDefaultsPending({...base,engineeringAsset:null,attributes:{}}),false,'no class and no asset type: nothing to load');
 assert.equal(equipmentDefaultsPending({...base,status:'inactive'}),false);
 assert.equal(equipmentDefaultsPending({...base,level:'assembly'}),false);
});
