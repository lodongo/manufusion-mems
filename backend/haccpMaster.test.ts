import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateHaccpMaster} from './haccpMaster';
test('original HACCP library checksum and all hierarchy, rubric and source references validate',()=>{
 const json=Array.from({length:8},(_,i)=>readFileSync(new URL('./haccpMaster/part-'+String(i+1).padStart(2,'0')+'.txt',import.meta.url),'utf8')).join('');
 const master=validateHaccpMaster(json);
 assert.equal(master.criteria.length,896);
 assert.equal(master.database_design.tables.length,28);
 assert.equal(master.metadata.statistics.scoring_definition_count,5376);
 assert.equal(master.metadata.statistics.reference_mapping_count,5472);
 assert.throws(()=>validateHaccpMaster(json+' '),/checksum/);
});
