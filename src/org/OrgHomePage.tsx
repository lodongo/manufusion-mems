import RecordTrailButton from '../components/RecordTrail';
import AssetsReceived from './AssetsReceived';
import StockTransfers from './StockTransfers';
import ProductionOrders from './ProductionOrders';
import SetupAssistant from './SetupAssistant';
import { NavigationIcon, moduleVisual, submoduleVisual } from '../components/NavigationIcon';
import SubmoduleHeader from '../components/SubmoduleHeader';
import { Suspense, lazy, useEffect, useState, type ReactNode } from 'react';
import {
    Activity, ArrowLeft, BookOpen, Boxes, Calculator, ChevronDown, ChevronRight,
    CircleUser, ClipboardCheck, ClipboardList, Home, Layers, LogOut, Menu,
    Package, Search, Settings, ShieldCheck, Wrench, X, Star, Clock3, HeartPulse, Table2, Mail, Landmark,
    UsersRound, Network, CalendarDays, Target,
} from 'lucide-react';
import { callBackend } from '../lib/backend';
import { navigate } from '../lib/route';
import { PLN_SUBMODULES, plnPhaseOfPath } from './plnSubmodules';
import { PRJ_SUBMODULES, isPrjPath } from './prj/submodules';
import { hasPerm, type Session } from '../types';
import { firebaseAuth } from '../firebase';
import { Alert } from '../components/ui';
import { Card, Empty, Spinner, useLoad } from '../admin/kit';
import OrgBrandMark from '../components/OrgBrandMark';
import UserChip from '../components/UserChip';
import OrgUserHome from './OrgUserHome';
import { FinEntityMenu, NotBuilt, OPEN_MENU_EVENT } from './finKit';
import type { OrgContextData } from './types';

// Module screens load on demand so the first page opens quickly on mobile networks.
const RoleCatalog = lazy(() => import('./RoleCatalog'));
const ProfilePage = lazy(() => import('../admin/ProfilePage'));
const UserSetup = lazy(() => import('./UserSetup'));
const UserHealth = lazy(() => import('./UserHealth'));
const MyTables = lazy(() => import('./MyTables'));
const QuickWorkspace = lazy(() => import('./QuickWorkspace'));
const MyActivity = lazy(() => import('./MyActivity'));
const WorkRequests = lazy(() => import('./WorkRequests'));
const WorkOrders = lazy(() => import('./WorkOrders'));
const MntHome = lazy(() => import('./MntHome'));
const MntCategoryWorkspace=lazy(()=>import('./MntCategoryWorkspace'));
const MntPreventiveMaintenance = lazy(() => import('./MntPreventiveMaintenance'));
const MntDashboard = lazy(() => import('./MntDashboard'));
const MntWorkforce = lazy(() => import('./MntWorkforce'));
const MntSetup = lazy(() => import('./MntSetup'));
const MntPmSetup = lazy(() => import('./MntPreventiveMaintenance').then(m=>({default:m.MntPmSetup})));
const MntWindows = lazy(() => import('./MntWindows'));
const MntMaterialCandidates = lazy(() => import('./MntMaterialCandidates'));
const MntWorkflowSettings = lazy(() => import('./MntWorkflowSettings'));
const MntWorkGroups = lazy(() => import('./MntWorkGroups'));
const MntBudgets = lazy(() => import('./MntBudgets'));
const MntTaskValidation = lazy(() => import('./MntTaskValidation'));
const SafConfiguration = lazy(() => import('./SafConfiguration'));
const SafetyRiskAssessments = lazy(() => import('./SafetyRiskAssessments'));
const HaccpMaturityAssessment = lazy(() => import('./HaccpMaturityAssessment'));
const OrganizationMaturity = lazy(() => import('./OrganizationMaturity'));
const LotoSetup = lazy(() => import('./LotoSetup'));
const SafAdoption = lazy(() => import('./SafSetup').then(m=>({default:m.SafAdoption})));
const SafPermits = lazy(() => import('./SafSetup').then(m=>({default:m.SafPermits})));
const AssetRegister = lazy(() => import('./AssetRegister'));
import AssetLifecycleFoundation, { ASSET_SUBMODULES, canOpenExistingAssetRoute, isAssetWorkspace, isRetiredAssetPath } from './AssetLifecycleFoundation';
const ProcurementCatalog = lazy(() => import('./ProcurementCatalog'));
const MaterialsMaster = lazy(() => import('./MaterialsMaster'));
const InventoryOnHand = lazy(() => import('./InventoryOnHand'));
const InventoryDashboard = lazy(() => import('./InventoryDashboard'));
const InventoryOperations = lazy(() => import('./InventoryOperations'));
const StockTake = lazy(() => import('./StockTake'));
const InventorySetup = lazy(() => import('./CriticalityAnalysis'));
const WorkflowInbox = lazy(() => import('./WorkflowInbox'));
const MyAccess = lazy(() => import('./MyAccess'));
const HrShell = lazy(() => import('./HrShell'));
const HrAddEmployee = lazy(() => import('./HrEmployeeAdmin'));
const HrEmployeePortal = lazy(() => import('./HrEmployeePortal'));
const HrPerformance = lazy(() => import('./HrPerformance'));
const HrReportees = lazy(() => import('./HrReportees'));
const HrAccessRules = lazy(() => import('./HrAccessRules'));
const OrgMail = lazy(() => import('./OrgMail'));
const PurchaseRequirements = lazy(() => import('./PurchaseRequirements'));
const ProcurementSetup = lazy(() => import('./ProcurementSetup'));
const PurchaseOrders = lazy(() => import('./PurchaseOrders'));
const PurchaseAgreements = lazy(() => import('./PurchaseAgreements'));
const ServiceTerms = lazy(() => import('./ServiceTerms'));
const ServiceJobs = lazy(() => import('./ServiceJobs'));
const SupplierPerformance = lazy(() => import('./SupplierPerformance'));
const SupplierEvaluation = lazy(() => import('./SupplierEvaluation'));
const ProcurementDashboard = lazy(() => import('./ProcurementDashboard'));
const Journals = lazy(() => import('./Journals'));
const FinGl = lazy(() => import('./FinGl'));
const FinTransactionWorkspace = lazy(() => import('./FinTransactionWorkspace'));
const FinCostCenters = lazy(() => import('./FinCostCenters'));
const BudgetWorkspace = lazy(() => import('./BudgetWorkspace'));
const FinJournal = lazy(() => import('./FinJournal'));
const FinCalendar = lazy(() => import('./FinCalendar'));
const FinTaxes = lazy(() => import('./FinTaxes'));
const FinFunding = lazy(() => import('./FinFunding'));
const FinSetup = lazy(() => import('./FinSetup'));
const FinApprovals = lazy(() => import('./FinApprovals'));
const GoodsIssue = lazy(() => import('./GoodsIssue'));
const AccountsPayable = lazy(() => import('./AccountsPayable'));
const InventoryPendingPos = lazy(() => import('./InventoryPendingPos'));
const InventoryRequirements = lazy(() => import('./InventoryRequirements'));
const ReplenishmentRequests = lazy(() => import('./ReplenishmentRequests'));
const Vendors = lazy(() => import('./Vendors'));
const Quotations = lazy(() => import('./Quotations'));
const BuyerGroups = lazy(() => import('./BuyerGroups'));
const WarehouseOverview = lazy(() => import('./WarehouseOverview'));
const DocumentRegistryPage = lazy(() => import('./DocumentRegistryPage'));
const MyDocSignatures = lazy(() => import('./MyDocSignatures'));
const ProductionFoundation = lazy(() => import('./ProductionFoundation'));
const Purchases = lazy(() => import('./Purchases'));
const PurchaseControls = lazy(() => import('./PurchaseControls'));
const ApprovalDelegates = lazy(() => import('./ApprovalDelegates'));
const ControlCenter = lazy(() => import('./ControlCenter'));
const SignedCopies = lazy(() => import('./SignedCopy'));
const SupplierScreening = lazy(() => import('./SupplierScreening'));
const SupplierConduct = lazy(() => import('./SupplierConduct'));
const Tenders = lazy(() => import('./Tenders'));
const ProcurementCompliance = lazy(() => import('./ProcurementCompliance'));
const ProjectManagement = lazy(() => import('./prj/ProjectManagement'));

