/** Finance record categories explicitly scoped by the server's year-dependency discovery.
 * This is a destructive development reset, not a financial reversal. Never use in production.
 */
const categories=new Set(['Journals','Ledger balances','Posting keys','Period-end runs','Finance requests','GL budget drafts','GL budget draft history','Approved budgets','Budget transfers','Budget revisions','Budget exceptions']);
export function forceDeletableCalendarRecord(category:string,_data:Record<string,unknown>):boolean{
 return categories.has(category);
}
export function calendarDependencyFingerprint(rows:readonly {path:string;version:string}[]):string{
 return JSON.stringify(rows.map(r=>[r.path,r.version]).sort((a,b)=>a[0].localeCompare(b[0])));
}
export function forceDeleteYearReview(input:{count:number;allVersioned:boolean;postingEvidence:boolean;laterYears:number[]}){
 const warnings:string[]=[];
 if(input.laterYears.length)warnings.push('Later initialized years will be retained: '+input.laterYears.map(fy=>'FY '+fy).join(', ')+'. This may leave a calendar gap.');
 if(input.postingEvidence)warnings.push('Posting evidence exists. This removes Finance records, not the originating inventory, procurement, asset or other operational transactions. Their references and valuations may require a separate test-data reset.');
 const blockers:string[]=[];
 if(!input.allVersioned)blockers.push('A record has no current version. Refresh the preview before deleting.');
 if(input.count>230)blockers.push('The atomic database write limit is exceeded. A separate staged reset is required.');
 return {warnings,blockers,canForce:!blockers.length};
}
