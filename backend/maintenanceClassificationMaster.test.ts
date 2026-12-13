import test from 'node:test';
import assert from 'node:assert/strict';
import {classificationPayload} from './maintenanceClassificationMaster';
import {validateProgramClassification,requestEngineType} from '../src/shared/maintenanceProgramClassification';

test('active metadata contains only 3 categories and 19 described subcategories',()=>{
 const p=classificationPayload();
 assert.equal(p.mode,'CLASSIFICATION_ONLY');
 assert.equal(p.categories.length,3);
 assert.equal(p.items.length,22);
 assert.deepEqual(p.categories.map(g=>g.subcategories.length),[3,8,8]);
 assert.equal(new Set(p.items.map(i=>i.code)).size,22);
 for(const g of p.categories){
  assert.ok(g.description.length>100);
  assert.deepEqual(Object.keys(g).sort(),['code','color','description','name','subcategories']);
  for(const s of g.subcategories){
   assert.ok(s.description.length>100);
   assert.deepEqual(Object.keys(s).sort(),['code','description','name']);
   assert.ok(s.code.startsWith(g.code+'.'));
   assert.deepEqual(validateProgramClassification(g.code,s.code,'internal'),{category:g.code,subcategory:s.code});
  }
 }
 assert.equal(p.executionAuthorized,false);
 assert.equal(requestEngineType('MT01'),'MAI-006');
 assert.equal(requestEngineType('MT03'),'MAI-002');
 assert.throws(()=>validateProgramClassification('MT02','MT02.01','work_request'));
});
