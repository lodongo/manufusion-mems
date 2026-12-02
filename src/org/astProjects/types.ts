import { callBackend } from '../../lib/backend';
import type { HistoryRow } from '../astPlanning/common';

// Shared types of Asset Acquisition & Projects. Every option list comes from MEMS Asset Management metadata.

export interface Item { code: string; label: string; category: string; description: string; color: string; selectable: boolean }
export type ListKey = 'projectTypes' | 'projectImpacts' | 'projectBenefits' | 'projectStages' | 'projectDeliverables' | 'projectReviewSections' | 'projectFeasibility'
    | 'projectEstimateClasses' | 'projectOptionTypes' | 'projectRaidTypes' | 'projectSeverity' | 'projectCostCategories' | 'projectResourceTypes' | 'projectRag' | 'projectStatusDimensions';
export type Lists = Record<ListKey, Item[]>;
export interface HNode { id: string; parentId: string; level: string; code: string; name: string; selectable: boolean }
export type Perm = 'view' | 'propose' | 'manage' | 'review' | 'progress' | 'approve' | 'verify' | 'restore' | 'finance';
export interface Reference {
    lists: Lists; metadataLoaded: boolean; stageKeys: string[]; nodes: HNode[];
    groups: Array<{ code: string; name: string }>; categories: Array<{ code: string; name: string; groupCode: string }>;
    currency: string; discountRatePct: number; thisYear: number; testMode: boolean; can: Record<Perm, boolean>;
}
export const usable = (l: Item[]) => l.filter((x) => x.selectable);
export const labelOf = (l: Item[], code: string) => l.find((x) => x.code === code)?.label ?? code;
export const stageCode = (ref: Reference, key: string) => `PST-0${ref.stageKeys.indexOf(key) + 1}`;
export const stageName = (ref: Reference, key: string) => labelOf(ref.lists.projectStages, stageCode(ref, key)) || key;
export const stageNo = (ref: Reference, key: string) => ref.stageKeys.indexOf(key) + 1;

export interface Row {
    id: string; projectNumber: string; name: string; stage: string; status: string; version: number; nodeCode: string; nodeName: string; projectType: string; impact: string; assetType: string;
    desiredYear: number | null; rough: number; approved: number; committed: number; actual: number; currency: string; proposedBy: string; createdAt: string; updatedAt: string;
    health: string; percentComplete: number; spi: number | null; cpi: number | null; openRaid: number; criticalRaid: number; benefits: number; benefitsVerified: number; waitingFor: string;
}

