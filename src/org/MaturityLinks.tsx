import { useMemo, useState } from 'react';
import { Boxes, ClipboardCheck, ExternalLink, Factory, FolderKanban, Goal, HardHat, HeartHandshake, Landmark, ListChecks, Recycle, ShieldCheck, ShoppingCart, Truck, UsersRound, Wrench, type LucideIcon } from 'lucide-react';
import { Button, Spinner, useLoad } from '../admin/kit';
import RichTable, { type Column } from '../components/RichTable';
import Sheet from '../components/Sheet';
import { Screen, Segmented } from '../components/screen';
import { Alert } from '../components/ui';
import { navigate } from '../lib/route';
import { KPI_LINKS, LINK_MODULES, LINK_STATES, WAVES, countLinks, type KpiLink, type LinkModule, type LinkState, type Wave } from '../shared/kpiLinks';
import { METRICS, metricOf } from '../shared/maturityAssess';
import { REF_FILL, REF_INK, scoreFill, scoreInk } from '../shared/score';
import { EmptyState, Facts, Section as Panel, Tile, go, percent, post, type Mark } from './maturityUi';

// How the KPIs of the library are linked to the modules of MEMS: what is linked, what could be, and what is missing. The list
// of links is in shared/kpiLinks.ts; names, formulas and the number of criteria come from the server.

interface Info { code: string; name: string; unit: string; how: string; criteria: number; here: number }
type KpiRow = KpiLink & Info & { moduleName: string };
const MARK: Record<LinkModule, Mark> = { mat: [190, Goal], mnt: [28, Wrench], ast: [225, Boxes], mfg: [240, Factory], inv: [45, Truck], prc: [330, ShoppingCart], prj: [170, FolderKanban], saf: [12, HardHat], qlt: [262, ClipboardCheck], sus: [150, Recycle], fin: [120, Landmark], hr: [275, UsersRound], gov: [212, ShieldCheck], sal: [310, HeartHandshake], wfl: [205, ListChecks as LucideIcon] };
const ORDER: LinkState[] = ['linked', 'ready', 'possible', 'missing'], FILL: Record<LinkState, string> = { linked: scoreFill(100), ready: scoreFill(70), possible: scoreFill(45), missing: scoreFill(0) }, INK: Record<LinkState, string> = { linked: scoreInk(100), ready: scoreInk(70), possible: scoreInk(45), missing: scoreInk(0) };
const useLinks = () => { const { data, error, loading } = useLoad(() => post<{ kpis: Info[] }>('kpi/links'), []), rows = useMemo<KpiRow[]>(() => { const by = new Map((data?.kpis ?? []).map((k) => [k.code, k])); return KPI_LINKS.flatMap((l) => { const k = by.get(l.kpi); return k ? [{ ...l, ...k, moduleName: LINK_MODULES[l.module].name }] : []; }); }, [data]); return { rows, error, loading: loading && !data }; };

