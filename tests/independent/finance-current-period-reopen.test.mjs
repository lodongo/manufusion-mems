import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canResumeCurrentPeriod,automaticPeriodStatus,postingPermitted,requestedPeriodStatus} from '../../backend/calendarLifecycle.ts';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('current normal transitioning period can resume posting through both inclusive boundaries',()=>{
 const p={start:'2026-11-28',end:'2027-01-01',special:false,status:'closing'};
 for(const date of ['2026-11-28','2026-12-10','2027-01-01'])assert.equal(canResumeCurrentPeriod(p,date),true);
 for(const date of ['2026-11-27','2027-01-02'])assert.equal(canResumeCurrentPeriod(p,date),false);
 for(const status of ['closed','locked','future','open'])assert.equal(canResumeCurrentPeriod({...p,status},'2026-12-10'),false);
 assert.equal(canResumeCurrentPeriod({...p,special:true},'2026-12-10'),false);
 assert.equal(automaticPeriodStatus(p,'2026-12-10'),'closing');
 assert.equal(postingPermitted('closing',false),false);
 assert.equal(postingPermitted('open',false),true);
 assert.equal(requestedPeriodStatus('closed','reopen'),'closing');
});
test('same server eligibility governs status response and audited reopening action',()=>{
 const api=read('backend/finRoutes.ts'),ledger=read('backend/finLedger.ts'),ui=read('src/org/FinCalendar.tsx');
 assert.match(api,/to==='reopen_from_closing'&&!canResumeCurrentPeriod/);
 assert.match(api,/need\(ctx, e, 'FIN.close.run', 'Starting or stopping period-end work'\)/);
 assert.match(ledger,/canResumePosting:canResumeCurrentPeriod/);
 assert.match(ui,/data.can.run&&p.canResumePosting&&<Button/);
 assert.match(ui,/act\('reopen_from_closing'/);
 assert.match(ui,/Reopen to Open/);
});
