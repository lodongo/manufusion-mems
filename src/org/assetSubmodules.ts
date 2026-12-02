import { Archive, ArrowRightLeft, BookOpen, Boxes, Calculator, ChartLine, ClipboardCheck, ClipboardList, FileCheck, FileText, Gauge, LayoutDashboard, PackageCheck, Settings, ShieldCheck, Tag, TrendingDown, Wrench } from 'lucide-react';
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

