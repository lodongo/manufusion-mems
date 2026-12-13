import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateMaintenanceProgramDraft,validateProgramClassification} from './maintenanceProgramV2';
const read=()=>JSON.parse(readFileSync(new URL('../data/maintenance-program-v2/seed.json',import.meta.url),'utf8'));
test('new category and subcategory contract rejects mismatches, legacy and preventive requests',()=>{
 assert.deepEqual(validateProgramClassification('MT01','MT01.01','work_request'),{category:'MT01',subcategory:'MT01.01'});
 assert.doesNotThrow(()=>validateProgramClassification('MT03','MT03.08','work_request'));
 assert.throws(()=>validateProgramClassification('MT02','MT02.01','work_request'));
 assert.throws(()=>validateProgramClassification('MT01','MT03.01','work_request'));
 assert.throws(()=>validateProgramClassification('MAI-006','MT01.01','work_request'));
 assert.throws(()=>validateProgramClassification('MT03','MT03.01','preventive_program'));
});
test('draft seed validates against real SAF references and step totals',()=>{
 assert.deepEqual(validateMaintenanceProgramDraft(read()),{categories:3,subcategories:19,activities:3,tasks:3,steps:31});
});
test('reject invalid duration, unknown control and execution authorization',()=>{
 const get=(p:ReturnType<typeof read>)=>p.maintenanceTypes[1].subcategories[0].activities[0].tasks[0];
 let p=read();get(p).durationMinutes++;assert.throws(()=>validateMaintenanceProgramDraft(p));
 p=read();get(p).safety.hazards[0].mitigations[0].mitigationCode='FAKE';assert.throws(()=>validateMaintenanceProgramDraft(p));
 p=read();get(p).safety.executionAuthorized=true;assert.throws(()=>validateMaintenanceProgramDraft(p));
});
