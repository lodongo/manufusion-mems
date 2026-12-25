import type { ReactNode } from 'react';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { heldSession } from '../lib/supplierSession';
import { navigate } from '../lib/route';

/** The frame of a page opened by a secure link: a fixed heading, scrolling content, and actions that stay in reach. */
export function SecureFrame({ issuer, title, note, children, footer }: { issuer: string; title: string; note?: ReactNode; children: ReactNode; footer?: ReactNode }) {
    const from = heldSession(window.location.hash.replace(/^#\/?supplier\//, ''));
    return (
        <div className='flex h-[100dvh] flex-col bg-page text-ink'>
            <header className='shrink-0 border-b border-line p-4'><div className='mx-auto flex max-w-3xl items-center gap-3'>{from && <button type='button' aria-label={from.backLabel} onClick={() => navigate(from.back)} className='flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-ink'><ArrowLeft className='h-5 w-5' /></button>}<div className='min-w-0 flex-1'><p className='truncate text-xs text-brandsoft'>{issuer}</p><h1 className='break-words text-lg font-semibold'>{title}</h1>{note && <div className='text-xs text-muted'>{note}</div>}</div></div></header>
            <main className='min-h-0 flex-1 overflow-y-auto overscroll-contain'><div className='mx-auto max-w-3xl space-y-4 p-4'>{children}</div></main>
            {footer && <footer className='shrink-0 border-t border-line bg-page p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]'><div className='mx-auto max-w-3xl space-y-2'>{footer}</div></footer>}
        </div>
    );
}
export function GateIntro({ heading, children }: { heading: string; children: ReactNode }) {
    return <><ShieldCheck className='h-10 w-10 text-brand' /><div><h2 className='text-base font-semibold'>{heading}</h2><p className='text-sm text-soft'>{children}</p></div></>;
}
export const OnlyYou = ({ children }: { children: ReactNode }) => <p className='flex items-center gap-2 text-xs text-muted'><Lock className='h-4 w-4 shrink-0' /> {children}</p>;
/** The code of conduct, folded until it is wanted; it is always complete. */
export function ConductText({ clauses, open = false }: { clauses: Array<{ title: string; text: string }>; open?: boolean }) {
    return <details open={open} className='text-sm'><summary className='flex min-h-11 cursor-pointer items-center text-brand'>Read the code ({clauses.length} points)</summary><ol className='space-y-3'>{clauses.map((c, i) => <li key={c.title}><p className='font-semibold text-ink'>{i + 1}. {c.title}</p><p className='text-soft'>{c.text}</p></li>)}</ol></details>;
}
