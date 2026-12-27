import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, ClipboardCheck, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Alert, Field, SearchField, SelectField, TextArea } from '../components/ui';
import { Badge, Button, Spinner, useLoad } from '../admin/kit';
import { messageOf } from '../components/screen';
import Sheet from '../components/Sheet';
import RichTable from '../components/RichTable';
import { IndustryButton, IndustrySheet, type VersionReader } from './RoleIndustry';
import { CascadeSheet, KpiList, LevelsButton, cascades, type CascadeInfo, type CascadeReader } from './RoleCascade';
import { TIERS } from '../shared/roleCascade';
import { SkillField, SkillGroups, type SkillReader } from './RoleSkills';
import { CLASSES, GUIDE, GUIDE_KEYS, LEVELS, MAX_DUTIES, MIN_SECTIONS, SCALE, SECTIONS, SECTION_NO, TIES, className, levelName, sectionsOf, two, type DutyView, type Guide, type ProfileView, type Tie, type TiePlace } from '../shared/roleProfile';

// The profile of a role: read as a card, walked through its reporting line, and written in one form.
// Used for the universal roles, for our own roles, for job roles and in MEMS Admin.

const card = 'rounded-2xl border border-line bg-panel p-3', TIE_KEYS = Object.keys(TIES) as Tie[];
export interface GuideView { code: string; title: string; detail: string; own: boolean; lines: Array<{ code: string; kind: keyof Guide; text: string }> }
/** `item` is the section letter and the number of a responsibility, S02. */
export type GuideReader = (code: string, item: string) => Promise<GuideView>;
export interface AssessmentRow { code: string; section: string; duty: string; title: string; kind: string; text: string }
const roleOf = (d: DutyView) => d.code.split('.')[0], Code = ({ children }: { children: ReactNode }) => <span className='block font-mono text-xs text-muted'>{children}</span>;

