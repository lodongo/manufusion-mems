import {Fragment,useEffect,useMemo,useState,type ReactElement} from 'react';
import {ChevronDown,ChevronRight,Save,Wand2,FileText,Check,Maximize2,Minimize2} from 'lucide-react';
import {Alert} from '../components/ui';
import {Button} from '../admin/kit';
import {fmt} from './finKit';
import {currencyDigits} from '../../backend/corporateBudget';
import {weightedBudgetPhasing} from '../../backend/budgetPreparation';
import type {ResolvedCutoff} from '../../backend/budgetCycleSetup';
import type {DraftInputs,DraftPeriod} from '../../backend/budgetDraft';
import {cutoffSummary} from './budgetCutoffText';

/** Specialized financial planning grid (documented exception to RichTable: two-level period headers,
 * editable GL cells and hierarchical subtotals). Values are signed minor units from the server. */
export type Suggested={no:number;kind:'actual'|'re';source:'ledger'|'manual'|'no_postings'|'missing';amountMinor:number|null};
export type GridRow={code:string;name:string;normalBalance:string;statement:string;classCode:string;className:string;categoryCode:string;categoryName:string;groupCode:string;groupName:string;
 version:number;updatedAt:string;phasing:string;inputs:DraftInputs|null;suggested:Suggested[];budget:{no:number;amountMinor:number}[]|null};
export type GridData={planning:{source:string;accounts:unknown[]};base:DraftPeriod[];target:DraftPeriod[];currency:string;canEdit:boolean;cutoff:ResolvedCutoff;grid:GridRow[]};
export type SaveResult={version:number;updatedAt:string;inputs:DraftInputs;allocations:{periodId:string;amountMinor:number}[]};
type Node={id:string;level:0|1|2;code:string;name:string;kids:Node[];rows:GridRow[]};
type Mode='period'|'gl';
type Spread='suggested'|'equal';

const sourceNames:Record<string,string>={cc_budget:'Approved for budgeting at cost center (unit) level',cc_adopted:'Adopted at cost center (unit) level',organization:'Approved at organization level',mems_default:'MEMS default catalogue (organization level)'};
const levelNames=['Category','Sub-category','Family'];
const MODE_KEY='mems.fin.budgetGrid.mode';
const readMode=():Mode=>{try{return localStorage.getItem(MODE_KEY)==='gl'?'gl':'period'}catch{return 'period'}};
const FULL_KEY='mems.fin.budgetGrid.fullscreen';
/** Budgeting opens in full screen by default; the choice is remembered per browser. */
const readFull=()=>{try{return localStorage.getItem(FULL_KEY)!=='off'}catch{return true}};
/** Exact minor → decimal string, no floating point. */
export function decimalOf(minor:number,digits:number){
 const neg=minor<0,s=String(Math.abs(minor)).padStart(digits+1,'0');
 const whole=digits?s.slice(0,-digits):s,frac=digits?s.slice(-digits).replace(/0+$/,''):'';
 return (neg?'-':'')+whole+(frac?'.'+frac:'');
}
const clean=(v:string)=>v.replace(/[\s,]/g,'');
export function minorOf(v:string,digits:number):number|null{
 const s=clean(v);if(!s)return 0;
 if(!/^-?\d+(?:\.\d+)?$/.test(s))return null;
 const neg=s.startsWith('-'),[w,f='']=s.replace('-','').split('.');if(f.length>digits)return null;
 const n=Number(w+f.padEnd(digits,'0'));return Number.isSafeInteger(n)?(neg?-n:n):null;
}
const sum=(ns:number[])=>ns.reduce((a,b)=>a+b,0);
/** Annual GL budget spread over the target periods: in the shape of the suggested figures, else evenly (year-end adjustment periods excluded). Exact to the minor unit. */
export function spreadAnnual(totalMinor:number,periods:readonly DraftPeriod[],suggested:readonly Suggested[],how:Spread){
 const shape=periods.map(p=>Math.abs(suggested.find(s=>s.no===p.no)?.amountMinor??0));
 const useShape=how==='suggested'&&shape.some(w=>w>0)&&shape.every(Number.isSafeInteger);
 const weights=periods.map((p,i)=>({periodId:String(p.no),weight:useShape?shape[i]:p.special?0:1}));
 if(weights.every(w=>!w.weight))weights.forEach(w=>w.weight=1);
 return weightedBudgetPhasing(totalMinor,weights).map(a=>({no:Number(a.periodId),amountMinor:a.amountMinor}));
}

