import {MAINTENANCE_PROGRAM_V2,requestEngineType} from '../shared/maintenanceProgramClassification';
import {WorkspaceViewPicker} from '../components/WorkspaceViewPicker';
import {Screen} from '../components/screen';
import MntTestDeletion from './MntTestDeletion';
import MntApprovalProgress from './MntApprovalProgress';
import {MaintenanceResponsibility,workGroupText,responsibleText,type MaintenanceRouting} from './mntShared';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type Dispatch, type SetStateAction, type ReactNode, type TouchEvent } from 'react';
import { AlertOctagon, AlertTriangle, ArrowLeft, ArrowRight, Camera, Check, CheckCircle2, ClipboardList, Clock, Gauge, ImagePlus, Layers, MapPin, Plus, Search, ShieldCheck, Siren, Factory, Activity, FileCheck, Pencil, Send, Trash2, Undo2, Wrench, X } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { workspaceNavigate as navigate } from '../lib/route';
import { Alert, Field, SelectField } from '../components/ui';
import MntTaskAssessment,{MACHINE_STATUS,machineLabel,machineOf,type TaskAssessment} from './MntTaskAssessment';
import RichTable, { type Column } from '../components/RichTable';
import { Badge, Button, Card, Spinner, TextArea, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { AssemblyPicker, ChoicePicker, GroupPicker, Info, useFullScreen, LEVEL_LABEL, compressPhoto, critColor, findIn, type ListGroup, type MntLists, type MntSetup, type Place } from './mntShared';
import { appConfirm } from '../components/dialogs';
import MntGateHint from './MntGateHint';
import {OrderAssessmentHeader} from './MntWorkOrder';
import {ActionMenu,ClassificationLine,FactRows,PlaceSummary,StatusBadge,type MenuAction} from './MntReference';
import {assemblyText,assetText,costCenterText,equipmentText,placeOf,type PlaceFields} from '../shared/maintenanceReference';
import {priorityColors,priorityRank} from '../shared/requestPriority';
import {useDoubleActivate} from '../components/useDoubleActivate';
import {useFilePickerWatch} from '../components/useFilePickerWatch';

// Maintenance (MNT): work requests, numbered WR + 8 digits by the server. Raising one only needs the place (the
// equipment at least, the assembly when known); everything else is optional and is completed at review or assessment,
// which build on the request without overwriting what the requester wrote. A reviewer (Artisan) either closes it when
// no planning is needed (cause, solution, maintenance type; a supervisor confirms) or it is assessed, approved by a
// technical supervisor and converted to a work order by a planner. Authorized requesters may process their own request.
// Mobile first: one decision per screen, big touch targets, action bar on top, content scrolls underneath.

interface Row extends MaintenanceRouting {
    code: string;
    title: string;
    status: string;
    statusLabel: string;
    assemblyId: string;
    assemblyCode: string;
    assemblyName: string;
    unitCode: string;
    unitName: string;
    costCenterCode: string;
    costCenterName: string;
    siteCode: string;
    assetTag: string;
    assetName: string;
    assetClass: string;
    sourceLabel: string;
    sourceGroup: string;
    criticalityCode: string;
    criticalityLabel: string;
    criticalityColor: string;
    impactLabels: string[];
    photoCount: number;
    priorityCode: string;
    priorityLabel: string;
    maintenanceTypeLabel: string;
    maintenanceCategoryCode?:string; maintenanceCategoryLabel?:string; maintenanceSubcategoryCode?:string; maintenanceSubcategoryLabel?:string;
    requestedBy: string;
    requestedByName: string;
    requestedAt: string;
    reviewerName: string;
    assessmentReviewStatus: string;
    woCode: string;
    updatedAt: string;
    reviewerUid?: string;
    assessmentCode?: string;
    workRequestCode?: string;
    reviewProcessVersion?: number;
}
interface WrCan {
    view: boolean;
    edit: boolean;
    resubmit: boolean;
    cancel: boolean;
    startReview: boolean;
    reviewCancel: boolean;
    toAssessment: boolean;
    assess: boolean;
    reviewAssessment: boolean;
    return: boolean;
    decline: boolean;
    convert: boolean;
    enrich: boolean;
    close: boolean;
    confirmClosure: boolean;
    ownRequest: boolean;
    approveRequest?: boolean;
}
interface Closure {
    causeCode: string; causeLabel: string; causeGroup: string;
    failureModeCode?: string; failureModeLabel?: string; failureModeGroup?: string;
    solutions?: Array<{code:string;label:string;group:string}>;
    closedBy?: string; closedByName?: string; closedByRole?:string; recordedBy?: string; recordedByName?: string; recordedAt?: string;
    solutionCode?: string; solutionLabel?: string; solutionGroup?: string;
    maintenanceTypeCode?: string; maintenanceTypeLabel?: string;
    description: string; name: string; at: string;
    dateClosed?: string; durationMinutes?: number;
    confirmedName?: string; confirmedAt?: string; confirmNote?: string;
}
interface Detail extends Row {
    description: string;
    origin?: { kind: string; woCode: string; taskId: string; taskTitle: string } | null;
    parentWoCode?: string;
    sourceCode: string;
    reviewAssignedName?: string;
    reviewRoleCode?: string;
    reviewRoleName?: string;
    reviewWorkflowConfigured?: boolean;
    testModeOverride?: boolean;
    reviewDecision?: string;
    requestApprovalEnabled?:boolean;
    progress?:WrProgress;
    conversionDraft?:Record<string,any>; linkedOrders?:Array<{code:string;title:string;scope:string;durability:string;status:string;statusLabel:string;owner:string;role:string;pendingAction:string;expectedStart:string;expectedEnd:string;scheduledStart:string;scheduledEnd:string;lateDays:number;completedTasks:number;taskCount:number;history:WrHistory[];canOpen:boolean}>;
    approvalPreview?:Parameters<typeof MntApprovalProgress>[0]['preview'];
    requestApproval?:{flow?:Parameters<typeof MntApprovalProgress>[0]['evidence'];status:string;submittedByName?:string;maintenanceTypeLabel?:string;scheduledStart?:string;scheduledEnd?:string;decisionNote?:string;decidedByName?:string};
    reviewCancellationCategory?: string;
    repeatRequestCode?: string;
    criticalityOriginalLabel: string;
    failureModeCode: string;
    failureModeLabel: string;
    impacts: Array<{ code: string; label: string; group: string }>;
    photos: Array<{ token: string; url: string }>;
    assessmentTasks: TaskAssessment[];
    assessment: {
        maintenanceTypeCode: string;
        maintenanceTypeLabel: string;
        workTypeCode: string;
        workTypeLabel: string;
        priorityCode: string;
        priorityLabel: string;
        disciplineCode: string;
        disciplineLabel: string;
        duplicateOf: string;
        note: string;
        technicalEvaluation: string;
        natureCode: string;
        natureLabel: string;
        severityCode: string;
        solutions: Array<{ code: string; label: string; group: string }>;
        headerIssue: string;
    };
    titleAuto: boolean;
    unitId: string;
    assemblyOptions: Array<{ id: string; code: string; name: string }>;
    closure: Closure | null;
    closurePeople?: Array<{uid:string;name:string;role?:string}>;
    closurePeopleDiagnostic?:string;
    closureRejections: Array<Closure & { rejectedName: string; rejectedAt: string; reason: string }>;
    assessmentReview: {status:string;version?:number;name?:string;at?:string;note?:string};
    assessmentReviewCurrent: boolean;
    assessmentReviewBlockers?: string[];
    returnNote: string;
    declineReason: string;
    history: Array<{ at: string; name: string; action: string; note: string }>;
    can: WrCan;
}

export const WR_TONE: Record<string, 'brand' | 'muted' | 'danger' | 'warn'> = { created: 'warn', to_be_assessed: 'brand', confirmed:'brand', submitted: 'warn', under_review: 'warn', approval_pending:'warn', returned: 'danger', declined: 'muted', cancelled: 'muted', converted: 'brand', closure_pending: 'warn', closed: 'brand' };

export function useMntSetup() {
    return useLoad(() => callBackend<MntSetup>('/api/org/mnt/setup'));
}

export function NotEnabled() {
    return (
        <Card>
            <p className='flex items-center gap-2 text-sm text-amber-300'>
                <AlertTriangle className='h-4 w-4' />
                Maintenance Management (MNT) is not enabled for your organization.
            </p>
            <Button variant='secondary' className='mt-3' onClick={() => navigate('organization_admin/modules')}>
                Go to modules
            </Button>
        </Card>
    );
}

export default function WorkRequests({ id, sub, area = 'requests', category }: { id?: string; sub?: string; area?: 'requests' | 'assessments'; category?:string }) {
    const setup = useMntSetup();
    if (setup.loading && !setup.data) return <Spinner />;
    if (setup.error || !setup.data) return <Alert tone='error'>{setup.error || 'Could not load maintenance.'}</Alert>;
    const s = setup.data;
    if (!s.enabled) return <NotEnabled />;
    if (id === 'new' && area === 'assessments') return <Alert tone='error'>Create work requests in the Work Requests submodule.</Alert>;
    if (id === 'new') return s.can.WR_create ? <NewRequest key={sub ?? 'new'} setup={s} assemblyId={sub} category={category} /> : <Alert tone='error'>Your job role or security role does not include raising work requests.</Alert>;
    if (id && (/^WR\d{8}$/.test(id) || (area === 'assessments' && /^ASSM_\d{8}$/.test(id)))) return <RequestDetail key={id} code={id} setup={s} area={area} />;
    return <RequestList key={category||area} setup={s} area={area} category={category} />;
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

function useColumns(): Array<Column<Row>> {
    return useMemo(
        () => [
            { key: 'code', label: 'WR number', value: (r) => r.code, className: 'font-mono whitespace-nowrap' },
            { key: 'title', label: 'Title', value: (r) => r.title },
            {key:'workGroup',label:'Work group',value:workGroupText},
            {key:'waitingStage',label:'Current action',value:r=>r.responsibility?.stage||''},
            {key:'waitingFor',label:'Waiting for (role & name)',value:responsibleText},
            {
                key: 'criticality',
                label: 'Criticality',
                value: (r) => r.criticalityLabel || 'Not assessed',
                render: (r) => (
                    <span className='inline-flex items-center gap-1.5 whitespace-nowrap'>
                        <span className='h-2.5 w-2.5 rounded-full' style={{ background: r.criticalityCode ? critColor(r.criticalityCode, r.criticalityColor) : '#94a3b8' }} />
                        {r.criticalityLabel || 'Not assessed'}
                    </span>
                ),
            },
            { key: 'status', label: 'Status', value: (r) => r.statusLabel, render: (r) => <StatusBadge tone={WR_TONE[r.status] ?? 'muted'}>{r.statusLabel}</StatusBadge> },
            { key: 'wo', label: 'Work order', value: (r) => r.woCode, className: 'font-mono whitespace-nowrap' },
            { key: 'asset', label: 'Asset', value: (r) => assetText(r) },
            { key: 'assembly', label: 'Assembly', value: (r) => assemblyText(r) },
            { key: 'unit', label: 'Equipment', value: (r) => equipmentText(r) },
            { key: 'cc', label: 'Cost center', value: (r) => costCenterText(r), hidden: true },
            { key: 'source', label: 'Source', value: (r) => `${r.sourceGroup} · ${r.sourceLabel}`, hidden: true },
            { key: 'priority', label: 'Priority', value: (r) => r.priorityLabel || 'Not set' },
            { key: 'mtype', label: 'Maintenance category', value: (r) => r.maintenanceCategoryLabel || r.maintenanceTypeLabel || 'Unclassified' },
            {key:'msub',label:'Subcategory',value:r=>r.maintenanceSubcategoryLabel||''},
            { key: 'impacts', label: 'Impacts', value: (r) => r.impactLabels.join(', '), hidden: true },
            { key: 'by', label: 'Requested by', value: (r) => r.requestedByName },
            { key: 'at', label: 'Requested', type: 'date', value: (r) => r.requestedAt, render: (r) => fmtDate(r.requestedAt) },
            { key: 'reviewer', label: 'Reviewer', value: (r) => r.reviewerName, hidden: true },
        ],
        []
    );
}

function RequestList({ setup, area, category }: { setup: MntSetup; area: 'requests' | 'assessments'; category?:string }) {
    const can = setup.can;
    type Tab = 'all' | 'open' | 'mine' | 'review';
    const [tab, setTab] = useState<Tab>(() => {
        let requested = '';
        try {
            const route = window.location.hash.replace(/^#\/?/, '');
            requested = sessionStorage.getItem('mems.table.tab.' + route) || '';
            sessionStorage.removeItem('mems.table.tab.' + route);
        } catch { /* Restoring a table is optional. */ }
        return (['all', 'open', 'mine', 'review'].includes(requested) && (requested !== 'review' || can.WR_review || can.WR_close)
            ? requested : (can.WR_review || can.WR_close ? 'review' : 'all')) as Tab;
    });
    const { data, error, loading, reload } = useLoad(() => callBackend<{ rows: Row[];testDeletionEnabled?:boolean }>('/api/org/mnt/wr/list', { view: area === 'assessments' ? 'legacy_assessment' : tab, maintenanceCategoryCode:category||'' }), [tab, area,category]);
    const columns = useColumns();
    const tabs: Array<[Tab, string]> = [...((can.WR_review || can.WR_close) ? ([['review', 'To review']] as Array<[Tab, string]>) : []), ['open', 'Open'], ['mine', 'Mine'], ['all', 'All']];
    return (
        <Screen title={area==='assessments'?'Legacy assessments':'Work requests'} bodyClassName='flex flex-col' toolbar={area==='requests'?<WorkspaceViewPicker label='Work request views' value={tab} onChange={setTab} options={tabs.map(([value,label])=>({value,label}))}/>:undefined}>
            {data?.testDeletionEnabled&&<MntTestDeletion kind={area==='assessments'?'assessment':'request'} onDeleted={reload}/>}
            {area === 'assessments' && <p className='text-sm text-soft'>Previously created standalone assessments only. New assessments are completed inside Work Orders.</p>}
            {error && <Alert tone='error'>{error}</Alert>}
            {loading && !data ? (
                <Spinner />
            ) : (
                <RichTable
                    id={area === 'assessments' ? 'mnt.assessments' : `mnt.wr.${category||'all'}.${tab}`}
                    tabKey={tab}
                    title={area === 'assessments' ? 'Legacy assessments' : tabs.find(([value])=>value===tab)?.[1]??'Work requests'}
                    mobileRecordFields={['code','title','status','asset','priority','at']}
                    fileName={area === 'assessments' ? 'work_assessments' : `work_requests_${tab}`}
                    columns={columns}
                    rows={data?.rows ?? []}
                    rowKey={(r) => r.code}
                    onRowClick={(r) => navigate(`organization_admin/${area === 'assessments' ? (r.code.startsWith('WO')?'work_orders':'work_assessments') : 'work_requests'}/${r.code}`)}
                    empty={area === 'assessments' ? 'No work requests are ready for technical assessment.' : tab === 'review' ? 'Nothing is waiting for your review.' : 'No work requests here.'}
                    height='flex-1 min-h-[16rem]'
                    actions={
                        can.WR_create && area === 'requests' ? (
                            <Button onClick={() => navigate(category==='MT01'?'organization_home/mnt_breakdown/new':category==='MT03'?'organization_home/mnt_corrective/new':'organization_admin/work_requests/new')}>
                                <Wrench className='h-4 w-4' />
                                New
                            </Button>
                        ) : undefined
                    }
                />
            )}
        </Screen>
    );
}

// ---------------------------------------------------------------------------
// New request wizard
// ---------------------------------------------------------------------------

const STEPS = ['Where is the issue?', 'Describe the issue', 'How did you find it?', 'What is affected?', 'Add photos (optional)', 'Review and submit'] as const;
const MAX_IMPACTS = 5;
const toggleImpact = (c: string) => (cur: string[]) => (cur.includes(c) ? cur.filter((x) => x !== c) : cur.length >= MAX_IMPACTS ? cur : [...cur, c]);
interface GembaWrHandoff { id: string; observationId: string; assemblyId: string; assetTag: string; title: string; description: string; gembaTypeCode?: string; gembaTypeName?: string; photoPath?: string; photoUrl?: string }
function pendingGembaWr(assemblyId: string): GembaWrHandoff | null {
    try {
        const raw = sessionStorage.getItem('mems.gemba.pending_wr');
        if (!raw) return null;
        const value = JSON.parse(raw) as GembaWrHandoff;
        return value.assemblyId === assemblyId && /^[A-Za-z0-9_-]{8,40}$/.test(value.id)
            && /^[A-Za-z0-9_-]{8,40}$/.test(value.observationId) ? value : null;
    } catch { return null; }
}

type WrPhoto={token:string;url:string;preview?:string};
function useWrPhotoUpload(setPhotos:Dispatch<SetStateAction<WrPhoto[]>>){
    const [uploading,setUploading]=useState(0);
    const [photoError,setPhotoError]=useState('');
    const [photoStatus,setPhotoStatus]=useState('');
    const busyRef=useRef(false);
    const {pickerHint,armPicker,pickerSettled}=useFilePickerWatch();
    const addPhotos=async(e:ChangeEvent<HTMLInputElement>)=>{
        // Keep the input: React clears currentTarget once this first synchronous part returns.
        const input=e.currentTarget;
        const files=Array.from(input.files??[]);
        pickerSettled();
        if(!files.length){
            setPhotoError('');
            setPhotoStatus('No photo came back from the picker. Tap the button and choose a photo again.');
            input.value='';
            return;
        }
        if(busyRef.current){
            setPhotoStatus('Still adding the earlier photos. Please wait for them, then choose again.');
            input.value='';
            return;
        }
        busyRef.current=true;setUploading(files.length);setPhotoError('');
        setPhotoStatus('Reading '+files.length+(files.length===1?' photo':' photos')+'…');
        let uploaded=0;const errors:string[]=[];
        try{
            for(const [index,file] of files.entries()){
                const name=file.name||'Photo '+(index+1);
                try{
                    setPhotoStatus('Preparing '+(index+1)+' of '+files.length+': '+name);
                    const data=await compressPhoto(file);
                    setPhotoStatus('Uploading '+(index+1)+' of '+files.length+': '+name);
                    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
                    try{
                        const res=await callBackend<{token:string;url:string;warning?:string}>('/api/org/mnt/wr/photo',{data},controller.signal);
                        if(!res.token)throw new Error('The server did not confirm storage. Please retry.');
                        setPhotos(p=>[...p,{token:res.token,url:res.url,preview:'data:image/jpeg;base64,'+data}]);
                        uploaded++;if(res.warning)errors.push(name+': '+res.warning);
                    }finally{clearTimeout(timer);}
                }catch(err){errors.push(name+': '+(err instanceof Error?err.message:'Could not upload photo.'));}
                finally{setUploading(n=>Math.max(0,n-1));}
            }
        }finally{
            busyRef.current=false;setUploading(0);
            // Cleared only now: some Android pickers hand out files that stop being readable once the input resets.
            input.value='';
            setPhotoStatus(uploaded+' of '+files.length+' photos attached.');
            setPhotoError(errors.join(' • '));
        }
    };
    return {uploading,photoError,photoStatus,addPhotos,pickerHint,armPicker};
}
function WrPhotoImage({photo,alt,className}:{photo:WrPhoto;alt:string;className:string}){
    const [failed,setFailed]=useState(false);
    const src=photo.preview||photo.url;
    useEffect(()=>setFailed(false),[src]);
    return src&&!failed?<img src={src} alt={alt} className={className} onError={()=>setFailed(true)}/>:<span className={'flex items-center justify-center bg-page p-2 text-center text-xs text-ink '+className}>Photo attached · preview unavailable</span>;
}

/** The wizard's Place as the shared place fields, so the cost centre, equipment, assembly and asset read the same everywhere. */
function placeFields(place:Place,asset?:Place['assets'][number]):PlaceFields{
    return {
        assetTag:asset?.tag,assetName:asset?.name,assetClass:asset?.className,
        unitCode:place.unit?.code,unitName:place.unit?.name,
        assemblyCode:place.assembly?.code,assemblyName:place.assembly?.name,
        costCenterCode:place.costCenter?.code,costCenterName:place.costCenter?.name,
    };
}

/** What the request is raised against, highlighted at the top of the describe page. Change goes back to the picker. */
function LocationHighlight({place,onChange}:{place:Place;onChange:()=>void}){
    const f=placeFields(place);
    const rows:Array<[string,string,string?]>=[
        ['Cost center',costCenterText(f)],
        ['Equipment',equipmentText(f)],
        ['Assembly',assemblyText(f),place.assembly?undefined:'No assembly selected'],
    ];
    return <section data-wr-location aria-label='Selected location' className='rounded-2xl border-2 border-brand bg-brand/10 p-3'>
        <div className='mb-1 flex items-center gap-2'>
            <MapPin aria-hidden className='h-5 w-5 shrink-0 text-brand'/>
            <p className='min-w-0 flex-1 text-xs font-bold uppercase tracking-wider text-brand'>Selected location</p>
            <button type='button' onClick={onChange} className='min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-brand active:bg-brand/10'>Change</button>
        </div>
        <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2'>
            {rows.filter(([,value])=>value).map(([label,value,sub])=><div key={label} className='contents'>
                <dt className='pt-0.5 text-xs text-soft'>{label}</dt>
                <dd className='min-w-0 break-words text-sm font-bold text-ink'>{value}{sub&&<span className='block text-xs font-normal text-soft'>{sub}</span>}</dd>
            </div>)}
        </dl>
    </section>;
}

/** The impacts picked so far, one row each with a remove control, and a way back to pick more. */
function ImpactReview({lists,codes,onRemove,onAddMore}:{lists:MntLists;codes:string[];onRemove:(code:string)=>void;onAddMore:()=>void}){
    const full=codes.length>=MAX_IMPACTS;
    return <section className='mx-auto w-full max-w-3xl space-y-3 px-1 py-2' data-wr-impact-review>
        <div className='space-y-1 text-center'>
            <h2 className='text-xl font-bold text-ink'>Your impacts</h2>
            <p className='text-sm text-soft'>Remove any that do not apply, add more if needed, then tap Next.</p>
            <p className='text-sm font-semibold text-ink' role='status' aria-live='polite'>{codes.length} of {MAX_IMPACTS} impacts selected</p>
        </div>
        {codes.length?<ul className='space-y-2'>
            {codes.map(code=>{
                const i=findIn(lists.impacts,code),label=i?i.label:code;
                return <li key={code} className='flex items-center gap-2 rounded-2xl border-2 border-brand/60 bg-brand/5 p-2 pl-3'>
                    <AlertTriangle aria-hidden className='h-5 w-5 shrink-0 text-brand'/>
                    <span className='min-w-0 flex-1'>
                        <span className='block break-words text-sm font-semibold text-ink'>{label}</span>
                        {i&&<span className='block text-xs text-soft'>{i.group}</span>}
                    </span>
                    <button type='button' aria-label={'Remove '+label} onClick={()=>onRemove(code)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-panel text-danger active:bg-brand/10'><Trash2 className='h-5 w-5'/></button>
                </li>;
            })}
        </ul>:<Alert tone='warn'>No impacts selected. Add at least one to continue.</Alert>}
        <div className='sticky bottom-0 space-y-1 border-t border-line bg-page py-2'>
            <Button variant='secondary' className='w-full' disabled={full} onClick={onAddMore}><Plus className='h-4 w-4'/>Add more</Button>
            {full&&<p className='text-center text-xs text-soft'>You have reached the limit of {MAX_IMPACTS}. Remove one to add another.</p>}
        </div>
    </section>;
}

function RequestPriorityBadge({lists,code}:{lists:MntLists;code:string}){
    const index=lists.priorities.findIndex(p=>p.code===code);
    if(index<0)return <p className='text-sm text-soft'>Not set</p>;
    const color=priorityColors(lists.priorities)[index];
    return <p className='flex items-center gap-2 font-semibold text-ink'><span aria-hidden className='h-3 w-3 shrink-0 rounded-full' style={{background:color}}/>{lists.priorities[index].label}</p>;
}

function NewRequest({ setup, assemblyId,category }: { setup: MntSetup; assemblyId?: string;category?:string }) {
    const lists = setup.lists!;
    const [step, setStep] = useState(0);
    const [categoryCode,setCategoryCode]=useState('');
    const classification=MAINTENANCE_PROGRAM_V2.find(g=>g.code===categoryCode&&(g.code==='MT01'||g.code==='MT03'));
    const [place, setPlace] = useState<Place | null>(null);
    const browseId = useRef<string | undefined>(undefined);
    const pickerBack = useRef<(() => boolean) | null>(null);
    const pickerNext=useRef<(() => void)|null>(null);
    const [pickerCanNext,setPickerCanNext]=useState(false);
    const registerPickerNext=useCallback((next:(()=>void)|null)=>{pickerNext.current=next;setPickerCanNext(!!next);},[]);
    const [placeError, setPlaceError] = useState('');
    const [loadingPlace, setLoadingPlace] = useState(false);
    const [assetTag, setAssetTag] = useState('');
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [priorityCode,setPriorityCode]=useState('');
    const [sourceCode, setSourceCode] = useState('');
    const [sourceGroup,setSourceGroup]=useState('');
    const [sourceGroupChoice,setSourceGroupChoice]=useState('');
    const [impactGroup,setImpactGroup]=useState('');
    const [impactGroupChoice,setImpactGroupChoice]=useState('');
    const [impactCodes, setImpactCodes] = useState<string[]>([]);
    const [photos,setPhotos]=useState<WrPhoto[]>([]);
    const {uploading,photoError,photoStatus,addPhotos,pickerHint,armPicker}=useWrPhotoUpload(setPhotos);
    // Priority and the impact list are pages of their own inside steps 3 and 4 (the step list itself is unchanged).
    const [priorityDone,setPriorityDone]=useState(false);
    const [impactReview,setImpactReview]=useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [created, setCreated] = useState('');
    const [linkedGemba, setLinkedGemba] = useState('');
    const [linkError, setLinkError] = useState('');
    const [pendingLink, setPendingLink] = useState<GembaWrHandoff | null>(null);

    const linkToGemba = async (code: string, handoff: GembaWrHandoff) => {
        await callBackend('/api/org/quick/gemba/link-wr', {
            id: handoff.id, observationId: handoff.observationId, wrCode: code,
        });
        setLinkedGemba(handoff.id);
        setPendingLink(null);
        setLinkError('');
        try { sessionStorage.removeItem('mems.gemba.pending_wr'); } catch { /* Server record is authoritative. */ }
    };
    const choose = async (id: string) => {
        setLoadingPlace(true);
        setPlaceError('');
        try {
            const p = await callBackend<Place>('/api/org/mnt/assembly', { assemblyId: id, purpose: 'wr', remember: true });
            const handoff = pendingGembaWr(id);
            // Asset selection was already completed during the one-to-one
            // equipment/asset setup. It is never repeated here.
            if (handoff && handoff.assetTag!==p.defaultAssetTag)
                throw new Error('This Gemba observation references a different asset from the equipment link. Review the asset mapping before proceeding.');
            setPlace(p);
            setAssetTag(p.defaultAssetTag);
            // On returning from Details, show the equipment's assembly choices.
            // A fresh request opens at the remembered site instead.
            browseId.current = p.assembly ? p.path[p.path.length - 2]?.id : p.unit?.id;
            if (handoff) {
                setTitle(handoff.title.slice(0, 120));
                setDescription((handoff.description || handoff.title).slice(0, 5000));
                setPhotos(handoff.photoPath ? [{token:handoff.photoPath,url:handoff.photoUrl||''}] : []);
                setPendingLink(handoff);
                const gembaGroup=lists.sources.find(g=>/^gemba(?:\s|$)/i.test(g.label));
                const gembaSource=gembaGroup?.items.find(item=>item.code===handoff.gembaTypeCode)
                    ||gembaGroup?.items.find(item=>item.label.toLowerCase()===(handoff.gembaTypeName || '').toLowerCase());
                if(gembaSource)setSourceCode(gembaSource.code);
            }
            setStep(1);
        } catch (err) {
            setPlaceError(err instanceof Error ? err.message : 'Could not open the assembly.');
        } finally {
            setLoadingPlace(false);
        }
    };
    useEffect(() => {
        // Only explicit linked workflows (e.g. Gemba) preselect an assembly.
        // A normal new request must ask the user to select a fresh location.
        if (assemblyId) void choose(assemblyId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [assemblyId]);

    const again = () => {
        setCreated('');
        setCategoryCode('');
        setTitle('');
        setDescription('');
        setPriorityCode('');
        setSourceCode('');
        setSourceGroup('');setSourceGroupChoice('');setImpactGroup('');setImpactGroupChoice('');
        setPriorityDone(false);setImpactReview(false);
        setImpactCodes([]);
        setPhotos([]);
        setError('');
        setPlace(null);
        setAssetTag('');
        browseId.current = undefined;
        setStep(0);
    };

    const source = findIn(lists.sources, sourceCode);
    const asset = place?.assets.find((a) => a.tag === place.defaultAssetTag && a.linked);

    // All finding fields, including impacts, are required before request submission.
    const priorityOk=lists.priorities.some(p=>p.code===priorityCode);
    const problems: string[][] = [
        place && asset && assetTag===place.defaultAssetTag ? [] : ['Choose the equipment (or its assembly) with a valid linked asset.'],
        [...(title.trim().length < 3 ? ['Enter a short title (at least 3 characters).'] : []), ...(description.trim().length < 10 ? ['Describe what you found (at least 10 characters).'] : [])],
        [...(!priorityOk?['Choose the request priority.']:[]),...(!sourceCode ? ['Choose how you found the issue.'] : [])],
        !impactCodes.length ? ['Choose at least one impact.'] : [],
        [...(uploading ? ['Wait for the photos to finish uploading.'] : [])],
        [...(uploading ? ['Wait for the photos to finish uploading.'] : [])],
    ];
    const canNext = !!classification && (step === STEPS.length - 1 ? problems.every((p) => !p.length) : problems[step].length === 0);
    const sourceActive=lists.sources.find(g=>g.code===sourceGroup);
    const impactActive=lists.impacts.find(g=>g.code===impactGroup);
    const canAdvance=step===0?!loadingPlace&&pickerCanNext:step===2?(!priorityDone?priorityOk:sourceActive?sourceActive.items.some(i=>i.code===sourceCode):lists.sources.some(g=>g.code===sourceGroupChoice)):step===3?(impactReview||impactActive?impactCodes.length>0:!!impactGroupChoice||impactCodes.length>0):canNext;
    const stepLabel=step===2&&!priorityDone?'How urgent is it?':step===3&&impactReview?'Review your impacts':STEPS[step];
    const screen = useFullScreen(!created);
    const goNext=()=>{
        if(!canAdvance)return;
        if(step===0){if(!loadingPlace)pickerNext.current?.();return;}
        if(step===2&&!priorityDone){setPriorityDone(true);return;}
        if(step===2&&!sourceActive){setSourceGroup(sourceGroupChoice);return;}
        if(step===3&&impactReview){setStep(4);return;}
        if(step===3&&impactActive){setImpactReview(true);return;}
        if(step===3&&impactGroupChoice){setImpactGroup(impactGroupChoice);return;}
        if(step===3){setImpactReview(true);return;}
        if(step<STEPS.length-1)setStep(step+1);
    };
    const goBack = () => {
        if(step===2&&sourceActive){setSourceGroup('');return;}
        if(step===2&&priorityDone){setPriorityDone(false);return;}
        if(step===3&&impactReview){setImpactReview(false);return;}
        if(step===3&&impactActive){setImpactGroup('');return;}
        if (step > 0) setStep(step - 1);
        else if (!loadingPlace && !pickerBack.current?.()) setCategoryCode('');
    };
    const swipeStart = useRef<{ x: number; y: number; at: number } | null>(null);
    const startSwipe = (event: TouchEvent<HTMLDivElement>) => {
        swipeStart.current = null;
        const target = event.target;
        if (busy || uploading || event.touches.length !== 1 ||
            (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], [role="slider"]'))) return;
        const touch = event.touches[0];
        swipeStart.current = { x: touch.clientX, y: touch.clientY, at: Date.now() };
    };
    const finishSwipe = (event: TouchEvent<HTMLDivElement>) => {
        const start = swipeStart.current;
        swipeStart.current = null;
        if (!start || busy || uploading || event.touches.length || event.changedTouches.length !== 1) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
        if (Date.now() - start.at > 800 || Math.abs(dx) < 70 || Math.abs(dy) > 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        if(dx<0)goNext();else if(dx>0)goBack();
    };
    // Double tap or double click anywhere on a page = Next, through the same validated goNext. Never on the last page,
    // so a double tap can never submit the request.
    const dbl=useDoubleActivate(({card})=>{
        if(step>=STEPS.length-1||busy||uploading||loadingPlace)return;
        if(step===3&&impactActive&&!impactReview){
            // Choose this impact and go on: the second tap must never switch the card back off.
            let next=impactCodes;
            if(card&&!next.includes(card)&&next.length<MAX_IMPACTS){next=[...next,card];setImpactCodes(next);}
            if(next.length)setImpactReview(true);
            return;
        }
        goNext();
    },!busy&&!uploading&&!loadingPlace&&step<STEPS.length-1);
    const removeImpact=(code:string)=>setImpactCodes(cur=>cur.filter(c=>c!==code));
    const addMoreImpacts=()=>{setImpactReview(false);setImpactGroup('');setImpactGroupChoice('');};

    const submit = async () => {
        setBusy(true);
        setError('');
        try {
            const res = await callBackend<{ code: string }>('/api/org/mnt/wr/create', {
                classificationVersion:4,maintenanceCategoryCode:categoryCode,priorityCode,
                assemblyId: place?.assembly?.id || '',
                equipmentId: place?.assembly ? '' : place?.unit?.id || '',
                assetTag,
                title: title.trim(),
                description: description.trim(),
                sourceCode,
                impactCodes,
                photos: photos.map((p) => p.token),
                gembaId: pendingLink?.id || '', gembaObservationId: pendingLink?.observationId || '',
            });
            if (pendingLink && pendingLink.assetTag === assetTag && pendingLink.assemblyId === place?.assembly?.id) {
                try { await linkToGemba(res.code, pendingLink); }
                catch (linkErr) { setLinkError(linkErr instanceof Error ? linkErr.message : 'Could not link this request to Gemba.'); }
            }
            setCreated(res.code);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'The work request could not be submitted.');
        } finally {
            setBusy(false);
        }
    };

    if(!classification&&!created)return <div className={screen.className}>
        <div className="shrink-0 border-b border-line pb-3 flex items-center gap-2">
            <Button variant="secondary" onClick={()=>navigate(category==='MT01'?'organization_home/mnt_breakdown':category==='MT03'?'organization_home/mnt_corrective':'organization_admin/work_requests')}><ArrowLeft size={16}/> Back</Button>
            <div><p className="text-xs text-soft">New request · step 1 of {STEPS.length+1}</p><p className="font-semibold text-ink">Maintenance type</p></div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto space-y-4 py-5">
            <h2 className="text-2xl font-bold text-ink">Is this a breakdown?</h2>
            <p className="text-sm text-soft">Has the equipment stopped working, lost part of its required function, or is the fault recurring intermittently?</p>
            <div className="grid gap-3 sm:grid-cols-2">
                <button type="button" onClick={()=>setCategoryCode('MT01')} className="flex min-h-28 items-center gap-4 rounded-2xl border-2 border-red-500/60 bg-red-500/10 p-5 text-left shadow-sm active:scale-[0.98]">
                    <AlertTriangle className="h-9 w-9 shrink-0 text-red-500"/><span className="min-w-0 flex-1"><span className="block text-xl font-bold text-ink">Yes</span><span className="block text-sm text-soft">Equipment has failed or lost function.</span></span><ArrowRight className="h-5 w-5 text-red-500"/>
                </button>
                <button type="button" onClick={()=>setCategoryCode('MT03')} className="flex min-h-28 items-center gap-4 rounded-2xl border-2 border-amber-500/60 bg-amber-500/10 p-5 text-left shadow-sm active:scale-[0.98]">
                    <Wrench className="h-9 w-9 shrink-0 text-amber-500"/><span className="min-w-0 flex-1"><span className="block text-xl font-bold text-ink">No</span><span className="block text-sm text-soft">There is a defect or issue to correct.</span></span><ArrowRight className="h-5 w-5 text-amber-500"/>
                </button>
            </div>
            <p className="text-xs text-soft">The maintenance reviewer will choose the technical subcategory later.</p>
        </div></div>;
    if (created)
        return (
            <Card className='space-y-4 text-center'>
                <CheckCircle2 className='mx-auto h-14 w-14 text-emerald-400' />
                <div>
                    <p className='text-sm text-slate-400'>Work request submitted</p>
                    <p className='mt-1 font-mono text-3xl font-bold tracking-wider text-white'>{created}</p>
                    <p className='mt-2 text-sm text-slate-400'>Review is available to authorized employees, including you if your role permits.</p>
                    {linkedGemba && <p className='mt-2 text-xs text-emerald-300'>Linked to its Gemba observation.</p>}
                    {linkError && <p className='mt-2 text-xs text-amber-400'>Request submitted, but Gemba linking needs attention: {linkError}</p>}
                </div>
                <div className='grid gap-2 sm:grid-cols-2'>
                    <Button onClick={() => navigate(`organization_admin/work_requests/${created}`)}>View request</Button>
                    {linkedGemba ? (
                        <Button variant='secondary' onClick={() => navigate('organization_home/quick/gemba/' + linkedGemba)}>
                            Back to Gemba review
                        </Button>
                    ) : (
                        <Button variant='secondary' onClick={again}>Raise another</Button>
                    )}
                    {linkError && pendingLink && (
                        <Button variant='secondary' onClick={() => { void linkToGemba(created, pendingLink).catch((e: unknown) => setLinkError(e instanceof Error ? e.message : 'Link failed.')); }}>
                            Retry linking to Gemba
                        </Button>
                    )}
                </div>
            </Card>
        );

    return (
        <div className={screen.className} onFocusCapture={screen.keepInView}>
            {/* Action bar: always visible at the top */}
            <div className='sticky top-0 z-10 shrink-0 space-y-2 border-b border-line bg-page pb-2'>
                <div className='flex items-center gap-2'>
                    <Button variant='secondary' onClick={goBack} aria-label='Back one step' disabled={loadingPlace}>
                        <ArrowLeft className='h-4 w-4' /> Back
                    </Button>
                    <div className='min-w-0 flex-1'>
                        <p className='truncate text-xs text-muted' data-wr-step-count>
                            New request · step {step + 2} of {STEPS.length+1}
                        </p>
                        <p className='truncate font-semibold leading-tight text-ink'>{stepLabel}</p>
                    </div>
                    {step < STEPS.length - 1 ? (
                        <Button disabled={!canAdvance} onClick={goNext}>
                            Next
                            <ArrowRight className='h-4 w-4' />
                        </Button>
                    ) : (
                        <Button busy={busy} disabled={!canNext} onClick={submit}>
                            <Check className='h-4 w-4' />
                            Submit
                        </Button>
                    )}
                </div>
                <div className='flex gap-1' data-wr-progress>
                    <button type='button' aria-label='Maintenance type' onClick={()=>setCategoryCode('')} className='flex h-5 flex-1 items-center'><span className='h-1.5 w-full rounded-full bg-brand'/></button>
                    {STEPS.map((label, i) => (
                        <button
                            key={label}
                            type='button'
                            aria-label={label}
                            aria-current={i === step ? 'step' : undefined}
                            disabled={i > step}
                            onClick={() => setStep(i)}
                            className='flex h-5 flex-1 items-center disabled:cursor-default'
                        ><span className={`h-1.5 w-full rounded-full ${i < step ? 'bg-brand' : i === step ? 'bg-brand/60' : 'bg-line'}`}/></button>
                    ))}
                </div>
                <button type='button' className='text-sm text-left text-brand' onClick={()=>setCategoryCode('')}>{classification?.name} · Change</button>

            </div>

            {/* Step content scrolls; the page does not */}
            <div className={step===0?'flex min-h-0 flex-1 flex-col gap-2 overflow-hidden py-2':'min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain py-3'} style={{ touchAction: 'pan-y' }} onTouchStart={startSwipe} onTouchEnd={finishSwipe} onTouchCancel={() => { swipeStart.current = null; }} onPointerDown={dbl.onPointerDown} onPointerUp={dbl.onPointerUp} onClickCapture={dbl.onClickCapture} data-wr-page>
                {step === 0 && (
                    <>
                        {placeError && <Alert tone='error'>{placeError}</Alert>}
                        {loadingPlace ? <Spinner /> : <AssemblyPicker allowEquipment guided selected={place?.assembly?.id ?? place?.unit?.id} onPick={choose}
                            initialBrowseId={browseId.current} onBrowseChange={(id) => { browseId.current = id; }}
                            onBackReady={(back) => { pickerBack.current = back; }} onNextReady={registerPickerNext} />}
                    </>
                )}

                {step === 1 && (
                    <div className='mx-auto w-full max-w-xl space-y-3 px-1 py-1' data-wr-finding>
                        {place&&<LocationHighlight place={place} onChange={()=>setStep(0)}/>}
                        <div className='space-y-4 rounded-2xl border border-line bg-panel p-4 sm:p-5'>
                            <div className='flex items-center gap-3'>
                                <span className='flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand/10 text-brand'><Pencil className='h-5 w-5'/></span>
                                <div className='min-w-0'>
                                    <h2 className='text-lg font-bold leading-tight text-ink'>What is the issue?</h2>
                                    <p className='text-sm text-soft'>A short title, then what you observed.</p>
                                </div>
                            </div>
                            <Field id='wr-title' label='Short title *' required maxLength={120} minLength={3} placeholder='e.g. Oil leak at gearbox seal' hint='At least 3 characters' value={title} onChange={e=>setTitle(e.target.value)}/>
                            <TextArea id='wr-desc' label='What did you find? *' required rows={5} maxLength={2000} minLength={10} placeholder='Describe what happened, where and when.' hint='At least 10 characters' value={description} onChange={e=>setDescription(e.target.value)}/>
                            {pendingLink?.gembaTypeName&&<p className='text-sm text-soft'>From {pendingLink.gembaTypeName} · linked Gemba observation</p>}
                        </div>
                    </div>
                )}
                {step === 2 && !priorityDone && (
                    <section className='mx-auto w-full max-w-3xl space-y-3 px-1 py-2' data-wr-priority-page>
                        <div className='space-y-1 text-center'>
                            <h2 className='text-xl font-bold text-ink'>How urgent is it?</h2>
                            <p className='text-sm text-soft'>Choose the priority, then tap Next or double-tap the card.</p>
                        </div>
                        <RequestPriorityPicker page lists={lists} value={priorityCode} onChange={setPriorityCode}/>
                    </section>
                )}
                {step === 2 && priorityDone && <WrChoiceCards
                    title={sourceActive?'Choose the source':'How did you find it?'}
                    hint={sourceActive?'Select a source, then tap Next or double-tap it.':'Select a group, then tap Next or double-tap it.'}
                    group={sourceActive?.label}
                    onGroups={sourceActive?()=>setSourceGroup(''):undefined}
                    choices={sourceActive?sourceActive.items:lists.sources}
                    selected={sourceActive?[sourceCode]:[sourceGroupChoice]}
                    onSelect={code=>sourceActive?setSourceCode(code):setSourceGroupChoice(code)}
                    kind='source'/>}
                {step === 3 && impactReview && <ImpactReview lists={lists} codes={impactCodes} onRemove={removeImpact} onAddMore={addMoreImpacts}/>}
                {step === 3 && !impactReview && <WrChoiceCards
                    title={impactActive?'Choose the impacts':'What is affected?'}
                    hint={impactActive?'Select every impact that applies, then tap Next. A double-tap selects it and continues.':'Select an impact group, then tap Next or double-tap it.'}
                    group={impactActive?.label}
                    onGroups={impactActive?()=>{setImpactGroup('');setImpactGroupChoice('');}:undefined}
                    choices={impactActive?impactActive.items:lists.impacts}
                    selected={impactActive?impactCodes:[impactGroupChoice]}
                    onSelect={code=>{if(impactActive)setImpactCodes(toggleImpact(code));else setImpactGroupChoice(code);}}
                    kind='impact' count={impactCodes.length}
                    maxReached={!!impactActive&&impactCodes.length>=MAX_IMPACTS}/>}
                {step === 4 && (
                    <div className='mx-auto w-full max-w-xl space-y-3 px-1 py-1' data-wr-photos>
                        <div className='space-y-1 text-center'>
                            <h2 className='text-xl font-bold text-ink'>Add photos</h2>
                            <p className='text-sm text-soft'>Optional. Each photo is compressed on your device before it is uploaded.</p>
                        </div>
                        <div className='grid grid-cols-2 gap-3'>
                            <label className={'relative flex h-24 flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border-2 border-dashed border-brand/60 bg-brand/5 text-sm font-semibold text-brand focus-within:ring-2 focus-within:ring-brand '+(uploading?'opacity-50':'cursor-pointer active:bg-brand/10')}>
                                <Camera className='h-7 w-7' />
                                Take photo
                                <input type='file' accept='image/*' capture='environment' disabled={!!uploading} onClick={()=>armPicker('camera')} onChange={addPhotos} aria-label='Take a photo' className='absolute inset-0 h-full w-full cursor-pointer opacity-0' />
                            </label>
                            <label className={'relative flex h-24 flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border-2 border-dashed border-line bg-panel text-sm font-semibold text-ink focus-within:ring-2 focus-within:ring-brand '+(uploading?'opacity-50':'cursor-pointer active:bg-brand/10')}>
                                <ImagePlus className='h-7 w-7' />
                                From gallery
                                <input type='file' accept='image/*' multiple disabled={!!uploading} onClick={()=>armPicker('gallery')} onChange={addPhotos} aria-label='Choose photos from gallery' className='absolute inset-0 h-full w-full cursor-pointer opacity-0' />
                            </label>
                        </div>
                        <div role='status' aria-live='polite' className='rounded-xl border border-line bg-panel p-3 text-sm text-ink'>{uploading>0?<div className='flex items-center gap-2'><Spinner/><span>{photoStatus}</span></div>:<span>{photoStatus||'Select a photo to attach. Large images are compressed automatically.'}</span>}</div>
                        {pickerHint&&<Alert tone='warn'>{pickerHint}</Alert>}
                        {photoError && <Alert tone='error'>{photoError}</Alert>}
                        <div className='grid grid-cols-2 gap-2' data-no-dblnext>
                            {photos.map((p, i) => (
                                <div key={p.token} className='relative overflow-hidden rounded-2xl border border-line'>
                                    <WrPhotoImage photo={p} alt={`Photo ${i + 1}`} className='aspect-square w-full object-cover' />
                                    <button type='button' aria-label='Remove photo' onClick={() => setPhotos((cur) => cur.filter((x) => x.token !== p.token))} className='absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-black/65 text-white'>
                                        <Trash2 className='h-4 w-4' />
                                    </button>
                                </div>
                            ))}
                            {Array.from({ length: uploading }, (_, i) => (
                                <div key={`u${i}`} className='flex aspect-square items-center justify-center rounded-2xl border border-line bg-panel'>
                                    <Spinner />
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {step === 5 && place && (
                    <>
                        <ReviewBlock label='Maintenance type' onEdit={()=>setCategoryCode('')}><p className='font-semibold text-ink'>{classification?.name}</p><p className='text-xs text-soft'>Technical subcategory is assigned during review.</p></ReviewBlock>
                        <ReviewBlock label='Where' onEdit={() => setStep(0)}>
                            <FactRows rows={[['Cost center',costCenterText(placeFields(place,asset))],['Equipment',equipmentText(placeFields(place,asset))],['Assembly',assemblyText(placeFields(place,asset)),place.assembly?undefined:'No assembly selected'],['Asset',assetText(placeFields(place,asset)),asset?.className]]}/>
                        </ReviewBlock>
                        <ReviewBlock label='Finding' onEdit={() => setStep(1)}>
                            <p className='font-semibold text-ink'>{title.trim() || 'No title: one is made from the place'}</p>
                            <p className='mt-1 whitespace-pre-wrap text-sm text-soft'>{description.trim() || 'No description given.'}</p>
                        </ReviewBlock>
                        <ReviewBlock label='Priority' onEdit={()=>{setPriorityDone(false);setStep(2);}}><RequestPriorityBadge lists={lists} code={priorityCode}/></ReviewBlock>
                        <ReviewBlock label='Source' onEdit={()=>{setPriorityDone(true);setSourceGroup('');setStep(2);}}>
                            <p className='text-sm text-ink'>{source ? `${source.group} · ${source.label}` : 'Not given'}</p>
                        </ReviewBlock>
                        <ReviewBlock label={`Impact (${impactCodes.length}/${MAX_IMPACTS})`} onEdit={() => {setImpactReview(true);setStep(3);}}>
                            {!impactCodes.length && <p className='mems-warning rounded-lg px-2 py-1 text-sm'>At least one impact is required.</p>}
                            <div className='flex flex-wrap gap-1'>
                                {impactCodes.map((c) => {
                                    const i = findIn(lists.impacts, c);
                                    return <Badge key={c}>{i ? `${i.group} · ${i.label}` : c}</Badge>;
                                })}
                            </div>
                            <p className='mt-1 text-xs text-soft'>Criticality is set by the assessor.</p>
                        </ReviewBlock>
                        <ReviewBlock label={`Photos (${photos.length})`} onEdit={() => setStep(4)}>
                            {photos.length?<div className='flex gap-2 overflow-x-auto'>
                                {photos.map((p, i) => (
                                    <WrPhotoImage key={p.token} photo={p} alt={`Photo ${i + 1}`} className='h-20 w-20 shrink-0 rounded-xl object-cover' />
                                ))}
                            </div>:<p className='text-sm text-soft'>No photos added.</p>}
                        </ReviewBlock>
                        {error && <Alert tone='error'>{error}</Alert>}
                    </>
                )}
            </div>
        </div>
    );
}

function WrChoiceCards({title,hint,group,onGroups,choices,selected,onSelect,kind,count,maxReached=false}:{
    title:string;hint:string;group?:string;onGroups?:()=>void;
    choices:Array<{code:string;label:string;items?:Array<{code:string}>}>;
    selected:string[];onSelect:(code:string)=>void;kind:'source'|'impact';count?:number;maxReached?:boolean;
}){
    const cardIcon=(label:string)=>{
        if(/safety|hazard|health/i.test(label))return ShieldCheck;
        if(/quality|audit|inspect|check/i.test(label))return FileCheck;
        if(/production|operation|output/i.test(label))return Factory;
        if(/maintenance|equipment|technical/i.test(label))return Wrench;
        if(/monitor|condition|performance|downtime/i.test(label))return Activity;
        return group?(kind==='source'?Search:AlertTriangle):Layers;
    };
    return <section className='mx-auto w-full max-w-3xl space-y-3 px-1 py-2' data-wr-choice-cards={kind}>
        <div className='space-y-1 text-center'>
            <h2 className='text-xl font-bold text-ink'>{title}</h2>
            {group&&<p className='text-sm font-semibold text-brand'>{group}</p>}
            <p className='text-sm text-soft'>{hint}</p>
            {count!==undefined&&<p className='text-sm font-semibold text-ink'>{count} of {MAX_IMPACTS} impacts selected</p>}
        </div>
        <div className='grid grid-cols-2 gap-3 sm:grid-cols-3'>
            {choices.map(item=>{
                const active=selected.includes(item.code),Icon=cardIcon(item.label);
                return <button type='button' key={item.code} aria-pressed={active} data-card-code={item.code} disabled={maxReached&&!active} onClick={()=>onSelect(item.code)}
                    className={'flex min-h-28 min-w-0 flex-col items-start gap-2 rounded-2xl border-2 p-3 text-left disabled:opacity-50 '+(active?'border-brand bg-brand/10':'border-line bg-panel')}>
                    <span className='flex w-full items-center justify-between'><Icon className={'h-6 w-6 '+(active?'text-brand':'text-soft')}/>{active?<CheckCircle2 className='h-5 w-5 text-brand'/>:<span className='h-5 w-5 rounded-full border border-line'/>}</span>
                    <span className='break-words text-sm font-semibold leading-snug text-ink'>{item.label}</span>
                    {item.items&&<span className='mt-auto text-xs text-soft'>{item.items.length} choices</span>}
                </button>;
            })}
        </div>
        {!choices.length&&<Alert tone='warn'>No choices are configured for this group.</Alert>}
        {onGroups&&<div className='sticky bottom-0 border-t border-line bg-page py-2'>
            <Button variant='secondary' className='w-full' onClick={onGroups}><Layers className='h-4 w-4'/>{kind==='impact'?'Choose another impact group':'Back to source groups'}</Button>
        </div>}
    </section>;
}

function ReviewBlock({ label, onEdit, children }: { label: string; onEdit?: () => void; children: ReactNode }) {
    return (
        <Card>
            <div className='mb-1 flex items-center justify-between'>
                <p className='text-xs font-semibold uppercase tracking-wider text-slate-500'>{label}</p>
                {onEdit && <button type='button' onClick={onEdit} className='text-xs text-emerald-300'>
                    Change
                </button>}
            </div>
            {children}
        </Card>
    );
}

// ---------------------------------------------------------------------------
// Detail: review, assess, return, decline, convert; requester edit, resubmit, cancel
// ---------------------------------------------------------------------------

type Mode = '' | 'edit' | 'close' | 'review_cancel' | 'to_assess' | 'confirm_closure' | 'reject_closure' | 'assess' | 'review_assessment' | 'return_assessment' | 'return' | 'decline' | 'convert' | 'cancel';

function RequestDetail({ code, setup, area }: { code: string; setup: MntSetup; area: 'requests' | 'assessments' }) {
    const lists = setup.lists!;
    const { data, error, loading, reload } = useLoad(() => callBackend<Detail>('/api/org/mnt/wr/get', { code }), [code]);
    const [mode, setMode] = useState<Mode>('');
    const [note, setNote] = useState('');
    const [typed, setTyped] = useState('');
    const [busy, setBusy] = useState(false);
    const [actionError, setActionError] = useState('');
    const [zoom, setZoom] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [confirmationType,setConfirmationType]=useState('');
    const [reviewSubcategory,setReviewSubcategory]=useState('');
    const [classifying,setClassifying]=useState(false);
    const [confirmedOrders,setConfirmedOrders]=useState<string[]>([]);
    const [section,setSection]=useState<'request'|'assessment'|'tasks'|'summary'>(area === 'assessments' ? 'assessment' : 'request');
    const [tasksDirty,setTasksDirty]=useState(false);
    const goSection=async (next:'request'|'assessment'|'tasks'|'summary')=>{
        if(next!==section&&tasksDirty&&!(await appConfirm('You have unsaved task changes. Leave without saving them?')))return;
        setMode('');setActionError('');setSection(next);
    };
    // Phones: assessing (classification or tasks) runs full screen, above the app header and footer.
    const screen = useFullScreen(section === 'tasks' || section === 'assessment' || mode === 'assess' || classifying);

    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the work request.'}</Alert>;
    const r = data;
    const can = r.can;
    const effectiveConfirmationType=requestEngineType(r.maintenanceCategoryCode||'')||confirmationType||String(r.conversionDraft?.reviewMaintenanceType||'');
    const reviewSub=reviewSubcategory||String(r.conversionDraft?.reviewSubcategory||'')||r.maintenanceSubcategoryCode||'';

    const run = async (action: string, extra: Record<string, unknown> = {}) => {
        setBusy(true);
        setActionError('');
        try {
            const res = await callBackend<{ ok: boolean; woCode?: string; assessmentCode?: string }>('/api/org/mnt/wr/action', { code: r.code, action, note: note.trim(), confirm: typed.trim(), ...extra });
            setMode('');
            setNote('');
            setTyped('');
            if (res.assessmentCode) navigate(`organization_admin/work_assessments/${res.assessmentCode}`);
            else if (res.woCode) navigate(`organization_admin/work_orders/${res.woCode}`);
            else reload();
        } catch (err) {
            setActionError(err instanceof Error ? err.message : 'The action failed.');
        } finally {
            setBusy(false);
        }
    };

    if(classifying)return <div data-wr-classification className={screen.className+' min-h-0 min-w-0 overflow-hidden gap-2'} onFocusCapture={screen.keepInView}><div className='shrink-0 flex items-center gap-2'><Button variant='secondary' onClick={()=>setClassifying(false)}><ArrowLeft size={18}/></Button><p className='font-semibold text-ink'>{r.code} · Technical Classification</p></div><OrderAssessmentHeader wo={{...r,maintenanceTypeCode:effectiveConfirmationType}} options={r.assemblyOptions} cycle={setup.maintenanceCycle} can={can.toAssessment} testOverride={!!r.testModeOverride} conversion={{subcategory:reviewSub,maintenanceType:effectiveConfirmationType,onConfirmed:(codes)=>{setConfirmedOrders(codes);setClassifying(false);setMode('');setSection('request');reload();}}} onDone={reload} onBack={()=>setClassifying(false)}/></div>;
    if (mode === 'edit') return <EditRequest detail={r} lists={lists} onDone={() => (setMode(''), reload())} onCancel={() => setMode('')} />;
    if (mode === 'close') return <CloseAtReview detail={r} lists={lists} onDone={(woCode) => {setMode('');if(woCode)navigate(`organization_admin/work_orders/${woCode}`);else reload();}} onCancel={() => setMode('')} />;
    if (mode === 'review_cancel') return <CancelAtReview detail={r} onDone={() => (setMode(''), reload())} onCancel={() => setMode('')} />;

    const assessed = !!r.assessment.maintenanceTypeCode && !r.assessment.headerIssue;
    const today = new Date().toISOString().slice(0, 10);
    const conversionMin=setup.maintenanceCycle?.restrictedTypes.includes(r.assessment.maintenanceTypeCode)?setup.maintenanceCycle.nextStart:setup.maintenanceCycle?.today||today;
    const datesOk = !!startDate && !!endDate && startDate >= conversionMin && endDate >= startDate;
    const buttons: Array<{ key: string; label: string; icon: ReactNode; variant?: 'primary' | 'secondary' | 'danger'; onClick: () => void }> = [];
    if(can.confirmClosure)buttons.push({key:'close',label:'Close request',icon:<Check className='h-4 w-4'/>,onClick:()=>run('close_pending_request')});
    if (can.startReview) buttons.push({ key: 'start', label: 'Start review', icon: <ClipboardList className='h-4 w-4' />, onClick: () => run('start_review') });
    if (can.close) buttons.push({ key: 'close', label: r.status==='returned'?'Close returned request':Number(r.reviewProcessVersion) >= 2 ? 'Close (no assessment)' : 'Close – no planning needed', icon: <Check className='h-4 w-4' />, variant: 'secondary', onClick: () => setMode('close') });
    if (can.reviewCancel && Number(r.reviewProcessVersion)<2) buttons.push({ key: 'reviewCancel', label: 'Cancel (review)', icon: <X className='h-4 w-4' />, variant: 'danger', onClick: () => setMode('review_cancel') });
    if (can.toAssessment) buttons.push({ key: 'toAssessment', label: 'Classify & convert', icon: <ClipboardList className='h-4 w-4' />, onClick: () => setMode('to_assess') });
    if (can.assess && !can.reviewAssessment) buttons.push({ key: 'assess', label: assessed ? 'Update work assessment' : 'Start work assessment', icon: <ClipboardList className='h-4 w-4' />, variant: assessed ? 'secondary' : 'primary', onClick: () => {setSection('assessment');setMode('assess');} });
    if (can.reviewAssessment && assessed && r.assessmentTasks.length>0) buttons.push({ key: 'reviewAssessment', label: 'Approve assessment', icon: <CheckCircle2 className='h-4 w-4' />, variant: 'primary', onClick: () => {setSection('summary');setMode('review_assessment');} });
    if (can.convert) buttons.push({ key: 'convert', label: 'Convert to work order', icon: <Wrench className='h-4 w-4' />, variant: assessed ? 'primary' : 'secondary', onClick: () => setMode('convert') });
    if (can.return) buttons.push({ key: 'return', label: 'Return for information', icon: <Undo2 className='h-4 w-4' />, variant: 'secondary', onClick: () => setMode('return') });
    if (can.decline) buttons.push({ key: 'decline', label: 'Decline', icon: <X className='h-4 w-4' />, variant: 'danger', onClick: () => setMode('decline') });
    if (can.edit) buttons.push({ key: 'edit', label: 'Edit', icon: <Pencil className='h-4 w-4' />, variant: 'secondary', onClick: () => setMode('edit') });
    if (can.resubmit) buttons.push({ key: 'resubmit', label: 'Resubmit', icon: <Send className='h-4 w-4' />, onClick: () => run('resubmit') });
    if (can.cancel) buttons.push({ key: 'cancel', label: 'Cancel request', icon: <X className='h-4 w-4' />, variant: 'danger', onClick: () => setMode('cancel') });
    // Work Requests and Work Assessments are separate workspaces, with no mixed edit buttons.
    const visibleButtons = area === 'assessments'
        ? buttons.filter((b) => ['assess', 'reviewAssessment', 'convert'].includes(b.key))
        : buttons.filter((b) => !['assess', 'reviewAssessment'].includes(b.key) && !(b.key === 'convert' && !!r.assessmentCode));

    // The pinned bar keeps ONE primary action; every other permitted action sits in the More menu, so the bar stays short.
    // The same server `can` flags decide what exists; nothing here grants or removes an action.
    const primaryAction = visibleButtons.find((b) => !b.variant || b.variant === 'primary');
    const menuActions: MenuAction[] = visibleButtons.filter((b) => b !== primaryAction).map((b) => ({
        key: b.key, label: b.label, icon: b.icon, danger: b.variant === 'danger', disabled: busy && b.key !== 'edit', onClick: b.onClick,
        testOverride: !!r.testModeOverride && ['start','close','reviewCancel','toAssessment','reviewAssessment','convert','confirmClosure','rejectClosure','return','decline','assess'].includes(b.key),
    }));
    const tabs = ([
        ['request','Work Request',<ClipboardList key='r' className='h-4 w-4'/>],
        ['assessment','Work Assessment',<ClipboardList key='a' className='h-4 w-4'/>],
        ['tasks','Assessment Tasks'+(r.assessmentTasks?.length?' ('+r.assessmentTasks.length+')':''),<Wrench key='t' className='h-4 w-4'/>],
        ['summary','Summary',<CheckCircle2 key='s' className='h-4 w-4'/>],
    ] as const).filter(([key]) => area === 'assessments' ? key !== 'request' : key === 'request');
    const place = placeOf(r);

    const typedNeeded = mode === 'decline' || mode === 'convert' || mode === 'cancel';
    const noteNeeded = mode === 'return' || mode === 'decline' || mode === 'cancel' || mode === 'review_assessment' || mode === 'return_assessment' || mode === 'reject_closure';
    const minNote = mode === 'review_assessment' || mode === 'return_assessment' || mode === 'reject_closure' ? 10 : 5;

    return (
        <div className={screen.className+' min-h-0 overflow-hidden'} onFocusCapture={screen.keepInView}>
            {/* Action bar on top: back, record, status, the one primary action and the More menu. Always visible. */}
            <div className='shrink-0 border-b border-line bg-page pb-2' data-wr-action-bar>
                <div className='flex items-center gap-2'>
                    <Button variant='secondary' aria-label='Back' className='h-11 w-11 shrink-0 justify-center px-0' onClick={async () => { if(tasksDirty&&!(await appConfirm('You have unsaved task changes. Leave without saving?')))return; navigate(area === 'assessments' ? 'organization_admin/work_orders/legacy_assessments' : 'organization_admin/work_requests'); }}>
                        <ArrowLeft className='h-4 w-4' />
                    </Button>
                    <p className='shrink-0 whitespace-nowrap font-mono text-xs font-bold tracking-wider text-brandsoft sm:text-sm'>{area === 'assessments' ? r.assessmentCode || r.code : r.code}</p><span className='min-w-0 flex-1'/>
                    {area === 'assessments' && <Button variant='secondary' className='h-11 shrink-0' onClick={() => navigate(`organization_admin/work_requests/${r.code}`)}>Original request</Button>}
                    {r.woCode && r.progress?.workOrder?.canOpen && (
                        <Button variant='secondary' className='h-11 shrink-0' onClick={() => navigate(`organization_admin/work_orders/${r.woCode}`)}>
                            {r.woCode}
                        </Button>
                    )}
                    {!mode && section==='request' && primaryAction && <Button data-primary-action testOverride={r.testModeOverride && ['start','close','reviewCancel','toAssessment','reviewAssessment','convert','confirmClosure','rejectClosure','return','decline','assess'].includes(primaryAction.key)} variant='primary' busy={busy&&primaryAction.key!=='edit'} title={primaryAction.label} className='min-w-0 shrink justify-center gap-1.5 px-3 sm:px-4' onClick={primaryAction.onClick}><span aria-hidden className='shrink-0'>{primaryAction.icon}</span><span className='max-w-[9.5rem] text-center text-xs font-semibold leading-tight sm:max-w-none sm:text-sm'>{primaryAction.label}</span></Button>}
                    {!mode && section==='request' && <ActionMenu actions={menuActions}/>}
                </div>
            </div>

            <section data-wr-pinned-brief className='shrink-0 space-y-1.5 rounded-xl border border-brand/40 border-l-4 border-l-brand bg-panel p-3 shadow-sm'>
                <h2 className='line-clamp-2 break-words text-base font-bold leading-snug text-ink sm:text-lg'>{r.title}</h2>
                <div className='flex flex-wrap items-center gap-1.5'>
                    <StatusBadge tone={WR_TONE[r.status]??'muted'}>{r.statusLabel}</StatusBadge>
                    <span className='rounded-full border border-line px-2 py-0.5 text-xs font-semibold text-ink'>Priority: {r.priorityLabel||'Not set'}</span>
                    {r.criticalityCode?<span className='rounded-full px-2 py-0.5 text-xs font-semibold text-white' style={{background:critColor(r.criticalityCode,r.criticalityColor)}}>Criticality: {r.criticalityLabel}</span>:<Badge>Criticality: set at assessment</Badge>}
                    {r.criticalityOriginalLabel&&<Badge>Raised as {r.criticalityOriginalLabel}</Badge>}
                </div>
                <ClassificationLine value={r}/>
                <PlaceSummary place={place} variant='line'/>
            </section>
            {r.testModeOverride&&(!code.startsWith('ASSM_')||area==='assessments')&&<div className="shrink-0"><MntTestDeletion kind={code.startsWith('ASSM_')?'assessment':'request'} code={code} onDeleted={()=>navigate(area==='assessments'?'organization_admin/work_orders/legacy_assessments':'organization_admin/work_requests')}/></div>}
            <div className='flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'>
              {tabs.length>1&&<nav aria-label='Work request menu' className='flex shrink-0 gap-1 overflow-x-auto border-b border-line py-2'>
                {tabs.map(([key,title,icon])=><button type='button' key={key} aria-current={section===key?'page':undefined}
                  onClick={()=>goSection(key)}
                  className={'flex min-h-[44px] flex-1 shrink-0 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand '+(section===key?'bg-brand/10 text-brand ring-1 ring-brand/40':'text-muted')}>
                  {icon}<span>{title}</span></button>)}
              </nav>}
              <div className='min-h-0 min-w-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain px-1 py-3 sm:px-4'>
                {confirmedOrders.length>0&&<Card className='space-y-2'><div className='flex items-center gap-2 text-ink'><CheckCircle2 className='h-5 w-5 text-emerald-500'/><p className='font-semibold'>{confirmedOrders.length} Work Order(s) confirmed</p></div><p className='text-sm text-soft'>All proposed actions have been converted. Each order requires its own task assessment.</p>{confirmedOrders.map(c=><p key={c} className='font-mono text-sm font-semibold text-ink'>{c}</p>)}</Card>}
                {r.origin?.kind==='pm_check'&&<div className='mems-warning rounded-xl p-3 text-sm'>
                   <p className='font-semibold'>Issue observed on a PM check</p>
                   <p className='text-soft'>Raised from {r.origin.woCode}{r.origin.taskTitle?' · '+r.origin.taskTitle:''}. Confirming this request creates a sub-order of {r.parentWoCode||r.origin.woCode}.</p>
                   <Button variant='secondary' onClick={()=>navigate('organization_admin/work_orders/'+r.origin!.woCode)}>Open {r.origin.woCode}</Button>
                </div>}
                <MaintenanceResponsibility record={r}/>
                <MntApprovalProgress preview={r.approvalPreview} evidence={r.requestApproval?.flow}/>
                {r.requestApproval&&<Card className='space-y-2'><p className='font-semibold'>Work Request approval · {r.requestApproval.status}</p><p className='text-sm text-soft'>Submitted by {r.requestApproval.submittedByName||'reviewer'} · {r.requestApproval.maintenanceTypeLabel} · Dates set during assessment</p>{r.requestApproval.decisionNote&&<p className='text-sm text-soft'>{r.requestApproval.decidedByName}: {r.requestApproval.decisionNote}</p>}{can.approveRequest&&<><TextArea label='Decision notes (minimum 10 characters)' rows={3} value={note} onChange={e=>setNote(e.target.value)}/><div className='flex flex-wrap gap-2'><Button busy={busy} disabled={note.trim().length<10} onClick={()=>void run('approve_request')}>Approve and create Work Order</Button><Button variant='secondary' disabled={busy||note.trim().length<10} onClick={()=>void run('return_request_approval')}>Return for correction</Button></div></>}</Card>}
                {actionError && !mode && <MntGateHint message={actionError}/>}
                {section==='assessment' && !mode && <Card className='space-y-3'>
                   <p className='text-xs font-semibold uppercase tracking-wider text-emerald-300'>Separate stage · Work Assessment</p>
                   <h2 className='text-lg font-semibold text-white'>Technical work assessment</h2>
                   <p className='text-sm text-slate-300'>Review the original finding, identify the assembly and failure mode, assess the technical need, and add task-by-task resources and safety. The original work request stays separate from the assessment.</p>
                   <Info label='Short title' value={r.titleAuto?'Not provided':r.title}/>
                   <Info label='Finding description' value={r.description||'Not provided'}/>
                   <Info label='Source of finding' value={r.sourceLabel||'Not provided'}/>
                   <Info label='Impacts' value={r.impacts.length?r.impacts.map(i=>i.label).join('; '):'REQUIRED: add at least one impact'}/>
                   <Info label='Assembly' value={assemblyText(place)}/>
                   {r.assessment.headerIssue&&<p className='mems-warning rounded-xl p-3 text-sm'>{r.assessment.headerIssue}</p>}
                   {can.assess&&<Button testOverride={r.testModeOverride} onClick={()=>setMode('assess')}>{assessed?'Update technical assessment':'Start technical assessment'}</Button>}
                   <Button variant='secondary' onClick={()=>void goSection('tasks')}>Open assessment tasks, spares, services and safety</Button>
                 </Card>}
                 {section==='summary' && !r.assessmentReviewCurrent && !can.reviewAssessment && (r.assessmentReviewBlockers?.length||0)>0 && (
                  <div className='mems-warning space-y-2 rounded-xl p-3'>
                    <p className='font-semibold'>Why assessment approval is unavailable</p>
                    <ul className='list-disc space-y-1 pl-5 text-sm'>
                      {r.assessmentReviewBlockers?.map((reason,i)=><li key={i}>{reason}</li>)}
                    </ul>
                  </div>
                )}

                {mode === 'to_assess' && <Card className='space-y-3'>
                    <h2 className='text-lg font-semibold text-ink'>Confirm Work Request</h2>
                    <p className='text-sm text-soft'>Complete Technical Classification first, then review and confirm all proposed Work Orders together.</p>
                    {r.maintenanceCategoryCode?<ReviewSubcategory category={r.maintenanceCategoryCode} value={reviewSub} onChange={setReviewSubcategory}/>:<SelectField id='confirm-maintenance-type' label='Maintenance type *' value={confirmationType} onChange={e=>{setConfirmationType(e.target.value);}}><option value=''>Choose maintenance type</option>{lists.maintenanceTypes.map(t=><option key={t.code} value={t.code}>{t.label}</option>)}</SelectField>}
                    {!r.priorityCode&&<Alert tone='warn'>Set the Work Request priority before conversion. {can.edit&&<Button variant='secondary' onClick={()=>setMode('edit')}>Edit request priority</Button>}</Alert>}
                    <p className='rounded-xl border border-line bg-panel p-3 text-sm text-ink'>Each proposed solution will have its own scope, temporary or permanent designation and expected dates. No order is created until you confirm the final review.</p>
                    {actionError && <Alert tone='error'>{actionError}</Alert>}
                    <div className='flex gap-2'>
                        <Button testOverride={r.testModeOverride} busy={busy} disabled={!r.priorityCode||!effectiveConfirmationType||!!r.maintenanceCategoryCode&&!reviewSub} onClick={() => setClassifying(true)}>Start Technical Classification</Button>
                        <Button variant='secondary' onClick={() => setMode('')}>Back</Button>
                    </div>
                </Card>}
                {mode === 'assess' && <AssessPanel detail={r} lists={lists} onDone={() => (setMode(''), reload())} onCancel={() => setMode('')} />}

                {(mode === 'return' || mode === 'decline' || mode === 'convert' || mode === 'cancel' || mode === 'review_assessment' || mode === 'return_assessment' || mode === 'confirm_closure' || mode === 'reject_closure') && (
                    <Card className='space-y-3'>
                        <p className='font-medium text-white'>
                            {mode === 'confirm_closure' ? 'Confirm the closure made at review' : mode === 'reject_closure' ? 'Not fixed: send back to review' : mode === 'review_assessment' ? 'Approve the independently reviewed work assessment' : mode === 'return_assessment' ? 'Return assessment to the assessor for correction' : mode === 'return' ? 'Return to the requester for more information' : mode === 'decline' ? 'Decline this request' : mode === 'convert' ? 'Convert to a work order' : 'Cancel this request'}
                        </p>
                        {(mode === 'confirm_closure' || mode === 'reject_closure') && r.closure && <ClosureCard closure={r.closure} pending={r.status==='closure_pending'} />}
                        {mode === 'convert' && (
                            <p className='text-sm text-slate-300'>
                                {r.assessmentReviewCurrent
                                    ? `A work order is created with the location, asset and the approved assessment (${r.assessment.maintenanceTypeLabel}). The request is then locked. Set when the work is scheduled to start and end.`
                                    : 'An independent authorized reviewer must approve the current task assessment before conversion.'}
                            </p>
                        )}
                        {mode === 'convert' && (
                            <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
                                <Field id='wr-start' type='date' label='Start date *' min={conversionMin} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                                <Field id='wr-end' type='date' label='End date *' min={startDate || conversionMin} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                                {startDate && endDate && !datesOk && <p className='mems-warning col-span-2 rounded-lg px-2 py-1 text-xs'>The earliest permitted start is {conversionMin}. End date cannot be before start date.</p>}
                            </div>
                        )}
                        {(noteNeeded || mode === 'convert' || mode === 'confirm_closure') && (
                            <TextArea
                                id='wr-note'
                                label={mode === 'review_assessment' ? 'Technical verification and approval notes *' : mode === 'return_assessment' ? 'Required corrections *' : mode === 'reject_closure' ? 'What is still wrong? *' : mode === 'return' ? 'What information is needed? *' : mode === 'convert' || mode === 'confirm_closure' ? 'Note (optional)' : 'Reason *'}
                                rows={3}
                                maxLength={500}
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                            />
                        )}
                        {typedNeeded && <Field id='wr-confirm' label={`Type ${r.code} to confirm`} autoComplete='off' value={typed} onChange={(e) => setTyped(e.target.value)} />}
                        {actionError && <MntGateHint message={actionError} />}
                        <div className='flex gap-2'>
                            <Button
                                testOverride={r.testModeOverride && mode !== 'cancel'}
                                className='flex-1'
                                variant={mode === 'decline' || mode === 'cancel' ? 'danger' : 'primary'}
                                busy={busy}
                                disabled={(typedNeeded && typed.trim() !== r.code) || (noteNeeded && note.trim().length < minNote) || (mode === 'convert' && (!r.assessmentReviewCurrent || !datesOk))}
                                onClick={() => run(mode, mode === 'convert' ? { scheduledStart: startDate, scheduledEnd: endDate } : {})}
                            >
                                Confirm
                            </Button>
                            <Button variant='secondary' onClick={() => setMode('')}>
                                Back
                            </Button>
                        </div>
                    </Card>
                )}

                {section==='request' && !mode && <>
                  {r.status === 'returned' && r.returnNote && <Card className='space-y-1'>
                      <p className='text-xs font-semibold uppercase tracking-wider text-danger'>Information requested</p>
                      <p className='text-sm text-ink'>{r.returnNote}</p>
                  </Card>}
                  {r.status === 'declined' && r.declineReason && <Card className='space-y-1'>
                      <p className='text-xs font-semibold uppercase tracking-wider text-muted'>Declined</p>
                      <p className='text-sm text-ink'>{r.declineReason}</p>
                  </Card>}
                  {r.closure && <ClosureCard closure={r.closure} pending={r.status==='closure_pending'} />}
                  {r.closureRejections.length > 0 && r.status === 'under_review' && <Card className='space-y-1'>
                      <p className='text-xs font-semibold uppercase tracking-wider text-danger'>Closure not accepted</p>
                      <p className='text-sm text-ink'>{r.closureRejections[r.closureRejections.length - 1].reason}</p>
                      <p className='text-xs text-muted'>{r.closureRejections[r.closureRejections.length - 1].rejectedName} · {fmtDate(r.closureRejections[r.closureRejections.length - 1].rejectedAt)}</p>
                  </Card>}
                  {r.status === 'created' && <Card className='space-y-1'>
                      <p className='text-sm font-semibold text-ink'>Workflow review</p>
                      {r.reviewWorkflowConfigured ? <p className='text-xs text-soft'>Routed to {r.reviewRoleName || r.reviewRoleCode}. {r.reviewAssignedName ? 'The assigned reviewer can start review.' : 'An eligible employee can start review from their review queue.'}</p> : <Alert tone='warn'>{r.testModeOverride ? 'Test mode allows review before this workflow role is configured.' : 'Awaiting configuration of MNT.WR.REVIEW in Maintenance Workflows. Your request is saved.'}</Alert>}
                  </Card>}
                  {!!r.reviewAssignedName && !r.responsibility?.name && <p className='text-sm text-soft'>Assigned reviewer: <strong className='text-ink'>{r.reviewAssignedName}</strong></p>}
                  {!!r.assessmentCode && <Card className='space-y-2'>
                      <p className='text-xs font-semibold uppercase tracking-wide text-soft'>Independent work assessment</p>
                      <button type='button' className='min-h-11 text-left font-semibold text-brand underline' onClick={() => navigate(`organization_admin/work_assessments/${r.assessmentCode}`)}>{r.assessmentCode}</button>
                      <p className='text-xs text-soft'>This work request is final: To Be Assessed. Further technical work and approval belong to its assessment document.</p>
                  </Card>}
                  {r.status === 'cancelled' && r.reviewCancellationCategory && <Card className='space-y-1 text-sm'>
                      <strong>Review cancellation: {r.reviewCancellationCategory.replace(/_/g, ' ')}</strong>
                      {r.repeatRequestCode && <p>Repeat of {r.repeatRequestCode}</p>}
                  </Card>}
                  {can.ownRequest&&<p className='text-sm text-soft'>You raised this request. Processing actions are available only where your role and location permissions allow them.</p>}

                  <Card className='space-y-3' data-wr-finding>
                      <p className='text-xs font-semibold uppercase tracking-wider text-brandsoft'>Finding</p>
                      <p className='whitespace-pre-wrap break-words text-sm leading-relaxed text-ink'>{r.description||'No description recorded.'}</p>
                      {r.photos.length > 0 && (
                          <div className='flex gap-2 overflow-x-auto pb-1'>
                              {r.photos.map((p, i) => (
                                  <button key={p.token} type='button' disabled={!p.url} onClick={() => setZoom(p.url)} className='shrink-0' aria-label={`Open photo ${i + 1}`}>
                                      <WrPhotoImage photo={p} alt={`Photo ${i + 1}`} className='h-28 w-28 rounded-2xl object-cover' />
                                  </button>
                              ))}
                          </div>
                      )}
                  </Card>

                  <Card className='space-y-3 text-sm' data-wr-place>
                      <p className='text-xs font-semibold uppercase tracking-wider text-brandsoft'>Where and why</p>
                      <PlaceSummary place={place} extra={[['Source',r.sourceLabel ? `${r.sourceGroup} · ${r.sourceLabel}` : 'Not given']]}/>
                      <div className='border-t border-line pt-2'>
                          <p className='text-xs text-muted'>Impacts</p>
                          {!r.impacts.length && <p className='text-xs text-soft'>None given.</p>}
                          <div className='mt-1 flex flex-wrap gap-1'>
                              {r.impacts.map((i) => (
                                  <Badge key={i.code}>
                                      {i.group} · {i.label}
                                  </Badge>
                              ))}
                          </div>
                      </div>
                      <FactRows rows={[['Requested by',`${r.requestedByName} · ${fmtDate(r.requestedAt)}`]]}/>
                  </Card>

                  {(r.assessment.maintenanceTypeLabel || r.assessment.note || r.assessment.technicalEvaluation) && (
                    <Card className='space-y-2 text-sm'>
                        <p className='text-xs font-semibold uppercase tracking-wider text-brandsoft'>Assessment</p>
                        {r.assessment.technicalEvaluation && <Info label='Technical evaluation' value={r.assessment.technicalEvaluation} />}
                        {r.assessment.natureLabel && <Info label='Failure mode' value={r.assessment.natureLabel} />}
                        {r.assessment.severityCode && <Info label='Severity' value={r.criticalityLabel} />}
                        {r.assessment.solutions.length > 0 && <Info label='Solution categories' value={r.assessment.solutions.map((x) => `${x.group} · ${x.label}`).join('; ')} />}
                        {r.assessment.maintenanceTypeLabel && <Info label='Maintenance type' value={r.assessment.maintenanceTypeLabel} />}
                        {r.assessment.workTypeLabel && <Info label='Work type' value={r.assessment.workTypeLabel} />}
                        {r.assessment.priorityLabel && <Info label='Priority' value={r.assessment.priorityLabel} />}
                        {r.assessment.disciplineLabel && <Info label='Discipline' value={r.assessment.disciplineLabel} />}
                        {r.assessment.note && <Info label='Reviewer note' value={r.assessment.note} />}
                        {r.reviewerName && <Info label='Reviewer' value={r.reviewerName} />}
                    </Card>
                  )}

                  {!!r.linkedOrders?.length&&<Card className='space-y-3'><h3 className='font-semibold text-ink'>Linked Work Orders ({r.linkedOrders.length})</h3>{r.linkedOrders.map(o=><details key={o.code} className='rounded-xl border border-line p-3'><summary className='min-h-11 cursor-pointer py-2 font-semibold text-ink'>{o.code} · {o.durability||'Work Order'} · {o.statusLabel}</summary><p className='mt-2 text-sm text-ink'>{o.scope}</p><p className='text-sm text-soft'>Expected {o.expectedStart||'Not set'} → {o.expectedEnd||'Not set'} · Tasks {o.completedTasks}/{o.taskCount}</p><p className='text-sm text-soft'>Pending: {o.pendingAction} · {[o.owner,o.role].filter(Boolean).join(' · ')}</p>{o.lateDays>0&&<Alert tone='warn'>{o.lateDays} day(s) overdue</Alert>}{o.canOpen&&<Button variant='secondary' onClick={()=>navigate('organization_admin/work_orders/'+o.code)}>Open order</Button>}<HistoryCard history={o.history}/></details>)}</Card>}
                  {r.progress&&<WrProgressCard progress={r.progress} requestHistory={r.history} onRefresh={reload}/>}
                  {!r.progress&&<HistoryCard history={r.history} />}
                </>}
                {section==='tasks' && <MntTaskAssessment key={r.code} code={r.code} initial={r.assessmentTasks||[]} editable={can.assess&&!can.reviewAssessment} onSaved={reload} onDirtyChange={setTasksDirty}
                    context={{asset:assetText(place),assembly:assemblyText(place),equipment:equipmentText(place)}}/>}
                {section==='summary' && <AssessmentSummary
                    detail={r}
                    canReview={!!can.reviewAssessment&&assessed&&r.assessmentTasks.length>0}
                    busy={busy}
                    onApprove={()=>{setMode('review_assessment');setNote('');}}
                    onReturn={()=>{setMode('return_assessment');setNote('');}}
                    />}
              </div>
            </div>

            {zoom && (
                <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-3' onClick={() => setZoom('')} role='dialog' aria-label='Photo'>
                    <img src={zoom} alt='Photo' className='max-h-full max-w-full rounded-xl object-contain' />
                    <button type='button' aria-label='Close' className='absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-slate-900 text-white'>
                        <X className='h-5 w-5' />
                    </button>
                </div>
            )}
        </div>
    );
}

/** The summary is an independent, read-only snapshot of the saved assessment. */
function AssessmentSummary({detail,canReview,busy,onApprove,onReturn}:{detail:Detail;canReview:boolean;busy:boolean;onApprove:()=>void;onReturn:()=>void}){
    const tasks=detail.assessmentTasks||[];
    const spares=tasks.reduce((sum,t)=>sum+(t.spares?.length||0),0);
    const duration=tasks.reduce((sum,t)=>sum+(Number(t.hours)||0),0);
    const people=tasks.reduce((sum,t)=>sum+(Number(t.persons)||0)+(Number(t.externalResource?.persons)||0),0);
    const hazards=tasks.reduce((sum,t)=>sum+(t.risk?.filter(x=>x.hazard)?.length||0),0);
    const status=detail.assessmentReviewCurrent?'Approved':detail.assessmentReview.status==='changes_requested'?'Returned for correction':'Awaiting review';
    return <div className='min-w-0 space-y-3'>
      <div><p className='text-xs font-semibold uppercase tracking-wide text-emerald-300'>Assessment summary</p>
        <h2 className='mt-1 text-lg font-semibold text-white'>Scope and requirements</h2>
        <p className='mt-1 text-xs text-slate-400'>Saved assessment only. Reviewers can inspect details, approve or return; they cannot modify tasks.</p>
      </div>
      <div className='grid min-w-0 grid-cols-2 gap-2'>
        {([['Tasks',tasks.length],['Work hours',duration],['Spare items',spares],['People',people]] as const).map(([name,value])=>
        <div key={name} className='min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-3'>
          <strong className='block text-xl text-white'>{value}</strong>
          <span className='text-xs text-slate-400'>{name}</span>
        </div>)}
      </div>
      <Card className='space-y-2 text-sm'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <p className='font-semibold text-white'>Independent review</p>
          <Badge tone={detail.assessmentReviewCurrent?'brand':detail.assessmentReview.status==='changes_requested'?'danger':'warn'}>{status}</Badge>
        </div>
        {detail.assessmentReview.name&&<Info label='Reviewed by' value={detail.assessmentReview.name}/>}
        {detail.assessmentReview.note&&<Info label='Review notes' value={detail.assessmentReview.note}/>}
        {canReview&&<div className='grid grid-cols-1 gap-2 pt-2'>
          <Button testOverride={detail.testModeOverride} busy={busy} onClick={onApprove}>Approve assessment</Button>
          <Button testOverride={detail.testModeOverride} variant='secondary' busy={busy} onClick={onReturn}>Return for correction</Button>
        </div>}
      </Card>
      <Card className='space-y-2 text-sm'>
        <p className='font-semibold text-white'>Technical verification</p>
        <Info label='Technical evaluation' value={detail.assessment.technicalEvaluation||'Not yet written'}/>
        <Info label='Failure mode' value={detail.assessment.natureLabel||'Not yet assessed'}/>
        <Info label='Severity' value={detail.assessment.severityCode?detail.criticalityLabel:'Not yet classified'}/>
        <Info label='Solution categories' value={detail.assessment.solutions.map(x=>x.group+' · '+x.label).join('; ')||'Not yet chosen'}/>
        <Info label='Maintenance type' value={detail.assessment.maintenanceTypeLabel||'Not yet classified'}/>
        {detail.assessment.workTypeLabel&&<Info label='Work type' value={detail.assessment.workTypeLabel}/>}
        {detail.assessment.priorityLabel&&<Info label='Priority' value={detail.assessment.priorityLabel}/>}
        {detail.assessment.disciplineLabel&&<Info label='Discipline' value={detail.assessment.disciplineLabel}/>}
        <Info label='Linked asset' value={detail.assetTag+' · '+detail.assetName}/>
        <Info label='Equipment' value={detail.unitCode+' · '+detail.unitName}/>
      </Card>
      <Card className='space-y-2 text-sm'>
        <p className='font-semibold text-white'>Safety overview</p>
        {MACHINE_STATUS.map(([value,title])=><Info key={value} label={title} value={String(tasks.filter(t=>machineOf(t)===value).length)+' task(s)'}/>)}
        <Info label='Identified hazards' value={String(hazards)}/>
        <Info label='Permit selections' value={String(tasks.reduce((sum,t)=>sum+(t.permitCodes?.length||0),0))}/>
      </Card>
      <div className='space-y-2'>
        <p className='text-sm font-semibold text-white'>Saved task details</p>
        {!tasks.length&&<p className='rounded-xl border border-dashed border-slate-700 p-4 text-sm text-slate-400'>No tasks saved. The assessor must add and save tasks first.</p>}
        {tasks.map((task,i)=><details key={task.id} className='min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-3'>
          <summary className='cursor-pointer text-sm font-semibold text-white'>{i+1}. {task.title||task.description}</summary>
          <div className='mt-3 space-y-2 break-words text-xs text-slate-300'>
            <p>{task.description}</p>
            <p><strong>Duration:</strong> {task.hours} hours · <strong>Internal people:</strong> {task.persons}</p>
            <p><strong>Internal roles:</strong> {task.internalRoles?.join(', ')||'None'}</p>
            <p><strong>External:</strong> {task.externalResource?.type?task.externalResource.type+' ('+task.externalResource.persons+' people)':'None'}</p>
            <p><strong>Special tools:</strong> {task.tools||'None'}</p>
            <p><strong>Spares:</strong> {task.spares?.map(sp=>sp.qty+' × '+sp.description).join('; ')||'None'}</p>
            <p><strong>Machine status:</strong> {machineLabel(task)}</p>
            <p><strong>Skills:</strong> {task.skillCodes?.join(', ')||task.skills||'None'}</p>
            <p><strong>Services:</strong> {task.services?.map(sv=>sv.description).join('; ')||'None'}</p>
            <p><strong>Hazardous energy:</strong> {task.energySourceCodes?.join(', ')||'None selected'}</p>
            <p><strong>Permits:</strong> {task.permitCodes?.join(', ')||'None selected'}</p>
            {task.risk?.filter(x=>x.hazard).map((risk,j)=><div key={j} className='rounded-lg border border-slate-700 p-2'>
              <p className='font-semibold text-white'>{risk.hazard}</p><p>Impact: {risk.impact}</p><p>Controls: {risk.controls}</p>
              <p>Before: {risk.before||'—'} · After: {risk.after||'—'}</p>
            </div>)}
          </div>
        </details>)}
      </div>
    </div>;
}

type WrTrackedResource={label:string;status:string;reference:string};
type WrHistory={at:string;name:string;action:string;note:string};
type WrProgress={asOf:string;terminal:boolean;stage:string;owner:string;role:string;diagnostic:string;ageHours:number|null;stageHours:number|null;requestTransitions:WrHistory[];workOrder:null|{code:string;title:string;description:string;status:string;statusLabel:string;createdAt:string;updatedAt:string;expectedStart:string;expectedEnd:string;scheduledStart:string;scheduledEnd:string;expectedLateDays:number;scheduledLateDays:number;technicalEvaluation:string;natureLabel:string;maintenanceTypeLabel:string;criticalityLabel:string;priorityLabel:string;solutions:string[];tasks:{id:string;title:string;status:string;description:string;hours:number;spares:WrTrackedResource[];services:WrTrackedResource[]}[];taskCount:number;completedTasks:number;states:{label:string;hours:number;waiting:boolean}[];history:WrHistory[];transitions:WrHistory[];dateChanges:WrHistory[];canOpen:boolean}};
function WrProgressCard({progress:p,requestHistory,onRefresh}:{progress:WrProgress;requestHistory:WrHistory[];onRefresh:()=>void}){
 const w=p.workOrder,age=(n:number|null)=>n===null?'Not recorded':n<24?Math.round(n)+'h':Math.floor(n/24)+'d '+Math.round(n%24)+'h';
 const history=[...[...requestHistory,...p.requestTransitions].map(e=>({...e,action:'Request · '+e.action})),...(w?[...w.history,...w.transitions,...w.dateChanges].map(e=>({...e,action:'Work Order · '+e.action})):[])].sort((a,b)=>a.at.localeCompare(b.at));
 return <div className='space-y-3' data-request-progress>
   <Card className='space-y-3'><div className='flex items-center justify-between gap-2'><div><p className='text-xs text-soft'>Request pathway</p><h3 className='text-lg font-bold text-ink'>{p.stage||'Awaiting update'}</h3></div><Button variant='secondary' onClick={onRefresh}>Refresh</Button></div>
    <div className='grid grid-cols-2 gap-2'>{[['Request age',age(p.ageHours)],['Time in current stage',p.terminal?'Completed':age(p.stageHours)]].map(([k,v])=><div key={k} className='rounded-xl border border-line bg-page p-3'><p className='text-xs text-soft'>{k}</p><p className='font-bold text-ink'>{v}</p></div>)}</div>
    {!p.terminal&&<div className='rounded-xl border border-line bg-page p-3'><p className='text-xs text-soft'>Pending action</p><p className='font-semibold text-ink'>{p.stage}</p><p className='text-sm text-soft'>{[p.owner,p.role].filter(Boolean).join(' · ')||'Responsible employee not resolved'}</p>{p.diagnostic&&<p className='text-sm text-soft'>{p.diagnostic}</p>}</div>}
    <p className='text-xs text-soft'>As of {new Date(p.asOf).toLocaleString()}</p>
   </Card>
   {w&&<Card className='space-y-3'><div><p className='text-xs text-soft'>Linked Work Order · {w.code}</p><h3 className='text-lg font-semibold text-ink'>{w.title}</h3><p className='text-sm text-ink'>{w.statusLabel}</p></div>
    {w.canOpen&&<Button variant='secondary' onClick={()=>navigate('organization_admin/work_orders/'+w.code)}>Open Work Order</Button>}
    <div className='grid grid-cols-2 gap-2'>{[['Expected start',w.expectedStart],['Expected end',w.expectedEnd],['Scheduled start',w.scheduledStart],['Scheduled end',w.scheduledEnd]].map(([k,v])=><div key={k} className='rounded-lg border border-line p-2'><p className='text-xs text-soft'>{k}</p><p className='text-sm font-medium text-ink'>{v||'Not set'}</p></div>)}</div>
    {(w.expectedLateDays>0||w.scheduledLateDays>0)&&<Alert tone='warn'>Expected target delay: {w.expectedLateDays} day(s) · Scheduled delay: {w.scheduledLateDays} day(s)</Alert>}
    <p className='text-sm text-soft'>{w.description}</p>{w.technicalEvaluation&&<p className='text-sm text-ink'>{w.technicalEvaluation}</p>}
    <p className='text-sm text-soft'>{[w.natureLabel,w.maintenanceTypeLabel,w.criticalityLabel,w.priorityLabel,...w.solutions].filter(Boolean).join(' · ')}</p>
    <p className='font-semibold text-ink'>Tasks completed: {w.completedTasks}/{w.taskCount}</p><div className='h-2 overflow-hidden rounded-full bg-page border border-line'><div className='h-full bg-brand' style={{width:(w.taskCount?100*w.completedTasks/w.taskCount:0)+'%'}}/></div>
    {w.tasks.map(t=><details key={t.id} className='rounded-xl border border-line p-3'><summary className='cursor-pointer text-sm font-semibold text-ink'>{t.title} · {t.status}</summary><p className='mt-2 text-sm text-soft'>{t.description}</p><p className='text-xs text-soft'>Estimated duration: {t.hours}h</p>{[['Spares',t.spares],['Services',t.services]].map(([label,resources])=>(resources as WrTrackedResource[]).length>0&&<div key={String(label)} className='mt-2'><p className='text-xs font-semibold text-ink'>{String(label)}</p>{(resources as WrTrackedResource[]).map((v,i)=><p key={i} className='text-sm text-soft'>{v.label} · {v.status.replace(/_/g,' ')} {v.reference&&' · '+v.reference}</p>)}</div>)}</details>)}
    {w.states.length>0&&<details className='rounded-xl border border-line p-3'><summary className='cursor-pointer text-sm font-semibold text-ink'>Time spent at each stage</summary>{w.states.map((s,i)=><div key={i} className='flex justify-between gap-2 py-2 text-sm text-ink'><span>{s.label}</span><span>{age(s.hours)}</span></div>)}</details>}
   </Card>}
   <details className='rounded-xl border border-line p-3'><summary className='cursor-pointer font-semibold text-ink'>Full request and Work Order history ({history.length})</summary><HistoryCard history={history}/></details>
 </div>;
}

export function HistoryCard({ history }: { history: Array<{ at: string; name: string; action: string; note: string }> }) {
    return (
        <Card>
            <p className='mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500'>History</p>
            <ol className='space-y-2'>
                {[...history].reverse().map((h, i) => (
                    <li key={i} className='border-l-2 border-emerald-500/40 pl-3 text-sm'>
                        <p className='text-white'>
                            {h.action} · {h.name}
                        </p>
                        <p className='text-xs text-slate-500'>{h.at&&Number.isFinite(Date.parse(h.at))?new Date(h.at).toLocaleString():h.at}</p>
                        {h.note && <p className='text-xs text-slate-300'>{h.note}</p>}
                    </li>
                ))}
            </ol>
        </Card>
    );
}

/** The technical verification of the need and the proposed solution (the assessment header). */
function AssessPanel({ detail, lists, onDone, onCancel }: { detail: Detail; lists: MntLists; onDone: () => void; onCancel: () => void }) {
    const a = detail.assessment;
    const [evaluation, setEvaluation] = useState(a.technicalEvaluation);
    const [assemblyId, setAssemblyId] = useState(detail.assemblyId);
    const [nature, setNature] = useState(a.natureCode || detail.failureModeCode);
    const [severity, setSeverity] = useState(a.severityCode || detail.criticalityCode);
    const [solutions, setSolutions] = useState<string[]>(a.solutions.map((x) => x.code));
    const [mtype, setMtype] = useState(a.maintenanceTypeCode);
    const [note, setNote] = useState(a.note);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const missing = [
        evaluation.trim().length >= 20 ? '' : 'technical evaluation (20+ characters)',
        nature ? '' : 'failure mode',
        severity ? '' : 'severity',
        solutions.length ? '' : 'solution categories',
        mtype ? '' : 'maintenance type',
    ].filter(Boolean);
    const save = async () => {
        setBusy(true);
        setError('');
        try {
            await callBackend('/api/org/mnt/wr/action', { code: detail.code, action: 'assess', technicalEvaluation: evaluation.trim(), assemblyId, natureCode: nature, severityCode: severity, solutionCodes: solutions, maintenanceTypeCode: mtype, note: note.trim() });
            onDone();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save the assessment.');
        } finally {
            setBusy(false);
        }
    };
    return (
        <Card className='space-y-3'>
            <p className='font-medium text-white'>Work assessment</p>
            <p className='text-xs text-slate-400'>Verify the need technically and choose the solution. Add the tasks (spares, skills, people, tools, services, machine status, LOTO and permits) on the Tasks tab. A technical supervisor approves it.</p>
            <SelectField id='as-assembly' label='Assembly to assess (optional)' value={assemblyId} disabled={detail.assessmentTasks.length > 0} onChange={(e) => setAssemblyId(e.target.value)}>
                <option value=''>Equipment level — no assembly</option>
                {detail.assemblyOptions.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                {detail.assemblyId && !detail.assemblyOptions.some((a) => a.id === detail.assemblyId) && <option value={detail.assemblyId}>{detail.assemblyCode} · {detail.assemblyName}</option>}
            </SelectField>
            {detail.assessmentTasks.length > 0 && <p className='text-xs text-slate-400'>The assembly cannot change once task assessment has been saved.</p>}
            <TextArea id='as-eval' label='1. Technical evaluation of the request *' rows={4} maxLength={3000} placeholder='What was verified, the condition found and why work is needed.' value={evaluation} onChange={(e) => setEvaluation(e.target.value)} />
            {detail.failureModeCode && !a.natureCode && <p className='text-xs text-amber-300'>A failure mode was recorded earlier. Confirm or change it during this technical assessment.</p>}
            <ChoicePicker title='2. Failure mode *' required groups={lists.failureModes} selected={nature ? [nature] : []} onToggle={(c) => setNature(c === nature ? '' : c)} />
            <div>
                <p className='mb-1 text-sm text-slate-300'>3. Severity *</p>
                <div className='grid grid-cols-2 gap-2 sm:grid-cols-5'>
                    {lists.criticality.map((c) => {
                        const color = critColor(c.code, c.color, lists.criticality);
                        const on = severity === c.code;
                        return (
                            <button key={c.code} type='button' aria-pressed={on} onClick={() => setSeverity(c.code)} className={`min-h-12 rounded-xl border-2 text-sm font-semibold ${on ? 'text-white' : 'text-slate-200'}`} style={{ borderColor: color, background: on ? color : `${color}22` }}>
                                {c.label}
                            </button>
                        );
                    })}
                </div>
            </div>
            <ChoicePicker title='4. Solution categories' required multi max={5} hint='Choose a category, then tick up to 5 solutions.' groups={lists.solutions} selected={solutions} onToggle={(c) => setSolutions((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : cur.length >= 5 ? cur : [...cur, c]))} />
            <SelectField id='as-mtype' label='5. Maintenance type * (decides the GL account)' value={mtype} onChange={(e) => setMtype(e.target.value)}>
                <option value=''>Select…</option>
                {lists.maintenanceTypes.map((i) => <option key={i.code} value={i.code}>{i.label}</option>)}
            </SelectField>
            <TextArea id='as-note' label='Assessment note (optional)' rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            {missing.length > 0 && <p className='text-xs text-amber-300'>Still needed: {missing.join(', ')}.</p>}
            {error && <Alert tone='error'>{error}</Alert>}
            <div className='flex gap-2'>
                <Button testOverride={detail.testModeOverride} className='flex-1' busy={busy} disabled={missing.length > 0} onClick={save}>
                    <Check className='h-4 w-4' />
                    Save assessment
                </Button>
                <Button variant='secondary' onClick={onCancel}>
                    Back
                </Button>
            </div>
        </Card>
    );
}

export function ClosureCard({ closure, pending = false }: { closure: Closure; pending?: boolean }) {
    return (
        <Card className='space-y-2 text-sm'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
                <p className='text-xs font-semibold uppercase tracking-wider text-slate-500'>Closed at review</p>
                <Badge tone={pending?'warn':'brand'}>{pending?'Awaiting confirmation':closure.confirmedAt?'Confirmed':'Closed at review'}</Badge>
            </div>
            {closure.failureModeLabel && <Info label='Failure mode' value={[closure.failureModeGroup,closure.failureModeLabel].filter(Boolean).join(' · ')} />}
            <Info label='Failure cause' value={`${closure.causeGroup} · ${closure.causeLabel}`} />
            {closure.solutions?.length ? <Info label='Solution types' value={closure.solutions.map(s=>`${s.group} · ${s.label}`).join('; ')} /> : closure.solutionLabel && <Info label='Solution' value={`${closure.solutionGroup} · ${closure.solutionLabel}`} />}
            {closure.maintenanceTypeLabel && <Info label='Maintenance type' value={closure.maintenanceTypeLabel} />}
            {closure.dateClosed && <Info label='Date closed' value={closure.dateClosed} />}
            {closure.durationMinutes && <Info label='Actual time taken' value={`${closure.durationMinutes} minutes`} />}
            <Info label='What was done' value={closure.description} />
            <Info label='Closed by' value={closure.closedByName || 'Not separately recorded (legacy closure)'} sub={closure.closedByRole} />
            <Info label='Recorded by' value={`${closure.recordedByName || closure.name} · ${fmtDate(closure.recordedAt || closure.at)}`} />
            {closure.confirmedAt && <Info label='Confirmed by' value={`${closure.confirmedName} · ${fmtDate(closure.confirmedAt)}`} sub={closure.confirmNote} />}
        </Card>
    );
}

/** Fixed on the spot: close at review with cause, solution and maintenance type. A supervisor confirms. */
function ReviewSubcategory({category,value,onChange}:{category:string;value:string;onChange:(v:string)=>void}){
    const group=MAINTENANCE_PROGRAM_V2.find(g=>g.code===category);
    return <div className='space-y-2'><p className='font-medium text-ink'>{group?.name}</p><SelectField label='Technical subcategory *' value={value} onChange={e=>onChange(e.target.value)}><option value=''>Choose subcategory</option>{group?.subcategories.map(s=><option key={s.code} value={s.code}>{s.name}</option>)}</SelectField><p className='text-xs text-soft'>{group?.subcategories.find(s=>s.code===value)?.description||'Classify the issue after technical review.'}</p></div>;
}

function CloseAtReview({ detail, lists, onDone, onCancel }: { detail: Detail; lists: MntLists; onDone: (woCode?:string) => void; onCancel: () => void }) {
    const [cause, setCause] = useState('');
    const [failureMode, setFailureMode] = useState(detail.failureModeCode || '');
    const [solutions, setSolutions] = useState<string[]>([]);
    const [closedByUid, setClosedByUid] = useState('');
    const [employeeQuery,setEmployeeQuery] = useState('');
    const people = detail.closurePeople || [];
    const visiblePeople = people.filter(p=>p.uid===closedByUid || p.name.toLowerCase().includes(employeeQuery.trim().toLowerCase()));
    const [mtype, setMtype] = useState(requestEngineType(detail.maintenanceCategoryCode||'')||detail.assessment.maintenanceTypeCode||'');
    const [reviewSub,setReviewSub]=useState(detail.maintenanceSubcategoryCode||'');
    const [noResources,setNoResources]=useState(false);
    const [description, setDescription] = useState('');
    const [typed, setTyped] = useState('');
    const localToday = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0,10);
    const [closedDate, setClosedDate] = useState(localToday);
    const [durationMinutes, setDurationMinutes] = useState('');
    const direct = true;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const screen = useFullScreen(true);
    const missing = [!failureMode ? 'failure mode' : '', !cause ? 'failure cause' : '', !solutions.length ? 'solution type' : '', !people.some(p=>p.uid===closedByUid) ? 'closed by' : '', description.trim().length < 10 ? 'what was done (10+ characters)' : '', !closedDate || closedDate>localToday ? 'closure date' : '', !Number.isInteger(Number(durationMinutes)) || Number(durationMinutes)<=0 || Number(durationMinutes)>525600 ? 'actual time taken (minutes)' : '', !mtype?'maintenance type':'',detail.maintenanceCategoryCode&&!reviewSub?'technical subcategory':'',!noResources?'confirm no spares or services':'',...(!direct ? [typed.trim() !== detail.code ? `type ${detail.code}` : ''] : [])].filter(Boolean);
    const save = async () => {
        setBusy(true);
        setError('');
        try {
            const result=await callBackend<{woCode?:string}>('/api/org/mnt/wr/action', { code: detail.code, action: 'close_review', causeCode: cause, failureModeCode:failureMode, solutionCodes:solutions, closedByUid, closedDate, durationMinutes: Number(durationMinutes), maintenanceTypeCode:mtype,maintenanceSubcategoryCode:reviewSub,noSparesOrServices:noResources,...(!direct ? {confirm: typed.trim()} : {}), description: description.trim() });
            onDone(result.woCode);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not close the request.');
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className={screen.className} onFocusCapture={screen.keepInView}>
            <div className='flex shrink-0 items-center gap-2 border-b border-line bg-page pb-3'>
                <Button variant='secondary' aria-label='Back' onClick={onCancel}><ArrowLeft className='h-4 w-4' /></Button>
                <div className='min-w-0 flex-1'><p className='truncate font-semibold text-white'>Close {detail.code}</p><p className='truncate text-xs text-slate-400'>{direct ? 'Close request · create retrospective work order' : 'No planning · supervisor confirms, then work order opens'}</p></div>
                <Button testOverride={detail.testModeOverride} busy={busy} disabled={missing.length > 0} onClick={save}><Check className='h-4 w-4' />Close</Button>
            </div>
            <div className='min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain py-3'>
                <ChoicePicker title='Failure mode' required hint='Choose the category and specific failure mode.' groups={lists.failureModes} selected={failureMode ? [failureMode] : []} onToggle={(c) => setFailureMode(c === failureMode ? '' : c)} />
                <ChoicePicker title='Failure cause' required hint='Choose the category and specific cause.' groups={lists.rootCauses} selected={cause ? [cause] : []} onToggle={(c) => setCause(c === cause ? '' : c)} />
                <ChoicePicker title='Solution types' required multi max={5} hint='Choose a category, then the applicable solution subcategories (up to five).' groups={lists.solutions} selected={solutions} onToggle={(code)=>setSolutions(old=>old.includes(code)?old.filter(x=>x!==code):old.length<5?[...old,code]:old)} />
                <TextArea id='cl-desc' label='What was done? *' rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
                {detail.maintenanceCategoryCode?<ReviewSubcategory category={detail.maintenanceCategoryCode} value={reviewSub} onChange={setReviewSub}/>:<SelectField id='cl-mtype' label='Type of maintenance * (decides the GL account)' value={mtype} onChange={(e) => setMtype(e.target.value)}>
                    <option value=''>Select…</option>
                    {lists.maintenanceTypes.map((i) => <option key={i.code} value={i.code}>{i.label}</option>)}
                </SelectField>}
                <label className='flex min-h-11 items-start gap-3 rounded-xl border border-line p-3 text-sm'><input type='checkbox' checked={noResources} onChange={e=>setNoResources(e.target.checked)}/><span>No spare parts or external services were used. The linked Work Order reuses these completion details.</span></label>
                <div className='grid gap-3 sm:grid-cols-2'>
                    <Field id='cl-date' type='date' label='Closure date *' max={localToday} value={closedDate} onChange={(e) => setClosedDate(e.target.value)} />
                    <Field id='cl-duration' type='number' min={1} max={525600} step={1} label='Actual time taken (minutes) *' placeholder='e.g. 25' value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} />
                </div>
                <Card className='space-y-2'>
                    <Field id='cl-employee-search' label='Find employee' placeholder='Search employee name…' value={employeeQuery} onChange={e=>setEmployeeQuery(e.target.value)} />
                    <SelectField id='cl-closed-by' label='Closed by *' value={closedByUid} disabled={!people.length} onChange={e=>setClosedByUid(e.target.value)}><option value=''>Select the employee who completed the work</option>{visiblePeople.map(p=><option key={p.uid} value={p.uid}>{p.name}</option>)}</SelectField>
                    <p className='text-xs text-soft'>Only employees with maintenance execution rights (MNT.WO.execute) in the active Work Group are eligible. Select the actual person who completed the work. MEMS separately records the signed-in reviewer and timestamp.</p>
                    {!people.length?<Alert tone='warn'>{detail.closurePeopleDiagnostic||'No eligible maintenance execution employees are configured.'}</Alert>:!visiblePeople.length&&<p className='text-xs text-soft'>No matching eligible employees.</p>}
                    {people.find(p=>p.uid===closedByUid)?.role&&<p className='text-xs text-soft'>Organizational title: {people.find(p=>p.uid===closedByUid)?.role}</p>}
                </Card>
                {!direct && <Field id='cl-confirm' label={`Type ${detail.code} to confirm`} autoComplete='off' value={typed} onChange={(e) => setTyped(e.target.value)} />}
                {missing.length > 0 && <p className='text-xs text-amber-300'>Still needed: {missing.join(', ')}.</p>}
                {error && <MntGateHint message={error} />}
            </div>
        </div>
    );
}


const CANCEL_REASONS = [
    { value: 'repeat', label: 'Repeat / duplicate request' },
    { value: 'not_required', label: 'Not Required' },
    { value: 'already_resolved', label: 'Already Resolved' },
    { value: 'invalid_request', label: 'Invalid Request' },
    { value: 'other', label: 'Other' },
] as const;

function CancelAtReview({ detail, onDone, onCancel }: { detail: Detail; onDone: () => void; onCancel: () => void }) {
    const [category, setCategory] = useState('');
    const [reason, setReason] = useState('');
    const [query, setQuery] = useState('');
    const [repeatCode, setRepeatCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const lookup = useLoad(() => category === 'repeat'
        ? callBackend<{ rows: Array<{ code: string; title: string; description: string; status: string }> }>('/api/org/mnt/wr/repeat-search', { code: detail.code, query })
        : Promise.resolve({ rows: [] as Array<{ code: string; title: string; description: string; status: string }> }),
        [detail.code, category, query]);
    const missing = !category || reason.trim().length < 10 || (category === 'repeat' && !repeatCode);
    const save = async () => {
        setBusy(true); setError('');
        try {
            await callBackend('/api/org/mnt/wr/action', { code: detail.code, action: 'cancel_review', category, reason: reason.trim(), repeatRequestCode: category === 'repeat' ? repeatCode : '' });
            onDone();
        } catch (e) { setError(e instanceof Error ? e.message : 'Could not cancel this request.'); }
        finally { setBusy(false); }
    };
    return <Card className='space-y-3'>
        <h2 className='text-lg font-semibold text-ink'>Cancel at review · {detail.code}</h2>
        <p className='text-xs text-soft'>This is a final Work Request outcome. The reason and selected repeat request, if applicable, are recorded in the audit history.</p>
        <SelectField id='wr-cancel-category' label='Cancellation category *' value={category} onChange={(e) => { setCategory(e.target.value); setRepeatCode(''); }}>
            <option value=''>Choose reason</option>
            {CANCEL_REASONS.map((r) => <option value={r.value} key={r.value}>{r.label}</option>)}
        </SelectField>
        {category === 'repeat' && <>
            <Field id='wr-search-repeat' label='Find the earlier request on this equipment *' placeholder='Search number or description' value={query} onChange={(e) => {setQuery(e.target.value);setRepeatCode('');}} />
            {lookup.loading && <p className='text-xs text-soft'>Searching equipment requests…</p>}
            {lookup.error && <Alert tone='error'>{lookup.error}</Alert>}
            <div className='max-h-56 space-y-1 overflow-y-auto'>
                {(lookup.data?.rows ?? []).map((r) => <button type='button' key={r.code} aria-pressed={repeatCode === r.code} onClick={() => setRepeatCode(r.code)}
                    className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${repeatCode === r.code ? 'border-emerald-600 bg-emerald-500/10' : 'border-line bg-panel'}`}>
                    <strong>{r.code}</strong> · {r.title}
                    <p className='line-clamp-2 text-xs text-soft'>{r.description}</p>
                </button>)}
            </div>
            {repeatCode && <p className='text-sm text-emerald-700'>Repeat of: {repeatCode}</p>}
        </>}
        <TextArea id='wr-review-cancel-reason' label='Explain the cancellation *' rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        {error && <Alert tone='error'>{error}</Alert>}
        <div className='flex gap-2'>
            <Button testOverride={detail.testModeOverride} variant='danger' busy={busy} disabled={missing} onClick={save}>Cancel request</Button>
            <Button variant='secondary' onClick={onCancel}>Back</Button>
        </div>
    </Card>;
}

const PRIORITY_ICONS=[Siren,AlertOctagon,AlertTriangle,Gauge,Clock];
/** Priority cards. Each has its own colour and icon, so the urgency reads at a glance and never by colour alone. */
function RequestPriorityPicker({lists,value,onChange,page=false}:{lists:MntLists;value:string;onChange:(code:string)=>void;page?:boolean}){
    const colors=priorityColors(lists.priorities);
    return <section data-wr-priority className='space-y-2'>
        {!page&&<><p className='text-sm font-semibold text-ink'>Priority *</p><p className='text-xs text-soft'>How urgently does the issue need attention?</p></>}
        <div className={'grid gap-2 '+(page?'grid-cols-1 sm:grid-cols-2':'grid-cols-2')}>
            {lists.priorities.map((p,i)=>{
                const active=value===p.code,color=colors[i],Icon=PRIORITY_ICONS[Math.min(priorityRank(lists.priorities,p.code),PRIORITY_ICONS.length-1)];
                return <button key={p.code} type='button' aria-pressed={active} data-card-code={p.code} onClick={()=>onChange(p.code)}
                    className={'relative flex items-center gap-3 overflow-hidden rounded-2xl border-2 text-left font-semibold text-ink transition-colors '+(page?'min-h-16 p-4 text-base ':'min-h-12 p-3 text-sm ')+(active?'border-brand bg-brand/10':'border-line bg-panel active:bg-brand/5')}>
                    <span aria-hidden className='absolute inset-y-0 left-0 w-1.5' style={{background:color}}/>
                    <span aria-hidden className='ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl' style={{background:color+'26',color}}><Icon className='h-5 w-5'/></span>
                    <span className='min-w-0 flex-1 break-words'>{p.label}</span>
                    {active&&<CheckCircle2 className='h-5 w-5 shrink-0 text-brand'/>}
                </button>;
            })}
        </div>
        {!lists.priorities.length&&<Alert tone='warn'>No priorities configured.</Alert>}
    </section>;
}

function EditRequest({ detail, lists, onDone, onCancel }: { detail: Detail; lists: MntLists; onDone: () => void; onCancel: () => void }) {
    const [title, setTitle] = useState(detail.titleAuto ? '' : detail.title);
    const [description, setDescription] = useState(detail.description);
    const [priorityCode,setPriorityCode]=useState(detail.priorityCode||detail.assessment.priorityCode||'');
    const [sourceCode, setSourceCode] = useState(detail.sourceCode);
    const [impactCodes, setImpactCodes] = useState(detail.impacts.map((i) => i.code));
    const [photos,setPhotos]=useState<WrPhoto[]>(detail.photos);
    const {uploading,photoError,photoStatus,addPhotos,pickerHint,armPicker}=useWrPhotoUpload(setPhotos);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const ok = title.trim().length >= 3 && description.trim().length >= 10 && lists.priorities.some(p=>p.code===priorityCode) && !!sourceCode && impactCodes.length > 0 && impactCodes.length <= MAX_IMPACTS && !uploading;
    const screen = useFullScreen(true);

    const save = async () => {
        setBusy(true);
        setError('');
        try {
            await callBackend('/api/org/mnt/wr/action', { code: detail.code, action: 'edit', title, description, priorityCode, sourceCode, impactCodes, photos: photos.map((p) => p.token) });
            onDone();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save.');
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className={screen.className} onFocusCapture={screen.keepInView}>
            <div className='flex shrink-0 items-center gap-2 border-b border-line bg-page pb-3'>
                <Button variant='secondary' aria-label='Back' onClick={onCancel}>
                    <ArrowLeft className='h-4 w-4' />
                </Button>
                <p className='min-w-0 flex-1 truncate font-semibold text-white'>Edit {detail.code}</p>
                <Button busy={busy} disabled={!ok} onClick={save}>
                    <Check className='h-4 w-4' />
                    Save
                </Button>
            </div>
            <div className='min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain py-3'>
                {detail.returnNote && <Alert tone='info'>Requested: {detail.returnNote}</Alert>}
                <Field id='ed-title' label='Short title *' maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
                <TextArea id='ed-desc' label='What did you find? *' rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
                <RequestPriorityPicker lists={lists} value={priorityCode} onChange={setPriorityCode}/>
                <GroupPicker title='Source of the finding *' groups={lists.sources} selected={sourceCode ? [sourceCode] : []} onToggle={(c) => setSourceCode(c === sourceCode ? '' : c)} />
                <ChoicePicker title='Impact' required multi max={MAX_IMPACTS} groups={lists.impacts} selected={impactCodes} onToggle={(c) => setImpactCodes(toggleImpact(c))} />
                <div className='grid grid-cols-3 gap-2'>
                    {photos.map((p) => (
                        <div key={p.token} className='relative overflow-hidden rounded-xl border border-slate-800'>
                            <WrPhotoImage photo={p} alt='Photo' className='aspect-square w-full object-cover' />
                            <button type='button' aria-label='Remove photo' onClick={() => setPhotos((cur) => cur.filter((x) => x.token !== p.token))} className='absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full bg-slate-950/80 text-red-300'>
                                <Trash2 className='h-4 w-4' />
                            </button>
                        </div>
                    ))}
                    {(
                        <label className='relative flex aspect-square cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-brand/60 text-xs text-brand focus-within:ring-2 focus-within:ring-brand'>
                            <Camera className='h-6 w-6' />
                            Add photo
                            <input type='file' accept='image/*' capture='environment' disabled={!!uploading} aria-label='Take a photo' className='absolute inset-0 h-full w-full cursor-pointer opacity-0' onClick={()=>armPicker('camera')} onChange={addPhotos} />
                        </label>
                    )}
                </div>
                <label className='relative flex min-h-12 cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-xl border border-line bg-panel p-3 text-sm font-semibold text-ink focus-within:ring-2 focus-within:ring-brand'><ImagePlus className='h-5 w-5'/> From gallery<input type='file' accept='image/*' multiple disabled={!!uploading} aria-label='Choose photos from gallery' className='absolute inset-0 h-full w-full cursor-pointer opacity-0' onClick={()=>armPicker('gallery')} onChange={addPhotos}/></label>
                <p role='status' aria-live='polite' className='text-sm text-ink'>{photoStatus||'Choose a photo to attach.'}</p>
                {pickerHint&&<Alert tone='warn'>{pickerHint}</Alert>}
                {photoError&&<Alert tone='error'>{photoError}</Alert>}
                {error && <Alert tone='error'>{error}</Alert>}
            </div>
        </div>
    );
}

