import MntGlSelector from './MntGlSelector';
import {useState} from 'react';
import {Button} from '../admin/kit';
import {Alert, Field} from '../components/ui';
import {callBackend} from '../lib/backend';
import MntSelect from './MntSelect';
import {CatalogPicker} from './MntTaskAssessment';

// Buys an assessed external specialist or a tool/equipment hire at planning: purchase requirement (manager approval and
// chart of authority), then the approved purchase order is linked. The service acceptance on that order posts the cost.
export type ExternalEntry={requirementId?:string;status?:string;poId?:string;lineNo?:number;vendorName?:string;executionDate?:string;expectedCost?:number|null};
type Attr={code:string;name:string;required?:boolean;unit?:string};
export default function MntExternalProcurement({code,taskId,kind,resourceId='',entry,canPlan,defaultDate,onDone}:{code:string;taskId:string;kind:'specialist'|'hire';resourceId?:string;entry:ExternalEntry|undefined;canPlan:boolean;defaultDate?:string;onDone:()=>void}){
 const [mode,setMode]=useState<''|'raise'|'link'>(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [item,setItem]=useState<{code:string;name:string}|null>(null),[attrs,setAttrs]=useState<Attr[]>([]),[values,setValues]=useState<Record<string,string>>({});
 const [form,setForm]=useState({glCode:'',dateRequired:defaultDate||'',budget:'',urgency:'medium',poId:'',lineNo:''}),[verified,setVerified]=useState(false);
 const set=(k:keyof typeof form,v:string)=>setForm(old=>({...old,[k]:v}));
 const label=kind==='specialist'?'specialist':'hire';
 const pick=async(x:{code:string;name:string})=>{setItem(x);setError('');try{const r=await callBackend<{spec:{attributes?:Attr[]}}>('/api/org/mnt/operations',{action:'catalog_spec',code,kind:'services',catalogCode:x.code});setAttrs(r.spec.attributes||[]);}catch(e){setError(e instanceof Error?e.message:'Could not load the service specification.');}};
 const missing=mode==='raise'?[!item&&'service',!form.glCode.trim()&&'GL account',!verified&&'verification of the cost center and GL account',!/^\d{4}-\d{2}-\d{2}$/.test(form.dateRequired)&&'date required',form.budget!==''&&!(Number(form.budget)>=0)&&'valid estimate',...attrs.filter(a=>a.required&&!String(values[a.code]??'').trim()).map(a=>a.name)].filter(Boolean):[!form.poId.trim()&&'order number',!(Number(form.lineNo)>0)&&'line number'].filter(Boolean);
 const submit=async()=>{if(missing.length)return setError('Complete: '+missing.join(', ')+'.');setBusy(true);setError('');try{
   if(mode==='raise')await callBackend('/api/org/mnt/operations',{action:'procure_external',code,taskId,kind,resourceId,catalogCode:item!.code,attributes:values,glCode:form.glCode.trim(),dateRequired:form.dateRequired,budget:form.budget,urgency:form.urgency,postingVerified:verified});
   else await callBackend('/api/org/mnt/operations',{action:'secure_external',code,taskId,kind,resourceId,poId:form.poId.trim(),lineNo:Number(form.lineNo)});
   setMode('');onDone();
  }catch(e){setError(e instanceof Error?e.message:'Could not save.');}finally{setBusy(false);}};
 const secured=entry?.status==='secured';
 return <div className='space-y-2 rounded-lg border border-line p-2'>
  <p className='text-sm font-medium'>Purchase of the {label}</p>
  {!entry?.requirementId&&<p className='text-xs text-soft'>Not bought yet. Raise a purchase requirement; it follows manager approval and the chart of authority, and its acceptance posts the cost to this work order.</p>}
  {entry?.requirementId&&<p className='text-xs'>Requirement {entry.requirementId}{secured?' · order '+entry.poId+' line '+entry.lineNo+(entry.vendorName?' · '+entry.vendorName:''):' · waiting for the approved purchase order'}</p>}
  {error&&<Alert tone='error'>{error}</Alert>}
  {canPlan&&!mode&&!entry?.requirementId&&<Button variant='secondary' onClick={()=>setMode('raise')}>Raise purchase requirement</Button>}
  {canPlan&&!mode&&entry?.requirementId&&!secured&&<Button variant='secondary' onClick={()=>setMode('link')}>Link purchase order</Button>}
  {mode==='raise'&&<div className='space-y-2'>
   <CatalogPicker kind='services' onSelect={x=>void pick(x)}/>
   {item&&<p className='rounded-lg border border-line p-2 text-sm'>{item.name} · {item.code}</p>}
   {attrs.map(a=><Field key={a.code} label={a.name+(a.required?' *':'')+(a.unit?' ('+a.unit+')':'')} value={values[a.code]??''} onChange={e=>setValues(v=>({...v,[a.code]:e.target.value}))}/>)}
   <MntGlSelector code={code} purchase value={form.glCode} label='Choose purchase GL account' onChange={v=>{set('glCode',v);setVerified(false);}}/>
   <label className='flex min-h-11 items-start gap-2 rounded-xl border border-line p-2 text-sm'><input type='checkbox' className='mt-0.5 h-5 w-5' checked={verified} onChange={e=>setVerified(e.target.checked)}/><span>I verified the posting: the work order cost center and GL account <b className='font-mono'>{form.glCode.trim()||'—'}</b>.</span></label>
   <Field label='Date required *' type='date' value={form.dateRequired} onChange={e=>set('dateRequired',e.target.value)}/>
   <Field label='Estimated cost (optional)' type='number' min={0} value={form.budget} onChange={e=>set('budget',e.target.value)}/>
   <MntSelect label='Urgency' value={form.urgency} onChange={e=>set('urgency',e.target.value)}><option value='low'>Low</option><option value='medium'>Medium</option><option value='high'>High</option></MntSelect>
  </div>}
  {mode==='link'&&<div className='space-y-2'>
   <Field label='Approved purchase order number *' value={form.poId} onChange={e=>set('poId',e.target.value)}/>
   <Field label='Service line number *' type='number' min={1} value={form.lineNo} onChange={e=>set('lineNo',e.target.value)}/>
  </div>}
  {mode&&<div className='flex flex-wrap gap-2'><Button busy={busy} disabled={busy} onClick={()=>void submit()}>{mode==='raise'?'Submit purchase requirement':'Link order'}</Button><Button variant='secondary' disabled={busy} onClick={()=>{setMode('');setError('')}}>Cancel</Button></div>}
 </div>;
}
