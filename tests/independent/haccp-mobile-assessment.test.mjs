import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const ui=readFileSync(new URL('../../src/org/HaccpMaturityAssessment.tsx',import.meta.url),'utf8');
const backend=readFileSync(new URL('../../backend/haccpAssessment.ts',import.meta.url),'utf8');
test('HACCP assessment is full screen: fixed header metrics, scrolling body only, fixed footer navigation',()=>{
 assert.match(ui,/fixed inset-0 z-\[70\] flex flex-col/);
 assert.match(ui,/<header className="shrink-0/);
 assert.match(ui,/min-h-0 flex-1 overflow-y-auto overscroll-contain/);
 assert.match(ui,/<footer className="shrink-0/);
 assert.match(ui,/safe-area-inset-bottom/);
 assert.match(ui,/<Metric label="Total"/);
 assert.match(ui,/<Metric label=\{'Cat '\+sectionId\}/);
 assert.match(ui,/<Metric label="Done"/);
 assert.match(ui,/<Metric label="Critical"/);
 assert.match(ui,/if\(run&&!editing\)return <Assessment/);
});
test('HACCP scoring is one tap: score or N/A saves in the background and advances; details are optional',()=>{
 assert.match(ui,/function tap\(c:Row,n:number\|'na'\)/);
 assert.match(ui,/advanceTimer\.current=window\.setTimeout\(\(\)=>nextOpen\(c\.criterion_id\),200\)/);
 assert.match(ui,/async function runQueue\(\)/);
 assert.match(ui,/Details <span className="font-normal text-muted">· optional/);
 assert.match(ui,/Math\.abs\(dx\)>Math\.abs\(dy\)\*1\.8/);
 assert.doesNotMatch(ui,/const ready=!!evidence\.trim\(\)/);
 // Live metrics mirror the backend rollup, including default criticality.
 assert.match(ui,/r\.critical!=='no'&&c\.critical_gate_candidate===true/);
 assert.match(backend,/r\.critical!=='no'&&c\.critical_gate_candidate===true/);
});
test('HACCP backend accepts a bare score, stays consistent, and keeps locks, audit and independent review',()=>{
 assert.match(backend,/evidence:optional\(input\.evidence,1000,'Evidence'\)/);
 assert.match(backend,/if\(compliance==='conforming'&&score<3\)compliance='nonconforming'/);
 assert.match(backend,/assertRevision\(d,c\.body\.revision\)/);
 assert.match(backend,/await event\(c,'save'/);
 assert.match(backend,/An independent reviewer must review this assessment/);
 assert.match(backend,/results:saved\.data\.results,revision:saved\.updateTime/);
 assert.match(backend,/return \{score,refreshRequired:true\}/);
 assert.match(backend,/criticalReason:previous\.criticalReason/);
 assert.match(ui,/saved\.results&&saved\.revision&&saved\.run/);
});
