import V4EngineeringPreview from './V4EngineeringPreview';
import { useEffect, useState, type ChangeEvent } from 'react';
import AssetToolReconciliation from './AssetToolReconciliation';
import CatalogueDraftPreview from '../components/CatalogueDraftPreview';
import { CheckCircle2, ChevronRight, Download, Eye, FileUp, ShieldCheck } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { downloadBlob } from '../lib/xlsx';
import { Alert } from '../components/ui';
import AssetDictionaryBrowser, { type DictTree } from '../components/AssetDictionaryBrowser';
import { fmtDate } from './format';
import { Button, Card, PageTitle, Spinner, useLoad } from './kit';
import { appConfirm } from '../components/dialogs';
import { navigate } from '../lib/route';
import { catalogUploadIssue, detectAdminCatalogKind, splitUtf8UploadParts, type AdminCatalogKind } from './catalogFileKinds';

// MEMS admin: the asset catalog (asset master data). One catalog lives in the database. Uploading a file checks
// its structure and replaces the catalog straight away; organizations read it from the database to classify their
// equipment units and configure their own assets. Every upload is recorded in the audit trail.

interface CatalogStatus {
    loaded: boolean;
    version: string;
    fileName: string;
    loadedAt: string;
    loadedBy: string;
    size: number;
    sha256: string;
    stats: Record<string, number>;
}


