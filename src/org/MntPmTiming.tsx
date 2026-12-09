import { Clock } from 'lucide-react';
import { Alert, Field } from '../components/ui';
import { pmTimeCheck, toZoneInput, type PmTimeForm, type PmTimeMode, type PmTimeWindow } from '../shared/pmTimeEntry';

const MIN = 60000;

const MODES: Array<[PmTimeMode, string]> = [['timestamp', 'Now'], ['start_end', 'Start & end'], ['start_duration', 'Start & duration'], ['end_duration', 'End & duration']];

/** Actual time entry for a PM task: now, or corrected start/end/duration (also in the past) within the schedule window. */
export default function MntPmTiming({ value, onChange, zone, window, now, recordedStart, allowNow = true, stamp }: {
    value: PmTimeForm; onChange: (v: PmTimeForm) => void; zone: string; window: PmTimeWindow; now: number; recordedStart: string; allowNow?: boolean; stamp: (v: unknown) => string;
}) {
    const modes = MODES.filter(([m]) => allowNow || m !== 'timestamp');
    const check = pmTimeCheck(value, { zone, window, now });
    const min = window ? toZoneInput(Date.parse(window.start), zone) : undefined;
    const maxEnd = toZoneInput(Math.min(now, window ? Date.parse(window.end) : now), zone);
    const recorded = Date.parse(recordedStart);
    const touched = value.mode !== 'timestamp' && (value.start || value.end) && (value.mode === 'start_end' || value.minutes);
    return (
        <div className="space-y-3">
            <div role="group" aria-label="How to record the actual time" className="grid grid-cols-2 gap-2">
                {modes.map(([m, label]) => (
                    <button key={m} type="button" aria-pressed={value.mode === m} onClick={() => onChange({ ...value, mode: m })}
                        className={'min-h-11 rounded-xl border px-2 text-sm font-medium ' + (value.mode === m ? 'border-brand bg-brand/10 text-brand' : 'border-line')}>{label}</button>
                ))}
            </div>
            {window
                ? <p className="flex items-start gap-2 rounded-xl border border-line bg-page p-2 text-xs"><Clock size={14} aria-hidden className="mt-0.5 shrink-0" /><span>Allowed {window.label} schedule window: <b>{stamp(window.start)}</b> → <b>{stamp(window.end)}</b> ({zone}). Past times inside it are accepted.</span></p>
                : value.mode !== 'timestamp' && <Alert tone="warn">The schedule window of this occurrence is unknown; record the end now instead.</Alert>}
            {value.mode === 'timestamp' && <div className="rounded-xl border border-line bg-page p-3"><p className="text-xs text-soft">Actual end</p><p className="text-lg font-semibold">{stamp(new Date(now).toISOString())}</p><p className="text-xs text-soft">Actual start: {stamp(recordedStart)}</p></div>}
            {(value.mode === 'start_end' || value.mode === 'start_duration') && <Field label="Actual start *" type="datetime-local" min={min} max={maxEnd} value={value.start} onChange={(e) => onChange({ ...value, start: e.target.value })} hint={`Recorded start ${stamp(recordedStart)}`} />}
            {(value.mode === 'start_end' || value.mode === 'end_duration') && <Field label="Actual end *" type="datetime-local" min={min} max={maxEnd} value={value.end} onChange={(e) => onChange({ ...value, end: e.target.value })} />}
            {(value.mode === 'start_duration' || value.mode === 'end_duration') && <Field label="Actual duration (minutes) *" type="number" min={1} max={525600} step={1} inputMode="numeric" value={value.minutes} onChange={(e) => onChange({ ...value, minutes: e.target.value })} />}
            {value.mode !== 'timestamp' && touched && (check.error
                ? <p role="alert" className="text-sm text-red-600">{check.error}</p>
                : <div className="rounded-xl border border-emerald-600/40 bg-emerald-600/5 p-2 text-sm">
                    <p className="font-medium">{stamp(new Date(check.start).toISOString())} → {stamp(new Date(check.end).toISOString())} · {check.minutes} min</p>
                    {Number.isFinite(recorded) && Math.floor(recorded / MIN) !== check.start / MIN && <p className="text-xs text-soft">Start corrected from the recorded {stamp(recordedStart)}; both are kept in the audit trail.</p>}
                </div>)}
        </div>
    );
}