const Dot = ({ s }: { s: LinkState }) => <span className='inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold' style={{ color: INK[s] }}><span aria-hidden className='h-2.5 w-2.5 rounded-full' style={{ background: FILL[s] }} />{LINK_STATES[s].label}</span>;
function Bar({ list, tall }: { list: readonly KpiLink[]; tall?: boolean }) { const n = countLinks(list); return <span role='img' aria-label={ORDER.filter((s) => n[s]).map((s) => `${n[s]} ${LINK_STATES[s].label.toLowerCase()}`).join(', ')} className={`flex gap-0.5 overflow-hidden rounded-full bg-line ${tall ? 'h-4' : 'h-2.5'}`}>{ORDER.filter((s) => n[s]).map((s) => <span key={s} style={{ flex: n[s], background: FILL[s] }} />)}</span>; }
function Counts({ list, on, onState }: { list: readonly KpiLink[]; on?: LinkState | ''; onState?: (s: LinkState) => void }) {
    const n = countLinks(list); return <ul className='grid grid-cols-2 gap-2 sm:grid-cols-4'>{ORDER.map((s) => { const body = <><Dot s={s} /><span className='block text-xl font-bold tabular-nums text-ink'>{n[s]} <span className='text-sm font-medium text-muted'>· {percent(n[s], list.length)}%</span></span><span className='block text-xs text-muted'>{LINK_STATES[s].note}</span></>; return <li key={s}>{onState ? <button type='button' aria-pressed={on === s} disabled={!n[s]} onClick={() => onState(s)} className='h-full w-full rounded-xl border bg-page p-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-60' style={{ borderColor: on === s ? REF_FILL : 'rgb(var(--c-line))' }}>{body}</button> : <div className='h-full rounded-xl bg-page p-2.5'>{body}</div>}</li>; })}</ul>;
}
const COLUMNS: Array<Column<KpiRow>> = [
    { key: 'kpi', label: 'KPI', value: (r) => r.name }, { key: 'module', label: 'Module', value: (r) => r.moduleName }, { key: 'state', label: 'State', value: (r) => LINK_STATES[r.state].label, render: (r) => <Dot s={r.state} /> }, { key: 'todo', label: 'What is left', value: (r) => r.todo }, { key: 'wave', label: 'Step', value: (r) => (r.wave ? `${r.wave}. ${WAVES[r.wave]}` : '') },
    { key: 'source', label: 'Records', value: (r) => r.source }, { key: 'here', label: 'Criteria in your programs', type: 'number', noTotal: true, value: (r) => r.here }, { key: 'criteria', label: 'Criteria in all programs', type: 'number', noTotal: true, value: (r) => r.criteria }, { key: 'how', label: 'Formula', value: (r) => r.how, hidden: true }, { key: 'unit', label: 'Unit', value: (r) => r.unit, hidden: true }, { key: 'code', label: 'Code', value: (r) => r.kpi, hidden: true },
];
const One = ({ r, onClose }: { r: KpiRow; onClose: () => void }) => { const m = metricOf(r.metric); return <Sheet title={r.name} onClose={onClose}><p><Dot s={r.state} /></p><Facts items={[['Module', r.moduleName], ['Code', r.kpi], ['Formula', r.how], ['Unit', r.unit], ['Records', r.source], ['Figure in MEMS', m ? m.name : r.state === 'linked' ? 'For each person' : 'None yet'], ['Criteria that move it', `${r.here} in your programs, ${r.criteria} in all`], ['Step', r.wave ? `${r.wave}. ${WAVES[r.wave]}` : 'Done']]} />{r.todo && <Alert tone='info'><strong>What is left:</strong> {r.todo}</Alert>}{m && <Button variant='secondary' onClick={() => navigate(`organization_home/${m.link}`)}><ExternalLink aria-hidden className='h-4 w-4' />Open the records</Button>}</Sheet>; };

