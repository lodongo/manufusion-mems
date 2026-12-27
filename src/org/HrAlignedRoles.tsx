import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Alert } from '../components/ui';
import { Badge, Spinner, useLoad } from '../admin/kit';
import { Segmented } from '../components/screen';
import { grouped } from '../shared/roleSkills';
import type { ProfileView } from '../shared/roleProfile';
import { capCall } from './HrCapability';
import { ProfileCard, type GuideView } from './RoleProfile';
import type { CascadeInfo, CascadeView } from './RoleCascade';

// What a person holds: job roles, the universal roles behind them with responsibilities and KPIs, and the skills they ask for.

interface Skill { code: string; label: string; category: string; subcategory: string; job: boolean; state: 'verified' | 'waiting' | 'unverified' }
interface Aligned { jobs: Array<{ code: string; title: string; description: string; roles: Array<{ code: string; name: string; description: string; profile: ProfileView; cascade: CascadeInfo }> }>; skills: Skill[] }
const box = 'rounded-2xl border border-line bg-panel p-3', SAY = { verified: ['Verified', 'brand'], waiting: ['Waiting', 'warn'], unverified: ['Unverified', 'muted'] } as const;
export function AlignedSkills({ skills }: { skills: Skill[] }) {
    const [open, setOpen] = useState<string[]>([]), by = useMemo(() => grouped(skills, (s) => s.category || 'Skills').sort((a, b) => a[0].localeCompare(b[0])), [skills]), n = skills.filter((s) => s.state === 'verified').length; if (!skills.length) return <p className='text-sm text-soft'>The job role asks for no skills yet.</p>;
    return <div className='space-y-2 text-sm'><p className='text-soft'>{skills.length} required skills, {n} verified. Unverified skills block nothing.</p>{by.map(([c, l]) => { const on = open.includes(c); return <section key={c} className='rounded-xl border border-line bg-panel'><button type='button' aria-expanded={on} onClick={() => setOpen(on ? open.filter((x) => x !== c) : [...open, c])} className='flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left'><span className='min-w-0 break-words font-semibold text-ink'>{c}</span><span className='flex shrink-0 items-center gap-2 text-xs text-muted'>{l.filter((s) => s.state === 'verified').length} of {l.length}<ChevronDown className={`h-4 w-4 transition-transform ${on ? 'rotate-180' : ''}`} /></span></button>{on && <ul className='divide-y divide-line border-t border-line px-3'>{l.map((s) => <li key={s.code} className='flex items-start justify-between gap-3 py-2.5'><span className='min-w-0'><span className='block break-words text-ink'>{s.label}</span><span className='block break-words text-xs text-soft'>{s.subcategory}</span></span><Badge tone={SAY[s.state][1]}>{SAY[s.state][0]}</Badge></li>)}</ul>}</section>; })}</div>;
}
export default function HrAlignedRoles({ uid }: { uid: string }) {
    const { data, error } = useLoad(() => capCall<Aligned>('aligned', { uid }), [uid]), [at, setAt] = useState(''); if (error) return <Alert tone='error'>{error}</Alert>; if (!data) return <Spinner />;
    const all = data.jobs.flatMap((j) => j.roles.map((r) => ({ ...r, job: j.title, key: `${j.code} ${r.code}` }))), now = all.find((r) => r.key === at) ?? all[0], skills = at === 'skills';
    return <div className='space-y-3'>{data.jobs.map((j) => <section key={j.code} className={`${box} text-sm`}><h3 className='break-words text-base font-semibold text-ink'>{j.title}</h3>{j.description && <p className='whitespace-pre-wrap break-words text-soft'>{j.description}</p>}{!j.roles.length && <p className='pt-1 text-warn'>No universal role yet. An administrator places it.</p>}</section>)}
        {!data.jobs.length && <p className='text-sm text-soft'>No job role yet.</p>}
        <Segmented label='Aligned roles' value={skills ? 'skills' : now?.key ?? 'skills'} onChange={setAt} options={[...all.map((r) => ({ value: r.key, label: r.name })), { value: 'skills', label: 'Skills', count: data.skills.length }]} />
        {skills || !now ? <AlignedSkills skills={data.skills} /> : <section className={box}><p className='pb-2 text-sm text-soft'>{now.description}</p><ProfileCard key={now.key} p={now.profile} cascade={now.cascade} guide={(code, item) => capCall<GuideView>('guide', { uid, code, item })} chain={(code, item) => capCall<CascadeView>('cascade', { uid, code, item })} /></section>}</div>;
}
/** Only the skills of a person's roles. */
export function SkillsOf({ uid }: { uid: string }) { const { data, error } = useLoad(() => capCall<Aligned>('aligned', { uid }), [uid]); return error ? <Alert tone='error'>{error}</Alert> : data ? <AlignedSkills skills={data.skills} /> : <Spinner />; }
