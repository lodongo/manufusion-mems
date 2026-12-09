/**
 * Mandatory buyer verification of where each procurement line is charged (cost center and GL account),
 * shown in the confirmation of order creation and order confirmation. The server re-checks what is sent.
 */
export interface PostingLine {
    no?: number;
    itemName?: string;
    costCenterId?: string;
    costCenterCode?: string;
    costCenterName?: string;
    glCode?: string;
    glName?: string;
}
type KeyOf = (l: PostingLine, i: number) => string;

export const rqKey: KeyOf = (_l, i) => String(i + 1);
export const poKey: KeyOf = (l) => String(l.no);
export const VERIFY_ACK = 'I verified the cost center and GL account of every line.';

export function PostingCheck({ lines, keyOf }: { lines: PostingLine[]; keyOf: KeyOf }) {
    return (
        <div className='space-y-1'>
            <p className='text-sm font-semibold'>Verify where each line will be charged</p>
            <ul className='max-h-56 space-y-1 overflow-y-auto overscroll-contain text-xs'>
                {lines.map((l, i) => (
                    <li key={keyOf(l, i)} className='rounded-lg border border-line px-2 py-1'>
                        <b>{keyOf(l, i)}.</b> {l.itemName || '—'} · cost center <b>{[l.costCenterCode, l.costCenterName].filter(Boolean).join(' ') || '—'}</b> · GL <b className='font-mono'>{l.glCode || '—'}</b> {l.glName || ''}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** The body fields the server needs: the verification flag and what was verified, line by line. */
export const postingOf = (lines: PostingLine[], keyOf: KeyOf) => ({ postingVerified: true, posting: lines.map((l, i) => ({ key: keyOf(l, i), costCenterId: l.costCenterId || '', glCode: l.glCode || '' })) });
