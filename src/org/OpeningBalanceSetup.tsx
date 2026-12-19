import {useState} from 'react';
import {callBackend} from '../lib/backend';
import {Alert} from '../components/ui';
import {Button,Spinner,useLoad} from '../admin/kit';
import {useConfirm} from '../components/screen';
import RichTable from '../components/RichTable';
import {Card,Facts,FIN_API,fmt,go,type Entity} from './finKit';
type Item={warehouseId:string;warehouseCode:string;materialId:string;materialNumber:string;name:string;openingQty:number;postedOpeningQty:number;gap:number;standardUnitCost:number|null;status:'ready'|'missing'|'valued'|'exception';reason:string};
type Plan={currency:string;cutoff:string;finance:string;warehouses:number;items:Item[];issues:string[];pending:{id:string;title:string}[];readyCount:number;batchCount:number;total:number;token:string;canPropose:boolean};
export default function OpeningBalanceSetup({le}:{le:Entity}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Plan>(FIN_API+'/opening-balances/preview',{leId:le.id}),[le.id]);
 const [filter,setFilter]=useState('all'),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const confirm=useConfirm();
 if(loading&&!data)return <Spinner/>;
 if(error||!data)return <><Alert tone='error'>{error||'Opening balance scan unavailable.'}</Alert><Button variant='secondary' onClick={reload}>Retry</Button></>;
 const counts=[['all','All'],['ready','Ready'],['missing','Missing cost'],['exception','Exceptions'],['valued','Already valued']];
 const submit=()=>confirm.ask({title:'Consolidated opening stock valuation',message:'Prepare '+data.batchCount+' verified opening stock lines worth '+fmt(data.total)+' '+data.currency+' for Finance approval. The journal posts in the permitted current period after approval, not retrospectively. Opening balance clearing remains subject to full opening balance reconciliation.',confirmLabel:'Request approval',acknowledge:'I confirm the opening balance cut-off, quantities and valuation basis.',reason:{label:'Opening valuation basis',minLength:15}},async reason=>{setBusy(true);try{const r=await callBackend<{id:string}>(FIN_API+'/opening-balances/propose',{leId:le.id,token:data.token,reason,acknowledge:true});setMessage('Approval request '+r.id+' created.');reload();}finally{setBusy(false);}});
 return <div className='space-y-3'>
  {message&&<Alert tone='success'>{message}</Alert>}
  <Card title='Automatic opening balance management'>
   <Facts rows={[['Opening balance cut-off',data.cutoff||'Finance not yet live'],['Warehouses',String(data.warehouses)],['Currency',data.currency],['Ready materials',String(data.readyCount)],['Next atomic batch',String(data.batchCount)],['Batch value',fmt(data.total)+' '+data.currency]]}/>
   <p className='text-sm text-muted'>Periodic balances carry forward automatically from posted transactions. This scan prepares only evidenced initial inventory; other GL opening balances require an approved migration trial balance.</p>
   {data.issues.map(i=><Alert key={i} tone='warn'>{i}</Alert>)}
   {data.readyCount>data.batchCount&&<Alert tone='info'>The atomic posting limit requires more than one batch. Approve the first batch, then refresh to prepare the remaining stock.</Alert>}
   {data.pending.map(p=><Button key={p.id} variant='secondary' onClick={()=>go('fin_approvals/'+p.id)}>{p.id} · Pending valuation</Button>)}
   <div className='flex flex-wrap gap-2'><Button variant='secondary' disabled={loading||busy} onClick={reload}>Refresh scan</Button>{data.canPropose&&<Button disabled={loading||busy||data.finance!=='live'||!data.batchCount||!!data.issues.length||!!data.pending.length} onClick={submit}>Submit consolidated valuation</Button>}</div>
  </Card>
  <div className='flex flex-wrap gap-2'>{counts.map(([k,label])=><button key={k} type='button' aria-pressed={filter===k} onClick={()=>setFilter(k)} className={'min-h-11 rounded-lg border px-3 text-sm '+(filter===k?'border-brand bg-brand text-onbrand':'border-line text-ink')}>{label} · {k==='all'?data.items.length:data.items.filter(i=>i.status===k).length}</button>)}</div>
  <Card title='Opening inventory and exceptions'><RichTable id='fin.opening.management' rows={data.items.filter(i=>filter==='all'||i.status===filter)} rowKey={i=>i.warehouseId+':'+i.materialId} columns={[{key:'wh',label:'Warehouse',value:i=>i.warehouseCode},{key:'m',label:'Material',value:i=>i.materialNumber+' '+i.name},{key:'o',label:'Opening quantity',type:'number',value:i=>i.openingQty},{key:'p',label:'Previously posted',type:'number',value:i=>i.postedOpeningQty},{key:'g',label:'Unvalued quantity',type:'number',value:i=>i.gap},{key:'c',label:'Unit cost',type:'number',value:i=>i.standardUnitCost??''},{key:'s',label:'Status',value:i=>i.status},{key:'r',label:'Exception',value:i=>i.reason}]} empty='No matching inventory.' fileName='opening-balances' height='h-96'/></Card>
  {confirm.sheet}
 </div>;
}
