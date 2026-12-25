import { useEffect, useState } from 'react';
import { firebaseAuth } from '../firebase';

// One choice of currency for every analysis, kept for this person in this browser. The server converts; nothing here
// changes a record.
export type RateBasis = 'record' | 'today';
export interface CurrencyChoice { viewCurrency: string; rateBasis: RateBasis }
export interface CurrencyInfo { currency: string; basis: RateBasis; asOf: string; missing: number; approximate: number }
const EVENT = 'mems.view.currency', NONE: CurrencyChoice = { viewCurrency: '', rateBasis: 'record' };
const key = () => `mems.view.currency.v1.${firebaseAuth.currentUser?.uid ?? ''}`;
let memory: CurrencyChoice | null = null;
export function readChoice(): CurrencyChoice {
    try { const v = JSON.parse(localStorage.getItem(key()) || 'null') as CurrencyChoice | null; if (v && /^([A-Z]{3})?$/.test(v.viewCurrency)) return { viewCurrency: v.viewCurrency, rateBasis: v.rateBasis === 'today' ? 'today' : 'record' }; } catch { /* storage is blocked: the choice lasts until the page closes */ }
    return memory ?? NONE;
}
export function saveChoice(c: CurrencyChoice) {
    memory = c;
    try { localStorage.setItem(key(), JSON.stringify(c)); } catch { /* kept in memory */ }
    window.dispatchEvent(new Event(EVENT));
}
export function useViewCurrency(): CurrencyChoice {
    const [c, set] = useState(readChoice);
    useEffect(() => { const f = () => set(readChoice()); window.addEventListener(EVENT, f); window.addEventListener('storage', f); return () => { window.removeEventListener(EVENT, f); window.removeEventListener('storage', f); }; }, []);
    return c;
}
