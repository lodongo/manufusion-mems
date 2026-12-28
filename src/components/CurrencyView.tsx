import { useState } from 'react';
import { Coins } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { saveChoice, useViewCurrency, type CurrencyInfo } from '../lib/viewCurrency';
import { Alert, SearchField } from './ui';
import { Spinner, useLoad } from '../admin/kit';
import { Segmented } from './screen';
import Sheet from './Sheet';

interface Options { own: string; asOf: string; days: number; near: Array<{ code: string; name: string }>; options: Array<{ code: string; name: string }> }

/** `base`: the page keeps its amounts in this currency and shows them at today's rate. */
export function CurrencyPicker({ now = null, base, onClose }: { now?: CurrencyInfo | null; base?: string; onClose: () => void }) {
    const choice = useViewCurrency(), { data, error, loading } = useLoad(() => callBackend<Options>('/api/org/currency/options'), []), [q, setQ] = useState('');
    const current = choice.viewCurrency || base || now?.currency || data?.own || '', find = q.trim().toLowerCase();
    const pick = (code: string) => { saveChoice({ ...choice, viewCurrency: code === (base ?? data?.own) ? '' : code }); onClose(); };
    const row = (x: { code: string; name: string }) => (
        <li key={x.code}><button type='button' aria-pressed={x.code === current} onClick={() => pick(x.code)} className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm ${x.code === current ? 'bg-brand/10 font-semibold text-ink' : 'text-ink active:bg-page'}`}><span className='w-11 shrink-0 font-mono'>{x.code}</span><span className='min-w-0 flex-1 truncate text-soft'>{x.name}{base ? (x.code === base ? ', project' : '') : x.code === data?.own ? ', your books' : ''}</span></button></li>
    );
    return (
        <Sheet title='Show amounts in' onClose={onClose}>
            {error && <Alert tone='error'>{error}</Alert>}
            {loading && !data ? <Spinner /> : data && <>
                {!find && <ul className='space-y-1'>{(base && !data.near.some((x) => x.code === base) ? [...data.options.filter((x) => x.code === base), ...data.near] : data.near).map(row)}</ul>}
                <SearchField label='Find another currency' value={q} onChange={(e) => setQ(e.target.value)} placeholder='Code or name' />
                {find && <ul className='space-y-1'>{data.options.filter((x) => `${x.code} ${x.name}`.toLowerCase().includes(find)).slice(0, 40).map(row)}</ul>}
                {!base && <Segmented label='Exchange rate' value={choice.rateBasis} onChange={(rateBasis) => saveChoice({ ...choice, rateBasis })} options={[{ value: 'record', label: 'Rate of each date' }, { value: 'today', label: "Today's rate" }]} />}
                <p className='text-xs text-muted'>{base ? "At today's rate." : choice.rateBasis === 'today' ? "Every amount at today's rate: compares volumes without the effect of exchange rates." : 'Each amount at the rate of its own day: shows what it was worth then.'} This changes only what you see, never a record.{data.asOf ? ` Rates of ${new Date(data.asOf).toLocaleDateString()}.` : ''}</p>
            </>}
        </Sheet>
    );
}
/** One tap to see an analysis in another currency. The choice holds on every dashboard. */
export default function CurrencyView({ info }: { info: CurrencyInfo | null }) {
    const [open, setOpen] = useState(false), choice = useViewCurrency(), code = info?.currency || choice.viewCurrency || 'Currency';
    return (
        <>
            <button type='button' onClick={() => setOpen(true)} aria-label={`Show amounts in another currency, now ${code}`} className='flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-ink'><Coins className='h-4 w-4 text-brand' />{code}</button>
            {open && <CurrencyPicker now={info} onClose={() => setOpen(false)} />}
        </>
    );
}
/** Says when a total leaves something out or uses the nearest known rate. */
export function CurrencyNote({ info }: { info: CurrencyInfo | null }) {
    if (!info || (!info.missing && !info.approximate)) return null;
    return <Alert tone={info.missing ? 'warn' : 'info'}>{info.missing > 0 && `${info.missing} amount(s) have no rate to ${info.currency} and are left out of the totals. `}{info.approximate > 0 && `${info.approximate} amount(s) use the nearest rate known, because no rate was kept for their day.`}</Alert>;
}
