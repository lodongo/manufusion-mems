import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {validateCcGlSelection,ccAllowsUserGl,effectiveCcBudgetGl} from './ccGlSelection';
const eligible=new Set(['A','B','C']),orgBudget=new Set(['A','C']);
test('budget must be a subset of activated and organization budgetable GLs',()=>{assert.deepEqual(validateCcGlSelection(['A','B'],['A'],eligible,orgBudget),{allowedGl:['A','B'],budgetGl:['A']});assert.throws(()=>validateCcGlSelection(['A'],['C'],eligible,orgBudget),/activated/);assert.throws(()=>validateCcGlSelection(['A','B'],['B'],eligible,orgBudget),/budgetable/);assert.throws(()=>validateCcGlSelection(['X'],[],eligible,orgBudget),/eligible/)});
test('explicit empty and unconfigured are not unrestricted',()=>{assert.equal(ccAllowsUserGl(true,[],'A','PL'),false);assert.equal(ccAllowsUserGl(true,['B'],'A','BS'),false);assert.equal(ccAllowsUserGl(false,[],'A','PL'),false);assert.equal(ccAllowsUserGl(false,['B'],'A','BS'),false)});
test('budget eligibility resolves current approved intersection, no implicit legacy budget',()=>{assert.deepEqual(effectiveCcBudgetGl(false,['A'],['A'],eligible,orgBudget),[]);assert.deepEqual(effectiveCcBudgetGl(true,['A','B','C'],['A','B','C'],new Set(['A','B']),orgBudget),['A'])});

import {resolvePlanningGl} from './ccGlSelection';
test('planning inherits budget, cost center adoption, organization adoption then master without granting posting',()=>{
 const p={ccConfigured:true,ccAllowed:['A','B'],ccBudget:['A'],orgConfigured:true,orgAllowed:['A','B'],masterDefault:['A','B','C']};
 assert.deepEqual(resolvePlanningGl(p),{source:'cc_budget',codes:['A']});
 assert.deepEqual(resolvePlanningGl({...p,ccBudget:[]}),{source:'cc_adopted',codes:['A','B']});
 assert.deepEqual(resolvePlanningGl({...p,ccConfigured:false}),{source:'organization',codes:['A','B']});
 assert.deepEqual(resolvePlanningGl({...p,ccConfigured:false,orgConfigured:false}),{source:'mems_default',codes:['A','B','C']});
 assert.deepEqual(resolvePlanningGl({...p,ccBudget:['C']}),{source:'cc_budget',codes:[]});
 assert.deepEqual(resolvePlanningGl({...p,ccAllowed:[],ccBudget:[]}),{source:'cc_adopted',codes:[]});
 assert.deepEqual(resolvePlanningGl({...p,ccConfigured:false,orgAllowed:[]}),{source:'organization',codes:[]});
 assert.equal(ccAllowsUserGl(false,[],'A','PL'),false);
});

import {effectiveOrgBudgetEligibility} from './ccGlSelection';
test('empty organization budget selection inherits all active posting accounts, not zero',()=>{
 const all=effectiveOrgBudgetEligibility(eligible,[]);
 assert.deepEqual([...all],['A','B','C']);
 assert.deepEqual(validateCcGlSelection(['A','B'],['B'],eligible,all).budgetGl,['B']);
 assert.deepEqual([...effectiveOrgBudgetEligibility(eligible,['A','X'])],['A']);
 assert.throws(()=>validateCcGlSelection(['A'],['B'],eligible,all),/activated/);
});
