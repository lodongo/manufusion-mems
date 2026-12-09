import { localParts, zonedEpoch } from './maintenanceWindowPlan';

/** PM actual-time entry: pure helpers shared by the task dialogs and tests (the server re-validates every value). */
export type PmTimeMode = 'timestamp' | 'start_end' | 'start_duration' | 'end_duration';
export type PmTimeForm = { mode: PmTimeMode; start: string; end: string; minutes: string };
export type PmTimeWindow = { start: string; end: string; label: string } | null;

const MIN = 60000;
const pad = (n: number) => String(n).padStart(2, '0');
/** Plant-local "YYYY-MM-DDTHH:MM" for a datetime-local input (the plant zone, not the device zone). */
export const toZoneInput = (ms: number, zone: string) => { if (!Number.isFinite(ms)) return ''; const p = localParts(ms, zone); return `${p.day}T${pad(Math.floor(p.minute / 60))}:${pad(p.minute % 60)}`; };
export const fromZoneInput = (v: string, zone: string) => {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(v.trim());
    return m ? zonedEpoch(m[1], Number(m[2]) * 60 + Number(m[3]), zone) : NaN;
};

export const pmTimeForm = (startedAt: string, now: number, zone: string, mode: PmTimeMode = 'timestamp'): PmTimeForm =>
    ({ mode, start: toZoneInput(Date.parse(startedAt), zone), end: toZoneInput(now, zone), minutes: '' });

/**
 * Client checks mirroring the server rule: start + end, start + duration or end + duration, minute precision,
 * end after start, not in the future, inside the occurrence's schedule window (hourly, shift, daily or weekly).
 */
export function pmTimeCheck(f: PmTimeForm, ctx: { zone: string; window: PmTimeWindow; now: number }): { start: number; end: number; minutes: number; error: string } {
    const bad = (error: string) => ({ start: NaN, end: NaN, minutes: 0, error });
    if (f.mode === 'timestamp') return { start: NaN, end: ctx.now, minutes: 0, error: '' };
    const w = ctx.window, ws = w ? Date.parse(w.start) : NaN, we = w ? Date.parse(w.end) : NaN;
    if (!Number.isFinite(ws) || !Number.isFinite(we)) return bad('The schedule window of this occurrence is unknown; record the end now instead.');
    const mins = Number(f.minutes), minsOk = f.minutes.trim() !== '' && Number.isInteger(mins) && mins >= 1 && mins <= 525600;
    let start: number, end: number;
    if (f.mode === 'start_end') { start = fromZoneInput(f.start, ctx.zone); end = fromZoneInput(f.end, ctx.zone); }
    else if (f.mode === 'start_duration') { start = fromZoneInput(f.start, ctx.zone); if (!minsOk) return bad('Enter a positive whole-minute duration.'); end = start + mins * MIN; }
    else { end = fromZoneInput(f.end, ctx.zone); if (!minsOk) return bad('Enter a positive whole-minute duration.'); start = end - mins * MIN; }
    if (!Number.isFinite(start)) return bad('Enter the actual start date and time.');
    if (!Number.isFinite(end)) return bad('Enter the actual end date and time.');
    if (end <= start) return bad('The actual end must be after the actual start.');
    if (end > ctx.now + 5000) return bad('The actual end cannot be in the future.');
    if (start < ws || end > we) return bad(`The actual times must fall within the ${w!.label} schedule window.`);
    return { start, end, minutes: Math.max(1, Math.round((end - start) / MIN)), error: '' };
}

/** Request fields for finish_task_execution / pm_adjust_timing. */
export function pmTimePayload(f: PmTimeForm, zone: string, capturedAt: string) {
    const iso = (v: string) => new Date(fromZoneInput(v, zone)).toISOString();
    if (f.mode === 'timestamp') return { endMode: 'timestamp', capturedAt };
    if (f.mode === 'start_end') return { endMode: f.mode, startAt: iso(f.start), endAt: iso(f.end) };
    if (f.mode === 'start_duration') return { endMode: f.mode, startAt: iso(f.start), durationMinutes: Number(f.minutes) };
    return { endMode: f.mode, endAt: iso(f.end), durationMinutes: Number(f.minutes) };
}
