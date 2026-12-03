import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert } from '../../components/ui';
import { Badge, Button, TextArea } from '../../admin/kit';

// Shared pieces of Asset Strategy & Planning: types, formatting, the decision panel (reason + confirmation on every
// decision, as the backend requires) and the record history.

export interface CritFactor { code: string; kind: 'consequence' | 'likelihood' | 'detection' | 'mitigation'; group: string; name: string; question: string; levels: string[]; weight: number; hse?: boolean; operational?: boolean }
export interface Settings { thresholds: { A: number; B: number; C: number }; hseOverride: boolean; reviewMonths: Record<'A' | 'B' | 'C' | 'D', number>; discountRatePct: number; escalationPct: number; forecastYears: number; version: number }
export interface Overview {
    settings: Settings;
    currency: string;
    can: { view: boolean; manage: boolean; approve: boolean; setup: boolean; finance: boolean };
    counts: { assets: number; assessed: number; reviewOverdue: number; classA: number; critPending: number; needsOpen: number; needsPending: number; plans: number; plansPending: number; casesPending: number; capitalApproved: number };
    strategy: { status: string; approvedVersion: number } | null;
    reference: {
        factors: CritFactor[];
        strategies: Array<{ code: string; label: string; note: string }>;
        needTypes: Array<{ code: string; label: string; weight: number }>;
        optionTypes: Array<{ code: string; label: string }>;
        disposalRoutes: string[];
    };
}
export interface HistoryRow { at: string; byName: string; action: string; note: string }

export const loadOverview = () => callBackend<Overview>('/api/org/ast/planning/overview');

export const money = (n: number | null | undefined, cur: string, compact = false) => {
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, notation: compact ? 'compact' : 'standard', maximumFractionDigits: compact ? 1 : 0 }).format(n); }
    catch { return `${cur} ${Math.round(n).toLocaleString()}`; }
};
export const fmtDate = (iso: string) => (iso ? new Date(iso).toLocaleDateString() : '');

export const STATUS: Record<string, { label: string; tone: 'brand' | 'warn' | 'danger' | 'muted' }> = {
    not_assessed: { label: 'Not assessed', tone: 'muted' },
    none: { label: 'No plan', tone: 'muted' },
    draft: { label: 'Draft', tone: 'muted' },
    submitted: { label: 'Awaiting screening', tone: 'warn' },
    pending_review: { label: 'Awaiting review', tone: 'warn' },
    pending_approval: { label: 'Awaiting approval', tone: 'warn' },
    finance_review: { label: 'Finance review', tone: 'warn' },
    returned: { label: 'Returned', tone: 'danger' },
    rejected: { label: 'Rejected', tone: 'danger' },
    accepted: { label: 'Accepted', tone: 'brand' },
    in_appraisal: { label: 'In appraisal', tone: 'warn' },
    approved: { label: 'Approved', tone: 'brand' },
    cancelled: { label: 'Cancelled', tone: 'muted' },
    active: { label: 'In progress', tone: 'brand' },
    gate_review: { label: 'Gate approval', tone: 'warn' },
    gate_finance: { label: 'Finance review', tone: 'warn' },
    gate_approval: { label: 'Budget approval', tone: 'warn' },
    on_hold: { label: 'On hold', tone: 'muted' },
    closed: { label: 'Closed', tone: 'brand' },
    restore_pending: { label: 'Restore pending', tone: 'warn' },
    in_project: { label: 'In Project Management', tone: 'brand' },
};
export const StatusBadge = ({ status }: { status: string }) => <Badge tone={STATUS[status]?.tone ?? 'muted'}>{STATUS[status]?.label ?? status}</Badge>;

export const CLASS_TEXT: Record<string, string> = { A: 'A · Critical', B: 'B · High', C: 'C · Medium', D: 'D · Low' };
export function ClassChip({ cls }: { cls: string }) {
    if (!cls) return <span className='text-xs text-muted'>—</span>;
    const tone = cls === 'A' ? 'bg-danger text-white' : cls === 'B' ? 'bg-amber-500 text-white' : cls === 'C' ? 'bg-sky-600 text-white' : 'bg-slate-500 text-white';
    return <span className={`inline-flex min-w-7 items-center justify-center rounded-md px-1.5 py-0.5 text-xs font-bold ${tone}`} title={CLASS_TEXT[cls]}>{cls}</span>;
}

