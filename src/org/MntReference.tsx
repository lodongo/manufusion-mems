import {useId,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {AlertTriangle,Layers,MapPin,MoreHorizontal,X} from 'lucide-react';
import {Badge} from '../admin/kit';
import {useModalLifecycle} from '../components/useModalLifecycle';
import {assemblyText,assetText,classificationText,costCenterText,equipmentText,locationPath,type ClassificationFields,type PlaceFields} from '../shared/maintenanceReference';

// Shared maintenance reference blocks. Work request, technical classification, work order and assessment all show the
// asset, equipment, assembly and maintenance classification through these, so they read the same everywhere.
// Colours come from theme roles only (ink, soft, muted, brand, line, panel, page).

/** Label and value rows on one compact grid, so short labels never waste half the width of a phone. */
export function FactRows({rows,className=''}:{rows:ReadonlyArray<readonly [label:string,value:string,sub?:string]>;className?:string}){
    const shown=rows.filter(([,value])=>value);
    if(!shown.length)return null;
    return <dl data-fact-rows className={'grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm '+className}>
        {shown.map(([label,value,sub])=><div key={label} className='contents'>
            <dt className='pt-0.5 text-xs text-muted'>{label}</dt>
            <dd className='min-w-0 break-words text-ink'>{value}{sub&&<span className='block text-xs text-muted'>{sub}</span>}</dd>
        </div>)}
    </dl>;
}

/** Asset, equipment and assembly. `line` is one truncating line for pinned headers; `list` is the labelled block, and
 * `extra` appends further rows (source, requested by) to the same grid. */
export function PlaceSummary({place,variant='list',className='',extra=[]}:{place:PlaceFields;variant?:'line'|'list';className?:string;extra?:ReadonlyArray<readonly [label:string,value:string,sub?:string]>}){
    const asset=assetText(place),path=locationPath(place);
    if(variant==='line'){
        const full=[asset,path].filter(Boolean).join(' — ');
        if(!full)return null;
        return <p data-place-line title={full} aria-label={'Location: '+full} className={'flex min-w-0 items-center gap-1.5 text-sm text-soft '+className}>
            <MapPin aria-hidden className='h-4 w-4 shrink-0 text-brand'/>
            <span className='min-w-0 truncate'>{place.assetTag&&<span className='font-mono text-xs font-semibold text-ink'>{place.assetTag}</span>}{place.assetTag&&path?' · ':''}{path}</span>
        </p>;
    }
    return <FactRows className={className} rows={[['Asset',asset,place.assetClass],['Equipment',equipmentText(place)],['Assembly',assemblyText(place)],['Cost center',costCenterText(place)],...extra]}/>;
}

/** "Breakdown Maintenance › Partial Breakdown", with the standard phrase while the subcategory is still open. */
export function ClassificationLine({value,className=''}:{value:ClassificationFields|null|undefined;className?:string}){
    const text=classificationText(value);
    if(!text)return null;
    return <p data-classification-line className={'flex min-w-0 items-center gap-1.5 text-sm text-soft '+className}>
        <Layers aria-hidden className='h-4 w-4 shrink-0 text-brand'/><span className='min-w-0 break-words'>{text}</span>
    </p>;
}

/** Needs-attention marker. Yellow is the surface and the text stays ink (the `.mems-warning` rule), with an icon so
 * the state never depends on colour alone. */
export function WarnChip({children,icon,className=''}:{children:ReactNode;icon?:ReactNode;className?:string}){
    return <span className={'mems-warning inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium '+className}>{icon??<AlertTriangle aria-hidden className='h-3 w-3 shrink-0'/>}{children}</span>;
}

/** Status chip for maintenance records. Same as the shared Badge, except the warning tone uses the repo warning surface
 * (yellow background, dark ink) because yellow text on a pale surface is unreadable in the light themes. */
export function StatusBadge({tone='muted',children}:{tone?:'brand'|'muted'|'danger'|'warn';children:ReactNode}){
    if(tone==='warn')return <span className='mems-warning inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'>{children}</span>;
    return <span className='whitespace-nowrap'><Badge tone={tone}>{children}</Badge></span>;
}

export interface MenuAction{key:string;label:string;icon?:ReactNode;onClick:()=>void;danger?:boolean;disabled?:boolean;testOverride?:boolean}

/** Secondary actions in one sheet, so the pinned action bar keeps a single primary action and stays short. The sheet
 * uses the shared modal lifecycle: Escape and outside tap close it and focus returns to the button that opened it. */
export function ActionMenu({label='More actions',actions}:{label?:string;actions:readonly MenuAction[]}){
    const [open,setOpen]=useState(false),id=useId();
    const panel=useRef<HTMLDivElement>(null),first=useRef<HTMLButtonElement>(null);
    const z=useModalLifecycle(open,panel,()=>setOpen(false),first);
    if(!actions.length)return null;
    return <>
        <button type='button' aria-label={label} aria-haspopup='dialog' aria-expanded={open} onClick={()=>setOpen(true)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>
            <MoreHorizontal aria-hidden className='h-5 w-5'/>
        </button>
        {open&&createPortal(<div className='fixed inset-0 flex items-end justify-center bg-black/60 sm:items-center sm:p-4' style={{zIndex:z}} onClick={()=>setOpen(false)}>
            <div ref={panel} role='dialog' aria-modal='true' aria-labelledby={id} tabIndex={-1} onClick={e=>e.stopPropagation()} className='flex max-h-[85dvh] w-full max-w-md flex-col rounded-t-2xl border border-line bg-panel text-ink shadow-2xl sm:rounded-2xl'>
                <div className='flex shrink-0 items-center gap-2 border-b border-line p-3'>
                    <h2 id={id} className='min-w-0 flex-1 text-base font-semibold'>{label}</h2>
                    <button type='button' aria-label={'Close '+label.toLowerCase()} onClick={()=>setOpen(false)} className='flex h-11 w-11 items-center justify-center rounded-lg border border-line'><X aria-hidden className='h-5 w-5'/></button>
                </div>
                <div className='min-h-0 overflow-y-auto overscroll-contain p-2 pb-[max(8px,env(safe-area-inset-bottom))]'>
                    {actions.map((a,i)=><button key={a.key} ref={i===0?first:undefined} type='button' disabled={a.disabled} data-test-override={a.testOverride?'true':undefined}
                        title={a.testOverride?'Development test override available — normal status and data checks still apply':undefined}
                        onClick={()=>{setOpen(false);a.onClick();}}
                        className={'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 '+(a.danger?'text-danger ':'text-ink hover:bg-page ')+(a.testOverride?'border-2 border-blue-500 ':'')}>
                        {a.icon&&<span aria-hidden className='shrink-0'>{a.icon}</span>}<span className='min-w-0 flex-1 break-words'>{a.label}</span>
                    </button>)}
                </div>
            </div>
        </div>,document.body)}
    </>;
}
