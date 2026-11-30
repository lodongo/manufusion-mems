import {useEffect,useState,useMemo} from 'react';
import {useSite} from './site';
import {INTERFACE_DEFAULTS,normalizeInterfacePreferences,type InterfacePreferences} from '../shared/interfaceDefaults';
export {INTERFACE_DEFAULTS,normalizeInterfacePreferences,type InterfacePreferences} from '../shared/interfaceDefaults';
export const COMPACT_WORKSPACE_WIDTH=760;
export const MIN_WORKSPACE_HEIGHT=240;
const eventName='mems.interface.preferences.changed';
const keyFor=(uid:string)=>'mems.interface.preferences.v1.'+uid;
export function readInterfacePreferences(uid:string,fallback:Readonly<InterfacePreferences>=INTERFACE_DEFAULTS):InterfacePreferences{
    if(!uid||uid==='public')return {...fallback};
    try{return normalizeInterfacePreferences(JSON.parse(localStorage.getItem(keyFor(uid))||'null'),fallback);}catch{return {...fallback};}
}
export function saveInterfacePreferences(uid:string,preferences:InterfacePreferences):boolean{
    if(!uid||uid==='public')return false;
    try{localStorage.setItem(keyFor(uid),JSON.stringify(normalizeInterfacePreferences(preferences)));window.dispatchEvent(new CustomEvent(eventName,{detail:uid}));return true;}catch{return false;}
}
export function clearInterfacePreferences(uid:string):boolean{
    if(!uid||uid==='public')return false;
    try{localStorage.removeItem(keyFor(uid));window.dispatchEvent(new CustomEvent(eventName,{detail:uid}));return true;}catch{return false;}
}
export function usePlatformInterfaceDefaults(){
    const {config}=useSite();
    return useMemo(()=>normalizeInterfacePreferences(config.interfaceDefaults),[config.interfaceDefaults]);
}
export function useInterfacePreferences(uid:string){
    const fallback=usePlatformInterfaceDefaults();
    const [value,setValue]=useState(()=>readInterfacePreferences(uid,fallback));
    useEffect(()=>{
        const update=()=>setValue(readInterfacePreferences(uid,fallback));
        const local=(event:Event)=>{if((event as CustomEvent).detail===uid)update();};
        const storage=(event:StorageEvent)=>{if(event.key===keyFor(uid)||event.key===null)update();};
        update();window.addEventListener(eventName,local);window.addEventListener('storage',storage);
        return()=>{window.removeEventListener(eventName,local);window.removeEventListener('storage',storage);};
    },[uid,fallback]);
    return value;
}
