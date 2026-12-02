import { callBackend } from '../../lib/backend';
import type { HistoryRow } from '../astPlanning/common';

// Shared types of Asset Acquisition & Projects.

export interface Stage { code: string; n: number; label: string; short: string; purpose: string; deliverables: Array<{ code: string; label: string }>; built: boolean }
export interface MetaItem { code: string; label: string; category: string; description: string; color: string; selectable?: boolean }
export interface Reference {
    stages: Stage[];
    technicalSections: Array<{ code: string; label: string; hint: string }>;
    estimateClasses: Array<{ code: string; label: string; accuracy: string; contingency: number }>;
    optionTypes: Array<{ code: string; label: string }>;
    types: MetaItem[]; impacts: MetaItem[]; benefits: MetaItem[]; metadataLoaded: boolean;
    groups: Array<{ code: string; name: string }>; categories: Array<{ code: string; name: string; groupCode: string }>;
    costCenters: Array<{ id: string; code: string; name: string }>;
    currency: string; discountRatePct: number; thisYear: number;
    can: { propose: boolean; manage: boolean; approve: boolean; finance: boolean };
}
export interface Row { id: string; name: string; stage: string; status: string; nodeCode: string; nodeName: string; projectType: string; impact: string; assetType: string; desiredYear: number | null; rough: number; approved: number; committed: number; actual: number; currency: string; proposedBy: string; createdAt: string; updatedAt: string; waitingFor: string }

export interface Option { code?: string; type: string; label: string; capex: number; annualOpex: number; annualBenefit: number; lifeYears: number; residualValue: number; riskAfter: number; notes: string }
export interface Review { sections: Record<string, string>; feasibility: string; conditions: string; options: Option[]; recommended: string; recommendationReason: string; estimateClass: string; contingencyPct: number; durationMonths: number; reviewedByName?: string; reviewedAt?: string; discountRatePct?: number }
export interface StagePlan { stage: string; start: string; end: string }
export interface Task { id: string; name: string; stage: string; start: string; end: string; progress: number; owner: string; dependsOn: string }
export interface Step { level: string; positionTitle: string; status: string; byName: string; at: string; note: string }
export interface Project {
    id: string; name: string; stage: string; status: string; nodeId: string; nodeCode: string; nodeName: string; assetGroup: string; assetCategory: string; assetTypeLabel: string;
    projectType: string; projectTypeLabel: string; impact: string; impactLabel: string; benefitTypes: string[]; benefitLabels: string[]; description: string; benefits: string; estimate: number;
    desiredYear: number; replacesAsset: string; notes: string; currency: string; createdBy: string; createdByName: string; createdAt: string; leadByName?: string; returnReason?: string;
    review?: Review; schedule?: { stages: StagePlan[]; tasks: Task[] }; stageDates?: Record<string, { start?: string; end?: string }>;
    gate?: { from: string; to: string; requestedByName: string; requestedAt: string; note: string; amount?: number; finance?: { byName: string; at: string; outcome: string; note: string }; steps?: Step[]; authorityVersion?: number } | null;
    gates?: Array<{ from: string; to: string; decidedByName: string; decidedAt: string; note: string }>;
    history: HistoryRow[];
}
export interface Deliverable { code: string; label: string; auto: boolean; done: boolean; byName: string; at: string; note: string }
export interface Budget { rough: number; technical: number; approved: number; committed: number; actual: number; remaining: number; consumedPct: number }
export interface Flags { editIdea: boolean; submitIdea: boolean; editReview: boolean; editSchedule: boolean; tick: boolean; requestGate: boolean; withdrawGate: boolean; decideGate: boolean; decideWhy: string; finance: boolean; hold: boolean; resume: boolean; cancel: boolean }
export interface Detail { project: Project; deliverables: Deliverable[]; budget: Budget; analysis: null | { capex: number; contingency: number; budget: number; analysis: Array<{ code: string; lcc: number; npv: number; eac: number; paybackYears: number | null; riskAfter: number }> }; can: Flags; myUid: string }

export const loadReference = () => callBackend<Reference>('/api/org/ast/projects/reference');
export const loadProjects = () => callBackend<{ myUid: string; projects: Row[] }>('/api/org/ast/projects/list');
export const loadProject = (id: string) => callBackend<Detail>('/api/org/ast/projects/get', { id });
