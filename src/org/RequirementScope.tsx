import { useEffect } from 'react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, SelectField } from '../components/ui';
import { Button, Spinner, useLoad } from '../admin/kit';
import { fmtDay } from './VendorOrders';
import { OptionCard, StepSection } from './materialCreateUi';
import { StartElsewhere } from './PurchaseStarts';
import { anyDirect, startOf, type StartModule, type Starts } from '../shared/purchaseStarts';

// Page 1 of a requirement: one kind of purchase and one category, and the approved project behind it.

export type LineKind = 'material' | 'service' | 'asset';
export type ScopeKind = 'material' | 'service' | 'project';
export interface ProjectFacts { id: string; name: string; phase: string; manager: string; sponsor: string; location: string; nodeId: string; start: string; finish: string; source: string; currency: string }
export interface SavedScope { kind: ScopeKind | 'asset'; type: LineKind; categoryCode: string; categoryName: string; investment: { id: string; name: string; wbs?: string; wbsName?: string; phase?: string } | null; project: ProjectFacts | null }
export interface ScopeForm { kind: ScopeKind; type: LineKind; categoryCode: string; projectId: string; wbs: string }
interface Kinds { kinds: Array<{ kind: LineKind; label: string; categories: Array<{ code: string; name: string }> }>; currency: string; starts?: Starts; startModules?: StartModule[] }
/** Whether the chosen category must start in another module. */
export const elsewhere = (f: ScopeForm, o?: Pick<Kinds, 'starts'> | null) => !!f.categoryCode && f.type !== 'asset' && !anyDirect(o?.starts ?? {}, f.type, f.categoryCode);
interface ProjectBuy extends ProjectFacts { wbs: Array<{ code: string; name: string; budget: number }>; working: number; available: number }

