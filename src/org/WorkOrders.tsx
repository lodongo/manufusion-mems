import MntTestDeletion from './MntTestDeletion';
import {workGroupText,responsibleText,type MaintenanceRouting} from './mntShared';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Ban, CalendarClock, Check, CheckCircle2, ClipboardCheck, Clock, Cog, HardHat, Lock, PackagePlus, Play, Plus, RotateCcw, Search, Send, ShieldCheck, Trash2, Wrench, X } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { workspaceNavigate as navigate } from '../lib/route';
import { Alert, Field, SelectField } from '../components/ui';
import MntTaskAssessment from './MntTaskAssessment';
import MntWorkOrder from './MntWorkOrder';
import { PlanningWindows, ReadinessReport } from './MntReadinessBoard';
import {WorkspaceViewPicker} from '../components/WorkspaceViewPicker';
import {Screen} from '../components/screen';
import RichTable, { type Column } from '../components/RichTable';
import { restoredTableTab } from '../lib/tableTabs';
import { Badge, Button, Card, Spinner, TextArea, useLoad } from '../admin/kit';
import { fmtDate } from '../admin/format';
import { AssemblyPicker, GroupPicker, Info, critColor, money, type MntLists, type MntSetup, type Place } from './mntShared';
import WorkRequests,{ HistoryCard, NotEnabled, useMntSetup } from './WorkRequests';

// Maintenance (MNT): work orders. Created from a converted work request or directly (breakdown, preventive),
// numbered WO + 8 digits. Lifecycle: planning -> plan ready (tasks, people, spares, services, safety assessment)
// -> released (not by the planner) -> scheduled -> in progress (time and spares booked) -> completed -> verified
// (not by anyone who worked on it) -> closed. Every activity is its own permission, checked on the server.

interface Est {
    labourHours: number;
    labour: number;
    spares: number;
    services: number;
    total: number;
}
interface Row extends MaintenanceRouting {
    code: string;
    title: string;
    status: string;
    statusLabel: string;
    workflowCode?:string;workflowStatusCode?:string;workflowSince?:string;workflowReason?:string;
    readinessPct?:number|null;readinessPhase?:string;readinessDelays?:number;
    origin: string;
    executionMode?:string;
    wrCode: string;
    parentWoCode?:string;
    rootWoCode?:string;
    assemblyCode: string;
    assemblyName: string;
    unitCode: string;
    unitName: string;
    costCenterCode: string;
    costCenterName: string;
    assetTag: string;
    assetName: string;
    assetClass: string;
    criticalityCode: string;
    criticalityLabel: string;
    criticalityColor: string;
    priorityLabel: string;
    maintenanceTypeLabel: string;
    maintenanceCategoryCode?:string;maintenanceCategoryLabel?:string;maintenanceSubcategoryCode?:string;maintenanceSubcategoryLabel?:string;
    workTypeLabel: string;
    disciplineLabel: string;
    plannerName: string;
    expectedStart?:string;
    expectedEnd?:string;
    scheduledStart: string;
    scheduledEnd: string;
    assigneeNames: string[];
    estimate: Est;
    createdByName: string;
    createdAt: string;
}
interface Task {
    id?: string;
    description: string;
    disciplineCode: string;
    disciplineLabel?: string;
    resourceTypeCode: string;
    resourceTypeLabel?: string;
    persons: number;
    hours: number;
    rate: number;
}
interface Spare {
    id?: string;
    source: string;
    catalogCode: string;
    description: string;
    qty: number;
    uom: string;
    unitCost: number;
}
interface Service {
    id?: string;
    catalogCode: string;
    description: string;
    cost: number;
}
interface WoCan {
    view: boolean;
    plan: boolean;
    safety: boolean;
    submitPlan: boolean;
    release: boolean;
    schedule: boolean;
    start: boolean;
    execute: boolean;
    verify: boolean;
    close: boolean;
    cancel: boolean;
    reopen: boolean;
    highRisk: boolean;
    isPlanner: boolean;
    didWork: boolean;
}
interface Detail extends Row {
    description: string;
    failureModeLabel: string;
    tasks: Task[];
    assessmentTasks?: Array<Task & {tools?:string;spares?:Spare[];services?:Service[];risk?:Array<{hazard:string;impact:string;controls:string;before:string;after:string}>}>;
    spares: Spare[];
    services: Service[];
    tools: string;
    executionLocationCode: string;
    executionLocationLabel: string;
    downtimeHours: number;
    targetDate: string;
    plannedByName: string;
    plannedAt: string;
    safety: { riskCode: string; riskLabel: string; hazards: string[]; permits: string[]; ppe: string[]; isolation: boolean; controls: string; assessedByName: string; assessedAt: string };
    releasedByName: string;
    releasedAt: string;
    assignees: Array<{ uid: string; name: string }>;
    supervisorName: string;
    startedAt: string;
    timeLogs: Array<{ id: string; name: string; date: string; hours: number; note: string }>;
    sparesUsed: Array<{ id: string; description: string; qty: number; uom: string; unitCost: number; name: string }>;
    completion: { findings: string; rootCauseLabel: string; solutionLabel: string; outcomeLabel: string; downtimeClassLabel: string; actualDowntimeHours: number; completedByName: string; completedAt: string };
    verification: { typeLabel: string; note: string; byName: string; at: string };
    actuals: Est;
    closeNote: string;
    cancelReason: string;
    history: Array<{ at: string; name: string; action: string; note: string }>;
    currency: string;
    can: WoCan;
}

