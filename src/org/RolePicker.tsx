import { useEffect, useState } from 'react';
import { ChevronRight, Star, X } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, SearchField, SelectField } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { messageOf } from '../components/screen';
import Sheet from '../components/Sheet';
import { IndustryButton, IndustrySheet } from './RoleIndustry';
import { baseOf } from '../shared/roleIndustry';
import { levelName } from '../shared/roleProfile';
import { AREAS, EDU, MAX_PLACES, catOf, subOf, type StdRole } from '../shared/roleCatalog';

// The universal role of a job role: found by its name, by another name or by category. Used wherever a job role is placed.

export interface GroupRow { code: string; name: string; total?: number; used?: number; placed?: number; on?: boolean }
export interface Place { code: string; name: string; area: string; edu: string; licence: boolean; hazard: boolean; sub: string; subName: string; cat: string; catName: string; level?: string; cls?: string; versions?: boolean }
export type RoleRow = StdRole & { on: boolean };
export interface Best extends Place { sure: number; adopted: boolean }
export const roleCall = <T,>(path: string, body: Record<string, unknown> = {}) => callBackend<T>(`/api/org/standard-roles/${path}`, body);
export const marks = (r: { licence: boolean; hazard: boolean }) => <>{r.licence && <Badge tone='warn'>Licence</Badge>}{r.hazard && <Badge tone='danger'>Adults only</Badge>}</>;
export const sayRole = (r: { code: string; level?: string; area: string; edu: string; licence: boolean; hazard: boolean }) => [r.code, levelName(r.level), AREAS[r.area], EDU[r.edu], r.licence && 'Licence', r.hazard && 'Adults only'].filter(Boolean).join('. ');

