import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { procurementStandardCost } from '../../backend/inventoryValuation.ts';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('Inventory on hand: no header or toolbar, search and ONE menu button, table fills the screen', () => {
    const screen = read('src/org/InventoryOnHand.tsx');
    assert.doesNotMatch(screen, /<Screen\b|SelectField|eyebrow=|toolbar=/, 'the stacked title, subtitle, refresh and warehouse select are gone');
    assert.match(screen, /h-\[calc\(100dvh-7rem\)\]/, 'one full-height frame; the page itself never scrolls');
    assert.match(screen, /height='h-full'/, 'the table takes all of the frame');
    assert.match(screen, /menuTop=\{\(close\) =>/, 'screen choices live in the table menu');
    assert.match(screen, /role='radiogroup' aria-label='Warehouse'/, 'warehouse choice is in the menu');
    assert.match(screen, /warehouses\.length > 1 &&/, 'the warehouse choice appears only when there is more than one warehouse');
    assert.match(screen, /with stock ledger/, 'the status counts moved into the menu');
    assert.match(screen, /<span className='flex-1'>Refresh<\/span>/, 'refresh is in the menu');
    assert.match(screen, /Try again/, 'a failed load can still be retried');
    assert.match(screen, /id='inv\.onhand'/, 'saved table views keep working');
});

test('RichTable: menuTop puts screen choices and every table tool behind one menu button', () => {
    const table = read('src/components/RichTable.tsx');
    assert.match(table, /menuTop\?: \(close: \(\) => ReactNode\)|menuTop\?: \(close: \(\) => void\) => ReactNode/);
    assert.match(table, /const unified = !!menuTop;/);
    assert.match(table, /\{!hideMenuButton && \(compact\|\|unified\) && \(/, 'the unified menu is available regardless of workspace width unless an external trigger is supplied');
    assert.match(table, /\{!unified && !compact && <div className='flex shrink-0 items-center gap-1'>/, 'desktop inline tools are shown only for non-unified, non-compact workspaces');
    assert.match(table, /\{!unified && !compact && !mobileToolsOpen && <div[^>]+>\{panelContent\}<\/div>\}/);
    assert.match(table, /menuTop\(\(\) => closeMobile\(false\)\)/, 'choosing something can close the menu');
    // Tables that do not pass menuTop keep the earlier behaviour.
    assert.match(table, /const compact\s*=/, 'responsive behavior is determined by workspace compactness');
    assert.match(table, /Export Excel/);
    assert.match(table, /track\('export', 'table\.export'/, 'Excel download is still audited');
});

test('material photos: the tap opens the camera or gallery, and a failure is shown next to the buttons', () => {
    const ui = read('src/org/MaterialOverview.tsx');
    assert.doesNotMatch(ui, /camera\.current|gallery\.current|\.click\(\)/, 'no script click on hidden inputs (ignored by some phone web views)');
    assert.match(ui, /<label aria-label=\{label\}/, 'the file input sits inside its label');
    assert.match(ui, /accept='image\/\*' capture='environment'/, 'camera capture');
    assert.match(ui, /accept='image\/\*' multiple/, 'gallery allows several photos');
    assert.match(ui, /e\.target\.value = '';/, 'the same photo can be chosen again');
    assert.match(ui, /Array\.from\(e\.target\.files \?\? \[\]\)/, 'files are copied before the input is cleared');
    assert.match(ui, /Saving photo \$\{n \+ 1\} of \$\{list\.length\}/, 'progress is shown');
    assert.match(ui, /cannot be shown yet/, 'a saved photo without a viewable link is reported, not hidden');
    const progressAt = ui.indexOf('{(progress || error) && (');
    const identityAt = ui.indexOf("className='min-w-0 space-y-2 p-4'");
    assert.ok(progressAt > 0 && progressAt < identityAt, 'status and errors sit directly under the photos, not at the bottom of the identity card');
    assert.equal((ui.match(/<Alert tone='error'>\{error\}<\/Alert>/g) || []).length, 1, 'one error display');
    assert.match(ui, /props\.canPhoto/, 'only people with the inventory edit right see the buttons');
});

test('Android wrapper: Take photo starts the camera app through a private FileProvider, no permissions added', () => {
    const java = read('android-dev-wrapper/app/src/main/java/com/manufusion/mems/devclient/MainActivity.java');
    assert.match(java, /fileChooserParams\.isCaptureEnabled\(\)/, 'the HTML capture request is honoured');
    assert.match(java, /MediaStore\.ACTION_IMAGE_CAPTURE/);
    assert.match(java, /FileProvider\.getUriForFile\(this, getPackageName\(\) \+ "\.captures", file\)/);
    assert.match(java, /fileChooserParams\.createIntent\(\)/, 'the gallery still uses the document picker');
    assert.match(java, /cameraFile\.length\(\) > 0/, 'a cancelled camera is not reported as a photo');
    assert.match(java, /purgeCaptures\(0\)/, 'captured photos are removed when the app closes');
    assert.match(java, /finishChooser\(null\)/, 'an earlier waiting request is always completed');
    const manifest = read('android-dev-wrapper/app/src/main/AndroidManifest.xml');
    assert.doesNotMatch(manifest, /<uses-permission android:name="android\.permission\.(CAMERA|READ_EXTERNAL_STORAGE|WRITE_EXTERNAL_STORAGE|READ_MEDIA)/, 'no camera or storage permission is declared');
    assert.match(manifest, /android:authorities="\$\{applicationId\}\.captures"/);
    assert.match(manifest, /android:exported="false"/, 'the file provider is private');
    assert.match(manifest, /android:grantUriPermissions="true"/);
    assert.match(read('android-dev-wrapper/app/src/main/res/xml/file_paths.xml'), /<cache-path name="captures" path="captures\/" \/>/, 'only the capture folder is shared');
    assert.match(read('android-dev-wrapper/app/build.gradle.kts'), /androidx\.core:core:/);
});

test('inventory on hand uses reconciled journal balances, calculates net available and assigns actionable stock colours',()=>{
    const backend=read('backend/procurement.ts');
    const endpoint=backend.slice(
        backend.indexOf('async function inventoryOnHandSnapshot('),
        backend.indexOf('export const procurementRoutes ='));
    const ui=read('src/org/InventoryOnHand.tsx');
    for(const field of ['material_journal','inventory_material_info','procurement_material_info','warehouse_bin_occupancy'])
        assert.ok(endpoint.includes(field), 'on-hand must load '+field);
    assert.ok(endpoint.includes("str(d.status)!=='posted'||d.reconciled!==true"),'do not show incomplete journal balances');
    assert.ok(endpoint.includes('stock.physical-stock.reserved-stock.quarantined-'),'available stock must exclude all blocked buckets');
    assert.ok(endpoint.includes("emptyBin?'Empty bin'"),'empty assigned bin status');
    assert.ok(endpoint.includes("physical>max?'Overstock'"),'overstock threshold');
    assert.ok(endpoint.includes("net<min?'Understock'"),'understock threshold');
    assert.ok(endpoint.includes('unitPricePerStockUnit(unitPrice,priceUom,stockUom,configuredUnits)'),'normalize purchase-price units using PRC UoM master');
    assert.ok(endpoint.includes('procurementStandardCost(purchase,stockUom,localCurrency,rates,configuredUnits)'),'use the shared procurement standard cost with configured UoM and local legal-entity currency');
    assert.ok(endpoint.includes('net*unitCostLocal'),'net stock value uses the normalized local cost');
    assert.ok(endpoint.includes('legal_entities'),'legal entity local currency is respected');
    assert.ok(endpoint.includes('valuationReason'),'unsafe valuation has a diagnostic instead of zero');
    assert.ok(endpoint.includes('const level=inventoryNumericField;'),'read saved numeric prices and stock limits rather than treating all numbers as blank');
    assert.ok(!endpoint.includes("str(value).trim()===''"),'never use string-only core.str() for numeric field blank detection');
    assert.ok(ui.includes("Net stock value currency"),'currency selector is available from inventory table menu');
    assert.ok(ui.includes('mixedLocal'),'do not sum unlike local currencies');
    assert.ok(ui.includes("label: 'Net available'"));
    assert.ok(ui.includes("label: selectedCurrency ?"),'net stock value header identifies chosen display currency');
    assert.ok(ui.includes("label: 'Physical on hand'"));
    assert.ok(ui.includes('bg-red-100'));
    assert.ok(ui.includes('bg-yellow-100'));
    assert.ok(ui.includes('bg-orange-100'));
    assert.ok(!endpoint.includes('quantityOnHand:0,stockLedgerAvailable:false'),'placeholder must be gone');
});

test('shared procurement standard cost normalizes UoM and currency, and never invents a missing conversion',()=>{
    const purchase={unitPrice:50000,purchaseUom:'UOM-01-003',priceCurrency:'USD'};
    const units=[{code:'UOM-01-003',label:'Metric tonne',active:true},{code:'UOM-01-002',label:'Kilogram',active:true}];
    const rates={USD:1,KES:130};
    assert.equal(procurementStandardCost(purchase,'UOM-01-002','KES',rates,units),6500);
    assert.equal(1600*procurementStandardCost(purchase,'UOM-01-002','KES',rates,units),10400000);
    assert.equal(procurementStandardCost(purchase,'UOM-01-002','KES',{},units),null);
    assert.equal(procurementStandardCost(purchase,'UOM-01-002','KES',rates,[{...units[0],active:false},units[1]]),null);
    assert.equal(procurementStandardCost({unitPrice:52350,purchaseUom:'Each',priceCurrency:'KES'},'Each','KES',{}),52350);
    assert.equal(procurementStandardCost(undefined,'Each','KES',rates),null);
});
