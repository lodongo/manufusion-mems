import { useRef, useState } from 'react';
import { FileText, Paperclip, Trash2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert } from '../../components/ui';
import { Badge, Button, Spinner, useLoad } from '../../admin/kit';
import { messageOf, useConfirm } from '../../components/screen';
import { Section } from '../PoExtras';

// Files of a project request. The editor changes them while the request is open to edit; earlier versions stay in the record.

export interface FileRow { id: string; name: string; size: number; byName: string; at: string; status: string; note: string; why: string }
export interface Kept { id: string; name: string }
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,.docx,.xlsx', TYPE: Record<string, string> = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const size = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`), call = <T,>(path: string, body: Record<string, unknown>) => callBackend<T>(`/api/org/prj/files/${path}`, body);
/** Photos of a phone are larger than needed. They are made smaller before they are sent. */
async function smaller(f: File): Promise<File> {
    if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 1_500_000) return f;
    try { const b = await createImageBitmap(f), k = Math.min(1, 2000 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d')!.drawImage(b, 0, 0, c.width, c.height); b.close(); const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85)); return out && out.size < f.size ? new File([out], `${f.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' }) : f; } catch { return f; }
}
export async function sendFile(raw: File, owner: string, replaces = ''): Promise<Kept> {
    const f = await smaller(raw);
    if (f.size > 8_000_000) throw new Error('This file is too large. The limit is 8 MB.');
    const data = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(new Error('The file could not be read.')); r.readAsDataURL(f); });
    return call<Kept>('upload', { owner, replaces, name: f.name, mime: f.type || TYPE[f.name.split('.').pop()?.toLowerCase() ?? ''] || '', data });
}
export async function openFile(id: string): Promise<void> {
    // The window opens at the tap, so that the phone does not block it while the link is prepared.
    const w = window.open('', '_blank'); if (w) w.opener = null;
    try { const { url } = await call<{ url: string }>('open', { id }); if (w) w.location.href = url; else window.location.assign(url); } catch (e) { w?.close(); throw e; }
}
/** One tap to attach. The file is saved at once and named back. */
export function AttachButton({ label, owner = '', replaces, variant = 'secondary', onDone, onError }: { label: string; owner?: string; replaces?: string; variant?: 'primary' | 'secondary'; onDone: (f: Kept) => void; onError: (m: string) => void }) {
    const input = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false);
    return <><input ref={input} type='file' className='hidden' accept={ACCEPT} aria-label={label} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setBusy(true); try { onDone(await sendFile(f, owner, replaces)); } catch (x) { onError(messageOf(x)); } setBusy(false); }} /><Button variant={variant} busy={busy} onClick={() => input.current?.click()}><Paperclip className='h-4 w-4' /> {label}</Button></>;
}
/** Files of a new request, before it has a number. */
export function NewFiles({ value, onChange }: { value: Kept[]; onChange: (f: Kept[]) => void }) {
    const [problem, setProblem] = useState('');
    return <Section title='Files'>{problem && <Alert tone='error'>{problem}</Alert>}{value.length > 0 && <ul className='divide-y divide-line'>{value.map((f) => <li key={f.id} className='flex items-center gap-2 text-sm text-ink'><FileText className='h-4 w-4 shrink-0 text-brand' /><span className='min-w-0 flex-1 truncate'>{f.name}</span><button type='button' aria-label={`Remove ${f.name}`} className='flex h-11 w-11 items-center justify-center text-muted' onClick={() => { void call('remove', { id: f.id }).catch(() => undefined); onChange(value.filter((x) => x.id !== f.id)); }}><Trash2 className='h-4 w-4' /></button></li>)}</ul>}<AttachButton label='Attach a file' onDone={(f) => { setProblem(''); onChange([...value, f]); }} onError={setProblem} /></Section>;
}
export function RequestFiles({ owner }: { owner: string }) {
    const { data, error, reload } = useLoad(() => call<{ files: FileRow[]; edit: boolean; add: boolean }>('list', { owner }), [owner]), [problem, setProblem] = useState(''), [old, setOld] = useState(false), confirm = useConfirm();
    if (error) return <Alert tone='error'>{error}</Alert>;
    if (!data) return <Spinner />;
    const live = data.files.filter((f) => f.status === 'live'), past = data.files.filter((f) => f.status !== 'live');
    if (!data.files.length && !data.add) return null;
    return <Section title={`Files (${live.length})`} right={past.length ? <button type='button' className='min-h-11 px-2 text-xs font-semibold text-brand' onClick={() => setOld(!old)}>{old ? 'Hide earlier' : `Earlier (${past.length})`}</button> : undefined}>
        {problem && <Alert tone='error'>{problem}</Alert>}
        <ul className='divide-y divide-line'>{[...live, ...(old ? past : [])].map((f) => <li key={f.id} className='flex items-center gap-1'><button type='button' onClick={() => void openFile(f.id).catch((e) => setProblem(messageOf(e)))} className='flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 text-left text-sm'><FileText className='h-5 w-5 shrink-0 text-brand' /><span className='min-w-0'><span className='block truncate font-semibold text-ink'>{f.name}</span><span className='block text-xs text-soft'>{size(f.size)}, {f.byName}, {new Date(f.at).toLocaleDateString()}{f.why ? `. ${f.why}` : ''}</span></span>{f.status !== 'live' && <Badge>{f.status === 'replaced' ? 'Replaced' : 'Removed'}</Badge>}</button>
            {data.edit && f.status === 'live' && <><AttachButton label='Replace' owner={owner} replaces={f.id} onDone={() => { setProblem(''); reload(); }} onError={setProblem} /><button type='button' aria-label={`Remove ${f.name}`} className='flex h-11 w-11 shrink-0 items-center justify-center text-muted' onClick={() => confirm.ask({ title: 'Remove this file', message: f.name, confirmLabel: 'Remove', tone: 'danger', reason: { label: 'Reason', minLength: 10, placeholder: '' } }, async (note) => { await call('remove', { id: f.id, note }); reload(); })}><Trash2 className='h-4 w-4' /></button></>}</li>)}</ul>
        {data.add && <AttachButton label='Attach a file' owner={owner} onDone={() => { setProblem(''); reload(); }} onError={setProblem} />}{confirm.sheet}
    </Section>;
}
