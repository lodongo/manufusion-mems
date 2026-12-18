// Engineering library links in Organization design.
// Equipment: choose the library asset type and load its assemblies. Assembly: link it to one library assembly.
// Organization super administrator: preview and apply the migration of earlier inherited links to the library.
// Choices use the standard SelectionSheet (search, confirm). Changing an existing link needs a recorded reason.
import {useMemo,useState} from 'react';
import {BookOpen,Link2,RefreshCw} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {Alert,TextArea} from '../components/ui';
import {Badge,Button,Card,Spinner,useLoad} from '../admin/kit';
import SelectionSheet from '../components/SelectionSheet';
import RichTable,{type Column} from '../components/RichTable';

type LibAsset={code:string;name:string;assetGroup:string;sectors:string[];description:string;assemblies:Array<{sequence:number;assemblyCode:string;role:string;quantity:string;name:string;family:string}>};
type LibAssembly={code:string;name:string;family:string;status:string};
type Suggestion={code:string;name:string;score:number};
type Catalogue={releaseId:string;libraryVersion:string;assets:LibAsset[];assemblies:LibAssembly[];suggestedAssets:Suggestion[];suggestedAssemblies:Suggestion[];current:Record<string,unknown>|null;parentAssetCode:string;canEdit:boolean};
type NodeLite={id:string;level:string;name:string};
type LoadResult={available:boolean;created:number;linked?:number;total:number;message:string};

const str=(v:unknown)=>typeof v==='string'?v:'';
const REASON_MIN=10;

function ReasonField({value,onChange}:{value:string;onChange:(v:string)=>void}){
 const short=value.trim().length>0&&value.trim().length<REASON_MIN;
 return <TextArea label='Reason for the change *' value={value} maxLength={500} onChange={e=>onChange(e.target.value)} error={short?'Enter at least '+REASON_MIN+' characters.':undefined} hint='Recorded in the audit trail and the link history.'/>;
}

