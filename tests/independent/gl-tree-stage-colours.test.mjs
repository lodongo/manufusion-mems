import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const css=read('src/index.css'),ui=read('src/org/FinOrgGl.tsx');
const lum=hex=>{const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4);return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];};
const ratio=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((m,n)=>n-m);return (x+0.05)/(y+0.05);};
const stages={};
for(const m of css.matchAll(/\.gl-stage-(\d) \{--gl-bg:(#[0-9a-f]{6});--gl-soft:(#[0-9a-f]{6});--gl-fg:(#[0-9a-f]{6});--gl-bar:(#[0-9a-f]{6});\}/g))stages[m[1]]={bg:m[2],soft:m[3],fg:m[4],bar:m[5]};

test('every hierarchy stage has its own light tint and edge colour',()=>{
 assert.deepEqual(Object.keys(stages).sort(),['0','1','2','3']);
 const values=Object.values(stages);
 for(const key of ['bg','soft','bar'])assert.equal(new Set(values.map(v=>v[key])).size,4,'distinct '+key);
});

test('each tint keeps readable text (WCAG AA, 4.5:1) on both the header and the body surface',()=>{
 for(const [stage,c] of Object.entries(stages)){
  assert.ok(ratio(c.fg,c.bg)>=4.5,'stage '+stage+' header '+ratio(c.fg,c.bg).toFixed(1));
  assert.ok(ratio(c.fg,c.soft)>=4.5,'stage '+stage+' body '+ratio(c.fg,c.soft).toFixed(1));
 }
});

test('stage colours are matched foreground and background pairs that tenant themes cannot remap',()=>{
 assert.match(css,/\.gl-head \{background-color:var\(--gl-bg\) !important;box-shadow:inset 4px 0 0 var\(--gl-bar\);\}/);
 assert.match(css,/\.gl-body \{background-color:var\(--gl-soft\) !important;border-left:4px solid var\(--gl-bar\);\}/);
 assert.match(css,/\.gl-body :is\(span,button,label,div,p\) \{color:var\(--gl-fg\) !important;\}/);
 assert.match(css,/\.gl-plus \{background-color:#fff !important;border-color:var\(--gl-bar\) !important;\}/);
});

test('the GL tree applies the stage of each level and still names the stage in words',()=>{
 assert.ok(ui.includes("className={'gl-stage-'+level+' w-full min-w-0 border-t border-line'}"));
 assert.ok(ui.includes("className='gl-head flex w-full min-w-0 items-center gap-1 rounded-lg'"));
 assert.ok(ui.includes("className='gl-body w-full min-w-0'"));
 assert.ok(ui.includes("className='gl-stage-0 gl-head flex items-center gap-2 rounded-xl pr-1'"),'All accounts row has its own stage');
 assert.ok(ui.includes("className='gl-plus ml-auto flex h-11 w-11"));
 assert.ok(ui.includes("level===1?'Category':level===2?'Subcategory':'Family'"),'colour is never the only cue');
 assert.ok(ui.includes('level={1}')&&ui.includes('level={2}')&&ui.includes('level={3}'));
});
