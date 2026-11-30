import { useEffect, useState } from 'react';
import { Archive, ArrowLeft, ArrowRightLeft, BookOpen, Boxes, Calculator, ChartLine, ClipboardCheck, ClipboardList, FileCheck, FileText, Gauge, Landmark, LayoutDashboard, Menu, PackageCheck, Receipt, Scale, Settings, ShieldCheck, Tag, TrendingDown, Wrench } from 'lucide-react';
import { navigate } from '../lib/route';
import { hasPerm } from '../types';

type Entry = { key: string; label: string; Icon: typeof Boxes; note: string; route?: string; permission?: string };
type Group = { title: string; entries: Entry[] };

export const ASSET_LIFECYCLE_SUBMODULES = [
    { path:'asset_plan_acquire', label:'Plan & Acquire', Icon:PackageCheck, permission:'AST.view' },
    { path:'asset_register_operate', label:'Register & Operate', Icon:Boxes, permission:'AST.view' },
    { path:'asset_value_review', label:'Value & Review', Icon:Calculator, permission:'AST.view' },
    { path:'asset_retire_dispose', label:'Retire & Dispose', Icon:Archive, permission:'AST.view' },
    { path:'asset_governance', label:'Governance', Icon:Settings, permission:'AST.view' },
] as const;

export function canOpenAssetSubmodule(path: string, permissions: string[]) {
    return ASSET_LIFECYCLE_SUBMODULES.some(item => item.path === path) &&
        (hasPerm(permissions,'AST.view') || (path === 'asset_register_operate' && hasPerm(permissions,'AST.approve')));
}

export function canOpenExistingAssetRoute(path: string, permissions: string[]) {
    return (path === 'assets' || path === 'asset_dictionary') ? hasPerm(permissions,'AST.view') :
        path === 'asset_approvals' && hasPerm(permissions,'AST.approve');
}


// Navigation only: the existing asset register remains the master record.
// No lifecycle state, financial journal, approval or valuation is created here.
const assetGroups: Group[] = [
    { title: '01 · Plan & acquire', entries: [
        { key:'dashboard', label:'Asset Lifecycle Dashboard', Icon:LayoutDashboard, note:'Portfolio and lifecycle visibility.' },
        { key:'planning', label:'Asset Strategy & Planning', Icon:ClipboardList, note:'Asset needs, investment planning and replacement strategy.' },
        { key:'acquisition', label:'Asset Acquisition & Projects', Icon:PackageCheck, note:'Acquisition, CAPEX projects and handover from Procurement.' },
        { key:'commissioning', label:'Installation & Commissioning', Icon:FileCheck, note:'Acceptance, commissioning and readiness for use.' },
    ]},
    { title: '02 · Register & operate', entries: [
        { key:'register', label:'Asset Register', Icon:Boxes, note:'Existing asset master, technical records and hierarchy.', route:'assets', permission:'AST.view' },
        { key:'catalog', label:'Asset Catalog', Icon:BookOpen, note:'Existing classification and asset reference data.', route:'asset_dictionary', permission:'AST.view' },
        { key:'approvals', label:'Awaiting Approval', Icon:ClipboardCheck, note:'Existing asset approval queue.', route:'asset_approvals', permission:'AST.approve' },
        { key:'custody', label:'Asset Assignment & Custody', Icon:ShieldCheck, note:'Responsibility, location and custody of assets.' },
        { key:'condition', label:'Asset Condition Assessment', Icon:ClipboardCheck, note:'Condition, criticality, inspection and remaining life.' },
        { key:'performance', label:'Asset Performance & Reliability', Icon:Gauge, note:'Performance and maintenance interfaces; Maintenance Management owns work execution.' },
        { key:'maintenance', label:'Asset Care & Maintenance', Icon:Wrench, note:'Lifecycle interface to Maintenance Management, without duplicating work orders.' },
        { key:'verification', label:'Asset Verification & Audit', Icon:FileText, note:'Physical verification and asset register reconciliation.' },
        { key:'transfers', label:'Asset Transfers & Movements', Icon:ArrowRightLeft, note:'Internal relocation, custody and inter-entity transfer.' },
        { key:'improvement', label:'Asset Modification & Life Extension', Icon:Wrench, note:'Upgrades, refurbishment and changes to useful life.' },
    ]},
    { title: '03 · Value & review', entries: [
        { key:'valuation', label:'Asset Valuation', Icon:Calculator, note:'Market value, selling costs and valuation evidence; financial assessment belongs to Finance.' },
        { key:'impairment', label:'Impairment Assessment', Icon:TrendingDown, note:'Identify impairment indicators and refer assessments to Finance.' },
        { key:'revaluation', label:'Asset Revaluation Review', Icon:ChartLine, note:'Valuation evidence and coordination with Finance.' },
    ]},
    { title: '04 · Retire & dispose', entries: [
        { key:'held_for_sale', label:'Assets Held for Sale', Icon:Tag, note:'Proposed classification and sale readiness, subject to Finance review.' },
        { key:'decommissioning', label:'Decommissioning', Icon:ShieldCheck, note:'Safe withdrawal, isolation and decommissioning planning.' },
        { key:'disposal', label:'Asset Disposal & Retirement', Icon:Archive, note:'Sale, scrap, retirement and closure; existing register disposal process remains unchanged.' },
    ]},
    { title: '05 · Governance', entries: [
        { key:'history', label:'Asset Lifecycle History', Icon:BookOpen, note:'Lifecycle events, records and audit history.' },
        { key:'setup', label:'Asset Management Setup', Icon:Settings, note:'Future policies, permissions and workflow configuration.' },
    ]},
];

