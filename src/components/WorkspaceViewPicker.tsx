import {useId,useRef,useState} from 'react';
import {Check,Menu,X} from 'lucide-react';
import {createPortal} from 'react-dom';
import {useModalLifecycle} from './useModalLifecycle';

export type WorkspaceView<T extends string>={value:T;label:string;count?:number};
/** Replaces a row of status tabs or a persistent navigation rail with one visible current view and an explicit menu.
 * No option is synthesized; caller supplies authorized views and owns routing/state. */
export function WorkspaceViewPicker<T extends string>({label,value,options,onChange}:{label:string;value:T;options:readonly WorkspaceView<T>[];onChange:(value:T)=>void}){
 const [open,setOpen]=useState(false),id=useId();
 const panel=useRef<HTMLDivElement>(null),close=useRef<HTMLButtonElement>(null);
 const z=useModalLifecycle(open,panel,()=>setOpen(false),close);
 const current=options.find(o=>o.value===value);
 return <div className='min-w-0' data-workspace-view-picker>
  <button type='button' aria-label={'Choose '+label} aria-haspopup='dialog' aria-expanded={open} onClick={()=>setOpen(true)} className='flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>
   <Menu aria-hidden className='h-5 w-5 shrink-0 text-brand'/><span className='min-w-0 flex-1'><span className='block text-[10px] font-medium uppercase tracking-wide text-muted'>{label}</span><span className='block truncate text-sm font-semibold text-ink'>{current?.label??'Choose view'}</span></span>{current?.count!==undefined&&<span className='rounded-full bg-brand/10 px-2 py-1 text-xs font-semibold tabular-nums text-brand'>{current.count}</span>}
  </button>
  {open&&createPortal(<div className='fixed inset-0 flex items-end justify-center bg-black/60 sm:items-center sm:p-4' style={{zIndex:z}} onClick={()=>setOpen(false)}>
   <div ref={panel} role='dialog' aria-modal='true' aria-labelledby={id} tabIndex={-1} onClick={e=>e.stopPropagation()} className='flex max-h-[85dvh] w-full max-w-md flex-col rounded-t-2xl border border-line bg-panel text-ink shadow-2xl sm:rounded-2xl'>
    <div className='flex shrink-0 items-center gap-2 border-b border-line p-3'><h2 id={id} className='min-w-0 flex-1 text-base font-semibold'>{label}</h2><button ref={close} type='button' aria-label='Close views' onClick={()=>setOpen(false)} className='flex h-11 w-11 items-center justify-center rounded-lg border border-line'><X className='h-5 w-5'/></button></div>
    <div className='min-h-0 overflow-y-auto overscroll-contain p-2 pb-[max(8px,env(safe-area-inset-bottom))]'>
     {options.map(o=><button key={o.value} type='button' aria-current={o.value===value?'page':undefined} onClick={()=>{setOpen(false);if(o.value!==value)onChange(o.value);}} className={'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand '+(o.value===value?'bg-brand/10 font-semibold text-brand':'text-ink hover:bg-page')}><span className='min-w-0 flex-1 break-words'>{o.label}</span>{o.count!==undefined&&<span className='text-xs tabular-nums text-muted'>{o.count}</span>}{o.value===value&&<Check aria-hidden className='h-5 w-5 shrink-0 text-brand'/>}</button>)}
    </div>
   </div></div>,document.body)}
 </div>;
}
