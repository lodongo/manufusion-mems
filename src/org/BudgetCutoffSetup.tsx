import {useState} from 'react';
import {CalendarClock} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Alert,SelectField} from '../components/ui';
import {Button,Spinner,useLoad} from '../admin/kit';
import {useConfirm} from '../components/screen';
import {Card} from './finKit';
import type {CutoffMode,ResolvedCutoff} from '../../backend/budgetCycleSetup';

type BasePeriod={no:number;name:string;status:string;special:boolean};
type YearSetup={fy:number;label:string;baseFy:number;baseLabel:string;basePeriods:BasePeriod[];version:number;resolved:ResolvedCutoff;
 setup:null|{mode:CutoffMode;cutoff:number;version:number;updatedAt:string;updatedBy:string;reason:string}};
type SetupData={canEdit:boolean;years:YearSetup[]};
const code=(no:number)=>'R'+String(no).padStart(2,'0');
const modeLabel:Record<CutoffMode,string>={rolling:'Rolling — latest closed reference period',fixed:'Fixed reference period'};

/** One-line explanation of which reference periods feed suggestions. Shared with the preparation screens. */
export function cutoffSummary(r:{mode:CutoffMode;cutoff:number;configured?:boolean;provisional?:boolean},periods:readonly {no:number;name:string}[]){
 const last=periods.length?periods[periods.length-1].no:0,at=periods.find(p=>p.no===r.cutoff);
 const text=r.cutoff===0?'No actuals — RE for every reference period':r.cutoff>=last?'Actuals for every reference period':'Actuals '+code(periods[0].no)+'–'+code(r.cutoff)+(at?' (to '+at.name+')':'')+', RE '+code(r.cutoff+1)+'–'+code(last);
 return text+' · '+(r.mode==='rolling'?'rolling':'fixed')+(r.configured===false?' (default)':'')+(r.provisional?' · includes periods not yet closed (provisional actuals)':'');
}

/** Visual strip of reference periods; text labels carry the meaning, colour only reinforces it. */
export function CutoffStrip({periods,cutoff,lastClosed,onPick,disabled}:{periods:readonly BasePeriod[];cutoff:number;lastClosed:number;onPick?:(no:number)=>void;disabled?:boolean}){
 return <div className='flex gap-1.5 overflow-x-auto pb-1' role='group' aria-label='Reference periods: actual or RE'>
  {periods.map(p=>{
   const actual=p.no<=cutoff,isCut=p.no===cutoff,closed=p.no<=lastClosed;
   return <button key={p.no} type='button' disabled={disabled||!onPick} onClick={()=>onPick?.(p.no)} aria-pressed={isCut}
    title={p.name+' · '+p.status+(closed?'':' · not closed')}
    className={`flex min-h-14 min-w-[4.5rem] flex-1 flex-col items-center justify-center rounded-xl border px-1 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default ${actual?'border-brand bg-brand text-onbrand':'border-line bg-page text-ink'} ${isCut?'ring-2 ring-offset-2 ring-brand ring-offset-panel':''}`}>
    <span className='font-bold'>{code(p.no)}</span><span className='opacity-80'>{p.status}</span><span className='text-[10px] font-semibold uppercase tracking-wide'>{actual?'Actual':'RE'}</span>
   </button>;
  })}
 </div>;
}

