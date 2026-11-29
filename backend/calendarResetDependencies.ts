export function forceDeletableCalendarRecord(category:string,data:Record<string,unknown>):boolean{
 if(category==='Period-end runs')return ['trial_balance','inventory'].includes(String(data.kind))&&!data.journalId&&data.status!=='adjusted';
 return (category==='GL budget drafts'||category==='GL budget draft history')&&data.status==='draft';
}
export function calendarDependencyFingerprint(rows:readonly {path:string;version:string}[]):string{
 return JSON.stringify(rows.map(r=>[r.path,r.version]).sort((a,b)=>a[0].localeCompare(b[0])));
}
