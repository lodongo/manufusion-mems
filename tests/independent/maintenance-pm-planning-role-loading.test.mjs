import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pmPlanningRoleCodes} from '../../backend/maintenancePmPersonnelCore.ts';
const tech='Maintenance Technician',op='Operator',spec='Maintenance Specialist';
const alignment={[tech]:['ELEC','MECH'],[op]:['OP'],[spec]:['MAS']};
const p={version:1,roleFilter:true,roleCodes:['ELEC','MECH','OP'],standardTitles:[tech,op],skillMatching:true,skillTarget:65};
test('PM resource choices use approved title alignment without needing named people',()=>{
 assert.deepEqual(pmPlanningRoleCodes(p,alignment,[tech,op,spec],['ELEC','MECH','OP','MAS'],['operational']),['ELEC','MECH','OP']);
 assert.deepEqual(pmPlanningRoleCodes(p,alignment,[tech],['ELEC','MECH','OP'],['operational']),['ELEC','MECH']);
 assert.deepEqual(pmPlanningRoleCodes(p,alignment,[tech,op],['ELEC','OP'],['operational']),['ELEC','OP']);
});
test('discipline and global eligibility remain enforced',()=>{
 const scoped={...p,disciplineTitles:{electrical:[tech]},disciplineRoles:{electrical:['ELEC','MECH']}};
 assert.deepEqual(pmPlanningRoleCodes(scoped,alignment,[tech,op],['ELEC','MECH','OP'],['electrical','operational']),['ELEC','MECH']);
 assert.deepEqual(pmPlanningRoleCodes({...p,standardTitles:[]},alignment,[tech,op],['ELEC','MECH','OP'],['operational']),[]);
});
test('common plan uses the same role options for read and save and validates named employees separately',()=>{
 const api=readFileSync(new URL('../../backend/maintenanceOperations.ts',import.meta.url),'utf8');
 const ui=readFileSync(new URL('../../src/org/MntPmCommonPlan.tsx',import.meta.url),'utf8');
 assert.match(api,/pmPlanningRoles\(ctx,wo,pmPolicy/);
 assert.match(api,/roleContexts\[0\]\.roles\.filter/);
 assert.match(api,/eligible\.some\(p=>p\.id===id&&p\.roles\.includes\(slots\[i\]\)\)/);
 assert.match(ui,/Reload roles/);
});
