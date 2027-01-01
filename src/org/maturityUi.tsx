import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BookOpenCheck, Boxes, Building2, Check, ChevronRight, ClipboardCheck, Cpu, Crown, Droplets, Factory, FileText, FlaskConical, FolderKanban, GraduationCap, Handshake, HardHat, HeartHandshake, Landmark, Layers, Leaf, Minus, Paperclip, Recycle, ShieldAlert, ShoppingCart, Sparkles, Sprout, TrendingUp, Truck, Users, UsersRound, Warehouse, Wrench, X, type LucideIcon } from 'lucide-react';
import { Toggle } from '../admin/kit';
import { appConfirm } from '../components/dialogs';
import { messageOf } from '../components/screen';
import { useWorkspaceHeight } from '../components/useWorkspaceLayout';
import { callBackend } from '../lib/backend';
import { isHit, resolveRecord, type RecordCard } from '../lib/recordRefs';
import { navigate } from '../lib/route';
import { percentOf, RUN_STATUS, type RunStatus, type SectionType } from '../shared/maturity';
import type { Issue, PeopleRules, Team } from '../shared/maturityPeople';
import type { Calendar, Kpi } from '../shared/maturityPlan';
import type { Prefs } from '../shared/maturityTeam';
import type { Gate } from '../shared/maturityStages';
import { REF_FILL, REF_INK, scoreFill, scoreInk } from '../shared/score';

// Shared pieces of the Organization Maturity screens: types, wording, status, score colours and evidence.

export type Row = Record<string, any>;
export type Link = { type: string; id: string };
export type Attachment = { id: string; name: string };
/** What a program holds for one cost center. */
export type Content = { stages: number; themes: number; criteria: number; critical: number };
export const contentText = (x: Content) => [`${x.stages} ${x.stages === 1 ? 'stage' : 'stages'}`, `${x.themes} ${x.themes === 1 ? 'theme' : 'themes'}`, `${x.criteria} ${x.criteria === 1 ? 'criterion' : 'criteria'}`].join(' · ');
export type Program = { code: string; name: string; contentStatus: string; enabled: boolean; criticalCount?: number; origin?: 'master' | 'adapted' | 'own'; criterionCount: number; sharedCount?: number; typeCounts?: Record<string, number>; /** For each department, how many criteria ask about one kind of equipment. */ equipmentCounts?: Record<string, Record<string, number>>; themes: Row[]; stages: Row[] };
/** A cost center of the site, under the name and code that the organization uses. */
export type Section = { id: string; name: string; code: string; department: string; takeOver: { name: string; type: string; assessees: string[]; programs: Record<string, Row> } | null; siteId: string; siteName: string; configured: boolean; included: boolean; type: string; without?: string[]; equipmentKnown?: boolean; metrics?: Row; programs: Record<string, Row>; revision: string };
export type Site = { id: string; name: string; path: string; teams: { site: Team; sponsor: Team }; revision: string; canConfigure: boolean; sponsor?: boolean; metrics?: Row; whole: boolean; calendar: Calendar | null; own: boolean; kpis: Record<string, Kpi>; upper: Row[]; sections: Section[] };
/** A department as MEMS keeps it. A retired one stays readable and is not offered any more. */
export type Department = SectionType & { description?: string; retired?: boolean; criteria?: number };
export type Equipment = { code: string; name: string; description: string };
export type Dashboard = { today: string; now: string; zone: string; calendar: Calendar | null; siteCalendars: boolean; kpis: Record<string, Kpi>; requests: Row[]; testMode: boolean; me: { uid: string; coordinator: boolean; superAdmin: boolean }; memberships?: Row[]; prefs?: Prefs | null; names: Record<string, string>; coordinators: string[]; earlierCoordinators: string[]; rules: PeopleRules | null; issues: Issue[]; settingsRevision: string; sectionTypes: Department[]; equipment?: Equipment[]; gate: Gate; visitors: boolean; assurance: { reviewers: string[]; share: number }; management: boolean; industry: string; programs: Program[]; catalogStatus: string; sites: Site[]; runs: Row[]; actions: Row[]; reports: Row[]; legacy: Record<'assessments' | 'configurations' | 'actions' | 'files', number> | null };

