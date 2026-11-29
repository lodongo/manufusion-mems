/** Calendar comparison is based on dates and special-period identity, not a cosmetic rule name. */
export type CalendarPeriodShape={no:number;start:string;end:string;special:boolean;weeks:number|null};
export function sameCalendarPeriods(a:readonly CalendarPeriodShape[],b:readonly CalendarPeriodShape[]):boolean{
 return a.length===b.length&&a.every((p,i)=>p.no===b[i].no&&p.start===b[i].start&&p.end===b[i].end&&p.special===b[i].special&&p.weeks===b[i].weeks);
}
export function budgetPeriodEnabled(p:{special:boolean;budgetEnabled?:boolean}):boolean{return !p.special&&p.budgetEnabled!==false;}
export function budgetYearEnabled(y:{budgetEnabled?:boolean}):boolean{return y.budgetEnabled!==false;}

/** Display semantics only: posting status and planning eligibility are independent. */
export function calendarYearDisplayStatus(y:{status:string;periods:readonly {status:string}[]}):string{
 if(y.status==='draft'||!y.periods.length)return 'draft';
 if(y.status==='closed'||y.periods.every(p=>p.status==='locked'))return 'closed';
 if(y.periods.every(p=>p.status==='closed'||p.status==='locked'))return 'periods_closed';
 if(y.periods.some(p=>p.status==='closing'))return 'closing';
 if(y.periods.some(p=>p.status==='open'))return 'active';
 if(y.periods.every(p=>p.status==='future'))return 'future';
 return 'active';
}
export function calendarBudgetDisplay(y:{status:string;budgetEnabled?:boolean;periods:readonly {special:boolean;budgetEnabled?:boolean}[]}):boolean{
 return y.status!=='draft'&&y.budgetEnabled!==false&&y.periods.some(budgetPeriodEnabled);
}
