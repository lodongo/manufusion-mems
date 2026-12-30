import { useState, type ReactNode } from 'react';
import { ChevronRight, Download, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { callBackend } from '../../lib/backend';
import { Alert } from '../../components/ui';
import { Button } from '../../admin/kit';
import Sheet from '../../components/Sheet';
import { messageOf } from '../../components/screen';
import { AccessCode, openPdf, savePdf, type Issued } from '../SignedCopy';

// The whole plan as one signed PDF. The server builds it from the record, so what is on paper is what is in force.

export interface PlanCopyState { run: () => Promise<void>; busy: boolean; sheet: ReactNode }
export function usePlanCopy(id: string): PlanCopyState {
    const [busy, setBusy] = useState(false), [out, setOut] = useState<Issued | null>(null), [problem, setProblem] = useState(''), close = () => { setOut(null); setProblem(''); }, save = async (x: Issued) => { try { await savePdf(x.data, x.name); } catch (e) { setProblem(messageOf(e)); } };
    const run = async () => { if (busy) return; setBusy(true); setProblem(''); try { const x = await callBackend<Issued>('/api/org/prj/plan/paper', { id, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }); setOut(x); await save(x); } catch (e) { setProblem(messageOf(e)); } finally { setBusy(false); } };
    return { run, busy, sheet: (busy || out || problem) && <Sheet title='Project plan' onClose={close} footer={out ? <><Button className='flex-1' onClick={() => void save(out)}><Download className='h-4 w-4' /> Save again</Button><Button variant='secondary' onClick={() => openPdf(out.data)}><ExternalLink className='h-4 w-4' /> Open</Button></> : undefined}>
        {busy && !out && <p role='status' className='flex items-center gap-2 text-sm text-soft'><Loader2 aria-hidden className='h-5 w-5 animate-spin' />The PDF is being made.</p>}{problem && <Alert tone='error'>{problem}</Alert>}
        {out && <>{out.state === 'final' ? <Alert tone='success'>Signed with its final approval.</Alert> : <Alert tone='warn'>Every page is marked: {out.mark}.</Alert>}<AccessCode code={out.code} /></>}</Sheet> };
}
export const PlanCopyRow = ({ copy, test }: { copy: PlanCopyState; test?: boolean }) => <button type='button' disabled={copy.busy} onClick={() => void copy.run()} className='flex min-h-14 w-full items-center gap-3 rounded-xl border border-line bg-panel px-3 py-2 text-left active:bg-line'><FileText aria-hidden className='h-6 w-6 shrink-0 text-brand' /><span className='min-w-0 flex-1'><span className='block text-sm font-semibold text-ink'>Download the whole plan (PDF)</span><span className='block text-xs text-soft'>{test ? 'In force, marked as a test' : 'In force, signed'}</span></span>{copy.busy ? <Loader2 aria-hidden className='h-5 w-5 animate-spin text-soft' /> : <ChevronRight aria-hidden className='h-4 w-4 shrink-0 text-soft' />}</button>;