export interface Benefit { code: string; type: string; typeLabel: string; description: string; measure: string; baseline: number | null; target: number | null; unit: string; dueDate: string; status: string; actual: number | null; evidence: string; verifiedByName: string; verifiedAt: string; addedBy: string; addedByName: string }
export const BENEFIT = { claimed: 'PBS-001', verified: 'PBS-002', notAchieved: 'PBS-003' } as const;
export interface Option { code?: string; type: string; label: string; capex: number; annualOpex: number; annualBenefit: number; lifeYears: number; residualValue: number; riskAfter: number; notes: string }
export interface Review { sections: Record<string, string>; feasibility: string; conditions: string; options: Option[]; recommended: string; recommendationReason: string; estimateClass: string; contingencyPct: number; durationMonths: number; reviewedByName?: string; reviewedAt?: string }
export interface Assignment { type: string; name: string; hours: number }
export interface Task { id: string; name: string; stage: string; start: string; end: string; progress: number; owner: string; milestone: boolean; budget: number; category: string; predecessors: Array<{ id: string; lag: number }>; resources: Assignment[] }
export interface StagePlan { stage: string; start: string; end: string }
export interface Baseline { code: string; name: string; at: string; byName: string; tasks: Array<{ id: string; start: string; end: string; budget: number }>; budget: number; finish: string; reason?: string }
export interface Raid { code: string; type: string; title: string; description: string; severity: string; owner: string; dueDate: string; mitigation: string; status: 'open' | 'closed'; closedNote: string; byName: string; at: string; updatedAt: string }
export interface StatusReport { code: string; date: string; overall: string; dimensions: Record<string, string>; summary: string; achievements: string; nextSteps: string; escalations: string; byName: string; at: string }
export interface CostLine { category: string; amount: number; note: string }
export interface CostEntry { code: string; kind: 'commitment' | 'actual'; category: string; amount: number; date: string; reference: string; description: string; byName: string; at: string; reverses: string; reversedBy: string }
export interface Step { level: string; positionTitle: string; status: string; byName: string; at: string; note: string; override?: boolean }
export interface Project {
    id: string; projectNumber?: string; version: number; name: string; stage: string; status: string; nodeId: string; nodeCode: string; nodeName: string; nodePath?: string; assetGroup: string; assetCategory: string; assetTypeLabel: string;
    projectType: string; projectTypeLabel: string; impact: string; impactLabel: string; description: string; estimate: number; desiredYear: number; replacesAsset: string; notes: string; currency: string;
    createdBy: string; createdByName: string; createdAt: string; leadByName?: string; returnReason?: string; benefits: Benefit[]; review?: Review;
    schedule?: { stages: StagePlan[]; tasks: Task[] }; stageDates?: Record<string, { start?: string; end?: string }>; baselines?: Baseline[]; raid?: Raid[]; statusReports?: StatusReport[]; costPlan?: CostLine[]; costEntries?: CostEntry[];
    gate?: { from: string; to: string; requestedByName: string; requestedAt: string; note: string; amount?: number; finance?: { byName: string; at: string; outcome: string; note: string; override?: boolean }; steps?: Step[]; authorityVersion?: number } | null;
    gates?: Array<{ from: string; to: string; decidedByName: string; decidedAt: string; note: string; override?: boolean }>;
    restore?: { version: number; stage: string; requestedByName: string; requestedAt: string; reason: string } | null;
    history: Array<HistoryRow & { version?: number; override?: boolean }>;
}
export interface Deliverable { code: string; label: string; auto: boolean; done: boolean; byName: string; at: string; note: string }
export interface Budget { rough: number; technical: number; approved: number; plan: number; committed: number; actual: number; remaining: number; consumedPct: number; byCategory: Record<string, { committed: number; actual: number }> }
export interface Evm { bac: number; pv: number; ev: number; ac: number; sv: number; cv: number; spi: number | null; cpi: number | null; eac: number; etc: number; vac: number; percentComplete: number; baselined: boolean }
export interface CpmRow { id: string; es: string; ef: string; ls: string; lf: string; float: number; critical: boolean; pushedDays: number }
export interface ResourceRow { name: string; type: string; total: number; peak: number; overWeeks: number; weeks: Array<{ week: string; hours: number; over: boolean }> }
export interface Flags {
    editIdea: boolean; submitIdea: boolean; editBenefits: boolean; verifyBenefits: boolean; editReview: boolean; editPlan: boolean; tick: boolean; costEntry: boolean;
    requestGate: boolean; withdrawGate: boolean; decideGate: boolean; finance: boolean; hold: boolean; resume: boolean; cancel: boolean;
    requestRestore: boolean; decideRestore: boolean; withdrawRestore: boolean; decideWhy: string; override: Record<string, boolean>;
}
export interface Detail {
    project: Project; deliverables: Deliverable[]; budget: Budget;
    analysis: null | { capex: number; contingency: number; budget: number; analysis: Array<{ code: string; lcc: number; npv: number; eac: number; paybackYears: number | null; riskAfter: number }> };
    schedule: null | { cpm: { rows: CpmRow[]; finish: string; criticalIds: string[] }; variance: Array<{ id: string; inBaseline: boolean; startVar: number | null; finishVar: number | null; budgetVar: number | null }>; baseline: string };
    evm: Evm | null; resources: ResourceRow[]; can: Flags; myUid: string;
}
export interface VersionRow { version: number; at: string; byName: string; action: string; note: string; stage: string; status: string; override: boolean }

export const loadReference = () => callBackend<Reference>('/api/org/ast/projects/reference');
export const loadProjects = () => callBackend<{ myUid: string; projects: Row[] }>('/api/org/ast/projects/list');
export const loadProject = (id: string, baseline = '') => callBackend<Detail>('/api/org/ast/projects/get', { id, baseline });
export const projectCall = <T = unknown>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/org/ast/projects/${path}`, body);
