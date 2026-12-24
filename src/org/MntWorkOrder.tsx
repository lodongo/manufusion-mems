import { SignedCopyButton } from './SignedCopy';
import {SkillFit,CoachingPicker,coachable,TaskChecks,RiskDownload} from './MntTaskChecks';
import {riskDescriptions,riskFactors,riskRatings as values,riskScore as score} from '../shared/workOrderRisk';
import {workRolePlan} from '../shared/workOrderRoles';
import MntPmCommonPlan from './MntPmCommonPlan';
import MntResourceBooking from './MntResourceBooking';
import {ToolRequirementReview} from './MntToolCatalogue';
import {legacySteps,OrderedStepReview} from './MntOrderedSteps';
import {appConfirm} from '../components/dialogs';
import MntExpectedDates,{ExpectedDateHelp,ASSESSMENT_EXPECTED_DATE_NOTICE} from './MntExpectedDates';
import MntSelect from './MntSelect';
import MntTestDeletion from './MntTestDeletion';
import MntStatusReview,{MntCompactPoint} from './MntStatusReview';
import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { ArrowLeft, ArrowRight, Layers, ClipboardList, Eye, Ear, Hand, Wind, Utensils, Gauge, BookOpen, Search, Package, ShieldCheck, Wrench, CalendarClock, CheckCircle2, ChevronDown, Maximize2, Play, Square, Clock3 } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { workspaceNavigate as navigate } from '../lib/route';
import { Alert, SelectField, Field, TextArea } from '../components/ui';
import { Button, Card, Spinner, useLoad } from '../admin/kit';
import { WorkOrderVouchers } from './StoresIssueVouchers';
import MntTaskAssessment, { WarehouseSparePicker, CatalogPicker } from './MntTaskAssessment';
import { FulfilmentTrack, ResourceStatus, SOURCE_LABEL, serviceJustificationLabels, unitLabel, useVendors } from './mntSourcing';
import { useFullScreen,MaintenanceResponsibility,ChoicePicker,type MntLists,type MntSetup } from './mntShared';
import MntGateHint from './MntGateHint';
import MntPmFeedback,{BreakInLifecycle,PmOutcomeSummary} from './MntPmFeedback';
import MntReadiness from './MntReadiness';
import MntPmTiming from './MntPmTiming';
import MntTaskSteps from './MntTaskSteps';
import { WindowReadiness, type JumpToPlan } from './MntReadinessLinks';
import MntWoPath from './MntWoPath';
import MntGlSelector from './MntGlSelector';
import MntPostingPlan from './MntPostingPlan';
import MntSafetyBypassBanner from './MntSafetyBypass';
import { stepProgress, taskSteps } from '../shared/taskSteps';
import {pmTimeCheck,pmTimeForm,pmTimePayload,toZoneInput} from '../shared/pmTimeEntry';
import { ReadinessOverview } from './MntReadinessBoard';
import {PlaceSummary} from './MntReference';
import {EQUIPMENT_LEVEL,assemblyText,assetText,classificationText,equipmentText,locationPath,placeOf,refText} from '../shared/maintenanceReference';

