import {useEffect,useRef,useState,type ReactNode} from 'react';
import {CircleDot,Info,CirclePlay,CircleCheck,TriangleAlert,OctagonAlert,ChevronLeft,ChevronRight,type LucideIcon} from 'lucide-react';
import type {PmTone,PmStage} from '../shared/pmWorkspace';

/** Status colours follow the existing PM semantics (amber = attention, red = overdue/blocked, blue = planned/info). Text and icon always accompany colour. */
export const PM_TONE_CLASS:Record<PmTone,string>={
 neutral:'border-line bg-page text-soft',
 info:'border-blue-500/40 bg-blue-500/10 text-blue-600',
 progress:'border-brand/40 bg-brand/10 text-brand',
 success:'border-emerald-600/40 bg-emerald-600/10 text-emerald-600',
 warn:'border-amber-500/40 bg-amber-500/10 text-amber-600',
 danger:'border-red-500/40 bg-red-500/10 text-red-600',
};
export const PM_TONE_ICON:Record<PmTone,LucideIcon>={neutral:CircleDot,info:Info,progress:CirclePlay,success:CircleCheck,warn:TriangleAlert,danger:OctagonAlert};
export const PM_TONE_BAR:Record<PmTone,string>={neutral:'bg-line',info:'bg-blue-500',progress:'bg-brand',success:'bg-emerald-600',warn:'bg-amber-500',danger:'bg-red-500'};

export function PmStatusPill({tone,label,count,compact=false}:{tone:PmTone;label:string;count?:number|null;compact?:boolean}){
 const Icon=PM_TONE_ICON[tone];
 return <span className={'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium '+PM_TONE_CLASS[tone]}><Icon aria-hidden size={compact?12:13} className='shrink-0'/><span className='min-w-0 truncate'>{label}</span>{count!=null&&<b className='tabular-nums'>{count}</b>}</span>;
}

/** Segmented choice with counts. Scrolls horizontally on narrow screens instead of wrapping into a tall block. */
export function PmSegments<T extends string>({value,items,onChange,label}:{value:T;items:readonly {key:T;label:string;count?:number|null;tone?:PmTone;Icon?:LucideIcon}[];onChange:(key:T)=>void;label:string}){
 return <div role='tablist' aria-label={label} className='-mx-1 flex gap-1 overflow-x-auto overscroll-x-contain px-1 pb-1 [scrollbar-width:none]'>{items.map(({key,label,count,tone,Icon})=>{const on=key===value;return <button key={key} type='button' role='tab' aria-selected={on} onClick={()=>onChange(key)} className={'flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand '+(on?'border-brand bg-brand/10 font-semibold text-brand':'border-line bg-panel text-ink hover:bg-page')}>{Icon&&<Icon aria-hidden size={16} className='shrink-0'/>}<span className='whitespace-nowrap'>{label}</span>{count!=null&&<span className={'rounded-full px-1.5 text-xs tabular-nums '+(on?'bg-brand/15':tone?PM_TONE_CLASS[tone]+' border':'bg-page text-soft')}>{count}</span>}</button>;})}</div>;
}

/** Stage purpose, accountable roles and the status vocabulary used on this stage. Collapsible to keep the screen for records. */
export function PmStageIntro({stage,actLabel,reason,children}:{stage:PmStage;actLabel:string;reason?:string;children?:ReactNode}){
 const [open,setOpen]=useState(false);
 return <section className='rounded-2xl border border-line bg-panel p-3'>
  <div className='flex items-start gap-3'>
   <span aria-hidden className='flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-sm font-bold text-brand'>{stage.step}</span>
   <div className='min-w-0 flex-1'>
    <h2 className='text-sm font-semibold text-ink'>{stage.label}</h2>
    <p className='text-xs text-soft'>{stage.owner} · <span className={reason?'text-amber-600':'text-emerald-600'}>{actLabel}</span></p>
   </div>
   <button type='button' aria-expanded={open} onClick={()=>setOpen(v=>!v)} className='min-h-11 shrink-0 rounded-lg px-2 text-xs font-medium text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>{open?'Hide guide':'Guide'}</button>
  </div>
  <div className='mt-2 flex flex-wrap gap-1.5' aria-label='Statuses in this stage'>{stage.statuses.map(s=><PmStatusPill key={s.code} tone={s.tone} label={s.label} compact/>)}</div>
  {open&&<div className='mt-2 space-y-1 border-t border-line pt-2 text-sm text-soft'><p>{stage.purpose}</p>{reason&&<p className='text-amber-600'>{reason}</p>}{children}</div>}
 </section>;
}

export function PmWeekSwitcher({from,through,zone,onPrev,onNext,onCurrent,isCurrent,disabled=false}:{from:string;through:string;zone?:string;onPrev:()=>void;onNext:()=>void;onCurrent:()=>void;isCurrent:boolean;disabled?:boolean}){
 const btn='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-panel text-ink hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50';
 return <div className='flex items-center gap-2'><button type='button' className={btn} aria-label='Previous week' disabled={disabled} onClick={onPrev}><ChevronLeft size={18}/></button><button type='button' disabled={disabled||isCurrent} onClick={onCurrent} className='min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-panel px-2 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><span className='block text-sm font-semibold tabular-nums text-ink'>{from} – {through}</span><span className='block text-xs text-soft'>{isCurrent?'Current maintenance week':'Tap for current week'}{zone?' · '+zone:''}</span></button><button type='button' className={btn} aria-label='Next week' disabled={disabled} onClick={onNext}><ChevronRight size={18}/></button></div>;
}

/** Renders long lists progressively: the next slice is added only when the end of the list scrolls into view. */
export function useLazySlice<T>(items:readonly T[],step=30){
 const [limit,setLimit]=useState(step),sentinel=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{setLimit(step);},[items.length,step]);
 useEffect(()=>{const el=sentinel.current;if(!el||limit>=items.length||typeof IntersectionObserver==='undefined')return;const io=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))setLimit(n=>Math.min(items.length,n+step));},{rootMargin:'400px 0px'});io.observe(el);return()=>io.disconnect();},[limit,items.length,step]);
 const more=items.length-limit;
 const footer:ReactNode=more>0?<div ref={sentinel} className='py-2 text-center text-xs text-soft'><button type='button' className='min-h-11 rounded-lg px-3 text-brand' onClick={()=>setLimit(n=>Math.min(items.length,n+step))}>Show {Math.min(step,more)} more of {more}</button></div>:null;
 return {visible:items.slice(0,limit),footer};
}

export function PmRestricted({title,reason}:{title:string;reason:string}){
 return <section className='rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4' role='status'><p className='flex items-center gap-2 font-semibold text-ink'><TriangleAlert aria-hidden size={18} className='text-amber-600'/>{title}</p><p className='mt-1 text-sm text-soft'>{reason}</p></section>;
}
