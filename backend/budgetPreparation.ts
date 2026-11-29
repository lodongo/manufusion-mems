/** Planning-only arithmetic; no posting, source authentication or spending authority.
 * Callers must resolve approved source records and eligible GL accounts server-side.
 * Values use signed integer minor currency units, with consistent account sign convention.
 */
export type PeriodSourceKind='actual'|'re'|'approved_estimate'|'draft_estimate';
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
 newOnceOff:readonly BudgetAdjustment[]; allowDraftEstimates?:boolean;
}){
 const expected=new Map<string,PeriodSourceKind>();
 for(const p of input.expectedPeriods){
  if(!p.periodId.trim()||expected.has(p.periodId)||!['actual','re','approved_estimate',...(input.allowDraftEstimates?['draft_estimate']:[])].includes(p.kind))throw Error('Invalid or duplicate fiscal period.');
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

/** Explicit, auditable component-level driver calculations. Rates and shares use basis points.
 * These are calculation primitives, not an approved driver or assumption store.
 */
export const COST_BEHAVIORS=['fixed','variable','semi_variable','step_fixed','discretionary'] as const;
export type CostComponent={id:string;behavior:typeof COST_BEHAVIORS[number];shareBps:number};
export type ComponentDriver={id:string;componentId:string;order:number;mode:'additive'|'compound'|'absolute';rateBps?:number;exposureBps?:number;amountMinor?:number;exclusiveGroup?:string};
function roundedRatio(amount:number,numerator:number,denominator:number){
 check(amount);check(numerator);check(denominator);
 if(denominator<=0)throw Error('Invalid denominator.');
 const raw=BigInt(amount)*BigInt(numerator),d=BigInt(denominator);
 const abs=raw<0n?-raw:raw;
 const rounded=(abs+d/2n)/d;
 return check(Number(raw<0n?-rounded:rounded));
}
/** Largest remainder preserves the signed total exactly and gives deterministic ties. */
export function weightedBudgetPhasing(totalMinor:number,weights:readonly {periodId:string;weight:number}[]){
 check(totalMinor);
 if(!weights.length||new Set(weights.map(w=>w.periodId)).size!==weights.length||weights.some(w=>!w.periodId.trim()||!Number.isSafeInteger(w.weight)||w.weight<0))throw Error('Invalid phasing weights.');
 const totalWeight=sum(weights.map(w=>w.weight));if(totalWeight<=0)throw Error('Positive phasing weight required.');
 const absolute=BigInt(Math.abs(totalMinor)),denom=BigInt(totalWeight);
 const rows=weights.map((w,index)=>{const product=absolute*BigInt(w.weight);return {periodId:w.periodId,minor:Number(product/denom),remainder:product%denom,index};});
 const remaining=Math.abs(totalMinor)-sum(rows.map(r=>r.minor));
 const ranked=[...rows].sort((a,b)=>a.remainder===b.remainder?a.index-b.index:a.remainder>b.remainder?-1:1);
 for(let i=0;i<remaining;i++)ranked[i].minor++;
 return rows.map(r=>({periodId:r.periodId,amountMinor:totalMinor<0?-r.minor:r.minor}));
}
export function calculateDriverCeiling(input:{normalizedMinor:number;components:readonly CostComponent[];drivers:readonly ComponentDriver[];newOnceOff:readonly BudgetAdjustment[]}){
 const {normalizedMinor,components,drivers}=input;check(normalizedMinor);
 if(!components.length||components.some(c=>!c.id.trim()||!COST_BEHAVIORS.includes(c.behavior)||!Number.isInteger(c.shareBps)||c.shareBps<0||c.shareBps>10000)||new Set(components.map(c=>c.id)).size!==components.length||sum(components.map(c=>c.shareBps))!==10000)throw Error('Cost component shares must total 100%.');
 const split=weightedBudgetPhasing(normalizedMinor,components.map(c=>({periodId:c.id,weight:c.shareBps})));
 const base=new Map(split.map(c=>[c.periodId,c.amountMinor])),current=new Map(base);
 const seen=new Set<string>(),groups=new Set<string>(),orders=new Set<string>();
 const steps:Array<{id:string;componentId:string;baseMinor:number;adjustmentMinor:number;resultMinor:number}>=[];
 for(const d of [...drivers].sort((a,b)=>a.order-b.order||a.id.localeCompare(b.id))){
  const key=JSON.stringify([d.componentId,d.order]),group=JSON.stringify([d.componentId,d.exclusiveGroup]);
  if(!d.id.trim()||seen.has(d.id)||!base.has(d.componentId)||!Number.isSafeInteger(d.order)||d.order<0||orders.has(key)||!['additive','compound','absolute'].includes(d.mode))throw Error('Invalid or duplicate driver or calculation order.');
  if(d.exclusiveGroup&&groups.has(group))throw Error('Mutually exclusive drivers cannot both apply to the same component.');
  seen.add(d.id);orders.add(key);if(d.exclusiveGroup)groups.add(group);
  const prior=current.get(d.componentId)!;
  const basis=d.mode==='compound'?prior:base.get(d.componentId)!;
  let delta:number;
  if(d.mode==='absolute'){
   if(d.amountMinor===undefined||d.rateBps!==undefined||d.exposureBps!==undefined)throw Error('Absolute driver requires an amount only.');
   delta=check(d.amountMinor);
  }else{
   const rate=d.rateBps,exposure=d.exposureBps;
   if(rate===undefined||!Number.isSafeInteger(rate)||rate< -10000||exposure===undefined||!Number.isInteger(exposure)||exposure<0||exposure>10000||d.amountMinor!==undefined)throw Error('Rate driver requires valid rate and explicit exposure.');
   // Apply rate to exposed share using one rounding step; do not compound rounding.
   delta=roundedRatio(basis,check(rate*exposure),100000000);
  }
  const resultMinor=check(prior+delta);current.set(d.componentId,resultMinor);
  steps.push({id:d.id,componentId:d.componentId,baseMinor:basis,adjustmentMinor:delta,resultMinor});
 }
 const onceOffMinor=adjustmentTotal(input.newOnceOff);
 return {normalizedMinor,componentResults:components.map(c=>({id:c.id,behavior:c.behavior,baseMinor:base.get(c.id)!,resultMinor:current.get(c.id)!})),steps,onceOffMinor,proposedMinor:sum([...current.values(),onceOffMinor])};
}
