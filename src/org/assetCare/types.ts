import { callBackend } from '../../lib/backend';
import type { CareSettings } from '../../../backend/astCareSpec';
import type { BookValue, Basis, ImpairmentContext, ListItem, ValuationContext, maintenanceView } from '../../../backend/astCareModel';
import type { reliabilityMetrics as _r } from '../../../backend/maintenanceReliabilityCore';

// Asset care, value and retirement on one asset: data returned by /api/org/ast/care/*.

export type Rights = { view: boolean; care: boolean; careApprove: boolean; valueView: boolean; value: boolean; review: boolean; valueApprove: boolean; disposal: boolean; disposalApprove: boolean; setup: boolean };
export interface Step { level: string; title: string; positionCode: string; positionTitle: string; status: string; by: string; byName: string; at: string; note: string; override?: boolean }
export interface RecordView {
    code: string; type: string; status: string; data: Record<string, unknown>; approval: null | { steps?: Step[]; amount?: number; requestedByName?: string; to?: string };
    createdBy: string; createdByName: string; createdAt: string; updatedByName: string; updatedAt: string;
    history: Array<{ at: string; byName: string; action: string; note: string; status: string; override?: boolean }>;
    computed: Record<string, unknown>; edit: boolean; editOverride: boolean; actions: Array<{ key: string; label: string; override: boolean; why?: string }>;
}
export type MaintView = ReturnType<typeof maintenanceView>;
export interface CareView {
    asset: { tag: string; name: string; status: string; className: string; nodeId: string; nodeName: string; workCenterId: string; workCenterCode: string; lifecycle: { code: string; label: string; color: string } | null; criticality: Record<string, unknown> };
    currency: string; rights: Rights; testMode: boolean; myUid: string; settings: CareSettings; live: boolean; records: RecordView[];
    condition: { code: string; grade: number | null; date: string; rul: number; action: string } | null;
    conditionTrend: Array<{ date: string; grade: number | null; rul: number }>;
    custody: { code: string; status: string; custodian: string; from: string; until: string; location: string } | null;
    criticality: { cls: string; risk: unknown; reviewDue: string; ratings: Record<string, number> };
    value: null | {
        basis: Basis | null; basisSource: string; gaps: string[]; book: BookValue | null; measurement: 'cost' | 'revaluation';
        valuation: { code: string; date: string; concluded: number; fvlcd: number; hierarchy: string; purpose: string } | null;
        valuations: Array<{ code: string; date: string; concluded: number }>;
        revaluation: { due: boolean; monthsSince: number | null; nextDue: string; reasons: string[] };
        impairment: { code: string; date: string; verdict: string; text: string; loss: number; reversal: number } | null;
        revenue: null | { costCenter: string; revenue: number | null; note: string; share: number; contribution: number | null; peers: number; weight: number; basis: string };
        cgu: { carrying: number | null; share: number | null }; evidence: Array<{ code: string; text: string }>;
        newValuationContext: ValuationContext; newImpairmentContext: ImpairmentContext;
    };
    maintenance: MaintView | null; maintenanceNote: string; reliability: ReturnType<typeof _r> | null;
    alerts: Array<{ tone: 'warn' | 'danger' | 'info'; text: string; tab: string }>;
    history: Array<{ at: string; byName: string; action: string; note: string; source: string; ref: string }>;
    photos?: Array<{ id: string; kind: string; ref: string; at: string; byName: string; primary: boolean; url: string }>; canPhoto?: boolean;
    label?: { version: number; issuedAt: string; issuedByName: string; state: 'none' | 'install' | 'current' | 'replace'; reason: string; installedAt?: string; installedByName?: string; installOverride?: boolean };
    validation?: { status: 'pending' | 'validated' | 'not_validated'; at: string; byName: string; method: string; override: boolean; labelVersion: number };
    provision?: { code: string; date: string; amount: number | null; ref: string } | null;
    verification?: { campaign: string; doc?: string; at: string; byName: string; status: string } | null;
    transfers?: Array<{ code: string; status: string; to: string; kind: string }>;
}
export interface CareReference { lists: Record<string, ListItem[]> & { loaded: boolean }; settings: CareSettings; users: Array<{ id: string; name: string }>; canSetup: boolean; currency: string }

export const careCall = <T,>(path: string, body: Record<string, unknown> = {}) => callBackend<T>(`/api/org/ast/care/${path}`, body);
export const loadCare = (tag: string) => careCall<CareView>('asset', { tag });
export const loadCareReference = () => careCall<CareReference>('reference');
export const labelOf = (list: ListItem[] | undefined, code: string) => list?.find((x) => x.code === code)?.label ?? code;
export const gradeLabel = (g: number | null | undefined) => (g ? ['', 'Very good', 'Good', 'Fair', 'Poor', 'Very poor'][g] : '');
