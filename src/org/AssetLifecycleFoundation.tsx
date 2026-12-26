import { useEffect } from 'react';
import SubmoduleHeader from '../components/SubmoduleHeader';
import AssetLifecycleDashboard from './AssetLifecycleDashboard';
import AssetLifecycleSetup from './AssetLifecycleSetup';
import AssetStrategyPlanning from './astPlanning/AssetStrategyPlanning';
import PlannedAssets from './PlannedAssets';
import AssetVerification from './assetControl/Verification';
import AssetTransfers from './assetControl/Transfers';
import AssetsHeldForSale from './assetControl/HeldForSale';
import { Archive, ArrowLeft, ArrowRightLeft, BookOpen, Boxes, Calculator, ChartLine, ClipboardCheck, ClipboardList, FileCheck, FileText, Gauge, Landmark, LayoutDashboard, PackageCheck, Receipt, Scale, Settings, ShieldCheck, Tag, TrendingDown, Wrench } from 'lucide-react';
import { navigate } from '../lib/route';
import { hasPerm } from '../types';

type Entry = { key: string; label: string; Icon: typeof Boxes; note: string; route?: string; permission?: string };
type Group = { title: string; entries: Entry[] };

export { ASSET_SUBMODULES, canOpenAssetSubmodule, canOpenExistingAssetRoute, isAssetWorkspace, isRetiredAssetPath, retiredAssetTarget, type AssetSubmodule } from './assetSubmodules';
import { ASSET_SUBMODULES, isRetiredAssetPath, retiredAssetTarget } from './assetSubmodules';

type Base = 'organization_home' | 'organization_admin';

function RetiredAssetRedirect({ path, selected, permissions, base }: { path: string; selected?: string; permissions: string[]; base: Base }) {
    const target = retiredAssetTarget(path,selected,permissions);
    useEffect(() => {
        if (target) window.location.replace('#'+base+'/'+target);
    },[base,target]);
    return target ? null : <p className='text-sm text-soft'>Workspace not available.</p>;
}

function AssetWorkspace({ path, permissions, base, selected }: { path: string; permissions: string[]; base: Base; selected?: string }) {
    const entry = ASSET_SUBMODULES.find(item => item.path === path && !item.existing);
    if (!entry || !hasPerm(permissions,entry.permission)) return <p className='text-sm text-soft'>Workspace not available.</p>;
    if (entry.key === 'dashboard') return <AssetLifecycleDashboard base={base}/>;
    if (entry.key === 'setup') return <AssetLifecycleSetup/>;
    if (entry.key === 'planning') return <AssetStrategyPlanning base={base}/>;
    if (entry.key === 'planned') return <PlannedAssets selected={selected}/>;
    if (entry.key === 'verification') return <AssetVerification base={base} selected={selected}/>;
    if (entry.key === 'transfers') return <AssetTransfers base={base} selected={selected}/>;
    if (entry.key === 'held_for_sale') return <AssetsHeldForSale base={base}/>;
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
        : <AssetWorkspace path={submodule || ''} permissions={permissions} base={base} selected={selected}/>;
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