function YearCard({le,year,canEdit,onSaved}:{le:string;year:YearSetup;canEdit:boolean;onSaved:()=>void}){
 const [mode,setMode]=useState<CutoffMode>(year.setup?.mode??'rolling');
 const [cutoff,setCutoff]=useState<number>(year.setup?.mode==='fixed'?year.setup.cutoff:year.resolved.cutoff);
 const {ask,sheet}=useConfirm();
 const lastClosed=year.resolved.lastClosed,effective=mode==='rolling'?lastClosed:cutoff;
 const dirty=mode!==(year.setup?.mode??'rolling')||(mode==='fixed'&&cutoff!==(year.setup?.mode==='fixed'?year.setup.cutoff:-1));
 const save=()=>ask({title:'Save actuals cutoff for '+year.label+'?',confirmLabel:'Save set-up',message:'Suggested figures for every cost center use this cutoff. Saved GL worksheets adopt it when next saved; budget figures already entered are not changed.',reason:{label:'Reason',minLength:10}},async reason=>{
  await callBackend('/api/org/fin/budget-setup/save',{leId:le,fy:year.fy,mode,cutoff:mode==='fixed'?cutoff:0,expectedVersion:year.version,reason});
  onSaved();
 });
 return <Card title={year.label} right={<span className='text-xs text-muted'>Reference {year.baseLabel}</span>}>
  {sheet}
  <p className='text-sm text-muted'>{lastClosed?'Reference year closed through '+code(lastClosed)+' · '+(year.basePeriods.find(p=>p.no===lastClosed)?.name??''):'No reference period is closed yet'}.</p>
  <SelectField label='Actuals cutoff' value={mode} disabled={!canEdit} onChange={e=>{const m=e.target.value as CutoffMode;setMode(m);if(m==='fixed')setCutoff(effective)}}>
   {(['rolling','fixed'] as CutoffMode[]).map(m=><option key={m} value={m}>{modeLabel[m]}</option>)}
  </SelectField>
  {mode==='fixed'&&<SelectField label='Last period that uses actuals' value={String(cutoff)} disabled={!canEdit} onChange={e=>setCutoff(Number(e.target.value))}>
   <option value='0'>None — RE for every period</option>
   {year.basePeriods.map(p=><option key={p.no} value={p.no}>{code(p.no)} · {p.name} ({p.status}{p.no>lastClosed?', not closed':''})</option>)}
  </SelectField>}
  <CutoffStrip periods={year.basePeriods} cutoff={effective} lastClosed={lastClosed} disabled={!canEdit||mode!=='fixed'} onPick={setCutoff}/>
  <p className='text-sm'><strong>Suggestions:</strong> {cutoffSummary({mode,cutoff:effective,provisional:effective>lastClosed},year.basePeriods)}</p>
  {mode==='rolling'&&<p className='text-xs text-muted'>The cutoff moves forward automatically each time a reference period is closed.</p>}
  {mode==='fixed'&&effective>lastClosed&&<Alert tone='warn'>Periods after {code(lastClosed)} are not closed; their actuals are provisional and can still change.</Alert>}
  <p className='text-xs text-muted'>{year.setup?'Version '+year.setup.version+' · '+year.setup.updatedAt.slice(0,16).replace('T',' ')+(year.setup.updatedBy?' · '+year.setup.updatedBy:'')+(year.setup.reason?' · '+year.setup.reason:''):'Not saved — the rolling default applies.'}</p>
  {canEdit&&<Button disabled={!dirty} onClick={save}>Save cutoff</Button>}
 </Card>;
}

export default function BudgetCutoffSetup({leId}:{leId:string}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<SetupData>('/api/org/fin/budget-setup/get',{leId}),[leId]);
 return <section className='space-y-3' aria-labelledby='cutoff-setup-title'>
  <div className='flex items-start gap-3'><CalendarClock className='mt-1 h-5 w-5 text-brand' aria-hidden='true'/><div><h2 id='cutoff-setup-title' className='text-lg font-bold'>Actuals / RE cutoff</h2><p className='text-sm text-muted'>For each year open for budgeting, choose the last reference-year period that uses posted actuals. Later periods use the revised estimate (RE). This drives the suggested figures in budget preparation.</p></div></div>
  {loading?<Spinner/>:error||!data?<><Alert tone='error'>{error||'Cutoff set-up unavailable.'}</Alert><Button variant='secondary' onClick={reload}>Retry</Button></>:
   !data.years.length?<Alert tone='info'>No financial year is open for budgeting with an initialized reference year. Enable budgeting in the Financial calendar.</Alert>:
   <>{!data.canEdit&&<Alert tone='info'>View only. FIN.setup.manage for this legal entity is required to change the cutoff.</Alert>}
    {data.years.map(y=><YearCard key={y.fy+':'+y.version} le={leId} year={y} canEdit={data.canEdit} onSaved={reload}/>)}</>}
 </section>;
}
