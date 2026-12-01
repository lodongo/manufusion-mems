import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {isCompactWorkspace,availableWorkspaceHeight} from '../../src/components/useWorkspaceLayout.ts';
import {Screen} from '../../src/components/screen.tsx';
import SubmoduleHeader from '../../src/components/SubmoduleHeader.tsx';
const source=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('workspace width controls compact toolbar at phone, tablet and constrained desktop sizes',()=>{
    for(const width of [360,390,640,759])assert.equal(isCompactWorkspace(width),true);
    for(const width of [760,768,1280,1440])assert.equal(isCompactWorkspace(width),false);
    assert.equal(isCompactWorkspace(650),true,'desktop with a rail can still be compact');
    assert.equal(isCompactWorkspace(NaN),true);
});
test('workspace height accounts for shell offset and bounds small landscape viewports',()=>{
    assert.equal(availableWorkspaceHeight(800,100,16),684);
    assert.equal(availableWorkspaceHeight(800,180,16),604);
    assert.equal(availableWorkspaceHeight(360,180,16),240);
    assert.equal(availableWorkspaceHeight(800,-20,16),784);
});
test('shared screen retains accessible heading, actions, content and bounded body',()=>{
    const html=renderToStaticMarkup(createElement(Screen,{title:'GL accounts',actions:createElement('button',{type:'button'},'Refresh'),children:'Existing records'}));
    for(const item of ['GL accounts','Refresh','Existing records','min-w-0','overflow-auto'])assert.ok(html.includes(item),item);
});
test('submodule with no authorized menu items does not show a menu trigger',()=>{
    const html=renderToStaticMarkup(createElement(SubmoduleHeader,{title:'Register',items:[],onSelect:()=>{}}));
    assert.ok(html.includes('Register'));assert.doesNotMatch(html,/<button/);
});
test('guardrails: shared confirmation lifecycle and existing consequential action checks remain in place',()=>{
    const screen=source('src/components/screen.tsx');
    assert.match(screen,/useModalLifecycle\(open&&!!options/);
    assert.match(screen,/reasonOk && phraseOk && tickOk && !busy/);
    assert.match(screen,/onConfirm\(reason\.trim\(\)\)/);
    const table=source('src/components/RichTable.tsx');
    assert.match(table,/useCompactWorkspace\(frame,COMPACT_WORKSPACE_WIDTH\)/);
    assert.match(source('src/lib/interfacePreferences.ts'),/COMPACT_WORKSPACE_WIDTH=760/);
    assert.match(table,/useModalLifecycle\(mobileToolsOpen/);
    assert.match(table,/if \(!allowExport \|\| !filtered\.length\) return/);
    assert.match(table,/onPointerCancel=\{\(\)=>endResize\(false\)\}/);
    assert.match(source('src/org/HrShell.tsx'),/allowExport=\{false\}/);
    assert.match(source('src/org/ProductionFoundation.tsx'),/if\(tab\)changeTab\(tab\.key\)/);
});

test('visible layout adoption retains stable table ids, authorized row routes and restricted exports',()=>{
 const table=source('src/components/RichTable.tsx');
 assert.match(table,/mobileRecordFields\?: readonly string\[\]/);
 assert.match(table,/narrow&&!preferTable&&!.+groupBy.+&&!selection/);
 assert.match(table,/visible\.find\(col=>col.key===k\)/);
 assert.match(table,/shownItems\.flatMap\(it=>it.kind==='row'/);
 assert.match(table,/onClick=\{\(\)=>onRowClick\(r\)\}/);
 assert.match(table,/Switch to full table/);
 assert.match(table,/Filtered totals/);
 for(const p of ['InventoryOnHand','WorkRequests','WorkOrders','PurchaseOrders','FinGl','AssetRegister','HrShell','ProcurementDashboard'])assert.match(source('src/org/'+p+'.tsx'),/mobileRecordFields=\{/);
 const inventory=source('src/org/InventoryOnHand.tsx');
 assert.match(inventory,/id='inv.onhand'/);
 assert.match(inventory,/onRowClick=\{setDetail\}/);
 const hr=source('src/org/HrShell.tsx');
 assert.match(hr,/id="hr-employees-v3".*allowExport=\{false\}/);
 const orders=source('src/org/PurchaseOrders.tsx');
 assert.match(orders,/options.data\?\.can.journals&&<button/);
 assert.match(orders,/options.data\?\.can.settings&&<button/);
 assert.match(orders,/options.data\?\.can.manage\?<Button/);
 assert.match(source('src/org/FinGl.tsx'),/<Frame compactNav title='GL Accounts'/);
 assert.match(source('src/org/WorkRequests.tsx'),/can.WR_review \|\| can.WR_close/);
});
