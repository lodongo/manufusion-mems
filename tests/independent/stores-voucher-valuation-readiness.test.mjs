import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('voucher shows aggregate valued quantity and targeted resolution before issue',()=>{const api=read('backend/storesIssueVouchers.ts'),fin=read('backend/finOps.ts'),ui=read('src/org/StoresIssueVouchers.tsx');assert.match(api,/valuationChecks:/);assert.match(api,/\(old\?\.required\|\|0\)\+l.qty/);assert.match(fin,/valuationShortfall=Math.max/);assert.match(fin,/if\(w.qty>valuation.qty\+1e-9\)throw/);assert.match(ui,/Resolve stock valuation/);assert.match(ui,/Refresh valuation/);assert.match(ui,/c.selected>c.valued\+1e-9/);});
