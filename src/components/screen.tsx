import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalLifecycle } from './useModalLifecycle';
import { useWorkspaceHeight } from './useWorkspaceLayout';
import { AlertTriangle, ArrowLeft, HelpCircle, Loader2, X } from 'lucide-react';

// ---------------------------------------------------------------------------
// Shared screen building blocks (mobile first).
//   Screen        fixed action bar on top (back, title, primary actions, optional toolbar); only the body scrolls
//   ConfirmSheet  in-app confirmation for consequential actions (reason, typed phrase, acknowledgement)
//   Segmented     44px segmented control for views inside a screen
//   InfoTip       tap-to-open help (no hover-only tooltips, no browser alerts)
//   messageOf     readable error text from anything thrown
// ---------------------------------------------------------------------------

/** Readable message from an error (never "Error: …"). */
export function messageOf(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
    if (err instanceof Error && err.message) return err.message.replace(/^Error:\s*/, '');
    if (typeof err === 'string' && err) return err.replace(/^Error:\s*/, '');
    return fallback;
}

/** Optional module-wide control in the screen header. */
const ScreenCorner = createContext<ReactNode>(null);
export function ScreenCornerProvider({ value, children }: { value: ReactNode; children: ReactNode }) {
    return <ScreenCorner.Provider value={value}>{children}</ScreenCorner.Provider>;
}

/**
 * Page frame used by every screen: the action bar stays on top, only the body scrolls.
 * The height leaves room for the shell's top bar and padding.
 */
export function Screen({
    title,
    eyebrow,
    subtitle,
    onBack,
    actions,
    toolbar,
    children,
    bodyClassName = '',
    bodyFlush = false,
    number = false,
    corner,
}: {
    title: string;
    eyebrow?: string;
    subtitle?: string;
    onBack?: () => void;
    actions?: ReactNode;
    toolbar?: ReactNode;
    children: ReactNode;
    bodyClassName?: string;
    /** The body does not scroll or pad itself: the screen places one full-height child (a table or a scrolling grid) that scrolls on its own. */
    bodyFlush?: boolean;
    /** The title is a document number: shown large and in full. On a phone the actions move to a row of their own, so nothing cuts it. */
    number?: boolean;
    /** One small control beside the title, such as print. */
    corner?: ReactNode;
}) {
    const frame=useRef<HTMLDivElement>(null);
    const height=useWorkspaceHeight(frame);
    const moduleCorner = useContext(ScreenCorner);
    return (
        <div ref={frame} style={height?{height}:undefined} className='flex h-[calc(100dvh-7rem)] min-w-0 max-w-full flex-col'>
            <header className='shrink-0 min-w-0 space-y-2 border-b border-line bg-page pb-2'>
                <div className='flex flex-wrap items-center gap-2'>
                    {onBack && (
                        <button type='button' aria-label='Back' onClick={onBack} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-soft active:bg-panel'>
                            <ArrowLeft className='h-5 w-5' />
                        </button>
                    )}
                    <div className='min-w-0 flex-1'>
                        {eyebrow && <p className='truncate font-mono text-xs text-brandsoft'>{eyebrow}</p>}
                        <h1 className={number ? 'whitespace-nowrap text-xl font-bold tabular-nums tracking-wide text-ink' : 'truncate text-base font-semibold text-ink sm:text-lg'}>{title}</h1>
                        {subtitle && <p className='truncate text-xs text-muted'>{subtitle}</p>}
                    </div>
                    {corner && <div className='shrink-0'>{corner}</div>}
                    {moduleCorner && <div className='shrink-0'>{moduleCorner}</div>}
                    {actions && <div className={number ? 'flex w-full min-w-0 items-center gap-2 empty:hidden sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none' : 'flex min-w-0 max-w-full flex-wrap items-center gap-2'}>{actions}</div>}
                </div>
                {toolbar&&<div className='min-w-0 max-w-full'>{toolbar}</div>}
            </header>
            <div className={bodyFlush ? `min-h-0 min-w-0 flex-1 overflow-hidden relative ${bodyClassName}` : `min-h-0 min-w-0 flex-1 relative space-y-3 overflow-auto overscroll-contain py-3 ${bodyClassName}`}>{children}</div>
        </div>
    );
}