const financeGroups: Group[] = [
    { title:'01 · Recognize & account', entries:[
        { key:'ledger', label:'Fixed Asset Ledger', Icon:BookOpen, note:'Financial asset records linked to the asset register.' },
        { key:'capitalization', label:'Capitalization & Assets Under Construction', Icon:Landmark, note:'Asset clearing, construction in progress and capitalization.' },
        { key:'depreciation', label:'Depreciation & Amortization', Icon:Calculator, note:'Useful lives, residual values and depreciation schedules.' },
    ]},
    { title:'02 · Value & measure', entries:[
        { key:'valuation', label:'Asset Valuation & Recoverable Amount', Icon:Calculator, note:'Fair value, disposal costs and value in use.' },
        { key:'impairment', label:'Impairment & Reversals', Icon:Scale, note:'Financial assessment and accounting for impairment or reversal.' },
        { key:'revaluation', label:'Asset Revaluation', Icon:ChartLine, note:'Revaluation measurement and accounting.' },
        { key:'held_for_sale', label:'Held-for-Sale Accounting', Icon:Tag, note:'Classification, measurement and depreciation treatment.' },
    ]},
    { title:'03 · Transfer & derecognize', entries:[
        { key:'transfers', label:'Asset Transfer Accounting', Icon:ArrowRightLeft, note:'Financial treatment of asset transfers.' },
        { key:'disposal', label:'Disposal Accounting', Icon:Receipt, note:'Derecognition, proceeds and gain or loss.' },
    ]},
    { title:'04 · Control & reconcile', entries:[
        { key:'reconciliation', label:'Fixed Asset Reconciliation & Reporting', Icon:ClipboardCheck, note:'Asset register, subledger and general ledger reconciliation.' },
        { key:'setup', label:'Fixed Asset Accounting Setup', Icon:Settings, note:'Future accounting policies, transaction handlers and controls.' },
    ]},
];

type Base = 'organization_home' | 'organization_admin';

function permittedAssetSections(permissions: string[]) {
    return assetGroups.map((group,index) => ({
        ...group, ...ASSET_LIFECYCLE_SUBMODULES[index],
        entries: group.entries.filter(entry => hasPerm(permissions,entry.permission || 'AST.view')),
    })).filter(group => canOpenAssetSubmodule(group.path,permissions) && group.entries.length);
}

type AssetSection = ReturnType<typeof permittedAssetSections>[number];

