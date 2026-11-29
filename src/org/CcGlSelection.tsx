import GlInfo from './GlInfo';
import {useState} from 'react';
import {Button} from '../admin/kit';
import {Card} from './finKit';
export type CcGlOption={code:string;name:string;classCode:string;className:string;categoryCode:string;categoryName:string;groupCode:string;groupName:string;organizationBudgetable:boolean;system?:boolean};
export default function CcGlSelection({options,allowed,budget,canEdit,onChange,leId,ccId}:{leId?:string;ccId?:string;options:CcGlOption[];allowed:string[];budget:string[];canEdit:boolean;onChange:(allowed:string[],budget:string[])=>void}){
 const [q,setQ]=useState(''),[onlyActive,setOnlyActive]=useState(false);
 const active=new Set(allowed),bud=new Set(budget),eligible=new Set(options.map(a=>a.code));
 const update=(items:CcGlOption[],kind:'active'|'budget',on:boolean)=>{
  const a=new Set(allowed),b=new Set(budget);
  for(const item of items){
   if(kind==='active'){if(on)a.add(item.code);else{a.delete(item.code);b.delete(item.code);}}
   else if(a.has(item.code)&&item.organizationBudgetable){if(on)b.add(item.code);else b.delete(item.code);}
  }
  onChange([...a],[...b]);
 };
 const check=(items:CcGlOption[],kind:'active'|'budget',label:string)=>{
  const usable=kind==='active'?items:items.filter(a=>active.has(a.code)&&a.organizationBudgetable);
  const set=kind==='active'?active:bud,n=usable.filter(a=>set.has(a.code)).length;
  return <input type='checkbox' aria-label={label} className='h-5 w-5 shrink-0 accent-emerald-600' disabled={!canEdit||!usable.length} checked={!!usable.length&&n===usable.length} ref={el=>{if(el) {el.indeterminate=n>0&&n<usable.length;}}} onChange={()=>update(usable,kind,n!==usable.length)}/>;
 };
 const group=(items:CcGlOption[],label:string)=><div className='flex min-h-11 items-center gap-2 text-sm'><span className='min-w-0 flex-1'>{label}<span className='block text-xs text-muted'>{items.filter(a=>active.has(a.code)).length}/{items.length} active</span></span>{check(items,'active','Activate '+label)}{check(items,'budget','Budget '+label)}</div>;
 const row=(a:CcGlOption)=><div key={a.code} className='flex min-h-12 items-center gap-2 border-t border-line py-1'><span className='min-w-0 flex-1 text-sm'><span className='font-mono text-xs text-brand'>{a.code} </span>{a.name}</span><GlInfo code={a.code} name={a.name} leId={leId} ccId={ccId}/>{check([a],'active','Activate '+a.code)}{check([a],'budget','Budget '+a.code)}</div>;
 const visible=options.filter(a=>(!onlyActive||active.has(a.code))&&(!q.trim()||[a.code,a.name,a.className,a.categoryName,a.groupName].join(' ').toLowerCase().includes(q.trim().toLowerCase())));
 const groups=(items:CcGlOption[],field:'classCode'|'categoryCode'|'groupCode')=>[...new Set(items.map(a=>a[field]))];
 const stale=allowed.filter(c=>!eligible.has(c));
 const staleBudget=budget.filter(c=>!active.has(c)||!options.some(a=>a.code===c&&a.organizationBudgetable));
 return <Card title='Activated and budgetable GL accounts'>
  <p className='text-sm font-semibold'>{allowed.length} activated · {budget.length} marked budgetable</p>
  <p className='text-sm text-ink'>Activate an account first, then select Budget. If no organization budget list is configured, all adopted posting accounts are eligible. A configured organization list limits eligibility.</p>
  {!options.some(a=>a.organizationBudgetable)&&<p className='mems-warning rounded-lg p-2 text-sm'>No eligible budget accounts. Review organization GL adoption and budgetable GL settings.</p>}
  {!!(stale.length||staleBudget.length)&&<div className='space-y-2 rounded-lg border border-line p-2 text-xs'>Some selections are no longer eligible: {[...new Set([...stale,...staleBudget])].join(', ')}.{canEdit&&<Button variant='secondary' onClick={()=>onChange(allowed.filter(c=>!stale.includes(c)),budget.filter(c=>!staleBudget.includes(c)&&!stale.includes(c)))}>Remove invalid selections</Button>}</div>}
  <div className='flex flex-wrap gap-2'><input aria-label='Search GL accounts' className='min-w-0 flex-1 rounded-xl border border-line bg-page p-2' placeholder='Search accounts' value={q} onChange={e=>setQ(e.target.value)}/><Button variant='secondary' onClick={()=>setOnlyActive(v=>!v)}>{onlyActive?'Show all':'Active only'}</Button></div>
  <div className='flex items-center gap-2 text-xs text-muted'><span className='flex-1'>GL account</span><span>Active</span><span>Budget</span></div>
  {group(visible,'All displayed accounts')}
  <div className='max-h-[50dvh] min-h-32 space-y-2 overflow-y-auto overscroll-contain rounded-xl border border-line p-2'>
  {q.trim() ? visible.map(row) : groups(visible,'classCode').map(cl => {
    const classItems = visible.filter(x => x.classCode === cl);
    return (
      <details key={cl} className='rounded-lg border border-line p-2'>
        <summary className='text-sm'>{cl} · {classItems[0].className || cl}</summary>
        {group(classItems,'All in '+(classItems[0].className || cl))}
        {groups(classItems,'categoryCode').map(cat => {
          const categoryItems = classItems.filter(x => x.categoryCode === cat);
          return (
            <details key={cat} className='ml-2 border-t border-line p-2'>
              <summary className='text-sm'>{cat} · {categoryItems[0].categoryName || cat}</summary>
              {group(categoryItems,'All in '+(categoryItems[0].categoryName || cat))}
              {groups(categoryItems,'groupCode').map(g => {
                const groupItems = categoryItems.filter(x => x.groupCode === g);
                return (
                  <details key={g} className='ml-2 border-t border-line p-2'>
                    <summary className='text-sm'>{g} · {groupItems[0].groupName || g}</summary>
                    {group(groupItems,'All in '+(groupItems[0].groupName || g))}
                    {groupItems.map(row)}
                  </details>
                );
              })}
            </details>
          );
        })}
      </details>
    );
  })}
  </div>
 </Card>;
}
