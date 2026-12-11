import { useEffect, useState, type ChangeEvent } from 'react';
import AssetToolReconciliation from './AssetToolReconciliation';
import CatalogueDraftPreview from '../components/CatalogueDraftPreview';
import { CheckCircle2, Download, Eye, FileUp, ShieldCheck } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { downloadBlob } from '../lib/xlsx';
import { Alert } from '../components/ui';
import AssetDictionaryBrowser from '../components/AssetDictionaryBrowser';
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
                    <button type='button' aria-pressed={browseView==='library'} className={'rounded-xl border px-3 py-2 text-sm '+(browseView==='library'?'border-emerald-500 bg-emerald-500/10':'border-line')} onClick={()=>{setClassFilter('');setBrowseView('library');}}>Assemblies, tasks & safety</button>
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
const V3_LABELS:Record<string,string>={
    assetClasses:'Asset classes',assetClassAssemblies:'Asset → assembly mappings',
    assemblyTypes:'Assembly types',assemblyTemplates:'Assembly templates',
    assemblyTechnicalFamilies:'Assembly technical families',
    maintenanceClassification:'Maintenance categories & subcategories',
    maintenanceActivities:'Maintenance activities & ordered tasks',
    maintenanceCoverage:'Maintenance coverage by asset',
    hazardProfiles:'Hazards, injuries & controls',
    riskScenarioProfiles:'Safety risk analysis & scoring',
    groups:'Asset groups',categories:'Asset categories',subcategories:'Asset subcategories',
    attributeDomains:'Attribute domains',attributes:'Attributes',profiles:'Attribute profiles'
};
const v3Label=(s:string)=>V3_LABELS[s]||s.replace(/([a-z])([A-Z])/g,'$1 $2');
const fieldLabel=(s:string)=>s.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
const rowName=(r:V3Row)=>['name','title','label','activityName','assemblyName','taskName','description','code','id'].map(k=>r[k]).find(v=>typeof v==='string'&&v.length>0) as string|undefined;
const rowCode=(r:V3Row)=>['code','id','activityCode','assemblyTypeCode','assetClassCode','profileCode','riskScenarioCode'].map(k=>r[k]).find(v=>typeof v==='string'&&v.length>0) as string|undefined;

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

