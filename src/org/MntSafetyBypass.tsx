import { useState } from 'react';
import { ShieldOff } from 'lucide-react';
import { Alert, Field, TextArea } from '../components/ui';
import { Button, Card, Spinner, useLoad } from '../admin/kit';
import { callBackend } from '../lib/backend';

type Status = {
    available: boolean; active: boolean; appliesToMe: boolean; testModeExpiresAt: string; maxHours: number; phrase: string;
    state: { enabled: boolean; expiresAt: string; reason: string; by: string; name: string; at: string; version: number };
};
const API = '/api/org/mnt/safety-bypass';
const when = (v: string) => (v ? new Date(v).toLocaleString() : '—');

// One status request per 30 s for the whole page (the banner and the forms share it). The server decides; this only
// stops the screens from blocking what the server would accept while the bypass applies to the signed-in user.
let cached: { at: number; promise: Promise<Status> } | null = null;
const loadStatus = () => {
    if (!cached || Date.now() - cached.at > 30000) cached = { at: Date.now(), promise: callBackend<Status>(`${API}/status`, {}).catch((e) => { cached = null; throw e; }) };
    return cached.promise;
};
/** Whether the test-mode safety bypass applies to the signed-in user right now (super admin, test mode, in force). */
export function useSafetyBypass(): { applies: boolean; active: boolean; expiresAt: string } {
    const { data } = useLoad(loadStatus, []);
    return { applies: !!data?.appliesToMe, active: !!data?.active, expiresAt: data?.state.expiresAt ?? '' };
}

/** Red banner on work orders while the test-mode safety bypass is in force, or when it was applied to this order. */
export default function MntSafetyBypassBanner({ applied }: { applied?: { at?: string; name?: string; rules?: string[] } | null }) {
    const { data } = useLoad(loadStatus, []);
    if (!data?.active && !applied?.at) return null;
    return (
        <div role="alert" className="space-y-1 rounded-xl border-2 border-red-600 bg-red-600/10 p-3 text-sm">
            {applied?.at && <p className="flex items-start gap-2"><ShieldOff size={18} aria-hidden className="mt-0.5 shrink-0 text-red-600" /><span><b>Safety checks of this work order were bypassed in test mode</b> on {when(applied.at)}{applied.name ? ` by ${applied.name}` : ''}{applied.rules?.length ? `: ${applied.rules.map((r) => r.replace('mnt.safety_bypass.', '').replace(/[._]/g, ' ')).join(', ')}` : ''}. Not valid for real work.</span></p>}
            {data?.active && <p className="flex items-start gap-2"><ShieldOff size={18} aria-hidden className="mt-0.5 shrink-0 text-red-600" />
            <span><b>Test mode: safety gates of assessment and planning are bypassed</b> until {when(data.state.expiresAt)}{data.appliesToMe ? ' for your requests' : ' for the organization super admin'}. Every bypassed gate is audited. Window safety prerequisites (isolation, permits) and safety sign-off are never bypassed.</span></p>}
        </div>
    );
}

/** Setup: switch the temporary safety-gate bypass on or off (organization super admin, MEMS test mode only). */
export function SafetyBypassSetup() {
    const { data, loading, error, reload } = useLoad(() => callBackend<Status>(`${API}/status`, {}), []);
    const [hours, setHours] = useState('4'), [reason, setReason] = useState(''), [phrase, setPhrase] = useState('');
    const [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [tried, setTried] = useState(false);
    if (loading && !data) return <Spinner />;
    if (error || !data) return <Alert tone="error">{error || 'The safety bypass could not be loaded.'}</Alert>;
    const h = Number(hours), reasonOk = reason.trim().length >= 10;
    const hoursOk = Number.isInteger(h) && h >= 1 && h <= data.maxHours, phraseOk = phrase.trim() === data.phrase;
    const set = async (enabled: boolean) => {
        setTried(true); setFailure('');
        if (!reasonOk || (enabled && (!hoursOk || !phraseOk))) return;
        setBusy(true);
        try {
            await callBackend(`${API}/set`, { enabled, hours: h, reason: reason.trim(), phrase: phrase.trim(), expectedVersion: data.state.version });
            setReason(''); setPhrase(''); setTried(false); reload();
        } catch (e) { setFailure(e instanceof Error ? e.message : 'The change was refused.'); } finally { setBusy(false); }
    };
    return (
        <Card className="space-y-3" aria-label="Test-mode safety bypass">
            <div className="flex items-start gap-2">
                <ShieldOff size={20} aria-hidden className="mt-0.5 shrink-0 text-red-600" />
                <div>
                    <h2 className="font-semibold">Test-mode safety bypass</h2>
                    <p className="text-sm text-soft">Temporarily relaxes the safety gates of work order assessment and planning (incomplete equipment task safety, LOTO and live-work risk and permit rules, intolerable residual risk, the task risk review). It works only while MEMS test mode is in force, only for the organization super admin's own requests, and ends on its own. Execution, isolation, window safety prerequisites and safety sign-off are never relaxed.</p>
                </div>
            </div>
            {data.active
                ? <Alert tone="error">In force until {when(data.state.expiresAt)} · switched on by {data.state.name} · {data.state.reason}</Alert>
                : <p className="text-sm">Currently <b>off</b>{data.state.at ? ` · last change ${when(data.state.at)} by ${data.state.name}` : ''}.</p>}
            {!data.available && !data.active && <Alert tone="info">Available only to the organization super admin while MEMS test mode is switched on for this organization.</Alert>}
            {data.available && (
                <div className="space-y-3 border-t border-line pt-3">
                    {!data.active && <Field label={`Duration (hours, 1–${data.maxHours}) *`} type="number" inputMode="numeric" min={1} max={data.maxHours} step={1} value={hours} error={tried && !hoursOk ? `Choose 1 to ${data.maxHours} hours.` : undefined} hint={data.testModeExpiresAt ? `Never beyond test mode, which ends ${when(data.testModeExpiresAt)}` : undefined} onChange={(e) => setHours(e.target.value)} />}
                    <TextArea label="Reason *" rows={3} maxLength={500} value={reason} error={tried && !reasonOk ? 'At least 10 characters.' : undefined} hint={`${reason.trim().length}/500 · recorded in the audit trail`} onChange={(e) => setReason(e.target.value)} />
                    {!data.active && <Field label={`Type ${data.phrase} to confirm *`} value={phrase} autoComplete="off" error={tried && !phraseOk ? `Type ${data.phrase}.` : undefined} onChange={(e) => setPhrase(e.target.value)} />}
                    {failure && <Alert tone="error">{failure}</Alert>}
                    {data.active
                        ? <Button variant="secondary" busy={busy} onClick={() => set(false)}>Switch the bypass off now</Button>
                        : <Button busy={busy} onClick={() => set(true)}><ShieldOff size={16} />Bypass safety gates for {hoursOk ? h : '…'} hour{h === 1 ? '' : 's'}</Button>}
                </div>
            )}
            {!data.available && data.active && <p className="text-xs text-soft">Only the organization super admin, in test mode, can switch it off early; it ends on its own at the time shown.</p>}
        </Card>
    );
}
