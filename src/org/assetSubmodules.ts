import { ArrowRightLeft, BookOpen, Boxes, ClipboardCheck, ClipboardList, FileCheck, FileText, LayoutDashboard, PackageCheck, Settings, Tag } from 'lucide-react';
import { hasPerm } from '../types';

export type AssetSubmodule = { path: string; key: string; label: string; Icon: typeof Boxes; note: string; permission: string; existing: boolean };

// Every Asset Management workspace is its own submodule in the side menu.
// Navigation only: the existing asset register remains the master record.
// No lifecycle state, financial journal, approval or valuation is created here.
const asset = (key: string, label: string, Icon: typeof Boxes, note: string, route?: string, permission = 'AST.view'): AssetSubmodule =>
    ({ path: route || 'asset_'+key, key, label, Icon, note, permission, existing: !!route });

export const ASSET_SUBMODULES: readonly AssetSubmodule[] = [
    asset('dashboard','Asset Lifecycle Dashboard',LayoutDashboard,'Asset base quantity and value by category and lifecycle stage.'),
    asset('planning','Asset Strategy & Planning',ClipboardList,'Strategy, needs, criticality, lifecycle plans, renewal forecast and business cases.',undefined,'AST.planning.view'),
    asset('acquisition','Asset Acquisition',PackageCheck,'Idea, screening, technical assessment, cost-benefit, business case and delivery route, investment approval, sourcing to commercial acceptance; managed projects run in Project Management.',undefined,'AST.projects.view'),
    asset('received','Assets Received',PackageCheck,'Assets delivered on purchase orders: asset records for every unit, then capitalization.'),
    asset('commissioning','Installation & Commissioning',FileCheck,'Acceptance, commissioning and readiness for use.'),
    asset('register','Asset Register',Boxes,'Asset master and, on each asset: dashboard, custody, condition, maintenance and reliability, modifications, valuation, impairment, decommissioning, disposal and lifecycle history.','assets'),
    asset('catalog','Asset Catalog',BookOpen,'Existing classification and asset reference data.','asset_dictionary'),
    asset('approvals','Awaiting Approval',ClipboardCheck,'Existing asset approval queue.','asset_approvals','AST.approve'),
    asset('verification','Asset Verification & Audit',FileText,'Planned counts and audits by restricted scanning of signed QR and barcode labels; exceptions, report and approval.'),
    asset('transfers','Asset Transfers & Movements',ArrowRightLeft,'Moves, loans and repairs with release, acceptance, chart of authority and scanned chain of custody.'),
    asset('held_for_sale','Assets Held for Sale',Tag,'IFRS 5 classifications: lower of carrying amount and fair value less costs to sell, one-year test, sold or withdrawn.'),
    asset('setup','Asset Management Setup',Settings,'Universal lifecycle statuses, allowed moves and ISO 55000 references.'),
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
    asset_value_review: ['register'],
    asset_retire_dispose: ['held_for_sale','decommissioning','disposal'],
    asset_governance: ['history','setup'],
};

// Workspaces now kept on each asset (Asset Register › asset). Old links and favourites open the register.
for (const old of ['custody','condition','performance','maintenance','improvement','valuation','impairment','revaluation','decommissioning','disposal','history'])
    RETIRED_GROUPS['asset_'+old] = ['register'];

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