function buildTree(rows:GridRow[]):Node[]{
 const roots:Node[]=[],top=new Map<string,Node>(),sub=new Map<string,Node>(),fam=new Map<string,Node>();
 const get=(m:Map<string,Node>,list:Node[],id:string,level:0|1|2,code:string,name:string)=>{let n=m.get(id);if(!n){n={id,level,code,name,kids:[],rows:[]};m.set(id,n);list.push(n)}return n};
 for(const r of rows){
  const c=get(top,roots,'c:'+r.classCode,0,r.classCode,r.className||'Unclassified');
  const s=get(sub,c.kids,'s:'+r.classCode+'|'+r.categoryCode,1,r.categoryCode,r.categoryName||'Unclassified');
  get(fam,s.kids,'f:'+r.classCode+'|'+r.categoryCode+'|'+r.groupCode,2,r.groupCode,r.groupName||'Unclassified').rows.push(r);
 }
 const sort=(ns:Node[])=>{ns.sort((a,b)=>(a.code||'~').localeCompare(b.code||'~'));ns.forEach(n=>{sort(n.kids);n.rows.sort((a,b)=>a.code.localeCompare(b.code))})};
 sort(roots);return roots;
}
const leaves=(n:Node):GridRow[]=>[...n.rows,...n.kids.flatMap(leaves)];

