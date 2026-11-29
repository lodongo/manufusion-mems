import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {hasBudgetPolicyApproval,resolveBudgetPolicy,validateBudgetPolicy,type ApprovedBudgetPolicy} from './budgetPolicy';

const input={legalEntityId:'LE1',scopeId:'LE1',effectiveFrom:'2026-12-01',direction:'hybrid',methods:['actuals_re','zero_based'],defaultMethod:'actuals_re',reCadence:'quarterly',controlLevels:['cost_center'],requireException:true,expectedVersion:0};
const approved=(overrides:Partial<ApprovedBudgetPolicy>={}):ApprovedBudgetPolicy=>({...validateBudgetPolicy(input),version:1,approvalRef:'FCR00000001',approvedBy:'approver',approvedAt:'2026-11-28T12:00:00Z',...overrides});
test('policy requires permitted default, distinct methods, valid date and typed control settings',()=>{
 assert.equal(validateBudgetPolicy(input).defaultMethod,'actuals_re');
 assert.throws(()=>validateBudgetPolicy({...input,defaultMethod:'manual'}),/default/);
 assert.throws(()=>validateBudgetPolicy({...input,methods:['actuals_re','actuals_re']}),/methods/);
 assert.throws(()=>validateBudgetPolicy({...input,effectiveFrom:'2026-02-30'}),/date/);
 assert.throws(()=>validateBudgetPolicy({...input,requireException:'false'}),/control/);
});
test('effective policy requires completed independent approval of the exact policy',()=>{
 const p=approved();
 const request={type:'corp.budget.policy',status:'approved',leId:'LE1',makerUid:'maker',decidedBy:'approver',payload:input};
 assert.equal(hasBudgetPolicyApproval(p,request),true);
 assert.equal(hasBudgetPolicyApproval(p,{...request,status:'pending'}),false);
 assert.equal(hasBudgetPolicyApproval(p,{...request,makerUid:'approver'}),false);
 assert.equal(hasBudgetPolicyApproval(p,{...request,leId:'LE2'}),false);
 assert.equal(hasBudgetPolicyApproval(p,{...request,payload:{...input,defaultMethod:'zero_based'}}),false);
});
test('policy inheritance uses nearest effective scope and retains prior versions before future activation',()=>{
 const le=approved(),site=approved({scopeId:'SITE1',effectiveFrom:'2027-01-01'});
 const later=approved({scopeId:'SITE1',effectiveFrom:'2027-04-01',version:2,defaultMethod:'zero_based'});
 const path=['CC1','SITE1','LE1'];
 assert.equal(resolveBudgetPolicy(path,[le,site,later],'2026-12-31')?.scopeId,'LE1');
 assert.equal(resolveBudgetPolicy(path,[le,site,later],'2027-02-01')?.version,1);
 assert.equal(resolveBudgetPolicy(path,[le,site,later],'2027-04-01')?.version,2);
 assert.equal(resolveBudgetPolicy(path,[le,site,later],'2026-11-01'),null);
 assert.equal(resolveBudgetPolicy(['LE2'],[le,site,later],'2027-05-01'),null);
 assert.throws(()=>resolveBudgetPolicy(path,[le],'2026-02-30'),/date/);
});

test('test-mode policy proof is explicitly marked, matches persisted approval history, and is never normal proof',()=>{
 const p=approved({testOverride:true});
 const r={type:'corp.budget.policy',status:'approved',leId:'LE1',makerUid:'approver',decidedBy:'approver',payload:input,history:[{by:'approver',at:p.approvedAt,testOverride:true,controls:['finance.approval.test_override']}]};
 assert.equal(hasBudgetPolicyApproval(p,r),false);
 assert.equal(hasBudgetPolicyApproval(p,r,true),true);
 assert.equal(hasBudgetPolicyApproval(p,{...r,history:[]},true),false);
 assert.equal(hasBudgetPolicyApproval({...p,testOverride:false},r,true),false);
});
