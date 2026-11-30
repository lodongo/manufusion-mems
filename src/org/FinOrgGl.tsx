import GlInfo from './GlInfo';
import GlHierarchyAdd from './GlHierarchyAdd';
import {ChevronDown,ChevronRight,Plus} from 'lucide-react';
import {useEffect,useState,type ReactNode} from 'react';
import {callBackend} from '../lib/backend';
import {Alert} from '../components/ui';
import {Button,Spinner,useLoad} from '../admin/kit';
import {useConfirm} from '../components/screen';
import {Card,FIN_API} from './finKit';
import {resolveOrgGl,validateOrgGl,type GlRow,type GlSelection,type GlHierarchy,type LocalGl} from '../../backend/orgGlBaseline';
type Tab='adoption'|'local'|'budget';
type Data={masterVersion:string;version:number;master:GlRow[];selection:GlSelection;canEdit:boolean;canClean?:boolean;legacyIssues?:Array<{kind:string;id:string;description:string}>;cleanupBlocked?:string;approvalRef:string};
type Row=ReturnType<typeof resolveOrgGl>[number];
/** Actions occupy the header row only; expanded descendants use the entire branch width.
 *  Each stage (1 Category, 2 Subcategory, 3 Family) has its own light tint and edge colour (gl-stage-N in index.css). */
