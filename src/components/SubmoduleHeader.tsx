import { NavigationIcon } from './NavigationIcon';
import { useEffect, useId, useRef, useState } from 'react';
import { Menu, type LucideIcon } from 'lucide-react';

export interface SubmoduleMenuItem {
    key: string;
    label: string;
    Icon: LucideIcon;
    disabled?: boolean;
    hint?: string;
}
export interface SubmoduleHeaderProps {
    title: string;
    Icon?: LucideIcon;
    items: readonly SubmoduleMenuItem[];
    current?: string;
    onSelect: (key: string) => void;
    contextKey?: string;
}

/** Compact theme-aware navigation. The caller supplies already-authorized items. */
export default function SubmoduleHeader({ title, Icon, items, current, onSelect, contextKey }: SubmoduleHeaderProps) {
    const [open, setOpen] = useState(false);
    const id = useId();
    const root = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLElement>(null);
    const close = (restore = true) => {
        setOpen(false);
        if (restore) trigger.current?.focus();
    };
    useEffect(() => { setOpen(false); }, [contextKey, current, title]);
    useEffect(() => {
        if (!open) return;
        const active = list.current?.querySelector<HTMLButtonElement>('button[aria-current="page"]:not(:disabled)')
            ?? list.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
        active?.focus();
        const outside = (event: PointerEvent) => {
            if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
        };
        const keyboard = (event: KeyboardEvent) => {
            if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
        };
        document.addEventListener('pointerdown', outside);
        document.addEventListener('keydown', keyboard);
        return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', keyboard); };
    }, [open]);
    return <div ref={root} className='relative mb-3 min-w-0 text-ink' onBlur={event=>{
        if (event.relatedTarget instanceof Node && !root.current?.contains(event.relatedTarget)) setOpen(false);
    }}>
        <header className='flex min-h-12 items-center gap-2 border-b border-line pb-2'>
            {Icon && <Icon aria-hidden className='h-5 w-5 shrink-0 text-brand'/>}
            <h1 className='min-w-0 flex-1 text-base font-bold'>{title}</h1>
            {items.length > 0 && <button ref={trigger} type='button' aria-label={(open?'Close ':'Open ')+title+' menu'} aria-expanded={open} aria-controls={open?id:undefined} title={title+' menu'} onClick={()=>open?close():setOpen(true)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><Menu aria-hidden className='h-6 w-6'/></button>}
        </header>
        {open && <nav ref={list} id={id} aria-label={title+' menu'} className='absolute right-0 top-full z-30 mt-1 max-h-[60dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-1 shadow-lg' onKeyDown={event=>{
            if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
            const buttons=Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]);
            if (!buttons.length) return;
            event.preventDefault();
            const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
            const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:event.key==='ArrowDown'?(index+1)%buttons.length:(index<1?buttons.length-1:index-1);
            buttons[next]?.focus();
        }}>
            {items.map(item=><button type='button' key={item.key} disabled={item.disabled} aria-current={current===item.key?'page':undefined} onClick={()=>{close();onSelect(item.key);}} className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 ${current===item.key?'bg-page font-semibold text-brand':'text-ink hover:bg-page'}`}>
                <NavigationIcon path={item.key} label={item.label} fallback={item.Icon} code={contextKey} compact/><span className='min-w-0 flex-1 break-words'>{item.label}{item.hint&&<span className='mt-0.5 block text-xs font-normal text-muted'>{item.hint}</span>}</span>{current===item.key&&<span className='h-2 w-2 shrink-0 rounded-full bg-brand' aria-hidden/>}
            </button>)}
        </nav>}
    </div>;
}
