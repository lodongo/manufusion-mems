import type {CatalogueRow} from './transactionCatalogue';
import type {WiredTransaction} from './transactionRuntime';
import {POSTING_EVENTS} from './finPostingCatalogue';
import type {GlTransactionContract} from './finTransactionContracts';

export type LinkStatus='linked'|'missing'|'orphan'|'review';
export type LinkReviewRow={id:string;code:string;name:string;module:string;area:string;status:LinkStatus;routes:string[];permissions:string[];events:string[];reason:string;basis:string;transactionCodes:string[];accounts?:{code:string;role:string;name:string}[];debit?:string[];credit?:string[]};
type CoreEvent={code:string;live:boolean;label:string};
type Route=Pick<WiredTransaction,'method'|'path'|'name'|'permission'|'module'|'area'|'code'|'guard'>;
type EventDef=typeof POSTING_EVENTS[number];
const uniq=(values:readonly string[])=>[...new Set(values)].sort();
const routeKey=(r:Route)=>r.method+' '+r.path;
// Exact operational links reviewed against purchaseRequirements.ts, purchaseOrders.ts and purchaseAgreements.ts.
// These are catalogue associations, not certification of permission or accounting enforcement.
const procurementExact:Record<string,string[]>={};
const add=(family:string,area:string,steps:Record<string,string>)=>{for(const [path,action] of Object.entries(steps)){const code='PRC-'+area+'-'+action;(procurementExact[code]??=[]).push('POST /api/org/procurement/'+family+'/'+path);}};
add('req','REQ',{draft:'CR','header/save':'ED','item/save':'ED',submit:'SB',approve:'AP',reject:'RJ',return:'RT',acknowledge:'AK',cancel:'CN'});
add('requisitions','PRQ',{create:'CR',confirm:'CF',return:'RT',reopen:'RO',cancel:'CN',suspend:'SU',revise:'ED'});
add('orders','PUR',{create:'CR','create-spec':'CR',update:'ED','lines/edit':'ED',amend:'AM',approve:'AP',return:'RT',reject:'RJ',cancel:'CN',send:'SN',reopen:'RO',reassign:'AS'});
add('agreements','FWA',{create:'CR',save:'ED',submit:'SB',approve:'AP',return:'RT',reject:'RJ',activate:'AV',terminate:'TR',cancel:'CN'});
const eventRoutes=(e:EventDef,installed:Map<string,Route>)=>(e.via??[]).map(p=>'POST '+p).filter(r=>installed.has(r));
const conditionalRoutes:Record<string,string[]>={ICO_CHARGE:['POST /api/org/fin/requests/decide','POST /api/org/corporate/ic/post/propose']};
const conditional=(event:string,installed:Map<string,Route>)=>{
 const all=conditionalRoutes[event]??[];
 return all.length&&all.every(r=>installed.has(r))?all:[];
};
export function reviewTransactionLinks(rows:readonly CatalogueRow[],routes:readonly Route[],core:readonly CoreEvent[],events:readonly EventDef[]=POSTING_EVENTS):LinkReviewRow[]{
 const installed=new Map(routes.map(r=>[routeKey(r),r]));
 const coreLive=new Set(core.filter(c=>c.live).map(c=>c.code));
 const out:LinkReviewRow[]=[];const claimed=new Set<string>();
 for(const row of rows.filter(r=>r.kind==='transaction'&&r.state!=='retired')){
  const ev=events.filter(e=>e.codes.includes(row.code));
  const explicitProc=(procurementExact[row.code]??[]).filter(r=>installed.has(r));
  const eventHits=ev.flatMap(e=>[...eventRoutes(e,installed),...conditional(e.event,installed)]);
  const hits=uniq([...row.routes.filter(r=>installed.has(r)),...explicitProc,...eventHits]);
  hits.forEach(r=>claimed.add(r));
  const verifiedEvents=ev.filter(e=>e.state==='live'&&coreLive.has(e.event)&&eventRoutes(e,installed).length>0);
  const completeEvents=ev.length>0&&verifiedEvents.length===ev.length;
  const explicit=uniq([...explicitProc,...verifiedEvents.flatMap(e=>eventRoutes(e,installed))]);
  const inferred=hits.filter(r=>!explicit.includes(r));
  const badGuard=hits.some(r=>installed.get(r)?.guard==='other');
  const status:LinkStatus=!hits.length?'missing':!badGuard&&!inferred.length&&(completeEvents||(!ev.length&&explicitProc.length>0))?'linked':'review';
  const reason=status==='missing'?'No installed route found for this transaction code. Reserved definition only.':status==='linked'?'Exact declared link and installed route agree. Runtime permissions and financial correctness still require their normal tests.':[
    inferred.length?'Inferred or shared route needs action-level verification.':'',
    ev.length&&!completeEvents?'At least one accounting event lacks matching live core and endpoint evidence.':'',
    badGuard?'At least one route has no standard guard metadata.':''
  ].filter(Boolean).join(' ')||'Verify existing association.';
  out.push({id:'txn:'+row.code,code:row.code,name:row.name,module:row.module,area:row.areaName,status,routes:hits,permissions:uniq([...row.permissions,...hits.map(r=>installed.get(r)?.permission??'').filter(Boolean)]),events:ev.map(e=>e.event),reason,basis:explicit.length?'Exact procurement/action or GL event code':'Existing route-name classification',transactionCodes:[row.code],debit:uniq(ev.flatMap(e=>e.debit)),credit:uniq(ev.flatMap(e=>e.credit))});
 }
 // A route listed as unlinked by the old catalogue can actually be claimed by an explicit
 // accounting event/shared action. Report it only once and only if no transaction claims it.
 for(const r of routes){const key=routeKey(r);if(claimed.has(key))continue;
  out.push({id:'route:'+key,code:r.code??key,name:r.name,module:r.module,area:r.area,status:'orphan',routes:[key],permissions:r.permission?[r.permission]:[],events:[],reason:'Installed endpoint has no active transaction-code association. It may be supporting infrastructure rather than a business transaction.',basis:'Actual running router inventory',transactionCodes:[]});
 }
 return out.sort((a,b)=>a.module.localeCompare(b.module)||a.code.localeCompare(b.code));
}
export function reviewFinancialLinks(rows:readonly CatalogueRow[],routes:readonly Route[],core:readonly CoreEvent[],contracts:readonly GlTransactionContract[]=[],events:readonly EventDef[]=POSTING_EVENTS):LinkReviewRow[]{
 const installed=new Map(routes.filter(r=>r.path.startsWith('/api/org/')).map(r=>[routeKey(r),r]));
 const known=new Set(rows.filter(r=>r.kind==='transaction'&&r.state!=='retired').map(r=>r.code));
 const live=new Set(core.filter(c=>c.live).map(c=>c.code));
 const groups=new Map<string,GlTransactionContract[]>();
 for(const c of contracts){const key=c.event||'UNBOUND:'+c.module+':'+c.scenario;const g=groups.get(key)??[];g.push(c);groups.set(key,g);}
 const accountRows=(g:GlTransactionContract[])=>g.map(c=>({code:c.glCode,role:c.role,name:c.name}));
 const result:LinkReviewRow[]=events.map(e=>{
  const hits=uniq([...eventRoutes(e,installed),...conditional(e.event,installed)]);
  const codes=e.codes.filter(c=>known.has(c));
  const g=groups.get(e.event)??[];groups.delete(e.event);
  const status:LinkStatus=!hits.length?'missing':!codes.length?'orphan':e.state==='live'&&live.has(e.event)&&codes.length===e.codes.length?'linked':'review';
  return {id:'event:'+e.event,code:e.event,name:e.label,module:codes[0]?.split('-')[0]??'FIN',area:e.source,status,routes:hits,permissions:uniq(hits.map(r=>installed.get(r)?.permission??'').filter(Boolean)),events:[e.event],transactionCodes:codes,reason:status==='linked'?'Declared GL event, canonical transaction code and installed route agree. Account candidates still require approved determination.':status==='missing'?'No installed accounting endpoint evidence for this event.':status==='orphan'?'Installed accounting endpoint without a registered transaction code.':'Conditional or inconsistent event definition. Verify before treating as live.',basis:'Existing GL event and transaction code',debit:[...e.debit],credit:[...e.credit],accounts:accountRows(g)};
 });
 for(const c of core.filter(c=>c.live&&!events.some(e=>e.event===c.code)))result.push({id:'core:'+c.code,code:c.code,name:c.label,module:'FIN',area:'Finance core',status:'orphan',routes:[],permissions:[],events:[c.code],transactionCodes:[],basis:'Live core declaration',reason:'Live core posting contract has no catalogue event. Locate and verify its operational route.'});
 for(const [key,g] of groups){const c=g[0];result.push({id:'contract:'+key,code:c.event||'UNBOUND',name:c.scenario,module:c.module,area:c.submodule,status:'missing',routes:[],permissions:[],events:c.event?[c.event]:[],transactionCodes:[],basis:'GL account scenario only',reason:'Account-specific contract is a placeholder or has no recognized event. Not an executable posting handler.',accounts:accountRows(g)});}
 return result.sort((a,b)=>a.module.localeCompare(b.module)||a.name.localeCompare(b.name));
}
