import { useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { callBackend } from '../lib/backend';
import { Alert, SelectField } from '../components/ui';
import { Button, TextArea, useLoad } from '../admin/kit';

// Lifecycle status of one asset (ISO 55001 lifecycle stage), and the maker-checker request to change it.
// The statuses are universal: MEMS admin maintains them; the organization only proposes and approves changes.

export interface LifecycleStatusRef {
    code: string; label: string; phase: string; description: string; color: string; active: boolean;
    inAssetBase: boolean; systemOnly: boolean; registerDefaults: string[]; allowedNext: string[]; iso: string;
}
export interface LifecycleReference {
    phases: Array<{ code: string; label: string; iso: string; hint: string }>;
    statuses: LifecycleStatusRef[];
    principles: Array<{ code: string; label: string; group: string; description: string; iso: string }>;
    loaded: boolean;
}

export const loadLifecycleReference = () => callBackend<LifecycleReference>('/api/org/assets/lifecycle/reference');

const REGISTERED = ['active', 'change_pending', 'disposal_pending', 'lifecycle_pending', 'validation_pending', 'disposed'];

/** Same rule as the server: an approved lifecycle status, else the default for the register status. */
export function lifecycleOf(asset: { status: string; lifecycleStatus?: string }, statuses: LifecycleStatusRef[]): LifecycleStatusRef | null {
    const byDefault = statuses.find((x) => x.registerDefaults.includes(asset.status)) || null;
    if (asset.status === 'disposed') return byDefault;
    if (!REGISTERED.includes(asset.status)) return null;
    return statuses.find((x) => x.code === asset.lifecycleStatus) || byDefault;
}

export function LifecycleChip({ status }: { status: LifecycleStatusRef | null }) {
    if (!status) return <span className='text-xs text-muted'>Not registered yet</span>;
    return <span className='inline-flex min-w-0 items-center gap-1.5 text-sm text-ink'>
        <span aria-hidden className='h-2.5 w-2.5 shrink-0 rounded-full' style={{ background: status.color }} />
        <span className='min-w-0 break-words'>{status.label}</span>
    </span>;
}

export default function AssetLifecycleControl({ asset, canEdit, onChanged }: {
    asset: { tag: string; status: string; lifecycleStatus?: string; pending: Record<string, unknown> | null };
    canEdit: boolean;
    onChanged: () => void;
}) {
    const ref = useLoad(loadLifecycleReference, []);
    const [open, setOpen] = useState(false);
    const [target, setTarget] = useState('');
    const [reason, setReason] = useState('');
    const [checked, setChecked] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    if (!ref.data) return ref.error ? <p className='mt-3 text-xs text-muted'>Lifecycle status is not available right now.</p> : null;
    const statuses = ref.data.statuses;
    const current = lifecycleOf(asset, statuses);
    const phase = ref.data.phases.find((p) => p.code === current?.phase);
    const targets = (current?.allowedNext ?? []).map((c) => statuses.find((x) => x.code === c)).filter((x): x is LifecycleStatusRef => !!x && x.active && !x.systemOnly);
    const chosen = targets.find((x) => x.code === target);
    const pendingTo = asset.status === 'lifecycle_pending' ? String(asset.pending?.lifecycleLabel ?? '') : '';
    const reasonOk = reason.trim().length >= 10;

    const submit = async () => {
        setError('');
        if (!chosen) return setError('Choose the new lifecycle status.');
        if (!reasonOk) return setError('Give the reason for the change (at least 10 characters).');
        if (!checked) return setError('Tick the confirmation first.');
        setBusy(true);
        try {
            await callBackend('/api/org/assets/action', { tag: asset.tag, action: 'request_lifecycle', lifecycleStatus: chosen.code, note: reason.trim(), confirmed: true });
            setOpen(false); setTarget(''); setReason(''); setChecked(false);
            onChanged();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not send the request.');
        } finally {
            setBusy(false);
        }
    };

    return <section aria-label='Lifecycle status' className='mt-3 space-y-2 rounded-xl border border-line p-3'>
        <div className='flex flex-wrap items-start justify-between gap-2'>
            <div className='min-w-0'>
                <p className='text-xs text-muted'>Lifecycle status{phase ? ` · ${phase.label} phase` : ''}</p>
                <LifecycleChip status={current} />
                {pendingTo && <p className='mt-1 flex items-center gap-1 text-xs text-warn'>Awaiting approval <ArrowRight aria-hidden className='h-3 w-3' /> {pendingTo}</p>}
                {current && <p className='mt-1 text-xs text-muted'>{current.iso}</p>}
            </div>
            {asset.status === 'active' && canEdit && targets.length > 0 && !open &&
                <Button variant='secondary' onClick={() => setOpen(true)}><RefreshCw className='h-4 w-4' />Change lifecycle status</Button>}
        </div>
        {open && <div className='space-y-3 border-t border-line pt-3'>
            <SelectField id={'lifecycle-target-' + asset.tag} label='New lifecycle status' value={target} onChange={(e) => setTarget(e.target.value)}
                hint='Only the next statuses allowed from the current one are listed.'>
                <option value=''>Choose…</option>
                {targets.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
            </SelectField>
            {chosen && <p className='text-xs text-soft'>{chosen.description}{chosen.inAssetBase ? '' : ' This status is outside the asset base.'}</p>}
            <TextArea id={'lifecycle-reason-' + asset.tag} label='Reason for the change (required)' rows={3} maxLength={300} value={reason}
                onChange={(e) => setReason(e.target.value)} error={reason && !reasonOk ? 'At least 10 characters.' : undefined} />
            <label className='flex items-start gap-2 text-sm text-ink'>
                <input type='checkbox' className='mt-1' checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                I confirm the asset's physical state matches the new status. Another approver must agree before it applies.
            </label>
            {error && <Alert tone='error'>{error}</Alert>}
            <div className='flex gap-2'>
                <Button className='flex-1' busy={busy} disabled={!chosen || !reasonOk || !checked} onClick={submit}>Send for approval</Button>
                <Button variant='secondary' onClick={() => { setOpen(false); setError(''); }}>Cancel</Button>
            </div>
        </div>}
    </section>;
}
