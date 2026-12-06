import { Suspense, lazy, useEffect, useState } from 'react';
import { HeartPulse, BookOpen, Boxes, Briefcase, Calculator, ClipboardList, CircleUser, ClipboardCheck, CreditCard, Eye, GitBranch, History, Home, Layers, LayoutDashboard, Landmark, LogOut, Menu, Network, Package, PackageCheck, PackagePlus, Palette, Puzzle, ScrollText, Settings, ShieldCheck, Table2, Users, Workflow, Wrench, X } from 'lucide-react';
import UserChip from '../components/UserChip';
import SideNav, { type NavGroup, type NavItem } from '../components/SideNav';
import OrgBrandMark from '../components/OrgBrandMark';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { ROLE_LABELS, hasPerm, type Session } from '../types';
import { Alert } from '../components/ui';
import { Spinner, useLoad } from '../admin/kit';
import OrgOverview from './OrgOverview';
import SetupGuide, { type SetupProgress } from './SetupGuide';
import type { OrgContextData } from './types';

// Module screens load on demand so the first page opens quickly on mobile networks.
const AssetRegister = lazy(() => import('./AssetRegister'));
import AssetLifecycleFoundation, { ASSET_SUBMODULES, canOpenAssetSubmodule, isAssetWorkspace, isRetiredAssetPath } from './AssetLifecycleFoundation';
const MaterialWorkflow = lazy(() => import('./MaterialWorkflow'));
const TransactionGovernance = lazy(() => import('./TransactionGovernance'));
const TransactionBlueprints = lazy(() => import('./TransactionBlueprints'));
const WorkflowInbox = lazy(() => import('./WorkflowInbox'));
const ProcurementCatalog = lazy(() => import('./ProcurementCatalog'));
const WorkRequests = lazy(() => import('./WorkRequests'));
const WorkOrders = lazy(() => import('./WorkOrders'));
const MntHome = lazy(() => import('./MntHome'));
const MntPreventiveMaintenance = lazy(() => import('./MntPreventiveMaintenance'));
const MntDashboard = lazy(() => import('./MntDashboard'));
const MntWorkforce = lazy(() => import('./MntWorkforce'));
const MntWorkGroups = lazy(() => import('./MntWorkGroups'));
const MntSetup = lazy(() => import('./MntSetup'));
const MntWindows = lazy(() => import('./MntWindows'));
const MntBudgets = lazy(() => import('./MntBudgets'));
const SafConfiguration = lazy(() => import('./SafConfiguration'));
const SafetyRiskAssessments = lazy(() => import('./SafetyRiskAssessments'));
const LotoSetup = lazy(() => import('./LotoSetup'));
const OrgModules = lazy(() => import('./OrgModules'));
const OrgSubscription = lazy(() => import('./OrgSubscription'));
const StructurePage = lazy(() => import('./StructurePage'));
const CorporateGovernancePage = lazy(() => import('./CorporateGovernancePage'));
const CorporateFinancialControlsPage = lazy(() => import('./CorporateFinancialControlsPage'));
const PositionsPage = lazy(() => import('./PositionsPage'));
const OdChart = lazy(() => import('./OdChart'));
const OrgSettings = lazy(() => import('./OrgSettings'));
const MyActivity = lazy(() => import('./MyActivity'));
const OrgBranding = lazy(() => import('./OrgBranding'));
const ProfilePage = lazy(() => import('../admin/ProfilePage'));
const UserSetup = lazy(() => import('./UserSetup'));
const UserHealth = lazy(() => import('./UserHealth'));
const OrgUsers = lazy(() => import('./OrgUsers'));
const OrgRoles = lazy(() => import('./OrgRoles'));
const SecurityKnowledgeBase = lazy(() => import('./SecurityKnowledgeBase'));
const OrgAudit = lazy(() => import('./OrgAudit'));
const PlannedPage = lazy(() => import('./PlannedPage'));
const ProductionFoundation = lazy(() => import('./ProductionFoundation'));
const ProjectManagement = lazy(() => import('./prj/ProjectManagement'));

type MenuItem = NavItem & { perm?: string; module?: string };

