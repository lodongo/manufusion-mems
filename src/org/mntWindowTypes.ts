import type { GanttSettings, PlanActivity, Scheduled } from '../shared/maintenanceWindowPlan';
import { localParts } from '../shared/maintenanceWindowPlan';

export type InsightActivity = PlanActivity & { canAllocate?:boolean; scopeDates?:string[]; dueDate: string; fixedTime: boolean; pm: boolean; steps?: string[]; stepHours?: number[]; stepsDone?: Array<{ index: number; minutes: number; name: string; at: string }>; stepChecksRequired?: boolean; dependsOn?: string[]; performers?: string[]; actualStart?: string; actualEnd?: string; reconciled?: boolean; verifiedAt?: string; verifiedBy?: string };
export type InsightSpan = { start: string; end: string };
export type InsightPerson = {
    id: string; name: string; group: string; groupId?:string;
    days: Record<string, { shiftHours: number | null; loadableHours: number | null; spans: InsightSpan[]; leave: boolean; configured: boolean }>;
    other: Array<InsightSpan & { windowId: string; woCode: string }>;
};
export type InsightOrder = { code: string; title: string; status: string; source: string; priority: string; scheduledStart: string; scheduledEnd: string; tasks: number; done: number; windowIds: string[]; executed?: number; reconciled?: number; verified?: number; safetySigned?: boolean; breakIns?: Array<{ code: string; title: string; status: string; workflowLabel: string; executed: boolean; taskId: string }> };
export type WindowInsight = {
    kind: 'execution' | 'weekly'; id: string; title: string; status: string; timeZone: string; weekStart: string; days: string[];
    start: string; end: string; durationHours: number | null;
    equipment: { id: string; code: string; name: string; days: Record<string, { availableHours: number | null; basis: string }>; other: Array<InsightSpan & { windowId: string; title: string }> };
    orders: InsightOrder[]; activities: InsightActivity[]; people: InsightPerson[];
    childWindows: Array<InsightSpan & { id: string; status: string }>;
    settings: GanttSettings; settingsVersion: number; canReschedule: boolean; canSchedule: boolean; canConfigure: boolean; canVerify?: boolean; canBookBreakIn?: boolean; me?: string; rules: { reschedule: string };
};

/** The planning scenario shared by the Gantt and the loading tabs. */
export type Scenario = {
    settings: GanttSettings;
    scheduled: Scheduled[];
    overlapKeys: Map<string, { person: string; other: string; minutes: number }[]>;
    critical: Set<string>;
    float: Record<string, number>;
    criticalPeople: string[];
    /** Critical chain from the earliest critical activity to the finish. */
    chain: string[];
    finish: number;
    edits: Record<string, number>;
    changes: Scheduled[];
};

export const fmtH = (h: number) => (Math.round(h * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' h';
export const clock = (ms: number, zone: string) => { const m = localParts(ms, zone).minute; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
export const dayLabel = (day: string, style: 'short' | 'long' = 'short') =>
    new Intl.DateTimeFormat(undefined, style === 'short' ? { weekday: 'short', day: '2-digit', timeZone: 'UTC' } : { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'));
export const monthDay = (day: string) => new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(day + 'T00:00:00Z'));
/** Statuses that mean the activity has started or finished: it can no longer be moved. */
export const STARTED = ['in_progress', 'completed', 'partial', 'not_executed'];
