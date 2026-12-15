import MntSelect from './MntSelect';
import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { ArrowLeft, Check, CheckCircle2, ChevronRight, Cog, Home, Layers, Search, Wrench, X } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SearchField } from '../components/ui';
import { Card, Spinner, useLoad } from '../admin/kit';

// Maintenance (MNT) building blocks shared by work requests and work orders.

export interface ListItem {
    code: string;
    label: string;
    color: string;
}
export interface ListGroup extends ListItem {
    items: ListItem[];
}

export interface MntLists {
    sources: ListGroup[];
    criticality: ListItem[];
    impacts: ListGroup[];
    failureModes: ListGroup[];
    maintenanceTypes: ListItem[];
    workTypes: ListItem[];
    priorities: ListItem[];
    disciplines: ListItem[];
    rootCauses: ListGroup[];
    solutions: ListGroup[];
    outcomes: ListItem[];
    verificationTypes: ListItem[];
    downtimeClasses: ListItem[];
    resourceTypes: ListItem[];
    executionLocations: ListItem[];
    hazards: string[];
    permits: string[];
    ppe: string[];
}

/** What the user may do somewhere in the organization (exact checks happen per record on the server). */
export interface MntSetup {
    maintenanceCycle?:{version:number;startDay:number;timeZone:string;today:string;nextStart:string;restrictedTypes:string[]};
    enabled: boolean;
    can: Record<string, boolean>;
    lists: MntLists | null;
    currency: string;
}

