import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {laterClosedPeriods,reopensClosedPeriod} from '../../backend/calendarPeriodSelection.ts';
import {memoized,newRequestMemo} from '../../backend/requestMemo.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');

const year=(fy,statuses)=>({fy,label:'FY '+fy,periods:statuses.map((status,i)=>({no:i+1,name:'P'+String(i+1).padStart(2,'0'),status}))});

test('opening a closed period is a reopening; opening a future period is not',()=>{
 assert.equal(reopensClosedPeriod('reopen','closed'),true);
 assert.equal(reopensClosedPeriod('open','closed'),true);
 assert.equal(reopensClosedPeriod('open','future'),false);
 assert.equal(reopensClosedPeriod('closed','closed'),false);
 assert.equal(reopensClosedPeriod('locked','closed'),false);
});

test('a reopened period cannot leave later closed periods standing on a changed balance',()=>{
 const years=[year(2026,['closed','closed','closed','closed','open'])];
 assert.deepEqual(laterClosedPeriods(years,2026,2,new Set(['2026-2'])),['P03','P04']);
 assert.deepEqual(laterClosedPeriods(years,2026,2,new Set(['2026-2','2026-3','2026-4'])),[]);
 assert.deepEqual(laterClosedPeriods(years,2026,4,new Set(['2026-4'])),[]);
 assert.deepEqual(laterClosedPeriods(years,2026,1,new Set(['2026-1','2026-3'])),['P02','P04']);
});

test('later financial years are reported with their label, earlier periods never are',()=>{
 const years=[year(2025,['closed','closed']),year(2026,['closed','closed','open']),year(2027,['future','future'])];
 assert.deepEqual(laterClosedPeriods(years,2025,2,new Set(['2025-2'])),['P01 (FY 2026)','P02 (FY 2026)']);
 assert.deepEqual(laterClosedPeriods(years,2026,2,new Set(['2026-2'])),[]);
 assert.deepEqual(laterClosedPeriods(years,2026,1,new Set(['2026-1'])),['P02']);
});

test('a locked later period blocks the reopening just like a closed one',()=>{
 const years=[year(2026,['closed','locked'])];
 assert.deepEqual(laterClosedPeriods(years,2026,1,new Set(['2026-1'])),['P02']);
});

test('request memo loads a key once, shares it, drops a failed load and never caches without a memo',async()=>{
 const memo=newRequestMemo();let calls=0;
 const load=async()=>{calls++;return {rows:[1,2,3]};};
 const [a,b]=await Promise.all([memoized(memo,'bal:le1',load),memoized(memo,'bal:le1',load)]);
 assert.equal(calls,1);assert.equal(a,b);
 await memoized(memo,'bal:le2',load);assert.equal(calls,2);
 await memoized(undefined,'bal:le1',load);await memoized(undefined,'bal:le1',load);assert.equal(calls,4);
 let attempts=0;
 const flaky=async()=>{attempts++;if(attempts===1)throw new Error('temporary');return 'ok';};
 await assert.rejects(memoized(memo,'k',flaky),/temporary/);
 assert.equal(await memoized(memo,'k',flaky),'ok');assert.equal(attempts,2);
});

test('reopening a closed period needs the period-end right and the Financial Controller, never calendar rights alone',()=>{
 const routes=read('backend/finRoutes.ts');
 assert.match(routes,/\['period\.reopen', 'Reopen closed periods', 'FIN\.close\.approve'\]/);
 assert.match(routes,/\['period\.open', 'Open periods', 'FIN\.calendar\.approve'\]/);
 assert.match(routes,/function periodPermission\(y: Year, nos: number\[\], to: string\): string \{\s*if \(nos\.some\(no => reopensClosedPeriod\(to, y\.periods\.find\(p => p\.no === no\)\?\.status \?\? ''\)\)\) return 'FIN\.close\.run';/);
 assert.equal((routes.match(/need\(ctx, ?e, ?periodPermission\(y, ?nos, ?to\)/g)||[]).length,2,'preview and submit use the same permission');
 assert.ok(routes.includes("type: reopening ? 'period.reopen' : to === 'open' ? 'period.open' : 'period.close'"));
 assert.ok(routes.includes("'period.reopen', 'period.close', 'period.closerun', 'recon.post'"),'pending reopen and close requests show on the calendar');
 assert.ok(routes.includes('laterClosedPeriods(years,fy,no,reopening)'),'later closed periods are checked');
 assert.ok(!/need\(ctx, ?e, \['open','reopen'\]\.includes\(to\)/.test(routes),'no calendar-only permission for reopening remains');
});

test('the calendar screen offers reopening only to people who can run period-end',()=>{
 const ui=read('src/org/FinCalendar.tsx');
 assert.ok(ui.includes("const permitted=mode==='open'?can.calendar_manage:can.close_run;"));
 assert.ok(ui.includes("{can.calendar_manage&&<option value='open'>Open eligible periods</option>}{can.close_run&&<><option value='reopen'>"));
 assert.ok(ui.includes("data.can.run&&p.status==='closed'&&<Button variant='secondary' onClick={()=>act('reopen'"));
});

test('period routes read ledger data once per request, not once per period',()=>{
 const routes=read('backend/finRoutes.ts'),ledger=read('backend/finLedger.ts');
 assert.equal((routes.match(/const memo=newRequestMemo\(\);/g)||[]).length,2,'one memo for preview and one for submit');
 assert.ok(!/preparePeriodCloseRoutines\(ctx,e\.le\.id,fy,\[no\]\)/.test(routes),'no unshared close preparation remains');
 assert.equal((routes.match(/preparePeriodCloseRoutines\(ctx,leId,fy,\[no\],memo,detail\)/g)||[]).length,1,'preview and submit share one close chain');
 assert.equal((routes.match(/closeChain\(ctx,e\.le\.id,y,fy,nos,memo,/g)||[]).length,2);
 assert.ok(routes.includes("memoized(memo, 'requests:' + leId"),'pending requests are read once');
 assert.ok(ledger.includes("memoized(memo, 'bal:' + leId")&&ledger.includes("memoized(memo, 'journals:' + leId"));
 assert.ok(ledger.includes('const journals=await journalsOf(orgId,leId,memo);'),'stock reconciliation reuses the journals');
 assert.ok(ledger.includes('const docs = await journalsOf(ctx.orgId, leId, memo);'),'GR/IR reuses the journals');
 assert.ok(ledger.includes('trialBalance(ctx.orgId,leId,fy,no,memo)'));
});

test('the memo only holds read-only data: close routines write run records and the year, never journals or balances',()=>{
 const ledger=read('backend/finLedger.ts');
 const start=ledger.indexOf('export async function preparePeriodCloseRoutines'),end=ledger.indexOf('export async function inventoryDiffs');
 const body=ledger.slice(start,end);
 assert.ok(!/post\(|preparePosting\(|paths\.journal|fin_bal/.test(body),'no posting inside close preparation');
});
