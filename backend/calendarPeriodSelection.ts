export type BulkPeriodAction='open'|'reopen'|'closed'|'locked';
export function eligiblePeriodNumbers(periods:readonly {no:number;status:string}[],action:BulkPeriodAction):number[]{
 const allowed=action==='open'?['future']:action==='reopen'?['closed']:action==='closed'?['open','closing']:['closed'];
 return periods.filter(p=>allowed.includes(p.status)).map(p=>p.no).sort((a,b)=>a-b);
}
export function normalizedPeriodSelection(value:unknown):number[]{
 if(!Array.isArray(value)||value.length===0||value.length>14||value.some(n=>typeof n!=='number'||!Number.isInteger(n)||n<=0)||new Set(value).size!==value.length)throw Error('Choose between 1 and 14 distinct financial periods.');
 return [...value].sort((a,b)=>a-b);
}

// A later closing balance depends on the earlier one. Never compute/offer a second adjustment
// based on a known unresolved preceding period.
export async function sequentialCloseReadiness(nos:readonly number[],check:(no:number,prefix:number[])=>Promise<string[]>){
 const results:{no:number;problems:string[];deferred?:boolean}[]=[];
 const prefix:number[]=[];
 let blocked=false;
 for(const no of [...nos].sort((a,b)=>a-b)){
  if(blocked){results.push({no,problems:[],deferred:true});continue;}
  prefix.push(no);
  const problems=await check(no,[...prefix]);
  results.push({no,problems});
  if(problems.length)blocked=true;
 }
 return {ready:!blocked,periods:results};
}

type YearPeriods={fy:number;label?:string;periods:readonly {no:number;name:string;status:string}[]};
/** Opening a closed period reopens it, so the same rules apply to "open" and "reopen". */
export function reopensClosedPeriod(action:string,status:string):boolean{return action==='reopen'||(action==='open'&&status==='closed');}
/**
 * Reopening a period changes every later closing balance. Periods closed (or locked) after it must be
 * reopened in the same request, or first when they sit in a later financial year. `reopening` holds the
 * "fy-no" keys of the periods being reopened by this request.
 */
export function laterClosedPeriods(years:readonly YearPeriods[],fy:number,no:number,reopening:ReadonlySet<string>):string[]{
 const out:string[]=[];
 for(const y of [...years].sort((a,b)=>a.fy-b.fy)){
  if(y.fy<fy)continue;
  for(const p of [...y.periods].sort((a,b)=>a.no-b.no)){
   if(y.fy===fy&&p.no<=no)continue;
   if(!['closed','locked'].includes(p.status)||reopening.has(y.fy+'-'+p.no))continue;
   out.push(y.fy===fy?p.name:p.name+' ('+(y.label||'FY '+y.fy)+')');
  }
 }
 return out;
}