export type MntData = Record<string, any>;
export const mntInput = 'mt-1 w-full rounded-xl border border-line bg-panel p-3 text-base text-ink';
export const mntApi = (body: MntData) => {
    const next = { ...body };
    if (['save_window', 'preview_window', 'window_next_slot'].includes(body.action)) {
        for (const key of ['start', 'end'])
            if (body[key] && Number.isFinite(Date.parse(body[key]))) next[key] = new Date(body[key]).toISOString();
        next.timeZone = body.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
    return callBackend<MntData>('/api/org/mnt/operations', next);
};
export function MntField({
    label,
    value,
    onChange,
    type = 'text',
    multiline = false,
}: {
    label: string;
    value: any;
    onChange: (v: string) => void;
    type?: string;
    multiline?: boolean;
}) {
    return (
        multiline
            ? <TextArea label={label} rows={3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
            : <Field label={label} type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    );
}
export function MntCheck({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
    return (
        <label className="flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
            <input type="checkbox" className="mt-1" checked={value} onChange={(e) => onChange(e.target.checked)} />
            {label}
        </label>
    );
}
export function MntDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
    return (
        <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-3"
            role="dialog"
            aria-modal="true"
            aria-label={title}
        >
            <section className="max-h-[90dvh] w-full max-w-3xl overflow-auto rounded-2xl border border-line bg-panel p-5 text-ink">
                <div className="mb-4 flex items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold">{title}</h2>
                    <button className="rounded-lg border border-line px-3 py-2" onClick={onClose} aria-label="Close dialog">
                        Close
                    </button>
                </div>
                {children}
            </section>
        </div>
    );
}
function Details({ task }: { task: MntData }) {
    return (
        <div className="space-y-4">
            <OrderedStepReview label='Tasks' values={legacySteps(task.subtasks,task.description)}/><ToolRequirementReview values={task.toolRequirements} legacyNotes={task.tools}/>
            <div className="grid gap-3 sm:grid-cols-2">
                {[
                    ['Work instructions', task.instructions],
                    ['Completion criteria', task.completionCriteria],
                    ['Required skills', task.skills],
                    [
                        'People / estimated labour',
                        `${task.persons} people · ${task.hours} hours · ${Array.isArray(task.internalRoleRequirements)?task.internalRoleRequirements.reduce((n:number,r:MntData)=>n+Number(r.persons)*Number(r.hours),0):Number(task.persons)*Number(task.hours)} labour hours`,
                    ],
                    
                    ['Safety equipment', task.safetyEquipment],
                    ['Isolation', task.isolation],
                    ['Technical documentation', task.documentation],
                    ['Dependencies', (task.dependencies || []).join(', ')],
                ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-line p-3">
                        <p className="text-xs font-semibold uppercase text-muted">{label}</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm">{value || 'None specified'}</p>
                    </div>
                ))}
            </div>
        </div>
    );
}
export function MntRiskTable({ risks, display }: { risks: MntData[]; display?:MntData }) {
    const configured:MntData[]=display?.factors||[];
    const factors=riskFactors(risks,configured);
    const describe=(v:unknown)=>riskDescriptions(v,display?.labels).map((x,i)=><p key={i} className="mb-1">{x}</p>);
    const cell='border border-line p-2 align-top',textCell=cell+' min-w-40';
    const scores=(side:string)=>factors.map(code=><th scope="col" key={side+code} className={cell}>{configured.find(f=>f.code===code)?.label||code}</th>);
    if(!risks.length)return <p className="text-sm text-soft">No risk rows recorded for this activity.</p>;
    return <div role="region" aria-label="Risk assessment scores" tabIndex={0} className="max-w-full overflow-x-auto print:overflow-visible">
      <table className="w-full border-collapse text-left text-sm print:text-[8px]">
       <thead className="bg-page">
        <tr><th rowSpan={2} className={textCell}>Risk</th><th rowSpan={2} className={textCell}>Potential injury</th>
        <th colSpan={factors.length+1} className={cell}>Pre-control scores</th>
        <th rowSpan={2} className={textCell+' min-w-64'}>Controls and precautions</th>
        <th colSpan={factors.length+1} className={cell}>Post-control scores</th>
        <th rowSpan={2} className={textCell}>Permit / responsible person</th></tr>
        <tr>{scores('before')}<th className={cell}>Initial risk</th>{scores('after')}<th className={cell}>Residual risk</th></tr>
       </thead>
       <tbody>{risks.map((r,i)=><tr key={i}>
        <td className={cell}>{describe(r.hazard)}{r.exposedPersonnel&&<p>Exposed · {r.exposedPersonnel}</p>}</td>
        <td className={cell}>{describe(r.impact)}</td>
        {factors.map(k=><td className={cell} key={'before'+k}>{values(r,'before')[k]??'—'}</td>)}
        <td className={cell}>{score(r,'before')}</td><td className={cell}>{describe(r.controls)}{describe(r.precautions)}</td>
        {factors.map(k=><td className={cell} key={'after'+k}>{values(r,'after')[k]??'—'}</td>)}
        <td className={cell}>{score(r,'after')}</td><td className={cell}>{describe(r.permit||'None')}{r.responsiblePerson}</td>
       </tr>)}</tbody>
      </table>
    </div>;
}

export function ResourceForm({
    kind,
    code,
    expectedStart,
    proposedStart,
    task,
    resource,
    previous,
    people,
    workGroup,
    item = {},
    costCenterLabel = '',
    preventive=false,
    requester='',
    skillHolders={},
    onRun,
    onClose,
}: {
    kind: string;
    code: string;
    expectedStart?:string;
    proposedStart?:number;
    task: MntData;
    resource: MntData;
    previous: MntData;
    people: MntData[];
    workGroup?: MntData | null;
    item?: MntData;
    costCenterLabel?: string;
    preventive?:boolean;
    requester?:string;
    skillHolders?:Record<string,string[]>;
    onRun: (action: string, b?: MntData) => Promise<boolean>;
    onClose: () => void;
}) {
    const [includeOutsideGroup, setIncludeOutsideGroup] = useState(false);
    const [data, setData] = useState<MntData>({
        ...(kind==='secure_spare'?{receivedBy:requester}:{}),
        personnel: !preventive&&!previous.roleTeam?.length&&workRolePlan(task,[],[],[]).direct.length?[]:previous.personnel || [],
        taskRoles: previous.taskRoles || [],
        roleTeam:previous.roleTeam||[],
        competenciesConfirmed: previous.competenciesConfirmed === true,
        coachingSkillCodes: previous.coachingSkillCodes || [],
        toolsReady: previous.toolsReady === true || task.toolboxSufficient === true,
        note: previous.note || '',
        overheadRoles: previous.overheadRoles ?? task.overheadRoles ?? [],
        materialId: '',
        warehouseId: '',
        catalogCode: resource.catalogCode || '',
        attributes: { ...resource.attributes },
        dateRequired: previous.executionDate || resource.requiredDate || resource.executionDate || expectedStart || '',
        budget:previous.expectedCost??resource.expectedCost??'',
        urgency: 'medium',
        supplierCategory: previous.sourcing?.supplierCategory || resource.supplierCategory || '',
        preferredVendorId: previous.sourcing?.preferredVendorId || '',
        shortlistedVendorIds:previous.sourcing?.shortlistedVendorIds||[],
        poId: item.orderReady?.id || '',
        lineNo: item.orderReady?.lineNo || '',
        readyAt: resource.executionDate || '',
    });
    const executionRoles=useLoad(()=>callBackend<{executionRoles?:Array<{code:string;label:string}>}>('/api/org/mnt/assessment/options',{code}),[code]);
    // Competency match is advisory: shown live while choosing people; a gap only needs to be acknowledged to save.
    const [skills,setSkills]=useState<{required:Array<{code:string;label:string;covered:boolean}>;missing:Array<{code:string;label:string}>;trainees?:{uid:string;skillCode:string;label:string;supervisorUids:string[]}[];coachingLimit?:number;pm?:boolean}|null>(null);
    const personnelKey=JSON.stringify([...(data.personnel as string[])].sort());
    useEffect(()=>{
        if(kind!=='allocate')return;
        let alive=true;
        setSkills(null);
        mntApi({action:'skill_check',code,taskId:task.id,personnel:JSON.parse(personnelKey)}).then(r=>{
            if(!alive)return;
            setSkills(r as typeof skills);
            // A changed team keeps only the coaching it can still deliver.
            const allowed=coachable(r.trainees||[]).map(t=>t.skillCode);
            setData(old=>({...old,coachingSkillCodes:(old.coachingSkillCodes||[]).filter((c:string)=>allowed.includes(c))}));
        }).catch(()=>{if(alive)setSkills(null);});
        return ()=>{alive=false;};
    },[kind,code,task.id,personnelKey]);
    // PM orders record skill findings in their own personnel verification; the acknowledgement here is for other orders.
    const skillGaps=skills?.missing||[];
    const directRows: MntData[]=Array.isArray(task.subtaskRoles)?task.subtaskRoles.flat():task.internalRoleRequirements||[];
    const roleOptions=executionRoles.data?.executionRoles||[];
    const plan=workRolePlan(task,data.overheadRoles,data.taskRoles,roleOptions);
    const byRole=kind==='allocate'&&!preventive&&plan.direct.length>0;
    const directPeople=byRole?plan.demand.filter(s=>!s.overhead).reduce((n,r)=>n+r.persons,0):Array.isArray(task.subtaskRoles)?Array.from(new Set(directRows.map(r=>r.roleCode))).reduce((n,k)=>n+Math.max(...directRows.filter(r=>r.roleCode===k).map(r=>Number(r.persons)||0)),0):Number(task.persons)||0;
    const overheadPeople=(data.overheadRoles as MntData[]).reduce((n,r)=>n+(Number(r.persons)||0),0),requiredPeople=directPeople+overheadPeople,selectedPeople=new Set(data.personnel as string[]).size;
    const isGroupMember = (id:string) => people.some(p=>p.id===id && p.inWorkGroup===true);
    const outsideSelected=(data.personnel as string[]).filter(id=>!isGroupMember(id));
    const availablePeople=people.filter(p=>p.inWorkGroup===true||includeOutsideGroup);
    // Refreshing the allocation context (or reopening the dialog) never retains the opt-in.
    useEffect(()=>{setIncludeOutsideGroup(false);},[code,task.id,people,workGroup]);
    const isService = !!resource.scope || 'acceptanceCriteria' in resource;
    const vendors = useVendors(kind === 'service_sourcing' ? code : '', data.supplierCategory, resource.categoryCode || '', resource.subcategoryCode || '');
    const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
    const needsWarehouse = kind === 'secure_spare' && !previous.warehouseId && !resource.warehouseId;
    useEffect(() => {
        if (!needsWarehouse) return;
        callBackend<{ warehouses: Array<{ id: string; name: string }> }>('/api/org/mnt/warehouse-spares/search', { mode: 'warehouses' })
            .then((r) => setWarehouses(r.warehouses || []))
            .catch(() => setWarehouses([]));
    }, [needsWarehouse]);
    const [spec, setSpec] = useState<MntData | null>(null),
        [error, setError] = useState(''),
        [busy, setBusy] = useState(false);
    const patch = (k: string, v: any) => setData((old) => ({ ...old, [k]: v }));
    const pickSpec = async (item: MntData) => {
        patch('catalogCode', item.code);
        try {
            const r = await mntApi({ action: 'catalog_spec', code, kind: 'materials', catalogCode: item.code });
            setSpec(r.spec);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not load catalogue specification.');
        }
    };
    const changeTeam=(roleTeam:MntData[],taskRoles=data.taskRoles,overheadRoles=data.overheadRoles)=>{
        setData(old=>({...old,roleTeam,taskRoles,overheadRoles,personnel:roleTeam.flatMap(r=>r.personnel).filter(Boolean),competenciesConfirmed:false,skillGapsAcknowledged:false}));
    };
    const teamFor=(key:string):string[]=>data.roleTeam.find((x:MntData)=>x.key===key)?.personnel||[];
    const setMember=(key:string,index:number,id:string)=>{
        const personnel=[...teamFor(key)];personnel[index]=id;
        changeTeam([...data.roleTeam.filter((x:MntData)=>x.key!==key),{key,personnel}]);
    };
    const setRole=(key:string,roleCode:string)=>{
        const changes=plan.direct.map(r=>({key:r.key,roleCode:r.key===key?roleCode:r.roleCode}));
        const next=workRolePlan(task,data.overheadRoles,changes,roleOptions);
        changeTeam(next.demand.map(s=>({key:s.key,personnel:teamFor(s.key).slice(0,s.persons)})),changes);
    };
    const updateOverhead=(value:MntData[])=>{
        if(!byRole)return patch('overheadRoles',value);
        const next=workRolePlan(task,value,data.taskRoles,roleOptions);
        changeTeam(next.demand.map(s=>({key:s.key,personnel:teamFor(s.key).slice(0,s.persons)})),data.taskRoles,value);
    };
    const submit = async () => {
        if(byRole&&plan.direct.some(r=>!r.valid))return setError('Select a current role for each task.');
        if(byRole&&plan.demand.some(s=>Array.from({length:s.persons},(_,i)=>teamFor(s.key)[i]).some(id=>!people.some(p=>p.id===id&&p.positions?.includes(s.roleCode)))))return setError('Choose an eligible employee for every role.');
        setError('');
        if (kind === 'service_sourcing' && !data.supplierCategory) return setError('Choose the supplier category.');
        if (kind === 'service_sourcing' && !data.preferredVendorId && (String(data.suggestedVendor || '').trim().length < 3 || String(data.onboardingReason || '').trim().length < (vendors.vendors.length ? 20 : 10)))
            return setError('Give the suggested supplier and the reason for onboarding.');
        if(kind==='allocate'&&selectedPeople<requiredPeople)return setError(`Select ${requiredPeople-selectedPeople} more employee(s): ${selectedPeople}/${requiredPeople} selected (${directPeople} direct + ${overheadPeople} overhead). Remove unnecessary overhead roles if applicable.`);
        if (kind === 'allocate' && outsideSelected.length && !includeOutsideGroup) return setError('Enable outside-work-group selection to keep the selected outside employees, or remove them.');
        if (kind === 'allocate' && skillGaps.length && data.skillGapsAcknowledged !== true) return setError('Acknowledge the competency gap, or choose other employees.');
        if (kind === 'secure_spare' && needsWarehouse && !data.warehouseId) return setError('Choose the warehouse.');
        if (kind === 'procure' && (!data.glCode || !data.dateRequired)) return setError('Enter the GL account and the date required.');
        if ((kind === 'procure' || (kind === 'secure_spare' && data.glCode)) && data.postingVerified !== true) return setError('Verify the cost center and GL account of this purchase.');
        setBusy(true);
        if (await onRun(kind, { taskId: task.id, resourceId: resource.id, ...data, ...(kind==='allocate'?{includeOutsideGroup}: {}) })) onClose();
        setBusy(false);
    };
    return (
        <div className="space-y-4">
            {kind === 'allocate' && (
                <>
                    <p className="text-sm text-soft">
                        Personnel required: {directPeople} direct + {overheadPeople} overhead = {requiredPeople}. Selected: {selectedPeople}/{requiredPeople}.
                    </p>
                    {byRole&&<section className="space-y-3 rounded-xl border border-line p-3">
                      <h3 className="font-semibold">{task.title} · Task roles</h3>
                      <p className="text-xs text-soft">Change a role here before choosing names. The original assessment is preserved.</p>
                      {!previous.roleTeam?.length&&previous.personnel?.length>0&&<p className="text-xs text-soft">Previous allocation · {previous.personnel.map((id:string)=>people.find(p=>p.id===id)?.name||id).join(', ')}. Match names to roles below.</p>}
                      {executionRoles.error&&<Button variant="secondary" onClick={executionRoles.reload}>Retry loading roles</Button>}
                      {plan.direct.map(r=><div className="space-y-1" key={r.key}>
                        <p className="text-sm">{r.index>=0?(r.index+1)+'. ':''}{r.task}</p>
                        <p className="text-xs text-soft">Assessed · {r.assessedLabel} × {r.persons}</p>
                        <MntSelect label="Planned role" value={r.roleCode} onChange={e=>setRole(r.key,e.target.value)}>
                         {!r.valid&&<option value={r.roleCode} disabled>{executionRoles.loading?'Loading roles…':'Choose an active role'}</option>}
                         {roleOptions.map(p=><option key={p.code} value={p.code}>{p.label}</option>)}
                        </MntSelect></div>)}
                    </section>}
                    <section className="rounded-xl border border-line p-3 space-y-3"><h3 className="font-semibold">Additional overhead resources</h3><p className="text-xs text-soft">Planning only. Add supporting roles and time independently of assessed subtasks.</p>{(data.overheadRoles as MntData[]).map((r,i)=><div key={r.roleCode} className="rounded-lg border border-line p-3 space-y-2"><b>{r.roleLabel||r.roleCode}</b><div className="flex flex-wrap gap-3 items-end"><div><span className="block text-xs text-soft">People</span><div className="flex items-center gap-2"><button type="button" aria-label="Decrease overhead headcount" disabled={r.persons<=1} className="min-h-11 min-w-11 rounded-lg border border-line disabled:opacity-40" onClick={()=>updateOverhead(data.overheadRoles.map((x:MntData,j:number)=>j===i?{...x,persons:Math.max(1,x.persons-1)}:x))}>&lt;</button><b>{r.persons}</b><button type="button" aria-label="Increase overhead headcount" disabled={r.persons>=50} className="min-h-11 min-w-11 rounded-lg border border-line disabled:opacity-40" onClick={()=>updateOverhead(data.overheadRoles.map((x:MntData,j:number)=>j===i?{...x,persons:Math.min(50,x.persons+1)}:x))}>&gt;</button></div></div><Field label='Hours per person' disabled={!!task.pmActivityMode||!!task.pmCommonResourcePlan} type="number" min=".25" max="2000" step=".25" value={task.pmActivityMode||task.pmCommonResourcePlan?task.hours:r.hours} onChange={e=>updateOverhead(data.overheadRoles.map((x:MntData,j:number)=>j===i?{...x,hours:Number(e.target.value)}:x))}/></div><div className="flex items-center justify-between text-sm"><span>{(Number(r.persons)*Number(r.hours)).toFixed(1)} person-hours</span><button type="button" className="min-h-11 text-rose-400" onClick={()=>updateOverhead(data.overheadRoles.filter((_:MntData,j:number)=>j!==i))}>Remove</button></div></div>)}<SelectField id="mnt-overhead-role" label="Add overhead role" value="" onChange={e=>{const role=executionRoles.data?.executionRoles?.find(r=>r.code===e.target.value);if(role)updateOverhead([...data.overheadRoles,{roleCode:role.code,roleLabel:role.label,persons:1,hours:1}]);}}><option value="">Choose work group role</option>{executionRoles.data?.executionRoles?.filter(r=>!data.overheadRoles.some((x:MntData)=>x.roleCode===r.code)).map(r=><option key={r.code} value={r.code}>{r.label}</option>)}</SelectField></section>
                    <div className="rounded-xl border border-line p-3">
                        <p className="font-semibold">{workGroup ? workGroup.code+' · '+workGroup.name : 'No work group configured for this cost center'}</p>
                        <p className="mt-1 text-xs text-soft">{people.filter(p=>p.inWorkGroup===true).length} eligible work group members. Outside-group selection is off by default.</p>
                        <div className="mt-3"><MntCheck label="Include employees outside the work group" value={includeOutsideGroup} onChange={setIncludeOutsideGroup}/></div>
                        {!includeOutsideGroup&&outsideSelected.length>0&&<Alert tone="warn">Previously selected outside-group employees are retained for review only. To save them, explicitly enable outside-group selection again, or remove them below.</Alert>}
                        {byRole?<div className="space-y-3 pt-2">
                         {plan.demand.map(s=><div key={s.key} className="space-y-2">
                          <p className="text-xs text-soft">{s.overhead?'Overhead':plan.direct.filter(r=>r.roleCode===s.roleCode).map(r=>r.index<0?'Activity':'Task '+(r.index+1)).join(' · ')}</p>
                          {Array.from({length:s.persons},(_,i)=>{
                           const id=teamFor(s.key)[i]||'';
                           const choices=availablePeople.filter(p=>p.positions?.includes(s.roleCode)&&(p.id===id||!data.personnel.includes(p.id)));
                           return <MntSelect key={i} label={s.roleLabel+(s.persons>1?' · '+(i+1):'')} value={id} onChange={e=>setMember(s.key,i,e.target.value)}>
                             <option value="">{choices.length?'Choose employee':'No eligible employee for this role'}</option>
                             {id&&!choices.some(p=>p.id===id)&&<option value={id} disabled>Review previous assignment</option>}
                             {choices.map(p=><option key={p.id} value={p.id}>{p.name}{p.inWorkGroup?'':' · Outside group'}</option>)}
                           </MntSelect>;
                          })}
                         </div>)}
                         <MntResourceRecommendations initialStart={proposedStart} code={code} taskId={task.id} hours={Number(task.hours)||1} outside={includeOutsideGroup} existing={data.personnel}
                           eligibleIds={availablePeople.filter(p=>plan.demand.some(s=>p.positions?.includes(s.roleCode)&&teamFor(s.key).filter(Boolean).length<s.persons)).map(p=>p.id)}
                           onPick={id=>{const slot=plan.demand.find(s=>people.some(p=>p.id===id&&p.positions?.includes(s.roleCode))&&teamFor(s.key).filter(Boolean).length<s.persons);
                            if(slot&&!data.personnel.includes(id))setMember(slot.key,Array.from({length:slot.persons},(_,i)=>i).find(i=>!teamFor(slot.key)[i])!,id);}}/>
                        </div>:<>
                        <MntResourceRecommendations initialStart={proposedStart} code={code} taskId={task.id} hours={Number(task.hours)||1} outside={includeOutsideGroup} existing={data.personnel} onPick={id=>patch('personnel',[...new Set([...data.personnel,id])])} onPickTeam={ids=>patch('personnel',ids)} onVerification={v=>setData(old=>({...old,pmProposedStart:v.start,pmPersonnelVerified:v.verified,pmWarningsAcknowledged:v.acknowledged}))}/>
                        <p className={'mt-3 text-sm font-semibold '+(selectedPeople<requiredPeople?'text-amber-600':'text-green-600')}>{selectedPeople}/{requiredPeople} selected{selectedPeople<requiredPeople?' · Add '+(requiredPeople-selectedPeople)+' more':''}</p>
                        <div className="mt-3 space-y-2">{(data.personnel as string[]).map(id=>{const p=people.find(x=>x.id===id);return <div key={id} className="flex items-center justify-between gap-2 rounded-lg border border-line p-2 text-sm"><span>{p?.name||id}{!isGroupMember(id)?' · Outside group':''}</span><button type="button" className="min-h-10 px-2 text-rose-400" onClick={()=>patch('personnel',(data.personnel as string[]).filter(x=>x!==id))}>Remove</button></div>;})}</div>
                        <div className="mt-3"><SelectField id="mnt-allocate-person" label="Add execution personnel" value="" disabled={!availablePeople.some(p=>!data.personnel.includes(p.id))} onChange={e=>{if(e.target.value&&!data.personnel.includes(e.target.value))patch('personnel',[...data.personnel,e.target.value]);}}>
                            <option value="">Choose employee</option>
                            <optgroup label="Work group team">{availablePeople.filter(p=>p.inWorkGroup===true&&!data.personnel.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name}{p.genericTitles?.length?' · '+p.genericTitles.join(', '):''}</option>)}</optgroup>
                            {includeOutsideGroup&&<optgroup label="Outside work group">{availablePeople.filter(p=>p.inWorkGroup!==true&&!data.personnel.includes(p.id)).map(p=><option key={p.id} value={p.id}>{p.name} · Outside group</option>)}</optgroup>}
                        </SelectField></div>
                        </>}
                    </div>
                    {skills&&skills.required.length>0&&(
                        <section className="space-y-2 rounded-xl border border-line p-3" aria-label="Competency match">
                            <p className="text-sm font-semibold">Competency match <span className="font-normal text-soft">(advisory)</span></p>
                            <SkillFit skills={skills} people={people} ids={data.personnel}/>
                            {skillGaps.length>0&&<>
                                <Alert tone="warn">The plan and audit history will record the skills not held by this team.</Alert>
                                <MntCheck label="I accept the competency gap and will arrange the supervision or support the work needs." value={!!data.skillGapsAcknowledged} onChange={(v)=>patch('skillGapsAcknowledged',v)}/>
                            </>}
                            <CoachingPicker skills={skills} people={people} holders={skillHolders} value={data.coachingSkillCodes} onChange={v=>patch('coachingSkillCodes',v)}/>
                        </section>
                    )}
                    <MntCheck
                        label={skillGaps.length?'I confirm the allocated personnel for this task, with the competency gap noted above.':'I confirm the allocated personnel and reviewed any coaching selected.'}
                        value={!!data.competenciesConfirmed}
                        onChange={(v) => patch('competenciesConfirmed', v)}
                    />
                    {(task.assessmentSetup?.equipment===undefined||task.toolboxSufficient===true)&&<MntCheck
                        label="Assigned toolbox / legacy tool availability confirmed (where applicable)."
                        value={!!data.toolsReady}
                        onChange={(v) => patch('toolsReady', v)}
                    />}
                </>
            )}
            {kind === 'match_spare' && (
                <>
                    <p>Review technical equivalence before matching this requirement.</p>
                    <WarehouseSparePicker
                        onSelect={(item) =>
                            setData((old) => ({
                                ...old,
                                materialId: item.materialId,
                                warehouseId: item.warehouseId,
                                selectedName: item.name,
                            }))
                        }
                    />
                    {data.selectedName && <p className="rounded-lg border border-line p-3">{data.selectedName}</p>}
                </>
            )}
            {kind === 'candidate' && (
                <>
                    <p className="text-sm text-soft">
                        Submit this assessed spare as a material-creation candidate. Procurement / Materials Master will complete the technical specification and create a draft through the existing approval workflow. You do not need permission to create materials.
                    </p>
                    <CatalogPicker kind="materials" onSelect={pickSpec} />
                    <Button variant="secondary" onClick={() => pickSpec({ code: data.catalogCode })} disabled={!data.catalogCode}>
                        Load required specification attributes
                    </Button>
                    <MntField label='Planner review and missing technical details' value={data.note} onChange={(v)=>patch('note',v)} multiline />
                    {!data.catalogCode&&<p className='text-xs text-amber-500'>Description-only spare: submit now for specification by the Materials Master maintainer, or select a catalogue item above.</p>}
                    {spec && (
                        <>
                            <h3 className="font-semibold">{spec.name}</h3>
                            {spec.attributes?.map((a: MntData) => (
                                <MntField
                                    key={a.code}
                                    label={a.name + (a.required ? ' *' : '') + (a.unit ? ' (' + a.unit + ')' : '')}
                                    value={data.attributes[a.code]}
                                    onChange={(v) => patch('attributes', { ...data.attributes, [a.code]: v })}
                                />
                            ))}
                        </>
                    )}
                </>
            )}
            {(kind === 'procure' || kind === 'secure_spare') && (
                <>
                    <p className="text-sm text-soft">
                        {kind === 'secure_spare'
                            ? 'Usable stock is reserved first. Only the shortage is covered: by an open replenishment when one already covers it, otherwise by a purchase requirement that follows manager approval and the chart of authority.'
                            : isService
                              ? 'The requirement carries the scope, acceptance criteria, supplier category and preferred vendor into the standard approval and procurement process.'
                              : 'Only the shortage is requested. An open replenishment that covers it is linked instead of buying twice.'}
                    </p>
                    {needsWarehouse && (
                        <div className="block text-sm text-soft"><MntSelect label="Receive/issue warehouse" value={data.warehouseId} onChange={e=>setData({...data,warehouseId:e.target.value,glCode:'',postingVerified:false})}>
                                <option value="">Choose warehouse</option>
                                {warehouses.map((w) => (
                                    <option key={w.id} value={w.id}>{w.name}</option>
                                ))}
                            </MntSelect></div>
                    )}
                    {expectedStart&&<p className="text-xs text-soft">Original resource availability target: {expectedStart}. A later delivery date does not change this target.</p>}<MntField label={isService?'Planned execution date':'Date required'} type="date" value={data.dateRequired} onChange={(v) => patch('dateRequired', v)} />
                    {kind==='secure_spare'&&<>
                     <MntSelect label="Stores slip · Collecting employee" value={data.receivedBy} onChange={e=>patch('receivedBy',e.target.value)}>
                      {requester&&!people.some(p=>p.id===requester)&&<option value={requester}>Me · requesting planner</option>}
                      {people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
                     </MntSelect>
                     <p className="text-xs text-soft">The issue slip covers reserved stock only. Stores confirms handover after release.</p>
                    </>}
                    {kind==='secure_spare'&&item.shortage>0&&item.available>=item.shortage&&<p className="rounded-xl border border-line p-3 text-sm">Stock covers the remaining {item.shortage}. No purchase GL is needed.</p>}
                    {(!needsWarehouse||data.warehouseId)&&<MntGlSelector key={data.warehouseId} code={code} purchase
                      label={kind==='secure_spare'?'Choose GL for a shortage purchase':'Choose purchase GL account'}
                      warehouseId={isService?'':data.warehouseId||previous.warehouseId||resource.warehouseId} taskId={task.id} spareId={resource.id}
                      value={data.glCode||''} onChange={v=>setData(old=>({...old,glCode:v,postingVerified:false}))}/>}
                    {(kind==='procure'||data.glCode)&&<MntCheck label={'I confirm GL '+(data.glCode||'—')+' for '+(isService?costCenterLabel||'this work order':'the receiving warehouse '+(data.warehouseId||previous.warehouseId||resource.warehouseId||''))+'.'} value={!!data.postingVerified} onChange={v=>patch('postingVerified',v)}/>}
                    <div className="block text-sm text-soft"><MntSelect label="Urgency" value={data.urgency} onChange={(e) => patch('urgency', e.target.value)}>
                            <option value="low">Low</option>
                            <option value="medium">Medium</option>
                            <option value="high">High</option>
                        </MntSelect></div>
                    <MntField label={isService?'Estimated service cost (optional)':'Indicative budget (optional)'} type="number" value={data.budget} onChange={(v) => patch('budget', v)} />
                </>
            )}
            {kind === 'service_sourcing' && (
                <>
                    <p className="text-sm text-soft">
                        Choose the supplier category, then an approved vendor qualified for this service. For OEM and OCM, vendors representing the equipment make are listed. If none is suitable, request supplier onboarding.
                    </p>
                    <div className="block text-sm text-soft"><MntSelect label="Supplier category" value={data.supplierCategory} onChange={(e) => setData((o) => ({ ...o, supplierCategory: e.target.value, preferredVendorId: '', shortlistedVendorIds:[] }))}>
                            <option value="">Choose</option>
                            {vendors.categories.map((c) => (
                                <option key={c.code} value={c.code}>{c.label}</option>
                            ))}
                        </MntSelect></div>
                    {vendors.error && <Alert tone="error">{vendors.error}</Alert>}
                    {data.supplierCategory && !vendors.loading && (
                        <fieldset className="space-y-2">
                            <legend className="text-sm text-soft">Approved vendors ({vendors.vendors.length})</legend>
                            {vendors.vendors.map((v) => (
                                <label key={v.id} className="flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
                                    <input type="radio" name="vendor" className="mt-1" checked={data.preferredVendorId === v.id} onChange={() => setData(old=>({...old,preferredVendorId:v.id,shortlistedVendorIds:(old.shortlistedVendorIds||[]).filter((id:string)=>id!==v.id).slice(0,2)}))} />
                                    <span className="min-w-0">
                                        <span className="block truncate font-medium">{v.name}</span>
                                        <span className="block truncate text-xs text-muted">{[v.id, v.manufacturerMatch ? 'Represents ' + (vendors.make.manufacturer || vendors.make.brand) : '', v.brands.join(', ')].filter(Boolean).join(' · ')}</span>
                                    </span>
                                </label>
                            ))}
                            <label className="flex items-start gap-3 rounded-xl border border-dashed border-line p-3 text-sm">
                                <input type="radio" name="vendor" className="mt-1" checked={data.preferredVendorId === ''} onChange={() => setData(old=>({...old,preferredVendorId:'',shortlistedVendorIds:[]}))} />
                                <span>No suitable approved vendor — request supplier onboarding</span>
                            </label>
                            {vendors.others.length > 0 && <p className="text-xs text-muted">{vendors.others.length} other vendor(s) of this category do not represent the equipment make.</p>}
                        </fieldset>
                    )}
                    {data.preferredVendorId&&vendors.vendors.some(v=>v.id===data.preferredVendorId)&&<fieldset className="space-y-2 rounded-xl border border-line p-3"><legend className="text-sm text-soft">Alternate qualified vendors (optional, up to two)</legend>{vendors.vendors.filter(v=>v.id!==data.preferredVendorId).map(v=><label key={v.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={data.shortlistedVendorIds.includes(v.id)} disabled={!data.shortlistedVendorIds.includes(v.id)&&data.shortlistedVendorIds.length>=2} onChange={e=>patch('shortlistedVendorIds',e.target.checked?[...data.shortlistedVendorIds,v.id]:data.shortlistedVendorIds.filter((id:string)=>id!==v.id))}/>{v.name}</label>)}<p className="text-xs text-soft">The shortlist includes the preferred vendor. Final purchase decisions remain in Procurement.</p></fieldset>}
                    {data.supplierCategory && data.preferredVendorId === '' && (
                        <div className="space-y-3 rounded-xl border border-line p-3">
                            <MntField label="Suggested supplier name" value={data.suggestedVendor} onChange={(v) => patch('suggestedVendor', v)} />
                            <MntField label="Contact (optional)" value={data.suggestedContact} onChange={(v) => patch('suggestedContact', v)} />
                            <MntField
                                label={vendors.vendors.length ? 'Why none of the approved vendors is suitable (20+ characters)' : 'Why this supplier is needed (10+ characters)'}
                                value={data.onboardingReason}
                                onChange={(v) => patch('onboardingReason', v)}
                                multiline
                            />
                            <p className="text-xs text-muted">Procurement registers and approves the supplier. No purchase order can go to an unapproved vendor.</p>
                        </div>
                    )}
                </>
            )}
            {kind === 'secure_service' && (
                <>
                    {item.orderReady && <p className="rounded-lg bg-page p-3 text-sm">Order {item.orderReady.number} line {item.orderReady.lineNo} was raised from this task requirement.</p>}
                    <MntField label="Approved purchase order number" value={data.poId} onChange={(v) => patch('poId', v)} />
                    <MntField label="Purchase order line number" type="number" value={data.lineNo} onChange={(v) => patch('lineNo', v)} />
                    <MntField label="Service ready on" type="date" value={data.readyAt} onChange={(v) => patch('readyAt', v)} />
                </>
            )}
            {!['allocate', 'candidate', 'procure', 'secure_spare', 'service_sourcing'].includes(kind) && (
                <MntField
                    label="Review notes"
                    value={data.note}
                    onChange={(v) => patch('note', v)}
                    multiline
                />
            )}
            {error && <Alert tone="error">{error}</Alert>}
            <Button busy={busy} onClick={submit}>
                {kind === 'candidate'
                    ? 'Submit material creation candidate'
                    : kind === 'procure'
                      ? 'Submit purchase requirement'
                      : kind === 'secure_spare'
                        ? 'Secure spare and create issue slip'
                        : kind === 'service_sourcing'
                          ? data.preferredVendorId
                              ? 'Confirm supplier'
                              : 'Request supplier onboarding'
                          : 'Save task resource plan'}
            </Button>
        </div>
    );
}

function FeedbackForm({ task, execution, wo, onSubmit }: { task: MntData; execution: MntData; wo:MntData; onSubmit: (d: MntData) => void }) {
    const [reportNames,setReportNames]=useState<MntData>(wo.serviceReports?.[task.id]||{}),[uploadError,setUploadError]=useState(''),[uploading,setUploading]=useState(false);
    const upload=async(serviceId:string,file:File)=>{setUploading(true);setUploadError('');try{if(file.size>1500000)throw Error('PDF report must be at most 1.5 MB.');const data=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(file);});await mntApi({code:wo.code,action:'upload_service_report',taskId:task.id,serviceId,data,filename:file.name});setReportNames(old=>({...old,[serviceId]:{filename:file.name}}));}catch(e){setUploadError(e instanceof Error?e.message:'Upload failed');}finally{setUploading(false);}};
    const retrospective=wo.executionMode==='request_closure';
    const setup=useLoad(()=>retrospective?Promise.resolve(null):callBackend<MntSetup>('/api/org/mnt/setup',{}),[retrospective]);
    const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
    const [f, setF] = useState<MntData>({ ...(retrospective?{workPerformed:execution.reportedWork,actualHours:Number(execution.actualMinutes)/60}:{closureFieldsVersion:1,failureModeCode:wo.failureModeCode||wo.natureCode||'',causeCode:wo.causeCode||'',solutionCodes:(wo.solutions||[]).map((s:MntData)=>s.code),dateClosed:today,durationMinutes:wo.source==='preventive_maintenance'&&execution.pmTiming?.actualMinutes?String(execution.pmTiming.actualMinutes):''}),services: (task.services || []).map((s: MntData) => ({ id: s.id, accepted: false })) });
    const patch = (k: string, v: any) => setF((old) => ({ ...old, [k]: v }));
    return (
        <div className="space-y-3">
            <p className="text-sm text-soft">
                {retrospective?'Verify the details already recorded on the Work Request.':'Record the work done and actual time. Add further detail only when useful.'}
            </p>
            {retrospective?<div className="space-y-2 rounded-xl border border-line p-3 text-sm">
                <p className="font-semibold">Work Request completion details</p>
                {[
                    ['Failure mode',wo.directCompletion?.failureModeLabel],
                    ['Failure cause',wo.directCompletion?.causeLabel],
                    ['Solution types',(wo.directCompletion?.solutions||[]).map((s:MntData)=>[s.group,s.label].filter(Boolean).join(' · ')).join('; ')],
                    ['What was done?',execution.reportedWork],
                    ['Type of maintenance',wo.maintenanceTypeLabel],
                    ['Closure date',execution.performedDate],
                    ['Actual time taken (minutes)',execution.actualMinutes],
                    ['Closed by',wo.directCompletion?.executor?.name],
                ].map(([label,value])=><p key={label}><span className="font-semibold">{label}: </span>{value||'—'}</p>)}
            </div>:<>{setup.data?.lists?<><ChoicePicker title="Failure mode" required groups={setup.data.lists.failureModes} selected={f.failureModeCode?[f.failureModeCode]:[]} onToggle={v=>patch('failureModeCode',f.failureModeCode===v?'':v)}/>
                <ChoicePicker title="Failure cause" required groups={setup.data.lists.rootCauses} selected={f.causeCode?[f.causeCode]:[]} onToggle={v=>patch('causeCode',f.causeCode===v?'':v)}/>
                <ChoicePicker title="Solution types" required multi max={5} groups={setup.data.lists.solutions} selected={f.solutionCodes} onToggle={v=>patch('solutionCodes',f.solutionCodes.includes(v)?f.solutionCodes.filter((x:string)=>x!==v):f.solutionCodes.length<5?[...f.solutionCodes,v]:f.solutionCodes)}/></>:<p className="text-sm text-soft">{setup.error||'Loading maintenance closure classifications…'}</p>}
                {wo.source==='preventive_maintenance'&&<><MntSelect label="PM execution outcome" value={f.pmOutcome||'completed'} onChange={e=>patch('pmOutcome',e.target.value)}><option value="completed">Completed as required</option><option value="partial">Partially executed — no full PM credit</option></MntSelect>{f.pmOutcome==='partial'&&<><MntCheck label="Physical work has stopped safely" value={!!f.pmStopConfirmed} onChange={v=>patch('pmStopConfirmed',v)}/><MntField label="Outstanding work and reason *" value={f.followUp} multiline onChange={v=>patch('followUp',v)}/></>}</>}
                <MntField label="What was done? *" value={f.workPerformed} multiline onChange={v=>patch('workPerformed',v)}/>
                <p className="text-sm"><span className="font-semibold">Type of maintenance: </span>{task.maintenanceTypeLabel||wo.maintenanceTypeLabel||'—'}</p>
                <MntField label="Closure date *" type="date" value={f.dateClosed} onChange={v=>patch('dateClosed',v)}/>
                {wo.source==='preventive_maintenance'&&execution.pmTiming?.actualMinutes?<div className="rounded-xl border border-line bg-page p-3 text-sm"><p className="text-soft">Confirmed actual duration</p><p className="font-semibold">{execution.pmTiming.actualMinutes} min · {execution.pmTiming.mode==='duration'?'Entered duration':'Confirmed timestamp'}</p></div>:<MntField label="Actual time taken (minutes) *" type="number" value={f.durationMinutes} onChange={v=>patch('durationMinutes',v)}/>}
                <p className="text-sm"><span className="font-semibold">Closed by: </span>Signed-in employee (recorded automatically)</p>
                <details className="rounded-xl border border-line p-3"><summary className="cursor-pointer text-sm font-medium">Additional technical details (optional)</summary>
                    {([['findings','Technical findings'],['results','Actual work results'],['measurements','Measurements'],['evidence','Execution evidence / reference']] as const).map(([k,l])=><MntField key={k} label={l} value={f[k]} multiline onChange={v=>patch(k,v)}/>)}
                    <MntField label="Outstanding work / follow-up (if any)" value={f.followUp} multiline onChange={v=>patch('followUp',v)}/>
                    <div className="block text-sm"><MntSelect label="Execution quality (optional)" value={f.qualityOutcome||'not_assessed'} onChange={e=>patch('qualityOutcome',e.target.value)}><option value="not_assessed">Not assessed</option><option value="first_pass">Accepted first pass</option><option value="rework_completed">Rework completed</option><option value="follow_up">Follow-up required</option></MntSelect></div>
                    {['rework_completed','follow_up'].includes(f.qualityOutcome)&&<MntField label="Rework / follow-up description" value={f.qualityNote} multiline onChange={v=>patch('qualityNote',v)}/>}
                </details>
            </>}
            {retrospective?<><MntCheck label="I confirm no spare parts or external services were used." value={!!f.noSparesOrServicesConfirmed} onChange={v=>patch('noSparesOrServicesConfirmed',v)}/></>:null}
            {(task.services || []).map((s: MntData, i: number) => (
                <fieldset key={s.id} className="space-y-3 rounded-xl border border-line p-3">
                    <legend className="font-semibold">Service execution: {s.description}</legend>
                    {[
                        ['provider', 'Service provider'],
                        ['scopeDelivered', 'Actual scope delivered'],
                        ['results', 'Technical results'],
                        ['acceptance', 'Acceptance findings'],
                        ['outstandingIssues', 'Outstanding service issues'],
                    ].map(([key, label]) => (
                        <MntField
                            key={key}
                            label={label}
                            value={f.services[i][key]}
                            onChange={(v) =>
                                patch(
                                    'services',
                                    f.services.map((x: MntData, j: number) => (j === i ? { ...x, [key]: v } : x)),
                                )
                            }
                        />
                    ))}
                    <MntField
                        label="Service completed on"
                        type="datetime-local"
                        value={f.services[i].completedAt}
                        onChange={(v) =>
                            patch(
                                'services',
                                f.services.map((x: MntData, j: number) => (j === i ? { ...x, completedAt: v } : x)),
                            )
                        }
                    />
                    <label className="block text-sm font-semibold">Service report (PDF) *<input className={mntInput} type="file" accept="application/pdf,.pdf" disabled={uploading} onChange={e=>{const file=e.target.files?.[0];if(file)void upload(s.id,file);}}/></label>
                    {reportNames[s.id]&&<p className="text-sm text-brand">{reportNames[s.id].filename} · attached</p>}
                    {uploadError&&<Alert tone="error">{uploadError}</Alert>}
                    <MntCheck
                        label="Service delivered and technically accepted."
                        value={!!f.services[i].accepted}
                        onChange={(v) =>
                            patch(
                                'services',
                                f.services.map((x: MntData, j: number) => (j === i ? { ...x, accepted: v } : x)),
                            )
                        }
                    />
                </fieldset>
            ))}
            <Button disabled={uploading||(task.services||[]).some((s:MntData)=>!reportNames[s.id])||(retrospective?!f.noSparesOrServicesConfirmed:!setup.data?.lists||!f.failureModeCode||!f.causeCode||!f.solutionCodes.length||!f.dateClosed||!String(f.workPerformed||'').trim()||!Number.isInteger(Number(f.durationMinutes))||!(Number(f.durationMinutes)>0))} onClick={() => onSubmit({ feedback: f })}>{retrospective?'Confirm recorded work':'Complete task'}</Button>
        </div>
    );
}
function ConsumptionForm({ task, issues, onSubmit, prefill = false }: { task: MntData; issues: MntData[]; onSubmit: (d: MntData) => void; prefill?: boolean }) {
    const lines = issues
        .filter((i) => i.taskId === task.id)
        .flatMap((i) => i.lines.map((l: MntData) => ({ ...l, issueId: i.id, issueLineId: i.id + '_' + l.no })));
    const [consumption, setConsumption] = useState<MntData[]>(
        // A break-in job used what was issued: start from the issued quantity mapped to the booked spare.
        lines.map((l) => prefill ? { issueLineId: l.issueLineId, consumed: String(l.qty), returned: '0', installed: '', spareId: (task.spares || []).find((s: MntData) => s.materialId === l.materialId)?.id || '', remarks: 'Used on the break-in job.' } : { issueLineId: l.issueLineId, consumed: '', returned: '', installed: '', spareId: '', remarks: '' }),
    );
    const [dispositions, setDispositions] = useState<MntData[]>((task.spares || []).map((s: MntData) => ({ spareId: s.id, reason: '' })));
    const patch = (i: number, k: string, v: any) => setConsumption((old) => old.map((c, j) => (i === j ? { ...c, [k]: v } : c)));
    return (
        <div className="space-y-4">
            <p className="text-sm text-soft">
                Confirm actual usage from each task issue. Unused stock is returned through the stores and finance posting controls. Planned
                quantities are shown for reference.
            </p>
            {lines.map((l, i) => (
                <fieldset key={l.issueLineId} className="space-y-3 rounded-xl border border-line p-3">
                    <legend className="font-semibold">
                        {l.materialNumber} · {l.name}
                    </legend>
                    <p className="text-sm">
                        Issued: {l.qty} {l.uom} · {l.issueId}
                    </p>
                    <div className="block text-sm text-soft"><MntSelect label="Material requirement" value={consumption[i].spareId} onChange={(e) => patch(i, 'spareId', e.target.value)}>
                            <option value="">Additional / unplanned material</option>
                            {(task.spares || []).map((s: MntData) => (
                                <option key={s.id} value={s.id}>
                                    {s.description} · planned {s.qty} {s.uom}
                                </option>
                            ))}
                        </MntSelect></div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <MntField
                            label="Actual quantity consumed"
                            type="number"
                            value={consumption[i].consumed}
                            onChange={(v) => patch(i, 'consumed', v)}
                        />
                        <MntField
                            label="Unused quantity returned to stores"
                            type="number"
                            value={consumption[i].returned}
                            onChange={(v) => patch(i, 'returned', v)}
                        />
                    </div>
                    <div className="block text-sm text-soft"><MntSelect label="Installed as component" value={consumption[i].installed} onChange={(e) => patch(i, 'installed', e.target.value)}>
                            <option value="">Choose explicitly</option>
                            <option value="yes">Yes, update the task equipment or assembly BOM</option>
                            <option value="no">No, consumable / unused item</option>
                        </MntSelect></div>
                    <MntField
                        label="Material reconciliation remarks"
                        value={consumption[i].remarks}
                        onChange={(v) => patch(i, 'remarks', v)}
                    />
                </fieldset>
            ))}
            {(task.spares || [])
                .filter((s: MntData) => !consumption.some((c) => c.spareId === s.id))
                .map((s: MntData) => (
                    <MntField
                        key={s.id}
                        label={`Why was planned spare not used? ${s.description} (${s.qty} ${s.uom})`}
                        value={dispositions.find((d) => d.spareId === s.id)?.reason}
                        onChange={(v) => setDispositions((old) => old.map((d) => (d.spareId === s.id ? { ...d, reason: v } : d)))}
                    />
                ))}
            {!lines.length && <p>No material issues are recorded for this task. Confirm reasons for unused planned spares.</p>}
            <Button
                onClick={() =>
                    onSubmit({
                        consumption: consumption.map((c) => ({
                            ...c,
                            installed: c.installed === 'yes' ? true : c.installed === 'no' ? false : null,
                        })),
                        dispositions: dispositions.filter((d) => !consumption.some((c) => c.spareId === d.spareId)),
                    })
                }
            >
                Confirm actual material usage
            </Button>
        </div>
    );
}

