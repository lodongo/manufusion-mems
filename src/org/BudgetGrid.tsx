import {Fragment,useMemo,useState,type ReactElement} from 'react';
import {ChevronDown,ChevronRight,Save,Wand2,FileText,Check} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Alert} from '../components/ui';
import {Button,Spinner,useLoad} from '../admin/kit';
import {fmt} from './finKit';
import {currencyDigits} from '../../backend/corporateBudget';
import type {ResolvedCutoff} from '../../backend/budgetCycleSetup';
import type {DraftInputs,DraftPeriod} from '../../backend/budgetDraft';
import {cutoffSummary} from './BudgetCutoffSetup';

/** Specialized financial planning grid (documented exception to RichTable: two-level period headers,
 * editable GL cells and hierarchical subtotals). Values are signed minor units from the server. */
type Suggested={no:number;kind:'actual'|'re';source:'ledger'|'manual'|'no_postings'|'missing';amountMinor:number|null};
type GridRow={code:string;name:string;normalBalance:string;statement:string;classCode:string;className:string;categoryCode:string;categoryName:string;groupCode:string;groupName:string;
 version:number;updatedAt:string;phasing:string;inputs:DraftInputs|null;suggested:Suggested[];budget:{no:number;amountMinor:number}[]|null};
type GridData={planning:{source:string;accounts:unknown[]};base:DraftPeriod[];target:DraftPeriod[];currency:string;canEdit:boolean;cutoff:ResolvedCutoff;grid:GridRow[]};
type Node={id:string;level:0|1|2;code:string;name:string;kids:Node[];rows:GridRow[]};

const sourceNames:Record<string,string>={cc_budget:'Approved for budgeting at cost center (unit) level',cc_adopted:'Adopted at cost center (unit) level',organization:'Approved at organization level',mems_default:'MEMS default catalogue (organization level)'};
const levelNames=['Category','Sub-category','Family'];
/** Exact minor → decimal string, no floating point. */
function decimalOf(minor:number,digits:number){
 const neg=minor<0,s=String(Math.abs(minor)).padStart(digits+1,'0');
 const out=digits?s.slice(0,-digits)+'.'+s.slice(-digits):s;
 return (neg?'-':'')+out.replace(/\.?0+$/,m=>m.startsWith('.')?'':m);
}
const clean=(v:string)=>v.replace(/[\s,]/g,'');
function minorOf(v:string,digits:number):number|null{
 const s=clean(v);if(!s)return 0;
 if(!/^-?\d+(?:\.\d+)?$/.test(s))return null;
 const neg=s.startsWith('-'),[w,f='']=s.replace('-','').split('.');if(f.length>digits)return null;
 const n=Number(w+f.padEnd(digits,'0'));return Number.isSafeInteger(n)?(neg?-n:n):null;
}
const sum=(ns:number[])=>ns.reduce((a,b)=>a+b,0);

function buildTree(rows:GridRow[]):Node[]{
 const top=new Map<string,Node>();
 const get=(m:Map<string,Node>,list:Node[],id:string,level:0|1|2,code:string,name:string)=>{let n=m.get(id);if(!n){n={id,level,code,name,kids:[],rows:[]};m.set(id,n);list.push(n)}return n};
 const roots:Node[]=[],sub=new Map<string,Node>(),fam=new Map<string,Node>();
 for(const r of rows){
  const c=get(top,roots,'c:'+r.classCode,0,r.classCode,r.className||'Unclassified');
  const s=get(sub,c.kids,'s:'+r.classCode+'|'+r.categoryCode,1,r.categoryCode,r.categoryName||'Unclassified');
  const f=get(fam,s.kids,'f:'+r.classCode+'|'+r.categoryCode+'|'+r.groupCode,2,r.groupCode,r.groupName||'Unclassified');
  f.rows.push(r);
 }
 const sort=(ns:Node[])=>{ns.sort((a,b)=>(a.code||'~').localeCompare(b.code||'~'));ns.forEach(n=>{sort(n.kids);n.rows.sort((a,b)=>a.code.localeCompare(b.code))})};
 sort(roots);return roots;
}
const leaves=(n:Node):GridRow[]=>[...n.rows,...n.kids.flatMap(leaves)];

