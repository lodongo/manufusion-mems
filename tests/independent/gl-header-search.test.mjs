import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const kit=read('src/org/finKit.tsx'),gl=read('src/org/FinGl.tsx'),org=read('src/org/FinOrgGl.tsx');

test('GL Accounts no longer shows the version / count summary card',()=>{
 for(const gone of ["Version {d.version","explicitly budgetable","adopted</span>","'1. MEMS GL adoption':tab==='local'"])assert.ok(!org.includes(gone),'removed: '+gone);
 assert.ok(!org.includes("<Card title={tab==='adoption'"),'no summary card above the tree');
});

test('actionable notices survive the card removal and only take space when present',()=>{
 assert.ok(org.includes('Legacy GL issues'));
 assert.ok(org.includes('Clean detected legacy GL issues'),'legacy clean-up action still reachable');
 assert.ok(org.includes('Organization-wide Finance management permission is required to edit.'));
 assert.ok(org.includes('{msg&&<Alert tone=\'info\'>{msg}</Alert>}'),'save / submit confirmation still shown');
 assert.ok(org.includes("tab==='budget'&&!s.budget.length"),'budget inheritance note is shown on the budget tab only');
 assert.ok(org.includes("(msg||(tab==='adoption'&&!!d.legacyIssues?.length)||!d.canEdit||(tab==='budget'&&!s.budget.length))&&"),'empty notice area renders nothing');
});

test('search is an icon beside the title in the fixed header, not a box inside the list card',()=>{
 assert.ok(!org.includes("aria-label='Search GL accounts'"),'no in-card search box');
 assert.ok(org.includes("export default function FinOrgGl({tab,query=''}:{tab:Tab;query?:string})"));
 assert.ok(org.includes('const q=direct||query,matches='),'the list filters by the direct finder or the header query');
 assert.ok(kit.includes('export type FrameSearch'));
 assert.ok(kit.includes("import { AlertTriangle, ArrowLeft, Info, PanelLeft, Search, ShieldCheck, X } from 'lucide-react';"));
 const header=kit.slice(kit.indexOf('<header'),kit.indexOf('</header>'));
 assert.ok(header.indexOf('<h1')<header.indexOf('<Search '),'icon follows the title text');
 assert.ok(header.includes("h-11 w-11 shrink-0"),'44px touch target');
 assert.ok(header.includes("aria-expanded={searching}"));
 assert.ok(header.includes("type='search'")&&header.includes('maxLength={80}')&&header.includes("autoComplete='off'"));
 assert.ok(header.includes("aria-label='Clear search'"));
});

test('a filter is never hidden: the row shows while a query exists and closing clears it',()=>{
 assert.ok(kit.includes("const searching = !!search && (searchOpen || search.value !== '');"));
 assert.ok(kit.includes("search?.onChange('');"),'closing clears the query');
 assert.ok(kit.includes("if (e.key === 'Escape') closeSearch();"));
});

test('only the GL tree tabs get the header search; cost center tab keeps its own screen',()=>{
 assert.ok(gl.includes("search={t==='cost_centers'?undefined:{value:glQuery,onChange:setGlQuery,label:'Search GL accounts',placeholder:'Search code, name or category'}}"));
 assert.ok(gl.includes("<FinOrgGl tab={t==='browse'?'adoption':t} query={glQuery}/>"));
 assert.ok(gl.includes("const [glQuery, setGlQuery] = useState('');"));
});
