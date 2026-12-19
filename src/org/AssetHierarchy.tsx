import { useState } from 'react';
import { ChevronRight, Plus, Layers, Factory } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, Field, SelectField } from '../components/ui';
import { Button, Card, Spinner, useLoad } from '../admin/kit';
import AssetDictionaryBrowser, { type ClassDetail } from '../components/AssetDictionaryBrowser';
import { selectedCostCenterSubcategories, costCenterSubcategoryLabel } from '../shared/costCenterTaxonomy';
import AssetMaintenanceDefaults from './AssetMaintenanceDefaults';
import {appConfirm} from '../components/dialogs';
import LoadDefaultAssemblies from './LoadDefaultAssemblies';

type Node={id:string;parentId:string;code:string;name:string;level:string;status:string;inScope:boolean;catalogueAssembly?:{source?:string;assemblyCode?:string}|null};
type Equipment={id:string;code:string;name:string;classCode:string;className:string};
type Hierarchy={pendingAssemblyIds:string[];node:Node|null;ancestors:Node[];children:Node[];canCreateEquipment:boolean;canCreateAsset:boolean;canAssignEquipment:boolean;canLoadAssemblies:boolean;attributes:Record<string,string|number|string[]>;equipmentClass:string;equipmentClassName:string;assetTag:string};
type Asset={tag:string;name:string;nodeId:string;status:string;className:string};
const labels:Record<string,string>={group:'Group',legal_entity:'Legal entity',site:'Site',department:'Department',cost_center:'Cost center',work_center:'Equipment unit',equipment:'Equipment',assembly:'Assembly'};

export default function AssetHierarchy({assets,onRefresh,onOpen,onAddAsset}:{assets:Asset[];onRefresh:()=>void;onOpen:(tag:string)=>void;onAddAsset:(node:Node,equipment?:Equipment)=>void}){
 const [id,setId]=useState('root');
 const [creating,setCreating]=useState(false);
 const [filter,setFilter]=useState('');
 const data=useLoad(()=>callBackend<Hierarchy>('/api/org/assets/hierarchy',{id}),[id]);
 const open=(next:string)=>{setId(next);setFilter('');setCreating(false);};
 if(data.loading)return <Spinner/>;
 if(data.error||!data.data)return <div className='space-y-2'><Alert tone='error'>{data.error||'Hierarchy unavailable.'}</Alert><Button variant='secondary' onClick={()=>data.reload()}>Retry</Button></div>;
 const h=data.data,node=h.node;
 if(creating&&node&&h.canCreateEquipment)return <NewEquipment parent={node} attributes={h.attributes} onCancel={()=>setCreating(false)} onDone={next=>{open(next);onRefresh();}}/>;
 const crumbs=[{id:'root',name:'Organization'},...h.ancestors,...(node?[node]:[])];
 const q=filter.toLowerCase();
 const children=h.children.filter(x=>(x.name+' '+x.code).toLowerCase().includes(q));
 const here=assets.filter(a=>a.nodeId===id&&(a.name+' '+a.tag).toLowerCase().includes(q));
 return <div className='space-y-3'>
 <nav aria-label='Asset location breadcrumbs' className='flex flex-wrap gap-1 items-center text-xs'>{crumbs.map((c,i)=><span key={c.id} className='flex items-center gap-1'>{i>0&&<ChevronRight className='h-3 w-3'/>}<button type='button' className='rounded-lg border border-line px-2 py-2 text-left' onClick={()=>open(c.id)}>{c.name}</button></span>)}</nav>
 <Card className='space-y-2'>
 <h2 className='text-lg font-semibold'>{node?.name||'Organization hierarchy'}</h2>
 {node&&<p className='text-xs text-soft'>{node.code} · {labels[node.level]||node.level}</p>}
 {crumbs.length>1&&<Button variant='secondary' onClick={()=>open(crumbs[crumbs.length-2].id)}>Back one level</Button>}
 {h.canCreateEquipment&&<Button onClick={()=>setCreating(true)}><Plus className='h-4 w-4'/> Add equipment &amp; asset</Button>}
 {node&&h.canCreateAsset&&<Button variant='secondary' onClick={()=>onAddAsset(node)}><Plus className='h-4 w-4'/> Register asset at this location</Button>}
 {node&&h.canAssignEquipment&&<Button onClick={()=>onAddAsset(node,{id:node.id,code:node.code,name:node.name,classCode:h.equipmentClass,className:h.equipmentClassName})}><Plus className='h-4 w-4'/> Add asset to this equipment</Button>}
 {h.assetTag&&!here.some(a=>a.tag===h.assetTag)&&<p className='text-xs text-soft'>Linked asset: {h.assetTag}</p>}
 </Card>
 {node?.level==='work_center'&&<LoadDefaultAssemblies key={node.id} pendingIds={h.pendingAssemblyIds||[]} count={h.children.filter(c=>c.level==='assembly').length} onLoaded={()=>data.reload()}/>}
 {node?.level==='cost_center'&&!!h.pendingAssemblyIds?.length&&<LoadDefaultAssemblies key={node.id} pendingIds={h.pendingAssemblyIds} onLoaded={()=>data.reload()}/>}

 {node?.level==='assembly'&&node.catalogueAssembly&&<AssetMaintenanceDefaults key={node.id} assemblyId={node.id} assetScope/>}
 <input value={filter} onChange={e=>setFilter(e.target.value)} aria-label='Search current level' placeholder='Search this level' className='w-full rounded-xl border border-line bg-panel p-3 text-sm'/>
 <Card className='space-y-2'>
 <h3 className='font-semibold'>Units inside this location</h3>
 {!children.length&&<p className='text-sm text-soft'>No further organizational units at this level.</p>}
 {children.map(c=><button key={c.id} type='button' onClick={()=>open(c.id)} className='flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left'><Layers className='h-5 w-5 shrink-0 text-brand'/><span className='flex-1 min-w-0'><span className='block text-sm font-semibold break-words'>{c.name}</span><span className='block text-xs text-soft'>{c.code} · {labels[c.level]||c.level}{c.status==='inactive'?' · inactive':''}{c.catalogueAssembly?.source==='ael'?(String(c.catalogueAssembly.assemblyCode||'').startsWith('ASM-T-')?' · standard library type':' · full library assembly'):''}</span></span><ChevronRight className='h-4 w-4'/></button>)}
 </Card>
 {node&&<Card className='space-y-2'><h3 className='font-semibold'>Registered assets here</h3>{!here.length&&<p className='text-sm text-soft'>No registered assets at this exact location.</p>}{here.map(a=><button type='button' key={a.tag} onClick={()=>onOpen(a.tag)} className='flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left'><Factory className='h-5 w-5 shrink-0 text-brand'/><span className='min-w-0 flex-1'><span className='block font-medium'>{a.name}</span><span className='block text-xs text-soft'>{a.tag} · {a.className} · {a.status.replace(/_/g,' ')}</span></span><ChevronRight className='h-4 w-4'/></button>)}</Card>}
 </div>;
}

