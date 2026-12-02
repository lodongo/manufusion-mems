import {fieldEq,getDoc,HttpError,nowIso,runQuery,str,type Doc} from './core';
import {chainOf,commit,enc,entityOf,hashKey,leOf,needEntity,ownedCostCenters,permAt,planningGlForCostCenter,scopeOf,unitsOf,yearsOf,type Obj} from './finCore';
import type {OrgContext} from './guards';
import {calculateDraft,type LedgerPeriod} from './budgetDraft';
import {currencyDigits} from './corporateBudget';
import {budgetPeriodEnabled,budgetYearEnabled} from './calendarYearControls';
import {resolveCutoff} from './budgetCycleSetup';
import {cutoffSetupOf} from './budgetSetupRoutes';
const draftPath=(org:string,key:string)=>'organizations/'+org+'/budget_gl_drafts/'+key;
const keyOf=(le:string,cc:string,fy:number,gl:string)=>hashKey(JSON.stringify([le,cc,fy,gl]));
const id=(v:unknown)=>str(v).trim();
async function scope(ctx:OrgContext,leId:string){
 const [units,reach]=await Promise.all([unitsOf(ctx.orgId),scopeOf(ctx)]);
 needEntity(units,reach,leId);
 const owned=ownedCostCenters(units,ctx.me);
 const centres=[...units.values()].filter(u=>u.level==='cost_center'&&u.status!=='inactive'&&leOf(units,u.id)?.id===leId&&(owned.has(u.id)||permAt(ctx,'FIN.view',u.id,units,reach)||permAt(ctx,'FIN.setup.manage',u.id,units,reach)));
 const canEdit=(cc:string)=>owned.has(cc)||permAt(ctx,'FIN.setup.manage',cc,units,reach);
 return {units,reach,centres,canEdit};
}
export async function budgetDraftOptions(ctx:OrgContext){
 const leId=id(ctx.body.leId),a=await scope(ctx,leId);
 const [entity,years]=await Promise.all([entityOf(ctx.orgId,leId),yearsOf(ctx.orgId,leId)]);
 return {currency:entity.functionalCurrency,centres:a.centres.map(u=>({id:u.id,code:u.code,name:u.name,path:chainOf(a.units,u.id).reverse().map(n=>n.name).join(' / '),canEdit:a.canEdit(u.id)})),years:years.filter(y=>y.periods.length&&y.status!=='draft').map(y=>({fy:y.fy,label:y.label,budgetEnabled:budgetYearEnabled({budgetEnabled:y.doc.data.budgetEnabled!==false})&&y.periods.some(budgetPeriodEnabled),periods:y.periods.map(p=>({no:p.no,name:p.name,status:p.status,special:p.special===true,budgetEnabled:budgetPeriodEnabled(p)}))}))};
}
async function context(ctx:OrgContext){
 const leId=id(ctx.body.leId),ccId=id(ctx.body.ccId),fy=Number(ctx.body.fy),a=await scope(ctx,leId);
 if(!a.centres.some(c=>c.id===ccId))throw new HttpError(403,'Cost center is outside your budget scope.');
 if(!Number.isSafeInteger(fy))throw new HttpError(400,'Select the target financial year.');
 const [entity,years,planning]=await Promise.all([entityOf(ctx.orgId,leId),yearsOf(ctx.orgId,leId),planningGlForCostCenter(ctx.orgId,ccId)]);
 const target=years.find(y=>y.fy===fy&&y.status!=='draft'),base=years.find(y=>y.fy===fy-1&&y.status!=='draft');
 if(!target?.periods.length||!base?.periods.length||!entity.functionalCurrency)throw new HttpError(409,'Configure and initialize both financial years and the functional currency in Finance first.');
 if(target.doc.data.budgetEnabled===false||!target.periods.some(budgetPeriodEnabled))throw new HttpError(409,'Budgeting is disabled for this financial year. Enable it in Financial Calendar.');
 if(base.end>=target.start)throw new HttpError(409,'Financial year calendars overlap.');
 const currency=entity.functionalCurrency;
 try{currencyDigits(currency)}catch(e){throw new HttpError(409,(e as Error).message)}
 const periods=(y:typeof target)=>y.periods.map(p=>({no:p.no,name:p.name,status:p.status,special:p.special===true}));
 // The actuals cutoff is a budget set-up parameter of the target year, not a per-worksheet choice.
 const basePeriods=periods(base),setup=await cutoffSetupOf(ctx.orgId,leId,fy),cutoff=resolveCutoff(setup.setup,basePeriods);
 return {leId,ccId,fy,currency,planning,base:basePeriods,target:periods(target).filter(p=>target.periods.some(x=>x.no===p.no&&budgetPeriodEnabled(x))),targetDoc:target.doc,baseDoc:base.doc,canEdit:a.canEdit(ccId),cutoff};
}
/** Ledger movement of one GL and cost center for the reference year, in the account's normal-balance sign. */
function ledgerOf(c:{leId:string;ccId:string;fy:number;currency:string;base:{no:number}[]},gl:string,normalBalance:string,docs:readonly (Doc|null|undefined)[]):LedgerPeriod[]{
 const ledger:LedgerPeriod[]=[];
 // Finance ledger stores cents regardless of currency; automatic adoption only where minor unit precision matches.
 if(currencyDigits(c.currency)!==2)return ledger;
 for(let i=0;i<c.base.length;i++){
  const d=docs[i];if(!d)continue;
  if(str(d.data.leId)!==c.leId||str(d.data.ccId)!==c.ccId||str(d.data.glCode)!==gl||Number(d.data.fy)!==c.fy-1||Number(d.data.period)!==c.base[i].no)throw new HttpError(409,'Balance identity mismatch.');
  const dr=d.data.drC,cr=d.data.crC;
  if(!Number.isSafeInteger(dr)||!Number.isSafeInteger(cr))throw new HttpError(409,'Balance amount is not reconciled.');
  const amountMinor=normalBalance==='credit'?Number(cr)-Number(dr):Number(dr)-Number(cr);
  if(!Number.isSafeInteger(amountMinor))throw new HttpError(409,'Balance exceeds safe minor units.');
  ledger.push({no:c.base[i].no,amountMinor,reference:'fin_bal/'+d.id});
 }
 return ledger;
}
type SavedDraft={inputs?:{manual?:{no:number;amount:string;reason:string}[]};periods?:{no:number;kind:string;source:string;amountMinor:number|null}[];result?:{allocations?:{periodId:string;amountMinor:number}[]}|null;budget?:{allocations:{periodId:string;amountMinor:number}[]}|null};
/** Budget grid: every eligible GL with suggested figures (reference-year actuals to the cutoff, then RE) and saved budgets per target period. */
async function budgetGrid(ctx:OrgContext,c:Awaited<ReturnType<typeof context>>){
 const org='organizations/'+ctx.orgId;
 const [balances,drafts]=await Promise.all([
  runQuery({from:[{collectionId:'fin_bal'}],where:fieldEq('ccId',c.ccId)},org),
  runQuery({from:[{collectionId:'budget_gl_drafts'}],where:fieldEq('ccId',c.ccId)},org),
 ]);
 const bal=new Map<string,Doc>();
 for(const d of balances)if(str(d.data.leId)===c.leId&&Number(d.data.fy)===c.fy-1)bal.set(str(d.data.glCode)+'|'+Number(d.data.period),d);
 const saved=new Map<string,Doc>();
 for(const d of drafts)if(str(d.data.leId)===c.leId&&Number(d.data.fy)===c.fy&&str(d.data.currency)===c.currency)saved.set(str(d.data.glCode),d);
 const digits2=currencyDigits(c.currency)===2;
 return c.planning.accounts.map(a=>{
  const ledger=new Map(ledgerOf(c,a.code,a.normalBalance,c.base.map(p=>bal.get(a.code+'|'+p.no))).map(l=>[l.no,l.amountMinor]));
  const d=saved.get(a.code),s=(d?.data??{}) as SavedDraft;
  const manual=new Map((s.inputs?.manual??[]).map(m=>[m.no,m]));
  const savedPeriods=new Map((s.periods??[]).map(p=>[p.no,p]));
  const alloc=s.budget?.allocations??s.result?.allocations??null;
  const budgetMap=alloc&&new Map(alloc.map(x=>[Number(x.periodId),x.amountMinor]));
  const suggested=c.target.map(t=>{
   const isActual=t.no<=c.cutoff.cutoff;
   if(isActual&&ledger.has(t.no))return {no:t.no,kind:'actual',source:'ledger',amountMinor:ledger.get(t.no)!};
   // RE (and actual periods without a posted balance) come from the GL worksheet's documented estimates.
   const sp=savedPeriods.get(t.no),m=manual.get(t.no);
   if(m&&m.amount&&sp&&sp.source==='manual'&&Number.isSafeInteger(sp.amountMinor))return {no:t.no,kind:isActual?'actual':'re',source:'manual',amountMinor:Number(sp.amountMinor)};
   return {no:t.no,kind:isActual?'actual':'re',source:isActual&&digits2&&c.base.some(p=>p.no===t.no)?'no_postings':'missing',amountMinor:null};
  });
  return {code:a.code,name:a.name,normalBalance:a.normalBalance,statement:a.statement,classCode:a.classCode,className:a.className,categoryCode:a.categoryCode,categoryName:a.categoryName,groupCode:a.groupCode,groupName:a.groupName,
   version:Number(d?.data.version)||0,updatedAt:str(d?.data.updatedAt),phasing:str((d?.data.inputs as {phasing?:string}|undefined)?.phasing),inputs:d?.data.inputs??null,
   suggested,budget:budgetMap?c.target.map(t=>({no:t.no,amountMinor:budgetMap.get(t.no)??0})):null};
 });
}
export async function budgetDraftAccounts(ctx:OrgContext){
 const c=await context(ctx);
 return {planning:c.planning,base:c.base,target:c.target,currency:c.currency,canEdit:c.canEdit,cutoff:c.cutoff,...(ctx.body.grid===true?{grid:await budgetGrid(ctx,c)}:{})};
}
async function lineContext(ctx:OrgContext){
 const c=await context(ctx),gl=id(ctx.body.glCode),account=c.planning.accounts.find(a=>a.code===gl);
 if(!account)throw new HttpError(409,'GL account is not in the current budget planning catalogue.');
 const key=keyOf(c.leId,c.ccId,c.fy,gl),path=draftPath(ctx.orgId,key);
 const [prior,...balances]=await Promise.all([getDoc(path),...c.base.map(p=>getDoc('organizations/'+ctx.orgId+'/fin_bal/'+c.leId+'_'+(c.fy-1)+'_'+String(p.no).padStart(2,'0')+'_'+enc(gl)+'_'+c.ccId))]);
 const ledger=ledgerOf(c,gl,account.normalBalance,balances);
 if(prior&&(str(prior.data.leId)!==c.leId||str(prior.data.ccId)!==c.ccId||str(prior.data.glCode)!==gl||Number(prior.data.fy)!==c.fy||str(prior.data.currency)!==c.currency))throw new HttpError(409,'Saved worksheet identity or currency has changed. Contact Finance.');
 return {...c,account,gl,key,path,prior,ledger};
}
export async function budgetDraftGet(ctx:OrgContext){
 const c=await lineContext(ctx);return {ledger:c.ledger,version:Number(c.prior?.data.version)||0,saved:c.prior?.data??null,currency:c.currency,canEdit:c.canEdit,base:c.base,target:c.target,account:c.account,cutoff:c.cutoff};
}
export async function budgetDraftSave(ctx:OrgContext){
 const c=await lineContext(ctx);
 if(!c.canEdit)throw new HttpError(403,'Only the cost center owner or scoped Finance setup manager may edit this draft.');
 const version=Number(c.prior?.data.version)||0;
 if(ctx.body.expectedVersion!==version||c.prior&&!c.prior.updateTime)throw new HttpError(409,'Draft changed. Reload before saving.');
 let calc:ReturnType<typeof calculateDraft>;
 const raw=ctx.body.inputs;
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new HttpError(400,'Invalid worksheet data.');
 // Enforce the configured budget set-up cutoff; a client-supplied cutoff is ignored.
 try{calc=calculateDraft({...(raw as Record<string,unknown>),cutoff:c.cutoff.cutoff},c.base,c.target,c.ledger,c.currency)}catch(e){throw new HttpError(400,(e as Error).message)}
 const fields={leId:c.leId,ccId:c.ccId,fy:c.fy,glCode:c.gl,currency:c.currency,status:'draft',version:version+1,cutoffMode:c.cutoff.mode,cutoffConfigured:c.cutoff.configured,planningSource:c.planning.source,masterVersion:c.planning.masterVersion,organizationVersion:c.planning.organizationVersion,costCenterVersion:c.planning.costCenterVersion,...calc,updatedBy:ctx.uid,updatedAt:nowIso()};
 await commit([{path:'organizations/'+ctx.orgId+'/fin_years/'+c.leId+'_'+c.fy,fields:{budgetDraftTouchedAt:nowIso()},mask:['budgetDraftTouchedAt'],updateTime:c.targetDoc.updateTime},{path:'organizations/'+ctx.orgId+'/fin_years/'+c.leId+'_'+(c.fy-1),fields:{budgetDraftTouchedAt:nowIso()},mask:['budgetDraftTouchedAt'],updateTime:c.baseDoc.updateTime},{path:c.path,fields:fields as unknown as Obj,...(c.prior?{updateTime:c.prior.updateTime}:{exists:false})},{path:'organizations/'+ctx.orgId+'/budget_gl_draft_versions/'+c.key+'_'+(version+1),fields:fields as unknown as Obj,exists:false}]);
 return {saved:fields,version:version+1};
}
