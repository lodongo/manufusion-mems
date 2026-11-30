import { Archive, ArrowLeft, ArrowRightLeft, BookOpen, Boxes, Calculator, ChartLine, ClipboardCheck, ClipboardList, FileCheck, FileText, Gauge, Landmark, LayoutDashboard, PackageCheck, Receipt, Scale, Settings, ShieldCheck, Tag, TrendingDown, Wrench } from 'lucide-react';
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

export function AssetRegisterMenuBack({ base = 'organization_home' }: { base?: 'organization_home' | 'organization_admin' }) {
    return <button type='button' onClick={() => navigate(base + '/asset_register_operate')} className='mb-3 flex min-h-11 items-center gap-2 text-sm font-semibold text-brand'><ArrowLeft className='h-4 w-4'/> Register &amp; Operate</button>;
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

export default function AssetLifecycleFoundation({ mode, selected, submodule, permissions, base = 'organization_home' }: {
    mode: 'asset' | 'finance'; selected?: string; submodule?: string; permissions: string[]; base?: 'organization_home' | 'organization_admin';
}) {
    const finance = mode === 'finance';
    const root = finance ? 'fin_assets' : 'asset_lifecycle';
    const title = finance ? 'Fixed Asset Accounting' : 'Asset Lifecycle Management';
    const assetSections = assetGroups.map((group,index) => ({
        ...group, ...ASSET_LIFECYCLE_SUBMODULES[index],
        entries: group.entries.filter(entry => hasPerm(permissions,entry.permission || 'AST.view')),
    })).filter(group => canOpenAssetSubmodule(group.path,permissions) && group.entries.length);
    const section = !finance ? assetSections.find(group => group.path === submodule ||
        (!submodule && !!selected && group.entries.some(item => item.key === selected))) : undefined;
    const groups = finance ? financeGroups : section ? [section] : [];
    const entry = groups.flatMap(group => group.entries).find(item => item.key === selected && !item.route);
    const open = (item: Entry) => navigate(base + '/' + (item.route || (section?.path || root) + '/' + item.key));
    const MainIcon = finance ? Landmark : section?.Icon || Boxes;
    const DetailIcon = entry?.Icon;
    return <div className='space-y-4 text-ink'>
        {(selected || section) && <button type='button' onClick={() => navigate(base + '/' + (selected && section ? section.path : root))} className='flex min-h-11 items-center gap-2 text-sm font-semibold text-brand'><ArrowLeft className='h-4 w-4'/> {selected && section ? section.label : title}</button>}
        <header className='flex items-start gap-3 rounded-2xl border border-line bg-panel p-4'>
            <div className='rounded-xl border border-line bg-page p-3 text-brand'>{DetailIcon ? <DetailIcon className='h-6 w-6'/> : <MainIcon className='h-6 w-6'/>}</div>
            <div className='min-w-0'><h1 className='text-xl font-bold'>{entry?.label || section?.label || title}</h1><p className='mt-1 text-sm text-soft'>{entry?.note || (finance ? 'Financial lifecycle of assets, from capitalization to derecognition.' : 'From asset strategy and acquisition through operation, valuation and final disposal.')}</p></div>
        </header>
        {selected ? <section className='rounded-2xl border border-line bg-panel p-4'>
            <h2 className='font-semibold'>{entry ? 'Planned workspace' : 'Workspace not available'}</h2>
            <p className='mt-2 text-sm text-soft'>{entry ? 'Navigation foundation only. Detailed forms, workflow, calculation and transaction logic are not enabled.' : 'Return to the lifecycle overview to select a permitted workspace.'}</p>
        </section> : !finance && !section ? <div className='grid gap-2 sm:grid-cols-2 xl:grid-cols-3'>
            {assetSections.map(group => <button type='button' key={group.path} onClick={() => navigate(base + '/' + group.path)} className='flex min-h-16 items-center gap-3 rounded-xl border border-line bg-panel p-3 text-left hover:border-brand'>
                <span className='shrink-0 rounded-lg border border-line bg-page p-2 text-brand'><group.Icon className='h-5 w-5'/></span>
                <span className='font-semibold text-ink'>{group.label}</span>
            </button>)}
        </div> : <>
            {finance && <p className='text-xs text-muted'>Foundation only. Existing operational screens remain available; new lifecycle areas are planned workspaces.</p>}
            {groups.map(group => <section key={group.title} className='space-y-2'>
                {finance && <h2 className='text-sm font-semibold text-soft'>{group.title}</h2>}
                <div className='grid gap-2 sm:grid-cols-2 xl:grid-cols-3'>{group.entries.map(item => <button type='button' key={item.key} onClick={() => open(item)} className='flex min-h-20 items-start gap-3 rounded-xl border border-line bg-panel p-3 text-left hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'>
                    <span className='shrink-0 rounded-lg border border-line bg-page p-2 text-brand'><item.Icon className='h-5 w-5'/></span>
                    <span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>{item.label}</span><span className='mt-1 block text-xs text-soft'>{item.note}</span><span className='mt-1 block text-xs text-muted'>{item.route ? 'Existing workspace' : 'Planned'}</span></span>
                </button>)}</div>
            </section>)}
        </>}
    </div>;
}