type Module = OrgContextData['modules'][number];
type LinkItem = { label: string; path: string; permission?: string; anyPermission?: string[]; prefix?: string; everyone?: boolean; hint?: string; Icon?: typeof Boxes };
type ModuleMenu = { module: Module; links: LinkItem[]; capabilities: LinkItem[] };

const ROUTE = 'organization_home';
const toHome = (path = '') => navigate(path ? `${ROUTE}/${path}` : ROUTE);

const MODULE_LINKS: Record<string, LinkItem[]> = {
    MAT: [{label:'Maturity programs',path:'maturity',permission:'MAT.view',Icon:ClipboardCheck,hint:'Assess site maturity and follow improvement actions'},{label:'Assessment calendar',path:'maturity/calendar',permission:'MAT.view',Icon:CalendarDays},{label:'Maturity KPIs',path:'maturity/kpis',permission:'MAT.view',Icon:Target},{label:'Cost centers',path:'maturity/setup',anyPermission:['MAT.configure','MAT.appoint'],Icon:Settings},{label:'People',path:'maturity/people',anyPermission:['MAT.configure','MAT.appoint'],Icon:UsersRound},{label:'My maturity',path:'maturity/my',permission:'MAT.view',Icon:ClipboardCheck},{label:'Activity',path:'maturity/activity',permission:'MAT.view',Icon:Network},{label:'Hierarchy',path:'maturity/hierarchy',permission:'MAT.view',Icon:Network},{label:'Documentation',path:'maturity/documentation',permission:'MAT.view',Icon:BookOpen}],
    MFG: [{label:'Materials, BOMs & routings',path:'mfg_foundation',permission:'MFG.view'}],
    PLN: PLN_SUBMODULES.map((s) => ({ label: s.label, path: s.path, anyPermission: s.anyPermission, hint: s.hint })).concat({ label: 'Production orders', path: 'production_orders', anyPermission: ['PLN.orders.view'], hint: 'From the recipe to finished stock, with its cost' }),
    HRM: [
        { label: 'My HR Portal', path: 'hr/HR01', permission: 'HRM.shell.view' },
        { label: 'Employee Records & Administration', path: 'hr/HR02', permission: 'HRM.shell.view' },
        { label: 'HR Policies & Procedures', path: 'hr/HR03', permission: 'HRM.shell.view' },
        { label: 'Organization Structure & Design', path: 'hr/HR04', permission: 'HRM.shell.view' },
        { label: 'Job Roles & Position Profiles', path: 'hr/HR05', permission: 'HRM.shell.view' },
        { label: 'Employment Types & Categories', path: 'hr/HR06', permission: 'HRM.shell.view' },
        { label: 'Job Grades', path: 'hr/HR07', permission: 'HRM.shell.view' },
        { label: 'Workforce Establishment, Deployment & Vacancies', path: 'hr/HR08', permission: 'HRM.shell.view' },
        { label: 'Recruitment, Onboarding & Confirmation', path: 'hr/HR09', permission: 'HRM.shell.view' },
        { label: 'Leave & Absence Management', path: 'hr/HR10', permission: 'HRM.shell.view' },
        { label: 'Compensation, Benefits & Payroll Interface', path: 'hr/HR11', permission: 'HRM.shell.view' },
        { label: 'Performance Management', path: 'hr/HR12', permission: 'HRM.shell.view', hint: 'Capability scores, KPIs and reviews' },
        { label: 'Learning, Skills & Career Development', path: 'hr/HR13', permission: 'HRM.shell.view' },
        { label: 'Privacy & Access Rules', path: 'hr/HR17', prefix: 'HRM.rules.' },
        { label: 'Universal roles', path: 'hr/HR21', permission: 'HRM.shell.view' },
        { label: 'Education', path: 'hr/HR18', permission: 'HRM.education.manage' },
        { label: 'Benefits', path: 'hr/HR19', permission: 'HRM.benefits.manage' },
        { label: 'Payroll', path: 'hr/HR20', permission: 'HRM.payroll.view' },
        { label: 'Employee Relations & Disciplinary Management', path: 'hr/HR14', permission: 'HRM.shell.view' },
        { label: 'Employee Engagement & Feedback', path: 'hr/HR15', permission: 'HRM.shell.view' },
        { label: 'Employee Movements, Separation & Offboarding', path: 'hr/HR16', permission: 'HRM.shell.view' },
    ],
    DOC: [
        {label:'Documents',path:'doc_register',permission:'ADM.document_registry'},
        {label:'My document signatures',path:'doc_my_signatures',everyone:true},
        {label:'Engineering & equipment library',path:'doc_engineering',permission:'ADM.document_registry'},
        {label:'SHEQ SDS / MSDS',path:'doc_sds',permission:'ADM.document_registry'},
        {label:'Digital RCA & investigations',path:'doc_rca',permission:'ADM.document_registry'},
        {label:'Document review & approvals',path:'doc_review',permission:'ADM.document_review'},
        {label:'Knowledge & troubleshooting',path:'doc_knowledge',permission:'ADM.document_registry'},
        {label:'Digital forms & records',path:'doc_forms',permission:'ADM.document_registry'},
        {label:'Document settings',path:'doc_config',permission:'ADM.document_config'},
    ],
    QLT: [{label:'HACCP & Food Safety Maturity Assessment',path:'quality_haccp_maturity',permission:'QLT.haccp.view',Icon:ClipboardCheck,hint:'Configure assessment cycles, assess criteria, review and track maturity trends'}],
    SAF: [{label:'Risk Assessments',path:'saf_risk_assessments',permission:'SAF.view'},{label:'Safety metadata adoption',path:'saf_adoption',prefix:'SAF.'},{label:'Permits',path:'saf_permits',prefix:'SAF.'},{label:'LOTO',path:'saf_loto',prefix:'SAF.'},{ label: 'Risk matrix', path: 'saf_configuration', prefix: 'SAF.' }],
    MNT: [
        { label: 'Dashboard', path: 'mnt_dashboard', permission: 'MNT.view' },
        { label: 'Artisan capacity & time', path: 'mnt_workforce', permission: 'MNT.view' },
        { label: 'Maintenance workspace', path: 'mnt', prefix: 'MNT.' },
        { label: 'Setup', path: 'mnt_setup', permission: 'ADM.workflows' },
        { label: 'Work requests', path: 'work_requests', prefix: 'MNT.WR.' },
        { label: 'Work orders', path: 'work_orders', prefix: 'MNT.WO.' },
        { label: 'Breakdown Maintenance', path: 'mnt_breakdown', prefix: 'MNT.', hint:'Failure response and restoration' },
        { label: 'Corrective Maintenance', path: 'mnt_corrective', prefix: 'MNT.', hint:'Defects and planned rectification' },
        { label: 'Preventive Maintenance Program', path: 'mnt_preventive_maintenance', permission: 'MNT.view', hint: 'Weekly schedules, personnel planning and assigned PM tasks' },
        { label: 'Maintenance windows', path: 'maintenance_windows', prefix: 'MNT.' },
        { label: 'Budgets & cost approvals', path: 'mnt_budgets', prefix: 'MNT.' },
        { label: 'Validate new asset tasks', path: 'mnt_task_validation', permission: 'MNT.activities.edit' },
    ],
    AST: ASSET_SUBMODULES.map(({path,label,Icon,permission,note}) => ({ path,label,Icon,permission,hint:note })),
    PRJ: PRJ_SUBMODULES.map((s) => ({ label: s.label, path: s.path, permission: s.permission, hint: s.hint })),
    PRC: [
        { label: 'Purchases', path: 'purchases', everyone: true, hint: 'Where every purchase stands and what waits for you' },
        { label: 'Purchase requirements', path: 'purchase_requirements', everyone: true, hint: 'Step 1: say what is needed' },
        { label: 'Quotations', path: 'procurement_quotations', permission: 'PRC.quotes.view', hint: 'Step 2: compare suppliers' },
        { label: 'Tenders', path: 'tenders', anyPermission: ['PRC.quotes.view', 'PRC.tender.publish', 'PRC.complaint.decide'], hint: 'Public tenders and complaints' },
        { label: 'Purchase requisitions', path: 'procurement_requisitions', everyone: true, hint: 'Step 3: the requester confirms the choice' },
        { label: 'Purchase orders', path: 'procurement_orders', everyone: true, hint: 'Step 4: approve and order' },
        { label: 'Goods checks', path: 'goods_checks', anyPermission: ['PRC.inspect', 'PRC.unit.approve', 'PRC.po.receive', 'INV.receive', 'PRC.po.view'], hint: 'Step 5: inspection, quarantine and units' },
        { label: 'Returns to suppliers', path: 'supplier_returns', anyPermission: ['PRC.return.request', 'PRC.return.approve', 'PRC.po.view', 'FIN.ap.view'] },
        { label: 'Service jobs', path: 'service_jobs', everyone: true, hint: 'Jobs, hours and framework orders' },
        { label: 'Service terms', path: 'service_terms', anyPermission: ['PRC.vendors.sla', 'PRC.terms.approve', 'PRC.po.view', 'PRC.po.manage', 'PRC.po.approve'], hint: 'Rate cards, overtime and service levels' },
        { label: 'Purchase agreements', path: 'procurement_agreements', permission: 'PRC.agreements.view' },
        { label: 'Emergency purchases', path: 'emergency_purchases', anyPermission: ['PRC.emergency.declare', 'PRC.emergency.ratify', 'PRC.po.view'] },
        { label: 'Petty cash', path: 'petty_cash', anyPermission: ['PRC.petty.request', 'PRC.petty.approve', 'PRC.petty.custody', 'PRC.petty.check', 'PRC.petty.setup'] },
        { label: 'Budget requests', path: 'purchase_budgets', anyPermission: ['PRC.budget.approve', 'PRC.po.manage'] },
        { label: 'Vendors', path: 'procurement_vendors', permission: 'PRC.vendors.view' },
        { label: 'Supplier screening', path: 'supplier_screening', anyPermission: ['PRC.screening.decide', 'PRC.screening.senior', 'PRC.vendors.view'], hint: 'Sanctions and exclusion lists' },
        { label: 'Supplier conduct', path: 'supplier_conduct', anyPermission: ['PRC.conduct.review', 'PRC.vendors.view'], hint: 'Code of conduct and high-risk questions' },
        { label: 'Supplier performance', path: 'supplier_performance', permission: 'PRC.vendors.view', hint: 'Delivery, service levels, quality and response' },
        { label: 'Supplier evaluation', path: 'procurement_srm', permission: 'PRC.srm.view' },
        { label: 'Materials Master', path: 'material_catalog', permission: 'PRC.view' },
        { label: 'Maintenance material candidates', path: 'mnt_material_candidates', permission: 'PRC.materials.manage' },
        { label: 'Service catalog', path: 'service_catalog', permission: 'PRC.view' },
        { label: 'Asset catalog', path: 'asset_dictionary', permission: 'AST.catalog.view' },
        { label: 'Approval delegates', path: 'approval_delegates', permission: 'PRC.approval.delegate' },
        { label: 'Signed copies', path: 'signed_copies', everyone: true, hint: 'Every signed print, its access code and checks' },
        { label: 'Compliance', path: 'procurement_compliance', permission: 'PRC.compliance.view', hint: 'Each requirement, its control and the evidence' },
        { label: 'Procurement dashboard', path: 'procurement_dashboard', everyone: true },
        { label: 'Journals', path: 'fin_journal', everyone: true },
        { label: 'Buyer groups', path: 'procurement_buyers', permission: 'PRC.buyers.manage' },
        { label: 'Warehouses', path: 'warehouse_overview', everyone: true },
        { label: 'Control center', path: 'control_center', anyPermission: ['PRC.setup.view', 'ADM.roles', 'ADM.audit'], hint: 'Connections between modules, access and the audit trail' },
        { label: 'Setup assistant', path: 'procurement_assistant', permission: 'PRC.setup.view', hint: 'What is still missing, prepared for you to confirm' },
        { label: 'Setup', path: 'procurement_setup', permission: 'PRC.setup.view' },
    ],
    INV: [{ label: 'Requirements', path: 'inventory_requirements', permission: 'INV.req.view' }, { label: 'Pending POs', path: 'inventory_pending_pos', permission: 'INV.receive' }, { label: 'Goods issue', path: 'goods_issue', permission: 'INV.issue' }, { label: 'Transfers', path: 'stock_transfers', permission: 'INV.transfer.view', hint: 'Stock between warehouses' }, { label: 'Issue to production', path: 'production_issue', permission: 'INV.production.issue' }, { label: 'Replenishment', path: 'replenishment', permission: 'INV.replenishment.view' }],
    FIN: [
        { label: 'GL Accounts', path: 'fin_gl', prefix: 'FIN.' },
        { label: 'Cost Centers', path: 'fin_cc', prefix: 'FIN.' },
        { label: 'Journal', path: 'fin_journal', everyone: true },
        { label: 'Financial Calendar', path: 'fin_calendar', prefix: 'FIN.' },
        { label: 'Budgeting', path: 'fin_budget', prefix: 'FIN.' },
        { label: 'Taxes', path: 'fin_tax', prefix: 'FIN.' },
        { label: 'Reports', path: 'fin_reports', prefix: 'FIN.' },
        { label: 'Setup', path: 'fin_setup', prefix: 'FIN.' },
        { label: 'Accounts Receivable', path: 'fin_ar', prefix: 'FIN.' },
        { label: 'Accounts Payable', path: 'fin_ap', permission: 'FIN.ap.view' },
        { label: 'Advances and credit notes', path: 'fin_advances', anyPermission: ['FIN.ap.view', 'FIN.advance.approve'] },
        { label: 'Project funding', path: 'fin_funding', prefix: 'FIN.' },
        { label: 'Fixed Asset Accounting', path: 'fin_assets', prefix: 'FIN.', Icon: Landmark },
        { label: 'Finance approvals', path: 'fin_approvals', prefix: 'FIN.' },
        { label: 'GL account master (MEMS)', path: 'gl_accounts', permission: 'FIN.gl.view' },
    ],
};

