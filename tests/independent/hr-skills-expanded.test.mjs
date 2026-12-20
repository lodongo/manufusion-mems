import test from 'node:test';
import assert from 'node:assert/strict';
import { HR_SKILL_EXPANDED, HR_SKILL_EXPANDED_COUNTS, CATALOGUE_SKILL_PAIRS } from '../../backend/hrSkillsExpanded.ts';

test('universal replacement has at least 2000 codified selectable skills', () => {
  assert.ok(HR_SKILL_EXPANDED.length >= 2000);
  assert.equal(new Set(HR_SKILL_EXPANDED.map(x => x.code)).size, HR_SKILL_EXPANDED.length);
  assert.ok(HR_SKILL_EXPANDED.every(x => /^HR_(NSK|MSK)_\d{3}_\d{3}$/.test(x.code) && x.label && x.description && x.active));
});

test('substantive soft skills are in the reference catalogue', () => {
  const cats = new Set(HR_SKILL_EXPANDED.map(x => x.category));
  for(const name of ['Personal effectiveness','Interpersonal and relational','Leadership and management','Human resources']) assert.ok(cats.has(name),name);
  const soft = HR_SKILL_EXPANDED.filter(x => ['Personal effectiveness','Interpersonal and relational','Leadership and management'].includes(x.category));
  assert.ok(soft.length >= 500, `Expected at least 500 human and relational competencies, got ${soft.length}`);
});

test('all industries and skill hierarchy categories are present', () => {
  assert.ok(HR_SKILL_EXPANDED_COUNTS.categories >= 20);
  assert.ok(HR_SKILL_EXPANDED_COUNTS.subcategories >= 100);
  assert.ok(new Set(HR_SKILL_EXPANDED.map(x => x.subcategory)).size >= 100);
});

test('replacement cannot silently give legacy role skills a different meaning', () => {
  assert.ok(HR_SKILL_EXPANDED.every(x => x.code.startsWith('HR_NSK_')||x.code.startsWith('HR_MSK_')));
  assert.equal(HR_SKILL_EXPANDED.filter(x=>x.code.startsWith('HR_NSK_')).length,2600);
  assert.equal(HR_SKILL_EXPANDED.filter(x=>x.code.startsWith('HR_MSK_')).length,600);
  assert.ok(HR_SKILL_EXPANDED.every(x => !x.code.startsWith('HR_SK_')));
});

test('expanded technical topics retain stable identifiers and complete hierarchy',()=>{
 assert.equal(HR_SKILL_EXPANDED.length,3200);
 for(const code of ['HR_MSK_101_001','HR_MSK_106_001','HR_MSK_107_001','HR_MSK_110_001'])assert.ok(HR_SKILL_EXPANDED.some(s=>s.code===code&&s.category&&s.subcategory&&s.description));
});

test('all 28 legacy references preserve the trade and both stages, without assigning a neighbouring skill',async()=>{
 const {HR_SKILL_DEFAULTS}=await import('../../backend/hrSkillsDefaults.ts');
 const {reconcileLiveSkills}=await import('../../backend/assetPmMasterDefaults.ts');
 const live=HR_SKILL_EXPANDED;
 const subcategories={'Mechanical':'Mechanical engineering','Electrical':'Electrical power','Automation & Control':'Automation and controls','Civil & Structural':'Civil and structural','Chemical & Process':'Process and chemical','Manufacturing & Industrial':'Manufacturing and industrial','Building Trades':'Building trades','Safety & Social Care':'Safety and social care'};
 const aliases={'Industrial networks':'Industrial networking','Robotics':'Industrial robotics'};
 assert.equal(CATALOGUE_SKILL_PAIRS.size,28);
 for(const [legacy,pair] of CATALOGUE_SKILL_PAIRS){
  const old=HR_SKILL_DEFAULTS.find(x=>x.code===legacy);
  assert.ok(old);
  assert.deepEqual(reconcileLiveSkills([legacy],live),{codes:pair,unmapped:[]});
  const topic=aliases[old.label]||old.label;
  for(const [i,code] of pair.entries()){
   const entry=live.find(x=>x.code===code);
   assert.equal(entry.category,old.category);
   assert.equal(entry.subcategory,subcategories[old.subcategory]);
   assert.equal(entry.label,topic+(i?' — application and improvement':' — evaluation and diagnosis'));
  }
 }
 const key='HR_SK_001_015',pair=CATALOGUE_SKILL_PAIRS.get(key);
 for(const change of [{active:false},{selectable:false},{subcategory:'Other'},{label:'Shaft alignment'}]){
  const changed=live.map(x=>x.code===pair[0]?{...x,...change}:x);
  assert.deepEqual(reconcileLiveSkills([key],changed),{codes:[],unmapped:[key]});
 }
 assert.deepEqual(reconcileLiveSkills(['HR_SK_999_999'],live).unmapped,['HR_SK_999_999']);
 assert.ok(Buffer.byteLength(JSON.stringify(live))<850000);
});