function AssetSubmoduleMenu({ section, current, base }: { section: AssetSection; current?: string; base: Base }) {
    const [open,setOpen] = useState(false);
    useEffect(() => { setOpen(false); },[section.path,current]);
    useEffect(() => {
        if (!open) return;
        const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
        window.addEventListener('keydown',close);
        return () => window.removeEventListener('keydown',close);
    },[open]);
    return <div className='relative mb-3 text-ink'>
        <div className='flex min-h-12 items-center gap-2 border-b border-line pb-2'>
            <section.Icon className='h-5 w-5 shrink-0 text-brand'/>
            <h1 className='min-w-0 flex-1 text-base font-bold'>{section.label}</h1>
            <button type='button' aria-label={'Open '+section.label+' menu'} aria-expanded={open} aria-controls='asset-submodule-menu' onClick={()=>setOpen(!open)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-brand'>
                <Menu className='h-6 w-6'/>
            </button>
        </div>
        {open && <>
            <button type='button' aria-label='Close submodule menu' onClick={()=>setOpen(false)} className='fixed inset-0 z-20 cursor-default bg-transparent'/>
            <nav id='asset-submodule-menu' aria-label={section.label+' menu'} className='absolute right-0 top-full z-30 mt-1 max-h-[60vh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-1 shadow-lg'>
                {section.entries.map(item => <button type='button' key={item.key} aria-current={current===item.key?'page':undefined} onClick={()=>{
                    setOpen(false);
                    navigate(base+'/'+(item.route || section.path+'/'+item.key));
                }} className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm ${current===item.key?'bg-page font-semibold text-brand':'text-ink hover:bg-page'}`}>
                    <item.Icon className='h-5 w-5 shrink-0 text-brand'/><span className='min-w-0 flex-1'>{item.label}</span>
                </button>)}
            </nav>
        </>}
    </div>;
}

export function AssetRegisterMenuBack({ base = 'organization_home', permissions, current }: { base?: Base; permissions: string[]; current: 'register' | 'catalog' | 'approvals' }) {
    const section = permittedAssetSections(permissions).find(group => group.path === 'asset_register_operate');
    return section ? <AssetSubmoduleMenu section={section} base={base} current={current}/> : null;
}

function AssetSubmoduleWorkspace({ selected, submodule, permissions, base }: { selected?: string; submodule?: string; permissions: string[]; base: Base }) {
    const sections = permittedAssetSections(permissions);
    const section = sections.find(group => group.path === submodule || (!submodule && !!selected && group.entries.some(item => item.key === selected))) || (!submodule ? sections[0] : undefined);
    const entry = section?.entries.find(item => item.key === selected);
    useEffect(() => {
        if (!submodule && section) navigate(base+'/'+(entry?.route || section.path+(entry?'/'+entry.key:'')));
    },[base,submodule,section?.path,entry?.key,entry?.route]);
    if (!section) return <p className='text-sm text-soft'>Workspace not available.</p>;
    if (!submodule) return null;
    const Icon = entry?.Icon;
    return <div className='space-y-3 text-ink'>
        <AssetSubmoduleMenu section={section} current={entry?.key} base={base}/>
        {selected && entry && !entry.route ? <section className='space-y-2'>
            <h2 className='flex items-center gap-2 text-base font-semibold'>{Icon && <Icon className='h-5 w-5 text-brand'/>}{entry.label}</h2>
            <p className='text-sm text-soft'>{entry.note}</p>
            <p className='text-xs text-muted'>Planned workspace. Detailed functionality is not yet enabled.</p>
        </section> : selected ? <p className='text-sm text-soft'>Workspace not available. Select an option from the menu.</p> : null}
    </div>;
}

export default function AssetLifecycleFoundation({ mode, selected, submodule, permissions, base = 'organization_home' }: {
    mode: 'asset' | 'finance'; selected?: string; submodule?: string; permissions: string[]; base?: Base;
}) {
    if (mode === 'asset') return <AssetSubmoduleWorkspace selected={selected} submodule={submodule} permissions={permissions} base={base}/>;
    const root = 'fin_assets';
    const title = 'Fixed Asset Accounting';
    const entry = financeGroups.flatMap(group=>group.entries).find(item=>item.key===selected);
    const DetailIcon = entry?.Icon || Landmark;
    return <div className='space-y-4 text-ink'>
        {selected && <button type='button' onClick={() => navigate(base + '/' + root)} className='flex min-h-11 items-center gap-2 text-sm font-semibold text-brand'><ArrowLeft className='h-4 w-4'/> {title}</button>}
        <header className='flex items-start gap-3 rounded-2xl border border-line bg-panel p-4'>
            <div className='rounded-xl border border-line bg-page p-3 text-brand'><DetailIcon className='h-6 w-6'/></div>
            <div className='min-w-0'><h1 className='text-xl font-bold'>{entry?.label || title}</h1><p className='mt-1 text-sm text-soft'>{entry?.note || 'Financial lifecycle of assets, from capitalization to derecognition.'}</p></div>
        </header>
        {selected ? <section className='rounded-2xl border border-line bg-panel p-4'>
            <h2 className='font-semibold'>{entry ? 'Planned workspace' : 'Workspace not available'}</h2>
            <p className='mt-2 text-sm text-soft'>{entry ? 'Navigation foundation only. Detailed forms, workflow, calculation and transaction logic are not enabled.' : 'Return to the accounting overview to select a permitted workspace.'}</p>
        </section> : <>
            <p className='text-xs text-muted'>Foundation only. Existing operational screens remain available; new lifecycle areas are planned workspaces.</p>
            {financeGroups.map(group => <section key={group.title} className='space-y-2'>
                <h2 className='text-sm font-semibold text-soft'>{group.title}</h2>
                <div className='grid gap-2 sm:grid-cols-2 xl:grid-cols-3'>{group.entries.map(item => <button type='button' key={item.key} onClick={() => navigate(base+'/'+root+'/'+item.key)} className='flex min-h-20 items-start gap-3 rounded-xl border border-line bg-panel p-3 text-left hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>
                    <span className='shrink-0 rounded-lg border border-line bg-page p-2 text-brand'><item.Icon className='h-5 w-5'/></span>
                    <span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{item.label}</span><span className='mt-1 block text-xs text-soft'>{item.note}</span><span className='mt-1 block text-xs text-muted'>Planned</span></span>
                </button>)}</div>
            </section>)}
        </>}
    </div>;
}
