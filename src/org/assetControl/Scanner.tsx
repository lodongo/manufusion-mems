import { useState } from 'react';
import { Camera, MapPin, ScanLine, ShieldAlert } from 'lucide-react';
import { Alert, SelectField } from '../../components/ui';
import { Button, TextArea } from '../../admin/kit';
import { compressPhoto } from '../mntShared';

// The MEMS label scanner. Restricted by design: it only reads the label from a photo taken with the device camera at
// that moment (no gallery, no typing), the decoded label and the same photo go to the server together, and the server
// checks the session, the signature and the label version. The photo is kept as evidence of the asset and its label.

type Detector = { detect: (src: ImageBitmapSource) => Promise<Array<{ rawValue: string; format: string }>> };
declare global { interface Window { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } } }

export const scannerSupported = () => typeof window !== 'undefined' && !!window.BarcodeDetector;

export interface ScanPayload { raw: string; format: string; photo: string; method: 'photo'; geo: { lat: number; lng: number; acc: number } | null; grade: string; note: string }

async function readLabel(file: File): Promise<{ raw: string; format: string }> {
    if (!window.BarcodeDetector) throw new Error('This device cannot read labels. Use the MEMS app or Chrome on an Android phone.');
    const detector = new window.BarcodeDetector({ formats: ['qr_code', 'code_128'] });
    const bitmap = await createImageBitmap(file);
    try {
        const found = (await detector.detect(bitmap)).filter((b) => b.format === 'qr_code' || b.format === 'code_128');
        if (!found.length) throw new Error('No label found in the photo. Hold the phone 15–30 cm from the label, in good light, and try again.');
        // Prefer the QR code: it carries the full signature.
        const best = found.find((b) => b.format === 'qr_code') ?? found[0];
        return { raw: best.rawValue, format: best.format };
    } finally { bitmap.close(); }
}
function position(): Promise<ScanPayload['geo']> {
    return new Promise((resolve) => {
        if (!navigator.geolocation) return resolve(null);
        navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => resolve(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
    });
}

const GRADES: Array<[string, string]> = [['ACG-001', '1 · Very good'], ['ACG-002', '2 · Good'], ['ACG-003', '3 · Fair'], ['ACG-004', '4 · Poor'], ['ACG-005', '5 · Very poor']];

/** One scan: condition (optional or required), a camera photo of the asset with its label, decode, send. */
export function ScanStep({ title, gradeRequired, geoRequired, onSubmit, disabled }: {
    title: string; gradeRequired?: boolean; geoRequired?: boolean; disabled?: boolean; onSubmit: (p: ScanPayload) => Promise<string>;
}) {
    const [grade, setGrade] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [last, setLast] = useState('');
    const supported = scannerSupported();
    const take = async (file?: File) => {
        if (!file) return;
        setError(''); setLast('');
        if (gradeRequired && !grade) return setError('Record the condition you see before scanning.');
        setBusy(true);
        try {
            const [label, geo] = await Promise.all([readLabel(file), position()]);
            if (geoRequired && !geo) throw new Error('This count records where each scan is made: allow location for MEMS and try again.');
            const photo = await compressPhoto(file);
            const msg = await onSubmit({ ...label, photo, method: 'photo', geo, grade, note: note.trim() });
            setLast(msg); setNote(''); setGrade('');
        } catch (e) { setError(e instanceof Error ? e.message : 'The scan failed.'); } finally { setBusy(false); }
    };
    return <section className='space-y-3 rounded-xl border-2 border-brand bg-panel p-3' aria-label='Label scanner'>
        <p className='flex items-center gap-2 text-sm font-semibold text-ink'><ScanLine aria-hidden className='h-5 w-5 text-brand' />{title}</p>
        {!supported && <Alert tone='warn'>This device cannot read labels. Scanning works in the MEMS Android app and in Chrome on Android.</Alert>}
        <SelectField id='scan-grade' label={`Condition you see${gradeRequired ? '' : ' (optional)'}`} value={grade} onChange={(e) => setGrade(e.target.value)}>
            <option value=''>Choose…</option>{GRADES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectField>
        <TextArea id='scan-note' label='Note (optional)' rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        <label className={`flex min-h-14 w-full items-center justify-center gap-2 rounded-xl px-3 text-base font-semibold ${busy || disabled || !supported ? 'cursor-not-allowed bg-line text-muted' : 'cursor-pointer bg-brand text-onbrand'}`}>
            <Camera aria-hidden className='h-6 w-6' />{busy ? 'Reading the label…' : 'Photograph the asset and its label'}
            <input type='file' accept='image/*' capture='environment' className='sr-only' disabled={busy || disabled || !supported} onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <p className='flex items-start gap-1 text-[11px] text-muted'><ShieldAlert aria-hidden className='mt-0.5 h-3.5 w-3.5 shrink-0' />Camera only. The photo, the time{geoRequired ? ', your location' : ''} and the label are recorded. Forged, old or foreign labels are refused and reported; three refusals lock the session.</p>
        {geoRequired && <p className='flex items-center gap-1 text-[11px] text-muted'><MapPin aria-hidden className='h-3.5 w-3.5' />Location is required for this count.</p>}
        {last && <Alert tone='success'>{last}</Alert>}
        {error && <Alert tone='error'>{error}</Alert>}
    </section>;
}

export function NoLabelStep({ onSubmit }: { onSubmit: (tag: string, note: string, photo: string) => Promise<void> }) {
    const [tag, setTag] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [ok, setOk] = useState('');
    const take = async (file?: File) => {
        if (!file) return;
        setError(''); setOk('');
        if (!/^AST-\d{6}$/.test(tag.trim().toUpperCase())) return setError('Give the asset tag as AST-000123 (from the nameplate or register).');
        if (note.trim().length < 10) return setError('Describe the label damage and how you identified the asset (10+ characters).');
        setBusy(true);
        try { await onSubmit(tag.trim().toUpperCase(), note.trim(), await compressPhoto(file)); setOk(`${tag.toUpperCase()} recorded as found without a readable label. A supervisor will confirm it and a new label will be issued.`); setTag(''); setNote(''); }
        catch (e) { setError(e instanceof Error ? e.message : 'Could not record it.'); } finally { setBusy(false); }
    };
    return <details className='rounded-xl border border-line bg-panel p-3'>
        <summary className='min-h-11 cursor-pointer text-sm font-semibold text-ink'>Label missing or unreadable</summary>
        <div className='mt-2 space-y-2'>
            <p className='text-xs text-soft'>Always an exception: a supervisor confirms it and a new label must be issued. Only assets on this count that are not yet found.</p>
            <label className='block text-sm text-ink' htmlFor='nl-tag'>Asset tag</label>
            <input id='nl-tag' value={tag} onChange={(e) => setTag(e.target.value)} placeholder='AST-000123' className='min-h-11 w-full rounded-xl border border-line bg-page px-3 font-mono text-sm uppercase' />
            <TextArea id='nl-note' label='What is wrong with the label and how you identified the asset' rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
            <label className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold ${busy ? 'text-muted' : 'cursor-pointer text-brand'}`}>
                <Camera aria-hidden className='h-5 w-5' />{busy ? 'Sending…' : 'Photograph the asset'}
                <input type='file' accept='image/*' capture='environment' className='sr-only' disabled={busy} onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {ok && <Alert tone='success'>{ok}</Alert>}
            {error && <Alert tone='error'>{error}</Alert>}
        </div>
    </details>;
}

/** Asset master photo: camera or file, for people who may change the asset's care records. */
export function PhotoButton({ onPhoto, label = 'Take a photo of the asset' }: { onPhoto: (data: string) => Promise<void>; label?: string }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const take = async (file?: File) => {
        if (!file) return;
        setBusy(true); setError('');
        try { await onPhoto(await compressPhoto(file)); } catch (e) { setError(e instanceof Error ? e.message : 'Could not add the photo.'); } finally { setBusy(false); }
    };
    return <div className='space-y-1'>
        <label className='flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-page px-3 text-sm font-semibold text-brand'>
            <Camera aria-hidden className='h-5 w-5' />{busy ? 'Uploading…' : label}
            <input type='file' accept='image/*' capture='environment' className='sr-only' disabled={busy} onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {error && <Alert tone='error'>{error}</Alert>}
    </div>;
}
export { Button };
