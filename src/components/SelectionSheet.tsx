import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Search, X } from 'lucide-react';
import { useModalLifecycle } from './useModalLifecycle';

import { confirmableOption, filterSelectionOptions, type SelectionOption } from '../lib/selectionPolicy';
export type { SelectionOption } from '../lib/selectionPolicy';

/** Standard single-choice sheet. No value is committed until Confirm is pressed. */
export default function SelectionSheet({ title, options, selected, onConfirm, onCancel }: {
    title: string; options: readonly SelectionOption[]; selected: string; onConfirm:(value:string)=>void; onCancel:()=>void;
}) {
    const id=useId();
    const [pending,setPending]=useState<string|null>(()=>confirmableOption(options,selected)?selected:null);
    const [query,setQuery]=useState('');
    const [searchVisible,setSearchVisible]=useState(false);
    const panel=useRef<HTMLDivElement>(null);
    const close=useRef<HTMLButtonElement>(null);
    const search=useRef<HTMLInputElement>(null);
    const list=useRef<HTMLDivElement>(null);
    const z=useModalLifecycle(true,panel,onCancel,close);
    useEffect(()=>{if(searchVisible)search.current?.focus();},[searchVisible]);
    const staged=confirmableOption(options,pending);
    const filtered=useMemo(()=>filterSelectionOptions(options,query),[options,query]);
    return createPortal(<div className='fixed inset-0 flex items-end justify-center bg-black/60 pt-[max(4dvh,12px)] sm:items-center sm:p-5' style={{zIndex:z}} role='presentation' onClick={onCancel}>
        <div ref={panel} tabIndex={-1} role='dialog' aria-modal='true' aria-labelledby={id+'-title'} onClick={e=>e.stopPropagation()} className='flex h-[min(88dvh,760px)] min-h-0 w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-line bg-page text-ink shadow-2xl sm:h-[min(84dvh,720px)] sm:rounded-2xl'>
            <header className='flex shrink-0 items-center justify-between gap-2 border-b border-line p-3'>
                <h2 id={id+'-title'} className='min-w-0 flex-1 break-words text-base font-semibold'>{title}</h2>
                <button ref={close} type='button' aria-label='Close selector' onClick={onCancel} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><X aria-hidden className='h-5 w-5'/></button>
            </header>
            <div className='shrink-0 p-3'>
                {searchVisible?<label className='flex min-h-12 items-center gap-2 rounded-xl border border-line bg-panel px-3'><Search aria-hidden className='h-5 w-5 shrink-0 text-muted'/><input ref={search} type='search' aria-label={'Search '+title} value={query} onChange={e=>setQuery(e.target.value)} placeholder='Search names or codes…' className='min-w-0 flex-1 bg-transparent text-base text-ink placeholder:text-muted outline-none'/><button type='button' aria-label='Hide search' onClick={()=>{setSearchVisible(false);setQuery('');close.current?.focus();}} className='flex h-11 w-11 items-center justify-center rounded-lg text-muted'><X aria-hidden className='h-4 w-4'/></button></label>:<button type='button' onClick={()=>setSearchVisible(true)} className='flex min-h-11 w-full items-center gap-2 rounded-xl border border-line bg-panel px-3 text-left text-sm'><Search aria-hidden className='h-4 w-4 text-muted'/>Search (optional) · tap to type</button>}
                <p aria-live='polite' className='mt-2 px-1 text-xs text-muted'>{filtered.length} of {options.length} options · choose, then confirm</p>
            </div>
            <div ref={list} role='listbox' aria-label={title} className='min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3' onKeyDown={e=>{
                if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
                const nodes=Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]);if(!nodes.length)return;e.preventDefault();
                const i=nodes.indexOf(document.activeElement as HTMLButtonElement);nodes[e.key==='Home'?0:e.key==='End'?nodes.length-1:e.key==='ArrowDown'?(i+1)%nodes.length:(i<1?nodes.length-1:i-1)]?.focus();
            }}>
                {!filtered.length&&<p className='p-4 text-center text-sm text-muted'>No matching options.</p>}
                {filtered.map((o,i)=><button key={o.value+'-'+i} type='button' role='option' aria-selected={pending===o.value} disabled={o.disabled} onClick={()=>setPending(o.value)} className={`mb-1 flex min-h-12 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-40 ${pending===o.value?'border-brand bg-brand/10':'border-transparent active:bg-panel'}`}><span className='min-w-0 flex-1 break-words'>{o.group&&<span className='block text-xs text-muted'>{o.group}</span>}{o.label||'None'}</span>{pending===o.value&&<Check aria-hidden className='h-5 w-5 shrink-0 text-brand'/>}</button>)}
            </div>
            <footer className='shrink-0 border-t border-line bg-page px-3 pt-3 pb-[max(12px,env(safe-area-inset-bottom))]'>
                <p aria-live='polite' className='mb-2 break-words text-xs text-muted'>Pending: {staged?(staged.label||'None'):'Choose an option above'}</p>
                <div className='flex items-center gap-2'><button type='button' aria-label='Cancel selection' onClick={onCancel} className='min-h-12 flex-1 rounded-xl border border-line px-3 text-sm font-semibold'>Cancel</button><button type='button' aria-label='Confirm selection' disabled={!staged} onClick={()=>{if(staged)onConfirm(staged.value);}} className='min-h-12 flex-1 rounded-xl bg-brand px-3 text-sm font-semibold text-onbrand disabled:opacity-40'>Confirm selection</button></div>
            </footer>
        </div>
    </div>,document.body);
}
