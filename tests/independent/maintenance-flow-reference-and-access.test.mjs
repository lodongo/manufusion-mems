import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
    EQUIPMENT_LEVEL,SUBCATEGORY_PENDING,assemblyText,assetText,categoryName,classificationText,equipmentText,locationPath,refText,subcategoryName,
} from '../../src/shared/maintenanceReference.ts';

const read=(path)=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');

test('one reference convention: "code · name" for a record and "›" for a hierarchy',()=>{
    assert.equal(refText('AST-0001','Drive motor'),'AST-0001 · Drive motor');
    assert.equal(refText('','Drive motor'),'Drive motor');
    assert.equal(refText('AST-0001',undefined),'AST-0001');
    assert.equal(refText(),'');
    const place={assetTag:'AST-0001',assetName:'Drive motor',unitCode:'EQ-12',unitName:'Conveyor 3',assemblyCode:'AS-4',assemblyName:'Gearbox'};
    assert.equal(assetText(place),'AST-0001 · Drive motor');
    assert.equal(equipmentText(place),'EQ-12 · Conveyor 3');
    assert.equal(assemblyText(place),'AS-4 · Gearbox');
    assert.equal(locationPath(place),'Conveyor 3 › Gearbox');
});

test('a request on the equipment alone always reads "Equipment level", never an empty or half-filled value',()=>{
    const place={unitCode:'EQ-12',unitName:'Conveyor 3'};
    assert.equal(assemblyText(place),EQUIPMENT_LEVEL);
    assert.equal(assemblyText({}),EQUIPMENT_LEVEL);
    assert.equal(locationPath(place),'Conveyor 3');
    assert.equal(assemblyText({assemblyCode:'AS-4'}),'AS-4');
});

test('maintenance classification shows names, never a raw subcategory code',()=>{
    assert.equal(categoryName('MT01'),'Breakdown Maintenance');
    assert.equal(subcategoryName('MT01.02'),'Partial Breakdown');
    assert.equal(subcategoryName('NOPE'),'');
    assert.equal(classificationText({maintenanceCategoryCode:'MT01',maintenanceSubcategoryCode:'MT01.02'}),'Breakdown Maintenance › Partial Breakdown');
    assert.equal(classificationText({maintenanceCategoryLabel:'Breakdown Maintenance',maintenanceSubcategoryLabel:'Partial Breakdown'}),'Breakdown Maintenance › Partial Breakdown');
    assert.equal(classificationText({maintenanceCategoryCode:'MT01'}),'Breakdown Maintenance › '+SUBCATEGORY_PENDING);
    assert.equal(classificationText({maintenanceCategoryCode:'MT01'},{pending:false}),'Breakdown Maintenance');
    assert.equal(classificationText(null),'');
    assert.doesNotMatch(classificationText({maintenanceCategoryCode:'MT01',maintenanceSubcategoryCode:'MT01.02'}),/MT\d\d/);
});

test('assessment options are not served to a signed-in employee with no maintenance permission',()=>{
    const api=read('backend/maintenance.ts');
    const start=api.indexOf("'POST /api/org/mnt/assessment/options'");
    const route=api.slice(start,start+1400);
    assert.match(route,/requireMnt\(ctx\);\s*\/\/[\s\S]*?if\(!Object\.values\(P\)\.some\(perm=>canAnywhere\(ctx,perm\)\)\)throw new HttpError\(403/);
    assert.ok(route.indexOf('canAnywhere')<route.indexOf('listDocs(`organizations/${ctx.orgId}/vendors`)'),'The permission check must run before any master data is read');
});

test('request, classification, work order and assessment share the reference helpers',()=>{
    const wr=read('src/org/WorkRequests.tsx'),wo=read('src/org/MntWorkOrder.tsx'),assess=read('src/org/MntTaskAssessment.tsx');
    for(const [name,source] of [['WorkRequests',wr],['MntWorkOrder',wo]])assert.match(source,/maintenanceReference/,name+' uses the shared reference rules');
    assert.match(wr,/<PlaceSummary place=\{place\} variant='line'\/>/,'The pinned request brief names the location');
    assert.match(wr,/<ClassificationLine value=\{r\}\/>/,'The pinned request brief names the classification');
    assert.match(wo,/<PlaceSummary place=\{placeOf\(wo\)\} variant="line"/,'The work order header uses the same location line');
    assert.match(assess,/subcategoryName\(activities\.data\?\.subcategoryCode\)/,'Suggested activities show the subcategory name');
    assert.doesNotMatch(assess,/Assembly: \{activities\.data\.assemblyName\} · \{activities\.data\.subcategoryCode\}/,'A raw code such as MT01.02 is never shown');
    assert.doesNotMatch(wr,/Equipment level \(no assembly selected\)|Not given: added at review|assembly not known/);
});

test('the request action bar keeps one primary action and moves the rest into a More menu',()=>{
    const wr=read('src/org/WorkRequests.tsx'),ref=read('src/org/MntReference.tsx');
    assert.match(wr,/data-wr-action-bar/);
    assert.match(wr,/const primaryAction = visibleButtons\.find/);
    assert.match(wr,/<ActionMenu actions=\{menuActions\}\/>/);
    assert.doesNotMatch(wr,/<div className='grid grid-cols-2 gap-2'>\s*\{visibleButtons\.map/,'Actions are no longer buried below the fold in the scroll area');
    assert.match(ref,/useModalLifecycle/,'The menu sheet traps focus and closes on Escape');
    assert.match(ref,/h-11 w-11/,'Touch targets stay at least 44px');
    assert.match(ref,/data-test-override/,'The development test override marker is kept on menu actions');
});

test('single-tab navigation is not drawn, and warnings use the repo warning surface rather than amber text',()=>{
    const wr=read('src/org/WorkRequests.tsx'),assess=read('src/org/MntTaskAssessment.tsx');
    assert.match(wr,/tabs\.length>1&&<nav aria-label='Work request menu'/);
    assert.doesNotMatch(wr,/bg-emerald-900\/50 text-emerald-200 ring-emerald-700/);
    assert.doesNotMatch(assess,/text-amber-(?:400|600)|bg-amber-400/);
    assert.match(assess,/<WarnChip>/);
    assert.match(read('src/org/MntReference.tsx'),/mems-warning/);
});

test('the task view header is one compact row plus the section picker, and Save & exit stays reachable',()=>{
    const assess=read('src/org/MntTaskAssessment.tsx'),nav=read('src/components/StepNav.tsx');
    assert.match(assess,/<StepNav compact label='Task sections'/);
    assert.match(assess,/const exitMenu:MenuAction\[\]/);
    assert.ok(assess.includes('Done — back to activities'));
    assert.match(nav,/compact\?: boolean/);
    assert.match(nav,/sm:hidden/,'The desktop grid and phone variants are both kept');
    assert.ok(assess.indexOf('{tasks.length>0&&suggested}')>assess.indexOf('{tasks.map((t,i)=>'),'The assessor\'s own activities come before suggestions once they exist');
});