export function ProfileCard({ p, onRole, ours, guide, cascade, chain }: { p: ProfileView; /** Its level in the hierarchy and its KPIs. */ cascade?: CascadeInfo; /** Reads one responsibility on every level. */ chain?: CascadeReader; onRole?: (code: string) => void; /** How the job role really stands in the organization. */ ours?: Partial<Record<Tie, string[]>>; guide?: GuideReader }) {
    const keys = sectionsOf(p as unknown as { parts: Record<string, string[]> }), [open, setOpen] = useState<string[]>(['D']), [item, setItem] = useState<{ k: string; d: DutyView } | null>(null), all = open.length === keys.length, count = keys.reduce((n, k) => n + (k === 'K' ? 0 : p.parts[k].length), 0);
    return <div className='space-y-3 text-sm'>
        <div className='flex flex-wrap gap-1'><Badge tone='brand'>{levelName(p.level)}</Badge><Badge>{className(p.cls)}</Badge>{cascade && <Badge>{TIERS[cascade.tier].scope}</Badge>}</div>
        <div><h3 className='text-xs font-semibold text-muted'>Objective</h3><p className='text-ink'>{p.objective}</p></div>
        <div className={card}>{TIE_KEYS.map((k) => p[k].length > 0 && <div key={k} className='py-1.5'><p className='text-xs font-semibold text-muted'>{TIES[k]}</p>{ours?.[k] && <p className='break-words font-semibold text-ink'>{ours[k]!.length ? ours[k]!.join(', ') : 'Nobody'} <span className='font-normal text-soft'>in our structure</span></p>}<ul className='flex flex-wrap gap-x-3'>{p[k].map((x) => <li key={x.code || x.name} className='min-w-0'>{x.code && onRole ? <button type='button' onClick={() => onRole(x.code)} className='min-h-11 break-words text-left font-semibold text-brand'>{x.name}</button> : <span className='inline-block break-words py-2 text-ink'>{x.name}</span>}</li>)}</ul></div>)}</div>
        <div className='flex items-center justify-between gap-2'><h3 className='font-semibold text-ink'>{count} responsibilities</h3><button type='button' onClick={() => setOpen(all ? [] : keys)} className='min-h-11 text-sm font-semibold text-brand'>{all ? 'Close all' : 'Open all'}</button></div>
        <div className='space-y-2'>{keys.map((k) => { const on = open.includes(k); return <section key={k} className='rounded-xl border border-line'>
            <button type='button' aria-expanded={on} onClick={() => setOpen(on ? open.filter((x) => x !== k) : [...open, k])} className='flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left'><span className='min-w-0 font-semibold text-ink'><span className='mr-2 font-mono text-xs font-normal text-muted'>{SECTION_NO[k]}</span>{SECTIONS[k]}</span><span className='flex shrink-0 items-center gap-2 text-xs text-muted'>{p.parts[k].length}<ChevronDown className={`h-4 w-4 transition-transform ${on ? 'rotate-180' : ''}`} /></span></button>
            {on && <ul className='divide-y divide-line border-t border-line px-3'>{p.parts[k].map((d) => { const text = <><Code>{d.code}</Code><span className='block break-words font-semibold text-ink'>{d.title}</span>{d.detail && <span className='block break-words text-soft'>{d.detail}</span>}</>; return <li key={d.code}>{guide && k !== 'K' ? <button type='button' onClick={() => setItem({ k, d })} className='flex min-h-14 w-full items-center gap-3 py-2.5 text-left'><span className='min-w-0 flex-1 space-y-0.5'>{text}</span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button> : <div className='space-y-0.5 py-2.5'>{text}</div>}</li>; })}</ul>}
        </section>; })}</div>
        {cascade && <KpiList kpis={cascade.kpis} />}
        {p.skills && <SkillGroups skills={p.skills} />}
        {item && guide && <GuideSheet chain={cascades(item.d.raw) ? chain : undefined} d={item.d} item={`${item.k}${two(item.d.n)}`} guide={guide} onClose={() => setItem(null)} />}
    </div>;
}
/** Assessment criteria, learning, guided questions and evidence of one responsibility. */
export function GuideLines({ lines }: { lines: GuideView['lines'] }) {
    return <>{GUIDE_KEYS.map((k) => { const l = lines.filter((x) => x.kind === k); return l.length > 0 && <section key={k} className='rounded-xl border border-line p-3'><h3 className='font-semibold text-ink'>{GUIDE[k].name}</h3>{k === 'a' && <p className='text-xs text-soft'>Answer each one: {SCALE[1].toLowerCase()} or {SCALE[0].toLowerCase()}.</p>}<ul className='divide-y divide-line'>{l.map((x) => <li key={x.code} className='space-y-0.5 py-2'><Code>{x.code}</Code><span className='block break-words text-ink'>{x.text}</span></li>)}</ul></section>; })}</>;
}
function GuideSheet({ d, item, guide, chain, onClose }: { chain?: CascadeReader; d: DutyView; item: string; guide: GuideReader; onClose: () => void }) {
    const { data, error } = useLoad(() => guide(roleOf(d), item), [d.code]), [levels, setLevels] = useState(false); if (levels && chain) return <CascadeSheet code={roleOf(d)} item={item} read={chain} onClose={() => setLevels(false)} />;
    return <Sheet title={d.code} onClose={onClose}><div className='space-y-3 text-sm'><div><p className='break-words text-base font-semibold text-ink'>{d.title}</p>{d.detail && <p className='break-words text-soft'>{d.detail}</p>}</div>{chain && <LevelsButton onClick={() => setLevels(true)} />}{error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}{data && <GuideLines lines={data.lines} />}</div></Sheet>;
}
/** The whole assessment of a role as a table, for the download and for an assessor. */
export function AssessmentSheet({ code, name, read, onClose }: { code: string; name: string; read: (code: string) => Promise<{ rows: AssessmentRow[] }>; onClose: () => void }) {
    const { data, error } = useLoad(() => read(code), [code]);
    return <Sheet title={`Assessment, ${name}`} onClose={onClose}>{error && <Alert tone='error'>{error}</Alert>}{!data && !error && <Spinner />}{data && <div className='h-[70dvh]'><RichTable id='hr.universal.assessment' title='Assessment' fileName={`MEMS_assessment_${code}`} height='h-full' rows={data.rows} rowKey={(r) => r.code} mobileRecordFields={['code', 'title', 'kind', 'text']} empty='Nothing to assess yet.' columns={[{ key: 'code', label: 'Code', value: (r) => r.code }, { key: 'section', label: 'Section', value: (r) => r.section }, { key: 'duty', label: 'Responsibility code', value: (r) => r.duty, hidden: true }, { key: 'title', label: 'Responsibility', value: (r) => r.title }, { key: 'kind', label: 'Kind', value: (r) => r.kind }, { key: 'text', label: 'Text', value: (r) => r.text }, { key: 'answer', label: `${SCALE[1]} or ${SCALE[0].toLowerCase()}`, value: () => '' }, { key: 'note', label: 'Assessor note', value: () => '' }]} /></div>}</Sheet>;
}

