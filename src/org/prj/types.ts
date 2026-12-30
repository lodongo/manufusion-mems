import type { Core, ProjectFacts } from '../../shared/projectStats';
import type { CurrencyInfo, CurrencyChoice } from '../../lib/viewCurrency';
import { callBackend } from '../../lib/backend';
import type { PrjListKey, PrjPerm } from '../../../backend/prjSpec';
import type { HNode } from '../astProjects/types';
import type { HomeView } from '../../../backend/prjHome';
import type { Funding } from '../../../backend/prjBudget';
import type { Agile, Method } from '../../shared/projectMethod';

// Project Management (PRJ) client types. Register definitions are shared with the server (backend/prjSpec).

export interface Item { code: string; label: string; category: string; description: string; color: string; selectable: boolean }
export type Lists = Record<PrjListKey, Item[]>;
export interface Settings { weights: Record<string, number>; contractorWeights: Record<string, number>; version: number; updatedByName: string; updatedAt: string }
export interface Reference {
    lists: Lists; metadataLoaded: boolean; phases: string[]; nodes: HNode[]; vendors: Array<{ id: string; name: string }>; users: Array<{ id: string; name: string }>;
    settings: Settings; currency: string; testMode: boolean; myUid: string; can: Record<PrjPerm, boolean>;
}
export interface Row {
    id: string; name: string; phase: string; status: string; nodeCode: string; nodeName: string; source: string; manager: string; sponsor: string; base: number; contingency: number; working: number; currency: string;
    test: boolean; start: string; finish: string; closedAt: string; core: Core; scopes: ProjectFacts['scopes'];
    score: number | null; rating: string; health: string; version: number; updatedAt: string; committed: number; actual: number; percent: number; spi: number | null; cpi: number | null; ltifr: number | null; openNcr: number; overrun: boolean; pendingApprovals: number;
}
export interface Flag { ok: boolean; override: boolean; why?: string }
export interface EntryAction { key: string; label: string; override: boolean; why?: string }
export interface Entry {
    id: string; projectId: string; type: string; code: string; status: string; data: Record<string, unknown>; computed: Record<string, unknown>; createdBy: string; createdByName: string; createdAt: string; updatedBy: string; updatedAt: string;
    approval: null | { steps?: Array<{ level: string; positionTitle: string; status: string; byName: string; at: string; note: string; override?: boolean }>; amount?: number; requestedByName?: string; to?: string };
    history: Array<{ at: string; byName: string; action: string; note: string; status: string; override?: boolean }>; edit: boolean; editOverride: boolean; actions: EntryAction[];
}
export interface Wbs { code: string; name: string; discipline: string; parent: string; budget: number; owner: string }
export interface PTask { id: string; name: string; wbs: string; start: string; end: string; progress: number; owner: string; milestone: boolean; budget: number; predecessors: Array<{ id: string; lag: number }>; resources: Array<{ type: string; name: string; hours: number }> }
export interface Person { uid: string; name: string }
export interface Project {
    id: string; name: string; description: string; nodeId: string; nodeCode: string; nodeName: string; nodePath: string; currency: string; source: { kind: string; id: string }; phase: string; status: string; version: number;
    budget: { base: number; contingency: number; line: string }; charter: Record<string, string>; sponsor: Person | null; manager: Person | null; team: Array<Person & { role: string }>;
    wbs: Wbs[]; schedule: { tasks: PTask[] }; baselines: Array<{ code: string; name: string; at: string; byName: string; finish: string; budget: number; tasks: Array<{ id: string; start: string; end: string; budget: number }> }>;
    checklist: Record<string, Record<string, { done: boolean; note: string; byName: string; at: string }>>; gates: Array<{ from: string; to: string; decidedByName: string; decidedAt: string; note: string; override?: boolean }>;
    gate?: { from: string; to: string; phaseName?: string; stepName?: string; requestedByName: string; requestedAt: string; note: string } | null; restore?: { version: number; phase: string; requestedByName: string; reason: string } | null;
    charterApproval?: { steps?: Array<{ level: string; positionTitle: string; status: string; byName: string; at: string; override?: boolean }>; finance?: { byName: string; line: string; note: string } } | null;
    plan?: { rev: number } | null; planPhase?: string; planNeeded?: boolean;
    phaseDates: Record<string, { start?: string; end?: string }>; lastScore?: { total: number; rating: string; at: string; kind: string }; returnReason?: string; createdByName: string; createdAt: string;
    history: Array<{ at: string; byName: string; action: string; note: string; version?: number; override?: boolean }>;
}
export interface Budget { base: number; contingency: number; contingencyLeft: number; drawn: number; added: number; working: number; wbsBudget: number; committed: number; actual: number; paid: number; otherActual: number; pendingContracts: number; pendingVariations: number; claimsExposure: number; forecast: number; headroom: number; overrun: boolean; retentionHeld: number }
export interface Evm { bac: number; pv: number; ev: number; ac: number; spi: number | null; cpi: number | null; eac: number; vac: number; percentComplete: number; baselined: boolean }
export interface Detail {
    project: Project; entries: Entry[]; budget: Budget; evm: Evm | null; checks: Array<{ code: string; label: string; ok: boolean; required: boolean }>;
    home: HomeView; funding: Funding; method: Method; phases: string[]; /** The step each open phase waits for, with its checks. */ steps: Array<{ phase: string; phaseName: string; control: string; check: string; name: string; checks: Array<{ code: string; label: string; ok: boolean; required: boolean }> }>; agile: Agile;
    schedule: null | { cpm: { rows: Array<{ id: string; es: string; ef: string; float: number; critical: boolean; pushedDays: number }>; finish: string; criticalIds: string[] }; variance: Array<{ id: string; finishVar: number | null }>; baseline: string };
    resources: Array<{ name: string; type: string; total: number; peak: number; overWeeks: number; weeks: Array<{ week: string; hours: number; over: boolean }> }>;
    rights: Record<PrjPerm, boolean> & { isManager: boolean; onTeam: boolean; sponsor: boolean };
    can: Record<'editCharter' | 'editPlan' | 'assign' | 'finance' | 'decide' | 'requestGate' | 'withdrawGate' | 'hold' | 'resume' | 'cancel' | 'requestRestore' | 'decideRestore' | 'withdrawRestore' | 'proposeScore', Flag>;
    scoreFlags: Record<string, Flag>;
    hse: { hours: number; incidents: number; recordable: number; lti: number; fatalities: number; ltifr: number | null; trir: number | null; daysSinceLti: number | null; openIncidents: number; inspectionScore: number | null; inductions: number };
    quality: { ncrOpen: number; ncrMajorOpen: number; ncrTotal: number; itpTotal: number; itpDone: number; itpFirstPassPct: number | null; punchAOpen: number; punchOpen: number; submittalsOpen: number; submittalsRejected: number };
    compliance: { permitsPending: number; permitsRefused: number; expired: string[]; expiring: string[]; disputesOpen: number };
    contracts: Array<{ code: string; title: string; vendor: string; status: string; parent: string; sum: number; revisedSum: number; variations: number; eotDays: number; revisedCompletion: string; grossCertified: number; netCertified: number; paid: number; retentionHeld: number; claimsOpen: number }>;
    benefits: null | Array<{ code: string; description: string; status: string; target: number | null; actual: number | null; unit: string }>;
    users: Array<{ id: string; name: string }>; members: string[]; myUid: string; testMode: boolean;
    kpi: { groups: KpiGroup[]; health: number | null; progress: Progress; risk: RiskBreakdown; nearMiss: NearMiss };
    closure: ClosureRow[]; cost: CostView;
}
export type Rating = 'good' | 'warn' | 'bad' | 'na';
export interface Kpi { code: string; label: string; value: number | null; unit: '%' | 'ratio' | 'days' | 'count' | 'money' | 'score' | 'rate'; rating: Rating; target: string; definition: string }
export interface KpiGroup { group: string; kpis: Kpi[] }
export interface ClosureRow { type: string; label: string; total: number; open: number; closed: number; overdue: number; closureRate: number | null; onTimeRate: number | null; avgDaysToClose: number | null; oldestOpenDays: number | null }
export interface Progress {
    tasks: { total: number; notStarted: number; inProgress: number; completed: number; overdue: number }; milestones: { total: number; done: number; onTime: number; overdue: number };
    taskCompletionRate: number | null; milestoneOnTimeRate: number | null; wbs: Array<{ code: string; name: string; tasks: number; percent: number }>; weeks: Array<{ week: string; completed: number; due: number }>;
    upcoming: Array<{ id: string; name: string; end: string; milestone: boolean; progress: number }>; late: Array<{ id: string; name: string; end: string; milestone: boolean; progress: number; daysLate: number }>;
    log: Array<{ date: string; pv: number; ev: number; ac: number; percent: number; spi: number | null; cpi: number | null }>;
}
export interface RiskBreakdown { heat: number[][]; residual: number[][]; byCategory: Array<{ code: string; label: string; open: number; high: number; closed: number }>; byType: Array<{ code: string; label: string; open: number; closed: number }>; total: number; open: number; high: number; exposure: number; responseReadiness: number | null; closureRate: number | null; top: Array<{ code: string; title: string; score: number; owner: string; due: string }> }
export interface NearMiss { byType: Array<{ code: string; label: string; category: string; count: number }>; nearMisses: number; recordable: number; firstAid: number; ratio: number | null; weeks: Array<{ week: string; near: number; all: number }> }
export interface CostView {
    budget: Budget; utilization: number | null; byWbs: Array<{ code: string; name: string; budget: number; committed: number; actual: number; variance: number }>;
    byContract: Array<{ code: string; title: string; sum: number; revisedSum: number; certified: number; paid: number; retention: number; variationPct: number }>;
    cashflow: Array<{ month: string; paid: number; certified: number; cumPaid: number; cumCertified: number }>; curve: Array<{ month: string; pv: number; ev: number | null; ac: number | null }>;
}
export interface Portfolio {
    view: CurrencyInfo;
    nodes: Array<{ id: string; parentId: string; level: string; code: string; name: string; /** False when only a level below it may be seen. */ open?: boolean }>; ideas: Array<{ id: string; title: string; status: string; nodeId: string; value: number; currency: string; since: string }>;
    projects: Array<{ nodeId: string; kind: string; method: Method; size: string; allocated: number; start: string; finish: string; test: boolean; id: string; name: string; phase: string; status: string; manager: string; currency: string; health: number | null; rag: string; working: number; committed: number; actual: number; forecast: number; variance: number; percent: number; spi: number | null; cpi: number | null;
        tasks: Progress['tasks']; milestonesOverdue: number; openRisks: number; highRisks: number; ltifr: number | null; nearMisses: number; actionsOpen: number; actionsOverdue: number; pendingApprovals: number; score: number | null; value: number | null; urgency: number | null; redKpis: string[]; live: boolean }>;
    totals: { projects: number; live: number; working: number; committed: number; actual: number; forecast: number; tasks: number; tasksOverdue: number; tasksDone: number; tasksInProgress: number; milestonesOverdue: number; highRisks: number; actionsOpen: number; actionsOverdue: number; nearMisses: number; pendingApprovals: number; health: number | null };
    byPhase: Array<{ phase: string; count: number }>; milestones: Array<{ project: string; projectName: string; id: string; name: string; date: string; overdue: boolean }>;
    risks: Array<{ project: string; projectName: string; code: string; title: string; score: number; owner: string; due: string }>; workload: Array<{ name: string; hours: number; actions: number; overdue: number }>;
}

export const loadReference = () => callBackend<Reference>('/api/org/prj/reference');
export const loadProjects = (seen: CurrencyChoice) => callBackend<{ projects: Row[]; myUid: string; today: string; testMode: boolean; view: CurrencyInfo }>('/api/org/prj/list', { ...seen });
export const loadProject = (id: string, baseline = '') => callBackend<Detail>('/api/org/prj/get', { id, baseline });
export const prjCall = <T = unknown>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/org/prj/${path}`, body);
export const labelOf = (l: Item[] | undefined, code: string) => l?.find((x) => x.code === code)?.label ?? code;
export const phaseName = (ref: Reference, key: string) => labelOf(ref.lists.prjPhases, `PPH-0${ref.phases.indexOf(key) + 1}`) || key;
export const usable = (l: Item[]) => l.filter((x) => x.selectable);
