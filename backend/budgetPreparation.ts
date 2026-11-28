/** Pure calculations for a cost-centre/GL budget. Values are signed integer minor units. */
export type SourcePeriod={period:number;source:'actual'|'re';amountMinor:number};
export type BudgetAdjustment={label:string;amountMinor:number};
export type ActualReInput={periods:number[];actualThrough:number;values:SourcePeriod[];removeOneOffs:BudgetAdjustment[];recurringChanges:BudgetAdjustment[];newOneOffs:BudgetAdjustment[]};
function integer(n:unknown,label:string):number {
 if(typeof n!=='number'||!Number.isSafeInteger(n)) throw Error(label+' must be a whole amount in currency minor units.');
 return n;
}
function sum(values:readonly number[]):number {
 let total=0;
 for(const n of values){total+=n;if(!Number.isSafeInteger(total))throw Error('Amount exceeds supported precision.');}
 return total;
}
function amounts(items:BudgetAdjustment[],label:string):number {
 if(!Array.isArray(items)||items.length>100)throw Error('Invalid '+label+' adjustments.');
 return sum(items.map(a=>{
  if(!a||typeof a.label!=='string'||!a.label.trim()||a.label.length>200)throw Error('Every '+label+' adjustment needs a description.');
  return integer(a.amountMinor,label);
 }));
}
export function calculateActualRe(input:ActualReInput){
 if(!input||!Array.isArray(input.periods)||!input.periods.length||input.periods.length>53)throw Error('Configured fiscal periods are required.');
 const periods=input.periods;
 if(periods.some((n,i)=>!Number.isSafeInteger(n)||n<1||(i>0&&n<=periods[i-1])))throw Error('Fiscal periods must be unique and in order.');
 if(!Number.isSafeInteger(input.actualThrough)||!periods.includes(input.actualThrough))throw Error('Select an actual cutoff from the configured fiscal periods.');
 if(!Array.isArray(input.values)||input.values.length!==periods.length)throw Error('Supply exactly one source for every fiscal period.');
 const indexed=new Map<number,SourcePeriod>();
 for(const row of input.values){
  if(!row||!periods.includes(row.period)||indexed.has(row.period))throw Error('A fiscal period is missing, duplicated or invalid.');
  integer(row.amountMinor,'Period amount');
  const expected=row.period<=input.actualThrough?'actual':'re';
  if(row.source!==expected)throw Error('Each period through the cutoff needs actuals; later periods need RE.');
  indexed.set(row.period,row);
 }
 if(indexed.size!==periods.length)throw Error('Every fiscal period needs an actual or RE.');
 const actualMinor=sum(periods.filter(p=>p<=input.actualThrough).map(p=>indexed.get(p)!.amountMinor));
 const reMinor=sum(periods.filter(p=>p>input.actualThrough).map(p=>indexed.get(p)!.amountMinor));
 const estimatedYearMinor=sum([actualMinor,reMinor]);
 const removedMinor=amounts(input.removeOneOffs,'current-year one-off');
 const recurringMinor=amounts(input.recurringChanges,'recurring');
 const newOneOffMinor=amounts(input.newOneOffs,'new one-off');
 const normalisedBaseMinor=sum([estimatedYearMinor,-removedMinor]);
 return {actualMinor,reMinor,estimatedYearMinor,removedMinor,normalisedBaseMinor,recurringMinor,newOneOffMinor,proposedMinor:sum([normalisedBaseMinor,recurringMinor,newOneOffMinor])};
}

/** Eligibility is based on the central master and the adopted legal-entity chart. */
export function isBudgetableAccount(account:{code:string;status:string;postable:boolean;statement:string},master:readonly Record<string,unknown>[],entityAllowed:readonly string[]|null,centreAllowed:readonly string[]):boolean {
 const matches=master.filter(a=>a.code===account.code);
 if(matches.length!==1||matches[0].usedInBudget!==true||matches[0].pendingFinanceApproval===true)return false;
 return account.status==='active'&&account.postable&&(!entityAllowed||entityAllowed.includes(account.code))&&
  (!centreAllowed.length||account.statement!=='PL'||centreAllowed.includes(account.code));
}

/** Consolidate unique cost-centre submissions in their own currency; no FX is inferred. */
export type ConsolidationEntry={costCenterId:string;currency:string;amountMinor:number};
export function consolidateBudget(entries:readonly ConsolidationEntry[]):Record<string,number>{
 const seen=new Set<string>(), result:Record<string,number>={};
 for(const e of entries){
  if(!e.costCenterId||seen.has(e.costCenterId))throw Error('Each cost centre must be consolidated exactly once.');
  if(!/^[A-Z]{3}$/.test(e.currency))throw Error('Each cost centre needs a valid currency code.');
  integer(e.amountMinor,'Budget amount');seen.add(e.costCenterId);
  result[e.currency]=sum([result[e.currency]||0,e.amountMinor]);
 }
 return result;
}

export type ConsolidationChild={nodeId:string;kind:'cost_center'|'group';state:'submitted'|'approved'|'draft';entries:ConsolidationEntry[]};
/** Parent approval must cover every required child exactly once and only completed child work. */
export function consolidateApprovedChildren(requiredChildIds:readonly string[],children:readonly ConsolidationChild[]):Record<string,number>{
 const required=new Set(requiredChildIds);
 if(!required.size||required.size!==requiredChildIds.length||required.has(''))throw Error('A parent needs a distinct, non-empty set of required children.');
 const visited=new Set<string>();const entries:ConsolidationEntry[]=[];
 for(const child of children){
  if(!required.has(child.nodeId)||visited.has(child.nodeId))throw Error('Unexpected or duplicate child in the consolidation.');
  if(child.state!=='approved'&&!(child.kind==='cost_center'&&child.state==='submitted'))throw Error('Cost-centre budgets must be submitted and child groups approved first.');
  if(!child.entries.length)throw Error('A completed child needs at least one cost-centre submission.');
  visited.add(child.nodeId);entries.push(...child.entries);
 }
 if(visited.size!==required.size)throw Error('The consolidation is incomplete: a required child is missing.');
 return consolidateBudget(entries);
}