export type ProfileReader = (code: string) => Promise<{ role: { code: string; name: string; description?: string; versions?: boolean; /** Of an industry version: the role it comes from. */ general?: { code: string; name: string }; industry?: { key: string; title: string } }; profile: ProfileView | null; cascade?: CascadeInfo }>;
/** Loads a role and lets the reader walk from role to role and back. */
export function ProfileWalk({ code, read, guide, chain, table, versions, ours, top, foot }: { code: string; read: ProfileReader; chain?: CascadeReader; /** The industries of a senior role. */ versions?: VersionReader; guide?: GuideReader; /** Reads the whole assessment of a role. */ table?: (code: string) => Promise<{ rows: AssessmentRow[] }>; ours?: Partial<Record<Tie, string[]>>; top?: ReactNode; foot?: ReactNode }) {
    const [path, setPath] = useState([code]), [sheet, setSheet] = useState(false), [industries, setIndustries] = useState(false), now = path[path.length - 1]; useEffect(() => setPath([code]), [code]);
    const { data, error } = useLoad(() => read(now), [now]), here = data?.role.code === now ? data : null, senior = here && versions && (here.role.versions || here.role.general);
    return <div className='space-y-3 text-sm'>
        {path.length > 1 && <button type='button' onClick={() => setPath(path.slice(0, -1))} className='flex min-h-11 items-center gap-2 text-left font-semibold text-brand'><ArrowLeft className='h-4 w-4 shrink-0' /> Back</button>}
        {path.length > 1 && here && <div><p className='text-base font-semibold text-ink'>{here.role.name}</p><p className='text-xs text-soft'>{here.role.code}</p></div>}
        {path.length === 1 && top}{error && <Alert tone='error'>{error}</Alert>}{!here && !error && <Spinner />}
        {senior && <IndustryButton industry={here.role.industry?.title} onClick={() => setIndustries(true)} />}{senior && industries && <IndustrySheet code={here.role.general?.code ?? now} now={now} read={versions} onClose={() => setIndustries(false)} onPick={(v) => { setIndustries(false); if (v.code !== now) setPath([...path, v.code]); }} />}
        {here && (here.profile ? <>{table && <Button variant='secondary' className='w-full' onClick={() => setSheet(true)}><ClipboardCheck className='h-4 w-4' /> Assessment as a table</Button>}<ProfileCard key={now} p={here.profile} guide={guide} cascade={here.cascade} chain={chain} ours={path.length === 1 ? ours : undefined} onRole={(c) => setPath([...path, c])} />{sheet && table && <AssessmentSheet code={now} name={here.role.name} read={table} onClose={() => setSheet(false)} />}</> : <p className='text-soft'>This role has no profile yet.</p>)}
        {path.length === 1 && here && foot}
    </div>;
}
export function ProfileSheet({ code, title, read, guide, chain, table, versions, ours, onClose }: { code: string; title: string; read: ProfileReader; chain?: CascadeReader; versions?: VersionReader; guide?: GuideReader; table?: (code: string) => Promise<{ rows: AssessmentRow[] }>; ours?: Partial<Record<Tie, string[]>>; onClose: () => void }) {
    return <Sheet title={title} onClose={onClose}><ProfileWalk code={code} read={read} guide={guide} chain={chain} table={table} versions={versions} ours={ours} /></Sheet>;
}

// ----- Writing -----

/** One responsibility in a form. `raw` goes back untouched until somebody changes the text. */
export interface DutyDraft { id: string; n: number; title: string; detail: string; raw: string; changed: boolean; own?: Guide }
export type ProfileDraft = Omit<ProfileView, 'parts'> & { parts: Record<string, DutyDraft[]> };
export const EMPTY_DRAFT: ProfileDraft = { level: '', cls: '', objective: '', parts: {}, up: [], peer: [], down: [] };
let made = 0; const newId = () => `d${++made}`;
/** `fresh` fills a new role from another one, so its responsibilities get numbers of their own. */
export const draftOf = (p: ProfileView | null, fresh = false): ProfileDraft => (p ? { ...p, parts: Object.fromEntries(Object.entries(p.parts).map(([k, l]) => [k, l.map((d) => ({ id: newId(), n: fresh ? 0 : d.n, title: d.title, detail: d.detail, raw: d.raw, changed: false, own: d.own }))])) } : EMPTY_DRAFT);
export const draftBody = (d: ProfileDraft) => ({ level: d.level, cls: d.cls, objective: d.objective, up: d.up, peer: d.peer, down: d.down, ...(d.skills ? { skills: d.skills.map((s) => s.code) } : {}), parts: Object.fromEntries(Object.entries(d.parts).map(([k, l]) => [k, l.map((x) => ({ n: x.n, raw: x.raw, ...(x.changed ? { title: x.title, detail: x.detail } : {}), ...(x.own ? { own: x.own } : {}) }))])) });
const filled = (d: ProfileDraft) => Object.keys(SECTIONS).filter((k) => k !== 'K' && d.parts[k]?.length).length;
/** What is still missing, in words. Empty when the profile can be saved. */
export const draftMissing = (d: ProfileDraft) => (!d.level ? 'Choose the level' : !d.cls ? 'Choose the technical classification' : d.objective.trim().length < 20 ? 'Describe the objective' : !d.up.length ? 'Give whom this role reports to' : !d.parts.D?.length ? 'Give the key duties' : filled(d) < MIN_SECTIONS ? `Fill ${MIN_SECTIONS - filled(d)} more sections` : '');
export type RoleFinder = (q: string) => Promise<Array<{ code: string; name: string; level?: string }>>;

