import test from 'node:test';
import assert from 'node:assert/strict';
import {pmTitleRoles,legacyPmTitles,pmTitlesForDiscipline,pmPositionAllowed,validatePolicy} from '../../backend/maintenancePmPersonnelCore.ts';
const specialist='Maintenance Specialist',technician='Maintenance Technician',operator='Operator',lead='Maintenance Lead';
const alignment={[specialist]:['MAS'],[technician]:['ELEC','MECH'],[operator]:['OP'],[lead]:['LEAD']};
test('standard maintenance titles derive actual roles from current published alignment',()=>{
 const execution=[specialist,technician,operator];
 assert.deepEqual(pmTitleRoles([technician,lead],alignment,execution,['MAS','ELEC','MECH','LEAD']),['ELEC','MECH']);
 assert.deepEqual(pmTitleRoles([technician],{...alignment,[technician]:['ELEC','NEW']},execution,['ELEC','NEW']),['ELEC','NEW']);
 assert.deepEqual(pmTitleRoles([technician],alignment,execution,['ELEC']),['ELEC']);
 assert.deepEqual(legacyPmTitles(['ELEC','MAS'],[specialist,technician,operator],alignment),[specialist,technician]);
});
test('discipline must not override global title eligibility or allow empty resolved restrictions',()=>{
 const p={version:1,roleFilter:true,roleCodes:['ELEC','MECH'],standardTitles:[technician],disciplineTitles:{electrical:[technician],other:[operator]},disciplineRoles:{electrical:['ELEC'],other:[]},skillMatching:true,skillTarget:65};
 assert.deepEqual(pmTitlesForDiscipline(p,'electrical'),[technician]);
 assert.deepEqual(pmTitlesForDiscipline(p,'other'),[]);
 assert.equal(pmPositionAllowed(p,'MECH','electrical'),false);
 assert.equal(pmPositionAllowed(p,'ELEC','other'),false);
 assert.equal(pmPositionAllowed(p,'MECH','general'),true);
 assert.throws(()=>validatePolicy({...p,roleCodes:['ELEC']},[technician],2));
});