export const money = (n: number, currency: string) => `${currency ? `${currency} ` : ''}${(Number(n) || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export function findIn(groups: ListGroup[], code: string) {
    for (const g of groups) for (const i of g.items) if (i.code === code) return { ...i, group: g.label };
    return null;
}

export interface LocNode extends MaintenanceRouting {
    id: string;
    parentId: string;
    level: string;
    code: string;
    name: string;
    assetTag: string;
    inScope: boolean;
}
export interface MaintenanceRouting {
    workGroupId?:string;workGroupCode?:string;workGroupName?:string;workGroupStatus?:string;workGroupVersion?:number;
    responsibility?:{stage:string;role:string;name:string;uid?:string;additional?:number;source?:string;people?:Array<{uid:string;name:string;role:string;genericRole?:string}>;configuredRoles?:string[];diagnostic?:string;pending?:{role:string;name:string;additional:number;diagnostic:string;masterVersion:number;groupVersion:number};activeMasterVersion?:number;savedMasterVersion?:number;activeGroupVersion?:number;savedGroupVersion?:number};
}
export const workGroupText=(r:MaintenanceRouting)=>r.workGroupCode?[r.workGroupCode,r.workGroupName].filter(Boolean).join(' · ')+(r.workGroupStatus==='draft'?' (Draft)':''):'Not assigned';
export const responsibleText=(r:MaintenanceRouting)=>{const a=r.responsibility;if(!a)return '';if(a.name)return [a.role,a.name].filter(Boolean).join(' · ')+(a.additional?' (+'+a.additional+')':'')+(a.pending?' · Update pending':'');if(a.pending?.name||a.pending?.role)return [a.pending.role,a.pending.name||'No eligible employee'].filter(Boolean).join(' · ')+' (Pending activation)';if(a.role)return a.role+' · No eligible employee';return a.diagnostic?'Configuration required':'';};
export function MaintenanceResponsibility({record}:{record:MaintenanceRouting}){
 const a=record.responsibility;
 return <div className='rounded-xl border border-line bg-panel p-3 text-sm'><div className='flex flex-wrap items-center justify-between gap-2'><span className='text-xs font-semibold uppercase tracking-wide text-soft'>Work group</span><span className='font-semibold text-ink'>{workGroupText(record)}</span></div>{a&&<div className='mt-2 border-t border-line pt-2'><p className='text-xs text-soft'>Current action · {a.stage}</p><p className='mt-1 font-semibold text-ink'>{responsibleText(record)||'No pending action'}</p>{a.additional? <details className='mt-1 text-xs text-soft'><summary>{a.additional} other eligible employee{a.additional===1?'':'s'}</summary>{a.people?.map(p=><p key={p.uid}>{p.name} · {p.role}</p>)}</details>:null}{a.diagnostic&&<p className='mt-2 text-xs text-amber-600'>{a.diagnostic}</p>}{a.configuredRoles&&a.configuredRoles.length>1&&<p className='mt-1 text-xs text-soft'>Other configured job titles: {a.configuredRoles.slice(1).join(', ')}</p>}{a.pending&&<div className='mt-2 rounded-lg border border-blue-500/40 p-2 text-xs'><p className='font-semibold text-ink'>Saved configuration · pending activation</p><p className='mt-1 text-soft'>{[a.pending.role,a.pending.name||'No eligible employee'].filter(Boolean).join(' · ')}</p>{a.pending.diagnostic&&<p className='mt-1 text-amber-600'>{a.pending.diagnostic}</p>}<p className='mt-1 text-soft'>Master {a.activeMasterVersion||'not active'} → {a.pending.masterVersion} · Group {a.activeGroupVersion||'not active'} → {a.pending.groupVersion}. Approve & activate in Work Groups Master Setup to apply these changes.</p></div>}{a.source==='independent_authority'&&<p className='mt-1 text-xs text-soft'>Independent approval authority</p>}{record.workGroupStatus==='draft'&&<p className='mt-1 text-xs text-amber-500'>Group is not activated; draft mappings are not authorization.</p>}</div>}</div>;
}
export interface Place extends MaintenanceRouting {
    /** Null when the request is placed on the equipment and the assembly is added at review. */
    assembly: { id: string; code: string; name: string } | null;
    unit: { id: string; code: string; name: string; equipmentClass: string; equipmentClassName: string } | null;
    costCenter: { id: string; code: string; name: string } | null;
    site: { id: string; code: string; name: string } | null;
    path: Array<{ id: string; level: string; code: string; name: string }>;
    assets: Array<{ tag: string; name: string; className: string; classCode: string; status: string; linked: boolean }>;
    linkedTag: string;
    defaultAssetTag: string;
}

export const LEVEL_LABEL: Record<string, string> = { group: 'Group', legal_entity: 'Legal entity', site: 'Site', department: 'Department', cost_center: 'Cost center', work_center: 'Equipment unit', equipment: 'Equipment', assembly: 'Assembly' };
const CRIT_FALLBACK = ['#dc2626', '#ea580c', '#d97706', '#16a34a', '#64748b'];
export const critColor = (code: string, color: string, list?: ListItem[]) => color || CRIT_FALLBACK[Math.max(0, list?.findIndex((c) => c.code === code) ?? 0)] || '#64748b';

function photoDeadline<T>(promise:Promise<T>,message:string,ms=15000):Promise<T>{
    return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error(message)),ms);
        promise.then(v=>{clearTimeout(timer);resolve(v);},e=>{clearTimeout(timer);reject(e);});
    });
}
export async function compressPhoto(file: File): Promise<string> {
    if(!file.size)throw new Error('The selected image is empty or cannot be read. Reopen the gallery and choose it again.');
    // Do not reject an original image based on file size. Decode it on the device,
    // then progressively reduce its dimensions/quality to fit the upload payload.
    if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(file.name))
        throw new Error('Choose a photo from the camera or gallery.');

    let source: CanvasImageSource;
    let width = 0;
    let height = 0;
    let bitmap: ImageBitmap | null = null;
    let objectUrl = '';
    try {
        try {
            if (typeof createImageBitmap !== 'function') throw new Error('Bitmap API unavailable');
            const decoding=createImageBitmap(file);
            try{bitmap=await photoDeadline(decoding,'Image decoding timed out.');}catch(e){void decoding.then(b=>b.close(),()=>{});throw e;}
            source = bitmap;
            width = bitmap.width;
            height = bitmap.height;
        } catch {
            // Android WebViews commonly lack createImageBitmap for gallery images.
            objectUrl = URL.createObjectURL(file);
            const img = new Image();
            await photoDeadline(new Promise<void>((resolve, reject) => {
                img.onload = () => resolve();
                img.onerror = () => reject(new Error('Could not read this image. Choose a JPEG, PNG or a gallery image supported by your device.'));
                img.src = objectUrl;
            }),'Gallery image could not be read in time. Check photo access or choose a JPEG/PNG copy.');
            source = img;
            width = img.naturalWidth;
            height = img.naturalHeight;
        }
        if (!width || !height) throw new Error('This photo could not be decoded.');

        const encode = (maxSide: number, quality: number) =>
            new Promise<Blob>((resolve, reject) => {
                const scale = Math.min(1, maxSide / Math.max(width, height));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(width * scale));
                canvas.height = Math.max(1, Math.round(height * scale));
                const ctx = canvas.getContext('2d');
                if (!ctx) return reject(new Error('Could not process this photo.'));
                ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
                canvas.toBlob((b) => b ? resolve(b) : reject(new Error('Could not compress this photo.')), 'image/jpeg', quality);
            });

        let blob: Blob | null = null;
        for (const [maxSide, quality] of [[1920, 0.84], [1600, 0.75], [1200, 0.65], [900, 0.55], [640, 0.45], [420, 0.38]] as Array<[number, number]>) {
            blob = await photoDeadline(encode(maxSide, quality),'Photo compression timed out. Try a smaller copy.');
            if (blob.size <= 1_350_000) break;
        }
        if (!blob || blob.size > 1_350_000) throw new Error('Unable to compress the image sufficiently for upload.');
        return await photoDeadline(new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
            reader.onerror = () => reject(new Error('Could not read the compressed photo.'));
            reader.readAsDataURL(blob);
        }),'Unable to read the compressed photo in time.');
    } finally {
        bitmap?.close();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
}

/**
 * Choose a category from a drop-down, then tick items on cards. Selected items are listed above with a clear
 * count (for example 1/5) and the limit is enforced: once it is reached, the other cards are disabled.
 */
export function ChoicePicker({ title, groups, selected, onToggle, multi = false, max = 1, required = false, hint }: { title: string; groups: ListGroup[]; selected: string[]; onToggle: (code: string) => void; multi?: boolean; max?: number; required?: boolean; hint?: string }) {
    const groupOf = (code: string) => groups.find((g) => g.items.some((i) => i.code === code))?.code ?? '';
    const [group, setGroup] = useState(selected[0] ? groupOf(selected[0]) : '');
    const all = groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })));
    const chosen = all.filter((i) => selected.includes(i.code));
    const current = groups.find((g) => g.code === group);
    const full = multi && selected.length >= max;
    return (
        <section className='space-y-3 rounded-2xl border border-line bg-panel p-3'>
            <div className='flex items-center justify-between gap-2'>
                <p className='text-sm font-semibold text-ink'>
                    {title}
                    {required && ' *'}
                </p>
                {multi && (
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${full ? 'bg-brand text-onbrand' : 'bg-page text-soft ring-1 ring-line'}`} aria-label={`${selected.length} of ${max} selected`}>
                        {selected.length}/{max}
                    </span>
                )}
            </div>
            {hint && <p className='text-xs text-muted'>{hint}</p>}
            {chosen.length > 0 && (
                <ul className='flex flex-wrap gap-1.5' aria-label='Selected'>
                    {chosen.map((c) => (
                        <li key={c.code}>
                            <button type='button' onClick={() => onToggle(c.code)} aria-label={`Remove ${c.label}`} className='flex min-h-[36px] items-center gap-1.5 rounded-full bg-brand/10 px-3 text-sm font-medium text-ink ring-1 ring-brand/50'>
                                <span className='max-w-[60vw] truncate'>{c.label}</span>
                                <X className='h-3.5 w-3.5 shrink-0 text-soft' />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <MntSelect label='Category' value={group} onChange={(e) => setGroup(e.target.value)}>
                    <option value=''>Choose a category…</option>
                    {groups.map((g) => {
                        const count = g.items.filter((i) => selected.includes(i.code)).length;
                        return (
                            <option key={g.code} value={g.code}>
                                {g.label}
                                {count ? ` (${count} selected)` : ''}
                            </option>
                        );
                    })}
                </MntSelect>
            {current && (
                <div className='grid grid-cols-1 gap-2 sm:grid-cols-2' role={multi ? 'group' : 'radiogroup'} aria-label={current.label}>
                    {current.items.map((i) => {
                        const on = selected.includes(i.code);
                        const blocked = !on && full;
                        return (
                            <button
                                key={i.code}
                                type='button'
                                role={multi ? 'checkbox' : 'radio'}
                                aria-checked={on}
                                disabled={blocked}
                                onClick={() => onToggle(i.code)}
                                className={`flex min-h-[52px] items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm ${on ? 'border-brand bg-brand/10 font-semibold text-ink' : 'border-line bg-panel text-ink active:bg-page'} ${blocked ? 'opacity-40' : ''}`}
                            >
                                <span className={`flex h-5 w-5 shrink-0 items-center justify-center ${multi ? 'rounded' : 'rounded-full'} border ${on ? 'border-brand bg-brand text-onbrand' : 'border-line'}`}>{on && <Check className='h-3.5 w-3.5' />}</span>
                                <span className='min-w-0 flex-1 break-words'>{i.label}</span>
                            </button>
                        );
                    })}
                </div>
            )}
            {full && <p className='text-xs text-soft'>Maximum of {max} reached. Remove one to choose another.</p>}
        </section>
    );
}

/**
 * Full-screen working mode for phones (raising a request, assessing): the screen covers the app header and footer,
 * uses a fixed viewport overlay and keeps the focused field in view above the keyboard.
 */
export function useFullScreen(active: boolean) {
    const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches);
    useEffect(() => {
        const mq = window.matchMedia('(max-width: 639px)');
        const on = () => setPhone(mq.matches);
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);
    const full = active && phone;
    // The fixed workspace uses a DOM-scoped CSS scroll lock, never an inline body lock.
    const keepInView = (e: FocusEvent<HTMLElement>) => {
        const t = e.target as HTMLElement;
        if (t.matches('input, textarea, select')) setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
    };
    return {
        full,
        className: full
            ? 'mnt-full-screen fixed inset-0 z-[80] flex flex-col bg-page px-3 pb-[env(safe-area-inset-bottom)] pt-[max(env(safe-area-inset-top),0.5rem)]'
            : 'flex h-[calc(100dvh-7rem)] flex-col',
        keepInView,
    };
}

/** Two-tap picker for grouped lists: choose the group (chips), then the item (big buttons). */
export function GroupPicker({ title, groups, selected, onToggle, multi = false, collapsed = false }: { title: string; groups: ListGroup[]; selected: string[]; onToggle: (code: string) => void; multi?: boolean; collapsed?: boolean }) {
    const groupOf = (code: string) => groups.find((g) => g.items.some((i) => i.code === code))?.code ?? '';
    const [open, setOpen] = useState(!collapsed || selected.length > 0);
    const [group, setGroup] = useState(selected[0] ? groupOf(selected[0]) : '');
    const [q, setQ] = useState('');
    const all = groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label })));
    const chosen = all.filter((i) => selected.includes(i.code));
    const term = q.trim().toLowerCase();
    const matches = term ? all.filter((i) => `${i.label} ${i.group}`.toLowerCase().includes(term)).slice(0, 30) : [];
    const current = groups.find((g) => g.code === group);

    if (!open)
        return (
            <button type='button' onClick={() => setOpen(true)} className='w-full rounded-2xl border border-dashed border-slate-700 p-3 text-left text-sm text-slate-300'>
                + {title}
            </button>
        );

    const itemButton = (i: ListItem & { group?: string }) => {
        const on = selected.includes(i.code);
        return (
            <button key={i.code} type='button' onClick={() => onToggle(i.code)} className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm ${on ? 'border-emerald-400 bg-emerald-500/15 text-white' : 'border-slate-700 text-slate-200 active:bg-slate-800'}`}>
                {multi ? <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${on ? 'border-emerald-400 bg-emerald-500' : 'border-slate-600'}`}>{on && <Check className='h-3.5 w-3.5 text-white' />}</span> : null}
                <span className='min-w-0 flex-1'>
                    {i.label}
                    {i.group && <span className='block text-xs text-slate-500'>{i.group}</span>}
                </span>
                {!multi && on && <CheckCircle2 className='h-5 w-5 shrink-0 text-emerald-400' />}
            </button>
        );
    };

    return (
        <Card className='space-y-3'>
            <p className='text-sm font-medium text-slate-200'>{title}</p>
            {chosen.length > 0 && (
                <div className='flex flex-wrap gap-1'>
                    {chosen.map((c) => (
                        <button key={c.code} type='button' onClick={() => onToggle(c.code)} className='flex items-center gap-1 rounded-full bg-brand/10 px-3 py-1 text-xs font-medium text-ink ring-1 ring-brand/50'>
                            {c.group} · {c.label}
                            <X className='h-3 w-3' />
                        </button>
                    ))}
                </div>
            )}
            <SearchField label={'Search '+title} placeholder='Search…' value={q} onChange={(e) => setQ(e.target.value)}/>
            {term ? (
                <div className='grid gap-2 sm:grid-cols-2'>{matches.length ? matches.map(itemButton) : <p className='text-xs text-slate-500'>Nothing matches.</p>}</div>
            ) : (
                <>
                    <div className='flex gap-2 overflow-x-auto pb-1'>
                        {groups.map((g) => {
                            const count = g.items.filter((i) => selected.includes(i.code)).length;
                            return (
                                <button key={g.code} type='button' onClick={() => setGroup(g.code === group ? '' : g.code)} className={`shrink-0 rounded-full px-3 py-2 text-xs ${g.code === group ? 'bg-emerald-500 text-onbrand' : 'bg-slate-800 text-slate-300'}`}>
                                    {g.label}
                                    {count ? ` (${count})` : ''}
                                </button>
                            );
                        })}
                    </div>
                    {current ? <div className='grid gap-2 sm:grid-cols-2'>{current.items.map(itemButton)}</div> : <p className='text-xs text-slate-500'>Choose a group above, or search.</p>}
                </>
            )}
        </Card>
    );
}