export interface Chosen { code: string; name: string; /** A senior role that can be chosen for one industry. */ versions?: boolean }
export default function RolePicker({ title, value, groups, adopt, onClose, onDone }: { title: string; /** Adopt a role that is not in use yet. Where job roles are placed, the server does it. */ adopt?: boolean; value: Chosen[]; groups: GroupRow[]; onClose: () => void; onDone: (v: Chosen[]) => void }) {
    const [mine, setMine] = useState(value), [q, setQ] = useState(''), [cat, setCat] = useState(''), [sub, setSub] = useState(''), [rows, setRows] = useState<{ rows: RoleRow[]; version: number } | null>(null), [busy, setBusy] = useState(false), [fresh, setFresh] = useState<string[]>([]), [problem, setProblem] = useState(''), [place, setPlace] = useState(''), best = useLoad(() => roleCall<{ rows: Array<{ best: Best[] }>; version: number }>('suggest', { title: title || 'role' }), [title]), looking = q.trim().length > 1 || !!sub;
    useEffect(() => {
        if (!looking) { setRows(null); return; }
        let live = true; const t = setTimeout(() => { roleCall<{ rows: RoleRow[]; version: number }>('list', { q: q.trim().length > 1 ? q : '', group: sub || cat }).then((x) => { if (live) setRows(x); }).catch((e) => { if (live) setProblem(messageOf(e)); }); }, 250);
        return () => { live = false; clearTimeout(t); };
    }, [q, cat, sub, looking]);
    const pick = (r: Chosen & { on: boolean }) => {
        if (mine.some((x) => x.code === r.code)) { setMine(mine.filter((x) => x.code !== r.code)); return; }
        if (mine.length >= MAX_PLACES) { setProblem(`A job role has one main and up to ${MAX_PLACES - 1} other universal roles.`); return; }
        setProblem(''); setMine([...mine, { code: r.code, name: r.name, versions: r.versions }]); if (!r.on) setFresh([...fresh, baseOf(r.code)]);
    };
    const use = async () => {
        const l = fresh.filter((c) => mine.some((x) => baseOf(x.code) === c));
        if (adopt && l.length) { setBusy(true); try { const { version } = await roleCall<{ version: number }>('list', { group: subOf(l[0]) }); await roleCall('adopt', { add: Array.from(new Set(l.map(subOf))), on: l, version }); } catch (e) { setProblem(messageOf(e)); setBusy(false); return; } }
        onDone(mine);
    };
    const line = (r: Chosen & { on: boolean; area: string; edu: string; licence: boolean; hazard: boolean }, sure?: number) => { const on = mine.some((x) => x.code === r.code); return <li key={r.code}><button type='button' role='checkbox' aria-checked={on} onClick={() => pick(r)} className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm ${on ? 'bg-brand/10' : ''}`}><span className='min-w-0'><span className='block break-words font-semibold text-ink'>{r.name}</span><span className='block break-words text-xs text-soft'>{sayRole(r)}{sure ? `. ${sure}% match` : ''}{r.on ? '' : '. Adopted when chosen'}</span></span></button></li>; };
    const top = groups.filter((g) => g.code.length === 2), subs = groups.filter((g) => g.code.length === 4 && catOf(g.code) === cat);
    return <Sheet title={title ? `Universal role of ${title}` : 'Universal role'} onClose={onClose} footer={<Button className='flex-1' busy={busy} disabled={!mine.length} onClick={() => void use()}>Use {mine.length > 1 ? `${mine.length} roles` : 'this role'}</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {mine.length > 0 && <ul className='space-y-2'>{mine.map((x, i) => <li key={x.code} className='rounded-xl border border-line pl-3 text-sm'><div className='flex items-center gap-1'><span className='min-w-0 flex-1 py-2'><span className='block break-words font-semibold text-ink'>{x.name}</span><span className='block text-xs text-soft'>{x.code}, {i ? 'also' : 'main'}</span></span>{i > 0 && <button type='button' aria-label={`Make ${x.name} the main role`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => setMine([x, ...mine.filter((y) => y.code !== x.code)])}><Star className='h-4 w-4' /></button>}<button type='button' aria-label={`Remove ${x.name}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => setMine(mine.filter((y) => y.code !== x.code))}><X className='h-4 w-4' /></button></div>{(x.versions || baseOf(x.code) !== x.code) && <div className='pb-2 pr-3'><IndustryButton industry={baseOf(x.code) === x.code ? undefined : x.name.slice(x.name.indexOf(', ') + 2)} onClick={() => setPlace(x.code)} /></div>}</li>)}</ul>}
        {place && <IndustrySheet code={baseOf(place)} now={place} read={(code) => roleCall('versions', { code })} onClose={() => setPlace('')} onPick={(v) => { if (!mine.some((x) => x.code === v.code)) setMine(mine.map((x) => (x.code === place ? { ...v, versions: true } : x))); setPlace(''); }} />}
        <SearchField label='Search universal roles' placeholder='Name, other name or code' value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField label='Category' value={cat} onChange={(e) => { setCat(e.target.value); setSub(''); }}><option value=''>All</option>{top.map((g) => <option key={g.code} value={g.code}>{g.code} {g.name}</option>)}</SelectField>
        {cat && <SelectField label='Subcategory' value={sub} onChange={(e) => setSub(e.target.value)}><option value=''>All</option>{subs.map((g) => <option key={g.code} value={g.code}>{g.code} {g.name}</option>)}</SelectField>}
        {looking ? <>{!rows && !problem && <Spinner />}{rows && !rows.rows.length && <p className='text-sm text-soft'>Nothing found. Add your own role under Universal roles.</p>}<ul className='divide-y divide-line'>{rows?.rows.map((r) => line(r))}</ul></> : (best.data?.rows[0]?.best.length ?? 0) > 0 && title && <div><p className='text-xs font-semibold text-muted'>Suggested</p><ul className='divide-y divide-line'>{best.data!.rows[0].best.map((r) => line({ ...r, on: r.adopted }, r.sure))}</ul></div>}
    </Sheet>;
}
/** Where a job role stands, as a row that opens the picker. */
export function PlaceRow({ places, onOpen, missing }: { places: Array<{ code: string; name: string }>; onOpen: () => void; missing?: string }) {
    return <button type='button' onClick={onOpen} className='flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 text-left text-sm'><span className='min-w-0'><span className={`block break-words font-semibold ${places.length ? 'text-ink' : 'text-warn'}`}>{places[0]?.name ?? missing ?? 'Choose the universal role'}</span><span className='block break-words text-xs text-soft'>{places.length ? `${places[0].code}${places.length > 1 ? `. Also ${places.slice(1).map((x) => x.name).join(', ')}` : ''}` : 'Category, subcategory and standard role'}</span></span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button>;
}
