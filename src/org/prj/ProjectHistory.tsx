import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { History, X } from 'lucide-react';
import { ScreenCornerProvider } from '../../components/screen';
import { useModalLifecycle } from '../../components/useModalLifecycle';

export interface HistoryItem { at?: string; byName?: string; action?: string; note?: string; override?: boolean }
interface RecordHistory { title: string; rows: HistoryItem[]; priority: number }
type Register = (key: symbol, value: RecordHistory | null) => void;
const Context = createContext<Register>(() => {});

/** The most specific open record supplies the history for the project header. */
export function useProjectHistory(title: string, rows: HistoryItem[] | undefined, priority = 1) {
    const register = useContext(Context), key = useRef(Symbol('project-history')).current;
    const content = JSON.stringify({ title, rows: rows ?? [], priority });
    useEffect(() => {
        if (!title) return;
        register(key, JSON.parse(content) as RecordHistory);
        return () => register(key, null);
    }, [register, key, title, content]);
}

export function ProjectHistoryProvider({ children }: { children: ReactNode }) {
    const [items, setItems] = useState<Map<symbol, RecordHistory>>(() => new Map());
    const register = useCallback<Register>((key, value) => setItems((old) => {
        const next = new Map(old);
        if (value) next.set(key, value); else next.delete(key);
        return next;
    }), []);
    const current = [...items.values()].sort((a, b) => b.priority - a.priority)[0];
    return <Context.Provider value={register}><ScreenCornerProvider value={<ProjectHistoryButton record={current} />}>{children}</ScreenCornerProvider></Context.Provider>;
}

/** A record shown inside another popup needs its own reachable history control. */
export function ProjectRecordHistoryButton({ title, rows }: { title: string; rows: HistoryItem[] }) {
    return <ProjectHistoryButton record={{ title, rows, priority: 0 }} />;
}

function ProjectHistoryButton({ record }: { record?: RecordHistory }) {
    const [open, setOpen] = useState(false), panel = useRef<HTMLDivElement>(null), close = useRef<HTMLButtonElement>(null), titleId = useId();
    const z = useModalLifecycle(open, panel, () => setOpen(false), close);
    const rows = record?.rows ?? [];
    return <>
        <button type='button' aria-label='Project history' title='Project history' aria-haspopup='dialog' onClick={() => setOpen(true)} className='flex h-11 w-11 items-center justify-center rounded-xl border border-line text-soft active:bg-panel'><History aria-hidden className='h-5 w-5' /></button>
        {open && createPortal(<div className='fixed inset-0 flex items-end justify-center sm:items-center sm:p-4' style={{ zIndex: z }} role='presentation'>
            <button type='button' aria-label='Close history' tabIndex={-1} className='absolute inset-0 bg-black/60' onClick={() => setOpen(false)} />
            <div ref={panel} tabIndex={-1} role='dialog' aria-modal='true' aria-labelledby={titleId} className='relative flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-line bg-panel sm:max-w-lg sm:rounded-2xl'>
                <div className='flex items-center gap-2 border-b border-line p-4'><div className='min-w-0 flex-1'><h2 id={titleId} className='text-base font-semibold text-ink'>History</h2>{record?.title && <p className='break-words text-xs text-soft'>{record.title}</p>}</div><button ref={close} type='button' aria-label='Close history' onClick={() => setOpen(false)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-page'><X aria-hidden className='h-5 w-5' /></button></div>
                <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]'>
                    {rows.length ? <ul className='divide-y divide-line'>{rows.map((h, i) => <li key={i} className='space-y-1 py-3 text-sm'><p className='break-words font-medium text-ink'>{h.action || 'Recorded'}{h.override ? ' (test)' : ''}</p>{h.note && <p className='whitespace-pre-line break-words text-soft'>{h.note}</p>}<p className='text-xs text-muted'>{[h.byName, h.at && !Number.isNaN(Date.parse(h.at)) ? new Date(h.at).toLocaleString() : h.at].filter(Boolean).join(' · ')}</p></li>)}</ul> : <p className='text-sm text-soft'>{record ? 'No history has been recorded yet.' : 'Open a project, idea or request to see its history.'}</p>}
                </div>
            </div>
        </div>, document.body)}
    </>;
}