export default function StructureLibraryLink({node,onChanged}:{node:NodeLite;onChanged:()=>void}){
 const data=useLoad(()=>callBackend<Catalogue>('/api/org/structure/library/catalogue',{nodeId:node.id}),[node.id]);
 const [picking,setPicking]=useState(false),[pending,setPending]=useState(''),[reason,setReason]=useState('');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 const equipment=node.level==='work_center';
 const d=data.data;
 const current=d?.current||null;
 const currentCode=equipment?str(current?.code):(current?.source==='ael'?str(current?.assemblyCode):'');
 const legacy=!equipment&&!!current&&current.source!=='ael';
 const options=useMemo(()=>{
  if(!d)return [];
  if(equipment){const top=new Set(d.suggestedAssets.map(s=>s.code));return [...d.suggestedAssets.map(s=>({value:s.code,label:s.name+' · '+s.code+' · '+s.score+'% match',group:'Suggested',disabled:false})),...d.assets.filter(a=>!top.has(a.code)).map(a=>({value:a.code,label:a.name+' · '+a.code,group:a.assetGroup,disabled:false}))];}
  const top=new Set(d.suggestedAssemblies.map(s=>s.code));
  return [...d.suggestedAssemblies.map(s=>({value:s.code,label:s.name+' · '+s.code+(s.score?' · '+s.score+'% match':''),group:'Suggested for this equipment',disabled:false})),...d.assemblies.filter(a=>!top.has(a.code)&&a.status==='AUTHORED').map(a=>({value:a.code,label:a.name+' · '+a.code,group:a.family,disabled:false}))];
 },[d,equipment]);
 if(data.loading)return <Card><Spinner/></Card>;
 if(data.error||!d)return <Card className='space-y-2'><Alert tone='error'>{data.error||'The engineering library is unavailable.'}</Alert><Button variant='secondary' onClick={()=>data.reload()}>Retry</Button></Card>;
 const asset=equipment?d.assets.find(a=>a.code===currentCode):null;
 const assembly=!equipment?d.assemblies.find(a=>a.code===currentCode):null;
 const needsReason=!!current&&pending!==''&&pending!==currentCode;
 const reasonOk=!needsReason||reason.trim().length>=REASON_MIN;
 const save=async()=>{
  if(!pending||!reasonOk||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   if(equipment){const r=await callBackend<{load:LoadResult|null}>('/api/org/structure/library/equipment-asset',{equipmentId:node.id,assetCode:pending,reason:reason.trim(),loadAssemblies:true});setMessage(r.load?.message||'Asset type saved.');}
   else{const r=await callBackend<{changed:boolean;superseded:number}>('/api/org/structure/library/link-assembly',{assemblyId:node.id,assemblyCode:pending,reason:reason.trim()});setMessage(r.changed?'Linked to the library assembly.'+(r.superseded?' '+r.superseded+' earlier configurations kept as superseded history.':''):'Already linked.');}
   setPending('');setReason('');data.reload();onChanged();
  }catch(e){setError(e instanceof Error?e.message:'Could not save the library link.');}finally{setBusy(false);}
 };
 const loadAgain=async()=>{setBusy(true);setError('');setMessage('');try{const r=await callBackend<LoadResult>('/api/org/structure/library/load-assemblies',{equipmentId:node.id});setMessage(r.message);onChanged();}catch(e){setError(e instanceof Error?e.message:'Could not load assemblies.');}finally{setBusy(false);}};
 const chosen=pending?options.find(o=>o.value===pending):null;
 return <Card className='space-y-3' data-library-link>
  <div className='flex items-center gap-2'><BookOpen className='h-5 w-5 shrink-0 text-brand'/><h3 className='min-w-0 flex-1 font-semibold'>{equipment?'Engineering library asset type':'Engineering library assembly'}</h3><Badge tone='muted'>{d.libraryVersion}</Badge></div>
  {equipment?(asset?<div className='space-y-1 text-sm'><p><b>{asset.name}</b> <span className='font-mono text-xs text-soft'>{asset.code}</span></p><p className='text-xs text-soft'>{asset.assetGroup} · {asset.assemblies.length} assemblies: {asset.assemblies.map(a=>a.role||a.name).join(', ')}</p></div>
   :<Alert tone='warn'>Choose the library asset type. Its assemblies, activities, tasks and safety requirements become this equipment's maintenance reference.</Alert>)
  :(assembly?<div className='space-y-1 text-sm'><p><b>{assembly.name}</b> <span className='font-mono text-xs text-soft'>{assembly.code}</span></p><p className='text-xs text-soft'>{assembly.family} · activities, tasks, risk assessments and isolation come from the library.</p></div>
   :legacy?<Alert tone='warn'>This assembly still uses the earlier inherited catalogue. Link it to the library assembly; earlier site configurations are kept as history.</Alert>
   :<Alert tone='warn'>Not linked. Link this assembly to a library assembly to use its activities, tasks and safety requirements.</Alert>)}
  {!equipment&&!assembly&&d.suggestedAssemblies[0]&&<p className='text-xs text-soft'>Suggested: {d.suggestedAssemblies[0].name} ({d.suggestedAssemblies[0].code})</p>}
  {equipment&&!asset&&d.suggestedAssets[0]&&<p className='text-xs text-soft'>Suggested: {d.suggestedAssets[0].name} ({d.suggestedAssets[0].code}) · {d.suggestedAssets[0].score}% match</p>}
  {message&&<Alert tone='info'>{message}</Alert>}
  {error&&<Alert tone='error'>{error}</Alert>}
  {d.canEdit&&<div className='space-y-2'>
   {chosen&&<p className='rounded-lg border border-line p-2 text-sm'>Selected: <b>{chosen.label}</b></p>}
   {needsReason&&<ReasonField value={reason} onChange={setReason}/>}
   <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
    <Button variant='secondary' onClick={()=>setPicking(true)}><Link2 className='h-4 w-4'/>{currentCode?'Change':'Choose'} {equipment?'asset type':'library assembly'}</Button>
    {pending&&<Button busy={busy} disabled={busy||!reasonOk} onClick={()=>void save()}>{equipment?'Save and load assemblies':'Save link'}</Button>}
    {equipment&&asset&&!pending&&<Button variant='secondary' busy={busy} disabled={busy} onClick={()=>void loadAgain()}><RefreshCw className='h-4 w-4'/>Load missing assemblies</Button>}
   </div>
  </div>}
  {!d.canEdit&&<p className='text-xs text-soft'>Organization design write rights are needed to change the library link.</p>}
  {picking&&<SelectionSheet title={equipment?'Library asset type':'Library assembly'} options={options} selected={pending||currentCode} onCancel={()=>setPicking(false)} onConfirm={v=>{setPicking(false);setPending(v===currentCode?'':v);setReason('');}}/>}
 </Card>;
}

