import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import { parseMaturityCatalog } from '../../backend/maturityCore.ts';
import { bindingFor, measuredLevel } from './maturityAssess.ts';
import { stagesOf } from './maturityStages.ts';

test('Teamwork gate cannot be relaxed and an open critical action blocks the next stage', () => {
 const p={code:'MAT-PRG-TEA',stages:[{code:'A',name:'A'},{code:'B',name:'B'}],themes:[{code:'t',name:'T'}],criteria:[{code:'critical',themeCode:'t',stage:'A',critical:true},{code:'next',themeCode:'t',stage:'B'}]};
 const relaxed={on:false,program:20,theme:20};
 assert.equal(stagesOf(p,relaxed,[],()=>3)[1].open,false,'the 85% minimum cannot be disabled');
 assert.equal(stagesOf(p,relaxed,[],()=>5,new Set(['critical']))[1].open,false,'an unverified critical action blocks advancement');
 assert.equal(stagesOf(p,relaxed,[],()=>5,new Set())[1].open,true,'closing the action permits advancement once scores qualify');
 assert.equal(stagesOf(p,relaxed,[],()=>5,new Set(['unrelated']))[1].open,true,'an unrelated action is not a critical blocker');
});

test('Teamwork preserves handover identity without measuring it as generic task time', () => {
 const root=parseMaturityCatalog(readFileSync(new URL('../../backend/maturityCatalog.json',import.meta.url),'utf8'));
 const p=root.programs.find(x=>x.code==='MAT-PRG-TEA')!,old=p.criteria.find(x=>x.code==='MAT-CRI-TEA-03-001')!;
 assert.equal(old.title,'Teams exchange essential handover information');
 assert.equal(old.themeCode,'MAT-THM-TEA-03'); assert.equal(old.stage,'EMBED');
 assert.equal(bindingFor({}, {}, old.code),null,'ordinary task turnaround is not a shift-handover measure');
 const action=bindingFor({}, {}, 'MAT-CRI-TEA-08-546')!;
 assert.equal(action.metric,'action_on_time'); assert.equal(measuredLevel(action,null),null);
 assert.deepEqual([60,75,85,95].map(n=>measuredLevel(action,n)),[2,3,4,5]);
 for(const c of p.criteria){assert.ok(c.test&&c.guide?.sources?.length&&c.checklist?.length&&c.references.length,c.code);for(const photo of c.guide?.photos??[])assert.ok(existsSync(new URL('../../public/maturity/'+photo.file,import.meta.url)),photo.file);}
});
