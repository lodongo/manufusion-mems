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
