import {useEffect,useState} from 'react';
import {callBackend} from '../lib/backend';
import {Field,SelectField} from '../components/ui';
import {Screen} from '../components/screen';

type Centre={id:string;code:string;name:string};
type Period={no:number;name:string;start:string;end:string};
type Options={currency:string;accounts:Array<{code:string;name:string}>;years:Array<{fy:number;label:string;status:string;periods:Period[]}>};
type Preview={currency:string;amounts:Record<string,number>;note:string};
const msg=(e:unknown)=>e instanceof Error?e.message:'Unable to load budget information.';
const button='min-h-12 rounded-xl border border-line bg-panel px-4 text-sm font-semibold text-ink disabled:opacity-40';
export default function BudgetPreparationPage(){
 const [centres,setCentres]=useState<Centre[]>([]),[cc,setCc]=useState(''),[options,setOptions]=useState<Options|null>(null),[gl,setGl]=useState(''),[fy,setFy]=useState(''),[cutoff,setCutoff]=useState('');
 const [values,setValues]=useState<Record<number,string>>({}),[remove,setRemove]=useState(''),[recurring,setRecurring]=useState(''),[add,setAdd]=useState('');
 const [preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{let live=true;callBackend<{centres:Centre[]}>('/api/org/finance/budget-preparation/owners').then(r=>{if(live){setCentres(r.centres);setCc(r.centres[0]?.id||'')}}).catch(e=>{if(live)setError(msg(e))});return()=>{live=false}},[]);
 useEffect(()=>{let live=true;setOptions(null);setPreview(null);setGl('');setFy('');if(!cc)return;callBackend<Options>('/api/org/finance/budget-preparation/options',{costCenterId:cc}).then(r=>{if(live){setOptions(r);setGl(r.accounts[0]?.code||'');setFy(String(r.years[0]?.fy||''));setError('')}}).catch(e=>{if(live)setError(msg(e))});return()=>{live=false}},[cc]);
 const year=options?.years.find(y=>String(y.fy)===fy);
 useEffect(()=>{setValues({});setPreview(null);setCutoff(String(year?.periods[0]?.no||''))},[cc,fy]);
 const submit=async()=>{
  if(!year||!options)return;setBusy(true);setError('');setPreview(null);
  try{
   if(year.periods.some(p=>values[p.no]===undefined||values[p.no].trim()===''))throw Error('Enter an actual or RE amount for every fiscal period; enter 0 where applicable.');
   const adjustment=(label:string,amount:string)=>amount.trim()? [{label,amount:Number(amount)}]:[];
   const r=await callBackend<Preview>('/api/org/finance/budget-preparation/preview',{costCenterId:cc,glCode:gl,fy:Number(fy),actualThrough:Number(cutoff),values:year.periods.map(p=>({period:p.no,source:p.no<=Number(cutoff)?'actual':'re',amount:Number(values[p.no])})),removeOneOffs:adjustment('Current-year one-offs',remove),recurringChanges:adjustment('Recurring changes',recurring),newOneOffs:adjustment('New one-offs',add)});
   setPreview(r);
  }catch(e){setError(msg(e))}finally{setBusy(false)}
 };
 return <Screen title='Cost-centre budgeting' subtitle='Actuals + RE · calculation preview'>
  <div className='space-y-4 rounded-2xl border border-line bg-panel p-4'>
   <p className='text-sm text-muted'>This preview lets a cost-centre owner test a GL calculation. Entered actuals and RE are manual and unverified; no budget is saved, submitted or approved.</p>
   {error&&<p role='alert' className='rounded-xl bg-danger/10 p-3 text-sm text-danger'>{error}</p>}
   <SelectField label='My cost centre' value={cc} onChange={e=>setCc(e.target.value)}><option value=''>Select cost centre</option>{centres.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</SelectField>
   {!centres.length&&<p className='text-sm text-muted'>No active cost centre is assigned to you as owner.</p>}
   {options&&<><SelectField label='Budgetable GL account' value={gl} onChange={e=>{setGl(e.target.value);setPreview(null)}}><option value=''>Select account</option>{options.accounts.map(a=><option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</SelectField>
    {!options.accounts.length&&<p className='text-sm text-muted'>No eligible budgetable accounts are available. Ask Finance to review the GL master and account scope.</p>}
    <SelectField label='Source financial year' value={fy} onChange={e=>setFy(e.target.value)}><option value=''>Select financial year</option>{options.years.map(y=><option key={y.fy} value={y.fy}>{y.label} ({y.status})</option>)}</SelectField>
    {year&&<><SelectField label='Actuals through fiscal period' value={cutoff} onChange={e=>{setCutoff(e.target.value);setPreview(null)}}>{year.periods.map(p=><option key={p.no} value={p.no}>{p.name} · {p.start} to {p.end}</option>)}</SelectField>
     <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>{year.periods.map(p=><Field key={p.no} label={`${p.name} · ${p.no<=Number(cutoff)?'Actual':'RE'} (${options.currency})`} type='number' value={values[p.no]??''} onChange={e=>{setValues(v=>({...v,[p.no]:e.target.value}));setPreview(null)}}/>)}</div>
     <p className='text-xs text-muted'>Enter all periods, including the period between actuals and the remaining RE. Use negative amounts for corrections.</p>
     <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'><Field label='Remove current-year one-offs' type='number' value={remove} onChange={e=>{setRemove(e.target.value);setPreview(null)}}/><Field label='Recurring changes (+/−)' type='number' value={recurring} onChange={e=>{setRecurring(e.target.value);setPreview(null)}}/><Field label='New one-offs (+/−)' type='number' value={add} onChange={e=>{setAdd(e.target.value);setPreview(null)}}/></div>
     <button className={button} disabled={!gl||busy||!cutoff} type='button' onClick={()=>void submit()}>Calculate preview</button>
    </>}
   </>}
   {preview&&<div role='status' className='rounded-xl border border-line bg-page p-3 space-y-1'><p className='font-semibold'>Manual preview · {preview.currency}</p>{[['Actual to date','actual'],['Remaining RE','re'],['Estimated current year','estimatedYear'],['Remove current-year one-offs','removed'],['Normalised base','normalisedBase'],['Recurring changes','recurring'],['New one-offs','newOneOff'],['Proposed amount','proposed']].map(([label,key])=><p key={key} className='flex justify-between gap-3 text-sm'><span>{label}</span><strong>{preview.amounts[key]?.toLocaleString()}</strong></p>)}<p className='text-xs text-muted'>{preview.note}</p></div>}
  </div>
 </Screen>;
}