const MENU: Array<{ title: string; items: MenuItem[] }> = [

    {
        title: 'Overview',
        items: [{ key: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard }],
    },
    {
        title: 'Organization design',
        items: [
            { key: 'structure', label: 'Design', Icon: Layers, perm: 'ADM.structure' },
            { key: 'corporate_governance', label: 'Corporate Office & Governance', Icon: Landmark, perm: 'ADM.structure' },
        ],
    },
    {
        title: 'Job roles (ROL_)',
        items: [
            { key: 'positions', label: 'Design', Icon: Briefcase, perm: 'ADM.structure' },
        ],
    },
    {
        title: 'Asset Management (AST)',
        items: ASSET_SUBMODULES.map(({path,label,Icon,permission}) => ({
            key:path,label,Icon,perm:permission,module:'AST',
        })),
    },
    {
        title: 'Project Management (PRJ)',
        items: [
            { key: 'prj_dashboard', label: 'Portfolio dashboard', Icon: LayoutDashboard, perm: 'PRJ.view', module: 'PRJ' },
            { key: 'prj_projects', label: 'Projects', Icon: ClipboardList, perm: 'PRJ.view', module: 'PRJ' },
            { key: 'prj_performance', label: 'Performance', Icon: LayoutDashboard, perm: 'PRJ.performance.view', module: 'PRJ' },
            { key: 'prj_setup', label: 'Setup', Icon: Settings, perm: 'PRJ.setup', module: 'PRJ' },
        ],
    },
    {
        title: 'Safety (SAF)',
        items: [{key:'saf_risk_assessments',label:'Risk Assessments',Icon:ShieldCheck,perm:'SAF.view',module:'SAF'},{ key: 'saf_configuration', label: 'Risk matrix configuration', Icon: ShieldCheck, perm: 'SAF.', module: 'SAF' }, {key:'saf_loto',label:'LOTO',Icon:ShieldCheck,perm:'SAF.',module:'SAF'}],
    },
    {
        title: 'Maintenance (MNT)',
        items: [
            { key: 'mnt_dashboard', label: 'Dashboard', Icon: LayoutDashboard, perm: 'MNT.view', module: 'MNT' },
            { key: 'mnt_workforce', label: 'Artisan capacity & time', Icon: ClipboardList, perm: 'MNT.view', module: 'MNT' },
            { key: 'mnt', label: 'Maintenance workspace', Icon: Wrench, perm: 'MNT.', module: 'MNT' },
            { key: 'work_requests', label: 'Work requests', Icon: Wrench, perm: 'MNT.', module: 'MNT' },
            { key: 'work_orders', label: 'Work orders', Icon: ClipboardList, perm: 'MNT.', module: 'MNT' },
            { key: 'mnt_preventive_maintenance', label: 'Preventive Maintenance Schedules', Icon: ClipboardCheck, perm: 'MNT.view', module: 'MNT' },
            { key: 'maintenance_windows', label: 'Maintenance windows', Icon: ClipboardList, perm: 'MNT.', module: 'MNT' },
            { key: 'mnt_work_groups', label: 'Work Groups', Icon: Briefcase, perm: 'ADM.workflows', module: 'MNT' },
            { key: 'mnt_setup', label: 'Setup', Icon: Settings, perm: 'ADM.workflows', module: 'MNT' },
            { key: 'mnt_budgets', label: 'Budgets & cost approvals', Icon: ClipboardList, perm: 'MNT.', module: 'MNT' },
        ],
    },
    {
        title: 'Manufacturing (MFG)',
        items: [{key:'mfg_foundation',label:'Master Data & Manufacturing Setup',Icon:Boxes,perm:'MFG.view',module:'MFG'}],
    },
    {
        title: 'Production Planning (PLN)',
        items: [{key:'pln_foundation',label:'Production Planning & MRP',Icon:ClipboardList,perm:'PLN.view',module:'PLN'}],
    },
    {
        title: 'Procurement (PRC)',
        items: [
            { key: 'material_catalog', label: 'Material catalog', Icon: Package, perm: 'PRC.view', module: 'PRC' },
            { key: 'service_catalog', label: 'Service catalog', Icon: Wrench, perm: 'PRC.view', module: 'PRC' },
        ],
    },
    {
        title: 'Finance (FIN)',
        items: [
            { key: 'gl_accounts', label: 'GL account master', Icon: Calculator, perm: 'FIN.view', module: 'FIN' },
            { key: 'corporate_finance', label: 'Corporate budgets & allocation', Icon: Landmark, perm: 'FIN.', module: 'FIN' },
        ],
    },
    {
        title: 'People and access',
        items: [
            { key: 'users', label: 'Users', Icon: Users, perm: 'ADM.users' },
            { key: 'roles', label: 'Security roles', Icon: ShieldCheck, perm: 'ADM.roles' },
            { key: 'security_docs', label: 'Documentation', Icon: BookOpen },
        ],
    },
    {
        title: 'Modules and subscription',
        items: [
            { key: 'modules', label: 'All modules', Icon: Puzzle, perm: 'ADM.modules' },
            { key: 'modules_available', label: 'Not adopted', Icon: PackagePlus, perm: 'ADM.modules' },
            { key: 'modules_adopted', label: 'Adopted', Icon: PackageCheck, perm: 'ADM.modules' },
            { key: 'subscription', label: 'Subscription', Icon: CreditCard, perm: 'ADM.billing' },
        ],
    },
    {
        title: 'Governance',
        items: [
            { key: 'delegations', label: 'Delegation', Icon: Network, perm: 'ADM.delegations' },
            { key: 'transaction_governance', label: 'Transaction governance', Icon: ShieldCheck, perm: 'ADM.workflows' },
            { key: 'transaction_catalogue', label: 'Transaction access', Icon: Table2, perm: 'ADM.roles' },
            { key: 'workflows', label: 'Workflow configuration', Icon: GitBranch, perm: 'ADM.workflows' },
            { key: 'authority', label: 'Chart of authority', Icon: Table2, perm: 'ADM.authority' },
            { key: 'audit', label: 'Audit trail', Icon: ScrollText, perm: 'ADM.audit' },
        ],
    },
    {
        title: 'Setup',
        items: [
            { key: 'branding', label: 'Branding', Icon: Palette, perm: 'ADM.settings' },
            { key: 'settings', label: 'Settings', Icon: Settings, perm: 'ADM.settings' },
        ],
    },
    {
        title: 'Me',
        items: [
            { key: 'profile', label: 'My details', Icon: CircleUser },
            { key: 'my_setup', label: 'My setup', Icon: Settings },
            { key: 'my_tables', label: 'My Tables', Icon: Table2 },
            { key: 'keep_alive', label: '↳ Keep Alive', Icon: HeartPulse },
            { key: 'activity', label: 'My activity', Icon: History },
        ],
    },
];

