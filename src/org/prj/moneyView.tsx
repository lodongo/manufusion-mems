import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Coins } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { useViewCurrency } from '../../lib/viewCurrency';
import { CurrencyPicker } from '../../components/CurrencyView';
import { money as plain } from '../PoExtras';
import { money as short } from '../astPlanning/common';

// Every page of a project shows its amounts in the currency the person chose, at today's rate. Records, inputs and
// approvals keep the currency of the project: they use the plain `money`.

type Rates = Record<string, number>;
let known: { rates: Rates; asOf: string } | null = null, asking: Promise<void> | null = null;
let live: { page: object; base: string; code: string } | null = null;
const factor = (from: string, to: string) => (from === to ? 1 : known && known.rates[from] > 0 && known.rates[to] > 0 ? known.rates[to] / known.rates[from] : 0);

/** Called once by a page, with the currency its amounts are kept in. */
export function useProjectMoney(base: string): { code: string; button: ReactNode; sheet: ReactNode; open: () => void } {
    const choice = useViewCurrency(), page = useRef({}), [, tick] = useState(0), [picking, setPicking] = useState(false), want = choice.viewCurrency || base;
    useEffect(() => { if (!base || want === base || known) return; let on = true; asking ??= callBackend<{ rates: Rates; asOf: string }>('/api/org/currency/options').then((x) => { known = { rates: x.rates ?? {}, asOf: x.asOf }; }).catch(() => { asking = null; }); void asking.then(() => { if (on) tick((n) => n + 1); }); return () => { on = false; }; }, [base, want]);
    const code = base && factor(base, want) > 0 ? want : base;
    if (base) live = { page: page.current, base, code }; else if (live?.page === page.current) live = null;
    useEffect(() => { const mine = page.current; return () => { if (live?.page === mine) live = null; }; }, []);
    const open = () => setPicking(true), sheet = picking && <CurrencyPicker base={base} onClose={() => setPicking(false)} />;
    return { code, open, sheet, button: <><button type='button' onClick={open} aria-label={`Show amounts in another currency, now ${code}`} className='flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-ink'><Coins aria-hidden className='h-4 w-4 text-brand' />{code}</button>{sheet}</> };
}
/** An amount as the person wants to see it. Without a rate it stays in its own currency. */
export function money(n: number | null | undefined, cur = ''): string {
    const from = cur || live?.base || '', f = live && from ? factor(from, live.code) : 0;
    return n === null || n === undefined || !f ? plain(n, cur) : plain(n * f, cur ? live!.code : '');
}
export function moneyShort(n: number | null | undefined, cur: string, compact = false): string {
    const from = cur || live?.base || '', f = live && from ? factor(from, live.code) : 0;
    return n === null || n === undefined || !f ? short(n, cur, compact) : short(n * f, cur ? live!.code : '', compact);
}
