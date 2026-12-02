import type {CutoffMode} from '../../backend/budgetCycleSetup';
const code=(no:number)=>'R'+String(no).padStart(2,'0');
/** One-line explanation of which reference periods feed suggestions. Shared with the preparation screens. */
export function cutoffSummary(r:{mode:CutoffMode;cutoff:number;configured?:boolean;provisional?:boolean},periods:readonly {no:number;name:string}[]){
 const last=periods.length?periods[periods.length-1].no:0,at=periods.find(p=>p.no===r.cutoff);
 const text=r.cutoff===0?'No actuals — RE for every reference period':r.cutoff>=last?'Actuals for every reference period':'Actuals '+code(periods[0].no)+'–'+code(r.cutoff)+(at?' (to '+at.name+')':'')+', RE '+code(r.cutoff+1)+'–'+code(last);
 return text+' · '+(r.mode==='rolling'?'rolling':'fixed')+(r.configured===false?' (default)':'')+(r.provisional?' · includes periods not yet closed (provisional actuals)':'');
}