const TONE: Record<string, 'brand' | 'muted' | 'danger' | 'warn'> = { planning: 'warn', plan_ready: 'warn', released: 'brand', scheduled: 'brand', in_progress: 'brand', completed: 'warn', verified: 'brand', closed: 'muted', cancelled: 'muted' };
const STAGES: Array<[string, string[]]> = [
    ['Plan', ['planning', 'plan_ready']],
    ['Release', ['released']],
    ['Schedule', ['scheduled']],
    ['Execute', ['in_progress']],
    ['Verify', ['completed']],
    ['Close', ['verified', 'closed']],
];

export default function WorkOrders({ id, sub, category }: { id?: string; sub?: string; category?:string }) {
    const setup = useMntSetup();
    if (setup.loading && !setup.data) return <Spinner />;
    if (setup.error || !setup.data) return <Alert tone='error'>{setup.error || 'Could not load maintenance.'}</Alert>;
    const s = setup.data;
    if (!s.enabled) return <NotEnabled />;
    if (id === 'new') return <Alert tone='info'>Confirm a Work Request to create a Work Order. Assessment is the first step inside the order.</Alert>;
    if(id==='legacy_assessments')return <div className="space-y-3"><Button variant="secondary" onClick={()=>navigate('organization_admin/work_orders')}><ArrowLeft size={16}/> Work orders</Button><WorkRequests area="assessments"/></div>;
    if (id && /^WO\d{8}(?:_[1-9]\d{0,8})?$/.test(id)) return <OrderDetail key={id+':'+(sub||'')} code={id} setup={s} taskId={sub?.startsWith('task-')?sub.slice(5):undefined}/>;
    return <OrderList key={category||'all'} setup={s} category={category} />;
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

function OrderList({ setup, category }: { setup: MntSetup;category?:string }) {
    type Tab = 'assessment' | 'planning' | 'readiness' | 'windows' | 'execution' | 'verification' | 'mine' | 'closed' | 'all';
    const [tab, setTab] = useState<Tab>(() => category?'assessment':restoredTableTab<Tab>(['assessment', 'planning', 'readiness', 'windows', 'execution', 'verification', 'mine', 'closed', 'all'], 'assessment'));
    const listTab = !!category || (tab !== 'readiness' && tab !== 'windows');
    const { data, error, loading, reload } = useLoad(() => (listTab ? callBackend<{ rows: Row[];testDeletionEnabled?:boolean;legacyAssessmentCount?:number }>('/api/org/mnt/wo/list', { view: tab, maintenanceCategoryCode:category||'' }) : Promise.resolve(null)), [tab,category]);
    const cur = setup.currency;
    const columns = useMemo<Array<Column<Row>>>(
        () => [
            { key: 'code', label: 'WO number', value: (r) => r.code, className: 'font-mono whitespace-nowrap' },
            { key: 'title', label: 'Title', value: (r) => r.title },
            {key:'workGroup',label:'Work group',value:workGroupText},
            {key:'waitingStage',label:'Current action',value:r=>r.responsibility?.stage||''},
            {key:'waitingFor',label:'Waiting for (role & name)',value:responsibleText},
            {key:'workflowCode',label:'State code',value:r=>r.workflowStatusCode||r.workflowCode||''},
            {key:'workflowSince',label:'State since',value:r=>r.workflowSince||'',render:r=>r.workflowSince?new Date(r.workflowSince).toLocaleString():'—'},
            {key:'workflowReason',label:'Current blocker',value:r=>r.workflowReason||'',hidden:true},
            {key:'readiness',label:'Readiness',type:'number',value:r=>r.readinessPct??null,render:r=>r.readinessPct==null?'—':<span className='flex items-center gap-2 whitespace-nowrap'><span className='h-1.5 w-12 overflow-hidden rounded-full bg-line'><span className='block h-full bg-brand' style={{width:`${r.readinessPct}%`}}/></span>{r.readinessPct}%{r.readinessDelays?<span className='text-red-500'> · {r.readinessDelays} late</span>:null}</span>},
            { key: 'status', label: 'Status', value: (r) => r.statusLabel, render: (r) => <Badge tone={TONE[r.status] ?? 'muted'}>{r.statusLabel}</Badge> },
            { key: 'priority', label: 'Priority', value: (r) => r.priorityLabel },
            {
                key: 'criticality',
                label: 'Criticality',
                value: (r) => r.criticalityLabel,
                render: (r) => (
                    <span className='inline-flex items-center gap-1.5 whitespace-nowrap'>
                        <span className='h-2.5 w-2.5 rounded-full' style={{ background: critColor(r.criticalityCode, r.criticalityColor) }} />
                        {r.criticalityLabel}
                    </span>
                ),
            },
            { key: 'asset', label: 'Asset', value: (r) => `${r.assetTag} ${r.assetName}` },
            { key: 'assembly', label: 'Assembly', value: (r) => `${r.assemblyCode} ${r.assemblyName}`, hidden: true },
            { key: 'unit', label: 'Equipment unit', value: (r) => `${r.unitCode} ${r.unitName}` },
            { key: 'cc', label: 'Cost center', value: (r) => `${r.costCenterCode} ${r.costCenterName}`, hidden: true },
            { key: 'mtype', label: 'Maintenance category', value: (r) => r.maintenanceCategoryLabel||r.maintenanceTypeLabel||'Unclassified' },
            {key:'msub',label:'Subcategory',value:r=>r.maintenanceSubcategoryLabel||''},
            { key: 'wtype', label: 'Work type', value: (r) => r.workTypeLabel, hidden: true },
            { key: 'disc', label: 'Discipline', value: (r) => r.disciplineLabel, hidden: true },
            { key: 'origin', label: 'From request', value: (r) => r.wrCode || 'Direct', className: 'font-mono whitespace-nowrap' },
            {key:'executionMode',label:'Work order route',value:r=>r.parentWoCode?'Break-in sub-order':r.executionMode==='request_closure'?'Completed at request review':'Assessed / planned'},
            {key:'parentWoCode',label:'Parent work order',value:r=>r.parentWoCode||''},
            {key:'rootWoCode',label:'Original work order',value:r=>r.rootWoCode||'',hidden:true},
            { key: 'planner', label: 'Planner', value: (r) => r.plannerName, hidden: true },
            {key:'expectedStart',label:'Expected start',type:'date',value:r=>r.expectedStart||'',render:r=>r.expectedStart?fmtDate(r.expectedStart):''},
            {key:'expectedEnd',label:'Expected end',type:'date',value:r=>r.expectedEnd||'',render:r=>r.expectedEnd?fmtDate(r.expectedEnd):''},
            { key: 'start', label: 'Scheduled start', type: 'date', value: (r) => r.scheduledStart, render: (r) => (r.scheduledStart ? fmtDate(r.scheduledStart) : '') },
            {key:'finish',label:'Scheduled finish',type:'date',value:r=>r.scheduledEnd,render:r=>r.scheduledEnd?fmtDate(r.scheduledEnd):''},
            { key: 'team', label: 'Assigned', value: (r) => r.assigneeNames.join(', '), hidden: true },
            { key: 'hours', label: 'Planned hours', type: 'number', value: (r) => r.estimate.labourHours, hidden: true },
            { key: 'est', label: `Estimate${cur ? ` (${cur})` : ''}`, type: 'number', value: (r) => r.estimate.total },
            { key: 'created', label: 'Created', type: 'date', value: (r) => r.createdAt, render: (r) => fmtDate(r.createdAt), hidden: true },
        ],
        [cur]
    );
    const tabs: Array<[Tab, string]> = [
        ['assessment', 'Assessment'],
        ['planning', 'Planning'],
        ['readiness', 'Readiness'],
        ['windows', 'Planning windows'],
        ['execution', 'Execution'],
        ['verification', 'Verify & close'],
        ['mine', 'Mine'],
        ['closed', 'Closed'],
        ['all', 'All'],
    ];
    return (
        <Screen title='Work orders' bodyClassName={listTab?'flex flex-col':''} toolbar={<WorkspaceViewPicker label='Work order views' value={tab} onChange={setTab} options={tabs.filter(([value])=>!category||!['readiness','windows'].includes(value)).map(([value,label])=>({value,label}))}/>} >
            {tab === 'readiness' && <ReadinessReport />}
            {tab === 'windows' && <PlanningWindows />}
            {!category&&!!data?.legacyAssessmentCount&&<Button variant="secondary" onClick={()=>navigate('organization_admin/work_orders/legacy_assessments')}>Legacy assessments ({data.legacyAssessmentCount})</Button>}
            {data?.testDeletionEnabled&&<MntTestDeletion kind="order" onDeleted={reload}/>}
            {error && <Alert tone='error'>{error}</Alert>}
            {!listTab ? null : loading && !data ? (
                <Spinner />
            ) : (
                <RichTable
                    id={`mnt.wo.${category||'all'}.${tab}`}
                    tabKey={tab}
                    title={tabs.find(([value])=>value===tab)?.[1]??'Work orders'}
                    mobileRecordFields={['code','title','status','waitingFor','asset','priority']}
                    fileName={`work_orders_${tab}`}
                    columns={columns}
                    rows={data?.rows ?? []}
                    rowKey={(r) => r.code}
                    onRowClick={(r) => navigate(`organization_admin/work_orders/${r.code}`)}
                    empty={tab==='assessment'?'No work orders awaiting assessment or assessment approval.':'No work orders here.'}
                    height='flex-1 min-h-[16rem]'

                />
            )}
        </Screen>
    );
}

// ---------------------------------------------------------------------------
// Work orders can only be generated by converting independently approved assessments.
// ---------------------------------------------------------------------------
// Detail: one screen per work order, actions on top, sections by stage
// ---------------------------------------------------------------------------

type Panel = '' | 'plan' | 'safety' | 'release' | 'schedule' | 'time' | 'spare' | 'complete' | 'verify' | 'close' | 'cancel' | 'reopen';

function OrderDetail({code,taskId}: {code:string;setup:MntSetup;taskId?:string}){return <MntWorkOrder code={code} initialTaskId={taskId}/>;}

