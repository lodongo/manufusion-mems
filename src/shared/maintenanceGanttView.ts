import { activitySteps, addDays, type Scheduled } from './maintenanceWindowPlan';

export type SortLevel='orders'|'activities'|'tasks';
export type SortBy='sequence'|'name'|'start'|'duration'|'code';
export type SortRule={by:SortBy;desc:boolean};
export type ChartSort=Record<SortLevel,SortRule>;
export const defaultChartSort:ChartSort={
    orders:{by:'start',desc:false},activities:{by:'sequence',desc:false},tasks:{by:'sequence',desc:false}
};
type SortItem={title:string;code?:string;start:number|null;hours:number;seq:number};
const natural=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});

// Sort a copy for presentation. Never pass a view permutation to the scheduler or step checks.
export function displayOrder<T extends SortItem>(items:readonly T[],rule:SortRule){
    return [...items].sort((a,b)=>{
        if(rule.by==='start'&&(a.start===null)!==(b.start===null))return a.start===null?1:-1;
        const cmp=rule.by==='name'?natural.compare(a.title,b.title):
            rule.by==='code'?natural.compare(a.code||'',b.code||''):
            rule.by==='duration'?a.hours-b.hours:
            rule.by==='start'?(a.start??0)-(b.start??0):a.seq-b.seq;
        return (rule.desc?-cmp:cmp)||a.seq-b.seq;
    });
}
type StepSource={steps?:string[];stepHours?:number[];stepsDone?:Array<{index:number}>};
export function taskBars(activity:StepSource,slot:Pick<Scheduled,'hours'|'start'>,sort:SortRule){
    const checked=new Set(activity.stepsDone?.map(d=>d.index));
    const steps=activity.steps||[],weights=activity.stepHours||[];
    const estimated=!steps.every((_,index)=>Number.isFinite(weights[index])&&weights[index]>0);
    // Keep original step indices and times attached while the labels move.
    return displayOrder(activitySteps(slot.start,slot.hours,steps,estimated?[]:weights).map(s=>({
        ...s,seq:s.index,done:checked.has(s.index-1),estimated
    })),sort);
}
export function rotaWeek(day:string,firstDay:number){
    const weekday=new Date(day+'T00:00:00Z').getUTCDay();
    return addDays(day,-((weekday-firstDay+7)%7));
}
export function chartDelta(x:number,y:number,rotated:boolean){
    return rotated?y:x;
}
