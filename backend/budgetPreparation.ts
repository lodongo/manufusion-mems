/** Planning-only arithmetic; no posting, source authentication or spending authority.
 * Callers must resolve approved source records and eligible GL accounts server-side.
 * Values use signed integer minor currency units, with consistent account sign convention.
 */
export type PeriodSourceKind='actual'|'re'|'approved_estimate';
export type PeriodBudgetSource={periodId:string;kind:PeriodSourceKind;sourceId:string;amountMinor:number};
export type ExpectedPeriod={periodId:string;kind:PeriodSourceKind};
export type BudgetAdjustment={reference:string;amountMinor:number};
const check=(n:number)=>{if(!Number.isSafeInteger(n))throw Error('Budget amount exceeds safe integer minor units.');return n;};
const sum=(ns:readonly number[])=>ns.reduce((a,n)=>check(a+check(n)),0);
function adjustmentTotal(items:readonly BudgetAdjustment[]):number {
 const seen=new Set<string>();
 for(const a of items){if(!a.reference.trim()||seen.has(a.reference))throw Error('Adjustment references must be distinct and nonempty.');seen.add(a.reference);}
 return sum(items.map(a=>a.amountMinor));
}
export function actualsReBudget(input:{
 expectedPeriods:readonly ExpectedPeriod[];sources:readonly PeriodBudgetSource[];
 nonRecurring:readonly BudgetAdjustment[];recurringAdjustments:readonly BudgetAdjustment[];
 newOnceOff:readonly BudgetAdjustment[];
}){
 const expected=new Map<string,PeriodSourceKind>();
 for(const p of input.expectedPeriods){
  if(!p.periodId.trim()||expected.has(p.periodId)||!['actual','re','approved_estimate'].includes(p.kind))throw Error('Invalid or duplicate fiscal period.');
  expected.set(p.periodId,p.kind);
 }
 if(!expected.size)throw Error('Fiscal periods are required.');
 const seen=new Set<string>();
 for(const s of input.sources){
  if(!s.sourceId.trim()||seen.has(s.periodId)||expected.get(s.periodId)!==s.kind)throw Error('Duplicate, unexpected or mismatched period source.');
  seen.add(s.periodId);
 }
 if(seen.size!==expected.size)throw Error('Missing fiscal period source.');
 const allAdjustments=[...input.nonRecurring,...input.recurringAdjustments,...input.newOnceOff];
 adjustmentTotal(allAdjustments);
 const baseMinor=sum(input.sources.map(s=>s.amountMinor));
 const normalizedMinor=check(baseMinor-adjustmentTotal(input.nonRecurring));
 const proposedMinor=sum([normalizedMinor,adjustmentTotal(input.recurringAdjustments),adjustmentTotal(input.newOnceOff)]);
 return {baseMinor,normalizedMinor,proposedMinor};
}
export function validateBudgetPhasing(annualMinor:number,periodIds:readonly string[],allocations:readonly {periodId:string;amountMinor:number}[]){
 const expected=new Set(periodIds),seen=new Set<string>();
 if(!expected.size||expected.size!==periodIds.length||periodIds.some(x=>!x.trim()))throw Error('Invalid fiscal periods.');
 for(const a of allocations){if(!expected.has(a.periodId)||seen.has(a.periodId))throw Error('Unexpected or duplicate allocation period.');seen.add(a.periodId);}
 if(seen.size!==expected.size||sum(allocations.map(a=>a.amountMinor))!==check(annualMinor))throw Error('Period allocations must reconcile to annual budget.');
}
/** Native-currency totals only. Cross-currency translation needs approved rate snapshots. */
export type CostCenterGlAmount={costCenterId:string;glAccountId:string;currency:string;amountMinor:number};
export function consolidateCostCenterGl(lines:readonly CostCenterGlAmount[]){
 const seen=new Set<string>(), totals=new Map<string,{glAccountId:string;currency:string;amountMinor:number}>();
 for(const l of lines){
  if(!l.costCenterId.trim()||!l.glAccountId.trim()||!(/^[A-Z]{3}$/).test(l.currency))throw Error('Invalid cost center, GL account or currency.');
  const source=JSON.stringify([l.costCenterId,l.glAccountId,l.currency]);
  if(seen.has(source))throw Error('Duplicate cost center GL budget.');seen.add(source);
  const key=JSON.stringify([l.glAccountId,l.currency]);
  totals.set(key,{glAccountId:l.glAccountId,currency:l.currency,amountMinor:sum([totals.get(key)?.amountMinor??0,l.amountMinor])});
 }
 return [...totals.values()];
}
