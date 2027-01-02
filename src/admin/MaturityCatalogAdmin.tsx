import {useState} from 'react';
import {Download,RefreshCw} from 'lucide-react';
import {callBackend} from '../lib/backend';
import {downloadBlob} from '../lib/xlsx';
import {Alert,Field} from '../components/ui';
import {Badge,Facts,FileButton,SwitchRow,words} from '../org/maturityUi';
import Sheet from '../components/Sheet';
import MaturityContent from './MaturityContent';
import KpiMasterAdmin from './KpiMasterAdmin';
import {ModuleArticle,ModuleDocs} from '../org/ModuleDocs';
import {Button,useLoad} from './kit';

type Status={loaded:boolean;version?:string;status?:string;revision?:string;source?:string;updatedAt?:string;programCount?:number};
const api='/api/admin/maturity/';
export default function MaturityCatalogAdmin({canWrite}:{canWrite:boolean}){
 const {data,error,reload}=useLoad(()=>callBackend<Status>(api+'status'),[]),[reading,setReading]=useState(false),[content,setContent]=useState(false),[kpis,setKpis]=useState(false),[article,setArticle]=useState(''),[busy,setBusy]=useState(''),[notice,setNotice]=useState(''),[problem,setProblem]=useState(''),[replace,setReplace]=useState(false),[confirm,setConfirm]=useState(''),[candidate,setCandidate]=useState<{json:string;revision:string;added:string[];updated:string[];removed:string[]}|null>(null);
 async function act(action:'sample'|'export'|'sync'){
  setBusy(action);setProblem('');setNotice('');try{
   if(action==='sample'||action==='export'){const r=await callBackend<{json:string}>(api+action);downloadBlob(new Blob([r.json],{type:'application/json'}),action==='sample'?'MEMS_Maturity_Sample.json':'MEMS_Maturity_Master.json');}
   else{await callBackend(api+'sync');setNotice('GitHub master synchronized to the database.');reload();}
  }catch(e){setProblem(e instanceof Error?e.message:String(e));}finally{setBusy('')}
 }
 async function prepare(f:File|undefined){setCandidate(null);if(!f||!data?.revision)return;setBusy('preview');setProblem('');setNotice('');try{
  if(f.size>20_000_000)throw new Error('Choose a catalog under 20 MB.');const json=await f.text(),incoming=JSON.parse(json);if(!Array.isArray(incoming.programs)||!incoming.programs.length)throw new Error('The file must contain maturity programs.');
  const current=await callBackend<{json:string;revision:string}>(api+'export'),old=JSON.parse(current.json),oldCodes=new Set<string>(old.programs.map((p:{code:string})=>p.code)),newCodes=new Set<string>(incoming.programs.map((p:{code:string})=>p.code));
  setCandidate({json,revision:current.revision,added:[...newCodes].filter(c=>!oldCodes.has(c)),updated:[...newCodes].filter(c=>oldCodes.has(c)),removed:replace?[...oldCodes].filter(c=>!newCodes.has(c)):[]});
 }catch(e){setProblem(e instanceof Error?e.message:String(e));}finally{setBusy('');}}
 async function upload(){if(!candidate)return;setBusy('upload');setProblem('');setNotice('');try{
  await callBackend(api+'upload',{json:candidate.json,revision:candidate.revision,replace,confirm});setNotice('Master saved to GitHub and synchronized to the database.');setConfirm('');setCandidate(null);reload();
 }catch(e){setProblem(e instanceof Error?e.message:String(e));}finally{setBusy('');}}
 return <section className='space-y-4 rounded-2xl border border-line bg-panel p-4 text-ink'>
  <div className='flex flex-wrap items-center justify-between gap-2'><h2 className='font-semibold'>Maturity master programs</h2>{data&&<Badge tone={!data.loaded?'warn':'brand'}>{data.loaded?'Synchronized':'Not synchronized'}</Badge>}</div>
  {(error||problem)&&<Alert tone='error'>{problem||error}</Alert>}{notice&&<Alert tone='success'>{notice}</Alert>}
  {data?.loaded&&<Facts items={[['Programs',data.programCount??0],['Version',data.version||'Not recorded'],['Content',words(data.status)],['Last synchronized',data.updatedAt?new Date(data.updatedAt).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'})+(data.source?' · '+data.source:''):'Not recorded']]}/>}
  <p className='text-sm text-muted'>GitHub holds the master. Assessments use the synchronized copy.{data?.status==='starter'&&' The programs have starter criteria only.'}</p>
  <div className='flex flex-wrap gap-2'><Button variant='secondary' disabled={!data?.loaded} onClick={()=>setContent(true)}>Criteria and references</Button><Button variant='secondary' onClick={()=>setKpis(true)}>Shared KPIs</Button><Button variant='secondary' onClick={()=>setReading(true)}>Documentation</Button>{canWrite&&<Button busy={busy==='sync'} disabled={!!busy} onClick={()=>void act('sync')}><RefreshCw aria-hidden className='h-4 w-4'/>Sync from GitHub</Button>}<Button variant='secondary' busy={busy==='export'} disabled={!!busy||!data?.loaded} onClick={()=>void act('export')}><Download aria-hidden className='h-4 w-4'/>Download master</Button><Button variant='secondary' busy={busy==='sample'} disabled={!!busy} onClick={()=>void act('sample')}><Download aria-hidden className='h-4 w-4'/>Download sample</Button></div>
  {canWrite&&<div className='space-y-3 border-t border-line pt-4'><h3 className='text-sm font-semibold'>Upload programs</h3><p className='text-sm text-muted'>Use the same JSON format as the downloads. Programs with the same code are replaced, new ones are added. A file without departments leaves them as they are.</p>
   <SwitchRow label='Replace the entire master' hint='Programs that are not in the file are removed.' checked={replace} disabled={!!busy} onChange={v=>{setReplace(v);setConfirm('');setCandidate(null)}}/>
   <FileButton label={busy==='preview'?'Reading…':'Choose a file'} accept='.json,application/json' disabled={!!busy||!data?.loaded} onFile={f=>void prepare(f)}/>
   {candidate&&<div className='space-y-3 rounded-xl border border-line bg-page p-3'><p className='text-sm font-semibold'>Check before you publish</p><Facts items={[['New',candidate.added.join(', ')||'None'],['Replaced',candidate.updated.join(', ')||'None'],['Removed',candidate.removed.join(', ')||'None']]}/>
    {replace&&<Field label='Type REPLACE MASTER to confirm' required value={confirm} onChange={e=>setConfirm(e.target.value)}/>}
    <Button variant={replace?'danger':'primary'} busy={busy==='upload'} disabled={!!busy||(replace&&confirm!=='REPLACE MASTER')} onClick={()=>void upload()}>Publish and synchronize</Button></div>}
  </div>}
  {content&&<Sheet title='Criteria and references' onClose={()=>setContent(false)}><MaturityContent canWrite={canWrite}/></Sheet>}
  {kpis&&<KpiMasterAdmin canWrite={canWrite} onClose={()=>setKpis(false)} onChanged={reload}/>}
  {reading&&<Sheet title='Documentation' onClose={()=>{setReading(false);setArticle('');}}><div className='space-y-4'>{article?<ModuleArticle key={article} module='MAT' id={article} base='' api='/api/admin/docs/module' onBack={()=>setArticle('')} onOpen={setArticle}/>:<ModuleDocs module='MAT' base='' api='/api/admin/docs/module' onOpen={setArticle}/>}</div></Sheet>}
 </section>;
}
