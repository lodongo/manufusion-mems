import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('blocked closure returns actionable per-period readiness for the calendar without creating an approval',()=>{
 const api=readFileSync('backend/finRoutes.ts','utf8'),ui=readFileSync('src/org/FinCalendar.tsx','utf8');
 const start=api.indexOf("'POST /api/org/fin/calendar/period/status'");
 const route=api.slice(start,api.indexOf('// ----- Chart of accounts -----',start));
 assert.match(route,/if \(problems.length\) \{[\s\S]*?return \{ready:false,periods:/);
 assert.ok(route.indexOf('return {ready:false,periods:')<route.indexOf('return createRequest'));
 assert.match(ui,/setReview\(\{ready:false,periods:result.periods/);
 assert.match(ui,/setBlocked\(problems\);reload\(\)/);
 assert.match(ui,/onTab\('recon'\)/);
 assert.match(ui,/rows=\{differences.length\?differences:lastRecon.lines\}/);
 assert.match(ui,/go\('fin_setup\/opening'\)/);
 assert.match(ui,/!pendingAdjustment/);
 assert.match(ui,/I verified the period-end valuation and the cause of the difference/);
});
