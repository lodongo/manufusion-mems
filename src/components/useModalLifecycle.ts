import { useEffect, useRef, useState, type RefObject } from 'react';

const layers: symbol[] = [];
let bodyOverflow = '';
let sequence = 0;
const FOCUSABLE = 'button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement) {
    return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el=>el.tabIndex>=0 && !el.closest('[hidden],[inert]') && el.getClientRects().length>0);
}

/** Shared modal lifecycle: last-opened managed overlay owns keyboard and body lock. */
export function useModalLifecycle(active: boolean, panel: RefObject<HTMLElement|null>, dismiss: ()=>void, initial?: RefObject<HTMLElement|null>) {
    const [depth,setDepth] = useState(0);
    const latest=useRef(dismiss);
    latest.current=dismiss;
    useEffect(()=>{
        if(!active || !panel.current) return;
        const id=Symbol('modal');
        const previous=document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if(layers.length===0){bodyOverflow=document.body.style.overflow;document.body.style.overflow='hidden';}
        layers.push(id);
        setDepth(++sequence);
        const top=()=>layers[layers.length-1]===id;
        const root=panel.current;
        const start=()=>{const candidate=initial?.current;return candidate&&!candidate.matches(':disabled')&&candidate.getClientRects().length?candidate:focusables(root)[0]??root;};
        start().focus();
        const key=(event:KeyboardEvent)=>{
            if(!top())return;
            if(event.key==='Escape'){
                event.preventDefault();event.stopImmediatePropagation();latest.current();return;
            }
            if(event.key!=='Tab')return;
            const nodes=focusables(root);
            if(!nodes.length){event.preventDefault();root.focus();return;}
            const index=nodes.indexOf(document.activeElement as HTMLElement);
            if(index<0 || (event.shiftKey&&index===0) || (!event.shiftKey&&index===nodes.length-1)){
                event.preventDefault();nodes[event.shiftKey?nodes.length-1:0].focus();
            }
        };
        const focus=(event:FocusEvent)=>{
            if(top() && event.target instanceof Node && !root.contains(event.target))start().focus();
        };
        window.addEventListener('keydown',key,true);
        document.addEventListener('focusin',focus);
        return ()=>{
            const wasTop=top();
            window.removeEventListener('keydown',key,true);
            document.removeEventListener('focusin',focus);
            const index=layers.indexOf(id);if(index>=0)layers.splice(index,1);
            if(!layers.length){document.body.style.overflow=bodyOverflow;sequence=0;}
            if(wasTop && previous?.isConnected)previous.focus();
        };
    },[active,panel,initial]);
    return 12000+depth;
}
