import {useState} from 'react';
import {createPortal} from 'react-dom';
import {Button,Spinner,useLoad} from '../admin/kit';
import {Alert} from '../components/ui';
import {callBackend} from '../lib/backend';
import {workspaceNavigate as navigate} from '../lib/route';
import {rotaWeek} from '../shared/maintenanceGanttView';
import {localParts,type Scheduled} from '../shared/maintenanceWindowPlan';
import {clock,dayLabel,type WindowInsight} from './mntWindowTypes';
import MntPmRota from './MntPmRota';
import MntSelect from './MntSelect';
import {MntDialog,mntApi,ResourceForm,type MntData} from './MntWorkOrder';

export type CapacityIssue={woCode:string;taskId:string;uid:string;start:number;end:number;message:string};
export type TeamAction={mode:'rota'|'employee';activity:Scheduled;start:number;uid?:string};

export function GanttTeam({request,insight,close,allocated}:{request:TeamAction;insight:WindowInsight;close:()=>void;allocated:()=>void}){
    const {activity:a,start,uid,mode}=request,zone=insight.timeZone;
    const [busy,setBusy]=useState(false);
    const day=localParts(start,zone).day;
    return createPortal(<MntDialog title={mode==='rota'?'Duty rota':'Change employee'} onClose={()=>{if(!busy)close();}}>
        <div className="space-y-3">
            <p className="font-semibold">{a.woCode} · {a.title}</p>
            <p className="text-sm text-soft">{dayLabel(day,'long')} · {clock(start,zone)}–{clock(start+a.hours*3600000,zone)} · {zone}</p>
            {mode==='rota'?<Rota insight={insight} uid={uid||a.personnel[0]} day={day}/>:
                <ChangeEmployee a={a} start={start} busy={busy} setBusy={setBusy} allocated={allocated}/>}
        </div>
    </MntDialog>,document.body);
}

type Groups={groups:{id:string;name:string;code:string;members:Record<string,{uid:string}[]>}[];staff:{uid:string;name:string}[]};
function Rota({insight,uid,day}:{insight:WindowInsight;uid?:string;day:string}){
    const [choice,setChoice]=useState('');
    const load=useLoad(async()=>{
        const pm=await callBackend<{cycle:{firstDay:number};capabilities:{governance:boolean;rota:boolean}}>('/api/org/mnt/pm/workspace',{});
        // The published shifts are already scoped to this window. Only admins can open the rota editor.
        if(!pm.capabilities?.governance||!pm.capabilities.rota)return null;
        const groups=await callBackend<Groups>('/api/org/mnt/work-groups',{});
        return {...groups,week:rotaWeek(day,pm.cycle.firstDay)};
    },[day]);
    const person=insight.people.find(p=>p.id===uid);
    const shift=(date:string)=>{
        const duty=person?.days?.[date];
        if(duty?.leave)return 'Leave';
        if(!duty?.configured)return 'Shift unavailable';
        return duty.spans.map(s=>{
            const end=Date.parse(s.end);
            return clock(Date.parse(s.start),insight.timeZone)+'–'+clock(end,insight.timeZone)+(localParts(end,insight.timeZone).day>date?' (+1 day)':'');
        }).join(', ')||'Off duty';
    };
    const groups=load.data?.groups||[];
    const group=groups.find(g=>g.id===choice)||groups.find(g=>g.id===person?.groupId)||
        groups.find(g=>uid&&Object.values(g.members||{}).flat().some(m=>m.uid===uid));
    return <>
        {person&&<details open={!load.data} className="space-y-1 rounded-lg border border-line p-2 text-sm">
            <summary className="cursor-pointer font-semibold">{person.name} · {person.group} · {shift(day)}</summary>
            {insight.days.map(date=><div key={date} className={'flex justify-between gap-2 px-2 py-1 '+(date===day?'rounded-lg bg-brand/10 font-semibold':'')}>
                <span>{dayLabel(date,'long')}</span><span>{shift(date)}</span>
            </div>)}
        </details>}
        {load.loading?<Spinner/>:load.error?<Alert tone="warn">{load.error} A work group administrator can update the duty rota.</Alert>:
        !load.data?<p className="text-sm text-soft">Only an organization super administrator can edit the duty rota.</p>:<>
            <MntSelect label="Work group" value={group?.id||''} onChange={e=>setChoice(e.target.value)}>
                <option value="">Choose work group</option>
                {groups.map(g=><option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}
            </MntSelect>
            {group&&load.data?<MntPmRota key={group.id} groupId={group.id} initialWeek={load.data.week} focusUid={uid} staff={load.data.staff}/>:
                <Button variant="secondary" onClick={()=>navigate('organization_admin/mnt_work_groups')}>Open work groups</Button>}
        </>}
    </>;
}

function ChangeEmployee({a,start,busy,setBusy,allocated}:{a:Scheduled;start:number;busy:boolean;setBusy:(v:boolean)=>void;allocated:()=>void}){
    const code=a.woCode, [error,setError]=useState('');
    const {data,loading,error:failure}=useLoad(()=>mntApi({action:'read',code}),[code]);
    if(loading)return <Spinner/>;
    if(failure||!data)return <Alert tone="error">{failure||'Unable to load the work order.'}</Alert>;
    const {wo,permissions}=data,task=wo.assessmentTasks?.find((t:MntData)=>t.id===a.taskId);
    if(!task||!permissions.plan||wo.taskExecution?.[a.taskId]?.startedAt||!['planning','plan_ready','released','scheduled','in_progress'].includes(wo.status))
        return <Alert tone="warn">Only an authorized planner can change the team before the activity starts.</Alert>;
    const save=async(action:string,body:MntData={})=>{
        if(busy||action!=='allocate')return false;
        setBusy(true);setError('');
        try{
            await mntApi({...body,code,taskId:a.taskId,action});
            return true;
        }catch(e){setError(e instanceof Error?e.message:'Could not save the allocation.');return false;}
        finally{setBusy(false);}
    };
    return <>
        <p className="text-sm">Saving updates the work order allocation. The window must still accept the proposed time.</p>
        <ResourceForm kind="allocate" task={task} code={code} proposedStart={start} resource={{}} previous={wo.taskPlanning?.[a.taskId]?.allocation||{}}
            skillHolders={data.skillHolders?.[a.taskId]||{}} people={data.people} workGroup={data.workGroup} requester={data.currentUserId}
            preventive={wo.source==='preventive_maintenance'} onRun={save} onClose={allocated}/>
        {error&&<Alert tone="error">{error}</Alert>}
    </>;
}
