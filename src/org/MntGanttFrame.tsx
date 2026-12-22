import {useEffect,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ArrowDownWideNarrow,ArrowUpNarrowWide,ChevronsDownUp,ChevronsUpDown,Maximize2,Minimize2,SlidersHorizontal,X} from 'lucide-react';
import type {ChartSort,SortBy,SortLevel} from '../shared/maintenanceGanttView';
import {defaultChartSort} from '../shared/maintenanceGanttView';
import {Button} from '../admin/kit';
import MntSelect from './MntSelect';

const mobile='(max-width: 900px) and (pointer: coarse), (max-width: 640px), (max-height: 520px)';
const labels:Record<SortLevel,string>={orders:'Work orders',activities:'Activities in each order',tasks:'Tasks in each activity'};
const action='inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-ink';
export function GanttSortMenu({value,onChange,close}:{value:ChartSort;onChange:(next:ChartSort)=>void;close:()=>void}){
    return <section aria-label="Sort Gantt rows" className="absolute inset-0 z-50 overflow-auto overscroll-contain bg-panel p-3 text-ink">
        <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="font-semibold">Sort Gantt rows</h3>
            <button className={action} onClick={close}><X size={16}/> Done</button>
        </div>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(185px,1fr))]">
            {(Object.keys(labels) as SortLevel[]).map(level=>{
                const rule=value[level];
                const change=(by:SortBy,desc:boolean)=>onChange({...value,[level]:{by,desc}});
                return <div key={level} className="min-w-0 space-y-2">
                    <MntSelect data-native-select label={labels[level]} value={rule.by} onChange={e=>change(e.target.value as SortBy,rule.desc)}>
                        <option value="sequence">Plan sequence</option>
                        {level==='orders'&&<option value="code">Work order number</option>}
                        <option value="name">Name</option>
                        <option value="start">Start time</option>
                        <option value="duration">Duration</option>
                    </MntSelect>
                    <button type="button" className={action} aria-label={labels[level]+' '+(rule.desc?'descending':'ascending')} onClick={()=>change(rule.by,!rule.desc)}>
                        {rule.desc?<ArrowDownWideNarrow size={17}/>:<ArrowUpNarrowWide size={17}/>}{rule.desc?'Descending':'Ascending'}
                    </button>
                </div>;
            })}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={()=>onChange(defaultChartSort)}>Reset sorting</Button>
            <p className="text-xs text-soft">Sorting leaves scheduled times, dependencies and task numbers unchanged.</p>
        </div>
    </section>;
}

// Use the long edge even when a mobile browser denies orientation lock. The
// transform is local to this view and leaves the rest of the app upright.
export function GanttFrame({children,period,expanded,expand,sort,onSort,feedback,tools}:{
    children:(rotated:boolean,compact:boolean)=>ReactNode;period:ReactNode;expanded:boolean;expand:()=>void;
    sort:ChartSort;onSort:(next:ChartSort)=>void;feedback?:ReactNode;tools?:ReactNode
}){
    const [large,setLarge]=useState(()=>window.matchMedia(mobile).matches);
    const [portrait,setPortrait]=useState(()=>window.innerWidth<window.innerHeight);
    const [sorting,setSorting]=useState(false);
    const frame=useRef<HTMLDivElement>(null);
    const rotated=large&&portrait;
    useEffect(()=>{
        const update=()=>setPortrait(window.innerWidth<window.innerHeight);
        window.addEventListener('resize',update);
        return ()=>window.removeEventListener('resize',update);
    },[]);
    useEffect(()=>{
        if(!large)return;
        const previous=document.body.style.overflow;
        document.body.style.overflow='hidden';
        frame.current?.focus({preventScroll:true});
        return ()=>{document.body.style.overflow=previous;};
    },[large]);
    const content=<div ref={frame} role="region" aria-label="Maintenance Gantt" tabIndex={-1}
        onKeyDown={e=>{if(e.key==='Escape'){if(sorting)setSorting(false);else setLarge(false);}}}
        className={'flex min-h-0 min-w-0 flex-col bg-page text-ink outline-none '+(large?'fixed left-0 top-0 z-[71]':'relative h-full w-full')}
        data-rotated={rotated}
        style={!large?undefined:{width:rotated?'100dvh':'100dvw',height:rotated?'100dvw':'100dvh',
            transformOrigin:'top left',transform:rotated?'translateX(100dvw) rotate(90deg)':undefined,
            padding:'env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'}}>
        <div className="flex shrink-0 items-center gap-1 border-b border-line bg-page px-1">
            <button type="button" className={action} title={large?'Return to window':'Landscape Gantt'} aria-label={large?'Return to window':'Landscape Gantt'} onClick={()=>setLarge(v=>!v)}>
                {large?<Minimize2 size={18}/>:<Maximize2 size={18}/>}
            </button>
            <button type="button" className={action} onClick={()=>setSorting(true)} aria-expanded={sorting} aria-label="Sort chart"><SlidersHorizontal size={16}/>Sort</button>
            <button type="button" aria-label={expanded?'Collapse all tasks':'Expand all tasks'} title={expanded?'Collapse all tasks':'Expand all tasks'} aria-pressed={expanded} className={action} onClick={expand}>
                {expanded?<ChevronsDownUp size={17}/>:<ChevronsUpDown size={17}/>}Tasks
            </button>
            {period}
            {large&&tools}
        </div>
        {large&&feedback}
        {children(rotated,large)}
        {sorting&&<GanttSortMenu value={sort} onChange={onSort} close={()=>setSorting(false)}/>}
    </div>;
    return large?createPortal(content,document.body):content;
}
