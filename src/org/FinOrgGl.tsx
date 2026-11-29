import GlInfo from './GlInfo';
import {useEffect,useState} from 'react';
import {callBackend} from '../lib/backend';
import {Alert,SelectField} from '../components/ui';
import {Button,Spinner,useLoad} from '../admin/kit';
import {useConfirm} from '../components/screen';
import {Card,FIN_API} from './finKit';
import {resolveOrgGl,type GlRow,type GlSelection} from '../../backend/orgGlBaseline';
type Tab='adoption'|'local'|'budget';
type Data={masterVersion:string;version:number;master:GlRow[];selection:GlSelection;canEdit:boolean;canClean?:boolean;legacyIssues?:Array<{kind:string;id:string;description:string}>;cleanupBlocked?:string;approvalRef:string};
type Row=ReturnType<typeof resolveOrgGl>[number];
export default function FinOrgGl({tab}:{tab:Tab}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<Data>(FIN_API+'/chart/org/get',{}),[]);
 const [draft,setDraft]=useState<GlSelection|null>(null),[q,setQ]=useState(''),[msg,setMsg]=useState(''),[code,setCode]=useState(''),[name,setName]=useState(''),[template,setTemplate]=useState('');
 const confirm=useConfirm();
 useEffect(()=>{if(data)setDraft(data.selection)},[data]);
 if(loading&&!data)return <Spinner/>;
 if(error||!data||!draft)return <Alert tone='error'>{error||'Loading organization GL baseline.'}</Alert>;
 const d=data,s=draft,rows=resolveOrgGl(d.master,s);
 const adoption=rows.filter(a=>!a.local),budget=rows.filter(a=>a.active&&a.postable);
 const eligible=tab==='budget'?budget:adoption;
 const selected=(a:Row)=>tab==='budget'?a.budgetable:a.active;
 const editable=(a:Row)=>d.canEdit;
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
  return <input type='checkbox' aria-label={label} className='h-5 w-5 shrink-0 accent-emerald-600' checked={items.length>0&&n===items.length} ref={el=>{if(el)el.indeterminate=n>0&&n<items.length}} disabled={!items.some(editable)} onChange={()=>toggle(items,n!==items.length)}/>;
 };
 const group=(items:Row[],label:string,key:string)=><div key={key} className='flex min-h-11 items-center gap-2'>{check(items,label)}<span className='min-w-0 flex-1 text-sm'>{label}</span><span className='text-xs text-muted'>{items.filter(selected).length}/{items.length}</span></div>;
 const by=(items:Row[],key:'classCode'|'categoryCode'|'groupCode')=>Array.from(new Set(items.map(a=>a[key])));
 const matches=(a:Row)=>!q.trim()||[a.code,a.name,a.className,a.categoryName,a.groupName].join(' ').toLowerCase().includes(q.trim().toLowerCase());
 const row=(a:Row)=><div key={a.code} className='flex min-h-11 items-center gap-2 border-t border-line py-1'>{check([a],a.code+' '+a.name)}<span className='min-w-0 flex-1 text-sm'><span className='font-mono text-xs text-brand'>{a.code} </span>{a.name}{a.local?' · Local':''}</span><GlInfo code={a.code} name={a.name}/></div>;
 const changed=JSON.stringify(s)!==JSON.stringify(d.selection);
 const add=()=>{
  const c='LOCAL-'+code.trim().toUpperCase();
  if(!/^[A-Z0-9_-]{1,40}$/.test(code.trim().toUpperCase())||!name.trim()||!template||rows.some(a=>a.code===c)){setMsg('Enter a unique local code, name and posting-account classification.');return;}
  setDraft({...s,locals:[...s.locals,{code:c,name:name.trim(),templateCode:template,active:true}]});setCode('');setName('');setTemplate('');setMsg('');
 };
 const clean=()=>confirm.ask({title:'Clean legacy GL setup',message:'Development pre-go-live only. Removes detected retired entity adoption fields, invalid cost center selections and retired pending requests. Valid GL mappings, tax settings, transaction overrides and approved selections are preserved. Requires no journal or balance records.',confirmLabel:'Clean setup',tone:'danger',reason:{label:'Reason',minLength:10}},async reason=>{
 const result=await callBackend<{writes:number}>(FIN_API+'/chart/org/clean-setup',{confirm:'CLEAN GL SETUP',reason});setMsg('Legacy GL cleanup completed: '+result.writes+' records updated.');reload();
 });
 const save=()=>confirm.ask({title:'Propose organization GL configuration',message:'An independent organization-wide Finance approver must approve these selections. Existing entity postings and historical accounts are not removed automatically.',confirmLabel:'Submit',reason:{label:'Reason',minLength:10}},async reason=>{
  const r=await callBackend<{id:string}>(FIN_API+'/chart/org/propose',{...s,expectedVersion:d.version,masterVersion:d.masterVersion,reason});setMsg('Finance request '+r.id+' submitted. Approved configuration remains unchanged until approval.');reload();
 });
 return <div className='space-y-3'>{confirm.sheet}
  <Card title={tab==='adoption'?'1. MEMS GL adoption':tab==='local'?'2. Organization GL accounts':'3. Budgetable GL accounts'}>
   <p className='text-xs text-muted'>Version {d.version||'Default'}{d.approvalRef?' · '+d.approvalRef:''}</p>
   {msg&&<Alert tone='info'>{msg}</Alert>}{tab==='adoption'&&!!d.legacyIssues?.length&&<section className='mems-warning space-y-2 rounded-xl p-3 text-sm'><p className='font-semibold'>Legacy GL issues · {d.legacyIssues.length}</p><ul className='max-h-48 overflow-y-auto space-y-2'>{d.legacyIssues.map(i=><li key={i.kind+':'+i.id}><strong>{i.id}</strong> · {i.description}</li>)}</ul>{d.cleanupBlocked&&<p>{d.cleanupBlocked}</p>}{d.canClean&&<Button variant='secondary' onClick={clean}>Clean detected legacy GL issues</Button>}</section>}
   {!d.canEdit&&<p className='text-xs text-muted'>Organization-wide Finance management permission is required to edit.</p>}
   <div className='flex flex-wrap gap-2 text-xs text-muted'><span>{rows.filter(a=>a.active).length} adopted</span><span>{rows.filter(a=>a.local&&a.active).length} local</span><span>{budget.filter(a=>a.budgetable).length} explicitly budgetable</span>{!s.budget.length&&<span>Budget eligibility inherits adopted posting GLs until an explicit list is saved.</span>}</div>
  </Card>
  {tab==='local'?<Card title='Local GL accounts'>
   {d.canEdit&&<div className='space-y-2'><label className='block text-sm'>Local code (LOCAL- prefix)<input className='block w-full rounded-xl border border-line bg-page p-3' value={code} onChange={e=>setCode(e.target.value)} maxLength={40}/></label><label className='block text-sm'>Account name<input className='block w-full rounded-xl border border-line bg-page p-3' value={name} onChange={e=>setName(e.target.value)} maxLength={120}/></label><SelectField label='Classification template' value={template} onChange={e=>setTemplate(e.target.value)}><option value=''>Select posting GL account</option>{d.master.filter(a=>a.postable).map(a=><option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</SelectField><Button onClick={add}>Add local account</Button></div>}
   <div className='max-h-[30dvh] space-y-1 overflow-y-auto overscroll-contain'>
   {s.locals.map(l=><div key={l.code} className='flex items-center gap-2 border-t border-line py-2'><span className='flex-1 text-sm'>{l.code} · {l.name}<span className='block text-xs text-muted'>{l.active?'Adopted':'Retired'} · {l.templateCode}</span></span><GlInfo code={l.code} name={l.name}/>{d.canEdit&&<Button variant='secondary' onClick={()=>setDraft({...s,locals:s.locals.map(x=>x.code===l.code?{...x,active:!x.active}:x),budget:l.active?s.budget.filter(x=>x!==l.code):s.budget})}>{l.active?'Retire':'Restore'}</Button>}</div>)}
   </div><details><summary className='py-2 text-sm'>View adopted organization baseline ({rows.filter(a=>a.active).length})</summary><div className='max-h-[45dvh] overflow-y-auto overscroll-contain'>{rows.filter(a=>a.active).map(a=><div key={a.code} className='flex items-center gap-2 border-t border-line py-1 text-xs'><span className='min-w-0 flex-1'><span className='font-mono text-brand'>{a.code}</span> {a.name}{a.local?' · Local':''}</span><GlInfo code={a.code} name={a.name}/></div>)}</div></details>
  </Card>:<Card title={tab==='budget'?'Select budget GL accounts':'Select MEMS GL accounts'}>
    <input aria-label='Search GL accounts' placeholder='Search code, name or category' className='w-full rounded-xl border border-line bg-page p-3 text-sm' value={q} onChange={e=>setQ(e.target.value)}/>
    {group(eligible,'All accounts','all')}
    <div className='max-h-[50dvh] min-h-32 space-y-2 overflow-y-auto overscroll-contain rounded-xl border border-line p-2'>
    {q.trim()?eligible.filter(matches).map(row):by(eligible,'classCode').map(cl=>{
     const a=eligible.filter(x=>x.classCode===cl);
     return <details key={cl} className='rounded-xl border border-line p-2'><summary>{cl} · {a[0].className||cl}</summary>{group(a,'All in '+(a[0].className||cl),cl)}{by(a,'categoryCode').map(cat=>{
      const b=a.filter(x=>x.categoryCode===cat);
      return <details key={cat} className='ml-2 border-t border-line p-2'><summary>{cat} · {b[0].categoryName||cat}</summary>{group(b,'All in '+(b[0].categoryName||cat),cat)}{by(b,'groupCode').map(g=>{
       const c=b.filter(x=>x.groupCode===g);
       return <details key={g} className='ml-2 border-t border-line p-2'><summary>{g} · {c[0].groupName||g}</summary>{group(c,'All in '+(c[0].groupName||g),g)}{c.map(row)}</details>;
      })}</details>;
     })}</details>;
    })}
    </div>
  </Card>}
  {d.canEdit&&<div className='sticky bottom-0 flex gap-2 rounded-xl border border-line bg-panel p-3'><Button variant='secondary' disabled={!changed} onClick={()=>setDraft(d.selection)}>Discard changes</Button><Button disabled={!changed} onClick={save}>Save for approval</Button></div>}
 </div>;
}