const TITLES: Record<string, string> = {
    dashboard: 'Organization dashboard',
    my_setup: 'My setup',
    my_tables: 'My Tables',
    keep_alive: 'Keep Alive',
    structure: 'Organization design',
    corporate_governance: 'Corporate Office & Governance',
    structure_view: 'Organization structure',
    positions: 'Job roles',
    positions_view: 'Job role structure',
    roles: 'Security roles',
    hr_education_config: 'Education and benefits have moved',
    transaction_governance: 'Transaction governance',
    transaction_catalogue: 'Transaction access',
    modules: 'All modules',
    modules_available: 'Modules not adopted',
    modules_adopted: 'Adopted modules',
    assets: 'Asset register',
    asset_approvals: 'Assets awaiting approval',
    asset_dictionary: 'Asset catalog',
    material_catalog: 'Material catalog',
    service_catalog: 'Service catalog',
    gl_accounts: 'GL account master',
    mnt_dashboard: 'Maintenance Dashboard',
    mnt_preventive_maintenance: 'Preventive Maintenance Schedules',
    mfg_foundation: 'Manufacturing Masters',
    pln_foundation: 'Production Planning & MRP',
    mnt_workforce: 'Artisan capacity & time',
    mnt_setup: 'Maintenance Setup',
    work_requests: 'Work requests',
    work_orders: 'Work orders',
};