/** The dashboard: all modules, each with its share. */
export function Linkages() {
    const { rows, error, loading } = useLinks(), [look, setLook] = useState<'modules' | 'plan' | 'table'>('modules'), [open, setOpen] = useState<KpiRow | null>(null);
    if (error) return <Alert tone='error'>{error}</Alert>; if (loading) return <Spinner />;
    const modules = (Object.keys(LINK_MODULES) as LinkModule[]).map((m) => ({ m, list: rows.filter((r) => r.module === m) })).filter((x) => x.list.length).sort((a, b) => percent(countLinks(b.list).linked, b.list.length) - percent(countLinks(a.list).linked, a.list.length) || b.list.length - a.list.length), all = countLinks(rows);
    return <>
        <Panel title={`${all.linked} of ${rows.length} KPIs are linked · ${percent(all.linked, rows.length)}%`} note={`${all.ready + all.possible} more could be worked out from records that MEMS has today. That would make ${percent(all.linked + all.ready + all.possible, rows.length)}%.`}><Bar list={rows} tall /><Counts list={rows} /></Panel>
        <Segmented label='Show' value={look} onChange={setLook} options={[{ value: 'modules', label: 'Modules' }, { value: 'plan', label: 'Plan' }, { value: 'table', label: 'Table' }]} />
        {look === 'table' ? <RichTable id='mat.kpi_links' columns={COLUMNS} rows={rows} rowKey={(r) => r.kpi} onRowClick={setOpen} fileName='kpi-links' height='h-[70dvh]' empty='No KPI matches.' />
            : look === 'plan' ? ([1, 2, 3, 4] as const).map((w) => <Steps key={w} wave={w} list={rows.filter((r) => r.wave === w)} onOpen={setOpen} />)
            : <ul className='grid items-start gap-2 md:grid-cols-2 xl:grid-cols-3'>{modules.map(({ m, list }) => { const n = countLinks(list); return <li key={m}><button type='button' onClick={() => go('kpis', m)} className='w-full space-y-2 rounded-2xl border border-line bg-panel p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><span className='flex items-center gap-3'><Tile mark={MARK[m]} small /><span className='min-w-0 flex-1 break-words text-sm font-semibold text-ink'>{LINK_MODULES[m].name}</span><span className='text-right text-sm font-bold tabular-nums' style={{ color: scoreInk(percent(n.linked, list.length)) }}>{percent(n.linked, list.length)}%<span className='block text-xs font-normal text-muted'>{n.linked} of {list.length}</span></span></span><Bar list={list} /><span className='flex flex-wrap gap-x-3 text-xs text-muted'><span><strong className='text-ink'>{n.ready + n.possible}</strong> possible now</span><span><strong className='text-ink'>{n.missing}</strong> {n.missing === 1 ? 'needs' : 'need'} records</span></span></button></li>; })}</ul>}
        {open && <One r={open} onClose={() => setOpen(null)} />}
    </>;
}
const Line = ({ r, place, onOpen }: { r: KpiRow; place?: boolean; onOpen: (r: KpiRow) => void }) => <li><button type='button' onClick={() => onOpen(r)} className='flex w-full items-start gap-3 rounded-lg py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><span aria-hidden className='mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full' style={{ background: FILL[r.state] }} /><span className='min-w-0 flex-1 text-sm'><span className='block break-words font-medium text-ink'>{r.name}</span><span className='block break-words text-xs text-soft'>{r.todo || r.source}</span></span><span className='shrink-0 text-right text-xs text-muted'>{place ? r.moduleName : <><strong className='tabular-nums' style={{ color: REF_INK }}>{r.here}</strong> criteria</>}</span></button></li>;
const Steps = ({ wave, list, onOpen }: { wave: Exclude<Wave, 0>; list: KpiRow[]; onOpen: (r: KpiRow) => void }) => <Panel title={`${wave}. ${WAVES[wave]} (${list.length})`} note='Those that move most criteria come first.'><ul className='divide-y divide-line'>{[...list].sort((a, b) => b.criteria - a.criteria).map((r) => <Line key={r.kpi} r={r} place onOpen={onOpen} />)}</ul></Panel>;

/** One module: what is linked, what could be, and the gap. */
export function LinkModulePage({ module }: { module: LinkModule }) {
    const { rows, error, loading } = useLinks(), [only, setOnly] = useState<LinkState | ''>(''), [open, setOpen] = useState<KpiRow | null>(null), list = rows.filter((r) => r.module === module), info = LINK_MODULES[module], figures = METRICS.filter((m) => m.module === info.name), n = countLinks(list), later = n.linked + n.ready + n.possible;
    return <Screen title={info.name} subtitle='KPIs and their links' onBack={() => go('kpis')} actions={info.page ? <Button variant='secondary' onClick={() => navigate(`organization_home/${info.page}`)}><ExternalLink aria-hidden className='h-4 w-4' />Open</Button> : undefined}>
        {error && <Alert tone='error'>{error}</Alert>}{loading && <Spinner />}
        {list.length > 0 && <Panel title={`${n.linked} of ${list.length} linked · ${percent(n.linked, list.length)}%`} mark={MARK[module]} note={`With the records of today it can be ${later} of ${list.length} · ${percent(later, list.length)}%. The gap after that is ${n.missing}.`}><Bar list={list} tall /><Counts list={list} on={only} onState={(s) => setOnly(only === s ? '' : s)} /></Panel>}
        {ORDER.filter((s) => n[s] && (!only || only === s)).map((s) => <Panel key={s} title={`${LINK_STATES[s].label} (${n[s]})`} note={LINK_STATES[s].note}><ul className='divide-y divide-line'>{list.filter((r) => r.state === s).sort((a, b) => b.here - a.here).map((r) => <Line key={r.kpi} r={r} onOpen={setOpen} />)}</ul></Panel>)}
        {figures.length > 0 && !only && <Panel title={`Figures that MEMS measures here (${figures.length})`} note='They can be linked to any criterion, and set the highest level that a program owner can give.'><ul className='divide-y divide-line'>{figures.map((m) => <li key={m.key} className='py-2.5 text-sm'><span className='block font-medium text-ink'>{m.name}</span><span className='block text-xs text-soft'>{m.what}</span></li>)}</ul></Panel>}
        {!list.length && !loading && !error && <EmptyState title='No KPI here'>Go back and choose another module.</EmptyState>}
        {open && <One r={open} onClose={() => setOpen(null)} />}
    </Screen>;
}