/** Drill down the organization design to an assembly, or search assemblies directly. */
export function AssemblyPicker({ selected, onPick, purpose = 'wr', allowEquipment = false, guided = false, initialBrowseId, onBrowseChange, onBackReady, onNextReady }: {
    selected?: string; onPick: (id: string) => void; purpose?: 'wr' | 'wo'; allowEquipment?: boolean; guided?: boolean;
    initialBrowseId?: string; onBrowseChange?: (id: string) => void; onBackReady?: (back: (() => boolean) | null) => void; onNextReady?: (next: (() => void) | null) => void;
}) {
    const { data, error, loading } = useLoad(() => callBackend<{ nodes: LocNode[]; homeId?: string; lastSiteId?: string }>('/api/org/mnt/locations', { purpose }), [purpose]);
    const [at, setAt] = useState('root');
    const [candidate,setCandidate]=useState(selected||'');
    const cardScroll=useRef<HTMLDivElement>(null);
    useEffect(()=>{if(cardScroll.current)cardScroll.current.scrollTop=0;},[at]);
    const [q, setQ] = useState('');
    const [homed, setHomed] = useState(false);
    const [preferenceError, setPreferenceError] = useState('');
    useEffect(() => {
        if (homed || !data) return;
        const available = (id?: string) => id === 'root' || (!!id && data.nodes.some((n) => n.id === id));
        const start = available(initialBrowseId) ? initialBrowseId!
            : purpose === 'wr' && available(data.lastSiteId) ? data.lastSiteId!
            : available(data.homeId) ? data.homeId! : 'root';
        setAt(start);
        onBrowseChange?.(start);
        setHomed(true);
    }, [data, homed, initialBrowseId, purpose, onBrowseChange]);
    const moveTo = (id: string, remember = true) => {
        setAt(id);
        setCandidate('');
        setQ('');
        onBrowseChange?.(id);
        if (remember && purpose === 'wr' && data?.nodes.some((n) => n.id === id && n.level === 'site')) {
            setPreferenceError('');
            void callBackend('/api/org/mnt/locations', { purpose, rememberSiteId: id })
                .catch(() => setPreferenceError('The site could not be remembered. You can still select your equipment.'));
        }
    };
    const back = () => {
        if (q.trim()) { setQ(''); return true; }
        if (at === 'root' || !data || !homed) return false;
        const node = data.nodes.find((n) => n.id === at);
        const parent = node && data.nodes.some((n) => n.id === node.parentId) ? node.parentId : 'root';
        moveTo(parent);
        return true;
    };
    useEffect(() => {
        onBackReady?.(back);
        return () => onBackReady?.(null);
    });
    const guidedNodes=data?.nodes||[];
    const guidedChoices=guidedNodes.filter(n=>(at==='root'?!guidedNodes.some(p=>p.id===n.parentId):n.parentId===at)&&(n.level!=='assembly'||n.inScope));
    const picked=guidedChoices.find(n=>n.id===candidate&&(!q.trim()||[n.name,n.code].some(v=>v.toLowerCase().includes(q.trim().toLowerCase()))));
    const advance=()=>{if(!picked)return;if(picked.level==='assembly'){if(picked.inScope)onPick(picked.id);}else moveTo(picked.id);};
    useEffect(()=>{if(guided)onNextReady?.(picked&&homed&&!error?advance:null);});
    useEffect(()=>()=>onNextReady?.(null),[onNextReady]);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load your locations.'}</Alert>;
    const nodes = data.nodes;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const roots = nodes.filter((n) => !byId.has(n.parentId));
    const children = at === 'root' ? roots : nodes.filter((n) => n.parentId === at);
    const trail: LocNode[] = [];
    for (let cur = byId.get(at); cur; cur = byId.get(cur.parentId)) trail.unshift(cur);
    const assemblies = nodes.filter((n) => n.level === 'assembly' && n.inScope);
    const isUnit = (n?: LocNode) => !!n && (n.level === 'work_center' || n.level === 'equipment');
    // Equipment is independently selectable even when it has no assemblies.
    const equipment = allowEquipment ? nodes.filter((n) => isUnit(n) && n.inScope) : [];
    const here = byId.get(at);
    const label = (n: LocNode) => {
        const parent = byId.get(n.parentId);
        return parent ? `${parent.code} ${parent.name}` : '';
    };
    const term = q.trim().toLowerCase();
    const hits = term ? [...equipment, ...assemblies].filter((a) => `${a.code} ${a.name} ${label(a)}`.toLowerCase().includes(term)).slice(0, 40) : [];
    const countAssemblies = (id: string): number => nodes.filter((n) => n.parentId === id).reduce((s, n) => s + (n.level === 'assembly' ? 1 : countAssemblies(n.id)), 0);

    if (!assemblies.length && !equipment.length)
        return (
            <Card>
                <p className='text-sm text-amber-300'>{allowEquipment ? 'No equipment or assemblies are available within your access.' : 'No assemblies are available within your access.'}</p>
            </Card>
        );

    if(guided){
        const question= isUnit(here) ? 'Which assembly has the issue?' : children.length&&children.every(n=>isUnit(n))?'Which equipment has the issue?':children.length&&children.every(n=>n.level==='site')?'Which site?':children.length&&children.every(n=>n.level===children[0].level)?'Choose '+(LEVEL_LABEL[children[0].level]||children[0].level).toLowerCase():'Choose the next location';
        const visible=guidedChoices.filter(n=>!term||[n.name,n.code].some(v=>v.toLowerCase().includes(term)));
        const equipmentFallback=allowEquipment&&isUnit(here)&&here!.inScope;
        return <div className='flex min-h-0 flex-1 flex-col gap-2' data-guided-location>
            <div className='shrink-0 space-y-2'>
                {preferenceError&&<Alert tone='warn'>{preferenceError}</Alert>}
                <div className='flex items-center gap-2'>
                    {here&&<button type='button' onClick={back} aria-label='Previous hierarchy level' className='flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-line text-brand'><ArrowLeft className='h-4 w-4'/></button>}
                    <div className='min-w-0 flex-1'>
                        <p className='truncate text-xs text-soft'>{here?trail.map(n=>n.name).slice(-2).join(' › '):'Asset hierarchy'}</p>
                        <h2 className='text-lg font-bold leading-tight text-ink'>{question}</h2>
                    </div>
                    {at!=='root'&&<button type='button' onClick={()=>moveTo('root')} className='min-h-11 rounded-lg px-2 text-xs font-semibold text-brand'>All sites</button>}
                </div>
                {guidedChoices.length>6&&<Field label='Search this level' hideLabel value={q} onChange={e=>setQ(e.target.value)} placeholder={isUnit(here)?'Find an assembly…':'Find a location…'}/>}
                <div className='flex items-center justify-between gap-2 text-xs text-soft'><span>{visible.length} {isUnit(here)?'assemblies':'choices'}</span><span>{picked?'Selected · tap Next or double-tap':'Tap a card, then Next or double-tap'}</span></div>
            </div>
            <div ref={cardScroll} className='min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2' data-location-card-list>
                <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4'>
                    {visible.map(n=>{
                        const active=picked?.id===n.id;
                        const Icon=n.level==='assembly'?Wrench:isUnit(n)?Cog:Layers;
                        return <button type='button' key={n.id} aria-pressed={active} onClick={()=>setCandidate(n.id)}
                            className={'relative flex min-h-[7.5rem] min-w-0 flex-col items-start gap-2 rounded-2xl border-2 p-3 text-left transition-colors '+(active?'border-brand bg-brand/10 shadow-sm':'border-line bg-panel active:bg-brand/5')}>
                            <span className='flex w-full items-center justify-between'><Icon className={'h-6 w-6 '+(active?'text-brand':'text-soft')}/>{active?<CheckCircle2 className='h-5 w-5 text-brand'/>:<span className='h-5 w-5 rounded-full border border-line'/>}</span>
                            <span className='w-full break-words text-sm font-semibold leading-snug text-ink'>{n.name}</span>
                            <span className='mt-auto w-full break-all text-xs leading-tight text-soft'>{n.code}</span>
                        </button>;
                    })}
                </div>
                {!visible.length&&<p className='rounded-xl border border-line p-3 text-sm text-soft'>{term?'No matching cards.':equipmentFallback?'No assemblies are configured for this equipment.':'No accessible locations at this level.'}</p>}
            </div>
            {equipmentFallback&&<footer className='shrink-0 border-t border-line bg-page pt-2 pb-1' data-equipment-fallback>
                <p className='mb-1 text-xs text-soft'>{guidedChoices.length?'Assembly not listed or not sure?':'No assemblies are configured for this equipment.'}</p>
                <button type='button' onClick={()=>onPick(here!.id)} className='flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border border-brand bg-brand/10 px-3 py-2 text-left font-semibold text-ink'><span>Raise against this equipment<span className='block text-xs font-normal text-soft'>{here!.name}</span></span><ChevronRight className='h-5 w-5 shrink-0 text-brand'/></button>
            </footer>}
        </div>;
    }

    return (
        <div className='space-y-3'>
            {!onBackReady && (at !== 'root' || q.trim()) && <button type='button' onClick={back} className='flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-ink'><ArrowLeft className='h-4 w-4' />Back one level</button>}
            {preferenceError && <Alert tone='warn'>{preferenceError}</Alert>}
            <p className='text-sm text-slate-400'>{allowEquipment ? 'Choose equipment or an assembly. An assembly is optional. Browse your sites or search.' : 'Open the assembly. Go through your sites and equipment units, or search.'}</p>
            <div className='relative'>
                <Search className='pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500' />
                <Field label={allowEquipment ? `Search ${equipment.length} equipment and ${assemblies.length} assemblies…` : `Search ${assemblies.length} assemblies…`} hideLabel value={q} onChange={(e) => setQ(e.target.value)} placeholder={allowEquipment ? `Search ${equipment.length} equipment and ${assemblies.length} assemblies…` : `Search ${assemblies.length} assemblies…`}/>
            </div>
            {term ? (
                <ul className='space-y-2'>
                    {hits.length ? (
                        hits.map((a) => (
                            <li key={a.id}>
                                <AssemblyButton node={a} sub={isUnit(a) ? `Equipment · ${label(a)}` : label(a)} selected={selected === a.id} onPick={onPick} />
                            </li>
                        ))
                    ) : (
                        <p className='text-xs text-slate-500'>No matching location.</p>
                    )}
                </ul>
            ) : (
                <>
                    <nav aria-label='Path' className='flex flex-wrap items-center gap-1 text-sm'>
                        <button type='button' onClick={() => moveTo('root')} className='flex items-center gap-1 rounded-lg px-2 py-1 text-emerald-300'>
                            <Home className='h-4 w-4' />
                            All
                        </button>
                        {trail.map((n, i) => (
                            <span key={n.id} className='flex items-center gap-1'>
                                <ChevronRight className='h-3.5 w-3.5 text-slate-600' />
                                <button type='button' onClick={() => moveTo(n.id)} className={`rounded-lg px-2 py-1 font-mono text-xs ${i === trail.length - 1 ? 'bg-slate-800 text-white' : 'text-emerald-300'}`}>
                                    {n.code}
                                </button>
                            </span>
                        ))}
                    </nav>
                    {here && <div className='rounded-xl border border-line bg-panel px-3 py-2'><p className='text-xs text-soft'>{LEVEL_LABEL[here.level] ?? here.level}</p><p className='font-semibold text-ink'>{here.name} <span className='text-xs font-normal text-soft'>· {here.code}</span></p>{(here.workGroupCode||here.level==='cost_center')&&<p className='mt-1 text-xs text-soft'>Work group: <strong>{workGroupText(here)}</strong></p>}</div>}
                    {isUnit(here) && here!.inScope && allowEquipment && (
                        <div className='space-y-1'>
                            <AssemblyButton node={here!} sub='This equipment · no assembly required' selected={selected === here!.id} onPick={onPick} />
                            {countAssemblies(here!.id)>0 && <p className='text-xs text-slate-500'>Or choose a specific assembly below.</p>}
                        </div>
                    )}
                    <ul className='space-y-2'>
                        {children.map((n) =>
                            n.level === 'assembly' ? (
                                n.inScope && (
                                    <li key={n.id}>
                                        <AssemblyButton node={n} sub='Assembly' selected={selected === n.id} onPick={onPick} />
                                    </li>
                                )
                            ) : (
                                <li key={n.id}>
                                    <button type='button' onClick={() => moveTo(n.id)} className='flex w-full items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-3 text-left active:bg-slate-800'>
                                        {n.level === 'work_center' || n.level === 'equipment' ? <Cog className='h-5 w-5 shrink-0 text-amber-400' /> : <Layers className='h-5 w-5 shrink-0 text-emerald-400' />}
                                        <span className='min-w-0 flex-1'>
                                            <span className='block truncate text-sm text-white'>{n.name}</span>
                                            <span className='block truncate text-xs text-slate-500'>
                                                <span className='font-mono'>{n.code}</span> · {LEVEL_LABEL[n.level] ?? n.level} · {countAssemblies(n.id)} assemblies
                                            </span>{n.level==='cost_center'&&<span className='block text-xs text-soft'>{workGroupText(n)}</span>}
                                        </span>
                                        <ChevronRight className='h-4 w-4 shrink-0 text-slate-500' />
                                    </button>
                                </li>
                            )
                        )}
                        {children.length === 0 && !isUnit(here) && <p className='text-xs text-slate-500'>Nothing here.</p>}
                    </ul>
                </>
            )}
        </div>
    );
}

function AssemblyButton({ node, sub, selected, onPick }: { node: LocNode; sub: string; selected: boolean; onPick: (id: string) => void }) {
    return (
        <button type='button' onClick={() => onPick(node.id)} className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left ${selected ? 'border-emerald-400 bg-emerald-500/10' : 'border-amber-500/40 bg-amber-500/5 active:bg-slate-800'}`}>
            <Wrench className='h-5 w-5 shrink-0 text-amber-300' />
            <span className='min-w-0 flex-1'>
                <span className='block truncate text-sm font-medium text-white'>{node.name}</span>
                <span className='block truncate text-xs text-slate-400'>
                    <span className='font-mono'>{node.code}</span> · {sub}
                </span>
            </span>
            <span className='shrink-0 text-xs font-semibold text-amber-300'>Choose</span>
        </button>
    );
}

export function Info({ label, value, sub }: { label: string; value: string; sub?: string }) {
    return (
        <div className='grid grid-cols-[8.5rem_1fr] gap-2'>
            <span className='text-xs text-slate-500'>{label}</span>
            <span className='text-slate-200'>
                {value}
                {sub && <span className='block text-xs text-slate-500'>{sub}</span>}
            </span>
        </div>
    );
}
