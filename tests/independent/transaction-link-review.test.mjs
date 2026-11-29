import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewTransactionLinks,reviewFinancialLinks} from '../../backend/transactionLinkReview.ts';
const route=(path,module='PRC')=>({method:'POST',path,name:path,permission:'PRC.view',module,area:'REQ',code:'route-'+path,guard:'organization'});
const row=(code,routes=[],postings=[])=>({code,module:code.split('-')[0],area:'REQ',areaName:'Area',action:'CR',actionName:'Create',name:code,kind:'transaction',state:routes.length?'live':'reserved',source:'built_in',routes,permissions:[],postings});
test('four operational queues separate explicit matches, missing handlers, orphan endpoints and inferred links',()=>{
 const exact=route('/api/org/procurement/req/draft'),inferred=route('/api/org/procurement/req/other'),orphan=route('/api/org/unknown/test');
 const result=reviewTransactionLinks([row('PRC-REQ-CR'),row('PRC-REQ-ED',['POST '+inferred.path]),row('PRC-REQ-AP')],[exact,inferred,orphan],[],[]);
 assert.equal(result.find(r=>r.code==='PRC-REQ-CR').status,'linked');
 assert.equal(result.find(r=>r.code==='PRC-REQ-ED').status,'review');
 assert.equal(result.find(r=>r.code==='PRC-REQ-AP').status,'missing');
 assert.equal(result.filter(r=>r.status==='orphan').length,1);
});
test('declared GL event and installed route are joined, planned event and candidate only are not certified',()=>{
 const a=route('/api/org/procurement/orders/receive'),event={event:'GR_STOCK',label:'Receipt',codes:['PRC-GRN-GR'],debit:['INVENTORY'],credit:['GRIR'],state:'live',source:'Receipt',via:[a.path]};
 const rows=[row('PRC-GRN-GR')],core=[{code:'GR_STOCK',live:true,label:'Receipt'}];
 assert.equal(reviewFinancialLinks(rows,[a],core,[],[event])[0].status,'linked');
 assert.equal(reviewFinancialLinks(rows,[],core,[],[event])[0].status,'missing');
 assert.equal(reviewFinancialLinks(rows,[a],core,[],[{...event,state:'planned'}])[0].status,'review');
 assert.equal(reviewFinancialLinks([], [a],core,[],[event])[0].status,'orphan');
 assert.equal(reviewTransactionLinks(rows,[a],core,[event]).filter(r=>r.status==='orphan').length,0);
});
