import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('single and bulk closure run audited routines before requesting approval, and approval rechecks',()=>{
 const routes=read('backend/finRoutes.ts'),ledger=read('backend/finLedger.ts');
 const status=routes.slice(routes.indexOf("'POST /api/org/fin/calendar/period/status'"),routes.indexOf('// ----- Chart of accounts -----',routes.indexOf("'POST /api/org/fin/calendar/period/status'")));
 assert.match(status,/closeChain/);assert.match(status,/periodProblems/);assert.ok(status.indexOf('closeChain')<status.indexOf('return createRequest'));
 const chain=routes.slice(routes.indexOf('async function closeChain'),routes.indexOf('export async function applyPeriods'));assert.match(chain,/preparePeriodCloseRoutines/);assert.match(chain,/periodProblems/);
 assert.match(ledger,/for\(const no of \[\.\.\.nos\]\.sort/);assert.match(ledger,/recordInventoryReconciliation\(ctx,leId,e.le.code/);assert.match(ledger,/recordTrialBalance\(ctx,leId,e.le.code/);
 assert.match(routes,/async function applyPeriods[\s\S]*?periodProblems/);
 assert.match(ledger,/historicalStockValues/);assert.match(routes,/period_end_reconstructed/);
});
test('calendar hides bulk controls by default and no manual run or record button remains',()=>{
 const ui=read('src/org/FinCalendar.tsx'),budget=read('src/org/BudgetWorkspace.tsx');
 assert.match(ui,/\[manage,setManage\]=useState\(false\)/);assert.match(ui,/manage&&eligible.includes/);assert.doesNotMatch(ui,/Run reconciliation now|Record for period-end/);
 assert.match(budget,/value:'calendar',label:'Financial calendar configuration'/);assert.match(budget,/useState<Section>\('preparation'\)/);
});