function RedirectMyTables() {
    useEffect(() => { navigate('organization_home/my_tables'); }, []);
    return <Spinner />;
}

export default function OrgShell({ session, route, onSignOut, onSessionChange }: { session: Session; route: string; onSignOut: () => void; onSessionChange: (s: Session) => void }) {
    const { data, error, loading } = useLoad(() => callBackend<OrgContextData>('/api/org/context'));
    const setup = useLoad(() => callBackend<SetupProgress>('/api/org/setup/progress'), [session.organization?.id]);
    const [open, setOpen] = useState(false);
    const parts = route.split('/');
    const section = parts[0] === 'organization_admin' ? (parts[1] ?? '') : '';
    const id = parts[2];

    useEffect(() => {
        setOpen(false);
        window.scrollTo(0, 0);
    }, [route]);
    const lastKey = 'mems.lastDesign.' + (session.organization?.id || 'unknown') + '.' + session.user.uid;
    useEffect(() => {
        const selected = route.startsWith('organization_admin/') ? route.slice('organization_admin/'.length) : '';
        if (selected.startsWith('structure') || selected.startsWith('positions')) {
            try { localStorage.setItem(lastKey, route); } catch { /* navigation still works */ }
        }
    }, [route, lastKey]);
    useEffect(() => {
        if (section || setup.loading || !setup.data) return;
        let last = '';
        try { last = localStorage.getItem(lastKey) ?? ''; } catch { /* optional */ }
        navigate(last.startsWith('organization_admin/structure') || last.startsWith('organization_admin/positions') ? last : setup.data.nextRoute);
    }, [section, setup.loading, setup.data, lastKey]);


    if (loading && !data) return <Spinner />;
    if (error || !data) return <div className='p-6'><Alert tone='error'>{error || 'Could not load your organization.'}</Alert></div>;

    const enabledCodes = new Set(data.modules.map((m) => m.code));
    const basicsOnly = setup.data?.ready === false;
    const allowedSetup = new Set(['structure', 'positions', 'profile', 'my_setup', 'keep_alive', 'activity', 'security_docs']);
    const groups: NavGroup[] = MENU.map((g) => ({ title: g.title, items: g.items.filter((m) => (!basicsOnly || allowedSetup.has(m.key)) && (m.module === 'AST' ? canOpenAssetSubmodule(m.key,data.permissions) : (!m.perm || (m.perm.endsWith('.') ? data.permissions.some((p) => p === '*' || p.startsWith(m.perm as string)) : hasPerm(data.permissions, m.perm)))) && (!m.module || enabledCodes.has(m.module))) }));
    const items = groups.flatMap((g) => g.items);
    const retiredAssetAccess = !basicsOnly && enabledCodes.has('AST') && isRetiredAssetPath(section);
    const active = items.some((m) => m.key === section) || retiredAssetAccess ? section : '';
    const canDesign = hasPerm(data.permissions, 'ADM.structure');

    let content;
    switch (active) {
        case 'dashboard':
            content = <OrgOverview ctx={data} hasBranding={!!session.organization?.branding?.preset && !!session.organization?.branding?.displayName} />;
            break;
        case 'users':
            content = <OrgUsers id={id} myUid={session.user.uid} myRole={data.role} canRoles={hasPerm(data.permissions, 'ADM.roles')} />;
            break;
        case 'modules':
            content = <OrgModules key='all' view='all' />;
            break;
        case 'modules_available':
            content = <OrgModules key='available' view='available' />;
            break;
        case 'modules_adopted':
            content = <OrgModules key='adopted' view='adopted' />;
            break;
        case 'subscription':
            content = <OrgSubscription />;
            break;
        case 'assets':
            content = <AssetRegister view='register' id={id} tab={parts[3]} />;
            break;
        case 'asset_approvals':
            content = <AssetRegister view='approvals' id={id} />;
            break;
        case 'asset_dictionary':
            content = <AssetRegister view='dictionary' />;
            break;
        case 'mfg_foundation':
            content = <ProductionFoundation module='MFG' permissions={data.permissions} />;
            break;
        case 'pln_foundation':
            content = <ProductionFoundation module='PLN' permissions={data.permissions} />;
            break;
        case 'prj_dashboard':
        case 'prj_projects':
        case 'prj_performance':
        case 'prj_setup':
            content = <ProjectManagement submodule={active} selected={id} />;
            break;
        case 'material_catalog':
            content = <ProcurementCatalog key='materials' kind='materials' />;
            break;
        case 'service_catalog':
            content = <ProcurementCatalog key='services' kind='services' />;
            break;
        case 'gl_accounts':
            content = <ProcurementCatalog key='gl_accounts' kind='gl_accounts' />;
            break;
        case 'saf_loto':
            content = <LotoSetup />;
            break;
        case 'saf_risk_assessments':
            content = <SafetyRiskAssessments nodeId={id} routeBase='organization_admin/saf_risk_assessments' />;
            break;
        case 'saf_configuration':
            content = <SafConfiguration />;
            break;
        case 'mnt_setup':
            content = <MntSetup />;
            break;
        case 'mnt_work_groups':
            content = <MntWorkGroups />;
            break;
        case 'mnt_preventive_maintenance':
            content = <MntPreventiveMaintenance />;
            break;
        case 'maintenance_windows':
            content = <MntWindows key={id||'list'} initialWindowId={id}/>;
            break;
        case 'mnt_budgets':
            content = <MntBudgets />;
            break;
        case 'mnt_workforce':
            content = <MntWorkforce />;
            break;
        case 'mnt_dashboard':
            content = <MntDashboard sessionKey={(session.organization?.id||'unknown')+'.'+session.user.uid} />;
            break;
        case 'mnt':
            content = <MntHome />;
            break;
        case 'work_requests':
            content = <WorkRequests id={id} sub={parts[3]} />;
            break;
        case 'work_orders':
            content = <WorkOrders id={id} sub={parts[3]} />;
            break;
        case 'positions':
            content = <PositionsPage canEdit={canDesign} code={id} />;
            break;
        case 'positions_view':
            content = <OdChart show='roles' />;
            break;
        case 'roles':
            content = <OrgRoles id={id} />;
            break;
        case 'security_docs':
            content = <SecurityKnowledgeBase canInspect={hasPerm(data.permissions, 'ADM.roles')} />;
            break;

        case 'transaction_catalogue':
            content = <TransactionBlueprints />;
            break;
        case 'transaction_governance':
            content = <TransactionGovernance canRoles={hasPerm(data.permissions, 'ADM.roles')} canWorkflow={hasPerm(data.permissions, 'ADM.workflows')} />;
            break;
        case 'workflows':
            content = <MaterialWorkflow />;
            break;
        case 'delegations':
        case 'authority':
            content = <PlannedPage kind={active} />;
            break;
        case 'audit':
            content = <OrgAudit />;
            break;
        case 'corporate_governance':
            content = <CorporateGovernancePage canEdit={canDesign}/>;
            break;
        case 'corporate_finance':
            content = <CorporateFinancialControlsPage canEdit={hasPerm(data.permissions,'FIN.setup.manage') || hasPerm(data.permissions,'FIN.cc.manage')} canConfigurePilot={hasPerm(data.permissions,'FIN.setup.manage')}/>;
            break;
        case 'structure':
            content = <StructurePage nodeId={id} sub={parts[3]} canEdit={canDesign} />;
            break;
        case 'structure_view':
            content = <OdChart show='structure' />;
            break;
        case 'hr_education_config':
            // Old bookmarks: the settings now live under HR for the people who maintain them.
            content = (
                <div className='space-y-3 rounded-2xl border border-line bg-panel p-4'>
                    <h2 className='font-semibold text-ink'>Education and benefits have moved</h2>
                    <p className='text-sm text-muted'>They are now in the HR module, under Education and Benefits, for the people who maintain them.</p>
                    <div className='flex flex-wrap gap-2'>
                        <button type='button' className='min-h-11 rounded-xl border border-line px-4 text-sm font-semibold text-brand' onClick={() => navigate('organization_home/hr/HR18')}>Open Education</button>
                        <button type='button' className='min-h-11 rounded-xl border border-line px-4 text-sm font-semibold text-brand' onClick={() => navigate('organization_home/hr/HR19')}>Open Benefits</button>
                    </div>
                </div>
            );
            break;
        case 'settings':
            content = <OrgSettings />;
            break;
        case 'activity':
            content = <MyActivity />;
            break;
        case 'branding':
            content = <OrgBranding onSaved={(branding) => session.organization && onSessionChange({ ...session, organization: { ...session.organization, branding } })} onInterfaceSaved={interfaceDefaults=>session.organization&&onSessionChange({...session,organization:{...session.organization,interfaceDefaults}})}/>;
            break;
        case 'profile':
            content = <ProfilePage session={session} onUpdated={onSessionChange} />;
            break;
        case 'my_setup':
            content = <UserSetup session={session} onUpdated={onSessionChange} />;
            break;
        case 'my_tables':
            content = <RedirectMyTables />;
            break;
        case 'keep_alive':
            content = <UserHealth uid={session.user.uid} />;
            break;
        default:
            content = <OrgOverview ctx={data} hasBranding={!!session.organization?.branding?.preset && !!session.organization?.branding?.displayName} />;
    }
    if (isAssetWorkspace(active) || (retiredAssetAccess && active === section)) {
        content = <AssetLifecycleFoundation mode='asset' submodule={active} selected={id} permissions={data.permissions} base='organization_admin' />;
    }

    if (basicsOnly && section && !allowedSetup.has(section)) {
        content = <SetupGuide progress={setup.data!} />;
    }
    const go = (key: string) => navigate(key ? `organization_admin/${key}` : 'organization_admin');

    const nav = (
        <nav className='flex h-full flex-col'>
            <div className='space-y-3 border-b border-slate-800 px-4 pb-4 pt-5'>
                <OrgBrandMark branding={session.organization?.branding} fallbackName={data.organization.name} />
                <UserChip session={session} roleLabel={data.roleName || ROLE_LABELS[data.role]} onClick={() => go('profile')} />
            </div>
            <SideNav groups={groups} active={active} onSelect={go} />
            <div className='space-y-0.5 border-t border-slate-800 p-2'>
                <button onClick={() => navigate('organization_home')} className='flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-slate-300 active:bg-slate-800'>
                    <Home className='h-[18px] w-[18px]' />
                    Organization home
                </button>
                <button onClick={onSignOut} className='flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-slate-300 active:bg-slate-800'>
                    <LogOut className='h-[18px] w-[18px]' />
                    Log out
                </button>
            </div>
        </nav>
    );

    const current = items.find((m) => m.key === active) ?? items[0];
    const headerTitle = TITLES[active] ?? current?.label;

    return (
        <div className='mems-shell-org min-h-dvh bg-slate-950'>
            <aside className='fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-800 bg-slate-900 lg:block'>{nav}</aside>
            {open && (
                <div className='fixed inset-0 z-40 lg:hidden'>
                    <button aria-label='Close menu' className='absolute inset-0 bg-black/60' onClick={() => setOpen(false)} />
                    <aside className='absolute inset-y-0 left-0 w-72 max-w-[85%] border-r border-slate-800 bg-slate-900'>
                        <button aria-label='Close menu' onClick={() => setOpen(false)} className='absolute right-3 top-4 z-10 flex h-11 w-11 items-center justify-center text-slate-400'>
                            <X className='h-5 w-5' />
                        </button>
                        {nav}
                    </aside>
                </div>
            )}
            <div className='lg:pl-64'>
                <header className='sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-800 bg-slate-950/95 px-4 backdrop-blur lg:hidden'>
                    <button aria-label='Open menu' onClick={() => setOpen(true)} className='flex h-11 w-11 items-center justify-center rounded-lg text-slate-200'>
                        <Menu className='h-6 w-6' />
                    </button>
                    <span className='min-w-0 flex-1 truncate font-semibold text-white'>{headerTitle}</span>
                    <UserChip session={session} compact onClick={() => go('profile')} />
                </header>
                <main className='w-full min-w-0 max-w-none px-4 py-6 lg:px-6 xl:px-8 lg:py-8'>

                    <Suspense fallback={<Spinner />}>{content}</Suspense>
                </main>
            </div>
        </div>
    );
}