export function ProfileFields({ d, put, find, code = '', guide, skills }: { /** Reads the HR skills catalog. */ skills?: SkillReader; d: ProfileDraft; put: (p: Partial<ProfileDraft>) => void; find: RoleFinder; /** The role being changed, empty for a new one. */ code?: string; guide?: GuideReader }) {
    const [tie, setTie] = useState<Tie | null>(null), [open, setOpen] = useState(''), [item, setItem] = useState<{ k: string; x: DutyDraft } | null>(null), setPart = (k: string, l: DutyDraft[]) => put({ parts: { ...d.parts, [k]: l } });
    return <>
        <SelectField label='Level *' hint={d.level ? LEVELS[d.level].about : undefined} value={d.level} onChange={(e) => put({ level: e.target.value })}><option value=''>Choose</option>{Object.entries(LEVELS).map(([k, l]) => <option key={k} value={k}>{l.name}</option>)}</SelectField>
        <SelectField label='Technical classification *' value={d.cls} onChange={(e) => put({ cls: e.target.value })}><option value=''>Choose</option>{Object.entries(CLASSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
        <TextArea label='Objective *' rows={3} maxLength={600} value={d.objective} onChange={(e) => put({ objective: e.target.value })} />
        <div className={card}>{TIE_KEYS.map((k) => <button key={k} type='button' onClick={() => setTie(k)} className='flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left text-sm'><span className='min-w-0'><span className='block text-xs text-soft'>{TIES[k]}{k === 'up' ? ' *' : ''}</span><span className={`block break-words font-semibold ${d[k].length ? 'text-ink' : 'text-muted'}`}>{d[k].map((x) => x.name).join(', ') || 'Choose'}</span></span><ChevronRight className='h-4 w-4 shrink-0 text-muted' /></button>)}</div>
        <div><h3 className='text-sm font-semibold text-ink'>Responsibilities</h3><p className='text-xs text-soft'>At least {MIN_SECTIONS} sections. {filled(d)} filled.</p></div>
        <div className='space-y-2'>{Object.entries(SECTIONS).map(([k, l]) => { const mine = d.parts[k] ?? [], on = open === k; return <section key={k} className='rounded-xl border border-line text-sm'>
            <button type='button' aria-expanded={on} onClick={() => setOpen(on ? '' : k)} className='flex min-h-12 w-full items-center justify-between gap-3 px-3 text-left'><span className='min-w-0 font-semibold text-ink'><span className='mr-2 font-mono text-xs font-normal text-muted'>{SECTION_NO[k]}</span>{l}{k === 'D' ? ' *' : ''}</span><span className='flex shrink-0 items-center gap-2 text-xs text-muted'>{mine.length}<ChevronDown className={`h-4 w-4 transition-transform ${on ? 'rotate-180' : ''}`} /></span></button>
            {on && <div className='border-t border-line px-3 pb-3'><ul className='divide-y divide-line'>{mine.map((x) => <li key={x.id}><button type='button' onClick={() => setItem({ k, x })} className='flex min-h-12 w-full items-center gap-3 py-2 text-left'><span className='min-w-0 flex-1 break-words text-ink'>{x.n > 0 && <span className='mr-2 font-mono text-xs text-muted'>{two(x.n)}</span>}{x.title}</span><Pencil className='h-4 w-4 shrink-0 text-muted' /></button></li>)}</ul>{mine.length < MAX_DUTIES && <Button variant='secondary' className='mt-2 w-full' onClick={() => setItem({ k, x: { id: newId(), n: 0, title: '', detail: '', raw: '', changed: true } })}><Plus className='h-4 w-4' /> {k === 'K' ? 'Measure' : 'Responsibility'}</Button>}</div>}
        </section>; })}</div>
        {skills && <SkillField value={d.skills ?? []} read={skills} onChange={(v) => put({ skills: v })} />}
        {item && <DutySheet k={item.k} x={item.x} code={code} guide={guide} taken={(d.parts[item.k] ?? []).filter((y) => y.id !== item.x.id).map((y) => y.title.toLowerCase())} onClose={() => setItem(null)} onDone={(v) => { const l = d.parts[item.k] ?? []; setPart(item.k, !v ? l.filter((y) => y.id !== item.x.id) : l.some((y) => y.id === v.id) ? l.map((y) => (y.id === v.id ? v : y)) : [...l, v]); setItem(null); }} />}
        {tie && <TiePicker title={TIES[tie]} value={d[tie]} find={find} onClose={() => setTie(null)} onDone={(v) => { put({ [tie]: v }); setTie(null); }} />}
    </>;
}
const linesOf = (t: string) => t.split('\n').map((x) => x.replace(/^[\s•*-]+/, '').trim()).filter(Boolean);
/** One responsibility: its title, its explanation and, if wanted, a guide of its own. */
function DutySheet({ k, x, code, guide, taken, onClose, onDone }: { k: string; x: DutyDraft; code: string; guide?: GuideReader; taken: string[]; onClose: () => void; onDone: (v: DutyDraft | null) => void }) {
    const [title, setTitle] = useState(x.title), [detail, setDetail] = useState(x.detail), [own, setOwn] = useState<Record<keyof Guide, string> | null>(x.own ? asText(x.own) : null), [auto, setAuto] = useState<GuideView | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), saved = x.n > 0 && code !== '';
    const load = async () => { setBusy(true); setProblem(''); try { return await guide!(code, `${k}${two(x.n)}`); } catch (e) { setProblem(messageOf(e)); return null; } finally { setBusy(false); } };
    const short = own && GUIDE_KEYS.find((g) => linesOf(own[g]).length < GUIDE[g].least), missing = title.trim().length < 5 ? 'Give a title of at least 5 characters' : taken.includes(title.trim().toLowerCase()) ? 'This title is there already' : short ? `Give at least ${GUIDE[short].least} lines for ${GUIDE[short].name.toLowerCase()}` : '';
    const use = () => onDone({ ...x, title: title.trim(), detail: detail.trim(), changed: x.changed || title.trim() !== x.title || detail.trim() !== x.detail, own: own ? (Object.fromEntries(GUIDE_KEYS.map((g) => [g, linesOf(own[g])])) as unknown as Guide) : undefined });
    return <Sheet title={saved ? `${code}.${SECTION_NO[k]}.${two(x.n)}` : SECTIONS[k]} onClose={onClose} footer={<><Button variant='secondary' onClick={() => onDone(null)}><Trash2 className='h-4 w-4' /> {x.title ? 'Remove' : 'Leave'}</Button><Button className='flex-1' disabled={!!missing} onClick={use}>Use</Button></>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <Field label='Title *' maxLength={260} value={title} onChange={(e) => setTitle(e.target.value)} />
        {k !== 'K' && <TextArea label='Explanation' rows={4} maxLength={700} value={detail} onChange={(e) => setDetail(e.target.value)} />}
        {k !== 'K' && own && <>{GUIDE_KEYS.map((g) => <TextArea key={g} label={`${GUIDE[g].name} *`} hint={`One on each line, at least ${GUIDE[g].least}.`} rows={Math.min(9, linesOf(own[g]).length + 1)} maxLength={4600} value={own[g]} onChange={(e) => setOwn({ ...own, [g]: e.target.value })} />)}<Button variant='secondary' className='w-full' onClick={() => setOwn(null)}>Use the guide of the library</Button></>}
        {k !== 'K' && !own && saved && guide && !auto && <Button variant='secondary' className='w-full' busy={busy} onClick={() => void load().then(setAuto)}><ClipboardCheck className='h-4 w-4' /> Assessment and learning</Button>}
        {k !== 'K' && !own && auto && <div className='space-y-3 text-sm'><GuideLines lines={auto.lines} /><Button variant='secondary' className='w-full' onClick={() => setOwn(asText(Object.fromEntries(GUIDE_KEYS.map((g) => [g, auto.lines.filter((y) => y.kind === g).map((y) => y.text)])) as unknown as Guide))}><Pencil className='h-4 w-4' /> Write our own</Button></div>}
        {k !== 'K' && !own && !saved && <p className='text-xs text-soft'>Its assessment criteria, learning, questions and evidence are put together when you save.</p>}
        {missing && <p className='text-sm text-warn'>{missing}.</p>}
    </Sheet>;
}
const asText = (g: Guide) => Object.fromEntries(GUIDE_KEYS.map((k) => [k, g[k].join('\n')])) as Record<keyof Guide, string>;
function TiePicker({ title, value, find, onClose, onDone }: { title: string; value: TiePlace[]; find: RoleFinder; onClose: () => void; onDone: (v: TiePlace[]) => void }) {
    const [mine, setMine] = useState(value), [q, setQ] = useState(''), { rows, problem } = useFind(q, find), typed = q.trim(), id = (x: TiePlace) => x.code || x.name, add = (x: TiePlace) => { if (!mine.some((y) => id(y) === id(x))) setMine([...mine, x]); setQ(''); };
    return <Sheet title={title} onClose={onClose} footer={<Button className='flex-1' onClick={() => onDone(mine)}>Use</Button>}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        {mine.length > 0 && <ul className='space-y-2'>{mine.map((x) => <li key={id(x)} className='flex items-center gap-1 rounded-xl border border-line pl-3 text-sm'><span className='min-w-0 flex-1 break-words py-2 font-semibold text-ink'>{x.name}</span><button type='button' aria-label={`Remove ${x.name}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => setMine(mine.filter((y) => id(y) !== id(x)))}><X className='h-4 w-4' /></button></li>)}</ul>}
        <SearchField label='Search universal roles' placeholder='Name, other name or code' value={q} onChange={(e) => setQ(e.target.value)} />
        {typed.length > 2 && <Button variant='secondary' className='w-full' onClick={() => add({ code: '', name: typed })}>Use the words “{typed}”</Button>}
        <ul className='divide-y divide-line'>{rows?.map((r) => <li key={r.code}><button type='button' onClick={() => add({ code: r.code, name: r.name })} className='min-h-14 w-full py-2 text-left text-sm'><span className='block break-words font-semibold text-ink'>{r.name}</span><span className='block text-xs text-soft'>{[r.code, levelName(r.level)].filter(Boolean).join('. ')}</span></button></li>)}</ul>
    </Sheet>;
}
function useFind(q: string, find: RoleFinder) {
    const [rows, setRows] = useState<Awaited<ReturnType<RoleFinder>> | null>(null), [problem, setProblem] = useState('');
    useEffect(() => { if (q.trim().length < 2) { setRows(null); return; } let live = true; const t = setTimeout(() => { find(q).then((x) => { if (live) setRows(x.slice(0, 40)); }).catch((e) => { if (live) setProblem(messageOf(e)); }); }, 250); return () => { live = false; clearTimeout(t); }; }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
    return { rows, problem };
}
/** Fills a new profile from a role that is close to it. */
export function StartFrom({ find, read, onDone }: { find: RoleFinder; read: (code: string) => Promise<ProfileView | null>; onDone: (d: ProfileDraft, name: string) => void }) {
    const [q, setQ] = useState(''), [busy, setBusy] = useState(false), [failed, setFailed] = useState(''), { rows, problem } = useFind(q, find);
    const take = async (r: { code: string; name: string }) => { setBusy(true); setFailed(''); try { const p = await read(r.code); if (p) { onDone(draftOf(p, true), r.name); setQ(''); } else setFailed('That role has no profile yet.'); } catch (e) { setFailed(messageOf(e)); } setBusy(false); };
    return <div className={`${card} space-y-2`}><SearchField label='Start from a similar role' placeholder='Start from a similar role' value={q} onChange={(e) => setQ(e.target.value)} />{(problem || failed) && <Alert tone='error'>{problem || failed}</Alert>}{busy && <Spinner />}{!busy && rows && <ul className='max-h-56 divide-y divide-line overflow-y-auto'>{rows.map((r) => <li key={r.code}><button type='button' onClick={() => void take(r)} className='min-h-12 w-full py-1.5 text-left text-sm'><span className='block break-words font-semibold text-ink'>{r.name}</span><span className='block text-xs text-soft'>{[r.code, levelName(r.level)].filter(Boolean).join('. ')}</span></button></li>)}</ul>}</div>;
}