export const API = '/api/org/maturity/';
/** How a criterion is tested, and the KPIs that it moves. */
export const Tested = ({ c, names, open }: { c: Row; names?: Record<string, string>; open?: boolean }) => (c.test || c.kpis?.length ? <details open={open} className='group rounded-xl border border-line bg-page'><summary className='flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold text-ink'><span className='min-w-0 flex-1'>How it is tested</span>{c.kpis?.length > 0 && <span className='shrink-0 text-xs font-normal text-muted'>{c.kpis.length} {c.kpis.length === 1 ? 'KPI' : 'KPIs'}</span>}<span aria-hidden className='text-muted transition-transform group-open:rotate-90'>›</span></summary><div className='space-y-2 px-3 pb-3 text-sm'>{c.test && <p className='text-ink'>{c.test}</p>}{c.kpis?.length > 0 && <div><p className='text-xs text-muted'>KPIs that it moves</p><ul className='mt-1 flex flex-wrap gap-1.5'>{c.kpis.map((k: string) => <li key={k} className='rounded-lg border border-line bg-panel px-2 py-1 text-xs text-ink'>{names?.[k] ?? k}</li>)}</ul></div>}</div></details> : null);
export const post = <T,>(action: string, body: Row = {}, signal?: AbortSignal) => callBackend<T>(API + action, body, signal);
export const go = (tab: string, id = '') => navigate('organization_home/maturity/' + tab + (id ? '/' + encodeURIComponent(id) : ''));
export const panel = 'min-w-0 rounded-2xl border border-line bg-panel p-3 text-ink sm:p-4';
export const FREQUENCIES: Array<[string, string]> = [['weekly', 'Weekly'], ['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['half_yearly', 'Half-yearly'], ['yearly', 'Yearly']];
export const frequencyName = (key: string) => FREQUENCIES.find(([k]) => k === key)?.[1] ?? key;
export const words = (value: unknown) => { const s = String(value ?? '').replaceAll('_', ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const day = (value: unknown) => {
    const s = String(value ?? '').slice(0, 10), at = new Date(s + 'T00:00:00Z');
    return s && Number.isFinite(at.getTime()) ? at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Not set';
};
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
export const people = (names: Record<string, string>, uids: string[] | undefined, none = 'Nobody yet') => (uids?.length ? uids.map((u) => names[u] || 'Someone in your organization').join(', ') : none);
export const placeName = (s: { name: string; code: string }) => (s.code ? `${s.name} (${s.code})` : s.name);
/** Cost centers under their departments, in the order of the server. */
export const byDepartment = <T extends { department: string }>(list: T[]) => [...new Set(list.map((s) => s.department))].map((name) => ({ name, list: list.filter((s) => s.department === name) }));
export const typeName = (types: SectionType[], code: string) => types.find((t) => t.code === code)?.name ?? code;
export const kindName = (kind: string) => (kind === 'baseline' ? 'Baseline' : 'Assessment');

// ----- Identity: every program and type of work has its own colour and icon, mixed with the theme. Status colours stay apart -----

const PROGRAM_MARK: Record<string, [number, LucideIcon]> = { '5S': [190, Sparkles], AC: [225, Factory], AM: [28, Wrench], TEA: [290, Users], SUS: [150, Recycle], OHS: [45, HardHat], QMS: [262, ClipboardCheck], ENV: [120, Leaf], LDR: [330, Crown], SKL: [205, GraduationCap], CI: [170, TrendingUp], STW: [240, BookOpenCheck], DAT: [275, Cpu], RSK: [12, ShieldAlert], CUS: [310, HeartHandshake] };
const TYPE_MARK: Record<string, [number, LucideIcon]> = { MFG: [225, Factory], MNT: [28, Wrench], QLT: [262, ClipboardCheck], PRC: [330, ShoppingCart], WHS: [45, Warehouse], LOG: [190, Truck], PLN: [240, FolderKanban], HSE: [150, HardHat], UTL: [205, Droplets], LAB: [290, FlaskConical], PRJ: [170, FolderKanban], SAL: [310, Handshake], HRM: [275, UsersRound], FIN: [120, Landmark], ICT: [250, Cpu], ADM: [212, Building2] };
const hash = (s: string) => [...s].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 360, 7);
export type Mark = [number, LucideIcon];
export const programMark = (code: string): Mark => PROGRAM_MARK[code.replace('MAT-PRG-', '')] ?? [hash(code), Layers];
export const typeMark = (code: string): Mark => TYPE_MARK[code] ?? [hash(code), Boxes];
export const SITE_MARK: Mark = [205, Building2], SPROUT: Mark = [150, Sprout], PEOPLE_MARK: Mark = [290, UsersRound];
export const tint = (hue: number, share = 14) => `color-mix(in oklab, hsl(${hue} 80% 50%) ${share}%, rgb(var(--c-panel)))`;
export const tintInk = (hue: number) => `color-mix(in oklab, hsl(${hue} 80% 42%) 70%, rgb(var(--c-ink)))`;
export function Tile({ mark: [hue, Icon], off, small }: { mark: Mark; off?: boolean; small?: boolean }) {
    return <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-xl ${small ? 'h-8 w-8' : 'h-10 w-10'} ${off ? 'border border-dashed border-line text-muted' : ''}`} style={off ? undefined : { background: tint(hue, 20), color: tintInk(hue) }}><Icon className={small ? 'h-4 w-4' : 'h-5 w-5'} /></span>;
}
/** The opening card of a page: what it is about and how far it is, with the share as a number and a bar. */
export function Hero({ mark, title, part, whole, unit, children }: { mark: Mark; title: string; part: number; whole: number; unit: string; children?: ReactNode }) {
    const share = percent(part, whole);
    return <section className='space-y-3 rounded-2xl border p-4' style={{ background: `linear-gradient(120deg, ${tint(mark[0], 24)}, ${tint((mark[0] + 50) % 360, 9)})`, borderColor: tint(mark[0], 40) }}>
        <div className='flex items-center gap-3'><Tile mark={mark} /><div className='min-w-0 flex-1'><h2 className='break-words text-base font-semibold text-ink'>{title}</h2><p className='text-sm text-soft'>{part} of {whole} {unit}</p></div><p className='text-2xl font-bold tabular-nums' style={{ color: whole ? scoreInk(share) : undefined }}>{share}%</p></div>
        <div role='progressbar' aria-label={title} aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} className='h-2 overflow-hidden rounded-full bg-panel'><div className='h-full rounded-full' style={{ width: share + '%', background: scoreFill(share) }} /></div>
        {children}
    </section>;
}

// ----- Choosing several -----

export function Tick({ checked, label, onChange, disabled }: { checked: boolean | 'some'; label: string; onChange: (value: boolean) => void; disabled?: boolean }) {
    return <button type='button' role='checkbox' aria-checked={checked === 'some' ? 'mixed' : checked} aria-label={label} disabled={disabled} onClick={() => onChange(checked !== true)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-40'><span className={`flex h-6 w-6 items-center justify-center rounded-md border-2 ${checked ? 'border-brand bg-brand text-onbrand' : 'border-muted'}`}>{checked === 'some' ? <Minus aria-hidden className='h-4 w-4' /> : checked ? <Check aria-hidden className='h-4 w-4' /> : null}</span></button>;
}
/** Select all, with how many are chosen as a number and a share. */
export function SelectAll({ chosen, total, onChange, children }: { chosen: number; total: number; onChange: (all: boolean) => void; children?: ReactNode }) {
    return <div className='flex flex-wrap items-center gap-x-1 gap-y-2 rounded-xl border border-line bg-page pr-2'><Tick label='Select all' checked={chosen === 0 ? false : chosen === total ? true : 'some'} disabled={!total} onChange={onChange} /><button type='button' disabled={!total} onClick={() => onChange(chosen !== total)} className='min-h-11 min-w-0 flex-1 text-left text-sm font-semibold text-ink'>{chosen === total && total ? 'Clear all' : 'Select all'}<span className='ml-2 whitespace-nowrap text-xs font-normal text-muted'>{chosen} of {total} · {percent(chosen, total)}%</span></button>{children}</div>;
}

// ----- Status -----

type Tone = 'brand' | 'muted' | 'danger' | 'warn' | 'info';
export const isLate = (date: unknown, open: boolean) => open && !!date && String(date).slice(0, 10) < today();
/** Each status has its own colour: created blue, active green, under review amber, archived grey. Red is only for overdue. */
const RUN_TONE: Record<RunStatus, Tone> = { created: 'info', active: 'brand', under_review: 'warn', archived: 'muted' };
export const runState = (run: Row): { label: string; tone: Tone } => ({ label: RUN_STATUS[run.status as RunStatus] ?? words(run.status), tone: RUN_TONE[run.status as RunStatus] ?? 'muted' });
/** An assessment is late after its due date; once it is under review, after the last day of the review. */
export const runLate = (run: Row) => isLate((run.status === 'under_review' && run.closesOn) || run.scheduledDate, run.status !== 'archived');
export const actionState = (a: Row): { label: string; tone: Tone } => (a.status === 'closed' ? { label: 'Closed', tone: 'brand' } : a.status === 'verification' ? { label: 'To verify', tone: 'warn' } : a.verificationNote ? { label: 'Returned', tone: 'danger' } : { label: 'Open', tone: 'muted' });
const PILL: Record<Tone, number | null> = { brand: 100, warn: 50, danger: 0, muted: null, info: null };
/** Status label in the colours of the scores, mixed with the ink of the theme so that yellow stays readable on a light page. */
export function Badge({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
    const n = PILL[tone];
    if (tone === 'info') return <span className='inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium' style={{ color: REF_INK, background: `color-mix(in oklab, ${REF_FILL} 16%, transparent)` }}>{children}</span>;
    return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${n === null ? 'bg-line text-soft' : ''}`} style={n === null ? undefined : { color: scoreInk(n), background: `color-mix(in oklab, ${scoreFill(n)} 16%, transparent)` }}>{children}</span>;
}
export function StatusBadge({ state, late }: { state: { label: string; tone: Tone }; late?: boolean }) {
    return <span className='inline-flex flex-wrap items-center gap-1'><Badge tone={state.tone}>{state.label}</Badge>{late && <Badge tone='danger'>Overdue</Badge>}</span>;
}

// ----- Scores: red through yellow to green; blue is always a reference (target or last result) -----

export const scoreText = (score: unknown) => (typeof score === 'number' ? `${Number(score.toFixed(2))}/5 · ${Math.round(percentOf(score))}%` : 'Not assessed');
const position = (score: number) => Math.min(100, Math.max(0, percentOf(score)));
export function ScorePill({ score }: { score: unknown }) {
    if (typeof score !== 'number') return <span className='text-muted'>Not assessed</span>;
    return <span className='inline-flex items-center gap-1.5 whitespace-nowrap font-semibold tabular-nums' style={{ color: scoreInk(position(score)) }}><span aria-hidden className='h-2.5 w-2.5 rounded-full' style={{ background: scoreFill(position(score)) }} />{scoreText(score)}</span>;
}
export function ScoreBar({ label, note, score, reference, referenceLabel = 'Target', mark, onClick }: { label: string; mark?: Mark; note?: string; score: number | null; reference?: number | null; referenceLabel?: string; onClick?: () => void }) {
    const hasReference = typeof reference === 'number';
    const bars = <>
        <span className='flex flex-wrap items-baseline justify-between gap-x-3'><span className='min-w-0 break-words text-sm font-medium text-ink'>{label}</span><span className='text-sm'><ScorePill score={score} /></span></span>
        <span aria-hidden className='relative mt-1.5 block h-2.5 rounded-full bg-line'>
            {score !== null && <span className='absolute inset-y-0 left-0 rounded-full' style={{ width: position(score) + '%', background: scoreFill(position(score)) }} />}
            {hasReference && <span className='absolute -inset-y-1 w-1 -translate-x-1/2 rounded-full' style={{ left: position(reference) + '%', background: REF_FILL }} />}
        </span>
        {(note || hasReference) && <span className='mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted'><span>{note}</span>{hasReference && <span style={{ color: REF_INK }}>{referenceLabel} {Number(reference.toFixed(2))}/5 · {Math.round(percentOf(reference))}%</span>}</span>}
    </>;
    const body = mark ? <span className='flex items-center gap-3'><Tile mark={mark} /><span className='min-w-0 flex-1'>{bars}</span></span> : bars;
    return onClick ? <button type='button' onClick={onClick} className='block min-h-11 w-full rounded-lg p-2 text-left hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>{body}</button> : <div className='p-2'>{body}</div>;
}

// ----- Layout -----

/** Page with the submodule header fixed on top; only the content under it scrolls. */
export function Workspace({ header, children, flush }: { header: ReactNode; children: ReactNode; flush?: boolean }) {
    const frame = useRef<HTMLDivElement>(null), height = useWorkspaceHeight(frame);
    return <div ref={frame} style={height ? { height } : undefined} className='flex h-[calc(100dvh-7rem)] min-w-0 max-w-full flex-col text-ink'>
        <div className='shrink-0'>{header}</div>
        <div className={flush ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-3' : 'min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-3'}>{children}</div>
    </div>;
}
export function Section({ title, note, right, mark, children }: { title: string; note?: string; right?: ReactNode; mark?: Mark; children: ReactNode }) {
    return <section className={panel + ' space-y-3'}><div className='flex flex-wrap items-center justify-between gap-2'><div className='flex min-w-0 items-center gap-2.5'>{mark && <Tile mark={mark} small />}<h2 className='min-w-0 break-words text-sm font-semibold'>{title}</h2></div>{right}</div>{note && <p className='text-sm text-muted'>{note}</p>}{children}</section>;
}
export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
    return <div className='space-y-2 rounded-xl border border-dashed border-line p-5 text-center'><p className='text-sm font-semibold text-ink'>{title}</p><p className='text-sm text-muted'>{children}</p>{action && <div className='flex justify-center pt-1'>{action}</div>}</div>;
}
export function Facts({ items }: { items: Array<[string, ReactNode]> }) {
    return <dl className='grid grid-cols-2 gap-x-4 gap-y-3'>{items.map(([label, value]) => <div key={label} className='min-w-0'><dt className='text-xs text-muted'>{label}</dt><dd className='mt-0.5 break-words text-sm text-ink'>{value}</dd></div>)}</dl>;
}
/** A list entry that opens on its own page. */
export function OpenRow({ title, detail, right, mark, off, tick, onClick }: { title: string; detail: ReactNode; right?: ReactNode; mark?: Mark; off?: boolean; tick?: ReactNode; onClick: () => void }) {
    return <li className={tick ? 'flex items-center' : undefined}>{tick}<button type='button' onClick={onClick} className='flex min-h-14 w-full items-center gap-3 rounded-lg px-1 py-2.5 text-left hover:bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>{mark && <Tile mark={mark} off={off} />}<span className='min-w-0 flex-1'><span className='block break-words text-sm font-semibold text-ink'>{title}</span><span className='mt-0.5 block text-xs text-muted'>{detail}</span>{right && <span className='mt-1.5 block sm:hidden'>{right}</span>}</span>{right && <span className='hidden shrink-0 sm:block'>{right}</span>}<ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-muted' /></button></li>;
}

// ----- Controls -----

/** A yes/no setting: its name, what it does, and the standard switch. */
export function SwitchRow({ label, hint, checked, onChange, disabled, mark }: { label: string; mark?: Mark; hint?: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
    return <div className='flex min-h-14 items-center gap-3 rounded-xl border border-line bg-panel px-3 py-2' style={mark && checked ? { background: tint(mark[0], 10), borderColor: tint(mark[0], 45) } : undefined}>{mark && <Tile mark={mark} off={!checked} />}<div className='min-w-0 flex-1'><p className={`text-sm text-ink ${mark ? 'font-semibold' : ''}`}>{label}</p>{hint && <p className='mt-0.5 text-xs text-muted'>{hint}</p>}</div><Toggle label={label} checked={checked} onChange={onChange} disabled={disabled} /></div>;
}
/** File choice that looks and behaves like the other buttons, with keyboard focus. */
export function FileButton({ label, accept, onFile, disabled }: { label: string; accept: string; onFile: (file: File) => void; disabled?: boolean }) {
    const id = useId();
    return <span className='inline-flex'>
        <input id={id} type='file' accept={accept} disabled={disabled} className='peer sr-only' onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onFile(file); }} />
        <label htmlFor={id} className='flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold text-soft peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-brand peer-disabled:pointer-events-none peer-disabled:opacity-50'><Paperclip aria-hidden className='h-4 w-4' />{label}</label>
    </span>;
}

// ----- Evidence -----

const DIRECT = ['WR', 'WO', 'PR', 'PRQ', 'PO', 'MO'];
export const leave = async (unsaved: boolean) => !unsaved || appConfirm('You have changes that are not saved. Leave without saving them?');
function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
    return <button type='button' aria-label={label} title={label} onClick={onClick} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><X aria-hidden className='h-4 w-4' /></button>;
}
export function EvidenceRecord({ type, id, unsaved, onRemove }: Link & { unsaved: boolean; onRemove?: () => void }) {
    const [card, setCard] = useState<RecordCard | null>(null);
    useEffect(() => { let live = true; void resolveRecord(type, id).then((c) => { if (live) setCard(c); }); return () => { live = false; }; }, [type, id]);
    const hit = card && isHit(card) ? card : null;
    const open = async () => { if (hit && await leave(unsaved)) navigate('organization_home/' + hit.link + (DIRECT.includes(type) ? '/' + encodeURIComponent(hit.id) : '')); };
    return <li className='flex items-center rounded-xl border border-line bg-page'>
        {hit ? <button type='button' onClick={() => void open()} className='flex min-h-12 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left'><span className='flex h-8 w-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-xs font-bold text-brand'>{type}</span><span className='min-w-0 flex-1'><span className='block truncate text-sm font-semibold text-ink'>{hit.ref}</span><span className='block truncate text-xs text-muted'>{hit.title || hit.label}</span></span><ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-muted' /></button>
            : <p className='min-h-12 min-w-0 flex-1 px-3 py-3 text-sm text-muted'>{card ? `${type} ${id}: ${'hidden' in card && card.hidden ? 'not available to you' : 'not found'}` : 'Loading linked record…'}</p>}
        {onRemove && <RemoveButton label={`Remove ${hit?.ref ?? id}`} onClick={onRemove} />}
    </li>;
}
/** Linked records and attached files, the same everywhere evidence is shown. */
export function EvidenceList({ links = [], attachments = [], unsaved = false, onError, onRemoveLink, onRemoveFile }: { links?: Link[]; attachments?: Attachment[]; unsaved?: boolean; onError: (message: string) => void; onRemoveLink?: (link: Link) => void; onRemoveFile?: (file: Attachment) => void }) {
    if (!links.length && !attachments.length) return null;
    const openFile = async (id: string) => { try { const r = await post<{ url: string }>('attachment/open', { id }); window.open(r.url, '_blank', 'noopener,noreferrer'); } catch (e) { onError(e instanceof Error ? e.message : String(e)); } };
    return <ul className='space-y-2'>
        {links.map((l) => <EvidenceRecord key={l.type + l.id} type={l.type} id={l.id} unsaved={unsaved} onRemove={onRemoveLink && (() => onRemoveLink(l))} />)}
        {attachments.map((a) => <li key={a.id} className='flex items-center rounded-xl border border-line bg-page'><button type='button' onClick={() => void openFile(a.id)} className='flex min-h-12 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left text-sm text-ink'><FileText aria-hidden className='h-5 w-5 shrink-0 text-brand' /><span className='min-w-0 flex-1 break-words'>{a.name}</span></button>{onRemoveFile && <RemoveButton label={`Remove ${a.name}`} onClick={() => onRemoveFile(a)} />}</li>)}
    </ul>;
}
export const hasEvidence = (r: Row) => !!(String(r.explanation ?? '').trim() || String(r.interview ?? '').trim() || (r.attachments ?? []).length || (r.links ?? []).length);
/** A saved answer, read only: the level or the reason it does not apply, the notes and the evidence. */
export function ResultView({ result, onError, unsaved }: { result: Row; onError: (message: string) => void; unsaved?: boolean }) {
    const notes = ([['Reason it does not apply', result.naReason], ['Observation', result.explanation], ['Interview', result.interview], ['Finding', result.finding], ['Changed by the moderator', result.moderationReason]] as Array<[string, string]>).filter(([, v]) => v);
    return <div className='space-y-3'>
        <p className='text-sm font-semibold'>{result.status === 'na' ? 'Not applicable' : <>Level {result.score} of 5{result.status === 'projected' && ', a projection without valid proof'}</>}</p>
        {notes.map(([label, value]) => <div key={label}><p className='text-xs text-muted'>{label}</p><p className='mt-0.5 whitespace-pre-wrap break-words text-sm text-ink'>{value}</p></div>)}
        <EvidenceList links={result.links} attachments={result.attachments} unsaved={unsaved} onError={onError} />
    </div>;
}

// ----- Saving -----

/** Warns before the page is closed with changes that are not saved. */
export const useDirty = (dirty: boolean) => useEffect(() => { if (!dirty) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [dirty]);
/** Saves one after the other, so that each cost center is checked and audited by itself; what fails stays chosen. */
export function useBulk(run: (s: Section) => Promise<unknown>, reload: () => void) {
    const [at, setAt] = useState(0), [busy, setBusy] = useState(false), [failed, setFailed] = useState<Record<string, string>>({});
    async function start(list: Section[]) { setBusy(true); setFailed({}); const wrong: Record<string, string> = {}; for (const [i, s] of list.entries()) { setAt(i + 1); try { await run(s); } catch (e) { wrong[s.id] = messageOf(e); } } setFailed(wrong); setBusy(false); reload(); return Object.keys(wrong); }
    return { at, busy, failed, start };
}