function hasAny(permissions: string[], code: string): boolean {
    return permissions.includes('*') || permissions.some((p) => p.startsWith(`${code}.`));
}

function canOpen(permissions: string[], link: LinkItem): boolean {
    if (link.everyone) return true;
    if(link.path==='work_orders'&&(hasPerm(permissions,'MNT.view')||permissions.some(p=>p.startsWith('MNT.assessment.'))))return true;
    if (link.anyPermission) return link.anyPermission.some((p) => hasPerm(permissions, p));
    if (link.permission) return hasPerm(permissions, link.permission);
    if (link.prefix) {
        return permissions.includes('*') || hasPerm(permissions, link.prefix!.slice(0,-1)+'.view')
            || hasPerm(permissions, link.prefix!.slice(0,-1)+'.admin')
            || permissions.some((p) => p.startsWith(link.prefix!));
    }
    return false;
}

function moduleMenus(data: OrgContextData, canAdmin: boolean): ModuleMenu[] {
    return data.modules
        .filter((module) => module.code !== 'ADM' && (hasAny(data.permissions, module.code) || module.code === 'PRC' || (module.code === 'DOC')))
        .map((module) => {
            const links = (MODULE_LINKS[module.code] ?? []).filter((link) => canOpen(data.permissions, link));
            // GL-linked contracts are owned by their operational modules, while
            // financial visibility remains subject to legal-entity permissions.
            const contractOwners = new Set(['FIN','INV','MNT','AST','PRC','PAY','SAL','LOG','MFG','QLT','CST','PRJ']);
            if(contractOwners.has(module.code) && hasAny(data.permissions,'FIN'))
                links.push({label:'GL-linked transaction handlers',path:`fin_transactions/${module.code}`,prefix:'FIN.'});
            const capabilities = (module.code === 'INV' ? ['Dashboard','On Hand List','Invoices','Stock Take','Stock Movements','Alerts','Setup'] : [] as string[]).map((label, index) => ({
                label,
                path: module.code === 'INV' && index === 1 ? 'inventory_on_hand' : `module/${module.code}/feature/${index}`,
                permission: `${module.code}.feature.${index}.view`,
            })).filter((link) => module.code === 'INV' ? hasAny(data.permissions,'INV') : hasPerm(data.permissions, link.permission));
            return { module, links, capabilities };
        })
        .concat(canAdmin && hasAny(data.permissions, 'ADM') ? [{
            module: { code: 'ADM', name: 'Administration & Security', category: 'Core', mandatory: true, features: [] },
            links: [
                { label: 'Organization dashboard', path: 'organization_admin' },
                { label: 'Users', path: 'organization_admin/users' },
                { label: 'Security roles', path: 'organization_admin/roles' },
                { label: 'Modules & subscriptions', path: 'organization_admin/modules' },
            ].filter((link) => link.path === 'organization_admin'
                || (link.path.endsWith('/users') && hasPerm(data.permissions, 'ADM.users'))
                || (link.path.endsWith('/roles') && hasPerm(data.permissions, 'ADM.roles'))
                || (link.path.endsWith('/modules') && hasPerm(data.permissions, 'ADM.modules'))),
            capabilities: [],
        }] : []);
}

