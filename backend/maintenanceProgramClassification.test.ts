import test from 'node:test';
import assert from 'node:assert/strict';
import {MAINTENANCE_PROGRAM_V2,requestClassification,requestEngineType,requestCategoryOnly,reviewRequestClassification} from '../src/shared/maintenanceProgramClassification';
import {readPmIssue} from './maintenancePmFeedback';
test('all eleven request subcategories retain canonical names and codes',()=>{
 let count=0;
 for(const g of MAINTENANCE_PROGRAM_V2){for(const s of g.subcategories){
  if(g.code==='MT02'){assert.throws(()=>requestClassification(g.code,s.code));continue;}
  count++;assert.deepEqual(requestClassification(g.code,s.code),{maintenanceCategoryCode:g.code,maintenanceCategoryLabel:g.name,maintenanceSubcategoryCode:s.code,maintenanceSubcategoryLabel:s.name});
 }}
 assert.equal(count,11);
});
test('request classification rejects missing, cross-category and unknown codes',()=>{
 for(const [g,s] of [['',''],['MT01',''],['MT01','MT03.01'],['MT03','MT01.01'],['MT99','MT99.01']])assert.throws(()=>requestClassification(g,s));
});
test('transitional workflow and accounting adapter preserves correct category semantics',()=>{
 assert.equal(requestEngineType('MT01'),'MAI-006');
 assert.equal(requestEngineType('MT03'),'MAI-002');
 assert.equal(requestEngineType('MT02'),'');
});
test('PM findings preserve validated V2 classifications and reject preventive or mismatched selections',()=>{
 const finding={title:'Observed issue',description:'Equipment leak detected',sourceCode:'SOURCE',impactCodes:['IMPACT'],classificationVersion:2,maintenanceCategoryCode:'MT03',maintenanceSubcategoryCode:'MT03.01'};
 const result=readPmIssue(finding) as Record<string,unknown>;
 assert.equal(result.maintenanceSubcategoryCode,'MT03.01');
 assert.equal(result.maintenanceCategoryLabel,'Corrective Maintenance');
 assert.throws(()=>readPmIssue({...finding,maintenanceCategoryCode:'MT02',maintenanceSubcategoryCode:'MT02.01'}));
 assert.throws(()=>readPmIssue({...finding,maintenanceCategoryCode:'MT01'}));
});

test('guided requests accept only breakdown or corrective without inventing a subcategory',()=>{
 for(const category of ['MT01','MT03']){
  const initial=requestCategoryOnly(category);
  assert.equal(initial.maintenanceCategoryCode,category);
  assert.equal(initial.maintenanceSubcategoryCode,'');
  assert.equal(initial.maintenanceSubcategoryLabel,'');
  assert.throws(()=>reviewRequestClassification(category,'',''));
  const selected=category+'.01';
  assert.deepEqual(reviewRequestClassification(category,'',selected),requestClassification(category,selected));
  assert.deepEqual(reviewRequestClassification(category,selected,''),requestClassification(category,selected));
 }
 for(const category of ['','MT02','MT99'])assert.throws(()=>requestCategoryOnly(category));
 assert.throws(()=>reviewRequestClassification('MT01','','MT03.01'));
 assert.deepEqual(reviewRequestClassification('','',''),{});
});