/** Segmented control (views inside a screen). Scrolls sideways when there are many options. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string; count?: number }>; onChange: (value: T) => void; label: string }) {
    return (
        <div role='tablist' aria-label={label} className='flex gap-1 overflow-x-auto rounded-xl border border-line p-1'>
            {options.map((o) => (
                <button
                    key={o.value}
                    type='button'
                    role='tab'
                    aria-selected={value === o.value}
                    onClick={() => onChange(o.value)}
                    className={`flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium ${value === o.value ? 'bg-brand text-onbrand' : 'text-soft active:bg-panel'}`}
                >
                    {o.label}
                    {o.count !== undefined && <span className={`rounded-full px-1.5 text-xs ${value === o.value ? 'bg-black/15' : 'bg-line text-soft'}`}>{o.count}</span>}
                </button>
            ))}
        </div>
    );
}

/** Tap-to-open help text. */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    const id = useId();
    return (
        <span className='inline-flex flex-col'>
            <button type='button' aria-label={`Help: ${label}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)} className='inline-flex h-11 w-11 items-center justify-center rounded-full text-muted active:bg-panel'>
                <HelpCircle className='h-5 w-5' />
            </button>
            {open && (
                <span id={id} role='note' className='mt-1 block rounded-lg border border-line bg-panel p-3 text-sm text-soft'>
                    {children}
                </span>
            )}
        </span>
    );
}

export interface ConfirmOptions {
    title: string;
    /** What will happen, in plain words. */
    message: ReactNode;
    confirmLabel: string;
    tone?: 'primary' | 'danger';
    testOverride?:boolean;
    /** Ask for a reason (stored with the action and in the audit trail). */
    reason?: { label: string; minLength: number; placeholder?: string };
    /** Ask the person to type this phrase exactly (irreversible actions). */
    phrase?: string;
    /** Ask the person to tick this statement. */
    acknowledge?: string;
}

/**
 * In-app confirmation for consequential actions (approve, post, delete, clear …).
 * Opens as a bottom sheet on phones and a dialog on larger screens. Confirm stays disabled until every
 * requirement (reason length, typed phrase, acknowledgement) is met.
 */
export function ConfirmSheet({
    open,
    options,
    busy,
    error,
    onConfirm,
    onCancel,
}: {
    open: boolean;
    options: ConfirmOptions | null;
    busy?: boolean;
    error?: string;
    onConfirm: (reason: string) => void;
    onCancel: () => void;
}) {
    const [reason, setReason] = useState('');
    const [typed, setTyped] = useState('');
    const [ticked, setTicked] = useState(false);
    const baseId = useId();
    const panel=useRef<HTMLDivElement>(null);
    const cancelRef=useRef<HTMLButtonElement>(null);
    const z=useModalLifecycle(open&&!!options,panel,()=>{if(!busy)onCancel();},cancelRef);

    useEffect(() => {
        if (!open) return;
        setReason('');
        setTyped('');
        setTicked(false);

    }, [open, options?.title]);

    if (!open || !options) return null;
    const reasonOk = !options.reason || reason.trim().length >= options.reason.minLength;
    const phraseOk = !options.phrase || typed.trim().toUpperCase() === options.phrase.toUpperCase();
    const tickOk = !options.acknowledge || ticked;
    const ready = reasonOk && phraseOk && tickOk && !busy;
    const danger = options.tone === 'danger';

    return createPortal(
        <div style={{zIndex:z}} className='fixed inset-0 flex items-end justify-center sm:items-center sm:p-4' role='presentation'>
            <button type='button' aria-label='Cancel' tabIndex={-1} className='absolute inset-0 bg-black/60' onClick={() => !busy && onCancel()} />
            <div ref={panel} tabIndex={-1} role='dialog' aria-modal='true' aria-labelledby={`${baseId}-title`} className={'relative flex max-h-[90dvh] w-full flex-col rounded-t-2xl bg-panel sm:max-w-md sm:rounded-2xl '+(options.testOverride?'border-2 border-blue-500':'border border-line')}>
                <div className='flex items-start gap-3 border-b border-line p-4'>
                    {danger && <AlertTriangle className='mt-0.5 h-5 w-5 shrink-0 text-red-400' />}
                    <h2 id={`${baseId}-title`} className='min-w-0 flex-1 text-base font-semibold text-ink'>
                        {options.title}
                    </h2>
                    <button type='button' aria-label='Close' disabled={busy} onClick={onCancel} className='-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-page'>
                        <X className='h-5 w-5' />
                    </button>
                </div>
                <div className='min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 text-sm text-soft'>
                    <div>{options.message}</div>
                    {options.testOverride&&<p className='rounded-lg border-2 border-blue-500 p-2 text-sm font-semibold'>Test-mode override · logged as high priority</p>}
                    {options.reason && (
                        <label htmlFor={`${baseId}-reason`} className='block'>
                            <span className='mb-1 block text-sm text-soft'>{options.reason.label} *</span>
                            <textarea
                                id={`${baseId}-reason`}
                                rows={3}
                                maxLength={500}
                                value={reason}
                                placeholder={options.reason.placeholder}
                                onChange={(e) => setReason(e.target.value)}
                                className='w-full rounded-xl border border-line bg-page p-3 text-base text-ink placeholder:text-muted focus:border-brand focus:outline-none'
                            />
                            {options.reason.minLength > 0 && <span className={`mt-1 block text-xs ${reasonOk ? 'text-muted' : 'text-amber-300'}`}>
                                {reason.trim().length}/{options.reason.minLength} characters minimum
                            </span>}
                        </label>
                    )}
                    {options.phrase && (
                        <label htmlFor={`${baseId}-phrase`} className='block'>
                            <span className='mb-1 block text-sm text-soft'>
                                Type <span className='font-mono font-semibold text-ink'>{options.phrase}</span> to confirm
                            </span>
                            <input
                                id={`${baseId}-phrase`}
                                autoComplete='off'
                                value={typed}
                                onChange={(e) => setTyped(e.target.value)}
                                className='h-12 w-full rounded-xl border border-line bg-page px-3 text-base text-ink focus:border-brand focus:outline-none'
                            />
                        </label>
                    )}
                    {options.acknowledge && (
                        <label className='flex min-h-[44px] items-start gap-3 rounded-xl border border-line p-3'>
                            <input type='checkbox' className='mt-0.5 h-5 w-5 shrink-0 accent-emerald-500' checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
                            <span>{options.acknowledge}</span>
                        </label>
                    )}
                    {error && (
                        <p role='alert' className='mems-error rounded-lg p-3 text-sm'>
                            {error}
                        </p>
                    )}
                </div>
                <div className='flex gap-2 border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]'>
                    <button ref={cancelRef} type='button' disabled={busy} onClick={onCancel} className='flex h-12 flex-1 items-center justify-center rounded-xl border border-line text-sm font-semibold text-soft'>
                        Cancel
                    </button>
                    <button
                        type='button'
                        disabled={!ready}
                        onClick={() => onConfirm(reason.trim())}
                        className={`flex h-12 flex-1 items-center justify-center gap-2 rounded-xl text-sm font-semibold disabled:opacity-50 ${danger ? 'bg-red-600 text-[#ffffff]' : 'bg-brand text-onbrand'} ${options.testOverride?'border-2 border-blue-500 ring-1 ring-blue-500':''}`}
                    >
                        {busy && <Loader2 className='h-4 w-4 animate-spin' />}
                        {options.confirmLabel}
                    </button>
                </div>
            </div>
        </div>, document.body
    );
}

/**
 * State helper for ConfirmSheet: ask(options, action) opens the sheet; the action runs on confirm with the
 * reason, errors stay in the sheet, success closes it.
 */
export function useConfirm() {
    const [options, setOptions] = useState<ConfirmOptions | null>(null);
    const [action, setAction] = useState<((reason: string) => Promise<void>) | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const ask = (next: ConfirmOptions, run: (reason: string) => Promise<void>) => {
        setError('');
        setOptions(next);
        setAction(() => run);
    };
    const close = () => {
        if (busy) return;
        setOptions(null);
        setAction(null);
        setError('');
    };
    const confirm = async (reason: string) => {
        if (!action) return;
        setBusy(true);
        setError('');
        try {
            await action(reason);
            setOptions(null);
            setAction(null);
        } catch (err) {
            setError(messageOf(err));
        } finally {
            setBusy(false);
        }
    };
    const sheet = <ConfirmSheet open={!!options} options={options} busy={busy} error={error} onConfirm={(r) => void confirm(r)} onCancel={close} />;
    return { ask, sheet };
}
