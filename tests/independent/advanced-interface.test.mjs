import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizePinnedColumns,orderPinnedColumns,activePinnedOffsets} from '../../src/shared/tableLayout.ts';
import {changeShownSelection,validateMultiSelection} from '../../src/lib/selectionPolicy.ts';
import {normalizeInterfacePreferences,INTERFACE_DEFAULTS,readInterfacePreferences} from '../../src/lib/interfacePreferences.ts';
const source=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('legacy pin and explicit empty pin list remain compatible',()=>{
 assert.deepEqual(normalizePinnedColumns(undefined,'name'),['name']);
 assert.deepEqual(normalizePinnedColumns([],'name'),[]);
 assert.deepEqual(normalizePinnedColumns(['a','a','bad key','b','c','d']),['a','b','c']);
 assert.deepEqual(orderPinnedColumns(['c','a','d','b'],['b','a','missing']),['b','a','c','d']);
});
test('measured sticky offsets respect mobile and half-workspace limits',()=>{
 const widths={a:150,b:160,c:120};
 assert.deepEqual({...activePinnedOffsets(['a','b','c'],widths,1000,false)},{a:0,b:150,c:310});
 assert.deepEqual({...activePinnedOffsets(['a','b','c'],widths,390,true)},{a:0});
 assert.deepEqual({...activePinnedOffsets(['a','b','c'],widths,760,false)},{a:0,b:150});
 assert.deepEqual({...activePinnedOffsets(['a','b'],widths,240,true)},{});
 assert.deepEqual({...activePinnedOffsets(['a','b'],{},1000,false)},{});
});
test('multi-select only adds eligible shown choices, and never adds unavailable new values',()=>{
 const shown=[{value:'a',label:'A',disabled:false},{value:'b',label:'B',disabled:true}];
 assert.deepEqual(changeShownSelection(['existing'],shown,true),['existing','a']);
 assert.deepEqual(changeShownSelection(['existing','a','b'],shown,false),['existing','b']);
 assert.deepEqual(validateMultiSelection(['old','a','a','b','missing'],['old'],shown),['old','a']);
 assert.deepEqual(validateMultiSelection([],['old'],shown),[]);
});
test('interface defaults preserve baseline and reject arbitrary preference values',()=>{
 assert.deepEqual(normalizeInterfacePreferences(null),INTERFACE_DEFAULTS);
 assert.deepEqual(normalizeInterfacePreferences({tableDensity:'compact',initialRows:120,tableTools:'compact'}),{tableDensity:'compact',initialRows:120,tableTools:'compact'});
 assert.deepEqual(normalizeInterfacePreferences({tableDensity:'tiny',initialRows:50000,tableTools:'wide',appearance:'other'}),INTERFACE_DEFAULTS);
 assert.deepEqual(readInterfacePreferences('public'),INTERFACE_DEFAULTS);
});
test('bulk selection is opt-in; adoption uses only permitted cost centres and existing save endpoint',()=>{
 const table=source('src/components/RichTable.tsx');
 assert.match(table,/selection\?: \{ keys: readonly string\[\]/);
 assert.match(table,/shownItems\.flatMap/);
 assert.match(table,/items\.slice\(renderWindow\.start,renderWindow\.end\)/);
 assert.match(table,/selection\.canSelect\(r\)/);
 assert.match(table,/if \(!allowExport \|\| !filtered\.length\) return/);
 const mfg=source('src/org/ManufacturingResources.tsx');
 assert.match(mfg,/allowExport=\{false\}/);
 assert.match(mfg,/canSelect:x=>x\.canConfigure/);
 assert.match(mfg,/if\(!target\?\.canConfigure\)/);
 assert.match(mfg,/\/api\/org\/pln\/resource\/save/);
 assert.match(source('src/org/StructurePage.tsx'),/<MultiSelectField/);
 assert.match(source('src/org/UserSetup.tsx'),/saveInterfacePreferences\(session\.user\.uid,next\)/);
});

test('freeze offsets reserve measured selection rail inside half-width budget',()=>{
 const widths={a:150,b:160,c:120};
 assert.deepEqual({...activePinnedOffsets(['a','b','c'],widths,1000,false,48)},{a:48,b:198,c:358});
 assert.deepEqual({...activePinnedOffsets(['a','b'],widths,390,true,48)},{});
 assert.deepEqual({...activePinnedOffsets(['a','b'],widths,420,true,48)},{a:48});
 assert.deepEqual({...activePinnedOffsets(['a'],widths,1000,false,NaN)},{});
});
