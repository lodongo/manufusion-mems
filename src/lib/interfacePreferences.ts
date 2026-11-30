import {useEffect,useState} from 'react';

export type InterfacePreferences={tableDensity:'standard'|'compact';initialRows:30|60|120;tableTools:'auto'|'compact'};
export const INTERFACE_DEFAULTS:Readonly<InterfacePreferences>=Object.freeze({tableDensity:'standard',initialRows:60,tableTools:'auto'});
export const COMPACT_WORKSPACE_WIDTH=760;
export const MIN_WORKSPACE_HEIGHT=240;
const eventName='mems.interface.preferences.changed';
const keyFor=(uid:string)=>'mems.interface.preferences.v1.'+uid;
export function normalizeInterfacePreferences(value:unknown):InterfacePreferences{
    const p=value&&typeof value==='object'?value as Partial<InterfacePreferences>:{};
    return {tableDensity:p.tableDensity==='compact'?'compact':'standard',initialRows:p.initialRows===30||p.initialRows===120?p.initialRows:60,tableTools:p.tableTools==='compact'?'compact':'auto'};
}
export function readInterfacePreferences(uid:string):InterfacePreferences{
    if(!uid||uid==='public')return {...INTERFACE_DEFAULTS};
    try{return normalizeInterfacePreferences(JSON.parse(localStorage.getItem(keyFor(uid))||'null'));}catch{return {...INTERFACE_DEFAULTS};}
}
export function saveInterfacePreferences(uid:string,preferences:InterfacePreferences):boolean{
    if(!uid||uid==='public')return false;
    try{localStorage.setItem(keyFor(uid),JSON.stringify(normalizeInterfacePreferences(preferences)));window.dispatchEvent(new CustomEvent(eventName,{detail:uid}));return true;}catch{return false;}
}
export function useInterfacePreferences(uid:string){
    const [value,setValue]=useState(()=>readInterfacePreferences(uid));
    useEffect(()=>{
        const update=()=>setValue(readInterfacePreferences(uid));
        const local=(event:Event)=>{if((event as CustomEvent).detail===uid)update();};
        const storage=(event:StorageEvent)=>{if(event.key===keyFor(uid)||event.key===null)update();};
        update();window.addEventListener(eventName,local);window.addEventListener('storage',storage);
        return()=>{window.removeEventListener(eventName,local);window.removeEventListener('storage',storage);};
    },[uid]);
    return value;
}
