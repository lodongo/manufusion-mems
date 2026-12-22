import { workOrderGlHierarchy, type WorkOrderAccount } from '../shared/workOrderGl';
import { useMemo, useState } from 'react';
import { Button, useLoad } from '../admin/kit';
import { Alert } from '../components/ui';
import { callBackend } from '../lib/backend';
import MntSelect from './MntSelect';

type Props={code:string;value:string;onChange:(code:string,name?:string)=>void;onEdit?:()=>void;split?:unknown;purchase?:boolean;warehouseId?:string;taskId?:string;spareId?:string;label?:string};
export default function MntGlSelector({code,value,onChange,onEdit,split,purchase=false,warehouseId,taskId,spareId,label='Change GL account'}:Props){
 const [browse,setBrowse]=useState(false);
 const [path,setPath]=useState({category:'',subcategory:'',group:''});
 const query={action:'posting_accounts',code,split,purchase,warehouseId,taskId,spareId};
 const result=useLoad(()=>browse?callBackend<{accounts:WorkOrderAccount[]}>('/api/org/mnt/operations',query):Promise.resolve({accounts:[]}),[browse,JSON.stringify(query)]);
 const accounts=useMemo(()=>workOrderGlHierarchy(result.data?.accounts||[]),[result.data]);
 const selected=accounts.find(a=>a.code===value);
 const {category,subcategory:sub,group}=selected??path;
 const items=accounts.filter(a=>a.category===category),children=items.filter(a=>a.subcategory===sub);
 const changePath=(category:string,subcategory='',group='')=>{
    setPath({category,subcategory,group});
    onChange('');
 };
 const options=(list:string[])=>[...new Set(list)].sort().map(x=><option value={x} key={x}>{x}</option>);
 if(!browse)return <Button variant="secondary" onClick={()=>{setBrowse(true);onEdit?.();}}>{label}</Button>;
 return <div className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-2">
  {result.loading?<p role="status">Loading GL accounts…</p>:result.error?<><Alert tone="error">{String(result.error)}</Alert><Button variant="secondary" onClick={result.reload}>Retry</Button></>:!accounts.length?<Alert tone="warn">The legal entity has no active GL accounts that allow posting.</Alert>:<>
   {value&&!selected&&<Alert tone="warn">GL {value} is unavailable for posting. Choose another account.</Alert>}
   <MntSelect label="Category"  value={category} onChange={e=>{if(category!==e.target.value)changePath(e.target.value);}}>
    <option value="">Choose category</option>{options(accounts.map(a=>a.category))}
   </MntSelect>
   {category&&<MntSelect label="Subcategory" value={sub} onChange={e=>{if(sub!==e.target.value)changePath(category,e.target.value);}}>
    <option value="">Choose subcategory</option>{options(items.map(a=>a.subcategory))}
   </MntSelect>}
   {sub&&<MntSelect label="Account group" value={group} onChange={e=>{if(group!==e.target.value)changePath(category,sub,e.target.value);}}>
    <option value="">Choose group</option>{options(children.map(a=>a.group))}
   </MntSelect>}
   {group&&<MntSelect label="GL account" value={value} onChange={e=>{
      setPath({category,subcategory:sub,group});
      onChange(e.target.value,accounts.find(a=>a.code===e.target.value)?.name);
   }}>
    <option value="">Choose account</option>{children.filter(a=>a.group===group).map(a=><option value={a.code} key={a.code}>{a.code} · {a.name}</option>)}
   </MntSelect>}
  </>}
 </div>;
}
