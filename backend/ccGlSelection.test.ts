import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {validateCcGlSelection,ccAllowsUserGl,effectiveCcBudgetGl} from './ccGlSelection';
const eligible=new Set(['A','B','C']),orgBudget=new Set(['A','C']);
test('budget must be a subset of activated and organization budgetable GLs',()=>{assert.deepEqual(validateCcGlSelection(['A','B'],['A'],eligible,orgBudget),{allowedGl:['A','B'],budgetGl:['A']});assert.throws(()=>validateCcGlSelection(['A'],['C'],eligible,orgBudget),/activated/);assert.throws(()=>validateCcGlSelection(['A','B'],['B'],eligible,orgBudget),/budgetable/);assert.throws(()=>validateCcGlSelection(['X'],[],eligible,orgBudget),/eligible/)});
test('explicit empty is not unrestricted, legacy semantics preserved',()=>{assert.equal(ccAllowsUserGl(true,[],'A','PL'),false);assert.equal(ccAllowsUserGl(true,['B'],'A','BS'),false);assert.equal(ccAllowsUserGl(false,[],'A','PL'),true);assert.equal(ccAllowsUserGl(false,['B'],'A','BS'),true)});
test('budget eligibility resolves current approved intersection, no implicit legacy budget',()=>{assert.deepEqual(effectiveCcBudgetGl(false,['A'],['A'],eligible,orgBudget),[]);assert.deepEqual(effectiveCcBudgetGl(true,['A','B','C'],['A','B','C'],new Set(['A','B']),orgBudget),['A'])});
