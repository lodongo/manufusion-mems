import { useState } from 'react';
import { ChevronRight, Factory } from 'lucide-react';
import { Alert, SearchField } from '../components/ui';
import { Button, Spinner, useLoad } from '../admin/kit';
import Sheet from '../components/Sheet';
import { grouped } from '../shared/roleSkills';

// A senior role in one industry: the same role with the duties, laws, dangers and skills of that industry.

export interface VersionRow { code: string; title: string; about: string; sector: string; /** 2 our own industry, 1 our sector. */ mine: number }
export type VersionReader = (code: string) => Promise<{ role: { code: string; name: string }; rows: VersionRow[] }>;
export function IndustrySheet({ code, now, read, onClose, onPick }: { code: string; /** The version in view. */ now?: string; read: VersionReader; onClose: () => void; onPick: (v: { code: string; name: string }) => void }) {
    const { data, error } = useLoad(() => read(code), [code]), [q, setQ] = useState(''), find = q.trim().toLowerCase(), rows = (data?.rows ?? []).filter((r) => !find || find.split(/\s+/).every((w) => `${r.title} ${r.about} ${r.sector} ${r.code}`.toLowerCase().includes(w)));
    const groups = grouped(rows, (r) => (r.mine === 2 ? 'Our industry' : r.sector)), name = data?.role.name ?? '';
    return <Sheet title={data ? `${name}, by industry` : 'By industry'} onClose={onClose}>
        {error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}
        {data && <><SearchField label='Search industries' placeholder={`Search ${data.rows.length} industries`} value={q} onChange={(e) => setQ(e.target.value)} />
            {now && now !== data.role.code && <Button variant='secondary' className='w-full' onClick={() => onPick(data.role)}>General role, every industry</Button>}
            {groups.map(([g, l]) => <section key={g}><h3 className='text-xs font-semibold text-muted'>{g}</h3><ul className='divide-y divide-line'>{l.map((r) => <li key={r.code}><button type='button' aria-current={r.code === now} onClick={() => onPick({ code: r.code, name: `${name}, ${r.title}` })} className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-lg py-2 text-left text-sm ${r.code === now ? 'bg-brand/10 px-2' : ''}`}><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{r.title}</span><span className='block break-words text-xs text-soft'>{r.about}</span></span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button></li>)}</ul></section>)}
            {!rows.length && <p className='text-sm text-soft'>Nothing found.</p>}</>}
    </Sheet>;
}
/** Opens the industries of a senior role, or shows which one is in view. */
export const IndustryButton = ({ industry, onClick }: { industry?: string; onClick: () => void }) => <Button variant='secondary' className='w-full' onClick={onClick}><Factory className='h-4 w-4 shrink-0' /> <span className='min-w-0 break-words'>{industry ? `Industry: ${industry}` : 'Choose an industry'}</span></Button>;
