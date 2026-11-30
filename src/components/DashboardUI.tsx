import {useState,type ReactNode,type CSSProperties} from 'react';
import {ChevronRight} from 'lucide-react';

export function DashboardPanel({title,icon,actions,description,children,className=''}:{
    title:string;icon?:ReactNode;actions?:ReactNode;description?:ReactNode;children:ReactNode;className?:string;
}){
    return <section className={'min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3 sm:p-4 '+className}>
        <div className='flex flex-wrap items-center justify-between gap-2'>
            <div className='flex min-w-0 flex-1 items-center gap-2'>{icon&&<span aria-hidden className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brandsoft'>{icon}</span>}<h2 className='min-w-0 break-words text-sm font-semibold text-ink'>{title}</h2></div>
            {actions&&<div className='flex max-w-full flex-wrap items-center gap-2'>{actions}</div>}
        </div>
        {description&&<p className='text-xs text-muted'>{description}</p>}
        {children}
    </section>;
}

export function DashboardFigure({value,caption}:{value:string;caption?:string}){
    return <div className='min-w-0'><strong className='block break-words text-2xl font-semibold tabular-nums text-ink'>{value}</strong>{caption&&<p className='text-sm text-muted'>{caption}</p>}</div>;
}

/** Presentation only: the module owns metric definitions, comparisons, thresholds and permissions. */
export function DashboardMetric({label,value,description,previous,target,status,accent,valueColor,danger=false,onClick}:{
    label:string;value:string;description?:string;previous?:string;target?:string;status?:string;accent?:string;valueColor?:string;danger?:boolean;onClick?:()=>void;
}){
    const cls='min-w-0 rounded-xl border bg-panel p-3 text-left '+(danger?'border-red-500/40':'border-line');
    const style:CSSProperties=accent?{borderTop:'3px solid '+accent}:{};
    const body=<>
        <div className='flex min-w-0 items-start gap-1'><span className='min-w-0 flex-1 break-words text-xs font-medium leading-tight text-soft'>{label}</span>{onClick&&<ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-muted'/>}</div>
        <p className={'mt-1 break-words text-xl font-bold tabular-nums sm:text-2xl '+(danger?'text-red-400':'text-ink')} style={valueColor?{color:valueColor}:undefined}>{value}</p>
        {description&&<p className='mt-1 break-words text-xs text-soft'>{description}</p>}
        {previous&&<p className='mt-1 text-xs text-soft'>Previous: {previous}</p>}
        {target&&<p className='mt-1 text-xs text-soft'>Target: {target}</p>}
        {status&&<p className='mt-1 break-words text-xs font-semibold' style={valueColor?{color:valueColor}:undefined}>{status}</p>}
    </>;
    return onClick?<button type='button' onClick={onClick} style={style} className={cls+' min-h-11 w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand hover:bg-page'}>{body}</button>:<article style={style} className={cls}>{body}</article>;
}

export type DashboardBarItem={key:string;label:string;value:number;display:string;note?:string;color?:string;className?:string};
/** Only the visual bar extent is normalized. Displayed values and drill-down keys are supplied by the module. */
export function barExtent(value:number,max:number):number{
    return Number.isFinite(value)&&Number.isFinite(max)&&max>0?Math.min(100,Math.max(0,100*value/max)):0;
}
export function DashboardBars({items,onPick,selected,mobileLimit,empty='No recorded values.'}:{
    items:readonly DashboardBarItem[];onPick?:(key:string)=>void;selected?:string;mobileLimit?:number;empty?:string;
}){
    const [expanded,setExpanded]=useState(false);
    const max=items.reduce((m,item)=>Number.isFinite(item.value)?Math.max(m,item.value):m,1);
    if(!items.length)return <p className='text-sm text-muted'>{empty}</p>;
    return <div className='min-w-0 space-y-1.5'>
        {items.map((item,i)=>{
            const cls=(!expanded&&mobileLimit!==undefined&&i>=mobileLimit?'hidden md:block':'block')+' w-full min-w-0 rounded-lg p-1 text-left '+(selected===item.key?'ring-2 ring-brand':'');
            const body=<><div className='flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-xs sm:text-sm'><span className='min-w-0 break-words text-ink'>{item.label}</span><span className='min-w-0 break-words font-semibold tabular-nums text-ink'>{item.display}{item.note&&<span className='ml-1 text-xs font-normal text-muted'>{item.note}</span>}</span></div>
            <div aria-hidden className='mt-1 h-2 overflow-hidden rounded-full bg-page'><div className={'h-full rounded-full '+(item.className??'bg-brand')} style={{width:barExtent(item.value,max)+'%',background:item.color}}/></div></>;
            return onPick?<button key={item.key} type='button' aria-pressed={selected!==undefined?selected===item.key:undefined} onClick={()=>onPick(item.key)} className={cls+' min-h-11 hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'}>{body}</button>:<div key={item.key} className={cls}>{body}</div>;
        })}
        {mobileLimit!==undefined&&items.length>mobileLimit&&<button type='button' aria-expanded={expanded} className='min-h-11 w-full rounded-lg border border-line px-2 text-xs font-semibold text-brand md:hidden' onClick={()=>setExpanded(v=>!v)}>{expanded?'Show fewer':'Show all '+items.length+' categories'}</button>}
    </div>;
}

export function DashboardFilters({label,children,className=''}:{label:string;children:ReactNode;className?:string}){
    return <section aria-label={label} className={'grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 '+className}>{children}</section>;
}
