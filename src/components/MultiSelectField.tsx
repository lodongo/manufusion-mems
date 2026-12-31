import {useId,useMemo,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Check,ChevronDown,Search,X} from 'lucide-react';
import {useModalLifecycle} from './useModalLifecycle';
import {changeShownSelection,filterSelectionOptions,validateMultiSelection,type SelectionOption} from '../lib/selectionPolicy';

export type MultiSelectionOption=SelectionOption & { detail?:string };

function MultiSelectionSheet({title,options,selected,onConfirm,onCancel}:{title:string;options:readonly MultiSelectionOption[];selected:readonly string[];onConfirm:(values:string[])=>void;onCancel:()=>void}){
    const id=useId(), panel=useRef<HTMLDivElement>(null),close=useRef<HTMLButtonElement>(null);
    const z=useModalLifecycle(true,panel,onCancel,close);
    const [pending,setPending]=useState(()=>[...new Set(selected)]);
    const [query,setQuery]=useState('');
    const shown=useMemo(()=>filterSelectionOptions(options,query),[options,query]);
    const shownSet=new Set(shown.map(o=>o.value));
    const visible=options.filter(o=>shownSet.has(o.value));
    const valid=validateMultiSelection(pending,selected,options);
    const missing=valid.filter(v=>!options.some(o=>o.value===v));
    const toggle=(v:string)=>setPending(p=>p.includes(v)?p.filter(x=>x!==v):[...p,v]);
    return createPortal(<div style={{zIndex:z}} className='fixed inset-0 flex items-end justify-center bg-black/60 sm:items-center sm:p-4' onClick={onCancel}>
        <div ref={panel} tabIndex={-1} role='dialog' aria-modal='true' aria-labelledby={id} onClick={e=>e.stopPropagation()} className='flex h-[min(88dvh,760px)] min-h-0 w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-line bg-page text-ink shadow-2xl sm:rounded-2xl'>
            <header className='flex shrink-0 items-center gap-2 border-b border-line p-3'><h2 id={id} className='min-w-0 flex-1 break-words font-semibold'>{title}</h2><button ref={close} type='button' aria-label='Close selection' onClick={onCancel} className='h-11 w-11 rounded-lg border border-line'><X className='mx-auto h-5 w-5'/></button></header>
            <div className='shrink-0 space-y-2 p-3'>
                <div className='flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3'><Search className='h-4 w-4 text-muted'/><input aria-label={'Search '+title} type='search' value={query} onChange={e=>setQuery(e.target.value)} placeholder='Search names or codes…' className='min-w-0 flex-1 bg-transparent text-ink outline-none'/></div>
                <div className='flex flex-wrap gap-2'><button type='button' disabled={!visible.some(o=>!o.disabled)} onClick={()=>setPending(p=>changeShownSelection(p,visible,true))} className='min-h-11 rounded-lg border border-line px-2 text-xs text-brand disabled:opacity-40'>Select all shown</button><button type='button' onClick={()=>setPending(p=>changeShownSelection(p,visible,false))} className='min-h-11 rounded-lg border border-line px-2 text-xs text-brand'>Clear shown</button><button type='button' onClick={()=>setPending([])} className='min-h-11 rounded-lg border border-line px-2 text-xs text-brand'>Clear all</button></div>
                <p className='text-xs text-muted' aria-live='polite'>{visible.length} of {options.length} options · {valid.length} selected</p>
            </div>
            <div role='group' aria-label={title+' options'} className='min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2'>
                {visible.map(o=><label key={o.value} className={'mb-1 flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-sm '+(pending.includes(o.value)?'border-brand bg-brand/10':'border-line bg-panel')+(o.disabled?' opacity-50':'')}>
                    <input type='checkbox' checked={pending.includes(o.value)} disabled={o.disabled} onChange={()=>toggle(o.value)}/>
                    <span className='min-w-0 flex-1 break-words'>{o.group&&<span className='block text-xs text-muted'>{o.group}</span>}{o.label||o.value}{o.detail&&<span className='block text-xs text-muted'>{o.detail}</span>}</span>
                    {pending.includes(o.value)&&<Check aria-hidden className='h-4 w-4 shrink-0 text-brand'/>}
                </label>)}
                {!visible.length&&<p className='p-3 text-sm text-muted'>No matching options.</p>}
                {missing.length>0&&<div className='space-y-1 border-t border-line pt-2'><p className='text-xs text-muted'>Existing selections no longer listed. Retain or explicitly remove.</p>{missing.map(v=><button key={v} type='button' onClick={()=>toggle(v)} className='flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line px-2 text-sm'><span className='break-all'>{v}</span><X className='h-4 w-4 shrink-0'/></button>)}</div>}
            </div>
            <footer className='shrink-0 border-t border-line p-3 pb-[max(12px,env(safe-area-inset-bottom))]'><div className='flex gap-2'><button type='button' onClick={onCancel} className='min-h-12 flex-1 rounded-xl border border-line text-sm font-semibold'>Cancel</button><button type='button' onClick={()=>onConfirm(valid)} className='min-h-12 flex-1 rounded-xl bg-brand text-sm font-semibold text-onbrand'>Confirm ({valid.length})</button></div></footer>
        </div>
    </div>,document.body);
}

/** Explicit opt-in controlled field: selection changes only on Confirm; no implicit global conversion. */
export default function MultiSelectField({label,options,value,onChange,disabled,required,hint}:{label:string;options:readonly MultiSelectionOption[];value:readonly string[];onChange:(values:string[])=>void;disabled?:boolean;required?:boolean;hint?:ReactNode}){
    const id=useId();
    const [open,setOpen]=useState(false);
    const labels=value.map(v=>options.find(o=>o.value===v)?.label||v);
    return <div className='min-w-0 space-y-1'>
        <label htmlFor={id} className='block text-sm text-soft'>{label}{required?' *':''}</label>
        <button id={id} type='button' aria-haspopup='dialog' aria-expanded={open&&!disabled} aria-describedby={hint?id+'-hint':undefined} disabled={disabled} onClick={()=>setOpen(true)} className='flex min-h-12 w-full items-center gap-2 rounded-xl border border-line bg-panel px-3 text-left text-base text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50'><span className={'min-w-0 flex-1 break-words '+(labels.length?'':'text-muted')}>{labels.length?labels.length+' selected · '+labels.slice(0,2).join(', ')+(labels.length>2?' +'+(labels.length-2):''):'Choose options…'}</span><ChevronDown className='h-5 w-5 shrink-0 text-muted'/></button>
        {hint&&<p id={id+'-hint'} className='text-xs text-muted'>{hint}</p>}
        {open&&!disabled&&<MultiSelectionSheet key={JSON.stringify(value)} title={label} options={options} selected={value} onCancel={()=>setOpen(false)} onConfirm={values=>{onChange(validateMultiSelection(values,value,options));setOpen(false);}}/>}
    </div>;
}
