import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {resolveOrgGl,validateOrgGl,type GlRow,type GlSelection} from './orgGlBaseline';
const a:GlRow={code:'A',name:'A',classCode:'C',className:'C',categoryCode:'CAT',categoryName:'Category',groupCode:'G',groupName:'Group',postable:true};
const master=[a,{...a,code:'B',postable:false}];
const initial:GlSelection={excluded:[],locals:[],budget:[]};
test('default is 100 percent adopted, budget selection explicit',()=>{assert.equal(resolveOrgGl(master,initial).filter(a=>a.active).length,2);assert.equal(resolveOrgGl(master,initial).filter(a=>a.budgetable).length,0)});
test('budget selection is subset of adopted posting accounts',()=>{assert.throws(()=>validateOrgGl(master,{...initial,excluded:['A'],budget:['A']},initial,new Set()),/adopted/);assert.throws(()=>validateOrgGl(master,{...initial,budget:['B']},initial,new Set()),/postable/);assert.deepEqual(validateOrgGl(master,{...initial,excluded:['A']},initial,new Set(['A'])).excluded,['A'])});
test('local account identity retained when retired',()=>{const l={code:'LOCAL-1',name:'Specific',templateCode:'A',active:true};const s=validateOrgGl(master,{...initial,locals:[l],budget:[l.code]},initial,new Set());assert.equal(resolveOrgGl(master,s).find(a=>a.code===l.code)?.budgetable,true);assert.throws(()=>validateOrgGl(master,initial,s,new Set()),/Retain/);const r=validateOrgGl(master,{...s,locals:[{...l,active:false}],budget:[]},s,new Set());assert.equal(resolveOrgGl(master,r).find(a=>a.code===l.code)?.active,false)});

import {customHierarchyCode,type GlHierarchy} from './orgGlBaseline';
test('custom hierarchy persists separately from the reference and cannot move existing accounts',()=>{
 const h:GlHierarchy={classCode:'C',className:'C',categoryCode:'CAT',categoryName:'Category',groupCode:customHierarchyCode('Local transport'),groupName:'Local transport'};
 const l={code:'LOCAL-TRANSPORT',name:'Local transport charge',templateCode:'A',active:true,hierarchy:h};
 const s=validateOrgGl(master,{...initial,locals:[l]},initial);
 assert.equal(resolveOrgGl(master,s).find(a=>a.code===l.code)?.groupName,'Local transport');
 assert.throws(()=>validateOrgGl(master,{...s,locals:[{...l,hierarchy:{...h,groupName:'Changed'}}]},s),/identity/);
 assert.throws(()=>validateOrgGl(master,{...initial,locals:[{...l,hierarchy:{...h,categoryName:'Fake'}}]},initial),/different name/);
 const other={...a,code:'D',classCode:'D',className:'Other'};
 assert.throws(()=>validateOrgGl([...master,other],{...initial,locals:[{...l,templateCode:'D'}]},initial),/financial category/);
});
