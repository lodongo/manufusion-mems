import { useEffect } from 'react';
import SubmoduleHeader from '../components/SubmoduleHeader';
import { Archive, ArrowLeft, ArrowRightLeft, BookOpen, Boxes, Calculator, ChartLine, ClipboardCheck, ClipboardList, FileCheck, FileText, Gauge, Landmark, LayoutDashboard, PackageCheck, Receipt, Scale, Settings, ShieldCheck, Tag, TrendingDown, Wrench } from 'lucide-react';
import { navigate } from '../lib/route';
import { hasPerm } from '../types';

type Entry = { key: string; label: string; Icon: typeof Boxes; note: string; route?: string; permission?: string };
type Group = { title: string; entries: Entry[] };

export type AssetSubmodule = { path: string; key: string; label: string; Icon: typeof Boxes; note: string; permission: string; existing: boolean };

// Every Asset Management workspace is its own submodule in the side menu.
// Navigation only: the existing asset register remains the master record.
// No lifecycle state, financial journal, approval or valuation is created here.
const asset = (key: string, label: string, Icon: typeof Boxes, note: string, route?: string, permission = 'AST.view'): AssetSubmodule =>
    ({ path: route || 'asset_'+key, key, label, Icon, note, permission, existing: !!route });

export const ASSET_SUBMODULES: readonly AssetSubmodule[] = [
    asset('dashboard','Asset Lifecycle Dashboard',LayoutDashboard,'Portfolio and lifecycle visibility.'),
    asset('planning','Asset Strategy & Planning',ClipboardList,'Asset needs, investment planning and replacement strategy.'),
    asset('acquisition','Asset Acquisition & Projects',PackageCheck,'Acquisition, CAPEX projects and handover from Procurement.'),
    asset('commissioning','Installation & Commissioning',FileCheck,'Acceptance, commissioning and readiness for use.'),
    asset('register','Asset Register',Boxes,'Existing asset master, technical records and hierarchy.','assets'),
    asset('catalog','Asset Catalog',BookOpen,'Existing classification and asset reference data.','asset_dictionary'),
    asset('approvals','Awaiting Approval',ClipboardCheck,'Existing asset approval queue.','asset_approvals','AST.approve'),
    asset('custody','Asset Assignment & Custody',ShieldCheck,'Responsibility, location and custody of assets.'),
    asset('condition','Asset Condition Assessment',ClipboardCheck,'Condition, criticality, inspection and remaining life.'),
    asset('performance','Asset Performance & Reliability',Gauge,'Performance and maintenance interfaces; Maintenance Management owns work execution.'),
    asset('maintenance','Asset Care & Maintenance',Wrench,'Lifecycle interface to Maintenance Management, without duplicating work orders.'),
    asset('verification','Asset Verification & Audit',FileText,'Physical verification and asset register reconciliation.'),
    asset('transfers','Asset Transfers & Movements',ArrowRightLeft,'Internal relocation, custody and inter-entity transfer.'),
    asset('improvement','Asset Modification & Life Extension',Wrench,'Upgrades, refurbishment and changes to useful life.'),
    asset('valuation','Asset Valuation',Calculator,'Market value, selling costs and valuation evidence; financial assessment belongs to Finance.'),
    asset('impairment','Impairment Assessment',TrendingDown,'Identify impairment indicators and refer assessments to Finance.'),
    asset('revaluation','Asset Revaluation Review',ChartLine,'Valuation evidence and coordination with Finance.'),
    asset('held_for_sale','Assets Held for Sale',Tag,'Proposed classification and sale readiness, subject to Finance review.'),
    asset('decommissioning','Decommissioning',ShieldCheck,'Safe withdrawal, isolation and decommissioning planning.'),
    asset('disposal','Asset Disposal & Retirement',Archive,'Sale, scrap, retirement and closure; existing register disposal process remains unchanged.'),
    asset('history','Asset Lifecycle History',BookOpen,'Lifecycle events, records and audit history.'),
    asset('setup','Asset Management Setup',Settings,'Future policies, permissions and workflow configuration.'),
];

/** Any Asset Management submodule (planned workspace or existing register screen) the user may open. */
export function canOpenAssetSubmodule(path: string, permissions: string[]) {
    const item = ASSET_SUBMODULES.find(entry => entry.path === path);
    return !!item && hasPerm(permissions,item.permission);
}

/** Planned lifecycle workspaces rendered by this component (not the existing register screens). */
export function isAssetWorkspace(path: string) {
    return ASSET_SUBMODULES.some(entry => entry.path === path && !entry.existing);
}

export function canOpenExistingAssetRoute(path: string, permissions: string[]) {
    const item = ASSET_SUBMODULES.find(entry => entry.path === path && entry.existing);
    return !!item && hasPerm(permissions,item.permission);
}

// Retired grouping submodules. Old favourites and links are forwarded to the new submodule.
const RETIRED_GROUPS: Record<string, string[]> = {
    asset_lifecycle: ASSET_SUBMODULES.map(entry => entry.key),
    asset_plan_acquire: ['dashboard','planning','acquisition','commissioning'],
    asset_register_operate: ['register','catalog','approvals','custody','condition','performance','maintenance','verification','transfers','improvement'],
    asset_value_review: ['valuation','impairment','revaluation'],
    asset_retire_dispose: ['held_for_sale','decommissioning','disposal'],
    asset_governance: ['history','setup'],
};

export function isRetiredAssetPath(path: string) {
    return Object.prototype.hasOwnProperty.call(RETIRED_GROUPS,path);
}

/** Where an old grouped link should land; undefined when the user may open none of it. */
export function retiredAssetTarget(path: string, selected: string | undefined, permissions: string[]) {
    const keys = RETIRED_GROUPS[path];
    if (!keys) return undefined;
    const allowed = ASSET_SUBMODULES.filter(entry => keys.includes(entry.key) && hasPerm(permissions,entry.permission));
    return (allowed.find(entry => entry.key === selected) || allowed[0])?.path;
}

type Base = 'organization_home' | 'organization_admin';

function RetiredAssetRedirect({ path, selected, permissions, base }: { path: string; selected?: string; permissions: string[]; base: Base }) {
    const target = retiredAssetTarget(path,selected,permissions);
    useEffect(() => {
        if (target) window.location.replace('#'+base+'/'+target);
    },[base,target]);
    return target ? null : <p className='text-sm text-soft'>Workspace not available.</p>;
}

function AssetWorkspace({ path, permissions }: { path: string; permissions: string[] }) {
    const entry = ASSET_SUBMODULES.find(item => item.path === path && !item.existing);
    if (!entry || !hasPerm(permissions,entry.permission)) return <p className='text-sm text-soft'>Workspace not available.</p>;
    return <div className='space-y-3 text-ink'>
        <SubmoduleHeader title={entry.label} Icon={entry.Icon} items={[]} onSelect={() => undefined} contextKey={entry.path}/>
        <section className='space-y-2'>
            <p className='text-sm text-soft'>{entry.note}</p>
            <p className='text-xs text-muted'>Planned workspace. Detailed functionality is not yet enabled.</p>
        </section>
    </div>;
}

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
    mode: 'asset' | 'finance'; selected?: string; submodule?: string; permissions: string[]; base?: Base;
}) {
    if (mode === 'asset') return submodule && isRetiredAssetPath(submodule)
        ? <RetiredAssetRedirect path={submodule} selected={selected} permissions={permissions} base={base}/>
        : <AssetWorkspace path={submodule || ''} permissions={permissions}/>;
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