const API = '/api/org/procurement/req';
export const emptyScope: ScopeForm = { kind: 'material', type: 'material', categoryCode: '', projectId: '', wbs: '' };
export const formOf = (s: SavedScope | null | undefined): ScopeForm => (s ? { kind: s.kind === 'asset' ? 'project' : s.kind, type: s.type, categoryCode: s.categoryCode, projectId: s.investment?.id ?? '', wbs: s.investment?.wbs ? `${s.investment.wbs}${s.investment.phase ? `@${s.investment.phase}` : ''}` : '' } : emptyScope);
/** What is still open on page 1. The server checks the same again. */
export const scopeGaps = (f: ScopeForm, wbsNeeded: boolean): string[] => [f.kind === 'project' && !f.projectId ? 'Choose the approved project.' : '', f.kind === 'project' && f.projectId && wbsNeeded && !f.wbs ? 'Choose the part of the project.' : '', !f.categoryCode ? 'Choose the category.' : ''].filter(Boolean);
const TITLE: Record<ScopeKind, string> = { material: 'Material', service: 'Service', project: 'Project' };
const TEXT: Record<ScopeKind, string> = { material: 'Spares, consumables and stock items', service: 'Work done by a supplier', project: 'Equipment, materials or works for an approved project' };
const NEEDS: Record<LineKind, string> = { asset: 'Equipment', material: 'Material', service: 'Service' };
const amount = (n: number, currency: string) => `${currency ? `${currency} ` : ''}${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

function Facts({ rows }: { rows: Array<[string, string]> }) {
    return (
        <dl className='grid grid-cols-1 gap-x-4 gap-y-1 rounded-xl border border-line bg-page p-3 text-sm sm:grid-cols-2'>
            {rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className='flex gap-2'><dt className='shrink-0 text-muted'>{k}</dt><dd className='min-w-0 flex-1 break-words text-ink'>{v}</dd></div>)}
        </dl>
    );
}
const factRows = (p: ProjectFacts): Array<[string, string]> => [['Project', p.id], ['Name', p.name], ['Phase', p.phase.replace(/^./, (c) => c.toUpperCase())], ['Project manager', p.manager], ['Sponsor', p.sponsor], ['Location', p.location], ['Dates', [p.start && fmtDay(p.start), p.finish && fmtDay(p.finish)].filter(Boolean).join(' to ')], ['Investment', p.source]];

function ProjectPick({ id, form, onChange, onWbsNeeded, onLeave }: { id: string; form: ScopeForm; onChange: (p: Partial<ScopeForm>) => void; onWbsNeeded: (v: boolean) => void; onLeave: (to: string) => void }) {
    const list = useLoad(() => callBackend<{ enabled: boolean; projects: Array<{ id: string; name: string; phase: string; manager: string; location: string }> }>(`${API}/projects`), []);
    const one = useLoad(() => (form.projectId ? callBackend<{ project: ProjectBuy }>(`${API}/projects`, { projectId: form.projectId, id }) : Promise.resolve(null)), [form.projectId]);
    const p = one.data?.project?.id === form.projectId ? one.data.project : null, needed = !!p?.wbs.length;
    useEffect(() => { onWbsNeeded(needed); }, [needed]);
    if (list.error) return <Alert tone='error'>{list.error}</Alert>;
    if (!list.data) return <Spinner />;
    return (
        <StepSection title='Which project?'>
            <div className='space-y-3'>
                {list.data.projects.length > 0 ? (
                    <SelectField id='req-project' label='Approved project' required value={form.projectId} onChange={(e) => onChange({ projectId: e.target.value, wbs: '' })}>
                        <option value=''>Choose</option>
                        {list.data.projects.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.id})</option>)}
                    </SelectField>
                ) : (
                    <Alert tone='info'>{list.data.enabled ? 'No approved project is open to you. You buy for projects where you are on the team, the sponsor or the commercial manager.' : 'Project Management is not enabled for your organization.'}</Alert>
                )}
                {one.error && form.projectId && <Alert tone='error'>{one.error}</Alert>}
                {form.projectId && !p && !one.error && <Spinner />}
                {p && <>
                    <Facts rows={[...factRows(p), ['Budget left', `${amount(p.available, p.currency)} of ${amount(p.working, p.currency)}`]]} />
                    {needed && <SelectField id='req-wbs' label='Cost milestone and phase' required value={form.wbs} onChange={(e) => onChange({ wbs: e.target.value })}><option value=''>Choose</option>{p.wbs.map((w) => <option key={w.code} value={w.code}>{w.name}</option>)}</SelectField>}
                </>}
                <div className='flex flex-wrap gap-2'>
                    {list.data.enabled && <Button variant='secondary' onClick={() => onLeave('organization_home/prj_projects')}>Projects</Button>}
                    {!list.data.projects.length && <Button variant='secondary' onClick={() => onLeave('organization_home/prj_ideas')}>Raise a project idea</Button>}
                </div>
            </div>
        </StepSection>
    );
}

export function ScopeFields({ id, form, options, onChange, onWbsNeeded, locked = false }: { id: string; form: ScopeForm; options: Kinds; onChange: (f: ScopeForm) => void; onWbsNeeded: (v: boolean) => void; /** Items exist: only the project can still be chosen. */ locked?: boolean }) {
    const put = (p: Partial<ScopeForm>) => onChange({ ...form, ...p }), cats = options.kinds.find((k) => k.kind === form.type)?.categories ?? [];
    return (
        <>
            {!locked && <StepSection title='What do you need?'>
                <div role='radiogroup' aria-label='What do you need?' className='grid grid-cols-3 gap-2'>
                    {(['material', 'service', 'project'] as ScopeKind[]).map((k) => <OptionCard compact key={k} selected={form.kind === k} title={TITLE[k]} text={TEXT[k]} onSelect={() => k !== form.kind && onChange({ ...emptyScope, kind: k, type: k === 'project' ? 'asset' : k })} />)}
                </div>
                <p className='mt-2 text-xs text-muted'>{TEXT[form.kind]}</p>
            </StepSection>}
            {form.kind === 'project' && <ProjectPick id={id} form={form} onChange={put} onWbsNeeded={onWbsNeeded} onLeave={navigate} />}
            {form.kind === 'project' && !locked && <StepSection title='What does the project need?'>
                <div role='radiogroup' aria-label='What does the project need?' className='grid grid-cols-3 gap-2'>
                    {(['asset', 'material', 'service'] as LineKind[]).map((k) => <OptionCard compact key={k} selected={form.type === k} title={NEEDS[k]} text={NEEDS[k]} onSelect={() => k !== form.type && put({ type: k, categoryCode: '' })} />)}
                </div>
            </StepSection>}
            {!locked && <StepSection title='Category' hint={cats.length ? undefined : 'No categories have been adopted yet. Ask the procurement setup administrator.'}>
                <SelectField id='req-category' label='Category' hideLabel required value={form.categoryCode} onChange={(e) => put({ categoryCode: e.target.value })}>
                    <option value=''>{cats.length ? 'Choose' : 'None adopted'}</option>
                    {cats.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </SelectField>
            </StepSection>}
            {!locked && elsewhere(form, options) && <StartElsewhere name={cats.find((c) => c.code === form.categoryCode)?.name ?? ''} modules={startOf(options.starts ?? {}, form.type, form.categoryCode).modules.filter((m) => options.startModules?.includes(m))} />}
        </>
    );
}

/** On the requirement: what it is for. */
export function ScopeSummary({ scope, onChange }: { scope: SavedScope; onChange?: () => void }) {
    const inv = scope.investment, p = scope.project, kind = scope.kind === 'project' ? NEEDS[scope.type] : scope.kind === 'asset' ? 'Equipment' : TITLE[scope.kind];
    return (
        <section className='space-y-2 rounded-2xl border border-line bg-panel p-3'>
            <div className='flex items-center justify-between gap-2'>
                <p className='min-w-0 break-words text-sm font-semibold text-ink'>{kind}: {scope.categoryName}</p>
                {onChange && <Button variant='secondary' onClick={onChange}>Change</Button>}
            </div>
            {inv && <Facts rows={[...(p ? factRows(p) : [['Project', inv.id], ['Name', inv.name]] as Array<[string, string]>), ['Cost milestone', inv.wbsName ?? '']]} />}
        </section>
    );
}
