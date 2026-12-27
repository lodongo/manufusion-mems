import { useEffect, useRef, useState } from 'react';
import { Briefcase, ChevronRight, Eye, Home, Pencil, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { Alert, Field, SelectField } from '../components/ui';
import { Button, Card, PageTitle, Spinner, TextArea, useLoad } from '../admin/kit';
import { operatingLabel, upperName } from './structureDefs';
import RoleCoreSkills from './RoleCoreSkills';
import { parentSkillSources } from './skillAdoption';
import { matchingRoleNodes, staffingSummary, type RoleStaffingRow, type RoleStaffingCount, type StaffingUnit } from './roleStaffing';
import { appConfirm } from '../components/dialogs';
import { withSodAcknowledgement } from '../lib/sod';
import RolePicker, { type Chosen, PlaceRow, roleCall, type GroupRow, type Place } from './RolePicker';
import { EDU } from '../shared/roleCatalog';
import { ProfileSheet } from './RoleProfile';
import type { ProfileView } from '../shared/roleProfile';

export interface Position {
    code: string;
    title: string;
    description: string;
    parentCode: string;
    operatingLevel: string;
    defaultNodeId?: string;
    securityRoles?: string[];
    coreSkills?: string[];
    jobGradeByLegalEntity?:Record<string,string>;
    minEducation?:string;
    standardRoles?: string[];
    staffingPlan?: RoleStaffingRow[];
}

export interface RoleOption {
    id: string;
    name: string;
    permissions: number;
    effectivePermissions?: number;
    admin: boolean;
}

/** The education hint belongs to the currently selected universal role, never a stale result. */
export function roleEducationHint(selected: { code: string } | undefined, known: Array<{ code: string; edu?: string }>, loaded: { code: string; edu?: string } | null | undefined): string {
    if (!selected?.code) return '';
    return known.find((role) => role.code === selected.code)?.edu || (loaded?.code === selected.code ? loaded.edu ?? '' : '');
}

interface PositionsData {
    positions: Position[];
    design: { mode: string; names: string[] };
    roleOptions?: RoleOption[];
    scopeNodes?: StaffingUnit[];
}

const open = (code?: string) => navigate(code ? `organization_admin/positions/${code}` : 'organization_admin/positions');

function IconButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
    return (
        <button type='button' aria-label={label} title={label} onClick={onClick} className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border ${danger ? 'border-red-500/40 text-red-400' : 'border-slate-700 text-slate-200'}`}>
            {children}
        </button>
    );
}

/** Job roles (ROL_): navigate the reporting lines, view or edit one role, add another in the list. */
export default function PositionsPage({ canEdit, code }: { canEdit: boolean; code?: string }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<PositionsData>('/api/org/positions/list'));
    const [mode, setMode] = useState<null | 'view' | 'edit' | 'add'>(null);
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState('');

    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load job roles.'}</Alert>;

    const byCode = new Map(data.positions.map((p) => [p.code, p]));
    const current = code ? byCode.get(code) : undefined;
    const names = data.design.names;
    const parentKey = current?.code ?? '';
    const children = data.positions
        .filter((p) => (parentKey ? p.parentCode === parentKey : !p.parentCode || !byCode.has(p.parentCode)))
        .sort((a, b) => a.code.localeCompare(b.code));
    const trail: Position[] = [];
    for (let p = current; p && trail.length < 30; p = p.parentCode ? byCode.get(p.parentCode) : undefined) trail.unshift(p);
    const done = () => {
        setMode(null);
        reload();
    };

    if (mode === 'add' || (mode === 'edit' && current)) {
        return (
            <PositionForm
                existing={mode === 'edit' ? current : undefined}
                parentCode={mode === 'edit' ? current?.parentCode ?? '' : parentKey}
                positions={data.positions}
                names={names}
                roleOptions={data.roleOptions ?? []}
                scopeNodes={data.scopeNodes ?? []}
                onDone={done}
                onCancel={() => setMode(null)}
            />
        );
    }

    if (mode === 'view' && current) {
        const reportsTo = current.parentCode ? byCode.get(current.parentCode) : undefined;
        return (
            <div className='space-y-4'>
                <div className='flex items-center justify-between gap-2'>
                    <PageTitle title={current.title} subtitle={current.code} />
                    <div className='flex gap-2'>
                        {canEdit && (
                            <IconButton label='Edit' onClick={() => setMode('edit')}>
                                <Pencil className='h-4 w-4' />
                            </IconButton>
                        )}
                        <IconButton label='Close' onClick={() => setMode(null)}>
                            <X className='h-4 w-4' />
                        </IconButton>
                    </div>
                </div>
                <Card className='space-y-2 text-sm'>
                    <Detail label='Code' value={current.code} />
                    <Detail label='Job role title' value={current.title} />
                    <StandsUnder code={current.code} up={reportsTo ? [reportsTo.title] : []} down={children.map((c) => c.title)} />
                    <Detail label='Reports to' value={reportsTo ? `${reportsTo.code} · ${reportsTo.title}` : 'Nobody (top role)'} />
                    <Detail label='Operates at' value={operatingLabel(current.operatingLevel, names)} />
                    <Detail label='Direct reports' value={String(children.length)} />
                    {current.description && <Detail label='Purpose' value={current.description} />}
                </Card>
                <Card className='space-y-2 text-sm'><p className='font-medium text-white'>Job grades by legal entity</p>{Object.entries(current.jobGradeByLegalEntity||{}).length?Object.entries(current.jobGradeByLegalEntity||{}).map(([e,g])=><p key={e} className='text-xs text-slate-200'>{e}: {g}</p>):<p className='text-xs text-slate-400'>No job grade assigned — leave unavailable until configured.</p>}</Card>
                <Card className='space-y-2 text-sm'><p className='font-medium text-white'>Minimum level of education</p>{current.minEducation?<p className='text-xs text-slate-200'>{current.minEducation} · applies in every legal entity</p>:<p className='text-xs text-slate-400'>Not set. Required once the role has a job grade.</p>}</Card>
                <Card className='space-y-2 text-sm'><p className='font-medium text-white'>Core skills (optional · {(current.coreSkills??[]).length} selected)</p>{(current.coreSkills??[]).length?(current.coreSkills??[]).map(x=><p key={x} className='rounded-lg border border-slate-700 p-2 font-mono text-slate-200'>{x}</p>):<p className='text-slate-400'>No core skills assigned.</p>}</Card>
                <Card className='space-y-2 text-sm'>
                    <p className='flex items-center gap-2 font-medium text-white'>
                        <ShieldCheck className='h-4 w-4 text-emerald-400' />
                        Security roles mapped to this job role
                    </p>
                    {(current.securityRoles ?? []).length === 0 ? (
                        <p className='text-slate-400'>None. Holding this job role gives no rights in MEMS modules yet.</p>
                    ) : (
                        <ul className='space-y-1'>
                            {(current.securityRoles ?? []).map((r) => (
                                <li key={r} className='rounded-lg border border-slate-800 px-3 py-2 text-slate-200'>
                                    {(data.roleOptions ?? []).find((o) => o.id === r)?.name ?? r}
                                </li>
                            ))}
                        </ul>
                    )}
                    <p className='text-xs text-slate-500'>A person holding this job role receives these rights only at the place they hold it (and below).</p>
                </Card>
            </div>
        );
    }

    const remove = async () => {
        if (!current || !(await appConfirm(`Delete ${current.code} ${current.title}?`))) return;
        setBusy(true);
        setActionError('');
        try {
            await callBackend('/api/org/positions/delete', { code: current.code });
            open(current.parentCode || undefined);
            reload();
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Could not delete.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className='space-y-3'>
            <PageTitle title='Job roles' subtitle='Choose a job role to configure its hierarchy, skills and security mappings.' />
            {canEdit && <div className='flex flex-wrap items-center gap-2'>
                <button type='button' disabled={busy} onClick={async()=>{
                    setBusy(true);setActionError('');
                    try { await callBackend('/api/org/positions/baseline/sync');reload(); }
                    catch(e){setActionError(e instanceof Error?e.message:'Could not update standard role mappings.');}
                    finally{setBusy(false);}
                }} className='rounded-lg border border-emerald-500/30 px-3 py-2 text-sm text-emerald-300'>
                    Ensure Standard User for all job roles
                </button>
                <p className='text-xs text-slate-400'>The basic self-service role is included automatically when a job role is created or edited.</p>
            </div>}
            <nav aria-label='Path' className='flex flex-wrap items-center gap-1 text-sm'>
                <button onClick={() => open()} className='flex items-center gap-1 rounded-lg px-2 py-1 text-emerald-300'>
                    <Home className='h-4 w-4' />
                    All job roles
                </button>
                {trail.map((p, i) => (
                    <span key={p.code} className='flex items-center gap-1'>
                        <ChevronRight className='h-3.5 w-3.5 text-slate-600' />
                        <button onClick={() => open(p.code)} className={`rounded-lg px-2 py-1 text-xs ${i === trail.length - 1 ? 'bg-slate-800 text-white' : 'text-emerald-300'}`}>
                            {p.title}
                        </button>
                    </span>
                ))}
            </nav>

            {current && (
                <div className='flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3'>
                    <div className='min-w-0 flex-1'>
                        <p className='font-mono text-xs text-sky-300'>{current.code}</p>
                        <p className='truncate text-white'>{current.title}</p>
                        <p className='truncate text-xs text-slate-500'>{operatingLabel(current.operatingLevel, names)}</p>
                    </div>
                    {canEdit && (
                        <IconButton label='Configure role' onClick={() => setMode('edit')}>
                            <Pencil className='h-4 w-4' />
                        </IconButton>
                    )}
                    {canEdit && children.length === 0 && (
                        <IconButton label='Delete' danger onClick={() => !busy && remove()}>
                            <Trash2 className='h-4 w-4' />
                        </IconButton>
                    )}
                </div>
            )}
            {actionError && <Alert tone='error'>{actionError}</Alert>}
            {current && canEdit && <Card className='space-y-2 text-sm'><StandsUnder code={current.code} up={current.parentCode ? [byCode.get(current.parentCode)?.title ?? current.parentCode] : []} down={children.map((c) => c.title)} /></Card>}
            {current && canEdit && <RoleVacancyOverview role={current} units={data.scopeNodes ?? []} />}

            <p className='px-1 text-xs font-semibold uppercase tracking-wider text-slate-500'>{current ? `Reporting to ${current.title}` : 'Top roles'}</p>
            <Card className='p-0'>
                <ul className='divide-y divide-slate-800'>
                    {children.length === 0 && <li className='px-4 py-3 text-sm text-slate-500'>{current ? 'Nobody reports to this role yet.' : 'No job roles yet. Start with your top role, for example CEO.'}</li>}
                    {children.map((p) => (
                        <li key={p.code}>
                            <button onClick={() => open(p.code)} className='flex w-full items-center gap-3 px-4 py-3 text-left'>
                                <Briefcase className='h-4 w-4 shrink-0 text-sky-400' />
                                <div className='min-w-0 flex-1'>
                                    <p className='truncate text-sm text-white'>{p.title}</p>
                                    <p className='truncate text-xs text-slate-500'>
                                        <span className='font-mono'>{p.code}</span> · {operatingLabel(p.operatingLevel, names)}
                                    </p>
                                </div>
                                <ChevronRight className='h-4 w-4 shrink-0 text-slate-500' />
                            </button>
                        </li>
                    ))}
                    {canEdit && (
                        <li>
                            <button onClick={() => setMode('add')} className='flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-emerald-300'>
                                <Plus className='h-4 w-4 shrink-0' />
                                {current ? `Add a role reporting to ${current.title}` : 'Add a top role'}
                            </button>
                        </li>
                    )}
                </ul>
            </Card>
            <p className='px-1 text-xs text-slate-500'>Job roles (ROL_) are positions in your organization chart, not Security roles.</p>
        </div>
    );
}

/** The universal roles of a job role, by name. */
function StandsUnder({ code, up, down }: { code: string; up: string[]; down: string[] }) {
    const [open, setOpen] = useState<Place | null>(null);
    const { data } = useLoad(() => roleCall<{ jobRoles: Array<{ code: string; places: Place[] }> }>('home'), [code]), l = data?.jobRoles.find((x) => x.code === code)?.places ?? [];
    return data ? <>{l.length ? l.map((x, i) => <Detail key={x.code} label={i ? 'Also' : 'Universal role'} value={`${x.name}, ${x.subName}`} />) : <Detail label='Universal role' value='Not placed yet' />}{l.map((x) => <Button key={x.code} variant='secondary' className='w-full' onClick={() => setOpen(x)}>Objective and responsibilities{l.length > 1 ? `, ${x.name}` : ''}</Button>)}{open && <ProfileSheet code={open.code} title={open.name} ours={{ up, down }} read={(c) => roleCall('profile', { code: c })} guide={(c, item) => roleCall('guide', { code: c, item })} chain={(c, item) => roleCall('cascade', { code: c, item })} table={(c) => roleCall('assessment', { code: c })} versions={(c) => roleCall('versions', { code: c })} onClose={() => setOpen(null)} />}</> : null;
}

function Detail({ label, value }: { label: string; value: string }) {
    return (
        <div className='flex justify-between gap-3'>
            <span className='text-slate-400'>{label}</span>
            <span className='break-words text-right text-white'>{value}</span>
        </div>
    );
}

/** Live establishment summary on the role page, not only during editing. */
function RoleVacancyOverview({ role, units }: { role: Position; units: StaffingUnit[] }) {
    const staff = useLoad(() => callBackend<{ counts: RoleStaffingCount[]; asOf: string }>('/api/org/positions/staffing', { code: role.code }), [role.code]);
    const matching = matchingRoleNodes(role.operatingLevel, units);
    const rows = matching.map(n => role.staffingPlan?.find(r => r.nodeId === n.id) ??
        ({ nodeId: n.id, enabled: Boolean(n.roleCodes?.includes(role.code)), required: 0 }));
    const totals = staffingSummary(rows, staff.data?.counts ?? []);
    const byNode = new Map((staff.data?.counts ?? []).map(c => [c.nodeId, c]));
    return <Card className='space-y-3'>
        <div className='flex items-center justify-between gap-2'>
            <p className='font-semibold text-ink'>Staffing & vacant positions</p>
            <span className='text-xs text-soft'>{totals.enabledUnits} units enabled</span>
        </div>
        <div className='grid grid-cols-3 gap-2 text-center text-xs'>
            <div className='rounded-xl border border-line p-2'><strong className='block text-lg text-ink'>{totals.required}</strong>Required</div>
            <div className='rounded-xl border border-line p-2'><strong className='block text-lg text-ink'>{totals.filled}</strong>Filled</div>
            <div className='rounded-xl border border-line p-2'><strong className='block text-lg text-ink'>{totals.vacant}</strong>Vacant</div>
        </div>
        {staff.loading && <p className='text-xs text-soft'>Checking employee assignments…</p>}
        {staff.error && <Alert tone='warn'>Employee assignment data could not be loaded: {staff.error}</Alert>}
        {matching.length === 0 && <p className='text-sm text-soft'>Select an operating level and create its organizational units to configure staffing.</p>}
        {matching.map(n => {
            const row = rows.find(r => r.nodeId === n.id)!;
            const count = byNode.get(n.id);
            const filled = count?.filled ?? 0;
            const vacant = row.enabled ? Math.max(0,row.required-filled) : 0;
            return <div key={n.id} className='rounded-xl border border-line px-3 py-2'>
                <div className='flex items-center justify-between gap-3'>
                    <div className='min-w-0'>
                        <p className='truncate text-sm font-semibold text-ink'>{n.name}</p>
                        <p className='text-xs text-soft'>{n.code} · {row.enabled ? 'Enabled' : 'Disabled'}</p>
                    </div>
                    <div className='shrink-0 text-right text-xs text-soft'>
                        <p>{filled}/{row.enabled ? row.required : 0} filled</p>
                        <p className='font-semibold text-ink'>{vacant} vacant</p>
                    </div>
                </div>
                {!!count?.employees.length && <details className='mt-2 text-xs text-soft'>
                    <summary className='cursor-pointer'>Employees ({count.employees.length}) · {count.temporary} temporary</summary>
                    {count.employees.map((person,i)=><p className='mt-1' key={i}>{person.name} — {person.type}</p>)}
                </details>}
            </div>;
        })}
        <p className='text-xs text-soft'>Permanent vacancies = max(0, positions required − active primary holders) per enabled unit. Acting assignments are shown separately.</p>
    </Card>;
}

export function PositionForm({
    existing,
    parentCode,
    positions,
    names,
    roleOptions,
    scopeNodes,
    onDone,
    onCancel,
}: {
    existing?: Position;
    parentCode: string;
    positions: Position[];
    names: string[];
    roleOptions: RoleOption[];
    scopeNodes: StaffingUnit[];
    onDone: () => void;
    onCancel: () => void;
}) {
    const formTop = useRef<HTMLDivElement>(null);
    useEffect(() => { formTop.current?.scrollIntoView({ block: 'start', behavior: 'auto' }); }, []);
    const [title, setTitle] = useState(existing?.title ?? '');
    const [description, setDescription] = useState(existing?.description ?? '');
    const [parent, setParent] = useState(parentCode);
    const [operatingLevel, setOperatingLevel] = useState(existing?.operatingLevel ?? '');
    const [defaultNodeId, setDefaultNodeId] = useState(existing?.defaultNodeId ?? '');
    const [staffing, setStaffing] = useState<RoleStaffingRow[]>(existing?.staffingPlan ?? []);
    const staffCounts = useLoad(() => callBackend<{ counts: RoleStaffingCount[]; asOf: string }>('/api/org/positions/staffing', { code: existing?.code ?? '' }), [existing?.code]);
    const applicableNodes = matchingRoleNodes(operatingLevel, scopeNodes);
    const rows = applicableNodes.map(n => staffing.find(r => r.nodeId === n.id) ?? {
        nodeId: n.id,
        enabled: Boolean(existing?.code && n.roleCodes?.includes(existing.code)),
        required: 0,
    });
    const byCounts = new Map((staffCounts.data?.counts ?? []).map(c => [c.nodeId, c]));
    const summary = staffingSummary(rows, staffCounts.data?.counts ?? []);
    const updateStaffing = (nodeId: string, patch: Partial<RoleStaffingRow>) => {
        setStaffing(current => {
            const initial = current.find(r => r.nodeId === nodeId) ?? rows.find(r => r.nodeId === nodeId);
            if (!initial) return current;
            const next = { ...initial, ...patch };
            if (!next.enabled) next.required = 0;
            return [...current.filter(r => r.nodeId !== nodeId), next];
        });
    };
    const universal = useLoad(() => roleCall<{ groups: GroupRow[]; jobRoles: Array<{ code: string; places: Place[] }> }>('home'), []), [places, setPlaces] = useState<Chosen[] | null>(null), [placing, setPlacing] = useState(false);
    const known = universal.data?.jobRoles.find((x) => x.code === existing?.code)?.places ?? [], stands = places ?? known;
    const selectedUniversal = useLoad(() => stands[0]?.code ? roleCall<{ role: { code: string; edu: string } }>('profile', { code: stands[0].code, localOnly: true }) : Promise.resolve(null), [stands[0]?.code]);
    const usual = roleEducationHint(stands[0], known, selectedUniversal.data?.role);
    const [securityRoles, setSecurityRoles] = useState<string[]>(existing?.securityRoles ?? []);
    const [coreSkills,setCoreSkills]=useState<string[]>(existing?.coreSkills??[]);
    const [jobGradeByLegalEntity,setJobGradeByLegalEntity]=useState<Record<string,string>>(existing?.jobGradeByLegalEntity??{});
    const [minEducation,setMinEducation]=useState<string>(existing?.minEducation??'');
    const gradeOptions=useLoad(()=>callBackend<{entities:Array<{id:string;name:string;grades:Array<{code:string;rank:number;title:string}>}>;levels:Array<{code:string;name:string;rank:number|null}>}>('/api/org/positions/job-grades'));
    const toggleRole = (id: string) => setSecurityRoles((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const reportsTo = positions.find((p) => p.code === parent);
    const activeEntities = new Set(gradeOptions.data?.entities.map((x) => x.id) ?? []);
    const hasGrade = gradeOptions.data ? Object.entries(jobGradeByLegalEntity).some(([id, grade]) => activeEntities.has(id) && !!grade) : Object.values(jobGradeByLegalEntity).some(Boolean);
    const historicalGrades = gradeOptions.data ? Object.entries(jobGradeByLegalEntity).filter(([id, grade]) => !activeEntities.has(id) && !!grade) : [];

    const save = async () => {
        setError('');
        if (title.trim().length < 2) return setError('Enter the job role title (2 to 80 characters).');
        if (!stands.length) return setError('Choose the universal role of this job role.');
        if (securityRoles.length > 10) return setError('Map up to 10 security roles.');
        if (rows.some(r => !Number.isSafeInteger(r.required) || r.required < 0 || r.required > 999999)) return setError('Enter a valid non-negative whole-number requirement for every enabled unit.');
        if (hasGrade && !minEducation) { document.getElementById('pos-min-education')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); document.getElementById('pos-min-education')?.focus(); return setError('Choose the minimum level of education for this role. It is required when the role has a job grade.'); }
        setBusy(true);
        try {
            await withSodAcknowledgement((extra) => callBackend('/api/org/positions/save', { code: existing?.code, title: title.trim(), description, parentCode: parent, operatingLevel, securityRoles, coreSkills,jobGradeByLegalEntity,minEducation, standardRoles: stands.map((x) => x.code), staffingPlan: rows, ...extra }));
            onDone();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save.');
            setBusy(false);
        }
    };

    return (
        <div ref={formTop} className='scroll-mt-20 space-y-4 pb-20'>
            <div className='flex items-center justify-between'>
                <PageTitle title={existing ? `Edit ${existing.code}` : 'New job role'} subtitle={reportsTo ? `Reports to ${reportsTo.code} ${reportsTo.title}` : 'Top of the role structure'} />
                <button onClick={onCancel} aria-label='Cancel' className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-700 text-slate-300'>
                    <X className='h-4 w-4' />
                </button>
            </div>
            <Card className='space-y-4'>
                <div className='flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-3 text-sm'>
                    <Briefcase className='h-4 w-4 text-sky-400' />
                    <span className='font-mono text-slate-300'>{existing?.code ?? 'ROL_ + next number (automatic)'}</span>
                </div>
                <Field id='pos-title' label='Job role title' maxLength={80} placeholder='e.g. Manufacturing Manager' value={title} onChange={(e) => setTitle(e.target.value)} />
                <div className='space-y-1'><p className='text-sm font-medium text-ink'>Universal role *</p>{universal.error ? <Alert tone='error'>{universal.error}</Alert> : universal.data ? <PlaceRow places={stands} onOpen={() => setPlacing(true)} /> : <Spinner />}</div>
                {placing && universal.data && <RolePicker adopt title={title.trim()} value={stands} groups={universal.data.groups} onClose={() => setPlacing(false)} onDone={(v) => { setPlaces(v); setPlacing(false); }} />}
                <SelectField id='pos-parent' label='Reports to' value={parent} onChange={(e) => setParent(e.target.value)}>
                    <option value=''>Nobody (top role)</option>
                    {positions
                        .filter((p) => p.code !== existing?.code)
                        .map((p) => (
                            <option key={p.code} value={p.code}>
                                {p.code} · {p.title}
                            </option>
                        ))}
                </SelectField>
                <SelectField id='pos-level' label='Operates at' value={operatingLevel} onChange={(e) => { setOperatingLevel(e.target.value); setDefaultNodeId(''); setStaffing([]); }}>
                    <option value=''>Decide later</option>
                    {names.map((n, i) => (
                        <option key={i} value={`upper:${i}`}>
                            {upperName(names, i)} level (Level_{i})
                        </option>
                    ))}
                    <option value='legal_entity'>Legal entity level</option>
                    <option value='site'>Site level</option><option value='department'>Department level</option><option value='cost_center'>Cost center level</option>
                </SelectField>

                <Card className='space-y-3 border border-line bg-panel'>
                    <div>
                        <h3 className='text-base font-semibold text-ink'>Staffing by organizational unit</h3>
                        <p className='mt-1 text-xs text-soft'>Choose an operating level above. Every configured unit at that level is listed below. Enable this role for each location separately, then set the number of positions needed there.</p>
                    </div>
                    {!operatingLevel ? (
                        <Alert tone='info'>First select the organizational level where this job role operates.</Alert>
                    ) : !applicableNodes.length ? (
                        <Alert tone='warn'>No organizational units exist at the selected level. Create those units in Organization Design, then return to this role.</Alert>
                    ) : (
                        <>
                            <div className='grid grid-cols-2 gap-2 text-sm'>
                                <div className='rounded-xl border border-line p-3'>
                                    <span className='text-xs text-soft'>Required / occupied</span>
                                    <p className='mt-1 font-bold text-ink'>{summary.required} / {summary.filled}</p>
                                </div>
                                <div className='rounded-xl border border-line p-3'>
                                    <span className='text-xs text-soft'>Vacant positions</span>
                                    <p className='mt-1 text-xl font-bold text-ink'>{summary.vacant}</p>
                                </div>
                            </div>
                            <p className='text-xs text-soft'>{summary.enabledUnits} of {applicableNodes.length} units enabled. Only active employees with a primary assignment to this exact role and unit fill permanent positions. Temporary cover is counted separately.</p>
                            {staffCounts.error && <Alert tone='warn'>Employee occupancy is unavailable: {staffCounts.error}. Requirements can still be edited, but occupancy cannot be verified.</Alert>}
                            <div className='space-y-3'>
                                {applicableNodes.map(n => {
                                    const row = rows.find(r => r.nodeId === n.id)!;
                                    const count = byCounts.get(n.id);
                                    const filled = count?.filled ?? 0;
                                    const temp = count?.temporary ?? 0;
                                    const vacant = row.enabled ? Math.max(0,row.required - filled) : 0;
                                    const over = row.enabled ? Math.max(0,filled - row.required) : 0;
                                    return <div key={n.id} className='space-y-3 rounded-xl border border-line bg-page p-3'>
                                        <label className='flex min-h-12 items-start gap-3'>
                                            <input type='checkbox' checked={row.enabled} onChange={(e) => updateStaffing(n.id,{enabled:e.target.checked})}
                                                className='mt-1 h-5 w-5 shrink-0 accent-emerald-500' />
                                            <span className='min-w-0 flex-1'>
                                                <span className='block text-sm font-semibold text-ink'>{n.name}</span>
                                                <span className='block break-words font-mono text-xs text-soft'>{n.code} {n.status === 'inactive' ? '· inactive unit' : ''}</span>
                                                <span className='block text-xs text-soft'>{row.enabled ? 'Enabled at this unit' : 'Not enabled at this unit'}</span>
                                            </span>
                                        </label>
                                        {row.enabled && <label className='block'>
                                            <span className='mb-1 block text-sm font-medium text-ink'>Required positions</span>
                                            <input aria-label={`Required ${title || 'role'} positions at ${n.name}`} type='number' min={0} max={999999}
                                                inputMode='numeric' step={1} value={row.required} onChange={(e) => updateStaffing(n.id,{required:e.target.value === '' ? 0 : Number(e.target.value)})}
                                                className='h-12 w-full rounded-xl border border-line bg-panel px-3 text-base text-ink' />
                                        </label>}
                                        <div className='grid grid-cols-3 gap-2 text-center text-xs'>
                                            <div className='rounded-lg border border-line p-2'><strong className='block text-base text-ink'>{filled}</strong>Filled</div>
                                            <div className='rounded-lg border border-line p-2'><strong className='block text-base text-ink'>{vacant}</strong>Vacant</div>
                                            <div className='rounded-lg border border-line p-2'><strong className='block text-base text-ink'>{temp}</strong>Acting / temporary</div>
                                        </div>
                                        {over > 0 && <Alert tone='warn'>{over} employees exceed the current requirement at this unit.</Alert>}
                                        {!row.enabled && filled > 0 && <Alert tone='warn'>{filled} active employees hold this role here. Enable the unit before saving or reassign them.</Alert>}
                                        {!!count?.employees.length && <details className='text-sm text-ink'>
                                            <summary className='cursor-pointer font-medium'>Assigned employees ({count.employees.length})</summary>
                                            <div className='mt-2 space-y-1'>
                                                {count.employees.map((person,i) =>
                                                    <p key={i} className='rounded-lg border border-line px-3 py-2 text-xs text-soft'>{person.name} · {person.type === 'primary' ? 'Permanent assignment' : person.type}</p>)}
                                            </div>
                                        </details>}
                                    </div>;
                                })}
                            </div>
                        </>
                    )}
                </Card>
                <TextArea id='pos-desc' label='Purpose and responsibilities (optional)' rows={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />{!description.trim() && stands[0] && <Button variant='secondary' onClick={() => void roleCall<{ profile: ProfileView | null }>('profile', { code: stands[0].code }).then((x) => { if (x.profile) setDescription(x.profile.objective.slice(0, 500)); }).catch(() => undefined)}>Use the objective of {stands[0].name}</Button>}
                <Card className='space-y-3 border border-line bg-panel'>
                    <h3 className='text-base font-semibold text-ink'>Job grade assignment by legal entity</h3>
                    <p className='text-xs text-soft'>Assign this organizational job role to an approved job grade in each legal entity. Employees inherit leave eligibility from the grade for their own primary legal entity. Job grades are prepared and approved under HR → Job Grades. This is not a Security role.</p>
                    {gradeOptions.loading&&<p className='text-xs text-soft'>Loading legal-entity job grades…</p>}
                    {gradeOptions.error&&<Alert tone='warn'>Job grade options are unavailable: {gradeOptions.error}</Alert>}
                    {gradeOptions.data?.entities.map(entity=><SelectField key={entity.id} id={'pos-job-grade-'+entity.id}
                        label={entity.name+' · Job grade'} value={jobGradeByLegalEntity[entity.id]||''}
                        onChange={e=>setJobGradeByLegalEntity(current=>({...current,[entity.id]:e.target.value}))}>
                        <option value=''>Not assigned — leave eligibility blocked</option>
                        {jobGradeByLegalEntity[entity.id]&&!entity.grades.some(g=>g.code===jobGradeByLegalEntity[entity.id])&&<option value={jobGradeByLegalEntity[entity.id]}>{jobGradeByLegalEntity[entity.id]} — previously assigned, not currently enabled</option>}
                        {entity.grades.map(g=><option key={g.code} value={g.code}>
                            Grade {g.rank} · {g.title} ({g.code})
                        </option>)}
                    </SelectField>)}
                    {historicalGrades.length>0&&<div className='space-y-2 rounded-xl border border-line p-3'><p className='text-sm font-semibold text-ink'>Previous legal-entity assignments</p><p className='text-xs text-soft'>These entities are inactive or no longer available. Their existing grades are kept for history and do not apply to active entities.</p>{historicalGrades.map(([id,grade])=><div key={id} className='flex items-center justify-between gap-2 text-sm'><span className='min-w-0 break-words text-soft'>{id}: {grade}</span><button type='button' className='min-h-11 shrink-0 px-2 font-semibold text-brand' onClick={()=>setJobGradeByLegalEntity(current=>{const next={...current};delete next[id];return next;})}>Remove</button></div>)}</div>}
                    {!gradeOptions.data?.entities.length&&!gradeOptions.loading&&<p className='text-xs text-soft'>Configure legal entities and job-grade definitions first.</p>}
                </Card>
                <Card className='space-y-3 border border-line bg-panel'>
                    <h3 className='text-base font-semibold text-ink'>Minimum level of education</h3>
                    <p className='text-xs text-soft'>One requirement for this job role, the same in every legal entity. Only levels enabled in every legal entity are listed. It is required when the role has a job grade.</p>
                    {usual && <p className='text-xs text-ink'>Usual for this universal role: {EDU[usual]}.</p>}
                    <SelectField id='pos-min-education' label={'Minimum level of education'+(hasGrade?' (required)':'')} value={minEducation}
                        error={hasGrade&&!minEducation?'Required because this role has a job grade.':undefined}
                        onChange={e=>setMinEducation(e.target.value)}>
                        <option value=''>Not set</option>
                        {minEducation&&!(gradeOptions.data?.levels??[]).some(l=>l.code===minEducation)&&!gradeOptions.loading&&<option value={minEducation}>{minEducation} — not enabled in every legal entity</option>}
                        {(gradeOptions.data?.levels??[]).map(l=><option key={l.code} value={l.code}>{l.name}{l.rank!==null?' · Rank '+l.rank:''}</option>)}
                    </SelectField>
                </Card>
                <RoleCoreSkills universal={stands} value={coreSkills} onChange={setCoreSkills} sources={parentSkillSources(parent, positions, existing?.code)}/>
                <fieldset className='space-y-2'>
                    <legend className='text-sm font-medium text-slate-200'>Security roles (what this job role may do)</legend>
                    <p className='text-xs text-slate-500'>People holding this job role get these rights where they hold it and below. Administration rights are never passed on through job roles.</p>
                    {roleOptions.length === 0 && <p className='text-sm text-slate-400'>No security roles yet. Create them under Security roles.</p>}
                    <div className='max-h-64 space-y-1 overflow-y-auto overscroll-contain'>
                        {roleOptions.map((r) => (
                            <label key={r.id} className='flex min-h-11 items-center gap-3 rounded-lg border border-slate-800 px-3 py-2 text-sm text-slate-200'>
                                <input type='checkbox' className='h-5 w-5 accent-emerald-500' checked={securityRoles.includes(r.id)} onChange={() => toggleRole(r.id)} />
                                <span className='min-w-0 flex-1'>
                                    {r.name}
                                    <span className='block text-xs text-slate-500'>
                                        {r.effectivePermissions ?? r.permissions} job-role rights{r.admin ? ' · assign administration rights directly to the person' : ''}
                                    </span>
                                </span>
                            </label>
                        ))}
                    </div>
                </fieldset>
                {error && <Alert tone='error'>{error}</Alert>}
                <div className='flex gap-2'>
                    <Button variant='secondary' onClick={onCancel}>
                        Cancel
                    </Button>
                    <Button className='flex-1' busy={busy} onClick={save}>
                        {existing ? 'Save job role' : 'Add job role'}
                    </Button>
                </div>
            </Card>
        </div>
    );
}
