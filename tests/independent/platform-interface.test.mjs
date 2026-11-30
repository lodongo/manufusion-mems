import {test} from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {readFileSync} from 'node:fs';
import {sortByCachedKeys,sortTableRows,tableRenderWindow} from '../../src/lib/tablePerformance.ts';
import {normalizeInterfacePreferences,INTERFACE_DEFAULTS} from '../../src/shared/interfaceDefaults.ts';
import {readInterfacePreferences} from '../../src/lib/interfacePreferences.ts';

test('legacy clients and missing personal overrides inherit current platform defaults',()=>{
 const platform={tableDensity:'compact',initialRows:120,tableTools:'compact'};
 assert.deepEqual(normalizeInterfacePreferences(null,platform),platform);
 assert.deepEqual(normalizeInterfacePreferences({initialRows:30},platform),{...platform,initialRows:30});
 assert.deepEqual(normalizeInterfacePreferences({initialRows:9000,tableDensity:'invalid'},platform),platform);
 assert.deepEqual(normalizeInterfacePreferences(INTERFACE_DEFAULTS,platform),INTERFACE_DEFAULTS);
 assert.deepEqual(readInterfacePreferences('public',platform),platform);
});
test('multi-sort preserves order, ties, original references and source rows',()=>{
 const input=[{id:1,a:'B',b:3},{id:2,a:'A',b:1},{id:3,a:'A',b:7},{id:4,a:'A',b:7}];
 const out=sortByCachedKeys(input,[{read:r=>r.a,direction:1},{read:r=>r.b,direction:-1}]);
 assert.deepEqual(out.map(r=>r.id),[3,4,2,1]);
 assert.deepEqual(input.map(r=>r.id),[1,2,3,4]);
 assert.equal(out[0],input[2]);
});
for(const count of [1000,10000,50000]){
 test('synthetic sort parity and bounded key extraction: '+count+' rows',t=>{
  const rows=Array.from({length:count},(_,i)=>({id:i,a:(i*7919)%997,b:(i*37)%101}));
  let oldReads=0,newReads=0;
  const start=performance.now();
  const expected=[...rows].sort((x,y)=>{oldReads+=2;const a=x.a-y.a;if(a)return a;oldReads+=2;return y.b-x.b;});
  const oldMs=performance.now()-start;
  const nextStart=performance.now();
  const actual=sortByCachedKeys(rows,[{read:r=>{newReads++;return r.a;},direction:1},{read:r=>{newReads++;return r.b;},direction:-1}]);
  const newMs=performance.now()-nextStart;
  assert.deepEqual(actual.map(r=>r.id),expected.map(r=>r.id));
  assert.equal(newReads,count*2);
  assert.ok(newReads<oldReads);
  t.diagnostic(JSON.stringify({rows:count,oldReads,newReads,oldMs:Math.round(oldMs*100)/100,newMs:Math.round(newMs*100)/100}));
 });
}
test('platform settings use existing authorized save, and personal settings use account key',()=>{
 const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
 const backend=read('backend/index.ts');
 assert.match(backend,/staff\('admin.site.save', 'write'/);
 assert.match(backend,/validateSite\(ctx.body.config, existing.interfaceDefaults\)/);
 assert.match(backend,/normalizeInterfacePreferences\(c.interfaceDefaults,existingDefaults\)/);
 assert.match(read('src/App.tsx'),/<InterfaceDefaultsContext.Provider/);
 assert.match(read('src/admin/SiteSetupPage.tsx'),/Interface & Design System/);
 assert.match(read('src/org/UserSetup.tsx'),/Use inherited defaults/);
 assert.match(read('src/lib/interfacePreferences.ts'),/mems.interface.preferences.v1.'\+uid/);
});

test('organization override is inherited by the current session; settings-only action cannot rewrite branding',()=>{
 const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
 const platform={tableDensity:'compact',initialRows:120,tableTools:'auto'};
 const organization=normalizeInterfacePreferences({tableDensity:'standard',initialRows:30,tableTools:'compact'},platform);
 assert.deepEqual(organization,{tableDensity:'standard',initialRows:30,tableTools:'compact'});
 assert.deepEqual(normalizeInterfacePreferences(null,platform),platform);
 const backend=read('backend/branding.ts');
 const start=backend.indexOf('if(ctx.body.interfaceDefaultsOnly===true)');
 const end=backend.indexOf('const value = readBranding',start);
 assert.ok(start>0&&end>start);
 const settings=backend.slice(start,end);
 assert.match(backend,/orgRoute\('org.branding.save', 'ADM.settings'/);
 assert.match(settings,/updateFields\(`organizations\/\$\{ctx.orgId\}`,\{interfaceDefaults\}\)/);
 assert.doesNotMatch(settings,/branding:|buildTheme\(/);
 assert.match(settings,/org.interface_defaults.update/);
 assert.match(read('backend/index.ts'),/interfaceDefaults: isObj\(org.data.interfaceDefaults\)/);
 assert.match(read('src/App.tsx'),/normalizeInterfacePreferences\(session\?\.organization\?\.interfaceDefaults,normalizeInterfacePreferences\(site.config.interfaceDefaults\)\)/);
});

test('adaptive sorting keeps cheap paths direct and caches expensive keys only at scale',()=>{
 const rows=Array.from({length:2000},(_,i)=>({i,value:(i*37)%113}));
 let reads=0;
 const direct=sortTableRows(rows,[{read:r=>{reads++;return r.value;},direction:1}]);
 assert.ok(reads>rows.length);
 reads=0;
 const expensive=sortTableRows(rows,[{read:r=>{reads++;return r.value;},direction:1,expensive:true}]);
 assert.equal(reads,rows.length);
 assert.deepEqual(expensive,direct);
});

test('large ungrouped lists keep only the configured page in the DOM',()=>{
 for(const count of [2000,10000,50000]){
  for(const batch of [30,60,120]){
   const first=tableRenderWindow(count,false,batch,50000,0);
   assert.equal(first.paged,true);assert.equal(first.start,0);assert.equal(first.end,batch);
   const last=tableRenderWindow(count,false,batch,50000,999999);
   assert.equal(last.end,count);assert.ok(last.end-last.start<=batch);
   assert.equal(last.page,last.pages-1);
  }
 }
 assert.deepEqual(tableRenderWindow(1999,false,60,180,0),{paged:false,pages:1,page:0,start:0,end:180});
 assert.equal(tableRenderWindow(50000,true,60,180,200).end,180,'group hierarchy stays intact');
});
