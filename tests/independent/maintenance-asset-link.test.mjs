import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveMaintenanceEquipmentAsset } from '../../backend/maintenanceAssetLink.ts';

const assets=[
  {id:'AST-000001',status:'active',workCenterId:'FILLER'},
  {id:'AST-000004',status:'active',workCenterId:'BLOWMOLDER'},
  {id:'AST-000005',status:'active',workCenterId:'PASTEURIZER'}
];
test('linked asset is resolved from the equipment, not other nearby assets',()=>{
 assert.equal(resolveMaintenanceEquipmentAsset('FILLER','AST-000001',assets),'AST-000001');
 assert.equal(resolveMaintenanceEquipmentAsset('FILLER','',assets),'AST-000001');
 assert.equal(resolveMaintenanceEquipmentAsset('BLOWMOLDER','AST-000004',assets),'AST-000004');
});
test('missing, disagreeing and duplicate mappings fail instead of offering unrelated assets',()=>{
 assert.throws(()=>resolveMaintenanceEquipmentAsset('UNKNOWN','',assets),/no linked asset/);
 assert.throws(()=>resolveMaintenanceEquipmentAsset('FILLER','AST-000004',assets),/links disagree/);
 assert.throws(()=>resolveMaintenanceEquipmentAsset('FILLER','AST-999999',assets),/missing/);
 assert.throws(()=>resolveMaintenanceEquipmentAsset('FILLER','AST-000001',[...assets,{id:'AST-000006',status:'active',workCenterId:'FILLER'}]),/Multiple assets/);
 assert.throws(()=>resolveMaintenanceEquipmentAsset('FILLER','AST-000001',[{id:'AST-000001',status:'disposed',workCenterId:'FILLER'}]),/not active/);
});
test('Guided Work Request asks simple questions, allows equipment fallback, and backend is authoritative',()=>{
 const ui=readFileSync(new URL('../../src/org/WorkRequests.tsx',import.meta.url),'utf8');
 const backend=readFileSync(new URL('../../backend/maintenance.ts',import.meta.url),'utf8');
 assert.match(ui,/Is this a breakdown\?/);
 assert.match(ui,/setCategoryCode\('MT01'\)/);
 assert.match(ui,/setCategoryCode\('MT03'\)/);
 assert.match(ui,/STEPS = \['Where is the issue\?', 'Describe the issue', 'How did you find it\?', 'What is affected\?', 'Add photos \(optional\)', 'Review and submit'\]/);
 assert.match(ui,/classificationVersion:4,maintenanceCategoryCode:categoryCode,priorityCode,/);
 assert.match(backend,/if\(b.classificationVersion===3\|\|b.classificationVersion===4\)/,'Keep existing v3 requests compatible with the required-priority v4 contract');
 assert.match(backend,/pick\(masterLists.priorities,str\(b.priorityCode\),'priority',b.classificationVersion===4\)/,'Require a controlled priority on new v4 requests');
 assert.doesNotMatch(ui,/setSubcategoryCode/);
 const picker=readFileSync(new URL('../../src/org/mntShared.tsx',import.meta.url),'utf8');
 assert.match(picker,/Assembly not listed or not sure\?/);
 assert.match(picker,/Raise against this equipment/);
 assert.match(backend,/classification=requestCategoryOnly/);
 assert.match(backend,/reviewRequestClassification\(str\(doc.data.maintenanceCategoryCode\)/);
 assert.match(ui,/AssemblyPicker allowEquipment/,'A request can be placed on the equipment when the assembly is not known');
 assert.match(backend,/assemblyContext\(ctx, str\(b.assemblyId\) \|\| str\(b.equipmentId\), opts.permission \|\| P.WR_create, true\)/);
 assert.doesNotMatch(ui,/Failure mode \(optional\)/,'The requester no longer chooses a failure mode');
 assert.match(ui,/MAX_IMPACTS = 5/);
 assert.match(ui,/useFullScreen\(!created\)/,'Raising a request runs full screen on phones');
 assert.doesNotMatch(ui,/\{step === 1 && place &&/);
 assert.match(ui,/setAssetTag\(p.defaultAssetTag\)/);
 assert.match(backend,/resolveMaintenanceEquipmentAsset/);
 assert.match(backend,/if\(assetTag&&assetTag!==mappedTag\)/);
});

test('Guided hierarchy uses selectable cards and one navigation path for Next and swipe',()=>{
 const ui=readFileSync(new URL('../../src/org/WorkRequests.tsx',import.meta.url),'utf8');
 const picker=readFileSync(new URL('../../src/org/mntShared.tsx',import.meta.url),'utf8');
 assert.match(picker,/aria-pressed=\{active\} onClick=\{\(\)=>setCandidate\(n.id\)\}/);
 assert.match(picker,/grid grid-cols-2 gap-2 sm:grid-cols-3/);
 assert.match(picker,/data-location-card-list/);
 assert.match(picker,/<footer className='shrink-0[^']*' data-equipment-fallback/);
 assert.match(picker,/if\(picked.level==='assembly'\)\{if\(picked.inScope\)onPick\(picked.id\);\}else moveTo\(picked.id\)/);
 assert.match(ui,/if\(step===0\)\{if\(!loadingPlace\)pickerNext.current\?\.\(\);return;\}/);
 assert.match(ui,/onNextReady=\{registerPickerNext\}/);
 assert.match(ui,/step===0\?'flex min-h-0 flex-1 flex-col gap-2 overflow-hidden/);
});

test('Combined finding and guided source and impact cards preserve required values and navigation',()=>{
 const ui=readFileSync(new URL('../../src/org/WorkRequests.tsx',import.meta.url),'utf8');
 const wizard=ui.slice(ui.indexOf('function NewRequest'),ui.indexOf('function ReviewBlock'));
 assert.match(wizard,/data-wr-finding[\s\S]*?id='wr-title'[\s\S]*?id='wr-desc'/);
 assert.match(wizard,/title.trim\(\).length < 3[\s\S]*?description.trim\(\).length < 10/);
 assert.match(wizard,/sourceActive\?sourceActive.items:lists.sources/);
 assert.match(wizard,/impactActive\?impactActive.items:lists.impacts/);
 assert.match(wizard,/if\(step===2&&!sourceActive\)\{setSourceGroup\(sourceGroupChoice\);return;\}/);
 assert.match(wizard,/if\(dx<0\)goNext\(\);else if\(dx>0\)goBack\(\)/);
 assert.match(wizard,/Choose another impact group/);
 assert.doesNotMatch(wizard,/MapPin|<GroupPicker|<ChoicePicker/);
});
