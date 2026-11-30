import {useEffect,useRef,useState,type RefObject} from 'react';
import { COMPACT_WORKSPACE_WIDTH, MIN_WORKSPACE_HEIGHT } from '../lib/interfacePreferences';

export function isCompactWorkspace(width:number,threshold=COMPACT_WORKSPACE_WIDTH){return !Number.isFinite(width)||width<threshold;}
export function availableWorkspaceHeight(bottom:number,top:number,reserve=16){
    if(!Number.isFinite(bottom)||!Number.isFinite(top))return MIN_WORKSPACE_HEIGHT;
    return Math.max(MIN_WORKSPACE_HEIGHT,Math.floor(bottom-Math.max(0,top)-Math.max(0,reserve)));
}

/** Measure available workspace width, not the full device viewport (which may include a sidebar). */
export function useCompactWorkspace(ref:RefObject<HTMLElement|null>,threshold=COMPACT_WORKSPACE_WIDTH){
    const [compact,setCompact]=useState(true);
    useEffect(()=>{
        const el=ref.current;if(!el)return;
        const measure=()=>setCompact(isCompactWorkspace(el.clientWidth,threshold));
        measure();
        if(typeof ResizeObserver==='undefined'){
            window.addEventListener('resize',measure);
            return ()=>window.removeEventListener('resize',measure);
        }
        const observer=new ResizeObserver(measure);observer.observe(el);
        return ()=>observer.disconnect();
    },[ref,threshold]);
    return compact;
}

/** Bounded workspace height accounts for the actual shell offset, including additional headers. */
export function useWorkspaceHeight(ref:RefObject<HTMLElement|null>,bottomReserve=16){
    const [height,setHeight]=useState<number|undefined>();
    const frame=useRef(0);
    useEffect(()=>{
        const el=ref.current;if(!el)return;
        const measure=()=>{
            cancelAnimationFrame(frame.current);
            frame.current=requestAnimationFrame(()=>{
                const viewport=window.visualViewport;
                const bottom=viewport?viewport.height+viewport.offsetTop:window.innerHeight;
                const top=Math.max(0,el.getBoundingClientRect().top);
                // A tiny landscape/keyboard viewport must still permit the outer shell to scroll.
                setHeight(availableWorkspaceHeight(bottom,top,bottomReserve));
            });
        };
        measure();
        window.addEventListener('resize',measure);
        window.visualViewport?.addEventListener('resize',measure);
        const parent=el.parentElement;
        const observer=typeof ResizeObserver!=='undefined'&&parent?new ResizeObserver(measure):null;
        if(parent)observer?.observe(parent);
        return ()=>{cancelAnimationFrame(frame.current);observer?.disconnect();window.removeEventListener('resize',measure);window.visualViewport?.removeEventListener('resize',measure);};
    },[ref,bottomReserve]);
    return height;
}