function iconFor(code: string): typeof Boxes {
    return moduleVisual(code)[0];
}

function goTo(path: string) {
    if (path.startsWith('organization_admin')) navigate(path);
    else toHome(path);
}

function ModuleWorkspace({ menu, selectedFeature }: { menu: ModuleMenu; selectedFeature?: number }) {
    const Icon = iconFor(menu.module.code);
    const feature = selectedFeature === undefined ? undefined : menu.capabilities[selectedFeature];
    // Only entries already filtered by moduleMenus are offered. Preserve original routes.
    const links=[...(menu.module.code==='INV'?[]:menu.links),...menu.capabilities];
    const unique=links.filter((link,i)=>links.findIndex(x=>x.path===link.path)===i);
    return <div className='min-w-0 space-y-3'>
        <button type='button' onClick={()=>selectedFeature===undefined?toHome():toHome('module/'+menu.module.code)} className='flex min-h-11 items-center gap-2 text-sm text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand'><ArrowLeft className='h-4 w-4'/>{selectedFeature===undefined?'Organization home':menu.module.name}</button>
        <SubmoduleHeader title={feature?.label??menu.module.name} Icon={Icon} contextKey={menu.module.code} current={feature?.path} items={unique.map(link=>({key:link.path,label:link.label,Icon:submoduleVisual(link.path,link.label,link.Icon,menu.module.code)[0],hint:link.hint}))} onSelect={goTo}/>
        {feature?<Card><h2 className='font-semibold text-ink'>Configured functional area</h2><p className='mt-2 text-sm text-muted'>This capability is included in the MEMS module catalogue. A dedicated operational screen has not yet been activated for it. Use the workspace menu to open available operational screens.</p></Card>:unique.length?<p className='text-sm text-muted'>Choose an authorized workspace from the menu above.</p>:<Card><Empty>There are no workspaces configured for this module.</Empty></Card>}
    </div>;
}