function NewEquipment({parent,attributes,onCancel,onDone}:{parent:Node;attributes:Hierarchy['attributes'];onCancel:()=>void;onDone:(id:string)=>void}){
 const choices=selectedCostCenterSubcategories({costSubcategories:attributes.costSubcategories,costSubcategory:attributes.costSubcategory});
 const [subcategory,setSubcategory]=useState(choices.length===1?choices[0]:'');
 const [name,setName]=useState('');
 const [cls,setCls]=useState<ClassDetail|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const eligible=useLoad(()=>cls?callBackend<{candidates:Array<{tag:string;name:string;status:string;nodeCode:string}>}>('/api/org/assets/eligible-for-equipment',{parentId:parent.id,classCode:cls.code}):Promise.resolve({candidates:[]}),[parent.id,cls?.code]);
 const [existing,setExisting]=useState('');
 const save=async()=>{
  if(!cls||!choices.includes(subcategory)||name.trim().length<2||name.trim().length>80){setError('Choose the equipment class and parent cost center subcategory, and enter a name of 2–80 characters.');return;}
  setBusy(true);setError('');
  try{const res=await callBackend<{id:string;assemblyWarning?:string}>('/api/org/structure/create',{parentId:parent.id,level:'work_center',name:name.trim(),description:'',attributes:{costCenterSubcategory:subcategory,equipmentClass:cls.code},existingAssetTag:existing});if(res.assemblyWarning)await appConfirm('Equipment saved. Default assembly import: '+res.assemblyWarning+' Pending defaults retry automatically on the equipment page.');onDone(res.id);}
  catch(e){setError(e instanceof Error?e.message:'Could not create equipment.');}finally{setBusy(false);}
 };
 return <div className='space-y-3'><Button variant='secondary' onClick={onCancel}>Back to hierarchy</Button><Card className='space-y-3'>
 <h2 className='font-semibold'>Add equipment &amp; asset</h2><p className='text-xs text-soft'>{parent.code} · {parent.name}</p>
 <Field id='ast-equipment-name' label='Equipment / asset name' maxLength={80} value={name} onChange={e=>setName(e.target.value)}/>
 <SelectField id='ast-equipment-subcategory' label='Operational cost center subcategory' value={subcategory} onChange={e=>setSubcategory(e.target.value)}><option value=''>Select…</option>{choices.map(x=><option key={x} value={x}>{costCenterSubcategoryLabel(String(attributes.costType??''),x)}</option>)}</SelectField>
 {!choices.length&&<Alert tone='warn'>Configure the parent cost center subcategories in Organization Admin first.</Alert>}
 {cls?<div className='space-y-2'><p className='text-sm font-semibold'>{cls.code} · {cls.name}</p><Button variant='secondary' onClick={()=>{setCls(null);setExisting('');}}>Change asset class</Button></div>:<AssetDictionaryBrowser industryFilterEnabled treePath='/api/org/assets/dictionary/tree' classPath='/api/org/assets/dictionary/class' onPick={c=>{setCls(c);setExisting('');}}/>}
 {cls&&<><AssetMaintenanceDefaults key={cls.code} classCode={cls.code}/><SelectField id='ast-existing-asset' label='Use compatible existing unassigned asset (optional)' value={existing} onChange={e=>setExisting(e.target.value)} disabled={eligible.loading}><option value=''>Create new draft asset</option>{eligible.data?.candidates.map(a=><option key={a.tag} value={a.tag}>{a.tag} · {a.name}</option>)}</SelectField>{eligible.error&&<Alert tone='warn'>Matching assets could not be loaded: {eligible.error}. Check existing assets before creating equipment.</Alert>}</>}
 {error&&<Alert tone='error'>{error}</Alert>}
 <Button busy={busy} disabled={!cls||!choices.length||eligible.loading||!!eligible.error} onClick={save}>{existing?'Create equipment & link asset':'Create equipment & draft asset'}</Button>
 <p className='text-xs text-soft'>Uses the existing Organization Admin equipment creation and asset approval workflow. No duplicate hierarchy is created.</p>
 </Card></div>;
}
