import {useEffect,useState} from 'react';
import {ArrowLeft,ChevronRight} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Alert} from '../components/ui';
import {Button,Spinner,useLoad} from '../admin/kit';
import {useConfirm} from '../components/screen';
import {Card,FIN_API,Pending} from './finKit';
import type {CcData} from './FinCostCenters';
import CcGlSelection from './CcGlSelection';
type Node={id:string;code:string;name:string;level:string};
type Cc={id:string;leId:string;path:Node[];configured:boolean;activated:number;budgetable:number};
function Edit({cc,onBack,onSaved}:{cc:Cc;onBack:()=>void;onSaved:()=>void}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<CcData>(FIN_API+'/cc/get',{leId:cc.leId,ccId:cc.id}),[cc.id,cc.leId]);
 const [allowed,setAllowed]=useState<string[]>([]),[budget,setBudget]=useState<string[]>([]),[notice,setNotice]=useState('');
 const confirm=useConfirm();
 useEffect(()=>{if(data){setAllowed(data.allowedGl.map(a=>a.code));setBudget(data.budgetGl??[])}},[data]);
 const back=<Button variant='secondary' onClick={onBack}><ArrowLeft className='h-4 w-4'/> Back to cost centers</Button>;
 if(loading&&!data)return <>{back}<Spinner/></>;
 if(error||!data)return <>{back}<Alert tone='error'>{error||'Could not load cost center.'}</Alert></>;
 const d=data,changed=!d.glConfigured||JSON.stringify([...allowed].sort())!==JSON.stringify(d.allowedGl.map(a=>a.code).sort())||JSON.stringify([...budget].sort())!==JSON.stringify([...d.budgetGl].sort());
 const save=(goBack:boolean)=>confirm.ask({title:'Submit cost center GL accounts',message:'The explicit list will apply after independent Finance approval. An empty selection permits no user-selectable accounts. System posting exceptions remain.',confirmLabel:'Submit',reason:{label:'Reason',minLength:10}},async reason=>{
  const r=await callBackend<{id:string}>(FIN_API+'/cc/propose',{leId:cc.leId,ccId:cc.id,status:d.status,allowedGl:allowed,budgetGl:budget,glConfigured:true,expectedVersion:d.version,txnOff:d.txnOff,reason});
  setNotice('Submitted '+r.id+' for approval.');onSaved();if(goBack)onBack();else reload();
 });
 return <div className='space-y-3'>{confirm.sheet}{back}<Card title={d.cc.code+' '+d.cc.name}><p className='text-xs text-muted'>{cc.path.map(a=>a.name).join(' / ')}</p><p className='text-sm'>{d.glConfigured?'Approved configuration v'+d.version:'Not yet explicitly configured'}</p></Card>{notice&&<Alert tone='success'>{notice}</Alert>}<Pending items={d.pending}/><CcGlSelection options={d.choosable} allowed={allowed} budget={budget} canEdit={!!d.can.cc_manage} onChange={(a,b)=>{setAllowed(a);setBudget(b)}}/>{d.can.cc_manage&&<div className='sticky bottom-0 flex flex-wrap gap-2 rounded-xl border border-line bg-panel p-3'><Button variant='secondary' onClick={onBack}>Back</Button><Button disabled={!changed||!!d.pending.length} onClick={()=>save(false)}>Save for approval</Button><Button disabled={!changed||!!d.pending.length} onClick={()=>save(true)}>Save & return</Button></div>}</div>;
}
export default function FinCostCenterGl(){
 const {data,error,loading,reload}=useLoad(()=>callBackend<{costCenters:Cc[]}>(FIN_API+'/cc/hierarchy',{}),[]);
 const [path,setPath]=useState<Node[]>([]),[chosen,setChosen]=useState<Cc|null>(null),[q,setQ]=useState('');
 if(chosen)return <Edit key={chosen.id} cc={chosen} onBack={()=>setChosen(null)} onSaved={reload}/>;
 if(loading&&!data)return <Spinner/>;
 if(error||!data)return <Alert tone='error'>{error||'Could not load cost centers.'}</Alert>;
 const current=path[path.length-1]?.id;
 const matches=data.costCenters.filter(c=>!current||c.path.some(n=>n.id===current));
 const children=new Map<string,Node>();
 for(const c of matches){const idx=current?c.path.findIndex(n=>n.id===current)+1:0;const n=c.path[idx];if(n)children.set(n.id,n);}
 const open=(n:Node)=>{if(n.level==='cost_center'){const c=data.costCenters.find(c=>c.id===n.id);if(c)setChosen(c)}else setPath(p=>[...p,n]);};
 const ccCard=(n:Node)=>{const c=data.costCenters.find(x=>x.id===n.id);return <button key={n.id} type='button' onClick={()=>open(n)} className='flex min-h-14 w-full items-center gap-2 rounded-xl border border-line bg-panel p-3 text-left'><span className='min-w-0 flex-1'><span className='block text-xs text-brand'>{n.code} · {n.level.replaceAll('_',' ')}</span><span className='block text-sm font-medium'>{n.name}</span>{c&&<span className='block text-xs text-muted'>{c.configured?c.activated+' activated · '+c.budgetable+' marked budgetable':'Not configured'}</span>}</span><ChevronRight className='h-4 w-4'/></button>};
 return <div className='space-y-3'><Card title='4. Cost center GL accounts'><p className='text-sm text-muted'>Start at the highest accessible organizational unit and drill down. Only cost centers in your authorized scope appear.</p><input className='w-full rounded-xl border border-line bg-page p-3 text-sm' placeholder='Find a cost center directly' value={q} onChange={e=>setQ(e.target.value)}/><div className='flex flex-wrap gap-1'><button className='text-sm text-brand' onClick={()=>{setPath([]);setQ('')}}>My scope</button>{path.map((n,i)=><button key={n.id} className='text-sm text-brand' onClick={()=>{setPath(path.slice(0,i+1));setQ('')}}> / {n.name}</button>)}</div>{!!path.length&&<Button variant='secondary' onClick={()=>{setPath(p=>p.slice(0,-1));setQ('')}}><ArrowLeft className='h-4 w-4'/> Previous level</Button>}</Card>{q.trim()?data.costCenters.filter(c=>c.path.map(n=>n.code+' '+n.name).join(' ').toLowerCase().includes(q.trim().toLowerCase())).map(c=><button type='button' key={c.id} className='w-full rounded-xl border border-line bg-panel p-3 text-left text-sm' onClick={()=>{setPath(c.path.slice(0,-1));setQ('');setChosen(c)}}>{c.path.map(n=>n.name).join(' / ')}</button>):[...children.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(ccCard)}{!data.costCenters.length&&<Alert tone='info'>No accessible active cost centers.</Alert>}</div>;
}