function MenuSection({ menu, open, activePath, search, onToggle, onSelect, favorites, onFavorite }: {
    menu: ModuleMenu;
    open: boolean;
    activePath: string;
    search: string;
    onToggle: () => void;
    onSelect: (path: string) => void;
    favorites: string[];
    onFavorite: (path: string) => void;
}) {
    const term = search.trim().toLowerCase();
    const links = [...menu.links, ...menu.capabilities].filter((link) => !term || link.label.toLowerCase().includes(term));
    if (term && !menu.module.name.toLowerCase().includes(term) && !menu.module.code.toLowerCase().includes(term) && !links.length) return null;
    const expanded = term ? true : open;
    const moduleActive = activePath === `module/${menu.module.code}` || activePath.startsWith(`module/${menu.module.code}/`) || [...menu.links,...menu.capabilities].some(link=>activePath===link.path||activePath.startsWith(link.path+'/'));
    return (
        <div className='mb-1'>
            <button
                type='button'
                aria-expanded={expanded}
                onClick={onToggle}
                className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border px-2 py-1.5 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${moduleActive ? 'border-brand/25 bg-brand/10 text-ink' : 'border-transparent text-ink hover:bg-page'}`}
            >
                <NavigationIcon code={menu.module.code} label={menu.module.name}/>
                <span className='min-w-0 flex-1'>
                    <span className='block break-words text-sm font-semibold leading-tight'>{menu.module.name}</span>
                    <span className='font-mono text-[11px] text-muted'>{menu.module.code}</span>
                </span>
                {expanded ? <ChevronDown className='h-4 w-4 text-muted' /> : <ChevronRight className='h-4 w-4 text-muted' />}
            </button>
            {expanded && (
                <div className='ml-4 border-l border-line py-1 pl-2'>
                    {menu.module.code!=='HRM' && <button onClick={() => onSelect(menu.module.code==='DOC'?'doc_register':`module/${menu.module.code}`)} className={`mb-0.5 flex min-h-11 w-full items-center gap-2 rounded-xl px-2 py-1 text-left text-sm ${activePath === `module/${menu.module.code}` ? 'bg-brand/10 font-semibold text-brand' : 'text-soft hover:bg-page'}`}>
                        <NavigationIcon path={'module/'+menu.module.code} label='Module overview' compact/>{menu.module.code==='DOC'?'Documents':'Module overview'}
                    </button>}
                    {menu.module.code === 'FIN' && !/^fin_gl(?:\/(?:adoption|local|budget|cost_centers|browse))?$/.test(activePath) && <FinEntityMenu onPick={() => onSelect(activePath.startsWith('fin_') ? activePath.split('/')[0] : 'fin_gl')} />}
                    {links.map(link => (
                        <div key={link.path} className={`flex min-h-11 items-center gap-1 rounded-xl ${activePath === link.path || activePath.startsWith(link.path+'/') ? 'bg-brand/10' : 'hover:bg-page'}`}>
                            <button onClick={() => onSelect(link.path)} className={`min-w-0 flex-1 rounded-xl px-2 py-1.5 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${activePath === link.path || activePath.startsWith(`${link.path}/`) ? 'font-semibold text-brand' : 'text-ink'}`}><span className='flex items-center gap-2'><NavigationIcon path={link.path} label={link.label} fallback={link.Icon} code={menu.module.code} compact/><span className='min-w-0 break-words leading-tight'>{link.label}</span></span></button>
                            <button type='button' aria-label={favorites.includes(link.path)?'Remove favorite':'Add favorite'} onClick={()=>onFavorite(link.path)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-amber-400 hover:bg-slate-800'><Star className='h-5 w-5' fill={favorites.includes(link.path)?'currentColor':'none'}/></button>
                        </div>
                    ))}
                    {term && !links.length && <p className='px-3 py-2 text-xs text-muted'>No matching submodules</p>}
                </div>
            )}
        </div>
    );
}

export default function OrgHomePage({
    session, route, canAdmin, onSignOut, onSessionChange,
}: {
    session: Session;
    route: string;
    canAdmin: boolean;
    onSignOut: () => void;
    onSessionChange: (s: Session) => void;
}) {
    const { data, error, loading } = useLoad(() => callBackend<OrgContextData>('/api/org/context'));
    const docAvailability = useLoad(() => callBackend<{enabledSubmodules:string[]}>('/api/org/drkms/submodules/status',{}),[]);
    const [menuOpen, setMenuOpen] = useState(false);
    const menuPrefsKey='mems.menu.preferences.'+session.user.uid;
    const personalItems = [
        {key:'mail',label:'Email',Icon:Mail,path:'mail'},
        {key:'my_access',label:'My access',Icon:ShieldCheck,path:'my_access'},
        {key:'activity',label:'My activity',Icon:Activity,path:'activity'},
        {key:'profile',label:'My details',Icon:CircleUser,path:'profile'},
        {key:'my_tables',label:'My Tables',Icon:Table2,path:'my_tables'},
        {key:'my_setup',label:'My setup',Icon:Settings,path:'my_setup'},
        {key:'keep_alive',label:'Keep Alive',Icon:HeartPulse,path:'keep_alive'},
        ...(canAdmin?[{key:'organization_admin',label:'Organization admin',Icon:Settings,path:'organization_admin'}]:[]),
    ];
    const [personalVisible,setPersonalVisible]=useState<string[]>(()=>{
        try { const saved=JSON.parse(localStorage.getItem(menuPrefsKey)||'null'); return Array.isArray(saved?.visible)?saved.visible:['mail','my_tables','my_setup']; }
        catch { return ['mail','my_tables','my_setup']; }
    });
    const [personalCollapsed,setPersonalCollapsed]=useState(()=>{try {return JSON.parse(localStorage.getItem(menuPrefsKey)||'null')?.collapsed!==false;}catch{return true;}});
    const [personalHeight,setPersonalHeight]=useState(()=>{try{return Math.min(55,Math.max(15,Number(JSON.parse(localStorage.getItem(menuPrefsKey)||'null')?.height)||28));}catch{return 28;}});
    const [personalEditing,setPersonalEditing]=useState(false);
    useEffect(()=>{try{localStorage.setItem(menuPrefsKey,JSON.stringify({visible:personalVisible,collapsed:personalCollapsed,height:personalHeight}));}catch{/* local preferences optional */}},[menuPrefsKey,personalVisible,personalCollapsed,personalHeight]);

    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const [search, setSearch] = useState('');
    const section = route.split('/')[1] ?? '';
    const [shortcuts,setShortcuts]=useState<{favorites:string[];recent:string[]}>({favorites:[],recent:[]});
    const [shortcutsReady,setShortcutsReady]=useState(false);
    useEffect(()=>{let active=true;setShortcutsReady(false);callBackend<{favorites:string[];recent:string[]}>('/api/org/shortcuts/get').then(v=>{if(active){setShortcuts(v);setShortcutsReady(true);}}).catch(()=>{if(active)setShortcutsReady(false);});return()=>{active=false;};},[session.user.uid]);
    const persistShortcuts=(next:{favorites:string[];recent:string[]})=>{if(!shortcutsReady)return;const value={favorites:next.favorites.slice(0,10),recent:next.recent.slice(0,10)};setShortcuts(value);void callBackend('/api/org/shortcuts/update',value).catch(()=>{void callBackend<{favorites:string[];recent:string[]}>('/api/org/shortcuts/get').then(setShortcuts);});};
    const toggleFavorite=(path:string)=>persistShortcuts({...shortcuts,favorites:shortcuts.favorites.includes(path)?shortcuts.favorites.filter(x=>x!==path):[path,...shortcuts.favorites].slice(0,10)});
    const [hasWorkflow,setHasWorkflow]=useState<boolean|null>(null);
    useEffect(()=>{let alive=true;callBackend<{items:unknown[]}>('/api/org/procurement/workflows/inbox').then(r=>{if(alive)setHasWorkflow(r.items.length>0);}).catch(()=>{if(alive)setHasWorkflow(null);});return()=>{alive=false;};},[session.user.uid]);
    useEffect(()=>{if(!shortcutsReady)return;const p=route.startsWith('organization_home/')?route.slice('organization_home/'.length):'';if(!p||['my_workflow','profile','my_setup','keep_alive','my_tables','quick','mail','activity','favorites','recent'].includes(p))return;const next=[p,...shortcuts.recent.filter(x=>x!==p)].slice(0,10);if(next.join('|')!==shortcuts.recent.join('|'))persistShortcuts({...shortcuts,recent:next});},[route,shortcutsReady]);

    useEffect(() => {
        setMenuOpen(false);
        window.scrollTo(0, 0);
    }, [route]);

    // Finance screens ask for the menu when the person wants to change the legal entity.
    useEffect(() => {
        const open = () => { setMenuOpen(true); setExpanded((prev) => ({ ...prev, FIN: true })); };
        window.addEventListener(OPEN_MENU_EVENT, open);
        return () => window.removeEventListener(OPEN_MENU_EVENT, open);
    }, []);

    useEffect(() => {
        if (!menuOpen) return;
        const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
        window.addEventListener('keydown', closeOnEscape);
        return () => window.removeEventListener('keydown', closeOnEscape);
    }, [menuOpen]);

    if (loading && !data) return <Spinner />;
    if (error || !data) return <div className='p-6'><Alert tone='error'>{error || 'Could not load your organization.'}</Alert></div>;

    const menus = moduleMenus(data, canAdmin).map(menu => menu.module.code==='DOC' && docAvailability.data
        ? {...menu,links:menu.links.filter(link => {
            if(!link.path.startsWith('doc_')||link.path==='doc_config'||link.path==='doc_my_signatures')return true;
            return docAvailability.data!.enabledSubmodules.includes(link.path.slice(4));
          })} : menu);
    const currentPath = route.startsWith(`${ROUTE}/`) ? route.slice(ROUTE.length + 1) : '';
    const assetMenu = menus.find(m => m.module.code === 'AST');
    const legacyAssetAccess = !!assetMenu && canOpenExistingAssetRoute(section,data.permissions);
    const legacyLifecycleAccess = !!assetMenu && isRetiredAssetPath(section);
    const activeMenu = (legacyAssetAccess || legacyLifecycleAccess ? assetMenu : undefined) ?? menus.find((m) =>
        currentPath === `module/${m.module.code}`
        || currentPath.startsWith(`module/${m.module.code}/`)
        || (m.module.code==='MNT'&&section==='work_assessments'&&(canOpen(data.permissions,{label:'Legacy assessment',path:'work_assessments',prefix:'MNT.assessment.'})||canOpen(data.permissions,{label:'Work orders',path:'work_orders',prefix:'MNT.WO.'})))
        || [...m.links,...m.capabilities].some((link) => !link.path.startsWith('organization_admin') && (currentPath === link.path || currentPath.startsWith(`${link.path}/`)))
    );
    const activeModule = currentPath.startsWith('module/') ? menus.find((m) => m.module.code === currentPath.split('/')[1]) : activeMenu;
    const allShortcuts = menus.flatMap(m=>[...m.links,...m.capabilities].filter(x=>!x.path.startsWith('organization_admin')).map(x=>({...x,module:m.module.name})));
    const shortcutInfo=(path:string)=>allShortcuts.find(x=>x.path===path);
    const shortcutList=(paths:string[])=>paths.filter(p=>Boolean(shortcutInfo(p))).map(p=>({...shortcutInfo(p)!,path:p}));
    const showProfile = section === 'profile';
    const showActivity = section === 'activity';
    const needsVerification = Boolean(firebaseAuth.currentUser && !firebaseAuth.currentUser.emailVerified);
    const id = route.split('/')[2];
    const sub = route.split('/')[3];

    let content: ReactNode;
    if (showProfile) content = <ProfilePage session={session} onUpdated={onSessionChange} />;
    else if (section === 'my_setup') content = <UserSetup session={session} onUpdated={onSessionChange} />;
    else if (section === 'keep_alive') content = <UserHealth uid={session.user.uid} />;
    else if (section === 'my_tables') content = <MyTables selectedId={id} canAdmin={canAdmin} allowedPaths={allShortcuts.map(l => l.path)} />;
    else if (section === 'quick') content = <QuickWorkspace mode={id} id={sub} uid={session.user.uid} />;
    else if (section === 'mail') content = <OrgMail myEmail={session.user.email} initialId={id==='read'?sub:''} />;
    else if (showActivity) content = <MyActivity />;
    else if (section === 'module' && activeModule?.module.code === 'MAT') content = <OrganizationMaturity uid={session.user.uid}/>;
    else if (activeMenu?.module.code === 'MAT' && section === 'maturity') content = <OrganizationMaturity tab={id} selected={sub} uid={session.user.uid}/>;
    else if (section === 'module' && activeModule && activeModule.module.code==='HRM') content = <HrEmployeePortal uid={session.user.uid} origin='HR01' selfView />;
    // Adding employees lives in HR; reachable from Administration > Users even before the HR menu is adopted.
    else if (section === 'hr' && id === 'HR02' && sub === 'new' && hasPerm(data.permissions,'HRM.employees.manage')) content = <HrAddEmployee />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && id === 'HR01' && sub === 'reportees' && hasPerm(data.permissions,'HRM.shell.view')) content = <HrReportees />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && id === 'HR01' && sub === 'reportee' && /^[A-Za-z0-9_-]{1,128}$/.test(route.split('/')[4]||'') && hasPerm(data.permissions,'HRM.shell.view')) content = <HrEmployeePortal uid={route.split('/')[4]} origin='HR01' reporteeView />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && id === 'HR17' && (hasPerm(data.permissions,'HRM.rules.manage')||hasPerm(data.permissions,'HRM.rules.approve'))) content = <HrAccessRules />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && id === 'HR12' && hasPerm(data.permissions,'HRM.shell.view')) content = <HrPerformance key={route} at={sub} id={/^[\w-]{1,128}$/.test(route.split('/')[4]||'') ? route.split('/')[4] : undefined} />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && id === 'HR21' && hasPerm(data.permissions,'HRM.shell.view')) content = <RoleCatalog hr onBack={() => navigate('organization_home/module/HRM')} />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && id === 'HR18' && hasPerm(data.permissions,'HRM.education.manage')) content = <HrShell sectionCode='HR18' />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && id === 'HR19' && (hasPerm(data.permissions,'HRM.benefits.manage')||hasPerm(data.permissions,'HRM.compensation.approve'))) content = <HrShell sectionCode='HR19' />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && id === 'HR20' && (hasPerm(data.permissions,'HRM.payroll.view')||hasPerm(data.permissions,'HRM.payroll.manage'))) content = <HrShell sectionCode='HR20' />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && id === 'HR01' && !sub && hasPerm(data.permissions,'HRM.shell.view')) content = <HrEmployeePortal uid={session.user.uid} origin='HR01' selfView />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && ['HR01','HR02','HR08'].includes(id||'') && sub === 'employee' && /^[A-Za-z0-9_-]{1,128}$/.test(route.split('/')[4]||'') && hasPerm(data.permissions,'HRM.shell.view')) content = <HrEmployeePortal uid={route.split('/')[4]} origin={id as 'HR01'|'HR02'|'HR08'} />;
    else if (activeMenu?.module.code === 'HRM' && section === 'hr' && /^HR(0[1-9]|1[0-6])$/.test(id||'') && hasPerm(data.permissions,'HRM.shell.view')) content = <HrShell sectionCode={id} setup={[
        {label:'Universal roles',hint:'Categories, subcategories and standard roles that our job roles stand under',path:'hr/HR21'},
        ...(hasPerm(data.permissions,'HRM.benefits.manage') ? [{label:'Benefits',hint:'Pay models, allowances, leave types, statutory rules and exceptions',path:'hr/HR19'}] : []),
        ...(hasPerm(data.permissions,'HRM.grades.manage') || hasPerm(data.permissions,'HRM.grades.approve') ? [{label:'Job Grades',hint:'Minimum salary, benefit package and payslip preview per grade',path:'hr/HR07'}] : []),
        ...(hasPerm(data.permissions,'HRM.education.manage') ? [{label:'Education',hint:'Education ranks and qualifications',path:'hr/HR18'}] : []),
        ...(hasPerm(data.permissions,'HRM.payroll.view') ? [{label:'Payroll',hint:'Every employee with role, grade, basic salary and payslip preview',path:'hr/HR20'}] : []),
      ]} />;
    else if (activeMenu?.module.code==='MFG' && (section==='mfg_foundation' || (section==='module'&&activeModule?.module.code==='MFG'))) content = <ProductionFoundation module='MFG' permissions={data.permissions} />;
    else if (activeMenu?.module.code==='PLN' && plnPhaseOfPath(section)) content = <ProductionFoundation module='PLN' phase={plnPhaseOfPath(section)} permissions={data.permissions} />;
    else if (activeMenu?.module.code==='PRJ' && isPrjPath(section)) content = <ProjectManagement submodule={section} selected={id} />;
    else if (section === 'module' && activeModule && activeModule.module.code==='DOC') content = <DocumentRegistryPage mode='register' canConfigure={hasPerm(data.permissions,'ADM.document_config')} canReview={hasPerm(data.permissions,'ADM.document_review')} />;
    else if (section === 'module' && activeModule && activeModule.module.code==='INV' && sub==='feature' && route.split('/')[4]==='0') content = <InventoryDashboard />;
    else if (section === 'module' && activeModule && activeModule.module.code==='INV' && sub==='feature' && route.split('/')[4]==='3') content = <StockTake />;
    else if (section === 'module' && activeModule && activeModule.module.code==='INV' && sub==='feature' && route.split('/')[4]==='4') content = <InventoryOperations mode='movements' />;
    else if (section === 'module' && activeModule && activeModule.module.code==='INV' && sub==='feature' && route.split('/')[4]==='5') content = <InventoryOperations mode='alerts' />;
    else if (section === 'module' && activeModule && activeModule.module.code==='INV' && sub==='feature' && route.split('/')[4]==='6') content = <InventorySetup />;
    else if (section === 'module' && activeModule && activeModule.module.code==='INV' && sub!=='feature') content = <ModuleWorkspace menu={activeModule} />;
    else if (section === 'module' && activeModule) {
        const featureIndex = sub === 'feature' ? Number(route.split('/')[4]) : undefined;
        content = <ModuleWorkspace menu={activeModule} selectedFeature={featureIndex !== undefined && Number.isInteger(featureIndex) && featureIndex >= 0 && featureIndex < activeModule.capabilities.length ? featureIndex : undefined} />;
    } else if (activeMenu?.module.code === 'DOC' && section === 'doc_my_signatures') content = <MyDocSignatures />;
    else if (activeMenu?.module.code === 'DOC' && section.startsWith('doc_')) {
        const mode = section.slice(4);
        const supported = ['register','engineering','sds','rca','review','knowledge','forms','config'];
        if (supported.includes(mode)) {
            content = <DocumentRegistryPage
                mode={mode as 'register'|'engineering'|'sds'|'rca'|'review'|'knowledge'|'forms'|'config'}
                canConfigure={hasPerm(data.permissions,'ADM.document_config')}
                canReview={hasPerm(data.permissions,'ADM.document_review')}
                documentId={id ?? ''} />;
        } else content = <Alert tone='error'>Unknown documentation workspace.</Alert>;
    } else if (activeMenu && section === 'saf_configuration') content = <SafConfiguration />;
    else if(activeMenu?.module.code==='QLT'&&section==='quality_haccp_maturity') content=<HaccpMaturityAssessment/>;
    else if(activeMenu?.module.code==='SAF'&&section==='saf_risk_assessments') content=<SafetyRiskAssessments nodeId={id} routeBase='organization_home/saf_risk_assessments'/>;
    else if(activeMenu?.module.code==='SAF'&&section==='saf_adoption') content=<SafAdoption/>;
    else if(activeMenu?.module.code==='SAF'&&section==='saf_permits') content=<SafPermits/>;
    else if(activeMenu?.module.code==='SAF'&&section==='saf_loto') content=<LotoSetup/>;
    else if(activeMenu?.module.code==='MNT'&&(section==='mnt_breakdown'||section==='mnt_corrective')) content=<MntCategoryWorkspace key={section} category={section==='mnt_breakdown'?'MT01':'MT03'} section={id} permissions={data.permissions}/>;
    else if (activeMenu?.module.code==='MNT' && section === 'mnt_preventive_maintenance') content = <MntPreventiveMaintenance />;
    else if (activeMenu && section === 'maintenance_windows') content = <MntWindows key={id||'list'} initialWindowId={id}/>;
    else if (activeMenu && section === 'mnt_material_candidates') content = <MntMaterialCandidates />;
    else if (activeMenu && section === 'mnt_workforce') content = <MntWorkforce />;
    else if (activeMenu && section === 'mnt_dashboard') content = <MntDashboard sessionKey={(session.organization?.id||'unknown')+'.'+session.user.uid} />;
    else if (activeMenu && section === 'mnt_setup') content = id==='work_groups'?<MntWorkGroups/>:id==='workflows'?<MntWorkflowSettings/>:id==='pm'?<MntPmSetup/>:id==='governance'?<MntPmSetup governance/>:<MntSetup section={id}/>;
    else if (activeMenu && section === 'mnt') content = <MntHome />;
    else if (activeMenu && section === 'mnt_work_groups') content = <MntWorkGroups />;
    else if (activeMenu && section === 'mnt_workflows') content = <MntWorkflowSettings />;
    else if (activeMenu && section === 'mnt_budgets') content = <MntBudgets />;
    else if (activeMenu && section === 'mnt_task_validation') content = <MntTaskValidation />;
    else if (activeMenu && section === 'work_requests') content = <WorkRequests id={id} sub={sub} />;
    // Old detail links remain valid; the former list is reachable only as a legacy queue within Work Orders.
    else if (activeMenu?.module.code==='MNT' && section === 'work_assessments') content = id&&/^WO\d{8}(?:_[1-9]\d{0,8})?$/.test(id)?<WorkOrders id={id} sub={sub}/>:id?<WorkRequests id={id} sub={sub} area='assessments' />:<WorkOrders id='legacy_assessments'/>;
    else if (activeMenu && section === 'work_orders') content = <WorkOrders id={id} sub={sub} />;
    else if (activeMenu?.module.code === 'AST' && section === 'asset_received') content = <AssetsReceived key={id || 'list'} id={id} />;
    else if (activeMenu && section === 'procurement_assistant') content = <SetupAssistant />;
    else if (activeMenu && section === 'control_center') content = <ControlCenter tab={id} permissions={data.permissions} />;
    else if (activeMenu?.module.code === 'AST' && (legacyLifecycleAccess || isAssetWorkspace(section))) content = <AssetLifecycleFoundation mode='asset' submodule={section} selected={id} permissions={data.permissions} />;
    else if (legacyAssetAccess && section === 'assets') content = <AssetRegister view='register' id={id} tab={sub} />;
    else if (legacyAssetAccess && section === 'asset_approvals') content = <AssetRegister view='approvals' id={id} />;
    else if (legacyAssetAccess && section === 'asset_dictionary') content = <AssetRegister view='dictionary' />;
    else if (activeMenu?.module.code === 'PRC' && section === 'asset_dictionary') content = <AssetRegister view='dictionary' />;
    else if (activeMenu && section === 'inventory_on_hand') content = <InventoryOnHand />;
    else if (activeMenu && section === 'purchase_requirements') content = <PurchaseRequirements id={id} sub={sub} no={route.split('/')[4]} view={route.split('/')[5]} />;
    else if (activeMenu && section === 'purchases') content = <Purchases id={id} />;
    else if (activeMenu && (['goods_checks', 'supplier_returns', 'emergency_purchases', 'petty_cash', 'purchase_budgets', 'fin_advances'] as const).some((x) => x === section)) content = <PurchaseControls key={`${section}/${id ?? ''}`} area={section as 'goods_checks'} id={id} />;
    else if (activeMenu && section === 'approval_delegates') content = <ApprovalDelegates />;
    else if (activeMenu && section === 'signed_copies') content = <SignedCopies />;
    else if (activeMenu && section === 'supplier_screening') content = <SupplierScreening key={id || 'list'} id={id} />;
    else if (activeMenu && section === 'supplier_conduct') content = <SupplierConduct key={id || 'list'} id={id} />;
    else if (activeMenu && section === 'tenders') content = <Tenders key={id || 'list'} id={id} />;
    else if (activeMenu && section === 'procurement_compliance') content = <ProcurementCompliance />;
    else if (activeMenu && section === 'procurement_setup') content = <ProcurementSetup back='organization_home' />;
    else if (activeMenu && section === 'procurement_vendors') content = <Vendors id={id} sub={sub} />;
    else if (activeMenu && section === 'procurement_quotations') content = <Quotations id={id} />;
    else if (activeMenu && section === 'procurement_agreements') content = <PurchaseAgreements id={id} />;
    else if (activeMenu && section === 'service_terms') content = <ServiceTerms key={`${id}${sub}`} id={id} sub={sub} />;
    else if (activeMenu && section === 'service_jobs') content = <ServiceJobs key={id || 'list'} id={id} />;
    else if (activeMenu && section === 'supplier_performance') content = <SupplierPerformance />;
    else if (activeMenu && section === 'procurement_srm') content = <SupplierEvaluation id={id} />;
    else if (activeMenu && section === 'procurement_buyers') content = <BuyerGroups back='organization_home' />;
    else if (activeMenu && section === 'warehouse_overview') content = <WarehouseOverview back='organization_home' />;
    else if (activeMenu && section === 'procurement_requisitions') content = <PurchaseOrders kind='requisitions' id={id} />;
    else if (activeMenu && section === 'procurement_orders') content = <PurchaseOrders kind='orders' id={id} />;
    else if (activeMenu && section === 'procurement_dashboard') content = <ProcurementDashboard />;
    else if (activeMenu && section === 'finance_journals') content = <Journals id={id} />;
    else if (activeMenu && section === 'fin_gl') content = <FinGl tab={id} code={sub} />;
    else if (activeMenu && section === 'fin_transactions') content = <FinTransactionWorkspace module={id||'ALL'} />;
    else if (activeMenu && section === 'fin_cc') content = <FinCostCenters id={id} initialTab={sub} materialId={route.split('/')[4]?decodeURIComponent(route.split('/')[4]):undefined}/>;
    else if (activeMenu && section === 'fin_journal') content = <FinJournal id={id} />;
    else if (activeMenu && section === 'fin_calendar') content = <FinCalendar fy={id} no={sub} />;
    else if (activeMenu && section === 'fin_funding') content = <FinFunding id={id} />;
    else if (activeMenu && section === 'fin_tax') content = <FinTaxes />;
    else if (activeMenu && section === 'fin_setup') content = <FinSetup tab={id} rule={sub} />;
    else if (activeMenu && section === 'fin_approvals') content = <FinApprovals id={id} />;
    else if (activeMenu && section === 'fin_budget') content = <BudgetWorkspace canEditPolicy={hasPerm(data.permissions,'FIN.setup.manage')}/>;
    else if (activeMenu && section === 'fin_reports') content = <NotBuilt title='Reports' note='Financial statements and management reports will be built here. Meanwhile the trial balance is in Financial Calendar, inside each period.' />;
    else if (activeMenu && section === 'fin_ar') content = <NotBuilt title='Accounts Receivable' note='Customers, customer invoices, receipts and the receivable ledger will be built here.' />;
    else if (activeMenu && section === 'fin_ap') content = <AccountsPayable id={id} sub={sub} permissions={data.permissions} />;
    else if (activeMenu && section === 'inventory_pending_pos') content = <InventoryPendingPos id={id} />;
    else if (activeMenu && section === 'inventory_requirements') content = <InventoryRequirements id={id} />;
    else if (activeMenu && section === 'fin_assets') content = <AssetLifecycleFoundation mode='finance' selected={id} permissions={data.permissions} />;
    else if (activeMenu && section === 'stock_transfers') content = <StockTransfers id={id} />;
    else if (activeMenu && section === 'production_orders') content = <ProductionOrders id={id} />;
    else if (activeMenu && section === 'production_issue') content = <ProductionOrders id={id} store />;
    else if (activeMenu && section === 'goods_issue') content = <GoodsIssue />;
    else if (activeMenu && (section === 'replenishment' || section === 'mrp_requests')) content = <ReplenishmentRequests id={id} />;
    else if (section === 'my_access') content = <MyAccess back='organization_home' />;
    else if (section === 'my_workflow') content = <WorkflowInbox />;
    else if (activeMenu && section === 'material_catalog') content = <MaterialsMaster />;
    else if (activeMenu && section === 'service_catalog') content = <ProcurementCatalog kind='services' />;
    else if (activeMenu && section === 'gl_accounts') content = <ProcurementCatalog kind='gl_accounts' />;
    else if (currentPath==='favorites'||currentPath==='recent') content = <div className='space-y-4'>            <section className='rounded-2xl border border-line bg-panel p-4 text-ink'>
                <h2 className='text-lg font-bold text-ink'>Favorites & Recent</h2><p className='mt-1 text-sm text-soft'>Open a submodule in one tap. Use the star beside its title to add or remove a favorite.</p>
                {(['favorites','recent'] as const).filter(kind=>currentPath!=='favorites'&&currentPath!=='recent'||currentPath===kind).map(kind=><div key={kind} className='mt-4'><h3 className='mb-2 flex items-center gap-2 text-sm font-semibold text-ink'>{kind==='favorites'?<Star className='h-4 w-4'/>:<Clock3 className='h-4 w-4'/>}{kind==='favorites'?'Favorites':'Recently opened'}</h3>{shortcutList(shortcuts[kind]).length?<div className='grid gap-2 sm:grid-cols-2'>{shortcutList(shortcuts[kind]).map(item=><div key={item.path} className='flex items-center gap-2 rounded-xl border border-line bg-page p-2'><button onClick={()=>goTo(item.path)} className='min-w-0 flex-1 p-2 text-left'><span className='flex items-center gap-2 text-sm font-semibold text-ink'><NavigationIcon path={item.path} label={item.label} compact/><span className='min-w-0 break-words'>{item.label}</span></span><span className='block truncate text-xs text-muted'>{item.module}</span></button><button aria-label={shortcuts.favorites.includes(item.path)?'Remove favorite':'Add favorite'} onClick={()=>toggleFavorite(item.path)} className='rounded-lg p-2 text-amber-600'><Star className='h-5 w-5' fill={shortcuts.favorites.includes(item.path)?'currentColor':'none'}/></button></div>)}</div>:<p className='text-sm text-muted'>{kind==='favorites'?'No favorites yet. Open a submodule and tap its star.':'Submodules you open will appear here.'}</p>}</div>)}
                {hasWorkflow&&<button onClick={()=>toHome('my_workflow')} className='mt-4 text-sm font-semibold text-[rgb(var(--c-brand))]'>Open My Workflow</button>}
            </section></div>;
    else if (currentPath) content = <Alert tone='error'>This workspace is not available to your user role or is not enabled for your organization.</Alert>;
    else content = (
        <OrgUserHome
            userUid={session.user.uid}
            firstName={session.user.firstName}
            roleName={data.roleName}
            permissions={data.permissions}
            needsVerification={needsVerification}
            email={session.user.email}
            modules={menus.filter((m) => m.module.code !== 'ADM').map((m) => ({ code: m.module.code, name: m.module.name, links: [...m.links, ...m.capabilities].filter((l) => !l.path.startsWith('organization_admin')).map((l) => ({ label: l.label, path: l.path })) }))}
            favorites={shortcutList(shortcuts.favorites)}
            recent={shortcutList(shortcuts.recent)}
            favoritePaths={shortcuts.favorites}
            onOpen={goTo}
            onFavorite={toggleFavorite}
            onNavigate={navigate}
        />
    );

    const currentShortcut = shortcutInfo(currentPath);
    const title = showProfile ? 'My details' : showActivity ? 'My activity' : section === 'my_setup' ? 'My setup' : section === 'keep_alive' ? 'Keep Alive' : section === 'my_tables' ? 'My Tables' : section === 'quick' ? 'Quick links' : section === 'mail' ? 'Email' : section === 'my_access' ? 'My access' : activeMenu?.module.name ?? 'Organization home';
    const nav = (
        <div className='flex h-full flex-col'>
            <div className='border-b border-slate-800 px-4 pb-4 pt-5'>
                <OrgBrandMark branding={session.organization?.branding} fallbackName={data.organization.name} />
                <div className='mt-3'><UserChip session={session} compact onClick={() => toHome('profile')} /></div>
            </div>
            <nav aria-label='Organization modules and submodules' className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-3'>
                <button onClick={() => toHome()} className={`mb-3 flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm ${!currentPath ? 'bg-emerald-500/10 font-medium text-emerald-300' : 'text-slate-300 hover:bg-slate-800'}`}>
                    <NavigationIcon path='home' label='Organization home' fallback={Home} compact/> Organization home
                </button>
                <label className='mb-3 flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3'>
                    <Search className='h-4 w-4 text-muted' />
                    <input aria-label='Search modules and submodules' value={search} onChange={(e) => setSearch(e.target.value)} placeholder='Find a module or area' className='h-11 min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-muted' />
                </label>
                <p className='mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted'>Modules & submodules</p>
                {menus.map((m) => (
                    <MenuSection
                        key={m.module.code}
                        menu={m}
                        search={search}
                        activePath={currentPath}
                        open={expanded[m.module.code] ?? (activeMenu?.module.code === m.module.code)}
                        onToggle={() => setExpanded((prev) => ({ ...prev, [m.module.code]: !(prev[m.module.code] ?? (activeMenu?.module.code === m.module.code)) }))}
                        onSelect={(path) => { setMenuOpen(false); goTo(path); }}
                        favorites={shortcuts.favorites}
                        onFavorite={toggleFavorite}
                    />
                ))}
                {!menus.length && <p className='px-3 py-3 text-sm text-slate-400'>No modules assigned.</p>}
            </nav>
            <div className='shrink-0 border-t border-slate-800 p-2'>
                <div className='flex items-center gap-1'>
                    <button type='button' aria-expanded={!personalCollapsed} onClick={()=>setPersonalCollapsed(x=>!x)} className='flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-xs font-semibold text-slate-300'>
                        {personalCollapsed?<ChevronRight className='h-4 w-4'/>:<ChevronDown className='h-4 w-4'/>} Personal shortcuts
                    </button>
                    <button type='button' aria-label='Customize personal shortcuts' onClick={()=>{setPersonalEditing(x=>!x);setPersonalCollapsed(false);}} className='flex h-11 w-11 items-center justify-center rounded-lg text-slate-300'><Settings className='h-4 w-4'/></button>
                </div>
                {!personalCollapsed&&<div className='min-h-0 overflow-y-auto overscroll-contain' style={{maxHeight:personalHeight+'dvh'}}>
                    {personalEditing&&<div className='space-y-2 rounded-lg border border-line p-2'>
                        <label className='block text-xs text-muted'>Shortcut area height
                            <input type='range' min='15' max='55' value={personalHeight} onChange={e=>setPersonalHeight(Number(e.target.value))} className='mt-1 block w-full'/>
                        </label>
                        {personalItems.map(item=><label key={item.key} className='flex min-h-9 items-center gap-2 text-xs text-ink'>
                            <input type='checkbox' checked={personalVisible.includes(item.key)} onChange={e=>setPersonalVisible(previous=>e.target.checked?[...previous,item.key]:previous.filter(k=>k!==item.key))}/>{item.label}
                        </label>)}
                        <button type='button' onClick={()=>setPersonalEditing(false)} className='min-h-11 w-full rounded-lg border border-line text-sm text-ink'>Done</button>
                    </div>}
                    {personalItems.filter(item=>personalVisible.includes(item.key)).map(item=><button key={item.key} type='button' onClick={()=>{setMenuOpen(false);if(item.path==='organization_admin')navigate(item.path);else toHome(item.path);}} className='flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-slate-300 hover:bg-slate-800'>
                        <NavigationIcon path={item.path} label={item.label} fallback={item.Icon} compact/><span className='min-w-0 truncate'>{item.label}</span>
                    </button>)}
                </div>}
                <button onClick={onSignOut} className='flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-slate-300 hover:bg-slate-800'><LogOut className='h-[18px] w-[18px]'/> Log out</button>
            </div>
        </div>
    );

    return (
        <div className='mems-shell-home min-h-dvh bg-slate-950'>
            <aside className='fixed inset-y-0 left-0 z-30 hidden w-72 border-r border-slate-800 bg-slate-900 lg:block'>{nav}</aside>
            {menuOpen && (
                <div className='fixed inset-0 z-50 lg:hidden'>
                    <button aria-label='Close menu' className='absolute inset-0 bg-black/70' onClick={() => setMenuOpen(false)} />
                    <aside role='dialog' aria-modal='true' aria-label='Modules menu' className='absolute inset-y-0 left-0 w-80 max-w-[88%] border-r border-slate-800 bg-slate-900 shadow-2xl'>
                        <button aria-label='Close menu' onClick={() => setMenuOpen(false)} className='absolute right-2 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800'><X className='h-5 w-5' /></button>
                        {nav}
                    </aside>
                </div>
            )}
            <div className='lg:pl-72'>
                <header className='sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-800 bg-slate-950/95 px-4 backdrop-blur lg:px-8'>
                    <button onClick={() => setMenuOpen(true)} aria-label='Open modules menu' className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-800 text-slate-200 hover:bg-slate-900 lg:hidden'><Menu className='h-5 w-5' /></button>
                    <div className='min-w-0 flex-1'><p className='truncate text-sm font-semibold text-white'>{title}</p><p className='truncate text-[11px] text-muted'>{data.organization.name}</p></div>
                    <RecordTrailButton path={currentPath} />
                    {currentShortcut&&<button aria-label={shortcuts.favorites.includes(currentPath)?'Remove favorite':'Add favorite'} title='Favorite this submodule' onClick={()=>toggleFavorite(currentPath)} className='rounded-xl p-2 text-amber-400'><Star className='h-5 w-5' fill={shortcuts.favorites.includes(currentPath)?'currentColor':'none'}/></button>}
                    <UserChip session={session} compact onClick={() => toHome('profile')} />
                    <button type='button' onClick={onSignOut} aria-label='Log out' title='Log out' className='hidden lg:flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-slate-700 px-3 text-sm font-medium text-slate-200 hover:border-slate-500 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400'><LogOut className='h-4 w-4' aria-hidden='true'/> Log out</button>
                </header>
                <main className='mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8'><Suspense fallback={<Spinner />}>{content}</Suspense></main>
            </div>
        </div>
    );
}

