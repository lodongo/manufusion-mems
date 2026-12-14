import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {exactBowlMapping,immutableFmeaRows,FMEA_BOWL_TYPE} from './assetFmeaTransition';
import {FILLER_BOWL_FMEA_ACTIVITIES} from './assetFmeaFillerBowl';
test('engineering transition requires the verified filler class and exact bowl mapping',()=>{
 const asset={code:'PM-EXAMPLE',name:'Rotary beverage filler'},assembly={code:FMEA_BOWL_TYPE,name:'Central product bowl'},mapping={code:'MAP-EXAMPLE',assetClassCode:asset.code,assemblyTypeCode:assembly.code};
 assert.equal(exactBowlMapping(asset,assembly,mapping,asset.code,mapping.code),true);
 assert.equal(exactBowlMapping({...asset,name:'Centrifugal pump'},assembly,mapping,asset.code,mapping.code),false);
 assert.equal(exactBowlMapping(asset,{...assembly,name:'Other bowl'},mapping,asset.code,mapping.code),false);
 assert.equal(exactBowlMapping(asset,assembly,{...mapping,assetClassCode:'OTHER'},asset.code,mapping.code),false);
});
test('content revisions create new activity identities rather than overwrite historical references',()=>{
 const a=FILLER_BOWL_FMEA_ACTIVITIES[0],one=immutableFmeaRows([a],'PM-EXAMPLE','MAP-EXAMPLE')[0],two=immutableFmeaRows([{...a,name:a.name+' revised'}],'PM-EXAMPLE','MAP-EXAMPLE')[0];
 assert.notEqual(one.code,two.code);assert.equal(one.engineeringSourceCode,a.code);
 assert.equal(one.code,immutableFmeaRows([a],'PM-EXAMPLE','MAP-EXAMPLE')[0].code);
 assert.equal(one.executionAuthorized,false);
});
test('all new selection paths use the active mapping while history reads immutable published IDs',()=>{
 const catalogue=readFileSync('backend/assetCatalogueV3.ts','utf8'),transition=readFileSync('backend/assetFmeaTransition.ts','utf8'),site=readFileSync('backend/siteCatalogueActivity.ts','utf8');
 assert.ok(catalogue.includes('...await readActiveFmeaMapping(classCode,mappingCode,assemblyCode)'));
 assert.ok(catalogue.includes('...overlays[i]'));
 assert.ok(catalogue.includes('||await readPublishedFmeaActivity'));
 assert.ok(transition.includes("status:'paused'"));
 assert.ok(transition.includes("'/published/'+activityCode"));
 assert.ok(site.includes('...array(t.risks).map'));
 assert.ok(site.includes('controlsVerified:false'));
});