function GlBranch({label,level,action,children}:{label:string;level:1|2|3;action:ReactNode;children:ReactNode}){
 const [open,setOpen]=useState(false);
 return <section className={'gl-stage-'+level+' w-full min-w-0 border-t border-line'}>
  <div className='gl-head flex w-full min-w-0 items-center gap-1 rounded-lg'>
   <button type='button' aria-expanded={open} onClick={()=>setOpen(v=>!v)} className='flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left'>
    {open?<ChevronDown className='h-4 w-4 shrink-0'/>:<ChevronRight className='h-4 w-4 shrink-0'/>}
    <span className='min-w-0 flex-1 break-words text-sm leading-snug'><span className='block text-xs text-muted'>{level===1?'Category':level===2?'Subcategory':'Family'}</span><span className={level===1?'font-semibold':'font-medium'}>{label}</span></span>
   </button>{action}
  </div>
  {open&&<div className='gl-body w-full min-w-0'>{children}</div>}
 </section>;
}
export default function FinOrgGl({tab}:{tab:Tab}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Data>(FIN_API+'/chart/org/get',{}),[]);
 const [draft,setDraft]=useState<GlSelection|null>(null),[q,setQ]=useState(''),[msg,setMsg]=useState(''),[addPath,setAddPath]=useState<Partial<GlHierarchy>|null>(null);
 const confirm=useConfirm();
 useEffect(()=>{if(data)setDraft(data.selection)},[data]);
 if(loading&&!data)return <Spinner/>;
 if(error||!data||!draft)return <Alert tone='error'>{error||'Loading organization GL baseline.'}</Alert>;
 const d=data,s=draft,rows=resolveOrgGl(d.master,s);
 const adoption=rows.filter(a=>!a.local),budget=rows.filter(a=>a.active&&a.postable);
 const eligible=tab==='budget'?budget:tab==='local'?rows.filter(a=>a.active||a.local):adoption;
 const selected=(a:Row)=>tab==='budget'?a.budgetable:a.active;
 const editable=(a:Row)=>d.canEdit&&tab!=='local';
 const toggle=(items:Row[],on:boolean)=>{
  const codes=new Set(items.filter(editable).map(a=>a.code));
  setDraft(old=>{
   if(!old)return old;
   if(tab==='budget'){const next=new Set(old.budget);for(const c of codes)on?next.add(c):next.delete(c);return {...old,budget:[...next]};}
   const next=new Set(old.excluded);for(const c of codes)on?next.delete(c):next.add(c);
   return {...old,excluded:[...next],budget:old.budget.filter(c=>!next.has(c))};
  });
 };
 const check=(items:Row[],label:string)=>{
  const n=items.filter(selected).length;
  return <label className='-m-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center'><input type='checkbox' aria-label={label} className='h-5 w-5 accent-emerald-600' checked={items.length>0&&n===items.length} ref={el=>{if(el)el.indeterminate=n>0&&n<items.length}} disabled={!items.some(editable)} onChange={()=>toggle(items,n!==items.length)}/></label>;
 };
 const group=(items:Row[],label:string,key:string)=><div key={key} className='flex w-full min-w-0 min-h-11 items-center gap-2 px-1'>{check(items,label)}<span className='min-w-0 flex-1 break-words text-sm'>{label}</span><span className='shrink-0 text-xs text-muted'>{items.filter(selected).length}/{items.length}</span></div>;
 const by=(items:Row[],key:'classCode'|'categoryCode'|'groupCode')=>Array.from(new Set(items.map(a=>a[key])));
 const matches=(a:Row)=>!q.trim()||[a.code,a.name,a.className,a.categoryName,a.groupName].join(' ').toLowerCase().includes(q.trim().toLowerCase());
 const row=(a:Row)=><div key={a.code} className='flex w-full min-w-0 min-h-11 items-center gap-2 border-t border-line px-1 py-2'>{tab!=='local'&&check([a],a.code+' '+a.name)}<span className='min-w-0 flex-1 break-words text-sm leading-snug'><span className='block font-mono text-xs text-brand'>{a.code}</span>{a.name}{a.local?' · Local':''}{!a.active?' · Retired':''}</span>{(!a.local||d.selection.locals.some(l=>l.code===a.code))&&<GlInfo code={a.code} name={a.name}/>}</div>;
 const changed=JSON.stringify(s)!==JSON.stringify(d.selection);
 const plus=(path:Partial<GlHierarchy>,label:string)=>d.canEdit&&tab!=='budget'?<button type='button' aria-label={label} title={label} onClick={()=>setAddPath(path)} className='gl-plus ml-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-brand'><Plus className='h-5 w-5'/></button>:null;
 const add=(l:LocalGl)=>{
  const next={...s,locals:[...s.locals,l]};
  // Same validation as the approval endpoint; approved identity and master data stay untouched.
  validateOrgGl(d.master,next,d.selection);
  setDraft(next);setAddPath(null);setMsg('Added '+l.code+' to organization draft. Save for approval.');
 };
 const adopt=(code:string)=>{setDraft({...s,excluded:s.excluded.filter(c=>c!==code)});setAddPath(null);setMsg('MEMS account selected for adoption. Save for approval.');};
 const pathOf=(a:Row,depth:number):Partial<GlHierarchy>=>({...(depth>=1?{classCode:a.classCode,className:a.className}:{}),...(depth>=2?{categoryCode:a.categoryCode,categoryName:a.categoryName}:{}),...(depth>=3?{groupCode:a.groupCode,groupName:a.groupName}:{})});
 const clean=()=>confirm.ask({title:'Clean legacy GL setup',message:'Development pre-go-live only. Removes detected retired entity adoption fields, invalid cost center selections and retired pending requests. Valid GL mappings, tax settings, transaction overrides and approved selections are preserved. Requires no journal or balance records.',confirmLabel:'Clean setup',tone:'danger',reason:{label:'Reason',minLength:10}},async reason=>{
 const result=await callBackend<{writes:number}>(FIN_API+'/chart/org/clean-setup',{confirm:'CLEAN GL SETUP',reason});setMsg('Legacy GL cleanup completed: '+result.writes+' records updated.');reload();
 });
 const save=()=>confirm.ask({title:'Propose organization GL configuration',message:'An independent organization-wide Finance approver must approve these selections. Existing entity postings and historical accounts are not removed automatically.',confirmLabel:'Submit',reason:{label:'Reason',minLength:10}},async reason=>{
  const r=await callBackend<{id:string}>(FIN_API+'/chart/org/propose',{...s,expectedVersion:d.version,masterVersion:d.masterVersion,reason});setMsg('Finance request '+r.id+' submitted. Approved configuration remains unchanged until approval.');reload();
 });
 return <div className='space-y-3'>{confirm.sheet}{addPath!==null&&<GlHierarchyAdd rows={rows} master={d.master} initial={addPath} onClose={()=>setAddPath(null)} onAdd={add} onAdopt={adopt}/>}
  <Card title={tab==='adoption'?'1. MEMS GL adoption':tab==='local'?'2. Organization GL accounts':'3. Budgetable GL accounts'}>
   <p className='text-xs text-muted'>Version {d.version||'Default'}{d.approvalRef?' · '+d.approvalRef:''}</p>
   {msg&&<Alert tone='info'>{msg}</Alert>}{tab==='adoption'&&!!d.legacyIssues?.length&&<section className='mems-warning space-y-2 rounded-xl p-3 text-sm'><p className='font-semibold'>Legacy GL issues · {d.legacyIssues.length}</p><ul className='max-h-48 overflow-y-auto space-y-2'>{d.legacyIssues.map(i=><li key={i.kind+':'+i.id}><strong>{i.id}</strong> · {i.description}</li>)}</ul>{d.cleanupBlocked&&<p>{d.cleanupBlocked}</p>}{d.canClean&&<Button variant='secondary' onClick={clean}>Clean detected legacy GL issues</Button>}</section>}
   {!d.canEdit&&<p className='text-xs text-muted'>Organization-wide Finance management permission is required to edit.</p>}
   <div className='flex flex-wrap gap-2 text-xs text-muted'><span>{rows.filter(a=>a.active).length} adopted</span><span>{rows.filter(a=>a.local&&a.active).length} local</span><span>{budget.filter(a=>a.budgetable).length} explicitly budgetable</span>{!s.budget.length&&<span>Budget eligibility inherits adopted posting GLs until an explicit list is saved.</span>}</div>
  </Card>
  {tab==='local'&&<Card title='Organization GL hierarchy'><p className='text-sm text-muted'>Select or add a category, subcategory and family, then adopt or create a GL account. Local classification and accounts remain organization-specific.</p>{d.canEdit&&<Button onClick={()=>setAddPath({})}>Add GL account</Button>}</Card>}
  {tab!=='budget'&&s.locals.length>0&&<Card title='Organization-specific GL accounts'>
    <div className='max-h-[35dvh] overflow-y-auto'>{s.locals.map(l=><div key={l.code} className='flex items-center gap-2 border-t border-line py-2'><span className='min-w-0 flex-1 text-sm'>{l.code} · {l.name}<span className='block text-xs text-muted'>{l.hierarchy?[l.hierarchy.className,l.hierarchy.categoryName,l.hierarchy.groupName].join(' / '):'Inherited classification'} · {l.active?'Active':'Retired'}</span></span>{d.canEdit&&<Button variant='secondary' onClick={()=>setDraft({...s,locals:s.locals.map(x=>x.code===l.code?{...x,active:!x.active}:x),budget:l.active?s.budget.filter(x=>x!==l.code):s.budget})}>{l.active?'Retire':'Restore'}</Button>}</div>)}</div>
  </Card>}
  <Card title={tab==='budget'?'Select budget GL accounts':tab==='local'?'Browse organization accounts':'Select MEMS GL accounts'}>
    <input aria-label='Search GL accounts' placeholder='Search code, name or category' className='w-full rounded-xl border border-line bg-page p-3 text-sm' value={q} onChange={e=>setQ(e.target.value)}/>
    <div className='gl-stage-0 gl-head flex items-center gap-2 rounded-xl pr-1'><div className='min-w-0 flex-1'>{tab==='local'?<p className='px-2 text-sm'>{eligible.length} accounts</p>:group(eligible,'All accounts','all')}</div>{plus({},'Add GL category or account')}</div>
    <div className='max-h-[60dvh] min-h-32 w-full min-w-0 overflow-y-auto overscroll-contain rounded-xl border border-line p-1'>
    {q.trim()?eligible.filter(matches).map(row):by(eligible,'classCode').sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(cl=>{
     const a=eligible.filter(x=>x.classCode===cl);
     return <GlBranch key={cl} level={1} label={cl+' · '+(a[0].className||cl)} action={plus(pathOf(a[0],1),'Add GL subcategory or account under '+(a[0].className||cl))}>{tab!=='local'&&group(a,'All in '+(a[0].className||cl),cl)}{by(a,'categoryCode').sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(cat=>{
      const b=a.filter(x=>x.categoryCode===cat);
      return <GlBranch key={cat} level={2} label={cat+' · '+(b[0].categoryName||cat)} action={plus(pathOf(b[0],2),'Add GL family or account under '+(b[0].categoryName||cat))}>{tab!=='local'&&group(b,'All in '+(b[0].categoryName||cat),cat)}{by(b,'groupCode').sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map(g=>{
       const c=b.filter(x=>x.groupCode===g);
       return <GlBranch key={g} level={3} label={g+' · '+(c[0].groupName||g)} action={plus(pathOf(c[0],3),'Add GL account under '+(c[0].groupName||g))}>{tab!=='local'&&group(c,'All in '+(c[0].groupName||g),g)}{c.map(row)}</GlBranch>;
      })}</GlBranch>;
     })}</GlBranch>;
    })}
    </div>
  </Card>
  {d.canEdit&&<div className='sticky bottom-0 flex gap-2 rounded-xl border border-line bg-panel p-3'><Button variant='secondary' disabled={!changed} onClick={()=>setDraft(d.selection)}>Discard changes</Button><Button disabled={!changed} onClick={save}>Save for approval</Button></div>}
 </div>;
}
