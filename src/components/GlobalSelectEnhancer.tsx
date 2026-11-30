import { useEffect, useState } from 'react';
import SelectionSheet, { type SelectionOption } from './SelectionSheet';
import { canEnhanceSingleSelect, confirmableOption } from '../lib/selectionPolicy';

type Target = { select: HTMLSelectElement; title: string; options: SelectionOption[]; value: string; revision: number };

function optionsOf(select: HTMLSelectElement): SelectionOption[] {
    return Array.from(select.options).map(option=>({
        value:option.value, label:option.label||option.textContent||option.value,
        group:option.parentElement instanceof HTMLOptGroupElement?option.parentElement.label:'',
        disabled:option.disabled || (option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled),
    }));
}
function titleOf(select: HTMLSelectElement): string {
    return (select.getAttribute('aria-label') || select.labels?.[0]?.textContent || 'Choose option').trim().slice(0,100);
}
function eligible(select: HTMLSelectElement) {
    return canEnhanceSingleSelect({connected:select.isConnected,disabled:select.matches(':disabled'),multiple:select.multiple,size:select.size,native:select.hasAttribute('data-native-select')});
}

/** Adopt the same staged selector for native single-choice fields; native list and multiple selections remain untouched. */
export default function GlobalSelectEnhancer() {
    const [target,setTarget]=useState<Target|null>(null);
    useEffect(()=>{
        let revision=0;
        const intercept=(event:Event)=>{
            const element=event.target;
            if(!(element instanceof Element))return;
            const select=element.closest('select');
            if(!(select instanceof HTMLSelectElement)||!eligible(select))return;
            if(typeof PointerEvent!=='undefined' && event instanceof PointerEvent && (event.button!==0 || !event.isPrimary))return;
            event.preventDefault();event.stopPropagation();
            select.focus({preventScroll:true});
            setTarget({select,title:titleOf(select),options:optionsOf(select),value:select.value,revision:++revision});
        };
        const keyboard=(event:KeyboardEvent)=>{
            if(!(event.target instanceof HTMLSelectElement) || event.altKey || event.ctrlKey || event.metaKey || event.isComposing)return;
            if(['Enter',' ','ArrowDown','ArrowUp','Home','End','PageUp','PageDown','F4'].includes(event.key) || event.key.length===1)intercept(event);
        };
        const assistiveClick=(event:MouseEvent)=>{if(event.detail===0)intercept(event);};
        const routeChanged=()=>setTarget(null);
        document.addEventListener('pointerdown',intercept,true);
        document.addEventListener('keydown',keyboard,true);
        document.addEventListener('click',assistiveClick,true);
        window.addEventListener('hashchange',routeChanged);
        return ()=>{document.removeEventListener('pointerdown',intercept,true);document.removeEventListener('keydown',keyboard,true);document.removeEventListener('click',assistiveClick,true);window.removeEventListener('hashchange',routeChanged);};
    },[]);
    if(!target)return null;
    const choose=(value:string)=>{
        // Revalidate against the live control, not a stale snapshot. Never alter an unmounted or disabled field.
        const select=target.select;
        if(!eligible(select)){setTarget(null);return;}
        const live=optionsOf(select);
        if(select.value!==target.value || !confirmableOption(live,value)){
            setTarget({...target,options:live,value:select.value,revision:target.revision+1});return;
        }
        const nativeSetter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')?.set;
        if(nativeSetter)nativeSetter.call(select,value);else select.value=value;
        select.dispatchEvent(new Event('input',{bubbles:true}));
        select.dispatchEvent(new Event('change',{bubbles:true}));
        setTarget(null);
    };
    return <SelectionSheet key={target.revision} title={target.title} options={target.options} selected={target.value} onConfirm={choose} onCancel={()=>setTarget(null)}/>;
}
