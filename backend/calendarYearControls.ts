/** Calendar comparison is based on dates and special-period identity, not a cosmetic rule name. */
export type CalendarPeriodShape={no:number;start:string;end:string;special:boolean;weeks:number|null};
export function sameCalendarPeriods(a:readonly CalendarPeriodShape[],b:readonly CalendarPeriodShape[]):boolean{
 return a.length===b.length&&a.every((p,i)=>p.no===b[i].no&&p.start===b[i].start&&p.end===b[i].end&&p.special===b[i].special&&p.weeks===b[i].weeks);
}
export function budgetPeriodEnabled(p:{special:boolean;budgetEnabled?:boolean}):boolean{return !p.special&&p.budgetEnabled!==false;}
export function budgetYearEnabled(y:{budgetEnabled?:boolean}):boolean{return y.budgetEnabled!==false;}