async function sha256Hex(bytes: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

export default function AssetDictionaryAdmin({ canWrite }: { canWrite: boolean; isSuper?: boolean }) {
    const { data, error, loading, reload } = useLoad(() => callBackend<CatalogStatus>('/api/admin/assets/catalog/status'));
    const [progress, setProgress] = useState('');
    const [uploadError, setUploadError] = useState('');
    const [wrongFileKind,setWrongFileKind]=useState<AdminCatalogKind|null>(null);
    const [result, setResult] = useState<{ ok: boolean; errors: string[]; warnings: string[]; stats: Record<string, number> } | null>(null);
    const [browse, setBrowse] = useState(false);
    const [browseView, setBrowseView] = useState<'hierarchy'|'library'>('hierarchy');
    const [classFilter,setClassFilter]=useState('');
    const [reconcile, setReconcile] = useState(false);
    const [showV4,setShowV4]=useState(false);
    const [busy, setBusy] = useState(false);
    const seed=useLoad(()=>callBackend<{active:boolean;available:boolean;state:string;verifiedParts:number;totalParts:number}>('/api/admin/assets/catalog/v3/status'));
    const activeV3=data?.version==='3.0.0-candidate.1';

    const uploadV3=async(file:File)=>{
        setProgress('Reading reviewed V3 seed package…');
        const magic=new Uint8Array(await file.slice(0,2).arrayBuffer());
        const compressed=magic[0]===0x1f&&magic[1]===0x8b;
        if(file.size>(compressed?12_000_000:120_000_000))throw new Error('Choose the reviewed V3 seed package (gzip up to 12 MB or the unpacked seed envelope up to 120 MB).');
        const packageText=compressed?await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text():await file.text();
        const pack=JSON.parse(packageText) as {manifestJson:string;parts:{section:string;index:number;json:string}[]};
        if(typeof pack.manifestJson!=='string'||!Array.isArray(pack.parts)||pack.parts.length!==177)throw new Error('This is not the reviewed 177-part seed envelope. Choose MEMS_Asset_Catalogue_V3_PRC_Seed.json.gz (about 4.8 MB), not the original 90 MB catalogue JSON. The exact reviewed package is required for checksum verification.');
        if(!(await appConfirm('Seed the reviewed V3 asset master and activate only after database verification? Existing codes and Finance mappings must be preserved. Candidate maintenance and risk definitions remain non-executable.')))return;
        const endpoint='/api/admin/assets/catalog/v3';
        const begin=await callBackend<{alreadyActive:boolean}>(endpoint+'/begin',{manifestJson:pack.manifestJson});
        if(begin.alreadyActive){reload();seed.reload();return;}
        let done=0;
        for(let i=0;i<pack.parts.length;i+=4)await Promise.all(pack.parts.slice(i,i+4).map(async p=>{
            for(let attempt=0;;attempt++){
                try{await callBackend(endpoint+'/part',{section:p.section,index:p.index,json:p.json});break;}
                catch(e){if(attempt>=2)throw e;await new Promise(r=>setTimeout(r,700*(attempt+1)));}
            }
            setProgress('Verified '+(++done)+' / '+pack.parts.length+' database parts');
        }));
        setProgress('Verifying database and replacing active catalogue…');
        const res=await callBackend<{ok:boolean;errors:string[];warnings:string[];stats:Record<string,number>}>(endpoint+'/finish');
        setResult(res);if(res.ok)reload();seed.reload();
    };
    const uploadSeed=async(e:ChangeEvent<HTMLInputElement>)=>{
        const file=e.target.files?.[0];e.target.value='';if(!file)return;
        setUploadError('');setResult(null);setWrongFileKind(null);
        try{await uploadV3(file);}catch(err){setUploadError(err instanceof Error?err.message:'V3 seed failed. Select the same package to resume.');}
        finally{setProgress('');seed.reload();}
    };
    const upload = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setUploadError('');
        setWrongFileKind(null);
        setResult(null);
        const magic=new Uint8Array(await file.slice(0,2).arrayBuffer());
        if(file.name.toLowerCase().endsWith('.json.gz')||(magic[0]===0x1f&&magic[1]===0x8b)){try{await uploadV3(file);}catch(err){setUploadError(err instanceof Error?err.message:'V3 seed failed. Re-upload the same package to resume.');}finally{setProgress('');seed.reload();}return;}
        if (file.size > 48_000_000) return setUploadError('The standard catalogue importer accepts up to 48 MB. For V3, use Import / resume V3 below and select the reviewed compressed seed (about 4.8 MB), not the large source catalogue.');
        try {
            setProgress('Reading the file…');
            const textAll = await file.text();
            let parsed: unknown;
            try {
                parsed = JSON.parse(textAll);
            } catch {
                throw new Error('The file is not valid JSON.');
            }
            const issue=catalogUploadIssue('assets',parsed);
            if(issue){
                const detected=detectAdminCatalogKind(parsed);
                if(detected&&detected!=='assets')setWrongFileKind(detected);
                throw new Error(issue);
            }
            const root=parsed as Record<string,unknown>;
            if(root.financialIntegration&&
                (root.financialIntegration as Record<string,unknown>).catalogueRelease!=='APPROVED')
                throw new Error('This financial asset master is a Finance-review draft. It cannot replace the active catalogue until approved.');
            if (data?.loaded && !(await appConfirm('This replaces the asset catalog in the database. Continue?'))) {
                setProgress('');
                return;
            }
            const bytes = new TextEncoder().encode(textAll);
            const sha256 = await sha256Hex(bytes);
            const chunks=splitUtf8UploadParts(textAll);
            if(!chunks.length||chunks.length>140)
                throw new Error('This asset master requires too many upload parts. Choose a file under 48 MB.');
            const uploadId=crypto.randomUUID().replace(/-/g,'');
            await callBackend('/api/admin/assets/catalog/begin',
                {uploadId,size:bytes.length,sha256,totalChunks:chunks.length,fileName:file.name.slice(0,120)});
            let acknowledged=0;
            const sendChunk=async(index:number)=>{
                const payload=chunks[index];
                const partHash=await sha256Hex(new TextEncoder().encode(payload));
                for(let attempt=0;attempt<4;attempt++){
                    try{
                        const response=await callBackend<{ok:boolean;index:number;sha256:string}>(
                            '/api/admin/assets/catalog/chunk',{uploadId,index,data:payload,sha256:partHash});
                        if(!response.ok||response.index!==index||response.sha256!==partHash)
                            throw new Error('Upload part was not acknowledged correctly.');
                        setProgress(`Verified ${++acknowledged} of ${chunks.length} upload parts…`);
                        return;
                    }catch(err){
                        if(attempt===3)
                            throw new Error(`Part ${index+1} could not be saved after four attempts: ${err instanceof Error?err.message:String(err)}`);
                        await new Promise(resolve=>setTimeout(resolve,(attempt+1)*500));
                    }
                }
            };
            // Small concurrency avoids overwhelming mobile connections while permitting retries.
            for(let start=0;start<chunks.length;start+=2)
                await Promise.all(Array.from({length:Math.min(2,chunks.length-start)},(_,i)=>sendChunk(start+i)));
            setProgress('Checking integrity and saving to the database…');
            let res=await callBackend<{ok:boolean;errors:string[];warnings:string[];stats:Record<string,number>;
                retryable?:boolean;missingChunks?:number[]}>('/api/admin/assets/catalog/finish',{uploadId});
            for(let pass=0;pass<3&&!res.ok&&res.retryable&&Array.isArray(res.missingChunks)&&res.missingChunks.length;pass++){
                const missing=res.missingChunks.filter(i=>Number.isInteger(i)&&i>=0&&i<chunks.length);
                if(!missing.length)break;
                setProgress(`Repairing ${missing.length} missing upload parts…`);
                for(const index of missing)await sendChunk(index);
                setProgress('Checking repaired upload…');
                res=await callBackend('/api/admin/assets/catalog/finish',{uploadId});
            }
            setResult(res);
            if(res.ok)reload();
        } catch (err) {
            setUploadError(err instanceof Error ? err.message : 'Upload failed.');
        } finally {
            setProgress('');
        }
    };

    const download = async () => {
        setBusy(true);
        setUploadError('');
        try {
            if(data?.version==='3.0.0-candidate.1'){
                const endpoint='/api/admin/assets/catalog/v3';
                const m=await callBackend<{manifestJson:string;parts:{section:string;index:number}[]}>(endpoint+'/manifest');
                const parts:unknown[]=[];
                for(let i=0;i<m.parts.length;i+=4)parts.push(...await Promise.all(m.parts.slice(i,i+4).map(p=>callBackend(endpoint+'/read-part',p))));
                const stream=new Blob([JSON.stringify({manifestJson:m.manifestJson,parts})]).stream().pipeThrough(new CompressionStream('gzip'));
                downloadBlob(await new Response(stream).blob(),'MEMS_Asset_Catalogue_V3_PRC_Seed.json.gz');return;
            }
            const catalog = await callBackend<Record<string, unknown>>('/api/admin/assets/catalog/export');
            downloadBlob(new Blob([JSON.stringify(catalog, null, 1)], { type: 'application/json' }), `mems_asset_catalog_${new Date().toISOString().slice(0, 10)}.json`);
        } catch (err) {
            setUploadError(err instanceof Error ? err.message : 'Download failed.');
        } finally {
            setBusy(false);
        }
    };

    if (reconcile) return <AssetToolReconciliation onBack={()=>setReconcile(false)}/>;
    if (browse) {
        return (
            <div className='space-y-3'>
                <button type='button' onClick={() => setBrowse(false)} className='text-sm text-slate-400'>
                    ← Asset catalog
                </button>
                <div className='flex flex-wrap gap-2'>
                    <button type='button' aria-pressed={browseView==='hierarchy'} className={'rounded-xl border px-3 py-2 text-sm '+(browseView==='hierarchy'?'border-emerald-500 bg-emerald-500/10':'border-line')} onClick={()=>setBrowseView('hierarchy')}>Asset hierarchy & attributes</button>
                    <button type='button' aria-pressed={browseView==='library'} className={'rounded-xl border px-3 py-2 text-sm '+(browseView==='library'?'border-emerald-500 bg-emerald-500/10':'border-line')} onClick={()=>{setClassFilter('');setBrowseView('library');}}>Maintenance drill-down</button>
                </div>
                {browseView==='library'?(activeV3?<V3LibraryBrowser initialClass={classFilter}/>:<Card>
                    <h3 className='font-semibold'>Assemblies, activities, tasks &amp; safety</h3>
                    <Alert tone='warn'>V3 has not been activated. Current catalogue: {data?.version||'not loaded'}. No V3 records can be displayed until the verified seed is published.</Alert>
                    <p className='text-sm text-soft'>The existing asset hierarchy remains available. Import or resume the reviewed V3 seed from the catalogue page; the new sections will populate after publication.</p>
                    <div className='mt-3 grid grid-cols-2 gap-2'>{['Assembly types','Asset–assembly mappings','Maintenance classifications','Activities & ordered tasks','Hazard profiles','Safety risk scenarios'].map(x=><div key={x} className='rounded-lg border border-line p-3 text-sm'>{x}<span className='block text-xs text-soft'>Awaiting V3 data</span></div>)}</div>
                    <Button variant='secondary' onClick={()=>setBrowse(false)}>Back to catalogue &amp; migration</Button>
                </Card>):<AssetDictionaryBrowser treePath='/api/admin/assets/dictionary/tree' classPath='/api/admin/assets/dictionary/class' onBrowseMaintenance={data?.version==='3.0.0-candidate.1'?code=>{setClassFilter(code);setBrowseView('library');}:undefined} />}
            </div>
        );
    }

    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone='error'>{error || 'Could not load the asset catalog.'}</Alert>;

    return (
        <div className='space-y-3'>
            <PageTitle title='Asset catalog' subtitle='The asset master data in the database: groups, categories, subcategories, equipment classes and their attributes. Organizations use it to configure their assets.' />
            <Button variant='secondary' onClick={()=>setShowV4(v=>!v)}>{showV4?'Hide V4 engineering preview':'Browse V4 engineering preview'}</Button>
            {showV4&&<V4EngineeringPreview canWrite={canWrite}/>}
            {data.version==='3.0.0-candidate.1'&&<PmAlignmentPanel canWrite={canWrite}/>}
            <Card>
                {data.loaded ? (
                    <>
                        <p className='flex items-center gap-2 text-sm text-emerald-300'>
                            <CheckCircle2 className='h-4 w-4 shrink-0' />
                            In the database and available to organizations
                        </p>
                        <p className='mt-1 text-xs text-slate-400'>
                            {data.fileName || 'Catalog'}
                            {data.version ? ` · ${data.version}` : ''} · loaded {fmtDate(data.loadedAt)} by {data.loadedBy}
                        </p>
                        {data.version==='3.0.0-candidate.1'&&<p className='mt-2 text-sm text-soft'>{data.stats.assemblyTypes} assembly scopes · {data.stats.assetClassAssemblies} class mappings · {data.stats.maintenanceActivities} candidate activities · {data.stats.maintenanceTasks} candidate tasks. Site and Safety approval required before execution.</p>}
                        {data.stats.assetClasses ? (
                            <p className='mt-1 text-xs text-slate-400'>
                                {data.stats.groups} groups · {data.stats.categories} categories · {data.stats.subcategories} subcategories · {data.stats.assetClasses} classes · {data.stats.attributes} attributes
                            </p>
                        ) : null}
                        {data.sha256 && (
                            <p className='mt-1 flex items-center gap-1 break-all font-mono text-[11px] text-slate-600'>
                                <ShieldCheck className='h-3 w-3 shrink-0' />
                                SHA-256 {data.sha256}
                            </p>
                        )}
                    </>
                ) : (
                    <p className='text-sm text-amber-300'>No catalog in the database yet. Upload the catalog file to make it available to organizations.</p>
                )}
                <section className='mt-3 rounded-xl border border-line p-3 space-y-2'>
                    <h3 className='text-sm font-semibold'>V3 assembly &amp; maintenance migration</h3>
                    {activeV3?<p className='text-sm text-emerald-500'>V3 active — assemblies, tasks and safety library available.</p>:<p className='text-sm text-soft'>V3 is not active. Your existing catalogue remains in use.</p>}
                    {seed.loading?<p className='text-xs text-soft'>Checking verified seed status…</p>:seed.error?<p className='text-xs text-soft'>{seed.error}</p>:seed.data&&<>
                        <p className='text-sm'>{seed.data.verifiedParts} / {seed.data.totalParts} verified database parts</p>
                        <progress className='w-full' value={seed.data.verifiedParts} max={seed.data.totalParts}/>
                        {!seed.data.available&&!activeV3&&<Alert tone='warn'>V3 candidate import is restricted to isolated development. This environment cannot activate it.</Alert>}
                    </>}
                    {canWrite&&!activeV3&&seed.data?.available!==false&&<label className={'flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-onbrand '+(progress?'pointer-events-none opacity-60':'')}>
                        <FileUp className='h-4 w-4'/>{progress||'Import / resume V3'}
                        <input type='file' accept='.gz,.json,application/gzip,application/json,application/octet-stream' className='sr-only' onChange={uploadSeed} disabled={!!progress}/>
                    </label>}
                    {!activeV3&&<p className='text-xs text-soft break-words'>Choose MEMS_Asset_Catalogue_V3_PRC_Seed.json.gz (about 4.8 MB). Do not unpack or select the original 90 MB catalogue. The same seed resumes verified parts. The 48 MB standard import limit does not apply to the seed envelope.</p>}
                    <Button variant='secondary' onClick={()=>{reload();seed.reload();}}>Refresh migration status</Button>
                </section>
                <div className='mt-3 grid gap-2 sm:grid-cols-3'>
                    {canWrite && (
                        <label className={`flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-onbrand ${progress ? 'pointer-events-none opacity-60' : ''}`}>
                            <FileUp className='h-4 w-4' />
                            {progress || (data.loaded ? 'Replace standard catalogue' : 'Upload standard catalogue')}
                            <input type='file' accept='application/json,.json,application/gzip,.json.gz' className='sr-only' onChange={upload} disabled={!!progress} />
                        </label>
                    )}
                    {data.loaded && (
                        <Button variant='secondary' onClick={() => {setClassFilter('');setBrowseView('library');setBrowse(true);}}>
                            <Eye className='h-4 w-4' />
                            Browse
                        </Button>
                    )}
                    {data.loaded && (
                        <Button variant='secondary' busy={busy} onClick={download}>
                            <Download className='h-4 w-4' />
                            Download
                        </Button>
                    )}
                </div>
                {data.loaded && <div className='mt-3 border-t border-line pt-3 space-y-2'><p className='font-medium text-sm'>Tools, workshop & test equipment</p><p className='text-xs text-soft'>Reconcile the maintenance catalogue against existing canonical asset classes before expanding the master. The comparison is read-only and never changes existing class codes or financial integration.</p><Button variant='secondary' onClick={()=>setReconcile(true)}>Review tools & equipment overlap</Button></div>}
                {uploadError&&<div className='mt-3 space-y-2'>
                    <Alert tone='error'>{uploadError}</Alert>
                    {wrongFileKind&&<Button variant='secondary' onClick={()=>navigate(
                        wrongFileKind==='materials'?'admin/material_catalog':
                        wrongFileKind==='services'?'admin/service_catalog':
                        wrongFileKind==='gl_accounts'?'admin/gl_accounts':'admin/asset_catalog'
                    )}>Open the correct catalog</Button>}
                </div>}
                {result && (
                    <div className='mt-3 space-y-2'>
                        {result.ok ? (
                            <Alert tone='info'>
                                Saved to the database and available now: {result.stats.groups} groups, {result.stats.categories} categories, {result.stats.subcategories} subcategories, {result.stats.assetClasses} classes, {result.stats.attributes} attributes.
                            </Alert>
                        ) : (
                            <Alert tone='error'>The file was not saved because of the problems below. The catalog in the database was not changed.</Alert>
                        )}
                        {[...result.errors, ...result.warnings].length > 0 && (
                            <ul className='max-h-48 list-disc space-y-1 overflow-y-auto overscroll-contain pl-5 text-xs text-slate-300'>
                                {result.errors.map((m, i) => (
                                    <li key={`e${i}`} className='text-red-300'>
                                        {m}
                                    </li>
                                ))}
                                {result.warnings.map((m, i) => (
                                    <li key={`w${i}`} className='text-amber-300'>
                                        {m}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}
            </Card>
            <CatalogueDraftPreview kind='assets' />
        </div>
    );
}


// Read-only browser of the active, checksum-verified V3 source. Keep each part lazy;
// never load the full 177-part release on opening the page.
type V3Part={section:string;index:number;count:number};
type V3Row=Record<string,unknown>;
const V3_ENDPOINT='/api/admin/assets/catalog/v3';
type PmAlignmentStatus={schemaVersion:string;baseVersion:string;verifiedParts:number;totalParts:number;parts:{section:string;index:number;verified:boolean}[];totals:Record<string,number>};
function PmAlignmentPanel({canWrite}:{canWrite:boolean}){
 const [status,setStatus]=useState<PmAlignmentStatus|null>(null),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState('');
 const load=()=>callBackend<PmAlignmentStatus>(V3_ENDPOINT+'/pm-alignment-status');
 async function run(sync:boolean){setBusy(true);setError('');try{let current=await load();setStatus(current);if(!sync)return;
 const remaining=current.parts.filter(p=>!p.verified);
 for(let i=0;i<remaining.length;i+=4){const parts=remaining.slice(i,i+4).map(({section,index})=>({section,index}));setProgress('Synchronizing '+Math.min(i+4,remaining.length)+' of '+remaining.length+' outstanding parts');await callBackend(V3_ENDPOINT+'/pm-alignment-sync',{parts});}
 current=await load();setStatus(current);setProgress('');}catch(e){setError(e instanceof Error?e.message:String(e));setProgress('');try{setStatus(await load());}catch{}}finally{setBusy(false);}}
 return <Card className='space-y-2'><h3 className='font-semibold'>Asset PM &amp; Safety Master alignment</h3><p className='text-xs text-soft'>Review and synchronize the versioned GitHub projection of the immutable asset seed. The current seed, site edits and work order history are preserved.</p><div className='flex flex-wrap gap-2'><Button variant='secondary' busy={busy} onClick={()=>run(false)}>Review coverage</Button>{canWrite&&<Button busy={busy} onClick={()=>run(true)}>Synchronize outstanding parts</Button>}</div>{progress&&<p className='text-xs text-soft'>{progress}</p>}{status&&<><p className='text-sm font-semibold'>{status.verifiedParts}/{status.totalParts} verified projection parts · {status.schemaVersion}</p><div className='grid grid-cols-2 gap-1'>{Object.entries(status.totals).map(([key,value])=><div className='rounded-lg border border-line p-2' key={key}><p className='text-xs text-soft break-words'>{key.replace(/([a-z])([A-Z])/g,'$1 $2')}</p><p className='font-semibold'>{value.toLocaleString()}</p></div>)}</div></>}{error&&<Alert tone='warn'>{error}</Alert>}</Card>;
}

const fieldLabel=(s:string)=>s.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
const rowName=(r:V3Row)=>['name','title','label','activityName','assemblyName','taskName','description','code','id'].map(k=>r[k]).find(v=>typeof v==='string'&&v.length>0) as string|undefined;

function V3Fields({value,depth=0,field='',onReference}:{value:unknown;depth?:number;field?:string;onReference?:(section:string,code:string)=>void}){
    const key=field.toLowerCase().replace(/_/g,'');
    const target=/risk.*(code|id|ref)/.test(key)?'riskScenarioProfiles':/hazard.*(code|id|ref)/.test(key)?'hazardProfiles':/activit.*(code|id|ref)/.test(key)?'maintenanceActivities':/assembly.*(code|id|ref)/.test(key)?'assemblyTypes':/assetclass.*(code|id|ref)/.test(key)?'assetClassAssemblies':'';
    if(typeof value==='string'&&target&&onReference&&value.length>0&&value.length<180)return <button type='button' className='text-emerald-300 underline break-all text-left' onClick={()=>onReference(target,value)}>{value} ↗</button>;
    if(value===null||value===undefined)return <span className='text-soft'>Not specified</span>;
    if(typeof value==='boolean')return <span>{value?'Yes':'No'}</span>;
    if(typeof value!=='object')return <span className='break-words whitespace-pre-wrap'>{String(value)}</span>;
    if(Array.isArray(value)){
        if(!value.length)return <span className='text-soft'>None recorded</span>;
        if(value.every(v=>v===null||typeof v!=='object'))return <ul className='list-disc pl-5 space-y-1'>{value.map((v,i)=><li key={i}><V3Fields value={v} depth={depth+1} field={field} onReference={onReference}/></li>)}</ul>;
        return <div className='space-y-2'>{value.map((v,i)=><details key={i} className='rounded-lg border border-line p-2' open={depth<2}>
            <summary className='cursor-pointer break-words font-medium'>{i+1}. {v&&typeof v==='object'&&!Array.isArray(v)?rowName(v as V3Row)||'Details':'Details'}</summary>
            <div className='mt-2'><V3Fields value={v} depth={depth+1} field={field} onReference={onReference}/></div>
        </details>)}</div>;
    }
    return <dl className='space-y-2'>{Object.entries(value as V3Row).map(([key,v])=><div key={key} className='min-w-0 border-b border-line pb-2 last:border-b-0'>
        <dt className='text-xs font-semibold text-soft break-words'>{fieldLabel(key)}</dt>
        <dd className='mt-1 min-w-0 text-sm'><V3Fields value={v} depth={depth+1} field={key} onReference={onReference}/></dd>
    </div>)}</dl>;
}

async function readV3Part(p:V3Part):Promise<V3Row[]>{
    const res=await callBackend<{json:string}>(V3_ENDPOINT+'/read-part',{section:p.section,index:p.index});
    const rows:unknown=JSON.parse(res.json);
    if(!Array.isArray(rows))throw new Error('Invalid catalogue part response.');
    return rows as V3Row[];
}


type DrillPath={group?:string;category?:string;subcategory?:string;cls?:string;mapping?:V3Row;maintenanceCategory?:string;maintenanceSubcategory?:string;activity?:V3Row;task?:V3Row;risk?:V3Row};
const asRows=(value:unknown):V3Row[]=>Array.isArray(value)?value.filter(v=>v!==null&&typeof v==='object'&&!Array.isArray(v)) as V3Row[]:[];
const asCodes=(value:unknown):string[]=>Array.isArray(value)?value.filter((v):v is string=>typeof v==='string'):[];
const codeOf=(r:V3Row)=>String(r.code??r.profileCode??'');
const strField=(r:V3Row|undefined,key:string)=>String(r?.[key]??'');
const V3_PIN='b790c4682cb7013f3c03719617ba03a6d14acd9f03bf40e0b2a52da4ec05570c';
// Index bounds computed from all records in the exact pinned 177-part seed.
// The last activity parts contain additional activities; include every matching interval.
const ACTIVITY_RANGES:ReadonlyArray<readonly [number,number]>=[[1,11],[11,20],[20,30],[30,38],[38,47],[47,56],[56,65],[65,74],[74,82],[82,90],[90,98],[98,106],[106,114],[114,122],[122,129],[129,137],[137,144],[145,152],[152,160],[160,167],[167,175],[175,183],[183,191],[191,199],[199,206],[206,214],[214,222],[222,230],[230,237],[237,245],[245,253],[253,261],[261,269],[269,277],[277,285],[285,293],[293,301],[301,310],[310,318],[319,326],[326,334],[334,342],[342,351],[351,359],[359,367],[367,375],[375,383],[383,391],[391,400],[400,408],[408,416],[416,424],[424,433],[433,440],[440,448],[448,456],[456,463],[463,471],[471,479],[479,487],[487,495],[495,504],[504,511],[511,520],[520,528],[528,536],[536,544],[544,554],[554,564],[564,572],[572,579],[579,587],[587,596],[596,604],[604,612],[612,619],[620,628],[628,636],[636,643],[643,651],[651,659],[659,667],[667,676],[676,684],[684,693],[693,701],[701,710],[710,718],[718,726],[726,735],[735,744],[744,754],[754,764],[764,773],[773,781],[781,790],[790,799],[799,808],[808,816],[816,825],[825,834],[834,843],[843,852],[852,860],[861,869],[869,878],[878,886],[886,896],[896,906],[906,916],[916,926],[927,937],[937,947],[947,957],[957,967],[967,977],[977,987],[987,997],[3,998],[103,181],[182,256],[257,355],[356,460],[460,574],[575,676],[676,801],[801,883]];
const MAPPING_PARTS:Record<string,number[]>={"AC":[11,17],"AG":[15,17],"CI":[0,1],"CO":[15],"EH":[13],"EL":[9,10,17],"IT":[14,17],"LB":[12,13],"LP":[0],"MD":[14,15],"ME":[9,17],"MH":[11,12,17],"PM":[1,2,3,4,5,6,7,8,9,15,16,17],"TR":[13,14],"TW":[12,15],"UT":[10,11,17]};
async function readMatching(parts:V3Part[],section:string,match:(r:V3Row)=>boolean,indices?:number[]){
    const chosen=parts.filter(p=>p.section===section&&(!indices||indices.includes(p.index))).sort((a,b)=>a.index-b.index);
    const result:V3Row[]=[];
    for(let i=0;i<chosen.length;i+=4){
        const batch=await Promise.all(chosen.slice(i,i+4).map(readV3Part));
        for(const rows of batch)result.push(...rows.filter(match));
    }
    return result;
}
type DrillOption={code:string;name:string;description?:string;meta?:string;choose:()=>void};
function V3LibraryBrowser({initialClass}:{initialClass:string}){
    const manifest=useLoad(()=>callBackend<{manifestJson:string;parts:V3Part[]}>(V3_ENDPOINT+'/manifest'));
    const tree=useLoad(()=>callBackend<DictTree>('/api/admin/assets/dictionary/tree'));
    const [path,setPath]=useState<DrillPath>({});
    const [filter,setFilter]=useState('');
    const [page,setPage]=useState(0);
    const [retry,setRetry]=useState(0);
    const [mappingData,setMappingData]=useState<{key:string;rows:V3Row[];coverage?:V3Row}|null>(null);
    const [assemblyData,setAssemblyData]=useState<{key:string;type?:V3Row;classification:V3Row[];activities:V3Row[];risks:V3Row[];hazards:V3Row[]}|null>(null);
    const [safetyData,setSafetyData]=useState<{key:string;risks:V3Row[];hazards:V3Row[]}|null>(null);
    const [issue,setIssue]=useState<{key:string;message:string}|null>(null);
    const [pinned,setPinned]=useState(false);
    const go=(p:DrillPath)=>{setPath(p);setFilter('');setPage(0);};
    const manifestJson=manifest.data?.manifestJson;
    useEffect(()=>{
        let live=true;
        if(manifestJson)void sha256Hex(new TextEncoder().encode(manifestJson)).then(x=>{if(live)setPinned(x===V3_PIN);}).catch(()=>{if(live)setPinned(false);});
        return()=>{live=false;};
    },[manifestJson]);
    useEffect(()=>{
        if(!initialClass||!tree.data)return;
        const c=tree.data.classes.find(r=>r.code===initialClass);
        if(c)setPath({group:c.groupCode,category:c.categoryCode,subcategory:c.subcategoryCode,cls:c.code});
    },[initialClass,tree.data]);
    const parts=manifest.data?.parts;
    const cls=path.cls;
    const assemblyCode=path.mapping?strField(path.mapping,'assemblyTypeCode'):'';
    const activityCode=path.activity?codeOf(path.activity):'';
    const taskCode=path.task?codeOf(path.task):'';
    const riskKey=taskCode||activityCode;
    const riskRefs=path.task?asCodes(path.task.riskProfileRefs):path.activity?asCodes(path.activity.riskProfileRefs):[];
    const refsKey=riskRefs.join('|');
    useEffect(()=>{
        if(!parts||!cls)return;
        let live=true;
        setMappingData(null);setIssue(null);
        void Promise.all([
            readMatching(parts,'assetClassAssemblies',r=>r.assetClassCode===cls,pinned?MAPPING_PARTS[cls.split('-')[0]]:undefined),
            readMatching(parts,'maintenanceCoverage',r=>r.assetClassCode===cls)
        ]).then(([rows,coverage])=>{
            if(live)setMappingData({key:cls,rows:rows.sort((a,b)=>Number(a.sequence??0)-Number(b.sequence??0)),coverage:coverage[0]});
        }).catch(e=>{if(live)setIssue({key:cls,message:e instanceof Error?e.message:'Could not load assemblies.'});});
        return()=>{live=false;};
    },[parts,cls,pinned,retry]);
    useEffect(()=>{
        if(!parts||!assemblyCode)return;
        let live=true;
        setAssemblyData(null);setIssue(null);
        void callBackend<{assembly?:V3Row;classification:V3Row[];activities:V3Row[];risks:V3Row[];hazards:V3Row[]}>(V3_ENDPOINT+'/aligned-assembly',{classCode:cls,mappingCode:codeOf(path.mapping!)}).then(result=>{
            if(!result.assembly)throw new Error('The aligned assembly definition is missing.');
            if(live)setAssemblyData({key:assemblyCode,type:result.assembly,classification:result.classification,activities:result.activities,risks:result.risks,hazards:result.hazards});
        }).catch(e=>{if(live)setIssue({key:assemblyCode,message:e instanceof Error?e.message:'Could not load aligned maintenance activities.'});});
        return()=>{live=false;};
    },[parts,assemblyCode,cls,path.mapping,pinned,retry]);
    useEffect(()=>{
        if(!parts||!riskKey)return;
        let live=true;
        setSafetyData(null);setIssue(null);
        const refs=refsKey?refsKey.split('|'):[];
        if(assemblyData?.key===assemblyCode){setSafetyData({key:riskKey,risks:assemblyData.risks.filter(r=>refs.includes(codeOf(r))),hazards:assemblyData.hazards});}
        return()=>{live=false;};
    },[parts,riskKey,refsKey,retry,assemblyCode,assemblyData]);
    if((manifest.loading&&!manifest.data)||(tree.loading&&!tree.data))return <Spinner/>;
    if(manifest.error||tree.error||!manifest.data||!tree.data)return <div className='space-y-2'><Alert tone='error'>{manifest.error||tree.error||'Catalogue unavailable.'}</Alert><Button variant='secondary' onClick={()=>{manifest.reload();tree.reload();}}>Retry</Button></div>;
    const t=tree.data;
    const mapped=mappingData?.key===cls?mappingData:null;
    const assembly=assemblyData?.key===assemblyCode?assemblyData:null;
    const safety=safetyData?.key===riskKey?safetyData:null;
    const c=t.classes.find(x=>x.code===cls);
    const mc=assembly?.classification.find(r=>codeOf(r)===path.maintenanceCategory);
    const ms=asRows(mc?.subcategories).find(r=>codeOf(r)===path.maintenanceSubcategory);
    const crumbs:{label:string;p:DrillPath}[]=[{label:'Asset groups',p:{}}];
    if(path.group)crumbs.push({label:t.groups.find(r=>r.code===path.group)?.name||path.group,p:{group:path.group}});
    if(path.category)crumbs.push({label:t.categories.find(r=>r.code===path.category)?.name||path.category,p:{group:path.group,category:path.category}});
    if(path.subcategory)crumbs.push({label:t.subcategories.find(r=>r.code===path.subcategory)?.name||path.subcategory,p:{group:path.group,category:path.category,subcategory:path.subcategory}});
    if(cls)crumbs.push({label:c?.name||cls,p:{group:path.group,category:path.category,subcategory:path.subcategory,cls}});
    if(path.mapping)crumbs.push({label:rowName(path.mapping)||assemblyCode,p:{group:path.group,category:path.category,subcategory:path.subcategory,cls,mapping:path.mapping}});
    if(path.maintenanceCategory)crumbs.push({label:rowName(mc||{})||path.maintenanceCategory,p:{group:path.group,category:path.category,subcategory:path.subcategory,cls,mapping:path.mapping,maintenanceCategory:path.maintenanceCategory}});
    if(path.maintenanceSubcategory)crumbs.push({label:rowName(ms||{})||path.maintenanceSubcategory,p:{group:path.group,category:path.category,subcategory:path.subcategory,cls,mapping:path.mapping,maintenanceCategory:path.maintenanceCategory,maintenanceSubcategory:path.maintenanceSubcategory}});
    if(path.activity)crumbs.push({label:rowName(path.activity)||activityCode,p:{...path,task:undefined,risk:undefined}});
    if(path.task)crumbs.push({label:rowName(path.task)||taskCode,p:{...path,risk:undefined}});
    if(path.risk)crumbs.push({label:codeOf(path.risk),p:path});
    let heading='',options:DrillOption[]=[],waiting=false,activeKey='',empty='No matching records.',detail:V3Row|undefined;
    const pick=(r:V3Row,next:DrillPath,meta?:string):DrillOption=>({code:codeOf(r),name:rowName(r)||codeOf(r),description:strField(r,'description'),meta,choose:()=>go(next)});
    if(!path.group){heading='Select asset group';options=t.groups.map(r=>({code:r.code,name:r.name,description:r.description,meta:t.categories.filter(x=>x.groupCode===r.code).length+' categories',choose:()=>go({group:r.code})}));}
    else if(!path.category){heading='Select asset category';options=t.categories.filter(r=>r.groupCode===path.group).map(r=>({code:r.code,name:r.name,description:r.description,meta:t.subcategories.filter(x=>x.categoryCode===r.code).length+' subcategories',choose:()=>go({...path,category:r.code})}));}
    else if(!path.subcategory){heading='Select asset subcategory';options=t.subcategories.filter(r=>r.categoryCode===path.category).map(r=>({code:r.code,name:r.name,description:r.description,meta:t.classes.filter(x=>x.subcategoryCode===r.code).length+' asset classes',choose:()=>go({...path,subcategory:r.code})}));}
    else if(!cls){heading='Select asset class';options=t.classes.filter(r=>r.subcategoryCode===path.subcategory).map(r=>({code:r.code,name:r.name,description:r.description,choose:()=>go({...path,cls:r.code})}));}
    else if(!path.mapping){heading='Select assembly';activeKey=cls;waiting=!mapped;empty='No candidate assemblies for this asset. '+strField(mapped?.coverage,'scope').replace(/_/g,' ');options=(mapped?.rows||[]).map(r=>pick(r,{...path,mapping:r},strField(r,'technicalFamilyCode')));}
    else if(!path.maintenanceCategory){heading='Select maintenance category';activeKey=assemblyCode;waiting=!assembly;detail=assembly?.type;options=(assembly?.classification||[]).filter(r=>assembly?.activities.some(a=>a.maintenanceCategoryCode===codeOf(r))).map(r=>pick(r,{...path,maintenanceCategory:codeOf(r)},assembly?.activities.filter(a=>a.maintenanceCategoryCode===codeOf(r)).length+' activities'));}
    else if(!path.maintenanceSubcategory){heading='Select maintenance subcategory';activeKey=assemblyCode;waiting=!assembly;options=asRows(mc?.subcategories).filter(r=>assembly?.activities.some(a=>a.maintenanceSubcategoryCode===codeOf(r))).map(r=>pick(r,{...path,maintenanceSubcategory:codeOf(r)},assembly?.activities.filter(a=>a.maintenanceSubcategoryCode===codeOf(r)).length+' activities'));}
    else if(!path.activity){heading='Select maintenance activity';activeKey=assemblyCode;waiting=!assembly;options=(assembly?.activities||[]).filter(r=>r.maintenanceCategoryCode===path.maintenanceCategory&&r.maintenanceSubcategoryCode===path.maintenanceSubcategory).map(r=>pick(r,{...path,activity:r},strField(r,'nature')+' · '+strField(r,'estimatedDurationMinutes')+' min · '+asRows(r.tasks).length+' tasks'));}
    else if(!path.task&&!path.risk){heading='Select task';detail=path.activity;options=asRows(path.activity.tasks).slice().sort((a,b)=>Number(a.sequence??0)-Number(b.sequence??0)).map(r=>pick(r,{...path,task:r},'Task '+strField(r,'sequence')+' · '+strField(r,'estimatedDurationMinutes')+' min · '+asCodes(r.riskProfileRefs).length+' risk scenarios'));}
    else if(path.task&&!path.risk){heading='Select safety risk scenario';detail=path.task;activeKey=riskKey;waiting=!safety;options=(safety?.risks||[]).map(r=>({code:codeOf(r),name:rowName(safety?.hazards.find(h=>h.profileCode===r.hazardProfileRef)||{})||codeOf(r),description:strField(r,'exposureScenario'),meta:'Initial '+strField(r.initialRisk as V3Row,'score')+' → target '+strField(r.residualRiskIfControlsVerified as V3Row,'score'),choose:()=>go({...path,risk:r})}));}
    else{heading='Safety risk analysis';activeKey=riskKey;waiting=!safety;}
    const q=filter.trim().toLowerCase();
    const filtered=options.filter(o=>!q||[o.code,o.name,o.description,o.meta].join(' ').toLowerCase().includes(q));
    const pageSize=30;
    const failure=issue?.key===activeKey?issue:null;
    const risk=path.risk;
    const hazard=risk?safety?.hazards.find(h=>h.profileCode===risk.hazardProfileRef):undefined;
    const detailFields=detail?Object.fromEntries(Object.entries(detail).filter(([k])=>!['tasks','maintenanceCategoryRefs','maintenanceActivityCodes','riskProfileRefs'].includes(k))):null;
    return <div className='space-y-3 min-w-0'>
        <div className='flex items-center justify-between gap-2'>
            <span className='text-xs text-soft'>V3 · Candidate catalogue</span>
            {crumbs.length>1&&<Button variant='secondary' onClick={()=>go(crumbs[crumbs.length-2].p)}>Back one level</Button>}
        </div>
        <nav aria-label='Asset maintenance breadcrumb' className='flex flex-wrap items-center gap-1 text-xs'>
            {crumbs.map((x,i)=><span key={i} className='flex min-w-0 items-center gap-1'>{i>0&&<ChevronRight className='h-3 w-3 shrink-0 text-soft'/>}<button type='button' aria-current={i===crumbs.length-1?'page':undefined} className={'text-left break-words rounded-lg px-2 py-1 '+(i===crumbs.length-1?'bg-emerald-500/10 font-semibold':'text-soft underline')} onClick={()=>go(x.p)}>{x.label}</button></span>)}
        </nav>
        <Card>
            <h2 className='text-lg font-semibold'>{heading}</h2>
            {path.activity&&!path.task&&!risk&&<div className='mt-2 space-y-1 text-sm'><p>{strField(path.activity,'description')}</p><p><strong>Estimated duration:</strong> {strField(path.activity,'estimatedDurationMinutes')} min</p><p><strong>Expected end state:</strong> {strField(path.activity,'expectedEndState')}</p></div>}
            {path.task&&!risk&&<div className='mt-2 space-y-1 text-sm'><p>{strField(path.task,'scope')}</p><p><strong>Estimated duration:</strong> {strField(path.task,'estimatedDurationMinutes')} min</p><p><strong>Completion evidence:</strong> {strField(path.task,'completionEvidence')}</p></div>}
            {detailFields&&<details className='mt-3 rounded-lg border border-line p-2'><summary className='cursor-pointer text-sm font-medium'>Full {path.task?'task':path.activity?'activity':'assembly'} details</summary><div className='mt-2'><V3Fields value={detailFields}/></div></details>}
            {failure?<div className='mt-3 space-y-2'><Alert tone='error'>{failure.message}</Alert><Button variant='secondary' onClick={()=>setRetry(i=>i+1)}>Retry</Button></div>:waiting?<div role='status' className='mt-3'><Spinner/><p className='text-sm text-soft'>Loading related records…</p></div>:risk?<div className='mt-3 space-y-3'>
                <Alert tone='warn'>Candidate assessment only. Site validation and verified controls are required before execution.</Alert>
                <h3 className='font-semibold'>{rowName(hazard||{})||codeOf(risk)}</h3>
                <p className='text-sm'>{strField(risk,'exposureScenario')}</p>
                <div className='grid grid-cols-1 sm:grid-cols-3 gap-2'>{[['Initial risk',risk.initialRisk],['Residual if controls verified',risk.residualRiskIfControlsVerified],['Residual if not verified',risk.effectiveResidualRiskIfNotVerified]].map(([label,value],i)=><div key={i} className='rounded-lg border border-line p-3'><p className='text-xs font-medium'>{String(label)}</p><div className='mt-1'><V3Fields value={value}/></div></div>)}</div>
                <h4 className='font-semibold text-sm'>Potential injuries</h4>
                <V3Fields value={asRows(hazard?.candidateInjuries).filter(r=>asCodes(risk.injuryCodes).includes(strField(r,'injuryCode')))}/>
                <h4 className='font-semibold text-sm'>Mitigation measures</h4>
                <V3Fields value={asRows(hazard?.candidateMitigations).filter(r=>asCodes(risk.mitigationCodes).includes(strField(r,'mitigationCode')))}/>
                {!hazard&&<Alert tone='warn'>Hazard profile reference was not resolved; review source codes below.</Alert>}
                <details className='rounded-lg border border-line p-2'><summary className='cursor-pointer text-sm font-medium'>Full risk record and verification assumptions</summary><V3Fields value={risk}/></details>
            </div>:<div className='mt-3 space-y-2'>
                {options.length>8&&<input aria-label='Filter current level' placeholder='Search this level…' className='w-full rounded-lg border border-line bg-transparent px-3 py-2 text-sm' value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}/>}
                <p className='text-xs text-soft'>{filtered.length} related records</p>
                {!filtered.length&&<p className='text-sm text-soft'>{q?'No matching records.':empty}</p>}
                {filtered.slice(page*pageSize,(page+1)*pageSize).map((o,i)=><button type='button' key={o.code+'-'+i} onClick={o.choose} className='flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left min-w-0'>
                    <span className='min-w-0 flex-1'><span className='block text-sm font-semibold break-words'>{o.name}</span><span className='block text-xs font-mono text-soft break-all'>{o.code}</span>{o.meta&&<span className='block text-xs text-soft mt-1'>{o.meta}</span>}{o.description&&<span className='block text-xs text-soft mt-1 line-clamp-2'>{o.description}</span>}</span><ChevronRight className='h-4 w-4 shrink-0 text-soft'/>
                </button>)}
                {filtered.length>pageSize&&<div className='flex items-center gap-2 flex-wrap'><Button variant='secondary' disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className='text-xs'>Page {page+1} / {Math.ceil(filtered.length/pageSize)}</span><Button variant='secondary' disabled={(page+1)*pageSize>=filtered.length} onClick={()=>setPage(p=>p+1)}>Next</Button></div>}
            </div>}
        </Card>
        <p className='text-xs text-soft'>Read-only candidate definitions · no maintenance execution authorization.</p>
    </div>;
}