function V3LibraryBrowser({initialClass}:{initialClass:string}){
    const {data,error,loading,reload}=useLoad(()=>callBackend<{manifestJson:string;parts:V3Part[]}>(V3_ENDPOINT+'/manifest'));
    const [section,setSection]=useState(initialClass?'assetClassAssemblies':'assetClasses');
    const [partIndex,setPartIndex]=useState(0);
    const [input,setInput]=useState(initialClass);
    const [query,setQuery]=useState(initialClass);
    const [retry,setRetry]=useState(0);
    const [rows,setRows]=useState<V3Row[]>([]);
    const [page,setPage]=useState(0);
    const [selected,setSelected]=useState<V3Row|null>(null);
    const [busy,setBusy]=useState(true);
    const [issue,setIssue]=useState('');
    const [progress,setProgress]=useState('');
    const parts=data?.parts;
    useEffect(()=>{
        if(!parts)return;
        let cancelled=false;
        const load=async()=>{
            setBusy(true);setIssue('');setRows([]);setSelected(null);setPage(0);setProgress('');
            try{
                const available=parts.filter(p=>p.section===section).sort((a,b)=>a.index-b.index);
                if(!available.length)return;
                if(!query){
                    const p=available[partIndex];
                    if(p){const list=await readV3Part(p);if(!cancelled)setRows(list);}
                }else{
                    const matches:V3Row[]=[];
                    const q=query.toLocaleLowerCase();
                    for(let i=0;i<available.length;i++){
                        if(cancelled)return;
                        setProgress('Searching '+(i+1)+' of '+available.length+' parts…');
                        const list=await readV3Part(available[i]);
                        for(const row of list)if(JSON.stringify(row).toLocaleLowerCase().includes(q))matches.push(row);
                    }
                    if(!cancelled)setRows(matches);
                }
            }catch(e){if(!cancelled)setIssue(e instanceof Error?e.message:'Unable to read catalogue records.');}
            finally{if(!cancelled){setBusy(false);setProgress('');}}
        };
        void load();
        return()=>{cancelled=true;};
    },[parts,section,partIndex,query,retry]);
    const available=(parts||[]).filter(p=>p.section===section).sort((a,b)=>a.index-b.index);
    const sections=Object.keys(V3_LABELS).filter(s=>parts?.some(p=>p.section===s));
    for(const p of parts||[])if(!sections.includes(p.section))sections.push(p.section);
    const changeSection=(s:string)=>{setSection(s);setPartIndex(0);setInput('');setQuery('');setSelected(null);};
    const search=()=>{setQuery(input.trim());setPartIndex(0);setSelected(null);setPage(0);setRetry(i=>i+1);};
    const pageSize=20;
    if(loading&&!data)return <Spinner/>;
    if(error||!data)return <div className='space-y-2'><Alert tone='error'>{error||'V3 manifest unavailable.'}</Alert><Button variant='secondary' onClick={()=>reload()}>Retry</Button></div>;
    return <div className='space-y-3 min-w-0'>
        <Alert tone='info'>Read-only candidate knowledge base. Safety scores and maintenance instructions require site and Safety approval before use. This browser does not authorize execution.</Alert>
        <div className='grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2'>
            {sections.map(s=><button type='button' key={s} aria-pressed={section===s} onClick={()=>changeSection(s)} className={'rounded-xl border p-3 text-left min-w-0 '+(section===s?'border-emerald-500 bg-emerald-500/10':'border-line')}>
                <span className='block text-sm font-semibold break-words'>{v3Label(s)}</span>
                <span className='block text-xs text-soft'>{(parts||[]).filter(p=>p.section===s).reduce((n,p)=>n+p.count,0).toLocaleString()} records</span>
            </button>)}
        </div>
        <Card>
            <h3 className='text-base font-semibold'>{v3Label(section)}</h3>
            <p className='text-xs text-soft mt-1'>Search across this entire section by name, class, assembly, activity or safety profile code. Open a record to see every stored field, including ordered tasks and nested risk data. Select a linked reference code or search another section to follow the relationship.</p>
            <form className='mt-3 flex flex-wrap gap-2' onSubmit={e=>{e.preventDefault();search();}}>
                <input className='min-w-0 flex-1 rounded-lg border border-line bg-transparent px-3 py-2 text-sm' aria-label='Search catalogue section' placeholder='Name, code or keyword' value={input} onChange={e=>setInput(e.target.value)}/>
                <button type='submit' className='rounded-lg bg-emerald-500 text-onbrand px-3 py-2 text-sm font-semibold'>Search</button>
                {query&&<Button type='button' variant='secondary' onClick={()=>{setInput('');setQuery('');}}>Clear</Button>}
            </form>
            {!query&&<div className='mt-3 flex items-center gap-2 flex-wrap'>
                <Button variant='secondary' disabled={partIndex===0||busy} onClick={()=>setPartIndex(i=>i-1)}>Previous part</Button>
                <label className='text-sm'>Part <select className='rounded-lg border border-line bg-transparent p-2' value={partIndex} onChange={e=>setPartIndex(Number(e.target.value))}>
                    {available.map((p,i)=><option key={p.index} value={i}>{i+1} / {available.length} ({p.count} records)</option>)}
                </select></label>
                <Button variant='secondary' disabled={partIndex+1>=available.length||busy} onClick={()=>setPartIndex(i=>i+1)}>Next part</Button>
            </div>}
        </Card>
        {busy?<div role='status' className='space-y-2'><Spinner/><p className='text-sm text-soft'>{progress||'Loading catalogue records…'}</p></div>:issue?<div className='space-y-2'><Alert tone='error'>{issue}</Alert><Button variant='secondary' onClick={()=>setRetry(i=>i+1)}>Retry</Button></div>:selected?<Card>
            <Button variant='secondary' onClick={()=>setSelected(null)}>Back to records</Button>
            <h3 className='mt-3 text-lg font-semibold break-words'>{rowName(selected)||rowCode(selected)||'Catalogue record'}</h3>
            <div className='mt-3'><V3Fields value={selected} onReference={(target,code)=>{setSection(target);setInput(code);setQuery(code);setPartIndex(0);setSelected(null);setPage(0);}}/></div>
        </Card>:<Card>
            <p className='text-sm text-soft mb-2'>{rows.length.toLocaleString()} {query?'matching records':'records in this part'}</p>
            {!rows.length&&<p className='text-sm'>No records found. Try a different keyword or section.</p>}
            <div className='space-y-2'>{rows.slice(page*pageSize,(page+1)*pageSize).map((row,i)=><button type='button' key={page*pageSize+i} className='w-full rounded-xl border border-line p-3 text-left' onClick={()=>setSelected(row)}>
                <span className='block font-medium text-sm break-words'>{rowName(row)||rowCode(row)||'Record '+(page*pageSize+i+1)}</span>
                {rowCode(row)&&<span className='block text-xs font-mono text-soft break-all'>{rowCode(row)}</span>}
                {Array.isArray(row.tasks)&&<span className='block text-xs text-soft'>{row.tasks.length} ordered tasks</span>}
            </button>)}</div>
            {rows.length>pageSize&&<div className='mt-3 flex flex-wrap items-center gap-2'>
                <Button variant='secondary' disabled={page===0} onClick={()=>setPage(i=>i-1)}>Previous</Button>
                <span className='text-xs'>Page {page+1} / {Math.ceil(rows.length/pageSize)}</span>
                <Button variant='secondary' disabled={(page+1)*pageSize>=rows.length} onClick={()=>setPage(i=>i+1)}>Next</Button>
            </div>}
        </Card>}
    </div>;
}
