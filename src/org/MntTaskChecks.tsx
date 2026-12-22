import {useState} from 'react';
import {Check,Download,X} from 'lucide-react';
import {Button} from '../admin/kit';
import {Alert} from '../components/ui';
import type {MntData} from './MntWorkOrder';

export function SkillFit({skills,people,ids}:{skills:MntData;people:MntData[];ids:string[]}){
 const required:MntData[]=skills?.required||[],trainees:MntData[]=skills?.trainees||[];
 if(!required.length)return <p className="text-sm text-soft">No individual skills specified for this task.</p>;
 if(!ids.length)return <p className="text-sm text-soft">Choose personnel to see the fit for {required.length} required skills.</p>;
 const total=required.length,matched=required.filter(s=>s.covered).length;
 const list=(gaps?:Set<string>)=><ol className="space-y-1 text-sm">
    {required.map((s,i)=>{
        const ok=gaps?!gaps.has(s.code):s.covered;
        const Icon=ok?Check:X;
        return <li key={s.code} className={'flex items-start gap-2 rounded-lg border p-2 '+(ok?'border-green-600/40 bg-green-500/10 text-green-800 dark:text-green-300':'border-red-600/40 bg-red-500/10 text-red-800 dark:text-red-300')}>
            <span className="tabular-nums">{i+1}.</span><Icon aria-hidden="true" size={17} className="mt-0.5 shrink-0"/>
            <span className="min-w-0 break-words"><span className="sr-only">{ok?'Match':'Gap'} · </span>{s.label}</span>
        </li>;
    })}
 </ol>;
 return <div className="min-w-0 space-y-2">
    <p className="font-semibold">{Math.round(100*matched/total)}% task fit <span className="text-sm font-normal text-soft">· {matched} of {total} skills covered</span></p>
    <progress className="block h-2 w-full accent-green-600" aria-label="Team skill coverage" value={matched} max={total}/>
    {list()}
    {matched<total&&<p className="text-sm font-semibold">Training · {total-matched} {total-matched===1?'skill needs':'skills need'} qualified supervision before release.</p>}
    {Array.from(new Set(ids)).map(id=>{
        const gaps=new Set<string>(trainees.filter(t=>t.uid===id).map(t=>t.skillCode));
        const summary=(people.find(p=>p.id===id)?.name||id)+' · '+Math.round(100*(total-gaps.size)/total)+'% fit';
        return ids.length===1?<p key={id} className="text-sm">{summary}</p>:<details key={id}>
            <summary className="cursor-pointer py-2 text-sm font-semibold">{summary}{gaps.size?' · Training':''}</summary>
            {list(gaps)}
        </details>;
    })}
 </div>;
}

export function TaskChecks({gate,test,busy,run,taskId}:{gate?:MntData;test:boolean;busy:boolean;run:(action:string,body:MntData)=>Promise<boolean>;taskId:string}){
 const [checked,setChecked]=useState<string[]>([]),[error,setError]=useState('');
 const items:MntData[]=gate?.items||[];
 const submit=async(action:string)=>{
    setError('');
    if(!await run(action,{taskId,signature:gate?.signature,confirmed:true,checked}))setError('Could not save this decision. Check the work order message and reload the task.');
 };
 const border=test?'border-2 border-blue-500':'border border-line';
 return <section aria-label="Before execution" className="space-y-3">
    <h3 className="font-semibold">Before execution</h3>
    {gate?.requiresApproval&&<div className={'space-y-2 rounded-xl p-3 '+border}>
        <p className="font-semibold">Task plan approval</p>
        <p className="text-sm">{gate.approved?'Approved by '+gate.approvedBy:'Awaiting approval · '+gate.planRole}</p>
        {gate.canApprove&&<Button busy={busy} testOverride={test} onClick={()=>submit('approve_task_plan')}>Approve task plan</Button>}
    </div>}
    {!!items.length&&<div className={'space-y-2 rounded-xl p-3 '+border}>
        <p className="font-semibold">Mitigations · {gate?.verified?items.length:checked.length} of {items.length} checked</p>
        <p className="text-sm text-soft">{gate?.verified?'Verified by '+gate.verifiedBy:'Verifier · '+gate?.mitigationRole}</p>
        {items.map((item,i)=><label key={item.id} className="flex min-h-12 items-start gap-3 rounded-xl border border-line p-3 text-sm">
            <input className="mt-1 shrink-0" type="checkbox" checked={!!gate?.verified||checked.includes(item.id)} disabled={busy||!gate?.canVerify||item.missing}
                onChange={e=>setChecked(e.target.checked?[...checked,item.id]:checked.filter(id=>id!==item.id))}/>
            <span><b className="mb-1 block">{i+1}. {item.hazard}</b>{item.description}</span>
        </label>)}
        {gate?.canVerify&&<Button testOverride={test} busy={busy} disabled={checked.length!==items.length} onClick={()=>submit('verify_task_mitigations')}>Confirm mitigations</Button>}
    </div>}
    {(!gate||gate.reason)&&<Alert tone="warn">{gate?.reason||'Refresh the order to verify planning and approvals.'}</Alert>}
    {error&&<Alert tone="error">{error}</Alert>}
 </section>;
}

export function RiskDownload({code,title,equipment,tasks,display}:{code:string;title:string;equipment:string;tasks:MntData[];display?:MntData}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const download=async()=>{
    setBusy(true);setError('');
    try{await (await import('./MntRiskPdf')).downloadRiskPdf(code,title,equipment,tasks,display);}
    catch{setError('Unable to download the assessment. Refresh this work order and try again.');}
    finally{setBusy(false);}
 };
 return <div className="space-y-1">
    <Button variant="secondary" busy={busy} className="h-auto min-h-11 py-2" onClick={download}><Download size={17}/>Download risk assessment PDF</Button>
    {tasks.length>1&&<p className="text-xs text-soft">Includes all {tasks.length} activities on this order.</p>}
    {error&&<Alert tone="error">{error}</Alert>}
 </div>;
}
