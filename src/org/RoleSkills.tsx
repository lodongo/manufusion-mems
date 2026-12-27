import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, SearchField, SelectField } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import Sheet from '../components/Sheet';
import { MAX_SKILLS, grouped, skillGroups, type SkillView } from '../shared/roleSkills';

// Core skills of a role: shown by category, and chosen from the HR skills catalog only.

export type SkillReader = () => Promise<SkillView[]>;
export const orgSkills: SkillReader = async () => (await callBackend<{ skills: SkillView[] }>('/api/org/reference/skills')).skills;
const topics = (l: SkillView[]) => skillGroups(l).reduce((n, g) => n + g.skills.length, 0), kindOf = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Skills by category; a category opens to its subcategories. */
export function SkillGroups({ skills }: { skills: SkillView[] }) {
    const by = useMemo(() => grouped(skillGroups(skills), (g) => g.category), [skills]), [open, setOpen] = useState<string[]>([]), all = open.length === by.length;
    if (!skills.length) return null;
    return <div className='space-y-2 text-sm'>
        <div className='flex items-center justify-between gap-2'><h3 className='font-semibold text-ink'>{topics(skills)} core skills, {skills.length} entries</h3><button type='button' onClick={() => setOpen(all ? [] : by.map(([c]) => c))} className='min-h-11 text-sm font-semibold text-brand'>{all ? 'Close all' : 'Open all'}</button></div>
        {by.map(([category, groups]) => { const on = open.includes(category); return <section key={category} className='rounded-xl border border-line'>
            <button type='button' aria-expanded={on} onClick={() => setOpen(on ? open.filter((x) => x !== category) : [...open, category])} className='flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left'><span className='min-w-0 break-words font-semibold text-ink'>{category}</span><span className='flex shrink-0 items-center gap-2 text-xs text-muted'>{groups.reduce((n, g) => n + g.skills.length, 0)}<ChevronDown className={`h-4 w-4 transition-transform ${on ? 'rotate-180' : ''}`} /></span></button>
            {on && <div className='divide-y divide-line border-t border-line px-3'>{groups.map((g) => <div key={g.subcategory} className='py-2'><p className='text-xs font-semibold text-muted'>{g.subcategory}</p><ul>{g.skills.map((x) => <li key={x.name} className='py-1.5'><span className='block break-words text-ink'>{x.name}</span><span className='block break-words text-xs text-soft'>{x.codes.map((c, i) => [x.kinds[i] ? kindOf(x.kinds[i]) : '', c].filter(Boolean).join(' ')).join(', ')}</span></li>)}</ul></div>)}</div>}
        </section>; })}
    </div>;
}
/** The line in a form that opens the choice. */
export function SkillField({ value, read, onChange }: { value: SkillView[]; read: SkillReader; onChange: (v: SkillView[]) => void }) {
    const [open, setOpen] = useState(false), names = skillGroups(value).map((g) => g.subcategory);
    return <><button type='button' onClick={() => setOpen(true)} className='flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-3 text-left text-sm'><span className='min-w-0'><span className='block text-xs text-soft'>Core skills</span><span className={`block break-words font-semibold ${value.length ? 'text-ink' : 'text-muted'}`}>{value.length ? `${topics(value)} skills: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}` : 'Choose'}</span></span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button>
        {open && <SkillPicker value={value} read={read} onClose={() => setOpen(false)} onDone={(v) => { onChange(v); setOpen(false); }} />}</>;
}
function SkillPicker({ value, read, onClose, onDone }: { value: SkillView[]; read: SkillReader; onClose: () => void; onDone: (v: SkillView[]) => void }) {
    const { data, error } = useLoad(read, []), [mine, setMine] = useState(value), [q, setQ] = useState(''), [cat, setCat] = useState(''), [sub, setSub] = useState(''), book = data ?? [], find = q.trim().toLowerCase(), looking = find.length > 1 || !!sub;
    const cats = useMemo(() => Array.from(new Set(book.map((s) => s.category))).sort(), [data]), subs = useMemo(() => Array.from(new Set(book.filter((s) => s.category === cat).map((s) => s.subcategory))).sort(), [data, cat]); // eslint-disable-line react-hooks/exhaustive-deps
    const shown = skillGroups(looking ? book.filter((s) => (!cat || s.category === cat) && (!sub || s.subcategory === sub) && (!find || `${s.label} ${s.subcategory} ${s.code}`.toLowerCase().includes(find))) : mine), has = new Set(mine.map((s) => s.code)), of = (codes: string[]) => book.filter((s) => codes.includes(s.code));
    const flip = (codes: string[]) => setMine(codes.every((c) => has.has(c)) ? mine.filter((s) => !codes.includes(s.code)) : [...mine, ...of(codes.filter((c) => !has.has(c)))]), over = mine.length > MAX_SKILLS;
    return <Sheet title='Core skills' onClose={onClose} footer={<Button className='flex-1' disabled={over} onClick={() => onDone(mine)}>Use {topics(mine)} skills</Button>}>
        {error && <Alert tone='error'>{error}</Alert>}{over && <Alert tone='warn'>Keep it to {MAX_SKILLS} entries.</Alert>}{!data && !error && <Spinner />}
        {data && <><SearchField label='Search the HR skills catalog' placeholder='Search the HR skills catalog' value={q} onChange={(e) => setQ(e.target.value)} />
            <SelectField label='Category' value={cat} onChange={(e) => { setCat(e.target.value); setSub(''); }}><option value=''>All</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</SelectField>
            {cat && <SelectField label='Subcategory' value={sub} onChange={(e) => setSub(e.target.value)}><option value=''>Choose</option>{subs.map((c) => <option key={c} value={c}>{c}</option>)}</SelectField>}
            <p className='text-xs text-soft'>{looking ? 'Tap to add or remove.' : mine.length ? 'Chosen now. Search or choose a subcategory to add more.' : 'Search or choose a subcategory.'}</p>
            {shown.slice(0, 40).map((g) => <section key={`${g.category}${g.subcategory}`}><p className='text-xs font-semibold text-muted'>{g.category}, {g.subcategory}</p><ul className='divide-y divide-line'>{g.skills.map((x) => { const n = x.codes.filter((c) => has.has(c)).length; return <li key={x.name}><button type='button' role='checkbox' aria-checked={n > 0} onClick={() => flip(x.codes)} className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm ${n ? 'bg-brand/10' : ''}`}><span className='min-w-0 break-words text-ink'>{x.name}</span>{looking ? n > 0 && <Badge tone='brand'>Chosen</Badge> : <X className='h-4 w-4 shrink-0 text-muted' />}</button></li>; })}</ul></section>)}
            {shown.length > 40 && <p className='text-xs text-muted'>Search to narrow it.</p>}{looking && !shown.length && <p className='text-sm text-soft'>Nothing found.</p>}</>}
    </Sheet>;
}