export function Panel({ title, note, children, action }: { title: string; note?: string; children?: ReactNode; action?: ReactNode }) {
    return <section className='rounded-xl border border-line bg-panel p-3'>
        <div className='flex items-start justify-between gap-2'>
            <div className='min-w-0'><h2 className='text-sm font-semibold text-ink'>{title}</h2>{note && <p className='text-xs text-muted'>{note}</p>}</div>
            {action}
        </div>
        {children && <div className='mt-2 space-y-3'>{children}</div>}
    </section>;
}

export interface DecisionAction { key: string; label: string; variant?: 'primary' | 'secondary' | 'danger'; reason?: 'required' | 'optional'; confirm?: string; extra?: ReactNode; extraValue?: () => Record<string, unknown>; valid?: () => string; /** Available only through the test-mode / super-admin override: shown with a blue border. */ override?: boolean }
export const OVERRIDE = 'border-2 border-blue-500';

/** One decision at a time: choose it, give the reason (when required), tick the confirmation, then send. */
export function Decision({ actions, run, overrideNote = 'Blue-outlined actions are available only through the test-mode override and are logged.' }: { actions: DecisionAction[]; run: (key: string, body: Record<string, unknown>) => Promise<void>; overrideNote?: string }) {
    const [open, setOpen] = useState('');
    const [reason, setReason] = useState('');
    const [ok, setOk] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    if (!actions.length) return null;
    const a = actions.find((x) => x.key === open);
    const send = async () => {
        if (!a) return;
        setError('');
        if (a.reason === 'required' && reason.trim().length < 10) return setError('Give the reason (at least 10 characters).');
        if (a.confirm && !ok) return setError('Tick the confirmation first.');
        const invalid = a.valid?.();
        if (invalid) return setError(invalid);
        setBusy(true);
        try {
            await run(a.key, { reason: reason.trim(), note: reason.trim(), confirmed: ok, ...(a.extraValue?.() ?? {}) });
            setOpen(''); setReason(''); setOk(false);
        } catch (err) { setError(err instanceof Error ? err.message : 'The action failed.'); } finally { setBusy(false); }
    };
    return <div className='space-y-3'>
        {!a && <div className='flex flex-wrap gap-2'>{actions.map((x) => <Button key={x.key} variant={x.variant ?? 'primary'} testOverride={x.override} onClick={() => { setOpen(x.key); setError(''); }}>{x.label}</Button>)}</div>}
        {!a && actions.some((x) => x.override) && <p className='text-xs text-muted'>{overrideNote}</p>}
        {a && <div className={`space-y-3 rounded-xl p-3 ${a.override ? OVERRIDE : 'border border-line'}`}>
            <p className='text-sm font-semibold text-ink'>{a.label}</p>
            {a.extra}
            {a.reason && <TextArea id={'decision-' + a.key} label={a.reason === 'required' ? 'Reason (required)' : 'Note (optional)'} rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}
            {a.confirm && <label className='flex items-start gap-2 text-sm text-ink'><input type='checkbox' className='mt-1' checked={ok} onChange={(e) => setOk(e.target.checked)} />{a.confirm}</label>}
            {error && <Alert tone='error'>{error}</Alert>}
            <div className='flex gap-2'>
                <Button className='flex-1' variant={a.variant === 'danger' ? 'danger' : 'primary'} busy={busy} onClick={send}>Confirm</Button>
                <Button variant='secondary' onClick={() => { setOpen(''); setError(''); }}>Cancel</Button>
            </div>
        </div>}
    </div>;
}

export function History({ rows }: { rows: HistoryRow[] }) {
    const [open, setOpen] = useState(false);
    if (!rows?.length) return null;
    return <section className='rounded-xl border border-line bg-panel p-3'>
        <button type='button' onClick={() => setOpen(!open)} className='flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-ink'>
            {open ? <ChevronDown className='h-4 w-4' /> : <ChevronRight className='h-4 w-4' />}History ({rows.length})
        </button>
        {open && <ol className='mt-1 space-y-1'>{[...rows].reverse().map((h, i) => <li key={i} className='text-xs text-soft'><span className='text-ink'>{h.action}</span> · {h.byName} · {new Date(h.at).toLocaleString()}{h.note ? ` · ${h.note}` : ''}</li>)}</ol>}
    </section>;
}