export default function BudgetGrid({leId,ccId,fy,ccLabel,onOpenWorksheet}:{leId:string;ccId:string;fy:number;ccLabel:string;onOpenWorksheet:(gl:string)=>void}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<GridData>('/api/org/fin/budget-draft/accounts',{leId,ccId,fy,grid:true}),[leId,ccId,fy]);
 if(loading)return <Spinner/>;
 if(error||!data)return <><Alert tone='error'>{error||'Budget grid unavailable.'}</Alert><Button variant='secondary' onClick={reload}>Retry</Button></>;
 return <Grid key={leId+ccId+fy} data={data} leId={leId} ccId={ccId} fy={fy} ccLabel={ccLabel} reload={reload} onOpenWorksheet={onOpenWorksheet}/>;
}

function Grid({data,leId,ccId,fy,ccLabel,reload,onOpenWorksheet}:{data:GridData;leId:string;ccId:string;fy:number;ccLabel:string;reload:()=>void;onOpenWorksheet:(gl:string)=>void}){
 const digits=currencyDigits(data.currency),periods=data.target;
 const money=(minor:number|null)=>minor===null?'—':minor===0?'–':fmt(minor/10**digits,digits);
 const [rows,setRows]=useState<GridRow[]>(data.grid);
 const [edits,setEdits]=useState<Record<string,Record<number,string>>>({});
 const [depth,setDepth]=useState(3),[open,setOpen]=useState<Record<string,boolean>>({});
 const [busy,setBusy]=useState<Record<string,boolean>>({}),[errors,setErrors]=useState<Record<string,string>>({}),[notice,setNotice]=useState('');
 const tree=useMemo(()=>buildTree(rows),[rows]);
 const savedText=(r:GridRow,no:number)=>{const b=r.budget?.find(x=>x.no===no);return b&&b.amountMinor?decimalOf(b.amountMinor,digits):''};
 const text=(r:GridRow,no:number)=>edits[r.code]?.[no]??savedText(r,no);
 const budgetMinor=(r:GridRow,no:number)=>minorOf(text(r,no),digits)??0;
 const sugMinor=(r:GridRow,no:number)=>r.suggested.find(s=>s.no===no)?.amountMinor??0;
 const isDirty=(r:GridRow)=>!!edits[r.code]&&periods.some(p=>(minorOf(text(r,p.no),digits)??NaN)!==(r.budget?.find(x=>x.no===p.no)?.amountMinor??0));
 const invalid=(r:GridRow)=>periods.some(p=>minorOf(text(r,p.no),digits)===null);
 const setCell=(code:string,no:number,v:string)=>{setEdits(e=>({...e,[code]:{...e[code],[no]:v}}));setErrors(x=>({...x,[code]:''}))};
 const copySuggested=(r:GridRow)=>setEdits(e=>({...e,[r.code]:Object.fromEntries(periods.map(p=>{const s=r.suggested.find(x=>x.no===p.no);return [p.no,s&&s.amountMinor!==null?decimalOf(s.amountMinor,digits):(e[r.code]?.[p.no]??savedText(r,p.no))]}))}));
 const save=async(r:GridRow)=>{
  if(invalid(r)){setErrors(x=>({...x,[r.code]:'Enter valid amounts with at most '+digits+' decimal places.'}));return false}
  setBusy(b=>({...b,[r.code]:true}));setErrors(x=>({...x,[r.code]:''}));
  try{
   const base:DraftInputs=r.inputs??{cutoff:data.cutoff.cutoff,manual:[],nonRecurring:'0',newOnceOff:'0',adjustmentReason:'',fixedShare:'100',drivers:[],phasing:'amounts',weights:[]};
   const amounts=periods.map(p=>({no:p.no,amount:clean(text(r,p.no))})).filter(a=>a.amount);
   const res=await callBackend<{saved:{inputs:DraftInputs;updatedAt:string;budget:{allocations:{periodId:string;amountMinor:number}[]}|null};version:number}>('/api/org/fin/budget-draft/save',{leId,ccId,fy,glCode:r.code,expectedVersion:r.version,inputs:{...base,phasing:'amounts',amounts}});
   const alloc=res.saved.budget?.allocations??[];
   setRows(rs=>rs.map(x=>x.code===r.code?{...x,version:res.version,updatedAt:res.saved.updatedAt,inputs:res.saved.inputs,phasing:'amounts',budget:periods.map(p=>({no:p.no,amountMinor:alloc.find(a=>Number(a.periodId)===p.no)?.amountMinor??0}))}:x));
   setEdits(e=>{const n={...e};delete n[r.code];return n});
   return true;
  }catch(e){setErrors(x=>({...x,[r.code]:e instanceof Error?e.message:String(e)}));return false}
  finally{setBusy(b=>({...b,[r.code]:false}))}
 };
 const dirtyRows=rows.filter(isDirty);
 const saveAll=async()=>{setNotice('');let ok=0;for(const r of dirtyRows)if(await save(r))ok++;setNotice(ok+' of '+dirtyRows.length+' GL worksheets saved.')};
 const isOpen=(n:Node)=>open[n.id]??n.level<depth;
 const totals=(rs:GridRow[])=>({sug:periods.map(p=>sum(rs.map(r=>sugMinor(r,p.no)))),bud:periods.map(p=>sum(rs.map(r=>budgetMinor(r,p.no))))});
 const variance=(s:number,b:number)=>{if(!b)return {pct:'—',amt:'',cls:'text-muted'};const v=b-s,pct=s?((v/Math.abs(s))*100).toFixed(1)+'%':'n/a';return {pct:(v>0?'+':v<0?'−':'')+pct.replace('-',''),amt:(v>0?'+':v<0?'−':'')+money(Math.abs(v)),cls:v===0?'text-muted':'text-ink font-semibold'}};
 const savedCount=(rs:GridRow[])=>rs.filter(r=>r.budget&&!isDirty(r)).length;
 const all=totals(rows),allS=sum(all.sug),allB=sum(all.bud),allV=variance(allS,allB);
 const cell='px-2 py-1.5 text-right tabular-nums whitespace-nowrap border-b border-line';
 const sticky='sticky left-0 z-10';

 const numberCells=(t:{sug:number[];bud:number[]})=><>{periods.map((p,i)=><Fragment key={p.no}><td className={cell+' text-muted'}>{money(t.sug[i])}</td><td className={cell+' border-r'}>{money(t.bud[i])}</td></Fragment>)}</>;
 const totalCells=(s:number,b:number)=>{const v=variance(s,b);return <><td className={cell+' text-muted'}>{money(s)}</td><td className={cell+' font-semibold'}>{money(b)}</td><td className={cell}><span className={v.cls}>{v.pct}</span>{v.amt&&<span className='block text-[11px] text-muted'>{v.amt}</span>}</td></>};

 const renderNode=(n:Node):ReactElement=>{
  const rs=leaves(n),t=totals(rs),openNow=isOpen(n),pad=['pl-2','pl-6','pl-10'][n.level];
  const bg=n.level===0?'bg-soft font-bold':n.level===1?'bg-page font-semibold':'bg-panel font-semibold';
  return <Fragment key={n.id}>
   <tr className={bg}>
    <th scope='row' className={`${sticky} ${bg} ${pad} border-b border-r border-line py-1.5 pr-2 text-left`}>
     <button type='button' className='flex min-h-9 w-full items-center gap-2 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand' aria-expanded={openNow} onClick={()=>setOpen(o=>({...o,[n.id]:!openNow}))}>
      {openNow?<ChevronDown className='h-4 w-4 shrink-0' aria-hidden='true'/>:<ChevronRight className='h-4 w-4 shrink-0' aria-hidden='true'/>}
      <span className='w-14 shrink-0 text-xs text-muted'>{n.code}</span><span className='truncate'>{n.name}</span><span className='sr-only'>{levelNames[n.level]}</span>
     </button>
    </th>
    {numberCells(t)}{totalCells(sum(t.sug),sum(t.bud))}
    <td className={cell+' text-center text-xs font-normal text-muted'}>{savedCount(rs)} of {rs.length} saved</td>
   </tr>
   {openNow&&<>{n.kids.map(renderNode)}{n.rows.map(renderRow)}</>}
  </Fragment>;
 };
 const renderRow=(r:GridRow)=>{
  const dirty=isDirty(r),bad=invalid(r),rowS=sum(periods.map(p=>sugMinor(r,p.no))),rowB=sum(periods.map(p=>budgetMinor(r,p.no)));
  return <Fragment key={r.code}>
   <tr className='bg-panel'>
    <th scope='row' className={`${sticky} bg-panel border-b border-r border-line py-1.5 pl-16 pr-2 text-left font-normal`}>
     <button type='button' className='flex min-h-9 w-full items-center gap-2 rounded-lg text-left hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand' onClick={()=>onOpenWorksheet(r.code)} title='Open GL worksheet (RE estimates, drivers, adjustments)'>
      <span className='w-14 shrink-0 text-xs text-muted'>{r.code}</span><span className='truncate'>{r.name}</span>
     </button>
    </th>
    {periods.map(p=>{const s=r.suggested.find(x=>x.no===p.no);const v=text(r,p.no),ok=minorOf(v,digits)!==null;return <Fragment key={p.no}>
     <td className={cell+' text-muted'} title={s?(s.kind==='actual'?'Reference actual':'Reference RE')+' · '+(s.source==='ledger'?'posted balance':s.source==='manual'?'worksheet estimate':s.source==='no_postings'?'no posted balance':'not yet estimated'):''}>{money(s?.amountMinor??null)}</td>
     <td className={cell+' border-r min-w-[7.5rem]'}>
      <input aria-label={r.code+' '+r.name+' budget '+p.name} inputMode='decimal' disabled={!data.canEdit||busy[r.code]} value={v} placeholder='0' onChange={e=>setCell(r.code,p.no,e.target.value)}
       aria-invalid={!ok} className={`h-9 w-full rounded-lg border bg-page px-2 text-right tabular-nums text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-60 ${ok?'border-line':'border-danger'}`}/>
     </td></Fragment>})}
    {totalCells(rowS,rowB)}
    <td className={cell+' text-center'}>
     <div className='flex items-center justify-center gap-1.5'>
      {data.canEdit&&<button type='button' className='grid h-9 w-9 place-items-center rounded-lg border border-line bg-page focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand' title='Copy suggested figures into budget' aria-label={'Copy suggested figures into budget for '+r.code} onClick={()=>copySuggested(r)}><Wand2 className='h-4 w-4' aria-hidden='true'/></button>}
      {dirty?<Button className='h-9 px-3' busy={busy[r.code]} disabled={bad} onClick={()=>void save(r)}><Save className='h-4 w-4' aria-hidden='true'/>Save</Button>
       :r.budget?<span className='inline-flex items-center gap-1 text-xs font-semibold'><Check className='h-4 w-4 text-brand' aria-hidden='true'/>Saved v{r.version}</span>
       :<span className='text-xs text-muted'>{r.version?'Saved v'+r.version+' · no period budget':'Not started'}</span>}
     </div>
    </td>
   </tr>
   {errors[r.code]&&<tr><td colSpan={periods.length*2+5} className='border-b border-line px-2 py-1'><span role='alert' className='text-sm text-danger'>{r.code}: {errors[r.code]}</span></td></tr>}
  </Fragment>;
 };

 return <div className='space-y-3'>
  <div className='grid gap-2 sm:grid-cols-2 xl:grid-cols-4'>
   {[['Suggested · FY total',money(allS)],['Budget · FY total',money(allB)],['Budget vs suggested',allV.pct+(allV.amt?' ('+allV.amt+')':'')],['GL worksheets saved',savedCount(rows)+' of '+rows.length]].map(([l,v])=><div key={l} className='rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>{l} {l.includes('total')?'('+data.currency+')':''}</p><p className='break-all text-lg font-bold tabular-nums'>{v}</p></div>)}
  </div>
  <p className='text-sm'><strong>Suggested from {data.base.length?'reference year':''}:</strong> {cutoffSummary(data.cutoff,data.base)}. <span className='text-muted'>Change it under Budget setup.</span></p>
  <div className='flex flex-wrap items-center justify-between gap-2'>
   <div className='flex flex-wrap items-center gap-1.5' role='group' aria-label='Show rows down to'>
    <span className='text-sm text-muted'>Show down to</span>
    {['Categories','Sub-categories','Families','GL accounts'].map((l,i)=><button key={l} type='button' aria-pressed={depth===i&&!Object.keys(open).length} onClick={()=>{setDepth(i);setOpen({})}} className={`min-h-9 rounded-full border px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${depth===i&&!Object.keys(open).length?'border-brand bg-brand text-onbrand':'border-line bg-panel text-ink'}`}>{l}</button>)}
   </div>
   {data.canEdit&&<Button disabled={!dirtyRows.length||dirtyRows.some(invalid)} onClick={()=>void saveAll()}><Save className='h-4 w-4' aria-hidden='true'/>Save changed worksheets ({dirtyRows.length})</Button>}
  </div>
  {!data.canEdit&&<Alert tone='info'>View only. Only the cost center owner or a scoped Finance setup manager can edit these budgets.</Alert>}
  {notice&&<Alert tone='success'>{notice}</Alert>}
  {!rows.length?<Alert tone='warn'>No GL accounts are approved for budgeting on this cost center. Review GL adoption.</Alert>:
  <div className='max-h-[70dvh] overflow-auto rounded-xl border border-line bg-panel'>
   <table className='min-w-max border-separate border-spacing-0 text-sm' aria-label={'Budget by period for '+ccLabel}>
    <thead className='sticky top-0 z-20'>
     <tr className='bg-soft'>
      <th rowSpan={2} scope='col' className={`${sticky} z-30 min-w-[18rem] border-b border-r border-line bg-soft px-2 text-left`}>GL hierarchy · {data.currency}</th>
      {periods.map(p=>{const s=p.no<=data.cutoff.cutoff;return <th key={p.no} colSpan={2} scope='colgroup' className='border-b border-r border-line px-2 py-1.5 text-center'><span className='block'>{p.name}</span><span className='block text-[11px] font-normal text-muted'>Suggested from {s?'actual':'RE'}</span></th>})}
      <th colSpan={3} scope='colgroup' className='border-b border-line px-2 py-1.5 text-center'>FY total<span className='block text-[11px] font-normal text-muted'>Sum of all periods</span></th>
      <th rowSpan={2} scope='col' className='border-b border-l border-line px-2 text-center'>Worksheet</th>
     </tr>
     <tr className='bg-soft text-xs'>
      {periods.map(p=><Fragment key={p.no}><th scope='col' className='border-b border-line px-2 py-1 text-right font-medium text-muted'>Suggested</th><th scope='col' className='border-b border-r border-line px-2 py-1 text-right font-medium'>Budget</th></Fragment>)}
      <th scope='col' className='border-b border-line px-2 py-1 text-right font-medium text-muted'>Suggested</th><th scope='col' className='border-b border-line px-2 py-1 text-right font-medium'>Budget</th><th scope='col' className='border-b border-line px-2 py-1 text-right font-medium'>Variance</th>
     </tr>
    </thead>
    <tbody>{tree.map(renderNode)}</tbody>
    <tfoot className='sticky bottom-0 z-20'>
     <tr className='bg-soft font-bold'>
      <th scope='row' className={`${sticky} bg-soft border-r border-t border-line px-2 py-2 text-left`}>Total · {ccLabel}</th>
      {periods.map((p,i)=><Fragment key={p.no}><td className='border-t border-line px-2 text-right tabular-nums text-muted'>{money(all.sug[i])}</td><td className='border-r border-t border-line px-2 text-right tabular-nums'>{money(all.bud[i])}</td></Fragment>)}
      <td className='border-t border-line px-2 text-right tabular-nums text-muted'>{money(allS)}</td><td className='border-t border-line px-2 text-right tabular-nums'>{money(allB)}</td><td className='border-t border-line px-2 text-right'>{allV.pct}</td>
      <td className='border-t border-l border-line px-2 text-center text-xs font-normal'>{savedCount(rows)} of {rows.length} saved</td>
     </tr>
    </tfoot>
   </table>
  </div>}
  <p className='text-xs text-muted'>{sourceNames[data.planning.source]||data.planning.source} · {rows.length} GL accounts. Budget is entered only on GL rows; families, sub-categories and categories are subtotals. Saving a GL from this grid records its period amounts as the budget phasing. Suggested figures are reference only: RE periods come from each GL worksheet's documented estimates. Drafts do not authorize expenditure.</p>
  <Button variant='secondary' onClick={reload}><FileText className='h-4 w-4' aria-hidden='true'/>Reload from server</Button>
 </div>;
}
