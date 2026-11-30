import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');

test('shared MEMS dropdown stages choices and makes mobile confirmation visible',()=>{
 const ui=read('src/components/SearchableSelect.tsx');
 const sheet=read('src/components/SelectionSheet.tsx');
 assert.match(ui,/<SelectionSheet\b[^>]*onConfirm=\{choose\}/);
 assert.match(ui,/onChange\?\.\(\{\s*target:\s*\{\s*value:\s*v,\s*name,\s*id\s*\}/);
 assert.match(sheet,/onClick=\{\(\)\s*=>\s*setPending\(o\.value\)\}/);
 assert.match(sheet,/disabled=\{!staged\}\s+onClick=\{\(\)\s*=>\s*\{\s*if\(staged\)onConfirm\(staged\.value\);?\s*\}\}/);
 assert.match(sheet,/aria-label='Confirm selection'/);
 assert.match(sheet,/aria-label='Cancel selection'\s+onClick=\{onCancel\}/);
 assert.ok(sheet.includes('min-h-0 flex-1 overflow-y-auto'));
 assert.ok(sheet.includes('shrink-0 border-t border-line'));
 assert.ok(sheet.includes('env(safe-area-inset-bottom)'));
 assert.ok(sheet.includes('h-[min(88dvh,760px)]'));
});

test('all Production Planning and MRP selectors use the reusable confirmation template',()=>{
 const paths=[
  'src/org/ProductionFoundation.tsx','src/org/MfgSkuSetup.tsx',
  'src/org/PlnCostCenterSkuSetup.tsx','src/org/PlnCostCenterSetup.tsx',
  'src/org/PlnDemand.tsx','src/org/PlnFormDefaultsPanel.tsx',
  'src/org/PlnProcessRoutingEditor.tsx'
 ];
 for(const path of paths){
  const ui=read(path);
  assert.ok(ui.includes('<SelectField'),path+' must use MEMS SelectField');
  assert.doesNotMatch(ui,/<select\b/,path+' must not use native select');
 }
 const navigation=read(paths[0]);
 // Stage navigation is a menu (not a dropdown); every remaining selector still uses SelectField.
 assert.ok(navigation.includes("aria-haspopup='menu'") && navigation.includes("role='menuitem'"));
 const product=read(paths[1]);
 const rating=read(paths[2]);
 assert.ok(product.includes('primary-container-rating-output-type'));
 assert.ok(rating.includes('rated-output-type-'));
 assert.ok(product.includes('throughputOutputGroups()'));
 assert.ok(rating.includes('throughputOutputGroups()'));
});
