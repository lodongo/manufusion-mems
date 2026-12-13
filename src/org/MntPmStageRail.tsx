import {useEffect,useRef} from 'react';
import {ClipboardList,Layers,Send,CalendarClock,Smartphone,ClipboardCheck,Lock,type LucideIcon} from 'lucide-react';
import {PM_STAGES,type PmStageId,type PmStageCounts,type PmAccess} from '../shared/pmWorkspace';
import {PM_TONE_BAR} from './mntPmUi';

export const PM_STAGE_ICONS:Record<PmStageId,LucideIcon>={schedules:ClipboardList,staging:Layers,calling:Send,scheduling:CalendarClock,execution:Smartphone,closing:ClipboardCheck};

/** Lifecycle rail: one chip per stage the user may see, in process order, with live counts. Locked stages say why. */
export default function MntPmStageRail({current,counts,access,onSelect}:{current:string;counts:PmStageCounts;access:Record<string,PmAccess>;onSelect:(id:PmStageId)=>void}){
 const list=useRef<HTMLOListElement>(null);
 const stages=PM_STAGES.filter(s=>access[s.id]?.view);
 useEffect(()=>{const el=list.current?.querySelector<HTMLElement>('[aria-current="step"]');el?.scrollIntoView({block:'nearest',inline:'center',behavior:'smooth'});},[current]);
 return <nav aria-label='Preventive maintenance lifecycle' className='min-w-0'>
  <ol ref={list} className='-mx-1 flex snap-x items-stretch gap-1 overflow-x-auto overscroll-x-contain px-1 pb-2 [scrollbar-width:none]'>
   {stages.map((s,i)=>{const Icon=PM_STAGE_ICONS[s.id],c=counts[s.id],on=current===s.id,a=access[s.id],locked=!a?.act;
    return <li key={s.id} className='flex snap-start items-center lg:min-w-0 lg:flex-1'>
     {i>0&&<span aria-hidden className='mx-0.5 h-px w-2 shrink-0 bg-line sm:w-4'/>}
     <button type='button' aria-current={on?'step':undefined} title={locked&&a?.reason?a.reason:s.purpose} onClick={()=>onSelect(s.id)}
      className={'relative flex min-h-[3.75rem] w-[6.25rem] shrink-0 flex-col lg:w-auto lg:min-w-0 lg:flex-1 justify-between overflow-hidden rounded-xl border px-2 py-1.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand '+(on?'border-brand bg-brand/10':'border-line bg-panel hover:bg-page')}>
      <span className={'absolute inset-x-0 top-0 h-1 '+PM_TONE_BAR[c?.tone||'neutral']} aria-hidden/>
      <span className='flex items-center gap-1 pt-0.5'>
       <span className={'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold '+(on?'bg-brand text-onbrand':'bg-page text-soft')}>{s.step}</span>
       <Icon aria-hidden size={14} className={on?'text-brand':'text-soft'}/>
       {locked&&<Lock aria-label='View only' size={12} className='ml-auto text-muted'/>}
      </span>
      <span className={'block truncate text-xs font-semibold '+(on?'text-brand':'text-ink')}>{s.short}</span>
      <span className='flex items-baseline gap-1 text-xs text-soft'>{c?.value!=null&&<b className='text-sm tabular-nums text-ink'>{c.value}</b>}<span className='truncate'>{c?.note||' '}</span></span>
     </button>
    </li>;})}
  </ol>
 </nav>;
}
