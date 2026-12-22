import { useState } from 'react';
import { Button, useLoad } from '../admin/kit';
import { Alert } from '../components/ui';
import { callBackend } from '../lib/backend';
import MntSelect from './MntSelect';

type Choice={code:string;name:string;category:string;subcategory:string;group:string};
type Props={code:string;value:string;onChange:(code:string)=>void;split?:unknown;purchase?:boolean;warehouseId?:string;taskId?:string;spareId?:string;label?:string};
export default function MntGlSelector({code,value,onChange,split,purchase=false,warehouseId,taskId,spareId,label='Change GL account'}:Props){
 const [browse,setBrowse]=useState(false);
 const [category,setCategory]=useState(''),[sub,setSub]=useState(''),[group,setGroup]=useState('');
 const query={action:'posting_accounts',code,split,purchase,warehouseId,taskId,spareId};
 const result=useLoad(()=>browse?callBackend<{accounts:Choice[]}>('/api/org/mnt/operations',query):Promise.resolve({accounts:[]}),[browse,JSON.stringify(query)]);
 const accounts=result.data?.accounts||[],items=accounts.filter(a=>a.category===category),children=items.filter(a=>a.subcategory===sub);
 const options=(list:string[])=>[...new Set(list)].sort().map(x=><option value={x} key={x}>{x}</option>);
 const selected=accounts.find(a=>a.code===value);
 if(!browse)return <Button variant="secondary" onClick={()=>setBrowse(true)}>{label}</Button>;
 return <div className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-2">
  {result.loading?<p role="status">Loading approved GL accounts…</p>:result.error?<><Alert tone="error">{String(result.error)}</Alert><Button variant="secondary" onClick={result.reload}>Retry</Button></>:!accounts.length?<Alert tone="warn">The legal entity has no active GL accounts that allow posting.</Alert>:<>
   <MntSelect label="Category" value={category} onChange={e=>{setCategory(e.target.value);setSub('');setGroup('');onChange('');}}>
    <option value="">Choose category</option>{options(accounts.map(a=>a.category))}
   </MntSelect>
   {category&&<MntSelect label="Subcategory" value={sub} onChange={e=>{setSub(e.target.value);setGroup('');onChange('');}}>
    <option value="">Choose subcategory</option>{options(items.map(a=>a.subcategory))}
   </MntSelect>}
   {sub&&<MntSelect label="Account group" value={group} onChange={e=>{setGroup(e.target.value);onChange('');}}>
    <option value="">Choose group</option>{options(children.map(a=>a.group))}
   </MntSelect>}
   {group&&<MntSelect label="GL account" value={value} onChange={e=>onChange(e.target.value)}>
    <option value="">Choose account</option>{children.filter(a=>a.group===group).map(a=><option value={a.code} key={a.code}>{a.code} · {a.name}</option>)}
   </MntSelect>}
   {selected&&<p className="break-words text-sm">{selected.code} · {selected.name}</p>}
  </>}
 </div>;
}