/** Task picker as a menu above the task (replaces the side column), so the task content gets the full width. */
function TaskMenu({ tasks, current, executions, onPick }: { tasks: MntData[]; current: MntData; executions: MntData; onPick: (id: string) => void }) {
    const [open, setOpen] = useState(false);
    const index = tasks.indexOf(current);
    const codeOf = (t: MntData, i: number) => t.code || 'ASSMTASK_' + (i + 1);
    return (
        <div className="relative">
            <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-line bg-panel px-4 text-left"
            >
                <span className="min-w-0 flex-1">
                    <span className="block font-mono text-xs text-muted">
                        {codeOf(current, index)} · task {index + 1} of {tasks.length}
                    </span>
                    <span className="block truncate font-semibold">{current.title || current.description}</span>
                </span>
                <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && (
                <>
                    <button type="button" aria-label="Close task menu" className="fixed inset-0 z-20 cursor-default" onClick={() => setOpen(false)} />
                    <ul role="listbox" aria-label="Maintenance tasks" className="absolute left-0 right-0 z-30 mt-1 max-h-[60dvh] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-panel p-1 shadow-xl">
                        {tasks.map((t, i) => {
                            const e = executions[t.id] || {};
                            return (
                                <li key={t.id}>
                                    <button
                                        type="button"
                                        role="option"
                                        aria-selected={t.id === current.id}
                                        onClick={() => {
                                            onPick(t.id);
                                            setOpen(false);
                                        }}
                                        className={`w-full rounded-xl px-3 py-3 text-left ${t.id === current.id ? 'bg-brand/10' : 'active:bg-page'}`}
                                    >
                                        <span className="block font-mono text-xs text-muted">
                                            {codeOf(t, i)} · {e.status?.replaceAll('_', ' ') || 'Not started'}
                                            {e.reconciled ? ' · reconciled' : ''}
                                        </span>
                                        <span className="block truncate font-medium">{t.title || t.description}</span>
                                        <span className="block text-xs text-soft">
                                            {t.spares?.length || 0} spares · {t.services?.length || 0} services · {t.risk?.length || 0} risks
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </>
            )}
        </div>
    );
}

function ClassificationCards({items,selected,onPick,icon:Icon=Layers,multi=false}:{items:{code:string;label:string;items?:unknown[];sense?:string;kind?:string}[];selected:string[];onPick:(v:string)=>void;icon?:typeof Layers;multi?:boolean}){
 return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{items.map(item=>{const active=selected.includes(item.code),ItemIcon=item.sense==='sight'?Eye:item.sense==='hearing'?Ear:item.sense==='touch'?Hand:item.sense==='smell'?Wind:item.sense==='taste'?Utensils:item.kind==='reference'?BookOpen:item.kind==='basic_tool'?Wrench:item.kind==='measurement_or_test'?Gauge:item.kind==='system_diagnostic'?Search:Icon;return <button type="button" key={item.code} aria-pressed={active} onClick={()=>onPick(item.code)} disabled={multi&&!active&&selected.length>=5} className={'flex min-h-28 flex-col items-start gap-2 rounded-2xl border-2 p-3 text-left disabled:opacity-50 '+(active?'border-brand bg-brand/10':'border-line bg-panel')}><span className="flex w-full items-center justify-between"><ItemIcon className="h-6 w-6 text-brand"/>{active?<CheckCircle2 className="h-5 w-5 text-brand"/>:<span className="h-5 w-5 rounded-full border border-line"/>}</span><span className="break-words text-sm font-semibold text-ink">{item.label}</span>{item.items&&<span className="text-xs text-soft">{item.items.length} choices</span>}</button>;})}</div>;
}
function classificationSaved(wo:MntData){return wo.source==='preventive_maintenance'||wo.executionMode!=='confirmed_request'||!!(wo.assessedAt&&!wo.assessmentDraft?.header&&(!wo.failureDiagnosticsRequired||wo.failureDiagnostics?.releaseId)&&String(wo.technicalEvaluation||'').trim().length>=20&&wo.natureCode&&wo.criticalityCode&&wo.severitySetBy&&wo.solutions?.length&&wo.maintenanceTypeCode&&wo.expectedStart&&wo.expectedEnd&&wo.expectedEnd>=wo.expectedStart);}
export function OrderAssessmentHeader({wo,options,can,onDone,testOverride,cycle,onContinue,onBack,conversion}:{wo:MntData;options:MntData[];can:boolean;onDone:()=>void;testOverride:boolean;cycle?:MntData;onContinue?:()=>void;onBack?:()=>void;conversion?:{subcategory:string;maintenanceType:string;onConfirmed:(codes:string[])=>void}}){
 const setup=useLoad(()=>callBackend<MntSetup>('/api/org/mnt/setup',{}),[]);
 const failure=useLoad(()=>can?callBackend<MntData>(conversion?'/api/org/mnt/wr/failure-master':'/api/org/mnt/wo/failure-master',{code:wo.code}):Promise.resolve(null),[wo.code,can]);
 const [form,setForm]=useState<MntData>({technicalEvaluation:wo.technicalEvaluation||'',natureCode:wo.natureCode||'',severityCode:wo.severitySetBy?wo.criticalityCode:'',solutionCodes:(wo.solutions||[]).map((s:MntData)=>s.code),maintenanceTypeCode:wo.maintenanceTypeCode||'',priorityCode:wo.priorityCode||'',assemblyId:wo.assemblyId||'',note:wo.assessmentNote||'',expectedStart:wo.expectedStart||'',expectedEnd:wo.expectedEnd||'',...(wo.assessmentDraft?.header||{}),...(conversion?wo.conversionDraft||{}:{})});
 const [busy,setBusy]=useState(false),[err,setErr]=useState(''),[step,setStep]=useState(0),[group,setGroup]=useState(''),[groupChoice,setGroupChoice]=useState('');
 const swipe=useRef<{x:number;y:number}|null>(null);
 const scrollBody=useRef<HTMLDivElement>(null);
 const [changingAssembly,setChangingAssembly]=useState(false);
 const assemblyOptions=options||[];
 const assemblyLabel=form.assemblyId?(((o:MntData|undefined)=>o?refText(o.code,o.name):'')(assemblyOptions.find(a=>String(a.id)===form.assemblyId))||(form.assemblyId===wo.assemblyId?assemblyText(placeOf(wo)):'')||form.assemblyId):EQUIPMENT_LEVEL;
 const [diagnosis,setDiagnosis]=useState<MntData>(()=>({...{indications:[],modeCode:'',modeText:'',status:'suspected',mappingReason:''},...((conversion?wo.conversionDraft?.failureDiagnostics:wo.assessmentDraft?.header?.failureDiagnostics)||wo.failureDiagnostics||{})}));
 const [solutionPlan,setSolutionPlan]=useState<MntData[]>(()=>conversion?wo.conversionDraft?.solutionPlan||[]:[]);
 const patchAction=(code:string,patch:MntData)=>setSolutionPlan(old=>old.map(a=>a.code===code?{...a,...patch}:a));
 const [indCategory,setIndCategory]=useState(''),[indSub,setIndSub]=useState(''),[indChoice,setIndChoice]=useState(''),[evidenceIndex,setEvidenceIndex]=useState(0),[browseAll,setBrowseAll]=useState(false),[modeSearch,setModeSearch]=useState('');
 const master=failure.data;
 const indicationCategories:MntData[]=master?.fc?.categories||[];
 const allIndications:MntData[]=indicationCategories.flatMap(c=>c.subcategories.flatMap((s:MntData)=>s.items));
 const modeCategories:MntData[]=master?.fm?.categories||[];
 const allModes:MntData[]=modeCategories.flatMap(c=>c.subcategories.flatMap((s:MntData)=>s.items));
 const selectedIndications:MntData[]=diagnosis.indications||[];
 const selectedCat=indicationCategories.find(c=>c.code===indCategory),selectedSub=selectedCat?.subcategories.find((s:MntData)=>s.code===indSub);
 const observed=selectedIndications[evidenceIndex],observedMetadata=allIndications.find(i=>i.code===observed?.code);
 const suggested=new Set<string>(selectedIndications.flatMap(x=>{const i=allIndications.find(v=>v.code===x.code);return [...(i?.suggestedFailureModeCodes||[]),...(i?.fallbackFailureModeCodes||[])];}));
 const mode=allModes.find(i=>i.code===diagnosis.modeCode);
 const updateDiagnosis=(k:string,v:any)=>setDiagnosis(old=>({...old,[k]:v}));
 const changeIndication=(code:string)=>setDiagnosis(old=>{const entries:MntData[]=old.indications||[];return {...old,indications:entries.some(i=>i.code===code)?entries.filter(i=>i.code!==code):entries.length<10?[...entries,{code,otherText:'',evidence:[]}]:entries,modeCode:'',modeText:'',mappingReason:'',status:'suspected'};});
 const updateIndication=(code:string,patch:MntData)=>setDiagnosis(old=>({...old,indications:old.indications.map((i:MntData)=>i.code===code?{...i,...patch}:i),status:'suspected'}));
 const updateEvidence=(code:string,patch:MntData)=>{if(observed)updateIndication(observed.code,{evidence:observed.evidence.map((e:MntData)=>e.code===code?{...e,...patch}:e)});};
 const toggleEvidence=(code:string)=>{if(!observed)return;const entries:MntData[]=observed.evidence||[];updateIndication(observed.code,{evidence:entries.some(e=>e.code===code)?entries.filter(e=>e.code!==code):code==='FD-NOT-ESTABLISHED'?[{code,result:''}]:[...entries.filter(e=>e.code!=='FD-NOT-ESTABLISHED'),{code,result:''}]});};
 const validIndication=(i:MntData)=>{const m=allIndications.find(x=>x.code===i.code);return !!m&&(!m.requiresFreeText||String(i.otherText||'').trim());};
 const evidenceValid=(i:MntData)=>!!i?.evidence?.length&&i.evidence.every((e:MntData)=>String(e.result||'').trim()&&allIndications.find(x=>x.code===i.code)?.diagnosticMethods.some((m:MntData)=>m.code===e.code));
 const canConfirm=selectedIndications.some(i=>i.evidence?.some((e:MntData)=>{const m=allIndications.find(x=>x.code===i.code)?.diagnosticMethods.find((v:MntData)=>v.code===e.code);return m&&!['reference','pending','other'].includes(m.kind)&&!['indirect','supporting_only'].includes(m.evidenceStrength);}));
 const modeValid=!!mode&&(!mode.requiresFreeText||String(diagnosis.modeText||'').trim())&&(suggested.has(mode.code)||String(diagnosis.mappingReason||'').trim())&&['suspected','confirmed','undetermined'].includes(diagnosis.status)&&(diagnosis.status!=='confirmed'||canConfirm)&&(!/undetermined/i.test(mode.label)||diagnosis.status==='undetermined');
 const set=(k:string,v:any)=>setForm(old=>({...old,[k]:v}));
 const l: MntLists|null|undefined=setup.data?.lists;
 const today=cycle?.today||new Date().toLocaleDateString('en-CA');
 const expectedChanged=form.expectedStart!==wo.expectedStart||form.expectedEnd!==wo.expectedEnd;
 const dateInvalid=!form.expectedStart||!form.expectedEnd||form.expectedEnd<form.expectedStart||!wo.expectedDatesLocked&&expectedChanged&&form.expectedStart<today;
 const steps=['Confirm affected assembly','Describe the technical gap observed','How does the failure manifest?','How did you establish this?','What is the failure mode?','What solution is needed?','How severe is it?',conversion?'When should each solution happen?':'When should the work happen?',conversion?'Review proposed Work Orders':'Review classification'];
 const term=modeSearch.trim().toLowerCase();
 const modeGroups=modeCategories.flatMap(c=>c.subcategories.map((s:MntData)=>({code:s.code,label:c.label+' · '+s.label,items:s.items.filter((i:MntData)=>i.active!==false&&(browseAll||suggested.has(i.code))&&(!term||[i.code,i.label,c.label,s.label].join(' ').toLowerCase().includes(term)))}))).filter(g=>g.items.length);
 const grouped=step===4?modeGroups:step===5?l?.solutions:undefined,active=grouped?.find(g=>g.code===group);
 const solutionValid=solutionPlan.length>0&&solutionPlan.every(a=>['temporary','permanent'].includes(a.durability)&&String(a.scope||'').trim().length>=10)&&(!solutionPlan.some(a=>a.durability==='temporary')||solutionPlan.some(a=>a.durability==='permanent'));
 const actionDatesValid=solutionPlan.every(a=>a.expectedStart&&a.expectedEnd&&a.expectedStart>=today&&a.expectedEnd>=a.expectedStart);
 const valid=[true,form.technicalEvaluation.trim().length>=20,selectedIndications.length>0&&selectedIndications.every(validIndication),selectedIndications.length>0&&selectedIndications.every(evidenceValid),!!modeValid,conversion?solutionValid:form.solutionCodes.length>0,!!form.severityCode,conversion?actionDatesValid:!dateInvalid,true];
 const nextReady=step===0?!changingAssembly:step===2?!!(selectedSub?valid[2]:indChoice||valid[2]):step===3?evidenceValid(observed):grouped&&!active?!!groupChoice||(step===4||step===5)&&valid[step]:valid[step]&&(step!==4||!!active?.items.some((i:MntData)=>i.code===diagnosis.modeCode));
 const allValid=!!master&&valid.every(Boolean);
 useEffect(()=>{if(scrollBody.current)scrollBody.current.scrollTop=0;},[step,group,indCategory,indSub,evidenceIndex,changingAssembly]);
 const advance=()=>{if(!nextReady||busy)return;if(step===2&&!selectedSub&&indChoice){if(!selectedCat){setIndCategory(indChoice);setIndChoice('');}else{setIndSub(indChoice);setIndChoice('');}return;}if(step===3&&evidenceIndex<selectedIndications.length-1){setEvidenceIndex(i=>i+1);return;}if(grouped&&!active&&groupChoice){setGroup(groupChoice);return;}if(step<steps.length-1){if(step===2)setEvidenceIndex(0);setStep(step+1);setGroup('');setGroupChoice('');}};
 const back=()=>{if(busy)return;if(step===0&&changingAssembly){setChangingAssembly(false);return;}if(step===2&&indSub){setIndSub('');setIndChoice('');return;}if(step===2&&indCategory){setIndCategory('');setIndChoice('');return;}if(step===3&&evidenceIndex>0){setEvidenceIndex(i=>i-1);return;}if(grouped&&active){setGroup('');setGroupChoice('');return;}if(step>0){if(step===4)setEvidenceIndex(Math.max(0,selectedIndications.length-1));setStep(step-1);setGroup('');setGroupChoice('');}else onBack?.();};
 const touchStart=(e:TouchEvent<HTMLDivElement>)=>{swipe.current=null;if(step===0||busy||e.touches.length!==1||(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable="true"],[role="slider"]')))return;swipe.current={x:e.touches[0].clientX,y:e.touches[0].clientY};};
 const touchEnd=(e:TouchEvent<HTMLDivElement>)=>{const p=swipe.current;swipe.current=null;if(!p||e.changedTouches.length!==1)return;const dx=e.changedTouches[0].clientX-p.x,dy=e.changedTouches[0].clientY-p.y;if(Math.abs(dx)>70&&Math.abs(dx)>Math.abs(dy)*1.5&&Math.abs(dy)<50){if(dx<0)advance();else back();}};
 const assessmentHeader=()=>{const {scheduledStart,scheduledEnd,dateChangeReason,priorityCode:_priority,...header}=form;return {...header,natureCode:diagnosis.modeCode||form.natureCode,maintenanceTypeCode:conversion?.maintenanceType||wo.maintenanceTypeCode||form.maintenanceTypeCode,...(conversion?{solutionPlan}:{}),failureDiagnostics:{...diagnosis,releaseId:master?.id||diagnosis.releaseId}};};
 if(!can)return <Card className="space-y-2"><p className="font-semibold">Technical assessment classification</p><p className="text-sm">{wo.technicalEvaluation||'Awaiting assessor'}</p>{wo.failureDiagnostics?.indications?.map((i:MntData)=><details key={i.code} className="rounded-xl border border-line p-3"><summary className="cursor-pointer font-semibold text-ink">{i.label}</summary>{i.evidence?.map((e:MntData)=><p key={e.code} className="text-sm text-soft">{e.label}: {e.result}</p>)}</details>)}<p className="text-sm text-soft">{[wo.natureLabel,wo.criticalityLabel,wo.maintenanceTypeLabel].filter(Boolean).join(' · ')}</p><MntExpectedDates start={wo.expectedStart} end={wo.expectedEnd} source={wo.expectedDateSource} locked={wo.expectedDatesLocked}/></Card>;
 if(!l||!master)return <Card className="space-y-2"><p className="text-sm text-ink">{setup.error||failure.error||'Loading published Asset Management failure metadata…'}</p>{(setup.error||failure.error)&&<Button variant="secondary" onClick={()=>{setup.reload();failure.reload();}}>Retry</Button>}</Card>;
 const saveDraft=async()=>{setBusy(true);setErr('');try{if(conversion)await callBackend('/api/org/mnt/wr/action',{code:wo.code,action:'save_conversion_draft',classification:{...assessmentHeader(),reviewSubcategory:conversion.subcategory,reviewMaintenanceType:conversion.maintenanceType}});else await callBackend('/api/org/mnt/wo/action',{code:wo.code,action:'save_assessment_draft',header:assessmentHeader()});onDone();}catch(e){setErr(e instanceof Error?e.message:'Unable to save draft');}finally{setBusy(false);}};
 const save=async()=>{setBusy(true);setErr('');try{if(conversion){const res=await callBackend<{woCodes:string[]}>('/api/org/mnt/wr/action',{code:wo.code,action:'confirm_review',maintenanceTypeCode:conversion.maintenanceType,maintenanceSubcategoryCode:conversion.subcategory,classification:assessmentHeader()});conversion.onConfirmed(res.woCodes);}else{await callBackend('/api/org/mnt/wo/action',{code:wo.code,action:'assess_header',...assessmentHeader()});onDone();onContinue?.();}}catch(e){setErr(e instanceof Error?e.message:'Unable to save');}finally{setBusy(false);}};
 const selectSolution=(v:string)=>{if(conversion)setSolutionPlan(old=>old.some(a=>a.code===v)?old.filter(a=>a.code!==v):old.length<10?[...old,{code:v,durability:'',scope:'',expectedStart:'',expectedEnd:''}]:old);else set('solutionCodes',form.solutionCodes.includes(v)?form.solutionCodes.filter((x:string)=>x!==v):form.solutionCodes.length<5?[...form.solutionCodes,v]:form.solutionCodes);};
 return <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden" data-technical-classification>
  <header className="shrink-0 space-y-2 border-b border-line bg-page pb-2"><div className="flex items-center gap-2"><Button variant="secondary" onClick={back} disabled={busy}><ArrowLeft size={16}/> Back</Button><div className="min-w-0 flex-1 text-center"><p className="text-xs text-soft">Technical Classification · {step+1} of {steps.length}</p><p className="font-semibold text-ink">{steps[step]}</p></div>{step>0&&step<steps.length-1&&<Button onClick={advance} disabled={!nextReady||busy}>Next <ArrowRight size={16}/></Button>}</div><div className="flex gap-1">{steps.map((label,i)=><span key={label} className={'h-1.5 flex-1 rounded-full '+(i<=step?'bg-brand':'bg-panel border border-line')}/>)}</div></header>
  <div ref={scrollBody} data-classification-scroll className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain py-3" style={{touchAction:'pan-y',WebkitOverflowScrolling:'touch'}} onTouchStart={touchStart} onTouchEnd={touchEnd} onTouchCancel={()=>{swipe.current=null;}}>
   <div className="mx-auto w-full max-w-2xl space-y-4 px-1">
    <div className="space-y-1 text-center"><h2 className="text-xl font-bold text-ink">{active?active.label:steps[step]}</h2>{grouped&&<p className="text-sm text-soft">{active?'Select '+(step===5?'one or more solutions':'a failure mode'):'Choose a group, then swipe left or tap Next.'}</p>}</div>
    {step===0&&<section data-assembly-confirmation className="space-y-3">
      {!changingAssembly?<Card className="space-y-3"><p className="text-xs font-semibold text-soft">{conversion?'Location selected on the Work Request':'Current Work Order location'}</p><div className="rounded-xl border border-brand bg-brand/5 p-4"><p className="text-xs text-soft">Equipment</p><p className="font-semibold text-ink">{equipmentText(wo)||wo.assetName||'Selected equipment'}</p>{assetText(wo)&&<p className="text-xs text-soft">Asset · {assetText(wo)}</p>}<p className="mt-3 text-xs text-soft">Affected assembly</p><p className="text-lg font-bold text-ink">{assemblyLabel}</p>{!form.assemblyId&&<p className="text-xs text-soft">No specific assembly selected; assessment at equipment level.</p>}</div>{wo.assessmentTasks?.length>0&&<p className="text-sm text-soft">Assembly locked because tasks exist.</p>}<p className="text-sm text-soft">Is this the correct location for the technical classification?</p><div className="grid grid-cols-2 gap-2"><Button variant="secondary" disabled={busy||!!wo.assessmentTasks?.length} onClick={()=>setChangingAssembly(true)}>Change</Button><Button disabled={busy} onClick={advance}><CheckCircle2 size={18}/> OK</Button></div></Card>:<><p className="text-sm text-soft">Choose the affected assembly of this equipment, or select Equipment level. You can then confirm the selected location.</p><ClassificationCards items={[{code:'',label:'Equipment level'},...assemblyOptions.map(a=>({code:String(a.id),label:String(a.name||a.code)})),...(form.assemblyId&&!assemblyOptions.some(a=>String(a.id)===form.assemblyId)?[{code:form.assemblyId,label:assemblyLabel}]:[])]} selected={[form.assemblyId]} onPick={v=>{set('assemblyId',v);setChangingAssembly(false);}} icon={Wrench}/><Button variant="secondary" className="w-full" onClick={()=>setChangingAssembly(false)}>Cancel change</Button></>}
    </section>}
    {step===1&&<div className="space-y-4"><section data-original-notification className="rounded-2xl border border-brand/40 border-l-4 border-l-brand bg-panel p-4 shadow-sm"><p className="text-xs font-bold uppercase tracking-wide text-brand">{master.notification?.code?'Original notification '+master.notification.code:'Work Order brief'}</p><p className="mt-2 text-xl font-bold leading-snug text-ink">{master.notification?.title||wo.title}</p><p className="mt-2 whitespace-pre-wrap break-words text-base font-medium text-ink">{master.notification?.description||wo.description}</p>{wo.priorityLabel&&<p className="mt-2 text-sm font-semibold text-ink">Priority: {wo.priorityLabel}</p>}</section><div className="rounded-2xl border border-line bg-panel p-4"><TextArea label="Describe the technical gap observed *" rows={5} value={form.technicalEvaluation} onChange={e=>set('technicalEvaluation',e.target.value)} hint="At least 20 characters." placeholder="Describe the actual technical condition versus the expected function." maxLength={3000}/></div></div>}
    {step===2&&<div className="space-y-3"><p className="text-sm text-soft">{selectedSub?selectedSub.label:selectedCat?selectedCat.label:'Choose an indication category, then Next.'}</p><ClassificationCards items={selectedSub?selectedSub.items.filter((i:MntData)=>i.active!==false):selectedCat?selectedCat.subcategories:indicationCategories.map(c=>({...c,items:c.subcategories}))} selected={selectedSub?selectedIndications.map(i=>i.code):[indChoice]} onPick={v=>selectedSub?changeIndication(v):setIndChoice(v)} icon={selectedSub?Gauge:Layers}/><p className="text-sm font-semibold text-ink">{selectedIndications.length} of 10 indications selected</p>{selectedIndications.map(i=><div key={i.code} className="rounded-xl border border-line p-3"><div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-ink">{allIndications.find(x=>x.code===i.code)?.label||i.code}</p><Button variant="secondary" onClick={()=>changeIndication(i.code)}>Remove</Button></div>{allIndications.find(x=>x.code===i.code)?.requiresFreeText&&<TextArea label="Describe other indication *" rows={2} value={i.otherText||''} onChange={e=>updateIndication(i.code,{otherText:e.target.value})}/>}</div>)}{selectedCat&&<Button variant="secondary" onClick={()=>{setIndCategory('');setIndSub('');setIndChoice('');}}>Choose another indication group</Button>}</div>}
    {step===3&&observedMetadata&&<div className="space-y-3"><p className="text-sm font-semibold text-brand">Indication {evidenceIndex+1} of {selectedIndications.length} · {observedMetadata.label}</p><p className="text-sm text-soft">Choose all applicable evidence methods. Record the actual finding for each, or record the pending diagnostic action.</p><ClassificationCards items={observedMetadata.diagnosticMethods} selected={(observed.evidence||[]).map((e:MntData)=>e.code)} onPick={toggleEvidence} icon={Search}/>{(observed.evidence||[]).map((e:MntData)=>{const m=observedMetadata.diagnosticMethods.find((x:MntData)=>x.code===e.code);return <Card key={e.code} className="space-y-3"><h3 className="font-semibold text-ink">{m?.label||e.code}</h3><p className="text-sm text-soft">{m?.evidenceGuidance}</p><TextArea label={e.code==='FD-NOT-ESTABLISHED'?'Next diagnostic action *':e.code==='FD-OTHER'?'Describe other diagnostic method and result *':'Actual evidence / observation *'} rows={3} value={e.result||''} onChange={v=>updateEvidence(e.code,{result:v.target.value})} maxLength={1500}/>{e.code!=='FD-NOT-ESTABLISHED'&&<details><summary className="cursor-pointer text-sm font-semibold text-ink">Measurement details (if applicable)</summary><div className="grid gap-2 sm:grid-cols-2">{[['measuredValue','Actual value'],['unit','Unit'],['expectedValue','Expected value or range'],['instrument','Tool or system'],['location','Measurement location']].map(([k,label])=><Field key={k} label={label} value={e[k]||''} onChange={v=>updateEvidence(e.code,{[k]:v.target.value})}/>)}</div></details>}</Card>;})}</div>}
    {step===4&&<div className="space-y-3"><p className="text-sm text-soft">Suggested failure modes are based on the recorded indications. They are not automatically confirmed.</p><Button variant="secondary" onClick={()=>{setBrowseAll(v=>!v);setGroup('');setGroupChoice('');setModeSearch('');}}>{browseAll?'Show suggested modes':'Browse all failure modes'}</Button><Field label="Search failure modes" value={modeSearch} onChange={e=>{setModeSearch(e.target.value);setGroup('');setGroupChoice('');}} placeholder="Search category, subcategory or mode"/>{!active&&<ClassificationCards items={modeGroups} selected={[groupChoice]} onPick={setGroupChoice} icon={Layers}/>}{active&&<><ClassificationCards items={active.items} selected={[diagnosis.modeCode]} onPick={v=>setDiagnosis(old=>({...old,modeCode:v,modeText:'',mappingReason:'',status:/undetermined/i.test(allModes.find(x=>x.code===v)?.label||'')?'undetermined':'suspected'}))} icon={Wrench}/><Button variant="secondary" onClick={()=>{setGroup('');setGroupChoice('');}}>Choose another mode group</Button></>}{mode&&<Card className="space-y-3"><p className="font-semibold text-ink">{mode.label}</p>{mode.requiresFreeText&&<TextArea label="Describe failure mode or further diagnostic need *" rows={3} value={diagnosis.modeText||''} onChange={e=>updateDiagnosis('modeText',e.target.value)}/>}{!suggested.has(mode.code)&&<TextArea label="Why this mode is outside suggested mappings *" rows={3} value={diagnosis.mappingReason||''} onChange={e=>updateDiagnosis('mappingReason',e.target.value)}/>}<SelectField label="Diagnostic status" value={diagnosis.status} onChange={e=>updateDiagnosis('status',e.target.value)}><option value="suspected">Suspected</option><option value="confirmed" disabled={!canConfirm||/undetermined/i.test(mode.label)}>Confirmed by evidence</option><option value="undetermined">Undetermined — further diagnosis required</option></SelectField></Card>}</div>}
    {step===5&&grouped&&<><ClassificationCards items={active?active.items:grouped} selected={active?(conversion?solutionPlan.map(a=>a.code):form.solutionCodes):[groupChoice]} onPick={v=>active?selectSolution(v):setGroupChoice(v)} multi={!!active&&!conversion} icon={ClipboardList}/>{active&&<Button variant="secondary" onClick={()=>{setGroup('');setGroupChoice('');}}>Choose another solution group</Button>}{conversion?<><p className="text-sm text-soft">{solutionPlan.length} of 10 proposed orders. Each solution has independent scope, durability and dates.</p>{solutionPlan.map(a=>{const g=l.solutions.find(g=>g.items.some(i=>i.code===a.code)),label=g?.items.find(i=>i.code===a.code)?.label||a.code;const permanentBlocked=['SOL-006','SOL-007','SOL-016'].includes(g?.code||'')||['SOL-015-02','SOL-015-52','SOL-015-53','SOL-013-02'].includes(a.code);return <Card key={a.code} className="space-y-2"><div className="flex justify-between gap-2"><p className="font-semibold text-ink">{g?.label} · {label}</p><Button variant="secondary" onClick={()=>selectSolution(a.code)}>Remove</Button></div><div className="grid grid-cols-2 gap-2"><Button variant={a.durability==='temporary'?'primary':'secondary'} onClick={()=>patchAction(a.code,{durability:'temporary'})}>Temporary</Button><Button disabled={permanentBlocked} variant={a.durability==='permanent'?'primary':'secondary'} onClick={()=>patchAction(a.code,{durability:'permanent'})}>Permanent</Button></div>{permanentBlocked&&<p className="text-xs text-soft">Supporting action only; select a separate permanent rectification.</p>}<TextArea label="Describe proposed action *" value={a.scope} rows={3} maxLength={1000} onChange={e=>patchAction(a.code,{scope:e.target.value})}/></Card>;})}{solutionPlan.some(a=>a.durability==='temporary')&&!solutionPlan.some(a=>a.durability==='permanent')&&<Alert tone="warn">Add at least one separate permanent solution before continuing.</Alert>}</>:<p className="text-sm text-soft">{form.solutionCodes.length} of 5 solutions selected.</p>}</>}
    {step===6&&<ClassificationCards items={l.criticality} selected={[form.severityCode]} onPick={v=>set('severityCode',v)} icon={ShieldCheck}/>}
    {step===7&&conversion&&<div className="space-y-3">{solutionPlan.map(a=><Card key={a.code} className="space-y-2"><p className="font-semibold text-ink">{l.solutions.flatMap(g=>g.items).find(i=>i.code===a.code)?.label} · {a.durability}</p><Field label="Expected start *" type="date" min={today} value={a.expectedStart} onChange={e=>patchAction(a.code,{expectedStart:e.target.value,expectedEnd:a.expectedEnd<e.target.value?'':a.expectedEnd})}/><Field label="Expected end *" type="date" min={a.expectedStart||today} value={a.expectedEnd} onChange={e=>patchAction(a.code,{expectedEnd:e.target.value})}/></Card>)}<p className="text-sm text-soft">Today or any future date. Each order is assessed and scheduled separately.</p></div>}
    {step===7&&!conversion&&(wo.expectedDatesLocked?<MntExpectedDates start={wo.expectedStart} end={wo.expectedEnd} source={wo.expectedDateSource}/>:<div className="space-y-4 rounded-2xl border border-line bg-panel p-4"><ExpectedDateHelp/><Field label="Expected start date *" type="date" min={today} value={form.expectedStart} onChange={e=>{setForm(old=>({...old,expectedStart:e.target.value,expectedEnd:old.expectedEnd<e.target.value?'':old.expectedEnd}));}}/><Field label="Expected end date *" type="date" min={form.expectedStart||today} value={form.expectedEnd} onChange={e=>set('expectedEnd',e.target.value)}/><p className="text-sm text-soft">Today or any future date. End cannot be before start.</p></div>)}
    {step===8&&<Card className="space-y-3"><p className="text-sm text-ink">{form.technicalEvaluation}</p><p className="font-semibold text-ink">Failure indications and evidence</p>{selectedIndications.map(i=><div key={i.code} className="rounded-xl border border-line p-3"><p className="font-semibold text-ink">{allIndications.find(x=>x.code===i.code)?.label}{i.otherText?' · '+i.otherText:''}</p>{i.evidence.map((e:MntData)=><p key={e.code} className="mt-1 text-sm text-soft">{allIndications.find(x=>x.code===i.code)?.diagnosticMethods.find((m:MntData)=>m.code===e.code)?.label}: {e.result}</p>)}</div>)}{[['Assembly',assemblyLabel],['Failure mode',mode?.label+(diagnosis.modeText?' · '+diagnosis.modeText:'')],['Diagnostic status',diagnosis.status],['Solutions',conversion?solutionPlan.length+' proposed Work Orders':l.solutions.flatMap(g=>g.items).filter(i=>form.solutionCodes.includes(i.code)).map(i=>i.label).join(', ')],['Severity',l.criticality.find(i=>i.code===form.severityCode)?.label],['Maintenance type',classificationText({maintenanceCategoryCode:wo.maintenanceCategoryCode,maintenanceCategoryLabel:wo.maintenanceCategoryLabel,maintenanceSubcategoryCode:conversion?.subcategory||wo.maintenanceSubcategoryCode,maintenanceSubcategoryLabel:conversion?.subcategory?'':wo.maintenanceSubcategoryLabel},{pending:false})||l.maintenanceTypes.find(i=>i.code===(conversion?.maintenanceType||wo.maintenanceTypeCode||form.maintenanceTypeCode))?.label],['Request priority',wo.priorityLabel||l.priorities.find(i=>i.code===wo.priorityCode)?.label||'Not set'],['Expected start',conversion?'Per proposed order':form.expectedStart],['Expected end',conversion?'Per proposed order':form.expectedEnd]].map(([label,value])=><div key={label} className="flex justify-between gap-3 border-b border-line py-2 text-sm"><span className="text-soft">{label}</span><span className="text-right font-semibold text-ink">{value||'Not specified'}</span></div>)}{conversion&&<div className="space-y-2"><p className="font-semibold text-ink">Confirm all proposed Work Orders</p>{solutionPlan.map((a,i)=><div key={a.code} className="rounded-xl border border-line p-3"><p className="font-semibold text-ink">Order {i+1} · {a.durability} · {l.solutions.flatMap(g=>g.items).find(v=>v.code===a.code)?.label}</p><p className="text-sm text-ink">{a.scope}</p><p className="text-xs text-soft">{a.expectedStart} → {a.expectedEnd} · Separate task assessment required</p></div>)}</div>}<TextArea label="Assessment note (optional)" rows={3} value={form.note} onChange={e=>set('note',e.target.value)}/><p className="text-sm text-soft">{ASSESSMENT_EXPECTED_DATE_NOTICE}</p></Card>}
   </div>
  </div>
  <footer data-classification-actions className="shrink-0 space-y-2 border-t border-line bg-page py-2">
    {err&&<Alert tone="error">{err}</Alert>}
    {step===steps.length-1&&<><p className="text-center text-xs text-soft">{conversion?solutionPlan.length+' proposed action(s) · each creates a separate Work Order':'Save the completed classification before activity assessment.'}</p><Button busy={busy} disabled={!allValid} testOverride={testOverride} className="w-full" onClick={save}>{conversion?'Confirm conversion of all '+solutionPlan.length+' Work Orders':<>Save &amp; continue</>}</Button>{!allValid&&<p className="text-xs text-soft">Complete every required classification step before confirming.</p>}</>}
    <Button variant="secondary" className="w-full" disabled={busy} onClick={saveDraft}>Save draft</Button>
  </footer>
 </div>;
}
import MntApprovalProgress from './MntApprovalProgress';
import MntPersonalTime from './MntPersonalTime';
import MntResourceRecommendations from './MntResourceRecommendations';
import MntStandardHistory from './MntStandardHistory';
import StepNav from '../components/StepNav';
export default function MntWorkOrder({ code,initialTaskId }: { code: string;initialTaskId?:string }) {
    const { data, error, loading, reload } = useLoad(() => mntApi({ action: 'read', code }), [code]);
    const [reviewTab,setReviewTab]=useState<'status'|'details'>(initialTaskId?'details':'status');
    const [pmFull,setPmFull]=useState(!!initialTaskId);
    const [selected, setSelected] = useState(initialTaskId||''),
        [tab, setTab] = useState(initialTaskId?'Execution':'Details'),
        [assessing, setAssessing] = useState(false),
        [assessmentSection,setAssessmentSection]=useState<'classification'|'tasks'>('classification'),
        [assessmentReviewNote,setAssessmentReviewNote]=useState(''),
        [dialog, setDialog] = useState<MntData | null>(null),
        [message, setMessage] = useState(''),
        [failure, setFailure] = useState(''),
        [busy, setBusy] = useState(false),
        [form, setForm] = useState<MntData>({});
    const [assessmentDirty,setAssessmentDirty]=useState(false);
    const [classificationAdvance,setClassificationAdvance]=useState(false);
    const [trainingResults,setTrainingResults]=useState<Record<string,{outcome:string;evidence:string}>>({});
    const focusTask=(data?.wo?.assessmentTasks||[]).find((t:MntData)=>t.id===selected)||data?.wo?.assessmentTasks?.[0];
    useEffect(()=>{if(data?.wo?.source==='preventive_maintenance'&&data.pmPlanningBlocker&&tab==='Execution'&&!focusTask?.id?.startsWith('legacy-')){const e=data.wo.taskExecution?.[focusTask?.id]||{};if(!e.startedAt&&!e.status){setTab('Details');setReviewTab('status');setPmFull(false);}}},[data?.pmPlanningBlocker,tab,focusTask?.id]);

    const leaveAssessment=async()=>{if(assessmentDirty&&!(await appConfirm('There are unsaved assessment changes. Leave without saving them?')))return;setAssessing(false);setAssessmentDirty(false);reload();};
    const screen = useFullScreen(assessing);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone="error">{error || 'Work order unavailable.'}</Alert>;
    const trainingRows:Array<{taskId:string;uid:string;skillCode:string;label:string;supervisorUids:string[]}>=data.wo.trainingReview||[];
    const trainingKey=(t:{taskId:string;uid:string;skillCode:string})=>[t.taskId,t.uid,t.skillCode].join('|');
    const trainingReady=trainingRows.every(t=>!!trainingResults[trainingKey(t)]?.outcome&&(trainingResults[trainingKey(t)]?.evidence||'').trim().length>=10);
    const wo = data.wo,
        retrospective=wo.executionMode==='request_closure',
        executedBreakIn=wo.executionMode==='executed_break_in',
        windowFree=retrospective||executedBreakIn,
        tasks: MntData[] = wo.assessmentTasks || [],
        task = tasks.find((t) => t.id === selected) || tasks[0],
        execution = wo.taskExecution?.[task?.id] || {},
        planning = wo.taskPlanning?.[task?.id] || {},
        can = data.permissions;
    const startGate=data.startChecks?.[task?.id];
    const pmOccurrence=wo.source==='preventive_maintenance'?(wo.pmOccurrences||[]).find((o:MntData)=>(o.taskId||o.id)===task?.id):undefined;
    const pmException=wo.pmTaskExceptions?.[task?.id];
    const focused=!!pmOccurrence&&!data.pmPlanningBlocker&&pmFull&&tab==='Execution'&&reviewTab==='details';
    const pmCanExecute=!!can.execute&&!wo.safetySignoff&&!['closed','cancelled'].includes(wo.status);
    const pmCanStart=pmCanExecute&&!data.pmPlanningBlocker&&['scheduled','in_progress'].includes(wo.status)&&!!(wo.taskWindows?.[task?.id]||execution.windowId);
    const pmStamp=(v:unknown)=>v&&Number.isFinite(Date.parse(String(v)))?new Date(String(v)).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short',...(data.maintenanceCycle?.timeZone?{timeZone:data.maintenanceCycle.timeZone}:{})}):'Not recorded';
    const pmZone=data.maintenanceCycle?.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone;
    const stepsOpen=task?stepProgress(taskSteps(task),execution?.stepChecks).open.length:0;
    const endPm=()=>{const now=Date.now();setFailure('');setDialog({kind:'pm_end_task'});setForm({capturedAt:new Date(now).toISOString(),now,time:pmTimeForm(String(execution?.startedAt||''),now,pmZone)});};
    const adjustPm=()=>{const now=Date.now(),t=execution?.pmTiming||{};setFailure('');setDialog({kind:'pm_adjust_timing'});setForm({now,reason:'',time:{mode:'start_end',start:toZoneInput(Date.parse(String(t.actualStartAt||execution?.startedAt||'')),pmZone),end:toZoneInput(Date.parse(String(t.actualEndAt||'')),pmZone),minutes:t.actualMinutes?String(t.actualMinutes):''}});};
    const pmHandovers: MntData[]=wo.pmHandovers?.[task?.id]||[],lastHandover=pmHandovers.at(-1);
    const closureStarted=!!wo.startedAt||retrospective||Object.values(wo.taskExecution||{}).some((e:any)=>!!e.startedAt||['in_progress','blocked','awaiting_feedback','completed'].includes(e.status));
    const jump:JumpToPlan=(id,taskId,section)=>{
        setReviewTab('details');
        if(taskId&&section){setSelected(taskId);setTab(section);}
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
            const node=document.getElementById(id)||document.getElementById(section?'mnt-task-section':'mnt-planning');
            if(!node)return;
            for(let parent=node.parentElement;parent;parent=parent.parentElement)
                if(parent instanceof HTMLDetailsElement)parent.open=true;
            node.focus({preventScroll:true});
            node.scrollIntoView({block:node.offsetHeight>window.innerHeight/2?'start':'center'});
        }));
    };
    const openWindows=async()=>{
        if(!data.windowReady)return;
        const path='organization_admin/maintenance_windows';
        if(!data.corrective)return navigate(path);
        setBusy(true);setFailure('');
        try{
            const r=await mntApi({action:'open_cm_window',code});
            navigate(path+'/'+r.windowId);
        }catch(e){setFailure(e instanceof Error?e.message:'Could not open the planned week.');}
        finally{setBusy(false);}
    };
    const run = async (action: string, body: MntData = {}) => {
        setBusy(true);
        setFailure('');
        setMessage('');
        try {
            const result = await mntApi({ code, action, ...body });
            setMessage(
                (result.slipIds?.length?'Stores issue slip '+result.slipIds.join(', ')+'. ':'')+(result.kind === 'replenishment'
                    ? 'Shortage linked to the open replenishment ' + result.requirementId + '; no duplicate purchase was raised.'
                    : result.shortage === 0
                      ? 'Reserved in full from the warehouse.'
                      : result.requirementId
                    ? 'Purchase requirement ' + result.requirementId + ' is in approval.'
                    : result.materialDraftId
                      ? 'Material draft ' + result.materialDraftId + ' created. Open Materials Master to complete and submit it.'
                      : 'Saved.'),
            );
            reload();
            return true;
        } catch (e) {
            setFailure(e instanceof Error ? e.message : 'Unable to save.');
            return false;
        } finally {
            setBusy(false);
        }
    };
    const legacy = async (action: string, body: MntData = {}) => {
        setBusy(true);
        setFailure('');
        try {
            await callBackend('/api/org/mnt/wo/action', { code, action, ...body });
            reload();
            return true;
        } catch (e) {
            setFailure(e instanceof Error ? e.message : 'Unable to submit plan.');
            return false;
        } finally {
            setBusy(false);
        }
    };
    const open = (kind: string, resource: MntData = {}, previous: MntData = {}) => {
        setForm({});
        setDialog({ kind, resource, previous });
    };
    const beginEarlyClosure=async()=>{if(!(await appConfirm('Confirm that work has stopped safely, or has not started. Closure feedback follows.')))return;if(await run('prepare_early_close',{note:'Early work stop confirmed; closure feedback pending.',stopConfirmed:true}))open('closure_feedback');};
    const submitDialog = async (action: string, body: MntData) => {
        if (action === 'cancel_order') {
            if (await legacy('cancel', body)) setDialog(null);
        } else if (await run(action, body)) {if(action==='notify_procurement_cancel')open('closure_feedback');else setDialog(null);}
    };
    const openAssessment=()=>{setClassificationAdvance(false);setAssessmentSection(classificationSaved(wo)?'tasks':'classification');setAssessing(true);};
    if (assessing&&can.assess)
        return (
            <div className={screen.className+' min-h-0 overflow-hidden'} onFocusCapture={screen.keepInView}>
            {screen.full && (
                <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-page py-2">
                    <Button variant="secondary" aria-label="Back to work order" onClick={()=>void leaveAssessment()}>
                        <ArrowLeft size={16} />
                    </Button>
                    <p className="min-w-0 flex-1 truncate font-semibold">{wo.code} · activity assessment</p>
                </div>
            )}
            {wo.conversionClassification&&<div className="shrink-0 rounded-xl border border-line p-3 text-sm text-ink"><strong>{wo.solutionDurability==='temporary'?'Temporary':'Permanent'} solution</strong> · {wo.solutionScope}<p className="text-xs text-soft">Technical classification confirmed on {wo.wrCode}. Assess this order independently.</p></div>}{wo.executionMode==='confirmed_request'&&!wo.conversionClassification&&<p className="shrink-0 text-center text-sm font-semibold text-ink">{classificationSaved(wo)&&(assessmentSection==='tasks'||classificationAdvance)?'Step 2 of 2 · Tasks & requirements':'Step 1 of 2 · Technical Classification'}</p>}
            {wo.executionMode==='confirmed_request'&&!wo.conversionClassification&&(!classificationSaved(wo)||assessmentSection==='classification'&&!classificationAdvance)?<OrderAssessmentHeader key={wo.code+':'+(wo.assessedAt||'new')} wo={wo} options={data.assemblyOptions||[]} cycle={data.maintenanceCycle} can={!!can.assess} testOverride={!!data.testModeOverride} onDone={reload} onContinue={()=>{setClassificationAdvance(true);setAssessmentSection('tasks');}} onBack={()=>void leaveAssessment()}/>:<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{wo.executionMode==='confirmed_request'&&!wo.conversionClassification&&<Button variant="secondary" onClick={async()=>{if(assessmentDirty&&!(await appConfirm('Leave unsaved task changes? Save draft first if needed.')))return;setAssessmentDirty(false);setClassificationAdvance(false);setAssessmentSection('classification');}}><ArrowLeft size={16}/> Back to Technical Classification</Button>} <MntTaskAssessment
                key={wo.code}
                code={wo.code}
                workOrderUnitId={wo.unitId}
                context={{ asset: assetText(placeOf(wo)), assembly: assemblyText(placeOf(wo)), equipment: equipmentText(placeOf(wo)) }}
                recordType="wo"
                breakIn={!!wo.breakIn}
                initial={(wo.assessmentDraft?.tasks??tasks) as any}
                hasSavedDraft={Array.isArray(wo.assessmentDraft?.tasks)}
                initialCommit={wo.assessmentDraft?.commit?.at||''}
                commitmentDates={{expectedStart:wo.expectedStart||wo.scheduledStart||'',expectedEnd:wo.expectedEnd||wo.scheduledEnd||'',scheduledStart:wo.scheduledStart||'',scheduledEnd:wo.scheduledEnd||'',expectedDatesLocked:!!wo.expectedDatesLocked,earliestStart:data.maintenanceCycle?.today,commit:wo.assessmentDraft?.commit,startDateMoves:Math.max(Number(wo.startDateMoves)||0,(wo.dateChanges||[]).filter((x:MntData)=>x.fromStart&&x.fromStart!==x.toStart).length)}}
                editable
                onSaved={() => {
                    setAssessing(false);setAssessmentDirty(false);
                    reload();
                }}
                onDirtyChange={setAssessmentDirty}
                onCancel={() => {setAssessing(false);setAssessmentDirty(false);reload();}}
            /></div>}
            </div>
        );
    return (
        <div className="mnt-work-order-scroll space-y-5 text-ink" role="region" aria-label="Work order details" tabIndex={0}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <button
                        onClick={() => navigate('organization_admin/work_orders')}
                        className="mb-2 flex items-center gap-2 text-sm text-soft"
                    >
                        <ArrowLeft size={16} />
                        Work orders
                    </button>
                    <p className="font-mono text-xs text-muted">
                        {wo.code} · {wo.workflowStatusCode||wo.workflowCode||''} · {wo.workflowLabel||(retrospective&&wo.status==='in_progress'?'Awaiting safety sign-off':wo.status.replaceAll('_', ' '))}
                    </p>
                    <h1 className="mt-1 text-2xl font-semibold">{wo.title}</h1>
                    <PlaceSummary place={placeOf(wo)} variant="line" className="mt-1"/>
                </div>
                <SignedCopyButton kind='work_order' id={wo.code} label='Signed copy' />
                {wo.wrCode&&<Button variant="secondary" onClick={()=>navigate('organization_admin/work_requests/'+wo.wrCode)}>{wo.wrCode}</Button>}{wo.parentWoCode&&<Button variant="secondary" onClick={()=>navigate('organization_admin/work_orders/'+wo.parentWoCode)}>Parent {wo.parentWoCode}</Button>}{!windowFree&&<Button variant="secondary" busy={busy} disabled={!data.windowReady} onClick={openWindows}>
                    <CalendarClock size={17} />
                    Maintenance windows
                </Button>}
            </div>
            {!windowFree&&<WindowReadiness data={data} onGo={jump} onAssess={openAssessment}/>}
            {reviewTab==='status'&&failure&&<MntGateHint message={failure}/>}
            {!['closed','cancelled'].includes(wo.status)&&<MntSafetyBypassBanner applied={wo.safetyBypass}/>}
            {data.maintenancePath&&<MntWoPath code={code} path={data.maintenancePath} status={wo.status} canSchedule={!!can.schedule&&!!data.windowReady}/>}
            {!!wo.orderApprovalStage&&<div id="mnt-order-approval" tabIndex={-1}><Card className="space-y-2"><p className="font-semibold">Work order approval · {wo.orderApprovalLabel}</p><p className="text-sm text-soft">{wo.orderStageApprovalPending?(wo.orderStageApprovalReached?'Awaiting independent approval':'Approval will be available at the configured stage'):'Approved · '+(wo.stageApproval?.name||'')}</p>{can.approveOrderStage&&<><TextArea label='Approval notes (minimum 10 characters)' value={assessmentReviewNote} onChange={e=>setAssessmentReviewNote(e.target.value)}/><Button testOverride={!!data.testModeOverride} busy={busy} disabled={assessmentReviewNote.trim().length<10} onClick={async()=>{if(await run('approve_order_stage',{note:assessmentReviewNote}))setAssessmentReviewNote('');}}>Approve work order</Button></>}</Card></div>}
            {!!wo.technicalClosure?.trainingVerification?.length&&<Card className='space-y-2'><h3 className='font-semibold'>Training verification record</h3>{wo.technicalClosure.trainingVerification.map((v:MntData)=><div className='border-b border-line pb-1 text-sm' key={v.taskId+'|'+v.uid+'|'+v.skillCode}><b>{data.people.find((p:MntData)=>p.id===v.uid)?.name||v.uid} · {v.label}</b><p>{String(v.outcome).replaceAll('_',' ')}</p><p className='text-xs text-soft'>{v.evidence}</p></div>)}</Card>}
            {!!wo.technicalClosurePending?.at&&<Card className="space-y-2"><p className="font-semibold">Awaiting technical closure approval</p><p className="text-sm text-soft">Applicable safety sign-off and closure checks recorded. Independent technical approval is required before final closure.</p>{can.technicalApprove&&<>{!!trainingRows.length&&<div className='space-y-2'><h3 className='font-semibold'>Training · competency verification</h3><p className='text-xs text-soft'>Record observed practical evidence for each employee and skill. This records a technical review, not an automatic HR skill award.</p>{trainingRows.map(t=>{const key=trainingKey(t),v=trainingResults[key]||{outcome:'',evidence:''};return <div key={key} className='rounded-lg border border-line p-2 space-y-2'><p className='text-sm font-semibold'>{t.label} · {t.skillCode}</p><p className='text-xs text-soft'>Employee: {(data.people||[]).find((p:MntData)=>p.id===t.uid)?.name||t.uid} · Task: {tasks.find(x=>x.id===t.taskId)?.description||t.taskId}</p><SelectField label='Competency outcome' value={v.outcome} onChange={e=>setTrainingResults(old=>({...old,[key]:{...v,outcome:e.target.value}}))}><option value=''>Choose outcome</option><option value='demonstrated'>Demonstrated competence</option><option value='not_yet_competent'>Further training required</option><option value='not_performed'>Not performed / not observed</option></SelectField><TextArea label='Evidence and supervisor observations' value={v.evidence} onChange={e=>setTrainingResults(old=>({...old,[key]:{...v,evidence:e.target.value}}))}/></div>})}</div>}<TextArea label='Technical approval notes (minimum 10 characters)' value={assessmentReviewNote} onChange={e=>setAssessmentReviewNote(e.target.value)}/><Button busy={busy} disabled={assessmentReviewNote.trim().length<10||!trainingReady} onClick={async()=>{if(await run('technical_close',{note:assessmentReviewNote,trainingVerification:trainingRows.map(t=>({...t,...trainingResults[trainingKey(t)]}))})){setAssessmentReviewNote('');setTrainingResults({});}}}>Approve technical closure</Button></>}</Card>}
            <MntApprovalProgress preview={wo.approvalPreview}/>
            {!wo.approvalPreview&&<MntApprovalProgress title='Work order approval history' evidence={wo.stageApproval?.flow||wo.assessmentReview?.flow}/>}
            {wo.technicalClosure?.flow&&<MntApprovalProgress title='Technical closure approval history' evidence={wo.technicalClosure.flow}/>}
            {data.testModeOverride&&<MntTestDeletion kind="order" code={code} onDeleted={()=>navigate('organization_admin/work_orders')}/>}
            {wo.parentWoCode&&<Card className="space-y-2"><p className="font-semibold">Break-in Maintenance · sub-order</p><Button variant="secondary" onClick={()=>navigate('organization_admin/work_orders/'+wo.parentWoCode)}>Parent {wo.parentWoCode}</Button>{wo.rootWoCode&&wo.rootWoCode!==wo.parentWoCode&&<Button variant="secondary" onClick={()=>navigate('organization_admin/work_orders/'+wo.rootWoCode)}>Original {wo.rootWoCode}</Button>}</Card>}
            {(can.createBreakIn||data.subOrders?.length>0||data.pmFindings?.length>0)&&<Card className="space-y-2"><h2 className="font-semibold">Sub-orders and follow-ups</h2>{(data.subOrders||[]).map((x:MntData)=><Button key={x.code} variant="secondary" onClick={()=>navigate('organization_admin/work_orders/'+x.code)}>{x.code} · {['pm_break_in','executed_break_in'].includes(x.origin)?'Executed break-in':x.origin==='pm_finding'?'PM finding':'Break-in'} · {x.title} · {x.workflowLabel||x.status}</Button>)}{(data.pmFindings||[]).filter((f:MntData)=>!f.woCode).map((f:MntData)=><Button key={f.code} variant="secondary" onClick={()=>navigate('organization_admin/work_requests/'+f.code)}>{f.code} · PM finding · {f.title} · {String(f.status).replaceAll('_',' ')} · sub-order on confirmation</Button>)}{can.createBreakIn&&<Button onClick={()=>{open('create_break_in');const today=data.maintenanceCycle?.today||new Date().toISOString().slice(0,10);setForm({scheduledStart:today,scheduledEnd:today});}}>Create break-in sub-order</Button>}</Card>}
            <MaintenanceResponsibility record={wo}/>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-panel p-1" role="group" aria-label="Work order views"><Button className="min-w-0 px-2" variant={reviewTab==='status'?'primary':'secondary'} onClick={()=>setReviewTab('status')}>Status review</Button><Button className="min-w-0 px-2" variant={reviewTab==='details'?'primary':'secondary'} onClick={()=>setReviewTab('details')}>Work order details</Button></div>
            <div id="mnt-assessment" tabIndex={-1}/>
            {wo.source!=='preventive_maintenance'&&!windowFree&&!['closed','cancelled'].includes(wo.status)&&(!wo.assessmentTasksAt||wo.assessmentReview?.status==='changes_requested')&&(wo.workflowCode==='WO010'||wo.workflowCode==='WO015'||wo.status==='planning'&&can.assess)&&<Card className="space-y-2"><p className="font-semibold">Assessment {wo.assessmentDraft?'· Draft saved':wo.assessedAt&&!wo.assessmentReady?'· In progress':''}</p>{wo.assessmentDraft?.updatedAt?<p className="text-xs text-soft">Last saved {new Date(wo.assessmentDraft.updatedAt).toLocaleString()}</p>:!wo.assessmentReady&&<p className="text-sm text-soft">No saved draft is required. You can start or restart this assessment.</p>}<div className="flex flex-wrap gap-2"><Button testOverride={!!data.testModeOverride} disabled={!can.assess} onClick={openAssessment}><Wrench size={16}/>{wo.assessmentReview?.status==='changes_requested'?'Prepare corrected revision':'Continue assessment'}</Button></div>{!can.assess&&<p role="status" className="rounded-lg border border-line bg-page p-2 text-sm text-soft">{data.assessmentBlockReason||'Assessment editing requires the configured Work Group assessor at this location. Check your assigned job role and scope.'}</p>}</Card>}
            {!windowFree&&tasks.some(t=>(t.services||[]).length)&&((wo.assessmentApprovalRequired!==false&&!wo.assessmentReviewCurrent)||wo.orderStageApprovalPending)&&<Card className="space-y-3"><h3 className="font-semibold">External services · assessment review</h3><p className="text-sm text-soft">Review these technical requirements and outsourcing justification as part of the configured approval. Supplier selection and commercial planning follow the assessment.</p>{tasks.filter(t=>(t.services||[]).length).map(t=><section key={t.id} className="space-y-2"><p className="text-sm font-medium">{t.title||t.description}</p>{(t.services||[]).map((s:MntData)=><div key={s.id} className="space-y-1 rounded-lg border border-line p-3 text-sm"><p className="font-medium">{s.description}</p><OrderedStepReview label='Scope' values={legacySteps(s.scopeSteps,s.scope,s.instructions)}/><OrderedStepReview label='Deliverables' values={legacySteps(s.deliverableItems,s.deliverables)}/><OrderedStepReview label='Certifications' values={legacySteps(s.certificationItems,s.certifications)}/>{s.acceptanceCriteria&&<p>Acceptance: {s.acceptanceCriteria}</p>}{!!s.skillRequirements?.length?<p>Required skills: {s.skillRequirements.map((r:MntData)=>(r.skillLabel||r.skillCode)+' · '+r.level).join('; ')}</p>:s.qualifications&&<p>Previous competencies: {s.qualifications}</p>}<div className="rounded-lg bg-page p-2"><p className="font-medium">External service justification</p><p>{serviceJustificationLabels(s.justificationReasons)||'Not recorded'}</p>{s.justification&&<p className="whitespace-pre-wrap break-words">{s.justification}</p>}{!!s.missingToolRequirements?.length&&<ToolRequirementReview values={s.missingToolRequirements}/>}{!!s.missingSkillCodes?.length&&<p>Missing skills: {(s.skillRequirements||[]).filter((r:MntData)=>s.missingSkillCodes.includes(r.skillCode)).map((r:MntData)=>r.skillLabel||r.skillCode).join('; ')}</p>}</div><p>{s.quantity??1} required · {s.personnel??'—'} people · {s.durationHours??'—'} h</p>{s.specialistRequired&&<p>External specialist support: {(s.skillRequirements||[]).map((r:MntData)=>(r.skillLabel||r.skillCode)+' · '+r.level).join('; ')}</p>}</div>)}</section>)}</Card>}
            {!['closed','cancelled'].includes(wo.status)&&can.close&&!wo.closureFeedback?.at&&(wo.earlyClosureRequest?.at||['completed','verified'].includes(wo.status))&&<Card className="space-y-2"><h2 className="font-semibold">Closure feedback</h2><p className="text-sm text-soft">Record closure reason, schedule, actual work dates and applicable machine downtime.</p><Button onClick={()=>open('closure_feedback')}>Record closure feedback</Button></Card>}
            {!!wo.closureFeedback?.at&&<Card className="space-y-2"><h2 className="font-semibold">Closure feedback</h2><p className="text-sm">{wo.closureFeedback.byName} · {new Date(wo.closureFeedback.at).toLocaleString()}</p><MntCompactPoint title="Closure reason" detail={wo.closureFeedback.reason}/>{[['Scheduled start',wo.closureFeedback.scheduledStartAt],['Scheduled end',wo.closureFeedback.scheduledEndAt],['Actual start',wo.closureFeedback.actualStartAt],['Actual end',wo.closureFeedback.actualEndAt],['Machine stop',wo.closureFeedback.machineStopAt],['Machine restart',wo.closureFeedback.machineStartAt]].filter((x)=>x[1]).map(([label,value])=><div key={label} className="flex justify-between gap-2 text-sm"><span>{label}</span><b>{new Date(value).toLocaleString()}</b></div>)}{wo.closureFeedback.downtimeMinutes!=null&&<p className="text-sm">Machine downtime: {Number(wo.closureFeedback.downtimeMinutes).toFixed(1)} min</p>}{wo.closureFeedback.rcaRequired&&<p className="text-sm font-semibold">{wo.closureRca?.at?'RCA verified · '+wo.closureRca.documentId:'Awaiting RCA'}</p>}{!['closed','cancelled'].includes(wo.status)&&can.close&&wo.closureFeedback.rcaRequired&&!wo.closureRca?.at&&<><p className="text-xs text-soft">Publish an RCA linked to this work order in Documents & Records. Select the completed document to continue.</p>{(data.closureRcaDocuments||[]).map((d:MntData)=><Button key={d.id} variant="secondary" busy={busy} onClick={()=>void run('confirm_closure_rca',{documentId:d.id})}>{d.title} · Confirm RCA</Button>)}</>}</Card>}
            {dialog?.kind==='closure_feedback'&&<MntDialog title="Closure feedback" onClose={()=>setDialog(null)}><ClosureFeedbackForm wo={wo} started={closureStarted} breakdown={!!data.closureBreakdown} actor={data.currentUserName||data.currentUserId} busy={busy} onSave={async feedback=>{if(await run('record_closure_feedback',{feedback}))setDialog(null);}}/>{failure&&<MntGateHint message={failure}/>}</MntDialog>}
            {reviewTab==='status'?<MntStatusReview data={data} onRefresh={reload} onGo={jump}/>:<>
            {wo.executionMode==='confirmed_request'&&wo.source!=='preventive_maintenance'&&!wo.pmPlanningScope&&<OrderAssessmentHeader key={wo.code+':'+(wo.assessedAt||'new')} wo={wo} cycle={data.maintenanceCycle} options={data.assemblyOptions||[]} can={false} testOverride={!!data.testModeOverride} onDone={reload}/>}
            {wo.workflowCode&&<Card className="space-y-2"><p className="text-xs text-soft">Operational state · {wo.workflowStatusCode||wo.workflowCode}</p><p className="font-semibold">{wo.workflowLabel}</p><p className="text-sm text-soft">Since {wo.workflowSince?new Date(wo.workflowSince).toLocaleString():'—'}</p>{wo.workflowReason&&<MntCompactPoint title="Current state details" detail={wo.workflowReason}/>}<details><summary className="cursor-pointer text-sm font-semibold">State transition history ({(wo.workflowTransitions||[]).length})</summary><ol className="mt-2 space-y-2">{[...(wo.workflowTransitions||[])].reverse().map((e:MntData,i:number)=><li key={i} className="border-l-2 border-line pl-3 text-sm"><p className="font-medium">{e.from?(e.fromStatusCode||e.from)+' → ':''}{e.toStatusCode||e.to} · {e.label}</p><p className="text-xs text-soft">{new Date(e.at).toLocaleString()} · {e.byName||e.by} · {e.source}</p>{e.reason&&<MntCompactPoint detail={e.reason}/>}</li>)}</ol></details></Card>}
            {executedBreakIn&&data.executedBreakIn&&<BreakInLifecycle wo={wo} info={data.executedBreakIn} onConfirmUsage={()=>open('break_in_usage')} onSubmitCost={()=>{open('break_in_cost');setForm({reason:''});}}/>}
            {retrospective&&<Card className="space-y-2"><h2 className="font-semibold">Work completed at request review</h2><p className="text-sm text-soft">Planning, resource preparation and maintenance window are not applicable. This record does not certify prior safety authorization.</p><p className="text-sm">Actual completion: {wo.directCompletion?.performedDate} · {wo.directCompletion?.durationMinutes} minutes</p><p className="text-sm">Performed by: {wo.directCompletion?.executor?.name} · {wo.directCompletion?.executor?.role}</p><p className="text-sm">Work performed: {wo.directCompletion?.reportedWork}</p><p className="text-sm">Maintenance type: {wo.maintenanceTypeLabel}</p><p className="text-sm">Failure mode: {wo.directCompletion?.failureModeLabel} · Cause: {wo.directCompletion?.causeLabel}</p><p className="text-sm">Solution: {(wo.directCompletion?.solutions||[]).map((s:MntData)=>s.label).join('; ')}</p><p className="text-sm text-soft">No spare parts or services declared. Labour valuation is separate from recorded time.{wo.finalCost?.pendingLabourValuation?' Labour valuation pending approved rate.':''}</p></Card>}
            {failure && <MntGateHint message={failure} />}
            {message && <Alert tone="info">{message}</Alert>}
            {can.earlyClose&&data.earlyClosure&&<Card className="space-y-2"><h2 className="font-semibold">Close work order at current stage</h2>{data.earlyClosure.procurementRequested?<><p className="text-sm font-medium">Awaiting procurement cancellation. Outstanding POs: {data.earlyClosure.blocked.join(', ')||'final closure checks'}. No new work or procurement may proceed.</p>{!data.earlyClosure.blocked.length&&<Button variant="secondary" busy={busy} onClick={()=>void run('retry_procurement_closure',{})}>Retry final closure checks</Button>}</>:data.earlyClosure.blocked.length?<><p className="text-sm text-soft">Committed or shared POs: {data.earlyClosure.blocked.join(', ')}.</p>{!!data.earlyClosure.hard?.length&&<Alert tone="warn">Shared, received or otherwise committed orders require reconciliation in procurement: {data.earlyClosure.hard.join(', ')}. They cannot be automatically cancelled.</Alert>}{!!data.earlyClosure.procurement?.length&&<Button variant="secondary" onClick={()=>open('notify_procurement_cancel')}>Notify procurement to cancel PO</Button>}</>:<><p className="text-sm text-soft">{data.earlyClosure.started?'Record and reconcile actual work, then obtain safety sign-off. Unstarted tasks will remain unperformed.':'Uncommitted purchase requirements, requisitions and unreleased POs will be cancelled; reservations will be released. Unstarted scope will remain unperformed.'}</p>{data.earlyClosure.started?(data.earlyClosure.requested?<p className="text-sm font-medium">Early closure requested. Complete actual feedback, reconciliation and safety sign-off below.</p>:<Button variant="secondary" onClick={()=>void beginEarlyClosure()}>Close Work Early</Button>):<Button variant="secondary" onClick={()=>void beginEarlyClosure()}>Close Work Early</Button>}</>}</Card>}
            {wo.closureMode==='early'&&<Card className="space-y-1"><p className="font-semibold">Closed early · {wo.earlyClosure?.outcome==='not_started'?'Work not started':'Work stopped'}</p><p className="text-sm">{wo.earlyClosure?.note}</p><p className="text-xs text-soft">Unperformed tasks: {wo.earlyClosure?.skippedTaskIds?.length||0}</p></Card>}
            <div className="flex flex-wrap gap-2">
                {can.cancel && !can.earlyClose && (
                    <Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => open('cancel_order')}>
                        Cancel work order
                    </Button>
                )}


                {can.plan&&wo.status==='released'&&<div id="mnt-return-plan" tabIndex={-1}><Button variant="secondary" onClick={()=>open('return_to_planning')}>Return to planning / change dates</Button></div>}
                {wo.source!=='preventive_maintenance'&&can.plan &&
                    !wo.assessmentTasksAt && tasks.length > 0 &&
                    ['planning','plan_ready','released'].includes(wo.status) &&
                    !Object.values(wo.taskExecution || {}).some((e: any) => e.startedAt) && (
                        <Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => open('reassess')}>
                            Controlled reassessment
                        </Button>
                    )}
            </div>
            <div id="mnt-planning" tabIndex={-1}/>
            {wo.source==='preventive_maintenance'&&data.pmPlanningBlocker&&<Alert tone='warn'>Planning incomplete · {data.pmPlanningBlocker}</Alert>}
            {data.readinessModel && !(wo.source==='preventive_maintenance'&&wo.pmPlanningScope?.source==='published_catalogue'&&['planning','plan_ready'].includes(wo.status)) && (
                <ReadinessOverview code={code} model={data.readinessModel} library={data.manualLibrary || {}} canPlan={!!can.plan} windowId={wo.windowId || ''} status={wo.status} onChanged={reload} />
            )}
            {data.postingPlanView&&wo.source!=='preventive_maintenance'&&(wo.assessmentReady??wo.assessmentReviewCurrent)&&['planning','plan_ready','released','scheduled','in_progress'].includes(wo.status)&&<div id="mnt-wo-posting" tabIndex={-1} className="scroll-mt-28"><MntPostingPlan key={(data.postingPlanView.plan?.verifiedAt||'')+String(wo.assessmentTasksVersion)} code={code} view={data.postingPlanView} canPlan={!!can.plan&&['planning','plan_ready'].includes(wo.status)} onDone={reload}/></div>}
            {tasks.length > 0 && (wo.assessmentReady??wo.assessmentReviewCurrent) && data.checklist && (
                wo.source==='preventive_maintenance'&&wo.pmPlanningScope?.source==='published_catalogue'&&['planning','plan_ready'].includes(wo.status)&&can.plan&&wo.initialScheduledStart&&(wo.pmOccurrences||[]).length?<div className='space-y-3'><Card><p className='font-semibold'>Preventive maintenance planning</p><p className='text-xs text-soft'>Plan by called schedule. Routine resources, safety references and dates are handled in the simplified plan.</p><PmWorkOrderSchedulePicker wo={wo} schedules={data.pmPendingScheduleIds||[]} onDone={reload}/></Card><details><summary className='text-sm text-soft cursor-pointer'>Advanced readiness / exceptional resource or approval issues</summary><MntReadiness code={code} onGo={jump} canConfirm={!!can.confirmReadiness} onOpenWindow={data.windowReady?openWindows:undefined} wo={wo} cycle={data.maintenanceCycle} checklist={data.checklist} canPlan={!!can.plan} testModeOverride={!!data.testModeOverride} currency={data.currency || ''} onDone={reload} onReadinessConfirmed={can.schedule&&wo.source!=='preventive_maintenance'?()=>navigate('organization_admin/maintenance_windows/schedule-'+code):undefined} /></details></div>:<MntReadiness code={code} onGo={jump} canConfirm={!!can.confirmReadiness} onOpenWindow={data.windowReady?openWindows:undefined} wo={wo} cycle={data.maintenanceCycle} checklist={data.checklist} canPlan={!!can.plan} testModeOverride={!!data.testModeOverride} currency={data.currency || ''} onDone={reload} onReadinessConfirmed={can.schedule&&wo.source!=='preventive_maintenance'?()=>navigate('organization_admin/maintenance_windows/schedule-'+code):undefined} />
            )}
            <div id="mnt-assessment-review" tabIndex={-1}/>
            {!windowFree&&tasks.length>0&&wo.assessmentApprovalRequired!==false&&<Card className={'space-y-3 '+(wo.assessmentReviewCurrent?'border-emerald-500 bg-emerald-500/10':'border-amber-500 bg-amber-500/10')}>
                <p className="font-semibold">Independent work assessment review · {wo.assessmentReviewCurrent?'Approved':'Action required'}</p>
                <p className="text-sm">{wo.assessmentReviewCurrent?'Approved by '+(wo.assessmentReview.name||'reviewer'):'Awaiting approval of current activity assessment'}</p>
                {wo.assessmentReview?.note&&<p className="text-sm text-soft">Review notes: {wo.assessmentReview.note}</p>}
                {wo.status==='planning'&&can.reviewAssessment&&<div className="space-y-2">
                    <TextArea label='Technical verification / correction notes (minimum 10 characters)' className='mt-1' rows={3} value={assessmentReviewNote} onChange={e=>setAssessmentReviewNote(e.target.value)}/>
                    <div className="flex flex-wrap gap-2">
                        <Button testOverride={!!data.testModeOverride} busy={busy} disabled={assessmentReviewNote.trim().length<10} onClick={async()=>{if(await legacy('review_assessment',{note:assessmentReviewNote}))setAssessmentReviewNote('');}}>Approve assessment</Button>
                        <Button testOverride={!!data.testModeOverride} variant="secondary" busy={busy} disabled={assessmentReviewNote.trim().length<10} onClick={async()=>{if(await legacy('return_assessment',{note:assessmentReviewNote}))setAssessmentReviewNote('');}}>Return for correction</Button>
                    </div>
                </div>}
            </Card>}
            {wo.source!=='preventive_maintenance'&&!windowFree&&tasks.length>0&&wo.assessmentApprovalRequired===false&&<p className="text-sm text-soft">Independent assessment approval is not required by this work order's governance policy.</p>}
            {!tasks.length ? (
                <Card>
                    <p>{wo.source==='preventive_maintenance'?'Catalogue PM planning scope is not initialized. Open the PM planning dashboard to move eligible legacy drafts directly to planning.':'Technical task assessment is required before planning and execution.'}</p>
                    {(wo.tasks?.length || wo.spares?.length) > 0 && (
                        <details className="mt-3">
                            <summary>Previous maintenance record</summary>
                            <pre className="mt-2 overflow-auto whitespace-pre-wrap text-xs">
                                {JSON.stringify({ tasks: wo.tasks, spares: wo.spares, services: wo.services, tools: wo.tools }, null, 2)}
                            </pre>
                        </details>
                    )}
                </Card>
            ) : (
                <div className="space-y-3">
                    <TaskMenu
                        tasks={tasks}
                        current={task}
                        executions={wo.taskExecution || {}}
                        onPick={(id) => {
                            setSelected(id);
                            setTab('Details');
                        }}
                    />
                    <Card className="min-w-0 space-y-4">
                        <div>
                            <p className="font-mono text-xs font-semibold text-brandsoft">{task.code || 'ASSMTASK_' + (tasks.indexOf(task) + 1)}</p>
                            <h2 className="text-lg font-semibold">{task.title || task.description}</h2>
                            <p className="text-xs text-soft">
                                {retrospective?'Actual work · no prospective plan':executedBreakIn?`Executed break-in · ${task.hours} h`:`${task.priority || 'normal'} priority · ${task.hours} estimated hours`}
                            </p>
                        </div>
                        <div id="mnt-task-section" tabIndex={-1} className="scroll-mt-28"><StepNav label="Task sections" noun="Section" current={tab} onChange={v=>{setTab(v);if(v==='Execution'&&pmOccurrence)setPmFull(true);}}
                            steps={(windowFree?['Details','Execution']:['Details', 'Spares', 'Services', 'Personnel', 'Tools', 'Equipment', 'Risk assessment', 'Execution']).map((s) => ({ key: s, label: s })).filter(s=>s.key!=='Execution'||!pmOccurrence||pmCanStart||!!startGate?.signature||!!execution.startedAt||!!execution.status)} /></div>
                        {!data.windowReady&&data.checklist&&wo.assessmentReady&&['planning','plan_ready'].includes(wo.status)&&tab!=='Details'&&
                            <Button variant="secondary" onClick={()=>jump('mnt-readiness-actions')}>Back to readiness</Button>}
                        {tab === 'Details' && (retrospective?<p className="whitespace-pre-wrap">{task.description}</p>:<Details task={task}/>)}
                        {tab==='Spares'&&!retrospective&&!!task.spares?.length&&<WorkOrderVouchers key={wo.updatedAt||message} code={code}/>}
                        {tab === 'Risk assessment' && <><RiskDownload code={code} title={wo.title} equipment={equipmentText(placeOf(wo))} tasks={tasks} display={data.riskDisplay}/>
                            <MntRiskTable risks={task.risk || []} display={data.riskDisplay} /></>}
                        {tab === 'Spares' && (
                            <div className="space-y-3">
                                {(task.spares || []).map((s: MntData) => {
                                    const r = data.readiness.items.find((r: MntData) => r.taskId === task.id && r.spareId === s.id) || {},
                                        p = planning[s.id] || {};
                                    const editable = can.plan && ['planning', 'plan_ready', 'released', 'scheduled', 'in_progress'].includes(wo.status) && !execution.startedAt;
                                    const view=data.postingPlanView,gl=view?.spares?.find((line:MntData)=>line.key===task.id+':'+s.id);
                                    const toBuy=r.available==null?null:Math.max(0,(r.shortage??s.qty)-Math.max(0,r.available));
                                    const hasCode = !!(p.materialId || ['warehouse', 'material'].includes(s.source));
                                    return (
                                        <section key={s.id} id={'mnt-resource-'+s.id} tabIndex={-1} className="min-w-0 scroll-mt-28 space-y-3 rounded-xl border border-line p-4">
                                            <div className="flex flex-wrap items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <h3 className="break-words font-semibold">{s.description}</h3>
                                                    <p className="text-xs text-soft">
                                                        {SOURCE_LABEL[s.source] || s.source} · required {s.qty} {unitLabel(s.uom)}
                                                        {s.requiredDate ? ' by ' + s.requiredDate : ''}
                                                    </p>
                                                </div>
                                                {r.status==='shortage'&&toBuy===0?<span className="rounded-full border border-line bg-page px-2 py-1 text-xs font-semibold">Ready to reserve</span>:<ResourceStatus status={r.status} />}
                                            </div>
                                            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                                                {[
                                                    ['Usable in warehouse', r.available ?? '—'],
                                                    ['Reserved / issued', r.reserved ?? 0],
                                                    ['Stock shortfall', toBuy??'—'],
                                                    ['Unit cost', typeof r.unitCost === 'number' ? `${r.priceSource?.currency ? r.priceSource.currency + ' ' : ''}${r.unitCost.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : 'No price yet'],
                                                ].map(([k, v]) => (
                                                    <div key={k} className="min-w-0">
                                                        <p className="truncate text-xs text-muted">{k}</p>
                                                        <p className="mt-1 font-semibold tabular-nums">{v}</p>
                                                    </div>
                                                ))}
                                            </div>
                                            {gl&&<div className="space-y-1 rounded-lg border border-line p-3 text-sm">
                                                <p className="font-semibold">GL {gl.glCode||'account required'} {gl.glName}</p>
                                                <p>{view.current?'Confirmed':'Pending confirmation'} · {view.plan?.split?.map((c:MntData)=>[c.code,c.name,c.pct+'%'].join(' ')).join(' · ')||[view.costCenter.code,view.costCenter.name].join(' ')}</p>
                                                {can.plan&&['planning','plan_ready'].includes(wo.status)&&<Button variant="secondary" className="h-auto min-h-11 py-2" onClick={()=>document.getElementById('mnt-wo-posting')?.scrollIntoView({block:'start'})}>Review cost center and GL</Button>}
                                            </div>}
                                            {r.priceSource?.label && (
                                                <p className={`rounded-lg px-2 py-1 text-xs ${r.priceSource.agreement ? 'border border-sky-500/40 bg-sky-500/10' : 'text-soft'}`}>
                                                    Priced from {r.priceSource.label}
                                                    {typeof r.priceSource.agreementPrice === 'number' && typeof r.priceSource.standardPrice === 'number' && r.priceSource.standardPrice > r.priceSource.agreementPrice
                                                        ? ` · saves ${(r.priceSource.standardPrice - r.priceSource.agreementPrice).toLocaleString(undefined, { maximumFractionDigits: 2 })} per unit against the standard price ${r.priceSource.standardPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}`
                                                        : ''}
                                                    .
                                                </p>
                                            )}
                                            {(s.specifications || s.function) && (
                                                <p className="break-words text-sm text-soft">
                                                    {s.function ? 'Function: ' + s.function + '. ' : ''}
                                                    {s.specifications}
                                                </p>
                                            )}
                                            {r.supply?.kind === 'replenishment' && (
                                                <p className="text-xs text-soft">Shortage of {r.supply.qty} is covered by the open replenishment {r.supply.requirementId}; no second purchase was raised.</p>
                                            )}
                                            <FulfilmentTrack procurement={r.procurement} onOpen={(id) => navigate('organization_admin/purchase_requirements/' + id)} />
                                            {p.candidateId && !p.materialDraftId && (
                                                <p className="text-xs text-amber-500">
                                                    Material candidate queued for Materials Master review ({String(p.status || 'pending').replaceAll('_', ' ')}).
                                                </p>
                                            )}
                                            {p.materialDraftId && !p.materialId && (
                                                <button className="text-sm underline" onClick={() => navigate('organization_admin/material_catalog')}>
                                                    Material draft {p.materialDraftId} in approval
                                                </button>
                                            )}
                                            {editable && (
                                                <div className="flex flex-wrap gap-2">
                                                    {hasCode && r.shortage > 0 && !['awaiting_procurement', 'linked_replenishment', 'received_reserve'].includes(r.status) && (
                                                        <Button testOverride={!!data.testModeOverride} onClick={() => open('secure_spare', s, p)}>
                                                            {r.status === 'awaiting_verification' ? 'Verify and submit requirement' : 'Secure spare'}
                                                        </Button>
                                                    )}
                                                    {r.status === 'received_reserve' && (
                                                        <Button testOverride={!!data.testModeOverride} busy={busy} onClick={() => run('reserve', { taskId: task.id, resourceId: s.id,createSlip:true })}>
                                                            Reserve received stock and create slip
                                                        </Button>
                                                    )}
                                                    {!hasCode && (
                                                        <Button testOverride={!!data.testModeOverride} disabled={!!p.materialDraftId} onClick={() => open('candidate', s, p)}>
                                                            Send for material creation
                                                        </Button>
                                                    )}
                                                    {!hasCode && !p.materialDraftId && (
                                                        <Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => open('match_spare', s, p)}>
                                                            Match an approved stock material
                                                        </Button>
                                                    )}
                                                </div>
                                            )}
                                        </section>
                                    );
                                })}
                                {!task.spares?.length && <p>No spare requirements for this task.</p>}
                            </div>
                        )}
                        {tab === 'Services' && (
                            <div className="space-y-3">
                                {(task.services || []).map((s: MntData) => {
                                    const p = planning[s.id] || {},
                                        r = data.readiness.items.find((x: MntData) => x.taskId === task.id && x.serviceId === s.id) || {};
                                    const editable = can.plan && ['planning', 'plan_ready', 'released', 'scheduled', 'in_progress'].includes(wo.status) && !execution.startedAt;
                                    return (
                                        <section key={s.id} id={'mnt-resource-'+s.id} tabIndex={-1} className="min-w-0 scroll-mt-28 space-y-3 rounded-xl border border-line p-4">
                                            <div className="flex flex-wrap items-start justify-between gap-2">
                                                <h3 className="min-w-0 break-words font-semibold">{s.description}</h3>
                                                <ResourceStatus status={r.status || 'awaiting_sourcing'} />
                                            </div>
                                            <OrderedStepReview label='Scope' values={legacySteps(s.scopeSteps,s.scope,s.instructions)}/>{(s.justification||s.justificationReasons?.length>0)&&<div className="rounded-lg bg-page p-2 text-sm"><p className="font-medium">External service justification</p><p>{serviceJustificationLabels(s.justificationReasons)}</p><p className="whitespace-pre-wrap break-words">{s.justification}</p>{!!s.missingSkillCodes?.length&&<p>Missing skills: {(s.skillRequirements||[]).filter((r:MntData)=>s.missingSkillCodes.includes(r.skillCode)).map((r:MntData)=>r.skillLabel||r.skillCode).join('; ')}</p>}</div>}{s.specialistRequired&&<div className="text-sm text-soft"><p>External specialist support</p>{s.skillRequirements?.map((r:MntData)=><p key={r.skillCode}>{r.skillLabel||r.skillCode} · {r.level}</p>)}</div>}
                                            <dl className="grid gap-2 text-sm sm:grid-cols-2">
                                                {[
                                                    ['Deliverables', s.deliverables],
                                                    ['Acceptance', s.acceptanceCriteria],
                                                    ['Competencies', s.qualifications],['Certifications',s.certifications],
                                                    ['People / duration', `${s.personnel ?? '—'} people · ${s.durationHours ?? '—'} h · qty ${s.quantity ?? 1}`],
                                                    ['Planned execution date', p.executionDate||s.executionDate],
                                                    ['Estimated service cost', p.expectedCost??s.expectedCost??'Not estimated'],
                                                    ['Supplier', p.sourcing ? `${p.sourcing.supplierCategoryLabel}${p.sourcing.preferredVendorName ? ' · ' + p.sourcing.preferredVendorName : ' · onboarding requested (' + (p.sourcing.suggestedVendor || '') + ')'}` : s.supplierCategoryLabel || s.supplierCategory || 'Not confirmed'],
                                                ].map(([k, v]) => (
                                                    <div key={k} className="min-w-0 rounded-lg bg-page p-2">
                                                        <dt className="text-xs text-muted">{k}</dt>
                                                        <dd className="break-words">{v || '—'}</dd>
                                                    </div>
                                                ))}
                                            </dl>
                                            <FulfilmentTrack procurement={r.procurement} onOpen={(id) => navigate('organization_admin/purchase_requirements/' + id)} />
                                            {p.status === 'secured' && <p className="text-xs text-soft">Secured on {p.poId} line {p.lineNo}{p.vendorName ? ' · ' + p.vendorName : ''} · ready {p.readyAt}</p>}
                                            {editable && (
                                                <div className="flex flex-wrap gap-2">
                                                    {!p.requirementId && (
                                                        <Button testOverride={!!data.testModeOverride} variant={p.sourcing ? 'secondary' : 'primary'} onClick={() => open('service_sourcing', s, p)}>
                                                            {p.sourcing ? 'Change supplier' : 'Choose supplier'}
                                                        </Button>
                                                    )}
                                                    {p.sourcing && !p.requirementId && (
                                                        <Button testOverride={!!data.testModeOverride} onClick={() => open('procure', s, p)}>Raise purchase requirement</Button>
                                                    )}
                                                    {p.requirementId && p.status !== 'secured' && (
                                                        <Button testOverride={!!data.testModeOverride} variant={r.orderReady ? 'primary' : 'secondary'} onClick={() => open('secure_service', s, { ...p, item: r })}>
                                                            Confirm service order
                                                        </Button>
                                                    )}
                                                </div>
                                            )}
                                        </section>
                                    );
                                })}
                                {task.externalResource?.type&&<section className="rounded-xl border border-line p-3 space-y-2"><h3 className="font-semibold">External specialist support</h3><p className="text-sm">{task.externalResource.persons} people · {task.externalResource.hours??'—'} hours per person</p><p className="text-sm text-soft">{task.externalResource.notes}</p>{task.externalResource.skillRequirements?.map((r:MntData)=><p key={r.skillCode} className="text-sm">{r.skillLabel||r.skillCode} · {r.level}</p>)}<p className="text-xs text-soft">Bought at planning: raise the purchase requirement, link the approved order, then confirm availability in the Planning Readiness Checklist.</p></section>}{!task.services?.length&&!task.externalResource?.type && <p>No external services for this task.</p>}
                            </div>
                        )}
                        {tab === 'Personnel' && (
                            <div className="space-y-3">
                                {can.plan &&
                                    ['planning', 'plan_ready', 'released', 'scheduled', 'in_progress'].includes(wo.status) &&
                                    !execution.startedAt && (
                                        <Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => open('allocate', {}, planning.allocation || {})}>
                                            Allocate personnel
                                        </Button>
                                    )}
                                <p>
                                    {task.persons} people {!task.skillCodes?.length&&task.skills?' · '+task.skills:''}{Array.isArray(task.internalRoleRequirements)&&task.internalRoleRequirements.map((r:MntData)=><span key={r.roleCode} className='block text-xs text-soft'>{r.roleLabel||r.roleCode} · {r.persons} people × {Number(r.hours).toFixed(1)} hours</span>)}
                                </p>
                                {wo.taskStandardSnapshots?.[task.id]&&<MntStandardHistory key={wo.code+':'+task.id} code={wo.code} taskId={task.id} standard={wo.taskStandardSnapshots[task.id]}/>}
                                <section className='rounded-xl border border-line p-3 text-sm space-y-1'><b>Planning overhead</b>{(planning.allocation?.overheadRoles??task.overheadRoles??[]).map((r:MntData)=><p key={r.roleCode}>{r.roleLabel||r.roleCode} · {r.persons} × {Number(r.hours).toFixed(1)} h · {(Number(r.persons)*Number(r.hours)).toFixed(1)} person-hours</p>)}{!(planning.allocation?.overheadRoles??task.overheadRoles??[]).length&&<p className='text-soft'>No additional overhead resources.</p>}</section>
                                {planning.allocation?.taskRoles?.map((r:MntData)=><p className="text-sm" key={r.key}>{r.task} · {r.roleLabel} · {r.personnel.map((id:string)=>data.people.find((p:MntData)=>p.id===id)?.name||id).join(', ')}</p>)}
                                {!!task.skillCodes?.length&&<SkillFit skills={data.skillFit?.[task.id]} people={data.people} ids={planning.allocation?.personnel||[]}/>}
                                {!!planning.allocation?.coachingSkillCodes?.length&&<div className="rounded-xl border border-line p-3 text-sm"><p className="font-semibold">Coaching on this task</p>{planning.allocation.trainingRequirements?.map((t:MntData)=><p key={t.uid+t.skillCode} className="break-words">{t.label} · {[t.uid,...t.supervisorUids].map((id,i)=>(i===0?'Learner ':i===1?'Coach ':'')+(data.people.find((p:MntData)=>p.id===id)?.name||id)).join(', ')}</p>)}</div>}
                                <p>
                                    Allocated:{' '}
                                    {(planning.allocation?.personnel || [])
                                        .map((id: string) => data.people.find((p: MntData) => p.id === id)?.name || id)
                                        .join(', ') || 'Pending'}
                                </p>
                            </div>
                        )}
                        {(tab==='Tools'||tab==='Equipment')&&<MntResourceBooking key={task.id+':'+tab} code={code} kind={tab} task={task as any} planning={planning} canPlan={!!can.plan&&!execution.startedAt&&['planning','plan_ready','released','scheduled','in_progress'].includes(wo.status)} onRun={run} onRefresh={reload}/>}
                        {tab === 'Execution' && (
                            <div className={focused?'mnt-full-screen fixed inset-0 z-[80] overflow-y-auto overscroll-contain bg-page text-ink pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]':'space-y-4'}>
                                {pmOccurrence&&<div className={focused?'sticky top-0 z-10 border-b border-line bg-panel px-4 py-3 shadow-sm':'rounded-xl border border-line bg-panel p-3'}>
                                  <div className="mx-auto flex max-w-3xl items-center gap-3"><Button variant="secondary" aria-label={focused?'Exit full screen':'Open full screen'} onClick={()=>setPmFull(v=>!v)}>{focused?<ArrowLeft size={18}/>:<Maximize2 size={18}/>}</Button><div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase tracking-wide text-brandsoft">Preventive maintenance · {wo.code}</p><h2 className="truncate font-semibold text-lg">{task.title||task.description}</h2><p className="truncate text-xs text-soft">{locationPath(placeOf(wo))||wo.assetTag}</p></div><span className={'shrink-0 rounded-full px-2 py-1 text-xs font-semibold '+(execution.status==='in_progress'?'bg-emerald-500/15 text-emerald-600':'bg-brand/10 text-brandsoft')}>{(execution.status||'not_started').replaceAll('_',' ')}</span></div>
                                </div>}
                                <div className={focused?'mx-auto max-w-3xl space-y-4 px-4 py-4':'space-y-4'}>
                                {pmOccurrence&&<><section className={'rounded-2xl border bg-panel p-4 space-y-3 '+(data.testModeOverride?'border-2 border-blue-500':'border-line')}><div className="flex items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-semibold"><Clock3 size={18}/> Actual execution time</h3><span className="text-xs text-soft">{Math.round(Number(task.hours||0)*60)} min planned</span></div><div className="grid grid-cols-2 gap-2">{[['Actual start',execution.startedAt],['Actual end',execution.pmTiming?.actualEndAt||execution.physicalFinishedAt||execution.completedAt]].map(([label,value])=><div key={label} className="rounded-xl border border-line bg-page p-3"><p className="text-xs text-soft">{label}</p><p className="mt-1 text-sm font-semibold break-words">{pmStamp(value)}</p></div>)}</div>{execution.pmTiming&&<p className="text-sm font-semibold">{execution.pmTiming.actualMinutes} min · {({duration:'Entered duration',start_end:'Start and end entered',start_duration:'Start and duration entered',end_duration:'End and duration entered'} as Record<string,string>)[execution.pmTiming.mode]||'Timestamp confirmed'}{execution.pmTiming.adjustedAt?' · corrected':''}</p>}<p className="text-xs text-soft">Start and end are saved timestamps, not a running timer. Ending physical work does not submit feedback or close the order.</p></section><details className="rounded-xl border border-line bg-panel p-3"><summary className="cursor-pointer font-semibold text-sm">Task instructions and safety requirements</summary><div className="mt-3 space-y-3"><Details task={task}/><MntRiskTable risks={task.risk||[]}/></div></details>{failure&&focused&&<MntGateHint message={failure}/>}</>}
                                {!windowFree&&(pmOccurrence?<details className="rounded-xl border border-line bg-panel p-3"><summary className="cursor-pointer text-sm font-semibold">Personal labour time (separate)</summary><MntPersonalTime key={wo.code+':'+task.id} woCode={wo.code} taskId={task.id}/></details>:<MntPersonalTime key={wo.code+':'+task.id} woCode={wo.code} taskId={task.id}/>)} 
                                <p className="text-sm">
                                    Status: {execution.status?.replaceAll('_', ' ') || 'Not started'}
                                    {execution.blockReason ? ' · ' + execution.blockReason : ''}
                                </p>
                                {!pmOccurrence&&<p className="text-xs text-soft">
                                    {retrospective?'Actual work date: '+execution.performedDate+' · '+execution.actualMinutes+' minutes':`Actual start: ${execution.startedAt || 'Pending'} · Completion: ${execution.completedAt || 'Pending'}`}
                                </p>}
                                {pmOccurrence&&<div className="space-y-2 rounded-lg border border-line p-3">{pmHandovers.length>0&&<div className="space-y-1"><p className="font-semibold text-sm">Task handover history</p>{pmHandovers.map((h,i)=><p key={i} className="text-xs text-soft">{h.at} · {h.byName} · {h.kind==='handover'?h.note+' · Equipment/safety: '+h.safety:'Acknowledged'}</p>)}</div>}{can.execute&&!['closed','cancelled'].includes(wo.status)&&!wo.safetySignoff&&!wo.earlyClosureRequest&&!['completed','partial','not_executed','in_progress'].includes(execution.status)&&<div className="flex gap-2 flex-wrap">{lastHandover?.kind==='handover'?<Button variant="secondary" onClick={()=>run('pm_ack_handover',{taskId:task.id})}>Acknowledge handover</Button>:<Button variant="secondary" onClick={()=>open('pm_handover')}>Record handover</Button>}</div>}<p className="font-semibold">Required machine state: {pmOccurrence.requiredMachineState==='non_run'?'Non-running':'Running'}</p><p className="text-sm text-soft">Expected result: {pmOccurrence.endState}</p>{pmException?.status==='open'&&<Alert tone="warn">Equipment not in planned state: {pmException.reason}. Do not execute. Planner resolution required.</Alert>}{pmException?.status==='resolved'&&<p className="text-xs text-soft">Exception resolved: {pmException.resolution}</p>}{!['closed','cancelled'].includes(wo.status)&&!wo.safetySignoff&&!wo.earlyClosureRequest&&!['completed','partial','not_executed','awaiting_feedback'].includes(execution.status)&&<div className="flex flex-wrap gap-2">{can.execute&&pmException?.status!=='open'&&<Button variant="secondary" onClick={()=>open('pm_report_machine_state')}>Equipment not in planned state</Button>}{can.plan&&pmException?.status==='open'&&<Button variant="secondary" onClick={()=>open('pm_resolve_machine_state')}>Resolve equipment exception</Button>}{can.close&&!execution.startedAt&&(!execution.status||execution.status==='not_started')&&['scheduled','in_progress'].includes(wo.status)&&<Button variant="secondary" onClick={()=>open('pm_close_unexecuted')}>Close task as not executed</Button>}</div>}</div>}
                                {!windowFree&&!retrospective&&!wo.safetySignoff&&!wo.earlyClosureRequest&&!['completed','closed','cancelled'].includes(wo.status)&&
                                    (!execution.status||['not_started','blocked'].includes(execution.status))&&
                                    <TaskChecks key={task.id+':'+startGate?.signature} gate={startGate} test={!!data.testModeOverride} taskId={task.id} run={run} busy={busy}/>}
                                {!windowFree&&!retrospective&&<MntTaskSteps steps={taskSteps(task)} execution={execution} me={data.currentUserId} canCheck={!!can.execute&&!wo.safetySignoff&&!['closed','cancelled'].includes(wo.status)} busy={busy} testOverride={!!data.testModeOverride}
                                    onCheck={(step,stepTitle,done,minutes)=>run('task_step_check',{taskId:task.id,step,stepTitle,done,...(done?{minutes}:{})})}/>}
                                {can.execute && !wo.safetySignoff && !['closed', 'cancelled'].includes(wo.status) && (
                                    <div className="flex flex-wrap gap-2">
                                        
                                        {!pmOccurrence&&!windowFree&&!wo.earlyClosureRequest&&pmException?.status!=='open'&&(!execution.status||execution.status==='blocked') && (
                                            <Button testOverride={!!data.testModeOverride} busy={busy} disabled={!startGate?.canStart} onClick={() => pmOccurrence?open('pm_start_task'):run('start_task', { taskId: task.id })}>
                                                {execution.status === 'blocked' ? 'Resume task' : 'Start task'}
                                            </Button>
                                        )}
                                        {!pmOccurrence&&!windowFree&&execution.status==='in_progress'&&<Button testOverride={!!data.testModeOverride} variant="secondary" busy={busy} disabled={execution.stepChecksRequired===true&&stepsOpen>0} title={execution.stepChecksRequired===true&&stepsOpen>0?stepsOpen+' step(s) still to check':undefined} onClick={()=>run('finish_task_execution',{taskId:task.id})}>Physical work complete{execution.stepChecksRequired===true&&stepsOpen>0?` · ${stepsOpen} step${stepsOpen===1?'':'s'} open`:''}</Button>}
                                        {!windowFree&&(pmException?.status!=='open'||pmOccurrence&&execution.status==='blocked')&&['in_progress', 'blocked','awaiting_feedback'].includes(execution.status) && (
                                            <>
                                                {!pmOccurrence&&<Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => open('feedback')}>
                                                    Record completion feedback
                                                </Button>}
                                                {execution.status!=='awaiting_feedback'&&<Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => open('block_task')}>Mark blocked</Button>}
                                            </>
                                        )}
                                        {['completed','partial'].includes(execution.status) && !execution.reconciled && !(executedBreakIn && execution.consumptionProposal) && (
                                            <Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => open('consumption')}>
                                                <Package size={16} />
                                                Confirm actual spares and BOM
                                            </Button>
                                        )}
                                    </div>
                                )}
                                {execution.consumptionProposal && (
                                    <div className="space-y-2 rounded-xl border border-line p-3">
                                        <p className="font-semibold">Actual usage confirmed by task executor</p>
                                        {execution.consumptionProposal.consumption.map((c: MntData) => (
                                            <p key={c.issueLineId} className="text-sm">
                                                {c.description}: issued {c.issued} · consumed {c.consumed} · returned {c.returned} {c.uom} ·{' '}
                                                {c.installed ? 'Installed BOM component' : 'Consumable / unused'}
                                            </p>
                                        ))}
                                        {can.reconcile && !execution.reconciled && (
                                            <Button testOverride={!!data.testModeOverride} busy={busy} onClick={() => run('reconcile_task', { taskId: task.id })}>
                                                Stores: reconcile returns and update BOM
                                            </Button>
                                        )}
                                    </div>
                                )}
                                {!retrospective&&<WorkOrderVouchers code={code} />}
                                {(task.services||[]).map((s:MntData)=>{const report=wo.serviceReports?.[task.id]?.[s.id];return report?<p key={s.id} className="text-sm"><a className="underline" target="_blank" rel="noreferrer" href={data.serviceReportUrls?.[report.path]}>{s.description} · {report.filename}</a></p>:execution.status==='completed'&&wo.status!=='closed'&&can.execute?<label key={s.id} className="block text-sm">Missing report: {s.description}<input type="file" accept=".pdf,application/pdf" className={mntInput} disabled={busy} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;try{if(file.size>1500000)throw Error('PDF must be at most 1.5 MB.');const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});await run('upload_service_report',{taskId:task.id,serviceId:s.id,data,filename:file.name});}catch(err){setFailure(err instanceof Error?err.message:'Upload failed');}}}/></label>:null;})}
                                {execution.feedback?.closureFieldsVersion===2&&<PmOutcomeSummary feedback={execution.feedback}/>}
                                {execution.feedback && execution.feedback.closureFieldsVersion!==2 && (
                                    <div className="space-y-2 rounded-xl border border-line p-3">
                                        {Object.entries(execution.feedback)
                                            .filter(([k, v]) => typeof v === 'string' && v)
                                            .map(([k, v]) => (
                                                <p key={k} className="text-sm">
                                                    <span className="font-semibold">{k.replace(/([A-Z])/g, ' $1')}: </span>
                                                    {String(v)}
                                                </p>
                                            ))}
                                    </div>
                                )}
                                {execution.reconciled && (
                                    <p className="text-sm text-emerald-500">
                                        {retrospective?'No spare parts or external services confirmed · ': 'Actual spares reconciled · '}
                                        {execution.bomUpdated
                                            ? 'Installed materials mapped to BOM'
                                            : 'BOM reviewed; no installed component changes'}
                                    </p>
                                )}
                                </div>
                                {pmOccurrence&&pmCanExecute&&(!wo.earlyClosureRequest||['in_progress','blocked','awaiting_feedback'].includes(execution.status))&&!['completed','partial','not_executed'].includes(execution.status)&&<div className={focused?'sticky bottom-0 border-t border-line bg-panel px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]':'rounded-xl border border-line bg-panel p-3'}><div className="mx-auto max-w-3xl flex flex-wrap gap-2">
                                  {pmCanStart&&!wo.earlyClosureRequest&&pmException?.status!=='open'&&(!execution.status||['not_started','blocked'].includes(execution.status))&&<Button className="min-h-12 flex-1" testOverride={!!data.testModeOverride} busy={busy} disabled={!startGate?.canStart} onClick={()=>open('pm_start_task')}><Play size={19}/>{execution.startedAt?'Resume task':'Start task'}</Button>}
                                  {execution.status==='in_progress'&&<Button className="min-h-12 flex-1" testOverride={!!data.testModeOverride} busy={busy} onClick={endPm}><Square size={18}/>End task</Button>}
                                  {(execution.status==='awaiting_feedback'&&(pmException?.status!=='open'||!!wo.earlyClosureRequest)||execution.status==='blocked')&&<Button className="min-h-12 flex-1" testOverride={!!data.testModeOverride} busy={busy} onClick={()=>open('feedback')}><CheckCircle2 size={18}/>Record completion feedback</Button>}
                                  {execution.status==='awaiting_feedback'&&!wo.safetySignoff&&!wo.earlyClosureRequest&&(execution.performers||[]).includes(data.currentUserId)&&<Button className="min-h-12 flex-1" variant="secondary" testOverride={!!data.testModeOverride} busy={busy} onClick={adjustPm}><Clock3 size={18}/>Correct actual time</Button>}
                                </div></div>}
                            </div>
                        )}
                    </Card>
                </div>
            )}
            {(data.executionStarted||windowFree||can.signoff||wo.earlyClosureRequest?.at||['completed','verified','closed','cancelled'].includes(wo.status)||data.incidents?.length>0)&&<Card className="space-y-4">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                    <ShieldCheck size={19} />
                    {data.windowClosureManaged?'Maintenance window closure':'Closure'}
                </h2>
                {data.windowClosureManaged?<div className="space-y-2"><p className="text-sm text-soft">Safety sign-off closes the work orders through the maintenance window. Record task feedback and reconcile materials here.</p><Button variant="secondary" disabled={!data.windowReady} onClick={openWindows}>Open maintenance windows</Button></div>:<div className="grid gap-2 text-sm sm:grid-cols-3">
                    {[
                        ['Safety sign-off', wo.safetySignoff],
                    ].map(([label, v]) => (
                        <div key={label} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2">
                            <p className="font-semibold">{label}</p>
                            <p className="mt-1 text-soft">{v ? `${v.name} · ${new Date(v.at).toLocaleString()}` : ['closed','cancelled'].includes(wo.status)&&wo.earlyClosure?.outcome==='not_started'?'Not applicable — no work performed':'Pending'}</p>
                        </div>
                    ))}
                </div>}
                <div className="flex flex-wrap gap-2">
                    {can.safety && !['closed','cancelled'].includes(wo.status) && (
                        <>
                            {can.signoff&&!data.windowClosureManaged&&(!retrospective||wo.directCompletion?.reportedWork)&&<Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => wo.safetySignoff?run('safety_signoff',{}):open('safety_signoff')}>{wo.safetySignoff?'Close work order':'Safety sign-off & close'}</Button>}
                            {data.executionStarted&&<Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => open('report_incident')}>
                                Report incident / near miss
                            </Button>}
                        </>
                    )}
                </div>
                {data.incidents.map((i: MntData) => (
                    <div key={i.id} className="rounded-xl border border-line p-3 text-sm">
                        <p className="font-semibold">
                            {i.id} · {i.classification} · {i.status}
                        </p>
                        <p>{i.narrative}</p>
                        {can.safety && i.status === 'open' && (
                            <Button testOverride={!!data.testModeOverride} variant="secondary" onClick={() => open('clear_incident', i)}>
                                Record independent safety clearance
                            </Button>
                        )}
                    </div>
                ))}
            </Card>}
            <details className="rounded-2xl border border-line bg-panel p-4">
                <summary className="cursor-pointer font-semibold">Audit history</summary>
                <ol className="mt-3 space-y-3">
                    {(wo.history || []).map((h: MntData, i: number) => (
                        <li key={i} className="border-b border-line pb-2 text-sm">
                            <p>
                                {h.action} · {h.name}
                            </p>
                            <p className="text-xs text-soft">{h.at}</p>
                            {h.note&&(h.note.length>160
                                ?<details className="text-xs text-soft"><summary className="min-h-11 cursor-pointer break-words py-2">{h.note.slice(0,120)}… <b>Show all</b></summary><p className="break-words">{h.note}</p></details>
                                :<p className="break-words text-xs text-soft">{h.note}</p>)}
                        </li>
                    ))}
                </ol>
            </details>
            {dialog?.kind==='create_break_in'&&<MntDialog title="Create break-in sub-order" onClose={()=>setDialog(null)}><div className="space-y-3"><p className="text-sm">Parent: {wo.code} · {wo.wrCode||'No original request'} · Break-in Maintenance</p><ExpectedDateHelp/><p className="text-xs text-soft">Scheduled dates initially match expected dates.</p>{[['title','Job title','text'],['description','Additional work required','text'],['scheduledStart','Expected start date','date'],['scheduledEnd','Expected end date','date']].map(([k,l,t])=><MntField key={k} label={l} type={t} multiline={k==='description'} value={form[k]} onChange={v=>setForm(old=>({...old,[k]:v}))}/>)}<Button busy={busy} disabled={!form.title||!form.description||!form.scheduledStart||!form.scheduledEnd||form.scheduledEnd<form.scheduledStart} onClick={async()=>{setBusy(true);setFailure('');try{const result=await callBackend<MntData>('/api/org/mnt/wo/action',{code,action:'create_break_in',...form});setDialog(null);navigate('organization_admin/work_orders/'+result.woCode);}catch(e){setFailure(e instanceof Error?e.message:'Unable to create sub-order');}finally{setBusy(false);}}}>Create sub-order</Button>{failure&&<MntGateHint message={failure}/>}</div></MntDialog>}
            {dialog && dialog.kind!=='create_break_in'&&dialog.kind!=='closure_feedback' && (
                <MntDialog title={({ pm_end_task:'Record actual time', pm_adjust_timing:'Correct actual time', secure_spare: 'Secure spare', service_sourcing: 'Supplier for this service', procure: 'Raise purchase requirement', secure_service: 'Confirm service order', feedback: pmOccurrence ? 'PM feedback' : 'Completion feedback', consumption: 'Confirm actual spares and BOM', break_in_usage: 'Confirm spares used on the break-in job', break_in_cost: 'Submit break-in cost for approval' } as Record<string, string>)[dialog.kind] || dialog.kind.replaceAll('_', ' ')} onClose={() => setDialog(null)}>
                    {['allocate', 'match_spare', 'candidate', 'procure', 'secure_spare', 'service_sourcing', 'secure_service'].includes(dialog.kind) ? (
                        <ResourceForm
                            kind={dialog.kind}
                            code={code}
                            expectedStart={wo.expectedStart||wo.initialScheduledStart||wo.scheduledStart}
                            task={task}
                            resource={dialog.resource}
                            previous={dialog.previous}
                            skillHolders={data.skillHolders?.[task.id]||{}}
                            item={dialog.previous?.item || data.readiness.items.find((x: MntData) => x.taskId === task.id && (x.spareId === dialog.resource?.id || x.serviceId === dialog.resource?.id)) || {}}
                            people={data.people}
                            workGroup={data.workGroup}
                            requester={data.currentUserId}
                            preventive={wo.source==='preventive_maintenance'}
                            costCenterLabel={data.postingPlanView?`${data.postingPlanView.costCenter.code} ${data.postingPlanView.costCenter.name}`.trim():''}
                            onRun={run}
                            onClose={() => setDialog(null)}
                        />
                    ) : dialog.kind==='pm_handover' ? (
                        <div className="space-y-3"><MntSelect label="Assigned receiving employee" value={form.to||''} onChange={e=>setForm({...form,to:e.target.value})}><option value="">Choose employee</option>{(planning.allocation?.personnel||[]).map((id:string)=><option key={id} value={id}>{id}</option>)}</MntSelect><MntField label="Outstanding work and handover details" value={form.note||''} multiline onChange={v=>setForm({...form,note:v})}/><MntField label="Current equipment and safety state" value={form.safetyNote||''} multiline onChange={v=>setForm({...form,safetyNote:v})}/><MntCheck label="Physical work is stopped safely" value={!!form.stopConfirmed} onChange={v=>setForm({...form,stopConfirmed:v})}/><Button disabled={busy||!form.to||!form.stopConfirmed||(form.note||'').trim().length<10||(form.safetyNote||'').trim().length<10} onClick={()=>submitDialog('pm_handover',{taskId:task.id,to:form.to,note:form.note,safetyNote:form.safetyNote,stopConfirmed:true})}>Submit handover</Button></div>
                    ) : dialog.kind==='pm_close_unexecuted' ? (
                        <div className="space-y-3"><Alert tone="warn">This permanently records the task as not executed. It gives no PM completion credit. Only never-started tasks qualify. Unused reservations and exclusively owned uncommitted procurement are released. Committed, shared or received orders and any actual work or material issues must be resolved first.</Alert><MntField label="Reason for not executing" value={form.note||''} multiline onChange={v=>setForm({...form,note:v})}/><MntCheck label="No work was performed and no resources were used" value={!!form.noWorkConfirmed} onChange={v=>setForm({...form,noWorkConfirmed:v})}/><Button disabled={busy||!form.noWorkConfirmed||(form.note||'').trim().length<10} onClick={()=>submitDialog('pm_close_unexecuted',{taskId:task.id,note:form.note,noWorkConfirmed:true})}>Finalize task as not executed</Button></div>
                    ) : ['pm_start_task','pm_report_machine_state','pm_resolve_machine_state'].includes(dialog.kind) ? (
                        <div className="space-y-3"><p className="text-sm">Required state: {pmOccurrence?.requiredMachineState==='non_run'?'Non-running':'Running'}. Confirm the actual state; this is not an isolation or safety authorization.</p><SelectField label="Observed machine state" value={form.actualState||''} onChange={e=>setForm({...form,actualState:e.target.value})}><option value="">Select observed state</option><option value="run">Running</option><option value="non_run">Non-running</option><option value="unknown">Unknown / cannot verify</option></SelectField>{dialog.kind!=='pm_start_task'&&<TextArea label="Reason / resolution" value={form.note||''} onChange={e=>setForm({...form,note:e.target.value})}/>}
                        {dialog.kind==='pm_report_machine_state'&&execution.status==='in_progress'&&<label className="flex gap-2 text-sm"><input type="checkbox" checked={!!form.stopConfirmed} onChange={e=>setForm({...form,stopConfirmed:e.target.checked})}/> Physical work has stopped safely.</label>}
                        {dialog.kind==='pm_start_task'&&form.actualState&&form.actualState!==pmOccurrence?.requiredMachineState&&<Alert tone="warn">Do not start work. Report the machine-state exception instead.</Alert>}
                        <Button busy={busy} disabled={(dialog.kind==='pm_start_task'&&!startGate?.canStart)||!form.actualState||(dialog.kind==='pm_start_task'?form.actualState!==pmOccurrence?.requiredMachineState:((form.note||'').trim().length<10|| (dialog.kind==='pm_resolve_machine_state'?form.actualState!==pmOccurrence?.requiredMachineState:form.actualState===pmOccurrence?.requiredMachineState||execution.status==='in_progress'&&!form.stopConfirmed)))} onClick={()=>submitDialog(dialog.kind==='pm_start_task'?'start_task':dialog.kind,{taskId:task.id,pmActualMachineState:form.actualState,actualState:form.actualState,note:form.note||'',stopConfirmed:!!form.stopConfirmed})}>{dialog.kind==='pm_start_task'?'Confirm state and start':dialog.kind==='pm_report_machine_state'?'Record exception':'Resolve exception'}</Button>{dialog.kind==='pm_start_task'&&form.actualState&&form.actualState!==pmOccurrence?.requiredMachineState&&<Button variant="secondary" onClick={()=>{setDialog({kind:'pm_report_machine_state'});setForm({actualState:form.actualState});}}>Report exception</Button>}</div>
                    ) : dialog.kind==='pm_end_task'||dialog.kind==='pm_adjust_timing' ? ((()=>{
                        const adjust=dialog.kind==='pm_adjust_timing',win=(data.pmTimingWindows||{})[task.id]||null,check=pmTimeCheck(form.time,{zone:pmZone,window:win,now:Date.now()}),reason=String(form.reason||'').trim();
                        const mustStop=!adjust&&execution.stepChecksRequired===true&&stepsOpen>0;
                        const blocked=!!check.error||(adjust&&reason.length<10)||(mustStop&&form.stoppedEarly!==true);
                        return <div className="space-y-4">
                            <p className="text-sm">{adjust?'Correct the actual start, end or duration before the PM feedback is submitted. The recorded times and your reason are kept in the audit trail.':'Confirm the end now, or enter the actual start and end, start and duration, or end and duration. Past times are accepted inside the schedule window.'}</p>
                            <MntPmTiming value={form.time} onChange={time=>setForm(v=>({...v,time}))} zone={pmZone} window={win} now={form.now||Date.now()} recordedStart={String(execution.startedAt||'')} allowNow={!adjust} stamp={pmStamp}/>
                            {mustStop&&<div className="space-y-2 rounded-xl border border-amber-500/50 bg-amber-500/5 p-3"><p className="text-sm font-medium">{stepsOpen} step{stepsOpen===1?' is':'s are'} not checked complete.</p><p className="text-xs text-soft">Go back and tick each completed step with its time, or confirm that work stopped early. A stopped task can only be recorded as stopped before completion.</p><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={form.stoppedEarly===true} onChange={e=>setForm(v=>({...v,stoppedEarly:e.target.checked}))}/>Work stopped before all steps were completed</label></div>}
                            {adjust&&<TextArea label="Reason for the correction *" rows={3} maxLength={500} value={form.reason||''} error={form.reason&&reason.length<10?'At least 10 characters.':undefined} hint={`${reason.length}/500`} onChange={e=>setForm(v=>({...v,reason:e.target.value}))}/>}
                            <Button className="w-full min-h-12" busy={busy} disabled={blocked} onClick={()=>submitDialog(adjust?'pm_adjust_timing':'finish_task_execution',{taskId:task.id,...pmTimePayload(form.time,pmZone,form.capturedAt),...(adjust?{reason}:{}),...(mustStop?{stoppedEarly:true}:{})})}>{adjust?'Save corrected time':'Save actual time'}</Button>
                            <Button className="w-full" variant="secondary" disabled={busy} onClick={()=>setDialog(null)}>Cancel</Button>
                        </div>;
                    })()
                    ) : dialog.kind === 'feedback' ? (
                        pmOccurrence ? (
                            <MntPmFeedback task={task} execution={execution} wo={wo} occurrence={pmOccurrence} people={data.people || []} currentUserId={data.currentUserId} currentUserName={data.currentUserName}
                                onSubmit={(body) => submitDialog('complete_task', { taskId: task.id, ...body })} />
                        ) : (
                        <FeedbackForm
                            task={task}
                            execution={execution}
                            wo={wo}
                            onSubmit={(body) => submitDialog('complete_task', { taskId: task.id, ...body })}
                        />
                        )
                    ) : dialog.kind === 'break_in_usage' ? (
                        <ConsumptionForm
                            task={task}
                            issues={data.issues}
                            prefill
                            onSubmit={(body) => submitDialog('break_in_confirm_usage', { taskId: task.id, ...body })}
                        />
                    ) : dialog.kind === 'break_in_cost' ? (
                        <div className="space-y-3">
                            <p className="text-sm">{data.executedBreakIn?.cost?.status === 'rejected' ? 'The previous request was rejected. ' : ''}The actual spares cost of this break-in job is approved under the Chart of Authority before safety sign-off. You cannot approve a request you submit.</p>
                            <TextArea label="Reason *" rows={3} maxLength={500} value={form.reason || ''} error={form.reason && String(form.reason).trim().length < 10 ? 'At least 10 characters' : undefined} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
                            <Button busy={busy} disabled={String(form.reason || '').trim().length < 10} onClick={() => submitDialog('break_in_submit_cost', { reason: String(form.reason).trim() })}>Submit for approval</Button>
                        </div>
                    ) : dialog.kind === 'consumption' ? (
                        <ConsumptionForm
                            task={task}
                            issues={data.issues}
                            onSubmit={(body) => submitDialog('confirm_consumption', { taskId: task.id, ...body })}
                        />
                    ) : (
                        <div className="space-y-3">
                            {dialog.kind === 'safety_signoff' && (
                                <>
                                    <div className="block text-sm"><MntSelect label="Incident and near-miss declaration" value={form.declaration || ''} onChange={(e) => setForm({ ...form, declaration: e.target.value })}>
                                            <option value="">Choose explicitly</option>
                                            <option value="none">No incidents or near misses</option>
                                            <option value="reported">Incident / near miss reported</option>
                                        </MntSelect></div>
                                    {form.declaration === 'none' && (
                                        <MntCheck
                                            label="No safety incidents or near misses occurred during this maintenance activity."
                                            value={!!form.noIncidentsConfirmed}
                                            onChange={(v) => setForm({ ...form, noIncidentsConfirmed: v })}
                                        />
                                    )}
                                </>
                            )}
                            {(dialog.kind === 'report_incident' ||
                                (dialog.kind === 'safety_signoff' && form.declaration === 'reported')) && (
                                <>
                                    {['classification', 'narrative', 'immediateControls', 'followUp', 'peopleOrRoles'].map((k) => (
                                        <MntField
                                            key={k}
                                            label={k.replace(/([A-Z])/g, ' $1')}
                                            value={form[k]}
                                            multiline
                                            onChange={(v) => setForm({ ...form, [k]: v })}
                                        />
                                    ))}
                                    <MntField
                                        label="Occurred at"
                                        type="datetime-local"
                                        value={form.occurredAt}
                                        onChange={(v) => setForm({ ...form, occurredAt: v })}
                                    />
                                    {dialog.kind === 'safety_signoff' && (
                                        <>
                                            <div className="block text-sm"><MntSelect label="Cleared incident reference" value={form.incidentId || ''} onChange={(e) => setForm({ ...form, incidentId: e.target.value })}>
                                                    <option value="">Choose cleared incident</option>
                                                    {data.incidents
                                                        .filter((i: MntData) => i.status === 'cleared')
                                                        .map((i: MntData) => (
                                                            <option key={i.id} value={i.id}>
                                                                {i.id} · {i.classification}
                                                            </option>
                                                        ))}
                                                </MntSelect></div>
                                            <MntCheck
                                                label="Incident containment and safety clearance are confirmed."
                                                value={!!form.clearanceConfirmed}
                                                onChange={(v) => setForm({ ...form, clearanceConfirmed: v })}
                                            />
                                        </>
                                    )}
                                </>
                            )}
                            {dialog.kind==='early_close'&&<><MntField label={'Confirm order '+code} value={form.confirm} onChange={v=>setForm({...form,confirm:v})}/><MntCheck label="I confirm this is early closure, no PO commitment remains, and unfinished work is not certified complete." value={!!form.noCommitmentConfirmed} onChange={v=>setForm({...form,noCommitmentConfirmed:v})}/></>}
                            {dialog.kind === 'cancel_order' && (
                                <MntField
                                    label={'Type ' + code + ' to confirm cancellation'}
                                    value={form.confirm}
                                    onChange={(v) => setForm({ ...form, confirm: v })}
                                />
                            )}
                            {dialog.kind !== 'report_incident' && (
                                <MntField
                                    label="Review notes / reason"
                                    value={form.note}
                                    multiline
                                    onChange={(v) => setForm({ ...form, note: v })}
                                />
                            )}
                            <Button testOverride={!!data.testModeOverride}
                                busy={busy}
                                onClick={() =>
                                    submitDialog(dialog.kind, {
                                        ...form,
                                        taskId: task?.id,
                                        receivingParty: data.currentUserId,
                                        incidentId: dialog.kind === 'clear_incident' ? dialog.resource.id : form.incidentId,
                                    })
                                }
                            >
                                Confirm {dialog.kind.replaceAll('_', ' ')}
                            </Button>
                        </div>
                    )}
                    {failure && (
                        <div className="mt-3">
                            <MntGateHint message={failure} />
                        </div>
                    )}
                </MntDialog>
            )}
            </>}
        </div>
    );
}

function localDateTime(value:unknown){if(!value||!Number.isFinite(Date.parse(String(value))))return '';const d=new Date(String(value));return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}
function ClosureFeedbackForm({wo,started,breakdown,actor,busy,onSave}:{wo:MntData;started:boolean;breakdown:boolean;actor:string;busy:boolean;onSave:(v:MntData)=>Promise<void>}){const [f,setF]=useState<MntData>({reason:'',scheduledStartAt:localDateTime(wo.windowStart),scheduledEndAt:localDateTime(wo.windowEnd),actualStartAt:started?localDateTime(wo.startedAt):'',actualEndAt:'',machineStopAt:'',machineStartAt:''});const set=(k:string,v:string)=>setF(old=>({...old,[k]:v}));const date=(k:string,label:string,locked=false)=><Field label={label} type="datetime-local" value={f[k]||''} readOnly={locked} onChange={e=>set(k,e.target.value)}/>;const submit=()=>{const next={...f};for(const k of ['scheduledStartAt','scheduledEndAt','actualStartAt','actualEndAt','machineStopAt','machineStartAt'])if(next[k])next[k]=new Date(next[k]).toISOString();void onSave(next);};return <div className="space-y-3"><p className="text-sm font-medium">Closed by: {actor}</p><p className="text-xs text-soft">Enter dates and times in your device's local time zone. Confirmed schedule times are taken from the maintenance window; expected dates are not modified.</p><MntField label="Reason for closure *" value={f.reason} multiline onChange={v=>set('reason',v)}/><div className="grid gap-2 sm:grid-cols-2">{date('scheduledStartAt','Scheduled start date & time',!!wo.windowStart)}{date('scheduledEndAt','Scheduled end date & time',!!wo.windowEnd)}{started&&<>{date('actualStartAt','Actual start date & time *')}{date('actualEndAt','Actual end date & time *')}</>}</div>{!started&&<p className="text-sm text-soft">Work not started — actual work dates are not applicable.</p>}<div className="grid gap-2 sm:grid-cols-2">{date('machineStopAt','Machine stop date & time'+(breakdown?' *':''))}{date('machineStartAt','Machine start date & time'+(breakdown?' *':''))}</div><p className="text-xs text-soft">For breakdown maintenance both machine timestamps are required. If downtime exceeds the configured threshold, RCA is required before technical closure.</p><Button busy={busy} disabled={f.reason.trim().length<10||started&&(!f.actualStartAt||!f.actualEndAt)||breakdown&&(!f.machineStopAt||!f.machineStartAt)} onClick={submit}>Submit closure feedback</Button></div>;}

function PmWorkOrderSchedulePicker({wo,schedules,onDone}:{wo:MntData;schedules:string[];onDone:()=>void}){const [selected,setSelected]=useState('');if(!schedules.length)return <p className='text-sm text-soft'>No available calls require planning. Elapsed work remains overdue for follow-up.</p>;return <div className='space-y-2'>{schedules.map(id=><Button key={id} variant='secondary' onClick={()=>setSelected(old=>old===id?'':id)}>{selected===id?'Close plan':'Plan schedule'} · {id}</Button>)}{selected&&schedules.includes(selected)&&<MntPmCommonPlan key={selected} week={wo.initialScheduledStart} scheduleId={selected} onDone={()=>{setSelected('');onDone();}}/>}</div>;}