export function BudgetGridView({data,ccLabel,onSave,onReload,onOpenWorksheet}:{data:GridData;ccLabel:string;onSave:(r:GridRow,inputs:DraftInputs)=>Promise<SaveResult>;onReload:()=>void;onOpenWorksheet:(gl:string)=>void}){
 const digits=currencyDigits(data.currency),periods=data.target;
 const money=(minor:number|null)=>minor===null?'—':minor===0?'–':fmt(minor/10**digits,digits);
 const [mode,setModeState]=useState<Mode>(readMode);
 const setMode=(m:Mode)=>{setModeState(m);try{localStorage.setItem(MODE_KEY,m)}catch{/* preference only */}};
 const [rows,setRows]=useState<GridRow[]>(data.grid);
 const [edits,setEdits]=useState<Record<string,Record<number,string>>>({});
 const [annual,setAnnual]=useState<Record<string,string>>({}),[spread,setSpread]=useState<Record<string,Spread>>({});
 const [depth,setDepth]=useState(3),[open,setOpen]=useState<Record<string,boolean>>({});
 const [full,setFullState]=useState(readFull);
 const setFull=(v:boolean)=>{setFullState(v);try{localStorage.setItem(FULL_KEY,v?'on':'off')}catch{/* preference only */}};
 // Full screen: Escape exits; the page behind does not scroll.
 useEffect(()=>{if(!full)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setFull(false)};const prev=document.body.style.overflow;document.body.style.overflow='hidden';window.addEventListener('keydown',key);return()=>{window.removeEventListener('keydown',key);document.body.style.overflow=prev}},[full]);
 const openWorksheet=(gl:string)=>{setFull(false);onOpenWorksheet(gl)};
 const [busy,setBusy]=useState<Record<string,boolean>>({}),[errors,setErrors]=useState<Record<string,string>>({}),[notice,setNotice]=useState('');
 const tree=useMemo(()=>buildTree(rows),[rows]);
 const savedMinor=(r:GridRow,no:number)=>r.budget?.find(x=>x.no===no)?.amountMinor??0;
 const savedText=(r:GridRow,no:number)=>{const m=savedMinor(r,no);return m?decimalOf(m,digits):''};
 const text=(r:GridRow,no:number)=>edits[r.code]?.[no]??savedText(r,no);
 const budgetMinor=(r:GridRow,no:number)=>minorOf(text(r,no),digits)??0;
 const sugMinor=(r:GridRow,no:number)=>r.suggested.find(s=>s.no===no)?.amountMinor??0;
 const rowSug=(r:GridRow)=>sum(periods.map(p=>sugMinor(r,p.no))),rowBud=(r:GridRow)=>sum(periods.map(p=>budgetMinor(r,p.no)));
 const isDirty=(r:GridRow)=>!!edits[r.code]&&periods.some(p=>(minorOf(text(r,p.no),digits)??NaN)!==savedMinor(r,p.no));
 const invalid=(r:GridRow)=>periods.some(p=>minorOf(text(r,p.no),digits)===null)||(annual[r.code]!==undefined&&minorOf(annual[r.code],digits)===null);
 const clearError=(code:string)=>setErrors(x=>({...x,[code]:''}));
 const setCell=(code:string,no:number,v:string)=>{setEdits(e=>({...e,[code]:{...e[code],[no]:v}}));setAnnual(a=>{const n={...a};delete n[code];return n});clearError(code)};
 /** GL-account mode: one annual figure per GL, spread to periods exactly. */
 const applyAnnual=(r:GridRow,value:string,how:Spread)=>{
  setAnnual(a=>({...a,[r.code]:value}));setSpread(s=>({...s,[r.code]:how}));clearError(r.code);
  const total=minorOf(value,digits);if(total===null)return;
  const split=spreadAnnual(total,periods,r.suggested,how);
  setEdits(e=>({...e,[r.code]:Object.fromEntries(split.map(a=>[a.no,a.amountMinor?decimalOf(a.amountMinor,digits):'']))}));
 };
 const annualText=(r:GridRow)=>annual[r.code]??(r.budget||edits[r.code]?decimalOf(rowBud(r),digits):'');
 const copySuggested=(r:GridRow)=>{
  if(mode==='gl'){applyAnnual(r,decimalOf(rowSug(r),digits),'suggested');return}
  setEdits(e=>({...e,[r.code]:Object.fromEntries(periods.map(p=>{const s=r.suggested.find(x=>x.no===p.no);return [p.no,s&&s.amountMinor!==null?decimalOf(s.amountMinor,digits):text(r,p.no)]}))}));clearError(r.code);
 };
 const save=async(r:GridRow)=>{
  if(invalid(r)){setErrors(x=>({...x,[r.code]:'Enter valid amounts with at most '+digits+' decimal places.'}));return false}
  setBusy(b=>({...b,[r.code]:true}));clearError(r.code);
  try{
   const base:DraftInputs=r.inputs??{cutoff:data.cutoff.cutoff,manual:[],nonRecurring:'0',newOnceOff:'0',adjustmentReason:'',fixedShare:'100',drivers:[],phasing:'amounts',weights:[]};
   const amounts=periods.map(p=>({no:p.no,amount:clean(text(r,p.no))})).filter(a=>a.amount);
   const res=await onSave(r,{...base,phasing:'amounts',amounts});
   setRows(rs=>rs.map(x=>x.code===r.code?{...x,version:res.version,updatedAt:res.updatedAt,inputs:res.inputs,phasing:'amounts',budget:periods.map(p=>({no:p.no,amountMinor:res.allocations.find(a=>Number(a.periodId)===p.no)?.amountMinor??0}))}:x));
   setEdits(e=>{const n={...e};delete n[r.code];return n});setAnnual(a=>{const n={...a};delete n[r.code];return n});
   return true;
  }catch(e){setErrors(x=>({...x,[r.code]:e instanceof Error?e.message:String(e)}));return false}
  finally{setBusy(b=>({...b,[r.code]:false}))}
 };
 const dirtyRows=rows.filter(isDirty);
 const saveAll=async()=>{setNotice('');let ok=0;for(const r of dirtyRows)if(await save(r))ok++;setNotice(ok+' of '+dirtyRows.length+' GL worksheets saved.')};
 const isOpen=(n:Node)=>open[n.id]??n.level<depth;
 const totals=(rs:GridRow[])=>({sug:periods.map(p=>sum(rs.map(r=>sugMinor(r,p.no)))),bud:periods.map(p=>sum(rs.map(r=>budgetMinor(r,p.no))))});
 const variance=(s:number,b:number)=>{if(!b)return {pct:'—',amt:'',cls:'text-muted'};const v=b-s,pct=s?Math.abs((v/Math.abs(s))*100).toFixed(1)+'%':'n/a';const sign=v>0?'+':v<0?'−':'';return {pct:sign+pct,amt:sign+money(Math.abs(v)),cls:v===0?'text-muted':'font-semibold text-ink'}};
 const savedCount=(rs:GridRow[])=>rs.filter(r=>r.budget&&!isDirty(r)).length;
 const all=totals(rows),allS=sum(all.sug),allB=sum(all.bud),allV=variance(allS,allB);

 // Layout: the grid is its own scroll region in both directions; header rows, GL column and total row stay frozen.
 const td='border-b border-line px-2 py-1.5 text-right tabular-nums whitespace-nowrap';
 const nameCol='sticky left-0 border-b border-r border-line text-left align-top w-[12.5rem] min-w-[12.5rem] max-w-[12.5rem] sm:w-[22rem] sm:min-w-[22rem] sm:max-w-[22rem]';
 const headCell='sticky z-20 bg-page text-ink border-b border-line';
 const inputCls=(ok:boolean)=>`h-9 w-full min-w-[6.5rem] rounded-lg border bg-page px-2 text-right tabular-nums text-ink disabled:opacity-60 ${ok?'border-line':'border-danger'}`;
 const glMode=mode==='gl';
 const totalHead=<><th scope='col' className={headCell+' top-12 px-2 py-1 text-right font-medium text-muted'}>Suggested</th><th scope='col' className={headCell+' top-12 px-2 py-1 text-right font-medium'}>Budget</th><th scope='col' className={headCell+' top-12 border-r px-2 py-1 text-right font-medium'}>Variance</th></>;
 const totalCells=(s:number,b:number,input?:ReactElement)=>{const v=variance(s,b);return <><td className={td+' text-muted'}>{money(s)}</td><td className={td+' font-semibold'}>{input??money(b)}</td><td className={td+' border-r'}><span className={v.cls}>{v.pct}</span>{v.amt&&<span className='block text-[11px] text-muted'>{v.amt}</span>}</td></>};
 const periodCells=(t:{sug:number[];bud:number[]})=>periods.map((p,i)=><Fragment key={p.no}><td className={td+' text-muted'}>{money(t.sug[i])}</td><td className={td+' border-r'}>{money(t.bud[i])}</td></Fragment>);

 const renderNode=(n:Node):ReactElement=>{
  const rs=leaves(n),t=totals(rs),openNow=isOpen(n),pad=['pl-1','pl-2 sm:pl-4','pl-4 sm:pl-8'][n.level];
  const bg=n.level===0?'bg-page font-bold':n.level===1?'bg-page font-semibold':'bg-panel font-semibold';
  return <Fragment key={n.id}>
   <tr className={bg+(n.level===0?' [&>*]:border-t-2 [&>*]:border-t-line':'')}>
    <th scope='row' className={`${nameCol} z-10 ${bg} ${pad} py-1 pr-2`}>
     <button type='button' className='flex min-h-9 w-full items-start gap-1.5 rounded-lg text-left' aria-expanded={openNow} onClick={()=>setOpen(o=>({...o,[n.id]:!openNow}))}>
      {openNow?<ChevronDown className='mt-0.5 h-4 w-4 shrink-0' aria-hidden='true'/>:<ChevronRight className='mt-0.5 h-4 w-4 shrink-0' aria-hidden='true'/>}
      <span className='flex min-w-0 flex-col sm:flex-row sm:gap-2'><span className='text-xs font-normal text-muted sm:w-16 sm:shrink-0'>{n.code}</span><span className='whitespace-normal break-words'>{n.name}</span></span><span className='sr-only'>{levelNames[n.level]}</span>
     </button>
    </th>
    {glMode?<>{totalCells(sum(t.sug),sum(t.bud))}<td className={td}/>{periodCells(t)}</>:<>{periodCells(t)}{totalCells(sum(t.sug),sum(t.bud))}</>}
    <td className={td+' text-center text-xs font-normal text-muted'}>{savedCount(rs)} of {rs.length} saved</td>
   </tr>
   {openNow&&<>{n.kids.map(renderNode)}{n.rows.map(renderRow)}</>}
  </Fragment>;
 };
 const renderRow=(r:GridRow)=>{
  const dirty=isDirty(r),bad=invalid(r),edit=data.canEdit&&!busy[r.code];
  const sugCell=(p:DraftPeriod)=>{const s=r.suggested.find(x=>x.no===p.no);return <td className={td+' text-muted'} title={s?(s.kind==='actual'?'Reference actual':'Reference RE')+' · '+(s.source==='ledger'?'posted balance':s.source==='manual'?'worksheet estimate':s.source==='no_postings'?'no posted balance':'not yet estimated'):''}>{money(s?.amountMinor??null)}</td>};
  const annualOk=annual[r.code]===undefined||minorOf(annual[r.code],digits)!==null;
  return <Fragment key={r.code}>
   <tr className='bg-panel'>
    <th scope='row' className={`${nameCol} z-10 bg-panel py-1 pl-6 pr-2 font-normal sm:pl-12`}>
     <button type='button' className='flex min-h-9 w-full flex-col rounded-lg text-left hover:underline sm:flex-row sm:items-start sm:gap-2' onClick={()=>openWorksheet(r.code)} title='Open GL worksheet'>
      <span className='text-xs text-muted sm:w-16 sm:shrink-0 sm:pt-0.5'>{r.code}</span><span className='whitespace-normal break-words'>{r.name}</span>
     </button>
    </th>
    {glMode?<>
     {totalCells(rowSug(r),rowBud(r),<input aria-label={r.code+' '+r.name+' annual budget'} inputMode='decimal' disabled={!edit} value={annualText(r)} placeholder='0' onChange={e=>applyAnnual(r,e.target.value,spread[r.code]??'suggested')} aria-invalid={!annualOk} className={inputCls(annualOk)}/>)}
     <td className={td}><select aria-label={r.code+' spread over periods'} disabled={!edit} value={spread[r.code]??'suggested'} onChange={e=>applyAnnual(r,annualText(r),e.target.value as Spread)} className='h-9 rounded-lg border border-line bg-page px-2 text-sm text-ink'><option value='suggested'>Like suggested</option><option value='equal'>Evenly</option></select></td>
     {periods.map(p=><Fragment key={p.no}>{sugCell(p)}<td className={td+' border-r'}>{money(budgetMinor(r,p.no))}</td></Fragment>)}
    </>:<>
     {periods.map(p=>{const v=text(r,p.no),ok=minorOf(v,digits)!==null;return <Fragment key={p.no}>{sugCell(p)}
      <td className={td+' border-r'}><input aria-label={r.code+' '+r.name+' budget '+p.name} inputMode='decimal' disabled={!edit} value={v} placeholder='0' onChange={e=>setCell(r.code,p.no,e.target.value)} aria-invalid={!ok} className={inputCls(ok)}/></td></Fragment>})}
     {totalCells(rowSug(r),rowBud(r))}
    </>}
    <td className={td+' text-center'}>
     <div className='flex items-center justify-center gap-1.5'>
      {data.canEdit&&<button type='button' className='grid h-9 w-9 place-items-center rounded-lg border border-line bg-page' title='Copy suggested figures into budget' aria-label={'Copy suggested figures into budget for '+r.code} onClick={()=>copySuggested(r)}><Wand2 className='h-4 w-4' aria-hidden='true'/></button>}
      {dirty?<Button className='h-9 px-3' busy={busy[r.code]} disabled={bad} onClick={()=>void save(r)}><Save className='h-4 w-4' aria-hidden='true'/>Save</Button>
       :r.budget?<span className='inline-flex items-center gap-1 text-xs font-semibold'><Check className='h-4 w-4 text-brand' aria-hidden='true'/>Saved v{r.version}</span>
       :<span className='text-xs text-muted'>{r.version?'Saved v'+r.version+' · no period budget':'Not started'}</span>}
     </div>
    </td>
   </tr>
   {errors[r.code]&&<tr><td colSpan={periods.length*2+6} className='border-b border-line px-2 py-1 text-left'><span role='alert' className='text-sm text-danger'>{r.code}: {errors[r.code]}</span></td></tr>}
  </Fragment>;
 };
 const periodHead=periods.map(p=><th key={p.no} colSpan={2} scope='colgroup' className={headCell+' top-0 h-12 border-r px-2 py-1 text-center'}><span className='block whitespace-nowrap'>{p.name}</span><span className='block text-[11px] font-normal text-muted'>Suggested from {p.no<=data.cutoff.cutoff?'actual':'RE'}</span></th>);
 const periodSubHead=periods.map(p=><Fragment key={p.no}><th scope='col' className={headCell+' top-12 px-2 py-1 text-right font-medium text-muted'}>Suggested</th><th scope='col' className={headCell+' top-12 border-r px-2 py-1 text-right font-medium'}>{glMode?'Budget (spread)':'Budget'}</th></Fragment>);
 const fyHead=<th colSpan={3} scope='colgroup' className={headCell+' top-0 h-12 border-r px-2 py-1 text-center'}>FY total<span className='block text-[11px] font-normal text-muted'>{glMode?'Enter the annual budget':'Sum of all periods'}</span></th>;
 const footCell='sticky bottom-0 z-20 bg-page border-t-2 border-line px-2 py-2 text-right tabular-nums';
 const footPeriods=periods.map((p,i)=><Fragment key={p.no}><td className={footCell+' text-muted'}>{money(all.sug[i])}</td><td className={footCell+' border-r'}>{money(all.bud[i])}</td></Fragment>);
 const footTotals=<><td className={footCell+' text-muted'}>{money(allS)}</td><td className={footCell}>{money(allB)}</td><td className={footCell+' border-r'}>{allV.pct}</td></>;

 const custom=Object.keys(open).length>0;
 const depthSelect=<label className='flex items-center gap-1.5 text-sm'><span className='hidden text-muted sm:inline'>Show</span><select aria-label='Show rows down to' value={custom?'custom':String(depth)} onChange={e=>{if(e.target.value!=='custom'){setDepth(Number(e.target.value));setOpen({})}}} className='h-10 rounded-lg border border-line bg-panel px-2 text-sm text-ink'>{['Categories','Sub-categories','Families','GL accounts'].map((l,i)=><option key={l} value={i}>{l}</option>)}{custom&&<option value='custom'>As expanded</option>}</select></label>;
 const modeSwitch=<div className='inline-flex rounded-xl border border-line bg-page p-1' role='radiogroup' aria-label='Budget by'>
  {([['period','period'],['gl','GL account']] as [Mode,string][]).map(([m,l])=><button key={m} type='button' role='radio' aria-checked={mode===m} aria-label={'By '+l} onClick={()=>setMode(m)} className={`min-h-9 whitespace-nowrap rounded-lg px-2.5 text-sm font-semibold ${mode===m?'bg-brand text-onbrand':'text-ink'}`}><span className='hidden sm:inline'>By </span>{m==='period'?'Period':'GL account'}</button>)}
 </div>;
 const saveButton=data.canEdit&&<Button className='h-10 px-3' disabled={!dirtyRows.length||dirtyRows.some(invalid)} onClick={()=>void saveAll()}><Save className='h-4 w-4' aria-hidden='true'/>Save ({dirtyRows.length})</Button>;
 const fullButton=<Button variant='secondary' className='h-10 px-3' onClick={()=>setFull(!full)} aria-pressed={full} aria-label={full?'Exit full screen':'Full screen'} title={full?'Exit full screen (Esc)':'Full screen'}>{full?<Minimize2 className='h-4 w-4' aria-hidden='true'/>:<Maximize2 className='h-4 w-4' aria-hidden='true'/>}<span className='hidden sm:inline'>{full?'Exit full screen':'Full screen'}</span></Button>;
 return <div className={full?'fixed inset-0 !m-0 z-[35] flex flex-col gap-2 bg-page p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-3':'min-w-0 max-w-full space-y-3'} role={full?'dialog':undefined} aria-modal={full||undefined} aria-label={full?'Budget grid, full screen':undefined} data-testid='budget-grid-root'>
  {full?<div className='flex shrink-0 flex-col gap-2 lg:flex-row lg:items-center'>
   <div className='flex min-w-0 items-start gap-2 lg:flex-1'>
    <div className='min-w-0 flex-1'><p className='text-sm font-bold leading-tight'>{ccLabel}</p><p className='text-xs text-muted'>Budget {money(allB)} · suggested {money(allS)} · {allV.pct} · {savedCount(rows)}/{rows.length} saved</p></div>
    <div className='flex shrink-0 gap-2 lg:hidden'>{saveButton}{fullButton}</div>
   </div>
   <div className='flex flex-wrap items-center gap-2'>{modeSwitch}{depthSelect}<span className='hidden gap-2 lg:flex'>{saveButton}{fullButton}</span></div>
  </div>:<>
  <div className='grid grid-cols-2 gap-2 xl:grid-cols-4'>
   {[['Suggested · FY ('+data.currency+')',money(allS)],['Budget · FY ('+data.currency+')',money(allB)],['Budget vs suggested',allV.pct+(allV.amt?' ('+allV.amt+')':'')],['GL worksheets saved',savedCount(rows)+' of '+rows.length]].map(([l,v])=><div key={l} className='min-w-0 rounded-xl border border-line bg-panel p-3'><p className='text-xs text-muted'>{l}</p><p className='break-all text-base font-bold tabular-nums sm:text-lg'>{v}</p></div>)}
  </div>
  <p className='text-sm'><strong>Suggested from reference year:</strong> {cutoffSummary(data.cutoff,data.base)}. <span className='text-muted'>Change it under Budget setup.</span></p>
  <div className='flex flex-wrap items-center gap-2'>{modeSwitch}{depthSelect}{saveButton}{fullButton}</div>
  <p className='text-xs text-muted'>{glMode?'One annual budget per GL, spread over the periods like the suggested figures or evenly.':'Enter the budget for each period of each GL.'}</p>
  </>}
  {!data.canEdit&&<Alert tone='info'>View only. Only the cost center owner or a scoped Finance setup manager can edit these budgets.</Alert>}
  {notice&&<Alert tone='success'>{notice}</Alert>}
  {!rows.length?<Alert tone='warn'>No GL accounts are approved for budgeting on this cost center. Review GL adoption.</Alert>:
  <div role='region' aria-label={'Budget grid for '+ccLabel} tabIndex={0} data-testid='budget-grid-scroll'
   className={`relative w-full max-w-full overflow-auto overscroll-contain rounded-xl border border-line bg-panel [touch-action:pan-x_pan-y] ${full?'min-h-0 flex-1':''}`} style={full?undefined:{maxHeight:'min(70dvh,44rem)'}}>
   <table className='w-max border-separate border-spacing-0 text-sm' aria-label={'Budget by '+(glMode?'GL account':'period')+' for '+ccLabel}>
    <thead>
     <tr>
      <th rowSpan={2} scope='col' className={`${nameCol} top-0 z-30 bg-page px-2 py-1.5`}>GL hierarchy · {data.currency}</th>
      {glMode?<>{fyHead}<th rowSpan={2} scope='col' className={headCell+' top-0 px-2'}>Spread</th>{periodHead}</>:<>{periodHead}{fyHead}</>}
      <th rowSpan={2} scope='col' className={headCell+' top-0 border-l px-2 text-center'}>Worksheet</th>
     </tr>
     <tr className='text-xs'>{glMode?<>{totalHead}{periodSubHead}</>:<>{periodSubHead}{totalHead}</>}</tr>
    </thead>
    <tbody>{tree.map(renderNode)}</tbody>
    <tfoot>
     <tr className='font-bold'>
      <th scope='row' className={`${nameCol} bottom-0 z-30 border-t-2 bg-page px-2 py-2`}>Total · {ccLabel}</th>
      {glMode?<>{footTotals}<td className={footCell}/>{footPeriods}</>:<>{footPeriods}{footTotals}</>}
      <td className={footCell+' border-l text-center text-xs font-normal'}>{savedCount(rows)} of {rows.length} saved</td>
     </tr>
    </tfoot>
   </table>
  </div>}
  {!full&&<><p className='text-xs text-muted'>{sourceNames[data.planning.source]||data.planning.source} · {rows.length} GL accounts. Scroll the grid sideways and down; the GL column, headings and totals stay in place. Budget is entered only on GL rows; families, sub-categories and categories are subtotals. Saving records the period amounts as the GL's budget phasing. Suggested figures are reference only: RE periods come from each GL worksheet's documented estimates. Drafts do not authorize expenditure.</p>
  <Button variant='secondary' onClick={onReload}><FileText className='h-4 w-4' aria-hidden='true'/>Reload from server</Button></>}
 </div>;
}
