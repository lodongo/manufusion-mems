// Consecutive period close: pure helpers shared by the close preview, the close request and its approval.
//
// Balances are cumulative, so an inventory adjustment posted in an earlier period also corrects every later period.
// When several periods close together, each later period therefore needs only the part of its difference that the
// earlier adjustments do not already cover. Amounts are integer cents throughout.

export type DiffLine={ccId:string;glCode:string;diffC:number};
export type PeriodDiffs={no:number;lines:readonly DiffLine[]};
export type PeriodAdjustment={no:number;lines:DiffLine[];totalC:number};

const key=(l:{ccId:string;glCode:string})=>l.ccId+'|'+l.glCode;

/** Adjustment each period needs once earlier adjustments in the same chain are posted. Periods in ascending order. */
export function chainAdjustments(periods:readonly PeriodDiffs[]):PeriodAdjustment[]{
 const covered=new Map<string,number>();
 const out:PeriodAdjustment[]=[];
 for(const p of [...periods].sort((a,b)=>a.no-b.no)){
  const lines:DiffLine[]=[];
  const seen=new Set<string>();
  for(const l of p.lines){
   if(!Number.isSafeInteger(l.diffC))throw Error('Inventory difference is not a whole number of cents.');
   const k=key(l);
   if(seen.has(k))throw Error('Duplicate inventory line '+k+'.');
   seen.add(k);
   const residual=l.diffC-(covered.get(k)??0);
   if(residual!==0)lines.push({ccId:l.ccId,glCode:l.glCode,diffC:residual});
  }
  // A key that an earlier adjustment corrected but has no difference now was over-corrected: reverse it.
  for(const [k,c] of covered)if(c!==0&&!seen.has(k)){const [ccId,glCode]=k.split('|');lines.push({ccId,glCode,diffC:-c});}
  for(const l of lines)covered.set(key(l),(covered.get(key(l))??0)+l.diffC);
  lines.sort((a,b)=>key(a).localeCompare(key(b)));
  out.push({no:p.no,lines,totalC:lines.reduce((s,l)=>s+Math.abs(l.diffC),0)});
 }
 return out;
}

/** True when the residual differences found at approval are exactly the ones that were approved. */
export function sameAdjustment(found:readonly DiffLine[],approved:readonly DiffLine[]):boolean{
 const a=found.filter(l=>l.diffC!==0),b=approved.filter(l=>l.diffC!==0);
 if(a.length!==b.length)return false;
 const m=new Map(b.map(l=>[key(l),l.diffC]));
 return a.every(l=>m.get(key(l))===l.diffC);
}

export type TbRow={glCode:string;ccId:string;statement:string;open:number;close:number};
/**
 * Starting balance check: every opening balance of a period equals the closing balance of the period before it.
 * Within a year every account carries forward; across a year end only balance sheet accounts do, and the profit or
 * loss of the earlier year is carried as retained earnings (or the "earlier years" line until the year-end close).
 */
export function carryForwardIssues(prev:readonly TbRow[]|null,cur:readonly TbRow[],sameYear:boolean):string[]{
 const issues:string[]=[];
 const opening=new Map<string,number>();
 for(const r of cur)if(r.open!==0)opening.set(r.glCode+'|'+r.ccId,(opening.get(r.glCode+'|'+r.ccId)??0)+r.open);
 const totalOpen=cur.reduce((s,r)=>s+r.open,0);
 if(totalOpen!==0)issues.push('Opening balances do not net to zero (difference '+(totalOpen/100).toFixed(2)+').');
 if(!prev)return issues;
 const closing=new Map<string,number>();
 let plClose=0;
 for(const r of prev){
  if(!sameYear&&r.statement==='PL'){plClose+=r.close;continue;}
  if(r.close!==0)closing.set(r.glCode+'|'+r.ccId,(closing.get(r.glCode+'|'+r.ccId)??0)+r.close);
 }
 const EARLIER='(earlier years)|';
 for(const k of new Set([...opening.keys(),...closing.keys()])){
  if(k===EARLIER)continue;
  const d=(opening.get(k)??0)-(closing.get(k)??0);
  if(d!==0&&issues.length<6)issues.push('Opening balance of '+k.split('|').filter(Boolean).join(' / ')+' differs from the previous closing balance by '+(d/100).toFixed(2)+'.');
 }
 // Across a year end the earlier year's profit or loss moves to the "earlier years" line until its year-end close.
 const moved=(opening.get(EARLIER)??0)-(closing.get(EARLIER)??0);
 if(moved!==(sameYear?0:plClose))issues.push('Profit or loss carried from the earlier year does not agree with its closing result (difference '+((moved-(sameYear?0:plClose))/100).toFixed(2)+').');
 return issues;
}

/** Selection rule for consecutive closing: from the first period not yet closed, with no gaps. */
export function consecutiveCloseProblem(periods:readonly {no:number;status:string;special?:boolean}[],nos:readonly number[]):string{
 const sorted=[...nos].sort((a,b)=>a-b);
 const pending=[...periods].filter(p=>!['closed','locked'].includes(p.status)).sort((a,b)=>a.no-b.no);
 if(!sorted.length)return 'Choose at least one period.';
 for(let i=0;i<sorted.length;i++){
  if(pending[i]?.no!==sorted[i])return 'Periods close consecutively: include '+(pending[i]?'P'+String(pending[i].no).padStart(2,'0'):'the earlier periods')+' and every period up to P'+String(sorted[sorted.length-1]).padStart(2,'0')+'.';
 }
 return '';
}

/** Periods to select when closing "through" a period: every period not yet closed up to it. */
export function closeThrough(periods:readonly {no:number;status:string}[],through:number):number[]{
 return periods.filter(p=>p.no<=through&&['open','closing'].includes(p.status)).map(p=>p.no).sort((a,b)=>a-b);
}
