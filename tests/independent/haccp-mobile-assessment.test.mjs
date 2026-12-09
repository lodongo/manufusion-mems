import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../../src/org/HaccpMaturityAssessment.tsx',import.meta.url),'utf8');
const backend=readFileSync(new URL('../../backend/haccpAssessment.ts',import.meta.url),'utf8');
test('HACCP mobile assessment has one focused card, slider, tap score and separate swipe zone',()=>{
 assert.match(ui,/function TouchCriterion\(/);
 assert.match(ui,/type="range" min=\{0\} max=\{5\} step=\{1\}/);
 assert.match(ui,/aria-label="Maturity score 0 to 5"/);
 assert.match(ui,/onTouchStart=/);
 assert.match(ui,/onTouchEnd=/);
 assert.match(ui,/Math\.abs\(dx\)>Math\.abs\(dy\)\*1\.6/);
 assert.match(ui,/Save & next →/);
 assert.match(ui,/sticky bottom-0/);
 assert.match(ui,/safe-area-inset-bottom/);
 assert.match(ui,/if\(run&&!editing\)return <Assessment/);
 assert.doesNotMatch(ui,/function CriterionEditor\(/);
});
test('HACCP swiping is navigation only, unsaved input requires confirmation, and completed scoring requires evidence',()=>{
 assert.match(ui,/onSwipe=\{d=>void move\(d\)\}/);
 assert.match(ui,/async function move\(direction:number\)\{if\(!await allowLeave\(\)\)return/);
 assert.match(ui,/appConfirm\('You have unsaved changes/);
 assert.match(ui,/setDraftEpoch\(n=>n\+1\)/);
 assert.match(ui,/const ready=!!evidence\.trim\(\)/);
 assert.match(ui,/disabled=\{busy\|\|!ready\}/);
 assert.match(backend,/if\(mandatory==='yes'&&compliance==='conforming'&&score<3\)/);
 assert.match(backend,/N\/A justification/);
});
test('HACCP save response can refresh results without downloading rubric again and prior risk context carries forward',()=>{
 assert.match(backend,/results:saved\.data\.results,revision:saved\.updateTime/);
 assert.match(backend,/return \{score,refreshRequired:true\}/);
 assert.match(backend,/criticalReason:previous\.criticalReason/);
 assert.match(ui,/saved\.results&&saved\.revision&&saved\.run/);
 assert.match(ui,/const nextQueue=matches\(updated\)/);
});
