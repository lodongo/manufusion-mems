import {useEffect,useState} from 'react';
import {callBackend} from '../lib/backend';
import {Alert,Field,SelectField} from '../components/ui';
import {Button,Spinner,useLoad} from '../admin/kit';
import {Frame,Card,go,useEntity,fmt,type Entity} from './finKit';
import {FinancialYears} from './FinCalendar';
import BudgetPolicyPage from './BudgetPolicyPage';
import BudgetCutoffSetup,{cutoffSummary} from './BudgetCutoffSetup';
import BudgetGrid from './BudgetGrid';
import type {ResolvedCutoff} from '../../backend/budgetCycleSetup';
import {majorFromMinor,currencyDigits} from '../../backend/corporateBudget';
import type {DraftInputs,DraftPeriod,LedgerPeriod,DraftDriver} from '../../backend/budgetDraft';
const API='/api/org/fin/budget-draft/';
type Account={code:string;name:string;normalBalance:string;statement:string};
type Options={currency:string;centres:{id:string;code:string;name:string;path:string;canEdit:boolean}[];years:{fy:number;label:string;budgetEnabled?:boolean;periods:DraftPeriod[]}[]};
type Saved={inputs:DraftInputs;missing:number[];result:null|{baseMinor:number;normalizedMinor:number;proposedMinor:number;onceOffMinor:number;steps:{id:string;adjustmentMinor:number}[];allocations:{periodId:string;amountMinor:number}[]};updatedAt:string;updatedBy:string};
type Line={ledger:LedgerPeriod[];version:number;saved:Saved|null;currency:string;canEdit:boolean;base:DraftPeriod[];target:DraftPeriod[];account:Account;cutoff:ResolvedCutoff};
type Key={leId:string;ccId:string;fy:number;glCode:string};
const initial=(line:Line):DraftInputs=>({cutoff:line.cutoff.cutoff,manual:[],nonRecurring:'0',newOnceOff:'0',adjustmentReason:'',fixedShare:'100',drivers:[],phasing:'equal',weights:line.target.map(p=>({no:p.no,weight:p.special?'0':'1'}))});
const number=(n:number,c:string)=>fmt(majorFromMinor(n,c),currencyDigits(c));
function Editor({selection,line}:{selection:Key;line:Line}){
 // The actuals cutoff comes from Budget setup; the server applies it on save.
 const [inputs,setInputs]=useState<DraftInputs>(()=>({...(line.saved?.inputs??initial(line)),cutoff:line.cutoff.cutoff}));
 const savedCutoff=line.saved?.inputs?.cutoff;
 const [saved,setSaved]=useState<Saved|null>(line.saved),[version,setVersion]=useState(line.version),[busy,setBusy]=useState(false),[error,setError]=useState(''),[dirty,setDirty]=useState(false);
 const set=<K extends keyof DraftInputs>(key:K,value:DraftInputs[K])=>{setInputs(s=>({...s,[key]:value}));setDirty(true);setError('')};
 const changeManual=(no:number,key:'amount'|'reason',value:string)=>{const existing=inputs.manual.find(m=>m.no===no)??{no,amount:'',reason:''};set('manual',[...inputs.manual.filter(m=>m.no!==no),{...existing,[key]:value}])};
 const changeDriver=(i:number,patch:Partial<DraftDriver>)=>set('drivers',inputs.drivers.map((d,j)=>j===i?{...d,...patch}:d));
 const ledger=new Map(line.ledger.map(l=>[l.no,l]));
 const can=line.canEdit&&!busy;
 const save=async()=>{setBusy(true);setError('');try{const r=await callBackend<{saved:Saved;version:number}>(API+'save',{...selection,expectedVersion:version,inputs});setSaved(r.saved);setInputs(r.saved.inputs);setVersion(r.version);setDirty(false)}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}};
 return <div className='space-y-3'>
  <Card title={line.account.code+' · '+line.account.name}>
   <p className='text-sm text-muted'>Currency: {line.currency} · Signed {line.account.normalBalance}-normal period movement. Balance sheet account movements are not closing balances. Draft only; no expenditure authority.</p>
   {currencyDigits(line.currency)!==2&&<Alert tone='warn'>Ledger uses cents; automatic actuals are disabled for this currency. Use documented manual entries.</Alert>}
   <div className='rounded-xl border border-line bg-page p-3 text-sm'><p className='font-semibold'>Actuals cutoff (from Budget setup)</p><p>{cutoffSummary(line.cutoff,line.base)}</p></div>
   {savedCutoff!==undefined&&savedCutoff!==line.cutoff.cutoff&&<Alert tone='warn'>This worksheet was saved with cutoff R{String(savedCutoff).padStart(2,'0')}. It is recalculated with the configured cutoff when you save.</Alert>}
   <p className='text-xs text-muted'>Posted balances through the cutoff take precedence. Missing actuals and RE require manual amount and source. Zero is a valid explicit amount. Open period actuals remain provisional.</p>
   <div className='space-y-2 max-h-[65dvh] overflow-y-auto'>{line.base.map(p=>{
    const l=p.no<=inputs.cutoff?ledger.get(p.no):undefined,m=inputs.manual.find(m=>m.no===p.no);
    return <div key={p.no} className='rounded-xl border border-line p-3 space-y-2'><div className='flex flex-wrap items-center justify-between gap-2'><strong className='text-sm'>R{String(p.no).padStart(2,'0')} · {p.name}</strong><span className='text-xs text-muted'>{p.no<=inputs.cutoff?'Actual':'RE'} · {p.status}</span></div>{l?<p className='text-sm font-medium'>{number(l.amountMinor,line.currency)} · Posted balance (read only)</p>:<><Field label='Amount' type='text' inputMode='decimal' placeholder='Missing' value={m?.amount??''} disabled={!can} onChange={e=>changeManual(p.no,'amount',e.target.value)}/><Field label='Source / reason' value={m?.reason??''} disabled={!can} onChange={e=>changeManual(p.no,'reason',e.target.value)}/></>}</div>
   })}</div>
  </Card>
  <Card title='Baseline adjustments and drivers'>
   <Field label='Non-recurring amount to remove (signed)' inputMode='decimal' value={inputs.nonRecurring} disabled={!can} onChange={e=>set('nonRecurring',e.target.value)}/>
   <Field label='New once-off amount (signed)' inputMode='decimal' value={inputs.newOnceOff} disabled={!can} onChange={e=>set('newOnceOff',e.target.value)}/>
   <Field label='Exceptional adjustment reason' value={inputs.adjustmentReason} disabled={!can} onChange={e=>set('adjustmentReason',e.target.value)}/>
   <Field label='Fixed component share (%)' inputMode='decimal' value={inputs.fixedShare} disabled={!can} onChange={e=>set('fixedShare',e.target.value)}/>
   <p className='text-xs text-muted'>The remainder is variable. Drivers are draft line assumptions, not approved annual driver values. Apply volume to the variable component only where relevant.</p>
   {inputs.drivers.map((d,i)=><div key={i} className='rounded-xl border border-line p-3 space-y-2'>
    <Field label={'Driver '+(i+1)+' name'} value={d.name} disabled={!can} onChange={e=>changeDriver(i,{name:e.target.value})}/>
    <SelectField label='Applicable component' value={d.component} disabled={!can} onChange={e=>changeDriver(i,{component:e.target.value as DraftDriver['component']})}><option value='fixed'>Fixed</option><option value='variable'>Variable</option></SelectField>
    <SelectField label='Calculation' value={d.method} disabled={!can} onChange={e=>changeDriver(i,{method:e.target.value as DraftDriver['method']})}><option value='additive'>Additive — original component</option><option value='compound'>Compounded — adjusted component</option></SelectField>
    <Field label='Rate (%)' inputMode='decimal' value={d.rate} disabled={!can} onChange={e=>changeDriver(i,{rate:e.target.value})}/><Field label='Exposure (%)' inputMode='decimal' value={d.exposure} disabled={!can} onChange={e=>changeDriver(i,{exposure:e.target.value})}/>
    {can&&<Button variant='secondary' onClick={()=>set('drivers',inputs.drivers.filter((_,j)=>j!==i))}>Remove driver</Button>}
   </div>)}
   {can&&<Button variant='secondary' disabled={inputs.drivers.length>=30} onClick={()=>set('drivers',[...inputs.drivers,{name:'',component:'variable',method:'additive',rate:'0',exposure:'100'}])}>Add adjustment driver</Button>}
  </Card>
  <Card title='Next-year period allocation'>
   <SelectField label='Phasing method' value={inputs.phasing} disabled={!can} onChange={e=>set('phasing',e.target.value as DraftInputs['phasing'])}><option value='equal'>Equal ordinary periods</option><option value='manual'>Manual relative weights</option><option value='amounts'>Period amounts (budget grid)</option></SelectField>
   {inputs.phasing==='amounts'&&<><p className='text-xs text-muted'>The budget for each period is the amount entered. Blank means zero. The calculated ceiling above remains a reference.</p><div className='grid grid-cols-2 gap-2'>{line.target.map(p=><Field key={p.no} label={'R'+String(p.no).padStart(2,'0')+' · '+p.name} inputMode='decimal' disabled={!can} value={inputs.amounts?.find(a=>a.no===p.no)?.amount??''} onChange={e=>set('amounts',[...(inputs.amounts??[]).filter(a=>a.no!==p.no),{no:p.no,amount:e.target.value}])}/>)}</div></>}
   {inputs.phasing==='manual'&&<><p className='text-xs text-muted'>Weights are normalized to the annual amount. Zero excludes that period.</p><div className='grid grid-cols-2 gap-2'>{line.target.map(p=><Field key={p.no} label={'R'+String(p.no).padStart(2,'0')} inputMode='decimal' disabled={!can} value={inputs.weights.find(w=>w.no===p.no)?.weight??'0'} onChange={e=>set('weights',[...inputs.weights.filter(w=>w.no!==p.no),{no:p.no,weight:e.target.value}])}/>)}</div></>}
  </Card>
  <Card title='Saved calculation'>
   {dirty&&<Alert tone='warn'>Unsaved changes — the result below belongs to the previous saved version.</Alert>}
   {!saved?<p className='text-sm text-muted'>Save draft to calculate on the server.</p>:<><p className='text-xs text-muted'>Draft v{version} · {saved.updatedAt}</p>{saved.result?<><div className='grid grid-cols-2 gap-3'>{[['Actuals + RE',saved.result.baseMinor],['Normalized baseline',saved.result.normalizedMinor],['Proposed annual ceiling',saved.result.proposedMinor],['New once-offs',saved.result.onceOffMinor]].map(([label,amount])=><div key={label} className='rounded-xl border border-line p-3'><p className='text-xs text-muted'>{label}</p><p className='font-semibold break-all'>{number(Number(amount),line.currency)}</p></div>)}</div><div className='space-y-1'>{saved.result.steps.map((s,i)=><p className='text-sm' key={s.id}>{saved.inputs.drivers[i]?.name??s.id}: {number(s.adjustmentMinor,line.currency)}</p>)}</div><div className='grid grid-cols-2 gap-2'>{saved.result.allocations.map(a=><div key={a.periodId} className='border-t border-line py-2 text-sm'>R{a.periodId.padStart(2,'0')} · {number(a.amountMinor,line.currency)}</div>)}</div></>:<Alert tone='warn'>Draft saved; missing reference periods: {saved.missing.join(', ')}. No annual ceiling calculated.</Alert>}</>}
  </Card>
  {error&&<Alert tone='error'>{error}</Alert>}
  {line.canEdit&&<div className='sticky bottom-0 bg-panel border border-line rounded-xl p-3'><Button disabled={busy} onClick={save}>{busy?'Saving…':'Save draft & calculate'}</Button></div>}
 </div>;
}
function LineLoader({selection}:{selection:Key}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Line>(API+'get',selection),[selection.leId,selection.ccId,selection.fy,selection.glCode]);
 if(loading)return <Spinner/>;if(error||!data)return <><Alert tone='error'>{error||'Worksheet unavailable.'}</Alert><Button variant='secondary' onClick={reload}>Retry</Button></>;
 return <Editor key={selection.glCode+':'+data.version} selection={selection} line={data}/>;
}
function Preparation({leId,fy,setFy}:{leId:string;fy:string;setFy:(v:string)=>void}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Options>(API+'options',{leId}),[leId]);
 const [cc,setCc]=useState(''),[gl,setGl]=useState('');useEffect(()=>{setCc('');setGl('')},[leId]);useEffect(()=>setGl(''),[cc,fy]);
 if(loading)return <Spinner/>;if(error||!data)return <><Alert tone='error'>{error||'Budget scope unavailable.'}</Alert><Button variant='secondary' onClick={reload}>Retry</Button></>;
 const years=data.years.filter(y=>y.budgetEnabled!==false&&data.years.some(b=>b.fy===y.fy-1));
 // Only cost centers within the person's budget responsibility (owner or scoped Finance setup manager; super users in test mode) are selectable.
 const centres=data.centres.filter(c=>c.canEdit),viewOnly=data.centres.length-centres.length,centre=centres.find(c=>c.id===cc);
 return <div className='space-y-3'><Card title='Actuals + RE budget preparation'><p className='text-sm text-muted'>Select a cost center and target year. Save each GL worksheet individually. Only authorized owners and scoped Finance managers can edit.</p>
  <SelectField label='Cost center' value={cc} onChange={e=>setCc(e.target.value)}><option value=''>Select cost center</option>{centres.map(c=><option key={c.id} value={c.id}>{c.code} · {c.path}</option>)}</SelectField>
  {!centres.length?<Alert tone='info'>No cost center in this legal entity is within your budget responsibility.</Alert>:viewOnly>0&&<p className='text-xs text-muted'>{centres.length} cost centers match your budget responsibility; {viewOnly} others you can view are not selectable here.</p>}
  <SelectField label='Target financial year' value={fy} onChange={e=>setFy(e.target.value)}><option value=''>Select financial year</option>{years.map(y=><option key={y.fy} value={y.fy}>{y.label} (baseline {y.fy-1})</option>)}</SelectField>
  {!data.currency&&<Alert tone='warn'>Configure functional currency in Finance Setup.</Alert>}
  {!years.length&&<><Alert tone='warn'>Initialize consecutive reference and target financial years in Financial Calendar.</Alert><Button variant='secondary' onClick={()=>go('fin_calendar')}>Open Financial Calendar</Button></>}
 </Card>{centre&&fy&&data.currency&&<BudgetGrid key={cc+'_'+fy} leId={leId} ccId={cc} fy={Number(fy)} ccLabel={centre.code+' · '+centre.name} onOpenWorksheet={setGl}/>}
  {centre&&fy&&gl&&<div className='space-y-2'><div className='flex items-center justify-between gap-2'><h3 className='font-bold'>GL worksheet</h3><Button variant='secondary' onClick={()=>setGl('')}>Close worksheet</Button></div><LineLoader key={cc+fy+gl} selection={{leId,ccId:cc,fy:Number(fy),glCode:gl}}/><p className='text-xs text-muted'>Reload the grid after saving here to refresh its figures.</p></div>}</div>;
}
type Section='years'|'calendar'|'preparation'|'setup'|'guide';
function BudgetYears({le,fy,setFy,onPrepare}:{le:Entity;fy:string;setFy:(v:string)=>void;onPrepare:()=>void}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Options>(API+'options',{leId:le.id}),[le.id]);
 const available=(data?.years??[]).filter(y=>y.budgetEnabled!==false&&data?.years.some(b=>b.fy===y.fy-1));
 const baseline=data?.years.find(y=>y.fy===Number(fy)-1);
 const target=available.find(y=>y.fy===Number(fy));
 return <div className='space-y-3'><Card title='Financial year & budget cycle'><p className='text-sm text-muted'>Select the target year for this workspace. Both the reference year and target year must be initialized in the shared Finance calendar. The actuals cutoff for each target year is configured under Budget setup.</p>
 {loading?<Spinner/>:error?<Alert tone='error'>{error}</Alert>:<><SelectField label='Target budget financial year' value={fy} onChange={e=>setFy(e.target.value)}><option value=''>Choose initialized target year</option>{available.map(y=><option key={y.fy} value={y.fy}>{y.label}</option>)}</SelectField>{target&&baseline?<><p className='text-sm'>Reference: {baseline.label} · {baseline.periods.length} periods</p><p className='text-sm'>Target: {target.label} · {target.periods.length} periods</p><Button onClick={onPrepare}>Continue to budget preparation</Button></>:<Alert tone='warn'>No target selected. Add and initialize missing years in Finance Setup, then refresh.</Alert>}</>}
 <Button variant='secondary' onClick={reload}>Refresh year readiness</Button><Button variant='secondary' onClick={()=>go('fin_setup/years')}>Open Finance setup</Button><Button variant='secondary' onClick={()=>go('fin_approvals')}>Open Finance approvals</Button></Card></div>;
}
export default function BudgetWorkspace({canEditPolicy}:{canEditPolicy:boolean}){
 const [tab,setTab]=useState<Section>('preparation'),ent=useEntity();
 const [fyByEntity,setFyByEntity]=useState<Record<string,string>>({});
 const leId=ent.le?.id??'',fy=fyByEntity[leId]??'';
 const setFy=(value:string)=>setFyByEntity(old=>({...old,[leId]:value}));
 return <Frame title='Budgeting & Financial Planning' subtitle='Actuals + RE · Cost center and GL level' onBack={()=>go('module/FIN')} nav={[{value:'years',label:'Financial year & cycle'},{value:'calendar',label:'Financial calendar configuration'},{value:'setup',label:'Budget setup'},{value:'preparation',label:'Budget preparation'},{value:'guide',label:'Readiness & guide'}]} navValue={tab} onNav={setTab}>
  {tab==='years'?(ent.le?<BudgetYears key={ent.le.id} le={ent.le} fy={fy} setFy={setFy} onPrepare={()=>setTab('preparation')}/>:<Alert tone='info'>Select a legal entity from Finance.</Alert>):tab==='calendar'?(ent.le?<FinancialYears key={ent.le.id} le={ent.le}/>:<Alert tone='info'>Select a legal entity from Finance.</Alert>):tab==='setup'?<div className='space-y-4'>{ent.le?<BudgetCutoffSetup key={ent.le.id} leId={ent.le.id}/>:<Alert tone='info'>Select a legal entity from Finance.</Alert>}<BudgetPolicyPage canEdit={canEditPolicy}/></div>:tab==='preparation'?(ent.le?<Preparation key={ent.le.id} leId={ent.le.id} fy={fy} setFy={setFy}/>:<Alert tone='info'>Select a legal entity from the Finance menu.</Alert>):<Card title='Budgeting readiness'><p className='text-sm'>1. Approve financial setup and configure the fiscal calendars. 2. Review the budget policy and GL adoption. 3. Select a cost center and next-year target; complete missing periods and draft assumptions. 4. Save each GL draft and review proposed ceilings and allocations.</p><p className='text-sm text-muted'>Available: preparation policy and draft worksheets. Pending: governed annual driver library, approved baseline snapshots, submission and consolidated approval, authorized budget activation, expenditure controls, RE cycles and integrated financial statements. Drafts do not authorize expenditure.</p></Card>}
 </Frame>;
}
