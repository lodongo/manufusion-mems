import {useState,useEffect} from 'react';
import {Button,Card} from '../admin/kit';
import {Alert,TextArea} from '../components/ui';
import {callBackend} from '../lib/backend';
import MntSelect from './MntSelect';

type Settings={version:number;roles:{code:string;title:string}[];approvalEnabled:boolean;planRole:string;mitigationRole:string};
const route='/api/org/mnt/setup/execution-policy';
export default function MntExecutionPolicy(){
 const [data,setData]=useState<Settings|null>(null),[busy,setBusy]=useState(false),[reason,setReason]=useState(''),
    [error,setError]=useState(''),[saved,setSaved]=useState(false);
 useEffect(()=>{callBackend<Settings>(route,{}).then(setData).catch(e=>setError(e.message));},[]);
 const change=(input:Partial<Settings>)=>{setSaved(false);setData(d=>d&&{...d,...input});};
 const save=async()=>{
    if(!data)return;
    setBusy(true);setError('');setSaved(false);
    try{
        const {version,planRole,mitigationRole,approvalEnabled}=data;
        setData(await callBackend<Settings>(route,{save:true,reason,expectedVersion:version,planRole,mitigationRole,approvalEnabled}));
        setReason('');setSaved(true);
    }catch(e){setError(e instanceof Error?e.message:'Could not save approval settings.');}
    finally{setBusy(false);}
 };
 const role=(key:'planRole'|'mitigationRole',label:string)=>data&&<MntSelect label={label} disabled={busy} value={data[key]} onChange={e=>change({[key]:e.target.value})}>
    <option value="">Anyone with access to this order</option>
    {data[key]&&!data.roles.some(r=>r.code===data[key])&&<option value={data[key]} disabled>Inactive role · choose a replacement</option>}
    {data.roles.map(r=><option key={r.code} value={r.code}>{r.title} · {r.code}</option>)}
 </MntSelect>;
 return <Card className="space-y-3">
    <h2 className="font-semibold">Before task execution</h2>
    <p className="text-sm text-soft">Each mitigation must be checked. Assign security roles to restrict who can sign at the work location. Existing work order approvals still apply.</p>
    {data&&<>
        {!data.version&&<p className="text-sm">The default requires task approval unless the work order already has a before-execution approval.</p>}
        <MntSelect label="Task plan approval" value={data.approvalEnabled?'yes':'no'} disabled={busy} onChange={e=>change({approvalEnabled:e.target.value==='yes'})}>
            <option value="yes">Required for each task</option><option value="no">No additional task approval</option>
        </MntSelect>
        {data.approvalEnabled&&role('planRole','Plan approver role')}
        {role('mitigationRole','Mitigation verifier role')}
        <TextArea label="Reason for change (at least 10 characters)" disabled={busy} value={reason} onChange={e=>setReason(e.target.value)}/>
        <p className="text-sm text-soft">Saving requires fresh decisions on tasks awaiting start.</p>
        <Button busy={busy} disabled={reason.trim().length<10} onClick={save}>Save execution approvals</Button>
    </>}
    {error&&<Alert tone="error">{error}</Alert>}{saved&&<Alert tone="info">Execution approvals saved.</Alert>}
 </Card>;
}
