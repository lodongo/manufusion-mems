import {HttpError,str} from './core';
import {orgRoute,type OrgContext} from './guards';
import {ccFinOf,chartOf,entityOf,leOf,ownedCostCenters,requireFinance,strs,unitsOf,yearsOf} from './finCore';
import {glMaster} from './procurement';
import {moneyMinor,majorFromMinor} from './corporateBudget';
import {calculateActualRe,isBudgetableAccount,type SourcePeriod,type BudgetAdjustment} from './budgetPreparation';

const clean=(v:unknown)=>str(v).trim().slice(0,128);
async function ownerContext(ctx:OrgContext,ccId:string){
 await requireFinance(ctx);
 const units=await unitsOf(ctx.orgId),cc=units.get(ccId);
 if(!cc||cc.status==='inactive'||cc.level!=='cost_center'||!ownedCostCenters(units,ctx.me).has(ccId))throw new HttpError(403,'This workspace is available to the cost-centre owner.');
 const le=leOf(units,ccId);if(!le||le.status==='inactive')throw new HttpError(409,'Cost centre needs an active legal entity.');
 return {cc,le};
}
async function options(ctx:OrgContext,ccId:string){
 const {cc,le}=await ownerContext(ctx,ccId);
 const [master,chart,financial,ccFin,years]=await Promise.all([glMaster(),chartOf(ctx.orgId,le.id),entityOf(ctx.orgId,le.id),ccFinOf(ctx.orgId,cc.id),yearsOf(ctx.orgId,le.id)]);
 if(!master?.accounts.length)throw new HttpError(409,'The central GL master is unavailable. Budgetable accounts cannot be determined.');
 if(!financial.functionalCurrency)throw new HttpError(409,'Configure the legal entity functional currency first.');
 const allowed=financial.doc?.data.glScopeConfigured===true?strs(financial.doc.data.allowedGl):null;
 const accounts=[...chart.values()].filter(a=>isBudgetableAccount(a,master.accounts,allowed,ccFin.allowedGl)).map(a=>({code:a.code,name:a.name}));
 return {cc,le,currency:financial.functionalCurrency,accounts,years:years.map(y=>({fy:y.fy,label:y.label,status:y.status,periods:y.periods.filter(p=>!p.special).map(p=>({no:p.no,name:p.name,start:p.start,end:p.end}))}))};
}
const signedMinor=(v:unknown,currency:string)=>{
 if(typeof v!=='number'||!Number.isFinite(v))throw new HttpError(400,'Each amount must be a valid number.');
 try{return Math.sign(v)*moneyMinor(Math.abs(v),currency);}catch(e){throw new HttpError(400,(e as Error).message);}
};
export const budgetPreparationRoutes={
 'POST /api/org/finance/budget-preparation/owners':[orgRoute('org.finance.budget-preparation.owners',null,async ctx=>{
  await requireFinance(ctx);
  const units=await unitsOf(ctx.orgId),ids=ownedCostCenters(units,ctx.me);
  return {centres:[...units.values()].filter(u=>ids.has(u.id)&&u.status!=='inactive'&&leOf(units,u.id)).map(u=>({id:u.id,code:u.code,name:u.name,legalEntityId:leOf(units,u.id)!.id}))};
 })],
 'POST /api/org/finance/budget-preparation/options':[orgRoute('org.finance.budget-preparation.options',null,async ctx=>{
  const data=await options(ctx,clean(ctx.body.costCenterId));
  return {costCenter:{id:data.cc.id,code:data.cc.code,name:data.cc.name},legalEntity:{id:data.le.id,code:data.le.code,name:data.le.name},currency:data.currency,accounts:data.accounts,years:data.years};
 })],
 'POST /api/org/finance/budget-preparation/preview':[orgRoute('org.finance.budget-preparation.preview',null,async ctx=>{
  const data=await options(ctx,clean(ctx.body.costCenterId)),code=clean(ctx.body.glCode),fy=Number(ctx.body.fy);
  if(!data.accounts.some(a=>a.code===code))throw new HttpError(400,'Select an eligible budgetable GL account for this cost centre.');
  const year=data.years.find(y=>y.fy===fy);if(!year)throw new HttpError(400,'Select a configured financial year.');
  const cutoff=Number(ctx.body.actualThrough),raw=ctx.body.values;
  if(!Array.isArray(raw))throw new HttpError(400,'Enter a value for every period.');
  const values:SourcePeriod[]=raw.map(v=>{
   if(!v||typeof v!=='object'||Array.isArray(v))throw new HttpError(400,'Invalid period value.');
   const row=v as Record<string,unknown>;return {period:Number(row.period),source:row.source as 'actual'|'re',amountMinor:signedMinor(row.amount,data.currency)};
  });
  const changes=(v:unknown):BudgetAdjustment[]=>{
   if(!Array.isArray(v)||v.length>100)throw new HttpError(400,'Invalid adjustment list.');
   return v.map(item=>{if(!item||typeof item!=='object'||Array.isArray(item))throw new HttpError(400,'Invalid adjustment.');const a=item as Record<string,unknown>;return {label:clean(a.label),amountMinor:signedMinor(a.amount,data.currency)};});
  };
  let result:ReturnType<typeof calculateActualRe>;
  try{result=calculateActualRe({periods:year.periods.map(p=>p.no),actualThrough:cutoff,values,removeOneOffs:changes(ctx.body.removeOneOffs),recurringChanges:changes(ctx.body.recurringChanges),newOneOffs:changes(ctx.body.newOneOffs)});}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,(e as Error).message);}
  return {currency:data.currency,amounts:Object.fromEntries(Object.entries(result).map(([k,v])=>[k.replace(/Minor$/, ''),majorFromMinor(v,data.currency)])),
   advisoryOnly:true,note:'Manual preview only: values are not verified against the ledger or an approved RE, and nothing is saved or submitted.'};
 })],
};
